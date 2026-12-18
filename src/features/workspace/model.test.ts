import test from 'node:test'
import assert from 'node:assert/strict'
import type { Task } from '../../types.ts'
import { applySchedule, normalizeLinks, normalizeReading } from './model.ts'

const before: Task = { id: '1', date: '2026-12-17', day: '周四', slot: '上午', title: '阅读', subject: '英语', status: 'todo', minutes: 30 }
const after = { ...before, date: '2026-12-18', minutes: 45 }
const change = { before, after }

test('rescheduling keeps live notes, links and ID, derives day and can reverse', () => {
  const live = { ...before, notes: '笔记', links: [{ nodeId: 'n', page: 3 }] }
  const result = applySchedule([live], [change])
  assert.deepEqual(result, [{ ...live, date: after.date, day: '周五', minutes: 45 }])
  assert.deepEqual(applySchedule(result, [{ before: after, after: before }]), [live])
})

test('stale, duplicated, non-todo and missing changes reject the whole batch', () => {
  const other = { ...before, id: '2' }
  for (const invalid of [{ ...before, status: 'done' } as Task, { ...before, title: '修改' }, other]) {
    assert.throws(() => applySchedule([invalid], [change]))
  }
  assert.throws(() => applySchedule([before], [change, change]))
  assert.throws(() => applySchedule([before], [{ before, after: { ...after, status: 'done' } }]))
  assert.throws(() => applySchedule([before], [change, { before: other, after: other }]))
  assert.equal(before.date, '2026-12-17')
})

test('old backups and malformed records keep valid links and progress only', () => {
  assert.deepEqual(normalizeLinks(undefined), [])
  assert.deepEqual(normalizeLinks([null, { nodeId: 'a' }, { nodeId: 'a' }, { nodeId: 'a', page: 2 }, { nodeId: 'b', page: -1 }]),
    [{ nodeId: 'a' }, { nodeId: 'a', page: 2 }, { nodeId: 'b' }])
  assert.deepEqual(normalizeReading({ f: { page: 2, offset: 0.5, bookmarks: [2, -2, 2, 'x', 3] }, b: null }),
    { f: { page: 2, offset: 0.5, bookmarks: [2, 3] } })
})
