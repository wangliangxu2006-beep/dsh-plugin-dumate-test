// T15 余额查询测试：全部用 Node 内置能力 + fake-ctx，不依赖宿主。
// 重点：未授权不读宿主 Key、域名后缀精确匹配、授权失效、缓存、各服务商取值、Key 不落日志。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { createConfirmStore } from '../server/confirm.mjs'
import {
  BALANCE_TTL_MS,
  customBalance,
  detectProvider,
  grantHostBalance,
  hostBalance,
  queryBalance,
  resetBalanceCache,
} from '../server/models/balance.mjs'
import { saveCustomModel } from '../server/models/custom.mjs'
import { createRouter } from '../server/router.mjs'
import { readSettings } from '../server/store/settings.mjs'
import { createFakeCtx } from './helpers/fake-ctx.mjs'
import { withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'

async function callAction(router, body) {
  const request = new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await router.handle(request)
  return { status: response.status, body: await response.json() }
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** 记录每次请求的 fetch 替身；handler 可对 url 做断言。 */
function countingFetch(handler) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init })
    return await handler(String(url), init)
  }
  fetchImpl.calls = calls
  return fetchImpl
}

function deepseekPayload(amount = '12.30', currency = 'CNY') {
  return { balance_infos: [{ total_balance: amount, currency }] }
}

test('未授权时不读取宿主 Key：models.list 与 models.balance 都返回 need_consent', async () => {
  await withStateDir(async () => {
    resetBalanceCache()
    const fake = createFakeCtx({ selection: { provider: 'deepseek', model: 'deepseek-chat' } })
    const fetchImpl = countingFetch(() => jsonResponse(deepseekPayload()))
    const router = createRouter({ ctx: fake, fetchImpl })

    const list = await callAction(router, { action: 'models.list' })
    assert.equal(list.status, 200)
    assert.equal(list.body.data.host.balance.state, 'need_consent')

    const balance = await callAction(router, { action: 'models.balance', id: 'host' })
    assert.equal(balance.status, 200)
    assert.equal(balance.body.data.state, 'need_consent')

    assert.equal(fake.__fake.state.providerConfigReads, 0, '未授权时不得读取宿主 provider 配置')
    assert.equal(fetchImpl.calls.length, 0, '未授权时不得发起网络请求')
  })
})

test('服务商识别按域名后缀精确匹配，伪域名与相似域名不被识别', () => {
  assert.equal(detectProvider('https://api.deepseek.com.evil.com'), null)
  assert.equal(detectProvider('https://api.deepseek.com.cn'), null)
  assert.equal(detectProvider('https://not-a-url'), null)
  assert.equal(detectProvider('https://api.deepseek.com').id, 'deepseek')
  assert.equal(detectProvider('https://api.deepseek.com/v1').id, 'deepseek')
  assert.equal(detectProvider('https://api.moonshot.cn').id, 'moonshot')
  assert.equal(detectProvider('https://api.moonshot.ai').id, 'moonshot')
  assert.equal(detectProvider('https://api.siliconflow.cn').id, 'siliconflow')
  assert.equal(detectProvider('https://api.siliconflow.com').id, 'siliconflow')
  assert.equal(detectProvider('https://openrouter.ai').id, 'openrouter')
})

test('授权后用宿主内存中的 Key 查询余额，并记录 endpoint 与授权时间', async () => {
  await withStateDir(async () => {
    resetBalanceCache()
    const fake = createFakeCtx({
      selection: { provider: 'deepseek', model: 'deepseek-chat' },
      providerConfig: { baseUrl: 'https://api.deepseek.com', apiKey: 'sk-test' },
    })
    const now = new Date('2026-12-07T09:00:00Z')
    const fetchImpl = countingFetch((url, init) => {
      assert.equal(url, 'https://api.deepseek.com/user/balance')
      assert.equal(init.headers.Authorization, 'Bearer sk-test')
      return jsonResponse(deepseekPayload())
    })

    const result = await grantHostBalance({ grant: true, ctx: fake, fetchImpl, now })
    assert.equal(result.granted, true)
    assert.equal(result.balance.state, 'ok')
    assert.equal(result.balance.display, '¥12.30')
    assert.equal(result.balance.source, 'DeepSeek 官方接口')
    assert.equal(result.balance.checkedAt, now.toISOString())

    const settings = await readSettings()
    assert.equal(settings.models.hostBalanceConsent.granted, true)
    assert.equal(settings.models.hostBalanceConsent.endpoint, 'https://api.deepseek.com/user/balance')
    assert.equal(settings.models.hostBalanceConsent.grantedAt, now.toISOString())
    assert.equal(fake.__fake.state.providerConfigReads, 1, '一次授权只读取一次宿主配置')

    // 10 分钟内的第二次查询直接读缓存，不再发请求。
    const cached = await hostBalance({ ctx: fake, fetchImpl, now: new Date(now.getTime() + 5 * 60 * 1000) })
    assert.equal(cached.state, 'ok')
    assert.equal(cached.display, '¥12.30')
    assert.equal(fetchImpl.calls.length, 1)
  })
})

