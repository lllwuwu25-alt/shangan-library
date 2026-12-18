import { useLayoutEffect, useRef, useState } from 'react'
import { useStudyStore } from '../../store/useStudyStore'
import { initialPosition, pdfPosition, pdfScrollTop, pendingProgress, scrollFraction, type Position } from './progress'

export function useReading(fileId: string, count?: number, initialPage?: number, onPageChange?: (page: number) => void) {
  const contentRef = useRef<HTMLDivElement>(null)
  const jump = useRef<(page: number) => void>(() => {})
  const [saveError, setSaveError] = useState(false)

  useLayoutEffect(() => {
    const content = contentRef.current
    const body = content?.closest<HTMLElement>('.app-modal__body')
    if (!content || !body) return
    const { reading, setReading } = useStudyStore.getState()
    const saved = reading?.[fileId]
    let position = initialPosition(count ?? 1, saved, initialPage)
    const progress = pendingProgress(saved ?? { page: 1, offset: 0 }, value => {
      try {
        setReading(fileId, value)
        setSaveError(false)
      } catch {
        setSaveError(true)
      }
    })
    const pageTop = (page: number) => {
      const child = content.children[page - 1] as HTMLElement | undefined
      if (child) return child.offsetTop
      const last = content.lastElementChild as HTMLElement
      return last.offsetTop + last.offsetHeight
    }
    const range = () => body.scrollHeight - body.clientHeight
    let lastTop = 0
    const restore = () => {
      if (count) {
        // Leave enough room to align even a short landscape last page under the sticky toolbar.
        const toolbar = content.previousElementSibling as HTMLElement
        const last = content.lastElementChild as HTMLElement
        content.style.paddingBottom = Math.max(0, body.clientHeight - toolbar.offsetHeight - last.offsetHeight) + 'px'
      }
      body.scrollTop = count ? pdfScrollTop(position, pageTop) : position.offset * range()
      lastTop = body.scrollTop
    }
    const update = (next: Position) => {
      if (next.page !== position.page) onPageChange?.(next.page)
      position = next
      progress.update(next)
    }
    const scroll = () => {
      if (lastTop === body.scrollTop) return
      lastTop = body.scrollTop
      update(count ? pdfPosition(lastTop, count, pageTop) : { page: 1, offset: scrollFraction(lastTop, range()) })
    }
    jump.current = page => {
      update(initialPosition(count ?? 1, undefined, page))
      restore()
    }
    onPageChange?.(position.page)
    if (initialPage !== undefined) progress.update(position)
    restore()
    // PDF placeholders and embedded Word images can change height after the first layout.
    const observer = new ResizeObserver(restore)
    observer.observe(content)
    observer.observe(body)
    body.addEventListener('scroll', scroll, { passive: true })
    window.addEventListener('pagehide', progress.flush)
    document.addEventListener('visibilitychange', progress.flush)
    return () => {
      observer.disconnect()
      body.removeEventListener('scroll', scroll)
      window.removeEventListener('pagehide', progress.flush)
      document.removeEventListener('visibilitychange', progress.flush)
      progress.flush()
    }
  }, [fileId, count, initialPage, onPageChange])

  return { contentRef, jumpTo: (page: number) => jump.current(page), saveError }
}
