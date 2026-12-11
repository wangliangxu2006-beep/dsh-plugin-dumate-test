// 报告“按需求”一节：勾选的 AC → 引用它的用例数与本次运行结果，含未覆盖的 AC 与没挂 AC 的用例。
// 只读报告里的 requirementCoverage，不做推断；所有文本由调用方传入的 esc 转义。

function textOf(value) { return typeof value === 'string' ? value : '' }
function numOf(value) { return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0 }
function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }

export function renderRequirementSectionHtml(coverage, helpers = {}) {
  const esc = typeof helpers.esc === 'function' ? helpers.esc : value => String(value === null || value === undefined ? '' : value)
  const labelOf = typeof helpers.statusLabel === 'function' ? helpers.statusLabel : key => key
  const value = isPlainObject(coverage) ? coverage : null
  if (!value) {
    return '<p class="muted">本次报告没有需求覆盖数据：项目里没有勾选的验收标准，或还没有导入 PRD。</p>'
  }
  const items = Array.isArray(value.items) ? value.items : []
  const uncovered = Array.isArray(value.uncovered) ? value.uncovered : []
  const withoutAc = Array.isArray(value.casesWithoutAc) ? value.casesWithoutAc : []
  const source = textOf(value.sourceName)
  const parts = [
    `<p>覆盖 ${numOf(value.covered)} / ${numOf(value.total)} 条验收标准`
      + `${source ? '，来源 ' + esc(source) : ''}。</p>`,
  ]
  if (items.length > 0) {
    parts.push('<div class="table-wrap"><table><thead><tr><th>验收标准</th><th>用例</th><th>通过</th><th>失败</th><th>未执行</th></tr></thead><tbody>')
    for (const item of items) {
      parts.push('<tr>'
        + `<td>${esc(textOf(item.id) + ' ' + textOf(item.text))}</td>`
        + `<td class="num">${numOf(item.cases)}</td>`
        + `<td class="num">${numOf(item.passed)}</td>`
        + `<td class="num">${numOf(item.failed)}</td>`
        + `<td class="num">${numOf(item.notRun)}</td>`
        + '</tr>')
    }
    parts.push('</tbody></table></div>')
  }
  if (uncovered.length > 0) {
    parts.push(`<h3>没有用例覆盖的验收标准（${uncovered.length} 条）</h3><ul>`)
    for (const item of uncovered) parts.push(`<li>${esc(textOf(item.id) + ' ' + textOf(item.text))}</li>`)
    parts.push('</ul>')
  } else if (items.length > 0) {
    parts.push('<p class="muted">勾选的验收标准都有用例引用。</p>')
  }
  if (withoutAc.length > 0) {
    parts.push(`<h3>没有挂验收标准的用例（${withoutAc.length} 条）</h3><ul>`)
    for (const item of withoutAc) {
      parts.push(`<li>${esc(textOf(item.caseId))} · ${esc(labelOf(textOf(item.status)))}</li>`)
    }
    parts.push('</ul>')
  }
  return parts.join('')
}
