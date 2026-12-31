/**
 * Pure foreshadowing reconciliation and selection for Novel Workshop.
 *
 * The module has no host or storage dependencies. It merges chapter memory
 * records by the work-internal stable `threadId`, keeps every historical event
 * in directory order, and applies status/plannedReveal/resolvedAt inheritance
 * from the previous event of the same thread. Old items without a threadId get
 * a stable legacy key derived from the record/item id; items are never merged
 * merely because their text is identical.
 *
 * Invalid (stale) records are skipped by default. With `includeInvalid: true`
 * their events stay in the history marked `valid: false` and flag the thread
 * `needsVerification`, but they never overwrite the state derived from valid
 * events (unless a thread has no valid event at all, in which case the invalid
 * events are shown provisionally and flagged for verification).
 */

export type ForeshadowingStatus = 'open' | 'deferred' | 'resolved'
export type ForeshadowingEventKind = 'planted' | 'advanced' | 'deferred' | 'resolved' | 'updated'
export type ForeshadowingProvenanceKey = 'explicit' | 'legacy' | 'mixed'

export interface ForeshadowingSourceRef {
  chapterId?: string
  versionId?: string
  verified?: boolean
  quote?: string
  quoteRejected?: boolean
  note?: string
  [key: string]: unknown
}

export interface ForeshadowingItemInput {
  id?: string
  threadId?: string
  text?: string
  status?: string
  event?: string
  /** Alias accepted for author/model payloads that use "kind" for the event kind. */
  kind?: string
  plannedReveal?: string
  resolvedAt?: string
  quote?: string
  origin?: string
  source?: ForeshadowingSourceRef
  valid?: boolean
  invalidReason?: string
  chapterId?: string
  versionId?: string
  [key: string]: unknown
}

export interface ForeshadowingRecordInput {
  id?: string
  chapterId?: string
  chapterTitle?: string
  title?: string
  order?: number | string
  versionId?: string
  valid?: boolean
  invalidReason?: string
  expectedVersionId?: string
  foreshadowing?: Array<ForeshadowingItemInput | string>
  items?: Array<ForeshadowingItemInput | string>
  [key: string]: unknown
}

export interface ForeshadowingEvent {
  id: string
  threadId: string
  chapterId: string
  chapterTitle: string
  order: number
  versionId: string
  kind: ForeshadowingEventKind
  text: string
  status: ForeshadowingStatus
  plannedReveal: string
  resolvedAt: string
  quote: string
  origin: string
  valid: boolean
  source: ForeshadowingSourceRef
  invalidReason?: string
}

export interface ForeshadowingProvenanceEntry {
  eventId: string
  chapterId: string
  chapterTitle: string
  order: number
  versionId: string
  kind: ForeshadowingEventKind
  status: ForeshadowingStatus
  valid: boolean
  origin: string
  quote: string
  source: ForeshadowingSourceRef
  invalidReason?: string
}

export interface ForeshadowingProvenance {
  key: ForeshadowingProvenanceKey
  threadId: string
  firstEventId: string
  latestEventId: string
  chapters: string[]
  origins: string[]
  entries: ForeshadowingProvenanceEntry[]
}

export interface ForeshadowingThread {
  threadId: string
  text: string
  status: ForeshadowingStatus
  plannedReveal: string
  resolvedAt: string
  firstChapterId: string
  latestChapterId: string
  firstOrder: number
  latestOrder: number
  needsVerification: boolean
  invalidReason: string
  events: ForeshadowingEvent[]
  provenance: ForeshadowingProvenance
}

export interface ReconcileWarning {
  code: string
  message: string
  chapterId?: string
  order?: number
  itemId?: string
  threadId?: string
  invalidReason?: string
}

export interface ReconcileForeshadowingOptions {
  /** Include invalid records/items as valid:false events that flag needsVerification. Default false. */
  includeInvalid?: boolean
}

export interface ReconcileForeshadowingResult {
  threads: ForeshadowingThread[]
  /** Lookup by threadId (plain enumerable entries). Also offers a non-enumerable get(id) for Map-style callers. */
  byId: Record<string, ForeshadowingThread> & { get?: (threadId: string) => ForeshadowingThread | undefined }
  warnings: ReconcileWarning[]
}

