import { Bell, Database, Download, HardDrive, Monitor, Moon, Plus, RotateCcw, ShieldCheck, SunMedium, Trash2, Upload } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { PageHeader } from '../components/Layout'
import { Button, Card, DangerButton, GhostButton, Panel, SectionTitle, Select, TextInput } from '../components/ui'
import { defaultResourceCategories, defaultSubjects, subjectOptions } from '../constants'
import { embedAttachmentsForBackup, prepareAttachmentsFromBackup } from '../lib/files'
import { clearAttachmentBlobs, getAllAttachmentBlobs, replaceAttachmentBlobs } from '../lib/fileStorage'
import { normalizeAppData, STORAGE_KEY } from '../lib/storage'
import { createKnowledgeBackup, prepareKnowledgeBackupRestore } from '../features/knowledge-tree/services/backup'
import { migrateLegacyResources } from '../features/knowledge-tree/services/migration'
import { knowledgeSnapshot, useKnowledgeStore } from '../features/knowledge-tree/store/knowledgeStore'
import type { ResourceFile } from '../features/knowledge-tree/types/knowledge'
import { useStudyStore } from '../store/useStudyStore'
import type { AppData, Subject, ThemeMode } from '../types'
import { LicenseStatusPanel } from '../features/license/LicenseStatusPanel'
import { createBackupDocument, parseBackupDocument } from '../lib/backup'
import { pickDesktopBackupText, saveBackupText } from '../lib/backupFile'
import { isDesktopRuntime } from '../lib/desktopFiles'
import { AISettings } from '../features/ai/AISettings'
import { WeeklyReviewSettings } from '../features/weekly-review/WeeklyReview'
import { defaultAIConfig } from '../features/ai/config'
import { useAIStore } from '../features/ai/aiStore'

