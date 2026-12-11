// 站点走查冒烟：起一个两页的本地站点，确认能顺着链接把页面清单探出来。
// 需要 python + playwright（与录屏器同环境）；缺失时跳过，不算失败。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'

import { walkSite } from '../server/design/site-walk.mjs'
import { withStateDir } from './helpers/env.mjs'

const PAGES = {
  '/': '<html><head><title>首页</title></head><body><a href="/form">去表单</a><a href="#top">锚点</a></body></html>',
  '/form': '<html><head><title>表单页</title></head><body><input id="name"><select id="kind"></select></body></html>',
}

test('站点走查能顺着链接给出页面清单', async t => {
  const server = createServer((req, res) => {
    const body = PAGES[(req.url || '/').split('?')[0]]
    if (!body) { res.writeHead(404); res.end('not found'); return }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    let walked
    try {
      walked = await withStateDir(async () => await walkSite({ baseUrl: 'http://127.0.0.1:' + port, maxPages: 5, deps: {} }))
    } catch (error) {
      if (/Python|playwright|PROBE_UNAVAILABLE|解释器|浏览器/.test(String(error && error.message))) {
        t.skip('本机没有 python/playwright，跳过走查冒烟')
        return
      }
      throw error
    }
    assert.ok(walked.pages.length >= 2, '至少应该发现首页和表单页：' + JSON.stringify(walked.pages))
    const routes = walked.pages.map(item => item.route)
    assert.ok(routes.includes('/'), '缺少首页')
    assert.ok(routes.includes('/form'), '缺少表单页')
    assert.ok(walked.pages.every(item => item.id.startsWith('pg_w')), '页面 id 应该带 pg_w 前缀')
    assert.ok(walked.pages.some(item => item.name === '表单页'), '页面名称应取标题')
  } finally {
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  }
})
