// 演示商城：只使用 Node 内置 http，提供登录、订单列表与订单详情页面，以及 5 个接口。
// 服务器不依赖 src/ 里的文件；src/ 只用于页面与接口扫描。
import { createServer } from 'node:http'
const ORDERS = [
  { id: 'SO001', status: '待发货', amount: 128.00, customer: '张三' },
  { id: 'SO002', status: '已发货', amount: 256.5, customer: '李四' },
  { id: 'SO003', status: '已完成', amount: 99.00, customer: '王五' },
]
const TOKEN = 'demo-token'
const USERNAME = 'tester01'
const PASSWORD = 'pass123'
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => HTML_ESCAPES[char])
}
function layout(title, body) {
  const style = 'body{font-family:system-ui,sans-serif;margin:24px;color:#222}'
    + 'table{border-collapse:collapse;margin-top:12px}'
    + 'td,th{border:1px solid #ccc;padding:6px 10px;text-align:left}'
    + '#emptyState{margin-top:12px;color:#555}'
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>`
    + `<style>${style}</style></head><body>${body}</body></html>`
}

function loginPage() {
  return layout('登录 - 演示商城', `<main>
<h1>演示商城登录</h1>
<form id="loginForm" method="post" action="/api/auth/login">
  <p><label for="username">用户名</label><input id="username" name="username" autocomplete="username" required></p>
  <p><label for="password">密码</label><input id="password" name="password" type="password" required></p>
  <p><button type="submit">登录</button></p>
</form>
<p id="loginMessage" role="alert"></p>
</main>
<script>
document.getElementById('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  const message = document.getElementById('loginMessage')
  try {
    const response = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: document.getElementById('username').value,
        password: document.getElementById('password').value }) })
    if (!response.ok) { message.textContent = '登录失败，请检查用户名和密码'; return }
    location.href = '/orders'
  } catch (error) { message.textContent = '登录请求失败，请确认演示服务已启动' }
})
</script>`)
}

function ordersPage() {
  return layout('订单列表 - 演示商城', `<main>
<h1>订单列表</h1>
<p><input id="orderNo" placeholder="请输入订单号"><button id="search" type="button">查询</button></p>
<table id="orderTable" class="order-table">
  <thead><tr><th>订单号</th><th>状态</th><th>金额</th><th>客户</th></tr></thead>
  <tbody id="orderBody"></tbody>
</table>
<div id="emptyState" style="display:none">暂无数据</div>
</main>
<script>
const orders = ${JSON.stringify(ORDERS).replace(/</g, '\\u003c')}
const body = document.getElementById('orderBody')
const emptyState = document.getElementById('emptyState')
function render(list) {
  body.replaceChildren()
  for (const order of list) {
    const row = document.createElement('tr')
    row.className = 'order-row'
    for (const value of [order.id, order.status, order.amount.toFixed(2), order.customer]) {
      const cell = document.createElement('td'); cell.textContent = value; row.appendChild(cell)
    }
    body.appendChild(row)
  }
  emptyState.style.display = list.length === 0 ? 'block' : 'none'
}
function search() {
  const keyword = document.getElementById('orderNo').value.trim().toUpperCase()
  render(keyword ? orders.filter(order => order.id.includes(keyword)) : orders)
}
document.getElementById('search').addEventListener('click', search)
render(orders)
</script>`)
}

function detailPage(order) {
  return layout(`订单 ${escapeHtml(order.id)} - 演示商城`, `<main>
<h1>订单详情</h1>
<dl>
  <dt>订单号</dt><dd id="orderId">${escapeHtml(order.id)}</dd>
  <dt>状态</dt><dd id="orderStatus">${escapeHtml(order.status)}</dd>
  <dt>金额</dt><dd id="orderAmount">${order.amount.toFixed(2)}</dd>
  <dt>客户</dt><dd id="orderCustomer">${escapeHtml(order.customer)}</dd>
