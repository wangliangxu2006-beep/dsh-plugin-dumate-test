// 评审判定（说明书 5.5 / 2.1 / T22）。
// 纯函数，不做任何 IO：只根据录制器交回的真实结果计算结论与统计。
// 没有拿到结果时只能判 not_run，绝不推断为通过（R2）。

/** 用例结果状态（2.1 节 ResultStatus） */
export const RESULT_STATUSES = Object.freeze([
  'not_run', 'running', 'passed', 'conditional', 'failed', 'skipped', 'blocked',
])
/** 步骤状态（5.3.7 节） */
export const STEP_STATUSES = Object.freeze(['ok', 'relaxed', 'failed', 'not_run'])
/** 人工改判允许的状态：只在这三种之间改判 */
export const MANUAL_STATUSES = Object.freeze(['passed', 'conditional', 'failed'])
/** 计入“已执行”的状态 */
export const EXECUTED_STATUSES = Object.freeze(['passed', 'conditional', 'failed'])

const NO_RESULT_ERROR = '执行器没有返回结果（可能超时或崩溃），本条未执行'
const UNKNOWN_SHAPE_ERROR = '执行器返回了无法识别的结果'

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function countOf(value) {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

/** 把某个异常来源整理成一句话，避免把整段内容塞进 error。 */
function detailOf(value) {
  if (typeof value === 'string') return value.trim()
  if (value !== null && value !== undefined) return String(value).trim()
  return ''
}

/** 第 N 步的 N：优先录制器给的 index，其次按数组位置。 */
function stepNumber(step, index) {
  return Number.isInteger(step?.index) && step.index > 0 ? step.index : index + 1
}

/** 把录制器的 positiveFailure 映射成用户能看懂的错误文案。 */
function positiveFailureError(failure) {
  const kind = textOf(failure?.kind)
  const detail = detailOf(failure?.detail)
  if (kind === 'http_5xx') return '页面出现服务器错误（同源接口返回 HTTP ≥500）'
  if (kind === 'error_text') {
    return detail ? `页面出现错误提示文本：${detail}` : '页面出现错误提示文本'
  }
  if (kind === 'redirect_login') return '被重定向到登录页'
  return detail ? `页面出现正向失败：${detail}` : '页面出现正向失败'
}

/**
 * 按 5.5 节判定一条用例。
 * recorderResult 为录制器交回的结果；没有结果、空步骤或形状无法识别时一律 not_run。
 * 返回 { status, error, relaxations? }。
 */
export function judge(caseDef, recorderResult) {
  if (!isPlainObject(recorderResult) || !Array.isArray(recorderResult.steps)) {
    return { status: 'not_run', error: NO_RESULT_ERROR }
  }
  const steps = recorderResult.steps
  if (steps.length === 0) return { status: 'not_run', error: '没有执行步骤' }

  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]
    if (!isPlainObject(step) || !STEP_STATUSES.includes(textOf(step.status))) {
      return { status: 'not_run', error: UNKNOWN_SHAPE_ERROR }
    }
  }

  const failedIndex = steps.findIndex(step => step.status === 'failed')
  if (failedIndex >= 0) {
    const failed = steps[failedIndex]
    const error = textOf(failed.error).trim() || `第 ${stepNumber(failed, failedIndex)} 步执行失败`
    return { status: 'failed', error }
  }

  // negative 用例是故意触发错误，出现 positiveFailure 属正常（T21 约定）。
  const positiveFailure = recorderResult.positiveFailure
  if (caseDef?.negative !== true && positiveFailure !== null && positiveFailure !== undefined) {
    return { status: 'failed', error: positiveFailureError(positiveFailure) }
  }

  // 没有 failed、但有步骤没执行：仍然不能判通过。
  const notRunIndex = steps.findIndex(step => step.status === 'not_run')
  if (notRunIndex >= 0) {
    const step = steps[notRunIndex]
    const error = textOf(step.error).trim() || '执行器没有执行完所有步骤'
    return { status: 'not_run', error }
  }

  // 到这里只剩 ok / relaxed。
  const relaxations = []
  steps.forEach((step, index) => {
    if (step.status !== 'relaxed') return
    relaxations.push({
      stepIndex: stepNumber(step, index),
      rule: textOf(step.relax?.rule),
      detail: textOf(step.relax?.detail),
    })
  })
  if (relaxations.length > 0) return { status: 'conditional', error: '', relaxations }
  return { status: 'passed', error: '' }
}

/**
 * 通过率：全插件唯一实现（2.1 节）。
 * 已执行数 = passed + conditional + failed；已执行数为 0 时返回 null（界面显示“—”）。
 */
export function passRate(counts) {
  const passed = countOf(counts?.passed)
  const executed = passed + countOf(counts?.conditional) + countOf(counts?.failed)
  if (executed === 0) return null
  return Number((passed / executed).toFixed(4))
}

function statusList(results) {
  if (Array.isArray(results)) return results.map(item => textOf(item?.status))
  if (isPlainObject(results)) return Object.values(results).map(item => textOf(item?.status))
  return []
}

/**
 * 汇总运行结果。results 可以是 { caseId: { status } } 对象或结果数组。
 * 返回 { passed, conditional, failed, not_run, skipped, blocked, executed, passRate }。
 */
export function summarize(results) {
  const counts = {
    passed: 0, conditional: 0, failed: 0, not_run: 0, skipped: 0, blocked: 0,
  }
  for (const status of statusList(results)) {
    if (Object.prototype.hasOwnProperty.call(counts, status)) counts[status] += 1
  }
  return {
    ...counts,
    executed: counts.passed + counts.conditional + counts.failed,
    passRate: passRate(counts),
  }
}

/**
 * 同时给出原始统计与含人工改判的统计（T22 第 8 条）。
 * raw 永远按录制器原始 status 统计；adjusted 用 manualVerdict.status 替换后再统计。
 * manualVerdict 只认 passed / conditional / failed，其他值按没有改判处理。
 */
export function summarizeWithManual(results) {
  const raw = summarize(results)
  const entries = Array.isArray(results)
    ? results.map((item, index) => [index, item])
    : (isPlainObject(results) ? Object.entries(results) : [])
  const adjustedResults = {}
  for (const [key, item] of entries) {
    const manual = textOf(item?.manualVerdict?.status)
    adjustedResults[key] = MANUAL_STATUSES.includes(manual) ? { status: manual } : { status: textOf(item?.status) }
  }
  return { raw, adjusted: summarize(adjustedResults) }
}
