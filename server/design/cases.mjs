// 用例编辑与定稿（说明书 5.3.4 / 6.4 / T13）。
// 版本规则：一次调用里的所有有效操作只让 version 加 1；删除用例不会回收编号。
// 定稿把 confirmedVersion 写回 cases.json，并把确认时间记录到 project.json 的 design 阶段。
import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectFile } from '../paths.mjs'
import { readJson, updateJson } from '../store/json-file.mjs'
import { casesFileNameOf, readBasis } from '../store/basis.mjs'
import { withPageIds } from '../review/case-pages.mjs'
import { getProject } from '../store/projects.mjs'

const SCHEMA_VERSION = 2
const PRIORITIES = new Set(['P0', 'P1', 'P2'])
const CATEGORIES = new Set(['功能', '校验', '边界', '权限', '异常'])
const ORIGINS = new Set(['model', 'rule', 'manual', 'import'])
const OP_TYPES = new Set(['add', 'edit', 'delete', 'include', 'exclude'])
const EDITABLE_FIELDS = new Set([
  'title', 'priority', 'category', 'precondition', 'steps', 'expected', 'negative', 'included', 'pageId',
])
const MAX_OPS = 200
const MAX_LINES = 50
const MAX_LINE_LENGTH = 1000
const MAX_PRECONDITION_LENGTH = 500
const MAX_PAGE_ID_LENGTH = 64
const MAX_PREVIEW_IDS = 20
const MAX_TITLE_LENGTH = 60
const MIN_TITLE_LENGTH = 4

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function badInput(message, hint = '请检查后重试。') {
  return new AppError('BAD_INPUT', message, hint)
}

function projectNotFound() {
  return new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。')
}

function casesFileOf(projectId, mode) {
  return projectFile(projectId, 'design', casesFileNameOf(mode))
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textLength(text) {
  return [...text].length
}

function nonNegativeInt(value) {
  return Number.isInteger(value) && value >= 0 ? value : 0
}

function caseIdOf(number) {
  return `C-${String(number).padStart(4, '0')}`
}

/** 归一化 cases.json：字段缺失时补默认值，nextNumber 永不小于现有最大编号 + 1。 */
function normalizeCasesFile(raw) {
  const source = isPlainObject(raw) ? raw : {}
  const cases = Array.isArray(source.cases) ? source.cases : []
  let maxNumber = 0
  for (const item of cases) {
    const match = isPlainObject(item) && typeof item.id === 'string' ? item.id.match(/^C-(\d+)$/) : null
    if (match) maxNumber = Math.max(maxNumber, Number(match[1]))
  }
  const storedNext = Number.isInteger(source.nextNumber) && source.nextNumber > 0 ? source.nextNumber : 0
  return {
    schemaVersion: SCHEMA_VERSION,
    version: nonNegativeInt(source.version),
    confirmedVersion: nonNegativeInt(source.confirmedVersion),
    confirmedRevision: nonNegativeInt(source.confirmedRevision),
    nextNumber: Math.max(storedNext, maxNumber + 1),
    cases,
  }
}

function cloneCase(item) {
  if (!isPlainObject(item)) return item
  return {
    ...item,
    steps: Array.isArray(item.steps) ? [...item.steps] : item.steps,
    expected: Array.isArray(item.expected) ? [...item.expected] : item.expected,
  }
}

function sameValue(left, right) {
  if (Array.isArray(left) || Array.isArray(right)) return JSON.stringify(left) === JSON.stringify(right)
  return left === right
}

function normalizeTitle(value, where) {
  if (typeof value !== 'string') {
    throw badInput(`${where}的标题必须是字符串。`, `请填写 ${MIN_TITLE_LENGTH}～${MAX_TITLE_LENGTH} 个字符的用例标题。`)
  }
  const title = value.trim()
  const size = textLength(title)
  if (size < MIN_TITLE_LENGTH || size > MAX_TITLE_LENGTH) {
    throw badInput(`${where}的标题需要 ${MIN_TITLE_LENGTH}～${MAX_TITLE_LENGTH} 个字符。`, '请调整标题长度后重试。')
  }
  return title
}

function normalizeEnum(value, allowed, fallback, label, where) {
  if (value === undefined || value === null || value === '') {
    if (fallback !== undefined) return fallback
    throw badInput(`${where}缺少${label}。`, `请选择${label}后重试。`)
  }
  if (typeof value !== 'string') {
    throw badInput(`${where}的${label}必须是字符串。`, `请选择${label}后重试。`)
  }
  const text = value.trim().toUpperCase()
  if (!allowed.has(text)) {
    throw badInput(`${where}的${label}只能是：${[...allowed].join('、')}。`, `请选择有效的${label}后重试。`)
  }
  return text
}

function normalizeCategory(value, fallback, where) {
  if (value === undefined || value === null || value === '') {
    if (fallback !== undefined) return fallback
    throw badInput(`${where}缺少类别。`, '请选择用例类别后重试。')
  }
  if (typeof value !== 'string') {
    throw badInput(`${where}的类别必须是字符串。`, '请选择用例类别后重试。')
  }
  const text = value.trim()
  if (!CATEGORIES.has(text)) {
    throw badInput(`${where}的类别只能是：${[...CATEGORIES].join('、')}。`, '请选择有效的用例类别后重试。')
  }
  return text
}

function normalizeText(value, max, fallback, label, where) {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string') {
    throw badInput(`${where}的${label}必须是字符串。`, '请检查后重试。')
  }
  const text = value.trim()
  if (textLength(text) > max) {
    throw badInput(`${where}的${label}最多允许 ${max} 个字符。`, '请缩短后重试。')
  }
  return text
}