export function Settings() {
  const store = useStudyStore()
  const knowledge = useKnowledgeStore()
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState('')
  const [newSubject, setNewSubject] = useState('')
  const [isProcessingBackup, setIsProcessingBackup] = useState(false)
  const [aiResetVersion, setAIResetVersion] = useState(0)
  const initializeKnowledge = knowledge.initialize

  useEffect(() => { void initializeKnowledge(store.resources) }, [initializeKnowledge, store.resources])

  const data: AppData = {
    reading: store.reading,
    weeklyReview: store.weeklyReview,
    tasks: store.tasks,
    weeklyPlan: store.weeklyPlan,
    resources: store.resources,
    mistakes: store.mistakes,
    pomodoroSessions: store.pomodoroSessions,
    settings: store.settings,
  }
  const knowledgeResources = knowledge.initialized ? knowledge.nodes.filter((node) => !node.archived && ['document', 'note', 'image', 'video', 'link', 'mistake'].includes(node.type)).length : store.resources.length
  const attachmentBytes = getAttachmentBytes(data, knowledge.files)
  const storageBytes = getLocalStorageBytes() + attachmentBytes
  const lastBackupText = store.settings.lastBackupAt ? formatDateTime(store.settings.lastBackupAt) : '从未备份'
  const reminderStatus = getBackupReminderStatus(store.settings.lastBackupAt, store.settings.backupReminderDays)
  const subjects = subjectOptions([...store.settings.subjects, ...getUsedSubjects(data)])

  const addSubject = () => {
    const name = newSubject.trim()
    if (!name) return
    if (subjects.includes(name)) {
      setMessage('这个科目已经存在。')
      return
    }
    store.updateSettings({ subjects: [...subjects, name] })
    setNewSubject('')
    setMessage(`已新增科目：${name}`)
  }

  const removeSubject = (subject: Subject) => {
    const usageCount = getSubjectUsageCount(subject, data)
    if (usageCount > 0) {
      setMessage(`「${subject}」已被 ${usageCount} 条数据使用，暂不能删除。`)
      return
    }
    if (subjects.length <= 1) {
      setMessage('至少保留一个科目。')
      return
    }
    store.updateSettings({ subjects: subjects.filter((item) => item !== subject) })
    setMessage(`已删除科目：${subject}`)
  }

  const exportBackup = async () => {
    setIsProcessingBackup(true)
    setMessage('正在整理学习数据和附件，请稍候…')
    try {
      const now = new Date()
      const backedUpAt = now.toISOString()
      const backupData = await embedAttachmentsForBackup({
        ...data,
        settings: {
          ...store.settings,
          lastBackupAt: backedUpAt,
        },
      })
      await useKnowledgeStore.getState().initialize(store.resources)
      const knowledgeBackup = await createKnowledgeBackup(knowledgeSnapshot())
      const completeBackup = createBackupDocument(backupData, knowledgeBackup, backedUpAt)
      const time = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`
      const fileName = `上岸资料库-完整备份-${now.toISOString().slice(0, 10)}-${time}.json`
      const saved = await saveBackupText(JSON.stringify(completeBackup), fileName)
      if (!saved) {
        setMessage('已取消备份，原有数据没有变化。')
        return
      }
      store.updateSettings({ lastBackupAt: backedUpAt })
      setMessage(`完整备份已生成，包含知识树和 ${knowledgeBackup.data.files.length} 个资料文件。`)
    } catch (error) {
      setMessage(`备份失败：${getErrorMessage(error, '请确认附件仍可预览后再试。')}`)
    } finally {
      setIsProcessingBackup(false)
    }
  }

  const restoreBackup = async (readText: () => Promise<string | null>) => {
    setIsProcessingBackup(true)
    setMessage('正在校验备份内容，请稍候…')
    let previousData: AppData | null = null
    let previousKnowledge = null as ReturnType<typeof knowledgeSnapshot> | null
    let previousBlobs: Map<string, Blob> | null = null
    let commitStarted = false
    try {
      const text = await readText()
      if (text === null) {
        setMessage('已取消恢复，原有数据没有变化。')
        return
      }
      const parsed = parseBackupDocument(text)
      const preparedApp = await prepareAttachmentsFromBackup(normalizeAppData(parsed.appData))
      const preparedKnowledge = parsed.knowledge
        ? await prepareKnowledgeBackupRestore(parsed.knowledge)
        : { data: migrateLegacyResources(preparedApp.data.resources).data, blobs: new Map<string, Blob>() }
      const nextBlobs = new Map([...preparedApp.blobs, ...preparedKnowledge.blobs])

      await useKnowledgeStore.getState().initialize(store.resources)
      previousData = normalizeAppData(data)
      previousKnowledge = knowledgeSnapshot()
      previousBlobs = await getAllAttachmentBlobs()
      commitStarted = true

      await replaceAttachmentBlobs(nextBlobs)
      await knowledge.replaceData(preparedKnowledge.data)
      store.importData(preparedApp.data)
      setMessage(`恢复成功，学习数据、知识树和 ${nextBlobs.size} 个附件已完整写入本地。`)
    } catch (error) {
      if (commitStarted && previousData && previousKnowledge && previousBlobs) {
        const rollback = await Promise.allSettled([
          replaceAttachmentBlobs(previousBlobs),
          knowledge.replaceData(previousKnowledge),
          Promise.resolve().then(() => store.importData(previousData!)),
        ])
        if (rollback.some((result) => result.status === 'rejected')) {
          setMessage(`恢复失败且原数据回滚不完整：${getErrorMessage(error, '请保留当前数据并联系支持。')}`)
          return
        }
      }
      setMessage(`恢复失败：${getErrorMessage(error, '请选择上岸资料库生成的完整备份文件。')} 原有数据未改变。`)
    } finally {
      setIsProcessingBackup(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const selectBackup = () => {
    if (isDesktopRuntime()) {
      void restoreBackup(pickDesktopBackupText)
      return
    }
    fileRef.current?.click()
  }

  const resetAllData = async () => {
    if (!confirm('确认清空所有本地学习数据、附件和 AI 配置（含密钥）？此操作无法撤销，建议先立即备份。')) return
    try {
      useAIStore.getState().setConfig({ ...defaultAIConfig })
      setAIResetVersion((version) => version + 1)
      await clearAttachmentBlobs()
      await knowledge.clearKnowledge()
      store.resetData()
      setMessage('已清空学习数据、附件和 AI 配置，系统已恢复为空白初始状态。')
    } catch { setMessage('未能完成全部清理，请检查本地存储后重试。') }
  }

  return (
    <>
      <PageHeader title="设置" description="管理考试信息、数据安全、备份恢复和界面主题。" />
      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          <LicenseStatusPanel />
          <AISettings key={aiResetVersion} />
          <WeeklyReviewSettings />

          <Card>
            <SectionTitle title="数据安全中心" caption="一键备份会同时保存计划、资料、错题、番茄钟记录和附件正文。" />
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
              <div className="rounded-2xl bg-slate-950 p-5 text-white">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm text-slate-300">本地存储状态</p>
                    <h2 className="mt-1 break-words text-2xl font-semibold tracking-tight">{storageBytes > 0 ? '运行正常' : '等待写入数据'}</h2>
                    <p className="mt-2 text-sm leading-6 text-slate-300">所有数据保存在当前设备。建议定期备份，换电脑或清理浏览器数据前先导出备份文件。</p>
                  </div>
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-white/10">
                    <ShieldCheck size={22} />
                  </div>
                </div>
                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  <Metric label="资料" value={`${knowledgeResources} 份`} />
                  <Metric label="错题" value={`${store.mistakes.length} 条`} />
                  <Metric label="计划" value={`${store.tasks.length} 个`} />
                </div>
              </div>
              <div className="grid gap-3">
                <Button className="w-full" onClick={() => void exportBackup()} disabled={isProcessingBackup}><Download size={16} />{isProcessingBackup ? '正在处理…' : '立即备份'}</Button>
                <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void restoreBackup(() => file.text())
                }} />
                <GhostButton className="w-full" onClick={selectBackup} disabled={isProcessingBackup}><Upload size={16} />恢复备份</GhostButton>
                <Panel>
                  <p className="text-xs text-slate-500">上次备份时间</p>
                  <p className="mt-1 text-sm font-medium text-slate-900">{lastBackupText}</p>
                </Panel>
                <Panel className={reminderStatus.isDue ? 'bg-amber-50 text-amber-900 ring-amber-100' : 'bg-emerald-50 text-emerald-900 ring-emerald-100'}>
                  <div className="flex items-start gap-2">
                    <Bell size={15} className="mt-0.5 shrink-0" />
                    <p className="text-xs leading-5">{reminderStatus.text}</p>
                  </div>
                </Panel>
              </div>
            </div>
            {message && <p className="mt-4 rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-800">{message}</p>}
          </Card>

          <Card>
            <SectionTitle title="本地存储空间统计" caption="统计学习数据和已上传附件的合计体积。" />
            <div className="grid gap-3 md:grid-cols-5">
              <StorageStat icon={<Database size={16} />} label="资料数量" value={`${knowledgeResources}`} />
              <StorageStat icon={<ShieldCheck size={16} />} label="错题数量" value={`${store.mistakes.length}`} />
              <StorageStat icon={<HardDrive size={16} />} label="学习计划" value={`${store.tasks.length}`} />
              <StorageStat icon={<Download size={16} />} label="最近备份" value={store.settings.lastBackupAt ? '已备份' : '未备份'} />
              <StorageStat icon={<Database size={16} />} label="本地占用" value={formatBytes(storageBytes)} />
            </div>
          </Card>

          <Card>
            <SectionTitle title="考试信息" caption="倒计时会同步到首页和学习计划。" />
            <div className="grid gap-4 md:grid-cols-2">
              <label className="grid gap-2 text-sm font-medium text-slate-700">
                考试名称
                <TextInput value={store.settings.examName} onChange={(event) => store.updateSettings({ examName: event.target.value })} placeholder="例如 2027 考研初试" />
              </label>
              <label className="grid gap-2 text-sm font-medium text-slate-700">
                考试日期
                <TextInput type="date" value={store.settings.examDate} onChange={(event) => store.updateSettings({ examDate: event.target.value })} />
              </label>
            </div>
          </Card>

          <Card>
            <SectionTitle title="科目管理" caption="按自己的考试科目添加，例如法硕、计算机、会计、教资、行测、申论。" />
            <div className="grid gap-4">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <TextInput
                  placeholder="输入新科目"
                  value={newSubject}
                  onChange={(event) => setNewSubject(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') addSubject() }}
                />
                <Button className="w-full sm:w-auto" type="button" onClick={addSubject}><Plus size={16} />添加</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {subjects.map((subject) => {
                  const usageCount = getSubjectUsageCount(subject, data)
                  return (
                    <span key={subject} className="inline-flex max-w-full items-center gap-2 rounded-full bg-slate-50 px-2.5 py-1 text-sm font-medium text-slate-700 ring-1 ring-slate-200">
                      <span className="truncate">{subject}</span>
                      {usageCount > 0 && <span className="text-xs font-normal text-slate-500">{usageCount} 条</span>}
                      <button
                        type="button"
                        disabled={usageCount > 0 || subjects.length <= 1}
                        onClick={() => removeSubject(subject)}
                        title={usageCount > 0 ? '已有数据使用该科目，暂不能删除' : '删除科目'}
                        className="flex size-6 items-center justify-center rounded-full text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 size={12} />
                      </button>
                    </span>
                  )
                })}
              </div>
              <Panel>
                <p className="text-xs leading-5 text-slate-500">科目会同步到学习计划、错题本和资料库的科目分类。已有数据使用中的科目会锁定，避免误删后找不到记录。</p>
              </Panel>
              <GhostButton type="button" className="w-full sm:w-fit" onClick={() => store.updateSettings({ subjects: subjectOptions([...defaultSubjects, ...getUsedSubjects(data)]) })}>恢复默认科目</GhostButton>
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <SectionTitle title="备份提醒" caption="设置多久提醒自己备份一次。" />
            <div className="grid gap-3">
              <label className="grid gap-2 text-sm font-medium text-slate-700">
                提醒间隔
                <Select value={store.settings.backupReminderDays} onChange={(event) => store.updateSettings({ backupReminderDays: Number(event.target.value) })}>
                  <option value={3}>每 3 天</option>
                  <option value={7}>每 7 天</option>
                  <option value={14}>每 14 天</option>
                  <option value={30}>每 30 天</option>
                </Select>
              </label>
              <Panel>
                <p className="text-sm leading-6 text-slate-600">备份文件会自动带上日期和时间，并包含已上传附件。附件较多时，生成和恢复可能需要稍等片刻。</p>
              </Panel>
            </div>
          </Card>

          <Card>
            <SectionTitle title="主题选择" caption="夜间模式适合晚上复盘或长时间整理资料。" />
            <div className="grid gap-3">
              <div className="grid grid-cols-3 gap-2" role="group" aria-label="界面主题">
                {([
                  { value: 'light', label: '浅色', icon: SunMedium },
                  { value: 'dark', label: '夜间', icon: Moon },
                  { value: 'system', label: '跟随系统', icon: Monitor },
                ] as Array<{ value: ThemeMode; label: string; icon: typeof SunMedium }>).map((option) => {
                  const Icon = option.icon
                  const active = store.settings.theme === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => store.updateSettings({ theme: option.value })}
                      className={`flex min-h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-xl px-2 text-xs font-medium ring-1 transition focus:outline-none focus:ring-2 focus:ring-blue-300 ${active ? 'bg-blue-600 text-white ring-blue-600' : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-blue-50 hover:text-blue-700'}`}
                    >
                      <Icon size={18} />
                      <span className="text-wrap text-center">{option.label}</span>
                    </button>
                  )
                })}
              </div>
              <p className="text-xs leading-5 text-slate-500">切换后会立即应用到侧栏、导航、卡片、表单和文件预览界面。</p>
            </div>
          </Card>

          <Card>
            <SectionTitle title="清空数据" caption="恢复为空白初始状态。" />
            <DangerButton className="w-full" onClick={() => void resetAllData()}><RotateCcw size={16} />清空数据和附件</DangerButton>
          </Card>
        </div>
      </div>
      <Card className="mt-5">
        <SectionTitle title="本地运行说明" />
        <div className="grid gap-3 text-sm leading-6 text-slate-600 md:grid-cols-3">
          {[
            '学习数据保存在当前设备，不包含登录或云同步。AI 默认关闭；主动使用 AI 时，相应内容会发送到你配置的服务。',
            '如果更换设备、清理站点数据或使用隐私模式，数据可能不可用。建议定期点击「立即备份」。',
            '本系统可以在当前设备上独立使用，学习计划、资料索引和错题记录都会保存在本地。',
          ].map((text) => (
            <div key={text} className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200/70">
              <HardDrive size={17} className="mb-2 text-emerald-600" />
              <p className="break-words">{text}</p>
            </div>
          ))}
        </div>
      </Card>
    </>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/8 px-3 py-2 ring-1 ring-white/10">
      <p className="break-words text-xs text-slate-300">{label}</p>
      <p className="mt-1 break-words text-lg font-semibold text-white">{value}</p>
    </div>
  )
}

