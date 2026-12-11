// 页面扫描任务与页面手工维护（说明书 5.3.3 / 6.4 / T11）。
// 只报告真实识别到的页面；识别不到时 pages 为空数组，不生成占位页面。
// 前端路由与页面文件识别在 router-scan.mjs，后端控制器与技术栈识别在 source-scan.mjs；
// 本文件负责遍历、限流、取消、合并人工数据与写盘。
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { currentMode, modeFile } from '../store/mode-paths.mjs'
import { readBasis } from '../store/basis.mjs'
import { walkPagesTask } from './site-walk.mjs'
import { updateJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'
import { classifySourceFile, extractCandidates } from './router-scan.mjs'
import { detectTechStack, extractControllerCandidates } from './source-scan.mjs'

export { detectTechStack }

const DEFAULT_MAX_FILES = 20000
const DEFAULT_MAX_FILE_BYTES = 512 * 1024
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'target', 'out', 'coverage',
  '.venv', 'venv', '__pycache__', 'runs', '.idea', '.vscode', '.next',
  '.nuxt', '.cache', 'vendor', 'bower_components',
])
const ROUTE_SOURCES = new Set(['router', 'controller', 'guess', 'manual'])
const PAGE_KINDS = new Set(['frontend', 'backend'])
const OP_TYPES = Object.freeze(['select', 'unselect', 'edit', 'add', 'delete'])
function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}
function isMissing(error) {
  return Boolean(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR')
}
function badInput(message, hint = '请检查后重试。') {
  return new AppError('BAD_INPUT', message, hint)
}
function projectNotFound() {
  return new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
}
function positiveInt(value, fallback) {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : fallback
}
function limitTextOf(maxFiles) { return maxFiles === DEFAULT_MAX_FILES ? '项目较大，只扫描了前 2 万个文件。' : `项目较大，只扫描了前 ${maxFiles} 个文件。` }
function uniqueStrings(value) {
  if (!Array.isArray(value)) return []
  const result = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const text = item.trim()
    if (!text || result.includes(text)) continue
    result.push(text)
    if (result.length >= 50) break
  }
  return result
}
function pageNumber(id) {
  const match = typeof id === 'string' ? id.match(/^pg_(\d+)$/) : null
  return match ? Number(match[1]) : 0
}
function pageIdOf(number) {
  return `pg_${String(number).padStart(2, '0')}`
}
function routeKey(route) {
  let value = String(route || '').trim()
  if (!value) return ''
  if (!value.startsWith('/')) value = `/${value}`
  return value.replace(/\/+$/, '') || '/'
}
function normalizeTechStack(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    languages: uniqueStrings(source.languages),
    frameworks: uniqueStrings(source.frameworks),
  }
}
function normalizeStoredPage(raw) {
  const page = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  return {
    ...page,
    id: typeof page.id === 'string' ? page.id : '',
    name: typeof page.name === 'string' ? page.name : '',
    route: typeof page.route === 'string' ? page.route : '',
    routeSource: ROUTE_SOURCES.has(page.routeSource)
      ? page.routeSource
      : (page.manual === true ? 'manual' : 'guess'),
    sourceFile: typeof page.sourceFile === 'string' ? page.sourceFile : '',
    kind: page.kind === 'backend' ? 'backend' : 'frontend',
    controls: {
      buttons: uniqueStrings(page.controls?.buttons).slice(0, 6),
      inputs: uniqueStrings(page.controls?.inputs).slice(0, 6),
    },
    apis: uniqueStrings(page.apis).slice(0, 6),
    selected: page.selected !== false,
    manual: page.manual === true,
  }
}
export function normalizePagesState(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  return {
    schemaVersion: 2,
    scannedAt: typeof source.scannedAt === 'string' ? source.scannedAt : '',
    truncated: source.truncated === true,
    techStack: normalizeTechStack(source.techStack),
    pages: Array.isArray(source.pages) ? source.pages.map(normalizeStoredPage) : [],
  }
}

function shouldSkipDir(name) {
  return SKIP_DIRS.has(name) || name.startsWith('.')
}

// 取消方式选择抛出 AbortError：队列已把任务记为 cancelled，run 抛出后不会再写 pages.json。
function throwIfAborted(signal) {
  if (!signal || signal.aborted !== true) return
  const error = new Error('页面扫描已取消。')
  error.name = 'AbortError'
  throw error
}

