
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const WORKBENCH_DIR = dirname(fileURLToPath(import.meta.url))
const CLIENT = join(WORKBENCH_DIR, 'client.js')
const STATE_FILE = join(WORKBENCH_DIR, '..', '..', 'runtime', 'harness-home', 'test-center-state.json')
let baseState = null
try { baseState = JSON.parse(readFileSync(STATE_FILE, 'utf8')) } catch { baseState = null }
if (!baseState || !Array.isArray(baseState.projects) || baseState.projects.length === 0) baseState = null

// ---------------- 极简 React VDOM shim ----------------
const Fragment = Symbol('Fragment')
function createElement(type, props, ...children) {
  const nextProps = { ...(props || {}) }
  if (children.length > 0) nextProps.children = children.length === 1 ? children[0] : children
  if (nextProps.key !== undefined) { nextProps.__key = nextProps.key; delete nextProps.key }
  return { type, props: nextProps }
}

function createRuntime() {
  const stores = new Map()
  const dirtyBox = { value: false }
  let current = null
  const hookError = { value: '' }

  function storeFor(path) {
    if (!stores.has(path)) stores.set(path, { slots: [], refs: [], effects: [], effectMeta: [], idx: 0, mounted: false })
    return stores.get(path)
  }
  const useState = init => {
    const s = current
    const idx = s.idx++
    if (!(idx in s.slots)) s.slots[idx] = typeof init === 'function' ? init() : init
    const set = value => {
      const next = typeof value === 'function' ? value(s.slots[idx]) : value
      if (next !== s.slots[idx]) { s.slots[idx] = next; dirtyBox.value = true }
    }
    return [s.slots[idx], set]
  }
  const useRef = init => {
    const s = current
    const idx = s.idx++
    if (!(idx in s.refs)) s.refs[idx] = { current: init }
    return s.refs[idx]
  }
  const useMemo = fn => fn()
  const useId = () => 'id-' + Math.random().toString(36).slice(2, 8)
  const useEffect = (fn, deps) => {
    const s = current
    const idx = s.idx++
    s.effects.push({ idx, fn, deps: deps === undefined ? null : deps })
  }
  const React = { createElement, Fragment, useState, useRef, useMemo, useId, useEffect }
  const require = name => {
    if (name === 'react') return React
    if (name === 'react-dom') return {}
    return {}
  }

  function runEffects() {
    for (const [, s] of stores) {
      for (const eff of s.effects) {
        const prev = s.effectMeta[eff.idx]
        const prevDeps = prev ? prev.deps : undefined
        const changed = prevDeps === undefined || eff.deps === null || !prevDeps || prevDeps.length !== eff.deps.length || eff.deps.some((d, i) => d !== prevDeps[i])
        if (changed) {
          if (prev && typeof prev.cleanup === 'function') { try { prev.cleanup() } catch {} }
          try {
            const cleanup = eff.fn()
            s.effectMeta[eff.idx] = { deps: eff.deps, cleanup: typeof cleanup === 'function' ? cleanup : null }
          } catch (error) {
            hookError.value = hookError.value || ('effect error: ' + (error && error.message ? error.message : String(error)))
            s.effectMeta[eff.idx] = { deps: eff.deps, cleanup: null }
          }
        }
      }
      s.effects = []
    }
  }

  let elementCount = 0
  const seenComponents = new Set()
  const texts = new Set()
  const textList = []
  const classCounts = new Map()

  function renderNode(node, path) {
    if (node === null || node === undefined || node === false || node === true) return
    if (typeof node === 'string' || typeof node === 'number') { if (String(node).trim()) { texts.add(String(node)); textList.push(String(node).trim()) } return }
    if (Array.isArray(node)) { node.forEach((child, i) => renderNode(child, path + '[' + i + ']')); return }
    if (typeof node !== 'object') return
    const type = node.type
    const props = node.props || {}
    if (typeof props.className === 'string') { for (const cls of props.className.split(/\s+/)) { if (cls) classCounts.set(cls, (classCounts.get(cls) || 0) + 1) } }
    if (type === Fragment || type === undefined) { renderNode(props.children, path + '/F', path); return }
    if (typeof type === 'function') {
      const compPath = path + '/<' + (type.name || 'anon') + '>'
      seenComponents.add(type.name || 'anon')
      const store = storeFor(compPath)
      const prev = current
      current = store
      store.idx = 0
      store.effects = []
      let out = null
      try { out = type(props) } catch (error) {
        hookError.value = hookError.value || ('render error in ' + (type.name || 'component') + ': ' + (error && error.stack ? error.stack : String(error)))
        out = null
      } finally {
        current = prev
      }
      renderNode(out, compPath + '/out')
      return
    }
    elementCount += 1
    renderNode(props.children, path + '/<' + String(type) + '>')
  }

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  return {
    require,
    render: async (component, props) => {
      const renderPass = () => { renderNode(createElement(component, props || {}), 'root'); runEffects() }
      elementCount = 0
      seenComponents.clear()
      texts.clear()
      textList.length = 0
      classCounts.clear()
      dirtyBox.value = false
      renderPass()
      await sleep(5)
      let passes = 1
      while (passes < 30) {
        if (dirtyBox.value) dirtyBox.value = false
        else await sleep(5)
        elementCount = 0
        renderPass()
        passes += 1
        await sleep(2)
        if (!dirtyBox.value && passes > 2) break
      }
      return { elements: elementCount, passes, components: Array.from(seenComponents), texts: Array.from(texts), textList: textList.slice(), classCounts: Object.fromEntries(classCounts), error: hookError.value }
    },
    stores,
  }
}

