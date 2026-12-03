import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildAuthoringProgress } from './workflow.mjs'

const base = { authoringMode: 'review-scope', running: true }
const coverage = [
  { state: 'analyzed', paths: 2, reviewState: 'complete' },
  { state: 'analyzed', paths: 1 },
  { state: 'needs_input', paths: 0, reviewState: 'skipped' },
  { state: 'deferred', paths: 0 },
]

test('overall progress counts analyzed groups, including groups requiring more input', () => {
  assert.deepEqual(
    buildAuthoringProgress({ ...base, stage: 'analyzing_project' }, null, coverage),
    { phase: 'analysis', state: 'running', current: null, total: 3, completed: 3, startedAt: null },
  )
  assert.deepEqual(
    buildAuthoringProgress({ ...base, stage: 'reviewing_project' }, null, coverage),
    { phase: 'analysisReview', state: 'running', current: null, total: 2, completed: 1, startedAt: null },
  )
})

test('batch review retains the overall generation phase and original start time', () => {
  const time = '2026-11-20T15:25:01Z'
  const later = '2026-11-20T15:25:15Z'
  const events = [
    { stage: 'generating_cases', time },
    { stage: 'reviewing_cases', time: later },
  ]
  const cases = { stage: 'reviewing_cases', time: later, events, batches: { current: 2, total: 4, completed: 1 } }
  assert.deepEqual(
    buildAuthoringProgress({ ...base, stage: 'complete' }, cases, coverage),
    { phase: 'generation', state: 'running', current: 2, total: 4, completed: 1, startedAt: time },
  )
})

test('analysis awaits a scope confirmation, and failed generation retains completed batches', () => {
  assert.deepEqual(
    buildAuthoringProgress({ ...base, running: false, stage: 'complete' }, null, coverage),
    { phase: 'scope', state: 'waiting', current: null, total: null, completed: 0, startedAt: null },
  )
  const failure = { stage: 'cases_failed', batches: { current: 3, total: 4, completed: 2 } }
  assert.deepEqual(
    buildAuthoringProgress({ ...base, running: false, stage: 'complete' }, failure, coverage),
    { phase: 'generation', state: 'failed', current: 3, total: 4, completed: 2, startedAt: null },
  )
})

test('the page directory waits for an explicit page selection', () => {
  const time = '2026-11-21T04:30:00Z'
  const state = { ...base, running: false, stage: 'awaiting_pages', pageSelection: true, time }
  assert.deepEqual(buildAuthoringProgress(state, null),
    { phase: 'pageSelection', state: 'waiting', current: null, total: null, completed: 0, startedAt: time })
})

test('partial generation reports saved batches and permits retaining the results', () => {
  const time = '2026-11-21T04:43:19Z'
  const partial = { stage: 'cases_partial', time, batches: { current: 5, total: 5, completed: 4 } }
  assert.deepEqual(buildAuthoringProgress({ ...base, running: false, stage: 'complete' }, partial),
    { phase: 'complete', state: 'partial', current: 5, total: 5, completed: 4, startedAt: time })
})
