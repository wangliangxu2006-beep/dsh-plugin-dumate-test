// 规则检查：文件行数、字面颜色、空 catch、禁用词、client.js 与源文件一致。
// 只用 Node 内置模块（R1）。违例时以非 0 退出并打印文件与行号。
import { readFile, readdir } from 'node:fs/promises'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// v1 遗留文件：在对应任务迁移/删除完成前跳过全部检查（T07 清空；test-center.mjs 到 T25 删除时清空）。
export const LEGACY_EXEMPT = new Set([
  'host.mjs',
  'test-center.mjs',
  'workflow.mjs',
  'pipeline.mjs',
  'auto-review.mjs',
  'api-whitebox.mjs',
  'harness-agent.mjs',
  'model-store.mjs',
  'case-model.mjs',
  'gitee-sync.mjs',
  'case-proposals.mjs',
  'workbench-tools.mjs',
  'readonly-tools.mjs',
  'source.mjs',
  'session-runs.mjs',
  'python-runtime.mjs',
  'dsh-resolve.mjs',
  'client.js',
  'tc_review_recorder.py',
  'tc_dom_probe.py',
  'case_template.py',
  'unpack-project.py',
])

const LINE_LIMITS = [
  { dir: 'server', ext: '.mjs', limit: 600 },
  { dir: 'client/src', ext: '.js', limit: 500 },
  { dir: 'python', ext: '.py', limit: 900 },
]
const HOST_LIMIT = 200
const STYLE_FILE = 'client/src/01-styles.js'

// 规则文本用拼接方式构造，避免检查脚本自身命中。
const FORBIDDEN_TERMS = [
  'test' + '-agent',
  'harness' + '-home',
  '\u4e1d\u6ed1',
  '\u9ad8\u8d28\u91cf',
  '100' + '%',
  '\u6c38\u4e45\u5c4f\u853d',
]
const EMPTY_CATCH_PATTERNS = [
  /catch\s*\{\s*\}/,
  /catch\s*\([^)]*\)\s*\{\s*\}/,
  /\.catch\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/,
  /\.catch\(\s*\(\s*\)\s*=>\s*null\s*\)/,
]
const COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.cache'])

async function walkFiles(rootDir, predicate) {
  const found = []
  if (!existsSync(rootDir)) return found
  const entries = await readdir(rootDir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(rootDir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
      found.push(...await walkFiles(full, predicate))
    } else if (entry.isFile() && predicate(full)) {
      found.push(full)
    }
  }
  return found
}

function walkFilesSync(rootDir, predicate) {
  const found = []
  if (!existsSync(rootDir)) return found
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const full = join(rootDir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
      found.push(...walkFilesSync(full, predicate))
    } else if (entry.isFile() && predicate(full)) {
      found.push(full)
    }
  }
  return found
}

async function lineCount(file) {
  const text = await readFile(file, 'utf8')
  if (text === '') return 0
  return text.split(/\r?\n/).length - (text.endsWith('\n') ? 1 : 0)
}

/** 参与空 catch / 禁用词检查的代码文件 */
function codeFiles() {
  const found = []
  for (const entry of ['host.mjs', 'dsh-resolve.mjs', 'source.mjs', 'readonly-tools.mjs']) {
    const full = join(ROOT, entry)
    if (existsSync(full)) found.push(full)
  }
  for (const directory of ['server', 'client', 'scripts', 'test']) {
    found.push(...walkFilesSync(join(ROOT, directory), file => /\.(mjs|js)$/.test(file)))
  }
  return found
}

function relativePath(file) {
  return relative(ROOT, file).split(sep).join('/')
}

function isExempt(relativeFile) {
  return LEGACY_EXEMPT.has(relativeFile)
}

