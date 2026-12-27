import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { WorkshopError } from './errors.js'
import {
  KeyedMutex, cleanOptionalText, clampInteger, ensureDir, normalizeText, nowIso,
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
  factions: 6000,
  history: 6000,
  notes: 6000,
})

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

const KNOWLEDGE_FIELDS = ['id', 'name', 'dimension', 'practice', 'whenToUse', 'effect', 'exceptions', 'scope', 'status']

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

function sanitizeCharacters(value) {
  if (!Array.isArray(value)) throw invalid('characters 必须是人物数组。')
  if (value.length > 60) throw invalid('characters 最多 60 个。')
  const ids = new Set()
  return value.map((raw, index) => {
    const label = `characters[${index}]`
    const object = asObject(raw, label)
    checkKeys(object, ['id', ...Object.keys(CHARACTER_FIELDS)], label)
    const out = sanitizeStringFields(object, CHARACTER_FIELDS, label, { requireAll: true })
    out.name = nonEmpty(out.name, `${label}.name`, CHARACTER_FIELDS.name)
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
  if (raw.world !== undefined) out.world = sanitizeStringFields(raw.world, WORLD_FIELDS, 'world')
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
    world: emptyStrings(WORLD_FIELDS),
    outline: { ...emptyStrings(OUTLINE_STRINGS), plannedChapters: 0, remainingChapters: 0 },
    characters: [],
    volumes: [],
    chapterOutlines: {},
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
    world: { ...base.world, ...(stored.world || {}) },
    outline: { ...base.outline, ...(stored.outline || {}) },
    characters: Array.isArray(stored.characters) ? stored.characters : [],
    volumes: Array.isArray(stored.volumes) ? stored.volumes : [],
    chapterOutlines: stored.chapterOutlines && typeof stored.chapterOutlines === 'object' ? stored.chapterOutlines : {},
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

/**
 * @param {object} deps
 * @param {ReturnType<import('./store.js').createStore>} deps.store
 * @param {object} deps.knowledge
 * @param {object} deps.analysis
 */
export function createBlueprintService({ store, knowledge, analysis }) {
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
    const existing = new Set(opened.chapters.map(item => item.id))
    for (const chapterId of wanted) {
      if (existing.has(chapterId)) continue
      const target = Number(chapterId.slice(3))
      const currentMax = opened.chapters.reduce((max, chapter) => Math.max(max, Number(chapter.id.slice(3)) || 0), 0)
      if (currentMax >= target) throw new WorkshopError('chapter-index-conflict', `无法创建 ${chapterId}：章节索引已存在更大的章号。`)
      if (target - currentMax > 300) throw new WorkshopError('chapter-range-too-large', `章纲跨度太大（需要从第 ${currentMax + 1} 章补到 ${target} 章），请先手动新增前面的章节。`)
      const bp = await readCanonical(opened.work)
      while (opened.chapters.length < target) {
        const next = opened.chapters.reduce((max, chapter) => Math.max(max, Number(chapter.id.slice(3)) || 0), 0) + 1
        const nextId = `ch_${String(next).padStart(3, '0')}`
        const outline = bp.chapterOutlines[nextId]
        const added = await store.addChapter(work.id, {
          title: outline?.title || `第${next}章`,
          ...(outline?.goal ? { goal: outline.goal } : {}),
        })
        opened = { ...opened, chapters: added.chapters }
        existing.add(added.chapter.id)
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

  async function propose(workId, input = {}) {
    return locks.run(`blueprint:${workId}`, async () => {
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
    })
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

  function compactCharacter(character) {
    return {
      name: trim(character.name, 120),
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
    }
  }

  function compactKnowledge(item) {
    const out = {}
    for (const key of KNOWLEDGE_FIELDS) {
      if (key === 'id' || key === 'scope' || key === 'status') out[key] = item[key]
      else out[key] = trim(item[key], key === 'practice' ? 1400 : 800)
    }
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
    const knowledgeIds = cleanKnowledgeIds(input.knowledgeIds)
    const selectedKnowledge = []
    for (const id of knowledgeIds) {
      let item
      try { item = await knowledge.get(id) } catch {
        throw new WorkshopError('knowledge-not-found', `找不到选中的学徒知识：${id}`)
      }
      if (item.status === 'disabled') throw new WorkshopError('knowledge-disabled', `学徒知识「${item.name}」已停用，不能用于试写。`)
      if (item.scope !== 'general' && item.workId !== workId) throw new WorkshopError('knowledge-scope', `学徒知识「${item.name}」属于其他作品，不能用于本作品。`)
      selectedKnowledge.push(compactKnowledge(item))
    }
    let anchorText = ''
    let anchorTrialId = ''
    if (typeof input.continueFromTrialId === 'string' && input.continueFromTrialId.trim()) {
      const trial = await getTrial(workId, input.continueFromTrialId.trim())
      if (trial.status !== 'confirmed') throw new WorkshopError('trial-not-confirmed', '只有作者已确认的试写才能作为正文起点续写；请先确认试写。')
      if (trial.chapterId !== chapterId) throw new WorkshopError('trial-chapter-mismatch', `试写 ${trial.id} 属于 ${trial.chapterId}，不是当前章节 ${chapterId}。`)
      if (!trial.text.trim()) throw new WorkshopError('trial-empty', '这条试写没有正文，无法续写。')
      anchorText = trial.text
      anchorTrialId = trial.id
    }
    const outline = outlineFor(blueprint, chapterId)
    const approval = activeApprovals(blueprint).find(item => (item.chapterIds || []).includes(chapterId)) || null
    const ordered = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const index = ordered.findIndex(item => item.id === chapterId)
    const previous = index > 0 ? ordered[index - 1] : null
    let recentText = ''
    let recentChapter = null
    if (previous) {
      try {
        const read = await store.readChapterText(workId, previous.id)
        recentText = normalizeText(read.text || '').slice(-2200)
        recentChapter = { id: previous.id, title: previous.title, source: read.source }
      } catch {}
    }
    let archiveStyle = null
    let archiveCoverage = ''
    let archiveTechniques = []
    try {
      const archive = await analysis.getArchive(workId, { includeDeepReads: false })
      archiveCoverage = archive?.honestNote || archive?.summary?.honestNote || ''
      const style = archive?.summary?.style
      if (style && typeof style === 'object') {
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
        archiveTechniques = archive.summary.techniques.slice(0, 3).map(item => ({
          name: trim(item.name, 160), practice: trim(item.practice, 600),
        })).filter(item => item.name)
      }
    } catch {}
    const outlineText = [outline?.summary, outline?.action, outline?.motivation, outline?.conflict, outline?.relationships].filter(Boolean).join(' ')
    const characterPool = blueprint.characters || []
    const relevantNames = characterPool.filter(character => character.name && outlineText.includes(character.name)).map(item => item.id)
    const selectedCharacters = [...new Set([...relevantNames, ...characterPool.map(item => item.id)])]
      .map(id => characterPool.find(item => item.id === id))
      .filter(Boolean).slice(0, 8).map(compactCharacter)
    const chapterNumber = Number(String(chapterId).replace(/^ch_/, '')) || 0
    const relevantVolumes = (blueprint.volumes || []).filter(volume => !chapterNumber
      || !volume.startChapter
      || (chapterNumber >= volume.startChapter && (!volume.endChapter || chapterNumber <= volume.endChapter)))
      .slice(0, 5)
      .map(volume => ({
        order: volume.order, title: trim(volume.title, 200), startChapter: volume.startChapter, endChapter: volume.endChapter,
        summary: trim(volume.summary, 1800), conflict: trim(volume.conflict, 800), arc: trim(volume.arc, 800),
      }))
    return {
      workId,
      chapterId,
      chapterTitle: chapter.title,
      chapterGoal: chapter.goal || '',
      mode: blueprint.mode,
      positioning: Object.fromEntries(Object.entries(blueprint.positioning || {}).map(([key, value]) => [key, trim(value, 1200)])),
      world: Object.fromEntries(Object.entries(blueprint.world || {}).map(([key, value]) => [key, trim(value, 1600)])),
      outline: {
        logline: trim(blueprint.outline?.logline, 1000),
        mainline: trim(blueprint.outline?.mainline, 2600),
        ending: trim(blueprint.outline?.ending, 1800),
        plannedChapters: blueprint.outline?.plannedChapters || 0,
        remainingChapters: blueprint.outline?.remainingChapters || 0,
        notes: trim(blueprint.outline?.notes, 1200),
      },
      volumes: relevantVolumes,
      characters: selectedCharacters,
      chapterOutline: outline ? {
        title: trim(outline.title, 200), summary: trim(outline.summary, 1400), goal: trim(outline.goal, 800),
        action: trim(outline.action, 1800), motivation: trim(outline.motivation, 1000), conflict: trim(outline.conflict, 1000),
        causality: trim(outline.causality, 1400), relationships: trim(outline.relationships, 1000),
        readerKnown: trim(outline.readerKnown, 1000), deferredReveal: trim(outline.deferredReveal, 1000),
        continuity: trim(outline.continuity, 1000), constraints: trim(outline.constraints, 1000),
        calmChapter: outline.calmChapter === true,
      } : null,
      approval: approval ? {
        approvalId: approval.id, chapterIds: approval.chapterIds, constraints: approval.constraints || '',
        note: approval.note || '', approvedAt: approval.approvedAt,
      } : null,
      selectedKnowledge,
      archiveStyle,
      archiveTechniques,
      archiveCoverage,
      recentText,
      recentChapter,
      anchorText,
      anchorTrialId,
    }
  }

  return {
    planningDir,
    getState,
    propose,
    resolve,
    updateCanonical,
    approveChapters,
    recordDiscussion,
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
  CHARACTER_FIELDS, VOLUME_FIELDS, CHAPTER_STRINGS,
})

export { defaultBlueprint, sanitizeChanges }
