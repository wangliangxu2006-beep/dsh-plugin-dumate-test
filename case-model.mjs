import { setTimeout as delay } from 'node:timers/promises'
import { importDshPackage, resolveWorkspaceRoot } from './dsh-resolve.mjs'
import {
  HARNESS_DEFAULT_MODEL_ID,
  callCustomModel,
  getEnabledDispatchPool,
  recordModelUsage,
} from './model-store.mjs'

const { BlockAssembler, createUserMessage } = await importDshPackage('@deepseek-ai/dsh-llm')
// 工作区根：插件化后由宿主工作目录决定（原先指向 DUMate 仓库根）
const defaultProjectDir = resolveWorkspaceRoot()

function safeInt(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.floor(num)
}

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

function isRetryableError(error) {
  const status = Number(error?.status || error?.failure?.status || 0)
  if (status === 429 || (status >= 500 && status < 600)) return true
  const code = String(error?.code || error?.failure?.code || '').toUpperCase()
  if (['RATE_LIMIT', 'OVERLOADED', 'SERVER_ERROR', 'TRANSIENT', 'NETWORK_ERROR'].includes(code)) return true
  const message = String(error?.message || '')
  return /\b(429|502|503|504)\b|rate[\s_-]?limit|频率限制|请求受限|overloaded|ECONNRESET|ETIMEDOUT/i.test(message)
}

function friendlyFailureMessage(error) {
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

async function runWithTransientRetry(task, signal) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await task()
    } catch (error) {
      if (signal?.aborted || attempt === 1 || !isRetryableError(error)) throw error
      await delay(1500, undefined, { signal }).catch(() => {})
      signal?.throwIfAborted?.()
    }
  }
}

export function harnessUsageKey(selection) {
  const provider = typeof selection?.provider === 'string' ? selection.provider.trim() : ''
  const model = typeof selection?.model === 'string' ? selection.model.trim() : ''
  if (provider && model) return `${provider}/${model}`
  if (model) return model
  if (provider) return provider
  return HARNESS_DEFAULT_MODEL_ID
}

export async function probeHarnessModel(ctx, projectDir, target = {}) {
  const fallback = ctx?.agentDefaultModel?.currentSelection?.() || {}
  const provider = (typeof target?.provider === 'string' && target.provider.trim()) || fallback.provider || ''
  const model = (typeof target?.model === 'string' && target.model.trim()) || fallback.model || ''
  if (!provider || !model) {
    return {
      ok: false,
      provider,
      model,
      latencyMs: 0,
      error: '当前尚未选择默认模型或未提供模型标识，请先在上方「设置 → 模型」中配置并启用模型。',
    }
  }
  const startedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30_000)
  try {
    const assembler = new BlockAssembler()
    const messages = [createUserMessage({ content: [{ type: 'text', text: '请仅回复 OK' }] })]
    for await (const chunk of ctx.llm.stream({ provider, model, messages, signal: controller.signal })) {
      assembler.push(chunk)
    }
    const latencyMs = Date.now() - startedAt
    const usage = normalizeTokenUsage(assembler.usage)
    if (usage.totalTokens > 0 || usage.promptTokens > 0 || usage.completionTokens > 0) {
      await recordModelUsage(projectDir, harnessUsageKey({ provider, model }), usage, { provider, model }).catch(() => {})
    }
    const finishKind = assembler.finish?.kind
    if (finishKind === 'error') {
      const failure = assembler.finish.failure
      return {
        ok: false,
        provider,
        model,
        latencyMs,
        usage,
        error: failure?.message || friendlyFailureMessage({ failure }),
      }
    }
    const reply = assembler.blocks().filter(block => block.type === 'text').map(block => block.text).join('\n').trim()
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
      error: controller.signal.aborted
        ? '连接测试超时（超过 30 秒），请检查网络或 API 地址。'
        : (error?.message || friendlyFailureMessage(error)),
    }
  } finally {
    clearTimeout(timer)
  }
}

