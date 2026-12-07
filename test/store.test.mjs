// T02 状态目录与存储层测试：不依赖宿主，只用 Node 内置模块。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, readdir, utimes, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { AppError, ERROR_CODES, isAppError } from '../server/errors.mjs'
import {
  cleanupTmp,
  ensureDir,
  logsDir,
  projectDir,
  projectFile,
  resolveStateDir,
  tmpDir,
} from '../server/paths.mjs'
import { readJson, updateJson, writeJson } from '../server/store/json-file.mjs'
import { makeTempDir, removeDir, withEnv, withStateDir } from './helpers/env.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

// 被禁的旧写法用字符串拼接构造，避免测试文件自身被 check.mjs 的禁用词规则命中。
const OLD_LAYOUT_NAME = `${'h'}${'arness'}-${'home'}`
const OLD_LAYOUT_SLASH = `runtime/${OLD_LAYOUT_NAME}`
const OLD_LAYOUT_BACKSLASH = `runtime\\${OLD_LAYOUT_NAME}`
const CWD_CALL = `${'process'}.${'cwd'}()`

async function collectFiles(dir, suffix) {
  const found = []
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...await collectFiles(full, suffix))
    else if (entry.isFile() && entry.name.endsWith(suffix)) found.push(full)
  }
  return found
}

function createLogCollector() {
  const entries = []
  return {
    entries,
    log(level, scope, message, extra) {
      entries.push({ level, scope, message, extra })
    },
  }
}

test('AppError 携带错误码、提示与 isAppError 判定', () => {
  const error = new AppError('BAD_INPUT', '参数不合法。', '请检查后重试。')
  assert.ok(error instanceof Error)
  assert.ok(isAppError(error))
  assert.equal(error.code, 'BAD_INPUT')
  assert.equal(error.message, '参数不合法。')
  assert.equal(error.hint, '请检查后重试。')
  assert.equal(ERROR_CODES.BAD_INPUT, 400)
  assert.equal(isAppError(new Error('普通错误')), false)
})

test('resolveStateDir 优先使用 DUMATE_STATE_DIR', async () => {
  const explicit = await makeTempDir('zhice-explicit-')
  const hostHome = await makeTempDir('zhice-host-')
  try {
    await withEnv({ DUMATE_STATE_DIR: explicit, DSH_HOME: hostHome }, () => {
      assert.equal(resolveStateDir(), resolve(explicit))
      assert.equal(tmpDir(), join(resolve(explicit), 'tmp'))
      assert.equal(logsDir(), join(resolve(explicit), 'logs'))
    })
  } finally {
    await removeDir(explicit)
    await removeDir(hostHome)
  }
})

test('resolveStateDir 在设置 DSH_HOME 时返回 plugins/zhice', async () => {
  const hostHome = await makeTempDir('zhice-host-')
  try {
    await withEnv({ DUMATE_STATE_DIR: undefined, DSH_HOME: hostHome }, () => {
      const stateDir = resolveStateDir()
      assert.ok(isAbsolute(stateDir))
      assert.equal(stateDir, join(resolve(hostHome), 'plugins', 'zhice'))
    })
  } finally {
    await removeDir(hostHome)
  }
})

test('resolveStateDir 在 Windows 下使用 LOCALAPPDATA', { skip: process.platform !== 'win32' }, async () => {
  const localAppData = await makeTempDir('zhice-localappdata-')
  try {
    await withEnv({ DUMATE_STATE_DIR: undefined, DSH_HOME: undefined, LOCALAPPDATA: localAppData }, () => {
      assert.equal(resolveStateDir(), join(resolve(localAppData), 'zhice'))
      assert.equal(resolveStateDir().includes(OLD_LAYOUT_SLASH), false)
    })
  } finally {
    await removeDir(localAppData)
  }
})

test('resolveStateDir 在 Linux 下使用 XDG_DATA_HOME', { skip: process.platform !== 'linux' }, async () => {
  const dataHome = await makeTempDir('zhice-xdg-')
  try {
    await withEnv({ DUMATE_STATE_DIR: undefined, DSH_HOME: undefined, XDG_DATA_HOME: dataHome }, () => {
      assert.equal(resolveStateDir(), join(resolve(dataHome), 'zhice'))
    })
  } finally {
    await removeDir(dataHome)
  }
})

