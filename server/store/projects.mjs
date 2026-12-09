// 项目管理（说明书 5.3.2 / 6.4 / 8.2 / T08）。
// 一个项目的全部数据都在 projects/<projectId>/ 下；删除项目只删除这一个目录，绝不按名称或源码路径匹配。
import { existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { readdir, realpath, stat, rm } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { ensureDir, projectDir, projectFile, resolveStateDir } from '../paths.mjs'
import { readJson, updateJson, writeJson } from './json-file.mjs'
import { readSettings } from './settings.mjs'
import { deleteSecret, setSecret } from './secrets.mjs'
import { assertUploadAvailable, consumeUpload } from './upload.mjs'
import {
  appendHistory,
  countsFromData,
  directorySize,
  getProjectData,
  readCases,
  readDesignPages,
  saveCases,
  saveDesignPages,
  withComputedStages,
} from './stages.mjs'

/** project.json 版本号 */
export const PROJECT_SCHEMA_VERSION = 2
/** 项目名称最大长度 */
export const PROJECT_NAME_MAX = 40
/** 登录方式 */
export const LOGIN_MODES = Object.freeze(['json', 'form'])

const PROJECT_ID_PATTERN = /^p_[a-z0-9]{10}$/
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const STAGE_STATUSES = ['locked', 'todo', 'in_progress', 'done', 'stale']
const GATE_VALUES = ['off', 'warn', 'strict']
const LOGIN_SOURCES = ['manual', 'probe', 'scan']
const UPDATE_TOP_KEYS = new Set(['name', 'target', 'password', 'policy'])
const UPDATE_TARGET_KEYS = new Set(['frontendUrl', 'backendUrl', 'login', 'setup'])
const UPDATE_LOGIN_KEYS = new Set(['username', 'path', 'mode'])

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function nowIso() {
  return new Date().toISOString()
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function projectNotFound() {
  return new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
}

function badInput(message, hint) {
  return new AppError('BAD_INPUT', message, hint)
}

/** 生成项目 ID：p_ 加 10 位小写字母或数字。 */
export function newProjectId() {
  const bytes = randomBytes(10)
  let id = 'p_'
  for (const byte of bytes) id += ID_ALPHABET[byte % ID_ALPHABET.length]
  return id
}

/**
 * 归一化门禁策略：每个字段独立校验范围并给默认值。
 * retries 修复旧代码默认值为 NaN 的问题：只有有限数字才参与 clamp，其余一律回退 1。
 */
export function normalizePolicy(raw, defaults = {}) {
  const source = isPlainObject(raw) ? raw : {}
  const fallbackGate = typeof defaults === 'string' ? defaults : defaults?.gateDefault
  const gate = GATE_VALUES.includes(source.gate)
    ? source.gate
    : (GATE_VALUES.includes(fallbackGate) ? fallbackGate : 'warn')
  const caseMode = source.caseMode === 'deep' ? 'deep' : 'fast'
  const reviewTimeoutSec = Number.isFinite(source.reviewTimeoutSec)
    ? clamp(Math.round(source.reviewTimeoutSec), 5, 600)
    : 60
  const retries = Number.isFinite(source.retries) ? clamp(source.retries, 0, 3) : 1
  const autoLogin = typeof source.autoLogin === 'boolean' ? source.autoLogin : true
  return { gate, caseMode, reviewTimeoutSec, retries, autoLogin }
}

function normalizeSource(raw) {
  const source = isPlainObject(raw) ? raw : {}
  return {
    kind: source.kind === 'zip' ? 'zip' : 'dir',
    path: textOf(source.path),
  }
}

function normalizeTarget(raw) {
  const target = isPlainObject(raw) ? raw : {}
  const login = isPlainObject(target.login) ? target.login : {}
  const lastCheck = isPlainObject(login.lastCheck)
    ? { at: textOf(login.lastCheck.at), ok: login.lastCheck.ok === true, detail: textOf(login.lastCheck.detail) }
    : null
  return {
    frontendUrl: textOf(target.frontendUrl), setup: Array.isArray(target.setup) ? target.setup.slice(0, 12) : [],
    backendUrl: textOf(target.backendUrl),
    login: {
      username: textOf(login.username),
      hasPassword: login.hasPassword === true,
      path: textOf(login.path),
      mode: LOGIN_MODES.includes(login.mode) ? login.mode : 'json',
      source: LOGIN_SOURCES.includes(login.source) ? login.source : 'manual',
      lastCheck,
    },
  }
}

function normalizeStages(raw) {
  const stages = isPlainObject(raw) ? raw : {}
  const statusOf = (key, fallback) => {
    const status = stages[key]?.status
    return STAGE_STATUSES.includes(status) ? status : fallback
  }
  return {
    config: { status: statusOf('config', 'todo') },
    design: {
      status: statusOf('design', 'locked'),
      confirmedVersion: Number.isFinite(stages.design?.confirmedVersion)
        ? Math.max(0, Math.floor(stages.design.confirmedVersion))
        : 0,
      confirmedAt: textOf(stages.design?.confirmedAt),
    },
    apitest: { status: statusOf('apitest', 'locked'), lastRunId: textOf(stages.apitest?.lastRunId) },
    review: { status: statusOf('review', 'locked'), lastRunId: textOf(stages.review?.lastRunId) },
    report: { status: statusOf('report', 'locked'), lastReportId: textOf(stages.report?.lastReportId) },
  }
}

/**
 * 合并默认值并校验项目结构。id 必须是合法项目 ID；name 允许为空（阶段状态会显示配置未完成）。
 * options.gateDefault 用于补齐缺失的门禁默认值。
 */
export function normalizeProject(raw, options = {}) {
  if (!isPlainObject(raw)) {
    throw new AppError('INTERNAL', '项目配置为空或格式不正确。', '请删除该项目后重新创建。')
  }
  if (typeof raw.id !== 'string' || !PROJECT_ID_PATTERN.test(raw.id)) {
    throw badInput('项目 ID 不合法。', '请从项目列表重新打开项目。')
  }
  const createdAt = textOf(raw.createdAt) || nowIso()
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: raw.id,
    name: textOf(raw.name).trim(),
    createdAt,
    updatedAt: textOf(raw.updatedAt) || createdAt,
    source: normalizeSource(raw.source),
    target: normalizeTarget(raw.target),
    policy: normalizePolicy(raw.policy, options),
    stages: normalizeStages(raw.stages),
  }
}

function validateName(value) {
  if (typeof value !== 'string') {
    throw badInput('缺少项目名称。', '请填写 1～40 个字符的项目名称。')
  }
  const name = value.trim(); const length = [...name].length
  if (length < 1) throw badInput('项目名称不能为空。', '请填写 1～40 个字符的项目名称。')
  if (length > PROJECT_NAME_MAX) {
    throw badInput(`项目名称不能超过 ${PROJECT_NAME_MAX} 个字符。`, '请缩短名称后重试。')
  }
  return name
}

function isHttpUrlText(text) {
  try {
    const url = new URL(text)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function validateHttpUrl(value, label, optional = false) {
  if (value === undefined || value === null || value === '') {
    if (optional) return ''
    throw badInput(`缺少${label}。`, '请填写以 http:// 或 https:// 开头的地址。')
  }
  if (typeof value !== 'string') throw badInput(`${label}必须是字符串。`, '请填写以 http:// 或 https:// 开头的地址。')
  const text = value.trim()
  if (isHttpUrlText(text)) return text
  throw badInput(`${label}必须是 http:// 或 https:// 地址。`, '请填写以 http:// 或 https:// 开头的地址。')
}

function optionalText(value, label, max) {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string') throw badInput(`${label}必须是字符串。`, '请检查后重试。')
  if (value.length > max) throw badInput(`${label}最多允许 ${max} 个字符。`, '请缩短后重试。')
  return value
}

async function resolveSourceDirectory(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw badInput('缺少源码目录路径。', '请选择一个本机文件夹。')
  }
  const input = value.trim()
  if (!isAbsolute(input)) throw badInput('源码目录必须是绝对路径。', '请通过目录选择器选择源码文件夹。')
  let real = ''
  try {
    real = await realpath(input)
  } catch (error) {
    throw badInput('源码目录不存在或无法访问。', '请重新选择一个存在的文件夹。')
  }
  let info
  try {
    info = await stat(real)
  } catch (error) {
    throw badInput('源码目录不存在或无法访问。', '请重新选择一个存在的文件夹。')
  }
  if (!info.isDirectory()) throw badInput('源码路径不是文件夹。', '请选择源码文件夹，而不是单个文件。')
  return real
}

async function allocateProjectId() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const id = newProjectId()
    if (!existsSync(projectDir(id))) return id
  }
  throw new AppError('INTERNAL', '无法生成项目编号。', '请重试；如果反复出现，请把日志文件提供给开发者。')
}

