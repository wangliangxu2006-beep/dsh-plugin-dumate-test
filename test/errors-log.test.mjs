// T03 错误与日志测试：不依赖宿主，只用 Node 内置模块。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError, ERROR_CODES, HTTP_STATUS, toResponse } from '../server/errors.mjs'
import { cleanupOldLogs, currentLogFile, log, setLogClock } from '../server/log.mjs'
import { maskSecret, sanitizePayload } from '../server/sanitize.mjs'
import { withStateDir } from './helpers/env.mjs'

function pad2(value) {
  return String(value).padStart(2, '0')
}

function localDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

async function readLogEntries(stateDir, fileName = currentLogFile()) {
  const text = await readFile(join(stateDir, 'logs', fileName), 'utf8')
  return text
    .split('\n')
    .filter(line => line.trim() !== '')
    .map(line => JSON.parse(line))
}

test('ERROR_CODES 与 HTTP_STATUS 覆盖 6.2 节全部错误码', () => {
  const expected = {
    BAD_INPUT: 400,
    NOT_FOUND: 404,
    TASK_BUSY: 409,
    STAGE_LOCKED: 409,
    GATE_BLOCKED: 409,
    RUNTIME_MISSING: 409,
    CONFIRM_REQUIRED: 428,
    SAFETY_BLOCKED: 403,
    LIMIT_REACHED: 429,
    MODEL_UNAVAILABLE: 503,
    TARGET_UNREACHABLE: 502,
    INTERNAL: 500,
  }
  assert.deepEqual(HTTP_STATUS, expected)
  assert.deepEqual(ERROR_CODES, expected)
})

test('toResponse 把 AppError 转成 6.2 节格式并返回 HTTP 409', async () => {
  const response = await toResponse(
    new AppError('TASK_BUSY', '「评审执行」正在运行。', '等它结束，或在底部任务栏点「停止」。'),
  )
  assert.equal(response.status, 409)
  assert.deepEqual(response.body, {
    ok: false,
    error: {
      code: 'TASK_BUSY',
      message: '「评审执行」正在运行。',
      hint: '等它结束，或在底部任务栏点「停止」。',
    },
  })
})

test('toResponse 对未登记的错误码按 INTERNAL 的 500 状态处理', async () => {
  const response = await toResponse(new AppError('NOT_IN_TABLE', '未登记的错误。', '请重试。'))
  assert.equal(response.status, 500)
  assert.equal(response.body.error.code, 'NOT_IN_TABLE')
})

test('toResponse 把普通 Error 转成 INTERNAL 并把堆栈写入日志', async () => {
  await withStateDir(async stateDir => {
    const response = await toResponse(new Error('boom'))
    assert.equal(response.status, 500)
    assert.equal(response.body.ok, false)
    assert.equal(response.body.error.code, 'INTERNAL')
    const fileName = currentLogFile()
    assert.match(fileName, /^zhice-\d{4}-\d{2}-\d{2}\.log$/)
    assert.equal(fileName.includes('/'), false)
    assert.equal(fileName.includes('\\'), false)
    assert.ok(response.body.error.message.includes('内部错误'))
    assert.ok(response.body.error.message.includes(fileName))
    assert.ok(response.body.error.hint.includes('请稍后重试'))

    const lines = await readLogEntries(stateDir, fileName)
    const entry = lines.find(item => item.level === 'err' && typeof item.extra?.stack === 'string')
    assert.ok(entry, '应写入一条带 stack 的 err 日志')
    assert.ok(entry.extra.stack.includes('boom'))
    assert.ok(entry.message.includes('boom'))
  })
})

test('日志写入敏感字段后文件中只出现 [REDACTED]', async () => {
  await withStateDir(async stateDir => {
    await log.info('secret-check', '写入敏感字段', { password: 'x', apiKey: 'y' })

    const fileName = currentLogFile()
    const text = await readFile(join(stateDir, 'logs', fileName), 'utf8')
    const lines = await readLogEntries(stateDir, fileName)
    const entry = lines.find(item => item.message === '写入敏感字段')
    assert.ok(entry, '应找到写入的日志行')
    assert.deepEqual(entry.extra, { password: '[REDACTED]', apiKey: '[REDACTED]' })
    assert.equal(text.includes('"x"'), false)
    assert.equal(text.includes('"y"'), false)
    assert.ok(text.includes('"password":"[REDACTED]"'))
    assert.ok(text.includes('"apiKey":"[REDACTED]"'))
  })
})