test('resolveStateDir 在 Linux 未设置 XDG_DATA_HOME 时使用 ~/.local/share/zhice', { skip: process.platform !== 'linux' }, async () => {
  await withEnv({ DUMATE_STATE_DIR: undefined, DSH_HOME: undefined, XDG_DATA_HOME: undefined }, () => {
    assert.equal(resolveStateDir(), join(homedir(), '.local', 'share', 'zhice'))
  })
})

test('resolveStateDir 在 macOS 下使用 ~/Library/Application Support/zhice', { skip: process.platform !== 'darwin' }, async () => {
  await withEnv({ DUMATE_STATE_DIR: undefined, DSH_HOME: undefined }, () => {
    assert.equal(resolveStateDir(), join(homedir(), 'Library', 'Application Support', 'zhice'))
  })
})

test('resolveStateDir 不设置环境变量时返回系统目录且不回退旧布局', async () => {
  await withEnv({ DUMATE_STATE_DIR: undefined, DSH_HOME: undefined }, () => {
    const stateDir = resolveStateDir()
    assert.ok(isAbsolute(stateDir))
    assert.equal(stateDir.includes(OLD_LAYOUT_SLASH), false)
    assert.equal(stateDir.toLowerCase().includes(OLD_LAYOUT_NAME), false)
    if (process.platform === 'win32') {
      const localAppData = String(process.env.LOCALAPPDATA || '').trim()
      if (localAppData) assert.equal(stateDir, join(resolve(localAppData), 'zhice'))
    }
  })
})

test('projectDir 拒绝路径穿越等非法项目 ID 并抛 BAD_INPUT', () => {
  const invalidIds = ['../x', 'p_../x', '', 'p_short', 'p_ABCDEFGHIJ', 'p_abcdefghijk', 'p_abcdefghij/../x']
  for (const id of invalidIds) {
    assert.throws(() => projectDir(id), error => error instanceof AppError && error.code === 'BAD_INPUT')
  }
  assert.throws(
    () => projectFile('../x', 'project.json'),
    error => isAppError(error) && error.code === 'BAD_INPUT',
  )
})

test('projectDir 与 projectFile 为合法项目 ID 返回状态目录下的绝对路径', async () => {
  await withStateDir(async stateDir => {
    const dir = projectDir('p_abcdefghij')
    assert.ok(isAbsolute(dir))
    assert.equal(dir, join(stateDir, 'projects', 'p_abcdefghij'))
    assert.equal(projectFile('p_abcdefghij', 'design', 'cases.json'), join(dir, 'design', 'cases.json'))
    assert.equal(tmpDir(), join(stateDir, 'tmp'))
    assert.equal(logsDir(), join(stateDir, 'logs'))
  })
})

test('server 与 dsh-resolve.mjs 不再出现被禁的旧目录写法与 process.cwd()', async () => {
  const files = await collectFiles(join(ROOT, 'server'), '.mjs')
  files.push(join(ROOT, 'dsh-resolve.mjs'))
  assert.ok(files.length >= 3)
  for (const file of files) {
    const text = await readFile(file, 'utf8')
    const name = file.slice(ROOT.length + 1)
    assert.equal(text.includes(OLD_LAYOUT_SLASH), false, `${name} 仍包含旧目录写法`)
    assert.equal(text.includes(OLD_LAYOUT_BACKSLASH), false, `${name} 仍包含旧目录写法`)
    assert.equal(text.includes(CWD_CALL), false, `${name} 仍包含启动目录调用`)
  }
  const resolver = await readFile(join(ROOT, 'dsh-resolve.mjs'), 'utf8')
  assert.equal(resolver.includes('resolveWorkspaceRoot'), false)
})

test('readJson 文件不存在时返回 fallback', async () => {
  await withStateDir(async stateDir => {
    const file = join(stateDir, 'missing.json')
    assert.deepEqual(await readJson(file, { count: 0 }), { count: 0 })
  })
})

test('readJson 遇到损坏 JSON 会改名备份并返回 fallback', async () => {
  await withStateDir(async stateDir => {
    const file = join(stateDir, 'project.json')
    await writeFile(file, '{"schemaVersion": 2,', 'utf8')
    const collector = createLogCollector()
    const fallback = await readJson(file, { schemaVersion: 2, fallback: true }, { log: collector.log })
    assert.deepEqual(fallback, { schemaVersion: 2, fallback: true })
    assert.equal(existsSync(file), false)
    const names = await readdir(stateDir)
    const backupName = names.find(name => name.startsWith('project.json.corrupt-'))
    assert.ok(backupName, '应生成 .corrupt- 备份文件')
    assert.match(backupName, /^project\.json\.corrupt-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/)
    assert.equal(await readFile(join(stateDir, backupName), 'utf8'), '{"schemaVersion": 2,')
    assert.ok(collector.entries.some(entry => entry.level === 'err' && entry.message.includes('损坏')))
  })
})

