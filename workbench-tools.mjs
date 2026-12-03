import { importDshPackage } from './dsh-resolve.mjs'

const { defineTool } = await importDshPackage('@deepseek-ai/dsh-tools')

export const workbenchToolNames = [
  'dumate_list_workbench_status',
  'dumate_test_target_connection',
  'dumate_run_auto_review_codegen',
  'dumate_run_auto_review_execute',
  'dumate_get_auto_review_report',
]

const textOutput = {
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      text: { type: 'string', required: true },
    },
  },
  render: (_args, value) => [{ type: 'text', text: value.text }],
}

/**
 * Register DUMate Test Workbench capabilities as native DeepSeek Harness tools
 * so users can command case authoring, auto-review execution, and failure analysis directly from Harness chat.
 */
export function registerWorkbenchTools(ctx, { listAuthoringJobs, autoReview }) {
  ctx.effect(() => ctx.tools.register(defineTool({
    name: workbenchToolNames[0],
    description: 'List all DUMate Test Workbench case-authoring projects and auto-review runs, including case counts, generated script counts, pass rates, and failures.',
    parameters: {},
    output: textOutput,
    async execute(_args, exec) {
      exec.signal.throwIfAborted()
      const [jobs, arData] = await Promise.all([
        Promise.resolve(listAuthoringJobs()).catch(() => []),
        autoReview.listRuns().catch(() => ({ runs: [] })),
      ])
      const lines = ['【DUMate 测试工作台总览】']
      lines.push(`\n一、写测试用例任务（共 ${jobs.length} 个）：`)
      if (!jobs.length) {
        lines.push('  （暂无）')
      } else {
        for (const j of jobs.slice(0, 15)) {
          const cnt = Array.isArray(j?.casePlan?.cases) ? j.casePlan.cases.length : 0
          lines.push(`  - [${j.id}] ${j.sourceTitle || j.sourcePath || '未命名'}｜用例 ${cnt} 条｜目录：${j.sourcePath || '-'}`)
        }
      }
      const runs = arData?.runs || []
      lines.push(`\n二、自动评审任务（共 ${runs.length} 个）：`)
      if (!runs.length) {
        lines.push('  （暂无）')
      } else {
        for (const r of runs.slice(0, 15)) {
          lines.push(
            `  - [${r.id}] ${r.title || r.sourceTitle}｜用例 ${r.caseCount} 条｜已写脚本 ${r.generatedCount}｜已执行 ${r.executedCount}（通过 ${r.passedCount} / 失败 ${r.failedCount}，通过率 ${r.passRate ?? 0}%）｜网址：${r.baseUrl || '未填'}`,
          )
        }
      }
      return { text: lines.join('\n') }
    },
  })), 'dumate-workbench: list status tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: workbenchToolNames[1],
    description: 'Test target web URL reachability and optional login credentials using real headless Chromium before running auto-review.',
    parameters: {
      baseUrl: { type: 'string', required: true, description: 'Target project URL, e.g. http://localhost:8080' },
      loginPath: { type: 'string', description: 'Optional login page path, default /login' },
      runId: { type: 'string', description: 'Optional auto-review run ID to reuse saved local test credentials' },
    },
    output: textOutput,
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      const res = await autoReview.testTargetConnection({
        id: args.runId || undefined,
        baseUrl: args.baseUrl,
        loginPath: args.loginPath || '/login',
      })
      return {
        text: `${res.ok ? '✅ 连通正常' : '❌ 连通失败'}：${res.message || ''}${res.latencyMs ? `（耗时 ${res.latencyMs}ms）` : ''}`,
      }
    },
  })), 'dumate-workbench: test target connection tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: workbenchToolNames[2],
    description: 'Start Playwright code generation and independent self-review for an auto-review run. By default targets ungenerated and needs_manual cases.',
    parameters: {
      runId: { type: 'string', required: true, description: 'Auto-review run ID from dumate_list_workbench_status' },
      caseIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional list of case IDs. If omitted, automatically selects ungenerated and needs_manual cases.',
      },
    },
    output: textOutput,
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      const detail = await autoReview.getRunDetail(args.runId)
      const allCases = detail?.casesData?.cases || []
      const scripts = detail?.scriptsData?.scripts || {}
      let ids = Array.isArray(args.caseIds) && args.caseIds.length > 0 ? args.caseIds : []
      if (!ids.length) {
        ids = allCases
          .filter(c => !scripts[c.id] || scripts[c.id]?.reviewStatus === 'needs_manual')
          .map(c => c.id)
      }
      if (!ids.length) {
        return { text: `评审任务 ${args.runId} 的全部 ${allCases.length} 条用例均已完成脚本生成与自检，无需重复生成。` }
      }
      await autoReview.startGenerateCode(args.runId, ids)
      return { text: `已启动自动评审任务 ${args.runId} 的代码生成与独立自检，共 ${ids.length} 条用例（${ids.slice(0, 8).join(', ')}${ids.length > 8 ? '…' : ''}）。` }
    },
  })), 'dumate-workbench: start auto-review codegen tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: workbenchToolNames[3],
    description: 'Start real Chromium execution for an auto-review run. By default runs incrementally (only unrun + failed cases, preserving previously passed cases).',
    parameters: {
      runId: { type: 'string', required: true, description: 'Auto-review run ID' },
      baseUrl: { type: 'string', description: 'Optional target URL override' },
      caseIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional case IDs to run. If omitted, automatically runs only unrun and failed cases.',
      },
      headed: { type: 'boolean', description: 'Set true for 4-screen live visible browser execution' },
    },
    output: textOutput,
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      const detail = await autoReview.getRunDetail(args.runId)
      const scripts = detail?.scriptsData?.scripts || {}
      const generatedIds = (detail?.casesData?.cases || []).filter(c => Boolean(scripts[c.id])).map(c => c.id)
      const resById = Object.fromEntries((detail?.results?.cases || []).map(r => [r.case_id, r]))
      let ids = Array.isArray(args.caseIds) && args.caseIds.length > 0 ? args.caseIds : []
      if (!ids.length) {
        ids = generatedIds.filter(id => resById[id]?.outcome !== 'passed')
      }
      if (!ids.length) {
        return { text: `评审任务 ${args.runId} 的全部可执行用例（${generatedIds.length} 条）均已通过，无需重跑。` }
      }
      await autoReview.startExecute(args.runId, {
        caseIds: ids,
        baseUrl: args.baseUrl || detail?.run?.baseUrl || '',
        headed: Boolean(args.headed),
        recordVideo: true,
        screenshots: true,
      })
      return { text: `已启动增量真机执行（任务 ${args.runId}），本次执行 ${ids.length} 条（${ids.slice(0, 8).join(', ')}${ids.length > 8 ? '…' : ''}），历史已通过用例结果将自动保留。` }
    },
  })), 'dumate-workbench: start auto-review execute tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: workbenchToolNames[4],
    description: 'Fetch the detailed auto-review report summary, failed cases with exact error messages, and any DeepSeek Harness diagnoses for a run.',
    parameters: {
      runId: { type: 'string', required: true, description: 'Auto-review run ID' },
    },
    output: textOutput,
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      const detail = await autoReview.getRunDetail(args.runId)
      const run = detail?.run
      const summary = detail?.results?.summary || {}
      const cases = detail?.results?.cases || []
      const failed = cases.filter(c => c.outcome === 'failed' || c.outcome === 'error')
      const lines = [
        `【自动评审报告摘要】${run?.title || args.runId}`,
        `目标网址：${run?.baseUrl || '-'}｜总执行：${summary.total ?? cases.length}｜通过：${summary.passed ?? 0}｜失败：${summary.failed ?? 0}｜通过率：${summary.pass_rate ?? 0}%`,
      ]
      if (!failed.length) {
        lines.push('\n✅ 当前无失败用例。')
      } else {
        lines.push(`\n❌ 失败用例明细（共 ${failed.length} 条）：`)
        for (const f of failed.slice(0, 15)) {
          lines.push(`- [${f.case_id}] (${f.module || '默认'}) ${f.title}`)
          if (f.error) lines.push(`  报错：${String(f.error).replace(/\s+/g, ' ').slice(0, 260)}`)
          if (f.harnessDiagnosis?.summary) {
            lines.push(`  Harness 诊断（${f.harnessDiagnosis.verdictLabel}）：${f.harnessDiagnosis.summary}`)
          }
        }
      }
      return { text: lines.join('\n') }
    },
  })), 'dumate-workbench: get auto-review report tool')
}
