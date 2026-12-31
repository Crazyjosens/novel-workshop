import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { WorkshopError } from './errors.js'
import {
  KeyedMutex, cleanOptionalText, cleanTechniqueIds, clampInteger, ensureDir, normalizeText, nowIso,
  randomShortId, readJson, writeJsonAtomic,
} from './util.js'

/**
 * 阶段 03：统一创作蓝图。
 *
 * canonical（blueprint.json）只保存作者已确认/在侧栏直接保存的正式资料；
 * proposals.json 保存待讨论的提议，接受前绝不改动 canonical。章纲批准记录
 * 和试写版本也归属于同一份作品蓝图，供原生对话、右侧面板和写作上下文共用。
 */

const CHAPTER_ID_RE = /^ch_\d{3,}$/
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

const POSITIONING_FIELDS = Object.freeze({
  genre: 300,
  targetReaders: 600,
  tone: 600,
  themes: 3000,
  readerExperience: 4000,
  protagonistPursuit: 4000,
  coreConflict: 4000,
  endingTendency: 4000,
  logline: 3000,
  notes: 8000,
})

const WORLD_FIELDS = Object.freeze({
  setting: 8000,
  rules: 8000,
  locations: 6000,
  factions: 6000,
  abilities: 6000,
  items: 6000,
  history: 6000,
  notes: 6000,
})
const WORLD_CUSTOM_FIELDS = Object.freeze({ title: 80, content: 6000 })

const OUTLINE_STRINGS = Object.freeze({
  logline: 3000,
  mainline: 10000,
  ending: 6000,
  notes: 8000,
})
const OUTLINE_INTEGERS = Object.freeze({
  plannedChapters: 100000,
  remainingChapters: 100000,
})

const CHARACTER_FIELDS = Object.freeze({
  name: 120,
  aliases: 40,
  role: 200,
  identity: 1500,
  desire: 3000,
  need: 3000,
  fear: 2000,
  flaw: 2000,
  arc: 4000,
  voice: 3000,
  secrets: 3000,
  relationships: 4000,
  notes: 4000,
})
const CHARACTER_ALIAS_LIMIT = 24
const CHARACTER_TEXT_FIELDS = Object.freeze(
  Object.fromEntries(Object.entries(CHARACTER_FIELDS).filter(([key]) => key !== 'aliases')),
)

const VOLUME_FIELDS = Object.freeze({
  title: 200,
  summary: 8000,
  conflict: 4000,
  arc: 4000,
  ending: 4000,
})
const VOLUME_INTEGERS = Object.freeze({ order: 1000, startChapter: 100000, endChapter: 100000 })

const CHAPTER_STRINGS = Object.freeze({
  title: 200,
  summary: 4000,
  goal: 2000,
  action: 5000,
  motivation: 4000,
  conflict: 4000,
  causality: 5000,
  relationships: 4000,
  readerKnown: 4000,
  deferredReveal: 4000,
  continuity: 4000,
  constraints: 4000,
  notes: 4000,
})
const CHAPTER_SUBSTANTIVE = ['summary', 'action', 'motivation', 'conflict', 'causality', 'readerKnown', 'deferredReveal', 'continuity']
// Author-saved, per-chapter scene hints. Kept separate from chapterOutlines
// (and from the proposals/changes flow) so editing a hint never revokes an
// outline approval or rewrites chapter goals, text versions or memory.
const SCENE_HINT_FIELDS = Object.freeze({
  action: 1500,
  resistance: 1500,
  consequence: 1500,
})

const DISCUSSION_OPTION_LIMIT = 6
const DISCUSSION_TEXT_LIMIT = 20000
const DISCUSSION_CONCLUSION_LIMIT = 6000
const DISCUSSION_DESTINATIONS = Object.freeze(['note', 'chapter-outline', 'requirement', 'character-change'])
const DISCUSSION_DESTINATION_LABELS = Object.freeze({
  note: '便笺',
  'chapter-outline': '章纲草案',
  requirement: '本次要求',
  'character-change': '人物变更',
})
const DISCUSSION_CHARACTER_FIELDS = Object.freeze([
  'arc', 'desire', 'need', 'fear', 'flaw', 'voice', 'secrets', 'relationships', 'notes', 'identity', 'role',
])
const DIRECTION_MARKER_RE = /^(?:【|\[|（|\()?\s*(方案|方向|选项|路径)\s*([甲乙丙丁戊己庚辛壬癸A-Za-z0-9一二三四五六七八九十]{1,3})/

function invalid(message, details) {
  return new WorkshopError('invalid-input', message, details)
}

function text(value, label, max) {
  try {
    return cleanOptionalText(value, label, max)
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : String(error))
  }
}

function nonEmpty(value, label, max) {
  const result = text(value, label, max)
  if (!result) throw invalid(`${label}不能为空。`)
  return result
}

function asObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid(`${label} 必须是对象。`)
  return value
}

function checkKeys(source, allowed, label) {
  const unknown = Object.keys(source).filter(key => !allowed.includes(key))
  if (unknown.length > 0) throw invalid(`${label} 包含未知字段：${unknown.join('、')}。`, { unknown })
}

function emptyStrings(spec) {
  return Object.fromEntries(Object.keys(spec).map(key => [key, '']))
}

function sanitizeStringFields(source, spec, label, { requireAll = false } = {}) {
  const object = asObject(source, label)
  checkKeys(object, Object.keys(spec), label)
  const out = {}
  for (const [key, max] of Object.entries(spec)) {
    if (!Object.prototype.hasOwnProperty.call(object, key)) {
      if (requireAll) out[key] = ''
      continue
    }
    out[key] = text(object[key] === null ? '' : object[key], `${label}.${key}`, max)
  }
  return out
}

function sanitizeInteger(value, label, max) {
  if (value === null || value === undefined || value === '') return 0
  const number = Number(value)
  if (!Number.isFinite(number) || !Number.isInteger(number) || number < 0 || number > max) {
    throw invalid(`${label} 必须是 0–${max} 的整数。`)
  }
  return number
}

function sanitizeWorldCustom(value) {
  if (!Array.isArray(value)) throw invalid('world.custom 必须是自定义分类数组。')
  if (value.length > 40) throw invalid('world.custom 最多 40 个自定义分类。')
  const ids = new Set()
  return value.map((raw, index) => {
    const label = `world.custom[${index}]`
    const object = asObject(raw, label)
    checkKeys(object, ['id', ...Object.keys(WORLD_CUSTOM_FIELDS)], label)
    const out = sanitizeStringFields(
      Object.fromEntries(Object.entries(object).filter(([key]) => key in WORLD_CUSTOM_FIELDS)),
      WORLD_CUSTOM_FIELDS, label, { requireAll: true },
    )
    out.title = nonEmpty(out.title, `${label}.title`, WORLD_CUSTOM_FIELDS.title)
    let id = typeof object.id === 'string' ? object.id.trim() : ''
    if (id && !SAFE_ID_RE.test(id)) throw invalid(`${label}.id 只能包含字母、数字、下划线和连字符。`)
    if (!id || ids.has(id)) id = `wc_${Date.now().toString(36)}_${index}_${randomShortId(2)}`
    ids.add(id)
    return { id, ...out }
  })
}

function sanitizeWorld(value) {
  const object = asObject(value, 'world')
  checkKeys(object, [...Object.keys(WORLD_FIELDS), 'custom'], 'world')
  const out = sanitizeStringFields(
    Object.fromEntries(Object.entries(object).filter(([key]) => key in WORLD_FIELDS)),
    WORLD_FIELDS, 'world',
  )
  if (Object.prototype.hasOwnProperty.call(object, 'custom')) out.custom = sanitizeWorldCustom(object.custom)
  return out
}

function sanitizeCharacterAliases(value, label, name) {
  if (value === undefined || value === null) return []
  let raw
  if (Array.isArray(value)) raw = value
  else if (typeof value === 'string') raw = value.split(/[，,、;；\r\n]+/)
  else throw invalid(`${label} 必须是字符串数组或文本。`)
  const out = []
  const seen = new Set()
  const nameKey = String(name || '').toLowerCase()
  for (const item of raw) {
    if (typeof item !== 'string') throw invalid(`${label} 只能包含字符串。`)
    const alias = normalizeText(item).replace(/\s+/g, ' ').trim()
    if (!alias) continue
    if (alias.length > CHARACTER_FIELDS.aliases) {
      throw invalid(`${label} 中每个别名不能超过 ${CHARACTER_FIELDS.aliases} 个字符。`)
    }
    const key = alias.toLowerCase()
    if (key === nameKey || seen.has(key)) continue
    seen.add(key)
    out.push(alias)
    if (out.length > CHARACTER_ALIAS_LIMIT) throw invalid(`${label} 最多 ${CHARACTER_ALIAS_LIMIT} 个别名。`)
  }
  return out
}

function sanitizeCharacters(value) {
  if (!Array.isArray(value)) throw invalid('characters 必须是人物数组。')
  if (value.length > 60) throw invalid('characters 最多 60 个。')
  const ids = new Set()
  return value.map((raw, index) => {
    const label = `characters[${index}]`
    const object = asObject(raw, label)
    checkKeys(object, ['id', ...Object.keys(CHARACTER_FIELDS)], label)
    const out = sanitizeStringFields(
      Object.fromEntries(Object.entries(object).filter(([key]) => key in CHARACTER_TEXT_FIELDS)),
      CHARACTER_TEXT_FIELDS, label, { requireAll: true },
    )
    out.name = nonEmpty(out.name, `${label}.name`, CHARACTER_FIELDS.name)
    out.aliases = sanitizeCharacterAliases(object.aliases, `${label}.aliases`, out.name)
    let id = typeof object.id === 'string' ? object.id.trim() : ''
    if (id && !SAFE_ID_RE.test(id)) throw invalid(`${label}.id 只能包含字母、数字、下划线和连字符。`)
    if (!id || ids.has(id)) id = `char_${Date.now().toString(36)}_${index}_${randomShortId(2)}`
    ids.add(id)
    return { id, ...out }
  })
}

function sanitizeVolumes(value) {
  if (!Array.isArray(value)) throw invalid('volumes 必须是分卷数组。')
  if (value.length > 80) throw invalid('volumes 最多 80 卷。')
  const ids = new Set()
  return value.map((raw, index) => {
    const label = `volumes[${index}]`
    const object = asObject(raw, label)
    checkKeys(object, ['id', ...Object.keys(VOLUME_FIELDS), ...Object.keys(VOLUME_INTEGERS)], label)
    const out = sanitizeStringFields(
      Object.fromEntries(Object.entries(object).filter(([key]) => key in VOLUME_FIELDS)),
      VOLUME_FIELDS, label, { requireAll: true },
    )
    out.title = nonEmpty(out.title, `${label}.title`, VOLUME_FIELDS.title)
    for (const [key, max] of Object.entries(VOLUME_INTEGERS)) {
      out[key] = key === 'order' && (object[key] === undefined || object[key] === null || object[key] === '')
        ? index + 1
        : sanitizeInteger(object[key], `${label}.${key}`, max)
    }
    if (out.order < 1) out.order = index + 1
    if (out.startChapter && out.endChapter && out.startChapter > out.endChapter) {
      throw invalid(`${label} 的起始章不能晚于结束章。`)
    }
    let id = typeof object.id === 'string' ? object.id.trim() : ''
    if (id && !SAFE_ID_RE.test(id)) throw invalid(`${label}.id 只能包含字母、数字、下划线和连字符。`)
    if (!id || ids.has(id)) id = `vol_${Date.now().toString(36)}_${index}_${randomShortId(2)}`
    ids.add(id)
    return { id, ...out }
  })
}

