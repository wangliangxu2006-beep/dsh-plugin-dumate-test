// 元素类型与操作匹配：真实故障复现——`#subject` 是 <select>，却被生成成 fill，
// 执行到浏览器才报 "Element is not an <input>, <textarea> or [contenteditable] element"。
// 这里守住三件事：白名单把类型带进提示词、生成阶段就拦下类型误用、正确的 select 能过。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { validateSteps } from '../server/review/steps-gen.mjs'
import { formatWhitelist } from '../server/review/prompts.mjs'

const FRONTEND_URL = 'http://127.0.0.1:5173'
const WHITELIST = ['#orderNo', '#subject', '#agree', 'button.search']
const SELECTOR_TYPES = { '#orderNo': 'input', '#subject': 'select', '#agree': 'input:checkbox', 'button.search': 'button' }
const options = { whitelist: WHITELIST, selectorTypes: SELECTOR_TYPES, route: '/tickets', frontendUrl: FRONTEND_URL }
const assertStep = (selector = '#orderNo') => ({ op: 'expect_visible', selector, label: '目标元素可见' })

test('白名单渲染带上元素类型与占位符，模型才分得清下拉框和“姓名/邮箱”', () => {
  const text = formatWhitelist(['#subject', '#orderNo', '#agree'], SELECTOR_TYPES, { '#orderNo': 'Your email *' })
  assert.match(text, /#subject \| select \|/)
  assert.match(text, /#orderNo \| input \| Your email \*/)
  assert.match(text, /#agree \| input:checkbox \|/)
})

test('下拉框上生成 fill 时在生成阶段就被拦下，并提示改成 select', () => {
  const result = validateSteps([
    { op: 'fill', selector: '#subject', value: '退款', label: '在主题输入框填写主题' },
    assertStep(),
  ], options)
  assert.equal(result.ok, false)
  assert.ok(result.issues.some(line => line.includes('下拉框') && line.includes('select')), result.issues.join(' / '))
  assert.ok(result.issues.some(line => line.includes('#subject')))
})

test('复选框与按钮上的 fill 也会被拦下', () => {
  const checkbox = validateSteps([
    { op: 'fill', selector: '#agree', value: 'true', label: '勾选同意' },
    assertStep(),
  ], options)
  assert.equal(checkbox.ok, false)
  assert.ok(checkbox.issues.some(line => line.includes('checkbox')))

  const button = validateSteps([
    { op: 'fill', selector: 'button.search', value: '查询', label: '填写查询' },
    assertStep(),
  ], options)
  assert.equal(button.ok, false)
  assert.ok(button.issues.some(line => line.includes('button')))
})

test('在输入框上生成 select 同样会被拦下', () => {
  const result = validateSteps([
    { op: 'select', selector: '#orderNo', value: 'SO1', label: '选择订单' },
    assertStep(),
  ], options)
  assert.equal(result.ok, false)
  assert.ok(result.issues.some(line => line.includes('select') && line.includes('#orderNo')))
})

const SELECTOR_OPTIONS = { '#subject': ['Customer service', 'Webmaster', 'Return'] }

test('白名单把下拉框的真实选项写进第三列', () => {
  const text = formatWhitelist(['#subject', '#orderNo'], SELECTOR_TYPES, { '#orderNo': 'Your email *' }, SELECTOR_OPTIONS)
  assert.match(text, /#subject \| select \| 可选：Customer service、Webmaster、Return/)
})

test('select 的值必须是真实选项：编出来的选项在生成阶段就被拦下', () => {
  const result = validateSteps([
    { op: 'select', selector: '#subject', value: '产品咨询', label: '选择主题' },
    assertStep(),
  ], { ...options, selectorOptions: SELECTOR_OPTIONS })
  assert.equal(result.ok, false)
  assert.ok(result.issues.some(line => line.includes('产品咨询') && line.includes('Customer service')), result.issues.join(' / '))

  const ok = validateSteps([
    { op: 'select', selector: '#subject', value: 'Customer service', label: '选择主题' },
    assertStep(),
  ], { ...options, selectorOptions: SELECTOR_OPTIONS })
  assert.equal(ok.ok, true, ok.issues.join(' / '))
})

test('类型正确时校验通过（select 打在下拉框上）', () => {
  const result = validateSteps([
    { op: 'select', selector: '#subject', value: '退款', label: '选择主题' },
    { op: 'fill', selector: '#orderNo', value: 'SO20240001', label: '输入订单号' },
    { op: 'click', selector: 'button.search', label: '点击查询' },
    assertStep(),
  ], options)
  assert.equal(result.ok, true, result.issues.join(' / '))
})

test('没有类型信息时保持原有行为，不凭空报错', () => {
  const result = validateSteps([
    { op: 'fill', selector: '#subject', value: '退款', label: '填写主题' },
    assertStep(),
  ], { whitelist: WHITELIST, route: '/tickets', frontendUrl: FRONTEND_URL })
  assert.equal(result.ok, true, result.issues.join(' / '))
})
