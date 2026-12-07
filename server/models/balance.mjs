// 余额查询（说明书 6.4 / 8.4.8 / T15）。
// 规则：不伪造余额；宿主密钥只在用户授权后读取，且只在本次请求的内存中使用，
// 不写盘、不写日志、不返回前端。查不到就返回 unsupported / error，不显示假数字。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { mergeSettings, readSettings } from '../store/settings.mjs'
import { getSecret, mask } from '../store/secrets.mjs'
import { customKeyName, emptyBalance, getCustomModel } from './custom.mjs'

/** 余额缓存有效期：10 分钟 */
export const BALANCE_TTL_MS = 10 * 60 * 1000
/** 单次余额查询超时：8 秒 */
export const BALANCE_TIMEOUT_MS = 8000
/** 未识别服务商在缓存键里的标识 */
const GENERIC_PROVIDER_ID = 'billing'
const UNSUPPORTED_DISPLAY = '该服务商不支持查询余额'
const NEED_CONSENT_DISPLAY = '未授权查询'
const HOST_MODEL_ID = 'host'

/**
 * 6.4 节支持的服务商；域名后缀做精确匹配，不用 includes。
 * balancePath 是相对 origin 的余额地址。
 */
const PROVIDERS = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    suffixes: ['deepseek.com'],
    currency: 'CNY',
    source: 'DeepSeek 官方接口',
    balancePath: '/user/balance',
  },
  {
    id: 'moonshot',
    name: 'Moonshot',
    suffixes: ['moonshot.cn', 'moonshot.ai'],
    currency: 'CNY',
    source: 'Moonshot 官方接口',
    balancePath: '/v1/users/me/balance',
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow',
    suffixes: ['siliconflow.cn', 'siliconflow.com'],
    currency: 'CNY',
    source: 'SiliconFlow 官方接口',
    balancePath: '/v1/user/info',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    suffixes: ['openrouter.ai'],
    currency: 'USD',
    source: 'OpenRouter 官方接口',
    balancePath: '/api/v1/credits',
  },
]

/** 模块级缓存：cacheKey -> { balance, at }；at 为毫秒时间戳。 */
const balanceCache = new Map()

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function toMillis(value) {
  if (value === undefined || value === null || value === '') return Date.now()
  if (value instanceof Date) {
    const ms = value.getTime()
    return Number.isFinite(ms) ? ms : Date.now()
  }
  const num = Number(value)
  return Number.isFinite(num) ? num : Date.now()
}

function isoAt(ms) {
  return new Date(ms).toISOString()
}

