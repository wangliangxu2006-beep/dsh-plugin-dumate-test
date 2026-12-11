// 出题模式：code=扫源码出题，prd=按需求出题。两套用例落在不同文件，互不覆盖。
// 模式单独存 basis.json，不改 project.json 的既有结构，老项目默认 code。
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { readJson, writeJson } from './json-file.mjs'
import { modeFile } from './mode-paths.mjs'

export const BASIS_MODES = ['code', 'prd']

export function normalizeBasis(raw) {
  const mode = raw && BASIS_MODES.includes(raw.mode) ? raw.mode : 'code'
  return { mode }
}

/** 用例文件名。新布局两套都叫 cases.json，靠 <design>/<mode>/ 目录区分。 */
export function casesFileNameOf(mode) {
  normalizeBasis({ mode })
  return 'cases.json'
}

/** 旧布局下的用例文件名：PRD 老项目是 cases.prd.json。 */
export function legacyCasesNameOf(mode) {
  return normalizeBasis({ mode }).mode === 'prd' ? 'cases.prd.json' : 'cases.json'
}

/** 当前模式下 design 用例文件的绝对路径；各处读用例都走它，避免写死 cases.json。 */
export async function designCasesPathOf(projectId, options = {}) {
  const basis = await readBasis(projectId, options)
  return modeFile(projectId, 'design', 'cases.json', basis.mode)
}

export async function readBasis(projectId, options = {}) {
  const raw = await readJson(projectFile(projectId, 'basis.json'), null, { log: options.log ?? defaultLog })
  return normalizeBasis(raw)
}

export async function saveBasis(projectId, mode, options = {}) {
  const next = normalizeBasis({ mode })
  await writeJson(projectFile(projectId, 'basis.json'), next, { log: options.log ?? defaultLog })
  return next
}

export function basisHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  return {
    'basis.get': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) { return await readBasis(projectId, { log }) },
    },
    'basis.set': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        mode: { type: 'string', min: 1, max: 8 },
      },
      async handler({ projectId, mode }) { return await saveBasis(projectId, mode, { log }) },
    },
  }
}
