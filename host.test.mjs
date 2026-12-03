import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { createWorkbench } from './host.mjs'
import { listSource, readSource } from './source.mjs'
import { apply as registerReadOnlyTools, sourceTools } from './readonly-tools.mjs'

test('all workbench tools register against the installed Harness schema', () => {
  const names = []
  registerReadOnlyTools({
    effect: register => register(),
    tools: { register: tool => names.push(tool.name) },
  })
  assert.deepEqual(names, sourceTools)
})

test('case authoring validates inputs and has its own persisted task', async () => {
  const runtime = (() => { const r = resolve(dirname(fileURLToPath(import.meta.url)), '../../runtime'); return existsSync(r) ? r : tmpdir(); })()
  const project = await mkdtemp(join(runtime, 'workbench-cases-check-'))
  try {
    const source = join(project, 'source')
    const output = join(project, 'results')
    await mkdir(source)
    await mkdir(output)
    const registry = { list: () => [{ id: 'w1', title: 'Demo', path: source }] }
    const app = createWorkbench(project, registry)
    const url = 'http://127.0.0.1/api/dumate-workbench'
    const post = body => app(new Request(url, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }))
    const base = { action: 'startCaseAuthoring', workspaceId: 'w1', output, focus: '订单审核' }
    assert.equal((await post({ ...base, focus: 'x'.repeat(241) })).status, 400)
    assert.equal((await post({ ...base, output: source })).status, 400)
    assert.equal((await post({ ...base, authoringMode: 'unknown' })).status, 400)
    const response = await post(base)
    assert.equal(response.status, 202)
    const task = await response.json()
    assert.equal(task.focus, base.focus)
    assert.equal(task.authoringMode, 'automatic')
    assert.equal(task.mode, 'author-cases')
    assert.equal(task.caseTemplate, undefined)
    const template = { name: 'team.csv', headers: ['预期结果', '测试步骤', '用例编号'] }
    const scoped = await post({ ...base, authoringMode: 'review-scope', caseTemplate: template })
    assert.equal(scoped.status, 202)
    const scopedTask = await scoped.json()
    assert.equal(scopedTask.authoringMode, 'review-scope')
    assert.equal(scopedTask.mode, 'discover-for-cases')
    const recent = await (await app(new Request(url + '?caseAuthoring=1'))).json()
    assert.equal(recent.job.id, scopedTask.id)
    assert.equal(recent.job.authoringMode, 'review-scope')
    assert.deepEqual(recent.job.caseTemplate, template)
    const pageTask = await (await post({ ...base, testTarget: 'ui', authoringMode: 'automatic', caseTemplate: template })).json()
    assert.equal(pageTask.mode, 'index-pages')
    assert.equal(pageTask.pageSelection, true)
    assert.equal(pageTask.authoringMode, 'review-scope')
    assert.equal((await post({ action: 'analyzeProject', id: pageTask.id, application: '.', mode: 'auto', focus: '' })).status, 400)
    assert.equal((await post({ action: 'retryCaseBatches', id: pageTask.id })).status, 409)
    const caseLog = await app(new Request(url + '?job=' + pageTask.id + '&artifact=diagnostics'))
    assert.equal(caseLog.status, 200)
    assert.match(caseLog.headers.get('content-disposition'), /test-diagnostics\.json/)
    const report = await caseLog.json()
    assert.equal(report.jobId, pageTask.id)
    assert.ok(Array.isArray(report.events))
    assert.equal(await (await app(new Request(url + '?job=unavailable&artifact=diagnostics'))).status, 404)
    assert.deepEqual(await readdir(source), [])
  } finally {
    await rm(project, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 })
  }
})

