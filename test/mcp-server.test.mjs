// MCP Server 验收测试：工具清单与 Schema、只读工具返回、外部写入的预览闸门、stdio 协议纯净。
// 全部在临时状态目录里跑，不访问真实业务系统，也不向任何代码平台发请求。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

import { TOOL_NAMES } from '../mcp/definitions.mjs'
import { createServer } from '../mcp/server.mjs'
import { projectFile } from '../server/paths.mjs'
import { writeJson } from '../server/store/json-file.mjs'
import { setSecret } from '../server/store/secrets.mjs'
import { withStateDir } from './helpers/env.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PROJECT_ID = 'p_mcptest001'
const RUN_ID = 'r_20261207T101010_abcd'
const REPORT_ID = 'rp_20261207T101500_ef01'
const PASSWORD = 'P@ss-MCP-密码-123'
const TOKEN = 'gitee_token_mcp_1234567890abcdef'
const TEST_CASES_URL = 'https://gitee.com/acme/programs/9/test_cases'

const EXPECTED_TOOLS = [
  'zhice_list_projects',
  'zhice_get_project_summary',
  'zhice_scan_pages',
  'zhice_probe_dom',
  'zhice_list_cases',
  'zhice_run_review',
  'zhice_scan_and_run_apis',
  'zhice_build_report',
  'zhice_push_gitee',
]

async function seedProject(options = {}) {
  const sourcePath = options.sourcePath || ROOT
  const now = '2026-12-07T09:00:00.000Z'
  await writeJson(projectFile(PROJECT_ID, 'project.json'), {
    schemaVersion: 2,
    id: PROJECT_ID,
    name: 'MCP 验收项目',
    createdAt: now,
    updatedAt: now,
    source: { kind: 'dir', path: sourcePath },
    target: {
      frontendUrl: 'http://127.0.0.1:5173',
      backendUrl: 'http://127.0.0.1:3000',
      login: { username: 'tester', hasPassword: true, path: '/login', mode: 'json', source: 'manual', lastCheck: null },
    },
    policy: { gate: 'off', caseMode: 'fast', reviewTimeoutSec: 60, retries: 1, autoLogin: true },
    stages: {},
  })
  await writeJson(projectFile(PROJECT_ID, 'basis.json'), { mode: 'code' })
  await writeJson(projectFile(PROJECT_ID, 'design', 'pages.json'), {
    schemaVersion: 2,
    scannedAt: now,
    truncated: false,
    techStack: { source: 'scan' },
    pages: [
      { id: 'pg_01', name: '订单列表', route: '/orders', controls: { buttons: ['查询'], inputs: ['订单号'] }, selected: true, manual: false },
      { id: 'pg_02', name: '用户中心', route: '/user', controls: { buttons: [], inputs: [] }, selected: true, manual: false },
    ],
  })
  await writeJson(projectFile(PROJECT_ID, 'design', 'cases.json'), {
    schemaVersion: 2,
    version: 2,
    confirmedVersion: 2,
    confirmedRevision: 1,
    nextNumber: 3,
    cases: [
      {
        id: 'C-0001',
        title: '订单列表按订单号查询',
        pageId: 'pg_01',
        priority: 'P0',
        category: '功能',
        precondition: '已登录',
        steps: ['打开订单列表', '输入订单号', '点击查询'],
        expected: ['列表只展示该订单'],
        negative: false,
        included: true,
        origin: 'model',
      },
      {
        id: 'C-0002',
        title: '用户中心展示昵称',
        pageId: 'pg_02',
        priority: 'P2',
        category: '功能',
        precondition: '',
        steps: ['打开用户中心'],
        expected: ['页面展示昵称'],
        negative: false,
        included: false,
        origin: 'model',
      },
    ],
  })
  await writeJson(projectFile(PROJECT_ID, 'review', 'runs', RUN_ID, 'run.json'), {
    schemaVersion: 2,
    id: RUN_ID,
    projectId: PROJECT_ID,
    startedAt: '2026-12-07T10:10:10.000Z',
    finishedAt: '2026-12-07T10:12:10.000Z',
    status: 'partial',
    target: { frontendUrl: 'http://127.0.0.1:5173', reachable: true },
    casesVersion: 2,
    summary: { passed: 0, conditional: 0, failed: 1, not_run: 0, skipped: 1, blocked: 0, executed: 1, passRate: 0 },
    results: {
      'C-0001': {
        status: 'failed',
        durationMs: 1200,
        steps: [
          { stepIndex: 1, action: 'click', target: 'text=查询', ok: true, error: '' },
          { stepIndex: 2, action: 'fill', target: 'input[name=kw]', ok: false, error: '选择器没有匹配到元素' },
        ],
        error: '第 2 步失败',
        video: '',
        log: '',
        manualVerdict: null,
        attempts: 1,
      },
      'C-0002': { status: 'skipped', durationMs: 0, steps: [], error: '', video: '', log: '', manualVerdict: null, attempts: 0 },
    },
  })
  await writeJson(projectFile(PROJECT_ID, 'reports', REPORT_ID, 'report.json'), {
    schemaVersion: 2,
    id: REPORT_ID,
    projectId: PROJECT_ID,
    run: { id: RUN_ID },
    generatedAt: '2026-12-07T10:15:00.000Z',
    withAi: false,
    summary: { raw: { passed: 0, conditional: 0, failed: 1, skipped: 1, executed: 1, passRate: 0 } },
  })
  await writeJson(join(process.env.DUMATE_STATE_DIR, 'settings.json'), {
    schemaVersion: 2,
    repo: {
      platform: 'gitee',
      url: 'https://gitee.com/acme/demo',
      defaultBranch: 'main',
      testCasesUrl: TEST_CASES_URL,
      hasToken: true,
    },
  })
  await setSecret('repo:token', TOKEN)
  await setSecret('project:' + PROJECT_ID + ':password', PASSWORD)
}