function parseUrl(value) {
  const text = textOf(value)
  if (!text) return null
  let parsed
  try {
    parsed = new URL(text)
  } catch (error) {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  return parsed
}

function originOf(value) {
  const parsed = parseUrl(value)
  return parsed ? parsed.origin : ''
}

/** 域名后缀精确匹配：完全相等，或以「.后缀」结尾。 */
function providerForHost(hostname) {
  const host = textOf(hostname).toLowerCase()
  if (!host) return null
  for (const provider of PROVIDERS) {
    if (provider.suffixes.some(suffix => host === suffix || host.endsWith(`.${suffix}`))) return provider
  }
  return null
}

/**
 * 识别服务商。已知服务商返回 { id, name, currency, source, balancePath }；
 * 其他域名（包括 api.deepseek.com.evil.com 这类伪域名）返回 null，由 queryBalance 走通用计费探测。
 */
export function detectProvider(baseUrl) {
  const parsed = parseUrl(baseUrl)
  if (!parsed) return null
  return providerForHost(parsed.hostname)
}

/** 6.4 节缓存键：providerId|origin|modelId。 */
function cacheKeyOf(providerId, origin, modelId) {
  return `${providerId}|${origin}|${modelId}`
}

/** 自配模型的缓存键；baseUrl 无效时返回空字符串。 */
export function customCacheKey(model) {
  const baseUrl = textOf(model?.baseUrl)
  const origin = originOf(baseUrl)
  if (!origin) return ''
  const providerId = detectProvider(baseUrl)?.id ?? GENERIC_PROVIDER_ID
  return cacheKeyOf(providerId, origin, textOf(model?.id))
}

/** 宿主模型的缓存键；由授权时记录的余额地址反推 origin 与服务商，不读取宿主配置。 */
export function hostCacheKey(endpoint) {
  const origin = originOf(endpoint)
  if (!origin) return ''
  const providerId = detectProvider(origin)?.id ?? GENERIC_PROVIDER_ID
  return cacheKeyOf(providerId, origin, HOST_MODEL_ID)
}

/** 清空余额缓存（测试或取消授权时使用）。 */
export function resetBalanceCache() {
  balanceCache.clear()
}

function cacheGet(key, nowMs) {
  if (!key) return null
  const entry = balanceCache.get(key)
  if (!entry || !isPlainObject(entry.balance)) return null
  if (nowMs - entry.at >= BALANCE_TTL_MS) return null
  return { ...entry.balance }
}

/** 只读缓存中的余额；未缓存或已过期返回 null。 */
export function readCachedBalance(key, now) {
  return cacheGet(key, toMillis(now))
}

function cacheSet(key, balance, nowMs) {
  if (!key) return
  balanceCache.set(key, { balance: { ...balance }, at: nowMs })
}

function needConsentBalance() {
  return { state: 'need_consent', display: NEED_CONSENT_DISPLAY, source: '', checkedAt: '' }
}

function unsupportedBalance(checkedAt) {
  return { state: 'unsupported', display: UNSUPPORTED_DISPLAY, source: '', checkedAt }
}

function failureBalance(detail, checkedAt) {
  return { state: 'error', display: '', source: '', checkedAt, detail }
}

function currencySymbol(code) {
  const currency = textOf(code).toUpperCase()
  if (currency === 'CNY' || currency === 'RMB') return '¥'
  if (currency === 'USD') return '$'
  return ''
}

/** 金额显示：CNY -> ¥12.30，USD -> $4.20，其他币种 -> 12.30 XYZ。 */
function formatAmount(amount, currency) {
  const code = textOf(currency).toUpperCase()
  const text = amount.toFixed(2)
  const symbol = currencySymbol(code)
  if (symbol) return `${symbol}${text}`
  return code ? `${text} ${code}` : text
}

function amountOf(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function transportDetail(kind) {
  if (kind === 'timeout') return '查询余额超时（超过 8 秒），请检查网络后重试。'
  return '连接余额接口失败，请检查网络或 Base URL。'
}

function httpDetail(status) {
  if (status === 401 || status === 403) return '服务商拒绝访问，请检查 API Key 是否有查询余额的权限。'
  if (status === 404) return '服务商没有余额接口，可能不支持查询余额。'
  if (status === 429) return '查询余额太频繁，请稍后重试。'
  if (status >= 500) return `服务商暂时不可用（HTTP ${status}），请稍后重试。`
  return `查询余额失败（HTTP ${status}），请稍后重试。`
}

async function logFailure(providerName, endpoint, detail, apiKey) {
  await defaultLog.warn('models', `查询余额失败：${providerName}`, {
    endpoint,
    detail,
    key: mask(apiKey),
  })
}

/**
 * 发起一次 GET 并解析 JSON。
 * 返回 { ok, status, payload, transport? }；transport 为 timeout / network 时表示请求没有拿到响应。
 */
async function requestJson(url, { apiKey, fetchImpl }) {
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : fetch
  const signal = AbortSignal.timeout(BALANCE_TIMEOUT_MS)
  let response
  try {
    response = await doFetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      signal,
    })
  } catch (error) {
    const timedOut = signal.aborted || error?.name === 'TimeoutError' || error?.name === 'AbortError'
    return { ok: false, status: 0, payload: null, transport: timedOut ? 'timeout' : 'network' }
  }

  let text = ''
  try {
    text = await response.text()
  } catch (error) {
    return { ok: false, status: response.status, payload: null, transport: 'network' }
  }
  let payload = null
  if (text.trim()) {
    try {
      payload = JSON.parse(text)
    } catch (error) {
      // 服务商返回体不是 JSON：按“没有结构化余额”处理，调用方会给出可读错误。
      payload = null
    }
  }
  return { ok: response.ok, status: response.status, payload }
}

