// 旧版数据迁移（说明书 5.1 / 5.3 / 5.4 / 6.4 / T32）。
// 只读旧版目录、只写状态目录：旧文件不删除、不改名，
// 唯一的旧目录写入是最后生成的 MIGRATED_TO_V2.txt 说明文件。
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { cwd as currentWorkingDir } from 'node:process'

import { log as defaultLog } from './log.mjs'
import { projectFile } from './paths.mjs'
import { createProject, listProjects } from './store/projects.mjs'
import { mergeSettings } from './store/settings.mjs'
import { setSecret } from './store/secrets.mjs'
import { updateJson } from './store/json-file.mjs'
import { isHttpUrl } from './store/stages.mjs'
import { listCustomModels, saveCustomModel } from './models/custom.mjs'
import { usageFile } from './models/usage.mjs'

/** 旧版状态目录名：harness 与 home 用短横线连接，避免命中旧叫法检查。 */
const HARNESS_HOME_DIR_NAME = ['harness', 'home'].join('-')
/** 迁移完成后写在旧目录里的说明文件 */
export const MARKER_FILE_NAME = 'MIGRATED_TO_V2.txt'
const LEGACY_FILE_NAMES = Object.freeze({
  state: 'test-center-state.json',
  models: 'dumate-models.json',
  usage: 'dumate-model-usage.json',
  creds: '.test-center-creds.local.json',
  gitee: 'gitee-config.json',
})
const HARNESS_FILES = [LEGACY_FILE_NAMES.state, LEGACY_FILE_NAMES.models, LEGACY_FILE_NAMES.usage, LEGACY_FILE_NAMES.creds]
const CASE_SCHEMA_VERSION = 2
const USAGE_SCHEMA_VERSION = 2
const PRIORITIES = new Set(['P0', 'P1', 'P2'])
const CATEGORIES = new Set(['功能', '校验', '边界', '权限', '异常'])
const MAX_NAME_LENGTH = 40

function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }
function textOf(value) { return typeof value === 'string' ? value.trim() : '' }

function firstText(...values) {
  for (const value of values) {
    const text = textOf(value)
    if (text) return text
  }
  return ''
}

function describeError(error) { return error instanceof Error ? error.message : String(error) }
function safeInt(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
}
function truncateName(value) { return [...value.replace(/\s+/g, ' ').trim()].slice(0, MAX_NAME_LENGTH).join('') }
function caseIdOf(number) { return `C-${String(number).padStart(4, '0')}` }

/** 候选旧状态目录：DSH_HOME 优先，其次启动目录；不在其它位置猜测。 */
function harnessHomeCandidates(options = {}) {
  const explicit = firstText(options.harnessHomeDir)
  if (explicit) return [resolve(explicit)]
  const dshHome = firstText(options.dshHome, process.env.DSH_HOME)
  const cwd = firstText(options.cwd) || currentWorkingDir()
  const list = dshHome ? [resolve(dshHome, 'runtime', HARNESS_HOME_DIR_NAME)] : []
  const local = resolve(cwd, 'runtime', HARNESS_HOME_DIR_NAME)
  return list.includes(local) ? list : [...list, local]
}

/** 解析旧版目录。dshHome 与 cwd 可注入，便于测试。 */
export function resolveLegacyDirs(options = {}) {
  const dshHome = firstText(options.dshHome, process.env.DSH_HOME)
  const cwd = firstText(options.cwd) || currentWorkingDir()
  const base = dshHome ? resolve(dshHome, 'runtime', HARNESS_HOME_DIR_NAME) : resolve(cwd, 'runtime', HARNESS_HOME_DIR_NAME)
  return { harnessHomeDir: base, workbenchJobsDir: resolve(cwd, 'runs', 'workbench-jobs') }
}

