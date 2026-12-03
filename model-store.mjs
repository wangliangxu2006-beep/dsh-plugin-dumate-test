import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { importDshPackage } from './dsh-resolve.mjs'

export class ModelConfigError extends Error {}

export const HARNESS_DEFAULT_MODEL_ID = '__harness_default__'

// 宿主的流式聚合器按需加载（只在真正调用 Harness 模型时才解析，避免拖慢插件启动）
let dshLlmModule = null
async function getDshLlm() {
  if (!dshLlmModule) dshLlmModule = await importDshPackage('@deepseek-ai/dsh-llm')
  return dshLlmModule
}

/**
 * 通过宿主（DSH）的模型服务调用模型。
 * 与用户自配模型并列存在：harness 条目没有 baseUrl/apiKey，鉴权、配额、重试都由宿主负责。
 */
async function callHarnessModel(modelConfig, prompt, signal, harnessCtx) {
  const llm = harnessCtx?.llm
  if (!llm || typeof llm.stream !== 'function') {
    throw new Error('Harness 模型不可用：当前宿主未挂载模型服务（ctx.llm）。')
  }
  const provider = String(modelConfig.provider || '').trim()
  const model = String(modelConfig.model || '').trim()
  if (!provider || !model) {
    throw new Error('Harness 模型缺少 provider 或 model 标识，请在 DSH 的模型设置中确认。')
  }
  const { BlockAssembler, createUserMessage } = await getDshLlm()
  const assembler = new BlockAssembler()
  const messages = [createUserMessage({ content: [{ type: 'text', text: prompt }] })]
  for await (const chunk of llm.stream({ provider, model, messages, signal })) {
    assembler.push(chunk)
  }
  const finishKind = assembler.finish?.kind
  if (finishKind === 'error') {
    const failure = assembler.finish?.failure
    const err = new Error(`Harness 模型（${modelConfig.name || model}）调用失败：${failure?.message || '未知错误'}`)
    err.providerError = failure
    throw err
  }
  const reply = assembler.blocks().filter(block => block.type === 'text').map(block => block.text).join('\n').trim()
  if (!reply) throw new Error('Harness 模型未返回内容。')
  return {
    reply,
    usage: normalizeUsage(assembler.usage),
    model,
    finishReason: finishKind === 'length' ? 'length' : (finishKind || ''),
  }
}

const fileQueues = new Map()

function withFileLock(filePath, task) {
  const previous = fileQueues.get(filePath) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(task)
  const settled = next.finally(() => {
    if (fileQueues.get(filePath) === settled) fileQueues.delete(filePath)
  })
  fileQueues.set(filePath, settled)
  return next
}

async function readJsonOrDefault(filePath, fallback) {
  try {
    const raw = await readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : fallback
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback
    throw error
  }
}

async function writeJsonAtomic(filePath, value) {
  await mkdir(dirname(filePath), { recursive: true })
  const temporary = join(dirname(filePath), '.dumate-model-' + randomUUID() + '.tmp')
  const payload = JSON.stringify(value, null, 2) + '\n'
  try {
    await writeFile(temporary, payload, { encoding: 'utf8', flag: 'wx' })
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await rename(temporary, filePath)
        return
      } catch (error) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(error?.code) || attempt === 4) throw error
        await new Promise(resolve => setTimeout(resolve, 25 * (attempt + 1)))
      }
    }
  } finally {
    await unlink(temporary).catch(error => {
      if (error?.code !== 'ENOENT') throw error
    })
  }
}

/**
 * 状态目录解析：插件化后由宿主 DSH 通过 DSH_HOME 指定，
 * 未设置时回退到旧的「项目目录/runtime/harness-home」布局（保持向后兼容）。
 */
export function stateHomeDirOf(projectDir) {
  const home = String(process.env.DSH_HOME || '').trim()
  if (home) return home
  return join(projectDir, 'runtime', 'harness-home')
}

export function getModelsFile(projectDir) {
  return join(stateHomeDirOf(projectDir), 'dumate-models.json')
}

export function getUsageFile(projectDir) {
  return join(stateHomeDirOf(projectDir), 'dumate-model-usage.json')
}

export function getSettingsFile(projectDir) {
  return join(stateHomeDirOf(projectDir), 'dumate-workbench-settings.json')
}

const VALID_QUOTA_RESETS = new Set(['none', 'daily', 'monthly'])
function normalizeQuotaReset(v) {
  return VALID_QUOTA_RESETS.has(v) ? v : 'none'
}
function normalizeTokenLimit(v) {
  if (v === '' || v === null || v === undefined) return 0
  const num = Number(v)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.min(10_000_000_000, Math.floor(num))
}

