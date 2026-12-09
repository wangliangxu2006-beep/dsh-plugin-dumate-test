// 模型调用层（T07 草稿 + T14 扩展）：自配模型走 fetch，宿主模型走 ctx.llm。
// 约束：本文件不在模块顶层 import 宿主包；只有真正调用宿主模型时才动态加载 @deepseek-ai/dsh-llm，
// 加载失败改用本文件内置的流式装配器（测试环境与未安装宿主运行时的情况），不会让插件启动失败。
import { importDshPackage } from '../../dsh-resolve.mjs'
import { log as defaultLog } from '../log.mjs'
import { getSecret } from '../store/secrets.mjs'
import { customKeyName, getCustomModel, normalizeChatCompletionsUrl } from './custom.mjs'

const PROBE_TIMEOUT_MS = 30_000
const PROBE_PROMPT = '请仅回复 OK'
/** 自配模型单次请求超时：60 秒。 */
// 自配模型的单次调用上限：生成一批用例的输出经常超过 1 分钟，60 秒会把正常请求判成超时。
export const MODEL_TIMEOUT_MS = 180_000
const TEST_TIMEOUT_MS = 15_000
const MAX_REPLY_LENGTH = 120
const MAX_ERROR_BODY = 240

const AUTH_MESSAGE = '模型服务鉴权失败，请检查「设置 → 模型」中的 API Key 与模型权限。'
const RATE_MESSAGE = '模型请求触发频率限制，请稍后重试。'
const QUOTA_MESSAGE = '模型服务的余额或额度不足，请检查账号余额后重试。'
const NETWORK_MESSAGE = '连接模型服务失败，请检查网络或 Base URL。'
const DEFAULT_MESSAGE = '模型请求失败，请检查「设置 → 模型」。'

const NETWORK_CODES = new Set([
  'TIMEOUT', 'NETWORK', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET',
])

function safeInt(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.floor(num)
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

/** 生成带错误码的调用错误；friendly=true 表示 message 已经可以直接给用户看。 */
function modelError(message, fields = {}) {
  const error = new Error(message)
  error.friendly = true
  if (fields.code) error.code = fields.code
  if (Number.isFinite(fields.status)) error.status = fields.status
  if (fields.usage) error.usage = fields.usage
  if (fields.providerError !== undefined) error.providerError = fields.providerError
  if (fields.cause) error.cause = fields.cause
  return error
}

function isAbortError(error) {
  return Boolean(error) && (error.name === 'AbortError' || error.name === 'TimeoutError' || error.code === 'ABORT_ERR')
}

function parseJsonPayload(text) {
  if (typeof text !== 'string' || !text.trim()) return null
  try {
    return JSON.parse(text)
  } catch (error) {
    // 服务商的错误响应体不一定是 JSON；这里按“没有结构化信息”处理，错误分类仍按 HTTP 状态。
    return null
  }
}

/** 取服务商错误响应里的可读说明，供日志与排查使用；不直接展示给用户。 */
function providerMessageOf(payload, text) {
  const fromError = payload?.error?.message ?? (typeof payload?.error === 'string' ? payload.error : '')
  const raw = fromError || payload?.message || text || ''
  return String(raw).replace(/\s+/g, ' ').trim().slice(0, MAX_ERROR_BODY)
}

/** 取 choices[0] 的回复文本，兼容字符串与分段内容。 */
function extractMessageText(choice) {
  const content = choice?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map(part => (typeof part === 'string' ? part : (typeof part?.text === 'string' ? part.text : '')))
      .join('\n')
  }
  if (typeof choice?.message?.reasoning_content === 'string') return choice.message.reasoning_content
  if (typeof choice?.text === 'string') return choice.text
  return ''
}

function codeForStatus(status) {
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 402) return 'QUOTA'
  if (status === 404) return 'NOT_FOUND'
  if (status === 429) return 'RATE_LIMIT'
  if (status >= 500) return 'SERVER'
  return 'HTTP'
}

/** 把宿主或服务商返回的用量字段归一化成统一结构。 */
export function normalizeTokenUsage(raw) {
  if (!raw || typeof raw !== 'object') {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  }
  const hasDisjointInput = raw.inputTokens !== undefined && raw.promptTokens === undefined && raw.prompt_tokens === undefined
  const promptTokens = hasDisjointInput
    ? safeInt(raw.inputTokens) + safeInt(raw.cacheReadTokens) + safeInt(raw.cacheWriteTokens)
    : safeInt(raw.promptTokens ?? raw.prompt_tokens ?? raw.inputTokens ?? raw.input_tokens ?? 0)
  const completionTokens = safeInt(
    raw.completionTokens ?? raw.completion_tokens ?? raw.outputTokens ?? raw.output_tokens ?? 0,
  )
  const reportedTotal = safeInt(raw.totalTokens ?? raw.total_tokens ?? 0)
  const totalTokens = reportedTotal > 0 ? reportedTotal : promptTokens + completionTokens
  return { promptTokens, completionTokens, totalTokens }
}