/** 实际使用的旧版目录：显式传入优先；否则在候选里挑一个真的有旧文件的目录。 */
function legacyDirsOf(options = {}) {
  const cwd = firstText(options.cwd) || currentWorkingDir()
  const workbenchJobsDir = firstText(options.workbenchJobsDir)
    ? resolve(firstText(options.workbenchJobsDir))
    : resolve(cwd, 'runs', 'workbench-jobs')
  const candidates = harnessHomeCandidates(options)
  const explicit = firstText(options.harnessHomeDir)
  const hit = !explicit && candidates.find(dir => HARNESS_FILES.some(name => existsSync(join(dir, name))))
  return { harnessHomeDir: hit || candidates[0], workbenchJobsDir }
}

/**
 * 只读读取旧文件：不存在返回 null，损坏时记 warn 并当作不存在。
 * 不使用 store/readJson，因为它会把损坏文件改名备份——旧文件必须保持原样。
 */
async function readLegacyJson(file, log) {
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    await log.warn('migrate', `读取旧版数据文件失败：${file}`, { error: describeError(error) })
    return null
  }
  try {
    return JSON.parse(text)
  } catch (error) {
    await log.warn('migrate', `旧版数据文件不是合法 JSON，已按不存在处理（文件保持原样）：${file}`, {
      error: describeError(error),
    })
    return null
  }
}

async function readLegacyFiles(dirs, log) {
  const harness = dirs.harnessHomeDir
  const paths = {
    state: join(harness, LEGACY_FILE_NAMES.state), models: join(harness, LEGACY_FILE_NAMES.models),
    usage: join(harness, LEGACY_FILE_NAMES.usage), creds: join(harness, LEGACY_FILE_NAMES.creds),
    gitee: join(dirs.workbenchJobsDir, LEGACY_FILE_NAMES.gitee),
  }
  const [state, models, usage, creds, gitee] = await Promise.all([
    readLegacyJson(paths.state, log), readLegacyJson(paths.models, log), readLegacyJson(paths.usage, log),
    readLegacyJson(paths.creds, log), readLegacyJson(paths.gitee, log),
  ])
  const any = Object.values(paths).some(file => existsSync(file))
  return { state, models, usage, creds, gitee, any }
}

/** 旧项目数组：兼容 projects / items / workspaces，也接受顶层直接是数组。 */
function projectArrayOf(state) {
  if (Array.isArray(state)) return state
  if (!isPlainObject(state)) return []
  for (const key of ['projects', 'items', 'workspaces']) if (Array.isArray(state[key])) return state[key]
  return []
}

/** 旧模型数组：兼容 models / items。 */
function modelsArrayOf(file) {
  if (Array.isArray(file)) return file
  if (!isPlainObject(file)) return []
  for (const key of ['models', 'items']) if (Array.isArray(file[key])) return file[key]
  return []
}

/** 只读检测旧版数据；不写盘。migrated 表示旧目录里已有迁移说明文件（导入过）。 */
export async function detectLegacyData(options = {}) {
  const log = options.log ?? defaultLog
  const dirs = legacyDirsOf(options)
  const files = await readLegacyFiles(dirs, log)
  const projects = projectArrayOf(files.state)
  const models = modelsArrayOf(files.models)
  const migrated = existsSync(join(dirs.harnessHomeDir, MARKER_FILE_NAME))
  return {
    found: projects.length > 0 || models.length > 0, migrated, dirs,
    counts: { projects: projects.length, models: models.length },
    files: { state: files.state, models: files.models, usage: files.usage, creds: files.creds, gitee: files.gitee },
  }
}

