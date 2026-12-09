// 开场动作：登录之后、执行用例之前，把页面带到目标状态（例如把商品加入购物车）。
// 只允许固定的安全动作，避免通过配置执行任意脚本。
const SETUP_OPS = ['goto', 'click', 'fill', 'select', 'press', 'wait_for']

function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** 最多保留的动作条数，防止配置写成长脚本。 */
export const MAX_SETUP_ACTIONS = 12

/** 规范化开场动作：丢掉不认识的 op 和缺字段的项，保留书写顺序。 */
export function normalizeSetupActions(raw) {
  const list = Array.isArray(raw) ? raw : []
  const out = []
  for (const item of list.slice(0, MAX_SETUP_ACTIONS)) {
    if (!isPlainObject(item)) continue
    const op = textOf(item.op).toLowerCase()
    if (!SETUP_OPS.includes(op)) continue
    if (op === 'goto') {
      const path = textOf(item.path).slice(0, 300)
      if (!path) continue
      out.push({ op, path })
      continue
    }
    const selector = textOf(item.selector).slice(0, 300)
    if (!selector) continue
    const action = { op, selector }
    if (op === 'fill' || op === 'select' || op === 'press') action.value = textOf(item.value).slice(0, 200)
    out.push(action)
  }
  return out
}

/** 从项目配置里取开场动作；旧项目没有该字段时返回空数组。 */
export function setupActionsOf(target) {
  return normalizeSetupActions(isPlainObject(target) ? target.setup : null)
}