async function assertNameAvailable(name, excludeId = '') {
  for (const project of await listProjects()) {
    if (project.id === excludeId) continue
    if (project.name === name) {
      throw badInput(`项目名称「${name}」已存在。`, '请换一个名称，或打开已有项目。')
    }
  }
}

/** 读取单个项目；文件不存在返回 null，内容损坏时由 readJson 备份并返回 null。 */
export async function getProject(id) {
  const dir = projectDir(id)
  const raw = await readJson(join(dir, 'project.json'), null, { log: defaultLog })
  if (!isPlainObject(raw)) return null
  return normalizeProject({ ...raw, id })
}

/** 列出全部项目，按 updatedAt 倒序。单个项目读取失败只记 err，不影响其他项目。 */
export async function listProjects() {
  const root = join(resolveStateDir(), 'projects')
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    throw error
  }
  const projects = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !PROJECT_ID_PATTERN.test(entry.name)) continue
    try {
      const raw = await readJson(join(root, entry.name, 'project.json'), null, { log: defaultLog })
      if (isPlainObject(raw)) projects.push(normalizeProject({ ...raw, id: entry.name }))
    } catch (error) {
      await defaultLog.err('store', `读取项目失败：${entry.name}`, { error: describeError(error) })
    }
  }
  projects.sort((left, right) => {
    if (left.updatedAt !== right.updatedAt) return left.updatedAt < right.updatedAt ? 1 : -1
    return left.id < right.id ? 1 : -1
  })
  return projects
}

