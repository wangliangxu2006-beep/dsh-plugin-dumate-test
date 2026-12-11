// 本地独立版入口：一个 http 服务同时托管前端与工作台 API。
// 复用 server/*.mjs 的全部业务能力，不依赖 DSH 宿主（ctx 传 null，模型走自配模型）。
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { confirmStore } from '../server/confirm.mjs'
import { log } from '../server/log.mjs'
import { createRouter } from '../server/router.mjs'
import { taskQueue } from '../server/tasks/queue.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ROOT = resolve(HERE)
const PROJECT_ROOT = resolve(HERE, '..')
const PORT = Number(process.env.DUMATE_APP_PORT || 18770)
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webm': 'video/webm',
}

const router = createRouter({ queue: taskQueue, confirm: confirmStore, log, ctx: null })

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined
}

async function serveApi(req, res, url) {
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req)
  const request = new Request('http://127.0.0.1' + url.pathname + url.search, { method: req.method, headers: req.headers, body })
  const response = await router.handle(request)
  const headers = {}
  response.headers.forEach((value, key) => { headers[key] = value })
  res.writeHead(response.status, headers)
  res.end(Buffer.from(await response.arrayBuffer()))
}

async function serveFile(res, file) {
  try {
    const data = await readFile(file)
    res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(data)
  } catch (error) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('找不到文件：' + file)
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    if (url.pathname === '/api/dumate-workbench') return await serveApi(req, res, url)
    if (url.pathname === '/client.js') return await serveFile(res, join(PROJECT_ROOT, 'client.js'))
    const relative = url.pathname === '/' ? 'index.html' : normalize(url.pathname).split(/[\\/]/).filter(Boolean).join('/')
    const file = join(ROOT, relative)
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end('forbidden'); return }
    return await serveFile(res, file)
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('服务出错：' + String(error && error.message ? error.message : error))
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`智测工坊本地版：http://127.0.0.1:${PORT}/`)
})
