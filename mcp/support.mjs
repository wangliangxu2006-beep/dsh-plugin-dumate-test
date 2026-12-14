// MCP Server 共用支撑：stdio 纯净、任务控制、错误脱敏、项目读取。
// 只做协议与胶水层，业务能力全部来自 ../server 下的既有模块。
import { AppError, isAppError } from '../server/errors.mjs'
import { sanitizePayload } from '../server/sanitize.mjs'
import { resolveStateDir } from '../server/paths.mjs'
import { getProject } from '../server/store/projects.mjs'
import { getRun } from '../server/review/run.mjs'

/** 单次工具调用最多回传的明细条数，避免把协议消息撑得过大。 */
export const MAX_DETAIL_ITEMS = 50

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

/** 写一行诊断信息到 stderr。stdio 模式下 stdout 只允许放 JSON-RPC 消息。 */
export function stderrLine(scope, message) {
  process.stderr.write('[zhice-mcp] ' + scope + '：' + message + '\n')
}

function formatPart(value) {
  if (typeof value === 'string') return value
  if (value instanceof Error) return value.message
  try {
    return JSON.stringify(value)
  } catch (error) {
    return String(value)
  }
}

/**
 * 把 console.log / info / debug / trace 全部改写到 stderr。
 * 第三方模块或调试代码误用 console.log 时也不会污染 MCP 协议输出。
 */
export function guardStdout() {
  const toStderr = (...parts) => {
    process.stderr.write(parts.map(formatPart).join(' ') + '\n')
  }
  console.log = toStderr
  console.info = toStderr
  console.debug = toStderr
  console.trace = toStderr
  return toStderr
}

/** 当前状态目录；所有工具都在返回值里带上它，便于确认数据落点。 */
export function stateDirOf() {
  return resolveStateDir()
}

/** 校验并读取项目；不存在时给出可操作的中文错误。 */
export async function requireProject(projectId) {
  const id = textOf(projectId).trim()
  if (!id) {
    throw new AppError('BAD_INPUT', '缺少项目 ID。', '请先调用 zhice_list_projects 查看可用项目。')
  }
  if (!/^p_[a-z0-9]{10}$/.test(id)) {
    throw new AppError('BAD_INPUT', '项目 ID 不合法。', '请从 zhice_list_projects 返回的列表里重新选择项目。')
  }
  const project = await getProject(id)
  if (!project) {
    throw new AppError('NOT_FOUND', '项目不存在。', '请先调用 zhice_list_projects 查看可用项目。')
  }
  return project
}

/** 读必填字符串参数。 */
export function requireString(args, key, label) {
  const value = textOf(args?.[key]).trim()
  if (!value) {
    throw new AppError('BAD_INPUT', '缺少' + label + '。', '请检查工具参数后重试。')
  }
  return value
}

/** 读可选字符串参数；空字符串视为未提供。 */
export function optionalString(args, key) {
  const value = textOf(args?.[key]).trim()
  return value || ''
}

/** 读字符串数组参数，去重并限制数量。 */
export function stringList(args, key, label, max = 200) {
  const raw = args?.[key]
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    throw new AppError('BAD_INPUT', label + '必须是字符串数组。', '请检查工具参数后重试。')
  }
  const list = []
  for (const item of raw) {
    const value = textOf(item).trim()
    if (value && !list.includes(value)) list.push(value)
  }
  if (list.length > max) {
    throw new AppError('BAD_INPUT', label + '一次最多 ' + max + ' 项。', '请分批调用。')
  }
  return list
}

/**
 * 任务控制对象：满足 server 内各 run 函数对 ctl 的最小契约
 * （signal / isCancelled / progress / log / setResultRef）。
 * 进度与日志同步写到 stderr，客户端能在终端里看到执行过程。
 */
