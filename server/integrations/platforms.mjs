// 代码平台地址解析与请求拼装（说明书 5.3.1 / 6.4 / T24）。
// 这里只做纯函数与请求描述，不读写配置、不接触令牌存储，测试可以直接注入 fetch。
import { AppError } from '../errors.mjs'

/** 支持的代码平台（顺序与设置页选项一致） */
export const PLATFORMS = Object.freeze(['github', 'gitee', 'gitlab', 'gitee-enterprise'])

/** 平台显示名；只用于中文提示 */
export const PLATFORM_LABELS = Object.freeze({
  github: 'GitHub',
  gitee: 'Gitee',
  gitlab: 'GitLab',
  'gitee-enterprise': 'Gitee 企业版',
})

/** 各平台 API 根地址（说明书 T24） */
export const API_BASES = Object.freeze({
  github: 'https://api.github.com',
  gitee: 'https://gitee.com/api/v5',
  gitlab: 'https://gitlab.com/api/v4',
  'gitee-enterprise': 'https://api.gitee.com/enterprises',
})

const PLATFORM_HOSTS = Object.freeze({
  github: ['github.com', 'www.github.com'],
  gitee: ['gitee.com', 'www.gitee.com'],
  gitlab: ['gitlab.com', 'www.gitlab.com'],
})

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function badInput(message, hint = '请检查后重试。') {
  return new AppError('BAD_INPUT', message, hint)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

/** 令牌打码：只保留前 4 位与后 4 位（企业版旧接口沿用这个格式）。 */
export function maskGiteeToken(raw) {
  if (!raw || typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (trimmed.length <= 8) return '****'
  return trimmed.slice(0, 4) + '••••' + trimmed.slice(-4)
}

/** 从 Gitee 企业版测试用例页网址中解析企业路径与项目编号。 */
export function parseGiteeProjectUrl(rawUrl) {
  const text = textOf(rawUrl).trim()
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

/**
 * 解析仓库地址。标准平台只接受对应域名下的 owner/repo；
 * GitLab 兼容多级分组（group/sub/repo）。非法地址抛 BAD_INPUT。
 */
export function parseRepoUrl(rawUrl, platform) {
  if (!PLATFORMS.includes(platform)) {
    throw badInput(
      `不支持的代码平台「${textOf(platform)}」。`,
      '平台只能是 GitHub、Gitee、GitLab 或 Gitee 企业版。',
    )
  }
  const text = textOf(rawUrl).trim()
  if (!text) {
    throw badInput('请填写代码仓库地址。', '仓库地址示例：https://github.com/所有者/仓库。')
  }
  if (platform === 'gitee-enterprise') return parseEnterpriseRepoUrl(text)

  let parsed
  try {
    parsed = new URL(text.includes('://') ? text : `https://${text}`)
  } catch (error) {
    throw badInput(`仓库地址格式不正确：${describeError(error)}`, '请复制浏览器地址栏中的仓库网址。')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw badInput('仓库地址必须以 http:// 或 https:// 开头。', '请复制浏览器地址栏中的仓库网址。')
  }
  const host = parsed.hostname.toLowerCase()
  const segments = parsed.pathname.split('/').map(part => part.trim()).filter(Boolean)
  if (platform === 'gitee' && (host === 'e.gitee.com' || host === 'edu.gitee.com')) {
    const reposIdx = segments.indexOf('repos')
    if (reposIdx >= 1 && segments[reposIdx + 1] && segments[reposIdx + 2]) {
      const owner = segments[reposIdx + 1]
      const repoName = segments[reposIdx + 2].replace(/\.git$/i, '')
      return {
        platform,
        host: 'gitee.com',
        owner,
        repo: repoName,
        webBase: `https://gitee.com/${owner}/${repoName}`,
        apiBase: API_BASES.gitee,
        url: text,
      }
    }
    throw badInput('未能从 Gitee 企业版仓库地址中识别出仓库。', '请复制包含 /repos/所有者/仓库 的地址，或改用 https://gitee.com/所有者/仓库。')
  }
  const allowed = PLATFORM_HOSTS[platform]
  if (!allowed.includes(host)) {
    throw badInput(
      `${PLATFORM_LABELS[platform]} 仓库地址应使用 ${allowed[0]}。`,
      `请把地址改为 https://${allowed[0]}/所有者/仓库。`,
    )
  }
  if (segments.length < 2) {
    throw badInput('未能从地址中识别出仓库。', `仓库地址格式：https://${allowed[0]}/所有者/仓库。`)
  }
  if (platform !== 'gitlab' && segments.length !== 2) {
    throw badInput('仓库地址里有多余路径。', `仓库地址格式：https://${allowed[0]}/所有者/仓库。`)
  }
  const repoName = segments[segments.length - 1].replace(/\.git$/i, '')
  const owner = platform === 'gitlab'
    ? segments.slice(0, -1).join('/')
    : segments[0]
  if (!owner || !repoName) {
    throw badInput('未能从地址中识别出仓库。', `仓库地址格式：https://${allowed[0]}/所有者/仓库。`)
  }
  return {
    platform,
    host,
    owner,
    repo: repoName,
    webBase: `https://${host}/${owner}/${repoName}`,
    apiBase: API_BASES[platform],
    url: text,
  }
}

function parseEnterpriseRepoUrl(text) {
  const parsed = parseGiteeProjectUrl(text)
  if (!parsed.valid) {
    throw badInput(parsed.error, '请复制 Gitee 企业版测试用例页面的完整网址。')
  }
  let host = ''
  try {
    host = new URL(parsed.webOrigin).hostname.toLowerCase()
  } catch (error) {
    throw badInput(`企业版仓库地址格式不正确：${describeError(error)}`, '请复制浏览器地址栏中的完整网址。')
  }
  return {
    platform: 'gitee-enterprise',
    host,
    owner: parsed.enterprisePath,
    repo: String(parsed.programId),
    webBase: parsed.cleanWebUrl,
    apiBase: API_BASES['gitee-enterprise'],
    enterprisePath: parsed.enterprisePath,
    programId: parsed.programId,
    url: text,
  }
}

/** 展示用的仓库名：标准仓库为 owner/repo，企业版为 企业路径/项目编号。 */
export function repoDisplay(repo) {
  if (!repo || typeof repo !== 'object') return ''
  return `${textOf(repo.owner)}/${textOf(repo.repo)}`
}

function encodePart(value) {
  return encodeURIComponent(String(value))
}

function baseHeaders() {
  return { Accept: 'application/json', 'User-Agent': 'zhice-workbench' }
}

/** 读取仓库信息的请求描述。 */
export function buildRepoInfoRequest(repo, token) {
  if (!repo || typeof repo !== 'object') throw badInput('缺少仓库信息。', '请重新保存代码仓库配置。')
  const tokenText = textOf(token)
  if (repo.platform === 'github') {
    return {
      url: `${repo.apiBase}/repos/${encodePart(repo.owner)}/${encodePart(repo.repo)}`,
      method: 'GET',
      headers: {
        ...baseHeaders(),
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${tokenText}`,
      },
    }
  }
  if (repo.platform === 'gitee') {
    return {
      url: `${repo.apiBase}/repos/${encodePart(repo.owner)}/${encodePart(repo.repo)}?access_token=${encodePart(tokenText)}`,
      method: 'GET',
      headers: baseHeaders(),
    }
  }
  if (repo.platform === 'gitlab') {
    return {
      url: `${repo.apiBase}/projects/${encodePart(`${repo.owner}/${repo.repo}`)}`,
      method: 'GET',
      headers: { ...baseHeaders(), 'PRIVATE-TOKEN': tokenText },
    }
  }
  throw badInput('企业版仓库的信息接口由企业版专用实现处理。', '请刷新页面后重试。')
}

/** 创建 Issue 的请求描述；Gitee 沿用 query 里的 access_token，GitLab 用 description 字段。 */
export function buildCreateIssueRequest(repo, token, title, body) {
  if (!repo || typeof repo !== 'object') throw badInput('缺少仓库信息。', '请重新保存代码仓库配置。')
  const tokenText = textOf(token)
  const cleanTitle = String(title ?? '')
  const cleanBody = String(body ?? '')
  if (repo.platform === 'github') {
    return {
      url: `${repo.apiBase}/repos/${encodePart(repo.owner)}/${encodePart(repo.repo)}/issues`,
      method: 'POST',
      headers: {
        ...baseHeaders(),
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${tokenText}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ title: cleanTitle, body: cleanBody }),
    }
  }
  if (repo.platform === 'gitee') {
    return {
      url: `${repo.apiBase}/repos/${encodePart(repo.owner)}/issues?access_token=${encodePart(tokenText)}`,
      method: 'POST',
      headers: { ...baseHeaders(), 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ access_token: tokenText, repo: repo.repo, title: cleanTitle, body: cleanBody }),
    }
  }
  if (repo.platform === 'gitlab') {
    return {
      url: `${repo.apiBase}/projects/${encodePart(`${repo.owner}/${repo.repo}`)}/issues`,
      method: 'POST',
      headers: {
        ...baseHeaders(),
        'PRIVATE-TOKEN': tokenText,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ title: cleanTitle, description: cleanBody }),
    }
  }
  throw badInput('企业版仓库的缺陷接口由企业版专用实现处理。', '请刷新页面后重试。')
}

/**
 * 发送一次 JSON 请求。网络错误、读响应失败都转换成可展示的返回值，不抛出原始异常。
 * 返回值：{ ok, status, data, text, networkError }。
 */
export async function sendJson(fetchImpl, request) {
  if (typeof fetchImpl !== 'function') {
    return { ok: false, status: 0, data: null, text: '', networkError: '没有可用的网络请求实现。' }
  }
  let response
  try {
    response = await fetchImpl(request.url, {
      method: request.method,
      headers: request.headers,
      ...(request.body !== undefined ? { body: request.body } : {}),
    })
  } catch (error) {
    return { ok: false, status: 0, data: null, text: '', networkError: describeError(error) }
  }
  const status = Number(response?.status) || 0
  const ok = response?.ok === true || (status >= 200 && status < 300)
  let text = ''
  let data = null
  if (typeof response?.text === 'function') {
    try {
      text = String(await response.text())
    } catch (error) {
      return { ok: false, status, data: null, text: '', networkError: `读取接口返回失败：${describeError(error)}` }
    }
  } else if (typeof response?.json === 'function') {
    // 兼容只提供 json() 的测试桩；真实 Response 同时有 text() 与 json()。
    try {
      data = await response.json()
      text = data === null || data === undefined ? '' : JSON.stringify(data)
    } catch (error) {
      return { ok: false, status, data: null, text: '', networkError: `读取接口返回失败：${describeError(error)}` }
    }
  }
  if (text) {
    try {
      data = JSON.parse(text)
    } catch (error) {
      // 非 JSON 响应（常见于网关错误页）保留原文，交给调用方展示；解析原因一并记录在 text 里。
      data = null
      text = `${text}（返回内容不是 JSON：${describeError(error)}）`
    }
  }
  return { ok, status, data, text }
}

/** 从接口返回里取一句话摘要，最多 300 字。 */
export function responseSummary(result) {
  const data = result?.data
  let detail = ''
  if (typeof data === 'string') detail = data
  else if (data && typeof data === 'object') {
    detail = data.message || data.error || data.error_description || ''
    if (!detail && Array.isArray(data.errors) && data.errors.length > 0) {
      detail = data.errors[0]?.message || data.errors[0] || ''
    }
  }
  const text = String(detail || result?.text || '').replace(/\s+/g, ' ').trim()
  return text.length > 300 ? `${text.slice(0, 300)}…` : text
}

function issueNode(data) {
  if (data && typeof data === 'object' && data.data && typeof data.data === 'object') return data.data
  return data && typeof data === 'object' ? data : {}
}

/** 取 Issue 网页地址；平台没有返回时为空字符串，由调用方决定如何提示。 */
export function extractIssueUrl(data) {
  const issue = issueNode(data)
  return textOf(issue.html_url) || textOf(issue.web_url) || textOf(issue.url)
}

/** 取 Issue 编号；不同平台的字段不同。 */
export function extractIssueNumber(data) {
  const issue = issueNode(data)
  const value = issue.number !== undefined ? issue.number : (issue.iid !== undefined ? issue.iid : issue.id)
  return value === undefined || value === null ? '' : String(value)
}
