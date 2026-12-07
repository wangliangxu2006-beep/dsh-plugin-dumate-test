// 构建 client.js：按 client/manifest.json 的顺序拼接 client/src 下的源文件。
// 只用 Node 内置模块（R1）；源目录固定为 client/src，不接受外部输入路径。
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SRC_DIR = join(ROOT, 'client', 'src')
const MANIFEST = join(ROOT, 'client', 'manifest.json')
const OUTPUT = join(ROOT, 'client.js')
const MAX_LINES = 500
const HEADER = '// 此文件由 scripts/build-client.mjs 生成，请勿手改。'

/** 构建过程中的可预期错误：统一打印中文原因并以退出码 1 结束。 */
class BuildError extends Error {
  constructor(message) {
    super(message)
    this.name = 'BuildError'
  }
}

function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, '\n')
}

function countLines(text) {
  if (text === '') return 0
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
}

function indentLines(text, prefix) {
  return text.split('\n').map(line => (line === '' ? '' : `${prefix}${line}`)).join('\n')
}

/** 读取并校验 manifest；未知字段（如 comment）忽略。 */
function readManifest() {
  if (!existsSync(MANIFEST)) {
    throw new BuildError('缺少 client/manifest.json，无法确定拼接顺序。')
  }
  let manifest
  try {
    manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'))
  } catch (error) {
    throw new BuildError(`client/manifest.json 不是合法的 JSON：${error?.message || error}`)
  }
  if (!manifest || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new BuildError('client/manifest.json 的 files 必须是非空数组。')
  }
  return manifest.files
}

/** 把清单里的一项解析为 client/src 内的绝对路径，并拒绝越界。 */
function resolveSourceFile(name) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new BuildError('client/manifest.json 的 files 里出现了空文件名。')
  }
  if (name.includes('/') || name.includes('\\') || name.includes(':') || name === '.' || name === '..') {
    throw new BuildError(`源文件名不合法：${name}。只能写 client/src 下的文件名。`)
  }
  const full = resolve(SRC_DIR, name)
  const relativePath = relative(SRC_DIR, full)
  if (relativePath === '' || relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new BuildError(`源文件路径越出 client/src：${name}。`)
  }
  return { full, relativePath: relativePath.split(sep).join('/') }
}

/** 生成 client.js 的完整文本（不写盘）。 */
function buildClient() {
  const files = readManifest()
  const chunks = []
  for (const name of files) {
    const { full, relativePath } = resolveSourceFile(name)
    if (!existsSync(full)) {
      throw new BuildError(`缺少源文件 client/src/${relativePath}。`)
    }
    const text = normalizeNewlines(readFileSync(full, 'utf8')).trimEnd()
    const lines = countLines(text)
    if (lines > MAX_LINES) {
      throw new BuildError(`client/src/${relativePath} 有 ${lines} 行，超过上限 ${MAX_LINES} 行（R7），请拆文件。`)
    }
    chunks.push({ name: relativePath, text })
  }

  const body = chunks
    .map(chunk => `// ---- ${chunk.name} ----\n${chunk.text}`)
    .join('\n\n')
  const output = [
    HEADER,
    'window.__ModuleLoader__.load({',
    '  id: "@dumate/harness-test-workbench",',
    '  factory(require) {',
    indentLines(body, '    '),
    '    return typeof zcModule !== "undefined" ? zcModule : { inject: [], apply: function apply() {} };',
    '  },',
    '});',
    '',
  ].join('\n')
  return { output, fileCount: chunks.length, lineCount: countLines(output) }
}

/** --check：与仓库里的 client.js 比较，只报告首个不同行，便于定位。 */
function checkClient() {
  const { output } = buildClient()
  const existing = existsSync(OUTPUT) ? normalizeNewlines(readFileSync(OUTPUT, 'utf8')) : ''
  if (existing === output) {
    console.log('[build-client] client.js 与 client/src 一致。')
    return
  }
  const expectedLines = output.split('\n')
  const actualLines = existing.split('\n')
  let index = 0
  while (index < expectedLines.length && index < actualLines.length && expectedLines[index] === actualLines[index]) {
    index += 1
  }
  const expected = index < expectedLines.length ? expectedLines[index] : '（文件结束）'
  const actual = index < actualLines.length ? actualLines[index] : '（文件结束）'
  console.error('[build-client] client.js 与 client/src 不一致：')
  console.error(`  首个不同行：第 ${index + 1} 行`)
  console.error(`  期望：${expected}`)
  console.error(`  实际：${actual}`)
  console.error('  请运行 npm run build 重新生成 client.js。')
  process.exitCode = 1
}

function main() {
  const args = process.argv.slice(2)
  const unknown = args.filter(arg => arg !== '--check')
  if (unknown.length > 0) {
    throw new BuildError(`不认识的参数：${unknown.join(' ')}。只支持 --check。`)
  }
  if (args.includes('--check')) {
    checkClient()
    return
  }
  const result = buildClient()
  writeFileSync(OUTPUT, result.output, 'utf8')
  console.log(`已生成 client.js（${result.fileCount} 个源文件，${result.lineCount} 行）`)
}

try {
  main()
} catch (error) {
  if (error instanceof BuildError) {
    console.error(`[build-client] ${error.message}`)
  } else {
    console.error(`[build-client] 生成失败：${error?.message || error}`)
  }
  process.exitCode = 1
}
