// T24 代码平台与缺陷推送测试：配置落盘、平台请求形态、脱敏、确认令牌与路由端到端。
// 全部使用注入的 fetch 桩，不访问真实代码平台（R2：不伪造真实执行结果）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createConfirmStore } from '../server/confirm.mjs'
import { AppError } from '../server/errors.mjs'
import {
  buildDefectIssueBody,
  createStandardRepoIssue,
  getRepoToken,
  loadStandardRepoOverview,
  parseRepoUrl,
  previewDefect,
  publicRepoConfig,
  pushDefect,
  saveRepoConfig,
  testRepoConnection,
} from '../server/integrations/repo.mjs'
import { projectFile } from '../server/paths.mjs'
import { getRun } from '../server/review/run.mjs'
import { createRouter } from '../server/router.mjs'
import { readJson, writeJson } from '../server/store/json-file.mjs'
import { readHistory } from '../server/store/projects.mjs'
import { secretsFilePath, setSecret } from '../server/store/secrets.mjs'
import { settingsFile } from '../server/store/settings.mjs'
import { withStateDir } from './helpers/env.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PROJECT_ID = 'p_repo000001'
const RUN_ID = 'r_20261207T101010_abcd'
const PASSWORD = 'P@ss-测试-123'
const TOKEN = 'ghp_testtoken1234567890abcdef'
const FAILED_CASE = 'C-0001'
const PASSED_CASE = 'C-0002'
const ISSUE_URL = 'https://github.com/acme/demo/issues/1'
const WORKBENCH = 'http://localhost/api/dumate-workbench'

const SKIP_DIRS = new Set(['.git', 'node_modules', '.cache', 'dist'])
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.zip', '.gz',
  '.webm', '.mp4', '.woff', '.woff2', '.ttf', '.pdf',
])

function createLogger() {
  const record = () => undefined
  return { debug: record, info: record, warn: record, err: record }
}

const log = createLogger()

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function createFetchStub(handler) {
  const calls = []
  async function fetchImpl(url, init = {}) {
    calls.push({
      url: String(url),
      method: init.method || 'GET',
      headers: { ...(init.headers || {}) },
      body: init.body,
    })
    return await handler(calls.length, String(url), init)
  }
  return { calls, fetchImpl }
}

function isCode(error, code) {
  return error instanceof AppError && error.code === code
}

function makeCase(id, overrides = {}) {
  return {
    id,
    pageId: 'pg_01',
    title: '登录页输入正确账号密码后进入首页',
    priority: 'P1',
    category: '功能',
    precondition: '测试账号已启用',
    steps: ['打开登录页', '输入账号与密码 P@ss-测试-123，提交'],
    expected: ['页面进入首页并显示当前用户'],
    negative: false,
    origin: 'model',
    edited: false,
    included: true,
    ...overrides,
  }
}

async function writeProject() {
  const now = '2026-12-07T10:00:00.000Z'
  await writeJson(projectFile(PROJECT_ID, 'project.json'), {
    schemaVersion: 2,
    id: PROJECT_ID,
    name: '缺陷推送测试项目',
    createdAt: now,
    updatedAt: now,
    source: { kind: 'dir', path: process.cwd() },
    target: {
      frontendUrl: 'http://127.0.0.1:5173',
      backendUrl: '',
      login: {
        username: 'tester',
        hasPassword: true,
        path: '/login',
        mode: 'json',
        source: 'manual',
        lastCheck: null,
      },
    },
    policy: { gate: 'off', caseMode: 'fast', reviewTimeoutSec: 60, retries: 1, autoLogin: true },
    stages: {},
  })
}

async function writeCases() {
  await writeJson(projectFile(PROJECT_ID, 'design', 'cases.json'), {
    schemaVersion: 2,
    version: 3,
    confirmedVersion: 3,
    nextNumber: 3,
    cases: [
      makeCase(FAILED_CASE),
      makeCase(PASSED_CASE, {
        title: '登录页提示文案正确',
        steps: ['打开登录页', '输入正确的账号与密码'],
        expected: ['页面显示登录成功'],
      }),
    ],
  })
}

