// 模拟 DeepSeek Harness 宿主 ctx：测试不依赖宿主即可运行。
//
// 业务模块只通过参数拿到 ctx，不在模块顶层 import 宿主包。这里按宿主实际用到的接口实现最小版本：
//   ctx.llm.stream / listProviders / listModels / getProviderConfig
//   ctx.agentDefaultModel.currentSelection
//   ctx.sessionController.create / prompt / cancel / rename
//   ctx.sessions.get / create / list
//   ctx.agentPresets.register / presetForSession
//   ctx.permissionPresets.set
//   ctx.tools.register / restrict
//   ctx.on(event, cb, opts)  -> dispose
//   ctx.connection.fetch.register({ path, methods, requestBody, fetch })
//   ctx.effect(fn, label)
//
// 模型回复：options.replies 是队列；options.replyHandler(call, state) 可完全接管。
// 会话回复：options.sessionReplies 同上，用于深度模式。
import { randomUUID } from 'node:crypto'

const ABORT_MESSAGE = '操作已取消'

export function fakeAbortError() {
  const error = new Error(ABORT_MESSAGE)
  error.name = 'AbortError'
  error.code = 'ABORT_ERR'
  return error
}

function textOfContent(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map(part => {
      if (typeof part === 'string') return part
      if (part && typeof part.text === 'string') return part.text
      return ''
    })
    .filter(Boolean)
    .join('\n')
}

function textOfMessages(messages) {
  if (!Array.isArray(messages)) return ''
  return messages
    .map(message => textOfContent(message?.content ?? message))
    .filter(Boolean)
    .join('\n')
}

/** 把一段文本拆成多个增量块，模拟流式输出 */
function splitChunks(text, size = 24) {
  const parts = []
  for (let index = 0; index < text.length; index += size) {
    parts.push(text.slice(index, index + size))
  }
  return parts
}

function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') return { promptTokens: 0, completionTokens: 0 }
  const pick = (...names) => {
    for (const name of names) {
      const value = Number(raw[name])
      if (Number.isFinite(value) && value >= 0) return Math.floor(value)
    }
    return 0
  }
  return {
    promptTokens: pick('promptTokens', 'prompt_tokens', 'inputTokens', 'input_tokens'),
    completionTokens: pick('completionTokens', 'completion_tokens', 'outputTokens', 'output_tokens'),
  }
}

function makeSessions(created) {
  return {
    get(id) {
      return created.get(id) || null
    },
    has(id) {
      return created.has(id)
    },
    set(session) {
      created.set(session.id, session)
      return session
    },
    delete(id) {
      return created.delete(id)
    },
    list() {
      return [...created.values()]
    },
    values() {
      return created.values()
    },
  }
}

/**
 * 创建假 ctx。
 * @param {object} options
 * @param {string|object|Error|Function} [options.defaultReply] 默认模型回复；对象可带 { text, usage, finishKind, error }
 * @param {Array} [options.replies] 模型回复队列（按调用顺序消费）；元素可以是函数 (call, state) => 回复
 * @param {Function} [options.replyHandler] 模型回复处理器，优先于 replies
 * @param {Array} [options.sessionReplies] 深度模式会话回复队列
 * @param {Function} [options.sessionReplyHandler] 会话回复处理器
 * @param {boolean} [options.hangSessions] 会话收到 prompt 后永不结束（用于超时测试）
 * @param {object} [options.selection] 宿主默认模型
 * @param {object} [options.providerConfig] getProviderConfig 返回的配置
 * @param {Array} [options.providers] listProviders 的返回值
 */
