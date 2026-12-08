// T21 验收：在真实 Chromium 里按单条用例协议执行录制器（附录 B1）。
// 没有 Python 或 Playwright 时整组跳过，并打印跳过原因。
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { run, pythonArgv } from '../../server/process.mjs'
import { pythonPath, scriptPath } from '../../server/python/runtime.mjs'
import { makeTempDir, removeDir } from '../helpers/env.mjs'

const PASSWORD = 'P@ss-测试-123'

const python = pythonPath()
let playwrightReady = false
if (python) {
  try {
    const probe = await run(python, ['-c', "import playwright; print('ok')"], { timeoutMs: 60000 })
    playwrightReady = probe.code === 0 && probe.stdout.includes('ok')
  } catch (error) {
    console.error(`[test] 检测 Playwright 失败：${error?.message || error}`)
    playwrightReady = false
  }
}

function skipIfNoEnv(t) {
  if (!python) {
    t.skip('跳过：未安装 Python')
    return true
  }
  if (!playwrightReady) {
    t.skip('跳过：未安装 Playwright')
    return true
  }
  return false
}

const tickScript = `
  let n = 0
  setInterval(() => {
    n += 1
    const node = document.getElementById('tick')
    if (node) node.textContent = 'tick-' + n + '-' + Date.now()
  }, 5)
`

const PAGES = {
  '/ok': `<!doctype html><html><body>
    <div id="tick" style="font-size:40px">tick-0</div>
    <input id="orderNo" />
    <button id="search">查询</button>
    <table><tbody><tr><td>订单1</td></tr></tbody></table>
    <script>${tickScript}</script>
  </body></html>`,
  '/empty': `<!doctype html><html><body>
    <div id="list"></div>
    <div id="empty">暂无数据</div>
  </body></html>`,
  '/missing': `<!doctype html><html><body><div id="app">没有目标元素</div></body></html>`,
  '/admin': `<!doctype html><html><body><div id="admin">超级管理员</div></body></html>`,
  '/stock': `<!doctype html><html><body><div id="stock">库存 500 件</div></body></html>`,
  '/form': `<!doctype html><html><body>
    <select id="status">
      <option value="paid">已支付</option>
      <option value="unpaid">未支付</option>
    </select>
    <div id="hidden" style="display:none">隐藏内容</div>
    <button id="submitDisabled" disabled>提交</button>
    <div role="alert" class="error">用户名或密码错误</div>
    <a id="next" href="/next">下一页</a>
  </body></html>`,
  '/next': `<!doctype html><html><body><div id="next-page">下一页</div></body></html>`,
  '/login': `<!doctype html><html><body><div id="app">请登录</div></body></html>`,
  '/error-text': `<!doctype html><html><body><div id="app">请求失败，请稍后重试</div></body></html>`,
}

const server = createServer((request, response) => {
  const pathname = new URL(String(request.url || '/'), 'http://127.0.0.1').pathname
  if (pathname === '/http500') {
    response.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end('<div>出错了</div>')
    return
  }
  if (pathname === '/protected') {
    response.writeHead(302, { Location: '/login' })
    response.end()
    return
  }
  const body = PAGES[pathname]
  if (!body) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('not found')
    return
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  response.end(body)
})
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})
const PORT = server.address().port
const BASE_URL = `http://127.0.0.1:${PORT}`

after(() => new Promise(resolve => {
  server.closeAllConnections()
  server.close(() => resolve())
}))

function buildPayload(evidenceDir, caseDef = {}, overrides = {}) {
  const steps = Array.isArray(caseDef.steps) ? caseDef.steps : []
  return {
    evidenceDir,
    baseUrl: BASE_URL,
    login: {
      auto: false,
      path: '/login',
      mode: 'json',
      baseUrl: BASE_URL,
      username: '',
      password: '',
    },
    case: {
      id: 'C-0001',
      title: '录制器测试用例',
      negative: false,
      isLoginCase: false,
      steps,
      ...caseDef,
    },
    timeouts: { navigationMs: 15000, elementMs: 8000, actionMs: 5000 },
    video: false,
    ...overrides,
  }
}

async function runRecorder(payload) {
  const result = await run(python, pythonArgv(scriptPath('recorder.py'), []), {
    stdin: JSON.stringify(payload),
    timeoutMs: 120000,
  })
  return { result, text: String(result.stdout || '') }
}

