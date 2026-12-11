// 模式隔离：源码模式沿用原路径，PRD 模式落 prd/ 子目录，两者物理上不重叠。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

import { legacyCasesNameOf, designCasesPathOf, saveBasis, readBasis } from '../server/store/basis.mjs'
import { modeDir, modeFile, reportsDirOf } from '../server/store/mode-paths.mjs'
import { createProject } from '../server/store/projects.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

test('code 与 prd 的页面/用例/步骤/运行/报告路径互不重叠', async () => {
  const dir = await makeTempDir('zhice-modes-')
  try {
    await withStateDir(async () => {
      const project = await createProject({ name: '模式隔离', frontendUrl: 'http://127.0.0.1:5173', source: { kind: 'dir', path: dir } })

      const codePages = modeFile(project.id, 'design', 'pages.json', 'code')
      const prdPages = modeFile(project.id, 'design', 'pages.json', 'prd')
      assert.notEqual(codePages, prdPages)
      assert.ok(!prdPages.includes(join('design', 'pages.json')), 'PRD 页面不能落在源码模式文件上')
      assert.ok(prdPages.includes(join('design', 'prd')))

      assert.equal(modeFile(project.id, 'review', 'steps.json', 'code'), join(modeDir(project.id, 'review', 'code'), 'steps.json'))
      assert.notEqual(modeFile(project.id, 'review', 'steps.json', 'prd'), modeFile(project.id, 'review', 'steps.json', 'code'))

      await saveBasis(project.id, 'prd')
      assert.equal((await readBasis(project.id)).mode, 'prd')
      assert.ok((await designCasesPathOf(project.id)).includes(join('design', 'prd', 'cases.json')))
      assert.ok((await reportsDirOf(project.id)).includes(join('reports', 'prd')))

      await saveBasis(project.id, 'code')
      assert.equal((await designCasesPathOf(project.id)).endsWith(join('design', 'cases.json')), true)
      assert.equal((await reportsDirOf(project.id)).endsWith('reports'), true)
      // 旧 PRD 用例文件仍能被兼容读到（迁移期不丢数据）
      assert.equal(legacyCasesNameOf('prd'), 'cases.prd.json')
    })
  } finally {
    await removeDir(dir)
  }
})
