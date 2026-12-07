// T13 用例编辑、模板与导出测试：不依赖宿主，使用临时状态目录与真实 Python（可用时）。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { buildCasesCsv, casesDownload } from '../server/design/export.mjs'
import { handleTemplateRequest, parseTemplate, readTemplate } from '../server/design/template.mjs'
import { projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { pythonPath } from '../server/python/runtime.mjs'
import { readJson } from '../server/store/json-file.mjs'
import { computeStages, createProject, getProject, getProjectData } from '../server/store/projects.mjs'
import { withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'
const TEMPLATE_URL = 'http://localhost/api/dumate-case-template'

const PAGES = [{
  id: 'pg_01',
  name: '订单列表',
  route: '/orders',
  routeSource: 'router',
  sourceFile: 'src/views/OrderList.vue',
  kind: 'frontend',
  controls: { buttons: ['查询'], inputs: ['订单号'] },
  apis: ['/api/orders'],
  selected: true,
  manual: false,
}]

function createStubQueue() {
  return {
    async list() { return [] },
    async get() { return null },
    async cancel() { return null },
  }
}

function createRouterForTest() {
  return createRouter({ queue: createStubQueue() })
}

async function createCaseProject(stateDir) {
  return await createProject({
    name: '用例编辑项目',
    source: { kind: 'dir', path: stateDir },
    frontendUrl: 'http://127.0.0.1:5173',
  })
}

async function call(router, body) {
  const response = await router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: response.status, body: await response.json() }
}

async function readCasesFile(projectId) {
  return await readJson(projectFile(projectId, 'design', 'cases.json'), null)
}

function newCase(overrides = {}) {
  return {
    title: '按订单号查询能筛出对应订单',
    priority: 'P1',
    category: '功能',
    precondition: '已用测试账号登录',
    steps: ['打开「订单列表」页面', '在订单号输入框输入一个已存在的订单号', '点击「查询」按钮'],
    expected: ['列表只显示该订单号对应的记录', '页面没有出现错误提示'],
    negative: false,
    pageId: 'pg_01',
    ...overrides,
  }
}

test('updateCases 支持增删改与纳入/排除，版本递增且删除的编号不复用', async () => {
  await withStateDir(async stateDir => {
    const project = await createCaseProject(stateDir)
    const router = createRouterForTest()

    const first = await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'add', case: newCase() }],
    })
    assert.equal(first.status, 200)
    assert.equal(first.body.data.version, 1)
    assert.equal(first.body.data.cases.length, 1)
    assert.equal(first.body.data.cases[0].id, 'C-0001')
    assert.equal(first.body.data.cases[0].origin, 'manual')
    assert.equal(first.body.data.cases[0].edited, false)
    assert.equal(first.body.data.cases[0].included, true)
    assert.deepEqual(first.body.data.cases[0].steps, newCase().steps)

    const second = await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{
        type: 'add',
        case: newCase({
          title: '在用户管理里新增一个用户',
          steps: '打开「用户管理」页面\n点击「新增」按钮\n填写用户名',
          expected: '页面提示新增成功',
        }),
      }],
    })
    assert.equal(second.body.data.version, 2)
    assert.equal(second.body.data.cases[1].id, 'C-0002')
    assert.deepEqual(second.body.data.cases[1].steps, ['打开「用户管理」页面', '点击「新增」按钮', '填写用户名'])
    assert.deepEqual(second.body.data.cases[1].expected, ['页面提示新增成功'])

    const edited = await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'edit', caseId: 'C-0001', case: { title: '按订单号查询能筛出指定订单', priority: 'P0' } }],
    })
    assert.equal(edited.body.data.version, 3)
    assert.equal(edited.body.data.cases[0].title, '按订单号查询能筛出指定订单')
    assert.equal(edited.body.data.cases[0].priority, 'P0')
    assert.equal(edited.body.data.cases[0].edited, true)

    const excluded = await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'exclude', caseId: 'C-0002' }],
    })
    assert.equal(excluded.body.data.version, 4)
    assert.equal(excluded.body.data.cases[1].included, false)

    const included = await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'include', caseId: 'C-0002' }],
    })
    assert.equal(included.body.data.version, 5)
    assert.equal(included.body.data.cases[1].included, true)

    const deleted = await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'delete', caseId: 'C-0002' }],
    })
    assert.equal(deleted.body.data.version, 6)
    assert.deepEqual(deleted.body.data.cases.map(item => item.id), ['C-0001'])

    const addedAgain = await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'add', case: newCase({ title: '删除后新增的用例编号不回退' }) }],
    })
    assert.equal(addedAgain.body.data.version, 7)
    assert.deepEqual(addedAgain.body.data.cases.map(item => item.id), ['C-0001', 'C-0003'])

    const stored = await readCasesFile(project.id)
    assert.equal(stored.version, 7)
    assert.equal(stored.nextNumber, 4)

    const missing = await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'delete', caseId: 'C-0099' }],
    })
    assert.equal(missing.status, 404)
    assert.equal(missing.body.error.code, 'NOT_FOUND')
    assert.ok(missing.body.error.message.includes('C-0099'))
    assert.ok(missing.body.error.message.includes('C-0001'))
    assert.equal((await readCasesFile(project.id)).version, 7, '失败的操作不应写盘')
  })
})

