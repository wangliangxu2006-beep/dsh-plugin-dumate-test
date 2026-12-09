// T30 验收测试：术语与文案、图标按钮可访问名称、表格表头、状态芯片文字、
// 表单可访问名称、明暗主题对比度与附录 C 文案。
// 只用 Node 内置能力（R1）；不在这里重复跑 npm run check（构建一致性由 CI 与既有测试保证）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_SRC = join(ROOT, 'client', 'src')
const CLIENT_JS = join(ROOT, 'client.js')

function readText(file) {
  return readFileSync(file, 'utf8').replace(/\r\n?/g, '\n')
}

function readManifest() {
  return JSON.parse(readText(join(ROOT, 'client', 'manifest.json')))
}

function source(name) {
  return readText(join(CLIENT_SRC, name))
}

function sources() {
  return readManifest().files.map(name => ({ name, text: source(name) }))
}

/** 去掉整行注释后的代码行（保留原始行号），注释里的旧词不算界面文案。 */
function codeLines(text) {
  return text.split('\n')
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(item => {
      const trimmed = item.line.trim()
      return !trimmed.startsWith('//') && !trimmed.startsWith('*') && !trimmed.startsWith('/*')
    })
}

// 旧叫法用拼接构造：避免本测试文件自己命中禁用词检查。
const OLD_TERMS = [
  ['统一', '测试中心'].join(''),
  ['测试', '工作台'].join(''),
  ['测试', '智能体'].join(''),
  ['白', '盒'].join(''),
  ['业务', '路径'].join(''),
  ['测试', '场景'].join(''),
  ['批', '次'].join(''),
  ['熔', '断'].join(''),
  ['评审', '报告'].join(''),
  ['自动', '评审'].join(''),
  ['综合', '评审'].join(''),
  ['Token', ' 统计'].join(''),
  ['额', '度'].join(''),
  ['工作', '区'].join(''),
  ['exec', 'Steps'].join(''),
  ['测试', '代码'].join(''),
  ['active', 'Run'].join(''),
  ['harness', '-home'].join(''),
  ['TC', '-'].join(''),
]

// 既有契约字符串：面板 key、业务路由、上传路由、Python 解释器环境变量。
const DUMATE_WHITELIST = [
  'dumate-test-pipeline',
  '/api/dumate-workbench',
  '/api/dumate-case-upload',
  '/api/dumate-case-template',
  'DUMATE_PYTHON',
]

test('术语审计：client/src 不出现第 2 章禁止的旧叫法', () => {
  const violations = []
  for (const { name, text } of sources()) {
    for (const { line, number } of codeLines(text)) {
      for (const term of OLD_TERMS) {
        if (line.includes(term)) violations.push(`${name}:${number} 出现旧叫法「${term}」`)
      }
      if (/dumate/i.test(line)) {
        const allowed = DUMATE_WHITELIST.some(fragment => line.includes(fragment))
        if (!allowed) violations.push(`${name}:${number} 的 dumate 只允许出现在既有契约字符串里`)
      }
    }
  }
  assert.deepEqual(violations, [], `术语审计未通过：\n${violations.join('\n')}`)
})

test('图标按钮都在调用处传入 aria-label', () => {
  let count = 0
  for (const { name, text } of sources()) {
    const lines = text.split('\n')
    lines.forEach((line, index) => {
      if (line.indexOf('h(IconButton,') < 0) return
      count += 1
      const window = lines.slice(index, index + 3).join('\n')
      assert.match(
        window,
        /ariaLabel\s*:|aria-label/,
        `${name}:${index + 1} 的图标按钮缺少 ariaLabel（读屏读不出用途）`,
      )
    })
  }
  assert.ok(count >= 5, `图标按钮至少应有 5 处，实际只找到 ${count} 处`)
})

