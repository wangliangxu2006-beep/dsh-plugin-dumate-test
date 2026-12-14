// 9 个 MCP Tool 的实现：全部直接 import ../server 下的既有模块，这里只做参数整理与结果摘要。
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError } from '../server/errors.mjs'
import { log } from '../server/log.mjs'
import { projectFile } from '../server/paths.mjs'
import { listProjects } from '../server/store/projects.mjs'
import {
  STAGE_KEYS,
  countsFromData,
  getProjectData,
  readDesignPages,
  saveDesignPages,
  withComputedStages,
} from '../server/store/stages.mjs'
import { readBasis } from '../server/store/basis.mjs'
import { currentMode, modeDir, modeFile, readModeJsonOptional, reportDirOf } from '../server/store/mode-paths.mjs'
import { readJson } from '../server/store/json-file.mjs'
import { designHandlers, mergeScannedPages, normalizePagesState, scanPages } from '../server/design/page-scan.mjs'
import { walkAndSavePages } from '../server/design/site-walk.mjs'
import { readCases } from '../server/design/cases.mjs'
import { probeRoutes } from '../server/review/probe.mjs'
import { getRun, reviewHandlers } from '../server/review/run.mjs'
import { apitestScanHandler } from '../server/apitest/scan.mjs'
import { runApitest } from '../server/apitest/run.mjs'
import { reportHandlers } from '../server/report/build.mjs'
import {
  MAX_DETAIL_ITEMS,
  inlineQueue,
  latestReviewRun,
  makeCtl,
  optionalString,
  requireProject,
  requireString,
  stateDirOf,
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

function stageStatusesOf(view) {
  const stages = {}
  for (const key of STAGE_KEYS) stages[key] = textOf(view?.stages?.[key]?.status)
  return stages
}

function summaryFieldsOf(summary) {
  const source = summary && typeof summary === 'object' ? summary : {}
  const number = key => (Number.isFinite(Number(source[key])) ? Number(source[key]) : 0)
  return {
    passed: number('passed'),
    conditional: number('conditional'),
    failed: number('failed'),
    skipped: number('skipped'),
    notRun: number('not_run'),
    blocked: number('blocked'),
    executed: number('executed'),
    passRate: Number.isFinite(Number(source.passRate)) ? Number(source.passRate) : null,
  }
}

function latestReportOf(reports) {
  const list = arrayOf(reports).filter(item => item && typeof item === 'object')
  if (list.length === 0) return null
  return [...list].sort((left, right) => (
    textOf(right.generatedAt).localeCompare(textOf(left.generatedAt))
      || textOf(right.reportId || right.id).localeCompare(textOf(left.reportId || left.id))
  ))[0]
}

/** 1. 列出全部项目。 */
export async function listProjectsTool() {
  const projects = await listProjects()
  const items = []
  for (const project of projects) {
    const data = await getProjectData(project.id)
    const view = withComputedStages(project, data)
    const basis = await readBasis(project.id, { log })
    items.push({
      id: project.id,
      name: project.name,
      mode: basis.mode,
      updatedAt: project.updatedAt,
      target: {
        frontendUrl: textOf(project.target?.frontendUrl),
        backendUrl: textOf(project.target?.backendUrl),
      },
      stages: stageStatusesOf(view),
      counts: countsFromData(data),
    })
  }
  return { ok: true, stateDir: stateDirOf(), total: items.length, projects: items }
}

/** 2. 项目概况。 */
export async function getProjectSummaryTool(args) {
  const projectId = requireString(args, 'projectId', '项目 ID')
  const project = await requireProject(projectId)
  const data = await getProjectData(projectId)
  const view = withComputedStages(project, data)
  const basis = await readBasis(projectId, { log })
  const casesFile = data.cases
  const reviewRun = data.reviewRun
  const apitestRun = data.apitestRun
  const report = latestReportOf(data.reports)

  const reviewMode = await currentMode(projectId)
  const reviewRunPath = reviewRun && textOf(reviewRun.id)
    ? join(modeDir(projectId, 'review', reviewMode), 'runs', textOf(reviewRun.id), 'run.json')
    : ''

  const apitestPath = apitestRun && textOf(apitestRun.id)
    ? projectFile(projectId, 'apitest', 'runs', textOf(apitestRun.id) + '.json')
    : ''

  let reportPaths = null
  if (report) {
    const reportId = textOf(report.reportId) || textOf(report.id)
    const dir = reportId ? await reportDirOf(projectId, reportId) : ''
    reportPaths = dir ? { html: join(dir, 'report.html'), json: join(dir, 'report.json') } : null
  }

  return {
    ok: true,
    stateDir: stateDirOf(),
    projectId,
    name: textOf(project.name),
    mode: basis.mode,
    updatedAt: textOf(project.updatedAt),
    stages: stageStatusesOf(view),
    counts: countsFromData(data),
    cases: {
      version: Number(casesFile?.version) || 0,
      confirmedVersion: Number(casesFile?.confirmedVersion) || 0,
      confirmed: (Number(casesFile?.confirmedVersion) || 0) > 0
        && Number(casesFile?.confirmedVersion) === Number(casesFile?.version),
    },
    lastReview: reviewRun
      ? {
        runId: textOf(reviewRun.id),
        startedAt: textOf(reviewRun.startedAt),
        finishedAt: textOf(reviewRun.finishedAt),
        status: textOf(reviewRun.status),
        casesVersion: Number(reviewRun.casesVersion) || 0,
        summary: summaryFieldsOf(reviewRun.summary),
        runPath: reviewRunPath,
      }
      : null,
    lastApitest: apitestRun
      ? {
        runId: textOf(apitestRun.id),
        startedAt: textOf(apitestRun.startedAt),
        finishedAt: textOf(apitestRun.finishedAt),
        status: textOf(apitestRun.status),
        summary: apitestRun.summary && typeof apitestRun.summary === 'object' ? apitestRun.summary : null,
        path: apitestPath,
      }
      : null,
    lastReport: report
      ? {
        reportId: textOf(report.reportId) || textOf(report.id),
        generatedAt: textOf(report.generatedAt),
        passRate: Number.isFinite(Number(report.passRate)) ? Number(report.passRate) : null,
        withAi: report.withAi === true,
        paths: reportPaths,
      }
      : null,
  }
}

/** 3. 页面扫描：code 扫源码，prd 走查线上页面。 */
export async function scanPagesTool(args) {
  const projectId = requireString(args, 'projectId', '项目 ID')
  const project = await requireProject(projectId)
  const basis = await readBasis(projectId, { log })
  const requested = optionalString(args, 'mode')
  const mode = requested === 'prd' || requested === 'code' ? requested : basis.mode
  let warnings = []

  if (mode === basis.mode) {
    // 与桌面端同一个 handler：路径分流、合并手工页面、写盘规则完全一致。
    const queue = inlineQueue('pages')
    const record = await designHandlers({ log, queueOf: async () => queue })['design.scanPages'].handler({ projectId })
    warnings = arrayOf(record?.logs).map(String)
  } else if (mode === 'prd') {
    const walked = await walkAndSavePages({
      file: modeFile(projectId, 'design', 'pages.json', 'prd'),
      frontendUrl: textOf(project?.target?.frontendUrl),
      ctl: makeCtl('pages'),
      log,
    })
    warnings = arrayOf(walked?.warnings).map(String)
  } else {
    const sourceDir = textOf(project?.source?.path)
    if (!sourceDir) {
      throw badInput(
        '项目还没有配置源码目录。',
        '请先在项目配置里选择源码目录，或改用 mode=prd 走查线上页面。',
      )
    }
    const scanned = await scanPages({ sourceDir })
    const previous = await readDesignPages(projectId)
    await saveDesignPages(projectId, {
      schemaVersion: 2,
      scannedAt: new Date().toISOString(),
      truncated: scanned.truncated === true,
      techStack: scanned.techStack,
      pages: mergeScannedPages(normalizePagesState(previous), scanned.pages),
    })
    warnings = arrayOf(scanned.warnings).map(String)
  }

  const pagesFile = await readModeJsonOptional(projectId, 'design', 'pages.json', mode, { log })
  const pages = arrayOf(pagesFile?.pages).map(page => ({
    id: textOf(page?.id),
    name: textOf(page?.name),
    route: textOf(page?.route),
    controls: {
      buttons: arrayOf(page?.controls?.buttons).map(String),
      inputs: arrayOf(page?.controls?.inputs).map(String),
    },
    selected: page?.selected !== false,
  }))

  return {
    ok: true,
    projectId,
    mode,
    total: pages.length,
    pages,
    warnings,
    pagesPath: modeFile(projectId, 'design', 'pages.json', mode),
  }
}

/** 4. 真实浏览器 DOM 探测。 */
export async function probeDomTool(args) {
  const projectId = requireString(args, 'projectId', '项目 ID')
  const project = await requireProject(projectId)
  const routes = stringList(args, 'routes', 'routes', 20)
  if (routes.length === 0) {
    throw badInput('缺少要探测的路由。', '请传入至少一个路由，例如 ["/orders"]。')
  }
  const map = await probeRoutes({ project, routes, deps: { stateDir: stateDirOf(), log } })
  const normalized = routes.map(route => (route.startsWith('/') ? route : '/' + route))
  const items = normalized.map(route => {
    const entry = map.get(route) || map.get(route.replace(/^\//, '')) || {}
    return {
      route,
      ok: entry.ok === true,
      whitelist: arrayOf(entry.whitelist).slice(0, 120).map(String),
      subRoutes: arrayOf(entry.subRoutes).map(String),
      disabledSelectors: arrayOf(entry.disabledSelectors).map(String),
      detail: textOf(entry.detail),
    }
  })
  return {
    ok: true,
    projectId,
    probedAt: new Date().toISOString(),
    total: items.length,
    ready: items.filter(item => item.ok).length,
    routes: items,
  }
}

/** 5. 用例查询。 */
export async function listCasesTool(args) {
  const projectId = requireString(args, 'projectId', '项目 ID')
  await requireProject(projectId)
  const pageId = optionalString(args, 'pageId')
  const priority = optionalString(args, 'priority').toUpperCase()
  const onlyIncluded = args?.onlyIncluded === true
  const file = await readCases(projectId, { log })
  const all = arrayOf(file.cases)
  const matched = all.filter(item => {
    if (!item || typeof item !== 'object') return false
    if (pageId && textOf(item.pageId) !== pageId) return false
    if (priority && textOf(item.priority).toUpperCase() !== priority) return false
    if (onlyIncluded && item.included !== true) return false
    return true
  })
  return {
    ok: true,
    projectId,
    version: Number(file.version) || 0,
    confirmedVersion: Number(file.confirmedVersion) || 0,
    confirmed: (Number(file.confirmedVersion) || 0) > 0
      && Number(file.confirmedVersion) === Number(file.version),
    total: matched.length,
    allCases: all.length,
    limited: matched.length > MAX_DETAIL_ITEMS,
    cases: matched.slice(0, MAX_DETAIL_ITEMS).map(item => ({
      id: textOf(item.id),
      title: textOf(item.title),
      pageId: textOf(item.pageId),
      priority: textOf(item.priority),
      category: textOf(item.category),
      included: item.included === true,
      negative: item.negative === true,
      precondition: textOf(item.precondition),
      steps: arrayOf(item.steps).map(String),
      expected: arrayOf(item.expected).map(String),
    })),
  }
}

function runIdOfRef(ref) {
  const match = /review\/runs\/([A-Za-z0-9_]+)/.exec(textOf(ref))
  return match ? match[1] : ''
}

function firstFailedStep(result) {
  const steps = arrayOf(result?.steps)
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]
    if (!step || typeof step !== 'object') continue
    const error = textOf(step.error)
    if (step.ok !== false && !error) continue
    return {
      index: Number.isFinite(Number(step.stepIndex)) ? Number(step.stepIndex) : index + 1,
      action: textOf(step.action) || textOf(step.kind) || textOf(step.type),
      target: textOf(step.target) || textOf(step.selector),
      error,
    }
  }
  return null
}

/** 6. 评审执行。 */
export async function runReviewTool(args) {
  const projectId = requireString(args, 'projectId', '项目 ID')
  await requireProject(projectId)
  const caseIds = stringList(args, 'caseIds', 'caseIds', 200)
  const queue = inlineQueue('review')
  const record = await reviewHandlers({ log, queueOf: async () => queue, stateDir: stateDirOf() })['review.run']
    .handler({ projectId, caseIds })

  const runId = runIdOfRef(record?.resultRef)
  const run = runId ? await getRun(projectId, runId, { log }) : await latestReviewRun(projectId, log)
  if (!run) {
    throw new AppError('NOT_FOUND', '没有找到评审运行记录。', '请重试；如果反复出现，请把日志文件提供给开发者。')
  }

  const casesFile = await readCases(projectId, { log })
  const pagesFile = await readDesignPages(projectId)
  const caseById = new Map(arrayOf(casesFile.cases).map(item => [textOf(item.id), item]))
  const pageNameById = new Map(arrayOf(pagesFile?.pages).map(page => [textOf(page.id), textOf(page.name)]))
  const reviewMode = await currentMode(projectId)
  const runDir = join(modeDir(projectId, 'review', reviewMode), 'runs', textOf(run.id))
  const evidenceRoot = join(runDir, 'evidence')

  const results = run.results && typeof run.results === 'object' ? run.results : {}
  const issues = []
  for (const [caseId, result] of Object.entries(results)) {
    const status = textOf(result?.status)
    if (status === 'passed' || status === 'running' || status === 'skipped') continue
    const caseDef = caseById.get(caseId)
    const casePageId = textOf(caseDef?.pageId)
    issues.push({
      caseId,
      title: textOf(caseDef?.title) || caseId,
      pageId: casePageId,
      pageName: pageNameById.get(casePageId) || '未分类',
      status: status || 'not_run',
      error: textOf(result?.error),
      failedStep: firstFailedStep(result),
      evidenceDir: join(evidenceRoot, caseId),
      video: textOf(result?.video),
    })
    if (issues.length >= MAX_DETAIL_ITEMS) break
  }

  return {
    ok: true,
    projectId,
    runId: textOf(run.id),
    status: textOf(run.status),
    startedAt: textOf(run.startedAt),
    finishedAt: textOf(run.finishedAt),
    casesVersion: Number(run.casesVersion) || 0,
    summary: summaryFieldsOf(run.summary),
    total: Object.keys(results).length,
    issues,
    limited: issues.length >= MAX_DETAIL_ITEMS,
    logs: arrayOf(record?.logs).slice(-20).map(String),
    runPath: join(runDir, 'run.json'),
    evidenceRoot,
  }
}

async function latestApitestRun(projectId) {
  const dir = projectFile(projectId, 'apitest', 'runs')
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    throw error
  }
  const names = entries.filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => entry.name).sort().reverse()
  for (const name of names) {
    const run = await readJson(join(dir, name), null, { log })
    if (run && typeof run === 'object') return { run, path: join(dir, name) }
  }
  return null
}

