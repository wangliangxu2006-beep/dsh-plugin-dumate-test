// T33 端到端流程：启动演示商城，用真实后台任务跑通建项目、扫页面、生成用例、扫接口、
// 只读执行、生成步骤、真实评审、生成报告与下载 HTML。
// 需要 Python + Playwright + Chromium 的步骤在缺少运行环境时跳过，并打印跳过原因。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createConfirmStore } from '../../server/confirm.mjs'
import { projectFile } from '../../server/paths.mjs'
import { pythonPath } from '../../server/python/runtime.mjs'
import { run } from '../../server/process.mjs'
import { createRouter } from '../../server/router.mjs'
import { readJson } from '../../server/store/json-file.mjs'
import { createTaskQueue } from '../../server/tasks/queue.mjs'
import { startDemoShop } from '../fixtures/demo-shop/server.mjs'
import { withStateDir } from '../helpers/env.mjs'
import { createFakeCtx } from '../helpers/fake-ctx.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'
const SOURCE_DIR = fileURLToPath(new URL('../fixtures/demo-shop/src', import.meta.url))
const TERMINAL = new Set(['succeeded', 'partial', 'failed', 'cancelled', 'interrupted'])
const FAILED_TERMINAL = new Set(['failed', 'cancelled', 'interrupted'])

function makeLogger() {
  const lines = []
  const record = (scope, message) => {
    lines.push(`${scope}：${message}`)
  }
  return { lines, debug: record, info: record, warn: record, err: record }
}

async function call(router, action, params = {}) {
  const response = await router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...params }),
  }))
  return { status: response.status, body: await response.json() }
}

async function callOk(router, action, params = {}) {
  const result = await call(router, action, params)
  assert.equal(result.body.ok, true, `${action} 失败：${JSON.stringify(result.body.error || result.body)}`)
  return result.body.data
}

async function submitTask(router, action, params = {}) {
  const result = await call(router, action, params)
  assert.equal(result.status, 202, `${action} 应返回 202，实际 ${result.status}：${JSON.stringify(result.body)}`)
  assert.equal(result.body.ok, true, `${action} 失败：${JSON.stringify(result.body.error || result.body)}`)
  const taskId = result.body.data?.taskId
  assert.ok(taskId, `${action} 没有返回 taskId`)
  return taskId
}

async function waitTask(router, taskId, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const task = await callOk(router, 'task.get', { taskId })
    if (TERMINAL.has(task.status)) {
      if (FAILED_TERMINAL.has(task.status)) {
        const detail = task.error ? `${task.error.code} ${task.error.message}` : ''
        const tail = Array.isArray(task.logTail) ? task.logTail.join('\n') : ''
        throw new Error(`任务 ${task.kind}（${task.id}）进入 ${task.status}：${detail}\n${tail}`)
      }
      return task
    }
    if (Date.now() >= deadline) {
      throw new Error(`等待任务 ${taskId} 超时（${timeoutMs} 毫秒），最后状态：${task.status}`)
    }
    await sleep(50)
  }
}

function parseWhitelist(prompt) {
  const marker = '只能从中选择）：'
  const at = prompt.indexOf(marker)
  if (at < 0) return []
  const block = prompt.slice(at + marker.length).split('\n测试账号')[0]
  return block
    .split(/\r?\n/)
    .map(line => line.split('|')[0].trim())
    .filter(Boolean)
}

function caseIdsOf(prompt) {
  const block = prompt.match(/用例：\n([\s\S]*?)\n\n规则：/)
  const text = block ? block[1] : prompt
  return [...new Set([...text.matchAll(/"id":\s*"(C-\d{4})"/g)].map(match => match[1]))]
}

