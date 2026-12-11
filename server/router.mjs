// 工作台路由表（说明书 6.1 / 6.2 / 6.4 / T06）。
// host.mjs 只注册路径，具体 action 在这里登记；参数校验、统一响应与异常转换也在本文件。
import { AppError, toResponse } from './errors.mjs'
import { confirmStore as defaultConfirmStore } from './confirm.mjs'
import { gateHandlers } from './gate.mjs'
import { apitestScanHandler } from './apitest/scan.mjs'
import { apitestRunHandlers } from './apitest/run.mjs'
import { apitestCatalogHandlers } from './apitest/catalog-read.mjs'
import { diagnoseHandlers } from './apitest/diagnose.mjs'
import { designGenerateHandler } from './design/case-gen.mjs'
import { casesHandlers } from './design/cases.mjs'
import { casesDownload } from './design/export.mjs'
import { coverageHandlers } from './design/coverage.mjs'
import { requirementsHandlers } from './design/requirements.mjs'
import { basisHandlers } from './store/basis.mjs'
import { templateHandlers } from './design/template.mjs'
import { designHandlers } from './design/page-scan.mjs'
import { loginHandlers } from './login/probe.mjs'
import { modelsHandlers, settingsHandlers } from './models/handlers.mjs'
import { customModelCard, getCustomModel } from './models/custom.mjs'
import { runtimeHandlers } from './python/runtime-handlers.mjs'
import { reportHandlers } from './report/build.mjs'
import { downloadResponse, readReportFile, serveEvidence } from './report/media.mjs'
import { stepsHandlers } from './review/steps-gen.mjs'
import { reviewHandlers } from './review/run.mjs'
import { gitExportHandlers } from './integrations/git-export.mjs'
import { defectHandlers, repoHandlers } from './integrations/repo.mjs'
import { detectLegacyData, legacyHandlers } from './migrate-v1.mjs'
import { updateHandlers } from './update.mjs'
import {
  browseDirectories,
  getProject,
  getProjectData,
  listProjects,
  projectHandlers,
  readHistory,
  summarizeProject,
} from './store/projects.mjs'

const WORKBENCH_PATH = '/api/dumate-workbench'
const NO_STORE = { 'Cache-Control': 'no-store' }

function fail(field, message) {
  return { ok: false, field, message }
}

function string(min, max, optional = false) {
  return { type: 'string', min, max, optional }
}

function int(min, max, optional = false) {
  return { type: 'int', min, max, optional }
}

function checkValue(spec, value, field) {
  if (!spec || typeof spec !== 'object') return { ok: true, value }
  switch (spec.type) {
    case 'string': {
      if (typeof value !== 'string') return fail(field, `参数 ${field} 必须是字符串。`)
      if (Number.isInteger(spec.min) && value.length < spec.min) {
        return fail(field, `参数 ${field} 至少需要 ${spec.min} 个字符。`)
      }
      if (Number.isInteger(spec.max) && value.length > spec.max) {
        return fail(field, `参数 ${field} 最多允许 ${spec.max} 个字符。`)
      }
      return { ok: true, value }
    }
    case 'int': {
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        return fail(field, `参数 ${field} 必须是整数。`)
      }
      if (Number.isInteger(spec.min) && value < spec.min) {
        return fail(field, `参数 ${field} 不能小于 ${spec.min}。`)
      }
      if (Number.isInteger(spec.max) && value > spec.max) {
        return fail(field, `参数 ${field} 不能大于 ${spec.max}。`)
      }
      return { ok: true, value }
    }
    case 'bool':
      if (typeof value !== 'boolean') return fail(field, `参数 ${field} 必须是布尔值。`)
      return { ok: true, value }
    case 'enum': {
      const values = Array.isArray(spec.values) ? spec.values : []
      if (!values.includes(value)) {
        return fail(field, `参数 ${field} 只能是：${values.join('、')}。`)
      }
      return { ok: true, value }
    }
    case 'array': {
      if (!Array.isArray(value)) return fail(field, `参数 ${field} 必须是数组。`)
      if (Number.isInteger(spec.max) && value.length > spec.max) {
        return fail(field, `参数 ${field} 最多允许 ${spec.max} 项。`)
      }
      for (let index = 0; index < value.length; index += 1) {
        const result = checkValue(spec.item, value[index], `${field}[${index}]`)
        if (!result.ok) return result
      }
      return { ok: true, value }
    }
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return fail(field, `参数 ${field} 必须是对象。`)
      }
      if (!spec.properties) return { ok: true, value }
      const nested = validate(spec.properties, value)
      if (!nested.ok) return fail(`${field}.${nested.field}`, nested.message)
      return { ok: true, value: { ...value, ...nested.values } }
    }
    default:
      return fail(field, `参数 ${field} 的校验规则无法识别。`)
  }
}