test('数据表格有表头、表头单元格带 scope，空态与加载态有可达文字', () => {
  const table = source('13-ui-table.js')
  for (const fragment of ['"table"', '"thead"', '"th"', 'scope: "col"']) {
    assert.ok(table.includes(fragment), `13-ui-table.js 缺少表格结构片段：${fragment}`)
  }
  assert.ok(table.includes('role: "status"'), '空态 / 加载态需要 role="status" 让读屏读到状态文字')
  assert.ok(table.includes('正在载入列表…'), '加载态需要有可读的「正在载入列表…」文字')
  assert.ok(table.includes('暂无数据'), '空态需要有可读的「暂无数据」文字')
  assert.ok(table.includes('aria-label'), '表格需要有可访问名称')
  assert.ok(table.includes('aria-busy'), '加载中的表格需要 aria-busy')
})

test('状态芯片与阶段徽章都渲染中文文字，running 圆点对读屏隐藏', () => {
  const core = source('00-core.js')
  const status = {
    not_run: '未执行',
    running: '执行中',
    passed: '通过',
    conditional: '有条件通过',
    failed: '失败',
    skipped: '跳过',
    blocked: '阻塞',
  }
  assert.equal(Object.keys(status).length, 7, '结果状态应为 7 种')
  for (const [key, label] of Object.entries(status)) {
    assert.ok(core.includes(`${key}: "${label}"`), `00-core.js 的 STATUS_LABELS 缺少 ${key} → ${label}`)
  }
  const stages = {
    locked: '未解锁',
    todo: '待开始',
    in_progress: '进行中',
    done: '已完成',
    stale: '需更新',
  }
  assert.equal(Object.keys(stages).length, 5, '阶段状态应为 5 种')
  for (const [key, label] of Object.entries(stages)) {
    assert.ok(core.includes(`${key}: "${label}"`), `00-core.js 的 STAGE_LABELS 缺少 ${key} → ${label}`)
  }
  const ui = source('11-ui-status.js')
  assert.ok(ui.includes('STATUS_LABELS[key]'), 'StatusChip 必须渲染 STATUS_LABELS[status] 的文字')
  assert.ok(ui.includes('STAGE_LABELS[key]'), 'StageBadge 必须渲染 STAGE_LABELS[status] 的文字')
  assert.ok(ui.includes('"aria-hidden": "true"'), 'running 的呼吸圆点必须对读屏隐藏')
  assert.ok(ui.includes('状态：'), 'StatusChip 需要把中文状态组合进 aria-label')
  assert.ok(ui.includes('阶段：'), 'StageBadge 需要把中文阶段组合进 aria-label')
})

test('表单控件都有可访问名称：调用处 aria-label，或 Field 的 htmlFor 关联', () => {
  const basic = source('10-ui-basic.js')
  assert.ok(basic.includes('htmlFor'), 'Field 需要用 htmlFor 把 label 与输入控件关联起来')
  assert.ok(basic.includes('fieldControlId'), 'Field 需要给没有 id 的输入控件生成稳定 id')
  const controls = ['TextInput', 'Select', 'Checkbox', 'Switch']
  let count = 0
  for (const { name, text } of sources()) {
    const lines = text.split('\n')
    lines.forEach((line, index) => {
      for (const control of controls) {
        if (line.indexOf(`h(${control},`) < 0) return
        count += 1
        const window = lines.slice(index, index + 3).join('\n')
        assert.match(
          window,
          /ariaLabel\s*:|aria-label|\bid\s*:/,
          `${name}:${index + 1} 的 ${control} 缺少可访问名称`,
        )
      }
    })
  }
  assert.ok(count >= 30, `表单控件至少应有 30 处，实际只找到 ${count} 处`)
})

/** 从 01-styles.js 里取出某个令牌的字面后备色（只认 var(--x, #rrggbb) 形式）。 */
function tokenFallback(text, token) {
  const pattern = new RegExp(`--zc-${token}:\\s*var\\([^,]+,\\s*(#[0-9a-fA-F]{6})\\)`)
  const match = pattern.exec(text)
  return match ? match[1] : ''
}

function darkBlockOf(text) {
  const marker = '@media (prefers-color-scheme: dark)'
  const index = text.indexOf(marker)
  return index < 0 ? '' : text.slice(index)
}

