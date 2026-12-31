import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkshopError, errorInfo, errorText } from './errors.js'
import { aggregateUsage, normalizeUsage } from './generate.js'
import { normalizeModelOverride } from './models.js'
import { computeStyleFingerprint } from './style.js'
import { KeyedMutex, clampInteger, ensureDir, normalizeText, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'
import { DEFAULT_SEGMENT_CHARS, locateQuote, normalizeQuoteText, segmentChapterText } from './analysis-segments.js'

export { DEFAULT_SEGMENT_CHARS, locateQuote, segmentChapterText } from './analysis-segments.js'

export const ANALYSIS_VERSION = 2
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
// Special learning: author-selected range + question (stored separately from
// regular chapter analysis; never mixed into analysis listJobs/progress).
// ---------------------------------------------------------------------------

const SPECIAL_MAX_CHARS = 12000
const SPECIAL_LEARNING_MAX_TOKENS = 5200
const SPECIAL_VERDICT_ALIASES = new Map([
  ['worth', 'worth'], ['值得学', 'worth'],
  ['conditional', 'conditional'], ['有条件', 'conditional'], ['有条件可学', 'conditional'],
  ['normal', 'normal'], ['普通', 'normal'],
  ['defect', 'defect'], ['缺陷', 'defect'],
  ['not_applicable', 'not_applicable'], ['不涉及', 'not_applicable'],
  ['unsure', 'unsure'], ['看不准', 'unsure'],
])

function specialVerdict(value) {
  const raw = String(value ?? '').trim()
  return SPECIAL_VERDICT_ALIASES.get(raw.toLowerCase()) || SPECIAL_VERDICT_ALIASES.get(raw) || 'unsure'
}

function normalizeLearningQuestion(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)
}

function normalizeLearningDimension(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || '其他'
}

function normalizeLearningLocator(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const anchor = Number(raw.anchor)
  const head = Number(raw.head)
  if (!Number.isFinite(anchor) && !Number.isFinite(head)) return null
  const a = Number.isFinite(anchor) ? Math.max(0, Math.trunc(anchor)) : Math.max(0, Math.trunc(head))
  const h = Number.isFinite(head) ? Math.max(0, Math.trunc(head)) : a
  return { anchor: a, head: h }
}

const SPECIAL_SYSTEM = [
  '你是中文小说「小说工作室」的专项学习分析器。作者只交来一个选段和一个学习问题；只依据这个选段作答，用于写作学习，不改写正文。',
  '严格区分原文观察（选段里直接看到什么）、效果推测与适用条件。不要声称读过其它章节或全书，不要编造作者意图；任何关于作者意图的推测只能写在 intentionNote，并明确以“推测（非作者确认）：”开头。',
  'verdict 只能是 worth（值得学）/ conditional（有条件）/ normal（普通）/ defect（缺陷）/ not_applicable（不涉及）/ unsure（看不准）。普通、缺陷、不涉及、看不准都不会进入正面推荐。',
  'evidence 只能引用给定选段中的逐字连续子串；没有原文证据就给空数组，不要用外部知识补句子。',
  '只输出一个合法 JSON 对象；不要 Markdown 代码围栏、不要解释。',
].join('\n')

function buildSpecialLearningPrompt({ work, chapter, target, targetText }) {
  const schema = {
    summary: '针对本次问题和维度的简短结论（只限选段）',
    items: [{
      verdict: 'worth | conditional | normal | defect | not_applicable | unsure',
      practice: '可复用的具体做法（抽象表述，不编造选段没有的内容）',
      observation: '选段中的原文观察',
      effect: '效果或原因推测',
      conditions: '适用条件',
      exceptions: '例外、反例或不适用情况',
      intentionNote: '推测（非作者确认）：作者意图推测；没有把握就留空',
      narrative: {
        goal: '人物在选段中的目标（未知则写“未知”）',
        readerKnown: '读者此前知道什么（只按选段与问题可判断的部分，未知则写“未知”）',
        saidOrOmitted: '人物说出或省去了什么',
        consequences: '随后产生的后果（选段未覆盖则写“未知”）',
      },
      evidence: ['选段中的逐字原文引句'],
    }],
  }
  const sourceLabel = target.draft
    ? '未保存草稿选区（draft:true，不是正式版本，versionId:null）'
    : target.source === 'original' ? '原文（original）' : `已保存版本（${target.versionId || ''}）`
  const blocks = [
    `【作品】《${work.title}》`,
    `【章节】${chapter.title}（${chapter.id}）`,
    `【来源】${sourceLabel}${target.versionLabel ? `｜${target.versionLabel}` : ''}`,
    target.draft && target.locator ? `【草稿编辑器定位（仅供参考，未保存，不伪造版本）】${JSON.stringify(target.locator)}` : '',
    `【学习问题】${target.question}`,
    `【维度】${target.dimension}`,
    `【覆盖边界】本次只分析下面 ${targetText.length} 字的选段范围；未选中的章节、选区、问题与维度都没有提供，不得外推为全书或已读。`,
    '【选段原文】', '<<<选段开始>>>', targetText, '<<<选段结束>>>',
    '【判定说明】只提取选段里能回查证实的做法、观察、效果、条件与反例；若问题与选段关系很弱，用 not_applicable 或 unsure，不要硬凑正面结论。items 最多 6 条。',
    '【输出 JSON】', JSON.stringify(schema),
  ].filter(Boolean)
  return { system: SPECIAL_SYSTEM, prompt: blocks.join('\n\n') }
}

function normalizeSpecialLearningResult(raw, { target, targetText }) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const baseStart = target.draft ? 0 : (Number.isFinite(Number(target.coverage?.start)) ? Number(target.coverage.start) : 0)
  const rawItems = Array.isArray(source.items) ? source.items.slice(0, 8) : []
  const items = []
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue
    const narrativeRaw = entry.narrative && typeof entry.narrative === 'object' ? entry.narrative : {}
    let intentionNote = text(entry.intentionNote, 600)
    if (intentionNote && !/推测/.test(intentionNote)) intentionNote = `推测（非作者确认）：${intentionNote}`
    const evidenceRaw = Array.isArray(entry.evidence) ? entry.evidence : (typeof entry.evidence === 'string' ? [entry.evidence] : [])
    const evidence = []
    for (const rawEv of evidenceRaw.slice(0, 5)) {
      const rawQuote = normalizeQuoteText(typeof rawEv === 'string' ? rawEv : (rawEv?.quote ?? rawEv?.text ?? '')).slice(0, 400)
      if (!rawQuote) continue
      const found = locateQuote(targetText, rawQuote)
      evidence.push({
        quote: found?.quote || rawQuote,
        verified: Boolean(found),
        chapterId: target.chapterId,
        chapterTitle: target.chapterTitle,
        chapterStart: found ? baseStart + found.start : null,
        chapterEnd: found ? baseStart + found.end : null,
        source: target.source,
        draft: target.draft === true,
        coordinateSpace: target.draft ? 'selection' : 'chapter',
      })
    }
    const item = {
      verdict: specialVerdict(entry.verdict),
      practice: text(entry.practice, 600),
      observation: text(entry.observation, 800),
      effect: text(entry.effect, 600),
      conditions: text(entry.conditions, 600),
      exceptions: text(entry.exceptions, 600),
      intentionNote,
      narrative: {
        goal: text(narrativeRaw.goal, 300),
        readerKnown: text(narrativeRaw.readerKnown, 300),
        saidOrOmitted: text(narrativeRaw.saidOrOmitted, 500),
        consequences: text(narrativeRaw.consequences, 300),
      },
      evidence,
    }
    if (!item.practice && !item.observation && !item.effect && !item.intentionNote && item.evidence.length === 0 && item.verdict === 'unsure') continue
    items.push(item)
  }
  return { summary: text(source.summary, 1200), items }
}

// ---------------------------------------------------------------------------
// Suggest optional special-learning questions from author feedback evidence.
// Pure function: no storage or model calls. AI self-reviews, pending AI
// revisions and unselected trial alternatives never count as author evidence.
// ---------------------------------------------------------------------------

