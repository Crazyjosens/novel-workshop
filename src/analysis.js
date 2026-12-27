import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkshopError, errorInfo, errorText } from './errors.js'
import { aggregateUsage, normalizeUsage } from './generate.js'
import { computeStyleFingerprint } from './style.js'
import { clampInteger, ensureDir, normalizeText, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'

export const ANALYSIS_VERSION = 2
export const DEFAULT_SEGMENT_CHARS = 3200
const CANCELLED = 'analysis-cancelled'
const SEGMENT_MAX_TOKENS = 5200
const SUMMARY_MAX_TOKENS = 7000
const DEEP_READ_MAX_TOKENS = 5200
const FEEDBACK_RETRY_CODES = new Set(['invalid-json', 'empty-output', 'output-incomplete'])

const ARRAY_SECTIONS = ['plot', 'characters', 'relationships', 'timeline', 'world', 'threads', 'knowledge', 'dialogue', 'craft']
export const EDITABLE_SECTIONS = Object.freeze([
  'volumes', 'chapterIndex', 'characters', 'plots', 'world', 'threads', 'timeline', 'techniques', 'generalTechniques',
])
const EDITABLE_FIELDS = new Set(['overview', 'style', 'inferredOutline', 'outline'])

function sha1(value) {
  return createHash('sha1').update(String(value)).digest('hex')
}

function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

function text(value, max = 800) {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value.trim().slice(0, max)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(item => text(item, Math.max(80, Math.floor(max / 2)))).filter(Boolean).join('；').slice(0, max)
  if (typeof value === 'object') {
    try { return JSON.stringify(value).slice(0, max) } catch { return '' }
  }
  return ''
}

function stringList(value, max = 12, each = 200) {
  const list = Array.isArray(value) ? value : (typeof value === 'string' && value.trim() ? [value] : [])
  return list.map(item => text(item, each)).filter(Boolean).slice(0, max)
}

function isCancelledError(error) {
  return error instanceof WorkshopError && (error.code === CANCELLED || error.code === 'generation-cancelled')
}

function cancelledError() {
  return new WorkshopError(CANCELLED, '分析已停止；已保存的结果和未完成的章节位置都会保留，可稍后续做。')
}

function checkCancelled(signal) {
  if (signal?.aborted) throw cancelledError()
}

export function parseJsonLoose(raw) {
  if (typeof raw !== 'string') throw new WorkshopError('invalid-json', '模型没有返回文本。')
  let source = raw.trim()
  const fence = source.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (fence) source = fence[1].trim()
  const start = source.indexOf('{')
  const end = source.lastIndexOf('}')
  if (start < 0 || end < start) throw new WorkshopError('invalid-json', '模型回复中没有 JSON 对象。')
  const body = source.slice(start, end + 1)
  try {
    return JSON.parse(body)
  } catch (error) {
    try {
      // Tolerate trailing commas and raw newlines inside strings, two common
      // model JSON defects, without accepting arbitrary prose.
      return JSON.parse(body.replace(/,\s*([}\]])/g, '$1'))
    } catch {
      throw new WorkshopError('invalid-json', `模型回复不是合法 JSON：${error instanceof Error ? error.message : String(error)}。`)
    }
  }
}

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

function normalizeQuoteText(value) {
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

function segmentEvidence(rawQuote, segment, segmentText, chapterId, chapterTitle) {
  const quote = normalizeQuoteText(rawQuote)
  if (!quote || quote.length < 2) return null
  const found = locateQuote(segmentText, quote.slice(0, 400))
  if (!found) return { chapterId, chapterTitle, segmentId: segment.id, quote: quote.slice(0, 400), verified: false }
  return {
    chapterId, chapterTitle, segmentId: segment.id, quote: found.quote,
    chapterStart: segment.start + found.start, chapterEnd: segment.start + found.end, verified: true,
  }
}

function pickQuote(raw) {
  const candidate = raw.quote ?? (typeof raw.evidence === 'string' ? raw.evidence : undefined)
    ?? (typeof raw.example === 'string' ? raw.example : undefined)
    ?? (Array.isArray(raw.evidence) ? raw.evidence[0]?.quote : raw.evidence?.quote)
  return typeof candidate === 'string' ? candidate : ''
}

function sectionList(raw, ...keys) {
  for (const key of keys) {
    if (Array.isArray(raw[key])) return raw[key]
    if (raw[key] && typeof raw[key] === 'object' && Array.isArray(raw[key].items)) return raw[key].items
  }
  return []
}

function normalizeSegmentResult(raw, { segmentText, segment, chapterId, chapterTitle }) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const ev = rawQuote => segmentEvidence(rawQuote, segment, segmentText, chapterId, chapterTitle)
  const collect = (rawList, fields, requiredKeys, quoteFromExample = false) => {
    const out = []
    for (const entry of rawList.slice(0, 14)) {
      if (!entry || typeof entry !== 'object') continue
      const item = {}
      for (const [key, max] of Object.entries(fields)) item[key] = text(entry[key], max)
      if (requiredKeys.some(key => !item[key])) continue
      const quote = quoteFromExample && !entry.quote && typeof entry.example === 'string' ? entry.example : pickQuote(entry)
      const evidence = ev(quote)
      if (evidence) item.evidence = [evidence]
      item.quote = evidence?.verified ? evidence.quote : (quote ? normalizeQuoteText(quote).slice(0, 400) : '')
      out.push(item)
    }
    return out
  }
  const pacingRaw = source.pacing && typeof source.pacing === 'object' ? source.pacing : {}
  const craftRaw = sectionList(source, 'craft', 'craftEvidence', 'writingEvidence')
  const craft = []
  for (const entry of craftRaw.slice(0, 10)) {
    if (!entry || typeof entry !== 'object') continue
    const technique = text(entry.technique ?? entry.name ?? entry.method, 300)
    if (!technique) continue
    const quote = pickQuote(entry) || (typeof entry.evidence === 'string' ? entry.evidence : '')
    const evidence = ev(quote)
    craft.push({
      technique,
      why: text(entry.why ?? entry.reason ?? entry.effect, 500),
      ...(evidence ? { evidence: [evidence], quote: evidence.verified ? evidence.quote : normalizeQuoteText(quote).slice(0, 400) } : {}),
    })
  }
  return {
    summary: text(source.summary ?? source.chapterSummary ?? source.overview, 900),
    plot: collect(sectionList(source, 'plot', 'plotEvents', 'causality'), { event: 400, cause: 300, effect: 300 }, ['event']),
    characters: collect(sectionList(source, 'characters', 'characterStates'), { name: 80, motive: 240, state: 240, change: 240 }, ['name']),
    relationships: collect(sectionList(source, 'relationships'), { a: 80, b: 80, relation: 160, change: 240 }, ['a', 'relation']),
    timeline: collect(sectionList(source, 'timeline', 'events'), { when: 160, event: 300 }, ['event']),
    world: collect(sectionList(source, 'world', 'worldbuilding'), { name: 120, detail: 400 }, ['name', 'detail']),
    threads: collect(sectionList(source, 'threads', 'foreshadowing'), { kind: 30, state: 30, description: 300 }, ['description']),
    knowledge: collect(sectionList(source, 'knowledge', 'characterKnowledge'), { who: 80, knows: 300, change: 80 }, ['who', 'knows']),
    dialogue: collect(sectionList(source, 'dialogue', 'dialogueFeatures'), { character: 80, trait: 200, example: 260 }, ['trait'], true),
    pacing: {
      summary: text(pacingRaw.summary ?? pacingRaw.note ?? source.pacing, 600),
      tempo: text(pacingRaw.tempo ?? pacingRaw.rhythm, 120),
      devices: stringList(pacingRaw.devices ?? pacingRaw.methods, 8, 120),
    },
    craft,
  }
}