/** 从已知服务商的响应里取余额；失败返回 { detail }。 */
function parseKnownBalance(provider, payload) {
  if (provider.id === 'deepseek') {
    const info = Array.isArray(payload?.balance_infos) ? payload.balance_infos[0] : null
    if (!info) return { detail: 'DeepSeek 没有返回余额信息，请稍后重试。' }
    const amount = amountOf(info.total_balance)
    if (amount === null) return { detail: 'DeepSeek 返回的余额格式无法识别，请稍后重试。' }
    const currency = textOf(info.currency).toUpperCase() || provider.currency
    return { display: formatAmount(amount, currency), source: provider.source }
  }
  if (provider.id === 'moonshot') {
    const amount = amountOf(payload?.data?.available_balance)
    if (amount === null) return { detail: 'Moonshot 没有返回可识别的余额，请稍后重试。' }
    return { display: formatAmount(amount, provider.currency), source: provider.source }
  }
  if (provider.id === 'siliconflow') {
    const amount = amountOf(payload?.data?.totalBalance ?? payload?.data?.balance)
    if (amount === null) return { detail: 'SiliconFlow 没有返回可识别的余额，请稍后重试。' }
    return { display: formatAmount(amount, provider.currency), source: provider.source }
  }
  if (provider.id === 'openrouter') {
    const total = amountOf(payload?.data?.total_credits)
    if (total === null) return { detail: 'OpenRouter 没有返回可识别的余额，请稍后重试。' }
    const used = amountOf(payload?.data?.total_usage) ?? 0
    const remaining = Math.max(0, total - used)
    return { display: formatAmount(remaining, provider.currency), source: provider.source }
  }
  return { detail: `暂不支持查询 ${provider.name} 的余额。` }
}

/** 查询已知服务商；返回 { display, source } 或 { detail }。 */
async function queryKnown(provider, origin, apiKey, context) {
  const endpoint = `${origin}${provider.balancePath}`
  const response = await requestJson(endpoint, { apiKey, fetchImpl: context.fetchImpl })
  if (!response.ok) {
    const detail = response.transport
      ? transportDetail(response.transport)
      : httpDetail(response.status)
    await logFailure(provider.name, endpoint, detail, apiKey)
    return { detail }
  }
  const parsed = parseKnownBalance(provider, response.payload)
  if (parsed.detail) {
    await logFailure(provider.name, endpoint, parsed.detail, apiKey)
    return parsed
  }
  return parsed
}

/**
 * 通用计费探测：先取 subscription 的额度上限，再取 usage 的已用金额（单位 0.01 美元）。
 * 任何一步失败都返回 { unsupported: true }，由调用方显示“该服务商不支持查询余额”。
 */
async function queryGeneric(origin, apiKey, context) {
  const subscriptionUrl = `${origin}/v1/dashboard/billing/subscription`
  const subscription = await requestJson(subscriptionUrl, { apiKey, fetchImpl: context.fetchImpl })
  if (!subscription.ok) return { unsupported: true }
  const limitUsd = amountOf(subscription.payload?.hard_limit_usd ?? subscription.payload?.system_hard_limit_usd)
  if (limitUsd === null || limitUsd <= 0) return { unsupported: true }

  const nowDate = new Date(context.nowMs)
  const start = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1)).toISOString().slice(0, 10)
  const end = new Date(context.nowMs + 86_400_000).toISOString().slice(0, 10)
  const usageUrl = `${origin}/v1/dashboard/billing/usage?start_date=${start}&end_date=${end}`
  const usage = await requestJson(usageUrl, { apiKey, fetchImpl: context.fetchImpl })
  if (!usage.ok) return { unsupported: true }

  // usage 接口的 total_usage 以 0.01 美元为单位。
  const usedUsd = (amountOf(usage.payload?.total_usage) ?? 0) / 100
  const remaining = Math.max(0, limitUsd - usedUsd)
  return { display: formatAmount(remaining, 'USD'), source: '接口计费余额' }
}

/**
 * 查询余额。未过期且未强制刷新时直接返回缓存；只有真正发起请求时才使用 apiKey。
 * 返回 6.4 节结构：{ state, display, source, checkedAt, detail? }。
 * options: { id, baseUrl, apiKey, modelId, ctx, now, force, fetchImpl }
 */
export async function queryBalance(options = {}) {
  const nowMs = toMillis(options.now)
  const checkedAt = isoAt(nowMs)
  const baseUrl = textOf(options.baseUrl)
  const apiKey = textOf(options.apiKey)
  const modelId = textOf(options.modelId) || textOf(options.id)
  const parsed = parseUrl(baseUrl)
  if (!parsed) return failureBalance('Base URL 无效，无法查询余额。', checkedAt)

  const origin = parsed.origin
  const provider = detectProvider(baseUrl)
  const providerId = provider?.id ?? GENERIC_PROVIDER_ID
  const key = cacheKeyOf(providerId, origin, modelId)

  if (!options.force) {
    const cached = cacheGet(key, nowMs)
    if (cached) return cached
  }
  if (!apiKey) return failureBalance('缺少可用的 API Key，无法查询余额。', checkedAt)

  const outcome = provider
    ? await queryKnown(provider, origin, apiKey, { fetchImpl: options.fetchImpl, nowMs })
    : await queryGeneric(origin, apiKey, { fetchImpl: options.fetchImpl, nowMs })

  if (outcome.unsupported) return unsupportedBalance(checkedAt)
  if (outcome.detail) return failureBalance(outcome.detail, checkedAt)

  const balance = {
    state: 'ok',
    display: outcome.display,
    source: outcome.source,
    checkedAt,
  }
  cacheSet(key, balance, nowMs)
  return { ...balance }
}

