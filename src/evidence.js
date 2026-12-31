import { extractChangeSignals, splitTextUnits, stableHash } from './diff.js'

/**
 * Pure evidence helpers for read-only downstream review.
 * No file access, service calls, index construction or model calls live here.
 */

const CLASSIFICATION_LABELS = {
  'fact-conflict': '待查冲突',
  'possible-intentional': '可能有意',
  insufficient: '证据不足',
}

const OUTLINE_FIELD_LABELS = {
  summary: '摘要',
  goal: '目标',
  action: '行动',
  motivation: '动机',
  conflict: '冲突',
  causality: '因果',
  relationships: '关系',
  readerKnown: '读者已知',
  deferredReveal: '暂缓揭晓',
  continuity: '必要承接',
  constraints: '章内约束',
  notes: '补充',
  title: '标题',
}

const PENDING_MEMORY_RE = /(待核|待确认|版本不一致|不一致|过期|失效|失败|待重试|需要复核|需复核|pending|stale|recheck|re-check|mismatch|invalid|failed|error)/i
const INACTIVE_KNOWLEDGE_RE = /^(inactive|corrected|superseded|cleared|retracted|revoked)$/i
const BELIEF_RE = /(以为|误以为|错以为|误认|误把|当成|当作|记得|记起|想起|印象|听说|相信|怀疑|猜测|猜想|认为|心想|暗想|觉得|只知|只知道|不知|不知道|知道|得知|明白|意识到|看见|没发现|未发现|没注意|忽略|假装|佯装|故意|刻意|误导|谎称|声称)/u
const SEARCH_RE = /(找|寻找|搜寻|翻找|搜索|查看|检查|来到|走到|走向|赶往|跑去|回到|望向|盯着|摸索|去.{0,12}(?:找|寻|查看|拿|取)|到.{0,12}(?:找|寻|查看))/u
const STRONG_CONTINUITY_RE = /(一直|始终|向来|原本|本来|从来|从未|从没|始终如一|从未变过|没变过|没动过|(?:仍|还)(?:在|位于|放在|留在|是|有|挂|藏|躺|摆))/u
const UPDATE_CUE_RE = /(现在|如今|现下|已经|已|改为|改成|移到|挪到|搬到|换到|放到|放进|藏在|留在|转到|移至|搬至|改到|后来|随后|而在|而是)/u
const PRONOUN_RE = /(他们|她们|我们|你们|他|她|我|你)/u
const GENERIC_TERMS = new Set([
  '已经', '一直', '现在', '时候', '什么', '怎么', '这个', '那个', '一个', '没有', '不是', '可以',
  '不能', '还是', '只是', '自己', '这里', '那里', '起来', '下去', '上来', '出来', '进来', '回来',
  '过来', '仍然', '依旧', '突然', '默默', '似乎', '仿佛', '可能', '大概', '也许', '原来', '本来',
  '原本', '原先', '后来', '于是', '但是', '然而', '因为', '所以', '如果', '虽然', '而且', '并且',
  '没有', '不会', '不能', '不要', '正在', '已经', '曾经', '同时', '随后', '接着', '然后', '仍然',
  '还是', '或是', '或者', '以及', '关于', '对于', '由于', '为了', '除了', '一起', '一样', '这样',
  '那样', '这里', '那里', '哪里', '谁', '什么', '怎么', '为何', '为什么', '我们', '你们', '他们',
  '她们', '它们', '我的', '你的', '他的', '她的', '它的', '本人', '对方', '有人', '没人',
])

function asText(value) {
  return typeof value === 'string' ? value : (value == null ? '' : String(value))
}

function oneLine(value, max = 240) {
  const text = asText(value).replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function edgeClean(value) {
  return asText(value).replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '')
}

function escapeRegExp(value) {
  return asText(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function versionKey(value) {
  return value == null ? '' : String(value)
}

function chapterVersionId(chapter) {
  if (chapter && Object.prototype.hasOwnProperty.call(chapter, 'versionId')) return chapter.versionId
  return ''
}

function normalizeChapter(chapter) {
  const source = chapter?.source === 'original' ? 'original' : chapter?.source === 'empty' ? 'empty' : 'version'
  return {
    chapterId: asText(chapter?.chapterId ?? chapter?.id ?? ''),
    chapterTitle: asText(chapter?.title ?? chapter?.chapterTitle ?? ''),
    order: Number.isFinite(Number(chapter?.order)) ? Number(chapter.order) : 0,
    versionId: Object.prototype.hasOwnProperty.call(chapter || {}, 'versionId') ? chapter.versionId : '',
    versionLabel: asText(chapter?.versionLabel ?? ''),
    source,
    text: asText(chapter?.text ?? ''),
    outline: chapter?.outline && typeof chapter.outline === 'object' ? chapter.outline : {},
  }
}

function outlineEntries(outline) {
  const entries = []
  const walk = (value, path, depth) => {
    if (depth > 4 || value == null) return
    if (typeof value === 'string') {
      if (value) entries.push({ field: path, text: value })
      return
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        const nextPath = `${path}[${index}]`
        if (typeof item === 'string') {
          if (item) entries.push({ field: nextPath, text: item })
        } else {
          walk(item, nextPath, depth + 1)
        }
      })
      return
    }
    if (typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        walk(child, path ? `${path}.${key}` : key, depth + 1)
      }
    }
  }
  if (outline && typeof outline === 'object') {
    for (const [key, value] of Object.entries(outline)) walk(value, key, 0)
  }
  return entries
}

function pushUniqueLocation(results, seen, item) {
  const key = [
    item.chapterId, item.source, item.versionId ?? '', item.field, item.start, item.length,
    item.verified ? '1' : '0', item.statusLabel,
  ].join('\u0001')
  if (seen.has(key)) return
  seen.add(key)
  results.push(item)
}

function missingLocation({
  chapterId = '', chapterTitle = '', versionId = '', source = 'text', field = '',
  quote = '', statusLabel = '未核实：定位不到',
} = {}) {
  return {
    chapterId: asText(chapterId),
    chapterTitle: asText(chapterTitle),
    source: source === 'outline' ? 'outline' : 'text',
    versionId: versionId ?? '',
    field: asText(field),
    start: null,
    length: 0,
    quote: asText(quote),
    verified: false,
    statusLabel: asText(statusLabel || '未核实：定位不到'),
  }
}

/**
 * Find every exact quote occurrence in chapter text and outline field text.
 * Each returned location keeps the chapter's explicit versionId untouched.
 */