function buildStepsReply(prompt) {
  const whitelist = parseWhitelist(prompt)
  const ids = caseIdsOf(prompt)
  const pick = (exact, fallback) => whitelist.find(item => item === exact)
    || whitelist.find(fallback)
  const input = pick('#orderNo', item => item.startsWith('input') || item.startsWith('[placeholder') || item.startsWith('[name='))
  const button = pick('#search', item => item.startsWith('button') || item.includes(':has-text('))
  const table = pick('.order-table', item => /table|tbody|(^|[.\-])tr|row|list/i.test(item))
  if (ids.length === 0) {
    return JSON.stringify({ cases: [{ id: 'C-0001', unsupported: '提示词里没有解析到用例编号' }] })
  }
  if (!input || !button || !table) {
    return JSON.stringify({
      cases: ids.map(id => ({ id, unsupported: '选择器白名单里缺少查询所需的元素' })),
    })
  }
  return JSON.stringify({
    cases: ids.map(id => {
      const empty = id === 'C-0002'
      return {
        id,
        steps: [
          { op: 'goto', path: '/orders', label: '打开订单列表' },
          { op: 'fill', selector: input, value: empty ? 'NOEXIST' : 'SO001', label: '输入订单号' },
          { op: 'click', selector: button, label: '点击查询' },
          { op: 'expect_visible', selector: table, label: empty ? '列表容器仍然可见' : '列表出现结果' },
          { op: 'expect_text', selector: table, text: empty ? '暂无数据' : 'SO001', label: empty ? '显示暂无数据' : '出现目标订单' },
        ],
      }
    }),
  })
}

function fakeCallModel(task, prompt) {
  if (task === 'case_fast') {
    return JSON.stringify({
      cases: [
        {
          title: '按订单号查询能筛出对应订单',
          priority: 'P1',
          category: '功能',
          precondition: '已打开订单列表',
          steps: ['打开订单列表', '输入订单号 SO001', '点击查询'],
          expected: ['列表只显示订单号 SO001 的记录'],
          negative: false,
        },
        {
          title: '输入不存在的订单号时显示暂无数据',
          priority: 'P1',
          category: '异常',
          precondition: '已打开订单列表',
          steps: ['打开订单列表', '输入不存在的订单号 NOEXIST', '点击查询'],
          expected: ['表格为空并显示暂无数据'],
          negative: false,
        },
      ],
    })
  }
  if (task === 'review_steps') return buildStepsReply(prompt)
  return JSON.stringify({ riskLevel: '中', summary: '演示分析', rootCauses: [], suggestions: [] })
}

/** 检查 Python、Playwright 与 Chromium 是否都能真实使用。 */
async function detectRuntime() {
  const python = pythonPath()
  if (!python) return { ok: false, reason: '没有找到 Python 解释器' }
  const script = [
    'from playwright.sync_api import sync_playwright',
    'with sync_playwright() as p:',
    '    browser = p.chromium.launch(headless=True)',
    '    browser.close()',
    "print('runtime-ok')",
  ].join('\n')
  try {
    const result = await run(python, ['-I', '-X', 'utf8', '-c', script], { timeoutMs: 60000 })
    if (result.code === 0 && result.stdout.includes('runtime-ok')) return { ok: true, detail: python }
    const detail = (result.stderr || result.stdout || '').trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' / ')
    return { ok: false, reason: detail || `退出码 ${result.code}` }
  } catch (error) {
    return { ok: false, reason: error?.message || String(error) }
  }
}

