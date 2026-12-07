// 接口扫描（说明书 5.2 / 6.4 / T16）。
// 用正则从源码里提取接口定义，不执行被测项目代码；识别不到接口时返回空数组，不生成占位数据。
import { createHash } from 'node:crypto'
import { open, readdir, stat } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { writeJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'
import { buildEndpointCases, saveEndpointCases } from './cases.mjs'

/** 默认最多扫描的文件数 */
export const DEFAULT_MAX_FILES = 20000
/** 默认单文件读取上限：1 MB */
export const DEFAULT_MAX_FILE_BYTES = 1024 * 1024

const EXCLUDED_DIRS = new Set([
  'node_modules', 'dist', 'build', 'target', 'out', 'coverage',
  'venv', '__pycache__', 'runs', 'test-results',
])
const SOURCE_EXTENSIONS = new Set(['.java', '.kt', '.js', '.ts', '.py', '.go'])
const KNOWN_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])
const LOGIN_PATH_RE = /login|signin|oauth\/token|auth\/token|authenticate|(^|\/)(auth|token)(\/|$)/i

function describeError(error) { return error instanceof Error ? error.message : String(error) }
function isMissing(error) { return Boolean(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR') }
function badInput(message, hint) { return new AppError('BAD_INPUT', message, hint) }
function positiveInt(value, fallback) {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : fallback
}

/** 接口 ID：method + path 的 SHA-1 前 8 位十六进制。 */
function shortHash(text) {
  return createHash('sha1').update(String(text)).digest('hex').slice(0, 8)
}

/** 去掉重复斜杠与末尾斜杠；空路径归一为 /。 */
function normalizePath(raw) {
  const parts = String(raw ?? '').trim().split('/').filter(part => part !== '')
  return parts.length ? `/${parts.join('/')}` : '/'
}

function joinPaths(prefix, path) {
  const left = normalizePath(prefix)
  const right = normalizePath(path)
  if (left === '/') return right
  if (right === '/') return left
  return normalizePath(`${left}/${right}`)
}

/** 从 {id}、:id、<int:id>、{id:\\d+} 等写法里提取路径参数名，保持出现顺序。 */
function extractPathParams(path) {
  const names = []
  const add = name => {
    if (name && !names.includes(name)) names.push(name)
  }
  for (const match of String(path).matchAll(/\{([A-Za-z_][\w-]*)(?::[^}]*)?\}/g)) add(match[1])
  for (const match of String(path).matchAll(/:([A-Za-z_][\w-]*)/g)) add(match[1])
  for (const match of String(path).matchAll(/<([^<>]+)>/g)) {
    const inner = match[1]
    const colon = inner.lastIndexOf(':')
    add(colon >= 0 ? inner.slice(colon + 1) : inner)
  }
  for (const match of String(path).matchAll(/\(\?P<([A-Za-z_]\w*)>/g)) add(match[1])
  return names
}

function createLineLocator(content) {
  const newlines = []
  for (let index = 0; index < content.length; index += 1) {
    if (content.charCodeAt(index) === 10) newlines.push(index)
  }
  return index => {
    let low = 0
    let high = newlines.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (newlines[middle] < index) low = middle + 1
      else high = middle
    }
    return low + 1
  }
}

function throwIfAborted(signal) {
  if (!signal || signal.aborted !== true) return
  const error = new Error('接口扫描已取消。')
  error.name = 'AbortError'
  throw error
}
/** 找到与 start 处左括号/左花括号/左方括号配对的右符号；找不到返回 -1。字符串内的括号不算。 */
function matchingClose(text, start) {
  const open = text[start]
  const close = open === '(' ? ')' : open === '{' ? '}' : open === '[' ? ']' : ''
  if (!close) return -1
  let depth = 0
  let quote = ''
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (char === '\\') index += 1
      else if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'") { quote = char; continue }
    if (char === open) depth += 1
    else if (char === close) {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

function quotedValues(raw) {
  return [...String(raw).matchAll(/(['"])((?:[^'"\\]|\\.)*)\1/g)].map(match => match[2])
}

/** Spring 注解参数里的路径：支持 value/path、字符串简写与 {"a","b"} / ["a","b"] 数组。 */
function springPathValues(args) {
  const source = String(args || '')
  const named = /(?:value|path)\s*=\s*/.exec(source)
  let start = named ? named.index + named[0].length : 0
  while (start < source.length && /\s/.test(source[start])) start += 1
  const text = source.slice(start)
  if (!named && !/^[\{'"]/.test(text) && !text.startsWith('[')) return []
  if (text.startsWith('{') || text.startsWith('[')) {
    const end = matchingClose(source, start)
    return end >= 0 ? quotedValues(source.slice(start, end + 1)) : []
  }
  const literal = /^(['"])((?:[^'"\\]|\\.)*)\1/.exec(text)
  return literal ? [literal[2]] : []
}

function springMethods(args) {
  const match = /\bmethod\s*=\s*(\{[^}]*\}|\[[^\]]*\]|RequestMethod\.[A-Z]+)/.exec(args)
  if (!match) return []
  return [...match[1].matchAll(/RequestMethod\.([A-Z]+)/g)]
    .map(item => item[1])
    .filter(name => KNOWN_METHODS.has(name))
}

function springAnnotations(content) {
  const blocks = []
  const pattern = /@(Get|Post|Put|Patch|Delete|Request)Mapping\b/g
  let match
  while ((match = pattern.exec(content)) !== null) {
    let cursor = match.index + match[0].length
    while (cursor < content.length && /\s/.test(content[cursor])) cursor += 1
    let end = cursor
    let args = ''
    if (content[cursor] === '(') {
      const close = matchingClose(content, cursor)
      end = close >= 0 ? close + 1 : content.length
      args = content.slice(cursor + 1, close >= 0 ? close : content.length)
    }
    blocks.push({ kind: match[1], args, index: match.index })
    pattern.lastIndex = Math.max(pattern.lastIndex, end)
  }
  return blocks
}

function parseSpring(content, file, lineOf) {
  const blocks = springAnnotations(content)
  const classMatch = /\b(?:class|interface|record)\s+[A-Za-z_$][\w$]*/.exec(content)
  const classIndex = classMatch ? classMatch.index : content.length
  let classPrefix = ''
  for (const block of blocks) {
    if (block.index >= classIndex) break
    if (block.kind !== 'Request') continue
    const paths = springPathValues(block.args)
    if (paths.length && paths[0]) classPrefix = paths[0]
  }
  const endpoints = []
  const warnings = []
  for (const block of blocks) {
    if (block.index < classIndex) continue
    const line = lineOf(block.index)
    let methods
    if (block.kind === 'Request') {
      methods = springMethods(block.args)
      if (methods.length === 0) {
        methods = ['GET']
        warnings.push({ file, line, detail: '未指定请求方法，按 GET 处理' })
      }
    } else {
      methods = [block.kind.toUpperCase()]
    }
    const paths = springPathValues(block.args)
    for (const path of (paths.length ? paths : [''])) {
      for (const method of methods) {
        endpoints.push({ file, method, path: joinPaths(classPrefix, path), line, framework: 'spring' })
      }
    }
  }
  return { endpoints, warnings }
}

function detectJsFramework(content) {
  return /(?:from\s+['"]koa['"]|require\s*\(\s*['"]koa['"]|@koa\/router)/.test(content) ? 'koa' : 'express'
}

function expressMounts(content) {
  const mounts = new Map()
  const pattern = /\b([A-Za-z_$][\w$]*)\s*\.\s*use\s*\(\s*(['"`])([^'"`]+)\2\s*,\s*([A-Za-z_$][\w$]*)/g
  for (const match of content.matchAll(pattern)) {
    if (!mounts.has(match[4])) mounts.set(match[4], { parent: match[1], prefix: match[3] })
  }
  return mounts
}

function mountPrefix(mounts, name, seen = new Set()) {
  const entry = mounts.get(name)
  if (!entry || seen.has(name)) return ''
  seen.add(name)
  return joinPaths(mountPrefix(mounts, entry.parent, seen), entry.prefix)
}

/** router.route('/x').get(...).post(...) 的链式方法：只取同一语句内的 `.method(`。 */
function chainTail(content, start) {
  const limit = start + 600
  let end = Math.min(content.length, limit)
  for (let index = start; index < content.length && index < limit; index += 1) {
    const char = content[index]
    if (char === ';') {
      end = index
      break
    }
    if (char === '\n') {
      let next = index + 1
      while (next < content.length && (content[next] === ' ' || content[next] === '\t' || content[next] === '\r')) {
        next += 1
      }
      if (next < content.length && content[next] !== '.') {
        end = index
        break
      }
    }
  }
  return content.slice(start, end)
}

function parseJs(content, file, lineOf) {
  const framework = detectJsFramework(content)
  const mounts = expressMounts(content)
  const endpoints = []
  const add = (target, method, path, index) => {
    endpoints.push({ file, method: method.toUpperCase(), path: joinPaths(mountPrefix(mounts, target), path), line: lineOf(index), framework })
  }
  const direct = /\b(app|router)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*(['"`])([^'"`]+)\3/g
  for (const match of content.matchAll(direct)) add(match[1], match[2], match[4], match.index)
  const chained = /\b(app|router)\s*\.\s*route\s*\(\s*(['"`])([^'"`]+)\2\s*\)/g
  for (const match of content.matchAll(chained)) {
    const tail = chainTail(content, match.index + match[0].length)
    for (const method of tail.matchAll(/\.\s*(get|post|put|patch|delete)\s*\(/g)) {
      add(match[1], method[1], match[3], match.index)
    }
  }
  return { endpoints, warnings: [] }
}

function pythonPrefixes(content, keyword, argument) {
  const prefixes = new Map()
  const pattern = new RegExp(`\\b([A-Za-z_]\\w*)\\s*=\\s*${keyword}\\s*\\(([^)]*)\\)`, 'g')
  const argumentPattern = new RegExp(`${argument}\\s*=\\s*(['"])([^'"]*)\\1`)
  for (const match of content.matchAll(pattern)) {
    const found = argumentPattern.exec(match[2])
    if (found && !prefixes.has(match[1])) prefixes.set(match[1], found[2])
  }
  return prefixes
}

function flaskMethods(rest) {
  const match = /methods\s*=\s*[\[(]([^)\]]*)[\])]/.exec(rest)
  if (!match) return ['GET']
  const names = [...match[1].matchAll(/(['"])([A-Za-z]+)\1/g)].map(item => item[2].toUpperCase())
    .filter(name => KNOWN_METHODS.has(name))
  return names.length ? names : ['GET']
}

function djangoPath(raw) {
  return normalizePath(String(raw ?? '').trim().replace(/^\^/, '').replace(/\$$/, ''))
}

function parseDjango(content, file, lineOf) {
  const endpoints = []
  const warnings = []
  const pattern = /\b(path|re_path)\s*\(\s*r?(['"])([^'"]*)\2([^)]*)\)/g
  for (const match of content.matchAll(pattern)) {
    if (/\binclude\s*\(/.test(match[4])) continue
    const line = lineOf(match.index)
    endpoints.push({ file, method: 'GET', path: djangoPath(match[3]), line, framework: 'django' })
    warnings.push({ file, line, detail: '方法未知，按 GET 处理' })
  }
  return { endpoints, warnings }
}

function parsePython(content, file, lineOf) {
  if (basename(file).toLowerCase() === 'urls.py') return parseDjango(content, file, lineOf)
  const endpoints = []
  const flaskImported = /(?:from\s+flask\s+import|import\s+flask\b)/.test(content)
  const fastapiImported = /(?:from\s+fastapi\s+import|import\s+fastapi\b)/.test(content)
  const blueprints = pythonPrefixes(content, 'Blueprint', 'url_prefix')
  const routers = pythonPrefixes(content, 'APIRouter', 'prefix')
  const flaskRoute = /@\s*([A-Za-z_]\w*)\s*\.\s*route\s*\(\s*(['"])([^'"]*)\2([^)]*)\)/g
  for (const match of content.matchAll(flaskRoute)) {
    const prefix = blueprints.get(match[1]) ?? ''
    for (const method of flaskMethods(match[4])) {
      endpoints.push({ file, method, path: joinPaths(prefix, match[3]), line: lineOf(match.index), framework: 'flask' })
    }
  }
  const methodRoute = /@\s*([A-Za-z_]\w*)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*(['"])([^'"]*)\3/g
  const framework = fastapiImported || !flaskImported ? 'fastapi' : 'flask'
  for (const match of content.matchAll(methodRoute)) {
    const prefix = routers.get(match[1]) ?? ''
    endpoints.push({ file, method: match[2].toUpperCase(), path: joinPaths(prefix, match[4]), line: lineOf(match.index), framework })
  }
  return { endpoints, warnings: [] }
}

function ginGroups(content) {
  const groups = new Map()
  const pattern = /\b([A-Za-z_]\w*)\s*:?=\s*([A-Za-z_]\w*)\s*\.\s*Group\s*\(\s*"([^"]*)"/g
  for (const match of content.matchAll(pattern)) {
    if (!groups.has(match[1])) groups.set(match[1], { parent: match[2], prefix: match[3] })
  }
  return groups
}

function groupPrefix(groups, name, seen = new Set()) {
  const entry = groups.get(name)
  if (!entry || seen.has(name)) return ''
  seen.add(name)
  return joinPaths(groupPrefix(groups, entry.parent, seen), entry.prefix)
}

function parseGin(content, file, lineOf) {
  const groups = ginGroups(content)
  const endpoints = []
  const pattern = /\b([A-Za-z_]\w*)\s*\.\s*(GET|POST|PUT|PATCH|DELETE)\s*\(\s*"([^"]*)"/g
  for (const match of content.matchAll(pattern)) {
    endpoints.push({
      file,
      method: match[2],
      path: joinPaths(groupPrefix(groups, match[1]), match[3]),
      line: lineOf(match.index),
      framework: 'gin',
    })
  }
  return { endpoints, warnings: [] }
}

function parseSourceFile(file, content, lineOf) {
  const extension = extname(file).toLowerCase()
  if (extension === '.java' || extension === '.kt') return parseSpring(content, file, lineOf)
  if (extension === '.js' || extension === '.ts') return parseJs(content, file, lineOf)
  if (extension === '.py') return parsePython(content, file, lineOf)
  if (extension === '.go') return parseGin(content, file, lineOf)
  return { endpoints: [], warnings: [] }
}

/** 只读文件开头，最多 maxBytes 字节。 */
async function readLimited(file, maxBytes) {
  const handle = await open(file, 'r')
  try {
    const buffer = Buffer.alloc(maxBytes + 1)
    let used = 0
    while (used < buffer.length) {
      const { bytesRead } = await handle.read(buffer, used, buffer.length - used, null)
      if (!bytesRead) break
      used += bytesRead
    }
    return buffer.subarray(0, Math.min(used, maxBytes)).toString('utf8')
  } finally {
    await handle.close()
  }
}

/**
 * 扫描源码目录里的接口定义。
 * 返回 { endpoints, frameworks, scannedFiles, truncated, warnings, detectedLoginPath }。
 * limits.maxFiles 默认 20000，limits.maxFileBytes 默认 1 MB；超出时 truncated 为 true。
 */
export async function scanEndpoints(options = {}) {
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
  const logger = options.log ?? defaultLog
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null
  const rawEndpoints = []
  const warnings = []
  const pending = [{ abs: root, rel: '' }]
  let scannedFiles = 0
  let truncated = false
  let limitMessage = ''

  while (pending.length && !limitMessage) {
    throwIfAborted(signal)
    const frame = pending.pop()
    let entries
    try {
      entries = await readdir(frame.abs, { withFileTypes: true })
    } catch (error) {
      if (isMissing(error)) continue
      await logger.warn('apitest', `读取源码目录失败：${frame.abs}`, { error: describeError(error) })
      warnings.push({ file: frame.rel || '.', line: 0, detail: '读取目录失败，已跳过。' })
      continue
    }
    entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
    const childDirs = []
    for (const entry of entries) {
      throwIfAborted(signal)
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRS.has(entry.name) && !entry.name.startsWith('.')) {
          childDirs.push({
            abs: join(frame.abs, entry.name),
            rel: frame.rel ? `${frame.rel}/${entry.name}` : entry.name,
          })
        }
        continue
      }
      if (!entry.isFile()) continue
      if (scannedFiles >= maxFiles) {
        truncated = true
        limitMessage = maxFiles === DEFAULT_MAX_FILES
          ? '项目较大，只扫描了前 2 万个文件。'
          : `项目较大，只扫描了前 ${maxFiles} 个文件。`
        break
      }
      scannedFiles += 1
      if (!SOURCE_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue
      const rel = frame.rel ? `${frame.rel}/${entry.name}` : entry.name
      const absolute = join(frame.abs, entry.name)
      let info
      try {
        info = await stat(absolute)
      } catch (error) {
        if (isMissing(error)) continue
        await logger.warn('apitest', `读取文件状态失败：${absolute}`, { error: describeError(error) })
        warnings.push({ file: rel, line: 0, detail: '读取文件失败，已跳过。' })
        continue
      }
      if (info.size > maxFileBytes) {
        truncated = true
        warnings.push({ file: rel, line: 0, detail: `文件超过 ${maxFileBytes} 字节，已跳过。` })
        continue
      }
      let content
      try {
        content = await readLimited(absolute, maxFileBytes)
      } catch (error) {
        await logger.warn('apitest', `读取源码文件失败：${absolute}`, { error: describeError(error) })
        warnings.push({ file: rel, line: 0, detail: '读取文件失败，已跳过。' })
        continue
      }
      if (content.includes('\u0000')) {
        warnings.push({ file: rel, line: 0, detail: '二进制文件已跳过。' })
        continue
      }
      const parsed = parseSourceFile(rel, content, createLineLocator(content))
      rawEndpoints.push(...parsed.endpoints)
      warnings.push(...parsed.warnings)
      if (onProgress && scannedFiles % 200 === 0) {
        onProgress({ scannedFiles, endpoints: rawEndpoints.length, current: `已扫描 ${scannedFiles} 个文件` })
      }
    }
    for (let index = childDirs.length - 1; index >= 0; index -= 1) pending.push(childDirs[index])
  }
  if (limitMessage) warnings.push({ file: '', line: 0, detail: limitMessage })

  rawEndpoints.sort((left, right) => {
    if (left.file !== right.file) return left.file < right.file ? -1 : 1
    if (left.line !== right.line) return left.line - right.line
    if (left.path !== right.path) return left.path < right.path ? -1 : 1
    return left.method < right.method ? -1 : left.method > right.method ? 1 : 0
  })
  const seen = new Set()
  const endpoints = []
  for (const raw of rawEndpoints) {
    const method = raw.method.toUpperCase()
    const key = `${method} ${raw.path}`
    if (seen.has(key)) continue
    seen.add(key)
    endpoints.push({
      id: shortHash(method + raw.path),
      method,
      path: raw.path,
      file: raw.file,
      line: raw.line,
      framework: raw.framework,
      pathParams: extractPathParams(raw.path),
      kind: method === 'GET' || method === 'HEAD' ? 'query' : 'mutation',
    })
  }
  let detectedLoginPath = ''
  for (const endpoint of endpoints) {
    if (endpoint.method === 'POST' && LOGIN_PATH_RE.test(endpoint.path)) {
      detectedLoginPath = endpoint.path
      break
    }
  }
  if (endpoints.length === 0) warnings.push({ file: '', line: 0, detail: '没有识别到接口。' })
  const frameworks = [...new Set(endpoints.map(endpoint => endpoint.framework))].sort()
  if (onProgress) {
    onProgress({ scannedFiles, endpoints: endpoints.length, final: true, current: `共 ${endpoints.length} 个接口` })
  }
  return { endpoints, frameworks, scannedFiles, truncated, warnings, detectedLoginPath }
}

async function assertSourceDirectory(sourceDir) {
  const root = resolve(sourceDir)
  let info
  try {
    info = await stat(root)
  } catch (error) {
    if (isMissing(error)) throw badInput('源码目录不存在或无法访问。', '请重新选择源码目录后重试。')
    throw error
  }
  if (!info.isDirectory()) throw badInput('源码路径不是文件夹。', '请选择源码文件夹后重试。')
  return root
}

/**
 * apitest.scan 任务处理器（说明书 6.4）。
 * 扫描成功即写出 catalog.json 与 cases.json；没有后端地址不是错误。
 */
export function apitestScanHandler(deps = {}) {
  const log = deps.log ?? defaultLog
  const queueOf = typeof deps.queueOf === 'function'
    ? deps.queueOf
    : deps.queue
      ? async () => deps.queue
      : async () => (await import('../tasks/queue.mjs')).taskQueue

  return {
    'apitest.scan': {
      kind: 'task',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        const project = await getProject(projectId)
        if (!project) throw new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
        const sourceDir = typeof project.source?.path === 'string' ? project.source.path : ''
        if (!sourceDir) throw badInput('项目还没有配置源码目录。', '请先在项目配置里选择源码目录。')
        await assertSourceDirectory(sourceDir)
        const queue = await queueOf()
        return await queue.submit({
          projectId,
          kind: 'apitest.scan',
          label: '扫描接口',
          total: 1,
          run: async ctl => {
            const current = await getProject(projectId)
            if (!current) throw new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
            const currentDir = typeof current.source?.path === 'string' ? current.source.path : ''
            if (!currentDir) throw badInput('项目还没有配置源码目录。', '请先在项目配置里选择源码目录。')
            const result = await scanEndpoints({
              sourceDir: currentDir,
              signal: ctl.signal,
              onProgress(info) {
                ctl.progress(0, info.current || `已扫描 ${info.scannedFiles} 个文件`)
              },
            })
            throwIfAborted(ctl.signal)
            const catalog = {
              schemaVersion: 2, scannedAt: new Date().toISOString(), frameworks: result.frameworks,
              detectedLoginPath: result.detectedLoginPath, truncated: result.truncated === true, endpoints: result.endpoints,
            }
            const casesFile = buildEndpointCases(result.endpoints)
            await writeJson(projectFile(projectId, 'apitest', 'catalog.json'), catalog, { log })
            await saveEndpointCases(projectId, casesFile, { log })
            ctl.setResultRef('apitest/catalog.json')
            for (const warning of result.warnings) ctl.log(warning.detail)
            ctl.progress(1, `共 ${result.endpoints.length} 个接口`)
            ctl.log(`扫描完成：${result.endpoints.length} 个接口，共扫描 ${result.scannedFiles} 个文件。`)
            return { status: 'succeeded' }
          },
        })
      },
    },
  }
}
