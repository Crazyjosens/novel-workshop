import { reconcileForeshadowing } from './memory.js'

export function selection(chapter) {
  return chapter.selectedVersionId ? 'version:' + chapter.selectedVersionId : chapter.original ? 'original' : 'empty'
}

export function createFocus() {
  const sessions = new Map()
  return {
    report({ session, seq, workId, chapterId, versionKey, dirty, closed }) {
      if (!session || !Number.isSafeInteger(seq) || seq <= sessions.get(session)?.seq) return
      sessions.set(session, { session, seq, workId, chapterId, versionKey, dirty, closed, at: Date.now() })
      for (const [id, row] of sessions) if (Date.now() - row.at > 60000) sessions.delete(id)
    },
    read(workId) {
      const live = [...sessions.values()].filter(row => !row.closed && Date.now() - row.at < 25000)
      return live.length === 1 && live[0].workId === workId ? live[0] : 'unknown'
    },
  }
}

function versions(chapter) {
  return chapter.versions.map(({ id, kind, source, baseVersionKey, provenance, wordCount }) => ({
    id, kind, source, baseVersionKey, wordCount, selected: id === chapter.selectedVersionId,
    ...(source === 'external-mcp' ? { provenance } : {}),
  }))
}

function boundary(text, n) {
  if (!Number.isInteger(n) || n < 0 || n > text.length || /[\uDC00-\uDFFF]/.test(text[n] || '')) throw Error('范围无效或拆分表情')
}

export function revise(text, edits) {
  if (!Array.isArray(edits) || !edits.length || edits.length > 100) throw Error('需要1至100处修改')
  const paragraphs = [...text.matchAll(/[^\n]+/g)].filter(m => m[0].trim())
  const spans = edits.map(({ original, replacement, first, last }) => {
    if (typeof original !== 'string' || !original.trim() || typeof replacement !== 'string') throw Error('请提供原文及替换内容')
    if (!original.isWellFormed() || !replacement.isWellFormed() || replacement.includes('\r')) throw Error('请使用完整字符和 LF 换行')
    let start = text.indexOf(original)
    if (first != null || last != null) {
      if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first || last > paragraphs.length) throw Error('非空段范围无效')
      start = paragraphs[first - 1].index
      const end = paragraphs[last - 1]
      if (text.slice(start, end.index + end[0].length) !== original) throw Error('段落原文不符')
    } else if (start < 0 || text.indexOf(original, start + 1) >= 0) throw Error('锚点缺失或不唯一')
    return { start, end: start + original.length, replacement }
  }).sort((a, b) => b.start - a.start)
  let limit = text.length
  for (const { start, end, replacement } of spans) {
    if (end > limit) throw Error('修改范围重叠')
    text = text.slice(0, start) + replacement + text.slice(end)
    limit = start
  }
  return text
}