function sanitizeChapterPatches(value) {
  if (!Array.isArray(value)) throw invalid('chapters 必须是章纲数组。')
  if (value.length > 300) throw invalid('chapters 一次最多 300 章。')
  const seen = new Set()
  return value.map((raw, index) => {
    const label = `chapters[${index}]`
    const object = asObject(raw, label)
    checkKeys(object, ['chapterId', ...Object.keys(CHAPTER_STRINGS), 'calmChapter'], label)
    const chapterId = typeof object.chapterId === 'string' ? object.chapterId.trim() : ''
    if (!CHAPTER_ID_RE.test(chapterId)) throw invalid(`${label}.chapterId 必须形如 ch_001。`)
    if (seen.has(chapterId)) throw invalid(`chapters 中重复出现 ${chapterId}。`)
    seen.add(chapterId)
    const out = { chapterId }
    for (const [key, max] of Object.entries(CHAPTER_STRINGS)) {
      if (Object.prototype.hasOwnProperty.call(object, key)) out[key] = text(object[key] === null ? '' : object[key], `${label}.${key}`, max)
    }
    if (Object.prototype.hasOwnProperty.call(object, 'calmChapter')) {
      if (typeof object.calmChapter !== 'boolean' && object.calmChapter !== null) throw invalid(`${label}.calmChapter 必须是布尔值。`)
      out.calmChapter = object.calmChapter === true
    }
    return out
  })
}

function sanitizeChanges(input) {
  const source = asObject(input, 'changes')
  const raw = { ...source }
  if (raw.chapterOutlines !== undefined) {
    if (raw.chapters !== undefined) throw invalid('changes 中 chapters 与 chapterOutlines 只能提供一个。')
    raw.chapters = raw.chapterOutlines
    delete raw.chapterOutlines
  }
  checkKeys(raw, ['mode', 'positioning', 'world', 'outline', 'characters', 'volumes', 'chapters'], 'changes')
  const out = {}
  if (raw.mode !== undefined) {
    if (raw.mode !== 'original' && raw.mode !== 'continuation') throw invalid('changes.mode 只能是 original 或 continuation。')
    out.mode = raw.mode
  }
  if (raw.positioning !== undefined) out.positioning = sanitizeStringFields(raw.positioning, POSITIONING_FIELDS, 'positioning')
  if (raw.world !== undefined) out.world = sanitizeWorld(raw.world)
  if (raw.outline !== undefined) {
    const object = asObject(raw.outline, 'outline')
    checkKeys(object, [...Object.keys(OUTLINE_STRINGS), ...Object.keys(OUTLINE_INTEGERS)], 'outline')
    const sanitized = sanitizeStringFields(
      Object.fromEntries(Object.entries(object).filter(([key]) => key in OUTLINE_STRINGS)),
      OUTLINE_STRINGS, 'outline',
    )
    for (const [key, max] of Object.entries(OUTLINE_INTEGERS)) {
      if (Object.prototype.hasOwnProperty.call(object, key)) sanitized[key] = sanitizeInteger(object[key], `outline.${key}`, max)
    }
    out.outline = sanitized
  }
  if (raw.characters !== undefined) out.characters = sanitizeCharacters(raw.characters)
  if (raw.volumes !== undefined) out.volumes = sanitizeVolumes(raw.volumes)
  if (raw.chapters !== undefined) out.chapters = sanitizeChapterPatches(raw.chapters)
  if (Object.keys(out).length === 0) throw invalid('changes 至少要包含 mode、positioning、world、outline、characters、volumes 或 chapters 中的一项。')
  return out
}

function emptyChapterOutline(chapterId) {
  return {
    chapterId,
    ...emptyStrings(CHAPTER_STRINGS),
    calmChapter: false,
    updatedAt: null,
  }
}

function emptySceneHint(chapterId) {
  return {
    chapterId,
    ...emptyStrings(SCENE_HINT_FIELDS),
    updatedAt: null,
  }
}

