import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  checkSafetyBlock,
  computeGateState,
  createTestCenterManager,
  sanitizePayload,
  sanitizeBusinessCaseText,
} from './test-center.mjs'

test('sanitizePayload redacts tokens, passwords, cookies, and bearer headers', () => {
  const input = {
    headers: { Authorization: 'Bearer abc.def.ghi', Cookie: 'SESSION=12345', 'Content-Type': 'application/json' },
    body: { username: 'admin', password: 'secret-password', nested: { apiKey: 'sk-123' } },
    raw: 'token=xyz999&ok=1',
  }
  const out = sanitizePayload(input)
  assert.equal(out.headers.Authorization, '[REDACTED]')
  assert.equal(out.headers.Cookie, '[REDACTED]')
  assert.equal(out.headers['Content-Type'], 'application/json')
  assert.equal(out.body.username, 'admin')
  assert.equal(out.body.password, '[REDACTED]')
  assert.equal(out.body.nested.apiKey, '[REDACTED]')
  assert.match(out.raw, /token=\[REDACTED\]/)
})

test('checkSafetyBlock enforces builtin DELETE/destructive redlines and custom keywords', () => {
  assert.ok(checkSafetyBlock('DELETE', '/api/users/1'))
  assert.ok(checkSafetyBlock('POST', '/api/users/remove-all'))
  assert.ok(checkSafetyBlock('POST', '/api/cache/clear'))
  assert.equal(checkSafetyBlock('POST', '/api/users/list'), '')
  assert.ok(checkSafetyBlock('POST', '/api/data/wipe', ['wipe']))
})

test('computeGateState handles strict, warn, off, passed, and manual override', () => {
  const strictFail = computeGateState({ policy: { gatePolicy: 'strict' }, whitebox: {} }, { total: 10, passed: 8, failed: 2 })
  assert.equal(strictFail.status, 'blocked')
  assert.equal(strictFail.unlocked, false)

  const strictPass = computeGateState({ policy: { gatePolicy: 'strict' }, whitebox: {} }, { total: 10, passed: 10, failed: 0 })
  assert.equal(strictPass.status, 'passed')
  assert.equal(strictPass.unlocked, true)

  const overridden = computeGateState(
    { policy: { gatePolicy: 'strict' }, whitebox: { gateOverride: { at: '2026-11-25', reason: 'ok' } } },
    { total: 10, passed: 8, failed: 2 },
  )
  assert.equal(overridden.status, 'overridden')
  assert.equal(overridden.unlocked, true)

  const warnFail = computeGateState({ policy: { gatePolicy: 'warn' }, whitebox: {} }, { total: 10, passed: 8, failed: 2 })
  assert.equal(warnFail.status, 'warn')
  assert.equal(warnFail.unlocked, true)

  const offFail = computeGateState({ policy: { gatePolicy: 'off' }, whitebox: {} }, { total: 10, passed: 8, failed: 2 })
  assert.equal(offFail.status, 'open')
  assert.equal(offFail.unlocked, true)
})

