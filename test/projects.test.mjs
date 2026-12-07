// T08 项目管理测试：不依赖宿主，使用临时状态目录与真实 ZIP。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { crc32 } from 'node:zlib'

import { createConfirmStore } from '../server/confirm.mjs'
import { AppError } from '../server/errors.mjs'
import { projectDir, projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { pythonPath } from '../server/python/runtime.mjs'
import {
  browseDirectories,
  computeStages,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  normalizePolicy,
  normalizeProject,
  readHistory,
  updateProject,
} from '../server/store/projects.mjs'
import { deleteSecret, getSecret, hasSecret, mask, setSecret } from '../server/store/secrets.mjs'
import { DEFAULT_SETTINGS, readSettings } from '../server/store/settings.mjs'
import { createUpload } from '../server/store/upload.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'
const UPLOAD_URL = 'http://localhost/api/dumate-case-upload'

function hasCode(code) {
  return error => {
    assert.equal(error?.code, code)
    return true
  }
}

function createStubQueue(tasks = []) {
  return {
    async list() {
      return tasks
    },
    async get() {
      return null
    },
    async cancel() {
      throw new AppError('NOT_FOUND', '任务不存在。', '请刷新任务列表后重试。')
    },
  }
}

async function call(router, body) {
  const response = await router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: response.status, body: await response.json() }
}

function makeZip(files) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, content] of files) {
    const data = Buffer.from(content)
    const nameBuffer = Buffer.from(name, 'utf8')
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuffer.length, 26)
    const localEntry = Buffer.concat([local, nameBuffer, data])
    locals.push(localEntry)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBuffer.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(Buffer.concat([central, nameBuffer]))
    offset += localEntry.length
  }
  const centralDir = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralDir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralDir, end])
}

async function makeSource(prefix, files = {}) {
  const dir = await makeTempDir(prefix)
  for (const [name, content] of Object.entries(files)) {
    const target = join(dir, name)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content)
  }
  return dir
}

test('删除「商城」后「商城后台」的 project.json 与目录仍在', async () => {
  await withStateDir(async () => {
    const shopSource = await makeSource('zhice-shop-', { 'index.html': '商城首页' })
    const adminSource = await makeSource('zhice-admin-', {
      'index.html': '后台首页',
      'important.txt': '后台重要数据',
    })
    try {
      const shop = await createProject({
        name: '商城',
        source: { kind: 'dir', path: shopSource },
        frontendUrl: 'http://127.0.0.1:5173',
      })
      const admin = await createProject({
        name: '商城后台',
        source: { kind: 'dir', path: adminSource },
        frontendUrl: 'http://127.0.0.1:5174',
      })
      await mkdir(projectFile(admin.id, 'design'), { recursive: true })
      await writeFile(
        projectFile(admin.id, 'design', 'pages.json'),
        JSON.stringify({ schemaVersion: 2, pages: [{ id: 'pg_01', name: '订单列表' }] }),
      )

      await deleteProject(shop.id)

      assert.equal(existsSync(projectDir(shop.id)), false)
      assert.equal(existsSync(projectFile(admin.id, 'project.json')), true)
      assert.equal(existsSync(projectFile(admin.id, 'design', 'pages.json')), true)
      const reloaded = await getProject(admin.id)
      assert.equal(reloaded.name, '商城后台')
      assert.equal(await readFile(join(adminSource, 'important.txt'), 'utf8'), '后台重要数据')
      const raw = JSON.parse(await readFile(projectFile(admin.id, 'project.json'), 'utf8'))
      assert.equal(raw.schemaVersion, 2)
    } finally {
      await removeDir(shopSource)
      await removeDir(adminSource)
    }
  })
})

test('删除 source.kind = dir 的项目后源码目录与文件完好', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-keep-', { 'app.js': 'console.log(1)' })
    try {
      const project = await createProject({
        name: '源码保留',
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5173',
      })
      const original = project.source.path
      await deleteProject(project.id)
      assert.equal(existsSync(original), true)
      assert.equal(existsSync(join(original, 'app.js')), true)
    } finally {
      await removeDir(source)
    }
  })
})

