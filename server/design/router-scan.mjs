// 页面来源识别（说明书 T11 / 5.3.3）。
// 本文件只做纯文本解析：遍历、限流、取消与写盘由 page-scan.mjs 负责。
// 识别来源只有三类：前端路由配置（router）、后端视图控制器（controller）、页面文件按文件名推测（guess）。
// 识别不到就返回空数组，绝不生成占位页面。
import { basename, posix } from 'node:path'

const FRONTEND_PAGE_EXT = /\.(vue|tsx|jsx|html|svelte)$/i

// 通用页面名与默认路由。这里只保留通用条目；与某个具体项目业务相关的映射不要加回来。
const FRIENDLY_NAME_MAP = Object.freeze([
  { pattern: /\blogin\b|\bsignin\b|\bauth\b/i, name: '登录', route: '/login' },
  { pattern: /\bregister\b|\bsignup\b|\bsign-up\b/i, name: '注册', route: '/register' },
  { pattern: /\bprofile\b/i, name: '个人中心', route: '/profile' },
  { pattern: /\bsetting\b|\bsettings\b|\bconfig\b/i, name: '设置', route: '/settings' },
  { pattern: /\blog\b|\blogs\b|\baudit\b/i, name: '日志', route: '/logs' },
  { pattern: /\bhome\b|\bindex\b|\bdashboard\b|\boverview\b/i, name: '首页', route: '/' },
  { pattern: /\breport\b|\breports\b|\bstat\b|\bstats\b|\bexport\b/i, name: '报表', route: '/reports' },
  { pattern: /\brole\b|\broles\b|\bpermission\b|\bpermissions\b|\bperm\b/i, name: '角色权限', route: '/roles' },
  { pattern: /\buser\b|\busers\b|\bmember\b|\bmembers\b|\baccount\b/i, name: '用户', route: '/users' },
])

// 文件名/路由片段到中文的通用翻译。只用于让推测名称可读，不作为页面来源。
const WORD_ZH_MAP = new Map(Object.entries({
  login: '登录', signin: '登录', auth: '认证', register: '注册', signup: '注册',
  user: '用户', users: '用户', member: '成员', account: '账户', profile: '个人中心',
  setting: '设置', settings: '设置', config: '配置', log: '日志', logs: '日志', audit: '审计',
  home: '首页', index: '首页', dashboard: '看板', overview: '总览',
  report: '报表', reports: '报表', stat: '统计', stats: '统计', export: '导出',
  role: '角色', roles: '角色', permission: '权限', permissions: '权限',
  list: '列表', detail: '详情', edit: '编辑', create: '新建', add: '新增', new: '新建',
  update: '更新', search: '搜索', query: '查询', import: '导入', data: '数据',
  info: '信息', form: '表单', table: '表格', chart: '图表', summary: '汇总',
  order: '订单', orders: '订单', product: '商品', products: '商品', item: '条目',
  task: '任务', tasks: '任务', page: '页面', view: '视图', main: '主页', history: '历史记录',
}))

export function toPosix(value) {
  return String(value || '').replace(/\\/g, '/')
}

export function isApiRoute(route) {
  return /^\/api(?:\/|$)/i.test(route)
}

export function isWildcardRoute(route) {
  return route.includes('*') || route.includes(':pathMatch')
}

export function normalizeRoute(value) {
  let route = String(value || '').trim()
  if (!route) return ''
  if (!route.startsWith('/')) route = `/${route}`
  route = route.replace(/\/{2,}/g, '/')
  if (route.length > 1) route = route.replace(/\/+$/, '')
  return route
}

export function combineRoute(parent, child) {
  const value = String(child || '').trim()
  if (!value) return normalizeRoute(parent)
  if (value.startsWith('/')) return normalizeRoute(value)
  const base = String(parent || '').trim()
  if (!base || base === '/') return normalizeRoute(`/${value}`)
  return normalizeRoute(`${base.replace(/\/+$/, '')}/${value}`)
}

function kebabCase(value) {
  return String(value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
}

export function translateSlug(raw) {
  const cleaned = String(raw || '')
    .replace(/\.[^.]+$/, '')
    .replace(/(View|Page|Component)$/i, '')
    .trim()
  if (!cleaned) return ''
  if (/[\u4e00-\u9fa5]/.test(cleaned) && !/[A-Za-z]{3,}/.test(cleaned)) return cleaned
  const tokens = cleaned
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9\u4e00-\u9fa5]+/)
    .filter(Boolean)
  const translated = []
  for (const token of tokens) {
    if (/[\u4e00-\u9fa5]/.test(token)) {
      if (translated[translated.length - 1] !== token) translated.push(token)
      continue
    }
    const zh = WORD_ZH_MAP.get(token.toLowerCase())
    if (zh && translated[translated.length - 1] !== zh) translated.push(zh)
  }
  return translated.join('')
}