test('createTestCenterManager supports project CRUD, inline case editing, gate override, and Git settings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tc-test-'))
  try {
    const tc = createTestCenterManager({
      projectDirectory: root,
      // 注入一个"存在但不是 Python"的可执行文件：让运行时检查通过、录制器必然失败，
      // 从而确定性地验证「没有真实录制结果时不得产生假通过」。
      runtimeReadyCheck: async () => process.execPath,
      getWorkspaces: () => [
        { id: 'w1', name: 'DUMate', path: root },
        { id: 'w2', name: 'DrugTesting', path: root },
      ],
    })

    const initial = await tc.getState()
    assert.equal(initial.projects.length, 2)

    const created = await tc.createProject({
      name: 'NewApp',
      sourceDir: root,
      frontendUrl: 'http://127.0.0.1:3000',
      backendUrl: 'http://127.0.0.1:9090',
      username: 'tester',
      password: 'top-secret-password',
    })
    assert.equal(created.project.meta.name, 'NewApp')
    assert.equal(created.project.env.hasPassword, true)
    assert.equal('password' in created.project.env, false)

    // Add & edit design case inline
    await tc.mutateDesignCase(created.project.id, 'add', { moduleName: '登录模块', title: '正常登录' })
    const afterAdd = await tc.getState()
    const proj = afterAdd.projects.find(p => p.id === created.project.id)
    assert.equal(proj.design.totalCases, 1)
    const caseId = proj.design.modules[0].cases[0].id
    await tc.mutateDesignCase(created.project.id, 'update', {
      moduleName: '登录模块',
      caseId,
      title: '正常登录（已手改）',
      expected: '跳转首页',
    })
    const confirmed = await tc.confirmDesign(created.project.id)
    assert.equal(confirmed.project.design.confirmedVersion, 1)
    const csv = tc.exportDesignCsv(confirmed.project)
    assert.match(csv, /正常登录（已手改）/)

    // Gate override writes audit history
    const ov = await tc.overrideWhiteboxGate(created.project.id, '先验证主流程')
    assert.equal(ov.project.whitebox.gateOverride.reason, '先验证主流程')
    assert.ok(ov.project.history.some(h => h.type === 'gate_override'))

    // Safe cancel preserves cases
    await tc.cancelActiveRun(created.project.id)
    const afterCancel = await tc.getState()
    const projAfterCancel = afterCancel.projects.find(p => p.id === created.project.id)
    assert.equal(projAfterCancel.design.totalCases, 1)

    // Settings: Git repo register & delete
    const s1 = await tc.updateSettings({
      addGitRepo: { platform: 'gitee', name: 'qa-repo', url: 'https://gitee.com/demo/qa.git', token: 'tok-123' },
    })
    assert.equal(s1.settings.gitRepos.length, 1)
    assert.equal(s1.settings.gitRepos[0].hasToken, true)
    assert.equal('token' in s1.settings.gitRepos[0], false)

    // Delete project thoroughly
    const delRes = await tc.deleteProject(created.project.id, { cascadeRuns: true })
    assert.equal(delRes.ok, true)
    assert.equal(delRes.state.projects.some(p => p.id === created.project.id), false)

    // Full closed-loop E2E test: ① 配置 -> ② 扫描页面 -> 生成用例 -> 确认 -> ③ 门禁 -> ④ 生成代码 -> 改错重跑 -> AI 修复通过
    const p2 = (await tc.getState()).projects[0]
    const scanRes = await tc.scanProjectPages(p2.id)
    assert.ok(scanRes.scannedPages.length >= 1)

    const genRes = await tc.generateDesignCases(p2.id, {
      selectedModules: [scanRes.scannedPages[0].name],
      mode: 'deep',
      focusPrompt: '验证空参数防 500',
    })
    assert.ok(genRes.addedTotal >= 7)

    await tc.confirmDesign(p2.id)
    await tc.overrideWhiteboxGate(p2.id, '闭环自测放行')

    const codeRes = await tc.generateReviewCode(p2.id, { scope: 'all', mode: 'deep' })
    assert.equal(codeRes.generatedCount, genRes.addedTotal)

    // Introduce an error in the first review case script and run single case -> should fail
    const firstCaseId = codeRes.project.review.items[0].id
    const badRun = await tc.saveReviewSpec(p2.id, {
      caseId: firstCaseId,
      code: 'throw new Error("__BROKEN_SELECTOR__");',
      andRerun: true,
    })
    const failedItem = badRun.project.review.items.find(it => it.id === firstCaseId)
    // 注入的"解释器"并不是真 Python，录制器必然产不出结果：
    // 此时用例必须被判为未录制/失败，绝不能保留占位的 passed 与编造的步骤。
    assert.equal(failedItem.status, 'failed')
    assert.equal(failedItem.notRecorded, true)
    assert.equal((failedItem.traceSteps || []).length, 0)
    assert.equal(failedItem.videoFile || '', '')

    // AI 修复改为后台重跑：立即返回释放前端 loading
    const fixStartedAt = Date.now()
    const fixRes = await tc.aiFixReviewSpec(p2.id, { caseId: firstCaseId })
    assert.equal(fixRes.started, true)
    assert.ok(Date.now() - fixStartedAt < 3000, 'AI 修复接口必须在 3 秒内返回，不能阻塞前端至卡死')
    // 同样在无真实录制的情况下，修复后也不允许出现假通过
    let afterFix = null
    for (let i = 0; i < 40; i++) {
      const st = await tc.getState()
      const proj = st.projects.find(p => p.id === p2.id)
      afterFix = proj.review.items.find(it => it.id === firstCaseId)
      if (afterFix && !st.activeRun) break
      await new Promise(r => setTimeout(r, 250))
    }
    assert.equal(afterFix.status, 'failed')
    assert.equal(afterFix.notRecorded, true)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 })
  }
})

