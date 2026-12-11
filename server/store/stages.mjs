// 项目数据读取与阶段状态计算（说明书 5.3 / 8.2 / T08）。
// 每次读取项目时重新计算阶段状态，结果只用于返回给调用方，不写回 project.json。
import { existsSync } from 'node:fs'
import { appendFile, lstat, readFile, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { currentMode, modeDir, modeFile, reportsDirOf } from './mode-paths.mjs'
import { readJson, writeJson } from './json-file.mjs'

/** project.json 的数据版本号，用于写入 pages/cases 时补齐顶部字段 */
const SCHEMA_VERSION = 2

/** 阶段顺序：配置、用例、接口、评审、报告 */
export const STAGE_KEYS = Object.freeze(['config', 'design', 'apitest', 'review', 'report'])
/** 阶段状态（第 2.1 节 StageStatus） */
export const STAGE_STATUSES = Object.freeze(['locked', 'todo', 'in_progress', 'done', 'stale'])
/** 没有项目数据时传给 computeStages 的空结构 */
export const EMPTY_PROJECT_DATA = Object.freeze({
  pages: null,
  cases: null,
  catalog: null,
  apitestRun: null,
  reviewRun: null,
  apitestRunCount: 0,
  reviewRunCount: 0,
  reports: Object.freeze([]),
})

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function arrayOf(value) {
  return Array.isArray(value) ? value : []
}

function timeOf(value) {
  if (typeof value !== 'string' || !value) return Number.NaN
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : Number.NaN
}

function numberOr(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

/** 只接受 http / https 地址 */
export function isHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function sourceValid(project) {
  const source = project?.source
  if (!source || typeof source !== 'object') return false
  const path = typeof source.path === 'string' ? source.path : ''
  if (!path) return false
  if (source.kind === 'dir') return isAbsolute(path)
  return source.kind === 'zip'
}

/** 配置阶段：名称、源码、前端地址都有效才算完成。 */
function configStatus(project) {
  const name = typeof project?.name === 'string' ? project.name.trim() : ''
  const named = name.length > 0 && [...name].length <= 40
  const frontOk = isHttpUrl(project?.target?.frontendUrl)
  return named && sourceValid(project) && frontOk ? 'done' : 'todo'
}

function designStatus(config, data) {
  if (config !== 'done') return 'locked'
  const pages = arrayOf(data?.pages?.pages)
  const casesFile = data?.cases
  const cases = arrayOf(casesFile?.cases)
  if (pages.length === 0 && cases.length === 0) return 'todo'
  const version = numberOr(casesFile?.version, 0)
  const confirmed = numberOr(casesFile?.confirmedVersion, 0)
  if (confirmed > 0 && version === confirmed) return 'done'
  if (confirmed > 0 && version > confirmed) return 'stale'
  return 'in_progress'
}

function apitestStatus(project, config, data) {
  const backendUrl = project?.target?.backendUrl
  if (config !== 'done' || typeof backendUrl !== 'string' || !backendUrl.trim()) return 'locked'
  const catalog = data?.catalog
  if (!catalog || typeof catalog !== 'object') return 'todo'
  const run = data?.apitestRun
  if (!run || typeof run !== 'object') return 'in_progress'
  const scannedAt = timeOf(catalog.scannedAt)
  const runStartedAt = timeOf(run.startedAt)
  if (Number.isFinite(scannedAt) && Number.isFinite(runStartedAt) && scannedAt > runStartedAt) return 'stale'
  return 'done'
}

function executedCount(run) {
  const value = Number(run?.summary?.executed)
  if (Number.isFinite(value)) return Math.max(0, value)
  const results = run?.results && typeof run.results === 'object' ? Object.values(run.results) : []
  return results.filter(item => ['passed', 'conditional', 'failed'].includes(item?.status)).length
}

function reviewCoverage(run, casesFile) {
  const included = arrayOf(casesFile?.cases).filter(item => item && item.included === true)
  if (included.length === 0) return false
  const results = run?.results && typeof run.results === 'object' ? run.results : null
  if (results) {
    return included.every(item => {
      const result = results[item.id]
      return Boolean(result) && typeof result.status === 'string'
        && result.status !== 'not_run' && result.status !== 'running'
    })
  }
  return executedCount(run) >= included.length
}

function reviewStatus(project, design, data) {
  const confirmed = numberOr(data?.cases?.confirmedVersion, 0)
  if (confirmed <= 0 || design === 'locked') return 'locked'
  if (data?.gateState === 'blocked') return 'locked'
  const run = data?.reviewRun
  if (!run || typeof run !== 'object') return 'todo'

  let stale = false
  const currentVersion = numberOr(data?.cases?.version, Number.NaN)
  if (Number.isFinite(currentVersion) && Number.isFinite(Number(run.casesVersion))
    && Number(run.casesVersion) !== currentVersion) {
    stale = true
  }
  const runUrl = typeof run.target?.frontendUrl === 'string' ? run.target.frontendUrl : ''
  const currentUrl = typeof project?.target?.frontendUrl === 'string' ? project.target.frontendUrl : ''
  if (runUrl && currentUrl && runUrl !== currentUrl) stale = true
  // 更新项目时会把 review 标记为 stale（例如登录信息变化）；只有更新发生在最近一次运行之后才算。
  const flagged = project?.stages?.review?.status === 'stale'
  const runTime = timeOf(run.finishedAt) || timeOf(run.startedAt)
  const updatedTime = timeOf(project?.updatedAt)
  if (flagged && (!Number.isFinite(runTime) || (Number.isFinite(updatedTime) && updatedTime > runTime))) {
    stale = true
  }
  if (stale) return 'stale'
  return reviewCoverage(run, data?.cases) ? 'done' : 'in_progress'
}

function latestReport(reports) {
  const list = arrayOf(reports)
  if (list.length === 0) return null
  return [...list].sort((left, right) => {
    const leftTime = timeOf(left?.generatedAt)
    const rightTime = timeOf(right?.generatedAt)
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
      return leftTime - rightTime
    }
    const leftId = typeof left?.reportId === 'string' ? left.reportId : ''
    const rightId = typeof right?.reportId === 'string' ? right.reportId : ''
    return leftId < rightId ? -1 : leftId > rightId ? 1 : 0
  }).at(-1)
}

/**
 * 报告记录里的运行编号。
 * report/build.mjs 的列表项用 runId；这里读的是 report.json 原文，运行号在 run.id 里，
 * 两种结构都要认，否则刚生成的报告会被判成「需更新」。
 */
function reportRunIdOf(report) {
  const flat = typeof report?.runId === 'string' ? report.runId.trim() : ''
  if (flat) return flat
  const run = report?.run
  if (run && typeof run === 'object' && typeof run.id === 'string') return run.id.trim()
  return ''
}

function reportStatus(data) {
  const run = data?.reviewRun
  if (!run || typeof run !== 'object' || executedCount(run) <= 0) return 'locked'
  const report = latestReport(data?.reports)
  if (!report) return 'todo'
  return reportRunIdOf(report) === run.id ? 'done' : 'stale'
}

/**
 * 按 8.2 节表格计算五个阶段的状态。
 * project 为 project.json 内容，data 为 getProjectData() 的返回值；返回 { config, design, ... } 每项含 status。
 */
export function computeStages(project, data) {
  const safeData = data ?? EMPTY_PROJECT_DATA
  const config = configStatus(project)
  const design = designStatus(config, safeData)
  return {
    config: { status: config },
    design: { status: design },
    apitest: { status: apitestStatus(project, config, safeData) },
    review: { status: reviewStatus(project, design, safeData) },
    report: { status: reportStatus(safeData) },
  }
}

/** 用计算结果覆盖持久化的 status，保留各阶段的额外字段（confirmedVersion、lastRunId 等）。 */
export function withComputedStages(project, data) {
  const computed = computeStages(project, data)
  const stages = {}
  for (const key of STAGE_KEYS) {
    const base = project?.stages?.[key] && typeof project.stages[key] === 'object' ? project.stages[key] : {}
    stages[key] = { ...base, status: computed[key].status }
  }
  return { ...project, stages }
}

async function listEntries(dir, options) {
  try {
    return await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    await defaultLog.warn('store', `读取项目数据目录失败：${dir}`, { error: describeError(error) })
    return []
  }
}

async function readOptionalJson(file) {
  try {
    return await readJson(file, null, { log: defaultLog })
  } catch (error) {
    await defaultLog.warn('store', `读取项目数据文件失败：${file}`, { error: describeError(error) })
    return null
  }
}

/** 列出 apitest/runs 下最新的运行记录；文件名为 r_ 时间戳，倒序取第一个可读的。 */
async function latestApitestRun(projectId) {
  const dir = projectFile(projectId, 'apitest', 'runs')
  const entries = await listEntries(dir)
  const files = entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => join(dir, entry.name))
    .sort()
    .reverse()
  for (const file of files) {
    const run = await readOptionalJson(file)
    if (run && typeof run === 'object') return { run, count: files.length }
  }
  return { run: null, count: files.length }
}

