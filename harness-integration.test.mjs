import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { diagnoseCaseWithHarness, deepAuthorPageWithHarness } from './harness-agent.mjs'
import { registerWorkbenchTools, workbenchToolNames } from './workbench-tools.mjs'

function makeFakeHarnessCtx(replyJson) {
  const listeners = new Set()
  const sessionsMap = new Map()
  return {
    sessions: {
      get: id => sessionsMap.get(id),
    },
    permissionPresets: {
      set: () => {},
    },
    on: (_event, cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    sessionController: {
      create: async ({ agentPreset }) => {
        const sessionId = 'harness-sess-001'
        sessionsMap.set(sessionId, { id: sessionId, agentPreset })
        return { sessionId, agentPreset }
      },
      rename: async () => {},
      cancel: () => {},
      prompt: async ({ sessionId }) => {
        setTimeout(() => {
          const sess = { id: sessionId }
          for (const cb of [...listeners]) {
            cb(sess, { type: 'tool/call', time: new Date().toISOString(), data: { name: 'list_test_source' } })
            cb(sess, { type: 'tool/call', time: new Date().toISOString(), data: { name: 'read_test_source' } })
            cb(sess, {
              type: 'assistant/message',
              data: { message: { content: [{ type: 'text', text: JSON.stringify(replyJson) }] } },
            })
            cb(sess, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
          }
        }, 10)
        return { accepted: true }
      },
    },
  }
}

test('all 5 native workbench tools register cleanly against DeepSeek Harness tool schema', async () => {
  const registered = []
  const fakeCtx = {
    effect: fn => fn(),
    tools: {
      register: def => {
        registered.push(def)
        return () => {}
      },
    },
  }
  registerWorkbenchTools(fakeCtx, {
    listAuthoringJobs: async () => [{ id: 'job-1', sourceTitle: 'DrugTesting', sourcePath: 'D:\\code\\DrugTesting', casePlan: { cases: [{ id: 'TC-001' }] } }],
    autoReview: {
      listRuns: async () => ({ runs: [{ id: 'run-1', title: 'DrugTesting 自动评审', caseCount: 1, generatedCount: 1, executedCount: 1, passedCount: 0, failedCount: 1, passRate: 0, baseUrl: 'http://localhost:8080' }] }),
      getRunDetail: async () => ({ run: { title: 'DrugTesting 自动评审', baseUrl: 'http://localhost:8080' }, results: { summary: { total: 1, passed: 0, failed: 1, pass_rate: 0 }, cases: [{ case_id: 'TC-001', module: '登录', title: '测试', outcome: 'failed', error: '401 Unauthorized' }] } }),
      testTargetConnection: async () => ({ ok: true, message: 'ok', latencyMs: 50 }),
      startGenerateCode: async () => ({ ok: true }),
      startExecute: async () => ({ ok: true }),
    },
  })

  assert.equal(registered.length, 5)
  assert.deepEqual(registered.map(t => t.name), workbenchToolNames)

  const listTool = registered.find(t => t.name === 'dumate_list_workbench_status')
  const out = await listTool.execute({}, { signal: new AbortController().signal })
  assert.ok(out.text.includes('DrugTesting'))
  assert.ok(out.text.includes('自动评审任务（共 1 个）'))
})

test('diagnoseCaseWithHarness drives real Harness session loop and returns structured diagnosis + repair', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'dumate-hdiag-'))
  try {
    const harnessCtx = makeFakeHarnessCtx({
      verdict: 'script_issue',
      verdictLabel: '脚本定位 / 登录态问题',
      summary: '用例缺少管理员前置登录导致接口返回 401',
      rootCause: 'AuthController 要求访问 /drug-library 前必须携带登录 Cookie',
      evidence: [{ file: 'src/Login.vue', line: '42', detail: '登录后写入 session' }],
      fixSuggestion: '将 loginRole 调整为 admin',
      repairedScript: {
        loginRole: 'admin',
        steps: [
          { op: 'goto', label: '打开药品信息库', path: '/drug-library' },
          { op: 'expect_visible', label: '验证标题可见', locator: { kind: 'text', value: '药物信息库' } },
        ],
      },
    })

    const diag = await diagnoseCaseWithHarness({
      projectDirectory: tempDir,
      harnessCtx,
      sourcePath: tempDir,
      caseObj: { id: 'TC-001', module: '药品信息库', title: '导入失败提示' },
      execResult: { case_id: 'TC-001', outcome: 'failed', error: '401 Unauthorized' },
    })

    assert.equal(diag.engine, 'deepseek-harness-agent')
    assert.equal(diag.harnessSessionId, 'harness-sess-001')
    assert.equal(diag.toolCallCount, 2)
    assert.equal(diag.verdict, 'script_issue')
    assert.equal(diag.repairedScript.loginRole, 'admin')
    assert.equal(diag.repairedScript.steps.length, 2)
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
})

test('deepAuthorPageWithHarness generates deep black-box cases via Harness Agent session', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'dumate-hdeep-'))
  try {
    const harnessCtx = makeFakeHarnessCtx({
      summary: '已跨前后端追踪药品信息库上传与权限校验链路',
      cases: [
        {
          title: '未登录直接访问药品信息库被拦截跳转登录页',
          priority: 'P0',
          preconditions: ['当前处于未登录状态'],
          steps: ['直接访问药品信息库页面'],
          assertions: [{ expected: '页面被拦截并提示需先登录' }],
        },
      ],
    })

    const res = await deepAuthorPageWithHarness({
      projectDirectory: tempDir,
      harnessCtx,
      sourcePath: tempDir,
      pageInfo: { id: 'p-drug', title: '药品信息库', route: '/drug-library', component: 'src/views/Drug.vue' },
      startIndex: 1,
    })

    assert.equal(res.engine, 'deepseek-harness-agent')
    assert.equal(res.toolCallCount, 2)
    assert.equal(res.cases.length, 1)
    assert.equal(res.cases[0].id, 'DH-001')
    assert.equal(res.cases[0].sourceEngine, 'deepseek-harness-agent')
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
})