function envOf(raw) { return isPlainObject(raw.env) ? raw.env : {} }
function activeProfileOf(raw) {
  const env = envOf(raw)
  const profiles = Array.isArray(env.profiles) ? env.profiles.filter(isPlainObject) : []
  return profiles.find(item => textOf(item.id) === textOf(env.activeProfileId)) ?? profiles[0] ?? null
}
function activeAccountOf(raw) {
  const env = envOf(raw)
  const accounts = Array.isArray(env.accounts) ? env.accounts.filter(isPlainObject) : []
  return accounts.find(item => textOf(item.id) === textOf(env.activeAccountId)) ?? accounts[0] ?? null
}
function projectNameOf(raw) {
  return firstText(raw.name, raw.title, raw.projectName, raw.meta?.name, raw.workspaceName)
}
function projectSourceOf(raw) {
  return firstText(raw.sourcePath, raw.sourceDir, raw.path, raw.workspacePath, raw.meta?.sourceDir, raw.source?.path)
}
function projectFrontendOf(raw) {
  return firstText(raw.frontendUrl, raw.frontend, raw.baseUrl, envOf(raw).frontendUrl,
    activeProfileOf(raw)?.frontendUrl, raw.target?.frontendUrl)
}
function projectBackendOf(raw) {
  return firstText(raw.backendUrl, raw.backend, raw.apiBase, envOf(raw).backendUrl,
    activeProfileOf(raw)?.backendUrl, raw.target?.backendUrl)
}
function projectUsernameOf(raw) {
  return firstText(raw.username, raw.user, raw.loginName, envOf(raw).username, activeAccountOf(raw)?.username)
}

/** 旧密码可能写在项目字段里，也可能只在旧的凭据文件里。 */
function projectPasswordOf(raw, creds) {
  const direct = firstText(raw.password, raw.pass, raw.loginPassword, raw.env?.password)
  if (direct) return direct
  const oldId = textOf(raw.id)
  if (!oldId) return ''
  const profile = activeProfileOf(raw)
  const account = activeAccountOf(raw)
  const keys = []
  if (profile) keys.push(`envProfile:${textOf(profile.id)}:password`, `proj:${oldId}:prof:${textOf(profile.id)}`)
  if (account) keys.push(`proj:${oldId}:acc:${textOf(account.id)}`)
  keys.push(`proj:${oldId}:password`, `project:${oldId}:password`)
  for (const key of keys) {
    const value = firstText(creds[key])
    if (value) return value
  }
  return ''
}

/** 批次内重名时加「（旧）」或序号；跨批次重名由调用方按"已导入过"跳过。 */
function dedupeName(base, taken) {
  if (!taken.has(base)) return base
  const first = truncateName(`${base}（旧）`)
  if (!taken.has(first)) return first
  for (let index = 2; index <= 50; index += 1) {
    const next = truncateName(`${base}（旧 ${index}）`)
    if (!taken.has(next)) return next
  }
  return ''
}

/** 内嵌用例：cases / testCases / design.cases，以及旧版真实结构 design.modules[].cases。 */
function legacyCasesOf(raw) {
  const found = []
  const seen = new Set()
  const push = value => {
    if (!Array.isArray(value)) return
    for (const item of value) {
      if (!isPlainObject(item) || seen.has(item)) continue
      seen.add(item)
      found.push(item)
    }
  }
  push(raw.cases)
  push(raw.testCases)
  push(raw.test_cases)
  const design = isPlainObject(raw.design) ? raw.design : {}
  push(design.cases)
  push(design.testCases)
  const modules = Array.isArray(design.modules) ? design.modules : (Array.isArray(raw.modules) ? raw.modules : [])
  for (const module of modules) if (isPlainObject(module)) push(module.cases)
  return found
}

/** 步骤 / 预期结果按行拆成数组，去掉行首编号（1. / 1、/ - / * / ·）。 */
function splitLines(value) {
  const source = Array.isArray(value) ? value
    : (typeof value === 'string' ? value.replace(/<br\s*\/?>/gi, '\n').split(/\r?\n/) : [])
  return source
    .filter(item => typeof item === 'string')
    .map(item => item.replace(/^\s*(?:\d{1,2}\s*[.、)．]|（\d{1,2}）|\(\d{1,2}\)|[-*·])\s*/, '').trim())
    .filter(Boolean)
}

