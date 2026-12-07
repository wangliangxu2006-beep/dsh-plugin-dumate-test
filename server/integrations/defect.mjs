// 缺陷单生成与推送（说明书 6.3 / 6.4 / T24）。
// 只有 failed 的结果可以推送；正文先脱敏，推送前再次脱敏并校验令牌不出现在正文里。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { getRun } from '../review/run.mjs'
import { REDACTED, sanitizePayload } from '../sanitize.mjs'
import { confirmStore as defaultConfirmStore } from '../confirm.mjs'
import { getSecret } from '../store/secrets.mjs'
import { appendHistory, readCases, readDesignPages } from '../store/stages.mjs'
import { getProject } from '../store/projects.mjs'
import {
  createGiteeEnterpriseIssue,
  createStandardRepoIssue,
  getRepoToken,
  loadRepoConfig,
} from './repo.mjs'
import { repoDisplay } from './platforms.mjs'

const MAX_TITLE = 200
const MAX_BODY = 20000
const TITLE_PREFIX = '[智测工坊] '
const EVIDENCE_TEXT = '截图和录屏见智测工坊报告。'
const SECRET_PLACEHOLDER = /\{\{\s*(?:password|passwd|pwd|token|secret|api[_-]?key|credential)\s*\}\}/gi

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function badInput(message, hint = '请检查后重试。') {
  return new AppError('BAD_INPUT', message, hint)
}

function notFound(message, hint = '请刷新后重试。') {
  return new AppError('NOT_FOUND', message, hint)
}

function textLength(value) {
  return [...String(value ?? '')].length
}

function truncateText(value, max) {
  const chars = [...String(value ?? '')]
  return chars.length <= max ? chars.join('') : chars.slice(0, max).join('')
}

/**
 * 脱敏：先把已知明文（项目密码、令牌）整体替换，再去掉 {{password}} 一类占位符，
 * 最后交给 sanitizePayload 处理 Bearer、token=、sk- 等常见片段。
 */
function redactSecrets(value, secrets = []) {
  let text = String(value ?? '')
  for (const item of secrets) {
    const secret = typeof item === 'string' ? item : ''
    if (secret.length < 2) continue
    text = text.split(secret).join(REDACTED)
  }
  text = text.replace(SECRET_PLACEHOLDER, REDACTED)
  const sanitized = sanitizePayload(text)
  return typeof sanitized === 'string' ? sanitized : text
}

/** 正文超过上限时截断并明确说明，避免平台拒收超长内容。 */
function fitBody(value) {
  const chars = [...String(value ?? '')]
  if (chars.length <= MAX_BODY) return chars.join('')
  const notice = '\n\n（正文过长，已截断。）'
  return chars.slice(0, MAX_BODY - [...notice].length).join('') + notice
}

function lineList(value) {
  if (!Array.isArray(value)) return []
  return value
    .map(item => textOf(item).trim())
    .filter(Boolean)
    .slice(0, 50)
}

function failedStepOf(result) {
  const steps = Array.isArray(result?.steps) ? result.steps : []
  const index = steps.findIndex(step => textOf(step?.status) === 'failed')
  if (index < 0) return null
  const step = steps[index]
  const number = Number.isInteger(step?.index) && step.index > 0 ? step.index : index + 1
  return {
    number,
    op: textOf(step?.op) || '步骤',
    label: textOf(step?.label).trim(),
    error: textOf(step?.error).trim(),
  }
}

function pageTextOf(page) {
  if (!isPlainObject(page)) return '未关联页面'
  const name = textOf(page.name).trim()
  const route = textOf(page.route).trim()
  if (name && route) return `${name}（${route}）`
  return name || route || textOf(page.id) || '未关联页面'
}

function numberedLines(lines) {
  return lines.map((line, index) => `${index + 1}. ${line}`)
}

/**
 * 生成缺陷 Issue 的标题与正文（说明书 T24）。
 * 只有 result.status === 'failed' 才允许生成；标题最多 120 字，正文最多 2 万字。
 */
