import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { WorkshopError, errorInfo, errorText } from './errors.js'
import { callStageModel, parseJsonObject } from './llm-call.js'
import { KeyedMutex, clampInteger, normalizeText, nowIso, readJson, writeJsonAtomic } from './util.js'

export const MEMORY_SECTIONS = Object.freeze(['events', 'characters', 'timeline', 'worldFacts', 'foreshadowing', 'reveals', 'unresolved'])
export const MEMORY_LIMITS = Object.freeze({
  summary: 1200, events: 10, characters: 10, timeline: 8, worldFacts: 10,
  foreshadowing: 10, reveals: 8, unresolved: 10, canonSignals: 5,
})

const SYSTEM_PROMPT = [
  '你是中文小说工作室的跨章记忆维护员。你的任务只是把已写正文整理为后续写作可查的记忆，不评价文笔，不续写。',
  '只记录正文实际写出或明确支持的事实。不要补写没发生的情节，不要把章纲意图当成已发生事实。',
  '每条重要事实尽量从正文逐字摘出一小段作 quote；找不到逐字依据时不填 quote。',
  '如正文出现与给定正式设定、人物或主线明显冲突的重大新设定/变更，放到 canonSignals，供作者决定，不要自行改写设定。',
  '只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。',
].join('\n')

function sha1(value, length = 12) {
  return createHash('sha1').update(String(value ?? '')).digest('hex').slice(0, length)
}

function textOf(value, max = 400) {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}

