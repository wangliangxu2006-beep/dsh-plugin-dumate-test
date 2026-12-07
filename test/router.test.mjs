// T06 路由表与确认令牌测试：不依赖宿主，全部用 Node 内置能力。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createRouter, validate } from '../server/router.mjs'
import { CONFIRM_TTL_MS, createConfirmStore, hashPayload } from '../server/confirm.mjs'
import { AppError } from '../server/errors.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const WORKBENCH = 'http://localhost/api/dumate-workbench'

function createStubQueue() {
  const task = {
    schemaVersion: 2,
    id: 't_20261207T000000_abcd',
    projectId: 'p_abcd123456',
    kind: 'design.scan',
    label: '扫描页面',
    status: 'running',
    progress: { done: 1, total: 3, current: '正在扫描' },
    createdAt: '2026-12-07T00:00:00.000Z',
    startedAt: '2026-12-07T00:00:01.000Z',
    finishedAt: '',
    resultRef: '',
    error: null,
    logTail: [],
  }
  const calls = []
  return {
    task,
    calls,
    async get(taskId) {
      calls.push(['get', taskId])
      return taskId === task.id ? { ...task } : null
    },
    async list(projectId) {
      calls.push(['list', projectId])
      return projectId && projectId !== task.projectId ? [] : [{ ...task }]
    },
    async cancel(taskId) {
      calls.push(['cancel', taskId])
      if (taskId !== task.id) {
        throw new AppError('NOT_FOUND', '任务不存在。', '请刷新任务列表后重试。')
      }
      return { ...task, status: 'cancelled' }
    },
  }
}