test('stop task aborts whitebox child and review cards expose design basis before scripts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tc-stop-'))
  try {
    let abortCount = 0
    const apiWhitebox = {
      listRuns: async () => ({ runs: [] }),
      createRun: async () => ({ id: 'wb-test' }),
      generateCases: async () => ({
        catalog: { endpoints: [{ id: 'ep1', method: 'GET', path: '/api/x' }, { id: 'ep2', method: 'DELETE', path: '/api/y', destructive: true }] },
        casesData: { cases: [{ id: 'c1', endpointId: 'ep1' }, { id: 'c2', endpointId: 'ep2', destructive: true }] },
      }),
      getRunDetail: async () => ({
        running: true,
        execStatus: { running: true, stage: 'executing', total: 1, completed: 0, percent: 30, currentPath: '/api/x' },
        catalog: { endpoints: [{ id: 'ep1', method: 'GET', path: '/api/x' }] },
        casesData: { cases: [{ id: 'c1', endpointId: 'ep1' }] },
        resultsData: null,
      }),
      executeCases: async () => ({ started: true }),
      abortRun: async () => { abortCount += 1; return { ok: true } },
      deleteRun: async () => true,
    }
    const tc = createTestCenterManager({
      projectDirectory: root,
      getWorkspaces: () => [{ id: 'w', name: 'StopApp', path: root }],
      apiWhitebox,
      autoReview: { listRuns: async () => ({ runs: [] }) },
    })
    const created = await tc.createProject({ name: 'StopApp', sourceDir: root, frontendUrl: 'http://127.0.0.1:5999', backendUrl: 'http://127.0.0.1:5999' })
    await tc.mutateDesignCase(created.project.id, 'add', { moduleName: '首页', title: '打开首页', steps: '1. 打开首页', expected: '1. 正常展示' })
    const withBasis = await tc.getState()
    const review = withBasis.projects.find(p => p.id === created.project.id).review
    assert.ok(Array.isArray(review.caseCards))
    assert.equal(review.caseCards.length, review.summary.designTotal)
    assert.equal(review.caseCards[0].status, 'pending_script')
    assert.match(String(review.caseCards[0].steps), /打开首页/)

    await tc.runWhitebox(created.project.id, {})
    const cancelRes = await tc.cancelActiveRun(created.project.id)
    assert.equal(cancelRes.stopped, true)
    assert.match(cancelRes.detail, /已手动停止/)
    assert.equal(abortCount, 1)
    const after = await tc.getState()
    assert.equal(after.activeRun || null, null)
    await new Promise(resolve => setTimeout(resolve, 500))
    assert.equal((await tc.getState()).activeRun || null, null)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 })
  }
})

