// Python + Playwright 运行时：探测、托管安装、自检
//
// 目标：插件装到别人机器上时，不要把「Python 没装 / Playwright 没装 / Chromium 没下载」
// 变成一句看不懂的报错，也不要悄悄跳过录屏（那会产出"假结果"）。
// 这里提供三件事：
//   1) detect  —— 找出本机可用的 Python（>=3.9），按优先级：显式指定 > 托管 venv > 工作区 venv > PATH
//   2) status  —— 逐项报告 python / venv / playwright / chromium 是否就绪
//   3) install —— 在状态目录下建 venv、装 playwright、下 chromium，并做一次真实启动自检
//
// 所有安装产物都落在状态目录（默认 DSH_HOME），不写用户工作区，也不写系统盘的用户缓存：
//   <stateHome>/python/.venv            虚拟环境
//   <stateHome>/python/browsers         Chromium（通过 PLAYWRIGHT_BROWSERS_PATH 指定）
import { execFile, spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** 建 venv 要求的最低 Python 版本 */
const MIN_PYTHON = [3, 9]
/** pip 装包失败时的备选源（国内网络更稳），按顺序尝试 */
const PIP_INDEXES = ['', 'https://pypi.tuna.tsinghua.edu.cn/simple']
/** Chromium 下载失败时的备选下载源 */
const PLAYWRIGHT_HOSTS = ['', 'https://npmmirror.com/mirrors/playwright']

export class PythonRuntimeError extends Error {}

function venvBinDir(venvDir) {
  return join(venvDir, process.platform === 'win32' ? 'Scripts' : 'bin')
}

/** 托管 venv 里的解释器路径（不判断是否存在） */
export function venvPython(venvDir) {
  return join(venvBinDir(venvDir), process.platform === 'win32' ? 'python.exe' : 'python')
}

/** 状态目录下的托管运行时路径 */
export function runtimePaths(stateHomeDir) {
  const root = join(stateHomeDir, 'python')
  const venvDir = join(root, '.venv')
  return {
    root,
    venvDir,
    python: venvPython(venvDir),
    browsers: join(root, 'browsers'),
  }
}

/** 在 PATH 里查可执行文件，返回绝对路径（Windows 会按 PATHEXT 补后缀） */
function findOnPath(names) {
  const rawPath = process.env.PATH || process.env.Path || ''
  const dirs = rawPath.split(process.platform === 'win32' ? ';' : ':').filter(Boolean)
  const exts = process.platform === 'win32'
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean)
    : ['']
  for (const name of names) {
    const hasExt = /\.[A-Za-z0-9]+$/.test(name)
    for (const dir of dirs) {
      const candidates = hasExt ? [name] : exts.map(ext => name + ext)
      for (const candidate of candidates) {
        const full = join(dir, candidate)
        if (existsSync(full)) return full
      }
    }
  }
  return ''
}

