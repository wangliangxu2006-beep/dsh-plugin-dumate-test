// 执行步骤生成（说明书 5.3.5 / 6.4 / 8.4.5 / T20）。
// 步骤只用 dom_probe.py 抓到的真实元素；每条用例必须有断言；抓不到元素或模型失败时不写步骤（R2）。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { parseJsonReply } from '../models/call.mjs'
import { projectFile } from '../paths.mjs'
import { pythonArgv, run } from '../process.mjs'
import { pythonPath, scriptPath } from '../python/runtime.mjs'
import { readJson, updateJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'
import { getSecret } from '../store/secrets.mjs'
import { buildAiFixPrompt, buildStepsPrompt } from './prompts.mjs'
/** 允许的步骤操作，与 5.3.5 节一致。 */ export const ALLOWED_OPS = Object.freeze([
  'goto', 'fill', 'click', 'press', 'select', 'wait_for',
  'expect_visible', 'expect_hidden', 'expect_text', 'expect_url', 'expect_value',
])
export const MAX_BATCH_SIZE = 6
export const PROBE_TIMEOUT_MS = 180_000
const SELECTOR_OPS = new Set(['fill', 'click', 'press', 'select', 'wait_for', 'expect_visible', 'expect_hidden', 'expect_text', 'expect_value'])
function describeError(error) { return error instanceof Error ? error.message : String(error) }
function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }
function textOf(value) { return typeof value === 'string' ? value.trim() : '' }
function badInput(message, hint = '请检查后重试。') { return new AppError('BAD_INPUT', message, hint) }
function notFound(message = '项目不存在。', hint = '请刷新项目列表后重试。') { return new AppError('NOT_FOUND', message, hint) }
function abortError(message = '执行步骤生成已取消。') { const error = new Error(message); error.name = 'AbortError'; return error }
function ensureNotAborted(signal) { if (signal && signal.aborted === true) throw abortError() }
function nowIsoOf(deps) {
  const value = typeof deps?.now === 'function' ? deps.now() : new Date()
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}
function note(ctl, line) { if (ctl && typeof ctl.log === 'function' && line) ctl.log(line) }
function notify(ctl, done, current) { if (ctl && typeof ctl.progress === 'function') ctl.progress(done, current) }
function stepsFileOf(projectId) { return projectFile(projectId, 'review', 'steps.json') }
function casesVersionOf(casesFile) { return Number.isInteger(casesFile?.version) && casesFile.version >= 0 ? casesFile.version : 0 }
function normalizeStepsFile(raw, casesVersion) {
  const version = Number.isInteger(casesVersion) ? casesVersion : 0
  if (!isPlainObject(raw)) return { schemaVersion: 2, basedOnCasesVersion: version, items: {} }
  return { schemaVersion: 2, basedOnCasesVersion: Number.isInteger(raw.basedOnCasesVersion) && raw.basedOnCasesVersion >= 0 ? raw.basedOnCasesVersion : version, items: isPlainObject(raw.items) ? { ...raw.items } : {} }
}
async function readCasesFile(projectId, log) { return await readJson(await (await import('../store/basis.mjs')).designCasesPathOf(projectId), null, { log }) }
async function readPages(projectId, log) {
  const value = await readJson(projectFile(projectId, 'design', 'pages.json'), null, { log })
  return Array.isArray(value?.pages) ? value.pages.filter(isPlainObject) : []
}
function pickTargetCases(casesFile, caseIds) {
  const all = Array.isArray(casesFile?.cases) ? casesFile.cases.filter(isPlainObject) : []
  if (caseIds.length === 0) return all.filter(item => item.included === true)
  return all.filter(item => new Set(caseIds).has(item.id))
}
function normalizeRoute(route) { const value = textOf(route); return value ? (value.startsWith('/') ? value : `/${value}`) : '' }
function cleanSelectors(value) { return Array.isArray(value) ? [...new Set(value.map(item => textOf(item)).filter(Boolean))] : [] }

