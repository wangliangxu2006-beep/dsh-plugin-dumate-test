// PRD 模式按需求项出题：页面只作落点，用例必须带 acIds，落盘到 design/prd/cases.json。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'

import { generateCases } from '../server/design/case-gen.mjs'
import { saveBasis } from '../server/store/basis.mjs'
import { saveRequirements } from '../server/design/requirements.mjs'
import { modeFile } from '../server/store/mode-paths.mjs'
import { readJson, writeJson } from '../server/store/json-file.mjs'
import { createProject } from '../server/store/projects.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

test('PRD 模式按 AC 出题，页面只作落点，结果写进 design/prd/cases.json', async () => {
  const dir = await makeTempDir('zhice-acgen-')
  try {
    await withStateDir(async () => {
      const project = await createProject({ name: '按需求出题', frontendUrl: 'http://127.0.0.1:5173', source: { kind: 'dir', path: dir } })
      await saveBasis(project.id, 'prd')
      await writeJson(modeFile(project.id, 'design', 'pages.json', 'prd'), {
        schemaVersion: 2,
        pages: [{ id: 'pg_w01', name: '登录页', route: '/auth/login' }],
      }, {})
      await saveRequirements(project.id, {
        sourceName: '登录需求.md',
        acs: [{ id: 'AC-01', text: '登录成功进入首页', checked: true }],
      }, {})

      const modelReply = {
        cases: [{
          title: '正确账号登录',
          pageId: 'pg_w01',
          acIds: ['AC-01'],
          steps: ['打开登录页', '填写账号密码', '点击登录'],
          expected: ['进入首页'],
        }],
      }
      const result = await generateCases({
        projectId: project.id,
        mode: 'fast',
        pageIds: ['pg_w01'],
        countPerPage: 2,
        deps: { callModel: async () => ({ text: JSON.stringify(modelReply) }) },
      })
      assert.equal(result.status, 'succeeded')

      const file = modeFile(project.id, 'design', 'cases.json', 'prd')
      assert.equal(existsSync(file), true, 'PRD 用例应写到 design/prd/cases.json')
      const saved = await readJson(file, null, {})
      assert.equal(saved.cases.length, 1)
      assert.deepEqual(saved.cases[0].acIds, ['AC-01'])
      assert.equal(saved.cases[0].pageId, 'pg_w01')
      // 源码模式的用例文件不应被创建
      assert.equal(existsSync(modeFile(project.id, 'design', 'cases.json', 'code')), false)
    })
  } finally {
    await removeDir(dir)
  }
})