function prepareCandidates(candidates) {
  const guessBySource = new Map()
  for (const page of candidates) {
    if (page.routeSource === 'guess' && page.sourceFile) guessBySource.set(page.sourceFile, page)
  }
  const enriched = candidates.map(page => {
    const guess = page.routeSource === 'guess' ? null : guessBySource.get(page.sourceFile)
    if (!guess) return page
    return {
      ...page,
      controls: {
        buttons: page.controls?.buttons?.length ? page.controls.buttons : [...(guess.controls?.buttons ?? [])],
        inputs: page.controls?.inputs?.length ? page.controls.inputs : [...(guess.controls?.inputs ?? [])],
      },
      apis: page.apis?.length ? page.apis : [...(guess.apis ?? [])],
    }
  })
  const priority = { router: 0, controller: 1, guess: 2 }
  enriched.sort((left, right) => {
    const diff = (priority[left.routeSource] ?? 9) - (priority[right.routeSource] ?? 9)
    if (diff !== 0) return diff
    return left.route < right.route ? -1 : left.route > right.route ? 1 : 0
  })
  const byRoute = new Map()
  const usedSource = new Set()
  for (const page of enriched) {
    const key = routeKey(page.route)
    if (!key) continue
    if (page.routeSource === 'guess' && usedSource.has(page.sourceFile)) continue
    if (byRoute.has(key)) continue
    byRoute.set(key, page)
    if (page.routeSource !== 'guess' && page.sourceFile) usedSource.add(page.sourceFile)
  }
  return [...byRoute.values()].map((page, index) => ({
    id: pageIdOf(index + 1),
    name: page.name || page.route,
    route: page.route,
    routeSource: page.routeSource,
    sourceFile: page.sourceFile || '',
    kind: page.kind === 'backend' ? 'backend' : 'frontend',
    controls: {
      buttons: uniqueStrings(page.controls?.buttons).slice(0, 6),
      inputs: uniqueStrings(page.controls?.inputs).slice(0, 6),
    },
    apis: uniqueStrings(page.apis).slice(0, 6),
    // 推测路由默认不选中，避免自动生成并测试实际不存在的路由
    selected: page.guessed !== true,
    manual: false,
  }))
}

/**
 * 扫描源码目录。
 * 返回 { pages, truncated, scannedFiles, techStack, warnings }；pages 结构严格按 5.3.3。
 * limits.maxFiles 默认 20000，limits.maxFileBytes 默认 512 KB；超出时 truncated 为 true。
 */
export async function scanPages(options = {}) {
  const sourceDir = typeof options.sourceDir === 'string' ? options.sourceDir.trim() : ''
  if (!sourceDir) throw badInput('缺少源码目录。', '请先在项目配置里选择源码目录。')
  const root = resolve(sourceDir)
  let rootInfo
  try {
    rootInfo = await stat(root)
  } catch (error) {
    if (isMissing(error)) throw badInput('源码目录不存在或无法访问。', '请重新选择源码目录后重试。')
    throw error
  }
  if (!rootInfo.isDirectory()) throw badInput('源码路径不是文件夹。', '请选择源码文件夹后重试。')

  const limits = options.limits && typeof options.limits === 'object' ? options.limits : {}
  const maxFiles = positiveInt(limits.maxFiles, DEFAULT_MAX_FILES)
  const maxFileBytes = positiveInt(limits.maxFileBytes, DEFAULT_MAX_FILE_BYTES)
  const signal = options.signal
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null
  const warnings = []
  const candidates = []
  const queue = [{ abs: root, rel: '' }]
  let cursor = 0
  let scannedFiles = 0
  let truncated = false
  let limitMessage = ''

  while (cursor < queue.length) {
    throwIfAborted(signal)
    const frame = queue[cursor]
    cursor += 1
    let entries
    try {
      entries = await readdir(frame.abs, { withFileTypes: true })
    } catch (error) {
      if (isMissing(error)) continue
      await defaultLog.warn('design', `读取源码目录失败：${frame.abs}`, { error: describeError(error) })
      warnings.push(`读取目录失败：${frame.rel || '.'}`)
      continue
    }
    entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
    const childDirs = []
    for (const entry of entries) {
      throwIfAborted(signal)
      if (entry.isDirectory()) {
        if (shouldSkipDir(entry.name)) continue
        childDirs.push({
          abs: join(frame.abs, entry.name),
          rel: frame.rel ? `${frame.rel}/${entry.name}` : entry.name,
        })
        continue
      }
      if (!entry.isFile()) continue
      if (scannedFiles >= maxFiles) {
        truncated = true
        limitMessage = limitTextOf(maxFiles)
        break
      }
      scannedFiles += 1
      const rel = frame.rel ? `${frame.rel}/${entry.name}` : entry.name
      const kind = classifySourceFile(rel)
      if (!kind) continue
      const abs = join(frame.abs, entry.name)
      let info
      try {
        info = await stat(abs)
      } catch (error) {
        if (isMissing(error)) continue
        await defaultLog.warn('design', `读取文件状态失败：${abs}`, { error: describeError(error) })
        warnings.push(`读取文件失败：${rel}`)
        continue
      }
      if (info.size > maxFileBytes) {
        truncated = true
        warnings.push(`文件超过 ${maxFileBytes} 字节，已跳过：${rel}`)
        continue
      }
      let content
      try {
        content = await readFile(abs, 'utf8')
      } catch (error) {
        await defaultLog.warn('design', `读取源码文件失败：${abs}`, { error: describeError(error) })
        warnings.push(`读取文件失败：${rel}`)
        continue
      }
      if (content.includes('\u0000')) {
        warnings.push(`二进制文件已跳过：${rel}`)
        continue
      }
      let extracted = kind === 'controller'
        ? extractControllerCandidates(rel, content)
        : extractCandidates(rel, content)
      // routes/ 目录既可能是前端路由配置，也可能是后端视图路由；前端解析不到时再按控制器试一次。
      if (extracted.length === 0 && kind === 'router') {
        extracted = extractControllerCandidates(rel, content)
      }
      candidates.push(...extracted)
      if (onProgress && scannedFiles % 200 === 0) {
        onProgress({
          scannedFiles,
          total: maxFiles,
          pages: candidates.length,
          current: `已扫描 ${scannedFiles} 个文件`,
        })
      }
    }
    for (let index = childDirs.length - 1; index >= 0; index -= 1) queue.push(childDirs[index])
  }

  if (limitMessage) warnings.push(limitMessage)
  const techStack = await detectTechStack(root)
  const pages = prepareCandidates(candidates)
  if (pages.length === 0) warnings.push('没有识别到页面。')
  if (onProgress) {
    onProgress({
      scannedFiles,
      total: maxFiles,
      pages: pages.length,
      final: true,
      current: `共 ${pages.length} 个页面`,
    })
  }
  return { pages, truncated, scannedFiles, techStack, warnings }
}