function parseResult(result, text) {
  assert.equal(result.timedOut, false, '录制器执行超时')
  assert.equal(result.code, 0, `录制器退出码 ${result.code}：${result.stderr}`)
  const lines = String(text || '').trim().split(/\r?\n/).filter(Boolean)
  assert.ok(lines.length > 0, `录制器没有输出 JSON：${result.stderr}`)
  return JSON.parse(lines[lines.length - 1])
}

async function pngFiles(dir) {
  const names = await readdir(dir)
  return names.filter(name => name.endsWith('.png')).sort()
}

async function assertScreenshotsUnique(dir, files) {
  assert.ok(files.length > 0, '证据目录里没有任何截图')
  const buffers = await Promise.all(files.map(name => readFile(join(dir, name))))
  const unique = new Set(buffers.map(buffer => buffer.toString('base64')))
  assert.equal(unique.size, buffers.length, '截图内容出现重复，疑似复制了其它步骤的截图')
}

test('全部断言成立时所有步骤 ok，正向失败为空，截图数量一致且不重复', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0001')
    const payload = buildPayload(evidenceDir, {
      steps: [
        { op: 'goto', path: '/ok', label: '打开订单页' },
        { op: 'fill', selector: '#orderNo', value: 'SO20240001', label: '输入订单号' },
        { op: 'click', selector: '#search', label: '点击查询' },
        { op: 'expect_visible', selector: 'table tbody tr', label: '列表出现结果' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.equal(output.caseId, 'C-0001')
    assert.deepEqual(output.steps.map(step => step.status), ['ok', 'ok', 'ok', 'ok'])
    assert.equal(output.positiveFailure, null)
    assert.deepEqual(output.failedResponses, [])
    assert.equal('status' in output, false, '录制器不应输出最终 status')
    assert.equal(output.log, 'log.txt')

    const files = await pngFiles(evidenceDir)
    const withScreenshot = output.steps.filter(step => step.screenshot).length
    assert.equal(files.length, 4, '四个步骤都应有截图')
    assert.equal(files.length, withScreenshot, 'PNG 数量必须等于有截图的步骤数')
    assert.deepEqual(output.steps.map(step => step.screenshot), ['01.png', '02.png', '03.png', '04.png'])
    await assertScreenshotsUnique(evidenceDir, files)
  } finally {
    await removeDir(dir)
  }
})

test('元素不存在时该步 failed，后续步骤 not_run 且不执行', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0002')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0002',
      steps: [
        { op: 'goto', path: '/missing', label: '打开页面' },
        { op: 'expect_visible', selector: '#not-there', label: '断言目标元素可见' },
        { op: 'expect_text', text: '不会执行', label: '后续断言' },
      ],
    }, { timeouts: { navigationMs: 15000, elementMs: 1500, actionMs: 5000 } })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(step => step.status), ['ok', 'failed', 'not_run'])
    assert.ok(output.steps[1].error.includes('未找到目标元素'), output.steps[1].error)
    assert.equal(output.steps[2].screenshot, '')
    assert.equal(output.steps[2].ms, 0)
  } finally {
    await removeDir(dir)
  }
})

test('列表为空且显示暂无数据时按 empty_state_visible 放宽', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0003')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0003',
      steps: [
        { op: 'goto', path: '/empty', label: '打开空列表页' },
        { op: 'expect_visible', selector: '#list tr', label: '断言列表出现记录' },
      ],
    }, { timeouts: { navigationMs: 15000, elementMs: 1500, actionMs: 5000 } })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.equal(output.steps[1].status, 'relaxed')
    assert.equal(output.steps[1].relax.rule, 'empty_state_visible')
    assert.ok(output.steps[1].relax.detail.includes('暂无'), output.steps[1].relax.detail)
    assert.equal(output.positiveFailure, null)
  } finally {
    await removeDir(dir)
  }
})

test('页面含超级管理员但期望文案不存在时 failed，且不误判正向失败', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0004')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0004',
      steps: [
        { op: 'goto', path: '/admin', label: '打开管理员页' },
        { op: 'expect_text', text: '管理员列表', label: '断言管理员列表文案' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.equal(output.steps[1].status, 'failed')
    assert.ok(output.steps[1].error.includes('管理员列表'), output.steps[1].error)
    assert.equal(output.positiveFailure, null)
    assert.deepEqual(output.failedResponses, [])
  } finally {
    await removeDir(dir)
  }
})

