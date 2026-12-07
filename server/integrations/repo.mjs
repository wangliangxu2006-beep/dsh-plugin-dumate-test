// 代码平台集成（T07 草稿，T24 补全 GitHub / Gitee / GitLab）。
// 本模块只处理 Gitee 企业版缺陷接口；配置由调用方显式传入 { baseUrl, token, projectUrl? }，
// 不再读写工作区里的配置文件（配置存放由 T24 统一到状态目录）。
const DEFAULT_API_BASE = 'https://api.gitee.com/enterprises'

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

/** 令牌打码：只保留前 4 位与后 4 位。 */
export function maskGiteeToken(raw) {
  if (!raw || typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (trimmed.length <= 8) return '****'
  return trimmed.slice(0, 4) + '••••' + trimmed.slice(-4)
}

/** 从 Gitee 企业版测试用例页网址中解析企业路径与项目编号。 */
export function parseGiteeProjectUrl(rawUrl) {
  const text = String(rawUrl || '').trim()
  if (!text) return { valid: false, error: '请输入 Gitee 项目测试用例页面的网址。' }
  let parsed
  try {
    parsed = new URL(text.includes('://') ? text : 'https://' + text)
  } catch (error) {
    return { valid: false, error: `Gitee 网址格式不正确，请复制浏览器地址栏中的完整网址。（${describeError(error)}）` }
  }
  const segments = parsed.pathname.split('/').map(part => part.trim()).filter(Boolean)
  // 支持 https://edu.gitee.com/企业名/projects/906742/tests/test_cases 这类地址。
  const projectIndex = segments.findIndex(part => part === 'projects' || part === 'programs')
  if (projectIndex >= 1 && segments[projectIndex + 1] && /^\d+$/.test(segments[projectIndex + 1])) {
    const enterprisePath = segments[projectIndex - 1]
    const programId = Number.parseInt(segments[projectIndex + 1], 10)
    return {
      valid: true,
      webOrigin: parsed.origin,
      enterprisePath,
      programId,
      cleanWebUrl: `${parsed.origin}/${enterprisePath}/projects/${programId}/tests/test_cases`,
    }
  }
  return {
    valid: false,
    error: '未能从网址中识别出企业路径与项目编号（格式示例：https://edu.gitee.com/企业名/projects/906742/tests/test_cases）。',
  }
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
