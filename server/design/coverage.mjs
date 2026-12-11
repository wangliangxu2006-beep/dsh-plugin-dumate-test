// 需求覆盖：勾选的验收标准(AC) 有多少条被用例引用，缺的是哪几条。
// 只做计算，不写盘；供设计页展示、报告与出报告门禁使用。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { readRequirements } from './requirements.mjs'
import { readBasis, designCasesPathOf } from '../store/basis.mjs'
import { readJson } from '../store/json-file.mjs'
import { currentMode } from '../store/mode-paths.mjs'

function textOf(value) { return typeof value === 'string' ? value.trim() : '' }
function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }

/**
 * 计算覆盖率。
 * requirements：requirements.json 的内容；casesFile：当前模式的 cases 文件。
 * 分母只算“勾选且非空”的验收标准；分子按用例的 acIds 反查。
 */
export function computeCoverage(requirements, casesFile) {
  const acs = (Array.isArray(requirements?.acs) ? requirements.acs : [])
    .filter(item => isPlainObject(item) && textOf(item.id) && item.checked !== false)
  const cases = (Array.isArray(casesFile?.cases) ? casesFile.cases : [])
    .filter(item => isPlainObject(item) && item.included !== false)
  const byAc = new Map(acs.map(item => [textOf(item.id), []]))
  for (const item of cases) {
    const ids = Array.isArray(item.acIds) ? item.acIds : []
    for (const id of ids) {
      const key = textOf(id)
      if (byAc.has(key)) byAc.get(key).push(textOf(item.id))
    }
  }
  const uncovered = []
  for (const [id, caseIds] of byAc) if (caseIds.length === 0) uncovered.push(id)
  const covered = byAc.size - uncovered.length
  return {
    total: byAc.size,
    covered,
    rate: byAc.size === 0 ? 1 : Number((covered / byAc.size).toFixed(4)),
    uncovered,
    // 一条 AC 都没挂的用例：PRD 模式下这些属于“无依据用例”，报告里要能看见。
    casesWithoutAc: cases.filter(item => !(Array.isArray(item.acIds) && item.acIds.length > 0)).map(item => textOf(item.id)),
  }
}

export async function readCoverage(projectId, options = {}) {
  const log = options.log ?? defaultLog
  const mode = await currentMode(projectId, log)
  const [requirements, casesFile] = await Promise.all([
    readRequirements(projectId, { log }),
    readJson(await designCasesPathOf(projectId), null, { log }),
  ])
  return { mode, ...computeCoverage(requirements, casesFile) }
}

/** 出报告前的门禁：阈值来自 project.review.coverageMin（0 表示不拦）。 */
export async function assertCoverage(projectId, project, options = {}) {
  const min = Number(project?.review?.coverageMin)
  if (!Number.isFinite(min) || min <= 0) return null
  const coverage = await readCoverage(projectId, options)
  if (coverage.total === 0) return coverage
  if (coverage.rate + 1e-9 < min) {
    throw new AppError(
      'COVERAGE_LOW',
      `需求覆盖率 ${(coverage.rate * 100).toFixed(0)}% 低于要求的 ${(min * 100).toFixed(0)}%，不能生成报告。`,
      `还有 ${coverage.uncovered.length} 条验收标准没有任何用例：${coverage.uncovered.slice(0, 5).join('、')}。请先补用例，或在项目配置里调低覆盖率门槛。`,
    )
  }
  return coverage
}

export function coverageHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  return {
    'design.coverage': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) { return await readCoverage(projectId, { log }) },
    },
  }
}
