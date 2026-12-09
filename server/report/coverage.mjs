// 需求覆盖：统计每条已确认的验收标准挂了几条用例，供报告使用。
import { readRequirements } from '../design/requirements.mjs'

export async function requirementCoverageOf(projectId, cases, options = {}) {
  const data = await readRequirements(projectId, { log: options.log })
  const list = data.acs.filter(item => item.checked === true)
  if (list.length === 0) return null
  const hit = new Map()
  for (const item of Array.isArray(cases) ? cases : []) {
    const ids = Array.isArray(item && item.acIds) ? item.acIds : []
    for (const id of ids) hit.set(id, (hit.get(id) || 0) + 1)
  }
  const items = list.map(ac => ({ id: ac.id, text: ac.text, cases: hit.get(ac.id) || 0 }))
  return {
    sourceName: data.sourceName,
    total: items.length,
    covered: items.filter(entry => entry.cases > 0).length,
    uncovered: items.filter(entry => entry.cases === 0).map(entry => ({ id: entry.id, text: entry.text })),
    items,
  }
}
