// T31 验收测试：文档、版本与文案。
// 旧术语与宣传词一律用字符串拼接构造，避免测试文件自身被全仓库禁用词检查命中。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 附录 C 规定的插件描述（中文） */
const ZH_DESCRIPTION = '从源码扫描页面、生成测试用例，在真实浏览器里执行并录屏，输出带证据的测试报告。'
/** 附录 C 描述的英文对照 */
const EN_DESCRIPTION = 'Scan pages from source, generate test cases, run them in a real browser with recording, and export a test report with evidence.'

/** 旧术语与宣传词：只用于断言它们不再出现 */
const FORBIDDEN_TERMS = [
  '统一' + '测试中心',
  '白' + '盒',
  'DU' + 'Mate',
  '自动' + '评审',
  '全流' + '程',
  '杜' + '绝',
  '100' + '% Real',
  '无需' + '人工编造',
  '100' + '%',
]

/** 个人电脑绝对路径的常见形态 */
const ABSOLUTE_PATH_PATTERNS = [
  { name: '盘符路径', pattern: /[A-Za-z]:[\\/]/ },
  { name: 'macOS 用户目录', pattern: /\/Users\// },
  { name: 'Linux 用户目录', pattern: /\/home\// },
  { name: 'Windows 用户目录', pattern: /C:\\Users/ },
]

async function readText(...parts) {
  return await readFile(join(ROOT, ...parts), 'utf8')
}

function lineCount(text) {
  if (text === '') return 0
  return text.split(/\r?\n/).length - (text.endsWith('\n') ? 1 : 0)
}

test('版本统一为 2.0.0，README 安装命令指向 2.0.0 的安装包', async () => {
  const pkg = JSON.parse(await readText('package.json'))
  assert.equal(pkg.version, '2.0.0', 'package.json 的版本必须是 2.0.0')

  const readme = await readText('README.md')
  assert.ok(
    readme.includes('dumate-harness-test-workbench-2.0.0.tgz'),
    'README 的安装命令必须使用 2.0.0 的打包文件名',
  )
  for (const oldVersion of ['1.0.0', '1.1.3']) {
    assert.ok(!readme.includes(oldVersion), `README 不应再出现旧版本号 ${oldVersion}`)
  }
})

test('README 的打包与安装命令都用相对插件目录的路径', async () => {
  const readme = await readText('README.md')
  assert.ok(readme.includes('npm pack . --pack-destination ../_dist'), '打包命令必须使用相对路径 ../_dist')
  assert.ok(
    readme.includes('dsh plugin --profile web add ./_dist/dumate-harness-test-workbench-2.0.0.tgz'),
    '安装命令必须与打包产物路径一致',
  )
  assert.ok(readme.includes('dsh plugin --profile web remove @dumate/harness-test-workbench'), 'README 需要给出卸载命令')
  assert.ok(readme.includes('dsh web --patch ./cordis.patch.yml'), 'README 的调试挂载命令必须使用相对路径')
})

test('README 不包含任何个人电脑绝对路径', async () => {
  const readme = await readText('README.md')
  for (const { name, pattern } of ABSOLUTE_PATH_PATTERNS) {
    const match = readme.match(pattern)
    assert.equal(match, null, `README 出现了${name}：${match ? match[0] : ''}`)
  }
})

test('README 新增数据与隐私章节，并写明状态目录、加密、余额与下载源', async () => {
  const readme = await readText('README.md')
  assert.ok(readme.includes('## 数据与隐私'), 'README 必须有"数据与隐私"章节')
  for (const keyword of ['DUMATE_STATE_DIR', 'AES-256-GCM', '余额', 'pip', 'Chromium', '不会推送']) {
    assert.ok(readme.includes(keyword), `README 的数据与隐私章节缺少关键词：${keyword}`)
  }
})

test('README 如实说明模型可能生成不合适的执行步骤', async () => {
  const readme = await readText('README.md')
  const paragraphs = readme.split(/\r?\n\s*\r?\n/)
  const honest = paragraphs.filter(paragraph => paragraph.includes('人工检查'))
  assert.ok(honest.length > 0, 'README 需要有"人工检查"的如实说明')
  assert.ok(
    honest.some(paragraph => paragraph.includes('模型')),
    '如实说明必须同时提到模型与人工检查（同一段内）',
  )
})

test('README、详细设计与 locale 都不出现旧术语和宣传词', async () => {
  const files = [
    ['README.md'],
    ['docs', 'DETAIL.zh.md'],
    ['locale', 'zh.json'],
    ['locale', 'en.json'],
  ]
  const hits = []
  for (const parts of files) {
    const text = await readText(...parts)
    for (const term of FORBIDDEN_TERMS) {
      if (text.includes(term)) hits.push(`${parts.join('/')} 仍包含「${term}」`)
    }
  }
  assert.deepEqual(hits, [], `以下文件仍有旧术语或宣传词：\n${hits.join('\n')}`)
})

test('locale 的标题、描述与详情符合文案表', async () => {
  const zh = JSON.parse(await readText('locale', 'zh.json'))
  assert.equal(zh.meta.title, '智测工坊')
  assert.equal(zh.meta.description, ZH_DESCRIPTION)
  assert.ok(typeof zh.meta.detail === 'string' && zh.meta.detail.length >= 60, '中文详情需要介绍五步流程与本地保存')

  const en = JSON.parse(await readText('locale', 'en.json'))
  assert.equal(en.meta.title, 'Zhice')
  assert.equal(en.meta.description, EN_DESCRIPTION)
  assert.ok(typeof en.meta.detail === 'string' && en.meta.detail.length >= 120, '英文详情需要对应五步流程')
})

test('详细设计覆盖数据模型、确认令牌、判定与已知限制', async () => {
  const detail = await readText('docs', 'DETAIL.zh.md')
  for (const keyword of ['schemaVersion', '确认令牌', '通过率', '录制器', '状态目录', '已知限制']) {
    assert.ok(detail.includes(keyword), `详细设计缺少：${keyword}`)
  }
})

test('CHANGELOG 记录 2.0.0 与 T31，任务记录不少于 30 条', async () => {
  const changelog = await readText('CHANGELOG.md')
  assert.ok(changelog.includes('## [2.0.0] - 未发布'), 'CHANGELOG 需要 2.0.0 的未发布小节')
  assert.ok(changelog.includes('- T31'), 'CHANGELOG 需要 T31 的任务记录')

  const taskRecords = changelog.split(/\r?\n/).filter(line => /^- T\d{2} /.test(line))
  assert.ok(taskRecords.length >= 30, `任务记录应有 30 条以上，实际 ${taskRecords.length} 条`)
})

test('README 长度足够，不是空文档', async () => {
  const count = lineCount(await readText('README.md'))
  assert.ok(count >= 80, `README 至少 80 行，实际 ${count} 行`)
})