/** 把模型服务错误转成中文提示；具体原因由调用方决定是否附加。 */
export function friendlyModelErrorMessage(error) {
  const rawStatus = error?.status ?? error?.failure?.status
  const status = Number(rawStatus ?? 0)
  const code = String(error?.code ?? error?.failure?.code ?? '').toUpperCase()
  if (status === 401 || status === 403 || code === 'AUTH') return AUTH_MESSAGE
  if (status === 429 || code === 'RATE_LIMIT') return RATE_MESSAGE
  if (status === 402 || code === 'QUOTA' || code === 'INSUFFICIENT_BALANCE' || code === 'BALANCE') {
    return QUOTA_MESSAGE
  }
  if (status >= 500 && status < 600) return `模型服务暂时不可用（HTTP ${status}），请稍后重试。`
  if (NETWORK_CODES.has(code) || isAbortError(error) || rawStatus === 0) return NETWORK_MESSAGE
  return DEFAULT_MESSAGE
}

// 兼容 T07 的导出名；实现只有一份。
export function friendlyFailureMessage(error) {
  return friendlyModelErrorMessage(error)
}

/** 错误分类，供模型池决定“换模型”还是“重试一次”。 */
export function classifyModelError(error) {
  const status = Number(error?.status ?? error?.failure?.status ?? 0)
  const code = String(error?.code ?? error?.failure?.code ?? '').toUpperCase()
  if (code === 'CANCELLED') return 'CANCELLED'
  if (status === 401 || status === 403 || code === 'AUTH') return 'AUTH'
  if (status === 402 || code === 'QUOTA') return 'QUOTA'
  if (status === 404 || code === 'NOT_FOUND') return 'NOT_FOUND'
  if (status === 429 || code === 'RATE_LIMIT') return 'RATE_LIMIT'
  if (status >= 500 && status < 600) return 'SERVER'
  if (code === 'TIMEOUT') return 'TIMEOUT'
  if (NETWORK_CODES.has(code) || isAbortError(error)) return 'NETWORK'
  return 'UNKNOWN'
}

function readFallbackSelection(ctx) {
  if (!ctx?.agentDefaultModel || typeof ctx.agentDefaultModel.currentSelection !== 'function') return {}
  const selection = ctx.agentDefaultModel.currentSelection()
  return selection && typeof selection === 'object' ? selection : {}
}

function resolveHarnessTarget(ctx, target) {
  const source = target && typeof target === 'object' ? target : {}
  const fallback = readFallbackSelection(ctx)
  const provider = typeof source.provider === 'string' && source.provider.trim()
    ? source.provider.trim()
    : String(fallback.provider || '').trim()
  const model = typeof source.model === 'string' && source.model.trim()
    ? source.model.trim()
    : String(fallback.model || '').trim()
  return { provider, model }
}

async function loadLlmSupport() {
  try {
    return await importDshPackage('@deepseek-ai/dsh-llm')
  } catch (error) {
    await defaultLog.debug('models', '宿主模型运行时不可用，改用内置流式装配器。', { error: describeError(error) })
    return null
  }
}

/**
 * 内置最小装配器：只在宿主包加载失败时使用，兼容 test/helpers/fake-ctx.mjs 的块形状。
 * 真实宿主始终走 @deepseek-ai/dsh-llm 的 BlockAssembler。
 */
function createFallbackAssembler() {
  const textBlocks = []
  let usage = null
  let finish = null
  return {
    push(chunk) {
      if (!chunk || typeof chunk !== 'object') return
      if (chunk.type === 'text' && typeof chunk.text === 'string') {
        textBlocks.push({ type: 'text', text: chunk.text })
        return
      }
      if (chunk.type === 'usage') {
        usage = chunk.usage ?? null
        return
      }
      if (chunk.type === 'finish') finish = chunk
    },
    blocks() {
      return textBlocks
    },
    get usage() {
      return usage
    },
    get finish() {
      return finish
    },
  }
}

/**
 * 调用自配模型（OpenAI 兼容的 Chat Completions）。
 * 返回 { reply, usage, model }；没有保存 Key、HTTP 失败、超时都会抛出带 code 的错误。
 */
