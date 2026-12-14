// 代码平台集成（说明书 5.3.1 / 5.4 / 6.4 / T24）。
// 配置只存 settings.repo，令牌只存 secrets 的 repo:token；不读写工作区里的任何配置文件。
// GitHub / Gitee / GitLab 的请求拼装在 platforms.mjs，缺陷单生成与推送在 defect.mjs。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { maskSecret, sanitizePayload } from '../sanitize.mjs'
import { deleteSecret, getSecret, hasSecret, setSecret } from '../store/secrets.mjs'
import { mergeSettings, readSettings } from '../store/settings.mjs'
import {
  PLATFORMS,
  PLATFORM_LABELS,
  buildCreateIssueRequest,
  buildRepoInfoRequest,
  extractIssueNumber,
  extractIssueUrl,
  maskGiteeToken,
  parseGiteeProjectUrl,
  parseRepoUrl,
  repoDisplay,
  responseSummary,
  sendJson,
} from './platforms.mjs'

export { maskGiteeToken, parseGiteeProjectUrl, parseRepoUrl }

// Gitee 企业版缺陷接口（T07 草稿保留，T24 继续沿用）。
const DEFAULT_API_BASE = 'https://api.gitee.com/enterprises'

/** 仓库令牌在 secrets 里的名称 */
export const REPO_SECRET_KEY = 'repo:token'
/** 默认分支长度上限 */
export const DEFAULT_BRANCH_MAX = 100

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function badInput(message, hint = '请检查后重试。') {
  return new AppError('BAD_INPUT', message, hint)
}

function normalizeConfig(config) {
  const source = config && typeof config === 'object' ? config : {}
  return {
    baseUrl: typeof source.baseUrl === 'string' && source.baseUrl.trim() ? source.baseUrl.trim() : DEFAULT_API_BASE,
    token: typeof source.token === 'string' ? source.token.trim() : '',
    projectUrl: typeof source.projectUrl === 'string' ? source.projectUrl.trim() : '',
    enterpriseId: Number.isInteger(source.enterpriseId) && source.enterpriseId > 0 ? source.enterpriseId : 0,
  }
}

async function giteeRequest(apiBase, urlPath, { method = 'GET', token, query, body, fetchImpl = fetch } = {}) {
  const base = (apiBase || DEFAULT_API_BASE).replace(/\/+$/, '')
  const url = new URL(base + urlPath)
  if (query && typeof query === 'object') {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
  }
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'mcp-gitee-ent 0.3.0 Go/windows/amd64/go1.23.0',
  }
  // 企业版既支持 Bearer 令牌，也支持 Cookie 形式的 MCP 令牌。
  if (token.includes('=') && token.includes(';')) {
    headers.Cookie = token
  } else {
    headers.Authorization = `Bearer ${token}`
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json; charset=utf-8'
  }
  const response = await fetchImpl(url.toString(), {
    method,
    headers,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch (error) {
      // 非 JSON 响应（常见于网关错误页）保留原文，交给下面的错误信息展示。
      data = { message: text.slice(0, 300), parseError: describeError(error) }
    }
  }
  if (!response.ok) {
    const detail = data?.message || data?.error || text.slice(0, 300) || `HTTP ${response.status}`
    const isAppTypeError = String(detail).includes('应用类型不符合此次授权')
    const message = isAppTypeError
      ? '当前填写的是普通开源仓库私人令牌，Gitee 企业版接口要求使用企业版 MCP 专属令牌。请前往 https://gitee.com/profile/mcp_gitee_ent_access_tokens 生成令牌后填入。'
      : `Gitee 接口返回错误（HTTP ${response.status}）：${detail}`
    const error = new Error(message)
    error.status = response.status
    error.responseBody = data ?? text
    throw error
  }
  return data
}

async function resolveEnterprise(apiBase, token, enterprisePath, cachedEnterpriseId, fetchImpl) {
  const listData = await giteeRequest(apiBase, '/list', {
    method: 'GET',
    token,
    query: { per_page: 100 },
    fetchImpl,
  })
  const list = Array.isArray(listData?.data) ? listData.data : (Array.isArray(listData) ? listData : [])
  const lower = String(enterprisePath || '').toLowerCase()
  const matched = list.find(item => String(item?.path || '').toLowerCase() === lower)
    || (cachedEnterpriseId > 0 ? list.find(item => Number(item?.id) === cachedEnterpriseId) : null)
    || (list.length === 1 ? list[0] : null)
  if (!matched && !cachedEnterpriseId) {
    const available = list.map(item => `${item.name}(${item.path})`).join('、') || '无'
    throw new Error(
      `未在当前令牌账号下找到企业「${enterprisePath}」（当前账号可见企业：${available}）。请确认令牌具备 enterprises 权限。`,
    )
  }
  return {
    id: Number(matched?.id || cachedEnterpriseId),
    name: matched?.name || enterprisePath,
    path: matched?.path || enterprisePath,
  }
}

