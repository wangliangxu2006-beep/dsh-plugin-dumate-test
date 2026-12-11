// 守卫：插件形态（host.mjs）与 EXE 形态（app/server.mjs）必须共用同一个评审引擎。
// 背景：dom_probe 的子路由层级、白名单元素类型这些问题，修一次要两边都生效；
// 一旦有人在 app/ 或 client/ 里复制一份，就会出现“插件修了、exe 没修”的分叉。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SKIP = new Set(['node_modules', '.git', '.ui-check', 'logs', 'runs', 'dist'])

async function walk(dir, found = []) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) await walk(full, found)
    else found.push(full)
  }
  return found
}

const read = async name => readFile(join(ROOT, name), 'utf8')

test('插件形态与 EXE 形态共用同一个路由与评审引擎', async () => {
  const [host, app] = await Promise.all([read('host.mjs'), read('app/server.mjs')])
  assert.match(host, /from '\.\/server\/router\.mjs'/, 'host.mjs 必须直接用 server/router.mjs')
  assert.match(app, /from '\.\.\/server\/router\.mjs'/, 'app/server.mjs 必须直接用 server/router.mjs')
  for (const duplicated of ['dom_probe', 'steps-gen', 'recorder.py']) {
    assert.equal(app.includes(duplicated), false, `app/server.mjs 不应自己实现 ${duplicated}`)
  }
})

test('DOM 采集只有一份实现（python/dom_probe.py）', async () => {
  const files = await walk(ROOT)
  const hits = []
  for (const file of files) {
    if (!/\.(mjs|js|py)$/.test(file)) continue
    const text = await readFile(file, 'utf8').catch(() => '')
    if (text.includes('COLLECT_JS') && !text.includes('COLLECT_JS = r"')) hits.push(relative(ROOT, file))
  }
  assert.deepEqual(hits, [], '除 python/dom_probe.py 外不应再引用 COLLECT_JS：' + hits.join(', '))
})

test('更新清单包含评审引擎与构建产物，两个形态都能拿到修复', async () => {
  const text = await read('server/update.mjs')
  for (const name of ['server', 'python', 'client.js']) {
    assert.ok(text.includes(`'${name}'`), `SYNC_FILES 缺少 ${name}，检查更新后两个形态会不一致`)
  }
})