test('端到端流程闭环：从建项目到下载 HTML 报告', { timeout: 180000 }, async t => {
  const demo = await startDemoShop()
  try {
    await withStateDir(async stateDir => {
      const logger = makeLogger()
      const queue = createTaskQueue({ stateDir, logger })
      await queue.ready()
      const fakeCtx = createFakeCtx()
      const runtime = {
        status: async () => ({
          ready: true,
          python: { path: 'test-python', version: '3.12', source: 'PATH' },
          playwright: { version: '1.49.1' },
          chromium: { installed: true },
          problems: [],
        }),
      }
      const router = createRouter({
        queue,
        confirm: createConfirmStore(),
        log: logger,
        ctx: fakeCtx,
        stateDir,
        now: () => Date.now(),
        fetchImpl: fetch,
        runtime,
        callModel: fakeCallModel,
      })

      let projectId = ''
      let orderPage = null
      let casesData = []
      let reviewRun = null
      let runId = ''
      let reportId = ''

      await t.test('创建项目并测试连接', async () => {
        const project = await callOk(router, 'project.create', {
          name: '演示商城',
          source: { kind: 'dir', path: SOURCE_DIR },
          frontendUrl: demo.url,
          backendUrl: demo.url,
          username: 'tester01',
          password: 'pass123',
        })
        projectId = project.id
        assert.match(projectId, /^p_[a-z0-9]{10}$/)
        assert.equal(JSON.stringify(project).includes('pass123'), false, '项目响应不应出现明文密码')
        assert.equal(project.target.login.username, 'tester01')
        assert.equal(project.target.login.hasPassword, true)

        const connection = await callOk(router, 'project.testConnection', { projectId })
        assert.equal(connection.frontend.ok, true, `前端连接失败：${connection.frontend.detail || ''}`)
        assert.equal(connection.backend.ok, true)
        assert.equal(connection.login?.ok, true, `登录失败：${connection.login?.detail || ''}`)
        assert.equal(connection.login.path, '/api/auth/login')
        assert.equal(connection.login.mode, 'json')
        assert.ok(connection.login.attempts >= 1)
      })

      await t.test('扫描页面、生成用例并定稿', async () => {
        const scanTask = await waitTask(router, await submitTask(router, 'design.scanPages', { projectId }))
        assert.equal(scanTask.status, 'succeeded')

        const pagesFile = await readJson(projectFile(projectId, 'design', 'pages.json'), null, { log: logger })
        const pages = Array.isArray(pagesFile?.pages) ? pagesFile.pages : []
        const routes = pages.map(page => page.route)
        assert.equal(pages.length, 3, `页面扫描结果应为 3 个，实际：${routes.join('、')}`)
        for (const route of ['/login', '/orders', '/orders/:id']) {
          assert.ok(routes.includes(route), `页面扫描缺少路由 ${route}，实际：${routes.join('、')}`)
        }
        orderPage = pages.find(page => page.route === '/orders')
        assert.ok(orderPage, '没有识别到订单列表页面')

        const generateTask = await waitTask(router, await submitTask(router, 'design.generate', {
          projectId,
          pageIds: [orderPage.id],
          mode: 'fast',
          countPerPage: 3,
        }))
        assert.equal(generateTask.status, 'succeeded')

        const casesView = await callOk(router, 'design.updateCases', { projectId, ops: [] })
        casesData = casesView.cases
        assert.equal(casesData.length, 2, '演示模型固定返回 2 条用例')
        for (const item of casesData) {
          assert.equal(item.pageId, orderPage.id)
          assert.equal(item.included, true)
        }
        assert.deepEqual(casesData.map(item => item.id), ['C-0001', 'C-0002'])

        const confirmed = await callOk(router, 'design.confirm', { projectId })
        assert.ok(confirmed.confirmedVersion >= 1)
      })

      await t.test('扫描接口并只读执行，删除接口从不调用', async () => {
        const scanTask = await waitTask(router, await submitTask(router, 'apitest.scan', { projectId }))
        assert.equal(scanTask.status, 'succeeded')

        const catalog = await readJson(projectFile(projectId, 'apitest', 'catalog.json'), null, { log: logger })
        const endpoints = Array.isArray(catalog?.endpoints) ? catalog.endpoints : []
        assert.equal(endpoints.length, 5, `接口扫描结果应为 5 个，实际：${endpoints.length}`)
        const keys = endpoints.map(endpoint => `${endpoint.method} ${endpoint.path}`)
        for (const key of [
          'POST /api/auth/login',
          'GET /api/orders',
          'GET /api/orders/:id',
          'POST /api/orders/:id/cancel',
          'DELETE /api/orders/:id',
        ]) {
          assert.ok(keys.includes(key), `接口扫描缺少 ${key}，实际：${keys.join('、')}`)
        }

        const preview = await callOk(router, 'apitest.runPreview', { projectId })
        const blocked = preview.blocked.find(item => item.method === 'DELETE' && item.path === '/api/orders/:id')
        assert.ok(blocked, '删除接口应出现在 blocked 清单里')
        assert.match(blocked.reason, /删除请求不会执行/)

        const runTask = await waitTask(router, await submitTask(router, 'apitest.run', {
          projectId,
          includeWrite: false,
        }))
        assert.equal(runTask.status, 'succeeded')

        const runsDir = projectFile(projectId, 'apitest', 'runs')
        const files = (await readdir(runsDir)).filter(name => name.endsWith('.json')).sort()
        assert.ok(files.length > 0, '没有写出接口运行记录')
        const apitestRun = await readJson(join(runsDir, files[files.length - 1]), null, { log: logger })
        assert.equal(apitestRun.results.length, 5)
        const deleteResult = apitestRun.results.find(item => item.method === 'DELETE')
        assert.equal(deleteResult.status, 'skipped')
        assert.ok(apitestRun.summary.passed >= 1, `只读接口通过数应大于 0，实际：${apitestRun.summary.passed}`)
        assert.equal(apitestRun.login.ok, true)
        assert.equal(demo.stats.deleteCalls, 0, '只读执行期间不应调用删除接口')
      })

      const runtimeState = await detectRuntime()
      if (runtimeState.ok) {
        console.log(`[e2e] 运行环境可用：${runtimeState.detail}`)
      } else {
        console.log(`[e2e] 跳过：未安装运行环境（${runtimeState.reason}）`)
      }

      await t.test('生成步骤、真实评审、生成报告并下载', {
        skip: runtimeState.ok ? false : '跳过：未安装运行环境',
      }, async () => {
        const stepsTask = await waitTask(router, await submitTask(router, 'review.generateSteps', { projectId }), 150000)
        assert.ok(['succeeded', 'partial'].includes(stepsTask.status), `步骤生成任务状态：${stepsTask.status}`)

        const stepsFile = await readJson(projectFile(projectId, 'review', 'steps.json'), null, { log: logger })
        for (const item of casesData) {
          const entry = stepsFile?.items?.[item.id]
          assert.ok(entry, `用例 ${item.id} 没有执行步骤`)
          assert.equal(entry.validation.ok, true, `用例 ${item.id} 步骤校验未通过：${(entry.validation.issues || []).join('；')}`)
        }

        const reviewTask = await waitTask(router, await submitTask(router, 'review.run', { projectId }), 150000)
        assert.ok(['succeeded', 'partial'].includes(reviewTask.status), `评审任务状态：${reviewTask.status}`)
        assert.ok(reviewTask.resultRef.startsWith('review/runs/'), `评审结果引用：${reviewTask.resultRef}`)
        runId = reviewTask.resultRef.split('/').pop()

        const runDir = projectFile(projectId, 'review', 'runs', runId)
        reviewRun = await readJson(join(runDir, 'run.json'), null, { log: logger })
        const results = Object.values(reviewRun.results)
        assert.equal(results.length, 2)
        for (const result of results) {
          assert.ok(['passed', 'conditional', 'failed'].includes(result.status), `结果状态：${result.status}`)
        }
        assert.ok(reviewRun.summary.executed >= 1)
        const evidenceCaseId = casesData[0].id
        const shotFiles = await readdir(join(runDir, 'evidence', evidenceCaseId))
        assert.ok(shotFiles.some(name => name.endsWith('.png')), `证据目录没有截图：${shotFiles.join('、')}`)

        const reportTask = await waitTask(router, await submitTask(router, 'report.generate', {
          projectId,
          runId,
          withAi: false,
        }))
        assert.equal(reportTask.status, 'succeeded')
        assert.ok(reportTask.resultRef.startsWith('reports/'), `报告结果引用：${reportTask.resultRef}`)
        reportId = reportTask.resultRef.split('/').pop()

        const report = await readJson(projectFile(projectId, 'reports', reportId, 'report.json'), null, { log: logger })
        assert.equal(report.run.id, runId)
        for (const key of ['passed', 'conditional', 'failed', 'not_run', 'skipped', 'blocked', 'executed', 'passRate']) {
          assert.equal(report.summary.raw[key], reviewRun.summary[key], `报告字段 ${key} 与运行记录不一致`)
        }

        const html = await readFile(projectFile(projectId, 'reports', reportId, 'report.html'), 'utf8')
        assert.ok(!html.includes('可发布'), '报告里不应出现放行结论')

        const query = new URLSearchParams({ download: 'report', projectId, reportId, format: 'html' })
        const response = await router.handle(new Request(`${WORKBENCH}?${query}`))
        assert.equal(response.status, 200)
        assert.match(String(response.headers.get('content-disposition') || ''), /attachment/)
        const downloaded = await response.text()
        assert.ok(downloaded.length > 1000, `下载的报告内容过短：${downloaded.length}`)
        assert.ok(!downloaded.includes('可发布'))
        assert.ok(!downloaded.includes('pass123'), '下载的报告不应出现明文密码')
      })

      assert.equal(demo.stats.deleteCalls, 0, '整条流程从未调用删除接口')
    })
  } finally {
    await demo.close()
  }
})
