// 测试入口：Node 内置 test runner，不依赖宿主、不加开发依赖（R1）。
// 说明：`node --test <目录>` 在部分 Node 版本（含 v24）不再支持目录参数，这里显式收集文件后交给 --test。
import { readdir } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TEST_DIR = join(ROOT, 'test')

async function collectTestFiles(dir) {
  const found = []
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      found.push(...await collectTestFiles(full))
    } else if (entry.isFile() && /\.test\.(mjs|js)$/.test(entry.name)) {
      found.push(full)
    }
  }
  return found
}

const files = (await collectTestFiles(TEST_DIR)).sort()
if (files.length === 0) {
  console.error('[test] 没有找到测试文件（test/**/*.test.mjs）')
  process.exitCode = 1
} else {
  const relativeFiles = files.map(file => relative(ROOT, file))
  const child = spawn(process.execPath, ['--test', ...relativeFiles], { cwd: ROOT, stdio: 'inherit' })
  child.on('error', error => {
    console.error(`[test] 启动测试进程失败：${error?.message || error}`)
    process.exitCode = 1
  })
  child.on('exit', code => {
    process.exitCode = code ?? 1
  })
}
