// T16 接口扫描测试：逐框架识别接口、前缀拼接、路径参数、安全分类与端到端写盘。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { isAbsolute, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

import { scanEndpoints } from '../server/apitest/scan.mjs'
import { buildEndpointCases, readEndpointCases, saveEndpointCases, updateEndpointCase } from '../server/apitest/cases.mjs'
import { checkRequest, classify } from '../server/apitest/safety.mjs'
import { projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { readJson } from '../server/store/json-file.mjs'
import { createProject } from '../server/store/projects.mjs'
import { createTaskQueue } from '../server/tasks/queue.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'
const FIXTURE_ROOT = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'apitest')

const FIXTURES = [
  {
    framework: 'spring',
    dir: 'spring',
    file: 'OrderController.java',
    expected: [
      ['GET', '/api/orders/list'],
      ['POST', '/api/orders/{id}/cancel'],
      ['PUT', '/api/orders/{id}'],
      ['GET', '/api/orders/tags'],
      ['GET', '/api/orders/labels'],
      ['DELETE', '/api/orders'],
    ],
  },
  {
    framework: 'express',
    dir: 'express',
    file: 'routes.js',
    expected: [
      ['GET', '/api/orders'],
      ['POST', '/api/orders'],
      ['GET', '/api/orders/:id'],
      ['PUT', '/api/orders/:id'],
      ['DELETE', '/api/orders/:id'],
      ['POST', '/api/auth/login'],
      ['GET', '/health'],
    ],
  },
  {
    framework: 'flask',
    dir: 'flask',
    file: 'app.py',
    expected: [
      ['GET', '/api/orders'],
      ['POST', '/api/orders'],
      ['PUT', '/api/orders/<int:id>'],
      ['DELETE', '/api/orders/<int:id>'],
      ['GET', '/health'],
    ],
  },
  {
    framework: 'fastapi',
    dir: 'fastapi',
    file: 'main.py',
    expected: [
      ['GET', '/api/v1/orders'],
      ['POST', '/api/v1/orders/{id}/cancel'],
      ['PATCH', '/api/v1/orders/{id}'],
      ['GET', '/health'],
    ],
  },
  {
    framework: 'django',
    dir: 'django',
    file: 'urls.py',
    expected: [
      ['GET', '/api/orders'],
      ['GET', '/api/orders/<int:id>'],
      ['GET', '/api/legacy'],
    ],
  },
  {
    framework: 'gin',
    dir: 'gin',
    file: 'main.go',
    expected: [
      ['GET', '/api/orders'],
      ['POST', '/api/orders'],
      ['PUT', '/api/v1/orders/:id'],
      ['GET', '/health'],
    ],
  },
]

const scanCache = new Map()

async function scanFixture(name) {
  if (!scanCache.has(name)) {
    scanCache.set(name, await scanEndpoints({ sourceDir: join(FIXTURE_ROOT, name) }))
  }
  return scanCache.get(name)
}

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
    return ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(task.status) ? task : null
  }, `任务 ${taskId} 进入终态`)
}

for (const fixture of FIXTURES) {
  test(`${fixture.framework} 示例能识别出预期接口并拼接前缀`, async () => {
    const result = await scanFixture(fixture.dir)
    for (const [method, path] of fixture.expected) {
      const found = result.endpoints.find(item => item.method === method && item.path === path)
      assert.ok(found, `应识别到 ${method} ${path}`)
      assert.equal(found.framework, fixture.framework)
      assert.equal(found.file, fixture.file)
      assert.ok(found.line >= 1, `${method} ${path} 的行号应为正数`)
    }
    assert.equal(result.endpoints.length, fixture.expected.length, '不应识别出多余接口')
    assert.ok(result.frameworks.includes(fixture.framework), `frameworks 应包含 ${fixture.framework}`)
    assert.equal(result.truncated, false)
  })
}

test('Spring 的 {"a","b"} 数组路径展开为两个接口', async () => {
  const result = await scanFixture('spring')
  const expanded = result.endpoints.filter(item => (
    item.method === 'GET' && ['/api/orders/tags', '/api/orders/labels'].includes(item.path)
  ))
  assert.equal(expanded.length, 2)
  assert.equal(new Set(expanded.map(item => item.id)).size, 2, '展开后的接口 id 不能重复')
})