function sanitizeStoredSceneHints(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out = {}
  for (const [chapterId, raw] of Object.entries(value)) {
    if (!CHAPTER_ID_RE.test(chapterId) || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const hint = emptySceneHint(chapterId)
    for (const [key, max] of Object.entries(SCENE_HINT_FIELDS)) {
      hint[key] = typeof raw[key] === 'string' ? raw[key].trim().slice(0, max) : ''
    }
    hint.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : null
    out[chapterId] = hint
  }
  return out
}

function defaultBlueprint(work) {
  const now = nowIso()
  return {
    schemaVersion: 1,
    workId: work?.id || '',
    mode: work?.kind === 'imported' ? 'continuation' : 'original',
    revision: 0,
    createdAt: now,
    updatedAt: now,
    positioning: emptyStrings(POSITIONING_FIELDS),
    world: { ...emptyStrings(WORLD_FIELDS), custom: [] },
    outline: { ...emptyStrings(OUTLINE_STRINGS), plannedChapters: 0, remainingChapters: 0 },
    characters: [],
    volumes: [],
    chapterOutlines: {},
    sceneHints: {},
    approvals: [],
  }
}

function normalizeBlueprint(work, stored) {
  const base = defaultBlueprint(work)
  if (!stored || typeof stored !== 'object') return base
  return {
    ...base,
    ...stored,
    positioning: { ...base.positioning, ...(stored.positioning || {}) },
    world: {
      ...base.world,
      ...(stored.world || {}),
      custom: Array.isArray(stored.world?.custom) ? clone(stored.world.custom) : [],
    },
    outline: { ...base.outline, ...(stored.outline || {}) },
    characters: Array.isArray(stored.characters) ? stored.characters : [],
    volumes: Array.isArray(stored.volumes) ? stored.volumes : [],
    chapterOutlines: stored.chapterOutlines && typeof stored.chapterOutlines === 'object' ? stored.chapterOutlines : {},
    sceneHints: sanitizeStoredSceneHints(stored.sceneHints),
    approvals: Array.isArray(stored.approvals) ? stored.approvals : [],
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function getPath(object, path) {
  let cursor = object
  for (const key of path) {
    if (cursor === null || cursor === undefined || !Object.prototype.hasOwnProperty.call(cursor, key)) return null
    cursor = cursor[key]
  }
  return cursor === undefined ? null : clone(cursor)
}

function changeBindings(changes) {
  const bindings = []
  if (changes.mode !== undefined) bindings.push({ path: ['mode'], value: changes.mode })
  for (const section of ['positioning', 'world', 'outline']) {
    if (!changes[section]) continue
    for (const key of Object.keys(changes[section])) bindings.push({ path: [section, key], value: null })
  }
  if (changes.characters !== undefined) bindings.push({ path: ['characters'], value: null })
  if (changes.volumes !== undefined) bindings.push({ path: ['volumes'], value: null })
  if (changes.chapters !== undefined) {
    for (const patch of changes.chapters) {
      for (const key of Object.keys(patch)) {
        if (key !== 'chapterId') bindings.push({ path: ['chapterOutlines', patch.chapterId, key], value: null })
      }
    }
  }
  return bindings
}

function bindBaseValues(blueprint, changes) {
  return changeBindings(changes).map(binding => ({ path: binding.path, value: getPath(blueprint, binding.path) }))
}

function applyChanges(blueprint, changes) {
  const now = nowIso()
  if (changes.mode !== undefined) blueprint.mode = changes.mode
  for (const section of ['positioning', 'world', 'outline']) {
    if (changes[section]) blueprint[section] = { ...blueprint[section], ...changes[section] }
  }
  if (changes.characters !== undefined) blueprint.characters = clone(changes.characters)
  if (changes.volumes !== undefined) blueprint.volumes = clone(changes.volumes)
  if (changes.chapters !== undefined) {
    for (const patch of changes.chapters) {
      const current = blueprint.chapterOutlines[patch.chapterId] || emptyChapterOutline(patch.chapterId)
      blueprint.chapterOutlines[patch.chapterId] = { ...current, ...clone(patch), chapterId: patch.chapterId, updatedAt: now }
    }
  }
  blueprint.revision = Number(blueprint.revision || 0) + 1
  blueprint.updatedAt = now
}

function changedChapterIds(changes) {
  return changes.chapters ? changes.chapters.map(patch => patch.chapterId) : []
}

function deactivateApprovalsFor(blueprint, chapterIds) {
  const affected = new Set(chapterIds)
  const revoked = []
  const derived = []
  for (const approval of [...blueprint.approvals]) {
    if (approval.active === false) continue
    if (Array.isArray(approval.chapterIds) && approval.chapterIds.some(id => affected.has(id))) {
      approval.active = false
      approval.deactivatedAt = nowIso()
      approval.deactivatedReason = 'chapter-outline-changed'
      revoked.push(approval.id)
      // A range approval for chapters 1–2 stays valid for chapter 1 when only
      // chapter 2's outline is revised. Preserve the untouched part as a
      // derived active approval so every unaffected chapter keeps its grant.
      const remaining = (approval.chapterIds || []).filter(id => !affected.has(id))
      if (remaining.length > 0) {
        derived.push({
          ...approval,
          id: `apr_${Date.now().toString(36)}_${randomShortId(3)}`,
          chapterIds: remaining,
          range: { from: remaining[0], to: remaining[remaining.length - 1] },
          active: true,
          derivedFrom: approval.id,
          approvedAt: approval.approvedAt,
          deactivatedAt: undefined,
          deactivatedReason: undefined,
        })
      }
    }
  }
  if (derived.length > 0) blueprint.approvals.push(...derived)
  return revoked
}

function activeApprovals(blueprint) {
  return blueprint.approvals.filter(approval => approval.active !== false)
}

function approvedChapterIds(blueprint) {
  return [...new Set(activeApprovals(blueprint).flatMap(approval => approval.chapterIds || []))]
}

function outlineFor(blueprint, chapterId) {
  const outline = blueprint.chapterOutlines[chapterId]
  if (!outline) return null
  return outline
}

function outlineHasContent(outline) {
  return Boolean(outline && CHAPTER_SUBSTANTIVE.some(key => typeof outline[key] === 'string' && outline[key].trim()))
}

function sortedChapterOutlines(blueprint, chapters) {
  const orderById = new Map((chapters || []).map((chapter, index) => [chapter.id, chapter.order ?? index + 1]))
  return Object.values(blueprint.chapterOutlines || {})
    .map(item => ({ ...item }))
    .sort((left, right) => {
      const lo = orderById.get(left.chapterId)
      const ro = orderById.get(right.chapterId)
      if (lo !== undefined && ro !== undefined) return lo - ro
      if (lo !== undefined) return -1
      if (ro !== undefined) return 1
      return String(left.chapterId).localeCompare(String(right.chapterId))
    })
}

function archiveTechniqueChapterRefs(item) {
  const out = []
  if (!item || typeof item !== 'object') return out
  const add = value => {
    if (typeof value !== 'string') return
    const chapterId = value.trim()
    if (chapterId) out.push(chapterId)
  }
  add(item.chapterId)
  if (Array.isArray(item.chapterIds)) item.chapterIds.forEach(add)
  if (item.source && typeof item.source === 'object') add(item.source.chapterId)
  if (item.sourceRef && typeof item.sourceRef === 'object') add(item.sourceRef.chapterId)
  const evidence = Array.isArray(item.evidence)
    ? item.evidence
    : (item.evidence && typeof item.evidence === 'object' ? [item.evidence] : [])
  const links = Array.isArray(item.evidenceLinks) ? item.evidenceLinks : []
  for (const entry of [...evidence, ...links]) {
    if (!entry || typeof entry !== 'object') continue
    add(entry.chapterId)
    if (Array.isArray(entry.chapterIds)) entry.chapterIds.forEach(add)
    if (Array.isArray(entry.chapters)) entry.chapters.forEach(add)
  }
  return [...new Set(out)]
}

/**
 * Archive evidence is allowed only when every referenced chapter exists in the
 * current catalog and sits at or before the target chapter's catalog position.
 * Unknown chapter ids are excluded too: without a catalog position we cannot
 * prove the evidence is not from a future chapter. Techniques without any
 * chapter reference keep their previous behavior.
 */
function archiveTechniqueIsFuture(item, positionById, targetPosition) {
  if (!(Number.isInteger(targetPosition) && targetPosition >= 0)) return false
  const chapterIds = archiveTechniqueChapterRefs(item)
  if (chapterIds.length === 0) return false
  for (const chapterId of chapterIds) {
    const position = positionById.get(chapterId)
    if (position === undefined || position > targetPosition) return true
  }
  return false
}

function publicBlueprint(blueprint, chapters) {
  const out = clone(blueprint)
  delete out.approvals
  out.chapters = sortedChapterOutlines(blueprint, chapters)
  return out
}

function cleanKnowledgeIds(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw invalid('knowledgeIds 必须是字符串数组。')
  const out = []
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) throw invalid('knowledgeIds 只能包含非空字符串。')
    if (!out.includes(item.trim())) out.push(item.trim())
  }
  if (out.length > 16) throw invalid('一次最多选择 16 条学徒知识。')
  return out
}

function cleanDiscussionInput(input, work) {
  const source = asObject(input, 'discussion')
  checkKeys(source, ['mode', 'authorMessage', 'assistantSummary', 'questions', 'observations', 'tradeoffs', 'knowledgeSuggestions'], 'discussion')
  const mode = source.mode === undefined ? (work.kind === 'imported' ? 'continuation' : 'original') : source.mode
  if (mode !== 'original' && mode !== 'continuation') throw invalid('discussion.mode 只能是 original 或 continuation。')
  const questions = Array.isArray(source.questions) ? source.questions.slice(0, 8).map((item, index) => {
    if (typeof item === 'string') return { question: text(item, `questions[${index}]`, 1000), why: '' }
    const object = asObject(item, `questions[${index}]`)
    checkKeys(object, ['question', 'why'], `questions[${index}]`)
    return { question: text(object.question, `questions[${index}].question`, 1000), why: text(object.why, `questions[${index}].why`, 1000) }
  }).filter(item => item.question) : []
  const stringList = (value, label, maxItems, maxLength) => Array.isArray(value)
    ? value.slice(0, maxItems).map((item, index) => text(item, `${label}[${index}]`, maxLength)).filter(Boolean)
    : []
  const knowledgeSuggestions = Array.isArray(source.knowledgeSuggestions) ? source.knowledgeSuggestions.slice(0, 12).map((item, index) => {
    const object = asObject(item, `knowledgeSuggestions[${index}]`)
    checkKeys(object, ['knowledgeId', 'name', 'reason', 'decision'], `knowledgeSuggestions[${index}]`)
    const decision = ['recommended', 'adopted', 'declined'].includes(object.decision) ? object.decision : 'recommended'
    return {
      ...(typeof object.knowledgeId === 'string' && object.knowledgeId.trim() ? { knowledgeId: object.knowledgeId.trim().slice(0, 80) } : {}),
      name: text(object.name, `knowledgeSuggestions[${index}].name`, 160),
      reason: text(object.reason, `knowledgeSuggestions[${index}].reason`, 2000),
      decision,
    }
  }).filter(item => item.name) : []
  const assistantSummary = text(source.assistantSummary, 'assistantSummary', 12000)
  const authorMessage = text(source.authorMessage, 'authorMessage', 6000)
  if (!assistantSummary && !authorMessage && questions.length === 0) throw invalid('讨论记录至少要有 authorMessage、assistantSummary 或 questions。')
  return {
    mode,
    authorMessage,
    assistantSummary,
    questions,
    observations: stringList(source.observations, 'observations', 12, 2000),
    tradeoffs: stringList(source.tradeoffs, 'tradeoffs', 12, 2000),
    knowledgeSuggestions,
  }
}

function normalizeDiscussionSource(value) {
  if (value === undefined || value === null || value === '') return 'manual-paste'
  if (typeof value === 'string') return text(value, 'source', 300) || 'manual-paste'
  if (typeof value === 'object' && !Array.isArray(value)) {
    let serialized
    try {
      serialized = JSON.stringify(value)
    } catch {
      throw invalid('source 必须是可序列化对象。')
    }
    if (!serialized || serialized.length > 4000) throw invalid('source 过大。')
    return JSON.parse(serialized)
  }
  throw invalid('source 必须是字符串或对象。')
}

function stripInlineEdge(value) {
  return String(value)
    .trim()
    .replace(/^(\*\*|__|\*|_|`)+/, '')
    .replace(/(\*\*|__|\*|_|`)+$/, '')
    .trim()
}

function parseDiscussionHeading(rawLine) {
  const trimmed = rawLine.trim()
  if (!trimmed) return null
  let content = trimmed
  let markdown = false
  const md = content.match(/^#{1,6}\s+(.+)$/)
  if (md) {
    markdown = true
    content = md[1].trim().replace(/\s+#+\s*$/, '').trim()
  }
  content = content.replace(/^(?:[-*+•]\s+|\d+[.、)）]\s*|[一二三四五六七八九十]+[、.．]\s*)/, '')
  content = stripInlineEdge(content)
  if (!content) return null
  const marker = content.match(DIRECTION_MARKER_RE)
  if (marker) {
    let rest = content.slice(marker[0].length)
    let hadClosing = false
    const close = rest.match(/^\s*(?:】|\]|）|\))/)
    if (close) {
      hadClosing = true
      rest = rest.slice(close[0].length)
    }
    const emphasis = rest.match(/^(\*\*|__|\*|_|`)+/)
    if (emphasis) rest = rest.slice(emphasis[0].length)
    if (!hadClosing && rest && !/^[\s:：、.．\-—–]/.test(rest)) return null
    rest = rest.replace(/^\s+/, '').replace(/^[:：、.．\-—–]+\s*/, '')
    rest = stripInlineEdge(rest)
    const label = `${marker[1]}${marker[2]}`
    return { markdown, marker: true, label, title: rest || label }
  }
  if (!markdown) return null
  return { markdown, marker: false, label: '', title: content }
}

/**
 * Pure parser for pasted/returned discussion text. No file access and no
 * model call; callers that need work validation use the service wrapper.
 */
export function parseDiscussionReturnText(rawText, options = {}) {
  if (typeof rawText !== 'string') throw invalid('text 必须是字符串。')
  const replyText = normalizeText(rawText)
  if (!replyText.trim()) throw invalid('讨论回复不能为空。')
  if (replyText.length > DISCUSSION_TEXT_LIMIT) {
    throw invalid(`讨论回复不能超过 ${DISCUSSION_TEXT_LIMIT} 个字符。`)
  }
  const mode = options?.mode === undefined ? 'original' : options.mode
  if (mode !== 'original' && mode !== 'continuation') {
    throw invalid('讨论模式只能是 original 或 continuation。')
  }
  const source = normalizeDiscussionSource(options?.source)

  const lines = replyText.split('\n')
  const parsedHeadings = []
  let markerHeadingCount = 0
  lines.forEach((line, index) => {
    const heading = parseDiscussionHeading(line)
    if (!heading) return
    parsedHeadings.push({ index, ...heading })
    if (heading.marker) markerHeadingCount += 1
  })
  const headings = markerHeadingCount > 0
    ? parsedHeadings.filter(item => item.marker)
    : parsedHeadings

  let rawOptions = []
  if (headings.length > 0) {
    if (headings.length > DISCUSSION_OPTION_LIMIT) {
      throw invalid(`讨论方向最多 ${DISCUSSION_OPTION_LIMIT} 个，请合并后再带回。`, {
        count: headings.length, maxOptions: DISCUSSION_OPTION_LIMIT,
      })
    }
    rawOptions = headings.map((heading, index) => {
      const end = index + 1 < headings.length ? headings[index + 1].index : lines.length
      const body = lines.slice(heading.index + 1, end).join('\n').trim()
      return {
        label: heading.label,
        title: heading.title,
        text: body || heading.title,
      }
    })
  } else {
    const blocks = replyText.split(/\n[ \t]*\n+/).map(block => block.trim()).filter(Boolean)
    if (blocks.length === 0) throw invalid('讨论回复中没有可识别的方向。')
    if (blocks.length > DISCUSSION_OPTION_LIMIT) {
      throw invalid(`讨论方向最多 ${DISCUSSION_OPTION_LIMIT} 个，请合并后再带回。`, {
        count: blocks.length, maxOptions: DISCUSSION_OPTION_LIMIT,
      })
    }
    rawOptions = blocks.map(block => {
      const firstLine = block.split('\n').find(line => line.trim())?.trim() || ''
      return {
        label: '',
        title: firstLine,
        text: block,
      }
    })
  }

  const parsedOptions = rawOptions.map((item, index) => {
    const label = item.label || `选项${index + 1}`
    const title = item.title || label
    const optionText = item.text || title
    if (optionText.length > DISCUSSION_TEXT_LIMIT) {
      throw invalid(`每个讨论方向不能超过 ${DISCUSSION_TEXT_LIMIT} 个字符。`, { optionId: `opt_${index + 1}` })
    }
    return { id: `opt_${index + 1}`, label, title, text: optionText }
  })
  if (parsedOptions.length === 0) throw invalid('讨论回复中没有可识别的方向。')

  return {
    replyText,
    mode,
    options: parsedOptions,
    source,
    hostRead: 'not-assumed',
    inputPreserved: true,
  }
}

function discussionSourceLabel(source) {
  if (typeof source === 'string') {
    const value = source.trim()
    if (!value || value === 'manual-paste') return '手动粘贴讨论回复'
    if (value === 'host-session') return '指定会话讨论回复'
    return value.slice(0, 200)
  }
  if (source && typeof source === 'object') {
    for (const key of ['label', 'title', 'sessionTitle', 'sessionId']) {
      const value = source[key]
      if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 200)
    }
    if (typeof source.type === 'string' && source.type.trim()) return source.type.trim().slice(0, 200)
  }
  return '讨论回复'
}

function discussionReturnSource(inputSource, selected, destination) {
  const baseLabel = discussionSourceLabel(inputSource).slice(0, 100)
  const destinationLabel = `${DISCUSSION_DESTINATION_LABELS[destination]}（${destination}）`
  return {
    type: 'discussion',
    label: `${baseLabel} · 选定「${selected.label}」 · 去向：${destinationLabel}`.slice(0, 200),
    optionId: selected.id,
    optionLabel: selected.label,
    optionTitle: selected.title,
    destination,
    origin: 'discussion-return',
  }
}

function discussionTitle(value, selected, fallback, max) {
  if (value !== undefined && value !== null) return nonEmpty(value, 'title', max)
  const base = String(fallback || selected.title || selected.label || '讨论结论').trim()
  return base.slice(0, max) || '讨论结论'
}

function normalizeDiscussionTags(value) {
  if (value === undefined || value === null) return []
  let items
  if (Array.isArray(value)) items = value
  else if (typeof value === 'string') items = value.split(/[,，、;；\n]+/)
  else throw invalid('tags 必须是字符串数组或分隔文本。')
  const tags = []
  for (const item of items) {
    if (typeof item !== 'string') throw invalid('tags 只能包含字符串。')
    const tag = text(item, 'tags', 40)
    if (tag && !tags.includes(tag)) tags.push(tag)
    if (tags.length > 20) throw invalid('tags 最多 20 个。')
  }
  return tags
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./store.js').createStore>} deps.store
 * @param {object} deps.knowledge
 * @param {object} deps.analysis
 * @param {object} [deps.notes]
 */
export function createBlueprintService({ store, knowledge, analysis, notes }) {
  const locks = new KeyedMutex()

  const planningDir = workId => join(store.workDir(workId), 'planning')
  const blueprintFile = workId => join(planningDir(workId), 'blueprint.json')
  const proposalsFile = workId => join(planningDir(workId), 'proposals.json')
  const discussionsFile = workId => join(planningDir(workId), 'discussions.json')
  const trialsFile = workId => join(planningDir(workId), 'trials.json')
  const trialsDir = workId => join(planningDir(workId), 'trials')
  const trialFile = (workId, trialId) => join(trialsDir(workId), `${trialId}.md`)

  async function readCanonical(work) {
    const stored = await readJson(blueprintFile(work.id), null)
    return normalizeBlueprint(work, stored)
  }

  async function readProposals(workId) {
    const data = await readJson(proposalsFile(workId), null)
    return data && Array.isArray(data.proposals) ? data.proposals : []
  }

  async function writeProposals(workId, proposals) {
    await writeJsonAtomic(proposalsFile(workId), { version: 1, updatedAt: nowIso(), proposals: proposals.slice(-240) })
  }

  async function readTrialMetas(workId) {
    const data = await readJson(trialsFile(workId), null)
    return data && Array.isArray(data.trials) ? data.trials : []
  }

  async function writeTrialMetas(workId, trials) {
    await writeJsonAtomic(trialsFile(workId), { version: 1, updatedAt: nowIso(), trials: trials.slice(-200) })
  }

  async function ensureChapterRecords(work, chapterIds) {
    const wanted = [...new Set(chapterIds)].filter(id => CHAPTER_ID_RE.test(id)).sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)))
    if (wanted.length === 0) return
    let opened = await store.getWork(work.id)
    const maxKnownNumber = () => {
      let max = 0
      const consider = id => {
        const numeric = Number(String(id || '').replace(/^ch_/, ''))
        if (Number.isFinite(numeric)) max = Math.max(max, numeric)
      }
      for (const chapter of opened.chapters) consider(chapter.id)
      for (const entry of opened.trash || []) {
        for (const chapter of entry.chapters || []) consider(chapter.id)
      }
      return max
    }
    for (const chapterId of wanted) {
      if (opened.chapters.some(item => item.id === chapterId)) continue
      const trashedIds = new Set((opened.trash || []).flatMap(entry => (entry.chapters || []).map(chapter => chapter.id)))
      if (trashedIds.has(chapterId)) {
        throw new WorkshopError('chapter-in-trash', `章纲对应的章节 ${chapterId} 在回收站中，请先从回收站恢复，不会自动新建同号章节。`)
      }
      const target = Number(chapterId.slice(3))
      const currentMax = maxKnownNumber()
      if (currentMax >= target) throw new WorkshopError('chapter-index-conflict', `无法创建 ${chapterId}：章节索引已存在更大的章号。`)
      if (target - currentMax > 300) throw new WorkshopError('chapter-range-too-large', `章纲跨度太大（需要从第 ${currentMax + 1} 章补到 ${target} 章），请先手动新增前面的章节。`)
      const bp = await readCanonical(opened.work)
      for (let next = currentMax + 1; next <= target; next += 1) {
        const nextId = `ch_${String(next).padStart(3, '0')}`
        const outline = bp.chapterOutlines[nextId]
        const added = await store.addChapter(work.id, {
          title: outline?.title || `第${next}章`,
          ...(outline?.goal ? { goal: outline.goal } : {}),
        })
        opened = { ...opened, chapters: added.chapters, ...(added.trash ? { trash: added.trash } : {}) }
      }
    }
  }

  async function getState(workId, options = {}) {
    const opened = await store.getWork(workId)
    const blueprint = await readCanonical(opened.work)
    const proposals = await readProposals(workId)
    const metas = await readTrialMetas(workId)
    const discussions = await readJson(discussionsFile(workId), null)
    const includeTrialText = options.includeTrialText !== false
    const trialLimit = clampInteger(options.trialLimit, 1, 80, 20)
    const proposalLimit = clampInteger(options.proposalLimit, 1, 120, 60)
    const trials = []
    for (const meta of metas.slice(-trialLimit).reverse()) {
      if (!includeTrialText) {
        trials.push({ ...meta, textPreview: '' })
        continue
      }
      let body = ''
      try { body = normalizeText(await readFile(trialFile(workId, meta.id), 'utf8')) } catch {}
      trials.push({ ...meta, text: body, textPreview: body.slice(0, 400) })
    }
    if (!includeTrialText) {
      for (const trial of trials) {
        if (typeof trial.textPreview !== 'string' || !trial.textPreview) {
          try {
            const body = normalizeText(await readFile(trialFile(workId, trial.id), 'utf8'))
            trial.textPreview = body.slice(0, 400)
          } catch { trial.textPreview = '' }
        }
      }
    }
    const sortedProposals = proposals.slice().sort((left, right) => {
      const lp = left.status === 'pending' ? 0 : 1
      const rp = right.status === 'pending' ? 0 : 1
      if (lp !== rp) return lp - rp
      return String(right.updatedAt).localeCompare(String(left.updatedAt))
    }).slice(0, proposalLimit)
    const approvalHistory = blueprint.approvals.slice(-30).reverse()
    return {
      work: opened.work,
      chapters: opened.chapters,
      blueprint: publicBlueprint(blueprint, opened.chapters),
      proposals: sortedProposals,
      pendingProposals: sortedProposals.filter(item => item.status === 'pending'),
      approvals: activeApprovals(blueprint),
      approvalHistory,
      approvedChapterIds: approvedChapterIds(blueprint),
      trials,
      discussions: Array.isArray(discussions?.discussions) ? discussions.discussions.slice(-20).reverse() : [],
      revision: blueprint.revision || 0,
      updatedAt: blueprint.updatedAt,
    }
  }

  function withProposals(workId, operation) {
    return locks.run(`blueprint:${workId}`, () => operation((id, input) => {
      if (id !== workId) throw invalid('提议作品不匹配')
      return proposeLocked(id, input)
    }))
  }

  function propose(workId, input = {}) {
    return withProposals(workId, save => save(workId, input))
  }

  async function proposeLocked(workId, input) {
      const opened = await store.getWork(workId)
      const source = asObject(input, 'proposal')
      checkKeys(source, ['proposalId', 'title', 'kind', 'summary', 'rationale', 'consequences', 'changes', 'knowledgeIds', 'questions'], 'proposal')
      const proposals = await readProposals(workId)
      const editingId = typeof source.proposalId === 'string' && source.proposalId.trim() ? source.proposalId.trim() : ''
      const blueprint = await readCanonical(opened.work)
      let proposal
      if (editingId) {
        proposal = proposals.find(item => item.id === editingId)
        if (!proposal) throw new WorkshopError('proposal-not-found', `找不到提议：${editingId}`)
        if (proposal.status !== 'pending') throw new WorkshopError('proposal-not-pending', '只有待确认的提议可以编辑。')
        if (source.title !== undefined) proposal.title = nonEmpty(source.title, 'title', 200)
        if (source.kind !== undefined) {
          if (!['direction', 'blueprint', 'chapter'].includes(source.kind)) throw invalid('proposal.kind 只能是 direction、blueprint 或 chapter。')
          proposal.kind = source.kind
        }
        for (const key of ['summary', 'rationale', 'consequences']) {
          if (source[key] !== undefined) proposal[key] = text(source[key], key, 8000)
        }
        if (source.knowledgeIds !== undefined) proposal.knowledgeIds = cleanKnowledgeIds(source.knowledgeIds)
        if (source.questions !== undefined) {
          if (!Array.isArray(source.questions)) throw invalid('proposal.questions 必须是字符串数组。')
          proposal.questions = source.questions.slice(0, 8).map((item, index) => text(item, `questions[${index}]`, 1000)).filter(Boolean)
        }
        if (source.changes !== undefined) {
          proposal.changes = (proposal.kind === 'direction'
            && source.changes && typeof source.changes === 'object' && !Array.isArray(source.changes)
            && Object.keys(source.changes).length === 0)
            ? {}
            : sanitizeChanges(source.changes)
          proposal.baseRevision = blueprint.revision || 0
          proposal.baseValues = bindBaseValues(blueprint, proposal.changes)
        }
        proposal.updatedAt = nowIso()
      } else {
        const title = nonEmpty(source.title, 'title', 200)
        const kind = source.kind === undefined ? 'blueprint' : source.kind
        if (!['direction', 'blueprint', 'chapter'].includes(kind)) throw invalid('proposal.kind 只能是 direction、blueprint 或 chapter。')
        const emptyDirection = kind === 'direction'
          && (source.changes === undefined
            || (source.changes && typeof source.changes === 'object' && !Array.isArray(source.changes) && Object.keys(source.changes).length === 0))
        if (source.changes === undefined && !emptyDirection) throw invalid('待确认提议必须包含 changes。')
        const changes = emptyDirection ? {} : sanitizeChanges(source.changes)
        const now = nowIso()
        proposal = {
          id: `prop_${Date.now().toString(36)}_${randomShortId(3)}`,
          workId,
          title,
          kind,
          summary: text(source.summary, 'summary', 8000),
          rationale: text(source.rationale, 'rationale', 8000),
          consequences: text(source.consequences, 'consequences', 8000),
          changes,
          knowledgeIds: cleanKnowledgeIds(source.knowledgeIds),
          questions: Array.isArray(source.questions)
            ? source.questions.slice(0, 8).map((item, index) => text(item, `questions[${index}]`, 1000)).filter(Boolean)
            : [],
          status: 'pending',
          baseRevision: blueprint.revision || 0,
          baseValues: bindBaseValues(blueprint, changes),
          createdAt: now,
          updatedAt: now,
          resolution: null,
        }
        proposals.push(proposal)
      }
      await writeProposals(workId, proposals)
      return { proposal, blueprint: publicBlueprint(blueprint, opened.chapters) }
  }

  async function resolve(workId, proposalId, input = {}) {
    return locks.run(`blueprint:${workId}`, async () => {
      const source = asObject(input, 'resolution')
      const action = source.action === 'accept' ? 'accept' : source.action === 'reject' ? 'reject' : ''
      if (!action) throw invalid('action 只能是 accept 或 reject。')
      const note = text(source.note, 'note', 2000)
      const opened = await store.getWork(workId)
      const proposals = await readProposals(workId)
      const proposal = proposals.find(item => item.id === proposalId)
      if (!proposal) throw new WorkshopError('proposal-not-found', `找不到提议：${proposalId}`)
      if (proposal.status !== 'pending') throw new WorkshopError('proposal-not-pending', `提议当前状态为 ${proposal.status}，不能再次处理。`)
      const now = nowIso()
      if (action === 'reject') {
        proposal.status = 'rejected'
        proposal.updatedAt = now
        proposal.resolution = { action: 'reject', note, at: now }
        await writeProposals(workId, proposals)
        return { proposal, blueprint: publicBlueprint(await readCanonical(opened.work), opened.chapters), revokedApprovalIds: [] }
      }
      const blueprint = await readCanonical(opened.work)
      const conflicts = []
      for (const binding of proposal.baseValues || []) {
        const current = getPath(blueprint, binding.path)
        if (!isDeepStrictEqual(current, binding.value)) conflicts.push(binding.path.join('.'))
      }
      if (conflicts.length > 0) {
        throw new WorkshopError(
          'proposal-conflict',
          `提议创建后，正式资料中的这些字段已被修改：${conflicts.join('、')}。请先重新读取正式资料，再更新或重新发起提议。`,
          { proposalId, conflictPaths: conflicts },
        )
      }
      const touchedChapters = changedChapterIds(proposal.changes)
      applyChanges(blueprint, proposal.changes)
      const revokedApprovalIds = deactivateApprovalsFor(blueprint, touchedChapters)
      await ensureChapterRecords(opened.work, touchedChapters)
      await writeJsonAtomic(blueprintFile(workId), blueprint)
      proposal.status = 'accepted'
      proposal.updatedAt = now
      proposal.resolution = {
        action: 'accept', note, at: now,
        applied: Object.keys(proposal.changes),
        ...(revokedApprovalIds.length > 0 ? { revokedApprovalIds } : {}),
      }
      await writeProposals(workId, proposals)
      const after = await store.getWork(workId)
      return {
        proposal,
        blueprint: publicBlueprint(blueprint, after.chapters),
        revokedApprovalIds,
        chapters: after.chapters,
      }
    })
  }

  async function updateCanonical(workId, input = {}) {
    return locks.run(`blueprint:${workId}`, async () => {
      const opened = await store.getWork(workId)
      const changes = sanitizeChanges(input.changes)
      const blueprint = await readCanonical(opened.work)
      const touchedChapters = changedChapterIds(changes)
      applyChanges(blueprint, changes)
      const revokedApprovalIds = deactivateApprovalsFor(blueprint, touchedChapters)
      await ensureChapterRecords(opened.work, touchedChapters)
      blueprint.lastEditedBy = 'author-panel'
      await writeJsonAtomic(blueprintFile(workId), blueprint)
      const after = await store.getWork(workId)
      return {
        blueprint: publicBlueprint(blueprint, after.chapters),
        chapters: after.chapters,
        revokedApprovalIds,
      }
    })
  }

  async function saveSceneHint(workId, chapterId, input = {}) {
    return locks.run(`blueprint:${workId}`, async () => {
      const opened = await store.getWork(workId)
      const id = typeof chapterId === 'string' ? chapterId.trim() : ''
      if (!CHAPTER_ID_RE.test(id)) throw invalid('chapterId 必须形如 ch_001。')
      if (!opened.chapters.some(chapter => chapter.id === id)) {
        throw new WorkshopError('chapter-not-found', `找不到章节：${id}`)
      }
      const source = asObject(input === undefined ? {} : input, 'sceneHint')
      checkKeys(source, Object.keys(SCENE_HINT_FIELDS), 'sceneHint')
      const blueprint = await readCanonical(opened.work)
      const current = blueprint.sceneHints[id] || emptySceneHint(id)
      const next = {
        chapterId: id,
        action: current.action || '',
        resistance: current.resistance || '',
        consequence: current.consequence || '',
        updatedAt: nowIso(),
      }
      for (const [key, max] of Object.entries(SCENE_HINT_FIELDS)) {
        if (!Object.prototype.hasOwnProperty.call(source, key)) continue
        next[key] = text(source[key] === null ? '' : source[key], `sceneHint.${key}`, max)
      }
      blueprint.sceneHints[id] = next
      blueprint.revision = Number(blueprint.revision || 0) + 1
      blueprint.updatedAt = next.updatedAt
      await writeJsonAtomic(blueprintFile(workId), blueprint)
      return { chapterId: id, sceneHint: { ...next } }
    })
  }

  async function approveChapters(workId, input = {}) {
    return locks.run(`blueprint:${workId}`, async () => {
      const source = asObject(input, 'approval')
      checkKeys(source, ['chapterIds', 'constraints', 'note'], 'approval')
      if (!Array.isArray(source.chapterIds) || source.chapterIds.length === 0) throw invalid('chapterIds 必须是非空的章号数组。')
      const chapterIds = [...new Set(source.chapterIds.map(id => {
        if (typeof id !== 'string' || !CHAPTER_ID_RE.test(id.trim())) throw invalid('chapterIds 中有无效章号。')
        return id.trim()
      }))]
      const constraints = text(source.constraints, 'constraints', 8000)
      const note = text(source.note, 'note', 2000)
      const opened = await store.getWork(workId)
      const orderIndex = new Map(opened.chapters.map((chapter, index) => [chapter.id, chapter.order ?? index + 1]))
      const selected = [...chapterIds].sort((a, b) => (orderIndex.get(a) ?? Number.MAX_SAFE_INTEGER) - (orderIndex.get(b) ?? Number.MAX_SAFE_INTEGER))
      for (const id of selected) {
        if (!orderIndex.has(id)) throw new WorkshopError('chapter-not-found', `找不到章节：${id}。请先新增章节并确认章纲。`)
      }
      const orderedAll = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      const indexes = selected.map(id => orderedAll.findIndex(chapter => chapter.id === id))
      for (let i = 1; i < indexes.length; i += 1) {
        if (indexes[i] !== indexes[i - 1] + 1) {
          throw invalid('批准的章节必须是连续的一章或一段连续章节。', { chapterIds: selected })
        }
      }
      const blueprint = await readCanonical(opened.work)
      for (const id of selected) {
        if (!outlineHasContent(outlineFor(blueprint, id))) {
          throw new WorkshopError('chapter-outline-missing', `章节 ${id} 还没有已确认的章纲，不能批准。请先讨论并确认章纲。`, { chapterId: id })
        }
      }
      const now = nowIso()
      const approval = {
        id: `apr_${Date.now().toString(36)}_${randomShortId(3)}`,
        chapterIds: selected,
        range: { from: selected[0], to: selected[selected.length - 1] },
        constraints,
        note,
        approvedAt: now,
        active: true,
      }
      // Re-approval replaces any earlier active approval covering the range;
      // the old records stay in history with active=false.
      const revokedApprovalIds = deactivateApprovalsFor(blueprint, selected)
      blueprint.approvals.push(approval)
      blueprint.revision = Number(blueprint.revision || 0) + 1
      blueprint.updatedAt = now
      await writeJsonAtomic(blueprintFile(workId), blueprint)
      const goals = []
      for (const id of selected) {
        const outline = outlineFor(blueprint, id)
        const baseGoal = outline.goal || outline.summary || ''
        const goal = `${baseGoal}${constraints ? `${baseGoal ? '\n' : ''}关键约束：${constraints}` : ''}`.trim().slice(0, 4000)
        if (goal) {
          await store.saveChapterGoal(workId, id, goal)
          goals.push({ chapterId: id, goal })
        }
      }
      const after = await store.getWork(workId)
      return {
        approval,
        approvals: activeApprovals(blueprint),
        approvedChapterIds: approvedChapterIds(blueprint),
        revokedApprovalIds: [...new Set(revokedApprovalIds)],
        blueprint: publicBlueprint(blueprint, after.chapters),
        chapters: after.chapters,
        chapterGoals: goals,
      }
    })
  }

  async function recordDiscussion(workId, input = {}) {
    return locks.run(`blueprint:${workId}`, async () => {
      const opened = await store.getWork(workId)
      const record = cleanDiscussionInput(input, opened.work)
      const stored = await readJson(discussionsFile(workId), null)
      const discussions = Array.isArray(stored?.discussions) ? stored.discussions : []
      const entry = {
        id: `disc_${Date.now().toString(36)}_${randomShortId(3)}`,
        round: discussions.length + 1,
        ...record,
        createdAt: nowIso(),
        workId,
      }
      discussions.push(entry)
      await writeJsonAtomic(discussionsFile(workId), { version: 1, updatedAt: nowIso(), discussions: discussions.slice(-200) })
      return entry
    })
  }

  async function appendDiscussionReturnRecord(workId, parsed, selected, conclusion, destination) {
    return locks.run(`blueprint:${workId}`, async () => {
      const stored = await readJson(discussionsFile(workId), null)
      const discussions = Array.isArray(stored?.discussions) ? stored.discussions : []
      const entry = {
        id: `disc_${Date.now().toString(36)}_${randomShortId(3)}`,
        round: discussions.length + 1,
        mode: parsed.mode,
        authorMessage: `选定「${selected.label}」`,
        assistantSummary: conclusion,
        questions: [],
        observations: [],
        tradeoffs: [],
        knowledgeSuggestions: [],
        origin: 'discussion-return',
        authorSelected: true,
        optionId: selected.id,
        optionLabel: selected.label,
        destination,
        createdAt: nowIso(),
        workId,
      }
      discussions.push(entry)
      await writeJsonAtomic(discussionsFile(workId), {
        version: 1,
        updatedAt: nowIso(),
        discussions: discussions.slice(-200),
      })
      return entry
    })
  }

  async function parseDiscussionReturn(workId, input = {}) {
    const opened = await store.getWork(workId)
    const source = asObject(input, 'discussionReturn')
    checkKeys(source, ['text', 'source'], 'discussionReturn')
    const mode = opened.work.kind === 'imported' ? 'continuation' : 'original'
    return parseDiscussionReturnText(source.text, { mode, source: source.source })
  }

  async function applyDiscussionReturn(workId, input = {}) {
    const opened = await store.getWork(workId)
    const source = asObject(input, 'discussionReturn')
    checkKeys(source, [
      'replyText', 'selectedOptionId', 'conclusion', 'destination', 'title', 'chapterId',
      'characterName', 'field', 'materialType', 'tags', 'source',
    ], 'discussionReturn')
    const mode = opened.work.kind === 'imported' ? 'continuation' : 'original'
    const inputSource = normalizeDiscussionSource(source.source)
    const parsed = parseDiscussionReturnText(source.replyText, { mode, source: inputSource })

    if (typeof source.selectedOptionId !== 'string' || !source.selectedOptionId.trim()) {
      throw invalid('selectedOptionId 必须是非空字符串。')
    }
    const selectedOptionId = source.selectedOptionId.trim()
    const matches = parsed.options.filter(item => item.id === selectedOptionId)
    if (matches.length === 0) {
      throw new WorkshopError(
        'discussion-option-not-found',
        `找不到选定方向：${selectedOptionId}。回复中共解析出 ${parsed.options.length} 个方向。`,
        { selectedOptionId, optionIds: parsed.options.map(item => item.id) },
      )
    }
    if (matches.length > 1) {
      throw new WorkshopError(
        'discussion-option-not-unique',
        `选定方向 ${selectedOptionId} 命中了多个选项，无法确定作者选择。`,
        { selectedOptionId, count: matches.length },
      )
    }
    const selected = matches[0]

    const destination = typeof source.destination === 'string' ? source.destination.trim() : ''
    if (!DISCUSSION_DESTINATIONS.includes(destination)) {
      throw invalid(`destination 只能是 ${DISCUSSION_DESTINATIONS.join('、')}。`)
    }

    let conclusion
    if (source.conclusion === undefined || source.conclusion === null) {
      conclusion = selected.text
    } else {
      if (typeof source.conclusion !== 'string') throw invalid('conclusion 必须是字符串。')
      conclusion = normalizeText(source.conclusion).trim()
      if (!conclusion) throw invalid('conclusion 不能为空。')
    }
    if (conclusion.length > DISCUSSION_CONCLUSION_LIMIT) {
      throw invalid(`选定结论不能超过 ${DISCUSSION_CONCLUSION_LIMIT} 个字符；请先在 conclusion 中精简后再保存。`, {
        length: conclusion.length, max: DISCUSSION_CONCLUSION_LIMIT,
      })
    }

    if (destination === 'note') {
      if (!notes || typeof notes.save !== 'function') {
        throw new WorkshopError(
          'notes-unavailable',
          '当前蓝图服务未注入便笺服务，无法保存为便笺；可改存为本次要求或稍后重试。',
        )
      }
      const chapterId = source.chapterId === undefined || source.chapterId === null
        ? ''
        : text(source.chapterId, 'chapterId', 16)
      if (chapterId && !CHAPTER_ID_RE.test(chapterId)) throw invalid('chapterId 必须形如 ch_001。')
      const title = discussionTitle(source.title, selected, selected.title || selected.label, 120)
      const materialType = source.materialType === undefined || source.materialType === null || source.materialType === ''
        ? 'inspiration'
        : nonEmpty(source.materialType, 'materialType', 40)
      const tags = normalizeDiscussionTags(source.tags)
      const noteSource = discussionReturnSource(inputSource, selected, destination)
      const saved = await notes.save(workId, {
        title,
        text: conclusion,
        materialType,
        tags,
        source: noteSource,
        ...(chapterId ? { chapterId } : {}),
      })
      const note = saved && typeof saved === 'object' && saved.note ? saved.note : saved
      const discussion = await appendDiscussionReturnRecord(workId, parsed, selected, conclusion, destination)
      return { destination, persisted: true, canonicalChanged: false, note, discussion }
    }

    if (destination === 'requirement') {
      const title = discussionTitle(source.title, selected, selected.title || selected.label, 200)
      const requirement = {
        kind: 'excerpt',
        id: `req_${Date.now().toString(36)}_${randomShortId(3)}`,
        role: 'requirement',
        title,
        text: conclusion,
        source: discussionReturnSource(inputSource, selected, destination),
      }
      return { destination, persisted: false, canonicalChanged: false, requirement }
    }

    if (destination === 'chapter-outline') {
      const chapterId = typeof source.chapterId === 'string' ? source.chapterId.trim() : ''
      if (!CHAPTER_ID_RE.test(chapterId)) throw invalid('chapterId 必须形如 ch_001。')
      const chapter = opened.chapters.find(item => item.id === chapterId)
      if (!chapter) throw new WorkshopError('chapter-not-found', `找不到目标章：${chapterId}`)
      if (conclusion.length > CHAPTER_STRINGS.summary) {
        throw invalid(`章纲摘要不能超过 ${CHAPTER_STRINGS.summary} 个字符；请先用 conclusion 精简选定结论。`, {
          length: conclusion.length, max: CHAPTER_STRINGS.summary,
        })
      }
      const order = chapter.order ?? Number(chapterId.slice(3))
      const title = discussionTitle(
        source.title,
        selected,
        `第${order}章章纲 · ${selected.title || selected.label}`,
        200,
      )
      const { proposal } = await propose(workId, {
        title,
        kind: 'chapter',
        summary: conclusion,
        rationale: `作者在讨论回复中明确选择了「${selected.label}」（${selected.id}）；本草纲草案只采用该项结论，确认前不写入正式章纲。`,
        changes: { chapters: [{ chapterId, summary: conclusion }] },
      })
      const discussion = await appendDiscussionReturnRecord(workId, parsed, selected, conclusion, destination)
      return { destination, persisted: true, canonicalChanged: false, proposal, discussion }
    }

    if (destination === 'character-change') {
      const characterName = typeof source.characterName === 'string' ? source.characterName.trim() : ''
      if (!characterName) throw invalid('character-change 需要 characterName。')
      if (characterName.length > CHARACTER_FIELDS.name) {
        throw invalid(`characterName 不能超过 ${CHARACTER_FIELDS.name} 个字符。`)
      }
      const field = typeof source.field === 'string' ? source.field.trim() : ''
      if (!DISCUSSION_CHARACTER_FIELDS.includes(field)) {
        throw invalid(`field 只能是 ${DISCUSSION_CHARACTER_FIELDS.join('、')}。`)
      }
      if (conclusion.length > CHARACTER_FIELDS[field]) {
        throw invalid(`人物字段 ${field} 不能超过 ${CHARACTER_FIELDS[field]} 个字符；请先用 conclusion 精简选定结论。`, {
          field, length: conclusion.length, max: CHARACTER_FIELDS[field],
        })
      }
      const blueprint = await readCanonical(opened.work)
      const matching = (blueprint.characters || []).filter(item => item?.name === characterName)
      if (matching.length === 0) {
        throw new WorkshopError('character-not-found', `找不到现有的人物：${characterName}`)
      }
      if (matching.length > 1) {
        throw new WorkshopError('character-ambiguous', `正式人物中有多个同名人物：${characterName}，请先消除重名。`)
      }
      const characters = clone(blueprint.characters)
      const target = characters.find(item => item?.name === characterName)
      target[field] = conclusion
      const title = discussionTitle(
        source.title,
        selected,
        `${characterName} · ${field} · ${selected.label}`,
        200,
      )
      const { proposal } = await propose(workId, {
        title,
        kind: 'blueprint',
        summary: `人物「${characterName}」的 ${field} 拟按选定结论更新。`,
        rationale: `作者在讨论回复中明确选择了「${selected.label}」（${selected.id}）；此人物变更草案复制正式人物完整数组，仅改「${characterName}」的 ${field}，确认前不修改正式资料。`,
        changes: { characters },
      })
      const discussion = await appendDiscussionReturnRecord(workId, parsed, selected, conclusion, destination)
      return { destination, persisted: true, canonicalChanged: false, proposal, discussion }
    }

    throw invalid(`destination 只能是 ${DISCUSSION_DESTINATIONS.join('、')}。`)
  }

  async function getTrial(workId, trialId) {
    if (typeof trialId !== 'string' || !/^trial_[a-z0-9_]+$/.test(trialId)) throw invalid('试写 ID 无效。')
    const metas = await readTrialMetas(workId)
    const meta = metas.find(item => item.id === trialId)
    if (!meta) throw new WorkshopError('trial-not-found', `找不到试写版本：${trialId}`)
    let body = ''
    try { body = normalizeText(await readFile(trialFile(workId, trialId), 'utf8')) } catch {
      if (meta.status !== 'partial') body = ''
    }
    return { ...meta, text: body, textPreview: body.slice(0, 400) }
  }

  async function createTrial(workId, input = {}) {
    return locks.run(`blueprint:${workId}`, async () => {
      const now = nowIso()
      const id = `trial_${Date.now().toString(36)}_${randomShortId(3)}`
      const textBody = normalizeText(input.text || '')
      const meta = {
        id,
        workId,
        chapterId: input.chapterId,
        unit: ['chars', 'paragraphs', 'scenes'].includes(input.unit) ? input.unit : 'chars',
        amount: Number.isFinite(input.amount) ? input.amount : 0,
        targetChars: Number.isFinite(input.targetChars) ? input.targetChars : textBody.length,
        instruction: typeof input.instruction === 'string' ? input.instruction.slice(0, 3000) : '',
        knowledgeIds: Array.isArray(input.knowledgeIds) ? input.knowledgeIds : [],
        status: input.status === 'partial' ? 'partial' : 'draft',
        jobId: input.jobId || null,
        route: input.route || null,
        usage: input.usage || null,
        finishReason: input.finishReason || null,
        error: input.error || null,
        feedback: [],
        versionId: null,
        createdAt: now,
        updatedAt: now,
      }
      await ensureDir(trialsDir(workId))
      await writeFile(trialFile(workId, id), textBody, { encoding: 'utf8', flag: 'wx' })
      const metas = await readTrialMetas(workId)
      metas.push(meta)
      await writeTrialMetas(workId, metas)
      return { ...meta, text: textBody, textPreview: textBody.slice(0, 400) }
    })
  }

  async function addTrialFeedback(workId, trialId, input = {}) {
    return locks.run(`blueprint:${workId}`, async () => {
      const metas = await readTrialMetas(workId)
      const meta = metas.find(item => item.id === trialId)
      if (!meta) throw new WorkshopError('trial-not-found', `找不到试写版本：${trialId}`)
      if (meta.status === 'confirmed') throw new WorkshopError('trial-locked', '这条试写已确认为正文起点；如需调整，请另起一次试写。')
      const source = asObject(input, 'feedback')
      checkKeys(source, ['feedback', 'action'], 'feedback')
      const action = source.action === undefined || source.action === '' ? 'feedback' : source.action
      if (!['feedback', 'reject'].includes(action)) throw invalid('试写反馈 action 只能是 feedback 或 reject。')
      const feedback = text(source.feedback, 'feedback', 3000)
      if (action === 'feedback' && !feedback) throw invalid('请填写反馈内容。')
      const now = nowIso()
      if (feedback) meta.feedback = [...(Array.isArray(meta.feedback) ? meta.feedback : []), { text: feedback, action, at: now }].slice(-30)
      if (action === 'reject') {
        meta.status = 'rejected'
        meta.rejectedAt = now
      }
      meta.updatedAt = now
      await writeTrialMetas(workId, metas)
      return await getTrial(workId, trialId)
    })
  }

  async function confirmTrial(workId, trialId, input = {}) {
    return locks.run(`blueprint:${workId}`, async () => {
      const source = asObject(input, 'confirmation')
      const note = text(source.note, 'note', 1000)
      const trial = await getTrial(workId, trialId)
      if (trial.status === 'rejected') throw new WorkshopError('trial-rejected', '这条试写已标记弃用，不能确认为正文起点；请重新试写。')
      if (trial.status === 'partial') throw new WorkshopError('trial-incomplete', '残稿尚未写完，不能直接确认为正文起点；请重新试写或先把残稿整理为完整试写。')
      if (!trial.text.trim()) throw new WorkshopError('trial-empty', '试写正文为空，不能确认。')
      if (trial.status === 'confirmed' && trial.versionId) {
        const current = await store.getWork(workId)
        const chapter = current.chapters.find(item => item.id === trial.chapterId)
        const version = (chapter?.versions || []).find(item => item.id === trial.versionId)
        return { trial, version: version || null, chapter, versionId: trial.versionId, alreadyConfirmed: true }
      }
      const saved = await store.saveVersion(workId, trial.chapterId, trial.text, {
        kind: 'trial',
        source: `confirmed-trial:${trialId}`,
        complete: true,
        ...(trial.jobId ? { jobId: trial.jobId } : {}),
        ...(trial.route ? { route: trial.route } : {}),
        ...(trial.usage ? { usage: trial.usage } : {}),
        ...(note ? { note } : {}),
      })
      const now = nowIso()
      const metas = await readTrialMetas(workId)
      const meta = metas.find(item => item.id === trialId)
      meta.status = 'confirmed'
      meta.versionId = saved.version.id
      meta.confirmedAt = now
      meta.updatedAt = now
      if (note) meta.confirmationNote = note
      await writeTrialMetas(workId, metas)
      return {
        trial: await getTrial(workId, trialId),
        version: saved.version,
        chapter: saved.chapter,
        versionId: saved.version.id,
        alreadyConfirmed: false,
      }
    })
  }

  /** Convert interrupted trial jobs that still have streamed text into partial trials. */
  async function recoverOrphanedTrials() {
    let recovered = 0
    for (const summary of await store.listWorks()) {
      let jobs = []
      try { jobs = await store.listJobs(summary.id, 20) } catch { continue }
      for (const job of jobs) {
        if (job.mode !== 'trial' || job.trialId || job.status !== 'failed') continue
        if (job.error?.code !== 'interrupted' || typeof job.text !== 'string' || !job.text.trim()) continue
        try {
          const trial = await createTrial(summary.id, {
            chapterId: job.chapterId,
            text: job.text,
            unit: job.request?.unit,
            amount: job.request?.amount,
            targetChars: job.request?.targetChars,
            instruction: job.request?.instruction,
            knowledgeIds: job.request?.knowledgeIds || [],
            status: 'partial',
            jobId: job.jobId,
            route: job.actual || null,
            usage: job.usage || null,
            finishReason: job.attempts?.at(-1)?.finishKind || 'interrupted',
            error: job.error,
          })
          job.trialId = trial.id
          job.partialSaved = true
          await store.writeJobRecord(job)
          recovered += 1
        } catch {}
      }
    }
    return recovered
  }

  function trim(value, max) {
    return typeof value === 'string' ? value.slice(0, max) : ''
  }

  function compactAliases(value, name) {
    const raw = Array.isArray(value)
      ? value
      : (typeof value === 'string' ? value.split(/[，,、;；\r\n]+/) : [])
    const out = []
    const seen = new Set()
    const nameKey = String(name || '').toLowerCase()
    for (const item of raw) {
      if (typeof item !== 'string') continue
      const alias = item.replace(/\s+/g, ' ').trim().slice(0, CHARACTER_FIELDS.aliases)
      if (!alias) continue
      const key = alias.toLowerCase()
      if (key === nameKey || seen.has(key)) continue
      seen.add(key)
      out.push(alias)
      if (out.length >= CHARACTER_ALIAS_LIMIT) break
    }
    return out
  }

  function compactCharacter(character) {
    const name = trim(character.name, 120)
    return {
      name,
      aliases: compactAliases(character.aliases, name),
      role: trim(character.role, 200),
      identity: trim(character.identity, 600),
      desire: trim(character.desire, 800),
      need: trim(character.need, 600),
      fear: trim(character.fear, 400),
      flaw: trim(character.flaw, 400),
      arc: trim(character.arc, 800),
      voice: trim(character.voice, 600),
      relationships: trim(character.relationships, 800),
      secrets: trim(character.secrets, 600),
      source: 'author-plan',
    }
  }

  function compactKnowledge(item) {
    const source = item && typeof item === 'object' ? item : {}
    const out = { ...source }
    const limits = {
      name: 160, dimension: 60, practice: 4000, whenToUse: 2000, effect: 2000, exceptions: 2000,
      authorNote: 4000, origin: 80, actor: 40, workId: 120, workTitle: 200, feedbackId: 120,
      feedbackDecision: 30, conflictGroup: 200, evidenceWarning: 300, conditionWarning: 300,
      autoBlockedReason: 500, sourceLabel: 120,
    }
    for (const [key, max] of Object.entries(limits)) {
      if (typeof source[key] === 'string') out[key] = trim(source[key], max)
    }
    if (source.id !== undefined) out.id = source.id
    if (source.scope !== undefined) out.scope = source.scope
    if (source.status !== undefined) out.status = source.status
    out.feedbackIds = Array.isArray(source.feedbackIds)
      ? source.feedbackIds.filter(value => typeof value === 'string').slice(0, 50)
      : []
    const rawGenres = Array.isArray(source.genres)
      ? source.genres
      : (typeof source.genres === 'string' ? source.genres.split(/[，,、;；\r\n]+/) : [])
    out.genres = [...new Set(rawGenres
      .filter(value => typeof value === 'string')
      .map(value => value.replace(/\s+/g, ' ').trim().slice(0, 40))
      .filter(Boolean))].slice(0, 24)
    out.evidenceLinks = Array.isArray(source.evidenceLinks)
      ? source.evidenceLinks.filter(link => link && typeof link === 'object').slice(0, 100).map(link => ({ ...link }))
      : []
    if (Array.isArray(source.evidence)) {
      out.evidence = source.evidence.slice(0, 20).map(entry => (entry && typeof entry === 'object' ? { ...entry } : entry))
    }
    if (typeof source.autoEligible === 'boolean') out.autoEligible = source.autoEligible
    if (typeof source.needsNarrowing === 'boolean') out.needsNarrowing = source.needsNarrowing
    if (source.source && typeof source.source === 'object') out.source = { ...source.source }
    const sourceRef = source.sourceRef !== undefined ? source.sourceRef : source.source
    out.sourceRef = sourceRef && typeof sourceRef === 'object' ? { ...sourceRef } : null
    return out
  }

  /**
   * Context shared by trial and chapter generation. Selected knowledge is
   * validated here, so a trial cannot silently use disabled cards or another
   * work's private notes. Archive/style failures degrade gracefully and do not
   * block writing.
   */
  async function getWritingInputs(workId, input = {}) {
    const opened = await store.getWork(workId)
    const chapterId = input.chapterId || opened.work.selectedChapterId || opened.chapters[0]?.id
    const chapter = opened.chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const blueprint = await readCanonical(opened.work)
    const preserveAuthorText = input.preserveAuthorText === true
    const authorText = (value, limit) => preserveAuthorText && typeof value === 'string' ? value : trim(value, limit)
    const knowledgeIds = cleanKnowledgeIds(input.knowledgeIds)
    const excludedKnowledgeIds = cleanTechniqueIds(input.excludedKnowledgeIds, 100)
    const overrideExceptionIds = cleanTechniqueIds(input.overrideExceptionIds, 100)
    const excludedKnowledgeSet = new Set(excludedKnowledgeIds)
    const selectedKnowledge = []
    const pendingManualIds = []
    for (const id of knowledgeIds) {
      if (excludedKnowledgeSet.has(id) || excludedKnowledgeSet.has(`knowledge:${id}`)) continue
      let item
      try { item = await knowledge.get(id) } catch {
        pendingManualIds.push(id)
        continue
      }
      if (item.status === 'disabled') throw new WorkshopError('knowledge-disabled', `学徒知识「${item.name}」已停用，不能用于试写。`)
      if (item.scope !== 'general' && item.workId !== workId) throw new WorkshopError('knowledge-scope', `学徒知识「${item.name}」属于其他作品，不能用于本作品。`)
      selectedKnowledge.push(compactKnowledge(item))
    }
    let anchorText = ''
    let anchorTrialId = ''
    let anchorVersionId = ''
    if (typeof input.continueFromTrialId === 'string' && input.continueFromTrialId.trim()) {
      const trial = await getTrial(workId, input.continueFromTrialId.trim())
      if (trial.status !== 'confirmed') throw new WorkshopError('trial-not-confirmed', '只有作者已确认的试写才能作为正文起点续写；请先确认试写。')
      if (trial.chapterId !== chapterId) throw new WorkshopError('trial-chapter-mismatch', `试写 ${trial.id} 属于 ${trial.chapterId}，不是当前章节 ${chapterId}。`)
      if (!trial.text.trim()) throw new WorkshopError('trial-empty', '这条试写没有正文，无法续写。')
      anchorText = trial.text
      anchorTrialId = trial.id
      anchorVersionId = trial.versionId || ''
    }
    const outline = outlineFor(blueprint, chapterId)
    const approval = activeApprovals(blueprint).find(item => (item.chapterIds || []).includes(chapterId)) || null
    const ordered = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const index = ordered.findIndex(item => item.id === chapterId)
    const catalogPositionById = new Map(ordered.map((item, position) => [item.id, position]))
    const targetPosition = index >= 0 ? index : (catalogPositionById.get(chapterId) ?? -1)
    const previous = index > 0 ? ordered[index - 1] : null
    let recentText = ''
    let recentChapter = null
    if (previous) {
      try {
        const read = await store.readChapterText(workId, previous.id)
        const text = normalizeText(read.text || '').trim()
        recentText = text.slice(-2200)
        recentChapter = { id: previous.id, title: previous.title, source: read.source,
          versionId: read.versionId || (read.source === 'original' ? 'original' : ''), sourceChars: text.length,
          ...(read.source === 'original' ? { sourceDigest: read.work?.source?.processedSha256 || '' } : {}) }
      } catch {}
    }
    let archiveStyle = null
    let archiveStyleSource = null
    let archiveCoverage = ''
    let archiveTechniques = []
    try {
      const archive = await analysis.getArchive(workId, { includeDeepReads: false })
      archiveCoverage = archive?.honestNote || archive?.summary?.honestNote || ''
      const style = archive?.summary?.style
      if (style && typeof style === 'object') {
        archiveStyleSource = { capturedAt: archive.summary.generatedAt || '' }
        archiveStyle = {
          narrativeView: trim(style.narrativeView, 800),
          narratorVoice: trim(style.narratorVoice, 800),
          dialogue: trim(style.dialogue, 800),
          pacing: trim(style.pacing, 600),
          prose: trim(style.prose, 1000),
          motifs: Array.isArray(style.motifs) ? style.motifs.slice(0, 8).map(item => trim(String(item), 60)) : [],
          avoid: Array.isArray(style.avoid) ? style.avoid.slice(0, 6).map(item => trim(String(item), 300)) : [],
          lowSample: style.fingerprint?.lowSample === true,
          fingerprintNote: trim(style.fingerprint?.note, 300),
        }
      }
      if (Array.isArray(archive?.summary?.techniques)) {
        const manualArchiveIds = new Set(knowledgeIds)
        archiveTechniques = archive.summary.techniques
          .filter(item => item && typeof item === 'object'
            && (manualArchiveIds.has(trim(item.id, 120))
              || !archiveTechniqueIsFuture(item, catalogPositionById, targetPosition)))
          .slice(0, 40).map((item, index) => {
          if (!item || typeof item !== 'object') return null
          const name = trim(item.name, 160)
          if (!name) return null
          const evidence = Array.isArray(item.evidence)
            ? item.evidence.filter(entry => entry && typeof entry === 'object').slice(0, 20).map(entry => ({ ...entry }))
            : []
          const first = evidence[0] || {}
          return {
            id: trim(item.id, 120) || `archive_${index + 1}`,
            source: 'archive',
            sourceLabel: '原书参考',
            origin: 'archive',
            actor: '',
            name,
            dimension: trim(item.dimension, 60),
            practice: trim(item.practice, 4000),
            whenToUse: trim(item.whenToUse, 2000),
            exceptions: trim(item.exceptions, 2000),
            effect: trim(item.effect, 2000),
            scope: 'archive',
            workId,
            workTitle: opened.work.title || '',
            status: 'active',
            genres: [],
            conflictGroup: '',
            feedbackId: '',
            feedbackIds: [],
            evidenceLinks: [],
            evidenceWarning: '',
            autoEligible: true,
            autoBlockedReason: '',
            evidence,
            updatedAt: item.updatedAt || archive.summary.generatedAt || '',
            sourceRef: { ...first, chapterId: trim(first.chapterId, 80), quote: trim(first.quote, 1000) },
            matchPaths: [],
          }
        }).filter(Boolean)
      }
    } catch {}
    for (const id of pendingManualIds) {
      if (!archiveTechniques.some(item => item.id === id)) {
        throw new WorkshopError('knowledge-not-found', `找不到选中的学徒知识：${id}`)
      }
    }
    const outlineText = [outline?.summary, outline?.action, outline?.motivation, outline?.conflict, outline?.relationships].filter(Boolean).join(' ')
    const characterPool = blueprint.characters || []
    const relevantNames = characterPool.filter(character => character.name && outlineText.includes(character.name)).map(item => item.id)
    const selectedCharacters = preserveAuthorText ? characterPool : [...new Set([...relevantNames, ...characterPool.map(item => item.id)])]
      .map(id => characterPool.find(item => item.id === id))
      .filter(Boolean).slice(0, 8).map(compactCharacter)
    const chapterPosition = ordered.findIndex(item => item.id === chapterId) + 1
    const chapterNumber = Number(String(chapterId).replace(/^ch_/, '')) || 0
    const blueprintVolumes = blueprint.volumes || []
    const volumeById = (opened.volumes || []).find(volume => volume.id === (chapter.volumeId || chapter.volume?.id)) || null
    const rangesAt = position => position > 0 ? blueprintVolumes.filter(volume => {
      if (!volume.startChapter && !volume.endChapter) return false
      return (!volume.startChapter || position >= volume.startChapter)
        && (!volume.endChapter || position <= volume.endChapter)
    }) : []
    let matchedVolumes = []
    let volumeOutlineNotice = ''
    if (volumeById?.outlineId) {
      const linked = blueprintVolumes.find(volume => volume.id === volumeById.outlineId)
      if (linked) matchedVolumes = [linked]
      else volumeOutlineNotice = `目录卷《${volumeById.title}》关联的卷纲已不存在，请重新选择关联；不会自动改用其他卷纲。`
    } else {
      const byPosition = rangesAt(chapterPosition)
      const byId = rangesAt(chapterNumber)
      if (byPosition.length > 1) {
        volumeOutlineNotice = `当前章位于目录第 ${chapterPosition} 章，匹配到多份卷纲（${byPosition.map(volume => `第${volume.order || '?'}卷《${volume.title}》`).join('、')}）。请在目录卷头“卷纲”中明确选择关联，不会自动拼接或改写卷纲。`
      } else if (byPosition.length === 1 && byId.length === 1 && byPosition[0].id !== byId[0].id) {
        volumeOutlineNotice = `当前章 ${chapterId} 已移动到目录第 ${chapterPosition} 章，原章号范围与目录位置分别对应不同卷纲。请在目录卷头“卷纲”中明确选择关联，本次不会静默采用其中一份。`
      } else if (byPosition.length === 1) {
        matchedVolumes = byPosition
      }
    }
    const relevantVolumes = matchedVolumes
      .slice(0, 5)
      .map(volume => ({
        order: volume.order, title: authorText(volume.title, 200), startChapter: volume.startChapter, endChapter: volume.endChapter,
        summary: authorText(volume.summary, 1800), conflict: authorText(volume.conflict, 800), arc: authorText(volume.arc, 800),
        ...(preserveAuthorText ? { ending: volume.ending || '' } : {}),
      }))
    return {
      workId,
      chapterId,
      chapterTitle: chapter.title,
      chapterGoal: chapter.goal || '',
      mode: blueprint.mode,
      blueprintUpdatedAt: blueprint.updatedAt,
      positioning: Object.fromEntries(Object.entries(blueprint.positioning || {}).map(([key, value]) => [key, authorText(value, 1200)])),
      world: {
        ...Object.fromEntries(Object.keys(WORLD_FIELDS).map(key => [key, authorText(blueprint.world?.[key], 1600)])),
        custom: (Array.isArray(blueprint.world?.custom) ? blueprint.world.custom : []).map(item => ({
          title: authorText(item.title, 80), content: authorText(item.content, 1600),
        })).filter(item => item.title || item.content),
      },
      outline: {
        logline: authorText(blueprint.outline?.logline, 1000),
        mainline: authorText(blueprint.outline?.mainline, 2600),
        ending: authorText(blueprint.outline?.ending, 1800),
        plannedChapters: blueprint.outline?.plannedChapters || 0,
        remainingChapters: blueprint.outline?.remainingChapters || 0,
        notes: authorText(blueprint.outline?.notes, 1200),
      },
      volumes: relevantVolumes,
      characters: selectedCharacters,
      chapterOutline: outline ? {
        title: authorText(outline.title, 200), summary: authorText(outline.summary, 1400), goal: authorText(outline.goal, 800),
        action: authorText(outline.action, 1800), motivation: authorText(outline.motivation, 1000), conflict: authorText(outline.conflict, 1000),
        causality: authorText(outline.causality, 1400), relationships: authorText(outline.relationships, 1000),
        readerKnown: authorText(outline.readerKnown, 1000), deferredReveal: authorText(outline.deferredReveal, 1000),
        continuity: authorText(outline.continuity, 1000), constraints: authorText(outline.constraints, 1000),
        calmChapter: outline.calmChapter === true,
        ...(preserveAuthorText ? { notes: outline.notes || '' } : {}),
      } : null,
      approval: approval ? {
        approvalId: approval.id, chapterIds: approval.chapterIds, constraints: approval.constraints || '',
        note: approval.note || '', approvedAt: approval.approvedAt,
      } : null,
      selectedKnowledge,
      excludedKnowledgeIds,
      overrideExceptionIds,
      archiveStyle,
      archiveStyleSource,
      archiveTechniques,
      archiveCoverage,
      volumeOutlineNotice,
      sceneHint: blueprint.sceneHints?.[chapterId]
        ? {
            chapterId,
            action: trim(blueprint.sceneHints[chapterId].action, SCENE_HINT_FIELDS.action),
            resistance: trim(blueprint.sceneHints[chapterId].resistance, SCENE_HINT_FIELDS.resistance),
            consequence: trim(blueprint.sceneHints[chapterId].consequence, SCENE_HINT_FIELDS.consequence),
            updatedAt: blueprint.sceneHints[chapterId].updatedAt || null,
          }
        : emptySceneHint(chapterId),
      recentText,
      recentChapter,
      anchorText,
      anchorTrialId,
      anchorVersionId,
    }
  }

  return {
    planningDir,
    withProposals,
    async pendingIds(workId) {
      return (await readProposals(workId)).filter(p => p.status === 'pending').map(p => p.id)
    },
    getState,
    propose,
    resolve,
    updateCanonical,
    saveSceneHint,
    approveChapters,
    recordDiscussion,
    parseDiscussionReturn,
    applyDiscussionReturn,
    getWritingInputs,
    getTrial,
    createTrial,
    addTrialFeedback,
    confirmTrial,
    recoverOrphanedTrials,
  }
}

export const BLUEPRINT_LIMITS = Object.freeze({
  POSITIONING_FIELDS, WORLD_FIELDS, OUTLINE_STRINGS, OUTLINE_INTEGERS,
  CHARACTER_FIELDS, VOLUME_FIELDS, CHAPTER_STRINGS, WORLD_CUSTOM_FIELDS, SCENE_HINT_FIELDS,
})

export { defaultBlueprint, sanitizeChanges }
export { DISCUSSION_DESTINATIONS, DISCUSSION_CHARACTER_FIELDS }
