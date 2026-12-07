// T17 接口执行测试：用本地 http.createServer 模拟被测后端，不依赖宿主（R1）。
// 每个测试使用独立状态目录；结束时关闭服务器，避免挂起 keep-alive 连接。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readdir } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'

import { buildEndpointCases } from '../server/apitest/cases.mjs'
import { createConfirmStore } from '../server/confirm.mjs'
import { projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { readJson, writeJson } from '../server/store/json-file.mjs'
import { setSecret } from '../server/store/secrets.mjs'
import { writeSettings } from '../server/store/settings.mjs'
import { createTaskQueue } from '../server/tasks/queue.mjs'
import { withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'
const PROJECT_ID = 'p_runtest001'

function createLogger() {
  const record = () => undefined
  return { debug: record, info: record, warn: record, err: record }
}

async function call(router, body) {
  const response = await router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: response.status, body: await response.json() }
}

/** 启动记录请求的本地服务器；handler 收到 (request, response, body)。 */
async function startServer(handler) {
  const requests = []
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = Buffer.concat(chunks).toString('utf8')
    requests.push({ method: request.method, url: request.url, headers: request.headers, body })
    try {
      await handler(request, response, body)
    } catch (error) {
      response.statusCode = 500
      response.setHeader('Content-Type', 'text/plain; charset=utf-8')
      response.end('模拟服务器处理请求失败')
      console.error('[apitest-run-test] 模拟服务器处理请求失败：', error)
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  let closed = false
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    async close() {
      if (closed) return
      closed = true
      await new Promise((resolve, reject) => {
        server.close(error => (error ? reject(error) : resolve()))
        server.closeAllConnections?.()
      })
    },
  }
}

function jsonResponse(response, status, value) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(value))
}

async function waitFor(predicate, description, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await predicate()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`等待超时：${description}`)
    await sleep(10)
  }
}

async function waitForTask(queue, taskId) {
  return await waitFor(async () => {
    const task = await queue.get(taskId)
    if (!task) return null
    return ['succeeded', 'partial', 'failed', 'cancelled', 'interrupted'].includes(task.status) ? task : null
  }, `任务 ${taskId} 进入终态`)
}

async function waitForRunFile(projectId, timeoutMs = 5000) {
  return await waitFor(async () => {
    const dir = projectFile(projectId, 'apitest', 'runs')
    let entries
    try {
      entries = await readdir(dir)
    } catch (error) {
      if (error && error.code === 'ENOENT') return null
      throw error
    }
    const file = entries.filter(name => name.endsWith('.json')).sort().at(-1)
    if (!file) return null
    const run = await readJson(projectFile(projectId, 'apitest', 'runs', file), null)
    return run ? { file, run } : null
  }, '运行记录写入', timeoutMs)
}

/** 直接写 project.json；只填测试关心的字段，其余由 getProject 补齐。 */
async function makeProject({ backendUrl, frontendUrl = 'http://127.0.0.1:59999', login = null }) {
  const now = new Date().toISOString()
  await writeJson(projectFile(PROJECT_ID, 'project.json'), {
    schemaVersion: 2,
    id: PROJECT_ID,
    name: '接口执行项目',
    createdAt: now,
    updatedAt: now,
    source: { kind: 'dir', path: process.cwd() },
    target: {
      frontendUrl,
      backendUrl,
      login: login ?? {
        username: '',
        hasPassword: false,
        path: '',
        mode: 'json',
        source: 'manual',
        lastCheck: null,
      },
    },
    policy: { gate: 'warn', caseMode: 'fast', reviewTimeoutSec: 60, retries: 1, autoLogin: true },
    stages: {},
  })
  return PROJECT_ID
}

function makeEndpoint(method, path, id) {
  const pathParams = [...path.matchAll(/\{([A-Za-z_][\w-]*)(?::[^}]*)?\}/g)].map(match => match[1])
  return {
    id,
    method,
    path,
    pathParams,
    file: 'routes.js',
    line: 1,
    framework: 'express',
    kind: method === 'GET' || method === 'HEAD' ? 'query' : 'mutation',
  }
}