/** 新建项目。源码为 dir 时只记录绝对路径；为 zip 时把上传源码移动到项目目录。 */
export async function createProject(input = {}) {
  const name = validateName(input.name)
  const sourceInput = input.source
  if (!isPlainObject(sourceInput)) throw badInput('缺少源码信息。', '请选择源码目录或上传 ZIP 文件。')
  const frontendUrl = validateHttpUrl(input.frontendUrl, '前端地址')
  const backendUrl = validateHttpUrl(input.backendUrl, '后端地址', true)
  const username = optionalText(input.username, '登录用户名', 200)
  const password = optionalText(input.password, '登录密码', 500)
  await assertNameAvailable(name)

  const kind = sourceInput.kind
  let sourcePath = ''
  let uploadId = ''
  if (kind === 'dir') {
    sourcePath = await resolveSourceDirectory(sourceInput.path)
  } else if (kind === 'zip') {
    if (typeof sourceInput.uploadId !== 'string' || !sourceInput.uploadId) {
      throw badInput('缺少上传编号。', '请重新上传源码 ZIP 文件。')
    }
    uploadId = sourceInput.uploadId
    await assertUploadAvailable(uploadId)
  } else {
    throw badInput('源码类型只能是 dir 或 zip。', '请选择源码目录或上传 ZIP 文件。')
  }

  const settings = await readSettings()
  const id = await allocateProjectId()
  if (kind === 'zip') sourcePath = projectFile(id, 'source')
  const createdAt = nowIso()
  const raw = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id,
    name,
    createdAt,
    updatedAt: createdAt,
    source: { kind, path: sourcePath },
    target: {
      frontendUrl,
      backendUrl,
      login: {
        username,
        hasPassword: password.length > 0,
        path: '',
        mode: 'json',
        source: 'manual',
        lastCheck: null,
      },
    },
    policy: normalizePolicy(input.policy, settings),
    stages: {},
  }
  let project = withComputedStages(normalizeProject(raw), { pages: null, cases: null, catalog: null, apitestRun: null, reviewRun: null, reports: [] })
  const dir = projectDir(id)
  await ensureDir(dir)
  let secretWritten = false
  try {
    if (password) {
      await setSecret(`project:${id}:password`, password)
      secretWritten = true
    }
    await writeJson(projectFile(id, 'project.json'), project, { log: defaultLog })
    if (kind === 'zip') await consumeUpload(uploadId, id)
    await appendHistory(id, 'project.create', `创建项目「${name}」`)
    return project
  } catch (error) {
    // 新建过程中失败：只清理本次创建的项目目录与本项目的密码，不动源码目录。
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 })
    } catch (cleanupError) {
      await defaultLog.err('store', `清理未完成的项目目录失败：${dir}`, { error: describeError(cleanupError) })
    }
    if (secretWritten) {
      try {
        await deleteSecret(`project:${id}:`)
      } catch (cleanupError) {
        await defaultLog.err('store', `清理未完成项目的密码失败：${id}`, { error: describeError(cleanupError) })
      }
    }
    throw error
  }
}