function friendlyText(value) {
  return String(value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9\u4e00-\u9fa5]+/g, ' ')
    .trim()
}

function friendlyOf(relPath) {
  const text = friendlyText(relPath)
  for (const item of FRIENDLY_NAME_MAP) {
    if (item.pattern.test(text)) return item
  }
  return null
}

export function extractChineseTitle(content) {
  const match = content.match(/<title[^>]*>([^<]{2,40})<\/title>/i)
    || content.match(/meta\s*:\s*\{[^}]*title\s*:\s*['"]([^'"]{2,40})['"]/i)
    || content.match(/<h[12][^>]*>([^<{]{2,30})<\/h[12]>/i)
    || content.match(/@(?:Tag|Api)\s*\([^)]*(?:name|tags)\s*=\s*['"]([^'"]{2,30})['"]/i)
  if (match && /[\u4e00-\u9fa5]/.test(match[1])) return match[1].trim()
  return ''
}

function guessNameFromPath(relPath) {
  const parts = toPosix(relPath).split('/')
  const markers = ['views', 'pages', 'templates']
  let marker = -1
  for (let index = 0; index < parts.length; index += 1) {
    if (markers.includes(parts[index].toLowerCase())) marker = index
  }
  let segments = marker >= 0 ? parts.slice(marker + 1) : parts.slice()
  if (segments[0] && segments[0].toLowerCase() === 'src') segments.shift()
  segments = segments.map(part => part.replace(/\.[^.]+$/, ''))
  if (segments.length > 0 && segments[segments.length - 1].toLowerCase() === 'index') segments.pop()
  const translated = translateSlug(segments.join(' '))
  if (translated) return translated
  const stem = basename(toPosix(relPath)).replace(/\.[^.]+$/, '')
  return translateSlug(stem) || stem
}

function inferGuessRoute(relPath) {
  const text = toPosix(relPath)
  if (/(^|\/)App\.(vue|tsx|jsx)$/i.test(text)) return '/'
  const stem = basename(text).replace(/\.[^.]+$/, '')
  if (!/^index$/i.test(stem)) {
    const friendly = friendlyOf(stem)
    if (friendly) return friendly.route
  } else {
    const parent = text.split('/').slice(-2, -1)[0] || ''
    if (parent && !['views', 'pages', 'templates', 'src'].includes(parent.toLowerCase())) {
      const parentFriendly = friendlyOf(parent)
      if (parentFriendly) return parentFriendly.route
    }
  }
  const parts = text.split('/')
  const markers = ['views', 'pages', 'templates']
  let marker = -1
  for (let index = 0; index < parts.length; index += 1) {
    if (markers.includes(parts[index].toLowerCase())) marker = index
  }
  let segments = marker >= 0 ? parts.slice(marker + 1) : parts.slice()
  if (segments[0] && segments[0].toLowerCase() === 'src') segments.shift()
  segments = segments.map(part => part.replace(/\.[^.]+$/, ''))
  if (segments.length > 0 && /^index$/i.test(segments[segments.length - 1])) segments.pop()
  if (segments.length === 0) return '/'
  if (segments.length === 1) {
    const base = segments[0].replace(/(View|Page|Component)$/i, '')
    return base ? `/${kebabCase(base)}` : '/'
  }
  return `/${segments.map(kebabCase).join('/')}`
}

// 去掉注释，保留占位长度，避免后续括号配对把注释里的花括号算进去。
function stripComments(text) {
  return String(text || '')
    .replace(/\/\*[\s\S]*?\*\//g, block => ' '.repeat(block.length))
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (match, prefix) => prefix + ' '.repeat(match.length - prefix.length))
}

function findMatching(text, start, open, close) {
  let depth = 0
  let quote = ''
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === open) depth += 1
    else if (char === close) {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

function splitTopLevel(text, separator) {
  const parts = []
  let start = 0
  let depth = 0
  let quote = ''
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '{' || char === '[' || char === '(') depth += 1
    else if (char === '}' || char === ']' || char === ')') depth -= 1
    else if (char === separator && depth === 0) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

function findTopLevelProperty(text, key) {
  let depth = 0
  let quote = ''
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '{' || char === '[' || char === '(') {
      depth += 1
      continue
    }
    if (char === '}' || char === ']' || char === ')') {
      depth -= 1
      continue
    }
    if (depth !== 1 || !text.startsWith(key, index)) continue
    if (index > 0 && /[A-Za-z0-9_$]/.test(text[index - 1])) continue
    const after = text.slice(index + key.length)
    const match = after.match(/^\s*:/)
    if (match) return index + key.length + match[0].length
  }
  return -1
}

