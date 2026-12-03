import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'

// 用例修改提案的落盘层。只读会话里的 agentic 块只写 proposals/，绝不改正式 test-plan.json。
// 采纳动作由 host.mjs 的 reviewProposal 统一执行，保证人工审查闭环。

const CASE_ID = /^TC-[A-Z0-9-]{1,40}$/
const OPS = new Set(['goto', 'fill', 'click', 'expect_path', 'expect_visible', 'expect_text'])
const FIELDS = {
  goto: ['path'], fill: ['selector', 'value'], click: ['selector'],
  expect_path: ['path'], expect_visible: ['selector'], expect_text: ['selector', 'text'],
}
const CREDENTIALS = new Set(['username', 'password', 'wrong_password'])

function planPath(run) { return join(run.outputPath, 'cases', 'test-plan.json') }
function proposalDir(run) { return join(run.outputPath, 'cases', 'proposals') }
function proposalFile(run, id) { return join(proposalDir(run), id + '.json') }

export function validProposalId(id) { return typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id) }

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

async function atomicWrite(file, data) {
  await mkdir(join(file, '..'), { recursive: true })
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
    await rename(temporary, file)
  } finally {
    await import('node:fs/promises').then(fs => fs.unlink(temporary).catch(e => { if (e.code !== 'ENOENT') throw e }))
  }
}

