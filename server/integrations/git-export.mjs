// 导出到源码目录与本地 Git 提交（说明书 6.4 / T25）。
// 约束：只允许写到项目源码目录内部；提交只在本机仓库进行，不提供任何远端同步能力。
// 预览只读取状态，执行前必须持有确认令牌；所有 Git 失败都把 stderr 摘要返回给用户。
import { existsSync, statSync } from 'node:fs'
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { confirmStore as defaultConfirmStore } from '../confirm.mjs'
import { readCases } from '../design/cases.mjs'
import { buildCasesCsv } from '../design/export.mjs'
import { readTemplate } from '../design/template.mjs'
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { currentMode, modeFile, reportDirOf } from '../store/mode-paths.mjs'
import { run } from '../process.mjs'
import { listReports } from '../report/build.mjs'
import { readJson } from '../store/json-file.mjs'
import { appendHistory, getProject } from '../store/projects.mjs'
import { parseGiteeProjectUrl, syncGiteeEnterpriseTestCases } from './repo.mjs'
// 默认导出子目录、固定提交信息、Git 超时与 stderr 摘要上限。
export const DEFAULT_SUBDIR = 'tests/zhice'
export const COMMIT_MESSAGE = 'test(zhice): 更新自动化测试用例与报告'
export const GIT_TIMEOUT_MS = 30_000
export const GIT_DETAIL_LIMIT = 500
const ALLOWED_KINDS = new Set(['cases', 'report'])
const DRIVE_PREFIX = /^[A-Za-z]:/
const UNC_PREFIX = /^\\\\/
// 用 -uall 列出未跟踪目录里的每个文件，才能准确区分目标子目录内外的改动。
const STATUS_ARGS = ['status', '--porcelain', '--untracked-files=all']

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}
function badInput(message, hint = '请检查后重试。') {
  return new AppError('BAD_INPUT', message, hint)
}

