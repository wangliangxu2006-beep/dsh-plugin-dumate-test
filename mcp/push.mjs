// 研发平台推送（zhice_push_gitee）：confirm 闸门 + 用例推送 + 缺陷 Issue。
// 复用 server/integrations/repo.mjs 与 defect.mjs，不重复任何请求拼装逻辑。
import { AppError } from '../server/errors.mjs'
import { log } from '../server/log.mjs'
import { readSettings } from '../server/store/settings.mjs'
import { hasSecret } from '../server/store/secrets.mjs'
import { readCases } from '../server/design/cases.mjs'
import { getRun } from '../server/review/run.mjs'
import { syncGiteeEnterpriseTestCases } from '../server/integrations/repo.mjs'
import { previewDefect, pushDefect } from '../server/integrations/defect.mjs'
import {
  MAX_DETAIL_ITEMS,
  firstFailedCaseId,
  latestReviewRun,
  optionalString,
  passThroughConfirm,
  requireProject,
  requireString,
  stringList,
} from './support.mjs'

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function arrayOf(value) {
  return Array.isArray(value) ? value : []
}

function badInput(message, hint) {
  return new AppError('BAD_INPUT', message, hint)
}

function casePayloadOf(item) {
  return {
    id: textOf(item?.id),
    title: textOf(item?.title),
    priority: textOf(item?.priority) || 'P2',
    precondition: textOf(item?.precondition),
    steps: arrayOf(item?.steps).map(String),
    expected: arrayOf(item?.expected).map(String),
  }
}

async function pushTestCases(projectId, args, confirmed) {
  const settings = await readSettings({ log })
  const repo = settings?.repo && typeof settings.repo === 'object' ? settings.repo : {}
  const targetUrl = optionalString(args, 'targetUrl') || textOf(repo.testCasesUrl)
  const authReady = await hasSecret('repo:token')
  const file = await readCases(projectId, { log })
  const all = arrayOf(file.cases)
  const wanted = stringList(args, 'caseIds', 'caseIds', 200)
  const picked = wanted.length > 0
    ? all.filter(item => wanted.includes(textOf(item?.id)))
    : all.filter(item => item?.included === true)
  if (picked.length === 0) {
    throw badInput('没有可推送的用例。', '请先勾选用例，或者通过 caseIds 指定要推送的用例。')
  }
  const missing = wanted.filter(id => !all.some(item => textOf(item?.id) === id))
  const payload = picked.map(casePayloadOf)
  const preview = {
    ok: true,
    kind: 'test_cases',
    confirmed: false,
    projectId,
    target: {
      platform: textOf(repo.platform),
      repo: textOf(repo.url),
      testCasesUrl: targetUrl,
      authReady,
    },
    total: payload.length,
    missing,
    cases: payload.slice(0, MAX_DETAIL_ITEMS).map(item => ({
      id: item.id,
      title: item.title,
      priority: item.priority,
      stepCount: item.steps.length,
      expectedCount: item.expected.length,
    })),
    limited: payload.length > MAX_DETAIL_ITEMS,
    note: '预览模式：confirm 不是 true，没有调用任何外部接口。',
  }
  if (!confirmed) return preview
  if (!targetUrl) {
    throw badInput(
      '还没有配置 Gitee 企业版测试用例页网址。',
      '请在桌面端「设置 → 代码平台」填写测试用例页网址，或通过 targetUrl 传入。',
    )
  }
  const result = await syncGiteeEnterpriseTestCases({ projectUrl: targetUrl, cases: payload }, { log })
  return {
    ok: true,
    kind: 'test_cases',
    confirmed: true,
    projectId,
    targetUrl: textOf(result?.targetUrl) || targetUrl,
    pushed: Number(result?.count) || 0,
    failed: Number(result?.failed) || 0,
    errors: arrayOf(result?.errors).map(String),
  }
}

async function pushDefectIssue(projectId, args, confirmed) {
  const runIdInput = optionalString(args, 'runId')
  const latest = runIdInput ? null : await latestReviewRun(projectId, log)
  const runId = runIdInput || textOf(latest?.id)
  if (!runId) {
    throw new AppError('NOT_FOUND', '还没有评审运行记录，无法推送缺陷。', '请先调用 zhice_run_review 完成一次评审。')
  }
  const run = await getRun(projectId, runId, { log })
  const caseId = optionalString(args, 'caseId') || firstFailedCaseId(run)
  if (!caseId) {
    throw badInput('这次运行里没有失败用例，无需推送缺陷。', '如需推送其他结论，请显式传入 caseId。')
  }
  const preview = await previewDefect({ projectId, runId, caseId, deps: { log } })
  const base = {
    ok: true,
    kind: 'defect',
    confirmed: false,
    projectId,
    runId,
    caseId,
    target: { platform: textOf(preview.platform), repo: textOf(preview.repo) },
    title: textOf(preview.title),
    body: textOf(preview.body),
  }
  if (!confirmed) return { ...base, note: '预览模式：confirm 不是 true，没有调用任何外部接口。' }
  const pushed = await pushDefect({
    projectId,
    runId,
    caseId,
    title: textOf(preview.title),
    body: textOf(preview.body),
    confirmToken: 'mcp-confirm',
    deps: { log, confirm: passThroughConfirm() },
  })
  return {
    ok: true,
    kind: 'defect',
    confirmed: true,
    projectId,
    runId,
    caseId,
    title: base.title,
    url: textOf(pushed?.url),
  }
}

/** 研发平台推送（外部写入）：confirm === true 才调用外部接口。 */
export async function pushGiteeTool(args) {
  const projectId = requireString(args, 'projectId', '项目 ID')
  const kind = requireString(args, 'kind', '推送类型')
  if (kind !== 'test_cases' && kind !== 'defect') {
    throw badInput('推送类型只能是 test_cases 或 defect。', '请修改 kind 后重试。')
  }
  const confirmed = args?.confirm === true
  await requireProject(projectId)
  if (kind === 'test_cases') return await pushTestCases(projectId, args, confirmed)
  return await pushDefectIssue(projectId, args, confirmed)
}