test('business case sanitizer removes code/JSON but keeps complete natural Chinese', () => {
  const dirty = '3. 点击「发送」按钮（页面样式元素） 4. 等待 相关业务数据 请求完成，并等待 消失\n预期结果：捕获到一次 相关业务数据，为 {"text":"hello"}'
  const clean = sanitizeBusinessCaseText(dirty)
  assert.equal(/\{\s*"|json|input\[|typing-indicator|页面样式元素|并等待\s*消失/i.test(clean), false, clean)
  assert.match(clean, /等待页面加载完成/)
  assert.match(clean, /内容正确展示/)
  assert.equal(/\s{2,}/.test(clean), false, clean)
  const selector = sanitizeBusinessCaseText('打开 /drugs 页面，点击 #searchBtn，等待 .typing-indicator 消失')
  assert.equal(/#|\/drugs|\.typing-indicator/.test(selector), false, selector)
  assert.match(selector, /页面元素/)
  assert.match(selector, /打开对应页面/)
})

test('real route mapping, partial code regeneration preserve evidence, and full QA report includes whitebox', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t15-'))
  try {
    const ctrlDir = join(root, 'src', 'main', 'java', 'demo')
    await mkdir(ctrlDir, { recursive: true })
    await writeFile(join(ctrlDir, 'DrugController.java'), '@Controller\npublic class DrugController {\n @GetMapping("/drug-library")\n public String page(){ return "drug-library"; }\n}\n', 'utf8')
    const apiWhitebox = {
      listRuns: async () => ({ runs: [] }),
      getRunDetail: async () => ({
        baseUrl: 'http://127.0.0.1:5999',
        catalog: { endpoints: [
          { id: 'ep1', method: 'GET', path: '/api/drugs', controller: 'DrugController' },
          { id: 'ep2', method: 'DELETE', path: '/api/drugs/1', controller: 'DrugController', destructive: true },
        ] },
        resultsData: { results: [
          { id: 'wc1', endpointId: 'ep1', method: 'GET', path: '/api/drugs', status: 'passed', passed: true, httpStatus: 200, latencyMs: 42, checks: [{ passed: true, name: '状态码 200' }] },
        ] },
      }),
    }
    const tc = createTestCenterManager({ projectDirectory: root, getWorkspaces: () => [{ id: 'w', name: 'T15', path: root }], apiWhitebox, autoReview: { listRuns: async () => ({ runs: [] }) } })
    const created = await tc.createProject({ name: 'T15', sourceDir: root, frontendUrl: 'http://127.0.0.1:5999', backendUrl: 'http://127.0.0.1:5999' })
    const pid = created.project.id
    const scan = await tc.scanProjectPages(pid)
    const viewPage = scan.scannedPages.find(p => p.route === '/drug-library')
    assert.ok(viewPage, 'Spring @GetMapping/return view 必须映射为 /drug-library')
    assert.notEqual(viewPage.route, '/drugs', '不得猜测 /drugs')

    await tc.mutateDesignCase(pid, 'add', { moduleName: '药物库', title: '打开药物库', steps: '1. 打开页面', expected: '1. 正常展示' })
    await tc.mutateDesignCase(pid, 'add', { moduleName: '药物库', title: '查询药物', steps: '1. 输入关键词', expected: '1. 返回结果' })
    await tc.confirmDesign(pid)
    const firstGen = await tc.generateReviewCode(pid, { scope: 'all' })
    assert.equal(firstGen.project.review.items.length, 2)
    const ids = firstGen.project.review.items.map(it => it.id)
    const statePath = join(root, 'runtime', 'harness-home', 'test-center-state.json')
    const st = JSON.parse(await readFile(statePath, 'utf8'))
    const proj = st.projects.find(p => p.id === pid)
    const a = proj.review.items.find(it => it.id === ids[0])
    a.status = 'passed'; a.videoFile = 'evidence/videos/' + ids[0] + '.webm'; a.screenshots = ['evidence/screenshots/a/01.png']; a.traceSteps = [{ index: 1, title: '旧步骤' }]
    proj.links.whiteboxRunId = 'wb-t15'
    await writeFile(statePath, JSON.stringify(st), 'utf8')

    const regen = await tc.generateReviewCode(pid, { caseIds: [ids[1]] })
    const afterA = regen.project.review.items.find(it => it.id === ids[0])
    const afterB = regen.project.review.items.find(it => it.id === ids[1])
    assert.equal(afterA.videoFile, 'evidence/videos/' + ids[0] + '.webm')
    assert.equal(afterA.status, 'passed')
    assert.deepEqual(afterA.screenshots, ['evidence/screenshots/a/01.png'])
    assert.equal(afterB.needsRerun, true)

    const reportRes = await tc.generateReviewReport(pid)
    const reviewDir = join(root, 'runs', 'auto-review-runs', reportRes.report.reviewRunId)
    const html = await readFile(join(reviewDir, 'review-report.html'), 'utf8')
    const wbHtml = await readFile(join(reviewDir, 'whitebox-report.html'), 'utf8')
    assert.match(html, /全流程 QA 综合测试报告/)
    assert.match(html, /③ 白盒接口测试结果/)
    assert.match(html, /HTTP 200/)
    assert.equal(/HTTP --/.test(html), false, '白盒结果不应出现 HTTP --')
    assert.match(wbHtml, /白盒接口专项报告/)
    const zip = await readFile(join(reviewDir, 'review-report-bundle.zip'))
    assert.ok(zip.includes(Buffer.from('review-report.html')))
    assert.ok(zip.includes(Buffer.from('whitebox-report.html')))
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 })
  }
})

