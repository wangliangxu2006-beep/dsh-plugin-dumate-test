// 按需求项出题：分批、提示词、模型回复校验（pageId 必须在页面清单里，acIds 不能为空）。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { buildAcPrompt, groupAcs, normalizeAcCases } from '../server/design/case-gen-ac.mjs'

const ACS = [
  { id: 'AC-01', text: '登录成功进入首页' },
  { id: 'AC-02', text: '密码错误给出提示' },
  { id: 'AC-03', text: '连续失败五次锁定账号' },
]
const PAGES = [
  { id: 'pg_w01', name: '登录页', route: '/auth/login' },
  { id: 'pg_w02', name: '首页', route: '/' },
]

test('AC 分批：默认每批 6 条', () => {
  const groups = groupAcs(ACS, 2)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].length, 2)
  assert.equal(groups[1].length, 1)
})

test('提示词含页面清单、AC 清单与 acIds 约束', () => {
  const prompt = buildAcPrompt({ acs: ACS, pages: PAGES, count: 2, focus: '登录' })
  assert.match(prompt, /pg_w01｜登录页｜\/auth\/login/)
  assert.match(prompt, /AC-01｜登录成功进入首页/)
  assert.match(prompt, /acIds/)
  assert.match(prompt, /只返回 JSON/)
})

test('模型回复：合法用例保留，越界 pageId 与空 acIds 被丢弃', () => {
  const result = normalizeAcCases({
    cases: [
      { title: '正确账号登录', pageId: 'pg_w01', acIds: ['AC-01'], steps: ['打开登录页', '填写账号密码', '点击登录'], expected: ['进入首页'] },
      { title: '页面不存在', pageId: 'pg_x99', acIds: ['AC-02'], steps: ['a'], expected: [] },
      { title: '没有挂需求', pageId: 'pg_w01', acIds: [], steps: ['a'], expected: [] },
      { title: '编号不在清单', pageId: 'pg_w01', acIds: ['AC-99'], steps: ['a'], expected: [] },
    ],
    unsupported: [{ acId: 'AC-03', reason: '锁定逻辑不在页面上体现' }],
  }, { acs: ACS, pages: PAGES })
  assert.equal(result.cases.length, 1)
  assert.equal(result.cases[0].title, '正确账号登录')
  assert.deepEqual(result.cases[0].acIds, ['AC-01'])
  assert.equal(result.dropped.length, 3)
  assert.equal(result.unsupported[0].acId, 'AC-03')
})

test('没有页面或没有 AC 时明确报错', () => {
  assert.throws(() => normalizeAcCases({ cases: [] }, { acs: ACS, pages: [] }), /没有可用页面/)
  assert.throws(() => normalizeAcCases({ cases: [] }, { acs: [], pages: PAGES }), /没有可用的验收标准/)
})
