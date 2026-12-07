// 登录探测（说明书 5.3.2 / 8.4.2 / T10）。
// 只有 project.testConnection 会拿保存的密码去试登录；创建、更新、切换项目都不会调用这里。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { updateJson } from '../store/json-file.mjs'
import { getProject, updateProject } from '../store/projects.mjs'
import { getSecret } from '../store/secrets.mjs'
import { detectLoginFromSource, inferLoginMode } from './source-scan.mjs'

/** 单次登录请求的超时时间（毫秒） */
export const DEFAULT_TIMEOUT_MS = 5000
/** 未手动填写登录地址时最多尝试的候选数 */
export const MAX_PROBE_CANDIDATES = 4
/** 未手动填写时优先尝试的常见登录地址 */
export const COMMON_LOGIN_PATHS = Object.freeze(['/api/auth/login', '/api/login', '/login'])

const MAX_LOGIN_PATH_LENGTH = 300
const CSRF_NAME = /^(_csrf|csrf_token|csrfmiddlewaretoken|__RequestVerificationToken)$/i
const HTML_DETAIL = '这个地址返回的是网页，不是登录接口'

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function nowIso() {
  return new Date().toISOString()
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizeTimeout(value) {
  return Number.isFinite(value) && value > 0
    ? Math.min(Math.round(value), 60000)
    : DEFAULT_TIMEOUT_MS
}

/**
 * 带超时的单次请求。Node 20 以上支持 AbortSignal.timeout，直接交给 fetch 取消请求；
 * 注入的 fetchImpl 可能忽略 signal，所以同时用 Promise.race 兜底，保证超时后一定返回。
 */
async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : null
  const requestInit = signal ? { ...init, signal } : { ...init }
  let timer = null
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`请求超过 ${timeoutMs} 毫秒没有响应。`)
      error.name = 'TimeoutError'
      reject(error)
    }, timeoutMs)
  })
  try {
    return await Promise.race([fetchImpl(url, requestInit), timeout])
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

function readSetCookies(response) {
  const headers = response?.headers
  if (!headers) return []
  if (typeof headers.getSetCookie === 'function') {
    const list = headers.getSetCookie()
    if (Array.isArray(list) && list.length > 0) return list
  }
  const single = headers.get('set-cookie')
  return single ? [single] : []
}

function cookieHeader(setCookies) {
  return setCookies
    .map(value => String(value).split(';')[0].trim())
    .filter(Boolean)
    .join('; ')
}

/** 合并多段 Cookie：同名条目以后出现的为准，返回 name=value; name2=value2 形式。 */
function mergeCookies(...values) {
  const entries = new Map()
  for (const value of values) {
    for (const part of String(value ?? '').split(';')) {
      const item = part.trim()
      const separator = item.indexOf('=')
      if (!item || separator <= 0) continue
      entries.set(item.slice(0, separator).trim(), item.slice(separator + 1))
    }
  }
  return [...entries.entries()].map(([name, value]) => `${name}=${value}`).join('; ')
}

function hasNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== ''
}

/** 响应体里的失败标志：success/ok 为 false、code 为 401/403、error 字段非空。 */
function hasFailureFlag(body) {
  if (!isPlainObject(body)) return false
  if (body.success === false || body.ok === false) return true
  if (body.code === 401 || body.code === 403) return true
  const error = body.error
  if (typeof error === 'string') return error.trim() !== ''
  if (error && typeof error === 'object') return Object.keys(error).length > 0
  return error !== undefined && error !== null && error !== false && error !== 0
}

/** 响应体里的令牌字段（只认说明书列出的字段，避免把普通数据误判成登录成功）。 */
function hasToken(body) {
  if (!isPlainObject(body)) return false
  for (const key of ['token', 'accessToken', 'access_token', 'jwt']) {
    if (hasNonEmptyString(body[key])) return true
  }
  if (!isPlainObject(body.data)) return false
  return hasNonEmptyString(body.data.token) || hasNonEmptyString(body.data.accessToken)
}