</dl>
<button id="cancelBtn" type="button">取消订单</button>
</main>`)
}

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(value))
}

function html(response, body) {
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(body)
}

async function readBody(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

function credentialsOf(request, body) {
  const contentType = String(request.headers['content-type'] || '')
  if (contentType.includes('application/json')) {
    try {
      const value = JSON.parse(body || '{}')
      return { username: value.username, password: value.password }
    } catch (error) {
      console.error(`[demo-shop] 登录请求不是合法 JSON：${error?.message || error}`)
      return { username: '', password: '' }
    }
  }
  const form = new URLSearchParams(body)
  return { username: form.get('username') || '', password: form.get('password') || '' }
}
/** 启动演示商城；port 为 0 时由系统分配随机端口。 */
export async function startDemoShop({ port = 0 } = {}) {
  const stats = { deleteCalls: 0, cancelCalls: 0, loginCalls: 0, requests: [] }
  const server = createServer(async (request, response) => {
    const pathname = new URL(String(request.url || '/'), 'http://127.0.0.1').pathname
    stats.requests.push(`${request.method} ${pathname}`)
    try {
      if (request.method === 'GET' && pathname === '/') {
        response.writeHead(302, { Location: '/login', 'Content-Type': 'text/html; charset=utf-8' })
        response.end()
        return
      }
      if (request.method === 'GET' && pathname === '/login') return html(response, loginPage())
      if (request.method === 'GET' && pathname === '/orders') return html(response, ordersPage())
      if (request.method === 'GET' && pathname.startsWith('/orders/')) {
        const id = decodeURIComponent(pathname.slice('/orders/'.length))
        const order = ORDERS.find(item => item.id === id)
        return order ? html(response, detailPage(order)) : json(response, 404, { error: '订单不存在' })
      }
      if (request.method === 'POST' && pathname === '/api/auth/login') {
        stats.loginCalls += 1
        const credentials = credentialsOf(request, await readBody(request))
        if (credentials.username === USERNAME && credentials.password === PASSWORD) {
          response.setHeader('Set-Cookie', 'demo_session=abc; Path=/')
          return json(response, 200, { token: TOKEN })
        }
        return json(response, 401, { error: '用户名或密码错误' })
      }
      if (request.method === 'GET' && pathname === '/api/orders') {
        if (request.headers.authorization !== `Bearer ${TOKEN}`) return json(response, 401, { error: '未登录' })
        return json(response, 200, { data: ORDERS })
      }
      if (request.method === 'GET' && pathname.startsWith('/api/orders/')) {
        const id = decodeURIComponent(pathname.slice('/api/orders/'.length))
        const order = ORDERS.find(item => item.id === id)
        return order ? json(response, 200, { data: order }) : json(response, 404, { error: '订单不存在' })
      }
      if (request.method === 'POST' && pathname.startsWith('/api/orders/') && pathname.endsWith('/cancel')) {
        stats.cancelCalls += 1
        const id = decodeURIComponent(pathname.slice('/api/orders/'.length, -'/cancel'.length))
        return ORDERS.some(item => item.id === id)
          ? json(response, 200, { ok: true })
          : json(response, 404, { error: '订单不存在' })
      }
      if (request.method === 'DELETE' && pathname.startsWith('/api/orders/')) {
        stats.deleteCalls += 1
        return json(response, 200, { ok: true })
      }
      return json(response, 404, { error: '未知路径' })
    } catch (error) {
      console.error(`[demo-shop] 处理 ${request.method} ${pathname} 失败：${error?.message || error}`)
      return json(response, 500, { error: '演示服务内部错误' })
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  const address = server.address()
  const actualPort = address && typeof address === 'object' ? address.port : port
  let closed = false
  return {
    url: `http://127.0.0.1:${actualPort}`,
    port: actualPort,
    stats,
    async close() {
      if (closed) return
      closed = true
      await new Promise((resolve, reject) => {
        server.close(error => (error ? reject(error) : resolve()))
        server.closeAllConnections?.()
      })
    },
  }
}