async function writePages() {
  await writeJson(projectFile(PROJECT_ID, 'design', 'pages.json'), {
    schemaVersion: 2,
    pages: [
      { id: 'pg_01', name: '登录页', route: '/login', kind: 'frontend', selected: true },
    ],
  })
}

async function writeRun() {
  const failedError = `提交后仍停留在登录页，密码 ${PASSWORD} 未被接受`
  await writeJson(projectFile(PROJECT_ID, 'review', 'runs', RUN_ID, 'run.json'), {
    schemaVersion: 2,
    id: RUN_ID,
    projectId: PROJECT_ID,
    startedAt: '2026-12-07T10:10:10.000Z',
    finishedAt: '2026-12-07T10:11:10.000Z',
    status: 'partial',
    target: { frontendUrl: 'http://127.0.0.1:5173', reachable: true },
    casesVersion: 3,
    summary: {
      passed: 1, conditional: 0, failed: 1, not_run: 0, skipped: 0, blocked: 0, executed: 2, passRate: 0.5,
    },
    results: {
      [FAILED_CASE]: {
        status: 'failed',
        durationMs: 1200,
        steps: [
          { index: 1, op: 'goto', label: '打开登录页', status: 'ok', error: '' },
          {
            index: 2,
            op: 'fill',
            label: '输入密码 P@ss-测试-123 并提交',
            status: 'failed',
            error: failedError,
          },
        ],
        error: failedError,
        video: '',
        log: '',
        manualVerdict: null,
        attempts: 1,
      },
      [PASSED_CASE]: {
        status: 'passed',
        durationMs: 800,
        steps: [
          { index: 1, op: 'goto', label: '打开登录页', status: 'ok', error: '' },
          { index: 2, op: 'fill', label: '输入正确的账号与密码', status: 'ok', error: '' },
        ],
        error: '',
        video: '',
        log: '',
        manualVerdict: null,
        attempts: 1,
      },
    },
  })
}

async function setupProject() {
  await writeProject()
  await writeCases()
  await writePages()
  await writeRun()
  await setSecret(`project:${PROJECT_ID}:password`, PASSWORD)
}

function call(router, body) {
  const request = new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return router.handle(request)
}

test('未带确认令牌推送缺陷返回 CONFIRM_REQUIRED，且不发起任何请求', async () => {
  await withStateDir(async () => {
    await setupProject()
    await saveRepoConfig({ platform: 'github', url: 'https://github.com/acme/demo', token: TOKEN })
    const stub = createFetchStub(() => jsonResponse(201, { html_url: ISSUE_URL }))
    const confirm = createConfirmStore()
    await assert.rejects(
      () => pushDefect({
        projectId: PROJECT_ID,
        runId: RUN_ID,
        caseId: FAILED_CASE,
        title: '[智测工坊] 登录失败',
        body: '正文',
        deps: { confirm, fetchImpl: stub.fetchImpl },
      }),
      error => isCode(error, 'CONFIRM_REQUIRED'),
      '没有确认令牌时应返回 CONFIRM_REQUIRED',
    )
    assert.equal(stub.calls.length, 0, '未确认前不得发起创建 Issue 的请求')
  })
})

