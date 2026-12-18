import { ArrowUpRight, Search, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { FilePreviewModal } from '../../../components/FilePreviewModal'
import { Modal } from '../../../components/Modal'
import { useAIStore } from '../../ai/aiStore'
import { chatEndpoint } from '../../ai/client'
import { readTextFile, searchFullText, toAttachment, type SearchHit } from '../services/fullText'
import { askSources, sourceLimit, type SourceAnswer } from '../services/sourceAnswer'
import type { ResourceFile } from '../types/knowledge'
import type { TreeIndex } from '../utils/tree'

type Props = { index: TreeIndex; files: ResourceFile[]; initialQuery: string; onClose: () => void }
const noEvidence = '没有足够的资料依据，无法回答。'
const inputClass = 'h-11 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500'
const buttonClass = 'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50'
const label = (hit: SearchHit) => hit.title + (hit.page ? ` · 第 ${hit.page} 页` : hit.file ? '' : ' · 笔记')

export function FullTextSearch({ index, files, initialQuery, onClose }: Props) {
  const [query, setQuery] = useState(initialQuery.slice(0, 100))
  const [result, setResult] = useState<Awaited<ReturnType<typeof searchFullText>>>()
  const [limit, setLimit] = useState(20)
  const [preview, setPreview] = useState<SearchHit>()
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)

  useEffect(() => {
    setResult(undefined)
    setPreview(undefined)
    setSearching(false)
    return () => controller.current?.abort()
  }, [index, files])

  const search = async () => {
    if (!query.trim() || searching) return
    const request = new AbortController()
    controller.current = request
    setResult(undefined)
    setLimit(20)
    setError('')
    setSearching(true)
    try {
      const found = await searchFullText(index, files, query, request.signal)
      if (!request.signal.aborted) setResult(found)
    } catch {
      if (!request.signal.aborted) setError('搜索失败，请重试。')
    } finally {
      if (!request.signal.aborted) setSearching(false)
    }
  }

  return <>
    <Modal title="全文搜索" caption="当前知识库 · 本地搜索笔记、文本文件和文字版 PDF，不识别扫描图片" onClose={onClose}>
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void search() }}>
        <input aria-label="正文关键词" placeholder="正文关键词" className={inputClass} maxLength={100} autoFocus value={query} disabled={searching}
          onChange={event => { setQuery(event.target.value); setResult(undefined); setError('') }} />
        {searching ? <button key="stop" type="button" className={buttonClass} onClick={() => { controller.current?.abort(); setSearching(false) }}>停止</button>
          : <button type="submit" className={buttonClass} disabled={!query.trim()}><Search size={16} />搜索</button>}
      </form>
      <div role="status" className="mt-3 text-xs leading-5 text-slate-500">
        {searching && '正在本地搜索…'}
        {error}
        {result && (result.hits.length ? `找到 ${result.hits.length} 处匹配` : `未找到匹配正文。${noEvidence}`)}
        {!!result?.skipped && ` · 已跳过 ${result.skipped} 份无文字或无法读取的文件`}
      </div>
      {!!result?.hits.length && <>
        <SourceQuestion hits={result.hits} onOpen={setPreview} />
        {result.hits.slice(0, limit).map((hit, i) => <button key={i} type="button" onClick={() => setPreview(hit)}
          className="block w-full border-b border-slate-200 py-3 text-left text-sm hover:bg-slate-50">
          <span className="flex items-center gap-2 font-medium text-blue-700">
            <span className="min-w-0 flex-1 break-all">[{i + 1}] {label(hit)}</span><ArrowUpRight size={16} />
          </span>
          <span className="mt-1 block break-words leading-6 text-slate-700">{hit.snippet}</span>
        </button>)}
        {limit < result.hits.length && <button type="button" className="min-h-11 w-full text-sm text-blue-700" onClick={() => setLimit(limit + 20)}>显示更多</button>}
      </>}
    </Modal>
    {preview && <SourcePreview hit={preview} index={index} onClose={() => setPreview(undefined)} />}
  </>
}

function SourcePreview({ hit, index, onClose }: { hit: SearchHit; index: TreeIndex; onClose: () => void }) {
  const { file, page } = hit
  const node = index.nodeMap.get(hit.nodeId)
  const [text, setText] = useState(file ? '正在读取文件…' : node?.metadata?.noteContent ?? node?.description)
  useEffect(() => {
    if (!file || page) return
    let closed = false
    void readTextFile(file).then(value => { if (!closed) setText(value) }, () => { if (!closed) setText('无法读取原文件。') })
    return () => { closed = true }
  }, [file, page])
  if (file && page) return <FilePreviewModal file={toAttachment(file)} initialPage={page} onClose={onClose} />
  return <Modal title={hit.title} onClose={onClose}><article className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">{text}</article></Modal>
}

function SourceQuestion({ hits, onOpen }: { hits: SearchHit[]; onOpen: (hit: SearchHit) => void }) {
  const config = useAIStore(state => state.config)
  const [question, setQuestion] = useState('')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<SourceAnswer | null>(null)
  const [message, setMessage] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    setConsent(false)
    setBusy(false)
    return () => controller.current?.abort()
  }, [config])
  let provider = ''
  try { provider = new URL(chatEndpoint(config.baseUrl)).host } catch { /* Invalid settings disable sending. */ }
  if (!config.enabled || !provider || !config.model.trim()) return <p className="py-2 text-xs text-slate-500">AI 问答未启用，请在设置中配置 AI 服务。</p>

  const ask = async () => {
    if (!consent || busy || !question.trim()) return
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setConsent(false)
    setAnswer(null)
    setMessage('')
    try {
      const reply = await askSources({ config, question, hits, consent, signal: request.signal })
      if (request.signal.aborted) return
      if (reply) setAnswer(reply)
      else setMessage(noEvidence)
    } catch (error) {
      if (!request.signal.aborted) setMessage(error instanceof Error ? error.message : 'AI 问答失败，请重试。')
    } finally {
      if (!request.signal.aborted) setBusy(false)
    }
  }

  return <details className="mt-2 border-y border-slate-200 text-sm text-slate-700">
    <summary className="cursor-pointer py-3 font-medium text-blue-700">基于结果提问 · AI</summary>
    <form className="grid min-w-0 grid-cols-1 gap-2 pb-3" onSubmit={event => { event.preventDefault(); void ask() }}>
      <input className={inputClass} placeholder="针对这些片段提问" aria-label="问题" maxLength={500} disabled={busy} value={question}
        onChange={event => { setQuestion(event.target.value); setConsent(false); setAnswer(null); setMessage('') }} />
      <label className="flex items-start gap-2 break-words py-1 text-xs leading-5">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} />
        <span className="min-w-0 break-all">同意本次将问题和下方前 {Math.min(hits.length, sourceLimit)} 条片段发送至 {provider}，不发送文件名或原文件。</span>
      </label>
      <button type="submit" className={buttonClass} disabled={busy || !question.trim() || !consent}><Sparkles size={16} />{busy ? '正在回答…' : '发送并提问'}</button>
      <div role="status" className="whitespace-pre-wrap break-words leading-6">{message || answer?.answer}</div>
      {answer?.sources.map(hit => <button type="button" key={hits.indexOf(hit)} className="min-h-10 break-all text-left text-blue-700 hover:underline" onClick={() => onOpen(hit)}>
        [{hits.indexOf(hit) + 1}] {label(hit)}
      </button>)}
    </form>
  </details>
}
