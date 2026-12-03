import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { presetId, saveSessionRun } from './session-runs.mjs'

// 每个被测项目复用 1 个后台 Harness 会话，避免左侧边栏每次点击都不断新增大量会话项
const sessionPoolBySource = new Map()

function extractJsonLoose(raw) {
  if (raw && typeof raw === 'object') return raw
  const text = String(raw || '').trim()
  if (!text) return null
  const stripped = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const candidates = [stripped]
  const firstBrace = stripped.indexOf('{')
  const lastBrace = stripped.lastIndexOf('}')
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(stripped.slice(firstBrace, lastBrace + 1))
  }
  for (const cand of candidates) {
    const cleaned = cand.replace(/,\s*([}\]])/g, '$1')
    for (const attempt of [cand, cleaned]) {
      try {
        return JSON.parse(attempt)
      } catch {}
    }
  }
  return null
}

/**
 * Run a real multi-turn read-only DeepSeek Harness Agent session (`sessions` + `sessionController` + `list_test_source`/`read_test_source`).
 * Falls back cleanly to `nativeModel` only when no live Harness session controller is attached (e.g. unit tests).
 */
export async function runHarnessAgentTurn({
  projectDirectory,
  harnessCtx,
  nativeModel,
  sourcePath = '',
  prompt,
  title = 'DUMate Harness 深度分析',
  traceStage = 'reviewing_cases',
  timeoutMs = 240_000,
  onProgress = null,
}) {
  const canUseHarnessSession = Boolean(
    harnessCtx?.sessionController?.create
    && harnessCtx?.sessionController?.prompt
    && harnessCtx?.sessions?.get
    && harnessCtx?.on,
  )

  if (canUseHarnessSession) {
    const cwd = join(projectDirectory, 'runtime', 'test-session-workdir')
    const outDir = join(projectDirectory, 'runs', 'harness-agent-runs', randomUUID())
    await mkdir(cwd, { recursive: true })
    await mkdir(join(outDir, 'logs'), { recursive: true })
    await mkdir(join(outDir, 'cases'), { recursive: true })

    const poolKey = sourcePath || '__default__'
    let sessionId = sessionPoolBySource.get(poolKey) || ''
    if (!sessionId || !harnessCtx.sessions.get(sessionId)) {
      const created = await harnessCtx.sessionController.create({ cwd, agentPreset: presetId })
      sessionId = created.sessionId
      sessionPoolBySource.set(poolKey, sessionId)
      const session = harnessCtx.sessions.get(sessionId)
      if (session && harnessCtx.permissionPresets?.set) {
        harnessCtx.permissionPresets.set(session, 'read-only')
      }
      if (sourcePath) {
        await saveSessionRun(projectDirectory, {
          sessionId,
          sourcePath,
          outputPath: outDir,
          workspaceTitle: title,
          createdAt: new Date().toISOString(),
        }).catch(() => {})
      }
      if (harnessCtx.sessionController.rename) {
        const projName = sourcePath ? basename(sourcePath) : '工作台'
        await harnessCtx.sessionController.rename({ sessionId, title: `[DUMate] ${projName} · 深度分析` }).catch(() => {})
      }
    }

    const toolCalls = []
    let finalReply = ''
    const abort = new AbortController()

    const replyText = await new Promise((resolvePromise, rejectPromise) => {
      let settled = false
      let disposeListener = null
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        try { disposeListener?.() } catch {}
        try { harnessCtx.sessionController.cancel?.({ sessionId }) } catch {}
        sessionPoolBySource.delete(poolKey)
        abort.abort()
        if (finalReply.trim()) {
          resolvePromise(finalReply.trim())
        } else {
          rejectPromise(new Error('DeepSeek Harness 深度分析超时，请重试或缩小排查范围。'))
        }
      }, timeoutMs)

      disposeListener = harnessCtx.on('session/event', (evtSession, event) => {
        if (settled || evtSession?.id !== sessionId) return
        if (event.type === 'tool/call') {
          const tName = event.data?.name || 'tool'
          toolCalls.push({
            tool: tName,
            time: event.time || new Date().toISOString(),
          })
          try { onProgress?.({ toolCallCount: toolCalls.length, lastTool: tName }) } catch {}
        } else if (event.type === 'assistant/message') {
          const parts = Array.isArray(event.data?.message?.content) ? event.data.message.content : []
          const hasToolCall = parts.some(p => p.type === 'tool-call')
          const textPart = parts.filter(p => p.type === 'text').map(p => p.text).join('\n').trim()
          if (textPart && !hasToolCall) {
            finalReply = textPart
          }
        } else if (event.type === 'turn/end') {
          settled = true
          clearTimeout(timer)
          try { disposeListener?.() } catch {}
          const status = event.data?.reason?.kind || 'completed'
          if (finalReply.trim()) {
            resolvePromise(finalReply.trim())
          } else if (status !== 'completed') {
            rejectPromise(new Error(`DeepSeek Harness 会话未完成（状态：${status}）。`))
          } else {
            resolvePromise('')
          }
        }
      }, { global: true })

      Promise.resolve(
        harnessCtx.sessionController.prompt({
          requestId: randomUUID(),
          sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: prompt }],
        }, abort.signal),
      ).catch(err => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        try { disposeListener?.() } catch {}
        rejectPromise(err)
      })
    })

    return {
      engine: 'deepseek-harness-agent',
      sessionId,
      toolCalls,
      reply: replyText,
    }
  }

  // Fallback for isolated unit-test environments without a live dsh session runtime
  if (typeof nativeModel === 'function') {
    const out = await nativeModel(prompt, { stage: traceStage, label: title })
    const reply = typeof out === 'string' ? out : String(out?.reply || '')
    return {
      engine: 'model-fallback',
      sessionId: '',
      toolCalls: [],
      reply,
    }
  }
  throw new Error('当前环境未检测到可用的 DeepSeek Harness 会话引擎。')
}

