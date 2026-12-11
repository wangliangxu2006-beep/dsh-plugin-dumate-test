// 评审执行与判定（说明书 5.3.7 / 6.4 / 8.4.5 / T22）。
// 每条用例单独启动一个录制器进程，按 settings.review.concurrency 并发；单条超时或崩溃只把该条标 not_run。
// 只记录录制器真实交回的结果，没有结果绝不写 passed（R2）；错误一律转成用户可见的结论或抛 AppError（R3）。
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { currentMode, modeDir } from '../store/mode-paths.mjs'
import { readJson, updateJson, writeJson } from '../store/json-file.mjs'
import { appendHistory, getProject } from '../store/projects.mjs'
import { taskQueue as defaultTaskQueue } from '../tasks/queue.mjs'
import { precheck } from './precheck.mjs'
import { runRecorderProcess } from './recorder.mjs'
import {
  MANUAL_STATUSES,
  judge,
  summarize,
  summarizeWithManual,
} from './verdict.mjs'

/** 运行记录版本号 */
export const RUN_SCHEMA_VERSION = 2
/** 运行编号格式：r_ + UTC 时间戳 + 4 位随机 */
export const RUN_ID_PATTERN = /^r_[0-9]{8}T[0-9]{6}_[a-f0-9]{4}$/
/** 并发范围（settings.review.concurrency，1～4） */
export const REVIEW_CONCURRENCY_MIN = 1
export const REVIEW_CONCURRENCY_MAX = 4
/** 录制器超时在 policy.reviewTimeoutSec 之上额外留的缓冲（秒） */
export const REVIEW_TIMEOUT_BUFFER_SEC = 30
/** 取消后的统一文案 */
export const CANCELLED_ERROR = '任务已取消，未执行'
/** 服务重启恢复时的统一文案 */
export const RECOVERED_ERROR = '服务重启，本条未执行'
/** run.json 的顶层目录（相对项目目录） */
const STATUS_LABELS = Object.freeze({
  passed: '通过',
  conditional: '有条件通过',
  failed: '失败',
  not_run: '未执行',
  skipped: '跳过',
})

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function countOf(value) {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

function nowIsoOf(deps) {
  const value = typeof deps?.now === 'function' ? deps.now() : new Date()
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

function notFound(message = '项目不存在。', hint = '请刷新项目列表后重试。') {
  return new AppError('NOT_FOUND', message, hint)
}

function badInput(message, hint) {
  return new AppError('BAD_INPUT', message, hint)
}

/** UTC 时间戳：YYYYMMDDTHHMMSS */
function formatUtcStamp(date) {
  const day = `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`
  return `${day}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}`
}

// 运行目录按模式分流：PRD 模式的运行记录在 review/prd/runs/，与源码模式互不可见。
async function runDirOf(projectId, runId) {
  return join(modeDir(projectId, 'review', await currentMode(projectId)), 'runs', runId)
}

async function runFileOf(projectId, runId) {
  return join(await runDirOf(projectId, runId), 'run.json')
}

/** 生成不与磁盘已有目录冲突的运行编号。 */
async function newRunId(projectId, date) {
  const stamp = formatUtcStamp(date)
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const id = `r_${stamp}_${randomBytes(2).toString('hex')}`
    if (!existsSync(await runDirOf(projectId, id))) return id
  }
  throw new AppError('INTERNAL', '无法生成评审运行编号。', '请重试；如果反复出现，请把日志文件提供给开发者。')
}

function resultOf(status, extra = {}) {
  return {
    status,
    durationMs: 0,
    steps: [],
    error: '',
    video: '',
    log: '',
    manualVerdict: null,
    attempts: 0,
    ...extra,
  }
}

/** 从 meta.kind 得到该条用例的错误文案；判定失败只影响这一条。 */
function failureError(meta, timeoutSec) {
  const kind = textOf(meta?.kind)
  if (kind === 'timeout') return `执行超时（超过 ${timeoutSec} 秒）`
  if (kind === 'crash') {
    const detail = textOf(meta?.detail).trim()
    return `执行器异常：${detail || '原因未知'}`
  }
  if (kind === 'cancelled') return CANCELLED_ERROR
  return '执行器没有返回结果（可能超时或崩溃），本条未执行'
}

/** 把一次录制器结果整理成 5.3.7 节的结果结构；judge 决定结论，绝不预置通过。 */
function buildResult(caseDef, outcome, attempts, timeoutSec) {
  const source = isPlainObject(outcome?.result) ? outcome.result : null
  const metaKind = textOf(outcome?.meta?.kind)
  const judged = metaKind === 'ok' || metaKind === ''
    ? judge(caseDef, source)
    : { status: 'not_run', error: failureError(outcome?.meta, timeoutSec) }
  return {
    status: judged.status,
    durationMs: countOf(source?.durationMs),
    steps: Array.isArray(source?.steps) ? source.steps : [],
    error: textOf(judged.error),
    video: textOf(source?.video),
    log: textOf(source?.log),
    manualVerdict: null,
    attempts,
  }
}

function isCancelled(ctl, signal) {
  if (signal?.aborted === true) return true
  if (typeof ctl?.isCancelled === 'function') return ctl.isCancelled() === true
  return false
}

/** 读取并规范化并发数：默认 2，超出 1～4 时按边界截断。 */
function concurrencyOf(settings) {
  const value = settings?.review?.concurrency
  if (!Number.isFinite(value)) return 2
  return clamp(Math.round(value), REVIEW_CONCURRENCY_MIN, REVIEW_CONCURRENCY_MAX)
}

async function loadSettings(deps) {
  // 注入的设置对象必须带 review 段；模块命名空间或空对象一律回落到 settings.json。
  if (isPlainObject(deps?.settings) && isPlainObject(deps.settings.review)) return deps.settings
  const module = await import('../store/settings.mjs')
  return await module.readSettings({ log: deps?.log })
}

/** 读取全部运行记录，用于“默认最近一次”。 */
async function listRunRecords(projectId, log) {
  const dir = join(modeDir(projectId, 'review', await currentMode(projectId)), 'runs')
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    await log.err('review', `读取评审运行目录失败：${dir}`, { error: describeError(error) })
    throw error
  }
  const records = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const record = await readJson(join(dir, entry.name, 'run.json'), null, { log })
    if (isPlainObject(record)) records.push(record)
  }
  return records
}

