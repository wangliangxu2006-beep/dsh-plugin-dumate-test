// 模型池调度（说明书 6.4 / 8.4.7 / T14）。
// 候选顺序：阶段路由的首选、备选，再补上其他已启用模型（含宿主模型），去重保序。
// 达到用量上限的候选直接跳过；鉴权类错误换下一个，频率限制与网络类错误同一模型重试一次。
import { setTimeout as sleepTimer } from 'node:timers/promises'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { readSettings, writeSettings } from '../store/settings.mjs'
import { mergeCardBalance } from './balance.mjs'
import {
  callCustomModel,
  callHarnessModel,
  classifyModelError,
  friendlyModelErrorMessage,
  normalizeTokenUsage,
} from './call.mjs'
import {
  cardUsage,
  customModelCard,
  emptyBalance,
  listCustomModels,
  normalizeLimit,
  usedTokensOf,
} from './custom.mjs'
import { periodUsed, recordUsage, usageFor } from './usage.mjs'

/** 阶段路由真正使用的 4 项任务。 */
export const ROUTING_TASKS = ['case_fast', 'case_deep', 'review_steps', 'diagnose']

const DEFAULT_CONCURRENCY = 3
const MAX_CONCURRENCY = 6
const RETRY_DELAY_MS = 2000
const RETRYABLE = new Set(['RATE_LIMIT', 'NETWORK', 'TIMEOUT'])

// 全局信号量：最多 settings.models.concurrency 个模型请求同时进行。
const slots = { active: 0, waiters: [] }

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function badInput(message, hint = '请检查参数后重试。') {
  return new AppError('BAD_INPUT', message, hint)
}

function clampConcurrency(value) {
  const num = Number(value)
  if (!Number.isInteger(num)) return DEFAULT_CONCURRENCY
  return Math.min(MAX_CONCURRENCY, Math.max(1, num))
}

async function acquireSlot(limit) {
  if (slots.active < limit) {
    slots.active += 1
    return
  }
  await new Promise(resolve => slots.waiters.push(resolve))
}

function releaseSlot(limit) {
  slots.active = Math.max(0, slots.active - 1)
  while (slots.waiters.length > 0 && slots.active < limit) {
    slots.active += 1
    slots.waiters.shift()()
  }
}

async function withSlot(limit, task) {
  await acquireSlot(limit)
  try {
    return await task()
  } finally {
    releaseSlot(limit)
  }
}

function ensureNotCancelled(signal) {
  if (!signal?.aborted) return
  throw new AppError('INTERNAL', '操作已取消。', '请重新发起操作。')
}

