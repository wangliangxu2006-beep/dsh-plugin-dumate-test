// 后台任务队列（说明书 5.6 / T05）。
// 长操作从这里变成可查询、可取消、可恢复的任务：提交时校验并发并立即写任务文件，
// 执行中按节流写进度，插件重启时用 recover() 把未完成的任务标记为 interrupted。
// 只使用 Node 内置模块（R1）；任务文件统一经 server/store/json-file.mjs 原子写入。
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { AppError } from '../errors.mjs'
import { log as defaultLogger } from '../log.mjs'
import { resolveStateDir } from '../paths.mjs'
import { readJson, writeJson } from '../store/json-file.mjs'

/** 任务文件顶层版本号 */
export const SCHEMA_VERSION = 2
/** logTail 最多保留的行数 */
export const LOG_TAIL_LIMIT = 50
/** list 最多返回的任务数 */
export const LIST_LIMIT = 20
/** 进度与日志写盘的最小间隔（毫秒） */
export const PROGRESS_WRITE_INTERVAL_MS = 1000
/** 全局任务（runtime.install）使用的并发作用域 */
export const GLOBAL_SCOPE = '__global__'
/** 全局任务的 kind */
export const GLOBAL_KIND = 'runtime.install'
/** 全部任务状态 */
export const TASK_STATUSES = Object.freeze([
  'queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled', 'interrupted',
])
/** 终态：进入后不再改变状态 */
export const TERMINAL_STATUSES = Object.freeze(['succeeded', 'partial', 'failed', 'cancelled', 'interrupted'])
/** 说明书 5.6 列出的任务类型（保留导出，供路由校验时参考） */
export const TASK_KINDS = Object.freeze([
  'design.scan', 'design.generate', 'apitest.scan', 'apitest.run', 'apitest.diagnose',
  'review.steps', 'review.run', 'report.generate', 'runtime.install',
])

const TERMINAL_SET = new Set(TERMINAL_STATUSES)

function pad2(value) {
  return String(value).padStart(2, '0')
}

/** UTC 时间戳：YYYYMMDDTHHMMSS */
function formatUtcStamp(date) {
  const day = `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`
  return `${day}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}`
}

/** 日志行前缀：本地时间 HH:MM:SS */
function formatClock(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function isTerminal(status) {
  return TERMINAL_SET.has(status)
}

function normalizeInteger(value, fallback = 0) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(0, Math.floor(number))
}

function normalizeError(error) {
  if (error instanceof AppError) return { code: error.code, message: error.message }
  return { code: 'INTERNAL', message: error instanceof Error ? error.message : String(error) }
}

/** 由磁盘内容还原一条任务记录，字段缺失时给保守默认值 */
function hydrateTask(raw) {
  const progress = raw.progress && typeof raw.progress === 'object' ? raw.progress : {}
  const error = raw.error && typeof raw.error === 'object'
    ? {
        code: typeof raw.error.code === 'string' ? raw.error.code : 'INTERNAL',
        message: typeof raw.error.message === 'string' ? raw.error.message : '',
      }
    : null
  const rawStatus = typeof raw.status === 'string' ? raw.status : ''
  const status = TASK_STATUSES.includes(rawStatus) ? rawStatus : 'interrupted'
  return {
    schemaVersion: SCHEMA_VERSION,
    id: typeof raw.id === 'string' ? raw.id : '',
    projectId: typeof raw.projectId === 'string' ? raw.projectId : '',
    kind: typeof raw.kind === 'string' ? raw.kind : '',
    label: typeof raw.label === 'string' ? raw.label : '',
    status,
    progress: {
      done: normalizeInteger(progress.done, 0),
      total: normalizeInteger(progress.total, 0),
      current: typeof progress.current === 'string' ? progress.current : '',
    },
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : '',
    finishedAt: typeof raw.finishedAt === 'string' ? raw.finishedAt : '',
    resultRef: typeof raw.resultRef === 'string' ? raw.resultRef : '',
    error,
    logTail: Array.isArray(raw.logTail)
      ? raw.logTail.filter(line => typeof line === 'string').slice(-LOG_TAIL_LIMIT)
      : [],
    // 以下字段只存在于内存，不写盘
    controller: null,
    progressTimer: null,
    lastProgressAt: Number.NEGATIVE_INFINITY,
    closed: isTerminal(status),
  }
}

