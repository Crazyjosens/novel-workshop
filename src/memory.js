import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { WorkshopError, errorInfo, errorText } from './errors.js'
import { callStageModel, parseJsonObject } from './llm-call.js'
import { randomUUID } from 'node:crypto'
import { KeyedMutex, clampInteger, normalizeText, nowIso, readJson, searchTokens, writeJsonAtomic } from './util.js'
import { characterFactCandidates, reconcileCharacters } from './generated/characters.js'
import { reconcileForeshadowing, selectOpenThreads } from './generated/foreshadowing.js'

export { reconcileCharacters, characterFactCandidates, reconcileForeshadowing, selectOpenThreads }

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

function hashText(text) {
  return createHash('sha256').update(normalizeText(text)).digest('hex').slice(0, 24)
}

function versionKeyOf(read) {
  return read.versionId || (read.source === 'original' ? 'original' : '')
}

function publicId(value) {
  return /^[a-zA-Z0-9_-]+$/.test(String(value || '')) ? String(value) : ''
}

function cleanQuote(quote, passages) {
  const raw = normalizeText(quote).trim()
  if (!raw) return null
  return [raw, raw.replace(/^[「『“"']+|[」』”"']+$/g, '')].find(candidate =>
    candidate.length >= 4 && candidate.length <= 160 && passages.some(passage => passage.includes(candidate))) || null
}

function sourceOf({ chapterId, versionId, passages, quote }) {
  const verified = cleanQuote(quote, passages)
  return {
    chapterId,
    versionId: versionId || '',
    verified: Boolean(verified),
    ...(verified ? { quote: verified } : {}),
    ...(!verified && quote ? { quoteRejected: true } : {}),
  }
}

function normalizeForeshadowingStatus(value) {
  const key = String(value || '').trim().toLowerCase()
  if (['resolved', '已收束', '收束', '已回收', '回收', 'closed'].includes(key)) return 'resolved'
  if (['deferred', '暂缓', '延期', '延后'].includes(key)) return 'deferred'
  if (['open', '未收束', '未回收', '待回收', '埋下'].includes(key)) return 'open'
  return ''
}

function normalizeForeshadowingEvent(value) {
  const key = String(value || '').trim().toLowerCase()
  if (['planted', 'plant', 'setup', '埋设', '埋下', '伏笔'].includes(key)) return 'planted'
  if (['advanced', 'advance', '推进', '发展'].includes(key)) return 'advanced'
  if (['deferred', 'defer', '暂缓', '延期', '延后'].includes(key)) return 'deferred'
  if (['resolved', 'resolve', '回收', '收束', '已收束', '兑现'].includes(key)) return 'resolved'
  if (['updated', 'update', '更新', '修正', '补充'].includes(key)) return 'updated'
  return ''
}

function cleanThreadId(value) {
  return textOf(value, 120)
}

const CHARACTER_CLEARABLE = Object.freeze([
  'state', 'location', 'emotion', 'goal', 'relationships', 'recentAppearance', 'knowledge',
])
const KNOWLEDGE_MODES = new Set(['known', 'misbelief', 'suspect', 'secret'])
const KNOWLEDGE_VIAS = new Set(['witness', 'relayed', 'inferred', 'other'])
const KNOWLEDGE_STATUSES = new Set([
  'active', 'corrected', 'superseded', 'cleared', 'retracted', 'dismissed', 'revoked', 'invalid', 'inactive',
])

function stringListOf(value, maxItems = 24, maxLen = 80) {
  const list = Array.isArray(value)
    ? value
    : (typeof value === 'string' ? value.split(/[，,、;；\r\n]+/) : [])
  const out = []
  const seen = new Set()
  for (const entry of list) {
    if (typeof entry !== 'string') continue
    const clean = entry.replace(/\s+/g, ' ').trim().slice(0, maxLen)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
    if (out.length >= maxItems) break
  }
  return out
}

function normalizeKnowledgeMode(value) {
  const key = String(value || '').trim().toLowerCase()
  if (['misbelief', 'misconception', 'belief', '误解', '误信', '误以为'].includes(key)) return 'misbelief'
  if (['suspect', 'guess', 'uncertain', '猜测', '怀疑'].includes(key)) return 'suspect'
  if (['secret', 'concealed', 'withheld', '隐瞒', '刻意隐瞒'].includes(key)) return 'secret'
  if (['known', 'knows', 'fact', '已知'].includes(key)) return 'known'
  return ''
}

function normalizeKnowledgeVia(value) {
  const key = String(value || '').trim().toLowerCase()
  if (['witness', 'witnessed', 'seen', '亲见', '亲历'].includes(key)) return 'witness'
  if (['relayed', 'told', 'heard', '转述', '听说'].includes(key)) return 'relayed'
  if (['inferred', 'inference', 'deduced', '推测', '推断'].includes(key)) return 'inferred'
  if (['other', 'unknown', '其他', '未知'].includes(key)) return 'other'
  return ''
}

function sanitizeKnowledgeItems(raw, ctx, name) {
  if (!Array.isArray(raw)) return []
  const owner = ctx.characterLedger?.byName.get(name)
  const sentIds = ctx.allowedKnowledgeIds?.get(owner?.name)
  const oldKnowledge = owner && !owner.ambiguous && sentIds
    ? owner.knowledgeItems.filter(item => item.active && sentIds.has(item.id)) : []
  const out = []
  for (const entry of raw.slice(0, 16)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const fact = textOf(entry.fact ?? entry.text ?? entry.knowledge, 700)
    if (!fact) continue
    const missingFactId = entry.factId == null || (typeof entry.factId === 'string' && !entry.factId.trim())
    let factId = publicId(textOf(entry.factId, 120))
    const mode = normalizeKnowledgeMode(entry.mode) || 'known'
    const via = normalizeKnowledgeVia(entry.via) || 'other'
    const status = KNOWLEDGE_STATUSES.has(entry.status) ? entry.status : 'active'
    const correctionRef = textOf(entry.corrects, 250)
    let corrects = publicId(textOf(correctionRef, 120))
    const source = ctx.author
      ? { chapterId: ctx.chapterId, versionId: ctx.versionId || '', verified: false, note: '作者纠正' }
      : sourceOf({ ...ctx, quote: entry.quote })
    const targets = oldKnowledge.filter(item => corrects
      ? item.id === corrects || item.factId === corrects
      : `${item.chapterId}/${item.id}` === correctionRef)
    let associationPending = ''
    if (!ctx.author && (entry.factId || entry.corrects)
      && (!source.verified || (!missingFactId && !ctx.sentFactClaims.has(factId))
        || (entry.corrects && !targets.length))) {
      factId = ''
      corrects = ''
      associationPending = '认知关联缺少本次候选、同一人物的旧认知或所读正文引句，待核'
    } else if (!ctx.author && !corrects && targets.length === 1) {
      corrects = targets[0].id
    }
    if (!ctx.author && corrects && missingFactId && mode === 'known' && status === 'active') {
      const ids = new Set(targets.map(item => item.factId))
      const inherited = targets[0]?.factId
      if (ids.size === 1 && ctx.sentFactClaims.has(inherited)) factId = inherited
      else {
        corrects = ''
        associationPending = '原认知指向的事实编号不唯一，待核'
      }
    }
    const item = {
      id: publicId(entry.id) || `mk_${sha1(`${ctx.chapterId}|${factId}|${mode}|${fact}|${source.quote || ''}`, 12)}`,
      ...(factId ? { factId } : {}),
      fact,
      mode,
      via,
      status,
      origin: ctx.origin || 'ai',
      source,
    }
    if (corrects) item.corrects = corrects
    if (associationPending) item.associationPending = associationPending
    const hiddenFrom = stringListOf(entry.hiddenFrom, 12, 60)
    if (hiddenFrom.length > 0) item.hiddenFrom = hiddenFrom
    if (entry.legacy === true) item.legacy = true
    out.push(item)
  }
  return out
}

function hasDistinctFactAnchor(quote, factId, sentFactClaims) {
  const claims = sentFactClaims.get(factId)
  if (!claims.length) return true // This candidate was supplied only as character knowledge.
  const otherClaims = [...sentFactClaims].filter(([id]) => id !== factId).flatMap(([, texts]) => texts)
  // Shared names alone do not establish that the current quote supports the earlier claim.
  return (quote.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).some(run => {
    for (let i = 0; i + 4 <= run.length; i++) {
      const anchor = run.slice(i, i + 4)
      if (claims.some(claim => claim.includes(anchor)) && !otherClaims.some(claim => claim.includes(anchor))) return true
    }
    return false
  })
}

function characterClearedFields(item) {
  const raw = item.clearedFields ?? item.clearFields ?? item.clears ?? item.clear
  const cleared = stringListOf(raw, 12, 40).filter(field => CHARACTER_CLEARABLE.includes(field))
  for (const field of CHARACTER_CLEARABLE) {
    if (item[field] === null || item.fields?.[field]?.status === 'cleared') {
      if (!cleared.includes(field)) cleared.push(field)
    }
  }
  return cleared
}

/** Stable work-internal thread id for a brand-new item that did not reference an existing thread. */
function stableThreadIdForItem(ctx, item) {
  const seed = item?.id || `${item?.text || ''}|${item?.event || ''}|${item?.status || ''}`
  return `th_${sha1(`${ctx?.workId || ''}|${ctx?.chapterId || ''}|${seed}`, 12)}`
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
      const deferred = /^\[(暂缓|延期|deferred)\]/i.test(value)
      const body = value.replace(/^\[(已收束|收束|resolved|暂缓|延期|deferred)\]\s*/i, '')
      item = {
        ...base,
        text: body,
        status: resolved ? 'resolved' : deferred ? 'deferred' : 'open',
        ...(resolved ? { event: 'resolved' } : deferred ? { event: 'deferred' } : {}),
      }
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

  const quote = item.quote
  if (section === 'characters') {
    const name = textOf(item.name, 60)
    if (!name) return null
    const clearedFields = characterClearedFields(item)
    const knowledgeItems = sanitizeKnowledgeItems(item.knowledgeItems ?? item.knowledgeChanges, ctx, name)
    const out = {
      ...base,
      name,
      state: textOf(item.state, 800),
      location: textOf(item.location, 160),
      emotion: textOf(item.emotion, 160),
      goal: textOf(item.goal, 500),
      knowledge: textOf(item.knowledge, 1000),
      relationships: textOf(item.relationships, 800),
      recentAppearance: textOf(item.recentAppearance, 500),
      aliases: stringListOf(item.aliases, 24, 40).filter(alias => alias !== name),
      clearedFields,
      ...(knowledgeItems.length > 0 ? { knowledgeItems } : {}),
    }
    const source = ctx.author
      ? { chapterId: ctx.chapterId, versionId: ctx.versionId || '', verified: false, note: '作者纠正' }
      : sourceOf({ ...ctx, quote })
    out.source = source
    out.id = `m_${ctx.chapterId}_char_${sha1(JSON.stringify({
      name, state: out.state, location: out.location, emotion: out.emotion, goal: out.goal,
      knowledge: out.knowledge, relationships: out.relationships, recentAppearance: out.recentAppearance,
      aliases: out.aliases, clearedFields, knowledgeItems: out.knowledgeItems || [],
    }), 10)}`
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
        : sourceOf({ ...ctx, quote }),
    }
    out.id = `m_${ctx.chapterId}_canon_${sha1(`${out.kind}|${out.summary}`, 10)}`
    return out
  }
  const text = textOf(item.text, section === 'events' ? 360 : 400)
  if (!text) return null
  const out = { ...base, text }
  out.source = ctx.author
    ? { chapterId: ctx.chapterId, versionId: ctx.versionId || '', verified: false, note: '作者纠正' }
    : sourceOf({ ...ctx, quote })
  if (section === 'timeline') out.time = textOf(item.time, 80)
  if ((section === 'worldFacts' || section === 'reveals') && item.factId) {
    const factId = publicId(textOf(item.factId, 120))
    if (factId && ctx.author) out.factId = factId
    else if (!ctx.author) {
      if (!out.source.verified || !ctx.sentFactClaims.has(factId)) {
        out.associationPending = '事实关联缺少本次候选或所读正文引句，待核'
      } else if (hasDistinctFactAnchor(out.source.quote, factId, ctx.sentFactClaims)) {
        out.factId = factId
      } else {
        out.associationPending = '正文引句未提供可区分旧事实的细节，事实关联待核'
      }
    }
  }
  let foreshadowThreadId = ''
  let foreshadowEvent = ''
  if (section === 'foreshadowing') {
    foreshadowEvent = normalizeForeshadowingEvent(item.event ?? item.kind)
    const rawStatus = normalizeForeshadowingStatus(item.status)
    out.status = rawStatus || (foreshadowEvent === 'resolved' ? 'resolved' : foreshadowEvent === 'deferred' ? 'deferred' : 'open')
    const plannedReveal = textOf(item.plannedReveal, 300)
    if (plannedReveal) out.plannedReveal = plannedReveal
    const resolvedAt = textOf(item.resolvedAt, 200)
    if (out.status === 'resolved' && resolvedAt) out.resolvedAt = resolvedAt
    let requestedThreadId = cleanThreadId(item.threadId)
    if (!ctx.author && (requestedThreadId || (foreshadowEvent && foreshadowEvent !== 'planted') || out.status !== 'open')) {
      const candidate = ctx.allowedThreads.get(requestedThreadId)
      const comparable = ctx.openThreads.filter(thread => thread.threadId !== requestedThreadId && thread.text === candidate?.text)
      const quoteMatches = thread => thread.events.some(event => event.valid && [event.text, event.quote]
        .some(anchor => anchor && anchor.length >= 4 && out.source.quote?.includes(anchor)))
      if (!candidate || !out.source.verified || foreshadowEvent === 'planted'
        || (comparable.length && (!quoteMatches(candidate) || comparable.some(quoteMatches)))) {
        out.valid = false
        out.invalidReason = '伏笔关联缺少本次候选或可区分的正文引句，待核'
        requestedThreadId = ''
      }
    }
    foreshadowThreadId = requestedThreadId
  }
  if (section === 'foreshadowing') {
    const basis = [section, text, out.source.quote || '']
    if (foreshadowThreadId) basis.push(foreshadowThreadId)
    if (foreshadowEvent) basis.push(foreshadowEvent)
    out.id = `m_${ctx.chapterId}_${section}_${sha1(basis.join('|'), 10)}`
    out.threadId = foreshadowThreadId || stableThreadIdForItem(ctx, out)
    if (foreshadowEvent) out.event = foreshadowEvent
  } else {
    out.id = `m_${ctx.chapterId}_${section}_${sha1(`${section}|${text}|${out.source.quote || ''}`, 10)}`
  }
  return out
}

/**
 * 作者在右栏更新伏笔时，按条目 id 合并：未改动的条目保留原有出处/引文核验，
 * 只更新状态、计划揭晓与回收位置；新条目按作者来源记录。
 */
function sanitizeForeshadowing(raw, ctx, previous) {
  const limit = MEMORY_LIMITS.foreshadowing || 10
  const list = Array.isArray(raw) ? raw.slice(0, limit * 2) : []
  const previousList = Array.isArray(previous) ? previous : []
  const seen = new Set()
  const out = []
  for (const entry of list) {
    let item = null
    if (entry && typeof entry === 'object' && !Array.isArray(entry) && typeof entry.id === 'string' && entry.id) {
      const prev = previousList.find(one => one && one.id === entry.id)
      if (prev) {
        const body = entry.text !== undefined ? textOf(entry.text, 400) : textOf(prev.text, 400)
        if (!body) continue
        const prevStatus = normalizeForeshadowingStatus(prev.status) || 'open'
        const rawStatus = normalizeForeshadowingStatus(entry.status)
        let rawEvent = normalizeForeshadowingEvent(entry.event ?? entry.kind)
        let status = rawStatus || (rawEvent === 'resolved' ? 'resolved' : rawEvent === 'deferred' ? 'deferred' : prevStatus)
        if (!rawStatus && !rawEvent) status = prevStatus
        // The editor changes the event's effective status; keep the stored
        // event kind consistent so the timeline shows 回收/暂缓/重新推进 correctly.
        if (rawEvent) {
          if (status === 'resolved' && rawEvent !== 'resolved') rawEvent = 'resolved'
          else if (status === 'deferred' && rawEvent !== 'deferred') rawEvent = 'deferred'
          else if (status === 'open' && ['resolved', 'deferred'].includes(rawEvent)) rawEvent = 'updated'
        }
        const prevThreadId = cleanThreadId(prev.threadId)
        const threadId = entry.threadId !== undefined ? cleanThreadId(entry.threadId) : prevThreadId
        const plannedReveal = entry.plannedReveal !== undefined ? textOf(entry.plannedReveal, 300) : textOf(prev.plannedReveal, 300)
        const resolvedAt = status === 'resolved'
          ? (entry.resolvedAt !== undefined ? textOf(entry.resolvedAt, 200) : textOf(prev.resolvedAt, 200))
          : ''
        if (!rawEvent) {
          if (status !== prevStatus) rawEvent = status === 'resolved' ? 'resolved' : status === 'deferred' ? 'deferred' : 'updated'
          else if (body !== textOf(prev.text, 400) || plannedReveal !== textOf(prev.plannedReveal, 300) || threadId !== prevThreadId) rawEvent = 'updated'
          else rawEvent = normalizeForeshadowingEvent(prev.event)
        }
        item = {
          ...prev,
          origin: prev.origin || 'ai',
          text: body,
          status,
          plannedReveal,
          resolvedAt,
          source: prev.source && typeof prev.source === 'object'
            ? prev.source
            : { chapterId: ctx.chapterId, versionId: ctx.versionId || '', verified: false, note: '作者纠正' },
        }
        if (threadId) item.threadId = threadId
        else delete item.threadId
        if (rawEvent) item.event = rawEvent
        else delete item.event
        if (prev.valid === false && (threadId !== prevThreadId || body !== textOf(prev.text, 400)
          || status !== prevStatus || rawEvent !== normalizeForeshadowingEvent(prev.event)
          || plannedReveal !== textOf(prev.plannedReveal, 300) || resolvedAt !== textOf(prev.resolvedAt, 200))) {
          item.origin = 'author'
          delete item.valid
          delete item.invalidReason
        }
      }
    }
    if (!item) item = makeItem('foreshadowing', entry, ctx)
    if (!item || !item.text) continue
    if (ctx.author && !item.threadId) item.threadId = stableThreadIdForItem(ctx, item)
    const key = item.id || `new:${item.threadId || ''}|${item.text}|${item.status}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
    if (out.length >= limit) break
  }
  return out
}

function dedupeItems(items, section = '') {
  const seen = new Set()
  const out = []
  for (const item of items) {
    if (!item) continue
    const key = item.name
      ? `char:${JSON.stringify([
        item.name, item.aliases || [], item.state, item.location, item.emotion, item.goal,
        item.knowledge, item.relationships, item.recentAppearance, item.clearedFields || [],
        item.knowledgeItems || [],
      ])}`
      : section === 'foreshadowing'
        ? `fs:${item.threadId || ''}:${item.event || ''}:${item.text}:${item.status || ''}`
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
  return dedupeItems(list.map(entry => makeItem(section, entry, ctx)), section).slice(0, limit)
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
    ...(record.coverage ? { coverage: record.coverage } : {}),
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
  push('世界背景', w.setting)
  push('世界硬规则', w.rules)
  push('地点', w.locations)
  push('势力', w.factions)
  push('能力体系', w.abilities)
  push('重要物品', w.items)
  push('世界补充', w.notes)
  for (const item of (Array.isArray(w.custom) ? w.custom : []).slice(0, 8)) {
    if (item && typeof item.title === 'string' && item.title.trim()) push(item.title.trim(), item.content)
  }
  const chars = Array.isArray(bp.characters) ? bp.characters.slice(0, 12) : []
  if (chars.length) {
    lines.push('主要人物：' + chars.map(item => `${item.name}${item.identity ? `（${item.identity}）` : ''}${item.voice ? ` 口吻：${String(item.voice).slice(0, 80)}` : ''}`).join('；'))
  }
  return lines.join('\n').slice(0, 5000)
}

function orderedPriors(records, chapter = {}) {
  return (Array.isArray(records) ? records : [])
    .filter(rec => rec && rec.valid !== false && (!rec.status || rec.status === 'done')
      && (rec.expectedVersionId === undefined || rec.versionId === rec.expectedVersionId)
      && (!chapter.id || rec.chapterId !== chapter.id)
      && (!Number(chapter.order) || !Number(rec.order) || Number(rec.order) < Number(chapter.order)))
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
}

function fitDigest(groups) {
  let remaining = 7000
  for (const group of groups) {
    group.included = []
    group.omitted = group.lines.length
    remaining -= group.title.length + 40 // 留出换行、空状态与省略计数。
  }
  const rounds = Math.max(...groups.map(group => group.lines.length))
  for (let index = 0; index < rounds; index += 1) {
    for (const group of groups) {
      const line = group.lines[index]
      if (!line || line.length + 1 > remaining) continue
      group.included.push(line)
      group.omitted -= 1
      remaining -= line.length + 1
    }
  }
  return groups.map(group => [
    group.title, ...group.included, group.omitted ? `（预算内整条选入，另有 ${group.omitted} 条未列）` : '',
    group.lines.length ? '' : '无',
  ].filter(Boolean).join('\n')).join('\n')
}

function priorDigest(records, options = {}) {
  const ordered = orderedPriors(records)
  if (!ordered.length) return ''
  const recentLines = []
  for (const rec of ordered.slice(-3).reverse()) {
    const origin = `[${rec.chapterId}/${rec.versionId || '当前稿'}]`
    if (rec.summary) recentLines.push(`${origin} ${rec.title || ''} 摘要：${rec.summary}`)
    for (const item of (rec.events || []).filter(item => item?.text && item.valid !== false).slice(0, 4)) {
      recentLines.push(`${origin} 事件：${item.text}`)
    }
  }
  const unresolved = ordered.flatMap(rec => (rec.unresolved || [])
    .filter(item => item?.text && item.valid !== false).slice(0, 3).map(item => `[${rec.chapterId}] ${item.text}`))
  const characterLedger = options.characterLedger || reconcileCharacters(ordered, {
    blueprintCharacters: Array.isArray(options.blueprintCharacters) ? options.blueprintCharacters : [],
  })
  const characterLines = []
  const knowledgeLines = []
  for (const character of characterLedger.characters.slice(0, 10)) {
    const values = []
    for (const [key, label] of [
      ['goal', '目标'], ['location', '位置'], ['emotion', '情绪'], ['state', '状态'], ['relationships', '关系'],
    ]) {
      if (character.fields?.[key]?.status === 'recorded' && character[key]) values.push(`${label} ${character[key]}`)
      else if (character.fields?.[key]?.status === 'cleared') values.push(`${label} 已明确清除`)
    }
    const activeKnowledge = (character.knowledgeItems || []).filter(item => item.active && !item.associationPending)
    for (const item of activeKnowledge.slice(-6).reverse()) {
      const ref = item.factId ? `${item.factId}/` : ''
      const hidden = Array.isArray(item.hiddenFrom) && item.hiddenFrom.length ? `（瞒着 ${item.hiddenFrom.join('、')}）` : ''
      knowledgeLines.push(`[${item.chapterId}/${item.versionId}] ${character.name} ${item.mode}：${ref}${item.fact}${hidden}`)
    }
    if (Array.isArray(character.clearedFields) && character.clearedFields.length > 0) {
      values.push(`明确清除 ${character.clearedFields.join('、')}`)
    }
    if (character.ambiguous) values.push(`姓名待确认${character.candidateNames?.length ? `（候选 ${character.candidateNames.join('、')}）` : ''}`)
    if (character.needsVerification) values.push('待核')
    const origin = [character.lastSeen?.chapterId || character.chapterId, character.lastSeen?.versionId || character.versionId].filter(Boolean).join('/')
    for (const value of values) characterLines.push(`[${origin || '前章'}] ${character.name}：${value}`)
  }
  const threads = options.threads || reconcileForeshadowing(ordered).threads
  const maxThreads = Number.isInteger(options.maxThreads) && options.maxThreads > 0 ? options.maxThreads : 12
  const activeThreads = selectOpenThreads(threads, { limit: maxThreads })
  const threadLines = activeThreads.filter(thread => !options.candidateIds?.has(thread.threadId)).map(thread => {
    const label = thread.status === 'deferred' ? '暂缓' : '未收束'
    const plan = thread.plannedReveal ? `｜预计兑现 ${thread.plannedReveal}` : ''
    const pending = thread.needsVerification ? `｜待核：${thread.invalidReason}` : ''
    return `· [${thread.threadId}]（${label}｜${thread.firstChapterId}→${thread.latestChapterId}${plan}${pending}）${thread.text}`
  })
  return fitDigest([
    { title: '【人物最近有效状态】', lines: characterLines },
    { title: '【人物认知（误信/更正/隐瞒分开）】', lines: knowledgeLines },
    { title: '【仍未解决】', lines: unresolved.slice(-6).reverse() },
    { title: '【近期章节】', lines: recentLines },
    { title: '【伏笔线程（未收束/暂缓，每条线索只列一次）】', lines: threadLines },
  ])
}

const EXTRACTION_BODY_LIMIT = 16000
const CANDIDATE_LIMIT = 20

function extractionPassages(body) {
  const half = EXTRACTION_BODY_LIMIT / 2
  // Keep surrogate pairs whole at the boundaries of the omitted middle.
  const splitPair = at => /[\uD800-\uDBFF]/.test(body.charAt(at - 1)) && /[\uDC00-\uDFFF]/.test(body.charAt(at))
  const tail = body.length - half
  const readRanges = body.length <= EXTRACTION_BODY_LIMIT
    ? [{ start: 0, end: body.length }]
    : [{ start: 0, end: half - Number(splitPair(half)) }, { start: tail + Number(splitPair(tail)), end: body.length }]
  const omittedRanges = readRanges.length === 2 ? [{ start: readRanges[0].end, end: readRanges[1].start }] : []
  return {
    coverage: { unit: 'utf16', totalChars: body.length, readRanges, omittedRanges },
    passages: readRanges.map(range => body.slice(range.start, range.end)),
  }
}

function selectCandidates(related, recent, id) {
  const pick = new Map()
  for (const entry of [...related.slice(0, 10), ...recent, ...related]) {
    if (!pick.has(entry[id])) pick.set(entry[id], entry)
    if (pick.size >= CANDIDATE_LIMIT) break
  }
  return [...pick.values()]
}

function extractionCandidates({ threads, facts, chapter, outlineText, passages, strategy }) {
  const bodyText = passages.join('\n')
  const rankedThreads = selectOpenThreads(threads, {
    targetChapterId: chapter.id, targetOrder: chapter.order, bodyText, focusText: outlineText, limit: threads.length,
  })
  const recentThreads = rankedThreads.slice().sort((a, b) => b.latestOrder - a.latestOrder
    || a.firstOrder - b.firstOrder || a.threadId.localeCompare(b.threadId, 'en'))
  const recentFacts = facts.slice().sort((a, b) => b.latestOrder - a.latestOrder || b.order - a.order)
  const bodyTokens = new Set(searchTokens(bodyText))
  const outlineTokens = new Set(searchTokens(outlineText))
  const normalizedBody = bodyText.toLowerCase()
  const normalizedOutline = outlineText.toLowerCase()
  const relevance = fact => {
    let score = 0
    const phrases = fact.claims.map(claim => claim.fact.toLowerCase()).filter(phrase => phrase.length >= 4)
    if (phrases.some(phrase => normalizedBody.includes(phrase))) score += 12
    if (phrases.some(phrase => normalizedOutline.includes(phrase))) score += 8
    for (const token of new Set(searchTokens([fact.factId, ...fact.claims.map(claim => claim.fact)].join(' ')))) {
      if (bodyTokens.has(token)) score += 3
      if (outlineTokens.has(token)) score += 1
    }
    return score
  }
  const relatedFacts = recentFacts.map(fact => ({ fact, score: relevance(fact) }))
    .sort((a, b) => b.score - a.score).filter(item => item.score > 0).map(item => item.fact)
  const relatedThreads = recentThreads.slice().sort((a, b) => b.selection.relevance - a.selection.relevance)
    .filter(item => item.selection.relevance > 0)
  const pickedThreads = strategy === 'previous' ? recentThreads.slice(0, CANDIDATE_LIMIT)
    : strategy === 'balanced' ? selectCandidates(relatedThreads, recentThreads, 'threadId')
      : rankedThreads.slice(0, CANDIDATE_LIMIT)
  const pickedFacts = strategy === 'previous' ? facts.slice(0, CANDIDATE_LIMIT)
    : strategy === 'due' ? [...new Map([...relatedFacts, ...recentFacts].map(item => [item.factId, item])).values()].slice(0, CANDIDATE_LIMIT)
      : selectCandidates(relatedFacts, recentFacts, 'factId')
  return { threads: pickedThreads, facts: pickedFacts, openThreads: rankedThreads }
}

function buildExtractionRequest({ work, chapter = {}, chapterOutline, text, versionId, state, priorRecords, candidateStrategy }) {
  const outline = chapterOutline || {}
  const outlineText = [
    ['本章概要', outline.summary], ['本章目标', outline.goal], ['人物行动', outline.action],
    ['动机', outline.motivation], ['冲突', outline.conflict], ['因果', outline.causality],
    ['关系变化', outline.relationships], ['读者已知', outline.readerKnown], ['暂缓揭晓', outline.deferredReveal],
    ['必要承接', outline.continuity], ['章内约束', outline.constraints],
  ].filter(([, value]) => typeof value === 'string' && value.trim())
    .map(([label, value]) => `${label}：${value.trim().slice(0, 500)}`).join('\n')
  const body = normalizeText(text)
  const { coverage, passages } = extractionPassages(body)
  const priors = orderedPriors(priorRecords, chapter)
  const characterLedger = reconcileCharacters(priors, { blueprintCharacters: state?.blueprint?.characters })
  const threadLedger = reconcileForeshadowing(priors)
  const candidates = extractionCandidates({
    threads: threadLedger.threads, facts: characterLedger.candidates.facts, chapter, outlineText, passages,
    strategy: candidateStrategy,
  })
  const candidateIds = new Set(candidates.threads.map(thread => thread.threadId))
  const candidateBlock = candidates.threads.length > 0
    ? '【已有伏笔线索候选（threadId 只能原样引用以下编号）】\n' + candidates.threads.map(thread => {
      const plan = thread.plannedReveal ? `｜预计兑现 ${thread.plannedReveal}` : ''
      const anchor = thread.events.find(event => event.valid)
      const source = anchor?.quote || (anchor?.text !== thread.text ? anchor?.text : '')
      const pending = thread.needsVerification ? `｜部分历史待核：${thread.invalidReason || '依据不足'}` : ''
      return `· ${thread.threadId}｜${thread.status}｜埋于 ${thread.firstChapterId}，最近 ${thread.latestChapterId}${plan}${pending}｜${thread.text}${source ? `｜初始依据 ${source}` : ''}`
    }).join('\n')
    : '【已有伏笔线索候选（threadId 只能原样引用以下编号）】\n（无。本章新伏笔的 threadId 必须留空，不要自造编号。）'
  const allowedKnowledgeIds = new Map()
  const sentFactClaims = new Map()
  const factCandidateBlock = candidates.facts.length > 0
    ? '【已有事实/认知编号候选（factId 只能原样引用以下编号；新事实省略 factId）】\n' +
      candidates.facts.map(item => {
        const active = item.claims.filter(claim => claim.active !== false)
        const byViewpoint = new Map(active.map(claim => [claim.character || claim.mode, claim]))
        const claims = [...byViewpoint.values()].sort((a, b) => b.order - a.order).slice(0, 6)
        sentFactClaims.set(item.factId, claims.filter(claim => claim.mode === 'objective' || claim.mode === 'reader')
          .map(claim => textOf(claim.fact, 220).toLowerCase()))
        const details = claims.map(claim => {
          if (claim.character && claim.itemId) {
            if (!allowedKnowledgeIds.has(claim.character)) allowedKnowledgeIds.set(claim.character, new Set())
            allowedKnowledgeIds.get(claim.character).add(claim.itemId)
          }
          const hidden = claim.hiddenFrom?.length ? `，瞒着 ${claim.hiddenFrom.join('、')}` : ''
          return `${claim.mode}${claim.character ? ` ${claim.character}` : ''} [${claim.chapterId}${claim.itemId ? `/${claim.itemId}` : ''}] ${textOf(claim.fact, 220)}${hidden}`
        })
        return `· ${item.factId}｜${details.join('；') || '历史认知已失效，状态待核'}`
      }).join('\n')
    : '【已有事实/认知编号候选（factId 只能原样引用以下编号；新事实省略 factId）】\n（无。新事实不要自造 factId；直接写事实文本、mode 与 via。）'
  const rangeText = range => `[${range.start}, ${range.end})`
  const bodyHeading = `【本章正文（${versionId || '当前稿'}，${body.length} 字符）】`
  const bodyBlock = !coverage.omittedRanges.length ? `${bodyHeading}\n${passages[0]}` : [
    bodyHeading,
    `所读区间（规范化正文 UTF-16，0 起算、末端不含）：${coverage.readRanges.map(rangeText).join('、')}`,
    coverage.omittedRanges.length ? `未读区间：${coverage.omittedRanges.map(rangeText).join('、')}。首尾分段不是连续正文；只能依据所读段落，未读内容保持未知。` : '',
    ...passages.map((passage, index) => `【正文 ${rangeText(coverage.readRanges[index])}】\n${passage}`),
  ].filter(Boolean).join('\n')
  const prompt = [
    `【作品】《${work.title}》${work.author ? `，作者：${work.author}` : ''}`,
    work.storyRequirements?.trim() ? `【故事要求】\n${work.storyRequirements.trim().slice(0, 2000)}` : '',
    `【正式设定与主线摘要】\n${compactBlueprintDigest(state)}`,
    outlineText ? `【本章正式章纲】\n${outlineText}` : '【本章正式章纲】未填写',
    `【前章记忆（截至本章之前）】\n${priorDigest(priors, { characterLedger, threads: threadLedger.threads, candidateIds }) || '（暂无前章记忆）'}`,
    candidateBlock,
    factCandidateBlock,
    [
      '【伏笔关联规则】',
      '1. 只有本章正文明确延续、推进、暂缓或回收上面某条已有线索时，才填它的 threadId，且必须逐字照抄候选编号。',
      '2. 本章新埋下的伏笔 threadId 留空（由程序生成稳定编号）；无法确定是否同一条时一律留空。禁止因文字相近、同名人物/物件或主题相似自行猜测关联，禁止使用候选列表之外的 threadId。',
      '3. event 只能是 planted（首次埋设）、advanced（推进）、deferred（暂缓）、resolved（回收）、updated（修正说明）；status 只能是 open、deferred、resolved。',
      '4. plannedReveal 写预计兑现的章节或时机（可留空）；resolvedAt 写实际回收位置（仅 resolved 时有意义，可留空）。同一条线索后续条目缺省时沿用前一条的 status/plannedReveal/resolvedAt。',
      '5. 关联时必须提供所读正文中的逐字 quote。同名候选需要能区分线索的正文依据；章纲和预计兑现时间只是查找线索。',
    ].join('\n'),
    [
      '【人物认知规则】',
      '1. 只记录本章正文明确写出的事实与人物认知；作者蓝图/章纲只是计划，不是已经发生的事实。',
      '2. knowledgeItems 分开记录：known（人物已知）、misbelief（误信）、suspect（猜测）、secret（人物刻意隐瞒）。via 写 witness（亲见）/relayed（转述）/inferred（推测）/other（其他）。',
      '3. 读者已知（reveals）和客观事实（worldFacts）不会自动变成每个人物的 knowledgeItems；乙未收到转述或未亲见时，不要写他已知。',
      '4. 更正同一人物的旧认知时，factId 填旧事实编号，corrects 优先填该人物的旧认知条目 id。候选写作 [章节/条目 id] 时，只填斜杠后的条目 id。逐字 quote 应体现该人物如何得知更正。首次记录的新事实省略 factId。没有明确清空就不要写 clearedFields。',
      '5. hiddenFrom 仅用于正文明确表明人物刻意隐瞒的对象。未在场、没听见或尚未转述时留空。',
    ].join('\n'),
    '【客观事实和读者揭示】只有正文重新证实或明确更新同一事实时才复用它的 factId。quote 应含能区分候选的原文细节（如用途、对象或结果）。同名、物件被提及或移放均不能证明旧用途，关联不明就省略编号，只记录本章明确支持的信息。',
    bodyBlock,
    '【任务】提取本章摘要、重要事件、人物逐字段状态与认知、时间线、客观世界事实、伏笔、读者揭示和未解决事件，以及与正式设定/主线明显冲突的重大变更信号。',
    '【JSON 结构】\n' + JSON.stringify({
      summary: '150–300 字，写清本章实际发生了什么与结果',
      events: [{ text: '重要事件', importance: 'high 或 normal', quote: '正文逐字摘句（≤60字）' }],
      characters: [{
        name: '规范姓名（优先复用已有姓名或明确别名）',
        aliases: ['明确别名，可空'],
        state: '本章结束时状态', location: '位置（未写到可省略）', emotion: '情绪（未写到可省略）',
        goal: '当前目标（未写到可省略）', relationships: '关系变化',
        knowledge: '旧式摘要可选；有结构化项时可留空',
        knowledgeItems: [{
          factId: '仅复用给定 factId；新事实省略', fact: '人物认知内容',
          mode: 'known|misbelief|suspect|secret', via: 'witness|relayed|inferred|other',
          corrects: '被该人物更正的旧认知条目 id，也可填其旧 factId', hiddenFrom: ['正文明确表明被刻意隐瞒的人物名，可空'],
          quote: '正文依据（≤60字）',
        }],
        clearedFields: ['仅在正文明确遗忘/清空某字段时填，如 location；否则省略'],
        quote: '人物条目正文依据',
      }],
      timeline: [{ time: '故事内时间', text: '事件', quote: '正文依据' }],
      worldFacts: [{ factId: '旧事实原样复用，新事实省略', text: '客观世界/物件/规则事实', quote: '正文依据' }],
      foreshadowing: [{ text: '埋下、推进、暂缓或回收的伏笔', threadId: '已有候选编号原样引用；新伏笔留空，不得自造', event: 'planted|advanced|deferred|resolved|updated', status: 'open|deferred|resolved', plannedReveal: '预计兑现的章节或时机（可留空）', resolvedAt: '实际回收位置（仅 resolved 时填，可留空）', quote: '正文依据' }],
      reveals: [{ factId: '旧事实原样复用，新事实省略', text: '本章向读者揭晓的信息', quote: '正文依据' }],
      unresolved: [{ text: '悬而未决的问题/承诺/威胁', quote: '正文依据' }],
      canonSignals: [{ kind: 'world 或 outline 或 character', summary: '重大新设定或主线变更', reason: '为什么与正式资料冲突或需要作者决定', quote: '正文依据' }],
    }, null, 2),
    '数量上限：events 6、characters 6、timeline 4、worldFacts 5、foreshadowing 5、reveals 4、unresolved 5、canonSignals 3、每人物 knowledgeItems 8。没有就空数组；不要为了凑数补写未发生的认知。',
  ].filter(Boolean).join('\n\n')
  return { prompt, coverage, passages, candidates, allowedKnowledgeIds, sentFactClaims, characterLedger }
}

function buildPrompt(options) {
  return buildExtractionRequest(options).prompt
}

export function createMemoryService({ store, models, blueprint }) {
  const memoryLocks = new KeyedMutex()
  const memoryDir = workId => join(store.workDir(workId), 'memory')
  const memoryFile = workId => join(memoryDir(workId), 'memory.json')
  const batchFile = (workId, batchId) => join(store.workDir(workId), 'batches', `${batchId}.json`)

  const taskLocks = new KeyedMutex()
  const active = new Set()
  const taskFile = id => join(memoryDir(id), 'selection-tasks.json')
  async function selectionTasks(workId) {
    const rows = await readJson(taskFile(workId), [])
    return rows.map(row => row.status === 'queued' && !active.has(row.id)
      ? { ...row, status: 'failed', error: '维护中断，请核对选中稿后重试' } : row)
  }

  async function enqueueSelection(workId, chapterId, expected) {
    return taskLocks.run(workId, async () => {
      const chapter = (await store.getWork(workId)).chapters.find(c => c.id === chapterId)
      if (!chapter || (chapter.selectedVersionId ? 'version:' + chapter.selectedVersionId : chapter.original ? 'original' : 'empty') !== expected) return { status: 'stale' }
      const rows = await selectionTasks(workId)
      const previous = rows.find(row => row.chapterId === chapterId && row.expected === expected && row.status === 'queued')
      if (previous) return previous
      const row = { id: randomUUID(), chapterId, expected, status: 'queued', updatedAt: nowIso() }
      active.add(row.id)
      try {
        await writeJsonAtomic(taskFile(workId), [...rows.filter(r => r.chapterId !== chapterId || r.status === 'queued'), row])
      } catch (error) { active.delete(row.id); throw error }
      setImmediate(async () => {
        try {
          const result = await maintainAfterSave({ workId, chapterId, expected }).catch(error => ({ status: 'failed', error }))
          await taskLocks.run(workId, async () => {
            const current = await selectionTasks(workId)
            const task = current.find(r => r.id === row.id)
            if (!task) return
            task.status = result.status === 'failed' ? 'failed' : result.status === 'stale' ? 'stale' : 'done'
            task.error = result.error?.message
            task.updatedAt = nowIso()
            await writeJsonAtomic(taskFile(workId), current)
          })
        } catch (error) { console.error('[novel-workshop] memory task:', error.code) }
        finally { active.delete(row.id) }
      })
      return row
    })
  }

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

  function currentChapterVersionId(chapter) {
    return chapter?.selectedVersionId || (chapter?.original ? 'original' : '')
  }

  // Pure part of priorRecordsFor: callers that already hold the opened work
  // and normalized memory doc (getState, maintainAfterSave, batch memory) pass
  // them in instead of reading and normalizing the same JSON again.
  function priorRecordsFrom(opened, mem, chapterId, { includeStale = false, workingChapters = null } = {}) {
    const ordered = opened.chapters.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
    const index = ordered.findIndex(item => item.id === chapterId)
    if (index <= 0) return []
    const formal = mem?.chapters || {}
    const usable = (record, expectedVersionId) => Boolean(record)
      && record.valid !== false
      && (Boolean(expectedVersionId) || record.authorEdited === true)
      && record.status === 'done'
      && typeof record.summary === 'string' && record.summary.trim() !== ''
      && record.versionId === expectedVersionId
    const out = []
    for (const chapter of ordered.slice(0, index)) {
      const expectedVersionId = currentChapterVersionId(chapter)
      const formalRecord = formal[chapter.id] || null
      const workingRecord = workingChapters ? (workingChapters[chapter.id] || null) : null
      const meta = {
        chapterId: chapter.id,
        title: chapter.title || '',
        order: chapter.order ?? 0,
        expectedVersionId,
      }
      let chosen = null
      if (workingRecord && usable(workingRecord, expectedVersionId)) chosen = workingRecord
      else if (formalRecord && usable(formalRecord, expectedVersionId)) chosen = formalRecord
      if (chosen) {
        const record = normalizeRecord(chosen)
        out.push({
          ...record,
          ...meta,
          title: chapter.title || record.title || '',
          order: chapter.order ?? record.order ?? 0,
          versionId: record.versionId || expectedVersionId,
          valid: true,
        })
        continue
      }
      if (!includeStale) continue
      // No usable record for the current selection. Surface the best candidate
      // for verification (completed batch working record first, else formal,
      // else whatever exists), or a placeholder when nothing was ever recorded.
      const stalePick = workingRecord && workingRecord.status === 'done'
        ? workingRecord
        : (formalRecord && (formalRecord.status === 'done' || !workingRecord) ? formalRecord : workingRecord)
      if (stalePick) {
        const record = normalizeRecord(stalePick)
        const reasons = []
        if (record.status !== 'done') reasons.push(record.status === 'failed' ? '记忆提取失败，待重试或手动补充' : '记忆尚未完成')
        else if (record.valid === false) reasons.push(record.invalidReason || '记录已标记为无效')
        else if (!String(record.summary || '').trim()) reasons.push('记忆摘要为空')
        if (record.versionId !== expectedVersionId) {
          if (!expectedVersionId) reasons.push('章节当前没有选中的正文版本')
          else reasons.push(`记忆来自 ${record.versionId || '旧稿'}，当前选中 ${expectedVersionId}，版本不一致`)
        }
        out.push({
          ...record,
          ...meta,
          title: chapter.title || record.title || '',
          order: chapter.order ?? record.order ?? 0,
          valid: false,
          expectedVersionId,
          invalidReason: record.invalidReason || reasons.join('；') || '记忆记录与当前所选版本不匹配，待核对',
        })
        continue
      }
      if (expectedVersionId) {
        const placeholder = emptyRecord(chapter.id, chapter.title || '', chapter.order ?? 0)
        placeholder.versionId = ''
        placeholder.status = 'missing'
        out.push({
          ...placeholder,
          ...meta,
          title: chapter.title || '',
          order: chapter.order ?? 0,
          valid: false,
          expectedVersionId,
          invalidReason: `尚未记录当前版本 ${expectedVersionId} 的记忆`,
        })
      }
    }
    // Batch working memory entries are trusted only when completed and matching
    // this chapter's current selected version; otherwise valid formal memory is
    // used instead. Records from other works can never appear here.
    return out
  }

  async function priorRecordsFor(workId, chapterId, options = {}) {
    const opened = options.opened || await store.getWork(workId)
    const mem = options.memoryDoc || await readMemory(workId)
    let workingChapters = null
    if (options.batchId) {
      const batch = Object.prototype.hasOwnProperty.call(options, 'batchDoc')
        ? options.batchDoc
        : await readBatchDoc(workId, options.batchId)
      const working = batch?.workingMemory?.chapters
      if (working && typeof working === 'object') workingChapters = working
    }
    return priorRecordsFrom(opened, mem, chapterId, { includeStale: options.includeStale === true, workingChapters })
  }

  function markDownstream(recordMap, chapterId, chapterOrder, currentRecord, reason, orderById = null) {
    let changed = 0
    for (const [id, record] of Object.entries(recordMap)) {
      if (!record || id === chapterId) continue
      const order = Number(orderById?.get(id) ?? record.order) || 0
      if (!order || order <= (Number(chapterOrder) || 0)) continue
      record.needsRecheck = true
      record.staleReason = `前章 ${chapterId} 的正文/记忆已更新（${reason || '当前有效版本变化'}），请核对本章承接的人物状态、事实与伏笔；后文正文未被删除。`
      changed += 1
    }
    return changed
  }

  async function raiseCanonProposals(workId, memoryDoc, record, signals, propose = blueprint.propose) {
    const proposalIds = Array.isArray(record.proposalIds) ? [...record.proposalIds] : []
    for (const signal of signals || []) {
      const signature = sha1(`${record.chapterId}|${record.versionId}|${signal.kind}|${signal.summary}`, 20)
      const existing = (memoryDoc.proposals || []).find(item => item.signature === signature)
      if (existing) {
        if (existing.proposalId && !proposalIds.includes(existing.proposalId)) proposalIds.push(existing.proposalId)
        continue
      }
      try {
        const result = await propose(workId, {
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
  async function extractRecord({ workId, chapterId, text, versionId, versionKind = '', priorRecords = null, raiseProposals = false, onRecord = null, opened: preopened = null, textHash = '' }) {
    const opened = preopened || await store.getWork(workId)
    const chapter = opened.chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const body = normalizeText(text)
    if (!body.trim()) throw new WorkshopError('memory-empty-text', '章节没有正文，不能提取记忆。')
    const { state, outline } = await readChapterOutline(workId, chapterId)
    const priors = priorRecords
      ? priorRecordsFrom(opened, { chapters: Object.fromEntries(priorRecords.map(record => [record.chapterId, record])) }, chapterId)
      : await priorRecordsFor(workId, chapterId, { opened })
    const { prompt, coverage, passages, candidates, allowedKnowledgeIds, sentFactClaims, characterLedger } = buildExtractionRequest({
      work: opened.work, chapter, chapterOutline: outline, text: body, versionId,
      state, priorRecords: priors,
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
    const ctx = {
      chapterId, versionId, passages, origin: 'ai', workId, characterLedger, allowedKnowledgeIds,
      allowedThreads: new Map(candidates.threads.map(thread => [thread.threadId, thread])),
      sentFactClaims,
      openThreads: candidates.openThreads,
    }
    const record = {
      ...emptyRecord(chapterId, chapter.title, chapter.order),
      versionId,
      versionKind,
      textHash: textHash || hashText(body),
      status: 'done',
      summary,
      extractedAt: nowIso(),
      updatedAt: nowIso(),
      model: { provider: result.route.provider, model: result.route.model },
      usage: result.usage,
      coverage,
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
  async function currentSource(workId, chapterId, preloadedRead) {
    const opened = await store.getWork(workId)
    const chapter = opened.chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const read = preloadedRead || await effectiveRead(workId, chapterId)
    return { opened, chapter, read, versionId: versionKeyOf(read) }
  }

  async function maintainAfterSave({ workId, chapterId, expected, versionId = '', kind = '', read: preloadedRead = null }) {
    return await memoryLocks.run(workId, async () => {
      const { opened, chapter, read, versionId: effectiveVersion } = await currentSource(workId, chapterId, preloadedRead)
      if (versionId && versionId !== effectiveVersion) return { status: 'stale' }
      const key = read.versionId ? 'version:' + read.versionId : read.source === 'original' ? 'original' : 'empty'
      if (expected && key !== expected) return { status: 'stale' }
      const commit = fn => store.withSelection ? store.withSelection(workId, chapterId, key, fn) : fn()
      const body = normalizeText(read.text || '')
      const bodyHash = hashText(body)
      const doc = await readMemory(workId)
      const orderById = new Map(opened.chapters.map(item => [item.id, item.order]))
      const previous = doc.chapters[chapterId] || null
      if (!body.trim()) return commit(async () => {
        if (previous) {
          delete doc.chapters[chapterId]
          markDownstream(doc.chapters, chapterId, chapter.order, null, '该章当前没有正文', orderById)
          await writeMemory(workId, doc)
        }
        return { status: 'empty', record: null, reminders: buildReminders(doc, opened) }
      })
      if (previous && previous.status === 'done' && previous.authorEdited !== true && previous.versionId === effectiveVersion
        && previous.textHash === bodyHash && !previous.needsRecheck) {
        return { status: 'current', record: previous, reminders: buildReminders(doc, opened) }
      }
      if (previous && previous.authorEdited === true && previous.versionId === effectiveVersion
        && previous.textHash === bodyHash && previous.status === 'done') {
        return { status: 'current-author-edited', record: previous, reminders: buildReminders(doc, opened) }
      }
      const priors = priorRecordsFrom(opened, doc, chapterId)
      try {
        const record = await extractRecord({
          workId, chapterId, text: body, versionId: effectiveVersion,
          versionKind: kind || read.version?.kind || read.source,
          priorRecords: priors, raiseProposals: false, opened, textHash: bodyHash,
        })
        // Match blueprint mutations' lock order: blueprint before store.
        const save = propose => commit(async () => {
          if (record.canonSignals.length > 0) await raiseCanonProposals(workId, doc, record, record.canonSignals, propose)
          doc.chapters[chapterId] = record
          const marked = previous ? markDownstream(doc.chapters, chapterId, chapter.order, record, `${previous.versionId || '旧稿'}→${effectiveVersion || '新稿'}`, orderById) : 0
          await writeMemory(workId, doc)
          return { status: 'done', record, downstreamMarked: marked, reminders: buildReminders(doc, opened) }
        })
        return record.canonSignals.length && blueprint?.withProposals ? blueprint.withProposals(workId, save) : save()
      } catch (error) {
        return commit(async () => {
          const failed = failedRecord(previous, { chapterId, title: chapter.title, order: chapter.order, versionId: effectiveVersion, textHash: bodyHash }, error)
          doc.chapters[chapterId] = failed
          let marked = 0
          if (previous && previous.versionId !== effectiveVersion) marked = markDownstream(doc.chapters, chapterId, chapter.order, failed, `${previous.versionId || '旧稿'}→${effectiveVersion || '新稿'}`, orderById)
          await writeMemory(workId, doc)
          return { status: 'failed', record: failed, error: errorInfo(error instanceof WorkshopError ? error : new WorkshopError('memory-failed', errorText(error))), downstreamMarked: marked, reminders: buildReminders(doc, opened) }
        })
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
      if (record.coverage?.omittedRanges?.length) {
        const formatRanges = ranges => ranges.map(({ start, end }) => `[${start}, ${end})`).join('、')
        reminders.push({
          kind: 'partial-memory-coverage', chapterId: chapter.id, title: chapter.title,
          message: `跨章记忆（${record.versionId || '当前稿'}）所读区间 ${formatRanges(record.coverage.readRanges)}，未读区间 ${formatRanges(record.coverage.omittedRanges)}（规范化正文 UTF-16，0 起算、末端不含）。`,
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
    const ordered = opened.chapters.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
    const chapters = ordered.map(chapter => {
      const record = doc.chapters[chapter.id]
      const currentVersion = chapter.selectedVersionId || (chapter.original ? 'original' : '')
      return {
        ...(record
          ? { ...briefRecord(record), title: chapter.title || record.title || '', order: chapter.order }
          : { chapterId: chapter.id, title: chapter.title, order: chapter.order, versionId: '', status: 'empty', summary: '', counts: {}, needsRecheck: false, confirmed: false }),
        currentVersion,
        hasText: Boolean(currentVersion),
        record: options.includeAll ? (record || null) : undefined,
      }
    })
    // Reconcile every chapter's current memory record. Records whose stored
    // version no longer matches the selected text (or that failed) are passed
    // as invalid so their events are marked valid:false and only flag the
    // thread as needing verification; they never overwrite valid state.
    const threadRecords = ordered.map(chapter => {
      const record = doc.chapters[chapter.id]
      if (!record) return null
      const expectedVersionId = currentChapterVersionId(chapter)
      const done = record.status === 'done' && Boolean(String(record.summary || '').trim())
      const versionMatch = done && record.valid !== false && (Boolean(expectedVersionId) || record.authorEdited === true)
        && record.versionId === expectedVersionId
      let invalidReason = ''
      if (!versionMatch) {
        if (!done) invalidReason = record.status === 'failed' ? `记忆提取失败：${record.error?.message || '待重试或手动补充'}` : '记忆尚未完成'
        else if (record.valid === false) invalidReason = record.invalidReason || '记录已标记为无效，待核对'
        else if (!expectedVersionId) invalidReason = '章节当前没有选中的正文版本，记忆来自 ' + (record.versionId || '旧稿')
        else invalidReason = `记忆来自 ${record.versionId || '旧稿'}，当前选中 ${expectedVersionId}，版本不一致`
      }
      return {
        ...normalizeRecord(record),
        chapterId: chapter.id,
        title: chapter.title || record.title || '',
        order: chapter.order ?? record.order ?? 0,
        expectedVersionId,
        valid: versionMatch,
        invalidReason,
      }
    }).filter(Boolean)
    const { threads } = reconcileForeshadowing(threadRecords, { includeInvalid: true })
    const chapterId = options.chapterId && ordered.some(item => item.id === options.chapterId)
      ? options.chapterId
      : (opened.work.selectedChapterId || ordered[0]?.id || '')
    const selectedRecord = chapterId ? (doc.chapters[chapterId] || null) : null
    const targetChapter = ordered.find(item => item.id === chapterId) || null
    let planCharacters = []
    try {
      const planningState = await blueprint.getState(workId, { includeTrialText: false, proposalLimit: 1, trialLimit: 0 })
      planCharacters = Array.isArray(planningState?.blueprint?.characters) ? planningState.blueprint.characters : []
    } catch {}
    const targetPrior = priorRecordsFrom(opened, doc, chapterId, { includeStale: true })
    const validPrior = targetPrior.filter(record => record && record.valid !== false)
    const characterLedger = reconcileCharacters(validPrior, {
      blueprintCharacters: planCharacters,
      targetChapterId: chapterId,
      targetOrder: targetChapter?.order ?? 0,
    })
    const staleCharacterTokens = new Set()
    for (const record of targetPrior.filter(item => item && item.valid === false)) {
      for (const person of record.characters || []) {
        if (typeof person?.name === 'string' && person.name.trim()) staleCharacterTokens.add(person.name.trim())
        for (const alias of Array.isArray(person?.aliases) ? person.aliases : []) {
          if (typeof alias === 'string' && alias.trim()) staleCharacterTokens.add(alias.trim())
        }
      }
    }
    const characterSnapshots = (characterLedger.characters || []).map(snapshot => {
      const touched = staleCharacterTokens.has(snapshot.name)
        || (snapshot.aliases || []).some(alias => staleCharacterTokens.has(alias))
      if (!touched) return snapshot
      return {
        ...snapshot,
        needsVerification: true,
        verificationReasons: [...new Set([
          ...(snapshot.verificationReasons || []),
          '目标章之前存在版本不匹配或无效记忆；已排除该记录，请核对后再采用',
        ])],
      }
    })
    const characterWarnings = [...(characterLedger.warnings || [])]
    if (staleCharacterTokens.size > 0 && characterSnapshots.length > 0) {
      characterWarnings.push('目标章之前存在版本不匹配/无效记忆，已从人物快照排除并标记待核。')
    }
    return {
      workId,
      updatedAt: doc.updatedAt,
      chapterId,
      selected: selectedRecord,
      chapters,
      threads,
      characterSnapshots,
      readerKnown: characterLedger.readerKnown || [],
      objectiveFacts: characterLedger.objectiveFacts || [],
      characterWarnings,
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
      const { opened, chapter, read, versionId } = await currentSource(workId, chapterId)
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
      // A partial author correction belongs to the selected text. Untouched
      // entries from a different version must never be rebound to this version.
      const sameVersion = previous && previous.versionId === versionId
      const record = sameVersion ? normalizeRecord(previous) : emptyRecord(chapterId, chapter.title, chapter.order)
      const ctx = { chapterId, versionId, text: body, origin: 'author', author: true, workId }
      let changed = false
      if (typeof input.summary === 'string') {
        record.summary = textOf(input.summary, MEMORY_LIMITS.summary)
        changed = true
      }
      for (const section of MEMORY_SECTIONS) {
        if (input[section] !== undefined) {
          if (!Array.isArray(input[section])) throw new WorkshopError('invalid-input', `${section} 必须是数组（字符串或对象）。`)
          const previousItems = sameVersion ? record[section] : []
          record[section] = section === 'foreshadowing'
            ? sanitizeForeshadowing(input[section], ctx, previousItems)
            : sanitizeList(section, input[section], ctx)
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
        const orderById = new Map(opened.chapters.map(item => [item.id, item.order]))
        for (const [id, other] of Object.entries(batch.workingMemory.chapters)) {
          if (!other || id === chapterId) continue
          const otherOrder = Number(orderById.get(id) ?? other.order) || 0
          if (otherOrder <= (Number(chapter.order) || 0)) continue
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
    }
    const state = await getState(workId, { chapterId: input.chapterId || undefined })
    return { results, memory: state }
  }

  async function rememberInBatch({ workId, batchId, chapterId, chapterTitle, order, text, versionId, versionKind = '', priorRecords = null, opened = null }) {
    const record = await extractRecord({ workId, chapterId, text, versionId, versionKind, priorRecords, raiseProposals: false, opened })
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
  async function promoteWorkingRecord({ workId, chapterId, record, read: preloadedRead = null }) {
    return await memoryLocks.run(workId, async () => {
      const { opened, chapter, read, versionId } = await currentSource(workId, chapterId, preloadedRead)
      const body = normalizeText(read.text || '')
      const bodyHash = hashText(body)
      if (!body.trim()) return { status: 'empty', record: null }
      if (!record || record.status !== 'done' || record.versionId !== versionId
        || (record.textHash && record.textHash !== bodyHash)) {
        return { status: 'mismatch', record: null }
      }
      const doc = await readMemory(workId)
      const previous = doc.chapters[chapterId] || null
      const orderById = new Map(opened.chapters.map(item => [item.id, item.order]))
      const promoted = normalizeRecord({
        ...record,
        chapterId,
        title: chapter.title,
        order: chapter.order,
        versionId,
        versionKind: record.versionKind || read.version?.kind || read.source || '',
        textHash: bodyHash,
        status: 'done',
        error: null,
        updatedAt: nowIso(),
      })
      if (promoted.canonSignals?.length) await raiseCanonProposals(workId, doc, promoted, promoted.canonSignals)
      doc.chapters[chapterId] = promoted
      const marked = previous && previous.versionId !== versionId
        ? markDownstream(doc.chapters, chapterId, chapter.order, promoted, `${previous.versionId || '旧稿'}→${versionId || '新稿'}`, orderById)
        : 0
      await writeMemory(workId, doc)
      return { status: 'copied', record: promoted, downstreamMarked: marked }
    })
  }

  async function getPriorDigest(workId, chapterId, options = {}) {
    return priorDigest(await priorRecordsFor(workId, chapterId, options))
  }

  return {
    memoryDir, enqueueSelection, selectionTasks,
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
    reconcileForeshadowing,
    selectOpenThreads,
    hashText,
    versionKeyOf,
    buildReminders,
    summarizePending,
    MEMORY_LIMITS,
  }
}
