// 源码登录接口识别（说明书 5.3.2 / T10）。
// 只读扫描源码目录里以字符串写出的登录地址；不执行源码、不改动任何文件。
import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'

import { log as defaultLog } from '../log.mjs'

/** 一次扫描最多检查的源码文件数 */
export const MAX_SCAN_FILES = 3000
/** 单个源码文件的最大字节数，超过时跳过 */
export const MAX_FILE_BYTES = 512 * 1024
/** 参与登录地址识别的源码扩展名 */
export const LOGIN_FILE_EXTENSIONS = Object.freeze([
  '.js', '.ts', '.jsx', '.tsx', '.vue', '.py', '.java', '.kt',
])

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'target', 'coverage', '.venv', 'venv'])
const LOGIN_PATH_WORDS = /login|signin|auth\/token|oauth\/token/i
const PATH_START = /^(?:\/|https?:\/\/)/i
const QUOTED_STRING = /(['"`])([^'"`\r\n]{1,300})\1/g

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 按登录路径推断登录方式：路径里含 api、token 或 json 的按 JSON 接口处理，其余按表单处理。
 * 只用于给出初始候选，真正的判定仍以服务器响应为准。
 */
export function inferLoginMode(path) {
  return /api|token|json/i.test(String(path ?? '')) ? 'json' : 'form'
}

/** 在源码文本里找第一个“引号内、以 / 或 http 开头、含登录关键字”的地址。 */
function findLoginPath(text) {
  QUOTED_STRING.lastIndex = 0
  let match = QUOTED_STRING.exec(text)
  while (match) {
    const candidate = match[2].trim()
    if (candidate && PATH_START.test(candidate) && LOGIN_PATH_WORDS.test(candidate)) return candidate
    match = QUOTED_STRING.exec(text)
  }
  return ''
}

async function scanFile(file, logger) {
  let info
  try {
    info = await stat(file)
  } catch (error) {
    await logger.warn('login', `读取源码文件信息失败，已跳过：${file}`, { error: describeError(error) })
    return null
  }
  if (!info.isFile() || info.size > MAX_FILE_BYTES) return null

  let text
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    await logger.warn('login', `读取源码文件失败，已跳过：${file}`, { error: describeError(error) })
    return null
  }

  const path = findLoginPath(text)
  if (!path) return null
  return { path, mode: inferLoginMode(path), file }
}

/**
 * 扫描源码目录，返回第一个识别到的登录地址 { path, mode, file }；没有识别到返回 null。
 * options.log 可注入日志实现；目录或文件读不了时记 warn 并继续（R3）。
 */
export async function detectLoginFromSource(sourceDir, options = {}) {
  const logger = options.log ?? defaultLog
  if (typeof sourceDir !== 'string' || !sourceDir.trim()) return null

  const root = resolve(sourceDir.trim())
  try {
    const info = await stat(root)
    if (!info.isDirectory()) return null
  } catch (error) {
    await logger.warn('login', `源码目录无法读取，已跳过源码识别：${root}`, { error: describeError(error) })
    return null
  }

  const stack = [root]
  let visited = 0
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      await logger.warn('login', `读取源码目录失败，已跳过：${dir}`, { error: describeError(error) })
      continue
    }
    entries.sort((left, right) => (left.name < right.name ? -1 : 1))
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) stack.push(join(dir, entry.name))
        continue
      }
      if (!entry.isFile()) continue
      if (!LOGIN_FILE_EXTENSIONS.includes(extname(entry.name).toLowerCase())) continue
      if (visited >= MAX_SCAN_FILES) return null
      visited += 1
      const found = await scanFile(join(dir, entry.name), logger)
      if (found) return found
    }
  }
  return null
}