/** 取响应体里的令牌值；没有令牌时返回空串，供后续请求放 Authorization。 */
function tokenOf(body) {
  if (!isPlainObject(body)) return ''
  for (const key of ['token', 'accessToken', 'access_token', 'jwt']) {
    if (hasNonEmptyString(body[key])) return body[key].trim()
  }
  if (!isPlainObject(body.data)) return ''
  for (const key of ['token', 'accessToken', 'access_token', 'jwt']) {
    if (hasNonEmptyString(body.data[key])) return body.data[key].trim()
  }
  return ''
}

function networkDetail(url, error) {
  const reason = error?.name === 'TimeoutError' ? '请求超时' : describeError(error)
  return `无法访问登录地址 ${url}，请确认服务已启动、地址正确（${reason}）。`
}

/** JSON 登录：POST 用户名与密码，按 T10 的严格条件判定成功。 */
async function attemptJsonLogin(url, username, password, fetchImpl, timeoutMs) {
  let response
  try {
    response = await fetchWithTimeout(fetchImpl, url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username, password }),
    }, timeoutMs)
  } catch (error) {
    return { ok: false, detail: networkDetail(url, error) }
  }

  const status = response.status
  const contentType = String(response.headers.get('content-type') ?? '').toLowerCase()
  if (status >= 200 && status < 300 && contentType.includes('text/html')) {
    return { ok: false, detail: HTML_DETAIL }
  }
  if (status < 200 || status >= 300) {
    return { ok: false, detail: `登录失败（HTTP ${status}），请检查用户名、密码和登录地址是否正确。` }
  }
  if (!contentType.includes('json')) {
    return { ok: false, detail: `登录接口返回的不是 JSON（HTTP ${status}），请确认登录方式是否选对。` }
  }

  let body
  try {
    body = await response.json()
  } catch (error) {
    return { ok: false, detail: '登录接口返回的 JSON 无法解析，请把响应内容提供给开发者。' }
  }
  if (hasFailureFlag(body)) {
    return { ok: false, detail: '登录接口返回了失败结果，请检查用户名和密码是否正确。' }
  }
  if (hasToken(body) || readSetCookies(response).length > 0) {
    return {
      ok: true,
      detail: `JSON 登录成功（HTTP ${status}）`,
      cookie: cookieHeader(readSetCookies(response)),
      token: tokenOf(body),
    }
  }
  return { ok: false, detail: '这个地址返回了 JSON，但没有登录凭据（令牌或 Cookie），不是可用的登录接口。' }
}

/** 从登录页里取隐藏的 CSRF 字段；部分框架省略 type="hidden"，因此只按 name 匹配。 */
function extractHiddenFields(html) {
  const fields = []
  if (!html) return fields
  const tags = html.match(/<input\b[^>]*>/gi) ?? []
  for (const tag of tags) {
    const nameMatch = /\bname\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)
    if (!nameMatch) continue
    const name = nameMatch[1] ?? nameMatch[2] ?? ''
    if (!CSRF_NAME.test(name)) continue
    const valueMatch = /\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)
    fields.push([name, valueMatch ? (valueMatch[1] ?? valueMatch[2] ?? '') : ''])
  }
  return fields
}

/**
 * 表单登录前的准备：GET 登录页，取 CSRF 隐藏字段与 Set-Cookie。
 * 登录页读不到时记 warn 并继续，直接提交不带 CSRF 的表单（有些服务不校验）。
 */
async function loadFormContext(url, fetchImpl, timeoutMs, logger) {
  let response
  try {
    response = await fetchWithTimeout(fetchImpl, url, {
      method: 'GET',
      headers: { Accept: 'text/html,application/xhtml+xml' },
    }, timeoutMs)
  } catch (error) {
    await logger.warn('login', '读取登录页失败，改为直接提交表单。', {
      url,
      error: describeError(error),
    })
    return { fields: [], cookie: '' }
  }

  const setCookies = readSetCookies(response)
  let html = ''
  try {
    html = await response.text()
  } catch (error) {
    await logger.warn('login', '读取登录页内容失败，将不携带 CSRF 字段。', {
      url,
      error: describeError(error),
    })
  }
  return { fields: extractHiddenFields(html), cookie: cookieHeader(setCookies) }
}

