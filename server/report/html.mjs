// 单文件报告 HTML（说明书 5.3.7 / 6.5 / T23）。
// 约定：所有插值都经过 esc()；样式内联、明暗两套；不引用任何外部资源或脚本。
// 图表全部用内联 SVG 手写，不引入图表库。
import { renderRequirementSectionHtml } from './requirements-html.mjs'

const STATUS_META = Object.freeze([
  { key: 'passed', label: '通过', color: '#12a150' },
  { key: 'conditional', label: '有条件通过', color: '#d97706' },
  { key: 'failed', label: '失败', color: '#e5383b' },
  { key: 'not_run', label: '未执行', color: '#94a3b8' },
  { key: 'skipped', label: '跳过', color: '#64748b' },
  { key: 'blocked', label: '阻塞', color: '#7c3aed' },
])

const RISK_CLASS = { 低: 'low', 中: 'medium', 高: 'high' }
const GATE_POLICY_LABELS = Object.freeze({ off: '关闭', warn: '仅提示', strict: '严格' })
const GATE_STATE_LABELS = Object.freeze({
  open: '放行',
  warn: '有风险提示',
  blocked: '已锁定',
  overridden: '已放行',
  pending: '待定',
})
const STATUS_LABELS = Object.freeze({
  passed: '通过',
  conditional: '有条件通过',
  failed: '失败',
  not_run: '未执行',
  skipped: '跳过',
  blocked: '阻塞',
})
const INLINE_LIMIT_NOTE = '报告超过 120 MB 上限'

const STYLE = `
:root{--bg:#f5f7fb;--card:#ffffff;--tx:#0f172a;--tx2:#475467;--line:#e4e7ec;--muted:#98a2b3;--accent:#4f46e5;--warn:#d97706}
@media (prefers-color-scheme: dark){:root{--bg:#0f172a;--card:#1e293b;--tx:#e2e8f0;--tx2:#94a3b8;--line:#334155;--muted:#64748b;--accent:#818cf8;--warn:#fbbf24}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--tx);font:14px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.report{max-width:1180px;margin:0 auto;padding:24px 20px 56px}
.hero{padding:6px 0 16px;border-bottom:1px solid var(--line)}
.hero h1{margin:0 0 8px;font-size:26px;letter-spacing:-.01em}
.hero p{margin:2px 0;color:var(--tx2);font-size:13px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin-top:16px}
.card h2{margin:0 0 12px;font-size:16px}
.card h3{margin:14px 0 6px;font-size:14px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:10px}
.kpi{border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.kpi .label{font-size:12px;color:var(--tx2)}
.kpi .value{font-size:22px;font-weight:700;line-height:1.3}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px;align-items:start;margin-top:14px}
.chart-wrap{min-width:0;overflow-x:auto}
.chart{display:block;width:auto;height:auto;font-family:inherit}
.donut-value{font-size:26px;font-weight:700;fill:var(--tx)}
.donut-label{font-size:12px;fill:var(--tx2)}
.bar-label{font-size:12px;fill:var(--tx2)}
.bar-value{font-size:11px;fill:var(--muted)}
.legend{display:grid;gap:6px;margin-top:10px;font-size:13px}
.legend span.swatch{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:8px;vertical-align:-1px}
.table-wrap{overflow-x:auto}
table{border-collapse:collapse;width:auto;min-width:640px;font-size:13px}
th,td{border-bottom:1px solid var(--line);padding:7px 10px;text-align:left;vertical-align:top}
th{color:var(--tx2);font-weight:600;white-space:nowrap}
td.num{white-space:nowrap}
.case{border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-top:10px}
.case h3{margin:0 0 4px;font-size:14px}
.case .meta{margin:0 0 6px;color:var(--tx2);font-size:12px}
.error{border-left:3px solid #e5383b;background:rgba(229,56,59,.08);padding:8px 10px;border-radius:6px;margin:6px 0}
.alert{border-left:3px solid var(--warn);background:rgba(217,119,6,.1);padding:8px 10px;border-radius:6px;margin:8px 0}
.risk{display:inline-block;padding:2px 12px;border-radius:999px;font-weight:700;font-size:13px;margin-bottom:8px}
.risk-low{background:#dcfce7;color:#166534}
.risk-medium{background:#fef3c7;color:#92400e}
.risk-high{background:#fee2e2;color:#991b1b}
.lead{font-size:14px;font-weight:600;margin:6px 0}
.muted{color:var(--muted)}
.shots{display:flex;flex-wrap:wrap;gap:10px;margin-top:8px}
.shots figure{margin:0;max-width:260px}
.shots img{max-width:260px;height:auto;border:1px solid var(--line);border-radius:8px;display:block;background:var(--bg)}
.shots figcaption{font-size:12px;color:var(--tx2)}
video{max-width:420px;height:auto;border:1px solid var(--line);border-radius:8px;display:block;margin-top:8px}
ul{margin:6px 0;padding-left:20px}
li{margin:3px 0}
.footer{margin-top:24px;text-align:center;color:var(--muted);font-size:12px}
`