test('项目创建校验：重名、非法前端地址、名称与源码目录不合法都失败', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-validate-', { 'index.html': '页面' })
    try {
      await createProject({
        name: '商城',
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5173',
      })
      await assert.rejects(createProject({
        name: '商城',
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5174',
      }), hasCode('BAD_INPUT'))
      await assert.rejects(createProject({
        name: '地址错误',
        source: { kind: 'dir', path: source },
        frontendUrl: 'ftp://127.0.0.1:5173',
      }), hasCode('BAD_INPUT'))
      await assert.rejects(createProject({
        name: '地址错误',
        source: { kind: 'dir', path: source },
        frontendUrl: '不是网址',
      }), hasCode('BAD_INPUT'))
      await assert.rejects(createProject({
        name: '   ',
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5173',
      }), hasCode('BAD_INPUT'))
      await assert.rejects(createProject({
        name: '长'.repeat(41),
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5173',
      }), hasCode('BAD_INPUT'))
      await assert.rejects(createProject({
        name: '源码不存在',
        source: { kind: 'dir', path: join(source, '不存在') },
        frontendUrl: 'http://127.0.0.1:5173',
      }), hasCode('BAD_INPUT'))
      await assert.rejects(createProject({
        name: '相对路径',
        source: { kind: 'dir', path: 'relative/source' },
        frontendUrl: 'http://127.0.0.1:5173',
      }), hasCode('BAD_INPUT'))
    } finally {
      await removeDir(source)
    }
  })
})

test('normalizePolicy 的 retries 缺省为 1，非法值回退 1，合法值限制在 0~3', () => {
  assert.equal(normalizePolicy({}).retries, 1)
  assert.equal(normalizePolicy({ retries: NaN }).retries, 1)
  assert.equal(normalizePolicy({ retries: 'abc' }).retries, 1)
  assert.equal(normalizePolicy({ retries: 2 }).retries, 2)
  assert.equal(normalizePolicy({ retries: 9 }).retries, 3)
  assert.equal(normalizePolicy({ retries: -1 }).retries, 0)
  assert.equal(normalizePolicy({}, { gateDefault: 'strict' }).gate, 'strict')
  assert.equal(normalizePolicy({}).gate, 'warn')
  assert.equal(normalizePolicy({ reviewTimeoutSec: 3 }).reviewTimeoutSec, 5)
  assert.equal(normalizePolicy({ reviewTimeoutSec: 999 }).reviewTimeoutSec, 600)
  assert.equal(normalizePolicy({}).reviewTimeoutSec, 60)
  assert.equal(normalizePolicy({}).autoLogin, true)
  assert.equal(normalizePolicy({ autoLogin: false }).autoLogin, false)
  assert.equal(normalizePolicy({ caseMode: 'deep' }).caseMode, 'deep')
})

test('带密码创建项目：project.json 不含明文，secrets 能读回，policy.retries 为 1', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-password-', { 'index.html': '页面' })
    const password = 'S3cret-密码-123'
    try {
      const project = await createProject({
        name: '带密码项目',
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5173',
        username: 'tester01',
        password,
      })
      const projectText = await readFile(projectFile(project.id, 'project.json'), 'utf8')
      assert.equal(projectText.includes(password), false)
      const raw = JSON.parse(projectText)
      assert.equal(raw.target.login.hasPassword, true)
      assert.equal(raw.target.login.username, 'tester01')
      assert.equal(raw.policy.retries, 1)
      assert.equal(await getSecret(`project:${project.id}:password`), password)
      const secretsText = await readFile(join(process.env.DUMATE_STATE_DIR, 'secrets.enc.json'), 'utf8')
      assert.equal(secretsText.includes(password), false)
    } finally {
      await removeDir(source)
    }
  })
})

