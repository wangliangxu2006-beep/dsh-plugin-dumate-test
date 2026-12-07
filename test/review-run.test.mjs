// T22 评审执行与判定测试：verdict 纯函数、并发执行、超时隔离、取消、重试、人工改判、前置检查与路由端到端。
// 全部使用 stub 录制器，不启动 Chromium（R2 不伪造结果；测试只验证“没有结果就是未执行”）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'

import { AppError } from '../server/errors.mjs'
import { projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { precheck } from '../server/review/precheck.mjs'
import { getRun, runReview, setManualVerdict } from '../server/review/run.mjs'
import { judge, passRate, summarize, summarizeWithManual } from '../server/review/verdict.mjs'
import { readJson, writeJson } from '../server/store/json-file.mjs'
import { settingsFile } from '../server/store/settings.mjs'
import { createTaskQueue } from '../server/tasks/queue.mjs'
import { withStateDir } from './helpers/env.mjs'

const PROJECT_ID = 'p_review0001'
const FRONTEND_URL = 'http://127.0.0.1:5173'
const WORKBENCH = 'http://localhost/api/dumate-workbench'
const TERMINAL = ['succeeded', 'partial', 'failed', 'cancelled', 'interrupted']

function createLogger() {
  const record = () => undefined
  return { debug: record, info: record, warn: record, err: record }
}

const log = createLogger()

function makeCase(id, overrides = {}) {
  return {
    id,
    pageId: 'pg_01',
    title: `用例 ${id} 的业务场景`,
    priority: 'P1',
    category: '功能',
    precondition: '已登录测试账号',
    steps: ['打开页面', '执行操作'],
    expected: ['页面给出可观察的结果'],
    negative: false,
    origin: 'model',
    edited: false,
    included: true,
    ...overrides,
  }
}

function validSteps() {
  return [
    { op: 'goto', path: '/orders', label: '打开订单列表' },
    { op: 'expect_visible', selector: '#orderNo', label: '订单号输入框可见' },
  ]
}

function stepsEntry(steps = validSteps(), validation = { ok: true, issues: [] }) {
  return {
    generatedAt: '2026-12-07T00:00:00.000Z',
    model: '',
    edited: false,
    validation,
    steps,
  }
}

function runtimeStub(overrides = {}) {
  return {
    async status() {
      return { ready: true, problems: [], ...overrides }
    },
  }
}

function fetchOk() {
  return async () => ({ status: 200 })
}

async function writeProjectFile(policyOverrides = {}) {
  const now = new Date().toISOString()
  await writeJson(projectFile(PROJECT_ID, 'project.json'), {
    schemaVersion: 2,
    id: PROJECT_ID,
    name: '评审执行测试项目',
    createdAt: now,
    updatedAt: now,
    source: { kind: 'dir', path: process.cwd() },
    target: {
      frontendUrl: FRONTEND_URL,
      backendUrl: 'http://127.0.0.1:3000',
      login: {
        username: 'tester',
        hasPassword: false,
        path: '/api/auth/login',
        mode: 'json',
        source: 'manual',
        lastCheck: null,
      },
    },
    policy: {
      gate: 'off',
      caseMode: 'fast',
      reviewTimeoutSec: 60,
      retries: 1,
      autoLogin: true,
      ...policyOverrides,
    },
    stages: {},
  })
}

async function writeCasesFile(cases, version = 3, confirmedVersion = version) {
  await writeJson(projectFile(PROJECT_ID, 'design', 'cases.json'), {
    schemaVersion: 2,
    version,
    confirmedVersion,
    nextNumber: cases.length + 1,
    cases,
  })
}

async function writeStepsFile(items) {
  await writeJson(projectFile(PROJECT_ID, 'review', 'steps.json'), {
    schemaVersion: 2,
    basedOnCasesVersion: 3,
    items,
  })
}

async function writeSettingsFile(concurrency = 2) {
  await writeJson(settingsFile(), { schemaVersion: 2, review: { concurrency } })
}

/**
 * 建一个可评审的项目：项目文件、已定稿 cases.json、每条用例都校验通过的 steps.json、settings。
 * runtime 与 fetchImpl 以桩的形式返回，供 runReview / precheck 注入。
 */
async function setupProject(options = {}) {
  const cases = options.cases ?? [
    makeCase('C-0001'),
    makeCase('C-0002'),
    makeCase('C-0003'),
  ]
  const policy = options.policy ?? {}
  const entries = {}
  for (const item of cases) {
    const provided = options.steps && Object.prototype.hasOwnProperty.call(options.steps, item.id)
    entries[item.id] = provided ? options.steps[item.id] : stepsEntry()
  }
  await writeProjectFile(policy)
  await writeCasesFile(cases, options.version ?? 3)
  await writeStepsFile(options.stepsItems ?? entries)
  await writeSettingsFile(options.concurrency ?? 2)
  return {
    projectId: PROJECT_ID,
    cases,
    runtime: options.runtime ?? runtimeStub(),
    fetchImpl: options.fetchImpl ?? fetchOk(),
  }
}

function successOutcome(caseDef, steps, options = {}) {
  const relaxed = new Set(options.relaxedIndexes ?? [])
  return {
    result: {
      caseId: caseDef.id,
      steps: steps.map((step, index) => ({
        index: index + 1,
        op: step.op,
        label: step.label,
        status: relaxed.has(index) ? 'relaxed' : 'ok',
        ms: 12,
        screenshot: '',
        error: '',
        relax: relaxed.has(index) ? { rule: 'empty_state_visible', detail: '页面显示「暂无数据」' } : null,
      })),
      positiveFailure: options.positiveFailure ?? null,
      failedResponses: [],
      video: '',
      log: '',
      durationMs: 25,
    },
    meta: { kind: 'ok' },
  }
}

function failedOutcome(caseDef, steps) {
  return {
    result: {
      caseId: caseDef.id,
      steps: steps.map((step, index) => ({
        index: index + 1,
        op: step.op,
        label: step.label,
        status: index === steps.length - 1 ? 'failed' : 'ok',
        ms: 10,
        screenshot: '',
        error: index === steps.length - 1 ? '目标元素不存在' : '',
        relax: null,
      })),
      positiveFailure: null,
      failedResponses: [],
      video: '',
      log: '',
      durationMs: 8,
    },
    meta: { kind: 'ok' },
  }
}

function createCtl(controller = new AbortController()) {
  const state = { logs: [], progress: [], resultRef: '' }
  return {
    controller,
    state,
    signal: controller.signal,
    progress: (done, current) => state.progress.push([done, current]),
    log: line => state.logs.push(line),
    setResultRef: ref => { state.resultRef = ref },
    isCancelled: () => controller.signal.aborted,
  }
}

function depsOf(setup, recorder) {
  return {
    log,
    runtime: setup.runtime,
    fetchImpl: setup.fetchImpl,
    recorder,
  }
}

async function call(router, body) {
  const response = await router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: response.status, body: await response.json() }
}