test('带确认令牌推送只发出一次创建 Issue 请求，正文不含密码与令牌', async () => {
  await withStateDir(async () => {
    await setupProject()
    await saveRepoConfig({ platform: 'github', url: 'https://github.com/acme/demo', token: TOKEN })
    const stub = createFetchStub(() => jsonResponse(201, { number: 1, html_url: ISSUE_URL }))
    const confirm = createConfirmStore()

    const preview = await previewDefect({
      projectId: PROJECT_ID,
      runId: RUN_ID,
      caseId: FAILED_CASE,
      deps: { log },
    })
    assert.equal(preview.platform, 'github')
    assert.equal(preview.repo, 'acme/demo')
    assert.match(preview.title, /^\[智测工坊\] /)
    assert.ok(preview.body.includes('截图和录屏见智测工坊报告'))
    assert.ok(preview.body.includes('[REDACTED]'))
    assert.ok(!preview.body.includes(PASSWORD), '预览正文里不得出现项目密码')
    assert.ok(!preview.body.includes('{{password}}'), '预览正文里不得出现密码占位符')
    assert.ok(!preview.body.includes(TOKEN), '预览正文里不得出现访问令牌')
    assert.equal(Object.hasOwn(preview, 'confirmToken'), false, '预览函数本身不签发令牌')

    const payload = {
      projectId: PROJECT_ID,
      runId: RUN_ID,
      caseId: FAILED_CASE,
      title: preview.title,
      body: preview.body,
    }
    const confirmToken = confirm.issue({ action: 'defect.push', projectId: PROJECT_ID, payload })
    const result = await pushDefect({
      ...payload,
      confirmToken,
      deps: { confirm, fetchImpl: stub.fetchImpl, log },
    })

    assert.equal(result.url, ISSUE_URL)
    assert.equal(stub.calls.length, 1, '推送缺陷只应发出一个创建 Issue 的请求')
    const request = stub.calls[0]
    assert.equal(request.method, 'POST')
    assert.equal(request.url, 'https://api.github.com/repos/acme/demo/issues')
    assert.equal(request.headers.Authorization, `Bearer ${TOKEN}`)
    assert.match(request.headers.Accept, /github/)
    const sent = JSON.parse(request.body)
    assert.equal(sent.title, preview.title)
    assert.ok(!sent.body.includes(PASSWORD))
    assert.ok(!sent.body.includes('{{password}}'))
    assert.ok(sent.body.includes('[REDACTED]'))

    const history = await readHistory(PROJECT_ID, 20)
    assert.ok(history.some(item => item.type === 'defect.push' && item.summary.includes(preview.title)))
  })
})

test('只有 failed 的结果可以推送缺陷', async () => {
  await withStateDir(async () => {
    await setupProject()
    await saveRepoConfig({ platform: 'github', url: 'https://github.com/acme/demo', token: TOKEN })
    await assert.rejects(
      () => previewDefect({ projectId: PROJECT_ID, runId: RUN_ID, caseId: PASSED_CASE, deps: { log } }),
      error => isCode(error, 'BAD_INPUT'),
      'passed 结果不能生成缺陷预览',
    )
    await assert.rejects(
      () => pushDefect({
        projectId: PROJECT_ID,
        runId: RUN_ID,
        caseId: PASSED_CASE,
        title: '[智测工坊] 已通过用例',
        body: '正文',
        deps: { log },
      }),
      error => isCode(error, 'BAD_INPUT'),
      'passed 结果不能推送缺陷',
    )
  })
})

