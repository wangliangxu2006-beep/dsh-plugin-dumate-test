// T10 登录探测测试：用本地 http.createServer 模拟各种登录服务，不依赖宿主（R1）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { createConfirmStore } from '../server/confirm.mjs'
import { probeLogin, testConnection } from '../server/login/probe.mjs'
import { projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { createProject, getProject, updateProject } from '../server/store/projects.mjs'
import { setSecret } from '../server/store/secrets.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'

let nameSeed = 0

function createStubQueue() {
  return {
    async list() {
      return []
    },
    async get() {
      return null
    },
    async cancel() {
      return null
    },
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

/**
 * 启动一个记录请求的本地服务器。handler 收到 (request, response, body)。
 * 返回 { url, requests, close }，close 会关掉所有 keep-alive 连接，避免测试挂住。
 */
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
      console.error('[login-test] 模拟服务器处理请求失败：', error)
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

async function makeSource(prefix, files = {}) {
  const dir = await makeTempDir(prefix)
  for (const [name, content] of Object.entries(files)) {
    const target = join(dir, name)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content)
  }
  return dir
}

async function makeProject(sourceDir, frontendUrl) {
  nameSeed += 1
  return await createProject({
    name: `登录项目${nameSeed}`,
    source: { kind: 'dir', path: sourceDir },
    frontendUrl,
  })
}

/** 用 setSecret 注入密码，再通过 project.update 让项目标记为“已保存密码”。 */
async function configureLogin(projectId, options = {}) {
  const username = options.username ?? 'tester01'
  const password = options.password ?? 'Passw0rd-login'
  const path = options.path ?? ''
  const mode = options.mode ?? 'json'
  await setSecret(`project:${projectId}:password`, password)
  return await updateProject(projectId, {
    password,
    target: { login: { username, path, mode } },
  })
}

async function readProjectJson(projectId) {
  return JSON.parse(await readFile(projectFile(projectId, 'project.json'), 'utf8'))
}

test('SPA 首页对所有路径返回 200 网页时判定登录失败', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-login-spa-', { 'index.html': '<html><body>单页应用</body></html>' })
    const server = await startServer((request, response) => {
      response.statusCode = 200
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.end('<html><body>单页应用首页</body></html>')
    })
    try {
      const project = await makeProject(source, server.url)
      await configureLogin(project.id, { password: 'Passw0rd-spa' })
      const result = await probeLogin(await getProject(project.id))

      assert.equal(result.ok, false)
      assert.ok(result.detail.includes('网页'), `detail 应说明返回的是网页：${result.detail}`)
      assert.ok(result.attempts >= 1)
      assert.equal(result.source, 'manual')

      const raw = await readProjectJson(project.id)
      assert.equal(raw.target.login.lastCheck.ok, false)
      assert.ok(raw.target.login.lastCheck.detail.includes('网页'))
      assert.equal(raw.target.login.path, '')
      assert.equal(raw.target.login.source, 'manual')
    } finally {
      await server.close()
      await removeDir(source)
    }
  })
})

test('JSON 登录返回 token 时判定成功并写回 target.login.source = probe', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-login-json-', { 'src/main.js': 'console.log("首页")' })
    const password = 'Passw0rd-json-123'
    const server = await startServer((request, response) => {
      response.statusCode = 200
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.end(JSON.stringify({ token: 'x' }))
    })
    try {
      const project = await makeProject(source, server.url)
      await configureLogin(project.id, { password })
      const result = await probeLogin(await getProject(project.id))

      assert.equal(result.ok, true)
      assert.equal(result.mode, 'json')
      assert.equal(result.path, '/api/auth/login')
      assert.equal(result.source, 'probe')
      assert.equal(result.attempts, 1)
      assert.equal(server.requests.filter(item => item.method === 'POST').length, 1)

      const raw = await readProjectJson(project.id)
      assert.equal(raw.target.login.source, 'probe')
      assert.equal(raw.target.login.path, '/api/auth/login')
      assert.equal(raw.target.login.mode, 'json')
      assert.equal(raw.target.login.lastCheck.ok, true)
      assert.ok(raw.target.login.lastCheck.at)

      const text = await readFile(projectFile(project.id, 'project.json'), 'utf8')
      assert.equal(text.includes(password), false)
    } finally {
      await server.close()
      await removeDir(source)
    }
  })
})