const LEARNING_DIMENSIONS = Object.freeze(['对白', '人物', '伏笔', '节奏', '结构', '描写', '情节', '叙事', '其他'])
const LEARNING_DIMENSION_WORDS = [
  ['对白', ['对白', '对话', '台词', '潜台词', '说话', '开口', '回答', '语气', '称呼', '聊天', '交谈', '说出来']],
  ['人物', ['人物', '角色', '人设', '性格', '动机', '心理', '成长', '弧光', '女主', '男主', '配角', '形象', '工具人']],
  ['伏笔', ['伏笔', '铺垫', '呼应', '回收', '埋线', '伏线', '照应', '暗示']],
  ['节奏', ['节奏', '拖沓', '冗长', '注水', '太快', '太慢', '紧凑', '张弛', '太赶', '拖慢', '卡顿', '仓促']],
  ['结构', ['结构', '开头', '结尾', '分段', '布局', '起承转合', '过渡', '场次', '章节安排']],
  ['描写', ['描写', '环境', '外貌', '动作', '神态', '感官', '景物', '画面']],
  ['情节', ['情节', '剧情', '冲突', '反转', '爽点', '钩子', '桥段', '事件', '支线', '主线']],
  ['叙事', ['叙事', '视角', '叙述', '人称', '旁白', '信息释放', '留白', '倒叙', '插叙', '顺序']],
]
const LEARNING_QUESTION_TEMPLATES = Object.freeze({
  对白: '对白要怎么写才不把潜台词说破、保留人物各自的声音？',
  人物: '怎样让人物的动机、状态与行动更可信，避免扁平或工具人化？',
  伏笔: '伏笔怎样埋设、推进与回收才自然，不突兀也不刻意？',
  节奏: '怎样控制节奏与张弛，避免拖沓、仓促或平铺直叙？',
  结构: '章节或场景怎样安排结构，开头、过渡与结尾才更有推进力？',
  描写: '描写怎样服务人物与叙事，而不是堆砌或拖慢节奏？',
  情节: '情节冲突与推进怎样避免平淡、巧合或缺少因果？',
  叙事: '叙事视角与信息释放怎样安排才更有层次、不把话说尽？',
  其他: '这类反馈集中反映了什么写作问题，哪些做法值得在有条件时尝试？',
})
const LEARNING_POSITIVE_RE = /自然|真实|喜欢|很好|到位|舒服|精彩|优秀|不错|满意|恰当|克制|细腻|利落|传神|生动|合理|顺畅|流畅|有张力|保留|好评|比原来好|有味道|有层次/
const LEARNING_NEGATIVE_RE = /太满|太多|太长|太短|太快|太慢|太直|太假|太空|太散|太硬|太赶|过于|不够|缺少|重复|多余|拖沓|生硬|突兀|说破|刻意|平淡|扁平|混乱|单薄|薄弱|删掉|删除|删去|去掉|避免|不要|不该|应该|改成|希望|不自然|不真实|不合理|矛盾|空泛|啰嗦|出戏|违和|僵硬|无趣|仓促|接不上|不一致|没交代|没铺垫|话多|嘴替/

function learningDimensionFromText(value) {
  const lower = String(value || '').toLowerCase()
  let best = '其他'
  let bestScore = 0
  for (const [dimension, words] of LEARNING_DIMENSION_WORDS) {
    let score = 0
    for (const word of words) if (lower.includes(word.toLowerCase())) score += 1
    if (score > bestScore) { best = dimension; bestScore = score }
  }
  return best
}

function inferLearningDimension(entry) {
  const labels = Array.isArray(entry.labels) ? entry.labels.map(item => String(item || '').trim()).filter(Boolean) : []
  for (const label of labels) {
    if (label === '其他') continue
    if (LEARNING_DIMENSIONS.includes(label)) return label
    const fromLabel = learningDimensionFromText(label)
    if (fromLabel !== '其他') return fromLabel
  }
  const classification = String(entry.classification || '').trim()
  if (LEARNING_DIMENSIONS.includes(classification)) return classification
  return learningDimensionFromText(entry.comment)
}

function learningSnippet(entry) {
  const clip = (value, max = 240) => {
    const s = String(value || '').trim()
    return s.length > max ? `${s.slice(0, max)}…` : s
  }
  const comment = clip(entry.comment, 300)
  const pairs = Array.isArray(entry.evidence) ? entry.evidence.filter(item => item && typeof item === 'object') : []
  const first = pairs.find(item => (typeof item.before === 'string' && item.before.trim()) || (typeof item.after === 'string' && item.after.trim()))
  const beforeRaw = first?.before ?? first?.beforeText ?? entry.beforeText ?? ''
  const afterRaw = first?.after ?? first?.afterText ?? entry.afterText ?? ''
  const before = clip(beforeRaw, 900)
  const after = clip(afterRaw, 900)
  const excerpt = comment || (before || after ? `改前「${clip(before, 100)}」→ 改后「${clip(after, 100)}」` : '')
  return { comment, before, after, excerpt: clip(excerpt, 300) }
}

