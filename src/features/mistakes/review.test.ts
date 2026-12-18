import assert from 'node:assert/strict'
import test from 'node:test'
import type { Mistake } from '../../types.ts'
import { analysisMessages, dueMistakes, reviewPatch } from './review.ts'

const item: Mistake = {
  id: 'm', subject: '数学', question: '2 + 3', answer: '5', note: '私密备注', importance: '红',
  createdAt: '2026-12-01', status: '待复习', taskId: 'private-task',
  attachments: [{ id: 'f', name: 'private.png', size: 1, type: 'image/png' }],
}

test('due queue includes pending legacy items and scheduled refreshers, oldest due first', () => {
  const today = '2026-12-17'
  const mastered = { ...item, status: '已掌握' as const }
  const items = [
    { ...item, id: 'later', nextReviewDate: '2026-12-18' },
    { ...mastered, id: 'today', nextReviewDate: today },
    { ...mastered, id: 'manual' },
    { ...item, id: 'overdue', nextReviewDate: '2026-12-10' },
    item,
  ]
  const original = [...items]
  assert.deepEqual(dueMistakes(items, today).map(m => m.id), ['overdue', 'today', 'm'])
  assert.deepEqual(items, original)
  assert.deepEqual(dueMistakes([], today), [])
})

test('ratings schedule local calendar days across a year boundary independently of importance', () => {
  const now = new Date(2026, 11, 31, 0, 5)
  for (const [rating, days, status] of [['不会', 1, '待复习'], ['模糊', 3, '待复习'], ['熟练', 7, '已掌握']] as const) {
    const nextReviewDate = '2027-01-0' + days
    const expected = { status, nextReviewDate, reviews: [{ at: now.toISOString(), rating, attempt: '4', nextReviewDate }] }
    for (const importance of ['红', '黄', '绿'] as const) {
      assert.deepEqual(reviewPatch({ ...item, importance }, rating, ' 4 ', now), expected)
    }
  }
})

test('a new attempt appends history without mutating the previous review or accepting empty input', () => {
  const first = { ...item, ...reviewPatch(item, '熟练', '5', new Date(2026, 11, 10)) }
  assert.throws(() => reviewPatch(first, '不会', '  '))
  const next = reviewPatch(first, '不会', '忘了', new Date(2026, 11, 17))
  assert.equal(first.reviews.length, 1)
  assert.deepEqual(next.reviews.map(r => r.attempt), ['5', '忘了'])
  assert.equal(next.status, '待复习')
  assert.equal(next.nextReviewDate, '2026-12-18')
})

test('AI receives only question, answer and current attempt from the record', () => {
  const previous = { ...item, ...reviewPatch(item, '模糊', 'private attempt') }
  const messages = analysisMessages(previous, '4')
  assert.deepEqual(JSON.parse(messages[1].content), { question: item.question, answer: item.answer, attempt: '4' })
  assert.doesNotMatch(JSON.stringify(messages), /private|私密备注/)
})
