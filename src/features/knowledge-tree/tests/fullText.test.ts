import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultAIConfig } from '../../ai/config.ts'
import { emptyKnowledgeData, KNOWLEDGE_ROOT_ID, type KnowledgeNode, type ResourceFile } from '../types/knowledge.ts'
import { buildTreeIndex } from '../utils/tree.ts'
import { searchFullText, type SearchHit } from '../services/fullText.ts'
import { askSources } from '../services/sourceAnswer.ts'

const node = (id: string, patch: Partial<KnowledgeNode> = {}): KnowledgeNode => ({
  id, parentId: KNOWLEDGE_ROOT_ID, type: 'document', title: id, order: 1, createdAt: 1, updatedAt: 1, metadata: { fileId: id }, ...patch,
})
const file = (id: string): ResourceFile => ({
  id, name: id, mimeType: '', size: 10, createdAt: 1, updatedAt: 1, localPath: '/private/path', storageKey: 'secret',
})
const tree = buildTreeIndex([...emptyKnowledgeData().nodes,
  node('笔记', { type: 'note', metadata: { noteContent: '前'.repeat(600) + '极限定义' } }),
  node('旧笔记', { archived: true, metadata: { noteContent: '极限' } }),
  node('隐藏.txt', { archived: true }), node('旧附件.txt', { parentId: '旧笔记' }),
  node('图片.png'), node('损坏.txt'), node('讲义.PDF', { title: '自定义标题' }), node('总结.md'),
])
const files = ['隐藏.txt', '旧附件.txt', '图片.png', '损坏.txt', '讲义.PDF', '总结.md', '其他库.txt'].map(file)

test('only searches reachable active sources, skips unreadable files and keeps original PDF page numbers', async () => {
  const reads: string[] = []
  const result = await searchFullText(tree, files, ' 极限 ', new AbortController().signal, async function* (source) {
    reads.push(source.id)
    if (source.id === '损坏.txt') throw new Error('missing')
    if (source.id === '讲义.PDF') {
      yield { page: 1, text: '' }
      yield { page: 2, text: '极\n限法则' }
    } else yield { text: '极限复习' }
  })
  assert.deepEqual(reads.sort(), ['损坏.txt', '讲义.PDF', '总结.md'].sort())
  assert.equal(result.skipped, 1)
  assert.equal(result.hits.length, 3)
  const note = result.hits.find(hit => hit.nodeId === '笔记')!
  assert.ok(note.snippet.includes('极限定义') && note.snippet.length < 400)
  const pdf = result.hits.find(hit => hit.page)!
  assert.equal(pdf.page, 2)
  assert.equal(pdf.file?.name, '讲义.PDF')
})

test('blank input and cancellation do not read attachments', async () => {
  let reads = 0
  async function* read() { reads++; yield { text: '极限' } }
  const controller = new AbortController()
  assert.deepEqual((await searchFullText(tree, files, ' ', controller.signal, read)).hits, [])
  controller.abort()
  await assert.rejects(searchFullText(tree, files, '极限', controller.signal, read), { name: 'AbortError' })
  assert.equal(reads, 0)
})

const hit: SearchHit = { nodeId: 'local-id', title: '讲义.PDF', file: file('讲义.PDF'), page: 8, snippet: '极限存在' }
const config = { ...defaultAIConfig, enabled: true }
const request = { config, question: '极限如何？', hits: [hit], consent: true, signal: new AbortController().signal }

test('no evidence or no consent never contacts AI', async () => {
  let calls = 0
  const transport = async () => { calls++; throw new Error() }
  assert.equal(await askSources({ ...request, hits: [] }, transport), null)
  assert.equal(await askSources({ ...request, consent: false }, transport), null)
  assert.equal(calls, 0)
})

test('only sends bounded numbered snippets and derives citations from the local hit', async () => {
  const result = await askSources({ ...request, hits: [...Array(5).fill(hit), { ...hit, snippet: '不得发送' }] }, async (_, body) => {
    const payload = JSON.stringify(body)
    assert.doesNotMatch(payload, /private|secret|local-id|讲义|不得发送/)
    assert.match(payload, /极限如何/)
    assert.match(payload, /极限存在/)
    return { choices: [{ message: { content: '{"answer":"存在","sources":[1]}' } }] }
  })
  assert.deepEqual(result, { answer: '存在', sources: [hit] })
})

test('rejects unsupported answers and invented citation numbers', async () => {
  for (const content of ['没有依据', '{"answer":"猜测","sources":[]}', '{"answer":"猜测","sources":[1,2]}']) {
    assert.equal(await askSources(request, async () => ({ choices: [{ message: { content } }] })), null)
  }
})