/** 列出 review/runs 下最新的运行记录；每个运行一个目录，目录内有 run.json。 */
async function latestReviewRun(projectId) {
  const mode = await currentMode(projectId)
  const dir = join(modeDir(projectId, 'review', mode), 'runs')
  const entries = await listEntries(dir)
  const runDirs = entries
    .filter(entry => entry.isDirectory())
    .map(entry => join(dir, entry.name))
    .sort()
    .reverse()
  for (const runDir of runDirs) {
    const run = await readOptionalJson(join(runDir, 'run.json'))
    if (run && typeof run === 'object') return { run, count: runDirs.length }
  }
  return { run: null, count: runDirs.length }
}

/** 读取 reports 下全部 report.json，按 reportId 升序返回。 */
async function listReports(projectId) {
  const dir = await reportsDirOf(projectId)
  const entries = await listEntries(dir)
  const reports = []
  for (const entry of entries.filter(item => item.isDirectory()).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const report = await readOptionalJson(join(dir, entry.name, 'report.json'))
    if (report && typeof report === 'object') reports.push({ ...report, reportId: report.reportId || entry.name })
  }
  return reports
}

/**
 * 读取项目下各阶段的数据。缺失的文件返回 null，缺失的列表返回空数组。
 * 返回 { pages, cases, catalog, apitestRun, reviewRun, apitestRunCount, reviewRunCount, reports }。
 */