function pageKey(page) {
  const name = typeof page?.name === 'string' ? page.name.trim() : ''
  const sourceFile = typeof page?.sourceFile === 'string' ? page.sourceFile.trim() : ''
  if (!name || !sourceFile) return ''
  return `${sourceFile}\u0000${name}`
}

function allocatePageId(usedIds, start) {
  let number = start
  while (usedIds.has(pageIdOf(number))) number += 1
  const id = pageIdOf(number)
  usedIds.add(id)
  return id
}

/**
 * 合并旧 pages.json 与本次扫描结果（5.3.3 / T11 第 6 条）。
 * - manual === true 的页面全部保留，追加在扫描结果后，id 不变；
 * - sourceFile + name 相同的旧页面沿用旧 id，并保留手工改过的 route 与 selected；
 * - 其余旧页面以本次扫描结果为准，新页面从现有 pg_ 最大编号 +1 递增。
 */
export function mergeScannedPages(previous, scanned) {
  const previousPages = Array.isArray(previous) ? previous : (Array.isArray(previous?.pages) ? previous.pages : [])
  const scannedPages = Array.isArray(scanned) ? scanned : (Array.isArray(scanned?.pages) ? scanned.pages : [])
  const previousByKey = new Map()
  for (const page of previousPages) {
    if (!page || typeof page !== 'object') continue
    const key = pageKey(page)
    if (key && !previousByKey.has(key)) previousByKey.set(key, page)
  }
  const entries = []
  const represented = new Set()
  for (const page of scannedPages) {
    if (!page || typeof page !== 'object') continue
    const copy = { ...page }
    const key = pageKey(copy)
    if (key) represented.add(key)
    entries.push({ page: copy, old: key ? previousByKey.get(key) || null : null })
  }
  const manuals = []
  for (const page of previousPages) {
    if (!page || typeof page !== 'object' || page.manual !== true) continue
    const key = pageKey(page)
    if (key && represented.has(key)) continue
    const copy = normalizeStoredPage(page)
    copy.manual = true
    manuals.push({ page: copy })
    if (key) represented.add(key)
  }

  const usedIds = new Set()
  let maxNumber = previousPages.reduce((max, page) => Math.max(max, pageNumber(page?.id)), 0)
  const reserve = page => {
    const id = typeof page?.id === 'string' ? page.id.trim() : ''
    if (!id || usedIds.has(id)) return ''
    usedIds.add(id)
    const number = pageNumber(id)
    if (number > maxNumber) maxNumber = number
    return id
  }
  for (const entry of entries) {
    if (entry.old) entry.reservedId = reserve(entry.old)
  }
  for (const entry of manuals) entry.reservedId = reserve(entry.page)

  let nextNumber = maxNumber + 1
  const result = []
  for (const entry of entries) {
    const page = { ...entry.page }
    const old = entry.old
    if (old) {
      if (old.routeSource === 'manual') {
        if (typeof old.route === 'string' && old.route.trim()) page.route = old.route
        page.routeSource = 'manual'
      }
      if (typeof old.selected === 'boolean') page.selected = old.selected
      if (old.manual === true) page.manual = true
    }
    page.id = entry.reservedId || ''
    if (!page.id) {
      page.id = allocatePageId(usedIds, nextNumber)
      nextNumber = pageNumber(page.id) + 1
    }
    result.push(page)
  }
  for (const entry of manuals) {
    const page = entry.page
    page.id = entry.reservedId || ''
    if (!page.id) {
      page.id = allocatePageId(usedIds, nextNumber)
      nextNumber = pageNumber(page.id) + 1
    }
    result.push(page)
  }
  return result
}

