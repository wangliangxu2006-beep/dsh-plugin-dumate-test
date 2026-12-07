// T14 模型池、调用、用量与上限测试：全部用 Node 内置能力 + fake-ctx，不依赖宿主。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'

import { createConfirmStore } from '../server/confirm.mjs'
import { callCustomModel, parseJsonReply, testModelConnection } from '../server/models/call.mjs'
import { saveCustomModel } from '../server/models/custom.mjs'
import { call as poolCall, cards } from '../server/models/pool.mjs'
import {
  pruneUsage,
  readUsage,
  recordUsage,
  usageFile,
  usageFor,
} from '../server/models/usage.mjs'
import { createRouter } from '../server/router.mjs'
import { readJson, updateJson, writeJson } from '../server/store/json-file.mjs'
import { getSecret } from '../server/store/secrets.mjs'
import { mergeSettings, readSettings, settingsFile } from '../server/store/settings.mjs'
import { createFakeCtx } from './helpers/fake-ctx.mjs'
import { withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'
const ROUTING_TASKS = ['case_fast', 'case_deep', 'review_steps', 'diagnose']

async function callAction(router, body) {
  const request = new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await router.handle(request)
  return { status: response.status, body: await response.json() }
}

async function makeModel(name, options = {}) {
  return await saveCustomModel({
    name,
    baseUrl: options.baseUrl ?? `https://${name}.example.com/v1`,
    model: options.model ?? `${name}-model`,
    apiKey: options.apiKey,
    limit: options.limit,
  })
}

function tokenReply(promptTokens = 100, completionTokens = 20) {
  return {
    reply: '模型回复',
    usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
  }
}

test('用量上限：超限的模型被跳过改用备选，全部超限时抛 LIMIT_REACHED', async () => {
  await withStateDir(async () => {
    const modelA = await makeModel('模型A', { limit: { tokens: 100, reset: 'none' } })
    const modelB = await makeModel('模型B', { limit: { tokens: 100, reset: 'none' } })
    await mergeSettings({ models: { routing: { case_fast: { primary: modelA.id, fallback: modelB.id } } } })

    const calls = []
    const callModel = async ({ id }) => {
      calls.push(id)
      return tokenReply()
    }

    const first = await poolCall('case_fast', '生成用例', { callModel })
    assert.equal(first.modelId, modelA.id)
    assert.equal(first.usage.totalTokens, 120)

    const second = await poolCall('case_fast', '生成用例', { callModel })
    assert.equal(second.modelId, modelB.id, '第一个模型超限后必须改用备选模型')
    assert.deepEqual(calls, [modelA.id, modelB.id])

    await assert.rejects(
      () => poolCall('case_fast', '生成用例', { callModel }),
      error => error?.code === 'LIMIT_REACHED',
    )
  })
})

test('用量按设置的时区记账：UTC 2026-12-06T17:00Z 记到 2026-12-07', async () => {
  await withStateDir(async () => {
    await mergeSettings({ timezone: 'Asia/Shanghai' })
    const key = 'host:provider/model'
    const now = new Date('2026-12-06T17:00:00Z')
    await recordUsage(key, { label: '宿主模型 · model', promptTokens: 10, completionTokens: 5, ok: true }, { now })

    const file = await readUsage()
    assert.deepEqual(Object.keys(file.byModel[key].daily), ['2026-12-07'])
    assert.equal(file.byModel[key].monthly['2026-12'].prompt, 10)
    const info = await usageFor(key, { now })
    assert.equal(info.today, 15)
    assert.equal(info.daily['2026-12-07'].requests, 1)
  })
})

test('401 错误不重试，直接换下一个模型', async () => {
  await withStateDir(async () => {
    const modelA = await makeModel('模型A')
    const modelB = await makeModel('模型B')
    await mergeSettings({ models: { routing: { case_fast: { primary: modelA.id, fallback: modelB.id } } } })

    const calls = []
    const callModel = async ({ id }) => {
      calls.push(id)
      if (id === modelA.id) {
        const error = new Error('鉴权失败')
        error.status = 401
        error.code = 'AUTH'
        throw error
      }
      return tokenReply(10, 5)
    }

    const result = await poolCall('case_fast', '生成用例', { callModel, retryDelayMs: 0 })
    assert.equal(result.modelId, modelB.id)
    assert.deepEqual(calls, [modelA.id, modelB.id], '401 不允许重试同一个模型')
  })
})

test('429 错误先重试 1 次，重试成功就不再换模型', async () => {
  await withStateDir(async () => {
    const modelA = await makeModel('模型A')
    const modelB = await makeModel('模型B')
    await mergeSettings({ models: { routing: { case_fast: { primary: modelA.id, fallback: modelB.id } } } })

    const calls = []
    let attempts = 0
    const callModel = async ({ id }) => {
      calls.push(id)
      attempts += 1
      if (attempts === 1) {
        const error = new Error('频率限制')
        error.status = 429
        error.code = 'RATE_LIMIT'
        throw error
      }
      return tokenReply(10, 5)
    }

    const result = await poolCall('case_fast', '生成用例', { callModel, retryDelayMs: 0 })
    assert.equal(result.modelId, modelA.id)
    assert.deepEqual(calls, [modelA.id, modelA.id], '429 应该在同一模型上重试一次')
  })
})

test('阶段路由只保留 4 个 key，旧设置里的多余 key 会被裁掉并写回', async () => {
  await withStateDir(async () => {
    await writeJson(settingsFile(), {
      schemaVersion: 2,
      models: {
        routing: {
          case_fast: { primary: 'host', fallback: '' },
          case_deep: { primary: 'host', fallback: '' },
          review_steps: { primary: 'host', fallback: '' },
          diagnose: { primary: 'host', fallback: '' },
          legacy_stage: { primary: 'host', fallback: '' },
        },
      },
    })
    const result = await cards({ ctx: createFakeCtx() })
    assert.deepEqual(Object.keys(result.routing).sort(), [...ROUTING_TASKS].sort())
    assert.equal(result.routing.legacy_stage, undefined)
    assert.deepEqual(result.routingTasks, ROUTING_TASKS)

    const saved = await readJson(settingsFile(), null, {})
    assert.equal(saved.models.routing.legacy_stage, undefined, '多余的路由 key 必须被写回清除')
    assert.equal(Object.keys(saved.models.routing).length, 4)
  })
})

test('parseJsonReply 由 call.mjs 导出且行为不变', () => {
  const fenced = parseJsonReply('以下是生成结果：\n```json\n[{"title":"打开订单列表页面","priority":"P1"}]\n```\n请查收。')
  assert.deepEqual(fenced, [{ title: '打开订单列表页面', priority: 'P1' }])
  const trailingComma = parseJsonReply('[{"title":"查询订单",},]')
  assert.deepEqual(trailingComma, [{ title: '查询订单' }])
  assert.throws(() => parseJsonReply('这不是 JSON'), /不是可解析的用例数据/)
})

test('用量统计：成功失败都计 requests，daily/monthly/total 同步，pruneUsage 清掉过期分桶', async () => {
  await withStateDir(async () => {
    await mergeSettings({ timezone: 'Asia/Shanghai' })
    const key = 'custom:mdl_abc123'
    const now = new Date('2026-12-07T04:00:00Z')
    await recordUsage(key, { label: '模型', promptTokens: 10, completionTokens: 5, ok: true }, { now })
    await recordUsage(key, { label: '模型', promptTokens: 20, completionTokens: 10, ok: true }, { now })
    await recordUsage(key, { label: '模型', promptTokens: 0, completionTokens: 0, ok: false }, { now })

    const file = await readUsage()
    const entry = file.byModel[key]
    assert.equal(entry.total.requests, 3)
    assert.equal(entry.total.prompt, 30)
    assert.equal(entry.total.completion, 15)
    assert.equal(entry.daily['2026-12-07'].requests, 3)
    assert.equal(entry.monthly['2026-12'].requests, 3)

    const info = await usageFor(key, { now })
    assert.equal(info.requests, 3)
    assert.equal(info.today, 45)
    assert.equal(info.month, 45)
    assert.equal(info.total, 45)

    // 塞入 63 天前与 25 个月前各一条，验证清理只删过期分桶。
    await updateJson(usageFile(), null, current => {
      current.byModel[key].daily['2026-10-05'] = { prompt: 1, completion: 3, requests: 4 }
      current.byModel[key].monthly['2024-11'] = { prompt: 7, completion: 9, requests: 1 }
      return current
    })
    const pruned = await pruneUsage(now)
    assert.ok(pruned.removedDaily >= 1)
    assert.ok(pruned.removedMonthly >= 1)

    const after = await readUsage()
    assert.equal(after.byModel[key].daily['2026-10-05'], undefined)
    assert.equal(after.byModel[key].monthly['2024-11'], undefined)
    assert.ok(after.byModel[key].daily['2026-12-07'])
  })
})

test('models.list 卡片不带明文 Key，limit.reached 计算正确；settings.update 改 always 必须确认', async () => {
  await withStateDir(async () => {
    const apiKey = 'sk-test-1234567890'
    const model = await makeModel('模型A', { apiKey, limit: { tokens: 100, reset: 'none' } })
    await recordUsage(`custom:${model.id}`, { label: '模型A', promptTokens: 100, completionTokens: 20, ok: true })

    const fake = createFakeCtx()
    const result = await cards({ ctx: fake })
    const card = result.custom.find(item => item.id === model.id)
    assert.ok(card, '自配模型必须有卡片')
    assert.equal(card.apiKeyMasked, 'sk-t****7890')
    assert.notEqual(card.apiKeyMasked, apiKey)
    assert.equal(card.limit.used, 120)
    assert.equal(card.limit.remaining, 0)
    assert.equal(card.limit.reached, true)
    assert.equal(result.host.name, '宿主模型 · fake-1')
    assert.equal(result.host.apiKeyMasked, '')

    const confirm = createConfirmStore()
    const router = createRouter({ confirm, ctx: fake })
    const denied = await callAction(router, {
      action: 'settings.update',
      safety: { allowWriteRequests: 'always' },
    })
    assert.equal(denied.status, 428)
    assert.equal(denied.body.error.code, 'CONFIRM_REQUIRED')
    assert.notEqual((await readSettings()).safety.allowWriteRequests, 'always')

    const token = confirm.issue({ action: 'settings.update', payload: { safety: { allowWriteRequests: 'always' } } })
    const allowed = await callAction(router, {
      action: 'settings.update',
      safety: { allowWriteRequests: 'always' },
      confirmToken: token,
    })
    assert.equal(allowed.status, 200)
    assert.equal(allowed.body.ok, true)
    assert.equal(allowed.body.data.safety.allowWriteRequests, 'always')
    assert.equal((await readSettings()).safety.allowWriteRequests, 'always')
  })
})

test('并发信号量：concurrency=2 时同时进行的模型请求峰值不超过 2', async () => {
  await withStateDir(async () => {
    const models = []
    for (const index of [1, 2, 3, 4]) {
      models.push(await makeModel(`模型${index}`))
    }
    const routing = {}
    for (let index = 0; index < ROUTING_TASKS.length; index += 1) {
      routing[ROUTING_TASKS[index]] = { primary: models[index].id, fallback: '' }
    }
    await mergeSettings({ models: { concurrency: 2, routing } })

    let active = 0
    let peak = 0
    const callModel = async () => {
      active += 1
      peak = Math.max(peak, active)
      await sleep(30)
      active -= 1
      return tokenReply(1, 1)
    }

    await Promise.all(ROUTING_TASKS.map(task => poolCall(task, '生成用例', { callModel })))
    assert.ok(peak <= 2, `并发峰值应不超过 2，实际 ${peak}`)
    assert.ok(peak >= 1, '至少有一次请求被执行')
  })
})

test('models.updateCustom 保存后 models.json 不含 API Key 明文', async () => {
  await withStateDir(async dir => {
    const apiKey = 'sk-router-abcdef123456'
    const confirm = createConfirmStore()
    const router = createRouter({ confirm, ctx: createFakeCtx() })
    const result = await callAction(router, {
      action: 'models.updateCustom',
      op: 'save',
      name: '路由保存模型',
      baseUrl: 'https://api.example.com/v1',
      model: 'example-chat',
      apiKey,
      limit: { tokens: 500, reset: 'monthly' },
    })
    assert.equal(result.status, 200)
    assert.equal(result.body.ok, true)
    const card = result.body.data.custom.find(item => item.name === '路由保存模型')
    assert.ok(card)
    assert.match(card.id, /^mdl_[a-z0-9]{6}$/)
    assert.equal(card.limit.tokens, 500)
    assert.equal(card.limit.reset, 'monthly')

    const text = await readFile(join(dir, 'models.json'), 'utf8')
    assert.equal(text.includes(apiKey), false, 'models.json 不允许出现 API Key 明文')
    assert.equal(text.includes('apiKey'), false, 'models.json 不允许出现 apiKey 字段')
    const payload = JSON.parse(text)
    assert.equal(payload.schemaVersion, 2)
    assert.equal(await getSecret(`model:${card.id}:apiKey`), apiKey, 'Key 必须存进加密凭据')
  })
})

test('callCustomModel 用注入的 fetch 读取回复与用量，401 转成可读的鉴权提示', async () => {
  await withStateDir(async () => {
    const model = await makeModel('调用模型', {
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-call-test-123456',
    })
    const prompts = []
    const okFetch = async (url, init) => {
      assert.equal(url, 'https://api.example.com/v1/chat/completions')
      assert.equal(init.headers.Authorization, 'Bearer sk-call-test-123456')
      assert.equal(init.headers['Content-Type'], 'application/json')
      const body = JSON.parse(init.body)
      assert.equal(body.stream, false)
      assert.equal(body.messages[0].role, 'user')
      prompts.push(body.messages[0].content)
      return new Response(JSON.stringify({
        model: 'example-returned',
        choices: [{ message: { content: '回复内容' } }],
        usage: { prompt_tokens: 7, completion_tokens: 3 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }

    const result = await callCustomModel(model, '你好', { fetchImpl: okFetch })
    assert.equal(result.reply, '回复内容')
    assert.equal(prompts[0], '你好')
    assert.deepEqual(result.usage, { promptTokens: 7, completionTokens: 3, totalTokens: 10 })
    assert.equal(result.model, 'example-returned')

    const authFetch = async () => new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 })
    await assert.rejects(
      () => callCustomModel(model, '你好', { fetchImpl: authFetch }),
      error => error.code === 'AUTH' && /鉴权失败/.test(error.message),
    )

    const tested = await testModelConnection({ id: model.id, fetchImpl: okFetch })
    assert.equal(tested.ok, true)
    assert.equal(tested.reply, '回复内容')

    const noKeyModel = await makeModel('无Key模型')
    await assert.rejects(
      () => callCustomModel(noKeyModel, '你好', { fetchImpl: okFetch }),
      /没有保存 API Key/,
    )
  })
})