async function connectInMemory() {
  const server = createServer()
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'zhice-mcp-test', version: '0.0.0' })
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  return client
}

function payloadOf(result) {
  assert.ok(Array.isArray(result.content) && result.content.length > 0, '工具必须返回内容')
  const first = result.content[0]
  assert.equal(first.type, 'text')
  return { text: first.text, data: JSON.parse(first.text) }
}

test('tools/list 返回 9 个工具且 Schema 合法', async () => {
  const client = await connectInMemory()
  try {
    const listed = await client.listTools()
    const names = listed.tools.map(tool => tool.name)
    assert.deepEqual([...names].sort(), [...EXPECTED_TOOLS].sort())
    assert.deepEqual([...TOOL_NAMES].sort(), [...EXPECTED_TOOLS].sort())
    assert.equal(listed.tools.length, 9)

    for (const tool of listed.tools) {
      assert.match(tool.name, /^zhice_[a-z_]+$/)
      assert.equal(typeof tool.description, 'string')
      assert.ok(tool.description.length >= 20, tool.name + ' 需要清晰的中文描述')
      const schema = tool.inputSchema
      assert.equal(schema.type, 'object', tool.name + ' 的 inputSchema 必须是 object')
      assert.equal(typeof schema.properties, 'object')
      assert.equal(schema.additionalProperties, false, tool.name + ' 需要关闭额外字段')
      if (Array.isArray(schema.required)) {
        for (const key of schema.required) {
          assert.ok(Object.keys(schema.properties).includes(key), tool.name + ' 的 required 必须声明在 properties 里')
        }
      }
    }
    const push = listed.tools.find(tool => tool.name === 'zhice_push_gitee')
    assert.deepEqual(push.inputSchema.required, ['projectId', 'kind', 'confirm'])
    assert.deepEqual(push.inputSchema.properties.kind.enum, ['test_cases', 'defect'])
    const scanApi = listed.tools.find(tool => tool.name === 'zhice_scan_and_run_apis')
    assert.equal(scanApi.inputSchema.properties.runReadonly.type, 'boolean')
  } finally {
    await client.close()
  }
})

test('zhice_list_projects 返回项目、模式与阶段状态，且不含明文凭据', async () => {
  await withStateDir(async () => {
    await seedProject()
    const client = await connectInMemory()
    try {
      const { text, data } = payloadOf(await client.callTool({ name: 'zhice_list_projects', arguments: {} }))
      assert.equal(data.ok, true)
      assert.equal(data.total, 1)
      const project = data.projects[0]
      assert.equal(project.id, PROJECT_ID)
      assert.equal(project.name, 'MCP 验收项目')
      assert.equal(project.mode, 'code')
      assert.equal(project.counts.pages, 2)
      assert.equal(project.counts.cases, 2)
      assert.equal(project.counts.includedCases, 1)
      assert.equal(project.stages.config, 'done')
      assert.ok(Object.values(project.stages).every(status => typeof status === 'string'))
      assert.equal(project.target.frontendUrl, 'http://127.0.0.1:5173')
      assert.ok(!text.includes(PASSWORD), '项目列表不能出现明文密码')
      assert.ok(!text.includes(TOKEN), '项目列表不能出现明文令牌')
    } finally {
      await client.close()
    }
  })
})

