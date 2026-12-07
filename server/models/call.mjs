// 模型调用（T07 草稿，T14 会在这里补 callCustomModel / callHarnessModel / parseJsonReply）。
// 约束：本文件不在模块顶层 import 宿主包。只有真正发起探测时才动态加载 @deepseek-ai/dsh-llm，
// 加载失败转成用户可见的 { ok: false }，不会让插件启动失败。
import { importDshPackage } from '../../dsh-resolve.mjs'

const PROBE_TIMEOUT_MS = 30_000
const PROBE_PROMPT = '请仅回复 OK'

function safeInt(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.floor(num)
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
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
export function friendlyFailureMessage(error) {
  const status = Number(error?.status || error?.failure?.status || 0)
  const code = String(error?.code || error?.failure?.code || '').toUpperCase()
  if (status === 401 || status === 403 || code === 'AUTH') {
    return '模型服务鉴权失败，请检查「设置 → 模型」中的 API Key 与模型权限。'
  }
  if (status === 429 || code === 'RATE_LIMIT') {
    return '模型请求触发频率限制，请稍后重试。'
  }
  if (code === 'QUOTA') {
    return '模型服务的余额或额度不足，请检查账号余额后重试。'
  }
  if (status >= 500 && status < 600) {
    return `模型服务暂时不可用（HTTP ${status}），请稍后重试。`
  }
  return '模型请求失败，请检查「设置 → 模型」。'
}

function readFallbackSelection(ctx) {
  if (!ctx?.agentDefaultModel || typeof ctx.agentDefaultModel.currentSelection !== 'function') return {}
  const selection = ctx.agentDefaultModel.currentSelection()
  return selection && typeof selection === 'object' ? selection : {}
}

async function loadLlmRuntime() {
  return await importDshPackage('@deepseek-ai/dsh-llm')
}

/**
 * 用宿主默认模型发一条最小请求，检查鉴权、地址与网络是否可用。
 * 返回 { ok, provider, model, latencyMs, usage, reply?, error? }，不抛错。
 */
export async function probeHarnessModel(ctx, target = {}) {
  const emptyUsage = normalizeTokenUsage(null)
  const targetProvider = typeof target?.provider === 'string' ? target.provider.trim() : ''
  const targetModel = typeof target?.model === 'string' ? target.model.trim() : ''

  let fallback
  try {
    fallback = readFallbackSelection(ctx)
  } catch (error) {
    return {
      ok: false,
      provider: targetProvider,
      model: targetModel,
      latencyMs: 0,
      usage: emptyUsage,
      error: `读取宿主默认模型失败：${describeError(error)}`,
    }
  }

  const provider = targetProvider || fallback.provider || ''
  const model = targetModel || fallback.model || ''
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

  let llm
  try {
    llm = await loadLlmRuntime()
  } catch (error) {
    return {
      ok: false,
      provider,
      model,
      latencyMs: 0,
      usage: emptyUsage,
      error: `当前环境无法加载宿主模型运行时。${describeError(error)}`,
    }
  }

  const startedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const { BlockAssembler, createUserMessage } = llm
    const assembler = new BlockAssembler()
    const messages = [createUserMessage({ content: [{ type: 'text', text: PROBE_PROMPT }] })]
    for await (const chunk of ctx.llm.stream({ provider, model, messages, signal: controller.signal })) {
      assembler.push(chunk)
    }
    const latencyMs = Date.now() - startedAt
    const usage = normalizeTokenUsage(assembler.usage)
    const finishKind = assembler.finish?.kind
    if (finishKind === 'error') {
      return {
        ok: false,
        provider,
        model,
        latencyMs,
        usage,
        error: friendlyFailureMessage({ failure: assembler.finish.failure }),
      }
    }
    const reply = assembler.blocks()
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('\n')
      .trim()
    return {
      ok: true,
      provider,
      model,
      latencyMs,
      usage,
      reply: reply.slice(0, 120) || 'OK',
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
        : friendlyFailureMessage(error),
    }
  } finally {
    clearTimeout(timer)
  }
}