function difference(a, b) {
  let start = 0, suffix = 0
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++
  if (/[\uDC00-\uDFFF]/.test(a[start] || '')) start--
  while (suffix < Math.min(a.length, b.length) - start && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++
  if (/[\uDC00-\uDFFF]/.test(a[a.length - suffix] || '')) suffix--
  return { start, suffix, before: a.slice(start, a.length - suffix), after: b.slice(start, b.length - suffix) }
}

export async function inspectChapter({ store, memory, blueprint, focus, workId }, name, args) {
  const { work, chapters } = await store.getWork(workId)
  const ui = focus?.read(workId) || 'unknown'
  if (name === 'nw_locate') {
    const limit = args.limit ?? (chapters.length > 50 ? 10 : 50)
    const start = args.start ?? Math.max(0, chapters.length - limit)
    if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(start) || start < 0)
      throw Error('目录 start 从 0 开始，limit 必须为正整数')
    const page = chapters.slice(start, start + limit)
    return {
      workId, title: work.title, current: work.selectedChapterId || null, focus: ui,
      total: chapters.length, start, partial: page.length !== chapters.length,
      chapters: page.map(c => ({ id: c.id, title: c.title, selected: selection(c),
        candidates: versions(c).filter(v => v.provenance && !v.selected).map(v => v.id) })),
      recentJobs: (await store.listJobs(workId, 20)).map(({ chapterId, jobId, status, versionId }) => ({ chapterId, jobId, status, versionId })),
      pendingProposalIds: await blueprint.pendingIds(workId),
      maintenance: await memory?.selectionTasks?.(workId), discussion: 'unknown', approval: '按章查 nw_materials',
    }
  }
  const index = chapters.findIndex(c => c.id === args.chapterId)
  const offset = args.offset ?? 0
  if (index < 0 || ![-1, 0, 1].includes(offset) || (offset && name !== 'nw_read')) throw Error('章节或偏移无效')
  const chapter = chapters[index + offset]
  if (!chapter) throw Error('没有相邻章节')
  const chapterId = chapter.id
  const read = versionId => store.readChapterText(workId, chapterId, { versionId, opened: { work, chapters } })
  if (name === 'nw_read') {
    const { text, source, versionId } = await read(args.versionId)
    let start = args.tail === undefined ? args.start ?? 0 : Math.max(0, text.length - args.tail)
    if (args.tail !== undefined && /[\uDC00-\uDFFF]/.test(text[start] || '')) start--
    const end = args.end ?? text.length
    boundary(text, start)
    boundary(text, end)
    if (start > end || (args.tail !== undefined && (!Number.isInteger(args.tail) || args.tail < 1 || args.start != null || args.end != null))) throw Error('选段无效')
    return { workId, chapterId, source, versionId, start, end, length: text.length, truncated: start > 0 || end < text.length, text: text.slice(start, end) }
  }
  if (name === 'nw_compare') {
    const result = { workId, chapterId, selected: selection(chapter), versions: versions(chapter) }
    if (args.from || args.to) {
      if (!args.from || !args.to) throw Error('需提供两个版本')
      result.diff = difference((await read(args.from)).text, (await read(args.to)).text)
    }
    return result
  }
  if (name === 'nw_materials') {
    const plan = await blueprint.getWritingInputs(workId, { chapterId, preserveAuthorText: true })
    const state = await memory.getState(workId, { chapterId })
    const prior = await memory.priorRecordsFor(workId, chapterId)
    const pending = new Set(await blueprint.pendingIds(workId))
    const needsVerification = prior.filter(r => r.needsRecheck).map(r => r.chapterId)
    return { workId, chapterId, canonicalOutline: plan.chapterOutline, approval: plan.approval || 'unknown',
      prior: prior.map(({ chapterId, versionId, summary, authorEdited }) => ({ chapterId, versionId, summary, authorEdited })),
      needsVerification, derived: { characters: state.characterSnapshots, facts: state.objectiveFacts, readerKnown: state.readerKnown,
        threads: reconcileForeshadowing(prior).threads.filter(t => ['open','deferred'].includes(t.status)) },
      verifyFromText: state.chapters.slice(0, index).filter(c => c.status !== 'done' || c.needsRecheck || c.versionId !== c.currentVersion).map(c => c.chapterId),
      pending: state.canonProposals.filter(p => p.chapterId === chapterId && pending.has(p.proposalId)).map(p => p.proposalId), later: 'excluded', warnings: state.characterWarnings }
  }
  if (name === 'nw_select') {
    if (args.authorConfirmed !== true || typeof args.expected !== 'string' || typeof args.versionId !== 'string' || !args.versionId) throw Error('需作者明确指定目标及当前稿')
    if (ui.chapterId === chapterId && ui.dirty) throw Error('当前章存在未保存草稿')
    if (args.versionId === 'original' && !chapter.original || args.versionId === 'empty' && chapter.original) throw Error('底稿类型不匹配')
    const id = ['empty','original'].includes(args.versionId) ? null : args.versionId
    const saved = await store.selectVersion(workId, chapterId, id, args.expected)
    const selected = selection(saved.chapter)
    const memorySync = await memory.enqueueSelection(workId, chapterId, selected).catch(() => ({ status: 'failed' }))
    return { workId, chapterId, selected, memorySync, focus: ui }
  }
  throw Error('未知操作')
}
