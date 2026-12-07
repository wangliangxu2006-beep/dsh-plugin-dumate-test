// T04 Python 运行时测试：只依赖 Node 内置模块，不要求本机安装 Python。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { PLAYWRIGHT_VERSION, pythonPath, scriptPath } from '../server/python/runtime.mjs'
import { makeTempDir, removeDir, withEnv, withStateDir } from './helpers/env.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// 禁用词用拼接方式构造，避免测试文件自身命中检查。
const LEGACY_DIR = `${'test'}-${'agent'}`

async function collectFiles(entries) {
  const found = []
  for (const entry of entries) {
    if (!existsSync(entry)) continue
    const info = await stat(entry)
    if (info.isFile()) {
      found.push(entry)
      continue
    }
    const children = await readdir(entry, { withFileTypes: true })
    for (const child of children) {
      found.push(...await collectFiles([join(entry, child.name)]))
    }
  }
  return found
}

test('工作区里的虚拟环境与旧脚本目录不会被当作运行时', async () => {
  const workspace = await makeTempDir('zhice-workspace-')
  const previousCwd = process.cwd()
  try {
    const venvBin = join(workspace, '.venv', process.platform === 'win32' ? 'Scripts' : 'bin')
    const fakeVenvPython = join(venvBin, process.platform === 'win32' ? 'python.exe' : 'python')
    await mkdir(venvBin, { recursive: true })
    await writeFile(fakeVenvPython, '')
    const legacyDir = join(workspace, LEGACY_DIR)
    await mkdir(legacyDir, { recursive: true })
    // 旧脚本文件名用拼接构造，避免 T07 的全仓库脚本名检查命中测试夹具。
    await writeFile(join(legacyDir, 'agent' + '.py'), '')

    process.chdir(workspace)
    // 清空 PATH 与显式变量，确保没有其他解释器可以“兜底”命中，从而真正验证不查找工作区。
    await withEnv({ DUMATE_PYTHON: undefined, PATH: '', Path: '' }, async () => {
      await withStateDir(async stateDir => {
        const found = pythonPath({ stateDir })
        assert.equal(found, '', '找不到受控来源时应返回空串，而不是工作区里的解释器')
        assert.notEqual(found, fakeVenvPython, '不应命中工作区的虚拟环境')
        assert.ok(!found.startsWith(workspace), '不应返回工作区内的路径')
        assert.ok(!found.includes(LEGACY_DIR), '不应命中旧脚本目录')

        const script = scriptPath('dom_probe.py')
        assert.equal(script, join(ROOT, 'python', 'dom_probe.py'))
        assert.ok(!script.startsWith(workspace), '脚本路径必须来自插件目录')
        assert.ok(!script.includes(LEGACY_DIR))
      })
    })
  } finally {
    process.chdir(previousCwd)
    await removeDir(workspace)
  }
})

test('scriptPath 拒绝白名单之外的路径', () => {
  assert.throws(
    () => scriptPath('../evil.py'),
    error => error && error.code === 'BAD_INPUT',
  )
})

test('DUMATE_PYTHON 指向存在的文件时优先使用', async () => {
  const dir = await makeTempDir('zhice-python-')
  try {
    const fakePython = join(dir, process.platform === 'win32' ? 'python.exe' : 'python')
    await writeFile(fakePython, '')
    await withEnv({ DUMATE_PYTHON: fakePython }, async () => {
      await withStateDir(async stateDir => {
        assert.equal(pythonPath({ stateDir }), fakePython)
      })
    })
  } finally {
    await removeDir(dir)
  }
})

test('PLAYWRIGHT_VERSION 是固定版本号', () => {
  assert.match(PLAYWRIGHT_VERSION, /^\d+\.\d+\.\d+$/)
})

test('源码里不再查找工作区或上级目录的虚拟环境', async () => {
  // T07 已删除根目录遗留的 workflow.mjs；本测试仍按 T04 指定范围检查，
  // 防止后续改动重新引入工作区或上级目录的解释器查找。
  const quote = "'"
  const venvName = `${'.'}${'venv'}`
  const needles = [
    `join(${'project'}, ${quote}${venvName}${quote}`,
    `dirname(${'project'}), ${quote}${venvName}${quote}`,
  ]
  const entries = [
    join(ROOT, 'server'),
    join(ROOT, 'python'),
    join(ROOT, 'dsh-resolve.mjs'),
    join(ROOT, 'host.mjs'),
  ]
  const files = await collectFiles(entries)
  assert.ok(files.length > 0, '检查范围内应有源码文件')
  for (const file of files) {
    const text = await readFile(file, 'utf8')
    for (const needle of needles) {
      assert.equal(
        text.includes(needle),
        false,
        `${relative(ROOT, file)} 仍包含旧的工作区解释器查找写法`,
      )
    }
  }
})
