import { clampInteger, normalizeText } from './util.js'

export const DEFAULT_SEGMENT_CHARS = 3200

// ---------------------------------------------------------------------------
// Segmentation
// ---------------------------------------------------------------------------

const SCENE_BREAK_RE = /^\s*(?:\*{3,}|-{3,}|—{3,}|_{3,}|[◇◆※☆★○●]{1,3}|#{1,6}\s*(?:场景|分镜|转场)\s*[0-9一二三四五六七八九十]*.*|\[(?:场景|转场|分镜)[^\]]*\])\s*$/

function longParagraphBoundaries(source, paragraphStart, paragraphEnd, maxChars) {
  const cuts = []
  let start = paragraphStart
  while (paragraphEnd - start > maxChars) {
    let cut = -1
    const hardLimit = start + maxChars
    for (let index = hardLimit - 1; index >= start + Math.floor(maxChars * 0.4); index -= 1) {
      if (/[。！？…!?；;]/.test(source[index])) {
        cut = index + 1
        while (cut < hardLimit && /[”’」』"'）)]/.test(source[cut])) cut += 1
        break
      }
    }
    if (cut <= start) cut = hardLimit
    cuts.push(cut)
    start = cut
  }
  return cuts
}

/**
 * Split one chapter into scene / continuation segments. Every segment keeps
 * [start, end) offsets into the chapter text so evidence can be traced back to
 * a chapter position and quoted verbatim.
 */
export function segmentChapterText(rawText, options = {}) {
  const source = normalizeText(rawText)
  if (!source.trim()) return []
  const maxChars = clampInteger(options.maxChars ?? options.segmentChars, 800, 12000, DEFAULT_SEGMENT_CHARS)
  const lines = source.split('\n')
  const paragraphs = []
  let current = null
  let emptyRun = 0
  let pendingScene = false
  let cursor = 0
  for (const line of lines) {
    const lineStart = cursor
    const lineEnd = cursor + line.length
    if (!line.trim()) {
      if (current) { current.end = lineEnd; paragraphs.push(current); current = null }
      emptyRun += 1
      if (emptyRun >= 2) pendingScene = true
    } else if (SCENE_BREAK_RE.test(line)) {
      if (current) { current.end = lineStart; paragraphs.push(current); current = null }
      pendingScene = true
      emptyRun = 0
    } else {
      if (!current) current = { start: lineStart, end: lineEnd, sceneBreak: pendingScene }
      else current.end = lineEnd
      pendingScene = false
      emptyRun = 0
    }
    cursor = lineEnd + 1
  }
  if (current) paragraphs.push(current)
  if (paragraphs.length === 0) {
    return [{ id: 's1', index: 0, start: 0, end: source.length, kind: 'scene', chars: source.length }]
  }

  const boundaries = [{ start: 0, kind: 'scene' }]
  for (const paragraph of paragraphs) {
    const last = boundaries[boundaries.length - 1]
    if (paragraph.sceneBreak && paragraph.start > last.start) {
      boundaries.push({ start: paragraph.start, kind: 'scene' })
    } else if (paragraph.start > boundaries[boundaries.length - 1].start) {
      const currentStart = boundaries[boundaries.length - 1].start
      if (paragraph.end - currentStart > maxChars) boundaries.push({ start: paragraph.start, kind: 'continuation' })
    }
    if (paragraph.end - paragraph.start > maxChars) {
      for (const cut of longParagraphBoundaries(source, paragraph.start, paragraph.end, maxChars)) {
        if (cut > boundaries[boundaries.length - 1].start) boundaries.push({ start: cut, kind: 'continuation' })
      }
    }
  }
  // Ensure increasing, de-duplicated starts.
  const clean = []
  for (const boundary of boundaries.sort((a, b) => a.start - b.start)) {
    if (boundary.start < 0 || boundary.start >= source.length) continue
    if (clean.length === 0 || clean[clean.length - 1].start !== boundary.start) clean.push(boundary)
  }
  if (clean.length === 0) clean.push({ start: 0, kind: 'scene' })
  return clean.map((boundary, index) => {
    const end = index + 1 < clean.length ? clean[index + 1].start : source.length
    return { id: `s${index + 1}`, index, start: boundary.start, end, kind: boundary.kind, chars: end - boundary.start }
  })
}

// ---------------------------------------------------------------------------
// Evidence and result normalisation
// ---------------------------------------------------------------------------

export function normalizeQuoteText(value) {
  return String(value ?? '').replace(/\u3000/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Locate a quote verbatim, tolerating whitespace differences. */
export function locateQuote(source, quote) {
  if (typeof source !== 'string' || typeof quote !== 'string') return null
  const q = normalizeQuoteText(quote)
  if (!q) return null
  const direct = source.indexOf(q)
  if (direct >= 0) return { start: direct, end: direct + q.length, quote: source.slice(direct, direct + q.length) }
  const compactChars = []
  const indexMap = []
  for (let index = 0; index < source.length; index += 1) {
    if (!/\s/.test(source[index])) { compactChars.push(source[index]); indexMap.push(index) }
  }
  const compact = compactChars.join('')
  const cq = q.replace(/\s+/g, '')
  if (!cq) return null
  const found = compact.indexOf(cq)
  if (found < 0) return null
  const start = indexMap[found]
  const end = indexMap[found + cq.length - 1] + 1
  return { start, end, quote: source.slice(start, end) }
}
