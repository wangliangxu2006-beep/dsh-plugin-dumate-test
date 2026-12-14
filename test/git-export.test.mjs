// T25 导出到源码目录 / 本地 Git 提交测试。
// 全部使用真实 git 与临时仓库；不访问远端，不产生任何推送。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

import { createConfirmStore } from '../server/confirm.mjs'
import { AppError } from '../server/errors.mjs'
import {
  gitExportHandlers,
  previewExport,
  runExport,
} from '../server/integrations/git-export.mjs'
import { projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { writeJson } from '../server/store/json-file.mjs'
import { readHistory } from '../server/store/projects.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'
const PROJECT_ID = 'p_git0000001'
const REPORT_ID = 'rp_20261207T101010_abcd'
const COMMIT_MESSAGE = 'test(zhice): 更新自动化测试用例与报告'

function createLogger() {
  const record = () => undefined
  return { debug: record, info: record, warn: record, err: record }
}

const log = createLogger()

function isCode(error, code) {
  return error instanceof AppError && error.code === code
}

function isBadInput(error) {
  return isCode(error, 'BAD_INPUT')
}

function git(cwd, args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8' })
}

function gitText(cwd, args) {
  const result = git(cwd, args)
  assert.equal(
    result.status,
    0,
    `git ${args.join(' ')} 失败：${result.stderr || result.stdout || ''}`,
  )
  return result.stdout.trim()
}

async function makeRepo() {
  const dir = await makeTempDir('zhice-git-repo-')
  gitText(dir, ['init'])
  gitText(dir, ['config', 'user.email', 'zhice-test@example.com'])
  gitText(dir, ['config', 'user.name', 'zhice test'])
  gitText(dir, ['config', 'commit.gpgsign', 'false'])
  gitText(dir, ['config', 'core.quotepath', 'false'])
  await writeFile(join(dir, 'README.md'), '# 初始仓库\n', 'utf8')
  gitText(dir, ['add', '--', 'README.md'])
  gitText(dir, ['commit', '-m', '初始提交'])
  return dir
}

async function withRepo(fn) {
  const dir = await makeRepo()
  try {
    return await fn(dir)
  } finally {
    await removeDir(dir)
  }
}

async function writeFixture(repoDir, options = {}) {
  const now = '2026-12-07T10:00:00.000Z'
  await writeJson(projectFile(PROJECT_ID, 'project.json'), {
    schemaVersion: 2,
    id: PROJECT_ID,
    name: 'Git 导出测试项目',
    createdAt: now,
    updatedAt: now,
    source: options.source ?? { kind: 'dir', path: repoDir },
    target: { frontendUrl: 'http://127.0.0.1:5173' },
    policy: { gate: 'off', caseMode: 'fast', reviewTimeoutSec: 60, retries: 1, autoLogin: true },
    stages: {},
  })
  await writeJson(projectFile(PROJECT_ID, 'design', 'pages.json'), {
    schemaVersion: 2,
    pages: [{ id: 'pg_01', name: '登录页', route: '/login', kind: 'frontend', selected: true }],
  })
  await writeJson(projectFile(PROJECT_ID, 'design', 'cases.json'), {
    schemaVersion: 2,
    version: 1,
    confirmedVersion: 1,
    nextNumber: 2,
    cases: [{
      id: 'C-0001',
      pageId: 'pg_01',
      title: '登录页可以正常打开',
      priority: 'P1',
      category: '功能',
      precondition: '服务已启动',
      steps: ['打开登录页'],
      expected: ['显示登录表单'],
      negative: false,
      origin: 'manual',
      edited: false,
      included: true,
    }],
  })
  const reportDir = projectFile(PROJECT_ID, 'reports', REPORT_ID)
  await writeJson(join(reportDir, 'report.json'), {
    schemaVersion: 2,
    id: REPORT_ID,
    projectId: PROJECT_ID,
    run: { id: 'r_20261207T101010_abcd' },
    generatedAt: '2026-12-07T10:10:10.000Z',
    withAi: false,
    summary: { raw: { passRate: 1, executed: 1, failed: 0 } },
  })
  await writeFile(
    join(reportDir, 'report.html'),
    '<!doctype html><html><body><h1>智测工坊报告</h1></body></html>',
    'utf8',
  )
}

function createStubQueue() {
  return {
    async list() { return [] },
    async get() { return null },
    async cancel() { return null },
  }
}

function call(router, body) {
  return router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
}

test('导出子目录越界、绝对路径或 ZIP 项目都返回 BAD_INPUT', async () => {
  await withStateDir(async () => {
    await withRepo(async repo => {
      await writeFixture(repo)

      await assert.rejects(
        () => previewExport({ projectId: PROJECT_ID, kinds: ['cases'], subdir: '../outside' }),
        isBadInput,
        'subdir 为 ../outside 时应返回 BAD_INPUT',
      )
      await assert.rejects(
        () => runExport({ projectId: PROJECT_ID, kinds: ['cases'], subdir: '../outside' }),
        isBadInput,
        'runExport 也必须拒绝越界子目录',
      )
      await assert.rejects(
        () => previewExport({ projectId: PROJECT_ID, kinds: ['cases'], subdir: 'C:\\abs' }),
        isBadInput,
        '盘符绝对路径应返回 BAD_INPUT',
      )
      await assert.rejects(
        () => previewExport({ projectId: PROJECT_ID, kinds: ['cases'], subdir: resolve(repo, '..') }),
        isBadInput,
        '绝对路径应返回 BAD_INPUT',
      )

      await writeFixture(repo, { source: { kind: 'zip', path: repo } })
      await assert.rejects(
        () => previewExport({ projectId: PROJECT_ID, kinds: ['cases'] }),
        error => isBadInput(error) && error.message.includes('上传 ZIP'),
        'ZIP 项目应提示不能导出到源码目录',
      )
      assert.equal(existsSync(join(repo, 'tests')), false, '拒绝时不应在源码目录创建文件')
    })
  })
})

test('目标分支已存在时拒绝提交且不改变原分支', async () => {
  await withStateDir(async () => {
    await withRepo(async repo => {
      await writeFixture(repo)
      const originalBranch = gitText(repo, ['branch', '--show-current'])
      const originalHead = gitText(repo, ['rev-parse', 'HEAD'])
      gitText(repo, ['branch', 'feature-x'])

      await assert.rejects(
        () => runExport({
          projectId: PROJECT_ID,
          kinds: ['cases'],
          commit: true,
          branch: 'feature-x',
        }),
        error => isBadInput(error) && error.message.includes('已存在'),
        '目标分支已存在时应返回 BAD_INPUT',
      )

      assert.equal(gitText(repo, ['rev-parse', 'HEAD']), originalHead, '原分支的提交不应变化')
      assert.equal(gitText(repo, ['branch', '--show-current']), originalBranch, '当前分支不应变化')
      assert.equal(
        gitText(repo, ['rev-parse', '--verify', 'refs/heads/feature-x']),
        originalHead,
        '已存在的分支不应被移动',
      )
    })
  })
})

test('工作区有目标目录以外的改动时只提交目标子目录且保留外部改动', async () => {
  await withStateDir(async () => {
    await withRepo(async repo => {
      await writeFixture(repo)
      await writeFile(join(repo, 'README.md'), '# 被修改过的初始仓库\n', 'utf8')

      const result = await runExport({ projectId: PROJECT_ID, kinds: ['cases'], commit: true })
      assert.ok(result.commit, '目标目录以外的改动不应阻止提交')
      const names = gitText(repo, ['log', '-1', '--name-only', '--pretty=format:'])
        .split(/\r?\n/)
        .filter(Boolean)
      assert.deepEqual(names, ['tests/zhice/cases.csv'], '提交里应只包含目标子目录文件，不含 README.md')
      const status = gitText(repo, ['status', '--porcelain=v1'])
      assert.ok(status.includes('README.md'), '目标目录以外的本地改动应原样保留')
    })
  })
})

test('目标子目录内的已有改动不影响提交', async () => {
  await withStateDir(async () => {
    await withRepo(async repo => {
      await writeFixture(repo)
      await mkdir(join(repo, 'tests', 'zhice'), { recursive: true })
      await writeFile(join(repo, 'tests', 'zhice', '已有文件.txt'), '之前的内容\n', 'utf8')

      const result = await runExport({ projectId: PROJECT_ID, kinds: ['cases'], commit: true })
      assert.ok(result.commit, '目标目录内的改动不应阻止提交')
      const names = gitText(repo, ['log', '-1', '--name-only', '--pretty=format:'])
        .split(/\r?\n/)
        .filter(Boolean)
      assert.ok(names.includes('tests/zhice/已有文件.txt'), '目标子目录里的已有文件应一并提交')
    })
  })
})

test('正常提交只包含目标子目录并按新分支提交', async () => {
  await withStateDir(async () => {
    await withRepo(async repo => {
      await writeFixture(repo)
      const originalReadme = await readFile(join(repo, 'README.md'), 'utf8')

      const result = await runExport({
        projectId: PROJECT_ID,
        kinds: ['cases', 'report'],
        commit: true,
        branch: 'zhice/test',
      })
      assert.deepEqual(result.written, ['cases.csv', 'report.html'])
      assert.equal(result.commit.branch, 'zhice/test')
      assert.match(result.commit.sha, /^[0-9a-f]{40}$/)
      assert.equal(gitText(repo, ['branch', '--show-current']), 'zhice/test')

      const names = gitText(repo, ['log', '-1', '--name-only', '--pretty=format:'])
        .split(/\r?\n/)
        .filter(Boolean)
      assert.ok(names.length >= 2, '提交里应包含两个导出文件')
      for (const name of names) {
        assert.ok(name.startsWith('tests/zhice/'), `提交里出现了目标目录以外的文件：${name}`)
      }
      assert.equal(gitText(repo, ['log', '-1', '--pretty=format:%s']), COMMIT_MESSAGE)
      assert.equal(gitText(repo, ['status', '--porcelain']), '', '提交后工作区应干净')
      assert.equal(await readFile(join(repo, 'README.md'), 'utf8'), originalReadme)

      const csv = await readFile(join(repo, 'tests', 'zhice', 'cases.csv'), 'utf8')
      assert.ok(csv.startsWith('\uFEFF'), '用例 CSV 应带 UTF-8 BOM')
      const html = await readFile(join(repo, 'tests', 'zhice', 'report.html'), 'utf8')
      assert.ok(html.includes('智测工坊'), '报告 HTML 应复制最近一份报告')

      const history = await readHistory(PROJECT_ID, 20)
      assert.ok(history.some(item => item.type === 'gitExport.run'), '成功导出后应写项目历史')
    })
  })
})

test('不勾选提交时只写文件、不产生提交', async () => {
  await withStateDir(async () => {
    await withRepo(async repo => {
      await writeFixture(repo)
      const before = gitText(repo, ['rev-parse', 'HEAD'])

      const result = await runExport({ projectId: PROJECT_ID, kinds: ['cases'], commit: false })
      assert.deepEqual(result.written, ['cases.csv'])
      assert.equal(result.commit, undefined)
      assert.equal(existsSync(join(repo, 'tests', 'zhice', 'cases.csv')), true)

      const status = gitText(repo, ['status', '--porcelain', '--untracked-files=all'])
      assert.match(status, /\?\? tests\/zhice\/cases\.csv/, '导出的文件应处于未跟踪状态')
      assert.equal(gitText(repo, ['rev-parse', 'HEAD']), before, '不勾选提交时不应产生提交')
    })
  })
})

test('确认令牌：无令牌或错误令牌返回 CONFIRM_REQUIRED，正确令牌可执行', async () => {
  await withStateDir(async () => {
    await withRepo(async repo => {
      await writeFixture(repo)
      const confirm = createConfirmStore()
      const handlers = gitExportHandlers({ confirm, log })

      await assert.rejects(
        () => handlers['gitExport.run'].handler({ projectId: PROJECT_ID, kinds: ['cases'] }),
        error => isCode(error, 'CONFIRM_REQUIRED'),
        '不带令牌应返回 CONFIRM_REQUIRED',
      )
      await assert.rejects(
        () => handlers['gitExport.run'].handler({
          projectId: PROJECT_ID,
          kinds: ['cases'],
          confirmToken: 'bad-token',
        }),
        error => isCode(error, 'CONFIRM_REQUIRED'),
        '错误令牌应返回 CONFIRM_REQUIRED',
      )

      const preview = await handlers['gitExport.preview'].handler({
        projectId: PROJECT_ID,
        kinds: ['cases'],
        commit: false,
      })
      assert.equal(typeof preview.confirmToken, 'string')
      assert.ok(preview.confirmToken.length > 0)
      assert.equal(existsSync(join(repo, 'tests')), false, '预览不应写入任何文件')

      const result = await handlers['gitExport.run'].handler({
        projectId: PROJECT_ID,
        kinds: ['cases'],
        commit: false,
        confirmToken: preview.confirmToken,
      })
      assert.deepEqual(result.written, ['cases.csv'])
      assert.equal(existsSync(join(repo, 'tests', 'zhice', 'cases.csv')), true)
    })
  })
})

test('路由端到端：preview 返回令牌，run 写入文件', async () => {
  await withStateDir(async () => {
    await withRepo(async repo => {
      await writeFixture(repo)
      const router = createRouter({
        confirm: createConfirmStore(),
        queue: createStubQueue(),
        log,
      })

      let response = await call(router, {
        action: 'gitExport.preview',
        projectId: PROJECT_ID,
        kinds: ['cases', 'report'],
        commit: false,
        subdir: 'tests/zhice',
      })
      assert.equal(response.status, 200)
      let body = await response.json()
      assert.equal(body.ok, true)
      assert.equal(typeof body.data.confirmToken, 'string')
      assert.ok(body.data.confirmToken.length > 0)
      assert.equal(existsSync(join(repo, 'tests')), false, '预览不应写入任何文件')

      response = await call(router, {
        action: 'gitExport.run',
        projectId: PROJECT_ID,
        kinds: ['cases', 'report'],
        commit: false,
        subdir: 'tests/zhice',
        confirmToken: body.data.confirmToken,
      })
      assert.equal(response.status, 200)
      body = await response.json()
      assert.equal(body.ok, true)
      assert.deepEqual(body.data.written, ['cases.csv', 'report.html'])
      assert.equal(existsSync(join(repo, 'tests', 'zhice', 'cases.csv')), true)
      assert.equal(existsSync(join(repo, 'tests', 'zhice', 'report.html')), true)
    })
  })
})

test('模块源码不包含远端推送、specs 导出或强制重置分支的参数', async () => {
  const source = await readFile(new URL('../server/integrations/git-export.mjs', import.meta.url), 'utf8')
  assert.equal(source.toLowerCase().includes('push'), false, '不应出现任何推送调用')
  assert.equal(source.includes('specs'), false, '不应保留 specs 导出项')
  const forceResetFlag = new RegExp('checkout' + '\\s+-B')
  assert.equal(forceResetFlag.test(source), false, '不得使用强制重置分支的参数')
})