async function writeApitest(projectId, endpoints, casesFile) {
  await writeJson(projectFile(projectId, 'apitest', 'catalog.json'), {
    schemaVersion: 2,
    scannedAt: new Date().toISOString(),
    frameworks: ['express'],
    detectedLoginPath: '',
    truncated: false,
    endpoints,
  })
  await writeJson(
    projectFile(projectId, 'apitest', 'cases.json'),
    casesFile ?? buildEndpointCases(endpoints),
  )
}

function findResult(run, method, path) {
  return run.results.find(item => item.method === method && item.path === path)
}

async function previewOf(router, projectId, endpointIds) {
  const response = await call(router, {
    action: 'apitest.runPreview',
    projectId,
    ...(endpointIds ? { endpointIds } : {}),
  })
  assert.equal(response.status, 200, JSON.stringify(response.body))
  return response.body.data
}

test('写请求没有确认令牌时返回 CONFIRM_REQUIRED，且不创建任务、不发请求', async () => {
  await withStateDir(async stateDir => {
    const server = await startServer((request, response) => jsonResponse(response, 200, { ok: true }))
    try {
      const projectId = await makeProject({ backendUrl: server.url })
      await writeApitest(projectId, [makeEndpoint('POST', '/api/orders', 'a0000001')])
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue, confirm: createConfirmStore(), log: createLogger() })

      const response = await call(router, { action: 'apitest.run', projectId, includeWrite: true })
      assert.equal(response.status, 428)
      assert.equal(response.body.error.code, 'CONFIRM_REQUIRED')
      assert.match(response.body.error.hint, /重新打开确认框/)
      assert.deepEqual(await queue.list(projectId), [], '确认失败时不应创建任务')
      assert.equal(server.requests.length, 0, '确认失败时不应发出任何请求')
    } finally {
      await server.close()
    }
  })
})

test('DELETE 接口永远不会被请求，结果标记为 skipped', async () => {
  await withStateDir(async stateDir => {
    const server = await startServer((request, response) => jsonResponse(response, 200, { ok: true }))
    try {
      const projectId = await makeProject({ backendUrl: server.url })
      await writeApitest(projectId, [
        makeEndpoint('GET', '/api/orders/{id}', 'b0000001'),
        makeEndpoint('DELETE', '/api/orders/{id}', 'b0000002'),
      ])
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue, confirm: createConfirmStore(), log: createLogger() })

      const submitted = await call(router, { action: 'apitest.run', projectId, includeWrite: false })
      assert.equal(submitted.status, 202)
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'succeeded')

      assert.equal(server.requests.filter(item => item.method === 'DELETE').length, 0, 'DELETE 一次都不能发')
      const run = (await waitForRunFile(projectId)).run
      const deleted = findResult(run, 'DELETE', '/api/orders/{id}')
      assert.equal(deleted.status, 'skipped')
      assert.match(deleted.reason, /删除请求不会执行/)
      assert.equal(run.summary.blocked, 1)
      assert.equal(run.summary.read, 1)
      assert.equal(run.summary.passed, 1)
      assert.equal(server.requests.length, 1, '只有只读接口发了一次请求')
    } finally {
      await server.close()
    }
  })
})

