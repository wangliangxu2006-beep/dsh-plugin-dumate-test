import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, readFile, readdir, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { pythonExecutable } from './workflow.mjs'
import { diagnoseCaseWithHarness } from './harness-agent.mjs'
import { listCustomModelsForClient, getWorkbenchSettings } from './model-store.mjs'

// Windows 上录屏临时文件可能被残留进程短暂占用：直接 1ms 原子改名为 .deleted-* 立即从列表消失，
// 再在后台异步清理磁盘，确保删除操作秒级响应、绝不卡顿或抛 500。
async function removeRunDirSafely(dir) {
  const graveyard = `${dir}.deleted-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  try {
    await rename(dir, graveyard)
    rm(graveyard, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }).catch(() => {})
    return
  } catch (error) {
    if (error?.code === 'ENOENT') return
  }
  rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }).catch(() => {})
}

// Windows 的 venv python 是「启动器 + 真实解释器」两层进程，child.kill() 只会杀掉外层启动器，
// 真正的评审进程和它拉起的 Chromium/ffmpeg 会变成孤儿继续吃满 CPU（也是「点了停止却一直卡」的根因）。
// 这里按进程树强杀，并清理没有父进程的 Playwright 浏览器/录屏编码残留。
function killProcessTree(pid) {
  return new Promise(resolve => {
    if (!pid) return resolve()
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 15_000 }, () => resolve())
      return
    }
    try { process.kill(-pid, 'SIGKILL') } catch { try { process.kill(pid, 'SIGKILL') } catch {} }
    resolve()
  })
}

function sweepStaleReviewProcesses(runDir) {
  return new Promise(resolve => {
    if (process.platform !== 'win32') return resolve()
    const script = [
      "$ErrorActionPreference='SilentlyContinue'",
      '$all=@(Get-CimInstance Win32_Process)',
      '$ids=@($all | ForEach-Object { $_.ProcessId })',
      '$dir=$env:DUMATE_SWEEP_DIR',
      '$t=@()',
      "if($dir){ $t+=@($all | Where-Object { $_.Name -match '^python' -and $_.CommandLine -and $_.CommandLine.Contains('auto_review_runner') -and $_.CommandLine.Contains($dir) }) }",
      "$t+=@($all | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('ms-playwright') -and ($ids -notcontains $_.ParentProcessId) -and $_.Name -match 'chrome|ffmpeg' })",
      '$t | Select-Object -ExpandProperty ProcessId -Unique | ForEach-Object { taskkill /PID $_ /T /F | Out-Null }',
    ].join('; ')
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 20_000,
      env: { ...process.env, DUMATE_SWEEP_DIR: String(runDir || '') },
    }, () => resolve())
  })
}

const NATIVE_STAGES = new Set([
  'selecting_sources',
  'analyzing_project',
  'reviewing_project',
  'generating_cases',
  'reviewing_cases',
])

const MEDIA_MIME_TYPES = {
  '.png': 'image/png',
  '.webm': 'video/webm',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.py': 'text/x-python; charset=utf-8',
  '.zip': 'application/zip',
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
const MAX_RANGE_CHUNK_BYTES = 4 * 1024 * 1024
const MAX_BUFFERED_MEDIA_BYTES = 16 * 1024 * 1024
const ACTIVE_GEN_STAGES = new Set([
  'generating_code',
  'scanning_source',
  'writing_code',
  'reviewing_code',
  'repairing_code',
])

export class AutoReviewError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'AutoReviewError'
    this.status = status
  }
}

function inside(root, candidate) {
  const part = relative(root, candidate)
  return part === '' || (!isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep))
}

function validateRunId(id) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{4,80}$/.test(id)) {
    throw new AutoReviewError('评审任务编号无效。', 400)
  }
  return id
}

function validateBaseUrl(raw, { required = false } = {}) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (!text) {
    if (required) throw new AutoReviewError('请填写有效的目标项目网址（以 http:// 或 https:// 开头）。', 400)
    return ''
  }
  let parsed
  try {
    parsed = new URL(text)
  } catch {
    throw new AutoReviewError('目标项目网址格式不正确，请输入完整的 http:// 或 https:// 地址。', 400)
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
    throw new AutoReviewError('目标项目网址仅支持 http:// 或 https:// 协议。', 400)
  }
  return text.replace(/\/+$/, '')
}

function validateLoginPath(raw, fallback = '/login') {
  if (raw === undefined || raw === null) return fallback || '/login'
  const text = String(raw).trim()
  if (!text) return '/login'
  if (text.length > 240 || /[\x00-\x1f]/.test(text)) {
    throw new AutoReviewError('登录路径格式无效。', 400)
  }
  if (/^https?:\/\//i.test(text) || text.startsWith('/')) return text
  return '/' + text
}

function validateSourcePath(raw) {
  if (raw === undefined || raw === null) return ''
  const text = String(raw).trim()
  if (text.length > 500 || text.includes('\0')) {
    throw new AutoReviewError('被测项目目录路径无效。', 400)
  }
  return text
}

function sanitizeFileName(raw) {
  const name = basename(String(raw || '').trim())
  if (!name || name.length > 180 || /[/\\\x00-\x1f]/.test(name) || !/\.(csv|xlsx)$/i.test(name)) {
    throw new AutoReviewError('请上传有效的 CSV（.csv）或 Excel（.xlsx）测试用例文件。', 400)
  }
  return name.replace(/[<>:"|?*]/g, '_')
}

function decodeBase64File(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new AutoReviewError('上传的测试用例文件内容为空。', 400)
  }
  const stripped = raw.trim().replace(/^data:[^;]+;base64,/i, '')
  const buffer = Buffer.from(stripped, 'base64')
  if (!buffer.length) {
    throw new AutoReviewError('上传的测试用例文件内容无法解析。', 400)
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new AutoReviewError('上传的测试用例文件不能超过 20 MiB。', 400)
  }
  return buffer
}

async function readJsonSafe(filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null
    throw error
  }
}

async function readTextSafe(filePath) {
  try {
    return await readFile(filePath, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return ''
    throw error
  }
}

async function writeJsonAtomic(filePath, data) {
  const temporary = `${filePath}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
    for (const pause of [15, 35, 80, 150, 300, null]) {
      try {
        await rename(temporary, filePath)
        return
      } catch (error) {
        if (pause === null || process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) {
          throw error
        }
        await delay(pause)
      }
    }
  } finally {
    await unlink(temporary).catch(() => {})
  }
}

function attachNativeTransport(child, nativeModel) {
  const abort = new AbortController()
  const lines = createInterface({ input: child.stdout })
  const stop = () => abort.abort()
  child.once('close', stop)
  child.once('error', stop)
  lines.on('line', async line => {
    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      return
    }
    if (!parsed || typeof parsed !== 'object') return
    if (parsed.close === true) {
      if (!child.stdin.destroyed) child.stdin.end()
      return
    }
    const { id, prompt, stage, label } = parsed
    const timeoutSeconds = Number(process.env.DUMATE_AUTO_REVIEW_TIMEOUT) || 180
    const timeout = AbortSignal.timeout(Math.max(60, Math.min(timeoutSeconds, 300)) * 1000)
    let result
    try {
      if (!Number.isSafeInteger(id) || typeof prompt !== 'string' || !prompt || prompt.length > 600_000 || !NATIVE_STAGES.has(stage)) {
        throw new Error('自动评审模型请求无效。')
      }
      const displayLabel = typeof label === 'string' ? label.slice(0, 160) : ''
      const rawOutcome = await nativeModel(prompt, AbortSignal.any([abort.signal, timeout]), {
        stage,
        label: displayLabel,
        attempt: 1,
      })
      const reply = typeof rawOutcome === 'string' ? rawOutcome : rawOutcome?.reply
      if (typeof reply !== 'string') {
        throw new Error('模型未返回有效的文本结果。')
      }
      result = { reply }
    } catch (error) {
      result = timeout.aborted ? { timeout: true } : { error: error?.message || '模型请求失败。' }
    }
    if (id !== undefined && !abort.signal.aborted && !child.stdin.destroyed) {
      child.stdin.write(JSON.stringify({ id, ...result }) + '\n')
    }
  })
}

function runPythonSyncLike(pythonBin, args, cwd) {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(pythonBin, args, { cwd, windowsHide: true, timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr || stdout || error.message || '').trim().slice(0, 400)
        rejectPromise(new AutoReviewError(detail || '解析测试用例失败，请检查文件格式。', 400))
      } else {
        resolvePromise({ stdout, stderr })
      }
    })
  })
}

function extractSourceJobModules(job) {
  const cases = Array.isArray(job?.casePlan?.cases) ? job.casePlan.cases : []
  const pathsById = new Map(
    (Array.isArray(job?.analysis?.paths) ? job.analysis.paths : [])
      .filter(p => p && typeof p === 'object' && p.id)
      .map(p => [p.id, p]),
  )
  const seen = new Set()
  const modules = []
  for (const item of cases) {
    const page = item?.page || pathsById.get(item?.pathId)?.page || {}
    const mod = String(page.title || item?.area || '默认模块').trim() || '默认模块'
    if (!seen.has(mod)) {
      seen.add(mod)
      modules.push(mod)
    }
  }
  return modules
}

