import { searchTokens } from './context.js'
import { locateQuoteInChapters } from './evidence.js'

export { locateQuoteInChapters }

// V0.6-07: selection lookup for the writing studio.
// Reuses the existing blueprint characters/world, cross-chapter memory,
// analysis archive search and chapter/original text reads. No model calls,
// no new search index.

const MAX_SELECTION = 4000

const CHARACTER_FIELD_LABELS = [
  ['role', '角色'], ['identity', '身份'], ['desire', '想要'], ['need', '需要'], ['fear', '恐惧'],
  ['flaw', '弱点'], ['arc', '成长线'], ['voice', '口吻'], ['secrets', '秘密'], ['relationships', '关系'], ['notes', '补充'],
]

const WORLD_FIELD_LABELS = [
  ['setting', '世界背景'], ['rules', '世界规则'], ['locations', '地点'], ['factions', '势力'],
  ['abilities', '能力'], ['items', '物品'], ['history', '历史'], ['notes', '世界补充'],
]

const ARCHIVE_SECTION_LABELS = {
  characters: '人物', plots: '情节', world: '世界观', threads: '伏笔', timeline: '时间线', overview: '总览',
}

function oneLine(value, max = 400) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function excerptAt(text, index, length, radius = 40) {
  const source = String(text ?? '')
  const start = Math.max(0, index - radius)
  const end = Math.min(source.length, index + length + radius)
  const body = source.slice(start, end).replace(/\s+/g, ' ').trim()
  return `${start > 0 ? '…' : ''}${body}${end < source.length ? '…' : ''}`
}

function tokensForMatch(text) {
  const seen = new Set()
  const out = []
  for (const token of searchTokens(String(text ?? ''))) {
    const value = token.toLowerCase()
    if (value.length < 2 || seen.has(value)) continue
    seen.add(value)
    out.push(value)
    if (out.length >= 80) break
  }
  return out
}

function selectionChunks(selection) {
  const cleaned = String(selection ?? '').replace(/\r\n?/g, '\n').trim()
  if (!cleaned) return []
  const chunks = []
  const add = value => {
    const piece = oneLine(value, 120)
    if (piece.length < 4) return
    if (!chunks.includes(piece)) chunks.push(piece)
  }
  if (cleaned.length <= 160) add(cleaned)
  for (const part of cleaned.split(/[\n。！？!?；;]+/)) {
    add(part)
    if (chunks.length >= 4) break
  }
  if (chunks.length === 0) add(cleaned)
  return chunks.slice(0, 4)
}

function normalizeEvidence(evidence) {
  const list = Array.isArray(evidence) ? evidence : (evidence && typeof evidence === 'object' ? [evidence] : [])
  return list.filter(item => item && typeof item === 'object').slice(0, 6).map(item => ({
    chapterId: typeof item.chapterId === 'string' ? item.chapterId : '',
    quote: oneLine(item.quote, 240),
    verified: item.verified === true,
  })).filter(item => item.quote || item.chapterId)
}

function archiveQuery(selection, chapterTitle, chapterText) {
  if (selection) return oneLine(selection, 200)
  const title = oneLine(chapterTitle, 60)
  const body = oneLine(chapterText, 120)
  return `${title} ${body}`.trim()
}