function normalizeBoolean(value, label, where) {
  if (typeof value !== 'boolean') {
    throw badInput(`${where}的${label}必须是布尔值。`, '请刷新页面后重试。')
  }
  return value
}

function normalizePageId(value, where) {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string') {
    throw badInput(`${where}的页面编号必须是字符串。`, '请刷新页面列表后重试。')
  }
  const pageId = value.trim()
  if (textLength(pageId) > MAX_PAGE_ID_LENGTH) {
    throw badInput(`${where}的页面编号最多允许 ${MAX_PAGE_ID_LENGTH} 个字符。`, '请刷新页面列表后重试。')
  }
  return pageId
}

function stripLineNumber(text) {
  return text.replace(/^\s*(?:\d{1,2}\s*[.、)．]|（\d{1,2}）|\(\d{1,2}\))\s*/, '')
}

/** 步骤 / 预期结果：数组原样清洗，按行文本拆成数组；导出时再统一加编号。 */
function normalizeLines(value, label, where) {
  let items
  if (Array.isArray(value)) {
    items = value
  } else if (typeof value === 'string') {
    items = value.replace(/<br\s*\/?>/gi, '\n').split(/\r?\n/).map(stripLineNumber)
  } else {
    throw badInput(`${where}的${label}必须是数组或按行文本。`, '请把每一条写成一行后重试。')
  }
  const lines = []
  for (const item of items) {
    if (typeof item !== 'string') {
      throw badInput(`${where}的${label}每一项都必须是字符串。`, '请把每一条写成一行后重试。')
    }
    const text = item.trim()
    if (!text) continue
    if (textLength(text) > MAX_LINE_LENGTH) {
      throw badInput(`${where}的${label}单条最多允许 ${MAX_LINE_LENGTH} 个字符。`, '请缩短后重试。')
    }
    lines.push(text)
  }
  if (lines.length === 0) {
    throw badInput(`${where}的${label}不能为空。`, '请至少填写一条后重试。')
  }
  if (lines.length > MAX_LINES) {
    throw badInput(`${where}的${label}最多允许 ${MAX_LINES} 条。`, '请精简后重试。')
  }
  return lines
}

function allocateId(nextNumber, cases) {
  let number = Number.isInteger(nextNumber) && nextNumber > 0 ? nextNumber : 1
  let id = caseIdOf(number)
  const used = new Set(cases.filter(isPlainObject).map(item => item.id))
  while (used.has(id)) {
    number += 1
    id = caseIdOf(number)
  }
  return { id, nextNumber: number + 1 }
}

function requireCaseId(value, where) {
  if (typeof value !== 'string' || !value.trim()) {
    throw badInput(`${where}缺少 caseId。`, '请刷新用例列表后重试。')
  }
  const caseId = value.trim()
  if (textLength(caseId) > 64) {
    throw badInput(`${where}的 caseId 过长。`, '请刷新用例列表后重试。')
  }
  return caseId
}

function missingCaseError(caseId, list) {
  const ids = list.filter(isPlainObject).map(item => item.id).filter(Boolean)
  const preview = ids.slice(0, MAX_PREVIEW_IDS)
  const suffix = ids.length > preview.length ? ` 等共 ${ids.length} 条` : ''
  const detail = ids.length > 0 ? `现有编号：${preview.join('、')}${suffix}。` : '当前还没有用例。'
  return new AppError('NOT_FOUND', `用例不存在：${caseId}。${detail}`, '请刷新用例列表后重试。')
}

function findCase(list, caseId) {
  return list.find(item => isPlainObject(item) && item.id === caseId) ?? null
}

