import { ListTodo, Plus } from 'lucide-react'
import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { Button, Select } from '../../components/ui'
import { useStudyStore } from '../../store/useStudyStore'
import { useKnowledgeStore } from '../knowledge-tree/store/knowledgeStore'
import { openTask, useWorkspace } from './events'
import { normalizeLinks } from './model'

export function FileTasks({ fileId, page, onOpenTask }: { fileId: string; page?: number; onOpenTask: () => void }) {
  const node = useKnowledgeStore(state => state.nodes.find(n => !n.archived && n.metadata?.fileId === fileId))
  return node ? <NodeTasks nodeId={node.id} page={page} onOpenTask={onOpenTask} /> : null
}

export function NodeTasks({ nodeId, page, onOpenTask }: { nodeId: string; page?: number; onOpenTask?: () => void }) {
  const [show, setShow] = useState(false)
  const [selection, setSelection] = useState('')
  const [error, setError] = useState('')
  const current = useWorkspace(state => state.taskId)
  const tasks = useStudyStore(state => state.tasks)
  const update = useStudyStore(state => state.updateTask)
  const linked = show ? tasks.filter(t => t.links?.some(l => l.nodeId === nodeId)) : []
  const options = !show ? [] : tasks.filter(t => !t.links?.some(l => l.nodeId === nodeId && l.page === page))
    .sort((a, b) => b.status.localeCompare(a.status) || b.date.localeCompare(a.date))
  const label = page ? '关联第 ' + page + ' 页' : '关联任务'

  return <>
    <button type="button" aria-label="关联任务" title="关联任务" className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-700"
      onClick={() => { setSelection(current ?? ''); setError(''); setShow(true) }}>
      <ListTodo size={19} />
    </button>
    {show && <Modal title="关联任务" onClose={() => setShow(false)}>
      <div className="grid min-w-0 grid-cols-1 gap-3 text-sm">
        {options.length > 0 ? <div className="flex flex-wrap gap-2">
          <Select className="min-w-0 flex-[1_1_14rem]" aria-label="选择任务" value={selection} onChange={e => setSelection(e.target.value)}>
            <option value="">选择任务</option>
            {options.map(t => <option key={t.id} value={t.id}>{t.date} · {t.title} · {t.slot}{t.status === 'done' ? '（已完成）' : ''}</option>)}
          </Select>
          <Button disabled={!options.some(t => t.id === selection)} onClick={() => {
            const task = options.find(t => t.id === selection)
            if (!task) return
            try {
              update(task.id, { links: normalizeLinks([...(task.links ?? []), { nodeId, page }]) })
              setSelection('')
              setError('')
            } catch { setError('关联未保存，请检查本地存储空间。') }
          }}><Plus size={16} />{label}</Button>
        </div> : !tasks.length && <p>暂无任务，请先在学习计划中添加。</p>}
        {error && <p role="alert" className="text-red-600">{error}</p>}
        {linked.length > 0 && <h3 className="font-medium text-slate-600">已关联 · {linked.length}</h3>}
        {linked.map(t => <button key={t.id} type="button" className="min-h-11 break-words border-t border-slate-200 py-2 text-left text-blue-700"
          onClick={() => { setShow(false); onOpenTask?.(); openTask(t.id) }}>
          {t.title}
          <span className="mt-1 block text-xs text-slate-600">{t.date} · {t.slot} · {t.links?.filter(l => l.nodeId === nodeId).map(l => l.page ? '第 ' + l.page + ' 页' : '整项').join('、')}</span>
        </button>)}
      </div>
    </Modal>}
  </>
}