function validateMode(value) {
  if (!LOGIN_MODES.includes(value)) {
    throw badInput(`登录方式只能是：${LOGIN_MODES.join('、')}。`, '请重新选择登录方式。')
  }
  return value
}

function assertKnownKeys(value, allowed, label) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw badInput(`${label}${key} 不允许修改。`, '请刷新页面后重试。')
  }
}

/**
 * 更新项目。只允许 name、target.*（地址与登录信息）、password、policy.*。
 * project.json 的读-改-写经过 updateJson，保证并发更新不丢字段。
 */
export async function updateProject(id, patch) {
  const existing = await getProject(id)
  if (!existing) throw projectNotFound()
  if (!isPlainObject(patch)) throw badInput('缺少要修改的内容。', '请刷新页面后重试。')
  assertKnownKeys(patch, UPDATE_TOP_KEYS, '字段 ')

  let name = null
  if ('name' in patch) {
    name = validateName(patch.name)
    await assertNameAvailable(name, id)
  }

  let targetPatch = null
  if ('target' in patch) {
    if (!isPlainObject(patch.target)) throw badInput('target 必须是对象。', '请刷新页面后重试。')
    targetPatch = patch.target
    assertKnownKeys(targetPatch, UPDATE_TARGET_KEYS, '项目目标字段 ')
    if ('login' in targetPatch) {
      if (!isPlainObject(targetPatch.login)) throw badInput('target.login 必须是对象。', '请刷新页面后重试。')
      assertKnownKeys(targetPatch.login, UPDATE_LOGIN_KEYS, '登录字段 ')
    }
  }

  let policyPatch = null
  if ('policy' in patch) {
    if (!isPlainObject(patch.policy)) throw badInput('policy 必须是对象。', '请刷新页面后重试。')
    policyPatch = patch.policy
  }

  // 先完成全部参数校验，避免校验失败时密码已经被改写。
  let targetValues = null
  if (targetPatch) {
    targetValues = { login: {} }
    if ('frontendUrl' in targetPatch) targetValues.frontendUrl = validateHttpUrl(targetPatch.frontendUrl, '前端地址')
    if ('backendUrl' in targetPatch) targetValues.backendUrl = validateHttpUrl(targetPatch.backendUrl, '后端地址', true)
    if (isPlainObject(targetPatch.login)) {
      const loginPatch = targetPatch.login
      if ('username' in loginPatch) targetValues.login.username = optionalText(loginPatch.username, '登录用户名', 200)
      if ('path' in loginPatch) targetValues.login.path = optionalText(loginPatch.path, '登录地址', 300)
      if ('mode' in loginPatch) targetValues.login.mode = validateMode(loginPatch.mode)
    }
  }

  let newPassword = null
  if ('password' in patch) {
    if (typeof patch.password !== 'string') throw badInput('密码必须是字符串。', '请重新填写密码。')
    if (patch.password.length > 500) throw badInput('密码最多允许 500 个字符。', '请确认输入是否正确。')
    newPassword = patch.password
  }
  if (newPassword !== null) {
    if (newPassword) await setSecret(`project:${id}:password`, newPassword)
    else await deleteSecret(`project:${id}:password`)
  }

  const settings = await readSettings()
  const updated = await updateJson(projectFile(id, 'project.json'), null, current => {
    if (!isPlainObject(current)) throw projectNotFound()
    const base = normalizeProject({ ...current, id })
    let target = base.target
    let targetChanged = false
    if (targetValues) {
      const frontendUrl = targetValues.frontendUrl ?? base.target.frontendUrl
      const backendUrl = targetValues.backendUrl ?? base.target.backendUrl
      const login = { ...base.target.login, ...targetValues.login }
      targetChanged = frontendUrl !== base.target.frontendUrl
        || login.username !== base.target.login.username
        || login.path !== base.target.login.path
        || login.mode !== base.target.login.mode
      target = { frontendUrl, backendUrl, login, setup: 'setup' in targetPatch ? (Array.isArray(targetPatch.setup) ? targetPatch.setup.slice(0, 12) : []) : base.target.setup }
    }
    if (newPassword !== null) target = { ...target, login: { ...target.login, hasPassword: newPassword.length > 0 } }
    const stages = { ...base.stages, review: { ...base.stages.review } }
    if (targetChanged) stages.review.status = 'stale'
    return {
      ...base,
      name: name ?? base.name,
      updatedAt: nowIso(),
      target,
      policy: policyPatch ? normalizePolicy({ ...base.policy, ...policyPatch }, settings) : normalizePolicy(base.policy, settings),
      stages,
    }
  }, { log: defaultLog })

  await appendHistory(id, 'project.update', '更新项目设置')
  return withComputedStages(updated, await getProjectData(id))
}