async function waitForTask(queue, taskId, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const task = await queue.get(taskId)
    if (task && TERMINAL.includes(task.status)) return task
    if (Date.now() > deadline) throw new Error(`等待任务 ${taskId} 进入终态超时。`)
    await sleep(10)
  }
}

async function waitForDone(queue, taskId, minDone, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const task = await queue.get(taskId)
    if (task && task.progress.done >= minDone) return task
    if (Date.now() > deadline) throw new Error(`等待任务 ${taskId} 进度超时。`)
    await sleep(5)
  }
}

async function waitForRun(predicate, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      const run = await getRun(PROJECT_ID, undefined, { log })
      if (predicate(run)) return run
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error
    }
    if (Date.now() > deadline) throw new Error('等待运行记录达到预期状态超时。')
    await sleep(10)
  }
}

async function expectCode(code, promise, messagePattern) {
  await assert.rejects(promise, error => {
    assert.ok(error instanceof AppError, `应抛出 AppError，实际是：${error}`)
    assert.equal(error.code, code)
    if (messagePattern) assert.match(error.message, messagePattern)
    return true
  })
}

test('verdict.judge：没有结果、空步骤、失败步、正向失败与放宽规则', () => {
  const caseDef = { id: 'C-0001', title: '查询订单', negative: false }
  const okStep = { index: 1, op: 'goto', label: '打开页面', status: 'ok' }
  const failedStep = { index: 2, op: 'click', label: '点击查询', status: 'failed', error: '按钮不可见' }

  assert.deepEqual(judge(caseDef, null), {
    status: 'not_run',
    error: '执行器没有返回结果（可能超时或崩溃），本条未执行',
  })
  assert.deepEqual(judge(caseDef, { steps: [] }), { status: 'not_run', error: '没有执行步骤' })
  assert.equal(judge(caseDef, { steps: [okStep, failedStep] }).status, 'failed')
  assert.equal(judge(caseDef, { steps: [okStep, failedStep] }).error, '按钮不可见')
  assert.equal(judge(caseDef, { steps: [{ status: 'weird' }] }).status, 'not_run')

  const positiveFailure = { kind: 'http_5xx', detail: '/api/orders' }
  const positive = judge(caseDef, { steps: [okStep], positiveFailure })
  assert.equal(positive.status, 'failed')
  assert.equal(positive.error, '页面出现服务器错误（同源接口返回 HTTP ≥500）')

  const negativeCase = { ...caseDef, negative: true }
  assert.equal(judge(negativeCase, { steps: [okStep], positiveFailure }).status, 'passed')

  const passed = judge(caseDef, { steps: [okStep] })
  assert.equal(passed.status, 'passed')

  const relaxed = judge(caseDef, {
    steps: [okStep, { index: 2, status: 'relaxed', relax: { rule: 'empty_state_visible', detail: '暂无数据' } }],
  })
  assert.equal(relaxed.status, 'conditional')
  assert.deepEqual(relaxed.relaxations, [
    { stepIndex: 2, rule: 'empty_state_visible', detail: '暂无数据' },
  ])

  const errorText = judge(caseDef, {
    steps: [okStep],
    positiveFailure: { kind: 'error_text', detail: '请求失败' },
  })
  assert.equal(errorText.status, 'failed')
  assert.match(errorText.error, /页面出现错误提示文本：请求失败/)
})