test('需要 CSRF 的表单登录：GET 取隐藏字段与 Cookie 后 POST 跳转成功', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-login-form-', { 'index.html': '<html></html>' })
    let postChecked = false
    const server = await startServer((request, response, body) => {
      if (request.method === 'GET' && request.url === '/login') {
        response.statusCode = 200
        response.setHeader('Content-Type', 'text/html; charset=utf-8')
        response.setHeader('Set-Cookie', 'sid=abc; Path=/')
        response.end('<html><form><input type="hidden" name="_csrf" value="csrf-token-1"></form></html>')
        return
      }
      if (request.method === 'POST' && request.url === '/login') {
        postChecked = true
        assert.ok(body.includes('username=tester01'), `表单应包含用户名：${body}`)
        assert.ok(body.includes('_csrf=csrf-token-1'), `表单应包含 CSRF 字段：${body}`)
        assert.ok(String(request.headers.cookie || '').includes('sid=abc'), 'POST 应带上登录页返回的 Cookie')
        response.statusCode = 302
        response.setHeader('Location', '/dashboard')
        response.setHeader('Set-Cookie', 'session=ok; Path=/')
        response.end()
        return
      }
      response.statusCode = 404
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ error: 'not found' }))
    })
    try {
      const project = await makeProject(source, server.url)
      await configureLogin(project.id, { password: 'Passw0rd-form', path: '/login', mode: 'form' })
      const result = await probeLogin(await getProject(project.id))

      assert.equal(postChecked, true)
      assert.equal(result.ok, true, `表单登录应成功：${result.detail}`)
      assert.equal(result.mode, 'form')
      assert.equal(result.path, '/login')
      assert.equal(result.attempts, 1)
      assert.equal(server.requests.filter(item => item.method === 'POST').length, 1)
      assert.equal(server.requests.filter(item => item.method === 'GET').length, 1)

      const raw = await readProjectJson(project.id)
      assert.equal(raw.target.login.lastCheck.ok, true)
      assert.equal(raw.target.login.mode, 'form')
      assert.equal(raw.target.login.source, 'probe')
    } finally {
      await server.close()
      await removeDir(source)
    }
  })
})

test('手动填写登录接口时只发 1 次 POST，不尝试其它候选', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-login-manual-', {
      'src/api.js': "export const otherLogin = '/api/other/login'\n",
    })
    const server = await startServer((request, response) => {
      response.statusCode = 200
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ token: 'manual-token' }))
    })
    try {
      const project = await makeProject(source, server.url)
      await configureLogin(project.id, { password: 'Passw0rd-manual', path: '/api/auth/login', mode: 'json' })
      const result = await probeLogin(await getProject(project.id), {
        sourceDir: source,
        detectedScanPath: '/api/scan/login',
      })

      assert.equal(result.ok, true)
      assert.equal(result.path, '/api/auth/login')
      assert.equal(result.attempts, 1)
      assert.equal(server.requests.filter(item => item.method === 'POST').length, 1)
      assert.equal(server.requests.length, 1)
    } finally {
      await server.close()
      await removeDir(source)
    }
  })
})

test('创建与更新项目期间服务器收到 0 次登录请求', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-login-zero-', { 'src/main.js': "const login = '/api/auth/login'\n" })
    const server = await startServer((request, response) => {
      response.statusCode = 200
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ token: 'should-not-be-used' }))
    })
    try {
      const project = await makeProject(source, server.url)
      await configureLogin(project.id, { password: 'Passw0rd-zero' })
      await updateProject(project.id, {
        target: { frontendUrl: server.url, login: { username: 'tester02', path: '/api/auth/login' } },
        policy: { retries: 2 },
      })
      assert.equal(server.requests.length, 0)
    } finally {
      await server.close()
      await removeDir(source)
    }
  })
})