/** 转义 HTML 特殊字符；所有动态文本都必须经过这里。 */
export function esc(value) {
  const text = value === null || value === undefined ? '' : String(value)
  return text.replace(/[&<>"']/g, ch => {
    if (ch === '&') return '&amp;'
    if (ch === '<') return '&lt;'
    if (ch === '>') return '&gt;'
    if (ch === '"') return '&quot;'
    return '&#39;'
  })
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function numOf(value) {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

function shorten(value, max) {
  const text = textOf(value).trim()
  return text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text
}

function formatDuration(ms) {
  const total = Math.max(0, Math.round(Number(ms) || 0))
  if (total < 1000) return `${total}ms`
  if (total < 60000) return `${(total / 1000).toFixed(1)}s`
  return `${Math.floor(total / 60000)} 分 ${Math.round((total % 60000) / 1000)} 秒`
}

/** 通过率统一按 0～1 存储；没有已执行用例时显示“—”。 */
function rateText(rate) {
  if (!Number.isFinite(rate)) return '—'
  return `${Number((rate * 100).toFixed(1))}%`
}

function normalizeRelPath(value) {
  const rel = textOf(value).trim().replace(/\\/g, '/')
  if (!rel || rel.startsWith('/') || /^[a-zA-Z]:/.test(rel) || rel.includes('..')) return ''
  return rel.replace(/^\.\//, '')
}

/** 取证据地址：优先内嵌 data URI；被 120 MB 上限略过的标 omitted。 */
function evidenceOf(relPath, ctx) {
  const rel = normalizeRelPath(relPath)
  if (!rel) return { src: '', state: 'missing' }
  const inline = ctx.inlineEvidence[rel]
  if (typeof inline === 'string' && inline.startsWith('data:')) return { src: inline, state: 'inline' }
  if (ctx.omitted.has(rel)) return { src: '', state: 'omitted' }
  return { src: rel, state: 'relative' }
}

function donutSvg(counts) {
  const entries = STATUS_META
    .map(meta => ({ ...meta, value: numOf(counts[meta.key]) }))
    .filter(item => item.value > 0)
  const total = entries.reduce((sum, item) => sum + item.value, 0)
  const radius = 70
  const circumference = 2 * Math.PI * radius
  let acc = 0
  const arcs = entries.map(entry => {
    const fraction = total > 0 ? entry.value / total : 0
    const dash = fraction * circumference
    const offset = -acc * circumference
    acc += fraction
    const parts = [
      `stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}"`,
      `stroke-dashoffset="${offset.toFixed(2)}"`,
    ]
    return `<circle cx="110" cy="110" r="${radius}" fill="none" stroke="${entry.color}" `
      + `stroke-width="22" ${parts.join(' ')} transform="rotate(-90 110 110)">`
      + `<title>${esc(entry.label)} ${entry.value} 条</title></circle>`
  }).join('')
  return `<svg width="220" height="220" viewBox="0 0 220 220" class="chart" role="img" aria-label="状态分布环形图">`
    + `<circle cx="110" cy="110" r="${radius}" fill="none" stroke="#e2e8f0" stroke-width="22"></circle>`
    + `${arcs}`
    + `<text x="110" y="108" text-anchor="middle" class="donut-value">${esc(rateText(counts.passRate))}</text>`
    + '<text x="110" y="132" text-anchor="middle" class="donut-label">通过率</text>'
    + '</svg>'
}

function legendHtml(counts) {
  return `<div class="legend">${STATUS_META.map(meta => (
    `<div><span class="swatch" style="background:${meta.color}"></span>`
    + `${esc(meta.label)} ${numOf(counts[meta.key])} 条</div>`
  )).join('')}</div>`
}

function pageBarsSvg(pageStats) {
  const list = Array.isArray(pageStats) ? pageStats : []
  if (list.length === 0) return '<p class="muted">没有按页面的统计数据。</p>'
  const rowHeight = 36
  const labelWidth = 180
  const barMaxWidth = 420
  const top = 10
  const width = 760
  const height = top * 2 + list.length * rowHeight
  const maxTotal = list.reduce((max, page) => Math.max(max,
    numOf(page.passed) + numOf(page.conditional) + numOf(page.failed)
    + numOf(page.not_run) + numOf(page.skipped) + numOf(page.blocked)), 1)
  const rows = list.map((page, index) => {
    const passed = numOf(page.passed)
    const conditional = numOf(page.conditional)
    const failed = numOf(page.failed)
    const total = passed + conditional + failed + numOf(page.not_run) + numOf(page.skipped) + numOf(page.blocked)
    const barWidth = total > 0 ? Math.max(4, Math.round((total / maxTotal) * barMaxWidth)) : 0
    const passWidth = total > 0 ? Math.round((passed / total) * barWidth) : 0
    const condWidth = total > 0 ? Math.round((conditional / total) * barWidth) : 0
    const failWidth = total > 0 ? Math.round((failed / total) * barWidth) : 0
    const y = top + index * rowHeight
    const name = shorten(textOf(page.pageName) || textOf(page.pageId) || '未分类', 16)
    return '<g>'
      + `<text x="0" y="${y + 16}" class="bar-label">${esc(name)}</text>`
      + `<rect x="${labelWidth}" y="${y + 4}" width="${barWidth}" height="18" rx="4" fill="#e2e8f0"></rect>`
      + `<rect x="${labelWidth}" y="${y + 4}" width="${passWidth}" height="18" rx="4" fill="${STATUS_META[0].color}">`
      + `<title>通过 ${passed} 条</title></rect>`
      + `<rect x="${labelWidth + passWidth}" y="${y + 4}" width="${condWidth}" height="18" fill="${STATUS_META[1].color}">`
      + `<title>有条件通过 ${conditional} 条</title></rect>`
      + `<rect x="${labelWidth + passWidth + condWidth}" y="${y + 4}" width="${failWidth}" height="18" rx="4" fill="${STATUS_META[2].color}">`
      + `<title>失败 ${failed} 条</title></rect>`
      + `<text x="${labelWidth + barWidth + 10}" y="${y + 17}" class="bar-value">${esc(`${passed}/${total}`)}</text>`
      + '</g>'
  }).join('')
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" class="chart" `
    + `role="img" aria-label="按页面通过与失败条形图">${rows}</svg>`
}

function listOf(value) {
  if (Array.isArray(value)) return { total: value.length, items: value }
  return isPlainObject(value) ? value : { total: 0, items: [] }
}

function renderShots(item, ctx) {
  const shots = Array.isArray(item.screenshots) ? item.screenshots : []
  if (shots.length === 0) return '<p class="muted">无截图</p>'
  let omittedShown = false
  const figures = shots.map((rel, index) => {
    const found = evidenceOf(rel, ctx)
    if (found.state === 'omitted') {
      if (omittedShown) return ''
      omittedShown = true
      return `<p class="muted">截图未内嵌（${INLINE_LIMIT_NOTE}）</p>`
    }
    if (!found.src) return '<p class="muted">无截图</p>'
    const alt = `${textOf(item.caseId)} 步骤截图 ${index + 1}`
    return `<figure><img loading="lazy" src="${esc(found.src)}" alt="${esc(alt)}">`
      + `<figcaption>${esc(`截图 ${index + 1}`)}</figcaption></figure>`
  }).join('')
  return `<div class="shots">${figures}</div>`
}

function renderVideo(item, ctx) {
  const rel = textOf(item.video)
  if (!rel) return '<p class="muted">无录像</p>'
  const found = evidenceOf(rel, ctx)
  if (found.state === 'omitted') return `<p class="muted">视频未内嵌（${INLINE_LIMIT_NOTE}）</p>`
  if (!found.src) return '<p class="muted">无录像</p>'
  return `<video controls preload="metadata" src="${esc(found.src)}"></video>`
}

function relaxationList(item) {
  const list = Array.isArray(item.relaxations) ? item.relaxations : []
  if (list.length === 0) return ''
  return '<ul>' + list.map(relaxation => {
    const step = Number.isInteger(relaxation.stepIndex) && relaxation.stepIndex > 0
      ? `第 ${relaxation.stepIndex} 步`
      : '某一步'
    const rule = textOf(relaxation.rule) || '未注明规则'
    const detail = textOf(relaxation.detail) || '没有给出细节'
    return `<li>${esc(step)} · ${esc(rule)} · ${esc(detail)}</li>`
  }).join('') + '</ul>'
}

function renderCaseList(items, ctx, options = {}) {
  const list = Array.isArray(items) ? items : []
  if (list.length === 0) return `<p class="muted">${esc(textOf(options.emptyText) || '没有记录。')}</p>`
  return list.map(item => {
    const title = textOf(item.title) || textOf(item.caseId)
    const meta = [textOf(item.caseId), textOf(item.pageName), textOf(item.priority)]
      .filter(Boolean)
      .map(value => esc(value))
      .join(' · ')
    const parts = [`<div class="case"><h3>${esc(title)}</h3><p class="meta">${meta}</p>`]
    if (options.showError && textOf(item.error)) {
      parts.push(`<div class="error"><strong>错误原因：</strong>${esc(item.error)}</div>`)
    }
    if (options.showRelaxations) parts.push(relaxationList(item))
    if (textOf(item.manualStatus)) {
      const label = STATUS_LABELS[textOf(item.manualStatus)] || textOf(item.manualStatus)
      const reason = textOf(item.manualReason) ? ` · ${esc(item.manualReason)}` : ''
      parts.push(`<p class="meta">人工改判：${esc(label)}${reason}</p>`)
    }
    if (textOf(item.error) === '' && options.emptyErrorText) {
      parts.push(`<p class="muted">${esc(options.emptyErrorText)}</p>`)
    }
    parts.push(renderShots(item, ctx))
    parts.push(renderVideo(item, ctx))
    parts.push('</div>')
    return parts.join('')
  }).join('')
}

function adjustedStatsHtml(report, raw) {
  const adjusted = isPlainObject(report?.summary?.adjusted) ? report.summary.adjusted : null
  if (!adjusted) return ''
  const changed = numOf(adjusted.passed) !== numOf(raw.passed)
    || numOf(adjusted.conditional) !== numOf(raw.conditional)
    || numOf(adjusted.failed) !== numOf(raw.failed)
  if (!changed) return ''
  return `<p class="muted">含人工改判的统计：通过 ${numOf(adjusted.passed)}，`
    + `有条件通过 ${numOf(adjusted.conditional)}，失败 ${numOf(adjusted.failed)}，`
    + `未执行 ${numOf(adjusted.not_run)}。规则结论按原始结果计算。</p>`
}

function pageTable(pageStats) {
  const list = Array.isArray(pageStats) ? pageStats : []
  if (list.length === 0) return '<p class="muted">没有按页面的统计数据。</p>'
  const rows = list.map(page => {
    const executed = numOf(page.executed)
    const rate = executed > 0 ? numOf(page.passed) / executed : null
    return '<tr>'
      + `<td>${esc(textOf(page.pageName) || textOf(page.pageId) || '未分类')}</td>`
      + `<td class="num">${executed}</td>`
      + `<td class="num">${numOf(page.passed)}</td>`
      + `<td class="num">${numOf(page.conditional)}</td>`
      + `<td class="num">${numOf(page.failed)}</td>`
      + `<td class="num">${numOf(page.not_run)}</td>`
      + `<td class="num">${numOf(page.skipped)}</td>`
      + `<td class="num">${numOf(page.blocked)}</td>`
      + `<td class="num">${esc(rateText(rate))}</td>`
      + '</tr>'
  }).join('')
  return '<div class="table-wrap"><table><thead><tr><th>页面</th><th>已执行</th><th>通过</th>'
    + '<th>有条件通过</th><th>失败</th><th>未执行</th><th>跳过</th><th>阻塞</th><th>通过率</th>'
    + `</tr></thead><tbody>${rows}</tbody></table></div>`
}

function apitestSection(apitestSummary) {
  if (!isPlainObject(apitestSummary)) {
    return '<p class="muted">本次评审前没有接口测试记录。</p>'
  }
  const passed = numOf(apitestSummary.passed)
  const failed = numOf(apitestSummary.failed)
  const skipped = numOf(apitestSummary.skipped)
  const blocked = numOf(apitestSummary.blocked)
  const notRun = Number.isFinite(apitestSummary.not_run)
    ? numOf(apitestSummary.not_run)
    : numOf(apitestSummary.notRun)
  const executed = Number.isFinite(apitestSummary.executed)
    ? numOf(apitestSummary.executed)
    : passed + failed
  const cells = [
    ['已执行', executed],
    ['通过', passed],
    ['失败', failed],
    ['跳过', skipped],
    ['阻塞', blocked],
    ['未执行', notRun],
  ]
  return `<div class="kpis">${cells.map(([label, value]) => (
    `<div class="kpi"><div class="label">${esc(label)}</div><div class="value">${value}</div></div>`
  )).join('')}</div>`
}

function gateSection(gate) {
  const value = isPlainObject(gate) ? gate : {}
  const policy = GATE_POLICY_LABELS[textOf(value.policy)] || textOf(value.policy) || '未知'
  const state = GATE_STATE_LABELS[textOf(value.state)] || textOf(value.state) || '未知'
  const reason = textOf(value.reason) || '没有给出放行理由。'
  return `<p>门禁策略：${esc(policy)}</p><p>门禁状态：${esc(state)}</p>`
    + `<p>放行理由：${esc(reason)}</p>`
}

function aiSection(report) {
  if (report.withAi !== true) return '<p class="muted">本次报告未附加模型分析。</p>'
  const ai = isPlainObject(report.ai) ? report.ai : null
  if (!ai) {
    const reason = textOf(report.aiError) || '模型分析没有生成。'
    return `<p class="muted">${esc(reason)}</p>`
  }
  const parts = [`<p class="model-note"><strong>以下内容由模型生成，仅供参考</strong> · 模型：`
    + `${esc(textOf(ai.model) || '未知模型')}</p>`]
  if (ai.discarded === true) {
    parts.push(`<div class="alert">${esc(textOf(ai.note) || '模型给出的风险等级与统计不符，已采用规则结论。')}</div>`)
  } else if (textOf(ai.riskLevel)) {
    parts.push(`<p>模型判断的风险等级：${esc(ai.riskLevel)}</p>`)
  }
  if (textOf(ai.summary)) parts.push(`<p>${esc(ai.summary)}</p>`)
  const rootCauses = Array.isArray(ai.rootCauses) ? ai.rootCauses.filter(item => textOf(item)) : []
  if (rootCauses.length > 0) {
    parts.push('<h3>根因归类</h3><ul>' + rootCauses.map(item => `<li>${esc(item)}</li>`).join('') + '</ul>')
  }
  const suggestions = Array.isArray(ai.suggestions) ? ai.suggestions.filter(item => textOf(item)) : []
  if (suggestions.length > 0) {
    parts.push('<h3>修复建议</h3><ul>' + suggestions.map(item => `<li>${esc(item)}</li>`).join('') + '</ul>')
  }
  return parts.join('')
}

/**
 * 渲染完整报告 HTML。
 * @param {object} report report.json 内容
 * @param {{inlineEvidence?: Record<string,string>, omittedEvidence?: string[]}} options
 */
export function renderReportHtml(report, options = {}) {
  const source = isPlainObject(report) ? report : {}
  const raw = isPlainObject(source.summary) && isPlainObject(source.summary.raw)
    ? source.summary.raw
    : (isPlainObject(source.summary) ? source.summary : {})
  const project = isPlainObject(source.project) ? source.project : {}
  const target = isPlainObject(project.target) ? project.target : {}
  const run = isPlainObject(source.run) ? source.run : {}
  const pageStats = Array.isArray(source.pageStats) ? source.pageStats : []
  const lists = isPlainObject(source.lists) ? source.lists : {}
  const failed = listOf(lists.failed)
  const conditional = listOf(lists.conditional)
  const notRun = listOf(lists.notRun)
  const conclusion = isPlainObject(source.ruleConclusion) ? source.ruleConclusion : {}
  const ctx = {
    inlineEvidence: isPlainObject(options.inlineEvidence) ? options.inlineEvidence : {},
    omitted: new Set(Array.isArray(options.omittedEvidence) ? options.omittedEvidence : []),
  }
  const riskLevel = textOf(conclusion.riskLevel)
  const riskClass = RISK_CLASS[riskLevel] || 'medium'
  const metaLines = [
    `项目：${textOf(project.name) || '被测项目'}`,
    `生成时间：${textOf(source.generatedAt) || '未知'}`,
    `报告编号：${textOf(source.id) || '未知'}`,
    `评审运行：${textOf(run.id) || '未知'}`,
    `用例版本：${numOf(run.casesVersion)}`,
    `运行状态：${esc(textOf(run.status) || '未知')}`,
    `目标地址：${textOf(target.frontendUrl) || '未配置'}`,
  ]
  const startedAt = textOf(run.startedAt) || '未知'
  const finishedAt = textOf(run.finishedAt) || '未知'

  return '<!DOCTYPE html>'
    + '<html lang="zh-CN"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>智测工坊 测试报告</title>'
    + `<style>${STYLE}</style>`
    + '</head><body><main class="report">'
    + '<header class="hero"><h1>智测工坊 测试报告</h1>'
    + metaLines.map(line => `<p>${esc(line)}</p>`).join('')
    + `<p>开始时间：${esc(startedAt)} · 结束时间：${esc(finishedAt)}</p>`
    + '</header>'

    + '<section class="card"><h2>统计</h2>'
    + `<div class="kpis">${STATUS_META.map(meta => (
      `<div class="kpi"><div class="label">${esc(meta.label)}</div>`
      + `<div class="value">${numOf(raw[meta.key])}</div></div>`
    )).join('')}`
    + `<div class="kpi"><div class="label">通过率</div><div class="value">${esc(rateText(raw.passRate))}</div></div>`
    + `<div class="kpi"><div class="label">已执行</div><div class="value">${numOf(raw.executed)}</div></div>`
    + '</div>'
    + adjustedStatsHtml(source, raw)
    + '<div class="charts"><div class="chart-wrap"><h3>状态分布</h3>'
    + donutSvg(raw) + legendHtml(raw) + '</div>'
    + `<div class="chart-wrap"><h3>按页面通过与失败</h3>${pageBarsSvg(pageStats)}</div></div>`
    + '</section>'

    + '<section class="card"><h2>规则结论</h2>'
    + `<div class="risk risk-${riskClass}">风险：${esc(riskLevel || '未判定')}</div>`
    + `<p class="lead">${esc(textOf(conclusion.firstSentence))}</p>`
    + `<p>${esc(textOf(conclusion.summary))}</p>`
    + '</section>'

    + `<section class="card"><h2>按页面统计（${pageStats.length} 个页面）</h2>${pageTable(pageStats)}</section>`

    + '<section class="card"><h2>按需求</h2>'
    + renderRequirementSectionHtml(source.requirementCoverage, { esc, statusLabel: key => STATUS_LABELS[key] || key })
    + '</section>'

    + `<section class="card"><h2>失败用例（${numOf(failed.total)} 条）</h2>`
    + renderCaseList(failed.items, ctx, { showError: true, emptyText: '本次没有失败用例。' })
    + '</section>'

    + `<section class="card"><h2>有条件通过（${numOf(conditional.total)} 条）</h2>`
    + renderCaseList(conditional.items, ctx, {
      showError: false,
      showRelaxations: true,
      emptyText: '本次没有有条件通过的用例。',
      emptyErrorText: '断言按条件规则放宽，不计入通过率。',
    })
    + '</section>'

    + `<section class="card"><h2>未执行（${numOf(notRun.total)} 条）</h2>`
    + renderCaseList(notRun.items, ctx, {
      showError: true,
      emptyText: '本次没有未执行的用例。',
      emptyErrorText: '没有拿到执行结果，本条不能作为通过或失败的依据。',
    })
    + '</section>'

    + `<section class="card"><h2>接口测试摘要</h2>${apitestSection(source.apitestSummary)}</section>`

    + `<section class="card"><h2>门禁与放行理由</h2>${gateSection(source.gate)}</section>`

    + `<section class="card"><h2>模型分析</h2>${aiSection(source)}</section>`

    + '<footer class="footer">本报告由智测工坊自动生成，单文件离线可用。'
    + '截图与录屏以 data URI 内嵌；超过体积上限的视频不内嵌，并已在对应位置注明。</footer>'
    + '</main></body></html>'
}
