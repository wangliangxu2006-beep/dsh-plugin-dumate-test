// T26 验收测试：构建脚本、清单、设计令牌与基础组件源文件。
// 只用 Node 内置 test / assert，不依赖宿主与 npm 包（R1）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_ROOT = join(ROOT, 'client')
const CLIENT_SRC = join(CLIENT_ROOT, 'src')
const MANIFEST = join(CLIENT_ROOT, 'manifest.json')
const CLIENT_JS = join(ROOT, 'client.js')
const BUILD_SCRIPT = join(ROOT, 'scripts', 'build-client.mjs')

const COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/
const IMPORT_EXPORT_PATTERN = /^\s*(import|export)\s/m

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

function readSources() {
  const files = readManifest().files
  return files.map(name => ({
    name,
    path: join(CLIENT_SRC, name),
    text: readText(join(CLIENT_SRC, name)),
  }))
}

function runBuild(args = []) {
  return spawnSync(process.execPath, [BUILD_SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  })
}

test('构建一致性检查通过（client.js 与源文件一致）', () => {
  const result = runBuild(['--check'])
  assert.equal(result.status, 0, `build-client.mjs --check 失败：\n${result.stderr || result.stdout}`)
})

test('client.js 以生成注释开头并保留宿主 loader 契约', () => {
  const text = readText(CLIENT_JS)
  assert.ok(
    text.startsWith('// 此文件由 scripts/build-client.mjs 生成'),
    'client.js 第一行应是构建脚本生成的说明',
  )
  assert.ok(text.includes('id: "@dumate/harness-test-workbench"'), 'client.js 必须保留插件 id')
  assert.ok(text.includes('factory(require) {'), 'client.js 必须保留 factory(require) 外壳')
})

test('manifest 的源文件都存在、路径在 client/src 内且行数不超限', () => {
  const manifest = readManifest()
  assert.ok(Array.isArray(manifest.files) && manifest.files.length > 0, 'manifest.files 必须是非空数组')
  assert.ok(manifest.files[0].startsWith('00-'), '拼接顺序应从 00-core.js 开始')
  assert.ok(manifest.files[manifest.files.length - 1].startsWith('13-'), '本阶段最后一个源文件应是 13-ui-table.js')
  for (const name of manifest.files) {
    const full = resolve(CLIENT_SRC, name)
    const relativePath = relative(CLIENT_SRC, full)
    assert.ok(relativePath !== '' && !relativePath.startsWith('..') && !isAbsolute(relativePath), `${name} 越出 client/src`)
    assert.ok(existsSync(full), `缺少源文件 client/src/${name}`)
    const lines = countLines(readText(full))
    assert.ok(lines <= 500, `client/src/${name} 有 ${lines} 行，超过 500 行上限`)
  }
})

test('源文件不使用 import/export 语句', () => {
  for (const source of readSources()) {
    assert.equal(IMPORT_EXPORT_PATTERN.test(source.text), false, `${source.name} 出现了 import/export 语句`)
  }
})

test('01-styles.js 定义全部设计令牌与无障碍样式钩子', () => {
  const styles = readText(join(CLIENT_SRC, '01-styles.js'))
  const tokens = [
    '--zc-bg',
    '--zc-text',
    '--zc-text-2',
    '--zc-border',
    '--zc-border-2',
    '--zc-surface',
    '--zc-surface-2',
    '--zc-accent',
    '--zc-ok',
    '--zc-warn',
    '--zc-err',
    '--zc-accent-soft',
    '--zc-ok-soft',
    '--zc-warn-soft',
    '--zc-err-soft',
    '--zc-radius',
    '--zc-radius-lg',
    '--zc-shadow',
    '--zc-fs-xs',
    '--zc-fs-sm',
    '--zc-fs-md',
    '--zc-fs-lg',
    '--zc-fs-xl',
    '--zc-sp-1',
    '--zc-sp-2',
    '--zc-sp-3',
    '--zc-sp-4',
    '--zc-sp-5',
    '--zc-sp-6',
    '--zc-mono',
  ]
  for (const token of tokens) {
    assert.ok(styles.includes(`${token}:`), `01-styles.js 缺少令牌 ${token}`)
  }
  assert.ok(styles.includes('[data-zc]'), '根元素需要 data-zc 选择器')
  assert.ok(styles.includes('@media (prefers-color-scheme: dark)'), '需要暗色主题覆盖')
  assert.ok(styles.includes('data-zc-styles'), '样式节点需要 data-zc-styles 标记')
  assert.ok(styles.includes('prefers-reduced-motion'), '需要减少动画的媒体查询')
  assert.ok(styles.includes(':focus-visible'), '需要可见的焦点样式')
})

test('除 01-styles.js 外，源文件不出现字面颜色', () => {
  for (const source of readSources()) {
    if (source.name === '01-styles.js') continue
    const hit = source.text.split('\n').findIndex(line => COLOR_PATTERN.test(line))
    assert.equal(hit, -1, `${source.name}:${hit + 1} 出现字面颜色值（R9）`)
  }
})

test('必需的核心函数与基础组件都存在', () => {
  const all = readSources().map(source => source.text).join('\n')
  const required = [
    'function Button(',
    'function Dialog(',
    'function DataTable(',
    'function StatusChip(',
    'function StageBadge(',
    'function useTask(',
    'function api(',
    'function ensureStyles(',
  ]
  for (const signature of required) {
    assert.ok(all.includes(signature), `缺少函数声明：${signature}`)
  }
})

test('连续构建两次得到相同的 client.js（构建幂等）', () => {
  const first = runBuild()
  assert.equal(first.status, 0, `首次构建失败：\n${first.stderr || first.stdout}`)
  const firstHash = createHash('sha256').update(readFileSync(CLIENT_JS)).digest('hex')
  const second = runBuild()
  assert.equal(second.status, 0, `再次构建失败：\n${second.stderr || second.stdout}`)
  const secondHash = createHash('sha256').update(readFileSync(CLIENT_JS)).digest('hex')
  assert.equal(secondHash, firstHash, '连续两次构建的 client.js 内容应完全一致')
})

test('client.js 不是空构建（行数与源文件总量级一致）', () => {
  const sourceLines = readSources().reduce((total, source) => total + countLines(source.text), 0)
  const outputLines = countLines(readText(CLIENT_JS))
  assert.ok(outputLines > 200, `client.js 只有 ${outputLines} 行，疑似空构建`)
  assert.ok(outputLines >= sourceLines, `client.js 行数 ${outputLines} 少于源文件总行数 ${sourceLines}`)
})
