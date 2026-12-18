import type { ReadingProgress } from '../../types'

export type Position = Pick<ReadingProgress, 'page' | 'offset'>

export function initialPosition(count: number, saved?: Position, initialPage?: number): Position {
  const requested = initialPage ?? saved?.page ?? 1
  const page = Number.isFinite(requested) ? Math.max(1, Math.min(count, Math.trunc(requested))) : 1
  const offset = initialPage === undefined && saved?.page === page ? saved.offset : 0
  return { page, offset: Math.max(0, Math.min(1, offset)) }
}

export function scrollFraction(top: number, range: number) {
  return range > 0 ? Math.max(0, Math.min(1, top / range)) : 0
}

// Page numbers are one-based; top(count + 1) is the end of the final page.
type PageTop = (page: number) => number

export function pdfPosition(scrollTop: number, count: number, top: PageTop): Position {
  let page = 1
  let end = count
  while (page < end) {
    const mid = Math.ceil((page + end) / 2)
    if (top(mid) <= scrollTop) page = mid
    else end = mid - 1
  }
  const start = top(page)
  return { page, offset: scrollFraction(scrollTop - start, top(page + 1) - start) }
}

export function pdfScrollTop({ page, offset }: Position, top: PageTop) {
  const start = top(page)
  return start + offset * (top(page + 1) - start)
}

export function toggleBookmark(bookmarks: number[], page: number) {
  return bookmarks.includes(page)
    ? bookmarks.filter(item => item !== page)
    : [...bookmarks, page].sort((a, b) => a - b)
}

export function pendingProgress(saved: Position, save: (position: Position) => void) {
  let latest = saved
  let timer: ReturnType<typeof setTimeout> | undefined
  function flush() {
    clearTimeout(timer)
    if (latest.page === saved.page && latest.offset === saved.offset) return
    saved = latest
    save(latest)
  }
  function update(position: Position) {
    latest = position
    clearTimeout(timer)
    timer = setTimeout(flush, 800)
  }
  return { update, flush }
}
