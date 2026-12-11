// T28 第一步验收测试：S1 配置页与 D1～D8 对话框。
// 只用 Node 内置 test / assert，不依赖宿主与 npm 包（R1）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_SRC = join(ROOT, 'client', 'src')
const MANIFEST = join(ROOT, 'client', 'manifest.json')
const CLIENT_JS = join(ROOT, 'client.js')
const BUILD_SCRIPT = join(ROOT, 'scripts', 'build-client.mjs')

const COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/
const EMOJI_PATTERN = /\p{Extended_Pictographic}/u

function readText(file) {
  return readFileSync(file, 'utf8').replace(/\r\n?/g, '\n')
}

function countLines(text) {
  if (text === '') return 0
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
}

function readManifest() {
  return JSON.parse(readText(MANIFEST))
}

function source(name) {
  return readText(join(CLIENT_SRC, name))
}

function allSources() {
  return readManifest().files.map(name => ({ name, text: source(name) }))
}

/** 收集源码里出现的 data-zc-id 与 zcId 值（含模板字符串的前缀部分）。 */
function collectZcIds(text) {
  const found = []
  const patterns = [
    /"data-zc-id"\s*:\s*[`"]([^`"]+)[`"]/g,
    /\bzcId\s*:\s*[`"]([^`"]+)[`"]/g,
  ]
  for (const pattern of patterns) {
    let match = pattern.exec(text)
    while (match !== null) {
      found.push(match[1])
      match = pattern.exec(text)
    }
  }
  return found
}

const REQUIRED_ZC_IDS = [
  'cfg.save',
  'cfg.pickDir',
  'cfg.uploadZip',
  'cfg.testConnection',
  'task.stop',
  'task.log',
  'nav.newProject',
  'nav.project',
  'nav.step',
  'top.settings',
  'top.runtime',
]

const DIALOG_NAMES = [
  'NewProjectDialog',
  'DeleteProjectDialog',
  'DirectoryPickerDialog',
  'WriteConfirmDialog',
  'DefectDialog',
  'GitExportDialog',
  'BalanceConsentDialog',
  'ManualVerdictDialog',
]

