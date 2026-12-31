import { WorkshopError } from './errors.js'
import { normalizeText } from './util.js'

const MAX_REVIEW_TEXT = 24000

export function squeeze(value) {
  return String(value || '').replace(/\s+/g, '')
}

function findOffset(text, quote) {
  if (!quote) return -1
  const direct = text.indexOf(quote)
  if (direct >= 0) return direct
  const target = squeeze(quote)
  if (!target) return -1
  let cursor = 0
  let built = ''
  const map = []
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index]
    if (/\s/.test(ch)) continue
    built += ch
    map.push(index)
  }
  cursor = built.indexOf(target)
  return cursor >= 0 ? map[cursor] : -1
}

export function splitParagraphOrdinals(text) {
  const lines = normalizeText(text).split('\n')
  const ordinals = []
  let ordinal = 0
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    if (lines[lineIndex].trim()) {
      ordinal += 1
      ordinals.push({ ordinal, lineIndex, text: lines[lineIndex] })
    }
  }
  return { lines, ordinals }
}

export function applyParagraphRevisions(text, revisions, allowedOrdinals = null) {
  const { lines, ordinals } = splitParagraphOrdinals(text)
  const byOrdinal = new Map(ordinals.map(item => [item.ordinal, item]))
  const allowed = allowedOrdinals && allowedOrdinals.length > 0 ? new Set(allowedOrdinals) : null
  const changes = []
  for (const revision of Array.isArray(revisions) ? revisions : []) {
    const ordinal = Number(revision?.index)
    if (!Number.isInteger(ordinal) || !byOrdinal.has(ordinal)) continue
    if (allowed && !allowed.has(ordinal)) continue
    const next = normalizeText(revision?.text ?? '').replace(/\n+$/, '')
    if (!next.trim()) continue
    const current = byOrdinal.get(ordinal).text
    if (next === current) continue
    changes.push({ ordinal, lineIndex: byOrdinal.get(ordinal).lineIndex, text: next })
  }
  if (changes.length === 0) return { text, changedOrdinals: [] }
  // Replace from the bottom so earlier line indexes stay valid.
  for (const change of changes.sort((a, b) => b.lineIndex - a.lineIndex)) {
    lines.splice(change.lineIndex, 1, ...change.text.split('\n'))
  }
  return { text: lines.join('\n'), changedOrdinals: changes.map(item => item.ordinal).sort((a, b) => a - b) }
}

export const REVIEW_TEXT_LIMIT = MAX_REVIEW_TEXT

export function normalizeReviewParagraphs(value, text) {
  const out = []
  if (!Array.isArray(value)) return out
  const { ordinals } = splitParagraphOrdinals(text)
  for (const item of value) {
    if (Number.isInteger(item) && item >= 1) {
      if (item <= ordinals.length) out.push(item)
    } else if (typeof item === 'string' && item.trim()) {
      const needle = squeeze(item).slice(0, 60)
      if (!needle) continue
      for (const entry of ordinals) {
        if (squeeze(entry.text).includes(needle)) { out.push(entry.ordinal); break }
      }
    }
  }
  return [...new Set(out)].sort((a, b) => a - b)
}

export function ordinalEntries(text) {
  const { lines, ordinals } = splitParagraphOrdinals(text)
  const starts = []
  let offset = 0
  for (const line of lines) {
    starts.push(offset)
    offset += line.length + 1
  }
  return ordinals.map(item => ({
    ...item,
    start: starts[item.lineIndex],
    end: starts[item.lineIndex] + item.text.length,
  }))
}

export function formatReviewScope(scope) {
  if (!scope) return ''
  const ranges = (scope.ranges || [])
    .map(range => `第 ${range.start + 1}–${range.end} 字（第 ${range.paragraphStart}–${range.paragraphEnd} 段）`)
    .join('；')
  return `${scope.complete ? '覆盖整章正文' : '仅覆盖部分正文'}：已提供 ${scope.providedChars}/${scope.totalChars} 字，共 ${scope.totalParagraphs} 段${ranges ? `；范围 ${ranges}` : ''}`
}

