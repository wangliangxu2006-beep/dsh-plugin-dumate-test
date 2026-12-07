// T05 后台任务队列测试：不依赖宿主，只用 Node 内置 test runner。
// 每个测试使用独立的临时状态目录；结束前取消或等待任务，避免悬挂的定时器与写盘。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { AppError } from '../server/errors.mjs'
import { readJson, writeJson } from '../server/store/json-file.mjs'
import { createTaskQueue } from '../server/tasks/queue.mjs'
import { withStateDir } from './helpers/env.mjs'

const PROJECT_ID = 'p_abcdefghij'

/** 收集日志但不往临时目录写日志文件，避免测试结束后还有异步写盘 */
function createLogger() {
  const entries = []
  const record = level => (scope, message, extra) => {
    entries.push({ level, scope, message, extra })
  }
  return {
    entries,
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    err: record('err'),
  }
}

async function waitFor(predicate, description, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await predicate()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`等待超时：${description}`)
    await sleep(5)
  }
}

async function waitForStatus(queue, id, status, timeoutMs = 1500) {
  return await waitFor(async () => {
    const task = await queue.get(id)
    return task && task.status === status ? task : null
  }, `任务 ${id} 进入 ${status}`, timeoutMs)
}

async function waitForDiskStatus(stateDir, id, status, timeoutMs = 1500) {
  const file = join(stateDir, 'tasks', `${id}.json`)
  return await waitFor(async () => {
    const task = await readJson(file, null)
    return task && task.status === status ? task : null
  }, `磁盘任务 ${id} 进入 ${status}`, timeoutMs)
}

test('同一项目连续提交两个任务，第二个得到 TASK_BUSY', async () => {
  await withStateDir(async stateDir => {
    const queue = createTaskQueue({ stateDir, logger: createLogger() })
    let release
    const gate = new Promise(resolve => {
      release = resolve
    })
    const first = await queue.submit({
      projectId: PROJECT_ID,
      kind: 'review.run',
      label: '评审执行 · 18 条用例',
      total: 18,
      run: async () => await gate,
    })
    try {
      await assert.rejects(
        queue.submit({
          projectId: PROJECT_ID,
          kind: 'design.scan',
          label: '页面扫描',
          run: async () => undefined,
        }),
        error => {
          assert.ok(error instanceof AppError, '应抛出 AppError')
          assert.equal(error.code, 'TASK_BUSY')
          assert.match(error.message, /正在运行/)
          assert.match(error.message, /评审执行 · 18 条用例/)
          return true
        },
      )
    } finally {
      await queue.cancel(first.id)
      release()
    }
    await sleep(20)
    assert.equal((await queue.get(first.id)).status, 'cancelled')
  })
})

test('取消运行中任务后状态为 cancelled，run 收到 aborted 信号且不会改回 succeeded', async () => {
  await withStateDir(async stateDir => {
    const queue = createTaskQueue({ stateDir, logger: createLogger() })
    let runEntered = false
    let abortedInRun = false
    let release
    const gate = new Promise(resolve => {
      release = resolve
    })
    const task = await queue.submit({
      projectId: PROJECT_ID,
      kind: 'review.run',
      label: '评审执行 · 2 条用例',
      total: 2,
      run: async ctl => {
        runEntered = true
        ctl.signal.addEventListener('abort', () => {
          abortedInRun = ctl.signal.aborted
        }, { once: true })
        await gate
        return { status: 'succeeded' }
      },
    })
    await waitFor(() => runEntered, 'run 开始执行')

    const cancelled = await queue.cancel(task.id)
    assert.equal(cancelled.status, 'cancelled')
    assert.equal(abortedInRun, true, 'run 应收到 signal.aborted 为 true')
    assert.equal((await queue.get(task.id)).status, 'cancelled')

    release()
    await sleep(20)
    assert.equal((await queue.get(task.id)).status, 'cancelled', 'run 结束后状态不能变回 succeeded')
  })
})

test('取消排队中的任务后状态为 cancelled 且 run 不会开始', async () => {
  await withStateDir(async stateDir => {
    const queue = createTaskQueue({ stateDir, logger: createLogger() })
    let runCalls = 0
    const task = await queue.submit({
      projectId: PROJECT_ID,
      kind: 'design.scan',
      label: '页面扫描',
      run: async () => {
        runCalls += 1
        await sleep(200)
        return undefined
      },
    })
    assert.equal(task.status, 'queued', 'submit 返回时任务应处于排队状态')

    const cancelled = await queue.cancel(task.id)
    assert.equal(cancelled.status, 'cancelled')
    await sleep(30)
    assert.equal(runCalls, 0, '排队中的任务取消后不应开始执行')

    const again = await queue.cancel(task.id)
    assert.equal(again.status, 'cancelled', '终态任务再次取消应原样返回')
  })
})

