import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stateHomeDirOf } from './model-store.mjs'

export const presetId = 'dumate-readonly'

function recordFile(project, id) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(id)) return null
  return join(stateHomeDirOf(project), 'workbench-sessions', id + '.json')
}

export async function readSessionRun(project, id) {
  const file = recordFile(project, id)
  if (!file) return null
  try { return JSON.parse(await readFile(file, 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

export async function saveSessionRun(project, record) {
  const file = recordFile(project, record.sessionId)
  if (!file) throw new Error('无效的测试会话编号。')
  await mkdir(join(stateHomeDirOf(project), 'workbench-sessions'), { recursive: true })
  const payload = JSON.stringify(record, null, 2) + '\n'
  await writeFile(file, payload, { flag: 'wx', encoding: 'utf8' })
  await writeFile(join(record.outputPath, 'run.json'), payload, 'utf8')
}

export function attachRunRecorder(ctx, project) {
  const active = new Map()
  const queues = new Map()
  const tracked = new Set(['turn/start', 'request/header', 'tool/call', 'tool/result', 'assistant/message', 'turn/end'])
  ctx.on('session/event', (session, event) => {
    if (!tracked.has(event.type)) return
    const key = session.id
    let chain = queues.get(key) ?? Promise.resolve()
    chain = chain.then(async () => {
      let run = active.get(key)
      if (run === undefined) {
        const record = await readSessionRun(project, key)
        if (!record) return
        run = { record, model: null, reply: '', turn: null }
        active.set(key, run)
      }
      const data = event.data
      const entry = { event: event.type, sequence: event.seq, time: event.time }
      if (event.type === 'turn/start') {
        run.turn = data.turn
        run.reply = ''
        entry.turn = run.turn
        if (run.model) entry.model = run.model
      } else if (event.type === 'request/header') {
        const { provider, model, reasoningEffort } = data.header.config
        run.model = { provider, model, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) }
        entry.model = run.model
      } else if (event.type === 'tool/call') {
        entry.tool = data.name
        entry.callId = data.callId
      } else if (event.type === 'tool/result') {
        if (event.surfaceOp !== 'append') return
        entry.callId = data.message.toolCallId
        entry.ok = data.message.isError !== true
      } else if (event.type === 'assistant/message') {
        if (data.message.content.some(part => part.type === 'tool-call')) return
        run.reply = data.message.content.filter(part => part.type === 'text').map(part => part.text).join('\n').trim()
      } else {
        entry.turn = data.turn
        entry.status = data.reason.kind
        if (run.model) entry.model = run.model
        if (entry.status === 'completed' && run.reply && Number.isSafeInteger(data.turn)) {
          await writeFile(join(run.record.outputPath, 'cases', '会话结果-' + data.turn + '.md'),
            run.reply + '\n', { flag: 'wx', encoding: 'utf8' }).catch(error => {
              if (error.code !== 'EEXIST') throw error
            })
        }
      }
      await appendFile(join(run.record.outputPath, 'logs', 'chat-events.jsonl'), JSON.stringify(entry) + '\n', 'utf8')
    }).catch(error => ctx.logger.error('[测试工作台日志]', error))
    queues.set(key, chain)
    void chain.finally(() => { if (queues.get(key) === chain) queues.delete(key) })
  }, { global: true })
}