function consentOf(settings) {
  const raw = settings?.models?.hostBalanceConsent
  if (!isPlainObject(raw)) return { granted: false, grantedAt: '', endpoint: '' }
  return {
    granted: raw.granted === true,
    grantedAt: textOf(raw.grantedAt),
    endpoint: textOf(raw.endpoint),
  }
}

/** 按 origin 得到该服务商的余额地址；未知服务商用通用计费探测地址。 */
function balanceEndpointForOrigin(origin) {
  if (!origin) return ''
  const provider = providerForHost(new URL(origin).hostname)
  if (provider) return `${origin}${provider.balancePath}`
  return `${origin}/v1/dashboard/billing/subscription`
}

function readSelection(ctx) {
  if (!ctx?.agentDefaultModel || typeof ctx.agentDefaultModel.currentSelection !== 'function') return {}
  const selection = ctx.agentDefaultModel.currentSelection()
  return isPlainObject(selection) ? selection : {}
}

/**
 * 解析当前宿主模型的服务商与地址。每次调用都会读取宿主 provider 配置（会带上 API Key），
 * 因此未授权路径不得调用本函数；返回的 config 仅供本次请求在内存中取 apiKey。
 */
export function resolveHostProvider(ctx) {
  const selection = readSelection(ctx)
  const providerId = textOf(selection.provider)
  const modelId = textOf(selection.model)
  if (!providerId || !modelId) return null
  if (!ctx?.llm || typeof ctx.llm.getProviderConfig !== 'function') return null
  const config = ctx.llm.getProviderConfig(providerId)
  if (!isPlainObject(config)) return null
  const baseUrl = textOf(config.baseUrl)
  const origin = originOf(baseUrl)
  if (!origin) return null
  return { providerId, modelId, baseUrl, origin, config }
}

/** 宿主余额查询的内部实现；host 可由调用方传入，避免一次授权里重复读取宿主配置。 */
async function hostBalanceInternal({ ctx, host, settings, refresh, nowMs, fetchImpl }) {
  const consent = consentOf(settings)
  if (!consent.granted) return needConsentBalance()

  const resolved = host ?? resolveHostProvider(ctx)
  if (!resolved) return needConsentBalance()
  const expectedEndpoint = balanceEndpointForOrigin(resolved.origin)
  // 宿主 baseURL 变化后余额地址不同，按未授权处理，且不发起任何查询。
  if (!expectedEndpoint || consent.endpoint !== expectedEndpoint) return needConsentBalance()

  const apiKey = textOf(resolved.config?.apiKey)
  if (!apiKey) {
    return failureBalance('宿主没有提供 API Key，无法查询余额。', isoAt(nowMs))
  }
  return await queryBalance({
    id: HOST_MODEL_ID,
    baseUrl: resolved.baseUrl,
    apiKey,
    modelId: HOST_MODEL_ID,
    ctx,
    now: nowMs,
    force: refresh === true,
    fetchImpl,
  })
}

/**
 * 宿主模型余额。未授权时直接返回 need_consent，不调用 ctx.llm.getProviderConfig。
 * options: { ctx, refresh, now, fetchImpl, settings }
 */
export async function hostBalance(options = {}) {
  const nowMs = toMillis(options.now)
  const settings = options.settings ?? await readSettings()
  if (!consentOf(settings).granted) return needConsentBalance()

  let host = null
  try {
    host = resolveHostProvider(options.ctx)
  } catch (error) {
    await defaultLog.warn('models', '读取宿主模型配置失败，无法查询余额。', {
      error: error instanceof Error ? error.message : String(error),
    })
    return failureBalance('读取宿主模型配置失败，请稍后重试。', isoAt(nowMs))
  }
  if (!host) return needConsentBalance()
  return await hostBalanceInternal({
    ctx: options.ctx,
    host,
    settings,
    refresh: options.refresh,
    nowMs,
    fetchImpl: options.fetchImpl,
  })
}