test('streams ZIP project uploads and removes rejected upload files', async () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const runtime = (() => { const r = resolve(dirname(fileURLToPath(import.meta.url)), '../../runtime'); return existsSync(r) ? r : tmpdir(); })()
  const project = await mkdtemp(join(runtime, 'workbench-zip-check-'))
  try {
    const output = join(project, 'results')
    const scripts = join(project, 'test-agent', 'workbench')
    await mkdir(output)
    await mkdir(scripts, { recursive: true })
    await copyFile(join(here, 'unpack-project.py'), join(scripts, 'unpack-project.py'))
    const app = createWorkbench(project, { list: () => [] })
    const url = 'http://127.0.0.1/api/dumate-case-upload'
    const headers = { 'Content-Type': 'application/zip',
      'X-Dumate-Case-Options': encodeURIComponent(JSON.stringify({
        name: 'demo.zip', focus: '', output, authoringMode: 'review-scope',
        caseTemplate: { name: '团队模板.xlsx', headers: ['用例编号', '预期结果'] },
      })) }
    const upload = (body, extra = {}) => app(new Request(url, {
      method: 'POST', headers: { ...headers, ...extra }, body,
    }))
    assert.equal((await upload('archive', { 'Content-Length': String(1024 ** 3 + 1) })).status, 400)
    assert.equal((await upload('invalid archive')).status, 400)
    const uploads = join(project, 'runtime', 'harness-home', 'tmp', 'case-projects')
    assert.deepEqual(await readdir(uploads), [])
    const archive = join(project, 'fixture.zip')
    execFileSync(process.env.DUMATE_PYTHON || 'python', ['-c',
      'import sys, zipfile\nwith zipfile.ZipFile(sys.argv[1], "w") as archive: archive.writestr("src/order.py", "status = 200")',
      archive], { windowsHide: true })
    const started = await upload(await readFile(archive))
    assert.equal(started.status, 202)
    const job = await started.json()
    assert.equal(job.sourceTitle, 'demo.zip')
    assert.equal(job.authoringMode, 'review-scope')
    assert.equal(job.mode, 'discover-for-cases')
    assert.equal(job.caseTemplate.name, '团队模板.xlsx')
    assert.equal(await readFile(join(uploads, job.workspaceId, 'source', 'src', 'order.py'), 'utf8'), 'status = 200')
    assert.deepEqual(await readdir(join(uploads, job.workspaceId)), ['source'])
  } finally {
    await rm(project, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 })
  }
})

test('persists defaults, isolates writes, and records an explicit one-run override', async () => {
  const runtime = (() => { const r = resolve(dirname(fileURLToPath(import.meta.url)), '../../runtime'); return existsSync(r) ? r : tmpdir(); })()
  const project = await mkdtemp(join(runtime, 'workbench-check-'))
  try {
    const source = join(project, 'source')
    const results = join(project, 'results')
    const override = join(project, 'override')
    for (const folder of [source, results, override]) await mkdir(folder)
    const workspaceRegistry = { list: () => [{ id: 'w1', title: 'DUMate', path: source }] }
    const open = () => createWorkbench(project, workspaceRegistry)
    const post = (app, data) => app(new Request('http://127.0.0.1/api/dumate-workbench', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    }))
    let response = await post(open(), { action: 'saveDefaults', workspaceId: 'w1', output: results })
    assert.equal(response.status, 200)
    const preferences = await (await open()(new Request('http://127.0.0.1/api/dumate-workbench'))).json()
    assert.equal(preferences.defaults.workspaceId, 'w1')
    assert.equal(preferences.defaults.output, results)
    response = await post(open(), { action: 'createRun', workspaceId: 'w1', output: source })
    assert.equal(response.status, 400)
    assert.deepEqual(await readdir(source), [])
    response = await post(open(), { action: 'createRun', workspaceId: 'w1', output: override })
    assert.equal(response.status, 201)
    const run = await response.json()
    assert.ok(run.path.startsWith(override + sep))
    assert.deepEqual((await readdir(run.path)).sort(), ['cases', 'evidence', 'logs', 'run.json', 'scripts'])
    const manifest = JSON.parse(await readFile(join(run.path, 'run.json'), 'utf8'))
    assert.equal(manifest.workspaceId, 'w1')
    assert.equal(manifest.status, 'prepared')
    const next = await (await open()(new Request('http://127.0.0.1/api/dumate-workbench'))).json()
    assert.equal(next.defaults.output, results)
  } finally {
    assert.ok(project.startsWith(runtime + sep + 'workbench-check-'))
    await rm(project, { recursive: true, force: true })
  }
})