test('每个接口结构完整：短哈希 id、绝对路径、行号与相对文件名', async () => {
  const result = await scanFixture('express')
  const expectedKeys = ['file', 'framework', 'id', 'kind', 'line', 'method', 'path', 'pathParams']
  for (const endpoint of result.endpoints) {
    assert.match(endpoint.id, /^[0-9a-f]{8}$/)
    assert.equal(
      endpoint.id,
      createHash('sha1').update(endpoint.method + endpoint.path).digest('hex').slice(0, 8),
      'id 应是 method + path 的 SHA-1 前 8 位',
    )
    assert.ok(endpoint.path.startsWith('/'), 'path 必须以 / 开头')
    assert.ok(!endpoint.path.includes('//'), 'path 不能含重复斜杠')
    assert.ok(Array.isArray(endpoint.pathParams), 'pathParams 必须是数组')
    assert.ok(!isAbsolute(endpoint.file), 'file 必须是相对路径')
    assert.ok(!endpoint.file.includes('\\'), 'file 统一使用正斜杠')
    assert.deepEqual(Object.keys(endpoint).sort(), expectedKeys)
  }
  const detail = result.endpoints.find(item => item.method === 'GET' && item.path === '/api/orders/:id')
  assert.deepEqual(detail.pathParams, ['id'])
  assert.equal(detail.kind, 'query')
  const login = result.endpoints.find(item => item.method === 'POST' && item.path === '/api/auth/login')
  assert.equal(login.kind, 'mutation')
})

test('各框架路径参数提取正确', async () => {
  const samples = [
    ['spring', 'POST', '/api/orders/{id}/cancel'],
    ['express', 'GET', '/api/orders/:id'],
    ['flask', 'PUT', '/api/orders/<int:id>'],
    ['fastapi', 'PATCH', '/api/v1/orders/{id}'],
    ['django', 'GET', '/api/orders/<int:id>'],
    ['gin', 'PUT', '/api/v1/orders/:id'],
  ]
  for (const [dir, method, path] of samples) {
    const result = await scanFixture(dir)
    const endpoint = result.endpoints.find(item => item.method === method && item.path === path)
    assert.ok(endpoint, `${dir} 应识别到 ${method} ${path}`)
    assert.deepEqual(endpoint.pathParams, ['id'], `${dir} 的路径参数应为 id`)
  }
})

test('detectedLoginPath 识别 POST /api/auth/login', async () => {
  const result = await scanFixture('express')
  assert.equal(result.detectedLoginPath, '/api/auth/login')
})

test('Django 方法未知时按 GET 处理并写入 warnings', async () => {
  const result = await scanFixture('django')
  assert.equal(result.endpoints.every(item => item.method === 'GET'), true)
  assert.equal(result.warnings.some(item => item.detail === '方法未知，按 GET 处理'), true)
})

test('空目录扫描返回空结果，不生成假接口', async () => {
  const dir = await makeTempDir('zhice-apitest-empty-')
  try {
    const result = await scanEndpoints({ sourceDir: dir })
    assert.deepEqual(result.endpoints, [])
    assert.deepEqual(result.frameworks, [])
    assert.equal(result.detectedLoginPath, '')
    assert.equal(result.truncated, false)
    assert.equal(result.scannedFiles, 0)
  } finally {
    await removeDir(dir)
  }
})

test('扫描取消时抛出 AbortError', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    scanEndpoints({ sourceDir: join(FIXTURE_ROOT, 'express'), signal: controller.signal }),
    error => {
      assert.equal(error.name, 'AbortError')
      return true
    },
  )
})

test('classify 对验收输入给出正确分类', () => {
  const cases = [
    ['POST', '/api/orders/cancel', 'write', true],
    ['POST', '/api/user/destroy', 'write', true],
    ['PUT', '/api/account/disable', 'write', true],
    ['GET', '/api/clearance/list', 'read', false],
    ['GET', '/api/password/reset-rules', 'read', false],
    ['DELETE', '/api/x', 'blocked', false],
  ]
  for (const [method, path, kind, dangerous] of cases) {
    const verdict = classify(method, path, {})
    assert.equal(verdict.kind, kind, `${method} ${path} 应归类为 ${kind}`)
    if (kind === 'write') assert.equal(verdict.dangerous, dangerous, `${method} ${path} 的危险标记不正确`)
    if (kind === 'blocked') assert.match(verdict.reason, /删除请求不会执行/)
  }
})

test('classify 命中自定义拦截词时任何方法都 blocked', () => {
  const settings = { safety: { blockedPathKeywords: ['admin'] } }
  const blocked = classify('GET', '/api/admin/users', settings)
  assert.equal(blocked.kind, 'blocked')
  assert.match(blocked.reason, /命中自定义拦截词 admin/)
  assert.equal(classify('POST', '/api/admin/users', settings).kind, 'blocked')
  assert.equal(classify('GET', '/api/users', settings).kind, 'read')
})

test('checkRequest 只允许项目主机与 allowedHosts，拒绝完整外部 URL', () => {
  const project = {
    target: { backendUrl: 'http://127.0.0.1:8080', frontendUrl: 'http://localhost:5173' },
  }
  const settings = { safety: { blockedPathKeywords: [], allowedHosts: ['api.example.com', 'https://staging.example.com'] } }
  const check = (method, url) => checkRequest({ method, url, project, settings })

  assert.equal(check('GET', 'http://127.0.0.1:8080/api/orders').ok, true)
  assert.equal(check('GET', 'http://localhost:5173/orders').ok, true)
  assert.equal(check('POST', 'http://api.example.com/api/orders').ok, true)
  assert.equal(check('HEAD', 'https://staging.example.com/health').ok, true)
  assert.equal(check('GET', 'http://evil.example.com/api/orders').ok, false)
  assert.equal(check('POST', 'http://evil.example.com/api/orders').ok, false)
  assert.equal(check('GET', 'file:///etc/passwd').ok, false)
  assert.equal(check('DELETE', 'http://127.0.0.1:8080/api/x').ok, false)

  // 路径参数被改成完整外部 URL 时，主机不再是项目主机，必须拦截。
  const injected = check('GET', 'http://evil.example.com/api/orders/1')
  assert.equal(injected.ok, false)
  assert.match(injected.reason, /evil\.example\.com/)
})