/** 对外返回的纯数据快照；调用方拿到后修改不会影响队列内部状态 */
function snapshotTask(task) {
  return {
    schemaVersion: task.schemaVersion,
    id: task.id,
    projectId: task.projectId,
    kind: task.kind,
    label: task.label,
    status: task.status,
    progress: { done: task.progress.done, total: task.progress.total, current: task.progress.current },
    createdAt: task.createdAt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
    resultRef: task.resultRef,
    error: task.error ? { code: task.error.code, message: task.error.message } : null,
    logTail: [...task.logTail],
  }
}

/** 稳定的倒序比较：createdAt 新的在前，同一毫秒按 id 兜底，保证结果确定 */
function compareByCreatedDesc(left, right) {
  if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? 1 : -1
  if (left.id === right.id) return 0
  return left.id < right.id ? 1 : -1
}

/**
 * 包一层日志适配器：调用方可以只注入 warn/err；缺失的级别在 warn/err 时退回控制台，
 * debug/info 丢弃。writeJson 需要按级别调用日志，所以这里必须提供完整方法。
 */
function createLoggerAdapter(custom) {
  const source = custom ?? defaultLogger
  const adapter = {}
  for (const level of ['debug', 'info', 'warn', 'err']) {
    adapter[level] = (scope, message, extra) => {
      const fn = source && typeof source[level] === 'function' ? source[level] : null
      if (fn) {
        try {
          return fn.call(source, scope, message, extra)
        } catch (error) {
          console.error(`[zhice] ${scope} 日志写入失败：${describeError(error)}`)
          return undefined
        }
      }
      if (level === 'warn' || level === 'err') {
        const suffix = extra === undefined ? '' : ` ${JSON.stringify(extra)}`
        console.error(`[zhice] ${scope}：${message}${suffix}`)
      }
      return undefined
    }
  }
  return adapter
}

/**
 * 创建任务队列实例。
 * @param {object} options
 * @param {string} options.stateDir 状态目录；缺省用 resolveStateDir()
 * @param {() => Date|number|string} options.now 可注入时钟（测试用）
 * @param {{warn?: Function, err?: Function, debug?: Function, info?: Function}} options.logger 日志实现
 * @param {(task: object, reason: string) => void} options.onPersist 写盘观察回调（测试用）
 */
