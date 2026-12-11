// 跨页流程用例：页面列表的读写与多页白名单合并。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { MAX_PAGES_PER_CASE, mergePageProbes, mergedProbeOf, pageIdsOf, promptPagesOf, withPageIds } from '../server/review/case-pages.mjs'

test('页面列表：旧数据只有 pageId 时按单页处理', () => {
  assert.deepEqual(pageIdsOf({ pageId: 'pg_01' }), ['pg_01'])
  assert.deepEqual(pageIdsOf({}), [])
  assert.deepEqual(pageIdsOf(null), [])
})

test('页面列表：pageIds 与 pageId 不一致时以起点页为首，且不超过上限', () => {
  assert.deepEqual(pageIdsOf({ pageId: 'pg_02', pageIds: ['pg_01', 'pg_02'] }), ['pg_01', 'pg_02'])
  const many = ['p1', 'p2', 'p3', 'p4', 'p5']
  assert.equal(pageIdsOf({ pageIds: many }).length, MAX_PAGES_PER_CASE)
  assert.deepEqual(pageIdsOf({ pageIds: ['p1', 'p1'] }), ['p1'])
})

test('写回：pageId 恒为第一页，单页时去掉 pageIds', () => {
  const multi = withPageIds({ title: '下单流程' }, ['pg_03', 'pg_01', 'pg_03'])
  assert.equal(multi.pageId, 'pg_03')
  assert.deepEqual(multi.pageIds, ['pg_03', 'pg_01'])
  const single = withPageIds({ pageId: 'pg_01', pageIds: ['pg_01', 'p2'] }, ['pg_01'])
  assert.equal(single.pageId, 'pg_01')
  assert.equal('pageIds' in single, false)
  assert.equal('pageId' in withPageIds({ pageId: 'x' }, []), false)
})

test('合并多页白名单：选择器取并集，类型与标签各保留首个', () => {
  const merged = mergePageProbes([
    { ok: true, whitelist: ['#email', '#submit'], selectorTypes: { '#email': 'input:email' }, selectorLabels: { '#email': 'Your email' }, selectorOptions: { '#topic': ['Customer service'] }, subRoutes: ['/a'] },
    { ok: false, detail: '第二页打不开', whitelist: ['#submit', '#coupon'], selectorTypes: { '#submit': 'button', '#email': 'input:text' }, selectorLabels: { '#coupon': '优惠码' }, subRoutes: ['/a', '/b'] },
  ])
  assert.equal(merged.ok, true)
  assert.deepEqual(merged.whitelist, ['#email', '#submit', '#coupon'])
  assert.equal(merged.selectorTypes['#email'], 'input:email')
  assert.equal(merged.selectorLabels['#coupon'], '优惠码')
  assert.deepEqual(merged.subRoutes, ['/a', '/b'])
  assert.deepEqual(merged.selectorOptions['#topic'], ['Customer service'])
  assert.match(merged.detail, /第二页打不开/)
})

test('合并空输入时明确返回不可用', () => {
  const merged = mergePageProbes([])
  assert.equal(merged.ok, false)
  assert.deepEqual(merged.whitelist, [])
})

test('按路由合并探测结果：单页原样返回，跨页缺一页就按抓取失败处理', async () => {
  const probes = new Map([
    ['/orders', { ok: true, whitelist: ['#orderNo'], selectorTypes: { '#orderNo': 'input:text' }, detail: '' }],
    ['/users', { ok: false, whitelist: [], selectorTypes: {}, detail: '登录状态丢失' }],
  ])
  assert.deepEqual(mergedProbeOf(['/orders'], probes).whitelist, ['#orderNo'])
  const partial = mergedProbeOf(['/orders', '/users'], probes)
  assert.equal(partial.ok, false)
  assert.deepEqual(partial.whitelist, [])
  assert.match(partial.detail, /登录状态丢失/)
  const pages = promptPagesOf(['/orders', '/missing'], probes)
  assert.deepEqual(pages.map(page => page.route), ['/orders', '/missing'])
  assert.deepEqual(pages[0].whitelist, ['#orderNo'])
  assert.deepEqual(pages[1].whitelist, [])
})
