// T32 验收测试：旧版数据检测与导入（旧文件不删除、密码不明文）。
// 只用 Node 内置 test / assert，不依赖宿主与 npm 包（R1）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { currentLogFile } from '../server/log.mjs'
import { detectLegacyData, importLegacyData, MARKER_FILE_NAME } from '../server/migrate-v1.mjs'
import { listCustomModels } from '../server/models/custom.mjs'
import { readUsage } from '../server/models/usage.mjs'
import { createRouter } from '../server/router.mjs'
import { listProjects, readCases } from '../server/store/projects.mjs'
import { getSecret } from '../server/store/secrets.mjs'
import { readSettings } from '../server/store/settings.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HARNESS_DIR = ['harness', 'home'].join('-')
const LEGACY_STATE = 'test-center-state.json'
const LEGACY_MODELS = 'dumate-models.json'
const LEGACY_USAGE = 'dumate-model-usage.json'
const LEGACY_CREDS = '.test-center-creds.local.json'
const LEGACY_GITEE = 'gitee-config.json'
const WORKBENCH = 'http://localhost/api/dumate-workbench'
const PASSWORD = '旧密码-Passw0rd!123'
const API_KEY = 'sk-legacy-secret-key-0001'
const GITEE_URL = 'https://gitee.com/acme/projects/906742/tests/test_cases'
const GITEE_TOKEN = 'gitee-token-abcdef123'

async function writeLegacyFixture(root, options = {}) {
  const harnessHomeDir = join(root, 'runtime', HARNESS_DIR)
  const workbenchJobsDir = join(root, 'runs', 'workbench-jobs')
  const sourceA = join(root, 'sources', 'shop-a')
  const sourceB = join(root, 'sources', 'shop-b')
  for (const dir of [harnessHomeDir, workbenchJobsDir, sourceA, sourceB]) await mkdir(dir, { recursive: true })

  const state = {
    initialized: true,
    activeProjectId: 'proj-a',
    projects: [
      {
        id: 'proj-a',
        meta: { name: '旧项目A', sourceDir: sourceA },
        env: {
          frontendUrl: 'http://127.0.0.1:5173',
          backendUrl: 'http://127.0.0.1:8080',
          username: 'tester01',
          hasPassword: true,
          accounts: [{ id: 'acc-1', username: 'tester01', role: '默认账号', hasPassword: true }],
          activeAccountId: 'acc-1',
        },
        design: {
          modules: [{
            id: 'mod-1',
            name: '订单',
            cases: [
              {
                id: 'TC-001',
                title: '按订单号查询能筛出对应订单',
                priority: 'P0',
                category: '功能',
                precondition: '已用测试账号登录',
                steps: '1. 打开「订单列表」页面\n2. 在订单号输入框输入已存在的订单号\n3. 点击「查询」按钮',
                expected: '1. 列表只显示该订单号对应的记录\n- 页面没有出现错误提示',
              },
              {
                id: 'TC-002',
                title: '不存在的订单号显示空状态',
                priority: 'P3',
                category: '其他类别',
                steps: '1. 打开订单列表\n2、输入不存在的订单号',
                expected: '页面显示「暂无数据」',
              },
            ],
          }],
        },
      },
      { id: 'proj-b', meta: { name: '旧项目B', sourceDir: sourceB }, env: { frontendUrl: 'http://127.0.0.1:5174' } },
    ],
  }
  const models = {
    version: 1,
    activeModelId: 'm-1',
    models: [{
      id: 'm-1', name: '旧模型', baseUrl: 'https://api.example.com/v1',
      model: 'deepseek-chat', apiKey: API_KEY, enabled: true, tokenLimit: 1000, quotaReset: 'monthly',
    }],
  }
  const usage = options.usage ?? {
    version: 1,
    byModelId: { 'm-1': { promptTokens: 120, completionTokens: 80, totalTokens: 200, requestCount: 3 } },
  }
  const creds = { 'proj:proj-a:password': PASSWORD, 'envProfile:env-default:password': '另一个密码-xyz' }
  const gitee = { projectUrl: GITEE_URL, accessToken: GITEE_TOKEN, branch: 'release', enterpriseName: '示例企业' }

  const files = {
    state: join(harnessHomeDir, LEGACY_STATE),
    models: join(harnessHomeDir, LEGACY_MODELS),
    usage: join(harnessHomeDir, LEGACY_USAGE),
    creds: join(harnessHomeDir, LEGACY_CREDS),
    gitee: join(workbenchJobsDir, LEGACY_GITEE),
  }
  await writeFile(files.state, JSON.stringify(state, null, 2), 'utf8')
  await writeFile(files.models, JSON.stringify(models, null, 2), 'utf8')
  await writeFile(files.usage, JSON.stringify(usage, null, 2), 'utf8')
  await writeFile(files.creds, JSON.stringify(creds, null, 2), 'utf8')
  await writeFile(files.gitee, JSON.stringify(gitee, null, 2), 'utf8')
  return { root, harnessHomeDir, workbenchJobsDir, sourceA, sourceB, files }
}

