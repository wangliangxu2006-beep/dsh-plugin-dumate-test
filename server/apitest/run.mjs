// 接口执行（说明书 6.4 / 8.4.4 / T17）。
// 只读接口直接测，写接口必须带确认令牌；每个请求发出前都经过 safety.checkRequest 复核。
// 登录只做一次，Cookie 与令牌复用到全部请求；结果按任务 5 的判定表写入运行记录。
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { loginForSession } from '../login/probe.mjs'
import { projectFile } from '../paths.mjs'
import { sanitizePayload } from '../sanitize.mjs'
import { readJson, updateJson, writeJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'
import { readSettings } from '../store/settings.mjs'
import { readEndpointCases } from './cases.mjs'
import { checkRequest, classify } from './safety.mjs'

/** 运行记录版本号 */
export const APITEST_RUN_SCHEMA_VERSION = 2
/** 同时执行的请求数 */
export const APITEST_RUN_CONCURRENCY = 4
/** 单请求超时时间（毫秒） */
export const APITEST_RUN_TIMEOUT_MS = 10000
/** 响应体最多保存的字符数（脱敏后） */
export const APITEST_RUN_BODY_LIMIT = 4096

const FULL_URL_PATTERN = /^https?:\/\//i
const BRACE_PARAM_PATTERN = /\{([A-Za-z_][\w-]*)(?::[^}]*)?\}/g
const COLON_PARAM_PATTERN = /:([A-Za-z_][\w-]*)/g
const CANCELED_REASON = '任务已取消，未执行'

function describeError(error) { return error instanceof Error ? error.message : String(error) }
function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }
function textOf(value) { return typeof value === 'string' ? value : '' }
function badInput(message, hint) { return new AppError('BAD_INPUT', message, hint) }
function projectNotFound() { return new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。') }
function pad2(value) { return String(value).padStart(2, '0') }

/** UTC 时间戳：YYYYMMDDTHHMMSS（与任务编号一致，便于按时间排序运行记录） */
function formatUtcStamp(date) {
  const day = `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`
  return `${day}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}`
}

/** 运行编号：r_ + UTC 时间 + 4 位随机十六进制，重名时重新生成。 */
function createRunId(projectId) {
  const stamp = formatUtcStamp(new Date())
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const id = `r_${stamp}_${randomBytes(2).toString('hex')}`
    if (!existsSync(projectFile(projectId, 'apitest', 'runs', `${id}.json`))) return id
  }
  throw new AppError('INTERNAL', '无法生成运行编号。', '请重试；如果反复出现，请把日志文件提供给开发者。')
}

/** 项目请求基地址：后端优先，其次前端。 */
function baseUrlOf(project) {
  return textOf(project?.target?.backendUrl).trim() || textOf(project?.target?.frontendUrl).trim()
}

/** 读取扫描结果与接口用例；两者缺一都提示先去扫描，不凭空生成接口。 */
async function readRunInputs(projectId, logger) {
  const rawCatalog = await readJson(projectFile(projectId, 'apitest', 'catalog.json'), null, { log: logger })
  const rawCases = await readJson(projectFile(projectId, 'apitest', 'cases.json'), null, { log: logger })
  const endpoints = Array.isArray(rawCatalog?.endpoints) ? rawCatalog.endpoints : []
  if (!isPlainObject(rawCatalog) || endpoints.length === 0 || !isPlainObject(rawCases)) {
    throw badInput('还没有扫描接口，请先扫描。', '请先在第 3 步扫描接口，再运行接口测试。')
  }
  const casesFile = await readEndpointCases(projectId, { log: logger })
  return { catalog: rawCatalog, casesFile }
}

