import test from 'node:test'
import assert from 'node:assert/strict'
import { initialPosition, pdfPosition, pdfScrollTop, scrollFraction, toggleBookmark, pendingProgress } from './progress.ts'

test('a task jump starts at the requested page, not the saved fraction', () => {
  const saved = { page: 4, offset: 0.6 }
  assert.deepEqual(initialPosition(5, saved), saved)
  assert.deepEqual(initialPosition(5, saved, 4), { page: 4, offset: 0 })
  assert.deepEqual(initialPosition(5, saved, 12), { page: 5, offset: 0 })
  assert.deepEqual(initialPosition(3, saved), { page: 3, offset: 0 })
  assert.deepEqual(initialPosition(5, undefined), { page: 1, offset: 0 })
})

test('mixed-size PDF pages keep their relative position as earlier pages render', () => {
  const top = (page: number) => [0, 600, 1000, 1800][page - 1]
  const position = pdfPosition(700, 3, top)
  assert.deepEqual(position, { page: 2, offset: 0.25 })
  assert.equal(pdfScrollTop(position, page => [0, 300, 500, 900][page - 1]), 350)
  assert.deepEqual(pdfPosition(1000, 3, top), { page: 3, offset: 0 })
  assert.deepEqual(pdfPosition(-10, 3, top), { page: 1, offset: 0 })
})

test('text and Word progress uses the scrollable range, ignoring overscroll', () => {
  assert.equal(scrollFraction(350, 1400), 0.25)
  assert.equal(scrollFraction(0, 0), 0)
  assert.equal(scrollFraction(1510, 1400), 1)
  assert.equal(scrollFraction(-10, 1400), 0)
})

test('bookmarks toggle in page order without changing the store array', () => {
  const saved = [2, 12]
  assert.deepEqual(toggleBookmark(saved, 7), [2, 7, 12])
  assert.deepEqual(toggleBookmark(saved, 2), [12])
  assert.deepEqual(saved, [2, 12])
})

test('scroll bursts coalesce, closing flushes once, and unchanged positions are skipped', () => {
  const writes: unknown[] = []
  const start = { page: 1, offset: 0 }
  const last = { page: 3, offset: 0.25 }
  const progress = pendingProgress(start, value => writes.push(value))
  progress.update({ page: 2, offset: 0.4 })
  progress.update(last)
  assert.deepEqual(writes, [])
  progress.flush()
  progress.update({ ...last })
  progress.flush()
  assert.deepEqual(writes, [last])
})