export async function getProjectData(projectId) {
  const { casesFileNameOf, readBasis } = await import('./basis.mjs')
  const basis = await readBasis(projectId, {})
  const [pages, cases, catalog, apitest, review, reports] = await Promise.all([
    readOptionalJson(await modeFile(projectId, 'design', 'pages.json', basis.mode)),
    readOptionalJson(await modeFile(projectId, 'design', 'cases.json', basis.mode)),
    readOptionalJson(projectFile(projectId, 'apitest', 'catalog.json')),
    latestApitestRun(projectId),
    latestReviewRun(projectId),
    listReports(projectId),
  ])
  return {
    pages,
    cases,
    catalog,
    apitestRun: apitest.run,
    reviewRun: review.run,
    apitestRunCount: apitest.count,
    reviewRunCount: review.count,
    reports,
  }
}

/** 由已读取的数据统计数量（6.4 节 project.get 的 counts）。 */
export function countsFromData(data) {
  const cases = arrayOf(data?.cases?.cases)
  return {
    pages: arrayOf(data?.pages?.pages).length,
    cases: cases.length,
    includedCases: cases.filter(item => item && item.included === true).length,
    apitestEndpoints: arrayOf(data?.catalog?.endpoints).length,
    reviewRuns: numberOr(data?.reviewRunCount, 0),
    reports: arrayOf(data?.reports).length,
  }
}

/** 读取项目数据后统计数量。 */
export async function projectCounts(projectId) {
  return countsFromData(await getProjectData(projectId))
}

/** 生成 ProjectSummary（6.4 节）。 */
export function summarizeProject(project, data) {
  const view = withComputedStages(project, data)
  const stages = {}
  for (const key of STAGE_KEYS) stages[key] = view.stages[key].status
  const summary = {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt,
    stages,
  }
  const runSummary = data?.reviewRun?.summary
  if (runSummary && typeof runSummary === 'object') {
    const passRate = Number.isFinite(runSummary.passRate) ? runSummary.passRate : null
    summary.lastReview = {
      passRate,
      executed: Math.max(0, numberOr(runSummary.executed, 0)),
      failed: Math.max(0, numberOr(runSummary.failed, 0)),
    }
  }
  const report = latestReport(data?.reports)
  if (report && Number.isFinite(report.passRate)) {
    summary.lastReport = { passRate: report.passRate, reportId: report.reportId || '' }
  }
  return summary
}

/** 读取 design/pages.json；不存在返回 null。 */
export async function readDesignPages(projectId) {
  return await readJson(projectFile(projectId, 'design', 'pages.json'), null, { log: defaultLog })
}

/** 写入 design/pages.json，补充 schemaVersion。 */
export async function saveDesignPages(projectId, pages) {
  const value = { ...(pages && typeof pages === 'object' && !Array.isArray(pages) ? pages : {}), schemaVersion: SCHEMA_VERSION }
  await writeJson(projectFile(projectId, 'design', 'pages.json'), value, { log: defaultLog })
  return value
}