/** 构造新增用例；未知字段不落盘，origin 缺省为 manual。 */
function buildCase(input, where) {
  if (!isPlainObject(input)) {
    throw badInput(`${where}缺少要新增的用例。`, '请填写用例内容后重试。')
  }
  const origin = ORIGINS.has(input.origin) ? input.origin : 'manual'
  const created = {
    pageId: normalizePageId(input.pageId, where),
    title: normalizeTitle(input.title, where),
    priority: normalizeEnum(input.priority, PRIORITIES, 'P1', '优先级', where),
    category: normalizeCategory(input.category, '功能', where),
    precondition: normalizeText(input.precondition, MAX_PRECONDITION_LENGTH, '', '前置条件', where),
    steps: normalizeLines(input.steps, '操作步骤', where),
    expected: normalizeLines(input.expected, '预期结果', where),
    negative: input.negative === undefined ? false : normalizeBoolean(input.negative, 'negative', where),
    origin,
    edited: false,
    included: input.included === undefined ? true : normalizeBoolean(input.included, '是否纳入评审', where),
  }
  if (isPlainObject(input.originDetail)) created.originDetail = input.originDetail
  // 跨页流程用例：pageIds 给出途经页，pageId 恒为第一页；单页时不写 pageIds。
  const extraPages = Array.isArray(input.pageIds) ? input.pageIds.filter(item => typeof item === 'string' && item.trim()) : []
  if (extraPages.length > 0) {
    const normalized = extraPages.slice(0, 4).map(item => normalizePageId(item, where))
    return withPageIds(created, normalized)
  }
  return created
}

function normalizeEditable(field, value, where, target) {
  switch (field) {
    case 'title':
      return normalizeTitle(value, where)
    case 'priority':
      return normalizeEnum(value, PRIORITIES, 'P1', '优先级', where)
    case 'category':
      return normalizeCategory(value, '功能', where)
    case 'precondition':
      return normalizeText(value, MAX_PRECONDITION_LENGTH, '', '前置条件', where)
    case 'steps':
      return normalizeLines(value, '操作步骤', where)
    case 'expected':
      return normalizeLines(value, '预期结果', where)
    case 'negative':
      return normalizeBoolean(value, 'negative', where)
    case 'included':
      return normalizeBoolean(value, '是否纳入评审', where)
    case 'pageId':
      return normalizePageId(value, where)
    default:
      // 调用方只传 EDITABLE_FIELDS 里的字段；这里保留 target 只为未来扩展。
      void target
      throw badInput(`${where}的字段 ${field} 不允许修改。`, '请刷新页面后重试。')
  }
}

function applyOps(base, ops) {
  const list = base.cases.map(cloneCase)
  let nextNumber = base.nextNumber
  let changed = false

  for (let index = 0; index < ops.length; index += 1) {
    const op = ops[index]
    const where = `第 ${index + 1} 项用例操作`
    if (!isPlainObject(op)) {
      throw badInput(`${where}格式不正确。`, '请刷新页面后重试。')
    }
    if (!OP_TYPES.has(op.type)) {
      throw badInput(`${where}的类型不是 add、edit、delete、include、exclude 之一。`, '请刷新页面后重试。')
    }
    if (op.type === 'add') {
      const created = buildCase(op.case, where)
      const allocated = allocateId(nextNumber, list)
      list.push({ id: allocated.id, ...created })
      nextNumber = allocated.nextNumber
      changed = true
      continue
    }
    const caseId = requireCaseId(op.caseId, where)
    const target = findCase(list, caseId)
    if (!target) throw missingCaseError(caseId, list)
    if (op.type === 'delete') {
      list.splice(list.indexOf(target), 1)
      changed = true
      continue
    }
    if (op.type === 'include' || op.type === 'exclude') {
      const included = op.type === 'include'
      if (target.included !== included) {
        target.included = included
        changed = true
      }
      continue
    }
    const patch = op.case
    if (!isPlainObject(patch)) {
      throw badInput(`${where}缺少要修改的用例内容。`, '请刷新页面后重试。')
    }
    const fields = Object.keys(patch).filter(key => EDITABLE_FIELDS.has(key))
    if (fields.length === 0) {
      throw badInput(`${where}没有可修改的字段。`, '可修改标题、优先级、类别、前置条件、步骤、预期结果、正反例、是否纳入和页面。')
    }
    let touched = false
    for (const field of fields) {
      const value = normalizeEditable(field, patch[field], where, target)
      if (sameValue(target[field], value)) continue
      target[field] = value
      touched = true
    }
    if (touched) {
      target.edited = true
      changed = true
    }
  }

  return { cases: list, nextNumber, changed }
}