function readStringAt(text, index) {
  let cursor = index
  while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1
  const quote = text[cursor]
  if (quote !== '"' && quote !== "'" && quote !== '`') return null
  let value = ''
  let escaped = false
  for (let at = cursor + 1; at < text.length; at += 1) {
    const char = text[at]
    if (escaped) {
      value += char
      escaped = false
      continue
    }
    if (char === '\\') {
      escaped = true
      continue
    }
    if (char === quote) return { value, end: at + 1 }
    value += char
  }
  return null
}

function readBlockAt(text, index, open, close) {
  let cursor = index
  while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1
  if (text[cursor] !== open) return ''
  const end = findMatching(text, cursor, open, close)
  if (end < 0) return ''
  return text.slice(cursor, end + 1)
}

function propertyValueText(text, key) {
  const index = findTopLevelProperty(text, key)
  if (index < 0) return ''
  return text.slice(index, Math.min(text.length, index + 320))
}

function collectImports(text) {
  const imports = new Map()
  const defaultRe = /import\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"]/g
  for (const match of text.matchAll(defaultRe)) imports.set(match[1], match[2])
  const namedRe = /import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g
  for (const match of text.matchAll(namedRe)) {
    for (const part of match[1].split(',')) {
      const local = part.trim().split(/\s+as\s+/).pop()
      if (local) imports.set(local.replace(/^type\s+/, '').trim(), match[2])
    }
  }
  const lazyRe = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\(\)\s*=>\s*)?import\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  for (const match of text.matchAll(lazyRe)) imports.set(match[1], match[2])
  return imports
}

