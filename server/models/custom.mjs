// 自配模型存储（说明书 5.3.1 / 6.4 / T14）。
// models.json 只保存配置；API Key 单独写进加密凭据（model:<id>:apiKey），
// 本文件任何导出都不返回明文 Key，卡片只给打码后的 apiKeyMasked。
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { resolveStateDir } from '../paths.mjs'
import { readJson, updateJson } from '../store/json-file.mjs'
import { deleteSecret, getSecret, mask, setSecret } from '../store/secrets.mjs'

/** 自配模型配置文件名 */
export const MODELS_FILE_NAME = 'models.json'
/** 配置版本号 */
export const MODELS_SCHEMA_VERSION = 2
/** 自配模型 ID 规则：mdl_ 加 6 位小写字母或数字 */
export const MODEL_ID_PATTERN = /^mdl_[a-z0-9]{6}$/

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const ID_LENGTH = 6
const MAX_NAME = 40
const MAX_MODEL_ID_LENGTH = 100
const MAX_BASE_URL_LENGTH = 2048
const MAX_API_KEY_LENGTH = 500
const LIMIT_RESETS = new Set(['none', 'daily', 'monthly'])

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function badInput(message, hint = '请检查后重试。') {
  return new AppError('BAD_INPUT', message, hint)
}

function notFound() {
  return new AppError('NOT_FOUND', '找不到这个自配模型。', '请刷新模型列表后重试。')
}

function safeInt(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.floor(num)
}

function textOf(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** 自配模型配置文件绝对路径 */
export function modelsFilePath() {
  return join(resolveStateDir(), MODELS_FILE_NAME)
}

/** 自配模型的 API Key 在凭据库中的名称 */
export function customKeyName(id) {
  return `model:${id}:apiKey`
}

/** 上限结构：tokens 为非负整数，reset 只能是 none / daily / monthly。 */
export function normalizeLimit(raw, fallback = { tokens: 0, reset: 'none' }) {
  const base = {
    tokens: safeInt(fallback?.tokens),
    reset: LIMIT_RESETS.has(fallback?.reset) ? fallback.reset : 'none',
  }
  if (!isPlainObject(raw)) return base
  const tokens = raw.tokens === undefined ? base.tokens : safeInt(raw.tokens)
  const resetText = raw.reset === undefined ? base.reset : String(raw.reset)
  return { tokens, reset: LIMIT_RESETS.has(resetText) ? resetText : 'none' }
}

/** 余额卡片的空结构；T15 接入真实查询前固定为“还没查”。 */
export function emptyBalance() {
  return { state: 'not_checked', display: '', source: '', checkedAt: '' }
}

/** 卡片里的 usage 只保留 6.4 节约定的字段。 */
export function cardUsage(usage) {
  const source = isPlainObject(usage) ? usage : {}
  return {
    today: safeInt(source.today),
    month: safeInt(source.month),
    total: safeInt(source.total),
    requests: safeInt(source.requests),
    lastUsedAt: typeof source.lastUsedAt === 'string' ? source.lastUsedAt : '',
  }
}

/** 按上限周期取已用量（token 数）。 */
export function usedTokensOf(usage, reset) {
  if (reset === 'daily') return safeInt(usage?.today)
  if (reset === 'monthly') return safeInt(usage?.month)
  return safeInt(usage?.total)
}

/** Base URL 校验：只接受 http 或 https，并去掉尾部斜杠。 */
function normalizeBaseUrl(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) throw badInput('请填写模型服务的 Base URL。', '请填写以 http:// 或 https:// 开头的地址。')
  if (text.length > MAX_BASE_URL_LENGTH) throw badInput('Base URL 过长。', '请检查地址后重试。')
  let parsed
  try {
    parsed = new URL(text)
  } catch (error) {
    throw badInput('Base URL 格式无效。', '请填写以 http:// 或 https:// 开头的完整地址。')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw badInput('Base URL 只支持 http 或 https。', '请检查地址后重试。')
  }
  return text.replace(/\/+$/, '')
}

/**
 * 拼出 Chat Completions 地址：
 * 已含 /chat/completions 原样返回；以 /v1 结尾补 /chat/completions；否则补 /v1/chat/completions。
 */
export function normalizeChatCompletionsUrl(baseUrl) {
  const clean = String(baseUrl ?? '').trim().replace(/\/+$/, '')
  if (/\/chat\/completions$/i.test(clean)) return clean
  if (/\/v1$/i.test(clean)) return `${clean}/chat/completions`
  return `${clean}/v1/chat/completions`
}

function emptyStore() {
  return { schemaVersion: MODELS_SCHEMA_VERSION, models: [] }
}

function normalizeEntry(raw) {
  if (!isPlainObject(raw)) return null
  const id = textOf(raw.id, 64)
  if (!id) return null
  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString()
  return {
    id,
    name: textOf(raw.name, MAX_NAME),
    baseUrl: textOf(raw.baseUrl, MAX_BASE_URL_LENGTH).replace(/\/+$/, ''),
    model: textOf(raw.model, MAX_MODEL_ID_LENGTH),
    enabled: raw.enabled !== false,
    limit: normalizeLimit(raw.limit),
    createdAt,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt,
  }
}

function normalizeStore(raw) {
  const source = isPlainObject(raw) ? raw : {}
  const models = Array.isArray(source.models)
    ? source.models.map(normalizeEntry).filter(Boolean)
    : []
  return { schemaVersion: MODELS_SCHEMA_VERSION, models }
}

async function readStore() {
  return normalizeStore(await readJson(modelsFilePath(), null, { log: defaultLog }))
}