test('zhice_list_cases 支持按页面、优先级与纳入评审过滤', async () => {
  await withStateDir(async () => {
    await seedProject()
    const client = await connectInMemory()
    try {
      const all = payloadOf(await client.callTool({ name: 'zhice_list_cases', arguments: { projectId: PROJECT_ID } })).data
      assert.equal(all.total, 2)
      assert.equal(all.confirmed, true)
      assert.equal(all.cases[0].id, 'C-0001')
      assert.equal(all.cases[0].priority, 'P0')
      assert.deepEqual(all.cases[0].steps, ['打开订单列表', '输入订单号', '点击查询'])

      const included = payloadOf(await client.callTool({
        name: 'zhice_list_cases',
        arguments: { projectId: PROJECT_ID, onlyIncluded: true },
      })).data
      assert.equal(included.total, 1)
      assert.equal(included.cases[0].id, 'C-0001')

      const paged = payloadOf(await client.callTool({
        name: 'zhice_list_cases',
        arguments: { projectId: PROJECT_ID, pageId: 'pg_02' },
      })).data
      assert.equal(paged.total, 1)
      assert.equal(paged.cases[0].id, 'C-0002')

      const priority = payloadOf(await client.callTool({
        name: 'zhice_list_cases',
        arguments: { projectId: PROJECT_ID, priority: 'P2' },
      })).data
      assert.equal(priority.total, 1)
      assert.equal(priority.cases[0].id, 'C-0002')

      const text = payloadOf(await client.callTool({ name: 'zhice_list_cases', arguments: { projectId: PROJECT_ID } })).text
      assert.ok(!text.includes(PASSWORD))
      assert.ok(!text.includes(TOKEN))
    } finally {
      await client.close()
    }
  })
})

test('zhice_get_project_summary 给出通过率与报告路径', async () => {
  await withStateDir(async () => {
    await seedProject()
    const client = await connectInMemory()
    try {
      const { data } = payloadOf(await client.callTool({
        name: 'zhice_get_project_summary',
        arguments: { projectId: PROJECT_ID },
      }))
      assert.equal(data.ok, true)
      assert.equal(data.counts.pages, 2)
      assert.equal(data.cases.confirmed, true)
      assert.equal(data.lastReview.runId, RUN_ID)
      assert.equal(data.lastReview.summary.passRate, 0)
      assert.equal(data.lastReview.summary.failed, 1)
      assert.ok(data.lastReview.runPath.endsWith(join('runs', RUN_ID, 'run.json')))
      assert.equal(data.lastReport.reportId, REPORT_ID)
      assert.ok(data.lastReport.paths.html.endsWith(join(REPORT_ID, 'report.html')))
      assert.equal(data.lastApitest, null)
    } finally {
      await client.close()
    }
  })
})

test('zhice_push_gitee 在 confirm 不为 true 时只预览、不发请求', async () => {
  await withStateDir(async () => {
    await seedProject()
    const client = await connectInMemory()
    const originalFetch = globalThis.fetch
    const calls = []
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method || 'GET' })
      throw new Error('预览阶段不允许发起网络请求')
    }
    try {
      const { text, data } = payloadOf(await client.callTool({
        name: 'zhice_push_gitee',
        arguments: { projectId: PROJECT_ID, kind: 'test_cases', confirm: false },
      }))
      assert.equal(data.ok, true)
      assert.equal(data.kind, 'test_cases')
      assert.equal(data.confirmed, false)
      assert.equal(data.total, 1)
      assert.equal(data.cases[0].id, 'C-0001')
      assert.equal(data.target.testCasesUrl, TEST_CASES_URL)
      assert.equal(data.target.authReady, true)
      assert.match(data.note, /预览/)
      assert.equal(calls.length, 0, 'confirm=false 时不能调用任何外部接口')
      assert.ok(!text.includes(TOKEN), '预览里不能出现明文令牌')
    } finally {
      globalThis.fetch = originalFetch
      await client.close()
    }
  })
})

test('zhice_push_gitee 的缺陷预览同样不发请求', async () => {
  await withStateDir(async () => {
    await seedProject()
    const client = await connectInMemory()
    const originalFetch = globalThis.fetch
    let called = 0
    globalThis.fetch = async () => {
      called += 1
      throw new Error('预览阶段不允许发起网络请求')
    }
    try {
      const { data } = payloadOf(await client.callTool({
        name: 'zhice_push_gitee',
        arguments: { projectId: PROJECT_ID, kind: 'defect', confirm: false },
      }))
      assert.equal(data.ok, true)
      assert.equal(data.confirmed, false)
      assert.equal(data.runId, RUN_ID)
      assert.equal(data.caseId, 'C-0001')
      assert.ok(data.title.length > 0)
      assert.equal(called, 0)
    } finally {
      globalThis.fetch = originalFetch
      await client.close()
    }
  })
})