// ---------------- 沙箱：加载 client.js 并拿到插件模块 ----------------
function loadPluginModule(stage, mutate = null) {
  const runtime = createRuntime()
  const state = JSON.parse(JSON.stringify(baseState))
  const project = state.projects[0]
  project.lastStage = stage
  // 模拟后端 enrichProjectView 计算出的门禁与统计字段
  project.whitebox = project.whitebox || {}
  project.whitebox.gate = { status: 'passed', unlocked: true, label: '门禁通过（VDOM 干跑）' }
  project.whitebox.gateOverride = { at: new Date().toISOString(), reason: 'VDOM 干跑：放行门禁' }
  project.review = project.review || {}
  const reviewItems = Array.isArray(project.review.items) ? project.review.items : []
  project.review.summary = {
    id: project.links && project.links.reviewRunId ? project.links.reviewRunId : 'rv-vdom',
    status: reviewItems.some(it => it.status === 'failed') ? 'failed' : (reviewItems.length > 0 ? 'passed' : 'ready'),
    total: reviewItems.length,
    passed: reviewItems.filter(it => it.status === 'passed').length,
    failed: reviewItems.filter(it => it.status === 'failed').length,
    ready: reviewItems.filter(it => it.status !== 'passed' && it.status !== 'failed').length,
    updatedAt: new Date().toISOString(),
  }
  project.design = project.design || {}
  // 保证 ② 设计在当前活动项目无用例时仍覆盖“用例列表”视图（工作区另由真实浏览器走查）
  if (stage === 'design' && ((project.design.modules || []).reduce((n, m) => n + ((m.cases || []).length), 0) === 0)) {
    project.design.modules = [{
      id: 'mod-vdom', name: 'VDOM 示例模块', route: '/', mode: 'fast',
      cases: [{ id: 'TC-001', title: 'VDOM 示例用例', priority: 'P0', precondition: '', steps: '1. 打开页面\n2. 点击按钮', expected: '正常显示', category: '功能', checked: true }],
    }]
  }
  project.design.totalCases = (project.design.modules || []).reduce((n, m) => n + ((m.cases || []).length), 0)
  project.design.checkedCases = (project.design.modules || []).reduce((n, m) => n + ((m.cases || []).filter(c => c.checked !== false).length), 0)
  if (stage === 'review') {
    project.policy = project.policy || {}
    project.policy.gatePolicy = 'off'
  }
  if (typeof mutate === 'function') mutate(state, project)
  const sandbox = {
    console,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    fetch: async url => {
      const u = String(url)
      const data = u.includes('?testCenter=1') ? JSON.parse(JSON.stringify(state)) : {}
      return { ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) }
    },
    URL, URLSearchParams, AbortController, TextEncoder, TextDecoder, Buffer,
    encodeURIComponent, decodeURIComponent, structuredClone,
  }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox
  sandbox.self = sandbox
  sandbox.location = { href: 'http://127.0.0.1/', origin: 'http://127.0.0.1', search: '', pathname: '/' }
  sandbox.navigator = { userAgent: 'node-vdom' }
  sandbox.document = {
    getElementById: () => null,
    querySelectorAll: () => [],
    querySelector: () => null,
    createElement: () => ({ style: {}, classList: { add: () => {}, remove: () => {} }, appendChild: () => {}, setAttribute: () => {}, remove: () => {}, addEventListener: () => {} }),
    head: { append: () => {} },
    body: { appendChild: () => {} },
    addEventListener: () => {},
    removeEventListener: () => {},
    cookie: '',
  }
  sandbox.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  sandbox.window.__ModuleLoader__ = { load: m => { sandbox.__pluginModule = m } }
  sandbox.window.addEventListener = () => {}
  sandbox.window.removeEventListener = () => {}
  sandbox.window.confirm = () => true
  sandbox.window.prompt = () => ''
  sandbox.window.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })
  vm.createContext(sandbox)
  vm.runInContext(readFileSync(CLIENT, 'utf8'), sandbox, { filename: 'client.js' })
  const plugin = sandbox.__pluginModule
  if (!plugin) throw new Error('module loader did not capture plugin')
  const exported = plugin.factory(runtime.require)
  const registered = {}
  const ctx = {
    effect: fn => { try { return fn() } catch {} },
    slots: {
      inject: (name, fn) => { try { fn() } catch {} },
      register: (slot, component) => { registered[slot.key || slot.name] = component; return () => {} },
    },
    uiWorkspace: {},
    sessions: {},
  }
  exported.apply(ctx)
  return { root: registered['dumate-test-pipeline'], runtime }
}

