// 用量记账（说明书 5.3.6 / T14）。
// 全部写入走 updateJson；日期按 settings.timezone 计算，空串跟随系统时区。
// daily 只保留最近 62 天，monthly 只保留最近 24 个月。
import { join } from 'node:path'

import { log as defaultLog } from '../log.mjs'
import { resolveStateDir } from '../paths.mjs'
import { readJson, updateJson } from '../store/json-file.mjs'
import { readSettings } from '../store/settings.mjs'

/** 用量文件名 */
export const USAGE_FILE_NAME = 'usage.json'
/** 用量数据版本号 */
export const USAGE_SCHEMA_VERSION = 2
/** daily 保留天数 */
export const DAILY_KEEP_DAYS = 62
/** monthly 保留月数 */
export const MONTHLY_KEEP_MONTHS = 24

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function safeInt(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.floor(num)
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

/** 用量文件绝对路径；导出给测试断言。 */
export function usageFile() {
  return join(resolveStateDir(), USAGE_FILE_NAME)
}

/** 把 now 统一成 Date；支持 Date、ISO 字符串、时间戳与 () => 值。 */
export function resolveNow(value) {
  const raw = typeof value === 'function' ? value() : value
  if (raw === undefined) return new Date()
  const date = raw instanceof Date ? new Date(raw.getTime()) : new Date(raw)
  if (Number.isNaN(date.getTime())) throw new RangeError('now 不是有效日期')
  return date
}

function systemTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

/** 时区取设置值；设置里为空则跟随系统。 */
function effectiveTimeZone(settings) {
  const text = typeof settings?.timezone === 'string' ? settings.timezone.trim() : ''
  return text || systemTimeZone()
}

function dayKeyOf(date, timeZone) {
  // en-CA 的短日期就是 YYYY-MM-DD，正好符合 daily 的键格式。
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

/** 时区名称损坏时退回系统时区并记日志，不让记账整体失败。 */
async function dayKeySafe(date, timeZone) {
  try {
    return dayKeyOf(date, timeZone)
  } catch (error) {
    await defaultLog.warn('usage', `时区「${timeZone}」不可用，本次按系统时区记账。`, { error: describeError(error) })
    return dayKeyOf(date, systemTimeZone())
  }
}

function emptyBucket() {
  return { prompt: 0, completion: 0, requests: 0 }
}

function emptyEntry() {
  return { label: '', total: emptyBucket(), daily: {}, monthly: {}, lastUsedAt: '' }
}

function normalizeBucket(raw) {
  const source = isPlainObject(raw) ? raw : {}
  return {
    prompt: safeInt(source.prompt),
    completion: safeInt(source.completion),
    requests: safeInt(source.requests),
  }
}

function normalizeBuckets(raw) {
  const result = {}
  if (!isPlainObject(raw)) return result
  for (const [key, value] of Object.entries(raw)) {
    if (typeof key !== 'string' || !key) continue
    result[key] = normalizeBucket(value)
  }
  return result
}

function normalizeEntry(raw) {
  const source = isPlainObject(raw) ? raw : {}
  return {
    label: typeof source.label === 'string' ? source.label : '',
    total: normalizeBucket(source.total),
    daily: normalizeBuckets(source.daily),
    monthly: normalizeBuckets(source.monthly),
    lastUsedAt: typeof source.lastUsedAt === 'string' ? source.lastUsedAt : '',
  }
}

function normalizeFile(raw) {
  const source = isPlainObject(raw) ? raw : {}
  const byModel = {}
  if (isPlainObject(source.byModel)) {
    for (const [key, value] of Object.entries(source.byModel)) {
      if (typeof key !== 'string' || !key) continue
      byModel[key] = normalizeEntry(value)
    }
  }
  return {
    schemaVersion: USAGE_SCHEMA_VERSION,
    timezone: typeof source.timezone === 'string' ? source.timezone : '',
    byModel,
  }
}

function totalTokensOf(bucket) {
  return safeInt(bucket?.prompt) + safeInt(bucket?.completion)
}

function addToBucket(bucket, promptTokens, completionTokens) {
  bucket.prompt = safeInt(bucket.prompt) + promptTokens
  bucket.completion = safeInt(bucket.completion) + completionTokens
  bucket.requests = safeInt(bucket.requests) + 1
}

function requireKey(key) {
  if (typeof key !== 'string' || !key.trim()) throw new Error('用量记账缺少模型标识。')
  return key.trim()
}

/** 读取整份用量文件（结构补齐，不写盘）。 */
export async function readUsage() {
  return normalizeFile(await readJson(usageFile(), null, { log: defaultLog }))
}

/**
 * 记一次模型调用。成功失败都记 requests，token 按传入值累计（失败没有 usage 时传 0）。
 * options: { now, settings }，now 可注入用于测试。
 */
export async function recordUsage(key, data = {}, options = {}) {
  const usageKey = requireKey(key)
  const settings = options.settings ?? await readSettings()
  const timeZone = effectiveTimeZone(settings)
  const now = resolveNow(options.now)
  const day = await dayKeySafe(now, timeZone)
  const month = day.slice(0, 7)
  const promptTokens = safeInt(data.promptTokens)
  const completionTokens = safeInt(data.completionTokens)
  const label = typeof data.label === 'string' ? data.label : ''

  await updateJson(usageFile(), null, current => {
    const file = normalizeFile(current)
    file.timezone = timeZone
    const entry = file.byModel[usageKey] ?? emptyEntry()
    if (label) entry.label = label
    addToBucket(entry.total, promptTokens, completionTokens)
    entry.daily[day] = entry.daily[day] ?? emptyBucket()
    addToBucket(entry.daily[day], promptTokens, completionTokens)
    entry.monthly[month] = entry.monthly[month] ?? emptyBucket()
    addToBucket(entry.monthly[month], promptTokens, completionTokens)
    entry.lastUsedAt = now.toISOString()
    file.byModel[usageKey] = entry
    return file
  }, { log: defaultLog })
}

/**
 * 某个模型的用量汇总：today / month / total 都是 token 数（prompt + completion）。
 * 同时带出 daily / monthly 原始分桶，便于界面按日期展示。
 */
export async function usageFor(key, options = {}) {
  const usageKey = requireKey(key)
  const settings = options.settings ?? await readSettings()
  const timeZone = effectiveTimeZone(settings)
  const now = resolveNow(options.now)
  const day = await dayKeySafe(now, timeZone)
  const month = day.slice(0, 7)
  const file = await readUsage()
  const entry = file.byModel[usageKey] ?? emptyEntry()
  return {
    today: totalTokensOf(entry.daily[day]),
    month: totalTokensOf(entry.monthly[month]),
    total: totalTokensOf(entry.total),
    requests: entry.total.requests,
    lastUsedAt: entry.lastUsedAt,
    daily: entry.daily,
    monthly: entry.monthly,
  }
}

/** 某个上限周期内已用的 token 数；reset 为 none 时按总量。 */
export async function periodUsed(key, limit, options = {}) {
  const reset = limit?.reset
  if (reset !== 'daily' && reset !== 'monthly') {
    const summary = await usageFor(key, options)
    return summary.total
  }
  const summary = await usageFor(key, options)
  return reset === 'daily' ? summary.today : summary.month
}

function shiftDayKey(day, days) {
  const [year, month, date] = day.split('-').map(Number)
  const base = new Date(Date.UTC(year, month - 1, date))
  base.setUTCDate(base.getUTCDate() - days)
  return base.toISOString().slice(0, 10)
}

function shiftMonthKey(month, months) {
  const [year, monthNumber] = month.split('-').map(Number)
  const base = new Date(Date.UTC(year, monthNumber - 1 - months, 1))
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * 清理过期分桶：daily 删除 62 天以前的记录（63 天前的必删），
 * monthly 删除 24 个月以前的记录（25 个月前的必删）。
 * 边界按“少删不多删”处理，避免把可能还要展示的最近记录提前清掉。
 * 返回 { removedDaily, removedMonthly }。
 */
export async function pruneUsage(now, options = {}) {
  const settings = options.settings ?? await readSettings()
  const timeZone = effectiveTimeZone(settings)
  const current = await dayKeySafe(resolveNow(now), timeZone)
  const cutoffDay = shiftDayKey(current, DAILY_KEEP_DAYS)
  const cutoffMonth = shiftMonthKey(current.slice(0, 7), MONTHLY_KEEP_MONTHS)
  let removedDaily = 0
  let removedMonthly = 0

  await updateJson(usageFile(), null, file => {
    const normalized = normalizeFile(file)
    for (const entry of Object.values(normalized.byModel)) {
      for (const day of Object.keys(entry.daily)) {
        if (day >= cutoffDay) continue
        delete entry.daily[day]
        removedDaily += 1
      }
      for (const month of Object.keys(entry.monthly)) {
        if (month >= cutoffMonth) continue
        delete entry.monthly[month]
        removedMonthly += 1
      }
    }
    return normalized
  }, { log: defaultLog })

  return { removedDaily, removedMonthly }
}