function compact(value) {
  return String(value ?? '').replace(/[\s"'“”‘’「」『』…—\-]/g, '')
}

function hashText(text) {
  return createHash('sha256').update(normalizeText(text)).digest('hex').slice(0, 24)
}

function versionKeyOf(read) {
  return read.versionId || (read.source === 'original' ? 'original' : '')
}

function publicId(value) {
  return /^[a-zA-Z0-9_-]+$/.test(String(value || '')) ? String(value) : ''
}

function cleanQuote(quote, text) {
  const raw = textOf(quote, 160)
  if (!raw) return null
  const haystack = compact(text)
  const tries = [raw, raw.replace(/^[「『“"']+|[」』”"']+$/g, '').replace(/^…+|…+$/g, '')]
  const trimmed = tries[1]
  if (trimmed.length >= 6) tries.push(trimmed)
  if (trimmed.length >= 12) tries.push(trimmed.slice(0, 24), trimmed.slice(0, 16))
  for (const candidate of tries) {
    const needle = compact(candidate)
    if (needle.length >= 4 && haystack.includes(needle)) return candidate
  }
  return null
}

function sourceOf({ chapterId, versionId, text, quote, fallbackQuote = '' }) {
  const verified = cleanQuote(quote || fallbackQuote, text)
  return {
    chapterId,
    versionId: versionId || '',
    verified: Boolean(verified),
    ...(verified ? { quote: verified } : {}),
    ...(!verified && (quote || fallbackQuote) ? { quoteRejected: true } : {}),
  }
}

function makeItem(section, raw, ctx) {
  const base = { id: '', origin: ctx.origin || 'ai' }
  let item
  if (typeof raw === 'string') {
    const value = raw.trim()
    if (!value) return null
    if (section === 'characters') {
      const parts = value.split(/[｜|]/).map(part => part.trim())
      const looksStructured = parts.length > 1
      item = looksStructured
        ? { ...base, name: parts[0] || '', state: parts[1] || '', knowledge: parts[2] || '', relationships: parts.slice(3).join('；') }
        : { ...base, name: value, state: '', knowledge: '', relationships: '' }
    } else if (section === 'timeline') {
      const parts = value.split(/[｜|]/).map(part => part.trim())
      item = parts.length > 1 ? { ...base, time: parts[0], text: parts.slice(1).join('｜') } : { ...base, time: '', text: value }
    } else if (section === 'foreshadowing') {
      const resolved = /^\[(已收束|收束|resolved)\]/i.test(value)
      item = { ...base, text: value.replace(/^\[(已收束|收束|resolved)\]\s*/i, ''), status: resolved ? 'resolved' : 'open' }
    } else if (section === 'canonSignals') {
      item = { ...base, kind: 'outline', summary: value, reason: '' }
    } else {
      item = { ...base, text: value }
    }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    item = { ...base, ...raw }
  } else {
    return null
  }

  const quote = textOf(raw && typeof raw === 'object' ? raw.quote : '', 160)
  if (section === 'characters') {
    const name = textOf(item.name, 60)
    if (!name) return null
    const out = {
      ...base,
      name,
      state: textOf(item.state, 800),
      knowledge: textOf(item.knowledge, 1000),
      relationships: textOf(item.relationships, 800),
    }
    const source = ctx.author
      ? { chapterId: ctx.chapterId, versionId: ctx.versionId || '', verified: false, note: '作者纠正' }
      : sourceOf({ chapterId: ctx.chapterId, versionId: ctx.versionId, text: ctx.text, quote })
    out.source = source
    out.id = `m_${ctx.chapterId}_char_${sha1(`${name}|${out.state}|${out.knowledge}|${out.relationships}`, 10)}`
    return out
  }
  if (section === 'canonSignals') {
    const summary = textOf(item.summary, 400)
    if (!summary) return null
    const out = {
      ...base,
      kind: ['world', 'outline', 'character'].includes(item.kind) ? item.kind : 'outline',
      summary,
      reason: textOf(item.reason, 400),
      source: ctx.author
        ? { chapterId: ctx.chapterId, versionId: ctx.versionId || '', verified: false, note: '作者纠正' }
        : sourceOf({ chapterId: ctx.chapterId, versionId: ctx.versionId, text: ctx.text, quote }),
    }
    out.id = `m_${ctx.chapterId}_canon_${sha1(`${out.kind}|${out.summary}`, 10)}`
    return out
  }
  const text = textOf(item.text, section === 'events' ? 360 : 400)
  if (!text) return null
  const out = { ...base, text }
  if (section === 'timeline') out.time = textOf(item.time, 80)
  if (section === 'foreshadowing') out.status = item.status === 'resolved' ? 'resolved' : 'open'
  out.source = ctx.author
    ? { chapterId: ctx.chapterId, versionId: ctx.versionId || '', verified: false, note: '作者纠正' }
    : sourceOf({ chapterId: ctx.chapterId, versionId: ctx.versionId, text: ctx.text, quote })
  out.id = `m_${ctx.chapterId}_${section}_${sha1(`${section}|${text}|${out.source.quote || ''}`, 10)}`
  return out
}

function dedupeItems(items) {
  const seen = new Set()
  const out = []
  for (const item of items) {
    if (!item) continue
    const key = item.name
      ? `char:${item.name}:${item.state}:${item.knowledge}:${item.relationships}`
      : `${item.text}:${item.time || ''}:${item.status || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

function sanitizeList(section, raw, ctx) {
  const limit = MEMORY_LIMITS[section] || 8
  const list = Array.isArray(raw) ? raw.slice(0, limit * 2) : []
  return dedupeItems(list.map(entry => makeItem(section, entry, ctx))).slice(0, limit)
}

function emptyRecord(chapterId, title = '', order = 0) {
  return {
    chapterId,
    title,
    order,
    versionId: '',
    versionKind: '',
    textHash: '',
    status: 'empty',
    summary: '',
    events: [],
    characters: [],
    timeline: [],
    worldFacts: [],
    foreshadowing: [],
    reveals: [],
    unresolved: [],
    canonSignals: [],
    proposalIds: [],
    authorEdited: false,
    confirmed: false,
    needsRecheck: false,
    staleReason: '',
    error: null,
    extractedAt: null,
    model: null,
    usage: null,
    updatedAt: null,
  }
}

function normalizeRecord(record) {
  const base = emptyRecord(record?.chapterId || '')
  const out = { ...base, ...(record && typeof record === 'object' ? record : {}) }
  for (const section of MEMORY_SECTIONS) out[section] = Array.isArray(out[section]) ? out[section] : []
  out.canonSignals = Array.isArray(out.canonSignals) ? out.canonSignals : []
  out.proposalIds = Array.isArray(out.proposalIds) ? out.proposalIds : []
  return out
}

function briefRecord(record) {
  if (!record) return null
  const counts = {}
  for (const section of MEMORY_SECTIONS) counts[section] = (record[section] || []).length
  return {
    chapterId: record.chapterId,
    title: record.title || '',
    order: record.order || 0,
    versionId: record.versionId || '',
    versionKind: record.versionKind || '',
    status: record.status || 'empty',
    summary: record.summary || '',
    authorEdited: record.authorEdited === true,
    confirmed: record.confirmed === true,
    needsRecheck: record.needsRecheck === true,
    staleReason: record.staleReason || '',
    error: record.error || null,
    counts,
    proposalIds: record.proposalIds || [],
    extractedAt: record.extractedAt || null,
    updatedAt: record.updatedAt || null,
  }
}

function compactBlueprintDigest(state) {
  const bp = state?.blueprint || {}
  const p = bp.positioning || {}
  const w = bp.world || {}
  const o = bp.outline || {}
  const lines = []
  const push = (label, value) => { if (typeof value === 'string' && value.trim()) lines.push(`${label}：${value.trim().slice(0, 800)}`) }
  push('作品定位', p.genre)
  push('基调', p.tone)
  push('主题', p.themes)
  push('主角追求', p.protagonistPursuit)
  push('核心矛盾', p.coreConflict)
  push('一句话故事', p.logline || o.logline)
  push('主线', o.mainline)
  push('结局倾向', o.ending || p.endingTendency)
  push('世界硬规则', w.rules)
  push('势力', w.factions)
  push('世界补充', w.notes)
  const chars = Array.isArray(bp.characters) ? bp.characters.slice(0, 12) : []
  if (chars.length) {
    lines.push('主要人物：' + chars.map(item => `${item.name}${item.identity ? `（${item.identity}）` : ''}${item.voice ? ` 口吻：${String(item.voice).slice(0, 80)}` : ''}`).join('；'))
  }
  return lines.join('\n').slice(0, 5000)
}

function priorDigest(records) {
  const ordered = (records || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0))
  const recent = ordered.slice(-3)
  const parts = []
  for (const rec of recent) {
    parts.push(`【${rec.chapterId} ${rec.title || ''}】（${rec.versionId || '当前稿'}）摘要：${String(rec.summary || '').slice(0, 500)}`)
    const events = (rec.events || []).slice(0, 4).map(item => item.text).filter(Boolean)
    if (events.length) parts.push(`  重要事件：${events.join('；')}`)
  }
  const open = []
  const unresolved = []
  const characters = new Map()
  for (const rec of ordered) {
    for (const item of rec.foreshadowing || []) {
      if (item.status === 'open') open.push(`[${rec.chapterId}] ${item.text}`)
    }
    for (const item of (rec.unresolved || []).slice(0, 3)) unresolved.push(`[${rec.chapterId}] ${item.text}`)
    for (const item of rec.characters || []) {
      if (item.name) characters.set(item.name, `[${rec.chapterId}] ${item.name}：状态 ${item.state || '未记'}；所知 ${item.knowledge || '无新增'}；关系 ${item.relationships || '无变化'}`)
    }
  }
  if (ordered.length) {
    parts.push('【已埋下且未收束的伏笔】' + (open.length ? '\n' + open.slice(-10).join('\n') : '无'))
    parts.push('【人物最近状态】' + (characters.size ? '\n' + [...characters.values()].slice(-10).join('\n') : '无'))
    parts.push('【仍未解决】' + (unresolved.length ? '\n' + unresolved.slice(-6).join('\n') : '无'))
  }
  return parts.join('\n').slice(0, 7000)
}

function buildPrompt({ work, chapter, chapterOutline, text, versionId, state, priorRecords, truncated = false }) {
  const outline = chapterOutline || {}
  const outlineText = [
    ['本章概要', outline.summary], ['本章目标', outline.goal], ['人物行动', outline.action],
    ['动机', outline.motivation], ['冲突', outline.conflict], ['因果', outline.causality],
    ['关系变化', outline.relationships], ['读者已知', outline.readerKnown], ['暂缓揭晓', outline.deferredReveal],
    ['必要承接', outline.continuity], ['章内约束', outline.constraints],
  ].filter(([, value]) => typeof value === 'string' && value.trim())
    .map(([label, value]) => `${label}：${value.trim().slice(0, 500)}`).join('\n')
  const body = normalizeText(text)
  const shown = body.length > 16000 ? body.slice(0, 16000) : body
  return [
    `【作品】《${work.title}》${work.author ? `，作者：${work.author}` : ''}`,
    work.storyRequirements?.trim() ? `【故事要求】\n${work.storyRequirements.trim().slice(0, 2000)}` : '',
    `【正式设定与主线摘要】\n${compactBlueprintDigest(state)}`,
    outlineText ? `【本章正式章纲】\n${outlineText}` : '【本章正式章纲】未填写',
    `【前章记忆（截至本章之前）】\n${priorDigest(priorRecords) || '（暂无前章记忆）'}`,
    `【本章正文（${versionId || '当前稿'}，${body.length} 字${truncated ? '，为提取而截取前 16000 字' : ''}）】\n${shown}`,
    '【任务】提取本章摘要、重要事件、人物状态/所知/关系、时间线、世界事实、伏笔、已揭晓和未解决事件，以及与正式设定/主线明显冲突的重大变更信号。',
    '【JSON 结构】\n' + JSON.stringify({
      summary: '150–300 字，写清本章实际发生了什么与结果',
      events: [{ text: '重要事件', importance: 'high 或 normal', quote: '正文逐字摘句（≤60字）' }],
      characters: [{ name: '规范姓名', state: '本章结束时状态/位置/情绪', knowledge: '本章新得知或确认的事', relationships: '本章关系变化', quote: '正文依据' }],
      timeline: [{ time: '故事内时间', text: '事件', quote: '正文依据' }],
      worldFacts: [{ text: '后续需要遵守的世界/物件/规则事实', quote: '正文依据' }],
      foreshadowing: [{ text: '埋下或收束的伏笔', status: 'open 或 resolved', quote: '正文依据' }],
      reveals: [{ text: '本章向读者揭晓的信息', quote: '正文依据' }],
      unresolved: [{ text: '悬而未决的问题/承诺/威胁', quote: '正文依据' }],
      canonSignals: [{ kind: 'world 或 outline 或 character', summary: '重大新设定或主线变更', reason: '为什么与正式资料冲突或需要作者决定', quote: '正文依据' }],
    }, null, 2),
    '数量上限：events 6、characters 6、timeline 4、worldFacts 5、foreshadowing 5、reveals 4、unresolved 5、canonSignals 3。没有就空数组。',
  ].filter(Boolean).join('\n\n')
}

export function createMemoryService({ store, models, blueprint }) {
  const memoryLocks = new KeyedMutex()
  const memoryDir = workId => join(store.workDir(workId), 'memory')
  const memoryFile = workId => join(memoryDir(workId), 'memory.json')
  const batchFile = (workId, batchId) => join(store.workDir(workId), 'batches', `${batchId}.json`)

  async function readMemory(workId) {
    const raw = await readJson(memoryFile(workId), null)
    const chapters = {}
    if (raw && raw.chapters && typeof raw.chapters === 'object') {
      for (const [chapterId, record] of Object.entries(raw.chapters)) chapters[chapterId] = normalizeRecord(record)
    }
    return {
      schemaVersion: 1,
      updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : null,
      chapters,
      proposals: Array.isArray(raw?.proposals) ? raw.proposals : [],
    }
  }

  async function writeMemory(workId, doc) {
    doc.updatedAt = nowIso()
    await writeJsonAtomic(memoryFile(workId), doc)
  }

  async function readBatchDoc(workId, batchId) {
    const id = publicId(batchId)
    if (!id) return null
    return await readJson(batchFile(workId, id), null)
  }

  async function effectiveRead(workId, chapterId, versionId) {
    if (versionId) return await store.readChapterText(workId, chapterId, { versionId })
    return await store.readChapterText(workId, chapterId)
  }

  async function readChapterOutline(workId, chapterId) {
    try {
      const state = await blueprint.getState(workId, { includeTrialText: false, proposalLimit: 5, trialLimit: 1 })
      return { state, outline: state?.blueprint?.chapterOutlines?.[chapterId] || null }
    } catch {
      return { state: null, outline: null }
    }
  }

  async function priorRecordsFor(workId, chapterId, options = {}) {
    const opened = await store.getWork(workId)
    const ordered = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const index = ordered.findIndex(item => item.id === chapterId)
    if (index <= 0) return []
    const mem = await readMemory(workId)
    const records = { ...mem.chapters }
    if (options.batchId) {
      const batch = await readBatchDoc(workId, options.batchId)
      const working = batch?.workingMemory?.chapters
      if (working && typeof working === 'object') {
        for (const [id, record] of Object.entries(working)) {
          if (record && record.status === 'done' && typeof record.summary === 'string') records[id] = normalizeRecord(record)
        }
      }
    }
    const out = []
    for (const chapter of ordered.slice(0, index)) {
      const record = records[chapter.id]
      if (!record || record.status !== 'done' || !record.summary) continue
      out.push({ ...record, chapterId: chapter.id, title: chapter.title || record.title || '', order: chapter.order ?? record.order ?? 0 })
    }
    // Batch working memory entries for chapters outside the formal range still
    // belong to this work only; records map is per-work by construction.
    return out
  }

  function markDownstream(recordMap, chapterId, chapterOrder, currentRecord, reason) {
    let changed = 0
    for (const [id, record] of Object.entries(recordMap)) {
      if (!record || id === chapterId) continue
      const order = Number(record.order) || 0
      if (!order || order <= (Number(chapterOrder) || 0)) continue
      record.needsRecheck = true
      record.staleReason = `前章 ${chapterId} 的正文/记忆已更新（${reason || '当前有效版本变化'}），请核对本章承接的人物状态、事实与伏笔；后文正文未被删除。`
      changed += 1
    }
    return changed
  }

  async function raiseCanonProposals(workId, memoryDoc, record, signals) {
    const proposalIds = Array.isArray(record.proposalIds) ? [...record.proposalIds] : []
    for (const signal of signals || []) {
      const signature = sha1(`${record.chapterId}|${record.versionId}|${signal.kind}|${signal.summary}`, 20)
      const existing = (memoryDoc.proposals || []).find(item => item.signature === signature)
      if (existing) {
        if (existing.proposalId && !proposalIds.includes(existing.proposalId)) proposalIds.push(existing.proposalId)
        continue
      }
      try {
        const result = await blueprint.propose(workId, {
          title: `记忆发现：${signal.summary.slice(0, 60)}`,
          kind: 'direction',
          summary: signal.summary,
          rationale: signal.reason || `正文记忆提取发现与正式设定/主线可能不一致的重大内容。出处：${signal.source?.chapterId || record.chapterId}${signal.source?.quote ? `「${signal.source.quote}」` : ''}`,
          consequences: '仅作为待确认提议，不会自动改写世界观、人物、总纲或章纲。若作者同意，请在“故事蓝图”中明确要修改的正式字段后再处理。',
          changes: {},
          questions: ['是否据此修改正式设定或主线？如同意，需要修改哪些字段？'],
        })
        const proposalId = result?.proposal?.id || ''
        if (proposalId) {
          proposalIds.push(proposalId)
          memoryDoc.proposals = Array.isArray(memoryDoc.proposals) ? memoryDoc.proposals : []
          memoryDoc.proposals.push({
            signature, proposalId, chapterId: record.chapterId, versionId: record.versionId,
            kind: signal.kind, summary: signal.summary, createdAt: nowIso(),
          })
        }
      } catch (error) {
        record.proposalError = errorText(error)
      }
    }
    record.proposalIds = [...new Set(proposalIds)]
  }

  /**
   * Extract a structured memory record from chapter text. Never writes the
   * formal memory file itself; callers decide formal vs batch working memory.
   */
  async function extractRecord({ workId, chapterId, text, versionId, versionKind = '', priorRecords = null, raiseProposals = false, onRecord = null }) {
    const opened = await store.getWork(workId)
    const chapter = opened.chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const body = normalizeText(text)
    if (!body.trim()) throw new WorkshopError('memory-empty-text', '章节没有正文，不能提取记忆。')
    const { state, outline } = await readChapterOutline(workId, chapterId)
    const priors = priorRecords || await priorRecordsFor(workId, chapterId)
    const prompt = buildPrompt({
      work: opened.work, chapter, chapterOutline: outline, text: body, versionId,
      state, priorRecords: priors, truncated: body.length > 16000,
    })
    // Reasoning-capable models may spend a large part of the budget before
    // emitting the JSON; keep generous headroom so extraction is not truncated.
    const maxTokens = clampInteger(5000 + Math.min(3000, body.length * 0.3), 5000, 10000, 6000)
    const result = await callStageModel({ models, stage: 'memory', system: SYSTEM_PROMPT, prompt, maxTokens })
    try {
      await store.appendUsageRecord({
        at: nowIso(), workId, chapterId, jobId: '', attempt: 1,
        provider: result.route.provider, model: result.route.model,
        status: 'done', finishKind: result.finishKind || 'stop', usage: result.usage,
        stage: 'memory',
      })
    } catch {}
    const parsed = parseJsonObject(result.text, 'memory-format')
    const summary = textOf(parsed.summary, MEMORY_LIMITS.summary)
    if (!summary) throw new WorkshopError('memory-format', '记忆模型没有返回章节摘要（summary）。')
    const ctx = { chapterId, versionId, text: body, origin: 'ai' }
    const record = {
      ...emptyRecord(chapterId, chapter.title, chapter.order),
      versionId,
      versionKind,
      textHash: hashText(body),
      status: 'done',
      summary,
      extractedAt: nowIso(),
      updatedAt: nowIso(),
      model: { provider: result.route.provider, model: result.route.model },
      usage: result.usage,
    }
    for (const section of [...MEMORY_SECTIONS, 'canonSignals']) {
      record[section] = sanitizeList(section, parsed[section], ctx)
    }
    if (raiseProposals && record.canonSignals.length > 0) {
      await memoryLocks.run(workId, async () => {
        const doc = await readMemory(workId)
        doc.chapters[chapterId] = record
        await raiseCanonProposals(workId, doc, record, record.canonSignals)
        await writeMemory(workId, doc)
      })
      record.proposalIds = (await readMemory(workId)).chapters[chapterId]?.proposalIds || []
    }
    if (typeof onRecord === 'function') await onRecord(record)
    return record
  }

  function failedRecord(previous, base, error) {
    const info = errorInfo(error instanceof WorkshopError ? error : new WorkshopError('memory-failed', errorText(error)))
    const newest = previous
      ? { ...normalizeRecord(previous), status: 'failed', error: info, needsManual: true, updatedAt: nowIso() }
      : { ...emptyRecord(base.chapterId, base.title, base.order), status: 'failed', error: info, needsManual: true, updatedAt: nowIso() }
    newest.attemptedVersionId = base.versionId
    newest.attemptedTextHash = base.textHash
    if (previous && previous.versionId !== base.versionId) {
      newest.summaryStale = true
      newest.needsRecheck = true
      newest.staleReason = `记忆仍基于旧版本 ${previous.versionId || '旧稿'}；当前 ${base.versionId} 的提取失败，请重试或手动补充。`
    }
    return newest
  }

  /**
   * Formal-memory maintenance after a chapter version becomes the effective
   * selection. Keeps body text readable even when extraction fails.
   */
  async function maintainAfterSave({ workId, chapterId, versionId = '', kind = '' }) {
    return await memoryLocks.run(workId, async () => {
      const opened = await store.getWork(workId)
      const chapter = opened.chapters.find(item => item.id === chapterId)
      if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
      const read = await effectiveRead(workId, chapterId)
      const effectiveVersion = versionKeyOf(read)
      const body = normalizeText(read.text || '')
      const doc = await readMemory(workId)
      const previous = doc.chapters[chapterId] || null
      if (!body.trim()) {
        if (previous) {
          delete doc.chapters[chapterId]
          markDownstream(doc.chapters, chapterId, chapter.order, null, '该章当前没有正文')
          await writeMemory(workId, doc)
        }
        return { status: 'empty', record: null, reminders: buildReminders(doc, opened) }
      }
      if (previous && previous.status === 'done' && previous.authorEdited !== true && previous.versionId === effectiveVersion
        && previous.textHash === hashText(body) && !previous.needsRecheck) {
        return { status: 'current', record: previous, reminders: buildReminders(doc, opened) }
      }
      if (previous && previous.authorEdited === true && previous.versionId === effectiveVersion
        && previous.textHash === hashText(body) && previous.status === 'done') {
        return { status: 'current-author-edited', record: previous, reminders: buildReminders(doc, opened) }
      }
      const priors = await priorRecordsFor(workId, chapterId)
      try {
        const record = await extractRecord({
          workId, chapterId, text: body, versionId: effectiveVersion,
          versionKind: kind || read.version?.kind || read.source,
          priorRecords: priors, raiseProposals: false,
        })
        // Canon proposals need the memory doc lock held here.
        if (record.canonSignals.length > 0) await raiseCanonProposals(workId, doc, record, record.canonSignals)
        doc.chapters[chapterId] = record
        const marked = previous ? markDownstream(doc.chapters, chapterId, chapter.order, record, `${previous.versionId || '旧稿'}→${effectiveVersion || '新稿'}`) : 0
        await writeMemory(workId, doc)
        return { status: 'done', record, downstreamMarked: marked, reminders: buildReminders(doc, opened) }
      } catch (error) {
        const failed = failedRecord(previous, { chapterId, title: chapter.title, order: chapter.order, versionId: effectiveVersion, textHash: hashText(body) }, error)
        doc.chapters[chapterId] = failed
        let marked = 0
        if (previous && previous.versionId !== effectiveVersion) marked = markDownstream(doc.chapters, chapterId, chapter.order, failed, `${previous.versionId || '旧稿'}→${effectiveVersion || '新稿'}`)
        await writeMemory(workId, doc)
        return { status: 'failed', record: failed, error: errorInfo(error instanceof WorkshopError ? error : new WorkshopError('memory-failed', errorText(error))), downstreamMarked: marked, reminders: buildReminders(doc, opened) }
      }
    })
  }

  function buildReminders(doc, opened) {
    const reminders = []
    for (const chapter of opened.chapters) {
      const record = doc.chapters[chapter.id]
      if (!record) continue
      if (record.status === 'failed') {
        reminders.push({
          kind: 'memory-failed', chapterId: chapter.id, title: chapter.title,
          message: record.error?.message || '记忆提取失败；正文已保留，可重试当前步骤或手动补充。',
        })
      }
      if (record.needsRecheck) {
        reminders.push({
          kind: 'needs-recheck', chapterId: chapter.id, title: chapter.title,
          message: record.staleReason || '前章内容已更新，请核对本章承接信息。',
        })
      }
      if (record.status === 'done') {
        const current = chapter.selectedVersionId || (chapter.original ? 'original' : '')
        if (current && record.versionId !== current) {
          reminders.push({
            kind: 'version-changed', chapterId: chapter.id, title: chapter.title,
            message: `当前选中的正文是 ${current}，而记忆来自 ${record.versionId || '旧稿'}；可重新提取记忆以匹配当前版本。`,
          })
        }
      }
    }
    return reminders
  }

  async function getState(workId, options = {}) {
    const opened = await store.getWork(workId)
    const doc = await readMemory(workId)
    const ordered = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const chapters = ordered.map(chapter => {
      const record = doc.chapters[chapter.id]
      const currentVersion = chapter.selectedVersionId || (chapter.original ? 'original' : '')
      return {
        ...(record ? briefRecord(record) : { chapterId: chapter.id, title: chapter.title, order: chapter.order, versionId: '', status: 'empty', summary: '', counts: {}, needsRecheck: false, confirmed: false }),
        currentVersion,
        hasText: Boolean(currentVersion),
        record: options.includeAll ? (record || null) : undefined,
      }
    })
    const chapterId = options.chapterId && ordered.some(item => item.id === options.chapterId)
      ? options.chapterId
      : (opened.work.selectedChapterId || ordered[0]?.id || '')
    const selectedRecord = chapterId ? (doc.chapters[chapterId] || null) : null
    return {
      workId,
      updatedAt: doc.updatedAt,
      chapterId,
      selected: selectedRecord,
      chapters,
      reminders: buildReminders(doc, opened),
      canonProposals: doc.proposals.slice(-20),
      incompleteCount: chapters.filter(item => item.status === 'failed').length,
    }
  }

  /**
   * Author correction. Passing arrays replaces the corresponding section.
   * Author-written items are marked origin=author and keep chapter/version
   * provenance; a manual summary also resolves a previous extraction failure.
   */
  async function updateChapter(workId, chapterId, input = {}, options = {}) {
    return await memoryLocks.run(workId, async () => {
      const opened = await store.getWork(workId)
      const chapter = opened.chapters.find(item => item.id === chapterId)
      if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
      const read = await effectiveRead(workId, chapterId)
      const versionId = versionKeyOf(read)
      const body = normalizeText(read.text || '')
      const batchId = options.batchId ? publicId(options.batchId) : ''
      let doc = null
      let batch = null
      let previous = null
      if (batchId) {
        batch = await readBatchDoc(workId, batchId)
        if (!batch) throw new WorkshopError('batch-not-found', `找不到批次：${options.batchId}`)
        if (['running', 'queued'].includes(batch.status)) {
          throw new WorkshopError('batch-running', '批次正在运行；请先暂停，再纠正本批工作记忆，避免与自动维护互相覆盖。')
        }
        previous = batch.workingMemory?.chapters?.[chapterId] || null
        if (!previous) throw new WorkshopError('memory-record-missing', `本批工作记忆还没有 ${chapterId} 的记录，不能纠正；可先恢复/维护记忆或直接纠正正式记忆。`)
      } else {
        doc = await readMemory(workId)
        previous = doc.chapters[chapterId] || null
      }
      const record = previous ? normalizeRecord(previous) : emptyRecord(chapterId, chapter.title, chapter.order)
      const ctx = { chapterId, versionId, text: body, origin: 'author', author: true }
      let changed = false
      if (typeof input.summary === 'string') {
        record.summary = textOf(input.summary, MEMORY_LIMITS.summary)
        changed = true
      }
      for (const section of MEMORY_SECTIONS) {
        if (input[section] !== undefined) {
          if (!Array.isArray(input[section])) throw new WorkshopError('invalid-input', `${section} 必须是数组（字符串或对象）。`)
          record[section] = sanitizeList(section, input[section], ctx)
          changed = true
        }
      }
      if (input.canonSignals !== undefined) {
        if (!Array.isArray(input.canonSignals)) throw new WorkshopError('invalid-input', 'canonSignals 必须是数组。')
        record.canonSignals = sanitizeList('canonSignals', input.canonSignals, ctx)
        changed = true
      }
      if (input.confirmed === true) record.confirmed = true
      if (input.confirmed === false) record.confirmed = false
      if (typeof input.note === 'string' && input.note.trim()) record.authorNote = textOf(input.note, 500)
      if (!changed && input.confirmed === undefined && input.clearRecheck !== true) {
        throw new WorkshopError('invalid-input', '没有提供要纠正的记忆字段（summary / events / characters / timeline / worldFacts / foreshadowing / reveals / unresolved / confirmed）。')
      }
      record.chapterId = chapterId
      record.title = chapter.title
      record.order = chapter.order
      record.versionId = versionId
      record.versionKind = read.version?.kind || read.source || ''
      record.textHash = hashText(body)
      record.status = 'done'
      record.error = null
      record.needsManual = false
      record.summaryStale = false
      record.extractedAt = record.extractedAt || nowIso()
      record.updatedAt = nowIso()
      record.authorEdited = true
      if (input.clearRecheck !== false) {
        record.needsRecheck = false
        record.staleReason = ''
      }
      if (batchId) {
        batch.workingMemory = batch.workingMemory && typeof batch.workingMemory === 'object' ? batch.workingMemory : { chapters: {} }
        batch.workingMemory.chapters = batch.workingMemory.chapters || {}
        batch.workingMemory.chapters[chapterId] = record
        batch.workingMemory.updatedAt = nowIso()
        for (const [id, other] of Object.entries(batch.workingMemory.chapters)) {
          if (!other || id === chapterId) continue
          if ((Number(other.order) || 0) <= (Number(chapter.order) || 0)) continue
          other.needsRecheck = true
          other.staleReason = `作者纠正了前章 ${chapterId} 的工作记忆，请核对本章承接信息。`
        }
        batch.events = Array.isArray(batch.events) ? batch.events : []
        batch.events.push({ at: nowIso(), type: 'working-memory-edited', chapterId, message: '作者纠正了本批工作记忆（未验收，不改正式记忆）。' })
        if (batch.events.length > 80) batch.events = batch.events.slice(-80)
        batch.updatedAt = nowIso()
        await writeJsonAtomic(batchFile(workId, batchId), batch)
        return { record, batchId, memory: await getState(workId, { chapterId }), workingMemoryCorrected: true }
      }
      doc.chapters[chapterId] = record
      await writeMemory(workId, doc)
      return { record, memory: await getState(workId, { chapterId }) }
    })
  }

  async function summarizePending(workId) {
    try {
      const state = await blueprint.getState(workId, { includeTrialText: false, proposalLimit: 120 })
      const pending = (state.pendingProposals || []).filter(item => (item.title || '').startsWith('记忆发现：'))
      return pending.map(item => ({ id: item.id, title: item.title, summary: item.summary, status: item.status, createdAt: item.createdAt }))
    } catch { return [] }
  }

  /**
   * Re-extract formal memory for the current effective selection of one
   * chapter. Used when the author switches versions or manually asks.
   */
  async function syncAfterSelection(workId, chapterId) {
    return await maintainAfterSave({ workId, chapterId })
  }

  async function maintainMissing(workId, input = {}) {
    const opened = await store.getWork(workId)
    const ordered = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const wanted = Array.isArray(input.chapterIds) && input.chapterIds.length > 0
      ? new Set(input.chapterIds)
      : null
    const force = input.force === true
    const doc = await readMemory(workId)
    const results = []
    for (const chapter of ordered) {
      if (wanted && !wanted.has(chapter.id)) continue
      const current = chapter.selectedVersionId || (chapter.original ? 'original' : '')
      if (!current) { results.push({ chapterId: chapter.id, status: 'empty' }); continue }
      const existing = doc.chapters[chapter.id]
      if (!force && existing && existing.status === 'done' && existing.versionId === current) {
        results.push({ chapterId: chapter.id, status: 'current' }); continue
      }
      if (!wanted && existing && existing.status === 'done') continue
      const result = await syncAfterSelection(workId, chapter.id)
      results.push({
        chapterId: chapter.id, status: result.status,
        ...(result.error ? { error: result.error } : {}),
        ...(result.record?.versionId ? { versionId: result.record.versionId } : {}),
      })
      if (result.status === 'done' || result.status === 'failed') {
        Object.assign(doc, await readMemory(workId))
      }
    }
    const state = await getState(workId, { chapterId: input.chapterId || undefined })
    return { results, memory: state }
  }

  async function rememberInBatch({ workId, batchId, chapterId, chapterTitle, order, text, versionId, versionKind = '', priorRecords = null }) {
    const record = await extractRecord({ workId, chapterId, text, versionId, versionKind, priorRecords, raiseProposals: false })
    record.title = chapterTitle || record.title
    record.order = order || record.order
    return record
  }

  /**
   * Promote an author-reviewed batch working-memory record into the formal
   * memory, but only if it still matches the currently selected chapter
   * version. Returns {status:'mismatch'} otherwise so the caller can extract
   * from whatever version the author actually selected.
   */
  async function promoteWorkingRecord({ workId, chapterId, record }) {
    return await memoryLocks.run(workId, async () => {
      const opened = await store.getWork(workId)
      const chapter = opened.chapters.find(item => item.id === chapterId)
      if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
      const read = await effectiveRead(workId, chapterId)
      const versionId = versionKeyOf(read)
      const body = normalizeText(read.text || '')
      if (!body.trim()) return { status: 'empty', record: null }
      if (!record || record.status !== 'done' || record.versionId !== versionId
        || (record.textHash && record.textHash !== hashText(body))) {
        return { status: 'mismatch', record: null }
      }
      const doc = await readMemory(workId)
      const previous = doc.chapters[chapterId] || null
      const promoted = normalizeRecord({
        ...record,
        chapterId,
        title: chapter.title,
        order: chapter.order,
        versionId,
        versionKind: record.versionKind || read.version?.kind || read.source || '',
        textHash: hashText(body),
        status: 'done',
        error: null,
        updatedAt: nowIso(),
      })
      if (promoted.canonSignals?.length) await raiseCanonProposals(workId, doc, promoted, promoted.canonSignals)
      doc.chapters[chapterId] = promoted
      const marked = previous && previous.versionId !== versionId
        ? markDownstream(doc.chapters, chapterId, chapter.order, promoted, `${previous.versionId || '旧稿'}→${versionId || '新稿'}`)
        : 0
      await writeMemory(workId, doc)
      return { status: 'copied', record: promoted, downstreamMarked: marked }
    })
  }

  async function getPriorDigest(workId, chapterId, options = {}) {
    return priorDigest(await priorRecordsFor(workId, chapterId, options))
  }

  return {
    memoryDir,
    readMemory,
    getState,
    updateChapter,
    maintainAfterSave,
    syncAfterSelection,
    maintainMissing,
    extractRecord,
    rememberInBatch,
    promoteWorkingRecord,
    priorRecordsFor,
    priorDigest,
    getPriorDigest,
    buildPrompt,
    hashText,
    versionKeyOf,
    buildReminders,
    summarizePending,
    MEMORY_LIMITS,
  }
}