function describeResponseBody(body) {
  if (body === undefined || body === null) return ''
  if (typeof body === 'string') return body.slice(0, 300)
  try {
    return JSON.stringify(body).slice(0, 300)
  } catch (error) {
    return `无法序列化的接口返回：${describeError(error)}`
  }
}

/**
 * 在 Gitee 企业版创建缺陷（Issue）。
 * config: { baseUrl, token, projectUrl?, enterpriseId? }
 * 返回 { ok, status, ... }，失败时带用户可见的 error，不抛错。
 */
export async function createGiteeEnterpriseIssue({ config, title, body } = {}, fetchImpl = fetch) {
  const cfg = normalizeConfig(config)
  const cleanTitle = String(title || '').trim()
  if (!cleanTitle) return { ok: false, status: 0, error: '缺陷标题不能为空。' }

  const parsed = parseGiteeProjectUrl(cfg.projectUrl)
  if (!parsed.valid) return { ok: false, status: 0, error: parsed.error }
  if (!cfg.token) {
    return {
      ok: false,
      status: 0,
      error: '尚未配置 Gitee 企业版令牌（Access Token）。请先在「设置 → 代码平台」中填写企业版 MCP 专属令牌。',
    }
  }

  try {
    const enterprise = await resolveEnterprise(cfg.baseUrl, cfg.token, parsed.enterprisePath, cfg.enterpriseId, fetchImpl)
    const payload = {
      program_id: parsed.programId,
      project_id: parsed.programId,
      title: cleanTitle,
      description: String(body || ''),
      issue_type: 'bug',
    }
    const data = await giteeRequest(cfg.baseUrl, `/${enterprise.id}/issues`, {
      method: 'POST',
      token: cfg.token,
      body: payload,
      fetchImpl,
    })
    const issue = (data && typeof data.data === 'object' && data.data) ? data.data : (data || {})
    const issueNumber = issue.number !== undefined
      ? issue.number
      : (issue.ident !== undefined ? issue.ident : (issue.id !== undefined ? issue.id : ''))
    const issueId = issue.id !== undefined ? issue.id : issueNumber
    const webUrl = String(issue.html_url || issue.web_url || issue.url || '')
    return {
      ok: true,
      status: 201,
      enterpriseId: enterprise.id,
      enterpriseName: enterprise.name,
      programId: parsed.programId,
      issueId,
      defectNumber: issueNumber === '' ? '' : String(issueNumber),
      defectUrl: webUrl,
      targetUrl: parsed.cleanWebUrl,
    }
  } catch (error) {
    const status = Number(error?.status) || 0
    const detail = describeResponseBody(error?.responseBody)
    const baseMessage = error?.message ? error.message : String(error)
    return {
      ok: false,
      status,
      error: baseMessage + (detail && !baseMessage.includes(detail) ? `（接口返回：${detail}）` : ''),
      targetUrl: parsed.cleanWebUrl,
    }
  }
}

