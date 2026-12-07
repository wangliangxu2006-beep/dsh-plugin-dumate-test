// 冒烟测试：不依赖宿主的测试脚手架可用。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { makeTempDir, removeDir, withEnv, withStateDir } from './helpers/env.mjs'
import { createFakeCtx, lastPrompt, pushReply } from './helpers/fake-ctx.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('package.json 声明了 build/test/check 三个脚本', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  assert.equal(typeof pkg.scripts.build, 'string')
  assert.equal(typeof pkg.scripts.test, 'string')
  assert.equal(typeof pkg.scripts.check, 'string')
})

test('临时状态目录可以创建、设置环境变量并清理', async () => {
  const dir = await makeTempDir()
  assert.ok(dir.length > 0)
  await removeDir(dir)
  await withStateDir(async stateDir => {
    assert.equal(process.env.DUMATE_STATE_DIR, stateDir)
  })
  assert.equal(process.env.DUMATE_STATE_DIR, undefined)
  await withEnv({ DUMATE_STATE_DIR: '/tmp/x' }, async () => {
    assert.equal(process.env.DUMATE_STATE_DIR, '/tmp/x')
  })
})

test('fake-ctx 能返回预设模型回复并记录提示词', async () => {
  const ctx = createFakeCtx({ defaultReply: '你好', replies: ['第一条'] })
  const chunks = []
  for await (const chunk of ctx.llm.stream({ provider: 'fake', model: 'fake-1', messages: [{ content: '问候' }] })) {
    chunks.push(chunk)
  }
  assert.equal(chunks.filter(chunk => chunk.type === 'text').map(chunk => chunk.text).join(''), '第一条')
  assert.equal(lastPrompt(ctx), '问候')
  pushReply(ctx, '第二条')
  const texts = []
  for await (const chunk of ctx.llm.stream({ provider: 'fake', model: 'fake-1', messages: [{ content: '再来' }] })) {
    if (chunk.type === 'text') texts.push(chunk.text)
  }
  assert.equal(texts.join(''), '第二条')
  assert.deepEqual(ctx.agentDefaultModel.currentSelection(), { provider: 'fake', model: 'fake-1' })
})
