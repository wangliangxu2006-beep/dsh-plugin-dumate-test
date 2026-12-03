/**
 * White-Box API Testing Manager (MeterSphere-inspired + DeepSeek Harness backend diagnosis).
 * Stores runs under <projectDirectory>/runs/api-whitebox-runs/<id>/
 * Credentials stay strictly local in .creds.local.json and are never exposed in HTTP/reports.
 */

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pythonExecutable } from './workflow.mjs'
import { runHarnessAgentTurn } from './harness-agent.mjs'

export class ApiWhiteboxError extends Error {}

async function readJsonSafe(filePath, fallback = null) {
  try {
    const raw = await readFile(filePath, 'utf8')
    return raw.trim() ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

async function writeJsonAtomic(filePath, data) {
  await mkdir(join(filePath, '..'), { recursive: true })
  const tmp = `${filePath}.${randomUUID().slice(0, 8)}.tmp`
  const text = JSON.stringify(data, null, 2) + '\n'
  try {
    await writeFile(tmp, text, 'utf8')
    await rename(tmp, filePath)
  } catch {
    await unlink(tmp).catch(() => {})
    await writeFile(filePath, text, 'utf8')
  }
}

function killProcessTree(child) {
  if (!child || child.killed) return
  try { child.kill('SIGKILL') } catch {}
  if (process.platform === 'win32' && child.pid) {
    try {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      killer.on('error', () => {})
    } catch {}
  }
}

function runPythonJson(projectDirectory, scriptPath, args, stdinObj = null, timeoutMs = 60_000, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonExecutable(projectDirectory), ['-X', 'utf8', scriptPath, ...args], {
      cwd: projectDirectory,
      windowsHide: true,
      timeout: timeoutMs,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      try { options.signal?.removeEventListener('abort', onAbort) } catch {}
      fn(value)
    }
    const onAbort = () => {
      killProcessTree(child)
      const err = new ApiWhiteboxError('已手动停止当前接口测试任务。')
      err.code = 'RUN_CANCELLED'
      finish(reject, err)
    }
    if (options.onChild) options.onChild(child)
    if (options.signal) {
      if (options.signal.aborted) { onAbort(); return }
      options.signal.addEventListener('abort', onAbort, { once: true })
    }
    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8') })
    child.stderr.on('data', chunk => { stderr += chunk.toString('utf8') })
    child.once('error', err => finish(reject, err))
    child.once('close', code => {
      if (settled) return
      if (code !== 0) {
        return finish(reject, new ApiWhiteboxError(stderr.trim() || stdout.trim() || ('Python 执行失败（exit ' + code + '）')))
      }
      try {
        finish(resolve, JSON.parse(stdout))
      } catch {
        finish(reject, new ApiWhiteboxError('接口工具返回格式无效：' + stdout.slice(0, 200)))
      }
    })
    if (stdinObj !== null) {
      child.stdin.end(JSON.stringify(stdinObj), 'utf8')
    } else {
      child.stdin.end()
    }
  })
}