test('deletePreview 返回大小与计数；project.delete 校验令牌，删除后目录消失', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-delete-', { 'index.html': '页面' })
    try {
      const project = await createProject({
        name: '待删除项目',
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5173',
        password: 'delete-pass-1234',
      })
      const router = createRouter({ queue: createStubQueue(), confirm: createConfirmStore() })

      const preview = await call(router, { action: 'project.deletePreview', projectId: project.id })
      assert.equal(preview.status, 200)
      assert.ok(preview.body.data.sizeBytes > 0)
      assert.equal(preview.body.data.name, '待删除项目')
      assert.equal(preview.body.data.counts.pages, 0)
      assert.ok(preview.body.data.confirmToken)
      const token = preview.body.data.confirmToken

      const noToken = await call(router, { action: 'project.delete', projectId: project.id })
      assert.equal(noToken.status, 428)
      assert.equal(noToken.body.error.code, 'CONFIRM_REQUIRED')

      const wrongToken = await call(router, {
        action: 'project.delete',
        projectId: project.id,
        confirmToken: '0'.repeat(64),
      })
      assert.equal(wrongToken.status, 428)
      assert.equal(wrongToken.body.error.code, 'CONFIRM_REQUIRED')

      const deleted = await call(router, { action: 'project.delete', projectId: project.id, confirmToken: token })
      assert.equal(deleted.status, 200)
      assert.deepEqual(deleted.body.data, { deleted: true })
      assert.equal(existsSync(projectDir(project.id)), false)
      assert.equal(existsSync(source), true)

      const again = await call(router, { action: 'project.delete', projectId: project.id, confirmToken: token })
      assert.equal(again.status, 404)
      assert.equal(again.body.error.code, 'NOT_FOUND')
    } finally {
      await removeDir(source)
    }
  })
})

test('fs.browse 只返回目录，跳过系统目录，Windows 根目录覆盖全部盘符', async () => {
  await withStateDir(async () => {
    const root = await makeTempDir('zhice-browse-')
    try {
      await mkdir(join(root, 'alpha'))
      await mkdir(join(root, 'beta'))
      await mkdir(join(root, 'System Volume Information'))
      await mkdir(join(root, '$Recycle.Bin'))
      await writeFile(join(root, 'file.txt'), '普通文件')

      const result = await browseDirectories(root)
      assert.equal(result.current, resolve(root))
      assert.equal(result.parent, dirname(resolve(root)))
      assert.deepEqual(result.dirs.map(item => item.name), ['alpha', 'beta'])
      for (const item of result.dirs) {
        assert.ok(isAbsolute(item.path))
        assert.ok(!item.name.includes('System Volume Information'))
      }
      assert.ok(!result.dirs.some(item => item.name === 'file.txt'))
      assert.ok(Array.isArray(result.roots) && result.roots.length > 0)
      if (process.platform === 'win32') {
        assert.ok(result.roots.some(item => /^[A-Z]:\\$/i.test(item)), `根目录应包含盘符：${result.roots.join('、')}`)
      } else {
        assert.deepEqual(result.roots, ['/'])
      }
      await assert.rejects(browseDirectories(join(root, '不存在')), hasCode('BAD_INPUT'))
    } finally {
      await removeDir(root)
    }
  })
})

test('上传 ZIP 后解压到 source/，project.create 把源码移动到项目内', async t => {
  if (!pythonPath()) {
    t.skip('跳过：未安装 Python')
    return
  }
  await withStateDir(async stateDir => {
    const zipBuffer = makeZip([
      ['src/App.vue', '<template><div>示例</div></template>'],
      ['README.md', '示例项目'],
    ])
    const upload = await createUpload(new Request(UPLOAD_URL, {
      method: 'POST',
      headers: { 'X-Zhice-Upload-Name': encodeURIComponent('demo.zip') },
      body: zipBuffer,
    }))
    assert.match(upload.uploadId, /^up_[a-z0-9]{10}$/)
    assert.equal(upload.fileName, 'demo.zip')
    assert.equal(upload.sizeBytes, zipBuffer.length)

    const uploadRoot = join(stateDir, 'tmp', 'uploads', upload.uploadId)
    assert.equal(existsSync(join(uploadRoot, 'source.zip')), false)
    assert.equal(await readFile(join(uploadRoot, 'source', 'README.md'), 'utf8'), '示例项目')

    const project = await createProject({
      name: '上传项目',
      source: { kind: 'zip', uploadId: upload.uploadId },
      frontendUrl: 'http://127.0.0.1:5173',
    })
    assert.equal(project.source.kind, 'zip')
    assert.equal(project.source.path, projectFile(project.id, 'source'))
    assert.equal(existsSync(join(project.source.path, 'src', 'App.vue')), true)
    assert.equal(existsSync(uploadRoot), false)
  })
})