function postRequest(body, contentType = 'application/json') {
  return new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

async function call(router, body, contentType) {
  const response = await router.handle(postRequest(body, contentType))
  return { status: response.status, body: await response.json(), headers: response.headers }
}

function confirmArgs(action, payload, projectId = '') {
  return { action, projectId, payload }
}

function assertConfirmRequired(error) {
  assert.equal(error?.code, 'CONFIRM_REQUIRED')
  assert.match(error?.message || '', /确认已过期/)
  return true
}

test('未知 action 返回 400 BAD_INPUT，消息包含 action 名', async () => {
  const router = createRouter({ queue: createStubQueue() })
  const result = await call(router, { action: 'no.such.action' })
  assert.equal(result.status, 400)
  assert.equal(result.body.ok, false)
  assert.equal(result.body.error.code, 'BAD_INPUT')
  assert.ok(result.body.error.message.includes('no.such.action'))
})

test('task.get 缺少 taskId 返回 400，error.message 指出字段名', async () => {
  const router = createRouter({ queue: createStubQueue() })
  const result = await call(router, { action: 'task.get' })
  assert.equal(result.status, 400)
  assert.equal(result.body.error.code, 'BAD_INPUT')
  assert.ok(result.body.error.message.includes('taskId'))
})

test('task.get 正常返回任务，不存在返回 404 NOT_FOUND', async () => {
  const queue = createStubQueue()
  const router = createRouter({ queue })

  const found = await call(router, { action: 'task.get', taskId: queue.task.id })
  assert.equal(found.status, 200)
  assert.equal(found.body.ok, true)
  assert.deepEqual(found.body.data, queue.task)

  const missing = await call(router, { action: 'task.get', taskId: 't_missing' })
  assert.equal(missing.status, 404)
  assert.equal(missing.body.error.code, 'NOT_FOUND')
})

test('task.list 返回数组，task.cancel 调用队列并返回任务', async () => {
  const queue = createStubQueue()
  const router = createRouter({ queue })

  const listed = await call(router, { action: 'task.list', projectId: queue.task.projectId })
  assert.equal(listed.status, 200)
  assert.ok(Array.isArray(listed.body.data))
  assert.equal(listed.body.data.length, 1)

  const cancelled = await call(router, { action: 'task.cancel', taskId: queue.task.id })
  assert.equal(cancelled.status, 200)
  assert.equal(cancelled.body.data.status, 'cancelled')
  assert.deepEqual(queue.calls.at(-1), ['cancel', queue.task.id])
})

test('POST 不是 JSON Content-Type 返回 400 BAD_INPUT', async () => {
  const router = createRouter({ queue: createStubQueue() })
  const result = await call(router, { action: 'task.list' }, 'text/plain')
  assert.equal(result.status, 400)
  assert.equal(result.body.error.code, 'BAD_INPUT')
})

test('请求体不是合法 JSON 返回 400 BAD_INPUT', async () => {
  const router = createRouter({ queue: createStubQueue() })
  const result = await call(router, '{', 'application/json')
  assert.equal(result.status, 400)
  assert.equal(result.body.error.code, 'BAD_INPUT')
})

test('GET 无 download 返回 400 BAD_INPUT，下载未接入也返回 BAD_INPUT', async () => {
  const router = createRouter({ queue: createStubQueue() })

  const missing = await router.handle(new Request(WORKBENCH))
  assert.equal(missing.status, 400)
  assert.equal((await missing.json()).error.code, 'BAD_INPUT')

  const unavailable = await router.handle(new Request(`${WORKBENCH}?download=report.html`))
  assert.equal(unavailable.status, 400)
  assert.equal((await unavailable.json()).error.code, 'BAD_INPUT')

  const nullable = createRouter({ queue: createStubQueue(), download: () => null })
  const result = await nullable.handle(new Request(`${WORKBENCH}?download=report.html`))
  assert.equal(result.status, 400)
  assert.equal((await result.json()).error.code, 'BAD_INPUT')
})

test('validate 覆盖 string/int/bool/enum/array/object 与可选字段', () => {
  const schema = {
    name: { type: 'string', min: 1, max: 5 },
    count: { type: 'int', min: 0, max: 10 },
    enabled: { type: 'bool', optional: true },
    mode: { type: 'enum', values: ['fast', 'full'], optional: true },
    tags: { type: 'array', item: { type: 'string', min: 1, max: 3 }, max: 2, optional: true },
    config: { type: 'object', properties: { id: { type: 'string', min: 1, max: 4 } }, optional: true },
    note: { type: 'string', optional: true },
  }
  const good = validate(schema, {
    name: 'abc',
    count: 3,
    enabled: true,
    mode: 'fast',
    tags: ['a', 'bc'],
    config: { id: 'p1' },
  })
  assert.equal(good.ok, true)
  assert.deepEqual(good.values, {
    name: 'abc',
    count: 3,
    enabled: true,
    mode: 'fast',
    tags: ['a', 'bc'],
    config: { id: 'p1' },
  })

  const missing = validate(schema, { count: 3 })
  assert.equal(missing.ok, false)
  assert.equal(missing.field, 'name')
  assert.ok(missing.message.includes('name'))

  const badString = validate(schema, { name: 'abcdef' })
  assert.equal(badString.ok, false)
  assert.equal(badString.field, 'name')

  const badInt = validate(schema, { name: 'a', count: 1.5 })
  assert.equal(badInt.ok, false)
  assert.equal(badInt.field, 'count')

  const badBool = validate(schema, { name: 'a', count: 3, enabled: 'yes' })
  assert.equal(badBool.ok, false)
  assert.equal(badBool.field, 'enabled')

  const badEnum = validate(schema, { name: 'a', count: 3, mode: 'slow' })
  assert.equal(badEnum.ok, false)
  assert.equal(badEnum.field, 'mode')

  const tooMany = validate(schema, { name: 'a', count: 3, tags: ['a', 'b', 'c'] })
  assert.equal(tooMany.ok, false)
  assert.equal(tooMany.field, 'tags')

  const badItem = validate(schema, { name: 'a', count: 3, tags: ['a', 'bcde'] })
  assert.equal(badItem.ok, false)
  assert.equal(badItem.field, 'tags[1]')

  const badObject = validate(schema, { name: 'a', count: 3, config: {} })
  assert.equal(badObject.ok, false)
  assert.equal(badObject.field, 'config.id')
  assert.ok(badObject.message.includes('id'))

  const optional = validate({ note: { type: 'string', optional: true } }, {})
  assert.equal(optional.ok, true)
  assert.deepEqual(optional.values, {})
})

test('确认令牌只能用一次', () => {
  const store = createConfirmStore()
  const token = store.issue({ action: 'project.delete', projectId: 'p_abcd123456', payload: { id: 'p_abcd123456' } })
  assert.match(token, /^[0-9a-f]{64}$/)
  assert.equal(store.stats().size, 1)

  const args = confirmArgs('project.delete', { id: 'p_abcd123456' }, 'p_abcd123456')
  assert.equal(store.consume(token, args), true)
  assert.equal(store.stats().size, 0)
  assert.throws(() => store.consume(token, args), assertConfirmRequired)
})

test('参数改变后确认令牌无效', () => {
  const store = createConfirmStore()
  const token = store.issue({ action: 'project.delete', projectId: 'p_abcd123456', payload: { id: 'p_abcd123456' } })
  assert.throws(
    () => store.consume(token, confirmArgs('project.delete', { id: 'p_other' }, 'p_abcd123456')),
    assertConfirmRequired,
  )
  assert.equal(store.stats().size, 1)
})

test('确认令牌 5 分钟后过期，过期边界按 now() >= expiresAt', () => {
  let clock = 1_000
  const store = createConfirmStore({ now: () => clock })
  const args = confirmArgs('gitExport.run', { projectId: 'p_abcd123456' }, 'p_abcd123456')

  const beforeExpiry = store.issue({ action: 'gitExport.run', projectId: 'p_abcd123456', payload: { projectId: 'p_abcd123456' } })
  clock = 1_000 + CONFIRM_TTL_MS - 1
  assert.equal(store.consume(beforeExpiry, args), true)

  const expired = store.issue({ action: 'gitExport.run', projectId: 'p_abcd123456', payload: { projectId: 'p_abcd123456' } })
  clock = 1_000 + CONFIRM_TTL_MS - 1 + CONFIRM_TTL_MS
  assert.throws(() => store.consume(expired, args), assertConfirmRequired)
})

test('确认令牌的 action 或 projectId 不符时无效', () => {
  const store = createConfirmStore()
  const token = store.issue({ action: 'defect.push', projectId: 'p_abcd123456', payload: { title: '登录失败' } })

  assert.throws(
    () => store.consume(token, confirmArgs('gitExport.run', { title: '登录失败' }, 'p_abcd123456')),
    assertConfirmRequired,
  )
  assert.throws(
    () => store.consume(token, confirmArgs('defect.push', { title: '登录失败' }, 'p_other')),
    assertConfirmRequired,
  )
})

test('hashPayload 对键顺序不敏感并忽略任意层级的 confirmToken', () => {
  assert.equal(
    hashPayload({ b: 2, a: 1, confirmToken: 'top' }),
    hashPayload({ a: 1, b: 2 }),
  )
  assert.equal(
    hashPayload({ outer: { b: 2, a: 1, confirmToken: 'nested' }, list: [{ y: 2, x: 1, confirmToken: 'deep' }] }),
    hashPayload({ list: [{ x: 1, y: 2 }], outer: { a: 1, b: 2 } }),
  )
  assert.match(hashPayload({ a: 1 }), /^[0-9a-f]{64}$/)
})

test('成功响应带 Cache-Control: no-store', async () => {
  const router = createRouter({ queue: createStubQueue() })
  const response = await router.handle(postRequest({ action: 'task.list' }))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
})

test('kind 为 task 的路由返回 202 与 taskId', async () => {
  const router = createRouter({
    queue: createStubQueue(),
    extraActions: {
      'demo.start': {
        kind: 'task',
        params: {},
        async handler() {
          return { taskId: 't_demo' }
        },
      },
    },
  })
  const result = await call(router, { action: 'demo.start' })
  assert.equal(result.status, 202)
  assert.deepEqual(result.body, { ok: true, data: { taskId: 't_demo' } })
})

test('host.mjs 可在无宿主进程加载，导出 apply 且不超过 200 行', async () => {
  const host = await import('../host.mjs')
  assert.equal(typeof host.apply, 'function')
  assert.ok(Array.isArray(host.inject))

  const source = await readFile(join(ROOT, 'host.mjs'), 'utf8')
  const count = source === '' ? 0 : source.split(/\r?\n/).length - (source.endsWith('\n') ? 1 : 0)
  assert.ok(count <= 200, `host.mjs 共 ${count} 行，超过上限 200 行`)
})