export function createApiWhiteboxManager({ projectDirectory, harnessCtx = null, nativeModel = null }) {
  const runsRoot = join(projectDirectory, 'runs', 'api-whitebox-runs')
  const scannerScript = join(projectDirectory, 'test-agent', 'api_whitebox_scanner.py')
  const runnerScript = join(projectDirectory, 'test-agent', 'api_whitebox_runner.py')
  const activeExec = new Map() // id -> { startedAt }

  const runDirOf = id => {
    if (!id || !/^[a-f0-9-]{8,64}$/i.test(id)) throw new ApiWhiteboxError('无效的接口测试任务 ID。')
    return join(runsRoot, id)
  }

  async function readCreds(id) {
    return (await readJsonSafe(join(runDirOf(id), '.creds.local.json'), {})) || {}
  }

  async function saveCreds(id, patch = {}) {
    const prev = await readCreds(id)
    const next = { ...prev }
    if (typeof patch.adminUsername === 'string') next.adminUsername = patch.adminUsername.trim()
    if (typeof patch.adminPassword === 'string' && patch.adminPassword !== '') next.adminPassword = patch.adminPassword
    if (typeof patch.normalUsername === 'string') next.normalUsername = patch.normalUsername.trim()
    if (typeof patch.normalPassword === 'string' && patch.normalPassword !== '') next.normalPassword = patch.normalPassword
    await writeJsonAtomic(join(runDirOf(id), '.creds.local.json'), next)
    return next
  }

  async function listRuns() {
    await mkdir(runsRoot, { recursive: true })
    const entries = await readdir(runsRoot, { withFileTypes: true }).catch(() => [])
    const runs = []
    for (const ent of entries) {
      if (!ent.isDirectory()) continue
      const dir = join(runsRoot, ent.name)
      const [meta, catalog, casesData, resultsData] = await Promise.all([
        readJsonSafe(join(dir, 'meta.json')),
        readJsonSafe(join(dir, 'api-catalog.json')),
        readJsonSafe(join(dir, 'api-cases.json')),
        readJsonSafe(join(dir, 'api-results.json')),
      ])
      if (!meta) continue
      runs.push({
        ...meta,
        endpointCount: catalog?.totalEndpoints ?? 0,
        caseCount: casesData?.totalCases ?? 0,
        summary: resultsData?.summary ?? null,
      })
    }
    runs.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    return { runs }
  }

  async function getRunDetail(id) {
    const dir = runDirOf(id)
    const [meta, catalog, casesData, resultsData, execStatusRaw, diagMap, creds] = await Promise.all([
      readJsonSafe(join(dir, 'meta.json')),
      readJsonSafe(join(dir, 'api-catalog.json')),
      readJsonSafe(join(dir, 'api-cases.json')),
      readJsonSafe(join(dir, 'api-results.json')),
      readJsonSafe(join(dir, 'api-exec-status.json')),
      readJsonSafe(join(dir, 'api-diag.json'), {}),
      readCreds(id),
    ])
    if (!meta) throw new ApiWhiteboxError('找不到该接口测试任务。')
    const running = activeExec.has(id)
    const execStatus = execStatusRaw && !running && ['connecting', 'authenticating', 'executing'].includes(execStatusRaw.stage)
      ? { ...execStatusRaw, stage: resultsData ? 'complete' : 'failed', detail: resultsData ? '执行已完成。' : '上次执行已中断，请重试。' }
      : execStatusRaw
    return {
      ...meta,
      running,
      execStatus: execStatus || null,
      adminUsername: creds.adminUsername || '',
      hasAdminPassword: Boolean(creds.adminPassword),
      normalUsername: creds.normalUsername || '',
      hasNormalPassword: Boolean(creds.normalPassword),
      catalog: catalog || null,
      casesData: casesData || null,
      resultsData: resultsData || null,
      diagnostics: diagMap || {},
    }
  }

  async function createRun(body = {}, options = {}) {
    const sourcePath = String(body.sourcePath || '').trim()
    if (!sourcePath) throw new ApiWhiteboxError('请选择要扫描接口的项目目录。')
    const id = randomUUID()
    const now = new Date().toISOString()
    const title = String(body.title || `${basename(sourcePath) || '项目'} · 白盒接口测试`).trim()
    const meta = {
      id,
      title,
      sourcePath,
      sourceTitle: String(body.sourceTitle || basename(sourcePath) || '项目').trim(),
      baseUrl: String(body.baseUrl || 'http://127.0.0.1:8080').trim(),
      loginPath: String(body.loginPath || '/login').trim(),
      createdAt: now,
      updatedAt: now,
    }
    const dir = runDirOf(id)
    await mkdir(dir, { recursive: true })
    await writeJsonAtomic(join(dir, 'meta.json'), meta)
    if (body.adminUsername || body.normalUsername) {
      await saveCreds(id, body)
    }
    // 创建后立刻自动扫描源码全部接口
    await scanApis(id, options)
    return await getRunDetail(id)
  }

  async function updateConfig(id, body = {}) {
    const dir = runDirOf(id)
    const meta = await readJsonSafe(join(dir, 'meta.json'))
    if (!meta) throw new ApiWhiteboxError('找不到该接口测试任务。')
    const next = {
      ...meta,
      ...(typeof body.baseUrl === 'string' && body.baseUrl.trim() ? { baseUrl: body.baseUrl.trim() } : {}),
      ...(typeof body.loginPath === 'string' && body.loginPath.trim() ? { loginPath: body.loginPath.trim() } : {}),
      ...(typeof body.title === 'string' && body.title.trim() ? { title: body.title.trim() } : {}),
      updatedAt: new Date().toISOString(),
    }
    await writeJsonAtomic(join(dir, 'meta.json'), next)
    await saveCreds(id, body)
    return await getRunDetail(id)
  }

  async function scanApis(id, options = {}) {
    const dir = runDirOf(id)
    const meta = await readJsonSafe(join(dir, 'meta.json'))
    if (!meta) throw new ApiWhiteboxError('找不到该接口测试任务。')
    const catalogFile = join(dir, 'api-catalog.json')
    const catalog = await runPythonJson(
      projectDirectory,
      scannerScript,
      ['--action', 'scan', '--repo', meta.sourcePath, '--output', catalogFile],
      null,
      60_000,
      options,
    )
    if (catalog?.detectedLoginPath && (!meta.loginPath || meta.loginPath === '/api/auth/login' || meta.loginPath === '/login')) {
      meta.loginPath = catalog.detectedLoginPath
    }
    meta.updatedAt = new Date().toISOString()
    await writeJsonAtomic(join(dir, 'meta.json'), meta)
    return await getRunDetail(id)
  }

  async function generateCases(id, options = {}) {
    const dir = runDirOf(id)
    const meta = await readJsonSafe(join(dir, 'meta.json'))
    if (!meta) throw new ApiWhiteboxError('找不到该接口测试任务。')
    const catalogFile = join(dir, 'api-catalog.json')
    const casesFile = join(dir, 'api-cases.json')
    const args = ['--action', 'generate-cases', '--catalog', catalogFile, '--output', casesFile]
    if (Array.isArray(options.endpointIds) && options.endpointIds.length > 0) {
      args.push('--endpoint-ids', options.endpointIds.join(','))
    }
    if (options.includeDestructive) args.push('--include-destructive')
    await runPythonJson(projectDirectory, scannerScript, args, null, 30_000, options)
    meta.updatedAt = new Date().toISOString()
    await writeJsonAtomic(join(dir, 'meta.json'), meta)
    return await getRunDetail(id)
  }

  async function testConnection(id, body = {}) {
    const dir = runDirOf(id)
    const meta = await readJsonSafe(join(dir, 'meta.json'))
    if (!meta) throw new ApiWhiteboxError('找不到该接口测试任务。')
    const creds = await saveCreds(id, body)
    const baseUrl = String(body.baseUrl || meta.baseUrl || '').trim()
    const loginPath = String(body.loginPath || meta.loginPath || '').trim()
    if (baseUrl !== meta.baseUrl || loginPath !== meta.loginPath) {
      await writeJsonAtomic(join(dir, 'meta.json'), { ...meta, baseUrl, loginPath, updatedAt: new Date().toISOString() })
    }
    return await runPythonJson(projectDirectory, runnerScript, ['--action', 'test-connection'], {
      baseUrl,
      loginPath,
      adminUsername: creds.adminUsername || '',
      adminPassword: creds.adminPassword || '',
    }, 20_000)
  }

  async function debugEndpoint(id, body = {}) {
    const dir = runDirOf(id)
    const meta = await readJsonSafe(join(dir, 'meta.json'))
    if (!meta) throw new ApiWhiteboxError('找不到该接口测试任务。')
    const creds = await readCreds(id)
    return await runPythonJson(projectDirectory, runnerScript, ['--action', 'debug'], {
      baseUrl: String(body.baseUrl || meta.baseUrl || '').trim(),
      loginPath: String(body.loginPath || meta.loginPath || '').trim(),
      method: body.method || 'GET',
      path: body.path || '/',
      query: body.query || {},
      headers: body.headers || {},
      body: body.body ?? null,
      authRole: body.authRole || 'admin',
      adminUsername: creds.adminUsername || '',
      adminPassword: creds.adminPassword || '',
      normalUsername: creds.normalUsername || '',
      normalPassword: creds.normalPassword || '',
    }, 25_000)
  }

  async function executeCases(id, body = {}) {
    const dir = runDirOf(id)
    const meta = await readJsonSafe(join(dir, 'meta.json'))
    if (!meta) throw new ApiWhiteboxError('找不到该接口测试任务。')
    let casesData = await readJsonSafe(join(dir, 'api-cases.json'))
    let allCases = Array.isArray(casesData?.cases) ? casesData.cases : []
    // 一键全部测试时自动先刷新一次源码扫描与安全用例（耗时 <0.5s，确保最新 permitAll 规则与删除屏蔽始终生效）
    if (body.runAll === true) {
      await scanApis(id)
      await generateCases(id, { includeDestructive: false })
      casesData = await readJsonSafe(join(dir, 'api-cases.json'))
      allCases = Array.isArray(casesData?.cases) ? casesData.cases : []
    } else if (!allCases.length || body.autoGenerate === true) {
      await generateCases(id, { includeDestructive: false })
      casesData = await readJsonSafe(join(dir, 'api-cases.json'))
      allCases = Array.isArray(casesData?.cases) ? casesData.cases : []
    }
    if (!allCases.length) throw new ApiWhiteboxError('未找到可执行的安全接口用例（删除类接口已自动保护屏蔽）。')

    const safeCases = allCases.filter(c => !c.destructive && String(c.method || '').toUpperCase() !== 'DELETE')
    let selected = safeCases
    const isPartialRun = Boolean(body.endpointId || (Array.isArray(body.caseIds) && body.caseIds.length > 0 && !body.runAll))
    if (body.endpointId) {
      selected = safeCases.filter(c => c.endpointId === body.endpointId)
      if (!selected.length) throw new ApiWhiteboxError('该接口属于删除/写删保护接口，严禁自动执行（防止破坏原有数据）。')
    } else if (Array.isArray(body.caseIds) && body.caseIds.length > 0 && !body.runAll) {
      const wantedIds = new Set(body.caseIds)
      selected = safeCases.filter(c => wantedIds.has(c.id))
    }
    if (!selected.length) throw new ApiWhiteboxError('请至少勾选一条安全接口用例（删除类接口已被安全保护禁止执行）。')

    const creds = await saveCreds(id, body)
    const baseUrl = String(body.baseUrl || meta.baseUrl || '').trim()
    const loginPath = String(body.loginPath || meta.loginPath || '').trim()
    if (baseUrl !== meta.baseUrl || loginPath !== meta.loginPath) {
      await writeJsonAtomic(join(dir, 'meta.json'), { ...meta, baseUrl, loginPath, updatedAt: new Date().toISOString() })
    }
    const resultsFile = join(dir, 'api-results.json')
    const htmlFile = join(dir, 'api-whitebox-report.html')
    const statusFile = join(dir, 'api-exec-status.json')
    if (activeExec.has(id)) {
      return await getRunDetail(id)
    }
    const prevResultsData = isPartialRun ? await readJsonSafe(resultsFile, null) : null
    const execEntry = { startedAt: new Date().toISOString(), child: null, aborted: false }
    activeExec.set(id, execEntry)
    await writeJsonAtomic(statusFile, {
      stage: 'connecting',
      detail: `正在启动白盒接口测试（共 ${selected.length} 条安全用例，已屏蔽所有删除类接口）…`,
      total: selected.length,
      completed: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      currentLabel: baseUrl,
      updatedAt: new Date().toISOString(),
    })

    // 后台异步执行，前端 600ms 轮询 api-exec-status.json 实现丝滑 0% -> 100% 流程可视化
    void (async () => {
      try {
        const freshReport = await runPythonJson(
          projectDirectory,
          runnerScript,
          ['--action', 'execute', '--output', resultsFile, '--html-output', htmlFile, '--status-output', statusFile],
          {
            title: meta.title,
            baseUrl,
            loginPath,
            cases: selected,
            adminUsername: creds.adminUsername || '',
            adminPassword: creds.adminPassword || '',
            normalUsername: creds.normalUsername || '',
            normalPassword: creds.normalPassword || '',
          },
          180_000,
          { onChild: child => { execEntry.child = child } },
        )
        // 若为单测某个接口/某几条用例，则把新结果合并回已有报告，保留其他接口的历史结果
        if (isPartialRun && Array.isArray(prevResultsData?.results) && prevResultsData.results.length > 0) {
          const updatedById = new Map((freshReport?.results || []).map(r => [r.id, r]))
          const merged = prevResultsData.results.map(old => updatedById.get(old.id) || old)
          const existingIds = new Set(merged.map(r => r.id))
          for (const r of freshReport?.results || []) {
            if (!existingIds.has(r.id)) merged.push(r)
          }
          const passed = merged.filter(r => r.status === 'passed').length
          const failed = merged.filter(r => r.status === 'failed').length
          const skipped = merged.filter(r => r.status === 'skipped').length
          const execCnt = passed + failed
          await writeJsonAtomic(resultsFile, {
            ...freshReport,
            results: merged,
            summary: {
              total: merged.length,
              passed,
              failed,
              skipped,
              passRate: execCnt > 0 ? Math.round((passed / execCnt) * 1000) / 10 : 0,
            },
          })
        }
        meta.updatedAt = new Date().toISOString()
        await writeJsonAtomic(join(dir, 'meta.json'), meta)
      } catch (err) {
        if (execEntry.aborted) {
          const prev = await readJsonSafe(statusFile, null)
          await writeJsonAtomic(statusFile, {
            stage: 'stopped',
            detail: prev?.detail || '已手动停止接口测试，已完成的结果已保留。',
            total: Number(prev?.total || selected.length),
            completed: Number(prev?.completed || 0),
            passed: Number(prev?.passed || 0),
            failed: Number(prev?.failed || 0),
            skipped: Number(prev?.skipped || 0),
            currentLabel: '',
            updatedAt: new Date().toISOString(),
          }).catch(() => {})
        } else {
          await writeJsonAtomic(statusFile, {
            stage: 'failed',
            detail: err?.message || '执行白盒接口测试失败。',
            total: selected.length,
            completed: 0,
            passed: 0,
            failed: 0,
            skipped: 0,
            updatedAt: new Date().toISOString(),
          }).catch(() => {})
        }
      } finally {
        activeExec.delete(id)
      }
    })()

    return await getRunDetail(id)
  }

  async function diagnoseCaseWithHarness(id, caseId) {
    const dir = runDirOf(id)
    const detail = await getRunDetail(id)
    const resItem = (detail.resultsData?.results || []).find(r => r.id === caseId)
    if (!resItem) throw new ApiWhiteboxError('找不到该接口用例的执行记录。')

    const prompt = [
      '你是【DeepSeek Harness 后端白盒接口根因诊断专家】。',
      '请使用只读源码工具 `read_test_source` 精准读取对应后端接口源码（最多调用 2~4 次工具），定位该白盒接口测试失败的真实原因，并给出简洁清晰的中文结论与后端修复建议。',
      `失败接口：${resItem.method} ${resItem.path}`,
      `测试场景：${resItem.title}`,
      `源码定位：${resItem.sourceFile}:${resItem.sourceLine}`,
      `实际响应：HTTP ${resItem.httpStatus}（耗时 ${resItem.latencyMs} ms）`,
      `断言失败明细：${JSON.stringify(resItem.checks || [], null, 2)}`,
      `响应报文片段：${String(resItem.responseText || resItem.error || '').slice(0, 1200)}`,
      '请直接输出清晰简洁的中文诊断报告（包含：① 一句话根因 ② 源码问题点 ③ 具体修复建议）。',
    ].join('\n\n')

    const turn = await runHarnessAgentTurn({
      projectDirectory,
      harnessCtx,
      nativeModel,
      sourcePath: detail.sourcePath,
      prompt,
      title: `白盒接口诊断 · ${resItem.method} ${resItem.path}`,
      traceStage: 'reviewing_cases',
      timeoutMs: 180_000,
    })

    const diagFile = join(dir, 'api-diag.json')
    const prevMap = (await readJsonSafe(diagFile, {})) || {}
    prevMap[caseId] = {
      caseId,
      engine: turn.engine,
      sessionId: turn.sessionId,
      toolCallCount: turn.toolCalls.length,
      analysis: turn.reply,
      updatedAt: new Date().toISOString(),
    }
    await writeJsonAtomic(diagFile, prevMap)
    return { ok: true, diagnosis: prevMap[caseId] }
  }

  async function serveHtmlReport(id) {
    const htmlFile = join(runDirOf(id), 'api-whitebox-report.html')
    const content = await readFile(htmlFile, 'utf8').catch(() => '')
    if (!content) return new Response('尚未生成白盒接口测试报告，请先执行接口测试。', { status: 404 })
    return new Response(content, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': 'attachment; filename="api-whitebox-report.html"',
        'Cache-Control': 'no-store',
      },
    })
  }

  async function deleteRun(id) {
    await rm(runDirOf(id), { recursive: true, force: true })
    return await listRuns()
  }

  async function abortRun(id) {
    const entry = activeExec.get(id)
    if (entry) {
      entry.aborted = true
      killProcessTree(entry.child)
    }
    const dir = runDirOf(id)
    const statusFile = join(dir, 'api-exec-status.json')
    const prev = await readJsonSafe(statusFile, null)
    await writeJsonAtomic(statusFile, {
      stage: 'stopped',
      detail: '已手动停止接口测试，已完成的结果已保留。',
      total: Number(prev?.total || 0),
      completed: Number(prev?.completed || 0),
      passed: Number(prev?.passed || 0),
      failed: Number(prev?.failed || 0),
      skipped: Number(prev?.skipped || 0),
      currentLabel: '',
      updatedAt: new Date().toISOString(),
    }).catch(() => {})
    return { ok: true, stopped: Boolean(entry), id: id }
  }

  return {
    abortRun,
    listRuns,
    getRunDetail,
    createRun,
    updateConfig,
    scanApis,
    generateCases,
    testConnection,
    debugEndpoint,
    executeCases,
    diagnoseCaseWithHarness,
    serveHtmlReport,
    deleteRun,
  }
}