function newModelId(existing) {
  const taken = new Set(existing.map(model => model.id))
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bytes = randomBytes(ID_LENGTH)
    let suffix = ''
    for (let index = 0; index < ID_LENGTH; index += 1) {
      suffix += ID_ALPHABET[bytes[index] % ID_ALPHABET.length]
    }
    const id = `mdl_${suffix}`
    if (!taken.has(id)) return id
  }
  throw new AppError('INTERNAL', '生成自配模型编号失败。', '请稍后重试；如果反复出现，请把日志文件提供给开发者。')
}

/** 读取全部自配模型（不含 Key）。 */
export async function listCustomModels() {
  return (await readStore()).models
}

/** 按 ID 读取自配模型；不存在返回 null。 */
export async function getCustomModel(id) {
  const target = typeof id === 'string' ? id.trim() : ''
  if (!target) return null
  const store = await readStore()
  return store.models.find(model => model.id === target) ?? null
}

/**
 * 新建或更新自配模型。
 * input: { id?, name, baseUrl, model, apiKey?, limit?, enabled? }；apiKey 非空才写凭据。
 */
export async function saveCustomModel(input) {
  if (!isPlainObject(input)) throw badInput('模型配置参数无效。', '请刷新设置页后重试。')
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name) throw badInput('请填写模型显示名称。', '名称长度是 1 到 40 个字符。')
  if ([...name].length > MAX_NAME) throw badInput('模型显示名称最多 40 个字符。', '请缩短名称后重试。')
  const baseUrl = normalizeBaseUrl(input.baseUrl)
  const modelId = typeof input.model === 'string' ? input.model.trim() : ''
  if (!modelId) throw badInput('请填写模型 ID。', '模型 ID 由服务商提供，例如 deepseek-chat。')
  if ([...modelId].length > MAX_MODEL_ID_LENGTH) throw badInput('模型 ID 最多 100 个字符。', '请检查后重试。')
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
  if (apiKey.length > MAX_API_KEY_LENGTH) throw badInput('API Key 过长。', '请检查后重试。')
  const requestedId = typeof input.id === 'string' ? input.id.trim() : ''
  if (requestedId.length > 64) throw badInput('模型 ID 不合法。', '请刷新模型列表后重试。')
  const now = new Date().toISOString()
  let savedId = ''

  const saved = await updateJson(modelsFilePath(), emptyStore(), current => {
    const store = normalizeStore(current)
    if (requestedId) {
      const found = store.models.find(item => item.id === requestedId)
      if (!found) throw notFound()
      found.name = name
      found.baseUrl = baseUrl
      found.model = modelId
      found.limit = input.limit === undefined ? found.limit : normalizeLimit(input.limit, found.limit)
      if (typeof input.enabled === 'boolean') found.enabled = input.enabled
      found.updatedAt = now
      savedId = found.id
      return store
    }
    const id = newModelId(store.models)
    savedId = id
    store.models.push({
      id,
      name,
      baseUrl,
      model: modelId,
      enabled: input.enabled !== false,
      limit: normalizeLimit(input.limit),
      createdAt: now,
      updatedAt: now,
    })
    return store
  }, { log: defaultLog })

  // Key 在配置写入成功之后才落库，避免配置失败留下孤立凭据。
  if (apiKey) await setSecret(customKeyName(savedId), apiKey)
  return saved.models.find(item => item.id === savedId)
}

/** 删除自配模型并清掉它的凭据。 */
export async function deleteCustomModel(id) {
  const target = typeof id === 'string' ? id.trim() : ''
  if (!target) throw badInput('请选择要删除的模型。', '请刷新模型列表后重试。')
  let removed = 0
  await updateJson(modelsFilePath(), emptyStore(), current => {
    const store = normalizeStore(current)
    const before = store.models.length
    store.models = store.models.filter(model => model.id !== target)
    removed = before - store.models.length
    return store
  }, { log: defaultLog })
  if (removed === 0) throw notFound()
  await deleteSecret(`model:${target}:`)
  return true
}

/** 启用或停用自配模型。 */
export async function setCustomModelEnabled(id, enabled) {
  const target = typeof id === 'string' ? id.trim() : ''
  if (!target) throw badInput('请选择要启停的模型。', '请刷新模型列表后重试。')
  let found = null
  await updateJson(modelsFilePath(), emptyStore(), current => {
    const store = normalizeStore(current)
    found = store.models.find(model => model.id === target) ?? null
    if (!found) throw notFound()
    found.enabled = Boolean(enabled)
    found.updatedAt = new Date().toISOString()
    return store
  }, { log: defaultLog })
  return found
}

/** 读取自配模型的 Key 并打码；不存在时返回空字符串。 */
export async function maskCustomKey(id) {
  const key = await getSecret(customKeyName(id))
  return mask(key || '')
}

/**
 * 6.4 节的 CustomModelCard。
 * options: { usage, balance }；usage 用 usage.mjs 的 usageFor 结果。
 */
export async function customModelCard(model, options = {}) {
  const limit = normalizeLimit(model?.limit)
  const usage = cardUsage(options.usage)
  const used = usedTokensOf(usage, limit.reset)
  const remaining = limit.tokens > 0 ? Math.max(0, limit.tokens - used) : 0
  const balance = isPlainObject(options.balance) ? options.balance : emptyBalance()
  return {
    id: model?.id ?? '',
    name: model?.name ?? '',
    enabled: model?.enabled !== false,
    usage,
    limit: {
      tokens: limit.tokens,
      reset: limit.reset,
      used,
      remaining,
      reached: limit.tokens > 0 && used >= limit.tokens,
    },
    balance,
    apiKeyMasked: await maskCustomKey(model?.id ?? ''),
  }
}
