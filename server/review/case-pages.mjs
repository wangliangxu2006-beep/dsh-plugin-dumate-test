// 跨页流程用例的公共工具：一条用例可以挂多个页面（起点 + 途经），
// 步骤生成时把各页的元素白名单合并；pageId 保留为第一页，兼容旧数据。
// 本文件只放纯函数，落盘与提示词由各自模块负责。

function textOf(value) { return typeof value === 'string' ? value.trim() : '' }
function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }

/** 最多允许途经的页面数：再多模型给出的步骤也不可靠。 */
export const MAX_PAGES_PER_CASE = 4

/** 取一条用例的页面列表：优先 pageIds，退回单个 pageId。 */
export function pageIdsOf(caseItem) {
  const item = isPlainObject(caseItem) ? caseItem : {}
  const list = Array.isArray(item.pageIds) ? item.pageIds.map(textOf).filter(Boolean) : []
  // pageIds 存在时以它为准（写入时已保证第 0 项就是 pageId），只有旧数据才退回单个 pageId。
  if (list.length > 0) return [...new Set(list)].slice(0, MAX_PAGES_PER_CASE)
  const single = textOf(item.pageId)
  return single ? [single] : []
}

/** 写回：pageId 恒等于第一页，pageIds 去重后最多 4 个；单页时省略 pageIds。 */
export function withPageIds(caseItem, ids) {
  const item = isPlainObject(caseItem) ? { ...caseItem } : {}
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(textOf).filter(Boolean))].slice(0, MAX_PAGES_PER_CASE)
  if (list.length === 0) {
    delete item.pageIds
    delete item.pageId
    return item
  }
  item.pageId = list[0]
  if (list.length > 1) item.pageIds = list
  else delete item.pageIds
  return item
}

/**
 * 合并多页的探测结果：选择器取并集，类型/标签按页各自记住；
 * 同名选择器在多页出现时保留第一次的类型（页面间同名不同控件很罕见，保留首个即可）。
 */
export function mergePageProbes(probes) {
  const list = (Array.isArray(probes) ? probes : []).filter(isPlainObject)
  if (list.length === 0) return { ok: false, whitelist: [], selectorTypes: {}, selectorLabels: {}, selectorOptions: {}, disabledSelectors: [], subRoutes: [], detail: '没有可用页面' }
  const whitelist = []
  const selectorTypes = {}
  const selectorLabels = {}
  const selectorOptions = {}
  const disabledSelectors = []
  const subRoutes = []
  const details = []
  let ok = false
  for (const probe of list) {
    if (probe.ok === true) ok = true
    else if (probe.detail) details.push(textOf(probe.detail))
    for (const selector of (Array.isArray(probe.whitelist) ? probe.whitelist : [])) {
      const value = textOf(selector)
      if (value && !whitelist.includes(value)) whitelist.push(value)
    }
    for (const [selector, kind] of Object.entries(isPlainObject(probe.selectorTypes) ? probe.selectorTypes : {})) {
      if (!(selector in selectorTypes)) selectorTypes[selector] = kind
    }
    for (const [selector, label] of Object.entries(isPlainObject(probe.selectorLabels) ? probe.selectorLabels : {})) {
      if (!(selector in selectorLabels)) selectorLabels[selector] = label
    }
    // 同名下拉框在不同页的选项可能不同；保留第一次抓到的，执行时按页各自的选项核对。
    for (const [selector, options] of Object.entries(isPlainObject(probe.selectorOptions) ? probe.selectorOptions : {})) {
      if (!(selector in selectorOptions) && Array.isArray(options)) selectorOptions[selector] = options
    }
    for (const item of (Array.isArray(probe.disabledSelectors) ? probe.disabledSelectors : [])) {
      const value = textOf(item)
      if (value && !disabledSelectors.includes(value)) disabledSelectors.push(value)
    }
    for (const item of (Array.isArray(probe.subRoutes) ? probe.subRoutes : [])) {
      const value = textOf(item)
      if (value && !subRoutes.includes(value)) subRoutes.push(value)
    }
  }
  return { ok, whitelist, selectorTypes, selectorLabels, selectorOptions, disabledSelectors, subRoutes, detail: details.join('；') }
}

/**
 * 按路由从探测结果表里取各页结果并合并成一条白名单。
 * 单页时原样返回该页探测结果；跨页时每一页都要抓到元素，缺一页按抓取失败处理。
 */
export function mergedProbeOf(routes, probes) {
  const list = (Array.isArray(routes) ? routes : []).map(route => {
    const probed = probes && typeof probes.get === 'function' ? probes.get(route) : null
    return isPlainObject(probed) ? probed : { ok: false, whitelist: [], selectorTypes: {}, detail: `元素抓取没有返回 ${route} 的结果` }
  })
  if (list.length === 0) return { ok: false, whitelist: [], selectorTypes: {}, disabledSelectors: [], detail: '没有可用页面' }
  if (list.length === 1) return list[0].ok ? list[0] : { ...list[0], ok: false, whitelist: [], detail: list[0].detail || '元素抓取没有返回该页面的结果' }
  const merged = mergePageProbes(list)
  if (merged.ok && list.every(item => item.ok === true)) return merged
  return { ...merged, ok: false, whitelist: [], detail: merged.detail || '部分页面没有抓取到可用元素' }
}

/** 提示词按页分组：每页只带自己的白名单、元素类型与子路由。 */
export function promptPagesOf(routes, probes) {
  return (Array.isArray(routes) ? routes : []).map(route => {
    const probed = probes && typeof probes.get === 'function' ? probes.get(route) : null
    const page = isPlainObject(probed) ? probed : {}
    return { route, whitelist: Array.isArray(page.whitelist) ? page.whitelist : [], selectorTypes: isPlainObject(page.selectorTypes) ? page.selectorTypes : {}, selectorLabels: isPlainObject(page.selectorLabels) ? page.selectorLabels : {}, selectorOptions: isPlainObject(page.selectorOptions) ? page.selectorOptions : {}, subRoutes: Array.isArray(page.subRoutes) ? page.subRoutes : [] }
  })
}
