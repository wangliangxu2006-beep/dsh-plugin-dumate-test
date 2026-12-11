// T23 报告测试：规则结论、HTML 转义、AI 风险校验、证据越界、下载头、ZIP、列表与 Range。
// 全部使用临时状态目录与构造的运行记录，不发出任何真实请求（R2）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { pythonPath } from '../server/python/runtime.mjs'
import { projectFile } from '../server/paths.mjs'
import { getReport, buildReport, listReports } from '../server/report/build.mjs'
import { renderReportHtml } from '../server/report/html.mjs'
import { REPORT_ANTI_INJECTION } from '../server/report/prompts.mjs'
import { readReportFile, serveEvidence } from '../server/report/media.mjs'
import { createRouter } from '../server/router.mjs'
import { summarize } from '../server/review/verdict.mjs'
import { readJson, writeJson } from '../server/store/json-file.mjs'
import { createTaskQueue } from '../server/tasks/queue.mjs'
import { withStateDir } from './helpers/env.mjs'

const PROJECT_ID = 'p_report0001'
const WORKBENCH = 'http://localhost/api/dumate-workbench'
const RUN_A = 'r_20261207T100000_aaaa'
const RUN_B = 'r_20261207T110000_bbbb'
const RUN_C = 'r_20261207T120000_cccc'
const RUN_D = 'r_20261207T130000_dddd'
const TERMINAL = ['succeeded', 'partial', 'failed', 'cancelled', 'interrupted']

function createLogger() {
  const record = () => undefined
  return { debug: record, info: record, warn: record, err: record }
}

const log = createLogger()