export async function callCustomModel(model, prompt, options = {}) {
  const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : fetch
  const id = typeof model?.id === 'string' ? model.id.trim() : ''
  if (!id) throw modelError('自配模型缺少标识，无法调用。', { code: 'BAD_CONFIG' })
  if (typeof prompt !== 'string' || !prompt.trim()) throw modelError('模型请求缺少提示词。', { code: 'BAD_INPUT' })
  const endpoint = normalizeChatCompletionsUrl(model.baseUrl)
  const apiKey = await getSecret(customKeyName(id))
  if (!apiKey) {
    throw modelError('这个自配模型没有保存 API Key。请先在「设置 → 模型」里填写。', { code: 'AUTH' })
  }

  const timeoutSignal = AbortSignal.timeout(MODEL_TIMEOUT_MS)
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal
  let response
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: model.model,
        messages: [{ role: 'user', content: prompt }],
        stream: false,
      }),
      signal,
    })
  } catch (error) {
    if (options.signal?.aborted) throw modelError('模型请求已取消。', { code: 'CANCELLED', cause: error })
    if (timeoutSignal.aborted) throw modelError(`模型响应超时（超过 ${Math.round(MODEL_TIMEOUT_MS / 1000)} 秒）。可以稍后重试，或换一个更快的模型。`, { code: 'TIMEOUT', cause: error })
    throw modelError(NETWORK_MESSAGE, { code: 'NETWORK', cause: error })
  }

  let text = ''
  try {
    text = await response.text()
  } catch (error) {
    if (options.signal?.aborted) throw modelError('模型请求已取消。', { code: 'CANCELLED', cause: error })
    throw modelError(NETWORK_MESSAGE, { code: 'NETWORK', cause: error })
  }
  const payload = parseJsonPayload(text)
  if (!response.ok) {
    const code = codeForStatus(response.status)
    const detail = providerMessageOf(payload, text)
    throw modelError(friendlyModelErrorMessage({ status: response.status, code }), {
      status: response.status,
      code,
      providerError: detail || payload,
    })
  }

  const reply = extractMessageText(payload?.choices?.[0])
  if (!reply.trim()) {
    throw modelError('模型没有返回内容，请稍后重试或更换模型。', { code: 'EMPTY' })
  }
  const reportedModel = typeof payload?.model === 'string' && payload.model ? payload.model : model.model
  return { reply, usage: normalizeTokenUsage(payload?.usage), model: reportedModel }
}

/**
 * 调用宿主模型，流式收集回复。
 * target 为 { provider, model }，缺省用 ctx.agentDefaultModel.currentSelection()。
 * 返回 { reply, usage, model }；失败的错误带 code，宿主模型出错时附上已产生的 usage。
 */
export async function callHarnessModel(ctx, target, prompt, options = {}) {
  const llm = ctx?.llm
  if (!llm || typeof llm.stream !== 'function') {
    throw modelError('当前环境没有可用的宿主模型运行时。', { code: 'MODEL_UNAVAILABLE' })
  }
  if (typeof prompt !== 'string' || !prompt.trim()) throw modelError('模型请求缺少提示词。', { code: 'BAD_INPUT' })
  const selection = resolveHarnessTarget(ctx, target)
  if (!selection.provider || !selection.model) {
    throw modelError('宿主还没有选择默认模型，请先在宿主里选择默认模型。', { code: 'MODEL_UNAVAILABLE' })
  }

  const support = await loadLlmSupport()
  const assembler = support?.BlockAssembler ? new support.BlockAssembler() : createFallbackAssembler()
  const content = [{ type: 'text', text: prompt }]
  const messages = typeof support?.createUserMessage === 'function'
    ? [support.createUserMessage({ content })]
    : [{ role: 'user', content }]

  try {
    for await (const chunk of llm.stream({
      provider: selection.provider,
      model: selection.model,
      messages,
      signal: options.signal,
    })) {
      assembler.push(chunk)
    }
  } catch (error) {
    if (options.signal?.aborted || isAbortError(error)) {
      throw modelError('模型请求已取消。', { code: 'CANCELLED', cause: error, usage: normalizeTokenUsage(assembler.usage) })
    }
    throw modelError(NETWORK_MESSAGE, { code: 'NETWORK', cause: error })
  }

  const usage = normalizeTokenUsage(assembler.usage)
  const finishKind = String(assembler.finish?.kind || '')
  if (finishKind === 'error') {
    throw modelError(friendlyModelErrorMessage({ failure: assembler.finish?.failure }), {
      usage,
      providerError: assembler.finish?.failure,
    })
  }
  if (finishKind === 'max-tokens' || finishKind === 'length') {
    throw modelError(`模型输出超长（${finishKind}），请缩短提示词或减少单次生成数量。`, {
      code: 'OUTPUT_TOO_LONG',
      usage,
    })
  }
  const reply = assembler.blocks()
    .filter(block => block?.type === 'text')
    .map(block => String(block.text ?? ''))
    .join('\n')
    .trim()
  if (!reply) {
    const message = finishKind && finishKind !== 'stop'
      ? `模型调用没有正常结束（${finishKind}），请稍后重试。`
      : '模型没有返回内容，请稍后重试或更换模型。'
    throw modelError(message, { code: 'EMPTY', usage })
  }
  return { reply, usage, model: selection.model }
}