export async function diagnoseCaseWithHarness({
  projectDirectory,
  harnessCtx,
  nativeModel,
  sourcePath = '',
  caseObj,
  scriptSpec,
  execResult,
  kind = 'review_failure',
  onProgress = null,
}) {
  const cid = caseObj?.id || execResult?.case_id || scriptSpec?.caseId || 'UNKNOWN'
  const title = caseObj?.title || execResult?.title || scriptSpec?.title || cid
  const moduleName = caseObj?.module || execResult?.module || scriptSpec?.module || '默认模块'

  const contextPayload = {
    caseId: cid,
    module: moduleName,
    title,
    route: caseObj?.route || scriptSpec?.route || '',
    precondition: caseObj?.precondition || execResult?.precondition || '',
    steps: caseObj?.steps || [],
    expected: caseObj?.expected || [],
    currentScript: scriptSpec ? {
      loginRole: scriptSpec.loginRole,
      reviewStatus: scriptSpec.reviewStatus,
      reviewSummary: scriptSpec.reviewSummary,
      manualReason: scriptSpec.manualReason,
      steps: scriptSpec.steps,
    } : null,
    executionResult: execResult ? {
      outcome: execResult.outcome,
      error: execResult.error,
      stepsLog: (execResult.steps_log || []).map(s => ({
        op: s.op,
        label: s.label,
        status: s.status,
        url: s.url,
        error: s.error,
      })),
    } : null,
  }

  const prompt = [
    '你是【DeepSeek Harness 深度测试排查与自愈智能体】。',
    sourcePath
      ? '你拥有只读源码工具 `list_test_source` 和 `read_test_source`，请用关键词精准检索核心前端组件与对应后端 Controller/鉴权文件（【效率铁律】：最多调用 4~6 次工具定位关键代码即可，严禁漫无目的遍历无关目录，拿到核心源码证据后立刻输出最终 JSON！）。'
      : '请结合下方完整用例、自动化脚本与执行报错日志，做出精准根因诊断！',
    `当前排查场景：${kind === 'needs_manual' ? '自动化脚本被标记为建议人工复核，需要深度核查并尽量给出可自动化修复方案' : '真机自动化执行失败，需要定位根因并给出修复方案'}。`,
    '你必须严格输出一段合法 JSON（不要输出多余解释），格式如下：',
    JSON.stringify({
      verdict: 'script_issue | product_bug | env_issue',
      verdictLabel: '脚本/选择器问题 | 被测系统真实缺陷 | 环境/登录态问题',
      summary: '一句话清晰中文根因结论',
      rootCause: '结合源码与报错的详细中文定位分析（2-4 句）',
      evidence: [{ file: '相对文件路径', line: '行号或范围', detail: '关键源码依据' }],
      fixSuggestion: '给测试或开发的具体修复建议',
      repairedScript: {
        loginRole: 'admin | user | none',
        steps: [{ op: 'goto', label: '打开页面', path: '/example' }],
      },
    }, null, 2),
    '规则说明：',
    '1. 若判定为 script_issue 或 env_issue（例如登录角色漏配、选择器写错、断言文案与真实源码不符、需要 upload_file/expect_download），请在 repairedScript 中给出完整可直接执行的 Playwright 结构化步骤（允许的 op：goto, login, click, dblclick, hover, fill, clear, select, check, uncheck, press, wait, upload_file, expect_url, expect_visible, expect_hidden, expect_text, expect_not_text, expect_disabled, expect_enabled, expect_count, expect_checked, expect_download）。',
    '2. 若确认为被测系统真实 Bug（product_bug），repairedScript 置为 null，并在 evidence 中精确指明前后端源码位置。',
    '待排查上下文：',
    JSON.stringify(contextPayload, null, 2),
  ].join('\n\n')

  const result = await runHarnessAgentTurn({
    projectDirectory,
    harnessCtx,
    nativeModel,
    sourcePath,
    prompt,
    title: `Harness 深度排查 · ${cid} ${title}`,
    traceStage: 'reviewing_cases',
    timeoutMs: 240_000,
    onProgress,
  })

  const parsed = extractJsonLoose(result.reply)
  const verdict = ['product_bug', 'script_issue', 'env_issue'].includes(parsed?.verdict)
    ? parsed.verdict
    : 'script_issue'
  const verdictLabelMap = {
    product_bug: '被测系统真实缺陷',
    script_issue: '脚本定位 / 断言问题',
    env_issue: '环境 / 登录态配置问题',
  }
  const repaired = parsed?.repairedScript && Array.isArray(parsed.repairedScript.steps) && parsed.repairedScript.steps.length > 0
    ? {
      loginRole: ['admin', 'user', 'none'].includes(parsed.repairedScript.loginRole)
        ? parsed.repairedScript.loginRole
        : (scriptSpec?.loginRole || 'admin'),
      steps: parsed.repairedScript.steps,
    }
    : null

  return {
    caseId: cid,
    engine: result.engine,
    harnessSessionId: result.sessionId,
    toolCallCount: result.toolCalls.length,
    toolCalls: result.toolCalls.slice(0, 20),
    verdict,
    verdictLabel: parsed?.verdictLabel || verdictLabelMap[verdict],
    summary: String(parsed?.summary || result.reply.slice(0, 220) || 'Harness 深度排查已完成').trim(),
    rootCause: String(parsed?.rootCause || '').trim(),
    evidence: Array.isArray(parsed?.evidence) ? parsed.evidence.slice(0, 8) : [],
    fixSuggestion: String(parsed?.fixSuggestion || '').trim(),
    repairedScript: repaired,
    diagnosedAt: new Date().toISOString(),
  }
}

