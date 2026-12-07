// 状态目录与目录布局解析（说明书 5.1 / 5.2）。
// 这里只算出路径并按需建目录，不读写任何业务数据。
import { mkdir, readdir, stat, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

import { AppError } from './errors.mjs'

const PROJECT_ID_PATTERN = /^p_[a-z0-9]{10}$/

/** 临时目录的默认保留时长：24 小时 */
export const TMP_MAX_AGE_MS = 24 * 60 * 60 * 1000

function envText(name) {
  const value = process.env[name]
  return typeof value === 'string' ? value.trim() : ''
}

function windowsStateDir() {
  const localAppData = envText('LOCALAPPDATA')
  if (localAppData) return resolve(localAppData, 'zhice')
  return resolve(homedir(), 'AppData', 'Local', 'zhice')
}

/**
 * 解析状态目录，全部返回绝对路径。顺序：
 * 1. DUMATE_STATE_DIR（显式指定，最高优先）
 * 2. DSH_HOME 存在时：<DSH_HOME>/plugins/zhice
 * 3. 按操作系统：Windows 用 LOCALAPPDATA，macOS 用 ~/Library/Application Support，
 *    Linux 用 XDG_DATA_HOME 或 ~/.local/share。
 */
export function resolveStateDir() {
  const explicit = envText('DUMATE_STATE_DIR')
  if (explicit) return resolve(explicit)

  const hostHome = envText('DSH_HOME')
  if (hostHome) return resolve(hostHome, 'plugins', 'zhice')

  if (process.platform === 'win32') return windowsStateDir()
  if (process.platform === 'darwin') return resolve(homedir(), 'Library', 'Application Support', 'zhice')

  const dataHome = envText('XDG_DATA_HOME')
  if (dataHome) return resolve(dataHome, 'zhice')
  return resolve(homedir(), '.local', 'share', 'zhice')
}

/** 按需创建目录（递归），返回绝对路径 */
export async function ensureDir(dir) {
  const target = resolve(dir)
  await mkdir(target, { recursive: true })
  return target
}

/** 按需创建状态目录，返回绝对路径 */
export async function ensureStateDir() {
  return await ensureDir(resolveStateDir())
}

/** 项目目录：<stateDir>/projects/<projectId>。id 必须匹配 p_ 加 10 位小写字母或数字。 */
export function projectDir(id) {
  if (typeof id !== 'string' || !PROJECT_ID_PATTERN.test(id)) {
    throw new AppError(
      'BAD_INPUT',
      '项目 ID 不合法。',
      '请从项目列表重新打开项目；项目 ID 由 p_ 加 10 位小写字母或数字组成。',
    )
  }
  return join(resolveStateDir(), 'projects', id)
}

/** 项目内的文件路径：<projectDir>/<parts...> */
export function projectFile(id, ...parts) {
  return join(projectDir(id), ...parts)
}

/** 临时目录：<stateDir>/tmp（不强制创建） */
export function tmpDir() {
  return join(resolveStateDir(), 'tmp')
}

/** 日志目录：<stateDir>/logs（不强制创建） */
export function logsDir() {
  return join(resolveStateDir(), 'logs')
}

function writeLog(log, level, scope, message, extra) {
  if (typeof log === 'function') {
    log(level, scope, message, extra)
    return
  }
  if (log && typeof log[level] === 'function') {
    log[level](scope, message, extra)
    return
  }
  const suffix = extra === undefined ? '' : ` ${JSON.stringify(extra)}`
  console.error(`[zhice] ${scope}：${message}${suffix}`)
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

async function cleanFile(file, cutoff, log, result) {
  try {
    const info = await stat(file)
    if (info.mtimeMs >= cutoff) return
    await unlink(file)
    result.removed += 1
  } catch (error) {
    if (error && error.code === 'ENOENT') return
    result.failed += 1
    // R3 的例外：清理临时文件失败只记 debug，不影响启动。
    writeLog(log, 'debug', 'paths', `删除临时文件失败：${file}`, { error: describeError(error) })
  }
}

async function cleanDir(dir, cutoff, log, result) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return
    writeLog(log, 'err', 'paths', `读取临时目录失败：${dir}`, { error: describeError(error) })
    throw error
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      await cleanDir(full, cutoff, log, result)
    } else if (entry.isFile()) {
      await cleanFile(full, cutoff, log, result)
    }
  }
}

/**
 * 清理 tmp/ 下超过 maxAgeMs 的文件（含子目录），启动时调用。
 * 返回 { removed, failed }；tmp/ 不存在时返回 { removed: 0, failed: 0 }。
 */
export async function cleanupTmp(maxAgeMs = TMP_MAX_AGE_MS, options = {}) {
  const log = options.log
  const result = { removed: 0, failed: 0 }
  const cutoff = Date.now() - maxAgeMs
  await cleanDir(tmpDir(), cutoff, log, result)
  return result
}
