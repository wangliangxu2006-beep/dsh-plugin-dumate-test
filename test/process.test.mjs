// T04 子进程封装测试：只依赖 Node 内置模块，不需要宿主，也不需要本机 Python。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { pythonArgv, run } from '../server/process.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

async function fileSize(file) {
  try {
    const info = await stat(file)
    return info.size
  } catch (error) {
    if (error && error.code === 'ENOENT') return 0
    throw error
  }
}

test('run 能取回 stdout、stderr 与退出码', async () => {
  const result = await run(process.execPath, ['-e', "console.log('ok');console.error('bad')"])
  assert.equal(result.code, 0)
  assert.match(result.stdout, /ok/)
  assert.match(result.stderr, /bad/)
  assert.equal(result.timedOut, false)
  assert.equal(result.cancelled, false)
})

test('超时后父进程与子进程都被结束', async () => {
  const dir = await makeTempDir('zhice-process-')
  try {
    const heartbeat = join(dir, 'heartbeat.txt')
    await writeFile(join(dir, 'child.mjs'), [
      "import { appendFileSync } from 'node:fs'",
      "import { join } from 'node:path'",
      "const heartbeat = join(import.meta.dirname, 'heartbeat.txt')",
      "appendFileSync(heartbeat, 'x\\n')",
      "setInterval(() => appendFileSync(heartbeat, 'x\\n'), 100)",
      '',
    ].join('\n'))
    await writeFile(join(dir, 'slow-parent.mjs'), [
      "import { spawn } from 'node:child_process'",
      "import { join } from 'node:path'",
      "spawn(process.execPath, [join(import.meta.dirname, 'child.mjs')], { stdio: 'ignore' })",
      'setInterval(() => {}, 1000)',
      '',
    ].join('\n'))

    await withStateDir(async () => {
      const result = await run(process.execPath, [join(dir, 'slow-parent.mjs')], { timeoutMs: 800 })
      assert.equal(result.timedOut, true)
      await delay(800)
      const before = await fileSize(heartbeat)
      assert.ok(before > 0, '子进程应已写入心跳文件')
      await delay(600)
      const after = await fileSize(heartbeat)
      assert.equal(after, before, '超时结束整棵进程树后，心跳文件不应继续增长')
    })
  } finally {
    await removeDir(dir)
  }
})

test('取消信号会结束进程并标记 cancelled', async () => {
  await withStateDir(async () => {
    const controller = new AbortController()
    const pending = run(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      signal: controller.signal,
    })
    setTimeout(() => controller.abort(), 100)
    const result = await pending
    assert.equal(result.cancelled, true)
  })
})

test('输出超过 maxOutputBytes 时截断且不崩溃', async () => {
  const result = await run(
    process.execPath,
    ['-e', "process.stdout.write('x'.repeat(1024 * 1024))"],
    { maxOutputBytes: 1024 },
  )
  assert.equal(result.code, 0)
  assert.equal(result.truncated, true)
  assert.ok(result.stdout.length <= 1024, 'stdout 长度应受上限约束')
})

test('命令不存在时抛出可读的中文错误', async () => {
  await assert.rejects(
    run('zhice-command-that-does-not-exist', []),
    error => /无法启动命令/.test(error.message),
  )
})

test('pythonArgv 固定带上隔离模式与 UTF-8 参数', () => {
  assert.deepEqual(
    pythonArgv('/tmp/recorder.py', ['--case', 'C-1']),
    ['-I', '-X', 'utf8', '/tmp/recorder.py', '--case', 'C-1'],
  )
})
