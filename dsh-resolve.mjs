// 插件化后的宿主依赖解析
//
// 插件包自身不携带 node_modules，因此需要从宿主（DeepSeek Harness）解析它的运行时包。
// 解析顺序：
//   1) 标准 node_modules 解析（createRequire(import.meta.url)）——插件作为 npm 包安装时最可靠，
//      Node 会自动向上查找到 dsh 的 node_modules
//   2) DSH_HOME 上溯两级（harness-home → runtime → dsh 安装根）
//   3) 插件包上溯两级 / 四级（本地开发、插件被拷进 dsh 的 node_modules 时命中）
//   4) 当前工作目录
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __tcDir = dirname(fileURLToPath(import.meta.url))

/** 工作区根：插件化后不再指向某个固定仓库，而是宿主的工作目录 */
export function resolveWorkspaceRoot() {
  return String(process.env.DUMATE_WORKSPACE || '').trim() || process.cwd()
}

/** 解析宿主包的入口文件绝对路径 */
export function resolveDshPackagePath(specifier) {
  const attempts = []
  try {
    attempts.push(createRequire(import.meta.url).resolve(specifier))
  } catch {}
  const home = String(process.env.DSH_HOME || '').trim()
  // 显式锚点：允许在「不想设置 DSH_HOME（避免数据目录被重定向）」的场景下
  // 单独指定宿主运行时位置，例如单元测试。
  const anchor = String(process.env.DSH_RESOLVE_ANCHOR || '').trim()
  const anchors = []
  if (anchor) anchors.push(anchor)
  // DSH_HOME 形如 <dsh根>/runtime/harness-home：上溯一级即 <dsh根>/runtime（package.json 所在处）
  if (home) anchors.push(join(home, '..', 'package.json'))
  if (home) anchors.push(join(home, '..', '..', 'package.json'))
  anchors.push(join(__tcDir, '..', '..', '..', 'package.json'))
  anchors.push(join(__tcDir, '..', '..', '..', '..', 'package.json'))
  anchors.push(join(process.cwd(), 'package.json'))
  for (const anchor of anchors) {
    if (!existsSync(anchor)) continue
    try {
      attempts.push(createRequire(pathToFileURL(anchor).href).resolve(specifier))
    } catch {}
  }
  const found = attempts.find(Boolean)
  if (!found) {
    throw new Error(`无法从宿主解析依赖 ${specifier}：请确认插件安装在 dsh 的 node_modules 内，或设置 DSH_HOME 指向 dsh 的 runtime/harness-home。`)
  }
  return found
}

/** 以 ESM 方式导入宿主包 */
export async function importDshPackage(specifier) {
  return await import(pathToFileURL(resolveDshPackagePath(specifier)).href)
}
