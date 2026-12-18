import { BookOpen, CheckCircle2, Link2, Play, Plus, Unlink } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { FilePreviewModal } from '../../components/FilePreviewModal'
import { Modal } from '../../components/Modal'
import { Button, GhostButton, Select, TextArea, TextInput } from '../../components/ui'
import { isPdfFile } from '../../lib/files'
import { useStudyStore } from '../../store/useStudyStore'
import type { FileAttachment, Task, TaskLink } from '../../types'
import { useKnowledgeStore } from '../knowledge-tree/store/knowledgeStore'
import { buildTreeIndex, getBreadcrumb } from '../knowledge-tree/utils/tree'
import { MistakeComposer } from '../mistakes/MistakeComposer'
import { closeTask, useWorkspace } from './events'
import { normalizeLinks } from './model'

type Actions = { go: (path: string) => void; start: (task: Task) => boolean }

export function TaskWorkspace(actions: Actions) {
  const id = useWorkspace(state => state.taskId)
  const task = useStudyStore(state => id ? state.tasks.find(t => t.id === id) : undefined)
  useEffect(() => {
    window.addEventListener('shangan-study-replaced', closeTask)
    window.addEventListener('popstate', closeTask)
    return () => {
      window.removeEventListener('shangan-study-replaced', closeTask)
      window.removeEventListener('popstate', closeTask)
    }
  }, [])
  return task ? <Workspace key={task.id} task={task} {...actions} /> : null
}

type Preview = { file: FileAttachment; page?: number }

