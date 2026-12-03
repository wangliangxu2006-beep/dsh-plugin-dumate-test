import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { createWorkbench } from './host.mjs'
import {
  callCustomModel,
  deleteCustomModel,
  getActiveCustomModel,
  getModelsFile,
  getUsageFile,
  listCustomModelsForClient,
  normalizeChatCompletionsUrl,
  recordModelUsage,
  saveCustomModel,
} from './model-store.mjs'

test('custom model config persists across restarts, masks API keys, and tests connection', async () => {
  const runtime = (() => { const r = resolve(dirname(fileURLToPath(import.meta.url)), '../../runtime'); return existsSync(r) ? r : tmpdir(); })()
  const project = await mkdtemp(join(runtime, 'workbench-models-check-'))
  try {
    const calls = []
    const mockFetch = async (url, init) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) })
      if (init.headers.Authorization === 'Bearer sk-bad-key') {
        return new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 })
      }
      return new Response(JSON.stringify({
        model: 'LongCat-Flash-Chat',
        choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
      }), { status: 200 })
    }
    const open = () => createWorkbench(project, { list: () => [] }, undefined, () => {}, undefined, { fetchImpl: mockFetch })
    const url = 'http://127.0.0.1/api/dumate-workbench'
    const post = (app, body) => app(new Request(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }))

    // Save LongCat custom model
    const savedRes = await post(open(), {
      action: 'saveCustomModel',
      name: '龙猫 LongCat-Flash',
      baseUrl: 'https://api.longcat.chat/openai/v1/',
      apiKey: 'sk-longcat-secret-9876',
      model: 'LongCat-Flash-Chat',
      active: true,
    })
    assert.equal(savedRes.status, 200)
    const saved = await savedRes.json()
    assert.equal(saved.models.length, 1)
    assert.equal(saved.activeModelId, saved.savedId)
    assert.equal(saved.activeModel.name, '龙猫 LongCat-Flash')
    assert.equal(saved.activeModel.baseUrl, 'https://api.longcat.chat/openai/v1')
    assert.equal(saved.activeModel.hasApiKey, true)
    assert.equal(saved.activeModel.apiKeyMasked, 'sk-l****9876')
    assert.equal(saved.activeModel.apiKey, undefined)

    // Edit display name without resending apiKey -> keeps existing secret
    const editedRes = await post(open(), {
      action: 'saveCustomModel',
      id: saved.savedId,
      name: '龙猫主模型',
      baseUrl: 'https://api.longcat.chat/openai/v1',
      model: 'LongCat-Flash-Chat',
      apiKey: '',
      active: true,
    })
    assert.equal(editedRes.status, 200)
    const activeInternal = await getActiveCustomModel(project)
    assert.equal(activeInternal.name, '龙猫主模型')
    assert.equal(activeInternal.apiKey, 'sk-longcat-secret-9876')

    // Test connection using saved id (server resolves stored apiKey)
    const testOkRes = await post(open(), { action: 'testModelConnection', id: saved.savedId })
    assert.equal(testOkRes.status, 200)
    const testOk = await testOkRes.json()
    assert.equal(testOk.ok, true)
    assert.equal(testOk.model, 'LongCat-Flash-Chat')
    assert.equal(testOk.reply, 'OK')
    assert.ok(testOk.latencyMs >= 1)
    assert.equal(calls.at(-1).url, 'https://api.longcat.chat/openai/v1/chat/completions')
    assert.equal(calls.at(-1).headers.Authorization, 'Bearer sk-longcat-secret-9876')

    // Test connection with invalid key
    const testBadRes = await post(open(), {
      action: 'testModelConnection',
      baseUrl: 'https://api.longcat.chat/openai/v1',
      apiKey: 'sk-bad-key',
      model: 'LongCat-Flash-Chat',
    })
    assert.equal(testBadRes.status, 200)
    const testBad = await testBadRes.json()
    assert.equal(testBad.ok, false)
    assert.match(testBad.error, /鉴权失败/)

    // Re-read on fresh GET (simulates restart)
    const reloaded = await (await open()(new Request(url + '?customModels=1'))).json()
    assert.equal(reloaded.activeModel.name, '龙猫主模型')
    assert.equal(reloaded.activeModel.apiKey, undefined)

    // Verify file paths under runtime/harness-home/
    const rawModels = JSON.parse(await readFile(getModelsFile(project), 'utf8'))
    assert.equal(rawModels.models.length, 1)
  } finally {
    await rm(project, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 })
  }
})