/** 删除预览：只统计 projects/<id> 的大小与内容数量，不处理源码目录。 */
export async function deletePreview(id) {
  const project = await getProject(id)
  if (!project) throw projectNotFound()
  return {
    name: project.name,
    dir: projectDir(id),
    sizeBytes: await directorySize(projectDir(id)),
    counts: countsFromData(await getProjectData(id)),
  }
}

/**
 * 删除项目：只删除 projects/<id> 目录，并清理以 project:<id>: 开头的凭据。
 * 源码目录（source.kind = "dir" 时）始终不碰；项目目录内没有被其他位置引用的数据。
 */
export async function deleteProject(id) {
  const project = await getProject(id)
  if (!project) throw projectNotFound()
  await rm(projectDir(id), { recursive: true, force: true, maxRetries: 3 })
  try {
    await deleteSecret(`project:${id}:`)
  } catch (error) {
    await defaultLog.err('store', `删除项目凭据失败：${id}`, { error: describeError(error) })
  }
  return { deleted: true }
}

async function requireProject(id) {
  const project = await getProject(id)
  if (!project) throw projectNotFound()
  return project
}

async function projectView(id) {
  const project = await requireProject(id)
  const data = await getProjectData(id)
  return { ...withComputedStages(project, data), counts: countsFromData(data), gate: null }
}

/**
 * T08 的 project.* action 处理器。router 只登记返回的 { handler, params, kind }。
 * context: { confirm, queueOf }
 */
export function projectHandlers(context = {}) {
  const confirm = context.confirm
  const queueOf = context.queueOf
    ?? (async () => (await import('../tasks/queue.mjs')).taskQueue)

  return {
    'project.get': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        return await projectView(projectId)
      },
    },
    'project.create': {
      kind: 'sync',
      params: {
        name: { type: 'string', min: 1, max: PROJECT_NAME_MAX },
        source: { type: 'object' },
        frontendUrl: { type: 'string', min: 1, max: 2048 },
        backendUrl: { type: 'string', min: 0, max: 2048, optional: true },
        username: { type: 'string', min: 0, max: 200, optional: true },
        password: { type: 'string', min: 0, max: 500, optional: true },
      },
      async handler({ name, source, frontendUrl, backendUrl, username, password }) {
        return await createProject({ name, source, frontendUrl, backendUrl, username, password })
      },
    },
    'project.update': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        patch: { type: 'object' },
      },
      async handler({ projectId, patch }) {
        return await updateProject(projectId, patch)
      },
    },
    'project.deletePreview': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        if (!confirm || typeof confirm.issue !== 'function') {
          throw new AppError('INTERNAL', '确认令牌模块未初始化。', '请重启插件后重试。')
        }
        const preview = await deletePreview(projectId)
        const confirmToken = confirm.issue({
          action: 'project.delete',
          projectId,
          payload: { projectId },
        })
        return { ...preview, confirmToken }
      },
    },
    'project.delete': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        confirmToken: { type: 'string', min: 0, max: 200, optional: true },
      },
      async handler({ projectId, confirmToken }) {
        if (!confirm || typeof confirm.consume !== 'function') {
          throw new AppError('INTERNAL', '确认令牌模块未初始化。', '请重启插件后重试。')
        }
        await requireProject(projectId)
        confirm.consume(confirmToken, { action: 'project.delete', projectId, payload: { projectId } })
        const tasks = await (await queueOf()).list(projectId)
        const busy = tasks.find(item => item && (item.status === 'queued' || item.status === 'running'))
        if (busy) {
          throw new AppError(
            'TASK_BUSY',
            `「${busy.label || '后台任务'}」正在运行。`,
            '等它结束，或在底部任务栏点"停止"。',
          )
        }
        return await deleteProject(projectId)
      },
    },
  }
}

export {
  appendHistory, browseDirectories, computeStages, getProjectData, projectCounts,
  readCases, readDesignPages, readHistory, saveCases, saveDesignPages,
  summarizeProject, withComputedStages,
} from './stages.mjs'
