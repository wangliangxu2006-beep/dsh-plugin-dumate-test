// 插件自检与自动更新（从 GitHub 检查并拉取最新代码）。
// 支持本地 git pull、git clone 增量覆盖以及 pnpm/npm 回退拉取。
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { AppError } from './errors.mjs'
import { log as defaultLog } from './log.mjs'
import { resolveStateDir } from './paths.mjs'
import { run } from './process.mjs'
import { readJson, writeJson } from './store/json-file.mjs'

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const GITHUB_REPO = 'wangliangxu2006-beep/dsh-plugin-dumate-test'
// EXE 分支自带桌面壳与本地评审修复；检查更新与 git pull 都按这个分支走。
// 需要临时切分支排查时用 DUMATE_UPDATE_BRANCH 覆盖，不必改代码。
const GITHUB_BRANCH = process.env.DUMATE_UPDATE_BRANCH || 'exe'
const GITHUB_GIT_URL = `https://github.com/${GITHUB_REPO}.git`
const GITHUB_SPEC = `github:${GITHUB_REPO}#${GITHUB_BRANCH}`
const SYNC_FILES = ['package.json', 'host.mjs', 'dsh-resolve.mjs', 'source.mjs', 'readonly-tools.mjs', 'client.js', 'cordis.patch.yml', 'server', 'python', 'locale', 'docs']
const CHECK_CACHE_MS = 5 * 60 * 1000
const CHECK_TIMEOUT_MS = 4500
const UPDATE_TIMEOUT_MS = 60_000

let cachedCheck = null
let cachedAt = 0

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function updateStatePath() {
  return join(resolveStateDir(), 'plugin-update.json')
}

async function readLocalPkg() {
  try {
    const raw = await readFile(join(PLUGIN_ROOT, 'package.json'), 'utf8')
    return JSON.parse(raw)
  } catch (error) {
    await defaultLog.warn('update', `读取本地 package.json 失败：${describeError(error)}`)
    return {}
  }
}

async function readLocalGitSha() {
  if (!existsSync(join(PLUGIN_ROOT, '.git'))) return ''
  try {
    const res = await run('git', ['rev-parse', 'HEAD'], { cwd: PLUGIN_ROOT, timeoutMs: 3000 })
    return res.code === 0 ? String(res.stdout || '').trim() : ''
  } catch (error) {
    await defaultLog.warn('update', `读取本地 git HEAD 失败：${describeError(error)}`)
    return ''
  }
}

async function findProfileDir() {
  let dir = dirname(PLUGIN_ROOT)
  for (let i = 0; i < 4; i += 1) {
    const pkgPath = join(dir, 'package.json')
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(await readFile(pkgPath, 'utf8'))
        if (pkg?.dsh?.profile || pkg?.dependencies?.['@dumate/harness-test-workbench']) return dir
      } catch (error) {
        await defaultLog.warn('update', `检查 profile 目录失败：${describeError(error)}`)
      }
    }
    const parent = dirname(dir)
    if (!parent || parent === dir) break
    dir = parent
  }
  return ''
}

