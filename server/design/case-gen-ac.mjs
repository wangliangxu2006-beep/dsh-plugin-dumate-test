// 按需求项（AC）出题：PRD 模式的生成单位从“页面”改成“验收标准”。
// 本文件只放纯函数（拼提示词、校验模型回复），落盘仍由 case-gen 负责，避免两处写用例的规则分叉。
import { AppError } from '../errors.mjs'

export const AC_BATCH_SIZE = 6

function textOf(value) { return typeof value === 'string' ? value.trim() : '' }
function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }

export function groupAcs(acs, size = AC_BATCH_SIZE) {
  const list = (Array.isArray(acs) ? acs : []).filter(isPlainObject)
  const step = Math.max(1, Number(size) || AC_BATCH_SIZE)
  const groups = []
  for (let index = 0; index < list.length; index += step) groups.push(list.slice(index, index + step))
  return groups
}

/** 拼 PRD 出题提示词：给 AC 清单 + 可用页面清单，要求每条 AC 至少一条用例。 */
export function buildAcPrompt({ acs, pages, count = 3, focus = '', username = '' } = {}) {
  const acList = (Array.isArray(acs) ? acs : []).filter(isPlainObject)
  const pageList = (Array.isArray(pages) ? pages : []).filter(isPlainObject)
  const lines = [
    '你是测试分析师。请为给定的验收标准（AC）设计测试用例。',
    '',
    '可用页面（pageId 只能从这里选）：',
    ...pageList.map(page => '- ' + textOf(page.id) + '｜' + textOf(page.name) + '｜' + (textOf(page.route) || '/')),
    '',
    '验收标准：',
    ...acList.map(ac => '- ' + textOf(ac.id) + '｜' + textOf(ac.text)),
    '',
    '规则：',
    '1. 每条 AC 至少产出一条用例；用例的 acIds 只能填上面出现过的编号，且不能为空。',
    '2. pageId 必须从可用页面里选最贴近的那一个；跨多页的流程，选起点页。',
    '3. 每条用例给 title、steps（3~6 条中文步骤）、expected（1~3 条可观察的预期）。',
    '4. 只返回 JSON：{"cases":[{"title":"","pageId":"","acIds":["AC-01"],"steps":[],"expected":[]}]}，不要解释文字。',
    '5. 页面清单里没有能承载这条 AC 的页面时，返回该 AC 的 unsupported：{"unsupported":[{"acId":"AC-07","reason":"原因"}]}。',
    '6. 每条 AC 产出 ' + String(Math.max(1, Math.min(10, Number(count) || 3))) + ' 条左右用例' + (textOf(focus) ? '，重点：' + textOf(focus) : '') + '。',
    textOf(username) ? '7. 需要登录时使用测试账号：' + textOf(username) + '。' : '',
  ].filter(Boolean)
  return lines.join('\n')
}

/** 校验模型回复：pageId 必须在页面清单里、acIds 必须非空且在 AC 清单里。 */
export function normalizeAcCases(reply, { acs, pages } = {}) {
  const acIds = new Set((Array.isArray(acs) ? acs : []).filter(isPlainObject).map(item => textOf(item.id)))
  const pageIds = new Set((Array.isArray(pages) ? pages : []).filter(isPlainObject).map(item => textOf(item.id)))
  if (acIds.size === 0) throw new AppError('BAD_INPUT', '没有可用的验收标准，无法按需求出题。', '请先导入或填写验收标准。')
  if (pageIds.size === 0) throw new AppError('BAD_INPUT', '没有可用页面，无法按需求出题。', '请先在 PRD 模式下扫描/走查页面，或手工添加页面。')
  const raw = Array.isArray(reply) ? reply : (isPlainObject(reply) && Array.isArray(reply.cases) ? reply.cases : [])
  const unsupported = isPlainObject(reply) && Array.isArray(reply.unsupported) ? reply.unsupported.filter(isPlainObject) : []
  const cases = []
  const dropped = []
  raw.forEach((item, index) => {
    if (!isPlainObject(item)) { dropped.push({ index, reason: '不是对象' }); return }
    const title = textOf(item.title)
    const pageId = textOf(item.pageId)
    const ids = (Array.isArray(item.acIds) ? item.acIds : []).map(textOf).filter(id => acIds.has(id))
    const steps = (Array.isArray(item.steps) ? item.steps : []).map(textOf).filter(Boolean).slice(0, 8)
    const expected = (Array.isArray(item.expected) ? item.expected : []).map(textOf).filter(Boolean).slice(0, 3)
    if (!title) { dropped.push({ index, reason: '缺少 title' }); return }
    if (!pageIds.has(pageId)) { dropped.push({ index, reason: 'pageId 不在页面清单里：' + pageId }); return }
    if (ids.length === 0) { dropped.push({ index, reason: 'acIds 为空或不在清单里' }); return }
    if (steps.length === 0) { dropped.push({ index, reason: '缺少步骤' }); return }
    cases.push({ title, pageId, acIds: [...new Set(ids)], steps, expected: expected.length ? expected : ['页面给出与需求一致的可见结果'] })
  })
  return { cases, dropped, unsupported: unsupported.map(item => ({ acId: textOf(item.acId), reason: textOf(item.reason) })) }
}