/**
 * 用宿主默认模型发一条最小请求，检查鉴权、地址与网络是否可用。
 * 返回 { ok, provider, model, latencyMs, usage, reply?, error? }，不抛错。
 */
export async function probeHarnessModel(ctx, target = {}) {
  const emptyUsage = normalizeTokenUsage(null)
  const targetProvider = typeof target?.provider === 'string' ? target.provider.trim() : ''
  const targetModel = typeof target?.model === 'string' ? target.model.trim() : ''
  const selection = resolveHarnessTarget(ctx, {})
  const provider = targetProvider || selection.provider
  const model = targetModel || selection.model
  if (!provider || !model) {
    return {
      ok: false,
      provider,
      model,
      latencyMs: 0,
      usage: emptyUsage,
      error: '当前尚未选择默认模型或未提供模型标识，请先在上方「设置 → 模型」中配置并启用模型。',
    }
  }
  if (!ctx?.llm || typeof ctx.llm.stream !== 'function') {
    return {
      ok: false,
      provider,
      model,
      latencyMs: 0,
      usage: emptyUsage,
      error: '当前环境无法加载宿主模型运行时。',
    }
  }

  const startedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const result = await callHarnessModel(ctx, { provider, model }, PROBE_PROMPT, { signal: controller.signal })
    return {
      ok: true,
      provider,
      model,
      latencyMs: Date.now() - startedAt,
      usage: result.usage,
      reply: result.reply.slice(0, MAX_REPLY_LENGTH) || 'OK',
    }
  } catch (error) {
    return {
      ok: false,
      provider,
      model,
      latencyMs: Date.now() - startedAt,
      usage: emptyUsage,
      error: controller.signal.aborted
        ? '连接测试超时（超过 30 秒），请检查网络或 API 地址。'
        : (error?.friendly ? error.message : friendlyModelErrorMessage(error)),
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 测试一个模型是否可用：id 为 'host' 时走宿主模型，否则按自配模型 ID 调用。
 * 任何异常都转成 { ok: false, error }，不向调用方抛错。
 */
export async function testModelConnection({ id, ctx, fetchImpl } = {}, options = {}) {
  const targetId = typeof id === 'string' ? id.trim() : ''
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? Math.floor(options.timeoutMs)
    : TEST_TIMEOUT_MS
  const startedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    if (!targetId) throw modelError('请选择要测试的模型。', { code: 'BAD_INPUT' })
    let result
    if (targetId === 'host') {
      if (!ctx) throw modelError('当前环境没有可用的宿主模型运行时。', { code: 'MODEL_UNAVAILABLE' })
      result = await callHarnessModel(ctx, null, PROBE_PROMPT, { signal: controller.signal })
    } else {
      const model = await getCustomModel(targetId)
      if (!model) throw modelError('找不到这个自配模型。', { code: 'NOT_FOUND' })
      result = await callCustomModel(model, PROBE_PROMPT, { signal: controller.signal, fetchImpl })
    }
    return {
      ok: true,
      latencyMs: Math.max(1, Date.now() - startedAt),
      reply: String(result?.reply ?? '').slice(0, MAX_REPLY_LENGTH),
      error: '',
    }
  } catch (error) {
    return {
      ok: false,
      latencyMs: Math.max(1, Date.now() - startedAt),
      reply: '',
      error: controller.signal.aborted
        ? '连接测试超时，请检查网络或 API 地址。'
        : (error?.friendly ? error.message : friendlyModelErrorMessage(error)),
    }
  } finally {
    clearTimeout(timer)
  }
}

// ---------------------------------------------------------------------------
// 模型回复解析：从 design/case-gen.mjs 移入，保持单一实现（T14）。
// ---------------------------------------------------------------------------

function tryParseJson(text) {
  try {
    return JSON.parse(String(text || '').trim().replace(/,\s*([}\]])/g, '$1'))
  } catch (error) {
    // 解析失败交给调用方继续尝试切片或 Markdown 表格，最终整体失败时会抛出可读错误。
    return undefined
  }
}

