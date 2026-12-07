// 本机凭据加密存储（说明书 5.4 / T08 实现，T09 加固与验收）。
// secret.key 保存 32 字节随机主密钥，secrets.enc.json 保存 AES-256-GCM 加密后的条目。
// 明文只在 setSecret 入参与 getSecret 返回值中出现；日志里只记录名称与错误原因，不记录值。
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { chmod, open, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { resolveStateDir } from '../paths.mjs'
import { readJson, updateJson } from './json-file.mjs'

/** 主密钥文件名 */
export const SECRET_KEY_FILE_NAME = 'secret.key'
/** 加密凭据文件名 */
export const SECRETS_FILE_NAME = 'secrets.enc.json'
/** 凭据文件版本号 */
export const SECRETS_SCHEMA_VERSION = 2

const KEY_BYTES = 32
const IV_BYTES = 12
const MAX_KEY_NAME = 300
const UNIX_KEY_FILE_MODE = 0o600

// 同一进程内按文件路径缓存主密钥，避免并发时生成两把不同的密钥。
const keyCache = new Map()

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

/** 加密凭据文件路径；导出给测试断言文件内容。 */
export function secretsFilePath() {
  return join(resolveStateDir(), SECRETS_FILE_NAME)
}

/** 本机主密钥文件路径；导出给测试断言文件长度与权限。 */
export function keyFilePath() {
  return join(resolveStateDir(), SECRET_KEY_FILE_NAME)
}

function emptyStore() {
  return { schemaVersion: SECRETS_SCHEMA_VERSION, items: {} }
}

/** 只接受普通对象形式的条目；损坏的结构按空处理，由 readJson 记录读取错误。 */
function normalizeStore(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyStore()
  const items = raw.items && typeof raw.items === 'object' && !Array.isArray(raw.items) ? raw.items : {}
  return { schemaVersion: SECRETS_SCHEMA_VERSION, items: { ...items } }
}

function normalizeKeyName(key) {
  if (typeof key !== 'string' || !key.trim()) {
    throw new AppError('BAD_INPUT', '凭据名称不能为空。', '这是内部调用错误，请把日志文件提供给开发者。')
  }
  if (key.length > MAX_KEY_NAME) {
    throw new AppError('BAD_INPUT', '凭据名称过长。', '这是内部调用错误，请把日志文件提供给开发者。')
  }
  return key
}

function normalizePrefix(prefix) {
  // 空前缀会匹配所有条目，必须拒绝，防止误删全部凭据（T09）。
  if (typeof prefix !== 'string' || !prefix.trim()) {
    throw new AppError(
      'BAD_INPUT',
      '删除凭据时前缀不能为空。',
      '这是内部调用错误，请把日志文件提供给开发者。',
    )
  }
  return normalizeKeyName(prefix)
}

async function readKeyFile(file) {
  const buffer = await readFile(file)
  if (buffer.length === KEY_BYTES) return buffer
  // 兼容十六进制文本格式（64 个字符），便于人工排查时迁移。
  if (buffer.length === 64 && /^[0-9a-fA-F]{64}$/.test(buffer.toString('utf8'))) {
    return Buffer.from(buffer.toString('utf8'), 'hex')
  }
  throw new AppError(
    'INTERNAL',
    '本机密钥文件 secret.key 已损坏。',
    '请备份并删除状态目录中的 secret.key，然后重新填写密码与密钥。',
  )
}

async function createKeyFile(file) {
  const key = randomBytes(KEY_BYTES)
  let handle = null
  try {
    // flag: wx 保证并发首次创建时只有一个进程写入，其余进程走 EEXIST 重新读取。
    handle = await open(file, 'wx', UNIX_KEY_FILE_MODE)
    await handle.writeFile(key)
  } catch (error) {
    if (error && error.code === 'EEXIST') return await readKeyFile(file)
    throw error
  } finally {
    if (handle) await handle.close()
  }
  // Windows 上无法设置 Unix 权限，跳过 chmod；Unix 上失败只记 warn，不阻断用户。
  if (process.platform !== 'win32') {
    try {
      await chmod(file, UNIX_KEY_FILE_MODE)
    } catch (error) {
      await defaultLog.warn('secrets', '本机密钥文件无法设置 0600 权限，请检查状态目录权限。', {
        error: describeError(error),
      })
    }
  }
  return key
}

async function loadKey(file) {
  try {
    return await readKeyFile(file)
  } catch (error) {
    if (error && error.code === 'ENOENT') return await createKeyFile(file)
    throw error
  }
}

/** 读取（必要时生成）主密钥；同一个文件只生成一次。 */
function getKey() {
  const file = keyFilePath()
  const cached = keyCache.get(file)
  if (cached) return cached
  const promise = loadKey(file)
  keyCache.set(file, promise)
  promise.then(undefined, () => {
    if (keyCache.get(file) === promise) keyCache.delete(file)
  })
  return promise
}

function encrypt(key, plaintext) {
  // 每次写入都重新生成 iv，绝不复用（T09）。
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  }
}