function isNewerRun(candidate, current) {
  const left = textOf(candidate?.startedAt)
  const right = textOf(current?.startedAt)
  if (left !== right) return left > right
  return textOf(candidate?.id) > textOf(current?.id)
}

/**
 * 执行一次评审（后台任务 run）。
 * 前置检查 → 写初始 run.json → 并发逐条执行 → 每条立即判定写盘 → 汇总、更新阶段、写历史。
 * 返回 { status }：succeeded / partial / cancelled。
 */
export async function runReview({ projectId, caseIds, deps, ctl } = {}) {
  const runDeps = isPlainObject(deps) ? deps : {}
  const log = runDeps.log ?? defaultLog
  const signal = ctl?.signal ?? runDeps.signal ?? null
  const settings = await loadSettings(runDeps)
  const context = await precheck(projectId, { caseIds, deps: { ...runDeps, signal } })
  const { project, casesFile, stepsFile, includedCaseIds } = context

  const policy = isPlainObject(project.policy) ? project.policy : {}
  const reviewTimeoutSec = Number.isFinite(policy.reviewTimeoutSec)
    ? clamp(Math.round(policy.reviewTimeoutSec), 5, 600)
    : 60
  const timeoutSec = reviewTimeoutSec + REVIEW_TIMEOUT_BUFFER_SEC
  const timeoutMs = timeoutSec * 1000
  const retries = Number.isFinite(policy.retries) ? clamp(Math.round(policy.retries), 0, 3) : 1
  const concurrency = concurrencyOf(settings)
  const recorder = typeof runDeps.recorder === 'function' ? runDeps.recorder : runRecorderProcess

  const startedAt = nowIsoOf(runDeps)
  const runId = await newRunId(projectId, new Date(startedAt))
  const runDir = await runDirOf(projectId, runId)
  const runFile = join(runDir, 'run.json')
  const targetIds = [...includedCaseIds]
  const targetSet = new Set(targetIds)
  const allCases = Array.isArray(casesFile.cases) ? casesFile.cases.filter(isPlainObject) : []
  const caseById = new Map(allCases.map(item => [item.id, item]))
  const stepItems = isPlainObject(stepsFile.items) ? stepsFile.items : {}

  let prevResults = null; let prevRunId = ''
  if (allCases.some(item => item.included === true && !targetSet.has(item.id))) {
    try {
      const prev = await getRun(projectId, '', { log })
      if (prev && countOf(prev.casesVersion) === countOf(casesFile.version) && isPlainObject(prev.results)) {
        prevResults = prev.results; prevRunId = textOf(prev.id)
      }
    } catch (error) { await log.debug('review', `局部重跑未找到可继承的旧运行记录：${describeError(error)}`) }
  }
  const results = {}
  for (const caseId of targetIds) results[caseId] = resultOf('running')
  for (const item of allCases) {
    if (targetSet.has(item.id)) continue
    if (item.included === true && prevResults && isPlainObject(prevResults[item.id])) {
      results[item.id] = prevResults[item.id]
      const srcEv = prevRunId ? join(await runDirOf(projectId, prevRunId), 'evidence', item.id) : ''
      if (srcEv && existsSync(srcEv)) {
        try { await cp(srcEv, join(runDir, 'evidence', item.id), { recursive: true, force: true }) } catch (err) { await log.debug('review', `复制继承证据失败：${describeError(err)}`) }
      }
    // 跳过分两种：前端按文案分“未选中本次运行 / 已排除”，统一写“未纳入评审”会被误读成执行失败
    } else { results[item.id] = resultOf('skipped', { reason: item.included === true ? '未选中本次运行' : '用例已排除（未纳入评审范围）' }) }
  }

  const initialRecord = {
    schemaVersion: RUN_SCHEMA_VERSION,
    id: runId,
    projectId,
    startedAt,
    finishedAt: '',
    status: 'running',
    target: {
      frontendUrl: textOf(project.target?.frontendUrl),
      reachable: true,
    },
    casesVersion: countOf(casesFile.version),
    summary: summarize(results),
    results,
  }
  await writeJson(runFile, initialRecord, { log })

  const pending = [...targetIds]
  let done = 0
  let cancelled = isCancelled(ctl, signal)

  /** 每条完成立即写盘并更新任务进度；写盘失败直接抛出，不静默继续。 */
  async function commitResult(caseId, value) {
    await updateJson(runFile, null, current => {
      if (!isPlainObject(current)) throw notFound('运行记录不存在。', '请重新发起评审。')
      const nextResults = { ...(isPlainObject(current.results) ? current.results : {}) }
      nextResults[caseId] = value
      return { ...current, results: nextResults, summary: summarize(nextResults) }
    }, { log })
    if (typeof ctl?.progress === 'function') {
      const title = textOf(caseById.get(caseId)?.title)
      ctl.progress(done, `${caseId} ${title}`.trim())
    }
    if (typeof ctl?.log === 'function') {
      ctl.log(`${caseId} ${STATUS_LABELS[value.status] || value.status}`)
    }
  }

  /** 执行一条用例；只在超时/崩溃时按 retries 重试，断言失败不重试。 */
  async function runOneCase(caseId) {
    const caseDef = caseById.get(caseId) ?? { id: caseId, title: '' }
    // 校验没通过的步骤不执行：执行它只会产出一条注定失败的假结果。
    const entry = stepItems[caseId]
    const steps = Array.isArray(entry?.steps) && entry?.validation?.ok !== false ? entry.steps : []
    const evidenceDir = join(runDir, 'evidence', caseId)
    let attempts = 0
    let outcome = null
    for (;;) {
      if (isCancelled(ctl, signal)) {
        outcome = { result: null, meta: { kind: 'cancelled' } }
        break
      }
      attempts += 1
      try {
        outcome = await recorder({ project, caseDef, steps, evidenceDir, timeoutMs, signal, attempt: attempts })
      } catch (error) {
        await log.warn('review', `用例 ${caseId} 的录制器调用失败`, { error: describeError(error) })
        outcome = { result: null, meta: { kind: 'crash', detail: describeError(error) } }
      }
      const kind = textOf(outcome?.meta?.kind)
      const retryable = kind === 'timeout' || kind === 'crash'
      if (!retryable || attempts - 1 >= retries || isCancelled(ctl, signal)) break
      await log.warn('review', `用例 ${caseId} 第 ${attempts} 次执行失败，准备重试`, { kind })
    }

    const kind = textOf(outcome?.meta?.kind)
    // 取消优先：任务已取消时，在途用例一律记“未执行”，不把这次超时/崩溃当成结论。
    if (kind === 'cancelled' || isCancelled(ctl, signal)) {
      return {
        value: resultOf('not_run', { error: CANCELLED_ERROR, attempts }),
        stop: true,
      }
    }
    if (kind === 'timeout' || kind === 'crash' || kind === 'invalid_output') {
      const error = failureError(outcome.meta, timeoutSec)
      return {
        value: resultOf('not_run', { steps: [], error, attempts }),
        stop: false,
      }
    }
    return { value: buildResult(caseDef, outcome, attempts, timeoutSec), stop: false }
  }

  async function worker() {
    for (;;) {
      if (isCancelled(ctl, signal)) {
        cancelled = true
        return
      }
      const caseId = pending.shift()
      if (!caseId) return
      const outcome = await runOneCase(caseId)
      done += 1
      await commitResult(caseId, outcome.value)
      if (outcome.stop) {
        cancelled = true
        return
      }
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, pending.length))
  await Promise.all(Array.from({ length: workerCount }, () => worker()))

  if (cancelled || isCancelled(ctl, signal)) {
    cancelled = true
    await updateJson(runFile, null, current => {
      if (!isPlainObject(current)) throw notFound('运行记录不存在。', '请重新发起评审。')
      const nextResults = { ...(isPlainObject(current.results) ? current.results : {}) }
      for (const [caseId, value] of Object.entries(nextResults)) {
        if (value?.status !== 'running') continue
        nextResults[caseId] = resultOf('not_run', { error: CANCELLED_ERROR })
      }
      return { ...current, results: nextResults, summary: summarize(nextResults) }
    }, { log })
  }

  const finishedAt = nowIsoOf(runDeps)
  const finalRecord = await updateJson(runFile, null, current => {
    if (!isPlainObject(current)) throw notFound('运行记录不存在。', '请重新发起评审。')
    const summary = summarize(current.results)
    const runStatus = cancelled
      ? 'cancelled'
      : (summary.failed > 0 || summary.not_run > 0 ? 'partial' : 'succeeded')
    return { ...current, finishedAt, status: runStatus, summary }
  }, { log })
  const summary = finalRecord.summary

  // 更新阶段状态：只改 lastRunId 与 status，其余字段保留。
  await updateJson(projectFile(projectId, 'project.json'), null, current => {
    if (!isPlainObject(current)) throw notFound()
    const stages = isPlainObject(current.stages) ? current.stages : {}
    const review = isPlainObject(stages.review) ? stages.review : {}
    const stageStatus = summary.failed > 0 || summary.not_run > 0 ? 'in_progress' : 'done'
    return {
      ...current,
      stages: { ...stages, review: { ...review, status: stageStatus, lastRunId: runId } },
    }
  }, { log })

  await appendHistory(
    projectId,
    'review.run',
    `评审执行 · 通过 ${summary.passed} / 有条件 ${summary.conditional} / 失败 ${summary.failed} / 未执行 ${summary.not_run}`,
  )
  if (typeof ctl?.setResultRef === 'function') ctl.setResultRef(`review/runs/${runId}`)
  return { status: finalRecord.status }
}