export function createSelectionLookup({ store, analysis, blueprint, memory } = {}) {
  async function lookup(input = {}) {
    const workId = String(input.workId || '').trim()
    const chapterId = typeof input.chapterId === 'string' && input.chapterId.trim() ? input.chapterId.trim() : ''
    const selection = String(input.selection ?? '').replace(/\r\n?/g, '\n').trim().slice(0, MAX_SELECTION)
    const currentText = typeof input.currentText === 'string' ? input.currentText : null
    const currentDirty = input.currentDirty === true

    const opened = await store.getWork(workId)
    const work = opened.work || {}
    const ordered = (opened.chapters || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const currentChapter = ordered.find(item => item.id === chapterId) || null
    const chapterTitle = currentChapter?.title || ''

    // 1. Text sources: saved chapter text (selected version or original), the
    //    current chapter's unsaved draft if provided, and the imported original
    //    when it differs from the selected version.
    const chapterTexts = []
    for (const chapter of ordered) {
      try {
        if (chapterId && chapter.id === chapterId && currentText !== null && (currentDirty || currentText !== '')) {
          chapterTexts.push({
            chapterId: chapter.id, chapterTitle: chapter.title || '', order: chapter.order ?? 0,
            text: currentText, source: currentDirty ? 'draft' : 'draft-clean',
            sourceLabel: currentDirty ? '未保存草稿' : '当前编辑内容', versionId: null,
          })
          if (currentDirty) continue
        } else {
          const read = await store.readChapterText(workId, chapter.id)
          const source = read.source === 'original' ? 'original' : read.source === 'version' ? 'version' : 'empty'
          const sourceLabel = source === 'original' ? '导入原文' : source === 'version' ? `已保存版本 ${read.versionId || ''}`.trim() : '空白底稿'
          chapterTexts.push({
            chapterId: chapter.id, chapterTitle: chapter.title || '', order: chapter.order ?? 0,
            text: String(read.text || ''), source, sourceLabel, versionId: read.versionId || null,
          })
        }
        if (chapter.original && chapterTexts[chapterTexts.length - 1]?.source !== 'original') {
          try {
            const original = await store.readChapterText(workId, chapter.id, { versionId: 'original' })
            chapterTexts.push({
              chapterId: chapter.id, chapterTitle: chapter.title || '', order: chapter.order ?? 0,
              text: String(original.text || ''), source: 'original', sourceLabel: '导入原文', versionId: null,
            })
          } catch {}
        }
      } catch {}
    }

    // 2. Existing blueprint (characters/world) and cross-chapter memory.
    let bpState = null
    try { if (blueprint?.getState) bpState = await blueprint.getState(workId, { includeTrialText: false, trialLimit: 1, proposalLimit: 1 }) } catch {}
    const bp = bpState?.blueprint || {}
    const bpCharacters = Array.isArray(bp.characters) ? bp.characters : []
    const world = bp.world && typeof bp.world === 'object' ? bp.world : {}

    // Only the stored per-chapter records are needed here. Read them directly
    // when the memory service offers readMemory; getState would also reconcile
    // threads, load blueprint state and rebuild character snapshots for all
    // chapters, none of which the selection lookup consumes.
    let memoryRecords = []
    try {
      if (memory?.readMemory) {
        const memDoc = await memory.readMemory(workId)
        memoryRecords = ordered.map(chapter => ({
          item: { chapterId: chapter.id, title: chapter.title || '' },
          record: memDoc?.chapters?.[chapter.id] || null,
        })).filter(entry => entry.record)
      } else if (memory?.getState) {
        const memState = await memory.getState(workId, { includeAll: true })
        const memoryChapters = Array.isArray(memState?.chapters) ? memState.chapters : []
        memoryRecords = memoryChapters.map(item => ({ item, record: item?.record || null })).filter(entry => entry.record)
      }
    } catch {}

    // 3. Candidate characters: names in the selection, names in archive
    //    character entries, or (no selection, current chapter mode) names that
    //    actually appear in the current chapter text.
    const currentBody = chapterTexts.filter(item => item.chapterId === chapterId).map(item => item.text).join('\n')
    const selectedText = selection.toLowerCase()
    const statesByName = new Map()
    for (const { item, record } of memoryRecords) {
      for (const entry of record.characters || []) {
        const name = oneLine(entry?.name, 60)
        if (!name) continue
        if (!statesByName.has(name)) statesByName.set(name, [])
        statesByName.get(name).push({ item, record, entry })
      }
    }
    const names = new Map()
    const addName = (rawName, reason) => {
      const name = oneLine(rawName, 60)
      if (!name) return
      const existing = names.get(name) || { name, reasons: [] }
      if (reason && !existing.reasons.includes(reason)) existing.reasons.push(reason)
      names.set(name, existing)
    }
    if (selection) {
      for (const character of bpCharacters) {
        const name = oneLine(character?.name, 60)
        if (name && selectedText.includes(name.toLowerCase())) addName(name, '选段提到')
      }
      for (const [name, states] of statesByName) {
        if (!selectedText.includes(name.toLowerCase())) continue
        for (const { item, record } of states) addName(name, `前情提到（${item.chapterId || record.chapterId || ''}）`)
      }
    } else {
      const haystack = currentBody.toLowerCase()
      const known = new Set([...bpCharacters.map(character => oneLine(character?.name, 60)), ...statesByName.keys()])
      const counts = []
      for (const name of known) {
        if (!name) continue
        let count = 0
        let from = 0
        const needle = name.toLowerCase()
        while (count < 20) {
          const at = haystack.indexOf(needle, from)
          if (at < 0) break
          count += 1
          from = at + needle.length
        }
        if (count > 0) counts.push({ name, count })
      }
      counts.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      for (const entry of counts.slice(0, 6)) addName(entry.name, '当前章出现')
    }

    // 4. Existing archive search (no new index, no model call).
    const archive = { hits: [], coverage: null, honestNote: '', available: false }
    const query = archiveQuery(selection, chapterTitle, currentBody)
    if (query && analysis?.searchArchive) {
      try {
        const result = await analysis.searchArchive(workId, query, { limit: 8 })
        archive.available = true
        archive.coverage = result?.coverage || null
        archive.honestNote = typeof result?.honestNote === 'string' ? result.honestNote : ''
        archive.hits = (Array.isArray(result?.hits) ? result.hits : []).map(hit => ({
          type: hit.type || 'archive',
          section: hit.section || '',
          sectionLabel: ARCHIVE_SECTION_LABELS[hit.section] || (hit.type === 'chapter' ? '逐章分析' : hit.type === 'deepRead' ? '细读' : '档案'),
          title: oneLine(hit.title || hit.chapterTitle || '', 80),
          text: oneLine(hit.text || hit.summary || '', 600),
          chapterId: hit.chapterId || '',
          chapterTitle: hit.chapterTitle || hit.title || '',
          evidence: normalizeEvidence(hit.evidence),
        })).filter(hit => hit.title || hit.text)
        for (const hit of archive.hits) {
          if (hit.type === 'archive' && hit.section === 'characters' && hit.title) addName(hit.title, '拆书档案')
        }
      } catch {
        archive.available = false
      }
    }

    // 5. Character details: blueprint fields + memory states with chapter refs.
    const characters = []
    for (const { name, reasons } of names.values()) {
      const bpChar = bpCharacters.find(character => oneLine(character?.name, 60) === name) || null
      const fields = []
      if (bpChar) {
        for (const [key, label] of CHARACTER_FIELD_LABELS) {
          const value = oneLine(bpChar[key], 300)
          if (value) fields.push({ key, label, value })
        }
      }
      const memoryStates = (statesByName.get(name) || []).slice(0, 8).map(({ item, record, entry }) => ({
        chapterId: record.chapterId || item.chapterId || '',
        chapterTitle: record.title || item.title || '',
        state: oneLine(entry.state, 260), knowledge: oneLine(entry.knowledge, 260),
        relationships: oneLine(entry.relationships, 220), quote: oneLine(entry.source?.quote || entry.quote, 160),
        versionId: entry.source?.versionId || record.versionId || '',
      }))
      if (fields.length === 0 && memoryStates.length === 0 && !reasons.some(reason => reason === '选段提到' || reason === '当前章出现')) continue
      characters.push({ name, reasons, fields, memory: memoryStates })
    }

    // 6. Settings: blueprint world fields + memory world facts, matched by the
    //    same keyword tokens the context service uses.
    const settingTokens = tokensForMatch(selection || `${chapterTitle} ${oneLine(currentBody, 400)}`)
    const settings = []
    if (settingTokens.length > 0) {
      const addWorld = (label, value) => {
        const lower = value.toLowerCase()
        const token = settingTokens.find(item => lower.includes(item))
        if (token) settings.push({ kind: 'world', label, text: excerptAt(value, lower.indexOf(token), token.length, 100), source: '世界设定' })
      }
      for (const [key, label] of WORLD_FIELD_LABELS) addWorld(label, String(world[key] || ''))
      for (const item of (Array.isArray(world.custom) ? world.custom : [])) {
        addWorld(item?.title || '自定义设定', [item?.title, item?.content].filter(Boolean).join('：'))
      }
      for (const { item, record } of memoryRecords) {
        for (const fact of record.worldFacts || []) {
          const body = String(fact?.text || fact?.fact || fact?.summary || '')
          if (!body) continue
          const lower = body.toLowerCase()
          if (!settingTokens.some(token => lower.includes(token))) continue
          settings.push({
            versionId: fact.source?.versionId || record.versionId || '', itemId: fact.id || '',
            kind: 'memory', label: '前情世界事实', text: oneLine(body, 280), source: '前情整理',
            chapterId: record.chapterId || item.chapterId || '', chapterTitle: record.title || item.title || '',
            quote: oneLine(fact?.source?.quote || fact?.quote || '', 160),
          })
          if (settings.length >= 14) break
        }
        if (settings.length >= 14) break
      }
    }

    // 7. Text occurrences: selected passages and candidate character names,
    //    each with chapter/version/source and a quotable excerpt.
    const probes = []
    for (const chunk of selectionChunks(selection)) probes.push({ text: chunk, kind: 'selection' })
    for (const { name } of names.values()) probes.push({ text: name, kind: 'character', character: name })
    const MAX_OCCURRENCES = 16
    const occurrences = []
    const chapterOrder = new Map(ordered.map((chapter, index) => [chapter.id, index]))
    for (const record of chapterTexts) {
      if (!record.text) continue
      const haystack = record.text.toLowerCase()
      for (const probe of probes) {
        const needle = probe.text.toLowerCase()
        if (!needle) continue
        let from = 0
        let count = 0
        while (count < 2 && occurrences.length < MAX_OCCURRENCES) {
          const at = haystack.indexOf(needle, from)
          if (at < 0) break
          from = at + needle.length
          const overlaps = occurrences.some(item => item.chapterId === record.chapterId && item.source === record.source
            && at < item.start + item.length && item.start < at + needle.length)
          if (overlaps) continue
          const matchedText = record.text.slice(at, at + probe.text.length)
          occurrences.push({
            chapterId: record.chapterId, chapterTitle: record.chapterTitle, order: record.order,
            source: record.source, sourceLabel: record.sourceLabel, versionId: record.versionId,
            start: at, length: matchedText.length, quote: excerptAt(record.text, at, matchedText.length, 38),
            matched: oneLine(matchedText, 40), kind: probe.kind,
            locator: {
              chapterId: record.chapterId, chapterTitle: record.chapterTitle, source: 'text',
              versionId: record.versionId, field: '', start: at, length: matchedText.length,
              quote: matchedText, verified: true, statusLabel: '已核对：正文逐字命中',
            },
            ...(probe.character ? { character: probe.character } : {}),
          })
          count += 1
        }
        if (occurrences.length >= MAX_OCCURRENCES) break
      }
      if (occurrences.length >= MAX_OCCURRENCES) break
    }
    occurrences.sort((a, b) => (chapterOrder.get(a.chapterId) ?? 0) - (chapterOrder.get(b.chapterId) ?? 0) || a.start - b.start)

    const coverageNote = archive.honestNote || (archive.available ? '' : '原书分析暂时没有可用结果；以下只基于人物/设定资料、前情和正文/原文检索。')
    const hasResults = characters.length > 0 || settings.length > 0 || archive.hits.length > 0 || occurrences.length > 0
    const notes = []
    if (!archive.available) notes.push('拆书档案暂无结果，未使用任何模型或新的检索索引。')
    return {
      workId, workTitle: work.title || '', chapterId, chapterTitle,
      query: selection ? oneLine(selection, 140) : '', selectionLength: selection.length,
      characters: characters.slice(0, 12), settings, archiveHits: archive.hits, occurrences,
      coverage: archive.coverage, coverageNote, hasResults, notes,
      emptyNote: hasResults ? '' : `没有在现有档案、人物/设定资料和正文/原文里找到与${selection ? '这段选段' : '当前章'}相关的内容。`,
    }
  }

  return { lookup }
}