test('prepares a confined test conversation and exposes only approved source text', async () => {
  const runtime = (() => { const r = resolve(dirname(fileURLToPath(import.meta.url)), '../../runtime'); return existsSync(r) ? r : tmpdir(); })()
  const project = await mkdtemp(join(runtime, 'workbench-chat-check-'))
  try {
    const source = join(project, 'source')
    const output = join(project, 'results')
    await mkdir(source)
    await mkdir(output)
    await writeFile(join(source, 'LoginView.vue'), '<input />\n')
    await writeFile(join(source, '.env'), 'secret=fixture')
    const registry = { list: () => [{ id: 'w1', title: 'DUMate', path: source }] }
    const app = createWorkbench(project, registry, {
      async create(input) {
        assert.equal(input.agentPreset, 'dumate-readonly')
        assert.notEqual(input.cwd, source)
        assert.ok(input.cwd.startsWith(join(project, 'runtime') + sep))
        return { sessionId: 'session-test-001', agentPreset: input.agentPreset }
      },
    })
    const result = await app(new Request('http://127.0.0.1/api/dumate-workbench', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'startChat', workspaceId: 'w1', output }),
    }))
    assert.equal(result.status, 201)
    const run = await result.json()
    assert.equal(run.sessionId, 'session-test-001')
    assert.ok(run.path.startsWith(output + sep))
    assert.deepEqual(await listSource(source, 'Login'), ['LoginView.vue'])
    assert.match(await readSource(source, 'LoginView.vue'), /1: <input \/>/)
    for (const path of ['.env', '../results/run.json', join(source, 'LoginView.vue')]) {
      await assert.rejects(readSource(source, path))
    }
    assert.equal(await readFile(join(source, 'LoginView.vue'), 'utf8'), '<input />\n')
    const sessionQuery = async (app, id) => (await app(
      new Request('http://127.0.0.1/api/dumate-workbench?session=' + id))).json()
    const linked = await sessionQuery(app, run.sessionId)
    assert.deepEqual(linked.session, { id: run.sessionId, workspaceId: 'w1',
      sourcePath: source, outputPath: run.path })
    assert.equal(linked.job, null)
    assert.deepEqual(await sessionQuery(app, 'unrelated-session'), { session: null, job: null })
  } finally {
    assert.ok(project.startsWith(runtime + sep + 'workbench-chat-check-'))
    await rm(project, { recursive: true, force: true })
  }
})

test('default runs directory remains usable even if a parent folder was registered as a workspace', async () => {
  const runtime = (() => { const r = resolve(dirname(fileURLToPath(import.meta.url)), '../../runtime'); return existsSync(r) ? r : tmpdir(); })()
  const project = await mkdtemp(join(runtime, 'workbench-parent-ws-'))
  try {
    const source = join(project, 'external-app')
    const defaultRuns = join(project, 'test-agent', 'runs')
    await mkdir(source)
    await mkdir(defaultRuns, { recursive: true })
    const registry = {
      list: () => [
        { id: 'w-parent', title: 'ParentDir', path: dirname(project) },
        { id: 'w-app', title: 'ExternalApp', path: source },
      ],
    }
    const app = createWorkbench(project, registry)
    const response = await app(new Request('http://127.0.0.1/api/dumate-workbench', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'createRun', workspaceId: 'w-app', output: defaultRuns }),
    }))
    assert.equal(response.status, 201)
  } finally {
    await rm(project, { recursive: true, force: true })
  }
})