test('GitHub / GitLab / Gitee 的仓库信息与 Issue 请求形态正确', async () => {
  const platforms = [
    {
      platform: 'github',
      url: 'https://github.com/acme/demo',
      infoUrl: 'https://api.github.com/repos/acme/demo',
      issueUrl: 'https://api.github.com/repos/acme/demo/issues',
      authHeader: ['Authorization', `Bearer ${TOKEN}`],
      bodyKey: 'body',
    },
    {
      platform: 'gitee',
      url: 'https://gitee.com/acme/demo',
      infoUrl: `https://gitee.com/api/v5/repos/acme/demo?access_token=${encodeURIComponent(TOKEN)}`,
      issueUrl: `https://gitee.com/api/v5/repos/acme/demo/issues?access_token=${encodeURIComponent(TOKEN)}`,
      authHeader: null,
      bodyKey: 'body',
    },
    {
      platform: 'gitlab',
      url: 'https://gitlab.com/group/sub/demo',
      infoUrl: 'https://gitlab.com/api/v4/projects/group%2Fsub%2Fdemo',
      issueUrl: 'https://gitlab.com/api/v4/projects/group%2Fsub%2Fdemo/issues',
      authHeader: ['PRIVATE-TOKEN', TOKEN],
      bodyKey: 'description',
    },
  ]

  for (const item of platforms) {
    const repo = parseRepoUrl(item.url, item.platform)
    const infoStub = createFetchStub(() => jsonResponse(200, { full_name: 'acme/demo' }))
    const overview = await loadStandardRepoOverview({ repo, token: TOKEN, fetchImpl: infoStub.fetchImpl })
    assert.equal(overview.ok, true, `${item.platform} 仓库信息应解析成功`)
    assert.equal(infoStub.calls.length, 1)
    assert.equal(infoStub.calls[0].method, 'GET')
    assert.equal(infoStub.calls[0].url, item.infoUrl)
    if (item.authHeader) {
      assert.equal(infoStub.calls[0].headers[item.authHeader[0]], item.authHeader[1])
    } else {
      assert.ok(infoStub.calls[0].url.includes(`access_token=${encodeURIComponent(TOKEN)}`))
    }

    const issueStub = createFetchStub(() => jsonResponse(201, {
      number: 7,
      html_url: 'https://example.test/issues/7',
      web_url: 'https://example.test/-/issues/7',
    }))
    const created = await createStandardRepoIssue({
      repo,
      token: TOKEN,
      title: '[智测工坊] 示例缺陷',
      body: '步骤与预期见用例',
      fetchImpl: issueStub.fetchImpl,
    })
    assert.equal(created.ok, true, `${item.platform} 创建 Issue 应成功`)
    assert.equal(created.url, 'https://example.test/issues/7')
    assert.equal(issueStub.calls.length, 1)
    assert.equal(issueStub.calls[0].method, 'POST')
    assert.equal(issueStub.calls[0].url, item.issueUrl)
    if (item.authHeader) {
      assert.equal(issueStub.calls[0].headers[item.authHeader[0]], item.authHeader[1])
    }
    const payload = JSON.parse(issueStub.calls[0].body)
    assert.equal(payload.title, '[智测工坊] 示例缺陷')
    assert.equal(payload[item.bodyKey], '步骤与预期见用例')
  }
})

test('repo.test 在未配置、无令牌、成功、401 与企业版场景下返回中文结果', async () => {
  await withStateDir(async () => {
    await assert.rejects(
      () => testRepoConnection({ log }),
      error => isCode(error, 'BAD_INPUT'),
      '没有配置代码仓库时应返回 BAD_INPUT',
    )

    await saveRepoConfig({ platform: 'github', url: 'https://github.com/acme/demo' })
    const noToken = await testRepoConnection({ log })
    assert.deepEqual(noToken, { ok: false, detail: '没有保存访问令牌。' })

    await saveRepoConfig({ platform: 'github', url: 'https://github.com/acme/demo', token: TOKEN })
    const okStub = createFetchStub(() => jsonResponse(200, { full_name: 'acme/demo' }))
    const ok = await testRepoConnection({ fetchImpl: okStub.fetchImpl, log })
    assert.equal(ok.ok, true)
    assert.ok(ok.detail.includes('连接成功'))
    assert.ok(ok.detail.includes('acme/demo'))
    assert.ok(!ok.detail.includes(TOKEN), '连接成功提示里不得出现令牌')

    const unauthorizedStub = createFetchStub(() => jsonResponse(401, { message: 'Bad credentials' }))
    const unauthorized = await testRepoConnection({ fetchImpl: unauthorizedStub.fetchImpl, log })
    assert.equal(unauthorized.ok, false)
    assert.ok(unauthorized.detail.includes('401'), '失败提示必须包含 HTTP 状态')
    assert.ok(!unauthorized.detail.includes(TOKEN), '失败提示里不得出现令牌')

    await saveRepoConfig({
      platform: 'gitee-enterprise',
      url: 'https://edu.gitee.com/acme/projects/906742/tests/test_cases',
      token: TOKEN,
    })
    const enterpriseStub = createFetchStub(() => jsonResponse(200, {
      data: [{ id: 7, name: '示例企业', path: 'acme' }],
    }))
    const enterprise = await testRepoConnection({ fetchImpl: enterpriseStub.fetchImpl, log })
    assert.equal(enterprise.ok, true)
    assert.ok(enterprise.detail.includes('连接成功'))
    assert.ok(!enterprise.detail.includes(TOKEN))
    assert.ok(enterpriseStub.calls[0].url.startsWith('https://api.gitee.com/enterprises/list'))
  })
})

