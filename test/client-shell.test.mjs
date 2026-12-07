// T27 验收测试：外壳、项目列表、步骤导航、任务栏与注册入口。
// 只用 Node 内置 test / assert，不依赖宿主与 npm 包（R1）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_SRC = join(ROOT, 'client', 'src')
const MANIFEST = join(ROOT, 'client', 'manifest.json')
const CLIENT_JS = join(ROOT, 'client.js')
const BUILD_SCRIPT = join(ROOT, 'scripts', 'build-client.mjs')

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

function countOccurrences(text, needle) {
  if (!needle) return 0
  let count = 0
  let index = text.indexOf(needle)
  while (index >= 0) {
    count += 1
    index = text.indexOf(needle, index + needle.length)
  }
  return count
}

function sourceFiles() {
  return readManifest().files.map(name => ({ name, text: source(name) }))
}

test('构建一致性检查通过（client.js 与源文件一致）', () => {
  assert.ok(existsSync(BUILD_SCRIPT), '缺少构建脚本')
  const result = spawnSync(process.execPath, [BUILD_SCRIPT, '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, `build-client.mjs --check 失败：\n${result.stderr || result.stdout}`)
})

test('99-register.js 只注册一个 main 面板并保留面板 key 与侧边栏标签', () => {
  const register = source('99-register.js')
  assert.equal(
    countOccurrences(register, 'ctx.slots.register({ name: "main"'),
    1,
    'main 面板只能注册一次',
  )
  assert.ok(register.includes('key: PANEL_KEY'), 'main 面板必须沿用 PANEL_KEY')
  assert.ok(source('00-core.js').includes('"dumate-test-pipeline"'), 'PANEL_KEY 应沿用 dumate-test-pipeline')
  assert.ok(register.includes('label: "智测工坊"'), '侧边栏标签必须是「智测工坊」')
})

test('源码与构建产物不再出现旧会话注册或隐藏会话的样式注入', () => {
  const banned = [
    'sidebar.' + 'session.row.trailing',
    'conversation.' + 'input.dock',
    'insert' + 'Rule',
    '<sty' + 'le',
  ]
  const files = sourceFiles()
  files.push({ name: 'client.js', text: readText(CLIENT_JS) })
  for (const file of files) {
    for (const fragment of banned) {
      assert.equal(
        file.text.includes(fragment),
        false,
        `${file.name} 出现了禁止的旧注册写法「${fragment}」`,
      )
    }
  }
})

test('外壳与任务栏必需函数都存在', () => {
  const shell = source('20-shell.js')
  for (const signature of [
    'function App(',
    'function TopBar(',
    'function ProjectList(',
    'function StepNav(',
    'function Workspace(',
  ]) {
    assert.ok(shell.includes(signature), `20-shell.js 缺少 ${signature}`)
  }
  const taskbar = source('21-taskbar.js')
  for (const signature of ['function TaskBar(', 'function TaskLogDialog(']) {
    assert.ok(taskbar.includes(signature), `21-taskbar.js 缺少 ${signature}`)
  }
})

test('任务轮询按 1 秒 / 3 秒并暂停隐藏页面，日志每秒刷新', () => {
  const core = source('00-core.js')
  assert.ok(/1000/.test(core), 'useTask 需要 1000 毫秒间隔')
  assert.ok(/3000/.test(core), 'useTask 运行超过 30 秒后需要 3000 毫秒间隔')
  assert.ok(/document\.hidden/.test(core), 'useTask 需要 document.hidden 判断')
  assert.ok(/setInterval\(load, 1000\)/.test(source('21-taskbar.js')), '日志弹窗应每秒刷新一次')
})

test('20-shell.js 的 localStorage 读写都包在 try/catch 中并保存两个键', () => {
  const shell = source('20-shell.js')
  const tryCount = (shell.match(/try\s*\{/g) || []).length
  assert.ok(tryCount >= 2, `localStorage 读写至少需要 2 处 try，实际 ${tryCount} 处`)
  assert.ok(shell.includes('zc.lastProjectId'), '缺少键 zc.lastProjectId')
  assert.ok(shell.includes('zc.lastStep'), '缺少键 zc.lastStep')
  assert.ok(/readLocalStorage/.test(shell) && /writeLocalStorage/.test(shell), '应有统一的本地读写函数')
})

test('构建产物包含欢迎页与外壳文案', () => {
  const client = readText(CLIENT_JS)
  for (const text of ['智测工坊', '开始第一个测试项目', '新建项目', '设置', '运行环境']) {
    assert.ok(client.includes(text), `client.js 缺少文案「${text}」`)
  }
})

test('manifest 顺序正确且所有源文件不超过 500 行', () => {
  const files = readManifest().files
  const indexOf = name => files.indexOf(name)
  assert.ok(indexOf('01-styles.js') >= 0, 'manifest 缺少 01-styles.js')
  assert.equal(indexOf('02-layout-styles.js'), indexOf('01-styles.js') + 1, '02 必须紧跟在 01 之后')
  assert.equal(files[files.length - 1], '99-register.js', '99-register.js 必须最后拼接')
  assert.ok(indexOf('20-shell.js') > indexOf('13-ui-table.js'), '20-shell.js 应排在基础组件之后')
  assert.ok(indexOf('21-taskbar.js') > indexOf('20-shell.js'), '21-taskbar.js 应排在 20-shell.js 之后')
  for (const name of files) {
    const file = join(CLIENT_SRC, name)
    assert.ok(existsSync(file), `缺少源文件 client/src/${name}`)
    const count = countLines(readText(file))
    assert.ok(count <= 500, `client/src/${name} 有 ${count} 行，超过 500 行上限`)
  }
})

test('布局样式单独成文件并由 ensureStyles 合并注入', () => {
  const layout = source('02-layout-styles.js')
  const styles = source('01-styles.js')
  assert.ok(layout.includes('var ZC_LAYOUT_CSS'), '02-layout-styles.js 应导出 ZC_LAYOUT_CSS')
  for (const selector of [
    '.zc-app',
    '.zc-topbar',
    '.zc-sidebar',
    '.zc-main',
    '.zc-workspace',
    '.zc-drawer-area',
    '@media (max-width: 899px)',
    '@media (max-width: 599px)',
    '.zc-table--cards',
    'prefers-reduced-motion',
  ]) {
    assert.ok(layout.includes(selector), `02-layout-styles.js 缺少 ${selector}`)
  }
  assert.ok(styles.includes('typeof ZC_LAYOUT_CSS'), 'ensureStyles 需要合并 ZC_LAYOUT_CSS')
})

test('构建产物结尾保留 zcModule 注册约定', () => {
  const client = readText(CLIENT_JS)
  assert.ok(client.includes('var zcModule'), 'client.js 必须包含 var zcModule')
  assert.ok(
    client.includes('return typeof zcModule !== "undefined"'),
    'client.js 结尾必须返回 zcModule',
  )
  const relativePath = relative(ROOT, CLIENT_JS)
  assert.ok(relativePath.endsWith('client.js'), '构建产物路径应为 client.js')
})
