import { WorkshopError } from './errors.js'
import { normalizeText } from './util.js'

const CN_NUMBER = '0-9０-９零〇一二三四五六七八九十百千万两'
const CHAPTER_RE = new RegExp(`^第[${CN_NUMBER}]{1,12}[章节回篇集话](.*)$`)
const VOLUME_RE = new RegExp(`^第[${CN_NUMBER}]{1,12}[卷部](.*)$`)
const VOLUME_SHORT_RE = new RegExp(`^卷[${CN_NUMBER}]{1,12}(?:[\\s\\u3000:：、.．\\-—–].*)?$`)
const VOLUME_EN_RE = /^(?:Volume|VOLUME|volume|Book|BOOK|book)\s+(?:\d+|[IVXLC]+)(?:[\s:：.\-—–]+.*)?$/
const SPECIAL_RE = new RegExp(`^(?:序章|楔子|引子|前言|序言|尾声|后记|终章|番外(?:[${CN_NUMBER}]+)?)(?:[\\s\\u3000:：、.．\\-—–]+.*)?$`)
const ENGLISH_RE = /^(?:Chapter|CHAPTER|chapter)\s+(?:\d+|[IVXLC]+)(?:[\s:：.\-—–]+.*)?$/
const MARKER_RE = /^\s*===\s*(.*?)\s*===\s*$/
const VOLUME_MARKER_PREFIX = /^\[卷\]\s*/
const CONTINUATION_START = /^[里中是的了在就也都又还和与到说问看想走笑这那有没人我你他她它把被让向从对为以于之其而但可却便才只更最很太]/

function stripHeadingDecoration(line) {
  return line
    .trim()
    .replace(/^#{1,6}\s*/, '')
    .replace(/^\*\*(.+)\*\*$/, '$1')
    .trim()
}

/** Return the cleaned heading text, or null when the line is ordinary prose. */
export function headingTitleOf(line) {
  const text = stripHeadingDecoration(line)
  if (!text || text.length > 90) return null
  if (SPECIAL_RE.test(text) || ENGLISH_RE.test(text)) return text.slice(0, 120)
  const match = text.match(CHAPTER_RE)
  if (!match) return null
  const rest = (match[1] || '').trim()
  if (rest) {
    if (rest.length > 48) return null
    if (CONTINUATION_START.test(rest)) return null
    if (/[，。！？；,;!?]/.test(rest)) return null
    // "第一章初遇" is a common compact Chinese heading, but "第一章里……"
    // is ordinary prose and is rejected above.
    if (!/^[\s\u3000:：、.．\-—–]/.test(match[1])) {
      return text.slice(0, 120)
    }
  }
  return text.slice(0, 120)
}

/** Return a cleaned volume heading, or null when the line is not a volume title. */
export function volumeTitleOf(line) {
  const text = stripHeadingDecoration(line)
  if (!text || text.length > 90) return null
  const match = text.match(VOLUME_RE)
  if (match) {
    const rest = (match[1] || '').trim()
    if (rest) {
      if (rest.length > 48) return null
      if (CONTINUATION_START.test(rest)) return null
      if (/[，。！？；,;!?]/.test(rest)) return null
    }
    return text.slice(0, 120)
  }
  if (VOLUME_SHORT_RE.test(text) || VOLUME_EN_RE.test(text)) return text.slice(0, 120)
  return null
}

/**
 * Basic stage-01 splitter. It recognizes common Chinese chapter headings
 * (including Markdown-decorated ones) and keeps every source character in a
 * contiguous [start, end) range. A failed detection falls back to one chapter
 * so the author can correct boundaries manually; original bytes are untouched.
 */
export function splitChapters(rawText, options = {}) {
  const text = options?.normalized ? String(rawText ?? '') : normalizeText(rawText)
  if (!text.trim()) throw new WorkshopError('empty-source', '导入内容为空，无法创建作品。')
  const headings = []
  const volumeEvents = []
  let cursor = 0
  for (const line of text.split('\n')) {
    const volumeTitle = volumeTitleOf(line)
    if (volumeTitle) {
      volumeEvents.push({ start: cursor, title: volumeTitle, order: volumeEvents.length + 1 })
    } else {
      const title = headingTitleOf(line)
      if (title) headings.push({ start: cursor, title })
    }
    cursor += line.length + 1
  }

  if (headings.length === 0) {
    return {
      chapters: [{
        title: '全文（待手动分章）',
        original: { start: 0, end: text.length, title: '全文（待手动分章）', heading: false },
      }],
      volumes: [],
      summary: {
        method: 'fallback',
        headingCount: 0,
        volumeCount: 0,
        needsManualAttention: true,
        warnings: ['未识别到常见中文章号，已保留为单章；可在右侧“手动分章”校正分界。'],
      },
    }
  }

  const volumeAt = offset => {
    let found = null
    for (const volume of volumeEvents) {
      if (volume.start <= offset) found = volume
      else break
    }
    return found
  }
  const chapters = []
  const firstStart = headings[0].start
  // If everything before the first chapter is only volume heading lines,
  // keep it inside the first chapter so the ranges still cover the source.
  const linesBefore = text.slice(0, firstStart).split('\n')
  const onlyVolumeHeadingsBefore = linesBefore.every(line => !line.trim() || Boolean(volumeTitleOf(line)))
  if (firstStart > 0 && !onlyVolumeHeadingsBefore && text.slice(0, firstStart).trim()) {
    chapters.push({
      title: '序言',
      original: { start: 0, end: firstStart, title: '序言', heading: false },
      volume: volumeAt(0) ? { ...volumeAt(0) } : null,
    })
  }
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index]
    const end = index + 1 < headings.length ? headings[index + 1].start : text.length
    const body = text.slice(heading.start, end)
    if (!body.trim()) continue
    const start = index === 0 && onlyVolumeHeadingsBefore && firstStart > 0 ? 0 : heading.start
    const volume = volumeAt(start)
    chapters.push({
      title: heading.title,
      original: { start, end, title: heading.title, heading: true },
      volume: volume ? { order: volume.order, title: volume.title, start: volume.start } : null,
    })
  }
  if (chapters.length === 0) {
    return splitChapters('')
  }
  const volumes = volumeEvents.map(volume => ({
    order: volume.order,
    title: volume.title,
    start: volume.start,
    chapterCount: chapters.filter(chapter => chapter.volume?.order === volume.order).length,
  })).filter(volume => volume.chapterCount > 0)
  return {
    chapters,
    volumes,
    summary: {
      method: 'headings',
      headingCount: headings.length,
      volumeCount: volumes.length,
      needsManualAttention: false,
      warnings: [],
    },
  }
}

