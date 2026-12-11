// 需求覆盖：分母是勾选的验收标准，分子按用例 acIds 反查；缺哪几条要能列出来。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { computeCoverage } from '../server/design/coverage.mjs'

const requirements = {
  acs: [
    { id: 'AC-01', text: '登录成功进入首页', checked: true },
    { id: 'AC-02', text: '密码错误给出提示', checked: true },
    { id: 'AC-03', text: '未勾选的这条不算分母', checked: false },
  ],
}

test('覆盖：按勾选的 AC 计算比例并列出未覆盖编号', () => {
  const coverage = computeCoverage(requirements, {
    cases: [
      { id: 'P-0001', included: true, acIds: ['AC-01'] },
      { id: 'P-0002', included: true, acIds: ['AC-01', 'AC-02'] },
      { id: 'P-0003', included: false, acIds: ['AC-02'] },
    ],
  })
  assert.equal(coverage.total, 2)
  assert.equal(coverage.covered, 2)
  assert.equal(coverage.rate, 1)
  assert.deepEqual(coverage.uncovered, [])
})

test('覆盖：漏掉的 AC 会出现在 uncovered，没有挂 AC 的用例单独列出', () => {
  const coverage = computeCoverage(requirements, {
    cases: [
      { id: 'P-0001', included: true, acIds: ['AC-01'] },
      { id: 'P-0002', included: true, acIds: [] },
    ],
  })
  assert.equal(coverage.total, 2)
  assert.equal(coverage.covered, 1)
  assert.equal(coverage.rate, 0.5)
  assert.deepEqual(coverage.uncovered, ['AC-02'])
  assert.deepEqual(coverage.casesWithoutAc, ['P-0002'])
})

test('覆盖：没有需求时视为 100%，不误报缺口', () => {
  const coverage = computeCoverage({ acs: [] }, { cases: [{ id: 'C-0001', included: true }] })
  assert.equal(coverage.total, 0)
  assert.equal(coverage.rate, 1)
  assert.deepEqual(coverage.uncovered, [])
})
