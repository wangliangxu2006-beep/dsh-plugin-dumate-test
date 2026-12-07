// 用例模板解析与保存（说明书 6.4 / 附录 B3 / T13）。
// 模板只由 python/case_template.py 解析：文件字节走 stdin，后缀作为参数，不写任何临时文件。
import { rm } from 'node:fs/promises'
import { extname } from 'node:path'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { pythonArgv, run } from '../process.mjs'
import { pythonPath, scriptPath } from '../python/runtime.mjs'
import { readJson, writeJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'

const SCHEMA_VERSION = 2
const SUFFIXES = new Set(['.csv', '.xlsx'])
const TEMPLATE_FILE = 'template.json'
const TEMPLATE_NAME_HEADER = 'X-Zhice-Template-Name'
const DEFAULT_TEMPLATE_NAME = 'template.csv'
const MAX_NAME_LENGTH = 200
const PARSE_TIMEOUT_MS = 60_000

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function badInput(message, hint = '请检查后重试。') {
  return new AppError('BAD_INPUT', message, hint)
}

function projectNotFound() {
  return new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function templateFileOf(projectId) {
  return projectFile(projectId, 'design', TEMPLATE_FILE)
}

function lastLines(text, count = 3) {
  return String(text || '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(-count)
    .join(' / ')
}

function failureDetail(result) {
  if (result.timedOut) return '解析超时'
  return lastLines(result.stderr) || lastLines(result.stdout) || `退出码 ${result.code}`
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength)
  if (value instanceof ArrayBuffer) return Buffer.from(value)
  throw badInput('模板文件内容格式不正确。', '请重新选择文件后上传。')
}

function templateSuffix(fileName) {
  const suffix = extname(String(fileName || '')).toLowerCase()
  if (!SUFFIXES.has(suffix)) {
    throw badInput('模板文件只支持 .csv 或 .xlsx 格式。', '请选择 CSV 或 Excel 文件后重新上传。')
  }
  return suffix
}

function normalizeHeaders(value) {
  if (!Array.isArray(value)) return null
  const headers = value.filter(item => typeof item === 'string').map(item => item.trim()).filter(Boolean)
  return headers.length > 0 ? headers : null
}

function normalizeColumns(value) {
  if (!Array.isArray(value)) return null
  const columns = []
  for (const item of value) {
    if (!isPlainObject(item)) continue
    const header = typeof item.header === 'string' ? item.header.trim() : ''
    if (!header) continue
    const field = typeof item.field === 'string' ? item.field.trim() : ''
    columns.push({ header, field })
  }
  return columns.length > 0 ? columns : null
}

function normalizeUnmapped(value) {
  if (!Array.isArray(value)) return []
  return value.filter(item => typeof item === 'string').map(item => item.trim()).filter(Boolean)
}

/**
 * 解析模板：调用插件内置 python/case_template.py。
 * 返回 { headers, unmapped, columns }；columns 每项为 { header, field }。
 */
export async function parseTemplate(buffer, fileName, options = {}) {
  const suffix = templateSuffix(fileName)
  const data = toBuffer(buffer)
  if (data.length === 0) {
    throw badInput('模板文件是空的。', '请选择包含表头的 CSV 或 Excel 文件后重试。')
  }
  const python = pythonPath({ stateDir: options.stateDir })
  if (!python) {
    throw new AppError(
      'RUNTIME_MISSING',
      '没有找到可用的 Python 解释器。',
      '请到设置页的「运行环境」安装或指定 Python 解释器，然后重试。',
    )
  }
  let result
  try {
    result = await run(python, pythonArgv(scriptPath('case_template.py'), [suffix]), {
      stdin: data,
      timeoutMs: PARSE_TIMEOUT_MS,
    })
  } catch (error) {
    throw new AppError(
      'RUNTIME_MISSING',
      `无法启动 Python 解释器：${describeError(error)}`,
      '请到设置页的「运行环境」检查 Python 解释器后重试。',
    )
  }
  if (result.cancelled) throw badInput('模板解析已取消。', '请重新上传模板文件。')
  if (result.code !== 0) {
    throw badInput(`模板文件解析失败：${failureDetail(result)}`, '请确认首行是表头，且文件格式为 .csv 或 .xlsx。')
  }

  let parsed
  try {
    parsed = JSON.parse(String(result.stdout || '').trim())
  } catch (error) {
    throw badInput(`模板文件解析失败：解析结果不是合法 JSON（${describeError(error)}）。`, '请重新上传模板文件。')
  }
  if (!isPlainObject(parsed)) {
    throw badInput('模板文件解析失败：解析结果格式不正确。', '请重新上传模板文件。')
  }
  const headers = normalizeHeaders(parsed.headers)
  if (!headers) throw badInput('模板文件解析失败：没有读到有效的表头。', '请在首行填写模板表头后重试。')
  const columns = normalizeColumns(parsed.columns)
  if (!columns) throw badInput('模板文件解析失败：没有读到列映射。', '请重新上传模板文件；如果反复出现，请更新插件。')
  return { headers, unmapped: normalizeUnmapped(parsed.unmapped), columns }
}

/** 保存模板到 design/template.json；columns 决定导出时的列顺序。 */
export async function saveTemplate(projectId, template, options = {}) {
  const log = options.log ?? defaultLog
  if (!isPlainObject(template)) throw badInput('缺少要保存的模板。', '请重新上传模板文件。')
  const headers = normalizeHeaders(template.headers)
  if (!headers) throw badInput('模板缺少表头。', '请重新上传模板文件。')
  const columns = normalizeColumns(template.columns)
  if (!columns) throw badInput('模板缺少列映射。', '请重新上传模板文件。')
  const saved = {
    schemaVersion: SCHEMA_VERSION,
    headers,
    unmapped: normalizeUnmapped(template.unmapped),
    columns,
    savedAt: new Date().toISOString(),
  }
  await writeJson(templateFileOf(projectId), saved, { log })
  return saved
}

/** 读取已保存的模板；没有模板时返回 null。 */
export async function readTemplate(projectId, options = {}) {
  const log = options.log ?? defaultLog
  const raw = await readJson(templateFileOf(projectId), null, { log })
  if (!isPlainObject(raw)) return null
  const headers = normalizeHeaders(raw.headers)
  const columns = normalizeColumns(raw.columns)
  if (!headers || !columns) {
    await log.warn('design', `已保存的模板结构不完整，按无模板处理：${templateFileOf(projectId)}`)
    return null
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    headers,
    unmapped: normalizeUnmapped(raw.unmapped),
    columns,
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : '',
  }
}

/** 重置模板：删除 design/template.json。 */
export async function resetTemplate(projectId) {
  await rm(templateFileOf(projectId), { force: true })
}

function decodeFileName(raw) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (!text) return DEFAULT_TEMPLATE_NAME
  let decoded
  try {
    decoded = decodeURIComponent(text)
  } catch (error) {
    throw badInput(`模板文件名不合法：${describeError(error)}`, '请重新选择文件后上传。')
  }
  const name = decoded.trim()
  if (!name) return DEFAULT_TEMPLATE_NAME
  if ([...name].length > MAX_NAME_LENGTH) {
    throw badInput(`模板文件名最多允许 ${MAX_NAME_LENGTH} 个字符。`, '请重命名文件后重新上传。')
  }
  return name
}

/**
 * 模板上传路由（host.mjs 的 /api/dumate-case-template）。
 * 读取 X-Zhice-Template-Name 头与请求体，只解析、不落盘。
 */
export async function handleTemplateRequest(request) {
  if (!request || typeof request.arrayBuffer !== 'function') {
    throw badInput('模板请求格式不正确。', '请从设置页重新上传模板文件。')
  }
  const fileName = decodeFileName(request.headers?.get?.(TEMPLATE_NAME_HEADER))
  let buffer
  try {
    buffer = await request.arrayBuffer()
  } catch (error) {
    throw badInput(`读取模板文件失败：${describeError(error)}`, '请重新选择文件后上传。')
  }
  const parsed = await parseTemplate(buffer, fileName)
  return { ...parsed, fileName }
}

/** design.updateTemplate 的路由处理器；上传解析由 handleTemplateRequest 负责。 */
export function templateHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  return {
    'design.updateTemplate': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        template: { type: 'object', optional: true },
        reset: { type: 'bool', optional: true },
      },
      async handler({ projectId, template, reset }) {
        const project = await getProject(projectId)
        if (!project) throw projectNotFound()
        if (reset === true) {
          await resetTemplate(projectId)
          return null
        }
        if (!isPlainObject(template)) {
          throw badInput('缺少要保存的模板。', '请先上传模板文件，或指定重置模板。')
        }
        return await saveTemplate(projectId, template, { log })
      },
    },
  }
}