/** 读取一次运行记录；不传 runId 时取 startedAt 最新的一次。 */
export async function getRun(projectId, runId, options = {}) {
  const log = options.log ?? defaultLog
  if (!(await getProject(projectId))) throw notFound()
  if (runId !== undefined && runId !== null && runId !== '') {
    const id = textOf(runId)
    if (!RUN_ID_PATTERN.test(id)) throw notFound('运行记录不存在。', '请刷新评审记录后重试。')
    const record = await readJson(await runFileOf(projectId, id), null, { log })
    if (!isPlainObject(record)) throw notFound('运行记录不存在。', '请先完成一次评审后再查看。')
    return record
  }
  const records = await listRunRecords(projectId, log)
  if (records.length === 0) throw notFound('还没有评审运行记录。', '请先执行一次评审。')
  let latest = records[0]
  for (const record of records.slice(1)) {
    if (isNewerRun(record, latest)) latest = record
  }
  return latest
}

/**
 * 人工改判：只写 manualVerdict，不改原 status（5.3.7 / T22 第 8 条）。
 * 返回该条结果，并同时给出原始统计与含人工改判统计。
 */
export async function setManualVerdict({ projectId, runId, caseId, status, reason, deps } = {}) {
  const log = deps?.log ?? defaultLog
  const id = textOf(runId)
  const targetCaseId = textOf(caseId)
  const verdict = textOf(status)
  const trimmed = textOf(reason).trim()
  const length = [...trimmed].length
  if (!id) throw badInput('缺少运行编号。', '请刷新评审记录后重试。')
  if (!targetCaseId) throw badInput('缺少用例编号。', '请刷新评审记录后重试。')
  if (!RUN_ID_PATTERN.test(id)) throw notFound('运行记录不存在。', '请刷新评审记录后重试。')
  if (!MANUAL_STATUSES.includes(verdict)) {
    throw badInput('改判结果只能是 passed、conditional 或 failed。', '请重新选择改判结果。')
  }
  if (length < 1 || length > 500) {
    throw badInput('请填写 1～500 字的改判理由。', '改判理由会显示在报告里。')
  }
  if (!(await getProject(projectId))) throw notFound()

  const updated = await updateJson(await runFileOf(projectId, id), null, current => {
    if (!isPlainObject(current)) throw notFound('运行记录不存在。', '请先完成一次评审后再改判。')
    const results = isPlainObject(current.results) ? current.results : {}
    const result = results[targetCaseId]
    if (!isPlainObject(result)) throw notFound('这次运行里没有该用例的结果。', '请刷新评审记录后重试。')
    return {
      ...current,
      results: {
        ...results,
        [targetCaseId]: {
          ...result,
          manualVerdict: { status: verdict, reason: trimmed, at: new Date().toISOString() },
        },
      },
    }
  }, { log })

  const result = updated.results[targetCaseId]
  const withManual = summarizeWithManual(updated.results)
  return { ...result, summary: { raw: withManual.raw, adjusted: withManual.adjusted } }
}