/** 7. 接口扫描 + 只读探活。 */
export async function scanAndRunApisTool(args) {
  const projectId = requireString(args, 'projectId', '项目 ID')
  await requireProject(projectId)
  const runReadonly = args?.runReadonly !== false

  const queue = inlineQueue('apitest')
  const record = await apitestScanHandler({ log, queueOf: async () => queue })['apitest.scan']
    .handler({ projectId })
  const catalog = await readJson(projectFile(projectId, 'apitest', 'catalog.json'), null, { log })
  const endpoints = arrayOf(catalog?.endpoints)

  const result = {
    ok: true,
    projectId,
    scan: {
      scannedAt: textOf(catalog?.scannedAt),
      frameworks: arrayOf(catalog?.frameworks).map(String),
      detectedLoginPath: textOf(catalog?.detectedLoginPath),
      truncated: catalog?.truncated === true,
      total: endpoints.length,
      warnings: arrayOf(record?.logs).map(String),
    },
    endpoints: endpoints.slice(0, 200).map(item => ({
      id: textOf(item.id),
      method: textOf(item.method),
      path: textOf(item.path),
      kind: textOf(item.kind),
      file: textOf(item.file),
      line: Number(item.line) || 0,
    })),
    catalogPath: projectFile(projectId, 'apitest', 'catalog.json'),
  }

  if (!runReadonly) {
    result.run = null
    result.note = '已按 runReadonly=false 只扫描接口，没有发出任何请求。'
    return result
  }

  // includeWrite 恒为 false：写请求与 DELETE 只统计，不会真的发出去。
  const ctl = makeCtl('apitest')
  await runApitest({ projectId, includeWrite: false, deps: { log }, ctl })
  const latest = await latestApitestRun(projectId)
  result.run = latest
    ? {
      runId: textOf(latest.run.id),
      status: textOf(latest.run.status),
      startedAt: textOf(latest.run.startedAt),
      finishedAt: textOf(latest.run.finishedAt),
      summary: latest.run.summary && typeof latest.run.summary === 'object' ? latest.run.summary : null,
      path: latest.path,
      results: arrayOf(latest.run.results).slice(0, 200).map(item => ({
        method: textOf(item?.method),
        path: textOf(item?.path),
        status: textOf(item?.status),
        httpStatus: Number(item?.httpStatus) || 0,
        reason: textOf(item?.reason),
      })),
    }
    : null
  return result
}