export function findQuoteLocations(quote, chapters, options = {}) {
  if (Array.isArray(quote) && typeof chapters === 'string') {
    const swap = quote
    quote = chapters
    chapters = swap
  }
  const needle = typeof quote === 'string' ? quote : asText(quote)
  if (!needle) return []
  const rawList = Array.isArray(chapters) ? chapters : (chapters && typeof chapters === 'object' ? [chapters] : [])
  const includeText = options.includeText !== false
  const includeOutline = options.includeOutline !== false
  const rawMax = Number(options.maxPerField)
  const maxPerField = Number.isFinite(rawMax) ? Math.max(1, Math.min(64, Math.floor(rawMax))) : 8
  const onlyChapterIds = Array.isArray(options.chapterIds) ? new Set(options.chapterIds.map(asText)) : null
  const normalized = rawList
    .map((chapter, index) => ({ chapter: normalizeChapter(chapter), index }))
    .filter(item => !onlyChapterIds || onlyChapterIds.has(item.chapter.chapterId))
    .sort((left, right) => left.chapter.order - right.chapter.order || left.index - right.index)
  const results = []
  const seen = new Set()
  const hitFlags = new Map()
  const flagFor = chapterId => {
    if (!hitFlags.has(chapterId)) hitFlags.set(chapterId, { text: false, outline: false })
    return hitFlags.get(chapterId)
  }
  for (const { chapter } of normalized) {
    let outlineHit = false
    if (includeText && chapter.source !== 'empty' && chapter.text) {
      let from = 0
      let count = 0
      while (count < maxPerField) {
        const at = chapter.text.indexOf(needle, from)
        if (at < 0) break
        pushUniqueLocation(results, seen, {
          chapterId: chapter.chapterId,
          chapterTitle: chapter.chapterTitle,
          source: 'text',
          versionId: chapter.versionId,
          field: '',
          start: at,
          length: needle.length,
          quote: chapter.text.slice(at, at + needle.length),
          verified: true,
          statusLabel: '已核对：正文逐字命中',
        })
        flagFor(chapter.chapterId).text = true
        from = at + needle.length
        count += 1
      }
    }
    if (includeOutline) {
      for (const entry of outlineEntries(chapter.outline)) {
        let from = 0
        let count = 0
        while (count < maxPerField) {
          const at = entry.text.indexOf(needle, from)
          if (at < 0) break
          outlineHit = true
          pushUniqueLocation(results, seen, {
            chapterId: chapter.chapterId,
            chapterTitle: chapter.chapterTitle,
            source: 'outline',
            versionId: chapter.versionId,
            field: entry.field,
            start: at,
            length: needle.length,
            quote: entry.text.slice(at, at + needle.length),
            verified: true,
            statusLabel: '已核对：章纲逐字命中',
          })
          flagFor(chapter.chapterId).outline = true
          from = at + needle.length
          count += 1
        }
      }
    }
    if (options.includeMissing) {
      const flags = flagFor(chapter.chapterId)
      flags.outline = flags.outline || outlineHit
    }
  }
  if (options.includeMissing) {
    for (const { chapter } of normalized) {
      const flags = flagFor(chapter.chapterId)
      if (includeText && chapter.source !== 'empty' && chapter.text && !flags.text) {
        results.push(missingLocation({
          chapterId: chapter.chapterId,
          chapterTitle: chapter.chapterTitle,
          versionId: chapter.versionId,
          source: 'text',
          quote: needle,
          statusLabel: '未核实：定位不到',
        }))
      }
      if (includeOutline && outlineEntries(chapter.outline).length > 0 && !flags.outline) {
        results.push(missingLocation({
          chapterId: chapter.chapterId,
          chapterTitle: chapter.chapterTitle,
          versionId: chapter.versionId,
          source: 'outline',
          quote: needle,
          statusLabel: '未核实：定位不到',
        }))
      }
    }
  }
  return results
}

export function locateQuoteInChapters(quote, chapters, options = {}) {
  return findQuoteLocations(quote, chapters, options)
}

function locateInChapter(quote, chapter, options = {}) {
  const exact = asText(quote)
  if (!exact) {
    return missingLocation({
      chapterId: chapter.chapterId,
      chapterTitle: chapter.chapterTitle,
      versionId: chapter.versionId,
      statusLabel: options.emptyStatusLabel || '未核实：没有可定位的引句',
    })
  }
  const hits = findQuoteLocations(exact, [chapter], {
    includeText: options.includeText !== false,
    includeOutline: options.includeOutline !== false,
    maxPerField: 1,
  })
  if (hits.length > 0) return { ...hits[0] }
  return missingLocation({
    chapterId: chapter.chapterId,
    chapterTitle: chapter.chapterTitle,
    versionId: chapter.versionId,
    quote: exact,
    statusLabel: options.missingStatusLabel || '未核实：定位不到',
  })
}

