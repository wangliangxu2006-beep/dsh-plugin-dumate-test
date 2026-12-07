// 评审门禁（说明书 8.3 / 6.4 / T19）。
// 门禁只看最近一次接口测试：没有已执行结果不能判为通过，放行理由在下一次接口运行时自动失效。
// 本文件只读接口运行记录；除填写放行理由外，不把门禁计算结果写回 project.json。
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError } from './errors.mjs'
import { log as defaultLog } from './log.mjs'
import { projectFile } from './paths.mjs'
import { readJson, updateJson } from './store/json-file.mjs'
import { getProject } from './store/projects.mjs'

/** 门禁策略取值：关闭 / 仅提示 / 严格 */
export const GATE_POLICIES = Object.freeze(['off', 'warn', 'strict'])
/** 放行理由最少字符数（去首尾空白后） */
export const GATE_REASON_MIN = 5
/** 放行理由最多字符数（去首尾空白后） */
export const GATE_REASON_MAX = 200

const RUNS_PARTS = ['apitest', 'runs']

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

function projectNotFound() {
  return new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
}

function badInput(message, hint) {
  return new AppError('BAD_INPUT', message, hint)
}

/** 归一化门禁策略：无法识别时按默认的“仅提示”处理。 */
export function normalizeGatePolicy(value) {
  return GATE_POLICIES.includes(value) ? value : 'warn'
}

/** 运行记录的时间：优先 startedAt，兼容只有 finishedAt 的旧记录。 */
function runTimeOf(run) {
  return textOf(run?.startedAt) || textOf(run?.finishedAt)
}

/** 比较两个运行记录的新旧；时间相同时按运行编号排序，保证结果稳定。 */
function isNewerRun(candidate, current) {
  const left = runTimeOf(candidate)
  const right = runTimeOf(current)
  if (left !== right) return left > right
  return textOf(candidate?.id) > textOf(current?.id)
}

/**
 * 读取项目最近一次接口测试运行记录。
 * 目录不存在返回 null；损坏的 JSON 由 readJson 改名备份并返回 null，这里记 warn 后跳过该文件。
 */
export async function readLatestApitestRun(projectId, options = {}) {
  const logger = options.log ?? defaultLog
  const dir = projectFile(projectId, ...RUNS_PARTS)
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    await logger.err('gate', `读取接口测试运行目录失败：${dir}`, { error: describeError(error) })
    throw error
  }

  let latest = null
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    const file = join(dir, entry.name)
    const run = await readJson(file, null, { log: logger })
    if (!isPlainObject(run)) {
      await logger.warn('gate', `跳过无法读取的接口测试运行记录：${entry.name}`)
      continue
    }
    if (!latest || isNewerRun(run, latest)) latest = run
  }
  return latest
}

function countResultStatuses(results) {
  const counts = { passed: 0, failed: 0, skipped: 0, blocked: 0, notRun: 0 }
  for (const item of results) {
    const status = textOf(item?.status)
    if (status === 'not_run') counts.notRun += 1
    else if (status === 'passed' || status === 'failed' || status === 'skipped' || status === 'blocked') {
      counts[status] += 1
    }
  }
  return counts
}

/**
 * 汇总运行记录：优先使用记录里的 summary，缺失字段回落到逐条结果统计。
 * summary 的未执行字段两种写法都兼容：not_run 与 notRun。
 */
function buildApitestSummary(run) {
  const summary = isPlainObject(run.summary) ? run.summary : {}
  const results = Array.isArray(run.results) ? run.results : []
  const counted = countResultStatuses(results)
  const fromSummary = (key, fallback) => (
    Number.isFinite(summary[key]) ? countOf(summary[key]) : fallback
  )
  const rawNotRun = Number.isFinite(summary.not_run)
    ? summary.not_run
    : (Number.isFinite(summary.notRun) ? summary.notRun : null)

  const passed = fromSummary('passed', counted.passed)
  const failed = fromSummary('failed', counted.failed)
  const skipped = fromSummary('skipped', counted.skipped)
  const blocked = fromSummary('blocked', counted.blocked)
  const notRun = rawNotRun === null ? counted.notRun : countOf(rawNotRun)

  let total
  if (Number.isFinite(summary.total)) total = countOf(summary.total)
  else if (results.length > 0) total = results.length
  else if (Number.isFinite(summary.read) || Number.isFinite(summary.write) || Number.isFinite(summary.blocked)) {
    total = countOf(summary.read) + countOf(summary.write) + countOf(summary.blocked)
  } else {
    total = passed + failed + skipped + blocked + notRun
  }
  if (total === 0) total = passed + failed + skipped + notRun

  return {
    latestRunId: textOf(run.id),
    at: runTimeOf(run),
    total,
    passed,
    failed,
    skipped,
    blocked,
    notRun,
    executed: passed + failed,
  }
}

/** 读取有效的放行记录；理由或运行编号为空都视为没有放行。 */
function overrideOf(project) {
  const raw = project?.policy?.gateOverride
  if (!isPlainObject(raw)) return null
  const reason = textOf(raw.reason).trim()
  const runId = textOf(raw.runId)
  if (!reason || !runId) return null
  return { reason, runId }
}

/**
 * 读取门禁用的项目：getProject 归一化时只保留已知的 policy 字段，
 * 因此再读一次 project.json，把 gateOverride 合并回来。
 */
async function readProjectForGate(projectId, logger) {
  const project = await getProject(projectId)
  if (!project) return null
  const raw = await readJson(projectFile(projectId, 'project.json'), null, { log: logger })
  const rawOverride = isPlainObject(raw?.policy) ? raw.policy.gateOverride : null
  if (!isPlainObject(rawOverride)) return project
  return { ...project, policy: { ...project.policy, gateOverride: rawOverride } }
}