async function withLegacyFixture(fn, options = {}) {
  const root = await makeTempDir('zhice-legacy-')
  try {
    const fixture = await writeLegacyFixture(root, options)
    return await withStateDir(async stateDir => await fn({ ...fixture, stateDir }))
  } finally {
    await removeDir(root)
  }
}

function createStubQueue() {
  return {
    async list() { return [] },
    async get() { return null },
    async cancel() { return null },
  }
}

function createTestRouter(migrate) {
  return createRouter({
    queue: createStubQueue(),
    runtime: {
      status: async () => ({
        ready: false,
        python: { path: '', version: '', source: '' },
        playwright: { version: '' },
        chromium: { installed: false },
        problems: ['未安装'],
      }),
    },
    migrate,
  })
}

async function post(router, body) {
  const response = await router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: response.status, body: await response.json() }
}

test('检测旧版数据：识别 2 个项目和 1 个模型', async () => {
  await withLegacyFixture(async ({ harnessHomeDir, workbenchJobsDir }) => {
    const detection = await detectLegacyData({ harnessHomeDir, workbenchJobsDir })
    assert.equal(detection.found, true)
    assert.equal(detection.counts.projects, 2)
    assert.equal(detection.counts.models, 1)
    assert.equal(detection.dirs.harnessHomeDir, harnessHomeDir)
    assert.equal(detection.dirs.workbenchJobsDir, workbenchJobsDir)
    assert.equal(detection.files.state.projects.length, 2)
    assert.ok(detection.files.models && detection.files.usage && detection.files.creds && detection.files.gitee)
  })
})

test('导入旧版数据：项目、账号、用例、模型、用量与仓库配置都写入新状态目录', async () => {
  await withLegacyFixture(async ({ harnessHomeDir, workbenchJobsDir, stateDir, sourceA }) => {
    const result = await importLegacyData({ harnessHomeDir, workbenchJobsDir })
    assert.equal(result.imported.projects, 2)
    assert.equal(result.imported.cases, 2)
    assert.equal(result.imported.models, 1)
    assert.equal(result.imported.usage, 1)
    assert.equal(result.imported.repo, true)
    assert.equal(result.writtenMarker, true)
    assert.deepEqual(result.skipped, [])

    const projects = await listProjects()
    assert.equal(projects.length, 2)
    const projectA = projects.find(item => item.name === '旧项目A')
    assert.ok(projectA, '导入后应能读到旧项目A')
    assert.equal(projectA.source.path, await realpath(sourceA))
    assert.equal(projectA.target.frontendUrl, 'http://127.0.0.1:5173')
    assert.equal(projectA.target.backendUrl, 'http://127.0.0.1:8080')
    assert.equal(projectA.target.login.username, 'tester01')
    assert.equal(projectA.target.login.hasPassword, true)

    const casesFile = await readCases(projectA.id)
    assert.equal(casesFile.cases.length, 2)
    assert.equal(casesFile.nextNumber, 3)
    assert.deepEqual(casesFile.cases.map(item => item.id), ['C-0001', 'C-0002'])
    const first = casesFile.cases[0]
    assert.equal(first.origin, 'import')
    assert.equal(first.included, true)
    assert.equal(first.priority, 'P0')
    assert.deepEqual(first.steps, ['打开「订单列表」页面', '在订单号输入框输入已存在的订单号', '点击「查询」按钮'])
    assert.deepEqual(first.expected, ['列表只显示该订单号对应的记录', '页面没有出现错误提示'])
    assert.equal(casesFile.cases[1].priority, 'P1')
    assert.equal(casesFile.cases[1].category, '功能')

    assert.equal(await getSecret(`project:${projectA.id}:password`), PASSWORD)
    const secretsText = await readFile(join(stateDir, 'secrets.enc.json'), 'utf8')
    assert.equal(secretsText.includes(PASSWORD), false, 'secrets.enc.json 不得出现明文密码')
    const projectText = await readFile(join(stateDir, 'projects', projectA.id, 'project.json'), 'utf8')
    assert.equal(projectText.includes(PASSWORD), false, 'project.json 不得出现明文密码')

    const models = await listCustomModels()
    assert.equal(models.length, 1)
    assert.equal(models[0].name, '旧模型')
    assert.equal(models[0].limit.tokens, 1000)
    assert.equal(models[0].limit.reset, 'monthly')
    const modelsText = await readFile(join(stateDir, 'models.json'), 'utf8')
    assert.equal(modelsText.includes(API_KEY), false, 'models.json 不得出现明文 API Key')
    assert.equal(await getSecret(`model:${models[0].id}:apiKey`), API_KEY)

    const usage = await readUsage()
    const usageEntry = usage.byModel[`custom:${models[0].id}`]
    assert.ok(usageEntry, '用量应记到导入后的模型上')
    assert.equal(usageEntry.total.prompt, 120)
    assert.equal(usageEntry.total.completion, 80)
    assert.equal(usageEntry.total.requests, 0)
    assert.deepEqual(usageEntry.daily, {})

    const settings = await readSettings()
    assert.equal(settings.repo.platform, 'gitee')
    assert.equal(settings.repo.url, GITEE_URL)
    assert.equal(settings.repo.defaultBranch, 'release')
    assert.equal(settings.repo.hasToken, true)
    assert.equal(await getSecret('repo:token'), GITEE_TOKEN)
  })
})