function channelToLinear(value) {
  const channel = value / 255
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(hex) {
  const value = hex.replace('#', '')
  const r = parseInt(value.slice(0, 2), 16)
  const g = parseInt(value.slice(2, 4), 16)
  const b = parseInt(value.slice(4, 6), 16)
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b)
}

function contrastRatio(foreground, background) {
  const first = relativeLuminance(foreground)
  const second = relativeLuminance(background)
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)
  return (lighter + 0.05) / (darker + 0.05)
}

test('对比度：明暗两种主题下 4 个状态色对正文背景都 ≥ 4.5:1', () => {
  const styles = source('01-styles.js')
  const dark = darkBlockOf(styles)
  assert.ok(dark.length > 0, '01-styles.js 缺少暗色主题覆盖块')
  const tokens = ['accent', 'ok', 'warn', 'err']
  const lightBackground = '#ffffff'
  const darkBackground = '#121212'
  for (const token of tokens) {
    const lightColor = tokenFallback(styles, token)
    assert.match(lightColor, /^#[0-9a-fA-F]{6}$/, `01-styles.js 的 --zc-${token} 缺少亮色后备值`)
    const lightRatio = contrastRatio(lightColor, lightBackground)
    console.log(`[a11y] 亮色 --zc-${token} ${lightColor} 对 ${lightBackground}：${lightRatio.toFixed(2)}:1`)
    assert.ok(
      lightRatio >= 4.5,
      `亮色主题 --zc-${token}（${lightColor}）对白色背景的对比度只有 ${lightRatio.toFixed(2)}:1，低于 4.5:1`,
    )

    const darkColor = tokenFallback(dark, token)
    assert.match(darkColor, /^#[0-9a-fA-F]{6}$/, `暗色主题的 --zc-${token} 缺少后备值`)
    const darkRatio = contrastRatio(darkColor, darkBackground)
    console.log(`[a11y] 暗色 --zc-${token} ${darkColor} 对 ${darkBackground}：${darkRatio.toFixed(2)}:1`)
    assert.ok(
      darkRatio >= 4.5,
      `暗色主题 --zc-${token}（${darkColor}）对近黑背景的对比度只有 ${darkRatio.toFixed(2)}:1，低于 4.5:1`,
    )
  }

  // 正文色用的是宿主系统色（Canvas / CanvasText），无法在 Node 里还原实际渲染值；
  // 这里只确认没有写死字面颜色，最终对比度由第 11.2 节的手动走查确认。
  const textLine = styles.split('\n').find(line => line.includes('--zc-text:'))
  assert.ok(textLine && textLine.includes('CanvasText'), '正文色应优先使用宿主变量 CanvasText')
  const textTwoLine = styles.split('\n').find(line => line.includes('--zc-text-2:'))
  assert.ok(textTwoLine && textTwoLine.includes('GrayText'), '次要文字色应优先使用宿主变量 GrayText')
})

/** 逐字比对附录 C 文案；源文件里双引号可能写成 \"，两种形式都认。 */
function hasCopy(text, copy) {
  return text.includes(copy) || text.includes(copy.replace(/"/g, '\\"'))
}

test('附录 C 关键文案逐字出现在 client/src 中', () => {
  const all = sources().map(item => item.text).join('\n')
  const copies = [
    { name: '欢迎页标题', text: '开始第一个测试项目' },
    { name: '欢迎页说明', text: '选择被测系统的源码目录，填写访问地址，就可以开始扫描页面和生成用例。' },
    { name: '阶段未解锁（评审）', text: '用例还没有定稿。去"用例"步骤确认定稿后，就可以开始评审。' },
    { name: '运行环境缺失', text: '还没有安装浏览器运行环境（Python、Playwright、Chromium）。点"一键安装"，大约需要 3～10 分钟。' },
    { name: '规则模板标签', text: '规则模板，未经模型分析' },
    { name: '推测路由标签', text: '推测路由，请核对' },
    { name: '有条件通过说明', text: '步骤都执行成功，但有断言是按条件规则判断的，不计入通过率。点开查看原因。' },
    { name: '未执行说明', text: '这条用例没有执行完成，结果不能作为通过或失败的依据。' },
    { name: '模型生成内容标签', text: '以下内容由模型生成，仅供参考' },
    { name: 'TASK_BUSY', text: '「{任务名}」正在运行。等它结束，或在底部任务栏点"停止"。' },
    { name: 'STAGE_LOCKED', text: '{步骤名}还不能开始：{原因}。' },
    { name: 'GATE_BLOCKED', text: '接口测试有 {n} 个失败，门禁为严格模式，评审已锁定。可以修复后重跑接口测试，或填写放行理由。' },
    { name: 'RUNTIME_MISSING', text: '没有找到可用的浏览器运行环境。打开"设置 → 运行环境"一键安装。' },
    { name: 'CONFIRM_REQUIRED', text: '确认已过期，请重新打开确认框。' },
    { name: 'SAFETY_BLOCKED', text: '已拦截：{原因}。可以在"设置 → 安全规则"中查看规则。' },
    { name: 'LIMIT_REACHED', text: '所有可用模型都已达到用量上限。可以在"设置 → 模型"里调高上限或添加模型。' },
    { name: 'MODEL_UNAVAILABLE', text: '没有可用的模型：{每个模型的失败原因}。请在"设置 → 模型"中检查。' },
    { name: 'TARGET_UNREACHABLE', text: '打不开被测系统 {地址}。请确认它已启动，地址填写正确。' },
    { name: 'INTERNAL', text: '内部错误，详情已写入日志 {文件名}。' },
    { name: '删除确认', text: '将删除项目「' },
    { name: '删除确认（不可撤销）', text: '此操作不能撤销。' },
    { name: '写请求确认', text: '这次接口测试将发送' },
    { name: '写请求确认（测试环境）', text: '请确认目标是测试环境。' },
    { name: '宿主余额授权', text: '查询余额需要把宿主里「' },
    { name: '宿主余额授权（不保存 Key）', text: '智测工坊不会保存这个 Key，也不会用于其他用途。可以随时取消授权。' },
    { name: '导出确认（目录）', text: '将在 ' },
    { name: '导出确认（文件数）', text: '写入 ' },
    { name: '导出确认（不推远端）', text: '不会推送到远端。' },
    { name: '任务完成（评审）', text: '评审完成：通过 ' },
    { name: '任务完成（评审，有条件）', text: '有条件通过 ' },
    { name: '任务停止', text: '已停止，已完成的 ' },
  ]
  const missing = copies.filter(item => !hasCopy(all, item.text)).map(item => item.name)
  assert.deepEqual(missing, [], `以下附录 C 文案在 client/src 中缺失：${missing.join('、')}`)
})

test('图片、录屏与报告预览都有替代文本或说明', () => {
  const detail = source('36-review-detail.js')
  assert.ok(detail.includes('alt: "用例步骤截图"'), '截图需要 alt="用例步骤截图"')
  assert.ok(detail.includes('"录屏"'), '录屏附近需要有说明文字')
  assert.ok(detail.includes('EvidenceVideo'), '结果页应能播放录屏（走统一的录屏组件，含时长校正与下载）')
  const report = source('37-report.js')
  assert.ok(report.includes('title: "报告预览"'), '报告预览 iframe 需要 title="报告预览"')
  assert.ok(report.includes('srcDoc:'), '报告预览应使用 srcDoc 渲染')
})

test('构建产物包含无障碍属性，禁用按钮都有 title 说明原因', () => {
  const basic = source('10-ui-basic.js')
  assert.ok(basic.includes('function disabledTitle('), '按钮禁用原因需要统一生成 title')
  assert.ok(basic.includes('disabledReason'), 'Button 需要接收 disabledReason')
  assert.ok(basic.includes('console.warn'), 'IconButton 缺少 aria-label 时要在开发期告警，不能静默')
  const client = readText(CLIENT_JS)
  assert.ok(client.includes('智测工坊'), 'client.js 应包含插件名')
  assert.ok(client.includes('aria-label'), 'client.js 应包含 aria-label 输出')
})
