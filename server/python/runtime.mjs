// Python 与 Playwright 运行时（说明书 T04 / R5）。
// 只按受控顺序选择解释器：DUMATE_PYTHON → 状态目录下的托管虚拟环境 → PATH。
// 不再查找工作区或其上级目录的 .venv，也不再查找启动目录下的旧脚本目录。
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { AppError } from '../errors.mjs'
import { resolveStateDir } from '../paths.mjs'
import { run } from '../process.mjs'

/** 插件根目录（本文件位于 <插件目录>/server/python/runtime.mjs） */
export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** 插件内置 Python 脚本白名单；make_zip.py 由 T23 创建，先加入白名单 */
export const SCRIPT_NAMES = Object.freeze([
  'recorder.py',
  'dom_probe.py',
  'site_walk.py',
  'case_template.py',
  'unpack_project.py',
  'make_zip.py',
])

/** 安装时固定的 playwright 版本；升级只改这一个常量 */
export const PLAYWRIGHT_VERSION = '1.49.1'

/** 建虚拟环境要求的最低 Python 版本 */
export const MIN_PYTHON = Object.freeze([3, 9])

/** pip 源顺序：官方源 → 清华镜像 */
const PIP_INDEXES = ['', 'https://pypi.tuna.tsinghua.edu.cn/simple']

/** Chromium 下载源顺序：官方源 → npmmirror */
const PLAYWRIGHT_DOWNLOAD_HOSTS = ['', 'https://registry.npmmirror.com/-/binary/playwright']

/** 所有 Python 调用统一使用的隔离参数 */
const PYTHON_FLAGS = Object.freeze(['-I', '-X', 'utf8'])

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function firstLine(text) {
  return String(text || '').trim().split(/\r?\n/)[0]?.trim() || ''
}

function lastLines(text, count = 3) {
  return String(text || '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(-count)
    .join(' / ')
}

/** 把一次 run 的结果整理成可直接展示的失败原因 */
function describeRun(result) {
  if (result.cancelled) return '操作已取消'
  if (result.timedOut) return '命令执行超时'
  return lastLines(result.stderr) || lastLines(result.stdout) || `退出码 ${result.code}`
}

function isVersionAtLeast(version, minimum) {
  const match = /^(\d+)\.(\d+)/.exec(String(version || '').trim())
  if (!match) return false
  const major = Number(match[1])
  const minor = Number(match[2])
  return major > minimum[0] || (major === minimum[0] && minor >= minimum[1])
}

/** 托管虚拟环境里的解释器路径（不判断是否存在） */
export function venvPython(venvDir) {
  const binDir = join(venvDir, process.platform === 'win32' ? 'Scripts' : 'bin')
  return join(binDir, process.platform === 'win32' ? 'python.exe' : 'python')
}

/** 状态目录下的运行时路径 */
export function runtimePaths(stateDir) {
  const root = join(stateDir, 'python')
  const venvDir = join(root, '.venv')
  return { root, venvDir, python: venvPython(venvDir), browsers: join(root, 'browsers') }
}

/** 在 PATH 里查可执行文件；Windows 会按 PATHEXT 补后缀 */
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

/** 按 R5 顺序列出候选解释器（不判断是否存在） */
function pythonCandidates(stateDir) {
  const list = []
  const explicit = String(process.env.DUMATE_PYTHON || '').trim()
  if (explicit) list.push({ source: 'DUMATE_PYTHON', path: explicit })
  list.push({ source: 'managed', path: runtimePaths(stateDir).python })
  const onPath = findOnPath(['python3', 'python'])
  if (onPath) list.push({ source: 'PATH', path: onPath })
  return list
}

/**
 * 选择要使用的 Python 解释器路径。
 * 顺序：DUMATE_PYTHON（非空且存在）→ 托管虚拟环境 → PATH。找不到返回空串。
 */
export function pythonPath({ stateDir } = {}) {
  const state = resolve(stateDir || resolveStateDir())
  for (const candidate of pythonCandidates(state)) {
    if (candidate.path && existsSync(candidate.path)) return candidate.path
  }
  return ''
}

/**
 * 返回插件内置脚本的绝对路径。
 * 只接受白名单文件名；任何越界路径都抛 BAD_INPUT。
 */
export function scriptPath(name) {
  const scriptName = String(name ?? '')
  if (!SCRIPT_NAMES.includes(scriptName)) {
    throw new AppError(
      'BAD_INPUT',
      `不支持的 Python 脚本：${scriptName || '（空）'}`,
      '只能调用插件内置 python 目录中的脚本，请重新安装插件后再试。',
    )
  }
  const scriptDir = resolve(PLUGIN_ROOT, 'python')
  const target = resolve(scriptDir, scriptName)
  const inside = relative(scriptDir, target)
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) {
    throw new AppError(
      'BAD_INPUT',
      `Python 脚本路径越界：${scriptName}`,
      '只能调用插件内置 python 目录中的脚本，请重新安装插件后再试。',
    )
  }
  return target
}

