// T19 门禁测试：不依赖宿主与界面，直接验证 evaluate / ensureReviewAllowed 与 router 端到端。
// 每个测试使用独立状态目录；运行记录全部用 writeJson 构造，不发出任何真实请求（R2）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'

import { AppError, HTTP_STATUS } from '../server/errors.mjs'
import {
  ensureReviewAllowed,
  evaluate,
  override,
  readLatestApitestRun,
} from '../server/gate.mjs'
import { projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { readJson, writeJson } from '../server/store/json-file.mjs'
import { getProject } from '../server/store/projects.mjs'
import { withStateDir } from './helpers/env.mjs'

const PROJECT_ID = 'p_gatetest01'
const WORKBENCH = 'http://localhost/api/dumate-workbench'

function createLogger() {
  const record = () => undefined
  return { debug: record, info: record, warn: record, err: record }
}

const logger = createLogger()

async function call(router, body) {
  const response = await router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: response.status, body: await response.json() }
}

/** 写 project.json；只填测试关心的字段，其余由 getProject 补齐。 */
async function writeProject(gate = 'warn') {
  const now = new Date().toISOString()
  await writeJson(projectFile(PROJECT_ID, 'project.json'), {
    schemaVersion: 2,
    id: PROJECT_ID,
    name: '门禁测试项目',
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
    policy: { gate, caseMode: 'fast', reviewTimeoutSec: 60, retries: 1, autoLogin: true },
    stages: {},
  })
}

function summaryOf(statuses) {
  const summary = {
    read: statuses.length,
    write: 0,
    blocked: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    not_run: 0,
    executed: 0,
  }
  for (const status of statuses) {
    if (status === 'not_run') summary.not_run += 1
    else if (status === 'passed' || status === 'failed' || status === 'skipped' || status === 'blocked') {
      summary[status] += 1
    }
  }
  summary.executed = summary.passed + summary.failed
  return summary
}

/** 写一条接口运行记录；默认按状态列表生成结果与 summary。 */
async function writeRun(id, startedAt, statuses, options = {}) {
  const results = options.results ?? statuses.map((status, index) => ({
    endpointId: `e000000${index + 1}`,
    caseId: '',
    method: 'GET',
    path: `/api/item/${index + 1}`,
    status,
    reason: status === 'skipped' ? '跳过' : '',
  }))
  const run = {
    schemaVersion: 2,
    id,
    kind: 'apitest',
    projectId: PROJECT_ID,
    startedAt,
    finishedAt: options.finishedAt ?? startedAt,
    status: options.status ?? 'partial',
    summary: options.summary ?? summaryOf(statuses),
    results,
  }
  await writeJson(projectFile(PROJECT_ID, 'apitest', 'runs', `${id}.json`), run)
  return run
}

/** 从磁盘重新读项目与最近一次运行，再算门禁。 */
async function readGate() {
  const project = await getProject(PROJECT_ID)
  const latest = await readLatestApitestRun(PROJECT_ID, { log: logger })
  return evaluate(project, latest)
}

test('严格模式下 5 个接口全部跳过时门禁为 pending，不能判为放行', async () => {
  await withStateDir(async () => {
    await writeProject('strict')
    const run = await writeRun(
      'r_20261201T000000_aaaa',
      '2026-12-01T08:00:00.000Z',
      ['skipped', 'skipped', 'skipped', 'skipped', 'skipped'],
    )

    const gate = await readGate()
    assert.equal(gate.policy, 'strict')
    assert.equal(gate.state, 'pending')
    assert.notEqual(gate.state, 'open', '0 个已执行不能判为放行')
    assert.match(gate.reason, /没有已执行/)
    assert.equal(gate.apitestSummary.latestRunId, run.id)
    assert.equal(gate.apitestSummary.total, 5)
    assert.equal(gate.apitestSummary.skipped, 5)
    assert.equal(gate.apitestSummary.executed, 0)
  })
})