/** 读取 cases.json；文件不存在或损坏时返回初始空结构。 */
/** 当前项目用哪套用例。读不到就按源码模式，老项目行为不变。 */
async function modeOf(projectId, options = {}) {
  try {
    return (await readBasis(projectId, { log: options.log })).mode
  } catch (error) {
    if (options.log && typeof options.log.warn === 'function') options.log.warn('design', '读取出题模式失败，按源码模式处理', { error: String(error && error.message ? error.message : error) })
    return 'code'
  }
}

export async function readCases(projectId, options = {}) {
  const log = options.log ?? defaultLog
  const mode = await modeOf(projectId, { log })
  return normalizeCasesFile(await readJson(casesFileOf(projectId, mode), null, { log }))
}

/**
 * 按 ops 逐条修改用例，整体只写盘一次。
 * 任何 op 的真实变化都会让 version 加 1；所有 op 都是空操作时不加版本。
 */
export async function updateCases(projectId, ops, options = {}) {
  const log = options.log ?? defaultLog
  const project = await getProject(projectId)
  if (!project) throw projectNotFound()
  if (!Array.isArray(ops)) throw badInput('缺少用例修改操作。', '请刷新页面后重试。')
  if (ops.length > MAX_OPS) throw badInput(`一次最多提交 ${MAX_OPS} 项用例操作。`, '请分批修改后重试。')
  if (ops.length === 0) {
    const current = await readCases(projectId, { log })
    return {
      version: current.version,
      confirmedVersion: current.confirmedVersion,
      confirmedRevision: current.confirmedRevision,
      cases: current.cases,
    }
  }
  const mode = await modeOf(projectId, { log })
  const saved = await updateJson(casesFileOf(projectId, mode), null, state => {
    const base = normalizeCasesFile(state)
    const result = applyOps(base, ops)
    if (!result.changed) return base
    return { ...base, version: base.version + 1, nextNumber: result.nextNumber, cases: result.cases }
  }, { log })
  return {
    version: saved.version,
    confirmedVersion: saved.confirmedVersion,
    confirmedRevision: saved.confirmedRevision,
    cases: saved.cases,
  }
}

/**
 * 确认定稿：至少保留 1 条纳入评审的用例。
 * confirmedVersion 写 cases.json；confirmedAt 写 project.json 的 design 阶段。
 */
export async function confirmCases(projectId, options = {}) {
  const log = options.log ?? defaultLog
  const project = await getProject(projectId)
  if (!project) throw projectNotFound()
  const mode = await modeOf(projectId, { log })
  const saved = await updateJson(casesFileOf(projectId, mode), null, state => {
    const base = normalizeCasesFile(state)
    const included = base.cases.filter(item => isPlainObject(item) && item.included === true)
    if (included.length === 0) {
      throw badInput('至少要保留 1 条纳入评审的用例。', '请先勾选至少 1 条用例，再确认定稿。')
    }
    const needBump = base.confirmedVersion <= 0 || base.confirmedVersion !== base.version || base.confirmedRevision <= 0
    const confirmedRevision = needBump ? base.confirmedRevision + 1 : base.confirmedRevision
    return { ...base, confirmedVersion: base.version, confirmedRevision }
  }, { log })
  const confirmedAt = new Date().toISOString()
  try {
    await updateJson(projectFile(projectId, 'project.json'), null, current => {
      if (!isPlainObject(current)) throw projectNotFound()
      const stages = isPlainObject(current.stages) ? current.stages : {}
      const design = isPlainObject(stages.design) ? stages.design : {}
      return {
        ...current,
        stages: {
          ...stages,
          design: {
            ...design,
            confirmedVersion: saved.confirmedVersion,
            confirmedRevision: saved.confirmedRevision,
            confirmedAt,
          },
        },
      }
    }, { log })
  } catch (error) {
    await log.err('design', `记录用例定稿时间失败：${projectId}`, { error: describeError(error) })
    throw new AppError(
      'INTERNAL',
      '用例已定稿，但写入项目阶段信息失败。',
      '请重新打开项目确认状态；如果仍不正确，请再次点击确认定稿。',
    )
  }
  return { confirmedVersion: saved.confirmedVersion, confirmedRevision: saved.confirmedRevision }
}

/** design.updateCases / design.confirm 的路由处理器。 */
export function casesHandlers(deps = {}) {
  const log = deps.log ?? defaultLog
  return {
    'design.updateCases': {
      kind: 'sync',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        ops: { type: 'array', max: MAX_OPS, item: { type: 'object' } },
      },
      async handler({ projectId, ops }) {
        return await updateCases(projectId, ops, { log })
      },
    },
    'design.confirm': {
      kind: 'sync',
      params: { projectId: { type: 'string', min: 1, max: 32 } },
      async handler({ projectId }) {
        return await confirmCases(projectId, { log })
      },
    },
  }
}
