// T07 验收测试：旧模块删除、迁移草稿可用、豁免列表收敛。
// 旧脚本名一律用字符串拼接构造，避免测试文件自身被"全仓库搜不到"的检查命中。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { AppError } from '../server/errors.mjs'
import { readEvidenceFile, serveEvidence } from '../server/report/media.mjs'
import { probeHarnessModel } from '../server/models/call.mjs'
import {
  createGiteeEnterpriseIssue,
  maskGiteeToken,
  parseGiteeProjectUrl,
} from '../server/integrations/repo.mjs'
import { makeTempDir, removeDir } from './helpers/env.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const DELETED_FILES = [
  'workflow.mjs',
  'pipeline.mjs',
  'api-whitebox.mjs',
  'auto-review.mjs',
  'case-proposals.mjs',
  'workbench-tools.mjs',
  'harness-agent.mjs',
  'case-model.mjs',
  'gitee-sync.mjs',
  'session-runs.mjs',
]

const LEGACY_SCRIPT_NAMES = [
  'api' + '_whitebox_' + 'scanner',
  'api' + '_whitebox_' + 'runner',
  'auto' + '_review_' + 'runner',
  'project' + '_case_' + 'workflow',
  'project' + '_analysis',
  'full' + '_pipeline',
  'workbook' + '_export',
  'agent' + '.py',
]

const DELETED_MODULE_BASENAMES = new Set([
  'workflow',
  'pipeline',
  'api-whitebox',
  'auto-review',
  'case-proposals',
  'workbench-tools',
  'harness-agent',
  'case-model',
  'gitee-sync',
  'session-runs',
])

const SKIP_DIRS = new Set(['.git', 'node_modules', '.cache', 'dist'])
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.zip', '.gz',
  '.webm', '.mp4', '.woff', '.woff2', '.ttf', '.pdf',
])
const IMPORT_SPECIFIER = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/g

async function collectFiles(dir) {
  const found = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      found.push(...await collectFiles(full))
    } else if (entry.isFile() && !BINARY_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      found.push(full)
    }
  }
  return found
}

async function readText(file) {
  const buffer = await readFile(file)
  // 含 NUL 的文件按二进制处理，避免把图片等误当文本扫描。
  if (buffer.includes(0)) return null
  return buffer.toString('utf8')
}

function relativeName(file) {
  return relative(ROOT, file).split(sep).join('/')
}

function deletedImports(text) {
  const found = []
  for (const match of text.matchAll(IMPORT_SPECIFIER)) {
    const specifier = match[1]
    if (!specifier.startsWith('.')) continue
    const withoutExt = specifier.replace(/\.mjs$/, '')
    const basename = withoutExt.slice(withoutExt.lastIndexOf('/') + 1)
    if (DELETED_MODULE_BASENAMES.has(basename)) found.push(specifier)
  }
  return found
}

test('被删除的 10 个旧模块文件都不存在', () => {
  for (const name of DELETED_FILES) {
    assert.equal(existsSync(join(ROOT, name)), false, `${name} 应已在 T07 删除`)
  }
})

test('全仓库文本文件里搜不到 8 个旧脚本名', async () => {
  const hitLines = []
  for (const file of await collectFiles(ROOT)) {
    const text = await readText(file)
    if (!text) continue
    for (const name of LEGACY_SCRIPT_NAMES) {
      if (text.includes(name)) hitLines.push(`${relativeName(file)} 仍包含旧脚本名 ${name}`)
    }
  }
  assert.deepEqual(hitLines, [], `以下文件仍引用旧脚本：\n${hitLines.join('\n')}`)
})

test('新代码不再 import 被删除的旧模块', async () => {
  const files = [
    join(ROOT, 'host.mjs'),
    join(ROOT, 'readonly-tools.mjs'),
    ...await collectFiles(join(ROOT, 'server')),
  ]
  const problems = []
  for (const file of files) {
    const text = await readText(file)
    if (!text) continue
    for (const specifier of deletedImports(text)) {
      problems.push(`${relativeName(file)} 仍 import ${specifier}`)
    }
  }
  assert.deepEqual(problems, [], `以下文件仍引用被删除的模块：\n${problems.join('\n')}`)
})

test('check.mjs 的遗留豁免只剩两个待迁移文件', async () => {
  const { LEGACY_EXEMPT } = await import('../scripts/check.mjs')
  assert.deepEqual(
    [...LEGACY_EXEMPT].sort(),
    ['python/recorder.py', 'test-center.mjs'],
    'T07 之后只应保留 test-center.mjs 与 python/recorder.py 两个豁免',
  )
})