/**
 * Build an editable marker draft from the current chapters. Stripping the
 * marker lines reproduces the original normalized text exactly.
 */
export function buildMarkedDraft(originalText, chapters, options = {}) {
  const original = options?.normalized ? String(originalText ?? '') : normalizeText(originalText)
  const ordered = [...chapters].sort((a, b) => (a.original?.start ?? 0) - (b.original?.start ?? 0))
  const covered = ordered.filter(chapter => chapter.original &&
    Number.isInteger(chapter.original.start) && Number.isInteger(chapter.original.end) &&
    chapter.original.start >= 0 && chapter.original.end <= original.length &&
    chapter.original.end >= chapter.original.start)
  // Insert marker lines at each chapter's start position in the original. Do
  // not join slices with an extra newline: chapter ranges already include the
  // newline before the next heading, and stripping markers must reproduce the
  // original exactly.
  if (covered.length === 0 || covered[0].original.start !== 0) {
    return `=== 全文 ===\n${original}`
  }
  let output = ''
  let insertionCursor = 0
  let previousEnd = 0
  for (const chapter of covered) {
    const { start, end } = chapter.original
    if (start < previousEnd || start > original.length || end > original.length) {
      return `=== 全文 ===\n${original}`
    }
    output += original.slice(insertionCursor, start)
    if (chapter.volume && chapterIndexChangedVolume(covered, chapter)) {
      output += `=== [卷] ${sanitizeMarkerTitle(chapter.volume.title)} ===\n`
    }
    output += `=== ${sanitizeMarkerTitle(chapter.title)} ===\n`
    insertionCursor = start
    previousEnd = end
  }
  output += original.slice(insertionCursor)
  return output
}

function chapterIndexChangedVolume(covered, chapter) {
  const index = covered.indexOf(chapter)
  const previous = index > 0 ? covered[index - 1] : null
  if (!chapter.volume) return false
  if (!previous?.volume) return true
  return previous.volume.order !== chapter.volume.order || previous.volume.title !== chapter.volume.title
}

export function sanitizeMarkerTitle(title) {
  const clean = String(title ?? '').replace(/[\r\n]+/g, ' ').replace(/={2,}/g, '').replace(/\s+/g, ' ').trim()
  return (clean || '未命名章节').slice(0, 120)
}

/**
 * Apply marker-corrected chapter boundaries. Only marker lines may be added
 * or moved; the underlying text must be identical to the saved original.
 */
