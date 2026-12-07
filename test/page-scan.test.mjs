// T11 页面扫描测试：只报告真实识别到的页面，并保留用户手工维护的数据。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { mergeScannedPages, scanPages } from '../server/design/page-scan.mjs'
import { projectFile } from '../server/paths.mjs'
import { createRouter } from '../server/router.mjs'
import { readJson } from '../server/store/json-file.mjs'
import { createProject } from '../server/store/projects.mjs'
import { createTaskQueue } from '../server/tasks/queue.mjs'
import { makeTempDir, removeDir, withStateDir } from './helpers/env.mjs'

const WORKBENCH = 'http://localhost/api/dumate-workbench'

const VUE_COMPONENT = `<template>
  <div>
    <h1>订单列表</h1>
    <el-input placeholder="订单号" />
    <el-button>查询</el-button>
    <el-button>导出</el-button>
  </div>
</template>
`

const VUE_ROUTER = `import { createRouter, createWebHistory } from 'vue-router'
import OrderList from '@/views/order/List.vue'

const routes = [
  { path: '/orders', name: 'OrderList', component: OrderList, meta: { title: '订单列表' } },
]

export default createRouter({ history: createWebHistory(), routes })
`

const SPRING_CONTROLLER = `package demo;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;

@Controller
@RequestMapping("/orders")
public class OrderController {
    @GetMapping("/list")
    public String list() {
        return "orders/list";
    }
}
`

async function makeSource(files) {
  const dir = await makeTempDir('zhice-page-source-')
  for (const [name, content] of Object.entries(files)) {
    const target = join(dir, name)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content, 'utf8')
  }
  return dir
}

function createLogger() {
  const record = () => undefined
  return { debug: record, info: record, warn: record, err: record }
}

async function call(router, body) {
  const response = await router.handle(new Request(WORKBENCH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: response.status, body: await response.json() }
}

async function waitFor(predicate, description, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await predicate()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`等待超时：${description}`)
    await sleep(10)
  }
}

async function waitForTask(queue, taskId) {
  return await waitFor(async () => {
    const task = await queue.get(taskId)
    if (!task) return null
    return ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(task.status) ? task : null
  }, `任务 ${taskId} 进入终态`)
}

test('空目录扫描返回 0 个页面，不生成假页面', async () => {
  const dir = await makeTempDir('zhice-page-empty-')
  try {
    const result = await scanPages({ sourceDir: dir })
    assert.deepEqual(result.pages, [])
    assert.equal(result.pages.length, 0)
    assert.equal(result.pages.some(page => String(page.name).includes('核心业务模块')), false)
    assert.equal(result.truncated, false)
    assert.deepEqual(result.techStack, { languages: [], frameworks: [] })
    assert.ok(result.warnings.some(warning => warning.includes('没有识别到页面')))
  } finally {
    await removeDir(dir)
  }
})

test('Vue Router 配置识别为 routeSource = router，并带出页面元素', async () => {
  const dir = await makeSource({
    'src/router/index.js': VUE_ROUTER,
    'src/views/order/List.vue': VUE_COMPONENT,
  })
  try {
    const result = await scanPages({ sourceDir: dir })
    const page = result.pages.find(item => item.route === '/orders')
    assert.ok(page, '应识别到 /orders 页面')
    assert.equal(page.routeSource, 'router')
    assert.equal(page.kind, 'frontend')
    assert.equal(page.id, 'pg_01')
    assert.ok(page.controls.buttons.includes('查询'))
    assert.ok(page.controls.inputs.includes('订单号'))
    assert.equal(result.pages.filter(item => item.route === '/orders').length, 1)
  } finally {
    await removeDir(dir)
  }
})

test('Spring 视图控制器识别为 routeSource = controller', async () => {
  const dir = await makeSource({ 'src/main/java/demo/OrderController.java': SPRING_CONTROLLER })
  try {
    const result = await scanPages({ sourceDir: dir })
    const page = result.pages.find(item => item.route === '/orders/list')
    assert.ok(page, '应识别到 /orders/list 页面')
    assert.equal(page.routeSource, 'controller')
    assert.equal(page.kind, 'backend')
  } finally {
    await removeDir(dir)
  }
})

test('重新扫描保留手动页面与手工改过的路由，且不产生重复 id', async () => {
  const dir = await makeSource({ 'src/views/order/List.vue': VUE_COMPONENT })
  try {
    const first = await scanPages({ sourceDir: dir })
    assert.equal(first.pages.length, 1)
    const scanned = first.pages[0]
    const previous = {
      pages: [
        { ...scanned, id: 'pg_02', route: '/my-orders', routeSource: 'manual', selected: false },
        {
          id: 'pg_05',
          name: '手工页面',
          route: '/manual',
          routeSource: 'manual',
          sourceFile: '',
          kind: 'frontend',
          controls: { buttons: [], inputs: [] },
          apis: [],
          selected: true,
          manual: true,
        },
      ],
    }
    const second = await scanPages({ sourceDir: dir })
    const merged = mergeScannedPages(previous, second.pages)
    assert.equal(merged.length, 2)
    const edited = merged.find(page => page.sourceFile === scanned.sourceFile)
    assert.ok(edited, '扫描页应仍在')
    assert.equal(edited.id, 'pg_02', '匹配到的旧页面沿用旧 id')
    assert.equal(edited.route, '/my-orders', '手工改过的路由应保留')
    assert.equal(edited.routeSource, 'manual')
    assert.equal(edited.selected, false)
    const manual = merged.find(page => page.name === '手工页面')
    assert.ok(manual, '手动添加的页面应保留')
    assert.equal(manual.id, 'pg_05')
    assert.equal(manual.manual, true)
    assert.equal(new Set(merged.map(page => page.id)).size, merged.length, '页面 id 不能重复')

    const again = mergeScannedPages({ pages: merged }, second.pages)
    assert.equal(again.length, 2, '重复扫描不应产生重复页面')
    assert.equal(new Set(again.map(page => page.id)).size, again.length)
  } finally {
    await removeDir(dir)
  }
})