function decrypt(key, record) {
  if (!record || typeof record !== 'object'
    || typeof record.iv !== 'string' || typeof record.tag !== 'string' || typeof record.data !== 'string') {
    throw new AppError('INTERNAL', '已保存的凭据内容不完整。', '请重新填写密码或密钥。')
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'))
  decipher.setAuthTag(Buffer.from(record.tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(record.data, 'base64')), decipher.final()]).toString('utf8')
}

/** 写入一项凭据；value 必须是字符串。 */
export async function setSecret(key, value) {
  const name = normalizeKeyName(key)
  if (typeof value !== 'string') {
    throw new AppError('BAD_INPUT', '凭据内容必须是字符串。', '这是内部调用错误，请把日志文件提供给开发者。')
  }
  const secretKey = await getKey()
  const record = encrypt(secretKey, value)
  await updateJson(secretsFilePath(), emptyStore(), current => {
    const store = normalizeStore(current)
    store.items[name] = record
    return store
  }, { log: defaultLog })
  return true
}

/** 读取一项凭据；不存在或无法解密时返回 null，不向调用方抛错。 */
export async function getSecret(key) {
  const name = normalizeKeyName(key)
  const store = normalizeStore(await readJson(secretsFilePath(), null, { log: defaultLog }))
  const record = store.items[name]
  if (!record) return null
  try {
    return decrypt(await getKey(), record)
  } catch (error) {
    // 密钥被替换、密文损坏或密钥文件损坏：记日志后按“没有保存”处理。
    // 不把密文当明文返回，也不把异常抛给调用方（T09 / 说明书 5.4）。
    await defaultLog.err('secrets', '无法解密已保存的凭据，已按未保存处理。', {
      key: name,
      error: describeError(error),
    })
    return null
  }
}

/** 判断某名称的凭据是否存在，不尝试解密。 */
export async function hasSecret(key) {
  const name = normalizeKeyName(key)
  const store = normalizeStore(await readJson(secretsFilePath(), null, { log: defaultLog }))
  return Boolean(store.items[name])
}

/**
 * 按名称前缀批量删除，返回删除条数。
 * 删除在 updateJson 的串行锁内完成，避免与并发写入互相覆盖；空前缀抛 BAD_INPUT。
 */
export async function deleteSecret(prefix) {
  const namePrefix = normalizePrefix(prefix)
  let removed = 0
  await updateJson(secretsFilePath(), emptyStore(), current => {
    const store = normalizeStore(current)
    for (const key of Object.keys(store.items)) {
      if (!key.startsWith(namePrefix)) continue
      delete store.items[key]
      removed += 1
    }
    return store
  }, { log: defaultLog })
  return removed
}

/** 打码显示：空值返回空字符串；长度不超过 8 时全部打码，否则保留前 4 后 4。 */
export function mask(value) {
  const text = value === null || value === undefined ? '' : String(value)
  if (text === '') return ''
  if (text.length <= 8) return '****'
  return `${text.slice(0, 4)}****${text.slice(-4)}`
}