/** 服务重启恢复：把 run.json 里仍在 running 的用例改成 not_run，并重算 summary。 */
async function recoverRun(task) {
  const projectId = textOf(task?.projectId)
  const resultRef = textOf(task?.resultRef)
  const prefix = 'review/runs/'
  if (!projectId || !resultRef.startsWith(prefix)) {
    await defaultLog.warn('review', '重启恢复时运行记录引用不完整，跳过', {
      taskId: textOf(task?.id),
      resultRef,
    })
    return
  }
  const runId = resultRef.slice(prefix.length)
  if (!RUN_ID_PATTERN.test(runId)) {
    await defaultLog.warn('review', '重启恢复时运行编号不合法，跳过', { taskId: textOf(task?.id), runId })
    return
  }
  const runFile = await runFileOf(projectId, runId)
  const exists = await readJson(runFile, null, { log: defaultLog })
  if (!isPlainObject(exists)) {
    await defaultLog.warn('review', '重启恢复时找不到运行记录，跳过', { runId })
    return
  }
  await updateJson(runFile, null, current => {
    if (!isPlainObject(current)) throw notFound('运行记录不存在。', '请重新发起评审。')
    const nextResults = { ...(isPlainObject(current.results) ? current.results : {}) }
    for (const [caseId, value] of Object.entries(nextResults)) {
      if (value?.status !== 'running') continue
      nextResults[caseId] = resultOf('not_run', { error: RECOVERED_ERROR })
    }
    const summary = summarize(nextResults)
    return {
      ...current,
      results: nextResults,
      summary,
      finishedAt: current.finishedAt || new Date().toISOString(),
      status: current.status === 'running' ? 'partial' : current.status,
    }
  }, { log: defaultLog })
}