test('宿主 baseURL 变化后授权自动失效，且不再发起余额请求', async () => {
  await withStateDir(async () => {
    resetBalanceCache()
    const providerConfig = { baseUrl: 'https://api.deepseek.com', apiKey: 'sk-test' }
    const fake = createFakeCtx({
      selection: { provider: 'deepseek', model: 'deepseek-chat' },
      providerConfig,
    })
    const fetchImpl = countingFetch(() => jsonResponse(deepseekPayload()))
    await grantHostBalance({ grant: true, ctx: fake, fetchImpl })
    assert.equal(fetchImpl.calls.length, 1)

    providerConfig.baseUrl = 'https://api.moonshot.cn'
    const balance = await hostBalance({ ctx: fake, fetchImpl })
    assert.equal(balance.state, 'need_consent')
    assert.equal(fetchImpl.calls.length, 1, '授权失效后不得发起余额请求')
  })
})

test('自配模型用自身 Key 查询，10 分钟缓存，过期或 refresh 才重新请求', async () => {
  await withStateDir(async () => {
    resetBalanceCache()
    const model = await saveCustomModel({
      name: '余额模型',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      apiKey: 'sk-test',
    })
    const fetchImpl = countingFetch(() => jsonResponse(deepseekPayload('3.40')))
    const startedAt = new Date('2026-12-07T10:00:00Z')

    const first = await customBalance({ id: model.id, fetchImpl, now: startedAt })
    assert.equal(first.state, 'ok')
    assert.equal(first.display, '¥3.40')
    assert.equal(fetchImpl.calls.length, 1)

    const cached = await customBalance({
      id: model.id,
      fetchImpl,
      now: new Date(startedAt.getTime() + 5 * 60 * 1000),
    })
    assert.equal(cached.state, 'ok')
    assert.equal(fetchImpl.calls.length, 1, '缓存有效期内不得重复请求')

    const expired = await customBalance({
      id: model.id,
      fetchImpl,
      now: new Date(startedAt.getTime() + BALANCE_TTL_MS + 1000),
    })
    assert.equal(expired.state, 'ok')
    assert.equal(fetchImpl.calls.length, 2, '缓存过期后必须重新请求')

    const forced = await customBalance({
      id: model.id,
      refresh: true,
      fetchImpl,
      now: new Date(startedAt.getTime() + BALANCE_TTL_MS + 2000),
    })
    assert.equal(forced.state, 'ok')
    assert.equal(fetchImpl.calls.length, 3, 'refresh 必须强制重新请求')
  })
})

test('Moonshot、SiliconFlow、OpenRouter 按各自接口取值，未知服务商走通用探测', async () => {
  await withStateDir(async () => {
    resetBalanceCache()
    const cases = [
      {
        label: 'Moonshot',
        baseUrl: 'https://api.moonshot.cn',
        url: 'https://api.moonshot.cn/v1/users/me/balance',
        payload: { data: { available_balance: 8.5 } },
        display: '¥8.50',
        source: 'Moonshot 官方接口',
      },
      {
        label: 'SiliconFlow',
        baseUrl: 'https://api.siliconflow.cn',
        url: 'https://api.siliconflow.cn/v1/user/info',
        payload: { data: { totalBalance: 3.2 } },
        display: '¥3.20',
        source: 'SiliconFlow 官方接口',
      },
      {
        label: 'OpenRouter',
        baseUrl: 'https://openrouter.ai',
        url: 'https://openrouter.ai/api/v1/credits',
        payload: { data: { total_credits: 10, total_usage: 5.8 } },
        display: '$4.20',
        source: 'OpenRouter 官方接口',
      },
    ]

    for (const item of cases) {
      const fetchImpl = countingFetch(url => {
        assert.equal(url, item.url)
        return jsonResponse(item.payload)
      })
      const balance = await queryBalance({
        id: 'test',
        baseUrl: item.baseUrl,
        apiKey: 'sk-test',
        modelId: `model-${item.label}`,
        fetchImpl,
      })
      assert.equal(balance.state, 'ok', item.label)
      assert.equal(balance.display, item.display, item.label)
      assert.equal(balance.source, item.source, item.label)
    }

    // 未知服务商：先查 subscription，成功后再查 usage（旧逻辑，usage 单位为 0.01 美元）。
    const genericFetch = countingFetch(url => {
      if (url.includes('/v1/dashboard/billing/subscription')) {
        return jsonResponse({ hard_limit_usd: 20 })
      }
      assert.match(url, /\/v1\/dashboard\/billing\/usage\?start_date=\d{4}-\d{2}-\d{2}&end_date=\d{4}-\d{2}-\d{2}$/)
      return jsonResponse({ total_usage: 500 })
    })
    const generic = await queryBalance({
      id: 'test',
      baseUrl: 'https://api.example.com',
      apiKey: 'sk-test',
      modelId: 'model-generic',
      fetchImpl: genericFetch,
    })
    assert.equal(generic.state, 'ok')
    assert.equal(generic.display, '$15.00')
    assert.equal(generic.source, '接口计费余额')

    // 通用计费探测失败：unsupported，不显示任何金额。
    const unsupported = await queryBalance({
      id: 'test',
      baseUrl: 'https://api.example.org',
      apiKey: 'sk-test',
      modelId: 'model-unsupported',
      fetchImpl: countingFetch(() => jsonResponse({}, 404)),
    })
    assert.equal(unsupported.state, 'unsupported')
    assert.equal(unsupported.display, '该服务商不支持查询余额')
  })
})

