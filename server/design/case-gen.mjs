// 用例生成（说明书 5.3.4 / 6.4 / 8.4.3 / T12）。
// 三条路径：快速（模型池）、深度（宿主持久会话 + 只读工具）、规则模板（本地生成）。
// 只追加新用例，不删除旧用例；模型失败或超时时该页面不写任何用例。
import { readFile } from 'node:fs/promises'
import { relative, resolve, sep } from 'node:path'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { parseJsonReply } from '../models/call.mjs'
import { createHostSession } from '../models/host-session.mjs'
import { projectFile, resolveStateDir } from '../paths.mjs'
import { readJson, updateJson } from '../store/json-file.mjs'
import { getProject } from '../store/projects.mjs'
import { buildCaseDeepPrompt, buildCaseFastPrompt } from './prompts.mjs'
import { checkedAcsOf } from './requirements.mjs'
import { casesFileNameOf, readBasis } from '../store/basis.mjs'
import { buildAcPrompt, groupAcs, normalizeAcCases } from './case-gen-ac.mjs'
import { currentMode, modeFile, readModeJson } from '../store/mode-paths.mjs'

// 解析实现已迁到 models/call.mjs；这里保留同名导出，供原有用例复用（单一实现）。
export { parseJsonReply }

const MODES = new Set(['fast', 'deep', 'rule'])
const PRIORITIES = new Set(['P0', 'P1', 'P2'])
const CATEGORIES = new Set(['功能', '校验', '边界', '权限', '异常'])
const DEFAULT_COUNT = 5
const MAX_SOURCE_EXCERPT = 5000
const MAX_CASES_FILE = 500
function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}
function badInput(message, hint = '请检查后重试。') { return new AppError('BAD_INPUT', message, hint) }
function notFound() { return new AppError('NOT_FOUND', '项目不存在。', '请刷新项目列表后重试。') }
function textLength(text) { return [...text].length }
function nowIsoOf(deps) {
  const value = typeof deps?.now === 'function' ? deps.now() : new Date()
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}
function abortError(message = '用例生成已取消。') {
  const error = new Error(message)
  error.name = 'AbortError'; return error
}

function ensureNotAborted(signal) { if (signal && signal.aborted === true) throw abortError() }

function notify(ctl, done, current) { if (ctl && typeof ctl.progress === 'function') ctl.progress(done, current) }
function note(ctl, line) { if (ctl && typeof ctl.log === 'function') ctl.log(line) }

/**
 * 清洗业务用例文本：迁移旧 test-center.mjs 的 sanitizeBusinessCaseText。
 * 去掉代码块、选择器、接口路径等实现细节；同时去掉未执行就下结论的措辞。
 */