function makeCase(id, overrides = {}) {
  return {
    id,
    pageId: 'pg_01',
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

function makeResult(status, overrides = {}) {
  return {
    status,
    durationMs: 1500,
    steps: [],
    error: '',
    video: '',
    log: '',
    manualVerdict: null,
    attempts: 1,
    ...overrides,
  }
}

async function writeProject() {
  const now = '2026-12-07T09:00:00.000Z'
  await writeJson(projectFile(PROJECT_ID, 'project.json'), {
    schemaVersion: 2,
    id: PROJECT_ID,
    name: '报告测试项目',
    createdAt: now,
    updatedAt: now,
    source: { kind: 'dir', path: process.cwd() },
    target: {
      frontendUrl: 'http://127.0.0.1:5173',
      backendUrl: 'http://127.0.0.1:3000',
      login: {
        username: '',
        hasPassword: false,
        path: '',
        mode: 'json',
        source: 'manual',
        lastCheck: null,
      },
    },
    policy: { gate: 'off', caseMode: 'fast', reviewTimeoutSec: 60, retries: 1, autoLogin: true },
    stages: {},
  })
}

async function writePages(pages = [
  { id: 'pg_01', name: '订单列表', route: '/orders' },
  { id: 'pg_02', name: '用户中心', route: '/user' },
]) {
  await writeJson(projectFile(PROJECT_ID, 'design', 'pages.json'), {
    schemaVersion: 2,
    scannedAt: '2026-12-07T09:00:00.000Z',
    pages,
  })
}

async function writeCases(cases) {
  await writeJson(projectFile(PROJECT_ID, 'design', 'cases.json'), {
    schemaVersion: 2,
    version: 3,
    confirmedVersion: 3,
    nextNumber: cases.length + 1,
    cases,
  })
}

async function writeRun(runId, results, options = {}) {
  const startedAt = options.startedAt ?? '2026-12-07T10:00:00.000Z'
  await writeJson(projectFile(PROJECT_ID, 'review', 'runs', runId, 'run.json'), {
    schemaVersion: 2,
    id: runId,
    projectId: PROJECT_ID,
    startedAt,
    finishedAt: options.finishedAt ?? '2026-12-07T10:05:00.000Z',
    status: options.status ?? 'partial',
    target: { frontendUrl: 'http://127.0.0.1:5173', reachable: true },
    casesVersion: 3,
    summary: summarize(results),
    results,
  })
}

async function setupProject({ cases, results, runId = RUN_A, pages } = {}) {
  await writeProject()
  await writePages(pages)
  await writeCases(cases)
  await writeRun(runId, results)
}

async function readReportHtml(report) {
  return await readFile(projectFile(PROJECT_ID, 'reports', report.id, 'report.html'), 'utf8')
}

async function readReportJson(report) {
  return await readJson(projectFile(PROJECT_ID, 'reports', report.id, 'report.json'), null)
}

function postRequest(body) {
  return new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function call(router, body) {
  const response = await router.handle(postRequest(body))
  return { status: response.status, body: await response.json() }
}

async function waitForTask(queue, taskId, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const task = await queue.get(taskId)
    if (task && TERMINAL.includes(task.status)) return task
    if (Date.now() > deadline) throw new Error(`等待任务 ${taskId} 进入终态超时。`)
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

/** 解析 ZIP 中央目录，返回 [{ name, method }]；测试不引入任何依赖。 */
function readZipEntries(buffer) {
  let eocd = -1
  for (let index = buffer.length - 22; index >= 0; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      eocd = index
      break
    }
  }
  assert.notEqual(eocd, -1, 'ZIP 缺少中央目录结束记录')
  const total = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const entries = []
  for (let index = 0; index < total; index += 1) {
    assert.equal(buffer.readUInt32LE(offset), 0x02014b50, 'ZIP 中央目录签名不正确')
    const method = buffer.readUInt16LE(offset + 10)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8')
    entries.push({ name, method })
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

test('1 条通过加 9 条未执行：结论第一句说明未执行，报告不出现「全部通过」「可发布」', async () => {
  await withStateDir(async () => {
    const cases = []
    const results = {}
    for (let index = 1; index <= 10; index += 1) {
      const id = `C-${String(index).padStart(4, '0')}`
      cases.push(makeCase(id))
      results[id] = index === 1
        ? makeResult('passed')
        : makeResult('not_run', { error: '执行超时（超过 90 秒）' })
    }
    await setupProject({ cases, results, runId: RUN_A })

    const report = await buildReport({ projectId: PROJECT_ID, runId: RUN_A, deps: { log } })
    assert.equal(report.ruleConclusion.firstSentence, '本次有 9 条用例未执行，结论仅基于已执行的 1 条。')
    assert.equal(report.ruleConclusion.riskLevel, '中')
    assert.equal(report.summary.raw.not_run, 9)
    assert.equal(report.summary.raw.executed, 1)
    assert.equal(report.lists.notRun.total, 9)
    assert.equal(report.lists.failed.total, 0)

    const html = await readReportHtml(report)
    assert.equal(html.includes('全部通过'), false)
    assert.equal(html.includes('可发布'), false)
    assert.ok(html.includes('本次有 9 条用例未执行，结论仅基于已执行的 1 条。'))
  })
})

test('失败数大于 0：风险为高且不出现「可发布」，失败全是 P2 时风险为中', async () => {
  await withStateDir(async () => {
    const cases = [
      makeCase('C-0001', { priority: 'P1' }),
      makeCase('C-0002', { priority: 'P1' }),
      makeCase('C-0003', { priority: 'P1' }),
    ]
    const results = {
      'C-0001': makeResult('passed'),
      'C-0002': makeResult('failed', { error: '订单号输入框不可见' }),
      'C-0003': makeResult('failed', { error: '列表没有加载' }),
    }
    await setupProject({ cases, results, runId: RUN_B })

    const high = await buildReport({ projectId: PROJECT_ID, runId: RUN_B, deps: { log } })
    assert.equal(high.ruleConclusion.riskLevel, '高')
    const highHtml = await readReportHtml(high)
    assert.equal(highHtml.includes('可发布'), false)
    assert.ok(highHtml.includes('风险：高'))

    // 同样的失败但优先级都是 P2：风险降为中。
    const p2Cases = cases.map(item => ({ ...item, priority: 'P2' }))
    await writeCases(p2Cases)
    const medium = await buildReport({ projectId: PROJECT_ID, runId: RUN_B, deps: { log } })
    assert.equal(medium.ruleConclusion.riskLevel, '中')
  })
})

test('全部通过且没有未执行与有条件通过：风险为低', async () => {
  await withStateDir(async () => {
    const cases = [makeCase('C-0001'), makeCase('C-0002')]
    const results = {
      'C-0001': makeResult('passed'),
      'C-0002': makeResult('passed'),
    }
    await setupProject({ cases, results, runId: RUN_C })

    const report = await buildReport({ projectId: PROJECT_ID, runId: RUN_C, deps: { log } })
    assert.equal(report.ruleConclusion.riskLevel, '低')
    assert.equal(report.summary.raw.passRate, 1)
    const html = await readReportHtml(report)
    assert.ok(html.includes('风险：低'))
  })
})

test('用户输入经过转义：用例标题、错误文本与页面名不会变成 HTML 标签', async () => {
  await withStateDir(async () => {
    const cases = [makeCase('C-0001', {
      title: '<img src=x onerror=alert(1)>',
      priority: 'P1',
    })]
    const results = {
      'C-0001': makeResult('failed', {
        error: '<script>alert(1)</script>',
        steps: [{ index: 1, op: 'goto', label: '打开', status: 'failed', ms: 100 }],
      }),
    }
    await setupProject({
      cases,
      results,
      runId: RUN_D,
      pages: [{ id: 'pg_01', name: '<b>订单列表</b>', route: '/orders' }],
    })

    const report = await buildReport({ projectId: PROJECT_ID, runId: RUN_D, deps: { log } })
    const html = await readReportHtml(report)
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'))
    assert.equal(html.includes('<img src=x onerror='), false)
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
    assert.equal(html.includes('<script>alert(1)</script>'), false)
    assert.ok(html.includes('&lt;b&gt;订单列表&lt;/b&gt;'))
    assert.equal(html.includes('<b>'), false)

    // 直接调用渲染函数也不能把用户输入原样输出。
    const direct = renderReportHtml(report)
    assert.equal(direct.includes('<img src=x onerror='), false)
    assert.ok(direct.includes('&lt;img src=x onerror=alert(1)&gt;'))
  })
})

test('AI 风险等级与统计不符时丢弃 AI 风险，采用规则结论并在报告中注明', async () => {
  await withStateDir(async () => {
    const cases = [makeCase('C-0001'), makeCase('C-0002'), makeCase('C-0003')]
    const results = {
      'C-0001': makeResult('passed'),
      'C-0002': makeResult('failed', { error: '提交后没有跳转' }),
      'C-0003': makeResult('failed', { error: '金额显示错误' }),
    }
    await setupProject({ cases, results, runId: RUN_B })

    const calls = []
    const report = await buildReport({
      projectId: PROJECT_ID,
      runId: RUN_B,
      withAi: true,
      deps: {
        log,
        callModel: async (task, prompt) => {
          calls.push({ task, prompt })
          return {
            reply: JSON.stringify({
              riskLevel: '低',
              summary: '本次评审整体平稳，建议继续观察。',
              rootCauses: ['断言失败'],
              suggestions: ['修复失败用例后回归'],
            }),
            modelName: '自配模型 A',
          }
        },
      },
    })

    assert.equal(calls.length, 1)
    assert.equal(calls[0].task, 'diagnose')
    assert.ok(calls[0].prompt.includes(REPORT_ANTI_INJECTION))
    assert.ok(calls[0].prompt.includes('失败 2'))
    assert.equal(report.ai.discarded, true)
    assert.equal(report.ai.riskLevel, '')
    assert.equal(report.ai.model, '自配模型 A')
    assert.equal(report.ai.note, '模型给出的风险等级与统计不符，已采用规则结论。')
    assert.equal(report.ruleConclusion.riskLevel, '高')
    const html = await readReportHtml(report)
    assert.ok(html.includes('模型给出的风险等级与统计不符，已采用规则结论。'))
    assert.ok(html.includes('以下内容由模型生成，仅供参考'))
    assert.ok(html.includes('自配模型 A'))
  })
})

test('证据下载拒绝越界路径：download=evidence&path=../../secrets.enc.json 返回 4xx', async () => {
  await withStateDir(async () => {
    await setupProject({
      cases: [makeCase('C-0001')],
      results: { 'C-0001': makeResult('passed') },
      runId: RUN_A,
    })
    const router = createRouter({ log })
    const response = await router.handle(new Request(
      `${WORKBENCH}?download=evidence&projectId=${PROJECT_ID}&runId=${RUN_A}&path=../../secrets.enc.json`,
    ))
    assert.ok(response.status >= 400 && response.status < 500, `状态码应为 4xx，实际 ${response.status}`)
    const body = await response.json()
    assert.ok(['NOT_FOUND', 'BAD_INPUT'].includes(body.error.code), `错误码为 ${body.error.code}`)
  })
})

test('报告下载响应头：attachment、nosniff、no-store', async () => {
  await withStateDir(async () => {
    await setupProject({
      cases: [makeCase('C-0001')],
      results: { 'C-0001': makeResult('passed') },
      runId: RUN_A,
    })
    const report = await buildReport({ projectId: PROJECT_ID, runId: RUN_A, deps: { log } })
    const router = createRouter({ log })
    const response = await router.handle(new Request(
      `${WORKBENCH}?download=report&projectId=${PROJECT_ID}&reportId=${report.id}&format=html`,
    ))
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-disposition') || '', /attachment/)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const text = await response.text()
    assert.ok(text.includes('智测工坊 测试报告'))
  })
})

test('ZIP 打包：包含报告与 evidence，图片和视频使用 STORED', async t => {
  if (!pythonPath()) {
    t.skip('跳过：未安装 Python')
    return
  }
  await withStateDir(async () => {
    await setupProject({
      cases: [makeCase('C-0001')],
      results: {
        'C-0001': makeResult('failed', {
          error: '列表没有加载',
          video: 'evidence/C-0001/video.webm',
          steps: [{
            index: 1,
            op: 'goto',
            label: '打开列表',
            status: 'failed',
            ms: 100,
            screenshot: 'evidence/C-0001/01.png',
          }],
        }),
      },
      runId: RUN_D,
    })
    const evidenceDir = projectFile(PROJECT_ID, 'review', 'runs', RUN_D, 'evidence', 'C-0001')
    await mkdir(evidenceDir, { recursive: true })
    await writeFile(join(evidenceDir, '01.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))
    await writeFile(join(evidenceDir, 'video.webm'), Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x00]))
    await writeFile(join(evidenceDir, 'log.txt'), '执行日志：列表没有加载\n', 'utf8')

    const report = await buildReport({ projectId: PROJECT_ID, runId: RUN_D, deps: { log } })
    const file = await readReportFile(PROJECT_ID, report.id, 'zip', { log })
    assert.equal(file.contentType, 'application/zip')
    const zipPath = projectFile(PROJECT_ID, 'reports', report.id, 'report.zip')
    const info = await stat(zipPath)
    assert.ok(info.size > 0)

    const entries = readZipEntries(await readFile(zipPath))
    const names = entries.map(entry => entry.name)
    assert.ok(names.includes('report.html'))
    assert.ok(names.includes('report.json'))
    assert.ok(names.includes('evidence/C-0001/01.png'))
    assert.ok(names.includes('evidence/C-0001/video.webm'))
    assert.ok(names.includes('evidence/C-0001/log.txt'))

    const byName = new Map(entries.map(entry => [entry.name, entry.method]))
    assert.equal(byName.get('evidence/C-0001/01.png'), 0, '图片应使用 ZIP_STORED')
    assert.equal(byName.get('evidence/C-0001/video.webm'), 0, '视频应使用 ZIP_STORED')
    assert.equal(byName.get('report.json'), 8, 'report.json 应使用 ZIP_DEFLATED')
  })
})

test('report.list 按生成时间倒序，report.get 能取回指定报告，不存在时为 NOT_FOUND', async () => {
  await withStateDir(async () => {
    await setupProject({
      cases: [makeCase('C-0001')],
      results: { 'C-0001': makeResult('passed') },
      runId: RUN_A,
    })
    const first = await buildReport({
      projectId: PROJECT_ID,
      runId: RUN_A,
      deps: { log, now: () => new Date('2026-12-07T10:00:00.000Z') },
    })
    const second = await buildReport({
      projectId: PROJECT_ID,
      runId: RUN_A,
      deps: { log, now: () => new Date('2026-12-07T10:00:05.000Z') },
    })

    const list = await listReports(PROJECT_ID, { log })
    assert.equal(list.length, 2)
    assert.equal(list[0].id, second.id)
    assert.equal(list[1].id, first.id)
    assert.equal(list[0].runId, RUN_A)
    assert.equal(list[0].withAi, false)
    assert.equal(list[0].executed, 1)

    const router = createRouter({ log })
    const fetched = await call(router, {
      action: 'report.get',
      projectId: PROJECT_ID,
      reportId: first.id,
    })
    assert.equal(fetched.status, 200)
    assert.equal(fetched.body.data.id, first.id)
    assert.equal(fetched.body.data.ruleConclusion.riskLevel, '低')

    const listed = await call(router, { action: 'report.list', projectId: PROJECT_ID })
    assert.equal(listed.status, 200)
    assert.equal(listed.body.data.length, 2)

    const missing = await call(router, {
      action: 'report.get',
      projectId: PROJECT_ID,
      reportId: 'rp_20261207T100000_dead',
    })
    assert.equal(missing.status, 404)
    assert.equal(missing.body.error.code, 'NOT_FOUND')

    const direct = await getReport(PROJECT_ID, second.id, { log })
    assert.equal(direct.id, second.id)
    await assert.rejects(
      () => getReport(PROJECT_ID, 'not-a-report', { log }),
      error => error.code === 'NOT_FOUND',
    )
  })
})

test('serveEvidence 支持 Range：bytes=0-3 返回 206 与正确的 Content-Range', async () => {
  await withStateDir(async stateDir => {
    await setupProject({
      cases: [makeCase('C-0001')],
      results: { 'C-0001': makeResult('passed') },
      runId: RUN_A,
    })
    const evidenceDir = projectFile(PROJECT_ID, 'review', 'runs', RUN_A, 'evidence', 'C-0001')
    await mkdir(evidenceDir, { recursive: true })
    const content = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])
    await writeFile(join(evidenceDir, '01.png'), content)

    const response = await serveEvidence({
      stateDir,
      projectId: PROJECT_ID,
      runId: RUN_A,
      relPath: 'evidence/C-0001/01.png',
      rangeHeader: 'bytes=0-3',
    })
    assert.equal(response.status, 206)
    assert.equal(response.headers.get('content-range'), `bytes 0-3/${content.length}`)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), content.subarray(0, 4))
  })
})

test('report.generate 路由返回 202，任务完成后 resultRef 指向 reports/<id>', async () => {
  await withStateDir(async stateDir => {
    await setupProject({
      cases: [makeCase('C-0001')],
      results: { 'C-0001': makeResult('passed') },
      runId: RUN_A,
    })
    const queue = createTaskQueue({ stateDir, logger: log })
    const router = createRouter({ queue, log })
    const submitted = await call(router, {
      action: 'report.generate',
      projectId: PROJECT_ID,
      runId: RUN_A,
      withAi: false,
    })
    assert.equal(submitted.status, 202)
    assert.ok(submitted.body.data.taskId)

    const task = await waitForTask(queue, submitted.body.data.taskId)
    assert.equal(task.status, 'succeeded')
    assert.equal(task.kind, 'report.generate')
    assert.equal(task.label, '生成报告')
    assert.match(task.resultRef, /^reports\/rp_[0-9]{8}T[0-9]{6}_[a-f0-9]{4}$/)

    const report = await readReportJson({ id: task.resultRef.slice('reports/'.length) })
    assert.equal(report.ruleConclusion.riskLevel, '低')
  })
})

test('报告按需求一节：AC 覆盖与用例结果、未覆盖 AC、无依据用例，HTML 同样可见', async () => {
  await withStateDir(async () => {
    await writeProject()
    await writePages()
    await writeJson(projectFile(PROJECT_ID, 'design', 'requirements.json'), {
      schemaVersion: 1,
      sourceName: '采购需求.docx',
      sourceText: '',
      updatedAt: '2026-12-07T09:00:00.000Z',
      acs: [
        { id: 'AC-01', text: '登录成功进入首页', checked: true },
        { id: 'AC-02', text: '密码错误给出提示', checked: true },
        { id: 'AC-03', text: '未勾选的这条不算分母', checked: false },
        { id: 'AC-04', text: '导出订单需要二次确认', checked: true },
        { id: 'AC-05', text: '提交后提示 <img src=x onerror=alert(1)>', checked: true },
      ],
    })
    await writeCases([
      makeCase('P-0001', { acIds: ['AC-01'], title: '登录成功' }),
      makeCase('P-0002', { acIds: ['AC-02'], title: '登录失败提示' }),
      makeCase('P-0003', { acIds: [], title: '没有依据的用例' }),
    ])
    await writeRun(RUN_A, {
      'P-0001': makeResult('passed'),
      'P-0002': makeResult('failed', { error: '提示文案不一致' }),
      'P-0003': makeResult('not_run'),
    })

    const report = await buildReport({ projectId: PROJECT_ID, runId: RUN_A, deps: { log } })
    const coverage = report.requirementCoverage
    assert.equal(coverage.total, 4)
    assert.equal(coverage.covered, 2)
    assert.equal(coverage.rate, 0.5)
    assert.deepEqual(coverage.uncovered.map(item => item.id), ['AC-04', 'AC-05'])
    assert.equal(coverage.items.find(item => item.id === 'AC-01').passed, 1)
    assert.equal(coverage.items.find(item => item.id === 'AC-02').failed, 1)
    assert.deepEqual(coverage.casesWithoutAc, [{ caseId: 'P-0003', status: 'not_run' }])

    const html = await readReportHtml(report)
    assert.match(html, /按需求/)
    assert.match(html, /覆盖 2 \/ 4 条验收标准/)
    assert.match(html, /采购需求\.docx/)
    assert.match(html, /没有用例覆盖的验收标准（2 条）/)
    assert.match(html, /导出订单需要二次确认/)
    assert.match(html, /没有挂验收标准的用例（1 条）/)
    assert.equal(html.includes('<img src=x'), false, 'AC 文本必须转义后才能进 HTML')
  })
})