// ---- 校验：迁移 isSelectorAllowed / hardenSemanticExecSteps / disabledClickIssues / dataDependentIssues ----
/** 选择器必须原样出现在白名单里（不再允许 body 之类的兜底选择器）。 */
export function isSelectorAllowed(selector, whitelist) {
  const value = textOf(selector)
  return Boolean(value) && Array.isArray(whitelist) && whitelist.some(item => textOf(item) === value)
}
/** 安全加固：只整理字段空白与数字类型，不新增步骤、不替换选择器。 */
export function hardenSemanticExecSteps(steps) {
  if (!Array.isArray(steps)) return { steps, changed: false }
  let changed = false
  const next = steps.map(raw => {
    if (!isPlainObject(raw)) return raw
    const step = { ...raw }
    for (const field of ['op', 'selector', 'label', 'path', 'url', 'text']) {
      if (typeof step[field] !== 'string' || step[field] === step[field].trim()) continue
      step[field] = step[field].trim(); changed = true
    }
    if (typeof step.value === 'number' && Number.isFinite(step.value)) { step.value = String(step.value); changed = true }
    return step
  })
  return { steps: next, changed }
}
/** 点击默认 disabled 的元素且前面没有启用动作时给出问题。 */
export function disabledClickIssues(steps, disabledSelectors) {
  if (!Array.isArray(steps) || !Array.isArray(disabledSelectors) || disabledSelectors.length === 0) return []
  const issues = []
  let enabled = false
  steps.forEach((step, index) => {
    if (!isPlainObject(step)) return
    if (['fill', 'select'].includes(step.op)) enabled = true
    if (step.op !== 'click') return
    const selector = textOf(step.selector)
    const hit = disabledSelectors.map(item => textOf(item)).find(item => item && (item === selector || selector.includes(item) || item.includes(selector)))
    if (hit && !enabled) issues.push(`第 ${index + 1} 步点击了默认不可用的元素 ${hit}，前面没有启用它的步骤。`)
  })
  return issues
}
/** 断言依赖具体数据条数时给出提示（软提示，不阻断生成）。 */
export function dataDependentIssues(steps) {
  if (!Array.isArray(steps)) return []
  const issues = []
  steps.forEach((step, index) => {
    if (!isPlainObject(step) || step.op !== 'expect_text') return
    const text = `${textOf(step.text)} ${textOf(step.expected)} ${textOf(step.value)}`
    if (/(?:count|history|record|stat|badge|notification|favorite|collect|list)/i.test(textOf(step.selector)) && /\d|条|个|数量|第一|最新/.test(text)) {
      issues.push(`第 ${index + 1} 步的断言依赖具体数据条数或文案，容易随数据变化而失败。`)
    }
  })
  return issues
}
/** 相对路径（以 / 开头且不以 // 开头）或与前端地址同源的完整 URL。 */
function isSameOriginTarget(target, frontendUrl) {
  const value = textOf(target); if (!value) return false
  if (value.startsWith('/')) return !value.startsWith('//')
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const base = textOf(frontendUrl)
    return Boolean(base) && parsed.origin === new URL(base).origin
  } catch (error) { return false }
}
/** 校验一条用例的执行步骤，返回 { ok, issues }；issues 最多 20 条。 */
export function validateSteps(steps, options = {}) {
  const whitelist = Array.isArray(options.whitelist) ? options.whitelist : []
  const frontendUrl = textOf(options.frontendUrl)
  const issues = []
  const add = message => { if (issues.length < 20 && !issues.includes(message)) issues.push(message) }
  if (!Array.isArray(steps) || steps.length === 0) return { ok: false, issues: ['执行步骤为空，无法执行。'] }
  let expectCount = 0
  steps.forEach((raw, index) => {
    const where = `第 ${index + 1} 步`
    if (!isPlainObject(raw)) { add(`${where}不是合法的步骤对象。`); return }
    const op = textOf(raw.op)
    if (!ALLOWED_OPS.includes(op)) { add(`${where}的 op「${op || '（空）'}」不在允许的操作列表里。`); return }
    if (op.startsWith('expect_')) expectCount += 1
    if (!textOf(raw.label)) add(`${where}缺少说明文字 label。`)
    const checkSelector = () => {
      const selector = textOf(raw.selector)
      if (!selector) add(`${where}缺少 selector。`)
      else if (!isSelectorAllowed(selector, whitelist)) add(`${where}的选择器 ${selector} 不在页面真实元素白名单里。`)
    }
    if (op === 'goto') {
      if (!textOf(raw.path)) add(`${where}的 goto 缺少 path。`)
      else if (!isSameOriginTarget(raw.path, frontendUrl)) add(`${where}的 goto 路径必须同源：只能使用以 / 开头的相对路径，或与前端地址同源的完整 URL。`)
      return
    }
    if (op === 'expect_url') {
      if (!textOf(raw.url)) add(`${where}的 expect_url 缺少 url。`)
      else if (!isSameOriginTarget(raw.url, frontendUrl)) add(`${where}的 expect_url 地址必须同源：请写相对路径，或与前端地址同源的完整 URL。`)
      return
    }
    if (SELECTOR_OPS.has(op)) checkSelector()
    if (['fill', 'select', 'expect_value'].includes(op) && typeof raw.value !== 'string') add(`${where}缺少 value。`)
    if (op === 'press' && !textOf(raw.value)) add(`${where}的 press 缺少按键 value。`)
    if (op === 'expect_text') { const t = textOf(raw.text); if (!t) add(`${where}的 expect_text 缺少 text。`); else if (/[A-Za-z]/.test(t) && !/[\u4e00-\u9fa5]/.test(t)) add(`${where}的 expect_text 写了英文原文「${t}」：expect_text 只用于页面固定文案。`); else if (/提示|错误|失败|成功|跳转/.test(t)) add(`${where}的 expect_text 是语义描述「${t}」：改用 expect_url 或 expect_visible。`) }
  })
  for (const issue of disabledClickIssues(steps, options.disabledSelectors)) add(issue)
  if (expectCount === 0) add('没有断言步骤，无法判断结果。')
  return { ok: issues.length === 0, issues }
}