test('login config auto resolution uses catalog/probe/manual priority', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t17-login-'))
  try {
    const ctrlDir = join(root, 'src', 'main', 'java', 'demo')
    await mkdir(ctrlDir, { recursive: true })
    await writeFile(join(ctrlDir, 'AuthController.java'), '@Controller\npublic class AuthController {\n @PostMapping("/login")\n public String login(){ return "redirect:/drug-prediction"; }\n}\n', 'utf8')
    const fetchImpl = async (url, opts = {}) => {
      const u = String(url)
      if (new URL(u).pathname === '/login' && String(opts.method || '').toUpperCase() === 'POST') {
        return new Response('', { status: 302, headers: { location: '/drug-prediction', 'set-cookie': 'JSESSIONID=ok' } })
      }
      return new Response('not found', { status: 404 })
    }
    const apiWhitebox = { listRuns: async () => ({ runs: [] }), getRunDetail: async () => ({ catalog: { detectedLoginPath: '/login' }, resultsData: null }) }
    const tc = createTestCenterManager({ projectDirectory: root, getWorkspaces: () => [{ id: 'w', name: 'LoginApp', path: root }], fetchImpl, apiWhitebox, autoReview: { listRuns: async () => ({ runs: [] }) } })
    const created = await tc.createProject({ name: 'LoginApp', sourceDir: root, frontendUrl: 'http://127.0.0.1:5999', backendUrl: 'http://127.0.0.1:5999', username: 'user111', password: 'A12345678' })
    assert.equal(created.project.env.loginPath, '/login')
    assert.equal(created.project.env.loginMode, 'form')
    assert.match(created.project.env.loginPathSource, /probe|source/)
    assert.equal(created.project.env.loginPathManual, false)

    const statePath = join(root, 'runtime', 'harness-home', 'test-center-state.json')
    const st = JSON.parse(await readFile(statePath, 'utf8'))
    const proj = st.projects.find(p => p.id === created.project.id)
    proj.links.whiteboxRunId = 'wb-login-test'
    await writeFile(statePath, JSON.stringify(st), 'utf8')
    const catalogRes = await tc.resolveLoginConfigForProject(created.project.id)
    assert.equal(catalogRes.source, 'api-catalog.json')
    assert.equal(catalogRes.path, '/login')

    await tc.updateProject(created.project.id, { env: { loginPath: '/api/auth/login' } })
    const manualRes = await tc.resolveLoginConfigForProject(created.project.id)
    assert.equal(manualRes.manual, true)
    assert.equal(manualRes.path, '/api/auth/login')
    assert.equal(manualRes.ok, false)
    assert.equal((await tc.getState()).projects.find(p => p.id === created.project.id).env.loginPath, '/api/auth/login')
    await tc.mutateDesignCase(created.project.id, 'add', { moduleName: '登录页', title: '正常登录', steps: '1. 打开登录页', expected: '1. 登录成功' })
    await tc.confirmDesign(created.project.id)
    await tc.generateReviewCode(created.project.id, { scope: 'all' })
    let blocked = null
    try { await tc.runReviewCases(created.project.id, {}) } catch (err) { blocked = err }
    assert.ok(blocked, '错误登录路径必须阻止评审启动')
    assert.match(String(blocked.message), /登录配置自动识别失败/)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 })
  }
})

test('semantic and disabled/DOM layers are present without project hardcoding', () => {
  const center = readFileSync(new URL('./test-center.mjs', import.meta.url), 'utf8')
  const client = readFileSync(new URL('./client.js', import.meta.url), 'utf8')
  const py = readFileSync(new URL('./tc_review_recorder.py', import.meta.url), 'utf8')
  const dom = readFileSync(new URL('./tc_dom_probe.py', import.meta.url), 'utf8')
  assert.ok(center.includes('真实账号约束') && center.includes('数据独立约束') && center.includes('断言硬约束'))
  assert.ok(center.includes('dataAssumptionIssues') && center.includes('disabledIssues') && center.includes('disabledSelectors'))
  assert.ok(center.includes('assertionRelaxed') && center.includes('relaxReason') && center.includes('semanticRepaired'))
  assert.ok(center.includes('expect_success_feedback') && center.includes('expect_error_feedback'))
  assert.ok(py.includes('assertionRelaxed') && py.includes('disabled_action_observed') && py.includes('_conditional_text_assertion'))
  assert.ok(dom.includes('disabled: el.disabled === true'))
  for (const word of ['DrugTesting', 'drug', 'user111', 'zhangsan', '社区', '药物']) {
    assert.equal(center.includes(word), false, '服务端不得出现项目专属硬编码: ' + word)
  }
})
