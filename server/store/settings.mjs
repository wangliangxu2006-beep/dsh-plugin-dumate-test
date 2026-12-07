// 全局设置读写（说明书 5.3.1 / T08）。
// 所有读取都补齐默认值并保证 schemaVersion 为 2；写入统一经过 json-file 的原子写入。
import { join } from 'node:path'

import { resolveStateDir } from '../paths.mjs'
import { log as defaultLog } from '../log.mjs'
import { readJson, updateJson, writeJson } from './json-file.mjs'

/** 设置文件名 */
export const SETTINGS_FILE_NAME = 'settings.json'
/** 状态数据版本号 */
export const SETTINGS_SCHEMA_VERSION = 2

/** 5.3.1 节的默认设置；读取时以本对象为基准补齐缺省字段。 */
export const DEFAULT_SETTINGS = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  models: {
    useHostModel: true,
    hostModelLabel: '',
    routing: {
      case_fast: { primary: 'host', fallback: '' },
      case_deep: { primary: 'host', fallback: '' },
      review_steps: { primary: 'host', fallback: '' },
      diagnose: { primary: 'host', fallback: '' },
    },
    hostLimit: { tokens: 0, reset: 'none' },
    hostBalanceConsent: { granted: false, grantedAt: '', endpoint: '' },
    concurrency: 3,
  },
  safety: {
    allowWriteRequests: 'ask',
    blockedPathKeywords: [],
    allowedHosts: [],
  },
  gateDefault: 'warn',
  review: { concurrency: 2 },
  timezone: '',
  repo: { platform: '', url: '', defaultBranch: 'main', hasToken: false },
  ui: { lastProjectId: '' },
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** 深拷贝纯数据；设置内容只包含 JSON 可序列化的值。 */
export function cloneSettings(value) {
  return structuredClone(value)
}

/**
 * 深合并：对象递归合并，数组与基本类型整体替换。
 * patch 里值为 undefined 的键会被忽略，避免把默认值覆盖成 undefined。
 */
export function mergeDeep(base, patch) {
  if (!isPlainObject(patch)) return base
  const output = isPlainObject(base) ? { ...base } : {}
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (isPlainObject(value) && isPlainObject(output[key])) {
      output[key] = mergeDeep(output[key], value)
    } else if (isPlainObject(value)) {
      output[key] = mergeDeep({}, value)
    } else {
      output[key] = Array.isArray(value) ? structuredClone(value) : value
    }
  }
  return output
}

/** 当前状态目录下的设置文件绝对路径 */
export function settingsFile() {
  return join(resolveStateDir(), SETTINGS_FILE_NAME)
}

function normalized(raw) {
  const merged = mergeDeep(cloneSettings(DEFAULT_SETTINGS), isPlainObject(raw) ? raw : {})
  merged.schemaVersion = SETTINGS_SCHEMA_VERSION
  return merged
}

/**
 * 读取设置。文件不存在时写入一份默认设置；已有文件补齐缺省字段。
 * 旧版本文件（schemaVersion 不是 2）会按当前结构写回一次。
 */
export async function readSettings(options = {}) {
  const logger = options.log ?? defaultLog
  const file = settingsFile()
  const raw = await readJson(file, null, { log: logger })
  if (!isPlainObject(raw)) {
    const fresh = normalized(null)
    await writeJson(file, fresh, { log: logger })
    return fresh
  }
  const merged = normalized(raw)
  if (raw.schemaVersion !== SETTINGS_SCHEMA_VERSION) {
    await writeJson(file, merged, { log: logger })
  }
  return merged
}

/** 覆盖写入设置：先与默认值合并，保证结构完整，再原子写入。 */
export async function writeSettings(next, options = {}) {
  const logger = options.log ?? defaultLog
  const merged = normalized(next)
  await writeJson(settingsFile(), merged, { log: logger })
  return merged
}

/** 按补丁更新设置（只用于后续任务；设置页保存时使用）。 */
export async function mergeSettings(patch, options = {}) {
  const logger = options.log ?? defaultLog
  const file = settingsFile()
  let changed = null
  await updateJson(file, null, current => {
    const base = isPlainObject(current) ? current : cloneSettings(DEFAULT_SETTINGS)
    changed = normalized(mergeDeep(base, isPlainObject(patch) ? patch : {}))
    return changed
  }, { log: logger })
  return changed
}

/**
 * 返回给前端的设置：settings 本身不含密钥，这里只做深拷贝，
 * 避免调用方修改缓存或默认对象。
 */
export async function publicSettings(options = {}) {
  return cloneSettings(await readSettings(options))
}