const registeredQueues = new WeakSet()

function registerRecoverFor(queue) {
  if (!queue || registeredQueues.has(queue)) return
  queue.registerRecover('review.run', recoverRun)
  registeredQueues.add(queue)
}

/**
 * 注册 review.run 的重启恢复回调。
 * 路由在提交任务前可再调用一次，覆盖测试或宿主注入的队列实例。
 */
export async function ensureRecoverRegistered(queue) {
  registerRecoverFor(queue ?? (await import('../tasks/queue.mjs')).taskQueue)
}

// 模块加载时立即注册默认队列：宿主在 createRouter 之前就会调用 taskQueue.recover()，
// 只有模块顶层注册才能赶上这次恢复，避免 run.json 一直停在 running。
registerRecoverFor(defaultTaskQueue)

/** review.run / review.getRun / review.setManualVerdict 三个路由处理器。 */
export function reviewHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  const queueOf = typeof deps.queueOf === 'function'
    ? deps.queueOf
    : (deps.queue ? async () => deps.queue : async () => (await import('../tasks/queue.mjs')).taskQueue)
  const runDeps = {
    log,
    stateDir: deps.stateDir,
    now: deps.now,
    fetchImpl: deps.fetchImpl,
    recorder: deps.recorder,
    runtime: deps.runtime,
    settings: deps.settings,
  }

  return {
    'review.run': {
      kind: 'task',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        caseIds: { type: 'array', max: 200, item: { type: 'string', min: 1, max: 64 }, optional: true },
      },
      async handler({ projectId, caseIds }) {
        const ids = Array.isArray(caseIds) ? caseIds : []
        if (!(await getProject(projectId))) throw notFound()
        const context = await precheck(projectId, { caseIds: ids, deps: runDeps })
        const total = context.includedCaseIds.length
        const queue = await queueOf()
        await ensureRecoverRegistered(queue)
        return await queue.submit({
          projectId,
          kind: 'review.run',
          label: `评审执行 · ${total} 条用例`,
          total,
          run: ctl => runReview({
            projectId,
            caseIds: ids,
            deps: { ...runDeps, signal: ctl.signal },
            ctl,
          }),
        })
      },
    },
    'review.getRun': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        runId: { type: 'string', min: 1, max: 64, optional: true },
      },
      async handler({ projectId, runId }) {
        return await getRun(projectId, runId, { log })
      },
    },
    'review.setManualVerdict': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        runId: { type: 'string', min: 1, max: 64 },
        caseId: { type: 'string', min: 1, max: 64 },
        status: { type: 'enum', values: [...MANUAL_STATUSES] },
        reason: { type: 'string', min: 1, max: 500 },
      },
      async handler({ projectId, runId, caseId, status, reason }) {
        return await setManualVerdict({ projectId, runId, caseId, status, reason, deps: { log } })
      },
    },
  }
}