test('页面显示库存 500 件时不因数字 500 判失败', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0005')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0005',
      steps: [
        { op: 'goto', path: '/stock', label: '打开库存页' },
        { op: 'expect_text', text: '库存 500 件', label: '断言库存文案' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(step => step.status), ['ok', 'ok'])
    assert.equal(output.positiveFailure, null)
    assert.deepEqual(output.failedResponses, [])
  } finally {
    await removeDir(dir)
  }
})

test('select、expect_hidden、expect_value、expect_url 均按真实状态通过', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0006')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0006',
      steps: [
        { op: 'goto', path: '/form', label: '打开表单页' },
        { op: 'select', selector: '#status', value: 'paid', label: '选择已支付' },
        { op: 'expect_value', selector: '#status', value: 'paid', label: '断言下拉值' },
        { op: 'expect_hidden', selector: '#hidden', label: '断言隐藏内容不可见' },
        { op: 'expect_url', url: '/form', label: '断言地址包含 /form' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(step => step.status), ['ok', 'ok', 'ok', 'ok', 'ok'])
    assert.equal(output.positiveFailure, null)
  } finally {
    await removeDir(dir)
  }
})

test('wait_for、press 与同源完整地址的 expect_url 均可用', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0016')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0016',
      steps: [
        { op: 'goto', path: '/ok', label: '打开订单页' },
        { op: 'wait_for', selector: '#orderNo', label: '等待订单号输入框出现' },
        { op: 'fill', selector: '#orderNo', value: 'SO-2', label: '输入订单号' },
        { op: 'press', selector: '#orderNo', value: 'Enter', label: '按下回车' },
        { op: 'expect_url', url: `${BASE_URL}/ok`, label: '断言当前完整地址' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(step => step.status), ['ok', 'ok', 'ok', 'ok', 'ok'])
  } finally {
    await removeDir(dir)
  }
})

test('未知操作直接 failed 并停止后续步骤', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0017')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0017',
      steps: [
        { op: 'goto', path: '/ok', label: '打开订单页' },
        { op: 'hover', selector: '#orderNo', label: '不支持的操作' },
        { op: 'expect_visible', selector: '#orderNo', label: '后续断言' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(step => step.status), ['ok', 'failed', 'not_run'])
    assert.ok(output.steps[1].error.includes('不支持的操作'), output.steps[1].error)
  } finally {
    await removeDir(dir)
  }
})

test('负向用例点击禁用按钮时按 disabled_control 放宽', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0010')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0010',
      negative: true,
      steps: [
        { op: 'goto', path: '/form', label: '打开表单页' },
        { op: 'click', selector: '#submitDisabled', label: '点击禁用的提交按钮' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.equal(output.steps[1].status, 'relaxed')
    assert.equal(output.steps[1].relax.rule, 'disabled_control')
    assert.ok(output.steps[1].relax.detail.includes('提交'), output.steps[1].relax.detail)
  } finally {
    await removeDir(dir)
  }
})

test('负向用例期望文案不存在但出现错误反馈时按 error_feedback_visible 放宽', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0011')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0011',
      negative: true,
      steps: [
        { op: 'goto', path: '/form', label: '打开表单页' },
        { op: 'expect_text', text: '登录成功', label: '断言登录成功文案' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.equal(output.steps[1].status, 'relaxed')
    assert.equal(output.steps[1].relax.rule, 'error_feedback_visible')
    assert.ok(output.steps[1].relax.detail.includes('用户名或密码错误'), output.steps[1].relax.detail)
  } finally {
    await removeDir(dir)
  }
})

test('同源接口返回 500 时记录 failedResponses 并标记 http_5xx', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0012')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0012',
      steps: [
        { op: 'goto', path: '/http500', label: '打开服务器错误页' },
        { op: 'expect_text', text: '出错了', label: '后续断言' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(step => step.status), ['failed', 'not_run'])
    assert.equal(output.positiveFailure.kind, 'http_5xx')
    assert.equal(output.failedResponses[0].status, 500)
  } finally {
    await removeDir(dir)
  }
})

test('页面出现请求失败文案时标记 error_text', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0013')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0013',
      steps: [
        { op: 'goto', path: '/error-text', label: '打开错误提示页' },
        { op: 'expect_visible', selector: '#app', label: '断言错误区域可见' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(step => step.status), ['ok', 'ok'])
    assert.equal(output.positiveFailure.kind, 'error_text')
    assert.ok(output.positiveFailure.detail.includes('请求失败'), output.positiveFailure.detail)
  } finally {
    await removeDir(dir)
  }
})

