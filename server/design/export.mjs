// 用例 CSV 导出（说明书 6.5 / T13）。
// 有自定义模板时按模板列顺序输出；否则使用默认列。文件以 UTF-8 BOM 开头，字段按 RFC 4180 转义。
import { readJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'
import { projectFile } from '../paths.mjs'
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { readCases } from './cases.mjs'
import { readTemplate } from './template.mjs'

/** 默认导出列（说明书 T13 第 4 条）。 */
export const DEFAULT_COLUMNS = Object.freeze([
  ['用例编号', 'id'],
  ['页面', 'pageName'],
  ['标题', 'title'],
  ['优先级', 'priority'],
  ['类别', 'category'],
  ['前置条件', 'precondition'],
  ['操作步骤', 'steps'],
  ['预期结果', 'expected'],
])

const BOM = '\uFEFF'
const NEWLINE = '\r\n'
const MAX_FILE_NAME_LENGTH = 60

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function lineItems(value) {
  if (Array.isArray(value)) {
    return value.filter(item => typeof item === 'string').map(item => item.trim()).filter(Boolean)
  }
  if (typeof value !== 'string' || !value.trim()) return []
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:\d{1,2}\s*[.、)．]|（\d{1,2}）|\(\d{1,2}\))\s*/, '').trim())
    .filter(Boolean)
}

/** 步骤 / 预期结果加 1. 2. 3. 编号，用换行连接。 */
export function numberLines(value) {
  return lineItems(value).map((item, index) => `${index + 1}. ${item}`).join('\n')
}

function pageInfo(pages) {
  const list = Array.isArray(pages) ? pages : (Array.isArray(pages?.pages) ? pages.pages : [])
  const byId = new Map()
  for (const page of list) {
    if (!isPlainObject(page) || typeof page.id !== 'string') continue
    byId.set(page.id, {
      name: typeof page.name === 'string' ? page.name : '',
      route: typeof page.route === 'string' ? page.route : '',
    })
  }
  return byId
}

function fieldValue(field, item, context) {
  const page = context.pages.get(item.pageId ?? '') || { name: '', route: '' }
  switch (field) {
    case 'number':
      return String(context.index + 1)
    case 'id':
      return item.id ?? ''
    case 'pageId':
      return item.pageId ?? ''
    case 'pageName':
    case 'page':
      return page.name
    case 'path':
      return page.route
    case 'title':
      return item.title ?? ''
    case 'priority':
      return item.priority ?? ''
    case 'category':
    case 'case_type':
      return item.category ?? ''
    case 'precondition':
    case 'preconditions':
      return item.precondition ?? ''
    case 'steps':
      return numberLines(item.steps)
    case 'expected':
      return numberLines(item.expected)
    case 'negative':
      return item.negative === true ? '是' : '否'
    case 'included':
      return item.included === false ? '否' : '是'
    default:
      // 模板里的表头无法映射到用例字段时保留表头，值留空，不编造内容。
      return ''
  }
}

function columnsOf(template) {
  const source = Array.isArray(template?.columns) ? template.columns : []
  const columns = source
    .filter(item => isPlainObject(item) && typeof item.header === 'string' && item.header.trim())
    .map(item => ({ header: item.header.trim(), field: typeof item.field === 'string' ? item.field.trim() : '' }))
  if (columns.length > 0) return columns
  return DEFAULT_COLUMNS.map(([header, field]) => ({ header, field }))
}

/** RFC 4180：含逗号、双引号、回车或换行时用双引号包裹，内部双引号写成两个。 */
export function escapeCsvField(value) {
  const text = value === undefined || value === null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/**
 * 生成用例 CSV。included=false 的用例同样导出（导出是交付物，不按评审范围筛选）。
 * 返回的字符串以 UTF-8 BOM 开头，行尾为 CRLF。
 */
export function buildCasesCsv({ pages, casesFile, template } = {}) {
  const columns = columnsOf(template)
  const source = Array.isArray(casesFile?.cases) ? casesFile.cases : []
  const cases = source.filter(isPlainObject)
  const pageMap = pageInfo(pages)
  const lines = [columns.map(column => escapeCsvField(column.header)).join(',')]
  cases.forEach((item, index) => {
    const context = { pages: pageMap, index }
    lines.push(columns.map(column => escapeCsvField(fieldValue(column.field, item, context))).join(','))
  })
  return `${BOM}${lines.join(NEWLINE)}${NEWLINE}`
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

function dateStamp(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function safeFileName(value) {
  const text = String(value || '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
  return [...text].slice(0, MAX_FILE_NAME_LENGTH).join('') || '项目'
}

/**
 * 读取项目、页面、用例与模板，生成下载用的 CSV。
 * 返回 { fileName, contentType, body: Buffer }。
 */
export async function casesDownload(projectId, options = {}) {
  const log = options.log ?? defaultLog
  const project = await getProject(projectId)
  if (!project) throw new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
  const pagesFile = await readJson(projectFile(projectId, 'design', 'pages.json'), null, { log })
  const casesFile = await readCases(projectId, { log })
  const template = await readTemplate(projectId, { log })
  const body = Buffer.from(buildCasesCsv({ project, pages: pagesFile, casesFile, template }), 'utf8')
  return {
    fileName: `${safeFileName(project.name)}-用例-${dateStamp()}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body,
  }
}
