// 只读源码工具（T06 最小改造；T12 会继续调整适用范围）。
// 只保留 list_test_source、read_test_source 两个工具；宿主包在 apply() 内部再导入，
// 因此本模块在没有宿主的 Node 进程里也能被安全加载。
import { importDshPackage } from './dsh-resolve.mjs'
import { listSource, readSource } from './source.mjs'

export const sourceTools = ['list_test_source', 'read_test_source']

const sessionSources = new Map()

/** 登记某个会话可以读取的源码目录（只存内存，不读盘）。 */
export function registerSessionSource(sessionId, sourceDir) {
  if (typeof sessionId !== 'string' || !sessionId) throw new Error('登记源码目录时缺少会话 ID。')
  if (typeof sourceDir !== 'string' || !sourceDir) throw new Error('登记源码目录时缺少目录路径。')
  sessionSources.set(sessionId, sourceDir)
  return sourceDir
}

/** 取消会话与源码目录的关联。 */
export function unregisterSessionSource(sessionId) {
  sessionSources.delete(sessionId)
}

/** 查询会话的源码目录；没有登记时返回空字符串。 */
export function getSessionSource(sessionId) {
  return sessionSources.get(sessionId) ?? ''
}

const output = {
  schema: { type: 'object', additionalProperties: false, properties: {
    text: { type: 'string', required: true },
  } },
  render: (_args, value) => [{ type: 'text', text: value.text }],
}

function sessionIdOf(exec) {
  return exec?.agent?.session?.id ?? exec?.sessionId ?? ''
}

function sourceOf(exec) {
  if (typeof exec?.signal?.throwIfAborted === 'function') exec.signal.throwIfAborted()
  const sourceDir = getSessionSource(sessionIdOf(exec))
  if (!sourceDir) throw new Error('当前会话没有关联被测项目源码目录。')
  return sourceDir
}

export async function apply(ctx) {
  const { defineTool } = await importDshPackage('@deepseek-ai/dsh-tools')
  const when = ({ agent } = {}) => Boolean(getSessionSource(agent?.session?.id ?? agent?.id ?? ''))

  ctx.effect(() => ctx.tools.register(defineTool({
    name: sourceTools[0],
    description: 'List readable source paths within the selected test project. Use a keyword like login to narrow results.',
    parameters: { contains: { type: 'string', description: 'Optional path keyword. Case insensitive.' } },
    output,
    async execute(args, exec) {
      return { text: (await listSource(sourceOf(exec), args.contains || '')).join('\n') || '未找到匹配的可读源码。' }
    },
  }), { when }), 'zhice: list approved source')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: sourceTools[1],
    description: 'Read line-numbered source text using a relative path from list_test_source.',
    parameters: {
      file: { type: 'string', required: true, description: 'Relative source file path.' },
      start: { type: 'integer', description: 'First line to read (default 1).' },
      count: { type: 'integer', description: 'Maximum lines to read (1–200, default 120).' },
    },
    output,
    async execute(args, exec) {
      return { text: await readSource(sourceOf(exec), args.file, args.start, args.count) }
    },
  }), { when }), 'zhice: read approved source')
}