export async function getWorkbenchSettings(projectDir) {
  const data = await readJsonOrDefault(getSettingsFile(projectDir), {
    version: 1,
    concurrency: 6,
    includeHarnessDefault: true,
    harnessDefaultLabel: '',
    crossReview: true,
    harnessTokenLimit: 0,
    harnessQuotaReset: 'none',
  })
  const raw = Number(data?.concurrency)
  const concurrency = Number.isFinite(raw) ? Math.max(1, Math.min(12, Math.floor(raw))) : 6
  const includeHarnessDefault = data?.includeHarnessDefault !== false
  const harnessDefaultLabel = typeof data?.harnessDefaultLabel === 'string' ? data.harnessDefaultLabel.trim().slice(0, 80) : ''
  const crossReview = data?.crossReview !== false
  const harnessTokenLimit = normalizeTokenLimit(data?.harnessTokenLimit)
  const harnessQuotaReset = normalizeQuotaReset(data?.harnessQuotaReset)
  return { concurrency, includeHarnessDefault, harnessDefaultLabel, crossReview, harnessTokenLimit, harnessQuotaReset }
}

export async function saveWorkbenchSettings(projectDir, input = {}) {
  const settingsFile = getSettingsFile(projectDir)
  let saved = null
  await withFileLock(settingsFile, async () => {
    const prev = await getWorkbenchSettings(projectDir)
    let concurrency = prev.concurrency
    if (input.concurrency !== undefined) {
      const raw = Number(input.concurrency)
      if (!Number.isFinite(raw) || raw < 1 || raw > 12) {
        throw new ModelConfigError('并发子智能体数量必须在 1 至 12 之间。')
      }
      concurrency = Math.floor(raw)
    }
    const includeHarnessDefault = input.includeHarnessDefault !== undefined
      ? Boolean(input.includeHarnessDefault)
      : prev.includeHarnessDefault
    const harnessDefaultLabel = typeof input.harnessDefaultLabel === 'string'
      ? input.harnessDefaultLabel.trim().slice(0, 80)
      : prev.harnessDefaultLabel
    const crossReview = input.crossReview !== undefined
      ? Boolean(input.crossReview)
      : prev.crossReview
    const harnessTokenLimit = input.harnessTokenLimit !== undefined
      ? normalizeTokenLimit(input.harnessTokenLimit)
      : prev.harnessTokenLimit
    const harnessQuotaReset = input.harnessQuotaReset !== undefined
      ? normalizeQuotaReset(input.harnessQuotaReset)
      : prev.harnessQuotaReset
    saved = { concurrency, includeHarnessDefault, harnessDefaultLabel, crossReview, harnessTokenLimit, harnessQuotaReset }
    await writeJsonAtomic(settingsFile, { version: 1, ...saved, updatedAt: new Date().toISOString() })
  })
  return saved
}

export function maskApiKey(apiKey) {
  const trimmed = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (!trimmed) return ''
  if (trimmed.length <= 8) return '****' + trimmed.slice(-2)
  return trimmed.slice(0, 4) + '****' + trimmed.slice(-4)
}

export function normalizeBaseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.trim().length > 500) {
    throw new ModelConfigError('请填写有效的 API Base URL（http 或 https）。')
  }
  const trimmed = rawUrl.trim().replace(/\/+$/, '')
  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new ModelConfigError('API Base URL 格式无效，请以 http:// 或 https:// 开头。')
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new ModelConfigError('API Base URL 仅支持 http 或 https 协议。')
  }
  return trimmed
}

export function normalizeChatCompletionsUrl(baseUrl) {
  const clean = normalizeBaseUrl(baseUrl)
  if (/\/chat\/completions$/i.test(clean)) return clean
  return clean + '/chat/completions'
}

function safeNonNegativeInt(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.floor(num)
}

export function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  }
  const promptTokens = safeNonNegativeInt(
    raw.promptTokens ?? raw.prompt_tokens ?? raw.inputTokens ?? raw.input_tokens ?? 0,
  )
  const completionTokens = safeNonNegativeInt(
    raw.completionTokens ?? raw.completion_tokens ?? raw.outputTokens ?? raw.output_tokens ?? 0,
  )
  const reportedTotal = safeNonNegativeInt(raw.totalTokens ?? raw.total_tokens ?? 0)
  const totalTokens = reportedTotal > 0 ? reportedTotal : promptTokens + completionTokens
  return { promptTokens, completionTokens, totalTokens }
}

function emptyUsageEntry() {
  return {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    requestCount: 0,
    lastUsedAt: null,
  }
}

