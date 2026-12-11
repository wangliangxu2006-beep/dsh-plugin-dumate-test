// 步骤检查里的“元素类型不匹配”和“默认不可用”两类判断。
// 从 steps-gen.mjs 拆出来：那边是生成主流程，已经贴着 600 行上限（R7）。

function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }
function textOf(value) { return typeof value === 'string' ? value.trim() : '' }

/** 点击默认 disabled 的元素且前面没有启用动作时给出问题。 */
export function disabledClickIssues(steps, disabledSelectors) {
  if (!Array.isArray(steps) || !Array.isArray(disabledSelectors) || disabledSelectors.length === 0) return []
  const issues = []
  let enabled = false
  steps.forEach((step, index) => {
    if (!isPlainObject(step)) return
    if (['fill', 'select'].includes(step.op)) enabled = true
    if (step.op !== 'click') return
    const selector = textOf(step.selector)
    const hit = disabledSelectors.map(item => textOf(item)).find(item => item && (item === selector || selector.includes(item) || item.includes(selector)))
    if (hit && !enabled) issues.push(`第 ${index + 1} 步点击了默认不可用的元素 ${hit}，前面没有启用它的步骤。`)
  })
  return issues
}

/** 断言依赖具体数据条数时给出提示（软提示，不阻断生成）。 */
export function dataDependentIssues(steps) {
  if (!Array.isArray(steps)) return []
  const issues = []
  steps.forEach((step, index) => {
    if (!isPlainObject(step) || step.op !== 'expect_text') return
    const text = `${textOf(step.text)} ${textOf(step.expected)} ${textOf(step.value)}`
    if (/(?:count|history|record|stat|badge|notification|favorite|collect|list)/i.test(textOf(step.selector)) && /\d|条|个|数量|第一|最新/.test(text)) {
      issues.push(`第 ${index + 1} 步的断言依赖具体数据条数或文案，容易随数据变化而失败。`)
    }
  })
  return issues
}

/**
 * 元素类型与操作不匹配时提前拦住。
 * 真实案例：`#subject` 在白名单里是个 <select>，模型按“主题输入框”的字面意思生成 fill，
 * 执行到浏览器才报 "Element is not an <input>, <textarea> or [contenteditable]"。
 * 在读步骤时就该变成一句能改的中文。
 */
/**
 * select 的 value 必须是页面上真实存在的选项。
 * 真实案例：联系表单的 #subject 只有 Customer service / Webmaster 等英文选项，
 * 模型按“主题”编了「产品咨询」，执行到浏览器才报“没有这个选项”。
 */
export function selectOptionIssues(op, selector, value, selectorOptions, add, where = '') {
  if (op !== 'select') return
  const list = Array.isArray(selectorOptions?.[selector]) ? selectorOptions[selector].map(textOf).filter(Boolean) : []
  const text = textOf(value)
  if (list.length === 0 || !text || list.includes(text)) return
  add(`${where}的 ${selector} 没有「${text}」这个选项；可选：${list.slice(0, 8).join('、')}。`)
}

export function checkElementKind(op, selector, selectorTypes, add, where = '') {
  if (!selector || !selectorTypes || typeof selectorTypes !== 'object') return
  const kind = textOf(selectorTypes[selector])
  if (!kind) return
  const [tag, inputType] = kind.split(':')
  if (op === 'fill') {
    if (tag === 'select') add(`${where}的 ${selector} 实际是下拉框（select），不能用 fill；请改用 select，并把选项文字写进 value。`)
    else if (['checkbox', 'radio', 'file'].includes(inputType)) add(`${where}的 ${selector} 是 ${inputType}，不能用 fill；请改用 click。`)
    else if (tag === 'button' || tag === 'link') add(`${where}的 ${selector} 实际是 ${tag}，不能用 fill；请改用 click。`)
  }
  if (op === 'select' && tag !== 'select') add(`${where}的 select 只能用在下拉框上，${selector} 实际是 ${kind}。`)
  if (op === 'press' && tag === 'select') add(`${where}的 press 不适用于下拉框 ${selector}。`)
}
