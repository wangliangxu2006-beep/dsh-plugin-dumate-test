// 统一日志：写入 <stateDir>/logs/zhice-YYYY-MM-DD.log，每行一个 JSON（说明书 T03）。
// 所有写盘操作串行排队，避免同一文件多行交错；写盘失败用 console.error 暴露原因，不静默吞错。
import { appendFile, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, logsDir } from './paths.mjs'
import { sanitizePayload } from './sanitize.mjs'

/** 日志保留天数：只删除日期早于 14 天前的文件。 */
export const LOG_RETENTION_DAYS = 14

const LOG_FILE_PATTERN = /^zhice-(\d{4})-(\d{2})-(\d{2})\.log$/

// 测试可注入时钟；默认跟随系统本地时间。
let clock = null
let writeQueue = Promise.resolve()
let initialCleanup = null

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

function dateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function fileNameFor(date) {
  return `zhice-${dateKey(date)}.log`
}

function nowDate() {
  const value = typeof clock === 'function' ? clock() : new Date()
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? new Date() : date
}

function normalizeNow(value) {
  if (value === undefined) return nowDate()
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value)
  if (Number.isNaN(date.getTime())) throw new RangeError('now 不是有效日期')
  return date
}

/**
 * 写一行日志。extra 先脱敏；message 里的敏感片段也会被替换。
 * 无论成功失败，返回的 Promise 都会 resolve；写盘失败时用 console.error 输出原因。
 */
async function appendEntry(level, scope, message, extra) {
  const date = nowDate()
  const dir = logsDir()
  const file = join(dir, fileNameFor(date))
  const line = `${JSON.stringify({
    at: date.toISOString(),
    level,
    scope: sanitizePayload(String(scope ?? '')),
    message: sanitizePayload(String(message ?? '')),
    extra: extra === undefined ? null : sanitizePayload(extra),
  })}\n`
  await ensureDir(dir)
  await appendFile(file, line, { encoding: 'utf8', flag: 'a' })
}

// 串行队列：前一条失败也要继续执行后面的写入，失败原因直接输出到控制台。
function enqueueEntry(level, scope, message, extra) {
  const task = writeQueue.then(() => appendEntry(level, scope, message, extra))
  writeQueue = task.then(
    () => undefined,
    error => {
      console.error('[zhice] 写日志失败：', error)
    },
  )
  return writeQueue
}

/**
 * 清理 logs/ 下过期的日志文件。
 * 只处理 zhice-YYYY-MM-DD.log；日期早于 14 天前的文件删除。返回 { removed, failed }。
 */
export async function cleanupOldLogs({ now } = {}) {
  const current = normalizeNow(now)
  const cutoff = new Date(current.getFullYear(), current.getMonth(), current.getDate() - LOG_RETENTION_DAYS)
  const cutoffKey = dateKey(cutoff)
  const dir = logsDir()
  const result = { removed: 0, failed: 0 }

  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return result
    throw error
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue
    const match = LOG_FILE_PATTERN.exec(entry.name)
    if (!match) continue
    const key = `${match[1]}-${match[2]}-${match[3]}`
    if (key >= cutoffKey) continue
    try {
      await unlink(join(dir, entry.name))
      result.removed += 1
    } catch (error) {
      if (error && error.code === 'ENOENT') continue
      result.failed += 1
      await enqueueEntry('err', 'log', `删除过期日志失败：${entry.name}`, { error: describeError(error) })
    }
  }
  return result
}

async function runInitialCleanup() {
  try {
    await cleanupOldLogs()
  } catch (error) {
    // 首次清理失败不能阻止继续写日志，转成 err 日志行记录原因。
    await enqueueEntry('err', 'log', `首次清理旧日志失败：${describeError(error)}`, { stack: error?.stack })
  }
}

// 模块级 Promise：首次写日志时惰性执行一次清理。
function ensureCleanup() {
  if (!initialCleanup) initialCleanup = runInitialCleanup()
  return initialCleanup
}

async function emit(level, scope, message, extra) {
  await ensureCleanup()
  return await enqueueEntry(level, scope, message, extra)
}

/** 调试日志 */
export function debug(scope, message, extra) {
  return emit('debug', scope, message, extra)
}

/** 普通信息日志 */
export function info(scope, message, extra) {
  return emit('info', scope, message, extra)
}

/** 警告日志 */
export function warn(scope, message, extra) {
  return emit('warn', scope, message, extra)
}

/** 错误日志 */
export function err(scope, message, extra) {
  return emit('err', scope, message, extra)
}

/** 对外统一入口：log.debug / info / warn / err */
export const log = Object.freeze({ debug, info, warn, err })

/** 当前日志文件名（basename，如 zhice-2026-12-07.log）。 */
export function currentLogFile() {
  return fileNameFor(nowDate())
}

/** 仅供测试固定时间；传 null 恢复系统时间。 */
export function setLogClock(fn) {
  clock = typeof fn === 'function' ? fn : null
}
