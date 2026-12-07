// T18 接口失败诊断测试：宿主会话、模型池退回、只诊断失败结果、失败不写分析、路由端到端。
// 每个测试使用独立状态目录与临时源码目录；不依赖宿主进程与网络。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import {
  diagnoseEndpoint,
  findFailedResult,
  readRunRecord,
} from '../server/apitest/diagnose.mjs'
import { ANTI_INJECTION } from '../server/apitest/prompts.mjs'
import { createHostSession } from '../server/models/host-session.mjs'
import { projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { readJson, writeJson } from '../server/store/json-file.mjs'
import { createProject } from '../server/store/projects.mjs'
import { createTaskQueue } from '../server/tasks/queue.mjs'
import { getSessionSource } from '../readonly-tools.mjs'
import { createFakeCtx } from './helpers/fake-ctx.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'
const RUN_ID = 'r_20261207T000000_abcd'
const ENDPOINT_ID = 'ep_orders'
const SOURCE_FILE = 'OrderController.java'
const SOURCE_LINE = 41
const SOURCE_MARK = 'String orderId = request.getParameter("id");'
const HOST_REPLY = '一、原因：参数校验失败\n二、相关代码位置：OrderController.java:41\n三、修改建议：补充参数校验'
const MODEL_REPLY = '一、原因：空指针\n二、相关代码位置：OrderController.java:41\n三、修改建议：先判断订单号是否为空'

function createLogger() {
  const record = () => undefined
  return { debug: record, info: record, warn: record, err: record }
}

function makeCtl() {
  const state = { logs: [], resultRef: '' }
  return {
    state,
    signal: undefined,
    progress: (done, current) => {
      state.progress = { done, current }
    },
    log: line => state.logs.push(line),
    setResultRef: value => {
      state.resultRef = value
    },
  }
}

/** 临时源码目录：第 41 行放一句可断言的代码，前后行用注释填充。 */
async function makeSource() {
  const dir = await makeTempDir('zhice-diagnose-source-')
  const lines = []
  for (let number = 1; number <= 80; number += 1) lines.push(`// 第 ${number} 行`)
  lines[SOURCE_LINE - 1] = SOURCE_MARK
  await writeFile(join(dir, SOURCE_FILE), lines.join('\n') + '\n', 'utf8')
  return dir
}

async function makeProject(sourceDir) {
  return await createProject({
    name: '接口诊断项目',
    source: { kind: 'dir', path: sourceDir },
    frontendUrl: 'http://127.0.0.1:5173',
  })
}

/** 写扫描结果与接口用例：提供来源 file:line 与路径参数。 */
async function seedInputs(projectId) {
  await writeJson(projectFile(projectId, 'apitest', 'catalog.json'), {
    schemaVersion: 2,
    scannedAt: '2026-12-07T00:00:00.000Z',
    frameworks: ['spring'],
    detectedLoginPath: '',
    truncated: false,
    endpoints: [{
      id: ENDPOINT_ID,
      method: 'GET',
      path: '/api/orders/{id}',
      file: SOURCE_FILE,
      line: SOURCE_LINE,
      framework: 'spring',
      pathParams: ['id'],
      kind: 'query',
    }],
  })
  await writeJson(projectFile(projectId, 'apitest', 'cases.json'), {
    schemaVersion: 2,
    cases: [{
      id: 'ac_orders',
      endpointId: ENDPOINT_ID,
      method: 'GET',
      path: '/api/orders/{id}',
      pathParams: { id: '1' },
      body: null,
      headers: {},
    }],
  })
}

function makeResult(overrides = {}) {
  return {
    endpointId: ENDPOINT_ID,
    caseId: 'ac_orders',
    method: 'GET',
    path: '/api/orders/{id}',
    url: 'http://127.0.0.1:8080/api/orders/1',
    status: 'failed',
    httpStatus: 500,
    durationMs: 12,
    reason: '服务端返回 HTTP 500，接口执行出错。',
    request: { method: 'GET', url: 'http://127.0.0.1:8080/api/orders/1', headersMasked: {} },
    response: { status: 500, contentType: 'application/json', bodyPreview: '{"error":"订单不存在"}' },
    ...overrides,
  }
}

/** 写一份运行记录；默认只有一条失败结果。 */
async function seedRun(projectId, result = makeResult()) {
  const run = {
    schemaVersion: 2,
    id: RUN_ID,
    kind: 'apitest',
    projectId,
    startedAt: '2026-12-07T00:00:00.000Z',
    finishedAt: '2026-12-07T00:00:05.000Z',
    status: result.status === 'failed' ? 'partial' : 'succeeded',
    summary: { read: 1, write: 0, blocked: 0, passed: result.status === 'passed' ? 1 : 0, failed: result.status === 'failed' ? 1 : 0, skipped: 0, not_run: 0, executed: 1 },
    results: [result],
  }
  await writeJson(projectFile(projectId, 'apitest', 'runs', `${RUN_ID}.json`), run)
  return run
}

async function storedRun(projectId) {
  return await readJson(projectFile(projectId, 'apitest', 'runs', `${RUN_ID}.json`), null)
}

async function call(router, body) {
  const response = await router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: response.status, body: await response.json() }
}

