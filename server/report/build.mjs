// 报告生成（说明书 5.3.7 / 6.4 / 6.5 / T23）。
// 统计只来自运行记录（R2）；结论先按规则算，模型分析只作为可选文字，且必须通过风险校验。
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError } from '../errors.mjs'
import { evaluate, readLatestApitestRun } from '../gate.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { reportDirOf, reportsDirOf } from '../store/mode-paths.mjs'
import { assertCoverage } from '../design/coverage.mjs'
import { getRun } from '../review/run.mjs'
import { summarizeWithManual } from '../review/verdict.mjs'
import { readJson, writeJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'
import { readCases, readDesignPages } from '../store/stages.mjs'
import { readBasis } from '../store/basis.mjs'
import { requirementCoverageOf } from './coverage.mjs'
import { renderReportHtml } from './html.mjs'
import { MAX_INLINE_EVIDENCE_BYTES, collectInlineEvidence } from './media.mjs'
import { buildReportAnalysisPrompt } from './prompts.mjs'

/** report.json 版本号 */
export const REPORT_SCHEMA_VERSION = 2
/** 报告编号：rp_ + UTC 时间戳 + 下划线 + 4 位十六进制随机 */
export const REPORT_ID_PATTERN = /^rp_[0-9]{8}T[0-9]{6}_[a-f0-9]{4}$/
/** 每类列表最多保留的条数；完整数量写在 total 里 */
export const LIST_LIMIT = 50
/** 报告中每个用例最多展示的截图数 */
const MAX_SCREENSHOTS = 12

const STATUS_SET = new Set(['passed', 'conditional', 'failed', 'not_run', 'skipped', 'blocked'])
const PRIORITIES = new Set(['P0', 'P1', 'P2'])
const RISK_VALUES = new Set(['低', '中', '高'])
const NOT_RUN_ERROR = '执行器没有返回结果（可能超时或崩溃），本条未执行'
const AI_MISMATCH_NOTE = '模型给出的风险等级与统计不符，已采用规则结论。'

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function numOf(value) {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

function nowDateOf(deps) {
  const value = typeof deps?.now === 'function' ? deps.now() : new Date()
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? new Date() : date
}

function notFound(message = '项目不存在。', hint = '请刷新项目列表后重试。') {
  return new AppError('NOT_FOUND', message, hint)
}

/** UTC 时间戳：YYYYMMDDTHHMMSS */
function formatUtcStamp(date) {
  const day = `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`
  return `${day}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}`
}

async function newReportId(projectId, date) {
  const stamp = formatUtcStamp(date)
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const id = `rp_${stamp}_${randomBytes(2).toString('hex')}`
    if (!existsSync(join(await reportsDirOf(projectId), id))) return id
  }
  throw new AppError('INTERNAL', '无法生成报告编号。', '请重试；如果反复出现，请把日志文件提供给开发者。')
}

/** 运行结果可能是 { caseId: result } 对象，也可能（旧数据）是数组。 */
function resultsOf(run) {
  if (isPlainObject(run?.results)) return run.results
  if (Array.isArray(run?.results)) {
    const map = {}
    run.results.forEach((item, index) => {
      const key = textOf(item?.caseId) || textOf(item?.id) || String(index)
      map[key] = item
    })
    return map
  }
  return {}
}

/** 只认 2.1 节的状态；running 或无法识别的状态一律算未执行（R2）。 */
function statusOf(result) {
  const status = textOf(result?.status)
  if (status === 'running') return 'not_run'
  return STATUS_SET.has(status) ? status : 'not_run'
}

function normalizeResult(result) {
  const status = statusOf(result)
  const error = textOf(result?.error)
  let fallback = ''
  if (status === 'not_run') fallback = error || NOT_RUN_ERROR
  else if (status === 'failed') fallback = error || '断言未通过'
  return { ...result, status, error: status === 'passed' ? '' : (error || fallback) }
}

function caseTitleOf(caseDef, caseId) {
  return textOf(caseDef?.title) || caseId
}

function casePriorityOf(caseDef) {
  const priority = textOf(caseDef?.priority).toUpperCase()
  return PRIORITIES.has(priority) ? priority : 'P1'
}

/** 放宽记录：优先用结果自带字段，旧记录再从 relaxed 步骤还原。 */
function relaxationsOf(result) {
  if (Array.isArray(result?.relaxations)) {
    return result.relaxations.map(item => ({
      stepIndex: Number.isInteger(item?.stepIndex) ? item.stepIndex : 0,
      rule: textOf(item?.rule),
      detail: textOf(item?.detail),
    }))
  }
  const steps = Array.isArray(result?.steps) ? result.steps : []
  return steps.map((step, index) => {
    if (step?.status !== 'relaxed') return null
    return {
      stepIndex: Number.isInteger(step?.index) && step.index > 0 ? step.index : index + 1,
      rule: textOf(step?.relax?.rule),
      detail: textOf(step?.relax?.detail),
    }
  }).filter(Boolean)
}

function screenshotsOf(result) {
  const steps = Array.isArray(result?.steps) ? result.steps : []
  const paths = []
  for (const step of steps) {
    const shot = textOf(step?.screenshot)
    if (shot && !paths.includes(shot)) paths.push(shot)
    if (paths.length >= MAX_SCREENSHOTS) break
  }
  return paths
}

function newList() {
  return { total: 0, items: [] }
}

function listItemOf(caseId, result, caseDef, pageName) {
  const manual = isPlainObject(result?.manualVerdict) ? result.manualVerdict : {}
  return {
    caseId,
    title: caseTitleOf(caseDef, caseId),
    priority: casePriorityOf(caseDef),
    pageName,
    status: result.status,
    error: result.error,
    relaxations: relaxationsOf(result),
    durationMs: numOf(result?.durationMs),
    screenshots: screenshotsOf(result),
    video: textOf(result?.video),
    manualStatus: textOf(manual.status),
    manualReason: textOf(manual.reason),
  }
}

/** 全部失败用例都是 P2 才按“中”处理；列表被截断时用 nonP2 标记兜底。 */
function allFailedAreP2(list) {
  if (Array.isArray(list)) {
    return list.length > 0 && list.every(item => textOf(item?.priority) === 'P2')
  }
  if (!isPlainObject(list)) return false
  if (list.nonP2 === true) return false
  const items = Array.isArray(list.items) ? list.items : []
  return items.length > 0 && items.every(item => textOf(item?.priority) === 'P2')
}

/**
 * 规则结论：AI 结论的校验基准（T23 第 2 条）。
 * summary 可以是 summarize 结果，也可以是 { raw, adjusted }；一律按原始统计判断。
 */
export function buildRuleConclusion({ project, run, summary, lists } = {}) {
  const counts = isPlainObject(summary?.raw) ? summary.raw : (isPlainObject(summary) ? summary : {})
  const passed = numOf(counts.passed)
  const conditional = numOf(counts.conditional)
  const failed = numOf(counts.failed)
  const notRun = numOf(counts.not_run)
  const executed = Number.isFinite(counts.executed) ? numOf(counts.executed) : passed + conditional + failed
  const firstSentence = notRun > 0
    ? `本次有 ${notRun} 条用例未执行，结论仅基于已执行的 ${executed} 条。`
    : `本次共执行 ${executed} 条用例，通过 ${passed} 条。`

  let riskLevel = '中'
  let conclusion = ''
  if (failed > 0) {
    const onlyP2 = allFailedAreP2(lists?.failed)
    riskLevel = onlyP2 ? '中' : '高'
    conclusion = onlyP2
      ? `本次有 ${failed} 条失败用例，全部为 P2 优先级，风险为中；建议修复后重新评审。`
      : `本次有 ${failed} 条失败用例，其中包含 P0 或 P1 优先级，风险为高；建议修复后重新评审。`
  } else if (notRun > 0 || conditional > 0) {
    const reasons = []
    if (notRun > 0) reasons.push(`有 ${notRun} 条用例未执行`)
    if (conditional > 0) reasons.push(`有 ${conditional} 条为有条件通过，不计入通过率`)
    riskLevel = '中'
    conclusion = `本次没有失败用例，但${reasons.join('，')}，结论只覆盖已执行的 ${executed} 条用例，风险为中。`
  } else if (executed === 0) {
    conclusion = '本次没有已执行的用例，无法判断质量，风险按中处理。'
  } else {
    riskLevel = '低'
    conclusion = `本次 ${executed} 条用例均已执行并通过，未发现失败或有条件通过。`
  }
  return { riskLevel, firstSentence, summary: conclusion }
}

function normalizeRisk(value) {
  const text = textOf(value).trim().replace(/风险$/, '').trim()
  return RISK_VALUES.has(text) ? text : ''
}

function stringList(value) {
  if (!Array.isArray(value)) return []
  return value.map(item => textOf(item).trim()).filter(Boolean).slice(0, 12)
}

function parseJsonObject(text) {
  const raw = textOf(text).trim()
  if (!raw) throw new Error('模型没有返回分析内容。')
  const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型返回的内容里没有 JSON 对象。')
  try {
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch (error) {
    throw new Error(`模型返回的分析内容不是合法 JSON：${describeError(error)}`)
  }
}

/** 把模型返回整理成报告里的 ai 字段，并按统计校验风险等级。 */
function normalizeAi(parsed, model, ruleConclusion) {
  const source = isPlainObject(parsed) ? parsed : {}
  const riskLevel = normalizeRisk(source.riskLevel)
  // 风险等级必须与规则结论完全一致；失败 > 0 时“低”自然也在这里被丢弃。
  const mismatch = !riskLevel || riskLevel !== ruleConclusion.riskLevel
  return {
    model: textOf(model) || '未知模型',
    riskLevel: mismatch ? '' : riskLevel,
    summary: textOf(source.summary).trim(),
    rootCauses: stringList(source.rootCauses),
    suggestions: stringList(source.suggestions),
    discarded: mismatch,
    note: mismatch ? AI_MISMATCH_NOTE : '',
  }
}

/** 失败 > 0 时，模型文字里不允许出现放行结论。 */
function hasPublishClaim(ai) {
  const texts = [ai.summary, ...(ai.rootCauses || []), ...(ai.suggestions || [])]
  return texts.some(item => textOf(item).includes('可发布'))
}

function replyOf(result) {
  if (typeof result === 'string') return { text: result, model: '' }
  if (!isPlainObject(result)) return { text: '', model: '' }
  const text = textOf(result.reply) || textOf(result.text) || ''
  const model = textOf(result.modelName).trim() || textOf(result.model).trim()
  return { text, model }
}

async function defaultCallModel(task, prompt, options) {
  const module = await import('../models/pool.mjs')
  if (typeof module?.call !== 'function') {
    throw new AppError(
      'MODEL_UNAVAILABLE',
      '模型池没有提供调用接口，暂时无法生成模型分析。',
      '请稍后重试；如果反复出现，请把日志文件提供给开发者。',
    )
  }
  return await module.call(task, prompt, options)
}

function resolveCallModel(deps) {
  return typeof deps?.callModel === 'function'
    ? deps.callModel
    : (task, prompt, opts) => defaultCallModel(task, prompt, { ctx: deps?.ctx, ...opts })
}

function casesOf(casesFile) {
  return Array.isArray(casesFile?.cases) ? casesFile.cases.filter(isPlainObject) : []
}

function pagesOf(pagesFile) {
  return Array.isArray(pagesFile?.pages) ? pagesFile.pages.filter(isPlainObject) : []
}

async function projectForGate(projectId, project, log) {
  const raw = await readJson(projectFile(projectId, 'project.json'), null, { log })
  const override = isPlainObject(raw?.policy) ? raw.policy.gateOverride : null
  if (!isPlainObject(override)) return project
  return { ...project, policy: { ...project.policy, gateOverride: override } }
}

/**
 * 生成一份报告，写 reports/<reportId>/report.json 与 report.html。
 * @param {{projectId: string, runId: string, withAi?: boolean, deps?: object}} options
 */
export async function buildReport({ projectId, runId, withAi = false, deps = {} } = {}) {
  const context = isPlainObject(deps) ? deps : {}
  const log = context.log ?? defaultLog
  const project = await getProject(projectId)
  if (!project) throw notFound()
  const run = await getRun(projectId, runId, { log })
  const casesFile = await readCases(projectId)
  const pagesFile = await readDesignPages(projectId)
  const caseById = new Map(casesOf(casesFile).map(item => [textOf(item.id), item]))
  const pages = pagesOf(pagesFile)
  const pageNames = new Map(pages.map(page => [textOf(page.id), textOf(page.name) || textOf(page.route)]))
  const pageOrder = new Map(pages.map((page, index) => [textOf(page.id), index]))

  const rawResults = resultsOf(run)
  const results = {}
  for (const [caseId, result] of Object.entries(rawResults)) {
    results[caseId] = normalizeResult(result)
  }
  const summary = summarizeWithManual(results)
  const pageBuckets = new Map()
  const lists = { failed: newList(), conditional: newList(), notRun: newList() }
  const relaxations = []

  for (const [caseId, result] of Object.entries(results)) {
    const caseDef = caseById.get(caseId)
    const pageId = textOf(caseDef?.pageId) || '__unclassified__'
    const pageName = pageNames.get(pageId) || '未分类'
    if (!pageBuckets.has(pageId)) {
      pageBuckets.set(pageId, {
        pageId, pageName, passed: 0, conditional: 0, failed: 0,
        not_run: 0, skipped: 0, blocked: 0, executed: 0,
      })
    }
    const bucket = pageBuckets.get(pageId)
    bucket[result.status] += 1
    if (result.status === 'passed' || result.status === 'conditional' || result.status === 'failed') {
      bucket.executed += 1
    }

    const target = result.status === 'failed'
      ? lists.failed
      : (result.status === 'conditional' ? lists.conditional : (result.status === 'not_run' ? lists.notRun : null))
    if (!target) continue
    const item = listItemOf(caseId, result, caseDef, pageName)
    target.total += 1
    if (target.items.length < LIST_LIMIT) target.items.push(item)
    if (result.status === 'failed' && item.priority !== 'P2') lists.failed.nonP2 = true
    for (const relaxation of item.relaxations) {
      relaxations.push({ caseId, title: item.title, pageName, ...relaxation })
    }
  }

  const pageStats = [...pageBuckets.values()].sort((left, right) => {
    const leftOrder = pageOrder.has(left.pageId) ? pageOrder.get(left.pageId) : Number.MAX_SAFE_INTEGER
    const rightOrder = pageOrder.has(right.pageId) ? pageOrder.get(right.pageId) : Number.MAX_SAFE_INTEGER
    return leftOrder - rightOrder || left.pageName.localeCompare(right.pageName)
  })

  const latestApitestRun = await readLatestApitestRun(projectId, { log })
  const apitestSummary = isPlainObject(latestApitestRun?.summary) ? latestApitestRun.summary : null
  const gateResult = evaluate(await projectForGate(projectId, project, log), latestApitestRun)
  const gate = { policy: gateResult.policy, state: gateResult.state, reason: gateResult.reason }
  const ruleConclusion = buildRuleConclusion({ project, run, summary: summary.raw, lists })

  let ai = null
  let aiError = ''
  if (withAi === true) {
    try {
      const prompt = buildReportAnalysisPrompt({
        project,
        summary: summary.raw,
        pageStats,
        failures: lists.failed.items,
        relaxations,
        apitestSummary,
      })
      const reply = replyOf(await resolveCallModel(context)('diagnose', prompt, { signal: context.signal }))
      const parsed = parseJsonObject(reply.text)
      let candidate = normalizeAi(parsed, reply.model, ruleConclusion)
      if (numOf(summary.raw.failed) > 0 && hasPublishClaim(candidate)) {
        await log.warn('report', '模型分析出现了与统计矛盾的放行结论，已丢弃', { model: candidate.model })
        candidate = null
        aiError = '模型分析出现了与统计矛盾的放行结论，本次没有采用模型分析。'
      }
      ai = candidate
    } catch (error) {
      if (context.signal?.aborted === true) {
        throw new AppError('INTERNAL', '报告生成已取消。', '请重新发起报告生成。')
      }
      ai = null
      aiError = `模型分析没有生成：${describeError(error)}`
      await log.warn('report', '报告模型分析失败，已跳过', { error: describeError(error) })
    }
  }

  const date = nowDateOf(context)
  const reportId = await newReportId(projectId, date)
  const requirementCoverage = await requirementCoverageOf(projectId, casesFile?.cases, { log, results })
  const basis = await readBasis(projectId, { log })
  const report = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    id: reportId,
    projectId,
    project: {
      name: textOf(project.name),
      target: {
        frontendUrl: textOf(project.target?.frontendUrl),
        backendUrl: textOf(project.target?.backendUrl),
      },
    },
    run: {
      id: textOf(run.id) || textOf(runId),
      startedAt: textOf(run.startedAt),
      finishedAt: textOf(run.finishedAt),
      casesVersion: numOf(run.casesVersion),
      status: textOf(run.status),
    },
    generatedAt: date.toISOString(),
    withAi: withAi === true,
    summary,
    pageStats,
    lists,
    relaxations,
    apitestSummary,
    gate,
    ruleConclusion,
    requirementCoverage,
    basis,
    ai,
  }
  if (aiError) report.aiError = aiError

  const reportDir = await reportDirOf(projectId, reportId)
  await mkdir(reportDir, { recursive: true })
  await writeJson(join(reportDir, 'report.json'), report, { log })
  const evidence = await collectInlineEvidence(projectId, report.run.id, {
    maxTotalBytes: MAX_INLINE_EVIDENCE_BYTES,
    log,
    stateDir: context.stateDir,
  })
  const html = renderReportHtml(report, {
    inlineEvidence: evidence.files,
    omittedEvidence: evidence.omitted,
  })
  await writeFile(join(reportDir, 'report.html'), html, 'utf8')
  if (typeof context.ctl?.progress === 'function') context.ctl.progress(1, reportId)
  if (typeof context.ctl?.setResultRef === 'function') context.ctl.setResultRef(`reports/${reportId}`)
  return report
}

/** ReportSummary：报告列表用，只读 report.json 里的汇总字段。 */
export function readReportSummary(report, fallbackId = '') {
  const raw = isPlainObject(report?.summary?.raw) ? report.summary.raw : {}
  return {
    id: textOf(report?.id) || fallbackId,
    runId: textOf(report?.run?.id),
    generatedAt: textOf(report?.generatedAt),
    passRate: Number.isFinite(raw.passRate) ? raw.passRate : null,
    executed: numOf(raw.executed),
    failed: numOf(raw.failed),
    withAi: report?.withAi === true,
    requirementCoverage: report?.requirementCoverage
      ? { sourceName: textOf(report.requirementCoverage.sourceName), total: numOf(report.requirementCoverage.total), covered: numOf(report.requirementCoverage.covered) }
      : null,
  }
}

/** 列出项目下全部报告，按 generatedAt 倒序（同一时间按编号倒序）。 */
export async function listReports(projectId, options = {}) {
  const log = options.log ?? defaultLog
  const dir = await reportsDirOf(projectId)
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    await log.err('report', `读取报告目录失败：${dir}`, { error: describeError(error) })
    throw error
  }
  const list = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const report = await readJson(join(dir, entry.name, 'report.json'), null, { log })
    if (!isPlainObject(report)) continue
    list.push(readReportSummary(report, entry.name))
  }
  list.sort((left, right) => (
    right.generatedAt.localeCompare(left.generatedAt) || right.id.localeCompare(left.id)
  ))
  return list
}