function normalizePageName(value, where) {
  if (typeof value !== 'string') throw badInput(`${where}的页面名称必须是字符串。`, '请填写页面名称后重试。')
  const name = value.trim()
  if (!name) throw badInput(`${where}的页面名称不能为空。`, '请填写页面名称后重试。')
  if ([...name].length > 200) throw badInput(`${where}的页面名称最多允许 200 个字符。`, '请缩短名称后重试。')
  return name
}

function normalizePageRoute(value, where) {
  if (typeof value !== 'string') throw badInput(`${where}的页面路由必须是字符串。`, '请填写以 / 开头的路由。')
  let route = value.trim()
  if (!route) throw badInput(`${where}的页面路由不能为空。`, '请填写以 / 开头的路由。')
  if (!route.startsWith('/')) throw badInput(`${where}的页面路由必须以 / 开头。`, '例如 /orders。')
  if (/\s/.test(route)) throw badInput(`${where}的页面路由不能包含空白字符。`, '请去掉空白字符后重试。')
  if (route.length > 300) throw badInput(`${where}的页面路由最多允许 300 个字符。`, '请缩短路由后重试。')
  route = route.replace(/\/{2,}/g, '/')
  if (route.length > 1) route = route.replace(/\/+$/, '')
  return route
}

function applyOps(pages, ops) {
  const list = pages.map(page => ({
    ...page,
    controls: { buttons: [...page.controls.buttons], inputs: [...page.controls.inputs] },
    apis: [...page.apis],
  }))
  let nextNumber = list.reduce((max, page) => Math.max(max, pageNumber(page.id)), 0) + 1
  for (let index = 0; index < ops.length; index += 1) {
    const op = ops[index]
    const where = `第 ${index + 1} 项页面操作`
    if (!op || typeof op !== 'object' || Array.isArray(op)) throw badInput(`${where}格式不正确。`, '请刷新页面后重试。')
    if (!OP_TYPES.includes(op.type)) {
      throw badInput(`${where}的类型不是 select、unselect、edit、add、delete 之一。`, '请刷新页面后重试。')
    }
    if (op.type === 'add') {
      const input = op.page
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw badInput(`${where}缺少要添加的页面。`, '请填写页面名称和路由后重试。')
      }
      const name = normalizePageName(input.name, where)
      const route = normalizePageRoute(input.route, where)
      let id = pageIdOf(nextNumber)
      while (list.some(page => page.id === id)) {
        nextNumber += 1
        id = pageIdOf(nextNumber)
      }
      nextNumber = pageNumber(id) + 1
      list.push({
        id,
        name,
        route,
        routeSource: 'manual',
        sourceFile: typeof input.sourceFile === 'string' ? input.sourceFile : '',
        kind: input.kind === 'backend' ? 'backend' : 'frontend',
        controls: {
          buttons: uniqueStrings(input.controls?.buttons).slice(0, 6),
          inputs: uniqueStrings(input.controls?.inputs).slice(0, 6),
        },
        apis: uniqueStrings(input.apis).slice(0, 6),
        selected: input.selected !== false,
        manual: true,
      })
      continue
    }
    const pageId = typeof op.pageId === 'string' ? op.pageId.trim() : ''
    if (!pageId) throw badInput(`${where}缺少 pageId。`, '请刷新页面后重试。')
    const target = list.find(page => page.id === pageId)
    if (!target) throw badInput(`${where}指向的页面不存在。`, '请刷新页面后重试。')
    if (op.type === 'select') {
      target.selected = true
      continue
    }
    if (op.type === 'unselect') {
      target.selected = false
      continue
    }
    if (op.type === 'delete') {
      list.splice(list.indexOf(target), 1)
      continue
    }
    const patch = op.page
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw badInput(`${where}缺少要修改的内容。`, '请刷新页面后重试。')
    }
    if ('name' in patch) target.name = normalizePageName(patch.name, where)
    if ('route' in patch) {
      const route = normalizePageRoute(patch.route, where)
      if (route !== target.route) target.routeSource = 'manual'
      target.route = route
    }
    if ('kind' in patch) {
      if (!PAGE_KINDS.has(patch.kind)) {
        throw badInput(`${where}的 kind 只能是 frontend 或 backend。`, '请刷新页面后重试。')
      }
      target.kind = patch.kind
    }
    if ('selected' in patch) {
      if (typeof patch.selected !== 'boolean') {
        throw badInput(`${where}的 selected 必须是布尔值。`, '请刷新页面后重试。')
      }
      target.selected = patch.selected
    }
  }
  return list
}

