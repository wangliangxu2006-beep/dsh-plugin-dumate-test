// 脱敏工具：日志、报告与错误信息共用的深拷贝脱敏实现（说明书 6.2 / T03）。
// 只处理纯数据；遇到无法直接序列化的值时转成字符串，保证日志行总能写出去。
// 限制递归深度、数组长度并处理循环引用，避免恶意或意外数据拖垮进程。

export const REDACTED = '[REDACTED]'
export const TRUNCATED = '[已截断]'
export const CIRCULAR = '[循环引用]'

const MAX_DEPTH = 8
const MAX_ARRAY_ITEMS = 200

// 键名命中即整体替换，值不再继续递归。
const SECRET_KEY_PATTERN = /password|passwd|pwd|api[_-]?key|apikey|token|secret|authorization|cookie|credential/i

// 字符串值里的常见敏感片段。
const BEARER_PATTERN = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi
const SECRET_ASSIGNMENT_PATTERN = /((?:password|passwd|pwd|api[_-]?key|apikey|token|secret|credential)\s*[=:]\s*["']?)([^"'\s&,;}]+)/gi
const SK_KEY_PATTERN = /\bsk-[A-Za-z0-9_-]+/g

function redactText(text) {
  return text
    .replace(BEARER_PATTERN, `$1${REDACTED}`)
    .replace(SECRET_ASSIGNMENT_PATTERN, `$1${REDACTED}`)
    .replace(SK_KEY_PATTERN, REDACTED)
}

function sanitizeValue(value, depth, seen) {
  if (value === null || value === undefined) return value

  const type = typeof value
  if (type === 'string') return redactText(value)
  if (type === 'number' || type === 'boolean') return value
  if (type === 'bigint') return String(value)
  if (type === 'function' || type === 'symbol') return undefined
  if (depth >= MAX_DEPTH) return TRUNCATED

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toISOString()
  }
  if (value instanceof Error) {
    return sanitizeValue({ name: value.name, message: value.message, stack: value.stack }, depth + 1, seen)
  }
  if (seen.has(value)) return CIRCULAR
  seen.add(value)

  if (Array.isArray(value)) {
    // 超出上限的部分直接截断，不追加占位项，保持数组长度可预期。
    return value.slice(0, MAX_ARRAY_ITEMS).map(item => sanitizeValue(item, depth + 1, seen))
  }

  const out = {}
  for (const key of Object.keys(value)) {
    if (SECRET_KEY_PATTERN.test(key)) out[key] = REDACTED
    else out[key] = sanitizeValue(value[key], depth + 1, seen)
  }
  return out
}

/**
 * 深拷贝并脱敏：敏感键名整体替换，字符串里的 Bearer、sk-、password=、token= 等片段替换。
 * 最多递归 8 层、数组最多 200 项；循环引用返回 [循环引用]。
 */
export function sanitizePayload(value, depth = 0) {
  return sanitizeValue(value, depth, new WeakSet())
}

/**
 * 打码显示密钥：保留前 4 位与后 4 位，长度不足 8 位时全部打码。
 * 只用于给用户看的摘要，不用于写日志（写日志直接用 [REDACTED]）。
 */
export function maskSecret(value) {
  const text = value === null || value === undefined ? '' : String(value)
  if (text.length < 8) return '****'
  return `${text.slice(0, 4)}****${text.slice(-4)}`
}