test('单条用例超时不影响其他用例：其余结果正常保存，超时那条为 not_run', async () => {
  await withStateDir(async () => {
    const setup = await setupProject({ policy: { retries: 0 } })
    const recorder = async ({ caseDef, steps }) => {
      if (caseDef.id === 'C-0002') return { result: null, meta: { kind: 'timeout' } }
      return successOutcome(caseDef, steps, caseDef.id === 'C-0003' ? { relaxedIndexes: [1] } : {})
    }
    const ctl = createCtl()
    const result = await runReview({ projectId: PROJECT_ID, deps: depsOf(setup, recorder), ctl })
    assert.equal(result.status, 'partial')

    const run = await getRun(PROJECT_ID, undefined, { log })
    assert.equal(run.status, 'partial')
    assert.equal(run.results['C-0001'].status, 'passed')
    assert.equal(run.results['C-0003'].status, 'conditional')
    assert.equal(run.results['C-0002'].status, 'not_run')
    assert.match(run.results['C-0002'].error, /执行超时/)
    assert.equal(run.summary.passed, 1)
    assert.equal(run.summary.conditional, 1)
    assert.equal(run.summary.not_run, 1)
    assert.equal(run.summary.executed, 2)
    assert.equal(run.summary.passRate, 0.5)
  })
})

test('stub 录制器什么都不输出：用例只能 not_run，绝不出现 passed', async () => {
  await withStateDir(async () => {
    const setup = await setupProject()
    const recorder = async () => ({ result: null, meta: { kind: 'invalid_output', detail: '没有输出' } })
    const ctl = createCtl()
    const result = await runReview({ projectId: PROJECT_ID, deps: depsOf(setup, recorder), ctl })
    assert.equal(result.status, 'partial')

    const run = await getRun(PROJECT_ID, undefined, { log })
    const statuses = Object.values(run.results).map(item => item.status)
    assert.deepEqual(statuses, ['not_run', 'not_run', 'not_run'])
    assert.equal(run.summary.passed, 0)
    assert.equal(run.summary.passRate, null)
    for (const item of Object.values(run.results)) {
      assert.equal(item.error, '执行器没有返回结果（可能超时或崩溃），本条未执行')
    }
  })
})