const STAGE_KEYWORDS = {
  config: ['项目与源码', '环境与账号列表', '代码仓库关联（Gitee / Git）', '删除当前项目'],
  design: ['页面 / 模块', '＋ 新增用例', '↩ 撤销', '确认用例，进入 ③ 白盒'],
  whitebox: ['第一步：扫描后端源码接口', '不发请求', '危险接口'],
  review: ['评审用例列表', '运行评审', '证据', '代码', '日志', '用例依据'],
}

test('PipelineWorkbench renders all 4 stages in Node VDOM without errors', async t => {
  if (!baseState) { t.skip('runtime/harness-home/test-center-state.json 不存在，跳过 VDOM 干跑'); return }
  const results = []
  for (const stage of ['config', 'design', 'whitebox', 'review']) {
    const { root, runtime } = loadPluginModule(stage)
    assert.equal(typeof root, 'function', stage + ': PipelineWorkbench 未注册')
    const out = await runtime.render(root, { pickDirectory: async () => null, onNavigatePanel: () => {} })
    const missing = (STAGE_KEYWORDS[stage] || []).filter(k => !out.texts.some(text => text.includes(k)))
    results.push({ stage, elements: out.elements, passes: out.passes, error: out.error, missing, texts: [...out.texts] })
  }
  for (const row of results) {
    assert.ok(row.elements > (row.stage === 'whitebox' ? 20 : 40), row.stage + ': 渲染元素过少（疑似白屏）' + row.elements)
    assert.equal(row.error, '', row.stage + ': 渲染报错 ' + String(row.error).slice(0, 400))
    assert.equal(row.missing.length, 0, row.stage + ': 缺少关键 UI 文案 ' + row.missing.join('|'))
  }
  const reviewTexts = (results.find(r => r.stage === 'review') || {}).texts || []
  const forbidden = ['第一步：AI 生成测试代码', '一键生成代码并运行评审', '新增用例尚未生成脚本']
  for (const text of forbidden) {
    assert.equal(reviewTexts.some(t => t.includes(text)), false, '④ 评审仍存在重复/误导入口：' + text)
  }
  assert.ok(reviewTexts.some(t => t.includes('用例依据')), '④ 评审缺少依据浮层开关')
  console.log('VDOM 干跑结果：' + results.map(r => r.stage + '=' + r.elements + ' 元素/' + r.passes + ' 次渲染').join('，'))
})