test('Gitee direct sync parses project URL, persists masked config, and pushes modules and cases via V8 API', async () => {
  const { parseGiteeProjectUrl, saveGiteeConfig, getGiteeConfigForClient, pushCasesToGitee } = await import('./gitee-sync.mjs')
  const runtime = (() => { const r = resolve(dirname(fileURLToPath(import.meta.url)), '../../runtime'); return existsSync(r) ? r : tmpdir(); })()
  const project = await mkdtemp(join(runtime, 'workbench-gitee-sync-'))
  try {
    const parsed = parseGiteeProjectUrl('https://edu.gitee.com/dalian-neusoft-information/projects/906742/tests/test_cases')
    assert.equal(parsed.valid, true)
    assert.equal(parsed.enterprisePath, 'dalian-neusoft-information')
    assert.equal(parsed.programId, 906742)

    await saveGiteeConfig(project, {
      projectUrl: 'https://edu.gitee.com/dalian-neusoft-information/projects/906742/tests/test_cases',
      accessToken: 'gitee-secret-token-123456',
    })
    const clientCfg = await getGiteeConfigForClient(project)
    assert.equal(clientCfg.configured, true)
    assert.equal(clientCfg.hasToken, true)
    assert.equal(clientCfg.programId, 906742)
    assert.ok(!clientCfg.maskedToken.includes('secret'))

    // Updating projectUrl without re-typing token preserves existing token
    const updatedCfg = await saveGiteeConfig(project, {
      projectUrl: 'https://edu.gitee.com/dalian-neusoft-information/projects/906743/tests/test_cases',
      accessToken: '',
    })
    assert.equal(updatedCfg.programId, 906743)
    assert.equal(updatedCfg.hasToken, true)

    const apiCalls = []
    const mockFetch = async (url, opts) => {
      const u = new URL(url)
      apiCalls.push({ method: opts.method, path: u.pathname, query: u.search, body: opts.body ? JSON.parse(opts.body) : null })
      if (u.pathname.endsWith('/list')) {
        return new Response(JSON.stringify({ data: [{ id: 88, path: 'dalian-neusoft-information', name: '大连东软信息学院' }] }), { status: 200 })
      }
      if (u.pathname.endsWith('/case_modules/as_tree')) {
        return new Response(JSON.stringify({ data: [] }), { status: 200 })
      }
      if (u.pathname.endsWith('/case_modules') && opts.method === 'POST') {
        return new Response(JSON.stringify({ id: 501, name: 'AI健康助手' }), { status: 201 })
      }
      if (u.pathname.endsWith('/test_cases') && opts.method === 'POST') {
        return new Response(JSON.stringify({ id: 9001 }), { status: 201 })
      }
      return new Response('{}', { status: 404 })
    }

    const res = await pushCasesToGitee(project, {
      cases: [{
        id: 'TC-001',
        pathId: 'P1',
        title: '输入问题点击发送后聊天区出现用户消息且输入框清空',
        page: { title: 'AI健康助手', route: '/ai-assistant' },
        area: '消息输入区',
        feature: '点击发送按钮提交问题并获取AI回复',
        steps: ['打开AI健康助手（/ai-assistant）', '在「输入框」输入「阿莫西林」', '点击「发送」'],
        assertions: [{ step: 3, expected: '聊天区出现用户消息，输入框清空' }],
      }],
    }, mockFetch)

    assert.equal(res.ok, true)
    assert.equal(res.createdCount, 1)
    const createCaseCall = apiCalls.find(c => c.path.endsWith('/88/test_cases'))
    assert.ok(createCaseCall)
    assert.equal(createCaseCall.body.program_id, 906743)
    assert.equal(createCaseCall.body.module_id, 501)
    assert.equal(createCaseCall.body.priority, 0)
    assert.equal(createCaseCall.body.case_steps.length, 2)
  } finally {
    await rm(project, { recursive: true, force: true })
  }
})


