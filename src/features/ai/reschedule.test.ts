import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Task } from '../../types.ts'
import { generatePlanReply } from './client.ts'
import { defaultAIConfig } from './config.ts'
import { MAX_PLAN_TASKS, parsePlanReply, prepareScheduleChanges, shareableTasks, type PlanContext } from './planDraft.ts'
import { parseSession, serializeSession } from './planSession.ts'

const context: PlanContext = { today: '2026-11-16', currentWeekStart: '2026-11-16', nextWeekEnd: '2026-11-29', subjects: ['数学'], slots: ['上午', '晚上'] }
const before: Task = { id: 'existing', title: '极限练习', subject: '数学', date: context.today, day: '周一', slot: '上午', minutes: 30, status: 'todo' }
const move = { id: before.id, date: '2026-11-25', slot: '晚上', minutes: 45 }
const after: Task = { ...before, ...move, day: '周三' }
const change = { before, after }
const response = (...changes: unknown[]) => JSON.stringify({ reply: '调整建议', changes })

test('sharing is per request, limited to eligible todos and six fields, never implicit in context or history', async () => {
  const config = { ...defaultAIConfig, enabled: true }
  const tasks = [{ ...before, notes: 'private' }, { ...before, id: 'done', status: 'done' as const },
    { ...before, id: 'old', date: '2026-11-15' }, { ...before, id: 'later', date: '2026-11-30' },
    { ...before, id: 'large', title: 'a'.repeat(500) }]
  assert.deepEqual(shareableTasks(tasks, context), [before])
  assert.equal(shareableTasks(Array.from({ length: 100 }, (_, i) => ({ ...before, id: String(i) })), context).length, MAX_PLAN_TASKS)
  const history = [{ role: 'assistant' as const, content: before.title, shared: true }, { role: 'user' as const, content: '改到晚上' }]
  const payloads: string[] = []
  const transport = async (_url: string, body: unknown) => {
    payloads.push(JSON.stringify(body))
    return { choices: [{ message: { content: response(move) } }] }
  }
  const extra = { ...context, tasks }
  await assert.rejects(generatePlanReply(config, extra, history, [], undefined, transport))
  assert.ok(!payloads[0].includes(before.title))
  const result = await generatePlanReply(config, extra, history, [], undefined, transport, tasks)
  assert.deepEqual(result.changes, [change])
  const system = JSON.parse(payloads[1]).messages[0].content
  assert.deepEqual(JSON.parse(system.split('\n').at(-1)).existingTasks, [{ id: before.id, title: before.title, subject: before.subject, date: before.date, slot: before.slot, minutes: before.minutes }])
  assert.ok(!payloads[1].includes('private'))
})

test('only explicit, unique, valid schedule proposals for shared IDs are accepted', () => {
  const parse = (...changes: unknown[]) => parsePlanReply(response(...changes), context, [before])
  assert.deepEqual(parse(move).changes, [change])
  assert.throws(() => parse(move, move))
  assert.throws(() => parse({ id: before.id, date: before.date, slot: before.slot, minutes: before.minutes }))
  for (const patch of [{ id: 'unknown' }, { date: '2026-11-31' }, { date: '2026-11-15' }, { slot: '凌晨' }, { minutes: 0 }, { minutes: 1.2 }, { minutes: 721 }, { title: '换名' }, { subject: '英语' }, { status: 'done' }, { delete: true }, { focusMinutes: 60 }, { day: '周一' }]) {
    assert.throws(() => parse({ ...move, ...patch }))
  }
  assert.throws(() => parsePlanReply(response(move), context, [{ ...before, status: 'done' }]))
})

test('approval and undo reject stale snapshots, duplicate targets and changes to identity or completion', () => {
  const reverse = { before: after, after: before }
  assert.deepEqual(prepareScheduleChanges([change], context, [before]), [change])
  assert.deepEqual(prepareScheduleChanges([reverse], context, [after]), [reverse])
  for (const patch of [{ title: '已修改' }, { subject: '英语' }, { status: 'done' as const }, { slot: '下午' }, { minutes: 33 }, { date: '2026-11-20' }, { id: 'removed' }]) {
    assert.throws(() => prepareScheduleChanges([change], context, [{ ...before, ...patch }]))
    assert.throws(() => prepareScheduleChanges([reverse], context, [{ ...after, ...patch }]))
    if (!('minutes' in patch)) assert.throws(() => prepareScheduleChanges([{ before, after: { ...after, ...patch } }], context, [before]))
  }
  assert.throws(() => prepareScheduleChanges([change], context, [before, { ...after, title: ' 极限练习 ', id: 'other', minutes: 1 }]))
  assert.throws(() => prepareScheduleChanges([change, change], context, [before]))
  assert.throws(() => prepareScheduleChanges([change], { ...context, slots: ['上午'] }, [before]))
})

test('local session restores chat and pending work, not consent, requests, credentials or another provider', () => {
  const draft = { title: '练习', subject: '数学', date: before.date, slot: '上午', minutes: 20 }
  const session = { messages: [{ role: 'assistant' as const, content: '建议', shared: true }], draft: [draft], changes: [change], undo: [], input: '未发送' }
  const extra = { ...session, apiKey: 'secret', pending: 'secret', sharing: true }
  const raw = serializeSession('service', extra)
  assert.ok(!raw.includes('secret') && !raw.includes('sharing'))
  assert.deepEqual(parseSession(raw, 'service'), session)
  const empty = { messages: [], draft: [], changes: [], undo: [], input: '' }
  assert.deepEqual(parseSession(raw, 'other'), empty)
  for (const bad of ['{', raw.replace('"assistant"', '"system"'), raw.replace('"todo"', '"done"'), raw.replace('"minutes":45', '"minutes":-1')]) {
    assert.deepEqual(parseSession(bad, 'service'), empty)
  }
})