test('模拟重启后 running 任务变为 interrupted 并调用注册的恢复回调', async () => {
  await withStateDir(async stateDir => {
    const queue1 = createTaskQueue({ stateDir, logger: createLogger() })
    let runEntered = false
    let release
    const gate = new Promise(resolve => {
      release = resolve
    })
    const task = await queue1.submit({
      projectId: PROJECT_ID,
      kind: 'review.run',
      label: '评审执行 · 1 条用例',
      total: 1,
      run: async () => {
        runEntered = true
        await gate
      },
    })
    await waitFor(() => runEntered, 'run 开始执行')

    const queue2 = createTaskQueue({ stateDir, logger: createLogger() })
    const recoveredIds = []
    queue2.registerRecover('review.run', async interruptedTask => {
      recoveredIds.push(interruptedTask.id)
      assert.equal(interruptedTask.status, 'interrupted')
    })

    const interrupted = await queue2.recover()
    assert.equal(interrupted.length, 1)
    assert.equal(interrupted[0].id, task.id)
    assert.equal(interrupted[0].status, 'interrupted')
    assert.ok(interrupted[0].finishedAt, '中断任务应写入结束时间')
    assert.equal((await queue2.get(task.id)).status, 'interrupted')
    assert.deepEqual(recoveredIds, [task.id], '恢复回调应收到被中断的任务')

    const onDisk = await readJson(join(stateDir, 'tasks', `${task.id}.json`), null)
    assert.equal(onDisk.status, 'interrupted', '磁盘上的任务也应标记为已中断')

    await queue1.cancel(task.id)
    release()
    await sleep(20)
  })
})

test('进度与日志可查询，进度写盘按秒节流', async () => {
  await withStateDir(async stateDir => {
    const reasons = []
    const queue = createTaskQueue({
      stateDir,
      logger: createLogger(),
      onPersist: (task, reason) => {
        reasons.push(reason)
      },
    })
    let runEntered = false
    let release
    const gate = new Promise(resolve => {
      release = resolve
    })
    const task = await queue.submit({
      projectId: PROJECT_ID,
      kind: 'review.run',
      label: '评审执行 · 10 条用例',
      total: 10,
      run: async ctl => {
        runEntered = true
        for (let index = 1; index <= 10; index += 1) ctl.progress(index, `C-000${index}`)
        ctl.log('一行')
        await gate
        return undefined
      },
    })
    await waitFor(() => runEntered, 'run 开始执行')

    const snapshot = await queue.get(task.id)
    assert.equal(snapshot.progress.done, 10)
    assert.equal(snapshot.progress.total, 10)
    assert.equal(snapshot.progress.current, 'C-00010')
    assert.equal(snapshot.logTail.length, 1)
    assert.match(snapshot.logTail[0], /^\[\d{2}:\d{2}:\d{2}\] 一行$/)

    await sleep(200)
    const progressWrites = reasons.filter(reason => reason === 'progress').length
    assert.ok(progressWrites <= 2, `200 毫秒内 progress 写盘 ${progressWrites} 次，应不超过 2 次`)

    release()
    const onDisk = await waitForDiskStatus(stateDir, task.id, 'succeeded')
    assert.equal(onDisk.progress.done, 10, '任务进入终态时要强制写完整快照，最后一次进度不能丢')
  })
})

test('logTail 超过 50 行只保留最后 50 行', async () => {
  await withStateDir(async stateDir => {
    const queue = createTaskQueue({ stateDir, logger: createLogger() })
    let runEntered = false
    let release
    const gate = new Promise(resolve => {
      release = resolve
    })
    const task = await queue.submit({
      projectId: PROJECT_ID,
      kind: 'review.run',
      label: '日志行数测试',
      run: async ctl => {
        runEntered = true
        for (let index = 1; index <= 55; index += 1) ctl.log(`第 ${index} 行`)
        await gate
      },
    })
    await waitFor(() => runEntered, 'run 开始执行')

    const snapshot = await queue.get(task.id)
    assert.equal(snapshot.logTail.length, 50)
    assert.ok(snapshot.logTail[0].endsWith('第 6 行'), '应丢掉最旧的 5 行')
    assert.ok(snapshot.logTail[49].endsWith('第 55 行'))

    release()
    const onDisk = await waitForDiskStatus(stateDir, task.id, 'succeeded')
    assert.equal(onDisk.logTail.length, 50)
    assert.ok(onDisk.logTail[49].endsWith('第 55 行'))
  })
})