test('token usage persists across concurrent writes and job clears, deleted only when model card is deleted', async () => {
  const runtime = (() => { const r = resolve(dirname(fileURLToPath(import.meta.url)), '../../runtime'); return existsSync(r) ? r : tmpdir(); })()
  const project = await mkdtemp(join(runtime, 'workbench-usage-check-'))
  try {
    const m1 = await saveCustomModel(project, {
      name: '龙猫 LongCat',
      baseUrl: 'https://api.longcat.chat/openai/v1',
      apiKey: 'sk-111122223333',
      model: 'LongCat-Flash-Chat',
      active: true,
    })
    const m2 = await saveCustomModel(project, {
      name: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-444455556666',
      model: 'deepseek-chat',
      active: false,
    })

    // 20 concurrent token usage increments must not lose updates
    await Promise.all(Array.from({ length: 20 }, (_, i) => recordModelUsage(project, m1.savedId, {
      promptTokens: 100 + i,
      completionTokens: 50,
      totalTokens: 150 + i,
    })))
    await recordModelUsage(project, m2.savedId, {
      prompt_tokens: 500,
      completion_tokens: 200,
    })

    const beforeClear = await listCustomModelsForClient(project)
    const u1 = beforeClear.models.find(m => m.id === m1.savedId).usage
    const u2 = beforeClear.models.find(m => m.id === m2.savedId).usage
    assert.equal(u1.requestCount, 20)
    assert.equal(u1.promptTokens, 20 * 100 + (19 * 20) / 2)
    assert.equal(u1.completionTokens, 1000)
    assert.equal(u1.totalTokens, 20 * 150 + (19 * 20) / 2)
    assert.equal(u2.requestCount, 1)
    assert.equal(u2.totalTokens, 700)

    // Clearing all case runs must NOT delete token usage or models
    const app = createWorkbench(project, { list: () => [] })
    const clearRes = await app(new Request('http://127.0.0.1/api/dumate-workbench', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'clearAllCaseRuns' }),
    }))
    assert.equal(clearRes.status, 200)
    const afterClear = await listCustomModelsForClient(project)
    assert.equal(afterClear.models.find(m => m.id === m1.savedId).usage.totalTokens, u1.totalTokens)
    assert.equal(afterClear.models.find(m => m.id === m2.savedId).usage.totalTokens, 700)

    // Deleting m1 deletes ONLY m1's usage; m2's usage remains intact
    const afterDelete = await deleteCustomModel(project, m1.savedId)
    assert.equal(afterDelete.models.length, 1)
    assert.equal(afterDelete.activeModelId, '')
    assert.equal(afterDelete.models[0].id, m2.savedId)
    assert.equal(afterDelete.models[0].usage.totalTokens, 700)

    const rawUsage = JSON.parse(await readFile(getUsageFile(project), 'utf8'))
    assert.equal(Object.hasOwn(rawUsage.byModelId, m1.savedId), false)
    assert.equal(rawUsage.byModelId[m2.savedId].totalTokens, 700)
  } finally {
    await rm(project, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 })
  }
})

test('callCustomModel propagates HTTP status and normalizes chat completions URL', async () => {
  assert.equal(normalizeChatCompletionsUrl('https://api.longcat.chat/openai/v1/'), 'https://api.longcat.chat/openai/v1/chat/completions')
  assert.equal(normalizeChatCompletionsUrl('https://api.longcat.chat/openai/v1/chat/completions'), 'https://api.longcat.chat/openai/v1/chat/completions')

  const modelConfig = {
    id: 'm1',
    name: '龙猫',
    baseUrl: 'https://api.longcat.chat/openai/v1',
    apiKey: 'sk-test',
    model: 'LongCat-Flash-Chat',
  }
  await assert.rejects(
    () => callCustomModel(modelConfig, 'hello', new AbortController().signal, async () =>
      new Response(JSON.stringify({ error: { message: 'Rate limit reached' } }), { status: 429 })),
    err => err.status === 429 && /429/.test(err.message) && /Rate limit reached/.test(err.message),
  )

  const ok = await callCustomModel(modelConfig, 'hello', new AbortController().signal, async () =>
    new Response(JSON.stringify({
      model: 'LongCat-Flash-Chat',
      choices: [{ message: { content: '{"cases":[]}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 },
    }), { status: 200 }))
  assert.equal(ok.reply, '{"cases":[]}')
  assert.deepEqual(ok.usage, { promptTokens: 120, completionTokens: 45, totalTokens: 165 })
})