export function createTaskQueue(options = {}) {
  const stateDirOption = typeof options.stateDir === 'string' && options.stateDir ? options.stateDir : null
  const stateDir = resolve(stateDirOption ?? resolveStateDir())
  const tasksDir = join(stateDir, 'tasks')
  const logger = createLoggerAdapter(options.logger)
  const onPersist = typeof options.onPersist === 'function' ? options.onPersist : null
  const nowProvider = typeof options.now === 'function' ? options.now : () => new Date()

  const tasks = new Map()
  const recoverHandlers = new Map()
  let loadPromise = null

  function currentDate() {
    const value = nowProvider()
    const date = value instanceof Date ? value : new Date(value)
    return Number.isNaN(date.getTime()) ? new Date() : date
  }

  function nowIso() {
    return currentDate().toISOString()
  }

  function logLine(level, message, extra) {
    const result = logger[level]('tasks', message, extra)
    if (result && typeof result.then === 'function') {
      result.then(undefined, error => {
        console.error(`[zhice] tasks 日志写入失败：${describeError(error)}`)
      })
    }
  }

  async function loadTasks() {
    let entries
    try {
      entries = await readdir(tasksDir, { withFileTypes: true })
    } catch (error) {
      if (error && error.code === 'ENOENT') return
      logLine('err', `读取任务目录失败：${tasksDir}`, { error: describeError(error) })
      return
    }
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const file = join(tasksDir, entry.name)
      let raw
      try {
        // 损坏文件由 readJson 负责备份并返回 fallback，这里不会抛。
        raw = await readJson(file, null, { log: logger })
      } catch (error) {
        logLine('err', `读取任务文件失败：${file}`, { error: describeError(error) })
        continue
      }
      if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) {
        if (raw !== null) logLine('warn', `任务文件内容不完整，已跳过：${file}`)
        continue
      }
      if (!TASK_STATUSES.includes(raw.status)) {
        logLine('warn', `任务状态不合法，按已中断处理：${file}`, { status: raw.status })
      }
      tasks.set(raw.id, hydrateTask(raw))
    }
  }

  async function nextTaskId() {
    const stamp = formatUtcStamp(currentDate())
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const id = `t_${stamp}_${randomBytes(2).toString('hex')}`
      if (tasks.has(id)) continue
      if (existsSync(join(tasksDir, `${id}.json`))) continue
      return id
    }
    throw new AppError('INTERNAL', '无法生成任务编号。', '请重试；如果反复出现，请把日志文件提供给开发者。')
  }

  async function writeSnapshot(task, reason) {
    const snapshot = snapshotTask(task)
    try {
      await writeJson(join(tasksDir, `${task.id}.json`), snapshot, { log: logger })
    } catch (error) {
      logLine('err', `写任务文件失败：${task.id}`, { reason, error: describeError(error) })
      throw error
    }
    if (onPersist) {
      try {
        const result = onPersist(snapshot, reason)
        if (result && typeof result.then === 'function') {
          result.then(undefined, error => {
            logLine('warn', `任务写盘观察回调失败：${task.id}`, { error: describeError(error) })
          })
        }
      } catch (error) {
        logLine('warn', `任务写盘观察回调失败：${task.id}`, { error: describeError(error) })
      }
    }
    return snapshot
  }

  function persistQuietly(task, reason) {
    writeSnapshot(task, reason).then(undefined, error => {
      logLine('warn', `任务快照写入失败：${task.id}`, { reason, error: describeError(error) })
    })
  }

  function closeTask(task) {
    task.closed = true
    if (task.progressTimer) {
      clearTimeout(task.progressTimer)
      task.progressTimer = null
    }
  }

  function scheduleProgressPersist(task) {
    if (task.closed) return
    const nowMs = currentDate().getTime()
    if (!task.progressTimer) {
      const elapsed = nowMs - task.lastProgressAt
      if (elapsed >= PROGRESS_WRITE_INTERVAL_MS) {
        task.lastProgressAt = nowMs
        persistQuietly(task, 'progress')
        return
      }
      const delay = Math.max(0, PROGRESS_WRITE_INTERVAL_MS - elapsed)
      task.progressTimer = setTimeout(() => {
        task.progressTimer = null
        if (task.closed) return
        task.lastProgressAt = currentDate().getTime()
        persistQuietly(task, 'progress')
      }, delay)
      if (typeof task.progressTimer.unref === 'function') task.progressTimer.unref()
    }
  }

  function updateProgress(task, done, current) {
    if (task.closed) return
    const value = Number(done)
    if (Number.isFinite(value)) {
      let nextDone = Math.max(0, Math.floor(value))
      if (task.progress.total > 0 && nextDone > task.progress.total) nextDone = task.progress.total
      task.progress.done = nextDone
    }
    if (current !== undefined && current !== null) task.progress.current = String(current)
    scheduleProgressPersist(task)
  }

  function appendLogLine(task, line) {
    if (task.closed) return
    const text = line === undefined || line === null ? '' : String(line)
    if (!text) return
    task.logTail.push(`[${formatClock(currentDate())}] ${text}`)
    if (task.logTail.length > LOG_TAIL_LIMIT) {
      task.logTail.splice(0, task.logTail.length - LOG_TAIL_LIMIT)
    }
    scheduleProgressPersist(task)
  }

  function buildCtl(task, controller) {
    return {
      signal: controller.signal,
      taskId: task.id,
      projectId: task.projectId,
      kind: task.kind,
      progress: (done, current) => updateProgress(task, done, current),
      log: line => appendLogLine(task, line),
      isCancelled: () => task.status === 'cancelled' || controller.signal.aborted,
      setResultRef: ref => {
        if (task.closed || ref === undefined || ref === null) return
        task.resultRef = String(ref)
        scheduleProgressPersist(task)
      },
    }
  }

  async function ensureFinished(task) {
    if (task.finishedAt) return snapshotTask(task)
    task.finishedAt = nowIso()
    closeTask(task)
    try {
      await writeSnapshot(task, 'final')
    } catch (error) {
      logLine('err', `任务最终快照写入失败：${task.id}`, { error: describeError(error) })
    }
    return snapshotTask(task)
  }

  async function finalize(task, status, error) {
    // 任务已被取消或恢复打断时，保持原终态，只补齐结束时间。
    if (task.status !== 'running' && task.status !== 'queued') return await ensureFinished(task)
    task.status = status
    task.error = error ?? null
    return await ensureFinished(task)
  }

  async function execute(task, run, controller) {
    const ctl = buildCtl(task, controller)
    let result
    try {
      result = await run(ctl)
    } catch (error) {
      if (task.status !== 'running' || controller.signal.aborted) {
        // 取消或重启恢复后 run 才结束：队列不改状态，只保证 finishedAt 有值。
        logLine('warn', `任务已结束，忽略执行错误：${task.id}`, { status: task.status, error: describeError(error) })
        await ensureFinished(task)
        return
      }
      const normalized = normalizeError(error)
      logLine('err', `后台任务失败：${task.id}`, {
        kind: task.kind, code: normalized.code, error: normalized.message,
        stack: error instanceof Error ? error.stack : undefined,
      })
      await finalize(task, 'failed', normalized)
      return
    }

    if (task.status !== 'running') {
      await ensureFinished(task)
      return
    }

    let status = 'succeeded'
    if (result && typeof result === 'object') {
      const returnedStatus = result.status
      if (returnedStatus === 'partial') {
        status = 'partial'
      } else if (returnedStatus !== undefined && returnedStatus !== null && returnedStatus !== 'succeeded') {
        const message = `任务返回了未知状态：${String(returnedStatus)}`
        logLine('err', `后台任务返回了未知状态：${task.id}`, { status: returnedStatus })
        await finalize(task, 'failed', { code: 'INTERNAL', message })
        return
      }
      if (typeof result.resultRef === 'string' && result.resultRef) task.resultRef = result.resultRef
    }
    await finalize(task, status, null)
  }

  async function start(task, run) {
    if (task.status !== 'queued') return
    const controller = new AbortController()
    task.controller = controller
    task.status = 'running'
    task.startedAt = nowIso()
    try {
      await writeSnapshot(task, 'status')
    } catch (error) {
      logLine('warn', `任务开始状态写入失败，继续执行：${task.id}`, { error: describeError(error) })
    }
    if (task.status !== 'running') return
    try {
      await execute(task, run, controller)
    } catch (error) {
      logLine('err', `后台任务执行过程出错：${task.id}`, {
        error: describeError(error),
        stack: error instanceof Error ? error.stack : undefined,
      })
      await finalize(task, 'failed', normalizeError(error))
    }
  }

  function scopeOf(projectId, kind) {
    return kind === GLOBAL_KIND ? GLOBAL_SCOPE : projectId
  }

  async function submit(params = {}) {
    await loadPromise
    const { kind } = params
    const projectId = typeof params.projectId === 'string' ? params.projectId : ''
    const label = typeof params.label === 'string' ? params.label : ''
    const run = params.run
    const total = normalizeInteger(params.total, 0)

    if (!kind || typeof kind !== 'string') throw new AppError('BAD_INPUT', '缺少任务类型。', '请从界面重新发起该操作。')
    if (!label) throw new AppError('BAD_INPUT', '缺少任务名称。', '请从界面重新发起该操作。')
    if (kind !== GLOBAL_KIND && !projectId) throw new AppError('BAD_INPUT', '缺少项目 ID。', '请先选择项目再执行该操作。')
    if (typeof run !== 'function') throw new AppError('BAD_INPUT', '缺少任务执行函数。', '这是内部调用错误，请把日志文件提供给开发者。')

    const scope = scopeOf(projectId, kind)
    const busy = [...tasks.values()].find(
      task => (task.status === 'queued' || task.status === 'running') && scopeOf(task.projectId, task.kind) === scope,
    )
    if (busy) {
      throw new AppError('TASK_BUSY', `「${busy.label}」正在运行。`, '等它结束，或在底部任务栏点"停止"。')
    }

    const task = {
      schemaVersion: SCHEMA_VERSION,
      id: await nextTaskId(),
      projectId,
      kind,
      label,
      status: 'queued',
      progress: { done: 0, total, current: '' },
      createdAt: nowIso(),
      startedAt: '',
      finishedAt: '',
      resultRef: '',
      error: null,
      logTail: [],
      controller: null,
      progressTimer: null,
      lastProgressAt: Number.NEGATIVE_INFINITY,
      closed: false,
    }
    tasks.set(task.id, task)
    try {
      await writeSnapshot(task, 'create')
    } catch (error) {
      tasks.delete(task.id)
      throw error
    }
    logLine('warn', `提交后台任务：${task.id}`, { kind: task.kind, projectId: task.projectId, label: task.label })
    // 让 submit 先返回 queued 快照，再异步开始执行；取消发生在开始前的任务不会启动 run。
    setImmediate(() => {
      start(task, run).then(undefined, error => {
        logLine('err', `后台任务启动失败：${task.id}`, { error: describeError(error) })
      })
    })
    return snapshotTask(task)
  }

  async function get(id) {
    await loadPromise
    if (typeof id !== 'string' || !id) return null
    const task = tasks.get(id)
    return task ? snapshotTask(task) : null
  }

  async function list(projectId) {
    await loadPromise
    const filterId = typeof projectId === 'string' && projectId ? projectId : null
    const selected = [...tasks.values()].filter(task => !filterId || task.projectId === filterId)
    selected.sort(compareByCreatedDesc)
    return selected.slice(0, LIST_LIMIT).map(snapshotTask)
  }

  async function cancel(id) {
    await loadPromise
    const task = typeof id === 'string' ? tasks.get(id) : null
    if (!task) {
      throw new AppError('NOT_FOUND', '任务不存在。', '请刷新任务列表后重试。')
    }
    if (isTerminal(task.status)) return snapshotTask(task)

    const previousStatus = task.status
    task.status = 'cancelled'
    task.finishedAt = nowIso()
    closeTask(task)
    const controller = task.controller
    task.controller = null
    if (controller && !controller.signal.aborted) controller.abort()
    logLine('warn', `取消后台任务：${task.id}`, {
      kind: task.kind,
      projectId: task.projectId,
      previousStatus,
    })
    try {
      await writeSnapshot(task, 'final')
    } catch (error) {
      logLine('err', `取消后写入任务快照失败：${task.id}`, { error: describeError(error) })
    }
    return snapshotTask(task)
  }

  async function recover() {
    await loadPromise
    const candidates = [...tasks.values()]
      .filter(task => task.status === 'queued' || task.status === 'running')
      .sort((left, right) => (left.createdAt < right.createdAt ? -1 : left.createdAt > right.createdAt ? 1 : 0))
    const interrupted = []

    for (const task of candidates) {
      task.status = 'interrupted'
      task.finishedAt = nowIso()
      closeTask(task)
      const controller = task.controller
      task.controller = null
      if (controller && !controller.signal.aborted) controller.abort()
      logLine('warn', `重启恢复：任务标记为已中断 ${task.id}`, { kind: task.kind, projectId: task.projectId })
      try {
        await writeSnapshot(task, 'final')
      } catch (error) {
        logLine('err', `恢复时写入任务快照失败：${task.id}`, { error: describeError(error) })
      }
      interrupted.push(task)
    }

    for (const task of interrupted) {
      const handler = recoverHandlers.get(task.kind)
      if (!handler) continue
      try {
        await handler(snapshotTask(task))
      } catch (error) {
        logLine('err', `任务恢复回调失败：${task.kind} / ${task.id}`, {
          error: describeError(error),
          stack: error instanceof Error ? error.stack : undefined,
        })
      }
    }

    return interrupted.map(snapshotTask)
  }

  function registerRecover(kind, fn) {
    if (typeof kind !== 'string' || !kind) {
      throw new AppError('BAD_INPUT', '缺少任务类型。', '这是内部调用错误，请把日志文件提供给开发者。')
    }
    if (typeof fn !== 'function') {
      throw new AppError('BAD_INPUT', '恢复回调不是函数。', '这是内部调用错误，请把日志文件提供给开发者。')
    }
    recoverHandlers.set(kind, fn)
  }

  function ready() {
    return loadPromise
  }

  loadPromise = loadTasks()

  return { submit, get, list, cancel, recover, registerRecover, ready }
}

/** 默认实例：业务代码与路由直接使用；状态目录取 resolveStateDir() */
export const taskQueue = createTaskQueue()
