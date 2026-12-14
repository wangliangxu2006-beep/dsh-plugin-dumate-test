// Tool 注册表与调用分发：名称/类型/枚举校验，异常统一翻译成 MCP 的 isError 结果。
import { TOOL_DEFINITIONS, TOOL_NAMES } from './definitions.mjs'
import {
  buildReportTool,
  getProjectSummaryTool,
  listCasesTool,
  listProjectsTool,
  probeDomTool,
  runReviewTool,
  scanAndRunApisTool,
  scanPagesTool,
} from './handlers.mjs'
import { pushGiteeTool } from './push.mjs'
import { AppError } from '../server/errors.mjs'
import { stderrLine, toolError, toolResult } from './support.mjs'

/** 工具名 → 实现函数。 */
const HANDLERS = new Map([
  ['zhice_list_projects', listProjectsTool],
  ['zhice_get_project_summary', getProjectSummaryTool],
  ['zhice_scan_pages', scanPagesTool],
  ['zhice_probe_dom', probeDomTool],
  ['zhice_list_cases', listCasesTool],
  ['zhice_run_review', runReviewTool],
  ['zhice_scan_and_run_apis', scanAndRunApisTool],
  ['zhice_build_report', buildReportTool],
  ['zhice_push_gitee', pushGiteeTool],
])

/** tools/list 的返回体。 */
export const TOOLS = TOOL_DEFINITIONS.map(item => ({
  name: item.name,
  description: item.description,
  inputSchema: item.inputSchema,
}))

const TYPE_LABEL = {
  string: '字符串',
  boolean: '布尔值',
  number: '数字',
  integer: '整数',
  array: '数组',
  object: '对象',
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function badInput(message, hint) {
  return new AppError('BAD_INPUT', message, hint || '请按工具说明修正参数后重试。')
}

function unknownFieldsOf(args, schema) {
  const allowed = schema && schema.properties && typeof schema.properties === 'object'
    ? new Set(Object.keys(schema.properties))
    : new Set()
  return Object.keys(args && typeof args === 'object' ? args : {}).filter(key => !allowed.has(key))
}

function assertTypeOk(key, value, prop) {
  const expected = textOf(prop?.type)
  if (!expected) return
  const ok = expected === 'array'
    ? Array.isArray(value)
    : expected === 'object'
      ? Boolean(value) && typeof value === 'object' && !Array.isArray(value)
      : typeof value === expected
  if (!ok) {
    throw badInput('参数 ' + key + ' 必须是' + (TYPE_LABEL[expected] || expected) + '。')
  }
}

function assertStringRules(key, value, prop) {
  const size = [...value].length
  if (Number.isFinite(prop.minLength) && size < prop.minLength) {
    throw badInput('参数 ' + key + ' 至少需要 ' + prop.minLength + ' 个字符。')
  }
  if (Number.isFinite(prop.maxLength) && size > prop.maxLength) {
    throw badInput('参数 ' + key + ' 最多允许 ' + prop.maxLength + ' 个字符。')
  }
  if (typeof prop.pattern === 'string') {
    let pattern = null
    try {
      pattern = new RegExp(prop.pattern)
    } catch (error) {
      pattern = null
    }
    if (pattern && !pattern.test(value)) {
      throw badInput('参数 ' + key + ' 的格式不正确。')
    }
  }
  if (Array.isArray(prop.enum) && prop.enum.length > 0 && !prop.enum.includes(value)) {
    throw badInput('参数 ' + key + ' 只能是 ' + prop.enum.join('、') + '。')
  }
}

function assertArrayRules(key, value, prop) {
  if (Number.isFinite(prop.minItems) && value.length < prop.minItems) {
    throw badInput('参数 ' + key + ' 至少需要 ' + prop.minItems + ' 项。')
  }
  if (Number.isFinite(prop.maxItems) && value.length > prop.maxItems) {
    throw badInput('参数 ' + key + ' 一次最多 ' + prop.maxItems + ' 项。')
  }
  const itemType = textOf(prop.items?.type)
  if (!itemType) return
  for (const item of value) {
    const ok = itemType === 'object'
      ? Boolean(item) && typeof item === 'object' && !Array.isArray(item)
      : typeof item === itemType
    if (!ok) {
      throw badInput('参数 ' + key + ' 的元素必须是' + (TYPE_LABEL[itemType] || itemType) + '。')
    }
  }
}

/** 按 inputSchema 做最小但严格的校验：必填、类型、枚举、长度、数组元素类型。 */
export function validateInput(args, schema) {
  const properties = schema?.properties && typeof schema.properties === 'object' ? schema.properties : {}
  for (const key of Array.isArray(schema?.required) ? schema.required : []) {
    const value = args[key]
    if (value === undefined || value === null || value === '') {
      throw badInput('缺少必填参数 ' + key + '。')
    }
  }
  for (const [key, prop] of Object.entries(properties)) {
    if (!(key in args) || args[key] === undefined) continue
    const value = args[key]
    assertTypeOk(key, value, prop)
    if (typeof value === 'string') assertStringRules(key, value, prop)
    if (Array.isArray(value)) assertArrayRules(key, value, prop)
  }
}

/**
 * 调用一个工具。
 * 任何异常都在这里转成 { isError: true } 的中文错误结果，绝不向上抛，
 * 保证 MCP 进程与后续请求不受影响。
 */
export async function callTool(name, args) {
  const key = typeof name === 'string' ? name.trim() : ''
  const handler = HANDLERS.get(key)
  const definition = TOOL_DEFINITIONS.find(item => item.name === key)
  if (!handler || !definition) {
    return toolError(badInput(
      '未知的工具：' + (key || '（空）') + '。',
      '可用工具：' + TOOL_NAMES.join('、') + '。',
    ))
  }
  const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {}
  const unknown = unknownFieldsOf(input, definition.inputSchema)
  if (unknown.length > 0) {
    return toolError(badInput(
      '参数 ' + unknown.join('、') + ' 不是 ' + key + ' 支持的字段。',
      '请按工具描述的 inputSchema 传参。',
    ))
  }
  const started = Date.now()
  stderrLine('tool', '调用 ' + key)
  try {
    validateInput(input, definition.inputSchema)
    const payload = await handler(input)
    stderrLine('tool', '完成 ' + key + '（' + (Date.now() - started) + ' ms）')
    return toolResult(payload)
  } catch (error) {
    stderrLine('tool', '失败 ' + key + '：' + (error instanceof Error ? error.message : String(error)))
    return toolError(error)
  }
}

export { TOOL_NAMES }