test('非登录类用例被重定向到登录页时标记 redirect_login', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0014')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0014',
      steps: [
        { op: 'goto', path: '/protected', label: '打开受保护页面' },
        { op: 'expect_visible', selector: '#app', label: '断言登录页可见' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(step => step.status), ['ok', 'ok'])
    assert.equal(output.positiveFailure.kind, 'redirect_login')
    assert.ok(output.positiveFailure.detail.includes('/login'), output.positiveFailure.detail)
  } finally {
    await removeDir(dir)
  }
})

test('自动登录失败只记日志，不阻断裂例执行', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0015')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0015',
      steps: [
        { op: 'goto', path: '/ok', label: '打开订单页' },
        { op: 'expect_visible', selector: '#orderNo', label: '断言订单号输入框可见' },
      ],
    }, {
      login: {
        auto: true,
        path: '/login',
        mode: 'json',
        baseUrl: BASE_URL,
        username: 'tester01',
        password: PASSWORD,
      },
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(step => step.status), ['ok', 'ok'])
    assert.equal(output.positiveFailure, null)
    const logText = await readFile(join(evidenceDir, 'log.txt'), 'utf8')
    assert.ok(logText.includes('自动登录失败'), logText)
    assert.equal(logText.includes(PASSWORD), false, '日志里不得出现明文密码')
  } finally {
    await removeDir(dir)
  }
})

test('没有执行步骤时返回空 steps 并写入没有执行步骤的日志', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0007')
    const payload = buildPayload(evidenceDir, { id: 'C-0007', steps: [] })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps, [])
    assert.equal(output.log, 'log.txt')
    assert.equal(output.video, '')
    assert.equal(output.positiveFailure, null)
    const logText = await readFile(join(evidenceDir, 'log.txt'), 'utf8')
    assert.ok(logText.includes('没有执行步骤'), logText)
  } finally {
    await removeDir(dir)
  }
})

test('录制视频与日志，且日志和 stdout 不出现明文密码', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0008')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0008',
      steps: [
        { op: 'goto', path: '/ok', label: '打开页面' },
        { op: 'fill', selector: '#orderNo', value: '{{password}}', label: '输入密码占位符' },
        { op: 'expect_value', selector: '#orderNo', value: '{{password}}', label: '断言输入框值正确' },
      ],
    }, {
      login: {
        auto: false,
        path: '/login',
        mode: 'json',
        baseUrl: BASE_URL,
        username: '',
        password: PASSWORD,
      },
      video: true,
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(step => step.status), ['ok', 'ok', 'ok'])
    assert.equal(output.video, 'video.webm')
    assert.equal(output.log, 'log.txt')
    const videoStat = await stat(join(evidenceDir, 'video.webm'))
    assert.ok(videoStat.size > 0, '录屏文件不能为空')
    const logText = await readFile(join(evidenceDir, 'log.txt'), 'utf8')
    assert.ok(logText.length > 0)
    assert.equal(logText.includes(PASSWORD), false, '日志里不得出现明文密码')
    assert.equal(text.includes(PASSWORD), false, 'stdout 里不得出现明文密码')
    assert.equal(JSON.stringify(output).includes(PASSWORD), false, '结果里不得出现明文密码')
  } finally {
    await removeDir(dir)
  }
})