function Workspace({ task, go, start }: Actions & { task: Task }) {
  const { tasks, updateTask, toggleTask, resources, settings, mistakes, addMistake, updateMistake, pomodoroSessions } = useStudyStore()
  const { nodes, files, initialize, revealNode, setSearchQuery, error: libraryError } = useKnowledgeStore()
  const [picker, setPicker] = useState<'materials' | 'mistakes' | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState('')
  const sessions = pomodoroSessions.filter(s => s.mode === '专注' && s.taskId === task.id)
  const linked = mistakes.filter(m => m.taskId === task.id)
  const taskIds = new Set(tasks.map(t => t.id))
  const available = mistakes.filter(m => !m.taskId || !taskIds.has(m.taskId))
  const links = task.links ?? []
  useEffect(() => { void initialize(resources) }, [initialize, resources])
  const fileIndex = useMemo(() => new Map(files.map(f => [f.id, {
    id: f.id, name: f.name, size: f.size, type: f.mimeType, storageKey: f.storageKey, sourcePath: f.localPath,
  }])), [files])
  const index = useMemo(() => buildTreeIndex(nodes.filter(n => !n.archived)), [nodes])
  const fileFor = (id: string) => fileIndex.get(index.nodeMap.get(id)?.metadata?.fileId ?? '')
  const save = (action: () => void) => {
    try { action(); setError(''); return true }
    catch { setError('保存失败，请检查本地存储空间。'); return false }
  }
  const openMaterial = async ({ nodeId, page }: TaskLink) => {
    const file = fileFor(nodeId)
    if (file) { setPreview({ file, page }); return }
    setSearchQuery('')
    await revealNode(nodeId)
    if (useKnowledgeStore.getState().error) { setError('打开资料失败，请重试。'); return }
    closeTask()
    go('/resources')
  }
  const total = sessions.reduce((sum, s) => sum + s.minutes, 0)
  return <>
    <Modal title={task.title || '未命名任务'} caption={[task.subject, task.date, task.day, task.slot].join(' · ')} onClose={closeTask}>
      <div className="grid min-w-0 grid-cols-1 gap-4 text-sm text-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button onClick={() => { if (start(task)) closeTask() }}><Play size={15} />开始专注</Button>
          <GhostButton onClick={() => save(() => toggleTask(task.id))}><CheckCircle2 size={16} />{task.status === 'done' ? '设为待办' : '标记完成'}</GhostButton>
        </div>
        <details>
          <summary className="cursor-pointer text-slate-600">已专注 {total} 分钟 · {sessions.length} 次 · 计划 {task.minutes} 分钟</summary>
          {sessions.map(s => <p key={s.id} className="mt-2 text-xs text-slate-600">{new Date(s.completedAt).toLocaleString('zh-CN')} · {s.minutes} 分钟</p>)}
        </details>
        {error && <p role="alert" className="text-red-600">{error}</p>}
        <section className="border-t border-slate-200 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">学习资料 · {links.length}</h3>
            <GhostButton onClick={() => setPicker(picker === 'materials' ? null : 'materials')}><Link2 size={15} />关联资料</GhostButton>
          </div>
          {picker === 'materials' && <MaterialPicker options={[...index.nodeMap.values()].map(n => ({
            id: n.id, label: getBreadcrumb(index, n.id).map(item => item.title).join(' / '),
            pdf: !!fileFor(n.id) && isPdfFile(fileFor(n.id)!),
          }))} add={link => {
            if (save(() => updateTask(task.id, { links: normalizeLinks([...links, link]) }))) setPicker(null)
          }} />}
          {libraryError && <p className="text-red-600">{libraryError}</p>}
          {links.map((link, i) => {
            const node = index.nodeMap.get(link.nodeId)
            return <div key={i} className="mt-1 flex items-center gap-2">
              <button type="button" disabled={!node} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 break-words text-left text-blue-700 disabled:text-slate-500" onClick={() => void openMaterial(link)}>
                <BookOpen size={16} className="shrink-0" /><span className="min-w-0">{node?.title ?? '资料不可用'}{link.page ? ' · 第 ' + link.page + ' 页' : ''}</span>
              </button>
              <button aria-label="解除资料关联" title="解除资料关联" className="p-3 text-slate-500 hover:text-red-600" onClick={() => save(() => updateTask(task.id, { links: links.filter(l => l !== link) }))}><Unlink size={15} /></button>
            </div>
          })}
        </section>
        <label className="grid min-w-0 grid-cols-1 gap-2 border-t border-slate-200 pt-4 font-semibold">
          学习笔记
          <TextArea rows={3} placeholder="思路、难点或下次学习的起点" className="min-w-0 font-normal" value={task.notes ?? ''} onChange={e => save(() => updateTask(task.id, { notes: e.target.value }))} />
        </label>
        <section className="border-t border-slate-200 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">相关错题 · {linked.length}</h3>
            <div className="flex flex-wrap gap-2">
              {!!available.length && <GhostButton onClick={() => setPicker(picker === 'mistakes' ? null : 'mistakes')}>关联已有</GhostButton>}
              <GhostButton onClick={() => setWriting(true)}><Plus size={16} />记错题</GhostButton>
            </div>
          </div>
          {picker === 'mistakes' && <Select className="mt-2" value="" aria-label="关联已有错题" onChange={e => {
            if (e.target.value && save(() => updateMistake(e.target.value, { taskId: task.id }))) setPicker(null)
          }}><option value="">选择未关联的错题</option>{available.map(m => <option key={m.id} value={m.id}>{m.subject} · {m.question}</option>)}</Select>}
          {linked.map(m => <div key={m.id} className="mt-2 flex items-start gap-2">
            <details className="min-w-0 flex-1 break-words py-2">
              <summary className="cursor-pointer">{m.question} · {m.status}</summary>
              <p className="mt-2 whitespace-pre-wrap text-slate-600">{[m.answer, m.note].filter(Boolean).join('\n') || '暂无答案'}</p>
              {m.attachments.map(file => <button key={file.id} className="block py-2 text-blue-700" onClick={() => setPreview({ file })}>{file.name}</button>)}
            </details>
            <button aria-label="解除错题关联" title="解除错题关联" className="p-3 text-slate-500 hover:text-red-600" onClick={() => save(() => updateMistake(m.id, { taskId: undefined }))}><Unlink size={15} /></button>
          </div>)}
        </section>
      </div>
    </Modal>
    {writing && <MistakeComposer initialSubject={task.subject} subjects={settings.subjects} onClose={() => setWriting(false)} onPreview={file => setPreview({ file })}
      onSave={draft => {
        if (save(() => addMistake({ ...draft, taskId: task.id }))) setWriting(false)
        else window.alert('保存失败，请检查本地存储空间。')
      }} />}
    {preview && <FilePreviewModal file={preview.file} initialPage={preview.page} onClose={() => setPreview(null)} />}
  </>
}

function MaterialPicker({ options, add }: { options: { id: string; label: string; pdf: boolean }[]; add: (link: TaskLink) => void }) {
  const [query, setQuery] = useState('')
  const [id, setId] = useState('')
  const [page, setPage] = useState('')
  const selected = options.find(item => item.id === id)
  return <form className="mt-3 grid min-w-0 grid-cols-1 gap-2" onSubmit={e => {
    e.preventDefault()
    if (selected) add({ nodeId: id, page: selected.pdf && page ? Number(page) : undefined })
  }}>
    <TextInput type="search" aria-label="搜索资料" placeholder="搜索资料、笔记或目录" value={query} onChange={e => { setQuery(e.target.value); setId(''); setPage('') }} />
    <Select aria-label="选择资料" required value={id} onChange={e => { setId(e.target.value); setPage('') }}>
      <option value="">选择资料或目录</option>
      {options.filter(o => o.label.toLowerCase().includes(query.trim().toLowerCase())).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </Select>
    {selected?.pdf && <TextInput type="number" min={1} aria-label="PDF 页码" placeholder="页码（留空则续读）" value={page} onChange={e => setPage(e.target.value)} />}
    <Button type="submit" disabled={!selected}>确认关联</Button>
  </form>
}
