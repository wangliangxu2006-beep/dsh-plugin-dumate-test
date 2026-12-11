// Electron 主进程：起本地服务，开窗口，退出时收掉服务。
const { app, BrowserWindow } = require('electron')
const { fork } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')

const PORT = Number(process.env.DUMATE_APP_PORT || 18770)
const TEST_MODE = process.env.DUMATE_EXE_TEST === '1'
let serverProcess = null
let win = null

function startServer() {
  const entry = path.join(__dirname, '..', 'app', 'server.mjs')
  serverProcess = fork(entry, [], { stdio: 'inherit', env: { ...process.env, DUMATE_APP_PORT: String(PORT) } })
  serverProcess.on('exit', code => { console.log('[electron] 本地服务退出：' + code) })
}

async function waitForServer(timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch('http://127.0.0.1:' + PORT + '/')
      if (res.ok) return true
    } catch (error) { /* 服务还没起来，继续等 */ }
    await new Promise(resolve => setTimeout(resolve, 300))
  }
  return false
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#eceee9',
    title: '智测工坊',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  })
  const ready = await waitForServer(20000)
  if (!ready) {
    console.error('[electron] 本地服务没有在 20 秒内就绪')
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<h3>本地服务启动失败，请查看控制台</h3>'))
    if (TEST_MODE) app.quit()
    return
  }
  await win.loadURL('http://127.0.0.1:' + PORT + '/')
  if (!TEST_MODE) return
  // 自检模式：抓一张图就退出，方便在命令行验证
  await new Promise(resolve => setTimeout(resolve, 4000))
  const image = await win.webContents.capturePage()
  const outDir = path.join(__dirname, '..', '.ui-check', 'exe')
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'window.png'), image.toPNG())
  console.log('[electron] 自检截图已保存')
  app.quit()
}

app.whenReady().then(async () => {
  startServer()
  await createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => {
  if (serverProcess) { try { serverProcess.kill() } catch (error) { console.log('[electron] 服务未能关闭') } }
  if (process.platform !== 'darwin') app.quit()
})