test('writeJson 自动创建父目录并能读回', async () => {
  await withStateDir(async stateDir => {
    const file = join(stateDir, 'projects', 'p_abcdefghij', 'project.json')
    await writeJson(file, { schemaVersion: 2 })
    assert.deepEqual(await readJson(file, null), { schemaVersion: 2 })
  })
})

test('writeJson 是原子写：新内容写完并 rename 前目标文件保持旧内容', async () => {
  await withStateDir(async stateDir => {
    const file = join(stateDir, 'atomic.json')
    const oldValue = { version: -1, padding: '旧内容' }
    await writeJson(file, oldValue)
    const bigValue = { version: 1, padding: 'x'.repeat(4 * 1024 * 1024) }
    const writing = writeJson(file, bigValue)
    const duringWrite = JSON.parse(await readFile(file, 'utf8'))
    assert.deepEqual(duringWrite, oldValue)
    await writing
    const final = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(final.version, 1)
    assert.equal(final.padding.length, bigValue.padding.length)
  })
})

test('writeJson 并发写同一文件不会产生半截 JSON', async () => {
  await withStateDir(async stateDir => {
    const file = join(stateDir, 'atomic.json')
    await writeJson(file, { version: -1, padding: '' })
    const payloads = Array.from({ length: 20 }, (_, index) => ({
      version: index,
      padding: `${index}-`.repeat(5000),
    }))
    await Promise.all(payloads.map(payload => writeJson(file, payload)))
    const final = JSON.parse(await readFile(file, 'utf8'))
    assert.ok(payloads.some(payload => payload.version === final.version && payload.padding === final.padding))
    const leftovers = (await readdir(stateDir)).filter(name => name.endsWith('.tmp'))
    assert.deepEqual(leftovers, [])
  })
})

test('100 个并发 updateJson 给同一计数器加 1 的结果是 100', async () => {
  await withStateDir(async stateDir => {
    const file = join(stateDir, 'counter.json')
    await writeJson(file, { count: 0 })
    const updates = Array.from({ length: 100 }, () => updateJson(file, { count: 0 }, old => ({ count: old.count + 1 })))
    const results = await Promise.all(updates)
    const final = await readJson(file, { count: -1 })
    assert.equal(final.count, 100)
    assert.deepEqual(
      results.map(item => item.count).sort((a, b) => a - b),
      Array.from({ length: 100 }, (_, index) => index + 1),
    )
  })
})

test('updateJson 在 fn 抛错后释放锁，后续更新仍能执行', async () => {
  await withStateDir(async stateDir => {
    const file = join(stateDir, 'lock.json')
    await writeJson(file, { count: 0 })
    await assert.rejects(
      updateJson(file, { count: 0 }, () => {
        throw new Error('故意失败')
      }),
      /故意失败/,
    )
    const next = await updateJson(file, { count: 0 }, old => ({ count: old.count + 1 }))
    assert.deepEqual(next, { count: 1 })
  })
})

test('cleanupTmp 删除 24 小时前的临时文件并保留新文件', async () => {
  await withStateDir(async stateDir => {
    const tmp = await ensureDir(join(stateDir, 'tmp'))
    const nested = await ensureDir(join(tmp, 'nested'))
    const oldFile = join(tmp, 'old.tmp')
    const nestedOldFile = join(nested, 'old-nested.tmp')
    const freshFile = join(tmp, 'fresh.tmp')
    await writeFile(oldFile, 'old')
    await writeFile(nestedOldFile, 'old')
    await writeFile(freshFile, 'fresh')
    const oldTime = new Date(Date.now() - 25 * 60 * 60 * 1000)
    await utimes(oldFile, oldTime, oldTime)
    await utimes(nestedOldFile, oldTime, oldTime)
    const result = await cleanupTmp()
    assert.equal(result.removed, 2)
    assert.equal(result.failed, 0)
    assert.equal(existsSync(oldFile), false)
    assert.equal(existsSync(nestedOldFile), false)
    assert.equal(existsSync(freshFile), true)
  })
})