test('严格模式有失败且无放行理由时，ensureReviewAllowed 抛出 GATE_BLOCKED（409）', async () => {
  await withStateDir(async () => {
    await writeProject('strict')
    await writeRun('r_20261201T000000_aaaa', '2026-12-01T08:00:00.000Z', ['passed', 'failed'])

    await assert.rejects(
      () => ensureReviewAllowed(PROJECT_ID, { log: logger }),
      error => {
        assert.ok(error instanceof AppError)
        assert.equal(error.code, 'GATE_BLOCKED')
        assert.equal(HTTP_STATUS[error.code], 409)
        assert.match(error.message, /1 个失败/)
        assert.match(error.message, /评审已锁定/)
        assert.match(error.hint, /填写放行理由/)
        return true
      },
    )
  })
})

test('填写放行理由后状态为 overridden，再运行一次接口测试后放行失效', async () => {
  await withStateDir(async () => {
    await writeProject('strict')
    const first = await writeRun('r_20261201T000000_aaaa', '2026-12-01T08:00:00.000Z', ['failed'])

    const overridden = await override(PROJECT_ID, '已知问题，先放行评审', { log: logger })
    assert.equal(overridden.gate.state, 'overridden')
    assert.match(overridden.gate.reason, /已放行/)
    const saved = await readJson(projectFile(PROJECT_ID, 'project.json'), null)
    assert.equal(saved.policy.gateOverride.reason, '已知问题，先放行评审')
    assert.equal(saved.policy.gateOverride.runId, first.id)

    // 新的运行记录：文件名排序靠前，但 startedAt 更晚，必须按 startedAt 取最新。
    const second = await writeRun(
      'r_20261201T000000_0000',
      '2026-12-01T09:00:00.000Z',
      ['passed', 'failed'],
    )
    const latest = await readLatestApitestRun(PROJECT_ID, { log: logger })
    assert.equal(latest.id, second.id, '应按 startedAt 取最新运行记录')
    const gate = evaluate(await getProject(PROJECT_ID), latest)
    assert.equal(gate.state, 'blocked', '放行后出现新运行，放行理由应失效')

    await assert.rejects(
      () => ensureReviewAllowed(PROJECT_ID, { log: logger }),
      error => error instanceof AppError && error.code === 'GATE_BLOCKED',
    )
  })
})

test('仅提示模式下有失败返回 warn，ensureReviewAllowed 不阻断评审', async () => {
  await withStateDir(async () => {
    await writeProject('warn')
    await writeRun('r_20261201T000000_aaaa', '2026-12-01T08:00:00.000Z', ['passed', 'failed'])

    const gate = await readGate()
    assert.equal(gate.policy, 'warn')
    assert.equal(gate.state, 'warn')
    assert.match(gate.reason, /1 个失败/)
    assert.match(gate.reason, /风险/)

    const allowed = await ensureReviewAllowed(PROJECT_ID, { log: logger })
    assert.equal(allowed.ok, true)
    assert.equal(allowed.gate.state, 'warn')
  })
})

test('门禁关闭时即使有失败也返回 open', async () => {
  await withStateDir(async () => {
    await writeProject('off')
    await writeRun('r_20261201T000000_aaaa', '2026-12-01T08:00:00.000Z', ['passed', 'failed'])

    const gate = await readGate()
    assert.equal(gate.policy, 'off')
    assert.equal(gate.state, 'open')
    assert.match(gate.reason, /门禁已关闭/)

    const allowed = await ensureReviewAllowed(PROJECT_ID, { log: logger })
    assert.equal(allowed.ok, true)
  })
})

test('没有接口测试记录时严格模式为 pending，仅提示模式为 open', async () => {
  await withStateDir(async () => {
    await writeProject('strict')
    const strictProject = await getProject(PROJECT_ID)
    const strictGate = evaluate(strictProject, null)
    assert.equal(strictGate.state, 'pending')
    assert.match(strictGate.reason, /建议先运行接口测试/)
    assert.equal(strictGate.apitestSummary, null)

    const allowed = await ensureReviewAllowed(PROJECT_ID, { log: logger })
    assert.equal(allowed.ok, true)
    assert.equal(allowed.gate.state, 'pending')

    await writeProject('warn')
    const warnProject = await getProject(PROJECT_ID)
    const warnGate = evaluate(warnProject, null)
    assert.equal(warnGate.state, 'open')
    assert.equal(warnGate.apitestSummary, null)
  })
})

