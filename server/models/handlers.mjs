// 模型与设置 action 的处理器（说明书 6.4 / T14 / T15）。
// 路由文件只登记 action，参数结构、确认令牌校验与业务细节放在这里。
import { confirmStore as defaultConfirmStore } from '../confirm.mjs'
import { AppError } from '../errors.mjs'
import { mergeDeep, mergeSettings, publicSettings, readSettings } from '../store/settings.mjs'
import {
  consentPreview,
  customBalance,
  grantHostBalance,
  hostBalance,
} from './balance.mjs'
import { testModelConnection } from './call.mjs'
import {
  deleteCustomModel,
  normalizeLimit,
  saveCustomModel,
  setCustomModelEnabled,
} from './custom.mjs'
import { cards, saveRouting } from './pool.mjs'

const LIMIT_SCHEMA = {
  type: 'object',
  optional: true,
  properties: {
    tokens: { type: 'int', min: 0, max: Number.MAX_SAFE_INTEGER, optional: true },
    reset: { type: 'enum', values: ['none', 'daily', 'monthly'], optional: true },
  },
}

const WRITE_REQUEST_MODES = ['never', 'ask', 'always']

function badInput(message, hint = '请检查参数后重试。') {
  return new AppError('BAD_INPUT', message, hint)
}

function validateTimeZone(value) {
  if (typeof value !== 'string') throw badInput('参数 timezone 必须是字符串。', '请填写 IANA 时区名称。')
  const text = value.trim()
  if (!text) return ''
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: text })
  } catch (error) {
    throw badInput(`时区名称无效：${text}。`, '请填写 IANA 时区名称，例如 Asia/Shanghai。')
  }
  return text
}

/**
 * 模型相关 action。
 * deps: { ctx, fetchImpl, confirm }；ctx 用于 models.list 的宿主卡片与宿主模型的余额/连接测试。
 */
export function modelsHandlers(deps = {}) {
  const ctx = deps.ctx ?? null
  const fetchImpl = deps.fetchImpl
  const confirm = deps.confirm ?? defaultConfirmStore
  const listCards = async () => await cards({ ctx })

  return {
    'models.list': {
      kind: 'sync',
      params: {},
      handler: listCards,
    },
    'models.updateCustom': {
      kind: 'sync',
      params: {
        op: { type: 'enum', values: ['save', 'delete', 'enable', 'disable'] },
        id: { type: 'string', min: 0, max: 64, optional: true },
        name: { type: 'string', min: 0, max: 40, optional: true },
        baseUrl: { type: 'string', min: 0, max: 2048, optional: true },
        model: { type: 'string', min: 0, max: 100, optional: true },
        apiKey: { type: 'string', min: 0, max: 500, optional: true },
        limit: LIMIT_SCHEMA,
      },
      async handler({ op, id, name, baseUrl, model, apiKey, limit }) {
        if (op === 'save') {
          await saveCustomModel({ id, name, baseUrl, model, apiKey, limit })
        } else {
          if (!id) throw badInput('删除或启停模型时必须提供模型 ID。', '请刷新模型列表后重试。')
          if (op === 'delete') await deleteCustomModel(id)
          else await setCustomModelEnabled(id, op === 'enable')
        }
        return await listCards()
      },
    },
    'models.updateHost': {
      kind: 'sync',
      params: {
        use: { type: 'bool', optional: true },
        label: { type: 'string', min: 0, max: 80, optional: true },
        limit: LIMIT_SCHEMA,
      },
      async handler({ use, label, limit }) {
        const settings = await readSettings()
        const patch = {}
        if (use !== undefined) patch.useHostModel = use
        if (label !== undefined) patch.hostModelLabel = label.trim()
        if (limit !== undefined) patch.hostLimit = normalizeLimit(limit, settings.models.hostLimit)
        if (Object.keys(patch).length > 0) await mergeSettings({ models: patch })
        return await listCards()
      },
    },
    'models.test': {
      kind: 'sync',
      params: { id: { type: 'string', min: 1, max: 40 } },
      async handler({ id }) {
        return await testModelConnection({ id, ctx, fetchImpl })
      },
    },
    'models.saveRouting': {
      kind: 'sync',
      params: { routing: { type: 'object' } },
      async handler({ routing }) {
        return await saveRouting(routing)
      },
    },
    'models.balance': {
      kind: 'sync',
      params: {
        id: { type: 'string', min: 1, max: 40 },
        refresh: { type: 'bool', optional: true },
      },
      async handler({ id, refresh }) {
        if (id === 'host') return await hostBalance({ ctx, refresh, fetchImpl })
        return await customBalance({ id, refresh, fetchImpl })
      },
    },
    'models.hostBalanceConsentPreview': {
      kind: 'sync',
      params: {},
      async handler() {
        const preview = await consentPreview({ ctx })
        // 令牌只绑定“授权”这个动作；真正授权时必须消费同一个令牌（R6）。
        const confirmToken = confirm.issue({
          action: 'models.hostBalanceConsent',
          payload: { grant: true },
        })
        return { ...preview, confirmToken }
      },
    },
    'models.hostBalanceConsent': {
      kind: 'sync',
      params: {
        grant: { type: 'bool' },
        confirmToken: { type: 'string', min: 1, max: 128, optional: true },
      },
      async handler({ grant, confirmToken }) {
        if (grant === true) {
          if (!confirm || typeof confirm.consume !== 'function') {
            throw new AppError('CONFIRM_REQUIRED', '确认已过期，请重新打开确认框。', '请重新打开确认框。')
          }
          confirm.consume(confirmToken, {
            action: 'models.hostBalanceConsent',
            payload: { grant: true },
          })
        }
        return await grantHostBalance({ grant, ctx, fetchImpl })
      },
    },
  }
}