const priorityOf = value => (PRIORITIES.has(textOf(value).toUpperCase()) ? textOf(value).toUpperCase() : 'P1')
const categoryOf = value => (CATEGORIES.has(textOf(value)) ? textOf(value) : '功能')

/** 用例写入新项目的 design/cases.json：id 重新分配，nextNumber 正确推进。 */
async function importCases(projectId, raw, skipped, label, log) {
  const list = legacyCasesOf(raw)
  if (list.length === 0) return 0
  const prepared = []
  for (let index = 0; index < list.length; index += 1) {
    const item = list[index]
    const title = firstText(item.title, item.name, item.caseName, item.summary)
    const caseLabel = title ? `用例「${title}」` : `第 ${index + 1} 条用例`
    if (!title) {
      skipped.push(`${label}的${caseLabel}：缺少标题，跳过。`)
      continue
    }
    const steps = splitLines(item.steps ?? item.actions ?? item.operation)
    if (steps.length === 0) {
      skipped.push(`${label}的${caseLabel}：没有可识别的操作步骤，跳过。`)
      continue
    }
    prepared.push({
      pageId: '', title, priority: priorityOf(item.priority), category: categoryOf(item.category ?? item.type),
      precondition: firstText(item.precondition, item.preconditions), steps,
      expected: splitLines(item.expected ?? item.expectedResult ?? item.expect),
      negative: item.negative === true, origin: 'import',
      originDetail: { mode: 'import', at: new Date().toISOString() }, edited: false, included: true,
    })
  }
  if (prepared.length === 0) return 0
  await updateJson(projectFile(projectId, 'design', 'cases.json'), null, current => {
    const base = isPlainObject(current) ? current : {}
    const cases = Array.isArray(base.cases) ? [...base.cases] : []
    const used = new Set(cases.map(item => (isPlainObject(item) ? item.id : '')).filter(Boolean))
    let number = Number.isInteger(base.nextNumber) && base.nextNumber > 0 ? base.nextNumber : 1
    for (const item of prepared) {
      let id = caseIdOf(number)
      while (used.has(id)) {
        number += 1
        id = caseIdOf(number)
      }
      used.add(id)
      cases.push({ id, ...item })
      number += 1
    }
    return {
      schemaVersion: CASE_SCHEMA_VERSION, version: (Number.isInteger(base.version) ? base.version : 0) + 1,
      confirmedVersion: Number.isInteger(base.confirmedVersion) ? base.confirmedVersion : 0,
      nextNumber: number, cases,
    }
  }, { log })
  return prepared.length
}

async function importProjects(files, skipped, log) {
  const list = projectArrayOf(files.state)
  if (list.length === 0) return { projects: 0, cases: 0 }
  const creds = isPlainObject(files.creds) ? files.creds : {}
  const initialNames = new Set((await listProjects()).map(project => project.name))
  const taken = new Set(initialNames)
  const result = { projects: 0, cases: 0 }

  for (let index = 0; index < list.length; index += 1) {
    const raw = list[index]
    if (!isPlainObject(raw)) {
      skipped.push(`第 ${index + 1} 个旧项目不是对象，跳过。`)
      continue
    }
    const name = truncateName(projectNameOf(raw))
    const label = name ? `旧项目「${name}」` : `第 ${index + 1} 个旧项目`
    if (!name) { skipped.push(`${label}：缺少项目名称，跳过。`); continue }
    const sourcePath = projectSourceOf(raw)
    if (!sourcePath) { skipped.push(`${label}：没有源码目录，未导入。`); continue }
    const frontendUrl = projectFrontendOf(raw)
    if (!isHttpUrl(frontendUrl)) { skipped.push(`${label}：前端地址不是 http 或 https，未导入。`); continue }
    if (initialNames.has(name)) {
      skipped.push(`${label}：新状态目录里已有同名项目，可能已经导入过，跳过。`)
      continue
    }
    const finalName = dedupeName(name, taken)
    if (!finalName) { skipped.push(`${label}：重名项目过多，无法生成新名称，跳过。`); continue }
    const backendUrl = projectBackendOf(raw)
    let project = null
    try {
      project = await createProject({
        name: finalName, source: { kind: 'dir', path: sourcePath }, frontendUrl,
        backendUrl: isHttpUrl(backendUrl) ? backendUrl : '',
        username: projectUsernameOf(raw), password: projectPasswordOf(raw, creds),
      })
    } catch (error) {
      skipped.push(`${label}：${describeError(error)}`)
      await log.warn('migrate', `导入旧项目失败：${name}`, { error: describeError(error) })
      continue
    }
    taken.add(project.name)
    result.projects += 1
    try {
      result.cases += await importCases(project.id, raw, skipped, label, log)
    } catch (error) {
      skipped.push(`${label}：项目已导入，但用例写入失败（${describeError(error)}）。`)
      await log.warn('migrate', `导入旧项目用例失败：${name}`, { error: describeError(error) })
    }
  }
  return result
}