test('余额响应与日志都不出现明文 Key', async () => {
  await withStateDir(async dir => {
    resetBalanceCache()
    const apiKey = 'sk-test'
    const model = await saveCustomModel({
      name: '日志模型',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      apiKey,
    })
    const failingFetch = async () => {
      throw new Error('模拟网络错误')
    }

    const balance = await customBalance({ id: model.id, fetchImpl: failingFetch })
    assert.equal(balance.state, 'error')
    assert.equal(JSON.stringify(balance).includes(apiKey), false, '返回体不得出现明文 Key')

    const fake = createFakeCtx()
    const list = await callAction(createRouter({ ctx: fake, fetchImpl: failingFetch }), { action: 'models.list' })
    assert.equal(JSON.stringify(list.body).includes(apiKey), false, 'models.list 不得出现明文 Key')

    const logsDir = join(dir, 'logs')
    let files = []
    try {
      files = await readdir(logsDir)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    let text = ''
    for (const file of files) text += await readFile(join(logsDir, file), 'utf8')
    assert.equal(text.length > 0, true, '查询失败必须留下日志（R3）')
    assert.equal(text.includes(apiKey), false, '日志不得出现明文 Key')
    assert.equal(text.includes(`Bearer ${apiKey}`), false, '日志不得出现 Authorization 头')
  })
})

test('取消授权立即生效：宿主余额回到 need_consent 且不读取宿主配置', async () => {
  await withStateDir(async () => {
    resetBalanceCache()
    const fake = createFakeCtx({
      selection: { provider: 'deepseek', model: 'deepseek-chat' },
      providerConfig: { baseUrl: 'https://api.deepseek.com', apiKey: 'sk-test' },
    })
    const fetchImpl = countingFetch(() => jsonResponse(deepseekPayload()))
    await grantHostBalance({ grant: true, ctx: fake, fetchImpl })
    assert.equal(fetchImpl.calls.length, 1)

    const router = createRouter({ ctx: fake, fetchImpl })
    const revoked = await callAction(router, { action: 'models.hostBalanceConsent', grant: false })
    assert.equal(revoked.status, 200)
    assert.equal(revoked.body.data.granted, false)

    const settings = await readSettings()
    assert.equal(settings.models.hostBalanceConsent.granted, false)
    assert.equal(settings.models.hostBalanceConsent.grantedAt, '')
    assert.equal(settings.models.hostBalanceConsent.endpoint, '')

    fake.__fake.state.providerConfigReads = 0
    const list = await callAction(router, { action: 'models.list' })
    assert.equal(list.body.data.host.balance.state, 'need_consent')
    const balance = await callAction(router, { action: 'models.balance', id: 'host' })
    assert.equal(balance.body.data.state, 'need_consent')
    assert.equal(fake.__fake.state.providerConfigReads, 0, '取消授权后不得读取宿主配置')
    assert.equal(fetchImpl.calls.length, 1, '取消授权后不得再发请求')
  })
})

test('宿主余额授权必须消费确认令牌，预览返回服务商与余额地址', async () => {
  await withStateDir(async () => {
    resetBalanceCache()
    const fake = createFakeCtx({
      selection: { provider: 'deepseek', model: 'deepseek-chat' },
      providerConfig: { baseUrl: 'https://api.deepseek.com', apiKey: 'sk-test' },
    })
    const fetchImpl = countingFetch(() => jsonResponse(deepseekPayload()))
    const confirm = createConfirmStore()
    const router = createRouter({ confirm, ctx: fake, fetchImpl })

    const denied = await callAction(router, { action: 'models.hostBalanceConsent', grant: true })
    assert.equal(denied.status, 428)
    assert.equal(denied.body.error.code, 'CONFIRM_REQUIRED')
    assert.equal(fetchImpl.calls.length, 0)

    const preview = await callAction(router, { action: 'models.hostBalanceConsentPreview' })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.data.provider, 'DeepSeek')
    assert.equal(preview.body.data.endpoint, 'https://api.deepseek.com/user/balance')
    assert.equal(typeof preview.body.data.confirmToken, 'string')
    assert.ok(preview.body.data.confirmToken.length > 0)

    const allowed = await callAction(router, {
      action: 'models.hostBalanceConsent',
      grant: true,
      confirmToken: preview.body.data.confirmToken,
    })
    assert.equal(allowed.status, 200)
    assert.equal(allowed.body.data.granted, true)
    assert.equal(allowed.body.data.balance.state, 'ok')
    assert.equal(allowed.body.data.balance.display, '¥12.30')
  })
})