export function makeCtl(scope = 'task') {
  const logs = []
  const ctl = {
    signal: undefined,
    isCancelled: () => false,
    logs,
    resultRef: '',
    lastProgress: { done: 0, current: '' },
    progress(done, current) {
      ctl.lastProgress = { done: Number(done) || 0, current: textOf(current) }
      const line = ctl.lastProgress.current ? '（' + ctl.lastProgress.current + '）' : ''
      stderrLine(scope, '进度 ' + ctl.lastProgress.done + line)
    },
    log(line) {
      const value = textOf(line).trim()
      if (!value) return
      logs.push(value)
      if (logs.length > 300) logs.shift()
      stderrLine(scope, value)
    },
    setResultRef(ref) {
      ctl.resultRef = textOf(ref)
    },
  }
  return ctl
}

/**
 * 就地执行队列：实现 tasks/queue.mjs 里 submit 的契约，但同步跑完再返回。
 * 这样 CLI 场景不产生后台任务文件，也不会与桌面端的任务队列争抢同一项目。
 */
export function inlineQueue(scope = 'task') {
  let counter = 0
  return {
    async submit(job) {
      if (!job || typeof job.run !== 'function') {
        throw new AppError('INTERNAL', '任务缺少执行函数。', '请把日志文件提供给开发者。')
      }
      counter += 1
      const id = 'mcp_' + Date.now() + '_' + counter
      const ctl = makeCtl(scope)
      stderrLine(scope, '开始：' + textOf(job.label))
      let result
      try {
        result = await job.run(ctl)
      } catch (error) {
        if (error && typeof error === 'object') error.mcpTaskId = id
        throw error
      }
      stderrLine(scope, '结束：' + textOf(job.label))
      return {
        id,
        projectId: textOf(job.projectId),
        kind: textOf(job.kind),
        label: textOf(job.label),
        status: textOf(result?.status) || 'succeeded',
        progress: { done: ctl.lastProgress.done, total: Number(job.total) || 0, current: ctl.lastProgress.current },
        resultRef: ctl.resultRef,
        error: null,
        logs: ctl.logs,
        result,
      }
    },
    registerRecover() {
      return undefined
    },
    async recover() {
      return { recovered: 0 }
    },
    async get() {
      return null
    },
    async list() {
      return []
    },
    async cancel() {
      return { cancelled: false }
    },
  }
}

/**
 * 直通确认令牌：MCP 工具要求显式 confirm:true 才走到这里，
 * 该参数本身就是这次写入的人工确认，因此不再签发第二枚令牌。
 */
export function passThroughConfirm() {
  return {
    issue: () => 'mcp-confirm',
    consume: () => true,
  }
}

/** 把任意异常整理成 { code, message, hint }；不改写原始错误。 */
export function describeError(error) {
  if (isAppError(error)) {
    return { code: String(error.code || 'INTERNAL'), message: textOf(error.message), hint: textOf(error.hint) }
  }
  const message = error instanceof Error ? error.message : String(error ?? '')
  return { code: 'INTERNAL', message: message || '未知错误。', hint: '请查看 E:\\zhice-data\\logs 下的日志文件。' }
}

/** 成功结果：脱敏后序列化成结构化 JSON 文本。 */
export function toolResult(payload) {
  return { content: [{ type: 'text', text: JSON.stringify(sanitizePayload(payload), null, 2) }], isError: false }
}

/** 失败结果：可读中文错误 + isError，绝不让进程退出。 */
export function toolError(error) {
  const detail = describeError(error)
  const payload = { ok: false, error: detail }
  return { content: [{ type: 'text', text: JSON.stringify(sanitizePayload(payload), null, 2) }], isError: true }
}

/** 最近一次评审运行；没有记录时返回 null 而不是抛错。 */
export async function latestReviewRun(projectId, log) {
  try {
    return await getRun(projectId, '', { log })
  } catch (error) {
    if (isAppError(error) && error.code === 'NOT_FOUND') return null
    throw error
  }
}

/** 取最近一次运行里的用例结果条目。 */
export function resultEntriesOf(run) {
  const results = run && typeof run.results === 'object' && run.results ? run.results : {}
  return Object.entries(results)
}

/** 运行记录里第一条失败用例的编号，供缺陷推送默认值使用。 */
export function firstFailedCaseId(run) {
  for (const [caseId, result] of resultEntriesOf(run)) {
    if (textOf(result?.status) === 'failed') return caseId
  }
  return ''
}