async function checkLineLimits(violations) {
  for (const rule of LINE_LIMITS) {
    const files = await walkFiles(join(ROOT, rule.dir), file => file.endsWith(rule.ext))
    for (const file of files) {
      const relativeFile = relativePath(file)
      if (isExempt(relativeFile)) continue
      const count = await lineCount(file)
      if (count > rule.limit) {
        violations.push(`${relativeFile}: ${count} 行，超过上限 ${rule.limit} 行（R7）`)
      }
    }
  }
  const hostFile = join(ROOT, 'host.mjs')
  if (existsSync(hostFile) && !isExempt('host.mjs')) {
    const count = await lineCount(hostFile)
    if (count > HOST_LIMIT) {
      violations.push(`host.mjs: ${count} 行，超过上限 ${HOST_LIMIT} 行（R7）`)
    }
  }
}

async function checkColors(violations) {
  const files = await walkFiles(join(ROOT, 'client/src'), file => file.endsWith('.js'))
  for (const file of files) {
    const relativeFile = relativePath(file)
    if (relativeFile === STYLE_FILE) continue
    const lines = (await readFile(file, 'utf8')).split(/\r?\n/)
    lines.forEach((line, index) => {
      if (line.includes('check-ignore')) return
      if (COLOR_PATTERN.test(line)) {
        violations.push(`${relativeFile}:${index + 1}: 出现字面颜色值（R9），只能用 01-styles.js 的令牌`)
      }
    })
  }
}

async function checkEmptyCatch(violations) {
  for (const file of codeFiles()) {
    const relativeFile = relativePath(file)
    if (isExempt(relativeFile)) continue
    const lines = (await readFile(file, 'utf8')).split(/\r?\n/)
    lines.forEach((line, index) => {
      for (const pattern of EMPTY_CATCH_PATTERNS) {
        if (pattern.test(line)) {
          violations.push(`${relativeFile}:${index + 1}: 出现空 catch / 静默吞错（R3）`)
          break
        }
      }
    })
  }
}

async function checkForbiddenTerms(violations) {
  for (const file of codeFiles()) {
    const relativeFile = relativePath(file)
    if (isExempt(relativeFile)) continue
    const lines = (await readFile(file, 'utf8')).split(/\r?\n/)
    lines.forEach((line, index) => {
      if (line.includes('check-ignore')) return
      for (const term of FORBIDDEN_TERMS) {
        if (line.includes(term)) {
          violations.push(`${relativeFile}:${index + 1}: 出现禁用词「${term}」（R8）`)
        }
      }
    })
  }
}

function checkClientBuild(violations) {
  const manifest = join(ROOT, 'client/manifest.json')
  const builder = join(ROOT, 'scripts/build-client.mjs')
  if (!existsSync(manifest) || !existsSync(builder)) return
  const result = spawnSync(process.execPath, [builder, '--check'], { cwd: ROOT, encoding: 'utf8' })
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim()
    violations.push(`client.js 与 client/src 不一致，请运行 npm run build 后重新提交。${detail ? `\n${detail}` : ''}`)
  }
}

export async function runChecks(options = {}) {
  const violations = []
  const checks = [
    ['行数上限', checkLineLimits],
    ['字面颜色', checkColors],
    ['空 catch', checkEmptyCatch],
    ['禁用词', checkForbiddenTerms],
    ['client.js 构建一致性', checkClientBuild],
  ]
  for (const [name, check] of checks) {
    try {
      await check(violations)
    } catch (error) {
      violations.push(`${name} 检查执行失败：${error?.message || error}`)
    }
  }
  if (options.verbose) {
    console.log(`[check] 仓库根目录：${ROOT}`)
    console.log(`[check] 遗留豁免文件：${LEGACY_EXEMPT.size} 个`)
  }
  return violations
}

async function main() {
  const violations = await runChecks({ verbose: true })
  if (violations.length === 0) {
    console.log('[check] 通过')
    return
  }
  console.error(`[check] 发现 ${violations.length} 处问题：`)
  for (const violation of violations) console.error(`  - ${violation}`)
  process.exitCode = 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