test('confirm 要求至少一条纳入用例；定稿后再编辑用例阶段变为 stale', async () => {
  await withStateDir(async stateDir => {
    const project = await createCaseProject(stateDir)
    const router = createRouterForTest()

    await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'add', case: newCase() }],
    })
    await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'exclude', caseId: 'C-0001' }],
    })

    const blocked = await call(router, { action: 'design.confirm', projectId: project.id })
    assert.equal(blocked.status, 400)
    assert.equal(blocked.body.error.code, 'BAD_INPUT')
    assert.ok(blocked.body.error.message.includes('至少要保留 1 条纳入评审的用例'))

    await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'include', caseId: 'C-0001' }],
    })
    const confirmed = await call(router, { action: 'design.confirm', projectId: project.id })
    assert.equal(confirmed.status, 200)
    assert.equal(confirmed.body.data.confirmedVersion, 3)

    const storedAfterConfirm = await readCasesFile(project.id)
    assert.equal(storedAfterConfirm.confirmedVersion, storedAfterConfirm.version)

    const confirmedProject = await getProject(project.id)
    assert.equal(confirmedProject.stages.design.confirmedVersion, 3)
    assert.ok(confirmedProject.stages.design.confirmedAt.length > 0)

    const doneStages = computeStages(confirmedProject, await getProjectData(project.id))
    assert.equal(doneStages.design.status, 'done')

    const edited = await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'edit', caseId: 'C-0001', case: { title: '定稿之后又修改了用例标题' } }],
    })
    const storedAfterEdit = await readCasesFile(project.id)
    assert.ok(storedAfterEdit.version > storedAfterEdit.confirmedVersion)
    assert.equal(edited.body.data.version, storedAfterEdit.version)

    const staleStages = computeStages(await getProject(project.id), await getProjectData(project.id))
    assert.equal(staleStages.design.status, 'stale')
  })
})

test('CSV 以 BOM 开头，含逗号、双引号、换行的字段按 RFC 4180 转义', () => {
  const title = '含逗号,和"引号"以及\n换行的标题'
  const casesFile = {
    schemaVersion: 2,
    version: 1,
    confirmedVersion: 0,
    nextNumber: 2,
    cases: [{
      id: 'C-0001',
      pageId: 'pg_01',
      title,
      priority: 'P1',
      category: '功能',
      precondition: '',
      steps: ['打开「订单列表」页面', '点击「查询」按钮'],
      expected: ['列表显示对应记录'],
      negative: false,
      origin: 'manual',
      edited: false,
      included: true,
    }],
  }

  const csv = buildCasesCsv({ project: { name: '示例项目' }, pages: PAGES, casesFile, template: null })
  const buffer = Buffer.from(csv, 'utf8')
  assert.equal(csv.charCodeAt(0), 0xFEFF)
  assert.deepEqual([...buffer.subarray(0, 3)], [0xEF, 0xBB, 0xBF])
  assert.equal(
    csv.slice(1).split('\r\n')[0],
    '用例编号,页面,标题,优先级,类别,前置条件,操作步骤,预期结果',
  )
  assert.ok(csv.includes('"含逗号,和""引号""以及\n换行的标题"'), '逗号、双引号和换行应被引号包裹并转义')
  assert.ok(csv.includes('"1. 打开「订单列表」页面\n2. 点击「查询」按钮"'), '步骤应带编号并用换行连接')
  assert.ok(csv.includes('1. 列表显示对应记录'), '预期结果应带编号')
  assert.ok(csv.endsWith('\r\n'), '行尾应为 CRLF')
})