test('放行理由不足 5 字、超过 200 字或没有运行记录时返回 BAD_INPUT', async () => {
  await withStateDir(async () => {
    await writeProject('strict')
    await writeRun('r_20261201T000000_aaaa', '2026-12-01T08:00:00.000Z', ['failed'])

    await assert.rejects(
      () => override(PROJECT_ID, '四字理由', { log: logger }),
      error => {
        assert.equal(error.code, 'BAD_INPUT')
        assert.match(error.message, /5～200/)
        return true
      },
    )
    await assert.rejects(
      () => override(PROJECT_ID, 'a'.repeat(201), { log: logger }),
      error => {
        assert.equal(error.code, 'BAD_INPUT')
        assert.match(error.message, /5～200/)
        return true
      },
    )

    await rm(projectFile(PROJECT_ID, 'apitest', 'runs'), { recursive: true, force: true })
    await assert.rejects(
      () => override(PROJECT_ID, '这条理由长度合法', { log: logger }),
      error => {
        assert.equal(error.code, 'BAD_INPUT')
        assert.match(error.message, /还没有接口测试结果/)
        return true
      },
    )
  })
})

test('router 的 gate.get 与 gate.override 端到端可用', async () => {
  await withStateDir(async () => {
    await writeProject('strict')
    const run = await writeRun('r_20261201T000000_bbbb', '2026-12-01T08:00:00.000Z', ['failed'])
    const router = createRouter({ log: logger })

    const got = await call(router, { action: 'gate.get', projectId: PROJECT_ID })
    assert.equal(got.status, 200, JSON.stringify(got.body))
    const gate = got.body.data
    assert.deepEqual(Object.keys(gate).sort(), ['apitestSummary', 'policy', 'reason', 'state'])
    assert.equal(gate.policy, 'strict')
    assert.equal(gate.state, 'blocked')
    assert.match(gate.reason, /评审已锁定/)
    assert.equal(gate.apitestSummary.latestRunId, run.id)

    const overridden = await call(router, {
      action: 'gate.override',
      projectId: PROJECT_ID,
      reason: '接口失败已确认，先评审',
    })
    assert.equal(overridden.status, 200, JSON.stringify(overridden.body))
    assert.equal(overridden.body.data.gate.state, 'overridden')

    const again = await call(router, { action: 'gate.get', projectId: PROJECT_ID })
    assert.equal(again.status, 200)
    assert.equal(again.body.data.state, 'overridden')
    assert.match(again.body.data.reason, /已放行/)
    const saved = await readJson(projectFile(PROJECT_ID, 'project.json'), null)
    assert.equal(saved.policy.gateOverride.runId, run.id)
    assert.equal(saved.policy.gateOverride.reason, '接口失败已确认，先评审')

    const invalid = await call(router, {
      action: 'gate.override',
      projectId: PROJECT_ID,
      reason: '四字理由',
    })
    assert.equal(invalid.status, 400)
    assert.equal(invalid.body.error.code, 'BAD_INPUT')
  })
})

test('运行记录 summary 使用 not_run 字段时也能算出未执行数', async () => {
  await withStateDir(async () => {
    await writeProject('strict')
    await writeRun('r_20261201T000000_cccc', '2026-12-01T08:00:00.000Z', [], {
      summary: {
        read: 3,
        write: 2,
        blocked: 1,
        passed: 1,
        failed: 2,
        skipped: 1,
        not_run: 2,
        executed: 3,
      },
      results: [],
    })

    const gate = await readGate()
    assert.equal(gate.state, 'blocked')
    const info = gate.apitestSummary
    assert.equal(info.total, 6)
    assert.equal(info.passed, 1)
    assert.equal(info.failed, 2)
    assert.equal(info.skipped, 1)
    assert.equal(info.blocked, 1)
    assert.equal(info.notRun, 2, 'summary.not_run 应映射为 notRun')
    assert.equal(info.executed, 3)
  })
})
