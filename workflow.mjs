import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'

const drafts = 'cases/cases.json'
const reviewed = 'cases/plan.json'
const report = 'review.html'
const inventory = 'cases/project-inventory.json'
const analysis = 'cases/project-analysis.json'
const analysisReview = 'cases/analysis-review.json'
const casePlan = 'cases/test-plan.json'
const caseProgress = 'cases/test-cases-status.json'
const execPlan = 'bridge/plan.json'
const execReport = 'report.html'
const execResults = 'results.json'
const execLog = 'pytest.log'
const modelActivity = 'logs/model-activity.json'
const legacyModelActivity = 'logs/native-sessions.json'
const projectCoverage = 'cases/project-coverage.json'
const projectPages = 'cases/project-pages.json'
const pageAnalysisStatus = 'cases/page-analysis-status.json'
const caseBatchStatus = 'cases/test-case-batches.json'
const nativeStages = new Set(['selecting_sources', 'analyzing_project', 'reviewing_project', 'generating_cases', 'reviewing_cases'])
const projectPhases = {
  queued: 'scan', discovering: 'scan', awaiting_scope: 'scan', awaiting_pages: 'pageSelection', selecting_sources: 'scan',
  analyzing_project: 'analysis', reviewing_project: 'analysisReview', validating_project: 'analysisReview', awaiting_review: 'analysisReview',
}
const batchStages = new Set(['generating_cases', 'reviewing_cases', 'validating_cases'])
const caseEndStages = new Set(['cases_complete', 'cases_partial', 'cases_failed', 'cases_needs_input'])
const states = new Set(['awaiting_scope', 'awaiting_pages', 'awaiting_review', 'complete', 'failed',
  'discovering', 'auto_scope', 'selecting_sources', 'analyzing_project', 'reviewing_project', 'validating_project',
  'generating_cases', 'reviewing_cases', 'validating_cases', 'bridging_cases', 'executing',
  'collecting_evidence', 'reporting'])
const artifacts = {
  cases: { path: drafts, type: 'application/json; charset=utf-8' },
  plan: { path: reviewed, type: 'application/json; charset=utf-8' },
  report: { path: report, type: 'text/html; charset=utf-8' },
}
const projectArtifacts = {
  inventory: { path: inventory, type: 'application/json; charset=utf-8' },
  analysis: { path: analysis, type: 'application/json; charset=utf-8' },
  review: { path: analysisReview, type: 'application/json; charset=utf-8' },
  'test-plan': { path: casePlan, type: 'application/json; charset=utf-8' },
  'exec-plan': { path: execPlan, type: 'application/json; charset=utf-8' },
  'test-report': { path: execReport, type: 'text/html; charset=utf-8' },
  results: { path: execResults, type: 'application/json; charset=utf-8' },
  'pytest-log': { path: execLog, type: 'text/plain; charset=utf-8' },
}

async function fileIn(job, name) {
  const path = join(job.path, name)
  if (relative(path, await realpath(path)) !== '') throw new Error('任务文件位置已变化。')
  return readFile(path, 'utf8')
}