test('VDOM uses one stop button/one progress bar and compact review basis without legacy shell', async t => {
  if (!baseState) { t.skip('runtime state missing'); return }
  const reviewCards = [
    { id: 'TC-901', caseId: 'TC-901', title: '药品信息库初始化', pageName: '药品信息库', moduleName: '药品信息库', priority: 'P0', steps: '1. 打开页面\n2. 查看列表', expected: '列表正常展示', status: 'failed', hasScript: true, code: 'goto', error: '断言失败：页面未找到 input[name=keyword]', traceSteps: [] },
    { id: 'TC-902', caseId: 'TC-902', title: '通过用例', pageName: '首页', moduleName: '首页', priority: 'P1', steps: '1. 打开首页', expected: '正常', status: 'passed', hasScript: true, code: 'goto', traceSteps: [] },
  ]
  const { root, runtime } = loadPluginModule('review', (state, project) => {
    project.design.modules = [{ id: 'm', name: '药品信息库', route: '/drugs', cases: reviewCards.map(c => ({ ...c })) }]
    project.design.totalCases = 2
    project.design.checkedCases = 2
    project.review.caseCards = reviewCards
    project.review.items = reviewCards
    project.review.summary = { total: 2, designTotal: 2, designPages: 1, scriptCount: 2, reviewedCount: 2, passed: 1, failed: 1, passRate: 50 }
    state.activeRun = { id: 'run-vdom', projectId: project.id, stage: 'review_code', label: 'AI 生成测试代码', progress: 42, detail: '生成中', startedAt: new Date().toISOString() }
  })
  const out = await runtime.render(root, { pickDirectory: async () => null, onNavigatePanel: () => {} })
  assert.equal(out.error, '')
  const stopCount = (out.textList || []).filter(text => text === '停止' || text === '正在停止…').length
  assert.equal(stopCount, 1, '运行中全屏必须只有 1 个停止按钮，实际=' + stopCount)
  assert.equal((out.textList || []).includes('停止当前任务'), false, '阶段条右侧不应再有第三个停止按钮')
  assert.equal((out.textList || []).includes('撤回停止'), false, '不应再有旧版撤回停止按钮')
  const pbarCount = Number((out.classCounts || {})['tc-pct'] || 0)
  assert.equal(pbarCount, 1, '运行中全屏必须只有 1 条进度条，实际=' + pbarCount)
  assert.ok((out.textList || []).some(text => text.includes('用例依据')), '缺少紧凑评审依据浮层开关')
  assert.equal((out.textList || []).filter(text => text === 'AI 修复并重跑').length, 1, '④ 仅允许 1 个 AI 修复并重跑按钮')
  assert.equal((out.textList || []).some(text => text.includes('重新录制此用例')), false, '不应再出现重新录制此用例按钮')
  assert.ok((out.textList || []).some(text => text.includes('失败：')), '缺少紧凑失败摘要条')
  const source = readFileSync(CLIENT, 'utf8')
  assert.ok(source.includes('--pri:#2563EB'), '缺少经典研发蓝主色变量')
  assert.ok(source.includes('.tc-btn.pri') && source.includes('background:#2563EB!important'), '主按钮未统一研发蓝')
  assert.ok(source.includes('Promise.race') && source.includes('AI 修复超时') && source.includes('setRvExecuting(false)'), 'AI 修复缺少超时/异常释放 fixing 状态')
})

test('single 40px topbar, collapsible stage menu and zero-scroll evidence board markers exist', () => {
  const source = readFileSync(CLIENT, 'utf8')
  assert.ok(source.includes('tc-top-v2'), '缺少单行 40px 顶栏')
  assert.equal(source.includes('"tc-brand"'), false, '品牌标题栏应删除')
  assert.equal(source.includes('"tc-rail"'), false, '常驻四阶段横条应删除')
  assert.ok(source.includes('setStageMenuOpen'), '缺少可折叠阶段切换菜单')
  assert.ok(source.includes('stageMenuOpen && h("div"'), '缺少阶段下拉面板')
  assert.ok(source.includes('flex: "0 0 68%"'), '视频区未占 68% 宽')
  assert.ok(source.includes('minHeight: "155px"'), '步骤截图区缺少最小高度')
  assert.ok(source.includes('执行步骤 (') && source.includes('步骤截图 ('), '缺少执行步骤/步骤截图两区')
  assert.ok(source.includes('rvLightboxShot'), '缺少视频/截图放大弹窗')
  assert.ok(source.includes('AI 修复并重跑'), '失败用例缺少 AI 修复入口')
  assert.ok(source.includes('"证据"') && source.includes('"代码"') && source.includes('"日志"'), '缺少证据/代码/日志模式切换')
  assert.ok(source.includes('"大屏放大"') && source.includes('"下载视频"'), '视频工具栏缺少大屏放大/下载视频')
  assert.ok(/const \[rvBasisOpen, setRvBasisOpen\] = useState\(false\)/.test(source), '用例依据浮层必须默认收起')
  assert.ok(source.includes('rvCheckedIds') && source.includes('重新生成已选代码') && source.includes('仅重新生成失败用例代码'), '缺少④范围重生成/勾选')
  assert.ok(source.includes('重生成代码') && source.includes('运行已选') && source.includes('仅重跑失败'), '缺少单条重生成/已选运行')
  assert.ok(source.includes('导出白盒报告 (HTML)'), '预览弹窗缺少导出白盒报告按钮')
  assert.ok(source.includes('tcResolveLogin') && source.includes('登录接口') && source.includes('自动识别'), '缺少登录接口自动识别 UI')
  assert.ok(source.includes('登录配置自动识别失败') && source.includes('去 ① 手动设置'), '缺少评审前登录失败内联提示')
})