test('执行过程中取消：已完成保留，其余 not_run，任务 cancelled', async () => {
  await withStateDir(async stateDir => {
    const cases = ['C-0001', 'C-0002', 'C-0003', 'C-0004', 'C-0005'].map(id => makeCase(id))
    const setup = await setupProject({ cases })
    const recorder = async ({ caseDef, steps }) => {
      await sleep(80)
      return successOutcome(caseDef, steps)
    }
    const queue = createTaskQueue({ stateDir, logger: log })
    const task = await queue.submit({
      projectId: PROJECT_ID,
      kind: 'review.run',
      label: '评审执行 · 5 条用例',
      total: cases.length,
      run: control => runReview({ projectId: PROJECT_ID, deps: depsOf(setup, recorder), ctl: control }),
    })

    await waitForDone(queue, task.id, 1)
    await queue.cancel(task.id)
    const run = await waitForRun(item => item.status === 'cancelled')
    const values = Object.values(run.results)
    const finished = values.filter(item => ['passed', 'conditional', 'failed'].includes(item.status))
    const unfinished = values.filter(item => !['passed', 'conditional', 'failed'].includes(item.status))
    assert.ok(finished.length >= 1, '取消前已完成的结果应保留')
    assert.ok(unfinished.length >= 1, '取消后应还有未执行的用例')
    for (const item of unfinished) {
      assert.equal(item.status, 'not_run')
      assert.match(item.error, /任务已取消/)
    }

    const saved = await queue.get(task.id)
    assert.equal(saved.status, 'cancelled')
  })
})

test('passRate 口径：排除 not_run、skipped、blocked，conditional 不计入通过', () => {
  const results = {
    'C-0001': { status: 'passed' },
    'C-0002': { status: 'passed' },
    'C-0003': { status: 'conditional' },
    'C-0004': { status: 'failed' },
    'C-0005': { status: 'not_run' },
    'C-0006': { status: 'skipped' },
    'C-0007': { status: 'blocked' },
  }
  const summary = summarize(results)
  assert.equal(summary.passed, 2)
  assert.equal(summary.conditional, 1)
  assert.equal(summary.failed, 1)
  assert.equal(summary.executed, 4)
  assert.equal(summary.passRate, 0.5)
  assert.equal(passRate({ passed: 2, conditional: 1, failed: 1 }), 0.5)
  assert.equal(passRate({ passed: 0, conditional: 0, failed: 0 }), null)
  assert.equal(summarize({}).executed, 0)
  assert.equal(summarize({}).passRate, null)
  assert.equal(summarize([{ status: 'passed' }, { status: 'skipped' }]).passRate, 1)

  const withManual = summarizeWithManual({
    'C-0001': { status: 'failed', manualVerdict: { status: 'passed' } },
    'C-0002': { status: 'passed', manualVerdict: null },
  })
  assert.equal(withManual.raw.failed, 1)
  assert.equal(withManual.raw.passed, 1)
  assert.equal(withManual.adjusted.passed, 2)
  assert.equal(withManual.adjusted.failed, 0)
})

test('前置检查 5 项：未定稿、门禁、运行环境、前端不可达、缺步骤分别报错', async () => {
  await withStateDir(async () => {
    const deps = { log, runtime: runtimeStub(), fetchImpl: fetchOk() }

    // 1. 用例未定稿
    await setupProject()
    await writeCasesFile([makeCase('C-0001')], 3, 0)
    await expectCode('STAGE_LOCKED', precheck(PROJECT_ID, { deps }), /用例还没有定稿/)

    // 2. 门禁拦截
    await setupProject({ policy: { gate: 'strict' } })
    await writeJson(projectFile(PROJECT_ID, 'apitest', 'runs', 'r_20261207T000000_aaaa.json'), {
      schemaVersion: 2,
      id: 'r_20261207T000000_aaaa',
      kind: 'apitest',
      projectId: PROJECT_ID,
      startedAt: '2026-12-07T00:00:00.000Z',
      finishedAt: '2026-12-07T00:00:01.000Z',
      status: 'partial',
      summary: { read: 1, write: 0, blocked: 0, passed: 0, failed: 1, skipped: 0, not_run: 0, executed: 1, total: 1 },
      results: [{ endpointId: 'e0000001', method: 'GET', path: '/api/orders', status: 'failed' }],
    })
    await expectCode('GATE_BLOCKED', precheck(PROJECT_ID, { deps }))

    // 3. 运行环境未就绪
    await setupProject({ runtime: runtimeStub({ ready: false, problems: ['尚未下载 Chromium。'] }) })
    await expectCode('RUNTIME_MISSING', precheck(PROJECT_ID, {
      deps: { log, runtime: runtimeStub({ ready: false, problems: ['尚未下载 Chromium。'] }), fetchImpl: fetchOk() },
    }))

    // 4. 前端不可达
    await setupProject({ fetchImpl: async () => ({ status: 500 }) })
    await assert.rejects(precheck(PROJECT_ID, {
      deps: { log, runtime: runtimeStub(), fetchImpl: async () => ({ status: 500 }) },
    }), error => {
      assert.equal(error.code, 'TARGET_UNREACHABLE')
      assert.match(error.message, /127\.0\.0\.1:5173/)
      return true
    })

    // 5. 缺步骤 / 校验未通过
    await setupProject({
      stepsItems: {
        'C-0002': stepsEntry(),
        'C-0003': stepsEntry(validSteps(), { ok: false, issues: ['第 1 步缺少 path。'] }),
      },
    })
    await assert.rejects(precheck(PROJECT_ID, { deps }), error => {
      assert.equal(error.code, 'BAD_INPUT')
      assert.match(error.message, /C-0001/)
      assert.match(error.message, /C-0003/)
      assert.match(error.message, /请先生成执行步骤/)
      return true
    })

    // 全部满足时返回目标用例
    await setupProject()
    const context = await precheck(PROJECT_ID, { deps })
    assert.deepEqual(context.includedCaseIds, ['C-0001', 'C-0002', 'C-0003'])
  })
})