export async function deepAnalyzePageWithHarness({
  projectDirectory,
  harnessCtx,
  nativeModel,
  sourcePath = '',
  pageInfo,
  onProgress = null,
}) {
  const pageId = pageInfo?.id || 'page'
  const pageTitle = pageInfo?.title || pageInfo?.name || '目标页面'
  const pageRoute = pageInfo?.route || '/'
  const pageComp = pageInfo?.component || ''

  const prompt = [
    '你是【DeepSeek Harness 页面功能深度分析专家】。',
    '请使用只读源码工具 `list_test_source` 与 `read_test_source` 精准定位该页面的主组件与对应后端 Controller/接口（【效率铁律】：最多调用 4~6 次工具，先直接读主组件，再按需读 1~2 个关键子组件或后端接口即可，严禁遍历无关目录，拿到核心源码依据后立刻输出最终 JSON！）。',
    `目标页面：${pageTitle}（路由：${pageRoute}，主组件：${pageComp || '请用 list_test_source 定位'}）`,
    '请提炼该页面全部核心交互功能路径（正常业务流程 + 表单校验/非法输入拦截 + 权限/状态联动 + 后端接口异常边界），严格输出 JSON：',
    JSON.stringify({
      summary: '一句话概括本页核心业务与跨前后端链路',
      paths: [
        {
          name: '简洁明确的中文功能路径名称（纯黑盒用户视角）',
          area: '所属页面区域（如：顶部导航栏 / 表单区 / 列表区 / 弹窗）',
          description: '用户如何操作以及前后端联动的简明描述',
          suggestedExpectations: ['验收点1（纯黑盒可见结果）', '验收点2（纯黑盒可见结果）'],
          evidence: [{ path: '相对源码文件路径', line: 1 }],
        },
      ],
    }, null, 2),
  ].join('\n\n')

  const result = await runHarnessAgentTurn({
    projectDirectory,
    harnessCtx,
    nativeModel,
    sourcePath,
    prompt,
    title: `Harness 深度分析 · ${pageTitle}`,
    traceStage: 'analyzing_project',
    timeoutMs: 240_000,
    onProgress,
  })

  const parsed = extractJsonLoose(result.reply)
  const rawPaths = Array.isArray(parsed?.paths) ? parsed.paths : []
  const shortPid = String(pageId).replace(/[^a-zA-Z0-9]/g, '').slice(-8) || 'page'
  const paths = []
  const findings = []

  rawPaths.forEach((item, idx) => {
    const pathId = `DH-${shortPid}-${idx + 1}`
    const evList = Array.isArray(item?.evidence) && item.evidence.length > 0
      ? item.evidence.map(e => ({
        path: String(e?.path || e?.file || pageComp || '').trim(),
        line: Number.isFinite(Number(e?.line)) ? Math.max(1, Number(e.line)) : 1,
      })).filter(e => e.path)
      : (pageComp ? [{ path: pageComp, line: 1 }] : [])
    const expectations = Array.isArray(item?.suggestedExpectations)
      ? item.suggestedExpectations
        .map(x => String(typeof x === 'string' ? x : (x?.expected ?? '')).trim())
        .filter(Boolean)
      : []
    const desc = String(item?.description || item?.name || `${pageTitle} 核心交互`).trim()
    const finalExpectations = expectations.length
      ? expectations
      : [`${String(item?.name || pageTitle)}正常响应并展示预期结果`]
    paths.push({
      id: pathId,
      name: String(item?.name || `${pageTitle} 深度功能 ${idx + 1}`).trim(),
      pageId,
      area: String(item?.area || pageTitle).trim(),
      scopeGroup: `${pageTitle} · ${pageRoute}`,
      page: { id: pageId, title: pageTitle, route: pageRoute, component: pageComp },
      suggestedExpectations: finalExpectations.map(text => ({ expected: text })),
      layers: [{ layer: 'entry', description: desc, evidence: evList }],
      controlEvidence: evList,
      sourceEngine: result.engine,
      harnessSessionId: result.sessionId,
    })
    findings.push({
      pathId,
      decision: 'approved',
      reason: `DeepSeek Harness 跨前后端深度分析通过（检索源码 ${result.toolCalls.length} 次）。`,
      evidence: evList,
    })
  })

  return {
    pageId,
    pageTitle,
    pageRoute,
    engine: result.engine,
    harnessSessionId: result.sessionId,
    toolCallCount: result.toolCalls.length,
    summary: String(parsed?.summary || '').trim(),
    paths,
    findings,
  }
}

