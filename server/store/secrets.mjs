// 本机凭据加密存储（说明书 5.4 / T08，T09 继续补测）。
// secret.key 保存 32 字节随机主密钥，secrets.enc.json 保存 AES-256-GCM 加密后的条目。
// 明文只在 setSecret 入参与 getSecret 返回值中出现，本模块不写日志、不把明文交给前端。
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

// 同一进程内按文件路径缓存主密钥，避免并发时生成两把不同的密钥。
const keyCache = new Map()

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function secretsFile() {
  return join(resolveStateDir(), SECRETS_FILE_NAME)
}

function secretKeyFile() {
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
    handle = await open(file, 'wx', 0o600)
    await handle.writeFile(key)
  } catch (error) {
    if (error && error.code === 'EEXIST') return await readKeyFile(file)
    throw error
  } finally {
    if (handle) await handle.close()
  }
  try {
    await chmod(file, 0o600)
  } catch (error) {
    // Windows 上通常无法设置 0600，由设置页提示“本机加密”，这里不阻断用户。
    if (process.platform === 'win32') {
      await defaultLog.debug('secrets', '本机密钥文件无法设置 0600 权限。', { error: describeError(error) })
    } else {
      await defaultLog.warn('secrets', '本机密钥文件无法设置 0600 权限。', { error: describeError(error) })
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
  const file = secretKeyFile()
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
  await updateJson(secretsFile(), emptyStore(), current => {
    const store = normalizeStore(current)
    store.items[name] = record
    return store
  }, { log: defaultLog })
  return true
}

/** 读取一项凭据；不存在返回 null。 */
export async function getSecret(key) {
  const name = normalizeKeyName(key)
  const store = normalizeStore(await readJson(secretsFile(), null, { log: defaultLog }))
  const record = store.items[name]
  if (!record) return null
  const secretKey = await getKey()
  try {
    return decrypt(secretKey, record)
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError(
      'INTERNAL',
      '无法解密已保存的凭据。',
      '请检查状态目录中的 secret.key 是否被替换；必要时重新填写密码或密钥。',
    )
  }
}

/** 判断某名称的凭据是否存在。 */
export async function hasSecret(key) {
  const name = normalizeKeyName(key)
  const store = normalizeStore(await readJson(secretsFile(), null, { log: defaultLog }))
  return Boolean(store.items[name])
}

/** 按名称前缀批量删除，返回删除条数。 */
export async function deleteSecret(prefix) {
  const namePrefix = normalizeKeyName(prefix)
  const existing = normalizeStore(await readJson(secretsFile(), null, { log: defaultLog }))
  const matched = Object.keys(existing.items).filter(key => key.startsWith(namePrefix))
  if (matched.length === 0) return 0
  let removed = 0
  await updateJson(secretsFile(), emptyStore(), current => {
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

/** 打码显示：长度不超过 8 时全部打码，否则保留前 4 后 4。 */
export function mask(value) {
  const text = value === null || value === undefined ? '' : String(value)
  if (text.length <= 8) return '****'
  return `${text.slice(0, 4)}****${text.slice(-4)}`
}