export function buildDefectIssueBody({
  project,
  caseDef,
  run,
  result,
  page = null,
  sensitiveValues = [],
} = {}) {
  if (textOf(result?.status) !== 'failed') {
    throw badInput('只有失败的用例结果才能推送缺陷。', '请选择状态为失败的用例结果。')
  }
  const secrets = Array.isArray(sensitiveValues) ? sensitiveValues : []
  const caseId = textOf(caseDef?.id).trim()
  const caseTitle = textOf(caseDef?.title).trim() || '未命名用例'
  const title = truncateText(`${TITLE_PREFIX}${redactSecrets(caseTitle, secrets)}`, 120)

  const lines = []
  lines.push('## 项目')
  lines.push(textOf(project?.name).trim() || '（未填写项目名称）')
  lines.push('')
  lines.push('## 用例')
  lines.push(`- 编号：${caseId || '未填写'}`)
  lines.push(`- 标题：${caseTitle}`)
  lines.push(`- 优先级：${textOf(caseDef?.priority).trim() || '未填写'}`)
  if (textOf(caseDef?.category).trim()) {
    lines.push(`- 分类：${textOf(caseDef.category).trim()}`)
  }
  lines.push(`- 页面：${pageTextOf(page)}`)

  const precondition = textOf(caseDef?.precondition).trim()
  if (precondition) {
    lines.push('')
    lines.push('## 前置条件')
    lines.push(precondition)
  }

  const steps = lineList(caseDef?.steps)
  lines.push('')
  lines.push('## 操作步骤')
  if (steps.length === 0) lines.push('（用例没有填写操作步骤）')
  else lines.push(...numberedLines(steps))

  const expected = lineList(caseDef?.expected)
  lines.push('')
  lines.push('## 预期结果')
  if (expected.length === 0) lines.push('（用例没有填写预期结果）')
  else lines.push(...numberedLines(expected))

  const failedStep = failedStepOf(result)
  lines.push('')
  lines.push('## 失败步骤')
  if (failedStep) {
    const label = failedStep.label ? ` · ${failedStep.label}` : ''
    lines.push(`第 ${failedStep.number} 步 ${failedStep.op}${label}`)
    lines.push(`错误：${failedStep.error || textOf(result?.error).trim() || '执行器没有提供错误说明。'}`)
  } else {
    lines.push('执行记录里没有标记为失败的步骤。')
    lines.push(`错误：${textOf(result?.error).trim() || '执行器没有提供错误说明。'}`)
  }

  lines.push('')
  lines.push('## 运行信息')
  lines.push(`- 运行编号：${textOf(run?.id).trim() || '未记录'}`)
  lines.push(`- 运行时间：${textOf(run?.startedAt).trim() || textOf(run?.finishedAt).trim() || '未记录'}`)
  lines.push(`- 目标地址：${textOf(project?.target?.frontendUrl).trim() || '未填写'}`)
  lines.push('- 结果状态：失败')
  lines.push('')
  lines.push('## 证据')
  lines.push(EVIDENCE_TEXT)

  const body = fitBody(redactSecrets(lines.join('\n'), secrets))
  return { title, body }
}

