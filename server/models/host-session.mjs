// 宿主会话封装（说明书 3.1 / T12）。
// 深度模式每次调用都新建一个只读会话：会话之间不共享上下文，避免两个页面的回复串在一起。
// 本文件只在真正调用时使用宿主 ctx 上的接口，不在模块顶层 import 宿主包。
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { log as defaultLog } from '../log.mjs'
import { resolveStateDir } from '../paths.mjs'
import { registerSessionSource, unregisterSessionSource } from '../../readonly-tools.mjs'

/** 深度模式会话使用的只读预设；与 host.mjs 的 READONLY_PRESET_ID 保持一致。 */
export const SESSION_PRESET_ID = 'dumate-readonly'
/** 深度分析默认超时：240 秒。 */
export const DEFAULT_DEEP_TIMEOUT_MS = 240_000

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function abortError(message) {
  const error = new Error(message)
  error.name = 'AbortError'
  return error
}

function isAbortError(error) {
  return Boolean(error) && (error.name === 'AbortError' || error.code === 'ABORT_ERR')
}

/** 从事件对象里取会话 ID：兼容 {id}、{session:{id}} 与 {sessionId} 三种形态。 */
function sessionIdOf(value) {
  return value?.id ?? value?.session?.id ?? value?.sessionId ?? ''
}

/** 取 assistant/message 的文本；带 tool-call 的中间消息不算最终回复。 */
function assistantTextOf(evt) {
  const data = evt?.data && typeof evt.data === 'object' ? evt.data : {}
  const message = data.message ?? evt?.message ?? data
  const content = message?.content
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  if (content.some(part => String(part?.type || '').includes('tool-call'))) return ''
  return content
    .filter(part => part && (part.type === 'text' || typeof part.text === 'string'))
    .map(part => String(part.text ?? ''))
    .join('\n')
    .trim()
}

/** 取 turn/end 的结束原因：兼容 {data:{reason}} 与 {reason}。 */
function turnReasonOf(evt) {
  const data = evt?.data && typeof evt.data === 'object' ? evt.data : {}
  return data.reason ?? evt?.reason ?? null
}

/**
 * 创建宿主会话管理器。
 * deps = { ctx, stateDir, now, log }；ctx 必须是宿主注入的上下文，缺少时 ask 抛错。
 */
