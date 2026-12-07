// 确认令牌（说明书 6.3 节 / R6）。
// 需要确认的操作分两步：预览时签发 token，执行时校验参数哈希并消费 token。
// token 只保存在内存里，有效期 5 分钟，且只能使用一次。
import { createHash, randomBytes } from 'node:crypto'

import { AppError } from './errors.mjs'

/** 默认有效期：5 分钟 */
export const CONFIRM_TTL_MS = 5 * 60 * 1000
/** 确认失败时统一的错误提示 */
const CONFIRM_MESSAGE = '确认已过期，请重新打开确认框。'
const CONFIRM_HINT = '请重新打开确认框。'

function confirmRequired() {
  return new AppError('CONFIRM_REQUIRED', CONFIRM_MESSAGE, CONFIRM_HINT)
}

/**
 * 把参数转成键排序后的普通结构，并剔除任意层级的 confirmToken。
 * 数组保持原顺序；对象只保留可枚举的自有属性。
 */
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(item => canonicalize(item))
  if (value && typeof value === 'object') {
    if (value instanceof Date) return value.toISOString()
    const sorted = {}
    for (const key of Object.keys(value).sort()) {
      if (key === 'confirmToken') continue
      sorted[key] = canonicalize(value[key])
    }
    return sorted
  }
  return value
}

/** 参数指纹：键排序后的 JSON 的 SHA-256，十六进制。 */
export function hashPayload(payload) {
  const text = JSON.stringify(canonicalize(payload ?? {}))
  return createHash('sha256').update(text).digest('hex')
}

/**
 * 创建内存确认令牌存储。
 * @param {object} options
 * @param {() => number} options.now 可注入时钟（毫秒时间戳）
 * @param {number} options.ttlMs 有效期（毫秒），默认 5 分钟
 */
export function createConfirmStore(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now()
  const ttlMs = Number.isSafeInteger(options.ttlMs) && options.ttlMs > 0 ? options.ttlMs : CONFIRM_TTL_MS
  const tokens = new Map()

  function issue({ action, projectId = '', payload = {} } = {}) {
    if (typeof action !== 'string' || !action) {
      throw new AppError('BAD_INPUT', '签发确认令牌时缺少操作名。', '请重新打开确认框。')
    }
    const token = randomBytes(32).toString('hex')
    tokens.set(token, {
      action,
      projectId: typeof projectId === 'string' ? projectId : '',
      payloadHash: hashPayload(payload),
      expiresAt: now() + ttlMs,
    })
    return token
  }

  function consume(token, { action, projectId = '', payload = {} } = {}) {
    if (typeof token !== 'string' || !token) throw confirmRequired()
    const record = tokens.get(token)
    if (!record) throw confirmRequired()
    if (now() >= record.expiresAt) {
      // 过期令牌没有继续保留的意义，直接从内存移除。
      tokens.delete(token)
      throw confirmRequired()
    }
    if (record.action !== action || record.projectId !== projectId
      || record.payloadHash !== hashPayload(payload)) {
      throw confirmRequired()
    }
    tokens.delete(token)
    return true
  }

  function stats() {
    return { size: tokens.size }
  }

  function reset() {
    tokens.clear()
  }

  return { issue, consume, stats, reset }
}

/** 默认实例：路由与业务模块共用。 */
export const confirmStore = createConfirmStore()