test('路径参数被改成完整外部 URL 时被拦截，外部服务器收到 0 次请求', async () => {
  await withStateDir(async stateDir => {
    const server = await startServer((request, response) => jsonResponse(response, 200, { ok: true }))
    const external = await startServer((request, response) => jsonResponse(response, 200, { leaked: true }))
    try {
      const projectId = await makeProject({ backendUrl: server.url })
      const endpoint = makeEndpoint('GET', '/api/orders/{id}', 'c0000001')
      const casesFile = buildEndpointCases([endpoint])
      casesFile.cases[0].pathParams = { id: `${external.url}/evil` }
      await writeApitest(projectId, [endpoint], casesFile)
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue, confirm: createConfirmStore(), log: createLogger() })

      const submitted = await call(router, { action: 'apitest.run', projectId, includeWrite: false })
      assert.equal(submitted.status, 202)
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'succeeded')

      assert.equal(external.requests.length, 0, '外部服务器不能收到请求')
      assert.equal(server.requests.length, 0, '项目服务器也不应收到注入的请求')
      const run = (await waitForRunFile(projectId)).run
      const injected = findResult(run, 'GET', '/api/orders/{id}')
      assert.equal(injected.status, 'skipped')
      assert.match(injected.reason, /路径参数/)
      assert.match(injected.reason, /拦截/)
    } finally {
      await external.close()
      await server.close()
    }
  })
})

test('取消任务后未开始的接口标记为 not_run，已完成的结果保留', async () => {
  await withStateDir(async stateDir => {
    const server = await startServer(async (request, response) => {
      await sleep(150)
      jsonResponse(response, 200, { ok: true })
    })
    try {
      const projectId = await makeProject({ backendUrl: server.url })
      const endpoints = [1, 2, 3, 4, 5].map(index => (
        makeEndpoint('GET', `/api/slow/${index}`, `d000000${index}`)
      ))
      await writeApitest(projectId, endpoints)
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue, confirm: createConfirmStore(), log: createLogger() })

      const submitted = await call(router, { action: 'apitest.run', projectId, includeWrite: false })
      assert.equal(submitted.status, 202)
      const taskId = submitted.body.data.taskId

      // 并发 4：等到服务器已经收到 4 个请求时取消，第 5 个还未开始。
      await waitFor(() => server.requests.length >= 4, '前 4 个请求到达')
      await queue.cancel(taskId)
      const task = await waitForTask(queue, taskId)
      assert.equal(task.status, 'cancelled')

      const { run } = await waitForRunFile(projectId)
      assert.equal(run.status, 'cancelled')
      assert.equal(run.results.length, 5)
      const notRun = run.results.filter(item => item.status === 'not_run')
      assert.equal(notRun.length, 1, '未开始的接口应标记 not_run')
      assert.match(notRun[0].reason, /任务已取消，未执行/)
      assert.equal(run.results.filter(item => item.status === 'passed').length, 4, '已完成的请求结果应保留')
    } finally {
      await server.close()
    }
  })
})