export interface SelectOpenThreadsOptions {
  targetOrder?: number
  targetChapterId?: string
  focusText?: string | string[]
  /** Stronger evidence for matching than planning text. */
  bodyText?: string
  limit?: number
  maxChars?: number
}

export interface ThreadSelectionMeta {
  due: boolean
  dueLevel: number
  relevance: number
  recency: number
  chars: number
  rank: number
  reason: string
}

export type SelectedOpenThread = ForeshadowingThread & { selection: ThreadSelectionMeta }

const EVENT_KIND_MAP: Record<string, ForeshadowingEventKind> = {
  planted: 'planted', plant: 'planted', setup: 'planted', 埋设: 'planted', 埋下: 'planted', 伏笔: 'planted',
  advanced: 'advanced', advance: 'advanced', 推进: 'advanced', 发展: 'advanced',
  deferred: 'deferred', defer: 'deferred', 暂缓: 'deferred', 延期: 'deferred', 延后: 'deferred',
  resolved: 'resolved', resolve: 'resolved', 回收: 'resolved', 收束: 'resolved', 已收束: 'resolved', 兑现: 'resolved',
  updated: 'updated', update: 'updated', 更新: 'updated', 修正: 'updated', 补充: 'updated',
}

const STATUS_MAP: Record<string, ForeshadowingStatus> = {
  open: 'open', 未收束: 'open', 未回收: 'open', 待回收: 'open', 埋下: 'open',
  deferred: 'deferred', 暂缓: 'deferred', 延期: 'deferred', 延后: 'deferred',
  resolved: 'resolved', 已收束: 'resolved', 收束: 'resolved', 已回收: 'resolved', 回收: 'resolved', closed: 'resolved',
}