/** 将用例清单同步到 Gitee 企业版测试管理页面（不涉及 Git 分支）。 */
export async function syncGiteeEnterpriseTestCases({ projectUrl, cases = [] } = {}, options = {}) {
  const parsed = parseGiteeProjectUrl(projectUrl)
  if (!parsed.valid) throw badInput(parsed.error, '请填写 Gitee 企业版测试用例页的完整网址。')
  const token = textOf(options.token).trim() || textOf(await getSecret(REPO_SECRET_KEY)).trim()
  if (!token) {
    throw badInput(
      '尚未配置 Gitee 企业版访问令牌。',
      '请先在「设置 → 代码平台」中填写企业版 MCP 专属令牌（https://gitee.com/profile/mcp_gitee_ent_access_tokens）。',
    )
  }
  const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : fetch
  const apiBase = DEFAULT_API_BASE
  const enterprise = await resolveEnterprise(apiBase, token, parsed.enterprisePath, 0, fetchImpl)
  let moduleId = 0
  try {
    const modList = await giteeRequest(apiBase, `/${enterprise.id}/case_modules`, {
      method: 'GET', token, query: { program_id: parsed.programId, per_page: 100 }, fetchImpl,
    })
    const mods = Array.isArray(modList?.data) ? modList.data : (Array.isArray(modList) ? modList : [])
    const picked = mods.find(m => m && m.name === '智测工坊') || mods[0]
    if (picked && picked.id) moduleId = Number(picked.id)
  } catch (err) {
    await defaultLog.warn('repo', `读取测试模块列表失败：${describeError(err)}`)
  }
  if (!moduleId) {
    const createdMod = await giteeRequest(apiBase, `/${enterprise.id}/case_modules`, {
      method: 'POST', token, body: { program_id: parsed.programId, name: '智测工坊' }, fetchImpl,
    })
    moduleId = Number(createdMod?.id || createdMod?.data?.id || 0)
  }
  const existingByTitle = new Map()
  try {
    for (let page = 1; page <= 5; page += 1) {
      const listRes = await giteeRequest(apiBase, `/${enterprise.id}/test_cases`, {
        method: 'GET', token, query: { program_id: parsed.programId, page, per_page: 100 }, fetchImpl,
      })
      const rows = Array.isArray(listRes?.data) ? listRes.data : (Array.isArray(listRes) ? listRes : [])
      for (const row of rows) {
        const key = textOf(row?.title).trim()
        if (key && row?.id && !existingByTitle.has(key)) existingByTitle.set(key, Number(row.id))
      }
      if (rows.length < 100) break
    }
  } catch (err) {
    await defaultLog.warn('repo', `读取已有测试用例列表失败：${describeError(err)}`)
  }
  const priorityMap = { P0: 1, P1: 2, P2: 3, P3: 4 }
  let count = 0
  let failed = 0
  const errors = []
  const endpoint = `/${enterprise.id}/test_cases`
  for (const item of Array.isArray(cases) ? cases : []) {
    const stepArr = Array.isArray(item.steps) ? item.steps.map(s => textOf(s).trim()).filter(Boolean) : (textOf(item.steps).trim() ? [textOf(item.steps).trim()] : [])
    const expArr = Array.isArray(item.expected) ? item.expected.map(s => textOf(s).trim()).filter(Boolean) : (textOf(item.expected).trim() ? [textOf(item.expected).trim()] : [])
    const caseSteps = stepArr.length > 0
      ? stepArr.map((desc, idx) => ({
        sort: idx + 1,
        description: desc,
        expected_result: expArr[idx] || (idx === stepArr.length - 1 && expArr.length > 0 ? expArr.slice(idx).join('；') || expArr[expArr.length - 1] : ''),
      }))
      : (expArr.length > 0 ? [{ sort: 1, description: textOf(item.title) || '执行用例', expected_result: expArr.join('；') }] : [])
    const rawPri = textOf(item.priority).toUpperCase()
    const title = (textOf(item.title) || textOf(item.id) || '未命名用例').trim()
    const payload = {
      program_id: parsed.programId,
      module_id: moduleId,
      title,
      precondition: textOf(item.precondition),
      case_steps: caseSteps,
      priority: priorityMap[rawPri] || 2,
    }
    const existingId = existingByTitle.get(title)
    try {
      if (existingId) {
        await giteeRequest(apiBase, `${endpoint}/${existingId}`, { method: 'PUT', token, body: payload, fetchImpl })
      } else {
        const created = await giteeRequest(apiBase, endpoint, { method: 'POST', token, body: payload, fetchImpl })
        const newId = Number(created?.id || created?.data?.id || 0)
        if (newId) existingByTitle.set(title, newId)
      }
      count += 1
    } catch (err) {
      failed += 1
      if (errors.length < 5) errors.push(`${item.id || ''}: ${describeError(err)}`)
    }
  }
  if (count === 0 && failed > 0) {
    throw badInput(`同步用例到 Gitee 测试库失败：${errors[0] || '接口调用失败'}`, '请确认企业版令牌权限及目标测试页网址正确。')
  }
  return { ok: true, count, failed, targetUrl: parsed.cleanWebUrl, errors }
}

/** 读取并补齐 settings.repo 里给业务用的字段。 */
function normalizeStoredRepo(raw) {
  const repo = isPlainObject(raw) ? raw : {}
  const platform = PLATFORMS.includes(repo.platform) ? repo.platform : ''
  const url = textOf(repo.url).trim()
  const branch = textOf(repo.defaultBranch).trim()
  const testCasesUrl = textOf(repo.testCasesUrl).trim()
  return {
    platform,
    url,
    defaultBranch: branch || 'main',
    testCasesUrl,
    hasToken: repo.hasToken === true,
  }
}