/** 读取 design/cases.json；不存在返回 null。 */
export async function readCases(projectId) {
  return await readJson(projectFile(projectId, 'design', 'cases.json'), null, { log: defaultLog })
}

/** 写入 design/cases.json，补充 schemaVersion。 */
export async function saveCases(projectId, cases) {
  const value = { ...(cases && typeof cases === 'object' && !Array.isArray(cases) ? cases : {}), schemaVersion: SCHEMA_VERSION }
  await writeJson(projectFile(projectId, 'design', 'cases.json'), value, { log: defaultLog })
  return value
}

/** 统计目录内所有普通文件的大小；符号链接只计链接本身，不跟随到项目目录外。 */
export async function directorySize(root) {
  let total = 0
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      if (error && error.code === 'ENOENT') continue
      await defaultLog.warn('store', `统计目录大小时读取失败：${dir}`, { error: describeError(error) })
      continue
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        stack.push(full)
        continue
      }
      try {
        const info = await lstat(full)
        total += info.size
      } catch (error) {
        if (error && error.code === 'ENOENT') continue
        await defaultLog.warn('store', `统计文件大小时读取失败：${full}`, { error: describeError(error) })
      }
    }
  }
  return total
}

// 项目历史的追加按进程内串行执行，避免多行交错。
let historyChain = Promise.resolve()

function enqueueHistory(task) {
  const result = historyChain.then(task)
  historyChain = result.then(() => undefined, () => undefined)
  return result
}

/** 追加一条项目历史；失败只记 err，不让主操作失败。 */
export async function appendHistory(projectId, type, summary) {
  const file = projectFile(projectId, 'history.jsonl')
  const line = `${JSON.stringify({ at: new Date().toISOString(), type: String(type || ''), summary: String(summary || '') })}\n`
  try {
    await enqueueHistory(() => appendFile(file, line, { encoding: 'utf8', flag: 'a' }))
  } catch (error) {
    await defaultLog.err('store', `写项目历史失败：${file}`, { error: describeError(error) })
  }
}

/** 读取项目历史，倒序返回最近 limit 条。 */
export async function readHistory(projectId, limit = 50) {
  const file = projectFile(projectId, 'history.jsonl')
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    throw error
  }
  const entries = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      const item = JSON.parse(line)
      if (item && typeof item === 'object') {
        entries.push({
          at: typeof item.at === 'string' ? item.at : '',
          type: typeof item.type === 'string' ? item.type : '',
          summary: typeof item.summary === 'string' ? item.summary : '',
        })
      }
    } catch (error) {
      await defaultLog.warn('store', `跳过损坏的项目历史行：${file}`, { error: describeError(error) })
    }
  }
  const size = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 500) : 50
  return entries.slice(-size).reverse()
}

/** 目录浏览（fs.browse）：只列目录，跳过以 $ 开头和 System Volume Information。 */
export async function browseDirectories(rawPath) {
  const input = typeof rawPath === 'string' && rawPath.trim() ? rawPath.trim() : homedir()
  const current = resolve(input)
  let info
  try {
    info = await stat(current)
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      throw new AppError('BAD_INPUT', '目录不存在。', '请选择一个存在的文件夹。')
    }
    throw error
  }
  if (!info.isDirectory()) {
    throw new AppError('BAD_INPUT', '路径不是文件夹。', '请选择一个文件夹，而不是单个文件。')
  }
  let entries
  try {
    entries = await readdir(current, { withFileTypes: true })
  } catch (error) {
    throw new AppError('BAD_INPUT', '无法读取该目录。', '请检查访问权限，或换一个文件夹。')
  }
  const dirs = entries
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('$') && entry.name !== 'System Volume Information')
    .map(entry => ({ name: entry.name, path: join(current, entry.name) }))
    .sort((left, right) => left.name.localeCompare(right.name))
  const parentPath = dirname(current)
  return {
    current,
    parent: parentPath === current ? null : parentPath,
    roots: windowsRoots(),
    dirs,
  }
}

/** 可用磁盘根目录：Windows 检测 A～Z 全部盘符，其他系统为根目录。 */
function windowsRoots() {
  if (process.platform !== 'win32') return ['/']
  const roots = []
  for (let code = 65; code <= 90; code += 1) {
    const root = `${String.fromCharCode(code)}:\\`
    if (existsSync(root)) roots.push(root)
  }
  return roots
}