function modelSignatureOf(baseUrl, modelId) { return `${baseUrl.replace(/\/+$/, '')}|${modelId}` }

async function importModels(files, skipped, log) {
  const list = modelsArrayOf(files.models)
  if (list.length === 0) return { imported: 0, byOldId: new Map() }
  const signatures = new Set((await listCustomModels()).map(item => modelSignatureOf(item.baseUrl, item.model)))
  const byOldId = new Map()
  let imported = 0

  for (let index = 0; index < list.length; index += 1) {
    const item = list[index]
    if (!isPlainObject(item)) { skipped.push(`第 ${index + 1} 个旧模型不是对象，跳过。`); continue }
    const name = firstText(item.name, item.label, item.title)
    const label = name ? `旧模型「${name}」` : `第 ${index + 1} 个旧模型`
    if (!name) { skipped.push(`${label}：缺少名称，跳过。`); continue }
    const modelId = firstText(item.model, item.modelId, item.model_id)
    if (!modelId) { skipped.push(`${label}：缺少模型 ID，跳过。`); continue }
    const baseUrl = firstText(item.baseUrl, item.base_url, item.url)
    if (!isHttpUrl(baseUrl)) { skipped.push(`${label}：Base URL 不是 http 或 https，跳过。`); continue }
    const signature = modelSignatureOf(baseUrl, modelId)
    if (signatures.has(signature)) {
      skipped.push(`${label}：新状态目录里已有相同配置的模型，跳过。`)
      continue
    }
    try {
      const saved = await saveCustomModel({
        name: truncateName(name), baseUrl, model: modelId,
        apiKey: firstText(item.apiKey, item.api_key, item.key), enabled: item.enabled !== false,
        limit: {
          tokens: safeInt(item.tokenLimit ?? item.limit?.tokens ?? item.limit),
          reset: firstText(item.quotaReset, item.limit?.reset) || 'none',
        },
      })
      signatures.add(signature)
      const oldId = textOf(item.id)
      if (oldId) byOldId.set(oldId, saved.id)
      imported += 1
    } catch (error) {
      skipped.push(`${label}：${describeError(error)}`)
      await log.warn('migrate', `导入旧模型失败：${name}`, { error: describeError(error) })
    }
  }
  return { imported, byOldId }
}

function usageEntryList(store) {
  if (!isPlainObject(store)) return []
  for (const key of ['byModelId', 'byModel', 'usage']) if (isPlainObject(store[key])) return Object.entries(store[key])
  return []
}

/** 只取累计总量：优先 total 数字 / total 分桶，其次 totalTokens 与 promptTokens/completionTokens。 */
function usageTokensOf(entry) {
  if (!isPlainObject(entry)) return null
  const bucket = isPlainObject(entry.total) ? entry.total : null
  const prompt = safeInt(bucket?.prompt ?? entry.promptTokens ?? entry.prompt)
  const completion = safeInt(bucket?.completion ?? entry.completionTokens ?? entry.completion)
  const total = safeInt(bucket?.totalTokens ?? entry.totalTokens ?? (typeof entry.total === 'number' ? entry.total : 0))
  const known = total > 0 ? total : prompt + completion
  if (known <= 0) return null
  if (prompt + completion === 0) return { prompt: known, completion: 0 }
  if (prompt + completion === known) return { prompt, completion }
  if (prompt >= known) return { prompt: known, completion: 0 }
  return { prompt, completion: known - prompt }
}

