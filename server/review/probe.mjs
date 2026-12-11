// 页面元素抓取：调用 python/dom_probe.py，整理每个路由的真实元素白名单。
// 从 steps-gen.mjs 拆出来（那边贴着 600 行上限，R7）；steps-gen 仍从这里转出同名函数。
import { pythonArgv, run } from '../process.mjs'
import { pythonPath, scriptPath } from '../python/runtime.mjs'
import { getSecret } from '../store/secrets.mjs'

export const PROBE_TIMEOUT_MS = 180_000
function describeError(error) { return error instanceof Error ? error.message : String(error) }
function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }
function textOf(value) { return typeof value === 'string' ? value.trim() : '' }
function abortError(message = '执行步骤生成已取消。') { const error = new Error(message); error.name = 'AbortError'; return error }
function normalizeRoute(route) { const value = textOf(route); return value ? (value.startsWith('/') ? value : `/${value}`) : '' }
function cleanSelectors(value) { return Array.isArray(value) ? [...new Set(value.map(item => textOf(item)).filter(Boolean))] : [] }

// ---- 元素抓取 ----
function parseProbeOutput(stdout) {
  const text = String(stdout ?? '').trim()
  if (!text) return { error: '元素抓取没有输出结果' }
  try { return { value: JSON.parse(text) } } catch (error) {
    const lastLine = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).pop() || ''
    if (lastLine && lastLine !== text) {
      try { return { value: JSON.parse(lastLine) } } catch (innerError) { return { error: `元素抓取结果不是合法 JSON：${describeError(innerError)}` } }
    }
    return { error: `元素抓取结果不是合法 JSON：${describeError(error)}` }
  }
}
function probeEntryFrom(raw, fallbackDetail = '') {
  if (Array.isArray(raw)) {
    const whitelist = cleanSelectors(raw)
    return { ok: whitelist.length > 0, whitelist, elements: {}, selectorTypes: {}, detail: whitelist.length > 0 ? '' : (fallbackDetail || '没有抓取到可用元素'), disabledSelectors: [] }
  }
  if (!isPlainObject(raw)) return { ok: false, whitelist: [], elements: {}, selectorTypes: {}, detail: fallbackDetail || '页面没有被抓取', disabledSelectors: [] }
  const whitelist = cleanSelectors(raw.whitelist ?? raw.selectors)
  const status = Number(raw.status) || 0; const errorText = textOf(raw.error)
  const explicitOk = typeof raw.ok === 'boolean' ? raw.ok : null
  const ok = explicitOk !== null ? explicitOk : !(errorText || status >= 400 || ('status' in raw && status === 0))
  let detail = textOf(raw.detail) || errorText
  if (!detail && status >= 400) detail = `页面返回 HTTP ${status}`
  if (!detail && !ok) detail = fallbackDetail || '原因未知'
  // selectorTypes 来自 dom_probe.py：选择器 → 元素类型（select / input:email / textarea / button…）。
  // 少了它，模型只能靠文案猜操作，把下拉框当输入框填。
  return { ok, whitelist, elements: isPlainObject(raw.elements) ? raw.elements : {}, selectorTypes: isPlainObject(raw.selectorTypes) ? raw.selectorTypes : {}, selectorLabels: isPlainObject(raw.selectorLabels) ? raw.selectorLabels : {}, selectorOptions: isPlainObject(raw.selectorOptions) ? raw.selectorOptions : {}, detail, disabledSelectors: cleanSelectors(raw.disabledSelectors), subRoutes: cleanSelectors(raw.subRoutes) }
}
function failAllRoutes(routes, detail) {
  const map = new Map()
  for (const route of routes) map.set(route, { ok: false, whitelist: [], elements: {}, selectorTypes: {}, detail, disabledSelectors: [] })
  return map
}
function probePayloadOf(project, routes) {
  return {
    baseUrl: textOf(project?.target?.frontendUrl), loginPath: textOf(project?.target?.login?.path), setup: Array.isArray(project?.target?.setup) ? project.target.setup : [],
    loginBaseUrl: textOf(project?.target?.backendUrl) || textOf(project?.target?.frontendUrl),
    username: textOf(project?.target?.login?.username), password: '', routes,
  }
}
/** 注入结果支持 Map、按路由的对象、dom_probe.py 的原始结果三种形状。 */
function normalizeInjectedProbe(injected, routes) {
  let source = null
  let globalDetail = ''
  if (injected instanceof Map) source = Object.fromEntries(injected)
  else if (isPlainObject(injected) && isPlainObject(injected.routes)) {
    source = injected.routes
    if (injected.ok === false) globalDetail = textOf(injected.error) || textOf(injected.loginDetail) || '元素抓取失败'
  } else if (isPlainObject(injected)) source = injected
  if (globalDetail) return failAllRoutes(routes, globalDetail)
  const map = new Map()
  for (const route of routes) {
    if (!source) { map.set(route, { ok: false, whitelist: [], elements: {}, selectorTypes: {}, detail: '元素抓取没有返回结果', disabledSelectors: [] }); continue }
    map.set(route, probeEntryFrom(source[route] ?? source[route.replace(/^\//, '')], '页面没有被抓取'))
  }
  return map
}
/** 抓取每个路由的真实元素清单；失败写 detail，不抛错。 */
export async function probeRoutes({ project, routes, deps = {} } = {}) {
  const list = [...new Set((Array.isArray(routes) ? routes : []).map(normalizeRoute).filter(Boolean))]
  if (list.length === 0) return new Map()
  const payload = probePayloadOf(project, list)
  if (typeof deps.probeDom === 'function') return normalizeInjectedProbe(await deps.probeDom(payload), list)
  const python = pythonPath({ stateDir: deps.stateDir })
  if (!python) return failAllRoutes(list, '没有可用的 Python 解释器')
  const projectId = textOf(project?.id)
  payload.password = projectId ? (await getSecret(`project:${projectId}:password`)) || '' : ''
  let outcome
  try {
    outcome = await run(python, pythonArgv(scriptPath('dom_probe.py'), []), {
      stdin: JSON.stringify(payload), timeoutMs: PROBE_TIMEOUT_MS, signal: deps.signal ?? null,
    })
  } catch (error) { return failAllRoutes(list, `启动元素抓取失败：${describeError(error)}`) }
  if (outcome.cancelled || deps.signal?.aborted === true) throw abortError()
  if (outcome.timedOut) return failAllRoutes(list, '元素抓取超时')
  const parsed = parseProbeOutput(outcome.stdout)
  const stderrLine = String(outcome.stderr || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).pop()
  if (parsed.error) return failAllRoutes(list, stderrLine ? `${parsed.error}：${stderrLine}` : parsed.error)
  const result = parsed.value
  if (!isPlainObject(result) || result.ok === false) return failAllRoutes(list, textOf(result?.error) || stderrLine || '元素抓取失败')
  const probedRoutes = isPlainObject(result.routes) ? result.routes : {}
  const loginDetail = textOf(result.loginDetail)
  const map = new Map()
  for (const route of list) {
    const raw = probedRoutes[route] ?? probedRoutes[route.replace(/^\//, '')] ?? null
    map.set(route, isPlainObject(raw)
      ? probeEntryFrom(raw, loginDetail)
      : { ok: false, whitelist: [], elements: {}, detail: loginDetail || '页面没有被抓取', disabledSelectors: [] })
  }
  return map
}