/**
 * 按 8.3 节判定门禁。
 * 返回 { policy, state, reason, apitestSummary }；state 为 open / warn / blocked / overridden / pending。
 * 放行理由只在“最近一次运行仍是放行时的那一次”时有效，新运行会自动使其失效。
 */
export function evaluate(project, latestApitestRun = null) {
  const policy = normalizeGatePolicy(project?.policy?.gate)
  const run = isPlainObject(latestApitestRun) ? latestApitestRun : null
  const apitestSummary = run ? buildApitestSummary(run) : null

  if (policy === 'off') {
    return {
      policy,
      state: 'open',
      reason: '门禁已关闭，不看接口测试结果。',
      apitestSummary,
    }
  }

  if (!apitestSummary) {
    if (policy === 'strict') {
      return {
        policy,
        state: 'pending',
        reason: '建议先运行接口测试。',
        apitestSummary: null,
      }
    }
    return {
      policy,
      state: 'open',
      reason: '还没有接口测试结果，评审可以继续。',
      apitestSummary: null,
    }
  }

  // 跳过与被拦截的接口不计入已执行数；0 个已执行不能判为通过。
  if (apitestSummary.executed === 0) {
    return {
      policy,
      state: 'pending',
      reason: '接口测试没有已执行的结果，不能据此放行。',
      apitestSummary,
    }
  }

  if (apitestSummary.failed === 0) {
    return {
      policy,
      state: 'open',
      reason: `接口测试通过 ${apitestSummary.passed}/${apitestSummary.executed}。`,
      apitestSummary,
    }
  }

  if (policy === 'warn') {
    return {
      policy,
      state: 'warn',
      reason: `接口测试有 ${apitestSummary.failed} 个失败，评审可以继续，报告中会标注风险。`,
      apitestSummary,
    }
  }

  const override = overrideOf(project)
  if (override && override.runId === textOf(run.id)) {
    return {
      policy,
      state: 'overridden',
      reason: `已放行：${override.reason}`,
      apitestSummary,
    }
  }

  return {
    policy,
    state: 'blocked',
    reason: `接口测试有 ${apitestSummary.failed} 个失败，门禁为严格模式，评审已锁定。`,
    apitestSummary,
  }
}

/**
 * 填写放行理由：理由 5～200 字，且必须已有接口测试运行记录。
 * 写入 project.json 的 policy.gateOverride 后返回最新的门禁状态。
 */
export async function override(projectId, reason, options = {}) {
  const logger = options.log ?? defaultLog
  const trimmed = typeof reason === 'string' ? reason.trim() : ''
  const length = [...trimmed].length
  if (length < GATE_REASON_MIN || length > GATE_REASON_MAX) {
    throw badInput(
      '请填写 5～200 字的放行理由。',
      '放行理由会保存在项目配置里，并显示在评审门禁状态中。',
    )
  }

  const project = await getProject(projectId)
  if (!project) throw projectNotFound()
  const latest = await readLatestApitestRun(projectId, { log: logger })
  if (!latest) {
    throw badInput(
      '还没有接口测试结果，不能填写放行理由。',
      '请先在第 3 步运行接口测试，再填写放行理由。',
    )
  }

  const at = new Date().toISOString()
  const updated = await updateJson(projectFile(projectId, 'project.json'), null, current => {
    if (!isPlainObject(current)) throw projectNotFound()
    const currentPolicy = isPlainObject(current.policy) ? current.policy : {}
    return {
      ...current,
      policy: {
        ...currentPolicy,
        gateOverride: { reason: trimmed, at, runId: textOf(latest.id) },
      },
    }
  }, { log: logger })

  const policy = {
    ...project.policy,
    ...(isPlainObject(updated.policy) ? updated.policy : {}),
  }
  return { gate: evaluate({ ...project, policy }, latest) }
}

/**
 * 评审开始前的门禁断言（T22 的 review.run 调用）。
 * 只有 blocked 才拒绝；pending 与 warn 都放行，但 gate 里保留原因供界面提示。
 */
export async function ensureReviewAllowed(projectId, options = {}) {
  const logger = options.log ?? defaultLog
  const project = await readProjectForGate(projectId, logger)
  if (!project) throw projectNotFound()
  const latest = await readLatestApitestRun(projectId, { log: logger })
  const gate = evaluate(project, latest)
  if (gate.state === 'blocked') {
    const failed = gate.apitestSummary?.failed ?? 0
    throw new AppError(
      'GATE_BLOCKED',
      `接口测试有 ${failed} 个失败，门禁为严格模式，评审已锁定。可以修复后重跑接口测试，或填写放行理由。`,
      '打开「接口」步骤填写放行理由，或先在「设置 → 安全规则」把门禁改为仅提示。',
    )
  }
  return { ok: true, gate }
}

/** 路由登记的 gate.get / gate.override。deps.log 可注入日志实现。 */
export function gateHandlers(deps = {}) {
  const logger = deps.log ?? defaultLog
  return {
    'gate.get': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        const project = await readProjectForGate(projectId, logger)
        if (!project) throw projectNotFound()
        const latest = await readLatestApitestRun(projectId, { log: logger })
        return evaluate(project, latest)
      },
    },
    'gate.override': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        reason: { type: 'string', min: GATE_REASON_MIN, max: GATE_REASON_MAX },
      },
      async handler({ projectId, reason }) {
        return await override(projectId, reason, { log: logger })
      },
    },
  }
}
