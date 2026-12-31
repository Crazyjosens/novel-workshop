import { createHash } from 'node:crypto'
import MiniSearch from '../vendor/minisearch/index.js'
import { createContextLog } from './context-log.js'
import { WorkshopError, errorText } from './errors.js'
import { buildWritingPrompt, renderWritingContextBlock, SYSTEM_PROMPT, writingTaskInput } from './generate.js'
import { buildSceneBrief, renderCraftGuidance } from './craft.js'
import { reconcileCharacters } from './generated/characters.js'
import { reconcileForeshadowing, selectOpenThreads } from './generated/foreshadowing.js'
import { selectTechniques } from './generated/select-techniques.js'
import { toTechniqueCandidate } from './knowledge.js'
import { MATERIAL_TYPE_LABELS, normalizeReferenceRequests } from './notes.js'
import { clampInteger, cleanTechniqueIds, normalizeText, nowIso, searchTokens } from './util.js'

export { searchTokens }
export { CONTEXT_LOG_LIMIT } from './context-log.js'

export const DEFAULT_CONTEXT_CHARS = 16000

export function contextPromptPreview(prompt) {
  const text = prompt.slice(0, 16000)
  return { prompt: text, promptTruncated: text.length < prompt.length, promptPreviewChars: text.length }
}