test('sanitizePayload 处理嵌套对象、数组与循环引用且不抛错', () => {
  const input = {
    user: '小明',
    password: 'x',
    nested: {
      apiKey: 'y',
      authorization: 'Bearer zzz',
      list: [{ token: 't1' }, { note: 'ok' }],
    },
  }
  input.self = input

  let clean
  assert.doesNotThrow(() => {
    clean = sanitizePayload(input)
  })
  assert.equal(clean.password, '[REDACTED]')
  assert.equal(clean.nested.apiKey, '[REDACTED]')
  assert.equal(clean.nested.authorization, '[REDACTED]')
  assert.equal(clean.nested.list[0].token, '[REDACTED]')
  assert.equal(clean.nested.list[1].note, 'ok')
  assert.equal(clean.user, '小明')
  assert.equal(clean.self, '[循环引用]')
  assert.equal(input.nested.apiKey, 'y', '不能改动入参')
})

test('sanitizePayload 替换字符串里的 Bearer、sk-、password= 与 token= 片段', () => {
  const text = sanitizePayload('Authorization: Bearer abc123 password=hunter2 token=tok-9 sk-live-abc')
  assert.equal(text.includes('abc123'), false)
  assert.equal(text.includes('hunter2'), false)
  assert.equal(text.includes('tok-9'), false)
  assert.equal(text.includes('sk-live-abc'), false)
  assert.ok(text.includes('[REDACTED]'))
})

test('sanitizePayload 限制数组长度与递归深度且不抛错', () => {
  const capped = sanitizePayload(Array.from({ length: 250 }, (_, index) => index))
  assert.equal(capped.length, 200)
  assert.equal(capped[0], 0)
  assert.equal(capped[199], 199)

  let deep = { leaf: true }
  for (let index = 0; index < 12; index += 1) deep = { child: deep }
  let clean
  assert.doesNotThrow(() => {
    clean = sanitizePayload(deep)
  })
  assert.equal(JSON.stringify(clean).includes('已截断'), true)
})

test('maskSecret 保留前 4 位与后 4 位，长度不足 8 位时全部打码', () => {
  assert.equal(maskSecret('abcdefghij'), 'abcd****ghij')
  assert.equal(maskSecret('12345678'), '1234****5678')
  assert.equal(maskSecret('short'), '****')
  assert.equal(maskSecret(''), '****')
})

test('cleanupOldLogs 删除 15 天前的日志并保留今天的日志', async () => {
  await withStateDir(async stateDir => {
    const logs = join(stateDir, 'logs')
    await mkdir(logs, { recursive: true })
    const now = new Date()
    const todayFile = join(logs, `zhice-${localDateKey(now)}.log`)
    const oldDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 15)
    const oldFile = join(logs, `zhice-${localDateKey(oldDate)}.log`)
    const unrelatedFile = join(logs, 'zhice-note.log')
    await writeFile(todayFile, '')
    await writeFile(oldFile, '')
    await writeFile(unrelatedFile, '')

    const result = await cleanupOldLogs({ now })
    assert.equal(result.removed, 1)
    assert.equal(result.failed, 0)
    assert.equal(existsSync(oldFile), false)
    assert.equal(existsSync(todayFile), true)
    assert.equal(existsSync(unrelatedFile), true)
  })
})

test('setLogClock 固定日期时 currentLogFile 返回本地日期文件名', async () => {
  setLogClock(() => new Date(2026, 0, 2, 3, 4, 5))
  try {
    assert.equal(currentLogFile(), 'zhice-2026-01-02.log')
    await withStateDir(async stateDir => {
      await log.debug('clock', '固定日期日志', { ok: true })
      const lines = await readLogEntries(stateDir, 'zhice-2026-01-02.log')
      assert.equal(lines.length, 1)
      assert.equal(lines[0].level, 'debug')
      assert.equal(lines[0].scope, 'clock')
    })
  } finally {
    setLogClock(null)
  }
})