test('history.list 能读到 project.create 记录', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-history-', { 'index.html': '页面' })
    try {
      const project = await createProject({
        name: '历史项目',
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5173',
      })
      const entries = await readHistory(project.id, 50)
      assert.equal(entries.length, 1)
      assert.equal(entries[0].type, 'project.create')
      assert.equal(entries[0].summary, '创建项目「历史项目」')

      const router = createRouter({ queue: createStubQueue(), confirm: createConfirmStore() })
      const listed = await call(router, { action: 'history.list', projectId: project.id })
      assert.equal(listed.status, 200)
      assert.equal(listed.body.data[0].type, 'project.create')
      const limited = await call(router, { action: 'history.list', projectId: project.id, limit: 1 })
      assert.equal(limited.body.data.length, 1)
      const missing = await call(router, { action: 'history.list', projectId: 'p_zzzzzzzzzz' })
      assert.equal(missing.status, 404)
      assert.equal(missing.body.error.code, 'NOT_FOUND')
    } finally {
      await removeDir(source)
    }
  })
})

test('computeStages 按 8.2 节计算配置、用例、接口、评审与报告状态', async () => {
  const base = normalizeProject({
    schemaVersion: 2,
    id: 'p_abcdefghij',
    name: '阶段项目',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    source: { kind: 'dir', path: resolve('.') },
    target: { frontendUrl: 'http://127.0.0.1:5173', backendUrl: 'http://127.0.0.1:8080' },
  })
  const pages = { pages: { schemaVersion: 2, pages: [{ id: 'pg_01' }] } }
  const confirmedCases = {
    pages: pages.pages,
    cases: { version: 2, confirmedVersion: 2, cases: [{ id: 'C-0001', included: true }] },
  }

  assert.equal(computeStages(base, {}).config.status, 'done')
  const missingName = normalizeProject({
    id: 'p_abcdefghij',
    name: '',
    source: { kind: 'dir', path: resolve('.') },
    target: { frontendUrl: 'http://127.0.0.1:5173' },
  })
  assert.equal(computeStages(missingName, {}).config.status, 'todo')
  assert.equal(computeStages(base, {}).design.status, 'todo')
  assert.equal(computeStages(base, pages).design.status, 'in_progress')
  assert.equal(computeStages(base, confirmedCases).design.status, 'done')
  assert.equal(computeStages(base, {
    ...confirmedCases,
    cases: { version: 3, confirmedVersion: 2, cases: [{ id: 'C-0001', included: true }] },
  }).design.status, 'stale')

  const unconfirmed = normalizeProject({
    id: 'p_abcdefghik',
    name: '未定稿项目',
    source: { kind: 'dir', path: resolve('.') },
    target: { frontendUrl: 'http://127.0.0.1:5173' },
  })
  assert.equal(computeStages(unconfirmed, pages).review.status, 'locked')
  assert.equal(computeStages(base, confirmedCases).review.status, 'todo')
  assert.equal(computeStages(base, {
    ...confirmedCases,
    reviewRun: { id: 'r_1', startedAt: '2026-01-02T00:00:00.000Z', finishedAt: '2026-01-02T00:01:00.000Z', target: { frontendUrl: 'http://127.0.0.1:5173' }, casesVersion: 2 },
  }).review.status, 'in_progress')
  assert.equal(computeStages(base, {
    ...confirmedCases,
    reviewRun: {
      id: 'r_1',
      startedAt: '2026-01-02T00:00:00.000Z',
      finishedAt: '2026-01-02T00:01:00.000Z',
      target: { frontendUrl: 'http://127.0.0.1:5173' },
      casesVersion: 2,
      results: { 'C-0001': { status: 'passed' } },
      summary: { executed: 1 },
    },
  }).review.status, 'done')
  assert.equal(computeStages(base, {
    ...confirmedCases,
    reviewRun: { id: 'r_1', startedAt: '2026-01-02T00:00:00.000Z', target: { frontendUrl: 'http://127.0.0.1:5173' }, casesVersion: 1 },
  }).review.status, 'stale')

  assert.equal(computeStages(base, {}).apitest.status, 'todo')
  assert.equal(computeStages(base, { catalog: { schemaVersion: 2, scannedAt: '2026-01-02T00:00:00.000Z', endpoints: [] } }).apitest.status, 'in_progress')
  assert.equal(computeStages(base, {
    catalog: { scannedAt: '2026-01-02T00:00:00.000Z' },
    apitestRun: { startedAt: '2026-01-01T23:00:00.000Z' },
  }).apitest.status, 'stale')
  assert.equal(computeStages(base, {
    catalog: { scannedAt: '2026-01-02T00:00:00.000Z' },
    apitestRun: { startedAt: '2026-01-02T01:00:00.000Z' },
  }).apitest.status, 'done')
  assert.equal(computeStages(normalizeProject({
    id: 'p_abcdefghij',
    name: '无后端',
    source: { kind: 'dir', path: resolve('.') },
    target: { frontendUrl: 'http://127.0.0.1:5173' },
  }), {}).apitest.status, 'locked')

  const run = {
    id: 'r_1',
    startedAt: '2026-01-02T00:00:00.000Z',
    target: { frontendUrl: 'http://127.0.0.1:5173' },
    casesVersion: 2,
    results: { 'C-0001': { status: 'passed' } },
    summary: { executed: 1, passRate: 1, failed: 0 },
  }
  assert.equal(computeStages(base, { cases: confirmedCases.cases, reviewRun: run }).report.status, 'todo')
  assert.equal(computeStages(base, {
    cases: confirmedCases.cases,
    reviewRun: run,
    reports: [{ reportId: 'rp_1', runId: 'r_1' }],
  }).report.status, 'done')
  assert.equal(computeStages(base, {
    cases: confirmedCases.cases,
    reviewRun: run,
    reports: [{ reportId: 'rp_1', runId: 'r_other' }],
  }).report.status, 'stale')
})