test('工具异常与非法参数都转成 isError，不让进程报错退出', async () => {
  await withStateDir(async () => {
    await seedProject()
    const client = await connectInMemory()
    try {
      const missing = await client.callTool({
        name: 'zhice_get_project_summary',
        arguments: { projectId: 'p_zzzzzzzzzz' },
      })
      assert.equal(missing.isError, true)
      const missingBody = JSON.parse(missing.content[0].text)
      assert.equal(missingBody.ok, false)
      assert.equal(missingBody.error.code, 'NOT_FOUND')
      assert.match(missingBody.error.message, /项目不存在/)

      const unknownTool = await client.callTool({ name: 'zhice_not_exists', arguments: {} })
      assert.equal(unknownTool.isError, true)

      const badField = await client.callTool({
        name: 'zhice_list_cases',
        arguments: { projectId: PROJECT_ID, pageName: '订单' },
      })
      assert.equal(badField.isError, true)
      assert.match(JSON.parse(badField.content[0].text).error.message, /pageName/)

      const badPriority = await client.callTool({
        name: 'zhice_list_cases',
        arguments: { projectId: PROJECT_ID, priority: 1 },
      })
      assert.equal(badPriority.isError, true)
    } finally {
      await client.close()
    }
  })
})

function rpcLine(id, method, params) {
  return JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'
}

function createStdioClient(child) {
  const pending = new Map()
  const rawLines = []
  let buffer = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    buffer += chunk
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      index = buffer.indexOf('\n')
      if (!line) continue
      rawLines.push(line)
      let message = null
      try {
        message = JSON.parse(line)
      } catch (error) {
        message = null
      }
      if (!message) continue
      const waiter = pending.get(message.id)
      if (waiter) {
        pending.delete(message.id)
        waiter(message)
      }
    }
  })
  const stderr = []
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', chunk => stderr.push(chunk))

  return {
    rawLines,
    stderr,
    waitFor(id, timeoutMs = 20000) {
      return new Promise((resolvePromise, rejectPromise) => {
        const timer = setTimeout(() => rejectPromise(new Error('等待 JSON-RPC 响应超时：' + id)), timeoutMs)
        pending.set(id, message => {
          clearTimeout(timer)
          resolvePromise(message)
        })
      })
    },
    ready: new Promise(resolvePromise => child.once('spawn', resolvePromise)),
  }
}