function resolveSpecifier(relPath, specifier) {
  if (typeof specifier !== 'string') return ''
  let value = specifier.trim()
  if (!value) return ''
  value = value.split(/[?#]/)[0]
  if (value.startsWith('@/') || value.startsWith('~/')) value = `src/${value.slice(2)}`
  else if (value.startsWith('.')) value = posix.normalize(posix.join(posix.dirname(toPosix(relPath)), value))
  else if (value.startsWith('/')) value = value.replace(/^\/+/, '')
  else return ''
  if (value.startsWith('..')) return ''
  return value.replace(/^\.\//, '')
}

function resolveComponentValue(relPath, valueText, imports) {
  if (!valueText) return ''
  const dynamic = valueText.match(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/)
  if (dynamic) return resolveSpecifier(relPath, dynamic[1])
  const identifier = valueText.match(/<\s*([A-Za-z_$][\w$]*)/) || valueText.match(/^\s*([A-Za-z_$][\w$]*)/)
  if (!identifier) return ''
  const specifier = imports.get(identifier[1])
  return specifier ? resolveSpecifier(relPath, specifier) : ''
}

function parseRouteArray(arrayText, parentPath) {
  if (!arrayText || arrayText[0] !== '[') return []
  const pages = []
  for (const item of splitTopLevel(arrayText.slice(1, -1), ',')) {
    const text = item.trim()
    if (!text.startsWith('{')) continue
    pages.push(...parseRouteObject(text, parentPath))
  }
  return pages
}

function parseRouteObject(text, parentPath) {
  const pages = []
  const pathRead = findTopLevelProperty(text, 'path') >= 0
    ? readStringAt(text, findTopLevelProperty(text, 'path'))
    : null
  const pathValue = pathRead ? pathRead.value : ''
  const nameIndex = findTopLevelProperty(text, 'name')
  const nameRead = nameIndex >= 0 ? readStringAt(text, nameIndex) : null
  let metaTitle = ''
  const metaIndex = findTopLevelProperty(text, 'meta')
  if (metaIndex >= 0) {
    const metaBlock = readBlockAt(text, metaIndex, '{', '}')
    if (metaBlock) {
      const titleIndex = findTopLevelProperty(metaBlock, 'title')
      const titleRead = titleIndex >= 0 ? readStringAt(metaBlock, titleIndex) : null
      if (titleRead) metaTitle = titleRead.value
    }
  }
  const hasRedirect = findTopLevelProperty(text, 'redirect') >= 0
  const componentText = propertyValueText(text, 'component') || propertyValueText(text, 'Component')
  const hasComponent = Boolean(componentText)
  const childParent = pathValue === '' ? parentPath : combineRoute(parentPath, pathValue)
  const route = combineRoute(parentPath, pathValue)
  const isLayout = pathValue === '' && !hasComponent
  if (route && !isLayout && !hasRedirect && !isApiRoute(route) && !isWildcardRoute(route)) {
    pages.push({ route, name: nameRead ? nameRead.value : '', metaTitle, componentText })
  }
  const childrenIndex = findTopLevelProperty(text, 'children')
  if (childrenIndex >= 0) {
    const childrenBlock = readBlockAt(text, childrenIndex, '[', ']')
    if (childrenBlock) pages.push(...parseRouteArray(childrenBlock, childParent))
  }
  return pages
}

function collectRouteArrays(text) {
  const arrays = []
  const patterns = [
    /routes\s*:\s*\[/g,
    /(?:const|let|var)\s+routes?\s*(?::[^=]+)?=\s*\[/g,
    /(?:createRouter|createBrowserRouter|createHashRouter|useRoutes|RouterModule\s*\.\s*forRoot)\s*\(\s*\[/g,
  ]
  for (const pattern of patterns) {
    pattern.lastIndex = 0
    let match = pattern.exec(text)
    while (match) {
      const bracket = match.index + match[0].length - 1
      const end = findMatching(text, bracket, '[', ']')
      if (end >= 0) arrays.push(text.slice(bracket, end + 1))
      match = pattern.exec(text)
    }
  }
  if (arrays.length === 0) {
    const fallback = /export\s+default\s+\[/g.exec(text)
    if (fallback) {
      const bracket = fallback.index + fallback[0].length - 1
      const end = findMatching(text, bracket, '[', ']')
      if (end >= 0) arrays.push(text.slice(bracket, end + 1))
    }
  }
  return arrays
}

function routeNameFromInfo(info) {
  if (info.metaTitle) return info.metaTitle
  if (info.name) {
    const translated = translateSlug(info.name)
    return translated || info.name
  }
  const segments = String(info.route || '').split('/').filter(Boolean)
  const translated = translateSlug(segments.join(' '))
  return translated || segments[segments.length - 1] || '首页'
}

function createFrontendCandidate(relPath, info, imports) {
  const route = normalizeRoute(info.route)
  if (!route || isApiRoute(route) || isWildcardRoute(route)) return null
  const componentFile = resolveComponentValue(relPath, info.componentText || '', imports)
  return {
    name: routeNameFromInfo({ ...info, route }),
    route,
    routeSource: 'router',
    sourceFile: componentFile || relPath,
    kind: 'frontend',
    controls: { buttons: [], inputs: [] },
    apis: [],
  }
}

function extractObjectRoutes(relPath, text, imports) {
  const pages = []
  for (const arrayText of collectRouteArrays(text)) {
    for (const info of parseRouteArray(arrayText, '')) {
      const page = createFrontendCandidate(relPath, info, imports)
      if (page) pages.push(page)
    }
  }
  if (pages.length === 0) {
    const fallbackRe = /\bpath\s*:\s*['"]([^'"]+)['"]/g
    for (const match of text.matchAll(fallbackRe)) {
      const page = createFrontendCandidate(relPath, { route: match[1], name: '', metaTitle: '', componentText: '' }, imports)
      if (page) pages.push(page)
    }
  }
  return pages
}

function extractJsxRoutes(relPath, text, imports) {
  const pages = []
  const routeRe = /<Route\b([^>]*?)\/?>/g
  for (const match of text.matchAll(routeRe)) {
    const attrs = match[1]
    const pathMatch = attrs.match(/\bpath\s*=\s*["']([^"']+)["']/)
    if (!pathMatch) continue
    const nameMatch = attrs.match(/\bname\s*=\s*["']([^"']+)["']/)
    const elementMatch = attrs.match(/\belement\s*=\s*\{\s*(<[^}]+>)\s*\}/)
    const page = createFrontendCandidate(relPath, {
      route: pathMatch[1],
      name: nameMatch ? nameMatch[1] : '',
      metaTitle: '',
      componentText: elementMatch ? elementMatch[1] : '',
    }, imports)
    if (page) pages.push(page)
  }
  return pages
}

export function dedupeFrontend(pages) {
  const seen = new Set()
  const result = []
  for (const page of pages) {
    const key = normalizeRoute(page.route)
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(page)
  }
  return result
}

function extractFrontendRoutes(relPath, content) {
  const text = stripComments(content)
  const imports = collectImports(text)
  const pages = [
    ...extractObjectRoutes(relPath, text, imports),
    ...extractJsxRoutes(relPath, text, imports),
  ]
  return dedupeFrontend(pages)
}

function isRouterFile(relPath) {
  const text = toPosix(relPath).toLowerCase()
  const stem = basename(text)
  if (/(^|\/)(router|routes)\/[^/]+\.(js|ts|mjs|jsx|tsx)$/.test(text)) return true
  if (/^router\.(js|ts|mjs)$/.test(stem) || /^routes\.(js|ts|mjs)$/.test(stem)) return true
  if (/app-routing\.module\.(ts|js)$/.test(text)) return true
  if (/\.routes\.(ts|js|mjs)$/.test(text)) return true
  return false
}

function isControllerFile(relPath) {
  const text = toPosix(relPath).toLowerCase()
  if (/controller\.(java|kt)$/.test(text)) return true
  if (/(^|\/)(controllers|routes)\/[^/]+\.(py|js|ts|mjs)$/.test(text)) return true
  if (/(^|\/)(views|urls)\.py$/.test(text)) return true
  if (/\.controller\.(ts|js|mjs)$/.test(text)) return true
  return false
}

function isPageFile(relPath) {
  const text = toPosix(relPath)
  if (!FRONTEND_PAGE_EXT.test(text)) return false
  const lower = text.toLowerCase()
  if (/(^|\/)(components?|__tests__|tests?)\//.test(lower)) return false
  if (/(^|\/)(views|pages|templates)\//.test(lower)) return true
  if (/^src\/[^/]+\/index\.(vue|tsx|jsx|html|svelte)$/i.test(lower)) return true
  if (/^(src\/)?App\.(vue|tsx|jsx)$/i.test(lower)) return true
  return false
}

function createGuessPage(relPath, content) {
  const route = inferGuessRoute(relPath)
  if (!route || isApiRoute(route) || isWildcardRoute(route)) return null
  const stem = basename(toPosix(relPath)).replace(/\.[^.]+$/, '')
  const friendly = /^index$/i.test(stem) ? null : friendlyOf(stem)
  const controls = extractControls(content)
  return {
    name: extractChineseTitle(content) || (friendly ? friendly.name : '') || guessNameFromPath(relPath),
    route,
    routeSource: 'guess',
    sourceFile: toPosix(relPath),
    kind: 'frontend',
    controls: { buttons: controls.buttons, inputs: controls.inputs },
    apis: controls.apis,
  }
}

function extractControls(content) {
  const buttons = new Set()
  const inputs = new Set()
  const apis = new Set()
  const buttonRe = /<(?:el-button|a-button|van-button|button)[^>]*>([\u4e00-\u9fa5A-Za-z0-9\s]{2,14})<\//g
  for (const match of content.matchAll(buttonRe)) {
    const text = match[1].trim()
    if (text && !text.includes('{')) buttons.add(text)
  }
  const placeholderRe = /placeholder\s*=\s*['"]([^'"]{2,24})['"]/g
  for (const match of content.matchAll(placeholderRe)) inputs.add(match[1].trim())
  const labelRe = /label\s*=\s*['"]([\u4e00-\u9fa5A-Za-z0-9]{2,16})['"]/g
  for (const match of content.matchAll(labelRe)) inputs.add(match[1].trim())
  const apiRe = /['"](\/api\/[A-Za-z0-9/_-]+)['"]/g
  for (const match of content.matchAll(apiRe)) apis.add(match[1].trim())
  return {
    buttons: [...buttons].slice(0, 6),
    inputs: [...inputs].slice(0, 6),
    apis: [...apis].slice(0, 6),
  }
}

/** 判断一个源码文件属于哪类识别来源；返回 'router'、'controller'、'page' 或空字符串。 */
export function classifySourceFile(relPath) {
  const text = toPosix(relPath)
  if (isRouterFile(text)) return 'router'
  if (isControllerFile(text)) return 'controller'
  if (isPageFile(text)) return 'page'
  return ''
}

/**
 * 从文件内容提取候选页面（前端路由配置与页面文件）。
 * 后端控制器由 source-scan.mjs 处理；返回数组不保证去重，去重由 page-scan.mjs 统一处理。
 */
export function extractCandidates(relPath, content) {
  const kind = classifySourceFile(relPath)
  if (kind === 'router') return extractFrontendRoutes(relPath, content)
  if (kind === 'page') {
    const page = createGuessPage(relPath, content)
    return page ? [page] : []
  }
  return []
}
