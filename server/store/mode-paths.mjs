// 按出题模式隔离数据目录（code=源码出题，prd=PRD 出题）。
// 规则：业务数据（页面/用例/需求/步骤/运行/报告）各存一份，互不可见；
// 项目配置（project.json）与模式开关（basis.json）仍是项目级共用。
// 兼容：读取时新路径优先，找不到再回退到旧布局（不走模式目录的老项目）。
import { existsSync } from 'node:fs'
import { projectFile } from '../paths.mjs'
import { readJson } from './json-file.mjs'

export const MODE_AREAS = Object.freeze(['design', 'review', 'reports'])

/** 规范化模式名：除 prd 以外都按 code 处理（与 basis.mjs 保持一致）。 */
export function modeNameOf(mode) {
  return mode === 'prd' ? 'prd' : 'code'
}

/** 直接读 basis.json 取当前模式，避免与 basis.mjs 互相 import 成环。 */
export async function currentMode(projectId, log) {
  const raw = await readJson(projectFile(projectId, 'basis.json'), null, { log })
  return modeNameOf(raw && raw.mode)
}

/**
 * 分流规则（刻意不对称，换取零迁移）：
 * - code 模式沿用原路径（design/pages.json、review/steps.json、review/runs/、reports/）；
 * - prd  模式放进 <area>/prd/ 子目录，物理上碰不到 code 的文件。
 * 老项目与老测试完全不受影响，PRD 数据从第一天起就是独立的。
 */
export function modeFile(projectId, area, name, mode) {
  return modeNameOf(mode) === 'prd' ? projectFile(projectId, area, 'prd', name) : projectFile(projectId, area, name)
}

/** 旧布局路径（兼容读取用）。 */
export function legacyFile(projectId, area, name) {
  return projectFile(projectId, area, name)
}

export function modeDir(projectId, area, mode) {
  return modeNameOf(mode) === 'prd' ? projectFile(projectId, area, 'prd') : projectFile(projectId, area)
}

/**
 * 读一个按模式分流的 JSON：新路径 → 旧路径 → fallback。
 * 返回 { data, legacy }，legacy=true 表示这次命中的是老布局。
 */
export async function readModeJson(projectId, area, name, mode, fallback = null, options = {}) {
  const log = options.log
  // 旧布局里 PRD 用例叫 cases.prd.json，其余与新版同名，所以允许单独指定旧文件名。
  const legacyName = options.legacyName || name
  const next = modeFile(projectId, area, name, mode)
  if (existsSync(next)) return { data: await readJson(next, fallback, { log }), legacy: false }
  const legacy = legacyFile(projectId, area, legacyName)
  if (existsSync(legacy)) return { data: await readJson(legacy, fallback, { log }), legacy: true }
  return { data: fallback, legacy: false }
}

/** 与 readModeJson 相同，但读不到时返回 null（给“可选读取”用）。 */
export async function readModeJsonOptional(projectId, area, name, mode, options = {}) {
  const result = await readModeJson(projectId, area, name, mode, null, options)
  return result.data
}

/** 报告根目录：code 用 reports/，prd 用 reports/prd/。 */
export async function reportsDirOf(projectId) {
  const mode = await currentMode(projectId)
  return modeDir(projectId, 'reports', mode)
}

/** 找某份报告的目录：当前模式优先，找不到再回退旧位置（兼容老报告）。 */
export async function reportDirOf(projectId, reportId) {
  const next = modeFile(projectId, 'reports', reportId, await currentMode(projectId))
  if (existsSync(next)) return next
  const legacy = legacyFile(projectId, 'reports', reportId)
  return existsSync(legacy) ? legacy : next
}

/** 目录是否存在（runs/、reports/ 这类按目录存放的用它）。 */
export function modeDirExists(projectId, area, mode) {
  return existsSync(modeDir(projectId, area, mode))
}