// ---- 元素抓取：默认调用 python/dom_probe.py；测试可注入 deps.probeDom ----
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
    return { ok: whitelist.length > 0, whitelist, elements: {}, detail: whitelist.length > 0 ? '' : (fallbackDetail || '没有抓取到可用元素'), disabledSelectors: [] }
  }
  if (!isPlainObject(raw)) return { ok: false, whitelist: [], elements: {}, detail: fallbackDetail || '页面没有被抓取', disabledSelectors: [] }
  const whitelist = cleanSelectors(raw.whitelist ?? raw.selectors)
  const status = Number(raw.status) || 0; const errorText = textOf(raw.error)
  const explicitOk = typeof raw.ok === 'boolean' ? raw.ok : null
  const ok = explicitOk !== null ? explicitOk : !(errorText || status >= 400 || ('status' in raw && status === 0))
  let detail = textOf(raw.detail) || errorText
  if (!detail && status >= 400) detail = `页面返回 HTTP ${status}`
  if (!detail && !ok) detail = fallbackDetail || '原因未知'
  return { ok, whitelist, elements: isPlainObject(raw.elements) ? raw.elements : {}, detail, disabledSelectors: cleanSelectors(raw.disabledSelectors), subRoutes: cleanSelectors(raw.subRoutes) }
}
function failAllRoutes(routes, detail) {
  const map = new Map()
  for (const route of routes) map.set(route, { ok: false, whitelist: [], elements: {}, detail, disabledSelectors: [] })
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
    if (!source) { map.set(route, { ok: false, whitelist: [], elements: {}, detail: '元素抓取没有返回结果', disabledSelectors: [] }); continue }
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

// ---- 模型调用与批次处理 ----
function replyOf(result) {
  if (typeof result === 'string') return { text: result, model: '' }
  if (!isPlainObject(result)) return { text: '', model: '' }
  const text = typeof result.reply === 'string' ? result.reply : (typeof result.text === 'string' ? result.text : '')
  return { text, model: textOf(result.modelName) || textOf(result.model) }
}
async function defaultCallModel(task, prompt, options) {
  const module = await import('../models/pool.mjs')
  if (typeof module?.call !== 'function') {
    throw new AppError('MODEL_UNAVAILABLE', '模型池没有提供 call 函数，暂时无法生成执行步骤。', '请稍后重试；如果反复出现，请把日志文件提供给开发者。')
  }
  return await module.call(task, prompt, options)
}
function indexReply(replyText) {
  let parsed; try { parsed = parseJsonReply(replyText) } catch (error) { return { error: describeError(error) } }
  const byId = new Map()
  for (const item of Array.isArray(parsed) ? parsed : []) if (isPlainObject(item) && textOf(item.id)) byId.set(textOf(item.id), item)
  return { byId }
}
/**
 * 一批最多 6 条：首次校验不通过时带问题清单重试一次；仍不通过保留步骤并标记 validation.ok=false。
 * 模型调用失败或回复不可用时，本批尚未产出步骤的用例不写入（不造默认步骤）。
 */
async function runBatch({ project, route, whitelist, subRoutes, cases, deps, ctl, frontendUrl, disabledSelectors, allRoutes }) {
  const callModel = typeof deps.callModel === 'function'
    ? deps.callModel
    : (task, prompt, opts) => defaultCallModel(task, prompt, { ctx: deps.ctx, ...opts })
  const log = deps.log ?? defaultLog
  const records = new Map()
  const failedIds = new Set()
  const pending = new Map(cases.map(item => [item.id, item]))
  let issues = []
  const failRound = async (batchCases, message, extra) => {
    note(ctl, message)
    await log.warn('review', message, extra)
    for (const item of batchCases) failedIds.add(item.id)
    pending.clear()
  }
  for (let attempt = 0; attempt < 2 && pending.size > 0; attempt += 1) {
    ensureNotAborted(deps.signal)
    const batchCases = [...pending.values()]
    const label = batchCases.map(item => item.id).join('、')
    const prompt = buildStepsPrompt({ route, whitelist, subRoutes, cases: batchCases, username: textOf(project?.target?.login?.username), issues, allRoutes })
    let reply
    try { reply = await callModel('review_steps', prompt, { signal: deps.signal }) } catch (error) {
      if (deps.signal?.aborted === true) throw abortError()
      await failRound(batchCases, `用例 ${label} 生成执行步骤失败：${describeError(error)}`, { route, caseIds: batchCases.map(item => item.id) })
      break
    }
    const replyData = replyOf(reply)
    const indexed = indexReply(replyData.text)
    if (indexed.error || indexed.byId.size === 0) {
      await failRound(batchCases, `用例 ${label} 的模型回复无法使用：${indexed.error || '没有步骤数据'}`, { route })
      break
    }
    const retryIssues = []
    for (const caseItem of batchCases) {
      const replyItem = indexed.byId.get(caseItem.id)
      if (!replyItem) {
        if (attempt === 0) retryIssues.push(`用例 ${caseItem.id} 没有返回执行步骤。`)
        else { failedIds.add(caseItem.id); pending.delete(caseItem.id); note(ctl, `用例 ${caseItem.id} 没有生成执行步骤：模型没有返回该用例。`) }
        continue
      }
      const unsupported = textOf(replyItem.unsupported)
      if (unsupported) {
        failedIds.add(caseItem.id); pending.delete(caseItem.id)
        note(ctl, `用例 ${caseItem.id} 没有生成执行步骤：${unsupported}（本页白名单 ${whitelist.length} 个元素，其中可输入 ${whitelist.filter(f => /input|textarea|select/i.test(String(f))).length} 个）`)
        continue
      }
      const hardened = hardenSemanticExecSteps(replyItem.steps).steps
      for (const softIssue of dataDependentIssues(hardened)) note(ctl, `用例 ${caseItem.id} 的步骤提示：${softIssue}`)
      if (!Array.isArray(hardened) || hardened.length === 0) {
        if (attempt === 0) retryIssues.push(`用例 ${caseItem.id} 没有返回执行步骤。`)
        else { failedIds.add(caseItem.id); pending.delete(caseItem.id); note(ctl, `用例 ${caseItem.id} 没有生成执行步骤：模型返回的步骤为空。`) }
        continue
      }
      const validation = validateSteps(hardened, { whitelist, route, frontendUrl, disabledSelectors })
      if (validation.ok) {
        records.set(caseItem.id, { steps: hardened, validation, model: replyData.model })
        failedIds.delete(caseItem.id); pending.delete(caseItem.id)
        continue
      }
      if (attempt === 0) { retryIssues.push(`用例 ${caseItem.id}：${validation.issues.join('；')}`); continue }
      records.set(caseItem.id, { steps: hardened, validation, model: replyData.model })
      failedIds.add(caseItem.id); pending.delete(caseItem.id)
      note(ctl, `用例 ${caseItem.id} 的执行步骤校验未通过：${validation.issues.join('；')}`)
    }
    issues = retryIssues
  }
  for (const id of pending.keys()) failedIds.add(id)
  return { records, failedIds }
}
async function readRunResult(projectId, runId, caseId, log) {
  if (!/^[A-Za-z0-9_.-]{1,80}$/.test(runId)) throw notFound('运行记录不存在。', '请刷新评审记录后重试。')
  const run = await readJson(projectFile(projectId, 'review', 'runs', runId, 'run.json'), null, { log })
  if (!isPlainObject(run)) throw notFound('运行记录不存在。', '请先完成一次评审后再修复执行步骤。')
  const result = isPlainObject(run.results) ? run.results[caseId] : null
  if (!isPlainObject(result)) throw notFound('这次运行里没有该用例的结果。', '请刷新评审记录后重试。')
  return result
}
/** 执行步骤生成任务：全部成功为 succeeded；抓取失败、模型失败或校验未通过为 partial。 */
export async function generateStepsForProject(options = {}) {
  const projectId = textOf(options.projectId)
  const caseIds = Array.isArray(options.caseIds) ? options.caseIds.map(item => textOf(item)).filter(Boolean) : []
  const deps = isPlainObject(options.deps) ? options.deps : {}
  const ctl = options.ctl ?? deps.ctl ?? null
  const signal = ctl?.signal ?? deps.signal
  const log = deps.log ?? defaultLog
  if (!projectId) throw badInput('缺少项目 ID。', '请从项目列表重新打开项目。')
  const project = await getProject(projectId)
  if (!project) throw notFound()
  const casesFile = await readCasesFile(projectId, log)
  const casesVersion = casesVersionOf(casesFile)
  const targets = pickTargetCases(casesFile, caseIds)
  if (targets.length === 0) throw badInput('没有可生成执行步骤的用例。', '请先在用例列表里勾选要评审的用例。')
  let failed = 0
  if (caseIds.length > 0) {
    const found = new Set(targets.map(item => item.id))
    const missing = caseIds.filter(id => !found.has(id))
    if (missing.length > 0) { failed += missing.length; note(ctl, `以下用例不存在，已跳过：${missing.join('、')}。`) }
  }
  const pageById = new Map((await readPages(projectId, log)).map(page => [page.id, page]))
  const groups = new Map()
  for (const item of targets) {
    const page = pageById.get(item.pageId)
    const route = normalizeRoute(page?.route)
    if (!page || !route) { failed += 1; note(ctl, `用例所在页面 ${textOf(item.pageId) || '（空）'} 不存在或没有路由，跳过用例 ${item.id}。`); continue }
    if (!groups.has(route)) groups.set(route, [])
    groups.get(route).push(item)
  }
  const routes = [...groups.keys()]
  const allProjectRoutes = (await readPages(projectId, log)).map(page => normalizeRoute(page.route)).filter(Boolean); let probes = new Map()
  if (routes.length > 0) {
    const probeStart = Date.now()
    notify(ctl, 0, `探测页面元素（${routes.length} 个页面）`)
    note(ctl, `正在抓取 ${routes.length} 个页面的实时元素（${routes.join('、')}）...`)
    probes = await probeRoutes({ project, routes, deps: { ...deps, signal } })
    note(ctl, `页面元素抓取完成（${((Date.now() - probeStart) / 1000).toFixed(1)} 秒）。`)
  }
  let done = 0
  let wroteAny = false
  const allBatches = []
  for (const route of routes) {
    ensureNotAborted(signal)
    const groupCases = groups.get(route)
    const probed = probes.get(route) ?? { ok: false, whitelist: [], detail: '元素抓取没有返回该页面的结果' }
    if (!probed.ok) { failed += groupCases.length; note(ctl, `页面 ${route} 元素抓取失败：${probed.detail || '原因未知'}，该页面的用例不生成步骤。`); await log.warn('review', `页面元素抓取失败：${route}`, { detail: probed.detail || '' }); continue }
    if (!Array.isArray(probed.whitelist) || probed.whitelist.length === 0) { failed += groupCases.length; note(ctl, `页面 ${route} 没有抓取到可用元素，该页面的用例不生成步骤。`); continue }
    for (let start = 0; start < groupCases.length; start += MAX_BATCH_SIZE) allBatches.push({ route, probed, batch: groupCases.slice(start, start + MAX_BATCH_SIZE) })
  }
  let batchCursor = 0
  const runBatchWorker = async () => {
    while (batchCursor < allBatches.length) {
      ensureNotAborted(signal)
      const idx = batchCursor; batchCursor += 1
      const { route, probed, batch } = allBatches[idx]
      const batchStart = Date.now()
      note(ctl, `[批次 ${idx + 1}/${allBatches.length}] 正在为 ${batch.map(i => i.id).join('、')} 生成执行步骤...`)
      const result = await runBatch({
        project, route, whitelist: probed.whitelist, subRoutes: probed.subRoutes, ctl, frontendUrl: textOf(project.target?.frontendUrl), disabledSelectors: probed.disabledSelectors, allRoutes: allProjectRoutes.length > 0 ? allProjectRoutes : routes,
        cases: batch.map(item => ({ id: item.id, title: item.title, steps: item.steps, expected: item.expected, negative: item.negative === true })),
        deps: { ...deps, signal },
      })
      const generatedAt = nowIsoOf(deps)
      const entries = new Map()
      for (const [caseId, record] of result.records) entries.set(caseId, { generatedAt, model: record.model || '', edited: false, validation: record.validation, steps: record.steps })
      if (entries.size > 0) {
        await updateJson(stepsFileOf(projectId), null, current => {
          const base = normalizeStepsFile(current, casesVersion); const items = { ...base.items }
          for (const [caseId, record] of entries) items[caseId] = record
          return { schemaVersion: 2, basedOnCasesVersion: casesVersion, items }
        }, { log }); wroteAny = true
      }
      const validCount = [...result.records.values()].filter(record => record.validation.ok).length
      failed += batch.length - validCount; done += batch.length
      note(ctl, `[${done}/${targets.length}] 批次 ${idx + 1}/${allBatches.length} 完成，可用 ${validCount}/${batch.length} 条（${((Date.now() - batchStart) / 1000).toFixed(1)} 秒）。`)
      notify(ctl, done, batch[batch.length - 1]?.id)
    }
  }
  if (allBatches.length > 0) await Promise.all(Array.from({ length: Math.min(3, allBatches.length) }, () => runBatchWorker()))
  // 一条步骤都没生成时也写出空结构，保证界面能读到“没有步骤”，不伪造步骤。
  if (!wroteAny) await updateJson(stepsFileOf(projectId), null, current => normalizeStepsFile(current, casesVersion), { log })
  if (ctl && typeof ctl.setResultRef === 'function') ctl.setResultRef('review/steps.json')
  return { status: failed > 0 ? 'partial' : 'succeeded' }
}

// ---- 手动修改与 AI 修复 ----
async function caseRouteOf(projectId, caseId, log) {
  const casesFile = await readCasesFile(projectId, log)
  const caseItem = (Array.isArray(casesFile?.cases) ? casesFile.cases.filter(isPlainObject) : []).find(item => item.id === caseId)
  if (!caseItem) throw notFound(`用例不存在：${caseId}。`, '请刷新用例列表后重试。')
  const page = (await readPages(projectId, log)).find(item => item.id === caseItem.pageId)
  const route = normalizeRoute(page?.route)
  if (!route) throw badInput('用例所在页面没有路由，无法校验执行步骤。', '请重新扫描页面后再试。')
  return { caseItem, route, casesVersion: casesVersionOf(casesFile) }
}
async function whitelistOfRoute(project, route, deps) {
  const probed = (await probeRoutes({ project, routes: [route], deps })).get(route)
  if (!probed || !probed.ok) return { ok: false, whitelist: [], disabledSelectors: [], detail: probed?.detail || '元素抓取没有返回该页面的结果' }
  return probed
}
/** 手动修改执行步骤：重新校验后写入，返回 { validation }。 */
export async function updateCaseSteps(options = {}) {
  const projectId = textOf(options.projectId)
  const caseId = textOf(options.caseId)
  const steps = Array.isArray(options.steps) ? options.steps : null
  const deps = isPlainObject(options.deps) ? options.deps : {}
  const log = deps.log ?? defaultLog
  if (!projectId) throw badInput('缺少项目 ID。', '请从项目列表重新打开项目。')
  if (!caseId) throw badInput('缺少用例编号。', '请刷新用例列表后重试。')
  if (!steps) throw badInput('执行步骤必须是数组。', '请检查步骤内容后重试。')
  const project = await getProject(projectId)
  if (!project) throw notFound()
  const { route, casesVersion } = await caseRouteOf(projectId, caseId, log)
  const probed = await whitelistOfRoute(project, route, deps)
  const validation = probed.ok
    ? validateSteps(steps, { whitelist: probed.whitelist, route, frontendUrl: textOf(project.target?.frontendUrl), disabledSelectors: probed.disabledSelectors })
    : { ok: false, issues: [`页面 ${route} 元素抓取失败：${probed.detail}，无法确认选择器是否存在。`] }
  await updateJson(stepsFileOf(projectId), null, current => {
    const base = normalizeStepsFile(current, casesVersion)
    const previous = isPlainObject(base.items[caseId]) ? base.items[caseId] : {}
    const item = { ...previous, steps, edited: true, validation, generatedAt: nowIsoOf(deps) }
    delete item.suggestion
    return { ...base, items: { ...base.items, [caseId]: item } }
  }, { log })
  return { validation }
}
/** AI 修复：建议写入 items[caseId].suggestion，不覆盖原步骤；product_bug 时不写 steps。 */
export async function aiFixCaseSteps(options = {}) {
  const projectId = textOf(options.projectId)
  const runId = textOf(options.runId)
  const caseId = textOf(options.caseId)
  const deps = isPlainObject(options.deps) ? options.deps : {}
  const ctl = options.ctl ?? deps.ctl ?? null
  const signal = ctl?.signal ?? deps.signal
  const log = deps.log ?? defaultLog
  if (!projectId) throw badInput('缺少项目 ID。', '请从项目列表重新打开项目。')
  if (!runId) throw badInput('缺少运行编号。', '请刷新评审记录后重试。')
  if (!caseId) throw badInput('缺少用例编号。', '请刷新评审记录后重试。')
  const project = await getProject(projectId)
  if (!project) throw notFound()
  const result = await readRunResult(projectId, runId, caseId, log)
  if (textOf(result.status) !== 'failed') throw badInput('只有失败的用例才能修复执行步骤。', '请选择结果为“失败”的用例。')
  const runSteps = Array.isArray(result.steps) ? result.steps.filter(isPlainObject) : []
  const failedIndex = runSteps.findIndex(step => step.status === 'failed')
  if (failedIndex < 0) throw badInput('运行记录里没有失败的步骤。', '请刷新评审记录后重试。')
  const failedRunStep = runSteps[failedIndex]
  const { caseItem, route, casesVersion } = await caseRouteOf(projectId, caseId, log)
  const stepsFile = normalizeStepsFile(await readJson(stepsFileOf(projectId), null, { log }), casesVersion)
  const item = isPlainObject(stepsFile.items[caseId]) ? stepsFile.items[caseId] : null
  if (!item || !Array.isArray(item.steps) || item.steps.length === 0) throw badInput('该用例还没有可修复的执行步骤。', '请先生成执行步骤。')
  const index = Number.isInteger(failedRunStep.index) && failedRunStep.index > 0 ? failedRunStep.index : failedIndex + 1
  const original = item.steps[index - 1] ?? item.steps.find(step => isPlainObject(step)
    && textOf(step.op) === textOf(failedRunStep.op) && textOf(step.label) === textOf(failedRunStep.label))
  const failedStep = {
    index, op: textOf(original?.op) || textOf(failedRunStep.op), selector: textOf(original?.selector), label: textOf(original?.label) || textOf(failedRunStep.label),
  }
  const errorText = textOf(result.error) || textOf(failedRunStep.error) || '（没有错误信息）'
  const probed = await whitelistOfRoute(project, route, deps)
  if (!probed.ok) throw new AppError('TARGET_UNREACHABLE', `页面 ${route} 元素抓取失败：${probed.detail}，暂时不能修复步骤。`, '请确认被测系统可以正常打开后重试。')
  if (probed.whitelist.length === 0) throw new AppError('TARGET_UNREACHABLE', `页面 ${route} 没有抓取到可用元素，暂时不能修复步骤。`, '请确认页面已经加载出可操作的元素后重试。')
  const callModel = typeof deps.callModel === 'function'
    ? deps.callModel
    : (task, prompt, opts) => defaultCallModel(task, prompt, { ctx: deps.ctx, ...opts })
  const prompt = buildAiFixPrompt({ caseTitle: caseItem.title, expected: caseItem.expected, steps: item.steps, failedStep, error: errorText, whitelist: probed.whitelist })
  let reply
  try { reply = await callModel('review_steps', prompt, { signal }) } catch (error) {
    if (signal?.aborted === true) throw abortError('AI 修复执行步骤已取消。')
    await log.warn('review', `AI 修复执行步骤失败：${caseId}`, { runId, error: describeError(error) })
    throw new AppError('MODEL_UNAVAILABLE', `AI 修复执行步骤失败：${describeError(error)}`, '请稍后重试；如果反复出现，请把日志文件提供给开发者。')
  }
  ensureNotAborted(signal)
  let parsedReply
  try { parsedReply = parseJsonReply(replyOf(reply).text) } catch (error) {
    throw new AppError('MODEL_UNAVAILABLE', `模型返回的修复建议无法解析：${describeError(error)}`, '请稍后重试。')
  }
  const suggestionRaw = Array.isArray(parsedReply) ? parsedReply.find(isPlainObject) : parsedReply
  if (!isPlainObject(suggestionRaw)) throw new AppError('MODEL_UNAVAILABLE', '模型没有返回可用的修复建议。', '请稍后重试。')
  const at = nowIsoOf(deps)
  let suggestion
  if (textOf(suggestionRaw.verdict) === 'product_bug') {
    suggestion = { verdict: 'product_bug', reason: textOf(suggestionRaw.reason) || '模型判断为被测系统缺陷，但没有给出原因。', at, runId }
  } else if (textOf(suggestionRaw.verdict) === 'steps_fixed') {
    const fixed = hardenSemanticExecSteps(suggestionRaw.steps).steps
    if (!Array.isArray(fixed) || fixed.length === 0) throw new AppError('MODEL_UNAVAILABLE', '模型没有返回修复后的执行步骤。', '请稍后重试。')
    const validation = validateSteps(fixed, { whitelist: probed.whitelist, route, frontendUrl: textOf(project.target?.frontendUrl), disabledSelectors: probed.disabledSelectors })
    const changes = Array.isArray(suggestionRaw.changes) ? suggestionRaw.changes.map(item => textOf(item)).filter(Boolean) : []
    suggestion = { verdict: 'steps_fixed', steps: fixed, changes, validation, at, runId }
  } else {
    throw new AppError('MODEL_UNAVAILABLE', '模型没有给出可用的修复结论（需要 product_bug 或 steps_fixed）。', '请稍后重试。')
  }
  await updateJson(stepsFileOf(projectId), null, current => {
    const base = normalizeStepsFile(current, casesVersion)
    const previous = isPlainObject(base.items[caseId]) ? base.items[caseId] : null
    if (!previous) throw badInput('该用例的执行步骤已不存在。', '请重新生成执行步骤后再修复。')
    return { ...base, items: { ...base.items, [caseId]: { ...previous, suggestion } } }
  }, { log })
  if (ctl && typeof ctl.setResultRef === 'function') ctl.setResultRef('review/steps.json')
  return suggestion
}

// ---- 路由处理器 ----
/** review.* 的四个 action。 */
export function stepsHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  const queueOf = typeof deps.queueOf === 'function' ? deps.queueOf : (deps.queue ? async () => deps.queue : async () => (await import('../tasks/queue.mjs')).taskQueue)
  const runDeps = { log, now: deps.now, stateDir: deps.stateDir, ctx: deps.ctx, hostSession: deps.hostSession, callModel: deps.callModel, probeDom: deps.probeDom }
  return {
    'review.generateSteps': {
      kind: 'task',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        caseIds: { type: 'array', max: 200, item: { type: 'string', min: 1, max: 64 }, optional: true },
      },
      async handler({ projectId, caseIds }) {
        const ids = Array.isArray(caseIds) ? caseIds : []
        if (!(await getProject(projectId))) throw notFound()
        const total = pickTargetCases(await readCasesFile(projectId, log), ids).length
        if (total === 0) throw badInput('没有可生成执行步骤的用例。', '请先在用例列表里勾选要评审的用例。')
        return await (await queueOf()).submit({
          projectId, kind: 'review.steps', label: `生成执行步骤 · ${total} 条用例`, total,
          run: ctl => generateStepsForProject({ projectId, caseIds: ids, deps: { ...runDeps, signal: ctl.signal }, ctl }),
        })
      },
    },
    'review.updateSteps': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 }, caseId: { type: 'string', min: 1, max: 64 }, steps: { type: 'array', max: 100, item: { type: 'object' } } },
      async handler({ projectId, caseId, steps }) { return await updateCaseSteps({ projectId, caseId, steps, deps: runDeps }) },
    },
    'review.aiFixSteps': {
      kind: 'task',
      params: { projectId: { type: 'string', min: 1, max: 32 }, runId: { type: 'string', min: 1, max: 80 }, caseId: { type: 'string', min: 1, max: 64 } },
      async handler({ projectId, runId, caseId }) {
        if (!(await getProject(projectId))) throw notFound()
        const result = await readRunResult(projectId, runId, caseId, log)
        if (textOf(result.status) !== 'failed') throw badInput('只有失败的用例才能修复执行步骤。', '请选择结果为“失败”的用例。')
        return await (await queueOf()).submit({
          projectId, kind: 'review.steps', label: `修复执行步骤 · ${caseId}`, total: 1,
          run: ctl => aiFixCaseSteps({ projectId, runId, caseId, deps: { ...runDeps, signal: ctl.signal }, ctl }),
        })
      },
    },
    'review.getSteps': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        if (!(await getProject(projectId))) throw notFound()
        const casesFile = await readCasesFile(projectId, log)
        return normalizeStepsFile(await readJson(stepsFileOf(projectId), null, { log }), casesVersionOf(casesFile))
      },
    },
  }
}