test('用量只按 total 累计：旧记录只有 totalTokens 时也能识别', async () => {
  const usage = { version: 1, byModelId: { 'm-1': { totalTokens: 200, requestCount: 3 } } }
  await withLegacyFixture(async ({ harnessHomeDir, workbenchJobsDir }) => {
    const result = await importLegacyData({ harnessHomeDir, workbenchJobsDir })
    assert.equal(result.imported.usage, 1)
    const models = await listCustomModels()
    const file = await readUsage()
    const entry = file.byModel[`custom:${models[0].id}`]
    assert.ok(entry)
    assert.equal(entry.total.prompt + entry.total.completion, 200)
    assert.equal(entry.total.requests, 0, 'requests 不迁移')
  }, { usage })
})

test('导入后旧文件全部保留，并写出 MIGRATED_TO_V2.txt 说明文件', async () => {
  await withLegacyFixture(async ({ harnessHomeDir, workbenchJobsDir, files }) => {
    const entries = Object.entries(files)
    const before = new Map()
    for (const [key, file] of entries) before.set(key, await readFile(file, 'utf8'))

    const result = await importLegacyData({ harnessHomeDir, workbenchJobsDir })
    assert.equal(result.writtenMarker, true)

    for (const [key, file] of entries) {
      const info = await stat(file)
      assert.equal(info.isFile(), true, `旧文件应保留：${key}`)
      assert.equal(await readFile(file, 'utf8'), before.get(key), `旧文件不应被改动：${key}`)
    }
    const markerPath = join(harnessHomeDir, MARKER_FILE_NAME)
    assert.equal(existsSync(markerPath), true, '旧目录应写出迁移说明文件')
    const markerText = await readFile(markerPath, 'utf8')
    assert.ok(markerText.includes('旧'), '迁移说明应说明旧数据')
    assert.ok(markerText.includes('保留'), '迁移说明应说明旧文件保留')
    const names = await readdir(harnessHomeDir)
    assert.equal(names.some(name => name.includes('.corrupt-')), false, '旧文件不应被改名备份')
  })
})

test('旧版 JSON 损坏时按不存在处理，只记 warn，不改动旧文件', async () => {
  const root = await makeTempDir('zhice-legacy-bad-')
  try {
    const harnessHomeDir = join(root, 'runtime', HARNESS_DIR)
    const workbenchJobsDir = join(root, 'runs', 'workbench-jobs')
    await mkdir(harnessHomeDir, { recursive: true })
    await mkdir(workbenchJobsDir, { recursive: true })
    const broken = join(harnessHomeDir, LEGACY_STATE)
    await writeFile(broken, '{bad json', 'utf8')

    await withStateDir(async stateDir => {
      const detection = await detectLegacyData({ harnessHomeDir, workbenchJobsDir })
      assert.equal(detection.found, false)
      assert.equal(detection.counts.projects, 0)
      assert.equal(detection.counts.models, 0)
      assert.equal(await readFile(broken, 'utf8'), '{bad json', '损坏文件必须保持原样')
      const names = await readdir(harnessHomeDir)
      assert.equal(names.some(name => name.includes('.corrupt-')), false, '不得把旧文件改名备份')
      const logText = await readFile(join(stateDir, 'logs', currentLogFile()), 'utf8')
      assert.ok(logText.includes('旧版数据文件不是合法 JSON'), '读取失败必须记录 warn 日志')
    })
  } finally {
    await removeDir(root)
  }
})