test('重试：超时后重试成功记录 attempts=2，断言失败不重试', async () => {
  await withStateDir(async () => {
    const setup = await setupProject({ cases: [makeCase('C-0001'), makeCase('C-0002')] })
    let firstCalls = 0
    let failedCalls = 0
    const recorder = async ({ caseDef, steps }) => {
      if (caseDef.id === 'C-0001') {
        firstCalls += 1
        return firstCalls === 1
          ? { result: null, meta: { kind: 'timeout' } }
          : successOutcome(caseDef, steps)
      }
      failedCalls += 1
      return failedOutcome(caseDef, steps)
    }
    const ctl = createCtl()
    await runReview({ projectId: PROJECT_ID, deps: depsOf(setup, recorder), ctl })

    const run = await getRun(PROJECT_ID, undefined, { log })
    assert.equal(run.results['C-0001'].status, 'passed')
    assert.equal(run.results['C-0001'].attempts, 2)
    assert.equal(firstCalls, 2)
    assert.equal(run.results['C-0002'].status, 'failed')
    assert.equal(run.results['C-0002'].attempts, 1)
    assert.equal(failedCalls, 1)
    assert.equal(run.summary.failed, 1)
  })
})

test('人工改判只写 manualVerdict，不改原 status，并同时返回原始与改判统计', async () => {
  await withStateDir(async () => {
    const setup = await setupProject({ cases: [makeCase('C-0001'), makeCase('C-0002')] })
    const recorder = async ({ caseDef, steps }) => (
      caseDef.id === 'C-0001' ? failedOutcome(caseDef, steps) : successOutcome(caseDef, steps)
    )
    const ctl = createCtl()
    await runReview({ projectId: PROJECT_ID, deps: depsOf(setup, recorder), ctl })
    const run = await getRun(PROJECT_ID, undefined, { log })
    assert.equal(run.results['C-0001'].status, 'failed')

    const adjusted = await setManualVerdict({
      projectId: PROJECT_ID,
      runId: run.id,
      caseId: 'C-0001',
      status: 'passed',
      reason: '误报',
      deps: { log },
    })
    assert.equal(adjusted.status, 'failed')
    assert.equal(adjusted.manualVerdict.status, 'passed')
    assert.equal(adjusted.manualVerdict.reason, '误报')
    assert.equal(adjusted.summary.raw.failed, 1)
    assert.equal(adjusted.summary.raw.passed, 1)
    assert.equal(adjusted.summary.adjusted.failed, 0)
    assert.equal(adjusted.summary.adjusted.passed, 2)

    const stored = await readJson(projectFile(PROJECT_ID, 'review', 'runs', run.id, 'run.json'))
    assert.equal(stored.results['C-0001'].status, 'failed')
    assert.equal(stored.results['C-0001'].manualVerdict.status, 'passed')
  })
})

