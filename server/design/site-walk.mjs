// 站点走查：PRD 模式没有源码时，用线上页面清单代替“扫源码出页面”。
// 真正的爬取在 python/site_walk.py（Playwright），这里只负责起进程、解析、映射成页面对象。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { pythonArgv, run } from '../process.mjs'
import { pythonPath, scriptPath } from '../python/runtime.mjs'
import { updateJson } from '../store/json-file.mjs'
// 与 page-scan 互相引用，但只在函数调用时取值。
import { mergeScannedPages, normalizePagesState } from './page-scan.mjs'
import { readBasis } from '../store/basis.mjs'

export const WALK_MAX_PAGES = 20
export const WALK_TIMEOUT_MS = 300_000

function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }

/** 走查站点并返回 { pages, warnings }；页面 id 用 pg_w01 这类前缀，和源码扫描的 pg_01 区分开。 */
export async function walkSite({ baseUrl, maxPages = WALK_MAX_PAGES, deps = {} } = {}) {
  const log = deps.log ?? defaultLog
  const target = typeof baseUrl === 'string' ? baseUrl.trim() : ''
  if (!target) throw new AppError('BAD_INPUT', '项目还没有配置前端地址，无法走查页面。', '请先在项目配置里填写前端地址后重试。')
  const python = pythonPath({ stateDir: deps.stateDir })
  if (!python) {
    throw new AppError('PROBE_UNAVAILABLE', '没有可用的 Python 解释器，无法走查页面。', '请先运行 setup 脚本准备运行环境后重试。')
  }
  let outcome
  try {
    outcome = await run(python, pythonArgv(scriptPath('site_walk.py'), []), {
      stdin: JSON.stringify({ baseUrl: target, maxPages }),
      timeoutMs: WALK_TIMEOUT_MS,
      signal: deps.signal ?? null,
    })
  } catch (error) {
    throw new AppError('PROBE_UNAVAILABLE', `站点走查失败：${error instanceof Error ? error.message : String(error)}`, '请确认测试环境可以正常打开后重试。')
  }
  const text = String(outcome.stdout ?? '').trim()
  const line = text.split(/\r?\n/).filter(Boolean).pop() || ''
  let parsed = null
  try { parsed = JSON.parse(line) } catch { parsed = null }
  if (!isPlainObject(parsed)) {
    throw new AppError('PROBE_UNAVAILABLE', '站点走查没有返回可用结果。', '请确认本机已安装浏览器运行时；若反复出现请提供日志。')
  }
  if (parsed.ok !== true) {
    throw new AppError('PROBE_UNAVAILABLE', `站点走查失败：${String(parsed.error || '未知原因')}`, '请确认测试环境可以正常打开、且本机已安装浏览器运行时。')
  }
  const list = Array.isArray(parsed.pages) ? parsed.pages.filter(isPlainObject) : []
  const pages = list.map((item, index) => ({
    id: `pg_w${String(index + 1).padStart(2, '0')}`,
    name: String(item.title || item.route || '').trim() || `页面 ${index + 1}`,
    route: String(item.route || '/').trim() || '/',
    source: 'walk',
  }))
  const warnings = pages.length === 0 ? ['站点走查没有发现可用页面：请确认前端地址可访问，或手工添加页面。'] : []
  await log.info('design', `站点走查完成：${pages.length} 个页面`)
  return { pages, warnings }
}

/** 走查并把结果并入页面清单（读-改-写一次完成，扫描期间手工改的页面不会丢）。 */
export async function walkAndSavePages({ file, frontendUrl, ctl, log } = {}) {
  const walked = await walkSite({ baseUrl: frontendUrl, deps: { log, signal: ctl?.signal } })
  if (ctl?.signal?.aborted === true) throw new Error('已取消')
  const saved = await updateJson(file, null, state => ({
    schemaVersion: 2,
    scannedAt: new Date().toISOString(),
    truncated: false,
    techStack: { source: 'walk' },
    pages: mergeScannedPages(normalizePagesState(state), walked.pages),
  }), { log })
  return { saved, warnings: walked.warnings }
}

/** 任务的走查入口：校验模式、走查、落盘、写结果引用与日志，返回任务结果。 */
export async function walkPagesTask({ projectId, project, file, ctl, log } = {}) {
  const basis = await readBasis(projectId, { log })
  if (basis.mode !== 'prd') {
    throw new AppError('BAD_INPUT', '项目还没有配置源码目录。', '请先在项目配置里选择源码目录，或切到 PRD 出题模式用线上页面走查。')
  }
  const walked = await walkAndSavePages({ file, frontendUrl: project?.target?.frontendUrl, ctl, log })
  const saved = walked.saved
  ctl.setResultRef('design/prd/pages.json')
  for (const warning of walked.warnings) ctl.log(warning)
  ctl.progress(1, '共 ' + saved.pages.length + ' 个页面')
  ctl.log('站点走查完成：' + saved.pages.length + ' 个页面（未配置源码，按 PRD 模式走查线上页面）。')
  return { status: 'succeeded' }
}