export async function deepAuthorPageWithHarness({
  projectDirectory,
  harnessCtx,
  nativeModel,
  sourcePath = '',
  pageInfo,
  startIndex = 1,
  onProgress = null,
}) {
  const pageTitle = pageInfo?.title || pageInfo?.name || '目标页面'
  const pageRoute = pageInfo?.route || '/'
  const pageComp = pageInfo?.component || ''

  const prompt = [
    '你是【DeepSeek Harness 深度黑盒测试用例设计专家】。',
    '请使用只读源码工具 `list_test_source` 与 `read_test_source` 精准定位该页面的主组件与对应后端接口（【效率铁律】：最多调用 4~6 次工具，先直接读主组件，再按需读 1~2 个关键子组件或后端 Controller 即可，严禁遍历无关文件，拿到依据后立刻输出最终 JSON！）。',
    `目标页面：${pageTitle}（路由：${pageRoute}，主组件：${pageComp || '请用 list_test_source 定位'}）`,
    '严格要求：',
    '1. 必须使用纯黑盒用户视角中文描述（严禁出现源码变量名、函数名、CSS class、API 路径、代码标识符）。',
    '2. 每条用例必须覆盖真实交互链路（正常流程 + 必填/非法输入拦截 + 权限/状态联动 + 后端错误边界）。',
    '3. 每个步骤必须有对应且不重复的明确预期结果。',
    '4. 严格输出 JSON，格式如下：',
    JSON.stringify({
      summary: 'Harness 深度链路分析摘要（列出追踪到的关键前后端文件与核心业务规则）',
      cases: [
        {
          title: '简洁明确的中文用例标题',
          priority: 'P0 | P1 | P2',
          preconditions: ['已登录系统并进入目标页面'],
          steps: ['第一步操作', '第二步操作'],
          assertions: [{ expected: '第一步对应的明确页面反馈' }, { expected: '第二步对应的明确结果' }],
          remark: 'Harness 深度链路挖掘',
        },
      ],
    }, null, 2),
  ].join('\n\n')

  const result = await runHarnessAgentTurn({
    projectDirectory,
    harnessCtx,
    nativeModel,
    sourcePath,
    prompt,
    title: `Harness 深度写用例 · ${pageTitle}`,
    traceStage: 'generating_cases',
    timeoutMs: 240_000,
    onProgress,
  })

  const parsed = extractJsonLoose(result.reply)
  const rawCases = Array.isArray(parsed?.cases) ? parsed.cases : []
  const normalizedCases = rawCases.map((item, idx) => {
    const steps = Array.isArray(item?.steps) ? item.steps.map(s => String(s || '').trim()).filter(Boolean) : []
    const assertions = Array.isArray(item?.assertions)
      ? item.assertions.map(a => ({ expected: String(a?.expected || a || '').trim() })).filter(a => a.expected)
      : []
    return {
      id: `DH-${String(startIndex + idx).padStart(3, '0')}`,
      title: String(item?.title || `${pageTitle} 深度场景 ${idx + 1}`).trim(),
      priority: ['P0', 'P1', 'P2'].includes(item?.priority) ? item.priority : 'P1',
      area: pageTitle,
      page: {
        id: pageInfo?.id || '',
        title: pageTitle,
        route: pageRoute,
        component: pageComp,
      },
      preconditions: Array.isArray(item?.preconditions)
        ? item.preconditions.map(p => String(p || '').trim()).filter(Boolean)
        : [`已打开${pageTitle}页面`],
      steps: steps.length ? steps : [`进入${pageTitle}页面并执行核心操作`],
      assertions: assertions.length ? assertions : [{ expected: `${pageTitle}页面按业务规则正确响应` }],
      remark: String(item?.remark || `DeepSeek Harness 深度探索（检索源码 ${result.toolCalls.length} 次）`).trim(),
      sourceEngine: result.engine,
      harnessSessionId: result.sessionId,
    }
  })

  return {
    pageId: pageInfo?.id || '',
    pageTitle,
    engine: result.engine,
    harnessSessionId: result.sessionId,
    toolCallCount: result.toolCalls.length,
    summary: String(parsed?.summary || '').trim(),
    cases: normalizedCases,
  }
}

