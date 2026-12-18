import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, List, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useStudyStore } from '../../store/useStudyStore'
import { toggleBookmark } from './progress'

type ToolbarProps = {
  fileId: string
  page: number
  count: number
  jumpTo: (page: number) => void
  saveError: boolean
}

const control = 'inline-flex size-11 items-center justify-center rounded-lg hover:bg-slate-100 disabled:opacity-40'

export function PdfToolbar({ fileId, page, count, jumpTo, saveError }: ToolbarProps) {
  const saved = useStudyStore(state => state.reading?.[fileId]?.bookmarks)
  const bookmarks = (saved ?? []).filter(item => item <= count).sort((a, b) => a - b)
  const marked = bookmarks.includes(page)
  const label = marked ? '移除书签' : '添加书签'
  const list = useRef<HTMLDetailsElement>(null)
  const [bookmarkError, setBookmarkError] = useState(false)

  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (list.current?.open && !list.current.contains(event.target as Node)) list.current.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])

  function toggle(target: number) {
    try {
      useStudyStore.getState().setReading(fileId, { bookmarks: toggleBookmark(bookmarks, target) })
      setBookmarkError(false)
    } catch {
      setBookmarkError(true)
    }
  }

  return <div className="sticky top-0 z-10 border-b border-slate-200 bg-white text-sm text-slate-700">
    <div className="flex items-center justify-center gap-1 py-1 tabular-nums">
      <button type="button" title="上一页" aria-label="上一页" disabled={page <= 1} className={control} onClick={() => jumpTo(page - 1)}><ChevronLeft size={19} /></button>
      <input key={page} type="text" inputMode="numeric" enterKeyHint="go" aria-label="页码" defaultValue={page}
        className="h-9 w-14 rounded-lg border border-slate-200 bg-slate-50 text-center text-slate-900 focus:border-blue-600"
        onFocus={event => event.currentTarget.select()}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            event.preventDefault()
            event.currentTarget.value = String(page)
            event.currentTarget.blur()
          }
        }}
        onBlur={event => {
          const value = event.currentTarget.value.trim()
          event.currentTarget.value = String(page)
          if (/^\d+$/.test(value) && Number(value) !== page) jumpTo(Number(value))
        }} />
      <span className="text-slate-500">/ {count}</span>
      <button type="button" title="下一页" aria-label="下一页" disabled={page >= count} className={control} onClick={() => jumpTo(page + 1)}><ChevronRight size={19} /></button>
      <button type="button" title={label} aria-label={label} aria-pressed={marked} className={`${control} ${marked ? 'bg-blue-50 text-blue-700' : ''}`} onClick={() => toggle(page)}>
        {marked ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
      </button>
      <details ref={list} className="relative" onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.preventDefault()
          event.currentTarget.open = false
          event.currentTarget.querySelector('summary')?.focus()
        }
      }}>
        <summary title="书签列表" aria-label="书签列表" className={`${control} cursor-pointer list-none gap-1 sm:w-auto sm:px-3 [&::-webkit-details-marker]:hidden`}>
          <List size={18} /><span className="hidden sm:inline">书签</span>{bookmarks.length > 0 && <span className="text-xs">{bookmarks.length}</span>}
        </summary>
        <div className="absolute top-full right-0 mt-1 max-h-[50dvh] w-56 overflow-auto overscroll-contain rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
          {!bookmarks.length && <p className="p-3 text-center text-slate-500">暂无书签</p>}
          {bookmarks.map(item => <div key={item} className="flex items-center">
            <button type="button" className={`h-11 flex-1 rounded-lg px-3 text-left hover:bg-slate-100 ${item === page ? 'text-blue-700' : ''}`} onClick={() => {
              if (list.current) list.current.open = false
              jumpTo(item)
            }}>第 {item} 页</button>
            <button type="button" className={control} aria-label={`移除第 ${item} 页书签`} title="移除书签" onClick={() => toggle(item)}><X size={16} /></button>
          </div>)}
        </div>
      </details>
    </div>
    {(saveError || bookmarkError) && <p role="alert" className="pb-1 text-center text-xs text-red-600">{bookmarkError ? '书签' : '阅读进度'}未保存，请检查存储空间。</p>}
  </div>
}