async function loadDefectContext({ projectId, runId, caseId, deps = {} }) {
  const log = deps.log ?? defaultLog
  if (!textOf(projectId).trim()) throw badInput('缺少项目编号。', '请从项目页面重新发起推送。')
  if (!textOf(runId).trim()) throw badInput('缺少运行编号。', '请从评审记录里重新发起推送。')
  if (!textOf(caseId).trim()) throw badInput('缺少用例编号。', '请从用例结果里重新发起推送。')

  const project = await getProject(projectId)
  if (!project) throw notFound('项目不存在。', '请刷新项目列表后重试。')
  const run = await getRun(projectId, runId, { log })
  const results = isPlainObject(run?.results) ? run.results : {}
  const result = results[caseId]
  if (!isPlainObject(result)) {
    throw notFound('这次运行里没有该用例的结果。', '请刷新评审记录后重试。')
  }
  if (textOf(result.status) !== 'failed') {
    throw badInput('只有失败的用例结果才能推送缺陷。', '请选择状态为失败的用例结果。')
  }

  const casesFile = await readCases(projectId)
  const caseDef = (Array.isArray(casesFile?.cases) ? casesFile.cases : [])
    .find(item => isPlainObject(item) && item.id === caseId)
  if (!caseDef) throw notFound('用例不存在。', '请刷新用例列表后重试。')

  const pagesFile = await readDesignPages(projectId)
  const page = (Array.isArray(pagesFile?.pages) ? pagesFile.pages : [])
    .find(item => isPlainObject(item) && item.id === caseDef.pageId) ?? null

  const readSecret = typeof deps.getSecret === 'function' ? deps.getSecret : getSecret
  const password = await readSecret(`project:${projectId}:password`)
  return {
    project,
    run,
    result,
    caseDef,
    page,
    sensitiveValues: typeof password === 'string' && password ? [password] : [],
  }
}

/**
 * 缺陷预览（defect.preview）：生成标题、正文与平台信息，不含令牌。
 * 路由层负责用 confirm.issue 签发确认令牌。
 */
export async function previewDefect({ projectId, runId, caseId, deps = {} } = {}) {
  const log = deps.log ?? defaultLog
  const context = await loadDefectContext({ projectId, runId, caseId, deps })
  const loaded = await loadRepoConfig({ log })
  const built = buildDefectIssueBody({
    project: context.project,
    caseDef: context.caseDef,
    run: context.run,
    result: context.result,
    page: context.page,
    sensitiveValues: context.sensitiveValues,
  })
  return {
    platform: loaded.repo.platform,
    repo: repoDisplay(loaded.repo),
    title: built.title,
    body: built.body,
  }
}

function platformError(status, detail, secrets) {
  const code = status >= 400 && status < 500 ? 'BAD_INPUT' : 'INTERNAL'
  return new AppError(
    code,
    `创建缺陷失败：${redactSecrets(detail, secrets)}`,
    '请检查仓库配置与访问令牌权限。',
  )
}

/**
 * 推送缺陷（defect.push）。
 * 顺序：校验项目/运行/结果 → 校验标题正文 → 消费确认令牌 → 读取仓库配置与令牌 → 创建 Issue。
 */
