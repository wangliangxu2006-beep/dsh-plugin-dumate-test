import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAutoReviewManager } from './auto-review.mjs'

test('auto-review auto-syncs written case jobs and cascades deletion when case project is deleted', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'dumate-ar-sync-'))
  try {
    let jobs = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        workspaceId: 'ws-drug',
        sourceTitle: 'DrugTesting',
        sourcePath: 'D:\\code\\DrugTesting',
        createdAt: '2026-11-22T01:00:00.000Z',
        updatedAt: '2026-11-22T01:05:00.000Z',
        casePlan: {
          cases: [
            {
              id: 'TC-001',
              title: '正常登录进入首页',
              priority: 'P0',
              page: { title: '登录', route: '/login', component: 'src/views/Login.vue' },
              preconditions: ['已打开登录页'],
              steps: ['输入账号密码', '点击登录'],
              assertions: [{ expected: '跳转至首页' }],
            },
            {
              id: 'TC-002',
              title: '搜索药品列表',
              priority: 'P1',
              page: { title: '药品信息库', route: '/drugs', component: 'src/views/Drugs.vue' },
              preconditions: ['已登录系统'],
              steps: ['输入阿司匹林并搜索'],
              assertions: [{ expected: '列表展示阿司匹林' }],
            },
          ],
        },
      },
    ]

    const mgr = createAutoReviewManager(tempDir, {
      listJobs: async () => jobs,
    })

    // 1. Written test case project automatically appears in Auto Review
    const first = await mgr.listRuns()
    assert.equal(first.runs.length, 1)
    assert.equal(first.runs[0].sourceJobId, '11111111-1111-4111-8111-111111111111')
    assert.equal(first.runs[0].sourceTitle, 'DrugTesting')
    assert.equal(first.runs[0].caseCount, 2)
    assert.equal(first.runs[0].moduleCount, 2)

    const detail = await mgr.getRunDetail(first.runs[0].id)
    assert.equal(detail.casesData.cases.length, 2)
    assert.equal(detail.casesData.cases[0].id, 'TC-001')

    // 2. If more cases are written to the same job before code gen, auto-review syncs the new count
    jobs[0].casePlan.cases.push({
      id: 'TC-003',
      title: '空密码拦截',
      priority: 'P0',
      page: { title: '登录', route: '/login', component: 'src/views/Login.vue' },
      steps: ['密码留空点击登录'],
      assertions: [{ expected: '提示密码不能为空' }],
    })
    const refreshed = await mgr.listRuns()
    assert.equal(refreshed.runs.length, 1)
    assert.equal(refreshed.runs[0].caseCount, 3)

    // 3. Deleting the project in Case Authoring cascades to delete the Auto Review run
    jobs = []
    const cascade = await mgr.deleteRunsByCaseProject({
      sourceJobIds: ['11111111-1111-4111-8111-111111111111'],
      workspaceIds: ['ws-drug'],
      sourcePaths: ['D:\\code\\DrugTesting'],
      sourceTitles: ['DrugTesting'],
    })
    assert.equal(cascade.deletedCount, 1)
    const afterDelete = await mgr.listRuns()
    assert.equal(afterDelete.runs.length, 0)
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
})

test('downloading review-report.html inlines webm videos and review-report-bundle.zip packages report + videos', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'dumate-ar-dl-'))
  try {
    const runId = 'test-run-download-01'
    const runDir = join(tempDir, 'runs', 'auto-review-runs', runId)
    await mkdir(join(runDir, 'evidence', 'videos'), { recursive: true })
    await writeFile(join(runDir, 'meta.json'), JSON.stringify({ id: runId, title: 'DrugTesting 自动评审' }), 'utf8')
    await writeFile(join(runDir, 'review-results.json'), JSON.stringify({ summary: { total: 1 } }), 'utf8')
    await writeFile(join(runDir, 'evidence', 'videos', 'TC-001.webm'), Buffer.from('FAKE-WEBM-VIDEO-BYTES'))
    await writeFile(
      join(runDir, 'review-report.html'),
      "<html><body><video><source src='evidence/videos/TC-001.webm' type='video/webm'></video></body></html>",
      'utf8',
    )

    const mgr = createAutoReviewManager(tempDir, { listJobs: async () => [] })

    // 0. Online view of review-report.html should rewrite evidence URLs to /api/dumate-workbench
    const onlineResp = await mgr.serveMedia(runId, 'review-report.html', { url: 'http://127.0.0.1:3080/api/dumate-workbench?autoReviewMedia=' + runId + '&file=review-report.html' }, false)
    assert.equal(onlineResp.status, 200)
    const onlineHtml = await onlineResp.text()
    assert.ok(onlineHtml.includes('/api/dumate-workbench?autoReviewMedia=' + runId + '&file=evidence%2Fvideos%2FTC-001.webm'))
    assert.ok(!onlineHtml.includes('/api/extensions/dumate-test-workbench'))

    // 1. Downloaded single HTML should inline the video as data:video/webm;base64,...
    const dlHtmlResp = await mgr.serveMedia(runId, 'review-report.html', {}, true)
    assert.equal(dlHtmlResp.status, 200)
    const htmlText = await dlHtmlResp.text()
    assert.ok(htmlText.includes('data:video/webm;base64,' + Buffer.from('FAKE-WEBM-VIDEO-BYTES').toString('base64')))

    // 2. ZIP bundle should return valid ZIP archive (starts with PK\x03\x04)
    const dlZipResp = await mgr.serveMedia(runId, 'review-report-bundle.zip', {}, true)
    assert.equal(dlZipResp.status, 200)
    assert.equal(dlZipResp.headers.get('content-type'), 'application/zip')
    const zipBuf = Buffer.from(await dlZipResp.arrayBuffer())
    assert.equal(zipBuf[0], 0x50) // 'P'
    assert.equal(zipBuf[1], 0x4b) // 'K'
    assert.ok(zipBuf.includes(Buffer.from('TC-001.webm')))
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
})