export function sanitizeBusinessCaseText(value) {
  let text = String(value == null ? '' : value)
  if (!text) return ''
  text = text.replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1').replace(/\.typing-indicator/gi, '加载提示')
  text = text.replace(/input\[[^\]]*\]/gi, '').replace(/\[(?:name|id|class|placeholder|data-[a-z-]+)\s*=\s*[^\]]*\]/gi, '页面元素')
  text = text.replace(/\{[^{}]*\}/g, '内容').replace(/\[[^\[\]]*\]/g, '内容')
  text = text.replace(/page\s*\.\s*goto\s*\([^)]*\)/gi, '打开对应页面').replace(/(?:page\s*\.\s*)?locator\s*\([^)]*\)/gi, '页面元素')
  text = text.replace(/\bexpect\s*\([^)]*\)/gi, '校验结果')
  text = text.replace(/\.(?:click|fill|press|type|check|selectOption|hover|waitForTimeout)\s*\([^)]*\)/gi, '执行页面操作')
  text = text.replace(/<[^>]+>/g, ' ')
  text = text.replace(/\b(?:input|textarea|select|button|div|span|img|body|form|table|thead|tbody|tr|td|th|ul|ol|li|h1|h2|h3)\b/gi, '')
  text = text.replace(/#[A-Za-z][\w-]*/g, '页面元素')
  text = text.replace(/\b(?:fill|click|press|type|check|selectOption|hover|goto|locator|expect|waitFor[A-Za-z]*)\s*\([^)]*\)/gi, '执行页面操作')
  text = text.replace(/\.[A-Za-z_]\w*\s*\([^)]*\)/g, '')
  text = text.replace(/(^|[\s（(：:，,。；;])#[A-Za-z][\w-]*/g, '$1页面元素')
  text = text.replace(/(^|[\s（(：:，,。；;])\.[A-Za-z][\w-]*(?=[\s，。；,;:：)）]|$)/g, '$1')
  text = text.replace(/\.[A-Za-z][\w-]+/g, '').replace(/[{}[\]]/g, ' ').replace(/\(\s*\)/g, '')
  text = text.replace(/class\s*(?:值为|是|为|包含|含|[:：=])?\s*["']?[A-Za-z0-9_-]+["']?/gi, '')
  text = text.replace(/\b(?:GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+\/[A-Za-z0-9_/{}.\\-]*/g, '相关业务数据')
  text = text.replace(/https?:\/\/[^\s，。；,;]+/gi, '对应页面').replace(/\/api\/[A-Za-z0-9_/{}.\\-]*/gi, '数据加载')
  text = text.replace(/(^|[\s（(：:，,。；;])\/[A-Za-z][A-Za-z0-9_/\\-]*/g, '$1对应页面')
  text = text.replace(/\b(?:Playwright|DOM|HTML|CSS|JSON|mock|locator|selector|API|HTTP|Cookie|Token|loading|class|id)\b/gi, '')
  text = text.replace(/(?:CSS\s*选择器|选择器|技术实现|前端代码|后端代码|请求体|响应体)/gi, '')
  text = text.replace(/等待\s*(?:相关业务数据|数据请求|数据加载|数据内容|页面元素|页面样式元素)?\s*(?:请求)?完成[，,]?\s*并等待\s*(?:消失|结束)?/g, '等待页面加载完成')
  text = text.replace(/并等待\s*(?:消失|结束)?/g, '').replace(/等待\s*(?:相关业务数据|数据请求|数据内容|页面元素|页面样式元素)\s*(?:请求)?完成/g, '等待页面加载完成')
  text = text.replace(/等待\s*(?:消失|结束)/g, '等待页面响应').replace(/相关业务数据/g, '业务数据').replace(/为\s*内容/g, '内容正确展示')
  text = text.replace(/（\s*页面样式元素\s*）/g, '').replace(/对应页面\s*页面/g, '对应页面').replace(/打开\s+对应页面/g, '打开对应页面')
  text = text.replace(/点击\s*[，,。；;]/g, '点击页面元素').replace(/输入\s*[，,。；;]/g, '输入内容')
  text = text.replace(/等待\s+加载提示\s+消失/g, '等待加载提示消失').replace(/检查\s*数据加载\s*返回/g, '检查数据加载返回').replace(/等待\s*数据加载\s*完成/g, '等待数据加载完成')
  // 用例只是待评审的预期，不能携带“已经核验通过”的结论。
  text = text.replace(/核验通过|自动核验通过|判定通过/g, '').replace(/decision\s*[:：=]\s*["']?passed["']?/gi, '').replace(/\b(?:decision|passed)\b/gi, '').replace(/[，,；;]\s*([。；;]|$)/g, '$1')
  text = text.split('\n').map(line => line.replace(/[ \t]+/g, ' ').replace(/\s+([，。；：、])/g, '$1').trim()).filter(Boolean).join('\n')
  return text.trim().slice(0, MAX_CASES_FILE)
}

function splitTextList(text) {
  const normalized = String(text || '').replace(/<br\s*\/?>/gi, '\n')
  const numbered = normalized
    .split(/(?:^|[\s；;])(?:\d{1,2}\s*[.、)．]|（\d{1,2}）|\(\d{1,2}\))\s*/)
    .map(item => item.trim())
    .filter(Boolean)
  if (numbered.length >= 2) return numbered
  const lines = normalized.split(/\n+/).map(item => item.trim()).filter(Boolean)
  if (lines.length >= 2) return lines
  const sentences = normalized.split(/[。；;]+/).map(item => item.trim()).filter(Boolean)
  return sentences.length >= 2 ? sentences : [normalized.trim()].filter(Boolean)
}

function toTextList(value, max) {
  const rawItems = Array.isArray(value)
    ? value
    : (value == null || value === '' ? [] : [value])
  const result = []
  for (const item of rawItems) {
    for (const piece of splitTextList(item)) {
      const cleaned = sanitizeBusinessCaseText(piece.replace(/^\s*(?:\d{1,2}\s*[.、)．]|（\d{1,2}）|\(\d{1,2}\))\s*/, ''))
      if (!cleaned) continue
      result.push(cleaned)
      if (result.length >= max) return result
    }
  }
  return result
}

/**
 * 校验并归一模型给出的用例：字段缺失、标题长度不合规、清洗后为空的条目丢弃。
 * 返回的用例 id 为空字符串，编号由调用方分配。
 */
/** 只保留本轮勾选过的验收标准编号，最多 5 个，防止模型编造。 */
function acIdsOf(raw, allowed) {
  const keep = new Set(Array.isArray(allowed) ? allowed : [])
  const out = []
  for (const item of (Array.isArray(raw) ? raw : [])) {
    const id = typeof item === 'string' ? item.trim() : ''
    if (!id || !keep.has(id) || out.includes(id)) continue
    out.push(id)
    if (out.length >= 5) break
  }
  return out
}

export function normalizeGeneratedCases(rawList, options = {}) {
  const pageId = typeof options.pageId === 'string' ? options.pageId : ''
  const origin = ['model', 'rule', 'manual', 'import'].includes(options.origin) ? options.origin : 'model'
  const mode = typeof options.mode === 'string' ? options.mode : ''
  const model = typeof options.model === 'string' ? options.model : ''
  const at = typeof options.at === 'string' && options.at ? options.at : new Date().toISOString()
  // 模型可以指定 pageRoute：让「登录用例属于 /auth」这种事落到正确页面，而不是挂到当前页。
  const routeMap = options.routeToPageId instanceof Map ? options.routeToPageId : null
  const list = Array.isArray(rawList) ? rawList.slice(0, 15) : []
  const result = []
  for (const rawItem of list) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue
    const title = sanitizeBusinessCaseText(rawItem.title)
    const titleSize = textLength(title)
    if (titleSize < 4 || titleSize > 60) continue
    const steps = toTextList(rawItem.steps, 12)
    const expected = toTextList(rawItem.expected, 8)
    if (steps.length === 0 || expected.length === 0) continue
    const priorityText = String(rawItem.priority || '').toUpperCase()
    const statedRoute = typeof rawItem.pageRoute === 'string' ? rawItem.pageRoute.trim() : ''
    const statedPageId = routeMap && statedRoute ? routeMap.get(statedRoute) || '' : ''
    result.push({
      id: '',
      pageId: statedPageId || pageId,
      title,
      priority: PRIORITIES.has(priorityText) ? priorityText : 'P1',
      category: CATEGORIES.has(rawItem.category) ? rawItem.category : '功能',
      precondition: sanitizeBusinessCaseText(rawItem.precondition),
      steps,
      expected,
      negative: rawItem.negative === true,
      origin,
      originDetail: { mode, model, at },
      acIds: acIdsOf(rawItem.acIds, options.acIds),
      edited: false,
      included: origin !== 'rule',
    })
  }
  return result
}

function shortName(value, fallback) {
  const text = typeof value === 'string' ? value.trim() : ''
  return [...(text || fallback)].slice(0, 20).join('')
}

/**
 * 规则模板：不调用模型，根据页面控件生成 1～5 条待确认用例。
 * 每条都包含“打开页面”步骤与“页面加载完成”预期；origin 固定为 rule，默认不参与评审。
 */
export function synthesizeCasesForPage(page) {
  const name = shortName(page?.name, '页面')
  const precondition = `已进入「${name}」页面`
  const openStep = `打开「${name}」页面`
  const buttons = Array.isArray(page?.controls?.buttons)
    ? [...new Set(page.controls.buttons.map(item => shortName(item, '按钮')).filter(Boolean))]
    : []
  const inputs = Array.isArray(page?.controls?.inputs)
    ? [...new Set(page.controls.inputs.map(item => shortName(item, '输入框')).filter(Boolean))]
    : []
  const submit = buttons[0] || '提交'
  const items = [{
    title: buttons.length + inputs.length === 0 ? `「${name}」页面可正常打开` : `打开「${name}」页面能正常加载`,
    priority: 'P1',
    category: '功能',
    precondition,
    steps: [openStep, '等待页面加载完成'],
    expected: ['页面加载完成，核心内容正常显示', '页面没有出现错误提示'],
    negative: false,
  }]
  for (const button of buttons) {
    if (items.length >= 5) break
    items.push({
      title: `点击「${button}」按钮后页面有响应`,
      priority: 'P1',
      category: '功能',
      precondition,
      steps: [openStep, `点击「${button}」按钮`],
      expected: ['页面给出可观察的响应，没有出现错误提示'],
      negative: false,
    })
  }
  for (const input of inputs) {
    if (items.length >= 5) break
    items.push({
      title: `在「${input}」中填写内容并提交`,
      priority: 'P1',
      category: '校验',
      precondition,
      steps: [openStep, `在「${input}」中输入符合要求的内容`, `点击「${submit}」按钮`],
      expected: ['页面接受输入并给出可观察的反馈', '页面没有出现错误提示'],
      negative: false,
    })
  }
  return normalizeGeneratedCases(items, { pageId: page?.id ?? '', origin: 'rule', mode: 'rule', model: '' })
}

function normalizeCasesFile(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const cases = Array.isArray(source.cases) ? source.cases : []
  const maxNumber = cases.reduce((max, item) => {
    const match = typeof item?.id === 'string' ? item.id.match(/^C-(\d+)$/) : null
    return match ? Math.max(max, Number(match[1])) : max
  }, 0)
  const nextNumber = Number.isInteger(source.nextNumber) && source.nextNumber > 0
    ? source.nextNumber
    : maxNumber + 1
  return {
    schemaVersion: 2,
    version: Number.isInteger(source.version) && source.version >= 0 ? source.version : 0,
    confirmedVersion: Number.isInteger(source.confirmedVersion) && source.confirmedVersion >= 0
      ? source.confirmedVersion
      : 0,
    confirmedRevision: Number.isInteger(source.confirmedRevision) && source.confirmedRevision >= 0
      ? source.confirmedRevision
      : 0,
    nextNumber,
    cases,
  }
}

async function readPages(projectId, log) {
  const value = (await readModeJson(projectId, 'design', 'pages.json', await currentMode(projectId), null, { log })).data
  return Array.isArray(value?.pages) ? value.pages : []
}
async function readTemplateHeaders(projectId, log) {
  const value = await readJson(projectFile(projectId, 'design', 'template.json'), null, { log })
  return Array.isArray(value?.headers) ? value.headers : null
}

function selectPages(pages, pageIds) {
  const byId = new Map(pages.filter(page => page && typeof page.id === 'string').map(page => [page.id, page]))
  const seen = new Set()
  const selected = []
  for (const pageId of pageIds) {
    if (typeof pageId !== 'string' || seen.has(pageId)) continue
    seen.add(pageId)
    const page = byId.get(pageId)
    if (page) selected.push(page)
  }
  return selected
}

async function readSourceExcerpt(sourceDir, sourceFile, log) {
  const root = resolve(sourceDir)
  const file = typeof sourceFile === 'string' ? sourceFile.trim() : ''
  if (!file) return ''
  const target = resolve(root, file)
  const rel = relative(root, target)
  if (!rel || rel.startsWith('..') || rel.includes(`..${sep}`)) return ''
  try {
    return (await readFile(target, 'utf8')).slice(0, MAX_SOURCE_EXCERPT)
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      await log.debug('design', `页面源码片段不存在：${target}`)
      return ''
    }
    await log.warn('design', `读取页面源码片段失败：${target}`, { error: describeError(error) })
    return ''
  }
}

/** 默认模型调用：T14 的模型池落地后自动接线；当前没有该文件时给出可读的不可用错误。 */
async function defaultCallModel(task, prompt, options) {
  let module
  try {
    module = await import('../models/pool.mjs')
  } catch (error) {
    throw new AppError(
      'MODEL_UNAVAILABLE',
      `模型池还没有接入：${describeError(error)}`,
      '请稍后重试；如果反复出现，请把日志文件提供给开发者。',
    )
  }
  if (typeof module?.call !== 'function') {
    throw new AppError(
      'MODEL_UNAVAILABLE',
      '模型池没有提供 call 函数，暂时无法生成用例。',
      '请稍后重试；如果反复出现，请把日志文件提供给开发者。',
    )
  }
  return await module.call(task, prompt, options)
}

function modelReplyOf(result) {
  if (typeof result === 'string') return { text: result, model: '' }
  if (!result || typeof result !== 'object') return { text: '', model: '' }
  const text = typeof result.text === 'string'
    ? result.text
    : (typeof result.reply === 'string' ? result.reply : (typeof result.content === 'string' ? result.content : ''))
  return {
    text,
    model: typeof result.model === 'string' && result.model ? result.model : (typeof result.modelName === 'string' ? result.modelName : ''),
  }
}

/** 执行一次用例生成任务；ctl 通过 deps.ctl 传入，失败页记录原因后继续，最终可能为 partial。 */
export async function generateCases(options = {}) {
  const projectId = typeof options.projectId === 'string' ? options.projectId : ''
  const mode = options.mode
  const focus = typeof options.focus === 'string' ? options.focus.trim() : ''
  const countPerPage = options.countPerPage === undefined ? DEFAULT_COUNT : options.countPerPage
  const overwrite = options.overwrite === true
  const pageIds = Array.isArray(options.pageIds) ? options.pageIds : []
  const deps = options.deps && typeof options.deps === 'object' ? options.deps : {}
  const log = deps.log ?? defaultLog
  const ctl = options.ctl ?? deps.ctl ?? null
  const signal = ctl?.signal
  const callModel = typeof deps.callModel === 'function'
    ? deps.callModel
    : (task, prompt, opts) => defaultCallModel(task, prompt, { ctx: deps.ctx, ...opts })

  if (!projectId) throw badInput('缺少项目 ID。', '请从项目列表重新打开项目。')
  if (!MODES.has(mode)) throw badInput('生成方式只能是快速、深度或规则模板。', '请重新选择生成方式。')
  if (!Number.isInteger(countPerPage) || (countPerPage !== 0 && (countPerPage < 1 || countPerPage > 20))) {
    throw badInput('每页用例数量必须是 0（自适应）或 1 到 20 之间的整数。', '请调整数量后重试。')
  }
  if (textLength(focus) > 200) throw badInput('关注点最多允许 200 个字符。', '请缩短关注点后重试。')
  if (pageIds.length === 0) throw badInput('请至少选择一个页面。', '请在页面列表勾选页面后重试。')

  const project = await getProject(projectId)
  if (!project) throw notFound()
  const pages = await readPages(projectId, log)
  const selected = selectPages(pages, pageIds)
  if (selected.length === 0) {
    throw badInput('没有找到可生成用例的页面。', '请重新扫描页面，或勾选有效页面后重试。')
  }
  const sourceDir = typeof project.source?.path === 'string' ? project.source.path : ''
  if ((mode === 'fast' || mode === 'deep') && !sourceDir) throw badInput('项目还没有配置源码目录。', '请先在项目配置里选择源码目录。')
  if (mode === 'deep' && (!deps.hostSession || typeof deps.hostSession.ask !== 'function')) {
    throw new AppError(
      'MODEL_UNAVAILABLE',
      '当前环境没有宿主会话，无法使用深度模式生成用例。',
      '请重启插件后重试，或改用快速模式。',
    )
  }

  const templateHeaders = await readTemplateHeaders(projectId, log)
  // 勾选的验收标准是出题依据：有就约束模型，没有就退回按页面归纳。
  const acs = await checkedAcsOf(projectId, { log })
  // 两套用例分开存：源码模式写 cases.json，PRD 模式写 cases.prd.json。
  const basis = await readBasis(projectId, { log })
  // 按模式落盘：code 仍是 design/cases.json，prd 是 design/prd/cases.json。
  const casesFile = modeFile(projectId, 'design', 'cases.json', basis.mode)
  let failed = 0
  let done = 0
  let wroteAny = false
  let cursor = 0
  const workers = mode === 'rule' ? 1 : Math.min(3, selected.length)

  // PRD 模式且已导入验收标准：按需求项出题，页面只作执行落点。
  if (basis.mode === 'prd' && acs.length > 0) {
    const groups = groupAcs(acs)
    let doneGroups = 0
    let failedGroups = 0
    for (const group of groups) {
      ensureNotAborted(signal)
      const prompt = buildAcPrompt({ acs: group, pages: selected, count: countPerPage, focus, username: project.target?.login?.username })
      let parsed
      try {
        const reply = modelReplyOf(await callModel('case_fast', prompt, { signal, projectId }))
        parsed = normalizeAcCases(parseJsonReply(reply.text), { acs: group, pages: selected })
      } catch (error) {
        ensureNotAborted(signal)
        failedGroups += 1
        doneGroups += 1
        note(ctl, '需求批次生成失败：' + describeError(error))
        await log.warn('design', '需求批次生成失败', { error: describeError(error) })
        continue
      }
      if (parsed.cases.length > 0) {
        await updateJson(casesFile, null, state => {
          const base = normalizeCasesFile(state)
          let number = base.nextNumber
          const appended = parsed.cases.map(item => {
            const id = 'C-' + String(number).padStart(4, '0')
            number += 1
            return { ...item, id, origin: 'model', edited: false, included: false }
          })
          return { schemaVersion: 2, version: base.version + 1, confirmedVersion: base.confirmedVersion, confirmedRevision: base.confirmedRevision, nextNumber: number, cases: [...base.cases, ...appended] }
        }, { log })
        wroteAny = true
        if (ctl && typeof ctl.setResultRef === 'function') ctl.setResultRef('design/prd/cases.json')
      }
      doneGroups += 1
      note(ctl, '[' + doneGroups + '/' + groups.length + '] 需求批次完成：新增 ' + parsed.cases.length + ' 条，丢弃 ' + parsed.dropped.length + ' 条')
      if (parsed.unsupported.length > 0) note(ctl, '暂时无法出题的需求：' + parsed.unsupported.map(item => item.acId).join('、'))
    }
    if (!wroteAny && ctl && typeof ctl.setResultRef === 'function') ctl.setResultRef('')
    return { status: failedGroups > 0 ? 'partial' : 'succeeded' }
  }
  const runWorker = async () => {
    while (cursor < selected.length) {
      ensureNotAborted(signal)
      const index = cursor
      cursor += 1
      const page = selected[index]
      const startedMs = Date.now()
      notify(ctl, done, `${page.name}（${done + 1}/${selected.length}）`)
      note(ctl, `[${index + 1}/${selected.length}] 页面「${page.name}」：正在调用模型生成用例...`)
      const pageStartedAt = nowIsoOf(deps)
      let normalized = []
      try {
        if (mode === 'rule') {
          normalized = synthesizeCasesForPage(page)
        } else {
          const promptOptions = {
            page,
            project,
            count: countPerPage,
            focus,
            templateHeaders,
            acs,
            username: project.target?.login?.username,
          }
          let text = ''
          let model = typeof deps.model === 'string' ? deps.model : ''
          if (mode === 'fast') {
            const prompt = buildCaseFastPrompt({
              ...promptOptions,
              sourceExcerpt: await readSourceExcerpt(sourceDir, page.sourceFile, log),
            })
            const reply = modelReplyOf(await callModel('case_fast', prompt, { signal, projectId }))
            ensureNotAborted(signal)
            text = reply.text
            model = reply.model || model
          } else {
            const prompt = buildCaseDeepPrompt(promptOptions)
            const reply = await deps.hostSession.ask({
              sourceDir,
              prompt,
              title: page.name,
              timeoutMs: 240000,
              signal,
            })
            ensureNotAborted(signal)
            text = typeof reply === 'string' ? reply : ''
          }
          if (!text.trim()) throw new Error('模型没有返回内容。')
          normalized = normalizeGeneratedCases(parseJsonReply(text), {
            pageId: page.id,
            origin: 'model',
            mode,
            model,
            at: pageStartedAt,
            acIds: acs.map(item => item.id),
            routeToPageId: new Map(selected.map(item => [String(item.route || '/'), item.id])),
          })
          if (normalized.length === 0) throw new Error('模型返回的用例字段不完整，本页没有生成用例。')
        }
      } catch (error) {
        ensureNotAborted(signal)
        const sec = ((Date.now() - startedMs) / 1000).toFixed(1)
        const message = `页面「${page.name}」生成用例失败（${sec} 秒）：${describeError(error)}`
        note(ctl, message)
        await log.warn('design', message)
        failed += 1
        done += 1
        notify(ctl, done, page.name)
        continue
      }

      await updateJson(casesFile, null, state => {
        const base = normalizeCasesFile(state)
        const kept = overwrite ? base.cases.filter(item => item.pageId !== page.id) : base.cases
        let number = base.nextNumber
        const appended = normalized.map(item => {
          const id = `C-${String(number).padStart(4, '0')}`
          number += 1
          return { ...item, id }
        })
        return {
          schemaVersion: 2,
          version: base.version + 1,
          confirmedVersion: base.confirmedVersion,
          confirmedRevision: base.confirmedRevision,
          nextNumber: number,
          cases: [...kept, ...appended],
        }
      }, { log })
      wroteAny = true
      done += 1
      const sec = ((Date.now() - startedMs) / 1000).toFixed(1)
      if (ctl && typeof ctl.setResultRef === 'function') ctl.setResultRef(basis.mode === 'prd' ? 'design/prd/cases.json' : 'design/cases.json')
      note(ctl, `[${done}/${selected.length}] 页面「${page.name}」完成，${overwrite ? '更新' : '追加'} ${normalized.length} 条用例（${sec} 秒）。`)
      notify(ctl, done, page.name)
    }
  }

  await Promise.all(Array.from({ length: workers }, () => runWorker()))

  // 一条用例都没写成功时，不设置结果引用，避免把不存在的文件当成结果。
  if (!wroteAny && ctl && typeof ctl.setResultRef === 'function') ctl.setResultRef('')
  return { status: failed > 0 ? 'partial' : 'succeeded' }
}

/**
 * design.generate 的处理器。参数校验通过后才提交后台任务；
 * 缺少 ctx 且没有注入 hostSession 时，深度模式返回 MODEL_UNAVAILABLE。
 */
export function designGenerateHandler(deps = {}) {
  const log = deps.log ?? defaultLog
  const queueOf = typeof deps.queueOf === 'function'
    ? deps.queueOf
    : (deps.queue ? async () => deps.queue : async () => (await import('../tasks/queue.mjs')).taskQueue)
  const callModel = typeof deps.callModel === 'function' ? deps.callModel : undefined
  const hostSession = deps.hostSession ?? (deps.ctx
    ? createHostSession({
      ctx: deps.ctx,
      stateDir: typeof deps.stateDir === 'string' && deps.stateDir ? deps.stateDir : resolveStateDir(),
      now: deps.now,
      log,
    })
    : null)

  return {
    'design.generate': {
      kind: 'task',
      params: {
        projectId: { type: 'string', min: 1, max: 32 },
        pageIds: { type: 'array', max: 50, item: { type: 'string', min: 1, max: 64 } },
        mode: { type: 'enum', values: ['fast', 'deep', 'rule'] },
        focus: { type: 'string', min: 0, max: 200, optional: true },
        countPerPage: { type: 'int', min: 0, max: 20, optional: true },
        overwrite: { type: 'bool', optional: true },
      },
      async handler({ projectId, pageIds, mode, focus, countPerPage, overwrite }) {
        const project = await getProject(projectId)
        if (!project) throw notFound()
        const pages = await readPages(projectId, log)
        const selected = selectPages(pages, pageIds)
        if (selected.length === 0) {
          throw badInput('没有找到可生成用例的页面。', '请重新扫描页面，或勾选有效页面后重试。')
        }
        const sourceDir = typeof project.source?.path === 'string' ? project.source.path : ''
        if ((mode === 'fast' || mode === 'deep') && !sourceDir) {
          throw badInput('项目还没有配置源码目录。', '请先在项目配置里选择源码目录。')
        }
        if (mode === 'deep' && !hostSession) {
          throw new AppError(
            'MODEL_UNAVAILABLE',
            '当前环境没有宿主会话，无法使用深度模式生成用例。',
            '请重启插件后重试，或改用快速模式。',
          )
        }
        const queue = await queueOf()
        return await queue.submit({
          projectId,
          kind: 'design.generate',
          label: `生成用例 · ${selected.length} 个页面`,
          total: selected.length,
          run: ctl => generateCases({
            projectId,
            pageIds: selected.map(page => page.id),
            mode,
            focus: focus ?? '',
            countPerPage: countPerPage ?? DEFAULT_COUNT,
            overwrite: overwrite === true,
            deps: { callModel, hostSession, log, ctl, now: deps.now, ctx: deps.ctx },
          }),
        })
      },
    },
  }
}