async function probeVersion(python) {
  try {
    const result = await run(
      python,
      [...PYTHON_FLAGS, '-c', 'import sys;print(sys.version.split()[0])'],
      { timeoutMs: 15_000 },
    )
    if (result.code !== 0) return { version: '', error: describeRun(result) }
    const version = firstLine(result.stdout)
    return version ? { version, error: '' } : { version: '', error: '没有输出版本号' }
  } catch (error) {
    // 探测失败不抛出，由调用方写入 problems（用户可见）。
    return { version: '', error: describeError(error) }
  }
}

async function probePlaywright(python) {
  try {
    const result = await run(
      python,
      [...PYTHON_FLAGS, '-c', "import importlib.metadata as m;print(m.version('playwright'))"],
      { timeoutMs: 20_000 },
    )
    if (result.code !== 0) return { version: '', error: describeRun(result) }
    const version = firstLine(result.stdout)
    return version ? { version, error: '' } : { version: '', error: '没有输出版本号' }
  } catch (error) {
    return { version: '', error: describeError(error) }
  }
}

/** 列出托管浏览器目录下的 chromium-* 目录；读盘失败通过 error 返回给调用方 */
function chromiumDirs(browsersPath) {
  if (!existsSync(browsersPath)) return { dirs: [], error: '' }
  try {
    const dirs = readdirSync(browsersPath).filter(name => name.startsWith('chromium-'))
    return { dirs, error: '' }
  } catch (error) {
    return { dirs: [], error: describeError(error) }
  }
}

/**
 * 读运行时状态，只读探测、不安装。
 * 返回 { ready, python: { path, version, source }, playwright: { version }, chromium: { installed }, problems }。
 */
export async function status({ stateDir, refresh } = {}) {
  // 当前实现不做缓存，refresh 参数保留给后续接入缓存的调用方。
  void refresh
  const state = resolve(stateDir || resolveStateDir())
  const paths = runtimePaths(state)
  const problems = []
  const explicit = String(process.env.DUMATE_PYTHON || '').trim()
  if (explicit && !existsSync(explicit)) {
    problems.push('环境变量 DUMATE_PYTHON 指向的文件不存在，已改用其他来源。')
  }

  const selected = pythonCandidates(state).find(item => item.path && existsSync(item.path)) || null
  let version = ''
  if (!selected) {
    problems.push(`没有找到可用的 Python（需要 ${MIN_PYTHON.join('.')} 及以上）。请安装 Python 或设置 DUMATE_PYTHON。`)
  } else {
    const probe = await probeVersion(selected.path)
    version = probe.version
    if (!version) problems.push(`Python 版本检测失败：${probe.error}`)
    else if (!isVersionAtLeast(version, MIN_PYTHON)) {
      problems.push(`Python 版本过低（${version}），需要 ${MIN_PYTHON.join('.')} 及以上。`)
    }
  }

  let playwrightVersion = ''
  if (selected && version) {
    const probe = await probePlaywright(selected.path)
    playwrightVersion = probe.version
    if (!playwrightVersion) problems.push('未检测到 playwright 包。')
  }

  const browsers = chromiumDirs(paths.browsers)
  if (browsers.error) problems.push(`读取浏览器目录失败：${browsers.error}`)
  if (browsers.dirs.length === 0) problems.push('尚未下载 Chromium。')

  return {
    ready: Boolean(
      selected
      && version
      && isVersionAtLeast(version, MIN_PYTHON)
      && playwrightVersion
      && browsers.dirs.length > 0,
    ),
    python: {
      path: selected?.path || '',
      version,
      source: selected?.source || '',
    },
    playwright: { version: playwrightVersion },
    chromium: { installed: browsers.dirs.length > 0 },
    problems,
  }
}

function ensureNotCancelled(signal) {
  if (signal && signal.aborted) throw new Error('安装已取消。')
}

/** 选出能创建虚拟环境的基线解释器；force 重建时跳过托管环境自身 */
async function pickBasePython(stateDir, { force = false } = {}) {
  for (const candidate of pythonCandidates(stateDir)) {
    if (force && candidate.source === 'managed') continue
    if (!candidate.path || !existsSync(candidate.path)) continue
    const probe = await probeVersion(candidate.path)
    if (probe.version && isVersionAtLeast(probe.version, MIN_PYTHON)) {
      return { ...candidate, version: probe.version }
    }
  }
  return null
}

/**
 * 一键安装/修复托管运行时。
 * 步骤：创建 venv → 升级 pip → 安装固定版本的 playwright → 下载 Chromium。
 * T05 完成后由全局后台任务 runtime.install 调用本函数。
 * @param {{force?: boolean, stateDir?: string, signal?: AbortSignal, onLog?: (line: string) => void}} options
 */