test('app.bootstrap 返回设置、项目摘要与任务数组，响应中不含明文密码', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-bootstrap-', { 'index.html': '页面' })
    const password = 'bootstrap-pass-1234'
    try {
      const project = await createProject({
        name: '启动项目',
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5173',
        password,
      })
      const settings = await readSettings()
      assert.equal(settings.schemaVersion, 2)
      assert.equal(settings.models.useHostModel, true)
      assert.equal(settings.models.concurrency, 3)
      assert.equal(settings.safety.allowWriteRequests, 'ask')
      assert.equal(settings.gateDefault, 'warn')
      assert.equal(settings.review.concurrency, 2)
      assert.deepEqual(settings.models.routing.case_fast, { primary: 'host', fallback: '' })
      assert.equal(DEFAULT_SETTINGS.schemaVersion, 2)

      const runtimeStatus = {
        ready: false,
        python: { path: '', version: '', source: '' },
        playwright: { version: '' },
        chromium: { installed: false },
        problems: ['未安装'],
      }
      const router = createRouter({
        queue: createStubQueue(),
        confirm: createConfirmStore(),
        settings: { publicSettings: async () => settings },
        runtime: { status: async () => runtimeStatus },
      })
      const boot = await call(router, { action: 'app.bootstrap' })
      assert.equal(boot.status, 200)
      const data = boot.body.data
      assert.equal(data.settings.schemaVersion, 2)
      assert.equal(data.settings.models.push, undefined)
      assert.ok(Array.isArray(data.projects))
      assert.equal(data.projects.length, 1)
      assert.equal(data.projects[0].name, '启动项目')
      assert.equal(data.projects[0].stages.config, 'done')
      assert.ok(Array.isArray(data.tasks))
      assert.deepEqual(data.runtime, runtimeStatus)
      assert.equal(JSON.stringify(boot.body).includes(password), false)

      const detail = await call(router, { action: 'project.get', projectId: project.id })
      assert.equal(detail.status, 200)
      assert.equal(detail.body.data.gate, null)
      assert.equal(detail.body.data.counts.pages, 0)
      assert.equal(detail.body.data.target.login.hasPassword, true)
      assert.equal(JSON.stringify(detail.body).includes(password), false)

      const unknown = await call(router, { action: 'project.get', projectId: 'p_zzzzzzzzzz' })
      assert.equal(unknown.status, 404)
      assert.equal(unknown.body.error.code, 'NOT_FOUND')
    } finally {
      await removeDir(source)
    }
  })
})