export function createFakeCtx(options = {}) {
  const createdSessions = new Map()
  const listeners = new Map()
  const state = {
    selection: {
      provider: options.selection?.provider ?? 'fake',
      model: options.selection?.model ?? 'fake-1',
    },
    defaultReply: options.defaultReply ?? '{"ok":true}',
    replies: Array.isArray(options.replies) ? [...options.replies] : [],
    replyHandler: typeof options.replyHandler === 'function' ? options.replyHandler : null,
    sessionReplies: Array.isArray(options.sessionReplies) ? [...options.sessionReplies] : [],
    sessionReplyHandler: typeof options.sessionReplyHandler === 'function' ? options.sessionReplyHandler : null,
    hangSessions: options.hangSessions === true,
    sessionPromptDelayMs: Number.isFinite(options.sessionPromptDelayMs) ? options.sessionPromptDelayMs : 0,
    providerConfig: options.providerConfig ?? {
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'fake-host-key',
    },
    providers: options.providers ?? [{ id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1' }],
    streamCalls: [],
    prompts: [],
    sessionPrompts: [],
    createdSessions: [],
    presetRegistrations: [],
    toolRegistrations: [],
    toolRestrictions: [],
    permissionSets: [],
    routes: new Map(),
    effects: [],
    events: [],
    hostKeyReads: 0,
    providerConfigReads: 0,
    sessionCancels: [],
    sessionRenames: [],
    sessionCloses: [],
  }

  function nextModelReply(call) {
    if (state.replyHandler) return state.replyHandler(call, state)
    if (state.replies.length > 0) {
      const item = state.replies.shift()
      return typeof item === 'function' ? item(call, state) : item
    }
    return state.defaultReply
  }

  function nextSessionReply(call) {
    if (state.sessionReplyHandler) return state.sessionReplyHandler(call, state)
    if (state.sessionReplies.length > 0) {
      const item = state.sessionReplies.shift()
      return typeof item === 'function' ? item(call, state) : item
    }
    return typeof state.defaultReply === 'string' ? state.defaultReply : 'OK'
  }

  async function* streamModel(call) {
    state.streamCalls.push(call)
    state.prompts.push(textOfMessages(call?.messages))
    if (call?.signal?.aborted) throw fakeAbortError()
    const reply = nextModelReply(call)
    if (reply instanceof Error) throw reply
    if (reply && reply.error) throw reply.error
    const text = typeof reply === 'string' ? reply : String(reply?.text ?? '')
    for (const part of splitChunks(text)) {
      if (call?.signal?.aborted) throw fakeAbortError()
      yield { type: 'text', text: part }
    }
    const usage = normalizeUsage(reply && typeof reply === 'object' ? reply.usage : null)
    yield { type: 'usage', usage }
    const finishKind = (reply && typeof reply === 'object' && reply.finishKind) || 'stop'
    if (finishKind === 'error') {
      const failure = reply?.failure ?? { message: '模拟模型错误' }
      yield { type: 'finish', kind: 'error', failure }
      return
    }
    yield { type: 'finish', kind: finishKind, reason: finishKind }
  }

  function emit(eventName, ...args) {
    state.events.push({ type: eventName, at: Date.now() })
    const handlers = listeners.get(eventName)
    if (!handlers) return
    for (const handler of [...handlers]) handler(...args)
  }

  const toolApi = {
    register(tool) {
      state.toolRegistrations.push(tool)
      return () => {}
    },
    restrict(payload) {
      state.toolRestrictions.push(payload)
    },
    list() {
      return state.toolRegistrations.slice()
    },
  }

  const sessionController = {
    async create(payload = {}) {
      const sessionId = payload.sessionId ?? `sess-${randomUUID()}`
      const session = {
        id: sessionId,
        sessionId,
        cwd: payload.cwd ?? '',
        agentPreset: payload.agentPreset ?? '',
        title: payload.title ?? '',
      }
      createdSessions.set(sessionId, session)
      state.createdSessions.push(session)
      return { sessionId, agentPreset: session.agentPreset, session }
    },
    async prompt(payload = {}, signal) {
      const session = createdSessions.get(payload.sessionId)
      if (!session) throw new Error(`会话不存在：${payload.sessionId}`)
      const call = { ...payload, session }
      state.sessionPrompts.push({
        sessionId: payload.sessionId,
        requestId: payload.requestId ?? '',
        text: textOfContent(payload.content),
      })
      const reply = nextSessionReply(call)
      const deliver = () => {
        if (state.hangSessions) return
        if (signal?.aborted) {
          emit('session/event', session, { type: 'turn/end', data: { reason: { kind: 'cancelled' } } })
          return
        }
        if (reply instanceof Error) {
          emit('session/event', session, { type: 'session/error', data: { message: reply.message } })
          emit('session/event', session, { type: 'turn/end', data: { reason: { kind: 'error', message: reply.message } } })
          return
        }
        const text = typeof reply === 'string' ? reply : String(reply?.text ?? '')
        for (const toolCall of Array.isArray(reply?.toolCalls) ? reply.toolCalls : []) {
          emit('session/event', session, { type: 'tool/call', data: { name: toolCall } })
        }
        emit('session/event', session, {
          type: 'assistant/message',
          data: { message: { content: [{ type: 'text', text }] } },
        })
        emit('session/event', session, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
      }
      if (state.sessionPromptDelayMs > 0) {
        setTimeout(deliver, state.sessionPromptDelayMs)
      } else {
        queueMicrotask(deliver)
      }
      return { accepted: true }
    },
    async cancel(payload = {}) {
      state.sessionCancels.push(payload.sessionId ?? '')
      const session = createdSessions.get(payload.sessionId)
      if (session && !state.hangSessions) {
        emit('session/event', session, { type: 'turn/end', data: { reason: { kind: 'cancelled' } } })
      }
      return true
    },
    async rename(payload = {}) {
      state.sessionRenames.push(payload)
      const session = createdSessions.get(payload.sessionId)
      if (session) session.title = payload.title ?? session.title
      return true
    },
    async close(payload = {}) {
      state.sessionCloses.push(payload.sessionId ?? '')
      createdSessions.delete(payload.sessionId)
      return true
    },
  }

  const llm = {
    stream(call) {
      return streamModel(call)
    },
    listProviders() {
      return state.providers
    },
    listModels(providerId) {
      return [{ id: state.selection.model, provider: providerId ?? state.selection.provider }]
    },
    getProviderConfig(providerId) {
      state.providerConfigReads += 1
      const keyed = options.providerConfigs && providerId ? options.providerConfigs[providerId] : null
      return { ...(keyed ?? state.providerConfig) }
    },
  }

  const agentPresets = {
    async register(preset) {
      state.presetRegistrations.push(preset)
      return async () => {}
    },
    presetForSession(session) {
      const found = createdSessions.get(session?.id ?? session?.sessionId)
      return found?.agentPreset ?? ''
    },
  }

  const ctx = {
    llm,
    agentDefaultModel: {
      currentSelection() {
        return { ...state.selection }
      },
    },
    sessions: makeSessions(createdSessions),
    sessionController,
    agentPresets,
    permissionPresets: {
      set(session, name) {
        state.permissionSets.push({ sessionId: session?.id ?? session?.sessionId ?? '', name })
      },
    },
    tools: toolApi,
    on(eventName, handler) {
      if (!listeners.has(eventName)) listeners.set(eventName, new Set())
      listeners.get(eventName).add(handler)
      return () => {
        listeners.get(eventName)?.delete(handler)
      }
    },
    effect(fn, label) {
      state.effects.push({ fn, label })
      return () => {}
    },
    connection: {
      fetch: {
        register(spec) {
          state.routes.set(spec.path, spec)
          return () => {
            state.routes.delete(spec.path)
          }
        },
      },
    },
    workspaceRegistry: {
      list() {
        return []
      },
      get() {
        return null
      },
    },
  }

  // 测试专用句柄：不参与业务逻辑
  ctx.__fake = { state, emit, sessions: createdSessions, listeners }
  return ctx
}

/** 便捷：取最后一次模型调用的提示词 */
export function lastPrompt(ctx) {
  const prompts = ctx.__fake?.state.prompts ?? []
  return prompts.length > 0 ? prompts[prompts.length - 1] : ''
}

/** 便捷：让假 ctx 的下一次模型回复返回指定文本 */
export function pushReply(ctx, reply) {
  ctx.__fake.state.replies.push(reply)
}