/**
 * 校验参数。schema 的每个字段是一个描述对象：
 * { type: 'string', min, max, optional } / { type: 'int', min, max, optional }
 * { type: 'bool', optional } / { type: 'enum', values, optional }
 * { type: 'array', item, max, optional } / { type: 'object', properties, optional }
 * 返回 { ok: true, values } 或 { ok: false, field, message }。
 */
export function validate(schema, params) {
  if (schema === undefined || schema === null) return { ok: true, values: {} }
  if (typeof schema !== 'object' || Array.isArray(schema)) {
    throw new TypeError('schema 必须是对象')
  }
  const source = params === undefined || params === null ? {} : params
  if (typeof source !== 'object' || Array.isArray(source)) return fail('', '参数必须是对象。')

  const values = {}
  for (const [field, spec] of Object.entries(schema)) {
    const value = source[field]
    if (value === undefined) {
      if (spec?.optional === true) continue
      return fail(field, `缺少参数 ${field}。`)
    }
    const result = checkValue(spec, value, field)
    if (!result.ok) return result
    values[field] = result.value
  }
  return { ok: true, values }
}

/**
 * 创建工作台路由。
 * deps.queue 后台任务队列（默认惰性使用 taskQueue）；deps.confirm 确认令牌存储；
 * deps.log 日志实现；deps.download 下载处理函数；deps.fetchImpl 测试注入的 fetch；
 * deps.ctx 宿主上下文（深度模式会话需要）；deps.callModel / deps.hostSession 测试注入的模型依赖；
 * deps.probeDom 测试注入的元素抓取实现；deps.extraActions 追加的路由。
 */