function sanitizeStoredModel(item) {
  if (!item || typeof item !== 'object') return null
  if (typeof item.id !== 'string' || !item.id.trim()) return null
  if (typeof item.name !== 'string' || !item.name.trim()) return null
  if (typeof item.baseUrl !== 'string' || !item.baseUrl.trim()) return null
  if (typeof item.model !== 'string' || !item.model.trim()) return null
  return {
    id: item.id.trim(),
    name: item.name.trim(),
    baseUrl: item.baseUrl.trim().replace(/\/+$/, ''),
    apiKey: typeof item.apiKey === 'string' ? item.apiKey.trim() : '',
    model: item.model.trim(),
    enabled: item.enabled !== false,
    tokenLimit: normalizeTokenLimit(item.tokenLimit),
    quotaReset: normalizeQuotaReset(item.quotaReset),
    createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
  }
}

async function readModelsStore(projectDir) {
  const data = await readJsonOrDefault(getModelsFile(projectDir), { version: 1, activeModelId: '', models: [] })
  const models = Array.isArray(data.models) ? data.models.map(sanitizeStoredModel).filter(Boolean) : []
  const activeModelId = typeof data.activeModelId === 'string' && models.some(m => m.id === data.activeModelId)
    ? data.activeModelId : ''
  return { version: 1, activeModelId, models }
}

async function readUsageStore(projectDir) {
  const data = await readJsonOrDefault(getUsageFile(projectDir), { version: 1, byModelId: {} })
  const byModelId = {}
  if (data.byModelId && typeof data.byModelId === 'object') {
    for (const [id, entry] of Object.entries(data.byModelId)) {
      if (!entry || typeof entry !== 'object') continue
      byModelId[id] = {
        promptTokens: safeNonNegativeInt(entry.promptTokens),
        completionTokens: safeNonNegativeInt(entry.completionTokens),
        totalTokens: safeNonNegativeInt(entry.totalTokens),
        requestCount: safeNonNegativeInt(entry.requestCount),
        lastUsedAt: typeof entry.lastUsedAt === 'string' ? entry.lastUsedAt : null,
        todayDate: typeof entry.todayDate === 'string' ? entry.todayDate : '',
        todayTokens: safeNonNegativeInt(entry.todayTokens),
        monthKey: typeof entry.monthKey === 'string' ? entry.monthKey : '',
        monthTokens: safeNonNegativeInt(entry.monthTokens),
        ...(Number.isFinite(Number(entry.rateLimitRemainingTokens)) && Number(entry.rateLimitRemainingTokens) >= 0
          ? { rateLimitRemainingTokens: Math.floor(Number(entry.rateLimitRemainingTokens)) } : {}),
        ...(typeof entry.provider === 'string' && entry.provider && { provider: entry.provider }),
        ...(typeof entry.model === 'string' && entry.model && { model: entry.model }),
        ...(typeof entry.label === 'string' && entry.label && { label: entry.label }),
      }
    }
  }
  return { version: 1, byModelId }
}

function toClientModel(item, activeModelId, usageMap) {
  const usage = usageMap[item.id] ?? emptyUsageEntry()
  return {
    id: item.id,
    name: item.name,
    baseUrl: item.baseUrl,
    model: item.model,
    hasApiKey: Boolean(item.apiKey),
    apiKeyMasked: maskApiKey(item.apiKey),
    enabled: item.enabled !== false,
    tokenLimit: normalizeTokenLimit(item.tokenLimit),
    quotaReset: normalizeQuotaReset(item.quotaReset),
    active: item.id === activeModelId,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    usage,
  }
}

export async function listCustomModels(projectDir) {
  return await readModelsStore(projectDir)
}

export async function getModelUsageMap(projectDir) {
  const store = await readUsageStore(projectDir)
  return store.byModelId
}

export async function listCustomModelsForClient(projectDir) {
  const [modelsStore, usageStore] = await Promise.all([
    readModelsStore(projectDir),
    readUsageStore(projectDir),
  ])
  const models = modelsStore.models.map(item => toClientModel(item, modelsStore.activeModelId, usageStore.byModelId))
  const activeModel = models.find(item => item.active) ?? null
  const defaultUsage = usageStore.byModelId[HARNESS_DEFAULT_MODEL_ID] ?? emptyUsageEntry()
  return {
    activeModelId: modelsStore.activeModelId,
    activeModel,
    models,
    defaultUsage,
  }
}

export async function getActiveCustomModel(projectDir) {
  const store = await readModelsStore(projectDir)
  if (!store.activeModelId) return null
  return store.models.find(item => item.id === store.activeModelId) ?? null
}

export async function getCustomModelById(projectDir, id) {
  if (typeof id !== 'string' || !id.trim()) return null
  const store = await readModelsStore(projectDir)
  return store.models.find(item => item.id === id.trim()) ?? null
}