test('updateProject 只允许白名单字段，密码只写入凭据，目标地址变化后评审标记为 stale', async () => {
  await withStateDir(async () => {
    const source = await makeSource('zhice-update-', { 'index.html': '页面' })
    try {
      const project = await createProject({
        name: '更新项目',
        source: { kind: 'dir', path: source },
        frontendUrl: 'http://127.0.0.1:5173',
        password: 'old-pass-123456',
      })
      await mkdir(projectFile(project.id, 'design'), { recursive: true })
      await writeFile(
        projectFile(project.id, 'design', 'cases.json'),
        JSON.stringify({ schemaVersion: 2, version: 1, confirmedVersion: 1, cases: [{ id: 'C-0001', included: true }] }),
      )
      await mkdir(projectFile(project.id, 'review', 'runs', 'r_20260102T000000_a1b2'), { recursive: true })
      await writeFile(
        projectFile(project.id, 'review', 'runs', 'r_20260102T000000_a1b2', 'run.json'),
        JSON.stringify({
          schemaVersion: 2,
          id: 'r_20260102T000000_a1b2',
          startedAt: '2026-01-02T00:00:00.000Z',
          finishedAt: '2026-01-02T00:01:00.000Z',
          target: { frontendUrl: 'http://127.0.0.1:5173' },
          casesVersion: 1,
          results: { 'C-0001': { status: 'passed' } },
          summary: { executed: 1, passRate: 1, failed: 0 },
        }),
      )
      const updated = await updateProject(project.id, {
        name: '更新后的项目',
        target: {
          frontendUrl: 'http://127.0.0.1:6000',
          login: { username: 'tester02', mode: 'form' },
        },
        password: 'new-pass-123456',
        policy: { retries: 9, gate: 'strict' },
      })
      assert.equal(updated.name, '更新后的项目')
      assert.equal(updated.target.frontendUrl, 'http://127.0.0.1:6000')
      assert.equal(updated.target.login.username, 'tester02')
      assert.equal(updated.target.login.mode, 'form')
      assert.equal(updated.target.login.hasPassword, true)
      assert.equal(updated.policy.retries, 3)
      assert.equal(updated.policy.gate, 'strict')
      assert.equal(updated.stages.review.status, 'stale')
      assert.equal(await getSecret(`project:${project.id}:password`), 'new-pass-123456')
      const history = await readHistory(project.id, 50)
      assert.equal(history[0].type, 'project.update')

      await assert.rejects(updateProject(project.id, {
        target: { frontendUrl: 'file:///tmp/x' },
        password: 'should-not-apply',
      }), hasCode('BAD_INPUT'))
      assert.equal(await getSecret(`project:${project.id}:password`), 'new-pass-123456')

      await assert.rejects(updateProject(project.id, { source: { kind: 'zip' } }), hasCode('BAD_INPUT'))
      await assert.rejects(updateProject(project.id, { target: { frontendUrl: 'file:///tmp/x' } }), hasCode('BAD_INPUT'))
      const projects = await listProjects()
      assert.equal(projects.length, 1)
      assert.equal(projects[0].name, '更新后的项目')
    } finally {
      await removeDir(source)
    }
  })
})

test('凭据加密存储：文件里没有明文，mask 打码，deleteSecret 按前缀删除', async () => {
  await withStateDir(async stateDir => {
    const apiKey = 'sk-abcdefgh12345678'
    await setSecret('model:mdl_test:apiKey', apiKey)
    const text = await readFile(join(stateDir, 'secrets.enc.json'), 'utf8')
    assert.equal(text.includes(apiKey), false)
    assert.equal(await getSecret('model:mdl_test:apiKey'), apiKey)
    assert.equal(await hasSecret('model:mdl_test:apiKey'), true)
    assert.equal(mask('12345678'), '****')
    assert.equal(mask('123456789'), '1234****6789')
    assert.equal(await deleteSecret('model:mdl_test:'), 1)
    assert.equal(await hasSecret('model:mdl_test:apiKey'), false)
    assert.equal(await getSecret('model:mdl_test:apiKey'), null)
  })
})