export async function checkPluginUpdate(options = {}) {
  const force = options.force === true
  const now = Date.now()
  if (!force && cachedCheck && now - cachedAt < CHECK_CACHE_MS) return cachedCheck

  const pkg = await readLocalPkg()
  const localVersion = typeof pkg.version === 'string' ? pkg.version : '0.0.0'
  const gitSha = await readLocalGitSha()
  const resolvedMatch = typeof pkg._resolved === 'string' ? pkg._resolved.match(/#([0-9a-f]{7,40})$/i) : null
  const resolvedSha = resolvedMatch ? resolvedMatch[1] : ''
  const state = await readJson(updateStatePath(), null, { log: defaultLog })
  const localSha = gitSha || (typeof pkg.gitHead === 'string' ? pkg.gitHead : '') || resolvedSha || (typeof state?.installedSha === 'string' ? state.installedSha : '')
  const isGitRepo = existsSync(join(PLUGIN_ROOT, '.git'))

  const fetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : globalThis.fetch
  if (typeof fetchImpl !== 'function') {
    return {
      localVersion, localSha, localShort: localSha ? localSha.slice(0, 7) : '',
      remoteSha: '', remoteShort: '', remoteMessage: '', remoteDate: '',
      hasUpdate: false, canAutoUpdate: true, error: '当前环境不支持网络检查。',
    }
  }

  let remoteSha = ''
  let remoteMessage = ''
  let remoteDate = ''
  let errorText = ''
  try {
    const resp = await fetchImpl(`https://api.github.com/repos/${GITHUB_REPO}/commits/${GITHUB_BRANCH}`, {
      headers: { Accept: 'application/vnd.github.v3+json', 'User-Agent': 'dumate-harness-test-workbench' },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    const data = await resp.json()
    remoteSha = typeof data?.sha === 'string' ? data.sha.trim() : ''
    remoteMessage = typeof data?.commit?.message === 'string' ? data.commit.message.split('\n')[0].trim() : ''
    remoteDate = typeof data?.commit?.committer?.date === 'string' ? data.commit.committer.date : ''
  } catch (error) {
    errorText = describeError(error)
    await defaultLog.warn('update', `检查 GitHub 更新失败：${errorText}`)
  }

  const hasUpdate = Boolean(remoteSha && localSha && !remoteSha.startsWith(localSha) && !localSha.startsWith(remoteSha))
  const result = {
    localVersion,
    localSha,
    localShort: localSha ? localSha.slice(0, 7) : '',
    remoteSha,
    remoteShort: remoteSha ? remoteSha.slice(0, 7) : '',
    remoteMessage,
    remoteDate,
    hasUpdate,
    canAutoUpdate: true,
    mode: isGitRepo ? 'git' : 'git-sync',
    error: errorText,
  }
  if (!errorText) {
    cachedCheck = result
    cachedAt = now
  }
  return result
}

export async function applyPluginUpdate(options = {}) {
  const isGitRepo = existsSync(join(PLUGIN_ROOT, '.git'))
  if (isGitRepo) {
    const res = await run('git', ['pull', '--ff-only', 'origin', GITHUB_BRANCH], {
      cwd: PLUGIN_ROOT,
      timeoutMs: UPDATE_TIMEOUT_MS,
    })
    if (res.code !== 0) {
      const detail = String(res.stderr || res.stdout || '').trim()
      throw new AppError(
        'BAD_INPUT',
        `拉取最新代码失败：${detail || `退出码 ${res.code}`}`,
        '请检查网络连接，或确认本地插件目录没有未提交的冲突改动。',
      )
    }
    const nextSha = await readLocalGitSha()
    cachedCheck = null
    cachedAt = 0
    return {
      ok: true,
      method: 'git',
      sha: nextSha ? nextSha.slice(0, 7) : '',
      message: '已从 GitHub 拉取最新代码，刷新页面或重启 DeepSeek Harness 后生效。',
    }
  }

  const tmpDir = join(resolveStateDir(), `update-${Date.now()}`)
  try {
    await mkdir(dirname(tmpDir), { recursive: true })
    const cloneRes = await run('git', ['clone', '--depth', '1', '--branch', GITHUB_BRANCH, GITHUB_GIT_URL, tmpDir], {
      cwd: dirname(tmpDir),
      timeoutMs: UPDATE_TIMEOUT_MS,
    })
    if (cloneRes.code === 0) {
      const shaRes = await run('git', ['rev-parse', 'HEAD'], { cwd: tmpDir, timeoutMs: 3000 })
      const clonedSha = shaRes.code === 0 ? String(shaRes.stdout || '').trim() : ''
      for (const name of SYNC_FILES) {
        const src = join(tmpDir, name)
        if (existsSync(src)) await cp(src, join(PLUGIN_ROOT, name), { recursive: true, force: true })
      }
      const nextSha = clonedSha || (await checkPluginUpdate({ force: true, fetchImpl: options.fetchImpl })).remoteSha
      if (nextSha) await writeJson(updateStatePath(), { installedSha: nextSha, updatedAt: new Date().toISOString() }, { log: defaultLog })
      cachedCheck = null; cachedAt = 0
      return {
        ok: true,
        method: 'git-sync',
        sha: nextSha ? nextSha.slice(0, 7) : '',
        message: '已从 GitHub 拉取最新代码并更新本地插件，刷新页面或重启 DeepSeek Harness 后生效。',
      }
    }
    const profileDir = await findProfileDir()
    if (profileDir) {
      const wrapCmd = (tool, args) => (process.platform === 'win32' ? ['cmd.exe', ['/d', '/c', tool, ...args]] : [tool, args])
      for (const tool of ['pnpm', 'npm']) {
        const [bin, argv] = wrapCmd(tool, [tool === 'pnpm' ? 'add' : 'install', GITHUB_SPEC])
        const res = await run(bin, argv, { cwd: profileDir, timeoutMs: UPDATE_TIMEOUT_MS }).catch(err => ({ code: 1, stderr: describeError(err), stdout: '' }))
        if (res.code === 0) {
          const latest = await checkPluginUpdate({ force: true, fetchImpl: options.fetchImpl })
          if (latest.remoteSha) await writeJson(updateStatePath(), { installedSha: latest.remoteSha, updatedAt: new Date().toISOString() }, { log: defaultLog })
          cachedCheck = null; cachedAt = 0
          return { ok: true, method: tool, sha: latest.remoteShort || '', message: '已拉取并安装最新版本，请重启 DeepSeek Harness 以加载新版。' }
        }
      }
    }
    const detail = String(cloneRes.stderr || cloneRes.stdout || '').trim()
    throw new AppError('BAD_INPUT', `拉取最新代码失败：${detail || `退出码 ${cloneRes.code}`}`, '请确认本机已安装 Git 且能正常访问 GitHub。')
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(err => defaultLog.debug('update', `清理更新临时目录失败：${describeError(err)}`))
  }
}

export function updateHandlers() {
  return {
    'plugin.checkUpdate': {
      kind: 'sync',
      params: { force: { type: 'bool', optional: true } },
      async handler({ force }) { return await checkPluginUpdate({ force: force === true }) },
    },
    'plugin.applyUpdate': {
      kind: 'sync',
      params: {},
      async handler() { return await applyPluginUpdate() },
    },
  }
}