export function caseModel(ctx, options = {}) {
  const projectDir = options.projectDir || defaultProjectDir
  const onUsage = typeof options.onUsage === 'function' ? options.onUsage : null
  const inFlight = new Map()
  const lastModelByLabel = new Map()
  let rrCursor = 0

  async function persistUsage(target, usage) {
    const normalized = normalizeTokenUsage(usage)
    const key = target.usageKey || HARNESS_DEFAULT_MODEL_ID
    if (normalized.totalTokens > 0 || normalized.promptTokens > 0 || normalized.completionTokens > 0) {
      await recordModelUsage(projectDir, key, normalized, {
        provider: target.provider || '',
        model: target.model || '',
        label: target.name || target.model || '',
      }).catch(() => {})
      if (onUsage) {
        await Promise.resolve(onUsage({
          modelId: key,
          modelName: target.name || target.model || key,
          model: target.model || '',
          usage: normalized,
        })).catch(() => {})
      }
    }
    return normalized
  }

  function pickNextTarget(pool, excludeIds = new Set()) {
    const candidates = pool.filter(item => !excludeIds.has(item.id))
    const list = candidates.length > 0 ? candidates : pool
    if (list.length === 1) return list[0]
    let best = list[0]
    let bestLoad = Infinity
    for (let i = 0; i < list.length; i++) {
      const idx = (rrCursor + i) % list.length
      const item = list[idx]
      const load = inFlight.get(item.id) || 0
      if (load < bestLoad) {
        bestLoad = load
        best = item
      }
    }
    rrCursor = (rrCursor + 1) % list.length
    return best
  }

  async function executeOnTarget(target, prompt, signal) {
    inFlight.set(target.id, (inFlight.get(target.id) || 0) + 1)
    try {
      if (target.kind === 'custom') {
        const outcome = await callCustomModel(target, prompt, signal)
        const usage = await persistUsage(target, outcome.usage)
        return { reply: outcome.reply, usage, model: target.name || outcome.model }
      }
      const assembler = new BlockAssembler()
      try {
        const messages = [createUserMessage({ content: [{ type: 'text', text: prompt }] })]
        for await (const chunk of ctx.llm.stream({ provider: target.provider, model: target.model, messages, signal })) {
          assembler.push(chunk)
        }
        signal?.throwIfAborted?.()
      } catch (error) {
        if (signal?.aborted) throw error
        const wrapped = new Error(friendlyFailureMessage(error))
        wrapped.status = error?.status
        wrapped.code = error?.code
        throw wrapped
      }
      const usage = await persistUsage(target, assembler.usage)
      const reply = assembler.blocks().filter(block => block.type === 'text').map(block => block.text).join('\n')
      const finishKind = assembler.finish?.kind
      if (finishKind === 'max-tokens' || finishKind === 'length') {
        throw new Error('模型输出超出长度上限被截断，建议减小单批数量或重试本批。')
      }
      if (finishKind === 'error') {
        const failure = assembler.finish.failure
        const err = new Error(friendlyFailureMessage({ failure }))
        err.status = failure?.status
        err.code = failure?.code
        throw err
      }
      if (finishKind !== 'stop' || !reply.trim()) {
        throw new Error('模型未返回完整的结构化结果。')
      }
      return { reply, usage, model: target.name || target.model || '' }
    } finally {
      const remaining = (inFlight.get(target.id) || 1) - 1
      if (remaining <= 0) inFlight.delete(target.id)
      else inFlight.set(target.id, remaining)
    }
  }

  return async (prompt, signal, meta = {}) => {
    let selection = null
    try { selection = ctx?.agentDefaultModel?.currentSelection?.() ?? null } catch {}
    const { pool, settings } = await getEnabledDispatchPool(projectDir, selection)
    if (!pool.length) {
      throw new Error('尚未配置可用模型，请先在「设置 → 模型」中配置模型与 API Key。')
    }

    const rawLabel = typeof meta?.label === 'string' ? meta.label.trim() : ''
    const labelKey = rawLabel.replace(/^(?:编写脚本|独立自检|自检修正|单条重试)\s*[·•:\-]\s*/, '')
    const isCrossStage = Boolean(
      settings.crossReview
      && pool.length >= 2
      && (['reviewing_project', 'reviewing_cases'].includes(meta?.stage) || Number(meta?.attempt) >= 2)
    )
    const tried = new Set()
    const preferredExclude = new Set()
    if (isCrossStage && labelKey && lastModelByLabel.has(labelKey)) {
      preferredExclude.add(lastModelByLabel.get(labelKey))
    }

    const firstTarget = pickNextTarget(pool, preferredExclude)
    tried.add(firstTarget.id)
    if (labelKey) {
      lastModelByLabel.set(labelKey, firstTarget.id)
      if (lastModelByLabel.size > 500) {
        const oldest = lastModelByLabel.keys().next().value
        if (oldest !== undefined) lastModelByLabel.delete(oldest)
      }
    }

    try {
      return await runWithTransientRetry(() => executeOnTarget(firstTarget, prompt, signal), signal)
    } catch (error) {
      if (signal?.aborted || pool.length <= 1 || !isRetryableError(error)) throw error
      const fallbackTarget = pickNextTarget(pool, tried)
      if (labelKey) lastModelByLabel.set(labelKey, fallbackTarget.id)
      return await executeOnTarget(fallbackTarget, prompt, signal)
    }
  }
}
