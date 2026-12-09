// 评审录制器调用（说明书附录 B1 / T22）。
// 每条用例单独启动一个 python/recorder.py 进程：一条超时或崩溃不会影响其他用例。
// 只把录制器真实交回的结果交出去；没有结果就返回 result=null，由上层判 not_run（R2）。
import { mkdir } from 'node:fs/promises'

import { AppError } from '../errors.mjs'
import { pythonArgv, run } from '../process.mjs'
import { pythonPath, scriptPath } from '../python/runtime.mjs'
import { getSecret } from '../store/secrets.mjs'

/** 固定的浏览器超时参数（B1 / 5.5） */
export const RECORDER_TIMEOUTS = Object.freeze({
  navigationMs: 15_000,
  elementMs: 8_000,
  actionMs: 5_000,
})

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function lastLine(text) {
  const lines = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  return lines.length > 0 ? lines[lines.length - 1] : ''
}

/** 组装 B1 节规定的 stdin 内容；密码只从凭据库读取，不落盘、不写日志。 */
export function buildRecorderPayload({ project, caseDef, steps, evidenceDir, password }) {
  const target = isPlainObject(project?.target) ? project.target : {}
  const policy = isPlainObject(project?.policy) ? project.policy : {}
  const login = isPlainObject(target.login) ? target.login : {}
  const frontendUrl = textOf(target.frontendUrl)
  return {
    evidenceDir,
    baseUrl: frontendUrl,
    login: {
      auto: policy.autoLogin !== false,
      path: textOf(login.path),
      mode: login.mode || 'json',
      baseUrl: frontendUrl || textOf(target.backendUrl),
      apiBaseUrl: textOf(target.backendUrl) || frontendUrl,
      username: textOf(login.username),
      password: textOf(password),
    },
    case: {
      id: textOf(caseDef?.id),
      title: textOf(caseDef?.title),
      negative: caseDef?.negative === true,
      isLoginCase: /login|登录/i.test(textOf(caseDef?.title)),
      steps: Array.isArray(steps) ? steps : [],
    },
    setup: Array.isArray(target.setup) ? target.setup : [],
    timeouts: { ...RECORDER_TIMEOUTS },
    video: true,
  }
}

/** 解析 stdout：录制器的日志可能混在前面，只取最后一行 JSON。 */
function parseResult(stdout) {
  const line = lastLine(stdout)
  if (!line) return { error: '录制器没有输出结果' }
  let value
  try {
    value = JSON.parse(line)
  } catch (error) {
    return { error: `录制器输出不是合法 JSON：${describeError(error)}` }
  }
  if (!isPlainObject(value)) return { error: '录制器输出不是 JSON 对象' }
  return { value }
}

/** 把 evidenceDir 内的文件名补成相对运行目录的路径；空字符串保持空。 */
function prefixEvidence(value, caseId) {
  const name = textOf(value).trim()
  if (!name) return ''
  if (name.startsWith('evidence/')) return name
  const relative = name.replace(/^[/\\]+/, '')
  return `evidence/${caseId}/${relative}`
}

function prefixResult(result, caseId) {
  const steps = Array.isArray(result.steps)
    ? result.steps.map(step => (isPlainObject(step)
      ? { ...step, screenshot: prefixEvidence(step.screenshot, caseId) }
      : step))
    : []
  return {
    ...result,
    steps,
    video: prefixEvidence(result.video, caseId),
    log: prefixEvidence(result.log, caseId),
  }
}

/**
 * 默认录制器实现：启动 python/recorder.py，按 B1 传 stdin、读 stdout 最后一行。
 * 返回 { result, meta }；meta.kind 为 ok / timeout / crash / cancelled / invalid_output。
 * 无 Python 运行环境属于前置条件问题，直接抛 RUNTIME_MISSING，由上层转成用户可见错误。
 */
export async function runRecorderProcess({ project, caseDef, steps, evidenceDir, timeoutMs, signal } = {}) {
  const python = pythonPath()
  if (!python) {
    throw new AppError(
      'RUNTIME_MISSING',
      '没有可用的 Python 运行环境，暂时无法执行评审。',
      '请打开「设置 → 运行环境」完成安装后再试。',
    )
  }
  await mkdir(evidenceDir, { recursive: true })
  const projectId = textOf(project?.id)
  const password = projectId ? (await getSecret(`project:${projectId}:password`)) || '' : ''
  const payload = buildRecorderPayload({ project, caseDef, steps, evidenceDir, password })

  let outcome
  try {
    outcome = await run(python, pythonArgv(scriptPath('recorder.py'), []), {
      stdin: JSON.stringify(payload),
      timeoutMs,
      signal: signal ?? null,
    })
  } catch (error) {
    return { result: null, meta: { kind: 'crash', detail: `无法启动录制器：${describeError(error)}` } }
  }

  if (outcome.cancelled) return { result: null, meta: { kind: 'cancelled', detail: '执行已取消' } }
  if (outcome.timedOut) {
    const seconds = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.round(timeoutMs / 1000) : 0
    return { result: null, meta: { kind: 'timeout', detail: `执行超时（超过 ${seconds} 秒）` } }
  }
  if (outcome.code !== 0) {
    const detail = lastLine(outcome.stderr) || lastLine(outcome.stdout) || `退出码 ${outcome.code}`
    return { result: null, meta: { kind: 'crash', detail } }
  }

  const parsed = parseResult(outcome.stdout)
  if (parsed.error) return { result: null, meta: { kind: 'invalid_output', detail: parsed.error } }
  const caseId = textOf(caseDef?.id) || textOf(parsed.value.caseId)
  return { result: prefixResult(parsed.value, caseId), meta: { kind: 'ok' } }
}
