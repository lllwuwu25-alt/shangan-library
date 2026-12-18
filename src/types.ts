import type { WeeklyReviewData } from './features/weekly-review/model'
export type Subject = string
export type ResourceCategory = Subject | '真题' | '笔记' | '讲义' | '网课' | '模板' | '错题资料' | '高频考点' | '作文素材' | '面试资料' | '作文模板'
export type TaskStatus = 'todo' | 'done'
export type MistakeStatus = '待复习' | '已掌握'
export type MistakeImportance = '红' | '黄' | '绿'
export type DayName = '周一' | '周二' | '周三' | '周四' | '周五' | '周六' | '周日'
export type TimeSlot = string
export type ThemeMode = 'light' | 'dark' | 'system'

export type FileAttachment = {
  id: string
  name: string
  type: string
  size: number
  dataUrl?: string
  storageKey?: string
  sourcePath?: string
}

export type TaskLink = { nodeId: string; page?: number }
export type ReadingProgress = { page: number; offset: number; bookmarks: number[] }
export type Task = {
  links?: TaskLink[]
  notes?: string
  id: string
  title: string
  subject: Subject
  minutes: number
  day: DayName
  slot: TimeSlot
  date: string
  status: TaskStatus
}

export type WeeklyPlanItem = {
  id: string
  day: DayName
  slot: TimeSlot
  subject: Subject
  content: string
}

export type ResourceItem = {
  id: string
  title: string
  category: ResourceCategory
  description: string
  attachments: FileAttachment[]
  addedAt: string
  lastOpenedAt?: string
}

export type MistakeReview = {
  at: string
  rating: '不会' | '模糊' | '熟练'
  attempt: string
  nextReviewDate: string
}

export type Mistake = {
  taskId?: string
  nextReviewDate?: string
  reviews?: MistakeReview[]
  id: string
  subject: Subject
  question: string
  answer: string
  note: string
  status: MistakeStatus
  importance: MistakeImportance
  attachments: FileAttachment[]
  createdAt: string
}

export type Settings = {
  examName: string
  examDate: string
  subjects: Subject[]
  timeSlots: TimeSlot[]
  lastBackupAt?: string
  backupReminderDays: number
  theme: ThemeMode
}

export type PomodoroSession = {
  id: string
  title: string
  minutes: number
  mode: '专注' | '短休息' | '长休息'
  completedAt: string
  subject?: Subject
  taskId?: string
}

export type AppData = {
  reading?: Record<string, ReadingProgress>
  weeklyReview?: WeeklyReviewData
  tasks: Task[]
  weeklyPlan: WeeklyPlanItem[]
  resources: ResourceItem[]
  mistakes: Mistake[]
  pomodoroSessions: PomodoroSession[]
  settings: Settings
}