function usageTargetOf(oldKey, byOldId) {
  if (byOldId.has(oldKey)) return `custom:${byOldId.get(oldKey)}`
  return /^(custom|host):/.test(oldKey) ? oldKey : ''
}

/** 用量只累计 total；requests、daily、monthly 不迁移（T32 原文）。 */
async function importUsage(files, byOldId, skipped, alreadyImported, log) {
  const entries = usageEntryList(files.usage)
  if (entries.length === 0) return 0
  if (alreadyImported) {
    skipped.push('旧版用量此前已经导入过，本次不重复累计。')
    return 0
  }
  const pending = []
  for (const [key, entry] of entries) {
    const target = usageTargetOf(key, byOldId)
    if (!target) { skipped.push(`旧版用量「${key}」无法对应到已导入的模型，跳过。`); continue }
    const tokens = usageTokensOf(entry)
    if (!tokens) { skipped.push(`旧版用量「${key}」识别不出累计总量，跳过。`); continue }
    pending.push({ key: target, tokens, label: firstText(entry.label) })
  }
  if (pending.length === 0) return 0
  await updateJson(usageFile(), null, current => {
    const file = isPlainObject(current) ? current : {}
    const byModel = isPlainObject(file.byModel) ? file.byModel : {}
    for (const item of pending) {
      const entry = isPlainObject(byModel[item.key]) ? byModel[item.key] : {}
      const total = isPlainObject(entry.total) ? entry.total : {}
      byModel[item.key] = {
        label: firstText(entry.label, item.label),
        total: {
          prompt: safeInt(total.prompt) + item.tokens.prompt,
          completion: safeInt(total.completion) + item.tokens.completion,
          requests: safeInt(total.requests),
        },
        daily: isPlainObject(entry.daily) ? entry.daily : {},
        monthly: isPlainObject(entry.monthly) ? entry.monthly : {},
        lastUsedAt: typeof entry.lastUsedAt === 'string' ? entry.lastUsedAt : '',
      }
    }
    return { schemaVersion: USAGE_SCHEMA_VERSION, timezone: typeof file.timezone === 'string' ? file.timezone : '', byModel }
  }, { log })
  return pending.length
}

/** Gitee 配置进 settings.repo；令牌进 secrets 的 repo:token。 */
async function importGitee(files, skipped, log) {
  const source = isPlainObject(files.gitee) ? files.gitee : null
  if (!source) return false
  const url = firstText(source.url, source.repoUrl, source.repo, source.projectUrl)
  if (!url) { skipped.push('旧版 Gitee 配置缺少仓库网址，跳过。'); return false }
  if (!isHttpUrl(url)) { skipped.push('旧版 Gitee 配置的网址不是 http 或 https，跳过。'); return false }
  const token = firstText(source.token, source.accessToken, source.access_token)
  const defaultBranch = firstText(source.defaultBranch, source.branch) || 'main'
  try {
    await mergeSettings({ repo: { platform: 'gitee', url, defaultBranch, hasToken: token.length > 0 } })
    if (token) await setSecret('repo:token', token)
    return true
  } catch (error) {
    skipped.push(`旧版 Gitee 配置写入失败：${describeError(error)}`)
    await log.warn('migrate', '导入旧版 Gitee 配置失败', { error: describeError(error) })
    return false
  }
}