function routingValue(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** 只保留 4 个 key，并把每项归一成 { primary, fallback }。 */
export function normalizeRouting(raw) {
  const source = isPlainObject(raw) ? raw : {}
  const routing = {}
  for (const task of ROUTING_TASKS) {
    const entry = isPlainObject(source[task]) ? source[task] : {}
    routing[task] = { primary: routingValue(entry.primary), fallback: routingValue(entry.fallback) }
  }
  return routing
}

function hasExtraRoutingKeys(raw) {
  if (!isPlainObject(raw)) return false
  return Object.keys(raw).some(key => !ROUTING_TASKS.includes(key))
}

/**
 * 保存阶段路由：只允许 4 个 key，值必须是 host、空串或已存在的自配模型 ID。
 * 未提供的 key 保留原值。
 */
export async function saveRouting(input) {
  if (!isPlainObject(input)) throw badInput('模型路由必须是对象。', '请刷新设置页后重试。')
  const extra = Object.keys(input).filter(key => !ROUTING_TASKS.includes(key))
  if (extra.length > 0) {
    throw badInput(
      `模型路由只允许 ${ROUTING_TASKS.join('、')} 这 4 项；无法识别：${extra.join('、')}。`,
      '请刷新设置页后重新保存。',
    )
  }
  const settings = await readSettings()
  const models = await listCustomModels()
  const known = new Set(['host', '', ...models.map(model => model.id)])
  for (const task of ROUTING_TASKS) {
    if (!(task in input)) continue
    const entry = input[task]
    if (!isPlainObject(entry)) throw badInput(`模型路由 ${task} 必须包含 primary 与 fallback。`, '请刷新设置页后重试。')
    for (const field of ['primary', 'fallback']) {
      const value = entry[field] === undefined ? '' : entry[field]
      if (typeof value !== 'string') throw badInput(`模型路由 ${task}.${field} 必须是字符串。`, '请选择模型后重试。')
      if (!known.has(value.trim())) {
        throw badInput(`模型路由 ${task}.${field} 指向不存在的模型：${value}。`, '请在「设置 → 模型」里重新选择。')
      }
    }
  }
  const next = normalizeRouting({ ...normalizeRouting(settings.models.routing), ...input })
  await writeSettings({ ...settings, models: { ...settings.models, routing: next } })
  return next
}

function readSelection(ctx) {
  if (!ctx?.agentDefaultModel || typeof ctx.agentDefaultModel.currentSelection !== 'function') return {}
  const selection = ctx.agentDefaultModel.currentSelection()
  return isPlainObject(selection) ? selection : {}
}

function hostLimit(settings) {
  return normalizeLimit(settings.models.hostLimit)
}

function hostName(settings, model) {
  const label = typeof settings.models.hostModelLabel === 'string' ? settings.models.hostModelLabel.trim() : ''
  return label ? `宿主模型 · ${label}` : `宿主模型 · ${model}`
}

function limitCard(limit, usage) {
  const used = usedTokensOf(usage, limit.reset)
  return {
    tokens: limit.tokens,
    reset: limit.reset,
    used,
    remaining: limit.tokens > 0 ? Math.max(0, limit.tokens - used) : 0,
    reached: limit.tokens > 0 && used >= limit.tokens,
  }
}

async function buildHostCard(ctx, settings) {
  const selection = readSelection(ctx)
  const provider = typeof selection.provider === 'string' ? selection.provider.trim() : ''
  const model = typeof selection.model === 'string' ? selection.model.trim() : ''
  if (!provider || !model) return null
  const usage = await usageFor(`host:${provider}/${model}`)
  return {
    id: 'host',
    name: hostName(settings, model),
    enabled: Boolean(settings.models.useHostModel),
    usage: cardUsage(usage),
    limit: limitCard(hostLimit(settings), usage),
    balance: emptyBalance(),
    apiKeyMasked: '',
  }
}

/**
 * 6.4 节的模型卡片集合。
 * deps: { ctx, settings, now }；没有 ctx 时宿主卡片为 null。
 */
export async function cards(deps = {}) {
  const settings = deps.settings ?? await readSettings()
  const rawRouting = settings.models?.routing
  const routing = normalizeRouting(rawRouting)
  // 旧设置里可能残留已废弃的阶段 key，这里裁掉并写回（T14）。
  if (hasExtraRoutingKeys(rawRouting)) {
    await writeSettings({ ...settings, models: { ...settings.models, routing } })
  }
  const models = await listCustomModels()
  const hostCard = deps.ctx ? await buildHostCard(deps.ctx, settings) : null
  const host = hostCard ? await mergeCardBalance(hostCard, { settings }) : null
  const custom = []
  for (const model of models) {
    const usage = await usageFor(`custom:${model.id}`, { now: deps.now })
    const card = await customModelCard(model, { usage })
    // 卡片余额只读 10 分钟缓存；models.list 不发网络请求、不读取宿主密钥。
    custom.push(await mergeCardBalance(card, { model }))
  }
  return { host, custom, routing, routingTasks: [...ROUTING_TASKS] }
}

function pushCandidate(list, seen, candidate) {
  if (seen.has(candidate.id)) return
  seen.add(candidate.id)
  list.push(candidate)
}

function buildCandidates(task, settings, models, ctx) {
  const routing = normalizeRouting(settings.models.routing)[task]
  const wanted = []
  for (const id of [routing.primary, routing.fallback]) {
    if (id) wanted.push(id)
  }
  if (settings.models.useHostModel) wanted.push('host')
  for (const model of models) {
    if (model.enabled) wanted.push(model.id)
  }

  const byId = new Map(models.map(model => [model.id, model]))
  const selection = readSelection(ctx)
  const provider = typeof selection.provider === 'string' ? selection.provider.trim() : ''
  const model = typeof selection.model === 'string' ? selection.model.trim() : ''
  const list = []
  const seen = new Set()
  for (const id of wanted) {
    if (id === 'host') {
      if (!ctx?.llm || typeof ctx.llm.stream !== 'function') {
        pushCandidate(list, seen, { id, kind: 'missing', error: '当前环境没有可用的宿主模型运行时。' })
        continue
      }
      if (!provider || !model) {
        pushCandidate(list, seen, { id, kind: 'missing', error: '宿主还没有选择默认模型。' })
        continue
      }
      pushCandidate(list, seen, {
        id: 'host',
        kind: 'host',
        modelName: hostName(settings, model),
        usageKey: `host:${provider}/${model}`,
        limit: hostLimit(settings),
      })
      continue
    }
    const found = byId.get(id)
    if (!found) {
      pushCandidate(list, seen, { id, kind: 'missing', error: '模型配置不存在，可能已删除。' })
      continue
    }
    pushCandidate(list, seen, {
      id,
      kind: 'custom',
      model: found,
      modelName: found.name,
      usageKey: `custom:${id}`,
      limit: normalizeLimit(found.limit),
    })
  }
  return list
}

async function invokeCandidate(candidate, prompt, options) {
  if (typeof options.callModel === 'function') {
    return await options.callModel({
      kind: candidate.kind,
      id: candidate.id,
      model: candidate.model,
      prompt,
      signal: options.signal,
    })
  }
  if (candidate.kind === 'host') {
    const callHost = typeof options.callHarnessModel === 'function' ? options.callHarnessModel : callHarnessModel
    return await callHost(options.ctx, null, prompt, { signal: options.signal })
  }
  const callCustom = typeof options.callCustomModel === 'function' ? options.callCustomModel : callCustomModel
  return await callCustom(candidate.model, prompt, { signal: options.signal, fetchImpl: options.fetchImpl })
}

function failureReasonOf(error) {
  if (error?.friendly && typeof error.message === 'string' && error.message) return error.message
  return friendlyModelErrorMessage(error)
}

async function waitBeforeRetry(options, signal) {
  const raw = options.retryDelayMs === undefined ? RETRY_DELAY_MS : Number(options.retryDelayMs)
  const delay = Number.isFinite(raw) && raw > 0 ? raw : 0
  if (delay > 0) {
    const sleeper = typeof options.sleep === 'function' ? options.sleep : sleepTimer
    await sleeper(delay)
  }
  ensureNotCancelled(signal)
}

/**
 * 按阶段任务调用模型。
 * options: { signal, projectId, ctx, fetchImpl, now, retryDelayMs, sleep, callModel, callCustomModel, callHarnessModel }
 * 成功返回 { reply, usage, modelId, modelName, usageKey }。
 */
export async function call(task, prompt, options = {}) {
  if (!ROUTING_TASKS.includes(task)) {
    throw new AppError(
      'BAD_INPUT',
      `未知的模型任务「${task}」。`,
      `模型任务只能是：${ROUTING_TASKS.join('、')}。`,
    )
  }
  if (typeof prompt !== 'string' || !prompt.trim()) {
    throw new AppError('BAD_INPUT', '模型请求缺少提示词。', '请重新发起生成任务。')
  }
  ensureNotCancelled(options.signal)
  const settings = options.settings ?? await readSettings()
  const models = await listCustomModels()
  const candidates = buildCandidates(task, settings, models, options.ctx)
  const concurrency = clampConcurrency(settings.models.concurrency)
  const signal = options.signal
  const reasons = []
  let limitSkipped = 0

  for (const candidate of candidates) {
    ensureNotCancelled(signal)
    if (candidate.kind === 'missing') {
      reasons.push(`${candidate.id}：${candidate.error}`)
      continue
    }
    if (candidate.limit.tokens > 0) {
      const used = await periodUsed(candidate.usageKey, candidate.limit, { now: options.now })
      if (used >= candidate.limit.tokens) {
        limitSkipped += 1
        reasons.push(`${candidate.modelName}：已达到用量上限`)
        continue
      }
    }

    let retried = false
    for (;;) {
      ensureNotCancelled(signal)
      try {
        const result = await withSlot(concurrency, () => invokeCandidate(candidate, prompt, options))
        const usage = normalizeTokenUsage(result?.usage)
        await recordUsage(candidate.usageKey, {
          label: candidate.modelName,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          ok: true,
        }, { now: options.now })
        return {
          reply: typeof result?.reply === 'string' ? result.reply : '',
          usage,
          modelId: candidate.id,
          modelName: candidate.modelName,
          usageKey: candidate.usageKey,
        }
      } catch (error) {
        ensureNotCancelled(signal)
        const usage = normalizeTokenUsage(error?.usage)
        await recordUsage(candidate.usageKey, {
          label: candidate.modelName,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          ok: false,
        }, { now: options.now })
        await defaultLog.warn('models', `模型调用失败：${candidate.modelName}`, {
          error: error?.message ?? String(error),
          code: error?.code ?? '',
        })
        const kind = classifyModelError(error)
        if (!retried && RETRYABLE.has(kind)) {
          retried = true
          await waitBeforeRetry(options, signal)
          continue
        }
        reasons.push(`${candidate.modelName}：${failureReasonOf(error)}`)
        break
      }
    }
  }

  // 配置已删除、宿主运行时缺失这类候选不算“可用模型”；只有可用模型全部因上限被跳过才抛 LIMIT_REACHED。
  const usable = candidates.filter(candidate => candidate.kind !== 'missing').length
  if (usable > 0 && limitSkipped === usable) {
    throw new AppError(
      'LIMIT_REACHED',
      '所有可用模型都已达到用量上限。',
      '可以在「设置 → 模型」里调高上限或添加模型。',
    )
  }
  const detail = reasons.length > 0 ? reasons.join('；').replace(/。+$/, '') : '没有已启用的模型'
  throw new AppError('MODEL_UNAVAILABLE', `没有可用的模型：${detail}。`, '请在「设置 → 模型」中检查。')
}
