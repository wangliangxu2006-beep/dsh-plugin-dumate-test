// 需求覆盖：统计每条已确认的验收标准挂了几条用例、本次运行结果如何，供报告使用。
import { readRequirements } from '../design/requirements.mjs'

const STATUS_SET = new Set(['passed', 'conditional', 'failed', 'not_run', 'skipped', 'blocked'])

function textOf(value) { return typeof value === 'string' ? value.trim() : '' }
function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }

/** 运行结果状态：缺结果或无法识别一律算未执行，不假装通过。 */
function statusOf(result) {
  const status = textOf(result && result.status)
  if (status === 'running') return 'not_run'
  return STATUS_SET.has(status) ? status : 'not_run'
}

/**
 * 需求覆盖（报告用）：items 每条的用例数与本轮通过/失败/未执行数。
 * results 是 { caseId: result }；只统计 included 的用例，与设计页覆盖率口径一致。
 */
export async function requirementCoverageOf(projectId, cases, options = {}) {
  const data = await readRequirements(projectId, { log: options.log })
  const list = data.acs.filter(item => item.checked === true)
  if (list.length === 0) return null
  const results = isPlainObject(options.results) ? options.results : {}
  const caseList = (Array.isArray(cases) ? cases : []).filter(item => isPlainObject(item) && item.included !== false)
  const statusOfCase = id => statusOf(results[id])
  const items = list.map(ac => {
    const ids = caseList
      .filter(item => Array.isArray(item.acIds) && item.acIds.map(textOf).includes(ac.id))
      .map(item => textOf(item.id))
    const statuses = ids.map(statusOfCase)
    return {
      id: ac.id,
      text: ac.text,
      cases: ids.length,
      passed: statuses.filter(status => status === 'passed').length,
      failed: statuses.filter(status => status === 'failed').length,
      notRun: statuses.filter(status => status === 'not_run').length,
    }
  })
  const covered = items.filter(entry => entry.cases > 0).length
  return {
    sourceName: data.sourceName,
    total: items.length,
    covered,
    rate: Number((covered / items.length).toFixed(4)),
    uncovered: items.filter(entry => entry.cases === 0).map(entry => ({ id: entry.id, text: entry.text })),
    items,
    casesWithoutAc: caseList
      .filter(item => !(Array.isArray(item.acIds) && item.acIds.length > 0))
      .slice(0, 50)
      .map(item => ({ caseId: textOf(item.id), status: statusOfCase(textOf(item.id)) })),
  }
}