test('结果判定表：200/500/404 带参数/401 与写请求 422 分别判定', async () => {
  await withStateDir(async stateDir => {
    const server = await startServer((request, response) => {
      if (request.method === 'POST' && request.url === '/api/auth/login') {
        jsonResponse(response, 200, { token: 'abc' })
        return
      }
      if (request.method === 'GET' && request.url === '/api/ok') {
        jsonResponse(response, 200, { ok: true })
        return
      }
      if (request.method === 'GET' && request.url === '/api/error') {
        jsonResponse(response, 500, { error: 'boom' })
        return
      }
      if (request.method === 'GET' && request.url === '/api/secure') {
        jsonResponse(response, 401, { error: '需要登录' })
        return
      }
      if (request.method === 'GET' && request.url === '/api/missing') {
        jsonResponse(response, 404, { error: 'not found' })
        return
      }
      if (request.method === 'POST' && request.url === '/api/orders') {
        jsonResponse(response, 422, { error: '请求体不合法' })
        return
      }
      jsonResponse(response, 404, { error: 'not found' })
    })
    try {
      const projectId = await makeProject({
        backendUrl: server.url,
        login: {
          username: 'tester01',
          hasPassword: true,
          path: '/api/auth/login',
          mode: 'json',
          source: 'manual',
          lastCheck: null,
        },
      })
      await setSecret(`project:${projectId}:password`, 'Passw0rd-run')
      await writeApitest(projectId, [
        makeEndpoint('GET', '/api/ok', 'e0000001'),
        makeEndpoint('GET', '/api/error', 'e0000002'),
        makeEndpoint('GET', '/api/orders/{id}', 'e0000003'),
        makeEndpoint('GET', '/api/secure', 'e0000004'),
        makeEndpoint('POST', '/api/orders', 'e0000005'),
        makeEndpoint('GET', '/api/missing', 'e0000006'),
      ])
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const confirm = createConfirmStore()
      const router = createRouter({ queue, confirm, log: createLogger() })

      const preview = await previewOf(router, projectId)
      assert.equal(preview.write.length, 1)
      assert.equal(typeof preview.confirmToken, 'string')

      const submitted = await call(router, {
        action: 'apitest.run',
        projectId,
        includeWrite: true,
        confirmToken: preview.confirmToken,
      })
      assert.equal(submitted.status, 202)
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'partial')

      const run = (await waitForRunFile(projectId)).run
      assert.equal(run.login.ok, true)
      assert.equal(findResult(run, 'GET', '/api/ok').status, 'passed')
      assert.equal(findResult(run, 'GET', '/api/error').status, 'failed')
      assert.match(findResult(run, 'GET', '/api/error').reason, /500/)
      assert.equal(findResult(run, 'GET', '/api/orders/{id}').status, 'skipped')
      assert.match(findResult(run, 'GET', '/api/orders/{id}').reason, /示例参数不存在/)
      const missing = findResult(run, 'GET', '/api/missing')
      assert.equal(missing.status, 'failed', '404 且无路径参数应判定失败')
      assert.match(missing.reason, /接口不存在/)
      const secure = findResult(run, 'GET', '/api/secure')
      assert.equal(secure.status, 'failed')
      assert.match(secure.reason, /已登录但没有权限/)
      const rejected = findResult(run, 'POST', '/api/orders')
      assert.equal(rejected.status, 'passed')
      assert.match(rejected.reason, /正确拒绝了空请求体/)
      assert.equal(run.summary.executed, run.summary.passed + run.summary.failed)
    } finally {
      await server.close()
    }
  })
})

test('登录只执行一次，后续请求带 Authorization: Bearer 令牌', async () => {
  await withStateDir(async stateDir => {
    const server = await startServer((request, response) => {
      if (request.method === 'POST' && request.url === '/api/auth/login') {
        response.setHeader('Set-Cookie', 'sid=abc; Path=/')
        jsonResponse(response, 200, { token: 'abc' })
        return
      }
      jsonResponse(response, 200, { ok: true })
    })
    try {
      const projectId = await makeProject({
        backendUrl: server.url,
        login: {
          username: 'tester01',
          hasPassword: true,
          path: '/api/auth/login',
          mode: 'json',
          source: 'manual',
          lastCheck: null,
        },
      })
      await setSecret(`project:${projectId}:password`, 'Passw0rd-login-once')
      await writeApitest(projectId, [
        makeEndpoint('GET', '/api/a', 'f0000001'),
        makeEndpoint('GET', '/api/b', 'f0000002'),
        makeEndpoint('GET', '/api/c', 'f0000003'),
      ])
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue, confirm: createConfirmStore(), log: createLogger() })

      const submitted = await call(router, { action: 'apitest.run', projectId, includeWrite: false })
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'succeeded')

      const loginRequests = server.requests.filter(item => item.url === '/api/auth/login')
      assert.equal(loginRequests.length, 1, '整个运行只登录一次')
      const apiRequests = server.requests.filter(item => item.url !== '/api/auth/login')
      assert.equal(apiRequests.length, 3)
      for (const item of apiRequests) {
        assert.equal(item.headers.authorization, 'Bearer abc', `${item.url} 应带登录令牌`)
        assert.equal(item.headers.cookie, 'sid=abc', `${item.url} 应带登录 Cookie`)
      }
      const run = (await waitForRunFile(projectId)).run
      assert.equal(run.login.ok, true)
      assert.equal(run.summary.passed, 3)
      assert.equal('token' in run.login, false, '运行记录不能保存登录令牌')
      assert.equal('cookie' in run.login, false, '运行记录不能保存登录 Cookie')
    } finally {
      await server.close()
    }
  })
})