function projectNotFound() {
  return new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
}
/** 截断 Git 输出，最多 500 字。 */
function summarizeOutput(value) {
  const text = String(value ?? '').trim()
  if (text.length <= GIT_DETAIL_LIMIT) return text
  return `${text.slice(0, GIT_DETAIL_LIMIT)}…`
}
function lastLines(text, count = 3) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(-count)
    .join(' / ')
}
/** 判断 candidate 是否严格位于 root 内（不含 root 本身）。 */
function isInsideRoot(root, candidate) {
  const part = relative(root, candidate)
  return part !== '' && !isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`)
}

/** 相对路径统一用正斜杠，供 Git 参数与状态比较使用。 */
function toPosixPath(value) {
  return String(value).split(sep).join('/')
}
/** 把用户填写的子目录整理成相对路径；绝对路径或盘符路径直接拒绝。 */
function normalizeSubdirInput(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  const subdir = raw || DEFAULT_SUBDIR
  if (subdir.includes('\0')) {
    throw badInput('导出子目录不合法。', '请填写不含控制字符的相对路径，例如 tests/zhice。')
  }
  if (isAbsolute(subdir) || DRIVE_PREFIX.test(subdir) || UNC_PREFIX.test(subdir) || subdir.startsWith('//')) {
    throw badInput(
      '导出子目录必须是源码目录内的相对路径。',
      '请填写类似 tests/zhice 的相对路径，不要填写盘符或绝对路径。',
    )
  }
  return subdir.replace(/\\/g, '/')
}

/**
 * 校验项目源码目录并算出导出目标。
 * 返回 { sourceDir, targetDir, subdir }，其中 subdir 是相对源码目录的 POSIX 路径。
 */
export function resolveExportTarget(project, subdir = DEFAULT_SUBDIR) {
  if (!project || typeof project !== 'object' || !project.source) {
    throw badInput('项目缺少源码目录信息。', '请重新打开项目后再导出。')
  }
  if (project.source.kind === 'zip') {
    throw badInput(
      '上传 ZIP 的项目不能导出到源码目录。',
      '请改用“下载用例 CSV”或“下载报告”，或为项目选择本机源码目录后再导出。',
    )
  }
  if (project.source.kind !== 'dir') {
    throw badInput('该项目的源码类型不支持导出到源码目录。', '请为项目选择本机源码目录后再导出。')
  }
  const rawPath = typeof project.source.path === 'string' ? project.source.path.trim() : ''
  if (!rawPath) {
    throw badInput('项目没有设置源码目录。', '请先在项目设置里选择源码目录。')
  }
  const sourceDir = resolve(rawPath)
  let info
  try {
    info = statSync(sourceDir)
  } catch (error) {
    throw badInput(
      `源码目录不存在或无法访问：${describeError(error)}`,
      '请重新选择源码目录后再导出。',
    )
  }
  if (!info.isDirectory()) {
    throw badInput('源码路径不是文件夹。', '请选择源码文件夹后再导出。')
  }

  const relativeSubdir = normalizeSubdirInput(subdir)
  const targetDir = resolve(sourceDir, relativeSubdir)
  const relativeTarget = relative(sourceDir, targetDir)
  if (relativeTarget === '' || isAbsolute(relativeTarget)
    || relativeTarget === '..' || relativeTarget.startsWith(`..${sep}`)) {
    throw badInput(
      `导出子目录「${relativeSubdir}」必须位于源码目录内。`,
      '请填写源码目录下的相对路径，例如 tests/zhice。',
    )
  }
  return { sourceDir, targetDir, subdir: toPosixPath(relativeTarget) }
}
/**
 * 执行一条 Git 命令。非 0 退出码不抛异常，由调用方转换成用户可见的错误。
 * 固定设置 GIT_TERMINAL_PROMPT=0，避免命令卡在交互式登录提示上。
 * 返回 { ok, stdout, stderr, code }。
 */
export async function gitExec(sourceDir, args = [], options = {}) {
  let result
  try {
    result = await run('git', ['-C', sourceDir, '-c', 'core.quotepath=false', ...args], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      timeoutMs: GIT_TIMEOUT_MS,
      ...options,
    })
  } catch (error) {
    return {
      ok: false,
      stdout: '',
      stderr: `无法启动 git：${describeError(error)}`,
      code: null,
    }
  }
  const stderr = result.timedOut && !result.stderr
    ? `git 命令超过 ${GIT_TIMEOUT_MS / 1000} 秒未结束。`
    : result.stderr
  return {
    ok: result.code === 0 && !result.timedOut && !result.cancelled,
    stdout: result.stdout,
    stderr,
    code: result.code,
  }
}

function gitFailure(action, result) {
  const detail = summarizeOutput(lastLines(result.stderr) || lastLines(result.stdout))
  if (detail) {
    throw badInput(`Git ${action}失败：${detail}`, '请检查源码目录与 Git 状态后重试。')
  }
  throw badInput(`Git ${action}失败，命令没有返回原因。`, '请检查源码目录与 Git 状态后重试。')
}
async function assertBranchName(sourceDir, branch) {
  const checked = await gitExec(sourceDir, ['check-ref-format', '--branch', branch])
  if (!checked.ok) {
    throw badInput(
      `分支名「${branch}」不合法。`,
      '请使用不含空格和特殊字符的分支名，例如 zhice/2026-12-07。',
    )
  }
}

function statusLines(text) {
  return String(text ?? '').split(/\r?\n/).filter(Boolean)
}
/** 从 git status --porcelain 的一行里取出路径；重命名取目标路径。 */
function statusLinePath(line) {
  const rest = line.length > 3 ? line.slice(3) : line.trim()
  const arrow = rest.indexOf(' -> ')
  const raw = (arrow >= 0 ? rest.slice(arrow + 4) : rest).trim()
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    return raw.slice(1, -1).replace(/\\(.)/g, '$1')
  }
  return raw
}

/** Git 状态路径是否落在导出子目录内。 */
function isInsideRelativeDir(dir, file) {
  const target = String(dir ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
  const value = String(file ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
  if (!target) return true
  return value === target || value.startsWith(`${target}/`)
}
/** 过滤掉目标子目录内的改动，返回其它未提交改动的行。 */
function outsideStatusLines(porcelain, targetSubdir) {
  return statusLines(porcelain)
    .filter(line => !isInsideRelativeDir(targetSubdir, statusLinePath(line)))
}

async function inspectRepo(target, options = {}) {
  const commitRequested = options.commit === true
  const requestedBranch = typeof options.branch === 'string' ? options.branch.trim() : ''
  const inside = await gitExec(target.sourceDir, ['rev-parse', '--is-inside-work-tree'])
  const isGit = inside.ok && inside.stdout.trim() === 'true'
  if (!isGit) {
    const warnings = commitRequested
      ? ['源码目录不是 Git 仓库，不能提交。']
      : []
    return {
      repo: { isGit: false, clean: true, currentBranch: '', branchExists: false },
      warnings,
    }
  }
  let warnings = []
  const symbolic = await gitExec(target.sourceDir, ['symbolic-ref', '--short', 'HEAD'])
  let currentBranch = ''
  let detached = false
  if (symbolic.ok && symbolic.stdout.trim()) {
    currentBranch = symbolic.stdout.trim()
  } else {
    const short = await gitExec(target.sourceDir, ['rev-parse', '--short', 'HEAD'])
    if (short.ok && short.stdout.trim()) {
      currentBranch = short.stdout.trim()
      detached = true
    }
  }
  if (!currentBranch) {
    warnings = [...warnings, '无法读取当前分支。']
  } else if (detached) {
    warnings = [...warnings, '当前仓库处于分离 HEAD 状态，不能提交；请先切换到一个分支。']
  }

  const status = await gitExec(target.sourceDir, STATUS_ARGS)
  let clean = true
  if (!status.ok) {
    clean = false
    warnings = [...warnings, `无法读取 Git 工作区状态：${summarizeOutput(status.stderr || status.stdout)}`]
  } else {
    clean = outsideStatusLines(status.stdout, target.subdir).length === 0
    if (!clean) warnings = [...warnings, '仓库有目标目录以外的未提交改动，提交时会自动忽略，只提交目标子目录。']
  }
  let branchExists = false
  if (commitRequested && requestedBranch) {
    await assertBranchName(target.sourceDir, requestedBranch)
    const exists = await gitExec(target.sourceDir, ['rev-parse', '--verify', `refs/heads/${requestedBranch}`])
    branchExists = exists.ok
    if (branchExists) {
      warnings = [...warnings, `分支 ${requestedBranch} 已存在，执行时会拒绝提交。`]
    }
  }

  return {
    repo: { isGit, clean, currentBranch, branchExists },
    warnings,
  }
}
function normalizeKinds(kinds) {
  if (!Array.isArray(kinds) || kinds.length === 0) {
    throw badInput(
      '请至少选择要导出的内容（用例或报告）。',
      '请勾选“用例 CSV”或“报告 HTML”后再导出。',
    )
  }
  const selected = new Set()
  for (const kind of kinds) {
    if (typeof kind !== 'string' || !ALLOWED_KINDS.has(kind)) {
      throw badInput(
        `不支持的导出内容：${String(kind)}。`,
        '只能导出用例 CSV（cases）或报告 HTML（report）。',
      )
    }
    selected.add(kind)
  }
  return [...selected].sort()
}

async function loadProject(projectId) {
  if (typeof projectId !== 'string' || !projectId.trim()) {
    throw badInput('缺少项目编号。', '请从项目页面重新发起导出。')
  }
  const project = await getProject(projectId)
  if (!project) throw projectNotFound()
  return project
}
async function requireLatestReport(projectId, deps) {
  const log = deps.log ?? defaultLog
  const reports = await listReports(projectId, { log })
  if (reports.length === 0) {
    throw badInput(
      '还没有生成报告。',
      '请先在报告步骤生成一份报告，或取消选择报告后再导出。',
    )
  }
  const reportId = reports[0].id
  const htmlPath = join(await reportDirOf(projectId, reportId), 'report.html')
  try {
    const info = await stat(htmlPath)
    if (!info.isFile()) {
      throw badInput('还没有生成报告。', '请先在报告步骤生成一份报告，或取消选择报告后再导出。')
    }
  } catch (error) {
    if (error instanceof AppError) throw error
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      throw badInput('还没有生成报告。', '请先在报告步骤生成一份报告，或取消选择报告后再导出。')
    }
    await log.err('git-export', `读取报告文件失败：${htmlPath}`, { error: describeError(error) })
    throw new AppError(
      'INTERNAL',
      `读取报告文件失败：${describeError(error)}`,
      '请重新生成报告后再导出。',
    )
  }
  return { reportId, htmlPath }
}

function buildPreviewFiles(kinds) {
  return [
    { selected: kinds.includes('cases'), name: 'cases.csv', description: '用例清单（CSV，UTF-8 带 BOM）' },
    { selected: kinds.includes('report'), name: 'report.html', description: '最近一次评审报告（单文件 HTML）' },
  ].filter(item => item.selected).map(({ name, description }) => ({ name, description }))
}

async function inspectExport(options = {}) {
  const deps = options.deps ?? {}
  const project = await loadProject(options.projectId)
  const target = resolveExportTarget(project, options.subdir)
  const kinds = normalizeKinds(options.kinds)
  const commit = options.commit === true
  const branch = typeof options.branch === 'string' ? options.branch.trim() : ''
  const targetUrl = typeof options.targetUrl === 'string' ? options.targetUrl.trim() : ''
  const caseIds = Array.isArray(options.caseIds) ? options.caseIds.filter(id => typeof id === 'string' && id.trim()) : []
  let cleanTargetUrl = ''
  if (targetUrl) {
    const parsedUrl = parseGiteeProjectUrl(targetUrl)
    if (!parsedUrl.valid) throw badInput(parsedUrl.error, '请填写 Gitee 企业版测试用例页的完整网址。')
    cleanTargetUrl = parsedUrl.cleanWebUrl
  }
  const report = kinds.includes('report') ? await requireLatestReport(options.projectId, deps) : null
  const repoState = await inspectRepo(target, { commit, branch })
  return {
    project, target, kinds, commit, branch, targetUrl: cleanTargetUrl, caseIds, report,
    repo: repoState.repo, warnings: repoState.warnings, files: buildPreviewFiles(kinds),
  }
}

export async function previewExport(options = {}) {
  const inspected = await inspectExport(options)
  return {
    targetDir: inspected.target.targetDir,
    targetUrl: inspected.targetUrl,
    files: inspected.files,
    repo: inspected.repo,
    warnings: inspected.warnings,
  }
}

/** 创建目标目录并确认最终真实路径仍在源码目录内。 */
async function ensureTargetDir(target) {
  let realSource
  try {
    realSource = await realpath(target.sourceDir)
  } catch (error) {
    throw badInput(`无法访问源码目录：${describeError(error)}`, '请重新选择源码目录后再导出。')
  }
  // 先检查最近的已存在目录，避免经符号链接在源码目录外创建新目录。
  let probe = target.targetDir
  while (!existsSync(probe)) probe = dirname(probe)
  let realProbe
  try {
    realProbe = await realpath(probe)
  } catch (error) {
    throw badInput(`无法访问导出目录：${describeError(error)}`, '请检查源码目录与子目录权限后重试。')
  }
  if (!(realProbe === realSource || isInsideRoot(realSource, realProbe))) {
    throw badInput(
      '导出目录解析后不在源码目录内。',
      '请检查源码目录里是否有指向外部的链接，改用普通子目录后重试。',
    )
  }
  try {
    await mkdir(target.targetDir, { recursive: true })
  } catch (error) {
    throw badInput(`创建导出目录失败：${describeError(error)}`, '请检查源码目录与子目录权限后重试。')
  }
  let realTarget
  try {
    realTarget = await realpath(target.targetDir)
  } catch (error) {
    throw badInput(`无法访问导出目录：${describeError(error)}`, '请检查源码目录与子目录权限后重试。')
  }
  if (!isInsideRoot(realSource, realTarget)) {
    throw badInput(
      '导出目录解析后不在源码目录内。',
      '请检查源码目录里是否有指向外部的链接，改用普通子目录后重试。',
    )
  }
}

async function writeTargetFile(targetDir, name, content) {
  try {
    await writeFile(join(targetDir, name), content)
  } catch (error) {
    throw badInput(
      `写入 ${name} 失败：${describeError(error)}`,
      '请检查源码目录与目标子目录的写入权限后重试。',
    )
  }
}

async function writeCasesFile(projectId, targetDir, log) {
  const pagesFile = await readJson(await modeFile(projectId, 'design', 'pages.json', await currentMode(projectId)), null, { log })
  const casesFile = await readCases(projectId, { log })
  const template = await readTemplate(projectId, { log })
  const csv = buildCasesCsv({ pages: pagesFile, casesFile, template })
  await writeTargetFile(targetDir, 'cases.csv', Buffer.from(csv, 'utf8'))
}

async function writeReportFile(report, targetDir) {
  let content
  try {
    content = await readFile(report.htmlPath)
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      throw badInput('还没有生成报告。', '请先在报告步骤生成一份报告，或取消选择报告后再导出。')
    }
    throw badInput(
      `读取报告文件失败：${describeError(error)}`,
      '请重新生成报告后再导出。',
    )
  }
  await writeTargetFile(targetDir, 'report.html', content)
}

async function commitExport({ target, repo, branch, log }) {
  if (!repo.isGit) {
    throw badInput(
      '源码目录不是 Git 仓库。',
      '请在该目录执行 git init，或取消勾选“同时提交到本地 Git”后重试。',
    )
  }

  const branchName = typeof branch === 'string' ? branch.trim() : ''
  if (branchName) {
    await assertBranchName(target.sourceDir, branchName)
    const exists = await gitExec(target.sourceDir, ['rev-parse', '--verify', `refs/heads/${branchName}`])
    if (exists.ok) {
      throw badInput(
        `分支 ${branchName} 已存在，请换一个分支名。`,
        '请填写一个当前仓库里还没有的新分支名，例如 zhice/2026-12-07。',
      )
    }
    const created = await gitExec(target.sourceDir, ['switch', '-c', branchName])
    if (!created.ok) gitFailure('创建分支', created)
  } else {
    const symbolic = await gitExec(target.sourceDir, ['symbolic-ref', '--short', 'HEAD'])
    if (!symbolic.ok || !symbolic.stdout.trim()) {
      throw badInput(
        '当前仓库处于分离 HEAD 状态，不能提交。',
        '请先切换到一个分支，或填写新分支名后再提交。',
      )
    }
  }

  const staged = await gitExec(target.sourceDir, ['add', '--', target.subdir])
  if (!staged.ok) gitFailure('暂存文件', staged)

  const committed = await gitExec(target.sourceDir, ['commit', '--only', '-m', COMMIT_MESSAGE, '--', target.subdir])
  if (!committed.ok) gitFailure('提交', committed)

  const head = await gitExec(target.sourceDir, ['rev-parse', 'HEAD'])
  if (!head.ok) gitFailure('读取提交编号', head)

  let currentBranch = branchName
  if (!currentBranch) {
    const symbolic = await gitExec(target.sourceDir, ['symbolic-ref', '--short', 'HEAD'])
    if (!symbolic.ok || !symbolic.stdout.trim()) gitFailure('读取当前分支', symbolic)
    currentBranch = symbolic.stdout.trim()
  }

  await log.info('git-export', `本地提交完成：${currentBranch} ${head.stdout.trim().slice(0, 12)}`, {
    targetDir: target.targetDir,
  })
  return { branch: currentBranch, sha: head.stdout.trim() }
}

/**
 * 执行导出：先重新读取当前状态，再写入文件；勾选提交时只在本机仓库提交。
 * 返回 { written, commit?: { branch, sha } }。
 */
export async function runExport(options = {}) {
  const deps = options.deps ?? {}
  const log = deps.log ?? defaultLog
  const inspected = await inspectExport(options)
  const { target, kinds, report } = inspected

  await ensureTargetDir(target)
  let written = []
  if (kinds.includes('cases')) {
    await writeCasesFile(options.projectId, target.targetDir, log)
    written = [...written, 'cases.csv']
  }
  if (kinds.includes('report')) {
    await writeReportFile(report, target.targetDir)
    written = [...written, 'report.html']
  }

  let commitInfo = null
  if (inspected.commit) {
    commitInfo = await commitExport({ target, repo: inspected.repo, branch: inspected.branch, log })
  }
  let synced = null
  if (inspected.targetUrl) {
    const casesFile = await readCases(options.projectId, { log })
    const all = Array.isArray(casesFile?.cases) ? casesFile.cases : []
    const idSet = new Set(inspected.caseIds || [])
    const list = idSet.size > 0 ? all.filter(item => item && idSet.has(item.id)) : all.filter(item => item && item.included !== false)
    synced = await syncGiteeEnterpriseTestCases({ projectUrl: inspected.targetUrl, cases: list }, deps)
  }

  await appendHistory(options.projectId, 'gitExport.run', `导出测试资产 · ${inspected.targetUrl || target.targetDir}`)
  return { written, ...(commitInfo ? { commit: commitInfo } : {}), ...(synced ? { synced } : {}) }
}

function normalizePayload(params = {}) {
  const projectId = params.projectId
  const subdirRaw = typeof params.subdir === 'string' ? params.subdir.trim() : ''
  return {
    projectId,
    kinds: normalizeKinds(params.kinds),
    subdir: (subdirRaw || DEFAULT_SUBDIR).replace(/\\/g, '/'),
    commit: params.commit === true,
    branch: typeof params.branch === 'string' ? params.branch.trim() : '',
    targetUrl: typeof params.targetUrl === 'string' ? params.targetUrl.trim() : '',
    caseIds: Array.isArray(params.caseIds) ? params.caseIds.filter(id => typeof id === 'string' && id.trim()) : [],
  }
}

export function gitExportHandlers(deps = {}) {
  const confirm = deps.confirm ?? defaultConfirmStore
  const sharedDeps = { log: deps.log }
  const baseParams = {
    projectId: { type: 'string', min: 1, max: 32 },
    kinds: { type: 'array', item: { type: 'string', min: 0, max: 20 }, max: 10 },
    subdir: { type: 'string', min: 0, max: 200, optional: true },
    commit: { type: 'bool', optional: true },
    branch: { type: 'string', min: 0, max: 200, optional: true },
    targetUrl: { type: 'string', min: 0, max: 500, optional: true },
    caseIds: { type: 'array', item: { type: 'string', min: 1, max: 64 }, max: 500, optional: true },
  }

  return {
    'gitExport.preview': {
      kind: 'sync',
      params: baseParams,
      async handler(params) {
        if (!confirm || typeof confirm.issue !== 'function') {
          throw new AppError('INTERNAL', '确认令牌模块未初始化。', '请重启插件后重试。')
        }
        const payload = normalizePayload(params)
        const preview = await previewExport({ ...payload, deps: sharedDeps })
        const confirmToken = confirm.issue({
          action: 'gitExport.run',
          projectId: payload.projectId,
          payload,
        })
        return { ...preview, confirmToken }
      },
    },
    'gitExport.run': {
      kind: 'sync',
      params: { ...baseParams, confirmToken: { type: 'string', min: 0, max: 100, optional: true } },
      async handler(params) {
        if (!confirm || typeof confirm.consume !== 'function') {
          throw new AppError('INTERNAL', '确认令牌模块未初始化。', '请重启插件后重试。')
        }
        const payload = normalizePayload(params)
        confirm.consume(params.confirmToken, {
          action: 'gitExport.run',
          projectId: payload.projectId,
          payload,
        })
        return await runExport({ ...payload, deps: sharedDeps })
      },
    },
  }
}
