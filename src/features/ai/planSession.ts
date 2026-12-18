import { isRecord, isScheduleChange, MAX_PLAN_MESSAGE, MAX_PLAN_TASKS, parseDraftTasks, type DraftTask, type PlanMessage, type ScheduleChange } from './planDraft.ts'

export const PLAN_SESSION_KEY = 'shangan-library-ai-plan-v1'
export type PlanSession = {
  messages: PlanMessage[]
  draft: DraftTask[]
  changes: ScheduleChange[]
  undo: ScheduleChange[]
  input: string
}

export function emptySession(): PlanSession {
  return { messages: [], draft: [], changes: [], undo: [], input: '' }
}

export function serializeSession(service: string, { messages, draft, changes, undo, input }: PlanSession) {
  return JSON.stringify({ service, messages, draft, changes, undo, input })
}

function parseChanges(value: unknown): ScheduleChange[] {
  if (!Array.isArray(value) || value.length > MAX_PLAN_TASKS || !value.every(isScheduleChange)
    || new Set(value.map(change => change.before.id)).size !== value.length) throw new Error('调整记录无效。')
  return value
}

export function parseSession(raw: string | null, service: string): PlanSession {
  if (!raw || raw.length > 1000000) return emptySession()
  try {
    const data: unknown = JSON.parse(raw)
    if (!isRecord(data) || data.service !== service || typeof data.input !== 'string' || data.input.length > MAX_PLAN_MESSAGE ||
      !Array.isArray(data.messages) || data.messages.length > 20) return emptySession()
    const messages = data.messages.map((message: unknown): PlanMessage => {
      if (!isRecord(message)) throw new Error('对话格式错误。')
      const { role, content, shared } = message
      if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string' ||
        content.length > (role === 'user' ? MAX_PLAN_MESSAGE : 6000) || (shared !== undefined && typeof shared !== 'boolean')) throw new Error('对话格式错误。')
      return shared ? { role, content, shared } : { role, content }
    })
    return { messages, draft: parseDraftTasks(data.draft), changes: parseChanges(data.changes), undo: parseChanges(data.undo), input: data.input }
  } catch { return emptySession() }
}