test('allowWriteRequests 为 never 时写请求 skipped 且一次都不发', async () => {
  await withStateDir(async stateDir => {
    const server = await startServer((request, response) => jsonResponse(response, 200, { ok: true }))
    try {
      await writeSettings({ safety: { allowWriteRequests: 'never' } })
      const projectId = await makeProject({ backendUrl: server.url })
      await writeApitest(projectId, [
        makeEndpoint('GET', '/api/orders', 'g0000001'),
        makeEndpoint('POST', '/api/orders', 'g0000002'),
      ])
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const confirm = createConfirmStore()
      const router = createRouter({ queue, confirm, log: createLogger() })
      // 即使调用方自己拿了一个有效令牌，never 策略也不允许发出写请求。
      const confirmToken = confirm.issue({
        action: 'apitest.run',
        projectId,
        payload: { projectId, endpointIds: [], includeWrite: true },
      })

      const submitted = await call(router, {
        action: 'apitest.run',
        projectId,
        includeWrite: true,
        confirmToken,
      })
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'succeeded')

      assert.equal(server.requests.filter(item => item.method === 'POST').length, 0)
      assert.equal(server.requests.filter(item => item.url === '/api/orders' && item.method === 'POST').length, 0)
      const run = (await waitForRunFile(projectId)).run
      const blocked = findResult(run, 'POST', '/api/orders')
      assert.equal(blocked.status, 'skipped')
      assert.match(blocked.reason, /安全规则禁止写请求/)
      assert.equal(findResult(run, 'GET', '/api/orders').status, 'passed')
    } finally {
      await server.close()
    }
  })
})

test('响应体脱敏并截断到 4096 字符以内，不出现明文密码', async () => {
  await withStateDir(async stateDir => {
    const secret = 'super-secret-password-123'
    const server = await startServer((request, response) => {
      response.statusCode = 200
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.end(JSON.stringify({ password: secret, data: 'x'.repeat(10000) }))
    })
    try {
      const projectId = await makeProject({ backendUrl: server.url })
      await writeApitest(projectId, [makeEndpoint('GET', '/api/profile', 'h0000001')])
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue, confirm: createConfirmStore(), log: createLogger() })

      const submitted = await call(router, { action: 'apitest.run', projectId, includeWrite: false })
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'succeeded')

      const run = (await waitForRunFile(projectId)).run
      const preview = run.results[0].response.bodyPreview
      assert.ok(preview.length <= 4096, `响应体预览应不超过 4096 字符，实际 ${preview.length}`)
      assert.equal(preview.includes(secret), false, '运行记录里不能出现明文密码')
      assert.ok(preview.includes('[REDACTED]'), '密码字段应替换为脱敏标记')
    } finally {
      await server.close()
    }
  })
})

