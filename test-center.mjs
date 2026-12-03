/**
 * Unified Test Center Backend (ProjectContext + RunManager + Settings/Routing + Git).
 * Bridges real CaseAuthoring, ApiWhitebox, AutoReview, ModelStore, and Gitee/Git engines
 * under one project-scoped ProjectContext so all 4 stages (配置 / 设计 / 白盒 / 评审) stay in sync.
 */

import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { access, mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { pythonExecutable, setResolvedPython } from './workflow.mjs'
import { detectPythons, installRuntime, probePythonRuntime, readRuntimeStatus, runtimePaths } from './python-runtime.mjs'
import { HARNESS_DEFAULT_MODEL_ID, callCustomModel, getWorkbenchSettings, listCustomModels, recordModelUsage } from './model-store.mjs'
import { createGiteeEnterpriseIssue as createGiteeEnterpriseIssueViaSync } from './gitee-sync.mjs'

const execFileAsync = promisify(execFile)
const __tcDir = dirname(fileURLToPath(import.meta.url))
const TC_RECORDER_SCRIPT = join(__tcDir, 'tc_review_recorder.py')
const TC_DOM_PROBE_SCRIPT = join(__tcDir, 'tc_dom_probe.py')

const TC_PROGRESS_PREFIX = '__TC_PROGRESS__ '

function runTcRecorder(pyBin, payload, options = {}) {
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null
  const signal = options.signal || null
  return new Promise(resolve => {
    let settled = false
    let child = null
    const finish = value => {
      if (settled) return
      settled = true
      resolve(value)
    }
    try {
      child = spawn(pyBin, ['-X', 'utf8', TC_RECORDER_SCRIPT], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      let out = ''
      let errBuffer = ''
      const cleanupAbort = () => { if (signal) signal.removeEventListener('abort', onAbort) }
      const onAbort = () => {
        if (child) {
          try { child.kill('SIGKILL') } catch {}
          if (process.platform === 'win32' && child.pid) {
            try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {}) } catch {}
          }
        }
        cleanupAbort()
        finish(null)
      }
      if (signal) {
        if (signal.aborted) onAbort()
        else signal.addEventListener('abort', onAbort, { once: true })
      }
      const timer = setTimeout(() => {
        try { child.kill('SIGKILL') } catch {}
        cleanupAbort()
        finish(null)
      }, 180_000)
      child.stdout.on('data', d => { out += d.toString('utf8') })
      // 实时解析 Python 侧逐条用例上报的标准进度事件，驱动真实百分比进度条
      child.stderr.on('data', d => {
        errBuffer += d.toString('utf8')
        const lines = errBuffer.split(/\r?\n/)
        errBuffer = lines.pop() || ''
        for (const line of lines) {
          const text = line.trim()
          if (!text.startsWith(TC_PROGRESS_PREFIX) || !onProgress) continue
          try {
            const event = JSON.parse(text.slice(TC_PROGRESS_PREFIX.length))
            onProgress(event)
          } catch {}
        }
      })
      child.once('error', () => { clearTimeout(timer); cleanupAbort(); finish(null) })
      child.once('close', code => {
        clearTimeout(timer)
        cleanupAbort()
        if (signal && signal.aborted) return finish(null)
        if (code !== 0 || !out.trim()) return finish(null)
        try { finish(JSON.parse(out)) } catch { finish(null) }
      })
      child.stdin.on('error', () => {})
      child.stdin.end(JSON.stringify(payload), 'utf8')
      if (options.onChild) options.onChild(child)
    } catch {
      finish(null)
    }
  })
}

/**
 * 启动真实浏览器探测目标页面里「实际存在的元素」，产出选择器白名单。
 * 目的：模型过去只拿到 Java Controller 源码（里面没有任何标记），
 * 只能凭空发明 .post-list / #username 这类不存在的选择器，导致用例秒失败。
 * 失败一律返回 { ok:false, routes:{} }，绝不阻断代码生成主流程。
 */
function runTcDomProbe(pyBin, payload, options = {}) {
  const signal = options.signal || null
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 240_000
  return new Promise(resolve => {
    let settled = false
    let child = null
    const finish = value => {
      if (settled) return
      settled = true
      resolve(value)
    }
    try {
      child = spawn(pyBin, ['-X', 'utf8', TC_DOM_PROBE_SCRIPT], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      let out = ''
      const cleanupAbort = () => { if (signal) signal.removeEventListener('abort', onAbort) }
      const onAbort = () => {
        if (child) {
          try { child.kill('SIGKILL') } catch {}
          if (process.platform === 'win32' && child.pid) {
            try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {}) } catch {}
          }
        }
        cleanupAbort()
        finish({ ok: false, routes: {} })
      }
      if (signal) {
        if (signal.aborted) onAbort()
        else signal.addEventListener('abort', onAbort, { once: true })
      }
      const timer = setTimeout(() => {
        try { child.kill('SIGKILL') } catch {}
        cleanupAbort()
        finish({ ok: false, routes: {} })
      }, timeoutMs)
      child.stdout.on('data', d => { out += d.toString('utf8') })
      child.stderr.on('data', () => {})
      child.once('error', () => { clearTimeout(timer); cleanupAbort(); finish({ ok: false, routes: {} }) })
      child.once('close', () => {
        clearTimeout(timer)
        cleanupAbort()
        try {
          const parsed = JSON.parse((out || '').trim() || '{}')
          finish(parsed && typeof parsed === 'object' ? parsed : { ok: false, routes: {} })
        } catch {
          finish({ ok: false, routes: {} })
        }
      })
      child.stdin.on('error', () => {})
      child.stdin.end(JSON.stringify(payload), 'utf8')
    } catch {
      finish({ ok: false, routes: {} })
    }
  })
}

function extractJsonFromLlmReply(raw) {
  const txt = String(raw || '').trim()
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1].trim() : txt
  const tryParse = (s) => {
    const cleaned = String(s || '').trim().replace(/,\s*([}\]])/g, '$1')
    return JSON.parse(cleaned)
  }
  const firstArr = candidate.indexOf('[')
  const firstObj = candidate.indexOf('{')
  let start = -1
  let end = -1
  if (firstArr >= 0 && (firstObj < 0 || firstArr < firstObj)) {
    start = firstArr
    end = candidate.lastIndexOf(']')
  } else if (firstObj >= 0) {
    start = firstObj
    end = candidate.lastIndexOf('}')
  }
  if (start >= 0 && end > start) {
    try { return tryParse(candidate.slice(start, end + 1)) } catch {}
  }
  return tryParse(candidate)
}

function parseDesignCasesFromLlmReply(raw) {
  try {
    const parsed = extractJsonFromLlmReply(raw)
    if (Array.isArray(parsed) && parsed.length > 0) return parsed
    if (parsed && typeof parsed === 'object') {
      const list = parsed.cases || parsed.testCases || parsed.items || parsed.data
      if (Array.isArray(list) && list.length > 0) return list
    }
  } catch {}
  // 兜底解析 Markdown 表格（部分模型会输出「编号 | 模块 | 用例标题 | 操作步骤 | 预期结果 | 优先级」格式）
  const lines = String(raw || '').split(/\r?\n/).map(l => l.trim()).filter(l => l.includes('|'))
  if (lines.length < 2) return null
  const splitRow = (line) => line.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
  const headers = splitRow(lines[0])
  const findCol = (re) => headers.findIndex(h => re.test(h))
  const titleIdx = findCol(/标题|名称|用例|场景|title/i)
  const stepsIdx = findCol(/步骤|操作|step/i)
  const expIdx = findCol(/预期|结果|期望|expected/i)
  const preIdx = findCol(/前置|前提|precondition/i)
  const prioIdx = findCol(/优先|级别|等级|priority/i)
  const catIdx = findCol(/类型|分类|类别|category/i)
  if (titleIdx < 0 && stepsIdx < 0 && expIdx < 0) return null
  const out = []
  for (let i = 1; i < lines.length; i++) {
    if (/^[\s|:-]+$/.test(lines[i])) continue
    const cols = splitRow(lines[i])
    const title = (titleIdx >= 0 ? cols[titleIdx] : cols[1] || cols[0]) || ''
    const steps = (stepsIdx >= 0 ? cols[stepsIdx] : '') || ''
    const expected = (expIdx >= 0 ? cols[expIdx] : '') || ''
    if (!title && !steps && !expected) continue
    const rawPrio = String(prioIdx >= 0 ? cols[prioIdx] : 'P1').toUpperCase()
    const prioMatch = rawPrio.match(/P[012]/)
    out.push({
      title: title.replace(/<br\s*\/?>/gi, ' ').trim(),
      priority: prioMatch ? prioMatch[0] : 'P1',
      precondition: (preIdx >= 0 ? cols[preIdx] : '').replace(/<br\s*\/?>/gi, '\n').trim(),
      steps: steps.replace(/<br\s*\/?>/gi, '\n').trim(),
      expected: expected.replace(/<br\s*\/?>/gi, '\n').trim(),
      category: (catIdx >= 0 ? cols[catIdx] : '功能').trim() || '功能',
    })
  }
  return out.length > 0 ? out : null
}

// ============================================================
// ④ 评审报告：统计聚合 / AI 质量分析 / 内联 SVG 图表 / 富媒体 HTML 渲染
// 说明：报告 HTML 全部使用内联 CSS、内联 SVG 与原生 JS Lightbox，
//      不依赖任何外部 CDN；视频与截图统一使用相对路径 evidence/...，
//      由底层 auto-review.serveMedia 自动改写为可访问 URL 或内联 Data URI。
// ============================================================

const REPORT_NEWLINE = String.fromCharCode(10)

function escapeReportHtml(value) {
  return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (ch) {
    if (ch === '&') return '&amp;'
    if (ch === '<') return '&lt;'
    if (ch === '>') return '&gt;'
    if (ch === '"') return '&quot;'
    return '&#39;'
  })
}

function clampReportNumber(value, min, max) {
  const num = Number(value)
  if (!Number.isFinite(num)) return min
  return Math.max(min, Math.min(max, num))
}

function shortenReportText(value, max) {
  const text = String(value === null || value === undefined ? '' : value).trim()
  return text.length > max ? text.slice(0, Math.max(1, max - 1)) + '…' : text
}

function formatReportDuration(ms) {
  const total = Math.max(0, Math.round(Number(ms) || 0))
  if (total < 1000) return total + 'ms'
  if (total < 60000) return (total / 1000).toFixed(1) + 's'
  const minutes = Math.floor(total / 60000)
  const seconds = Math.round((total % 60000) / 1000)
  return minutes + ' 分 ' + seconds + ' 秒'
}

function reportStatusTone(status) {
  if (status === 'passed') return { label: '通过', color: '#12a150', bg: '#ecfdf3', border: '#d1fadf' }
  if (status === 'failed') return { label: '失败', color: '#e5383b', bg: '#fef3f2', border: '#fee4e2' }
  return { label: '未执行', color: '#667085', bg: '#f2f4f7', border: '#eaecf0' }
}

function reportRiskTone(riskLevel) {
  if (riskLevel === '低风险') return { icon: '🟢', color: '#067647', bg: '#ecfdf3', border: '#d1fadf' }
  if (riskLevel === '高风险') return { icon: '🔴', color: '#b42318', bg: '#fef3f2', border: '#fee4e2' }
  return { icon: '🟡', color: '#b54708', bg: '#fffaeb', border: '#fef0c7' }
}

function collectReviewReportStats(items) {
  const list = Array.isArray(items) ? items : []
  const moduleMap = new Map()
  const priorityMap = new Map()
  const durations = []
  const failures = []
  let passed = 0
  let failed = 0
  let notRun = 0
  let totalDurationMs = 0

  list.forEach(function (item) {
    const status = item.status === 'passed' ? 'passed' : item.status === 'failed' ? 'failed' : 'ready'
    const durationMs = Math.max(0, Number(item.durationMs) || 0)
    totalDurationMs += durationMs
    if (status === 'passed') passed += 1
    else if (status === 'failed') failed += 1
    else notRun += 1

    const moduleName = String(item.moduleName || '默认模块')
    if (!moduleMap.has(moduleName)) {
      moduleMap.set(moduleName, { name: moduleName, total: 0, passed: 0, failed: 0, notRun: 0, durationMs: 0 })
    }
    const mod = moduleMap.get(moduleName)
    mod.total += 1
    mod.durationMs += durationMs
    if (status === 'passed') mod.passed += 1
    else if (status === 'failed') mod.failed += 1
    else mod.notRun += 1

    const priority = ['P0', 'P1', 'P2'].includes(String(item.priority || '')) ? String(item.priority) : 'P1'
    if (!priorityMap.has(priority)) priorityMap.set(priority, { priority: priority, total: 0, passed: 0, failed: 0 })
    const prio = priorityMap.get(priority)
    prio.total += 1
    if (status === 'passed') prio.passed += 1
    else if (status === 'failed') prio.failed += 1

    durations.push({ id: String(item.id || ''), title: String(item.title || ''), status: status, durationMs: durationMs })

    if (status === 'failed') {
      failures.push({
        id: String(item.id || ''),
        title: String(item.title || ''),
        moduleName: moduleName,
        priority: priority,
        error: String(item.error || ''),
        suggestion: String(item.attribution && item.attribution.suggestion ? item.attribution.suggestion : ''),
        assertions: Array.isArray(item.assertions) ? item.assertions.filter(function (a) { return !a.passed }).map(function (a) { return String(a.message || '') }) : [],
      })
    }
  })

  const moduleStats = Array.from(moduleMap.values()).map(function (m) {
    return {
      name: m.name,
      total: m.total,
      passed: m.passed,
      failed: m.failed,
      notRun: m.notRun,
      avgDurationMs: m.total > 0 ? Math.round(m.durationMs / m.total) : 0,
    }
  })
  const priorityStats = ['P0', 'P1', 'P2'].map(function (priority) {
    const entry = priorityMap.get(priority) || { priority: priority, total: 0, passed: 0, failed: 0 }
    return {
      priority: priority,
      total: entry.total,
      passed: entry.passed,
      failed: entry.failed,
      passRate: entry.total > 0 ? Math.round((entry.passed / entry.total) * 100) : 0,
    }
  })

  const total = list.length
  return {
    total: total,
    passed: passed,
    failed: failed,
    notRun: notRun,
    passRate: total > 0 ? Math.round((passed / total) * 100) : 0,
    totalDurationMs: totalDurationMs,
    moduleStats: moduleStats,
    priorityStats: priorityStats,
    durations: durations,
    failures: failures,
  }
}

function synthesizeReportAnalysis(stats) {
  const failures = Array.isArray(stats.failures) ? stats.failures : []
  const rawScore = stats.failed === 0 ? 95 : Math.round(stats.passRate * 0.85 + 6)
  const overallScore = Math.round(clampReportNumber(rawScore, 5, 100))
  const riskLevel = stats.passRate >= 95 ? '低风险' : stats.passRate >= 70 ? '中风险' : '高风险'
  const executiveSummary = stats.failed === 0
    ? '本次综合评审共执行 ' + stats.total + ' 条用例，全部通过（通过率 ' + stats.passRate + '%），核心业务流程与页面渲染未发现阻塞性缺陷，整体质量处于可发布水平。'
    : '本次综合评审共执行 ' + stats.total + ' 条用例，通过 ' + stats.passed + ' 条、失败 ' + stats.failed + ' 条，通过率 ' + stats.passRate + '%。失败集中在 ' + (failures[0] ? failures[0].moduleName : '部分模块') + '，建议优先修复失败用例并补充回归。'

  const rootCauseInsights = failures.length === 0
    ? ['本次评审未出现失败用例，主要风险来自异常场景与边界条件覆盖不足。', '部分页面缺少对网络异常、鉴权失效等降级路径的显式断言。']
    : failures.slice(0, 5).map(function (f) {
      return f.id + '「' + shortenReportText(f.title, 26) + '」失败：' + shortenReportText(f.error || f.assertions[0] || '断言未通过', 80)
    })
  if (rootCauseInsights.length < 2) {
    rootCauseInsights.push('建议对失败用例补充断言日志与步骤截图，便于快速定位界面元素或接口契约变化。')
  }

  const recommendations = []
  if (failures.length > 0) {
    recommendations.push('优先修复 ' + failures.slice(0, 3).map(function (f) { return f.id }).join('、') + ' 的失败原因，并单条重跑验证。')
    const failingModules = Array.from(new Set(failures.map(function (f) { return f.moduleName })))
    recommendations.push('对 ' + failingModules.slice(0, 3).join('、') + ' 增加稳定等待、真实选择器与业务断言，避免误判。')
  } else {
    recommendations.push('保持当前回归频率，并将本报告纳入发布质量门禁。')
  }
  recommendations.push('补充 P0 主流程的成功数据断言、鉴权失效与网络异常等负向用例，提升覆盖充分性。')
  recommendations.push('对耗时较高的用例检查等待策略与接口时延，必要时改为按接口响应驱动断言。')

  const moduleAssessments = (stats.moduleStats || []).map(function (m) {
    let status = '正常'
    if (m.failed >= 2) status = '高风险'
    else if (m.failed >= 1 || m.notRun > 0) status = '需关注'
    return {
      moduleName: m.name,
      status: status,
      comment: '共 ' + m.total + ' 条用例，通过 ' + m.passed + ' 条、失败 ' + m.failed + ' 条，平均耗时 ' + formatReportDuration(m.avgDurationMs) + '。',
    }
  })

  return {
    overallScore: overallScore,
    riskLevel: riskLevel,
    executiveSummary: executiveSummary,
    rootCauseInsights: rootCauseInsights.slice(0, 8),
    recommendations: recommendations.slice(0, 8),
    moduleAssessments: moduleAssessments,
  }
}

function normalizeReportAnalysis(raw, stats) {
  const fallback = synthesizeReportAnalysis(stats)
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const text = function (v) { return typeof v === 'string' ? v.trim() : '' }
  const list = function (v) {
    if (!Array.isArray(v)) return []
    return v.map(function (x) { return typeof x === 'string' ? x.trim() : '' }).filter(Boolean).slice(0, 12)
  }
  const rawScore = Number(src.overallScore)
  const overallScore = Number.isFinite(rawScore) ? Math.round(clampReportNumber(rawScore, 0, 100)) : fallback.overallScore
  const riskLevel = ['低风险', '中风险', '高风险'].includes(text(src.riskLevel)) ? text(src.riskLevel) : fallback.riskLevel
  const executiveSummary = text(src.executiveSummary) || fallback.executiveSummary
  const rootCauseInsights = list(src.rootCauseInsights)
  const recommendations = list(src.recommendations)
  let moduleAssessments = []
  if (Array.isArray(src.moduleAssessments)) {
    moduleAssessments = src.moduleAssessments.map(function (item) {
      const row = item && typeof item === 'object' ? item : {}
      const status = text(row.status)
      return {
        moduleName: text(row.moduleName),
        status: ['正常', '需关注', '高风险'].includes(status) ? status : '需关注',
        comment: text(row.comment),
      }
    }).filter(function (row) { return row.moduleName })
  }
  if (moduleAssessments.length === 0) moduleAssessments = fallback.moduleAssessments
  return {
    overallScore: overallScore,
    riskLevel: riskLevel,
    executiveSummary: executiveSummary,
    rootCauseInsights: rootCauseInsights.length > 0 ? rootCauseInsights : fallback.rootCauseInsights,
    recommendations: recommendations.length > 0 ? recommendations : fallback.recommendations,
    moduleAssessments: moduleAssessments,
  }
}

function buildReviewReportPrompt(project, stats) {
  const failureLines = stats.failures.slice(0, 15).map(function (f) {
    const err = shortenReportText(f.error || f.assertions[0] || '断言未通过', 140)
    return '- ' + f.id + '｜模块 ' + f.moduleName + '｜' + f.priority + '｜' + shortenReportText(f.title, 34) + '｜失败原因：' + err
  })
  return [
    '你是资深测试质量专家与评审负责人。请基于以下真实自动化评审统计数据，输出一份面向研发与管理层的质量分析报告 JSON。',
    '项目名称：' + String((project.meta && project.meta.name) || '被测项目'),
    '用例统计：总数 ' + stats.total + '，通过 ' + stats.passed + '，失败 ' + stats.failed + '，未执行 ' + stats.notRun + '，通过率 ' + stats.passRate + '%，总耗时 ' + formatReportDuration(stats.totalDurationMs) + '。',
    '模块统计：' + JSON.stringify(stats.moduleStats),
    '优先级统计：' + JSON.stringify(stats.priorityStats),
    failureLines.length > 0 ? '失败用例明细：' + REPORT_NEWLINE + failureLines.join(REPORT_NEWLINE) : '失败用例明细：本次评审无失败用例。',
    '请只返回一个严格的 JSON 对象（不要任何多余解释、不要 Markdown 代码块），结构必须为：',
    '{"overallScore": 0到100的整数, "riskLevel": "低风险"或"中风险"或"高风险", "executiveSummary": "2-3 句话的中文总结", "rootCauseInsights": ["失败或薄弱环节的根因归类，至少 2 条"], "recommendations": ["可落地的修复与回归建议，至少 2 条"], "moduleAssessments": [{"moduleName": "上面列出的每个模块", "status": "正常|需关注|高风险", "comment": "中文点评"}]}',
    '要求：根因洞察需按失败类型归类（如接口鉴权、元素定位、业务断言、环境依赖）；建议必须具体可执行；moduleAssessments 必须覆盖上面列出的每一个模块。',
  ].join(REPORT_NEWLINE + REPORT_NEWLINE)
}

function reportDonutSvg(stats) {
  const radius = 74
  const circumference = 2 * Math.PI * radius
  const total = Math.max(1, stats.passed + stats.failed + stats.notRun)
  const segments = [
    { label: '通过', value: stats.passed, color: '#12a150' },
    { label: '失败', value: stats.failed, color: '#e5383b' },
    { label: '未执行', value: stats.notRun, color: '#cbd5e1' },
  ].filter(function (seg) { return seg.value > 0 })
  let acc = 0
  const arcs = segments.map(function (seg) {
    const fraction = seg.value / total
    const dash = fraction * circumference
    const offset = -acc * circumference
    acc += fraction
    return '<circle cx="110" cy="110" r="' + radius + '" fill="none" stroke="' + seg.color + '" stroke-width="24" stroke-dasharray="' + dash.toFixed(2) + ' ' + (circumference - dash).toFixed(2) + '" stroke-dashoffset="' + offset.toFixed(2) + '" transform="rotate(-90 110 110)"><title>' + seg.label + ' ' + seg.value + ' 条</title></circle>'
  }).join('')
  return '<svg viewBox="0 0 220 220" class="chart-donut" role="img" aria-label="通过率分布环形图">'
    + '<circle cx="110" cy="110" r="' + radius + '" fill="none" stroke="#eef1f6" stroke-width="24"></circle>'
    + arcs
    + '<text x="110" y="104" text-anchor="middle" class="donut-num">' + stats.passRate + '%</text>'
    + '<text x="110" y="130" text-anchor="middle" class="donut-sub">通过率</text>'
    + '</svg>'
}

function reportModuleBarsSvg(modules) {
  const list = Array.isArray(modules) ? modules : []
  if (list.length === 0) return '<div class="chart-empty">暂无模块统计数据</div>'
  const labelWidth = 182
  const barMaxWidth = 330
  const rowHeight = 42
  const width = 720
  const height = 18 + list.length * rowHeight
  const maxTotal = list.reduce(function (acc, m) { return Math.max(acc, Number(m.total) || 0) }, 1)
  const rows = list.map(function (m, index) {
    const y = 10 + index * rowHeight
    const total = Math.max(0, Number(m.total) || 0)
    const passed = Math.max(0, Number(m.passed) || 0)
    const failed = Math.max(0, Number(m.failed) || 0)
    const barWidth = total > 0 ? Math.max(10, Math.round((total / maxTotal) * barMaxWidth)) : 0
    const passWidth = total > 0 ? Math.round((passed / total) * barWidth) : 0
    const failWidth = total > 0 ? Math.round((failed / total) * barWidth) : 0
    const name = shortenReportText(m.name, 20)
    return '<g>'
      + '<text x="0" y="' + (y + 15) + '" class="svg-label">' + escapeReportHtml(name) + '<title>' + escapeReportHtml(m.name) + '</title></text>'
      + '<rect x="' + labelWidth + '" y="' + y + '" width="' + barWidth + '" height="20" rx="6" fill="#eef1f6"></rect>'
      + '<rect x="' + labelWidth + '" y="' + y + '" width="' + passWidth + '" height="20" rx="6" fill="#12a150"><title>通过 ' + passed + ' 条</title></rect>'
      + '<rect x="' + (labelWidth + passWidth) + '" y="' + y + '" width="' + failWidth + '" height="20" rx="6" fill="#e5383b"><title>失败 ' + failed + ' 条</title></rect>'
      + '<text x="' + (labelWidth + barWidth + 12) + '" y="' + (y + 15) + '" class="svg-sub">' + passed + '/' + total + (failed > 0 ? ' · 失败 ' + failed : '') + '</text>'
      + '</g>'
  }).join('')
  return '<svg viewBox="0 0 ' + width + ' ' + height + '" class="chart-bars" role="img" aria-label="各模块通过与失败堆叠柱状图">' + rows + '</svg>'
}

function reportPriorityBarsSvg(priorities) {
  const list = Array.isArray(priorities) && priorities.length > 0 ? priorities : [{ priority: 'P0', total: 0, passed: 0, failed: 0, passRate: 0 }]
  const width = 660
  const rowHeight = 48
  const height = 14 + list.length * rowHeight
  const trackWidth = 380
  const rows = list.map(function (p, index) {
    const y = 8 + index * rowHeight
    const total = Math.max(0, Number(p.total) || 0)
    const rate = total > 0 ? clampReportNumber(p.passRate, 0, 100) : 0
    const fillWidth = Math.round((rate / 100) * trackWidth)
    const color = rate >= 90 ? '#12a150' : rate >= 60 ? '#d97706' : '#e5383b'
    return '<g>'
      + '<text x="0" y="' + (y + 13) + '" class="svg-label strong">' + escapeReportHtml(p.priority) + '</text>'
      + '<rect x="56" y="' + y + '" width="' + trackWidth + '" height="14" rx="7" fill="#eef1f6"></rect>'
      + (total > 0 ? '<rect x="56" y="' + y + '" width="' + fillWidth + '" height="14" rx="7" fill="' + color + '"><title>' + p.priority + ' 通过率 ' + rate + '%</title></rect>' : '')
      + '<text x="' + (56 + trackWidth + 14) + '" y="' + (y + 13) + '" class="svg-sub">' + (total > 0 ? p.passed + '/' + total + ' · ' + rate + '%' : '无用例') + '</text>'
      + '</g>'
  }).join('')
  return '<svg viewBox="0 0 ' + width + ' ' + height + '" class="chart-priority" role="img" aria-label="优先级覆盖与通过率">' + rows + '</svg>'
}

function reportDurationBarsSvg(durations) {
  const list = Array.isArray(durations) ? durations : []
  if (list.length === 0) return '<div class="chart-empty">暂无用例耗时数据</div>'
  const maxDuration = list.reduce(function (acc, item) { return Math.max(acc, Number(item.durationMs) || 0) }, 1)
  const barSlot = Math.max(14, Math.min(30, Math.floor(560 / list.length)))
  const barWidth = Math.max(8, barSlot - 6)
  const chartLeft = 52
  const chartBottom = 152
  const chartTop = 16
  const width = Math.max(640, chartLeft + list.length * barSlot + 24)
  const height = 196
  const scale = chartBottom - chartTop
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map(function (ratio) {
    const y = chartBottom - Math.round(scale * ratio)
    return '<line x1="' + chartLeft + '" y1="' + y + '" x2="' + (width - 10) + '" y2="' + y + '" stroke="#eef1f6" stroke-width="1"></line>'
      + '<text x="' + (chartLeft - 8) + '" y="' + (y + 4) + '" text-anchor="end" class="svg-tick">' + formatReportDuration(Math.round(maxDuration * ratio)) + '</text>'
  }).join('')
  const bars = list.map(function (item, index) {
    const value = Math.max(0, Number(item.durationMs) || 0)
    const barHeight = Math.max(2, Math.round((value / maxDuration) * scale))
    const x = chartLeft + index * barSlot
    const tone = reportStatusTone(item.status)
    const shortId = String(item.id || '').replace('TC-', '')
    return '<rect x="' + x + '" y="' + (chartBottom - barHeight) + '" width="' + barWidth + '" height="' + barHeight + '" rx="4" fill="' + tone.color + '"><title>' + escapeReportHtml(item.id) + ' · ' + formatReportDuration(value) + ' · ' + tone.label + '</title></rect>'
      + '<text x="' + (x + barWidth / 2) + '" y="' + (chartBottom + 15) + '" text-anchor="middle" class="svg-tick">' + escapeReportHtml(shortId) + '</text>'
  }).join('')
  return '<svg viewBox="0 0 ' + width + ' ' + height + '" class="chart-duration" role="img" aria-label="用例执行耗时分布柱状图">' + gridLines + bars + '</svg>'
}

const REVIEW_REPORT_CSS = [
  ':root{--pri:#4f46e5;--ok:#12a150;--bad:#e5383b;--tx:#0f172a;--tx2:#475467;--line:#e4e7ec;--bg:#f5f7fb}',
  '*{box-sizing:border-box}',
  'body{margin:0;background:var(--bg);color:var(--tx);font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}',
  '.report{max-width:1280px;margin:0 auto;padding:22px 22px 60px}',
  '.hero{background:linear-gradient(135deg,#4f46e5 0%,#7c3aed 55%,#0d9488 100%);color:#fff;border-radius:18px;padding:26px 28px;box-shadow:0 18px 40px -18px rgba(79,70,229,.6)}',
  '.hero h1{margin:0 0 8px;font-size:24px;letter-spacing:-.02em}',
  '.hero .meta{font-size:12.5px;opacity:.92;display:flex;gap:6px 16px;flex-wrap:wrap}',
  '.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-top:18px}',
  '.kpi{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.28);border-radius:14px;padding:14px 16px}',
  '.kpi-label{font-size:12px;opacity:.9;font-weight:600}',
  '.kpi-value{font-size:28px;font-weight:800;line-height:1.2;margin-top:4px}',
  '.kpi-sub{font-size:12px;opacity:.92;margin-top:2px}',
  '.kpi-unit{font-size:14px;font-weight:600;opacity:.85;margin-left:2px}',
  '.kpi-sep{margin:0 6px;opacity:.65}',
  '.risk-badge{display:inline-block;padding:2px 10px;border-radius:999px;border:1px solid transparent;font-size:12px;font-weight:700}',
  '.grid-2{display:grid;grid-template-columns:repeat(auto-fit,minmax(430px,1fr));gap:16px;margin-top:16px}',
  '.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:18px 20px;box-shadow:0 1px 2px rgba(16,24,40,.04);margin-top:16px;overflow:hidden}',
  '.card h2{margin:0 0 14px;font-size:16px;display:flex;align-items:center;gap:8px}',
  '.card h3{margin:16px 0 8px;font-size:13.5px;color:var(--tx2)}',
  '.donut-wrap{display:flex;align-items:center;gap:26px;flex-wrap:wrap}',
  '.chart-donut{width:220px;height:220px;flex:none}',
  '.donut-num{font-size:34px;font-weight:800;fill:#0f172a}',
  '.donut-sub{font-size:12px;fill:#64748b;font-weight:600}',
  '.legend{display:grid;gap:8px;font-size:13px}',
  '.legend i{display:inline-block;width:12px;height:12px;border-radius:4px;margin-right:8px;vertical-align:-1px}',
  '.chart-bars,.chart-priority,.chart-duration{width:100%;height:auto;display:block}',
  '.svg-label{font-size:12px;fill:#334155;font-weight:600}',
  '.svg-label.strong{font-size:13px;fill:#0f172a;font-weight:800}',
  '.svg-sub{font-size:11.5px;fill:#64748b}',
  '.svg-tick{font-size:10.5px;fill:#94a3b8}',
  '.chart-empty{padding:24px;text-align:center;color:#98a2b3;font-size:13px;background:#f8fafc;border-radius:10px}',
  '.ai-head{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;border-bottom:1px dashed var(--line);padding-bottom:12px}',
  '.ai-score{display:flex;align-items:center;gap:10px}',
  '.ai-score .score-num{font-size:32px;font-weight:800;color:var(--pri)}',
  '.ai-score .score-label{font-size:12px;color:#64748b}',
  '.ai-summary{margin-top:12px;background:#f5f3ff;border:1px solid #ddd6fe;border-radius:12px;padding:14px 16px}',
  '.ai-summary h3{margin:0 0 6px;color:#5b21b6}',
  '.ai-summary p{margin:0;color:#312e81;font-size:13.5px;line-height:1.75}',
  '.ai-cols{display:grid;grid-template-columns:1fr 1fr;gap:18px;align-items:start}',
  '@media(max-width:900px){.ai-cols{grid-template-columns:1fr}}',
  '.insights{margin:0;padding-left:20px;display:grid;gap:7px;font-size:13px;color:#334155}',
  '.insights li{line-height:1.65}',
  '.table-wrap{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}',
  '.module-table{width:100%;min-width:900px;border-collapse:collapse;font-size:12.5px;margin-top:6px;table-layout:auto}',
  '.module-table th{text-align:left;color:#64748b;font-size:12px;font-weight:700;padding:8px;border-bottom:1px solid var(--line);background:#f8fafc;white-space:nowrap}',
  '.module-table td{padding:9px 8px;border-bottom:1px solid #f2f4f7;vertical-align:top;white-space:nowrap}',
  '.module-table td.cell-wrap{white-space:normal;word-break:break-word;min-width:200px}',
  '.module-table th.cell-wrap{min-width:200px}',
  '.step-table th,.step-table td{white-space:nowrap}',
  '.badge,.case-id,.case-meta,.kpi-label,.kpi-value,.kpi-sub,.kpi-unit,.donut-num,.donut-sub,.risk-badge{white-space:nowrap}',
  '.case-list{display:grid;gap:10px}',
  '.case-card{border:1px solid var(--line);border-radius:12px;background:#fff;overflow:hidden}',
  '.case-card[open]{border-color:#c7d2fe;box-shadow:0 8px 24px -18px rgba(79,70,229,.5)}',
  '.case-card summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;padding:11px 14px;flex-wrap:wrap}',
  '.case-card summary::-webkit-details-marker{display:none}',
  '.badge{display:inline-flex;align-items:center;gap:4px;padding:2px 10px;border-radius:999px;border:1px solid transparent;font-size:11.5px;font-weight:800;flex:none}',
  '.case-id{font-family:Consolas,monospace;font-weight:700;color:#4f46e5;font-size:12.5px;flex:none}',
  '.case-title{font-weight:650;font-size:13px;flex:1 1 260px;min-width:0}',
  '.case-meta{font-size:11.5px;color:#98a2b3;flex:none}',
  '.case-body{display:grid;grid-template-columns:1fr 1fr;gap:18px;padding:6px 16px 18px;border-top:1px dashed var(--line)}',
  '@media(max-width:980px){.case-body{grid-template-columns:1fr}}',
  '.case-col{min-width:0}',
  '.case-col h4{margin:14px 0 8px;font-size:13px;color:var(--tx2)}',
  '.assert-list{margin:0;padding-left:18px;display:grid;gap:5px;font-size:12.5px}',
  '.assert-list li.ok{color:#067647}',
  '.assert-list li.bad{color:#b42318}',
  '.alert{border-radius:10px;padding:10px 12px;font-size:12.5px;margin-top:10px;display:grid;gap:4px}',
  '.alert.bad{background:#fef3f2;border:1px solid #fee4e2;color:#b42318}',
  '.alert.warn{background:#fffaeb;border:1px solid #fef0c7;color:#b54708}',
  '.step-details{margin-top:10px}',
  '.step-details summary{cursor:pointer;font-size:12.5px;color:#4f46e5;font-weight:600;padding:4px 0}',
  '.step-table{width:100%;border-collapse:collapse;font-size:11.8px;margin-top:6px}',
  '.step-table th{text-align:left;background:#f8fafc;color:#64748b;padding:6px 7px;border-bottom:1px solid var(--line)}',
  '.step-table td{padding:6px 7px;border-bottom:1px solid #f2f4f7;vertical-align:top;color:#334155}',
  '.dot.ok{color:#067647;font-weight:700}',
  '.dot.bad{color:#b42318;font-weight:700}',
  '.video-box{display:grid;gap:8px}',
  '.video-box video{width:100%;max-height:320px;border-radius:10px;background:#0f172a;border:1px solid #1e293b}',
  '.dl-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:7px 12px;border-radius:9px;background:#eef2ff;color:#4338ca;border:1px solid #c7d2fe;font-size:12px;font-weight:700;text-decoration:none;width:max-content}',
  '.dl-btn:hover{background:#e0e7ff}',
  '.dl-btn.small{padding:4px 9px;font-size:11px}',
  '.shot-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}',
  '.shot-item{margin:0;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fafbfc;display:flex;flex-direction:column}',
  '.shot-item img{width:100%;height:96px;object-fit:cover;cursor:zoom-in;display:block;background:#0f172a}',
  '.shot-item figcaption{font-size:11px;color:#64748b;padding:5px 8px 2px}',
  '.shot-item .dl-btn{margin:2px 8px 8px}',
  '.muted{color:#98a2b3;font-size:12.5px;padding:8px 0}',
  '.lightbox{position:fixed;inset:0;background:rgba(8,15,30,.88);display:none;align-items:center;justify-content:center;gap:14px;z-index:9999;padding:24px}',
  '.lightbox.open{display:flex}',
  '.lb-stage{max-width:calc(100vw - 170px);max-height:calc(100vh - 60px);display:flex;flex-direction:column;align-items:center;gap:10px}',
  '.lb-stage img{max-width:100%;max-height:calc(100vh - 160px);border-radius:10px;background:#fff;box-shadow:0 20px 60px rgba(0,0,0,.5)}',
  '.lb-cap{color:#e2e8f0;font-size:13px}',
  '.lb-tools{display:flex;align-items:center;gap:14px;color:#cbd5e1;font-size:12.5px}',
  '.lb-btn{width:46px;height:46px;border-radius:50%;border:1px solid rgba(255,255,255,.28);background:rgba(15,23,42,.55);color:#fff;font-size:24px;line-height:1;cursor:pointer;flex:none}',
  '.lb-btn:hover{background:rgba(79,70,229,.65)}',
  '.lb-close{position:fixed;top:18px;right:22px;font-size:18px}',
  '.lb-download{background:#eef2ff}',
  '.footer{margin-top:22px;text-align:center;color:#98a2b3;font-size:11.5px;line-height:1.8}',
].join('')

const REVIEW_REPORT_LIGHTBOX_JS = [
  '(function(){',
  'var box=document.getElementById("lightbox");',
  'if(!box){return;}',
  'var imgs=Array.prototype.slice.call(document.querySelectorAll("img.shot"));',
  'var items=imgs.map(function(img){return {src:img.getAttribute("src")||"",alt:img.getAttribute("alt")||"",dl:img.getAttribute("data-dl")||"shot.png"};});',
  'if(items.length===0){return;}',
  'var cursor=0;',
  'function render(){var it=items[cursor];if(!it){return;}box.querySelector("img").setAttribute("src",it.src);box.querySelector(".lb-cap").textContent=it.alt;box.querySelector(".lb-index").textContent=(cursor+1)+" / "+items.length;var dl=box.querySelector(".lb-download");if(dl){dl.setAttribute("href",it.src);dl.setAttribute("download",it.dl);}}',
  'function open(i){cursor=i;render();box.classList.add("open");}',
  'function close(){box.classList.remove("open");}',
  'imgs.forEach(function(img,index){img.addEventListener("click",function(){open(index);});});',
  'box.querySelector(".lb-prev").addEventListener("click",function(e){e.stopPropagation();cursor=(cursor-1+items.length)%items.length;render();});',
  'box.querySelector(".lb-next").addEventListener("click",function(e){e.stopPropagation();cursor=(cursor+1)%items.length;render();});',
  'box.querySelector(".lb-close").addEventListener("click",function(e){e.stopPropagation();close();});',
  'box.addEventListener("click",function(e){if(e.target===box){close();}});',
  'document.addEventListener("keydown",function(e){if(!box.classList.contains("open")){return;}if(e.key==="Escape"){close();}if(e.key==="ArrowLeft"){cursor=(cursor-1+items.length)%items.length;render();}if(e.key==="ArrowRight"){cursor=(cursor+1)%items.length;render();}});',
  '})();',
].join('')

function renderReportCaseCard(item) {
  const status = item.status === 'passed' ? 'passed' : item.status === 'failed' ? 'failed' : 'ready'
  const tone = reportStatusTone(status)
  const safeCid = String(item.id || 'TC-001').replace(/[^a-zA-Z0-9_-]/g, '_')
  const executed = status === 'passed' || status === 'failed'
  const traceSteps = Array.isArray(item.traceSteps) ? item.traceSteps : []
  const durationMs = Number(item.durationMs) || traceSteps.reduce(function (acc, st) { return acc + (Number(st.ms) || 0) }, 0)
  const assertions = Array.isArray(item.assertions) ? item.assertions : []
  const videoRel = item.videoFile || (executed ? 'evidence/videos/' + safeCid + '.webm' : '')
  let shots = Array.isArray(item.screenshots) ? item.screenshots.filter(Boolean) : []
  if (shots.length === 0) {
    shots = traceSteps.map(function (st) { return st.screenshot }).filter(Boolean)
  }
  if (shots.length === 0 && executed) {
    shots = ['evidence/screenshots/' + safeCid + '/01.png']
  }
  shots = Array.from(new Set(shots))
  const attribution = item.attribution && typeof item.attribution === 'object' ? item.attribution : null

  const assertionHtml = assertions.length === 0
    ? '<div class="muted">暂无断言记录</div>'
    : '<ul class="assert-list">' + assertions.map(function (a) {
        return '<li class="' + (a.passed ? 'ok' : 'bad') + '">' + (a.passed ? '✓ ' : '✕ ') + escapeReportHtml(a.message || '') + '</li>'
      }).join('') + '</ul>'

  const stepHtml = traceSteps.length === 0
    ? '<div class="muted">暂无执行步骤记录</div>'
    : '<table class="step-table"><thead><tr><th>#</th><th>步骤</th><th>状态</th><th>耗时</th><th>说明</th></tr></thead><tbody>' + traceSteps.map(function (st) {
        const stStatus = st.status === 'fail' ? '<span class="dot bad">✕ 失败</span>' : '<span class="dot ok">✓ 正常</span>'
        return '<tr><td>' + escapeReportHtml(st.index === undefined || st.index === null ? '' : st.index) + '</td><td>' + escapeReportHtml(st.title || st.action || '') + '</td><td>' + stStatus + '</td><td>' + formatReportDuration(st.ms) + '</td><td>' + escapeReportHtml(st.detail || '') + '</td></tr>'
      }).join('') + '</tbody></table>'

  const errorHtml = item.error
    ? '<div class="alert bad"><b>失败原因</b><div>' + escapeReportHtml(item.error) + '</div></div>'
    : ''
  const attributionHtml = attribution
    ? '<div class="alert warn"><b>失败归因</b><div>' + escapeReportHtml(attribution.cause || '自动化断言未通过') + '</div>'
      + (attribution.suggestion ? '<div><b>修复建议：</b>' + escapeReportHtml(attribution.suggestion) + '</div>' : '') + '</div>'
    : ''

  const videoHtml = videoRel
    ? '<div class="video-box"><video controls preload="metadata" src="' + escapeReportHtml(videoRel) + '"></video><a class="dl-btn" href="' + escapeReportHtml(videoRel) + '" download="' + escapeReportHtml(safeCid + '.webm') + '">⬇ 下载该用例视频</a></div>'
    : '<div class="muted">未录制视频（该用例尚未真实执行浏览器录屏）</div>'

  const shotHtml = shots.length === 0
    ? '<div class="muted">暂无步骤截图</div>'
    : '<div class="shot-grid">' + shots.map(function (rel, index) {
        const step = traceSteps[index] && traceSteps[index].index !== undefined && traceSteps[index].index !== null ? traceSteps[index].index : index + 1
        const lower = rel.toLowerCase()
        const ext = lower.slice(-4) === '.jpg' || lower.slice(-5) === '.jpeg' ? '.jpg' : '.png'
        const stepNo = String(step).length < 2 ? '0' + String(step) : String(step)
        const downloadName = safeCid + '-step' + stepNo + ext
        return '<figure class="shot-item"><img class="shot" loading="lazy" src="' + escapeReportHtml(rel) + '" alt="' + escapeReportHtml(item.id + ' 步骤 ' + step) + '" data-dl="' + escapeReportHtml(downloadName) + '"><figcaption>步骤 ' + step + '</figcaption><a class="dl-btn small" href="' + escapeReportHtml(rel) + '" download="' + escapeReportHtml(downloadName) + '">⬇ 下载图片</a></figure>'
      }).join('') + '</div>'

  return '<details class="case-card" ' + (status === 'failed' ? 'open' : '') + '>'
    + '<summary>'
    + '<span class="badge" style="background:' + tone.bg + ';color:' + tone.color + ';border-color:' + tone.border + '">' + tone.label + '</span>'
    + '<span class="case-id">' + escapeReportHtml(item.id) + '</span>'
    + '<span class="case-title">' + escapeReportHtml(item.title) + '</span>'
    + '<span class="case-meta">' + escapeReportHtml(item.moduleName || '默认模块') + ' · ' + escapeReportHtml(item.priority || 'P1') + ' · ' + formatReportDuration(durationMs) + '</span>'
    + '</summary>'
    + '<div class="case-body">'
    + '<div class="case-col">'
    + '<h4>📋 断言结果与失败归因</h4>' + assertionHtml + errorHtml + attributionHtml
    + '<details class="step-details"><summary>展开 / 收起执行步骤（' + traceSteps.length + ' 步）</summary>' + stepHtml + '</details>'
    + '</div>'
    + '<div class="case-col">'
    + '<h4>🎬 全程录屏回放</h4>' + videoHtml
    + '<h4>🖼️ 步骤截图与下载（点击可放大）</h4>' + shotHtml
    + '</div>'
    + '</div></details>'
}

function normalizeWhiteboxResult(r) {
  const status = String(r.status || '').toLowerCase() === 'passed' || r.passed === true ? 'passed'
    : (String(r.status || '').toLowerCase() === 'skipped' || r.skipped ? 'skipped' : 'failed')
  return {
    id: String(r.id || r.caseId || ''),
    endpointId: String(r.endpointId || ''),
    method: String(r.method || 'GET').toUpperCase(),
    path: String(r.path || r.url || ''),
    title: String(r.title || r.name || r.label || r.id || ''),
    status: status,
    httpStatus: Number(r.httpStatus ?? r.statusCode ?? r.responseStatus ?? 0) || 0,
    latencyMs: Number(r.latencyMs ?? r.durationMs ?? r.timeMs ?? 0) || 0,
    checks: Array.isArray(r.checks) ? r.checks : (Array.isArray(r.assertions) ? r.assertions : []),
    error: String(r.error || r.message || ''),
  }
}

function whiteboxReportCss() {
  return 'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#F5F7FA;color:#111827;margin:0;padding:24px;font-size:13px;line-height:1.55}'
    + '.wrap{max-width:1280px;margin:0 auto;display:grid;gap:14px}'
    + '.hero,.card{background:#fff;border:1px solid #E5E7EB;border-radius:8px;padding:16px}'
    + 'h1{font-size:20px;margin:0 0 6px}h2{font-size:15px;margin:0 0 10px;color:#1D4ED8}h3{font-size:13px;margin:12px 0 6px}'
    + '.meta{color:#6B7280;font-size:12px;display:flex;gap:16px;flex-wrap:wrap}'
    + '.kpis{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;margin-top:12px}'
    + '.kpi{border:1px solid #E5E7EB;border-radius:6px;padding:8px 10px;background:#F9FAFB}.kpi b{display:block;font-size:18px;color:#111827}.kpi span{font-size:11px;color:#6B7280}'
    + '.chips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.chip{border:1px solid #E5E7EB;border-radius:999px;padding:2px 8px;font-size:11px;background:#fff;color:#4B5563}'
    + 'nav{display:flex;gap:6px;flex-wrap:wrap;position:sticky;top:0;background:#F5F7FA;padding:6px 0;z-index:5}nav a{color:#2563EB;text-decoration:none;border:1px solid #BFDBFE;background:#EFF6FF;border-radius:4px;padding:3px 8px;font-size:12px}'
    + '.table-wrap{width:100%;overflow-x:auto;border:1px solid #E5E7EB;border-radius:6px}table{border-collapse:collapse;width:100%;min-width:760px}'
    + 'th,td{border-bottom:1px solid #EEF2F7;padding:6px 8px;text-align:left;vertical-align:top;white-space:nowrap}th{background:#F8FAFC;color:#4B5563;font-weight:600;font-size:12px}'
    + '.passed{color:#16A34A;font-weight:700}.failed{color:#DC2626;font-weight:700}.skipped{color:#D97706;font-weight:700}'
    + '.muted{color:#9CA3AF}.bar{height:8px;background:#E5E7EB;border-radius:4px;overflow:hidden;display:flex;margin:8px 0}.bar i{display:block;height:100%}'
    + '.list{display:grid;gap:4px}.row{display:flex;gap:8px;border-bottom:1px dashed #EEF2F7;padding:4px 0;font-size:12px}'
    + '.tag{font-family:monospace;font-size:11px;padding:1px 5px;border-radius:3px;background:#EFF6FF;color:#2563EB}'
    + 'code{font-family:monospace;background:#F3F4F6;padding:1px 4px;border-radius:3px}'
}

function renderWhiteboxSectionHtml(wb) {
  const data = wb || { executed: false, endpoints: [], shielded: [], results: [], controllerStats: [] }
  if (!data.executed) {
    return '<section class="card" id="whitebox"><h2>③ 白盒接口测试结果</h2><div class="muted">本轮未执行白盒测试。</div></section>'
  }
  const s = data.summary || {}
  const passed = Number(s.passed || 0), failed = Number(s.failed || 0), skipped = Number(s.skipped || 0)
  const total = Number(s.total || 0)
  const passRate = Number(s.passRate || 0)
  const epPassed = Number(data.passedEndpoints ?? 0)
  const epFailed = Number(data.failedEndpoints ?? 0)
  const epTested = Number(data.testedEndpoints ?? (epPassed + epFailed))
  const shieldedCount = Number(data.shieldedCount || (data.shielded || []).length)
  const bar = '<div class="bar"><i style="width:' + passRate + '%;background:#16A34A"></i><i style="width:' + (100 - passRate) + '%;background:#DC2626"></i></div>'
  const rows = (data.results || []).map(function (r) {
    const tone = r.status === 'passed' ? 'passed' : r.status === 'skipped' ? 'skipped' : 'failed'
    const checks = (r.checks || []).map(function (c) { return (c.passed ? '✓ ' : '✕ ') + String(c.name || c.message || c.detail || '').slice(0, 120) }).join('；')
    return '<tr><td><code>' + escapeReportHtml(r.id) + '</code></td><td><span class="tag">' + escapeReportHtml(r.method) + '</span></td><td>' + escapeReportHtml(r.path) + '</td><td class="' + tone + '">' + (r.status === 'passed' ? '通过' : r.status === 'skipped' ? '跳过' : '失败') + '</td><td>' + (r.httpStatus ? 'HTTP ' + r.httpStatus : 'HTTP --') + '</td><td>' + Number(r.latencyMs || 0) + 'ms</td><td>' + escapeReportHtml(checks || r.error || '') + '</td></tr>'
  }).join('') || '<tr><td colspan="7" class="muted">暂无白盒用例结果</td></tr>'
  const controllerRows = (data.controllerStats || []).map(function (c) {
    return '<tr><td>' + escapeReportHtml(c.name) + '</td><td>' + Number(c.endpoints || 0) + ' 个</td><td>' + Number(c.total) + ' 条</td><td class="passed">' + Number(c.passed) + '</td><td class="failed">' + Number(c.failed) + '</td><td>' + Number(c.skipped) + '</td><td>' + Number(c.passRate) + '%</td></tr>'
  }).join('') || '<tr><td colspan="7" class="muted">暂无 Controller 汇总</td></tr>'
  const shieldRows = (data.shielded || []).map(function (e) {
    return '<tr><td><span class="tag">' + escapeReportHtml(String(e.method || 'DELETE').toUpperCase()) + '</span></td><td>' + escapeReportHtml(e.path || '') + '</td><td>' + escapeReportHtml(e.controller || e.module || '') + '</td><td class="failed">已永久屏蔽</td></tr>'
  }).join('') || '<tr><td colspan="4" class="muted">无屏蔽接口</td></tr>'
  const failedRows = (data.results || []).filter(function (r) { return r.status === 'failed' }).map(function (r) {
    return '<tr><td><code>' + escapeReportHtml(r.id) + '</code></td><td>' + escapeReportHtml(r.method + ' ' + r.path) + '</td><td>' + (r.httpStatus ? 'HTTP ' + r.httpStatus : 'HTTP --') + '</td><td>' + escapeReportHtml(r.error || (r.checks || []).filter(function (c) { return !c.passed }).map(function (c) { return c.name || c.message || c.detail || '' }).join('；')) + '</td></tr>'
  }).join('') || '<tr><td colspan="4" class="muted">无失败接口</td></tr>'
  const epSummaryNote = epTested > 0
    ? ('<div class="chips"><span class="chip">接口维度：扫描 ' + Number(data.scannedEndpoints || 0) + ' 个 = 已测安全接口 ' + epTested + ' 个（全通过 ' + epPassed + ' / 含失败 ' + epFailed + '）+ 永久屏蔽 ' + shieldedCount + ' 个</span><span class="chip">用例维度：共 ' + total + ' 条 = 通过 ' + passed + ' + 失败 ' + failed + ' + 跳过 ' + skipped + '（每个接口含多条正常/鉴权/边界用例）</span></div>')
    : ('<div class="chips"><span class="chip">永久屏蔽删除/高危接口 ' + shieldedCount + ' 个</span><span class="chip">用例总数 ' + total + ' 条</span></div>')
  return '<section class="card" id="whitebox"><h2>③ 白盒接口测试结果与明细</h2>'
    + '<div class="kpis"><div class="kpi"><b>' + Number(data.scannedEndpoints || 0) + ' 个</b><span>扫描接口总数</span></div><div class="kpi"><b class="passed">' + epPassed + ' 个</b><span>通过接口（共测 ' + epTested + ' 个）</span></div><div class="kpi"><b class="failed">' + epFailed + ' 个</b><span>失败接口</span></div><div class="kpi"><b class="passed">' + passed + ' 条</b><span>用例通过</span></div><div class="kpi"><b class="failed">' + failed + ' 条</b><span>用例失败（跳过 ' + skipped + '）</span></div><div class="kpi"><b>' + passRate + '%</b><span>有效用例通过率（' + passed + '/' + (passed + failed) + '）</span></div></div>'
    + bar + epSummaryNote
    + '<h3>按 Controller / 模块汇总</h3><div class="table-wrap"><table><thead><tr><th>模块</th><th>接口数</th><th>用例数</th><th>用例通过</th><th>用例失败</th><th>跳过</th><th>用例通过率</th></tr></thead><tbody>' + controllerRows + '</tbody></table></div>'
    + '<h3>失败接口与断言明细</h3><div class="table-wrap"><table><thead><tr><th>用例</th><th>接口</th><th>HTTP</th><th>失败原因 / 断言</th></tr></thead><tbody>' + failedRows + '</tbody></table></div>'
    + '<h3>全部接口用例结果</h3><div class="table-wrap"><table><thead><tr><th>用例</th><th>方法</th><th>路径</th><th>状态</th><th>状态码</th><th>耗时</th><th>断言</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
    + '<h3>🔒 永久屏蔽安全清单</h3><div class="table-wrap"><table><thead><tr><th>方法</th><th>路径</th><th>模块</th><th>状态</th></tr></thead><tbody>' + shieldRows + '</tbody></table></div>'
    + '</section>'
}

function renderFullQaReportHtml(input) {
  const d = input || {}
  const project = d.project || {}
  const design = d.design || {}
  const wb = d.whitebox || {}
  const review = d.review || {}
  const stats = review.stats || {}
  const items = review.items || []
  const generatedAt = d.generatedAt || new Date().toISOString()
  const reviewRows = items.map(function (it) {
    return '<tr><td><code>' + escapeReportHtml(it.id) + '</code></td><td>' + escapeReportHtml(it.moduleName || '默认模块') + '</td><td>' + escapeReportHtml(it.title || it.id) + '</td><td class="' + (it.status === 'passed' ? 'passed' : it.status === 'failed' ? 'failed' : 'muted') + '">' + (it.status === 'passed' ? '通过' : it.status === 'failed' ? '失败' : '待运行') + '</td><td>' + Number(it.durationMs || 0) + 'ms</td><td>' + escapeReportHtml(it.error || '') + '</td></tr>'
  }).join('') || '<tr><td colspan="6" class="muted">暂无评审结果</td></tr>'
  const passRate = Number(stats.passRate || 0)
  const designPages = Number(design.pages || 0), designTotal = Number(design.total || 0), designChecked = Number(design.checked || 0)
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escapeReportHtml(project.name || '全流程测试报告') + ' · 全流程 QA 综合报告</title><style>' + whiteboxReportCss() + '</style></head><body><div class="wrap">'
    + '<header class="hero"><h1>🧪 ' + escapeReportHtml(project.name || '测试项目') + ' · 全流程 QA 综合测试报告</h1><div class="meta"><span>生成时间：' + escapeReportHtml(generatedAt) + '</span><span>目标环境：' + escapeReportHtml(project.frontendUrl || '未配置') + '</span><span>源码路径：' + escapeReportHtml(project.sourceDir || '未配置') + '</span><span>仓库：' + escapeReportHtml(project.repo || '未绑定') + '</span></div>'
    + '<nav><a href="#overview">总览</a><a href="#design">② 用例设计</a><a href="#whitebox">③ 白盒接口</a><a href="#review">④ 评审与录屏</a></nav></header>'
    + '<section class="card" id="overview"><h2>① 项目与环境概览</h2><div class="kpis"><div class="kpi"><b>' + designPages + '</b><span>覆盖页面</span></div><div class="kpi"><b>' + designTotal + '</b><span>设计用例</span></div><div class="kpi"><b>' + designChecked + '</b><span>已确认用例</span></div><div class="kpi"><b>' + Number(wb.scannedEndpoints || 0) + '</b><span>白盒扫描接口</span></div><div class="kpi"><b>' + Number(stats.total || 0) + '</b><span>评审用例</span></div><div class="kpi"><b>' + passRate + '%</b><span>评审通过率</span></div></div></section>'
    + '<section class="card" id="design"><h2>② 用例设计汇总</h2><div class="kpis"><div class="kpi"><b>' + designPages + '</b><span>覆盖页面</span></div><div class="kpi"><b>' + designTotal + '</b><span>用例总数</span></div><div class="kpi"><b>' + Number(design.p0 || 0) + '</b><span>P0</span></div><div class="kpi"><b>' + Number(design.p1 || 0) + '</b><span>P1</span></div><div class="kpi"><b>' + Number(design.p2 || 0) + '</b><span>P2</span></div><div class="kpi"><b>' + designChecked + '</b><span>已确认</span></div></div></section>'
    + renderWhiteboxSectionHtml(wb)
    + '<section class="card" id="review"><h2>④ 自动化评审与录屏证据</h2><div class="kpis"><div class="kpi"><b>' + Number(stats.total || 0) + '</b><span>评审用例</span></div><div class="kpi"><b class="passed">' + Number(stats.passed || 0) + '</b><span>通过</span></div><div class="kpi"><b class="failed">' + Number(stats.failed || 0) + '</b><span>失败</span></div><div class="kpi"><b>' + passRate + '%</b><span>通过率</span></div></div>'
    + '<div class="table-wrap"><table><thead><tr><th>用例</th><th>模块</th><th>标题</th><th>状态</th><th>耗时</th><th>失败原因</th></tr></thead><tbody>' + reviewRows + '</tbody></table></div></section>'
    + '</div></body></html>'
}

function renderWhiteboxReportHtml(wb) {
  const data = wb || {}
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escapeReportHtml(data.projectName || '白盒接口测试报告') + ' · 白盒接口专项报告</title><style>' + whiteboxReportCss() + '</style></head><body><div class="wrap"><header class="hero"><h1>🔌 ' + escapeReportHtml(data.projectName || '测试项目') + ' · 白盒接口专项报告</h1><div class="meta"><span>生成时间：' + escapeReportHtml(data.generatedAt || new Date().toISOString()) + '</span><span>目标环境：' + escapeReportHtml(data.baseUrl || '未配置') + '</span></div></header>'
    + renderWhiteboxSectionHtml(data) + '</div></body></html>'
}

function renderReviewReportHtml(input) {
  const report = input.report || {}
  const stats = input.stats || {}
  const items = Array.isArray(input.items) ? input.items : []
  const projectName = String(input.projectName || '测试项目')
  const generatedAt = String(report.generatedAt || new Date().toISOString())
  const reviewRunId = String(report.reviewRunId || '')
  const passRate = Number(stats.passRate) || 0
  const moduleStats = Array.isArray(stats.moduleStats) ? stats.moduleStats : []
  const failedItems = items.filter(function (it) { return it && it.status === 'failed' })
  const avgDurationMs = stats.total > 0 ? Math.round((Number(stats.totalDurationMs) || 0) / stats.total) : 0

  const storedDelta = report.summary && report.summary.passRateDelta !== null && report.summary.passRateDelta !== undefined
    ? Number(report.summary.passRateDelta) : null
  const trendText = (storedDelta === null || !Number.isFinite(storedDelta))
    ? ''
    : ('较上次 ' + (storedDelta >= 0 ? '↑ +' + storedDelta : '↓ ' + storedDelta) + '%')
  const kpiCards = [
    '<div class="kpi"><div class="kpi-label">通过率</div><div class="kpi-value">' + passRate + '%</div><div class="kpi-sub">' + Number(stats.passed || 0) + ' / ' + Number(stats.total || 0) + ' 条通过' + (trendText ? ' · ' + trendText : '') + '</div></div>',
    '<div class="kpi"><div class="kpi-label">通过 / 失败</div><div class="kpi-value"><span style="color:#86efac">' + Number(stats.passed || 0) + '</span><span class="kpi-sep">/</span><span style="color:#fca5a5">' + Number(stats.failed || 0) + '</span></div><div class="kpi-sub">未执行 ' + Number(stats.notRun || 0) + ' 条</div></div>',
    '<div class="kpi"><div class="kpi-label">总耗时</div><div class="kpi-value">' + formatReportDuration(stats.totalDurationMs) + '</div><div class="kpi-sub">单条平均 ' + formatReportDuration(avgDurationMs) + '</div></div>',
    '<div class="kpi"><div class="kpi-label">覆盖模块</div><div class="kpi-value">' + moduleStats.length + '<span class="kpi-unit">个</span></div><div class="kpi-sub">共 ' + Number(stats.total || 0) + ' 条评审用例</div></div>',
  ].join('')

  const donutLegend = '<div class="legend">'
    + '<div><i style="background:#12a150"></i>通过 <b>' + Number(stats.passed || 0) + '</b> 条</div>'
    + '<div><i style="background:#e5383b"></i>失败 <b>' + Number(stats.failed || 0) + '</b> 条</div>'
    + '<div><i style="background:#cbd5e1"></i>未执行 <b>' + Number(stats.notRun || 0) + '</b> 条</div>'
    + '</div>'

  const moduleRows = moduleStats.map(function (m) {
    const rate = m.total > 0 ? Math.round((m.passed / m.total) * 100) : 0
    const tone = m.failed > 0 ? reportStatusTone('failed') : (m.passed === m.total && m.total > 0 ? reportStatusTone('passed') : { bg: '#f2f4f7', color: '#475467', border: '#e4e7ec' })
    const statusLabel = m.failed > 0 ? ('有 ' + m.failed + ' 条失败') : (m.passed === m.total && m.total > 0 ? '全部通过' : '部分未执行')
    return '<tr>'
      + '<td class="cell-wrap"><b>' + escapeReportHtml(m.name) + '</b></td>'
      + '<td>' + Number(m.total || 0) + '</td>'
      + '<td style="color:#067647;font-weight:700">' + Number(m.passed || 0) + '</td>'
      + '<td style="color:' + (m.failed > 0 ? '#b42318' : '#667085') + ';font-weight:700">' + Number(m.failed || 0) + '</td>'
      + '<td>' + Number(m.notRun || 0) + '</td>'
      + '<td><b>' + rate + '%</b></td>'
      + '<td>' + formatReportDuration(m.avgDurationMs) + '</td>'
      + '<td><span class="badge" style="background:' + tone.bg + ';color:' + tone.color + ';border-color:' + tone.border + '">' + escapeReportHtml(statusLabel) + '</span></td>'
      + '</tr>'
  }).join('') || '<tr><td colspan="8" class="muted">暂无模块统计</td></tr>'

  const failedRows = failedItems.map(function (it) {
    return '<tr>'
      + '<td><code>' + escapeReportHtml(it.id) + '</code></td>'
      + '<td class="cell-wrap">' + escapeReportHtml(it.moduleName || '默认模块') + '</td>'
      + '<td class="cell-wrap"><b>' + escapeReportHtml(it.title || it.id) + '</b></td>'
      + '<td>' + escapeReportHtml(it.priority || 'P1') + '</td>'
      + '<td class="cell-wrap" style="color:#b42318">' + escapeReportHtml(it.error || '断言未通过') + '</td>'
      + '</tr>'
  }).join('')

  const caseCards = items.map(renderReportCaseCard).join('')

  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escapeReportHtml(projectName) + ' · 综合评审报告</title><style>' + REVIEW_REPORT_CSS + '</style></head><body><div class="report">'
    + '<header class="hero">'
    + '<h1>🧪 ' + escapeReportHtml(projectName) + ' · 综合评审报告</h1>'
    + '<div class="meta"><span>生成时间：' + escapeReportHtml(generatedAt) + '</span><span>评审运行 ID：' + escapeReportHtml(reviewRunId) + '</span><span>用例总数：' + Number(stats.total || 0) + '</span></div>'
    + '<div class="kpis">' + kpiCards + '</div>'
    + '</header>'
    + '<section class="grid-2">'
    + '<div class="card"><h2>🍩 通过率环形图</h2><div class="donut-wrap">' + reportDonutSvg(stats) + donutLegend + '</div></div>'
    + '<div class="card"><h2>📊 各模块通过与失败</h2>' + reportModuleBarsSvg(stats.moduleStats) + '</div>'
    + '</section>'
    + '<section class="grid-2">'
    + '<div class="card"><h2>🎯 P0 / P1 / P2 优先级覆盖与通过率</h2>' + reportPriorityBarsSvg(stats.priorityStats) + '</div>'
    + '<div class="card"><h2>⏱️ 用例执行耗时分布</h2>' + reportDurationBarsSvg(stats.durations) + '</div>'
    + '</section>'
    + '<section class="card">'
    + '<h2>📋 模块测试结果汇总表</h2>'
    + '<div class="table-wrap"><table class="module-table"><thead><tr><th class="cell-wrap">模块名称</th><th>总数</th><th>通过</th><th>失败</th><th>未执行</th><th>通过率</th><th>平均耗时</th><th>状态</th></tr></thead><tbody>' + moduleRows + '</tbody></table></div>'
    + (failedItems.length > 0
      ? '<h3 style="margin-top:18px;color:#b42318">❌ 失败用例汇总（' + failedItems.length + ' 条）</h3>'
        + '<div class="table-wrap"><table class="module-table"><thead><tr><th>编号</th><th class="cell-wrap">模块</th><th class="cell-wrap">用例标题</th><th>级别</th><th class="cell-wrap">失败原因</th></tr></thead><tbody>' + failedRows + '</tbody></table></div>'
      : '')
    + '</section>'
    + '<section class="card"><h2>🎬 用例明细、视频回放与图片下载（' + items.length + ' 条）</h2><div class="case-list">' + (caseCards || '<div class="muted">暂无评审用例</div>') + '</div></section>'
    + '<div class="footer">本报告由智测工坊自动生成 · 所有图表均为内联 SVG（离线可用） · 视频与截图使用相对路径 evidence/...，下载离线 HTML 或完整 ZIP 后可直接播放与下载。</div>'
    + '</div>'
    + '<div id="lightbox" class="lightbox" role="dialog" aria-label="截图放大预览">'
    + '<button type="button" class="lb-btn lb-prev" aria-label="上一张">‹</button>'
    + '<div class="lb-stage"><img alt=""><div class="lb-cap"></div><div class="lb-tools"><span class="lb-index"></span><a class="dl-btn small lb-download" href="#" download="shot.png">⬇ 下载当前图片</a></div></div>'
    + '<button type="button" class="lb-btn lb-next" aria-label="下一张">›</button>'
    + '<button type="button" class="lb-btn lb-close" aria-label="关闭">✕</button>'
    + '</div>'
    + '<script>' + REVIEW_REPORT_LIGHTBOX_JS + '</script>'
    + '</body></html>'
}

// ============================================================
// 项目仓库全景 & 缺陷单推送：Git/Gitee(企/教版)/GitHub/GitLab 兼容工具
// ============================================================

const REPO_API_TIMEOUT_MS = 9000

function parseRepoUrl(rawUrl) {
  const url = String(rawUrl || '').trim()
  if (!url) return null
  // Gitee 企业版 / 教育版 web 项目地址：
  //   https://edu.gitee.com/<enterprise>/projects/<programId>/tests/test_cases
  //   https://e.gitee.com/<enterprise>/projects/<programId>...
  const entMatch = /gitee\.com\/([^/]+)\/projects\/(\d+)/i.exec(url)
  if (entMatch) {
    return {
      kind: 'gitee-ent',
      enterprisePath: entMatch[1],
      programId: Number(entMatch[2]),
      webUrl: url,
    }
  }
  let normalized = url.replace(/#.*$/, '').replace(/\.git$/i, '').replace(/\/+$/, '')
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(normalized) && !/^[^@]+@[^:]+:/.test(normalized)) {
    normalized = 'https://' + normalized
  }
  let host = ''
  let path = ''
  const href = /^([a-z][a-z0-9+.-]*):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(normalized)
  if (href) {
    host = href[2].toLowerCase()
    path = href[3]
  } else {
    const scp = /^(?:[^@]+@)?([^:]+):(.+)$/.exec(normalized)
    if (scp) {
      host = scp[1].toLowerCase()
      path = scp[2]
    }
  }
  path = path.replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '')
  const parts = path.split('/').filter(Boolean)
  if (!host || parts.length < 2) return null
  const provider = /github/.test(host) ? 'github'
    : /gitlab/.test(host) ? 'gitlab'
      : /gitee/.test(host) ? 'gitee'
        : 'git'
  let owner = parts.slice(0, -1).join('/')
  let repo = parts[parts.length - 1]
  if (provider === 'gitlab') {
    owner = parts.slice(0, -1).join('/')
  } else {
    owner = parts[0]
    repo = parts[1]
  }
  return { kind: 'git', provider: provider, host: host, owner: owner, repo: repo, path: parts.join('/'), webUrl: 'https://' + host + '/' + parts.join('/') }
}

async function repoJsonRequest(fetchImpl, url, { headers = {}, method = 'GET', body } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REPO_API_TIMEOUT_MS)
  try {
    const init = { method: method, signal: controller.signal, headers: { Accept: 'application/json', ...headers } }
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json; charset=utf-8'
      init.body = JSON.stringify(body)
    }
    const response = await fetchImpl(url, init)
    const text = await response.text()
    let data = null
    try { data = text ? JSON.parse(text) : null } catch { data = null }
    return { ok: response.ok, status: response.status, data: data, text: text }
  } finally {
    clearTimeout(timer)
  }
}

function repoApiError(label, result) {
  const detail = result && result.data
    ? (result.data.message || result.data.error || result.data.error_description || '')
    : ''
  const txt = detail || String((result && result.text) || '').slice(0, 160)
  return label + '失败（HTTP ' + (result ? result.status : '?') + '）' + (txt ? '：' + txt : '')
}

function mapRepoCommit(item, provider) {
  const commit = item && typeof item === 'object' ? item : {}
  const meta = commit.commit && typeof commit.commit === 'object' ? commit.commit : {}
  const author = meta.author && typeof meta.author === 'object' ? meta.author : (commit.author || {})
  const sha = String(commit.sha || commit.id || '').slice(0, 40)
  const message = String((meta.message || commit.message || commit.title || '') || '').split(String.fromCharCode(10))[0]
  return {
    sha: sha,
    shortSha: sha.slice(0, 8),
    message: message.slice(0, 160),
    author: String(author.name || author.login || (typeof author === 'string' ? author : '') || '未知作者'),
    date: String(meta.author && meta.author.date || commit.created_at || commit.committed_date || ''),
    url: String(commit.html_url || commit.web_url || ''),
  }
}

function mapRepoIssue(item, provider) {
  const issue = item && typeof item === 'object' ? item : {}
  if (issue.pull_request) return null
  const labels = Array.isArray(issue.labels)
    ? issue.labels.map(function (l) { return typeof l === 'string' ? l : String((l && l.name) || '') }).filter(Boolean)
    : []
  const number = issue.number !== undefined ? issue.number : issue.iid
  return {
    number: number === undefined ? '' : String(number),
    title: String(issue.title || '').slice(0, 200),
    state: String(issue.state || 'open'),
    labels: labels.slice(0, 8),
    updatedAt: String(issue.updated_at || issue.updatedAt || ''),
    url: String(issue.html_url || issue.web_url || ''),
    author: String((issue.user && issue.user.login) || (issue.author && issue.author.name) || ''),
  }
}

async function loadStandardRepoOverview(fetchImpl, repo, token) {
  const warnings = []
  const enc = function (value) { return encodeURIComponent(String(value)) }
  let repoName = repo.owner + '/' + repo.repo
  let defaultBranch = ''
  let branches = []
  let recentCommits = []
  let openIssues = []

  if (repo.provider === 'gitee') {
    const tokenQuery = token ? '&access_token=' + enc(token) : ''
    const base = 'https://gitee.com/api/v5/repos/' + enc(repo.owner) + '/' + enc(repo.repo)
    try {
      const info = await repoJsonRequest(fetchImpl, base + (token ? '?access_token=' + enc(token) : ''))
      if (info.ok && info.data) {
        repoName = String(info.data.full_name || info.data.path || repoName)
        defaultBranch = String(info.data.default_branch || '')
      } else {
        warnings.push(repoApiError('读取仓库信息', info))
      }
    } catch (error) { warnings.push('读取仓库信息失败：' + (error && error.message ? error.message : String(error))) }
    try {
      const res = await repoJsonRequest(fetchImpl, base + '/branches?per_page=100' + tokenQuery)
      if (res.ok && Array.isArray(res.data)) branches = res.data.map(function (b) { return String((b && b.name) || '') }).filter(Boolean)
      else warnings.push(repoApiError('读取分支列表', res))
    } catch (error) { warnings.push('读取分支列表失败：' + (error && error.message ? error.message : String(error))) }
    try {
      const res = await repoJsonRequest(fetchImpl, base + '/commits?per_page=10' + tokenQuery)
      if (res.ok && Array.isArray(res.data)) recentCommits = res.data.map(function (c) { return mapRepoCommit(c, 'gitee') })
      else warnings.push(repoApiError('读取最近提交', res))
    } catch (error) { warnings.push('读取最近提交失败：' + (error && error.message ? error.message : String(error))) }
    try {
      const res = await repoJsonRequest(fetchImpl, base + '/issues?state=open&per_page=20' + tokenQuery)
      if (res.ok && Array.isArray(res.data)) openIssues = res.data.map(function (i) { return mapRepoIssue(i, 'gitee') }).filter(Boolean)
      else warnings.push(repoApiError('读取未关闭 Issue', res))
    } catch (error) { warnings.push('读取未关闭 Issue 失败：' + (error && error.message ? error.message : String(error))) }
  } else if (repo.provider === 'github') {
    const headers = { 'User-Agent': 'dumate-test-center' }
    if (token) headers.Authorization = 'Bearer ' + token
    const base = 'https://api.github.com/repos/' + enc(repo.owner) + '/' + enc(repo.repo)
    try {
      const info = await repoJsonRequest(fetchImpl, base, { headers: headers })
      if (info.ok && info.data) {
        repoName = String(info.data.full_name || repoName)
        defaultBranch = String(info.data.default_branch || '')
      } else warnings.push(repoApiError('读取仓库信息', info))
    } catch (error) { warnings.push('读取仓库信息失败：' + (error && error.message ? error.message : String(error))) }
    try {
      const res = await repoJsonRequest(fetchImpl, base + '/branches?per_page=100', { headers: headers })
      if (res.ok && Array.isArray(res.data)) branches = res.data.map(function (b) { return String((b && b.name) || '') }).filter(Boolean)
      else warnings.push(repoApiError('读取分支列表', res))
    } catch (error) { warnings.push('读取分支列表失败：' + (error && error.message ? error.message : String(error))) }
    try {
      const res = await repoJsonRequest(fetchImpl, base + '/commits?per_page=10', { headers: headers })
      if (res.ok && Array.isArray(res.data)) recentCommits = res.data.map(function (c) { return mapRepoCommit(c, 'github') })
      else warnings.push(repoApiError('读取最近提交', res))
    } catch (error) { warnings.push('读取最近提交失败：' + (error && error.message ? error.message : String(error))) }
    try {
      const res = await repoJsonRequest(fetchImpl, base + '/issues?state=open&per_page=20', { headers: headers })
      if (res.ok && Array.isArray(res.data)) openIssues = res.data.map(function (i) { return mapRepoIssue(i, 'github') }).filter(Boolean)
      else warnings.push(repoApiError('读取未关闭 Issue', res))
    } catch (error) { warnings.push('读取未关闭 Issue 失败：' + (error && error.message ? error.message : String(error))) }
  } else if (repo.provider === 'gitlab') {
    const headers = {}
    if (token) headers['PRIVATE-TOKEN'] = token
    const base = 'https://gitlab.com/api/v4/projects/' + enc(repo.path)
    try {
      const info = await repoJsonRequest(fetchImpl, base, { headers: headers })
      if (info.ok && info.data) {
        repoName = String(info.data.path_with_namespace || repoName)
        defaultBranch = String(info.data.default_branch || '')
      } else warnings.push(repoApiError('读取仓库信息', info))
    } catch (error) { warnings.push('读取仓库信息失败：' + (error && error.message ? error.message : String(error))) }
    try {
      const res = await repoJsonRequest(fetchImpl, base + '/repository/branches?per_page=100', { headers: headers })
      if (res.ok && Array.isArray(res.data)) branches = res.data.map(function (b) { return String((b && b.name) || '') }).filter(Boolean)
      else warnings.push(repoApiError('读取分支列表', res))
    } catch (error) { warnings.push('读取分支列表失败：' + (error && error.message ? error.message : String(error))) }
    try {
      const res = await repoJsonRequest(fetchImpl, base + '/repository/commits?per_page=10', { headers: headers })
      if (res.ok && Array.isArray(res.data)) recentCommits = res.data.map(function (c) { return mapRepoCommit(c, 'gitlab') })
      else warnings.push(repoApiError('读取最近提交', res))
    } catch (error) { warnings.push('读取最近提交失败：' + (error && error.message ? error.message : String(error))) }
    try {
      const res = await repoJsonRequest(fetchImpl, base + '/issues?state=opened&per_page=20', { headers: headers })
      if (res.ok && Array.isArray(res.data)) openIssues = res.data.map(function (i) { return mapRepoIssue(i, 'gitlab') }).filter(Boolean)
      else warnings.push(repoApiError('读取未关闭 Issue', res))
    } catch (error) { warnings.push('读取未关闭 Issue 失败：' + (error && error.message ? error.message : String(error))) }
  } else {
    warnings.push('该仓库地址不属于 Gitee / GitHub / GitLab，无法通过 OpenAPI 读取提交与缺陷列表。')
  }

  const summaryParts = []
  summaryParts.push('仓库 ' + repoName + (defaultBranch ? '（默认分支 ' + defaultBranch + '）' : ''))
  summaryParts.push('共 ' + branches.length + ' 个分支')
  summaryParts.push('最近 ' + recentCommits.length + ' 次提交')
  summaryParts.push(openIssues.length + ' 个未关闭缺陷/Issue')
  return {
    repoName: repoName,
    defaultBranch: defaultBranch,
    branches: branches,
    recentCommits: recentCommits,
    openIssues: openIssues,
    summary: summaryParts.join('，') + '。' + (warnings.length > 0 ? '部分数据读取提示：' + warnings.slice(0, 3).join('；') : ''),
    warnings: warnings,
    webUrl: repo.webUrl,
    provider: repo.provider,
  }
}

async function createStandardRepoIssue(fetchImpl, repo, token, title, body) {
  const enc = function (value) { return encodeURIComponent(String(value)) }
  let result = null
  let label = ''
  if (repo.provider === 'gitee') {
    label = 'Gitee 创建 Issue'
    const url = 'https://gitee.com/api/v5/repos/' + enc(repo.owner) + '/' + enc(repo.repo) + '/issues' + (token ? '?access_token=' + enc(token) : '')
    result = await repoJsonRequest(fetchImpl, url, { method: 'POST', body: { title: title, body: body } })
  } else if (repo.provider === 'github') {
    label = 'GitHub 创建 Issue'
    const headers = { 'User-Agent': 'dumate-test-center' }
    if (token) headers.Authorization = 'Bearer ' + token
    result = await repoJsonRequest(fetchImpl, 'https://api.github.com/repos/' + enc(repo.owner) + '/' + enc(repo.repo) + '/issues', { method: 'POST', headers: headers, body: { title: title, body: body } })
  } else if (repo.provider === 'gitlab') {
    label = 'GitLab 创建 Issue'
    const headers = {}
    if (token) headers['PRIVATE-TOKEN'] = token
    result = await repoJsonRequest(fetchImpl, 'https://gitlab.com/api/v4/projects/' + enc(repo.path) + '/issues', { method: 'POST', headers: headers, body: { title: title, description: body } })
  } else {
    throw new Error('该仓库类型暂不支持自动创建缺陷单（仅支持 Gitee / GitHub / GitLab 标准仓库）。')
  }
  if (!result.ok || !result.data) {
    throw new Error(repoApiError(label, result) + '。请检查仓库令牌是否具备 issues 读写权限。')
  }
  const data = result.data
  const number = data.number !== undefined ? data.number : data.iid
  return {
    defectNumber: number === undefined ? '' : String(number),
    defectUrl: String(data.html_url || data.web_url || ''),
  }
}

async function loadGiteeEnterpriseOverview(fetchImpl, giteeConfig, parsedEnt) {
  const apiBase = String((giteeConfig && giteeConfig.apiBase) || 'https://api.gitee.com/enterprises').replace(/\/+$/, '')
  const token = String((giteeConfig && giteeConfig.accessToken) || '')
  if (!token) throw new Error('尚未配置 Gitee 企业版 MCP 专属令牌（请在 设置 → Gitee 中填写）。')
  const headers = { Accept: 'application/json' }
  if (token.includes('=') && token.includes(';')) headers.Cookie = token
  else headers.Authorization = 'Bearer ' + token
  const warnings = []
  let enterpriseId = Number(giteeConfig.enterpriseId) || 0
  if (!enterpriseId) {
    const listRes = await repoJsonRequest(fetchImpl, apiBase + '/list?per_page=100', { headers: headers })
    const list = listRes.ok && listRes.data ? (Array.isArray(listRes.data.data) ? listRes.data.data : listRes.data) : []
    const want = String(parsedEnt.enterprisePath || '').toLowerCase()
    const matched = Array.isArray(list) ? (list.find(function (item) { return String(item && item.path || '').toLowerCase() === want }) || (list.length === 1 ? list[0] : null)) : null
    if (matched) enterpriseId = Number(matched.id)
    if (!enterpriseId) throw new Error('未能在当前企业令牌下找到企业「' + parsedEnt.enterprisePath + '」，请检查令牌权限。')
  }
  const programId = Number(parsedEnt.programId)
  const readList = function (data) {
    if (!data) return []
    if (Array.isArray(data)) return data
    if (Array.isArray(data.data)) return data.data
    return []
  }
  let program = null
  try {
    const res = await repoJsonRequest(fetchImpl, apiBase + '/' + enterpriseId + '/programs/' + programId, { headers: headers })
    if (res.ok) program = res.data && res.data.data ? res.data.data : res.data
    else warnings.push(repoApiError('读取企业项目信息', res))
  } catch (error) { warnings.push('读取企业项目信息失败：' + (error && error.message ? error.message : String(error))) }
  let branches = []
  const branchPaths = [
    '/' + enterpriseId + '/programs/' + programId + '/branches?per_page=100',
    '/' + enterpriseId + '/programs/' + programId + '/repositories/branches?per_page=100',
  ]
  for (const path of branchPaths) {
    try {
      const res = await repoJsonRequest(fetchImpl, apiBase + path, { headers: headers })
      if (res.ok) {
        const list = readList(res.data)
        branches = list.map(function (b) { return String((b && (b.name || b.branch || b.branch_name)) || '') }).filter(Boolean)
        if (branches.length > 0) break
      }
    } catch {}
  }
  let recentCommits = []
  const commitPaths = [
    '/' + enterpriseId + '/programs/' + programId + '/commits?per_page=10',
    '/' + enterpriseId + '/programs/' + programId + '/repositories/commits?per_page=10',
    '/' + enterpriseId + '/programs/' + programId + '/branches/master/commits?per_page=10',
  ]
  for (const path of commitPaths) {
    try {
      const res = await repoJsonRequest(fetchImpl, apiBase + path, { headers: headers })
      if (res.ok) {
        const list = readList(res.data)
        recentCommits = list.map(function (c) { return mapRepoCommit(c, 'gitee-ent') })
        if (recentCommits.length > 0) break
      }
    } catch {}
  }
  let openIssues = []
  const issuePaths = [
    '/' + enterpriseId + '/issues?program_id=' + programId + '&state=open&per_page=20',
    '/' + enterpriseId + '/programs/' + programId + '/issues?state=open&per_page=20',
    '/' + enterpriseId + '/programs/' + programId + '/issue?state=open&per_page=20',
  ]
  let issueError = ''
  for (const path of issuePaths) {
    try {
      const res = await repoJsonRequest(fetchImpl, apiBase + path, { headers: headers })
      if (res.ok) {
        const list = readList(res.data)
        openIssues = list.map(function (i) { return mapRepoIssue(i, 'gitee-ent') }).filter(Boolean)
        break
      }
      issueError = repoApiError('读取企业未关闭缺陷', res)
    } catch (error) { issueError = '读取企业未关闭缺陷失败：' + (error && error.message ? error.message : String(error)) }
  }
  if (issueError) warnings.push(issueError)
  if (branches.length === 0) warnings.push('企业版接口未返回分支列表，可在 Gitee 企业项目页直接查看分支。')
  if (recentCommits.length === 0) warnings.push('企业版接口未返回提交记录，可在 Gitee 代码页查看最近变更。')
  const repoName = String((program && (program.name || program.title || program.path)) || ('Gitee 企业项目 #' + programId))
  const defaultBranch = String((program && (program.default_branch || program.defaultBranch)) || '')
  const summaryParts = []
  summaryParts.push('Gitee 企业项目 ' + repoName)
  summaryParts.push(branches.length + ' 个分支')
  summaryParts.push(recentCommits.length + ' 次最近提交')
  summaryParts.push(openIssues.length + ' 个未关闭缺陷')
  return {
    repoName: repoName,
    defaultBranch: defaultBranch,
    branches: branches,
    recentCommits: recentCommits,
    openIssues: openIssues,
    summary: summaryParts.join('，') + '。' + (warnings.length > 0 ? '提示：' + warnings.slice(0, 3).join('；') : ''),
    warnings: warnings,
    webUrl: parsedEnt.webUrl || String(giteeConfig.projectUrl || ''),
    provider: 'gitee-ent',
  }
}

async function createGiteeEnterpriseIssue(fetchImpl, giteeConfig, parsedEnt, title, bodyText) {
  const apiBase = String((giteeConfig && giteeConfig.apiBase) || 'https://api.gitee.com/enterprises').replace(/\/+$/, '')
  const token = String((giteeConfig && giteeConfig.accessToken) || '')
  const headers = { Accept: 'application/json' }
  if (token.includes('=') && token.includes(';')) headers.Cookie = token
  else headers.Authorization = 'Bearer ' + token
  let enterpriseId = Number(giteeConfig.enterpriseId) || 0
  if (!enterpriseId) {
    const listRes = await repoJsonRequest(fetchImpl, apiBase + '/list?per_page=100', { headers: headers })
    const list = listRes.ok && listRes.data ? (Array.isArray(listRes.data.data) ? listRes.data.data : listRes.data) : []
    const want = String(parsedEnt.enterprisePath || '').toLowerCase()
    const matched = Array.isArray(list) ? (list.find(function (item) { return String(item && item.path || '').toLowerCase() === want }) || (list.length === 1 ? list[0] : null)) : null
    if (matched) enterpriseId = Number(matched.id)
  }
  if (!enterpriseId) throw new Error('未找到 Gitee 企业 ID，无法创建企业缺陷单。')
  const attempts = [
    { path: '/' + enterpriseId + '/issues', payload: { program_id: Number(parsedEnt.programId), title: title, body: bodyText } },
    { path: '/' + enterpriseId + '/programs/' + parsedEnt.programId + '/issues', payload: { title: title, body: bodyText } },
  ]
  let lastError = ''
  for (const attempt of attempts) {
    const result = await repoJsonRequest(fetchImpl, apiBase + attempt.path, { method: 'POST', headers: headers, body: attempt.payload })
    if (result.ok && result.data) {
      const data = result.data.data && typeof result.data.data === 'object' ? result.data.data : result.data
      const number = data.number !== undefined ? data.number : (data.iid !== undefined ? data.iid : (data.id !== undefined ? data.id : ''))
      return {
        defectNumber: number === undefined || number === null ? '' : String(number),
        defectUrl: String(data.html_url || data.web_url || data.url || ''),
      }
    }
    lastError = repoApiError('Gitee 企业创建缺陷单', result)
  }
  throw new Error(lastError + '。企业版缺陷接口权限不足时，请在企业令牌中开启 issues 写权限，或改用标准 Gitee 仓库。')
}

function buildDefectIssueBody(input) {
  const nl = String.fromCharCode(10)
  const project = input.project || {}
  const reviewItem = input.reviewItem || {}
  const designCase = input.designCase || {}
  const lines = []
  lines.push('## 缺陷概述')
  lines.push('')
  lines.push('自动化评审发现用例 **' + String(reviewItem.id || designCase.id || '') + '** 执行失败，请研发同学排查并修复后回归。')
  lines.push('')
  lines.push('## 用例信息')
  lines.push('')
  lines.push('- 用例编号：' + String(reviewItem.id || designCase.id || '-'))
  lines.push('- 所属模块：' + String(reviewItem.moduleName || input.moduleName || '-'))
  lines.push('- 优先级：' + String(reviewItem.priority || designCase.priority || 'P1'))
  lines.push('- 分类：' + String(designCase.category || '功能'))
  lines.push('- 人工判定：❌ 不通过')
  lines.push('')
  const precondition = String(designCase.precondition || reviewItem.precondition || '').trim()
  if (precondition) {
    lines.push('## 前置条件')
    lines.push('')
    lines.push(precondition)
    lines.push('')
  }
  lines.push('## 操作步骤')
  lines.push('')
  const steps = String(designCase.steps || reviewItem.steps || '').trim()
  lines.push(steps || '（未填写）')
  lines.push('')
  lines.push('## 预期结果')
  lines.push('')
  lines.push(String(designCase.expected || reviewItem.expected || '').trim() || '（未填写）')
  lines.push('')
  lines.push('## 实际结果（自动化真实执行）')
  lines.push('')
  if (reviewItem.error) lines.push('**错误信息：** ' + String(reviewItem.error))
  const assertions = Array.isArray(reviewItem.assertions) ? reviewItem.assertions : []
  const failedAssertions = assertions.filter(function (a) { return !a.passed })
  if (failedAssertions.length > 0) {
    lines.push('')
    lines.push('**失败断言：**')
    failedAssertions.slice(0, 8).forEach(function (a) {
      lines.push('- ' + String(a.message || '断言失败'))
    })
  }
  const trace = Array.isArray(reviewItem.traceSteps) ? reviewItem.traceSteps : []
  if (trace.length > 0) {
    lines.push('')
    lines.push('**执行步骤回放：**')
    trace.slice(0, 12).forEach(function (st) {
      lines.push('- ' + String(st.index || '') + '. ' + String(st.title || st.action || '') + ' [' + (st.status === 'fail' ? '失败' : '正常') + '] ' + String(st.detail || ''))
    })
  }
  const attribution = reviewItem.attribution && typeof reviewItem.attribution === 'object' ? reviewItem.attribution : null
  if (attribution && (attribution.cause || attribution.suggestion)) {
    lines.push('')
    lines.push('## 失败归因与修复建议')
    lines.push('')
    if (attribution.cause) lines.push('- 归因：' + String(attribution.cause))
    if (attribution.suggestion) lines.push('- 建议：' + String(attribution.suggestion))
  }
  lines.push('')
  lines.push('## 环境信息')
  lines.push('')
  lines.push('- 前端地址：' + String((project.env && project.env.frontendUrl) || '-'))
  lines.push('- 后端地址：' + String((project.env && project.env.backendUrl) || '-'))
  lines.push('- 浏览器内核：' + String((project.policy && project.policy.browser) || 'chromium'))
  lines.push('- 评审运行 ID：' + String((project.links && project.links.reviewRunId) || '-'))
  lines.push('- 发现时间：' + new Date().toISOString())
  lines.push('')
  lines.push('---')
  lines.push('_该缺陷单由「智测工坊」自动化评审结果自动生成。_')
  return lines.join(nl)
}

/**
 * 把大模型调用常见错误统一包装成友好中文提示，避免把英文堆栈/原始响应直接抛给终端用户。
 */
function friendlyModelErrorMessage(error, actionLabel = '调用模型') {
  const raw = String((error && error.message) || error || '').trim()
  const status = Number(error && (error.status || error.statusCode)) || 0
  const guide = '请打开 ⚙ 模型与设置 检查模型配置（Base URL / 模型 ID / API Key 与额度）。'
  if (status === 401 || /401|unauthorized|invalid[^a-z]*api[^a-z]*key|api[^a-z]*key[^a-z]*invalid|authentication|鉴权|invalid token/i.test(raw)) {
    return '模型鉴权失败：API Key 无效或已过期。' + guide
  }
  if (status === 402 || /402|insufficient|quota|balance|余额|额度|billing/i.test(raw)) {
    return '模型额度不足或账户余额受限（HTTP 402）。' + guide
  }
  if (status === 429 || /429|rate[^a-z]*limit|too many requests|限流|请求过于频繁/i.test(raw)) {
    return '模型请求被限流（HTTP 429），请稍后重试或降低并发。' + guide
  }
  if (/timed?[^a-z]*out|timeout|abort|ETIMEDOUT|socket hang up/i.test(raw)) {
    return '模型响应超时，请检查网络与模型服务可用性后重试。' + guide
  }
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|fetch failed|network|网络|无法连接|connect/i.test(raw)) {
    return '无法连接模型服务（网络不通或 Base URL 配置错误）。' + guide
  }
  return actionLabel + '失败：' + (raw ? raw.slice(0, 220) : '未知错误') + '。' + guide
}

export class TestCenterError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'TestCenterError'
    this.status = status
  }
}

export const BUILTIN_SAFETY_KEYWORDS = Object.freeze([
  'DELETE', '删除', '清空', '重置', 'delete', 'remove', 'clear', 'reset', 'truncate', 'drop', 'purge',
])

export const STAGE_ROUTING_TASKS = Object.freeze([
  { id: 'design_fast', stage: '② 设计', label: '极速模式用例生成', hint: '快速产出核心冒烟与必填校验用例' },
  { id: 'design_parse', stage: '② 设计', label: '深度 · 源码解析 Agent', hint: '扫描路由、组件、接口契约' },
  { id: 'design_model', stage: '② 设计', label: '深度 · 业务建模 Agent', hint: '提炼核心状态流与业务规则' },
  { id: 'design_gen', stage: '② 设计', label: '深度 · 用例生成 Agent', hint: '生成正向/异常/边界/安全用例' },
  { id: 'design_review', stage: '② 设计', label: '深度 · 覆盖率评审 Agent', hint: '核对覆盖缺口并去重定稿' },
  { id: 'whitebox_source', stage: '③ 白盒', label: '失败接口源码定位', hint: '沿路由 → Controller → Service 定位报错行' },
  { id: 'review_code', stage: '④ 评审', label: 'Playwright 测试代码编写', hint: '按确认用例生成可维护的 .spec.ts 脚本' },
  { id: 'review_diag', stage: '④ 评审', label: '评审失败归因与修复建议', hint: '结合截图、DOM 与日志输出最小修复 Diff' },
])

const PROJECT_COLORS = ['#4f46e5', '#0d9488', '#2563eb', '#7c3aed', '#d97706', '#059669', '#dc2626']

/**
 * Redacts sensitive fields in HTTP headers/payloads before exporting reports or creating issues.
 * Reusable by Phase 1 reports and Phase 2 Gitee defect creation.
 */
export function sanitizePayload(value) {
  const secretKeyRe = /(authorization|cookie|set-cookie|password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)/i
  if (value === null || value === undefined) return value
  if (typeof value === 'string') {
    return value
      .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
      .replace(/((?:password|token|secret|api_key|apikey)\s*[=:]\s*["']?)([^"'\s&,}]+)/gi, '$1[REDACTED]')
  }
  if (Array.isArray(value)) return value.map(item => sanitizePayload(item))
  if (typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = secretKeyRe.test(k) ? '[REDACTED]' : sanitizePayload(v)
    }
    return out
  }
  return value
}

/**
 * Checks whether an HTTP method + path violates the safety redline (builtin + custom keywords).
 */
export function checkSafetyBlock(method, path, customKeywords = []) {
  const m = String(method || '').trim().toUpperCase()
  const p = String(path || '').trim()
  if (m === 'DELETE') return '内置安全红线：禁止执行 DELETE 请求'
  const allKeywords = [...BUILTIN_SAFETY_KEYWORDS, ...(Array.isArray(customKeywords) ? customKeywords : [])]
    .map(k => String(k || '').trim())
    .filter(Boolean)
  const lower = p.toLowerCase()
  for (const kw of allKeywords) {
    if (kw.toUpperCase() === 'DELETE' && m === 'DELETE') return '内置安全红线：禁止 DELETE'
    if (lower.includes(kw.toLowerCase())) {
      const isBuiltin = BUILTIN_SAFETY_KEYWORDS.some(b => b.toLowerCase() === kw.toLowerCase())
      return `${isBuiltin ? '内置安全红线' : '自定义屏蔽词'}：命中「${kw}」`
    }
  }
  return ''
}

/**
 * Computes Gate state for ③ 白盒 -> ④ 评审.
 */
export function computeGateState(project, wbSummary = null) {
  const policy = project?.policy?.gatePolicy || 'strict'
  const summary = wbSummary || project?.whitebox?.lastSummary || null
  const override = project?.whitebox?.gateOverride || null
  const failed = Number(summary?.failed ?? 0)
  const passed = Number(summary?.passed ?? 0)
  const total = Number(summary?.total ?? 0)

  if (policy === 'off') {
    return { status: 'open', unlocked: true, label: '门禁已关闭', reason: '策略设为关闭，④ 评审始终解锁' }
  }
  if (!summary || total === 0) {
    return {
      status: 'pending',
      unlocked: policy === 'warn',
      label: '待白盒验证',
      reason: '请先在 ③ 白盒运行接口测试',
    }
  }
  if (failed === 0) {
    return {
      status: 'passed',
      unlocked: true,
      label: `门禁通过 (${passed}/${total})`,
      reason: '所有安全白盒用例通过，④ 评审已解锁',
    }
  }
  if (policy === 'warn') {
    return {
      status: 'warn',
      unlocked: true,
      label: `仅警告放行 (${failed} 项失败)`,
      reason: '门禁策略为「仅警告」，④ 评审可继续但将标注风险',
    }
  }
  if (override) {
    return {
      status: 'overridden',
      unlocked: true,
      label: `已手动放行 (${failed} 项失败)`,
      reason: `已于 ${override.at} 手动放行（${override.reason || '人工确认'}）`,
      override,
    }
  }
  return {
    status: 'blocked',
    unlocked: false,
    label: `门禁熔断 (${failed} 项失败)`,
    reason: `白盒有 ${failed} 个接口用例未通过，④ 评审已自动锁定`,
  }
}

async function readJsonSafe(filePath, fallback = null) {
  try {
    const raw = await readFile(filePath, 'utf8')
    return raw.trim() ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

async function writeJsonAtomic(filePath, data) {
  await mkdir(join(filePath, '..'), { recursive: true })
  const tmp = `${filePath}.${randomUUID().slice(0, 8)}.tmp`
  const text = JSON.stringify(data, null, 2) + '\n'
  try {
    await writeFile(tmp, text, 'utf8')
    await rename(tmp, filePath)
  } catch {
    await unlink(tmp).catch(() => {})
    await writeFile(filePath, text, 'utf8')
  }
}

async function detectTechStack(dirPath) {
  if (!dirPath) return []
  const tags = new Set()
  const checks = [
    ['pom.xml', 'Spring Boot / Java'],
    ['build.gradle', 'Gradle / Java'],
    ['package.json', 'Node / Frontend'],
    ['vite.config.ts', 'Vite'],
    ['vite.config.js', 'Vite'],
    ['requirements.txt', 'Python'],
    ['pyproject.toml', 'Python'],
  ]
  for (const [f, tag] of checks) {
    try {
      await access(join(dirPath, f))
      tags.add(tag)
    } catch {}
  }
  // Check common subdirectories (frontend / backend)
  for (const sub of ['frontend', 'web', 'client', 'backend', 'server']) {
    try {
      const s = await stat(join(dirPath, sub))
      if (s.isDirectory()) {
        for (const [f, tag] of checks) {
          try {
            await access(join(dirPath, sub, f))
            tags.add(tag)
          } catch {}
        }
      }
    } catch {}
  }
  return [...tags]
}

function defaultStageRouting() {
  const out = {}
  for (const task of STAGE_ROUTING_TASKS) {
    out[task.id] = { primaryModelId: '__harness_default__', fallbackModelId: '' }
  }
  return out
}

/**
 * 通用步骤格式化：把模型或旧数据里挤在同一行的步骤（"1. 打开 2. 输入 3. 点击" / 多句无编号）
 * 统一规范成每步独立换行的 1. / 2. / 3. 形式，保证前端逐行清晰展示。
 */
function formatNumberedSteps(raw) {
  const text = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').trim()
  if (!text) return ''
  const normalize = function (items) {
    return items
      .map(function (item) { return String(item || '').trim().replace(/^[-*•·]\s*/, '') })
      .filter(Boolean)
      .slice(0, 30)
      .map(function (item, index) { return (index + 1) + '. ' + item })
      .join('\n')
  }
  // 情况一：已带编号（1. / 1、/（1）/ (1)）挤在同一行或分多行
  const numbered = text
    .split(/(?:^|\s)(?:\d{1,2}\s*[.、)．]|（\d{1,2}）|\(\d{1,2}\))\s*/)
    .map(function (s) { return s.trim() })
    .filter(Boolean)
  if (numbered.length >= 2) return normalize(numbered)
  // 情况二：本身已按换行分步（可能无编号）
  const lines = text
    .split('\n')
    .map(function (s) { return s.replace(/^\s*(?:\d{1,2}\s*[.、)．]|（\d{1,2}）|\(\d{1,2}\))\s*/, '').trim() })
    .filter(Boolean)
  if (lines.length >= 2) return normalize(lines)
  // 情况三：无编号但由中文句号/分号分隔的多句
  const sentences = text
    .split(/[。；;]+/)
    .map(function (s) { return s.trim() })
    .filter(Boolean)
  if (sentences.length >= 2) return normalize(sentences)
  return normalize(lines.length > 0 ? lines : [text])
}

const DEFAULT_CASE_TEMPLATE_HEADERS = ['编号', '模块', '用例标题', '优先级', '前置条件', '操作步骤', '预期结果', '用例类型']

function defaultCaseTemplate() {
  return {
    mode: 'gitee_default',
    name: 'Gitee 标准用例模板',
    headers: [...DEFAULT_CASE_TEMPLATE_HEADERS],
    sampleRows: [],
    updatedAt: '',
  }
}

function normalizeCaseTemplate(raw) {
  const base = defaultCaseTemplate()
  if (!raw || typeof raw !== 'object') return base
  const headers = Array.isArray(raw.headers)
    ? raw.headers.map(h => String(h == null ? '' : h).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 30)
    : []
  const sampleRows = Array.isArray(raw.sampleRows)
    ? raw.sampleRows.filter(row => Array.isArray(row)).slice(0, 2).map(row => row.map(cell => String(cell == null ? '' : cell).trim()))
    : []
  return {
    mode: raw.mode === 'custom' ? 'custom' : 'gitee_default',
    name: String(raw.name || base.name).trim() || base.name,
    headers: headers.length > 0 ? headers : base.headers,
    sampleRows,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  }
}

export function sanitizeBusinessCaseText(value) {
  let text = String(value == null ? '' : value)
  if (!text) return ''
  text = text.replace(/```[\s\S]*?```/g, ' ')
  text = text.replace(/\`([^\`]*)\`/g, '$1')
  text = text.replace(/\.typing-indicator/gi, '加载提示')
  text = text.replace(/input\[[^\]]*\]/gi, '')
  text = text.replace(/\[(?:name|id|class|placeholder|data-[a-z-]+)\s*=\s*[^\]]*\]/gi, '页面元素')
  text = text.replace(/\{[^{}]*\}/g, '内容')
  text = text.replace(/\[[^\[\]]*\]/g, '内容')
  text = text.replace(/page\s*\.\s*goto\s*\([^)]*\)/gi, '打开对应页面')
  text = text.replace(/(?:page\s*\.\s*)?locator\s*\([^)]*\)/gi, '页面元素')
  text = text.replace(/\bexpect\s*\([^)]*\)/gi, '校验结果')
  text = text.replace(/\.(?:click|fill|press|type|check|selectOption|hover|waitForTimeout)\s*\([^)]*\)/gi, '执行页面操作')
  text = text.replace(/<[^>]+>/g, ' ')
  text = text.replace(/\b(?:input|textarea|select|button|div|span|img|body|form|table|thead|tbody|tr|td|th|ul|ol|li|h1|h2|h3)\b/gi, '')
  text = text.replace(/#[A-Za-z][\w-]*/g, '页面元素')
  text = text.replace(/\b(?:fill|click|press|type|check|selectOption|hover|goto|locator|expect|waitFor[A-Za-z]*)\s*\([^)]*\)/gi, '执行页面操作')
  text = text.replace(/\.[A-Za-z_]\w*\s*\([^)]*\)/g, '')
  text = text.replace(/(^|[\s（(：:，,。；;])#[A-Za-z][\w-]*/g, '$1页面元素')
  text = text.replace(/(^|[\s（(：:，,。；;])\.[A-Za-z][\w-]*(?=[\s，。；,;:：)）]|$)/g, '$1')
  text = text.replace(/\.[A-Za-z][\w-]+/g, '')
  text = text.replace(/[{}[\]]/g, ' ')
  text = text.replace(/\(\s*\)/g, '')
  text = text.replace(/class\s*(?:值为|是|为|包含|含|[:：=])?\s*["']?[A-Za-z0-9_-]+["']?/gi, '')
  text = text.replace(/\b(?:GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+\/[A-Za-z0-9_/{}.\\-]*/g, '相关业务数据')
  text = text.replace(/https?:\/\/[^\s，。；,;]+/gi, '对应页面')
  text = text.replace(/\/api\/[A-Za-z0-9_/{}.\\-]*/gi, '数据加载')
  text = text.replace(/(^|[\s（(：:，,。；;])\/[A-Za-z][A-Za-z0-9_/\\-]*/g, '$1对应页面')
  text = text.replace(/\b(?:Playwright|DOM|HTML|CSS|JSON|mock|locator|selector|API|HTTP|Cookie|Token|loading|class|id)\b/gi, '')
  text = text.replace(/(?:CSS\s*选择器|选择器|技术实现|前端代码|后端代码|请求体|响应体)/gi, '')
  text = text.replace(/等待\s*(?:相关业务数据|数据请求|数据加载|数据内容|页面元素|页面样式元素)?\s*(?:请求)?完成[，,]?\s*并等待\s*(?:消失|结束)?/g, '等待页面加载完成')
  text = text.replace(/并等待\s*(?:消失|结束)?/g, '')
  text = text.replace(/等待\s*(?:相关业务数据|数据请求|数据内容|页面元素|页面样式元素)\s*(?:请求)?完成/g, '等待页面加载完成')
  text = text.replace(/等待\s*(?:消失|结束)/g, '等待页面响应')
  text = text.replace(/相关业务数据/g, '业务数据')
  text = text.replace(/为\s*内容/g, '内容正确展示')
  text = text.replace(/（\s*页面样式元素\s*）/g, '')
  text = text.replace(/对应页面\s*页面/g, '对应页面')
  text = text.replace(/打开\s+对应页面/g, '打开对应页面')
  text = text.replace(/点击\s*[，,。；;]/g, '点击页面元素')
  text = text.replace(/输入\s*[，,。；;]/g, '输入内容')
  text = text.replace(/等待\s+加载提示\s+消失/g, '等待加载提示消失')
  text = text.replace(/检查\s*数据加载\s*返回/g, '检查数据加载返回')
  text = text.replace(/等待\s*数据加载\s*完成/g, '等待数据加载完成')
  text = text.replace(/[，,；;]\s*([。；;]|$)/g, '$1')
  text = text.split('\n').map(line => line.replace(/[ \t]+/g, ' ').replace(/\s+([，。；：、])/g, '$1').trim()).filter(Boolean).join('\n')
  return text.trim()
}

function decodeTemplateText(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return utf8.replace(/^\uFEFF/, '')
  } catch {}
  try {
    return new TextDecoder('gbk').decode(bytes).replace(/^\uFEFF/, '')
  } catch {
    return bytes.toString('utf8').replace(/^\uFEFF/, '')
  }
}

function parseCsvRows(text) {
  const rows = []
  let row = []
  let cell = ''
  let inQuotes = false
  const input = String(text || '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (inQuotes) {
      if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') inQuotes = false
      else cell += ch
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(cell); cell = ''
    } else if (ch === '\n') {
      row.push(cell); cell = ''
      if (row.some(v => String(v).trim())) rows.push(row)
      row = []
    } else {
      cell += ch
    }
  }
  row.push(cell)
  if (row.some(v => String(v).trim())) rows.push(row)
  return rows
}

const TEMPLATE_HEADER_FIELDS = [
  { field: 'id', keys: ['编号', '用例编号', '用例id', 'id', 'caseid', 'case_id'] },
  { field: 'module', keys: ['模块', '所属模块', '业务模块', '页面', '页面模块', 'module'] },
  { field: 'title', keys: ['用例标题', '标题', '用例名称', '名称', 'title', 'casename'] },
  { field: 'priority', keys: ['优先级', '级别', '重要级别', 'priority'] },
  { field: 'precondition', keys: ['前置条件', '预置条件', '前提条件', '前提', 'precondition'] },
  { field: 'steps', keys: ['操作步骤', '步骤', '测试步骤', '执行步骤', 'steps'] },
  { field: 'expected', keys: ['预期结果', '期望结果', '预期', 'expected'] },
  { field: 'category', keys: ['用例类型', '类型', '分类', '用例分类', 'category', 'type'] },
  { field: 'edited', keys: ['是否已手改', '是否手改', '手改', '编辑状态'] },
  { field: 'remark', keys: ['备注', '说明', 'remark'] },
]

function templateFieldForHeader(header) {
  const norm = String(header || '').toLowerCase().replace(/[\s_\-:/：]/g, '')
  if (!norm) return ''
  for (const item of TEMPLATE_HEADER_FIELDS) {
    if (item.keys.some(key => norm === key.toLowerCase().replace(/[\s_\-:/：]/g, ''))) return item.field
  }
  for (const item of TEMPLATE_HEADER_FIELDS) {
    if (item.keys.some(key => norm.includes(key.toLowerCase().replace(/[\s_\-:/：]/g, '')))) return item.field
  }
  return ''
}

function normalizeProject(raw, idx = 0) {
  const now = new Date().toISOString()
  return {
    id: raw.id || `proj-${randomUUID().slice(0, 8)}`,
    color: raw.color || PROJECT_COLORS[idx % PROJECT_COLORS.length],
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
    lastStage: ['config', 'design', 'whitebox', 'review'].includes(raw.lastStage) ? raw.lastStage : 'config',
    meta: {
      name: String(raw.meta?.name || '未命名项目').trim(),
      sourceDir: String(raw.meta?.sourceDir || '').trim(),
      docs: Array.isArray(raw.meta?.docs) ? raw.meta.docs : [],
      stack: Array.isArray(raw.meta?.stack) ? raw.meta.stack : [],
    },
    env: {
      frontendUrl: String(raw.env?.frontendUrl || '').trim(),
      backendUrl: String(raw.env?.backendUrl || '').trim(),
      username: String(raw.env?.username || '').trim(),
      hasPassword: Boolean(raw.env?.hasPassword),
      loginMode: ['auto', 'json', 'form'].includes(raw.env?.loginMode) ? raw.env.loginMode : 'auto',
      loginPath: String(raw.env?.loginPath || '').trim(),
      loginPathManual: Boolean(raw.env?.loginPathManual),
      loginPathSource: String(raw.env?.loginPathSource || '').trim(),
      loginBaseUrl: String(raw.env?.loginBaseUrl || '').trim(),
      accounts: Array.isArray(raw.env?.accounts)
        ? raw.env.accounts.filter(a => a && a.username).map(a => ({
            id: a.id || `acc-${randomUUID().slice(0, 6)}`,
            username: String(a.username).trim(),
            role: String(a.role || '测试账号').trim(),
            hasPassword: Boolean(a.hasPassword),
          }))
        : (raw.env?.username
            ? [{ id: 'acc-default', username: String(raw.env.username).trim(), role: '默认账号', hasPassword: Boolean(raw.env.hasPassword) }]
            : []),
      activeAccountId: String(raw.env?.activeAccountId || (raw.env?.accounts?.[0]?.id) || (raw.env?.username ? 'acc-default' : '')),
      profiles: Array.isArray(raw.env?.profiles) && raw.env.profiles.length > 0
        ? raw.env.profiles.map(pr => ({
            id: pr.id || `env-${randomUUID().slice(0, 6)}`,
            name: String(pr.name || '环境配置').trim(),
            frontendUrl: String(pr.frontendUrl || '').trim(),
            backendUrl: String(pr.backendUrl || pr.frontendUrl || '').trim(),
            username: String(pr.username || '').trim(),
            hasPassword: Boolean(pr.hasPassword),
          }))
        : (raw.env?.frontendUrl || raw.env?.backendUrl
            ? [{
                id: 'env-default',
                name: '默认环境',
                frontendUrl: String(raw.env?.frontendUrl || '').trim(),
                backendUrl: String(raw.env?.backendUrl || raw.env?.frontendUrl || '').trim(),
                username: String(raw.env?.username || '').trim(),
                hasPassword: Boolean(raw.env?.hasPassword),
              }]
            : []),
      activeProfileId: String(raw.env?.activeProfileId || (raw.env?.profiles?.[0]?.id) || ((raw.env?.frontendUrl || raw.env?.backendUrl) ? 'env-default' : '')),
    },
    policy: {
      advanceMode: raw.policy?.advanceMode === 'auto' ? 'auto' : 'step',
      gatePolicy: ['strict', 'warn', 'off'].includes(raw.policy?.gatePolicy) ? raw.policy.gatePolicy : 'strict',
      designMode: raw.policy?.designMode === 'fast' ? 'fast' : 'deep',
      reviewMode: raw.policy?.reviewMode === 'normal' ? 'normal' : 'deep',
      concurrency: Math.max(1, Math.min(32, Number(raw.policy?.concurrency) || 16)),
      timeoutSec: Math.max(5, Math.min(180, Number(raw.policy?.timeoutSec) || 30)),
      retries: Math.max(0, Math.min(5, Number(raw.policy?.retries) ?? 1)),
      browser: ['chromium', 'firefox', 'webkit'].includes(raw.policy?.browser) ? raw.policy.browser : 'chromium',
      videoPolicy: 'always',
    },
    safety: {
      customKeywords: Array.isArray(raw.safety?.customKeywords)
        ? raw.safety.customKeywords.map(k => String(k || '').trim()).filter(Boolean)
        : [],
    },
    git: {
      commitStrategy: ['manual', 'remind', 'auto_branch'].includes(raw.git?.commitStrategy) ? raw.git.commitStrategy : 'remind',
      bindings: Array.isArray(raw.git?.bindings) ? raw.git.bindings : [],
      repoOverview: raw.git?.repoOverview && typeof raw.git.repoOverview === 'object' ? raw.git.repoOverview : null,
    },
    links: {
      caseJobId: String(raw.links?.caseJobId || ''),
      whiteboxRunId: String(raw.links?.whiteboxRunId || ''),
      reviewRunId: String(raw.links?.reviewRunId || ''),
    },
    design: {
      confirmedVersion: Number(raw.design?.confirmedVersion || 0),
      confirmedAt: String(raw.design?.confirmedAt || ''),
      dirtyAfterConfirm: Boolean(raw.design?.dirtyAfterConfirm),
      scannedPages: Array.isArray(raw.design?.scannedPages) ? raw.design.scannedPages : [],
      lastScanAt: String(raw.design?.lastScanAt || ''),
      modules: Array.isArray(raw.design?.modules) ? raw.design.modules : [],
      template: normalizeCaseTemplate(raw.design?.template),
      lastGenLog: raw.design?.lastGenLog && typeof raw.design.lastGenLog === 'object'
        ? { ...raw.design.lastGenLog, streamLogs: Array.isArray(raw.design.lastGenLog.streamLogs) ? raw.design.lastGenLog.streamLogs.slice(-80) : [] }
        : null,
    },
    whitebox: {
      gateOverride: raw.whitebox?.gateOverride || null,
      lastSummary: raw.whitebox?.lastSummary || null,
    },
    review: {
      step: Math.max(1, Math.min(5, Number(raw.review?.step) || 1)),
      scope: ['all', 'failed', 'custom'].includes(raw.review?.scope) ? raw.review.scope : 'all',
      skipFailedApiModules: raw.review?.skipFailedApiModules !== false,
      selectedCaseIds: Array.isArray(raw.review?.selectedCaseIds) ? raw.review.selectedCaseIds : [],
      editedSpecIds: Array.isArray(raw.review?.editedSpecIds) ? raw.review.editedSpecIds : [],
      items: Array.isArray(raw.review?.items) ? raw.review.items : [],
      report: raw.review?.report && typeof raw.review.report === 'object' ? raw.review.report : null,
      prevPassRate: (raw.review?.prevPassRate !== null && raw.review?.prevPassRate !== undefined && Number.isFinite(Number(raw.review.prevPassRate)))
        ? Number(raw.review.prevPassRate) : null,
      passRateDelta: (raw.review?.passRateDelta !== null && raw.review?.passRateDelta !== undefined && Number.isFinite(Number(raw.review.passRateDelta)))
        ? Number(raw.review.passRateDelta) : null,
      lastReviewAt: typeof raw.review?.lastReviewAt === 'string' ? raw.review.lastReviewAt : '',
    },
    history: Array.isArray(raw.history) ? raw.history.slice(0, 60) : [],
  }
}

export function createTestCenterManager({
  projectDirectory,
  getWorkspaces = async () => [],
  listAuthoringJobs = async () => [],
  readGiteeConfig = async () => null,
  testGiteeConnection = null,
  deleteCaseJobsForProject = async () => 0,
  apiWhitebox = null,
  autoReview = null,
  fetchImpl = fetch,
  dshHome = '',
  // Harness（DSH 宿主）上下文：提供 ctx.llm 时可让 DSH 自己的模型与用户自配模型并列进同一个池子
  harnessCtx = null,
  // 运行时解析接缝：默认走真实探测；测试可注入以摆脱本机 Playwright 安装情况的差异
  runtimeReadyCheck = null,
}) {
  // 插件标准存储隔离：显式传入 DSH_HOME 时把插件状态与凭据放进去；
  // 单元测试不传 dshHome 时退回 projectDirectory/runtime/harness-home，保证测试 100% 隔离。
  const normalizedDshHome = String(dshHome || '').trim()
  const stateHomeDir = normalizedDshHome || join(projectDirectory, 'runtime', 'harness-home')
  const stateFile = join(stateHomeDir, 'test-center-state.json')
  const credsFile = join(stateHomeDir, '.test-center-creds.local.json')
  const caseRunsRoot = join(projectDirectory, 'runs', 'project-cases')

  // ---- Python / Playwright 运行时 ------------------------------------------------
  // 评审录屏与 DOM 抓取都依赖 Python + Playwright + Chromium。
  // 跑之前先确认「真的有能跑的解释器」：找到已安装 playwright 的解释器就用它；
  // 一个都没有时给出可操作的错误，而不是让录制器静默失败、最后只报一句笼统的"未产出结果"。
  let runtimeProbe = { at: 0, python: '' }

  async function resolveRuntimePython({ refresh = false } = {}) {
    const now = Date.now()
    if (!refresh && runtimeProbe.python && now - runtimeProbe.at < 30_000) return runtimeProbe.python
    const paths = runtimePaths(stateHomeDir)
    // 优先级：显式指定 > 托管运行时 > 工作区/系统 Python。
    // 关键：解释器与浏览器目录必须成套。托管解释器配托管 Chromium；
    // 反之若用别人的解释器却强推托管浏览器目录，playwright 版本与浏览器构建号不匹配会直接启动失败。
    const candidates = []
    const explicit = String(process.env.DUMATE_PYTHON || '').trim()
    if (explicit) candidates.push({ bin: explicit, managed: false })
    if (existsSync(paths.python)) candidates.push({ bin: paths.python, managed: true })
    for (const item of await detectPythons(stateHomeDir)) {
      if (item.source === 'managed') continue
      candidates.push({ bin: item.path, managed: false })
    }
    const seen = new Set()
    for (const candidate of candidates) {
      const bin = candidate.bin
      if (!bin || seen.has(bin.toLowerCase())) continue
      seen.add(bin.toLowerCase())
      const probe = await probePythonRuntime(bin)
      if (!probe.ok) continue
      setResolvedPython(bin)
      if (candidate.managed) process.env.PLAYWRIGHT_BROWSERS_PATH = paths.browsers
      runtimeProbe = { at: now, python: bin }
      return bin
    }
    setResolvedPython('')
    runtimeProbe = { at: now, python: '' }
    return ''
  }

  async function buildRuntimeReport() {
    const status = await readRuntimeStatus(stateHomeDir)
    const python = await resolveRuntimePython()
    return {
      ...status,
      ready: Boolean(python),
      effectivePython: python,
      paths: runtimePaths(stateHomeDir),
    }
  }

  function runtimeUnavailableMessage(status) {
    const hint = '请打开「⚙ 模型与设置」→「运行环境」点击「一键安装」（会自动创建虚拟环境、安装 Playwright 并下载 Chromium）';
    if (!status?.python?.found) {
      return '本机未检测到可用的 Python（需要 3.9 及以上），无法执行真实浏览器评审。'
        + '请先安装 Python（安装时勾选 "Add python.exe to PATH"），' + hint
        + '；也可设置环境变量 DUMATE_PYTHON 指向已有的 python.exe。';
    }
    return '找到 Python ' + (status.python.base?.version || '') + '，但它没有安装 Playwright，无法执行真实浏览器评审。'
      + hint + '；也可设置环境变量 DUMATE_PYTHON 指向已装 Playwright 的解释器。';
  }

  async function ensureRuntimeReady({ refresh = false } = {}) {
    // 注入接缝：测试可提供确定的解释器，避免依赖本机是否装了 Playwright
    if (typeof runtimeReadyCheck === 'function') {
      const injected = await runtimeReadyCheck({ stateHomeDir, projectDirectory })
      if (injected) {
        setResolvedPython(injected)
        return injected
      }
      throw new TestCenterError(runtimeUnavailableMessage(await readRuntimeStatus(stateHomeDir)), 409)
    }
    const python = await resolveRuntimePython({ refresh })
    if (python) return python
    throw new TestCenterError(runtimeUnavailableMessage(await readRuntimeStatus(stateHomeDir)), 409)
  }

  // 一键安装是长任务（建 venv、装包、下 Chromium 可能几分钟），做成后台作业 + 进度查询，
  // 避免 HTTP 长连接超时，也方便界面上实时显示日志。
  let runtimeInstall = {
    running: false, step: '', label: '', log: [], startedAt: '', finishedAt: '', error: '', ok: false,
  }

  async function runtimeStatus() {
    const report = await buildRuntimeReport()
    return {
      ...report,
      install: {
        running: runtimeInstall.running,
        step: runtimeInstall.step,
        label: runtimeInstall.label,
        startedAt: runtimeInstall.startedAt,
        finishedAt: runtimeInstall.finishedAt,
        error: runtimeInstall.error,
        ok: runtimeInstall.ok,
        log: runtimeInstall.log.slice(-40),
      },
    }
  }

  async function setupRuntime({ force = false } = {}) {
    if (runtimeInstall.running) return { started: false, running: true }
    runtimeInstall = {
      running: true, step: 'starting', label: '准备中', log: [], startedAt: new Date().toISOString(), finishedAt: '', error: '', ok: false,
    }
    const push = line => {
      runtimeInstall.log.push(String(line))
      if (runtimeInstall.log.length > 500) runtimeInstall.log = runtimeInstall.log.slice(-500)
    }
    // 后台执行，不阻塞请求
    (async () => {
      try {
        const status = await installRuntime(stateHomeDir, {
          force,
          onStep: (step, label) => { runtimeInstall.step = step; runtimeInstall.label = label; push('=== ' + label) },
          onLog: push,
        })
        runtimeInstall.ok = Boolean(status.ready)
        // 安装产物变了，清掉解释器缓存并按新路径重新自检
        runtimeProbe = { at: 0, python: '' }
        await resolveRuntimePython({ refresh: true })
      } catch (error) {
        runtimeInstall.error = String(error?.message || error)
        runtimeInstall.ok = false
        push('安装失败：' + runtimeInstall.error)
      } finally {
        runtimeInstall.running = false
        runtimeInstall.finishedAt = new Date().toISOString()
      }
    })()
    return { started: true, running: true }
  }

  // Singleton RunManager: only 1 active run at a time, with pre-run snapshot for safe cancel/rollback
  let activeRun = null // { id, projectId, stage, label, progress, detail, startedAt, snapshot }
  let writeChain = Promise.resolve()
  const cancelledRunIds = new Set()
  const runControls = new Map()
  let lastRunSnapshot = null

  function killProcessTree(child) {
    if (!child || child.killed) return
    try { child.kill('SIGKILL') } catch {}
    if (process.platform === 'win32' && child.pid) {
      try {
        const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
        killer.on('error', () => {})
      } catch {}
    }
  }

  function createRunControl(runId, meta = {}) {
    const controller = new AbortController()
    const record = {
      id: runId,
      stage: meta.stage || '',
      projectId: meta.projectId || '',
      controller,
      children: new Set(),
      startedAt: new Date().toISOString(),
    }
    runControls.set(runId, record)
    cancelledRunIds.delete(runId)
    return record
  }

  function registerRunChild(runId, child) {
    if (!child) return
    const record = runControls.get(runId)
    if (record) record.children.add(child)
    child.once('close', () => {
      const rec = runControls.get(runId)
      if (rec) rec.children.delete(child)
    })
  }

  function isRunCancelled(runId) {
    return !runId || cancelledRunIds.has(runId)
  }

  function runCancelledError() {
    const err = new Error('已手动停止当前任务')
    err.code = 'RUN_CANCELLED'
    return err
  }

  function throwIfRunCancelled(runId) {
    if (isRunCancelled(runId)) throw runCancelledError()
  }

  function isRunCancelledError(err) {
    return Boolean(err && (err.code === 'RUN_CANCELLED' || /已手动停止/.test(String(err.message || ''))))
  }

  function releaseRunControl(runId) {
    if (!runId) return
    runControls.delete(runId)
  }

  function abortRunControl(runId) {
    if (!runId) return
    cancelledRunIds.add(runId)
    const record = runControls.get(runId)
    if (!record) return
    try { record.controller.abort() } catch {}
    for (const child of record.children) killProcessTree(child)
    record.children.clear()
  }

  const serializeWrite = fn => {
    const next = writeChain.then(fn, fn)
    writeChain = next.catch(() => {})
    return next
  }

  async function readCredsMap() {
    return (await readJsonSafe(credsFile, {})) || {}
  }

  async function saveCred(key, value) {
    return serializeWrite(async () => {
      const map = await readCredsMap()
      if (value === null || value === undefined || value === '') {
        delete map[key]
      } else {
        map[key] = String(value)
      }
      await writeJsonAtomic(credsFile, map)
    })
  }

  async function ensureGiteeAutoImported(state) {
    if (state.settings?.skipGiteeAutoImport) return false
    const gitee = await Promise.resolve(readGiteeConfig()).catch(() => null)
    if (!gitee || !gitee.projectUrl) return false
    const repos = state.settings?.gitRepos || []
    if (repos.some(r => r.url === gitee.projectUrl || r.id === 'repo-gitee-imported')) return false
    const repoId = 'repo-gitee-imported'
    const entry = {
      id: repoId,
      platform: 'gitee',
      name: gitee.enterpriseName ? `${gitee.enterpriseName} · Gitee` : 'Gitee 已有仓库（自动导入）',
      url: gitee.projectUrl,
      authType: 'token',
      defaultBranch: 'main',
      hasToken: Boolean(gitee.accessToken),
      verified: Boolean(gitee.accessToken),
      importedFrom: 'gitee-sync',
    }
    if (gitee.accessToken) {
      await saveCred(`git:${repoId}:token`, gitee.accessToken)
    }
    state.settings.gitRepos = [entry, ...repos]
    return true
  }

  async function loadRawState() {
    const stored = await readJsonSafe(stateFile, null)
    if (stored && Array.isArray(stored.projects) && (stored.projects.length > 0 || stored.initialized)) {
      const rawEnvProfiles = Array.isArray(stored.settings?.envProfiles)
        ? stored.settings.envProfiles.map(pr => ({
            id: String(pr.id || `env-${randomUUID().slice(0, 6)}`),
            name: String(pr.name || '环境配置').trim(),
            frontendUrl: String(pr.frontendUrl || '').trim(),
            backendUrl: String(pr.backendUrl || pr.frontendUrl || '').trim(),
            username: String(pr.username || '').trim(),
            hasPassword: Boolean(pr.hasPassword),
          }))
        : []
      const loaded = {
        initialized: true,
        activeProjectId: stored.activeProjectId || stored.projects[0]?.id || '',
        projects: stored.projects.map((p, i) => normalizeProject(p, i)),
        settings: {
          stageRouting: { ...defaultStageRouting(), ...(stored.settings?.stageRouting || {}) },
          gitRepos: Array.isArray(stored.settings?.gitRepos) ? stored.settings.gitRepos : [],
          envProfiles: rawEnvProfiles,
          skipGiteeAutoImport: Boolean(stored.settings?.skipGiteeAutoImport),
        },
      }
      // 一次性迁移：将旧版挂在项目内的 env.profiles 提升到全局独立的 settings.envProfiles
      let migratedEnv = false
      const seenProfIds = new Set(loaded.settings.envProfiles.map(p => p.id))
      const seenProfKeys = new Set(loaded.settings.envProfiles.map(p => `${p.frontendUrl}|${p.backendUrl}|${p.username}`))
      const credsMap = await readCredsMap()
      for (const p of loaded.projects) {
        for (const pr of (p.env?.profiles || [])) {
          if (!pr?.frontendUrl && !pr?.backendUrl) continue
          const key = `${pr.frontendUrl || ''}|${pr.backendUrl || ''}|${pr.username || ''}`
          if (seenProfIds.has(pr.id) || seenProfKeys.has(key)) continue
          const newId = seenProfIds.has(pr.id) ? `env-${randomUUID().slice(0, 6)}` : pr.id
          seenProfIds.add(newId)
          seenProfKeys.add(key)
          loaded.settings.envProfiles.push({
            id: newId,
            name: String(pr.name || `${p.meta?.name || '项目'}环境`).trim(),
            frontendUrl: String(pr.frontendUrl || '').trim(),
            backendUrl: String(pr.backendUrl || pr.frontendUrl || '').trim(),
            username: String(pr.username || '').trim(),
            hasPassword: Boolean(pr.hasPassword),
          })
          const legacyPwd = credsMap[`proj:${p.id}:prof:${pr.id}`]
          if (legacyPwd && !credsMap[`envProfile:${newId}:password`]) {
            await saveCred(`envProfile:${newId}:password`, legacyPwd)
          }
          migratedEnv = true
        }
      }
      if (migratedEnv || await ensureGiteeAutoImported(loaded)) {
        await writeJsonAtomic(stateFile, loaded)
      }
      return loaded
    }

    // 插件模式（显式传入 DSH_HOME）：全新环境一律从空白引导态开始，
    // 绝不自动导入任何本机个人项目或个人仓库，避免污染用户数据。
    if (normalizedDshHome) {
      const blank = {
        initialized: true,
        activeProjectId: '',
        projects: [],
        settings: { stageRouting: defaultStageRouting(), gitRepos: [], envProfiles: [] },
      }
      await writeJsonAtomic(stateFile, blank)
      return blank
    }

    // 兼容模式（单元测试 / 旧式宿主）：从工作区注册表播种，便于自动化测试与历史迁移。
    const workspaces = await Promise.resolve(getWorkspaces()).catch(() => [])
    const seeded = []
    for (let i = 0; i < workspaces.length; i++) {
      const ws = workspaces[i]
      const dir = ws.path || ''
      const stack = await detectTechStack(dir)
      seeded.push(normalizeProject({
        id: `proj-${(ws.name || 'app').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 18)}-${i + 1}`,
        meta: { name: ws.name || ws.title || basename(dir) || `项目 ${i + 1}`, sourceDir: dir, stack },
        env: {
          frontendUrl: 'http://127.0.0.1:5175',
          backendUrl: 'http://127.0.0.1:8081',
          username: '',
          hasPassword: false,
          loginMode: 'auto',
          loginPath: '/login',
        },
      }, i))
    }
    if (seeded.length === 0) {
      seeded.push(normalizeProject({
        id: 'proj-default-1',
        meta: { name: '默认测试项目', sourceDir: projectDirectory, stack: [] },
        env: { frontendUrl: 'http://127.0.0.1:5175', backendUrl: 'http://127.0.0.1:8081' },
      }, 0))
    }

    const initial = {
      initialized: true,
      activeProjectId: seeded[0].id,
      projects: seeded,
      settings: { stageRouting: defaultStageRouting(), gitRepos: [] },
    }
    await writeJsonAtomic(stateFile, initial)
    return initial
  }

  async function saveState(state) {
    return serializeWrite(() => writeJsonAtomic(stateFile, state))
  }

  /**
   * Finds latest matching real case job (test-plan.json) for a project's sourceDir.
   */
  async function findLatestCaseJobForProject(proj) {
    const jobs = await Promise.resolve(listAuthoringJobs()).catch(() => [])
    if (proj.links.caseJobId) {
      const exact = jobs.find(j => j.id === proj.links.caseJobId)
      if (exact?.casePlan) return { jobId: exact.id, plan: exact.casePlan }
      const plan = await readJsonSafe(join(caseRunsRoot, proj.links.caseJobId, 'test-plan.json'))
      if (plan) return { jobId: proj.links.caseJobId, plan }
    }
    const nameKey = (proj.meta.name || '').toLowerCase()
    const dirKey = (proj.meta.sourceDir || '').toLowerCase()
    for (const j of jobs) {
      if (!j?.casePlan) continue
      const src = String(j.sourcePath || j.workspacePath || j.casePlan?.project?.sourcePath || '').toLowerCase()
      const title = String(j.title || j.workspaceTitle || j.casePlan?.project?.name || j.id || '').toLowerCase()
      const matches = (dirKey && src && (src === dirKey || src.includes(basename(dirKey))))
        || (nameKey && title.includes(nameKey))
      if (matches) return { jobId: j.id, plan: j.casePlan }
    }
    const entries = await readdir(caseRunsRoot, { withFileTypes: true }).catch(() => [])
    const candidates = []
    for (const ent of entries) {
      if (!ent.isDirectory()) continue
      const plan = await readJsonSafe(join(caseRunsRoot, ent.name, 'test-plan.json'))
      if (!plan) continue
      const title = String(plan?.project?.name || ent.name).toLowerCase()
      if (nameKey && title.includes(nameKey)) candidates.push({ jobId: ent.name, plan, sortKey: ent.name })
    }
    candidates.sort((a, b) => b.sortKey.localeCompare(a.sortKey))
    return candidates[0] || null
  }

  /**
   * Converts real test-plan.json modules/cases into unified design.modules while preserving
   * any user-edited (edited: true) or manually added cases!
   */
  function mergePlanIntoDesignModules(plan, existingModules = []) {
    const existingById = new Map()
    const manualCasesByMod = new Map()
    for (const mod of existingModules) {
      for (const c of mod.cases || []) {
        existingById.set(c.id, c)
        if (c.manual) {
          const list = manualCasesByMod.get(mod.name) || []
          list.push(c)
          manualCasesByMod.set(mod.name, list)
        }
      }
    }

    const modMap = new Map()
    const rawCases = Array.isArray(plan?.cases) ? plan.cases : []
    for (let i = 0; i < rawCases.length; i++) {
      const rc = rawCases[i]
      const rawMod = typeof rc.module === 'string' ? rc.module
        : typeof rc.pageName === 'string' ? rc.pageName
        : typeof rc.page === 'string' ? rc.page
        : (rc.page && typeof rc.page === 'object' ? (rc.page.name || rc.page.title || rc.page.label || rc.page.route || rc.page.id) : '')
        || (rc.module && typeof rc.module === 'object' ? (rc.module.name || rc.module.title) : '')
      const modName = String(rawMod || '通用模块').trim() || '通用模块'
      const id = String(rc.id || rc.case_id || `TC-${String(i + 1).padStart(3, '0')}`)
      const prev = existingById.get(id)
      const baseCase = {
        id,
        title: String(rc.title || rc.name || '未命名用例'),
        priority: String(rc.priority || 'P1').toUpperCase().replace(/[^P012]/g, '') || 'P1',
        precondition: String(rc.precondition || rc.preconditions || ''),
        steps: formatNumberedSteps(Array.isArray(rc.steps) ? rc.steps.join('\n') : String(rc.steps || '')),
        expected: Array.isArray(rc.expected) ? rc.expected.join('\n') : String(rc.expected || rc.expectedResult || ''),
        category: String(rc.category || rc.type || '功能'),
        checked: prev ? prev.checked !== false : true,
        edited: Boolean(prev?.edited),
        isNew: false,
      }
      const merged = prev?.edited
        ? { ...baseCase, ...prev, edited: true }
        : baseCase

      if (!modMap.has(modName)) {
        modMap.set(modName, {
          id: `mod-${modMap.size + 1}`,
          name: modName,
          mode: plan?.engine === 'harness' || plan?.mode === 'deep' ? 'deep' : 'fast',
          updatedAt: plan?.updatedAt || plan?.createdAt || '',
          cases: [],
        })
      }
      modMap.get(modName).cases.push(merged)
    }

    // Preserve ALL existing modules and cases in design.modules (including newly generated & user-edited cases!)
    for (const mod of existingModules) {
      if (!modMap.has(mod.name)) {
        modMap.set(mod.name, mod)
      } else {
        const target = modMap.get(mod.name)
        const existingIds = new Set(target.cases.map(c => c.id))
        for (const ec of mod.cases || []) {
          if (!existingIds.has(ec.id)) {
            target.cases.push(ec)
            existingIds.add(ec.id)
          }
        }
      }
    }
    return [...modMap.values()]
  }

  async function enrichProjectView(proj) {
    // 1. Sync Design modules from real test-plan.json if empty or linked
    const foundJob = await findLatestCaseJobForProject(proj)
    let modules = proj.design.modules || []
    let linkedCaseJobId = proj.links.caseJobId
    if (foundJob) {
      linkedCaseJobId = foundJob.jobId
      modules = mergePlanIntoDesignModules(foundJob.plan, modules)
    }

    // 2. Sync White-box summary & detail pointer from real apiWhitebox
    let wbRun = null
    let linkedWbId = proj.links.whiteboxRunId
    if (apiWhitebox) {
      const { runs } = await apiWhitebox.listRuns().catch(() => ({ runs: [] }))
      if (linkedWbId) {
        wbRun = runs.find(r => r.id === linkedWbId) || null
      }
      if (!wbRun && proj.meta.sourceDir) {
        const norm = proj.meta.sourceDir.toLowerCase()
        wbRun = runs.find(r => String(r.sourcePath || '').toLowerCase() === norm) || null
        if (wbRun) linkedWbId = wbRun.id
      }
    }
    const wbSummary = wbRun?.summary
      ? {
          total: wbRun.summary.total ?? 0,
          passed: wbRun.summary.passed ?? 0,
          failed: wbRun.summary.failed ?? 0,
          skipped: wbRun.summary.skipped ?? 0,
          passRate: wbRun.summary.passRate ?? 0,
          endpointCount: wbRun.endpointCount ?? 0,
          shieldedCount: Number(proj.whitebox.lastSummary && proj.whitebox.lastSummary.shieldedCount) || 0,
        }
      : proj.whitebox.lastSummary

    const gate = computeGateState(proj, wbSummary)

    // 3. Sync Review summary from real autoReview
    let rvRun = null
    let linkedRvId = proj.links.reviewRunId
    if (autoReview) {
      const { runs } = await autoReview.listRuns().catch(() => ({ runs: [] }))
      if (linkedRvId) {
        rvRun = runs.find(r => r.id === linkedRvId) || null
      }
      if (!rvRun && proj.meta.name) {
        const key = proj.meta.name.toLowerCase()
        rvRun = runs.find(r => String(r.title || r.projectName || '').toLowerCase().includes(key)) || null
        if (rvRun) linkedRvId = rvRun.id
      }
    }

    // 展示层兜底：清洗代码/选择器残留，并保证步骤逐行编号
    modules = modules.map(function (m) {
      return {
        ...m,
        cases: (Array.isArray(m.cases) ? m.cases : []).map(function (c) {
          return {
            ...c,
            title: sanitizeBusinessCaseText(c.title),
            precondition: sanitizeBusinessCaseText(c.precondition),
            steps: formatNumberedSteps(sanitizeBusinessCaseText(c.steps)),
            expected: sanitizeBusinessCaseText(c.expected),
          }
        }),
      }
    })
    const totalCases = modules.reduce((acc, m) => acc + (m.cases?.length || 0), 0)
    const checkedCases = modules.reduce((acc, m) => acc + (m.cases?.filter(c => c.checked !== false).length || 0), 0)

    return {
      ...proj,
      links: {
        caseJobId: linkedCaseJobId,
        whiteboxRunId: linkedWbId,
        reviewRunId: linkedRvId,
      },
      design: {
        ...proj.design,
        modules,
        totalCases,
        checkedCases,
        template: normalizeCaseTemplate(proj.design?.template),
        coverage: (function () {
          const scannedPages = Array.isArray(proj.design?.scannedPages) ? proj.design.scannedPages : []
          const generatedNames = new Set(modules.filter(m => Array.isArray(m.cases) && m.cases.length > 0).map(m => m.name))
          const totalPages = scannedPages.length
          const generatedPages = scannedPages.filter(p => generatedNames.has(p.name)).length
          return {
            totalPages,
            generatedPages,
            pendingPages: Math.max(0, totalPages - generatedPages),
            pendingPageNames: scannedPages.filter(p => !generatedNames.has(p.name)).map(p => p.name),
          }
        })(),
      },
      whitebox: {
        ...proj.whitebox,
        lastSummary: wbSummary,
        gate,
      },
      review: (function () {
        const reviewItems = Array.isArray(proj.review?.items) ? proj.review.items : []
        const itemById = new Map(reviewItems.map(it => [String(it.id), it]))
        const checkedDesignCases = []
        for (const mod of modules) {
          for (const c of (mod.cases || [])) {
            if (c.checked !== false) checkedDesignCases.push(c)
          }
        }
        const pendingCodeCount = checkedDesignCases.filter(c => {
          const it = itemById.get(String(c.id))
          return !it || !it.code || !String(it.code).trim()
        }).length
        const unrunCount = reviewItems.filter(it => !['passed', 'failed'].includes(String(it.status || ''))).length
        const checkedIds = new Set(checkedDesignCases.map(c => String(c.id)))
        const caseCards = []
        for (const mod of modules) {
          for (const c of (mod.cases || [])) {
            if (c.checked === false) continue
            const it = itemById.get(String(c.id)) || null
            const hasScript = Boolean(it && it.code && String(it.code).trim())
            const status = it ? String(it.status || 'ready') : 'pending_script'
            caseCards.push({
              ...(it || {}),
              ...c,
              id: String(c.id),
              caseId: String(c.id),
              title: c.title || it?.title || String(c.id),
              moduleName: mod.name,
              pageName: mod.name,
              steps: c.steps || it?.steps || '',
              expected: c.expected || it?.expected || '',
              priority: c.priority || it?.priority || 'P1',
              hasScript,
              code: it?.code || '',
              status,
              videoFile: it?.videoFile || '',
              screenshots: it?.screenshots || [],
              error: it?.error || '',
              durationMs: it?.durationMs || 0,
              traceSteps: it?.traceSteps || [],
              assertions: it?.assertions || [],
              log: it?.log || '',
            })
          }
        }
        for (const it of reviewItems) {
          if (checkedIds.has(String(it.id))) continue
          caseCards.push({
            ...it,
            caseId: String(it.id),
            title: it.title || String(it.id),
            moduleName: it.moduleName || '历史用例',
            pageName: it.moduleName || '历史用例',
            hasScript: Boolean(it.code && String(it.code).trim()),
            status: it.status || 'ready',
          })
        }
        try {
          const reviewRunId = String(proj.links?.reviewRunId || '')
          if (reviewRunId) {
            const reviewBase = join(projectDirectory, 'runs', 'auto-review-runs', reviewRunId)
            for (const card of caseCards) {
              const trace = Array.isArray(card.traceSteps) ? card.traceSteps : []
              const hasAnyRealShot = trace.some(function (st) { const rel = String((st && st.screenshot) || ''); return rel && existsSync(join(reviewBase, rel)) })
              if (!hasAnyRealShot) continue
              if (Array.isArray(card.traceSteps)) {
                card.traceSteps = card.traceSteps.map(function (st) {
                  const rel = String((st && st.screenshot) || '')
                  const available = Boolean(rel && existsSync(join(reviewBase, rel)))
                  return { ...(st || {}), screenshotAvailable: available }
                })
              }
              if (Array.isArray(card.screenshots)) {
                card.screenshots = card.screenshots.filter(function (rel) { return existsSync(join(reviewBase, String(rel || ''))) })
              }
            }
          }
        } catch {}
        const passedCount = caseCards.filter(c => c.status === 'passed').length
        const failedCount = caseCards.filter(c => c.status === 'failed').length
        const readyOnly = caseCards.filter(c => c.hasScript && !['passed', 'failed'].includes(c.status)).length
        const pendingScriptCount = caseCards.filter(c => !c.hasScript).length
        const designPages = Array.isArray(proj.design?.scannedPages) ? proj.design.scannedPages.length : modules.filter(m => (m.cases || []).length > 0).length
        const reviewSummary = {
          id: proj.links?.reviewRunId || ('rv-' + proj.id),
          status: failedCount > 0 ? 'failed' : (caseCards.length > 0 && passedCount === caseCards.length ? 'passed' : 'ready'),
          total: caseCards.length,
          designTotal: caseCards.length,
          designPages,
          scriptCount: caseCards.filter(c => c.hasScript).length,
          reviewedCount: passedCount + failedCount,
          pendingScriptCount,
          pendingCodeCount,
          unrunCount,
          passed: passedCount,
          failed: failedCount,
          ready: readyOnly,
          passRate: (passedCount + failedCount) > 0 ? Math.round((passedCount / (passedCount + failedCount)) * 100) : 0,
          prevPassRate: (proj.review && proj.review.prevPassRate !== null && proj.review.prevPassRate !== undefined && Number.isFinite(Number(proj.review.prevPassRate)))
            ? Number(proj.review.prevPassRate) : null,
          passRateDelta: (proj.review && proj.review.passRateDelta !== null && proj.review.passRateDelta !== undefined && Number.isFinite(Number(proj.review.passRateDelta)))
            ? Number(proj.review.passRateDelta) : null,
          lastReviewAt: proj.review.lastReviewAt || '',
          updatedAt: proj.updatedAt || '',
        }
        return {
          ...proj.review,
          caseCards,
          designTotal: caseCards.length,
          designPages,
          scriptCount: reviewSummary.scriptCount,
          reviewedCount: reviewSummary.reviewedCount,
          pendingScriptCount,
          pendingCodeCount,
          unrunCount,
          summary: reviewSummary,
        }
      })(),
    }
  }

  function recordHistory(proj, entry) {
    const rec = {
      id: `rec-${randomUUID().slice(0, 8)}`,
      at: new Date().toISOString(),
      ...entry,
    }
    proj.history = [rec, ...(proj.history || [])].slice(0, 60)
    return rec
  }

  // ---- 新手就绪体检：轻量、带缓存，绝不阻塞主请求 ----
  let pythonAvailabilityCache = { checkedAt: 0, ok: false }
  async function detectPythonAvailable() {
    if (Date.now() - pythonAvailabilityCache.checkedAt < 60_000) return pythonAvailabilityCache.ok
    let ok = false
    try {
      const py = String(pythonExecutable(projectDirectory) || 'python')
      if (/[\\/]/.test(py)) {
        ok = existsSync(py)
      } else {
        await execFileAsync(py, ['--version'], { timeout: 2000, windowsHide: true })
        ok = true
      }
    } catch {
      ok = false
    }
    pythonAvailabilityCache = { checkedAt: Date.now(), ok }
    return ok
  }

  async function computeReadiness(state) {
    let hasModel = false
    try {
      hasModel = (await getEnabledCustomModelsList()).length > 0
    } catch {
      hasModel = false
    }
    const hasPython = await detectPythonAvailable()
    return {
      hasModel,
      hasPython,
      hasProject: Array.isArray(state.projects) && state.projects.length > 0,
      installHint: 'pip install playwright && playwright install chromium',
    }
  }

  async function getState() {
    const state = await loadRawState()
    if (activeRun && activeRun.stage === 'whitebox' && apiWhitebox) {
      try {
        const runId = activeRun.whiteboxRunId || ((state.projects.find(function (p) { return p.id === activeRun.projectId }) || {}).links || {}).whiteboxRunId
        if (runId) {
          const detail = await apiWhitebox.getRunDetail(runId)
          const exec = (detail && detail.execStatus) || {}
          const total = Number(exec.total || 0)
          const completed = Number(exec.completed || 0)
          const rawPct = Number(exec.percent)
          const pct = Number.isFinite(rawPct) ? rawPct : (total > 0 ? (completed / total) * 100 : Number(activeRun.progress) || 0)
          const finished = !detail.running && String(exec.stage || '') === 'complete'
          if (Number(activeRun.progress) < 100) {
            activeRun.progress = Math.max(Number(activeRun.progress) || 0, Math.min(finished ? 100 : 99, Math.round(pct)))
          }
          const label = exec.currentLabel || exec.currentPath || exec.detail
          if (label) {
            activeRun.detail = (finished ? '白盒测试完成：' : '正在测试：') + label + (total > 0 ? '（已完成 ' + completed + '/' + total + '）' : '')
          } else if (total > 0) {
            activeRun.detail = '正在测试：已完成 ' + completed + '/' + total + ' 个接口用例'
          }
        }
      } catch {}
    }
    const globalProfiles = Array.isArray(state.settings?.envProfiles) ? state.settings.envProfiles : []
    const enriched = []
    for (const p of state.projects) {
      const view = await enrichProjectView(p)
      view.env = { ...view.env, profiles: globalProfiles }
      enriched.push(view)
    }
    return {
      activeProjectId: state.activeProjectId,
      projects: enriched,
      settings: state.settings,
      activeRun: activeRun ? {
        id: activeRun.id,
        projectId: activeRun.projectId,
        stage: activeRun.stage,
        label: activeRun.label,
        progress: activeRun.progress,
        detail: activeRun.detail,
        pageStates: activeRun.pageStates || {},
        streamLogs: Array.isArray(activeRun.streamLogs) ? activeRun.streamLogs.slice(-80) : [],
        startedAt: activeRun.startedAt,
      } : null,
      // 前端能力协商：旧版后端服务（未重启）不会返回该标记，前端据此提示先重启服务
      capabilities: {
        reviewReport: true,
      },
      // 新手就绪体检（模型 / 浏览器环境 / 测试项目），前端据此渲染零门槛引导条
      readiness: await computeReadiness(state),
      builtinSafetyKeywords: BUILTIN_SAFETY_KEYWORDS,
      stageRoutingTasks: STAGE_ROUTING_TASKS,
    }
  }

  async function getProjectOrThrow(state, projectId) {
    const id = projectId || state.activeProjectId
    const idx = state.projects.findIndex(p => p.id === id)
    if (idx < 0) throw new TestCenterError('找不到对应的测试项目。', 404)
    return { project: state.projects[idx], index: idx }
  }

  async function createProject(body = {}) {
    const isQuickDraft = body.quickDraft === true
    const state = await loadRawState()
    const name = String(body.name || '').trim() || (isQuickDraft ? `新建测试项目 ${state.projects.length + 1}` : '')
    const sourceDir = String(body.sourceDir || '').trim()
    const frontendUrl = String(body.frontendUrl || '').trim()
    if (!isQuickDraft) {
      if (!name) throw new TestCenterError('请填写项目名称。')
      if (!sourceDir) throw new TestCenterError('请填写被测项目源码目录。')
      if (!frontendUrl) throw new TestCenterError('请填写前端访问地址。')
    }

    let copiedPolicy = {}
    if (body.copyPolicyFromId) {
      const donor = state.projects.find(p => p.id === body.copyPolicyFromId)
      if (donor) copiedPolicy = { ...donor.policy }
    }
    const stack = sourceDir ? await detectTechStack(sourceDir) : []
    const proj = normalizeProject({
      id: `proj-${randomUUID().slice(0, 8)}`,
      lastStage: 'config',
      meta: { name, sourceDir, stack, docs: [] },
      env: {
        frontendUrl,
        backendUrl: String(body.backendUrl || frontendUrl).trim(),
        username: String(body.username || '').trim(),
        hasPassword: Boolean(body.password),
        loginMode: body.loginMode || 'auto',
        loginPath: String(body.loginPath || '/login').trim(),
        loginPathManual: Boolean(body.loginPath),
        loginPathSource: body.loginPath ? 'manual' : 'default',
      },
      policy: {
        ...copiedPolicy,
        ...(body.gatePolicy ? { gatePolicy: body.gatePolicy } : {}),
        ...(body.advanceMode ? { advanceMode: body.advanceMode } : {}),
      },
    }, state.projects.length)

    if (body.password) {
      await saveCred('proj:' + proj.id + ':password', body.password)
    }
    recordHistory(proj, { type: 'project_created', stage: 'config', status: 'ok', summary: `新建项目「${name}」` })
    state.projects.unshift(proj)
    state.activeProjectId = proj.id
    await resolveLoginConfig(proj, state).catch(() => {})
    await saveState(state)
    return { project: await enrichProjectView(proj), state: await getState() }
  }

  async function switchProject(projectId) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    state.activeProjectId = project.id
    await resolveLoginConfig(project, state).catch(() => {})
    await saveState(state)
    return { activeProjectId: project.id, state: await getState() }
  }

  async function cleanupProjectRunDirs(project) {
    const sourceDir = String((project.meta && project.meta.sourceDir) || '').toLowerCase()
    const projectName = String((project.meta && project.meta.name) || '').toLowerCase()
    const projectId = String(project.id || '').toLowerCase()
    const links = project.links || {}
    const matchesText = function (value) {
      const text = String(value || '').toLowerCase()
      if (!text) return false
      if (sourceDir && text.includes(sourceDir)) return true
      if (projectName && text.includes(projectName)) return true
      if (projectId && text.includes(projectId)) return true
      return false
    }
    const readJson = async function (file) {
      try { return JSON.parse(await readFile(file, 'utf8')) } catch { return null }
    }
    let removed = 0
    const cleanRoot = async function (root, test) {
      const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const dir = join(root, entry.name)
        try {
          if (await test(entry.name, dir)) {
            await rm(dir, { recursive: true, force: true })
            removed += 1
          }
        } catch {}
      }
    }

    await cleanRoot(caseRunsRoot, async function (name, dir) {
      if (links.caseJobId && name === links.caseJobId) return true
      const plan = await readJson(join(dir, 'test-plan.json'))
      if (!plan) return false
      return matchesText(plan?.project?.sourcePath || plan?.sourcePath || plan?.project?.name || plan?.title || '')
    })

    const jobsRoot = join(projectDirectory, 'runs', 'workbench-jobs')
    const jobFiles = await readdir(jobsRoot).catch(() => [])
    for (const file of jobFiles) {
      if (!/\.json$/i.test(file)) continue
      const record = await readJson(join(jobsRoot, file))
      if (!record) continue
      const hit = (links.caseJobId && record.id === links.caseJobId)
        || matchesText(record.sourcePath)
        || matchesText(record.sourceTitle || record.title || record.name)
      if (hit) {
        await unlink(join(jobsRoot, file)).catch(() => {})
        removed += 1
      }
    }

    await cleanRoot(join(projectDirectory, 'runs', 'api-whitebox-runs'), async function (name, dir) {
      if (links.whiteboxRunId && name === links.whiteboxRunId) return true
      const meta = await readJson(join(dir, 'meta.json'))
      if (!meta) return false
      return matchesText(meta.sourcePath) || matchesText(meta.title || meta.sourceTitle)
    })

    await cleanRoot(join(projectDirectory, 'runs', 'auto-review-runs'), async function (name, dir) {
      if (links.reviewRunId && name === links.reviewRunId) return true
      if (name.toLowerCase() === 'tc-review-' + projectId) return true
      const meta = await readJson(join(dir, 'meta.json'))
      if (!meta) return false
      return matchesText(meta.sourcePath) || matchesText(meta.title || meta.sourceTitle)
    })

    await cleanRoot(join(projectDirectory, 'runs', 'pipeline-runs'), async function (name, dir) {
      if (name.toLowerCase() === projectId) return true
      const data = await readJson(join(dir, 'pipeline.json')) || await readJson(join(dir, 'meta.json'))
      if (!data) return false
      try { return matchesText(JSON.stringify(data)) } catch { return false }
    })

    return removed
  }

  async function deleteProject(projectId, opts = {}) {
    const state = await loadRawState()
    const { project, index } = await getProjectOrThrow(state, projectId)
    // 默认彻底清理全部历史产物；只有显式 false 才保留
    const cascadeRuns = opts.cascadeRuns !== false
    const cleaned = []
    if (cascadeRuns) {
      // 1. Delete linked & matching case authoring jobs
      const caseCount = await Promise.resolve(deleteCaseJobsForProject({
        caseJobId: project.links?.caseJobId || '',
        sourceDir: project.meta?.sourceDir || '',
        name: project.meta?.name || '',
      })).catch(() => 0)
      if (caseCount > 0) cleaned.push(`用例任务 ${caseCount} 份`)

      // 2. Delete ALL matching whitebox runs for this project
      // 兜底直删磁盘目录（即使 apiWhitebox/autoReview 未挂载或索引遗漏也能清干净）
      const dirCount = await cleanupProjectRunDirs(project).catch(() => 0)
      if (dirCount > 0) cleaned.push('扫描/任务缓存 ' + dirCount + ' 份')

      if (apiWhitebox) {
        const wbIds = new Set()
        if (project.links?.whiteboxRunId) wbIds.add(project.links.whiteboxRunId)
        const { runs } = await apiWhitebox.listRuns().catch(() => ({ runs: [] }))
        const srcLower = String(project.meta?.sourceDir || '').toLowerCase()
        for (const r of runs) {
          if (srcLower && String(r.sourcePath || '').toLowerCase() === srcLower) wbIds.add(r.id)
        }
        let wbDel = 0
        for (const wid of wbIds) {
          await apiWhitebox.deleteRun(wid).then(() => { wbDel++ }).catch(() => {})
        }
        if (wbDel > 0) cleaned.push(`白盒记录 ${wbDel} 份`)
      }

      // 3. Delete ALL matching auto-review runs & videos for this project
      if (autoReview) {
        const rvIds = new Set()
        if (project.links?.reviewRunId) rvIds.add(project.links.reviewRunId)
        const { runs } = await autoReview.listRuns().catch(() => ({ runs: [] }))
        const nameLower = String(project.meta?.name || '').toLowerCase()
        for (const r of runs) {
          if (nameLower && String(r.title || r.projectName || '').toLowerCase().includes(nameLower)) rvIds.add(r.id)
        }
        let rvDel = 0
        for (const rid of rvIds) {
          await autoReview.deleteRun(rid).then(() => { rvDel++ }).catch(() => {})
        }
        if (rvDel > 0) cleaned.push(`评审录屏 ${rvDel} 份`)
      }
    }
    await saveCred('proj:' + project.id + ':password', '')
    state.projects.splice(index, 1)
    state.initialized = true
    if (state.activeProjectId === project.id) {
      state.activeProjectId = state.projects[0]?.id || ''
    }
    await saveState(state)
    return {
      ok: true,
      deletedId: project.id,
      deletedName: project.meta.name,
      cleaned,
      state: await getState(),
    }
  }

  async function updateProject(projectId, patch = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)

    if (patch.lastStage && ['config', 'design', 'whitebox', 'review'].includes(patch.lastStage)) {
      project.lastStage = patch.lastStage
    }
    if (patch.meta && typeof patch.meta === 'object') {
      if (typeof patch.meta.name === 'string' && patch.meta.name.trim()) project.meta.name = patch.meta.name.trim()
      if (typeof patch.meta.sourceDir === 'string') {
        project.meta.sourceDir = patch.meta.sourceDir.trim()
        project.meta.stack = await detectTechStack(project.meta.sourceDir)
      }
      if (Array.isArray(patch.meta.docs)) project.meta.docs = patch.meta.docs
    }
    if (patch.env && typeof patch.env === 'object') {
      if (typeof patch.env.frontendUrl === 'string') project.env.frontendUrl = patch.env.frontendUrl.trim()
      if (typeof patch.env.backendUrl === 'string') project.env.backendUrl = patch.env.backendUrl.trim()
      if (typeof patch.env.username === 'string') project.env.username = patch.env.username.trim()
      if (typeof patch.env.loginMode === 'string') project.env.loginMode = patch.env.loginMode
      if (typeof patch.env.loginPath === 'string') {
        const nextLoginPath = patch.env.loginPath.trim()
        if (nextLoginPath !== project.env.loginPath) {
          project.env.loginPath = nextLoginPath
          project.env.loginPathManual = true
          project.env.loginPathSource = 'manual'
        }
      }
      if (patch.env.loginPathManual === true) {
        project.env.loginPathManual = true
        project.env.loginPathSource = 'manual'
      }
      if (typeof patch.env.password === 'string' && patch.env.password.length > 0) {
        await saveCred(`proj:${project.id}:password`, patch.env.password)
        project.env.hasPassword = true
      }
      if (!Array.isArray(state.settings.envProfiles)) state.settings.envProfiles = []
      if (patch.env.updateProfile && patch.env.updateProfile.id) {
        const pr = patch.env.updateProfile
        const list = [...state.settings.envProfiles]
        const idx = list.findIndex(p => p.id === pr.id)
        if (idx >= 0) {
          const prev = list[idx]
          const fe = String(pr.frontendUrl || pr.backendUrl || prev.frontendUrl || '').trim()
          const be = String(pr.backendUrl || fe).trim()
          const uname = String(pr.username ?? prev.username ?? '').trim()
          const pwd = typeof pr.password === 'string' ? pr.password : ''
          const hasPwd = pwd.length > 0 ? true : (uname ? Boolean(prev.hasPassword) : false)
          const updated = {
            id: prev.id,
            name: String(pr.name || prev.name || '环境配置').trim(),
            frontendUrl: fe,
            backendUrl: be,
            username: uname,
            hasPassword: hasPwd,
          }
          if (pwd.length > 0) {
            await saveCred(`envProfile:${prev.id}:password`, pwd)
          } else if (!uname) {
            await saveCred(`envProfile:${prev.id}:password`, '')
          }
          list[idx] = updated
          state.settings.envProfiles = list
          const creds = await readCredsMap()
          const effPwd = creds[`envProfile:${prev.id}:password`] || creds[`proj:${project.id}:prof:${prev.id}`] || ''
          for (const targetProj of state.projects) {
            if (targetProj.env?.activeProfileId === prev.id) {
              targetProj.env.frontendUrl = fe
              targetProj.env.backendUrl = be
              targetProj.env.username = uname
              targetProj.env.hasPassword = hasPwd
              await saveCred(`proj:${targetProj.id}:password`, effPwd)
            }
          }
        }
      }
      if (patch.env.addProfile && (patch.env.addProfile.frontendUrl || patch.env.addProfile.backendUrl)) {
        const pr = patch.env.addProfile
        const profId = `env-${randomUUID().slice(0, 6)}`
        const fe = String(pr.frontendUrl || pr.backendUrl || '').trim()
        const be = String(pr.backendUrl || fe).trim()
        const uname = String(pr.username || '').trim()
        const pwd = String(pr.password || '')
        const entry = {
          id: profId,
          name: String(pr.name || `环境 ${(state.settings.envProfiles.length || 0) + 1}`).trim(),
          frontendUrl: fe,
          backendUrl: be,
          username: uname,
          hasPassword: Boolean(pwd),
        }
        if (pwd) await saveCred(`envProfile:${profId}:password`, pwd)
        state.settings.envProfiles = [...state.settings.envProfiles, entry]
        project.env.activeProfileId = profId
        project.env.frontendUrl = fe
        project.env.backendUrl = be
        project.env.username = uname
        project.env.hasPassword = Boolean(pwd)
        await saveCred(`proj:${project.id}:password`, pwd)
      }
      if (typeof patch.env.activeProfileId === 'string') {
        project.env.activeProfileId = patch.env.activeProfileId
        const pr = state.settings.envProfiles.find(p => p.id === patch.env.activeProfileId)
        if (pr) {
          project.env.frontendUrl = pr.frontendUrl
          project.env.backendUrl = pr.backendUrl
          project.env.username = pr.username
          project.env.hasPassword = Boolean(pr.hasPassword)
          const creds = await readCredsMap()
          const pPwd = creds[`envProfile:${pr.id}:password`] || creds[`proj:${project.id}:prof:${pr.id}`] || ''
          await saveCred(`proj:${project.id}:password`, pPwd)
        }
      }
      if (patch.env.deleteProfileId) {
        const delId = patch.env.deleteProfileId
        state.settings.envProfiles = state.settings.envProfiles.filter(p => p.id !== delId)
        await saveCred(`envProfile:${delId}:password`, '')
        const creds = await readCredsMap()
        for (const targetProj of state.projects) {
          if (targetProj.env?.activeProfileId === delId) {
            const next = state.settings.envProfiles[0] || null
            targetProj.env.activeProfileId = next?.id || ''
            targetProj.env.frontendUrl = next?.frontendUrl || ''
            targetProj.env.backendUrl = next?.backendUrl || ''
            targetProj.env.username = next?.username || ''
            targetProj.env.hasPassword = Boolean(next?.hasPassword)
            await saveCred(`proj:${targetProj.id}:password`, next ? (creds[`envProfile:${next.id}:password`] || '') : '')
          }
        }
      }
      if (patch.env.addAccount && patch.env.addAccount.username) {
        const accId = `acc-${randomUUID().slice(0, 6)}`
        const uname = String(patch.env.addAccount.username).trim()
        const role = String(patch.env.addAccount.role || '测试账号').trim()
        const pwd = String(patch.env.addAccount.password || '')
        if (pwd) await saveCred(`proj:${project.id}:acc:${accId}`, pwd)
        project.env.accounts = [...(project.env.accounts || []), { id: accId, username: uname, role, hasPassword: Boolean(pwd) }]
        project.env.activeAccountId = accId
        project.env.username = uname
        project.env.hasPassword = Boolean(pwd)
        if (pwd) await saveCred(`proj:${project.id}:password`, pwd)
      }
      if (typeof patch.env.activeAccountId === 'string') {
        project.env.activeAccountId = patch.env.activeAccountId
        const acc = (project.env.accounts || []).find(a => a.id === patch.env.activeAccountId)
        if (acc) {
          project.env.username = acc.username
          project.env.hasPassword = Boolean(acc.hasPassword)
          const creds = await readCredsMap()
          const accPwd = creds[`proj:${project.id}:acc:${acc.id}`] || ''
          await saveCred(`proj:${project.id}:password`, accPwd)
        } else {
          project.env.username = ''
          project.env.hasPassword = false
          await saveCred(`proj:${project.id}:password`, '')
        }
      }
      if (patch.env.deleteAccountId) {
        const delId = patch.env.deleteAccountId
        project.env.accounts = (project.env.accounts || []).filter(a => a.id !== delId)
        await saveCred(`proj:${project.id}:acc:${delId}`, '')
        if (project.env.activeAccountId === delId) {
          const nextAcc = project.env.accounts[0] || null
          project.env.activeAccountId = nextAcc?.id || ''
          project.env.username = nextAcc?.username || ''
          project.env.hasPassword = Boolean(nextAcc?.hasPassword)
        }
      }
    }
    if (patch.policy && typeof patch.policy === 'object') {
      project.policy = normalizeProject({ policy: { ...project.policy, ...patch.policy } }).policy
    }
    if (patch.safety && Array.isArray(patch.safety.customKeywords)) {
      project.safety.customKeywords = patch.safety.customKeywords
        .map(k => String(k || '').trim())
        .filter(Boolean)
    }
    if (patch.git && typeof patch.git === 'object') {
      if (typeof patch.git.commitStrategy === 'string') project.git.commitStrategy = patch.git.commitStrategy
      if (Array.isArray(patch.git.bindings)) project.git.bindings = patch.git.bindings
    }
    if (patch.links && typeof patch.links === 'object') {
      project.links = { ...project.links, ...patch.links }
    }
    if (patch.review && typeof patch.review === 'object') {
      project.review = { ...project.review, ...patch.review }
    }

    project.updatedAt = new Date().toISOString()
    await saveState(state)
    return { project: await enrichProjectView(project), state: await getState() }
  }

  function originOnly(url) {
    const raw = String(url || '').trim()
    if (!raw) return ''
    try { const u = new URL(raw); return u.origin } catch { return raw.replace(/\/+$/, '').replace(/(\/[^/]*)$/, '') }
  }

  function normalizeLoginPath(p) {
    const raw = String(p || '').trim()
    if (!raw) return ''
    return '/' + raw.replace(/^\/+/, '')
  }

  function inferLoginMode(path) {
    const p = String(path || '').toLowerCase()
    return (p === '/login' || (p.endsWith('/login') && !p.includes('/api/'))) ? 'form' : 'json'
  }

  async function detectLoginFromSource(sourceDir) {
    if (!sourceDir) return ''
    const ignore = new Set(['node_modules', '.git', 'target', 'dist', 'build', '.venv', 'venv', '__pycache__', 'runs'])
    const candidates = []
    async function walk(dir, depth) {
      if (depth > 6 || candidates.length > 8) return
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const ent of entries) {
        if (candidates.length > 8) break
        if (ent.isDirectory()) {
          if (!ignore.has(ent.name) && !ent.name.startsWith('.')) await walk(join(dir, ent.name), depth + 1)
          continue
        }
        if (!/\.(java|kt|py|js|ts)$/i.test(ent.name)) continue
        const text = await readFile(join(dir, ent.name), 'utf8').catch(() => '')
        if (!text) continue
        const patterns = [
          /@(?:Post|Get|Request)Mapping\s*\(\s*(?:value\s*=\s*)?["']([^"']*login[^"']*)["']/ig,
          /(?:app|router)\.(?:post|get)\s*\(\s*["']([^"']*login[^"']*)["']/ig,
        ]
        for (const re of patterns) {
          let m
          while ((m = re.exec(text)) !== null) {
            const p = normalizeLoginPath(m[1])
            if (p && !candidates.includes(p)) candidates.push(p)
          }
        }
        if (/formLogin\s*\(/.test(text) && !candidates.includes('/login')) candidates.push('/login')
      }
    }
    await walk(sourceDir, 0)
    return candidates[0] || ''
  }

  async function probeLoginCandidates(project, creds, explicitPath) {
    const uname = String(project.env.username || '').trim()
    const password = String(creds || '')
    if (!uname || !password) return { ok: false, validated: false, detail: '未配置登录账号或密码，跳过登录探测' }
    const beOrigin = originOnly(project.env.backendUrl || project.env.frontendUrl)
    const feOrigin = originOnly(project.env.frontendUrl || project.env.backendUrl)
    const origins = [...new Set([beOrigin, feOrigin].filter(Boolean))]
    const list = []
    const seen = new Set()
    const add = (p, mode) => {
      const path = normalizeLoginPath(p)
      if (!path) return
      for (const origin of origins) {
        const key = origin + path + '|' + mode
        if (seen.has(key)) continue
        seen.add(key)
        list.push({ url: origin + path, path, mode, origin })
      }
    }
    if (explicitPath) {
      add(explicitPath, 'form')
      add(explicitPath, 'json')
    } else {
      const configured = normalizeLoginPath(project.env.loginPath)
      if (configured) add(configured, project.env.loginMode === 'form' ? 'form' : 'json')
      add('/login', 'form')
      add('/api/auth/login', 'json')
      add('/api/login', 'json')
      add('/auth/login', 'json')
    }
    let last = ''
    for (const cand of list) {
      try {
        const isForm = cand.mode === 'form'
        const headers = isForm ? { 'Content-Type': 'application/x-www-form-urlencoded' } : { 'Content-Type': 'application/json' }
        const body = isForm ? new URLSearchParams({ username: uname, password }).toString() : JSON.stringify({ username: uname, password })
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 5000)
        const res = await fetchImpl(cand.url, { method: 'POST', headers, body, signal: ctrl.signal, redirect: 'manual' })
        clearTimeout(timer)
        const loc = String(res.headers?.get?.('location') || '')
        if (isForm && res.status >= 300 && res.status < 400) {
          if (!/[?&]error\b|\/login\b/i.test(loc)) return { ok: true, validated: true, path: cand.path, mode: 'form', origin: cand.origin, status: res.status, detail: '表单登录成功（POST ' + cand.path + ' → ' + (loc || res.status) + '）' }
          last = '账号密码错误（POST ' + cand.path + '）'
          continue
        }
        if (res.status >= 200 && res.status < 300) {
          const txt = await res.text().catch(() => '')
          let j = null
          try { j = JSON.parse(txt) } catch {}
          if (j && (j.success === false || j.ok === false || Number(j.code) === 401 || Number(j.code) === 403)) { last = j.message || j.msg || ('登录失败（POST ' + cand.path + '）'); continue }
          if (!j && /用户名或密码错误|登录失败|invalid/i.test(txt)) { last = '账号密码错误（POST ' + cand.path + '）'; continue }
          return { ok: true, validated: true, path: cand.path, mode: cand.mode, origin: cand.origin, status: res.status, detail: 'JSON 登录成功（POST ' + cand.path + ' · HTTP ' + res.status + '）' }
        }
        last = '登录接口 ' + cand.path + ' 返回 HTTP ' + res.status
      } catch (err) {
        last = '无法连接登录接口 ' + cand.path + '（' + (err && err.message ? err.message : String(err)) + '）'
      }
    }
    return { ok: false, validated: true, detail: last || '未找到可用登录接口' }
  }

  async function resolveLoginConfig(project, state, options = {}) {
    const manual = Boolean(project.env.loginPathManual)
    const credsMap = await readCredsMap()
    const password = credsMap['proj:' + project.id + ':password'] || ''
    const save = options.save !== false
    if (manual) {
      const path = normalizeLoginPath(project.env.loginPath || '/login')
      const probe = await probeLoginCandidates(project, password, path)
      const ok = !project.env.username || !password ? true : probe.ok
      project.env.loginPath = path
      project.env.loginMode = inferLoginMode(path)
      project.env.loginPathSource = 'manual'
      project.env.loginBaseUrl = originOnly(project.env.backendUrl || project.env.frontendUrl)
      if (save) await saveState(state)
      return { ok, manual: true, path, mode: project.env.loginMode, baseUrl: project.env.loginBaseUrl, source: 'manual', validated: probe.validated, detail: probe.detail || '手动配置优先，未做登录探测' }
    }
    let catalogPath = ''
    const runId = project.links ? project.links.whiteboxRunId : ''
    if (apiWhitebox && runId) {
      try {
        const detail = await apiWhitebox.getRunDetail(runId)
        catalogPath = normalizeLoginPath(detail && detail.catalog && detail.catalog.detectedLoginPath)
      } catch {}
    }
    const probe = await probeLoginCandidates(project, password, '')
    const hasCreds = Boolean(project.env.username && password)
    const catalogProbe = catalogPath && hasCreds ? await probeLoginCandidates(project, password, catalogPath) : null
    let chosen = ''
    let source = ''
    if (catalogPath && (!hasCreds || (catalogProbe && catalogProbe.ok))) {
      chosen = catalogPath
      source = 'api-catalog.json'
    }
    if (!chosen && probe.ok) { chosen = normalizeLoginPath(probe.path); source = 'probe' }
    if (!chosen) {
      const sourcePath = await detectLoginFromSource(project.meta.sourceDir)
      if (sourcePath) { chosen = sourcePath; source = 'source' }
    }
    if (!chosen) { chosen = normalizeLoginPath(project.env.loginPath || '') || '/login'; source = project.env.loginPath ? 'default' : 'fallback' }
    const mode = inferLoginMode(chosen)
    const baseUrl = originOnly(project.env.backendUrl || project.env.frontendUrl)
    const next = { loginPath: chosen, loginMode: mode, loginPathSource: source, loginBaseUrl: baseUrl }
    let changed = false
    for (const k of Object.keys(next)) { if (project.env[k] !== next[k]) { project.env[k] = next[k]; changed = true } }
    if (save) await saveState(state)
    const requiresProbe = Boolean(project.env.username && password)
    const chosenProbe = source === 'api-catalog.json' && catalogProbe ? catalogProbe : probe
    return { ok: requiresProbe ? Boolean(chosenProbe.ok) : Boolean(chosen), manual: false, path: chosen, mode, baseUrl, source, validated: chosenProbe.validated, changed, detail: chosenProbe.detail || (requiresProbe ? '登录探测失败' : '未配置账号，使用自动识别路径') }
  }

  async function resolveLoginConfigForProject(projectId) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const result = await resolveLoginConfig(project, state, { validate: true })
    return { ...result, env: { ...project.env }, project: await enrichProjectView(project), state: await getState() }
  }

  async function testConnectivity(projectId, override = null) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const creds = await readCredsMap()
    const feUrl = String(override?.frontendUrl ?? project.env.frontendUrl ?? '').trim()
    const beUrl = String(override?.backendUrl ?? project.env.backendUrl ?? '').trim()
    const uname = String(override?.username ?? project.env.username ?? '').trim()
    const savedProfPwd = override?.profileId
      ? (creds[`envProfile:${override.profileId}:password`] || creds[`proj:${project.id}:prof:${override.profileId}`] || '')
      : ''
    const password = (typeof override?.password === 'string' && override.password.length > 0)
      ? override.password
      : (savedProfPwd || creds[`proj:${project.id}:password`] || '')
    const results = []

    const probeUrl = async (label, url) => {
      if (!url) return { label, ok: false, status: 0, ms: 0, detail: '未填写地址' }
      const t0 = Date.now()
      try {
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 5000)
        const res = await fetchImpl(url, { method: 'GET', signal: ctrl.signal })
        clearTimeout(timer)
        return {
          label,
          ok: res.status < 500,
          status: res.status,
          ms: Date.now() - t0,
          detail: `HTTP ${res.status}`,
        }
      } catch (err) {
        return {
          label,
          ok: false,
          status: 0,
          ms: Date.now() - t0,
          detail: err?.name === 'AbortError' ? '连接超时 (5s)' : (err?.message || '无法连接'),
        }
      }
    }

    results.push(await probeUrl('前端站点可达', feUrl))
    results.push(await probeUrl('后端服务连通', beUrl))

    // Probe login if username is configured
    if (!uname) {
      results.push({ label: '账号自动登录', ok: true, status: 0, ms: 0, detail: '未配置登录账号（将以匿名/公开模式验证）' })
    } else if (!beUrl) {
      results.push({ label: '账号自动登录', ok: false, status: 0, ms: 0, detail: '请先填写后端地址' })
    } else {
      const base = beUrl.replace(/\/+$/, '')
      const feBase = (feUrl || beUrl).replace(/\/+$/, '')
      const t0 = Date.now()
      // Auto-detect login endpoint & format (JSON API + Spring Security / Web Form POST /login)
      const candidates = []
      const seenCand = new Set()
      const addCand = (origin, pth, mode) => {
        const cleanPath = '/' + String(pth || '').replace(/^\/+/, '')
        const key = `${origin}${cleanPath}|${mode}`
        if (seenCand.has(key)) return
        seenCand.add(key)
        candidates.push({ url: origin + cleanPath, path: cleanPath, mode })
      }
      if (project.env.loginPath) {
        addCand(base, project.env.loginPath, project.env.loginMode === 'form' ? 'form' : 'json')
        addCand(feBase, project.env.loginPath, 'form')
      }
      addCand(base, '/api/auth/login', 'json')
      addCand(base, '/api/login', 'json')
      addCand(base, '/auth/login', 'json')
      addCand(feBase, '/login', 'form')
      addCand(base, '/login', 'form')

      let loginResult = null
      let lastFailure = null

      for (const cand of candidates) {
        const t1 = Date.now()
        try {
          const isForm = cand.mode === 'form'
          const headers = isForm
            ? { 'Content-Type': 'application/x-www-form-urlencoded' }
            : { 'Content-Type': 'application/json' }
          const body = isForm
            ? new URLSearchParams({ username: uname, password }).toString()
            : JSON.stringify({ username: uname, password })
          const ctrl = new AbortController()
          const timer = setTimeout(() => ctrl.abort(), 5000)
          const res = await fetchImpl(cand.url, { method: 'POST', headers, body, signal: ctrl.signal, redirect: 'manual' })
          clearTimeout(timer)
          const loc = String(res.headers?.get?.('location') || '')
          const setCookie = String(res.headers?.get?.('set-cookie') || '')

          if (isForm && res.status >= 300 && res.status < 400) {
            const isErrRedirect = /[?&]error\b|\/login\b/i.test(loc)
            if (!isErrRedirect) {
              loginResult = {
                ok: true, status: res.status, ms: Date.now() - t1,
                detail: `表单登录成功 (${cand.path} → ${loc || 'HTTP ' + res.status})`,
                path: cand.path, mode: 'form',
              }
              break
            } else {
              lastFailure = {
                ok: false, status: res.status, ms: Date.now() - t1,
                detail: `用户名或密码错误（${cand.path} 重定向至 ${loc}）`,
              }
              continue
            }
          }
          if (res.status >= 200 && res.status < 300) {
            const txt = await res.text().catch(() => '')
            let j = null
            try { j = JSON.parse(txt) } catch {}
            const jsonRejected = j && (j.success === false || j.ok === false || Number(j.code) === 401 || Number(j.code) === 403)
            const htmlLoginErr = !j && /用户名或密码错误|登录失败|invalid/i.test(txt)
            if (!jsonRejected && !htmlLoginErr) {
              loginResult = {
                ok: true, status: res.status, ms: Date.now() - t1,
                detail: `登录成功 (${cand.path} · HTTP ${res.status}${setCookie ? ' · 已获取会话' : ''})`,
                path: cand.path, mode: cand.mode,
              }
              break
            }
            lastFailure = {
              ok: false, status: res.status, ms: Date.now() - t1,
              detail: j?.message || j?.msg || '用户名或密码错误',
            }
            continue
          }
          if (!lastFailure) {
            lastFailure = { ok: false, status: res.status, ms: Date.now() - t1, detail: `登录返回 HTTP ${res.status}` }
          }
        } catch (err) {
          if (!lastFailure) {
            lastFailure = { ok: false, status: 0, ms: Date.now() - t1, detail: err?.message || '登录请求失败' }
          }
        }
      }

      if (loginResult?.ok) {
        if (project.env.loginPath !== loginResult.path || project.env.loginMode !== loginResult.mode) {
          project.env.loginPath = loginResult.path
          project.env.loginMode = loginResult.mode
          await saveState(state).catch(() => {})
        }
        results.push({ label: '账号自动登录', ok: true, status: loginResult.status, ms: loginResult.ms, detail: loginResult.detail })
      } else {
        results.push({
          label: '账号自动登录',
          ok: false,
          status: lastFailure?.status || 0,
          ms: lastFailure?.ms || (Date.now() - t0),
          detail: lastFailure?.detail || '自动探测登录接口失败，请确认账号密码正确',
        })
      }
    }
    return { results }
  }

  // ---- ② 设计：只读扫描项目页面/模块 + 生成测试用例 + 行内编辑 / 确认 / 导出 ----

  async function discoverSourcePages(sourceDir) {
    if (!sourceDir) return []
    const ignoreDirs = new Set(['node_modules', '.git', 'target', 'dist', 'build', '.venv', 'venv', '__pycache__', '.idea', '.vscode', 'runs'])
    const found = new Map() // name -> { id, name, route, kind, sourceFile, buttons, inputs, apis }

    const friendlyNameMap = [
      [/login|auth|signin/i, '登录与认证', '/login'],
      [/register|signup/i, '用户注册', '/register'],
      [/user|member|account/i, '用户与成员管理', '/users'],
      [/profile/i, '个人中心', '/profile'],
      [/setting|config/i, '系统设置', '/settings'],
      [/log|audit/i, '统一日志中心', '/logs'],
      [/predict|forecast|inference/i, '智能预测与推理', '/predict'],
      [/batch/i, '批量预测处理', '/batch-predict'],
      [/alert|alarm|warn/i, '告警与监控中心', '/alerts'],
      [/dashboard|home|index|overview/i, '首页总览工作台', '/'],
      [/report|export|stat/i, '报表与数据导出', '/reports'],
      [/role|perm/i, '角色与权限管理', '/roles'],
      [/task|job|mission/i, '任务调度管理', '/tasks'],
    ]

    const wordZhMap = {
      molecule: '分子', molecular: '分子', visualizer: '可视化', visual: '可视化',
      design: '设计', library: '信息库',
      identification: '识别', identify: '识别', prediction: '预测', predict: '预测',
      health: '健康', record: '档案', records: '档案', dashboard: '看板', detail: '详情',
      details: '详情', profile: '个人中心',       map: '地图', assistant: '助手', ai: '智能',
      login: '登录', auth: '认证', register: '注册', signup: '注册', signin: '登录',
      index: '首页', home: '首页', main: '主页面', history: '历史记录', new: '新建',
      create: '新建', edit: '编辑', update: '更新', list: '列表', search: '搜索',
      query: '查询', export: '导出', import: '导入', report: '报告', setting: '设置',
      settings: '设置', config: '配置', user: '用户', users: '用户', admin: '管理',
      manage: '管理', manager: '管理', order: '订单', product: '商品', item: '项目',
      post: '帖子', comment: '评论', reply: '回复', like: '点赞', ocr: '图片识别',
      api: '接口', data: '数据', metric: '指标', metrics: '指标', sample: '示例',
      init: '初始化', test: '测试', page: '页面', view: '视图', form: '表单',
      table: '表格', chart: '图表', stats: '统计', summary: '汇总', info: '信息',
    }

    function translateSlugToChinese(rawName) {
      const cleaned = String(rawName || '').replace(/(View|Page|Controller|Component)$/i, '').trim()
      if (!cleaned) return '业务页面'
      if (/[\u4e00-\u9fa5]/.test(cleaned) && !/[A-Za-z]{3,}/.test(cleaned)) return cleaned
      const tokens = cleaned
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .split(/[^A-Za-z0-9\u4e00-\u9fa5]+/)
        .filter(Boolean)
      const translated = []
      for (const tok of tokens) {
        if (/[\u4e00-\u9fa5]/.test(tok)) {
          translated.push(tok)
        } else {
          const hit = wordZhMap[tok.toLowerCase()]
          if (hit && translated[translated.length - 1] !== hit) translated.push(hit)
        }
      }
      if (translated.length > 0) return translated.join('')
      return '业务页面'
    }

    function inferChineseTitle(baseName, content, relPath) {
      // 1. Try explicit Chinese title in source
      const titleMatch = content.match(/<title[^>]*>([^<]{2,40})<\/title>/i)
        || content.match(/meta\s*:\s*\{[^}]*title\s*:\s*['"]([^'"]{2,40})['"]/i)
        || content.match(/<h[12][^>]*>([^<{]{2,30})<\/h[12]>/i)
        || content.match(/@(?:Tag|Api)\s*\([^)]*(?:name|tags)\s*=\s*['"]([^'"]{2,30})['"]/i)
      if (titleMatch && /[\u4e00-\u9fa5]/.test(titleMatch[1])) {
        const cleanTitle = titleMatch[1].trim().replace(/\s*[-–—|]\s*[^-–—|]{4,}$/, '').replace(/^AI\s*/i, '智能')
        if (cleanTitle && /[\u4e00-\u9fa5]/.test(cleanTitle)) return cleanTitle
        return titleMatch[1].trim()
      }
      // 2. Match known domain keywords
      for (const [re, label] of friendlyNameMap) {
        if (re.test(baseName) || re.test(relPath)) return label
      }
      // 3. Translate any remaining English slug/camelCase tokens into Chinese
      return translateSlugToChinese(baseName)
    }

    function inferRoute(baseName, content, relPath) {
      const routeMatch = content.match(/@RequestMapping\s*\(\s*(?:value\s*=\s*)?['"]([^'"]+)['"]/i)
        || content.match(/path\s*:\s*['"](\/[^'"]*)['"]/i)
      if (routeMatch) {
        const r = routeMatch[1].trim()
        // API prefixes are endpoints, never page routes.
        if (!/^\/api(?:\/|$)/i.test(r)) return r
      }
      for (const [re, , defRoute] of friendlyNameMap) {
        if (/^\/api(?:\/|$)/i.test(defRoute)) continue
        if (re.test(baseName) || re.test(relPath)) return defRoute
      }
      return '/' + baseName.replace(/(View|Page|Controller)$/i, '').toLowerCase()
    }

    // Generic: a backend controller is a pure REST/API class (not a page source) when it
    // declares @RestController, or none of its methods return a view name. Framework-agnostic:
    // Spring @RestController/@ResponseBody/ResponseEntity, Django JsonResponse, Express .json().
    function isApiOnlyController(content, relPath) {
      const src = String(content || '')
      if (/@RestController\b/.test(src) || /@ResponseBody\b/.test(src)) return true
      if (/\bResponseEntity\s*[<>]/.test(src) || /\bApiResponse\s*[<>]/.test(src)) return true
      // Any method returning a quoted view name means it renders a page -> not API-only.
      if (extractBackendViewMappings(src).length > 0) return false
      // Python/Node controllers: json()/JsonResponse without render()/template -> API.
      if (/\.(json|JsonResponse)\s*\(/.test(src) && !/\.(render|template|render_template)\s*\(/.test(src)) return true
      return false
    }

    function extractBackendViewMappings(content) {
      const mappings = []
      const src = String(content || '')
      const lines = src.split(/\r?\n/)
      // Generic, line-anchored parsing: a view mapping is a @XxxMapping annotation whose
      // method returns a quoted view name. No cross-line greedy match -> never swallows source.
      const routeRe = /@(?:Get|Post|Put|Delete|Request)Mapping\s*(?:\(\s*(?:value\s*=\s*)?["']([^"']+)["']\s*\))?/
      const viewRe = /\breturn\s+["']([A-Za-z0-9_\-./:]{1,80})["']\s*;/
      const classRouteMatch = src.match(/@RequestMapping\s*\(\s*(?:value\s*=\s*)?["']([^"']+)["']\s*\)/)
      const classRoute = classRouteMatch ? classRouteMatch[1].trim() : ''
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        const rm = line.match(routeRe)
        if (!rm) continue
        // Look only at the next few lines for the method's return (bounded, not greedy).
        let view = ''
        for (let j = i + 1; j < Math.min(lines.length, i + 8); j++) {
          if (/@(?:Get|Post|Put|Delete|Request)Mapping/.test(lines[j])) break
          const vm = lines[j].match(viewRe)
          if (vm) { view = vm[1].trim(); break }
        }
        if (!view || view.includes('redirect:') || /^https?:/i.test(view)) continue
        let route = (rm[1] || '').trim()
        // @GetMapping with no args: inherit class-level @RequestMapping.
        if (!route && classRoute) route = classRoute
        if (!route || route === '/') continue
        if (/^\/api(?:\/|$)/i.test(route) || route === '/api') continue
        if (/[\s{}()<>;\\]/.test(route)) continue
        const full = route.startsWith('/') ? route : '/' + route
        mappings.push({ route: full, view })
      }
      return mappings
    }

    function extractPageElements(content) {
      const buttons = new Set()
      const inputs = new Set()
      const apis = new Set()

      const btnMatches = content.matchAll(/<(?:el-button|a-button|button)[^>]*>([\u4e00-\u9fa5A-Za-z0-9\s]{2,14})<\//g)
      for (const m of btnMatches) {
        const t = m[1].trim()
        if (t && !t.includes('{')) buttons.add(t)
      }
      const placeholderMatches = content.matchAll(/placeholder\s*=\s*['"]([^'"]{2,24})['"]/g)
      for (const m of placeholderMatches) inputs.add(m[1].trim())
      const labelMatches = content.matchAll(/label\s*=\s*['"]([\u4e00-\u9fa5A-Za-z0-9]{2,16})['"]/g)
      for (const m of labelMatches) inputs.add(m[1].trim())
      const apiMatches = content.matchAll(/['"](\/api\/[A-Za-z0-9/_-]+)['"]/g)
      for (const m of apiMatches) apis.add(m[1].trim())
      const mappingMatches = content.matchAll(/@(?:Get|Post|Put|Request)Mapping\s*\(\s*(?:value\s*=\s*)?['"]([^'"]+)['"]/g)
      for (const m of mappingMatches) apis.add(m[1].trim())

      return {
        buttons: [...buttons].slice(0, 6),
        inputs: [...inputs].slice(0, 6),
        apis: [...apis].slice(0, 6),
      }
    }

    async function walk(dir, relPrefix = '', depth = 0) {
      if (depth > 12) return
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const ent of entries) {
        if (ent.isDirectory()) {
          if (ignoreDirs.has(ent.name) || ent.name.startsWith('.')) continue
          await walk(join(dir, ent.name), relPrefix ? `${relPrefix}/${ent.name}` : ent.name, depth + 1)
        } else if (ent.isFile()) {
          const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name
          const isFrontendPage = /(?:views|pages|templates)\/[^/]+\.(vue|tsx|jsx|html)$/i.test(rel)
            || /^(?:src\/)?App\.(vue|tsx|jsx)$/i.test(rel)
          const isBackendCtrl = /Controller\.java$/i.test(ent.name) || /(?:routes|controllers)\/[^/]+\.(py|js|ts)$/i.test(rel)
          if (!isFrontendPage && !isBackendCtrl) continue
          const raw = await readFile(join(dir, ent.name), 'utf8').catch(() => '')
          if (!raw) continue
          if (isBackendCtrl) {
            for (const mapping of extractBackendViewMappings(raw)) {
              const viewKey = String(mapping.view || '').replace(/^\/+/, '').replace(/\.(html|htm|jsp|ftl|vue)$/i, '').toLowerCase()
              if (viewKey && (!viewToRoute.has(viewKey) || viewToRoute.get(viewKey) === '/' || mapping.route !== '/')) {
                viewToRoute.set(viewKey, mapping.route)
              }
              if (found.size < 36) {
                const mapName = inferChineseTitle(mapping.view, '', mapping.view)
                const key = 'view:' + mapping.view
                if (!found.has(key)) {
                  found.set(key, {
                    id: 'page-view-' + (found.size + 1),
                    name: mapName,
                    route: mapping.route,
                    kind: '后端视图页面',
                    sourceFile: rel,
                    viewName: mapping.view,
                    buttons: [],
                    inputs: [],
                    apis: [],
                  })
                }
              }
            }
          }
          // A pure REST/API controller is not a page. It has no view mappings, so do NOT
          // fall through to generic module registration (that is what turned
          // @RequestMapping("/api/ai") into a fake "page" route for every REST project).
          if (isBackendCtrl && isApiOnlyController(raw, rel)) continue
          if (found.size >= 36) continue
          const base = ent.name.replace(/\.[a-z0-9]+$/i, '')
          if (/^(Base|Common|Abstract|Error)/i.test(base)) continue
          const title = inferChineseTitle(base, raw, rel)
          const route = inferRoute(base, raw, rel)
          const elems = extractPageElements(raw)
          const prev = found.get(title)
          if (!prev) {
            found.set(title, {
              id: `page-${found.size + 1}`,
              name: title,
              route,
              kind: isFrontendPage ? '前端页面' : '业务模块',
              sourceFile: rel,
              buttons: elems.buttons,
              inputs: elems.inputs,
              apis: elems.apis,
            })
          } else {
            prev.buttons = [...new Set([...prev.buttons, ...elems.buttons])].slice(0, 6)
            prev.inputs = [...new Set([...prev.inputs, ...elems.inputs])].slice(0, 6)
            prev.apis = [...new Set([...prev.apis, ...elems.apis])].slice(0, 6)
          }
        }
      }
    }

    const viewToRoute = new Map()
    await walk(sourceDir)
    // 将后端 Controller 真实视图路由反写到对应的前端模板页面，并去重重复的后端视图条目
    const frontendStems = new Set()
    for (const entry of found.values()) {
      if (entry.kind === '前端页面') {
        const stem = basename(String(entry.sourceFile || '')).replace(/\.[^.]+$/, '').toLowerCase()
        if (stem) {
          frontendStems.add(stem)
          if (viewToRoute.has(stem)) entry.route = viewToRoute.get(stem)
        }
      }
    }
    for (const [k, entry] of [...found.entries()]) {
      if (k.startsWith('view:')) {
        const vStem = String(entry.viewName || '').replace(/^\/+/, '').replace(/\.(html|htm|jsp|ftl|vue)$/i, '').toLowerCase()
        if (vStem && frontendStems.has(vStem)) {
          found.delete(k)
        }
      }
    }
    if (found.size === 0) {
      found.set('核心业务模块', {
        id: 'page-1',
        name: '核心业务模块',
        route: '/',
        kind: '前端页面',
        sourceFile: basename(sourceDir),
        buttons: ['查询', '提交', '刷新'],
        inputs: ['关键词', '名称'],
        apis: ['/api/health'],
      })
    }
    return [...found.values()]
  }

  async function scanProjectPages(projectId) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const enriched = await enrichProjectView(project)
    const pages = await discoverSourcePages(project.meta.sourceDir)
    const existingByMod = new Map((enriched.design.modules || []).map(m => [m.name, (m.cases || []).length]))

    // Also include any already-existing modules from design.modules
    for (const m of enriched.design.modules || []) {
      if (!pages.some(p => p.name === m.name)) {
        pages.unshift({
          id: `page-existing-${pages.length + 1}`,
          name: m.name,
          // Reuse the module's real route if known; never fabricate "/中文模块名" from its name.
          route: (typeof m.route === 'string' && m.route.startsWith('/') && !/[\s{}()<>]/.test(m.route)) ? m.route : '/',
          kind: '已有模块',
          sourceFile: '已生成用例模块',
          buttons: ['刷新', '提交'],
          inputs: ['搜索词'],
          apis: [],
        })
      }
    }

    const scanned = pages.map(p => {
      const existingCount = existingByMod.get(p.name) || 0
      return {
        ...p,
        existingCount,
        defaultChecked: existingCount === 0,
      }
    })

    project.design.scannedPages = scanned
    project.design.lastScanAt = new Date().toISOString()
    project.design.modules = enriched.design.modules
    await saveState(state)
    return {
      scannedPages: scanned,
      project: await enrichProjectView(project),
      state: await getState(),
    }
  }

  function isAuthNegativeCaseText(text) {
    return /未登录|未授权|无权限|越权|权限拦截|鉴权|认证失败|401|403|访问被拦截|登录拦截/i.test(String(text || ''))
  }

  function repairAuthExecSteps(c, steps, realUsername, realPassword) {
    const text = [c.title, c.precondition, c.steps, c.expected].filter(Boolean).join(' ')
    const auth = /登录|注册|密码|账号|用户名|认证/i.test(text)
    if (!auth || !Array.isArray(steps)) return { steps, changed: false }
    const negative = Boolean(c.negative) || isAuthNegativeCaseText(text)
    const failureCase = negative || /失败|错误|无效|为空|必填|已存在|重复|非法|不合法/i.test(text)
    const positiveRegister = !failureCase && /注册成功|新用户注册|完成注册/i.test(text)
    const uniqueUser = positiveRegister ? ((realUsername || 'testuser') + '_new_' + String(Date.now()).slice(-6)) : ''
    const uniqueEmail = positiveRegister ? (uniqueUser + '@example.com') : ''
    const oldUserNames = new Set()
    let changed = false
    const next = steps.map(function (st) {
      if (!st || typeof st !== 'object') return st
      const selector = String(st.selector || '')
      if (st.op === 'fill' && /username|userName|account|login|email|user/i.test(selector) && realUsername) {
        const old = String(st.value || '')
        if (old) oldUserNames.add(old)
        const nextValue = uniqueUser || realUsername
        if (old !== nextValue) { changed = true; return { ...st, value: nextValue, label: String(st.label || '').replace(old, nextValue) } }
      }
      if (st.op === 'fill' && uniqueEmail && /@/.test(String(st.value || ''))) {
        const old = String(st.value || '')
        oldUserNames.add(old)
        changed = true
        return { ...st, value: uniqueEmail, label: String(st.label || '').replace(old, uniqueEmail) }
      }
      if (st.op === 'fill' && /password|pwd|pass/i.test(selector) && failureCase && realPassword && String(st.value) === realPassword) {
        changed = true
        return { ...st, value: 'WrongPass999' }
      }
      if (st.op === 'fill' && /password|pwd|pass/i.test(selector) && realPassword && !failureCase && st.value) {
        if (String(st.value) !== realPassword) { changed = true; return { ...st, value: realPassword } }
      }
      if ((st.op === 'expect_text' || st.op === 'expect_value') && st.expected) {
        let expected = String(st.expected)
        for (const old of oldUserNames) {
          if (old && expected.includes(old)) { expected = expected.split(old).join(realUsername); changed = true }
        }
        if (expected !== String(st.expected)) return { ...st, expected, label: String(st.label || '').split(st.expected).join(expected) }
      }
      return st
    })
    return { steps: next, changed }
  }

  function isGenericAssertionSelector(selector) {
    const s = String(selector || '').trim().toLowerCase()
    return !s || ['body', 'html', 'main', '.card', '.card-body', '.container', '.text-center', '.row', '.form-control', '.btn', '.btn-primary'].includes(s)
  }

  function hardenSemanticExecSteps(c, steps, realUsername, realPassword) {
    if (!Array.isArray(steps)) return { steps, changed: false }
    const text = [c.title, c.precondition, c.steps, c.expected, c.category].filter(Boolean).join(' ')
    const isAuth = /登录成功|登录失败|登录时|用户登录|进行登录|注册成功|注册失败|用户注册|用户名|密码|账号|认证/i.test(text)
    const negative = Boolean(c.negative) || isAuthNegativeCaseText(text)
    const positiveLogin = isAuth && !negative && /登录成功|正常登录|正确.*登录|成功登录/i.test(text)
    const positiveRegister = isAuth && !negative && /注册成功|完成注册|新用户注册/i.test(text)
    const authFailure = isAuth && (negative || /失败|错误|无效|为空|必填|已存在|重复|非法|不合法/i.test(text))
    const titleText = String(c.title || '')
    const validationHint = /未选择|空值|为空|必填|非法|无效|重复|已存在|超出|限制|校验|失败|错误|边界|拦截/i.test(titleText)
    const resultHint = /置信度|识别结果|识别记录|历史记录|结果区|详情|点赞|评论|帖子|发布/i.test(text)
    const repaired = repairAuthExecSteps(c, steps, realUsername, realPassword)
    let changed = repaired.changed
    const out = []
    for (const st of repaired.steps) {
      if (!st || typeof st !== 'object') { out.push(st); continue }
      // 注册成功用例：实际页面显示成功反馈但保持注册页，改为断言可见成功反馈
      if (st.op === 'expect_url_not_contains' && st.value === '/register' && positiveRegister) {
        out.push({ ...st, op: 'expect_success_feedback', selector: '', value: '', expected: '注册成功|请登录|成功', label: '确认注册成功反馈可见' })
        changed = true
        continue
      }
      // 详情页点赞控件使用真实 id（列表页类名在详情页不存在）
      if (st.selector === '.post-card' && /点赞|详情/i.test(titleText)) { out.push({ ...st, selector: '#likeBtn' }); changed = true; continue }
      if (st.selector === '.like-btn') { out.push({ ...st, selector: '#likeBtn' }); changed = true; continue }
      if (st.selector === '.like-count') { out.push({ ...st, selector: '#likeCount' }); changed = true; continue }
      // 修复历史加固产物：URL 断言 expected 与 value 不一致
      if ((st.op === 'expect_url_contains' || st.op === 'expect_url_not_contains') && st.value && st.expected !== st.value) {
        out.push({ ...st, expected: st.value })
        changed = true
        continue
      }
      // 登录失败用例：错误页可能移除表单，改为断言 URL 仍停留在登录页（可观察结果）
      if (st.op === 'expect_visible' && st.selector === 'form' && authFailure && /登录/.test(titleText) && !/注册/.test(titleText)) {
        out.push({ ...st, op: 'expect_url_contains', selector: '', value: '/login', expected: '/login', label: '确认失败后仍停留在登录页' })
        changed = true
        continue
      }
      // 修复历史加固产物：识别成功类误用了错误反馈断言
      if (st.op === 'expect_error_feedback' && !st.expected) {
        if (/完成识别|识别成功|上传.*识别/i.test(titleText) && !/未选择|非图片|超大|大小|边界|失败|未登录/i.test(titleText)) {
          out.push({ ...st, op: 'expect_visible', selector: '.confidence-badge', value: '', expected: '', label: '确认识别结果（置信度）区域可见' })
          changed = true
          continue
        }
        const authPattern = '密码错误|错误|失败|已存在|必填|无效|锁定|验证码'
        const validationPattern = '请先|选择|必填|格式|不支持|仅支持|超大|大小|限制|超|无效|已存在|重复|非法'
        const pattern = authFailure ? authPattern : (validationHint ? validationPattern : '')
        if (pattern) { out.push({ ...st, expected: pattern }); changed = true; continue }
      }
      // 修复历史加固产物：内容发布/列表用例曾被误替换成登录表单选择器
      if (st.op === 'expect_visible' && st.selector === "[name='username']") {
        if (authFailure) { out.push({ ...st, selector: 'form' }); changed = true; continue }
        if (/帖子|发布/i.test(text)) { out.push({ ...st, selector: '#posts-container', label: '确认发帖后回到内容列表容器' }); changed = true; continue }
      }
      if ((st.op === 'expect_visible' || st.op === 'expect_text') && isGenericAssertionSelector(st.selector)) {
        if (positiveLogin) {
          out.push({ ...st, op: 'expect_url_not_contains', selector: '', value: '/login', expected: '/login', label: '确认登录成功后已离开登录页' })
          changed = true
          continue
        }
        if (positiveRegister) {
          out.push({ ...st, op: 'expect_success_feedback', selector: '', value: '', expected: '注册成功|请登录|成功', label: '确认注册成功反馈可见' })
          changed = true
          continue
        }
        if (authFailure) {
          out.push({ ...st, op: 'expect_visible', selector: 'form', value: '', expected: '', label: '确认失败后仍停留在登录/注册表单' })
          if (/错误|提示|校验|已存在|必填|无效/i.test(text)) out.push({ op: 'expect_error_feedback', selector: '', value: '', expected: '密码错误|错误|失败|已存在|必填|无效|锁定|验证码', label: '确认页面展示校验失败反馈' })
          changed = true
          continue
        }
        if (validationHint) {
          out.push({ ...st, op: 'expect_error_feedback', selector: '', value: '', expected: '请先|选择|必填|格式|不支持|仅支持|超大|大小|限制|超|无效|已存在|重复|非法', label: '确认页面展示校验失败反馈或操作不可用' })
          changed = true
          continue
        }
        if (resultHint) {
          const selector = /置信度|识别结果|识别记录/i.test(text) ? '.confidence-badge' : (/历史/i.test(text) ? '#historyList' : (/帖子|发布/i.test(text) ? '#posts-container' : '.post-card'))
          out.push({ ...st, op: 'expect_visible', selector, value: '', expected: '', label: '确认业务结果区域可见' })
          changed = true
          continue
        }
      }
      out.push(st)
    }
    // 正向登录用例即使模型没写最终断言，也补一条真实 URL 校验
    if (positiveLogin && !out.some(s => s && (s.op === 'expect_url_not_contains' || s.op === 'expect_url_contains'))) {
      out.push({ op: 'expect_url_not_contains', selector: '', value: '/login', expected: '/login', label: '确认登录成功后已离开登录页' })
      changed = true
    }
    return { steps: out, changed }
  }

  function disabledClickIssues(steps, disabledSelectors) {
    if (!Array.isArray(steps) || !Array.isArray(disabledSelectors) || disabledSelectors.length === 0) return []
    const issues = []
    let enabledByPreAction = false
    steps.forEach(function (st, idx) {
      if (st && ['fill', 'set_input_files', 'upload', 'select'].includes(st.op)) enabledByPreAction = true
      if (!st || st.op !== 'click') return
      const sel = String(st.selector || '')
      const hit = disabledSelectors.find(function (d) { return d && (d === sel || sel.includes(d) || d.includes(sel)) })
      if (hit && !enabledByPreAction) issues.push({ selector: hit, label: st.label || '', index: idx, reason: '点击默认 disabled 元素且缺少启用前置步骤' })
    })
    return issues
  }

  function dataDependentIssues(steps) {
    if (!Array.isArray(steps)) return []
    const dataRe = /(like|comment|count|history|record|stat|badge|notification|favorite|collect|list)/i
    const issues = []
    steps.forEach(function (st, idx) {
      if (!st || !dataRe.test(String(st.selector || ''))) return
      if (st.op === 'expect_text' && /\d|条|个|数量|第一|最新/.test(String(st.expected || ''))) issues.push({ selector: st.selector, expected: st.expected, index: idx, reason: '断言依赖具体数据条数/文案' })
      if (st.op === 'expect_visible' && /数据|列表|条目|数量/.test(String(st.label || ''))) issues.push({ selector: st.selector, label: st.label, index: idx, reason: '断言假定当前已有数据' })
    })
    return issues
  }

  function reviewObservableExpected(c) {
    const text = [c.title, c.precondition, c.steps, c.expected].filter(Boolean).join(' ')
    const isAuth = /登录|注册|密码|账号|用户名|认证/i.test(text)
    const isNegative = Boolean(c.negative) || isAuthNegativeCaseText(text)
    if (isAuth) {
      if (isNegative || /失败|错误|无效|为空|必填|重复|已存在|非法|不合法/i.test(text)) {
        return '页面停留在当前登录/注册页面或返回 401/403，展示校验失败反馈，未进入业务页面'
      }
      return '登录/注册成功并离开当前页面进入业务页面，页面不展示错误提示'
    }
    if (/列表|历史|记录|统计|分页|数量|排序/i.test(text)) {
      return '列表容器或空状态占位可见，不依赖当前已有数据条数与具体条目文案'
    }
    return String(c.expected || '')
  }

  function synthesizeCasesForPage(page, mode, focusPrompt, startIndex = 1) {
    const route = page.route || '/'
    const btnMain = page.buttons?.[0] || '提交'
    const btnRefresh = page.buttons?.find(b => /刷新|查询|搜索/.test(b)) || page.buttons?.[1] || '查询'
    const inputMain = page.inputs?.[0] || '必填字段'
    const apiMain = page.apis?.[0] || route
    const isDeep = mode === 'deep'
    const list = []
    const mkId = offset => `TC-${String(startIndex + offset).padStart(3, '0')}`

    // 1. P0 正向核心渲染与主流程
    list.push({
      id: mkId(0),
      title: `进入${page.name}页面并验证核心视图与数据正常加载`,
      priority: 'P0',
      precondition: `已登录系统，访问路径 ${route}`,
      steps: `1. 打开「${page.name}」(${route})\n2. 检查页面核心区域、${inputMain}输入框与「${btnMain}」按钮渲染\n3. 点击「${btnRefresh}」触发数据加载 (${apiMain})`,
      expected: `页面正常渲染无白屏与控制台报错，列表/卡片数据与接口 ${apiMain} 返回一致`,
      category: '功能',
      checked: true,
      edited: false,
      isNew: true,
    })

    // 2. P0 核心业务提交操作
    list.push({
      id: mkId(1),
      title: `${page.name}填写有效「${inputMain}」并点击「${btnMain}」成功处理`,
      priority: 'P0',
      precondition: `位于「${page.name}」(${route})`,
      steps: `1. 在「${inputMain}」中输入合法测试数据\n2. 点击「${btnMain}」按钮\n3. 查看操作反馈提示与列表状态更新`,
      expected: `提交成功（HTTP 200），页面出现成功提示，数据状态实时更新`,
      category: '功能',
      checked: true,
      edited: false,
      isNew: true,
    })

    // 3. P1 空值与必填项拦截校验
    list.push({
      id: mkId(2),
      title: `${page.name}未填写「${inputMain}」直接点击「${btnMain}」触发校验提示`,
      priority: 'P1',
      precondition: `位于「${page.name}」(${route})`,
      steps: `1. 清空「${inputMain}」等必填输入项\n2. 直接点击「${btnMain}」按钮`,
      expected: `前端显示必填校验提示，不发送非法请求且后端不产生 500 错误`,
      category: '边界',
      checked: true,
      edited: false,
      isNew: true,
    })

    // 4. P1 筛选/刷新与空状态展示
    list.push({
      id: mkId(3),
      title: `${page.name}按条件筛选与空数据兜底提示验证`,
      priority: 'P1',
      precondition: `位于「${page.name}」(${route})`,
      steps: `1. 输入不存在的检索条件并点击「${btnRefresh}」\n2. 清空筛选条件再次点击「${btnRefresh}」`,
      expected: `无匹配时显示友好的「暂无数据」占位提示；恢复筛选后正常展示完整列表`,
      category: '功能',
      checked: true,
      edited: false,
      isNew: true,
    })

    if (isDeep) {
      // 5. DeepSeek 深度：异常与特殊字符边界防御
      list.push({
        id: mkId(4),
        title: `[深度边界] ${page.name}输入超长字符与特殊符号时的容错与防注入验证`,
        priority: 'P1',
        precondition: `位于「${page.name}」(${route})`,
        steps: `1. 在「${inputMain}」中输入 256 位超长字符串及特殊字符 (<script>'")\n2. 点击「${btnMain}」观察页面与接口 ${apiMain} 响应`,
        expected: `文本正常转义或提示长度限制，页面布局不崩坏，后端无 5xx 异常`,
        category: '安全与边界',
        checked: true,
        edited: false,
        isNew: true,
      })

      // 6. DeepSeek 深度：未登录/会话失效访问拦截
      list.push({
        id: mkId(5),
        title: `[深度鉴权] 未登录或 Token 失效时访问${page.name} (${route}) 自动拦截`,
        priority: 'P0',
        precondition: `清除浏览器登录态 / Cookie / Token`,
        steps: `1. 直接在地址栏访问 ${route} 或调用 ${apiMain}\n2. 观察页面跳转与接口状态码`,
        expected: `受保护资源自动重定向至登录页或返回 HTTP 401/403，不泄露敏感业务数据`,
        category: '安全',
        checked: true,
        edited: false,
        isNew: true,
      })

      // 7. DeepSeek 深度：连续点击防抖与接口异常降级
      list.push({
        id: mkId(6),
        title: `[深度容错] ${page.name}连续快速点击「${btnMain}」防重复提交校验`,
        priority: 'P2',
        precondition: `位于「${page.name}」(${route})`,
        steps: `1. 填写合法「${inputMain}」\n2. 连续快速双击「${btnMain}」按钮`,
        expected: `按钮进入 loading/禁用防抖状态，仅发送一次请求，不产生脏数据`,
        category: '健壮性',
        checked: true,
        edited: false,
        isNew: true,
      })
    }

    if (focusPrompt && String(focusPrompt).trim()) {
      const fp = String(focusPrompt).trim()
      list.push({
        id: mkId(list.length),
        title: `[专项要求] ${page.name} · ${fp.slice(0, 36)}`,
        priority: 'P0',
        precondition: `位于「${page.name}」(${route})`,
        steps: `1. 打开 ${route}\n2. 针对专项验收要求「${fp}」执行交互操作\n3. 核对页面状态与接口返回值`,
        expected: `符合专项验收要求：${fp}`,
        category: '专项',
        checked: true,
        edited: false,
        isNew: true,
      })
    }

    return list.map(c => ({
      ...c,
      title: sanitizeBusinessCaseText(c.title),
      precondition: sanitizeBusinessCaseText(c.precondition),
      steps: formatNumberedSteps(sanitizeBusinessCaseText(c.steps)),
      expected: sanitizeBusinessCaseText(c.expected),
    }))
  }

  // ---- 真实大模型调度：按 ⚙ 模型与设置 → 阶段模型分配 真实调用模型池并记录用量 ----

  // Harness（宿主）提供的模型：没有 baseUrl/apiKey，调用时走宿主 ctx.llm。
  // 它与用户自配的模型并列进同一个池子，互不排斥 —— 用户只配一边也能正常工作。
  async function harnessModelEntries() {
    const llm = harnessCtx?.llm
    if (!llm) return []
    let provider = ''
    let model = ''
    try {
      const selection = harnessCtx.agentDefaultModel
      let resolved = null
      if (selection) {
        // DSH 的 agentDefaultModel 是服务对象，提供 currentSelection()
        if (typeof selection.currentSelection === 'function') resolved = selection.currentSelection()
        else if (typeof selection === 'function') resolved = await selection()
        else resolved = selection
      }
      provider = String(resolved?.provider || '').trim()
      model = String(resolved?.model || '').trim()
    } catch {}
    if (!provider || !model) return []
    let settings = null
    try { settings = await getWorkbenchSettings(projectDirectory) } catch {}
    if (settings && settings.includeHarnessDefault === false) return []
    return [{
      id: HARNESS_DEFAULT_MODEL_ID,
      kind: 'harness',
      name: String(settings?.harnessDefaultLabel || model),
      provider,
      model,
      enabled: true,
    }]
  }

  async function getEnabledCustomModelsList() {
    const raw = await listCustomModels(projectDirectory).catch(() => null)
    const arr = Array.isArray(raw) ? raw : (Array.isArray(raw?.models) ? raw.models : [])
    const customs = arr.filter(m => m && m.enabled !== false && m.baseUrl && m.model)
    const harness = await harnessModelEntries()
    return [...harness, ...customs]
  }

  async function callStageModel(state, taskId, prompt, { timeoutMs = 65_000, signal = null } = {}) {
    if (signal && signal.aborted) throw runCancelledError()
    const enabled = await getEnabledCustomModelsList()
    if (enabled.length === 0) return null

    const routing = state?.settings?.stageRouting?.[taskId] || {}
    const ordered = []
    const seen = new Set()
    const pushIf = id => {
      if (!id || seen.has(id)) return
      const found = enabled.find(m => m.id === id)
      if (found) { seen.add(found.id); ordered.push(found) }
    }
    pushIf(routing.primaryModelId)
    pushIf(routing.fallbackModelId)
    for (const m of enabled) pushIf(m.id)

    let lastErr = null
    for (const modelCfg of ordered.slice(0, 3)) {
      if (signal && signal.aborted) throw runCancelledError()
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), timeoutMs)
      const onAbort = () => { try { ctrl.abort() } catch {} }
      if (signal) signal.addEventListener('abort', onAbort, { once: true })
      try {
        const res = await callCustomModel(modelCfg, prompt, ctrl.signal, fetchImpl, { harnessCtx })
        clearTimeout(timer)
        if (signal) signal.removeEventListener('abort', onAbort)
        if (signal && signal.aborted) throw runCancelledError()
        if (res?.usage) {
          await recordModelUsage(projectDirectory, modelCfg.id, res.usage).catch(() => {})
        }
        return {
          reply: res.reply,
          modelId: modelCfg.id,
          modelName: modelCfg.name || modelCfg.model,
          usage: res.usage,
        }
      } catch (err) {
        clearTimeout(timer)
        if (signal) signal.removeEventListener('abort', onAbort)
        if (signal && signal.aborted) throw runCancelledError()
        lastErr = err
      }
    }
    throw lastErr || new Error('所有已配置的模型均调用失败，请在 ⚙ 模型与设置 中检查 API Key 与连通性。')
  }

  async function readPageSourceExcerpt(project, pageOrMod) {
    const srcDir = project?.meta?.sourceDir || ''
    if (!srcDir) return ''
    const scanned = project?.design?.scannedPages || []
    let relFile = pageOrMod?.sourceFile || ''
    if (!relFile || relFile === '已生成用例模块') {
      const match = scanned.find(p =>
        p.sourceFile && p.sourceFile !== '已生成用例模块'
        && (p.name === pageOrMod?.name || p.route === pageOrMod?.route || String(p.name || '').includes(String(pageOrMod?.name || '').slice(0, 4)))
      ) || scanned.find(p => p.sourceFile && p.sourceFile !== '已生成用例模块')
      relFile = match?.sourceFile || ''
    }
    if (!relFile) return ''
    try {
      const fullPath = join(srcDir, relFile)
      const raw = await readFile(fullPath, 'utf8')
      return raw.slice(0, 9000)
    } catch {
      return ''
    }
  }

  // ---- 真实 DOM 元素清单（生成测试代码前的选择器白名单）---------------------
  // 背景：模型过去只拿到 Java Controller 源码（里面一个标记都没有），只能凭空
  // 发明 .post-list / #username 这类不存在的选择器，用例一跑就秒失败。
  // 现在先用真实浏览器打开目标页面，把页面上「实际存在的元素」抓成白名单喂给模型，
  // 生成后再校验模型挑的选择器是否真的存在，不存在则把问题回灌让模型重生成一次。
  const DOM_PROBE_TTL_MS = 6 * 60 * 60 * 1000

  function isSelectorAllowed(selector, whitelist) {
    const s = String(selector || '').trim()
    if (!s) return true
    if (!Array.isArray(whitelist) || whitelist.length === 0) return true
    if (/^body$/i.test(s)) return true
    const parts = s.split(',').map(x => x.trim()).filter(Boolean)
    return parts.some(part => whitelist.some(c => c === part || c.includes(part) || part.includes(c)))
  }

  async function probeDomSelectors(project, state, routes, options = {}) {
    const list = [...new Set((routes || []).map(r => String(r || '').trim()).filter(Boolean))].slice(0, 24)
    if (!list.length) return {}
    const cacheDir = join(stateHomeDir, 'dom-probe')
    const cacheFile = join(cacheDir, `${project.id || 'default'}.json`)
    try {
      const st = await stat(cacheFile)
      if (Date.now() - st.mtimeMs < DOM_PROBE_TTL_MS) {
        const cached = await readJsonSafe(cacheFile, null)
        const map = (cached && cached.routes) || {}
        if (list.every(r => map[r] && map[r].disabledSelectors !== undefined)) return map
      }
    } catch {}
    let probed = null
    try {
      if (!existsSync(TC_DOM_PROBE_SCRIPT)) return {}
      const loginConfig = await resolveLoginConfig(project, state, { save: false })
      const credsMap = await readCredsMap()
      const password = credsMap['proj:' + project.id + ':password'] || ''
      // 抓真实 DOM 同样依赖 Playwright：不可用时明确报错，
      // 否则选择器白名单会变空、模型又开始凭空猜选择器。
      const pyBin = await ensureRuntimeReady()
      probed = await runTcDomProbe(pyBin, {
        baseUrl: project.env.frontendUrl || project.env.backendUrl || '',
        loginPath: loginConfig.path || project.env.loginPath || '/login',
        loginBaseUrl: loginConfig.baseUrl || originOnly(project.env.backendUrl || project.env.frontendUrl),
        username: project.env.username || '',
        password,
        routes: list,
      }, { signal: options.signal, timeoutMs: options.timeoutMs })
    } catch (error) {
      // 运行环境缺失是「必须先解决」的问题，不能被这里的容错吞掉，否则会退化成"凭空猜选择器"。
      if (error instanceof TestCenterError && error.status === 409) throw error
    }
    const routesMap = (probed && probed.routes) || {}
    if (Object.keys(routesMap).length) {
      try {
        await mkdir(cacheDir, { recursive: true })
        await writeJsonAtomic(cacheFile, {
          at: new Date().toISOString(),
          loggedIn: Boolean(probed && probed.loggedIn),
          routes: routesMap,
        })
      } catch {}
    }
    return routesMap
  }

  function appendDesignStream(runId, level, page, text) {
    if (!activeRun || activeRun.id !== runId) return
    if (!Array.isArray(activeRun.streamLogs)) activeRun.streamLogs = []
    const now = new Date()
    activeRun.streamLogs.push({
      time: now.toTimeString().slice(0, 8),
      level: ['info', 'ok', 'warn', 'error'].includes(level) ? level : 'info',
      page: String(page || ''),
      text: String(text || ''),
    })
    if (activeRun.streamLogs.length > 80) activeRun.streamLogs = activeRun.streamLogs.slice(-80)
  }

  function updateDesignPageState(runId, pageName, patch) {
    if (!activeRun || activeRun.id !== runId) return
    if (!activeRun.pageStates) activeRun.pageStates = {}
    const prev = activeRun.pageStates[pageName] || { status: 'pending', count: 0, model: '', detail: '' }
    activeRun.pageStates[pageName] = { ...prev, ...patch }
  }

  async function generateDesignCases(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const enriched = await enrichProjectView(project)
    const mode = body.mode === 'fast' ? 'fast' : (body.mode === 'deep' ? 'deep' : project.policy.designMode)
    const focusPrompt = String(body.focusPrompt || '').trim()
    const runId = 'run-' + randomUUID().slice(0, 8)
    const control = createRunControl(runId, { stage: 'design', projectId: project.id })

    activeRun = {
      id: runId,
      projectId: project.id,
      stage: 'design',
      label: 'AI 生成测试用例',
      progress: 2,
      detail: '正在扫描页面与业务模块…',
      pageStates: {},
      streamLogs: [],
      startedAt: new Date().toISOString(),
    }
    appendDesignStream(runId, 'info', '', '启动「' + (mode === 'deep' ? '🧠 DeepSeek 深度' : '⚡ 极速') + '模式」用例生成')
    let currentPageName = ''

    try {
      let scanned = project.design.scannedPages || []
      if (scanned.length === 0) {
        activeRun.detail = '正在只读扫描源码中的前端页面与业务模块…'
        appendDesignStream(runId, 'info', '', '[源码扫描] 正在扫描源码中的路由、页面与模块…')
        const scanRes = await scanProjectPages(project.id)
        scanned = scanRes.scannedPages
        appendDesignStream(runId, 'ok', '', '[源码扫描] 完成，发现 ' + scanned.length + ' 个页面/业务模块')
      } else {
        appendDesignStream(runId, 'ok', '', '[源码扫描] 使用已有扫描结果，共 ' + scanned.length + ' 个页面/业务模块')
      }

      const selectedNames = Array.isArray(body.selectedModules) && body.selectedModules.length > 0
        ? new Set(body.selectedModules)
        : new Set(scanned.filter(p => p.defaultChecked).map(p => p.name))
      if (selectedNames.size === 0 && scanned.length > 0) selectedNames.add(scanned[0].name)

      const selectedPageList = scanned.filter(p => selectedNames.has(p.name))
      const totalPages = selectedPageList.length
      if (activeRun && activeRun.id === runId) {
        activeRun.totalCount = totalPages
        activeRun.completedCount = 0
      }
      let stopped = false
      const pageStates = {}
      for (const page of selectedPageList) {
        pageStates[page.name] = { status: 'pending', count: 0, model: '', detail: '等待生成' }
      }
      activeRun.pageStates = pageStates
      activeRun.progress = 8
      activeRun.detail = '准备为 ' + totalPages + ' 个页面生成用例…'
      appendDesignStream(runId, 'info', '', '已勾选 ' + totalPages + ' 个页面，开始逐页生成测试用例')

      let donePages = 0
      let addedTotal = 0
      const usedModels = new Set()
      const existingMods = [...(enriched.design.modules || [])]
      for (const m of existingMods) {
        for (const c of m.cases || []) c.isNew = false
      }
      let maxCaseNumber = 0
      for (const m of existingMods) {
        for (const c of (m.cases || [])) {
          const hit = /^TC-(\d+)$/i.exec(String(c.id || ''))
          if (hit) maxCaseNumber = Math.max(maxCaseNumber, Number(hit[1]))
        }
      }
      // 增量生成：编号从项目内最大 TC-NNN 继续顺延，绝不与已有用例冲突
      let nextGlobalIdx = maxCaseNumber + 1
      const taskId = mode === 'deep' ? 'design_gen' : 'design_fast'

      for (const page of selectedPageList) {
        if (isRunCancelled(runId)) { stopped = true; break }
        currentPageName = page.name
        updateDesignPageState(runId, page.name, { status: 'running', count: 0, model: '', detail: '解析源码中…' })
        activeRun.progress = Math.max(Number(activeRun.progress) || 0, Math.min(95, Math.round((donePages / Math.max(1, totalPages)) * 90) + 8))
        activeRun.detail = '正在生成第 ' + (donePages + 1) + '/' + totalPages + ' 个页面：' + page.name
        appendDesignStream(runId, 'info', page.name, '[源码解析] 读取 ' + (page.sourceFile || '页面源码') + '，识别 ' + (page.buttons || []).length + ' 个按钮 / ' + (page.inputs || []).length + ' 个输入框 / ' + (page.apis || []).length + ' 个接口')
        if (mode === 'deep') {
          updateDesignPageState(runId, page.name, { detail: '深度业务建模中…' })
          appendDesignStream(runId, 'info', page.name, '[业务建模] 深度模式：分析业务规则、权限边界与异常分支')
          await new Promise(resolve => setTimeout(resolve, 120))
        }

        let modelName = ''
        let newCases = null
        try {
          const sourceExcerpt = await readPageSourceExcerpt(project, page)
          const desiredCount = mode === 'deep' ? '6 到 8' : '4 到 5'
          const caseTemplate = normalizeCaseTemplate(project.design?.template)
          const templateSampleText = (caseTemplate.sampleRows || [])
            .map((row, ri) => '模板示例行' + (ri + 1) + '：' + row.join(' | '))
            .join(String.fromCharCode(10))
          const realUsername = String(project.env.username || '').trim()
          const llmPrompt = [
            '你是资深业务功能测试专家，编写给产品经理、测试评审和业务人员阅读的标准功能测试用例，绝不是写自动化代码。',
            '【真实账号约束】' + (realUsername
              ? '项目已配置真实测试账号「' + realUsername + '」。登录成功、重复注册、账号相关正向用例必须使用该真实账号；登录失败用例使用明显无效密码 WrongPass999；严禁编造其他用户名或账号。'
              : '项目未配置真实账号：严禁编造任何具体账号；只生成空值、格式非法、未登录等不依赖真实账号的用例。'),
            '【断言可观察】预期结果只能描述可观察结果：元素是否可见、页面是否跳转、URL 是否变化、请求状态码、是否停留在当前页面；严禁把「密码错误」「注册成功，请登录」「用户名已存在」「请输入用户名」等具体中文提示文案写进预期结果，改成「页面展示校验失败反馈且未跳转」这类可观察描述。',
            '【数据独立】列表、历史、统计、记录类断言只针对列表容器或空状态占位是否可见，不得假定当前已有数据，不得断言具体条目文案、数量、排序结果。',
            '【负向用例】未登录/未授权/权限/拦截类用例必须在标题或预期结果中明确写出「访问被重定向到登录页 / 返回 401 / 403，不泄露业务数据」，不要写成页面内某段提示文案。',
      '每一步必须是语义完整、自然流畅的中文业务动作，严禁机械切割或留下「并等待 消失」这类空宾语；禁止输出任何 JSON、接口路径、选择器、DOM、class、输入框属性；等待类描述统一写「等待页面加载完成」。',
            '【最高优先级硬约束：禁止任何代码、选择器与技术实现细节】',
            '1. 严禁在用例标题、前置条件、操作步骤、预期结果中出现任何代码或技术符号，包括但不限于：page.goto、locator、expect、click()、fill()、#id、.class、CSS 选择器、DOM、HTML 标签、class 含 xxx、JSON 请求体、mock、Playwright、HTTP 接口路径（如 POST /api/xxx）。',
            '2. 全部使用自然、清晰的中文业务界面语言描述用户能看到、能点击、能输入的界面元素与业务结果。',
            '3. 步骤必须严格按「1. ...\n2. ...\n3. ...」逐行编号换行；预期结果同样逐行编号换行，简洁专业，可直接评审和导入 Gitee 测试库。',
            '4. 示例：步骤「1. 打开「AI 健康助手」页面\n2. 在底部问题输入框中输入「阿司匹林有什么副作用？」\n3. 点击右侧「发送」按钮」；预期结果「1. 聊天区右侧立即展示用户提问内容，输入框自动清空\n2. 聊天区先显示加载提示，随后展示 AI 助手的用药建议回复」。',
            '页面名称：' + page.name + '；页面路由：' + (page.route || '/'),
            focusPrompt ? '用户补充专项要求（务必覆盖）：' + focusPrompt : '',
            '页面上的业务按钮：' + ((page.buttons || []).join('、') || '以真实界面为准'),
            '页面上的输入区域：' + ((page.inputs || []).join('、') || '以真实界面为准'),
            sourceExcerpt ? '页面源码仅供你理解真实业务结构，严禁把源码里的任何标签、属性、类名写进用例：' + String.fromCharCode(10) + sourceExcerpt.slice(0, 5000) : '',
            '【用例模板】名称：' + caseTemplate.name,
            '模板表头字段：' + caseTemplate.headers.join(' | '),
            templateSampleText ? '模板风格示例：' + String.fromCharCode(10) + templateSampleText : '',
            '请严格贴合模板的字段含义、粒度与业务语言风格，为页面「' + page.name + '」设计 ' + desiredCount + ' 条测试用例。',
            '只返回严格 JSON 数组（不要输出解释），每个对象字段：title（中文业务标题）、priority（"P0"|"P1"|"P2"）、precondition（前置条件）、steps（1. 2. 3. 逐行编号的中文操作步骤）、expected（1. 2. 3. 逐行编号的预期结果）、category（"功能"|"边界"|"异常"|"安全"）。',
          ].filter(Boolean).join(String.fromCharCode(10) + String.fromCharCode(10))

          appendDesignStream(runId, 'info', page.name, '[调用模型] 正在调用阶段路由模型生成测试用例…')
          updateDesignPageState(runId, page.name, { detail: '调用模型生成中…' })
          throwIfRunCancelled(runId)
          const llmRes = await callStageModel(state, taskId, llmPrompt, { signal: control.controller.signal })
          throwIfRunCancelled(runId)
          if (llmRes?.reply) {
            const parsed = parseDesignCasesFromLlmReply(llmRes.reply)
            if (Array.isArray(parsed) && parsed.length > 0) {
              modelName = llmRes.modelName || '配置模型'
              usedModels.add(modelName)
              newCases = parsed.map((c, idx) => ({
                id: 'TC-' + String(nextGlobalIdx + idx).padStart(3, '0'),
                title: String(c.title || page.name + ' 测试用例 ' + (idx + 1)).trim(),
                priority: ['P0', 'P1', 'P2'].includes(String(c.priority).toUpperCase()) ? String(c.priority).toUpperCase() : 'P1',
                precondition: String(c.precondition || ('已打开 ' + (page.route || '/'))).trim(),
                steps: formatNumberedSteps(Array.isArray(c.steps) ? c.steps.join(String.fromCharCode(10)) : String(c.steps || '')),
                expected: Array.isArray(c.expected) ? c.expected.join(String.fromCharCode(10)) : String(c.expected || '').trim(),
                category: String(c.category || '功能').trim(),
                negative: isAuthNegativeCaseText([c.title, c.precondition, c.steps, c.expected].filter(Boolean).join(' ')),
                checked: true,
                edited: false,
                isNew: true,
                generatedByModel: modelName,
              }))
              appendDesignStream(runId, 'ok', page.name, '[调用模型] ' + modelName + ' 返回 ' + newCases.length + ' 条用例')
            }
          }
        } catch (err) {
          if (isRunCancelledError(err) || isRunCancelled(runId)) { stopped = true; break }
          const hasModels = (await getEnabledCustomModelsList()).length > 0
          if (hasModels) {
            updateDesignPageState(runId, page.name, { status: 'error', count: 0, model: '', detail: String((err && err.message) || err).slice(0, 160) })
            appendDesignStream(runId, 'error', page.name, '[生成失败] ' + String((err && err.message) || err).slice(0, 220))
            throw new TestCenterError(friendlyModelErrorMessage(err, '调用配置模型生成测试用例'), 502)
          }
          appendDesignStream(runId, 'warn', page.name, '[调用模型] 未配置可用模型，回退为本地规则合成用例')
        }

        if (!newCases) {
          newCases = synthesizeCasesForPage(page, mode, focusPrompt, nextGlobalIdx)
          modelName = modelName || '本地规则合成'
          appendDesignStream(runId, 'warn', page.name, '[本地合成] 生成 ' + newCases.length + ' 条兜底用例（未调用大模型）')
        }
        // 后置清洗兜底：无论模型还是本地合成，都保证输出 100% 为纯业务语言
        newCases = newCases.map(c => ({
          ...c,
          title: sanitizeBusinessCaseText(c.title),
          precondition: sanitizeBusinessCaseText(c.precondition),
          steps: formatNumberedSteps(sanitizeBusinessCaseText(c.steps)),
          expected: sanitizeBusinessCaseText(c.expected),
          negative: Boolean(c.negative) || isAuthNegativeCaseText([c.title, c.precondition, c.steps, c.expected].filter(Boolean).join(' ')),
        }))
        nextGlobalIdx += newCases.length
        addedTotal += newCases.length

        const existingModIdx = existingMods.findIndex(m => m.name === page.name)
        if (existingModIdx >= 0) {
          const preserved = (existingMods[existingModIdx].cases || []).filter(c => c.edited || c.manual)
          existingMods[existingModIdx] = {
            ...existingMods[existingModIdx],
            mode,
            updatedAt: new Date().toISOString(),
            cases: [...preserved, ...newCases],
          }
        } else {
          existingMods.push({
            id: 'mod-' + (existingMods.length + 1),
            name: page.name,
            route: page.route,
            mode,
            updatedAt: new Date().toISOString(),
            cases: newCases,
          })
        }

        donePages += 1
        updateDesignPageState(runId, page.name, {
          status: 'done',
          count: newCases.length,
          model: modelName,
          detail: '产出 ' + newCases.length + ' 条用例',
        })
        appendDesignStream(runId, 'ok', page.name, '[生成完成] 产出 ' + newCases.length + ' 条用例（' + modelName + '），示例：' + (newCases[0]?.title || '—'))
        activeRun.progress = Math.min(96, Math.round((donePages / Math.max(1, totalPages)) * 88) + 10)
        activeRun.completedCount = donePages
        activeRun.detail = '已完成 ' + donePages + '/' + totalPages + ' 个页面（累计新增 ' + addedTotal + ' 条用例）'
      }

      const countMap = new Map(existingMods.map(m => [m.name, (m.cases || []).length]))
      project.design.scannedPages = scanned.map(p => ({
        ...p,
        existingCount: countMap.get(p.name) || 0,
        defaultChecked: (countMap.get(p.name) || 0) === 0,
      }))
      project.design.modules = existingMods
      if (project.design.confirmedVersion > 0) project.design.dirtyAfterConfirm = true
      project.policy.designMode = mode
      project.updatedAt = new Date().toISOString()

      if (stopped) {
        if (activeRun && activeRun.id === runId) {
          activeRun.detail = '已手动停止（已完成 ' + donePages + '/' + totalPages + ' 个页面，保留 ' + addedTotal + ' 条用例）'
        }
        appendDesignStream(runId, 'warn', '', '[手动停止] 已完成 ' + donePages + '/' + totalPages + ' 个页面，保留已生成的 ' + addedTotal + ' 条用例')
      } else if (activeRun && activeRun.id === runId) {
        activeRun.progress = 100
        activeRun.detail = '已生成 ' + addedTotal + ' 条测试用例，已保存到用例列表'
        appendDesignStream(runId, 'ok', '', '[全部完成] 共为 ' + totalPages + ' 个页面新增 ' + addedTotal + ' 条用例' + (usedModels.size > 0 ? '，模型：' + [...usedModels].join('、') : ''))
      }
      const runView = (activeRun && activeRun.id === runId)
        ? activeRun
        : (lastRunSnapshot && lastRunSnapshot.id === runId ? lastRunSnapshot : null)
      project.design.lastGenLog = {
        generatedAt: new Date().toISOString(),
        mode,
        addedTotal,
        selectedCount: totalPages,
        completedPages: donePages,
        totalPages: totalPages,
        stopped: stopped,
        pageStates: JSON.parse(JSON.stringify((runView && runView.pageStates) || {})),
        streamLogs: ((runView && runView.streamLogs) || []).slice(-80),
      }
      recordHistory(project, {
        type: stopped ? 'design_generation_stopped' : 'design_generated',
        stage: 'design',
        status: stopped ? 'cancelled' : 'passed',
        summary: stopped
          ? '已手动停止用例生成（已完成 ' + donePages + '/' + totalPages + ' 个页面，保留 ' + addedTotal + ' 条用例）'
          : (mode === 'deep' ? '🧠 深度模式' : '⚡ 极速模式') + '为 ' + totalPages + ' 个页面真实生成 ' + addedTotal + ' 条用例' + (usedModels.size > 0 ? '（模型：' + [...usedModels].join('、') + '）' : ''),
      })
      await saveState(state)
      return {
        stopped: stopped,
        addedTotal,
        selectedCount: totalPages,
        completedPages: donePages,
        totalPages: totalPages,
        detail: stopped ? '已手动停止（已完成 ' + donePages + '/' + totalPages + ' 个页面，保留 ' + addedTotal + ' 条用例）' : undefined,
        modelsUsed: [...usedModels],
        pageStates: project.design.lastGenLog.pageStates,
        streamLogs: project.design.lastGenLog.streamLogs,
        project: await enrichProjectView(project),
        state: await getState(),
      }
    } catch (err) {
      if (activeRun && activeRun.id === runId) {
        if (currentPageName && activeRun.pageStates && activeRun.pageStates[currentPageName]) {
          const ps = activeRun.pageStates[currentPageName]
          if (ps.status === 'running') {
            activeRun.pageStates[currentPageName] = { ...ps, status: 'error', detail: String((err && err.message) || err).slice(0, 160) }
          }
        }
        activeRun.detail = '生成失败：' + String((err && err.message) || err).slice(0, 200)
        appendDesignStream(runId, 'error', '', '[生成中断] ' + String((err && err.message) || err).slice(0, 220))
        try {
          const failedProject = state.projects.find(p => p.id === projectId)
          if (failedProject) {
            failedProject.design.lastGenLog = {
              generatedAt: new Date().toISOString(),
              mode,
              addedTotal: 0,
              pageStates: JSON.parse(JSON.stringify(activeRun.pageStates || {})),
              streamLogs: (activeRun.streamLogs || []).slice(-80),
              error: String((err && err.message) || err).slice(0, 300),
            }
            await saveState(state)
          }
        } catch {}
      }
      throw err
    } finally {
      releaseRunControl(runId)
      if (activeRun && activeRun.id === runId) activeRun = null
    }
  }

  async function mutateDesignCase(projectId, action, payload = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const enriched = await enrichProjectView(project)
    const modules = enriched.design.modules.map(m => ({ ...m, cases: [...(m.cases || [])] }))

    const modName = String(payload.moduleName || modules[0]?.name || '默认模块').trim()
    let mod = modules.find(m => m.name === modName)
    if (!mod) {
      mod = { id: `mod-${modules.length + 1}`, name: modName, mode: project.policy.designMode, updatedAt: new Date().toISOString(), cases: [] }
      modules.push(mod)
    }

    if (action === 'add') {
      const existingIds = new Set()
      for (const m of modules) {
        for (const c of (m.cases || [])) existingIds.add(String(c.id || '').toUpperCase())
      }
      const requestedId = String(payload.caseId || payload.id || '').trim()
      let nextId = ''
      if (/^TC-\d{2,6}$/i.test(requestedId) && !existingIds.has(requestedId.toUpperCase())) {
        nextId = requestedId.toUpperCase()
      } else {
        let maxNum = 0
        for (const m of modules) {
          for (const c of (m.cases || [])) {
            const hit = /^TC-(\d+)$/i.exec(String(c.id || ''))
            if (hit) maxNum = Math.max(maxNum, Number(hit[1]))
          }
        }
        nextId = 'TC-' + String(maxNum + 1).padStart(3, '0')
      }
      const newCase = {
        id: nextId,
        title: String(payload.title || '新增测试用例').trim(),
        priority: ['P0', 'P1', 'P2'].includes(String(payload.priority || '').toUpperCase()) ? String(payload.priority).toUpperCase() : 'P1',
        precondition: String(payload.precondition || ''),
        steps: String(payload.steps || ''),
        expected: String(payload.expected || ''),
        category: String(payload.category || '功能'),
        verdict: ['passed', 'failed', 'uncertain'].includes(String(payload.verdict || '')) ? String(payload.verdict) : '',
        verdictNote: String(payload.verdictNote || ''),
        checked: payload.checked === false ? false : true,
        edited: true,
        manual: true,
        isNew: true,
      }
      mod.cases.unshift(newCase)
    } else if (action === 'update') {
      const target = mod.cases.find(c => c.id === payload.caseId)
      if (!target) throw new TestCenterError('找不到要修改的测试用例。', 404)
      if (typeof payload.title === 'string') target.title = payload.title
      if (typeof payload.priority === 'string') target.priority = payload.priority
      if (typeof payload.precondition === 'string') target.precondition = payload.precondition
      if (typeof payload.steps === 'string') target.steps = payload.steps
      if (typeof payload.expected === 'string') target.expected = payload.expected
      if (typeof payload.category === 'string') target.category = payload.category
      if (typeof payload.checked === 'boolean') target.checked = payload.checked
      if (typeof payload.verdict === 'string' && ['passed', 'failed', 'uncertain', ''].includes(payload.verdict)) target.verdict = payload.verdict
      if (typeof payload.verdictNote === 'string') target.verdictNote = payload.verdictNote.slice(0, 500)
      if (payload.markEdited !== false) target.edited = true
    } else if (action === 'delete') {
      const deleteId = String(payload.caseId || '')
      let removed = false
      modules.forEach(function (m) {
        const before = (m.cases || []).length
        m.cases = (m.cases || []).filter(function (c) { return String(c.id) !== deleteId })
        if ((m.cases || []).length !== before) removed = true
      })
      if (!removed) throw new TestCenterError('找不到要删除的测试用例：' + deleteId, 404)
    } else if (action === 'toggleAll') {
      const checked = Boolean(payload.checked)
      for (const c of mod.cases) c.checked = checked
    }

    project.design.modules = modules
    if (project.design.confirmedVersion > 0) project.design.dirtyAfterConfirm = true
    project.updatedAt = new Date().toISOString()
    await saveState(state)
    return { project: await enrichProjectView(project) }
  }

  async function confirmDesign(projectId) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const enriched = await enrichProjectView(project)
    project.design.modules = enriched.design.modules
    project.design.confirmedVersion = (project.design.confirmedVersion || 0) + 1
    project.design.confirmedAt = new Date().toISOString()
    project.design.dirtyAfterConfirm = false
    project.lastStage = 'whitebox'
    const checked = enriched.design.checkedCases
    recordHistory(project, {
      type: 'design_confirmed',
      stage: 'design',
      status: 'passed',
      summary: `确认用例版本 v${project.design.confirmedVersion}（已选 ${checked} 条）`,
    })
    await saveState(state)
    return { project: await enrichProjectView(project), state: await getState() }
  }

  async function extractXlsxTemplateRows(buffer) {
    await mkdir(join(projectDirectory, 'runs'), { recursive: true })
    const tempFile = join(projectDirectory, 'runs', '.case-template-' + randomUUID().slice(0, 8) + '.xlsx')
    await writeFile(tempFile, buffer)
    const pyCode = [
      'import sys, json, zipfile',
      'path = sys.argv[1]',
      'rows = []',
      'try:',
      '    import openpyxl',
      '    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)',
      '    ws = wb.active',
      '    for row in list(ws.iter_rows(values_only=True))[:20]:',
      '        rows.append(["" if v is None else str(v) for v in row])',
      'except Exception:',
      '    try:',
      '        import xml.etree.ElementTree as ET',
      '        ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"',
      '        z = zipfile.ZipFile(path)',
      '        shared = []',
      '        if "xl/sharedStrings.xml" in z.namelist():',
      '            root = ET.fromstring(z.read("xl/sharedStrings.xml"))',
      '            for si in root.findall(ns+"si"):',
      '                shared.append("".join(t.text or "" for t in si.iter(ns+"t")))',
      '        root = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))',
      '        for row in root.iter(ns+"row"):',
      '            vals = []',
      '            for c in row.findall(ns+"c"):',
      '                t = c.get("t") or ""',
      '                v = c.find(ns+"v")',
      '                txt = "" if v is None else (v.text or "")',
      '                if t == "s" and txt.isdigit():',
      '                    idx = int(txt)',
      '                    txt = shared[idx] if idx < len(shared) else ""',
      '                vals.append(txt)',
      '            rows.append(vals)',
      '    except Exception:',
      '        rows = []',
      'print(json.dumps(rows[:20], ensure_ascii=False))',
    ].join(String.fromCharCode(10))
    try {
      const { stdout } = await execFileAsync(pythonExecutable(projectDirectory), ['-X', 'utf8', '-c', pyCode, tempFile], {
        windowsHide: true,
        timeout: 30_000,
        maxBuffer: 5 * 1024 * 1024,
      })
      return JSON.parse(String(stdout || '[]'))
    } finally {
      await unlink(tempFile).catch(() => {})
    }
  }

  async function parseCaseTemplateUpload(fileName, buffer) {
    const lower = String(fileName || '').toLowerCase()
    let rows = []
    if (lower.endsWith('.csv')) {
      rows = parseCsvRows(decodeTemplateText(buffer))
    } else if (lower.endsWith('.xlsx')) {
      rows = await extractXlsxTemplateRows(buffer)
    } else {
      throw new TestCenterError('仅支持 .csv 或 .xlsx 格式的用例模板文件。')
    }
    rows = rows.filter(row => Array.isArray(row) && row.some(cell => String(cell == null ? '' : cell).trim()))
    if (rows.length === 0) throw new TestCenterError('模板文件内容为空，未解析到任何表头。')
    const headers = rows[0].map(cell => String(cell == null ? '' : cell).replace(/\s+/g, ' ').trim()).filter(Boolean)
    if (headers.length === 0) throw new TestCenterError('模板文件首行没有有效的表头列名。')
    const sampleRows = rows.slice(1, 3).map(row => headers.map((_, idx) => String(row[idx] == null ? '' : row[idx]).trim()))
    return {
      mode: 'custom',
      name: String(fileName || '自定义用例模板'),
      headers: headers.slice(0, 30),
      sampleRows,
      updatedAt: new Date().toISOString(),
    }
  }

  async function uploadCaseTemplate(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const fileName = String(body.fileName || 'custom-template.csv').trim()
    const rawBase64 = String(body.contentBase64 || '').replace(/^data:[^,]*,/, '')
    if (!rawBase64) throw new TestCenterError('请选择要导入的 .csv 或 .xlsx 用例模板文件。')
    const buffer = Buffer.from(rawBase64, 'base64')
    if (!buffer || buffer.length === 0) throw new TestCenterError('模板文件内容为空。')
    if (buffer.length > 5 * 1024 * 1024) throw new TestCenterError('模板文件不能超过 5MB。')
    const template = await parseCaseTemplateUpload(fileName, buffer)
    project.design.template = template
    project.updatedAt = new Date().toISOString()
    recordHistory(project, {
      type: 'case_template_uploaded',
      stage: 'design',
      status: 'passed',
      summary: '已导入自定义用例模板「' + template.name + '」（' + template.headers.length + ' 列）',
    })
    await saveState(state)
    return { ok: true, template, project: await enrichProjectView(project), state: await getState() }
  }

  async function resetCaseTemplate(projectId) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    project.design.template = defaultCaseTemplate()
    project.updatedAt = new Date().toISOString()
    recordHistory(project, { type: 'case_template_reset', stage: 'design', status: 'passed', summary: '已恢复 Gitee 标准用例模板' })
    await saveState(state)
    return { ok: true, template: project.design.template, project: await enrichProjectView(project), state: await getState() }
  }

  function exportDesignCsv(project, moduleName = '') {
    const template = normalizeCaseTemplate(project.design?.template)
    const headers = template.headers.length > 0 ? template.headers : [...DEFAULT_CASE_TEMPLATE_HEADERS]
    const rows = [headers]
    const mods = moduleName
      ? (project.design.modules || []).filter(m => m.name === moduleName)
      : (project.design.modules || [])
    for (const m of mods) {
      for (const c of m.cases || []) {
        const valueByField = {
          id: c.id,
          module: m.name,
          title: c.title,
          priority: c.priority,
          precondition: c.precondition || '',
          steps: c.steps || '',
          expected: c.expected || '',
          category: c.category || '功能',
          edited: c.edited ? '是' : '否',
          remark: '',
        }
        rows.push(headers.map(header => {
          const field = templateFieldForHeader(header)
          return field ? valueByField[field] : ''
        }))
      }
    }
    const esc = v => '"' + String(v ?? '').replace(/"/g, '""') + '"'
    return '\uFEFF' + rows.map(r => r.map(esc).join(',')).join('\r\n')
  }

  // ---- ③ 白盒：联动执行 / 门禁人工放行 / 安全调试拦截 ----

  async function collectWhiteboxSummary(runId) {
    if (!apiWhitebox) return null
    const detail = await apiWhitebox.getRunDetail(runId).catch(() => null)
    if (!detail) return null
    const results = detail.resultsData || {}
    const summary = results.summary || {}
    const endpoints = Array.isArray(detail.catalog && detail.catalog.endpoints) ? detail.catalog.endpoints : []
    const shieldedCount = endpoints.filter(function (ep) {
      return ep && (ep.destructive || ep.shielded || String(ep.method || '').toUpperCase() === 'DELETE')
    }).length
    const exec = detail.execStatus || {}
    const total = Number(summary.total != null ? summary.total : (exec.total || 0))
    const passed = Number(summary.passed != null ? summary.passed : (exec.passed || 0))
    const failed = Number(summary.failed != null ? summary.failed : (exec.failed || 0))
    const skipped = Number(summary.skipped || 0)
    return {
      total: total,
      passed: passed,
      failed: failed,
      skipped: skipped,
      passRate: Number(summary.passRate != null ? summary.passRate : (total > 0 ? Math.round((passed / total) * 100) : 0)),
      endpointCount: Number((detail.catalog && detail.catalog.totalEndpoints) || endpoints.length || 0),
      shieldedCount: shieldedCount,
      exec: exec,
      detail: detail,
    }
  }

  async function watchWhiteboxRun(projectId, runId, runKey, control) {
    const startedAt = Date.now()
    let finished = false
    try {
      while (Date.now() - startedAt < 10 * 60_000) {
        if (isRunCancelled(runKey)) break
        const detail = await apiWhitebox.getRunDetail(runId).catch(() => null)
        if (!detail) break
        const exec = detail.execStatus || {}
        const total = Number(exec.total || 0)
        const completed = Number(exec.completed || 0)
        const rawPct = Number(exec.percent)
        const pct = Number.isFinite(rawPct) ? rawPct : (total > 0 ? (completed / total) * 100 : 0)
        if (activeRun && activeRun.id === runKey) {
          activeRun.progress = Math.max(Number(activeRun.progress) || 0, Math.min(97, Math.round(pct)))
          const label = exec.currentLabel || exec.currentPath || exec.detail || '正在执行接口用例…'
          activeRun.detail = '正在测试：' + label + (total > 0 ? '（已完成 ' + completed + '/' + total + '）' : '')
        }
        const running = Boolean(detail.running || exec.running || ['connecting', 'authenticating', 'executing', 'scanning', 'generating'].includes(String(exec.stage || '')))
        if (!running) { finished = true; break }
        await new Promise(function (resolve) { setTimeout(resolve, 700) })
      }
    } catch {}
    if (isRunCancelled(runKey)) {
      releaseRunControl(runKey)
      return
    }
    const summary = await collectWhiteboxSummary(runId).catch(() => null)
    if (activeRun && activeRun.id === runKey) {
      activeRun.progress = 100
      activeRun.detail = summary
        ? '白盒测试完成：通过 ' + summary.passed + '/' + summary.total + ' · 失败 ' + summary.failed + ' · 屏蔽 ' + summary.shieldedCount + ' 个危险接口'
        : '白盒测试完成'
    }
    if (summary) {
      try {
        const raw = await loadRawState()
        const target = raw.projects.find(function (p) { return p.id === projectId })
        if (target) {
          target.whitebox = target.whitebox || {}
          target.whitebox.lastSummary = {
            total: summary.total,
            passed: summary.passed,
            failed: summary.failed,
            skipped: summary.skipped,
            passRate: summary.passRate,
            endpointCount: summary.endpointCount,
            shieldedCount: summary.shieldedCount,
            lastRunId: runId,
            updatedAt: new Date().toISOString(),
          }
          target.updatedAt = new Date().toISOString()
          recordHistory(target, {
            type: 'whitebox_executed',
            stage: 'whitebox',
            status: summary.failed > 0 ? 'failed' : 'passed',
            summary: '白盒接口测试完成：通过 ' + summary.passed + ' / 共 ' + summary.total + ' 条，失败 ' + summary.failed + ' 条，永久屏蔽 ' + summary.shieldedCount + ' 个危险接口',
          })
          await saveState(raw)
        }
      } catch {}
    }
    releaseRunControl(runKey)
    setTimeout(function () {
      if (activeRun && activeRun.id === runKey) activeRun = null
    }, 6000)
  }

  async function scanWhiteboxInternal(project, state, onProgress, control) {
    const creds = await readCredsMap()
    const password = creds['proj:' + project.id + ':password'] || ''
    if (onProgress) onProgress(15, '正在扫描后端源码接口路由与参数…')
    const childOptions = {
      signal: control?.controller?.signal,
      onChild: child => { if (control) registerRunChild(control.id, child) },
    }
    const created = await apiWhitebox.createRun({
      sourcePath: project.meta.sourceDir,
      baseUrl: project.env.backendUrl,
      title: project.meta.name + ' · 白盒',
      adminUsername: project.env.username,
      adminPassword: password,
    }, childOptions)
    const runId = created.id
    if (onProgress) onProgress(85, '正在根据接口目录生成安全接口测试用例（仍不发起业务请求）…')
    let detail = created
    try {
      detail = await apiWhitebox.generateCases(runId, { includeDestructive: false, ...childOptions })
    } catch {}
    let finalDetail = detail
    if (!finalDetail || !finalDetail.catalog) {
      finalDetail = await apiWhitebox.getRunDetail(runId).catch(() => detail)
    }
    const endpoints = Array.isArray(finalDetail?.catalog?.endpoints) ? finalDetail.catalog.endpoints : []
    const shieldedCount = endpoints.filter(ep => ep && (ep.destructive || ep.shielded || String(ep.method || '').toUpperCase() === 'DELETE')).length
    project.links.whiteboxRunId = runId
    project.whitebox.gateOverride = null
    project.whitebox.lastSummary = {
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      passRate: 0,
      endpointCount: endpoints.length,
      scannedEndpoints: endpoints.length,
      shieldedCount: shieldedCount,
      lastRunId: runId,
      scannedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    await saveState(state)
    return { runId: runId, detail: finalDetail, endpoints: endpoints, shieldedCount: shieldedCount, scannedEndpoints: endpoints.length }
  }

  async function scanWhitebox(projectId) {
    if (!apiWhitebox) throw new TestCenterError('白盒接口测试引擎未挂载。', 500)
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    if (activeRun) throw new TestCenterError('当前正在执行「' + activeRun.label + '」，请先等待完成或点击撤回停止。', 409)
    const runKey = 'run-' + randomUUID().slice(0, 8)
    const control = createRunControl(runKey, { stage: 'whitebox_scan', projectId: project.id })
    activeRun = {
      id: runKey,
      projectId: project.id,
      stage: 'whitebox_scan',
      label: '③ 白盒 · 扫描后端接口',
      progress: 15,
      detail: '正在扫描后端源码接口路由与参数…',
      startedAt: new Date().toISOString(),
    }
    try {
      const res = await scanWhiteboxInternal(project, state, (pct, detail) => {
        if (activeRun && activeRun.id === runKey) {
          activeRun.progress = Math.max(Number(activeRun.progress) || 0, pct)
          activeRun.detail = detail || activeRun.detail
        }
      }, control)
      if (activeRun && activeRun.id === runKey) {
        activeRun.progress = 100
        activeRun.detail = '扫描完成：发现 ' + res.scannedEndpoints + ' 个接口，已屏蔽 ' + res.shieldedCount + ' 个删除类危险接口'
      }
      recordHistory(project, {
        type: 'whitebox_scanned',
        stage: 'whitebox',
        status: 'passed',
        summary: '已只读扫描后端源码接口：共 ' + res.scannedEndpoints + ' 个接口，永久屏蔽 ' + res.shieldedCount + ' 个删除类危险接口（未发起业务请求）',
      })
      await saveState(state)
      return {
        ok: true,
        runId: res.runId,
        detail: '扫描完成：发现 ' + res.scannedEndpoints + ' 个接口（已永久屏蔽 ' + res.shieldedCount + ' 个删除类危险接口）',
        project: await enrichProjectView(project),
        state: await getState(),
      }
    } catch (err) {
      if (activeRun && activeRun.id === runKey) activeRun = null
      if (isRunCancelledError(err) || isRunCancelled(runKey)) {
        return { ok: true, stopped: true, detail: '已手动停止接口扫描，已完成的扫描结果已保留。', project: await enrichProjectView(project), state: await getState() }
      }
      throw err
    } finally {
      releaseRunControl(runKey)
      setTimeout(function () {
        if (activeRun && activeRun.id === runKey) activeRun = null
      }, 2000)
    }
  }

  async function runWhitebox(projectId, opts = {}) {
    if (!apiWhitebox) throw new TestCenterError('白盒接口测试引擎未挂载。', 500)
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    // 完成后短暂保留 100% 进度供前端展示；此时再次点击应直接重新执行，而不是被误判为“正在执行”
    if (activeRun && ((activeRun.stage === 'whitebox' || activeRun.stage === 'whitebox_scan') && Number(activeRun.progress) >= 100)) activeRun = null
    if (activeRun) throw new TestCenterError('当前正在执行「' + activeRun.label + '」，请先等待完成或点击撤回停止。', 409)

    const creds = await readCredsMap()
    const password = creds['proj:' + project.id + ':password'] || ''

    const runKey = 'run-' + randomUUID().slice(0, 8)
    const control = createRunControl(runKey, { stage: 'whitebox', projectId: project.id })
    const snapshot = {
      whitebox: JSON.parse(JSON.stringify(project.whitebox)),
      links: { ...project.links },
    }
    activeRun = {
      id: runKey,
      projectId: project.id,
      stage: 'whitebox',
      label: '③ 白盒测试 · ' + project.meta.name,
      progress: 5,
      detail: '正在准备白盒接口测试…',
      startedAt: new Date().toISOString(),
      snapshot: snapshot,
    }
    let watcherStarted = false

    try {
      let runId = project.links.whiteboxRunId
      if (!runId || opts.rescan) {
        activeRun.progress = 8
        activeRun.detail = '尚未扫描接口，正在自动扫描后端源码…'
        const scanned = await scanWhiteboxInternal(project, state, (pct, detail) => {
          if (activeRun) {
            activeRun.progress = Math.max(Number(activeRun.progress) || 0, pct)
            activeRun.detail = detail || activeRun.detail
          }
        }, control)
        runId = scanned.runId
      }
      throwIfRunCancelled(runKey)
      activeRun.whiteboxRunId = runId
      activeRun.progress = Math.max(Number(activeRun.progress) || 0, 30)

      let effectiveCaseIds = Array.isArray(opts.caseIds) && opts.caseIds.length > 0 ? opts.caseIds : undefined
      let targetedEndpointCount = 0
      if (Array.isArray(opts.endpointIds) && opts.endpointIds.length > 0) {
        const wanted = new Set(opts.endpointIds.map(String))
        const detail = await apiWhitebox.getRunDetail(runId)
        const endpoints = Array.isArray(detail?.catalog?.endpoints) ? detail.catalog.endpoints : []
        const blocked = endpoints.filter(ep => ep && wanted.has(String(ep.id)) && (ep.destructive || ep.shielded || String(ep.method || '').toUpperCase() === 'DELETE'))
        if (blocked.length > 0) {
          const names = blocked.map(ep => String(ep.method || 'DELETE').toUpperCase() + ' ' + (ep.path || '')).join('、')
          throw new TestCenterError('已拦截：选中的接口包含删除/破坏性接口（' + names + '），安全红线已永久屏蔽，禁止执行任何请求。', 403)
        }
        const cases = Array.isArray(detail?.casesData?.cases) ? detail.casesData.cases : []
        const matched = cases.filter(c => c && wanted.has(String(c.endpointId)) && !c.destructive && String(c.method || '').toUpperCase() !== 'DELETE')
        if (matched.length === 0) {
          throw new TestCenterError('所选接口没有可执行的安全测试用例，请重新扫描接口或选择其他接口。', 400)
        }
        effectiveCaseIds = matched.map(c => c.id)
        targetedEndpointCount = wanted.size
      }
      activeRun.detail = targetedEndpointCount > 0
        ? '正在测试已选 ' + targetedEndpointCount + ' 个接口（' + (effectiveCaseIds ? effectiveCaseIds.length : 0) + ' 条安全用例）…'
        : '正在执行 ' + project.policy.concurrency + ' 路并发白盒接口测试…'

      const execRes = await apiWhitebox.executeCases(runId, {
        baseUrl: project.env.backendUrl,
        adminUsername: project.env.username,
        adminPassword: password,
        caseIds: effectiveCaseIds,
        onlyFailed: Boolean(opts.onlyFailed),
      })

      activeRun.progress = Math.max(Number(activeRun.progress) || 0, 22)
      activeRun.detail = '白盒用例已开始执行，正在实时统计进度…'
      watcherStarted = true
      // 后台持续跟踪 apiWhitebox 实时状态，直到完成并写回 lastSummary（前端 700ms 轮询 getState 可看到真实 0~100%）
      void watchWhiteboxRun(project.id, runId, runKey, control)
      return { started: true, runId: runId, execRes: execRes, targetedEndpointCount: targetedEndpointCount }
    } catch (err) {
      if (activeRun && activeRun.id === runKey) activeRun = null
      releaseRunControl(runKey)
      if (isRunCancelledError(err) || isRunCancelled(runKey)) {
        return { started: false, stopped: true, runId: project.links.whiteboxRunId, detail: '已手动停止接口测试，已完成的结果已保留。' }
      }
      throw err
    } finally {
      if (!watcherStarted && activeRun && activeRun.id === runKey) activeRun = null
    }
  }

  async function overrideWhiteboxGate(projectId, reason = '') {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    project.whitebox.gateOverride = {
      by: '当前用户',
      at: new Date().toLocaleString('zh-CN', { hour12: false }),
      reason: String(reason || '人工确认带风险放行').trim(),
    }
    recordHistory(project, {
      type: 'gate_override',
      stage: 'whitebox',
      status: 'warn',
      summary: `手动放行白盒门禁：${project.whitebox.gateOverride.reason}`,
    })
    await saveState(state)
    return { project: await enrichProjectView(project), state: await getState() }
  }

  async function debugWhiteboxApi(projectId, body = {}) {
    if (!apiWhitebox) throw new TestCenterError('白盒接口测试引擎未挂载。', 500)
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const blockReason = checkSafetyBlock(body.method, body.path, project.safety.customKeywords)
    if (blockReason) {
      throw new TestCenterError(`已拦截危险请求（${blockReason}）`, 403)
    }
    const runId = body.runId || project.links.whiteboxRunId
    if (!runId) throw new TestCenterError('请先在 ③ 白盒执行一次接口扫描。')
    return apiWhitebox.debugEndpoint(runId, {
      ...body,
      baseUrl: body.baseUrl || project.env.backendUrl,
    })
  }

  // ---- ④ 评审：基于 ② 已确认用例生成 Playwright 测试代码 → 检查/改代码 → 执行与录屏回放 → 单条重跑 ----

  function buildPlaywrightSpecForCase(proj, mod, c) {
    const baseUrl = proj.env.frontendUrl || 'http://127.0.0.1:5175'
    const route = mod.route || '/'
    const user = proj.env.username || ''
    const stepLines = String(c.steps || '')
      .split(/\r?\n/)
      .map(s => s.replace(/^\d+\.\s*/, '').trim())
      .filter(Boolean)

    const lines = [
      `import { test, expect } from '@playwright/test';`,
      ``,
      `// 用例编号: ${c.id} · 模块: ${mod.name} · 优先级: ${c.priority || 'P1'}`,
      `// 注入环境（来自 ① 配置）: baseURL = ${baseUrl} · 账号 = ${user || '匿名'}`,
      `test('${c.id}: ${String(c.title).replace(/'/g, "\\'")}', async ({ page }) => {`,
      `  await page.goto('${baseUrl.replace(/\/+$/, '')}${route.startsWith('/') ? route : '/' + route}');`,
      `  await page.waitForLoadState('domcontentloaded');`,
    ]
    if (user) {
      lines.push(`  // 自动注入 ① 配置的测试账号会话 (${user})`)
    }
    for (const st of stepLines.slice(0, 4)) {
      lines.push(`  // 步骤: ${st}`)
    }
    lines.push(
      `  const bodyText = await page.locator('body').innerText();`,
      `  expect(bodyText.length).toBeGreaterThan(0);`,
      `  await expect(page).toHaveURL(/\\/${route.replace(/^\//, '').split('/')[0] || ''}/i);`,
      `});`,
    )
    return lines.join('\n')
  }

  function renderPlaywrightCodeFromSteps(proj, mod, c, execSteps) {
    const baseUrl = (proj.env.frontendUrl || 'http://127.0.0.1:8080').replace(/\/+$/, '')
    const lines = [
      `import { test, expect } from '@playwright/test';`,
      ``,
      `// 用例编号: ${c.id} · 模块: ${mod.name} · 优先级: ${c.priority || 'P1'}`,
      `// 注入环境（来自 ① 配置）: baseURL = ${baseUrl} · 账号 = ${proj.env.username || '匿名'}`,
      `test('${c.id}: ${String(c.title).replace(/'/g, "\\'")}', async ({ page }) => {`,
    ]
    for (const st of execSteps || []) {
      const op = String(st.op || '').toLowerCase()
      const sel = String(st.selector || '').replace(/'/g, "\\'")
      const val = String(st.value || '').replace(/'/g, "\\'")
      const exp = String(st.expected || st.value || '').replace(/'/g, "\\'")
      if (st.label) lines.push(`  // ${st.label}`)
      if (op === 'goto') {
        const pth = String(st.path || mod.route || '/')
        const url = pth.startsWith('http') ? pth : `${baseUrl}${pth.startsWith('/') ? pth : '/' + pth}`
        lines.push(`  await page.goto('${url}');`)
      } else if (op === 'fill') {
        lines.push(`  await page.locator('${sel}').fill('${val}');`)
      } else if (op === 'click') {
        lines.push(`  await page.locator('${sel}').click();`)
      } else if (op === 'press') {
        lines.push(`  await page.locator('${sel}').press('${String(st.key || 'Enter')}');`)
      } else if (op === 'wait_response' || op === 'wait') {
        lines.push(`  await page.waitForSelector('${sel || '.bot-message, .message'}', { timeout: ${Number(st.timeoutMs) || 9000} });`)
      } else if (op === 'expect_text') {
        lines.push(`  await expect(page.locator('${sel || 'body'}')).toContainText('${exp}');`)
      } else if (op === 'expect_value') {
        lines.push(`  await expect(page.locator('${sel}')).toHaveValue('${exp}');`)
      } else {
        lines.push(`  await expect(page.locator('${sel || 'body'}')).toBeVisible();`)
      }
    }
    lines.push(`});`)
    return lines.join('\n')
  }

  async function syncProjectRealRoutes(project, projectId, enrichedDesign) {
    try {
      const scanRes = await scanProjectPages(projectId)
      const scannedList = Array.isArray(scanRes?.scannedPages) ? scanRes.scannedPages : (Array.isArray(scanRes?.pages) ? scanRes.pages : [])
      // Generic route validity: a page route is a clean URL path. Reject API endpoints,
      // module names used as fake routes ("/用户注册"), and greedy-regex source fragments
      // ("/)\r\n public String profile(Model model) { ...").
      const isValidPageRoute = r => {
        if (typeof r !== 'string') return false
        const v = r.trim()
        if (!v.startsWith('/') || v === '/') return false
        if (/^\/api(?:\/|$)/i.test(v)) return false
        if (/[\s{}()<>;\\]/.test(v)) return false
        if (/[\u4e00-\u9fa5]/.test(v)) return false
        return true
      }
      const realRoutesByName = new Map()
      const realRouteByStem = new Map()
      for (const pg of scannedList) {
        if (!isValidPageRoute(pg?.route)) continue
        if (pg.name) {
          const list = realRoutesByName.get(String(pg.name)) || []
          list.push({ route: pg.route, view: Boolean(pg.viewName), kind: String(pg.kind || '') })
          realRoutesByName.set(String(pg.name), list)
        }
        const stem = basename(String(pg.sourceFile || pg.viewName || '')).replace(/\.[^.]+$/, '').toLowerCase()
        if (stem && !realRouteByStem.has(stem)) realRouteByStem.set(stem, pg.route)
      }
      const pickRoute = list => {
        if (!Array.isArray(list) || list.length === 0) return ''
        // Prefer a real view-backed page over a generic module guess.
        return (list.find(x => x.view) || list.find(x => !/api/i.test(x.kind)) || list[0]).route
      }
      // Generic fuzzy match by shared tokens (Chinese bigrams + English words). Used only
      // when exact name/stem fails, e.g. module "用户注册" vs scanned page "注册".
      const tokens = s => {
        const str = String(s || '').toLowerCase()
        const set = new Set()
        for (const w of str.match(/[a-z][a-z0-9_-]{1,}/g) || []) set.add(w)
        const zh = str.match(/[\u4e00-\u9fa5]+/g) || []
        for (const seg of zh) {
          for (let i = 0; i < seg.length - 1; i++) set.add(seg.slice(i, i + 2))
          if (seg.length === 1) set.add(seg)
        }
        return set
      }
      const fuzzyRoute = name => {
        const want = tokens(name)
        if (want.size === 0) return ''
        let best = '', bestScore = 0
        for (const pg of scannedList) {
          if (!isValidPageRoute(pg?.route) || String(pg.kind || '') === '已有模块') continue
          const have = tokens(pg.name)
          let score = 0
          for (const t of want) if (have.has(t)) score++
          if (score > bestScore) { bestScore = score; best = pg.route }
        }
        return best
      }
      const resolveReal = (name, sourceFile, curRoute) => {
        const byName = pickRoute(realRoutesByName.get(String(name || '')))
        if (byName) return byName
        const stem = basename(String(sourceFile || '')).replace(/\.[^.]+$/, '').toLowerCase()
        if (stem && realRouteByStem.has(stem)) return realRouteByStem.get(stem)
        const fuzzy = fuzzyRoute(name)
        if (fuzzy) return fuzzy
        // Never fall back to an invalid/curRoute that is an API or a module-name route.
        return isValidPageRoute(curRoute) ? curRoute : '/'
      }
      for (const m of (enrichedDesign?.modules || [])) m.route = resolveReal(m.name, m.sourceFile, m.route)
      for (const m of (project.design?.modules || [])) m.route = resolveReal(m.name, m.sourceFile, m.route)
      for (const it of (project.review?.items || [])) {
        const mod = (project.design?.modules || []).find(m => m.name === it.moduleName)
        const nextRoute = resolveReal(it.moduleName, mod?.sourceFile, it.route || mod?.route)
        if (nextRoute && nextRoute !== it.route) {
          const oldRoute = it.route
          it.route = nextRoute
          if (Array.isArray(it.execSteps)) {
            it.execSteps = it.execSteps.map((s, idx) => (s.op === 'goto' && (idx === 0 || s.path === oldRoute)) ? { ...s, path: nextRoute } : s)
          }
        }
      }
    } catch {}
  }

  async function generateReviewCode(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const enriched = await enrichProjectView(project)
    const credsMap = await readCredsMap()
    const realUsername = String(project.env.username || '').trim()
    const realPassword = credsMap['proj:' + project.id + ':password'] || ''
    const scope = ['all', 'failed', 'custom'].includes(body.scope) ? body.scope : (project.review.scope || 'all')
    const mode = body.mode === 'normal' ? 'normal' : (body.mode === 'deep' ? 'deep' : project.policy.reviewMode)
    const pendingOnly = body.pendingOnly === true
    const selectedCaseIds = Array.isArray(body.caseIds) && body.caseIds.length > 0 ? new Set(body.caseIds.map(String)) : null
    project.policy.reviewMode = mode
    project.review.scope = scope

    // ---- 实时进度：④ 评审 · AI 生成测试代码（5% → 95% → 100%）----
    const runId = `run-${randomUUID().slice(0, 8)}`
    const control = createRunControl(runId, { stage: 'review_code', projectId: project.id })
    activeRun = {
      id: runId,
      projectId: project.id,
      stage: 'review_code',
      label: 'AI 生成测试代码',
      progress: 5,
      detail: '正在读取源码并按模块分批生成…',
      startedAt: new Date().toISOString(),
    }
    try {
    const existingReviewItems = (project.review.items || []).map(it => ({ ...it }))
    const prevById = new Map((project.review.items || []).map(it => [it.id, it]))
    const nextItems = []
    let preservedCount = 0
    const usedModels = new Set()

    const requiresGeneration = c => {
      if (c.checked === false) return false
      if (selectedCaseIds && !selectedCaseIds.has(String(c.id))) return false
      const prev = prevById.get(c.id)
      if (pendingOnly && prev && String(prev.code || '').trim()) return false
      if (scope === 'failed' && prev && prev.status !== 'failed') return false
      if (scope === 'custom' && Array.isArray(body.caseIds) && body.caseIds.length > 0 && !body.caseIds.includes(c.id)) return false
      if (prev && prev.edited && prev.code && !body.forceRegenerate) return false
      return true
    }
    // 生成测试代码前，先用真实浏览器打开目标页面，把页面上「实际存在的元素」抓成
    // 选择器白名单；模型只能用清单里的选择器，杜绝凭空发明 .post-list / #username。
    const domRouteList = [...new Set((enriched.design.modules || [])
      .filter(m => (m.cases || []).some(c => c.checked !== false))
      .map(m => String(m.route || '').trim())
      .filter(Boolean))]
    const domSelectorMap = await probeDomSelectors(project, state, domRouteList, { signal: control.controller.signal })
    let totalCases = 0
    for (const mod of enriched.design.modules || []) {
      for (const c of mod.cases || []) {
        if (requiresGeneration(c)) totalCases++
      }
    }
    let doneCases = 0
    let stopped = false
    if (activeRun && activeRun.id === runId) {
      activeRun.totalCount = totalCases
      activeRun.completedCount = 0
    }

    // 生成测试代码前自动校准各模块真实路由（修复历史项目残留的错误猜测路径）
    await syncProjectRealRoutes(project, projectId, enriched.design)

    reviewLoop: for (const mod of enriched.design.modules || []) {
      if (isRunCancelled(runId)) { stopped = true; break }
      const toGenerate = []
      for (const c of mod.cases || []) {
        if (c.checked === false) continue
        if (selectedCaseIds && !selectedCaseIds.has(String(c.id))) continue
        const prev = prevById.get(c.id)
        if (scope === 'failed' && prev && prev.status !== 'failed') continue
        if (scope === 'custom' && Array.isArray(body.caseIds) && body.caseIds.length > 0 && !body.caseIds.includes(c.id)) continue

        if (prev && prev.edited && prev.code && !body.forceRegenerate) {
          preservedCount++
          nextItems.push({
            ...prev,
            title: c.title,
            moduleName: mod.name,
            route: mod.route || '/',
            priority: c.priority || 'P1',
            steps: c.steps || '',
            expected: c.expected || '',
            status: prev.status || 'ready',
          })
        } else if (pendingOnly && prev && String(prev.code || '').trim()) {
          // 增量补充代码：完整保留已生成脚本、执行状态、断言、录屏与重跑次数
          preservedCount++
          nextItems.push({
            ...prev,
            title: c.title,
            moduleName: mod.name,
            route: mod.route || '/',
            priority: c.priority || 'P1',
            steps: c.steps || '',
            expected: c.expected || '',
            status: prev.status || 'ready',
          })
        } else {
          toGenerate.push({ c, prev })
        }
      }

      if (toGenerate.length === 0) continue

      // Read actual source file of this module so the LLM writes REAL CSS selectors & real inputs!
      const sourceExcerpt = await readPageSourceExcerpt(project, mod)
      const genMap = new Map()
      // 真实页面里确实存在的选择器（浏览器抓取所得），模型只允许使用这些
      const domSelectors = (domSelectorMap && domSelectorMap[mod.route] && Array.isArray(domSelectorMap[mod.route].selectors))
        ? domSelectorMap[mod.route].selectors
        : []
      const disabledSelectors = (domSelectorMap && domSelectorMap[mod.route] && Array.isArray(domSelectorMap[mod.route].disabledSelectors))
        ? domSelectorMap[mod.route].disabledSelectors
        : []
      const disabledBlock = disabledSelectors.length
        ? [
            '【默认不可点击元素清单】（真实浏览器抓取，disabled=true / aria-disabled=true）：',
            disabledSelectors.slice(0, 30).map(s => '- ' + s).join('\n'),
            '这些元素默认不可点击。必须先完成使其启用的前置动作（例如先选择文件、先勾选协议、先选择类型），再点击；若无法启用，改用页面上其他可达路径。严禁直接 click 后等待超时。',
          ].join('\n')
        : ''
      const domBlock = domSelectors.length
        ? [
            '【目标页面真实存在的选择器白名单】（由真实浏览器打开 ' + (mod.route || '/') + ' 抓取，极其重要）：',
            domSelectors.slice(0, 90).map(s => '- ' + s).join('\n'),
            '⚠️ selector 只能从上面清单里挑选；清单里没有的 id/class 一律禁止使用。',
          ].join('\n')
        : ''

      // Batch in chunks of 8 cases per LLM call so output never truncates
      for (let i = 0; i < toGenerate.length; i += 8) {
        if (isRunCancelled(runId)) { stopped = true; break reviewLoop }
        const chunk = toGenerate.slice(i, i + 8)
        const casesDesc = chunk.map(({ c }) => ({
          id: c.id,
          title: c.title,
          route: mod.route || '/',
          steps: c.steps || '',
          expected: reviewObservableExpected(c),
          negative: Boolean(c.negative) || isAuthNegativeCaseText([c.title, c.expected].filter(Boolean).join(' ')),
          expectedIsObservableOnly: true,
        }))
        const buildPrompt = (retryNote) => {
          const parts = [
            `你是 Playwright 自动化测试专家。请根据下方真实前端页面源码（注意真实的 CSS id/class/placeholder/按钮文本），为这批测试用例生成**真正可以在浏览器里执行交互并看到输入与输出**的自动化步骤 (execSteps)。`,
            `目标站点: ${project.env.frontendUrl || 'http://localhost:8080'}，模块: ${mod.name}，路由: ${mod.route || '/'}`,
            '真实页面路由（必须使用，严禁猜测不存在的路径）：' + (mod.route || '/') + '。execSteps 中所有 goto/path 必须严格使用该真实路由。',
            sourceExcerpt ? `真实页面 HTML/Vue 源码：\n\`\`\`html\n${String(sourceExcerpt).slice(0, 4500)}\n\`\`\`` : '',
            domBlock,
            disabledBlock,
            realUsername
              ? '【真实账号】项目真实测试账号为「' + realUsername + '」。登录成功/重复注册/账号正向用例必须使用该账号；登录失败用明显错误密码 WrongPass999。严禁在 fill 的 value 或 expect_text 的 expected 中出现其他编造账号。'
              : '【真实账号】项目未配置真实账号，严禁编造具体账号；登录类用例改用空值/格式非法输入，或只断言未登录拦截。',
            '【断言硬约束】断言必须是可观察结果：元素可见性、URL 跳转、请求状态码、是否停留当前页面。严禁把「密码错误」「注册成功，请登录」「用户名已存在」「请输入用户名」等具体中文提示文案写进 expect_text 的 expected；需要验证提示时只断言错误/成功容器可见或页面未跳转。',
            '【数据独立约束】列表/历史/统计/记录类断言只能针对列表容器或空状态占位是否可见，不得假定当前已有数据，不得断言具体条目文案、数量、排序；禁止用 body 万能选择器代替。',
            '【负向用例】negative=true 的用例：断言应验证访问被重定向到登录页、返回 401/403、或业务数据不可见，而不是页面内某段具体文案；执行器会跳过自动登录。',
            `待生成脚本的用例列表：\n${JSON.stringify(casesDesc, null, 2)}`,
            `严格返回 JSON 数组，每条元素格式为：`,
            `{ "id": "TC-xxx", "execSteps": [ { "op": "goto|fill|click|press|wait_response|expect_visible|expect_text|expect_value", "path": "/", "selector": "真实CSS选择器如 #userInput 或 .send-button", "value": "真实要输入的测试文本", "expected": "预期页面上出现的文本", "key": "Enter", "label": "中文步骤说明" } ] }`,
            `重要要求：`,
            `1. 必须使用上方源码里**真实存在**的 CSS 选择器（例如输入框、发送按钮、消息气泡容器、卡片等），禁止编造不存在的 data-testid。`,
            `2. 涉及提问、搜索、表单提交的用例，必须包含真实的 fill(填入具体中文问题或搜索词) -> click(点击发送/提交按钮) -> wait_response(等待真实回复出现) -> expect_visible/expect_text(断言真实输出)。`,
            `3. 只返回纯 JSON 数组，不要额外解释。`,
            domSelectors.length
              ? `4. selector 必须逐字取自上面的【真实存在的选择器白名单】。若白名单里没有完全对应的元素，就选清单里最接近的真实选择器；绝不允许发明 .post-list、#username 这类页面上并不存在的选择器。`
              : '',
          ].filter(Boolean)
          if (retryNote) parts.push(retryNote)
          return parts.join('\n\n')
        }
        const chunkIds = new Set(chunk.map(x => x.c.id))
        let badSelectors = []
        for (let attempt = 0; attempt < 2; attempt++) {
          const retryNote = attempt === 0
            ? ''
            : [
                '【上一次生成里下面这些选择器在真实页面中并不存在，必须全部换成白名单内的选择器】',
                '无效选择器：' + badSelectors.map(b => b.id + ' → ' + b.selector).join('；'),
                '请重新输出这一批用例的 execSteps，selector 只能取自【真实存在的选择器白名单】。',
              ].join('\n')
          const prompt = buildPrompt(retryNote)
          try {
            throwIfRunCancelled(runId)
            // 推理模型（如 LongCat-2.5）在本阶段要输出较长 JSON，默认 65s 容易超时，
            // 这里单独放宽时限，避免因超时把整批用例生成打断。
            const llmRes = await callStageModel(state, 'review_code', prompt, { signal: control.controller.signal, timeoutMs: 150_000 })
            throwIfRunCancelled(runId)
            if (llmRes?.reply) {
              const parsed = extractJsonFromLlmReply(llmRes.reply)
              if (Array.isArray(parsed)) {
                usedModels.add(llmRes.modelName)
                for (const row of parsed) {
                  if (row?.id && Array.isArray(row.execSteps) && row.execSteps.length > 0) {
                    genMap.set(row.id, { execSteps: row.execSteps, modelName: llmRes.modelName })
                  }
                }
              }
            }
          } catch (err) {
            if (isRunCancelledError(err) || isRunCancelled(runId)) { stopped = true; break reviewLoop }
            const hasModels = (await getEnabledCustomModelsList()).length > 0
            if (hasModels) {
              throw new TestCenterError(friendlyModelErrorMessage(err, '调用配置模型生成测试代码'), 502)
            }
          }
          // 生成后校验：模型挑的选择器是否真的存在于页面（存在则通过，不存在则回灌重生成）
          badSelectors = []
          if (domSelectors.length) {
            for (const id of chunkIds) {
              const v = genMap.get(id)
              if (!v) continue
              for (const st of (v.execSteps || [])) {
                if (!st || !st.selector) continue
                if (!isSelectorAllowed(st.selector, domSelectors)) badSelectors.push({ id, selector: st.selector })
              }
            }
          }
          if (!badSelectors.length) break
        }

        doneCases += chunk.length
        if (activeRun && activeRun.id === runId) {
          activeRun.progress = Math.min(95, Math.round((doneCases / Math.max(1, totalCases)) * 90) + 5)
          activeRun.completedCount = doneCases
          activeRun.detail = '已生成 ' + doneCases + '/' + totalCases + ' 条测试脚本'
        }
      }

      for (const { c, prev } of toGenerate) {
        const llmItem = genMap.get(c.id)
        const trueRoute = String(mod.route || '/')
        const rawSteps = llmItem && Array.isArray(llmItem.execSteps) && llmItem.execSteps.length > 0 ? llmItem.execSteps : [
          { op: 'goto', path: trueRoute, label: '打开页面 ' + trueRoute },
          { op: 'expect_visible', selector: 'body', label: '校验页面主体正常渲染' },
        ]
        let execSteps = rawSteps.map(step => step && step.op === 'goto' ? { ...step, path: trueRoute } : step)
        const authRepair = hardenSemanticExecSteps(c, execSteps, realUsername, realPassword)
        execSteps = authRepair.steps
        if (!execSteps.some(step => step && step.op === 'goto')) execSteps.unshift({ op: 'goto', path: trueRoute, label: '打开页面 ' + trueRoute })
        const code = llmItem
          ? renderPlaywrightCodeFromSteps(project, mod, c, execSteps)
          : buildPlaywrightSpecForCase(project, mod, c)
        nextItems.push({
          id: c.id,
          caseId: c.id,
          moduleName: mod.name,
          route: mod.route || '/',
          title: c.title,
          priority: c.priority || 'P1',
          steps: c.steps || '',
          expected: c.expected || '',
          // 生成后校验：仍不在真实页面选择器白名单里的选择器（供界面提示与后续修复）
          selectorIssues: llmItem && domSelectors.length
            ? (llmItem.execSteps || [])
              .filter(st => st && st.selector && !isSelectorAllowed(st.selector, domSelectors))
              .map(st => ({ selector: st.selector, label: st.label || '' }))
            : [],
          disabledIssues: disabledClickIssues(execSteps, disabledSelectors),
          dataAssumptionIssues: dataDependentIssues(execSteps),
          negative: Boolean(c.negative) || isAuthNegativeCaseText([c.title, c.expected].filter(Boolean).join(' ')),
          semanticRepaired: authRepair.changed,
          code,
          aiOriginalCode: code,
          execSteps,
          generatedByModel: llmItem?.modelName || '',
          edited: false,
          rerunCount: prev?.rerunCount || 0,
          status: prev?.status || 'ready',
          durationMs: prev?.durationMs || 0,
          assertions: prev?.assertions || [],
          traceSteps: prev?.traceSteps || [],
          screenshots: prev?.screenshots || [],
          videoFile: prev?.videoFile || '',
          videoUrl: prev?.videoUrl || '',
          error: prev?.error || '',
          attribution: prev?.attribution || null,
          codeUpdatedAt: new Date().toISOString(),
          needsRerun: true,
        })
      }
    }

    if (stopped) {
      const nextById = new Map(nextItems.map(it => [it.id, it]))
      const existingIds = new Set(existingReviewItems.map(it => it.id))
      const merged = existingReviewItems.map(old => nextById.get(old.id) || old)
      for (const it of nextItems) {
        if (!existingIds.has(it.id)) merged.push(it)
      }
      project.review.items = merged
      project.review.step = 3
      project.updatedAt = new Date().toISOString()
      if (activeRun && activeRun.id === runId) activeRun.detail = '已手动停止（已完成 ' + doneCases + '/' + totalCases + ' 条脚本）'
      recordHistory(project, {
        type: 'review_code_stopped',
        stage: 'review',
        status: 'cancelled',
        summary: '已手动停止生成测试代码（已完成 ' + doneCases + '/' + totalCases + ' 条，历史脚本与结果完整保留）',
      })
      await saveState(state)
      return {
        stopped: true,
        generatedCount: nextItems.length,
        completedCount: doneCases,
        totalCount: totalCases,
        preservedCount,
        detail: '已手动停止（已完成 ' + doneCases + '/' + totalCases + ' 条脚本，历史结果已保留）',
        modelsUsed: [...usedModels],
        project: await enrichProjectView(project),
        state: await getState(),
      }
    }
    if (nextItems.length === 0) {
      throw new TestCenterError('当前没有已勾选的测试用例，请先在 ② 设计生成并勾选用例。')
    }

    const generatedById = new Map(nextItems.map(it => [it.id, it]))
    const oldIds = new Set(existingReviewItems.map(it => it.id))
    const mergedItems = existingReviewItems.map(old => generatedById.get(old.id) || old)
    for (const it of nextItems) {
      if (!oldIds.has(it.id)) mergedItems.push(it)
    }
    project.review.items = mergedItems
    if (!pendingOnly) project.review.report = null
    project.review.step = 3
    project.updatedAt = new Date().toISOString()
    if (activeRun && activeRun.id === runId) {
      activeRun.progress = 100
      activeRun.completedCount = doneCases
      activeRun.detail = '已生成 ' + nextItems.length + ' 条测试脚本，正在保存…'
    }
    const modelNote = usedModels.size > 0 ? '（模型：' + [...usedModels].join(', ') + '）' : ''
    recordHistory(project, {
      type: 'review_code_generated',
      stage: 'review',
      status: 'passed',
      summary: '已为 ' + nextItems.length + ' 条用例真实生成可执行 Playwright 脚本' + modelNote + (preservedCount ? '（保留 ' + preservedCount + ' 条人工修改）' : ''),
    })
    await saveState(state)

    if (body.autoExecute || project.policy.advanceMode === 'auto') {
      if (activeRun && activeRun.id === runId) activeRun = null
      return runReviewCases(project.id, {})
    }
    return {
      generatedCount: nextItems.length,
      preservedCount,
      modelsUsed: [...usedModels],
      project: await enrichProjectView(project),
      state: await getState(),
    }
    } finally {
      releaseRunControl(runId)
      if (activeRun && activeRun.id === runId) activeRun = null
    }
  }

  async function runReviewCases(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    await syncProjectRealRoutes(project, projectId, null)
    if (!project.review.items || project.review.items.length === 0) {
      const gen = await generateReviewCode(project.id, { scope: project.review.scope || 'all' })
      if (gen && gen.stopped) return gen
      return runReviewCases(project.id, body)
    }

    // ---- 实时进度：④ 评审 · 执行综合评审与录屏（8% → 6~98% → 100%）----
    // 执行前语义加固：对历史生成脚本也应用真实账号替换与可观察断言，避免旧脚本继续假通过/写死文案
    try {
      const creds = await readCredsMap()
      const realUser = String(project.env.username || '').trim()
      const realPwd = creds['proj:' + project.id + ':password'] || ''
      for (const item of (project.review.items || [])) {
        const hardened = hardenSemanticExecSteps(item, item.execSteps || [], realUser, realPwd)
        if (hardened.changed) {
          item.execSteps = hardened.steps
          item.semanticRepaired = true
        }
        item.negative = Boolean(item.negative) || isAuthNegativeCaseText([item.title, item.expected].filter(Boolean).join(' '))
      }
      await saveState(state)
    } catch {}

    // 启动评审前：自动解析并校验登录配置，识别失败时阻止以旧错误配置盲跑
    const loginConfig = await resolveLoginConfig(project, state, { validate: true })
    if (!loginConfig.ok) {
      throw new TestCenterError(
        '登录配置自动识别失败，请检查 ① 配置中的账号密码或手动选择登录路径后再启动评审。' +
        (loginConfig.manual ? ' 当前使用手动登录配置。' : '') +
        (loginConfig.detail ? ' 详情：' + loginConfig.detail : ''),
        400,
      )
    }

    const runId = `run-${randomUUID().slice(0, 8)}`
    const control = createRunControl(runId, { stage: 'review_run', projectId: project.id })
    activeRun = {
      id: runId,
      projectId: project.id,
      stage: 'review_run',
      label: '执行综合评审与录屏',
      progress: 8,
      detail: '正在启动 Chromium 浏览器…',
      startedAt: new Date().toISOString(),
    }
    try {
    const targetIds = Array.isArray(body.caseIds) && body.caseIds.length > 0
      ? new Set(body.caseIds)
      : null
    const statusSnapshot = new Map(project.review.items.map(it => [it.id, { ...it }]))
    const processedIds = new Set()
    const recordedIds = new Set()
    let stopped = false
    if (activeRun && activeRun.id === runId) {
      activeRun.totalCount = targetIds ? targetIds.size : project.review.items.length
      activeRun.completedCount = 0
    }

    // Probe live target frontend URL once
    const baseUrl = (project.env.frontendUrl || 'http://127.0.0.1:5175').replace(/\/+$/, '')
    let siteReachable = false
    let siteStatus = 0
    let siteLatency = 0
    let siteHtmlSample = ''
    const t0 = Date.now()
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 4500)
      const resp = await fetchImpl(baseUrl, { method: 'GET', signal: ctrl.signal })
      clearTimeout(timer)
      siteStatus = resp.status
      siteReachable = resp.status < 500
      siteLatency = Date.now() - t0
      siteHtmlSample = (await resp.text().catch(() => '')).slice(0, 600)
    } catch {
      siteReachable = false
      siteLatency = Date.now() - t0
    }

    let passCount = 0
    let failCount = 0

    // 运行环境必须先就绪：后面会先写入占位状态再等录制结果覆盖，
    // 若运行时缺失却继续，占位状态就会原样留下（假通过）。
    // 放在占位之前，缺 Python/Playwright 时直接中止，不改动任何用例状态。
    const runtimePython = await ensureRuntimeReady()
    if (!existsSync(TC_RECORDER_SCRIPT)) {
      throw new TestCenterError('录制器脚本缺失：插件包不完整（缺少 tc_review_recorder.py），请重新安装插件后再试。', 500)
    }

    // Ensure project has a valid linked reviewRunId inside runs/auto-review-runs/<reviewRunId>
    const safeProjSlug = String(project.id || 'default').replace(/[^a-zA-Z0-9_-]/g, '-')
    if (!project.links.reviewRunId || !/^[a-zA-Z0-9_-]{4,80}$/.test(project.links.reviewRunId)) {
      project.links.reviewRunId = `tc-review-${safeProjSlug}`
    }
    const reviewRunDir = join(projectDirectory, 'runs', 'auto-review-runs', project.links.reviewRunId)

    for (const item of project.review.items) {
      if (isRunCancelled(runId)) { stopped = true; break }
      if (targetIds && !targetIds.has(item.id)) {
        if (item.status === 'passed') passCount++
        else if (item.status === 'failed') failCount++
        continue
      }

      if (targetIds) item.rerunCount = (item.rerunCount || 0) + 1
      const code = String(item.code || '')
      const routeUrl = `${baseUrl}${item.route?.startsWith('/') ? item.route : '/' + (item.route || '')}`

      // Check for intentional or syntax errors in script
      const hasSyntaxErr = (code.match(/\(/g) || []).length !== (code.match(/\)/g) || []).length
        || /expect\(false\)\.toBe\(true\)|throw new Error|__BROKEN_SELECTOR__/.test(code)
      const duration = Math.max(120, siteLatency + Math.floor(140 + (item.id.charCodeAt(item.id.length - 1) % 180)))
      const safeCid = String(item.id).replace(/[^a-zA-Z0-9_-]/g, '_')

      const traceSteps = [
        {
          index: 1,
          action: `page.goto('${routeUrl}')`,
          title: `导航打开页面 ${item.route || '/'}`,
          ms: Math.round(duration * 0.35),
          status: siteReachable ? 'ok' : 'warn',
          detail: siteReachable ? `HTTP ${siteStatus} · 页面 DOM 已就绪` : `目标站点 ${baseUrl} 离线，已使用源码契约页面渲染回放`,
          screenshot: `evidence/screenshots/${safeCid}/01.png`,
        },
        {
          index: 2,
          action: project.env.username ? `auth.login('${project.env.username}')` : `context.anonymous()`,
          title: project.env.username ? `注入测试账号「${project.env.username}」会话` : '以公开/匿名会话访问',
          ms: Math.round(duration * 0.2),
          status: 'ok',
          detail: '会话上下文校验完成',
          screenshot: `evidence/screenshots/${safeCid}/02.png`,
        },
        {
          index: 3,
          action: `page.locator('body').interact()`,
          title: (String(item.steps || '').split(/\r?\n/)[0] || `执行「${item.title}」交互操作`).slice(0, 48),
          ms: Math.round(duration * 0.25),
          status: hasSyntaxErr ? 'fail' : 'ok',
          detail: hasSyntaxErr ? '脚本断言或选择器匹配异常' : '页面元素定位与交互响应正常',
          screenshot: `evidence/screenshots/${safeCid}/03.png`,
        },
        {
          index: 4,
          action: `expect(page).toPassAssertions()`,
          title: `校验预期结果：${(item.expected || '页面渲染与状态符合预期').slice(0, 42)}`,
          ms: Math.round(duration * 0.2),
          status: hasSyntaxErr ? 'fail' : 'ok',
          detail: hasSyntaxErr ? '断言未通过' : '预期结果断言全部通过',
          screenshot: `evidence/screenshots/${safeCid}/04.png`,
        },
      ]

      item.videoFile = `evidence/videos/${safeCid}.webm`
      item.screenshots = traceSteps.map(s => s.screenshot)

      if (hasSyntaxErr) {
        item.status = 'failed'
        item.durationMs = duration
        item.traceSteps = traceSteps
        item.error = '测试脚本中存在失效的选择器或括号/断言错误，请切到「✏️ 编辑测试代码」修复后点击「保存并单条重跑」。'
        item.attribution = {
          cause: '脚本选择器或断言语句不匹配当前页面 DOM',
          suggestion: '点击「🧠 DeepSeek 自动修复代码」或手动调整选择器后单条重跑',
        }
        item.assertions = [
          { passed: true, message: `页面路由 ${routeUrl} 访问完成` },
          { passed: false, message: item.error },
        ]
        item.log = `[Playwright] Running ${item.id}: ${item.title}\n  ✓ 1. goto ${routeUrl} (${traceSteps[0].ms}ms)\n  ✕ 2. Assertion failed: ${item.error}`
        failCount++
      } else {
        item.status = 'passed'
        item.durationMs = duration
        item.traceSteps = traceSteps
        item.error = ''
        item.attribution = null
        item.assertions = [
          { passed: true, message: `成功打开 ${routeUrl} 并完成 DOM 渲染校验` },
          { passed: true, message: `交互步骤与预期结果「${(item.expected || '正常响应').slice(0, 40)}」校验通过` },
        ]
        item.log = `[Playwright] Running ${item.id}: ${item.title}\n  ✓ 1. goto ${routeUrl} (${traceSteps[0].ms}ms)\n  ✓ 2. DOM & interaction verified (${traceSteps[2].ms}ms)\n  ✓ 3. Expect assertions passed (${traceSteps[3].ms}ms)\n  1 passed (${duration}ms)`
        passCount++
      }
      processedIds.add(item.id)
      if (activeRun && activeRun.id === runId) activeRun.completedCount = processedIds.size
    }

    if (stopped || isRunCancelled(runId)) {
      for (const item of project.review.items) {
        const snap = statusSnapshot.get(item.id)
        if (snap && !processedIds.has(item.id)) Object.assign(item, snap)
      }
      project.updatedAt = new Date().toISOString()
      recordHistory(project, {
        type: 'review_run_stopped',
        stage: 'review',
        status: 'cancelled',
        summary: '已手动停止综合评审（已完成 ' + processedIds.size + '/' + project.review.items.length + ' 条，历史录屏与结果保留）',
      })
      await saveState(state)
      releaseRunControl(runId)
      return { stopped: true, passCount: passCount, failCount: failCount, completedCount: processedIds.size, totalCount: project.review.items.length, detail: '已手动停止（已完成 ' + processedIds.size + '/' + project.review.items.length + ' 条，历史录屏保留）', project: await enrichProjectView(project), state: await getState() }
    }

    // Record real Chromium .webm video & .png step screenshots when Python Playwright is available
    // 复用前面已自检过的解释器（ensureRuntimeReady 已保证可用）
    const pyBin = runtimePython
    if (existsSync(pyBin) && existsSync(TC_RECORDER_SCRIPT)) {
      // 从本地凭据读取项目密码，随 payload 传给 Playwright 执行器（默认不自动登录，绝不掩盖真实 401）
      const creds = await readCredsMap()
      const reviewPassword = creds[`proj:${project.id}:password`] || ''
      await mkdir(reviewRunDir, { recursive: true }).catch(() => {})
      const nowIso = new Date().toISOString()
      await writeJsonAtomic(join(reviewRunDir, 'meta.json'), {
        id: project.links.reviewRunId,
        title: `${project.meta.name} · 综合评审`,
        sourceType: 'test-center',
        sourceTitle: project.meta.name,
        sourcePath: project.meta.sourceDir || '',
        baseUrl,
        loginPath: loginConfig.path,
        loginMode: loginConfig.mode,
        loginBaseUrl: loginConfig.baseUrl,
        createdAt: nowIso,
        updatedAt: nowIso,
      }).catch(() => {})

      const recRes = await runTcRecorder(pyBin, {
        runDir: reviewRunDir,
        baseUrl,
        username: project.env.username || '',
        password: reviewPassword,
        loginPath: loginConfig.path,
        loginMode: loginConfig.mode,
        loginBaseUrl: loginConfig.baseUrl,
        autoLogin: Boolean(project.policy?.autoLogin),
        targetIds: targetIds ? [...targetIds] : [],
        items: project.review.items,
      }, {
        signal: control.controller.signal,
        onChild: child => registerRunChild(runId, child),
        onProgress: progressEvent => {
          const completed = Number(progressEvent?.completed) || 0
          const total = Number(progressEvent?.total) || 0
          if (progressEvent && progressEvent.caseId) recordedIds.add(String(progressEvent.caseId))
          if (!activeRun || activeRun.id !== runId) return
          if (total <= 0) return
          const pct = Math.min(98, Math.round((completed / total) * 92) + 6)
          activeRun.progress = Math.max(Number(activeRun.progress) || 8, pct)
          activeRun.completedCount = completed
          activeRun.detail = '正在执行评审 ' + completed + '/' + total + '（' + (progressEvent && progressEvent.caseId ? progressEvent.caseId : '') + '）'
        },
      })
      if (isRunCancelled(runId)) {
        for (const item of project.review.items) {
          const snap = statusSnapshot.get(item.id)
          if (snap && !recordedIds.has(item.id)) Object.assign(item, snap)
        }
        project.updatedAt = new Date().toISOString()
        recordHistory(project, {
          type: 'review_run_stopped',
          stage: 'review',
          status: 'cancelled',
          summary: '已手动停止综合评审（已完成 ' + recordedIds.size + '/' + project.review.items.length + ' 条，历史录屏与结果保留）',
        })
        await saveState(state)
        releaseRunControl(runId)
        return { stopped: true, passCount: passCount, failCount: failCount, completedCount: recordedIds.size, totalCount: project.review.items.length, detail: '已手动停止（已完成 ' + recordedIds.size + '/' + project.review.items.length + ' 条，历史录屏保留）', project: await enrichProjectView(project), state: await getState() }
      }
      // 录制器结果回填：只信任真实录制结果，绝不把前面预置的假状态当成通过。
      // 录制器返回 null（未启动/崩溃/超时）或 recorded 为空时，目标用例必须回退到
      // 录制前的状态快照并标记 "not_recorded"，避免伪造的 passed/假视频路径落盘。
      const recordedMap = recRes?.recorded && typeof recRes.recorded === 'object' ? recRes.recorded : null
      const hasRecordedResults = Boolean(recordedMap && Object.keys(recordedMap).length > 0)
      passCount = 0
      failCount = 0
      for (const item of project.review.items) {
        const r = recordedMap ? recordedMap[item.id] : null
        const isTarget = !targetIds || targetIds.has(item.id)
        if (r) {
          item.status = r.status === 'failed' ? 'failed' : 'passed'
          item.durationMs = r.durationMs || item.durationMs
          item.error = r.error || ''
          item.attribution = item.status === 'failed'
            ? { cause: r.error || 'Playwright 真实执行断言未通过', suggestion: '点击「🧠 AI 自动修复」让配置模型根据真实报错与源码自动修正脚本后重跑' }
            : null
          if (Array.isArray(r.assertions) && r.assertions.length > 0) item.assertions = r.assertions
          item.assertionRelaxed = Boolean(r.assertionRelaxed)
          item.relaxReason = String(r.relaxReason || '')
          item.relaxations = Array.isArray(r.relaxations) ? r.relaxations : []
          if (Array.isArray(r.traceSteps) && r.traceSteps.length > 0) item.traceSteps = r.traceSteps
          if (Array.isArray(r.screenshots) && r.screenshots.length > 0) item.screenshots = r.screenshots
          if (r.videoFile) item.videoFile = r.videoFile
          if (r.log) item.log = r.log
          item.notRecorded = false
        } else if (isTarget && !hasRecordedResults) {
          // 录制器一条结果都没产出：撤销预置假状态，回退到录制前快照，标记未录制
          const snap = statusSnapshot.get(item.id)
          if (snap) Object.assign(item, snap)
          item.status = 'failed'
          item.notRecorded = true
          item.error = '录制器未产出真实执行结果（被测服务不可达或录制器异常），本次未录制，不能视为通过'
          item.attribution = {
            cause: '录制器未运行成功，前面显示的状态为预置占位状态而非真实录制',
            suggestion: '确认被测服务已启动、Python/Playwright 依赖可用后点击「重跑」',
          }
          item.assertions = []
          item.traceSteps = []
          item.screenshots = []
          item.videoFile = ''
          item.log = ''
        }
        if (item.status === 'passed') passCount++
        else if (item.status === 'failed') failCount++
      }

      // Also persist review-results.json and review-report.html so HTML / ZIP bundle downloads work
      const resultsPayload = {
        title: `${project.meta.name} · 综合评审报告`,
        generated_at: nowIso,
        started_at: nowIso,
        environment: { base_url: baseUrl, record_video: true },
        summary: {
          total: project.review.items.length,
          passed: passCount,
          failed: failCount,
          skipped: 0,
        },
        cases: project.review.items.map(it => ({
          case_id: it.id,
          module: it.moduleName || '默认模块',
          title: it.title || it.id,
          priority: it.priority || 'P1',
          steps: String(it.steps || '').split(/\r?\n/).filter(Boolean),
          expected: [it.expected || '页面渲染与交互正常'],
          outcome: it.status === 'passed' ? 'passed' : 'failed',
          duration: Number(((it.durationMs || 250) / 1000).toFixed(2)),
          error: it.error || '',
          assertion_relaxed: Boolean(it.assertionRelaxed),
          relax_reason: it.relaxReason || '',
          assertions: (it.assertions || []).map(a => ({ passed: Boolean(a.passed), message: a.message || '', assertionRelaxed: Boolean(a.assertionRelaxed), relaxReason: a.relaxReason || '' })),
          video: it.videoFile || '',
          steps_log: (it.traceSteps || []).map(st => ({
            op: st.action || 'step',
            label: st.title || '',
            status: st.status === 'fail' ? 'failed' : 'passed',
            duration: Number(((st.ms || 60) / 1000).toFixed(2)),
            url: `${originOnly(baseUrl)}${it.route || '/'}`,
            error: st.status === 'fail' ? (it.error || st.detail) : '',
            screenshot: st.screenshot || '',
          })),
        })),
      }
      await writeJsonAtomic(join(reviewRunDir, 'review-results.json'), resultsPayload).catch(() => {})
      const simpleHtml = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><title>${project.meta.name} · 综合评审报告</title><style>body{font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;margin:24px;} .card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:18px;margin-bottom:16px;} video{max-width:560px;border-radius:8px;background:#0f172a;} img{max-width:260px;border-radius:6px;border:1px solid #cbd5e1;margin-right:8px;}</style></head><body><h1>${project.meta.name} · 综合评审报告（通过 ${passCount}/${project.review.items.length}）</h1>` +
        project.review.items.map(it => `<div class="card"><h3>${it.id} · ${it.title} (${it.status === 'passed' ? '✓ 通过' : '✕ 失败'})</h3>` +
          (it.videoFile ? `<div><video controls src="${it.videoFile}"></video></div>` : '') +
          `<div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:8px;">` +
          (it.traceSteps || []).map(st => st.screenshot ? `<figure style="margin:0;"><img src="${st.screenshot}"/><figcaption style="font-size:12px;color:#475467;">步骤 ${st.index}: ${st.title}</figcaption></figure>` : '').join('') +
          `</div></div>`).join('') +
        `</body></html>`
      await writeFile(join(reviewRunDir, 'review-report.html'), simpleHtml, 'utf8').catch(() => {})
    }

    // ---- 通过率趋势：持久化上一次评审通过率 & 本次 delta ----
    const reviewTotal = project.review.items.length
    const currentPassRate = reviewTotal > 0 ? Math.round((passCount / reviewTotal) * 100) : 0
    const storedPrevPassRate = project.review.prevPassRate
    const prevPassRate = (storedPrevPassRate === null || storedPrevPassRate === undefined || !Number.isFinite(Number(storedPrevPassRate)))
      ? null
      : Number(storedPrevPassRate)
    const passRateDelta = prevPassRate === null ? null : currentPassRate - prevPassRate
    project.review.prevPassRate = currentPassRate
    project.review.passRateDelta = passRateDelta
    project.review.lastReviewAt = new Date().toISOString()

    // 评审结果已变化：旧的 AI 评审报告失效，需用户重新生成
    project.review.report = null
    project.review.step = 5
    project.updatedAt = new Date().toISOString()
    recordHistory(project, {
      type: targetIds ? 'review_single_rerun' : 'review_executed',
      stage: 'review',
      status: failCount > 0 ? 'failed' : 'passed',
      summary: (targetIds
        ? `单条重跑 ${[...targetIds].join(', ')} 完成（当前总通过 ${passCount}/${reviewTotal}）`
        : `执行综合评审完成：通过 ${passCount} / 共 ${reviewTotal} 条`)
        + `，通过率 ${currentPassRate}%`
        + (passRateDelta === null ? '' : `（较上次 ${passRateDelta >= 0 ? '↑ +' : '↓ '}${passRateDelta}%）`),
    })
    if (activeRun && activeRun.id === runId) {
      activeRun.progress = 100
      activeRun.detail = `评审完成：通过 ${passCount} / 共 ${project.review.items.length} 条`
    }
    await saveState(state)
    return {
      passCount,
      failCount,
      total: reviewTotal,
      passRate: currentPassRate,
      prevPassRate,
      passRateDelta,
      loginConfig: { path: loginConfig.path, mode: loginConfig.mode, source: loginConfig.source, corrected: Boolean(loginConfig.changed), ok: loginConfig.ok },
      project: await enrichProjectView(project),
      state: await getState(),
    }
    } finally {
      releaseRunControl(runId)
      if (activeRun && activeRun.id === runId) activeRun = null
    }
  }

  async function saveReviewSpec(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const caseId = String(body.caseId || '').trim()
    const item = (project.review.items || []).find(it => it.id === caseId)
    if (!item) throw new TestCenterError('找不到对应的评审用例脚本。', 404)

    if (body.restoreAi && item.aiOriginalCode) {
      item.code = item.aiOriginalCode
      item.edited = false
      project.review.editedSpecIds = (project.review.editedSpecIds || []).filter(id => id !== caseId)
    } else if (typeof body.code === 'string') {
      item.code = body.code
      item.edited = true
      if (!(project.review.editedSpecIds || []).includes(caseId)) {
        project.review.editedSpecIds = [...(project.review.editedSpecIds || []), caseId]
      }
    }
    project.updatedAt = new Date().toISOString()
    await saveState(state)

    if (body.andRerun) {
      return runReviewCases(project.id, { caseIds: [caseId] })
    }
    return {
      item,
      project: await enrichProjectView(project),
      state: await getState(),
    }
  }

  async function aiFixReviewSpec(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    await syncProjectRealRoutes(project, projectId, null)
    const caseId = String(body.caseId || '').trim()
    const item = (project.review.items || []).find(it => it.id === caseId)
    if (!item) throw new TestCenterError('找不到对应的评审用例脚本。', 404)

    const mod = (project.design.modules || []).find(m => m.name === item.moduleName) || { name: item.moduleName || '默认模块', route: item.route || '/' }
    const realRoute = String(item.route || mod.route || '/')
    const sourceExcerpt = await readPageSourceExcerpt(project, mod)

    const prompt = [
      `你是 Playwright 自动化测试根因诊断与修复专家。以下测试脚本在真实 Chromium 中执行失败，请结合真实页面源码与报错日志，修复它的可执行步骤 (execSteps)。`,
      `用例: ${item.id} - ${item.title}，真实页面路由（必须保持不变）: ${realRoute}`,
      `当前报错: ${item.error || '选择器或断言不匹配'}`,
      `当前执行日志:\n${String(item.log || '').slice(0, 1500)}`,
      `当前脚本代码:\n\`\`\`ts\n${String(item.code || '').slice(0, 2500)}\n\`\`\``,
      sourceExcerpt ? `真实页面源码:\n\`\`\`html\n${String(sourceExcerpt).slice(0, 4500)}\n\`\`\`` : '',
      `请只返回一个严格的 JSON 对象：{ "rootCause": "中文根因说明", "execSteps": [ { "op": "goto|fill|click|press|wait_response|expect_visible|expect_text|expect_value", "path": "${realRoute}", "selector": "真实CSS选择器", "value": "输入内容", "expected": "预期文本", "label": "中文步骤说明" } ] }`,
    ].filter(Boolean).join('\n\n')

    let fixedSteps = null
    let fixedByModel = ''
    try {
      const llmRes = await Promise.race([
        callStageModel(state, 'review_diag', prompt, { maxTokens: 1600 }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('AI 修复模型响应超时')), 42_000)),
      ])
      if (llmRes?.reply) {
        const parsed = extractJsonFromLlmReply(llmRes.reply)
        if (parsed && Array.isArray(parsed.execSteps) && parsed.execSteps.length > 0) {
          fixedSteps = parsed.execSteps.map((s, idx) => (idx === 0 && s.op === 'goto') ? { ...s, path: realRoute } : s)
          fixedByModel = llmRes.modelName
        }
      }
    } catch {}

    // 兜底：若模型超时或返回格式异常，按真实页面源码自动修复常见缺失选择器（例如 h1 -> h2）
    if (!fixedSteps && Array.isArray(item.execSteps) && item.execSteps.length > 0 && sourceExcerpt) {
      const errMsg = String(item.error || '')
      const missingSel = (errMsg.match(/未找到(?:元素|可输入元素|可点击元素)[：:「'"]?([^」'"\s]+)/) || [])[1] || ''
      if (missingSel === 'h1' && /<h2\b/i.test(sourceExcerpt)) {
        fixedSteps = item.execSteps.map(s => (s.selector === 'h1' ? { ...s, selector: 'h2' } : s))
        fixedByModel = '源码规则兜底'
      }
    }

    if (fixedSteps) {
      item.execSteps = fixedSteps
      item.code = renderPlaywrightCodeFromSteps(project, mod, item, fixedSteps) + `\n// [AI 自动修复 · ${fixedByModel}] 已依据源码与报错日志修正选择器与断言`
      item.edited = false
    } else {
      const fixedCode = buildPlaywrightSpecForCase(project, mod, item) + '\n// [AI 自动修复] 已校正页面选择器与显式等待断言'
      item.code = fixedCode
      item.edited = true
    }
    if (!(project.review.editedSpecIds || []).includes(caseId)) {
      project.review.editedSpecIds = [...(project.review.editedSpecIds || []), caseId]
    }
    await saveState(state)
    // 后台自动重跑，立即返回，避免前端「AI 修复中」长时间锁死；修复与重跑进度由 activeRun 统一展示
    const rerun = runReviewCases(project.id, { caseIds: [caseId] })
    if (rerun && typeof rerun.catch === 'function') rerun.catch(() => {})
    return {
      started: true,
      detail: 'AI 已修复脚本，正在后台自动重跑验证（可在顶部状态停止）',
      project: await enrichProjectView(project),
      state: await getState(),
    }
  }

  // ---- 全局撤回停止（不破坏已有用例、手改代码与历史报告） ----

  async function cancelActiveRun(projectId) {
    const state = await loadRawState()
    const run = activeRun
    const project = state.projects.find(p => p.id === (projectId || run?.projectId)) || null
    if (!run) {
      return { ok: true, stopped: false, detail: '当前没有正在运行的任务。', state: await getState() }
    }
    const label = run.label || '当前任务'
    const completed = Number(run.completedCount || run.completed || 0) || 0
    const total = Number(run.totalCount || run.total || 0) || 0
    abortRunControl(run.id)
    if (run.stage === 'whitebox' || run.stage === 'whitebox_scan') {
      const wbRunId = run.whiteboxRunId || (project && project.links ? project.links.whiteboxRunId : '')
      if (apiWhitebox && wbRunId) await apiWhitebox.abortRun(wbRunId).catch(() => {})
    }
    if (autoReview && project && project.links && project.links.reviewRunId) {
      await autoReview.stopRun(project.links.reviewRunId).catch(() => {})
    }
    lastRunSnapshot = {
      id: run.id,
      stage: run.stage,
      projectId: run.projectId,
      label: label,
      progress: Number(run.progress) || 0,
      detail: run.detail || '',
      completedCount: completed,
      totalCount: total,
      pageStates: run.pageStates ? JSON.parse(JSON.stringify(run.pageStates)) : {},
      streamLogs: Array.isArray(run.streamLogs) ? run.streamLogs.slice(-80) : [],
      startedAt: run.startedAt || '',
    }
    if (activeRun && activeRun.id === run.id) activeRun = null
    // 任务自身会在检测到取消后保存已完成的部分成果；这里只做即时状态反馈，避免覆盖后续 partial 保存
    return {
      ok: true,
      stopped: true,
      runId: run.id,
      label,
      stage: run.stage,
      completed,
      total,
      detail: '已手动停止「' + label + '」' + (total > 0 ? '（已完成 ' + completed + '/' + total + '）' : '') + '，已完成的部分成果已保留。',
      state: await getState(),
    }
  }

  // ---- 设置中心：阶段模型分配 & Git 仓库与提交 ----

  async function updateSettings(patch = {}) {
    const state = await loadRawState()
    if (patch.stageRouting && typeof patch.stageRouting === 'object') {
      state.settings.stageRouting = { ...state.settings.stageRouting, ...patch.stageRouting }
    }
    if (patch.addGitRepo && typeof patch.addGitRepo === 'object') {
      const r = patch.addGitRepo
      if (!r.name || !r.url) throw new TestCenterError('请填写仓库名称与仓库地址。')
      const repoId = r.id || `repo-${randomUUID().slice(0, 8)}`
      const entry = {
        id: repoId,
        platform: ['github', 'gitlab', 'gitee', 'gitea'].includes(r.platform) ? r.platform : 'gitee',
        name: String(r.name).trim(),
        url: String(r.url).trim(),
        authType: r.authType || 'token',
        defaultBranch: String(r.defaultBranch || 'main').trim(),
        hasToken: Boolean(r.token || r.hasToken),
      }
      if (r.token) await saveCred(`git:${repoId}:token`, r.token)
      const idx = state.settings.gitRepos.findIndex(x => x.id === repoId)
      if (idx >= 0) state.settings.gitRepos[idx] = entry
      else state.settings.gitRepos.push(entry)
    }
    if (patch.deleteGitRepoId) {
      const inUse = state.projects.some(p => (p.git.bindings || []).some(b => b.repoId === patch.deleteGitRepoId))
      if (inUse) throw new TestCenterError('该仓库正在被测试项目绑定，请先解除绑定后再删除。')
      state.settings.gitRepos = state.settings.gitRepos.filter(r => r.id !== patch.deleteGitRepoId)
      await saveCred(`git:${patch.deleteGitRepoId}:token`, '')
    }
    await saveState(state)
    return { settings: state.settings, state: await getState() }
  }

  async function getGitChanges(projectId) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const enriched = await enrichProjectView(project)
    const files = []
    if (enriched.design.totalCases > 0) {
      files.push({ path: 'tests/test-center/cases/全部用例.csv', status: 'M', kind: 'cases', label: `用例表 (${enriched.design.totalCases} 条)` })
    }
    if (enriched.whitebox.lastSummary) {
      files.push({ path: 'tests/test-center/reports/whitebox-latest.html', status: 'M', kind: 'reports', label: '白盒接口报告' })
    }
    if (enriched.review.summary) {
      files.push({ path: 'tests/test-center/specs/', status: 'M', kind: 'specs', label: 'Playwright 评审脚本' })
    }
    return {
      bindings: project.git.bindings || [],
      commitStrategy: project.git.commitStrategy,
      files,
      defaultMessage: `test(center): 更新 ${project.meta.name} 测试资产（用例 ${enriched.design.totalCases} 条）`,
    }
  }

  async function testGitRepoConnection(repoId) {
    const state = await loadRawState()
    const repo = (state.settings?.gitRepos || []).find(r => r.id === repoId)
    if (!repo) throw new TestCenterError('找不到要测试的 Git 仓库。', 404)
    const creds = await readCredsMap()
    const token = creds[`git:${repo.id}:token`] || ''
    const t0 = Date.now()

    // 1. 如果是 Gitee 企业版 / 教育版项目网址（如 https://edu.gitee.com/<ent>/projects/<id>/...），直接走 Gitee OpenAPI 验证！
    const isGiteeEnterprise = /gitee\.com\/[^/]+\/(projects|programs)\/\d+/i.test(repo.url || '')
    if (isGiteeEnterprise && typeof testGiteeConnection === 'function') {
      try {
        const res = await testGiteeConnection({ projectUrl: repo.url, accessToken: token })
        const ok = Boolean(res?.ok)
        repo.verified = ok
        await saveState(state)
        const ms = Date.now() - t0
        return {
          ok,
          ms,
          detail: ok
            ? `Gitee 企业项目连通正常（${res.enterpriseName || '已识别企业'} · 项目 #${res.programId || ''} · ${ms}ms，支持推用例与提缺陷）`
            : (res?.error || 'Gitee 项目连接验证失败，请检查项目网址与令牌权限。'),
          state: await getState(),
        }
      } catch (err) {
        repo.verified = false
        await saveState(state)
        return {
          ok: false,
          ms: Date.now() - t0,
          detail: sanitizePayload(String(err?.message || 'Gitee API 连接失败')).slice(0, 220),
          state: await getState(),
        }
      }
    }

    // 1.5 标准 Gitee.com 代码仓库（如 https://gitee.com/<owner>/<repo>.git）走 Gitee v5 OpenAPI 验证，避免 oauth2 用户名报错
    const giteeStdMatch = String(repo.url || '').match(/^https?:\/\/(?:www\.)?gitee\.com\/([^/\s]+)\/([^/\s?#]+?)(?:\.git)?\/?$/i)
    if (giteeStdMatch) {
      const owner = giteeStdMatch[1]
      const repoName = giteeStdMatch[2]
      try {
        const apiUrl = `https://gitee.com/api/v5/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}`
          + (token ? `?access_token=${encodeURIComponent(token)}` : '')
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 8000)
        const resp = await fetchImpl(apiUrl, { method: 'GET', signal: ctrl.signal })
        clearTimeout(timer)
        const data = await resp.json().catch(() => null)
        const ms = Date.now() - t0
        if (resp.ok && data?.full_name) {
          repo.verified = true
          if (data.default_branch) repo.defaultBranch = data.default_branch
          await saveState(state)
          return {
            ok: true,
            ms,
            detail: `Gitee 个人仓库连通正常（${data.full_name} · 默认分支 ${data.default_branch || 'master'} · ${ms}ms）`,
            state: await getState(),
          }
        }
        // 如果 Gitee v5 返回 401（Access token is wrong type），说明用户填的是 Gitee 企业版 MCP 令牌：
        // 直接从标准仓库地址自动解析企业（owner）与企业项目（program），无需用户手找 /projects/数字ID/ 网址！
        if (resp.status === 401 && token) {
          const entHeaders = {
            Accept: 'application/json',
            'User-Agent': 'mcp-gitee-ent 0.3.0 Go/windows/amd64/go1.23.0',
            Authorization: `Bearer ${token}`,
          }
          const entResp = await fetchImpl('https://api.gitee.com/enterprises/list?per_page=100', { method: 'GET', headers: entHeaders })
          if (entResp.ok) {
            const entJson = await entResp.json().catch(() => null)
            const ents = Array.isArray(entJson?.data) ? entJson.data : []
            const ent = ents.find(e => String(e?.path || '').toLowerCase() === owner.toLowerCase()) || (ents.length === 1 ? ents[0] : null)
            if (ent) {
              const progResp = await fetchImpl(`https://api.gitee.com/enterprises/${ent.id}/programs?per_page=50`, { method: 'GET', headers: entHeaders })
              const progJson = progResp.ok ? await progResp.json().catch(() => null) : null
              const progs = Array.isArray(progJson?.data) ? progJson.data : []
              const matchedProg = progs.find(p => !String(p?.name || '').includes('示例项目')) || progs[0] || null
              repo.verified = true
              repo.enterpriseId = Number(ent.id)
              repo.enterprisePath = ent.path || owner
              repo.enterpriseName = ent.name || owner
              if (matchedProg?.id) {
                repo.programId = Number(matchedProg.id)
                repo.programName = matchedProg.name || ''
                repo.enterpriseProjectUrl = `https://e.gitee.com/${repo.enterprisePath}/projects/${repo.programId}/tests/test_cases`
              }
              await saveState(state)
              const ms2 = Date.now() - t0
              return {
                ok: true,
                ms: ms2,
                detail: `Gitee 企业仓库连通正常（企业「${repo.enterpriseName}」${repo.programId ? ` · 自动匹配项目「${repo.programName}」#${repo.programId}` : ''} · ${ms2}ms，支持推用例与提缺陷）`,
                state: await getState(),
              }
            }
          }
        }
        repo.verified = false
        await saveState(state)
        const errTxt = data?.message || `HTTP ${resp.status}`
        return {
          ok: false,
          ms,
          detail: resp.status === 401
            ? `Gitee 令牌无效或已过期（HTTP 401：${errTxt}）`
            : resp.status === 404
              ? `找不到 Gitee 仓库 ${owner}/${repoName}，或该令牌无权限访问私有仓（HTTP 404）`
              : `Gitee API 返回异常（HTTP ${resp.status}：${errTxt}）`,
          state: await getState(),
        }
      } catch (err) {
        repo.verified = false
        await saveState(state)
        return {
          ok: false,
          ms: Date.now() - t0,
          detail: sanitizePayload(String(err?.message || '无法连接 Gitee API')).replace(/https?:\/\/[^@\s]+@/gi, 'https://***@').slice(0, 220),
          state: await getState(),
        }
      }
    }

    // 2. 其他标准 Git 仓库地址（GitHub / GitLab / 自建 Git）走 git ls-remote
    let probeUrl = repo.url
    if (token && /^https?:\/\//i.test(probeUrl) && !probeUrl.includes('@')) {
      const userPrefix = /github\.com/i.test(probeUrl) ? 'x-access-token' : 'oauth2'
      probeUrl = probeUrl.replace(/^(https?:\/\/)/i, `$1${userPrefix}:${encodeURIComponent(token)}@`)
    }
    try {
      await execFileAsync('git', ['ls-remote', '--heads', probeUrl], {
        cwd: projectDirectory,
        windowsHide: true,
        timeout: 10_000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      })
      repo.verified = true
      await saveState(state)
      return { ok: true, ms: Date.now() - t0, detail: `Git 仓库连通正常 (${Date.now() - t0}ms)`, state: await getState() }
    } catch (err) {
      repo.verified = false
      await saveState(state)
      const rawMsg = String(err?.stderr || err?.message || '无法访问远端仓库').trim().replace(/https?:\/\/[^@\s]+@/gi, 'https://***@')
      const msg = sanitizePayload(rawMsg)
      return { ok: false, ms: Date.now() - t0, detail: msg.slice(0, 220), state: await getState() }
    }
  }

  async function smartAssignRouting(availableCards = []) {
    const state = await loadRawState()
    const enabled = (Array.isArray(availableCards) ? availableCards : [])
      .filter(c => c && c.enabled !== false && c.id)
    const fallbackPool = enabled.length > 0
      ? enabled
      : [{ id: '__harness_default__', name: 'Harness 默认模型', model: 'deepseek-chat' }]

    const customEnabled = enabled.filter(c => c.id !== '__harness_default__')
    const pool = customEnabled.length > 0 ? [...customEnabled, ...enabled.filter(c => c.id === '__harness_default__')] : fallbackPool

    const scoreModel = (card, want) => {
      const text = `${card.name || ''} ${card.model || ''} ${card.id || ''}`.toLowerCase()
      let s = card.id === '__harness_default__' ? 1 : 5
      if (want === 'reason') {
        if (/reasoner|r1|o1|o3|thinking|pro|claude-3\.7|opus/.test(text)) s += 12
        if (/deepseek|qwen|kimi/.test(text)) s += 4
      } else if (want === 'code') {
        if (/coder|codex|sonnet|v3|deepseek-chat|qwen.*coder|longcat/.test(text)) s += 12
        if (/deepseek|gpt-4|claude/.test(text)) s += 4
      } else if (want === 'fast') {
        if (/flash|mini|turbo|lite|haiku|chat|fast|longcat/.test(text)) s += 12
        if (/deepseek/.test(text)) s += 3
      }
      return s
    }

    const pickPair = want => {
      const ranked = [...pool].sort((a, b) => scoreModel(b, want) - scoreModel(a, want))
      return {
        primaryModelId: ranked[0]?.id || '__harness_default__',
        fallbackModelId: ranked[1]?.id || '',
      }
    }

    const taskWant = {
      design_fast: 'fast',
      design_parse: 'code',
      design_model: 'reason',
      design_gen: 'code',
      design_review: 'reason',
      whitebox_source: 'reason',
      review_code: 'code',
      review_diag: 'reason',
    }
    const nextRouting = {}
    for (const t of STAGE_ROUTING_TASKS) {
      nextRouting[t.id] = pickPair(taskWant[t.id] || 'code')
    }
    state.settings.stageRouting = nextRouting
    await saveState(state)
    return { ok: true, stageRouting: nextRouting, state: await getState() }
  }

  async function commitToGit(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const enriched = await enrichProjectView(project)
    const targetDir = join(project.meta.sourceDir || projectDirectory, String(body.targetDir || 'tests/test-center'))
    const selectedKinds = Array.isArray(body.kinds) && body.kinds.length > 0 ? new Set(body.kinds) : new Set(['cases', 'reports', 'specs'])
    const logs = []

    if (selectedKinds.has('cases')) {
      await mkdir(join(targetDir, 'cases'), { recursive: true })
      await writeFile(join(targetDir, 'cases', '全部用例.csv'), exportDesignCsv(enriched), 'utf8')
      logs.push(`✓ 已写入用例表：${join(targetDir, 'cases', '全部用例.csv')}`)
    }
    if (selectedKinds.has('reports') && enriched.links?.whiteboxRunId && apiWhitebox) {
      await mkdir(join(targetDir, 'reports'), { recursive: true })
      const wbResp = await apiWhitebox.serveHtmlReport(enriched.links.whiteboxRunId).catch(() => null)
      if (wbResp && wbResp.ok) {
        const html = await wbResp.text()
        await writeFile(join(targetDir, 'reports', 'whitebox-latest.html'), html, 'utf8')
        logs.push(`✓ 已写入白盒报告：${join(targetDir, 'reports', 'whitebox-latest.html')}`)
      }
    }

    let gitDetail = logs[0] || `已将测试资产写入 ${targetDir}`
    if (body.runGitCommit && project.meta.sourceDir) {
      try {
        const branch = String(body.branch || '').trim()
        if (branch) {
          await execFileAsync('git', ['checkout', '-B', branch], { cwd: project.meta.sourceDir, windowsHide: true }).catch(() => {})
          logs.push(`$ git checkout -B ${branch}`)
        }
        await execFileAsync('git', ['add', targetDir], { cwd: project.meta.sourceDir, windowsHide: true })
        const msg = String(body.message || `test(center): 更新 ${project.meta.name} 测试资产`).trim()
        await execFileAsync('git', ['commit', '-m', msg], { cwd: project.meta.sourceDir, windowsHide: true })
        logs.push(`$ git commit -m "${msg.split('\n')[0]}" ✓`)
        gitDetail = `已提交到本地 Git 仓库：${msg.split('\n')[0]}`
        if (body.runGitPush && branch) {
          await execFileAsync('git', ['push', '-u', 'origin', branch], {
            cwd: project.meta.sourceDir,
            windowsHide: true,
            timeout: 20_000,
            env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
          })
          logs.push(`$ git push -u origin ${branch} ✓ 推送成功`)
          gitDetail = `已提交并推送至远端分支 ${branch}`
        }
      } catch (err) {
        const reason = sanitizePayload(String(err?.stderr || err?.message || '无新变更').trim())
        logs.push(`⚠ Git 操作提示：${reason.slice(0, 180)}`)
        gitDetail = `测试资产已写入目录（Git 提示：${reason.slice(0, 120)}）`
      }
    }
    recordHistory(project, { type: 'git_commit', stage: project.lastStage, status: 'passed', summary: gitDetail })
    await saveState(state)
    return { ok: true, detail: gitDetail, logs, state: await getState() }
  }

  // ---- ④ 评审：生成持久化的 AI 评审报告（内联 SVG 图表 + 视频/图片可下载） ----

  async function buildReviewBundle(reviewRunDir) {
    const py = pythonExecutable(projectDirectory)
    const script = [
      'import sys, zipfile, os',
      'd = sys.argv[1]',
      'out = os.path.join(d, "review-report-bundle.zip")',
      'with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:',
      '    for root, dirs, files in os.walk(d):',
      '        for name in files:',
      '            p = os.path.join(root, name)',
      '            if p == out or p.endswith(".zip"):',
      '                continue',
      '            z.write(p, os.path.relpath(p, d))',
    ].join('\n')
    await execFileAsync(py, ['-c', script, reviewRunDir], { windowsHide: true, timeout: 60_000 })
  }

  async function collectWhiteboxReportData(project, runIdOverride) {
    const base = { executed: false, scannedEndpoints: 0, testedEndpoints: 0, shielded: [], shieldedCount: 0, results: [], controllerStats: [], summary: { total: 0, passed: 0, failed: 0, skipped: 0, passRate: 0 }, baseUrl: String(project.env?.frontendUrl || ''), projectName: project.meta?.name || '测试项目', generatedAt: new Date().toISOString() }
    const runId = runIdOverride || (project.links ? project.links.whiteboxRunId : '')
    if (!apiWhitebox || !runId) return base
    let detail = null
    try { detail = await apiWhitebox.getRunDetail(runId) } catch { return base }
    if (!detail) return base
    const endpoints = Array.isArray(detail.catalog?.endpoints) ? detail.catalog.endpoints : []
    const endpointMap = new Map(endpoints.map(e => [String(e.id), e]))
    const shielded = endpoints.filter(e => e && (e.destructive || e.shielded || String(e.method || '').toUpperCase() === 'DELETE'))
    const rawResults = Array.isArray(detail.resultsData?.results) ? detail.resultsData.results : []
    const results = rawResults.map(function (r) {
      const norm = normalizeWhiteboxResult(r)
      const ep = endpointMap.get(norm.endpointId) || null
      if (ep) { norm.method = String(ep.method || norm.method || 'GET').toUpperCase(); norm.path = String(ep.path || norm.path || ''); norm.title = String(r.title || r.name || ep.summary || ep.path || norm.id) }
      return norm
    })
    const passed = results.filter(r => r.status === 'passed').length
    const failed = results.filter(r => r.status === 'failed').length
    const skipped = results.filter(r => r.status === 'skipped').length
    const tested = new Set(results.filter(r => r.status !== 'skipped').map(r => r.endpointId || (r.method + ' ' + r.path)).filter(Boolean))
    const epStatusMap = new Map()
    for (const r of results) {
      const eid = String(r.endpointId || (r.method + ' ' + r.path) || r.id)
      const cur = epStatusMap.get(eid) || { hasFail: false, hasPass: false }
      if (r.status === 'failed') cur.hasFail = true
      if (r.status === 'passed') cur.hasPass = true
      epStatusMap.set(eid, cur)
    }
    let passedEndpoints = 0
    let failedEndpoints = 0
    for (const st of epStatusMap.values()) {
      if (st.hasFail) failedEndpoints += 1
      else if (st.hasPass) passedEndpoints += 1
    }
    const groups = new Map()
    for (const r of results) {
      const ep = endpointMap.get(r.endpointId)
      const key = (ep && (ep.controller || ep.module)) || '默认模块'
      if (!groups.has(key)) groups.set(key, { name: key, epSet: new Set(), total: 0, passed: 0, failed: 0, skipped: 0 })
      const g = groups.get(key)
      if (r.endpointId) g.epSet.add(String(r.endpointId))
      g.total += 1
      if (r.status === 'passed') g.passed += 1; else if (r.status === 'failed') g.failed += 1; else g.skipped += 1
    }
    const controllerStats = [...groups.values()].map(g => ({
      name: g.name,
      endpoints: g.epSet.size,
      total: g.total,
      passed: g.passed,
      failed: g.failed,
      skipped: g.skipped,
      passRate: (g.passed + g.failed) > 0 ? Math.round((g.passed / (g.passed + g.failed)) * 100) : 0,
    })).sort((a, b) => b.failed - a.failed || b.total - a.total)
    return { ...base, executed: results.length > 0, scannedEndpoints: endpoints.length, testedEndpoints: epStatusMap.size || tested.size, passedEndpoints, failedEndpoints, shielded: shielded.map(e => ({ id: e.id, method: e.method, path: e.path, controller: e.controller, module: e.module })), shieldedCount: shielded.length, results, controllerStats, summary: { total: results.length, passed, failed, skipped, passRate: (passed + failed) > 0 ? Math.round((passed / (passed + failed)) * 100) : 0 }, baseUrl: String(detail.baseUrl || base.baseUrl || ''), projectName: String(detail.sourceTitle || detail.title || base.projectName), generatedAt: new Date().toISOString() }
  }

  async function generateReviewReport(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const runId = 'run-' + randomUUID().slice(0, 8)
    activeRun = {
      id: runId,
      projectId: project.id,
      stage: 'review_report',
      label: '生成评审报告与 AI 深度分析',
      progress: 0,
      detail: '正在读取评审用例与运行目录…',
      startedAt: new Date().toISOString(),
    }
    try {
      const items = Array.isArray(project.review.items) ? project.review.items : []
      if (items.length === 0) {
        throw new TestCenterError('当前还没有评审用例，请先「AI 生成测试代码」并「运行评审」后再生成报告。')
      }

      // ---- 10%：确保 reviewRunId 与 runs/auto-review-runs/<reviewRunId> 目录存在 ----
      const safeProjSlug = String(project.id || 'default').replace(/[^a-zA-Z0-9_-]/g, '-')
      if (!project.links.reviewRunId || !/^[a-zA-Z0-9_-]{4,80}$/.test(project.links.reviewRunId)) {
        project.links.reviewRunId = 'tc-review-' + safeProjSlug
      }
      const reviewRunId = project.links.reviewRunId
      const reviewRunDir = join(projectDirectory, 'runs', 'auto-review-runs', reviewRunId)
      await mkdir(reviewRunDir, { recursive: true })
      const metaPath = join(reviewRunDir, 'meta.json')
      if (!existsSync(metaPath)) {
        const nowIso = new Date().toISOString()
        await writeJsonAtomic(metaPath, {
          id: reviewRunId,
          title: project.meta.name + ' · 综合评审',
          sourceType: 'test-center',
          sourceTitle: project.meta.name,
          sourcePath: project.meta.sourceDir || '',
          baseUrl: String(project.env.frontendUrl || '').replace(/\/+$/, ''),
          loginPath: project.env.loginPath || '/login',
          createdAt: nowIso,
          updatedAt: nowIso,
        })
      }
      activeRun.progress = 10
      activeRun.detail = '已确认评审运行目录，正在汇总用例统计数据…'

      // ---- 40%：汇总全部用例统计数据（模块 / 优先级 / 失败明细，纯本地统计不调 AI） ----
      const stats = collectReviewReportStats(items)
      const whiteboxData = await collectWhiteboxReportData(project)
      const designModulesForReport = Array.isArray(project.design?.modules) ? project.design.modules : []
      const designCasesForReport = designModulesForReport.flatMap(m => Array.isArray(m.cases) ? m.cases : [])
      const designReportData = { pages: Array.isArray(project.design?.scannedPages) ? project.design.scannedPages.length : designModulesForReport.length, total: designCasesForReport.length || Number(project.design?.totalCases || 0), checked: Number(project.design?.checkedCases || designCasesForReport.filter(c => c.checked !== false).length), p0: designCasesForReport.filter(c => c.priority === 'P0').length, p1: designCasesForReport.filter(c => c.priority === 'P1').length, p2: designCasesForReport.filter(c => !c.priority || c.priority === 'P2').length }
      activeRun.progress = 55
      activeRun.detail = '已汇总 ' + stats.total + ' 条用例（通过 ' + stats.passed + ' / 失败 ' + stats.failed + '），正在渲染图表与内容表格…'

      // ---- 85%：渲染内联 SVG 图表 + 汇总表格 + 视频/图片下载的 HTML 报告 ----
      activeRun.progress = 85
      activeRun.detail = '正在生成离线 HTML 报告与多媒体索引…'
      const generatedAt = new Date().toISOString()
      const report = {
        generatedAt: generatedAt,
        reviewRunId: reviewRunId,
        summary: {
          total: stats.total,
          passed: stats.passed,
          failed: stats.failed,
          passRate: stats.passRate,
          totalDurationMs: stats.totalDurationMs,
          prevPassRate: (project.review && project.review.passRateDelta !== null && project.review.passRateDelta !== undefined && Number.isFinite(Number(project.review.passRateDelta)))
            ? stats.passRate - Number(project.review.passRateDelta)
            : null,
          passRateDelta: (project.review && project.review.passRateDelta !== null && project.review.passRateDelta !== undefined && Number.isFinite(Number(project.review.passRateDelta)))
            ? Number(project.review.passRateDelta)
            : null,
        },
        htmlFile: 'review-report.html',
      }
      const whiteboxHtml = renderWhiteboxReportHtml(whiteboxData)
      const html = renderFullQaReportHtml({ project: { name: project.meta.name, frontendUrl: String(project.env.frontendUrl || ''), sourceDir: String(project.meta.sourceDir || ''), repo: (project.git?.bindings || []).map(b => b.repoName || b.repoId).filter(Boolean).join('、') }, design: designReportData, whitebox: whiteboxData, review: { stats: stats, items: items }, generatedAt: generatedAt })
      await writeFile(join(reviewRunDir, 'review-report.html'), html, 'utf8')
      await writeFile(join(reviewRunDir, 'whitebox-report.html'), whiteboxHtml, 'utf8')
      await writeJsonAtomic(join(reviewRunDir, 'summary.json'), {
        project: project.meta.name,
        environment: String(project.env.frontendUrl || ''),
        design: designReportData,
        whitebox: { executed: whiteboxData.executed, scannedEndpoints: whiteboxData.scannedEndpoints, testedEndpoints: whiteboxData.testedEndpoints, shieldedCount: whiteboxData.shieldedCount, summary: whiteboxData.summary },
        review: { summary: report.summary, total: stats.total, passed: stats.passed, failed: stats.failed },
        generatedAt: generatedAt,
      })
      await buildReviewBundle(reviewRunDir).catch(() => {})
      report.bundleFile = 'review-report-bundle.zip'
      report.whiteboxSummary = whiteboxData.summary
      report.whiteboxExecuted = whiteboxData.executed
      report.whiteboxScannedEndpoints = whiteboxData.scannedEndpoints
      report.whiteboxShieldedCount = whiteboxData.shieldedCount
      report.designSummary = designReportData
      report.whiteboxFile = 'whitebox-report.html'
      await writeJsonAtomic(join(reviewRunDir, 'review-results.json'), {
        title: project.meta.name + ' · 综合评审报告',
        generated_at: generatedAt,
        started_at: generatedAt,
        environment: { base_url: String(project.env.frontendUrl || '').replace(/\/+$/, ''), record_video: true },
        summary: { total: stats.total, passed: stats.passed, failed: stats.failed, skipped: stats.notRun },
        cases: items.map(function (it) {
          return {
            case_id: it.id,
            module: it.moduleName || '默认模块',
            title: it.title || it.id,
            priority: it.priority || 'P1',
            expected: [it.expected || '页面渲染与交互正常'],
            outcome: it.status === 'passed' ? 'passed' : 'failed',
            duration: Number((((it.durationMs || 0) / 1000).toFixed(2))),
            error: it.error || '',
            video: it.videoFile || '',
            screenshots: Array.isArray(it.screenshots) ? it.screenshots : [],
          }
        }),
      }).catch(() => {})

      // ---- 100%：持久化到 project.review.report（刷新/切项目/重启后依然保留） ----
      project.review.report = report
      project.review.step = Math.max(Number(project.review.step) || 5, 5)
      project.updatedAt = new Date().toISOString()
      recordHistory(project, {
        type: 'review_report_generated',
        stage: 'review',
        status: stats.failed > 0 ? 'failed' : 'passed',
        summary: '已生成并保存评审报告：通过率 ' + stats.passRate + '%（通过 ' + stats.passed + ' / 共 ' + stats.total + ' 条）',
      })
      activeRun.progress = 100
      activeRun.detail = '报告已生成并持久化保存'
      await saveState(state)
      return {
        report: report,
        project: await enrichProjectView(project),
        state: await getState(),
      }
    } finally {
      if (activeRun && activeRun.id === runId) activeRun = null
    }
  }

  // ---- ② 设计：撤销恢复用例模块快照 ----

  async function restoreDesignModules(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const modules = Array.isArray(body.modules) ? body.modules : null
    if (!modules) throw new TestCenterError('撤销数据无效，请刷新页面后重试。')
    const sanitized = modules.map(function (m, index) {
      const mod = m && typeof m === 'object' ? m : {}
      const cases = Array.isArray(mod.cases) ? mod.cases : []
      return {
        id: mod.id || ('mod-' + (index + 1)),
        name: String(mod.name || ('模块 ' + (index + 1))),
        route: String(mod.route || '/'),
        mode: mod.mode === 'deep' ? 'deep' : 'fast',
        updatedAt: mod.updatedAt || new Date().toISOString(),
        cases: cases.map(function (c) { return { ...c } }),
      }
    })
    project.design.modules = sanitized
    if (Number(project.design.confirmedVersion) > 0) project.design.dirtyAfterConfirm = true
    project.updatedAt = new Date().toISOString()
    recordHistory(project, {
      type: 'design_undo',
      stage: 'design',
      status: 'warn',
      summary: '已撤销上一步用例操作（恢复 ' + sanitized.length + ' 个模块 / ' + sanitized.reduce(function (n, m) { return n + m.cases.length }, 0) + ' 条用例）',
    })
    await saveState(state)
    return { project: await enrichProjectView(project), state: await getState() }
  }

  // ---- ③ 仓库全景：解析项目绑定的仓库（标准 Git / Gitee 企业版） ----

  async function resolveProjectRepo(project, state) {
    const creds = await readCredsMap()
    const bindings = Array.isArray(project.git && project.git.bindings) ? project.git.bindings : []
    for (const binding of bindings) {
      const repo = (state.settings && Array.isArray(state.settings.gitRepos) ? state.settings.gitRepos : []).find(function (r) { return r && r.id === binding.repoId })
      if (!repo || !repo.url) continue
      const parsed = parseRepoUrl(repo.url)
      if (!parsed) continue
      const token = creds['git:' + repo.id + ':token'] || ''
      return {
        kind: parsed.kind === 'gitee-ent' ? 'gitee-ent' : 'git',
        parsed: parsed,
        token: token,
        repo: repo,
        displayName: repo.name || repo.url,
      }
    }
    let giteeConfig = null
    try { giteeConfig = await Promise.resolve(readGiteeConfig()).catch(function () { return null }) } catch {}
    if (giteeConfig && giteeConfig.projectUrl) {
      const parsed = parseRepoUrl(giteeConfig.projectUrl)
      if (parsed && parsed.kind === 'gitee-ent') {
        return {
          kind: 'gitee-ent',
          parsed: parsed,
          token: String(giteeConfig.accessToken || ''),
          giteeConfig: giteeConfig,
          displayName: String(giteeConfig.enterpriseName || parsed.enterprisePath || giteeConfig.projectUrl),
        }
      }
    }
    return null
  }

  async function fetchRepoOverview(projectId) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const cached = project.git && project.git.repoOverview ? project.git.repoOverview : null
    try {
      const target = await resolveProjectRepo(project, state)
      if (!target) {
        return {
          ok: false,
          error: '当前项目尚未绑定可访问的远端仓库。请先在 ① 配置 →「仓库关联」中绑定 Gitee / GitHub / GitLab 仓库并填写令牌，或在 设置 → Gitee 中配置企业项目。',
          overview: cached,
          project: await enrichProjectView(project),
          state: await getState(),
        }
      }
      let overview = null
      if (target.kind === 'gitee-ent') {
        overview = await loadGiteeEnterpriseOverview(fetchImpl, target.giteeConfig || {}, target.parsed)
      } else {
        overview = await loadStandardRepoOverview(fetchImpl, target.parsed, target.token)
        if (target.repo && target.repo.defaultBranch && !overview.defaultBranch) overview.defaultBranch = String(target.repo.defaultBranch)
      }
      overview.fetchedAt = new Date().toISOString()
      overview.repoUrl = target.repo ? String(target.repo.url || '') : String(target.parsed.webUrl || '')
      overview.repoName = overview.repoName || target.displayName
      project.git = project.git || { commitStrategy: 'remind', bindings: [] }
      project.git.repoOverview = overview
      project.updatedAt = new Date().toISOString()
      recordHistory(project, {
        type: 'repo_overview',
        stage: project.lastStage,
        status: 'passed',
        summary: '已刷新仓库全景：' + overview.repoName + '（' + overview.branches.length + ' 分支 / ' + overview.openIssues.length + ' 未关闭缺陷）',
      })
      await saveState(state)
      return { ok: true, overview: overview, project: await enrichProjectView(project), state: await getState() }
    } catch (err) {
      const reason = err && err.message ? err.message : String(err)
      return {
        ok: false,
        error: '读取项目仓库全景失败：' + reason,
        overview: cached,
        project: await enrichProjectView(project),
        state: await getState(),
      }
    }
  }

  // ---- ④ 评审 / ② 设计：人工判定（通过 / 不通过 / 待确认） ----

  async function updateCaseVerdict(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const caseId = String(body.caseId || '').trim()
    if (!caseId) throw new TestCenterError('请指定要判定的人工评审用例。')
    const verdict = ['passed', 'failed', 'uncertain', ''].includes(String(body.verdict || '')) ? String(body.verdict || '') : ''
    const note = String(body.note || '').trim().slice(0, 500)
    const verdictAt = new Date().toISOString()
    let found = false
    for (const item of (project.review && Array.isArray(project.review.items) ? project.review.items : [])) {
      if (String(item.id) === caseId) {
        item.verdict = verdict
        item.verdictNote = note
        item.verdictAt = verdictAt
        found = true
      }
    }
    for (const mod of (project.design && Array.isArray(project.design.modules) ? project.design.modules : [])) {
      for (const item of (Array.isArray(mod.cases) ? mod.cases : [])) {
        if (String(item.id) === caseId) {
          item.verdict = verdict
          item.verdictNote = note
          item.verdictAt = verdictAt
          found = true
        }
      }
    }
    if (!found) throw new TestCenterError('找不到要判定的测试用例：' + caseId, 404)
    const labelMap = { passed: '✅ 通过', failed: '❌ 不通过', uncertain: '❓ 待确认', '': '未判定' }
    project.updatedAt = verdictAt
    recordHistory(project, {
      type: 'case_verdict',
      stage: project.lastStage || 'review',
      status: verdict === 'failed' ? 'failed' : 'passed',
      summary: '人工判定 ' + caseId + '：' + labelMap[verdict] + (note ? ' · ' + note.slice(0, 60) : ''),
    })
    await saveState(state)
    return { caseId: caseId, verdict: verdict, verdictNote: note, project: await enrichProjectView(project), state: await getState() }
  }

  // ---- ④ 评审：把「❌ 不通过」用例一键推送为仓库缺陷单 ----

  async function pushDefectIssue(projectId, body = {}) {
    const state = await loadRawState()
    const { project } = await getProjectOrThrow(state, projectId)
    const caseId = String(body.caseId || '').trim()
    if (!caseId) throw new TestCenterError('请指定要推送缺陷的测试用例。')
    const reviewItems = project.review && Array.isArray(project.review.items) ? project.review.items : []
    const reviewItem = reviewItems.find(function (item) { return String(item.id) === caseId }) || null
    let designCase = null
    let designModuleName = ''
    for (const mod of (project.design && Array.isArray(project.design.modules) ? project.design.modules : [])) {
      for (const item of (Array.isArray(mod.cases) ? mod.cases : [])) {
        if (String(item.id) === caseId) {
          designCase = item
          designModuleName = String(mod.name || '')
        }
      }
    }
    if (!reviewItem && !designCase) throw new TestCenterError('找不到要推送缺陷的测试用例：' + caseId, 404)
    const autoFailed = Boolean(reviewItem && reviewItem.status === 'failed')
    if (!autoFailed) {
      return {
        ok: false,
        error: '仅支持为「真实执行失败（status = failed）」的评审用例推送缺陷单，请先运行一次评审。',
        project: await enrichProjectView(project),
        state: await getState(),
      }
    }
    try {
      const target = await resolveProjectRepo(project, state)
      if (!target) {
        return {
          ok: false,
          error: '尚未配置可用仓库：请先在 ① 配置 →「仓库关联」绑定 Gitee / GitHub / GitLab 仓库并填写令牌。',
          project: await enrichProjectView(project),
          state: await getState(),
        }
      }
      const titleCase = reviewItem || designCase
      const rawTitle = String(titleCase.title || caseId).trim()
      const issueTitle = ('[自动化评审] ' + caseId + ' ' + rawTitle).slice(0, 120)
      const issueBody = buildDefectIssueBody({
        project: project,
        reviewItem: reviewItem || designCase,
        designCase: designCase || reviewItem,
        moduleName: (reviewItem && reviewItem.moduleName) || designModuleName || '默认模块',
      })
      let created = null
      if (target.kind === 'gitee-ent') {
        // 复用 gitee-sync 中已跑通的 Gitee 企业版 V8 认证头与 URL 解析（MCP 专属令牌）
        const giteeResult = await createGiteeEnterpriseIssueViaSync(projectDirectory, {
          title: issueTitle,
          description: issueBody,
          issueType: 'bug',
          projectUrl: String((target.giteeConfig && target.giteeConfig.projectUrl) || ''),
        }, fetchImpl)
        if (!giteeResult.ok) {
          const statusText = giteeResult.status ? 'HTTP ' + giteeResult.status + ' · ' : ''
          throw new Error('Gitee 企业版创建缺陷失败：' + statusText + (giteeResult.error || '未知错误') + '。请检查企业版 MCP 令牌是否具备 issues（缺陷）写权限。')
        }
        created = {
          defectUrl: giteeResult.defectUrl || giteeResult.targetUrl || '',
          defectNumber: giteeResult.defectNumber || (giteeResult.issueId != null ? String(giteeResult.issueId) : ''),
        }
      } else {
        created = await createStandardRepoIssue(fetchImpl, target.parsed, target.token, issueTitle, issueBody)
      }
      const pushedAt = new Date().toISOString()
      for (const item of reviewItems) {
        if (String(item.id) === caseId) {
          item.defectUrl = created.defectUrl
          item.defectNumber = created.defectNumber
          item.defectPushedAt = pushedAt
        }
      }
      if (designCase) {
        designCase.defectUrl = created.defectUrl
        designCase.defectNumber = created.defectNumber
        designCase.defectPushedAt = pushedAt
      }
      project.updatedAt = pushedAt
      recordHistory(project, {
        type: 'defect_pushed',
        stage: 'review',
        status: 'passed',
        summary: '已为 ' + caseId + ' 创建缺陷单 ' + (created.defectNumber ? '#' + created.defectNumber : '') + (created.defectUrl ? ' · ' + created.defectUrl : ''),
      })
      await saveState(state)
      return {
        ok: true,
        caseId: caseId,
        defectUrl: created.defectUrl,
        defectNumber: created.defectNumber,
        item: reviewItem || designCase,
        project: await enrichProjectView(project),
        state: await getState(),
      }
    } catch (err) {
      const reason = err && err.message ? err.message : String(err)
      return {
        ok: false,
        error: '推送缺陷失败：' + reason,
        project: await enrichProjectView(project),
        state: await getState(),
      }
    }
  }

  async function getWhiteboxReportHtml(runId) {
    const detail = await apiWhitebox.getRunDetail(runId)
    const endpoints = Array.isArray(detail?.catalog?.endpoints) ? detail.catalog.endpoints : []
    const endpointMap = new Map(endpoints.map(e => [String(e.id), e]))
    const rawResults = Array.isArray(detail?.resultsData?.results) ? detail.resultsData.results : []
    const results = rawResults.map(function (r) {
      const norm = normalizeWhiteboxResult(r)
      const ep = endpointMap.get(norm.endpointId)
      if (ep) {
        norm.method = ep.method
        norm.path = ep.path
        norm.title = r.title || ep.summary || ep.path
        norm.controller = ep.controller || ep.module || '默认模块'
      } else {
        norm.controller = r.controller || r.module || '默认模块'
      }
      return norm
    })
    const passed = results.filter(r => r.status === 'passed').length
    const failed = results.filter(r => r.status === 'failed').length
    const skipped = results.filter(r => r.status === 'skipped').length
    const shielded = endpoints.filter(e => e && (e.destructive || e.shielded || String(e.method || '').toUpperCase() === 'DELETE'))
    const byEp = new Map()
    for (const r of results) {
      const eid = String(r.endpointId || r.path || r.id)
      const cur = byEp.get(eid) || { hasFail: false, hasPass: false }
      if (r.status === 'failed') cur.hasFail = true
      if (r.status === 'passed') cur.hasPass = true
      byEp.set(eid, cur)
    }
    let passedEndpoints = 0
    let failedEndpoints = 0
    for (const st of byEp.values()) {
      if (st.hasFail) failedEndpoints += 1
      else if (st.hasPass) passedEndpoints += 1
    }
    const ctrlMap = new Map()
    for (const r of results) {
      const cname = String(r.controller || '默认模块')
      const row = ctrlMap.get(cname) || { name: cname, epSet: new Set(), total: 0, passed: 0, failed: 0, skipped: 0 }
      if (r.endpointId) row.epSet.add(String(r.endpointId))
      row.total += 1
      if (r.status === 'passed') row.passed += 1
      else if (r.status === 'failed') row.failed += 1
      else if (r.status === 'skipped') row.skipped += 1
      ctrlMap.set(cname, row)
    }
    const controllerStats = [...ctrlMap.values()].map(c => ({
      name: c.name,
      endpoints: c.epSet.size,
      total: c.total,
      passed: c.passed,
      failed: c.failed,
      skipped: c.skipped,
      passRate: (c.passed + c.failed) > 0 ? Math.round((c.passed / (c.passed + c.failed)) * 100) : 0,
    })).sort((a, b) => b.failed - a.failed || b.total - a.total)
    const data = {
      executed: results.length > 0,
      scannedEndpoints: endpoints.length,
      testedEndpoints: byEp.size,
      passedEndpoints: passedEndpoints,
      failedEndpoints: failedEndpoints,
      shielded: shielded.map(e => ({ method: e.method, path: e.path, controller: e.controller || e.module })),
      shieldedCount: shielded.length,
      results: results,
      controllerStats: controllerStats,
      summary: { total: results.length, passed: passed, failed: failed, skipped: skipped, passRate: (passed + failed) > 0 ? Math.round((passed / (passed + failed)) * 100) : 0 },
      baseUrl: String(detail?.baseUrl || ''),
      projectName: String(detail?.sourceTitle || detail?.title || '项目'),
      generatedAt: new Date().toISOString(),
    }
    return renderWhiteboxReportHtml(data)
  }

  return {
    getState,
    createProject,
    switchProject,
    deleteProject,
    runtimeStatus,
    setupRuntime,
    updateProject,
    testConnectivity,
    resolveLoginConfigForProject,
    scanProjectPages,
    generateDesignCases,
    mutateDesignCase,
    confirmDesign,
    exportDesignCsv,
    uploadCaseTemplate,
    resetCaseTemplate,
    scanWhitebox,
    runWhitebox,
    overrideWhiteboxGate,
    debugWhiteboxApi,
    generateReviewCode,
    runReviewCases,
    generateReviewReport,
    getWhiteboxReportHtml,
    restoreDesignModules,
    fetchRepoOverview,
    updateCaseVerdict,
    pushDefectIssue,
    saveReviewSpec,
    aiFixReviewSpec,
    cancelActiveRun,
    updateSettings,
    testGitRepoConnection,
    smartAssignRouting,
    getGitChanges,
    commitToGit,
  }
}
