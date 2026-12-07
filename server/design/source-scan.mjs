// 后端视图控制器与技术栈识别（说明书 T11）。
// 为保证每个后端 .mjs 不超过 600 行（R7），从页面扫描模块拆出。
import { readFile, stat } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'

import { log as defaultLog } from '../log.mjs'
import {
  combineRoute,
  dedupeFrontend,
  extractChineseTitle,
  isApiRoute,
  isWildcardRoute,
  normalizeRoute,
  toPosix,
  translateSlug,
} from './router-scan.mjs'

const SPRING_MAPPING = /@(?:Get|Post|Put|Delete|Patch|Request)Mapping\s*(?:\(\s*(?:value\s*=\s*)?["']([^"']+)["'])?/
const SPRING_CLASS_MAPPING = /@RequestMapping\s*\(\s*(?:value\s*=\s*)?["']([^"']+)["']/

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function isMissing(error) {
  return Boolean(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR')
}

// Spring 的方法级路径通常相对类级路径（@RequestMapping("/orders") + @GetMapping("/list")）。
function combineSpringRoute(classRoute, methodRoute) {
  const base = normalizeRoute(classRoute)
  const method = String(methodRoute || '').trim()
  if (!method) return base
  if (!base) return normalizeRoute(method)
  const normalizedMethod = normalizeRoute(method)
  if (normalizedMethod === base || normalizedMethod.startsWith(`${base}/`)) return normalizedMethod
  return combineRoute(base, method.replace(/^\/+/, ''))
}

function nameFromView(view) {
  const clean = String(view || '').replace(/\.(html|htm|jsp|ftl|vue)$/i, '')
  const segments = clean.split('/').filter(Boolean)
  const translated = translateSlug(segments.join(' '))
  return translated || translateSlug(segments[segments.length - 1]) || segments[segments.length - 1] || '页面'
}

function backendCandidate(relPath, route, view, content) {
  const normalized = normalizeRoute(route)
  if (!normalized || normalized === '/' || isApiRoute(normalized) || isWildcardRoute(normalized)) return null
  return {
    name: extractChineseTitle(content) || (view ? nameFromView(view) : normalized),
    route: normalized,
    routeSource: 'controller',
    sourceFile: toPosix(relPath),
    kind: 'backend',
    controls: { buttons: [], inputs: [] },
    apis: [],
  }
}

function extractSpringPages(relPath, content) {
  // 旧逻辑：@RestController / @ResponseBody 是纯接口类，不当作页面来源。
  if (/@RestController\b|@ResponseBody\b/.test(content)) return []
  const hasMapping = SPRING_MAPPING.test(content) || SPRING_CLASS_MAPPING.test(content)
  if (!hasMapping) return []
  const classMatch = content.match(SPRING_CLASS_MAPPING)
  const classRoute = classMatch ? classMatch[1].trim() : ''
  const lines = content.split(/\r?\n/)
  const mappings = []
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(SPRING_MAPPING)
    if (!match) continue
    let view = ''
    for (let next = index + 1; next < Math.min(lines.length, index + 10); next += 1) {
      if (SPRING_MAPPING.test(lines[next])) break
      const returnMatch = lines[next].match(/\breturn\s+["']([A-Za-z0-9_\-./:]{1,80})["']\s*;/)
        || lines[next].match(/new\s+ModelAndView\s*\(\s*["']([A-Za-z0-9_\-./:]{1,80})["']/)
      if (returnMatch) {
        view = returnMatch[1]
        break
      }
    }
    if (!view || view.includes('redirect:')) continue
    mappings.push({ route: combineSpringRoute(classRoute, match[1] || ''), view })
  }
  if (mappings.length === 0) return []
  const pages = []
  for (const mapping of mappings) {
    const page = backendCandidate(relPath, mapping.route, mapping.view, content)
    if (page) pages.push(page)
  }
  return dedupeFrontend(pages)
}

function extractPythonPages(relPath, content) {
  if (!/\brender(?:_template)?\s*\(/.test(content)) return []
  const lines = content.split(/\r?\n/)
  const decoratorRe = /@\s*[\w.]+\s*\.\s*(?:route|get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/
  const pages = []
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(decoratorRe)
    if (!match) continue
    let view = ''
    for (let next = index + 1; next < Math.min(lines.length, index + 60); next += 1) {
      if (next > index + 1 && decoratorRe.test(lines[next])) break
      const viewMatch = lines[next].match(/\brender(?:_template)?\s*\([^)]*?['"]([^'"]+)['"]/)
      if (viewMatch) {
        view = viewMatch[1]
        break
      }
    }
    if (!view) continue
    const page = backendCandidate(relPath, match[1], view, content)
    if (page) pages.push(page)
  }
  if (pages.length === 0) {
    const viewMatch = content.match(/\brender(?:_template)?\s*\([^)]*?['"]([^'"]+)['"]/)
    if (viewMatch) {
      const view = viewMatch[1]
      const route = normalizeRoute(view.replace(/\.(html|htm|jsp|ftl)$/i, ''))
      const page = backendCandidate(relPath, route, view, content)
      if (page) pages.push(page)
    }
  }
  return dedupeFrontend(pages)
}

function hasNodeView(content) {
  return /\bres\.(?:render|sendFile)\s*\(|\bres\.send\s*\(\s*['"`][^'"`]*<\w+/.test(content)
}

function extractNodePages(relPath, content) {
  if (!hasNodeView(content)) return []
  const routeRe = /(?:router|app)\.(?:get|post|put|patch|delete|all)\s*\(\s*['"]([^'"]+)['"]/g
  const matches = [...content.matchAll(routeRe)]
  const pages = []
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index]
    const start = match.index + match[0].length
    const end = index + 1 < matches.length ? matches[index + 1].index : content.length
    const body = content.slice(start, end)
    if (!hasNodeView(body)) continue
    const viewMatch = body.match(/\bres\.render\s*\(\s*['"]([^'"]+)['"]/)
      || body.match(/\bres\.sendFile\s*\([^,)]*['"]([^'"]+\.html?)['"]/)
    const page = backendCandidate(relPath, match[1], viewMatch ? viewMatch[1] : '', content)
    if (page) pages.push(page)
  }
  if (pages.length === 0) {
    const viewMatch = content.match(/\bres\.render\s*\(\s*['"]([^'"]+)['"]/)
      || content.match(/\bres\.sendFile\s*\([^,)]*['"]([^'"]+\.html?)['"]/)
    if (viewMatch) {
      const view = viewMatch[1]
      const route = normalizeRoute(view.replace(/\.(html|htm|jsp|ftl)$/i, ''))
      const page = backendCandidate(relPath, route, view, content)
      if (page) pages.push(page)
    }
  }
  return dedupeFrontend(pages)
}

/** 从后端控制器文件提取视图页面候选；纯 REST 控制器返回空数组。 */
export function extractControllerCandidates(relPath, content) {
  const extension = extname(toPosix(relPath)).toLowerCase()
  if (extension === '.java' || extension === '.kt') return extractSpringPages(relPath, content)
  if (extension === '.py') return extractPythonPages(relPath, content)
  if (/\.(js|ts|mjs)$/.test(extension)) return extractNodePages(relPath, content)
  return []
}

async function readTextIfExists(file) {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if (isMissing(error)) return null
    await defaultLog.warn('design', `读取文件失败：${file}`, { error: describeError(error) })
    return null
  }
}

function addDependencies(frameworks, dependencies) {
  const deps = dependencies && typeof dependencies === 'object' ? dependencies : {}
  if (deps.vue) frameworks.add('Vue')
  if (deps.react) frameworks.add('React')
  if (deps['@angular/core']) frameworks.add('Angular')
  if (deps.express) frameworks.add('Express')
  if (deps['@nestjs/core']) frameworks.add('NestJS')
  if (deps.next) frameworks.add('Next.js')
  if (deps.nuxt) frameworks.add('Nuxt')
  if (deps.svelte) frameworks.add('Svelte')
  if (deps.vite) frameworks.add('Vite')
}

async function inspectManifests(root, languages, frameworks) {
  const packageText = await readTextIfExists(join(root, 'package.json'))
  if (packageText !== null) {
    languages.add('JavaScript')
    let packageJson = null
    try {
      packageJson = JSON.parse(packageText)
    } catch (error) {
      await defaultLog.warn('design', `package.json 不是合法 JSON：${root}`, { error: describeError(error) })
    }
    if (packageJson && typeof packageJson === 'object') {
      addDependencies(frameworks, packageJson.dependencies)
      addDependencies(frameworks, packageJson.devDependencies)
      addDependencies(frameworks, packageJson.peerDependencies)
    }
  }
  if (await readTextIfExists(join(root, 'tsconfig.json')) !== null) languages.add('TypeScript')

  const pom = await readTextIfExists(join(root, 'pom.xml'))
  if (pom !== null) {
    languages.add('Java')
    if (/spring-boot/i.test(pom)) frameworks.add('Spring Boot')
  }
  for (const file of ['build.gradle', 'build.gradle.kts']) {
    const gradle = await readTextIfExists(join(root, file))
    if (gradle === null) continue
    languages.add('Java')
    if (/spring-boot/i.test(gradle)) frameworks.add('Spring Boot')
  }

  let hasPython = false
  for (const file of ['requirements.txt', 'pyproject.toml', 'Pipfile']) {
    const text = await readTextIfExists(join(root, file))
    if (text === null) continue
    hasPython = true
    if (/django/i.test(text)) frameworks.add('Django')
    if (/flask/i.test(text)) frameworks.add('Flask')
    if (/fastapi/i.test(text)) frameworks.add('FastAPI')
  }
  if (hasPython) languages.add('Python')
  if (await readTextIfExists(join(root, 'go.mod')) !== null) languages.add('Go')
  if (await readTextIfExists(join(root, 'Cargo.toml')) !== null) languages.add('Rust')
  if (await readTextIfExists(join(root, 'composer.json')) !== null) languages.add('PHP')

  for (const file of ['vite.config.ts', 'vite.config.js', 'vite.config.mjs']) {
    if (await readTextIfExists(join(root, file)) !== null) frameworks.add('Vite')
  }
  if (await readTextIfExists(join(root, 'angular.json')) !== null) frameworks.add('Angular')
  for (const file of ['next.config.js', 'next.config.mjs', 'next.config.ts']) {
    if (await readTextIfExists(join(root, file)) !== null) frameworks.add('Next.js')
  }
  for (const file of ['nuxt.config.ts', 'nuxt.config.js']) {
    if (await readTextIfExists(join(root, file)) !== null) frameworks.add('Nuxt')
  }
}

/** 识别技术栈；返回 { languages, frameworks }，只读项目根目录与常见前后端子目录。 */
export async function detectTechStack(sourceDir) {
  const root = resolve(String(sourceDir || '.'))
  const roots = [root]
  for (const sub of ['frontend', 'web', 'client', 'backend', 'server']) {
    const dir = join(root, sub)
    try {
      const info = await stat(dir)
      if (info.isDirectory()) roots.push(dir)
    } catch (error) {
      if (isMissing(error)) continue
      await defaultLog.warn('design', `读取技术栈目录失败：${dir}`, { error: describeError(error) })
    }
  }
  const languages = new Set()
  const frameworks = new Set()
  for (const dir of roots) await inspectManifests(dir, languages, frameworks)
  return { languages: [...languages], frameworks: [...frameworks] }
}