test('失败标志、HTTP 401、2xx 无令牌无 Cookie 都判定登录失败', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-login-fail-', { 'index.html': '<html></html>' })
    const failFlag = await startServer((request, response) => {
      response.statusCode = 200
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ success: false }))
    })
    const unauthorized = await startServer((request, response) => {
      response.statusCode = 401
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ code: 401, error: '用户名或密码不正确' }))
    })
    const noToken = await startServer((request, response) => {
      response.statusCode = 200
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ message: '已经收到请求' }))
    })
    try {
      const first = await makeProject(source, failFlag.url)
      await configureLogin(first.id, { password: 'Passw0rd-flag', path: '/api/auth/login', mode: 'json' })
      const firstResult = await probeLogin(await getProject(first.id))
      assert.equal(firstResult.ok, false)
      assert.ok(firstResult.detail.includes('失败'), `detail 应说明接口返回失败：${firstResult.detail}`)
      assert.equal((await readProjectJson(first.id)).target.login.lastCheck.ok, false)

      const second = await makeProject(source, unauthorized.url)
      await configureLogin(second.id, { password: 'Passw0rd-401', path: '/api/auth/login', mode: 'json' })
      const secondResult = await probeLogin(await getProject(second.id))
      assert.equal(secondResult.ok, false)
      assert.ok(secondResult.detail.includes('401'))

      const third = await makeProject(source, noToken.url)
      await configureLogin(third.id, { password: 'Passw0rd-empty', path: '/api/auth/login', mode: 'json' })
      const thirdResult = await probeLogin(await getProject(third.id))
      assert.equal(thirdResult.ok, false)
      assert.ok(thirdResult.detail.includes('登录凭据'), `detail 应说明没有登录凭据：${thirdResult.detail}`)
      assert.equal(thirdResult.attempts, 1)
    } finally {
      await failFlag.close()
      await unauthorized.close()
      await noToken.close()
      await removeDir(source)
    }
  })
})

test('未手动填写时最多尝试 4 个候选地址', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-login-max-', {
      'src/config.js': "export const loginUrl = '/api/source/login'\n",
    })
    const server = await startServer((request, response) => {
      response.statusCode = 404
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ error: '没有这个接口' }))
    })
    try {
      const project = await makeProject(source, server.url)
      await configureLogin(project.id, { password: 'Passw0rd-max' })
      const result = await probeLogin(await getProject(project.id), {
        sourceDir: source,
        detectedScanPath: '/scan/auth/token',
      })

      assert.equal(result.ok, false)
      assert.equal(result.attempts, 4)
      assert.equal(server.requests.filter(item => item.method === 'POST').length, 4)
      assert.equal(server.requests.length, 4)
    } finally {
      await server.close()
      await removeDir(source)
    }
  })
})

test('testConnection 前端可达时 ok，服务关闭后返回失败且不抛错', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-login-connect-', { 'index.html': '<html></html>' })
    const server = await startServer((request, response) => {
      response.statusCode = 200
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.end('<html><body>首页</body></html>')
    })
    let project = null
    try {
      project = await makeProject(source, server.url)
      const reachable = await testConnection(project.id)
      assert.equal(reachable.frontend.ok, true)
      assert.equal(reachable.frontend.status, 200)
      assert.ok(reachable.frontend.ms >= 0)
      assert.equal(reachable.backend, null)
      assert.equal(reachable.login, null)

      await server.close()
      const unreachable = await testConnection(project.id)
      assert.equal(unreachable.frontend.ok, false)
      assert.equal(unreachable.frontend.status, 0)
      assert.ok(unreachable.frontend.detail.includes('无法访问'))
      assert.equal(unreachable.backend, null)
      assert.equal(unreachable.login, null)
    } finally {
      await server.close()
      await removeDir(source)
    }
  })
})

test('router 已登记 project.testConnection，返回前端与登录两项结果', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-login-router-', { 'index.html': '<html></html>' })
    const server = await startServer((request, response) => {
      if (request.method === 'GET') {
        response.statusCode = 200
        response.setHeader('Content-Type', 'text/html; charset=utf-8')
        response.end('<html><body>首页</body></html>')
        return
      }
      response.statusCode = 200
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ token: 'router-token' }))
    })
    try {
      const project = await makeProject(source, server.url)
      await configureLogin(project.id, { password: 'Passw0rd-router' })
      const router = createRouter({
        queue: createStubQueue(),
        confirm: createConfirmStore(),
      })
      const response = await call(router, { action: 'project.testConnection', projectId: project.id })
      assert.equal(response.status, 200)
      assert.equal(response.body.ok, true)
      const data = response.body.data
      assert.equal(data.frontend.ok, true)
      assert.equal(data.backend, null)
      assert.equal(data.login.ok, true)
      assert.equal(data.login.path, '/api/auth/login')
      assert.equal(data.login.attempts, 1)
      assert.equal(JSON.stringify(response.body).includes('Passw0rd-router'), false)
    } finally {
      await server.close()
      await removeDir(source)
    }
  })
})