/**
 * settings.update：合并写入设置。
 * 把 safety.allowWriteRequests 改成 always 时，必须带上有效的确认令牌（R6）。
 */
export function settingsHandlers(deps = {}) {
  const confirm = deps.confirm ?? null

  return {
    'settings.update': {
      kind: 'sync',
      params: {
        safety: { type: 'object', optional: true },
        gateDefault: { type: 'enum', values: ['off', 'warn', 'strict'], optional: true },
        concurrency: { type: 'int', min: 1, max: 6, optional: true },
        timezone: { type: 'string', min: 0, max: 64, optional: true },
        confirmToken: { type: 'string', min: 1, max: 128, optional: true },
      },
      async handler({ safety, gateDefault, concurrency, timezone, confirmToken }) {
        const patch = {}
        if (safety !== undefined) {
          if (!safety || typeof safety !== 'object' || Array.isArray(safety)) {
            throw badInput('参数 safety 必须是对象。', '请刷新设置页后重试。')
          }
          if (safety.allowWriteRequests !== undefined && !WRITE_REQUEST_MODES.includes(safety.allowWriteRequests)) {
            throw badInput('参数 safety.allowWriteRequests 只能是 never、ask 或 always。', '请重新选择后保存。')
          }
          patch.safety = safety
        }
        if (gateDefault !== undefined) patch.gateDefault = gateDefault
        if (concurrency !== undefined) {
          // 说明书 5.3.1 把并发上限放在 settings.models.concurrency，6.4 的 settings.update
          // 只暴露一个 concurrency 参数；这里同时写两处，保证模型池实际读到新值。
          patch.concurrency = concurrency
          patch.models = { concurrency }
        }
        if (timezone !== undefined) patch.timezone = validateTimeZone(timezone)
        if (Object.keys(patch).length === 0) return await publicSettings()

        const current = await readSettings()
        const next = mergeDeep(current, patch)
        if (next.safety.allowWriteRequests === 'always' && current.safety.allowWriteRequests !== 'always') {
          if (!confirm || typeof confirm.consume !== 'function') {
            throw new AppError('CONFIRM_REQUIRED', '确认已过期，请重新打开确认框。', '请重新打开确认框。')
          }
          confirm.consume(confirmToken, { action: 'settings.update', payload: patch })
        }
        await mergeSettings(patch)
        return await publicSettings()
      },
    },
  }
}