export function parseManualMarkedDraft(markedText, originalText, options = {}) {
  const marked = normalizeText(markedText)
  const original = options?.originalNormalized ? String(originalText ?? '') : normalizeText(originalText)
  const lines = marked.split('\n')
  const markerIndexes = new Set()
  const rawParts = []
  let preamble = { title: null, lines: [] }
  let current = preamble
  let activeVolume = null
  let pendingVolume = null
  let pendingVolumeLines = []
  let strippedOffset = 0
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(MARKER_RE)
    if (match) {
      if (!match[1].trim()) throw new WorkshopError('manual-split-bad-marker', `第 ${index + 1} 行的分章标题为空。`)
      const markerTitle = match[1].trim()
      if (VOLUME_MARKER_PREFIX.test(markerTitle)) {
        if (pendingVolumeLines.some(line => line.trim())) {
          throw new WorkshopError('manual-split-volume-content', `卷“${pendingVolume}”后面没有章节标记，卷标题与说明必须放在某个章节标记之后。`)
        }
        if (current !== preamble) rawParts.push(current)
        current = { title: null, lines: [], volume: null }
        pendingVolume = markerTitle.replace(VOLUME_MARKER_PREFIX, '').trim()
        if (!pendingVolume) throw new WorkshopError('manual-split-bad-volume', `第 ${index + 1} 行的卷标题为空。`)
        activeVolume = { title: pendingVolume, start: strippedOffset }
        pendingVolumeLines = []
      } else {
        if (current !== preamble) rawParts.push(current)
        current = {
          title: markerTitle,
          lines: [...pendingVolumeLines],
          volume: activeVolume,
          volumeNew: Boolean(pendingVolume),
        }
        pendingVolume = null
        pendingVolumeLines = []
      }
      markerIndexes.add(index)
    } else {
      if (current.title === null && pendingVolume !== null) pendingVolumeLines.push(lines[index])
      else current.lines.push(lines[index])
      strippedOffset += lines[index].length + 1
    }
  }
  if (pendingVolumeLines.length > 0 && pendingVolumeLines.some(line => line.trim())) {
    throw new WorkshopError('manual-split-volume-content', `卷“${pendingVolume}”后面没有章节标记，卷标题与说明必须放在某个章节标记之后。`)
  }
  if (current !== preamble) rawParts.push(current)
  if (markerIndexes.size === 0) {
    throw new WorkshopError('manual-split-no-markers', '没有找到分章标记。请保留或添加“=== 章节标题 ===”整行。')
  }

  // The line after removing markers must be the original, byte-for-byte after
  // newline normalization. This prevents manual split from silently rewriting
  // or losing the saved source text.
  const stripped = lines.filter((_, index) => !markerIndexes.has(index)).join('\n')
  if (stripped !== original) {
    throw new WorkshopError(
      'manual-split-text-changed',
      '手动分章只能插入、移动或修改“=== 标题 ===”整行；原文字句不能改动。改写正文请保存为新版本。',
    )
  }

  const parts = []
  const preambleText = preamble.lines.join('\n')
  if (preambleText.trim()) {
    parts.push({ title: '序言', lines: preamble.lines, heading: false, pendingVolume: null })
  } else if (preamble.lines.length > 0) {
    throw new WorkshopError('manual-split-preamble', '第一个分章标记必须放在全文最开头；标记前不能留下原文或空行。')
  }
  for (const part of rawParts) {
    if (!part.title) continue
    if (!part.lines.join('\n').trim()) {
      const title = part.title.replace(/[\r\n]+/g, ' ').slice(0, 40)
      throw new WorkshopError('manual-split-empty-chapter', `分章“${title}”没有正文，请删除该标记或补回原文。`)
    }
    parts.push({ ...part, title: part.title.replace(/[\r\n]+/g, ' ').slice(0, 120), heading: true })
  }
  if (parts.length === 0) throw new WorkshopError('manual-split-empty', '手动分章没有产生任何章节。')

  let cursor = 0
  const chapters = []
  const volumes = []
  const volumeByKey = new Map()
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]
    const text = part.lines.join('\n')
    const start = part.volumeNew && part.volume && Number.isInteger(part.volume.start) ? part.volume.start : cursor
    // The newline immediately before the next marker line belongs to the
    // preceding chapter, matching the auto-splitter's half-open ranges.
    const end = cursor + text.length + (index < parts.length - 1 ? 1 : 0)
    if (end > original.length) {
      throw new WorkshopError('manual-split-range', '分章边界超出原文范围，请确认标记只放在整行行首。')
    }
    cursor = end
    let volume = null
    if (part.volume && part.volume.title) {
      const title = part.volume.title.replace(/[\r\n]+/g, ' ').slice(0, 120)
      const key = `${part.volume.start}|${title}`
      volume = volumeByKey.get(key)
      if (!volume) {
        volume = { order: volumes.length + 1, title, start: part.volume.start }
        volumes.push(volume)
        volumeByKey.set(key, volume)
      }
    }
    chapters.push({
      title: part.title,
      original: { start, end, title: part.title, heading: part.heading },
      volume: volume ? { order: volume.order, title: volume.title, start: volume.start } : null,
    })
  }
  if (cursor !== original.length) {
    throw new WorkshopError('manual-split-range', '分章范围没有完整覆盖原文，请确认标记只放在整行行首。')
  }
  return {
    chapters,
    volumes,
    summary: {
      method: 'manual',
      headingCount: parts.filter(part => part.heading).length,
      volumeCount: volumes.length,
      needsManualAttention: false,
      warnings: [],
    },
  }
}