test('allowedHosts 支持逗号分隔字符串', () => {
  const project = { target: { backendUrl: '', frontendUrl: 'http://127.0.0.1:5173' } }
  const settings = { safety: { allowedHosts: 'api.example.com, https://staging.example.com' } }
  assert.equal(checkRequest({ method: 'GET', url: 'https://api.example.com/x', project, settings }).ok, true)
  assert.equal(checkRequest({ method: 'GET', url: 'https://staging.example.com/x', project, settings }).ok, true)
  assert.equal(checkRequest({ method: 'GET', url: 'https://other.example.com/x', project, settings }).ok, false)
})

test('apitest.scan 经路由与任务队列写出接口目录和用例', async () => {
  await withStateDir(async stateDir => {
    const project = await createProject({
      name: '接口扫描项目',
      source: { kind: 'dir', path: join(FIXTURE_ROOT, 'express') },
      frontendUrl: 'http://127.0.0.1:5173',
      backendUrl: 'http://127.0.0.1:8080',
    })
    const queue = createTaskQueue({ stateDir, logger: createLogger() })
    const router = createRouter({ queue })

    const response = await call(router, { action: 'apitest.scan', projectId: project.id })
    assert.equal(response.status, 202)
    const taskId = response.body.data.taskId
    assert.equal(typeof taskId, 'string')
    const task = await waitForTask(queue, taskId)
    assert.equal(task.status, 'succeeded')
    assert.equal(task.resultRef, 'apitest/catalog.json')

    const catalog = await readJson(projectFile(project.id, 'apitest', 'catalog.json'), null)
    assert.equal(catalog.schemaVersion, 2)
    assert.ok(catalog.scannedAt)
    assert.deepEqual(catalog.frameworks, ['express'])
    assert.equal(catalog.detectedLoginPath, '/api/auth/login')
    assert.equal(catalog.truncated, false)
    assert.equal(catalog.endpoints.length, 7)

    const casesFile = await readJson(projectFile(project.id, 'apitest', 'cases.json'), null)
    assert.equal(casesFile.schemaVersion, 2)
    assert.equal(casesFile.cases.length, catalog.endpoints.length)
    for (const item of casesFile.cases) {
      assert.match(item.id, /^ac_[0-9a-f]{8}$/)
      assert.equal(typeof item.endpointId, 'string')
      assert.ok(item.endpointId.length > 0)
      assert.deepEqual(item.headers, {})
      const endpoint = catalog.endpoints.find(entry => entry.id === item.endpointId)
      assert.ok(endpoint, `用例 ${item.id} 应能找到对应接口`)
      assert.equal(item.method, endpoint.method)
      assert.equal(item.path, endpoint.path)
      assert.deepEqual(Object.keys(item.pathParams).sort(), [...endpoint.pathParams].sort())
      if (endpoint.pathParams.length > 0) {
        for (const value of Object.values(item.pathParams)) assert.equal(value, '1')
      }
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(endpoint.method)) {
        assert.deepEqual(item.body, {})
      } else {
        assert.equal(item.body, null)
      }
    }
  })
})

test('接口用例可以修改路径参数与请求体并保存到 cases.json', async () => {
  await withStateDir(async () => {
    const projectId = 'p_testcase01'
    const casesFile = buildEndpointCases([
      { id: 'abc12345', method: 'POST', path: '/api/orders/{id}', pathParams: ['id'], kind: 'mutation' },
    ])
    await saveEndpointCases(projectId, casesFile)
    const saved = await readEndpointCases(projectId)
    assert.equal(saved.cases.length, 1)
    const caseId = saved.cases[0].id
    assert.deepEqual(saved.cases[0].pathParams, { id: '1' })
    assert.deepEqual(saved.cases[0].body, {})

    const updated = await updateEndpointCase(projectId, caseId, {
      pathParams: { id: '42' },
      body: { name: '新订单' },
    })
    assert.deepEqual(updated.pathParams, { id: '42' })
    assert.deepEqual(updated.body, { name: '新订单' })

    const again = await readEndpointCases(projectId)
    assert.deepEqual(again.cases[0].pathParams, { id: '42' })
    assert.deepEqual(again.cases[0].body, { name: '新订单' })

    await assert.rejects(
      updateEndpointCase(projectId, 'ac_missing', { body: {} }),
      error => error?.code === 'NOT_FOUND',
    )
  })
})