test('运行记录结构、阶段 lastRunId 与 history 写入', async () => {
  await withStateDir(async () => {
    const setup = await setupProject({ cases: [makeCase('C-0001'), makeCase('C-0002')] })
    const recorder = async ({ caseDef, steps }) => {
      const outcome = successOutcome(caseDef, steps)
      outcome.result.steps = outcome.result.steps.map(step => ({
        ...step,
        screenshot: `evidence/${caseDef.id}/01.png`,
      }))
      outcome.result.video = `evidence/${caseDef.id}/video.webm`
      outcome.result.log = `evidence/${caseDef.id}/log.txt`
      return outcome
    }
    const ctl = createCtl()
    await runReview({ projectId: PROJECT_ID, deps: depsOf(setup, recorder), ctl })

    const run = await getRun(PROJECT_ID, undefined, { log })
    assert.equal(ctl.state.resultRef, `review/runs/${run.id}`)
    assert.equal(run.schemaVersion, 2)
    assert.match(run.id, /^r_[0-9]{8}T[0-9]{6}_[a-f0-9]{4}$/)
    assert.ok(run.startedAt)
    assert.ok(run.finishedAt)
    assert.equal(run.status, 'succeeded')
    assert.equal(run.target.frontendUrl, FRONTEND_URL)
    assert.equal(run.target.reachable, true)
    assert.equal(run.casesVersion, 3)
    assert.equal(run.summary.passed, 2)
    assert.equal(run.summary.executed, 2)
    assert.equal(run.summary.passRate, 1)

    const result = run.results['C-0001']
    assert.equal(result.status, 'passed')
    assert.equal(typeof result.durationMs, 'number')
    assert.ok(Array.isArray(result.steps))
    assert.equal(result.error, '')
    assert.equal(result.video, 'evidence/C-0001/video.webm')
    assert.equal(result.log, 'evidence/C-0001/log.txt')
    assert.equal(result.manualVerdict, null)
    assert.equal(result.attempts, 1)

    const project = await readJson(projectFile(PROJECT_ID, 'project.json'))
    assert.equal(project.stages.review.lastRunId, run.id)

    const history = await readFile(projectFile(PROJECT_ID, 'history.jsonl'), 'utf8')
    assert.match(history, /"type":"review\.run"/)
    assert.match(history, /评审执行 · 通过 2/)
  })
})

test('router 端到端：review.run 返回 202，轮询到终态后 getRun 可读且默认取最近一次', async () => {
  await withStateDir(async stateDir => {
    const setup = await setupProject()
    const recorder = async ({ caseDef, steps }) => successOutcome(caseDef, steps)
    const queue = createTaskQueue({ stateDir, logger: log })
    const router = createRouter({
      queue,
      log,
      runtime: setup.runtime,
      fetchImpl: setup.fetchImpl,
      recorder,
    })

    const submitted = await call(router, { action: 'review.run', projectId: PROJECT_ID })
    assert.equal(submitted.status, 202)
    const taskId = submitted.body.data.taskId
    assert.ok(taskId)

    const task = await waitForTask(queue, taskId)
    assert.ok(['succeeded', 'partial'].includes(task.status))
    assert.ok(task.resultRef.startsWith('review/runs/'))

    const runId = task.resultRef.split('/').pop()
    const got = await call(router, { action: 'review.getRun', projectId: PROJECT_ID, runId })
    assert.equal(got.status, 200)
    assert.equal(got.body.data.id, runId)
    assert.equal(got.body.data.results['C-0001'].status, 'passed')

    const latest = await call(router, { action: 'review.getRun', projectId: PROJECT_ID })
    assert.equal(latest.status, 200)
    assert.equal(latest.body.data.id, runId)

    const manual = await call(router, {
      action: 'review.setManualVerdict',
      projectId: PROJECT_ID,
      runId,
      caseId: 'C-0001',
      status: 'failed',
      reason: '人工复核后判定失败',
    })
    assert.equal(manual.status, 200)
    assert.equal(manual.body.data.status, 'passed')
    assert.equal(manual.body.data.manualVerdict.status, 'failed')
    assert.equal(manual.body.data.summary.raw.passed, 3)
    assert.equal(manual.body.data.summary.adjusted.failed, 1)
  })
})