function mergeSegments(segments) {
  const merged = {
    summary: '', plot: [], characters: [], relationships: [], timeline: [], world: [], threads: [],
    knowledge: [], dialogue: [], pacing: { summary: '', tempo: '', devices: [] }, craft: [],
  }
  const summaries = []
  const tempos = []
  const devices = []
  const pacingNotes = []
  for (const segment of segments) {
    if (!segment || segment.status !== 'done' || !segment.result) continue
    const result = segment.result
    if (result.summary) summaries.push(result.summary)
    for (const key of ['plot', 'characters', 'relationships', 'timeline', 'world', 'threads', 'knowledge', 'dialogue', 'craft']) {
      for (const item of Array.isArray(result[key]) ? result[key] : []) merged[key].push(item)
    }
    if (result.pacing?.summary) pacingNotes.push(result.pacing.summary)
    if (result.pacing?.tempo) tempos.push(result.pacing.tempo)
    for (const device of result.pacing?.devices || []) devices.push(device)
  }
  merged.summary = summaries.join('\n').slice(0, 6000)
  merged.pacing = {
    summary: pacingNotes.join('\n').slice(0, 2000),
    tempo: [...new Set(tempos)].join(' / ').slice(0, 300),
    devices: [...new Set(devices)].slice(0, 20),
  }
  for (const key of ['plot', 'characters', 'relationships', 'timeline', 'world', 'threads', 'knowledge', 'dialogue', 'craft']) {
    const seen = new Set()
    merged[key] = merged[key].filter(item => {
      const fingerprint = key + '|' + Object.entries(item).filter(([k]) => k !== 'evidence' && k !== 'quote').map(([, v]) => typeof v === 'string' ? v : '').join('|')
      if (seen.has(fingerprint)) return false
      seen.add(fingerprint)
      return true
    }).slice(0, 60)
  }
  return merged
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

const SEGMENT_SYSTEM = [
  '你是中文小说「小说工作室」的拆书分析员。只做取证与归纳：不续写、不扩写、不替作者改书、不杜撰。',
  '所有 quote 必须是本次片段原文中逐字连续的子串，不能改写、概括、拼接；找不到原文依据就少写或留空。',
  '推断性的判断要在措辞中说明「可能/暗示」，不能冒充原文明说。',
  '只输出一个合法 JSON 对象；不要 Markdown 代码块、不要解释、不要输出 JSON 以外的文字。尽量紧凑，优先完整输出。',
].join('\n')

function buildSegmentPrompt({ work, chapter, volumeTitle, segment, segmentIndex, totalSegments, segmentText }) {
  const schema = {
    summary: '本片段发生了什么（80-200字）',
    plot: [{ event: '事件', cause: '原因', effect: '结果/影响', quote: '原文依据' }],
    characters: [{ name: '人物', motive: '动机', state: '状态', change: '变化', quote: '原文依据' }],
    relationships: [{ a: '人物A', b: '人物B', relation: '关系', change: '变化', quote: '原文依据' }],
    timeline: [{ when: '时间线索', event: '事件', quote: '原文依据' }],
    world: [{ name: '设定名', detail: '设定内容', quote: '原文依据' }],
    threads: [{ kind: '伏笔|揭晓|悬念|承诺', state: 'open|advanced|resolved', description: '线索内容', quote: '原文依据' }],
    knowledge: [{ who: '读者或人物名', knows: '知道/误会/隐瞒了什么', change: '新知晓/改变/强化', quote: '原文依据' }],
    dialogue: [{ character: '说话人', trait: '对白特色', example: '原文中的对白示例' }],
    pacing: { summary: '节奏说明', tempo: '快|中|慢|张弛变化', devices: ['留白', '短句', '转场'] },
    craft: [{ technique: '作者的写法手法', why: '为何有效', evidence: '原文依据' }],
  }
  const user = [
    `【作品】《${work.title}》${work.author ? `，作者：${work.author}` : ''}`,
    volumeTitle ? `【卷】${volumeTitle}` : '',
    `【章节】${chapter.title}（chapterId=${chapter.id}，全书第 ${chapter.order} 章，本章共 ${totalSegments} 个分析片段）`,
    `【片段】${segment.id}：第 ${segmentIndex + 1}/${totalSegments} 段（${segment.kind === 'scene' ? '场景' : '连续文本'}），位于本章第 ${segment.start}–${segment.end} 字符`,
    '【本段原文】',
    '<<<原文开始>>>',
    segmentText,
    '<<<原文结束>>>',
    '【任务】逐项提取对理解与续写有用的信息，并给原文依据：',
    '1. 剧情与因果；2. 人物动机、状态与关系；3. 事件时间；4. 世界设定；5. 伏笔与揭晓（含悬念/承诺）；6. 读者已知/人物已知；7. 对白特色；8. 叙事节奏；9. 作者的写法证据（手法、为何有效、原文依据）。',
    'facts 只写本段实际写出或可直接支持的内容；没有的数组给空数组。数量建议：plot ≤6，characters ≤6，relationships ≤4，timeline ≤4，world ≤3，threads ≤4，knowledge ≤4，dialogue ≤4，craft ≤4。',
    '输出 JSON 形状（字段名必须一致）：',
    JSON.stringify(schema),
  ].filter(Boolean).join('\n')
  return { system: SEGMENT_SYSTEM, prompt: user }
}

function digestChapter(record) {
  const m = record.merged || {}
  const lines = []
  lines.push(`[${record.chapterId}] ${record.chapterTitle}${record.volume?.title ? `（${record.volume.title}）` : ''}`)
  if (m.summary) lines.push(`摘要：${m.summary.slice(0, 500)}`)
  const add = (label, list, fields, limit) => {
    if (!Array.isArray(list) || list.length === 0) return
    lines.push(`${label}：${list.slice(0, limit).map(item => fields.map(field => item[field]).filter(Boolean).join('/')).join('；').slice(0, 900)}`)
  }
  add('剧情因果', m.plot, ['event', 'cause', 'effect'], 5)
  add('人物', m.characters, ['name', 'motive', 'state', 'change'], 5)
  add('关系', m.relationships, ['a', 'b', 'relation', 'change'], 4)
  add('时间', m.timeline, ['when', 'event'], 4)
  add('设定', m.world, ['name', 'detail'], 4)
  add('伏笔/揭晓', m.threads, ['kind', 'state', 'description'], 5)
  add('知情', m.knowledge, ['who', 'knows', 'change'], 4)
  add('对白', m.dialogue, ['character', 'trait'], 3)
  if (m.pacing?.summary) lines.push(`节奏：${text(m.pacing.summary, 260)}`)
  add('写法', m.craft, ['technique', 'why'], 4)
  const quotes = []
  for (const key of ['plot', 'characters', 'craft', 'dialogue']) {
    for (const item of (m[key] || []).slice(0, 3)) {
      const quote = item.evidence?.[0]?.quote || (key === 'dialogue' ? item.quote : '')
      if (quote && !quotes.includes(quote)) quotes.push(quote)
    }
  }
  if (quotes.length) lines.push(`可引用原文：${quotes.slice(0, 6).map(q => `「${q.slice(0, 100)}」`).join(' ')}`)
  return lines.join('\n')
}

const VOLUME_SYSTEM = [
  '你是中文小说「小说工作室」的汇总分析员。只依据给出的逐章分析做卷级归纳，不编造未出现的剧情，不写续写正文。',
  '只输出一个合法 JSON 对象；不要 Markdown 代码围栏、不要解释。',
].join('\n')

function buildVolumePrompt({ work, volume, chapters, includeCoverageNote }) {
  const schema = {
    summary: '本卷脉络摘要（150-400字）',
    arc: '本卷弧线：起点、推进、收束/悬念',
    keyEvents: [{ chapterId: '章节ID', event: '关键事件' }],
    characterFocus: [{ name: '人物', state: '本卷结束时的状态', change: '本卷变化' }],
    threads: [{ name: '线索名', kind: '伏笔|揭晓|悬念|承诺', state: 'open|resolved', description: '截至本卷的状态' }],
    styleNotes: ['本卷可观察到的写法特征'],
    distinctiveCraft: [{ name: '手法名', dimension: '情节|人物|对白|节奏|结构|文风等', practice: '作者怎么做', whenToUse: '适用场景', effect: '为何有效', exceptions: '何时不适用/反例', evidence: { chapterId: '章节ID', quote: '逐字原文' } }],
  }
  const digest = chapters.map(record => digestChapter(record)).join('\n\n')
  const user = [
    `【作品】《${work.title}》`,
    `【卷】${volume.title}（卷序 ${volume.order}）`,
    `【覆盖】本卷已分析 ${chapters.length} 章：${chapters.map(ch => ch.chapterId).join('、')}${includeCoverageNote ? '；未分析章节未提供，不要声称已读本卷全部内容。' : ''}`,
    '【逐章分析摘要】',
    digest.slice(0, 42000),
    '【任务】按上述逐章分析逐项归纳本卷，并为独到手法给出可回查的章节ID与逐字原文引文（只可使用上面出现过的原文引文）。不要输出 JSON 以外的文字。',
    JSON.stringify(schema),
  ].join('\n')
  return { system: VOLUME_SYSTEM, prompt: user }
}

const BOOK_SYSTEM = [
  '你是中文小说「小说工作室」的作品档案汇总员。只依据给定的逐章分析、卷级汇总和作者/原书资料归纳；不改写原书，不杜撰未出现的剧情或设定。',
  '只能从给定章节与作者资料中归纳；没有依据的字段留空。不得声称读过未分析的章节。',
  'techniques 记录这部作品作者独到、具体的写法手法；generalTechniques 只记录可脱离这本书、跨书复用的写作技法（例如如何写对白、如何安排悬念节奏），绝对不能把某本书独有的人物、地点、功法、组织、事件当通用设定。generalTechniques 的 name/practice/whenToUse/effect/exceptions 要用抽象类别表述，不要写这本书的具体角色名、地名、物件名或事件；具体引文只放在 evidence 字段。',
  '只输出一个合法 JSON 对象；不要 Markdown 代码围栏、不要解释。',
].join('\n')

function buildBookPrompt({ work, volumeSummaries, chapterIndex, materials, coverage }) {
  const schema = {
    overview: { premise: '故事前提', mainConflict: '主要矛盾', structure: '整体结构', ending: '已分析部分结束时的状态（不要编造结局）', themes: '主题' },
    volumes: [{ order: 1, title: '卷名', summary: '卷概要', arc: '卷弧线' }],
    characters: [{ name: '人物名', aliases: ['别名'], role: '角色定位', description: '人物设定', motivation: '核心动机', arc: '人物弧线', relationships: [{ with: '对方', relation: '关系' }], evidence: { chapterId: '章节ID', quote: '逐字原文' } }],
    plots: [{ name: '情节线名', setup: '铺垫', development: '发展', climax: '高潮/关键转折', resolution: '结果/待解', chapters: ['章节ID'], evidence: { chapterId: '章节ID', quote: '逐字原文' } }],
    world: [{ name: '设定名', detail: '设定内容', evidence: { chapterId: '章节ID', quote: '逐字原文' } }],
    threads: [{ name: '线索名', kind: '伏笔|揭晓|悬念|承诺', state: 'open|resolved', description: '截至已分析部分的状态', plantedChapterId: '章节ID', paidChapterId: '章节ID', evidence: { chapterId: '章节ID', quote: '逐字原文' } }],
    timeline: [{ chapterId: '章节ID', sequence: 1, when: '事件时间', event: '事件' }],
    style: { narrativeView: '叙述视角', narratorVoice: '叙述者口吻', dialogue: '对白特色', pacing: '叙事节奏', prose: '语言与描写', motifs: ['动机/意象'], avoid: ['应避免的错位仿写'] },
    techniques: [{ name: '作者独到手法名', dimension: '情节|结构|人物|对白|叙事|节奏|描写|文风|其他', practice: '具体做法', whenToUse: '适用场景', effect: '效果/为何有效', exceptions: '例外/反例/适用范围', evidence: [{ chapterId: '章节ID', quote: '逐字原文' }] }],
    generalTechniques: [{ name: '跨书可复用技法名', dimension: '情节|结构|人物|对白|叙事|节奏|描写|文风|其他', practice: '做法', whenToUse: '适用场景', effect: '效果/理由', exceptions: '例外/反例', evidence: [{ chapterId: '章节ID', quote: '逐字原文' }] }],
    inferredOutline: { logline: '一句话故事', premise: '设定前提', mainArc: '主线走向', volumes: [{ title: '卷', arc: '卷走向' }], note: '这是 AI 基于已分析文本的推断，不是原作者纲要' },
  }
  const materialText = materials.length > 0
    ? materials.map(item => `[${item.origin === 'explicit' ? '原书材料' : '作者附加'}｜${item.label || item.kind}｜${item.title}]\n${String(item.text || '').slice(0, 1600)}`).join('\n\n').slice(0, 8000)
    : '（原书内没有发现显式卷纲/章纲/作者资料，作者也没有另附纲要；请把 inferredOutline 明确标为 AI 推断，不能冒充原作者纲要。）'
  const volumeDigest = volumeSummaries.map(volume => [
    `【${volume.title}｜卷序 ${volume.order}】`,
    `摘要：${volume.summary}`,
    `弧线：${volume.arc}`,
    volume.keyEvents?.length ? `关键事件：${volume.keyEvents.map(e => `${e.chapterId}:${e.event}`).join('；').slice(0, 1200)}` : '',
    volume.distinctiveCraft?.length ? `本卷手法：${volume.distinctiveCraft.map(c => `${c.name}(${c.dimension}):${c.practice}`).join('；').slice(0, 1600)}` : '',
  ].filter(Boolean).join('\n')).join('\n\n').slice(0, 26000)
  const indexText = chapterIndex.filter(row => row.status === 'done').map(row => `[${row.chapterId}] ${row.title}｜${row.summary}`).join('\n').slice(0, 16000)
  const user = [
    `【作品】《${work.title}》${work.author ? `，作者：${work.author}` : ''}`,
    work.synopsis ? `【作者填写的简介】${String(work.synopsis).slice(0, 1200)}` : '',
    `【分析覆盖】已逐章分析 ${coverage.analyzedChapters} / ${coverage.totalChapters} 章${coverage.complete ? '（全部章节已处理）' : '（未处理章节不参与，结论仅基于已分析章节）'}`,
    '【作者 / 原书提供的纲要与资料】',
    materialText,
    '【卷级汇总】',
    volumeDigest,
    '【已分析章节索引】',
    indexText,
    '【任务】生成作品总纲、人物/情节/世界设定、伏笔与时间线索引、作者文风与独到手法，以及可跨书复用的通用技法候选。',
    '只使用给定材料中的章节ID与逐字原文引文；evidence 的 chapterId 必须是上述已有章节ID，quote 必须是原书逐字子串。没有把握的项留空，不要凑数。',
    '数量硬上限（超过会判失败，务必精简）：characters ≤ 20，plots ≤ 12，world ≤ 15，threads ≤ 15，timeline ≤ 20，techniques ≤ 8，generalTechniques ≤ 8，inferredOutline.volumes ≤ 8；每个字符串建议 ≤ 160 字，整个 JSON 尽量控制在 4500 字以内。没有内容的字段给空字符串或空数组，不要重复同一条，不要输出解释。',
    '作者独到手法尽量给 1–4 条、通用技法候选尽量给 1–4 条；如果文本证据不足，宁可给少或空数组。只输出 JSON：',
    JSON.stringify(schema),
  ].filter(Boolean).join('\n')
  return { system: BOOK_SYSTEM, prompt: user }
}

const DEEP_READ_SYSTEM = [
  '你是中文小说「小说工作室」的精读老师。针对作者指定的章节、场景或主题，解释它为什么有效、怎样复用、在哪里适用、哪里不适用（给反例），并用原文证据支撑。',
  '不要吹捧，不要编造原文，不写续写正文。引用只能是给定原文中的逐字连续子串。',
  '只输出一个合法 JSON 对象；不要 Markdown 代码围栏、不要解释。',
].join('\n')

function buildDeepReadPrompt({ work, topic, chapter, segments, candidates, summaryBrief, chapterText }) {
  const schema = {
    title: '精读标题',
    focus: '本次精读聚焦的问题',
    verdict: '一句话结论：它为何成立',
    whyItWorks: [{ point: '为什么有效的要点', explanation: '具体解释', evidence: { chapterId: '章节ID', quote: '逐字原文' } }],
    mechanisms: ['背后的手法/机制'],
    reuseSteps: [{ step: '复用步骤', note: '注意事项' }],
    scope: [{ situation: '适用场景', fit: '如何适配' }],
    counterexamples: [{ situation: '不适用的场景', whyNot: '为何失效', instead: '可改用' }],
    relatedTechniques: ['相关的通用技法名'],
    cautions: ['作者仿写时的提醒'],
  }
  const blocks = []
  blocks.push(`【作品】《${work.title}》${work.author ? `，作者：${work.author}` : ''}`)
  blocks.push(`【主题 / 任务】${topic || (chapter ? `精读章节：${chapter.title}` : '综合精读')}`)
  if (summaryBrief) blocks.push(`【作品档案摘要（仅供参考）】\n${summaryBrief.slice(0, 2600)}`)
  if (chapter) {
    blocks.push(`【聚焦章节】${chapter.title}（${chapter.id}，第 ${chapter.order} 章）`)
    if (segments?.length) blocks.push(`【聚焦片段位置】${segments.map(s => `${s.id}: 第 ${s.start}-${s.end} 字符`).join('；')}`)
    blocks.push('【章节原文】', '<<<原文开始>>>', chapterText, '<<<原文结束>>>')
  } else {
    blocks.push('【候选场景与章节分析（用于定位，不是全部原文）】')
    blocks.push(candidates.map(c => c.block).join('\n\n').slice(0, 24000))
  }
  blocks.push('【任务】请给出有依据的精读：为什么有效、如何复用（步骤）、适用范围、反例/风险，并为每条要点引用原文。')
  blocks.push('输出 JSON 形状：', JSON.stringify(schema))
  return { system: DEEP_READ_SYSTEM, prompt: blocks.join('\n\n') }
}

// ---------------------------------------------------------------------------
// Analysis service
// ---------------------------------------------------------------------------

export function createAnalysisService({ store, models, knowledge }) {
  const active = new Map()
  const dirOf = workId => store.analysisDir(workId)
  const recordFile = (workId, chapterId) => join(dirOf(workId), 'chapters', `${chapterId}.json`)
  const indexPath = workId => join(dirOf(workId), 'index.json')
  const summaryPath = workId => join(dirOf(workId), 'summary.json')
  const revisionsPath = workId => join(dirOf(workId), 'revisions.json')
  const volumesDir = workId => join(dirOf(workId), 'volumes')
  const deepReadsDir = workId => join(dirOf(workId), 'deepreads')
  const jobsDir = workId => join(dirOf(workId), 'jobs')

  async function persistJob(job) {
    job.updatedAt = nowIso()
    await writeJsonAtomic(join(jobsDir(job.workId), `${job.jobId}.json`), job)
  }

  function serializeJob(job) {
    return clone(job)
  }

  async function readJob(workId, jobId) {
    const entry = active.get(workId)
    if (entry && entry.job.jobId === jobId) return serializeJob(entry.job)
    const job = await readJson(join(jobsDir(workId), `${jobId}.json`), null)
    if (!job) throw new WorkshopError('job-not-found', `找不到分析任务：${jobId}`)
    return job
  }

  async function listJobs(workId, limit = 5) {
    let names = []
    try { names = await readdir(jobsDir(workId)) } catch { return [] }
    const jobs = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const job = await readJson(join(jobsDir(workId), name), null)
      if (job?.jobId) jobs.push(job)
    }
    jobs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    return jobs.slice(0, Math.max(1, Math.min(20, Number(limit) || 5)))
  }

  async function readChapterRecord(workId, chapterId) {
    return readJson(recordFile(workId, chapterId), null)
  }

  async function ensureIndex(workId) {
    const index = await readJson(indexPath(workId), null)
    const out = index && index.chapters && typeof index.chapters === 'object'
      ? { schemaVersion: 1, chapters: { ...index.chapters }, updatedAt: index.updatedAt || null }
      : { schemaVersion: 1, chapters: {}, updatedAt: null }
    let names = []
    try { names = await readdir(join(dirOf(workId), 'chapters')) } catch {}
    let changed = false
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const chapterId = name.replace(/\.json$/, '')
      if (out.chapters[chapterId]) continue
      const record = await readJson(join(dirOf(workId), 'chapters', name), null)
      if (!record) continue
      out.chapters[chapterId] = indexEntryFromRecord(record)
      changed = true
    }
    if (changed) {
      out.updatedAt = nowIso()
      await writeJsonAtomic(indexPath(workId), out)
    }
    return out
  }

  function indexEntryFromRecord(record) {
    return {
      status: record.status || 'pending',
      chapterTitle: record.chapterTitle || '',
      segmentsTotal: record.segmentsTotal || 0,
      segmentsDone: record.segmentsDone || 0,
      chars: record.sourceChars || 0,
      error: record.error || null,
      updatedAt: record.updatedAt || null,
    }
  }

  async function saveRecord(workId, record) {
    record.updatedAt = nowIso()
    await writeJsonAtomic(recordFile(workId, record.chapterId), record)
    const index = await ensureIndex(workId)
    index.chapters[record.chapterId] = indexEntryFromRecord(record)
    index.updatedAt = nowIso()
    await writeJsonAtomic(indexPath(workId), index)
    return record
  }

  async function markChapterFailure(workId, chapter, error) {
    const index = await ensureIndex(workId)
    const previous = index.chapters[chapter.id] || {}
    index.chapters[chapter.id] = {
      ...previous,
      status: 'failed',
      chapterTitle: chapter.title,
      error: errorInfo(error),
      updatedAt: nowIso(),
    }
    index.updatedAt = nowIso()
    await writeJsonAtomic(indexPath(workId), index)
  }

  async function modelCall({ kind = 'analysis', system, prompt, signal, maxTokens }) {
    checkCancelled(signal)
    const route = await models.resolveRoute('analysis')
    const llm = models.getLlm()
    if (!llm || typeof llm.stream !== 'function') {
      throw new WorkshopError('model-call-failed', '当前 DSH 没有可用的 ctx.llm.stream。', { llmCode: 'LLM_UNAVAILABLE' })
    }
    const options = {
      provider: route.provider,
      model: route.model,
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
      maxTokens,
      signal,
    }
    if (route.reasoningEffort) options.reasoningEffort = route.reasoningEffort
    let accumulated = ''
    let rawUsage = null
    let finish = null
    let stats = { textDeltas: 0, reasoningDeltas: 0 }
    try {
      const stream = llm.stream(options)
      for await (const chunk of stream) {
        checkCancelled(signal)
        if (!chunk || typeof chunk !== 'object') continue
        if (chunk.type === 'usage' && chunk.usage && typeof chunk.usage === 'object') {
          rawUsage = { ...(rawUsage || {}), ...chunk.usage }
        } else if (chunk.type === 'text-delta') {
          if (typeof chunk.text === 'string' && chunk.text) { accumulated += chunk.text; stats.textDeltas += 1 }
        } else if (chunk.type === 'reasoning-delta') {
          if (typeof chunk.text === 'string' && chunk.text) stats.reasoningDeltas += 1
        } else if (chunk.type === 'block-end') {
          if (chunk.block?.type === 'text' && typeof chunk.block.text === 'string' && !accumulated.includes(chunk.block.text)) {
            accumulated += chunk.block.text
          }
        } else if (chunk.type === 'finish') {
          finish = chunk.reason
        }
      }
    } catch (error) {
      if (isCancelledError(error) || signal?.aborted) throw cancelledError()
      const code = String(error?.code || error?.name || 'LLM_ERROR')
      const status = Number.isFinite(error?.status) ? error.status : null
      throw new WorkshopError('model-call-failed', error instanceof Error ? error.message : String(error), {
        llmCode: code, ...(status !== null ? { status } : {}),
      })
    }
    checkCancelled(signal)
    if (!finish) throw new WorkshopError('incomplete-stream', '模型流没有返回结束信号，无法确认本次分析完整。')
    if (finish.kind === 'error') {
      const failure = finish.failure || finish
      const code = String(failure.code || 'LLM_ERROR')
      throw new WorkshopError('model-call-failed', failure.message || '模型调用失败。', {
        llmCode: code, ...(Number.isFinite(failure.status) ? { status: failure.status } : {}),
      })
    }
    if (finish.kind === 'aborted') throw cancelledError()
    if (finish.kind === 'max-tokens') {
      throw new WorkshopError('output-incomplete', '模型输出达到上限，本次 JSON 可能未写完。', { finishKind: finish.kind })
    }
    if (finish.kind !== 'stop') throw new WorkshopError('output-incomplete', `模型未正常结束（${finish.kind ?? 'unknown'}）。`)
    if (!accumulated.trim()) throw new WorkshopError('empty-output', '模型没有返回文本。')
    let json
    try {
      json = parseJsonLoose(accumulated)
    } catch (error) {
      if (error instanceof WorkshopError) throw error
      throw new WorkshopError('invalid-json', errorText(error))
    }
    return {
      json, text: accumulated, finishKind: finish.kind,
      route: { provider: route.provider, model: route.model },
      usage: normalizeUsage(rawUsage),
    }
  }

  async function modelCallWithRetry({ attempts, meta, system, prompt, signal, maxTokens, parse }) {
    let lastError = null
    let tokens = maxTokens
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const record = {
        index: attempts.length + 1, ...meta, role: 'analysis', status: 'running',
        startedAt: nowIso(), finishedAt: null, attempt, chars: 0, usage: null, error: null,
      }
      attempts.push(record)
      try {
        const result = await modelCall({ system, prompt, signal, maxTokens: tokens })
        record.status = 'done'
        record.provider = result.route.provider
        record.model = result.route.model
        record.finishedAt = nowIso()
        record.chars = result.text.length
        record.usage = result.usage
        return parse(result)
      } catch (error) {
        record.status = isCancelledError(error) || signal?.aborted ? 'cancelled' : 'failed'
        record.finishedAt = nowIso()
        record.error = errorInfo(error)
        lastError = error
        if (isCancelledError(error) || signal?.aborted) throw cancelledError()
        if (!(error instanceof WorkshopError) || !FEEDBACK_RETRY_CODES.has(error.code) || attempt >= 2) throw error
        tokens = Math.min(16000, Math.round(tokens * 1.5))
      }
    }
    throw lastError || new WorkshopError('model-call-failed', '模型调用失败。')
  }

  function addJobCall(job, attempt) {
    job.calls = (job.calls || 0) + 1
    if (attempt.provider) job.actual = { provider: attempt.provider, model: attempt.model }
    job.usage = aggregateUsage(job.attempts.map(item => item.usage).filter(Boolean)) || job.usage || null
    if (job.attempts.length > 60) job.attempts = job.attempts.slice(-60)
  }

  async function recordUsage(job, attempt) {
    await store.appendUsageRecord({
      at: nowIso(), workId: job.workId, chapterId: attempt.chapterId || null,
      jobId: job.jobId, stage: 'analysis', attempt: attempt.index,
      provider: attempt.provider || '', model: attempt.model || '',
      status: attempt.status === 'done' ? 'done' : attempt.status === 'cancelled' ? 'cancelled' : 'failed',
      finishKind: 'stop', usage: attempt.usage || null,
    }).catch(() => {})
  }

  async function analyzeChapter(entry, chapterId, { force = false } = {}) {
    const job = entry.job
    const signal = entry.controller.signal
    const { work, chapters } = await store.getWork(job.workId)
    const chapter = chapters.find(item => item.id === chapterId)
    if (!chapter) {
      await markChapterFailure(job.workId, { id: chapterId, title: chapterId }, new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`))
      return { ok: false }
    }
    let sourceKind = 'original'
    let chapterText = ''
    try {
      if (chapter.original) {
        chapterText = (await store.readChapterText(job.workId, chapterId, { versionId: 'original' })).text
      } else {
        const read = await store.readChapterText(job.workId, chapterId)
        chapterText = read.text || ''
        sourceKind = read.source === 'version' ? 'version' : 'empty'
      }
    } catch (error) {
      await markChapterFailure(job.workId, chapter, error)
      return { ok: false }
    }
    chapterText = normalizeText(chapterText)
    if (!chapterText.trim()) {
      await markChapterFailure(job.workId, chapter, new WorkshopError('no-chapter-text', '本章没有可分析的原文或正文。'))
      return { ok: false }
    }
    const segmentsMeta = segmentChapterText(chapterText, { maxChars: job.segmentChars || DEFAULT_SEGMENT_CHARS })
    if (segmentsMeta.length === 0) {
      await markChapterFailure(job.workId, chapter, new WorkshopError('no-chapter-text', '本章没有可分析的文字。'))
      return { ok: false }
    }
    const textHash = sha256(chapterText)
    let record = await readChapterRecord(job.workId, chapterId)
    const reusable = record && record.textHash === textHash && record.sourceKind === sourceKind
      && Array.isArray(record.segments) && record.segments.length === segmentsMeta.length && !force
    if (!reusable) {
      record = {
        schemaVersion: 1, analysisVersion: ANALYSIS_VERSION,
        chapterId, chapterTitle: chapter.title, chapterOrder: chapter.order,
        volume: chapter.volume ? { order: chapter.volume.order, title: chapter.volume.title } : null,
        sourceKind, sourceChars: chapterText.length, textHash,
        status: 'pending', error: null, segmentsTotal: segmentsMeta.length, segmentsDone: 0,
        segments: segmentsMeta.map(segment => ({
          id: segment.id, index: segment.index, start: segment.start, end: segment.end, kind: segment.kind, chars: segment.chars,
          status: 'pending', result: null, error: null, model: null, usage: null, updatedAt: null,
        })),
        merged: mergeSegments([]), createdAt: nowIso(), updatedAt: nowIso(),
      }
    } else {
      record.chapterTitle = chapter.title
      record.volume = chapter.volume ? { order: chapter.volume.order, title: chapter.volume.title } : null
    }
    await saveRecord(job.workId, record)

    for (let index = 0; index < record.segments.length; index += 1) {
      checkCancelled(signal)
      const segment = record.segments[index]
      const meta = segmentsMeta[index]
      // A stored result is only reused when its offsets and text hash still match.
      if (segment.status === 'done' && segment.result) continue
      segment.status = 'pending'
      segment.error = null
      job.currentChapterId = chapterId
      job.currentSegmentId = segment.id
      job.stage = 'analyzing'
      await persistJob(job)
      const segmentText = chapterText.slice(meta.start, meta.end)
      const { system, prompt } = buildSegmentPrompt({
        work, chapter, volumeTitle: chapter.volume?.title || '', segment: meta, segmentIndex: index, totalSegments: segmentsMeta.length, segmentText,
      })
      try {
        const result = await modelCallWithRetry({
          attempts: job.attempts, meta: { chapterId, segmentId: segment.id }, system, prompt, signal, maxTokens: SEGMENT_MAX_TOKENS,
          parse: call => normalizeSegmentResult(call.json, { segmentText, segment: meta, chapterId, chapterTitle: chapter.title }),
        })
        segment.status = 'done'
        segment.result = result
        segment.model = job.attempts[job.attempts.length - 1]?.provider
          ? { provider: job.attempts[job.attempts.length - 1].provider, model: job.attempts[job.attempts.length - 1].model } : null
        segment.usage = job.attempts[job.attempts.length - 1]?.usage || null
        segment.updatedAt = nowIso()
        record.segmentsDone = record.segments.filter(item => item.status === 'done').length
        record.merged = mergeSegments(record.segments)
        record.error = null
        const allDone = record.segments.every(item => item.status === 'done')
        record.status = allDone ? 'done' : 'pending'
        addJobCall(job, job.attempts[job.attempts.length - 1])
        await recordUsage(job, job.attempts[job.attempts.length - 1])
        await saveRecord(job.workId, record)
        job.completedSegments = (job.completedSegments || 0) + 1
        await persistJob(job)
      } catch (error) {
        const attempt = job.attempts[job.attempts.length - 1]
        if (attempt) {
          addJobCall(job, attempt)
          await recordUsage(job, attempt)
        }
        if (isCancelledError(error) || signal?.aborted) {
          segment.status = 'pending'
          record.segmentsDone = record.segments.filter(item => item.status === 'done').length
          record.merged = mergeSegments(record.segments)
          record.status = record.segments.every(item => item.status === 'done') ? 'done' : 'pending'
          if (record.status !== 'done') record.error = null
          await saveRecord(job.workId, record)
          throw cancelledError()
        }
        segment.status = 'failed'
        segment.error = errorInfo(error)
        segment.updatedAt = nowIso()
        record.segmentsDone = record.segments.filter(item => item.status === 'done').length
        record.merged = mergeSegments(record.segments)
        record.status = 'failed'
        record.error = { ...errorInfo(error), segmentId: segment.id, segmentIndex: index }
        await saveRecord(job.workId, record)
        await persistJob(job)
        return { ok: false, error }
      }
    }
    record.segmentsDone = record.segments.filter(item => item.status === 'done').length
    record.merged = mergeSegments(record.segments)
    record.status = record.segments.every(item => item.status === 'done') ? 'done' : (record.segments.some(item => item.status === 'failed') ? 'failed' : 'pending')
    await saveRecord(job.workId, record)
    return { ok: record.status === 'done' }
  }

  // ----- summary synthesis -----

  async function readSummaryBase(workId) {
    return readJson(summaryPath(workId), null)
  }

  async function readRevisions(workId) {
    const data = await readJson(revisionsPath(workId), null)
    return data && typeof data === 'object'
      ? { fields: data.fields || {}, items: data.items || {}, removed: data.removed || {}, updatedAt: data.updatedAt || null }
      : { fields: {}, items: {}, removed: {}, updatedAt: null }
  }

  function setPath(object, path, value) {
    const parts = String(path).split('.')
    let cursor = object
    for (let index = 0; index < parts.length - 1; index += 1) {
      const key = parts[index]
      if (!cursor[key] || typeof cursor[key] !== 'object') cursor[key] = {}
      cursor = cursor[key]
    }
    cursor[parts[parts.length - 1]] = value
  }

  function applyRevisions(base, revisions) {
    const out = clone(base)
    for (const [path, entry] of Object.entries(revisions.fields || {})) {
      if (entry && Object.prototype.hasOwnProperty.call(entry, 'value')) setPath(out, path, clone(entry.value))
    }
    for (const [section, entries] of Object.entries(revisions.items || {})) {
      if (!Array.isArray(entries)) continue
      if (!Array.isArray(out[section])) out[section] = []
      const removed = new Set(Array.isArray(revisions.removed?.[section]) ? revisions.removed[section] : [])
      out[section] = out[section].filter(item => !removed.has(item.id))
      for (const entry of entries) {
        if (!entry || !entry.id || !entry.value) continue
        if (removed.has(entry.id)) continue
        const index = out[section].findIndex(item => item.id === entry.id)
        if (index >= 0) out[section][index] = clone(entry.value)
        else out[section].push(clone(entry.value))
      }
    }
    out.revisions = {
      fields: Object.keys(revisions.fields || {}),
      sections: Object.fromEntries(Object.entries(revisions.items || {}).map(([key, value]) => [key, Array.isArray(value) ? value.length : 0])),
      updatedAt: revisions.updatedAt || null,
    }
    return out
  }

  async function getEffectiveSummary(workId) {
    const base = await readSummaryBase(workId)
    if (!base) return null
    const revisions = await readRevisions(workId)
    return applyRevisions(base, revisions)
  }

  async function collectDoneChapters(workId) {
    const { work, chapters } = await store.getWork(workId)
    const index = await ensureIndex(workId)
    const done = []
    for (const chapter of chapters) {
      if (index.chapters[chapter.id]?.status !== 'done') continue
      const record = await readChapterRecord(workId, chapter.id)
      if (!record || record.status !== 'done') continue
      let chapterText = ''
      try {
        if (chapter.original) chapterText = (await store.readChapterText(workId, chapter.id, { versionId: 'original' })).text
        else chapterText = (await store.readChapterText(workId, chapter.id)).text || ''
      } catch { chapterText = '' }
      done.push({ chapter, record, text: normalizeText(chapterText) })
    }
    return { work, chapters, index, done }
  }

  function makeId(prefix, value) {
    return `${prefix}_${sha1(String(value || '')).slice(0, 8)}`
  }

  function evidenceList(raw, { chapterById, textsById, defaultChapterId }) {
    let list = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? [raw] : (typeof raw === 'string' && raw.trim() ? [{ chapterId: defaultChapterId, quote: raw }] : []))
    const out = []
    for (const entry of list.slice(0, 3)) {
      if (typeof entry === 'string') {
        if (!defaultChapterId) continue
        const found = locateQuote(textsById.get(defaultChapterId) || '', entry)
        out.push({ chapterId: defaultChapterId, chapterTitle: chapterById.get(defaultChapterId)?.title || '', quote: entry, verified: Boolean(found), ...(found ? { chapterStart: found.start, chapterEnd: found.end } : {}) })
        continue
      }
      if (!entry || typeof entry !== 'object') continue
      const chapterId = chapterById.has(entry.chapterId) ? entry.chapterId : defaultChapterId
      const quote = normalizeQuoteText(entry.quote ?? '').slice(0, 500)
      if (!chapterId || !quote) continue
      const found = locateQuote(textsById.get(chapterId) || '', quote)
      out.push({
        chapterId, chapterTitle: chapterById.get(chapterId)?.title || '',
        ...(entry.segmentId ? { segmentId: String(entry.segmentId).slice(0, 20) } : {}),
        quote: found?.quote || quote, verified: Boolean(found),
        ...(found ? { chapterStart: found.start, chapterEnd: found.end } : {}),
      })
    }
    return out
  }

  function normalizeVolumeSummary(raw, { volume, chapters }) {
    const source = raw && typeof raw === 'object' ? raw : {}
    const chapterIds = new Set(chapters.map(item => item.chapterId))
    return {
      order: volume.order,
      title: volume.title,
      summary: text(source.summary, 1600),
      arc: text(source.arc, 900),
      keyEvents: (Array.isArray(source.keyEvents) ? source.keyEvents : []).slice(0, 20).map(item => ({
        chapterId: chapterIds.has(item?.chapterId) ? item.chapterId : '', event: text(item?.event, 300),
      })).filter(item => item.event),
      characterFocus: (Array.isArray(source.characterFocus) ? source.characterFocus : []).slice(0, 20).map(item => ({
        name: text(item?.name, 80), state: text(item?.state, 240), change: text(item?.change, 240),
      })).filter(item => item.name),
      threads: (Array.isArray(source.threads) ? source.threads : []).slice(0, 20).map(item => ({
        name: text(item?.name, 120), kind: text(item?.kind, 20) || '悬念', state: text(item?.state, 20) || 'open', description: text(item?.description, 300),
      })).filter(item => item.name || item.description),
      styleNotes: stringList(source.styleNotes, 10, 260),
      distinctiveCraft: (Array.isArray(source.distinctiveCraft) ? source.distinctiveCraft : []).slice(0, 10).map(item => ({
        name: text(item?.name, 120), dimension: text(item?.dimension, 30) || '概述',
        practice: text(item?.practice, 500), whenToUse: text(item?.whenToUse, 260), effect: text(item?.effect, 300),
        exceptions: text(item?.exceptions, 300), evidence: typeof item?.evidence === 'object' ? item.evidence : null,
      })).filter(item => item.name),
      coverage: {
        chapterIds: chapters.map(item => item.chapterId),
        volumeTotalChapters: volume.totalChapters ?? chapters.length,
        completeWithinVolume: chapters.length === (volume.totalChapters ?? chapters.length),
      },
      generatedAt: nowIso(),
    }
  }

  function normalizeBookSummary(raw, { volumeSummaries, chapterIndex, coverage, textsById, chapterById, materials, work }) {
    const source = raw && typeof raw === 'object' ? raw : {}
    const verify = (evidence, fallbackChapterId) => evidenceList(evidence, { chapterById, textsById, defaultChapterId: fallbackChapterId })
    const firstChapterId = chapterIndex.find(row => row.status === 'done')?.chapterId || ''
    const overviewRaw = source.overview && typeof source.overview === 'object' ? source.overview : {}
    const styleRaw = source.style && typeof source.style === 'object' ? source.style : {}
    const characters = (Array.isArray(source.characters) ? source.characters : []).slice(0, 80).map(item => {
      const name = text(item?.name, 80)
      return name ? {
        id: makeId('chr', name), name, aliases: stringList(item?.aliases, 6, 40),
        role: text(item?.role, 80), description: text(item?.description, 1200), motivation: text(item?.motivation, 500),
        arc: text(item?.arc, 800),
        relationships: (Array.isArray(item?.relationships) ? item.relationships : []).slice(0, 12).map(rel => ({ with: text(rel?.with, 80), relation: text(rel?.relation, 160) })).filter(rel => rel.with || rel.relation),
        evidence: verify(item?.evidence, firstChapterId),
      } : null
    }).filter(Boolean)
    const plots = (Array.isArray(source.plots) ? source.plots : []).slice(0, 60).map(item => {
      const name = text(item?.name, 120)
      return name ? {
        id: makeId('plot', name), name, setup: text(item?.setup, 800), development: text(item?.development, 1200),
        climax: text(item?.climax, 800), resolution: text(item?.resolution, 800),
        chapters: (Array.isArray(item?.chapters) ? item.chapters : []).filter(id => chapterById.has(id)).slice(0, 40),
        evidence: verify(item?.evidence, firstChapterId),
      } : null
    }).filter(Boolean)
    const world = (Array.isArray(source.world) ? source.world : []).slice(0, 80).map(item => {
      const name = text(item?.name, 120)
      return name ? { id: makeId('world', name), name, detail: text(item?.detail, 1200), evidence: verify(item?.evidence, firstChapterId) } : null
    }).filter(Boolean)
    const threads = (Array.isArray(source.threads) ? source.threads : []).slice(0, 100).map(item => {
      const name = text(item?.name, 140) || text(item?.description, 60).slice(0, 40)
      return name ? {
        id: makeId('thread', name), name, kind: text(item?.kind, 20) || '悬念', state: text(item?.state, 20) || 'open',
        description: text(item?.description, 600),
        plantedChapterId: chapterById.has(item?.plantedChapterId) ? item.plantedChapterId : '',
        paidChapterId: chapterById.has(item?.paidChapterId) ? item.paidChapterId : '',
        evidence: verify(item?.evidence, item?.plantedChapterId || firstChapterId),
      } : null
    }).filter(Boolean)
    const timeline = (Array.isArray(source.timeline) ? source.timeline : []).slice(0, 150).map((item, index) => {
      const chapterId = chapterById.has(item?.chapterId) ? item.chapterId : ''
      const event = text(item?.event, 400)
      return event ? { id: makeId('tl', `${chapterId}|${event}`), chapterId, sequence: Number.isFinite(Number(item?.sequence)) ? Number(item.sequence) : index + 1, when: text(item?.when, 160), event } : null
    }).filter(Boolean)
    const normalizeTechniques = (list, prefix, limit) => (Array.isArray(list) ? list : []).slice(0, limit).map(item => {
      const name = text(item?.name, 120)
      if (!name) return null
      return {
        id: makeId(prefix, `${name}|${text(item?.dimension, 30)}`), name, dimension: text(item?.dimension, 30) || '其他',
        practice: text(item?.practice, 1200), whenToUse: text(item?.whenToUse, 600), effect: text(item?.effect, 700),
        exceptions: text(item?.exceptions, 700), evidence: verify(item?.evidence, firstChapterId),
      }
    }).filter(Boolean)
    const techniqueList = normalizeTechniques(source.techniques, 'tech', 40)
    const generalTechniques = normalizeTechniques(source.generalTechniques, 'gen', 40)
    const inferredRaw = source.inferredOutline && typeof source.inferredOutline === 'object' ? source.inferredOutline : {}
    const volumes = volumeSummaries.map(volume => {
      const modelVolume = (Array.isArray(source.volumes) ? source.volumes : []).find(item => Number(item?.order) === volume.order)
      return {
        id: `vol_${volume.order}`, order: volume.order, title: volume.title,
        summary: text(modelVolume?.summary || volume.summary, 1800),
        arc: text(modelVolume?.arc || volume.arc, 900),
        chapterIds: volume.coverage.chapterIds,
        completeWithinVolume: volume.coverage.completeWithinVolume,
      }
    })
    return {
      overview: {
        premise: text(overviewRaw.premise, 900), mainConflict: text(overviewRaw.mainConflict, 700),
        structure: text(overviewRaw.structure, 800), ending: text(overviewRaw.ending, 800), themes: text(overviewRaw.themes, 500),
      },
      volumeDetails: volumeSummaries,
      volumes,
      chapterIndex,
      characters, plots, world, threads, timeline,
      style: {
        narrativeView: text(styleRaw.narrativeView, 600), narratorVoice: text(styleRaw.narratorVoice, 800),
        dialogue: text(styleRaw.dialogue, 800), pacing: text(styleRaw.pacing, 800), prose: text(styleRaw.prose, 1200),
        motifs: stringList(styleRaw.motifs, 12, 120), avoid: stringList(styleRaw.avoid, 12, 180),
      },
      techniques: techniqueList,
      generalTechniques,
      inferredOutline: {
        logline: text(inferredRaw.logline, 300), premise: text(inferredRaw.premise, 600),
        mainArc: text(inferredRaw.mainArc, 1200),
        volumes: (Array.isArray(inferredRaw.volumes) ? inferredRaw.volumes : []).slice(0, 20).map(item => ({ title: text(item?.title, 120), arc: text(item?.arc, 600) })).filter(item => item.title || item.arc),
        note: '由 AI 基于已分析章节推断，不是原作者纲要；作者可在档案中修订。',
      },
      outlineOrigin: materials.length > 0 ? (materials.some(item => item.origin === 'author') ? 'author' : 'explicit') : 'inferred',
      materials: materials.map(item => ({ ...item, text: String(item.text || '').slice(0, 6000) })),
      coverage: { ...coverage, generatedAt: nowIso() },
      work: { id: work.id, title: work.title, author: work.author || '' },
      ...(firstChapterId ? {} : {}),
    }
  }

  /**
   * Local, honest fallback when the book-level model synthesis fails after its
   * bounded retry. It only reorganises already-saved volume and chapter
   * analyses; it never invents content and is labelled as degraded.
   */
  function buildDegradedSummary({ volumeSummaries, chapterIndex, coverage, done, chapterById, materials, work, bookError }) {
    const volumes = volumeSummaries.map(volume => ({
      id: `vol_${volume.order}`, order: volume.order, title: volume.title,
      summary: volume.summary, arc: volume.arc,
      chapterIds: volume.coverage.chapterIds, completeWithinVolume: volume.coverage.completeWithinVolume,
    }))
    const characters = []
    const characterMap = new Map()
    for (const volume of volumeSummaries) {
      for (const focus of volume.characterFocus || []) {
        if (!focus.name) continue
        let item = characterMap.get(focus.name)
        if (!item) {
          item = { id: makeId('chr', focus.name), name: focus.name, aliases: [], role: '', description: '', motivation: '', arc: '', relationships: [], evidence: [] }
          characterMap.set(focus.name, item)
          characters.push(item)
        }
        item.description = [item.description, focus.state].filter(Boolean).join('；').slice(0, 1200)
        item.arc = [item.arc, focus.change].filter(Boolean).join('；').slice(0, 800)
      }
    }
    const plots = volumeSummaries.map(volume => ({
      id: makeId('plot', `${volume.title}|${volume.order}`),
      name: `${volume.title} · 卷级关键事件（降级整理）`,
      setup: '', development: (volume.keyEvents || []).map(event => `${event.chapterId || ''}：${event.event}`).join('；').slice(0, 1200),
      climax: '', resolution: '',
      chapters: [...new Set((volume.keyEvents || []).map(event => event.chapterId).filter(id => chapterById.has(id)))],
      evidence: [],
    }))
    const worldMap = new Map()
    const threads = []
    const timeline = []
    const techniqueMap = new Map()
    let sequence = 0
    for (const item of done) {
      const merged = item.record.merged || {}
      for (const worldItem of merged.world || []) {
        if (!worldItem.name || worldMap.has(worldItem.name)) continue
        worldMap.set(worldItem.name, { id: makeId('world', worldItem.name), name: worldItem.name, detail: worldItem.detail || '', evidence: worldItem.evidence || [] })
      }
      for (const thread of merged.threads || []) {
        if (!thread.description) continue
        threads.push({
          id: makeId('thread', `${item.chapter.id}|${thread.description.slice(0, 40)}|${threads.length}`),
          name: thread.description.slice(0, 40), kind: thread.kind || '悬念', state: thread.state || 'open',
          description: thread.description, plantedChapterId: item.chapter.id, paidChapterId: '', evidence: thread.evidence || [],
        })
      }
      for (const event of merged.timeline || []) {
        if (!event.event) continue
        sequence += 1
        timeline.push({ id: makeId('tl', `${item.chapter.id}|${sequence}`), chapterId: item.chapter.id, sequence, when: event.when || '', event: event.event })
      }
      for (const craft of merged.craft || []) {
        if (!craft.technique || techniqueMap.has(craft.technique)) continue
        techniqueMap.set(craft.technique, {
          id: makeId('tech', craft.technique), name: craft.technique, dimension: '其他', practice: craft.technique,
          whenToUse: '', effect: craft.why || '', exceptions: '降级整理：未经过全书模型归纳，逐章原文证据见证据字段。',
          evidence: craft.evidence || [],
        })
      }
    }
    for (const volume of volumeSummaries) {
      for (const craft of volume.distinctiveCraft || []) {
        if (!craft.name || techniqueMap.has(craft.name)) continue
        techniqueMap.set(craft.name, {
          id: makeId('tech', `${craft.name}|${craft.dimension || ''}`), name: craft.name, dimension: craft.dimension || '其他',
          practice: craft.practice || '', whenToUse: craft.whenToUse || '', effect: craft.effect || '',
          exceptions: craft.exceptions || '', evidence: [],
        })
      }
    }
    const styleNotes = [...new Set(volumeSummaries.flatMap(volume => volume.styleNotes || []))]
    const warning = errorInfo(bookError || new WorkshopError('summary-degraded', '全书级模型汇总失败。'))
    return {
      overview: {
        premise: (volumeSummaries[0]?.summary || '').slice(0, 900),
        mainConflict: '',
        structure: '降级整理：由已完成的卷级汇总与逐章分析本地拼合，未生成全书级模型总纲。',
        ending: '', themes: '',
      },
      volumeDetails: volumeSummaries,
      volumes, chapterIndex, characters, plots,
      world: [...worldMap.values()].slice(0, 80),
      threads: threads.slice(0, 120),
      timeline: timeline.slice(0, 200),
      style: { narrativeView: '', narratorVoice: '', dialogue: '', pacing: '', prose: styleNotes.join('；').slice(0, 1200), motifs: [], avoid: [] },
      techniques: [...techniqueMap.values()].slice(0, 40),
      generalTechniques: [],
      inferredOutline: {
        logline: '', premise: '',
        mainArc: volumeSummaries.map(volume => `${volume.title}：${volume.arc || volume.summary}`).join('\n').slice(0, 2000),
        volumes: volumeSummaries.map(volume => ({ title: volume.title, arc: volume.arc || '' })),
        note: '由 AI 推断（降级整理）：全书级模型汇总未成功，不能视为完整总纲；不是原作者纲要。',
      },
      outlineOrigin: materials.length > 0 ? 'explicit' : 'inferred',
      materials: materials.map(item => ({ ...item, text: String(item.text || '').slice(0, 6000) })),
      coverage: { ...coverage, generatedAt: nowIso() },
      work: { id: work.id, title: work.title, author: work.author || '' },
      summaryMode: 'degraded',
      summaryWarning: warning,
    }
  }

  async function synthesizeSummary(job, workId, signal) {
    const { work, chapters, index, done } = await collectDoneChapters(workId)
    if (done.length === 0) throw new WorkshopError('no-analyzed-chapters', '还没有已处理的逐章分析，无法生成汇总。')
    const chapterById = new Map(chapters.map(ch => [ch.id, ch]))
    const textsById = new Map(done.map(item => [item.chapter.id, item.text]))
    const coverage = {
      totalChapters: chapters.length, analyzedChapters: done.length, complete: done.length === chapters.length,
      analyzedChapterIds: done.map(item => item.chapter.id),
      chapterUpdatedAt: Object.fromEntries(done.map(item => [item.chapter.id, item.record.updatedAt || null])),
      partialChapterIds: chapters.filter(ch => !done.some(item => item.chapter.id === ch.id) && ['pending', 'failed'].includes(index.chapters[ch.id]?.status)).map(ch => ch.id),
    }
    // Materials: stored author/explicit material first; for older imports detect now.
    let materials = []
    try { materials = await store.readWorkMaterials(workId) } catch { materials = [] }
    if (materials.length === 0 && work.kind === 'imported') {
      try {
        const original = await store.readProcessedOriginal(workId)
        const { detectExplicitMaterials } = await import('./import.js')
        const detected = detectExplicitMaterials(original)
        materials = detected.map((item, idx) => ({
          id: `mat_${String(idx + 1).padStart(3, '0')}`, title: item.title, kind: item.kind, label: item.label, origin: 'explicit', text: item.text, chars: item.chars,
        }))
      } catch { materials = [] }
    }
    const volumeMap = new Map()
    for (const item of done) {
      const order = Number(item.chapter.volume?.order) || 0
      const key = order > 0 ? `v:${order}` : 'none'
      if (!volumeMap.has(key)) volumeMap.set(key, { order, title: item.chapter.volume?.title || '未分卷（卷前章节）', records: [] })
      volumeMap.get(key).records.push({ ...item.record, chapterId: item.chapter.id, chapterTitle: item.chapter.title, volume: item.chapter.volume || null })
    }
    const volumes = [...volumeMap.values()].sort((a, b) => a.order - b.order).map(volume => ({
      order: volume.order, title: volume.title, records: volume.records,
      totalChapters: chapters.filter(ch => (Number(ch.volume?.order) || 0) === volume.order).length || volume.records.length,
    }))
    const volumeSummaries = []
    for (let indexVolume = 0; indexVolume < volumes.length; indexVolume += 1) {
      checkCancelled(signal)
      const volume = volumes[indexVolume]
      job.stage = `summarizing:volume ${indexVolume + 1}/${volumes.length}`
      await persistJob(job)
      const { system, prompt } = buildVolumePrompt({
        work, volume, chapters: volume.records, includeCoverageNote: volume.records.length < chapters.length,
      })
      const parsed = await modelCallWithRetry({
        attempts: job.attempts, meta: { chapterId: null, segmentId: `volume:${volume.order}` }, system, prompt,
        signal, maxTokens: SUMMARY_MAX_TOKENS,
        parse: call => call.json,
      })
      addJobCall(job, job.attempts[job.attempts.length - 1])
      await recordUsage(job, job.attempts[job.attempts.length - 1])
      const normalized = normalizeVolumeSummary(parsed, { volume, chapters: volume.records })
      volumeSummaries.push(normalized)
      await ensureDir(volumesDir(workId))
      await writeJsonAtomic(join(volumesDir(workId), `v${String(volume.order).padStart(3, '0')}.json`), normalized)
      await persistJob(job)
    }
    checkCancelled(signal)
    job.stage = 'summarizing:book'
    await persistJob(job)
    const chapterIndex = chapters.map(ch => {
      const entry = index.chapters[ch.id]
      const record = done.find(item => item.chapter.id === ch.id)?.record
      return {
        id: ch.id, chapterId: ch.id, order: ch.order, title: ch.title, volume: ch.volume?.title || '', volumeOrder: ch.volume?.order || 1,
        status: entry?.status || 'pending',
        summary: record ? text(record.merged?.summary?.split('\n')[0] || '', 260) : '',
        chars: record?.sourceChars || 0,
      }
    })
    const { system, prompt } = buildBookPrompt({ work, volumeSummaries, chapterIndex, materials, coverage })
    let bookError = null
    let parsed = null
    try {
      parsed = await modelCallWithRetry({
        attempts: job.attempts, meta: { chapterId: null, segmentId: 'book' }, system, prompt,
        signal, maxTokens: 12000, parse: call => call.json,
      })
      addJobCall(job, job.attempts[job.attempts.length - 1])
      await recordUsage(job, job.attempts[job.attempts.length - 1])
    } catch (error) {
      if (isCancelledError(error) || signal.aborted) throw cancelledError()
      bookError = error
      job.summaryDegraded = errorInfo(error)
      await persistJob(job)
    }
    const summary = bookError
      ? buildDegradedSummary({ volumeSummaries, chapterIndex, coverage, done, chapterById, materials, work, bookError })
      : normalizeBookSummary(parsed, {
        volumeSummaries, chapterIndex, coverage, textsById, chapterById, materials, work,
      })
    const fingerprintTexts = []
    let budget = 300000
    for (const item of done) {
      if (budget <= 0) break
      const slice = item.text.slice(0, Math.min(item.text.length, budget))
      fingerprintTexts.push(slice)
      budget -= slice.length
    }
    summary.style.fingerprint = computeStyleFingerprint(fingerprintTexts)
    summary.generatedAt = nowIso()
    const lastSuccessful = [...job.attempts].reverse().find(item => item.status === 'done' && item.provider)
    summary.model = lastSuccessful ? { provider: lastSuccessful.provider, model: lastSuccessful.model } : null
    summary.usage = aggregateUsage(job.attempts.map(item => item.usage).filter(Boolean))
    summary.outline = buildOutlineView(summary, materials)
    summary.outlineOrigin = summary.outline.origin
    summary.honestNote = coverage.complete
      ? `已逐章处理全部 ${coverage.totalChapters} 章；档案与索引基于这 ${coverage.analyzedChapters} 章分析。`
      : `已逐章处理 ${coverage.analyzedChapters}/${coverage.totalChapters} 章；未处理的 ${coverage.totalChapters - coverage.analyzedChapters} 章未参与汇总，不能据本档案声称已读完全书。`
    summary.summaryMode = bookError ? 'degraded' : 'model'
    if (bookError) {
      summary.summaryWarning = errorInfo(bookError)
      summary.honestNote += ' 全书级 AI 汇总失败，本档案已用卷级结果降级整理；可重试“重新汇总”。'
    }
    await writeJsonAtomic(summaryPath(workId), summary)
    const effective = await getEffectiveSummary(workId)
    if (knowledge) {
      try { await knowledge.importFromSummary({ workId, workTitle: work.title, summary: effective }) }
      catch (error) { summary.knowledgeError = errorInfo(error) }
    }
    return effective
  }

  function buildOutlineView(summary, materials) {
    const explicit = materials.filter(item => item.origin === 'explicit' && ['outline', 'volumeOutline', 'chapterOutline'].includes(item.kind))
    if (explicit.length > 0) {
      return {
        origin: 'explicit',
        note: '原书内已有纲要/资料，以下为原样摘录；未冒充 AI 推断。',
        items: explicit.map(item => ({ id: item.id, title: item.title, origin: 'explicit', originLabel: '原书', excerpt: String(item.text || '').slice(0, 2400) })),
      }
    }
    const others = materials.filter(item => item.origin === 'author')
    if (others.length > 0) {
      return {
        origin: 'author',
        note: '作者另附的纲要/资料；原书内没有显式纲要。',
        items: others.map(item => ({ id: item.id, title: item.title, origin: 'author', originLabel: '作者附加', excerpt: String(item.text || '').slice(0, 2400) })),
      }
    }
    return {
      origin: 'inferred',
      note: '原书没有显式卷纲/章纲/作者资料，也没有作者另附纲要；以下由 AI 根据已分析章节推断，不是原作者纲要。',
      items: [],
    }
  }

  // ----- job lifecycle -----

  function jobSignal(entry) {
    return entry.controller.signal
  }

  async function resolveTargets(workId, input) {
    const { chapters } = await store.getWork(workId)
    const index = await ensureIndex(workId)
    const scope = input.scope || (input.chapterIds?.length ? 'selected' : 'missing')
    if (scope === 'summary') return { scope, targets: [] }
    if (scope === 'all') return { scope, targets: chapters.map(ch => ({ chapterId: ch.id, force: true })) }
    if (scope === 'selected') {
      const ids = Array.isArray(input.chapterIds) ? [...new Set(input.chapterIds.filter(id => typeof id === 'string'))] : []
      if (ids.length === 0) throw new WorkshopError('invalid-input', 'scope=selected 时必须提供 chapterIds。')
      for (const id of ids) if (!chapters.some(ch => ch.id === id)) throw new WorkshopError('chapter-not-found', `找不到章节：${id}`)
      return { scope, targets: ids.map(id => ({ chapterId: id, force: true })) }
    }
    if (scope !== 'missing') throw new WorkshopError('invalid-input', 'scope 只能是 missing / all / selected / summary。')
    return { scope, targets: chapters.filter(ch => index.chapters[ch.id]?.status !== 'done').map(ch => ({ chapterId: ch.id, force: false })) }
  }

  async function start(input = {}) {
    const workId = String(input.workId || '')
    await store.getWork(workId)
    if (active.has(workId)) {
      const busyId = active.get(workId).job.jobId
      throw new WorkshopError('work-busy', `这部作品正在分析中（${busyId}）。请等待完成、停止，或稍后重试。`, { jobId: busyId })
    }
    const { scope, targets } = await resolveTargets(workId, input)
    const includeSummary = input.includeSummary !== false
    if (targets.length === 0 && scope !== 'summary') {
      if (includeSummary && (await ensureIndex(workId)) && Object.values((await ensureIndex(workId)).chapters).some(entry => entry.status === 'done')) {
        // Missing scope with nothing missing: just re-summarize.
      } else {
        throw new WorkshopError('nothing-to-analyze', '没有需要分析的缺失章节。可用 scope=all 重分析全部，或 scope=selected 重分析选定章。')
      }
    }
    const job = {
      schemaVersion: 1, jobId: `ajob_${Date.now().toString(36)}_${randomShortId(3)}`, workId, kind: 'analysis',
      scope, targets, includeSummary, status: 'queued', stage: 'queued',
      totalChapters: targets.length, completedChapters: 0, failedChapters: 0,
      totalSegments: 0, completedSegments: 0,
      currentChapterId: null, currentSegmentId: null,
      attempts: [], calls: 0, actual: null, usage: null,
      summaryGenerated: false, summaryError: null, error: null,
      segmentChars: clampInteger(input.segmentChars, 800, 12000, DEFAULT_SEGMENT_CHARS),
      createdAt: nowIso(), startedAt: null, finishedAt: null, updatedAt: nowIso(),
    }
    const controller = new AbortController()
    const entry = { job, controller, done: null, signal: controller.signal }
    active.set(workId, entry)
    await ensureDir(jobsDir(workId))
    await persistJob(job)
    entry.done = runJob(entry).catch(async error => {
      job.status = controller.signal.aborted ? 'cancelled' : 'failed'
      job.stage = job.status
      job.error = errorInfo(error)
      job.finishedAt = nowIso()
      await persistJob(job).catch(() => {})
      return job
    }).finally(() => {
      if (active.get(workId) === entry) active.delete(workId)
    })
    return serializeJob(job)
  }

  async function runJob(entry) {
    const { job, controller } = entry
    const signal = controller.signal
    try {
      job.status = 'running'
      job.startedAt = nowIso()
      job.stage = 'analyzing'
      await persistJob(job)
      for (const target of job.targets) {
        if (signal.aborted) throw cancelledError()
        job.currentChapterId = target.chapterId
        job.currentSegmentId = null
        await persistJob(job)
        let result
        try {
          result = await analyzeChapter(entry, target.chapterId, { force: target.force })
        } catch (error) {
          if (isCancelledError(error) || signal.aborted) throw cancelledError()
          job.failedChapters += 1
          job.error = errorInfo(error)
          await persistJob(job)
          continue
        }
        if (result?.ok) job.completedChapters += 1
        else job.failedChapters += 1
        await persistJob(job)
      }
      job.currentChapterId = null
      job.currentSegmentId = null
      if (job.includeSummary) {
        if (signal.aborted) throw cancelledError()
        job.stage = 'summarizing'
        await persistJob(job)
        try {
          await synthesizeSummary(job, job.workId, signal)
          job.summaryGenerated = true
          if (job.summaryDegraded) job.summaryError = job.summaryDegraded
        } catch (error) {
          if (isCancelledError(error) || signal.aborted) throw cancelledError()
          job.summaryError = errorInfo(error)
          job.error = { ...errorInfo(error), stage: 'summary' }
          job.status = 'failed'
          job.stage = 'summary-failed'
          job.finishedAt = nowIso()
          await persistJob(job)
          return job
        }
      }
      job.status = signal.aborted ? 'cancelled' : 'done'
      job.stage = job.status
      if (job.failedChapters > 0 && job.completedChapters === 0) {
        job.status = 'failed'
        job.stage = 'failed'
        if (!job.error) job.error = { code: 'all-chapters-failed', message: '本次没有成功处理的章节；失败详情见各章状态。' }
      } else if (job.failedChapters > 0 && !job.error) {
        job.error = { code: 'some-chapters-failed', message: `${job.failedChapters} 章处理失败；已成功的结果已保存，可续做缺失章。` }
      }
      job.finishedAt = nowIso()
      await persistJob(job)
      return job
    } catch (error) {
      const cancelled = controller.signal.aborted || isCancelledError(error)
      job.status = cancelled ? 'cancelled' : 'failed'
      job.stage = job.status
      job.error = cancelled ? { code: 'cancelled', message: errorText(error, '分析已停止。') } : errorInfo(error)
      job.finishedAt = nowIso()
      await persistJob(job).catch(() => {})
      return job
    }
  }

  async function getJob(workId, jobId) {
    return readJob(workId, jobId)
  }

  async function cancel(workId, jobId) {
    const entry = active.get(workId)
    if (!entry || entry.job.jobId !== jobId) {
      try { return await readJob(workId, jobId) } catch { return null }
    }
    entry.controller.abort()
    try { await entry.done } catch {}
    return serializeJob(entry.job)
  }

  async function cancelActive(workId) {
    const entry = active.get(workId)
    if (!entry) return null
    entry.controller.abort()
    try { await entry.done } catch {}
    return serializeJob(entry.job)
  }

  async function waitFor(workId, jobId, { signal } = {}) {
    const entry = active.get(workId)
    if (!entry || entry.job.jobId !== jobId) return readJob(workId, jobId)
    let listener
    try {
      const abortPromise = new Promise(resolve => {
        listener = () => resolve({ aborted: true })
        if (signal?.aborted) listener()
        else signal?.addEventListener?.('abort', listener, { once: true })
      })
      const result = await Promise.race([entry.done.then(job => ({ job })), abortPromise])
      if (result?.aborted) {
        await cancel(workId, jobId)
      }
      return readJob(workId, jobId)
    } finally {
      if (listener) signal?.removeEventListener?.('abort', listener)
    }
  }

  async function getProgress(workId) {
    const { work, chapters } = await store.getWork(workId)
    const index = await ensureIndex(workId)
    const entry = active.get(workId)
    const activeJob = entry ? serializeJob(entry.job) : null
    const lastJobs = await listJobs(workId, 2)
    const rows = chapters.map(chapter => {
      const entryIndex = index.chapters[chapter.id] || {}
      const segmentsTotal = entryIndex.segmentsTotal || 0
      const segmentsDone = entryIndex.segmentsDone || 0
      const status = entryIndex.status || 'pending'
      return {
        chapterId: chapter.id, title: chapter.title, order: chapter.order,
        volume: chapter.volume ? { order: chapter.volume.order, title: chapter.volume.title } : null,
        status, segmentsTotal, segmentsDone,
        processing: Boolean(activeJob && activeJob.currentChapterId === chapter.id),
        error: entryIndex.error || null, updatedAt: entryIndex.updatedAt || null, chars: entryIndex.chars || 0,
      }
    })
    const counts = { total: rows.length, done: 0, pending: 0, failed: 0, processing: 0 }
    for (const row of rows) {
      if (row.processing && row.status !== 'done') { counts.processing += 1; continue }
      if (row.status === 'done') counts.done += 1
      else if (row.status === 'failed') counts.failed += 1
      else counts.pending += 1
    }
    const summaryBase = await readSummaryBase(workId)
    const summaryCoverage = summaryBase?.coverage || null
    const doneIds = rows.filter(row => row.status === 'done').map(row => row.chapterId)
    const summaryIds = Array.isArray(summaryCoverage?.analyzedChapterIds) ? summaryCoverage.analyzedChapterIds : null
    const summaryStale = Boolean(summaryBase && summaryCoverage && (
      summaryCoverage.analyzedChapters !== counts.done
      || (summaryIds && (summaryIds.length !== doneIds.length || summaryIds.some(id => !doneIds.includes(id))))
      || (summaryCoverage.chapterUpdatedAt && rows.some(row => row.status === 'done'
        && summaryCoverage.chapterUpdatedAt[row.chapterId] !== undefined
        && summaryCoverage.chapterUpdatedAt[row.chapterId] !== (row.updatedAt || null)))
    ))
    const complete = counts.total > 0 && counts.done === counts.total
    return {
      workId, totalChapters: counts.total, counts,
      complete,
      analyzedChapters: counts.done,
      unanalyzedChapters: counts.total - counts.done,
      honestNote: complete
        ? `已处理全部 ${counts.total} 章（每章按片段分析并已保存）。`
        : `已处理 ${counts.done}/${counts.total} 章；还有 ${counts.total - counts.done} 章未完成，未完成章节未参与汇总分析，不能把当前档案理解成已读完全书。`,
      chapters: rows,
      activeJob, lastJob: lastJobs[0] || null,
      summary: {
        exists: Boolean(summaryBase), generatedAt: summaryBase?.generatedAt || null,
        coverage: summaryCoverage, stale: summaryStale,
        model: summaryBase?.model || null,
      },
    }
  }

  // ----- archive reads and revisions -----

  async function listDeepReads(workId) {
    let names = []
    try { names = (await readdir(deepReadsDir(workId))).filter(name => name.endsWith('.json')) } catch { return [] }
    const all = []
    for (const name of names) {
      const item = await readJson(join(deepReadsDir(workId), name), null)
      if (item?.id) all.push(item)
    }
    all.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    return all
  }

  async function getArchive(workId, options = {}) {
    const progress = await getProgress(workId)
    const summary = await getEffectiveSummary(workId)
    const deepReads = await listDeepReads(workId)
    const out = {
      workId,
      progress: summary ? { ...progress, summary: { ...progress.summary, exists: true } } : progress,
      summary,
      deepReads: options.includeDeepReads === false ? undefined : deepReads,
      honestNote: progress.honestNote,
    }
    if (options.chapterId) {
      const record = await readChapterRecord(workId, options.chapterId)
      out.chapterAnalysis = record
      if (!record) out.chapterAnalysisNote = '该章节还没有逐章分析。'
    }
    return out
  }

  async function updateArchive(workId, input = {}) {
    const base = await readSummaryBase(workId)
    if (!base) throw new WorkshopError('no-summary', '还没有汇总档案；请先完成逐章分析并生成汇总。')
    const revisions = await readRevisions(workId)
    const effective = applyRevisions(base, revisions)
    const section = typeof input.section === 'string' ? input.section.trim() : ''
    if (section) {
      if (!EDITABLE_SECTIONS.includes(section)) {
        throw new WorkshopError('invalid-section', `不可编辑的档案分区：${section}。可编辑：${EDITABLE_SECTIONS.join(' / ')}。`)
      }
      revisions.items = revisions.items || {}
      revisions.removed = revisions.removed || {}
      const list = Array.isArray(revisions.items[section]) ? revisions.items[section] : []
      if (input.remove) {
        const itemId = typeof input.remove === 'string' ? input.remove : (typeof input.remove === 'object' ? input.remove.id : '')
        const target = (effective[section] || []).find(item => item.id === itemId)
        if (!target) throw new WorkshopError('archive-item-not-found', `找不到要删除的条目：${itemId}`)
        revisions.removed[section] = [...new Set([...(revisions.removed[section] || []), itemId])]
        revisions.items[section] = list.filter(entry => entry.id !== itemId)
      } else if (input.add && typeof input.add === 'object') {
        const item = clone(input.add)
        item.id = `author_${section}_${Date.now().toString(36)}_${randomShortId(2)}`
        item.authorEdited = true
        item.authorAdded = true
        list.push({ id: item.id, value: item, updatedAt: nowIso() })
        revisions.items[section] = list
      } else {
        const itemId = typeof input.itemId === 'string' ? input.itemId.trim() : ''
        const patch = input.patch && typeof input.patch === 'object' && !Array.isArray(input.patch) ? input.patch : null
        if (!itemId || !patch) throw new WorkshopError('invalid-input', '编辑条目需要 section + itemId + patch；新增用 add，删除用 remove。')
        const target = (effective[section] || []).find(item => item.id === itemId)
        if (!target) throw new WorkshopError('archive-item-not-found', `找不到要修改的条目：${itemId}`)
        const updated = { ...clone(target), ...clone(patch), id: itemId, authorEdited: true }
        const idx = list.findIndex(entry => entry.id === itemId)
        if (idx >= 0) list[idx] = { id: itemId, value: updated, updatedAt: nowIso() }
        else list.push({ id: itemId, value: updated, updatedAt: nowIso() })
        revisions.items[section] = list
      }
    } else if (input.fields && typeof input.fields === 'object') {
      for (const [path, rawValue] of Object.entries(input.fields)) {
        const top = String(path).split('.')[0]
        if (!EDITABLE_FIELDS.has(top)) throw new WorkshopError('invalid-field', `不可修改的字段：${path}。可修改 overview / style / inferredOutline / outline 下的字段。`)
        if (typeof rawValue !== 'string' && !Array.isArray(rawValue)) throw new WorkshopError('invalid-input', `字段 ${path} 必须是字符串或字符串数组。`)
        revisions.fields[path] = { value: clone(rawValue), updatedAt: nowIso() }
      }
    } else {
      throw new WorkshopError('invalid-input', '请提供 section（条目编辑）或 fields（总纲/文风等字段编辑）。')
    }
    revisions.updatedAt = nowIso()
    await writeJsonAtomic(revisionsPath(workId), revisions)
    const updated = applyRevisions(base, revisions)
    if (knowledge) {
      // Author revisions are the new learning source: refresh auto-derived
      // knowledge (author ratings/edits are preserved by the knowledge service).
      try { await knowledge.importFromSummary({ workId, workTitle: base.work?.title || '', summary: updated }) } catch {}
    }
    return { summary: updated }
  }

  // ----- deep reading -----

  function keywordTokens(query) {
    const textValue = String(query || '').toLowerCase()
    const tokens = new Set()
    for (const word of textValue.split(/[\s,，。；;、:：!！?？"'“”‘’()（）\[\]【】]+/)) {
      if (word.length >= 2) tokens.add(word)
      if (word.length > 2) for (let i = 0; i < word.length - 1; i += 1) tokens.add(word.slice(i, i + 2))
    }
    return [...tokens].filter(token => token.length >= 1 && !/^(什么|怎么|为何|为什么|如何|这个|那个|一下|的是|了吗|请问|帮我|分析|看看)$/.test(token))
  }

  function excerptAround(source, token, radius = 360) {
    const at = source.toLowerCase().indexOf(token.toLowerCase())
    if (at < 0) return ''
    const start = Math.max(0, at - radius)
    const end = Math.min(source.length, at + token.length + radius)
    return source.slice(start, end)
  }

  async function deepRead(input = {}) {
    const workId = String(input.workId || '')
    const { work, chapters } = await store.getWork(workId)
    const topic = typeof input.topic === 'string' ? input.topic.trim().slice(0, 500) : ''
    const chapterId = typeof input.chapterId === 'string' && input.chapterId.trim() ? input.chapterId.trim() : ''
    const segmentId = typeof input.segmentId === 'string' && input.segmentId.trim() ? input.segmentId.trim() : ''
    if (!topic && !chapterId) throw new WorkshopError('invalid-input', '专项精读需要 topic（主题）或 chapterId（章节）。')
    const summary = await getEffectiveSummary(workId)
    const chapterById = new Map(chapters.map(ch => [ch.id, ch]))
    let chapter = null
    let chapterText = ''
    let chapterFullText = ''
    let segments = null
    if (chapterId) {
      chapter = chapterById.get(chapterId)
      if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
      if (chapter.original) chapterText = (await store.readChapterText(workId, chapterId, { versionId: 'original' })).text
      else chapterText = (await store.readChapterText(workId, chapterId)).text || ''
      chapterText = normalizeText(chapterText)
      if (!chapterText.trim()) throw new WorkshopError('no-chapter-text', '这个章节没有可精读的正文。')
      chapterFullText = chapterText
      segments = segmentChapterText(chapterText)
      if (segmentId) {
        const seg = segments.find(item => item.id === segmentId)
        if (!seg) throw new WorkshopError('segment-not-found', `本章没有片段：${segmentId}。可用：${segments.map(s => s.id).join('、')}。`)
        chapterText = chapterText.slice(seg.start, seg.end)
        segments = [{ ...seg, start: 0, end: chapterText.length }]
      } else if (chapterText.length > 14000) {
        chapterText = chapterText.slice(0, 14000)
        segments = segments.filter(seg => seg.start < 14000)
      }
    } else {
      const tokens = keywordTokens(topic)
      const index = await ensureIndex(workId)
      const scored = []
      for (const ch of chapters) {
        let chapterSource = ''
        try {
          if (ch.original) chapterSource = (await store.readChapterText(workId, ch.id, { versionId: 'original' })).text
          else chapterSource = (await store.readChapterText(workId, ch.id)).text || ''
        } catch { chapterSource = '' }
        chapterSource = normalizeText(chapterSource)
        const record = await readChapterRecord(workId, ch.id)
        const haystack = `${ch.title}\n${chapterSource}\n${record ? JSON.stringify(record.merged || {}) : ''}`.toLowerCase()
        let score = 0
        for (const token of tokens) {
          let position = 0
          let count = 0
          while (count < 8) {
            const found = haystack.indexOf(token, position)
            if (found < 0) break
            count += 1
            position = found + token.length
          }
          score += count
        }
        if (score > 0) scored.push({ ch, chapterSource, record, score })
      }
      scored.sort((a, b) => b.score - a.score)
      const selected = scored.slice(0, 4)
      if (selected.length === 0) {
        throw new WorkshopError('deep-read-no-evidence', '在已保存的原文与逐章分析中没有找到与该主题相关的段落；请换一个主题词，或指定 chapterId / segmentId。')
      }
      const blocks = []
      for (const item of selected) {
        const excerpts = []
        for (const token of tokens.slice(0, 6)) {
          const excerpt = excerptAround(item.chapterSource, token)
          if (excerpt && !excerpts.some(ex => ex.includes(excerpt))) excerpts.push(excerpt)
        }
        const record = item.record
        blocks.push([
          `【${item.ch.title}｜${item.ch.id}】`,
          excerpts.slice(0, 2).map(ex => `原文摘录：「${ex.slice(0, 800)}」`).join('\n'),
          record?.merged?.summary ? `逐章分析摘要：${record.merged.summary.slice(0, 900)}` : '（本章尚无逐章分析）',
          record?.merged?.craft?.length ? `已有写法观察：${record.merged.craft.slice(0, 4).map(c => `${c.technique}（${c.why}）`).join('；').slice(0, 900)}` : '',
        ].filter(Boolean).join('\n'))
      }
      chapterText = ''
      input._candidates = blocks
    }
    const summaryBrief = summary
      ? [
          summary.overview ? Object.entries(summary.overview).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('；') : '',
          summary.style ? `文风：叙述视角 ${summary.style.narrativeView || ''}；节奏 ${summary.style.pacing || ''}；对白 ${summary.style.dialogue || ''}` : '',
        ].filter(Boolean).join('\n')
      : ''
    const { system, prompt } = buildDeepReadPrompt({
      work, topic, chapter, segments,
      candidates: (input._candidates || []).map(block => ({ block })),
      summaryBrief, chapterText: chapterText.slice(0, 12000),
    })
    const attempts = []
    const parsed = await modelCallWithRetry({
      attempts, meta: { chapterId: chapterId || null, segmentId: segmentId || null }, system, prompt,
      signal: input.signal, maxTokens: DEEP_READ_MAX_TOKENS, parse: call => call.json,
    })
    const attempt = attempts[attempts.length - 1]
    await store.appendUsageRecord({
      at: nowIso(), workId, chapterId: chapterId || null, jobId: null, stage: 'deep-read', attempt: 1,
      provider: attempt?.provider || '', model: attempt?.model || '', status: 'done', finishKind: 'stop', usage: attempt?.usage || null,
    }).catch(() => {})
    const source = parsed && typeof parsed === 'object' ? parsed : {}
    // Build allowed text lookup for evidence verification.
    const allowedChapterIds = chapterId ? [chapterId] : (input._candidates ? chapters.map(ch => ch.id) : [])
    const textsById = new Map()
    for (const id of new Set(allowedChapterIds)) {
      if (id === chapterId) { textsById.set(id, chapterFullText || chapterText); continue }
      try {
        const ch = chapterById.get(id)
        textsById.set(id, ch.original ? (await store.readChapterText(workId, id, { versionId: 'original' })).text : (await store.readChapterText(workId, id)).text)
      } catch {}
    }
    const verify = raw => {
      const list = evidenceList(raw, { chapterById, textsById, defaultChapterId: chapterId || '' })
      return list.map(ev => ({ ...ev, chapterTitle: chapterById.get(ev.chapterId)?.title || '' }))
    }
    const whyItWorks = (Array.isArray(source.whyItWorks) ? source.whyItWorks : []).slice(0, 12).map(item => ({
      point: text(item?.point, 240), explanation: text(item?.explanation, 900),
      ...(item?.evidence ? { evidence: verify(item.evidence) } : {}),
    })).filter(item => item.point || item.explanation)
    const reuseSteps = (Array.isArray(source.reuseSteps) ? source.reuseSteps : []).slice(0, 10).map(item => (
      typeof item === 'string' ? { step: text(item, 300), note: '' } : { step: text(item?.step, 300), note: text(item?.note, 400) }
    )).filter(item => item.step)
    const scope = (Array.isArray(source.scope) ? source.scope : []).slice(0, 8).map(item => (
      typeof item === 'string' ? { situation: text(item, 200), fit: '' } : { situation: text(item?.situation, 200), fit: text(item?.fit, 400) }
    )).filter(item => item.situation)
    const counterexamples = (Array.isArray(source.counterexamples) ? source.counterexamples : []).slice(0, 8).map(item => (
      typeof item === 'string' ? { situation: text(item, 200), whyNot: '', instead: '' } : { situation: text(item?.situation, 220), whyNot: text(item?.whyNot, 400), instead: text(item?.instead, 400) }
    )).filter(item => item.situation || item.whyNot)
    const evidenceAll = whyItWorks.flatMap(item => item.evidence || [])
    const record = {
      id: `dr_${Date.now().toString(36)}_${randomShortId(3)}`, schemaVersion: 1,
      workId, title: text(source.title, 160) || (chapter ? `精读：${chapter.title}` : `精读：${topic}`),
      topic, focus: text(source.focus, 500), verdict: text(source.verdict, 700),
      whyItWorks, mechanisms: stringList(source.mechanisms, 10, 240), reuseSteps,
      scope, counterexamples, relatedTechniques: stringList(source.relatedTechniques, 10, 120),
      cautions: stringList(source.cautions, 10, 300),
      evidenceSummary: { total: evidenceAll.length, verified: evidenceAll.filter(ev => ev.verified).length, unverified: evidenceAll.filter(ev => !ev.verified).length },
      scopeInfo: { chapterId: chapterId || null, segmentId: segmentId || null, topic: topic || null, chapterTitle: chapterById.get(chapterId)?.title || '' },
      methodNote: '单次模型精读；只基于已保存的原文/逐章分析。证据引文已逐条回查原文，未回查成功的标为 verified=false。',
      model: attempt ? { provider: attempt.provider, model: attempt.model } : null,
      usage: attempt?.usage || null,
      createdAt: nowIso(),
    }
    await ensureDir(deepReadsDir(workId))
    await writeJsonAtomic(join(deepReadsDir(workId), `${record.id}.json`), record)
    return record
  }

  // ----- archive search -----

  async function searchArchive(workId, query, options = {}) {
    const q = String(query || '').trim()
    if (!q) throw new WorkshopError('invalid-input', '请提供要检索的关键词或问题。')
    const limit = clampInteger(options.limit, 1, 30, 8)
    const summary = await getEffectiveSummary(workId)
    const progress = await getProgress(workId)
    const tokens = keywordTokens(q)
    const lower = q.toLowerCase()
    const scoreText = value => {
      const haystack = String(value || '').toLowerCase()
      if (!haystack) return 0
      let score = haystack.includes(lower) ? 8 : 0
      for (const token of tokens) if (haystack.includes(token)) score += token.length >= 2 ? 2 : 0.5
      return score
    }
    const hits = []
    if (summary) {
      const sections = ['characters', 'plots', 'world', 'threads', 'timeline', 'techniques', 'generalTechniques']
      for (const section of sections) {
        for (const item of Array.isArray(summary[section]) ? summary[section] : []) {
          const label = item.name || item.title || item.event || item.when || ''
          const body = [item.name, item.description, item.detail, item.role, item.motivation, item.arc, item.setup, item.development, item.practice, item.whenToUse, item.effect, item.exceptions, item.event, item.when, ...(item.aliases || []), ...(Array.isArray(item.evidence) ? item.evidence.map(ev => ev.quote) : [])].filter(Boolean).join('｜')
          const score = scoreText(body)
          if (score > 0) hits.push({ type: 'archive', section, id: item.id, title: label, score, text: body.slice(0, 1200), evidence: item.evidence || null })
        }
      }
      if (summary.overview) {
        const score = scoreText(Object.values(summary.overview).join('｜'))
        if (score > 0) hits.push({ type: 'overview', section: 'overview', title: '作品总纲', score, text: Object.entries(summary.overview).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('；').slice(0, 1500) })
      }
      for (const deep of await listDeepReads(workId)) {
        const score = scoreText([deep.title, deep.topic, deep.focus, deep.verdict, ...(deep.whyItWorks || []).map(item => `${item.point} ${item.explanation}`), ...(deep.mechanisms || []), ...(deep.counterexamples || []).map(item => `${item.situation} ${item.whyNot}`)].join('｜'))
        if (score > 0) hits.push({ type: 'deepRead', id: deep.id, title: deep.title, score, text: [deep.focus, deep.verdict, ...(deep.mechanisms || [])].filter(Boolean).join('；').slice(0, 1200) })
      }
    }
    const { chapters } = await store.getWork(workId)
    for (const ch of chapters) {
      const record = await readChapterRecord(workId, ch.id)
      if (!record || record.status !== 'done') continue
      const m = record.merged || {}
      const flat = [m.summary]
      for (const key of ['plot', 'characters', 'relationships', 'timeline', 'world', 'threads', 'knowledge', 'dialogue', 'craft']) {
        for (const item of m[key] || []) flat.push(Object.entries(item).filter(([k]) => k !== 'evidence').map(([, v]) => v).join(' '))
      }
      const score = scoreText(`${ch.title}\n${flat.join('｜')}`)
      if (score <= 0) continue
      const snippets = []
      for (const value of flat) {
        const snippet = String(value || '')
        if (tokens.some(token => snippet.toLowerCase().includes(token)) && !snippets.includes(snippet)) snippets.push(snippet.slice(0, 400))
        if (snippets.length >= 5) break
      }
      hits.push({
        type: 'chapter', chapterId: ch.id, chapterTitle: ch.title, order: ch.order, title: ch.title, score,
        text: snippets.length > 0 ? snippets.join('\n') : String(m.summary || '').slice(0, 600),
        summary: String(m.summary || '').slice(0, 600),
        segments: record.segments?.length || 0,
      })
    }
    hits.sort((a, b) => b.score - a.score)
    return {
      query: q, hits: hits.slice(0, limit), totalHits: hits.length,
      coverage: progress.summary.coverage || null,
      honestNote: progress.honestNote,
    }
  }

  async function dispose() {
    for (const [workId, entry] of active.entries()) {
      entry.controller.abort()
      try { await entry.done } catch {}
      active.delete(workId)
    }
  }

  async function recoverInterrupted() {
    let entries = []
    try { entries = await readdir(store.worksDir, { withFileTypes: true }) } catch { return 0 }
    let recovered = 0
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      let jobs = []
      try { jobs = await listJobs(entry.name, 20) } catch { continue }
      for (const job of jobs) {
        if (!['queued', 'running'].includes(job.status)) continue
        job.status = 'failed'
        job.stage = 'interrupted'
        job.finishedAt = nowIso()
        job.error = {
          code: 'interrupted',
          message: '插件重启或重载，分析/汇总被中断；已保存的逐章结果与已完成片段都会保留，可用 scope=missing 续做或 scope=summary 只重新汇总。',
        }
        await writeJsonAtomic(join(jobsDir(entry.name), `${job.jobId}.json`), job)
        recovered += 1
      }
    }
    return recovered
  }

  return {
    start, getJob, listJobs, cancel, cancelActive, waitFor, getProgress, getArchive, updateArchive,
    deepRead, searchArchive, getEffectiveSummary, readChapterRecord, ensureIndex, dispose, listDeepReads, recoverInterrupted,
    _internals: { segmentChapterText, locateQuote, normalizeSegmentResult, mergeSegments, applyRevisions, parseJsonLoose },
  }
}
