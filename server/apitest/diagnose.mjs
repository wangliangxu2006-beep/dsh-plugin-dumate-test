// 接口失败诊断（说明书 6.4 / 8.4.4 / T18）。
// 只诊断“失败”的接口结果：优先用宿主只读会话查看源码；没有宿主会话时退回模型池，
// 并把失败位置前后各 40 行源码附在提示词里。模型失败或超时按任务失败处理，绝不写入半截或编造的分析（R2）。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { createHostSession } from '../models/host-session.mjs'
import { projectFile, resolveStateDir } from '../paths.mjs'
import { sanitizePayload } from '../sanitize.mjs'
import { readJson, updateJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'
import { readSource } from '../../source.mjs'
import { buildDiagnosePrompt } from './prompts.mjs'

/** 响应摘要最多字符数（与附录 A4 一致） */
export const DIAGNOSE_BODY_LIMIT = 1200
/** 宿主只读会话超时：180 秒 */
export const DIAGNOSE_TIMEOUT_MS = 180_000
/** 源码片段半径：失败行前后各 40 行 */
export const DIAGNOSE_SOURCE_RADIUS = 40

// 运行编号由 T17 生成，只含字母、数字、下划线与短横线；这里只排除路径分隔符等字符，
// 避免把运行编号拼成 runs 目录之外的路径。
const RUN_ID_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function badInput(message, hint) {
  return new AppError('BAD_INPUT', message, hint)
}

function notFound(message, hint) {
  return new AppError('NOT_FOUND', message, hint)
}

function projectNotFound() {
  return notFound('项目不存在。', '请刷新项目列表后重试。')
}

function abortError(message) {
  const error = new Error(message)
  error.name = 'AbortError'
  return error
}

function nowIsoOf(deps) {
  const value = typeof deps.now === 'function' ? deps.now() : new Date()
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

function runPath(projectId, runId) {
  return projectFile(projectId, 'apitest', 'runs', `${runId}.json`)
}

/** 读取运行记录；记录不存在时抛 NOT_FOUND，不返回空对象冒充结果。 */
export async function readRunRecord(projectId, runId, options = {}) {
  const log = options.log ?? defaultLog
  if (typeof runId !== 'string' || !RUN_ID_PATTERN.test(runId)) {
    throw notFound('运行记录不存在。', '请刷新接口结果后重试。')
  }
  const run = await readJson(runPath(projectId, runId), null, { log })
  if (!isPlainObject(run)) {
    throw notFound('运行记录不存在。', '请先运行接口测试，再对失败的接口做诊断。')
  }
  return run
}

/** 在运行记录里找指定接口的结果；找不到抛 NOT_FOUND，不是失败状态抛 BAD_INPUT。 */
export function findFailedResult(run, endpointId) {
  const results = Array.isArray(run?.results) ? run.results : []
  const result = results.find(item => isPlainObject(item) && textOf(item.endpointId) === endpointId)
  if (!result) {
    throw notFound('这个接口在本次运行里没有结果。', '请刷新接口结果后重试。')
  }
  if (textOf(result.status) !== 'failed') {
    throw badInput('只有失败的接口结果才能诊断。', '请选择结果为“失败”的接口。')
  }
  return result
}

/** 读扫描结果里的接口信息（file / line）；没有 catalog 或没有该接口时返回 null。 */
async function readCatalogEntry(projectId, endpointId, log) {
  const catalog = await readJson(projectFile(projectId, 'apitest', 'catalog.json'), null, { log })
  const endpoints = Array.isArray(catalog?.endpoints) ? catalog.endpoints : []
  return endpoints.find(item => isPlainObject(item) && textOf(item.id) === endpointId) ?? null
}

/** 读接口用例，取路径参数值；用例不存在时返回 null。 */
async function readCaseEntry(projectId, endpointId, log) {
  const casesFile = await readJson(projectFile(projectId, 'apitest', 'cases.json'), null, { log })
  const cases = Array.isArray(casesFile?.cases) ? casesFile.cases : []
  return cases.find(item => isPlainObject(item) && textOf(item.endpointId) === endpointId) ?? null
}

/** 来源位置：扫描结果里的 文件:行号；缺失时写“未知”。 */
function sourceRefOf(meta) {
  const file = textOf(meta?.file).trim()
  const line = Number.isInteger(meta?.line) && meta.line > 0 ? meta.line : 0
  if (!file || line === 0) return '未知'
  return `${file}:${line}`
}

/**
 * 源码片段：失败行前后各 40 行。文件读不到时返回说明文字，不抛错，
 * 但把原因写入日志，方便用户排查源码目录是否变化。
 */
async function sourceExcerptOf(project, meta, log, endpointId) {
  const sourceDir = textOf(project?.source?.path).trim()
  const file = textOf(meta?.file).trim()
  const line = Number.isInteger(meta?.line) && meta.line > 0 ? meta.line : 0
  if (!sourceDir || !file || line === 0) return '（无法读取源码文件）'
  try {
    const start = Math.max(1, line - DIAGNOSE_SOURCE_RADIUS)
    return await readSource(sourceDir, file, start, DIAGNOSE_SOURCE_RADIUS * 2)
  } catch (error) {
    await log.warn('apitest', `读取接口源码片段失败：${file}:${line}`, {
      endpointId,
      error: describeError(error),
    })
    return '（无法读取源码文件）'
  }
}

/** 路径参数值按参数名整体脱敏：token、password 这类键名会连同值一起替换。 */
function requestSummaryOf(result, caseFile) {
  const method = textOf(result.method).trim().toUpperCase() || 'GET'
  const url = textOf(result.url).trim() || textOf(result.request?.url).trim() || '未知地址'
  const safeParams = isPlainObject(caseFile?.pathParams) ? sanitizePayload(caseFile.pathParams) : {}
  const params = isPlainObject(safeParams) ? safeParams : {}
  const names = Object.keys(params).sort()
  const paramText = names.length > 0
    ? `；路径参数：${names.map(name => `${name}=${String(params[name])}`).join('，')}`
    : '；没有路径参数'
  return `${method} ${url}${paramText}`
}

/** 响应摘要：HTTP 状态 + 最多 1200 字符的响应体预览（已脱敏）。 */
function responseSummaryOf(result) {
  const status = Number.isInteger(result.httpStatus) && result.httpStatus > 0 ? result.httpStatus : 0
  const preview = textOf(result.response?.bodyPreview)
  const body = preview
    ? String(sanitizePayload(preview)).slice(0, DIAGNOSE_BODY_LIMIT)
    : '（没有响应内容）'
  return `HTTP ${status}，${body}`
}

/** 宿主会话返回的模型名：优先注入值，其次宿主当前选择的模型。 */
function hostModelOf(deps) {
  const configured = textOf(deps.model).trim()
  if (configured) return configured
  const selection = deps.ctx?.agentDefaultModel?.currentSelection?.()
  const model = isPlainObject(selection) ? textOf(selection.model).trim() : ''
  return model ? `宿主模型 · ${model}` : '宿主模型'
}

/** 统一模型返回：字符串或 { reply, modelName } 都能取出正文与模型名。 */
function replyOf(result) {
  if (typeof result === 'string') return { text: result, model: '' }
  if (!isPlainObject(result)) return { text: '', model: '' }
  const text = typeof result.reply === 'string'
    ? result.reply
    : (typeof result.text === 'string' ? result.text : '')
  const model = textOf(result.modelName).trim() || textOf(result.model).trim()
  return { text, model }
}

/** 默认模型调用：惰性加载模型池，避免模块顶层循环依赖。 */
async function defaultCallModel(task, prompt, options) {
  const module = await import('../models/pool.mjs')
  if (typeof module?.call !== 'function') {
    throw new AppError('MODEL_UNAVAILABLE', '模型池没有提供 call 函数，暂时无法诊断接口。', '请稍后重试；如果反复出现，请把日志文件提供给开发者。')
  }
  return await module.call(task, prompt, options)
}

/** 有注入的宿主会话就用它；有宿主 ctx 时现场创建；都没有返回 null，走模型池。 */
function resolveHostSession(deps, log) {
  if (deps.hostSession && typeof deps.hostSession.ask === 'function') return deps.hostSession
  if (!deps.ctx) return null
  return createHostSession({
    ctx: deps.ctx,
    stateDir: typeof deps.stateDir === 'string' && deps.stateDir ? deps.stateDir : resolveStateDir(),
    now: deps.now,
    log,
  })
}

/**
 * 诊断一个失败接口。
 * 成功时把 { text, model, generatedBy, at } 写入运行记录的 diagnosis[endpointId]；
 * 模型失败、超时或没有返回内容时抛中文错误，且不写 diagnosis（R2）。
 */
export async function diagnoseEndpoint(options = {}) {
  const projectId = textOf(options.projectId)
  const runId = textOf(options.runId)
  const endpointId = textOf(options.endpointId)
  const deps = isPlainObject(options.deps) ? options.deps : {}
  const ctl = isPlainObject(options.ctl) ? options.ctl : {}
  const log = deps.log ?? defaultLog

  const project = deps.project ?? await getProject(projectId)
  if (!project) throw projectNotFound()
  const run = await readRunRecord(projectId, runId, { log })
  const result = findFailedResult(run, endpointId)
  const meta = await readCatalogEntry(projectId, endpointId, log)
  const caseFile = await readCaseEntry(projectId, endpointId, log)

  const endpoint = {
    method: textOf(result.method).trim().toUpperCase()
      || textOf(meta?.method).trim().toUpperCase()
      || 'GET',
    path: textOf(result.path).trim() || textOf(meta?.path).trim() || '未知',
  }
  const basePromptOptions = {
    endpoint,
    sourceRef: sourceRefOf(meta),
    requestSummary: requestSummaryOf(result, caseFile),
    responseSummary: responseSummaryOf(result),
    failureReason: textOf(result.reason).trim() || '（没有给出失败原因）',
  }
  const sourceExcerpt = await sourceExcerptOf(project, meta, log, endpointId)

  const hostSession = resolveHostSession(deps, log)
  let text = ''
  let model = ''
  try {
    if (hostSession) {
      const reply = await hostSession.ask({
        sourceDir: textOf(project.source?.path).trim(),
        prompt: buildDiagnosePrompt(basePromptOptions),
        title: '接口诊断 · ' + endpoint.path,
        timeoutMs: DIAGNOSE_TIMEOUT_MS,
        signal: ctl.signal,
      })
      text = typeof reply === 'string' ? reply : ''
      model = hostModelOf(deps)
    } else {
      const callModel = typeof deps.callModel === 'function'
        ? deps.callModel
        : (task, prompt, opts) => defaultCallModel(task, prompt, { ctx: deps.ctx, ...opts })
      const prompt = buildDiagnosePrompt({ ...basePromptOptions, sourceExcerpt })
      const reply = replyOf(await callModel('diagnose', prompt, { signal: ctl.signal }))
      text = reply.text
      model = reply.model
    }
  } catch (error) {
    if (ctl.signal?.aborted === true || error?.name === 'AbortError') {
      throw abortError('接口诊断已取消。')
    }
    await log.warn('apitest', `接口诊断失败：${endpoint.method} ${endpoint.path}`, {
      endpointId,
      runId,
      error: describeError(error),
    })
    throw new AppError(
      'MODEL_UNAVAILABLE',
      `接口诊断失败：${describeError(error)}`,
      '请稍后重试；如果反复出现，请把日志文件提供给开发者。',
    )
  }

  if (!text.trim()) {
    throw new AppError(
      'MODEL_UNAVAILABLE',
      '模型没有返回诊断内容，本次没有写入诊断。',
      '请稍后重试，或在「设置 → 模型」里检查模型是否可用。',
    )
  }

  const at = nowIsoOf(deps)
  await updateJson(runPath(projectId, runId), null, current => {
    if (!isPlainObject(current)) {
      throw notFound('运行记录不存在。', '请先运行接口测试，再对失败的接口做诊断。')
    }
    const diagnosis = isPlainObject(current.diagnosis) ? { ...current.diagnosis } : {}
    diagnosis[endpointId] = { text, model, generatedBy: 'model', at }
    return { ...current, diagnosis }
  }, { log })

  if (typeof ctl.progress === 'function') ctl.progress(1, `${endpoint.method} ${endpoint.path}`)
  if (typeof ctl.setResultRef === 'function') ctl.setResultRef(`apitest/runs/${runId}.json`)
  return { text, model, generatedBy: 'model' }
}

/**
 * 路由登记的 apitest.diagnose。
 * 提交任务前先确认项目、运行记录与该接口结果都存在且为失败状态；
 * 不满足时直接抛错，不创建后台任务。
 */
export function diagnoseHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  const queueOf = typeof deps.queueOf === 'function'
    ? deps.queueOf
    : (deps.queue ? async () => deps.queue : async () => (await import('../tasks/queue.mjs')).taskQueue)
  const hostSession = deps.hostSession ?? (deps.ctx
    ? createHostSession({
      ctx: deps.ctx,
      stateDir: typeof deps.stateDir === 'string' && deps.stateDir ? deps.stateDir : resolveStateDir(),
      now: deps.now,
      log,
    })
    : null)

  return {
    'apitest.diagnose': {
      kind: 'task',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        runId: { type: 'string', min: 1, max: 64 },
        endpointId: { type: 'string', min: 1, max: 64 },
      },
      async handler({ projectId, runId, endpointId }) {
        const project = await getProject(projectId)
        if (!project) throw projectNotFound()
        const run = await readRunRecord(projectId, runId, { log })
        const result = findFailedResult(run, endpointId)
        const labelPath = textOf(result.path).trim() || endpointId
        const queue = await queueOf()
        return await queue.submit({
          projectId,
          kind: 'apitest.diagnose',
          label: '接口诊断 · ' + labelPath,
          total: 1,
          run: ctl => diagnoseEndpoint({
            projectId,
            runId,
            endpointId,
            deps: {
              log,
              project,
              hostSession,
              ctx: deps.ctx,
              stateDir: deps.stateDir,
              callModel: deps.callModel,
              model: deps.model,
              now: deps.now,
            },
            ctl,
          }),
        })
      },
    },
  }
}