/** 读取一份报告的 report.json；不存在时 NOT_FOUND。 */
export async function getReport(projectId, reportId, options = {}) {
  const log = options.log ?? defaultLog
  const id = textOf(reportId).trim()
  if (!REPORT_ID_PATTERN.test(id)) {
    throw notFound('报告不存在。', '请刷新报告列表后重试。')
  }
  const report = await readJson(join(await reportDirOf(projectId, id), 'report.json'), null, { log })
  if (!isPlainObject(report)) {
    throw notFound('报告不存在。', '请先完成一次报告生成，或刷新报告列表后重试。')
  }
  return report
}

/** 路由登记：report.generate（任务）、report.list、report.get。 */
export function reportHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  const queueOf = typeof deps.queueOf === 'function'
    ? deps.queueOf
    : (deps.queue ? async () => deps.queue : async () => (await import('../tasks/queue.mjs')).taskQueue)
  const runDeps = {
    log,
    ctx: deps.ctx,
    stateDir: deps.stateDir,
    now: deps.now,
    callModel: deps.callModel,
    model: deps.model,
  }

  return {
    'report.generate': {
      kind: 'task',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        runId: { type: 'string', min: 1, max: 64 },
        withAi: { type: 'bool', optional: true },
      },
      async handler({ projectId, runId, withAi }) {
        const project = await getProject(projectId)
        if (!project) throw notFound()
        // 需求覆盖门禁：项目里配了 review.coverageMin 才会拦，默认 0 不改变现有行为。
        await assertCoverage(projectId, project, { log })
        // 提前校验运行记录：不存在时直接报错，不创建后台任务。
        const run = await getRun(projectId, runId, { log })
        const queue = await queueOf()
        return await queue.submit({
          projectId,
          kind: 'report.generate',
          label: '生成报告',
          total: 1,
          run: ctl => buildReport({
            projectId,
            runId: textOf(run.id) || textOf(runId),
            withAi: withAi === true,
            deps: { ...runDeps, ctl, signal: ctl.signal },
          }),
        })
      },
    },
    'report.list': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        if (!(await getProject(projectId))) throw notFound()
        return await listReports(projectId, { log })
      },
    },
    'report.get': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        reportId: { type: 'string', min: 1, max: 64 },
      },
      async handler({ projectId, reportId }) {
        return await getReport(projectId, reportId, { log })
      },
    },
  }
}