async function waitForTask(queue, taskId, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  const terminal = ['succeeded', 'partial', 'failed', 'cancelled', 'interrupted']
  for (;;) {
    const task = await queue.get(taskId)
    if (task && terminal.includes(task.status)) return task
    if (Date.now() > deadline) throw new Error(`等待任务 ${taskId} 进入终态超时。`)
    await sleep(10)
  }
}

test('宿主会话路径：诊断写入运行记录，会话创建一次并在结束后清理', async () => {
  await withStateDir(async stateDir => {
    const sourceDir = await makeSource()
    try {
      const project = await makeProject(sourceDir)
      await seedInputs(project.id)
      await seedRun(project.id)

      const ctx = createFakeCtx({ sessionReplies: [HOST_REPLY] })
      const hostSession = createHostSession({ ctx, stateDir, log: createLogger() })
      const ctl = makeCtl()
      const result = await diagnoseEndpoint({
        projectId: project.id,
        runId: RUN_ID,
        endpointId: ENDPOINT_ID,
        deps: { log: createLogger(), ctx, hostSession },
        ctl,
      })

      assert.equal(result.generatedBy, 'model')
      assert.equal(result.text, HOST_REPLY)
      assert.ok(result.model.trim().length > 0)
      assert.equal(ctl.state.resultRef, `apitest/runs/${RUN_ID}.json`)

      const run = await storedRun(project.id)
      const diagnosis = run.diagnosis[ENDPOINT_ID]
      assert.equal(diagnosis.generatedBy, 'model')
      assert.equal(diagnosis.text, HOST_REPLY)
      assert.ok(diagnosis.model.trim().length > 0)
      assert.equal(Number.isNaN(Date.parse(diagnosis.at)), false)

      const fake = ctx.__fake.state
      assert.equal(fake.createdSessions.length, 1)
      assert.equal(fake.sessionCloses.length, 1)
      assert.equal(fake.sessionCloses[0], fake.createdSessions[0].id)
      assert.equal(getSessionSource(fake.createdSessions[0].id), '')

      const prompt = fake.sessionPrompts[0].text
      assert.ok(prompt.includes('接口：GET /api/orders/{id}'))
      assert.ok(prompt.includes(`来源：${SOURCE_FILE}:${SOURCE_LINE}`))
      assert.ok(prompt.includes('失败原因：服务端返回 HTTP 500'))
      assert.ok(prompt.includes(ANTI_INJECTION))
      assert.ok(prompt.includes('证据不足'))
      assert.ok(fake.sessionRenames.some(item => item.title.includes('接口诊断')))
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('没有宿主会话时退回模型池，提示词里带源码前后各 40 行', async () => {
  await withStateDir(async () => {
    const sourceDir = await makeSource()
    try {
      const project = await makeProject(sourceDir)
      await seedInputs(project.id)
      await seedRun(project.id)

      const calls = []
      const ctl = makeCtl()
      const result = await diagnoseEndpoint({
        projectId: project.id,
        runId: RUN_ID,
        endpointId: ENDPOINT_ID,
        deps: {
          log: createLogger(),
          callModel: async (task, prompt) => {
            calls.push({ task, prompt })
            return { reply: MODEL_REPLY, modelName: '自配模型 A' }
          },
        },
        ctl,
      })

      assert.equal(calls.length, 1)
      assert.equal(calls[0].task, 'diagnose')
      assert.ok(calls[0].prompt.includes(SOURCE_MARK))
      assert.ok(calls[0].prompt.includes('41: ' + SOURCE_MARK))
      assert.ok(calls[0].prompt.includes('1: // 第 1 行'))
      assert.ok(calls[0].prompt.includes('80: // 第 80 行'))
      assert.ok(calls[0].prompt.includes(`来源：${SOURCE_FILE}:${SOURCE_LINE}`))
      assert.ok(calls[0].prompt.includes(ANTI_INJECTION))
      assert.equal(result.text, MODEL_REPLY)
      assert.equal(result.generatedBy, 'model')

      const run = await storedRun(project.id)
      assert.equal(run.diagnosis[ENDPOINT_ID].text, MODEL_REPLY)
      assert.equal(run.diagnosis[ENDPOINT_ID].model, '自配模型 A')
      assert.equal(run.diagnosis[ENDPOINT_ID].generatedBy, 'model')
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('只诊断失败的接口结果：非失败、接口不存在、运行记录不存在都会被拒绝', async () => {
  await withStateDir(async () => {
    const sourceDir = await makeSource()
    try {
      const project = await makeProject(sourceDir)
      await seedInputs(project.id)
      await seedRun(project.id, makeResult({ status: 'passed', httpStatus: 200, reason: '' }))

      await assert.rejects(
        diagnoseEndpoint({ projectId: project.id, runId: RUN_ID, endpointId: ENDPOINT_ID, deps: { log: createLogger() } }),
        error => error.code === 'BAD_INPUT' && error.message.includes('只有失败的接口结果才能诊断。'),
      )
      await assert.rejects(
        diagnoseEndpoint({ projectId: project.id, runId: RUN_ID, endpointId: 'ep_missing', deps: { log: createLogger() } }),
        error => error.code === 'NOT_FOUND',
      )
      await assert.rejects(
        diagnoseEndpoint({ projectId: project.id, runId: 'r_missing', endpointId: ENDPOINT_ID, deps: { log: createLogger() } }),
        error => error.code === 'NOT_FOUND',
      )

      const run = await storedRun(project.id)
      assert.throws(() => findFailedResult(run, ENDPOINT_ID), error => error.code === 'BAD_INPUT')
      await assert.rejects(readRunRecord(project.id, 'r_missing'), error => error.code === 'NOT_FOUND')
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('模型失败时不写 diagnosis，只抛出中文错误', async () => {
  await withStateDir(async () => {
    const sourceDir = await makeSource()
    try {
      const project = await makeProject(sourceDir)
      await seedInputs(project.id)
      await seedRun(project.id)

      await assert.rejects(
        diagnoseEndpoint({
          projectId: project.id,
          runId: RUN_ID,
          endpointId: ENDPOINT_ID,
          deps: {
            log: createLogger(),
            callModel: async () => {
              throw new Error('模型服务暂时不可用')
            },
          },
        }),
        error => error.code === 'MODEL_UNAVAILABLE' && error.message.includes('接口诊断失败'),
      )

      const run = await storedRun(project.id)
      assert.equal('diagnosis' in run, false)
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('apitest.diagnose 路由返回 202，任务完成后运行记录里有诊断', async () => {
  await withStateDir(async stateDir => {
    const sourceDir = await makeSource()
    try {
      const project = await makeProject(sourceDir)
      await seedInputs(project.id)
      await seedRun(project.id)

      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      let calls = 0
      const router = createRouter({
        queue,
        callModel: async task => {
          calls += 1
          assert.equal(task, 'diagnose')
          return { reply: MODEL_REPLY, modelName: '自配模型 A' }
        },
      })

      const submitted = await call(router, {
        action: 'apitest.diagnose',
        projectId: project.id,
        runId: RUN_ID,
        endpointId: ENDPOINT_ID,
      })
      assert.equal(submitted.status, 202)
      assert.ok(submitted.body.data.taskId)

      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'succeeded')
      assert.equal(task.kind, 'apitest.diagnose')
      assert.equal(task.resultRef, `apitest/runs/${RUN_ID}.json`)
      assert.equal(calls, 1)

      const run = await storedRun(project.id)
      assert.equal(run.diagnosis[ENDPOINT_ID].generatedBy, 'model')
      assert.equal(run.diagnosis[ENDPOINT_ID].text, MODEL_REPLY)
    } finally {
      await removeDir(sourceDir)
    }
  })
})
