// 唯一的原子 JSON 读写实现（说明书 T02 / 4.2 节）。
// 所有“读-改-写”必须经过 updateJson：同进程内按文件路径排队，避免并发更新丢数据。
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])
const RENAME_RETRY_TIMES = 5
const RENAME_RETRY_BASE_MS = 25

// 每个绝对路径一条串行链；链上的 Promise 永不 reject，避免未处理的拒绝。
const fileLocks = new Map()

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

/** 兼容两种传参：{ log } 选项对象，或直接传日志函数。 */
function normalizeOptions(options) {
  if (typeof options === 'function') return { log: options }
  if (options && typeof options === 'object') return options
  return {}
}

/** 损坏文件改名格式：<文件名>.corrupt-<ISO 时间戳去掉冒号> */
export function corruptPathFor(file) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return `${file}.corrupt-${stamp}`
}

function tempPathFor(file) {
  const suffix = `${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`
  return join(dirname(file), `.${basename(file)}.${suffix}.tmp`)
}

async function renameWithRetry(from, to, log) {
  let lastError = null
  for (let attempt = 0; attempt <= RENAME_RETRY_TIMES; attempt += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      if (!error || !RENAME_RETRY_CODES.has(error.code)) throw error
      lastError = error
      if (attempt === RENAME_RETRY_TIMES) break
      const waitMs = RENAME_RETRY_BASE_MS * (attempt + 1)
      writeLog(log, 'debug', 'store', `重命名 JSON 失败，${waitMs} 毫秒后重试（第 ${attempt + 1} 次）：${to}`, {
        code: error.code,
      })
      await sleep(waitMs)
    }
  }
  throw lastError
}

/**
 * 读取 JSON。文件不存在返回 fallback；内容损坏时把原文件改名为
 * <名>.corrupt-<时间戳>、记 err 日志并返回 fallback。
 */
export async function readJson(file, fallback, options = {}) {
  const settings = normalizeOptions(options)
  const log = settings.log
  const target = resolve(file)
  let text
  try {
    text = await readFile(target, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return fallback
    writeLog(log, 'err', 'store', `读取 JSON 失败：${target}`, { error: describeError(error) })
    throw error
  }

  try {
    return JSON.parse(text)
  } catch (parseError) {
    const backup = corruptPathFor(target)
    try {
      await rename(target, backup)
    } catch (renameError) {
      writeLog(log, 'err', 'store', `JSON 损坏且备份失败：${target}`, {
        parse: describeError(parseError),
        rename: describeError(renameError),
      })
      return fallback
    }
    writeLog(log, 'err', 'store', `JSON 损坏，已备份为 ${backup}`, { error: describeError(parseError) })
    return fallback
  }
}

/**
 * 原子写入 JSON：先写同目录临时文件（flag: wx），再 rename 覆盖目标文件。
 * Windows 上 EPERM/EBUSY/EACCES 重试 5 次；最终失败抛错，绝不退回非原子写。
 */
async function writeJsonUnlocked(target, value, settings) {
  const log = settings.log
  let tempPath = null
  try {
    const text = `${JSON.stringify(value, null, 2)}\n`
    await mkdir(dirname(target), { recursive: true })
    tempPath = tempPathFor(target)
    await writeFile(tempPath, text, { encoding: 'utf8', flag: 'wx' })
    await renameWithRetry(tempPath, target, log)
    tempPath = null
  } catch (error) {
    writeLog(log, 'err', 'store', `写入 JSON 失败：${target}`, { error: describeError(error) })
    if (tempPath) {
      try {
        await unlink(tempPath)
      } catch (cleanupError) {
        // R3 的例外：删除临时文件失败只记 debug。
        writeLog(log, 'debug', 'store', `清理临时文件失败：${tempPath}`, { error: describeError(cleanupError) })
      }
    }
    throw error
  }
}

function withFileLock(key, task) {
  const previous = fileLocks.get(key) || Promise.resolve()
  let release = () => {}
  const gate = new Promise(resolveGate => {
    release = resolveGate
  })
  const tail = previous.then(() => gate)
  fileLocks.set(key, tail)
  return previous.then(async () => {
    try {
      return await task()
    } finally {
      release()
      if (fileLocks.get(key) === tail) fileLocks.delete(key)
    }
  })
}

/** 原子写入入口：同一文件的并发写入按提交顺序串行执行，后写覆盖先写。 */
export async function writeJson(file, value, options = {}) {
  const target = resolve(file)
  const settings = normalizeOptions(options)
  return await withFileLock(target, () => writeJsonUnlocked(target, value, settings))
}

/**
 * 按文件路径串行执行“读 → fn(old) → 写”，返回新值。
 * fn 抛错时同样释放锁，后续更新继续排队执行。
 */
export async function updateJson(file, fallback, fn, options = {}) {
  const target = resolve(file)
  const settings = normalizeOptions(options)
  return await withFileLock(target, async () => {
    const old = await readJson(target, fallback, settings)
    const next = await fn(old)
    await writeJsonUnlocked(target, next, settings)
    return next
  })
}