test('仓库配置写入状态目录，令牌加密保存并只有打码值', async () => {
  await withStateDir(async () => {
    const config = await saveRepoConfig({
      platform: 'gitee',
      url: 'https://gitee.com/acme/demo.git',
      defaultBranch: 'develop',
      token: TOKEN,
    })
    assert.equal(config.platform, 'gitee')
    assert.equal(config.url, 'https://gitee.com/acme/demo')
    assert.equal(config.defaultBranch, 'develop')
    assert.equal(config.hasToken, true)
    assert.ok(config.tokenMasked.includes('****'))
    assert.ok(!JSON.stringify(config).includes(TOKEN))

    const settings = await readJson(settingsFile(), null)
    assert.equal(settings.repo.platform, 'gitee')
    assert.equal(settings.repo.hasToken, true)
    assert.equal(settings.repo.url, 'https://gitee.com/acme/demo')

    const secretsText = await readFile(secretsFilePath(), 'utf8')
    assert.ok(!secretsText.includes(TOKEN), 'secrets.enc.json 里不得出现明文令牌')

    const masked = await publicRepoConfig()
    assert.equal(masked.hasToken, true)
    assert.ok(!masked.tokenMasked.includes(TOKEN))
    assert.ok(masked.tokenMasked.includes('****'))

    const cleared = await saveRepoConfig({
      platform: 'gitee',
      url: 'https://gitee.com/acme/demo',
      defaultBranch: 'main',
      token: '',
    })
    assert.equal(cleared.hasToken, false)
    assert.equal(cleared.tokenMasked, '')
  })
})

test('切换平台或仓库时保留令牌，只有传空字符串才清除', async () => {
  await withStateDir(async () => {
    await saveRepoConfig({ platform: 'github', url: 'https://github.com/acme/demo', token: TOKEN })
    const switched = await saveRepoConfig({ platform: 'gitee', url: 'https://gitee.com/acme/demo' })
    assert.equal(switched.hasToken, true, '切换平台不应清空令牌')
    assert.equal(await getRepoToken(), TOKEN)

    const switchedAgain = await saveRepoConfig({ platform: 'gitlab', url: 'https://gitlab.com/acme/demo' })
    assert.equal(switchedAgain.hasToken, true, '切换仓库不应清空令牌')
    assert.equal(await getRepoToken(), TOKEN)

    const cleared = await saveRepoConfig({
      platform: 'gitlab',
      url: 'https://gitlab.com/acme/demo',
      token: '',
    })
    assert.equal(cleared.hasToken, false)
    assert.equal(await getRepoToken(), null)
  })
})

test('全仓库不再出现旧的工作区 Gitee 配置文件路径', async () => {
  // 用拼接构造被禁片段，避免测试文件自身命中扫描（与 T07 旧脚本名检查同一做法）。
  const oldFileName = ['gitee', 'config.json'].join('-')
  const oldPath = ['runs', 'workbench-jobs', oldFileName].join('/')
  const hits = []
  for (const file of await collectTextFiles(ROOT)) {
    const text = await readText(file)
    if (!text) continue
    if (text.includes(oldPath)) hits.push(`${relativePath(file)} 仍包含 ${oldPath}`)
  }
  assert.deepEqual(hits, [], `以下文件仍引用旧的工作区配置文件：\n${hits.join('\n')}`)
})