test('证据下载草稿拒绝越界路径并支持 Range', async () => {
  assert.equal(typeof serveEvidence, 'function')
  assert.equal(typeof readEvidenceFile, 'function')
  const stateDir = await makeTempDir('zhice-media-')
  try {
    const projectId = 'p_aaaaaaaaaa'
    const runId = 'run_0001'
    const runDir = join(stateDir, 'projects', projectId, 'review', 'runs', runId)
    await mkdir(runDir, { recursive: true })
    const content = Buffer.from('证据内容')
    await writeFile(join(runDir, 'shot.png'), content)
    await writeFile(join(runDir, 'note.txt'), '日志内容')

    await assert.rejects(
      () => serveEvidence({ stateDir, projectId, runId, relPath: '../../outside.png' }),
      error => error instanceof AppError && error.code === 'BAD_INPUT',
      '越界路径应抛 BAD_INPUT',
    )

    const full = await serveEvidence({ stateDir, projectId, runId, relPath: 'shot.png' })
    assert.equal(full.status, 200)
    assert.equal(full.headers.get('content-type'), 'image/png')
    assert.equal(full.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(full.headers.get('cache-control'), 'no-store')
    assert.deepEqual(Buffer.from(await full.arrayBuffer()), content)

    const partial = await serveEvidence({
      stateDir, projectId, runId, relPath: 'shot.png', rangeHeader: 'bytes=0-1',
    })
    assert.equal(partial.status, 206)
    assert.equal(partial.headers.get('content-range'), `bytes 0-1/${content.length}`)
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), content.subarray(0, 2))

    const textFile = await serveEvidence({ stateDir, projectId, runId, relPath: 'note.txt' })
    assert.equal(textFile.headers.get('content-type'), 'text/plain; charset=utf-8')

    const embedded = await readEvidenceFile({ stateDir, projectId, runId, relPath: 'shot.png' })
    assert.ok(embedded.dataUri.startsWith('data:image/png;base64,'))
    assert.equal(embedded.tooLarge, false)
  } finally {
    await removeDir(stateDir)
  }
})

test('probeHarnessModel 在没有宿主模型运行时返回失败', async () => {
  assert.equal(typeof probeHarnessModel, 'function')
  const noTarget = await probeHarnessModel({}, {})
  assert.equal(noTarget.ok, false)
  assert.ok(noTarget.error.length > 0, '失败时必须有用户可见的错误说明')

  // 提供模型标识后会尝试加载宿主运行时；本地测试进程没有宿主，必须安全返回 ok:false。
  const withTarget = await probeHarnessModel({}, { provider: 'test-provider', model: 'test-model' })
  assert.equal(withTarget.ok, false)
  assert.ok(withTarget.error.length > 0)
  assert.deepEqual(withTarget.usage, { promptTokens: 0, completionTokens: 0, totalTokens: 0 })
})

test('createGiteeEnterpriseIssue 用注入的 fetch 拼出企业版缺陷请求', async () => {
  assert.equal(typeof createGiteeEnterpriseIssue, 'function')
  assert.equal(maskGiteeToken('abcdefghijkl'), 'abcd••••ijkl')
  assert.equal(
    parseGiteeProjectUrl('https://edu.gitee.com/acme/projects/906742/tests/test_cases').valid,
    true,
  )

  const calls = []
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body })
    if (calls.length === 1) {
      return new Response(JSON.stringify({ data: [{ id: 7, name: '示例企业', path: 'acme' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({ data: { id: 42, number: 5, html_url: 'https://edu.gitee.com/acme/issues/5' } }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const result = await createGiteeEnterpriseIssue({
    config: {
      baseUrl: 'https://api.example.test/enterprises',
      token: 'abcdefghijk',
      projectUrl: 'https://edu.gitee.com/acme/projects/906742/tests/test_cases',
    },
    title: '登录失败',
    body: '步骤与预期见用例',
  }, fetchImpl)

  assert.equal(result.ok, true)
  assert.equal(calls.length, 2)
  assert.equal(calls[0].url, 'https://api.example.test/enterprises/list?per_page=100')
  assert.equal(calls[0].method, 'GET')
  assert.equal(calls[0].headers.Authorization, 'Bearer abcdefghijk')
  assert.equal(calls[1].url, 'https://api.example.test/enterprises/7/issues')
  assert.equal(calls[1].method, 'POST')
  const payload = JSON.parse(calls[1].body)
  assert.equal(payload.program_id, 906742)
  assert.equal(payload.project_id, 906742)
  assert.equal(payload.title, '登录失败')
  assert.equal(payload.issue_type, 'bug')
  assert.equal(result.defectNumber, '5')
  assert.equal(result.targetUrl, 'https://edu.gitee.com/acme/projects/906742/tests/test_cases')

  const missingToken = await createGiteeEnterpriseIssue({
    config: { projectUrl: 'https://edu.gitee.com/acme/projects/906742/tests/test_cases' },
    title: '缺少令牌',
  }, fetchImpl)
  assert.equal(missingToken.ok, false)
  assert.ok(missingToken.error.length > 0)
  assert.equal(calls.length, 2, '缺少令牌时不应发起接口请求')
})