export async function saveCustomModel(projectDir, input) {
  if (!input || typeof input !== 'object') throw new ModelConfigError('模型配置参数无效。')
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 80) throw new ModelConfigError('请填写模型显示名称（1 至 80 个字符）。')
  const baseUrl = normalizeBaseUrl(input.baseUrl)
  const model = typeof input.model === 'string' ? input.model.trim() : ''
  if (!model || model.length > 120) throw new ModelConfigError('请填写模型 ID（1 至 120 个字符）。')
  if (input.apiKey !== undefined && (typeof input.apiKey !== 'string' || input.apiKey.length > 500)) {
    throw new ModelConfigError('API Key 格式无效或长度超出限制。')
  }
  const modelsFile = getModelsFile(projectDir)
  let savedId = ''
  await withFileLock(modelsFile, async () => {
    const store = await readModelsStore(projectDir)
    const now = new Date().toISOString()
    const targetId = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : ''
    const existingIndex = targetId ? store.models.findIndex(item => item.id === targetId) : -1
    if (existingIndex >= 0) {
      const existing = store.models[existingIndex]
      const nextApiKey = input.clearApiKey === true
        ? ''
        : (typeof input.apiKey === 'string' && input.apiKey.trim() !== '' ? input.apiKey.trim() : existing.apiKey)
      store.models[existingIndex] = {
        ...existing,
        name,
        baseUrl,
        model,
        apiKey: nextApiKey,
        enabled: input.enabled !== undefined ? Boolean(input.enabled) : existing.enabled !== false,
        tokenLimit: input.tokenLimit !== undefined ? normalizeTokenLimit(input.tokenLimit) : normalizeTokenLimit(existing.tokenLimit),
        quotaReset: input.quotaReset !== undefined ? normalizeQuotaReset(input.quotaReset) : normalizeQuotaReset(existing.quotaReset),
        updatedAt: now,
      }
      savedId = existing.id
    } else {
      savedId = randomUUID()
      store.models.push({
        id: savedId,
        name,
        baseUrl,
        model,
        apiKey: typeof input.apiKey === 'string' ? input.apiKey.trim() : '',
        enabled: input.enabled !== false,
        tokenLimit: normalizeTokenLimit(input.tokenLimit),
        quotaReset: normalizeQuotaReset(input.quotaReset),
        createdAt: now,
        updatedAt: now,
      })
    }
    if (input.active === true) {
      store.activeModelId = savedId
    } else if (input.active === false && store.activeModelId === savedId) {
      store.activeModelId = ''
    }
    await writeJsonAtomic(modelsFile, store)
  })
  const clientState = await listCustomModelsForClient(projectDir)
  return { ...clientState, savedId }
}

export async function setActiveCustomModel(projectDir, id) {
  const modelsFile = getModelsFile(projectDir)
  const targetId = typeof id === 'string' ? id.trim() : ''
  await withFileLock(modelsFile, async () => {
    const store = await readModelsStore(projectDir)
    if (targetId) {
      if (!store.models.some(item => item.id === targetId)) {
        throw new ModelConfigError('找不到要启用的自定义模型配置。')
      }
      store.activeModelId = targetId
    } else {
      store.activeModelId = ''
    }
    await writeJsonAtomic(modelsFile, store)
  })
  return await listCustomModelsForClient(projectDir)
}

export async function deleteCustomModel(projectDir, id) {
  const targetId = typeof id === 'string' ? id.trim() : ''
  if (!targetId) throw new ModelConfigError('请指定要删除的模型配置。')
  const modelsFile = getModelsFile(projectDir)
  const usageFile = getUsageFile(projectDir)
  await withFileLock(modelsFile, async () => {
    const store = await readModelsStore(projectDir)
    const nextModels = store.models.filter(item => item.id !== targetId)
    if (nextModels.length === store.models.length) {
      throw new ModelConfigError('找不到要删除的模型配置。')
    }
    store.models = nextModels
    if (store.activeModelId === targetId) store.activeModelId = ''
    await writeJsonAtomic(modelsFile, store)
  })
  await withFileLock(usageFile, async () => {
    const usageStore = await readUsageStore(projectDir)
    if (Object.hasOwn(usageStore.byModelId, targetId)) {
      delete usageStore.byModelId[targetId]
      await writeJsonAtomic(usageFile, usageStore)
    }
  })
  return await listCustomModelsForClient(projectDir)
}

