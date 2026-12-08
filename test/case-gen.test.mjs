// T12 用例生成测试：快速、深度、规则模板三条路径，以及不伪造成功与超时处理。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { getSessionSource } from '../readonly-tools.mjs'
import {
  generateCases,
  normalizeGeneratedCases,
  parseJsonReply,
  synthesizeCasesForPage,
} from '../server/design/case-gen.mjs'
import { createHostSession } from '../server/models/host-session.mjs'
import { projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { readJson, writeJson } from '../server/store/json-file.mjs'
import { createProject } from '../server/store/projects.mjs'
import { createTaskQueue } from '../server/tasks/queue.mjs'
import { createFakeCtx } from './helpers/fake-ctx.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'

const PAGES = [
  {
    id: 'pg_01',
    name: '订单列表',
    route: '/orders',
    routeSource: 'router',
    sourceFile: 'src/views/OrderList.vue',
    kind: 'frontend',
    controls: { buttons: ['查询', '导出'], inputs: ['订单号'] },
    apis: ['/api/orders'],
    selected: true,
    manual: false,
  },
  {
    id: 'pg_02',
    name: '用户管理',
    route: '/users',
    routeSource: 'router',
    sourceFile: 'src/views/OrderList.vue',
    kind: 'frontend',
    controls: { buttons: ['新增'], inputs: ['用户名'] },
    apis: ['/api/users'],
    selected: true,
    manual: false,
  },
  {
    id: 'pg_03',
    name: '报表中心',
    route: '/reports',
    routeSource: 'router',
    sourceFile: '',
    kind: 'frontend',
    controls: { buttons: [], inputs: [] },
    apis: [],
    selected: true,
    manual: false,
  },
]

const OLD_CASE = {
  id: 'C-0007',
  pageId: 'pg_01',
  title: '旧用例保持原样',
  priority: 'P1',
  category: '功能',
  precondition: '已登录系统',
  steps: ['打开「订单列表」页面', '点击「查询」按钮'],
  expected: ['列表显示订单记录'],
  negative: false,
  origin: 'model',
  originDetail: { mode: 'fast', model: 'old-model', at: '2026-01-01T00:00:00.000Z' },
  edited: true,
  included: true,
}

const VALID_REPLY = JSON.stringify([{
  title: '按订单号查询能筛出对应订单',
  priority: 'P0',
  category: '功能',
  precondition: '已用测试账号登录',
  steps: ['打开「订单列表」页面', '在订单号输入框输入一个已存在的订单号', '点击「查询」按钮'],
  expected: ['列表只显示该订单号对应的记录', '页面没有出现错误提示'],
  negative: false,
}])

function createLogger() {
  const record = () => undefined
  return { debug: record, info: record, warn: record, err: record }
}

async function makeSource() {
  const dir = await makeTempDir('zhice-case-source-')
  await mkdir(join(dir, 'src', 'views'), { recursive: true })
  await writeFile(join(dir, 'src', 'views', 'OrderList.vue'), '<template><div>订单列表</div></template>\n', 'utf8')
  return dir
}

async function createCaseProject(sourceDir, name = '用例生成项目') {
  return await createProject({
    name,
    source: { kind: 'dir', path: sourceDir },
    frontendUrl: 'http://127.0.0.1:5173',
    username: 'tester',
  })
}

async function writePages(projectId, pages = PAGES) {
  await writeJson(projectFile(projectId, 'design', 'pages.json'), {
    schemaVersion: 2,
    scannedAt: '2026-12-07T00:00:00.000Z',
    truncated: false,
    techStack: { languages: ['JavaScript'], frameworks: ['Vue'] },
    pages,
  })
}

async function seedCases(projectId) {
  await writeJson(projectFile(projectId, 'design', 'cases.json'), {
    schemaVersion: 2,
    version: 3,
    confirmedVersion: 2,
    nextNumber: 18,
    cases: [OLD_CASE],
  })
}

function makeCtl() {
  const state = { logs: [], resultRef: '' }
  return {
    state,
    signal: undefined,
    progress: () => undefined,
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

test('快速模式对两个页面各调用一次模型，追加新用例且旧用例不变', async () => {
  await withStateDir(async stateDir => {
    const sourceDir = await makeSource()
    try {
      const project = await createCaseProject(sourceDir, '快速生成项目')
      await writePages(project.id)
      await seedCases(project.id)
      let calls = 0
      const prompts = []
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({
        queue,
        callModel: async (task, prompt) => {
          calls += 1
          prompts.push(prompt)
          assert.equal(task, 'case_fast')
          return VALID_REPLY
        },
      })

      const submitted = await call(router, {
        action: 'design.generate',
        projectId: project.id,
        pageIds: ['pg_01', 'pg_02'],
        mode: 'fast',
        countPerPage: 3,
      })
      assert.equal(submitted.status, 202)
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'succeeded')
      assert.equal(task.resultRef, 'design/cases.json')
      assert.equal(calls, 2)
      assert.equal(prompts.length, 2)
      assert.ok(prompts.some(p => p.includes('订单列表')))
      assert.ok(prompts.some(p => p.includes('用户管理')))

      const stored = await readJson(projectFile(project.id, 'design', 'cases.json'), null)
      assert.equal(stored.version, 5)
      assert.equal(stored.nextNumber, 20)
      assert.equal(stored.cases.length, 3)
      assert.deepEqual(stored.cases[0], OLD_CASE)
      assert.deepEqual(stored.cases.slice(1).map(item => item.id), ['C-0018', 'C-0019'])
      assert.deepEqual(stored.cases.slice(1).map(item => item.pageId).sort(), ['pg_01', 'pg_02'])
      assert.equal(stored.cases[2].pageId, 'pg_02')
      for (const item of stored.cases.slice(1)) {
        assert.equal(item.origin, 'model')
        assert.equal(item.included, true)
        assert.equal(Array.isArray(item.steps), true)
        assert.equal(Array.isArray(item.expected), true)
      }
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('parseJsonReply 支持代码围栏、说明文字、尾逗号与 Markdown 表格', () => {
  const fenced = parseJsonReply('以下是生成结果：\n```json\n[{"title":"打开订单列表页面","priority":"P1"}]\n```\n请查收。')
  assert.equal(Array.isArray(fenced), true)
  assert.equal(fenced.length, 1)
  assert.equal(fenced[0].title, '打开订单列表页面')

  const withProse = parseJsonReply('说明文字\n[{"title":"查询订单","steps":["打开页面"]}]\n结束文字')
  assert.equal(withProse.length, 1)
  assert.equal(withProse[0].title, '查询订单')

  const trailingComma = parseJsonReply('[{"title":"查询订单",},]')
  assert.equal(trailingComma.length, 1)
  assert.equal(trailingComma[0].title, '查询订单')

  const table = parseJsonReply([
    '| 用例标题 | 优先级 | 前置条件 | 操作步骤 | 预期结果 | 类别 |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 查询订单 | P1 | 已登录 | 打开页面<br>点击查询 | 显示结果 | 功能 |',
    '| 空条件查询 | P2 | 已登录 | 打开页面 点击查询 | 显示提示 | 校验 |',
  ].join('\n'))
  assert.equal(table.length, 2)
  assert.equal(table[0].title, '查询订单')
  assert.equal(table[0].priority, 'P1')
  assert.equal(table[0].category, '功能')
  assert.equal(table[1].priority, 'P2')
})

test('深度模式两个并发调用使用不同会话，各自拿到自己的回复', async () => {
  await withStateDir(async stateDir => {
    const ctx = createFakeCtx({
      sessionReplyHandler(call) {
        const title = call.session?.title ?? ''
        const name = title.split('·').pop().trim()
        return `回复：${name}`
      },
    })
    const host = createHostSession({ ctx, stateDir, log: createLogger() })
    const [first, second] = await Promise.all([
      host.ask({ sourceDir: 'C:/demo', prompt: '分析页面A', title: '页面A', timeoutMs: 5000 }),
      host.ask({ sourceDir: 'C:/demo', prompt: '分析页面B', title: '页面B', timeoutMs: 5000 }),
    ])

    assert.equal(first, '回复：页面A')
    assert.equal(second, '回复：页面B')
    const sessions = ctx.__fake.state.createdSessions
    assert.equal(sessions.length, 2)
    assert.notEqual(sessions[0].id, sessions[1].id)
    assert.equal(new Set(sessions.map(item => item.id)).size, 2)
    assert.equal(getSessionSource(sessions[0].id), '')
    assert.equal(getSessionSource(sessions[1].id), '')
    assert.equal(ctx.__fake.state.permissionSets.length, 2)
    assert.equal(ctx.__fake.state.permissionSets.every(item => item.name === 'read-only'), true)
    assert.equal(ctx.__fake.state.sessionRenames.some(item => item.title === '智测工坊 · 后台分析 · 页面A'), true)
  })
})

test('深度模式超时按失败处理，不写入该页用例，任务为 partial', async () => {
  await withStateDir(async stateDir => {
    const sourceDir = await makeSource()
    try {
      const project = await createCaseProject(sourceDir, '深度超时项目')
      await writePages(project.id, [PAGES[0]])
      await seedCases(project.id)
      const ctx = createFakeCtx({ hangSessions: true })
      const host = createHostSession({ ctx, stateDir, log: createLogger() })
      await assert.rejects(
        host.ask({ sourceDir, prompt: '分析订单列表', title: '订单列表', timeoutMs: 120 }),
        /超时/,
      )

      const wrapped = { ask: options => host.ask({ ...options, timeoutMs: 120 }) }
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue, hostSession: wrapped })
      const submitted = await call(router, {
        action: 'design.generate',
        projectId: project.id,
        pageIds: ['pg_01'],
        mode: 'deep',
      })
      assert.equal(submitted.status, 202)
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'partial')
      assert.ok(task.logTail.some(line => line.includes('超时')), task.logTail.join('\n'))

      const stored = await readJson(projectFile(project.id, 'design', 'cases.json'), null)
      assert.equal(stored.cases.length, 1)
      assert.equal(stored.version, 3)
      assert.deepEqual(stored.cases.map(item => item.id), ['C-0007'])
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('规则模板不调用模型，生成的用例 origin 为 rule 且 included 为 false', async () => {
  await withStateDir(async stateDir => {
    const sourceDir = await makeSource()
    try {
      const project = await createCaseProject(sourceDir, '规则模板项目')
      await writePages(project.id)
      let modelCalls = 0
      const ctl = makeCtl()
      const result = await generateCases({
        projectId: project.id,
        pageIds: ['pg_01', 'pg_02'],
        mode: 'rule',
        countPerPage: 5,
        deps: {
          ctl,
          log: createLogger(),
          callModel: async () => {
            modelCalls += 1
            return '[]'
          },
        },
      })
      assert.equal(result.status, 'succeeded')
      assert.equal(modelCalls, 0)
      assert.equal(ctl.state.resultRef, 'design/cases.json')

      const stored = await readJson(projectFile(project.id, 'design', 'cases.json'), null)
      assert.ok(stored.cases.length >= 2)
      assert.ok(stored.cases.every(item => item.origin === 'rule'))
      assert.ok(stored.cases.every(item => item.included === false))
      assert.ok(stored.cases.some(item => item.steps.some(step => step.includes('打开'))))
      assert.ok(stored.cases.some(item => item.expected.some(line => line.includes('页面加载完成'))))

      const direct = synthesizeCasesForPage(PAGES[0])
      assert.ok(direct.length >= 1 && direct.length <= 5)
      assert.ok(direct.every(item => item.origin === 'rule'))
      assert.ok(direct.every(item => item.included === false))
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('生成的用例不携带 decision 字段与“核验通过”字样，空回复不写用例', async () => {
  await withStateDir(async stateDir => {
    const sourceDir = await makeSource()
    try {
      const project = await createCaseProject(sourceDir, '不伪造成功项目')
      await writePages(project.id)
      await seedCases(project.id)
      const ctl = makeCtl()
      const result = await generateCases({
        projectId: project.id,
        pageIds: ['pg_01', 'pg_02', 'pg_03'],
        mode: 'fast',
        countPerPage: 3,
        deps: {
          ctl,
          log: createLogger(),
          callModel: async (task, prompt) => {
            if (prompt.includes('报表中心')) return ''
            if (prompt.includes('用户管理')) return '这不是用例数据'
            return JSON.stringify([{
              title: '查询订单号能返回对应记录',
              priority: 'P0',
              category: '功能',
              precondition: '已登录',
              steps: ['打开「订单列表」页面', '输入订单号', '点击「查询」按钮'],
              expected: ['核验通过', '列表显示对应记录'],
              negative: false,
              decision: 'passed',
            }])
          },
        },
      })
      assert.equal(result.status, 'partial')
      assert.equal(ctl.state.logs.filter(line => line.includes('失败')).length, 2)

      const stored = await readJson(projectFile(project.id, 'design', 'cases.json'), null)
      assert.equal(stored.cases.length, 2)
      assert.equal(stored.version, 4)
      assert.equal(stored.cases[1].pageId, 'pg_01')
      const serialized = JSON.stringify(stored.cases)
      assert.equal(serialized.includes('decision'), false)
      assert.equal(serialized.includes('核验' + '通过'), false)
      assert.equal(serialized.includes('"passed"'), false)
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('design.generate 经路由与真实任务队列端到端写出 cases.json', async () => {
  await withStateDir(async stateDir => {
    const sourceDir = await makeSource()
    try {
      const project = await createCaseProject(sourceDir, '路由端到端项目')
      await writePages(project.id)
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue })

      const unavailable = await call(router, {
        action: 'design.generate',
        projectId: project.id,
        pageIds: ['pg_01'],
        mode: 'deep',
      })
      assert.equal(unavailable.status, 503)
      assert.equal(unavailable.body.error.code, 'MODEL_UNAVAILABLE')

      const invalid = await call(router, {
        action: 'design.generate',
        projectId: project.id,
        pageIds: [],
        mode: 'rule',
      })
      assert.equal(invalid.status, 400)
      assert.equal(invalid.body.error.code, 'BAD_INPUT')

      const submitted = await call(router, {
        action: 'design.generate',
        projectId: project.id,
        pageIds: ['pg_01', 'pg_02'],
        mode: 'rule',
      })
      assert.equal(submitted.status, 202)
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'succeeded')
      assert.equal(task.resultRef, 'design/cases.json')

      const stored = await readJson(projectFile(project.id, 'design', 'cases.json'), null)
      assert.ok(Array.isArray(stored.cases))
      assert.ok(stored.cases.length >= 2)
      assert.ok(stored.cases.every(item => item.origin === 'rule'))
      assert.ok(stored.cases.every(item => item.included === false))
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('normalizeGeneratedCases 丢弃缺少步骤或预期、标题过短的条目', () => {
  const result = normalizeGeneratedCases([
    { title: '太短', steps: ['打开页面'], expected: ['页面显示'] },
    { title: '正常用例标题内容', steps: [], expected: ['页面显示'] },
    { title: '正常用例标题内容二', steps: ['打开页面'], expected: [] },
    { title: '正常用例标题内容三', priority: 'P9', category: '未知', steps: ['打开页面'], expected: ['页面显示'], negative: true },
  ], { pageId: 'pg_01', origin: 'model', mode: 'fast', model: 'fake' })
  assert.equal(result.length, 1)
  assert.equal(result[0].priority, 'P1')
  assert.equal(result[0].category, '功能')
  assert.equal(result[0].negative, true)
  assert.equal(result[0].id, '')
  assert.equal(result[0].included, true)
})
