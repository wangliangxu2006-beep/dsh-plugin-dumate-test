// T20 执行步骤生成测试：真实元素白名单、必须有断言、失败不造步骤、AI 修复与路由端到端。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'

import { projectFile } from '../server/paths.mjs'
import { pythonPath } from '../server/python/runtime.mjs'
import { createRouter } from '../server/router.mjs'
import {
  aiFixCaseSteps,
  generateStepsForProject,
  probeRoutes,
  updateCaseSteps,
  validateSteps,
} from '../server/review/steps-gen.mjs'
import { readJson, writeJson } from '../server/store/json-file.mjs'
import { createProject } from '../server/store/projects.mjs'
import { createTaskQueue } from '../server/tasks/queue.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'
const FRONTEND_URL = 'http://127.0.0.1:5173'
const WHITELIST = ['#orderNo', 'button.search']

const PAGES = [
  { id: 'pg_01', name: '订单列表', route: '/orders', controls: { buttons: ['查询'], inputs: ['订单号'] } },
  { id: 'pg_02', name: '用户管理', route: '/users', controls: { buttons: ['新增'], inputs: ['用户名'] } },
]

function createLogger() {
  const record = () => undefined
  return { debug: record, info: record, warn: record, err: record }
}

function makeCase(id, pageId, overrides = {}) {
  return {
    id,
    pageId,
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

function validSteps(route = '/orders') {
  return [
    { op: 'goto', path: route, label: '打开页面' },
    { op: 'fill', selector: '#orderNo', value: 'SO20240001', label: '输入订单号' },
    { op: 'click', selector: 'button.search', label: '点击查询' },
    { op: 'expect_visible', selector: '#orderNo', label: '订单号输入框可见' },
  ]
}

function stepsFileOf(projectId) {
  return projectFile(projectId, 'review', 'steps.json')
}

function idsInPrompt(prompt) {
  return [...new Set([...String(prompt).matchAll(/"id": "(C-\d{4})"/g)].map(match => match[1]))]
}

function stepsReply(ids, steps = validSteps()) {
  return JSON.stringify({ cases: ids.map(id => ({ id, steps })) })
}

async function createReviewProject(name) {
  const sourceDir = await makeTempDir('zhice-review-source-')
  const project = await createProject({
    name,
    source: { kind: 'dir', path: sourceDir },
    frontendUrl: FRONTEND_URL,
    username: 'tester',
  })
  return { project, sourceDir }
}

async function seedProject(projectId, pages, cases, version = 3) {
  await writeJson(projectFile(projectId, 'design', 'pages.json'), {
    schemaVersion: 2,
    scannedAt: '2026-12-07T00:00:00.000Z',
    pages,
  })
  await writeJson(projectFile(projectId, 'design', 'cases.json'), {
    schemaVersion: 2,
    version,
    confirmedVersion: version,
    nextNumber: cases.length + 1,
    cases,
  })
}

function makeCtl() {
  const state = { logs: [], progress: [], resultRef: '' }
  return {
    state,
    signal: undefined,
    progress: (done, current) => state.progress.push([done, current]),
    log: line => state.logs.push(line),
    setResultRef: value => { state.resultRef = value },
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

async function waitForTask(queue, taskId, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs
  const terminal = ['succeeded', 'partial', 'failed', 'cancelled', 'interrupted']
  for (;;) {
    const task = await queue.get(taskId)
    if (task && terminal.includes(task.status)) return task
    if (Date.now() > deadline) throw new Error(`等待任务 ${taskId} 进入终态超时。`)
    await sleep(10)
  }
}

test('白名单外的选择器触发校验失败，并带问题清单重试一次', async () => {
  await withStateDir(async () => {
    const { project, sourceDir } = await createReviewProject('步骤重试项目')
    try {
      await seedProject(project.id, [PAGES[0]], [makeCase('C-0001', 'pg_01')])
      let calls = 0
      const prompts = []
      const ctl = makeCtl()
      const result = await generateStepsForProject({
        projectId: project.id,
        deps: {
          log: createLogger(),
          ctl,
          probeDom: async () => ({ '/orders': WHITELIST }),
          callModel: async (task, prompt) => {
            calls += 1
            prompts.push(prompt)
            assert.equal(task, 'review_steps')
            if (calls === 1) {
              return JSON.stringify({
                cases: [{
                  id: 'C-0001',
                  steps: [
                    { op: 'goto', path: '/orders', label: '打开页面' },
                    { op: 'click', selector: '#not-exist', label: '点击不存在的元素' },
                    { op: 'expect_visible', selector: '#orderNo', label: '订单号输入框可见' },
                  ],
                }],
              })
            }
            return stepsReply(['C-0001'])
          },
        },
      })

      assert.equal(result.status, 'succeeded')
      assert.equal(calls, 2)
      assert.ok(prompts[1].includes('上次输出有以下问题'), prompts[1])
      assert.ok(prompts[1].includes('#not-exist'), prompts[1])
      const stored = await readJson(stepsFileOf(project.id), null)
      assert.equal(stored.items['C-0001'].validation.ok, true)
      assert.deepEqual(stored.items['C-0001'].steps, validSteps())
      assert.equal(stored.items['C-0001'].edited, false)
      assert.equal(ctl.state.resultRef, 'review/steps.json')
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('模型两次都返回没有 expect_ 的步骤时 validation.ok 为 false', async () => {
  await withStateDir(async () => {
    const { project, sourceDir } = await createReviewProject('缺少断言项目')
    try {
      await seedProject(project.id, [PAGES[0]], [makeCase('C-0001', 'pg_01')])
      let calls = 0
      const result = await generateStepsForProject({
        projectId: project.id,
        deps: {
          log: createLogger(),
          probeDom: async () => ({ '/orders': WHITELIST }),
          callModel: async () => {
            calls += 1
            return stepsReply(['C-0001'], [
              { op: 'goto', path: '/orders', label: '打开页面' },
              { op: 'click', selector: 'button.search', label: '点击查询' },
            ])
          },
        },
      })

      assert.equal(calls, 2)
      assert.equal(result.status, 'partial')
      const stored = await readJson(stepsFileOf(project.id), null)
      assert.equal(stored.items['C-0001'].validation.ok, false)
      assert.ok(stored.items['C-0001'].validation.issues.some(line => line.includes('没有断言步骤')))
      assert.equal(stored.items['C-0001'].steps.length, 2)
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('模型调用失败时该用例没有步骤，不生成任何默认步骤', async () => {
  await withStateDir(async () => {
    const { project, sourceDir } = await createReviewProject('模型失败项目')
    try {
      await seedProject(project.id, [PAGES[0]], [makeCase('C-0001', 'pg_01')])
      const ctl = makeCtl()
      const result = await generateStepsForProject({
        projectId: project.id,
        deps: {
          log: createLogger(),
          ctl,
          probeDom: async () => ({ '/orders': WHITELIST }),
          callModel: async () => { throw new Error('模型服务暂时不可用') },
        },
      })

      assert.equal(result.status, 'partial')
      const text = await readFile(stepsFileOf(project.id), 'utf8')
      const stored = JSON.parse(text)
      assert.equal(stored.items['C-0001'], undefined)
      assert.deepEqual(stored.items, {})
      assert.equal(text.includes('expect_visible'), false)
      assert.equal(text.includes('"body"'), false)
      assert.ok(ctl.state.logs.some(line => line.includes('模型服务暂时不可用')))
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('goto 跨源或不以 / 开头时校验失败，问题里写明同源要求', () => {
  const crossOrigin = validateSteps([
    { op: 'goto', path: 'http://evil.example.com/orders', label: '打开外部页面' },
    { op: 'expect_visible', selector: '#orderNo', label: '订单号输入框可见' },
  ], { whitelist: WHITELIST, route: '/orders', frontendUrl: FRONTEND_URL })
  assert.equal(crossOrigin.ok, false)
  assert.ok(crossOrigin.issues.some(line => line.includes('同源')))

  const protocolRelative = validateSteps([
    { op: 'goto', path: '//evil.example.com/orders', label: '打开外部页面' },
    { op: 'expect_visible', selector: '#orderNo', label: '订单号输入框可见' },
  ], { whitelist: WHITELIST, route: '/orders', frontendUrl: FRONTEND_URL })
  assert.equal(protocolRelative.ok, false)
  assert.ok(protocolRelative.issues.some(line => line.includes('同源')))

  const sameOrigin = validateSteps([
    { op: 'goto', path: `${FRONTEND_URL}/orders`, label: '打开订单列表' },
    { op: 'expect_visible', selector: '#orderNo', label: '订单号输入框可见' },
  ], { whitelist: WHITELIST, route: '/orders', frontendUrl: FRONTEND_URL })
  assert.equal(sameOrigin.ok, true)
})

test('页面元素抓取失败时该页用例不生成步骤，任务为 partial 且日志有原因', async () => {
  await withStateDir(async () => {
    const { project, sourceDir } = await createReviewProject('抓取失败项目')
    try {
      await seedProject(project.id, PAGES, [
        makeCase('C-0001', 'pg_01'),
        makeCase('C-0002', 'pg_02'),
      ])
      let calls = 0
      const prompts = []
      const ctl = makeCtl()
      const result = await generateStepsForProject({
        projectId: project.id,
        deps: {
          log: createLogger(),
          ctl,
          probeDom: async payload => ({
            ok: true,
            routes: {
              '/orders': { selectors: WHITELIST },
              '/users': { ok: false, detail: '导航超时' },
            },
            routesRequested: payload.routes,
          }),
          callModel: async (task, prompt) => {
            calls += 1
            prompts.push(prompt)
            return stepsReply(idsInPrompt(prompt))
          },
        },
      })

      assert.equal(result.status, 'partial')
      assert.equal(calls, 1)
      assert.ok(prompts[0].includes('C-0001'))
      assert.equal(prompts[0].includes('C-0002'), false)
      const stored = await readJson(stepsFileOf(project.id), null)
      assert.ok(stored.items['C-0001'])
      assert.equal(stored.items['C-0002'], undefined)
      assert.ok(ctl.state.logs.some(line => line.includes('页面 /users 元素抓取失败') && line.includes('导航超时')))
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('每批最多 6 条用例，7 条用例分两次调用模型', async () => {
  await withStateDir(async () => {
    const { project, sourceDir } = await createReviewProject('分批生成项目')
    try {
      const cases = Array.from({ length: 7 }, (_, index) => makeCase(`C-${String(index + 1).padStart(4, '0')}`, 'pg_01'))
      await seedProject(project.id, [PAGES[0]], cases)
      const batchSizes = []
      const ctl = makeCtl()
      const result = await generateStepsForProject({
        projectId: project.id,
        deps: {
          log: createLogger(),
          ctl,
          probeDom: async () => ({ '/orders': WHITELIST }),
          callModel: async (task, prompt) => {
            const ids = idsInPrompt(prompt)
            batchSizes.push(ids.length)
            return stepsReply(ids)
          },
        },
      })

      assert.equal(result.status, 'succeeded')
      assert.deepEqual(batchSizes, [6, 1])
      assert.deepEqual(ctl.state.progress.map(item => item[0]).slice(-1), [7])
      const stored = await readJson(stepsFileOf(project.id), null)
      assert.equal(Object.keys(stored.items).length, 7)
      assert.ok(Object.values(stored.items).every(item => item.validation.ok === true))
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('AI 修复只写建议：steps_fixed 不覆盖原步骤，product_bug 不写 steps', async () => {
  await withStateDir(async () => {
    const { project, sourceDir } = await createReviewProject('AI 修复项目')
    try {
      await seedProject(project.id, [PAGES[0]], [makeCase('C-0001', 'pg_01')])
      const original = [
        { op: 'goto', path: '/orders', label: '打开页面' },
        { op: 'click', selector: '#wrong', label: '点击查询' },
        { op: 'expect_visible', selector: '#orderNo', label: '订单号输入框可见' },
      ]
      await writeJson(stepsFileOf(project.id), {
        schemaVersion: 2,
        basedOnCasesVersion: 3,
        items: {
          'C-0001': {
            generatedAt: '2026-12-07T00:00:00.000Z',
            model: 'fake-model',
            edited: false,
            validation: { ok: false, issues: ['旧步骤选择器不存在'] },
            steps: original,
          },
        },
      })
      await writeJson(projectFile(project.id, 'review', 'runs', 'r_test01', 'run.json'), {
        schemaVersion: 2,
        id: 'r_test01',
        status: 'failed',
        results: {
          'C-0001': {
            status: 'failed',
            steps: [
              { index: 2, op: 'click', label: '点击查询', status: 'failed' },
              { index: 3, op: 'expect_visible', label: '订单号输入框可见', status: 'not_run' },
            ],
            error: '等待元素 #wrong 超时',
          },
        },
      })

      const replies = [
        JSON.stringify({
          verdict: 'steps_fixed',
          steps: validSteps(),
          changes: ['把 #wrong 改成白名单里的 button.search'],
        }),
        JSON.stringify({ verdict: 'product_bug', reason: '查询接口返回 500' }),
      ]
      const prompts = []
      const logs = []
      const ctl = {
        signal: undefined,
        log: line => logs.push(line),
        progress: () => undefined,
        setResultRef: () => undefined,
      }
      const deps = {
        log: createLogger(),
        ctl,
        probeDom: async () => ({ '/orders': WHITELIST }),
        callModel: async (task, prompt) => {
          assert.equal(task, 'review_steps')
          prompts.push(prompt)
          return replies.shift()
        },
      }

      const fixed = await aiFixCaseSteps({ projectId: project.id, runId: 'r_test01', caseId: 'C-0001', deps })
      assert.equal(fixed.verdict, 'steps_fixed')
      assert.equal(fixed.validation.ok, true)
      assert.deepEqual(fixed.changes, ['把 #wrong 改成白名单里的 button.search'])
      assert.ok(prompts[0].includes('失败步骤：第 2 步 click #wrong'), prompts[0])
      let stored = await readJson(stepsFileOf(project.id), null)
      assert.deepEqual(stored.items['C-0001'].steps, original)
      assert.equal(stored.items['C-0001'].suggestion.verdict, 'steps_fixed')
      assert.equal(stored.items['C-0001'].suggestion.validation.ok, true)

      const bug = await aiFixCaseSteps({ projectId: project.id, runId: 'r_test01', caseId: 'C-0001', deps })
      assert.equal(bug.verdict, 'product_bug')
      assert.equal(bug.reason, '查询接口返回 500')
      stored = await readJson(stepsFileOf(project.id), null)
      assert.equal(stored.items['C-0001'].suggestion.verdict, 'product_bug')
      assert.equal(stored.items['C-0001'].suggestion.steps, undefined)
      assert.deepEqual(stored.items['C-0001'].steps, original)
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('手动修改步骤会重新校验并写入 edited 与 validation', async () => {
  await withStateDir(async () => {
    const { project, sourceDir } = await createReviewProject('手动修改项目')
    try {
      await seedProject(project.id, [PAGES[0]], [makeCase('C-0001', 'pg_01')])
      const deps = {
        log: createLogger(),
        probeDom: async () => ({ '/orders': WHITELIST }),
      }

      const good = await updateCaseSteps({ projectId: project.id, caseId: 'C-0001', steps: validSteps(), deps })
      assert.equal(good.validation.ok, true)
      let stored = await readJson(stepsFileOf(project.id), null)
      assert.equal(stored.items['C-0001'].edited, true)
      assert.equal(stored.items['C-0001'].validation.ok, true)
      assert.match(stored.items['C-0001'].generatedAt, /^\d{4}-\d{2}-\d{2}T/)

      const bad = await updateCaseSteps({
        projectId: project.id,
        caseId: 'C-0001',
        steps: [
          { op: 'goto', path: '/orders', label: '打开页面' },
          { op: 'click', selector: '#not-exist', label: '点击不存在的元素' },
          { op: 'expect_visible', selector: '#orderNo', label: '订单号输入框可见' },
        ],
        deps,
      })
      assert.equal(bad.validation.ok, false)
      assert.ok(bad.validation.issues.some(line => line.includes('#not-exist')))
      stored = await readJson(stepsFileOf(project.id), null)
      assert.equal(stored.items['C-0001'].edited, true)
      assert.equal(stored.items['C-0001'].validation.ok, false)
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('真实 dom_probe.py 冒烟：白名单包含页面真实选择器', async t => {
  await withStateDir(async () => {
    if (!pythonPath()) {
      t.skip('跳过：未安装 Python/Playwright 运行环境')
      return
    }
    const server = createServer((request, response) => {
      if (request.url === '/' || request.url.startsWith('/?')) {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        response.end('<!doctype html><html><body>'
          + '<input id="orderNo" placeholder="订单号">'
          + '<select id="subject"><option>Customer service</option><option>Webmaster</option></select>'
          + '<button class="search">查询</button>'
          + '</body></html>')
        return
      }
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('not found')
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = server.address().port
    const sourceDir = await makeTempDir('zhice-review-probe-')
    try {
      const project = await createProject({
        name: '真实抓取项目',
        source: { kind: 'dir', path: sourceDir },
        frontendUrl: `http://127.0.0.1:${port}`,
      })
      const probes = await probeRoutes({ project, routes: ['/'], deps: {} })
      const entry = probes.get('/')
      if (!entry || !entry.ok) {
        t.skip(`跳过：${entry?.detail || '元素抓取失败'}`)
        return
      }
      assert.ok(Array.isArray(entry.whitelist))
      assert.ok(entry.whitelist.includes('#orderNo'), `白名单缺少 #orderNo：${entry.whitelist.join('、')}`)
      assert.ok(entry.whitelist.length > 0)
      // 下拉框要连真实选项一起带回来，否则模型会编一个页面上不存在的选项。
      assert.equal(entry.selectorTypes['#subject'], 'select')
      assert.deepEqual(entry.selectorOptions['#subject'], ['Customer service', 'Webmaster'])
    } finally {
      await removeDir(sourceDir)
      await new Promise(resolve => server.close(resolve))
    }
  })
})

test('真实 dom_probe.py：前后端分离时优先探测 frontendUrl 而非 backendUrl', async t => {
  await withStateDir(async () => {
    if (!pythonPath()) {
      t.skip('跳过：未安装 Python/Playwright 运行环境')
      return
    }
    const feServer = createServer((request, response) => {
      if (request.url === '/orders') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        response.end('<!doctype html><html><body><button id="createOrder">新建订单</button></body></html>')
        return
      }
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('not found')
    })
    const apiServer = createServer((_request, response) => {
      response.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' })
      response.end('{"error":"api 404"}')
    })
    await new Promise(resolve => feServer.listen(0, '127.0.0.1', resolve))
    await new Promise(resolve => apiServer.listen(0, '127.0.0.1', resolve))
    const fePort = feServer.address().port
    const apiPort = apiServer.address().port
    const sourceDir = await makeTempDir('zhice-review-split-')
    try {
      const project = await createProject({
        name: '前后端分离抓取项目',
        source: { kind: 'dir', path: sourceDir },
        frontendUrl: `http://127.0.0.1:${fePort}`,
        backendUrl: `http://127.0.0.1:${apiPort}`,
      })
      const probes = await probeRoutes({ project, routes: ['/orders'], deps: {} })
      const entry = probes.get('/orders')
      if (!entry || !entry.ok) {
        t.skip(`跳过：${entry?.detail || '元素抓取失败'}`)
        return
      }
      assert.ok(entry.whitelist.includes('#createOrder'), `白名单缺少 #createOrder：${entry.whitelist.join('、')}`)
    } finally {
      await removeDir(sourceDir)
      await new Promise(resolve => feServer.close(resolve))
      await new Promise(resolve => apiServer.close(resolve))
    }
  })
})

test('review.generateSteps 经路由与真实任务队列写出 steps.json', async () => {
  await withStateDir(async stateDir => {
    const { project, sourceDir } = await createReviewProject('步骤路由项目')
    try {
      await seedProject(project.id, [PAGES[0]], [
        makeCase('C-0001', 'pg_01'),
        makeCase('C-0002', 'pg_01'),
      ])
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({
        queue,
        probeDom: async () => ({ '/orders': WHITELIST }),
        callModel: async (task, prompt) => stepsReply(idsInPrompt(prompt)),
      })

      const submitted = await call(router, { action: 'review.generateSteps', projectId: project.id })
      assert.equal(submitted.status, 202)
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'succeeded')
      assert.equal(task.resultRef, 'review/steps.json')
      assert.equal(task.progress.done, 2)
      assert.equal(task.progress.total, 2)

      const stored = await readJson(stepsFileOf(project.id), null)
      assert.equal(stored.basedOnCasesVersion, 3)
      assert.equal(Object.keys(stored.items).length, 2)
      assert.ok(Object.values(stored.items).every(item => item.validation.ok === true))

      const fetched = await call(router, { action: 'review.getSteps', projectId: project.id })
      assert.equal(fetched.status, 200)
      assert.equal(Object.keys(fetched.body.data.items).length, 2)

      const updated = await call(router, {
        action: 'review.updateSteps',
        projectId: project.id,
        caseId: 'C-0001',
        steps: validSteps(),
      })
      assert.equal(updated.status, 200)
      assert.equal(updated.body.data.validation.ok, true)

      const fixMissing = await call(router, {
        action: 'review.aiFixSteps',
        projectId: project.id,
        runId: 'r_missing',
        caseId: 'C-0001',
      })
      assert.equal(fixMissing.status, 404)
      assert.equal(fixMissing.body.error.code, 'NOT_FOUND')
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('多页用例合并白名单：跨页用例按页分组，单页提示词保持原样', async () => {
  await withStateDir(async () => {
    const { project, sourceDir } = await createReviewProject('跨页步骤项目')
    try {
      await seedProject(project.id, PAGES, [
        makeCase('C-0001', 'pg_01', { pageIds: ['pg_01', 'pg_02'], title: '下单后去用户管理新增账号' }),
        makeCase('C-0002', 'pg_01'),
      ])
      const prompts = new Map()
      const result = await generateStepsForProject({
        projectId: project.id,
        deps: {
          log: createLogger(),
          probeDom: async () => ({ '/orders': ['#orderNo', 'button.search'], '/users': ['#userName', 'button.add'] }),
          callModel: async (task, prompt) => {
            assert.equal(task, 'review_steps')
            const ids = idsInPrompt(prompt)
            for (const id of ids) prompts.set(id, prompt)
            if (ids.includes('C-0001')) {
              return stepsReply(['C-0001'], [
                { op: 'goto', path: '/orders', label: '打开订单列表' },
                { op: 'fill', selector: '#orderNo', value: 'SO20240001', label: '输入订单号' },
                { op: 'goto', path: '/users', label: '打开用户管理' },
                { op: 'click', selector: 'button.add', label: '点击新增' },
                { op: 'expect_visible', selector: '#userName', label: '用户名输入框可见' },
              ])
            }
            return stepsReply(ids)
          },
        },
      })

      assert.equal(result.status, 'succeeded')
      const multi = prompts.get('C-0001')
      assert.ok(multi.includes('本用例途经 2 个页面'), multi)
      assert.ok(multi.includes('页面 1：/orders'), multi)
      assert.ok(multi.includes('页面 2：/users'), multi)
      assert.ok(multi.includes('button.add'), multi)
      const single = prompts.get('C-0002')
      assert.equal(single.includes('本用例途经'), false, single)
      assert.ok(single.includes('页面路由：/orders'), single)
      const stored = await readJson(stepsFileOf(project.id), null)
      assert.equal(stored.items['C-0001'].validation.ok, true)
      assert.deepEqual(stored.items['C-0001'].steps.map(step => step.selector).filter(Boolean), ['#orderNo', 'button.add', '#userName'])
      assert.equal(stored.items['C-0002'].validation.ok, true)
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('AI 修复：本轮执行成功过的选择器视为存在，不被探测快照误杀', async () => {
  await withStateDir(async () => {
    const { project, sourceDir } = await createReviewProject('AI 修复证据项目')
    try {
      await seedProject(project.id, [PAGES[0]], [makeCase('C-0001', 'pg_01')])
      const original = [
        { op: 'goto', path: '/orders', label: '打开页面' },
        { op: 'fill', selector: '#orderNo', value: 'SO1', label: '输入订单号' },
        { op: 'click', selector: 'button.search', label: '点击查询' },
        { op: 'expect_visible', selector: '#orderNo', label: '订单号输入框可见' },
      ]
      await writeJson(stepsFileOf(project.id), {
        schemaVersion: 2,
        basedOnCasesVersion: 3,
        items: {
          'C-0001': {
            generatedAt: '2026-12-07T00:00:00.000Z',
            model: 'fake-model',
            edited: false,
            validation: { ok: true, issues: [] },
            steps: original,
          },
        },
      })
      await writeJson(projectFile(project.id, 'review', 'runs', 'r_test02', 'run.json'), {
        schemaVersion: 2,
        id: 'r_test02',
        status: 'failed',
        results: {
          'C-0001': {
            status: 'failed',
            error: '第 3 步超时',
            steps: [
              { index: 1, op: 'goto', label: '打开页面', status: 'ok' },
              { index: 2, op: 'fill', label: '输入订单号', status: 'ok' },
              { index: 3, op: 'click', label: '点击查询', status: 'failed' },
              { index: 4, op: 'expect_visible', label: '订单号输入框可见', status: 'not_run' },
            ],
          },
        },
      })
      const deps = {
        log: createLogger(),
        // 探测只看到半张页面（缺 #orderNo），但这一轮它明明执行成功过。
        probeDom: async () => ({ '/orders': ['button.search'] }),
        callModel: async () => JSON.stringify({ verdict: 'steps_fixed', steps: validSteps(), changes: ['改用真实元素'] }),
      }
      const fixed = await aiFixCaseSteps({ projectId: project.id, runId: 'r_test02', caseId: 'C-0001', deps })
      assert.equal(fixed.verdict, 'steps_fixed')
      assert.equal(fixed.validation.ok, true, (fixed.validation.issues || []).join(' / '))
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('手动保存步骤：最近一次运行跑成功的选择器也算存在', async () => {
  await withStateDir(async () => {
    const { project, sourceDir } = await createReviewProject('手动保存证据项目')
    try {
      await seedProject(project.id, [PAGES[0]], [makeCase('C-0001', 'pg_01')])
      await writeJson(projectFile(project.id, 'review', 'runs', 'r_test03', 'run.json'), {
        schemaVersion: 2,
        id: 'r_test03',
        status: 'partial',
        results: {
          'C-0001': {
            status: 'failed',
            error: '第 3 步超时',
            steps: [
              { index: 1, op: 'goto', label: '打开页面', status: 'ok' },
              { index: 2, op: 'fill', label: '输入订单号', status: 'ok' },
              { index: 3, op: 'click', label: '点击查询', status: 'failed' },
              { index: 4, op: 'expect_visible', label: '订单号输入框可见', status: 'not_run' },
            ],
          },
        },
      })
      const steps = [
        { op: 'goto', path: '/orders', label: '打开页面' },
        { op: 'fill', selector: '#orderNo', value: 'SO1', label: '输入订单号' },
        { op: 'click', selector: 'button.search', label: '点击查询' },
        { op: 'expect_visible', selector: '#orderNo', label: '订单号输入框可见' },
      ]
      const result = await updateCaseSteps({
        projectId: project.id,
        caseId: 'C-0001',
        steps,
        deps: { log: createLogger(), probeDom: async () => ({ '/orders': ['button.search'] }) },
      })
      assert.equal(result.validation.ok, true, (result.validation.issues || []).join(' / '))
    } finally {
      await removeDir(sourceDir)
    }
  })
})