test('通过路由与任务队列完成扫描，并持久化页面增删改选', async () => {
  await withStateDir(async stateDir => {
    const sourceDir = await makeSource({
      'src/router/index.js': VUE_ROUTER,
      'src/views/order/List.vue': VUE_COMPONENT,
    })
    try {
      const project = await createProject({
        name: '页面扫描项目',
        source: { kind: 'dir', path: sourceDir },
        frontendUrl: 'http://127.0.0.1:5173',
      })
      const queue = createTaskQueue({ stateDir, logger: createLogger() })
      const router = createRouter({ queue })
      const pagesFile = projectFile(project.id, 'design', 'pages.json')

      const scanned = await call(router, { action: 'design.scanPages', projectId: project.id })
      assert.equal(scanned.status, 202)
      const taskId = scanned.body.data.taskId
      assert.equal(typeof taskId, 'string')
      const task = await waitForTask(queue, taskId)
      assert.equal(task.status, 'succeeded')
      assert.equal(task.resultRef, 'design/pages.json')

      const stored = await readJson(pagesFile, null)
      assert.equal(stored.schemaVersion, 2)
      assert.ok(stored.scannedAt)
      assert.equal(stored.truncated, false)
      assert.ok(Array.isArray(stored.techStack.languages))
      assert.ok(stored.pages.length >= 1)
      const scannedId = stored.pages[0].id

      const added = await call(router, {
        action: 'design.updatePages',
        projectId: project.id,
        ops: [{ type: 'add', page: { name: '手工页面', route: '/manual' } }],
      })
      assert.equal(added.status, 200)
      const manualPage = added.body.data.pages.find(page => page.name === '手工页面')
      assert.ok(manualPage)
      assert.equal(manualPage.manual, true)
      assert.equal(manualPage.routeSource, 'manual')
      assert.equal(manualPage.selected, true)

      const edited = await call(router, {
        action: 'design.updatePages',
        projectId: project.id,
        ops: [
          { type: 'edit', pageId: manualPage.id, page: { name: '手工页面二', route: '/manual-2', kind: 'backend' } },
          { type: 'unselect', pageId: scannedId },
          { type: 'select', pageId: manualPage.id },
        ],
      })
      assert.equal(edited.status, 200)
      const editedManual = edited.body.data.pages.find(page => page.id === manualPage.id)
      assert.equal(editedManual.name, '手工页面二')
      assert.equal(editedManual.route, '/manual-2')
      assert.equal(editedManual.kind, 'backend')
      assert.equal(editedManual.selected, true)
      assert.equal(edited.body.data.pages.find(page => page.id === scannedId).selected, false)

      const afterDisk = await readJson(pagesFile, null)
      assert.equal(afterDisk.pages.find(page => page.id === manualPage.id).name, '手工页面二')
      assert.equal(afterDisk.pages.find(page => page.id === scannedId).selected, false)

      const removed = await call(router, {
        action: 'design.updatePages',
        projectId: project.id,
        ops: [
          { type: 'select', pageId: scannedId },
          { type: 'delete', pageId: manualPage.id },
        ],
      })
      assert.equal(removed.status, 200)
      assert.equal(removed.body.data.pages.some(page => page.id === manualPage.id), false)
      assert.equal(removed.body.data.pages.find(page => page.id === scannedId).selected, true)

      const finalDisk = await readJson(pagesFile, null)
      assert.equal(finalDisk.pages.some(page => page.id === manualPage.id), false)
      assert.equal(finalDisk.pages.find(page => page.id === scannedId).selected, true)
    } finally {
      await removeDir(sourceDir)
    }
  })
})

test('扫描文件数超过上限时 truncated 为 true', async () => {
  const dir = await makeSource({
    'src/views/One.vue': '<template><div>一</div></template>',
    'src/views/Two.vue': '<template><div>二</div></template>',
    'src/views/Three.vue': '<template><div>三</div></template>',
  })
  try {
    const result = await scanPages({ sourceDir: dir, limits: { maxFiles: 2 } })
    assert.equal(result.truncated, true)
    assert.ok(result.scannedFiles <= 2)
    assert.ok(result.warnings.some(warning => warning.includes('只扫描了前 2 个文件')))
  } finally {
    await removeDir(dir)
  }
})

test('缺少源码目录时抛出可读错误', async () => {
  const parent = await makeTempDir('zhice-missing-parent-')
  try {
    await assert.rejects(
      scanPages({ sourceDir: join(parent, 'not-exists') }),
      error => {
        assert.equal(error?.code, 'BAD_INPUT')
        assert.match(error.message, /源码目录不存在/)
        return true
      },
    )
  } finally {
    await removeDir(parent)
  }
})