test('list 按 createdAt 倒序且最多返回 20 个', async () => {
  await withStateDir(async stateDir => {
    for (let index = 1; index <= 21; index += 1) {
      const id = `t_20261206T1015${String(index).padStart(2, '0')}_${index.toString(16).padStart(4, '0')}`
      await writeJson(join(stateDir, 'tasks', `${id}.json`), {
        schemaVersion: 2,
        id,
        projectId: PROJECT_ID,
        kind: 'design.scan',
        label: `扫描任务 ${index}`,
        status: 'succeeded',
        progress: { done: 0, total: 0, current: '' },
        createdAt: new Date(Date.UTC(2026, 11, 6, 10, 15, index)).toISOString(),
        startedAt: '',
        finishedAt: '',
        resultRef: '',
        error: null,
        logTail: [],
      })
    }
    const queue = createTaskQueue({ stateDir, logger: createLogger() })
    await queue.ready()

    const listed = await queue.list(PROJECT_ID)
    assert.equal(listed.length, 20)
    assert.equal(listed[0].label, '扫描任务 21', '最新的任务应排在第一位')
    assert.equal(listed.some(task => task.label === '扫描任务 1'), false, '最旧的任务应被截掉')
    for (let index = 1; index < listed.length; index += 1) {
      assert.ok(listed[index - 1].createdAt >= listed[index].createdAt, 'list 应按 createdAt 倒序')
    }
    assert.equal((await queue.list()).length, 20, '不传 projectId 也返回最近 20 个')
  })
})

test('runtime.install 全局任务与项目任务互不排斥', async () => {
  await withStateDir(async stateDir => {
    const queue = createTaskQueue({ stateDir, logger: createLogger() })
    let projectRunEntered = false
    let installRunEntered = false
    let releaseProject
    let releaseInstall
    const projectGate = new Promise(resolve => {
      releaseProject = resolve
    })
    const installGate = new Promise(resolve => {
      releaseInstall = resolve
    })

    const projectTask = await queue.submit({
      projectId: PROJECT_ID,
      kind: 'review.run',
      label: '评审执行',
      run: async () => {
        projectRunEntered = true
        await projectGate
      },
    })
    await waitFor(() => projectRunEntered, '项目任务开始执行')

    const installTask = await queue.submit({
      projectId: '',
      kind: 'runtime.install',
      label: '安装运行环境',
      run: async () => {
        installRunEntered = true
        await installGate
      },
    })
    assert.equal(installTask.kind, 'runtime.install')
    assert.equal(installTask.projectId, '')
    await waitFor(() => installRunEntered, '全局任务开始执行')
    assert.equal((await queue.get(projectTask.id)).status, 'running')
    assert.equal((await queue.get(installTask.id)).status, 'running')

    await assert.rejects(
      queue.submit({
        projectId: '',
        kind: 'runtime.install',
        label: '再次安装运行环境',
        run: async () => undefined,
      }),
      error => error instanceof AppError && error.code === 'TASK_BUSY',
    )

    await queue.cancel(projectTask.id)
    await queue.cancel(installTask.id)
    releaseProject()
    releaseInstall()
    await sleep(20)
  })
})

test('任务失败记录错误码，返回 partial 时状态为 partial', async () => {
  await withStateDir(async stateDir => {
    const queue = createTaskQueue({ stateDir, logger: createLogger() })

    const failedTask = await queue.submit({
      projectId: PROJECT_ID,
      kind: 'apitest.run',
      label: '接口测试',
      run: async () => {
        throw new AppError('INTERNAL', '炸了', '')
      },
    })
    const failed = await waitForDiskStatus(stateDir, failedTask.id, 'failed')
    assert.deepEqual(failed.error, { code: 'INTERNAL', message: '炸了' })
    assert.ok(failed.finishedAt)

    const partialTask = await queue.submit({
      projectId: PROJECT_ID,
      kind: 'design.generate',
      label: '生成用例',
      run: async () => ({ status: 'partial', resultRef: 'design/cases.json' }),
    })
    const partial = await waitForDiskStatus(stateDir, partialTask.id, 'partial')
    assert.equal(partial.error, null)
    assert.equal(partial.resultRef, 'design/cases.json')

    const internalTask = await queue.submit({
      projectId: PROJECT_ID,
      kind: 'design.scan',
      label: '页面扫描',
      run: async () => {
        throw new Error('普通错误')
      },
    })
    const internal = await waitForDiskStatus(stateDir, internalTask.id, 'failed')
    assert.equal(internal.error.code, 'INTERNAL')
    assert.match(internal.error.message, /普通错误/)
  })
})