export async function install(options = {}) {
  const { force = false, stateDir, signal = null, onLog } = options
  const note = typeof onLog === 'function' ? line => onLog(String(line)) : () => {}
  const state = resolve(stateDir || resolveStateDir())
  const paths = runtimePaths(state)

  const base = await pickBasePython(state, { force })
  if (!base) {
    throw new Error(
      `未找到 Python ${MIN_PYTHON.join('.')} 及以上的解释器。请先安装 Python 并勾选“Add python.exe to PATH”，`
      + '或设置环境变量 DUMATE_PYTHON 指向可用的 python.exe。',
    )
  }
  note(`使用 Python ${base.version}（${base.path}）`)

  // 1) 虚拟环境
  ensureNotCancelled(signal)
  if (force && existsSync(paths.venvDir)) {
    note('[1/4] 删除旧的虚拟环境…')
    try {
      await rm(paths.venvDir, { recursive: true, force: true, maxRetries: 3 })
    } catch (error) {
      throw new Error(`删除旧虚拟环境失败：${describeError(error)}。请关闭占用该目录的程序后重试。`)
    }
  }
  if (existsSync(paths.python)) {
    note('[1/4] 虚拟环境已存在，跳过创建。')
  } else {
    note('[1/4] 创建虚拟环境…')
    await mkdir(dirname(paths.venvDir), { recursive: true })
    const result = await run(base.path, [...PYTHON_FLAGS, '-m', 'venv', paths.venvDir], {
      signal,
      timeoutMs: 5 * 60_000,
      onStderrLine: note,
    })
    if (result.cancelled) throw new Error('安装已取消。')
    if (result.code !== 0) throw new Error(`创建虚拟环境失败：${describeRun(result)}`)
  }

  // 2) pip
  ensureNotCancelled(signal)
  note('[2/4] 升级 pip…')
  const pipResult = await run(
    paths.python,
    [...PYTHON_FLAGS, '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--upgrade', 'pip'],
    { signal, timeoutMs: 10 * 60_000, onStderrLine: note },
  )
  if (pipResult.cancelled) throw new Error('安装已取消。')
  if (pipResult.code !== 0) throw new Error(`升级 pip 失败：${describeRun(pipResult)}`)

  // 3) playwright 包
  ensureNotCancelled(signal)
  note(`[3/4] 安装 playwright ${PLAYWRIGHT_VERSION}…`)
  const existingPlaywright = await probePlaywright(paths.python)
  if (!force && existingPlaywright.version === PLAYWRIGHT_VERSION) {
    note(`playwright ${PLAYWRIGHT_VERSION} 已存在，跳过安装。`)
  } else {
    let lastError = ''
    for (const index of PIP_INDEXES) {
      ensureNotCancelled(signal)
      const args = [
        ...PYTHON_FLAGS, '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input',
        `playwright==${PLAYWRIGHT_VERSION}`,
      ]
      if (index) args.push('-i', index)
      note(index ? `使用清华镜像安装 playwright：${index}` : '使用官方源安装 playwright…')
      const result = await run(paths.python, args, {
        signal,
        timeoutMs: 15 * 60_000,
        onStderrLine: note,
      })
      if (result.cancelled) throw new Error('安装已取消。')
      if (result.code === 0) {
        lastError = ''
        break
      }
      lastError = describeRun(result)
      note('该源安装失败，准备下一个源。')
    }
    if (lastError) throw new Error(`安装 playwright 失败：${lastError}`)
  }

  // 4) Chromium
  ensureNotCancelled(signal)
  note('[4/4] 下载 Chromium…')
  const existingBrowsers = chromiumDirs(paths.browsers)
  if (existingBrowsers.error) note(`读取浏览器目录失败，将重新下载：${existingBrowsers.error}`)
  if (!force && existingBrowsers.dirs.length > 0) {
    note('Chromium 已存在，跳过下载。')
  } else {
    await mkdir(paths.browsers, { recursive: true })
    let lastError = ''
    for (const host of PLAYWRIGHT_DOWNLOAD_HOSTS) {
      ensureNotCancelled(signal)
      const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: paths.browsers }
      if (host) env.PLAYWRIGHT_DOWNLOAD_HOST = host
      else delete env.PLAYWRIGHT_DOWNLOAD_HOST
      note(host ? `使用 npmmirror 下载 Chromium：${host}` : '使用官方源下载 Chromium…')
      const result = await run(paths.python, [...PYTHON_FLAGS, '-m', 'playwright', 'install', 'chromium'], {
        signal,
        env,
        timeoutMs: 45 * 60_000,
        onStderrLine: note,
      })
      if (result.cancelled) throw new Error('安装已取消。')
      if (result.code === 0) {
        lastError = ''
        break
      }
      lastError = describeRun(result)
      note('该下载源失败，准备下一个源。')
    }
    if (lastError) throw new Error(`下载 Chromium 失败：${lastError}`)
  }

  // 后续录制器统一使用托管浏览器目录；用户自己设置时仍会被此处覆盖为插件目录。
  process.env.PLAYWRIGHT_BROWSERS_PATH = paths.browsers
  note('运行环境安装完成。')
  return await status({ stateDir: state })
}