test('重复导入不会新增重名项目，并记录跳过原因', async () => {
  await withLegacyFixture(async ({ harnessHomeDir, workbenchJobsDir }) => {
    const first = await importLegacyData({ harnessHomeDir, workbenchJobsDir })
    assert.equal(first.imported.projects, 2)

    const second = await importLegacyData({ harnessHomeDir, workbenchJobsDir })
    assert.equal(second.imported.projects, 0)
    assert.ok(second.skipped.length > 0, '重复导入应记录跳过原因')
    assert.ok(second.skipped.some(reason => reason.includes('同名项目')))
    assert.equal((await listProjects()).length, 2)

    const usage = await readUsage()
    const total = Object.values(usage.byModel)
      .reduce((sum, entry) => sum + entry.total.prompt + entry.total.completion, 0)
    assert.equal(total, 200, '重复导入不得重复累计用量')

    const detection = await detectLegacyData({ harnessHomeDir, workbenchJobsDir })
    assert.equal(detection.migrated, true, '导入完成后应能识别出迁移说明文件')
  })
})

test('导入完成后 app.bootstrap 不再提示旧数据', async () => {
  await withLegacyFixture(async ({ harnessHomeDir, workbenchJobsDir }) => {
    const result = await importLegacyData({ harnessHomeDir, workbenchJobsDir })
    assert.equal(result.imported.projects, 2)
    const router = createTestRouter({ harnessHomeDir, workbenchJobsDir })
    const boot = await post(router, { action: 'app.bootstrap' })
    assert.equal(boot.status, 200)
    assert.deepEqual(boot.body.data.legacy, { found: false })
  })
})

test('migrate.dismiss 后 app.bootstrap 不再返回旧数据提示', async () => {
  await withLegacyFixture(async ({ harnessHomeDir, workbenchJobsDir }) => {
    const detection = await detectLegacyData({ harnessHomeDir, workbenchJobsDir })
    assert.equal(detection.found, true)
    const router = createTestRouter({ harnessHomeDir, workbenchJobsDir })

    const dismissed = await post(router, { action: 'migrate.dismiss' })
    assert.equal(dismissed.status, 200)
    assert.equal(dismissed.body.data.legacyDismissed, true)
    assert.equal((await readSettings()).ui.legacyDismissed, true)

    const boot = await post(router, { action: 'app.bootstrap' })
    assert.equal(boot.status, 200)
    assert.deepEqual(boot.body.data.legacy, { found: false })
  })
})

test('未 dismiss 时 app.bootstrap 返回 legacy 计数', async () => {
  await withLegacyFixture(async ({ harnessHomeDir, workbenchJobsDir }) => {
    const router = createTestRouter({ harnessHomeDir, workbenchJobsDir })
    const boot = await post(router, { action: 'app.bootstrap' })
    assert.equal(boot.status, 200)
    assert.deepEqual(boot.body.data.legacy, { found: true, projects: 2, models: 1 })
  })
})

test('前端提示条、manifest 顺序与构建产物一致', async () => {
  const banner = await readFile(join(ROOT, 'client', 'src', '45-legacy-banner.js'), 'utf8')
  for (const text of ['legacy.import', 'legacy.dismiss', '发现旧版数据', 'MIGRATED_TO_V2.txt']) {
    assert.ok(banner.includes(text), `提示条缺少：${text}`)
  }
  const manifest = JSON.parse(await readFile(join(ROOT, 'client', 'manifest.json'), 'utf8'))
  const indexOf = name => manifest.files.indexOf(name)
  assert.ok(indexOf('45-legacy-banner.js') > indexOf('41-settings-more.js'), '45 应排在 41 之后')
  assert.ok(indexOf('45-legacy-banner.js') < indexOf('50-dialogs.js'), '45 应排在 50 之前')

  const shell = await readFile(join(ROOT, 'client', 'src', '20-shell.js'), 'utf8')
  assert.ok(shell.includes('LegacyBanner'), '20-shell.js 需要渲染旧数据提示条')
  const shellLines = shell.split('\n').length - (shell.endsWith('\n') ? 1 : 0)
  assert.ok(shellLines <= 500, `20-shell.js 有 ${shellLines} 行，超过 500 行上限`)

  const client = await readFile(join(ROOT, 'client.js'), 'utf8')
  assert.ok(client.includes('发现旧版数据'), 'client.js 缺少旧数据提示文案')
  assert.ok(client.includes('legacy.import'), 'client.js 缺少 legacy.import')

  const routerSource = await readFile(join(ROOT, 'server', 'router.mjs'), 'utf8')
  assert.ok(routerSource.includes('detectLegacyData'), 'app.bootstrap 需要使用 detectLegacyData')
  const router = createTestRouter({})
  for (const action of ['migrate.status', 'migrate.import', 'migrate.dismiss']) {
    assert.equal(typeof router.routes[action]?.handler, 'function', `router 需要登记 ${action}`)
  }

  const built = spawnSync(process.execPath, [join(ROOT, 'scripts', 'build-client.mjs'), '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  assert.equal(built.status, 0, `client.js 与源文件不一致：\n${built.stderr || built.stdout}`)
})