function learningNormalizeCore(value) {
  return String(value || '').toLowerCase().replace(/[\s，。；;、:：!！?？"'“”‘’（）()【】\[\]…—\-\.,]/g, '').slice(0, 160)
}

function learningBigrams(value) {
  const out = new Set()
  for (let index = 0; index < value.length - 1; index += 1) out.add(value.slice(index, index + 2))
  return out
}

function learningSimilarity(left, right) {
  if (!left || !right) return left === right ? 1 : 0
  if (left.includes(right) || right.includes(left)) return 0.85
  const a = learningBigrams(left)
  const b = learningBigrams(right)
  if (a.size === 0 || b.size === 0) return 0
  let shared = 0
  for (const gram of a) if (b.has(gram)) shared += 1
  // Overlap coefficient: a short comment core contained in a longer one should
  // still group with it, while unrelated comments sharing one common word
  // (for example only "对白") stay below the grouping threshold.
  return shared / Math.min(a.size, b.size)
}

export function suggestLearningQuestions(entries = []) {
  const list = Array.isArray(entries) ? entries : []
  const seen = new Set()
  const admissible = []
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const id = typeof entry.id === 'string' ? entry.id.trim() : ''
    if (!id || seen.has(id)) continue
    if (entry.actor === 'ai' || entry.source === 'ai-revision' || entry.decision === 'pending') continue
    if (entry.status === 'revoked' || entry.status === 'dismissed') continue
    if (entry.source === 'trial-feedback') {
      const chosen = entry.selected === true || entry.confirmed === true || entry.chosen === true
        || entry.adopted === true || entry.trialConfirmed === true || entry.final === true
      if (!chosen) continue
    }
    seen.add(id)
    const snippet = learningSnippet(entry)
    if (!snippet.excerpt) continue
    const ratingRaw = entry.rating === null || entry.rating === undefined || entry.rating === '' ? null : Number(entry.rating)
    const rating = Number.isFinite(ratingRaw) ? ratingRaw : null
    const comment = snippet.comment
    const decision = ['accepted', 'rejected', 'neutral'].includes(entry.decision) ? entry.decision : 'neutral'
    const classification = String(entry.classification || 'unclassified')
    const positive = decision === 'accepted' && !LEARNING_NEGATIVE_RE.test(comment)
      && (rating === null || rating >= 4)
      && ((rating !== null && rating >= 4) || LEARNING_POSITIVE_RE.test(comment))
    const problem = !positive && (decision === 'rejected' || classification === 'fact-correction'
      || (rating !== null && rating <= 3) || LEARNING_NEGATIVE_RE.test(comment))
    admissible.push({
      id, workId: typeof entry.workId === 'string' ? entry.workId : '',
      chapterId: typeof entry.chapterId === 'string' ? entry.chapterId : '',
      comment, decision, classification, rating, positive, problem, snippet,
      dimension: inferLearningDimension(entry),
    })
  }
  const groups = []
  for (const item of admissible.filter(entry => entry.problem)) {
    const core = learningNormalizeCore(item.comment)
    let group = groups.find(candidate => candidate.dimension === item.dimension && (
      core ? candidate.cores.some(existing => learningSimilarity(existing, core) >= 0.42) : candidate.emptyCore
    ))
    if (!group) {
      group = { dimension: item.dimension, items: [], cores: [], emptyCore: !core }
      groups.push(group)
    }
    group.items.push(item)
    if (core && !group.cores.includes(core)) group.cores.push(core)
  }
  const suggestions = []
  for (const group of groups) {
    const dimension = group.dimension
    const items = group.items
    const evidence = items.map(item => {
      const row = {
        feedbackId: item.id, workId: item.workId, chapterId: item.chapterId,
        comment: item.comment, excerpt: item.snippet.excerpt, decision: item.decision,
      }
      if (item.snippet.before) row.before = item.snippet.before
      if (item.snippet.after) row.after = item.snippet.after
      return row
    })
    const suff = evidence.length >= 2
    const commentCandidates = items.map(item => item.comment).filter(Boolean).sort((a, b) => b.length - a.length)
    const representative = commentCandidates[0] || ''
    const explicit = Boolean(representative && representative.length <= 240 && items.some(item => item.comment === representative && (
      LEARNING_NEGATIVE_RE.test(item.comment) || item.decision === 'rejected'
      || (item.rating !== null && item.rating <= 3) || item.classification === 'fact-correction'
    )))
    const question = explicit ? representative.replace(/\s+/g, ' ').trim() : LEARNING_QUESTION_TEMPLATES[dimension]
    const evidenceIds = new Set(items.map(item => item.id))
    const counterexamples = []
    for (const item of admissible) {
      if (item.dimension !== dimension || item.decision !== 'accepted' || evidenceIds.has(item.id)) continue
      let ce = null
      if (item.positive) {
        const scoreNote = item.rating !== null && item.rating >= 4 ? `作者接受并评分 ${item.rating} 分` : '作者接受'
        const commentNote = item.comment && LEARNING_POSITIVE_RE.test(item.comment) && !LEARNING_NEGATIVE_RE.test(item.comment) ? '，且有明确正向评论' : ''
        ce = {
          feedbackId: item.id, workId: item.workId, chapterId: item.chapterId,
          excerpt: item.comment || item.snippet.excerpt,
          reason: `${scoreNote}${commentNote}（同维度正面记录，作为反例/对照）`,
        }
      } else if (item.snippet.after) {
        ce = {
          feedbackId: item.id, workId: item.workId, chapterId: item.chapterId,
          excerpt: item.snippet.after,
          reason: '作者接受的改后片段（evidence.after），只作同维度不同处理的对照，不等同于明确赞同',
        }
      }
      if (ce) counterexamples.push(ce)
      if (counterexamples.length >= 6) break
    }
    let note = `依据 ${evidence.length} 条独立作者证据归组（已排除 AI 自评/待确认、AI 改稿和未选中的试写备选；只计作者亲改、退回理由与明确评价）。`
    note += suff
      ? '这些记录反复指向相近问题，可作为自拟学习问题的候选；是否普遍仍需更多证据。'
      : '当前只有 1 条独立作者证据，不足以单独断定薄弱，仅供参考。'
    note += counterexamples.length > 0
      ? `同维度记录到 ${counterexamples.length} 条反例/不同处理，见 counterexamples。`
      : '同维度没有记录到可作反例的 accepted 高评分/明确正向评论或 evidence.after（无记录，不代表不存在反例）。'
    const coreKey = group.cores[0] || representative || items.map(item => item.id).join(',')
    suggestions.push({
      id: `slq_${sha1(`${dimension}|${coreKey}`).slice(0, 12)}`,
      question, dimension, evidenceCount: evidence.length, sufficient: suff,
      evidence, counterexamples, note,
    })
  }
  const order = new Map(LEARNING_DIMENSIONS.map((dimension, index) => [dimension, index]))
  suggestions.sort((a, b) => Number(b.sufficient) - Number(a.sufficient)
    || b.evidenceCount - a.evidenceCount
    || (order.get(a.dimension) - order.get(b.dimension)))
  return suggestions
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
  const specialFile = workId => join(dirOf(workId), 'special.json')
  const specialJobsDir = workId => join(dirOf(workId), 'special', 'jobs')
  const specialLocks = new KeyedMutex()
  const activeSpecial = new Map()

  // ----- special learning: storage and view helpers -----

  async function readSpecialDoc(workId) {
    const doc = await readJson(specialFile(workId), null)
    return doc && typeof doc === 'object' && Array.isArray(doc.targets)
      ? { schemaVersion: 1, workId, targets: doc.targets, updatedAt: doc.updatedAt || null }
      : { schemaVersion: 1, workId, targets: [], updatedAt: null }
  }

  async function writeSpecialDoc(workId, doc) {
    doc.updatedAt = nowIso()
    await writeJsonAtomic(specialFile(workId), doc)
    return doc
  }

  async function persistSpecialJob(job) {
    job.updatedAt = nowIso()
    await writeJsonAtomic(join(specialJobsDir(job.workId), `${job.jobId}.json`), job)
  }

  async function listSpecialLearningJobs(workId, limit = 8) {
    let names = []
    try { names = await readdir(specialJobsDir(workId)) } catch { return [] }
    const max = Math.max(1, Math.min(100, Number(limit) || 8))
    const files = names.filter(name => /^sjob_.*\.json$/.test(name))
    const stamps = files.map(name => {
      const match = /^sjob_([0-9a-z]+)_[0-9a-z]+\.json$/.exec(name)
      if (!match) return null
      const stamp = Number.parseInt(match[1], 36)
      return Number.isFinite(stamp) ? stamp : null
    })
    let candidates = files
    if (files.length > max && stamps.every(stamp => stamp !== null)) {
      candidates = files
        .map((name, index) => ({ name, stamp: stamps[index] }))
        .sort((a, b) => b.stamp - a.stamp)
        .slice(0, max)
        .map(item => item.name)
    }
    const jobs = []
    for (const name of candidates) {
      const job = await readJson(join(specialJobsDir(workId), name), null)
      if (job?.jobId && job.kind === 'special-learning') jobs.push(job)
    }
    jobs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    return jobs.slice(0, max)
  }

  async function readSpecialJob(workId, jobId) {
    const job = await readJson(join(specialJobsDir(workId), `${jobId}.json`), null)
    if (!job || job.kind !== 'special-learning') throw new WorkshopError('job-not-found', `找不到专项学习任务：${jobId}`)
    return job
  }

  function buildSpecialLearningView(workId, opened, doc, jobs) {
    const targets = doc.targets
    const counts = { total: targets.length, done: 0, pending: 0, running: 0, failed: 0, paused: 0 }
    for (const target of targets) {
      const status = ['pending', 'running', 'done', 'failed', 'paused'].includes(target.status) ? target.status : 'pending'
      counts[status] += 1
    }
    const orderById = new Map()
    for (let index = 0; index < (opened.chapters || []).length; index += 1) {
      const ch = opened.chapters[index]
      const order = Number(ch.order)
      orderById.set(ch.id, { chapterId: ch.id, title: ch.title || ch.id, order: Number.isFinite(order) ? order : index + 1 })
    }
    const targetChapterIds = new Set(targets.map(target => target.chapterId))
    const chapters = [...orderById.values()]
      .sort((a, b) => a.order - b.order || a.chapterId.localeCompare(b.chapterId))
    for (const target of targets) {
      if (!orderById.has(target.chapterId)) {
        chapters.push({
          chapterId: target.chapterId,
          title: target.chapterTitle || target.chapterId,
          order: Number.MAX_SAFE_INTEGER,
        })
      }
    }
    const doneTargets = targets.filter(target => target.status === 'done')
    const failedTargets = targets.filter(target => target.status === 'failed')
    const pendingTargets = targets.filter(target => ['pending', 'running', 'paused'].includes(target.status))
    const totalChars = targets.reduce((sum, target) => sum + (Number(target.coverage?.chars) || 0), 0)
    const coveredChars = doneTargets.reduce((sum, target) => sum + (Number(target.coverage?.chars) || 0), 0)
    const coveredRanges = doneTargets.map(target => ({
      targetId: target.id, chapterId: target.chapterId, chapterTitle: target.chapterTitle || '',
      question: target.question, dimension: target.dimension,
      versionId: target.versionId ?? null, source: target.source, draft: target.draft === true,
      start: target.coverage?.start ?? null, end: target.coverage?.end ?? null,
      chars: Number(target.coverage?.chars) || 0, complete: target.coverage?.complete === true,
      ...(target.draft && target.locator ? { locator: target.locator } : {}),
    }))
    const completedQuestionKeys = [...new Set(doneTargets.map(target => `${target.dimension}：${target.question}`))]
    const draftCount = targets.filter(target => target.draft === true).length
    const coveredChapterCount = [...targetChapterIds].filter(id => doneTargets.some(target => target.chapterId === id)).length
    let honestNote = targets.length === 0
      ? '尚无专项学习目标；没有学习任何章节或选区，不能视为已读。'
      : `专项学习只覆盖所选 ${targets.length} 个目标（涉及 ${targetChapterIds.size} 个章节的指定选区、问题与维度），已完成 ${counts.done}/${counts.total} 个目标。未选中的章节、选区、问题与维度均未学习，不算已读，也不能外推为全书结论。`
    if (targets.length > 0 && counts.done < counts.total) {
      honestNote += ` 未完成 ${counts.total - counts.done} 个（待学/进行/暂停 ${pendingTargets.length}，失败 ${failedTargets.length}），可续学未完成目标。`
    }
    if (targets.length > 0 && counts.done > 0) {
      honestNote += ` 已覆盖 ${coveredChapterCount}/${targetChapterIds.size} 个所选章节中的已学范围。`
    }
    if (draftCount > 0) {
      honestNote += ` 其中 ${draftCount} 个目标来自未保存草稿选区，只按提交的选段文本学习，不代表已保存版本。`
    }
    const entry = activeSpecial.get(workId)
    const activeJob = entry ? clone(entry.job) : null
    const lastJob = activeJob || jobs[0] || null
    return {
      workId, targets: clone(targets), chapters, counts,
      coverage: {
        totalTargets: counts.total, doneTargets: counts.done,
        pendingTargets: pendingTargets.length, failedTargets: failedTargets.length,
        totalChars, coveredChars, coveredRanges, completedQuestionKeys, honestNote,
      },
      honestNote, activeJob, lastJob,
    }
  }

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

  function jobFileStamp(name) {
    const match = /^ajob_([0-9a-z]+)_[0-9a-z]+\.json$/.exec(name)
    if (!match) return null
    const stamp = Number.parseInt(match[1], 36)
    return Number.isFinite(stamp) ? stamp : null
  }

  async function listJobs(workId, limit = 5) {
    let names = []
    try { names = await readdir(jobsDir(workId)) } catch { return [] }
    const max = Math.max(1, Math.min(100, Number(limit) || 5))
    const files = names.filter(name => name.endsWith('.json'))
    const stamps = files.map(jobFileStamp)
    let candidates = files
    if (files.length > max && stamps.every(stamp => stamp !== null)) {
      // Job ids start with the creation time in base36. With many old jobs,
      // read only the newest files instead of parsing every job on each
      // progress poll.
      candidates = files
        .map((name, index) => ({ name, stamp: stamps[index] }))
        .sort((a, b) => b.stamp - a.stamp)
        .slice(0, max)
        .map(item => item.name)
    }
    const jobs = []
    for (const name of candidates) {
      const job = await readJson(join(jobsDir(workId), name), null)
      if (job?.jobId) jobs.push(job)
    }
    jobs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    return jobs.slice(0, max)
  }

  async function readChapterRecord(workId, chapterId) {
    return readJson(recordFile(workId, chapterId), null)
  }

  async function ensureIndex(workId, options = {}) {
    const index = await readJson(indexPath(workId), null)
    const out = index && index.chapters && typeof index.chapters === 'object'
      ? { schemaVersion: 1, chapters: { ...index.chapters }, updatedAt: index.updatedAt || null }
      : { schemaVersion: 1, chapters: {}, updatedAt: null }
    // When the caller already knows which chapters matter (usually from
    // store.getWork) and every one of them is indexed, the directory scan can
    // only discover stale files for deleted chapters; skip it.
    const knownIds = Array.isArray(options.chapterIds) ? options.chapterIds : null
    if (knownIds && !knownIds.some(id => !out.chapters[id])) return out
    let names = []
    try { names = await readdir(join(dirOf(workId), 'chapters')) } catch {}
    let changed = false
    for (const name of names.filter(item => item.endsWith('.json'))) {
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
    const index = await ensureIndex(workId, { chapterIds: [record.chapterId] })
    index.chapters[record.chapterId] = indexEntryFromRecord(record)
    index.updatedAt = nowIso()
    await writeJsonAtomic(indexPath(workId), index)
    return record
  }

  async function markChapterFailure(workId, chapter, error) {
    const index = await ensureIndex(workId, { chapterIds: [chapter.id] })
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

  async function modelCall({ kind = 'analysis', system, prompt, signal, maxTokens, modelOverride }) {
    checkCancelled(signal)
    const route = await models.resolveRoute('analysis', { modelOverride })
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
    const callBase = {
      stage: 'analysis', role: 'primary', provider: route.provider, model: route.model,
      source: route.source, requested: { provider: route.provider, model: route.model, source: route.source },
      hostConfirmed: false, hostActualModel: null,
    }
    const withCall = (error, status = 'failed') => {
      if (!(error instanceof WorkshopError)) return error
      const usage = normalizeUsage(rawUsage)
      error.details = {
        ...(error.details || {}),
        call: {
          ...callBase, status,
          usage, usageKnown: Boolean(usage && Number.isFinite(usage.inputTokens) && Number.isFinite(usage.outputTokens)),
          finishKind: finish?.kind || null, error: errorInfo(error), at: nowIso(),
        },
      }
      return error
    }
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
      if (isCancelledError(error) || signal?.aborted) throw withCall(cancelledError(), 'cancelled')
      const code = String(error?.code || error?.name || 'LLM_ERROR')
      const status = Number.isFinite(error?.status) ? error.status : null
      throw withCall(new WorkshopError('model-call-failed', error instanceof Error ? error.message : String(error), {
        llmCode: code, ...(status !== null ? { status } : {}),
      }))
    }
    checkCancelled(signal)
    if (!finish) throw withCall(new WorkshopError('incomplete-stream', '模型流没有返回结束信号，无法确认本次分析完整。'))
    if (finish.kind === 'error') {
      const failure = finish.failure || finish
      const code = String(failure.code || 'LLM_ERROR')
      throw withCall(new WorkshopError('model-call-failed', failure.message || '模型调用失败。', {
        llmCode: code, ...(Number.isFinite(failure.status) ? { status: failure.status } : {}),
      }))
    }
    if (finish.kind === 'aborted') throw withCall(cancelledError(), 'cancelled')
    if (finish.kind === 'max-tokens') {
      throw withCall(new WorkshopError('output-incomplete', '模型输出达到上限，本次 JSON 可能未写完。', { finishKind: finish.kind }))
    }
    if (finish.kind !== 'stop') throw withCall(new WorkshopError('output-incomplete', `模型未正常结束（${finish.kind ?? 'unknown'}）。`))
    if (!accumulated.trim()) throw withCall(new WorkshopError('empty-output', '模型没有返回文本。'))
    let json
    try {
      json = parseJsonLoose(accumulated)
    } catch (error) {
      const wrapped = error instanceof WorkshopError ? error : new WorkshopError('invalid-json', errorText(error))
      throw withCall(wrapped)
    }
    const usage = normalizeUsage(rawUsage)
    const call = {
      ...callBase, status: 'done', finishKind: finish.kind, usage,
      usageKnown: Boolean(usage && Number.isFinite(usage.inputTokens) && Number.isFinite(usage.outputTokens)),
    }
    return {
      json, text: accumulated, finishKind: finish.kind,
      route: { provider: route.provider, model: route.model, source: route.source },
      usage, call,
    }
  }

  async function modelCallWithRetry({ attempts, meta, jobId = '', system, prompt, signal, maxTokens, modelOverride, parse }) {
    let lastError = null
    let tokens = maxTokens
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const record = {
        index: attempts.length + 1, ...meta, stage: 'analysis',
        role: attempt > 1 ? 'retry' : 'primary', status: 'running',
        requestId: `${jobId || 'analysis'}:${attempts.length + 1}`,
        startedAt: nowIso(), finishedAt: null, attempt, chars: 0, usage: null, usageKnown: false,
        hostConfirmed: false, hostActualModel: null, fallback: false, error: null,
      }
      attempts.push(record)
      try {
        const result = await modelCall({ system, prompt, signal, maxTokens: tokens, modelOverride })
        record.provider = result.route.provider
        record.model = result.route.model
        record.source = result.call?.source || result.route.source || ''
        record.requested = result.call?.requested || { provider: result.route.provider, model: result.route.model, source: record.source }
        record.usage = result.usage || null
        record.usageKnown = result.call?.usageKnown === true
        record.finishKind = result.finishKind || 'stop'
        record.chars = result.text.length
        record.status = 'done'
        record.finishedAt = nowIso()
        const parsed = parse(result)
        return parsed
      } catch (error) {
        record.status = isCancelledError(error) || signal?.aborted ? 'cancelled' : 'failed'
        record.finishedAt = nowIso()
        record.error = errorInfo(error)
        const call = error?.details?.call
        if (call) {
          record.provider = call.provider || record.provider || ''
          record.model = call.model || record.model || ''
          record.source = call.source || record.source || ''
          record.requested = call.requested || (call.provider ? { provider: call.provider, model: call.model, source: call.source || '' } : record.requested)
          record.usage = call.usage || record.usage || null
          record.usageKnown = call.usageKnown === true
          record.finishKind = call.finishKind || null
        }
        delete record.parsed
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
    if (attempt.provider) {
      job.actual = {
        provider: attempt.provider, model: attempt.model, source: attempt.source || '',
        hostConfirmed: false, hostActualModel: null,
      }
    }
    job.usage = aggregateUsage(job.attempts.map(item => item.usage).filter(Boolean)) || job.usage || null
    if (job.attempts.length > 60) job.attempts = job.attempts.slice(-60)
  }

  async function recordUsage(job, specialTarget = null) {
    // A chapter call may retry once (for JSON/output defects). Flush every
    // pending real attempt, not only the final successful one, so failed
    // attempts remain visible and counted without double-counting retries.
    const pending = (job.attempts || []).filter(item => !item.usageRecorded)
    for (const item of pending) {
      await store.appendUsageRecord({
        at: nowIso(), workId: job.workId, chapterId: item.chapterId || specialTarget?.chapterId || null,
        jobId: job.jobId, stage: specialTarget ? 'special-learning' : 'analysis',
        attempt: specialTarget ? (item.index ?? 1) : item.index,
        requestId: specialTarget
          ? `${job.jobId}:${item.requestId || (item.index ?? 1)}`
          : item.requestId || `${job.jobId}:${item.index}`,
        role: item.attempt > 1 ? 'retry' : 'primary',
        provider: item.provider || '', model: item.model || '',
        source: item.source || '', requested: item.requested || undefined,
        hostConfirmed: false, hostActualModel: null, usageKnown: item.usageKnown === true,
        fallback: false, error: item.error || null,
        status: item.status === 'done' ? 'done' : item.status === 'cancelled' ? 'cancelled' : 'failed',
        finishKind: item.finishKind || 'stop', usage: item.usage || null,
      }).catch(() => {})
      item.usageRecorded = true
    }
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
          attempts: job.attempts, meta: { chapterId, segmentId: segment.id }, jobId: job.jobId,
          modelOverride: job.modelOverride, system, prompt, signal, maxTokens: SEGMENT_MAX_TOKENS,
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
        await recordUsage(job)
        await saveRecord(job.workId, record)
        job.completedSegments = (job.completedSegments || 0) + 1
        await persistJob(job)
      } catch (error) {
        const attempt = job.attempts[job.attempts.length - 1]
        if (attempt) {
          addJobCall(job, attempt)
          await recordUsage(job)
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
    const index = await ensureIndex(workId, { chapterIds: chapters.map(ch => ch.id) })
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
        attempts: job.attempts, meta: { chapterId: null, segmentId: `volume:${volume.order}` }, jobId: job.jobId,
        modelOverride: job.modelOverride, system, prompt,
        signal, maxTokens: SUMMARY_MAX_TOKENS,
        parse: call => call.json,
      })
      addJobCall(job, job.attempts[job.attempts.length - 1])
      await recordUsage(job)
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
        attempts: job.attempts, meta: { chapterId: null, segmentId: 'book' }, jobId: job.jobId,
        modelOverride: job.modelOverride, system, prompt,
        signal, maxTokens: 12000, parse: call => call.json,
      })
      addJobCall(job, job.attempts[job.attempts.length - 1])
      await recordUsage(job)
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

  async function resolveTargets(workId, input, chapters) {
    const index = await ensureIndex(workId, { chapterIds: chapters.map(ch => ch.id) })
    const scope = input.scope || (input.chapterIds?.length ? 'selected' : 'missing')
    if (scope === 'summary') return { scope, targets: [] }
    if (scope === 'all') return { scope, targets: chapters.map(ch => ({ chapterId: ch.id, force: true })) }
    if (scope === 'selected' || (scope === 'missing' && input.chapterIds !== undefined)) {
      const ids = Array.isArray(input.chapterIds) ? [...new Set(input.chapterIds.filter(id => typeof id === 'string'))] : []
      if (ids.length === 0) throw new WorkshopError('invalid-input', '指定拆书范围时 chapterIds 不能为空。')
      for (const id of ids) if (!chapters.some(ch => ch.id === id)) throw new WorkshopError('chapter-not-found', `找不到章节：${id}`)
      const targets = ids.filter(id => scope === 'selected' || index.chapters[id]?.status !== 'done')
      if (!targets.length) throw new WorkshopError('nothing-to-analyze', '指定章节均已完成，无需续做。')
      return { scope, targets: targets.map(chapterId => ({ chapterId, force: scope === 'selected' })) }
    }
    if (scope !== 'missing') throw new WorkshopError('invalid-input', 'scope 只能是 missing / all / selected / summary。')
    return { scope, targets: chapters.filter(ch => index.chapters[ch.id]?.status !== 'done').map(ch => ({ chapterId: ch.id, force: false })) }
  }

  async function start(input = {}) {
    const workId = String(input.workId || '')
    const { chapters } = await store.getWork(workId)
    if (active.has(workId)) {
      const busyId = active.get(workId).job.jobId
      throw new WorkshopError('work-busy', `这部作品正在分析中（${busyId}）。请等待完成、停止，或稍后重试。`, { jobId: busyId })
    }
    const { scope, targets } = await resolveTargets(workId, input, chapters)
    const includeSummary = input.includeSummary !== false
    if (targets.length === 0 && scope !== 'summary') {
      const index = includeSummary ? await ensureIndex(workId, { chapterIds: chapters.map(ch => ch.id) }) : null
      const hasDone = Boolean(index) && Object.values(index.chapters).some(entry => entry.status === 'done')
      // Missing scope with nothing missing: just re-summarize.
      if (!hasDone) {
        throw new WorkshopError('nothing-to-analyze', '没有需要分析的缺失章节。可用 scope=all 重分析全部，或 scope=selected 重分析选定章。')
      }
    }
    const job = {
      schemaVersion: 1, jobId: `ajob_${Date.now().toString(36)}_${randomShortId(3)}`, workId, kind: 'analysis',
      scope, targets, includeSummary, status: 'queued', stage: 'queued',
      ...(normalizeModelOverride(input.modelOverride ?? input.override) ? { modelOverride: normalizeModelOverride(input.modelOverride ?? input.override) } : {}),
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
    // Another request may have started while we were reading the index.
    if (active.has(workId)) throw new WorkshopError('work-busy', '这部作品已有拆书任务，请查进度。')
    active.set(workId, entry)
    try {
      await ensureDir(jobsDir(workId))
      await persistJob(job)
    } catch (error) {
      if (active.get(workId) === entry) active.delete(workId)
      throw error
    }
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
          await recordUsage(job)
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
      await recordUsage(job)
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

  async function getProgress(workId, preloaded = {}) {
    const opened = preloaded.opened || await store.getWork(workId)
    const chapters = opened.chapters
    const index = await ensureIndex(workId, { chapterIds: chapters.map(ch => ch.id) })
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
    const summaryBase = Object.prototype.hasOwnProperty.call(preloaded, 'summaryBase')
      ? preloaded.summaryBase
      : await readSummaryBase(workId)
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
    const summaryBase = await readSummaryBase(workId)
    const progress = await getProgress(workId, { summaryBase })
    const summary = summaryBase ? applyRevisions(summaryBase, await readRevisions(workId)) : null
    const deepReads = options.includeDeepReads === false ? [] : await listDeepReads(workId)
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
    let candidateBlocks = null
    let topicTextsById = null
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
      const index = await ensureIndex(workId, { chapterIds: chapters.map(ch => ch.id) })
      const scored = []
      // Keep the raw chapter texts read for scoring so evidence verification
      // below does not read the whole book a second time.
      topicTextsById = new Map()
      for (const ch of chapters) {
        let rawSource = ''
        try {
          if (ch.original) rawSource = (await store.readChapterText(workId, ch.id, { versionId: 'original' })).text
          else rawSource = (await store.readChapterText(workId, ch.id)).text || ''
        } catch { rawSource = '' }
        topicTextsById.set(ch.id, rawSource)
        const chapterSource = normalizeText(rawSource)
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
      candidateBlocks = blocks
    }
    const summaryBrief = summary
      ? [
          summary.overview ? Object.entries(summary.overview).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('；') : '',
          summary.style ? `文风：叙述视角 ${summary.style.narrativeView || ''}；节奏 ${summary.style.pacing || ''}；对白 ${summary.style.dialogue || ''}` : '',
        ].filter(Boolean).join('\n')
      : ''
    const { system, prompt } = buildDeepReadPrompt({
      work, topic, chapter, segments,
      candidates: (candidateBlocks || []).map(block => ({ block })),
      summaryBrief, chapterText: chapterText.slice(0, 12000),
    })
    const attempts = []
    const parsed = await modelCallWithRetry({
      attempts, meta: { chapterId: chapterId || null, segmentId: segmentId || null }, system, prompt,
      modelOverride: normalizeModelOverride(input.modelOverride), signal: input.signal, maxTokens: DEEP_READ_MAX_TOKENS, parse: call => call.json,
    })
    const attempt = attempts[attempts.length - 1]
    await store.appendUsageRecord({
      at: nowIso(), workId, chapterId: chapterId || null, jobId: null, stage: 'deep-read', attempt: 1,
      requestId: `${workId}:deep-read:${Date.now().toString(36)}:${randomShortId(3)}`,
      role: 'primary', provider: attempt?.provider || '', model: attempt?.model || '',
      source: attempt?.source || '', requested: attempt?.requested || undefined,
      hostConfirmed: false, hostActualModel: null, usageKnown: attempt?.usageKnown === true,
      status: 'done', finishKind: 'stop', usage: attempt?.usage || null,
    }).catch(() => {})
    const source = parsed && typeof parsed === 'object' ? parsed : {}
    // Build allowed text lookup for evidence verification.
    const allowedChapterIds = chapterId ? [chapterId] : (candidateBlocks ? chapters.map(ch => ch.id) : [])
    const textsById = new Map()
    for (const id of new Set(allowedChapterIds)) {
      if (id === chapterId) { textsById.set(id, chapterFullText || chapterText); continue }
      if (topicTextsById?.has(id)) { textsById.set(id, topicTextsById.get(id)); continue }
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
    const summaryBase = await readSummaryBase(workId)
    const summary = summaryBase ? applyRevisions(summaryBase, await readRevisions(workId)) : null
    const opened = await store.getWork(workId)
    const progress = await getProgress(workId, { opened, summaryBase })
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
    const chapters = opened.chapters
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

  // ----- special learning: queue, run, resume, cancel, view -----

  async function queueSpecialLearning(input = {}) {
    const workId = String(input.workId || '').trim()
    if (!workId) throw new WorkshopError('invalid-input', '专项学习需要 workId。')
    const opened = await store.getWork(workId)
    const { work, chapters } = opened
    const chapterId = typeof input.chapterId === 'string' ? input.chapterId.trim() : ''
    if (!chapterId) throw new WorkshopError('invalid-input', '专项学习需要 chapterId（章节）。')
    const chapter = chapters.find(ch => ch.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const question = normalizeLearningQuestion(input.question)
    if (!question) throw new WorkshopError('invalid-input', '专项学习需要非空的 question（学习问题）。')
    const dimension = normalizeLearningDimension(input.dimension)
    const draft = input.draft === true || input.source === 'draft' || input.dirty === true
    const locator = normalizeLearningLocator(input.locator)
    const offsetStart = Number(input.locatorStart)
    const offsetEnd = Number(input.locatorEnd)
    const hasOffsets = Number.isInteger(offsetStart) && Number.isInteger(offsetEnd)
      && offsetStart >= 0 && offsetEnd > offsetStart
    let versionId = null
    let versionLabel = ''
    let source = ''
    let rangeStart = null
    let rangeEnd = null
    let fullRangeText = ''
    let selectionText = ''
    if (draft) {
      const rawSelection = normalizeText(input.selectionText ?? '')
      if (!rawSelection.trim()) {
        throw new WorkshopError('invalid-input', '未保存草稿选区缺少文本（selectionText 为空），无法加入专项学习。')
      }
      selectionText = rawSelection
      fullRangeText = rawSelection
      source = 'draft'
      versionId = null
      versionLabel = text(input.versionLabel, 80) || '未保存草稿'
      if (locator) {
        rangeStart = Math.min(locator.anchor, locator.head)
        rangeEnd = Math.max(locator.anchor, locator.head)
      } else if (hasOffsets) {
        rangeStart = offsetStart
        rangeEnd = offsetStart + rawSelection.length
      }
    } else {
      const wantedVersion = input.versionId === undefined || input.versionId === null ? '' : String(input.versionId).trim()
      const wantOriginal = input.source === 'original' || wantedVersion === 'original'
      let read
      if (wantOriginal) read = await store.readChapterText(workId, chapterId, { versionId: 'original' })
      else if (wantedVersion) read = await store.readChapterText(workId, chapterId, { versionId: wantedVersion })
      else read = await store.readChapterText(workId, chapterId)
      const fullText = normalizeText(read.text || '')
      if (!fullText.trim()) throw new WorkshopError('no-chapter-text', '所选章节/版本没有可学习的正文。')
      source = read.source === 'original' ? 'original' : 'version'
      versionId = source === 'original' ? 'original' : (read.versionId || wantedVersion)
      versionLabel = text(input.versionLabel, 80)
        || (source === 'original' ? '原文' : text(read.version?.note || read.version?.kind, 80) || versionId)
      const selectionProvided = Object.prototype.hasOwnProperty.call(input, 'selectionText')
        && input.selectionText !== undefined && input.selectionText !== null
      const selText = normalizeText(input.selectionText ?? '')
      if (selectionProvided && !selText.trim()) {
        throw new WorkshopError('invalid-input', 'selectionText 为空；已保存正文请指定有效的选段、片段或偏移。')
      }
      if (selText.trim()) {
        const found = locateQuote(fullText, selText)
        if (found) {
          rangeStart = found.start
          rangeEnd = found.end
          fullRangeText = fullText.slice(found.start, found.end)
        } else if (hasOffsets && offsetEnd <= fullText.length
          && normalizeQuoteText(fullText.slice(offsetStart, offsetEnd)) === normalizeQuoteText(selText)) {
          rangeStart = offsetStart
          rangeEnd = offsetEnd
          fullRangeText = fullText.slice(offsetStart, offsetEnd)
        } else {
          throw new WorkshopError('selection-not-found', '选段文本在该版本中找不到，可能所选版本或正文已变化；请重新选择后再交给学徒。')
        }
      } else if (hasOffsets) {
        if (offsetEnd > fullText.length) throw new WorkshopError('invalid-input', '选区偏移超出所选版本正文长度。')
        rangeStart = offsetStart
        rangeEnd = offsetEnd
        fullRangeText = fullText.slice(offsetStart, offsetEnd)
      } else {
        const segId = typeof input.segmentId === 'string' ? input.segmentId.trim() : ''
        if (segId) {
          const segments = segmentChapterText(fullText)
          const seg = segments.find(item => item.id === segId)
          if (!seg) throw new WorkshopError('segment-not-found', `本章没有片段：${segId}。可用：${segments.map(s => s.id).join('、')}。`)
          rangeStart = seg.start
          rangeEnd = seg.end
          fullRangeText = fullText.slice(seg.start, seg.end)
        } else {
          rangeStart = 0
          rangeEnd = fullText.length
          fullRangeText = fullText
        }
      }
      if (!fullRangeText.trim()) throw new WorkshopError('no-chapter-text', '所选范围没有可学习的文字。')
    }
    const segmentId = typeof input.segmentId === 'string' && input.segmentId.trim()
      ? input.segmentId.trim().slice(0, 20) : null
    const targetQuote = fullRangeText.slice(0, SPECIAL_MAX_CHARS)
    const truncated = targetQuote.length < fullRangeText.length
    const textStart = rangeStart ?? (draft ? null : 0)
    const queueCoverage = {
      chars: targetQuote.length,
      start: textStart,
      end: textStart !== null ? textStart + targetQuote.length : null,
      complete: false,
      note: truncated
        ? `选段共 ${fullRangeText.length} 字，超过单次专项学习上限 ${SPECIAL_MAX_CHARS} 字；只定位到前 ${targetQuote.length} 字，其余部分未学。`
        : '已定位文本范围，尚未分析。',
      analyzedAt: null,
    }
    const identity = draft
      ? [workId, chapterId, 'draft', locator ? `${locator.anchor}:${locator.head}` : '',
        rangeStart ?? '', rangeEnd ?? '', sha1(selectionText), question, dimension].join('|')
      : [workId, chapterId, 'saved', source, versionId, rangeStart, rangeEnd, question, dimension].join('|')
    const id = `slt_${sha1(identity).slice(0, 16)}`
    return specialLocks.run(workId, async () => {
      const doc = await readSpecialDoc(workId)
      const existing = doc.targets.find(target => target.id === id)
      if (existing) {
        if (['failed', 'paused'].includes(existing.status)) {
          existing.status = 'pending'
          existing.error = null
          existing.jobId = null
          existing.updatedAt = nowIso()
          await writeSpecialDoc(workId, doc)
        }
        const jobs = await listSpecialLearningJobs(workId, 8)
        return {
          workId, target: clone(existing), created: false, duplicate: true,
          learning: buildSpecialLearningView(workId, opened, doc, jobs),
        }
      }
      const now = nowIso()
      const target = {
        id, workId, question, dimension, chapterId, chapterTitle: chapter.title || chapterId,
        versionId, versionLabel, source, draft, segmentId, locator: locator || null,
        quote: targetQuote, truncated,
        ...(draft ? { selectionText } : {}),
        status: 'pending', jobId: null, error: null, items: [], summary: '',
        coverage: queueCoverage, createdAt: now, updatedAt: now,
      }
      doc.targets.push(target)
      await writeSpecialDoc(workId, doc)
      const jobs = await listSpecialLearningJobs(workId, 8)
      return {
        workId, target: clone(target), created: true, duplicate: false,
        learning: buildSpecialLearningView(workId, opened, doc, jobs),
      }
    })
  }

  async function startSpecialLearning(input = {}) {
    const workId = String(input.workId || '').trim()
    if (!workId) throw new WorkshopError('invalid-input', '专项学习需要 workId。')
    await store.getWork(workId)
    if (activeSpecial.has(workId)) {
      const busyId = activeSpecial.get(workId).job.jobId
      throw new WorkshopError('work-busy', `这部作品已有专项学习在进行（${busyId}）。请等待完成、暂停，或稍后再试。`, { jobId: busyId })
    }
    const force = input.force === true
    let selectedIds = null
    if (input.targetIds !== undefined && input.targetIds !== null) {
      if (!Array.isArray(input.targetIds)) throw new WorkshopError('invalid-input', 'targetIds 必须是数组。')
      selectedIds = [...new Set(input.targetIds.filter(id => typeof id === 'string' && id.trim()).map(id => id.trim()))]
      if (selectedIds.length === 0) throw new WorkshopError('invalid-input', 'targetIds 不能为空。')
    }
    let snapshot = null
    await specialLocks.run(workId, async () => {
      const doc = await readSpecialDoc(workId)
      if (doc.targets.length === 0) {
        throw new WorkshopError('nothing-to-learn', '还没有专项学习目标；请先把选段交给学徒（只排队，不调用模型）。')
      }
      if (selectedIds) {
        const missing = selectedIds.filter(id => !doc.targets.some(target => target.id === id))
        if (missing.length > 0) throw new WorkshopError('target-not-found', `找不到专项学习目标：${missing.join('、')}`)
      }
      const scope = selectedIds ? doc.targets.filter(target => selectedIds.includes(target.id)) : doc.targets
      const candidates = force
        ? scope
        : scope.filter(target => ['pending', 'paused', 'failed', 'running'].includes(target.status))
      if (candidates.length === 0) {
        throw new WorkshopError('nothing-to-learn', '没有待学、暂停或失败的专项目标；已完成且同范围、问题、维度、版本的目标会默认跳过（重学请传 force:true）。')
      }
      const now = nowIso()
      const jobId = `sjob_${Date.now().toString(36)}_${randomShortId(3)}`
      for (const target of candidates) {
        target.status = 'pending'
        target.error = null
        target.jobId = jobId
        target.updatedAt = now
        if (force) {
          target.items = []
          target.summary = ''
          if (target.coverage && typeof target.coverage === 'object') {
            target.coverage = {
              ...target.coverage,
              complete: false,
              analyzedAt: null,
              note: target.truncated
                ? `选段超过单次专项学习上限 ${SPECIAL_MAX_CHARS} 字；重新学习也只覆盖前 ${target.quote?.length || target.coverage.chars || SPECIAL_MAX_CHARS} 字，其余部分未学。`
                : '已重新排队，尚未分析。',
            }
          }
        }
      }
      await writeSpecialDoc(workId, doc)
      const job = {
        schemaVersion: 1, jobId, workId, kind: 'special-learning', scope: 'special',
        ...(normalizeModelOverride(input.modelOverride ?? input.override) ? { modelOverride: normalizeModelOverride(input.modelOverride ?? input.override) } : {}),
        targetIds: candidates.map(target => target.id),
        completedTargets: [], failedTargets: [], totalTargets: candidates.length,
        status: 'queued', stage: 'queued', attempts: [], calls: 0, actual: null, usage: null, error: null,
        createdAt: now, startedAt: null, finishedAt: null, updatedAt: now,
      }
      await persistSpecialJob(job)
      const controller = new AbortController()
      const entry = { job, controller, done: null, signal: controller.signal }
      activeSpecial.set(workId, entry)
      snapshot = clone(job)
      entry.done = runSpecialJob(entry).catch(async error => {
        const aborted = controller.signal.aborted || isCancelledError(error)
        await specialLocks.run(workId, async () => {
          const currentDoc = await readSpecialDoc(workId)
          let changed = false
          for (const target of currentDoc.targets) {
            if (target.jobId === job.jobId && ['pending', 'running'].includes(target.status)) {
              target.status = aborted ? 'paused' : 'failed'
              target.error = aborted ? null : errorInfo(error)
              target.updatedAt = nowIso()
              changed = true
            }
          }
          if (changed) await writeSpecialDoc(workId, currentDoc)
          job.status = aborted ? 'paused' : 'failed'
          job.stage = job.status
          job.error = aborted ? null : errorInfo(error)
          job.finishedAt = nowIso()
          await persistSpecialJob(job).catch(() => {})
        })
        return job
      }).finally(() => {
        if (activeSpecial.get(workId) === entry) activeSpecial.delete(workId)
      })
    })
    return snapshot
  }

  async function runSpecialJob(entry) {
    const { job, controller } = entry
    const signal = controller.signal
    try {
      const opened = await store.getWork(job.workId)
      const chapterById = new Map((opened.chapters || []).map(ch => [ch.id, ch]))
      job.status = 'running'
      job.startedAt = nowIso()
      job.stage = 'special-learning'
      await persistSpecialJob(job)
      for (let index = 0; index < job.targetIds.length; index += 1) {
        if (signal.aborted) throw cancelledError()
        const targetId = job.targetIds[index]
        let target = null
        await specialLocks.run(job.workId, async () => {
          const doc = await readSpecialDoc(job.workId)
          target = doc.targets.find(item => item.id === targetId) || null
          if (!target) return
          target.status = 'running'
          target.jobId = job.jobId
          target.error = null
          target.updatedAt = nowIso()
          await writeSpecialDoc(job.workId, doc)
        })
        if (!target) {
          if (!job.failedTargets.includes(targetId)) job.failedTargets.push(targetId)
          job.error = { code: 'target-not-found', message: `专项学习目标 ${targetId} 已不存在。` }
          await persistSpecialJob(job)
          continue
        }
        const chapter = chapterById.get(target.chapterId) || { id: target.chapterId, title: target.chapterTitle || target.chapterId }
        const targetText = (target.draft ? (target.selectionText || target.quote || '') : (target.quote || '')).slice(0, SPECIAL_MAX_CHARS)
        job.stage = `learning:${index + 1}/${job.targetIds.length}`
        await persistSpecialJob(job)
        const attemptCountBefore = job.attempts.length
        try {
          if (!targetText.trim()) throw new WorkshopError('no-chapter-text', '目标选段文本为空，无法学习。')
          const { system, prompt } = buildSpecialLearningPrompt({ work: opened.work, chapter, target, targetText })
          const parsed = await modelCallWithRetry({
            attempts: job.attempts,
            meta: { chapterId: target.chapterId, segmentId: target.segmentId || null, targetId: target.id },
            jobId: job.jobId, modelOverride: job.modelOverride,
            system, prompt, signal, maxTokens: SPECIAL_LEARNING_MAX_TOKENS, parse: call => call.json,
          })
          const attempt = job.attempts[job.attempts.length - 1]
          if (attempt) {
            addJobCall(job, attempt)
            await recordUsage(job, target)
          }
          const normalized = normalizeSpecialLearningResult(parsed, { target, targetText })
          const analyzedAt = nowIso()
          await specialLocks.run(job.workId, async () => {
            const currentDoc = await readSpecialDoc(job.workId)
            const current = currentDoc.targets.find(item => item.id === targetId)
            if (current) {
              current.status = 'done'
              current.error = null
              current.jobId = job.jobId
              current.items = normalized.items
              current.summary = normalized.summary
              const start = current.coverage?.start ?? (current.draft ? null : 0)
              current.coverage = {
                chars: targetText.length,
                start,
                end: start !== null && start !== undefined ? start + targetText.length : null,
                complete: current.truncated !== true,
                note: current.truncated === true
                  ? `选段超过单次上限 ${SPECIAL_MAX_CHARS} 字，本次只覆盖前 ${targetText.length} 字，其余未学（分析未覆盖完整选区）。`
                  : (current.draft
                    ? '已按提交的未保存草稿选段文本分析一次；未保存为正式版本，也不代表已核对编辑器最新草稿。'
                    : '已按所选版本与范围分析一次。'),
                analyzedAt,
              }
              current.updatedAt = analyzedAt
            }
            await writeSpecialDoc(job.workId, currentDoc)
            if (!job.completedTargets.includes(targetId)) job.completedTargets.push(targetId)
            job.failedTargets = job.failedTargets.filter(id => id !== targetId)
            job.stage = `learning:${index + 1}/${job.targetIds.length}`
            await persistSpecialJob(job)
          })
        } catch (error) {
          if (isCancelledError(error) || signal.aborted) {
            if (job.attempts.length > attemptCountBefore) {
              const cancelledAttempt = job.attempts[job.attempts.length - 1]
              if (cancelledAttempt) await recordUsage(job, target)
            }
            throw cancelledError()
          }
          if (job.attempts.length > attemptCountBefore) {
            const lastAttempt = job.attempts[job.attempts.length - 1]
            if (lastAttempt) {
              addJobCall(job, lastAttempt)
              await recordUsage(job, target)
            }
          }
          const failure = errorInfo(error)
          await specialLocks.run(job.workId, async () => {
            const currentDoc = await readSpecialDoc(job.workId)
            const current = currentDoc.targets.find(item => item.id === targetId)
            if (current) {
              current.status = 'failed'
              current.error = failure
              current.jobId = job.jobId
              current.updatedAt = nowIso()
            }
            await writeSpecialDoc(job.workId, currentDoc)
            if (!job.failedTargets.includes(targetId)) job.failedTargets.push(targetId)
            job.completedTargets = job.completedTargets.filter(id => id !== targetId)
            job.error = failure
            await persistSpecialJob(job)
          })
        }
      }
      if (job.failedTargets.length > 0) {
        const ok = job.completedTargets.length
        job.status = 'failed'
        job.stage = 'failed'
        const detail = job.error?.message ? `最近一次错误：${job.error.message}` : ''
        job.error = ok > 0
          ? {
              code: 'some-targets-failed',
              message: `${job.failedTargets.length} 个目标学习失败；已完成 ${ok} 个结果已保留，可续学未完成目标。${detail}`,
            }
          : {
              code: 'all-targets-failed',
              message: detail ? `本次没有成功完成的目标；${detail}` : '本次没有成功完成的目标；失败详情见各目标。',
              ...(job.error?.code ? { targetErrorCode: job.error.code } : {}),
            }
      } else {
        job.status = 'done'
        job.stage = 'done'
        job.error = null
      }
      job.finishedAt = nowIso()
      await persistSpecialJob(job)
      return job
    } catch (error) {
      const paused = controller.signal.aborted || isCancelledError(error)
      await specialLocks.run(job.workId, async () => {
        const currentDoc = await readSpecialDoc(job.workId)
        let changed = false
        for (const target of currentDoc.targets) {
          if (target.jobId === job.jobId && ['pending', 'running'].includes(target.status)) {
            target.status = paused ? 'paused' : 'failed'
            target.error = paused ? null : errorInfo(error)
            target.updatedAt = nowIso()
            changed = true
          }
        }
        if (changed) await writeSpecialDoc(job.workId, currentDoc)
        job.status = paused ? 'paused' : 'failed'
        job.stage = job.status
        job.error = paused ? null : errorInfo(error)
        job.finishedAt = nowIso()
        await persistSpecialJob(job).catch(() => {})
      })
      return job
    }
  }

  async function cancelSpecialLearning(workId, jobId) {
    const id = typeof jobId === 'string' ? jobId.trim() : ''
    const entry = activeSpecial.get(workId)
    if (entry && (!id || entry.job.jobId === id)) {
      entry.controller.abort()
      try { await entry.done } catch {}
      return clone(entry.job)
    }
    if (!id) return null
    let job
    try { job = await readSpecialJob(workId, id) } catch { return null }
    if (!['queued', 'running'].includes(job.status)) return clone(job)
    return specialLocks.run(workId, async () => {
      const current = await readJson(join(specialJobsDir(workId), `${id}.json`), null)
      if (!current) return null
      if (!['queued', 'running'].includes(current.status)) return clone(current)
      const doc = await readSpecialDoc(workId)
      let changed = false
      for (const target of doc.targets) {
        if (target.jobId === id && ['pending', 'running'].includes(target.status)) {
          target.status = 'paused'
          target.error = null
          target.updatedAt = nowIso()
          changed = true
        }
      }
      if (changed) await writeSpecialDoc(workId, doc)
      current.status = 'paused'
      current.stage = 'paused'
      current.error = null
      current.finishedAt = nowIso()
      await persistSpecialJob(current)
      return clone(current)
    })
  }

  async function getSpecialLearning(workId) {
    const opened = await store.getWork(workId)
    // If an active job finishes between reading targets and reading the active
    // map, the view could pair old target statuses with activeJob:null. Re-read
    // once so pollers get a consistent snapshot instead of a one-poll flicker.
    let view = null
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const hadActive = activeSpecial.has(workId)
      const doc = await readSpecialDoc(workId)
      const jobs = await listSpecialLearningJobs(workId, 8)
      view = buildSpecialLearningView(workId, opened, doc, jobs)
      if (Boolean(view.activeJob) === hadActive || attempt === 1) return view
    }
    return view
  }

  async function dispose() {
    for (const [workId, entry] of active.entries()) {
      entry.controller.abort()
      try { await entry.done } catch {}
      active.delete(workId)
    }
    for (const [workId, entry] of [...activeSpecial.entries()]) {
      entry.controller.abort()
      try { await entry.done } catch {}
      try {
        await specialLocks.run(workId, async () => {
          const persisted = await readJson(join(specialJobsDir(workId), `${entry.job.jobId}.json`), null)
          if (persisted && ['queued', 'running'].includes(persisted.status)) {
            const doc = await readSpecialDoc(workId)
            let changed = false
            for (const target of doc.targets) {
              if (target.jobId === persisted.jobId && ['pending', 'running'].includes(target.status)) {
                target.status = 'paused'
                target.error = null
                target.updatedAt = nowIso()
                changed = true
              }
            }
            if (changed) await writeSpecialDoc(workId, doc)
            persisted.status = 'paused'
            persisted.stage = 'paused'
            persisted.error = null
            persisted.finishedAt = nowIso()
            await persistSpecialJob(persisted)
          }
        })
      } catch {}
      activeSpecial.delete(workId)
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
      // Special learning jobs live under analysis/special/jobs and are paused
      // (not failed) so completed targets stay done and the rest can resume.
      let specialJobs = []
      try { specialJobs = await listSpecialLearningJobs(entry.name, 50) } catch { specialJobs = [] }
      let specialDocChanged = false
      let specialDoc = null
      const ensureSpecialDoc = async () => {
        if (!specialDoc) specialDoc = await readSpecialDoc(entry.name)
        return specialDoc
      }
      for (const job of specialJobs) {
        if (job.status !== 'queued' && job.status !== 'running') continue
        const doc = await ensureSpecialDoc()
        for (const target of doc.targets) {
          if (target.jobId === job.jobId && ['pending', 'running'].includes(target.status)) {
            target.status = 'paused'
            target.error = null
            target.updatedAt = nowIso()
            specialDocChanged = true
          }
        }
        job.status = 'paused'
        job.stage = 'paused'
        job.finishedAt = nowIso()
        job.error = {
          code: 'interrupted',
          message: '插件重启或重载，专项学习被中断；已完成的目标结果保留，可用 startSpecialLearning 续学未完成目标（或任务中心“续学未完成”）。',
        }
        await persistSpecialJob(job)
        recovered += 1
      }
      if (specialDoc) {
        for (const target of specialDoc.targets) {
          if (target.status === 'running') {
            target.status = 'paused'
            target.error = null
            target.updatedAt = nowIso()
            specialDocChanged = true
          }
        }
        if (specialDocChanged) await writeSpecialDoc(entry.name, specialDoc)
      }
    }
    return recovered
  }

  return {
    start, getJob, listJobs, cancel, cancelActive, waitFor, getProgress, getArchive, updateArchive,
    deepRead, searchArchive, getEffectiveSummary, readChapterRecord, ensureIndex, dispose, listDeepReads, recoverInterrupted,
    queueSpecialLearning, startSpecialLearning, cancelSpecialLearning, getSpecialLearning, listSpecialLearningJobs,
    _internals: { segmentChapterText, locateQuote, normalizeSegmentResult, mergeSegments, applyRevisions, parseJsonLoose },
  }
}