async function possiblyMissing(promise) {
  try { return await promise }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

function logFields(record, fields) {
  return Object.fromEntries(fields.filter(key => record?.[key] !== undefined).map(key => [key, record[key]]))
}

function logIssues(issues) {
  return (issues ?? []).map(issue => logFields(issue, ['code', 'field', 'message', 'attempt', 'time', 'severity']))
}

function diagnosticReport(job, data, caseHistory, batchHistory) {
  const events = [...(data.events ?? []), ...(caseHistory?.events ?? [])].map(event => ({
    ...logFields(event, ['time', 'stage', 'kind', 'label', 'detail', 'pageId', 'blockId', 'batchIndex',
      'code', 'errorCode', 'field', 'attempt', 'severity', 'features']),
    ...(event.issues && { issues: logIssues(event.issues) }),
  })).sort((left, right) => (left.time ?? '').localeCompare(right.time ?? ''))
  return {
    version: 1, jobId: job.id, project: data.sourceTitle, exportedAt: new Date().toISOString(),
    analysis: { stage: data.stage, detail: data.detail,
      pages: Object.entries(data.pageRuns ?? {}).map(([id, page]) => ({ id,
        ...logFields(page, ['title', 'route', 'status', 'detail', 'featureCount', 'updatedAt']),
        blocks: (page.blocks ?? []).map(block => ({
          ...logFields(block, ['id', 'label', 'status', 'detail', 'featureCount']), issues: logIssues(block.issues),
        })),
      })),
    },
    authoring: { ...logFields(caseHistory, ['stage', 'detail']),
      savedCases: data.casePlan?.cases?.length ?? 0,
      retryable: Boolean((batchHistory ?? data.caseBatches)?.retryable),
      batches: (batchHistory?.batches ?? []).map(batch => ({
        ...logFields(batch, ['index', 'label', 'status', 'features', 'criteriaCount', 'caseCount', 'detail', 'failedPhase']),
        issues: logIssues(batch.issues),
      })),
    },
    modelRequests: data.modelActivity ?? [], events,
  }
}

const timelineStatusLabel = {
  complete: '已完成', analyzed: '已分析', saved: '已保存', running: '运行中',
  queued: '排队中', pending: '排队中', partial: '部分完成', needs_input: '待补充',
  failed: '失败', cases_complete: '已完成', cases_partial: '部分完成', cases_failed: '失败',
}

function timelineMarkdown(report) {
  const lines = [
    `# DUMate 测试轨迹与诊断简报`,
    ``,
    `- **项目名称**：${report.project || '未命名项目'}`,
    `- **任务 ID**：\`${report.jobId}\``,
    `- **导出时间**：${report.exportedAt}`,
    `- **分析阶段**：${timelineStatusLabel[report.analysis?.stage] || report.analysis?.stage || '未知'}（${report.analysis?.detail || '无'}）`,
    `- **编写阶段**：${timelineStatusLabel[report.authoring?.stage] || report.authoring?.stage || '未开始'}（已保存用例 **${report.authoring?.savedCases ?? 0}** 条）`,
    ``,
  ]
  const pages = report.analysis?.pages ?? []
  if (pages.length) {
    lines.push(`## 一、页面分析轨迹（共 ${pages.length} 页）`, ``)
    for (const p of pages) {
      const st = timelineStatusLabel[p.status] || p.status || '排队中'
      lines.push(`### ${p.id} · ${p.title || '页面'} (\`${p.route || ''}\`) — [${st}]`)
      lines.push(`- 识别功能数：${p.featureCount ?? 0} 项${p.detail ? ` ｜ 说明：${p.detail}` : ''}`)
      for (const b of p.blocks ?? []) {
        const bst = timelineStatusLabel[b.status] || b.status || '排队中'
        lines.push(`  - 分块 \`${b.id}\` ${b.label || ''}：**${bst}**（功能 ${b.featureCount ?? 0} 项）`)
        for (const iss of b.issues ?? []) {
          lines.push(`    - 第 ${iss.attempt || 1} 次校验未过 [\`${iss.field || iss.code || '字段'}\`]：${iss.message || ''}`)
        }
      }
      lines.push(``)
    }
  }
  const batches = report.authoring?.batches ?? []
  if (batches.length) {
    lines.push(`## 二、用例编写批次明细（共 ${batches.length} 批）`, ``)
    for (const b of batches) {
      const st = timelineStatusLabel[b.status] || b.status || '排队中'
      lines.push(`### 第 ${b.index} 批 · ${b.label || ''} — [${st}]`)
      lines.push(`- 关联功能：${(b.features ?? []).join('、') || '无'} ｜ 验收要求：${b.criteriaCount ?? 0} 条 ｜ 已存用例：${b.caseCount ?? 0} 条`)
      if (b.detail) lines.push(`- 状态说明：${b.detail}`)
      for (const iss of b.issues ?? []) {
        lines.push(`  - 第 ${iss.attempt || 1} 次尝试未通过 [\`${iss.field || iss.code || '校验'}\`]：${iss.message || ''}`)
      }
      lines.push(``)
    }
  }
  const reqs = report.modelRequests ?? []
  if (reqs.length) {
    lines.push(`## 三、模型调用记录（共 ${reqs.length} 次）`, ``)
    for (const r of reqs) {
      const st = timelineStatusLabel[r.status] || r.status || '运行中'
      const dur = r.time && r.endedAt ? `${Math.max(1, Math.round((Date.parse(r.endedAt) - Date.parse(r.time)) / 1000))}s` : '进行中'
      lines.push(`- \`${r.time || ''}\` **[${st}]** ${r.label || r.stage || ''}（第 ${r.attempt || 1} 次，耗时 ${dur}${r.timedOut ? '，超时' : ''}）`)
    }
    lines.push(``)
  }
  const evs = report.events ?? []
  if (evs.length) {
    lines.push(`## 四、事件时间线（共 ${evs.length} 条）`, ``)
    for (const e of evs) {
      lines.push(`- \`${e.time || ''}\` [${e.stage || ''}${e.kind ? '/' + e.kind : ''}] ${e.label ? `**${e.label}** — ` : ''}${e.detail || ''}`)
    }
    lines.push(``)
  }
  return lines.join('\n')
}

// 已确认可用的解释器（由 test-center 运行时自检后写入），优先于按目录猜测
let resolvedPython = ''

/** 记录自检通过的解释器，后续所有 spawn 都用它 */
export function setResolvedPython(bin) {
  resolvedPython = String(bin || '')
}

/** 当前已确认的解释器（空串表示尚未自检） */
export function getResolvedPython() {
  return resolvedPython
}

export function pythonExecutable(project) {
  if (resolvedPython && existsSync(resolvedPython)) return resolvedPython
  const executable = process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'
  const explicit = String(process.env.DUMATE_PYTHON || '').trim()
  if (explicit && existsSync(explicit)) return explicit
  // 插件托管的运行时（一键安装产物）优先于工作区里的旧 venv：它保证装了 playwright 与 chromium
  const stateHome = String(process.env.DSH_HOME || '').trim()
  if (stateHome) {
    const managed = join(stateHome, 'python', '.venv', executable)
    if (existsSync(managed)) return managed
  }
  return [join(project, '.venv', executable),
    join(dirname(project), '.venv', executable)].find(file => existsSync(file))
    || findPythonOnPath()
    || 'python'
}

/** 在 PATH 里找 python 的绝对路径（existsSync 才能判断，裸命令名会误判为不存在） */
function findPythonOnPath() {
  const rawPath = process.env.PATH || process.env.Path || ''
  const dirs = rawPath.split(process.platform === 'win32' ? ';' : ':').filter(Boolean)
  const exts = process.platform === 'win32' ? (process.env.PATHEXT || '.EXE;.CMD').split(';').filter(Boolean) : ['']
  for (const name of (process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'])) {
    for (const dir of dirs) {
      for (const ext of exts) {
        const full = join(dir, name + ext)
        if (existsSync(full)) return full
      }
    }
  }
  return ''
}

function attachNativeTransport(child, job, nativeModel) {
  const abort = new AbortController()
  const lines = createInterface({ input: child.stdout })
  let recording = Promise.resolve()
  function recordActivity(edit) {
    const next = recording.then(async () => {
      const raw = await possiblyMissing(fileIn(job, modelActivity))
      let records = []
      if (raw) {
        try {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) records = parsed
        } catch {
          records = []
        }
      }
      const target = join(job.path, modelActivity)
      const temporary = target + '.' + randomUUID() + '.tmp'
      edit(records)
      await writeFile(temporary, JSON.stringify(records), { flag: 'wx' })
      try {
        for (const pause of [15, 35, 80, 150, 300, null]) {
          try { await rename(temporary, target); return }
          catch (error) {
            if (pause === null || process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
            await delay(pause)
          }
        }
      } finally {
        await unlink(temporary).catch(() => {})
      }
    })
    recording = next.catch(() => {})
    return next
  }
  child.once('close', () => abort.abort())
  lines.on('line', async line => {
    let result, id, activityId, usage, modelName
    const time = new Date().toISOString()
    const timeoutSeconds = Number(process.env.DUMATE_MODEL_TIMEOUT) || 300
    const timeout = AbortSignal.timeout(Math.max(60, Math.min(timeoutSeconds, 3600)) * 1000)
    try {
      const { id: requestId, prompt, stage, close, label } = JSON.parse(line)
      if (close === true) {
        child.stdin.end()
        return
      }
      id = requestId
      if (!Number.isSafeInteger(id) || typeof prompt !== 'string' || !prompt || prompt.length > 600_000 || !nativeStages.has(stage)) {
        throw new Error('用例流程模型请求无效。')
      }
      const requestKey = randomUUID()
      const displayLabel = typeof label === 'string' ? label.slice(0, 160) : undefined
      let currentAttempt = 1
      await recordActivity(records => {
        currentAttempt = records.filter(record => record.stage === stage && record.label === displayLabel).length + 1
        records.push({ activityId: requestKey, stage, time, label: displayLabel, attempt: currentAttempt, status: 'running' })
      })
      activityId = requestKey
      const rawOutcome = await nativeModel(prompt, AbortSignal.any([abort.signal, timeout]), {
        stage,
        label: displayLabel || '',
        attempt: currentAttempt,
      })
      const reply = typeof rawOutcome === 'string' ? rawOutcome : rawOutcome?.reply
      if (typeof reply !== 'string') throw new Error('模型未返回有效的文本结果。')
      if (rawOutcome && typeof rawOutcome === 'object') {
        usage = rawOutcome.usage
        modelName = rawOutcome.model
      }
      result = { reply }
    } catch (error) {
      result = timeout.aborted ? { timeout: true } : { error: error.message || '模型请求失败。' }
    }
    if (activityId) {
      const status = result.reply !== undefined ? 'complete' : 'failed'
      await recordActivity(records => {
        const record = records.find(item => item.activityId === activityId)
        if (record) {
          Object.assign(record, {
            status,
            endedAt: new Date().toISOString(),
            ...(result.timeout && { timedOut: true }),
            ...(usage && { usage }),
            ...(modelName && { model: modelName }),
          })
        }
      }).catch(() => {})
    }
    if (id !== undefined && !abort.signal.aborted && !child.stdin.destroyed) {
      child.stdin.write(JSON.stringify({ id, ...result }) + '\n')
    }
  })
}

function savedBatches(caseStatus) {
  if (caseStatus?.batches) return caseStatus.batches
  const latest = [...(caseStatus?.events ?? []), caseStatus].findLast(event => batchStages.has(event?.stage)
    && /^第 \d+\/\d+ 批/.test(event.detail))
  if (!latest) return { current: null, total: null, completed: 0 }
  const [, count, size] = latest.detail.match(/^第 (\d+)\/(\d+) 批/)
  const total = Number(size)
  return { current: Number(count), total, completed: caseStatus?.stage === 'cases_complete' ? total : Number(count) - 1 }
}

export function buildAuthoringProgress(state, caseStatus, coverage = []) {
  const activity = caseStatus || state
  const terminalStage = activity.stage
  const failed = terminalStage === 'failed' || terminalStage === 'cases_failed'
  const choosingPages = terminalStage === 'awaiting_pages' && !state.running
  const scopeReady = choosingPages || terminalStage === 'cases_needs_input' || (terminalStage === 'complete' && state.authoringMode === 'review-scope')
  const status = failed ? 'failed' : scopeReady ? 'waiting' : terminalStage === 'cases_complete' ? 'complete'
    : terminalStage === 'cases_partial' ? 'partial' : 'running'
  const latestProjectStage = failed ? state.events?.findLast(event => Object.hasOwn(projectPhases, event.stage))?.stage : state.stage
  const phase = ['complete', 'partial'].includes(status) ? 'complete' : choosingPages ? 'pageSelection' : scopeReady ? 'scope'
    : caseStatus || (state.stage === 'complete' && state.running) ? 'generation'
      : projectPhases[latestProjectStage] ?? 'scan'

  let counts = { current: null, total: null, completed: 0 }
  if (phase === 'generation' || phase === 'complete') {
    counts = savedBatches(caseStatus)
  } else if (phase === 'analysis') {
    const groups = coverage.filter(group => group.state !== 'deferred')
    counts = { ...counts, total: groups.length || 1,
      completed: groups.filter(group => ['analyzed', 'needs_input'].includes(group.state)).length }
  } else if (phase === 'analysisReview') {
    const groups = coverage.filter(group => group.paths > 0)
    counts = { ...counts, total: coverage.length ? groups.length : 1,
      completed: groups.filter(group => ['complete', 'needs_input'].includes(group.reviewState)).length }
  }

  const phases = phase === 'generation' ? batchStages
    : new Set(Object.keys(projectPhases).filter(stage => projectPhases[stage] === phase))
  const events = [...(activity.events || [])].filter(event => !state.startedAt || Date.parse(event.time) >= state.startedAt)
  const boundary = events.findLastIndex(event => !phases.has(event.stage) && event.stage !== terminalStage)
  const startedAt = events.slice(boundary + 1).find(event => phases.has(event.stage))?.time || activity.time || null
  return { phase, state: status, ...counts, startedAt }
}

export function createReviewWorkflows(project, nativeModel, { isExternalRunning = () => false } = {}) {
  const active = new Map()
  const retryQueue = new Map()

  async function writeJsonSafe(filePath, data) {
    const temporary = filePath + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
      for (const pause of [15, 35, 75, 150, null]) {
        try {
          await rename(temporary, filePath)
          return
        } catch (error) {
          if (pause === null || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
          await delay(pause)
        }
      }
    } finally {
      await unlink(temporary).catch(() => {})
    }
  }

  function getOrCreateQueue(jobId) {
    let q = retryQueue.get(jobId)
    if (!q) {
      q = { batchIndices: new Set(), retryAllFailed: false, pageIds: new Set(), concurrency: 6 }
      retryQueue.set(jobId, q)
    }
    return q
  }

  async function enqueueRetry(job, mode, selection = {}) {
    const isRunning = active.has(job.id)
    if (isRunning) {
      const q = getOrCreateQueue(job.id)
      if (Number.isInteger(selection?.concurrency)) q.concurrency = selection.concurrency
      if (mode === 'generate-cases') {
        if (Number.isInteger(selection?.retryBatchIndex)) {
          q.batchIndices.add(selection.retryBatchIndex)
        } else if (Array.isArray(selection?.retryBatchIndices)) {
          for (const idx of selection.retryBatchIndices) q.batchIndices.add(idx)
        } else {
          q.retryAllFailed = true
        }
      } else if (mode === 'analyze-pages' && Array.isArray(selection?.pageIds)) {
        for (const pid of selection.pageIds) q.pageIds.add(pid)
        if (selection.force) q.forcePages = true
      }
    }

    if (mode === 'generate-cases') {
      const batchesPath = fileIn(job, caseBatchStatus)
      const raw = await possiblyMissing(batchesPath)
      if (raw) {
        try {
          const batchState = JSON.parse(raw)
          const targetIdx = Number.isInteger(selection?.retryBatchIndex) ? selection.retryBatchIndex : null
          let changed = false
          for (const rec of batchState.batches || []) {
            if (targetIdx ? rec.index === targetIdx : rec.status !== 'complete') {
              if (rec.status !== 'running') {
                rec.status = 'queued'
                rec.issues = []
                rec.detail = '已加入排队队列，等待空闲子智能体自动执行…'
                delete rec.failedPhase
                changed = true
              }
            }
          }
          if (changed) {
            batchState.retryable = true
            await writeJsonSafe(batchesPath, batchState)
          }
        } catch {}
      }
    } else if (mode === 'analyze-pages' && Array.isArray(selection?.pageIds)) {
      const statusPath = fileIn(job, pageAnalysisStatus)
      const raw = await possiblyMissing(statusPath)
      try {
        const pageState = raw ? JSON.parse(raw) : {}
        let changed = false
        for (const pid of selection.pageIds) {
          if (pageState[pid] && pageState[pid].status !== 'running') {
            pageState[pid] = {
              ...pageState[pid],
              status: 'queued',
              detail: '已加入排队队列，等待空闲子智能体自动执行…',
              updatedAt: new Date().toISOString(),
            }
            changed = true
          }
        }
        if (changed) await writeJsonSafe(statusPath, pageState)
      } catch {}
    }

    if (!isRunning) {
      return start(job, mode, selection)
    }
    return true
  }

  function start(job, mode, selection = {}) {
    if (active.has(job.id)) return false
    const fullJob = mode === 'full'
    const projectJob = job.kind === 'project' || fullJob
    const cases = mode === 'generate-cases'
    const pageAnalysis = mode === 'analyze-pages'
    const native = Boolean(nativeModel && !fullJob && mode !== 'index-pages' && (job.authoringMode || job.mode === 'author-cases'))
    const task = fullJob ? [join(project, 'test-agent', 'full_pipeline.py')]
      : projectJob ? [join(project, 'test-agent', cases ? 'project_case_workflow.py' : 'project_analysis.py')]
        : [join(project, 'test-agent', 'agent.py'), 'workflow']
    if (projectJob && !fullJob && selection.application) {
      task.push('--application=' + selection.application, '--focus=' + selection.focus)
    }
    const args = ['-X', 'utf8', ...task, '--repo', job.sourcePath, '--run-directory', job.path]
    if (fullJob) {
      args.push('--base-url', selection.baseUrl || 'http://localhost')
      if (selection.focus) args.push('--focus', selection.focus)
      if (selection.screenshots) args.push('--screenshots', selection.screenshots)
      if (selection.video === false) args.push('--no-video')
    } else if (!cases) {
      args.push('--mode', mode)
      if (job.testTarget === 'ui') args.push('--test-target', 'ui')
      if (pageAnalysis) args.push('--page-ids-stdin')
      if (pageAnalysis && selection.force) args.push('--force')
    }
    if (!fullJob && job.testTarget === 'ui' && job.caseTemplate) {
      args.push('--case-template', JSON.stringify(job.caseTemplate))
    }
    const concurrencyEnv = Number.isInteger(selection?.concurrency)
      ? { DUMATE_CASE_CONCURRENCY: String(selection.concurrency) }
      : (process.env.DUMATE_CASE_CONCURRENCY ? {} : { DUMATE_CASE_CONCURRENCY: '6' })
    const child = spawn(pythonExecutable(project), args, {
      cwd: project, windowsHide: true,
      stdio: native ? ['pipe', 'pipe', 'ignore'] : cases || pageAnalysis ? ['pipe', 'ignore', 'ignore'] : 'ignore',
      env: { ...process.env, ...concurrencyEnv, ...(native ? { DUMATE_NATIVE_MODEL: '1' } : {}) },
    })
    const running = { mode, startedAt: Date.now(), pageIds: pageAnalysis ? selection.pageIds : undefined }
    active.set(job.id, running)
    const cleanup = () => {
      if (active.get(job.id) === running) {
        active.delete(job.id)
        const q = retryQueue.get(job.id)
        if (q) {
          if (q.retryAllFailed || q.batchIndices.size > 0) {
            const retryAll = q.retryAllFailed
            const indices = [...q.batchIndices]
            const conc = q.concurrency || 6
            q.retryAllFailed = false
            q.batchIndices.clear()
            if (q.pageIds.size === 0) retryQueue.delete(job.id)
            start(job, 'generate-cases', {
              retryFailed: true,
              ...(!retryAll && indices.length > 0 ? { retryBatchIndices: indices } : {}),
              concurrency: conc,
            })
            return
          }
          if (q.pageIds.size > 0) {
            const pids = [...q.pageIds]
            const conc = q.concurrency || 6
            const forcePages = Boolean(q.forcePages)
            q.pageIds.clear()
            q.forcePages = false
            retryQueue.delete(job.id)
            start(job, 'analyze-pages', {
              application: '.',
              focus: job.focus || '',
              pageIds: pids,
              concurrency: conc,
              force: forcePages,
            })
            return
          }
          retryQueue.delete(job.id)
        }
      }
    }
    child.once('error', cleanup)
    child.once('close', cleanup)
    if (cases || pageAnalysis || native) child.stdin.on('error', () => {})
    if (native) attachNativeTransport(child, job, nativeModel)
    if (cases || pageAnalysis) {
      const input = JSON.stringify(pageAnalysis ? selection.pageIds : selection) + '\n'
      if (native) child.stdin.write(input)
      else child.stdin.end(input, 'utf8')
    }
    return true
  }

  async function status(job) {
    const saved = await possiblyMissing(fileIn(job, 'workflow.json'))
    const progress = saved ? JSON.parse(saved) : { stage: 'queued', detail: '正在启动分析任务。', events: [] }
    const operation = active.get(job.id)
    const externalRunning = Boolean(isExternalRunning(job.id))
    const running = Boolean(operation) || externalRunning
    if (job.pageSelection && ['index-pages', 'analyze-pages'].includes(operation?.mode)
      && (!progress.time || Date.parse(progress.time) < operation.startedAt)) {
      progress.stage = operation.mode === 'analyze-pages' ? 'analyzing_project' : 'discovering'
      progress.detail = operation.mode === 'analyze-pages' ? '正在启动所选页面的分析。' : '正在读取应用和页面目录。'
      progress.time = new Date(operation.startedAt).toISOString()
    }
    const interruptedAnalysis = job.authoringMode &&
      ['discovering', 'awaiting_scope', 'selecting_sources', 'analyzing_project', 'reviewing_project', 'validating_project'].includes(progress.stage)
    if (!running && (!states.has(progress.stage) || interruptedAnalysis)) {
      progress.stage = 'failed'
      progress.detail = '任务中断或 Python 未能启动，请检查本项目的运行环境后重试。'
      progress.time = progress.events.at(-1)?.time
    }
    const state = { id: job.id, path: job.path, workspaceId: job.workspaceId, mode: job.mode, kind: job.kind,
      focus: job.focus, sourceTitle: job.sourceTitle,
      authoringMode: job.authoringMode ?? (job.mode === 'author-cases' ? 'automatic' : undefined),
      caseTemplate: job.caseTemplate,
      testTarget: job.testTarget,
      pageSelection: job.pageSelection,
      ...progress, running, startedAt: operation?.startedAt }
    if (job.kind === 'project' || job.kind === 'full') {
      const safeJsonParse = (text, fallback = null) => {
        if (typeof text !== 'string' || !text.trim()) return fallback
        try { return JSON.parse(text) } catch { return fallback }
      }
      const [inventoryText, analysisText, reviewText, planText, statusText, resultsText, traceText, coverageText, pagesText, legacyTraceText, pageRunsText, caseBatchesText] = await Promise.all(
        [inventory, analysis, analysisReview, casePlan, caseProgress, execResults, modelActivity, projectCoverage, projectPages, legacyModelActivity, pageAnalysisStatus, caseBatchStatus]
          .map(path => possiblyMissing(fileIn(job, path))))
      const { applications, files, limited, unreadable } = safeJsonParse(inventoryText, {}) || {}
      let caseStatus = safeJsonParse(statusText, null)
      if (operation?.mode === 'generate-cases'
        && (!caseStatus || Date.parse(caseStatus.time) < operation.startedAt)) {
        caseStatus = { stage: 'generating_cases', detail: '正在启动用例任务。',
          time: new Date(operation.startedAt).toISOString(), events: caseStatus?.events || [],
          batches: { current: null, total: null, completed: 0 } }
      } else if (state.authoringMode && operation && ['resume-author-cases', 'auto'].includes(operation.mode)
        && (!progress.time || Date.parse(progress.time) < operation.startedAt)) {
        state.stage = 'selecting_sources'
        state.detail = '正在启动项目分析。'
        state.time = new Date(operation.startedAt).toISOString()
        caseStatus = null
      } else if (job.pageSelection && (operation?.mode === 'analyze-pages'
        || caseStatus && Date.parse(progress.time) > Date.parse(caseStatus.time))) {
        caseStatus = null
      }
      if (!running && caseStatus && !caseEndStages.has(caseStatus.stage)) {
        caseStatus = { ...caseStatus, stage: 'cases_failed', detail: '用例任务已中断，请重试。' }
      } else if (!running && !caseStatus && job.mode === 'author-cases' && progress.stage === 'complete') {
        caseStatus = { stage: 'cases_failed', detail: '用例流程已中断，可以从已完成的项目分析继续。' }
      }
      const coverage = safeJsonParse(coverageText, []) || []
      const plan = safeJsonParse(planText, null)
      let caseBatches = caseStatus ? safeJsonParse(caseBatchesText, null) : null
      const previousBatches = caseStatus?.batches
      if (!caseBatches && job.pageSelection && caseStatus?.stage === 'cases_failed' && plan?.validationOnly
        && plan.partial && plan.executed === false && previousBatches?.completed > 0 && previousBatches.completed < previousBatches.total) {
        caseBatches = { batches: [], retryable: true, legacy: true }
      }
      const pendingQueue = retryQueue.get(job.id)
      if (running && pendingQueue && Array.isArray(caseBatches?.batches)) {
        for (const batch of caseBatches.batches) {
          if (['running', 'writing', 'validating', 'complete'].includes(batch.status)) {
            pendingQueue.batchIndices.delete(batch.index)
          } else if (pendingQueue.retryAllFailed || pendingQueue.batchIndices.has(batch.index)) {
            batch.status = 'queued'
            batch.issues = []
            batch.detail = '已加入排队队列，等待空闲子智能体自动执行…'
          }
        }
      }
      if (!running && Array.isArray(caseBatches?.batches)) {
        let reconciled = false
        for (const batch of caseBatches.batches) {
          if (['running', 'pending', 'queued'].includes(batch.status)) {
            batch.status = 'failed'
            batch.detail = '本批用例生成已中断，可以重试失败批次。'
            reconciled = true
          }
        }
        if (reconciled) caseBatches.retryable = true
      }
      const pageRuns = safeJsonParse(pageRunsText, {}) || {}
      for (const pageId of operation?.pageIds ?? []) {
        if (!(Date.parse(pageRuns[pageId]?.updatedAt) >= operation.startedAt)) {
          pageRuns[pageId] = { status: 'queued', featureCount: pageRuns[pageId]?.featureCount ?? 0 }
        }
      }
      if (running && pendingQueue && pendingQueue.pageIds.size > 0) {
        for (const pid of [...pendingQueue.pageIds]) {
          if (pageRuns[pid]?.status === 'running') {
            pendingQueue.pageIds.delete(pid)
          } else if (pageRuns[pid]) {
            pageRuns[pid] = {
              ...pageRuns[pid],
              status: 'queued',
              detail: '已加入排队队列，等待空闲子智能体自动执行…',
            }
          }
        }
      }
      if (!running) for (const page of Object.values(pageRuns)) {
        if (['queued', 'running'].includes(page.status)) {
          page.status = 'failed'
          page.detail = '本页分析已中断，可以单独重试。'
        }
      }
      const traces = [...(safeJsonParse(legacyTraceText, []) || []), ...(safeJsonParse(traceText, []) || [])].sort((a, b) => a.time.localeCompare(b.time))
      const activity = traces.map(({ stage, label, status, time, endedAt, timedOut, attempt, usage, model }) => ({
        stage, label, time, timedOut, attempt,
        ...(usage && { usage }),
        ...(model && { model }),
        status: !running && status === 'running' ? 'failed' : status,
        endedAt: endedAt || (!running && status === 'running' ? state.time : undefined),
      }))
      return { ...state, inventory: applications ? { applications, fileCount: files.length, limited, unreadable } : null,
        analysis: safeJsonParse(analysisText, null), review: safeJsonParse(reviewText, null),
        caseStatus, casePlan: plan, caseBatches, results: safeJsonParse(resultsText, null), modelActivity: activity,
        coverage, pages: safeJsonParse(pagesText, []) || [], pageRuns,
        ...(state.authoringMode && { overallProgress: buildAuthoringProgress(state, caseStatus, coverage) }) }
    }
    const draftText = await possiblyMissing(fileIn(job, drafts))
    const reviewedText = progress.stage === 'complete' ? await fileIn(job, reviewed) : null
    return { ...state, plan: JSON.parse(reviewedText ?? draftText ?? 'null') }
  }

  async function downloadWorkbook(job, format = false, options = {}) {
    const asJson = format === true || format === 'json'
    const asCsv = format === 'csv'
    const data = await status(job)
    if (!data.analysis && !data.plan) {
      if (!data.inventory) return null
      data.inventory = JSON.parse(await fileIn(job, inventory))
    }
    const filterPathIds = Array.isArray(options?.pathIds) && options.pathIds.length > 0 ? new Set(options.pathIds) : null
    if (filterPathIds && data.casePlan) {
      const keptCases = (data.casePlan.cases || []).filter(c => filterPathIds.has(c.pathId))
      const distinctPages = new Set(keptCases.map(c => c?.page?.id || c?.page?.title || c?.pathId))
      const customMod = (distinctPages.size === 1 && typeof options?.filename === 'string' && options.filename.trim())
        ? options.filename.trim().replace(/\.(xlsx|csv)$/i, '')
        : ''
      const finalCases = customMod ? keptCases.map(c => ({ ...c, customModule: customMod })) : keptCases
      const keptReqs = (data.casePlan.requirements || []).filter(r => filterPathIds.has(r.pathId))
      const keptCaseIds = new Set(finalCases.map(c => c.id))
      const keptReviews = Array.isArray(data.casePlan.reviews)
        ? data.casePlan.reviews.filter(r => keptCaseIds.has(r.caseId)) : data.casePlan.reviews
      const coveredSet = new Set(finalCases.flatMap(c => (c.assertions || []).map(a => a.requirementId).filter(Boolean)))
      const uncovered = keptReqs.filter(r => !coveredSet.has(r.id)).map(r => r.id)
      data.casePlan = {
        ...data.casePlan,
        cases: finalCases,
        requirements: keptReqs,
        ...(keptReviews !== undefined && { reviews: keptReviews }),
        metrics: {
          ...(data.casePlan.metrics || {}),
          totalRequirements: keptReqs.length,
          coveredRequirements: keptReqs.length - uncovered.length,
          uncoveredRequirements: uncovered,
        },
      }
      if (data.analysis?.paths) {
        data.analysis = { ...data.analysis, paths: data.analysis.paths.filter(p => filterPathIds.has(p.id)) }
      }
    }
    const args = ['-X', 'utf8', join(project, 'test-agent', 'workbook_export.py')]
    if (asJson) args.push('--json')
    else if (asCsv) args.push('--csv')
    const bytes = await new Promise((resolve, reject) => {
      const child = spawn(pythonExecutable(project), args, {
        cwd: project, windowsHide: true, timeout: 15000, stdio: ['pipe', 'pipe', 'ignore'],
      })
      const chunks = []
      child.stdout.on('data', chunk => chunks.push(chunk))
      child.once('error', reject)
      child.once('close', code => {
        if (code === 0) resolve(Buffer.concat(chunks))
        else reject(new Error(asCsv ? '生成 CSV 失败。' : '生成 Excel 失败。'))
      })
      child.stdin.once('error', reject)
      child.stdin.end(JSON.stringify(data), 'utf8')
    })
    if (asJson) {
      return new Response(bytes, { headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      } })
    }
    const ext = asCsv ? '.csv' : '.xlsx'
    const sanitizeFile = raw => String(raw || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\.(xlsx|csv)$/i, '').trim().slice(0, 80)
    const customStem = sanitizeFile(options?.filename)
    let autoStem = ''
    if (!customStem && data.casePlan?.cases?.length) {
      const pathMap = new Map((data.analysis?.paths || []).map(p => [p.id, p]))
      const usedPathIds = [...new Set(data.casePlan.cases.map(c => c.pathId).filter(Boolean))]
      const featureNames = usedPathIds.map(id => pathMap.get(id)?.name).filter(Boolean)
      const pageTitles = [...new Set(data.casePlan.cases.map(c => c.page?.title || pathMap.get(c.pathId)?.page?.title).filter(Boolean))]
      if (pageTitles.length === 1) {
        autoStem = sanitizeFile(pageTitles[0])
      } else if (pageTitles.length > 1 && pageTitles.length <= 3) {
        autoStem = sanitizeFile(pageTitles.join('_'))
      } else if (featureNames.length === 1) {
        autoStem = sanitizeFile(featureNames[0])
      } else if (featureNames.length > 1 && featureNames.length <= 3) {
        autoStem = sanitizeFile(featureNames.join('_'))
      } else if (data.sourceTitle) {
        autoStem = sanitizeFile(data.sourceTitle + '_测试用例')
      }
    }
    const fallbackStem = (data.kind === 'project' || data.kind === 'full')
      ? data.casePlan?.validationOnly ? '页面功能测试用例'
        : data.casePlan ? '项目分析与测试用例' : data.analysis ? '项目分析与评审' : '项目清单'
      : '登录测试用例与评审'
    const name = (customStem || autoStem || fallbackStem) + ext
    return new Response(bytes, { headers: {
      'Content-Type': asCsv ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="test-cases${ext}"; filename*=UTF-8''` + encodeURIComponent(name),
      'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
    } })
  }

  async function download(job, artifact, options = {}) {
    if (artifact === 'xlsx') return downloadWorkbook(job, false, options)
    if (artifact === 'csv') return downloadWorkbook(job, 'csv', options)
    if (artifact === 'xlsx-preview') return downloadWorkbook(job, true, options)
    if (artifact === 'diagnostics' || artifact === 'timeline-md') {
      const [data, caseHistory, batchHistory] = await Promise.all([status(job),
        possiblyMissing(fileIn(job, caseProgress)).then(JSON.parse),
        possiblyMissing(fileIn(job, caseBatchStatus)).then(JSON.parse)])
      const diag = diagnosticReport(job, data, caseHistory, batchHistory)
      if (artifact === 'timeline-md') {
        return new Response(timelineMarkdown(diag) + '\n', { headers: {
          'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': 'attachment; filename="test-timeline.md"',
          'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
        } })
      }
      return new Response(JSON.stringify(diag, null, 2) + '\n', { headers: {
        'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="test-diagnostics.json"',
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      } })
    }
    // 视频文件名随用例编号动态生成，取 evidence/video 下第一个 webm。
    if (artifact === 'video') {
      const { readdir } = await import('node:fs/promises')
      const folder = join(job.path, 'evidence', 'video')
      let files = []
      try { files = (await readdir(folder)).filter(name => name.endsWith('.webm')).sort() }
      catch (error) { if (error.code !== 'ENOENT') throw error }
      if (!files.length) return null
      const content = await fileIn(job, join('evidence', 'video', files[0]))
      return new Response(content, { headers: {
        'Content-Type': 'video/webm',
        'Content-Disposition': 'attachment; filename="' + files[0] + '"',
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      } })
    }
    const files = job.kind === 'project' || job.kind === 'full' ? projectArtifacts : artifacts
    const spec = Object.hasOwn(files, artifact) ? files[artifact] : null
    const content = spec && await possiblyMissing(fileIn(job, spec.path))
    return content === null ? null : new Response(content, { headers: {
      'Content-Type': spec.type,
      'Content-Disposition': 'attachment; filename="' + spec.path.split('/').at(-1) + '"',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    } })
  }

  async function summary(job) {
    const running = active.has(job.id)
    const [progress, cases, pages, pageRuns, plan] = await Promise.all(['workflow.json', caseProgress, projectPages, pageAnalysisStatus, casePlan]
      .map(name => possiblyMissing(fileIn(job, name)).then(JSON.parse)))
    const currentCases = job.pageSelection && Date.parse(progress?.time) > Date.parse(cases?.time) ? null : cases
    const stage = currentCases?.stage || progress?.stage || (running ? 'queued' : 'failed')
    return {
      id: job.id,
      workspaceId: job.workspaceId || '',
      sourcePath: job.sourcePath || '',
      outputPath: job.path || '',
      title: job.sourceTitle || '测试项目',
      focus: job.focus || '',
      pageCount: Array.isArray(pages) ? pages.length : 0,
      analyzedPageCount: pageRuns ? Object.keys(pageRuns).length : 0,
      caseCount: plan?.cases?.length ?? 0,
      stage: !running && !['awaiting_pages', 'complete', 'failed'].includes(stage) && !caseEndStages.has(stage)
        ? 'failed' : stage,
      running,
      time: currentCases?.time || progress?.time || job.createdAt,
      createdAt: job.createdAt,
    }
  }

  return { start, enqueueRetry, status, download, summary }
}