export async function recordModelUsage(projectDir, modelId, rawUsage, meta = null) {
  const key = typeof modelId === 'string' && modelId.trim() ? modelId.trim() : HARNESS_DEFAULT_MODEL_ID
  const delta = normalizeUsage(rawUsage)
  const usageFile = getUsageFile(projectDir)
  return await withFileLock(usageFile, async () => {
    const store = await readUsageStore(projectDir)
    const prev = store.byModelId[key] ?? emptyUsageEntry()
    const nowIso = new Date().toISOString()
    const todayDate = nowIso.slice(0, 10)
    const monthKey = nowIso.slice(0, 7)
    const todayTokens = (prev.todayDate === todayDate ? safeNonNegativeInt(prev.todayTokens) : 0) + delta.totalTokens
    const monthTokens = (prev.monthKey === monthKey ? safeNonNegativeInt(prev.monthTokens) : 0) + delta.totalTokens
    const next = {
      promptTokens: prev.promptTokens + delta.promptTokens,
      completionTokens: prev.completionTokens + delta.completionTokens,
      totalTokens: prev.totalTokens + delta.totalTokens,
      requestCount: prev.requestCount + 1,
      lastUsedAt: nowIso,
      todayDate,
      todayTokens,
      monthKey,
      monthTokens,
      ...(Number.isFinite(Number(meta?.rateLimitRemainingTokens)) && Number(meta.rateLimitRemainingTokens) >= 0
        ? { rateLimitRemainingTokens: Math.floor(Number(meta.rateLimitRemainingTokens)) }
        : (prev.rateLimitRemainingTokens !== undefined ? { rateLimitRemainingTokens: prev.rateLimitRemainingTokens } : {})),
      ...(meta?.provider || prev.provider ? { provider: meta?.provider || prev.provider } : {}),
      ...(meta?.model || prev.model ? { model: meta?.model || prev.model } : {}),
      ...(meta?.label || prev.label ? { label: meta?.label || prev.label } : {}),
    }
    store.byModelId[key] = next
    await writeJsonAtomic(usageFile, store)
    return next
  })
}

export async function deleteModelUsage(projectDir, modelKey) {
  const key = typeof modelKey === 'string' ? modelKey.trim() : ''
  if (!key) throw new ModelConfigError('请指定要删除的 Token 统计记录。')
  const usageFile = getUsageFile(projectDir)
  await withFileLock(usageFile, async () => {
    const store = await readUsageStore(projectDir)
    if (Object.hasOwn(store.byModelId, key)) {
      delete store.byModelId[key]
      await writeJsonAtomic(usageFile, store)
    }
  })
  return await getModelUsageMap(projectDir)
}

function extractMessageText(choice) {
  const content = choice?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map(part => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : ''))
      .join('\n')
  }
  if (typeof choice?.message?.reasoning_content === 'string') return choice.message.reasoning_content
  if (typeof choice?.text === 'string') return choice.text
  return ''
}

function extractHttpError(status, payload, fallbackText) {
  const rawMessage = payload?.error?.message
    || (typeof payload?.error === 'string' ? payload.error : '')
    || payload?.message
    || fallbackText
    || ''
  const cleaned = String(rawMessage).replace(/\s+/g, ' ').trim().slice(0, 240)
  const guide = '请打开 ⚙ 模型与设置 检查模型配置。'
  if (status === 401 || status === 403) {
    return `鉴权失败（HTTP ${status}）${cleaned ? '：' + cleaned : '，请检查 API Key 是否正确。'}${guide}`
  }
  if (status === 402) {
    return `模型额度不足或账户余额受限（HTTP 402）${cleaned ? '：' + cleaned : ''}。${guide}`
  }
  if (status === 404) {
    return `接口地址或模型不存在（HTTP 404）${cleaned ? '：' + cleaned : '，请检查 Base URL 与 Model ID。'}${guide}`
  }
  if (status === 429) {
    return `请求受限或额度不足（HTTP 429）${cleaned ? '：' + cleaned : ''}。请稍后重试或检查额度，${guide}`
  }
  return `请求失败（HTTP ${status}）${cleaned ? '：' + cleaned : ''}${cleaned ? '。' : ''}${guide}`
}

