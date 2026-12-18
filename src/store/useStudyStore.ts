import { create } from 'zustand'
import { applySchedule, type ScheduleChange } from '../features/workspace/model'
import type { ReadingProgress } from '../types'
import { clearData, loadData, normalizeAppData, saveData } from '../lib/storage'
import { initialData } from '../data/initialData'
import { isoForCurrentWeekDay } from '../lib/date'
import { normalizeReviewData, type WeeklyReviewData, type WeeklyReport, type ReviewDecision } from '../features/weekly-review/model'
import type { AppData, Mistake, PomodoroSession, ResourceItem, Settings, Task, WeeklyPlanItem } from '../types'

const uid = (prefix: string) => {
  const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, '0')).join('')
  return `${prefix}-${id}`
}

type StudyStore = AppData & {
  replaceTaskSchedule: (changes: ScheduleChange[]) => void
  setReading: (fileId: string, patch: Partial<ReadingProgress>) => void
  updateWeeklyReview: (patch: Partial<Pick<WeeklyReviewData, 'enabled' | 'weekday'>>) => void
  decideWeeklyReview: (weekStart: string, action: ReviewDecision['action']) => void
  saveWeeklyReport: (report: WeeklyReport) => void
  deleteWeeklyReport: (id: string) => void
  addTask: (task: Omit<Task, 'id' | 'date'> & Partial<Pick<Task, 'date'>>) => void
  addTasks: (tasks: Omit<Task, 'id'>[]) => void
  updateTask: (id: string, patch: Partial<Task>) => void
  deleteTask: (id: string) => void
  deleteTasksByDateRange: (startIso: string, endIso: string) => void
  toggleTask: (id: string) => void
  addPlanItem: (item: Omit<WeeklyPlanItem, 'id'>) => void
  updatePlanItem: (id: string, patch: Partial<WeeklyPlanItem>) => void
  deletePlanItem: (id: string) => void
  addResource: (item: Omit<ResourceItem, 'id' | 'addedAt'>) => void
  addResources: (items: Array<Omit<ResourceItem, 'id' | 'addedAt'>>) => void
  updateResource: (id: string, patch: Partial<ResourceItem>) => void
  deleteResource: (id: string) => void
  openResource: (id: string) => void
  addMistake: (item: Omit<Mistake, 'id' | 'createdAt'>) => void
  addMistakes: (items: Array<Omit<Mistake, 'id' | 'createdAt'>>) => void
  updateMistake: (id: string, patch: Partial<Mistake>) => void
  deleteMistake: (id: string) => void
  toggleMistake: (id: string) => void
  addPomodoroSession: (session: Omit<PomodoroSession, 'id' | 'completedAt'> & Partial<Pick<PomodoroSession, 'completedAt'>>) => void
  deletePomodoroSession: (id: string) => void
  clearPomodoroSessions: () => void
  updateSettings: (settings: Partial<Settings>) => void
  importData: (data: AppData) => void
  resetData: () => void
}

const persist = (state: AppData) => saveData(state)

