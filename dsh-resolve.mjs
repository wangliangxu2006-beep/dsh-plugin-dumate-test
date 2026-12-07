// 插件化后的宿主依赖解析
//
// 插件包自身不携带 node_modules，因此需要从宿主（DeepSeek Harness）的安装位置解析运行时包。
// 解析顺序：
//   1) 标准 node_modules 解析（createRequire(import.meta.url)）——插件作为 npm 包安装时最可靠
//   2) DSH_HOME 上溯两级（宿主数据目录 → 运行时目录 → dsh 安装根）
//   3) 插件包上溯两级 / 四级（本地开发、插件被拷进 dsh 的 node_modules 时命中）
//   4) DSH_RESOLVE_ANCHOR 显式锚点（测试或特殊部署时使用）
// 不再使用启动目录（当前工作目录）作为锚点，避免把工作区误当成插件或宿主的一部分。
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const pluginDir = dirname(fileURLToPath(import.meta.url))

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

/** 解析宿主包的入口文件绝对路径 */
export function resolveDshPackagePath(specifier) {
  const failures = []
  const attempts = []

  try {
    attempts.push(createRequire(import.meta.url).resolve(specifier))
  } catch (error) {
    failures.push(`从插件模块解析失败：${describeError(error)}`)
  }

  const home = String(process.env.DSH_HOME || '').trim()
  // 显式锚点：允许在「不想设置 DSH_HOME（避免数据目录被重定向）」的场景下
  // 单独指定宿主运行时位置，例如单元测试。
  const anchor = String(process.env.DSH_RESOLVE_ANCHOR || '').trim()
  const anchors = []
  if (anchor) anchors.push(anchor)
  // DSH_HOME 形如 <dsh根>/runtime/<宿主数据目录>：上溯一级即 <dsh根>/runtime（package.json 所在处）
  if (home) anchors.push(join(home, '..', 'package.json'))
  if (home) anchors.push(join(home, '..', '..', 'package.json'))
  anchors.push(join(pluginDir, '..', '..', '..', 'package.json'))
  anchors.push(join(pluginDir, '..', '..', '..', '..', 'package.json'))

  for (const anchorPath of anchors) {
    if (!existsSync(anchorPath)) continue
    try {
      attempts.push(createRequire(pathToFileURL(anchorPath).href).resolve(specifier))
    } catch (error) {
      failures.push(`从锚点 ${anchorPath} 解析失败：${describeError(error)}`)
    }
  }

  const found = attempts.find(Boolean)
  if (!found) {
    const detail = failures.length > 0 ? `\n已尝试的位置：\n${failures.join('\n')}` : ''
    throw new Error(
      `无法从宿主解析依赖 ${specifier}。请确认插件安装在 dsh 的 node_modules 内，或设置 DSH_HOME 指向 dsh 的运行时目录。${detail}`,
    )
  }
  return found
}

/** 以 ESM 方式导入宿主包 */
export async function importDshPackage(specifier) {
  return await import(pathToFileURL(resolveDshPackagePath(specifier)).href)
}