export async function testModelConnection({ baseUrl, apiKey = '', model, timeoutMs = 12_000, fetchImpl = fetch }) {
  const endpoint = normalizeChatCompletionsUrl(baseUrl)
  const modelId = typeof model === 'string' ? model.trim() : ''
  if (!modelId) throw new ModelConfigError('请先填写模型 ID（Model ID）。')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs)
  const started = performance.now()
  try {
    const headers = { 'Content-Type': 'application/json' }
    const key = typeof apiKey === 'string' ? apiKey.trim() : ''
    if (key) headers.Authorization = 'Bearer ' + key
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: 'user', content: 'Hi, reply OK.' }],
        max_tokens: 8,
        temperature: 0,
        stream: false,
      }),
      signal: controller.signal,
    })
    const latencyMs = Math.max(1, Math.round(performance.now() - started))
    const text = await response.text()
    let data = null
    try { data = JSON.parse(text) } catch {}
    if (!response.ok) {
      return {
        ok: false,
        latencyMs,
        model: modelId,
        reply: '',
        usage: normalizeUsage(null),
        error: extractHttpError(response.status, data, text),
      }
    }
    const choice = data?.choices?.[0]
    const reply = extractMessageText(choice).trim().slice(0, 120)
    return {
      ok: true,
      latencyMs,
      model: data?.model || modelId,
      reply: reply || 'OK',
      usage: normalizeUsage(data?.usage),
      error: '',
    }
  } catch (error) {
    const latencyMs = Math.max(1, Math.round(performance.now() - started))
    const timedOut = controller.signal.aborted || error?.name === 'AbortError'
    const message = timedOut
      ? `连接超时（>${Math.round(timeoutMs / 1000)}s），请检查网络或 Base URL。请打开 ⚙ 模型与设置 检查模型配置。`
      : `无法连接到模型服务：${error?.message || String(error)}。请检查网络与 Base URL，并打开 ⚙ 模型与设置 检查模型配置。`
    return {
      ok: false,
      latencyMs,
      model: modelId,
      reply: '',
      usage: normalizeUsage(null),
      error: message,
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function callCustomModel(modelConfig, prompt, signal, fetchImpl = fetch, options = {}) {
  // 模型池里两类条目并列：用户自配（fetch 直连）与 Harness 宿主模型（走 ctx.llm）。
  if (modelConfig && modelConfig.kind === 'harness') {
    return await callHarnessModel(modelConfig, prompt, signal, options.harnessCtx)
  }
  const endpoint = normalizeChatCompletionsUrl(modelConfig.baseUrl)
  const headers = { 'Content-Type': 'application/json' }
  if (modelConfig.apiKey) headers.Authorization = 'Bearer ' + modelConfig.apiKey
  let response
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: modelConfig.model,
        messages: [{ role: 'user', content: prompt }],
        stream: false,
      }),
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error(`自定义模型（${modelConfig.name || modelConfig.model}）请求失败：${error?.message || String(error)}`)
  }
  const text = await response.text()
  let data = null
  try { data = JSON.parse(text) } catch {}
  if (!response.ok) {
    const err = new Error(`自定义模型（${modelConfig.name || modelConfig.model}）${extractHttpError(response.status, data, text)}`)
    err.status = response.status
    err.providerError = data?.error ?? text
    throw err
  }
  const choice = data?.choices?.[0]
  const reply = extractMessageText(choice)
  const finishReason = choice?.finish_reason || ''
  const usage = normalizeUsage(data?.usage)
  if (finishReason === 'length') {
    throw new Error('模型输出超出长度上限被截断，建议减小单批数量或重试本批。')
  }
  if (!reply || !reply.trim()) {
    throw new Error('模型未返回完整的结构化结果。')
  }
  return {
    reply,
    usage,
    model: data?.model || modelConfig.model,
    finishReason,
  }
}

export async function toggleModelEnabled(projectDir, id, enabled) {
  const targetId = typeof id === 'string' ? id.trim() : ''
  if (!targetId) throw new ModelConfigError('请指定要切换的模型。')
  if (targetId === HARNESS_DEFAULT_MODEL_ID) {
    await saveWorkbenchSettings(projectDir, { includeHarnessDefault: Boolean(enabled) })
    return
  }
  const modelsFile = getModelsFile(projectDir)
  await withFileLock(modelsFile, async () => {
    const store = await readModelsStore(projectDir)
    const found = store.models.find(item => item.id === targetId)
    if (!found) throw new ModelConfigError('找不到指定的模型配置。')
    found.enabled = Boolean(enabled)
    found.updatedAt = new Date().toISOString()
    await writeJsonAtomic(modelsFile, store)
  })
}

export async function smartConfigurePool(projectDir, input = {}) {
  const settingsPatch = {}
  if (input.concurrency !== undefined) settingsPatch.concurrency = input.concurrency
  if (input.harnessDefaultLabel !== undefined) settingsPatch.harnessDefaultLabel = input.harnessDefaultLabel
  if (input.crossReview !== undefined) settingsPatch.crossReview = Boolean(input.crossReview)
  if (input.harnessTokenLimit !== undefined) settingsPatch.harnessTokenLimit = input.harnessTokenLimit
  if (input.harnessQuotaReset !== undefined) settingsPatch.harnessQuotaReset = input.harnessQuotaReset

  const mode = typeof input.mode === 'string' ? input.mode : ''
  const targetId = typeof input.targetId === 'string' ? input.targetId.trim() : ''
  const modelsFile = getModelsFile(projectDir)

  if (mode === 'all') {
    settingsPatch.includeHarnessDefault = true
    await withFileLock(modelsFile, async () => {
      const store = await readModelsStore(projectDir)
      const now = new Date().toISOString()
      for (const m of store.models) {
        m.enabled = true
        m.updatedAt = now
      }
      await writeJsonAtomic(modelsFile, store)
    })
  } else if (mode === 'single' && targetId) {
    settingsPatch.includeHarnessDefault = targetId === HARNESS_DEFAULT_MODEL_ID
    await withFileLock(modelsFile, async () => {
      const store = await readModelsStore(projectDir)
      const now = new Date().toISOString()
      for (const m of store.models) {
        m.enabled = m.id === targetId
        m.updatedAt = now
      }
      await writeJsonAtomic(modelsFile, store)
    })
  } else if (input.includeHarnessDefault !== undefined) {
    settingsPatch.includeHarnessDefault = Boolean(input.includeHarnessDefault)
  }

  if (Object.keys(settingsPatch).length > 0) {
    await saveWorkbenchSettings(projectDir, settingsPatch)
  }
}

