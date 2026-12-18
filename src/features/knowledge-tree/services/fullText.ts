import { getAttachmentBlob } from '../../../lib/fileStorage.ts'
import type { FileAttachment } from '../../../types.ts'
import { KNOWLEDGE_ROOT_ID, type ResourceFile } from '../types/knowledge.ts'
import { getChildren, type TreeIndex } from '../utils/tree.ts'

export type SearchHit = { nodeId: string; title: string; snippet: string; file?: ResourceFile; page?: number }
type Page = { text: string; page?: number }
type Reader = (file: ResourceFile, signal: AbortSignal) => AsyncIterable<Page>

export function toAttachment(file: ResourceFile): FileAttachment {
  return { id: file.id, name: file.name, type: file.mimeType, size: file.size, sourcePath: file.localPath, storageKey: file.storageKey }
}

const isPdf = (file: ResourceFile) => file.mimeType === 'application/pdf' || /\.pdf$/i.test(file.name)
const isText = (file: ResourceFile) => file.mimeType.startsWith('text/') || /\.(txt|md|markdown|csv|log|json)$/i.test(file.name)

export async function readTextFile(file: ResourceFile) {
  return (await getAttachmentBlob(toAttachment(file))).text()
}

async function* readPages(file: ResourceFile, signal: AbortSignal): AsyncGenerator<Page> {
  if (!isPdf(file)) {
    yield { text: await readTextFile(file) }
    return
  }
  const { pdfPages } = await import('./pdfPages.ts')
  signal.throwIfAborted()
  const blob = await getAttachmentBlob(toAttachment(file))
  yield* pdfPages(await blob.arrayBuffer(), signal)
}

// PDF text runs often split a Chinese word across lines or individual glyphs.
const normalize = (text: string) => text.replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu, '$1').replace(/\s+/g, ' ').trim()

export async function searchFullText(index: TreeIndex, files: ResourceFile[], query: string, signal: AbortSignal, read: Reader = readPages) {
  const keyword = normalize(query).toLowerCase()
  const hits: SearchHit[] = []
  let skipped = 0
  if (!keyword) return { hits, skipped }
  signal.throwIfAborted()
  const byId = new Map(files.map(file => [file.id, file]))
  const seen = new Set<string>()
  const pending = getChildren(index, KNOWLEDGE_ROOT_ID)
  const match = (nodeId: string, title: string, { text, page }: Page, file?: ResourceFile) => {
    const body = normalize(text)
    const offset = body.toLowerCase().indexOf(keyword)
    if (offset < 0) return
    const start = Math.max(0, offset - 90)
    const end = offset + keyword.length + 150
    const snippet = (start ? '…' : '') + body.slice(start, end) + (end < body.length ? '…' : '')
    hits.push({ nodeId, title, snippet, page, file })
  }
  for (const node of pending) {
    signal.throwIfAborted()
    if (seen.has(node.id)) continue
    seen.add(node.id)
    pending.push(...getChildren(index, node.id))
    const note = node.metadata?.noteContent ?? (node.type === 'note' ? node.description : undefined)
    if (typeof note === 'string' && note) match(node.id, node.title, { text: note })
    const file = byId.get(node.metadata?.fileId ?? '')
    if (!file || (!isPdf(file) && !isText(file))) continue
    try {
      let hasText = false
      for await (const page of read(file, signal)) {
        signal.throwIfAborted()
        if (!page.text.trim()) continue
        hasText = true
        match(node.id, file.name, page, file)
      }
      if (!hasText) skipped++
    } catch {
      signal.throwIfAborted()
      skipped++
    }
  }
  return { hits, skipped }
}