test('证据目录 PNG 数量等于有截图的步骤数且没有重复内容', async t => {
  if (skipIfNoEnv(t)) return
  const dir = await makeTempDir('zhice-rec-')
  try {
    const evidenceDir = join(dir, 'C-0009')
    const payload = buildPayload(evidenceDir, {
      id: 'C-0009',
      steps: [
        { op: 'goto', path: '/ok', label: '打开页面' },
        { op: 'fill', selector: '#orderNo', value: 'A-1', label: '输入订单号' },
        { op: 'click', selector: '#search', label: '点击查询' },
        { op: 'expect_visible', selector: '#orderNo', label: '断言输入框可见' },
      ],
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    const files = await pngFiles(evidenceDir)
    const withScreenshot = output.steps.filter(step => step.screenshot !== '').length
    assert.equal(files.length, withScreenshot)
    assert.equal(output.steps.every(step => step.screenshot !== ''), true)
    await assertScreenshotsUnique(evidenceDir, files)
  } finally {
    await removeDir(dir)
  }
})

test('SPA 表单自动登录：login.path 为空时命中前端 /auth/login 并识别 localStorage token', async t => {
  if (skipIfNoEnv(t)) return
  const feServer = createServer((req, res) => {
    if (req.url === '/auth/login') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end('<!doctype html><html><body><div id="mount"></div><script>'
        + 'setTimeout(()=>{document.getElementById("mount").innerHTML=`<form id="f"><input type="email" id="e"><input type="password" id="p"><button type="submit" id="s">Login</button></form>`;'
        + 'document.getElementById("f").onsubmit=(ev)=>{ev.preventDefault();localStorage.setItem("auth-token","tok123");location.href="/account";};},120);'
        + '</script></body></html>')
      return
    }
    if (req.url === '/account') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end('<!doctype html><html><body><h1 id="acct">账户主页</h1></body></html>')
      return
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('not found')
  })
  const apiServer = createServer((_req, res) => {
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end('{"error":"not found"}')
  })
  await new Promise(r => feServer.listen(0, '127.0.0.1', r))
  await new Promise(r => apiServer.listen(0, '127.0.0.1', r))
  const feUrl = `http://127.0.0.1:${feServer.address().port}`
  const apiUrl = `http://127.0.0.1:${apiServer.address().port}`
  const dir = await makeTempDir('zhice-rec-spa-')
  try {
    const evidenceDir = join(dir, 'C-SPA')
    const payload = buildPayload(evidenceDir, {
      id: 'C-SPA',
      steps: [{ op: 'goto', path: '/account', label: '打开账户' }, { op: 'expect_visible', selector: '#acct', label: '可见' }],
    }, {
      baseUrl: feUrl,
      login: { auto: true, path: '', mode: 'json', baseUrl: apiUrl, apiBaseUrl: apiUrl, username: 'u@example.com', password: PASSWORD },
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(s => s.status), ['ok', 'ok'])
    const logText = await readFile(join(evidenceDir, 'log.txt'), 'utf8')
    assert.ok(logText.includes('自动登录成功'), `日志应记录自动登录成功：${logText}`)
    assert.equal(logText.includes(PASSWORD), false)
  } finally {
    await removeDir(dir)
    await new Promise(r => feServer.close(r))
    await new Promise(r => apiServer.close(r))
  }
})

test('接口兜底自动登录：username 失败后自动重试 email 字段并命中 /users/login', async t => {
  if (skipIfNoEnv(t)) return
  const feServer = createServer((req, res) => {
    res.writeHead(req.url === '/' ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end('<!doctype html><html><body><div id="home">Home</div></body></html>')
  })
  const apiServer = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/users/login') {
      let body = ''
      req.on('data', chunk => { body += chunk })
      req.on('end', () => {
        const parsed = JSON.parse(body || '{}')
        if (parsed.email === 'u@example.com' && parsed.password === PASSWORD) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end('{"access_token":"jwt-ok"}')
          return
        }
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end('{"error":"Invalid login request"}')
      })
      return
    }
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end('{"error":"not found"}')
  })
  await new Promise(r => feServer.listen(0, '127.0.0.1', r))
  await new Promise(r => apiServer.listen(0, '127.0.0.1', r))
  const feUrl = `http://127.0.0.1:${feServer.address().port}`
  const apiUrl = `http://127.0.0.1:${apiServer.address().port}`
  const dir = await makeTempDir('zhice-rec-api-')
  try {
    const evidenceDir = join(dir, 'C-API')
    const payload = buildPayload(evidenceDir, {
      id: 'C-API',
      steps: [{ op: 'goto', path: '/', label: '打开首页' }, { op: 'expect_visible', selector: '#home', label: '可见' }],
    }, {
      baseUrl: feUrl,
      login: { auto: true, path: '', mode: 'json', baseUrl: feUrl, apiBaseUrl: apiUrl, username: 'u@example.com', password: PASSWORD },
    })
    const { result, text } = await runRecorder(payload)
    const output = parseResult(result, text)
    assert.deepEqual(output.steps.map(s => s.status), ['ok', 'ok'])
    const logText = await readFile(join(evidenceDir, 'log.txt'), 'utf8')
    assert.ok(logText.includes('自动登录成功'), `日志应记录自动登录成功：${logText}`)
    assert.equal(logText.includes(PASSWORD), false)
  } finally {
    await removeDir(dir)
    await new Promise(r => feServer.close(r))
    await new Promise(r => apiServer.close(r))
  }
})