function scopeExcerpt(fullText, entries, scope, selectedSet = null) {
  if (scope.mode === 'full') return fullText
  const byOrdinal = new Map(entries.map(item => [item.ordinal, item]))
  const chunks = []
  for (const range of scope.ranges) {
    const lines = []
    for (let ordinal = range.paragraphStart; ordinal <= range.paragraphEnd; ordinal += 1) {
      const entry = byOrdinal.get(ordinal)
      if (!entry) continue
      const partial = entry.end > range.end
      const label = selectedSet
        ? (selectedSet.has(ordinal) ? `[段${ordinal}·可改]` : `[段${ordinal}·邻文勿改]`)
        : `[段${ordinal}${partial ? '·节选' : ''}]`
      lines.push(`${label} ${fullText.slice(entry.start, Math.min(entry.end, range.end))}`)
    }
    if (lines.length > 0) chunks.push(lines.join('\n'))
  }
  return chunks.join('\n\n……（未提供的正文已省略）……\n\n')
}

/**
 * Build the exact visible range for a review/revision call.
 * - full: whole chapter fits in maxChars.
 * - prefix: long chapter, only a complete-paragraph prefix is visible.
 * - selection: author-selected paragraphs plus immediate neighbour context,
 *   bounded by maxChars. Omitted selections are reported, never invented.
 * Character ranges are zero-based, half-open offsets in the bound source text.
 */
export function buildReviewScope(text, options = {}) {
  const fullText = normalizeText(text || '')
  const maxChars = Math.max(100, Number(options.maxChars) || MAX_REVIEW_TEXT)
  const entries = ordinalEntries(fullText)
  const totalChars = fullText.length
  const totalParagraphs = entries.length
  const byOrdinal = new Map(entries.map(item => [item.ordinal, item]))
  const requested = [...new Set((Array.isArray(options.targetParagraphs) ? options.targetParagraphs : [])
    .map(item => Number(item))
    .filter(item => Number.isInteger(item) && byOrdinal.has(item)))].sort((a, b) => a - b)

  if (requested.length === 0) {
    let mode = 'full'
    let end = totalChars
    if (totalChars > maxChars) {
      mode = 'prefix'
      const newline = fullText.lastIndexOf('\n', maxChars - 1)
      end = newline > 0 ? newline : maxChars
      end = Math.max(1, Math.min(totalChars, end))
    }
    const provided = entries.filter(item => item.start < end)
    const complete = entries.filter(item => item.end <= end)
    const scope = {
      mode,
      complete: mode === 'full',
      totalChars, totalParagraphs,
      providedChars: end,
      ranges: provided.length > 0
        ? [{ start: 0, end, paragraphStart: provided[0].ordinal, paragraphEnd: provided[provided.length - 1].ordinal }]
        : (end > 0 ? [{ start: 0, end, paragraphStart: 0, paragraphEnd: 0 }] : []),
      paragraphs: provided.map(item => item.ordinal),
      completeParagraphs: complete.map(item => item.ordinal),
      requestedParagraphs: [],
      omittedSelectedParagraphs: [],
    }
    return { scope, text: scopeExcerpt(fullText, entries, scope) }
  }

  const selectedSet = new Set(requested)
  let remaining = maxChars
  const included = new Set()
  const omitted = []
  for (const ordinal of requested) {
    const entry = byOrdinal.get(ordinal)
    const cost = entry.text.length + 1
    if (cost > remaining) { omitted.push(ordinal); continue }
    included.add(ordinal)
    remaining -= cost
  }
  if (included.size === 0) {
    throw new WorkshopError('review-range-too-large', `所选段落超过单次处理上限（${maxChars} 字），当前稿保留；请缩小选段或分批处理。`, { maxChars })
  }
  const neighbours = []
  for (const ordinal of requested) {
    if (!included.has(ordinal)) continue
    if (ordinal > 1 && !selectedSet.has(ordinal - 1)) neighbours.push(ordinal - 1)
    if (ordinal < totalParagraphs && !selectedSet.has(ordinal + 1)) neighbours.push(ordinal + 1)
  }
  for (const ordinal of [...new Set(neighbours)].sort((a, b) => a - b)) {
    if (included.has(ordinal)) continue
    const entry = byOrdinal.get(ordinal)
    if (!entry) continue
    const cost = entry.text.length + 1
    if (cost > remaining) continue
    included.add(ordinal)
    remaining -= cost
  }
  const includedEntries = [...included].sort((a, b) => a - b).map(ordinal => byOrdinal.get(ordinal))
  const ranges = []
  for (const entry of includedEntries) {
    const last = ranges[ranges.length - 1]
    if (last && entry.ordinal === last.paragraphEnd + 1) {
      last.end = entry.end
      last.paragraphEnd = entry.ordinal
    } else {
      ranges.push({ start: entry.start, end: entry.end, paragraphStart: entry.ordinal, paragraphEnd: entry.ordinal })
    }
  }
  const scope = {
    mode: 'selection',
    complete: includedEntries.length === totalParagraphs,
    totalChars, totalParagraphs,
    providedChars: ranges.reduce((sum, range) => sum + (range.end - range.start), 0),
    ranges,
    paragraphs: includedEntries.map(item => item.ordinal),
    completeParagraphs: includedEntries.map(item => item.ordinal),
    requestedParagraphs: requested,
    omittedSelectedParagraphs: omitted,
  }
  return { scope, text: scopeExcerpt(fullText, entries, scope, selectedSet) }
}