/** 8. 生成离线报告。 */
export async function buildReportTool(args) {
  const projectId = requireString(args, 'projectId', '项目 ID')
  await requireProject(projectId)
  const run = await latestReviewRun(projectId, log)
  if (!run) {
    throw new AppError('NOT_FOUND', '还没有评审运行记录。', '请先调用 zhice_run_review 完成一次评审。')
  }
  const queue = inlineQueue('report')
  const record = await reportHandlers({ log, queueOf: async () => queue, stateDir: stateDirOf() })['report.generate']
    .handler({ projectId, runId: textOf(run.id), withAi: args?.withAi === true })

  const report = record?.result
  if (!report || typeof report !== 'object' || !textOf(report.id)) {
    throw new AppError('INTERNAL', '报告已生成，但没有取到报告记录。', '请查看日志文件。')
  }
  const dir = await reportDirOf(projectId, textOf(report.id))
  return {
    ok: true,
    projectId,
    reportId: textOf(report.id),
    runId: textOf(report.run?.id),
    generatedAt: textOf(report.generatedAt),
    withAi: report.withAi === true,
    aiSkipped: textOf(report.aiError),
    summary: summaryFieldsOf(report.summary?.raw),
    gate: report.gate && typeof report.gate === 'object' ? report.gate : null,
    paths: { html: join(dir, 'report.html'), json: join(dir, 'report.json') },
  }
}