test('模板解析返回列映射，保存后 CSV 按模板列顺序输出', async t => {
  if (!pythonPath()) {
    t.skip('跳过：未安装 Python')
    return
  }
  await withStateDir(async stateDir => {
    const project = await createCaseProject(stateDir)
    const router = createRouterForTest()
    const templateText = '标题,优先级,操作步骤,预期结果\n按订单号查询,P1,打开页面,显示结果\n'

    const parsed = await parseTemplate(Buffer.from(templateText, 'utf8'), '用例模板.csv')
    assert.deepEqual(parsed.headers, ['标题', '优先级', '操作步骤', '预期结果'])
    assert.deepEqual(parsed.unmapped, [])
    assert.deepEqual(parsed.columns.map(item => item.field), ['title', 'priority', 'steps', 'expected'])

    const saved = await call(router, {
      action: 'design.updateTemplate',
      projectId: project.id,
      template: parsed,
    })
    assert.equal(saved.status, 200)
    assert.deepEqual(saved.body.data.columns.map(item => item.field), ['title', 'priority', 'steps', 'expected'])
    assert.ok(saved.body.data.savedAt.length > 0)
    assert.ok((await readTemplate(project.id)) !== null)

    await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'add', case: newCase() }],
    })

    const download = await casesDownload(project.id)
    assert.equal(download.contentType, 'text/csv; charset=utf-8')
    assert.ok(download.fileName.endsWith('.csv'))
    const csv = download.body.toString('utf8')
    assert.equal(csv.slice(1).split('\r\n')[0], '标题,优先级,操作步骤,预期结果')
    assert.ok(csv.includes('按订单号查询能筛出对应订单,P1,"1. 打开「订单列表」页面'))
  })
})

test('模板路由从请求头读取文件名并返回列映射', async t => {
  if (!pythonPath()) {
    t.skip('跳过：未安装 Python')
    return
  }
  const templateText = '标题,优先级,操作步骤,预期结果\n'
  const request = new Request(TEMPLATE_URL, {
    method: 'POST',
    headers: { 'X-Zhice-Template-Name': encodeURIComponent('业务模板.csv') },
    body: templateText,
  })
  const result = await handleTemplateRequest(request)
  assert.equal(result.fileName, '业务模板.csv')
  assert.deepEqual(result.columns.map(item => item.field), ['title', 'priority', 'steps', 'expected'])

  const defaultName = await handleTemplateRequest(new Request(TEMPLATE_URL, {
    method: 'POST',
    body: templateText,
  }))
  assert.equal(defaultName.fileName, 'template.csv')
})

test('GET download=cases 经 router 返回 200 与 BOM 开头的附件', async () => {
  await withStateDir(async stateDir => {
    const project = await createCaseProject(stateDir)
    const router = createRouterForTest()
    await call(router, {
      action: 'design.updateCases',
      projectId: project.id,
      ops: [{ type: 'add', case: newCase() }],
    })

    const response = await router.handle(new Request(
      `${WORKBENCH}?download=cases&projectId=${project.id}&format=csv`,
    ))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'text/csv; charset=utf-8')
    assert.ok((response.headers.get('content-disposition') || '').startsWith('attachment'))
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const buffer = Buffer.from(await response.arrayBuffer())
    assert.deepEqual([...buffer.subarray(0, 3)], [0xEF, 0xBB, 0xBF])

    const unsupported = await router.handle(new Request(
      `${WORKBENCH}?download=report&projectId=${project.id}&format=html`,
    ))
    assert.equal(unsupported.status, 400)
    assert.equal((await unsupported.json()).error.code, 'BAD_INPUT')
  })
})
