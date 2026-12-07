// 统一的子进程封装（说明书 T04）：外部命令只从这里启动。
// 负责输出采集、超时与取消，并结束整棵进程树（Chromium 等孙进程不能残留）。
import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'

/** 输出合计默认上限：20 MiB */
export const DEFAULT_MAX_OUTPUT_BYTES = 20 * 1024 * 1024

/** 给 Python 脚本参数加上隔离模式与 UTF-8（T04 要求一律使用） */
export function pythonArgv(scriptPath, args = []) {
  return ['-I', '-X', 'utf8', String(scriptPath), ...args]
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

// 日志模块按需加载，避免测试或探测路径一启动就创建状态目录。
let loggerPromise = null

function writeLog(level, message, extra) {
  if (!loggerPromise) loggerPromise = import('./log.mjs')
  return loggerPromise
    .then(({ log }) => log[level]('process', message, extra))
    .catch(error => {
      console.error(`[zhice] 记录子进程日志失败：${describeError(error)}`)
    })
}

function debugLog(message, extra) {
  return writeLog('debug', message, extra)
}

function warnLog(message, extra) {
  return writeLog('warn', message, extra)
}

/**
 * 结束整棵进程树。
 * Windows 用 taskkill /T /F；其他系统依赖 detached 形成的进程组，向进程组发 SIGKILL。
 * 不抛错：兜底失败只记 debug 日志。
 */
export async function killTree(child) {
  if (!child || typeof child.pid !== 'number' || child.pid <= 0) return

  if (process.platform === 'win32') {
    await new Promise(resolve => {
      let done = false
      const finish = () => {
        if (done) return
        done = true
        resolve()
      }
      try {
        const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        })
        killer.on('error', error => {
          void debugLog(`结束进程树失败（taskkill ${child.pid}）`, { error: describeError(error) })
          finish()
        })
        killer.on('close', finish)
      } catch (error) {
        void debugLog(`结束进程树失败（taskkill ${child.pid}）`, { error: describeError(error) })
        finish()
      }
    })
    try {
      child.kill('SIGKILL')
    } catch (error) {
      await debugLog(`结束进程兜底失败（${child.pid}）`, { error: describeError(error) })
    }
    return
  }

  try {
    process.kill(-child.pid, 'SIGKILL')
    return
  } catch (error) {
    await debugLog(`结束进程组失败（${child.pid}）`, { error: describeError(error) })
  }
  try {
    child.kill('SIGKILL')
  } catch (error) {
    await debugLog(`结束进程兜底失败（${child.pid}）`, { error: describeError(error) })
  }
}

/**
 * 运行一个外部命令并等待结束。
 * @param {string} cmd 可执行文件
 * @param {string[]} args 参数
 * @param {object} options
 * @param {string|Buffer|null} options.stdin 标准输入；字符串或 Buffer 写入后立即关闭
 * @param {number} options.timeoutMs 超时毫秒数；大于 0 时生效
 * @param {AbortSignal|null} options.signal 取消信号
 * @param {number} options.maxOutputBytes stdout 与 stderr 合计上限，默认 20 MiB
 * @param {NodeJS.ProcessEnv} options.env 子进程环境变量
 * @param {string} options.cwd 工作目录
 * @param {(line: string) => void} options.onStderrLine 逐行接收 stderr
 * @returns {Promise<{code: number|null, stdout: string, stderr: string, timedOut: boolean, cancelled: boolean, truncated: boolean}>}
 */
export function run(cmd, args = [], options = {}) {
  const {
    stdin = null,
    timeoutMs = 0,
    signal = null,
    maxOutputBytes = DEFAULT_MAX_OUTPUT_BYTES,
    env,
    cwd,
    onStderrLine,
  } = options
  const outputLimit = Number.isFinite(maxOutputBytes) && maxOutputBytes >= 0
    ? Math.floor(maxOutputBytes)
    : DEFAULT_MAX_OUTPUT_BYTES

  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(cmd, args, {
        cwd: cwd ?? undefined,
        env: env ?? process.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
      })
    } catch (error) {
      reject(launchError(cmd, error))
      return
    }

    let settled = false
    let timedOut = false
    let cancelled = false
    let truncated = false
    let timer = null
    let capturedBytes = 0
    const buffers = { stdout: [], stderr: [] }
    const stderrDecoder = new StringDecoder('utf8')
    let stderrPending = ''

    const emitStderrLine = line => {
      if (typeof onStderrLine !== 'function') return
      try {
        onStderrLine(line)
      } catch (error) {
        void warnLog('onStderrLine 回调失败', { error: describeError(error) })
      }
    }

    const pushChunk = (stream, chunk) => {
      const remaining = outputLimit - capturedBytes
      if (remaining <= 0) {
        truncated = true
        return
      }
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      buffers[stream].push(slice)
      capturedBytes += slice.length
      if (slice.length < chunk.length) truncated = true
    }

    const finalize = code => {
      if (settled) return
      settled = true
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (signal) signal.removeEventListener('abort', onAbort)

      stderrPending += stderrDecoder.end()
      if (stderrPending) emitStderrLine(stderrPending.replace(/\r$/, ''))

      const stdout = Buffer.concat(buffers.stdout).toString('utf8')
      let stderr = Buffer.concat(buffers.stderr).toString('utf8')
      if (truncated) {
        stderr += `${stderr && !stderr.endsWith('\n') ? '\n' : ''}[输出超过上限，已截断]`
      }
      resolve({ code, stdout, stderr, timedOut, cancelled, truncated })
    }

    const rejectLaunch = error => {
      if (settled) return
      settled = true
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (signal) signal.removeEventListener('abort', onAbort)
      reject(launchError(cmd, error))
    }

    const onAbort = () => {
      if (settled) return
      cancelled = true
      void killTree(child)
    }

    child.stdout?.on('data', chunk => pushChunk('stdout', chunk))
    child.stderr?.on('data', chunk => {
      pushChunk('stderr', chunk)
      stderrPending += stderrDecoder.write(chunk)
      let index = stderrPending.indexOf('\n')
      while (index !== -1) {
        emitStderrLine(stderrPending.slice(0, index).replace(/\r$/, ''))
        stderrPending = stderrPending.slice(index + 1)
        index = stderrPending.indexOf('\n')
      }
    })
    child.stdin?.on('error', error => {
      void warnLog(`写入标准输入失败（${cmd}）`, { error: describeError(error) })
    })
    if (typeof stdin === 'string' || stdin instanceof Uint8Array) child.stdin?.end(stdin)
    else child.stdin?.end()

    child.on('error', error => rejectLaunch(error))
    child.on('close', code => finalize(code))

    if (signal) {
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }

    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timer = setTimeout(() => {
        timer = null
        if (settled) return
        timedOut = true
        void killTree(child)
      }, timeoutMs)
    }
  })
}

function launchError(cmd, error) {
  const wrapped = new Error(`无法启动命令 ${cmd}：${describeError(error)}`)
  wrapped.cause = error
  return wrapped
}