export async function getEnabledDispatchPool(projectDir, harnessSelection = null) {
  const [modelsStore, settings] = await Promise.all([
    readModelsStore(projectDir),
    getWorkbenchSettings(projectDir),
  ])
  const pool = []
  const hasHarness = Boolean(harnessSelection?.provider && harnessSelection?.model)
  if (hasHarness && settings.includeHarnessDefault) {
    pool.push({
      kind: 'harness',
      id: HARNESS_DEFAULT_MODEL_ID,
      name: settings.harnessDefaultLabel || harnessSelection.model,
      provider: harnessSelection.provider,
      model: harnessSelection.model,
      usageKey: `${harnessSelection.provider}/${harnessSelection.model}`,
    })
  }
  for (const item of modelsStore.models) {
    if (item.enabled !== false) {
      pool.push({
        kind: 'custom',
        id: item.id,
        name: item.name,
        baseUrl: item.baseUrl,
        apiKey: item.apiKey,
        model: item.model,
        usageKey: item.id,
      })
    }
  }
  // 兜底：若用户取消勾选了全部模型，自动回退到主模型或第一个已配模型，避免无法执行
  if (pool.length === 0) {
    if (hasHarness) {
      pool.push({
        kind: 'harness',
        id: HARNESS_DEFAULT_MODEL_ID,
        name: settings.harnessDefaultLabel || harnessSelection.model,
        provider: harnessSelection.provider,
        model: harnessSelection.model,
        usageKey: `${harnessSelection.provider}/${harnessSelection.model}`,
      })
    } else if (modelsStore.models[0]) {
      const first = modelsStore.models[0]
      pool.push({
        kind: 'custom',
        id: first.id,
        name: first.name,
        baseUrl: first.baseUrl,
        apiKey: first.apiKey,
        model: first.model,
        usageKey: first.id,
      })
    }
  }
  return { pool, settings }
}

const balanceCache = new Map()
const BALANCE_CACHE_TTL_MS = 60_000