function normalizeBranch(value) {
  if (value === undefined || value === null || value === '') return 'main'
  if (typeof value !== 'string') {
    throw badInput('默认分支必须是字符串。', '请填写仓库的默认分支名，例如 main。')
  }
  const branch = value.trim()
  if (!branch) return 'main'
  if ([...branch].length > DEFAULT_BRANCH_MAX) {
    throw badInput(`默认分支最多允许 ${DEFAULT_BRANCH_MAX} 个字符。`, '请缩短分支名后重试。')
  }
  return branch
}

/** 给用户看的仓库配置；只有打码后的令牌，绝不含明文。 */
export async function publicRepoConfig(options = {}) {
  const log = options.log ?? defaultLog
  const settings = await readSettings({ log })
  const repo = normalizeStoredRepo(settings.repo)
  const hasToken = await hasSecret(REPO_SECRET_KEY)
  const token = hasToken ? await getSecret(REPO_SECRET_KEY) : null
  return {
    platform: repo.platform,
    url: repo.url,
    defaultBranch: repo.defaultBranch,
    testCasesUrl: repo.testCasesUrl,
    hasToken,
    tokenMasked: token ? maskSecret(token) : '',
  }
}

/**
 * 保存代码仓库配置。
 * token 未传时保留已有令牌；传空字符串时明确清除；非空字符串时加密保存。
 */
export async function saveRepoConfig(input = {}, options = {}) {
  const log = options.log ?? defaultLog
  const platform = textOf(input?.platform).trim()
  if (!PLATFORMS.includes(platform)) {
    throw badInput(
      `代码平台只能是：${PLATFORMS.map(item => PLATFORM_LABELS[item]).join('、')}。`,
      '请在设置页选择代码平台后重试。',
    )
  }
  const parsed = parseRepoUrl(input?.url, platform)
  const defaultBranch = normalizeBranch(input?.defaultBranch)

  const tokenInput = input?.token
  if (tokenInput !== undefined && tokenInput !== null && typeof tokenInput !== 'string') {
    throw badInput('访问令牌必须是字符串。', '请重新填写访问令牌。')
  }
  if (typeof tokenInput === 'string') {
    const token = tokenInput.trim()
    if (!token) await deleteSecret(REPO_SECRET_KEY)
    else await setSecret(REPO_SECRET_KEY, token)
  }

  const hasToken = await hasSecret(REPO_SECRET_KEY)
  const testCasesUrl = textOf(input?.testCasesUrl).trim()
  await mergeSettings({
    repo: {
      platform,
      url: parsed.webBase,
      defaultBranch,
      testCasesUrl,
      hasToken,
    },
  }, { log })
  return await publicRepoConfig({ log })
}

/** 读取仓库令牌；没有保存时返回 null。 */
export async function getRepoToken() {
  return await getSecret(REPO_SECRET_KEY)
}

/** 读取仓库配置并解析地址；未配置时抛 BAD_INPUT。 */
export async function loadRepoConfig(options = {}) {
  const log = options.log ?? defaultLog
  const injected = isPlainObject(options.settings) && isPlainObject(options.settings.repo)
    ? options.settings
    : null
  const settings = injected ?? await readSettings({ log })
  const stored = normalizeStoredRepo(settings.repo)
  if (!stored.platform || !stored.url) {
    throw badInput(
      '还没有配置代码仓库。',
      '请先在「设置 → 代码仓库与缺陷平台」中填写平台与仓库地址。',
    )
  }
  return {
    repo: parseRepoUrl(stored.url, stored.platform),
    defaultBranch: stored.defaultBranch,
    settings,
  }
}

function redactTokenText(value, token) {
  let text = String(value ?? '')
  if (token) text = text.split(token).join('[REDACTED]')
  const sanitized = sanitizePayload(text)
  return typeof sanitized === 'string' ? sanitized : text
}

/** 读取标准仓库信息（GitHub / Gitee / GitLab），返回统一结构。 */
export async function loadStandardRepoOverview({ repo, token, fetchImpl = fetch } = {}) {
  const result = await sendJson(fetchImpl, buildRepoInfoRequest(repo, token))
  return {
    ok: result.ok,
    status: result.status,
    data: result.data,
    error: result.ok ? '' : responseSummary(result),
    networkError: result.networkError || '',
  }
}