/** 按 endpointIds 过滤接口；不传或空数组表示全部。 */
function selectEndpoints(catalog, endpointIds) {
  const all = (Array.isArray(catalog?.endpoints) ? catalog.endpoints : []).filter(
    endpoint => isPlainObject(endpoint) && textOf(endpoint.method).trim() && textOf(endpoint.path).trim(),
  )
  let selected = all
  if (Array.isArray(endpointIds) && endpointIds.length > 0) {
    const wanted = new Set(endpointIds.map(item => String(item)))
    selected = all.filter(endpoint => wanted.has(textOf(endpoint.id)))
    if (selected.length === 0) {
      throw badInput('选中的接口都不存在，请刷新接口列表后重试。', '请重新扫描接口或刷新页面。')
    }
  }
  if (selected.length === 0) {
    throw badInput('还没有扫描接口，请先扫描。', '请先在第 3 步扫描接口，再运行接口测试。')
  }
  return selected
}

/** 接口路径里的参数名；优先用扫描结果，缺失时从路径写法里提取。 */
function pathParamNamesOf(endpoint) {
  const declared = Array.isArray(endpoint.pathParams)
    ? endpoint.pathParams.filter(name => typeof name === 'string' && name)
    : []
  if (declared.length > 0) return [...new Set(declared)]
  const names = new Set()
  for (const match of textOf(endpoint.path).matchAll(BRACE_PARAM_PATTERN)) names.add(match[1])
  for (const match of textOf(endpoint.path).matchAll(COLON_PARAM_PATTERN)) names.add(match[1])
  return [...names]
}

function paramValueOf(caseFile, name) {
  const params = isPlainObject(caseFile?.pathParams) ? caseFile.pathParams : {}
  const raw = params[name]
  if (raw === undefined || raw === null) return '1'
  return String(raw)
}

/**
 * 构造请求地址：把 {id} / :id 换成用例里的值并做 encodeURIComponent。
 * 若某个路径参数值本身是完整 http(s) 地址，则直接把它当作 URL 交给安全检查。
 */
function buildRequestUrl(endpoint, caseFile, base) {
  let injectedUrl = ''
  const replace = (match, name) => {
    const raw = paramValueOf(caseFile, name)
    if (FULL_URL_PATTERN.test(raw)) {
      injectedUrl = raw
      return raw
    }
    return encodeURIComponent(raw)
  }
  let target = textOf(endpoint.path)
  target = target.replace(BRACE_PARAM_PATTERN, replace)
  target = target.replace(COLON_PARAM_PATTERN, replace)
  if (injectedUrl) return { url: injectedUrl, injected: true }
  try {
    return { url: new URL(target, base).toString(), injected: false }
  } catch (error) {
    return { url: '', injected: false, detail: describeError(error) }
  }
}

function parseUrl(value) {
  try {
    return new URL(value)
  } catch (error) {
    return null
  }
}

function sameOrigin(left, right) {
  const a = parseUrl(left)
  const b = parseUrl(right)
  return Boolean(a && b && a.origin === b.origin)
}

function hostOf(url) {
  const parsed = parseUrl(url)
  return parsed ? parsed.host : ''
}

/** 请求头：Accept 固定；登录成功后带 Cookie 与 Authorization；写请求带 JSON 类型。 */
function buildHeaders({ login, write }) {
  const headers = { Accept: 'application/json, text/plain, */*' }
  if (login?.ok === true) {
    if (textOf(login.cookie)) headers.Cookie = login.cookie
    if (textOf(login.token)) headers.Authorization = `Bearer ${login.token}`
  }
  if (write) headers['Content-Type'] = 'application/json'
  return headers
}

function truncatePreview(text) {
  return String(text ?? '').slice(0, APITEST_RUN_BODY_LIMIT)
}

function contentTypeOf(response) {
  return typeof response?.headers?.get === 'function' ? String(response.headers.get('content-type') ?? '') : ''
}

/**
 * 生成响应体预览：最多 4 KB。JSON 先解析成对象再脱敏，避免 password 字段以文本形式漏出；
 * 非 JSON 直接按文本脱敏。解析失败时记 warn 并退回文本脱敏，不吞掉原因。
 */