/** 表单登录：GET 取 CSRF 与 Cookie 后 POST；成功必须是跳转、不回到登录页、且返回 Cookie。 */
async function attemptFormLogin(url, username, password, fetchImpl, timeoutMs, logger) {
  const context = await loadFormContext(url, fetchImpl, timeoutMs, logger)
  const form = new URLSearchParams()
  form.set('username', username)
  form.set('password', password)
  for (const [name, value] of context.fields) form.set(name, value)

  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'text/html,application/xhtml+xml',
  }
  if (context.cookie) headers.Cookie = context.cookie

  let response
  try {
    response = await fetchWithTimeout(fetchImpl, url, {
      method: 'POST',
      headers,
      body: form.toString(),
      redirect: 'manual',
    }, timeoutMs)
  } catch (error) {
    return { ok: false, detail: networkDetail(url, error) }
  }

  const status = response.status
  const contentType = String(response.headers.get('content-type') ?? '').toLowerCase()
  if (status >= 200 && status < 300 && contentType.includes('text/html')) {
    return { ok: false, detail: HTML_DETAIL }
  }
  if (status >= 300 && status < 400) {
    const location = String(response.headers.get('location') ?? '')
    if (/login|signin|error/i.test(location)) {
      return { ok: false, detail: '表单登录跳转回了登录页或错误页，用户名或密码可能不正确。' }
    }
    if (readSetCookies(response).length === 0) {
      return { ok: false, detail: '表单登录发生了跳转，但没有返回登录 Cookie，无法确认登录成功。' }
    }
    return {
      ok: true,
      detail: `表单登录成功（HTTP ${status}）`,
      cookie: mergeCookies(context.cookie, cookieHeader(readSetCookies(response))),
      token: '',
    }
  }
  if (status >= 200 && status < 300) {
    return { ok: false, detail: `表单登录没有按预期跳转（HTTP ${status}），请确认登录地址和登录方式。` }
  }
  return { ok: false, detail: `登录失败（HTTP ${status}），请检查用户名、密码和登录地址是否正确。` }
}

/**
 * 组装候选登录地址：手动填写的只试这一个；否则是源码识别 + 接口扫描识别 + 常见路径，去重后最多 4 个。
 * 每个候选只 POST 一次；手动填写时沿用用户选择的登录方式。
 */
async function buildCandidates(project, options, logger) {
  const login = project.target?.login ?? {}
  const manualPath = textOf(login.path).trim()
  if (login.source === 'manual' && manualPath) {
    return [{ path: manualPath, mode: login.mode === 'form' ? 'form' : 'json' }]
  }

  const found = []
  const sourceDir = textOf(options.sourceDir).trim() || textOf(project.source?.path).trim()
  if (sourceDir) {
    const detected = await detectLoginFromSource(sourceDir, { log: logger })
    if (detected) found.push({ path: detected.path, mode: detected.mode })
  }
  const scanPath = textOf(options.detectedScanPath).trim()
  if (scanPath) found.push({ path: scanPath, mode: inferLoginMode(scanPath) })
  for (const path of COMMON_LOGIN_PATHS) found.push({ path, mode: inferLoginMode(path) })

  const seen = new Set()
  const candidates = []
  for (const candidate of found) {
    const path = textOf(candidate.path).trim()
    if (!path || path.length > MAX_LOGIN_PATH_LENGTH || seen.has(path)) continue
    seen.add(path)
    candidates.push({ path, mode: candidate.mode === 'form' ? 'form' : 'json' })
    if (candidates.length >= MAX_PROBE_CANDIDATES) break
  }
  return candidates
}

function resolveCandidateUrl(path, project) {
  const value = textOf(path).trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) return value
  const base = textOf(project.target?.backendUrl).trim() || textOf(project.target?.frontendUrl).trim()
  if (!base) return ''
  try {
    return new URL(value, base).toString()
  } catch (error) {
    return ''
  }
}