function oneLine(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function aliasTokens(character) {
  const tokens = []
  const aliasValues = Array.isArray(character?.aliases)
    ? character.aliases
    : (typeof character?.aliases === 'string' ? character.aliases.split(/[，,、；;\s]+/) : [])
  for (const value of [character?.name, ...aliasValues]) {
    const alias = String(value || '').trim()
    if (alias.length >= 2 && alias.length <= 24) tokens.push(alias)
  }
  for (const field of [character.identity, character.role]) {
    if (typeof field !== 'string') continue
    for (const piece of field.split(/[，,、；;。./／()（）\s]+/)) {
      const value = piece.trim()
      if (value.length >= 2 && value.length <= 12 && !['主角', '配角', '反派', '男主', '女主', '主要人物', '次要人物'].includes(value)) tokens.push(value)
    }
  }
  return [...new Set(tokens)]
}

function knowledgeText(item) {
  if (!item) return ''
  if (typeof item === 'string') return oneLine(item, 260)
  return oneLine(item.fact || item.text || item.knowledge || '', 260)
}

function snapshotPromptLine(snapshot) {
  const fields = snapshot?.fields && typeof snapshot.fields === 'object' ? snapshot.fields : {}
  const valueOf = key => promptText(snapshot?.[key] ?? fields[key]?.value)
  const parts = []
  const origin = snapshot?.lastSeen
    ? `${snapshot.lastSeen.chapterId || ''}${snapshot.lastSeen.versionId ? `/${snapshot.lastSeen.versionId}` : ''}`
    : [snapshot?.chapterId, snapshot?.versionId].filter(Boolean).join('/')
  parts.push(`${snapshot?.name || '未命名人物'}${origin ? `（最近依据 ${origin}）` : ''}`)
  for (const [key, label] of [
    ['goal', '目标'], ['location', '位置'], ['emotion', '情绪'], ['state', '状态'], ['relationships', '关系'],
  ]) {
    const value = valueOf(key)
    if (value) parts.push(`${label}：${value}`)
  }
  const cleared = Array.isArray(snapshot?.clearedFields) ? snapshot.clearedFields : []
  const unrecorded = Array.isArray(snapshot?.unrecordedFields) ? snapshot.unrecordedFields : []
  if (cleared.length > 0) parts.push(`已明确清除：${cleared.join('、')}`)
  if (unrecorded.length > 0) parts.push(`未记录：${unrecorded.join('、')}`)
  if (snapshot?.ambiguous) parts.push(`姓名/别名有歧义，待作者确认${snapshot.candidateNames?.length ? `（候选：${snapshot.candidateNames.join('、')}）` : ''}`)
  if (snapshot?.needsVerification) parts.push('有旧版本记忆待核，未当作已生效事实')
  return `· ${parts.join('；')}`
}

function threadPromptLine(thread) {
  if (!thread) return ''
  const status = thread.status === 'resolved' ? '已回收' : thread.status === 'deferred' ? '暂缓' : '未收束'
  const paths = [thread.firstChapterId, thread.latestChapterId].filter(Boolean)
  const span = paths.length > 1 ? `${paths[0]}→${paths[paths.length - 1]}` : (paths[0] || '')
  const bits = [`· [${thread.threadId || '未编号'} · ${status}${span ? ` · ${span}` : ''}] ${promptText(thread.text)}`]
  if (thread.plannedReveal) bits.push(`预计兑现：${promptText(thread.plannedReveal)}`)
  if (thread.resolvedAt) bits.push(`回收于：${promptText(thread.resolvedAt)}`)
  if (thread.needsVerification) bits.push('待核（存在版本不匹配记录，未当作当前事实）')
  return bits.join('；')
}

function parseGenres(value) {
  const source = Array.isArray(value) ? value : String(value || '').split(/[，,、;；/|]+/)
  return [...new Set(source.map(item => String(item || '').trim()).filter(Boolean))].slice(0, 12)
}

function techniqueKey(item) {
  return `${item?.source || 'knowledge'}:${item?.id || ''}`
}

function techniqueSourceLabel(item) {
  if (item?.source === 'feedback') return '作者已确认的改稿经验'
  if (item?.source === 'archive') return '原书参考'
  if (item?.scope === 'work') return '本书写法'
  return '通用经验'
}

function techniquePromptLine(item) {
  const label = techniqueSourceLabel(item)
  const bits = [`· ${item.name}（${label}；${item.dimension || '其他'}）`]
  if (item.practice) bits.push(`做法：${promptText(item.practice)}`)
  if (item.whenToUse) bits.push(`适用：${promptText(item.whenToUse)}`)
  if (item.exceptions) bits.push(`例外：${promptText(item.exceptions)}${item.overrideException ? '（作者本次已明确覆盖此例外）' : ''}`)
  return bits.join('；')
}

const REFERENCE_BLOCK_TITLES = Object.freeze({
  requirement: '作者从讨论带回的本次要求（仅本次）',
  reference: '本次灵感/素材引用（仅本次任务，不是正式设定）',
})

const REFERENCE_HEADERS = Object.freeze({
  requirement: '以下内容由作者从讨论带回，仅用于本次任务。不会自动写入正式设定或长期记忆，也不覆盖作者本次要求；若与作者本次写作补充要求同时出现，以后者为准。',
  reference: '以下内容为作者本次选入的灵感/素材引用，仅供本次任务参考，不是正式设定。不会自动写入正式设定或长期记忆，也不覆盖作者本次要求。',
})

const SOURCE_TYPE_LABELS = Object.freeze({
  manual: '手记',
  selection: '选段',
  discussion: '讨论',
  external: '外部资料',
  note: '灵感便笺',
  import: '导入',
})

function referenceSourceLabel(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return ''
  const label = typeof source.label === 'string' ? source.label.trim() : ''
  if (label) return label
  if (typeof source.type !== 'string' || !source.type.trim()) return ''
  return SOURCE_TYPE_LABELS[source.type] || source.type
}

function referenceSourceLine(source, sourceWorkId) {
  const raw = source && typeof source === 'object' && !Array.isArray(source) ? source : {}
  const parts = [SOURCE_TYPE_LABELS[raw.type] || raw.type || '手记']
  if (raw.label) parts.push(`出处：${raw.label}`)
  if (raw.workTitle && raw.workId) parts.push(`作品：${raw.workTitle}（${raw.workId}）`)
  else if (raw.workTitle) parts.push(`作品：${raw.workTitle}`)
  else if (raw.workId) parts.push(`作品 ID：${raw.workId}`)
  if (sourceWorkId && raw.workId !== sourceWorkId) parts.push(`便笺所在作品：${sourceWorkId}`)
  if (raw.chapterTitle && raw.chapterId) parts.push(`章节：${raw.chapterTitle}（${raw.chapterId}）`)
  else if (raw.chapterTitle) parts.push(`章节：${raw.chapterTitle}`)
  else if (raw.chapterId) parts.push(`章节：${raw.chapterId}`)
  if (raw.versionLabel || raw.versionId) {
    parts.push(`版本：${raw.versionLabel && raw.versionId ? `${raw.versionLabel}（${raw.versionId}）` : (raw.versionLabel || raw.versionId)}`)
  }
  if (raw.dirty === true) parts.push('来源为未保存草稿或选段')
  if (raw.url) parts.push(`链接：${raw.url}`)
  if (raw.capturedAt) parts.push(`记录时间：${raw.capturedAt}`)
  return parts.filter(Boolean).join('；')
}

function referencePromptItem(item, index) {
  const title = item.title || (item.kind === 'excerpt' ? '未命名摘录' : '未命名便笺')
  const typeLabel = item.kind === 'excerpt'
    ? '摘录'
    : (MATERIAL_TYPE_LABELS[item.materialType] || item.materialType || '未分类')
  const typeCode = item.kind === 'excerpt' || !item.materialType ? '' : `（${item.materialType}）`
  return [
    `[${index + 1}] 标题：${title}`,
    `类型：${typeLabel}${typeCode}`,
    `来源：${referenceSourceLine(item.source, item.sourceWorkId)}`,
    '正文：',
    item.text || '',
  ].join('\n')
}

function unresolvedReferenceItems(references, reason) {
  try {
    return normalizeReferenceRequests(references, { wholeItems: true }).map((reference, index) => {
      if (reference.kind === 'invalid') {
        return {
          id: reference.id || `invalid_${index + 1}`,
          kind: 'invalid', role: reference.role || 'reference', noteId: '', sourceWorkId: '',
          title: '', materialType: '', source: {}, status: 'invalid', chars: 0, preview: '',
          reason: reference.reason || '引用请求无效。',
        }
      }
      if (reference.kind === 'note') {
        return {
          id: `note:${reference.workId || ''}:${reference.noteId}`,
          kind: 'note', role: reference.role, noteId: reference.noteId, sourceWorkId: reference.workId || '',
          title: '', materialType: '', source: { type: 'manual' },
          status: 'not-included', chars: 0, preview: '', reason,
        }
      }
      const text = String(reference.text || '')
      return {
        id: reference.id || `excerpt_${index + 1}`,
        kind: 'excerpt', role: reference.role, noteId: '', sourceWorkId: '',
        title: reference.title || '', materialType: '', source: reference.source || { type: 'manual' },
        status: 'not-included', chars: text.length, preview: oneLine(text, 160), reason,
      }
    })
  } catch {
    return []
  }
}

function usageStatus(status) {
  const table = {
    selected: 'included', excluded: 'excluded', inactive: 'inactive', 'out-of-scope': 'out-of-scope',
    duplicate: 'duplicate', exception: 'exception-blocked', counterexample: 'counterexample',
    'no-match': 'no-match', optional: 'optional-conflict', trimmed: 'trimmed-budget',
  }
  return table[status] || status || 'no-match'
}


function promptText(value) {
  return String(value || '').replace(/\s+/gu, ' ').trim()
}

function materialSource(item = {}) {
  const source = item.source && typeof item.source === 'object' ? item.source : (item.sourceRef || item)
  return {
    ...(item.id ? { id: item.id } : {}),
    ...(item.factId ? { factId: item.factId } : {}),
    ...(item.character ? { character: item.character } : {}),
    ...(item.mode ? { mode: item.mode } : {}),
    ...(source.workId || item.workId || item.sourceWorkId ? { workId: source.workId || item.workId || item.sourceWorkId } : {}),
    ...(source.chapterId || item.chapterId ? { chapterId: source.chapterId || item.chapterId } : {}),
    ...(source.versionId || item.versionId ? { versionId: source.versionId || item.versionId } : {}),
    ...(source.capturedAt ? { capturedAt: source.capturedAt } : {}),
    ...(source.url ? { url: source.url } : {}),
    ...(item.updatedAt ? { updatedAt: item.updatedAt } : {}),
  }
}

function sourceLabel(source) {
  return [source.chapterId, source.versionId, source.factId || source.id].filter(Boolean).join('/')
}

function evidenceLine(item) {
  const origin = sourceLabel(materialSource(item))
  const quote = item.quote ? `（${item.verified ? '原文引句' : '引句待核'}：“${promptText(item.quote)}”）` : ''
  return `·${origin ? ` [${origin}]` : ''} ${promptText(item.text || item.fact)}${quote}`
}

function createMaterialPacker(budgetChars) {
  let remaining = budgetChars
  const groups = []
  function group(key, title, reason, options = {}) {
    const block = { key, title, reason, kind: options.kind || 'retrieved',
      prefix: options.prefix || '', separator: options.separator || '\n', items: [], accepted: [], chars: 0 }
    groups.push(block)
    return block
  }
  function add(block, text, source, options = {}) {
    const item = { block, text, source, status: text ? 'selected' : 'filtered', ...options }
    block.items.push(item)
    return item
  }
  function take(item, required = false) {
    if (item.status !== 'selected') return
    const { block, text } = item
    const chars = block.accepted.length
      ? block.separator.length + text.length
      : 2 + renderWritingContextBlock(block.title, block.prefix + text).length
    if (!required && chars > remaining) {
      item.status = 'trimmed-budget'
      item.reason = '剩余提示预算不足以装入整条'
      return
    }
    remaining -= chars
    block.chars += chars
    block.accepted.push(item)
    item.status = 'included'
  }
  function finish() {
    return {
      blocks: groups.filter(block => block.accepted.length).map(block => ({
        key: block.key, title: block.title,
        text: block.prefix + block.accepted.map(item => item.text).join(block.separator),
      })),
      manifest: groups.filter(block => block.items.length).map(block => {
        const { key, title, kind, items, accepted, chars } = block
        const reasons = new Map()
        for (const item of items) {
          if (item.status === 'included') continue
          const reason = item.reason || '没有可用正文'
          const detail = reasons.get(reason) || { reason, count: 0, sources: [] }
          detail.count += 1
          detail.sources.push(item.source)
          reasons.set(reason, detail)
        }
        const budgetOmitted = items.filter(item => item.status === 'trimmed-budget').length
        const selected = accepted.length + budgetOmitted
        const omitted = items.length - accepted.length
        return {
          key, title, kind, chars, available: items.filter(item => item.available !== false).length,
          selected, included: accepted.length, partial: 0, omitted, budgetOmitted,
          wholeBlockUnused: accepted.length === 0,
          status: accepted.length ? (omitted ? 'partial' : 'included') : (budgetOmitted ? 'trimmed-budget' : 'omitted'),
          reason: budgetOmitted ? `${block.reason}；${budgetOmitted} 条因预算未装入` : block.reason,
          preview: oneLine(accepted[0]?.text, 160),
          items: accepted.map(item => ({
            source: item.source,
            ...(item.summary || { text: item.text }),
            ...(item.reason ? { reason: item.reason } : {}),
          })),
          omissions: [...reasons.values()],
        }
      }),
    }
  }
  return { group, add, take, finish, remaining: () => remaining }
}

const MEMORY_TYPE_LABELS = Object.freeze({
  summary: 'summary', events: '事件', timeline: '时间线', worldFacts: '世界事实',
  foreshadowing: '伏笔', reveals: '已揭晓', unresolved: '未解决',
})
const THREAD_STATUS_LABELS = { open: '未收束', deferred: '暂缓', resolved: '已回收' }

function buildMemoryIndex(records, threads) {
  const docs = []
  for (const record of records) {
    const chapterId = record.chapterId
    const title = record.title || chapterId
    const versionId = record.versionId || ''
    const base = { chapterId, title, versionId, order: record.order || 0 }
    if (record.summary) docs.push({ ...base, id: `${chapterId}:summary`, type: 'summary', text: record.summary })
    for (const type of ['events', 'timeline', 'worldFacts', 'reveals', 'unresolved']) {
      for (const item of record[type] || []) {
        if (!item || item.valid === false || item.associationPending || typeof item.text !== 'string') continue
        docs.push({
          ...base,
          id: `${chapterId}:${versionId}:${type}:${docs.length}`,
          itemId: item.id || '',
          type,
          text: item.text,
          meta: [item.status === 'resolved' ? '已收束' : item.status === 'open' ? '未收束' : '', item.time || ''].join(' '),
          ...(item.source?.quote ? { quote: item.source.quote, verified: item.source.verified === true } : {}),
        })
      }
    }
  }
  for (const thread of threads) {
    const current = thread.events.findLast(event => event.valid)
    if (!current) continue
    const threadState = {
      threadId: thread.threadId, status: thread.status, resolvedAt: thread.resolvedAt,
      needsVerification: thread.needsVerification,
      chapterId: current.chapterId, versionId: current.versionId,
    }
    for (const event of thread.events) {
      if (!event.valid) continue
      docs.push({
        id: `thread:${docs.length}`, itemId: event.id, chapterId: event.chapterId, title: event.chapterTitle,
        versionId: event.versionId, order: event.order, type: 'foreshadowing', text: event.text,
        quote: event.quote, verified: event.source?.verified === true, threadState,
      })
    }
  }
  return docs
}

function searchMemory(records, query, options = {}) {
  const validRecords = records.filter(record => record && record.valid !== false
    && (record.expectedVersionId === undefined || record.versionId === record.expectedVersionId))
  const docs = buildMemoryIndex(validRecords, options.threads || reconcileForeshadowing(validRecords).threads)
  if (docs.length === 0) return []
  const mini = new MiniSearch({
    fields: ['text', 'quote', 'title', 'meta'],
    storeFields: ['itemId', 'chapterId', 'title', 'versionId', 'order', 'type', 'text', 'quote', 'verified', 'threadState'],
    tokenize: searchTokens,
  })
  mini.addAll(docs)
  let hits = []
  try {
    hits = mini.search(query, {
      boost: { text: 2.2, quote: 1.4, title: 1.1, meta: 1.2 },
      fuzzy: 0.1,
      prefix: false,
      combineWith: 'OR',
    })
  } catch {}
  const excludeChapters = new Set(options.excludeChapters || [])
  const excludeTypes = new Set(options.excludeTypes || [])
  const out = []
  const eligible = hits.filter(hit => !excludeChapters.has(hit.chapterId)
    && !excludeTypes.has(hit.type) && !excludeTypes.has(MEMORY_TYPE_LABELS[hit.type]))
  const topScore = Number(eligible[0]?.score) || 0
  const minScore = topScore * (Number.isFinite(options.minRelative) ? options.minRelative : 0.45)
  for (const hit of eligible) {
    if ((Number(hit.score) || 0) < minScore) continue
    const { chapterId: statusChapterId, versionId: statusVersionId, ...threadState } = hit.threadState || {}
    out.push({
      id: hit.itemId || hit.id, chapterId: hit.chapterId, title: hit.title, versionId: hit.versionId,
      type: MEMORY_TYPE_LABELS[hit.type], typeKey: hit.type, text: hit.text, quote: hit.quote || '',
      verified: hit.verified === true,
      ...(hit.threadState ? { ...threadState, statusSource: { chapterId: statusChapterId, versionId: statusVersionId } } : {}),
      score: Math.round(hit.score * 100) / 100,
    })
    if (out.length >= (options.limit || 5)) break
  }
  return out
}

export function createContextService({ store, blueprint, memory, knowledge, models, notes }) {
  const log = createContextLog(store)

  async function contextBudget(options = {}) {
    let route = options.route || null
    let contextWindow = null
    let source = 'default'
    try {
      // A single-call write override must also size the context for that
      // request; otherwise the preview and sent prompt could use different
      // budgets and smaller-window models would be over-packed.
      route ||= await models.resolveRoute('write', { modelOverride: options.modelOverride })
      const info = typeof models.resolveModelInfo === 'function'
        ? await models.resolveModelInfo(route.provider, route.model)
        : null
      if (Number.isFinite(info?.contextWindow) && info.contextWindow > 0) {
        contextWindow = info.contextWindow
        source = 'model-context-window'
      }
    } catch {}
    const maxInputChars = contextWindow
      ? clampInteger(contextWindow * 0.28, 1, 60000, DEFAULT_CONTEXT_CHARS)
      : DEFAULT_CONTEXT_CHARS
    return {
      route: route ? { provider: route.provider, model: route.model, source: route.source } : null,
      contextWindow, maxInputChars, source,
    }
  }

  /**
   * Assemble the writing context. Fixed canonical sections come from the
   * existing blueprint inputs; only a small number of scene-matched memories
   * and techniques are retrieved from older chapters / the knowledge library.
   */
  async function build(input = {}) {
    const workId = String(input.workId || '')
    const opened = await store.getWork(workId)
    const work = opened.work
    const ordered = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const chapterId = input.chapterId || work.selectedChapterId || ordered[0]?.id
    let chapter = ordered.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const directoryIndex = ordered.findIndex(item => item.id === chapterId)
    const targetOrder = Number(chapter.order) || directoryIndex + 1
    const contextWarnings = []
    const manualIds = cleanTechniqueIds(input.knowledgeIds, 16)
    const excludedIds = cleanTechniqueIds(input.excludedKnowledgeIds, 100)
    const overrideIds = cleanTechniqueIds(input.overrideExceptionIds, 100)

    let planning = null
    let planningError = null
    if (blueprint) {
      try {
        planning = await blueprint.getWritingInputs(workId, {
          chapterId,
          preserveAuthorText: true,
          knowledgeIds: manualIds,
          excludedKnowledgeIds: excludedIds,
          continueFromTrialId: input.continueFromTrialId || '',
        })
      } catch (error) {
        planningError = error
      }
    }
    if (planningError) {
      throw planningError instanceof WorkshopError
        ? planningError
        : new WorkshopError('planning-context-unreadable', errorText(planningError))
    }

    const read = await store.readChapterText(workId, chapterId, { opened })
    chapter = read.chapter || chapter
    const baseText = normalizeText(read.text || '')
    const outline = planning?.chapterOutline || {}
    const task = writingTaskInput(input)
    const { instruction } = task

    let priorRecords = []
    try {
      priorRecords = memory ? await memory.priorRecordsFor(workId, chapterId, { opened, batchId: input.batchId || '' }) : []
    } catch {}

    const sourceTag = input.batchId ? '本批次工作记忆（未验收）' : '正式记忆'
    const recentRecords = priorRecords.slice(-2)
    const recentWindow = new Set(recentRecords.map(item => item.chapterId))
    const bodyFocus = baseText.length <= 16000 ? baseText : [baseText.slice(0, 8000), baseText.slice(-8000)].join('\n')
    const sceneFields = [
      chapter.title, chapter.goal, outline.title, outline.summary, outline.goal, outline.action,
      outline.motivation, outline.conflict, outline.causality, outline.relationships,
      outline.readerKnown, outline.deferredReveal,
    ]
    // 承接说明常提到上一场戏，不用于本章技法筛选。
    const sceneText = continuity => [...sceneFields, continuity, outline.constraints, instruction].filter(Boolean).join('\n')
    const focusText = sceneText(outline.continuity)
    const techniqueFocusText = sceneText()

    // Reconcile the same valid, directory-ordered history for both foreshadowing
    // and character knowledge. Invalid/version-mismatched records are excluded by
    // priorRecordsFor and never become facts for an earlier chapter.
    let characterLedger = { characters: [], readerKnown: [], objectiveFacts: [], warnings: [], ambiguities: [] }
    try {
      characterLedger = reconcileCharacters(priorRecords, {
        blueprintCharacters: Array.isArray(planning?.characters) ? planning.characters : [],
        targetChapterId: chapterId,
        targetOrder,
      })
    } catch (error) {
      contextWarnings.push(`人物认知台账未能合并：${oneLine(errorText(error), 120)}`)
    }
    let foreshadowLedger = { threads: [], byId: {}, warnings: [] }
    try {
      foreshadowLedger = reconcileForeshadowing(priorRecords)
    } catch (error) {
      contextWarnings.push(`伏笔状态未能合并：${oneLine(errorText(error), 120)}`)
    }
    const snapshotByName = new Map((characterLedger.characters || []).filter(item => item?.name).map(item => [item.name, item]))
    const planCharacters = Array.isArray(planning?.characters) ? planning.characters : []
    const allCharacters = planCharacters.map(character => {
      const snapshot = snapshotByName.get(character.name)
      const aliases = [...new Set([
        ...(Array.isArray(character.aliases) ? character.aliases : (typeof character.aliases === 'string' ? character.aliases.split(/[，,、；;\s]+/) : [])),
        ...(Array.isArray(snapshot?.aliases) ? snapshot.aliases : []),
      ].map(value => String(value || '').trim()).filter(Boolean))]
      return { ...character, aliases, identitySource: 'author-plan' }
    })
    for (const snapshot of characterLedger.characters || []) {
      if (!snapshot?.name || allCharacters.some(item => item.name === snapshot.name)) continue
      allCharacters.push({
        name: snapshot.name, aliases: snapshot.aliases || [], role: '', identity: '',
        desire: '', need: '', fear: '', flaw: '', arc: '', voice: '', secrets: '',
        relationships: '', identitySource: 'memory-only',
      })
    }
    // Character relevance + explicit alias expansion (canonical name + aliases).
    const aliasExpansions = []
    const mentioned = []
    for (const character of allCharacters) {
      if (!character?.name) continue
      let hit = focusText.includes(character.name)
      let aliasHit = false
      for (const alias of aliasTokens(character)) {
        if (alias === character.name) continue
        if (focusText.includes(alias)) {
          aliasHit = true
          aliasExpansions.push({ alias, name: character.name })
          break
        }
      }
      if (hit || aliasHit) mentioned.push(character)
    }
    const mainCharacters = allCharacters.filter(item => /主角|男主|女主/.test(item.role || ''))
    const memoryOnly = allCharacters.filter(item => item.identitySource === 'memory-only')
    const fallbackCharacters = mainCharacters.length > 0
      ? mainCharacters.slice(0, 2).concat(allCharacters.slice(0, 1))
      : (allCharacters[0] ? [allCharacters[0]] : memoryOnly.slice(0, 2))
    const selectedCharacters = (mentioned.length > 0 ? mentioned : fallbackCharacters)
      .filter((item, index, list) => list.findIndex(other => other.name === item.name) === index)
    if (planning) planning.characters = selectedCharacters.filter(item => item.identitySource !== 'memory-only')
    const relevantNames = selectedCharacters.map(item => item.name).filter(Boolean)
    const characterSnapshots = relevantNames.map(name => snapshotByName.get(name)).filter(Boolean)
    const readerKnown = Array.isArray(characterLedger.readerKnown) ? characterLedger.readerKnown : []
    const objectiveFacts = Array.isArray(characterLedger.objectiveFacts) ? characterLedger.objectiveFacts : []
    let openForeshadowing = []
    try {
      openForeshadowing = selectOpenThreads(foreshadowLedger.threads || [], {
        targetOrder, targetChapterId: chapterId, focusText, bodyText: bodyFocus, limit: 8,
      })
    } catch (error) {
      contextWarnings.push(`伏笔筛选未能完成：${oneLine(errorText(error), 120)}`)
    }
    for (const warning of characterLedger.warnings || []) {
      if (warning) contextWarnings.push(String(warning))
    }
    for (const warning of foreshadowLedger.warnings || []) {
      if (warning) contextWarnings.push(warning.message || String(warning))
    }
    const ambiguousSnapshots = characterSnapshots.filter(item => item.ambiguous)
    if (ambiguousSnapshots.length > 0) {
      contextWarnings.push(`人物姓名/别名有待确认：${ambiguousSnapshots.map(item => `${item.name}${item.candidateNames?.length ? `（${item.candidateNames.join('、')}）` : ''}`).join('；')}。未把歧义认知当作确定事实。`)
    }
    const unverifiedSnapshots = characterSnapshots.filter(item => item.needsVerification)
    if (unverifiedSnapshots.length > 0) {
      contextWarnings.push(`以下人物含未匹配当前版本的旧记忆，已标待核而未当作事实：${unverifiedSnapshots.map(item => item.name).join('、')}。`)
    }
    let query = focusText
    if (aliasExpansions.length > 0) query += '\n' + aliasExpansions.map(item => item.name).join(' ')

    // Build one candidate pool from archive techniques, active knowledge and
    // author-confirmed revision lessons. The TS selector decides what is
    // actually relevant to this scene; nothing is padded to a fixed top three.
    const manualSet = new Set(manualIds)
    const candidateMap = new Map()
    const addCandidate = (raw, extra = {}) => {
      if (!raw || !raw.id) return
      const candidate = { ...raw, ...extra }
      const key = techniqueKey(candidate)
      const existing = candidateMap.get(key)
      if (existing) {
        existing.matchPaths = [...new Set([...(existing.matchPaths || []), ...(candidate.matchPaths || [])])]
        if (Number.isFinite(candidate.score)) existing.score = Math.max(Number(existing.score) || 0, candidate.score)
        return
      }
      candidateMap.set(key, candidate)
    }
    for (const item of planning?.selectedKnowledge || []) {
      let mapped = item
      try { mapped = toTechniqueCandidate(item) } catch {}
      addCandidate(mapped, { matchPaths: ['manual'] })
    }
    if (knowledge && typeof knowledge.get === 'function') {
      for (const id of new Set([...excludedIds, ...overrideIds])) {
        if ([...candidateMap.values()].some(item => item.id === id)) continue
        try { addCandidate(toTechniqueCandidate(await knowledge.get(id)), { matchPaths: ['specified'] }) } catch {}
      }
    }
    for (const raw of planning?.archiveTechniques || []) addCandidate(raw)

    const chapterOrder = targetOrder
    const focusMentionsOpening = /(开篇|开局|第一章|首章)/.test([chapter.title, outline.title, chapter.goal, instruction].filter(Boolean).join('\n'))
    let searchedKnowledge = []
    if (knowledge && query.trim()) {
      try {
        searchedKnowledge = await knowledge.search({
          workId, status: 'active', query: query.slice(0, 800), limit: 80, forSelection: true,
        })
      } catch {}
    }
    for (const raw of searchedKnowledge) {
      if (!raw || !raw.id) continue
      let mapped
      try { mapped = toTechniqueCandidate(raw) } catch { continue }
      mapped.score = Number(raw._score) || 0
      mapped.matchPaths = ['search']
      if (chapterOrder > 1 && !focusMentionsOpening && !manualSet.has(mapped.id)
        && /(开篇|开局|第一章|首章)/.test(`${mapped.name || ''}${mapped.whenToUse || ''}`)) continue
      addCandidate(mapped)
    }
    const sceneGenres = parseGenres(planning?.positioning?.genre)
    const selection = selectTechniques({
      scene: {
        workId, chapterId,
        title: [chapter.title, outline.title].filter(Boolean).join(' '),
        goal: [chapter.goal, outline.goal].filter(Boolean).join(' '),
        instruction, focusText: techniqueFocusText, genres: sceneGenres,
      },
      candidates: [...candidateMap.values()],
      selectedIds: manualIds,
      excludedIds,
      overrideExceptionIds: overrideIds,
      maxAutomatic: 6,
    })
    let sceneBrief = null
    if (planning) {
      planning.selectedTechniques = selection.selected
      const craftInput = {
        mode: planning.mode,
        chapterId,
        chapterOrder,
        isOpening: chapterOrder === 1,
        chapterOutline: planning.chapterOutline || {},
        characters: selectedCharacters.filter(item => item.identitySource !== 'memory-only'),
        characterSnapshots,
        objectiveFacts,
        foreshadowing: openForeshadowing,
        readerKnown,
        sceneHint: planning.sceneHint || null,
        chapterGoal: chapter.goal || '',
        previousContext: recentRecords.length > 0
          ? `${recentRecords[recentRecords.length - 1].chapterId}：${recentRecords[recentRecords.length - 1].summary || ''}`
          : '',
        instruction,
      }
      sceneBrief = buildSceneBrief(craftInput)
      planning.sceneBrief = sceneBrief
      planning.craftGuidance = renderCraftGuidance({ ...craftInput, memoryInBlocks: true })
    }

    const unresolved = []
    for (const record of priorRecords) {
      for (const item of record.unresolved || []) {
        if (item?.text && item.valid !== false && !item.associationPending) unresolved.push({ ...item, chapterId: record.chapterId, versionId: record.versionId })
      }
    }


    const referenceMaxItems = 12
    const referenceMaxChars = 6000
    // Every attempt uses the same source versions and resolved references.
    let resolvedReferences = { items: [], maxItems: referenceMaxItems, maxChars: referenceMaxChars }
    const referenceResolutionWarnings = []
    if (input.references?.length) {
      try {
        if (!notes?.resolveReferences) throw new Error('便笺引用服务未加载')
        resolvedReferences = await notes.resolveReferences(workId, input.references, {
          maxItems: referenceMaxItems, maxChars: referenceMaxChars, wholeItems: true,
        })
      } catch (error) {
        const reason = `引用未能解析：${oneLine(errorText(error), 160)}`
        referenceResolutionWarnings.push(reason)
        resolvedReferences.items = unresolvedReferenceItems(input.references, reason)
      }
    }
    const baseSource = {
      workId, chapterId, versionId: read.versionId || (read.source === 'original' ? 'original' : ''),
      ...(read.source === 'original' ? { sourceDigest: work.source?.processedSha256 || '' } : {}),
    }
    const fixedPlanning = planning ? { ...planning, craftGuidance: '', archiveStyle: null } : null
    const archiveSections = []
    if (planning?.archiveStyle) buildWritingPrompt({
      work: { title: work.title }, chapter: { title: chapter.title }, targetChars: input.targetChars,
      planning: { archiveStyle: planning.archiveStyle }, fixedSections: archiveSections,
    })
    const archiveStyleSection = archiveSections.find(section => section.key === 'archiveStyle')
    const focusTokens = new Set(searchTokens(query))
    const evidencePriority = item => {
      const text = [item.text || item.fact, item.quote, item.factId].filter(Boolean).join(' ')
      let matches = 0
      for (const token of new Set(searchTokens(text))) if (focusTokens.has(token)) matches += 1
      return matches * (ordered.length + 1) + (Number(item.order) || 0)
    }
    const chosenThreadIds = new Set(openForeshadowing.map(thread => thread.threadId))
    const otherOpenThreads = (foreshadowLedger.threads || [])
      .filter(thread => ['open', 'deferred'].includes(thread.status) && !chosenThreadIds.has(thread.threadId))
    const threadEvidenceKey = item => JSON.stringify([item.chapterId, item.versionId, item.id, promptText(item.text)])
    const recentUnresolvedEvidence = new Set(unresolved.slice(-8).map(threadEvidenceKey))
    const currentThreadEvidence = new Set(openForeshadowing.flatMap(thread => thread.events || [])
      .filter(event => event.valid).map(threadEvidenceKey))
    const memoryQuery = [query, bodyFocus].filter(Boolean).join('\n')
    const memoryHits = memoryQuery.trim() && priorRecords.length > recentWindow.size
      ? searchMemory(priorRecords, memoryQuery, {
        threads: foreshadowLedger.threads, excludeChapters: [...recentWindow],
        excludeTypes: ['summary', 'worldFacts', 'reveals'], limit: Infinity,
      })
      : []
    const techniqueOrigin = item => ({
      ...materialSource(item), kind: item.source || 'knowledge', label: techniqueSourceLabel(item),
    })

    function buildTechniqueUsage() {
      const techniqueUsage = []
      const usageByKey = new Map()
      const createUsage = (item, status, extra = {}) => {
        const key = techniqueKey(item)
        const reasons = Array.isArray(item.reasons) ? item.reasons : (item.reason ? [item.reason] : [])
        return {
          key, id: item.id, source: item.source || 'knowledge',
          sourceLabel: item.sourceLabel || techniqueSourceLabel(item),
          name: item.name || item.id, dimension: item.dimension || '其他',
          practicePreview: oneLine(item.practice, 160), whenToUse: item.whenToUse || '', exceptions: item.exceptions || '',
          scope: item.scope || '', origin: item.origin || '', actor: item.actor || '',
          manual: item.manual === true, selected: status === 'included',
          overrideException: item.overrideException === true,
          reasons, reason: item.reason || reasons.join('；') || '按当前场景筛选',
          status, delivery: status === 'included' ? (input.persist ? 'prepared' : 'preview') : 'not-called', ...extra,
        }
      }
      for (const item of selection.selected) {
        const entry = createUsage(item, 'included', { warning: item.warning || '' })
        techniqueUsage.push(entry)
        usageByKey.set(entry.key, entry)
      }
      for (const item of selection.optional || []) {
        const key = techniqueKey(item)
        if (usageByKey.has(key)) continue
        const entry = createUsage(item, 'optional-conflict', {
          selected: false, reason: item.reason || '与同级写法条件冲突，保留可选，未自动发给模型',
        })
        techniqueUsage.push(entry)
        usageByKey.set(key, entry)
      }
      for (const decision of selection.decisions || []) {
        if (decision.status === 'selected') continue
        const key = `${decision.source || 'knowledge'}:${decision.id || ''}`
        if (usageByKey.has(key)) continue
        const original = candidateMap.get(key) || {}
        const entry = createUsage({
          ...original, id: decision.id, source: decision.source || original.source,
          name: decision.name || original.name || decision.id, reason: decision.reason || '本次未选用',
          warning: decision.warning || '',
        }, usageStatus(decision.status), {
          selected: false,
          manual: manualSet.has(decision.id) || original.manual === true,
        })
        techniqueUsage.push(entry)
        usageByKey.set(key, entry)
      }
      return { techniqueUsage, usageByKey }
    }


    async function assemble(route) {
      const budgetInfo = await contextBudget({ modelOverride: input.modelOverride, route })
      const budgetChars = Number.isFinite(input.budgetChars)
        ? clampInteger(input.budgetChars, 2000, 80000, DEFAULT_CONTEXT_CHARS)
        : budgetInfo.maxInputChars
      const fixedSections = []
      const renderPrompt = (contextBlocks, sections) => buildWritingPrompt({
        work, chapter, baseText, ...task, planning: fixedPlanning,
        anchorText: planning?.anchorText || '', continuation: input.continuation === true, baseSource,
        contextBlocks, fixedSections: sections,
      })
      const basePrompt = renderPrompt([], fixedSections)
      const packer = createMaterialPacker(budgetChars - basePrompt.length - SYSTEM_PROMPT.length)
      const { group, add, take } = packer
      const referenceResult = { ...resolvedReferences, items: resolvedReferences.items.map(item => ({ ...item })) }
      const referenceWarnings = [...referenceResolutionWarnings]
      const requirements = []
      const ordinaryReferences = []
      for (const role of ['requirement', 'reference']) {
        const block = group(`reference:${role}`, REFERENCE_BLOCK_TITLES[role],
          role === 'requirement' ? '作者指定的本次要求' : '作者选入的本次素材',
          { kind: 'reference', prefix: REFERENCE_HEADERS[role] + '\n\n', separator: '\n\n' })
        const candidates = role === 'requirement' ? requirements : ordinaryReferences
        for (const item of referenceResult.items.filter(item => item.role === role)) {
          const source = { ...materialSource(item), label: referenceSourceLabel(item.source) }
          if (item.status === 'included' && item.text) {
            const text = referencePromptItem(item, candidates.length)
            const summary = { preview: item.preview, chars: text.length, sha256: createHash('sha256').update(text).digest('hex') }
            candidates.push({ item, material: add(block, text, source, { summary }) })
          } else {
            add(block, '', source, { available: item.chars > 0, reason: item.reason })
            referenceWarnings.push(`${item.status === 'missing' ? '引用缺失' : item.status === 'invalid' ? '引用无效' : '引用未纳入'}：「${item.title || item.noteId || item.id}」${item.reason}`)
          }
        }
      }
      for (const entry of requirements) take(entry.material, true)
      const fixedChars = budgetChars - packer.remaining()

      const recent = group('recentSummaries', `最近前章摘要（${sourceTag}）`, '按目录承接最近两章')
      const recentItems = recentRecords.filter(record => record.summary).slice().reverse().map(record =>
        add(recent, `· [${record.chapterId} · ${record.versionId || '当前稿'}] ${record.title || ''}：${promptText(record.summary)}`, materialSource(record), { data: record }))

      const characterBlock = group('characterStates', `人物截至本章的所知与状态（${sourceTag}）`,
        '按有效版本和场景人物选取，人物所知、误信、猜测及隐瞒按主体和来源记录')
      const characterItems = []
      for (const snapshot of characterLedger.characters || []) {
        const relevant = relevantNames.includes(snapshot.name)
        const addCharacter = (text, source, priority) => {
          const material = add(characterBlock, text, source, relevant
            ? { priority }
            : { status: 'filtered', reason: '人物未进入本章场景名单' })
          if (relevant) characterItems.push(material)
        }
        const state = snapshotPromptLine(snapshot)
        if (state) addCharacter(state, {
          ...materialSource({ ...snapshot.lastSeen, character: snapshot.name }),
          fields: Object.fromEntries(Object.entries(snapshot.fields || {})
            .filter(([key, field]) => key !== 'knowledge' && field.source)
            .map(([key, field]) => [key, materialSource(field.source)])),
        }, Number.MAX_SAFE_INTEGER)
        for (const entry of [...(snapshot.knownFacts || []), ...(snapshot.activeBeliefs || []), ...(snapshot.secrets || [])]) {
          const source = materialSource({ ...entry, character: snapshot.name })
          const label = { known: '人物已知', misbelief: '人物误信/猜测（尚未更正）·误信', suspect: '人物误信/猜测（尚未更正）·猜测', secret: '刻意隐瞒' }[entry.mode] || '人物认知'
          const hidden = entry.hiddenFrom?.length ? `（瞒着 ${entry.hiddenFrom.join('、')}）` : ''
          addCharacter(`· ${snapshot.name} · ${label} [${sourceLabel(source)}]：${promptText(entry.fact || entry.text)}${hidden}`, source, evidencePriority(entry))
        }
      }
      characterItems.sort((left, right) => right.priority - left.priority)

      const factItems = (records, key, title, reason) => {
        const block = group(key, title, reason)
        return records.map(record => add(block, evidenceLine(record), materialSource(record), { priority: evidencePriority(record) }))
          .sort((left, right) => right.priority - left.priority)
      }
      const readerItems = factItems(readerKnown, 'readerKnown', `读者截至本章前已从正文得知（${sourceTag}）`, '仅取目标章前的有效揭示')
      const objectiveItems = factItems(objectiveFacts, 'objectiveFacts', `前章客观事实（${sourceTag}）`, '区分客观事实与各人物所知')

      const threadBlock = group('openThreads', `未收束的伏笔与待解决事项（${sourceTag}）`, '按到期和关联度选取有效的未收束或暂缓线索')
      const threadSource = thread => ({
        id: thread.threadId, chapterId: thread.latestChapterId,
        versionId: thread.provenance?.entries?.find(entry => entry.valid && entry.eventId === thread.provenance.latestEventId)?.versionId || '',
        events: (thread.provenance?.entries || []).filter(entry => entry.valid).map(entry => materialSource({ ...entry, id: entry.eventId })),
      })
      const threadItems = openForeshadowing.map(thread => add(threadBlock, threadPromptLine(thread), threadSource(thread), { reason: thread.selection?.reasons?.join('；') }))
      for (const thread of otherOpenThreads) add(threadBlock, '', threadSource(thread), { reason: '未进入本章待收束线索候选' })
      const unresolvedBlock = group('unresolved', `仍待解决的事项（${sourceTag}）`, '优先最近的未解决事项')
      const unresolvedItems = unresolved.slice().reverse().map((item, index) => add(
        unresolvedBlock, index < 8 ? evidenceLine(item) : '', materialSource(item), { reason: index < 8 ? '' : '超过最近八条候选' },
      )).slice(0, 8)

      const techniqueBlock = group('knowledge', '本次为本章选用的学徒写法（按当前场景筛选；作者本次要求优先，不必全用）',
        '手选优先，作者排除和写法例外按原规则处理')
      const { techniqueUsage, usageByKey } = buildTechniqueUsage()
      const techniqueItems = selection.selected.map(item =>
        add(techniqueBlock, techniquePromptLine(item), techniqueOrigin(item), { data: item, reason: usageByKey.get(techniqueKey(item))?.reason }))
      for (const entry of techniqueUsage.filter(item => !item.selected)) {
        add(techniqueBlock, '', techniqueOrigin(candidateMap.get(entry.key) || entry), {
          reason: entry.reason, available: candidateMap.has(entry.key),
        })
      }

      const memoryBlock = group('retrievedMemory', `按当前人物/场景检索到的旧章资料（${sourceTag}）`, '按章纲、人物与本次要求查找旧章证据')
      const memoryItems = []
      for (const hit of memoryHits) {
        const identity = threadEvidenceKey(hit)
        const duplicate = (hit.typeKey === 'foreshadowing' && currentThreadEvidence.has(identity)) ||
          (hit.typeKey === 'unresolved' && recentUnresolvedEvidence.has(identity))
        const reason = duplicate ? '同一版本的证据已归入伏笔或待解决事项清单'
          : (memoryItems.length >= 6 ? '超出六条旧章检索候选' : '')
        const status = hit.threadId
          ? `历史伏笔｜截至本章前：${THREAD_STATUS_LABELS[hit.status]}${hit.needsVerification ? '（待核）' : ''}｜状态来源 ${sourceLabel(hit.statusSource)}${hit.resolvedAt ? `｜回收位置 ${hit.resolvedAt}` : ''}`
          : hit.type
        const text = reason ? '' : evidenceLine({ ...hit, text: `[${status}] ${hit.text}` })
        const source = materialSource(hit)
        if (hit.threadId) Object.assign(source, { threadId: hit.threadId, status: hit.status, statusSource: hit.statusSource })
        const material = add(memoryBlock, text, source, { data: hit, reason })
        if (text) memoryItems.push(material)
      }

      const craftBlock = group('craftGuidance', '本章写作工艺提示（按本章情境给出，不是固定情节模板或词汇清单；与作者本次要求冲突时以本次要求为准）', '按章纲与场景生成')
      const craftItems = (planning?.craftGuidance || '').split('\n').filter(Boolean).map(line => add(craftBlock, line, { chapterId }))
      if (archiveStyleSection) {
        const archive = group('archiveStyle', archiveStyleSection.title, '本书拆书档案的叙述证据')
        craftItems.push(add(archive, archiveStyleSection.text, { workId, ...planning.archiveStyleSource }))
      }

      // Give each source a turn. Entries that do not fit leave room for later entries.
      for (const item of techniqueItems.filter(entry => entry.data.manual)) take(item)
      const queues = [
        recentItems, characterItems, readerItems, objectiveItems, threadItems, unresolvedItems,
        ordinaryReferences.map(entry => entry.material), techniqueItems.filter(entry => !entry.data.manual),
        memoryItems, craftItems,
      ]
      const rounds = Math.max(...queues.map(queue => queue.length))
      for (let index = 0; index < rounds; index += 1) {
        for (const queue of queues) if (queue[index]) take(queue[index])
      }

      let referenceCharsInPrompt = 0
      for (const { item, material } of [...requirements, ...ordinaryReferences]) {
        if (material.status === 'included') referenceCharsInPrompt += item.text.length
        else {
          item.status = 'trimmed-budget'
          item.reason = material.reason
          referenceWarnings.push(`引用「${item.title || item.id}」因预算裁切未纳入：${item.reason}`)
        }
      }
      const includedTechniques = []
      for (const { data: item, status } of techniqueItems) {
        const entry = usageByKey.get(techniqueKey(item))
        if (status === 'included') includedTechniques.push(item)
        else {
          entry.status = 'trimmed-budget'
          entry.delivery = 'not-called'
          entry.selected = false
          entry.reason += '；最终提示预算不足，未装入'
        }
      }
      const received = list => list.filter(item => item.status === 'included').map(item => item.data)
      const retrievedMemory = received(memoryItems)
      const usedRecentRecords = received(recentItems).reverse()
      recent.accepted.reverse()
      const { blocks, manifest: materialManifest } = packer.finish()
      const prompt = renderPrompt(blocks)
      const requestChars = prompt.length + SYSTEM_PROMPT.length
      const fixedManifest = fixedSections.map(section => {
        const source = section.key === 'recentText' ? {
          workId, chapterId: planning.recentChapter?.id, versionId: planning.recentChapter?.versionId || '',
          ...(planning.recentChapter?.sourceDigest ? { sourceDigest: planning.recentChapter.sourceDigest } : {}),
        } : (section.key === 'trialAnchor' || (section.key === 'versionAnchor' && planning?.anchorText)) ? {
          workId, chapterId, versionId: planning.anchorVersionId, id: planning.anchorTrialId,
        } : ['baseText', 'versionAnchor'].includes(section.key) ? baseSource : {
          workId, chapterId, updatedAt: section.key === 'sceneHint' ? planning?.sceneHint?.updatedAt
            : (section.key === 'approval' ? planning?.approval?.approvedAt : planning?.blueprintUpdatedAt),
          ...(section.key === 'approval' && planning?.approval?.approvalId ? { id: planning.approval.approvalId } : {}),
        }
        const partial = section.text.length < section.sourceChars
        return {
          key: section.key, title: section.title, kind: 'fixed', chars: section.chars,
          status: partial ? 'partial' : 'included', available: 1, selected: 1, included: 1, partial: Number(partial),
          omitted: 0, budgetOmitted: 0, wholeBlockUnused: false, preview: oneLine(section.text, 160),
          reason: partial ? `按承接范围读取末尾 ${section.text.length} / ${section.sourceChars} 字符` : '固定资料，优先完整保留',
          items: [{ source, text: section.text, ...(partial ? { range: { start: section.sourceChars - section.text.length, end: section.sourceChars } } : {}) }],
        }
      })
      fixedManifest.push({
        key: 'taskFormat', title: '写作任务与系统提示', kind: 'fixed',
        chars: basePrompt.length + SYSTEM_PROMPT.length - fixedManifest.reduce((sum, entry) => sum + entry.chars, 0), status: 'included',
        available: 1, selected: 1, included: 1, partial: 0, omitted: 0, budgetOmitted: 0, wholeBlockUnused: false,
      })
      const manifest = [...fixedManifest, ...materialManifest]
      const conflicts = []
      if (fixedChars > budgetChars) {
        const largest = manifest.filter(item => item.kind === 'fixed' || item.key === 'reference:requirement')
          .sort((left, right) => right.chars - left.chars).slice(0, 4)
        conflicts.push(`固定资料需要 ${fixedChars} 字符，超过本模型的估算预算 ${budgetChars} 字符。主要占用：${largest.map(item => `${item.title} ${item.chars} 字符`).join('、')}。可换用上下文更大的模型，或由作者缩短本次要求、调整底稿或确认资料后重试。`)
      }
      for (const item of referenceResult.items) {
        if (item.role === 'requirement' && item.status !== 'included') {
          conflicts.push(`作者带回的要求「${item.title || item.noteId || item.id}」无法装入：${item.reason}。请恢复或移除该引用后重试。`)
        }
      }
      if (referenceResolutionWarnings.length && !referenceResult.items.length && input.references?.some?.(item => item?.role === 'requirement')) {
        conflicts.push('作者带回的要求无法解析。请检查本次引用后重试。')
      }
      const omittedBlocks = materialManifest.filter(item => item.budgetOmitted > 0)
      const budgetWarnings = omittedBlocks.length
        ? [`预算不足，未装入：${omittedBlocks.map(item => `${item.title} ${item.budgetOmitted} 条${item.wholeBlockUnused ? '（整块未用）' : ''}`).join('、')}。`]
        : []
      const usage = {
        maxInputChars: budgetChars, fixedChars, usedChars: prompt.length, requestChars, systemChars: SYSTEM_PROMPT.length,
        remainingChars: Math.max(0, budgetChars - requestChars), estimatedInputTokens: Math.ceil(requestChars / 1.5),
        overBudget: requestChars > budgetChars, blocked: conflicts.length > 0, conflicts,
        source: Number.isFinite(input.budgetChars) ? 'explicit-budget' : budgetInfo.source,
        contextWindow: budgetInfo.contextWindow, model: budgetInfo.route,
      }
      const retrievedKnowledge = []
      const feedbackLessons = []
      for (const item of includedTechniques) {
        if (item.source === 'archive') continue
        retrievedKnowledge.push({
          id: item.id, name: item.name, dimension: item.dimension || '', scope: item.scope || 'general',
          score: Number(item.match?.score ?? item.score) || 0,
          origin: item.origin || (item.source === 'feedback' ? 'apprentice-feedback' : 'author'),
          actor: item.actor || '', practicePreview: oneLine(item.practice, 160),
          manual: item.manual === true, sourceLabel: techniqueSourceLabel(item),
        })
        if (item.source === 'feedback') {
          feedbackLessons.push({
            id: item.id, name: item.name, practice: oneLine(item.practice, 240),
            whenToUse: item.whenToUse || '', exceptions: item.exceptions || '',
          })
        }
      }
      const includedArchive = includedTechniques.filter(item => item.source === 'archive')

      const planningWarnings = planning?.volumeOutlineNotice ? [planning.volumeOutlineNotice] : []
      const techniqueWarnings = []
      for (const entry of techniqueUsage) {
        if (entry.status === 'exception-blocked' && entry.manual) {
          techniqueWarnings.push(`手选写法「${entry.name}」命中例外：${entry.reason}。如确需本次使用，请明确仅本次覆盖该例外。`)
        } else if (entry.overrideException) {
          techniqueWarnings.push(`已按作者本次明确选择，临时覆盖「${entry.name}」的例外。`)
        }
      }
      const optionalConflicts = techniqueUsage.filter(entry => entry.status === 'optional-conflict')
      if (optionalConflicts.length > 0) {
        techniqueWarnings.push(`有 ${optionalConflicts.length} 条同级写法条件冲突或无法区分，保留为可选：${optionalConflicts.map(item => `「${item.name}」`).join('、')}；未自动发给模型。`)
      }
      const trimmedTechniques = techniqueUsage.filter(entry => entry.status === 'trimmed-budget')
      if (trimmedTechniques.length > 0) {
        techniqueWarnings.push(`有 ${trimmedTechniques.length} 条写法因最终提示篇幅不足未发给模型（未发送，不是已调用）：${trimmedTechniques.map(item => `「${item.name}」`).join('、')}。`)
      }
      const summary = {
        workId, chapterId, chapterTitle: chapter.title, mode: planning?.mode || 'original',
        sceneBrief,
        sceneHint: planning?.sceneHint || null,
        sourceTag, batchId: input.batchId || null,
        generatedAt: nowIso(), jobId: input.jobId || '',
        budget: usage,
        references: {
          usage: 'this-task-only',
          maxItems: Number.isFinite(Number(referenceResult.maxItems)) ? Number(referenceResult.maxItems) : referenceMaxItems,
          maxChars: Number.isFinite(Number(referenceResult.maxChars)) ? Number(referenceResult.maxChars) : referenceMaxChars,
          totalChars: referenceCharsInPrompt,
          items: referenceResult.items.map(item => ({
            id: item.id, kind: item.kind, role: item.role,
            noteId: item.noteId || '', sourceWorkId: item.sourceWorkId || '',
            title: item.title || '', materialType: item.materialType || '',
            sourceLabel: referenceSourceLabel(item.source),
            status: item.status, chars: Number(item.chars) || 0,
            preview: item.preview || '', reason: item.reason || '',
          })),
          includedCount: referenceResult.items.filter(item => item.status === 'included').length,
          missingCount: referenceResult.items.filter(item => item.status === 'missing').length,
        },
        aliasExpansions,
        recentSummaries: usedRecentRecords.map(record => ({
          chapterId: record.chapterId, versionId: record.versionId || '', title: record.title || '',
          summaryPreview: oneLine(record.summary, 400), mode: sourceTag,
        })),
        characterStates: characterSnapshots.map(item => ({
          name: item.name,
          chapterId: item.lastSeen?.chapterId || item.chapterId || '',
          versionId: item.lastSeen?.versionId || item.versionId || '',
          state: item.state || '', location: item.location || '', emotion: item.emotion || '',
          goal: item.goal || '', knowledge: item.knowledge || '', relationships: item.relationships || '',
          recentAppearance: item.recentAppearance || '',
          knownFacts: (item.knownFacts || []).map(knowledgeText).filter(Boolean),
          activeBeliefs: (item.activeBeliefs || []).map(knowledgeText).filter(Boolean),
          secrets: (item.secrets || []).map(knowledgeText).filter(Boolean),
          clearedFields: item.clearedFields || [], unrecordedFields: item.unrecordedFields || [],
          ambiguous: item.ambiguous === true, needsVerification: item.needsVerification === true,
          provenance: item.provenance || [],
        })),
        characterSnapshots: characterSnapshots.map(item => ({
          name: item.name, aliases: item.aliases || [], ambiguous: item.ambiguous === true,
          candidateNames: item.candidateNames || [], state: item.state || '', location: item.location || '',
          emotion: item.emotion || '', goal: item.goal || '', relationships: item.relationships || '',
          recentAppearance: item.recentAppearance || '', lastSeen: item.lastSeen || null,
          fields: item.fields || {}, knowledgeItems: item.knowledgeItems || [],
          activeBeliefs: item.activeBeliefs || [], knownFacts: item.knownFacts || [], secrets: item.secrets || [],
          clearedFields: item.clearedFields || [], unrecordedFields: item.unrecordedFields || [],
          changes: item.changes || [], provenance: item.provenance || [],
          needsVerification: item.needsVerification === true,
        })),
        foreshadowing: openForeshadowing.map(thread => ({
          threadId: thread.threadId, text: thread.text, status: thread.status,
          plannedReveal: thread.plannedReveal || '', resolvedAt: thread.resolvedAt || '',
          firstChapterId: thread.firstChapterId || '', latestChapterId: thread.latestChapterId || '',
          needsVerification: thread.needsVerification === true,
        })),
        readerKnown: readerKnown.map(item => ({
          factId: item.factId || item.id || '', text: item.text || item.fact || '',
          chapterId: item.chapterId || '', versionId: item.versionId || '', quote: item.quote || '',
        })),
        objectiveFacts: objectiveFacts.map(item => ({
          factId: item.factId || item.id || '', text: item.text || item.fact || '',
          chapterId: item.chapterId || '', versionId: item.versionId || '', quote: item.quote || '',
        })),
        openForeshadowingCount: openForeshadowing.length,
        unresolvedCount: unresolved.length,
        retrievedMemory,
        retrievedKnowledge,
        archiveTechniques: includedArchive.map(item => ({
          id: item.id, name: item.name, dimension: item.dimension || '', practice: oneLine(item.practice, 240),
          whenToUse: item.whenToUse || '', exceptions: item.exceptions || '', reason: usageByKey.get(techniqueKey(item))?.reason || '',
        })),
        feedbackLessons: feedbackLessons.map(item => ({ id: item.id, name: item.name, practice: oneLine(item.practice, 240), whenToUse: item.whenToUse || '', exceptions: item.exceptions || '' })),
        techniqueUsage,
        techniqueSelection: {
          stats: selection.stats || {},
          decisions: selection.decisions || [],
          optional: (selection.optional || []).map(item => ({
            id: item.id, source: item.source, name: item.name, reason: item.reason || '', conflictWith: item.conflictWith || [],
          })),
          conflicts: selection.conflicts || [],
        },
        delivery: {
          status: input.persist ? 'prepared' : 'preview',
          phase: input.persist ? 'prepared' : 'preview',
          sentAt: null,
          attempts: [],
        },
        manifestVersion: 2,
        manifest,
        promptChars: prompt.length,
        promptDigest: createHash('sha256').update(SYSTEM_PROMPT).update('\0').update(prompt).digest('hex'),
        promptPreview: basePrompt.slice(0, 1600),
        warnings: [
          ...conflicts,
          ...budgetWarnings,
          ...referenceWarnings,
          ...techniqueWarnings,
          ...planningWarnings,
          ...contextWarnings,
        ],
      }

      return { prompt, summary }
    }

    const initial = await assemble(input.route)
    if (input.persist) {
      try {
        await log.save(workId, initial.summary)
      } catch {}
    }
    return { ...initial, planning, work, chapter, baseText, read, repack: assemble }
  }

  async function recordDelivery(summary, workId, jobId, info = {}) {
    if (!summary || typeof summary !== 'object') return summary
    const phase = info.phase || 'requested'
    const previous = summary.delivery || {}
    const attempts = [...(previous.attempts || [])]
    const number = Number.isFinite(info.attempt) ? info.attempt : attempts.length + 1
    const index = attempts.findIndex(attempt => attempt.attempt === number)
    const prior = attempts[index]
    if (phase === 'requested' && prior?.finishedAt) return summary
    const at = nowIso()
    const requested = phase === 'requested' || Boolean(prior?.requestedAt)
    const attempt = {
      ...prior, attempt: number, provider: info.provider, model: info.model,
      phase, at: prior?.at || at,
      ...(requested ? { requestedAt: prior?.requestedAt || at } : {}),
      ...(phase !== 'requested' ? { finishedAt: at, usage: info.usage || null } : {}),
      ...(info.error ? { error: info.error } : {}),
    }
    if (index === -1) attempts.push(attempt)
    else attempts[index] = attempt
    const sentAt = attempts.find(item => item.requestedAt)?.requestedAt || null
    const lastSentAt = attempts.findLast(item => item.requestedAt)?.requestedAt || null
    summary.delivery = {
      status: requested ? 'sent' : 'prepared', phase,
      sentAt, lastSentAt, jobId, attempts,
    }
    for (const item of summary.techniqueUsage || []) {
      if (item.status === 'included') item.delivery = requested ? 'sent' : 'prepared'
    }
    if (workId && jobId) {
      try {
        await log.save(workId, { ...summary, jobId })
      } catch {}
    }
    return summary
  }

  async function recordExternal(summary, jobId) {
    await log.save(summary.workId, {
      ...summary, jobId,
      delivery: { status: 'unknown', phase: 'external-unknown', sentAt: null, attempts: [] },
      techniqueUsage: summary.techniqueUsage.map(item =>
        item.status === 'included' ? { ...item, delivery: 'unknown' } : item),
    })
  }

  return { build, getLog: log.getLog, contextBudget, searchMemory, recordDelivery, recordExternal }
}