async function buildBodyPreview(text, contentType, logger) {
  const raw = String(text ?? '')
  if (!raw) return ''
  const trimmed = raw.trim()
  const looksJson = contentType.toLowerCase().includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[')
  if (!looksJson) return truncatePreview(String(sanitizePayload(raw)))
  try {
    return truncatePreview(JSON.stringify(sanitizePayload(JSON.parse(raw))))
  } catch (error) {
    await logger.warn('apitest', '响应体声明为 JSON 但无法解析，已按文本脱敏。', { error: describeError(error) })
    return truncatePreview(String(sanitizePayload(raw)))
  }
}

function createResult(endpoint) {
  const method = textOf(endpoint.method).trim().toUpperCase()
  return {
    endpointId: textOf(endpoint.id),
    caseId: '',
    method,
    path: textOf(endpoint.path),
    url: '',
    status: 'not_run',
    httpStatus: 0,
    durationMs: 0,
    reason: '',
    request: { method, url: '', headersMasked: {} },
    response: null,
  }
}

function skip(result, reason) {
  result.status = 'skipped'
  result.reason = reason
  return result
}

/** 按任务 5 的判定表给出结果与理由。 */
function judgeResponse({ status, isWrite, loginOk, hasPathParams }) {
  if (status >= 500) return { status: 'failed', reason: `服务端返回 HTTP ${status}，接口执行出错。` }
  if (loginOk && (status === 401 || status === 403)) return { status: 'failed', reason: '已登录但没有权限' }
  if (status === 404) {
    if (hasPathParams) return { status: 'skipped', reason: '示例参数不存在，请在接口详情里填写真实参数' }
    return { status: 'failed', reason: '接口不存在（HTTP 404）' }
  }
  if (isWrite && (status === 400 || status === 422)) {
    return { status: 'passed', reason: '接口正确拒绝了空请求体' }
  }
  if (status >= 200 && status < 500) return { status: 'passed', reason: '' }
  return { status: 'failed', reason: `服务端返回 HTTP ${status}。` }
}

function isTimeoutError(error) {
  return error?.name === 'TimeoutError' || error?.code === 'ETIMEDOUT'
}

/**
 * 执行单个接口：先分类，再构造地址，再经过 checkRequest，最后才发请求。
 * 所有分支都返回结果对象，不向调用方抛网络错误（网络错误记 failed）。
 */
async function executeEndpoint(context) {
  const { endpoint, caseFile, base, project, settings, login, includeWrite, fetchImpl, logger } = context
  const result = createResult(endpoint)
  result.caseId = textOf(caseFile?.id)
  const method = result.method
  const verdict = classify(method, textOf(endpoint.path), settings)

  if (verdict.kind === 'blocked') {
    return skip(result, textOf(verdict.reason) || '安全规则禁止该请求')
  }

  const isWrite = verdict.kind === 'write'
  if (isWrite && includeWrite !== true) {
    return skip(result, '写入请求需要确认')
  }
  if (isWrite && settings?.safety?.allowWriteRequests === 'never') {
    return skip(result, '安全规则禁止写请求')
  }

  const built = buildRequestUrl(endpoint, caseFile, base)
  result.url = built.url
  result.request.url = built.url
  if (!built.url) return skip(result, '接口地址无法解析，请检查项目地址和接口路径')
  if (built.injected && !sameOrigin(base, built.url)) {
    return skip(result, `路径参数指向的地址（${hostOf(built.url) || '无法解析'}）与项目地址不一致，已拦截`)
  }

  const check = checkRequest({ method, url: built.url, project, settings })
  if (check.ok !== true) {
    return skip(result, textOf(check.reason) || '安全规则禁止该请求')
  }

  const hasPathParams = pathParamNamesOf(endpoint).length > 0
  const headers = buildHeaders({ login, write: isWrite })
  result.request.headersMasked = sanitizePayload(headers)
  const init = { method, headers }
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    init.signal = AbortSignal.timeout(APITEST_RUN_TIMEOUT_MS)
  }
  if (isWrite) init.body = JSON.stringify(caseFile?.body ?? {})

  const started = Date.now()
  let response = null
  try {
    response = await fetchImpl(built.url, init)
    const text = await response.text()
    result.durationMs = Date.now() - started
    result.httpStatus = response.status
    const contentType = contentTypeOf(response)
    result.response = {
      status: response.status,
      contentType,
      bodyPreview: await buildBodyPreview(text, contentType, logger),
    }
    const judgement = judgeResponse({
      status: response.status,
      isWrite,
      loginOk: login?.ok === true,
      hasPathParams,
    })
    result.status = judgement.status
    result.reason = judgement.reason
    return result
  } catch (error) {
    result.durationMs = Date.now() - started
    result.httpStatus = response ? response.status : 0
    result.status = 'failed'
    result.reason = isTimeoutError(error) ? '请求超时' : describeError(error)
    if (response) {
      result.response = { status: response.status, contentType: contentTypeOf(response), bodyPreview: '' }
    }
    return result
  }
}