test('运行记录写入 apitest/runs，更新阶段 lastRunId 并清除旧的门禁放行理由', async () => {
  await withStateDir(async stateDir => {
    const server = await startServer((request, response) => jsonResponse(response, 200, { ok: true }))
    try {
      const projectId = await makeProject({ backendUrl: server.url })
      await writeApitest(projectId, [makeEndpoint('GET', '/api/orders', 'i0000001')])
      const projectPath = projectFile(projectId, 'project.json')
      const projectJson = await readJson(projectPath, null)
      projectJson.stages = { apitest: { status: 'done', lastRunId: 'r_old' } }
      projectJson.policy.gateOverride = { reason: '历史放行', at: '2026-01-01T00:00:00.000Z' }
      await writeJson(projectPath, projectJson)

      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue, confirm: createConfirmStore(), log: createLogger() })
      const submitted = await call(router, { action: 'apitest.run', projectId, includeWrite: false })
      const task = await waitForTask(queue, submitted.body.data.taskId)
      assert.equal(task.status, 'succeeded')
      assert.match(task.resultRef, /^apitest\/runs\/r_.+\.json$/)

      const run = await readJson(projectFile(projectId, ...task.resultRef.split('/')), null)
      assert.ok(run, '运行记录文件应存在')
      assert.equal(run.schemaVersion, 2)
      assert.equal(run.kind, 'apitest')
      assert.equal(run.projectId, projectId)
      assert.match(run.id, /^r_[0-9]{8}T[0-9]{6}_[0-9a-f]{4}$/)
      assert.ok(run.startedAt)
      assert.ok(run.finishedAt)
      assert.equal(run.summary.executed, 1)
      assert.equal(run.results.length, 1)

      const saved = await readJson(projectPath, null)
      assert.equal(saved.stages.apitest.lastRunId, run.id)
      assert.equal(saved.stages.apitest.status, 'done', '只更新 lastRunId，不覆盖已有状态')
      assert.equal('gateOverride' in saved.policy, false, '旧的放行理由应被删除')
      assert.equal(saved.policy.gate, 'warn')
    } finally {
      await server.close()
    }
  })
})

test('preview 正确统计只读、写与拦截，只有写请求时返回确认令牌', async () => {
  await withStateDir(async stateDir => {
    const server = await startServer((request, response) => jsonResponse(response, 200, { ok: true }))
    try {
      const projectId = await makeProject({ backendUrl: server.url })
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue, confirm: createConfirmStore(), log: createLogger() })

      await writeApitest(projectId, [
        makeEndpoint('GET', '/api/a', 'j0000001'),
        makeEndpoint('GET', '/api/b', 'j0000002'),
      ])
      const readOnly = await previewOf(router, projectId)
      assert.equal(readOnly.read, 2)
      assert.equal(readOnly.total, 2)
      assert.deepEqual(readOnly.write, [])
      assert.deepEqual(readOnly.blocked, [])
      assert.equal(Object.hasOwn(readOnly, 'confirmToken'), false, '全只读时不应返回令牌')

      await writeApitest(projectId, [
        makeEndpoint('GET', '/api/a', 'k0000001'),
        makeEndpoint('POST', '/api/orders/cancel', 'k0000002'),
        makeEndpoint('DELETE', '/api/orders/{id}', 'k0000003'),
      ])
      const mixed = await previewOf(router, projectId)
      assert.equal(mixed.read, 1)
      assert.equal(mixed.total, 3)
      assert.equal(mixed.write.length, 1)
      assert.equal(mixed.write[0].method, 'POST')
      assert.equal(mixed.write[0].path, '/api/orders/cancel')
      assert.equal(mixed.write[0].dangerous, true)
      assert.equal(mixed.blocked.length, 1)
      assert.equal(mixed.blocked[0].method, 'DELETE')
      assert.match(mixed.blocked[0].reason, /删除请求不会执行/)
      assert.equal(typeof mixed.confirmToken, 'string')
    } finally {
      await server.close()
    }
  })
})

test('没有扫描结果时 preview 返回 BAD_INPUT，不生成占位接口', async () => {
  await withStateDir(async stateDir => {
    const projectId = await makeProject({ backendUrl: 'http://127.0.0.1:59998' })
    const queue = createTaskQueue({ stateDir, logger: createLogger() })
    const router = createRouter({ queue, confirm: createConfirmStore(), log: createLogger() })
    const response = await call(router, { action: 'apitest.runPreview', projectId })
    assert.equal(response.status, 400)
    assert.equal(response.body.error.code, 'BAD_INPUT')
    assert.match(response.body.error.message, /还没有扫描接口/)
  })
})
