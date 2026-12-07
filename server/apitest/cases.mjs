// 接口用例（说明书 5.2 / 5.3 / T16）。
// 每个接口生成 1 条用例：路径参数默认填 1，写请求默认请求体为 {}；只使用 Node 内置模块（R1）。
import { createHash } from 'node:crypto'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { readJson, updateJson, writeJson } from '../store/json-file.mjs'

/** 接口用例文件版本号 */
export const CASES_SCHEMA_VERSION = 2

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const UPDATABLE_KEYS = new Set(['pathParams', 'body'])

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function badInput(message, hint) {
  return new AppError('BAD_INPUT', message, hint)
}

function shortHash(text) {
  return createHash('sha1').update(String(text)).digest('hex').slice(0, 8)
}

function casesPath(projectId) {
  return projectFile(projectId, 'apitest', 'cases.json')
}

function normalizePathParams(raw) {
  if (!isPlainObject(raw)) throw badInput('路径参数必须是对象。', '请按“参数名: 取值”的形式填写。')
  const params = {}
  for (const [name, value] of Object.entries(raw)) {
    if (!name) throw badInput('路径参数名不能为空。', '请检查接口路径后重试。')
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw badInput(`路径参数 ${name} 必须是字符串或数字。`, '请重新填写该路径参数。')
    }
    const text = String(value)
    if (text.length > 1000) throw badInput(`路径参数 ${name} 最多允许 1000 个字符。`, '请缩短后重试。')
    params[name] = text
  }
  return params
}

function normalizeBody(value) {
  if (value === undefined) return null
  return structuredClone(value)
}

function normalizeCase(raw) {
  const source = isPlainObject(raw) ? raw : {}
  return {
    id: typeof source.id === 'string' ? source.id : '',
    endpointId: typeof source.endpointId === 'string' ? source.endpointId : '',
    method: typeof source.method === 'string' ? source.method.toUpperCase() : '',
    path: typeof source.path === 'string' ? source.path : '',
    pathParams: isPlainObject(source.pathParams) ? normalizePathParams(source.pathParams) : {},
    body: 'body' in source ? source.body : null,
    headers: isPlainObject(source.headers) ? { ...source.headers } : {},
  }
}

/** 把任意输入归一为 { schemaVersion: 2, cases: [...] }，不凭空生成用例。 */
function normalizeCasesFile(raw) {
  const source = isPlainObject(raw) ? raw : {}
  return {
    schemaVersion: CASES_SCHEMA_VERSION,
    cases: Array.isArray(source.cases) ? source.cases.map(normalizeCase) : [],
  }
}

function uniqueCaseId(endpoint, used) {
  const seed = `${endpoint.id || ''}|${endpoint.method || ''}|${endpoint.path || ''}`
  let id = `ac_${shortHash(seed)}`
  let suffix = 1
  while (used.has(id)) {
    id = `ac_${shortHash(`${seed}|${suffix}`)}`
    suffix += 1
  }
  used.add(id)
  return id
}

/**
 * 按接口列表生成接口用例。每个接口一条，路径参数默认填 1，写请求默认请求体为 {}。
 * 返回 { schemaVersion: 2, cases: [...] }。
 */
export function buildEndpointCases(endpoints) {
  const list = Array.isArray(endpoints) ? endpoints : []
  const used = new Set()
  const cases = []
  for (const endpoint of list) {
    if (!endpoint || typeof endpoint !== 'object') continue
    const method = typeof endpoint.method === 'string' ? endpoint.method.toUpperCase() : ''
    const path = typeof endpoint.path === 'string' ? endpoint.path : ''
    if (!method || !path) continue
    const pathParams = {}
    for (const name of Array.isArray(endpoint.pathParams) ? endpoint.pathParams : []) {
      if (typeof name === 'string' && name && !(name in pathParams)) pathParams[name] = '1'
    }
    cases.push({
      id: uniqueCaseId(endpoint, used),
      endpointId: typeof endpoint.id === 'string' ? endpoint.id : '',
      method,
      path,
      pathParams,
      body: WRITE_METHODS.has(method) ? {} : null,
      headers: {},
    })
  }
  return { schemaVersion: CASES_SCHEMA_VERSION, cases }
}

/** 读取项目的接口用例文件；文件不存在或损坏时返回空清单。 */
export async function readEndpointCases(projectId, options = {}) {
  const raw = await readJson(casesPath(projectId), null, { log: options.log ?? defaultLog })
  return normalizeCasesFile(raw)
}

/** 覆盖写入接口用例文件，返回实际写入的归一化内容。 */
export async function saveEndpointCases(projectId, casesFile, options = {}) {
  const normalized = normalizeCasesFile(casesFile)
  await writeJson(casesPath(projectId), normalized, { log: options.log ?? defaultLog })
  return normalized
}

/**
 * 修改一条接口用例的路径参数或请求体，返回修改后的用例。
 * 只允许 pathParams 与 body 两个字段；用例不存在时抛 NOT_FOUND。
 */
export async function updateEndpointCase(projectId, caseId, patch, options = {}) {
  if (typeof caseId !== 'string' || !caseId.trim()) {
    throw badInput('缺少接口用例编号。', '请刷新接口用例列表后重试。')
  }
  if (!isPlainObject(patch) || Object.keys(patch).length === 0) {
    throw badInput('缺少要修改的接口用例内容。', '请刷新接口用例列表后重试。')
  }
  for (const key of Object.keys(patch)) {
    if (!UPDATABLE_KEYS.has(key)) {
      throw badInput(`字段 ${key} 不允许修改。`, '接口用例目前只支持修改路径参数与请求体。')
    }
  }
  const log = options.log ?? defaultLog
  const targetId = caseId.trim()
  let updated = null
  await updateJson(casesPath(projectId), null, current => {
    const casesFile = normalizeCasesFile(current)
    const index = casesFile.cases.findIndex(item => item.id === targetId)
    if (index < 0) {
      throw new AppError('NOT_FOUND', '接口用例不存在。', '请重新扫描接口后再修改。')
    }
    const target = casesFile.cases[index]
    if ('pathParams' in patch) target.pathParams = normalizePathParams(patch.pathParams)
    if ('body' in patch) target.body = normalizeBody(patch.body)
    casesFile.cases[index] = target
    updated = target
    return casesFile
  }, { log })
  return updated
}