export function createAutoReviewManager(projectDirectory, { listJobs = async () => [], nativeModel = null, harnessCtx = null } = {}) {
  const runsRoot = join(projectDirectory, 'runs', 'auto-review-runs')
  const runnerScript = join(projectDirectory, 'test-agent', 'auto_review_runner.py')
  const credsByRunId = new Map()
  const active = new Map() // id -> { mode: 'generating' | 'executing', token: symbol }
  const activeDiag = new Map() // id -> { caseIds: Set<string>, startedAt: string }

  function runDirFor(id) {
    const safeId = validateRunId(id)
    const dir = resolve(runsRoot, safeId)
    if (!inside(runsRoot, dir) || relative(runsRoot, dir) === '') {
      throw new AutoReviewError('评审任务路径无效。', 400)
    }
    return dir
  }

  async function hydrateCredentials(id, fallbackLoginPath = '/login') {
    if (credsByRunId.has(id)) return credsByRunId.get(id)
    const runDir = runDirFor(id)
    const saved = await readJsonSafe(join(runDir, '.creds.local.json'))
    if (saved && typeof saved === 'object') {
      const loaded = {
        adminUser: typeof saved.adminUser === 'string' ? saved.adminUser : '',
        adminPass: typeof saved.adminPass === 'string' ? saved.adminPass : '',
        normalUser: typeof saved.normalUser === 'string' ? saved.normalUser : '',
        normalPass: typeof saved.normalPass === 'string' ? saved.normalPass : '',
        loginPath: validateLoginPath(saved.loginPath, fallbackLoginPath || '/login'),
      }
      credsByRunId.set(id, loaded)
      return loaded
    }
    return null
  }

  async function persistCredentials(id, creds) {
    try {
      const runDir = runDirFor(id)
      await writeJsonAtomic(join(runDir, '.creds.local.json'), {
        adminUser: creds.adminUser || '',
        adminPass: creds.adminPass || '',
        normalUser: creds.normalUser || '',
        normalPass: creds.normalPass || '',
        loginPath: creds.loginPath || '/login',
      })
    } catch {}
  }

  function mergeCredentials(id, input = {}, fallbackLoginPath = '/login') {
    const existing = credsByRunId.get(id) || {
      adminUser: '',
      adminPass: '',
      normalUser: '',
      normalPass: '',
      loginPath: fallbackLoginPath || '/login',
    }
    const next = { ...existing }
    if (input.loginPath !== undefined) {
      next.loginPath = validateLoginPath(input.loginPath, existing.loginPath || '/login')
    }
    if (input.clearAdminCreds === true) {
      next.adminUser = ''
      next.adminPass = ''
    } else {
      if (typeof input.adminUser === 'string' && input.adminUser.trim()) {
        next.adminUser = input.adminUser.trim()
      }
      if (typeof input.adminPass === 'string' && input.adminPass.trim()) {
        next.adminPass = input.adminPass.trim()
      }
    }
    if (input.clearNormalCreds === true) {
      next.normalUser = ''
      next.normalPass = ''
    } else {
      if (typeof input.normalUser === 'string' && input.normalUser.trim()) {
        next.normalUser = input.normalUser.trim()
      }
      if (typeof input.normalPass === 'string' && input.normalPass.trim()) {
        next.normalPass = input.normalPass.trim()
      }
    }
    credsByRunId.set(id, next)
    void persistCredentials(id, next)
    return next
  }

  function buildRunSummary(id, meta, { casesData, scriptsData, genStatus, execStatus, results }) {
    const running = active.get(id)?.mode || false
    const memCreds = credsByRunId.get(id)
    const caseCount = Array.isArray(casesData?.cases) ? casesData.cases.length : 0
    const moduleCount = Array.isArray(casesData?.modules) ? casesData.modules.length : 0
    const generatedCount = scriptsData?.scripts && typeof scriptsData.scripts === 'object'
      ? Object.keys(scriptsData.scripts).length : 0
    const executedCount = typeof results?.summary?.total === 'number'
      ? results.summary.total
      : (Array.isArray(results?.cases) ? results.cases.length : 0)
    const passedCount = typeof results?.summary?.passed === 'number' ? results.summary.passed : 0
    const failedCount = typeof results?.summary?.failed === 'number' ? results.summary.failed : 0
    const passRate = typeof results?.summary?.pass_rate === 'number'
      ? results.summary.pass_rate
      : (executedCount > 0 ? Math.round((passedCount / executedCount) * 1000) / 10 : 0)

    let stage = 'created'
    if (running === 'generating') {
      stage = genStatus?.stage || 'generating_code'
    } else if (running === 'executing') {
      stage = execStatus?.stage || 'executing'
    } else if (execStatus?.stage === 'complete' || executedCount > 0) {
      stage = 'complete'
    } else if (execStatus?.stage === 'failed' || genStatus?.stage === 'failed') {
      stage = 'failed'
    } else if (generatedCount > 0) {
      stage = 'code_ready'
    } else if (caseCount > 0) {
      stage = 'imported'
    }

    return {
      id,
      title: meta.title || meta.sourceTitle || '自动评审任务',
      createdAt: meta.createdAt || '',
      updatedAt: meta.updatedAt || meta.createdAt || '',
      baseUrl: meta.baseUrl || '',
      sourcePath: meta.sourcePath || '',
      sourceTitle: meta.sourceTitle || '',
      sourceType: meta.sourceType || 'file',
      sourceJobId: meta.sourceJobId || '',
      loginPath: memCreds?.loginPath || meta.loginPath || '/login',
      hasAdminCreds: Boolean(memCreds?.adminUser && memCreds?.adminPass),
      hasNormalCreds: Boolean(memCreds?.normalUser && memCreds?.normalPass),
      caseCount,
      moduleCount,
      generatedCount,
      executedCount,
      passedCount,
      failedCount,
      passRate,
      running,
      stage,
    }
  }

  async function loadRunBundle(id) {
    const runDir = runDirFor(id)
    const meta = await readJsonSafe(join(runDir, 'meta.json'))
    if (!meta || typeof meta !== 'object') {
      throw new AutoReviewError('找不到该自动评审任务。', 404)
    }
    const [casesData, scriptsData, rawGenStatus, rawExecStatus, rawDiagStatus, results, executionLog] = await Promise.all([
      readJsonSafe(join(runDir, 'auto-review-cases.json')),
      readJsonSafe(join(runDir, 'auto-review-scripts.json')),
      readJsonSafe(join(runDir, 'auto-review-gen-status.json')),
      readJsonSafe(join(runDir, 'auto-review-exec-status.json')),
      readJsonSafe(join(runDir, 'auto-review-diag-status.json')),
      readJsonSafe(join(runDir, 'review-results.json')),
      readTextSafe(join(runDir, 'execution.log')),
      hydrateCredentials(id, meta.loginPath || '/login'),
    ])
    const running = active.get(id)?.mode || false
    const diagRunning = activeDiag.has(id)
    let diagStatus = rawDiagStatus
    if (!diagRunning && diagStatus && diagStatus.running) {
      diagStatus = {
        ...diagStatus,
        running: false,
        stage: diagStatus.completed > 0 ? 'complete' : 'failed',
        detail: diagStatus.detail || '排查进程已结束',
      }
    }
    let genStatus = rawGenStatus
    if (running !== 'generating' && genStatus && ACTIVE_GEN_STAGES.has(genStatus.stage)) {
      genStatus = {
        ...genStatus,
        stage: 'failed',
        detail: (genStatus.detail || '代码生成任务') + '（进程已中断，可重新触发）',
      }
    }
    let execStatus = rawExecStatus
    if (running !== 'executing' && execStatus && execStatus.stage === 'executing') {
      execStatus = {
        ...execStatus,
        stage: 'failed',
        detail: (execStatus.detail || '真机执行任务') + '（进程已中断，可重新执行）',
      }
    }
    const run = buildRunSummary(id, meta, { casesData, scriptsData, genStatus, execStatus, results })
    return { runDir, meta, run, casesData, scriptsData, genStatus, execStatus, diagStatus, results, executionLog }
  }

  const syncStatePath = join(runsRoot, 'sync-state.json')

  function normalizePathKey(raw) {
    if (typeof raw !== 'string') return ''
    const cleaned = raw.trim().replace(/\\/g, '/').replace(/\/+$/, '')
    return process.platform === 'win32' ? cleaned.toLowerCase() : cleaned
  }

  function normalizeTitleKey(raw) {
    if (typeof raw !== 'string') return ''
    return raw
      .trim()
      .replace(/\s*[·•-]?\s*自动评审$/u, '')
      .replace(/\.(csv|xlsx)$/i, '')
      .trim()
      .toLowerCase()
  }

  async function readSyncState() {
    const data = await readJsonSafe(syncStatePath)
    const ids = Array.isArray(data?.dismissedJobIds)
      ? data.dismissedJobIds.filter(id => typeof id === 'string' && id.trim() !== '')
      : []
    return { dismissedJobIds: new Set(ids) }
  }

  async function saveSyncState(dismissedSet) {
    await mkdir(runsRoot, { recursive: true })
    await writeJsonAtomic(syncStatePath, {
      dismissedJobIds: Array.from(dismissedSet),
      updatedAt: new Date().toISOString(),
    })
  }

  function buildCasesFromAuthoringJob(job) {
    const planCases = Array.isArray(job?.casePlan?.cases) ? job.casePlan.cases : []
    const paths = Array.isArray(job?.analysis?.paths) ? job.analysis.paths : []
    const pathsById = new Map()
    for (const p of paths) {
      if (p && typeof p === 'object' && p.id) pathsById.set(p.id, p)
    }
    const cases = []
    for (let i = 0; i < planCases.length; i++) {
      const item = planCases[i] || {}
      const page = item.page || pathsById.get(item.pathId)?.page || {}
      const mod = String(page.title || item.area || '默认模块').trim() || '默认模块'
      const preList = Array.isArray(item.preconditions) ? item.preconditions : []
      const pre = preList.map(p => String(p || '').trim()).filter(Boolean).join('；')
      const steps = (Array.isArray(item.steps) ? item.steps : [])
        .map(s => String(s || '').trim())
        .filter(Boolean)
      const expected = (Array.isArray(item.assertions) ? item.assertions : [])
        .map(a => (a && typeof a === 'object' ? String(a.expected || '').trim() : ''))
        .filter(Boolean)
      cases.push({
        id: String(item.id || `AR-${String(i + 1).padStart(3, '0')}`),
        module: mod,
        route: String(page.route || ''),
        component: String(page.component || ''),
        title: String(item.title || `测试用例 ${i + 1}`),
        priority: String(item.priority || 'P0'),
        precondition: pre,
        remark: String(item.remark || ''),
        steps,
        expected,
      })
    }
    const buckets = new Map()
    for (const c of cases) {
      const mod = c.module || '默认模块'
      if (!buckets.has(mod)) {
        buckets.set(mod, { name: mod, route: c.route || '', caseIds: [], count: 0 })
      }
      const b = buckets.get(mod)
      b.caseIds.push(c.id)
      b.count += 1
      if (!b.route && c.route) b.route = c.route
    }
    return {
      importedAt: new Date().toISOString(),
      modules: Array.from(buckets.values()),
      cases,
    }
  }

  async function syncAuthoringJobsToRuns(jobs, existingRuns) {
    const validJobs = (Array.isArray(jobs) ? jobs : [])
      .filter(job => job?.id && Array.isArray(job?.casePlan?.cases) && job.casePlan.cases.length > 0)
    if (validJobs.length === 0) return false

    const { dismissedJobIds } = await readSyncState()
    const runByJobId = new Map()
    for (const r of existingRuns) {
      if (r.sourceJobId) runByJobId.set(r.sourceJobId, r)
    }

    let changed = false
    for (const job of validJobs) {
      if (dismissedJobIds.has(job.id)) continue
      const existing = runByJobId.get(job.id)
      if (existing) {
        // 增量同步：无论之前是否已生成脚本/跑完测试，只要「写测试用例」里新增了用例，自动增量追加，绝不覆盖已有脚本与历史通过结果
        const runDir = runDirFor(existing.id)
        const curCasesData = await readJsonSafe(join(runDir, 'auto-review-cases.json'))
        const curCases = Array.isArray(curCasesData?.cases) ? curCasesData.cases : []
        const latestBuilt = buildCasesFromAuthoringJob(job)
        if (existing.generatedCount === 0 && existing.executedCount === 0 && existing.caseCount !== latestBuilt.cases.length) {
          const meta = await readJsonSafe(join(runDir, 'meta.json'))
          if (meta && meta.autoSynced) {
            await writeJsonAtomic(join(runDir, 'auto-review-cases.json'), latestBuilt)
            await writeJsonAtomic(join(runDir, 'meta.json'), {
              ...meta,
              updatedAt: job.updatedAt || new Date().toISOString(),
            })
            changed = true
          }
        } else if (latestBuilt.cases.length > curCases.length) {
          const curIdSet = new Set(curCases.map(c => c.id))
          const newlyAdded = latestBuilt.cases.filter(c => !curIdSet.has(c.id))
          if (newlyAdded.length > 0) {
            const mergedCases = [...curCases, ...newlyAdded]
            const buckets = new Map()
            for (const c of mergedCases) {
              const mod = c.module || '默认模块'
              if (!buckets.has(mod)) buckets.set(mod, { name: mod, route: c.route || '', caseIds: [], count: 0 })
              const b = buckets.get(mod)
              b.caseIds.push(c.id)
              b.count += 1
              if (!b.route && c.route) b.route = c.route
            }
            await writeJsonAtomic(join(runDir, 'auto-review-cases.json'), {
              importedAt: curCasesData?.importedAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              modules: Array.from(buckets.values()),
              cases: mergedCases,
            })
            const meta = await readJsonSafe(join(runDir, 'meta.json'))
            if (meta) {
              await writeJsonAtomic(join(runDir, 'meta.json'), {
                ...meta,
                updatedAt: job.updatedAt || new Date().toISOString(),
              })
            }
            changed = true
          }
        }
        continue
      }

      const id = randomUUID()
      const runDir = runDirFor(id)
      await mkdir(runDir, { recursive: true })
      const sourcePath = typeof job.sourcePath === 'string' ? job.sourcePath : ''
      const sourceTitle = job.sourceTitle || basename(sourcePath || '') || '未命名项目'
      const now = new Date().toISOString()
      const meta = {
        id,
        title: `${sourceTitle} · 自动评审`,
        sourceType: 'job',
        sourceJobId: job.id,
        workspaceId: job.workspaceId || '',
        fileName: '',
        sourceTitle,
        sourcePath,
        baseUrl: '',
        loginPath: '/login',
        hasAdminCreds: false,
        hasNormalCreds: false,
        autoSynced: true,
        createdAt: job.createdAt || now,
        updatedAt: job.updatedAt || now,
      }
      await writeJsonAtomic(join(runDir, 'auto-review-cases.json'), buildCasesFromAuthoringJob(job))
      await writeJsonAtomic(join(runDir, 'meta.json'), meta)
      changed = true
    }
    return changed
  }

  async function readAllRunSummaries() {
    const dirEntries = await readdir(runsRoot, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    const runResults = await Promise.allSettled(
      dirEntries
        .filter(entry => entry.isDirectory() && /^[a-zA-Z0-9_-]{4,80}$/.test(entry.name))
        .map(async entry => {
          const id = entry.name
          const runDir = join(runsRoot, id)
          const meta = await readJsonSafe(join(runDir, 'meta.json'))
          if (!meta || typeof meta !== 'object') return null
          const [casesData, scriptsData, genStatus, execStatus, results] = await Promise.all([
            readJsonSafe(join(runDir, 'auto-review-cases.json')),
            readJsonSafe(join(runDir, 'auto-review-scripts.json')),
            readJsonSafe(join(runDir, 'auto-review-gen-status.json')),
            readJsonSafe(join(runDir, 'auto-review-exec-status.json')),
            readJsonSafe(join(runDir, 'review-results.json')),
            hydrateCredentials(id, meta.loginPath || '/login'),
          ])
          return buildRunSummary(id, meta, { casesData, scriptsData, genStatus, execStatus, results })
        }),
    )
    return runResults
      .filter(item => item.status === 'fulfilled' && item.value)
      .map(item => item.value)
      .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''))
  }

  async function listRuns() {
    const [initialRuns, jobs] = await Promise.all([
      readAllRunSummaries(),
      Promise.resolve(listJobs()).catch(() => []),
    ])

    const synced = await syncAuthoringJobsToRuns(jobs, initialRuns).catch(() => false)
    const runs = synced ? await readAllRunSummaries() : initialRuns

    const sourceJobs = (Array.isArray(jobs) ? jobs : [])
      .filter(job => Array.isArray(job?.casePlan?.cases) && job.casePlan.cases.length > 0)
      .map(job => ({
        id: job.id,
        sourceTitle: job.sourceTitle || basename(job.sourcePath || '') || '未命名项目',
        sourcePath: job.sourcePath || '',
        caseCount: job.casePlan.cases.length,
        modules: extractSourceJobModules(job),
        updatedAt: job.updatedAt || job.time || job.createdAt || '',
      }))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))

    return { runs, sourceJobs }
  }

  async function getRunDetail(id) {
    const bundle = await loadRunBundle(id)
    return {
      run: bundle.run,
      casesData: bundle.casesData,
      scriptsData: bundle.scriptsData,
      genStatus: bundle.genStatus,
      execStatus: bundle.execStatus,
      diagStatus: bundle.diagStatus,
      results: bundle.results,
      executionLog: bundle.executionLog,
    }
  }

  async function createRun(body = {}) {
    const sourceType = body.sourceType === 'job' ? 'job' : body.sourceType === 'file' ? 'file' : ''
    if (!sourceType) {
      throw new AutoReviewError('请选择用例来源（历史写测试用例任务或上传 CSV/Excel 文件）。', 400)
    }
    const baseUrl = validateBaseUrl(body.baseUrl, { required: false })
    const loginPath = validateLoginPath(body.loginPath, '/login')
    let sourcePath = validateSourcePath(body.sourcePath)
    let sourceTitle = ''
    let sourceJobId = ''
    let workspaceId = ''
    let fileName = ''
    let importSourceJobPath = ''
    let decodedFile = null

    if (sourceType === 'job') {
      sourceJobId = typeof body.sourceJobId === 'string' ? body.sourceJobId.trim() : ''
      if (!sourceJobId) throw new AutoReviewError('请选择一个已完成的写测试用例任务。', 400)
      const jobs = await Promise.resolve(listJobs())
      const job = (Array.isArray(jobs) ? jobs : []).find(item => item?.id === sourceJobId)
      if (!job || !job.path) {
        throw new AutoReviewError('找不到所选的历史测试用例任务。', 404)
      }
      importSourceJobPath = job.path
      workspaceId = job.workspaceId || ''
      if (!sourcePath && typeof job.sourcePath === 'string') {
        sourcePath = job.sourcePath
      }
      sourceTitle = job.sourceTitle || basename(sourcePath || '') || '历史用例任务'
    } else {
      fileName = sanitizeFileName(body.fileName)
      decodedFile = decodeBase64File(body.fileContentBase64)
      sourceTitle = fileName
    }

    const title = (typeof body.title === 'string' && body.title.trim())
      ? body.title.trim().slice(0, 120)
      : `${sourceTitle.replace(/\.(csv|xlsx)$/i, '')} 自动评审`

    const id = randomUUID()
    const runDir = runDirFor(id)
    await mkdir(runDir, { recursive: true })

    try {
      const args = ['-X', 'utf8', runnerScript, '--action', 'import-cases', '--run-dir', runDir]
      if (sourceType === 'job') {
        args.push('--source-job', importSourceJobPath)
      } else {
        const importDir = join(runDir, 'imported')
        await mkdir(importDir, { recursive: true })
        const importFilePath = join(importDir, fileName)
        await writeFile(importFilePath, decodedFile)
        args.push('--import-file', importFilePath)
      }
      await runPythonSyncLike(pythonExecutable(projectDirectory), args, projectDirectory)
    } catch (error) {
      await removeRunDirSafely(runDir).catch(() => {})
      throw error
    }

    const creds = mergeCredentials(id, {
      loginPath,
      adminUser: body.adminUser,
      adminPass: body.adminPass,
      normalUser: body.normalUser,
      normalPass: body.normalPass,
    }, loginPath)

    const now = new Date().toISOString()
    const meta = {
      id,
      title,
      sourceType,
      sourceJobId,
      workspaceId,
      fileName,
      sourceTitle,
      sourcePath,
      baseUrl,
      loginPath: creds.loginPath,
      hasAdminCreds: Boolean(creds.adminUser && creds.adminPass),
      hasNormalCreds: Boolean(creds.normalUser && creds.normalPass),
      createdAt: now,
      updatedAt: now,
    }
    await writeJsonAtomic(join(runDir, 'meta.json'), meta)
    const bundle = await loadRunBundle(id)
    return { ok: true, id, run: bundle.run }
  }

  async function updateConfig(body = {}) {
    const id = validateRunId(body.id)
    const { runDir, meta } = await loadRunBundle(id)

    const nextBaseUrl = body.baseUrl !== undefined
      ? validateBaseUrl(body.baseUrl, { required: false })
      : (meta.baseUrl || '')
    const nextSourcePath = body.sourcePath !== undefined
      ? validateSourcePath(body.sourcePath)
      : (meta.sourcePath || '')
    const nextTitle = typeof body.title === 'string' && body.title.trim()
      ? body.title.trim().slice(0, 120)
      : meta.title

    const creds = mergeCredentials(id, {
      loginPath: body.loginPath,
      adminUser: body.adminUser,
      adminPass: body.adminPass,
      normalUser: body.normalUser,
      normalPass: body.normalPass,
      clearAdminCreds: body.clearAdminCreds,
      clearNormalCreds: body.clearNormalCreds,
    }, meta.loginPath || '/login')

    const updatedMeta = {
      ...meta,
      title: nextTitle,
      baseUrl: nextBaseUrl,
      sourcePath: nextSourcePath,
      loginPath: creds.loginPath,
      hasAdminCreds: Boolean(creds.adminUser && creds.adminPass),
      hasNormalCreds: Boolean(creds.normalUser && creds.normalPass),
      updatedAt: new Date().toISOString(),
    }
    await writeJsonAtomic(join(runDir, 'meta.json'), updatedMeta)
    const bundle = await loadRunBundle(id)
    return { ok: true, run: bundle.run }
  }

  async function startGenerateCode(id, caseIds) {
    const safeId = validateRunId(id)
    if (active.has(safeId)) {
      throw new AutoReviewError('当前评审任务已有操作正在运行，请等待完成。', 409)
    }
    const { runDir, meta, casesData } = await loadRunBundle(safeId)
    const allCaseIds = (casesData?.cases || []).map(c => c.id)
    if (!allCaseIds.length) {
      throw new AutoReviewError('当前任务没有已导入的测试用例。', 400)
    }
    const validSet = new Set(allCaseIds)
    const selectedIds = caseIds === undefined || caseIds === null
      ? allCaseIds
      : (Array.isArray(caseIds) ? [...new Set(caseIds.filter(cid => typeof cid === 'string' && validSet.has(cid)))] : [])
    if (!selectedIds.length) {
      throw new AutoReviewError('请至少勾选一条测试用例来生成测试代码。', 400)
    }

    const now = new Date().toISOString()
    await writeJsonAtomic(join(runDir, 'auto-review-gen-status.json'), {
      stage: 'generating_code',
      detail: `正在启动代码编写与独立自检智能体（共 ${selectedIds.length} 条用例）…`,
      completed: 0,
      total: selectedIds.length,
      currentModule: '',
      currentCase: '',
      updatedAt: now,
    })
    await writeJsonAtomic(join(runDir, 'meta.json'), { ...meta, updatedAt: now })

    const useNative = Boolean(nativeModel)
    const args = [
      '-X', 'utf8',
      runnerScript,
      '--action', 'generate-code',
      '--run-dir', runDir,
      '--base-url', meta.baseUrl || '',
      '--repo', meta.sourcePath || '',
      '--case-ids-stdin',
    ]
    const wbSettings = await getWorkbenchSettings(projectDirectory).catch(() => null)
    const customModels = await listCustomModelsForClient(projectDirectory).catch(() => [])
    const enabledCustom = Array.isArray(customModels) ? customModels.filter(m => m && m.enabled !== false).length : 0
    const enabledModels = Math.max(1, enabledCustom + (wbSettings?.includeHarnessDefault !== false ? 1 : 0))
    const configuredConc = Number.isInteger(wbSettings?.concurrency) && wbSettings.concurrency >= 1
      ? Math.min(12, wbSettings.concurrency)
      : 6
    const effectiveConc = Math.min(12, Math.max(configuredConc, enabledModels))
    const child = spawn(pythonExecutable(projectDirectory), args, {
      cwd: projectDirectory,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        DUMATE_CASE_CONCURRENCY: String(effectiveConc),
        DUMATE_ENABLED_MODELS: String(enabledModels),
        ...(useNative ? { DUMATE_NATIVE_MODEL: '1' } : {}),
      },
    })

    const token = Symbol('gen')
    let lastActivityAt = Date.now()
    const touchActivity = () => { lastActivityAt = Date.now() }
    child.stdout.on('data', touchActivity)
    child.stderr.on('data', touchActivity)

    // Anti-stall watchdog: kill hung child if silent for > 300s (safely above 180s per-request timeout)
    const watchdog = setInterval(() => {
      if (active.get(safeId)?.token !== token) {
        clearInterval(watchdog)
        return
      }
      if (Date.now() - lastActivityAt > 300_000) {
        clearInterval(watchdog)
        try { child.kill('SIGKILL') } catch {}
        void killProcessTree(child.pid)
      }
    }, 10_000)

    active.set(safeId, { mode: 'generating', token, child, watchdog, runDir })

    let stderrText = ''
    child.stderr.on('data', chunk => {
      if (stderrText.length < 4000) stderrText += chunk.toString('utf8')
    })

    const finish = async (code, spawnError) => {
      clearInterval(watchdog)
      if (active.get(safeId)?.token === token) {
        active.delete(safeId)
      }
      if (spawnError || (typeof code === 'number' && code !== 0)) {
        const current = await readJsonSafe(join(runDir, 'auto-review-gen-status.json')).catch(() => null)
        if (!current || current.stage !== 'failed') {
          const detail = (spawnError?.message || stderrText.trim() || `代码生成进程异常退出（退出码 ${code}）`).slice(0, 400)
          await writeJsonAtomic(join(runDir, 'auto-review-gen-status.json'), {
            ...(current || {}),
            stage: 'failed',
            detail,
            updatedAt: new Date().toISOString(),
          }).catch(() => {})
        }
      }
    }

    child.once('error', err => { void finish(null, err) })
    child.once('close', code => { void finish(code, null) })
    child.stdin.on('error', () => {})

    if (useNative) {
      attachNativeTransport(child, nativeModel)
      child.stdin.write(JSON.stringify(selectedIds) + '\n')
    } else {
      child.stdout.resume()
      child.stdin.end(JSON.stringify(selectedIds) + '\n', 'utf8')
    }

    return { ok: true }
  }

  async function startExecute(id, body = {}) {
    const safeId = validateRunId(id)
    if (active.has(safeId)) {
      throw new AutoReviewError('当前评审任务已有操作正在运行，请等待完成。', 409)
    }
    const { runDir, meta, scriptsData } = await loadRunBundle(safeId)

    const effectiveBaseUrl = validateBaseUrl(
      body.baseUrl !== undefined && String(body.baseUrl).trim() !== '' ? body.baseUrl : meta.baseUrl,
      { required: true },
    )
    const creds = mergeCredentials(safeId, {
      loginPath: body.loginPath,
      adminUser: body.adminUser,
      adminPass: body.adminPass,
      normalUser: body.normalUser,
      normalPass: body.normalPass,
      clearAdminCreds: body.clearAdminCreds,
      clearNormalCreds: body.clearNormalCreds,
    }, meta.loginPath || '/login')

    const scriptsMap = scriptsData?.scripts && typeof scriptsData.scripts === 'object' ? scriptsData.scripts : {}
    const availableIds = Object.keys(scriptsMap)
    if (!availableIds.length) {
      throw new AutoReviewError('请先生成并通过自检至少一条测试脚本。', 400)
    }
    const availableSet = new Set(availableIds)
    const requestedIds = body.caseIds
    const selectedIds = requestedIds === undefined || requestedIds === null
      ? availableIds
      : (Array.isArray(requestedIds) ? [...new Set(requestedIds.filter(cid => typeof cid === 'string' && availableSet.has(cid)))] : [])
    if (!selectedIds.length) {
      throw new AutoReviewError('请至少勾选一条已生成代码的测试用例来执行。', 400)
    }

    const now = new Date().toISOString()
    const updatedMeta = {
      ...meta,
      baseUrl: effectiveBaseUrl,
      loginPath: creds.loginPath,
      hasAdminCreds: Boolean(creds.adminUser && creds.adminPass),
      hasNormalCreds: Boolean(creds.normalUser && creds.normalPass),
      updatedAt: now,
    }
    await writeJsonAtomic(join(runDir, 'meta.json'), updatedMeta)

    await writeJsonAtomic(join(runDir, 'auto-review-exec-status.json'), {
      stage: 'executing',
      detail: `正在启动 Chromium 浏览器并准备执行 ${selectedIds.length} 条测试用例…`,
      total: selectedIds.length,
      completed: 0,
      passed: 0,
      failed: 0,
      currentCaseId: '',
      cases: Object.fromEntries(selectedIds.map(cid => [cid, { status: 'queued', duration: 0, error: '' }])),
      updatedAt: now,
    })

    const screenshots = body.screenshots === false
      ? 'none'
      : body.screenshots === true
        ? 'all'
        : (['checkpoints', 'all', 'none'].includes(body.screenshots) ? body.screenshots : 'all')
    const args = [
      '-X', 'utf8',
      runnerScript,
      '--action', 'execute',
      '--run-dir', runDir,
      '--base-url', effectiveBaseUrl,
      '--case-ids-stdin',
      '--screenshots', screenshots,
    ]
    // 统一走后台无头并发执行（不再弹出桌面浏览器窗口），实时画面由页内按需直播按需抓帧提供
    if (body.recordVideo === false) args.push('--no-video')

    const wbSettings = await getWorkbenchSettings(projectDirectory).catch(() => null)
    const configuredConc = Number.isInteger(wbSettings?.concurrency) && wbSettings.concurrency >= 1
      ? wbSettings.concurrency
      : 4
    const execConcurrency = String(Math.min(4, Math.max(1, configuredConc)))

    // 不在启动路径里同步跑耗时的 PowerShell 扫描（避免第二次启动卡顿 15-20 秒）
    const child = spawn(pythonExecutable(projectDirectory), args, {
      cwd: projectDirectory,
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'pipe'],
      env: {
        ...process.env,
        DUMATE_EXEC_CONCURRENCY: execConcurrency,
        DUMATE_REVIEW_ADMIN_USER: creds.adminUser || '',
        DUMATE_REVIEW_ADMIN_PASS: creds.adminPass || '',
        DUMATE_REVIEW_NORMAL_USER: creds.normalUser || '',
        DUMATE_REVIEW_NORMAL_PASS: creds.normalPass || '',
        DUMATE_REVIEW_LOGIN_PATH: creds.loginPath || '/login',
      },
    })

    const token = Symbol('exec')
    active.set(safeId, { mode: 'executing', token, child, runDir })

    let stderrText = ''
    child.stderr.on('data', chunk => {
      if (stderrText.length < 4000) stderrText += chunk.toString('utf8')
    })

    const finish = async (code, spawnError) => {
      if (active.get(safeId)?.token === token) {
        active.delete(safeId)
      }
      if (spawnError || (typeof code === 'number' && code !== 0)) {
        const current = await readJsonSafe(join(runDir, 'auto-review-exec-status.json')).catch(() => null)
        if (!current || current.stage !== 'failed') {
          const detail = (spawnError?.message || stderrText.trim() || `浏览器执行进程异常退出（退出码 ${code}）`).slice(0, 400)
          await writeJsonAtomic(join(runDir, 'auto-review-exec-status.json'), {
            ...(current || {}),
            stage: 'failed',
            detail,
            updatedAt: new Date().toISOString(),
          }).catch(() => {})
        }
      } else {
        // 执行完成后若存在失败用例，自动后台触发 DeepSeek Harness 深度根因排查并回写展示
        try {
          const resJson = await readJsonSafe(join(runDir, 'review-results.json'))
          const failedList = (resJson?.cases || []).filter(c => (c.outcome === 'failed' || c.outcome === 'error') && !c.harnessDiagnosis)
          if (failedList.length > 0 && harnessCtx?.sessionController?.prompt) {
            void diagnoseFailedBatch({ id: safeId, mode: 'failed', onlyUndiagnosed: true, autoTriggered: true }).catch(() => {})
          }
        } catch {}
      }
    }

    child.once('error', err => { void finish(null, err) })
    child.once('close', code => { void finish(code, null) })
    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify(selectedIds) + '\n', 'utf8')

    return { ok: true }
  }

  async function deleteRun(id) {
    const safeId = validateRunId(id)
    if (active.has(safeId)) {
      throw new AutoReviewError('该评审任务正在运行中，请等待完成后再删除。', 409)
    }
    const runDir = runDirFor(safeId)
    const exists = await stat(runDir).then(s => s.isDirectory()).catch(() => false)
    if (!exists) {
      throw new AutoReviewError('找不到要删除的自动评审任务。', 404)
    }
    const meta = await readJsonSafe(join(runDir, 'meta.json'))
    if (meta?.sourceJobId) {
      const { dismissedJobIds } = await readSyncState()
      dismissedJobIds.add(meta.sourceJobId)
      await saveSyncState(dismissedJobIds).catch(() => {})
    }
    credsByRunId.delete(safeId)
    await removeRunDirSafely(runDir)
    return { ok: true }
  }

  async function deleteRunsBatch(body = {}) {
    const opts = body && typeof body === 'object' ? body : {}
    const clearAll = opts.clearAll === true
    const idSet = new Set(
      Array.isArray(opts.ids)
        ? opts.ids.filter(id => typeof id === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(id))
        : [],
    )
    const sourceTitleSet = new Set(
      Array.isArray(opts.sourceTitles)
        ? opts.sourceTitles.filter(t => typeof t === 'string' && t.trim() !== '').map(t => t.trim())
        : [],
    )

    if (!clearAll && idSet.size === 0 && sourceTitleSet.size === 0) {
      return { ok: true, deletedIds: [], deletedCount: 0, skippedActive: 0 }
    }

    const dirEntries = await readdir(runsRoot, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return []
      throw error
    })

    const deletedIds = []
    const dismissedToAdd = []
    let skippedActive = 0

    for (const entry of dirEntries) {
      if (!entry.isDirectory() || !/^[a-zA-Z0-9_-]{4,80}$/.test(entry.name)) continue
      const id = entry.name
      const runDir = runDirFor(id)
      const meta = await readJsonSafe(join(runDir, 'meta.json'))
      let matched = clearAll || idSet.has(id)
      if (!matched && sourceTitleSet.size > 0) {
        if (meta && typeof meta === 'object' && typeof meta.sourceTitle === 'string') {
          const title = meta.sourceTitle.trim()
          if (title && (sourceTitleSet.has(meta.sourceTitle) || sourceTitleSet.has(title))) {
            matched = true
          }
        }
      }
      if (!matched) continue
      if (active.has(id)) {
        skippedActive += 1
        continue
      }
      if (meta?.sourceJobId) dismissedToAdd.push(meta.sourceJobId)
      credsByRunId.delete(id)
      await removeRunDirSafely(runDir)
      deletedIds.push(id)
    }

    if (dismissedToAdd.length > 0) {
      const { dismissedJobIds } = await readSyncState()
      for (const jid of dismissedToAdd) dismissedJobIds.add(jid)
      await saveSyncState(dismissedJobIds).catch(() => {})
    }

    return { ok: true, deletedIds, deletedCount: deletedIds.length, skippedActive }
  }

  async function deleteRunsByCaseProject(criteria = {}) {
    const sourceJobIds = new Set(
      Array.isArray(criteria.sourceJobIds)
        ? criteria.sourceJobIds.filter(x => typeof x === 'string' && x.trim() !== '')
        : [],
    )
    const workspaceIds = new Set(
      Array.isArray(criteria.workspaceIds)
        ? criteria.workspaceIds.filter(x => typeof x === 'string' && x.trim() !== '' && !x.startsWith('title:'))
        : [],
    )
    const sourcePathKeys = new Set(
      Array.isArray(criteria.sourcePaths)
        ? criteria.sourcePaths.map(normalizePathKey).filter(Boolean)
        : [],
    )
    const sourceTitleKeys = new Set(
      Array.isArray(criteria.sourceTitles)
        ? criteria.sourceTitles.map(normalizeTitleKey).filter(Boolean)
        : [],
    )
    if (Array.isArray(criteria.workspaceIds)) {
      for (const wid of criteria.workspaceIds) {
        if (typeof wid === 'string' && wid.startsWith('title:')) {
          const tk = normalizeTitleKey(wid.slice('title:'.length))
          if (tk) sourceTitleKeys.add(tk)
        }
      }
    }

    if (sourceJobIds.size === 0 && workspaceIds.size === 0 && sourcePathKeys.size === 0 && sourceTitleKeys.size === 0) {
      return { ok: true, deletedIds: [], deletedCount: 0 }
    }

    const dirEntries = await readdir(runsRoot, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return []
      throw error
    })

    const deletedIds = []
    const removedJobIds = []

    for (const entry of dirEntries) {
      if (!entry.isDirectory() || !/^[a-zA-Z0-9_-]{4,80}$/.test(entry.name)) continue
      const id = entry.name
      const runDir = runDirFor(id)
      const meta = await readJsonSafe(join(runDir, 'meta.json'))
      if (!meta || typeof meta !== 'object') continue

      const matchJob = Boolean(meta.sourceJobId && sourceJobIds.has(meta.sourceJobId))
      const matchWs = Boolean(meta.workspaceId && workspaceIds.has(meta.workspaceId))
      const matchPath = Boolean(meta.sourcePath && sourcePathKeys.has(normalizePathKey(meta.sourcePath)))
      const matchTitle = Boolean(
        (meta.sourceTitle && sourceTitleKeys.has(normalizeTitleKey(meta.sourceTitle)))
        || (meta.title && sourceTitleKeys.has(normalizeTitleKey(meta.title))),
      )
      if (!matchJob && !matchWs && !matchPath && !matchTitle) continue

      if (active.has(id)) {
        await stopRun(id).catch(() => {})
      }
      if (meta.sourceJobId) removedJobIds.push(meta.sourceJobId)
      credsByRunId.delete(id)
      await removeRunDirSafely(runDir).catch(() => {})
      deletedIds.push(id)
    }

    if (removedJobIds.length > 0 || sourceJobIds.size > 0) {
      const { dismissedJobIds } = await readSyncState()
      let dirty = false
      for (const jid of [...removedJobIds, ...sourceJobIds]) {
        if (dismissedJobIds.delete(jid)) dirty = true
      }
      if (dirty) await saveSyncState(dismissedJobIds).catch(() => {})
    }

    return { ok: true, deletedIds, deletedCount: deletedIds.length }
  }

  async function serveMedia(id, relFile, req, resOrDownload, maybeDownload) {
    const download = typeof resOrDownload === 'boolean' ? resOrDownload : Boolean(maybeDownload)
    const safeId = validateRunId(id)
    const runDir = runDirFor(safeId)
    if (typeof relFile !== 'string' || !relFile.trim() || relFile.includes('\0')) {
      throw new AutoReviewError('请求的文件路径无效。', 400)
    }
    const normalizedRel = relFile.replace(/\\/g, '/').replace(/^\/+/, '')
    if (basename(normalizedRel).startsWith('.')) {
      throw new AutoReviewError('不允许访问内部隐藏文件。', 403)
    }

    // 虚拟打包下载：review-report-bundle.zip（打包 HTML 报告 + 全部原始录屏视频 + 截图 + JSON）
    if (normalizedRel.toLowerCase() === 'review-report-bundle.zip') {
      const realRunDir = await realpath(runDir).catch(err => {
        if (err.code === 'ENOENT') throw new AutoReviewError('找不到该自动评审任务。', 404)
        throw err
      })
      const reportFile = join(realRunDir, 'review-report.html')
      const hasReport = await stat(reportFile).then(s => s.isFile()).catch(() => false)
      if (!hasReport) {
        throw new AutoReviewError('该任务尚未生成评审报告，请先执行测试用例。', 404)
      }
      const bundlePath = join(realRunDir, 'review-report-bundle.zip')
      const pyScript = [
        'import os, sys, zipfile',
        'run_dir, out_zip = sys.argv[1], sys.argv[2]',
        'tmp_zip = out_zip + ".tmp"',
        'with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=1) as zf:',
        '    for name in ("review-report.html", "review-results.json"):',
        '        p = os.path.join(run_dir, name)',
        '        if os.path.isfile(p): zf.write(p, name)',
        '    ev_dir = os.path.join(run_dir, "evidence")',
        '    if os.path.isdir(ev_dir):',
        '        for root, _, files in os.walk(ev_dir):',
        '            for fn in sorted(files):',
        '                full = os.path.join(root, fn)',
        '                arc = os.path.relpath(full, run_dir).replace("\\\\", "/")',
        '                comp = zipfile.ZIP_STORED if fn.lower().endswith((".webm", ".png", ".jpg")) else zipfile.ZIP_DEFLATED',
        '                zf.write(full, arc, compress_type=comp)',
        'os.replace(tmp_zip, out_zip)',
      ].join('\n')
      await runPythonSyncLike(pythonExecutable(projectDirectory), ['-X', 'utf8', '-c', pyScript, realRunDir, bundlePath], projectDirectory)
      const meta = await readJsonSafe(join(realRunDir, 'meta.json'))
      const safeTitle = String(meta?.title || meta?.sourceTitle || 'auto-review')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .trim()
        .slice(0, 60) || 'auto-review'
      const zipName = `${safeTitle}-完整报告含视频.zip`
      const zipInfo = await stat(bundlePath)
      const stream = Readable.toWeb(createReadStream(bundlePath))
      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Length': String(zipInfo.size),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="review-report-bundle.zip"; filename*=UTF-8''${encodeURIComponent(zipName)}`,
        },
      })
    }

    const candidate = resolve(runDir, normalizedRel)
    if (!inside(runDir, candidate) || relative(runDir, candidate) === '') {
      throw new AutoReviewError('不允许访问任务目录之外的文件。', 403)
    }
    const ext = extname(candidate).toLowerCase()
    const mimeType = MEDIA_MIME_TYPES[ext]
    if (!mimeType) {
      throw new AutoReviewError('不支持预览或下载该类型的文件。', 403)
    }

    let realRunDir
    let realTarget
    try {
      realRunDir = await realpath(runDir)
      realTarget = await realpath(candidate)
    } catch (error) {
      if (error.code === 'ENOENT') throw new AutoReviewError('找不到请求的证据文件。', 404)
      throw error
    }
    if (!inside(realRunDir, realTarget) || relative(realRunDir, realTarget) === '') {
      throw new AutoReviewError('不允许访问任务目录之外的文件。', 403)
    }
    const info = await stat(realTarget).catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!info || !info.isFile()) {
      throw new AutoReviewError('找不到请求的证据文件。', 404)
    }

    if (normalizedRel.toLowerCase() === 'review-report.html') {
      const rawHtml = await readFile(realTarget, 'utf8')
      if (!download) {
        let tokenSuffix = ''
        try {
          const parsedReqUrl = new URL(req?.url || '', 'http://127.0.0.1')
          const tok = parsedReqUrl.searchParams.get('token')
          if (tok) tokenSuffix = `&token=${encodeURIComponent(tok)}`
        } catch {}
        const rewrittenHtml = rawHtml.replace(
          /\b(src|href|poster|data-shot-src)\s*=\s*(["'])(?:\.\/)?(evidence[\\/][^"']+)\2/gi,
          (_match, attr, quote, rawRel) => {
            const relPath = rawRel.replace(/\\/g, '/')
            const url = `/api/dumate-workbench?autoReviewMedia=${encodeURIComponent(safeId)}&file=${encodeURIComponent(relPath)}${tokenSuffix}`
            return `${attr}=${quote}${url}${quote}`
          },
        )
        const bodyBuf = Buffer.from(rewrittenHtml, 'utf8')
        return new Response(bodyBuf, {
          status: 200,
          headers: {
            'Content-Type': mimeType,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-store',
            'Content-Length': String(bodyBuf.byteLength),
          },
        })
      }

      // 下载离线单文件 HTML：自动将录屏视频 (.webm) 与截图 (.png) 转为 Data URI 内嵌，离线双击即可直接播放视频与放大截图
      const mediaRefs = new Set()
      const refRegex = /\b(src|href|poster|data-shot-src)\s*=\s*(["'])(?:\.\/)?(evidence[\\/][^"']+)\2/gi
      let m
      while ((m = refRegex.exec(rawHtml)) !== null) {
        mediaRefs.add(m[3].replace(/\\/g, '/'))
      }
      const dataUriMap = new Map()
      let totalEmbeddedBytes = 0
      const MAX_INLINE_VIDEO_BUDGET = 120 * 1024 * 1024
      for (const relPath of mediaRefs) {
        const mediaCandidate = resolve(realRunDir, relPath)
        if (!inside(realRunDir, mediaCandidate)) continue
        const mediaExt = extname(mediaCandidate).toLowerCase()
        const mediaMime = mediaExt === '.webm' ? 'video/webm' : mediaExt === '.png' ? 'image/png' : ''
        if (!mediaMime) continue
        try {
          const mediaStat = await stat(mediaCandidate)
          if (!mediaStat.isFile() || totalEmbeddedBytes + mediaStat.size > MAX_INLINE_VIDEO_BUDGET) continue
          const buf = await readFile(mediaCandidate)
          totalEmbeddedBytes += buf.byteLength
          dataUriMap.set(relPath, `data:${mediaMime};base64,${buf.toString('base64')}`)
        } catch {}
      }
      const offlineHtml = rawHtml.replace(
        /\b(src|href|poster|data-shot-src)\s*=\s*(["'])(?:\.\/)?(evidence[\\/][^"']+)\2/gi,
        (full, attr, quote, rawRel) => {
          const relPath = rawRel.replace(/\\/g, '/')
          const dataUri = dataUriMap.get(relPath)
          return dataUri ? `${attr}=${quote}${dataUri}${quote}` : full
        },
      )
      const meta = await readJsonSafe(join(realRunDir, 'meta.json'))
      const safeTitle = String(meta?.title || meta?.sourceTitle || 'review-report')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .trim()
        .slice(0, 60) || 'review-report'
      const dlName = `${safeTitle}-含视频报告.html`
      const bodyBuf = Buffer.from(offlineHtml, 'utf8')
      return new Response(bodyBuf, {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
          'Content-Length': String(bodyBuf.byteLength),
          'Content-Disposition': `attachment; filename="review-report.html"; filename*=UTF-8''${encodeURIComponent(dlName)}`,
        },
      })
    }

    const fileSize = info.size
    const headers = {
      'Content-Type': mimeType,
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    }
    if (download) {
      const fileName = basename(realTarget)
      const fallbackName = fileName.replace(/[^A-Za-z0-9._-]/g, '_') || 'artifact'
      headers['Content-Disposition'] = `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
    }

    const rangeHeader = typeof req?.headers?.get === 'function'
      ? (req.headers.get('range') || '')
      : (req?.headers?.range || '')

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
      if (!match || fileSize === 0) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${fileSize}` } })
      }
      let start
      let end
      const [, startStr, endStr] = match
      if (!startStr && endStr) {
        const suffix = Number.parseInt(endStr, 10)
        if (!Number.isFinite(suffix) || suffix <= 0) {
          return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${fileSize}` } })
        }
        start = Math.max(0, fileSize - suffix)
        end = fileSize - 1
      } else {
        start = Number.parseInt(startStr, 10)
        end = endStr ? Math.min(fileSize - 1, Number.parseInt(endStr, 10)) : Math.min(fileSize - 1, start + MAX_RANGE_CHUNK_BYTES - 1)
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || end >= fileSize) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${fileSize}` } })
      }
      const chunkSize = end - start + 1
      const rangeHeaders = {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Content-Length': String(chunkSize),
      }
      if (chunkSize <= MAX_RANGE_CHUNK_BYTES) {
        const fh = await open(realTarget, 'r')
        try {
          const buf = Buffer.allocUnsafe(chunkSize)
          let offset = 0
          while (offset < chunkSize) {
            const { bytesRead } = await fh.read(buf, offset, chunkSize - offset, start + offset)
            if (bytesRead === 0) break
            offset += bytesRead
          }
          return new Response(buf.subarray(0, offset), { status: 206, headers: rangeHeaders })
        } finally {
          await fh.close()
        }
      }
      const stream = Readable.toWeb(createReadStream(realTarget, { start, end }))
      return new Response(stream, { status: 206, headers: rangeHeaders })
    }

    headers['Content-Length'] = String(fileSize)
    if (fileSize === 0) {
      return new Response(new Uint8Array(0), { status: 200, headers })
    }
    if (fileSize <= MAX_BUFFERED_MEDIA_BYTES) {
      const content = await readFile(realTarget)
      return new Response(content, { status: 200, headers })
    }
    const stream = Readable.toWeb(createReadStream(realTarget))
    return new Response(stream, { status: 200, headers })
  }

  async function stopRun(id) {
    const safeId = validateRunId(id)
    const entry = active.get(safeId)
    if (!entry) {
      return { ok: true, stopped: false }
    }
    if (entry.watchdog) clearInterval(entry.watchdog)
    active.delete(safeId)
    try { entry.child?.kill('SIGKILL') } catch {}
    await killProcessTree(entry.child?.pid)
    const statusFile = join(entry.runDir, entry.mode === 'generating' ? 'auto-review-gen-status.json' : 'auto-review-exec-status.json')
    const current = await readJsonSafe(statusFile).catch(() => null)
    await writeJsonAtomic(statusFile, {
      ...(current || {}),
      stage: 'failed',
      detail: '已手动停止当前任务，已完成的条目已保留，可随时重试其余条目。',
      activeBatches: [],
      updatedAt: new Date().toISOString(),
    }).catch(() => {})
    return { ok: true, stopped: true }
  }

  async function testTargetConnection(body = {}) {
    const baseUrl = validateBaseUrl(body.baseUrl, { required: true })
    let loginPath = validateLoginPath(body.loginPath, '/login')
    let adminUser = typeof body.adminUser === 'string' ? body.adminUser.trim() : ''
    let adminPass = typeof body.adminPass === 'string' ? body.adminPass : ''
    if (body.id) {
      try {
        const safeId = validateRunId(body.id)
        const mem = await hydrateCredentials(safeId)
        if (mem) {
          if (!adminUser && mem.adminUser) adminUser = mem.adminUser
          if (!adminPass && mem.adminPass) adminPass = mem.adminPass
          if (!body.loginPath && mem.loginPath) loginPath = mem.loginPath
        }
      } catch {}
    }
    const args = [
      '-X', 'utf8',
      runnerScript,
      '--action', 'test-connection',
      '--base-url', baseUrl,
    ]
    return new Promise((resolvePromise) => {
      execFile(pythonExecutable(projectDirectory), args, {
        cwd: projectDirectory,
        windowsHide: true,
        timeout: 30_000,
        maxBuffer: 2 * 1024 * 1024,
        env: {
          ...process.env,
          DUMATE_REVIEW_ADMIN_USER: adminUser,
          DUMATE_REVIEW_ADMIN_PASS: adminPass,
          DUMATE_REVIEW_LOGIN_PATH: loginPath,
        },
      }, (error, stdout, stderr) => {
        const text = String(stdout || '').trim()
        try {
          const parsed = JSON.parse(text.split(/\r?\n/).pop() || '{}')
          if (typeof parsed.ok === 'boolean') {
            resolvePromise(parsed)
            return
          }
        } catch {}
        resolvePromise({
          ok: false,
          message: String(stderr || error?.message || '连接测试失败，请检查目标网址或 Playwright 环境。').trim().slice(0, 240),
        })
      })
    })
  }

  async function updateScript(body = {}) {
    const id = validateRunId(body.id)
    const caseId = typeof body.caseId === 'string' ? body.caseId.trim() : ''
    if (!caseId) throw new AutoReviewError('缺少要调整的用例编号。', 400)
    const { runDir, scriptsData } = await loadRunBundle(id)
    const scriptsObj = (scriptsData && typeof scriptsData === 'object' && scriptsData.scripts && typeof scriptsData.scripts === 'object')
      ? { ...scriptsData.scripts }
      : {}
    const existing = scriptsObj[caseId]
    if (!existing || typeof existing !== 'object') {
      throw new AutoReviewError('找不到该用例的已生成脚本，请先生成脚本后再调整。', 404)
    }

    const nextRole = ['admin', 'user', 'none'].includes(String(body.loginRole || '').toLowerCase())
      ? String(body.loginRole).toLowerCase()
      : (existing.loginRole || 'admin')

    let nextSteps = Array.isArray(existing.steps) ? existing.steps : []
    if (body.steps !== undefined) {
      if (!Array.isArray(body.steps) || body.steps.length === 0) {
        throw new AutoReviewError('执行步骤必须是非空 JSON 数组。', 400)
      }
      nextSteps = body.steps
    }

    const nextStatus = body.reviewStatus === 'needs_manual' ? 'needs_manual' : 'passed'
    const nextSummary = typeof body.reviewSummary === 'string' && body.reviewSummary.trim()
      ? body.reviewSummary.trim().slice(0, 400)
      : (nextStatus === 'passed' ? '已由人工复核并确认通过。' : (existing.reviewSummary || ''))

    scriptsObj[caseId] = {
      ...existing,
      loginRole: nextRole,
      steps: nextSteps,
      automatable: nextStatus !== 'needs_manual',
      manualReason: nextStatus === 'needs_manual' ? nextSummary : '',
      reviewStatus: nextStatus,
      reviewSummary: nextSummary,
      reviewIssues: nextStatus === 'passed' ? [] : (existing.reviewIssues || []),
      manuallyAdjustedAt: new Date().toISOString(),
    }

    const nextPayload = {
      ...(scriptsData || {}),
      updatedAt: new Date().toISOString(),
      scripts: scriptsObj,
    }
    await writeJsonAtomic(join(runDir, 'auto-review-scripts.json'), nextPayload)
    return { ok: true, script: scriptsObj[caseId] }
  }

  async function setLiveWatch(id, { enabled = false, caseId = '' } = {}) {
    const safeId = validateRunId(id)
    const runDir = runDirFor(safeId)
    const evDir = join(runDir, 'evidence')
    await mkdir(evDir, { recursive: true }).catch(() => {})
    const watchFile = join(evDir, '_live_watch.json')
    await writeJsonAtomic(watchFile, {
      enabled: Boolean(enabled),
      caseId: typeof caseId === 'string' ? caseId.trim() : '',
      expiresAt: enabled ? Date.now() + 6000 : 0,
      updatedAt: new Date().toISOString(),
    }).catch(() => {})
    return { ok: true, enabled: Boolean(enabled) }
  }

  async function getLiveFrame(id, { caseId = '' } = {}) {
    const safeId = validateRunId(id)
    const runDir = runDirFor(safeId)
    const evDir = join(runDir, 'evidence')
    const isRunning = active.get(safeId)?.mode === 'executing'
    if (isRunning) {
      await mkdir(evDir, { recursive: true }).catch(() => {})
      await writeJsonAtomic(join(evDir, '_live_watch.json'), {
        enabled: true,
        caseId: typeof caseId === 'string' ? caseId.trim() : '',
        expiresAt: Date.now() + 6000,
        updatedAt: new Date().toISOString(),
      }).catch(() => {})
    }
    const [meta, execStatus] = await Promise.all([
      readJsonSafe(join(evDir, '_live_meta.json')),
      readJsonSafe(join(runDir, 'auto-review-exec-status.json')),
    ])
    let imageDataUrl = ''
    try {
      const buf = await readFile(join(evDir, '_live_frame.jpg'))
      if (buf && buf.length > 0) {
        imageDataUrl = 'data:image/jpeg;base64,' + buf.toString('base64')
      }
    } catch {}
    const fallbackActive = Array.isArray(execStatus?.activeCases)
      ? execStatus.activeCases.map(c => (typeof c === 'string' ? { caseId: c, title: '' } : c))
      : []
    const effectiveMeta = meta || (fallbackActive.length > 0 ? {
      caseId: execStatus?.currentCaseId || fallbackActive[0]?.caseId || '',
      title: '',
      stepLabel: execStatus?.detail || '正在启动浏览器…',
      activeCases: fallbackActive,
    } : null)
    return {
      ok: true,
      running: isRunning,
      stage: execStatus?.stage || '',
      detail: execStatus?.detail || '',
      meta: effectiveMeta,
      imageDataUrl,
    }
  }

  async function runSingleDiagnosisInternal(id, caseId, { kind, autoApplyFix = false, onProgress = null } = {}) {
    const bundle = await loadRunBundle(id)
    const { runDir, meta, casesData, scriptsData, results } = bundle
    const caseObj = (casesData?.cases || []).find(c => c.id === caseId) || null
    const scriptSpec = scriptsData?.scripts?.[caseId] || null
    const execResult = (results?.cases || []).find(c => c.case_id === caseId) || null
    if (!caseObj && !scriptSpec && !execResult) {
      throw new AutoReviewError('找不到该用例记录。', 404)
    }
    const effectiveKind = kind || (execResult && execResult.outcome !== 'passed' ? 'review_failure' : 'needs_manual')
    const diagnosis = await diagnoseCaseWithHarness({
      projectDirectory,
      harnessCtx,
      nativeModel,
      sourcePath: meta?.sourcePath || '',
      caseObj,
      scriptSpec,
      execResult,
      kind: effectiveKind,
      onProgress,
    })

    // Re-read latest JSON files before atomic merge so concurrent diagnoses never overwrite each other
    const latestScripts = await readJsonSafe(join(runDir, 'auto-review-scripts.json'))
    if (latestScripts?.scripts && latestScripts.scripts[caseId]) {
      await writeJsonAtomic(join(runDir, 'auto-review-scripts.json'), {
        ...latestScripts,
        updatedAt: new Date().toISOString(),
        scripts: {
          ...latestScripts.scripts,
          [caseId]: {
            ...latestScripts.scripts[caseId],
            harnessDiagnosis: diagnosis,
          },
        },
      })
    }

    const latestResults = await readJsonSafe(join(runDir, 'review-results.json'))
    if (latestResults && Array.isArray(latestResults.cases)) {
      const idx = latestResults.cases.findIndex(c => c.case_id === caseId)
      if (idx !== -1) {
        const nextCases = latestResults.cases.slice()
        nextCases[idx] = { ...nextCases[idx], harnessDiagnosis: diagnosis }
        await writeJsonAtomic(join(runDir, 'review-results.json'), { ...latestResults, cases: nextCases })
      }
    }

    if (autoApplyFix === true && diagnosis.repairedScript && latestScripts?.scripts?.[caseId]) {
      await updateScript({
        id,
        caseId,
        loginRole: diagnosis.repairedScript.loginRole,
        steps: diagnosis.repairedScript.steps,
        reviewStatus: 'passed',
        reviewSummary: `DeepSeek Harness 深度排查自动修复：${diagnosis.summary}`,
      })
    }

    return diagnosis
  }

  async function diagnoseCase(body = {}) {
    const id = validateRunId(body.id)
    const caseId = typeof body.caseId === 'string' ? body.caseId.trim() : ''
    if (!caseId) throw new AutoReviewError('缺少要排查的用例编号。', 400)
    const runDir = runDirFor(id)
    const statusFile = join(runDir, 'auto-review-diag-status.json')

    // 严格防重锁：同一评审任务已在排查中时，不再重复拉起第二个 Harness 会话
    if (activeDiag.has(id)) {
      const currentStatus = await readJsonSafe(statusFile)
      return { ok: true, alreadyRunning: true, diagStatus: currentStatus }
    }

    const startedAt = new Date().toISOString()
    activeDiag.set(id, { caseIds: new Set([caseId]), startedAt })
    const initStatus = {
      running: true,
      stage: 'diagnosing',
      mode: body.kind || 'review_failure',
      total: 1,
      completed: 0,
      currentCaseId: caseId,
      toolCallCount: 0,
      detail: `🤖 DeepSeek Harness 正在深度排查 ${caseId}（跨前后端检索源码中）…`,
      startedAt,
      updatedAt: startedAt,
    }
    await writeJsonAtomic(statusFile, initStatus)

    void (async () => {
      try {
        const diagnosis = await runSingleDiagnosisInternal(id, caseId, {
          kind: body.kind,
          autoApplyFix: Boolean(body.autoApplyFix),
          onProgress: ({ toolCallCount, lastTool }) => {
            void writeJsonAtomic(statusFile, {
              ...initStatus,
              toolCallCount,
              detail: `🤖 DeepSeek Harness 正在排查 ${caseId}（已调用 ${lastTool} 共 ${toolCallCount} 次）…`,
              updatedAt: new Date().toISOString(),
            }).catch(() => {})
          },
        })
        await writeJsonAtomic(statusFile, {
          running: false,
          stage: 'complete',
          mode: body.kind || 'review_failure',
          total: 1,
          completed: 1,
          currentCaseId: caseId,
          toolCallCount: diagnosis.toolCallCount || 0,
          detail: `✅ Harness 深度排查完成（${caseId}）：${diagnosis.verdictLabel} — ${diagnosis.summary}`,
          startedAt,
          updatedAt: new Date().toISOString(),
        }).catch(() => {})
      } catch (err) {
        await writeJsonAtomic(statusFile, {
          running: false,
          stage: 'failed',
          mode: body.kind || 'review_failure',
          total: 1,
          completed: 0,
          currentCaseId: caseId,
          detail: `✕ Harness 深度排查失败（${caseId}）：${err?.message || '未知错误'}`,
          startedAt,
          updatedAt: new Date().toISOString(),
        }).catch(() => {})
      } finally {
        activeDiag.delete(id)
      }
    })()

    return { ok: true, started: true, alreadyRunning: false, diagStatus: initStatus }
  }

  async function diagnoseFailedBatch(body = {}) {
    const id = validateRunId(body.id)
    const runDir = runDirFor(id)
    const statusFile = join(runDir, 'auto-review-diag-status.json')

    if (activeDiag.has(id)) {
      const currentStatus = await readJsonSafe(statusFile)
      return { ok: true, alreadyRunning: true, diagStatus: currentStatus }
    }

    const bundle = await loadRunBundle(id)
    const mode = body.mode === 'needs_manual' ? 'needs_manual' : 'failed'
    let targetIds = Array.isArray(body.caseIds) && body.caseIds.length > 0 ? body.caseIds : []
    if (!targetIds.length) {
      if (mode === 'needs_manual') {
        const scripts = bundle.scriptsData?.scripts || {}
        targetIds = Object.keys(scripts).filter(cid => scripts[cid]?.reviewStatus === 'needs_manual')
      } else {
        targetIds = (bundle.results?.cases || [])
          .filter(c => (c.outcome === 'failed' || c.outcome === 'error') && (!body.onlyUndiagnosed || !c.harnessDiagnosis))
          .map(c => c.case_id)
      }
    }
    if (!targetIds.length) {
      return { ok: true, count: 0, started: false, alreadyRunning: false }
    }

    const startedAt = new Date().toISOString()
    activeDiag.set(id, { caseIds: new Set(targetIds), startedAt })
    const initStatus = {
      running: true,
      stage: 'diagnosing',
      mode,
      autoTriggered: Boolean(body.autoTriggered),
      total: targetIds.length,
      completed: 0,
      currentCaseId: targetIds[0],
      toolCallCount: 0,
      detail: `${body.autoTriggered ? '🤖 检测到失败用例，DeepSeek Harness 已自动启动深度排查' : '🤖 DeepSeek Harness 正在批量深度排查'}（0/${targetIds.length}，当前：${targetIds[0]}）…`,
      startedAt,
      updatedAt: startedAt,
    }
    await writeJsonAtomic(statusFile, initStatus)

    void (async () => {
      let done = 0
      let failedDiag = 0
      try {
        for (const cid of targetIds) {
          await writeJsonAtomic(statusFile, {
            ...initStatus,
            completed: done,
            currentCaseId: cid,
            detail: `🤖 DeepSeek Harness 正在深度排查（${done}/${targetIds.length}，当前：${cid}）…`,
            updatedAt: new Date().toISOString(),
          }).catch(() => {})
          try {
            await runSingleDiagnosisInternal(id, cid, {
              kind: mode === 'needs_manual' ? 'needs_manual' : 'review_failure',
              autoApplyFix: Boolean(body.autoApplyFix),
              onProgress: ({ toolCallCount, lastTool }) => {
                void writeJsonAtomic(statusFile, {
                  ...initStatus,
                  completed: done,
                  currentCaseId: cid,
                  toolCallCount,
                  detail: `🤖 DeepSeek Harness 正在排查 ${cid}（${done}/${targetIds.length} · 已检索源码 ${toolCallCount} 次 · ${lastTool}）…`,
                  updatedAt: new Date().toISOString(),
                }).catch(() => {})
              },
            })
            done += 1
          } catch {
            failedDiag += 1
          }
        }
        await writeJsonAtomic(statusFile, {
          running: false,
          stage: done > 0 ? 'complete' : 'failed',
          mode,
          autoTriggered: Boolean(body.autoTriggered),
          total: targetIds.length,
          completed: done,
          currentCaseId: '',
          detail: done > 0
            ? `✅ DeepSeek Harness 已完成 ${done}/${targetIds.length} 条失败用例的深度排查，诊断结论已展示在各用例卡片下方。`
            : `✕ DeepSeek Harness 批量排查未能完成（${failedDiag} 条异常），请点击单条重试。`,
          startedAt,
          updatedAt: new Date().toISOString(),
        }).catch(() => {})
      } finally {
        activeDiag.delete(id)
      }
    })()

    return { ok: true, started: true, alreadyRunning: false, count: targetIds.length, diagStatus: initStatus }
  }

  return {
    listRuns,
    getRunDetail,
    createRun,
    updateConfig,
    updateScript,
    diagnoseCase,
    diagnoseFailedBatch,
    startGenerateCode,
    startExecute,
    stopRun,
    testTargetConnection,
    setLiveWatch,
    getLiveFrame,
    deleteRun,
    deleteRunsBatch,
    deleteRunsByCaseProject,
    serveMedia,
  }
}