test('stdio 子进程：stdout 只有 JSON-RPC 消息，诊断信息走 stderr', async () => {
  await withStateDir(async stateDir => {
    await seedProject()
    const child = spawn(process.execPath, [join(ROOT, 'mcp', 'server.mjs')], {
      cwd: ROOT,
      env: { ...process.env, DUMATE_STATE_DIR: stateDir },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const io = createStdioClient(child)
    try {
      await io.ready
      child.stdin.write(rpcLine(1, 'initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'zhice-stdio-test', version: '0.0.0' },
      }))
      const init = await io.waitFor(1)
      assert.equal(init.result.serverInfo.name, 'zhice-workbench')
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n')

      child.stdin.write(rpcLine(2, 'tools/list', {}))
      const listed = await io.waitFor(2)
      assert.equal(listed.result.tools.length, 9)

      child.stdin.write(rpcLine(3, 'tools/call', {
        name: 'zhice_list_projects',
        arguments: {},
      }))
      const called = await io.waitFor(3)
      const body = JSON.parse(called.result.content[0].text)
      assert.equal(body.ok, true)
      assert.equal(body.projects[0].id, PROJECT_ID)

      for (const line of io.rawLines) {
        const message = JSON.parse(line)
        assert.equal(message.jsonrpc, '2.0')
        assert.ok('result' in message || 'error' in message || 'method' in message)
      }
      const stderrText = io.stderr.join('')
      assert.match(stderrText, /智测工坊 MCP Server/, 'stderr 需要包含启动诊断信息')
      assert.ok(!io.rawLines.some(line => line.includes('[zhice-mcp]')), 'stdout 不允许出现诊断日志')
    } finally {
      child.kill()
      await new Promise(resolvePromise => child.once('exit', resolvePromise))
    }
  })
})


test('zhice_scan_pages 在 code 模式下扫描源码并写入页面清单', async () => {
  await withStateDir(async () => {
    await seedProject({ sourcePath: join(ROOT, 'test', 'fixtures', 'demo-shop') })
    const client = await connectInMemory()
    try {
      const { data } = payloadOf(await client.callTool({
        name: 'zhice_scan_pages',
        arguments: { projectId: PROJECT_ID },
      }))
      assert.equal(data.ok, true)
      assert.equal(data.mode, 'code')
      assert.ok(data.total >= 1, '演示工程应能扫出至少一个页面')
      const page = data.pages[0]
      assert.match(page.id, /^pg_\d+$/)
      assert.ok(page.route.startsWith('/'))
      assert.equal(typeof page.name, 'string')
      assert.ok(Array.isArray(page.controls.buttons))
      assert.ok(Array.isArray(page.controls.inputs))
      assert.ok(data.pagesPath.endsWith(join('design', 'pages.json')))
      assert.ok(Array.isArray(data.warnings))
    } finally {
      await client.close()
    }
  })
})

test('zhice_scan_and_run_apis 只扫描接口，不发出任何请求', async () => {
  await withStateDir(async () => {
    await seedProject({ sourcePath: join(ROOT, 'test', 'fixtures', 'apitest', 'express') })
    const client = await connectInMemory()
    const originalFetch = globalThis.fetch
    let requests = 0
    globalThis.fetch = async () => {
      requests += 1
      throw new Error('只扫描模式不允许发出请求')
    }
    try {
      const { data } = payloadOf(await client.callTool({
        name: 'zhice_scan_and_run_apis',
        arguments: { projectId: PROJECT_ID, runReadonly: false },
      }))
      assert.equal(data.ok, true)
      assert.ok(data.scan.total >= 1, '应该扫描到 Express 接口')
      assert.ok(data.scan.frameworks.includes('express'))
      const detail = data.endpoints.find(item => item.method === 'GET' && item.path === '/api/orders/:id')
      assert.ok(detail, '应识别到 GET /api/orders/:id')
      assert.equal(detail.kind, 'query')
      assert.ok(data.endpoints.every(item => item.kind === 'query' || item.kind === 'mutation'))
      assert.equal(data.run, null)
      assert.match(data.note, /只扫描/)
      assert.ok(data.catalogPath.endsWith(join('apitest', 'catalog.json')))
      assert.equal(requests, 0, 'runReadonly=false 时不能发出任何请求')
    } finally {
      globalThis.fetch = originalFetch
      await client.close()
    }
  })
})

test('zhice_build_report 生成单文件 HTML 报告并返回绝对路径', async () => {
  await withStateDir(async () => {
    await seedProject()
    const client = await connectInMemory()
    try {
      const { data } = payloadOf(await client.callTool({
        name: 'zhice_build_report',
        arguments: { projectId: PROJECT_ID },
      }))
      assert.equal(data.ok, true)
      assert.match(data.reportId, /^rp_/)
      assert.equal(data.runId, RUN_ID)
      assert.equal(data.summary.failed, 1)
      assert.ok(data.paths.html.endsWith('report.html'))
      const info = await stat(data.paths.html)
      assert.ok(info.size > 0, '报告文件不能为空')
      assert.ok(data.paths.html.includes(process.env.DUMATE_STATE_DIR), '报告应写在状态目录下')
    } finally {
      await client.close()
    }
  })
})

test('重工具在前置条件不满足时返回中文 isError，不中断服务', async () => {
  await withStateDir(async () => {
    await seedProject()
    const client = await connectInMemory()
    try {
      const review = await client.callTool({ name: 'zhice_run_review', arguments: { projectId: PROJECT_ID } })
      assert.equal(review.isError, true)
      const reviewBody = JSON.parse(review.content[0].text)
      assert.equal(reviewBody.ok, false)
      assert.ok(reviewBody.error.message.length > 0)
      assert.ok(['RUNTIME_MISSING', 'BAD_INPUT', 'TARGET_UNREACHABLE'].includes(reviewBody.error.code))

      const probe = await client.callTool({ name: 'zhice_probe_dom', arguments: { projectId: PROJECT_ID, routes: [] } })
      assert.equal(probe.isError, true)
      assert.match(JSON.parse(probe.content[0].text).error.message, /routes/)

      const after = payloadOf(await client.callTool({ name: 'zhice_list_projects', arguments: {} })).data
      assert.equal(after.total, 1, '错误之后服务仍然可用')
    } finally {
      await client.close()
    }
  })
})