test('构建一致性检查通过（client.js 与源文件一致）', () => {
  const result = spawnSync(process.execPath, [BUILD_SCRIPT, '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, `build-client.mjs --check 失败：\n${result.stderr || result.stdout}`)
})

test('7.5 控件表本步涉及的 data-zc-id 都能在源文件中找到', () => {
  const ids = collectZcIds(allSources().map(item => item.text).join('\n'))
  for (const required of REQUIRED_ZC_IDS) {
    const hit = ids.some(value => value === required || value.startsWith(`${required}.`))
    assert.ok(hit, `源文件缺少 data-zc-id：${required}`)
  }
})

test('配置页定义 ConfigPage 与 ProjectForm，对话框定义 D1～D8 八个组件', () => {
  const config = source('30-config.js')
  for (const signature of [
    'function ConfigPage(',
    'function ProjectForm(',
    'STEP_PAGES.config = ConfigPage;',
    'STEP_ACTIONS.config = function ConfigActions(',
    'var CONFIG_FORM_REF = { submit: null };',
  ]) {
    assert.ok(config.includes(signature), `30-config.js 缺少：${signature}`)
  }
  const dialogs = source('50-dialogs.js')
  for (const name of DIALOG_NAMES) {
    assert.ok(dialogs.includes(`function ${name}(`), `50-dialogs.js 缺少函数：${name}`)
  }
})

test('新文件不超过 500 行、无字面颜色、无 emoji', () => {
  for (const name of ['30-config.js', '50-dialogs.js']) {
    const text = source(name)
    const lines = countLines(text)
    assert.ok(lines <= 500, `client/src/${name} 有 ${lines} 行，超过 500 行上限（R7）`)
    const colorLine = text.split('\n').findIndex(line => COLOR_PATTERN.test(line))
    assert.equal(colorLine, -1, `${name}:${colorLine + 1} 出现字面颜色值（R9）`)
    assert.equal(EMOJI_PATTERN.test(text), false, `${name} 出现 emoji（R8）`)
  }
})

test('manifest 顺序把 30-config.js 放在 21-taskbar.js 之后、50-dialogs.js 放在 99-register.js 之前', () => {
  const files = readManifest().files
  const indexOf = name => files.indexOf(name)
  assert.ok(indexOf('30-config.js') >= 0, 'manifest 缺少 30-config.js')
  assert.ok(indexOf('50-dialogs.js') >= 0, 'manifest 缺少 50-dialogs.js')
  assert.ok(
    indexOf('30-config.js') > indexOf('21-taskbar.js'),
    '30-config.js 应排在 21-taskbar.js 之后',
  )
  assert.ok(
    indexOf('50-dialogs.js') > indexOf('30-config.js'),
    '50-dialogs.js 应排在 30-config.js 之后',
  )
  assert.ok(
    indexOf('50-dialogs.js') < indexOf('99-register.js'),
    '50-dialogs.js 应排在 99-register.js 之前',
  )
})

test('client.js 包含欢迎页与配置页文案', () => {
  const client = readText(CLIENT_JS)
  for (const text of [
    '开始第一个测试项目',
    '新建项目',
    '测试连接',
    '保存',
    '还没检查过连接',
    '已保存，留空不变',
    '这次接口测试将发送',
    '不会推送到远端',
  ]) {
    assert.ok(client.includes(text), `client.js 缺少文案「${text}」`)
  }
})

test('切换项目路径不触发 project.testConnection（只有配置页与对话框会用到）', () => {
  const offenders = []
  for (const item of allSources()) {
    if (item.name === '30-config.js' || item.name === '50-dialogs.js') continue
    if (item.text.includes('project.testConnection')) offenders.push(item.name)
  }
  assert.deepEqual(offenders, [], `这些文件不应调用 project.testConnection：${offenders.join('、')}`)
  assert.equal(source('20-shell.js').includes('project.testConnection'), false, '20-shell.js 不得调用 project.testConnection')
})

// ---- T28 第二步：S2 用例页（页面清单 + 用例表 + 用例编辑抽屉）----

const DESIGN_ZC_IDS = [
  'design.scan',
  'design.addPage',
  'design.generate',
  'design.addCase',
  'design.exportCsv',
  'design.confirm',
  'design.bulk.include',
  'design.bulk.exclude',
  'design.bulk.delete',
  'design.searchPages',
  'design.searchCases',
  'design.filterPage',
  'design.filterPriority',
  'design.filterOrigin',
  'design.pageItem',
  'design.caseRow',
]

const DESIGN_SOURCES = ['31-design-pages.js', '32-design-cases.js', '33-case-editor.js']

test('S2 用例页的 data-zc-id 都能在源文件中找到', () => {
  const ids = collectZcIds(allSources().map(item => item.text).join('\n'))
  for (const required of DESIGN_ZC_IDS) {
    const hit = ids.some(value => value === required || value.startsWith(`${required}.`))
    assert.ok(hit, `源文件缺少 data-zc-id：${required}`)
  }
})

test('用例页、用例表与编辑抽屉的组件与注册都存在', () => {
  const pages = source('31-design-pages.js')
  for (const signature of [
    'function DesignPage(',
    'function PageList(',
    'var DESIGN_ACTIONS = { generate: null, confirm: null, state: null };',
    'STEP_PAGES.design = DesignPage;',
    'STEP_ACTIONS.design = function DesignActions(',
  ]) {
    assert.ok(pages.includes(signature), `31-design-pages.js 缺少：${signature}`)
  }
  assert.ok(source('32-design-cases.js').includes('function CasesPanel('), '32-design-cases.js 缺少 CasesPanel')
  assert.ok(source('32-design-cases.js').includes('function GenerateDialog('), '32-design-cases.js 缺少 GenerateDialog')
  assert.ok(source('33-case-editor.js').includes('function CaseEditorDrawer('), '33-case-editor.js 缺少 CaseEditorDrawer')
})

test('manifest 把 31/32/33 依次排在 30 之后、50 之前', () => {
  const files = readManifest().files
  const indexOf = name => files.indexOf(name)
  for (const name of DESIGN_SOURCES) {
    assert.ok(indexOf(name) >= 0, `manifest 缺少 ${name}`)
  }
  assert.ok(indexOf('31-design-pages.js') > indexOf('30-config.js'), '31 应排在 30 之后')
  assert.ok(indexOf('32-design-cases.js') > indexOf('31-design-pages.js'), '32 应排在 31 之后')
  assert.ok(indexOf('33-case-editor.js') > indexOf('32-design-cases.js'), '33 应排在 32 之后')
  assert.ok(indexOf('33-case-editor.js') < indexOf('50-dialogs.js'), '33 应排在 50 之前')
})

test('S2 新文件不超过 500 行、无字面颜色、无 emoji、无禁用词', () => {
  const forbidden = [
    'test' + '-agent',
    'harness' + '-home',
    '\u4e1d\u6ed1',
    '\u9ad8\u8d28\u91cf',
    '100' + '%',
    '\u6c38\u4e45\u5c4f\u853d',
  ]
  for (const name of DESIGN_SOURCES) {
    const text = source(name)
    const lines = countLines(text)
    assert.ok(lines <= 500, `client/src/${name} 有 ${lines} 行，超过 500 行上限（R7）`)
    const colorLine = text.split('\n').findIndex(line => COLOR_PATTERN.test(line))
    assert.equal(colorLine, -1, `${name}:${colorLine + 1} 出现字面颜色值（R9）`)
    assert.equal(EMOJI_PATTERN.test(text), false, `${name} 出现 emoji（R8）`)
    for (const term of forbidden) {
      assert.equal(text.includes(term), false, `${name} 出现禁用词「${term}」（R8）`)
    }
  }
})

test('生成用例参数带 pageIds / mode / countPerPage，用例操作覆盖全部类型', () => {
  const cases = source('32-design-cases.js')
  assert.match(
    cases,
    /api\("design\.generate",\s*\{[\s\S]*?pageIds[\s\S]*?mode[\s\S]*?countPerPage/,
    'design.generate 的参数应包含 pageIds、mode、countPerPage',
  )
  const all = allSources().map(item => item.text).join('\n')
  for (const type of ['add', 'edit', 'delete', 'include', 'exclude']) {
    assert.ok(
      all.includes(`type: "${type}"`),
      `design.updateCases 的 ops 缺少类型：${type}`,
    )
  }
})

test('生成对话框保留「已有用例会保留，新用例追加在后面。」与 S2 状态文案', () => {
  const cases = source('32-design-cases.js')
  assert.ok(cases.includes('已有用例会保留，新用例追加在后面。'), '生成对话框缺少追加提示文案')
  assert.ok(cases.includes('正在为 '), '生成中提示应显示页面进度')
  // 状态文案按出题模式分流：源码模式在 31，PRD 模式的走查文案在 31b；两边都要说到。
  const pages = source('31-design-pages.js') + source('31b-design-mode.js')
  for (const text of ['还没有扫描页面', '没有识别到页面', '识别到 ', '还没有走查页面', '走查建页']) {
    assert.ok(pages.includes(text), `S2 状态文案缺「${text}」（31 或 31b）`)
  }
  assert.ok(readText(CLIENT_JS).includes('已有用例会保留，新用例追加在后面。'), 'client.js 缺少追加提示文案')
})

// ---- T28 第三步：S3 接口页 + S4 评审页 ----

const API_REVIEW_SOURCES = ['34-apitest.js', '35-review.js']

const API_REVIEW_ZC_IDS = [
  'api.scan',
  'api.run',
  'api.diagnose',
  'gate.override',
  'review.genSteps',
  'review.run',
  'review.rerunFailed',
  'review.detail.verdict',
  'review.detail.defect',
  'review.detail.rerun',
  'review.detail.aiFix',
]

test('S3/S4 的 data-zc-id 都能在源文件中找到（详情抽屉的 id 先出现在调用参数中）', () => {
  const texts = allSources().map(item => item.text).join('\n')
  const ids = collectZcIds(texts)
  for (const required of API_REVIEW_ZC_IDS) {
    const hit = ids.some(value => value === required || value.startsWith(`${required}.`))
      || texts.includes(`"${required}"`)
      || texts.includes(`'${required}'`)
    assert.ok(hit, `源文件缺少 data-zc-id：${required}`)
  }
})

test('S3 接口页与 S4 评审页的组件、兜底与注册都存在', () => {
  const api = source('34-apitest.js')
  for (const signature of [
    'function ApiTestPage(',
    'function ApiEndpointDrawer(',
    'function GateOverrideDialog(',
    'STEP_PAGES.apitest = ApiTestPage;',
    'STEP_ACTIONS.apitest = function ApiTestActions(',
  ]) {
    assert.ok(api.includes(signature), `34-apitest.js 缺少：${signature}`)
  }
  const review = source('35-review.js')
  for (const signature of [
    'function ReviewPage(',
    'var REVIEW_DETAIL_ZC_IDS = Object.freeze(',
    'typeof ReviewDetailDrawer === "function"',
    'h(Empty, { title: "详情组件将在后续接入" })',
    'STEP_PAGES.review = ReviewPage;',
    'STEP_ACTIONS.review = function ReviewActions(',
  ]) {
    assert.ok(review.includes(signature), `35-review.js 缺少：${signature}`)
  }
  for (const detailId of ['review.detail.verdict', 'review.detail.defect', 'review.detail.rerun', 'review.detail.aiFix']) {
    assert.ok(review.includes(`"${detailId}"`), `35-review.js 的详情抽屉调用参数缺少：${detailId}`)
  }
})

test('manifest 把 34/35 依次排在 33 之后、50 之前', () => {
  const files = readManifest().files
  const indexOf = name => files.indexOf(name)
  for (const name of API_REVIEW_SOURCES) {
    assert.ok(indexOf(name) >= 0, `manifest 缺少 ${name}`)
  }
  assert.ok(indexOf('34-apitest.js') > indexOf('33-case-editor.js'), '34 应排在 33 之后')
  assert.ok(indexOf('35-review.js') > indexOf('34-apitest.js'), '35 应排在 34 之后')
  assert.ok(indexOf('35-review.js') < indexOf('50-dialogs.js'), '35 应排在 50 之前')
})

test('S3/S4 新文件不超过 500 行、无字面颜色、无 emoji、无禁用词', () => {
  const forbidden = [
    'test' + '-agent',
    'harness' + '-home',
    '\u4e1d\u6ed1',
    '\u9ad8\u8d28\u91cf',
    '100' + '%',
    '\u6c38\u4e45\u5c4f\u853d',
  ]
  for (const name of API_REVIEW_SOURCES) {
    const text = source(name)
    const lines = countLines(text)
    assert.ok(lines <= 500, `client/src/${name} 有 ${lines} 行，超过 500 行上限（R7）`)
    const colorLine = text.split('\n').findIndex(line => COLOR_PATTERN.test(line))
    assert.equal(colorLine, -1, `${name}:${colorLine + 1} 出现字面颜色值（R9）`)
    assert.equal(EMOJI_PATTERN.test(text), false, `${name} 出现 emoji（R8）`)
    for (const term of forbidden) {
      assert.equal(text.includes(term), false, `${name} 出现禁用词「${term}」（R8）`)
    }
  }
})

test('S3/S4 关键文案齐全', () => {
  const api = source('34-apitest.js')
  for (const text of ['这个项目没有填写后端地址', '没有识别到接口']) {
    assert.ok(api.includes(text), `34-apitest.js 缺少状态文案「${text}」`)
  }
  const review = source('35-review.js')
  for (const text of ['用例还没有定稿', '开始评审', '生成执行步骤', '只重跑失败的']) {
    assert.ok(review.includes(text), `35-review.js 缺少文案「${text}」`)
  }
  const client = readText(CLIENT_JS)
  for (const text of ['这个项目没有填写后端地址', '用例还没有定稿', '只重跑失败的']) {
    assert.ok(client.includes(text), `client.js 缺少文案「${text}」`)
  }
})

test('后端登记只读 action apitest.getCatalog，返回 catalog / cases / latestRun', () => {
  const router = readText(join(ROOT, 'server', 'router.mjs'))
  assert.ok(router.includes("'apitest.getCatalog'") || router.includes('apitest.getCatalog'),
    'server/router.mjs 未登记 apitest.getCatalog')
  assert.ok(router.includes('apitestCatalogHandlers'), 'server/router.mjs 未挂载 apitestCatalogHandlers')
  const reader = readText(join(ROOT, 'server', 'apitest', 'catalog-read.mjs'))
  for (const text of [
    'export async function getCatalog(',
    "kind: 'sync'",
    'catalog',
    'cases',
    'latestRun',
  ]) {
    assert.ok(reader.includes(text), `catalog-read.mjs 缺少：${text}`)
  }
})

// ---- T28 第四步：S4 评审详情抽屉 + S5 报告页 ----

const DETAIL_REPORT_SOURCES = ['36-review-detail.js', '37-report.js']

// 7.5 控件表全量 ID。nav.step / design.bulk / report.download / set.* 用前缀匹配覆盖。
// set.* 属于 T29 设置页，T29 已补齐，必须能在 client/src 中找到。
const FULL_CONTROL_ZC_IDS = [
  'nav.newProject',
  'nav.project',
  'nav.projectMenu.delete',
  'nav.step',
  'top.settings',
  'top.runtime',
  'cfg.save',
  'cfg.pickDir',
  'cfg.uploadZip',
  'cfg.testConnection',
  'design.scan',
  'design.addPage',
  'design.generate',
  'design.addCase',
  'design.exportCsv',
  'design.confirm',
  'design.bulk.include',
  'design.bulk.exclude',
  'design.bulk.delete',
  'api.scan',
  'api.run',
  'api.diagnose',
  'gate.override',
  'review.genSteps',
  'review.run',
  'review.rerunFailed',
  'review.detail.rerun',
  'review.detail.aiFix',
  'review.detail.verdict',
  'review.detail.defect',
  'report.generate',
  'report.download.html',
  'report.download.zip',
  'report.export',
  'task.stop',
  'task.log',
  'set.models.add',
  'set.models.test',
  'set.models.hostConsent',
  'set.runtime.install',
  'set.repo.test',
]

test('7.5 控件表全量 data-zc-id 覆盖（含 T29 设置页 set.*）', () => {
  const texts = allSources().map(item => item.text).join('\n')
  const ids = collectZcIds(texts)
  for (const required of FULL_CONTROL_ZC_IDS) {
    const hit = ids.some(value => value === required || value.startsWith(`${required}.`))
      || texts.includes(`"${required}"`)
      || texts.includes(`'${required}'`)
    assert.ok(hit, `源文件缺少 data-zc-id：${required}`)
  }
  for (const prefix of ['nav.step', 'design.bulk', 'report.download']) {
    assert.ok(
      ids.some(value => value.startsWith(`${prefix}.`)),
      `源文件缺少 ${prefix}.* 形式的 data-zc-id`,
    )
  }
})

test('S4 详情抽屉与 S5 报告页的函数与注册都存在', () => {
  const detail = source('36-review-detail.js')
  assert.ok(detail.includes('function ReviewDetailDrawer('), '36-review-detail.js 缺少 ReviewDetailDrawer')
  const report = source('37-report.js')
  assert.ok(report.includes('function ReportPage('), '37-report.js 缺少 ReportPage')
  assert.ok(report.includes('STEP_PAGES.report = ReportPage;'), '37-report.js 缺少 STEP_PAGES.report 注册')
  assert.ok(report.includes('STEP_ACTIONS.report = function ReportActions('), '37-report.js 缺少 STEP_ACTIONS.report')
})

test('manifest 把 36/37 依次排在 35 之后、50 之前', () => {
  const files = readManifest().files
  const indexOf = name => files.indexOf(name)
  for (const name of DETAIL_REPORT_SOURCES) {
    assert.ok(indexOf(name) >= 0, `manifest 缺少 ${name}`)
  }
  assert.ok(indexOf('36-review-detail.js') > indexOf('35-review.js'), '36 应排在 35 之后')
  assert.ok(indexOf('37-report.js') > indexOf('36-review-detail.js'), '37 应排在 36 之后')
  assert.ok(indexOf('37-report.js') < indexOf('50-dialogs.js'), '37 应排在 50 之前')
})

test('S4/S5 新文件不超过 500 行、无字面颜色、无 emoji、无禁用词', () => {
  const forbidden = [
    'test' + '-agent',
    'harness' + '-home',
    '\u4e1d\u6ed1',
    '\u9ad8\u8d28\u91cf',
    '100' + '%',
    '\u6c38\u4e45\u5c4f\u853d',
  ]
  for (const name of DETAIL_REPORT_SOURCES) {
    const text = source(name)
    const lines = countLines(text)
    assert.ok(lines <= 500, `client/src/${name} 有 ${lines} 行，超过 500 行上限（R7）`)
    const colorLine = text.split('\n').findIndex(line => COLOR_PATTERN.test(line))
    assert.equal(colorLine, -1, `${name}:${colorLine + 1} 出现字面颜色值（R9）`)
    assert.equal(EMOJI_PATTERN.test(text), false, `${name} 出现 emoji（R8）`)
    for (const term of forbidden) {
      assert.equal(text.includes(term), false, `${name} 出现禁用词「${term}」（R8）`)
    }
  }
})

test('S4/S5 关键文案齐全', () => {
  const detail = source('36-review-detail.js')
  for (const text of ['人工改判', '本步没有截图', '无录像']) {
    assert.ok(detail.includes(text), `36-review-detail.js 缺少文案「${text}」`)
  }
  const report = source('37-report.js')
  for (const text of ['还没有生成报告', '至少有一次评审运行后才能生成报告', '报告预览']) {
    assert.ok(report.includes(text), `37-report.js 缺少文案「${text}」`)
  }
  const client = readText(CLIENT_JS)
  for (const text of ['人工改判', '本步没有截图', '无录像', '还没有生成报告', '报告预览']) {
    assert.ok(client.includes(text), `client.js 缺少文案「${text}」`)
  }
})

test('报告预览的 iframe 使用空 sandbox，且不放开脚本或同源权限', () => {
  const report = source('37-report.js')
  assert.match(report, /sandbox:\s*""/, '37-report.js 的 iframe sandbox 必须为空字符串')
  assert.equal(report.includes('allow-scripts'), false, '37-report.js 不得出现 allow-scripts')
  assert.equal(report.includes('allow-same-origin'), false, '37-report.js 不得出现 allow-same-origin')
})

test('review.detail.* 四个控件 id 都定义在 36-review-detail.js 中', () => {
  const detail = source('36-review-detail.js')
  for (const id of [
    'review.detail.verdict',
    'review.detail.defect',
    'review.detail.rerun',
    'review.detail.aiFix',
  ]) {
    assert.ok(detail.includes(`"${id}"`), '36-review-detail.js 缺少控件 id：' + id)
  }
})

// ---- T29 设置页（模型 / 运行环境 / 代码仓库与缺陷平台 / 安全规则）----

const SETTINGS_SOURCES = ['40-settings.js', '41-settings-more.js']
const SETTINGS_ZC_IDS = [
  'set.models.add',
  'set.models.test',
  'set.models.hostConsent',
  'set.runtime.install',
  'set.repo.test',
]

test('设置页四个页签的组件函数都在 40/41 源文件中定义', () => {
  const all = SETTINGS_SOURCES.map(name => source(name)).join('\n')
  for (const signature of [
    'function SettingsDialog(',
    'function SettingsModelsTab(',
    'function SettingsRuntimeTab(',
    'function SettingsRepoTab(',
    'function SettingsSafetyTab(',
  ]) {
    assert.ok(all.includes(signature), `设置页缺少函数：${signature}`)
  }
})

test('manifest 把 40/41 依次排在 37 之后、50 之前', () => {
  const files = readManifest().files
  const indexOf = name => files.indexOf(name)
  for (const name of SETTINGS_SOURCES) {
    assert.ok(indexOf(name) >= 0, `manifest 缺少 ${name}`)
  }
  assert.ok(indexOf('40-settings.js') > indexOf('37-report.js'), '40 应排在 37 之后')
  assert.ok(indexOf('41-settings-more.js') > indexOf('40-settings.js'), '41 应排在 40 之后')
  assert.ok(indexOf('41-settings-more.js') < indexOf('50-dialogs.js'), '41 应排在 50 之前')
})

test('设置页新文件不超过 500 行、无字面颜色、无 emoji、无禁用词', () => {
  const forbidden = [
    'test' + '-agent',
    'harness' + '-home',
    '\u4e1d\u6ed1',
    '\u9ad8\u8d28\u91cf',
    '100' + '%',
    '\u6c38\u4e45\u5c4f\u853d',
  ]
  for (const name of SETTINGS_SOURCES) {
    const text = source(name)
    const lines = countLines(text)
    assert.ok(lines <= 500, `client/src/${name} 有 ${lines} 行，超过 500 行上限（R7）`)
    const colorLine = text.split('\n').findIndex(line => COLOR_PATTERN.test(line))
    assert.equal(colorLine, -1, `${name}:${colorLine + 1} 出现字面颜色值（R9）`)
    assert.equal(EMOJI_PATTERN.test(text), false, `${name} 出现 emoji（R8）`)
    for (const term of forbidden) {
      assert.equal(text.includes(term), false, `${name} 出现禁用词「${term}」（R8）`)
    }
  }
})

test('设置页关键文案齐全（源文件与 client.js）', () => {
  const texts = SETTINGS_SOURCES.map(name => source(name)).join('\n')
  const client = readText(CLIENT_JS)
  for (const text of [
    '设置',
    '模型',
    '运行环境',
    '代码仓库与缺陷平台',
    '安全规则',
    '未授权查询',
    '该服务商不支持查询余额',
    '一键安装运行环境',
    '总是允许',
    '已保存，留空不变',
  ]) {
    assert.ok(texts.includes(text), `设置页源文件缺少文案「${text}」`)
    assert.ok(client.includes(text), `client.js 缺少文案「${text}」`)
  }
})

test('T29 设置页的 set.* 控件 id 都能在源文件中找到', () => {
  const ids = collectZcIds(SETTINGS_SOURCES.map(name => source(name)).join('\n'))
  for (const required of SETTINGS_ZC_IDS) {
    const hit = ids.some(value => value === required || value.startsWith(`${required}.`))
    assert.ok(hit, `设置页源文件缺少 data-zc-id：${required}`)
  }
})

test('后端登记 runtime.status / runtime.install / settings.updatePreview，并新增运行时处理器', () => {
  const router = readText(join(ROOT, 'server', 'router.mjs'))
  for (const action of ['runtime.status', 'runtime.install', 'settings.updatePreview']) {
    assert.ok(router.includes(action), `server/router.mjs 未登记 ${action}`)
  }
  assert.ok(
    existsSync(join(ROOT, 'server', 'python', 'runtime-handlers.mjs')),
    '缺少 server/python/runtime-handlers.mjs',
  )
})

test('余额安全：未授权时不查询宿主余额（need_consent 与 hostBalanceConsent 都出现）', () => {
  const texts = SETTINGS_SOURCES.map(name => source(name)).join('\n')
  assert.ok(texts.includes('need_consent'), '设置页需要按 need_consent 显示授权入口')
  assert.ok(texts.includes('hostBalanceConsent'), '设置页需要调用 models.hostBalanceConsent')
  assert.ok(texts.includes('未授权查询'), '未授权时应显示「未授权查询」')
})

// ---- T32 旧版数据迁移提示条 ----

test('旧版数据提示条：控件 id、文案与 manifest 顺序都存在', () => {
  const banner = source('45-legacy-banner.js')
  for (const id of ['legacy.import', 'legacy.dismiss']) {
    assert.ok(banner.includes(`"${id}"`), `45-legacy-banner.js 缺少控件 id：${id}`)
  }
  assert.ok(banner.includes('发现旧版数据'), '提示条缺少「发现旧版数据」文案')
  assert.ok(banner.includes('旧文件会保留'), '提示条需要说明旧文件保留')
  assert.ok(banner.includes('旧的评审记录'), '提示条需要说明哪些旧数据不导入')

  const files = readManifest().files
  const indexOf = name => files.indexOf(name)
  assert.ok(indexOf('45-legacy-banner.js') >= 0, 'manifest 缺少 45-legacy-banner.js')
  assert.ok(indexOf('45-legacy-banner.js') > indexOf('41-settings-more.js'), '45 应排在 41 之后')
  assert.ok(indexOf('45-legacy-banner.js') < indexOf('50-dialogs.js'), '45 应排在 50 之前')
  assert.ok(source('20-shell.js').includes('LegacyBanner'), '20-shell.js 需要渲染旧数据提示条')
  assert.ok(readText(CLIENT_JS).includes('发现旧版数据'), 'client.js 缺少旧数据提示文案')
})

test('T32 新文件不超过 500 行、无字面颜色、无 emoji、无禁用词', () => {
  const forbidden = [
    'test' + '-agent',
    'harness' + '-home',
    '\u4e1d\u6ed1',
    '\u9ad8\u8d28\u91cf',
    '100' + '%',
    '\u6c38\u4e45\u5c4f\u853d',
  ]
  const text = source('45-legacy-banner.js')
  const lines = countLines(text)
  assert.ok(lines <= 500, `client/src/45-legacy-banner.js 有 ${lines} 行，超过 500 行上限（R7）`)
  const colorLine = text.split('\n').findIndex(line => COLOR_PATTERN.test(line))
  assert.equal(colorLine, -1, `45-legacy-banner.js:${colorLine + 1} 出现字面颜色值（R9）`)
  assert.equal(EMOJI_PATTERN.test(text), false, '45-legacy-banner.js 出现 emoji（R8）')
  for (const term of forbidden) {
    assert.equal(text.includes(term), false, `45-legacy-banner.js 出现禁用词「${term}」（R8）`)
  }
})




test('跨页用例在详情里标出途经页数，单页不显示', () => {
  const detail = source('36-review-detail.js')
  assert.ok(detail.includes('caseItem.pageIds.length'), '页数应来自用例的 pageIds')
  assert.ok(detail.includes('`途经 ${formatNumber(pageCount)} 页`'), '缺少途经页数文案')
  assert.ok(detail.includes('pageCount > 1 ?'), '单页用例不应显示途经页数')
})

test('PRD 入口：需求面板按 base64 导入 docx，页面页签在 PRD 模式走查建页', () => {
  const req = source('29-requirements.js')
  assert.ok(req.includes('requirements.importDoc'), '29-requirements.js 应调用 requirements.importDoc')
  assert.ok(req.includes('contentBase64'), '文件内容要按 base64 传给服务端')
  assert.ok(req.includes('.docx'), '文件选择要支持 docx')
  const pages = source('31-design-pages.js')
  assert.ok(pages.includes('designScanTextOf(mode'), '扫描按钮文案应按出题模式分流')
  const modeCopy = source('31b-design-mode.js')
  assert.ok(modeCopy.includes('走查建页'), 'PRD 模式的按钮要叫走查建页')
  assert.ok(modeCopy.includes('basis.get'), '出题模式从 basis.get 读取，不猜')
  const files = readManifest().files
  assert.ok(files.indexOf('31b-design-mode.js') > files.indexOf('31-design-pages.js'), '31b 要排在 31 之后')
})

test('覆盖率界面：需求面板调 design.coverage 并列出未覆盖 AC', () => {
  const req = source('29-requirements.js')
  assert.ok(req.includes('api("design.coverage"'), '要调 design.coverage 取覆盖率')
  assert.ok(req.includes('design.coverage.rate'), '要展示覆盖率数值')
  assert.ok(req.includes('design.coverage.uncovered'), '要列出未覆盖的 AC')
  assert.ok(req.includes('design.coverage.refresh'), '要有刷新入口')
  assert.ok(req.includes('casesWithoutAc'), '没有挂 AC 的用例也要说出来')
})

test('来源列显示具体模型名：只读 originDetail.model，规则模板文案不变', () => {
  const origin = source('32a-case-origin.js')
  assert.ok(origin.includes('caseOriginModelOf'), '要读取 originDetail.model')
  assert.ok(origin.includes('" · " + model'), '模型名要显示在来源列')
  assert.ok(origin.includes('规则模板，未经模型分析'), '规则模板文案不能改')
  const cases = source('32-design-cases.js')
  assert.equal(cases.includes('function caseOriginCell'), false, 'caseOriginCell 已搬到 32a')
  const editor = source('33-case-editor.js')
  assert.ok(editor.includes('caseOriginModelOf(caseItem)'), '编辑器也要显示模型名')
  const files = readManifest().files
  assert.ok(files.indexOf('32a-case-origin.js') > files.indexOf('32-design-cases.js'), '32a 排在 32 之后')
})

test('配置页把接口登录与高级选项分开，开场动作默认折叠并可清空', () => {
  const login = source('30b-config-advanced.js')
  assert.ok(login.includes('接口登录（可选：被测系统没有登录页时才需要）'), '登录块要有自己的标题')
  assert.ok(login.includes('请求体格式'), '“登录方式”要改叫请求体格式')
  assert.ok(login.includes('接口登录地址'), '“登录接口”要写清是接口登录地址')
  assert.ok(login.includes('当前：页面登录'), '要给出当前登录方式的结论')
  assert.ok(login.includes('cfg.loginClear'), '要有改回页面登录的入口')
  assert.ok(login.includes('开场动作（只有需要前置状态时才写）'), '开场动作要收在自己的折叠块里')
  const config = source('30-config.js')
  assert.equal(config.includes('高级选项（登录接口、门禁与超时策略）'), false, '旧标题应被替换')
  assert.ok(config.includes('h(ConfigLoginSection'), '配置页要引用新的登录块')
  assert.ok(config.includes('h(ConfigAdvancedSection'), '配置页要引用新的高级选项块')
  const setup = source('30a-config-setup.js')
  assert.ok(setup.includes('cfg.setupClear'), '开场动作要有清空按钮')
  assert.ok(setup.includes('没被识别'), '没识别的行要提示会被忽略')
  const files = readManifest().files
  assert.ok(files.indexOf('30b-config-advanced.js') > files.indexOf('30a-config-setup.js'), '30b 排在 30a 之后')
})