const MATERIAL_KINDS = Object.freeze([
  { kind: 'volumeOutline', label: '卷纲', pattern: /(?:分卷)?卷纲|分卷大纲|分卷细纲/ },
  { kind: 'chapterOutline', label: '章纲', pattern: /(?:分章|章节)?章纲|章节细纲|细纲/ },
  { kind: 'outline', label: '总纲 / 大纲', pattern: /(?:作品|故事|全书|小说)?总纲|(?:故事|作品|全书|小说)大纲|大纲|故事梗概|内容简介|简介/ },
  { kind: 'characters', label: '人物设定', pattern: /人物设定|人物小传|角色设定|角色表|人物表|主要人物|人物介绍/ },
  { kind: 'world', label: '世界观 / 设定', pattern: /世界观(?:设定)?|设定集|背景设定|世界设定|力量体系/ },
  { kind: 'authorNotes', label: '作者资料 / 创作谈', pattern: /作者资料|作者的话|作者有话说|创作谈|写作手记|写作说明|写在前面/ },
])

function materialHeadingKind(line) {
  let text = stripHeadingDecoration(line)
  if (!text || text.length > 60) return null
  text = text.replace(/^[【\[（(]/, '').replace(/[】\]）)]$/, '').trim()
  // A heading that ends like a sentence is ordinary prose, not a material title.
  if (/[。！？!?]$/.test(text) && !/^[^：:]{1,12}[:：]/.test(text)) return null
  for (const entry of MATERIAL_KINDS) {
    if (!entry.pattern.test(text)) continue
    // Accept short titles, explicit colons, markdown heading lines, or a bare label.
    if (text.length <= 24 || /[:：]/.test(text) || /^#{1,6}\s/.test(line.trim()) || /^[【\[]/.test(line.trim())) {
      return { kind: entry.kind, label: entry.label }
    }
  }
  return null
}

/**
 * Locate explicit outline / character / world-setting material already present
 * in the source. Sections run until the next explicit material heading or the
 * first chapter/volume heading. The returned text is an exact source slice.
 */
export function detectExplicitMaterials(rawText, options = {}) {
  const text = options?.normalized ? String(rawText ?? '') : normalizeText(rawText)
  const lines = text.split('\n')
  const items = []
  let cursor = 0
  for (const line of lines) {
    if (headingTitleOf(line) || volumeTitleOf(line)) {
      cursor += line.length + 1
      continue
    }
    const found = materialHeadingKind(line)
    if (found) items.push({ start: cursor, heading: line.trim(), ...found })
    cursor += line.length + 1
  }
  if (items.length === 0) return []
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    const nextMaterial = items[index + 1]?.start ?? text.length
    const limit = Math.min(nextMaterial, firstStoryHeadingAfter(text, item.start) ?? nextMaterial)
    item.end = limit
    item.text = text.slice(item.start, limit).trimEnd()
    item.chars = item.text.length
    item.title = item.heading.replace(/^#{1,6}\s*/, '').replace(/^\*\*(.+)\*\*$/, '$1').trim().slice(0, 120)
    delete item.start
    delete item.heading
  }
  return items.filter(item => item.text.trim())
}

function firstStoryHeadingAfter(text, offset) {
  let cursor = 0
  let found = null
  for (const line of text.split('\n')) {
    // Only a chapter heading ends a material section. A line such as
    // "第一卷：序章" inside an outline is part of the outline, not necessarily
    // the start of the story itself.
    if (cursor > offset && headingTitleOf(line)) { found = cursor; break }
    cursor += line.length + 1
  }
  return found
}