function normToken(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function normalizeStatus(value: unknown): ForeshadowingStatus | '' {
  return STATUS_MAP[normToken(value)] || ''
}

function normalizeEventKind(value: unknown): ForeshadowingEventKind | '' {
  return EVENT_KIND_MAP[normToken(value)] || ''
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function orderOf(value: unknown, fallback: number): number {
  return finiteNumber(value) ?? fallback
}

function shortHash(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash.toString(36).padStart(7, '0')
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values) {
    if (!value || seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

interface DraftEvent {
  recordIndex: number
  itemIndex: number
  order: number
  chapterId: string
  chapterTitle: string
  versionId: string
  itemId: string
  eventId: string
  text: string
  rawEvent: ForeshadowingEventKind | ''
  rawStatus: ForeshadowingStatus | ''
  plannedRaw: string
  resolvedRaw: string
  quote: string
  origin: string
  valid: boolean
  invalidReason: string
  threadId: string
  legacy: boolean
  source: ForeshadowingSourceRef
}

interface ThreadWorkingState {
  events: ForeshadowingEvent[]
  hasValid: boolean
  authoritative: { status: ForeshadowingStatus; plannedReveal: string; resolvedAt: string; text: string }
  lastEffective: { status: ForeshadowingStatus; plannedReveal: string; resolvedAt: string; text: string } | null
  invalidReasons: string[]
  keyKinds: Set<'explicit' | 'legacy'>
}

const INITIAL_STATE = { status: 'open' as ForeshadowingStatus, plannedReveal: '', resolvedAt: '', text: '' }

/**
 * Merge chapter memory records into one thread per stable threadId.
 *
 * @param records chapter memory records ({ chapterId, title, order, versionId, valid?, invalidReason?, foreshadowing: [...] })
 * @param options { includeInvalid?: boolean }
 */
export function reconcileForeshadowing(
  records: ForeshadowingRecordInput[] | null | undefined,
  options: ReconcileForeshadowingOptions = {},
): ReconcileForeshadowingResult {
  const includeInvalid = options?.includeInvalid === true
  const warnings: ReconcileWarning[] = []
  const drafts: DraftEvent[] = []
  const list: ForeshadowingRecordInput[] = Array.isArray(records) ? records : []

  list.forEach((rawRecord, recordIndex) => {
    if (!rawRecord || typeof rawRecord !== 'object') return
    const record = rawRecord
    const chapterId = cleanText(record.chapterId, 120) || cleanText(record.id, 120)
    const chapterTitle = cleanText(record.title, 120) || cleanText(record.chapterTitle, 120)
    const order = orderOf(record.order, recordIndex + 1)
    const recordVersionId = cleanText(record.versionId, 80)
    const recordValid = record.valid !== false
    const recordReasonBase = cleanText(record.invalidReason, 300)
    const recordReason = recordReasonBase || (recordValid ? '' : '记录已标记为无效（待核对）')
    if (!recordValid) {
      warnings.push({
        code: includeInvalid ? 'invalid-record-included' : 'invalid-record-skipped',
        message: includeInvalid
          ? `无效记录已按待核纳入：${chapterId || '未知章节'}（${recordReason}）`
          : `已跳过无效记录：${chapterId || '未知章节'}（${recordReason}）`,
        chapterId,
        order,
        invalidReason: recordReason,
      })
      if (!includeInvalid) return
    }
    const rawItems = Array.isArray(record.foreshadowing)
      ? record.foreshadowing
      : (Array.isArray(record.items) ? record.items : [])
    rawItems.forEach((rawItem, itemIndex) => {
      let item: ForeshadowingItemInput
      if (typeof rawItem === 'string') item = { text: rawItem }
      else if (rawItem && typeof rawItem === 'object' && !Array.isArray(rawItem)) item = rawItem
      else return
      const itemValid = item.valid !== false
      const valid = recordValid && itemValid
      const itemReason = !valid
        ? (cleanText(item.invalidReason, 300) || recordReason || '条目已标记为无效（待核对）')
        : ''
      if (!valid && !includeInvalid) {
        if (recordValid) {
          warnings.push({
            code: 'invalid-item-skipped',
            message: `已跳过无效伏笔条目：${chapterId || '未知章节'}${item.id ? `#${cleanText(item.id, 80)}` : ''}（${itemReason}）`,
            chapterId,
            order,
            itemId: cleanText(item.id, 120),
            invalidReason: itemReason,
          })
        }
        return
      }
      const itemId = cleanText(item.id, 200)
      const explicitThreadId = cleanText(item.threadId, 160)
      const legacy = !explicitThreadId
      const recordKey = chapterId || cleanText(record.id, 120) || `rec${recordIndex + 1}`
      const itemKey = itemId || `idx${itemIndex + 1}:${shortHash(`${cleanText(item.text, 160)}|${itemIndex}`)}`
      const legacyThreadId = `legacy:${recordKey}:${itemKey}`
      const threadId = explicitThreadId || legacyThreadId
      if (legacy) {
        warnings.push({
          code: 'legacy-thread',
          message: `旧伏笔条目没有 threadId，使用稳定旧线程键 ${threadId}（不按同名文字合并）`,
          chapterId,
          order,
          itemId,
          threadId,
        })
      }
      const rawSource = item.source
      const sourceObject = rawSource && typeof rawSource === 'object' && !Array.isArray(rawSource)
        ? rawSource as ForeshadowingSourceRef
        : null
      const source: ForeshadowingSourceRef = sourceObject
        ? {
          ...sourceObject,
          chapterId: cleanText(sourceObject.chapterId, 120) || chapterId,
          versionId: cleanText(sourceObject.versionId, 80) || recordVersionId || '',
        }
        : { chapterId, versionId: recordVersionId || '', verified: false }
      const quote = cleanText(item.quote, 200) || cleanText(source.quote, 200)
      const eventId = itemId || `ev_${chapterId || `r${recordIndex + 1}`}_${order}_${itemIndex + 1}`
      drafts.push({
        recordIndex,
        itemIndex,
        order,
        chapterId,
        chapterTitle,
        versionId: recordVersionId || cleanText(item.versionId, 80) || cleanText(source.versionId, 80) || '',
        itemId,
        eventId,
        text: cleanText(item.text, 400),
        rawEvent: normalizeEventKind(item.event ?? item.kind),
        rawStatus: normalizeStatus(item.status),
        plannedRaw: cleanText(item.plannedReveal, 300),
        resolvedRaw: cleanText(item.resolvedAt, 200),
        quote,
        origin: cleanText(item.origin, 40) || 'ai',
        valid,
        invalidReason: itemReason,
        threadId,
        legacy,
        source,
      })
    })
  })

  // Directory order is authoritative; equal orders keep the input record/item order.
  drafts.sort((left, right) => (left.order - right.order)
    || (left.recordIndex - right.recordIndex)
    || (left.itemIndex - right.itemIndex))

  const working = new Map<string, ThreadWorkingState>()
  for (const draft of drafts) {
    let state = working.get(draft.threadId)
    if (!state) {
      state = {
        events: [],
        hasValid: false,
        authoritative: { ...INITIAL_STATE },
        lastEffective: null,
        invalidReasons: [],
        keyKinds: new Set(),
      }
      working.set(draft.threadId, state)
    }
    state.keyKinds.add(draft.legacy ? 'legacy' : 'explicit')

    // Valid events inherit from the last valid state only (invalid records never
    // rewrite current state). Invalid events inherit from the valid state when
    // it exists, otherwise they chain on the previous included event so their
    // claimed fields can still be displayed as a provisional history.
    const base = draft.valid
      ? (state.hasValid ? state.authoritative : INITIAL_STATE)
      : (state.hasValid ? state.authoritative : (state.lastEffective || INITIAL_STATE))
    const prevStatus = draft.valid
      ? (state.hasValid ? state.authoritative.status : '')
      : (state.lastEffective ? state.lastEffective.status : '')
    const missingAnchor = !state.hasValid && !draft.legacy && draft.origin !== 'author'
      && (draft.rawEvent
        ? draft.rawEvent !== 'planted'
        : draft.rawStatus === 'resolved' || draft.rawStatus === 'deferred')
    const invalidReason = draft.invalidReason || (missingAnchor ? '没有找到当前目录与版本中的有效埋设，关联待核' : '')
    const valid = draft.valid && !missingAnchor
    if (draft.valid && missingAnchor) {
      warnings.push({
        code: 'missing-thread-anchor', message: `伏笔 ${draft.threadId}（${draft.chapterId}）${invalidReason}。`,
        chapterId: draft.chapterId, itemId: draft.itemId, threadId: draft.threadId, invalidReason,
      })
    }

    let kind: ForeshadowingEventKind
    if (draft.rawEvent) kind = draft.rawEvent
    else if (draft.rawStatus === 'resolved') kind = 'resolved'
    else if (draft.rawStatus === 'deferred') kind = 'deferred'
    else if (!prevStatus) kind = 'planted'
    else kind = 'advanced'

    let status: ForeshadowingStatus = base.status || 'open'
    if (draft.rawStatus) status = draft.rawStatus
    else if (kind === 'resolved') status = 'resolved'
    else if (kind === 'deferred') status = 'deferred'

    const plannedReveal = draft.plannedRaw || base.plannedReveal || ''
    const resolvedAt = status === 'resolved' ? (draft.resolvedRaw || base.resolvedAt || '') : ''
    const text = draft.text || base.text || ''
    if (!text) {
      warnings.push({
        code: 'missing-text',
        message: `伏笔条目缺少文本，已跳过：${draft.chapterId || '未知章节'}${draft.itemId ? `#${draft.itemId}` : ''}`,
        chapterId: draft.chapterId,
        order: draft.order,
        itemId: draft.itemId,
        threadId: draft.threadId,
      })
      continue
    }

    const event: ForeshadowingEvent = {
      id: draft.eventId,
      threadId: draft.threadId,
      chapterId: draft.chapterId,
      chapterTitle: draft.chapterTitle,
      order: draft.order,
      versionId: draft.versionId,
      kind,
      text,
      status,
      plannedReveal,
      resolvedAt,
      quote: draft.quote,
      origin: draft.origin,
      valid,
      source: draft.source,
      ...(invalidReason ? { invalidReason } : {}),
    }
    state.events.push(event)
    state.lastEffective = { status, plannedReveal, resolvedAt, text }
    if (valid) {
      state.authoritative = { status, plannedReveal, resolvedAt, text }
      state.hasValid = true
    } else if (invalidReason && !state.invalidReasons.includes(invalidReason)) {
      state.invalidReasons.push(invalidReason)
    }
  }

  const threads: ForeshadowingThread[] = []
  for (const [threadId, state] of working) {
    const events = state.events
    if (events.length === 0) continue
    const validEvents = events.filter(event => event.valid)
    const authoritativeEvents = validEvents.length > 0 ? validEvents : events
    const first = authoritativeEvents[0]
    const last = authoritativeEvents[authoritativeEvents.length - 1]
    const invalidEvents = events.filter(event => !event.valid)
    const invalidReasons = uniqueStrings(invalidEvents.map(event => event.invalidReason || '').concat(state.invalidReasons))
    const provenanceKey: ForeshadowingProvenanceKey = state.keyKinds.size > 1
      ? 'mixed'
      : (state.keyKinds.has('legacy') ? 'legacy' : 'explicit')
    threads.push({
      threadId,
      text: last.text || first.text,
      status: last.status,
      plannedReveal: last.plannedReveal || '',
      resolvedAt: last.resolvedAt || '',
      firstChapterId: first.chapterId,
      latestChapterId: last.chapterId,
      firstOrder: first.order,
      latestOrder: last.order,
      needsVerification: invalidEvents.length > 0,
      invalidReason: invalidReasons.join('；'),
      events,
      provenance: {
        key: provenanceKey,
        threadId,
        firstEventId: first.id,
        latestEventId: last.id,
        chapters: uniqueStrings(events.map(event => event.chapterId)),
        origins: uniqueStrings(events.map(event => event.origin)),
        entries: events.map(event => ({
          eventId: event.id,
          chapterId: event.chapterId,
          chapterTitle: event.chapterTitle,
          order: event.order,
          versionId: event.versionId,
          kind: event.kind,
          status: event.status,
          valid: event.valid,
          origin: event.origin,
          quote: event.quote,
          source: event.source,
          ...(event.invalidReason ? { invalidReason: event.invalidReason } : {}),
        })),
      },
    })
  }

  threads.sort((left, right) => (left.firstOrder - right.firstOrder)
    || (left.latestOrder - right.latestOrder)
    || (left.threadId < right.threadId ? -1 : left.threadId > right.threadId ? 1 : 0))

  const byId: Record<string, ForeshadowingThread> & { get?: (threadId: string) => ForeshadowingThread | undefined } = {}
  for (const thread of threads) {
    Object.defineProperty(byId, thread.threadId, {
      value: thread,
      enumerable: true,
      configurable: true,
      writable: true,
    })
  }
  if (!Object.prototype.hasOwnProperty.call(byId, 'get')) {
    Object.defineProperty(byId, 'get', {
      value: (threadId: string) => Object.prototype.hasOwnProperty.call(byId, threadId) ? byId[threadId] : undefined,
      enumerable: false,
      configurable: true,
      writable: false,
    })
  }

  return { threads, byId, warnings }
}

function chineseToInt(raw: string): number {
  const digits: Record<string, number> = {
    零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  }
  let section = 0
  let number = 0
  for (const char of raw) {
    if (char in digits) number = digits[char]
    else if (char === '十') { section += (number || 1) * 10; number = 0 }
    else if (char === '百') { section += (number || 1) * 100; number = 0 }
    else if (char === '千') { section += (number || 1) * 1000; number = 0 }
  }
  return section + number
}

function chapterNumbersIn(text: string): number[] {
  if (!text) return []
  const found = new Set<number>()
  const add = (value: number) => {
    if (Number.isFinite(value) && value > 0 && value < 100000) found.add(Math.floor(value))
  }
  // Strip relative phrases such as "下一章" before treating bare numerals as chapter numbers.
  const cleaned = text.replace(/下\s*[一]?\s*[章回话节]|上\s*[一]?\s*[章回话节]|本\s*[章回话节]|这\s*[章回话节]|next\s+chapter/gi, ' ')
  const patterns: Array<{ regex: RegExp; chinese: boolean }> = [
    { regex: /第\s*([0-9]+|[零〇一二两三四五六七八九十百千]+)\s*[章回话节]/g, chinese: true },
    { regex: /([0-9]+|[零〇一二两三四五六七八九十百千]+)\s*[章回话节]/g, chinese: true },
    { regex: /\bch(?:apter)?[_\-]?0*([0-9]{1,5})\b/gi, chinese: false },
  ]
  for (const { regex, chinese } of patterns) {
    let match: RegExpExecArray | null
    while ((match = regex.exec(cleaned)) !== null) {
      const token = match[1]
      add(/^[0-9]+$/.test(token) ? Number(token) : (chinese ? chineseToInt(token) : NaN))
    }
  }
  if (/^[0-9]{1,5}$/.test(cleaned.trim())) add(Number(cleaned.trim()))
  return [...found]
}

function normalizeMatchText(value: string): string {
  return String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function matchTokens(value: string): Set<string> {
  const tokens = new Set<string>()
  const runs = normalizeMatchText(value).match(/[\u3400-\u9fff]+|[a-z0-9]+/g) || []
  for (const run of runs) {
    if (/^[a-z0-9]+$/.test(run)) {
      if (run.length >= 2) tokens.add(run)
    } else if (run.length === 1) {
      tokens.add(run)
    } else {
      for (let index = 0; index < run.length - 1; index += 1) tokens.add(run.slice(index, index + 2))
    }
  }
  return tokens
}

function projectThreadBefore(thread: ForeshadowingThread, targetOrder: number): ForeshadowingThread | null {
  if (!Array.isArray(thread.events) || thread.events.length === 0) {
    const firstOrder = finiteNumber(thread.firstOrder)
    const latestOrder = finiteNumber(thread.latestOrder)
    if (firstOrder !== null && firstOrder >= targetOrder) return null
    if (latestOrder !== null && latestOrder >= targetOrder) return null
    return thread
  }
  const eventsBefore = thread.events.filter(event => orderOf(event.order, 0) < targetOrder)
  if (eventsBefore.length === 0) return null
  const validEvents = eventsBefore.filter(event => event.valid !== false)
  const authoritative = validEvents.length > 0 ? validEvents : eventsBefore
  const first = authoritative[0]
  const last = authoritative[authoritative.length - 1]
  const invalidEvents = eventsBefore.filter(event => event.valid === false)
  const invalidReasons = uniqueStrings(invalidEvents.map(event => cleanText(event.invalidReason, 300)).filter(Boolean))
  return {
    ...thread,
    text: last.text || first.text || thread.text || '',
    status: last.status || thread.status,
    plannedReveal: last.plannedReveal || '',
    resolvedAt: last.resolvedAt || '',
    firstChapterId: first.chapterId || thread.firstChapterId || '',
    latestChapterId: last.chapterId || thread.latestChapterId || '',
    firstOrder: orderOf(first.order, thread.firstOrder || 0),
    latestOrder: orderOf(last.order, thread.latestOrder || 0),
    needsVerification: invalidEvents.length > 0,
    invalidReason: invalidReasons.join('；'),
    events: eventsBefore,
  }
}

/**
 * Select unresolved (open/deferred) threads after reconciliation, ranked by
 * due status, relevance to focusText, and recency. When targetOrder is given,
 * each thread is projected to events strictly before that order so future
 * events never leak back into an earlier chapter. Never edits chapter text.
 *
 * `maxChars` counts `thread.text.length + thread.plannedReveal.length` for each
 * selected thread; candidates that do not fit the remaining budget are skipped.
 */
export function selectOpenThreads(
  threads: ForeshadowingThread[] | null | undefined,
  options: SelectOpenThreadsOptions = {},
): SelectedOpenThread[] {
  const list: ForeshadowingThread[] = Array.isArray(threads) ? threads : []
  const opts = options || {}
  const targetChapterId = cleanText(opts.targetChapterId, 120)
  let targetOrder = finiteNumber(opts.targetOrder)
  if (targetOrder === null && targetChapterId) {
    const match = /^ch(?:apter)?[_\-]?\s*0*([0-9]+)$/i.exec(targetChapterId)
    if (match) targetOrder = Number(match[1])
  }
  const focusTextRaw = Array.isArray(opts.focusText) ? opts.focusText.join('\n') : String(opts.focusText || '')
  const focusTokens = matchTokens(focusTextRaw)
  const focusNorm = normalizeMatchText(focusTextRaw)
  const bodyTokens = matchTokens(opts.bodyText || '')
  const bodyNorm = normalizeMatchText(opts.bodyText || '')
  const rawLimit = finiteNumber(opts.limit)
  const limit = rawLimit === null ? 8 : Math.max(0, Math.floor(rawLimit))
  if (limit === 0) return []
  const rawMaxChars = finiteNumber(opts.maxChars)
  const maxChars = rawMaxChars === null ? Infinity : Math.max(0, Math.floor(rawMaxChars))

  interface Candidate {
    thread: ForeshadowingThread
    dueLevel: number
    dueReason: string
    relevance: number
    recency: number
    chars: number
  }
  const candidates: Candidate[] = []

  for (const rawThread of list) {
    if (!rawThread || typeof rawThread !== 'object' || !rawThread.threadId) continue
    const projected = targetOrder !== null ? projectThreadBefore(rawThread, targetOrder) : rawThread
    if (!projected) continue
    if (projected.status !== 'open' && projected.status !== 'deferred') continue
    if (projected.events?.length && !projected.events.some(event => event.valid !== false)) continue
    const text = String(projected.text || '')
    const plannedReveal = String(projected.plannedReveal || '')
    const recency = finiteNumber(projected.latestOrder) ?? 0
    let dueLevel = 0
    let dueReason = ''
    const plannedLower = plannedReveal.toLowerCase()
    if (targetChapterId && plannedLower.match(/[a-z0-9_-]+/g)?.includes(targetChapterId.toLowerCase())) {
      dueLevel = 3
      dueReason = `预计兑现命中目标章 ${targetChapterId}`
    }
    const nextRelative = /下\s*[一]?\s*[章回话节]|next\s+chapter/i.test(plannedReveal)
    if (nextRelative && targetOrder !== null && targetOrder === recency + 1 && dueLevel < 3) {
      dueLevel = 2
      dueReason = '预计兑现为下一章'
    }
    if (targetOrder !== null) {
      // Chapter IDs survive reordering. An explicit ID elsewhere in the plan
      // must not become due just because its numeric suffix matches this order.
      const numbers = chapterNumbersIn(plannedReveal.replace(/\bch(?:apter)?[_-][a-z0-9_-]+\b/gi, ''))
      if (numbers.includes(targetOrder)) {
        if (dueLevel < 3) {
          dueLevel = 3
          dueReason = `预计兑现命中第 ${targetOrder} 章`
        }
      } else if (numbers.some(number => number < targetOrder)) {
        if (dueLevel < 1) {
          dueLevel = 1
          const overdue = Math.min(...numbers.filter(number => number < targetOrder))
          dueReason = `预计兑现章节已过（原定第 ${overdue} 章）`
        }
      }
    }
    let relevance = 0
    if (focusTokens.size > 0 || bodyTokens.size > 0) {
      const history = [...new Set([text, ...(projected.events || []).filter(event => event.valid !== false).map(event => event.text)])]
      const threadTokens = matchTokens([plannedReveal, ...history].join(' '))
      for (const token of threadTokens) {
        if (focusTokens.has(token)) relevance += 1
        if (bodyTokens.has(token)) relevance += 3
      }
      const phrases = history.map(normalizeMatchText).filter(phrase => phrase.length >= 2)
      if (phrases.some(phrase => focusNorm.includes(phrase))) relevance += 4
      if (phrases.some(phrase => bodyNorm.includes(phrase))) relevance += 12
    }
    const chars = text.length + plannedReveal.length
    candidates.push({ thread: projected, dueLevel, dueReason, relevance, recency, chars })
  }

  candidates.sort((left, right) => (right.dueLevel - left.dueLevel)
    || (right.relevance - left.relevance)
    || (right.recency - left.recency)
    || ((left.thread.firstOrder || 0) - (right.thread.firstOrder || 0))
    || (left.thread.threadId < right.thread.threadId ? -1 : left.thread.threadId > right.thread.threadId ? 1 : 0))

  const selected: SelectedOpenThread[] = []
  let usedChars = 0
  for (const candidate of candidates) {
    if (selected.length >= limit) break
    if (usedChars + candidate.chars > maxChars) continue
    usedChars += candidate.chars
    const reasons: string[] = []
    if (candidate.dueReason) reasons.push(candidate.dueReason)
    if (candidate.relevance > 0) reasons.push(`关联命中 ${candidate.relevance}`)
    if (candidate.thread.needsVerification) reasons.push('来源待核')
    if (reasons.length === 0) reasons.push('按最近活跃与篇幅筛选')
    selected.push({
      ...candidate.thread,
      selection: {
        due: candidate.dueLevel > 0,
        dueLevel: candidate.dueLevel,
        relevance: candidate.relevance,
        recency: candidate.recency,
        chars: candidate.chars,
        rank: selected.length + 1,
        reason: reasons.join('；'),
      },
    })
  }
  return selected
}