/**
 * design.scanPages / design.updatePages 的处理器。
 * deps.queue 可直接注入队列（测试用）；router 传 deps.queueOf 以复用惰性队列。
 */
export function designHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  const queueOf = typeof deps.queueOf === 'function'
    ? deps.queueOf
    : deps.queue
      ? async () => deps.queue
      : async () => (await import('../tasks/queue.mjs')).taskQueue
  // 页面清单按出题模式分流：PRD 模式写 design/prd/pages.json，不碰源码模式的 pages.json。
  const pagesFileOf = async projectId => modeFile(projectId, 'design', 'pages.json', await currentMode(projectId))

  return {
    'design.scanPages': {
      kind: 'task',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        const project = await getProject(projectId)
        if (!project) throw projectNotFound()
        const queue = await queueOf()
        return await queue.submit({
          projectId,
          kind: 'design.scan',
          label: '页面扫描',
          total: 1,
          run: async ctl => {
            const current = await getProject(projectId)
            if (!current) throw projectNotFound()
            const sourceDir = typeof current.source?.path === 'string' ? current.source.path : ''
            if (!sourceDir) return await walkPagesTask({ projectId, project: current, file: await pagesFileOf(projectId), ctl, log })
            const result = await scanPages({
              sourceDir,
              signal: ctl.signal,
              onProgress(info) {
                if (info.final === true) ctl.progress(1, `共 ${info.pages} 个页面`)
                else ctl.progress(0, info.current || `已扫描 ${info.scannedFiles} 个文件`)
              },
            })
            throwIfAborted(ctl.signal)
            // 读-改-写在同一个 updateJson 里完成：扫描期间用户手工改过的页面不会丢。
            const saved = await updateJson(await pagesFileOf(projectId), null, state => {
              const base = normalizePagesState(state)
              return {
                schemaVersion: 2,
                scannedAt: new Date().toISOString(),
                truncated: result.truncated === true,
                techStack: result.techStack,
                pages: mergeScannedPages(base, result.pages),
              }
            }, { log })
            ctl.setResultRef('design/pages.json')
            for (const warning of result.warnings) ctl.log(warning)
            ctl.progress(1, `共 ${saved.pages.length} 个页面`)
            ctl.log(`扫描完成：${saved.pages.length} 个页面，共扫描 ${result.scannedFiles} 个文件。`)
            return { status: 'succeeded' }
          },
        })
      },
    },
    'design.updatePages': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        ops: {
          type: 'array',
          max: 100,
          item: {
            type: 'object',
            properties: {
              type: { type: 'enum', values: [...OP_TYPES] },
              pageId: { type: 'string', min: 1, max: 64, optional: true },
              page: { type: 'object', optional: true },
            },
          },
        },
      },
      async handler({ projectId, ops }) {
        const project = await getProject(projectId)
        if (!project) throw projectNotFound()
        if (!Array.isArray(ops)) throw badInput('缺少页面修改操作。', '请刷新页面后重试。')
        if (ops.length > 100) throw badInput('一次最多提交 100 项页面操作。', '请分批修改后重试。')
        const saved = await updateJson(await pagesFileOf(projectId), null, state => {
          const base = normalizePagesState(state)
          return { ...base, pages: applyOps(base.pages, ops) }
        }, { log })
        return { pages: saved.pages }
      },
    },
  }
}
