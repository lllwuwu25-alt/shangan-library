import { dayNameFromIso } from '../../lib/date.ts'
import type { Task } from '../../types.ts'

export const MAX_PLAN_TASKS = 42
export const MAX_PLAN_MESSAGE = 2000
export type DraftTask = Pick<Task, 'title' | 'date' | 'subject' | 'slot' | 'minutes'>
export type PlanContext = { today: string; currentWeekStart: string; nextWeekEnd: string; subjects: string[]; slots: string[] }
export type PlanMessage = { role: 'user' | 'assistant'; content: string; shared?: boolean }
export type ScheduleChange = { before: Task; after: Task }
export type PlanReply = { reply: string; tasks?: DraftTask[]; changes?: ScheduleChange[] }
export const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

export function parsePlanReply(text: string, context?: PlanContext, shared: Task[] = []): PlanReply {
  const invalid = () => new Error('AI 未返回可用的计划回复，请重试。原草稿未更改。')
  if (text.length > 60000) throw invalid()
  let value: unknown
  try { value = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')) } catch { throw invalid() }
  if (!isRecord(value) || typeof value.reply !== 'string' || !value.reply.trim() || value.reply.length > 6000) throw invalid()
  const result: PlanReply = { reply: value.reply.trim() }
  if (value.changes !== undefined) {
    if (!context || !Array.isArray(value.changes) || value.changes.length > MAX_PLAN_TASKS || !shared.length) throw invalid()
    const allowed = shareableTasks(shared, context)
    const changes = value.changes.map((entry: unknown) => {
      if (!isRecord(entry) || Object.keys(entry).some(key => !['id', 'date', 'slot', 'minutes'].includes(key))) throw invalid()
      const { id, date, slot, minutes } = entry
      const before = allowed.find(task => task.id === id)
      if (!before || typeof date !== 'string' || typeof slot !== 'string' || typeof minutes !== 'number') throw invalid()
      return { before, after: { ...before, date, day: dayNameFromIso(date), slot, minutes } }
    })
    result.changes = prepareScheduleChanges(changes, context, allowed)
  }
  if (value.tasks === undefined) return result
  result.tasks = parseDraftTasks(value.tasks)
  return result
}

export function parseDraftTasks(entries: unknown) {
  const invalid = () => new Error('计划草稿格式不正确。原草稿未更改。')
  if (!Array.isArray(entries) || entries.length > MAX_PLAN_TASKS) throw invalid()
  return entries.map((entry: unknown): DraftTask => {
    if (!isRecord(entry)) throw invalid()
    const { title, date, subject, slot, minutes } = entry
    if (typeof title !== 'string' || title.length > 300 || typeof date !== 'string' || date.length > 20 || typeof subject !== 'string' || subject.length > 200 || typeof slot !== 'string' || slot.length > 200 || typeof minutes !== 'number' || !Number.isFinite(minutes)) throw invalid()
    return { title: title.trim(), date: date.trim(), subject: subject.trim(), slot: slot.trim(), minutes }
  })
}

export function validateDraftTask(task: DraftTask, context: PlanContext): string | null {
  if (!task.title.trim() || task.title.trim().length > 120) return '任务名称须为 1–120 字。'
  const time = new Date(`${task.date}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(task.date) || !Number.isFinite(time.getTime()) || time.toISOString().slice(0, 10) !== task.date || task.date < context.currentWeekStart || task.date > context.nextWeekEnd) return '请选择本周或下周的有效日期。'
  if (!context.subjects.includes(task.subject)) return '请选择已配置的科目。'
  if (!context.slots.includes(task.slot)) return '请选择已配置的时段。'
  if (!Number.isInteger(task.minutes) || task.minutes < 1 || task.minutes > 720) return '预计时长须为 1–720 的整数分钟。'
  return null
}

const signature = (task: DraftTask) => JSON.stringify([task.date, task.subject, task.slot, task.title.trim().replace(/\s+/g, ' ').toLowerCase()])

export function isScheduleTask(value: unknown): value is Task {
  if (!isRecord(value)) return false
  const { id, status, title, subject, date, day, slot, minutes } = value
  return status === 'todo' && typeof id === 'string' && !!id.trim() && id.length <= 128
    && typeof title === 'string' && title.length <= 120 && !!title.trim()
    && typeof subject === 'string' && !!subject.trim() && subject.length <= 200
    && typeof slot === 'string' && !!slot.trim() && slot.length <= 200
    && typeof minutes === 'number' && Number.isInteger(minutes) && minutes >= 1 && minutes <= 720
    && typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && !!day && dayNameFromIso(date) === day
    && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date
}

export function shareableTasks(tasks: Task[], context: PlanContext): Task[] {
  const counts = new Map<string, number>()
  for (const task of tasks) counts.set(task.id, (counts.get(task.id) ?? 0) + 1)
  return tasks.filter(task => counts.get(task.id) === 1 && isScheduleTask(task) && !validateDraftTask(task, context))
    .slice(0, MAX_PLAN_TASKS)
    .map(({ id, title, subject, date, day, slot, minutes, status }) => ({ id, title, subject, date, day, slot, minutes, status }))
}

export function isScheduleChange(value: unknown): value is ScheduleChange {
  if (!isRecord(value)) return false
  const { before, after } = value
  return isScheduleTask(before) && isScheduleTask(after)
    && before.id === after.id && before.subject === after.subject && before.title === after.title
    && (before.date !== after.date || before.slot !== after.slot || before.minutes !== after.minutes)
}

// Use the same checks for a provider proposal, an approval and its inverse.
export function prepareScheduleChanges(changes: ScheduleChange[], context: PlanContext, existing: Task[]) {
  if (changes.length > MAX_PLAN_TASKS) throw new Error('调整项过多，请分批处理。')
  const ids = new Set<string>()
  const targets = new Set<string>()
  for (const change of changes) {
    if (!isScheduleChange(change)) throw new Error('调整内容无效或与原安排相同，请重新生成。')
    const { before, after } = change
    const issue = validateDraftTask(before, context) || validateDraftTask(after, context)
    if (issue) throw new Error(issue)
    const matches = existing.filter(task => task.id === before.id)
    const current = matches[0]
    if (matches.length !== 1 || current.status !== 'todo' || current.title !== before.title || current.subject !== before.subject ||
      current.date !== before.date || current.day !== before.day || current.slot !== before.slot || current.minutes !== before.minutes) {
      throw new Error('任务已变更或不存在，未调整计划。请重新生成。')
    }
    const key = signature(after)
    if (ids.has(before.id) || targets.has(key) || existing.some(task => task.id !== before.id && signature(task) === key)) {
      throw new Error('调整会产生重复任务，请检查计划。')
    }
    ids.add(before.id)
    targets.add(key)
  }
  return changes
}

export function preparePlanTasks(draft: DraftTask[], context: PlanContext, existing: Task[]) {
  if (!draft.length || draft.length > MAX_PLAN_TASKS) throw new Error('请选择 1–42 项任务。')
  const seen = new Set(existing.map(signature))
  const tasks: Omit<Task, 'id'>[] = []
  for (const [index, task] of draft.entries()) {
    const error = validateDraftTask(task, context)
    if (error) throw new Error(`第 ${index + 1} 项：${error}`)
    const key = signature(task)
    if (seen.has(key)) continue
    seen.add(key)
    tasks.push({ title: task.title.trim(), date: task.date, subject: task.subject, slot: task.slot, minutes: task.minutes, day: dayNameFromIso(task.date), status: 'todo' })
  }
  return { tasks, omitted: draft.length - tasks.length }
}