export function createRouter(deps = {}) {
  let lazyQueue = null
  async function queueOf() {
    if (deps.queue) return deps.queue
    if (!lazyQueue) {
      const module = await import('./tasks/queue.mjs')
      lazyQueue = module.taskQueue
    }
    return lazyQueue
  }

  const confirm = deps.confirm ?? defaultConfirmStore
  // 旧数据迁移：deps.migrate 可注入旧版目录（测试用），默认按 DSH_HOME / 启动目录解析。
  const migrateDeps = deps.migrate && typeof deps.migrate === 'object' ? deps.migrate : {}
  let lazySettings = null
  function settingsOf() {
    if (deps.settings) return Promise.resolve(deps.settings)
    if (!lazySettings) lazySettings = import('./store/settings.mjs')
    return lazySettings
  }
  let lazyRuntime = null
  function runtimeOf() {
    if (deps.runtime) return Promise.resolve(deps.runtime)
    if (!lazyRuntime) lazyRuntime = import('./python/runtime.mjs')
    return lazyRuntime
  }

  async function appBootstrap() {
    const settingsModule = await settingsOf()
    const settings = typeof settingsModule?.publicSettings === 'function'
      ? await settingsModule.publicSettings()
      : settingsModule
    const projects = []
    for (const project of await listProjects()) {
      projects.push(summarizeProject(project, await getProjectData(project.id)))
    }
    const runtimeModule = await runtimeOf()
    const data = {
      settings,
      projects,
      runtime: await runtimeModule.status(),
      tasks: await (await queueOf()).list(),
    }
    // 旧版数据提示（T32）：导入过（旧目录已有迁移说明）或用户点过"不再提示"后不再返回。
    const legacy = await detectLegacyData(migrateDeps)
    const dismissed = Boolean(settings && settings.ui && settings.ui.legacyDismissed === true)
    data.legacy = legacy.found && legacy.migrated !== true && !dismissed
      ? { found: true, projects: legacy.counts.projects, models: legacy.counts.models }
      : { found: false }
    return data
  }

  async function listHistory({ projectId, limit }) {
    const project = await getProject(projectId)
    if (!project) throw new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
    return await readHistory(projectId, limit ?? 50)
  }

  const routes = {
    'app.bootstrap': {
      kind: 'sync',
      params: {},
      handler: appBootstrap,
    },
    'fs.browse': {
      kind: 'sync',
      params: { path: string(0, 4096, true) },
      async handler({ path }) {
        return await browseDirectories(path)
      },
    },
    'history.list': {
      kind: 'sync',
      params: { projectId: string(1, 32), limit: int(1, 500, true) },
      handler: listHistory,
    },
    'task.get': {
      kind: 'sync',
      params: { taskId: string(1, 64) },
      async handler({ taskId }) {
        const task = await (await queueOf()).get(taskId)
        if (!task) throw new AppError('NOT_FOUND', '任务不存在。', '请刷新任务列表后重试。')
        return task
      },
    },
    'task.list': {
      kind: 'sync',
      params: { projectId: string(1, 32, true) },
      async handler({ projectId }) {
        return await (await queueOf()).list(projectId)
      },
    },
    'task.cancel': {
      kind: 'sync',
      params: { taskId: string(1, 64) },
      async handler({ taskId }) {
        return await (await queueOf()).cancel(taskId)
      },
    },
  }
  Object.assign(routes, projectHandlers({ confirm, queueOf }))
  Object.assign(routes, loginHandlers({ fetchImpl: deps.fetchImpl }))
  Object.assign(routes, apitestScanHandler({ queueOf, log: deps.log }))
  // 只读接口清单：apitest.getCatalog（T28 补齐，供 S3 展示真实接口与最近一次结果）。
  Object.assign(routes, apitestCatalogHandlers({ log: deps.log }))
  Object.assign(routes, apitestRunHandlers({
    confirm,
    queueOf,
    log: deps.log,
    fetchImpl: deps.fetchImpl,
  }))
  Object.assign(routes, diagnoseHandlers({
    queueOf,
    log: deps.log,
    ctx: deps.ctx,
    stateDir: deps.stateDir,
    now: deps.now,
    callModel: deps.callModel,
    hostSession: deps.hostSession,
  }))
  Object.assign(routes, gateHandlers({ log: deps.log }))
  Object.assign(routes, designHandlers({ queueOf, log: deps.log }))
  Object.assign(routes, coverageHandlers({ log: deps.log }))
  Object.assign(routes, requirementsHandlers({ log: deps.log }))
  Object.assign(routes, basisHandlers({ log: deps.log }))
  Object.assign(routes, casesHandlers({ log: deps.log }))
  Object.assign(routes, templateHandlers({ log: deps.log }))
  Object.assign(routes, designGenerateHandler({
    queueOf,
    log: deps.log,
    ctx: deps.ctx,
    stateDir: deps.stateDir,
    now: deps.now,
    callModel: deps.callModel,
    hostSession: deps.hostSession,
  }))
  Object.assign(routes, stepsHandlers({
    queueOf,
    queue: deps.queue,
    log: deps.log,
    ctx: deps.ctx,
    stateDir: deps.stateDir,
    now: deps.now,
    callModel: deps.callModel,
    hostSession: deps.hostSession,
    probeDom: deps.probeDom,
  }))
  Object.assign(routes, reviewHandlers({
    queueOf,
    queue: deps.queue,
    log: deps.log,
    stateDir: deps.stateDir,
    now: deps.now,
    fetchImpl: deps.fetchImpl,
    recorder: deps.recorder,
    runtime: deps.runtime,
    settings: deps.settings,
  }))
  Object.assign(routes, reportHandlers({
    queueOf,
    queue: deps.queue,
    log: deps.log,
    ctx: deps.ctx,
    stateDir: deps.stateDir,
    now: deps.now,
    callModel: deps.callModel,
  }))
  Object.assign(routes, modelsHandlers({ ctx: deps.ctx, fetchImpl: deps.fetchImpl, confirm }))
  Object.assign(routes, settingsHandlers({ confirm }))
  Object.assign(routes, updateHandlers())
  const runtimeRoutes = runtimeHandlers({
    queueOf,
    runtimeOf,
    stateDir: deps.stateDir,
    log: deps.log,
  })
  // 运行环境：同步探测与 4 步后台安装分别登记为两个 action。
  routes['runtime.status'] = runtimeRoutes['runtime.status']
  routes['runtime.install'] = runtimeRoutes['runtime.install']
  // settings.update 把写请求策略改成 always 时必须带确认令牌（6.3）；
  // 6.3 没有定义对应的预览 action，这里补一个只签发令牌的同步入口。
  routes['settings.updatePreview'] = {
    kind: 'sync',
    params: {},
    handler() {
      return {
        confirmToken: confirm.issue({
          action: 'settings.update',
          payload: { safety: { allowWriteRequests: 'always' } },
        }),
      }
    },
  }
  // 模型卡片按 6.4 不返回 Base URL 与模型 ID；编辑自配模型前用这个只读 action 取当前配置（不含明文 Key）。
  routes['models.getCustom'] = {
    kind: 'sync',
    params: { id: string(1, 64) },
    async handler({ id }) {
      const model = await getCustomModel(id)
      if (!model) throw new AppError('NOT_FOUND', '找不到这个自配模型。', '请刷新模型列表后重试。')
      const card = await customModelCard(model)
      return { ...card, baseUrl: model.baseUrl, model: model.model }
    },
  }
  Object.assign(routes, repoHandlers({
    log: deps.log,
    fetchImpl: deps.fetchImpl,
    settings: deps.settings,
  }))
  Object.assign(routes, defectHandlers({
    confirm,
    log: deps.log,
    fetchImpl: deps.fetchImpl,
    getSecret: deps.getSecret,
  }))
  Object.assign(routes, gitExportHandlers({ confirm, log: deps.log }))
  Object.assign(routes, legacyHandlers({ ...migrateDeps, log: deps.log }))
  if (deps.extraActions && typeof deps.extraActions === 'object') {
    Object.assign(routes, deps.extraActions)
  }

  function success(data, status = 200) {
    return Response.json({ ok: true, data: data ?? null }, { status, headers: { ...NO_STORE } })
  }

  async function failure(error) {
    const { status, body } = await toResponse(error, deps.log ? { log: deps.log } : {})
    return Response.json(body, { status, headers: { ...NO_STORE } })
  }

  function downloadUnavailable() {
    return new AppError('BAD_INPUT', '下载功能尚未接入。', '请稍后再试。')
  }

  /** 用例 CSV 下载（6.5）：响应头固定带 attachment、nosniff、no-store。 */
  async function casesDownloadResponse(params) {
    const projectId = String(params.get('projectId') || '').trim()
    if (!projectId) {
      throw new AppError('BAD_INPUT', '缺少参数 projectId。', '请从用例页面重新发起导出。')
    }
    const format = String(params.get('format') || 'csv').toLowerCase()
    if (format !== 'csv') {
      throw new AppError('BAD_INPUT', '用例导出目前只支持 CSV 格式。', '请使用 format=csv 后重试。')
    }
    const result = await casesDownload(projectId)
    const encodedName = encodeURIComponent(result.fileName)
    return new Response(result.body, {
      status: 200,
      headers: {
        'Content-Type': result.contentType,
        'Content-Disposition': `attachment; filename="cases.csv"; filename*=UTF-8''${encodedName}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    })
  }

  /** 证据文件下载（6.5）：保留 serveEvidence 的路径校验与 Range 支持。 */
  async function evidenceDownloadResponse(params, request) {
    const projectId = String(params.get('projectId') || '').trim()
    const runId = String(params.get('runId') || '').trim()
    const relPath = String(params.get('path') || '').trim()
    return await serveEvidence({
      projectId,
      runId,
      relPath,
      rangeHeader: request.headers.get('range'),
    })
  }

  /** 报告下载（6.5）：HTML 与 ZIP 都只能作为附件下载。 */
  async function reportDownloadResponse(params) {
    const projectId = String(params.get('projectId') || '').trim()
    if (!projectId) {
      throw new AppError('BAD_INPUT', '缺少参数 projectId。', '请从报告页面重新发起下载。')
    }
    const reportId = String(params.get('reportId') || '').trim()
    if (!reportId) {
      throw new AppError('BAD_INPUT', '缺少参数 reportId。', '请从报告页面重新发起下载。')
    }
    const format = String(params.get('format') || 'html').toLowerCase()
    const file = await readReportFile(projectId, reportId, format)
    return downloadResponse(file)
  }

  async function handleGet(url, request) {
    if (url.pathname !== WORKBENCH_PATH) {
      throw new AppError('BAD_INPUT', 'GET 请求只支持工作台下载。', '请从界面重新发起下载。')
    }
    if (!url.searchParams.has('download')) {
      throw new AppError('BAD_INPUT', '缺少下载参数 download。', '请从界面重新发起下载。')
    }
    const kind = url.searchParams.get('download')
    if (kind === 'cases') {
      return await casesDownloadResponse(url.searchParams)
    }
    if (kind === 'evidence') {
      return await evidenceDownloadResponse(url.searchParams, request)
    }
    if (kind === 'report') {
      return await reportDownloadResponse(url.searchParams)
    }
    if (typeof deps.download !== 'function') throw downloadUnavailable()
    const result = await deps.download(url.searchParams)
    if (result === null || result === undefined) throw downloadUnavailable()
    if (result instanceof Response) return result
    return success(result)
  }

  async function handlePost(request, url) {
    if (url.pathname !== WORKBENCH_PATH) {
      throw new AppError('BAD_INPUT', '不支持的工作台请求路径。', '请刷新页面后重试。')
    }
    const contentType = String(request.headers.get('content-type') || '').toLowerCase()
    if (!contentType.includes('application/json')) {
      throw new AppError('BAD_INPUT', '请求必须使用 application/json。', '请刷新页面后重试。')
    }
    let body
    try {
      body = await request.json()
    } catch {
      throw new AppError('BAD_INPUT', '请求内容不是合法的 JSON。', '请刷新页面后重试。')
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new AppError('BAD_INPUT', '请求内容必须是 JSON 对象。', '请刷新页面后重试。')
    }
    if (typeof body.action !== 'string' || !body.action) {
      throw new AppError('BAD_INPUT', '缺少参数 action。', '请刷新页面后重试。')
    }
    const route = routes[body.action]
    if (!route) {
      throw new AppError('BAD_INPUT', `未知操作「${body.action}」。`, '请刷新页面后重试。')
    }
    const checked = validate(route.params || {}, body)
    if (!checked.ok) {
      throw new AppError('BAD_INPUT', checked.message, '请检查参数后重试。')
    }
    const result = await route.handler({ ...body, ...checked.values }, { request, url })
    if (route.kind === 'task') {
      const taskId = result?.taskId ?? result?.id
      if (!taskId) {
        throw new AppError('INTERNAL', '任务已提交，但没有拿到任务编号。', '请把日志文件提供给开发者。')
      }
      return success({ taskId }, 202)
    }
    return success(result)
  }

  async function handle(request) {
    try {
      const url = new URL(request.url)
      if (request.method === 'GET') return await handleGet(url, request)
      if (request.method === 'POST') return await handlePost(request, url)
      throw new AppError('BAD_INPUT', `不支持的请求方法：${request.method}。`, '请刷新页面后重试。')
    } catch (error) {
      return await failure(error)
    }
  }

  return { handle, routes, confirm }
}