export async function planDigest(run) {
  const content = await readFile(planPath(run), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  return content === null ? null : createHash('sha256').update(content).digest('hex')
}

export async function listCases(run) {
  const plan = await readJson(planPath(run))
  if (!plan || !Array.isArray(plan.cases)) return []
  return plan.cases.map(caseItem => ({
    id: caseItem.id, title: caseItem.title || '', requirement: caseItem.requirementIds || [],
    steps: caseItem.steps || [], assertions: caseItem.assertions || [], status: caseItem.status || 'draft',
  }))
}

// 校验一条提案用例：兼容自由格式（steps 为字符串）与可执行格式（steps 为 op 对象）。
export function validateCase(caseItem) {
  const errors = []
  if (!caseItem || typeof caseItem !== 'object') return ['用例必须是对象。']
  if (!CASE_ID.test(caseItem.id || '')) errors.push('用例编号格式无效。')
  if (typeof caseItem.title !== 'string' || !caseItem.title.trim()) errors.push('用例缺少标题。')
  const steps = caseItem.steps
  if (!Array.isArray(steps) || !steps.length) {
    errors.push('用例缺少操作步骤。')
  } else if (typeof steps[0] === 'object' && steps[0] !== null) {
    for (const step of steps) {
      const op = step?.op
      if (!OPS.has(op)) { errors.push('存在非法操作：' + String(op)); continue }
      const required = FIELDS[op]
      const keys = Object.keys(step).filter(key => key !== 'op')
      if (required.some(key => typeof step[key] !== 'string' || !step[key])) {
        errors.push(op + ' 缺少参数。')
      }
      if (required.length !== keys.length || keys.some(key => !required.includes(key))) {
        errors.push(op + ' 参数不匹配。')
      }
      if (op === 'fill' && !CREDENTIALS.has(step.value)) errors.push('fill 只能引用账号变量。')
      if ((op === 'goto' || op === 'expect_path') && !/^\/[a-zA-Z0-9/_-]*$/.test(step.path || '')) {
        errors.push('path 只能使用站内路径。')
      }
    }
    if (steps[0]?.op !== 'goto' || !String(steps.at(-1)?.op || '').startsWith('expect_')) {
      errors.push('步骤必须从导航开始并以断言结束。')
    }
  }
  return errors
}

export function validateProposal(proposal) {
  const errors = []
  if (!proposal || typeof proposal !== 'object') return ['提案无效。']
  if (!['add', 'update', 'delete'].includes(proposal.action)) errors.push('操作类型无效。')
  if (!CASE_ID.test(proposal.caseId || '')) errors.push('用例编号无效。')
  if (proposal.action === 'add' || proposal.action === 'update') {
    errors.push(...validateCase(proposal.case))
  }
  if (typeof proposal.reason !== 'string' || !proposal.reason.trim()) errors.push('缺少修改理由。')
  return errors
}

export async function createProposal(run, proposal, baseDigest) {
  const errors = validateProposal(proposal)
  if (errors.length) return { ok: false, errors }
  const id = randomUUID()
  const record = {
    id, action: proposal.action, caseId: proposal.caseId,
    case: proposal.case ?? null, reason: proposal.reason.trim(),
    baseDigest, status: 'pending', createdAt: new Date().toISOString(),
  }
  await atomicWrite(proposalFile(run, id), record)
  return { ok: true, proposalId: id, record }
}

export async function getProposal(run, id) {
  if (!validProposalId(id)) return null
  return readJson(proposalFile(run, id))
}

export async function listProposals(run) {
  const { readdir } = await import('node:fs/promises')
  const dir = proposalDir(run)
  let names = []
  try { names = (await readdir(dir)).filter(name => name.endsWith('.json')).sort() }
  catch (error) { if (error.code === 'ENOENT') return []; throw error }
  const records = await Promise.all(names.map(name => readJson(join(dir, name))))
  return records.filter(Boolean)
}

async function applyToPlan(plan, proposal) {
  const cases = Array.isArray(plan.cases) ? plan.cases.slice() : []
  const index = cases.findIndex(item => item.id === proposal.caseId)
  if (proposal.action === 'add') {
    if (index >= 0) throw new Error('用例编号已存在，无法新增。')
    cases.push(proposal.case)
  } else if (proposal.action === 'update') {
    if (index < 0) throw new Error('找不到要修改的用例。')
    cases[index] = proposal.case
  } else if (proposal.action === 'delete') {
    if (index < 0) throw new Error('找不到要删除的用例。')
    cases.splice(index, 1)
  }
  const reviews = (Array.isArray(plan.reviews) ? plan.reviews : [])
    .filter(item => proposal.action === 'delete' ? item.caseId !== proposal.caseId : true)
  return { ...plan, cases, reviews, executed: false }
}

export async function acceptProposal(run, id) {
  const proposal = await getProposal(run, id)
  if (!proposal) return { ok: false, error: '找不到该提案。' }
  if (proposal.status !== 'pending') return { ok: false, error: '该提案已处理。' }
  const errors = validateProposal(proposal)
  if (errors.length) return { ok: false, error: '提案内容无效：' + errors.join(' ') }
  const target = planPath(run)
  const plan = await readJson(target)
  if (!plan) return { ok: false, error: '当前任务还没有正式用例。' }
  const current = await planDigest(run)
  if (proposal.baseDigest && current !== proposal.baseDigest) {
    return { ok: false, error: '用例集自提案后已发生变化，请重新提出修改。' }
  }
  let updated
  try { updated = await applyToPlan(plan, proposal) }
  catch (error) { return { ok: false, error: error.message } }
  // 采纳前再跑一次结构校验，确保进入正式文件的用例合法。
  for (const caseItem of updated.cases) {
    const caseErrors = validateCase(caseItem)
    if (caseErrors.length) return { ok: false, error: '用例 ' + caseItem.id + ' 校验失败：' + caseErrors.join(' ') }
  }
  const temporary = target + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, JSON.stringify(updated, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
    await rename(temporary, target)
  } finally {
    await import('node:fs/promises').then(fs => fs.unlink(temporary).catch(e => { if (e.code !== 'ENOENT') throw e }))
  }
  proposal.status = 'accepted'
  proposal.acceptedAt = new Date().toISOString()
  await atomicWrite(proposalFile(run, id), proposal)
  return { ok: true, proposal, plan: updated }
}

export async function rejectProposal(run, id) {
  const proposal = await getProposal(run, id)
  if (!proposal) return { ok: false, error: '找不到该提案。' }
  if (proposal.status !== 'pending') return { ok: false, error: '该提案已处理。' }
  proposal.status = 'rejected'
  proposal.rejectedAt = new Date().toISOString()
  await atomicWrite(proposalFile(run, id), proposal)
  return { ok: true, proposal }
}