export function findOffsetInScope(text, quote, scope) {
  if (!quote) return -1
  if (!scope || !Array.isArray(scope.ranges) || scope.mode === 'full') return findOffset(text, quote)
  for (const range of scope.ranges) {
    const start = Math.max(0, range.start)
    const end = Math.min(text.length, range.end)
    if (end <= start) continue
    const offset = findOffset(text.slice(start, end), quote)
    if (offset >= 0) return start + offset
  }
  return -1
}

/**
 * Apply model paragraph replacements only to allowed global paragraph ordinals.
 * Any out-of-range/unknown index rejects the whole revision; the caller keeps
 * the current draft instead of guessing where a partial return belongs.
 */
export function applyScopedParagraphRevisions(text, revisions, allowedOrdinals = []) {
  const allowed = new Set((allowedOrdinals || []).map(Number).filter(Number.isInteger))
  if (!Array.isArray(revisions)) {
    return {
      text, changedOrdinals: [],
      rejectedReason: '模型没有按本次范围返回可定位的 revisedParagraphs，本次修订未采用，当前稿保留；请改用选段或指定段落后重试。',
    }
  }
  const invalid = []
  for (const revision of revisions) {
    const ordinal = Number(revision?.index)
    if (!Number.isInteger(ordinal) || !allowed.has(ordinal)) {
      invalid.push(Number.isFinite(ordinal) ? String(ordinal) : String(revision?.index))
    }
  }
  if (invalid.length > 0) {
    return {
      text, changedOrdinals: [],
      rejectedReason: `模型返回的段落序号无法定位到本次允许修改的范围（${invalid.slice(0, 8).join('、')}），本次修订未采用，当前稿保留；请改用选段或指定段落后重试。`,
    }
  }
  return applyParagraphRevisions(text, revisions, [...allowed])
}

export function countOrdinalChars(text, ordinals) {
  const wanted = new Set((ordinals || []).map(Number))
  if (wanted.size === 0) return 0
  return ordinalEntries(normalizeText(text)).filter(item => wanted.has(item.ordinal)).reduce((sum, item) => sum + item.text.length, 0)
}
