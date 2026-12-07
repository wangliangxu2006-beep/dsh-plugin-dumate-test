// 测试环境辅助：每个测试用独立的临时状态目录，测试结束删除。
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** 建一个临时目录（调用方负责删除，或使用 withStateDir） */
export async function makeTempDir(prefix = 'zhice-test-') {
  return await mkdtemp(join(tmpdir(), prefix))
}

/** 删除目录；失败时打印原因而不是静默忽略（R3） */
export async function removeDir(dir) {
  if (!dir) return
  try {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  } catch (error) {
    console.error(`[test] 清理临时目录失败 ${dir}：${error?.message || error}`)
  }
}

/**
 * 在临时状态目录里执行一个测试主体。
 * fn 收到目录路径；结束后恢复 DUMATE_STATE_DIR 并删除目录。
 */
export async function withStateDir(fn, prefix = 'zhice-state-') {
  const dir = await makeTempDir(prefix)
  const previous = process.env.DUMATE_STATE_DIR
  process.env.DUMATE_STATE_DIR = dir
  try {
    return await fn(dir)
  } finally {
    if (previous === undefined) delete process.env.DUMATE_STATE_DIR
    else process.env.DUMATE_STATE_DIR = previous
    await removeDir(dir)
  }
}

/** 在临时环境变量组合里执行 fn（常用于验证 DUMATE_STATE_DIR / DSH_HOME 的解析顺序） */
export async function withEnv(patch, fn) {
  const previous = new Map()
  for (const [key, value] of Object.entries(patch)) {
    previous.set(key, process.env[key])
    if (value === undefined || value === null) delete process.env[key]
    else process.env[key] = String(value)
  }
  try {
    return await fn()
  } finally {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}
