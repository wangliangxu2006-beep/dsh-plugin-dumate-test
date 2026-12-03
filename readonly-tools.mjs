import { importDshPackage, resolveWorkspaceRoot } from './dsh-resolve.mjs'
import { listSource, readSource } from './source.mjs'
import { readSessionRun } from './session-runs.mjs'
import { listCases, createProposal, validateProposal as checkProposal, planDigest } from './case-proposals.mjs'

export const sourceTools = ['list_test_source', 'read_test_source',
  'list_test_cases', 'propose_case_change', 'validate_proposal']

const project = resolveWorkspaceRoot()
const { defineTool } = await importDshPackage('@deepseek-ai/dsh-tools')

const output = {
  schema: { type: 'object', additionalProperties: false, properties: {
    text: { type: 'string', required: true },
  } },
  render: (_args, value) => [{ type: 'text', text: value.text }],
}

async function source(exec) {
  exec.signal.throwIfAborted()
  const run = await readSessionRun(project, exec.agent?.session?.id)
  if (!run) throw new Error('请从测试工作台准备测试对话，以确认可读取的项目。')
  return run.sourcePath
}

export function apply(ctx) {
  const when = async ({ agent }) => Boolean(await readSessionRun(project, agent?.session?.id))
  ctx.effect(() => ctx.tools.register(defineTool({
    name: sourceTools[0],
    description: 'List readable source paths within the selected test project. Use a keyword like login to narrow results.',
    parameters: { contains: { type: 'string', description: 'Optional path keyword. Case insensitive.' } },
    output,
    async execute(args, exec) {
      return { text: (await listSource(await source(exec), args.contains || '')).join('\n') || '未找到匹配的可读源码。' }
    },
  }), { when }), 'dumate: list approved source')
  ctx.effect(() => ctx.tools.register(defineTool({
    name: sourceTools[1],
    description: 'Read line-numbered source text using a relative path from list_test_source.',
    parameters: {
      file: { type: 'string', required: true, description: 'Relative source file path.' },
      start: { type: 'integer', description: 'First line to read (default 1).' },
      count: { type: 'integer', description: 'Maximum lines to read (1–200, default 120).' },
    },
    output,
    async execute(args, exec) {
      return { text: await readSource(await source(exec), args.file, args.start, args.count) }
    },
  }), { when }), 'dumate: read approved source')

  async function currentRun(exec) {
    exec.signal.throwIfAborted()
    const run = await readSessionRun(project, exec.agent?.session?.id)
    if (!run) throw new Error('请从测试工作台准备测试对话，以确认可读取的项目。')
    return run
  }

  ctx.effect(() => ctx.tools.register(defineTool({
    name: sourceTools[2],
    description: 'List the current task test cases so you can propose targeted changes. Returns id, title, steps and status.',
    parameters: {},
    output,
    async execute(_args, exec) {
      const cases = await listCases(await currentRun(exec))
      if (!cases.length) return { text: '当前任务还没有测试用例。' }
      return { text: cases.map(item => [item.id + ' ' + item.title,
        '状态：' + item.status,
        '步骤：' + item.steps.map(step => typeof step === 'string' ? step : step.op).join(' → ')].join('\n')).join('\n\n') }
    },
  }), { when }), 'dumate: list current test cases')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: sourceTools[3],
    description: 'Propose a change to the current test cases (add/update/delete). Only creates a pending proposal for human review; never edits the official test plan.',
    parameters: {
      action: { type: 'string', enum: ['add', 'update', 'delete'], required: true },
      caseId: { type: 'string', required: true, description: 'Target case id, e.g. TC-001. For add, the new unique id.' },
      case: { type: 'object', additionalProperties: true,
        description: 'Full case object, required for add/update (steps as op objects with CSS selectors).' },
      reason: { type: 'string', required: true, description: 'Why this change is needed.' },
    },
    output,
    async execute(args, exec) {
      const run = await currentRun(exec)
      const digest = await planDigest(run)
      const result = await createProposal(run, args, digest)
      if (!result.ok) return { text: '提案未通过校验：' + result.errors.join(' ') }
      const errors = checkProposal(result.record)
      return { text: errors.length
        ? '提案已保存但存在警示：' + errors.join(' ')
        : '提案 ' + result.proposalId + ' 已保存，等待人工审查。未改动正式用例。' }
    },
  }), { when }), 'dumate: propose test case change')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: sourceTools[4],
    description: 'Validate a test case change proposal. Checks op whitelist, parameters, credential references and path boundaries.',
    parameters: { proposalId: { type: 'string', required: true } },
    output,
    async execute(args, exec) {
      const run = await currentRun(exec)
      const proposal = await (await import('./case-proposals.mjs')).getProposal(run, args.proposalId)
      if (!proposal) return { text: '找不到该提案。' }
      const errors = checkProposal(proposal)
      return { text: errors.length ? '校验未通过：' + errors.join(' ') : '校验通过，提案可在人工审查后采纳。' }
    },
  }), { when }), 'dumate: validate case proposal')
}