async function fetchJsonQuick(url, headers, timeoutMs, fetchImpl) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs)
  try {
    const res = await fetchImpl(url, { method: 'GET', headers, signal: controller.signal })
    if (!res.ok) return null
    const text = await res.text()
    try { return JSON.parse(text) } catch { return null }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function currencySymbol(code) {
  const c = String(code || '').toUpperCase()
  if (c === 'CNY' || c === 'RMB') return '¥'
  if (c === 'USD') return '$'
  return c ? (c + ' ') : ''
}

export async function fetchProviderBalance(
  { baseUrl = '', apiKey = '', model = '' } = {},
  { forceRefresh = false, timeoutMs = 3000, fetchImpl = fetch } = {},
) {
  const key = typeof apiKey === 'string' ? apiKey.trim() : ''
  const rawUrl = typeof baseUrl === 'string' ? baseUrl.trim() : ''
  if (!rawUrl || !key) {
    return { supported: false, source: '', display: '', amount: null, currency: '', checkedAt: new Date().toISOString() }
  }
  let parsedUrl
  try { parsedUrl = new URL(rawUrl) } catch {
    return { supported: false, source: '', display: '', amount: null, currency: '', checkedAt: new Date().toISOString() }
  }
  const cacheKey = `${parsedUrl.origin}|${key.slice(-8)}`
  const cached = balanceCache.get(cacheKey)
  if (!forceRefresh && cached && Date.now() - cached.ts < BALANCE_CACHE_TTL_MS) {
    return cached.value
  }

  const host = parsedUrl.hostname.toLowerCase()
  const origin = parsedUrl.origin
  const authHeaders = { Authorization: 'Bearer ' + key, Accept: 'application/json' }
  const checkedAt = new Date().toISOString()
  let result = { supported: false, source: '', display: '', amount: null, currency: '', checkedAt }

  try {
    if (host.includes('deepseek')) {
      const data = await fetchJsonQuick(`${origin}/user/balance`, authHeaders, timeoutMs, fetchImpl)
      const info = Array.isArray(data?.balance_infos) ? data.balance_infos[0] : null
      if (info && info.total_balance !== undefined) {
        const amt = Number(info.total_balance)
        const cur = String(info.currency || 'CNY').toUpperCase()
        result = {
          supported: true,
          source: 'DeepSeek 官方',
          amount: Number.isFinite(amt) ? amt : null,
          currency: cur,
          display: `${currencySymbol(cur)}${Number.isFinite(amt) ? amt.toFixed(2) : info.total_balance}`,
          checkedAt,
        }
      }
    } else if (host.includes('moonshot')) {
      const data = await fetchJsonQuick(`${origin}/v1/users/me/balance`, authHeaders, timeoutMs, fetchImpl)
      const amt = Number(data?.data?.available_balance)
      if (Number.isFinite(amt)) {
        result = { supported: true, source: 'Moonshot 官方', amount: amt, currency: 'CNY', display: `¥${amt.toFixed(2)}`, checkedAt }
      }
    } else if (host.includes('siliconflow')) {
      const data = await fetchJsonQuick(`${origin}/v1/user/info`, authHeaders, timeoutMs, fetchImpl)
      const amt = Number(data?.data?.totalBalance ?? data?.data?.balance)
      if (Number.isFinite(amt)) {
        result = { supported: true, source: 'SiliconFlow 官方', amount: amt, currency: 'CNY', display: `¥${amt.toFixed(2)}`, checkedAt }
      }
    } else if (host.includes('openrouter.ai')) {
      const data = await fetchJsonQuick(`${origin}/api/v1/credits`, authHeaders, timeoutMs, fetchImpl)
      const total = Number(data?.data?.total_credits)
      const used = Number(data?.data?.total_usage ?? 0)
      if (Number.isFinite(total)) {
        const rem = Math.max(0, total - (Number.isFinite(used) ? used : 0))
        result = { supported: true, source: 'OpenRouter 官方', amount: rem, currency: 'USD', display: `$${rem.toFixed(2)}`, checkedAt }
      }
    } else {
      // 通用 OneAPI / NewAPI / OpenAI 兼容计费中转自动探测
      const sub = await fetchJsonQuick(`${origin}/v1/dashboard/billing/subscription`, authHeaders, Math.min(timeoutMs, 2200), fetchImpl)
      const limitUsd = Number(sub?.hard_limit_usd ?? sub?.system_hard_limit_usd)
      if (Number.isFinite(limitUsd) && limitUsd > 0) {
        const now = new Date()
        const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
        const end = new Date(now.getTime() + 86400_000).toISOString().slice(0, 10)
        const useRes = await fetchJsonQuick(
          `${origin}/v1/dashboard/billing/usage?start_date=${start}&end_date=${end}`,
          authHeaders,
          Math.min(timeoutMs, 2000),
          fetchImpl,
        )
        const usedUsd = Number(useRes?.total_usage ?? 0) / 100
        const rem = Math.max(0, limitUsd - (Number.isFinite(usedUsd) ? usedUsd : 0))
        result = {
          supported: true,
          source: '接口计费余额',
          amount: rem,
          currency: 'USD',
          display: `$${rem.toFixed(2)}`,
          checkedAt,
        }
      }
    }
  } catch {}

  balanceCache.set(cacheKey, { ts: Date.now(), value: result })
  return result
}

export function computeCardQuota({ tokenLimit = 0, quotaReset = 'none', usage = null, balance = null } = {}) {
  const limit = normalizeTokenLimit(tokenLimit)
  const reset = normalizeQuotaReset(quotaReset)
  const u = usage || emptyUsageEntry()
  const nowIso = new Date().toISOString()
  const todayDate = nowIso.slice(0, 10)
  const monthKey = nowIso.slice(0, 7)

  const usedTokens = reset === 'daily'
    ? (u.todayDate === todayDate ? safeNonNegativeInt(u.todayTokens) : 0)
    : reset === 'monthly'
      ? (u.monthKey === monthKey ? safeNonNegativeInt(u.monthTokens) : 0)
      : safeNonNegativeInt(u.totalTokens)

  const remainingTokens = limit > 0 ? Math.max(0, limit - usedTokens) : null
  const remainingPct = limit > 0 ? Math.round((remainingTokens / limit) * 1000) / 10 : null
  const status = limit <= 0
    ? 'unset'
    : remainingPct <= 5
      ? 'low'
      : remainingPct <= 20
        ? 'warn'
        : 'ok'

  return {
    tokenLimit: limit,
    quotaReset: reset,
    usedTokens,
    remainingTokens,
    remainingPct,
    status,
    rateLimitRemainingTokens: Number.isFinite(Number(u.rateLimitRemainingTokens)) ? Number(u.rateLimitRemainingTokens) : null,
    balance: balance || { supported: false, source: '', display: '', amount: null, currency: '', checkedAt: null },
  }
}
