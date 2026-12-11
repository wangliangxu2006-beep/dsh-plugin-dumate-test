// 需求与验收标准（PRD）：落盘到 design/requirements.json，供生成用例时引用。
// 只做存取与规范化，不做语义抽取，解析交给模型与人工确认。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { readJson, writeJson } from '../store/json-file.mjs'
import { currentMode, modeFile } from '../store/mode-paths.mjs'
import { draftRequirements, extractText } from './prd-doc.mjs'

const SCHEMA_VERSION = 1
/** 单项目最多保留的验收标准条数。 */
export const MAX_ACS = 200

function badInput(message, hint) {
  return new AppError('BAD_INPUT', message, hint || '请刷新页面后重试。')
}

function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

// 需求（PRD 与验收标准）按模式分开：源码模式 design/requirements.json，PRD 模式 design/prd/requirements.json。
async function fileOf(projectId) {
  return modeFile(projectId, 'design', 'requirements.json', await currentMode(projectId))
}

/** 规范化需求文件：去空、去重、补编号，勾选默认保留。 */
export function normalizeRequirements(raw) {
  const source = isPlainObject(raw) ? raw : {}
  const list = Array.isArray(source.acs) ? source.acs : []
  const acs = []
  const seen = new Set()
  for (const item of list.slice(0, MAX_ACS)) {
    if (!isPlainObject(item)) continue
    const text = textOf(item.text).slice(0, 500)
    if (!text || seen.has(text)) continue
    seen.add(text)
    acs.push({
      id: textOf(item.id) || 'AC-' + String(acs.length + 1).padStart(2, '0'),
      text,
      checked: item.checked !== false,
    })
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    sourceName: textOf(source.sourceName).slice(0, 200),
    sourceText: typeof source.sourceText === 'string' ? source.sourceText.slice(0, 20000) : '',
    updatedAt: textOf(source.updatedAt),
    acs,
  }
}

export async function readRequirements(projectId, options = {}) {
  const log = options.log ?? defaultLog
  const raw = await readJson(await fileOf(projectId), null, { log })
  return normalizeRequirements(raw)
}

export async function saveRequirements(projectId, input, options = {}) {
  const log = options.log ?? defaultLog
  if (!isPlainObject(input)) throw badInput('缺少需求内容。', '请重新导入或粘贴后再保存。')
  const next = normalizeRequirements({ ...input, updatedAt: new Date().toISOString() })
  await writeJson(await fileOf(projectId), next, { log })
  return next
}

/** 只要勾选且非空的验收标准，供生成用例时引用。 */
export async function checkedAcsOf(projectId, options = {}) {
  const data = await readRequirements(projectId, options)
  return data.acs.filter(item => item.checked === true)
}

export function requirementsHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  return {
    'requirements.get': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        return await readRequirements(projectId, { log })
      },
    },
    // 上传 docx/md/txt 直接出草稿：解析在服务端做，返回后人工确认再 save 落盘。
    'requirements.importDoc': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        fileName: { type: 'string', min: 1, max: 200 },
        contentBase64: { type: 'string', min: 1, max: 12000000 },
      },
      async handler({ projectId, fileName, contentBase64 }) {
        const buffer = Buffer.from(String(contentBase64), 'base64')
        if (buffer.length === 0) throw badInput('文件内容是空的。', '请重新选择文件后重试。')
        if (buffer.length > 8 * 1024 * 1024) throw badInput('文件超过 8MB。', '请拆分需求文档后重试。')
        const text = extractText(buffer, fileName)
        if (!text.trim()) throw badInput('这个文件里没有可读正文。', '请确认文档不是扫描图片，或直接粘贴正文。')
        return draftRequirements(text, fileName)
      },
    },
    'requirements.save': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        sourceName: { type: 'string', max: 200, optional: true },
        sourceText: { type: 'string', max: 20000, optional: true },
        acs: { type: 'array', max: MAX_ACS, item: { type: 'object' }, optional: true },
      },
      async handler({ projectId, sourceName, sourceText, acs }) {
        return await saveRequirements(projectId, { sourceName, sourceText, acs }, { log })
      },
    },
  }
}
