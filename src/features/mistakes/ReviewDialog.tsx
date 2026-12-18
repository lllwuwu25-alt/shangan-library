import { Eye, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AttachmentList } from '../../components/AttachmentList'
import { FilePreviewModal } from '../../components/FilePreviewModal'
import { Modal } from '../../components/Modal'
import { Button, GhostButton, TextArea } from '../../components/ui'
import { useStudyStore } from '../../store/useStudyStore'
import type { FileAttachment, Mistake, MistakeReview } from '../../types'
import { useAIStore } from '../ai/aiStore'
import { chat, chatEndpoint } from '../ai/client'
import { analysisMessages, reviewDays, reviewPatch } from './review'

export function ReviewDialog({ ids, setIds }: { ids: string[]; setIds: (ids: string[]) => void }) {
  const mistakes = useStudyStore(state => state.mistakes)
  const updateMistake = useStudyStore(state => state.updateMistake)
  const byId = new Map(mistakes.map(item => [item.id, item]))
  const remaining = ids.filter(id => byId.has(id))
  const item = byId.get(remaining[0])
  if (!item) return null

  return <ReviewQuestion key={item.id} item={item} remaining={remaining.length} onClose={() => setIds([])}
    onRate={(rating, attempt) => {
      updateMistake(item.id, reviewPatch(item, rating, attempt))
      setIds(remaining.slice(1))
    }} />
}

function ReviewQuestion({ item, remaining, onClose, onRate }: {
  item: Mistake
  remaining: number
  onClose: () => void
  onRate: (rating: MistakeReview['rating'], attempt: string) => void
}) {
  const [attempt, setAttempt] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [preview, setPreview] = useState<FileAttachment | null>(null)

  return <>
    <Modal title="复习错题" caption={`${item.subject} · 剩余 ${remaining} 题`} onClose={onClose}>
      <div className="grid min-w-0 grid-cols-1 gap-4 text-sm text-slate-900">
        <div>
          <p className="whitespace-pre-wrap break-words leading-7">{item.question}</p>
          <AttachmentList attachments={item.attachments} onOpen={setPreview} />
        </div>
        {!revealed ? <>
          <label className="grid grid-cols-1 gap-2 font-medium">我的作答
            <TextArea className="min-w-0" required value={attempt} placeholder="写下答案、思路或卡住的地方" onChange={event => setAttempt(event.target.value)} />
          </label>
          <Button disabled={!attempt.trim()} onClick={() => setRevealed(true)}><Eye size={16} />显示答案</Button>
        </> : <>
          <div>
            <h3 className="font-semibold">我的作答</h3>
            <p className="whitespace-pre-wrap break-words leading-7 text-slate-700">{attempt.trim()}</p>
            <Answer item={item} />
          </div>
          <ErrorAnalysis item={item} attempt={attempt.trim()} />
          <fieldset className="min-w-0 border-t border-slate-200">
            <legend className="pr-2 font-medium">本次掌握程度</legend>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {(['不会', '模糊', '熟练'] as const).map(rating =>
                <GhostButton key={rating} className="flex-col gap-1" onClick={() => onRate(rating, attempt)}>
                  {rating}<span className="text-xs font-normal text-slate-600">{reviewDays[rating]} 天后</span>
                </GhostButton>)}
            </div>
          </fieldset>
        </>}
      </div>
    </Modal>
    {preview && <FilePreviewModal file={preview} onClose={() => setPreview(null)} />}
  </>
}

export function Answer({ item }: { item: Mistake }) {
  return <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 text-sm leading-7">
    <div><h3 className="font-semibold text-slate-900">正确答案 / 思路</h3><p className="whitespace-pre-wrap break-words text-slate-700">{item.answer || '尚未填写答案'}</p></div>
    {item.note && <div><h3 className="font-semibold text-slate-900">复盘备注</h3><p className="whitespace-pre-wrap break-words text-slate-700">{item.note}</p></div>}
  </div>
}

function ErrorAnalysis({ item, attempt }: { item: Mistake; attempt: string }) {
  const config = useAIStore(state => state.config)
  const [confirming, setConfirming] = useState(false)
  const [loading, setLoading] = useState(false)
  const [feedback, setFeedback] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  if (!config.enabled) return null
  let host = ''
  try { host = new URL(chatEndpoint(config.baseUrl)).host } catch { /* Keep manual review available. */ }
  if (!host || !config.model.trim()) return <p className="text-slate-600">使用 AI 错因分析前，请在设置中填写有效的地址和模型。</p>

  const analyze = async () => {
    if (!confirming || request.current) return
    const controller = new AbortController()
    request.current = controller
    setConfirming(false)
    setLoading(true)
    setFeedback('正在分析错因…')
    try {
      const text = await chat(config, analysisMessages(item, attempt), controller.signal)
      if (!controller.signal.aborted) setFeedback(text.trim())
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'AI 分析失败，请稍后重试。')
    } finally {
      request.current = null
      setLoading(false)
    }
  }

  return <div className="grid grid-cols-1 gap-2">
    {feedback && <p role="status" className="whitespace-pre-wrap break-words leading-6 text-slate-700">{feedback}</p>}
    {loading ? <GhostButton onClick={() => request.current?.abort()}>停止等待</GhostButton> :
      confirming ? <div role="group" aria-label="确认发送作答" className="grid grid-cols-1 gap-2">
        <p className="break-words leading-6 text-slate-700">仅发送题目、正确答案 / 思路和本次作答至 {host}，不含附件、备注或历史记录。发送后无法撤回，服务商可能计费。</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void analyze()}>确认发送并分析</Button>
          <GhostButton onClick={() => setConfirming(false)}>暂不发送</GhostButton>
        </div>
      </div> : <GhostButton onClick={() => setConfirming(true)}><Sparkles size={16} />AI 错因分析</GhostButton>}
  </div>
}