/** 执行一个候选登录地址；地址无法解析时不请求，返回 unresolved 供调用方计数。 */
async function attemptCandidate(candidate, project, credentials, fetchImpl, timeoutMs, logger) {
  const url = resolveCandidateUrl(candidate.path, project)
  if (!url) {
    await logger.warn('login', '登录地址无法解析，已跳过该候选。', { path: candidate.path })
    return { ok: false, unresolved: true, detail: '登录地址无法解析，请检查前端地址或后端地址。' }
  }
  const outcome = candidate.mode === 'form'
    ? await attemptFormLogin(url, credentials.username, credentials.password, fetchImpl, timeoutMs, logger)
    : await attemptJsonLogin(url, credentials.username, credentials.password, fetchImpl, timeoutMs)
  return { ...outcome, unresolved: false }
}

/**
 * 建立一次可复用的登录会话：按候选顺序尝试，成功返回 Cookie 与令牌，不发写盘请求。
 * 返回 { ok, cookie, token, path, mode, detail, attempts }；失败时 cookie/token 为空串。
 * 供接口执行复用；probeLogin 只在它之上补充 lastCheck 写回。
 */
export async function loginForSession(project, options = {}) {
  if (!isPlainObject(project) || !textOf(project.id)) {
    throw new AppError('BAD_INPUT', '缺少项目信息。', '请从项目列表重新打开项目。')
  }
  const logger = options.log ?? defaultLog
  const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : fetch
  const timeoutMs = normalizeTimeout(options.timeoutMs)
  const login = project.target?.login ?? {}
  const failure = (detail, attempts) => ({
    ok: false,
    cookie: '',
    token: '',
    path: textOf(login.path),
    mode: login.mode === 'form' ? 'form' : 'json',
    detail,
    attempts,
  })

  const username = textOf(login.username).trim()
  if (!username) return failure('没有填写登录用户名，无法测试登录。', 0)
  const password = await getSecret(`project:${project.id}:password`)
  if (!password) return failure('没有读到保存的密码，请重新填写密码后再测试登录。', 0)

  const candidates = await buildCandidates(project, options, logger)
  if (candidates.length === 0) return failure('没有可用的登录地址，请手动填写登录接口路径。', 0)

  let attempts = 0
  let lastDetail = '没有尝试任何登录地址。'
  for (const candidate of candidates) {
    const outcome = await attemptCandidate(candidate, project, { username, password }, fetchImpl, timeoutMs, logger)
    if (outcome.unresolved) {
      lastDetail = outcome.detail
      continue
    }
    attempts += 1
    if (outcome.ok) {
      return {
        ok: true,
        cookie: textOf(outcome.cookie),
        token: textOf(outcome.token),
        path: candidate.path,
        mode: candidate.mode,
        detail: outcome.detail,
        attempts,
      }
    }
    lastDetail = outcome.detail
  }
  return failure(lastDetail, attempts)
}

/**
 * 写回探测结果。成功时 path/mode 走 updateProject（它负责校验与 updatedAt），
 * source 与 lastCheck 不在 updateProject 的登录字段白名单里，因此再用 updateJson 补齐。
 * 写入失败只记 err，不吞掉已经拿到的探测结果；调用方会在 detail 里提示保存失败。
 */
async function writeLastCheck(projectId, patch, lastCheck, logger) {
  try {
    if (patch) {
      await updateProject(projectId, { target: { login: { path: patch.path, mode: patch.mode } } })
    }
    await updateJson(projectFile(projectId, 'project.json'), null, current => {
      if (!isPlainObject(current)) {
        throw new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
      }
      const target = isPlainObject(current.target) ? current.target : {}
      const login = isPlainObject(target.login) ? target.login : {}
      return {
        ...current,
        target: {
          ...target,
          login: {
            ...login,
            ...(patch ? { source: 'probe' } : {}),
            lastCheck,
          },
        },
      }
    }, { log: logger })
    return true
  } catch (error) {
    await logger.err('login', '保存登录探测结果失败。', {
      projectId,
      error: describeError(error),
    })
    return false
  }
}

/**
 * 探测登录接口。返回 { ok, path, mode, source, detail, attempts, lastCheck }。
 * 成功时把 path、mode、source: "probe"、lastCheck 写回项目；失败时只写 lastCheck。
 * 日志与写盘内容都不包含明文密码。
 */