/**
 * 接口执行任务主体。读项目、设置、接口目录与用例；登录一次后按并发 4 执行。
 * 取消时未开始的接口标记 not_run，已完成的结果保留，运行记录仍会写出。
 */
export async function runApitest({ projectId, endpointIds, includeWrite, deps = {}, ctl = {} } = {}) {
  const logger = deps.log ?? defaultLog
  const fetchImpl = typeof deps.fetchImpl === 'function' ? deps.fetchImpl : fetch
  const project = deps.project ?? await getProject(projectId)
  if (!project) throw projectNotFound()
  const settings = deps.settings ?? await readSettings({ log: logger })
  const inputs = await readRunInputs(projectId, logger)
  const endpoints = selectEndpoints(inputs.catalog, endpointIds)
  const base = baseUrlOf(project)
  if (!base) {
    throw badInput('项目还没有填写前端或后端地址。', '请先在项目配置里填写访问地址。')
  }

  const progress = (done, current) => {
    if (typeof ctl.progress === 'function') ctl.progress(done, current)
  }
  const say = line => {
    if (typeof ctl.log === 'function') ctl.log(line)
  }
  const cancelled = () => ctl.signal?.aborted === true
    || (typeof ctl.isCancelled === 'function' && ctl.isCancelled())

  const startedAt = new Date().toISOString()
  const runId = createRunId(projectId)
  let login = { ok: false, path: '', mode: '', detail: '项目没有配置登录账号，按未登录执行。' }
  let session = { ok: false, cookie: '', token: '' }
  const loginConfig = project.target?.login

  if (textOf(loginConfig?.username).trim() && loginConfig?.hasPassword === true) {
    try {
      const outcome = await loginForSession(project, { fetchImpl, log: logger })
      if (outcome.ok) {
        session = outcome
        login = { ok: true, path: outcome.path, mode: outcome.mode, detail: outcome.detail }
        say(`登录成功：${outcome.path}`)
      } else {
        login = { ok: false, path: textOf(outcome.path), mode: '', detail: outcome.detail }
        await logger.warn('apitest', '接口执行登录失败，继续执行只读接口。', {
          projectId,
          detail: outcome.detail,
        })
        say(`登录失败，继续执行只读接口：${outcome.detail}`)
      }
    } catch (error) {
      const detail = `登录出错：${describeError(error)}`
      login = { ok: false, path: '', mode: '', detail }
      await logger.err('apitest', '接口执行登录出错，继续执行只读接口。', {
        projectId,
        error: describeError(error),
      })
      say(detail)
    }
  }

  const results = new Array(endpoints.length).fill(null)
  let done = 0
  const report = (index, item) => {
    results[index] = item
    done += 1
    progress(done, `${item.method} ${item.path}`)
  }
  let nextIndex = 0

  async function worker() {
    for (;;) {
      if (cancelled()) return
      const index = nextIndex
      nextIndex += 1
      if (index >= endpoints.length) return
      const caseFile = inputs.casesFile.cases.find(item => item.endpointId === textOf(endpoints[index].id))
        ?? inputs.casesFile.cases.find(item => item.method === textOf(endpoints[index].method).toUpperCase()
          && item.path === textOf(endpoints[index].path))
        ?? null
      const item = await executeEndpoint({
        endpoint: endpoints[index],
        caseFile,
        base,
        project,
        settings,
        login: session,
        includeWrite,
        fetchImpl,
        logger,
      })
      report(index, item)
      if (item.status === 'failed') say(`失败：${item.method} ${item.path}（${item.reason}）`)
    }
  }

  const workerCount = Math.min(APITEST_RUN_CONCURRENCY, endpoints.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))

  const wasCancelled = cancelled()
  for (let index = 0; index < results.length; index += 1) {
    if (results[index]) continue
    const item = createResult(endpoints[index])
    item.status = 'not_run'
    item.reason = wasCancelled ? CANCELED_REASON : '未执行'
    report(index, item)
  }

  const summary = { read: 0, write: 0, blocked: 0, passed: 0, failed: 0, skipped: 0, not_run: 0, executed: 0 }
  for (const endpoint of endpoints) {
    const verdict = classify(endpoint.method, endpoint.path, settings)
    if (verdict.kind === 'read') summary.read += 1
    else if (verdict.kind === 'write') summary.write += 1
    else summary.blocked += 1
  }
  for (const item of results) {
    if (item.status === 'passed' || item.status === 'failed'
      || item.status === 'skipped' || item.status === 'not_run') {
      summary[item.status] += 1
    }
  }
  summary.executed = summary.passed + summary.failed

  const status = wasCancelled
    ? 'cancelled'
    : (summary.failed > 0 ? 'partial' : 'succeeded')
  const finishedAt = new Date().toISOString()

  const run = {
    schemaVersion: APITEST_RUN_SCHEMA_VERSION,
    id: runId,
    kind: 'apitest',
    projectId,
    startedAt,
    finishedAt,
    status,
    login,
    summary,
    results,
  }

  // 新运行生效后旧的放行理由作废：删除 policy.gateOverride，再写运行记录。
  await updateJson(projectFile(projectId, 'project.json'), null, current => {
    if (!isPlainObject(current)) throw projectNotFound()
    const stages = isPlainObject(current.stages) ? current.stages : {}
    const oldApitest = isPlainObject(stages.apitest) ? stages.apitest : {}
    const next = {
      ...current,
      stages: { ...stages, apitest: { ...oldApitest, lastRunId: runId } },
    }
    if (isPlainObject(current.policy)) {
      const policy = { ...current.policy }
      delete policy.gateOverride
      next.policy = policy
    }
    return next
  }, { log: logger })
  await writeJson(projectFile(projectId, 'apitest', 'runs', `${runId}.json`), run, { log: logger })

  if (typeof ctl.setResultRef === 'function') ctl.setResultRef(`apitest/runs/${runId}.json`)
  progress(endpoints.length, wasCancelled ? '任务已取消' : '执行完成')
  say(`接口执行结束：通过 ${summary.passed}，失败 ${summary.failed}，跳过 ${summary.skipped}，未执行 ${summary.not_run}。`)
  return { status }
}