/** 在标准仓库创建一个 Issue；调用方负责先脱敏标题与正文。 */
export async function createStandardRepoIssue({ repo, token, title, body, fetchImpl = fetch } = {}) {
  const result = await sendJson(fetchImpl, buildCreateIssueRequest(repo, token, title, body))
  return {
    ok: result.ok,
    status: result.status,
    url: result.ok ? extractIssueUrl(result.data) : '',
    number: result.ok ? extractIssueNumber(result.data) : '',
    error: result.ok ? '' : responseSummary(result),
    networkError: result.networkError || '',
    data: result.data,
  }
}

/** 读取 Gitee 企业版企业列表，用于确认令牌与目标企业可访问。 */
export async function loadGiteeEnterpriseOverview({ repo, token, fetchImpl = fetch } = {}) {
  try {
    const data = await giteeRequest(repo.apiBase, '/list', {
      method: 'GET',
      token,
      query: { per_page: 100 },
      fetchImpl,
    })
    const list = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : [])
    return { ok: true, status: 200, list, error: '' }
  } catch (error) {
    return {
      ok: false,
      status: Number(error?.status) || 0,
      list: [],
      error: describeError(error),
    }
  }
}

async function testEnterpriseConnection(repo, token, fetchImpl, log) {
  const overview = await loadGiteeEnterpriseOverview({ repo, token, fetchImpl })
  if (!overview.ok) {
    await log.warn('repo', 'Gitee 企业版连接测试失败', {
      repo: repoDisplay(repo),
      status: overview.status,
    })
    return { ok: false, detail: redactTokenText(overview.error, token) }
  }
  const wanted = textOf(repo.owner).toLowerCase()
  const matched = overview.list.find(item => String(item?.path || '').toLowerCase() === wanted)
  if (!matched) {
    const available = overview.list.map(item => `${item?.name || ''}(${item?.path || ''})`).join('、') || '无'
    return {
      ok: false,
      detail: `未在当前令牌账号下找到企业「${repo.owner}」（当前账号可见企业：${available}）。请确认令牌具备 enterprises 权限。`,
    }
  }
  return { ok: true, detail: `连接成功 · 仓库 ${repoDisplay(repo)}` }
}

/**
 * 测试仓库连接（repo.test）。
 * 返回 { ok, detail }；detail 中不包含令牌明文。
 */
export async function testRepoConnection(options = {}) {
  const log = options.log ?? defaultLog
  const fetchImpl = options.fetchImpl ?? fetch
  const loaded = await loadRepoConfig({ settings: options.settings, log })
  const token = await getRepoToken()
  if (!token) return { ok: false, detail: '没有保存访问令牌。' }

  const repo = loaded.repo
  const label = repoDisplay(repo)
  if (repo.platform === 'gitee-enterprise') {
    return await testEnterpriseConnection(repo, token, fetchImpl, log)
  }

  const overview = await loadStandardRepoOverview({ repo, token, fetchImpl })
  if (overview.ok) return { ok: true, detail: `连接成功 · 仓库 ${label}` }
  if (overview.networkError) {
    return { ok: false, detail: `连接仓库失败：${redactTokenText(overview.networkError, token)}` }
  }
  const summary = redactTokenText(overview.error, token)
  return {
    ok: false,
    detail: `读取仓库信息失败：HTTP ${overview.status}${summary ? `（${summary}）` : ''}`,
  }
}

/** repo.save / repo.test 两个路由处理器。 */
export function repoHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  return {
    'repo.save': {
      kind: 'sync',
      params: {
        platform: { type: 'enum', values: [...PLATFORMS] },
        url: { type: 'string', min: 1, max: 300 },
        defaultBranch: { type: 'string', min: 0, max: DEFAULT_BRANCH_MAX, optional: true },
        testCasesUrl: { type: 'string', min: 0, max: 500, optional: true },
        token: { type: 'string', min: 0, max: 500, optional: true },
      },
      async handler(params) {
        return await saveRepoConfig(params, { log })
      },
    },
    'repo.test': {
      kind: 'sync',
      params: {},
      async handler() {
        return await testRepoConnection({
          fetchImpl: deps.fetchImpl,
          settings: deps.settings,
          log,
        })
      },
    },
  }
}

export { buildDefectIssueBody, defectHandlers, previewDefect, pushDefect } from './defect.mjs'