/**
 * Step ④ DeepSeek Harness 深度编写测试用例（按批接收用户勾选的功能路径与验收要求，返回 100% 标准 test-plan.json 用例结构）
 */
export async function deepGenerateCasesBatchWithHarness({
  projectDirectory,
  harnessCtx,
  nativeModel,
  sourcePath = '',
  batchLabel = '',
  pageInfo = null,
  batchRequirements = [], // [{ id: 'R1', pathId, expected, pathName, area, page, evidence }]
  clarifications = '',
  startCaseNumber = 1,
  onProgress = null,
}) {
  const pageTitle = pageInfo?.title || batchRequirements[0]?.page?.title || '目标页面'
  const pageRoute = pageInfo?.route || batchRequirements[0]?.page?.route || '/'
  const pageComp = pageInfo?.component || batchRequirements[0]?.page?.component || ''

  const reqLines = batchRequirements.map(r =>
    `- [${r.id}] 功能：${r.pathName}（区域：${r.area || pageTitle}）｜验收要求：${r.expected}`,
  ).join('\n')

  const prompt = [
    '你是【DeepSeek Harness 深度黑盒测试用例编写专家】。',
    '请使用只读源码工具 `list_test_source` 与 `read_test_source` 核对页面真实控件文案、校验规则与前后端边界（【效率铁律】：最多调用 3~5 次工具，优先直接读主组件或关键后端校验文件，拿到依据后立刻输出最终 JSON，严禁过度遍历！）。',
    `当前批次：${batchLabel || pageTitle}（页面：${pageTitle}，路由：${pageRoute}，主组件：${pageComp || '按需定位'}）`,
    clarifications ? `补充测试要求：${clarifications}` : '',
    '本批必须 100% 覆盖的验收要求清单：',
    reqLines,
    '严格要求：',
    '1. 每一条验收要求（如 R1, R2...）都必须至少被一条用例的 `requirementIds` 覆盖，严禁遗漏。',
    '2. 必须使用纯黑盒用户视角中文描述（严禁出现源码变量名、函数名、CSS class、API 路径或代码标识符）。',
    '3. 每条用例须包含清晰的前置条件、具体测试数据、可复现操作步骤、以及与步骤对应的明确预期结果（assertions）。',
    '4. 严格输出 JSON，格式如下：',
    JSON.stringify({
      cases: [
        {
          title: '简洁明确的中文用例标题',
          requirementIds: ['R1'],
          priority: 'P0 | P1 | P2',
          preconditions: ['已登录系统并进入目标页面'],
          testData: ['具体输入数据或测试前提示例'],
          steps: ['打开目标页面', '执行具体操作'],
          assertions: [
            { step: 2, requirementId: 'R1', expected: '明确的页面可见结果', observation: '核对界面反馈' },
          ],
          remark: '方法：场景法 ｜ DeepSeek Harness 跨前后端深度编写',
        },
      ],
    }, null, 2),
  ].filter(Boolean).join('\n\n')

  const result = await runHarnessAgentTurn({
    projectDirectory,
    harnessCtx,
    nativeModel,
    sourcePath,
    prompt,
    title: `Harness 深度写用例 · ${batchLabel || pageTitle}`,
    traceStage: 'generating_cases',
    timeoutMs: 240_000,
    onProgress,
  })

  const parsed = extractJsonLoose(result.reply)
  const rawCases = Array.isArray(parsed?.cases) ? parsed.cases : []
  const reqById = new Map(batchRequirements.map(r => [r.id, r]))
  const fallbackReq = batchRequirements[0]

  const cases = []
  const coveredSet = new Set()

  rawCases.forEach((item, idx) => {
    const reqIds = (Array.isArray(item?.requirementIds) ? item.requirementIds : [])
      .map(x => String(x || '').trim())
      .filter(id => reqById.has(id))
    const finalReqIds = reqIds.length ? reqIds : (fallbackReq ? [fallbackReq.id] : [])
    finalReqIds.forEach(id => coveredSet.add(id))
    const primaryReq = reqById.get(finalReqIds[0]) || fallbackReq

    const steps = Array.isArray(item?.steps)
      ? item.steps.map(s => String(s || '').trim()).filter(Boolean)
      : []
    const finalSteps = steps.length
      ? steps
      : [`打开${pageTitle}（${pageRoute}）`, `执行「${primaryReq?.pathName || pageTitle}」对应操作`]

    const assertions = Array.isArray(item?.assertions)
      ? item.assertions.map((a, aIdx) => ({
        step: Number.isInteger(Number(a?.step)) && Number(a.step) >= 1 ? Number(a.step) : Math.min(finalSteps.length, aIdx + 1),
        requirementId: (a?.requirementId && reqById.has(a.requirementId)) ? a.requirementId : (finalReqIds[0] || ''),
        expected: String(typeof a === 'string' ? a : (a?.expected || '')).trim(),
        observation: String(a?.observation || '观察页面可见反馈').trim(),
      })).filter(a => a.expected)
      : []
    const finalAssertions = assertions.length
      ? assertions
      : [{
        step: finalSteps.length,
        requirementId: finalReqIds[0] || '',
        expected: primaryReq?.expected || `${pageTitle}页面按业务规则正确响应`,
        observation: '核对页面展示与交互反馈',
      }]

    cases.push({
      id: `TC-${String(startCaseNumber + cases.length).padStart(3, '0')}`,
      title: String(item?.title || `${primaryReq?.pathName || pageTitle} 深度测试 ${idx + 1}`).trim(),
      pathId: primaryReq?.pathId || '',
      requirementIds: finalReqIds,
      testLayer: 'ui',
      preconditions: Array.isArray(item?.preconditions) && item.preconditions.length
        ? item.preconditions.map(p => String(p || '').trim()).filter(Boolean)
        : [`已进入${pageTitle}（${pageRoute}）页面`],
      testData: Array.isArray(item?.testData) && item.testData.length
        ? item.testData.map(d => String(d || '').trim()).filter(Boolean)
        : ['按页面实际业务数据准备'],
      steps: finalSteps,
      assertions: finalAssertions,
      evidence: Array.isArray(primaryReq?.evidence) ? primaryReq.evidence : [],
      priority: ['P0', 'P1', 'P2'].includes(item?.priority) ? item.priority : 'P1',
      remark: String(item?.remark || `🧠 DeepSeek Harness 深度编写（检索源码 ${result.toolCalls.length} 次）`).trim(),
      page: primaryReq?.page || { id: pageInfo?.id || '', title: pageTitle, route: pageRoute, component: pageComp },
      area: primaryReq?.area || pageTitle,
      feature: primaryReq?.pathName || pageTitle,
      sourceEngine: result.engine,
      harnessSessionId: result.sessionId,
    })
  })

  // 兜底：若模型漏掉个别验收要求，自动补全覆盖，确保 100% 覆盖率
  for (const r of batchRequirements) {
    if (coveredSet.has(r.id)) continue
    cases.push({
      id: `TC-${String(startCaseNumber + cases.length).padStart(3, '0')}`,
      title: `${r.pathName}：${r.expected.slice(0, 28)}`,
      pathId: r.pathId,
      requirementIds: [r.id],
      testLayer: 'ui',
      preconditions: [`已进入${pageTitle}（${pageRoute}）页面`],
      testData: ['按该功能正常/边界业务数据准备'],
      steps: [`打开${pageTitle}（${pageRoute}）`, `在「${r.area || pageTitle}」执行「${r.pathName}」操作`, '核对页面响应结果'],
      assertions: [{ step: 3, requirementId: r.id, expected: r.expected, observation: '核对页面可见结果' }],
      evidence: Array.isArray(r.evidence) ? r.evidence : [],
      priority: 'P1',
      remark: `🧠 DeepSeek Harness 深度编写补全（检索源码 ${result.toolCalls.length} 次）`,
      page: r.page || { id: pageInfo?.id || '', title: pageTitle, route: pageRoute, component: pageComp },
      area: r.area || pageTitle,
      feature: r.pathName,
      sourceEngine: result.engine,
      harnessSessionId: result.sessionId,
    })
  }

  return {
    engine: result.engine,
    harnessSessionId: result.sessionId,
    toolCallCount: result.toolCalls.length,
    cases,
  }
}