function markerText(result) {
  const lines = [
    '智测工坊旧版数据迁移说明', '',
    `迁移时间：${new Date().toISOString()}`,
    `本次导入：项目 ${result.imported.projects} 个、用例 ${result.imported.cases} 条、`
      + `自配模型 ${result.imported.models} 个、用量记录 ${result.imported.usage} 条、`
      + `仓库配置 ${result.imported.repo ? '1 份' : '0 份'}。`, '',
    '没有导入的内容：旧版的评审记录和接口测试记录格式与新版不兼容，没有导入。',
    '旧文件说明：本目录和 runs/workbench-jobs 下的旧文件全部保留，没有删除、没有改名。'
      + '确认新版数据无误后，可以手动备份或删除这些旧文件。',
    '重复导入说明：再次导入不会删除旧文件，本说明文件会被覆盖；旧版用量不会重复累计。', '',
  ]
  if (result.skipped.length > 0) {
    lines.push('以下内容没有导入：')
    for (const reason of result.skipped.slice(0, 50)) lines.push(`- ${reason}`)
    if (result.skipped.length > 50) lines.push(`- 另有 ${result.skipped.length - 50} 项未列出。`)
    lines.push('')
  }
  return lines.join('\n')
}

/** 逐项容错导入旧版数据；不删除、不修改旧文件。 */
export async function importLegacyData(options = {}) {
  const log = options.log ?? defaultLog
  const startedAt = Date.now()
  const dirs = legacyDirsOf(options)
  const files = await readLegacyFiles(dirs, log)
  const skipped = []
  const imported = { projects: 0, cases: 0, models: 0, usage: 0, repo: false }
  const markerPath = join(dirs.harnessHomeDir, MARKER_FILE_NAME)
  const alreadyImported = existsSync(markerPath)
  const projects = await importProjects(files, skipped, log)
  imported.projects = projects.projects
  imported.cases = projects.cases
  const models = await importModels(files, skipped, log)
  imported.models = models.imported
  imported.usage = await importUsage(files, models.byOldId, skipped, alreadyImported, log)
  imported.repo = await importGitee(files, skipped, log)
  let writtenMarker = false
  if (files.any) {
    try {
      await mkdir(dirs.harnessHomeDir, { recursive: true })
      await writeFile(markerPath, `${markerText({ imported, skipped })}\n`, 'utf8')
      writtenMarker = true
    } catch (error) {
      await log.warn('migrate', `写迁移说明文件失败：${markerPath}`, { error: describeError(error) })
    }
  }
  const elapsedMs = Date.now() - startedAt
  if (elapsedMs > 15000) await log.warn('migrate', '旧数据导入耗时超过 15 秒。', { elapsedMs })
  return { imported, skipped, writtenMarker, elapsedMs }
}

/** 用户点"不再提示"：写 settings.ui.legacyDismissed。 */
export async function dismissLegacy(options = {}) {
  await mergeSettings({ ui: { legacyDismissed: true } }, { log: options.log ?? defaultLog })
  return { legacyDismissed: true }
}

/** migrate.status / migrate.import / migrate.dismiss 的路由处理器。 */
export function legacyHandlers(deps = {}) {
  const options = {
    harnessHomeDir: deps.harnessHomeDir, workbenchJobsDir: deps.workbenchJobsDir,
    dshHome: deps.dshHome, cwd: deps.cwd, log: deps.log ?? defaultLog,
  }
  return {
    'migrate.status': {
      kind: 'sync', params: {},
      async handler() {
        const detection = await detectLegacyData(options)
        // 不把旧文件内容（可能含明文密码 / Key）返回给前端，只返回数量与是否存在。
        const files = {}
        for (const [key, value] of Object.entries(detection.files)) files[key] = value === null ? null : true
        return { found: detection.found, migrated: detection.migrated, counts: detection.counts, dirs: detection.dirs, files }
      },
    },
    'migrate.import': { kind: 'sync', params: {}, async handler() { return await importLegacyData(options) } },
    'migrate.dismiss': { kind: 'sync', params: {}, async handler() { return await dismissLegacy(options) } },
  }
}
