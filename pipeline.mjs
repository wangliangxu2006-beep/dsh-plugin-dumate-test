/**
 * Unified 3-Stage Testing Pipeline Orchestrator:
 *   Stage 1: Test Cases (写测试用例)
 *   Stage 2: White-Box API Gate (接口测试 · 自动屏蔽删除类 · 失败自动熔断黑盒)
 *   Stage 3: Black-Box Auto Review (自动评审 · 浏览器复刻)
 *
 * Completely isolated under <projectDirectory>/runs/pipeline-runs/<id>/pipeline.json.
 * Existing 3 workbenches remain 100% untouched; cancelling/rolling back a pipeline
 * stops active execution cleanly without corrupting historical cases or reports.
 */

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

export class PipelineError extends Error {}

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

const normPath = p => String(p || '').trim().replace(/[\\/]+$/, '').toLowerCase()
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export function createPipelineManager({ projectDirectory, listAuthoringJobs, apiWhitebox, autoReview }) {
  const runsRoot = join(projectDirectory, 'runs', 'pipeline-runs')
  const activeTokens = new Map() // id -> { cancelled: boolean, autoReviewRunId: string }

  const runFileOf = id => {
    if (!id || !/^[a-f0-9-]{8,64}$/i.test(id)) throw new PipelineError('无效的流水线 ID。')
    return join(runsRoot, id, 'pipeline.json')
  }

  async function saveState(state) {
    state.updatedAt = new Date().toISOString()
    await writeJsonAtomic(runFileOf(state.id), state)
    return state
  }

  async function listPipelines() {
    await mkdir(runsRoot, { recursive: true })
    const entries = await readdir(runsRoot, { withFileTypes: true }).catch(() => [])
    const items = []
    for (const ent of entries) {
      if (!ent.isDirectory()) continue
      const data = await readJsonSafe(join(runsRoot, ent.name, 'pipeline.json'))
      if (!data) continue
      const running = activeTokens.has(data.id)
      items.push({ ...data, running })
    }
    items.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    return { runs: items }
  }

  async function getPipeline(id) {
    const data = await readJsonSafe(runFileOf(id))
    if (!data) throw new PipelineError('找不到该全链路流水线记录。')
    const running = activeTokens.has(id)
    if (!running && data.status === 'running') {
      data.status = 'cancelled'
      data.detail = '流水线已中断或已撤回。'
    }
    return { ...data, running }
  }

  async function findLinkedAssets(sourcePath) {
    const target = normPath(sourcePath)
    const [jobs, wbList, arList] = await Promise.all([
      listAuthoringJobs().catch(() => []),
      apiWhitebox.listRuns().then(r => r?.runs || []).catch(() => []),
      autoReview.listRuns().then(r => r?.runs || []).catch(() => []),
    ])
    const caseJob = jobs.find(j => normPath(j.sourcePath) === target && (j.caseCount || j.casePlan?.cases?.length))
      || jobs.find(j => normPath(j.sourcePath) === target)
      || null
    const wbRun = wbList.find(r => normPath(r.sourcePath) === target) || null
    const arRun = arList.find(r => normPath(r.sourcePath) === target) || null
    return { caseJob, wbRun, arRun }
  }

  async function runBlackboxStage(state, token, creds) {
    if (token.cancelled) return
    state.stages.blackbox = {
      status: 'running',
      detail: '正在同步测试用例并准备黑盒浏览器复刻…',
      runId: state.stages.blackbox?.runId || '',
      summary: null,
    }
    state.currentStage = 'blackbox'
    state.detail = '第 ③ 站：正在执行黑盒自动评审（浏览器真实复刻）…'
    await saveState(state)

    const { arRun, caseJob } = await findLinkedAssets(state.sourcePath)
    let arId = state.stages.blackbox?.runId || arRun?.id || ''
    if (!arId) {
      if (!caseJob) {
        state.stages.blackbox = {
          status: 'skipped',
          detail: '该项目尚未生成页面测试用例，已跳过黑盒复刻（可点击「去写测试用例」生成后再跑）。',
          runId: '',
          summary: null,
        }
        state.status = 'complete'
        state.detail = '白盒门禁已通过；尚未生成页面用例，已跳过黑盒复刻。'
        await saveState(state)
        return
      }
      const created = await autoReview.createRun({
        sourceType: 'job',
        sourceJobId: caseJob.id,
        title: `${state.sourceTitle} · 自动评审`,
        baseUrl: state.frontendUrl,
        loginPath: state.frontendLoginPath || '/login',
        adminUsername: creds.adminUsername || '',
        adminPassword: creds.adminPassword || '',
        normalUsername: creds.normalUsername || '',
        normalPassword: creds.normalPassword || '',
      })
      arId = created.id
    } else if (state.frontendUrl || creds.adminUsername) {
      await autoReview.updateConfig({
        id: arId,
        baseUrl: state.frontendUrl,
        loginPath: state.frontendLoginPath || '/login',
        adminUsername: creds.adminUsername || undefined,
        adminPassword: creds.adminPassword || undefined,
        normalUsername: creds.normalUsername || undefined,
        normalPassword: creds.normalPassword || undefined,
      }).catch(() => {})
    }

    token.autoReviewRunId = arId
    state.stages.blackbox.runId = arId
    await saveState(state)

    // 1. 若尚未生成 Playwright 脚本，自动先生成脚本
    let arDetail = await autoReview.getRunDetail(arId)
    const totalCases = arDetail.casesData?.cases?.length || 0
    const scriptedCount = Object.keys(arDetail.scriptsData?.scripts || {}).length
    if (totalCases > 0 && scriptedCount < totalCases) {
      state.stages.blackbox.detail = `正在为 ${totalCases - scriptedCount} 条未生成脚本的用例编写 Playwright 复刻脚本…`
      await saveState(state)
      await autoReview.startGenerateCode(arId).catch(() => {})
      for (let i = 0; i < 360; i++) {
        if (token.cancelled) {
          await autoReview.stopRun(arId).catch(() => {})
          return
        }
        await sleep(1200)
        arDetail = await autoReview.getRunDetail(arId)
        const gs = arDetail.genStatus
        if (gs) {
          state.stages.blackbox.detail = gs.detail || `脚本生成中 (${gs.completed || 0}/${gs.total || totalCases})…`
          await saveState(state)
        }
        if (!arDetail.running) break
      }
    }
    if (token.cancelled) return

    // 2. 启动黑盒浏览器执行（仅跑未通过/未跑用例，保留历史已通过记录）
    state.stages.blackbox.detail = '正在启动无头浏览器执行黑盒用例复刻并录制视频…'
    await saveState(state)
    await autoReview.startExecute(arId, {
      baseUrl: state.frontendUrl,
      loginPath: state.frontendLoginPath || '/login',
      adminUsername: creds.adminUsername || undefined,
      adminPassword: creds.adminPassword || undefined,
      normalUsername: creds.normalUsername || undefined,
      normalPassword: creds.normalPassword || undefined,
    })

    for (let i = 0; i < 600; i++) {
      if (token.cancelled) {
        await autoReview.stopRun(arId).catch(() => {})
        return
      }
      await sleep(1200)
      arDetail = await autoReview.getRunDetail(arId)
      const es = arDetail.execStatus
      if (es) {
        state.stages.blackbox.detail = es.detail || `黑盒执行中 (${es.completed || 0}/${es.total || totalCases})…`
        state.stages.blackbox.progress = { completed: es.completed || 0, total: es.total || totalCases }
        await saveState(state)
      }
      if (!arDetail.running) break
    }
    if (token.cancelled) return

    const resSummary = arDetail.resultsData?.summary || null
    const bbFailed = resSummary?.failed ?? 0
    state.stages.blackbox = {
      status: resSummary ? (bbFailed === 0 ? 'passed' : 'failed') : 'failed',
      detail: resSummary
        ? `黑盒复刻完成：通过 ${resSummary.passed} / 失败 ${resSummary.failed} / 需人工 ${resSummary.needsManual ?? 0}（通过率 ${resSummary.passRate}%）`
        : (arDetail.execStatus?.detail || '黑盒执行未产出结果，请点击进入自动评审查看日志。'),
      runId: arId,
      summary: resSummary,
    }
    state.status = bbFailed === 0 && resSummary ? 'complete' : 'failed'
    state.detail = bbFailed === 0 && resSummary
      ? '🎉 全链路测试全部通过！（用例就绪 → 白盒门禁通过 → 黑盒浏览器复刻通过）'
      : `🔴 黑盒复刻发现 ${bbFailed} 条失败用例，可点击进入自动评审查看录屏与 DeepSeek 根因修复。`
    await saveState(state)
  }

  async function startPipeline(body = {}) {
    const sourcePath = String(body.sourcePath || '').trim()
    if (!sourcePath) throw new PipelineError('请先选择要测试的项目目录。')
    const id = randomUUID()
    const now = new Date().toISOString()
    const sourceTitle = String(body.sourceTitle || basename(sourcePath) || '项目').trim()
    const gateEnabled = body.gateEnabled !== false
    const skipBlackbox = Boolean(body.skipBlackbox)
    const creds = {
      adminUsername: String(body.adminUsername || '').trim(),
      adminPassword: String(body.adminPassword || ''),
      normalUsername: String(body.normalUsername || '').trim(),
      normalPassword: String(body.normalPassword || ''),
    }

    const state = {
      id,
      title: `${sourceTitle} · 全链路测试`,
      sourcePath,
      sourceTitle,
      frontendUrl: String(body.frontendUrl || 'http://127.0.0.1:5175').trim(),
      backendUrl: String(body.backendUrl || 'http://127.0.0.1:8081').trim(),
      frontendLoginPath: String(body.frontendLoginPath || '/login').trim(),
      backendLoginPath: String(body.backendLoginPath || '/api/auth/login').trim(),
      gateEnabled,
      skipBlackbox,
      status: 'running', // running | gate_blocked | complete | failed | cancelled
      currentStage: 'cases',
      detail: '第 ① 站：正在核对项目已生成的测试用例资产…',
      createdAt: now,
      updatedAt: now,
      stages: {
        cases: { status: 'running', detail: '正在核对项目测试用例…', jobId: '', caseCount: 0, modules: [] },
        whitebox: { status: 'pending', detail: '等待进入白盒接口门禁…', runId: '', summary: null, failedSamples: [] },
        blackbox: { status: 'pending', detail: '等待白盒门禁放行后执行黑盒复刻…', runId: '', summary: null },
      },
    }

    const token = { cancelled: false, autoReviewRunId: '' }
    activeTokens.set(id, token)
    await saveState(state)

    void (async () => {
      try {
        // ========== Stage 1: 用例核对 ==========
        const { caseJob, wbRun } = await findLinkedAssets(sourcePath)
        if (token.cancelled) return
        const caseCount = caseJob?.caseCount || caseJob?.casePlan?.cases?.length || 0
        state.stages.cases = {
          status: caseCount > 0 ? 'passed' : 'warn',
          detail: caseCount > 0
            ? `已就绪 ${caseCount} 条页面测试用例（随时可点「去改用例」增删或微调）`
            : '当前尚未生成页面用例，将先执行第 ② 站白盒接口测试（可随时去「写测试用例」补充）',
          jobId: caseJob?.id || '',
          caseCount,
        }

        // ========== Stage 2: 白盒接口门禁（屏蔽 DELETE 删除类） ==========
        state.currentStage = 'whitebox'
        state.detail = '第 ② 站：正在执行白盒接口门禁（自动屏蔽所有删除类接口）…'
        state.stages.whitebox = {
          status: 'running',
          detail: `正在扫描并 16 路并发测试 ${state.backendUrl} 的安全接口…`,
          runId: wbRun?.id || '',
          summary: null,
          failedSamples: [],
        }
        await saveState(state)

        let wbId = wbRun?.id || ''
        if (!wbId) {
          const createdWb = await apiWhitebox.createRun({
            sourcePath,
            sourceTitle,
            baseUrl: state.backendUrl,
            loginPath: state.backendLoginPath,
            ...creds,
          })
          wbId = createdWb.id
        }
        state.stages.whitebox.runId = wbId
        await saveState(state)

        await apiWhitebox.executeCases(wbId, {
          runAll: true,
          baseUrl: state.backendUrl,
          loginPath: state.backendLoginPath,
          ...creds,
        })

        // 轮询白盒执行直到完成
        let wbDetail = null
        for (let i = 0; i < 300; i++) {
          if (token.cancelled) return
          await sleep(700)
          wbDetail = await apiWhitebox.getRunDetail(wbId)
          if (wbDetail.execStatus) {
            state.stages.whitebox.detail = wbDetail.execStatus.detail || '白盒接口并发测试中…'
            state.stages.whitebox.progress = {
              completed: wbDetail.execStatus.completed || 0,
              total: wbDetail.execStatus.total || 0,
            }
            await saveState(state)
          }
          if (!wbDetail.running) break
        }
        if (token.cancelled) return

        const wbSummary = wbDetail?.resultsData?.summary || null
        const wbFailedList = (wbDetail?.resultsData?.results || []).filter(r => r.status === 'failed')
        const wbExecFailed = wbDetail?.execStatus?.stage === 'failed'
        const wbFailedCount = wbSummary ? wbSummary.failed : (wbExecFailed ? 1 : 0)

        state.stages.whitebox = {
          status: wbExecFailed ? 'failed' : (wbFailedCount === 0 ? 'passed' : 'failed'),
          detail: wbExecFailed
            ? (wbDetail.execStatus.detail || '白盒接口连接或执行失败。')
            : `白盒门禁完成：通过 ${wbSummary?.passed ?? 0} / 失败 ${wbFailedCount} / 跳过 ${wbSummary?.skipped ?? 0}（通过率 ${wbSummary?.passRate ?? 0}%）`,
          runId: wbId,
          summary: wbSummary,
          failedSamples: wbFailedList.slice(0, 6).map(f => ({
            id: f.id,
            method: f.method,
            path: f.path,
            httpStatus: f.httpStatus,
            title: f.title,
          })),
        }

        // 白盒门禁熔断判定：开启门禁且存在白盒失败时，自动熔断不跑黑盒！
        if (gateEnabled && (wbExecFailed || wbFailedCount > 0)) {
          state.stages.blackbox = {
            status: 'blocked',
            detail: `⛔ 白盒门禁未通过（后端存在 ${wbFailedCount} 项失败），已自动熔断跳过黑盒测试以节省时间。修好后端或点「忽略门禁继续跑黑盒」即可继续。`,
            runId: '',
            summary: null,
          }
          state.status = 'gate_blocked'
          state.detail = `⛔ 白盒门禁拦截：检测到后端 ${wbFailedCount} 个接口异常，已自动熔断并跳过黑盒复刻！`
          await saveState(state)
          return
        }

        if (skipBlackbox) {
          state.stages.blackbox = {
            status: 'skipped',
            detail: '用户选择了仅跑白盒门禁，已跳过黑盒复刻。',
            runId: '',
            summary: null,
          }
          state.status = 'complete'
          state.detail = '✅ 白盒门禁全部通过！'
          await saveState(state)
          return
        }

        // ========== Stage 3: 黑盒自动评审（浏览器复刻） ==========
        await runBlackboxStage(state, token, creds)
      } catch (err) {
        if (!token.cancelled) {
          state.status = 'failed'
          state.detail = err?.message || '全链路流水线执行异常。'
          await saveState(state).catch(() => {})
        }
      } finally {
        activeTokens.delete(id)
      }
    })()

    return { ...state, running: true }
  }

  async function continueBlackbox(id, body = {}) {
    if (activeTokens.has(id)) throw new PipelineError('该流水线正在运行中。')
    const state = await readJsonSafe(runFileOf(id))
    if (!state) throw new PipelineError('找不到该全链路流水线记录。')
    const creds = {
      adminUsername: String(body.adminUsername || '').trim(),
      adminPassword: String(body.adminPassword || ''),
      normalUsername: String(body.normalUsername || '').trim(),
      normalPassword: String(body.normalPassword || ''),
    }
    const token = { cancelled: false, autoReviewRunId: '' }
    activeTokens.set(id, token)
    state.status = 'running'
    state.detail = '已手动放行门禁，正在启动第 ③ 站黑盒自动评审…'
    await saveState(state)

    void (async () => {
      try {
        await runBlackboxStage(state, token, creds)
      } catch (err) {
        if (!token.cancelled) {
          state.status = 'failed'
          state.detail = err?.message || '黑盒执行异常。'
          await saveState(state).catch(() => {})
        }
      } finally {
        activeTokens.delete(id)
      }
    })()

    return { ...state, running: true }
  }

  async function cancelAndRollback(id) {
    const token = activeTokens.get(id)
    if (token) {
      token.cancelled = true
      if (token.autoReviewRunId) {
        await autoReview.stopRun(token.autoReviewRunId).catch(() => {})
      }
      activeTokens.delete(id)
    }
    const state = await readJsonSafe(runFileOf(id))
    if (!state) throw new PipelineError('找不到该全链路流水线记录。')
    state.status = 'cancelled'
    state.detail = '↩️ 已安全撤回并停止本轮流水线（原有测试用例、白盒记录与黑盒历史均完整保留，未受影响）。'
    for (const key of ['cases', 'whitebox', 'blackbox']) {
      if (state.stages?.[key]?.status === 'running') {
        state.stages[key].status = 'cancelled'
        state.stages[key].detail = '已手动撤回停止'
      }
    }
    await saveState(state)
    return { ...state, running: false }
  }

  async function deletePipeline(id) {
    const token = activeTokens.get(id)
    if (token) {
      token.cancelled = true
      if (token.autoReviewRunId) await autoReview.stopRun(token.autoReviewRunId).catch(() => {})
      activeTokens.delete(id)
    }
    await rm(join(runsRoot, id), { recursive: true, force: true })
    return await listPipelines()
  }

  return {
    listPipelines,
    getPipeline,
    startPipeline,
    continueBlackbox,
    cancelAndRollback,
    deletePipeline,
  }
}