export const useStudyStore = create<StudyStore>((set, get) => ({
  ...loadData(),
  replaceTaskSchedule: (changes) => set(state => {
    const next = { ...state, tasks: applySchedule(state.tasks, changes) }
    persist(next)
    return next
  }),
  setReading: (fileId, patch) => set(state => {
    const previous = state.reading?.[fileId] ?? { page: 1, offset: 0, bookmarks: [] }
    const next = { ...state, reading: { ...state.reading, [fileId]: { ...previous, ...patch } } }
    persist(next)
    return next
  }),
  updateWeeklyReview: (patch) => set(state => {
    const next = { ...state, weeklyReview: { ...normalizeReviewData(state.weeklyReview), ...patch } }; persist(next); return next
  }),
  decideWeeklyReview: (weekStart, action) => set(state => {
    const data = normalizeReviewData(state.weeklyReview)
    const next = { ...state, weeklyReview: { ...data, decisions: { ...data.decisions, [weekStart]: { action, at: new Date().toISOString() } } } }; persist(next); return next
  }),
  saveWeeklyReport: (report) => set(state => {
    const data = normalizeReviewData(state.weeklyReview)
    const next = { ...state, weeklyReview: normalizeReviewData({ ...data, decisions: { ...data.decisions, [report.weekStart]: { action: 'reviewed', at: report.generatedAt } }, reports: [report, ...data.reports.filter(r => r.weekStart !== report.weekStart)] }) }; persist(next); return next
  }),
  deleteWeeklyReport: (id) => set(state => {
    const data = normalizeReviewData(state.weeklyReview)
    const next = { ...state, weeklyReview: { ...data, reports: data.reports.filter(r => r.id !== id) } }; persist(next); return next
  }),
  addTask: (task) => set((state) => {
    const nextTask = { ...task, id: uid('task'), date: task.date ?? isoForCurrentWeekDay(task.day) }
    const next = { ...state, tasks: [nextTask, ...state.tasks] }
    persist(next)
    return next
  }),
  addTasks: (tasks) => set((state) => {
    if (!tasks.length) return state
    const next = { ...state, tasks: [...tasks.map(task => ({ ...task, id: uid('task') })), ...state.tasks] }
    persist(next)
    return next
  }),
  updateTask: (id, patch) => set((state) => {
    const next = { ...state, tasks: state.tasks.map((task) => (task.id === id ? { ...task, ...patch } : task)) }
    persist(next)
    return next
  }),
  deleteTask: (id) => set((state) => {
    const next = { ...state, tasks: state.tasks.filter((task) => task.id !== id) }
    persist(next)
    return next
  }),
  deleteTasksByDateRange: (startIso, endIso) => set((state) => {
    const next = { ...state, tasks: state.tasks.filter((task) => task.date < startIso || task.date > endIso) }
    persist(next)
    return next
  }),
  toggleTask: (id) => get().updateTask(id, { status: get().tasks.find((task) => task.id === id)?.status === 'done' ? 'todo' : 'done' }),
  addPlanItem: (item) => set((state) => {
    const next = { ...state, weeklyPlan: [...state.weeklyPlan, { ...item, id: uid('plan') }] }
    persist(next)
    return next
  }),
  updatePlanItem: (id, patch) => set((state) => {
    const next = { ...state, weeklyPlan: state.weeklyPlan.map((item) => (item.id === id ? { ...item, ...patch } : item)) }
    persist(next)
    return next
  }),
  deletePlanItem: (id) => set((state) => {
    const next = { ...state, weeklyPlan: state.weeklyPlan.filter((item) => item.id !== id) }
    persist(next)
    return next
  }),
  addResource: (item) => set((state) => {
    const next = { ...state, resources: [{ ...item, id: uid('res'), addedAt: new Date().toISOString().slice(0, 10) }, ...state.resources] }
    persist(next)
    return next
  }),
  addResources: (items) => set((state) => {
    const addedAt = new Date().toISOString().slice(0, 10)
    const nextResources = items.map((item) => ({ ...item, id: uid('res'), addedAt }))
    const next = { ...state, resources: [...nextResources, ...state.resources] }
    persist(next)
    return next
  }),
  updateResource: (id, patch) => set((state) => {
    const next = { ...state, resources: state.resources.map((item) => (item.id === id ? { ...item, ...patch } : item)) }
    persist(next)
    return next
  }),
  deleteResource: (id) => set((state) => {
    const next = { ...state, resources: state.resources.filter((item) => item.id !== id) }
    persist(next)
    return next
  }),
  openResource: (id) => get().updateResource(id, { lastOpenedAt: new Date().toISOString().slice(0, 10) }),
  addMistake: (item) => set((state) => {
    const next = { ...state, mistakes: [{ ...item, id: uid('mis'), createdAt: new Date().toISOString().slice(0, 10) }, ...state.mistakes] }
    persist(next)
    return next
  }),
  addMistakes: (items) => set((state) => {
    const createdAt = new Date().toISOString().slice(0, 10)
    const nextMistakes = items.map((item) => ({ ...item, id: uid('mis'), createdAt }))
    const next = { ...state, mistakes: [...nextMistakes, ...state.mistakes] }
    persist(next)
    return next
  }),
  updateMistake: (id, patch) => set((state) => {
    const next = { ...state, mistakes: state.mistakes.map(item => {
      if (item.id !== id) return item
      const manual = patch.status && item.status !== patch.status && !('nextReviewDate' in patch)
      return { ...item, ...patch, ...(manual ? { nextReviewDate: undefined } : {}) }
    }) }
    persist(next)
    return next
  }),
  deleteMistake: (id) => set((state) => {
    const next = { ...state, mistakes: state.mistakes.filter((item) => item.id !== id) }
    persist(next)
    return next
  }),
  toggleMistake: (id) => get().updateMistake(id, { status: get().mistakes.find((item) => item.id === id)?.status === '已掌握' ? '待复习' : '已掌握' }),
  addPomodoroSession: (session) => set((state) => {
    const nextSession = { ...session, id: uid('pomo'), completedAt: session.completedAt ?? new Date().toISOString() }
    const next = { ...state, pomodoroSessions: [nextSession, ...state.pomodoroSessions] }
    persist(next)
    return next
  }),
  deletePomodoroSession: (id) => set((state) => {
    const next = { ...state, pomodoroSessions: state.pomodoroSessions.filter((session) => session.id !== id) }
    persist(next)
    return next
  }),
  clearPomodoroSessions: () => set((state) => {
    const next = { ...state, pomodoroSessions: [] }
    persist(next)
    return next
  }),
  updateSettings: (settings) => set((state) => {
    const next = { ...state, settings: { ...state.settings, ...settings } }
    persist(next)
    return next
  }),
  importData: (data) => {
    const normalized = normalizeAppData(data)
    persist(normalized)
    set(normalized)
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('shangan-study-replaced'))
  },
  resetData: () => {
    clearData()
    persist(initialData)
    set(initialData)
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('shangan-study-replaced'))
  },
}))