function sliceJson(text) {
  const firstArray = text.indexOf('[')
  const firstObject = text.indexOf('{')
  if (firstArray >= 0 && (firstObject < 0 || firstArray < firstObject)) {
    const end = text.lastIndexOf(']')
    return end > firstArray ? text.slice(firstArray, end + 1) : null
  }
  if (firstObject >= 0) {
    const end = text.lastIndexOf('}')
    return end > firstObject ? text.slice(firstObject, end + 1) : null
  }
  return null
}

function toCaseList(parsed) {
  if (Array.isArray(parsed)) return parsed
  if (parsed && typeof parsed === 'object') {
    for (const key of ['cases', 'testCases', 'items', 'data']) {
      if (Array.isArray(parsed[key])) return parsed[key]
    }
    return [parsed]
  }
  return []
}

function splitRow(line) {
  return line.replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim())
}

function findColumn(headers, pattern) {
  return headers.findIndex(header => pattern.test(header))
}

/** Markdown 表格兜底：表头含标题、优先级、步骤、预期、前置条件等列时逐行转成用例对象。 */
function parseMarkdownTable(text) {
  const rows = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(line => line.includes('|'))
  if (rows.length < 2) return null
  const headerIndex = rows.findIndex(line => {
    const headers = splitRow(line)
    return findColumn(headers, /标题|名称|用例|场景|title/i) >= 0
      || findColumn(headers, /步骤|操作|step/i) >= 0
      || findColumn(headers, /预期|结果|期望|expected/i) >= 0
  })
  if (headerIndex < 0) return null
  const headers = splitRow(rows[headerIndex])
  const titleIndex = findColumn(headers, /标题|名称|用例|场景|title/i)
  const stepsIndex = findColumn(headers, /步骤|操作|step/i)
  const expectedIndex = findColumn(headers, /预期|结果|期望|expected/i)
  const preconditionIndex = findColumn(headers, /前置|前提|precondition/i)
  const priorityIndex = findColumn(headers, /优先|级别|等级|priority/i)
  const categoryIndex = findColumn(headers, /类型|分类|类别|category/i)
  if (titleIndex < 0 && stepsIndex < 0 && expectedIndex < 0) return null
  const list = []
  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    if (/^[\s|:-]+$/.test(rows[index])) continue
    const cells = splitRow(rows[index])
    const title = (titleIndex >= 0 ? cells[titleIndex] : (cells[1] || cells[0])) || ''
    const steps = (stepsIndex >= 0 ? cells[stepsIndex] : '') || ''
    const expected = (expectedIndex >= 0 ? cells[expectedIndex] : '') || ''
    if (!title && !steps && !expected) continue
    const priorityText = (priorityIndex >= 0 ? cells[priorityIndex] : 'P1').toUpperCase()
    const priorityMatch = priorityText.match(/P[012]/)
    list.push({
      title: title.replace(/<br\s*\/?>/gi, ' ').trim(),
      priority: priorityMatch ? priorityMatch[0] : 'P1',
      precondition: ((preconditionIndex >= 0 ? cells[preconditionIndex] : '') || '').replace(/<br\s*\/?>/gi, '\n').trim(),
      steps: steps.replace(/<br\s*\/?>/gi, '\n').trim(),
      expected: expected.replace(/<br\s*\/?>/gi, '\n').trim(),
      category: ((categoryIndex >= 0 ? cells[categoryIndex] : '功能') || '功能').trim() || '功能',
    })
  }
  return list.length > 0 ? list : null
}

/** 解析模型回复：围栏、说明文字、尾逗号、JSON 切片，最后退回 Markdown 表格；失败时抛错。 */
export function parseJsonReply(text) {
  const source = String(text == null ? '' : text).trim()
  if (!source) throw new Error('模型没有返回内容。')
  const fence = source.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidates = []
  if (fence) candidates.push(fence[1].trim())
  candidates.push(source)
  for (const candidate of candidates) {
    const parsed = tryParseJson(candidate)
    if (parsed !== undefined) return toCaseList(parsed)
    const sliced = sliceJson(candidate)
    if (sliced) {
      const slicedParsed = tryParseJson(sliced)
      if (slicedParsed !== undefined) return toCaseList(slicedParsed)
    }
  }
  const table = parseMarkdownTable(source)
  if (table) return table
  throw new Error('模型返回的内容不是可解析的用例数据。')
}