export async function pushDefect({
  projectId,
  runId,
  caseId,
  title,
  body,
  confirmToken,
  deps = {},
} = {}) {
  const log = deps.log ?? defaultLog
  const cleanTitle = textOf(title)
  const cleanBody = textOf(body)
  if (textLength(cleanTitle) < 1 || textLength(cleanTitle) > MAX_TITLE) {
    throw badInput(`缺陷标题需要 1～${MAX_TITLE} 个字符。`, '请重新生成缺陷预览后重试。')
  }
  if (textLength(cleanBody) < 1 || textLength(cleanBody) > MAX_BODY) {
    throw badInput(`缺陷正文需要 1～${MAX_BODY} 个字符。`, '请重新生成缺陷预览后重试。')
  }

  const context = await loadDefectContext({ projectId, runId, caseId, deps })

  const confirm = deps.confirm ?? defaultConfirmStore
  if (!confirm || typeof confirm.consume !== 'function') {
    throw new AppError('INTERNAL', '确认令牌模块未初始化。', '请重启插件后重试。')
  }
  confirm.consume(confirmToken, {
    action: 'defect.push',
    projectId,
    payload: { projectId, runId, caseId, title: cleanTitle, body: cleanBody },
  })

  const loaded = await loadRepoConfig({ log })
  const token = await getRepoToken()
  if (!token) {
    throw badInput(
      '还没有保存访问令牌。',
      '请先在「设置 → 代码仓库与缺陷平台」中保存访问令牌，再重新确认推送。',
    )
  }

  const secrets = [...context.sensitiveValues, token]
  const safeTitle = truncateText(redactSecrets(cleanTitle, secrets), MAX_TITLE)
  const safeBody = fitBody(redactSecrets(cleanBody, secrets))
  if (!safeTitle || !safeBody) {
    throw badInput('缺陷标题或正文为空。', '请重新生成缺陷预览后重试。')
  }
  if (safeTitle.includes(token) || safeBody.includes(token)) {
    throw new AppError(
      'INTERNAL',
      '缺陷标题或正文里仍包含访问令牌，已停止发送。',
      '请把日志文件提供给开发者。',
    )
  }

  const repo = loaded.repo
  const fetchImpl = deps.fetchImpl ?? fetch
  let url = ''
  if (repo.platform === 'gitee-enterprise') {
    const enterpriseId = Number(loaded.settings?.repo?.enterpriseId) || 0
    const result = await createGiteeEnterpriseIssue({
      config: { baseUrl: repo.apiBase, token, projectUrl: repo.webBase, enterpriseId },
      title: safeTitle,
      body: safeBody,
    }, fetchImpl)
    if (!result.ok) {
      await log.warn('repo', '创建 Gitee 企业版缺陷失败', {
        repo: repoDisplay(repo),
        status: result.status,
      })
      throw platformError(result.status, result.error, secrets)
    }
    url = textOf(result.defectUrl)
  } else {
    const result = await createStandardRepoIssue({
      repo,
      token,
      title: safeTitle,
      body: safeBody,
      fetchImpl,
    })
    if (!result.ok) {
      await log.warn('repo', '创建缺陷失败', {
        repo: repoDisplay(repo),
        platform: repo.platform,
        status: result.status,
      })
      if (result.networkError) {
        throw platformError(0, `无法连接代码平台（${result.networkError}）`, secrets)
      }
      const summary = redactSecrets(result.error, secrets)
      throw platformError(result.status, `HTTP ${result.status}${summary ? `（${summary}）` : ''}`, secrets)
    }
    url = textOf(result.url)
  }

  if (!url) {
    throw new AppError(
      'INTERNAL',
      '缺陷已创建，但平台没有返回缺陷链接。',
      '请到仓库的 Issue 列表查看该缺陷。',
    )
  }

  await appendHistory(projectId, 'defect.push', `推送缺陷 · ${safeTitle}`)
  return { url }
}

/** defect.preview / defect.push 两个路由处理器。 */
export function defectHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  const confirm = deps.confirm ?? defaultConfirmStore
  const sharedDeps = {
    log,
    confirm,
    fetchImpl: deps.fetchImpl,
    getSecret: deps.getSecret,
  }

  return {
    'defect.preview': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        runId: { type: 'string', min: 1, max: 64 },
        caseId: { type: 'string', min: 1, max: 64 },
      },
      async handler({ projectId, runId, caseId }) {
        if (!confirm || typeof confirm.issue !== 'function') {
          throw new AppError('INTERNAL', '确认令牌模块未初始化。', '请重启插件后重试。')
        }
        const preview = await previewDefect({ projectId, runId, caseId, deps: sharedDeps })
        const confirmToken = confirm.issue({
          action: 'defect.push',
          projectId,
          payload: { projectId, runId, caseId, title: preview.title, body: preview.body },
        })
        return { ...preview, confirmToken }
      },
    },
    'defect.push': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        runId: { type: 'string', min: 1, max: 64 },
        caseId: { type: 'string', min: 1, max: 64 },
        title: { type: 'string', min: 1, max: MAX_TITLE },
        body: { type: 'string', min: 1, max: MAX_BODY },
        confirmToken: { type: 'string', min: 0, max: 200, optional: true },
      },
      async handler(params) {
        return await pushDefect({ ...params, deps: sharedDeps })
      },
    },
  }
}
