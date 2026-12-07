// 接口安全分类（说明书 5.3.1 / 6.4 / T16）。
// DELETE 与用户自定义拦截词一律 blocked；GET/HEAD/OPTIONS 只读；其余写请求标记危险词。
// 所有请求在执行前都要经过 checkRequest 的主机白名单校验。

/** 永远不执行的请求方法 */
export const SAFETY_BLOCKED_METHOD = 'DELETE'
/** 写请求里的危险动作词 */
export const SAFETY_DANGEROUS_PATTERN = /(cancel|disable|destroy|remove|delete|drop|truncate|purge|reset|clear|revoke|ban|freeze)/i

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** 兼容传入完整设置或只传 settings.safety 两种写法。 */
function safetySettings(settings) {
  if (!isPlainObject(settings)) return {}
  return isPlainObject(settings.safety) ? settings.safety : settings
}

function blockedKeywords(settings) {
  const source = safetySettings(settings)
  const list = Array.isArray(source.blockedPathKeywords) ? source.blockedPathKeywords : []
  return list
    .filter(item => typeof item === 'string' && item.trim())
    .map(item => item.trim())
}

/**
 * 判断一个接口请求属于只读、写还是拦截。
 * 返回 { kind: 'read'|'write'|'blocked', dangerous?: boolean, reason: string }。
 */
export function classify(method, path, settings = {}) {
  const verb = typeof method === 'string' ? method.trim().toUpperCase() : ''
  const target = typeof path === 'string' ? path : ''
  if (verb === SAFETY_BLOCKED_METHOD) {
    return { kind: 'blocked', reason: '删除请求不会执行' }
  }
  for (const keyword of blockedKeywords(settings)) {
    if (target.toLowerCase().includes(keyword.toLowerCase())) {
      return { kind: 'blocked', reason: `命中自定义拦截词 ${keyword}` }
    }
  }
  if (READ_METHODS.has(verb)) return { kind: 'read', reason: '' }
  return { kind: 'write', dangerous: SAFETY_DANGEROUS_PATTERN.test(target), reason: '' }
}

/** 允许的主机名：项目的前端/后端地址，以及 settings.safety.allowedHosts（数组或逗号分隔字符串）。 */
function allowedHostnames(project, settings) {
  const hosts = new Set()
  const add = value => {
    const host = hostOf(value)
    if (host) hosts.add(host)
  }
  add(project?.target?.backendUrl)
  add(project?.target?.frontendUrl)
  const safety = safetySettings(settings)
  const raw = safety.allowedHosts
  const list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? raw.split(',') : [])
  for (const item of list) add(item)
  return hosts
}

/** 从完整 URL 或主机条目里取出小写主机名；取不到时返回空字符串。 */
function hostOf(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return ''
  if (text.includes('://')) {
    try {
      return new URL(text).hostname.toLowerCase()
    } catch {
      // 地址格式不合法时视为没有配置该主机；请求会因主机不在白名单而被拦截。
      return ''
    }
  }
  const withoutPath = text.split('/')[0].split('?')[0].toLowerCase()
  if (withoutPath.startsWith('[')) {
    const end = withoutPath.indexOf(']')
    return end > 0 ? withoutPath.slice(1, end) : ''
  }
  const colon = withoutPath.lastIndexOf(':')
  const host = colon > 0 && /^\d+$/.test(withoutPath.slice(colon + 1))
    ? withoutPath.slice(0, colon)
    : withoutPath
  return host.replace(/\.$/, '')
}

function parseUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    return new URL(value.trim())
  } catch {
    // 不是合法 URL，调用方会得到“地址不合法”的可见错误。
    return null
  }
}

function pathOf(value) {
  const parsed = parseUrl(value)
  return parsed ? `${parsed.pathname}${parsed.search}` : ''
}

/**
 * 执行请求前的统一检查：主机必须在项目地址或 allowedHosts 里，且分类不能是 blocked。
 * 返回 { ok, kind, reason }。
 */
export function checkRequest({ method, url, project, settings } = {}) {
  const verdict = classify(method, pathOf(url), settings)
  const parsed = parseUrl(url)
  if (!parsed) {
    return { ok: false, kind: verdict.kind, reason: '接口地址不是合法的完整 URL' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, kind: verdict.kind, reason: '只允许访问 http 或 https 地址' }
  }
  const host = parsed.hostname.toLowerCase()
  if (!host) {
    return { ok: false, kind: verdict.kind, reason: '接口地址缺少主机名' }
  }
  if (!allowedHostnames(project, settings).has(host)) {
    return { ok: false, kind: verdict.kind, reason: `主机 ${host} 不在允许访问的范围内` }
  }
  if (verdict.kind === 'blocked') {
    return { ok: false, kind: verdict.kind, reason: verdict.reason }
  }
  return { ok: true, kind: verdict.kind, reason: verdict.reason }
}