export function createHostSession(deps = {}) {
  const ctx = deps.ctx ?? null
  const stateDir = typeof deps.stateDir === 'string' && deps.stateDir
    ? deps.stateDir
    : resolveStateDir()
  const log = deps.log ?? defaultLog

  /** 关闭宿主会话；没有关闭接口时保留会话，不伪造“已关闭”。 */
  async function closeSession(sessionId) {
    unregisterSessionSource(sessionId)
    const controller = ctx?.sessionController
    if (!controller) return
    const close = typeof controller.close === 'function'
      ? controller.close
      : (typeof controller.delete === 'function' ? controller.delete : null)
    if (!close) return
    try {
      await close.call(controller, { sessionId })
    } catch (error) {
      await log.warn('models', `关闭深度分析会话失败：${sessionId}`, { error: describeError(error) })
    }
  }

  /** 对外关闭接口：清登记并尝试关闭宿主会话。 */
  async function close(sessionId) {
    if (typeof sessionId !== 'string' || !sessionId) return
    await closeSession(sessionId)
  }

  /**
   * 发起一次深度分析，返回模型最终文本。
   * 超时或取消时拒绝，绝不把已经收到的半截回复当成成功结果。
   */
  async function ask(options = {}) {
    if (!ctx) {
      const error = new Error('当前环境没有宿主会话，无法使用深度分析。')
      error.code = 'MODEL_UNAVAILABLE'
      throw error
    }
    if (!ctx.sessionController
      || typeof ctx.sessionController.create !== 'function'
      || typeof ctx.sessionController.prompt !== 'function') {
      const error = new Error('当前宿主没有提供会话接口，无法使用深度分析。')
      error.code = 'MODEL_UNAVAILABLE'
      throw error
    }
    const sourceDir = typeof options.sourceDir === 'string' ? options.sourceDir.trim() : ''
    if (!sourceDir) throw new Error('深度分析缺少被测项目源码目录。')
    const prompt = typeof options.prompt === 'string' ? options.prompt : ''
    if (!prompt.trim()) throw new Error('深度分析缺少提示词。')
    const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.floor(options.timeoutMs)
      : DEFAULT_DEEP_TIMEOUT_MS
    const sessionId = randomUUID()
    const sessionPath = join(stateDir, 'tmp', 'sessions', sessionId)
    await mkdir(sessionPath, { recursive: true })

    const created = await ctx.sessionController.create({
      cwd: sessionPath,
      agentPreset: SESSION_PRESET_ID,
    })
    const createdId = sessionIdOf(created) || sessionIdOf(created?.session) || sessionId
    const session = ctx.sessions?.get?.(createdId) ?? created?.session ?? null
    if (session && typeof ctx.permissionPresets?.set === 'function') {
      try {
        ctx.permissionPresets.set(session, 'read-only')
      } catch (error) {
        await log.warn('models', `设置深度分析会话权限失败：${createdId}`, { error: describeError(error) })
      }
    }
    registerSessionSource(createdId, sourceDir)

    const baseTitle = '智测工坊 · 后台分析 · '
    const pageTitle = typeof options.title === 'string' && options.title.trim()
      ? options.title.trim()
      : '页面'
    if (typeof ctx.sessionController.rename === 'function') {
      try {
        await ctx.sessionController.rename({ sessionId: createdId, title: baseTitle + pageTitle })
      } catch (error) {
        await log.warn('models', `设置深度分析会话标题失败：${createdId}`, { error: describeError(error) })
      }
    }

    return await new Promise((resolve, reject) => {
      let settled = false
      let lastText = ''
      const abortController = new AbortController()
      const timer = setTimeout(() => {
        const seconds = Math.max(1, Math.round(timeoutMs / 1000))
        void finish('reject', new Error(`深度分析超时（超过 ${seconds} 秒），本页没有生成用例。`), true)
      }, timeoutMs)

      function dispose() {
        clearTimeout(timer)
        disposeListener()
        unregisterSessionSource(createdId)
        if (typeof options.signal?.removeEventListener === 'function') {
          options.signal.removeEventListener('abort', onAbort)
        }
      }

      async function finish(kind, value, needCancel) {
        if (settled) return
        settled = true
        dispose()
        if (needCancel) {
          abortController.abort()
          if (typeof ctx.sessionController.cancel === 'function') {
            try {
              await ctx.sessionController.cancel({ sessionId: createdId })
            } catch (error) {
              await log.warn('models', `取消深度分析会话失败：${createdId}`, { error: describeError(error) })
            }
          }
        }
        await closeSession(createdId)
        if (kind === 'resolve') resolve(value)
        else reject(value)
      }

      function onAbort() {
        void finish('reject', abortError('深度分析已取消，本页没有生成用例。'), true)
      }

      const handler = (evtSession, evt) => {
        if (settled) return
        if (sessionIdOf(evtSession) !== createdId) return
        if (!evt || typeof evt !== 'object') return
        if (evt.type === 'assistant/message') {
          const text = assistantTextOf(evt)
          if (text) lastText = text
          return
        }
        if (evt.type !== 'turn/end') return
        const reason = turnReasonOf(evt)
        const kind = typeof reason?.kind === 'string' ? reason.kind : ''
        if (kind === 'completed') {
          if (!lastText.trim()) {
            void finish('reject', new Error('模型没有返回内容，本页没有生成用例。'))
            return
          }
          void finish('resolve', lastText)
          return
        }
        const message = kind === 'cancelled'
          ? '深度分析已取消，本页没有生成用例。'
          : `深度分析没有正常结束（${kind || '未知原因'}），本页没有生成用例。`
        void finish('reject', new Error(message))
      }

      const disposeListener = typeof ctx.on === 'function'
        ? ctx.on('session/event', handler, { global: true })
        : () => {}

      if (options.signal) {
        if (options.signal.aborted === true) {
          onAbort()
          return
        }
        options.signal.addEventListener('abort', onAbort, { once: true })
      }

      const requestId = randomUUID()
      let promptResult
      try {
        promptResult = ctx.sessionController.prompt(
          {
            requestId,
            sessionId: createdId,
            mode: 'queue',
            content: [{ type: 'text', text: prompt }],
          },
          abortController.signal,
        )
      } catch (error) {
        void finish('reject', new Error(`深度分析启动失败：${describeError(error)}`), true)
        return
      }
      Promise.resolve(promptResult).catch(error => {
        if (settled) return
        const message = isAbortError(error)
          ? '深度分析已取消，本页没有生成用例。'
          : `深度分析启动失败：${describeError(error)}`
        void finish('reject', new Error(message), true)
      })
    })
  }

  return { ask, close }
}