test('buildDefectIssueBody 输出失败步骤、运行信息与证据说明，并截断过长标题', async () => {
  await withStateDir(async () => {
    await setupProject()
    const project = await readJson(projectFile(PROJECT_ID, 'project.json'), null)
    const run = await getRun(PROJECT_ID, RUN_ID, { log })
    const cases = await readJson(projectFile(PROJECT_ID, 'design', 'cases.json'), null)
    const built = buildDefectIssueBody({
      project,
      caseDef: cases.cases[0],
      run,
      result: run.results[FAILED_CASE],
      page: { id: 'pg_01', name: '登录页', route: '/login' },
      sensitiveValues: [PASSWORD],
    })
    for (const section of ['## 项目', '## 用例', '## 操作步骤', '## 预期结果', '## 失败步骤', '## 运行信息', '## 证据']) {
      assert.ok(built.body.includes(section), `正文应包含 ${section}`)
    }
    assert.ok(built.body.includes('第 2 步 fill'))
    assert.ok(built.body.includes('截图和录屏见智测工坊报告'))
    assert.ok(built.body.includes('[REDACTED]'))
    assert.ok(!built.body.includes(PASSWORD))
    assert.ok(!built.body.includes('{{password}}'))
    assert.ok(built.body.includes(RUN_ID))
    assert.ok(built.body.includes('http://127.0.0.1:5173'))

    const longCase = { ...cases.cases[0], title: '很长的用例标题'.repeat(40) }
    const longBuilt = buildDefectIssueBody({
      project,
      caseDef: longCase,
      run,
      result: run.results[FAILED_CASE],
      sensitiveValues: [PASSWORD],
    })
    assert.ok([...longBuilt.title].length <= 120, '标题最多 120 字')
  })
})

test('路由端到端：repo.save → defect.preview → defect.push 返回链接并写历史', async () => {
  await withStateDir(async () => {
    await setupProject()
    const stub = createFetchStub(() => jsonResponse(201, { number: 1, html_url: ISSUE_URL }))
    const confirm = createConfirmStore()
    const router = createRouter({ confirm, fetchImpl: stub.fetchImpl, log })

    let response = await call(router, {
      action: 'repo.save',
      platform: 'github',
      url: 'https://github.com/acme/demo',
      token: TOKEN,
    })
    assert.equal(response.status, 200)
    let body = await response.json()
    assert.equal(body.ok, true)
    assert.equal(body.data.hasToken, true)
    assert.equal(body.data.platform, 'github')

    response = await call(router, {
      action: 'defect.preview',
      projectId: PROJECT_ID,
      runId: RUN_ID,
      caseId: FAILED_CASE,
    })
    assert.equal(response.status, 200)
    body = await response.json()
    assert.equal(body.ok, true)
    const preview = body.data
    assert.equal(typeof preview.confirmToken, 'string')
    assert.ok(preview.confirmToken.length > 0)
    assert.equal(preview.platform, 'github')
    assert.ok(!preview.body.includes(PASSWORD))

    response = await call(router, {
      action: 'defect.push',
      projectId: PROJECT_ID,
      runId: RUN_ID,
      caseId: FAILED_CASE,
      title: preview.title,
      body: preview.body,
      confirmToken: preview.confirmToken,
    })
    assert.equal(response.status, 200)
    body = await response.json()
    assert.equal(body.ok, true)
    assert.deepEqual(body.data, { url: ISSUE_URL })
    assert.equal(stub.calls.length, 1)

    const history = await readHistory(PROJECT_ID, 20)
    assert.ok(history.some(item => item.type === 'defect.push'))
  })
})

async function collectTextFiles(dir) {
  const found = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      found.push(...await collectTextFiles(full))
    } else if (entry.isFile() && !BINARY_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      found.push(full)
    }
  }
  return found
}

async function readText(file) {
  const buffer = await readFile(file)
  if (buffer.includes(0)) return null
  return buffer.toString('utf8')
}

function relativePath(file) {
  return relative(ROOT, file).split(sep).join('/')
}