function fieldLabel(field) {
  const key = asText(field).replace(/\[.*$/, '').split('.').pop()
  return OUTLINE_FIELD_LABELS[key] || key || '章纲'
}

function memoryWarnings(chapter) {
  const warnings = []
  const push = value => {
    const text = oneLine(value, 180)
    if (text && !warnings.includes(text)) warnings.push(text)
  }
  const status = chapter?.memoryStatus
  if (typeof status === 'string') {
    if (PENDING_MEMORY_RE.test(status)) push(`章节记忆状态：${status}`)
  } else if (status && typeof status === 'object') {
    const state = asText(status.status ?? status.state ?? status.kind ?? '')
    const message = asText(status.message ?? status.warning ?? status.reason ?? '')
    if (PENDING_MEMORY_RE.test(state) || PENDING_MEMORY_RE.test(message)) push(message || `章节记忆状态：${state}`)
  }
  if (Array.isArray(chapter?.memoryWarning)) {
    for (const item of chapter.memoryWarning) push(item)
  } else if (typeof chapter?.memoryWarning === 'string' && chapter.memoryWarning.trim()) {
    push(chapter.memoryWarning)
  }
  if (chapter?.memoryVerified === false) push('章节记忆标记为未核实')
  if (chapter?.memoryNeedsRecheck === true) push('章节记忆需要复核')
  const memoryVersion = chapter?.memoryVersionId || chapter?.memory?.versionId || chapter?.memory?.sourceVersionId || ''
  if (memoryVersion && chapter?.versionId && versionKey(memoryVersion) !== versionKey(chapter.versionId)) {
    push(`记忆基于版本 ${memoryVersion}，与当前版本 ${chapter.versionId} 不一致`)
  }
  return warnings
}

function contrastParts(beforeText, afterText) {
  const before = asText(beforeText)
  const after = asText(afterText)
  const limit = Math.min(before.length, after.length)
  let start = 0
  while (start < limit && before[start] === after[start]) start += 1
  let endBefore = before.length - 1
  let endAfter = after.length - 1
  while (endBefore >= start && endAfter >= start && before[endBefore] === after[endAfter]) {
    endBefore -= 1
    endAfter -= 1
  }
  let beforeSlice = before.slice(start, endBefore + 1)
  let afterSlice = after.slice(start, endAfter + 1)
  if (edgeClean(beforeSlice).length <= 1 && edgeClean(afterSlice).length <= 1) {
    const nextBefore = before[endBefore + 1]
    const nextAfter = after[endAfter + 1]
    const prevBefore = before[start - 1]
    const prevAfter = after[start - 1]
    if (nextBefore && nextBefore === nextAfter && /[\p{Script=Han}]/u.test(nextBefore)) {
      beforeSlice += nextBefore
      afterSlice += nextAfter
    } else if (prevBefore && prevBefore === prevAfter && /[\p{Script=Han}]/u.test(prevBefore)) {
      beforeSlice = prevBefore + beforeSlice
      afterSlice = prevAfter + afterSlice
    }
  }
  return {
    before: edgeClean(beforeSlice),
    after: edgeClean(afterSlice),
  }
}

function affirmativeContains(text, term) {
  const source = asText(text).toLowerCase()
  const needle = asText(term).toLowerCase()
  if (!source || !needle) return false
  let from = 0
  while (from <= source.length) {
    const at = source.indexOf(needle, from)
    if (at < 0) return false
    const prefix = source.slice(Math.max(0, at - 10), at)
    const clause = prefix.split(/[，,。.!！？?；;\n]/).pop() || ''
    const recent = clause.split(/而是|但是|却|反而/).pop() || ''
    const negated = /(?:不|没|没有|未|并非|不是|不再|并不|从未|从没|别).{0,4}$/.test(recent)
    if (!negated) return true
    from = at + needle.length
  }
  return false
}

function staleText(text, terms) {
  let work = asText(text)
  for (const newTerm of terms.newTerms) {
    if (terms.oldTerms.some(oldTerm => oldTerm !== newTerm && newTerm.includes(oldTerm))) {
      work = work.split(newTerm).join(' ')
    }
  }
  return work
}

function addTerm(list, term, subject) {
  const clean = edgeClean(term)
  if (!clean || clean.length < 2 || clean.length > 24) return
  if (GENERIC_TERMS.has(clean)) return
  if (subject && clean === subject && list.length > 0) return
  if (list.some(item => item.toLowerCase() === clean.toLowerCase())) return
  list.push(clean)
}

function sideTerms(fragment, sideText, keywords, subject) {
  const terms = []
  const cleanFragment = edgeClean(fragment)
  if (cleanFragment) {
    addTerm(terms, cleanFragment, subject)
    for (const run of cleanFragment.match(/[\p{Script=Han}]+|[A-Za-z0-9_]+/gu) || []) {
      if (!/^[\p{Script=Han}]+$/u.test(run)) {
        addTerm(terms, run, subject)
        continue
      }
      addTerm(terms, run, subject)
      for (const piece of run.split(/[的了着过在是有和与把将被从到去来又也就还都很太更不再没让给向于之其然后却但而仍]/u).filter(Boolean)) {
        addTerm(terms, piece, subject)
        if (piece.length >= 3 && piece.length <= 10) addTerm(terms, piece.slice(0, 2), subject)
        if (piece.length >= 3 && piece.length <= 10) addTerm(terms, piece.slice(-2), subject)
      }
      if (run.length >= 3) {
        for (let index = 0; index < run.length - 1; index += 1) {
          addTerm(terms, run.slice(index, index + 2), subject)
        }
      }
    }
  }
  for (const keyword of Array.isArray(keywords) ? keywords : []) {
    const clean = edgeClean(keyword)
    if (!clean || (subject && clean === subject)) continue
    if (asText(sideText).includes(clean)) addTerm(terms, clean, subject)
  }
  if (terms.length === 0 && subject && asText(sideText)) terms.push(subject)
  return terms.slice(0, 12)
}

function getChangeTerms(change) {
  const subject = edgeClean(change?.subject || '')
  const beforeText = asText(change?.before?.text ?? change?.before?.quote ?? '')
  const afterText = asText(change?.after?.text ?? change?.after?.quote ?? '')
  const parts = contrastParts(beforeText, afterText)
  const keywords = Array.isArray(change?.keywords) ? change.keywords : []
  const oldTerms = sideTerms(parts.before || '', beforeText, keywords, subject)
  const newTerms = sideTerms(parts.after || '', afterText, keywords, subject)
  return { subject, oldTerms, newTerms, keywords, beforeText, afterText, kind: asText(change?.kind || 'fact') }
}

function directAssertion(text, subject, oldTerms) {
  if (!subject || oldTerms.length === 0) return false
  const s = escapeRegExp(subject)
  const clause = '[^，,。！？；;\\n]'
  return oldTerms.some(oldTerm => {
    const o = escapeRegExp(oldTerm)
    const subjectFirst = new RegExp(`${s}${clause}{0,24}?(?:在|位于|放在|留在|躺在|摆在|藏在|挂在|收在|搁在|停在|落到|掉在|仍是|还是|才是)${clause}{0,12}?${o}`, 'u')
    const oldFirst = new RegExp(`${o}${clause}{0,12}?(?:有|放着|躺着|摆着|藏着|留着|是)${clause}{0,12}?${s}`, 'u')
    const continuity = new RegExp(`${s}${clause}{0,16}?(?:一直|始终|向来|原本|本来|从来|从未|从没|仍|还在|依然|依旧)${clause}{0,16}?${o}`, 'u')
    const oldContinuity = new RegExp(`${o}${clause}{0,8}?(?:一直|始终|向来|从未|没动|没变|仍然|依旧)${clause}{0,8}?${s}`, 'u')
    return subjectFirst.test(text) || oldFirst.test(text) || continuity.test(text) || oldContinuity.test(text)
  })
}

function objectContinuity(text, subject, oldTerms) {
  if (!subject || oldTerms.length === 0) return false
  const s = escapeRegExp(subject)
  const clause = '[^，,。！？；;\\n]'
  if (new RegExp(`${s}${clause}{0,16}?(?:一直|始终|向来|原本|本来|从来|从未|从没|仍|还在|依然|依旧)`, 'u').test(text)) return true
  return oldTerms.some(oldTerm => {
    const o = escapeRegExp(oldTerm)
    return new RegExp(`${o}${clause}{0,8}?(?:一直|始终|向来|从未|没动|没变|仍然|依旧)`, 'u').test(text)
  })
}

function updateCue(text, oldTerms, newTerms) {
  if (newTerms.some(term => {
    const t = escapeRegExp(term)
    return new RegExp(`(?:${UPDATE_CUE_RE.source})[^。！？；;\\n]{0,12}?${t}`, 'u').test(text)
  })) return true
  return oldTerms.some(term => {
    const t = escapeRegExp(term)
    return new RegExp(`(?:原本|原来|原先|本来|以前|曾经|曾|先前|起先|最初)[^。！？；;\\n]{0,12}?${t}`, 'u').test(text)
  })
}

function isRelevantUnit(text, terms) {
  const stale = staleText(text, terms)
  const oldAffirmative = terms.oldTerms.some(term => affirmativeContains(stale, term))
  const newAffirmative = terms.newTerms.some(term => affirmativeContains(text, term))
  const hasSubject = Boolean(terms.subject) && text.toLowerCase().includes(terms.subject.toLowerCase())
  const hasBelief = BELIEF_RE.test(text)
  const hasSearch = SEARCH_RE.test(text)
  const hasActionOrState = SEARCH_RE.test(text) || /(在|有|放|留|藏|躺|挂|摆|拿|取|握|掏|带|守|等|看|望|去|到|来)/.test(text)
  const oldPresent = oldAffirmative || oldTermsPresent(text, terms)
  if (!oldPresent && !(hasSubject && terms.oldTerms.length === 0 && !newAffirmative && hasActionOrState)) return false
  if (oldAffirmative && (hasSubject || hasBelief || hasSearch)) return true
  if (!oldAffirmative && !hasSubject && !hasBelief && !hasSearch) return false
  if (terms.oldTerms.length === 0 && hasSubject && !newAffirmative && hasActionOrState) return true
  if (oldPresent && /(找|寻找|搜寻|翻找|查看|检查|以为|误以为|记得|相信|怀疑|声称|假装)/.test(text)) return true
  return false
}

function oldTermsPresent(text, terms) {
  return terms.oldTerms.some(term => text.toLowerCase().includes(term.toLowerCase()))
}

function classifyUnit(unit, terms, snapshots = []) {
  const text = unit.text
  if (!isRelevantUnit(text, terms)) return null
  const stale = staleText(text, terms)
  const oldAffirmative = terms.oldTerms.some(term => affirmativeContains(stale, term))
  const newAffirmative = terms.newTerms.some(term => affirmativeContains(text, term))
  const hasSubject = Boolean(terms.subject) && text.toLowerCase().includes(terms.subject.toLowerCase())
  const hasBelief = BELIEF_RE.test(text)
  const hasSearch = SEARCH_RE.test(text)
  const lower = text.toLowerCase()
  const hasActor = PRONOUN_RE.test(text)
    || snapshots.some(snapshot => snapshot.names.some(name => lower.includes(name.toLowerCase())))
  const update = updateCue(text, terms.oldTerms, terms.newTerms)
  const readerField = unit.source === 'outline' && /^(readerKnown|deferredReveal)(\[|\.|$)/.test(unit.field)
  if (update && !hasBelief && !hasSearch) return { branches: [] }
  if (readerField) return { branches: ['reader'] }
  const branches = []
  const actionSearch = hasSearch && hasActor
  const nonObjectAssertion = oldAffirmative && hasSubject && terms.kind !== 'object' && !hasBelief && !actionSearch
  const missingOldAssertion = terms.oldTerms.length === 0
    && hasSubject && !newAffirmative && !hasSearch && !hasBelief
    && /(在|是|有|放|留|藏|躺|挂|摆|一直|始终|向来|仍|还)/.test(text)
  const narratorLike = !hasBelief && !readerField
    && (objectContinuity(text, terms.subject, terms.oldTerms)
      || directAssertion(text, terms.subject, terms.oldTerms)
      || (unit.source === 'outline' && oldAffirmative && hasSubject && !hasSearch)
      || nonObjectAssertion
      || missingOldAssertion)
  if (narratorLike) branches.push('narrator')
  const characterLike = hasBelief
    || (hasSearch && (hasActor || update || !narratorLike))
    || (hasSearch && !hasSubject && !narratorLike)
  if (characterLike) branches.push('character')
  if (branches.length === 0) return { branches: [], unclear: true, oldAffirmative, newAffirmative, update }
  return { branches, update }
}

function collectTextUnits(chapter) {
  if (chapter.source === 'empty' || !chapter.text) return []
  return splitTextUnits(chapter.text).map(unit => ({
    source: 'text', text: unit.text, start: unit.start, field: '',
  }))
}

function collectOutlineUnits(chapter) {
  const units = []
  for (const entry of outlineEntries(chapter.outline)) {
    for (const unit of splitTextUnits(entry.text)) {
      units.push({ source: 'outline', text: unit.text, start: unit.start, field: entry.field })
    }
  }
  return units
}

function locatorForUnit(unit, chapterRecord) {
  const hits = findQuoteLocations(unit.text, [chapterRecord], {
    includeText: unit.source === 'text',
    includeOutline: unit.source === 'outline',
    maxPerField: 8,
  })
  const hit = hits.find(item => item.source === unit.source
    && item.start === unit.start
    && (unit.source === 'text' || item.field === unit.field)) || hits[0]
  if (hit) return { ...hit }
  return missingLocation({
    chapterId: chapterRecord.chapterId,
    chapterTitle: chapterRecord.chapterTitle,
    versionId: chapterRecord.versionId,
    source: unit.source,
    field: unit.field,
    quote: unit.text,
    statusLabel: '未核实：定位不到',
  })
}

function normalizeSnapshot(raw) {
  const names = []
  const addName = value => {
    const name = asText(value).trim()
    if (name && !names.includes(name)) names.push(name)
  }
  addName(raw?.name)
  for (const alias of Array.isArray(raw?.aliases) ? raw.aliases : []) addName(alias)
  return {
    raw: raw || {},
    name: asText(raw?.name || names[0] || '未命名人物'),
    names,
    ambiguous: raw?.ambiguous === true || raw?.placeholder === true,
    needsVerification: raw?.needsVerification === true,
    verificationReasons: Array.isArray(raw?.verificationReasons) ? raw.verificationReasons : [],
  }
}

function knowledgeModeLabel(mode) {
  if (mode === 'misbelief') return '人物误信'
  if (mode === 'suspect') return '人物猜测'
  if (mode === 'secret') return '人物隐瞒（仍知情）'
  return '人物已知'
}

function itemIsActive(raw, defaultActive = true) {
  if (!raw) return false
  if (typeof raw === 'string') return defaultActive
  if (raw.active === false) return false
  const status = asText(raw.status).toLowerCase()
  if (status && INACTIVE_KNOWLEDGE_RE.test(status)) return false
  if (raw.effective === false) return false
  return defaultActive
}

function collectSnapshotKnowledge(snapInfo) {
  const raw = snapInfo.raw
  const entries = []
  const seen = new Set()
  const add = (input, defaultMode) => {
    if (!input) return
    if (!itemIsActive(input, true)) return
    let text = ''
    let mode = defaultMode
    let source = null
    let quote = ''
    let id = ''
    let verified = false
    if (typeof input === 'string') {
      text = asText(input)
    } else {
      text = asText(input.fact ?? input.text ?? input.knowledge ?? input.summary ?? '')
      mode = asText(input.mode || defaultMode).toLowerCase() || defaultMode
      source = input.source && typeof input.source === 'object' ? input.source : null
      quote = asText(input.quote ?? source?.quote ?? '')
      id = asText(input.id || input.factId || '')
      verified = input.verified === true || source?.verified === true
    }
    const cleanText = text.trim()
    if (!cleanText) return
    const normalizedMode = ['known', 'misbelief', 'suspect', 'secret'].includes(mode) ? mode : defaultMode
    const key = id || `${normalizedMode}|${cleanText}|${quote}|${source?.chapterId || ''}|${source?.versionId || ''}`
    if (seen.has(key)) return
    seen.add(key)
    entries.push({
      id,
      fact: cleanText,
      mode: normalizedMode,
      source,
      quote,
      verified,
      chapterId: asText(source?.chapterId ?? input?.chapterId ?? ''),
      versionId: source && Object.prototype.hasOwnProperty.call(source, 'versionId')
        ? source.versionId
        : (input && typeof input === 'object' && Object.prototype.hasOwnProperty.call(input, 'versionId') ? input.versionId : ''),
    })
  }
  for (const item of Array.isArray(raw?.knownFacts) ? raw.knownFacts : []) add(item, 'known')
  for (const item of Array.isArray(raw?.activeBeliefs) ? raw.activeBeliefs : []) add(item, 'misbelief')
  for (const item of Array.isArray(raw?.secrets) ? raw.secrets : []) add(item, 'secret')
  for (const item of Array.isArray(raw?.knowledgeItems) ? raw.knowledgeItems : []) add(item, 'known')
  if (entries.length === 0 && typeof raw?.knowledge === 'string' && raw.knowledge) add(raw.knowledge, 'known')
  return entries
}

function buildVersionLibrary(input, sourceChapter, laterChapters) {
  const library = []
  const push = (chapterId, title, order, versionId, source, text, outline, versionLabel = '') => {
    if (!chapterId && !versionId) return
    library.push({
      chapterId: asText(chapterId),
      chapterTitle: asText(title),
      order: Number.isFinite(Number(order)) ? Number(order) : 0,
      versionId: versionId ?? '',
      versionLabel: asText(versionLabel),
      source,
      text: asText(text),
      outline: outline && typeof outline === 'object' ? outline : {},
    })
  }
  push(
    sourceChapter.chapterId, sourceChapter.title, sourceChapter.order, input.fromVersionId,
    input.fromVersionId === 'original' ? 'original' : 'version', input.beforeText, {},
  )
  push(
    sourceChapter.chapterId, sourceChapter.title, sourceChapter.order, input.toVersionId,
    input.toVersionId === 'original' ? 'original' : 'version', input.afterText, {},
  )
  for (const chapter of laterChapters) {
    const source = chapter.versionSource === 'original' ? 'original' : chapter.versionSource === 'empty' ? 'empty' : 'version'
    push(
      chapter.chapterId, chapter.title, chapter.order, chapter.versionId,
      source, chapter.text, chapter.outline, chapter.versionLabel,
    )
  }
  return library
}

function verifyKnowledgeItem(item, snapInfo, library, input) {
  const baseChapterId = asText(item.chapterId || item.source?.chapterId || snapInfo.raw?.chapterId || '')
  const baseVersionId = item.versionId ?? item.source?.versionId ?? ''
  const quote = asText(item.quote || item.source?.quote || '')
  const ledgerVerified = item.verified === true || item.source?.verified === true
  const base = {
    chapterId: baseChapterId,
    chapterTitle: '',
    source: 'text',
    versionId: baseVersionId,
    field: '',
    start: null,
    length: 0,
    quote,
    verified: false,
  }
  if (snapInfo.ambiguous) return { ...base, statusLabel: '待核：人物姓名或别名有歧义' }
  if (snapInfo.needsVerification) return { ...base, statusLabel: '待核：人物台账标记需复核' }
  if (!quote) {
    if (ledgerVerified) return { ...base, verified: true, statusLabel: '已核对：B3台账知情项标记（未附引句）' }
    return { ...base, statusLabel: '未核实：知情项缺少原文引句' }
  }
  const candidates = library.filter(entry => entry.chapterId === baseChapterId)
  const exact = candidates.find(entry => versionKey(entry.versionId) === versionKey(baseVersionId))
  const searchIn = entry => entry && entry.source !== 'empty'
    ? findQuoteLocations(quote, [{
      chapterId: entry.chapterId,
      title: entry.chapterTitle,
      order: entry.order,
      versionId: entry.versionId,
      source: entry.source,
      text: entry.text,
      outline: entry.outline,
    }], { maxPerField: 1 })
    : []
  if (exact && exact.source !== 'empty') {
    const hits = searchIn(exact)
    if (hits.length > 0) {
      const isSourceChapter = exact.chapterId === asText(input.sourceChapter?.chapterId || '')
      const staleSource = isSourceChapter && versionKey(exact.versionId) !== versionKey(input.toVersionId)
      if (staleSource) {
        return {
          ...base,
          ...hits[0],
          verified: false,
          statusLabel: `待核：知情项引句来自旧版本 ${exact.versionId || '旧稿'}（当前 ${input.toVersionId || '新稿'}）`,
        }
      }
      return { ...base, ...hits[0], verified: true, statusLabel: '已核对：知情项引句逐字命中' }
    }
    return { ...base, statusLabel: `未核实：知情项引句未在版本 ${exact.versionId || '未注明'} 定位到` }
  }
  if (versionKey(baseVersionId) === '') {
    const preferred = candidates.find(entry => entry.chapterId === asText(input.sourceChapter?.chapterId || '')
      && versionKey(entry.versionId) === versionKey(input.toVersionId))
      || (candidates.length === 1 ? candidates[0] : null)
    const hits = searchIn(preferred)
    if (hits.length > 0) {
      return { ...base, ...hits[0], verified: true, statusLabel: '已核对：知情项引句逐字命中' }
    }
  }
  const other = candidates.find(entry => entry.chapterId && searchIn(entry).length > 0)
  if (other) {
    return {
      ...base,
      verified: false,
      statusLabel: `待核：知情项引句来自其他版本 ${other.versionId || '未注明'}`,
    }
  }
  if (ledgerVerified) {
    return { ...base, verified: true, statusLabel: '已核对：B3台账来源标记（原文未在本次输入）' }
  }
  return { ...base, statusLabel: '未核实：知情项原文未在本次输入中定位' }
}

function snapshotHasChangeTerms(snapInfo, terms) {
  for (const item of collectSnapshotKnowledge(snapInfo)) {
    const haystack = `${item.fact} ${item.quote}`
    const stale = staleText(haystack, terms)
    if (terms.oldTerms.some(term => affirmativeContains(stale, term))) return true
    if (terms.newTerms.some(term => affirmativeContains(haystack, term))) return true
  }
  return false
}

function resolveActors(unitText, snapshots, terms) {
  const lower = unitText.toLowerCase()
  const direct = snapshots.filter(snap => snap.names.some(name => lower.includes(name.toLowerCase())))
  if (direct.length > 0) return { snapshots: direct, inferred: false }
  const relevant = snapshots.filter(snap => snapshotHasChangeTerms(snap, terms))
  const hasAction = SEARCH_RE.test(unitText) || /(去|到|来到|走到|走向|回到|赶往|跑去|拿|取|查看|检查)/.test(unitText)
  if (relevant.length === 1 && (PRONOUN_RE.test(unitText) || hasAction)) return { snapshots: relevant, inferred: true }
  return { snapshots: [], inferred: false }
}

function analyzeSnapshotKnowledge(snapInfo, terms, library, input) {
  const relevant = []
  let knowsNew = false
  let knowsOld = false
  let believesOld = false
  for (const item of collectSnapshotKnowledge(snapInfo)) {
    const haystack = `${item.fact} ${item.quote}`
    const stale = staleText(haystack, terms)
    const oldAffirmative = terms.oldTerms.some(term => affirmativeContains(stale, term))
    const newAffirmative = terms.newTerms.some(term => affirmativeContains(haystack, term))
    if (!oldAffirmative && !newAffirmative) continue
    const verification = verifyKnowledgeItem(item, snapInfo, library, input)
    const knownMode = item.mode === 'known' || item.mode === 'secret'
    const beliefMode = item.mode === 'misbelief' || item.mode === 'suspect'
    if (newAffirmative && knownMode) knowsNew = true
    if (oldAffirmative && knownMode) knowsOld = true
    if (oldAffirmative && beliefMode) believesOld = true
    relevant.push({ item, verification, oldAffirmative, newAffirmative })
  }
  const pending = snapInfo.ambiguous || snapInfo.needsVerification
    || relevant.some(entry => entry.verification.statusLabel.startsWith('待核'))
  return { snap: snapInfo, items: relevant, knowsNew, knowsOld, believesOld, pending }
}

function knowledgeEvidence(analysis) {
  const items = []
  for (const entry of analysis.items.slice(0, 3)) {
    const verification = entry.verification
    const locator = verification.start == null && !verification.verified
      ? missingLocation({
        chapterId: verification.chapterId,
        chapterTitle: verification.chapterTitle,
        versionId: verification.versionId,
        source: verification.source,
        field: verification.field,
        quote: verification.quote || entry.item.fact,
        statusLabel: verification.statusLabel,
      })
      : {
        chapterId: verification.chapterId || '',
        chapterTitle: verification.chapterTitle || '',
        source: verification.source === 'outline' ? 'outline' : 'text',
        versionId: verification.versionId ?? '',
        field: verification.field || '',
        start: verification.start,
        length: verification.length || 0,
        quote: verification.quote || entry.item.fact,
        verified: verification.verified === true,
        statusLabel: verification.statusLabel,
      }
    const flags = [entry.oldAffirmative ? '涉及旧状态' : '', entry.newAffirmative ? '涉及新状态' : ''].filter(Boolean).join('、')
    items.push({
      ...locator,
      kind: 'knowledge',
      label: `知情依据（${knowledgeModeLabel(entry.item.mode)}）`,
      note: `${analysis.snap.name}：${oneLine(entry.item.fact, 160)}${flags ? `（${flags}）` : ''}`,
      character: analysis.snap.name,
      knowledgeMode: entry.item.mode,
    })
  }
  return items
}

function memoryEvidence(chapter, warnings) {
  return warnings.slice(0, 2).map(warning => ({
    ...missingLocation({
      chapterId: chapter.chapterId,
      chapterTitle: chapter.chapterTitle,
      versionId: chapter.versionId,
      source: 'text',
      field: '',
      quote: '',
      statusLabel: `待核：${warning}`,
    }),
    kind: 'memory',
    label: '章节记忆状态',
    note: warning,
  }))
}

function objectiveEvidence(targetChapter, targetRecord, terms) {
  const results = []
  const list = Array.isArray(targetChapter.objectiveFacts) ? targetChapter.objectiveFacts : []
  for (const raw of list) {
    if (results.length >= 2) break
    const text = typeof raw === 'string' ? raw : asText(raw?.text ?? raw?.fact ?? raw?.summary ?? '')
    if (!text) continue
    const stale = staleText(text, terms)
    const oldAffirmative = terms.oldTerms.some(term => affirmativeContains(stale, term))
    const newAffirmative = terms.newTerms.some(term => affirmativeContains(text, term))
    if (!oldAffirmative || newAffirmative) continue
    const quote = typeof raw === 'object' ? asText(raw?.quote ?? raw?.source?.quote ?? '') : ''
    if (quote) {
      const hits = findQuoteLocations(quote, [targetRecord], { maxPerField: 1 })
      if (hits.length > 0) {
        results.push({
          ...hits[0],
          kind: 'objective-fact',
          label: '后章客观事实台账',
          note: oneLine(text, 180),
        })
        continue
      }
    }
    results.push({
      ...missingLocation({
        chapterId: targetRecord.chapterId,
        chapterTitle: targetRecord.chapterTitle,
        versionId: targetRecord.versionId,
        source: 'text',
        field: '',
        quote,
        statusLabel: quote
          ? '未核实：客观事实台账引句未定位到正文或章纲'
          : '未核实：客观事实台账未附原文引句',
      }),
      kind: 'objective-fact',
      label: '后章客观事实台账',
      note: oneLine(text, 180),
    })
  }
  return results
}

function matchingWorldFacts(worldFacts, terms) {
  const found = []
  for (const raw of Array.isArray(worldFacts) ? worldFacts : []) {
    const text = typeof raw === 'string' ? raw : asText(raw?.text ?? raw?.fact ?? raw?.summary ?? '')
    if (!text) continue
    const stale = staleText(text, terms)
    const oldAffirmative = terms.oldTerms.some(term => affirmativeContains(stale, term))
    const newAffirmative = terms.newTerms.some(term => affirmativeContains(text, term))
    if (oldAffirmative && !newAffirmative) found.push(oneLine(text, 120))
    if (found.length >= 2) break
  }
  return found
}

function stripEvidenceMeta(locator) {
  const { kind, label, note, character, knowledgeMode, ...clean } = locator || {}
  return clean
}

function dedupeEvidence(evidence) {
  const out = []
  const seen = new Set()
  for (const item of evidence) {
    if (!item) continue
    const key = [
      item.kind, item.chapterId, item.source, item.versionId ?? '', item.field,
      item.start, item.length, item.statusLabel, item.note || '',
    ].join('\u0001')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

function confidenceFor(classification, subtype, flags) {
  const { beforeVerified, afterVerified, targetVerified, knowledgeVerified, pending, inferred, readerPlan } = flags
  if (pending) return 'low'
  const base = (beforeVerified ? 1 : 0) + (afterVerified ? 1 : 0) + (targetVerified ? 1 : 0)
  if (classification === 'fact-conflict') return base >= 3 ? 'high' : base >= 2 ? 'medium' : 'low'
  if (classification === 'possible-intentional') {
    if (readerPlan) return base >= 3 ? 'high' : base >= 2 ? 'medium' : 'low'
    const score = base + (knowledgeVerified ? 1 : 0)
    if (score >= 4 && !inferred) return 'high'
    return score >= 2 ? 'medium' : 'low'
  }
  return base >= 3 ? 'medium' : 'low'
}

function makeImpact({
  input, change, sourceBefore, sourceAfter, chapterRecord, changeIndex, chapterOrder,
  classification, subtype, reason, targetEvidence, extraEvidence = [], confidence, actorKey = '',
}) {
  const evidence = dedupeEvidence([
    { ...sourceBefore, kind: 'before', label: '变化前原文', note: `版本 ${versionKey(input.fromVersionId) || '未注明'}` },
    { ...sourceAfter, kind: 'after', label: '变化后原文', note: `版本 ${versionKey(input.toVersionId) || '未注明'}` },
    ...targetEvidence,
    ...extraEvidence,
  ])
  const targetLocs = targetEvidence.map(stripEvidenceMeta)
  const idBase = [
    asText(input.sourceChapter?.chapterId || ''), versionKey(input.fromVersionId), versionKey(input.toVersionId),
    change.id, chapterRecord.chapterId, versionKey(chapterRecord.versionId), subtype, actorKey,
  ].join('|')
  return {
    impact: {
      id: `imp_${stableHash(idBase)}`,
      sourceChapterId: asText(input.sourceChapter?.chapterId || ''),
      fromVersionId: input.fromVersionId ?? '',
      toVersionId: input.toVersionId ?? '',
      changeId: change.id,
      chapterId: chapterRecord.chapterId,
      chapterTitle: chapterRecord.chapterTitle,
      chapterVersionId: chapterRecord.versionId ?? '',
      chapterVersionLabel: chapterRecord.versionLabel || versionKey(chapterRecord.versionId) || '',
      classification,
      label: CLASSIFICATION_LABELS[classification],
      subtype,
      confidence,
      reason,
      change: {
        label: change.label,
        kind: change.kind,
        subject: change.subject,
        before: {
          quote: change.before?.quote || '',
          verified: sourceBefore.verified === true,
          statusLabel: sourceBefore.statusLabel,
        },
        after: {
          quote: change.after?.quote || '',
          verified: sourceAfter.verified === true,
          statusLabel: sourceAfter.statusLabel,
        },
      },
      evidence,
      locators: {
        sourceBefore: stripEvidenceMeta(sourceBefore),
        sourceAfter: stripEvidenceMeta(sourceAfter),
        target: targetLocs[0] || null,
        targets: targetLocs,
      },
      canMarkIntentional: true,
    },
    changeIndex,
    chapterOrder,
  }
}

/**
 * Build read-only downstream impact clues from a changed source chapter and the
 * supplied later chapters (their explicit versions, outlines and B3 ledgers).
 */
export function buildDownstreamImpacts(input = {}) {
  const beforeText = asText(input.beforeText)
  const afterText = asText(input.afterText)
  const signals = extractChangeSignals(beforeText, afterText, {
    maxChanges: input.maxChanges || 12,
  })
  const changes = signals.changes
  const sourceChapter = {
    chapterId: asText(input.sourceChapter?.chapterId || ''),
    title: asText(input.sourceChapter?.title || ''),
    order: input.sourceChapter?.order,
  }
  const emptySummary = { total: 0, factConflict: 0, possibleIntentional: 0, insufficient: 0 }
  const finish = (impacts, note) => ({
    changes,
    impacts,
    summary: {
      total: impacts.length,
      factConflict: impacts.filter(item => item.classification === 'fact-conflict').length,
      possibleIntentional: impacts.filter(item => item.classification === 'possible-intentional').length,
      insufficient: impacts.filter(item => item.classification === 'insufficient').length,
    },
    note,
  })
  if (signals.trivial || changes.length === 0) {
    return finish([], '仅标点、空白或换行变化，不触发后文核对；未改动任何后文。')
  }

  const sourceOrderRaw = Number(sourceChapter.order)
  const sourceOrderFinite = Number.isFinite(sourceOrderRaw)
  const laterRaw = Array.isArray(input.laterChapters) ? input.laterChapters : []
  const laterChapters = []
  laterRaw.forEach((chapter, index) => {
    if (!chapter || typeof chapter !== 'object') return
    if (asText(chapter.chapterId) === sourceChapter.chapterId && sourceChapter.chapterId) return
    const order = Number(chapter.order)
    if (sourceOrderFinite && Number.isFinite(order) && order <= sourceOrderRaw) return
    laterChapters.push({ chapter, index, order: Number.isFinite(order) ? order : Number.POSITIVE_INFINITY })
  })
  laterChapters.sort((left, right) => left.order - right.order || left.index - right.index)
  if (laterChapters.length === 0) {
    return finish([], '没有提供晚于源章节的后文章节，不生成后文影响；不自动改后文。')
  }

  const sourceBeforeChapter = normalizeChapter({
    chapterId: sourceChapter.chapterId,
    title: sourceChapter.title,
    order: sourceChapter.order,
    versionId: input.fromVersionId ?? '',
    source: input.fromVersionId === 'original' ? 'original' : 'version',
    text: beforeText,
    outline: {},
  })
  const sourceAfterChapter = normalizeChapter({
    chapterId: sourceChapter.chapterId,
    title: sourceChapter.title,
    order: sourceChapter.order,
    versionId: input.toVersionId ?? '',
    source: input.toVersionId === 'original' ? 'original' : 'version',
    text: afterText,
    outline: {},
  })
  const versionLibrary = buildVersionLibrary(input, sourceChapter, laterChapters.map(item => item.chapter))
  const candidates = []
  const emittedIds = new Set()
  const MAX_IMPACTS = Math.max(1, Math.min(48, Number(input.maxImpacts) || 24))
  const worldFacts = Array.isArray(input.worldFacts) ? input.worldFacts : []

  changes.forEach((change, changeIndex) => {
    if (!change) return
    const terms = getChangeTerms(change)
    if (terms.oldTerms.length === 0 && terms.newTerms.length === 0) return
    const sourceBefore = locateInChapter(change.before?.quote || '', sourceBeforeChapter, {
      includeOutline: false,
      emptyStatusLabel: '未核实：变化前没有可定位的引句',
      missingStatusLabel: '未核实：定位不到变化前原文',
    })
    const sourceAfter = locateInChapter(change.after?.quote || '', sourceAfterChapter, {
      includeOutline: false,
      emptyStatusLabel: '未核实：变化后没有可定位的引句',
      missingStatusLabel: '未核实：定位不到变化后原文',
    })
    const changeSourceUnverified = (Boolean(change.before?.quote) && !sourceBefore.verified)
      || (Boolean(change.after?.quote) && !sourceAfter.verified)
    const beforeFlags = {
      beforeVerified: sourceBefore.verified === true,
      afterVerified: sourceAfter.verified === true,
    }
    const worldMatches = matchingWorldFacts(worldFacts, terms)

    for (const { chapter: rawChapter, order } of laterChapters) {
      const chapterSnapshots = (Array.isArray(rawChapter.characterSnapshots) ? rawChapter.characterSnapshots : [])
        .map(normalizeSnapshot)
      const chapterRecord = normalizeChapter({
        chapterId: rawChapter.chapterId,
        title: rawChapter.title,
        order: rawChapter.order,
        versionId: rawChapter.versionId ?? '',
        versionLabel: rawChapter.versionLabel || '',
        source: rawChapter.versionSource === 'original' ? 'original' : rawChapter.versionSource === 'empty' ? 'empty' : 'version',
        text: rawChapter.text,
        outline: rawChapter.outline,
      })
      const pendingWarnings = memoryWarnings(rawChapter)
      const memoryPending = pendingWarnings.length > 0
      const units = [...collectTextUnits(chapterRecord), ...collectOutlineUnits(chapterRecord)]
      const matched = []
      for (const unit of units) {
        const classification = classifyUnit(unit, terms, chapterSnapshots)
        if (!classification) continue
        if (classification.branches.length === 0 && !classification.unclear) continue
        const locator = locatorForUnit(unit, chapterRecord)
        matched.push({
          ...unit,
          locator,
          branches: classification.branches,
          unclear: classification.unclear === true,
        })
      }
      if (matched.length === 0) continue
      const targetEvidenceFor = unitsOfBranch => unitsOfBranch.slice(0, 4).map(entry => ({
        ...entry.locator,
        kind: 'target',
        label: entry.source === 'outline' ? `后文章纲·${fieldLabel(entry.field)}` : '后文正文',
        note: entry.source === 'outline' ? `字段 ${entry.field}` : '后文章节正文',
      }))
      const allTargetsVerified = branchUnits => branchUnits.length > 0
        && branchUnits.every(entry => entry.locator.verified === true)
      const addImpact = ({
        classification, subtype, reason, branchUnits, extraEvidence = [], confidence, actorKey = '',
      }) => {
        const targetEvidence = targetEvidenceFor(branchUnits)
        let finalClassification = classification
        let finalSubtype = subtype
        let finalReason = reason
        let finalConfidence = confidence
        if (changeSourceUnverified) {
          finalClassification = 'insufficient'
          finalSubtype = 'source-unverified'
          finalReason = '变化前或变化后的原文引句未能在传入版本中逐字定位，未下冲突或有意判断；请先核对版本。'
          finalConfidence = 'low'
        } else if (!allTargetsVerified(branchUnits)) {
          finalClassification = 'insufficient'
          finalSubtype = 'target-unverified'
          finalReason = '后文相关引句未能在传入版本中逐字定位，未下冲突或有意判断。'
          finalConfidence = 'low'
        }
        const built = makeImpact({
          input,
          change,
          sourceBefore,
          sourceAfter,
          chapterRecord,
          changeIndex,
          chapterOrder: order,
          classification: finalClassification,
          subtype: finalSubtype,
          reason: finalReason,
          targetEvidence,
          extraEvidence,
          confidence: finalConfidence,
          actorKey,
        })
        if (emittedIds.has(built.impact.id)) return
        emittedIds.add(built.impact.id)
        candidates.push(built)
      }

      const narratorUnits = matched.filter(entry => entry.branches.includes('narrator'))
      if (narratorUnits.length > 0) {
        const targetEvidence = narratorUnits.slice(0, 4).map(entry => ({
          ...entry.locator,
          kind: 'target',
          label: entry.source === 'outline' ? `后文章纲·${fieldLabel(entry.field)}` : '后文正文',
          note: entry.source === 'outline' ? `字段 ${entry.field}` : '后文章节正文',
        }))
        const objective = objectiveEvidence(rawChapter, chapterRecord, terms)
        const extraEvidence = [...objective, ...memoryEvidence(chapterRecord, pendingWarnings)]
        let classification = 'fact-conflict'
        let subtype = narratorUnits.some(entry => entry.source === 'text') ? 'narrator-conflict' : 'plan-conflict'
        let reason = narratorUnits.some(entry => entry.source === 'text')
          ? `后文正文仍以客观陈述沿用旧状态（“${oneLine(targetEvidence[0]?.quote || '', 80)}”），与修改后的新状态不一致；可能是漏改，也可能是尚未交代的有意设定，请核对。`
          : `后文章纲仍把旧状态写成客观事实（“${oneLine(targetEvidence[0]?.quote || '', 80)}”），可能与前文修改不一致，也可能是尚未同步的计划，请核对。`
        if (worldMatches.length > 0) reason += ` 提供的世界事实仍保留旧状态表述（${worldMatches.join('；')}），需一并核对，本函数不改设定。`
        if (memoryPending) {
          classification = 'insufficient'
          subtype = 'memory-unverified'
          reason = `后文疑似沿用旧状态，但本章记忆待核或版本不一致（${pendingWarnings.join('；')}），暂不判为事实冲突。`
        }
        const confidence = confidenceFor(classification, subtype, {
          ...beforeFlags,
          targetVerified: allTargetsVerified(narratorUnits),
          pending: memoryPending,
        })
        addImpact({
          classification, subtype, reason, branchUnits: narratorUnits, extraEvidence, confidence,
        })
      }

      const readerUnits = matched.filter(entry => entry.branches.includes('reader'))
      if (readerUnits.length > 0) {
        let classification = 'possible-intentional'
        let subtype = 'planned-reader-belief'
        let reason = '后文章纲的读者信息或暂缓揭晓仍沿用旧状态，可能是刻意保留的误导，也可能是漏改；请作者核对。'
        const extraEvidence = memoryEvidence(chapterRecord, pendingWarnings)
        if (memoryPending) {
          classification = 'insufficient'
          subtype = 'memory-unverified'
          reason = `后文章纲的读者信息仍沿用旧状态，但本章记忆待核（${pendingWarnings.join('；')}），暂不下判断。`
        }
        const confidence = confidenceFor(classification, subtype, {
          ...beforeFlags,
          targetVerified: allTargetsVerified(readerUnits),
          pending: memoryPending,
          readerPlan: true,
        })
        addImpact({
          classification, subtype, reason, branchUnits: readerUnits, extraEvidence, confidence,
        })
      }

      const characterUnits = matched.filter(entry => entry.branches.includes('character'))
      if (characterUnits.length > 0) {
        const targetLocs = characterUnits.map(entry => entry.locator)
        const targetVerified = allTargetsVerified(characterUnits)
        const actorGroups = []
        let anyInferred = false
        for (const entry of characterUnits) {
          const actors = resolveActors(entry.text, chapterSnapshots, terms)
          if (actors.inferred) anyInferred = true
          for (const snap of actors.snapshots) {
            let group = actorGroups.find(item => item.snap.name === snap.name)
            if (!group) {
              group = { snap, inferred: actors.inferred, units: [] }
              actorGroups.push(group)
            }
            group.units.push(entry)
            if (!actors.inferred) group.inferred = false
          }
          if (actors.snapshots.length === 0 && actorGroups.length === 0) {
            actorGroups.push({ snap: null, inferred: false, units: [entry] })
          }
        }
        const analyses = actorGroups.map(group => ({
          group,
          ...(group.snap
            ? analyzeSnapshotKnowledge(group.snap, terms, versionLibrary, input)
            : { snap: null, items: [], knowsNew: false, knowsOld: false, believesOld: false, pending: false }),
        }))
        const knowledgeItems = analyses.flatMap(analysis => analysis.snap ? knowledgeEvidence(analysis) : [])
        const pendingActor = analyses.some(analysis => analysis.snap && (analysis.snap.ambiguous || analysis.snap.needsVerification))
        const withNew = analyses.filter(analysis => analysis.snap && analysis.knowsNew)
        const withOld = analyses.filter(analysis => analysis.snap && (analysis.knowsOld || analysis.believesOld))
        const knownSnaps = analyses.map(analysis => analysis.snap).filter(Boolean)
        const actorKey = knownSnaps.map(snap => snap.name).sort().join(',')
        const targetEvidence = characterUnits.slice(0, 4).map(entry => ({
          ...entry.locator,
          kind: 'target',
          label: entry.source === 'outline' ? `后文章纲·${fieldLabel(entry.field)}` : '后文正文',
          note: entry.source === 'outline' ? `字段 ${entry.field}` : '后文章节正文',
        }))
        const extraEvidence = [
          ...knowledgeItems,
          ...memoryEvidence(chapterRecord, pendingWarnings),
        ]
        if (analyses.length === 0 || knownSnaps.length === 0) {
          extraEvidence.push({
            ...missingLocation({
              chapterId: chapterRecord.chapterId,
              chapterTitle: chapterRecord.chapterTitle,
              versionId: chapterRecord.versionId,
              source: 'text',
              quote: '',
              statusLabel: '未核实：人物台账缺少对应知情项',
            }),
            kind: 'knowledge',
            label: '缺少知情依据',
            note: '没有可归属到这段后文的人物台账快照。',
          })
        } else if (!withNew.some(analysis => analysis.items.length > 0) && !withOld.some(analysis => analysis.items.length > 0)) {
          extraEvidence.push({
            ...missingLocation({
              chapterId: chapterRecord.chapterId,
              chapterTitle: chapterRecord.chapterTitle,
              versionId: chapterRecord.versionId,
              source: 'text',
              quote: '',
              statusLabel: '未核实：人物台账没有对应知情项',
            }),
            kind: 'knowledge',
            label: '缺少知情依据',
            note: `${knownSnaps.map(snap => snap.name).join('、')} 的台账未记录关于旧状态或新状态的已知、误信、猜测或隐瞒。`,
          })
        }
        let classification = 'possible-intentional'
        let subtype = 'character-knowledge-consistent'
        let reason = ''
        let pendingForConfidence = false
        let knowledgeVerified = analyses.some(analysis => analysis.items.some(entry => entry.verification.verified === true))
        if (memoryPending) {
          classification = 'insufficient'
          subtype = 'memory-unverified'
          reason = `后文人物仍按旧状态行动或判断，但本章记忆待核或版本不一致（${pendingWarnings.join('；')}），暂不能判断是符合认知还是事实冲突。`
          pendingForConfidence = true
        } else if (pendingActor || knownSnaps.some(snap => snap.ambiguous) || knownSnaps.some(snap => snap.needsVerification)) {
          classification = 'insufficient'
          subtype = 'knowledge-unverified'
          reason = '人物台账或姓名/别名标记为待核、有歧义，暂不能判断是符合当时认知还是承接冲突。'
          pendingForConfidence = true
        } else if (withNew.length > 0) {
          classification = 'possible-intentional'
          subtype = 'character-knowledge-inconsistent'
          const names = withNew.map(analysis => analysis.snap.name).join('、')
          reason = `人物台账显示${names}已知新状态，但后文仍按旧状态行动或判断；可能是刻意误导、隐瞒或角色误信，也可能是承接遗漏，请核对。`
          knowledgeVerified = withNew.some(analysis => analysis.items.some(entry => entry.verification.verified === true))
          if (withNew.some(analysis => analysis.items.some(entry => entry.verification.verified !== true))) {
            reason += ' 知情依据未完全核实或待核，判断强度已降低。'
          }
        } else if (withOld.length > 0) {
          classification = 'possible-intentional'
          subtype = 'character-knowledge-consistent'
          const names = withOld.map(analysis => analysis.snap.name).join('、')
          const staleEvidence = withOld.some(analysis => analysis.pending
            || analysis.items.some(entry => entry.verification.verified !== true))
          reason = `人物台账显示${names}只知道或仍相信旧状态，后文按旧状态行动或判断，可能符合当时认知（可标刻意误导）；请核对是否为本意。`
          if (anyInferred) reason += ' 后文未点名人物，结合唯一相关知情台账推断，需核对归属。'
          if (staleEvidence) reason += ' 部分知情依据未核实或待核，判断强度已降低。'
          knowledgeVerified = withOld.some(analysis => analysis.items.some(entry => entry.verification.verified === true))
        } else {
          classification = 'insufficient'
          subtype = 'missing-knowledge'
          reason = '后文人物仍按旧状态行动或判断，但人物台账缺少对应知情依据，无法判断是角色误信、刻意误导还是承接冲突。'
        }
        const confidence = memoryPending
          ? 'low'
          : confidenceFor(classification, subtype, {
            ...beforeFlags,
            targetVerified,
            knowledgeVerified,
            pending: pendingForConfidence || (classification === 'possible-intentional' && analyses.some(analysis => analysis.pending)),
            inferred: anyInferred,
          })
        addImpact({
          classification, subtype, reason, branchUnits: characterUnits, extraEvidence, confidence, actorKey,
        })
      }

      const unclearUnits = matched.filter(entry => entry.unclear && entry.branches.length === 0)
      if (unclearUnits.length > 0) {
        const extraEvidence = memoryEvidence(chapterRecord, pendingWarnings)
        const classification = 'insufficient'
        const subtype = 'context-unclear'
        const reason = '后文提到旧状态，但语境不足以判断是客观陈述、人物认知还是有意安排，证据不足。'
        const confidence = confidenceFor(classification, subtype, {
          ...beforeFlags,
          targetVerified: allTargetsVerified(unclearUnits),
          pending: memoryPending,
        })
        addImpact({
          classification, subtype, reason, branchUnits: unclearUnits, extraEvidence, confidence,
        })
      }
    }
  })

  if (candidates.length === 0) {
    return finish([], '未在后续正文或章纲中找到与变化相关的引句，不生成核对项；不自动改后文。')
  }
  const priority = { 'fact-conflict': 0, 'possible-intentional': 1, insufficient: 2 }
  candidates.sort((left, right) => priority[left.impact.classification] - priority[right.impact.classification]
    || left.chapterOrder - right.chapterOrder
    || left.changeIndex - right.changeIndex
    || left.impact.subtype.localeCompare(right.impact.subtype)
    || left.impact.id.localeCompare(right.impact.id))
  const impacts = candidates.slice(0, MAX_IMPACTS).map(item => item.impact)
  return finish(
    impacts,
    '只读核对线索：仅依据传入的明确版本、后文正文/章纲及 B3 人物知情台账，不判定错误、不自动改后文；请作者核对后可标记有意安排。',
  )
}