/**
 * 自配模型余额：用该模型自己的 Key 查询。
 * options: { id, refresh, now, fetchImpl }
 */
export async function customBalance(options = {}) {
  const nowMs = toMillis(options.now)
  const id = textOf(options.id)
  const model = id ? await getCustomModel(id) : null
  if (!model) {
    throw new AppError('NOT_FOUND', '找不到这个自配模型。', '请刷新模型列表后重试。')
  }
  const apiKey = await getSecret(customKeyName(model.id))
  if (!apiKey) {
    return {
      state: 'error',
      display: '',
      source: '',
      checkedAt: isoAt(nowMs),
      detail: '这个模型没有保存 API Key。',
    }
  }
  return await queryBalance({
    id: model.id,
    baseUrl: model.baseUrl,
    apiKey,
    modelId: model.id,
    now: nowMs,
    force: options.refresh === true,
    fetchImpl: options.fetchImpl,
  })
}

/**
 * 授权预览：只读当前宿主 provider 的 baseUrl 判断服务商与余额地址，不读取 apiKey。
 * 返回 { provider, endpoint }；confirmToken 由 handlers 签发。
 */
export async function consentPreview(options = {}) {
  let host = null
  try {
    host = resolveHostProvider(options.ctx)
  } catch (error) {
    throw new AppError(
      'MODEL_UNAVAILABLE',
      '读取宿主模型配置失败，无法预览余额授权。',
      '请稍后重试；如果反复出现，请把日志文件提供给开发者。',
    )
  }
  if (!host) {
    throw new AppError(
      'MODEL_UNAVAILABLE',
      '宿主还没有可用的默认模型，无法预览余额授权。',
      '请先在宿主里选择默认模型。',
    )
  }
  const endpoint = balanceEndpointForOrigin(host.origin)
  const provider = providerForHost(new URL(host.origin).hostname)
  return { provider: provider?.name ?? '其他服务商', endpoint }
}

/**
 * 授权或取消授权。grant === true 时写 granted/endpoint，并立即查询一次；
 * grant === false 时清空授权与缓存，立即生效。
 * options: { grant, ctx, now, fetchImpl }
 */
export async function grantHostBalance(options = {}) {
  const nowMs = toMillis(options.now)
  if (options.grant !== true) {
    await mergeSettings({
      models: { hostBalanceConsent: { granted: false, grantedAt: '', endpoint: '' } },
    })
    resetBalanceCache()
    return { granted: false }
  }

  let host = null
  try {
    host = resolveHostProvider(options.ctx)
  } catch (error) {
    throw new AppError(
      'MODEL_UNAVAILABLE',
      '读取宿主模型配置失败，无法授权查询余额。',
      '请稍后重试；如果反复出现，请把日志文件提供给开发者。',
    )
  }
  if (!host) {
    throw new AppError(
      'MODEL_UNAVAILABLE',
      '宿主还没有可用的默认模型，无法授权查询余额。',
      '请先在宿主里选择默认模型。',
    )
  }

  const endpoint = balanceEndpointForOrigin(host.origin)
  const grantedAt = isoAt(nowMs)
  const settings = await mergeSettings({
    models: { hostBalanceConsent: { granted: true, grantedAt, endpoint } },
  })
  const balance = await hostBalanceInternal({
    ctx: options.ctx,
    host,
    settings,
    refresh: true,
    nowMs,
    fetchImpl: options.fetchImpl,
  })
  return { granted: true, balance }
}

/**
 * 只读缓存给卡片补余额，不发网络请求、不读取宿主配置。
 * options: { settings, model } 供 cards 复用已经读取的数据。
 */
export async function mergeCardBalance(card, options = {}) {
  const source = isPlainObject(card) ? card : {}
  if (source.id === HOST_MODEL_ID) {
    const settings = options.settings ?? await readSettings()
    const consent = consentOf(settings)
    if (!consent.granted) return { ...source, balance: needConsentBalance() }
    const cached = readCachedBalance(hostCacheKey(consent.endpoint))
    return { ...source, balance: cached ?? emptyBalance() }
  }
  const model = options.model ?? (source.id ? await getCustomModel(source.id) : null)
  if (!model) return { ...source, balance: emptyBalance() }
  const cached = readCachedBalance(customCacheKey(model))
  return { ...source, balance: cached ?? emptyBalance() }
}
