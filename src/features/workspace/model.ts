import { dayNameFromIso } from '../../lib/date.ts'
import type { MistakeReview, ReadingProgress, Task, TaskLink } from '../../types.ts'

export type ScheduleChange = { before: Task; after: Task }

export function applySchedule(tasks: Task[], changes: ScheduleChange[]) {
  const index = new Map(tasks.map(task => [task.id, task]))
  const patches = new Map<string, Task>()
  const stale = () => new Error('计划已变更，请重新生成调整建议。')
  for (const { before, after } of changes) {
    const live = index.get(before.id)
    const { date, slot, minutes } = after
    if (!live || patches.has(before.id) || live.status !== 'todo' || before.status !== 'todo' || after.status !== 'todo'
      || after.id !== before.id || after.title !== before.title || after.subject !== before.subject
      || live.date !== before.date || live.slot !== before.slot || live.minutes !== before.minutes
      || live.title !== before.title || live.subject !== before.subject) throw stale()
    if (!validDate(date) || !slot.trim() || !Number.isInteger(minutes) || minutes < 1 || minutes > 720) throw stale()
    patches.set(live.id, { ...live, date, day: dayNameFromIso(date), slot, minutes })
  }
  return tasks.map(task => patches.get(task.id) ?? task)
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const pageNumber = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0
export const validDate = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().startsWith(v)

export function normalizeLinks(value: unknown): TaskLink[] {
  const links = new Map<string, TaskLink>()
  if (Array.isArray(value)) for (const item of value) {
    if (!record(item) || typeof item.nodeId !== 'string' || !item.nodeId) continue
    const link = { nodeId: item.nodeId, ...(pageNumber(item.page) ? { page: item.page } : {}) }
    links.set(JSON.stringify(link), link)
  }
  return [...links.values()]
}

export function normalizeReading(value: unknown): Record<string, ReadingProgress> {
  const entries: [string, ReadingProgress][] = []
  if (record(value)) for (const [key, item] of Object.entries(value)) {
    if (!record(item) || !key) continue
    entries.push([key, {
      page: pageNumber(item.page) ? item.page : 1,
      offset: typeof item.offset === 'number' && Number.isFinite(item.offset) && item.offset >= 0 ? item.offset : 0,
      bookmarks: Array.isArray(item.bookmarks) ? [...new Set(item.bookmarks.filter(pageNumber))] : [],
    }])
  }
  return Object.fromEntries(entries)
}

export function normalizeReviews(value: unknown): MistakeReview[] {
  if (!Array.isArray(value)) return []
  return value.filter(item => record(item) && typeof item.at === 'string' && Number.isFinite(Date.parse(item.at))
    && typeof item.attempt === 'string' && validDate(item.nextReviewDate)
    && (item.rating === '不会' || item.rating === '模糊' || item.rating === '熟练'))
}