/** 同步跑一个进程并取输出（用于探测版本，必须短超时） */
function runSync(bin, args, { timeout = 15_000, env = process.env } = {}) {
  return new Promise(resolve => {
    execFile(bin, args, { timeout, windowsHide: true, env, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => resolve({
        ok: !error,
        code: error?.code ?? 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
        error: error ? String(error.message || error) : '',
      }))
  })
}

/** 读某个解释器的版本，不合格返回 null */
async function probePython(bin) {
  if (!bin) return null
  const res = await runSync(bin, ['-c', 'import sys;print("%d.%d"%sys.version_info[:2])'])
  if (!res.ok) return null
  const m = /^(\d+)\.(\d+)/.exec(res.stdout.trim())
  if (!m) return null
  const version = `${m[1]}.${m[2]}`
  const [major, minor] = [Number(m[1]), Number(m[2])]
  const ok = major > MIN_PYTHON[0] || (major === MIN_PYTHON[0] && minor >= MIN_PYTHON[1])
  return { path: bin, version, ok }
}

/**
 * 找出本机所有候选 Python，按优先级排序并标注来源。
 * 不做安装、不改磁盘，只读探测，供界面展示与安装选择。
 */
export async function detectPythons(stateHomeDir) {
  const paths = runtimePaths(stateHomeDir)
  const candidates = []
  const explicit = String(process.env.DUMATE_PYTHON || '').trim()
  if (explicit) candidates.push({ source: 'env:DUMATE_PYTHON', path: explicit })
  candidates.push({ source: 'managed', path: paths.python })
  const project = String(process.env.DUMATE_WORKSPACE || '').trim() || process.cwd()
  candidates.push({ source: 'workspace', path: join(project, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python') })
  candidates.push({ source: 'workspace-parent', path: join(dirname(project), '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python') })
  if (process.platform === 'win32') {
    const found = findOnPath(['python', 'python3'])
    if (found) candidates.push({ source: 'PATH', path: found })
  } else {
    const found = findOnPath(['python3', 'python'])
    if (found) candidates.push({ source: 'PATH', path: found })
  }

  const seen = new Set()
  const result = []
  for (const item of candidates) {
    if (!item.path || seen.has(item.path.toLowerCase())) continue
    seen.add(item.path.toLowerCase())
    if (!existsSync(item.path)) continue
    const probed = await probePython(item.path)
    if (!probed) continue
    result.push({ ...probed, source: item.source })
  }
  return result
}

/** 选一个可用来建 venv 的 Python：优先非托管、版本合格 */
export async function pickBasePython(stateHomeDir) {
  const all = await detectPythons(stateHomeDir)
  const usable = all.filter(p => p.ok)
  if (usable.length === 0) return null
  // 托管 venv 里已有的解释器也能当基线（重建时有用），但优先用系统 Python 以免版本锁死
  return usable.find(p => p.source !== 'managed') || usable[0]
}

async function playwrightVersion(python) {
  const res = await runSync(python, ['-c', "import importlib.metadata as m;print(m.version('playwright'))"], { timeout: 20_000 })
  return res.ok ? res.stdout.trim() : ''
}

/** 检查某个解释器是否已装 playwright，供"能不能直接跑"的判断使用 */
export async function probePythonRuntime(python) {
  const bin = String(python || '').trim()
  if (!bin || !existsSync(bin)) return { ok: false, playwright: '', reason: '解释器不存在' }
  const playwright = await playwrightVersion(bin)
  return { ok: Boolean(playwright), playwright, reason: playwright ? '' : '未安装 playwright 包' }
}

function chromiumDirs(browsersPath) {
  if (!existsSync(browsersPath)) return []
  try {
    return readdirSync(browsersPath).filter(name => name.startsWith('chromium-'))
  } catch {
    return []
  }
}

/**
 * 读运行时状态。只读，不安装。
 * @param {string} stateHomeDir 状态目录（DSH_HOME）
 * @returns 结构化状态，供接口与界面直接渲染
 */
export async function readRuntimeStatus(stateHomeDir) {
  const paths = runtimePaths(stateHomeDir)
  const pythons = await detectPythons(stateHomeDir)
  const base = pythons.find(p => p.ok) || null
  const venvExists = existsSync(paths.python)
  const venvVersion = venvExists ? (await probePython(paths.python))?.version || '' : ''
  const playwright = venvExists ? await playwrightVersion(paths.python) : ''
  const browsers = chromiumDirs(paths.browsers)
  const usingManagedBrowsers = String(process.env.PLAYWRIGHT_BROWSERS_PATH || '') === paths.browsers
  // 用户自己设了浏览器目录时，我们无法确定里面有没有 Chromium，此时只以 venv + playwright 为准
  const customBrowsersPath = String(process.env.PLAYWRIGHT_BROWSERS_PATH || '').trim() && !usingManagedBrowsers
  const chromiumOk = browsers.length > 0 || Boolean(customBrowsersPath)
  const ready = Boolean(venvExists && playwright && chromiumOk)

  const notes = []
  if (!base) notes.push('本机没有可用的 Python（需要 3.9 及以上）')
  if (!venvExists) notes.push('尚未创建托管虚拟环境')
  else if (!playwright) notes.push('虚拟环境里没有 playwright 包')
  if (venvExists && playwright && browsers.length === 0) notes.push('Chromium 尚未下载')

  return {
    ready,
    python: {
      found: pythons.length > 0,
      base: base ? { path: base.path, version: base.version, source: base.source } : null,
      candidates: pythons.map(p => ({ path: p.path, version: p.version, source: p.source, ok: p.ok })),
      minVersion: MIN_PYTHON.join('.'),
    },
    venv: { dir: paths.venvDir, exists: venvExists, python: paths.python, version: venvVersion },
    playwright: { installed: Boolean(playwright), version: playwright },
    chromium: {
      installed: browsers.length > 0,
      dir: paths.browsers,
      versions: browsers,
      // 若用户自己设了 PLAYWRIGHT_BROWSERS_PATH，就不再强推托管目录
      usingManagedPath: usingManagedBrowsers,
    },
    notes,
  }
}

function runStreaming(bin, args, { env = process.env, onLog = () => {}, signal = null, timeout = 30 * 60_000 } = {}) {
  return new Promise(resolve => {
    let child
    try {
      child = spawn(bin, args, { env, windowsHide: true })
    } catch (error) {
      resolve({ ok: false, code: -1, error: String(error?.message || error) })
      return
    }
    let output = ''
    const timer = setTimeout(() => {
      output += '\n[超时] 命令执行超时，已终止。'
      try { child.kill('SIGKILL') } catch {}
    }, timeout)
    const onAbort = () => { try { child.kill('SIGKILL') } catch {} }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    const pipe = chunk => {
      const text = chunk.toString()
      output += text
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (trimmed) onLog(trimmed)
      }
    }
    child.stdout?.on('data', pipe)
    child.stderr?.on('data', pipe)
    child.on('error', error => {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
      resolve({ ok: false, code: -1, error: String(error?.message || error), output })
    })
    child.on('close', code => {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
      resolve({ ok: code === 0, code, output })
    })
  })
}

/** 真实启动一次 Chromium，确认依赖齐全（这是唯一可信的"就绪"判据） */
async function verifyChromium(python, browsersPath, { onLog, signal } = {}) {
  const script = [
    'from playwright.sync_api import sync_playwright',
    'p = sync_playwright().start()',
    'b = p.chromium.launch()',
    'print("CHROMIUM_OK " + b.version)',
    'b.close()',
    'p.stop()',
  ].join('\n')
  const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsersPath }
  const res = await runStreaming(python, ['-X', 'utf8', '-c', script], { env, onLog, signal, timeout: 120_000 })
  if (!res.ok || !/CHROMIUM_OK/.test(res.output)) {
    throw new PythonRuntimeError('Chromium 启动自检失败：' + (res.error || res.output.trim().split(/\r?\n/).slice(-3).join(' / ')))
  }
  return /CHROMIUM_OK\s+(\S+)/.exec(res.output)?.[1] || ''
}

/**
 * 一键安装/修复托管运行时。幂等：已就绪的步骤会跳过。
 * @param {string} stateHomeDir 状态目录（DSH_HOME）
 * @param {{onLog?: (line: string) => void, onStep?: (step: string, label: string) => void, signal?: AbortSignal, force?: boolean}} options
 */
export async function installRuntime(stateHomeDir, options = {}) {
  const { onLog = () => {}, onStep = () => {}, signal = null, force = false } = options
  const paths = runtimePaths(stateHomeDir)
  const log = line => onLog(String(line))

  const base = await pickBasePython(stateHomeDir)
  if (!base) {
    throw new PythonRuntimeError(
      `未找到 Python ${MIN_PYTHON.join('.')}+。请先安装 Python（安装时勾选 "Add python.exe to PATH"）后重试，`
      + '或设置环境变量 DUMATE_PYTHON 指向已有的 python.exe。',
    )
  }
  log(`使用 Python ${base.version}（${base.path}）`)

  // 1) 虚拟环境
  if (force && existsSync(paths.venvDir)) {
    onStep('venv', '重建虚拟环境')
    await rm(paths.venvDir, { recursive: true, force: true }).catch(() => {})
  }
  if (!existsSync(paths.python)) {
    onStep('venv', '创建虚拟环境')
    await mkdir(dirname(paths.venvDir), { recursive: true })
    const res = await runStreaming(base.path, ['-m', 'venv', paths.venvDir], { onLog: log, signal })
    if (!res.ok) throw new PythonRuntimeError('创建虚拟环境失败：' + (res.error || res.output.trim().split(/\r?\n/).slice(-3).join(' / ')))
  } else {
    log('虚拟环境已存在，跳过创建')
  }

  // 2) playwright 包
  let pw = await playwrightVersion(paths.python)
  if (!pw || force) {
    onStep('pip', '安装 playwright 包')
    let lastError = ''
    for (const index of PIP_INDEXES) {
      const args = ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', 'playwright']
      if (index) args.push('-i', index)
      if (force) args.push('--upgrade')
      log(index ? `pip 安装（镜像源 ${index}）…` : 'pip 安装（默认源）…')
      const res = await runStreaming(paths.python, args, { onLog: log, signal })
      if (res.ok) { lastError = ''; break }
      lastError = res.error || res.output.trim().split(/\r?\n/).slice(-3).join(' / ')
      log('该源安装失败，尝试下一个源…')
    }
    if (lastError) throw new PythonRuntimeError('安装 playwright 失败：' + lastError)
    pw = await playwrightVersion(paths.python)
    if (!pw) throw new PythonRuntimeError('playwright 安装后仍无法导入，请检查虚拟环境。')
    log(`playwright ${pw} 已安装`)
  } else {
    log(`playwright ${pw} 已存在，跳过安装`)
  }

  // 3) Chromium
  await mkdir(paths.browsers, { recursive: true })
  let installed = chromiumDirs(paths.browsers)
  if (installed.length === 0 || force) {
    onStep('chromium', '下载 Chromium')
    let lastError = ''
    for (const host of PLAYWRIGHT_HOSTS) {
      const args = ['-m', 'playwright', 'install', 'chromium']
      const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: paths.browsers }
      if (host) env.PLAYWRIGHT_DOWNLOAD_HOST = host
      log(host ? `下载 Chromium（镜像 ${host}）…` : '下载 Chromium（默认源）…')
      const res = await runStreaming(paths.python, args, { env, onLog: log, signal, timeout: 45 * 60_000 })
      if (res.ok) { lastError = ''; break }
      lastError = res.error || res.output.trim().split(/\r?\n/).slice(-3).join(' / ')
      log('该下载源失败，尝试下一个源…')
    }
    if (lastError) throw new PythonRuntimeError('下载 Chromium 失败：' + lastError)
    installed = chromiumDirs(paths.browsers)
  } else {
    log('Chromium 已存在，跳过下载')
  }

  // 4) 真实启动自检
  onStep('verify', '启动自检')
  const version = await verifyChromium(paths.python, paths.browsers, { onLog: log, signal })
  log(`自检通过：Chromium ${version}`)

  // 统一让后续录制器使用托管浏览器目录
  process.env.PLAYWRIGHT_BROWSERS_PATH = paths.browsers

  return await readRuntimeStatus(stateHomeDir)
}

/**
 * 若托管运行时可用，则把 PLAYWRIGHT_BROWSERS_PATH 指向托管目录。
 * 用户已显式设置时不覆盖，避免打断他们自己的 Playwright 安装。
 */
export function adoptManagedBrowsers(stateHomeDir) {
  const paths = runtimePaths(stateHomeDir)
  if (String(process.env.PLAYWRIGHT_BROWSERS_PATH || '').trim()) return false
  if (!existsSync(paths.browsers)) return false
  if (chromiumDirs(paths.browsers).length === 0) return false
  process.env.PLAYWRIGHT_BROWSERS_PATH = paths.browsers
  return true
}