/**
 * 预览接口执行：只读、写、拦截的数量与清单；不创建任务、不发请求。
 * 返回 { read, write: [{ method, path, dangerous }], blocked: [{ method, path, reason }], total }。
 */
export async function previewRun(projectId, options = {}) {
  const logger = options.log ?? defaultLog
  const settings = options.settings ?? await readSettings({ log: logger })
  const inputs = await readRunInputs(projectId, logger)
  const endpoints = selectEndpoints(inputs.catalog, options.endpointIds)
  const preview = { read: 0, write: [], blocked: [], total: endpoints.length }
  for (const endpoint of endpoints) {
    const method = textOf(endpoint.method).trim().toUpperCase()
    const path = textOf(endpoint.path)
    const verdict = classify(method, path, settings)
    if (verdict.kind === 'read') {
      preview.read += 1
    } else if (verdict.kind === 'write') {
      preview.write.push({ method, path, dangerous: verdict.dangerous === true })
    } else {
      preview.blocked.push({ method, path, reason: textOf(verdict.reason) })
    }
  }
  return preview
}

/** 路由登记的 apitest.runPreview / apitest.run。deps 可注入 confirm、queueOf、log、fetchImpl。 */
export function apitestRunHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  const fetchImpl = typeof deps.fetchImpl === 'function' ? deps.fetchImpl : fetch
  const confirm = deps.confirm
  const queueOf = typeof deps.queueOf === 'function'
    ? deps.queueOf
    : deps.queue
      ? async () => deps.queue
      : async () => (await import('../tasks/queue.mjs')).taskQueue

  function requireConfirm() {
    if (!confirm || typeof confirm.issue !== 'function' || typeof confirm.consume !== 'function') {
      throw new AppError('INTERNAL', '确认令牌模块未初始化。', '请重启插件后重试。')
    }
  }

  function confirmPayload(projectId, endpointIds) {
    return {
      projectId,
      endpointIds: (endpointIds ?? []).slice().sort(),
      includeWrite: true,
    }
  }

  return {
    'apitest.runPreview': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        endpointIds: { type: 'array', item: { type: 'string', min: 1, max: 200 }, max: 5000, optional: true },
      },
      async handler({ projectId, endpointIds }) {
        const project = await getProject(projectId)
        if (!project) throw projectNotFound()
        const settings = await readSettings({ log })
        const preview = await previewRun(projectId, {
          endpointIds,
          settings,
          project,
          log,
        })
        if (preview.write.length === 0 || settings?.safety?.allowWriteRequests === 'never') return preview
        requireConfirm()
        const confirmToken = confirm.issue({
          action: 'apitest.run',
          projectId,
          payload: confirmPayload(projectId, endpointIds),
        })
        return { ...preview, confirmToken }
      },
    },
    'apitest.run': {
      kind: 'task',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        endpointIds: { type: 'array', item: { type: 'string', min: 1, max: 200 }, max: 5000, optional: true },
        includeWrite: { type: 'bool' },
        confirmToken: { type: 'string', min: 0, max: 200, optional: true },
      },
      async handler({ projectId, endpointIds, includeWrite, confirmToken }) {
        const project = await getProject(projectId)
        if (!project) throw projectNotFound()
        if (!baseUrlOf(project)) {
          throw badInput('项目还没有填写前端或后端地址。', '请先在项目配置里填写访问地址。')
        }
        const inputs = await readRunInputs(projectId, log)
        const endpoints = selectEndpoints(inputs.catalog, endpointIds)
        const settings = await readSettings({ log })
        const writeCount = endpoints.filter(
          endpoint => classify(endpoint.method, endpoint.path, settings).kind === 'write',
        ).length
        if (includeWrite === true && writeCount > 0) {
          requireConfirm()
          confirm.consume(confirmToken, {
            action: 'apitest.run',
            projectId,
            payload: confirmPayload(projectId, endpointIds),
          })
        }
        const queue = await queueOf()
        return await queue.submit({
          projectId,
          kind: 'apitest.run',
          label: `接口测试 · ${endpoints.length} 个接口`,
          total: endpoints.length,
          run: async ctl => await runApitest({
            projectId,
            endpointIds,
            includeWrite,
            deps: { log, fetchImpl },
            ctl,
          }),
        })
      },
    },
  }
}
