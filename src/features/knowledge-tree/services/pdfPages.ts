import { getDocument, GlobalWorkerOptions, version } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

export async function* pdfPages(data: ArrayBuffer, signal: AbortSignal) {
  signal.throwIfAborted()
  const assets = `${import.meta.env.BASE_URL}pdfjs/${version}/`
  const task = getDocument({ data, cMapUrl: `${assets}cmaps/`, cMapPacked: true, standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/` })
  const cancel = () => { void task.destroy().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const pdf = await task.promise
    for (let page = 1; page <= pdf.numPages; page++) {
      signal.throwIfAborted()
      const current = await pdf.getPage(page)
      const content = await current.getTextContent()
      current.cleanup()
      yield { page, text: content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('') }
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    if (!signal.aborted) await task.destroy()
  }
}