function StorageStat({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <Panel>
      <div className="mb-2 flex size-8 items-center justify-center rounded-xl bg-blue-50 text-blue-700">{icon}</div>
      <p className="break-words text-xs text-slate-500">{label}</p>
      <p className="mt-1 break-words text-lg font-semibold text-slate-950">{value}</p>
    </Panel>
  )
}

function getLocalStorageBytes() {
  const value = localStorage.getItem(STORAGE_KEY) ?? ''
  return new Blob([value]).size
}

function getAttachments(data: AppData) {
  return [
    ...data.resources.flatMap((resource) => resource.attachments),
    ...data.mistakes.flatMap((mistake) => mistake.attachments),
  ]
}

function getAttachmentBytes(data: AppData, knowledgeFiles: ResourceFile[] = []) {
  const uniqueFiles = new Map<string, { size: number }>(getAttachments(data).map((file) => [file.storageKey || file.id, file]))
  knowledgeFiles.forEach((file) => uniqueFiles.set(file.storageKey || file.id, file))
  return Array.from(uniqueFiles.values()).reduce((sum, file) => sum + file.size, 0)
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function getBackupReminderStatus(lastBackupAt: string | undefined, reminderDays: number) {
  if (!lastBackupAt) {
    return { isDue: true, text: '还没有备份记录，建议现在点击「立即备份」。' }
  }

  const elapsedDays = Math.floor((Date.now() - new Date(lastBackupAt).getTime()) / 86400000)
  if (elapsedDays >= reminderDays) {
    return { isDue: true, text: `距离上次备份已 ${elapsedDays} 天，建议重新备份。` }
  }

  return { isDue: false, text: `备份状态良好，距离下次提醒还有 ${reminderDays - elapsedDays} 天。` }
}

function getSubjectUsageCount(subject: Subject, data: AppData) {
  return data.tasks.filter((task) => task.subject === subject).length
    + data.mistakes.filter((mistake) => mistake.subject === subject).length
    + data.resources.filter((resource) => resource.category === subject).length
}

function getUsedSubjects(data: AppData) {
  return [
    ...data.tasks.map((task) => task.subject),
    ...data.mistakes.map((mistake) => mistake.subject),
    ...data.resources.map((resource) => resource.category).filter((category) => !defaultResourceCategories.includes(category)),
  ]
}
