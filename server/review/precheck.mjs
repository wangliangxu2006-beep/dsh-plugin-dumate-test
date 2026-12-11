// 评审前置检查（说明书 6.4 / 8.4.5 / T22）。
// review.run 开始前必须按固定顺序完成这 5 项检查；任一不满足直接抛对应错误码，不创建任务。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { ensureReviewAllowed } from '../gate.mjs'
import { projectFile } from '../paths.mjs'
import { currentMode, readModeJson } from '../store/mode-paths.mjs'
import { readJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'

/** 前端可达性检查的超时（毫秒） */
export const PRECHECK_TIMEOUT_MS = 5_000

const STAGE_LOCKED_MESSAGE = '用例还没有定稿。去"用例"步骤确认定稿后，就可以开始评审。'

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function notFound() {
  return new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
}

function badInput(message, hint) {
  return new AppError('BAD_INPUT', message, hint)
}

function integerOf(value) {
  const number = Number(value)
  return Number.isInteger(number) ? number : 0
}

function casesOf(casesFile) {
  return Array.isArray(casesFile?.cases) ? casesFile.cases.filter(isPlainObject) : []
}

/** 第 1 项：用例已定稿。 */
async function checkCasesConfirmed(projectId, log) {
  const { legacyCasesNameOf, readBasis } = await import('../store/basis.mjs')
  const basis = await readBasis(projectId, {})
  const casesFile = (await readModeJson(projectId, 'design', 'cases.json', basis.mode, null, { log, legacyName: legacyCasesNameOf(basis.mode) })).data
  const confirmedVersion = integerOf(casesFile?.confirmedVersion)
  const version = integerOf(casesFile?.version)
  if (!casesFile || confirmedVersion <= 0 || confirmedVersion !== version) {
    throw new AppError(
      'STAGE_LOCKED',
      STAGE_LOCKED_MESSAGE,
      '请先在第 2 步确认用例定稿。',
    )
  }
  return casesFile
}

/** 第 4 项：前端地址可访问。 */
async function checkTargetReachable(project, deps, log) {
  const url = textOf(project?.target?.frontendUrl).trim()
  const unreachable = (message) => new AppError(
    'TARGET_UNREACHABLE',
    message,
    '请确认被测系统已经启动，并检查项目设置里的前端地址。',
  )
  if (!url) throw unreachable('项目还没有填写前端地址，无法访问。')

  const fetchImpl = typeof deps.fetchImpl === 'function' ? deps.fetchImpl : globalThis.fetch
  if (typeof fetchImpl !== 'function') {
    throw new AppError(
      'INTERNAL',
      '当前环境没有可用的网络请求实现，无法检查前端地址。',
      '请把日志文件提供给开发者。',
    )
  }
  let response
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      signal: AbortSignal.timeout(PRECHECK_TIMEOUT_MS),
    })
  } catch (error) {
    await log.warn('review', `前端地址无法访问：${url}`, { error: describeError(error) })
    throw unreachable(`前端地址 ${url} 无法访问：${describeError(error)}`)
  }
  if (!response || !Number.isFinite(response.status) || response.status < 200 || response.status >= 300) {
    const status = Number(response?.status) || 0
    throw unreachable(`前端地址 ${url} 返回 HTTP ${status}，无法访问。`)
  }
}

/** 第 5 项：目标用例都有可用的执行步骤。 */
function checkSteps(casesFile, stepsFile, caseIds) {
  const allCases = casesOf(casesFile)
  const included = allCases.filter(item => item.included === true)
  const wanted = new Set(caseIds)
  if (wanted.size > 0) {
    const missing = [...wanted].filter(id => !included.some(item => item.id === id))
    if (missing.length > 0) {
      throw badInput(
        `以下用例没有纳入评审：${missing.join('、')}。请重新勾选后再试。`,
        '请在用例列表里勾选要评审的用例。',
      )
    }
  }
  const targets = wanted.size > 0 ? included.filter(item => wanted.has(item.id)) : included
  if (targets.length === 0) {
    throw badInput('没有可评审的用例。', '请先在用例列表里勾选要评审的用例。')
  }

  const items = isPlainObject(stepsFile?.items) ? stepsFile.items : {}
  const missingSteps = targets.filter(item => {
    const entry = items[item.id]
    return !isPlainObject(entry)
      || !Array.isArray(entry.steps)
      || entry.steps.length === 0
      || entry.validation?.ok !== true
  }).map(item => item.id)

  if (missingSteps.length > 0) {
    throw badInput(
      `以下用例没有可用的执行步骤：${missingSteps.join('、')}。请先生成执行步骤。`,
      '请先为这些用例生成执行步骤，并确认校验通过。',
    )
  }
  return targets.map(item => item.id)
}

/**
 * 按 6.4 节顺序执行 5 项前置检查。
 * 返回 { project, casesFile, stepsFile, includedCaseIds }；任一检查不通过抛出对应 AppError。
 */
export async function precheck(projectId, options = {}) {
  const deps = isPlainObject(options.deps) ? options.deps : {}
  const log = deps.log ?? defaultLog
  const project = await getProject(projectId)
  if (!project) throw notFound()

  // 1. 用例已定稿
  const casesFile = await checkCasesConfirmed(projectId, log)

  // 2. 门禁允许
  await ensureReviewAllowed(projectId, { log })

  // 3. 运行环境可用
  const runtime = deps.runtime ?? await import('../python/runtime.mjs')
  const runtimeStatus = await runtime.status({ stateDir: deps.stateDir })
  if (runtimeStatus?.ready !== true) {
    const problems = Array.isArray(runtimeStatus?.problems)
      ? runtimeStatus.problems.map(item => textOf(item)).filter(Boolean).join('；')
      : ''
    throw new AppError(
      'RUNTIME_MISSING',
      problems ? `运行环境还没有准备好：${problems}` : '运行环境还没有准备好，暂时无法执行评审。',
      '请打开「设置 → 运行环境」完成安装后再试。',
    )
  }

  // 4. 前端可达
  await checkTargetReachable(project, deps, log)

  // 5. 执行步骤齐全且校验通过
  const stepsFile = (await readModeJson(projectId, 'review', 'steps.json', await currentMode(projectId), null, { log })).data
  const caseIds = Array.isArray(options.caseIds)
    ? [...new Set(options.caseIds.map(item => textOf(item)).filter(Boolean))]
    : []
  const includedCaseIds = checkSteps(casesFile, stepsFile, caseIds)

  return {
    project,
    casesFile,
    stepsFile: isPlainObject(stepsFile) ? stepsFile : { schemaVersion: 2, items: {} },
    includedCaseIds,
  }
}
