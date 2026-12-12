// 智测工坊桌面壳（独立目录版）
// 职责只有四件：挑一个空闲端口 → 拉起 app/server.mjs → 等它应答 → 开窗口。
// 业务代码一律不搬进来，这里只做进程与窗口，方便后面换 Tauri 壳或打成 SEA。
const { app, BrowserWindow, shell } = require('electron')
const { fork, execFileSync } = require('node:child_process')
const net = require('node:net')
const path = require('node:path')
const fs = require('node:fs')

const ROOT = path.resolve(__dirname, '..')
const LOG_DIR = path.join(__dirname, 'logs')
const SELF_CHECK = process.argv.includes('--self-check') || process.env.DUMATE_EXE_TEST === '1'
const DEVTOOLS = process.argv.includes('--dev') || process.env.DUMATE_DEV === '1'

let child = null
let win = null
let url = ''
let quitting = false

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function logFile(name) {
  ensureDir(LOG_DIR)
  return fs.createWriteStream(path.join(LOG_DIR, name), { flags: 'a' })
}

/** 端口交给系统分配：多开、上次没退干净都不会撞车。 */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.unref()
    probe.on('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

function startSidecar(port) {
  const entry = path.join(ROOT, 'app', 'server.mjs')
  if (!fs.existsSync(entry)) throw new Error('找不到本地服务入口：' + entry)
  const out = logFile('sidecar.out.log')
  const err = logFile('sidecar.err.log')
  child = fork(entry, [], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DUMATE_APP_PORT: String(port) }
  })
  child.stdout.on('data', chunk => { out.write(chunk); process.stdout.write('[sidecar] ' + chunk) })
  child.stderr.on('data', chunk => { err.write(chunk); process.stderr.write('[sidecar:err] ' + chunk) })
  child.on('exit', code => {
    console.log('[shell] 本地服务退出，code=' + code)
    if (!quitting && win && !win.isDestroyed()) {
      win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
        '<body style="font:14px/1.7 system-ui;padding:32px;color:#333"><h3>本地服务已退出</h3>' +
        '<p>code=' + code + '。日志在 desktop/logs/ 下，可关闭窗口后重新启动。</p></body>'))
    }
  })
}

async function waitReady(target, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(target, { signal: AbortSignal.timeout(1500) })
      if (res.ok) return true
    } catch (error) { /* 还没起来 */ }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return false
}

async function createWindow(port) {
  win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#eceee9',
    title: '智测工坊',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, spellcheck: false }
  })
  // 渲染进程的报错留一份在内存里：白屏时能直接看出是哪一行挂了。
  const consoleLines = []
  win.webContents.on('console-message', (event, level, message, line, sourceId) => {
    consoleLines.push('[' + level + '] ' + message + ' (' + sourceId + ':' + line + ')')
    if (consoleLines.length > 50) consoleLines.shift()
    if (DEVTOOLS) console.log('[renderer] ' + message)
  })
  win.once('ready-to-show', () => win.show())
  // 站内链接留在应用里，外链交给系统浏览器，别把应用变成浏览器。
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/.test(target)) shell.openExternal(target)
    return { action: 'deny' }
  })

  const ready = await waitReady(url, 30000)
  if (!ready) {
    console.error('[shell] 本地服务 30 秒内没有应答：' + url)
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      '<body style="font:14px/1.7 system-ui;padding:32px;color:#333"><h3>本地服务没有起来</h3>' +
      '<p>请查看 desktop/logs/sidecar.err.log。</p></body>'))
    if (SELF_CHECK) app.quit()
    return
  }
  await win.loadURL(url)
  if (DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' })

  if (!SELF_CHECK) return
  // 等真实界面渲染出来再截图：固定等 4 秒经常停在"正在载入"。
  const deadline = Date.now() + 25000
  while (Date.now() < deadline) {
    const ready = await win.webContents
      .executeJavaScript("!!document.querySelector('.zc-config-layout, .zc-shell, .zc-stepnav')", true)
      .catch(() => false)
    if (ready) break
    await new Promise(resolve => setTimeout(resolve, 400))
  }
  await new Promise(resolve => setTimeout(resolve, 1500))
  const bodyLength = await win.webContents
    .executeJavaScript("(document.body && document.body.innerText || '').trim().length", true)
    .catch(() => 0)
  const image = await win.webContents.capturePage()
  const outDir = path.join(__dirname, '.ui-check')
  ensureDir(outDir)
  fs.writeFileSync(path.join(outDir, 'window.png'), image.toPNG())
  console.log('[shell] 自检截图：' + path.join(outDir, 'window.png'))
  if (!bodyLength) {
    // 截图成功不等于界面成功：正文为空基本就是渲染报错，直接判失败并留下渲染日志。
    fs.writeFileSync(path.join(outDir, 'renderer.log'), consoleLines.join('\n'))
    console.error('[shell] 自检失败：页面正文为空（渲染报错），见 ' + path.join(outDir, 'renderer.log'))
    app.exit(1)
    return
  }
  app.quit()
}

function stopSidecar() {
  if (!child) return
  if (child.exitCode !== null || child.signalCode !== null) return   // 已经退了，不必再收
  const pid = child.pid
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
    else process.kill(-pid, 'SIGTERM')
  } catch (error) {
    // taskkill 失败（进程已退出、或没有权限）时退回直接 kill，别让退出流程报错。
    try { child.kill() } catch (ignored) { /* 进程已经没了 */ }
  }
}

app.whenReady().then(async () => {
  try {
    const port = await freePort()
    url = 'http://127.0.0.1:' + port + '/'
    ensureDir(LOG_DIR)
    fs.writeFileSync(path.join(LOG_DIR, 'last-url.txt'), url + '\n' + new Date().toISOString() + '\n')
    console.log('[shell] 本地地址：' + url)
    startSidecar(port)
    await createWindow(port)
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(port) })
  } catch (error) {
    console.error('[shell] 启动失败：' + String(error && error.stack ? error.stack : error))
    app.quit()
  }
})

app.on('before-quit', () => { quitting = true; stopSidecar() })
app.on('window-all-closed', () => { stopSidecar(); if (process.platform !== 'darwin') app.quit() })
process.on('exit', stopSidecar)