export async function probeLogin(project, options = {}) {
  if (!isPlainObject(project) || !textOf(project.id)) {
    throw new AppError('BAD_INPUT', '缺少项目信息。', '请从项目列表重新打开项目。')
  }
  const logger = options.log ?? defaultLog
  const login = project.target?.login ?? {}
  const baseSource = textOf(login.source) || 'manual'
  const session = await loginForSession(project, options)

  const lastCheck = { at: nowIso(), ok: session.ok, detail: session.detail }
  const saved = await writeLastCheck(
    project.id,
    session.ok ? { path: session.path, mode: session.mode } : null,
    lastCheck,
    logger,
  )
  const savedDetail = saved ? session.detail : `${session.detail}（探测结果未能保存，请重试。）`

  if (session.ok) {
    return {
      ok: true,
      path: session.path,
      mode: session.mode,
      source: 'probe',
      detail: savedDetail,
      attempts: session.attempts,
      lastCheck,
    }
  }
  return {
    ok: false,
    path: textOf(login.path),
    mode: login.mode === 'form' ? 'form' : 'json',
    source: baseSource,
    detail: savedDetail,
    attempts: session.attempts,
    lastCheck,
  }
}

/** GET 一个地址，返回连接结果；网络错误不抛，转成 ok=false。 */
async function checkTarget(fetchImpl, url, timeoutMs, label) {
  const started = Date.now()
  const value = textOf(url).trim()
  // 只有前端结果带 detail（说明书 6.4 的返回结构）；后端只给 ok/status/ms。
  const failure = detail => {
    const base = { ok: false, status: 0, ms: Date.now() - started }
    return label === '前端' ? { ...base, detail } : base
  }
  if (!value) return failure(`没有填写${label}地址。`)

  try {
    const response = await fetchWithTimeout(fetchImpl, value, {
      method: 'GET',
      headers: { Accept: 'text/html,application/xhtml+xml,*/*' },
    }, timeoutMs)
    const ok = response.status >= 200 && response.status < 400
    if (label === '前端' && !ok) {
      return {
        ok,
        status: response.status,
        ms: Date.now() - started,
        detail: `前端地址返回 HTTP ${response.status}，请确认地址是否指向正确的服务。`,
      }
    }
    return { ok, status: response.status, ms: Date.now() - started }
  } catch (error) {
    const reason = error?.name === 'TimeoutError' ? '请求超时' : describeError(error)
    return failure(`${label}地址无法访问，请确认服务已启动、地址正确（${reason}）。`)
  }
}

/**
 * 测试连接：前端、后端各 GET 一次；配置了用户名且有密码时才探测登录。
 * 返回 { frontend, backend, login }；网络错误都转换为 ok=false，不向外抛。
 */
export async function testConnection(projectId, options = {}) {
  const project = await getProject(projectId)
  if (!project) throw new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')

  const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : fetch
  const timeoutMs = normalizeTimeout(options.timeoutMs)
  const login = project.target.login

  const frontend = await checkTarget(fetchImpl, project.target.frontendUrl, timeoutMs, '前端')
  const backend = textOf(project.target.backendUrl).trim()
    ? await checkTarget(fetchImpl, project.target.backendUrl, timeoutMs, '后端')
    : null

  let loginResult = null
  if (textOf(login.username).trim() && login.hasPassword) {
    const password = await getSecret(`project:${projectId}:password`)
    if (!password) {
      loginResult = {
        ok: false,
        path: login.path,
        mode: login.mode,
        detail: '没有读到已保存的密码，请重新填写密码后再测试连接。',
        attempts: 0,
      }
    } else {
      const probed = await probeLogin(project, { ...options, fetchImpl, timeoutMs })
      loginResult = {
        ok: probed.ok,
        path: probed.path,
        mode: probed.mode,
        detail: probed.detail,
        attempts: probed.attempts,
      }
    }
  }

  return { frontend, backend, login: loginResult }
}

/** router 注册用的 project.testConnection action。deps.fetchImpl 可注入测试用 fetch。 */
export function loginHandlers(deps = {}) {
  const fetchImpl = typeof deps.fetchImpl === 'function' ? deps.fetchImpl : fetch
  return {
    'project.testConnection': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        return await testConnection(projectId, { fetchImpl })
      },
    },
  }
}
