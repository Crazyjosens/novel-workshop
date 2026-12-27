import MiniSearch from '../vendor/minisearch/index.js'
import { WorkshopError, errorText } from './errors.js'
import { buildWritingPrompt } from './generate.js'
import { renderCraftGuidance } from './craft.js'
import { clampInteger, normalizeText, nowIso, readJson, writeJsonAtomic } from './util.js'

export const DEFAULT_CONTEXT_CHARS = 16000
export const CONTEXT_LOG_LIMIT = 15

/** Tokenizer shared by indexing and search: Chinese bigrams + Latin words. */
export function searchTokens(text) {
  const tokens = []
  const source = String(text || '').toLowerCase()
  const pattern = /[a-z0-9_]+|[\u3400-\u9fff]+/g
  let match
  while ((match = pattern.exec(source)) !== null) {
    const run = match[0]
    if (/^[a-z0-9_]/.test(run)) {
      if (run.length >= 2) tokens.push(run)
      continue
    }
    if (run.length === 1) { tokens.push(run); continue }
    for (let index = 0; index < run.length - 1; index += 1) tokens.push(run.slice(index, index + 2))
  }
  return tokens
}

function clip(value, max) {
  return typeof value === 'string' ? (value.length > max ? `${value.slice(0, max)}…` : value) : ''
}

function oneLine(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function aliasTokens(character) {
  const tokens = []
  for (const field of [character.identity, character.role]) {
    if (typeof field !== 'string') continue
    for (const piece of field.split(/[，,、；;。./／()（）\s]+/)) {
      const value = piece.trim()
      if (value.length >= 2 && value.length <= 12 && !['主角', '配角', '反派', '男主', '女主', '主要人物', '次要人物'].includes(value)) tokens.push(value)
    }
  }
  return [...new Set(tokens)]
}

function buildMemoryIndex(records) {
  const docs = []
  for (const record of records) {
    const chapterId = record.chapterId
    const title = record.title || chapterId
    const versionId = record.versionId || ''
    const base = { chapterId, title, versionId, order: record.order || 0 }
    if (record.summary) docs.push({ ...base, id: `${chapterId}:summary`, type: 'summary', text: record.summary })
    for (const [type, key] of [['事件', 'events'], ['时间线', 'timeline'], ['世界事实', 'worldFacts'], ['伏笔', 'foreshadowing'], ['已揭晓', 'reveals'], ['未解决', 'unresolved']]) {
      for (const item of record[key] || []) {
        if (!item || typeof item.text !== 'string') continue
        docs.push({
          ...base,
          id: item.id || `${chapterId}:${type}:${docs.length}`,
          type,
          text: item.text,
          meta: [item.status === 'resolved' ? '已收束' : item.status === 'open' ? '未收束' : '', item.time || ''].join(' '),
          ...(item.source?.quote ? { quote: item.source.quote } : {}),
        })
      }
    }
  }
  return docs
}

function searchMemory(records, query, options = {}) {
  const docs = buildMemoryIndex(records)
  if (docs.length === 0) return []
  const mini = new MiniSearch({
    fields: ['text', 'quote', 'title', 'meta'],
    storeFields: ['chapterId', 'title', 'versionId', 'order', 'type', 'text', 'quote', 'meta'],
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
  const seen = new Set()
  const out = []
  const eligible = hits.filter(hit => !excludeChapters.has(hit.chapterId) && !excludeTypes.has(hit.type))
  const topScore = Number(eligible[0]?.score) || 0
  const minScore = topScore * (Number.isFinite(options.minRelative) ? options.minRelative : 0.45)
  for (const hit of eligible) {
    if ((Number(hit.score) || 0) < minScore) continue
    const key = `${hit.type}:${hit.text}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      id: hit.id, chapterId: hit.chapterId, title: hit.title, versionId: hit.versionId,
      type: hit.type, text: hit.text, quote: hit.quote || '', score: Math.round(hit.score * 100) / 100,
    })
    if (out.length >= (options.limit || 5)) break
  }
  return out
}

export function createContextService({ store, blueprint, memory, knowledge, models }) {
  const logFile = workId => `${store.workDir(workId)}/memory/context-log.json`

  async function readLog(workId) {
    const raw = await readJson(logFile(workId), null)
    return Array.isArray(raw?.entries) ? raw.entries : []
  }

  async function writeLog(workId, entry) {
    const entries = await readLog(workId)
    entries.unshift(entry)
    await writeJsonAtomic(logFile(workId), { schemaVersion: 1, updatedAt: nowIso(), entries: entries.slice(0, CONTEXT_LOG_LIMIT) })
  }

  async function contextBudget() {
    let route = null
    let contextWindow = null
    let source = 'default'
    try {
      route = await models.resolveRoute('write')
      const info = typeof models.resolveModelInfo === 'function'
        ? await models.resolveModelInfo(route.provider, route.model)
        : null
      if (Number.isFinite(info?.contextWindow) && info.contextWindow > 0) {
        contextWindow = info.contextWindow
        source = 'model-context-window'
      }
    } catch {}
    const maxInputChars = contextWindow
      ? clampInteger(contextWindow * 0.28, 6000, 60000, DEFAULT_CONTEXT_CHARS)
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
    const chapter = ordered.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)

    let planning = null
    let planningError = null
    if (blueprint) {
      try {
        planning = await blueprint.getWritingInputs(workId, {
          chapterId,
          knowledgeIds: input.knowledgeIds || [],
          continueFromTrialId: input.continueFromTrialId || '',
        })
      } catch (error) {
        planningError = errorText(error)
      }
    }
    if (planningError) throw new WorkshopError('planning-context-unreadable', planningError)

    const read = await store.readChapterText(workId, chapterId)
    const baseText = normalizeText(read.text || '')
    const outline = planning?.chapterOutline || {}
    const instruction = String(input.instruction || '')

    let priorRecords = []
    try {
      priorRecords = memory ? await memory.priorRecordsFor(workId, chapterId, { batchId: input.batchId || '' }) : []
    } catch {}

    const sourceTag = input.batchId ? '本批次工作记忆（未验收）' : '正式记忆'
    const recentRecords = priorRecords.slice(-2)
    const recentWindow = new Set(recentRecords.map(item => item.chapterId))
    const focusText = [
      chapter.title, chapter.goal, outline.title, outline.summary, outline.goal, outline.action,
      outline.motivation, outline.conflict, outline.causality, outline.relationships,
      outline.readerKnown, outline.deferredReveal, outline.continuity, outline.constraints, instruction,
    ].filter(Boolean).join('\n')

    // Character relevance + alias expansion (identity/role -> canonical name).
    const allCharacters = Array.isArray(planning?.characters) ? planning.characters : []
    const aliasExpansions = []
    const mentioned = []
    for (const character of allCharacters) {
      if (!character?.name) continue
      let hit = focusText.includes(character.name)
      let aliasHit = false
      for (const alias of aliasTokens(character)) {
        if (focusText.includes(alias)) {
          aliasHit = true
          aliasExpansions.push({ alias, name: character.name })
          break
        }
      }
      if (hit || aliasHit) mentioned.push(character)
    }
    const mainCharacters = allCharacters.filter(item => /主角|男主|女主/.test(item.role || ''))
    const selectedCharacters = (mentioned.length > 0 ? mentioned : mainCharacters.slice(0, 2).concat(allCharacters.slice(0, 1)))
      .filter((item, index, list) => list.findIndex(other => other.name === item.name) === index)
      .slice(0, 5)
    if (planning) planning.characters = selectedCharacters
    const relevantNames = selectedCharacters.map(item => item.name).filter(Boolean)
    let query = focusText
    if (aliasExpansions.length > 0) query += '\n' + aliasExpansions.map(item => item.name).join(' ')

    // Author-approved revision lessons (active feedback-derived knowledge) are
    // retrieved for the current scene before the fixed prompt is measured.
    const selectedKnowledgeIds = new Set((planning?.selectedKnowledge || []).map(item => item.id))
    let feedbackLessons = []
    if (planning && knowledge && focusText.trim()) {
      try {
        const found = await knowledge.search({ workId, status: 'active', query: focusText.slice(0, 800), limit: 24 })
        feedbackLessons = found.filter(item => item.origin === 'apprentice-feedback'
          && item.status === 'active'
          && (item.scope === 'general' || (item.scope === 'work' && item.workId === workId))
          && !selectedKnowledgeIds.has(item.id)
          && Number(item._score) > 0).slice(0, 3)
      } catch {}
    }
    if (planning) {
      const chapterOrder = Number(chapter.order) || Number(String(chapterId).replace(/^ch_/, '')) || 0
      planning.craftGuidance = renderCraftGuidance({
        mode: planning.mode,
        chapterId,
        chapterOrder,
        isOpening: chapterOrder === 1,
        chapterOutline: planning.chapterOutline || {},
        characters: selectedCharacters,
        archiveStyle: planning.archiveStyle,
        archiveTechniques: planning.archiveTechniques,
        feedbackLessons,
        instruction,
      })
    }
    const feedbackLessonIds = new Set(feedbackLessons.map(item => item.id))

    // Character current state from the latest prior record mentioning them.
    const characterStates = []
    for (const name of relevantNames) {
      let latest = null
      for (const record of priorRecords) {
        for (const item of record.characters || []) {
          if (item?.name === name) latest = { ...item, chapterId: record.chapterId, versionId: record.versionId }
        }
      }
      if (latest) characterStates.push(latest)
    }

    // Open foreshadowing / unresolved questions across prior chapters.
    const openForeshadowing = []
    const unresolved = []
    for (const record of priorRecords) {
      for (const item of record.foreshadowing || []) {
        if (item?.status === 'open' && item.text) openForeshadowing.push({ ...item, chapterId: record.chapterId, versionId: record.versionId })
      }
      for (const item of record.unresolved || []) {
        if (item?.text) unresolved.push({ ...item, chapterId: record.chapterId, versionId: record.versionId })
      }
    }

    // Budget-aware blocks. Fixed prompt first.
    const budgetInfo = await contextBudget()
    const budgetChars = Number.isFinite(input.budgetChars)
      ? clampInteger(input.budgetChars, 2000, 80000, DEFAULT_CONTEXT_CHARS)
      : budgetInfo.maxInputChars
    if (planning) planning.retrievedBlocks = []
    const basePrompt = planning ? buildWritingPrompt({
      work, chapter, baseText, mode: input.mode || 'chapter', targetChars: input.targetChars,
      instruction, unit: input.unit, amount: input.amount, planning, anchorText: planning?.anchorText || '',
    }) : [work.title, chapter.title, baseText, instruction].join('\n\n')
    const fixedChars = basePrompt.length
    let remaining = Math.max(0, budgetChars - fixedChars)

    const blocks = []
    const manifest = []
    const pushBlock = (key, title, text, reason, kind, extra = {}) => {
      const content = String(text || '').trim()
      if (!content) return false
      const overhead = title.length + 8
      if (content.length + overhead > remaining) return false
      blocks.push({ key, title, text: content })
      manifest.push({ kind, key, title, reason, chars: content.length, preview: oneLine(content, 160), ...extra })
      remaining -= content.length + overhead
      return true
    }

    // Fixed manifest entries (already inside basePrompt).
    const fixedEntry = (key, title, reason, preview) => manifest.push({
      kind: 'fixed', key, title, reason, chars: 0, preview: oneLine(preview, 160),
    })
    const positioning = planning?.positioning || {}
    const positioningPreview = ['genre', 'themes', 'tone', 'protagonistPursuit', 'coreConflict'].map(key => positioning[key]).filter(Boolean).join('；')
    if (positioningPreview) fixedEntry('positioning', '本书创作方向', '固定读取：作者已确认的定位/主题/基调/追求/核心矛盾', positioningPreview)
    if (planning?.world && Object.values(planning.world).some(Boolean)) fixedEntry('world', '世界观与硬规则', '固定读取：本书已确认世界观', Object.values(planning.world).filter(Boolean).join('；'))
    if (selectedCharacters.length > 0) fixedEntry('characters', '相关人物', '按本章章纲/目标/补充要求中的人物名与身份别名匹配', selectedCharacters.map(item => item.name).join('、'))
    if (planning?.outline?.mainline) fixedEntry('outline', '总纲与相关卷纲', '固定读取：正式主线与当前卷', planning.outline.mainline)
    if (planning?.chapterOutline && Object.values(planning.chapterOutline).some(Boolean)) fixedEntry('chapterOutline', '本章章纲', '固定读取：当前章正式章纲', [outline.summary, outline.action, outline.conflict].filter(Boolean).join('；'))
    if (planning?.approval) fixedEntry('approval', '批准范围与关键约束', '固定读取：作者批准的章节范围与约束', `${planning.approval.chapterIds.join('、')} ${planning.approval.constraints || ''}`)
    if (planning?.craftGuidance) fixedEntry('craftGuidance', '本章写作工艺提示', '按本章情境生成：旁白/对白分工、角色独立目标、因果后果、信息释放、节奏与留白；不是固定情节模板或词汇清单', planning.craftGuidance.split('\n').slice(0, 3).join('；'))
    if (feedbackLessons.length) fixedEntry('feedbackLessons', '作者已确认的改稿经验', '从作者反馈/实际改稿中形成并由作者启用的经验，按当前章情境检索命中；作者本次要求优先', feedbackLessons.map(item => `${item.name}${item.whenToUse ? `（适用：${oneLine(item.whenToUse, 60)}）` : ''}`).join('、'))
    if (planning?.archiveStyle) fixedEntry('archiveStyle', '原书文风与叙事取舍', '续写优先：来自本书拆书档案的文风证据（叙述/对白/节奏/应避免）', [planning.archiveStyle.narrativeView, planning.archiveStyle.narratorVoice, planning.archiveStyle.dialogue].filter(Boolean).join('；'))
    if ((planning?.archiveTechniques || []).length) fixedEntry('archiveTechniques', '原书可借鉴写法', '续写优先：本书档案中的叙事手法', planning.archiveTechniques.map(item => item.name).join('、'))
    if ((planning?.selectedKnowledge || []).length) fixedEntry('selectedKnowledge', '作者本次选中的学徒技法', '作者显式选择，优先于自动检索', planning.selectedKnowledge.map(item => item.name).join('、'))
    if (planning?.recentChapter) fixedEntry('recentText', '最近一章正文结尾', '固定读取：紧邻前章原文结尾用于承接语气与悬念', `最近读取 ${planning.recentChapter.title}（${planning.recentChapter.id}）结尾`)

    // Recent summaries (always included when present and budget allows).
    if (recentRecords.length > 0) {
      const text = recentRecords.map(record => {
        const version = record.versionId || '当前稿'
        return `· [${record.chapterId} · ${version}] ${record.title || ''}：${String(record.summary || '').slice(0, 600)}`
      }).join('\n')
      pushBlock('recentSummaries', `最近前章摘要（${sourceTag}）`, text,
        `固定读取：最近 ${recentRecords.length} 章摘要，承接人物状态与事件结果`, 'fixed')
    }
    if (characterStates.length > 0) {
      const text = characterStates.map(item => `· ${item.name}（[${item.chapterId}] ${item.versionId || ''}）：状态 ${oneLine(item.state, 300) || '未记'}；所知 ${oneLine(item.knowledge, 400) || '无新增'}；关系 ${oneLine(item.relationships, 300) || '无变化'}`).join('\n')
      pushBlock('characterStates', `人物当前状态（${sourceTag}）`, text,
        '按本章相关人物名匹配，取各人物最近一次状态/所知/关系', 'fixed')
    }
    if (openForeshadowing.length > 0 || unresolved.length > 0) {
      const lines = []
      if (openForeshadowing.length > 0) lines.push('未收束伏笔：\n' + openForeshadowing.slice(-8).map(item => `· [${item.chapterId}] ${oneLine(item.text, 220)}`).join('\n'))
      if (unresolved.length > 0) lines.push('仍未解决：\n' + unresolved.slice(-8).map(item => `· [${item.chapterId}] ${oneLine(item.text, 220)}`).join('\n'))
      pushBlock('openThreads', `未收束的伏笔与待解决事项（${sourceTag}）`, lines.join('\n'),
        '跨章保留：已埋下未收束的伏笔，以及近期仍未解决的事件/承诺/威胁', 'fixed')
    }

    // Retrieved memory: only older chapters beyond the recent window.
    let retrievedMemory = []
    if (query.trim() && priorRecords.length > recentWindow.size) {
      const hits = searchMemory(priorRecords, query, {
        excludeChapters: [...recentWindow],
        excludeTypes: ['summary', 'foreshadowing'],
        limit: 6,
      })
      const text = hits.map(hit => {
        const quote = hit.quote ? `（原文：“${oneLine(hit.quote, 80)}”）` : ''
        return `· [${hit.chapterId} · ${hit.versionId || ''} · ${hit.type}] ${oneLine(hit.text, 240)}${quote}`
      }).join('\n')
      if (text) {
        const included = pushBlock('retrievedMemory', `按当前人物/场景检索到的旧章资料（${sourceTag}）`, text,
          `MiniSearch 中文二元词检索：由当前章纲/人物/场景/补充要求命中 ${hits.length} 条旧章记忆，已排除最近 ${recentWindow.size} 章的固定摘要`, 'retrieved')
        if (included) retrievedMemory = hits
      }
    }

    // Knowledge retrieval: active general techniques + this work's own items only.
    let retrievedKnowledge = []
    if (knowledge && query.trim()) {
      let items = []
      try {
        items = await knowledge.search({ workId, status: 'active', query: query.slice(0, 800), limit: 20 })
      } catch {}
      const selectedIds = new Set((planning?.selectedKnowledge || []).map(item => item.id))
      const chapterOrder = Number(chapter.order) || 0
      // Only the author's current chapter title/goal/instruction decides
      // whether opening-scoped advice applies; an outline's continuity note
      // mentioning "第一章" is not a request to use opening techniques again.
      const focusMentionsOpening = /(开篇|开局|第一章|首章)/.test([chapter.title, outline.title, chapter.goal, instruction].filter(Boolean).join('\n'))
      const candidates = items.filter(item => item
        && item.status === 'active'
        && (item.scope === 'general' || (item.scope === 'work' && item.workId === workId))
        && !selectedIds.has(item.id)
        && !feedbackLessonIds.has(item.id)
        && Number(item._score) > 0
        // A technique explicitly scoped to opening a book does not match a
        // later chapter unless the author's current request is about openings.
        && !(chapterOrder > 1 && !focusMentionsOpening
          && /(开篇|开局|第一章|首章)/.test(`${item.name || ''}${item.whenToUse || ''}`)))
      const orderedKnowledge = planning?.mode === 'continuation'
        ? candidates.slice().sort((a, b) => (Number(b.scope === 'work') - Number(a.scope === 'work')) || (Number(b._score) - Number(a._score)))
        : candidates
      for (const item of orderedKnowledge) {
        if (retrievedKnowledge.length >= 3) break
        const line = `· ${item.name}（${item.dimension || '其他'}，${item.scope === 'general' ? '通用技法' : '本书专属'}）：${oneLine(item.practice, 520)}${item.whenToUse ? ` 适用：${oneLine(item.whenToUse, 160)}` : ''}${item.exceptions ? ` 例外：${oneLine(item.exceptions, 160)}` : ''}`
        const before = blocks.length
        const ok = pushBlock(`knowledge:${item.id}`, '按当前场景命中的学徒技法', line,
          `仅取启用且与当前章匹配的少量条目（匹配分 ${item._score}）；${item.scope === 'general' ? '通用库' : '本书专属'}；作者本次要求优先于技法`, 'retrieved', { knowledgeId: item.id, scope: item.scope })
        if (!ok) break
        if (blocks.length > before) retrievedKnowledge.push({
          id: item.id, name: item.name, dimension: item.dimension || '', scope: item.scope, score: item._score,
          practicePreview: oneLine(item.practice, 160),
        })
      }
    }
    for (const item of feedbackLessons) {
      retrievedKnowledge.unshift({
        id: item.id, name: item.name, dimension: item.dimension || '', scope: item.scope, score: item._score,
        origin: 'apprentice-feedback', actor: item.actor || '',
        practicePreview: oneLine(item.practice, 160),
      })
    }

    // Group adjacent knowledge blocks into one prompt section.
    const finalBlocks = []
    const knowledgeBlocks = blocks.filter(block => block.key.startsWith('knowledge:'))
    for (const block of blocks) {
      if (block.key.startsWith('knowledge:')) {
        if (!finalBlocks.some(item => item.key === 'knowledge')) {
          finalBlocks.push({ key: 'knowledge', title: '按当前场景命中的学徒技法（仅少量相关；作者当前要求优先，不必全用）', text: knowledgeBlocks.map(item => item.text).join('\n') })
        }
        continue
      }
      finalBlocks.push(block)
    }
    if (planning) planning.retrievedBlocks = finalBlocks

    const prompt = planning ? buildWritingPrompt({
      work, chapter, baseText, mode: input.mode || 'chapter', targetChars: input.targetChars,
      instruction, unit: input.unit, amount: input.amount, planning, anchorText: planning?.anchorText || '',
    }) : basePrompt

    const usage = {
      maxInputChars: budgetChars,
      fixedChars,
      usedChars: prompt.length,
      remainingChars: Math.max(0, budgetChars - prompt.length),
      estimatedInputTokens: Math.ceil(prompt.length / 1.5),
      overBudget: prompt.length > budgetChars,
      source: Number.isFinite(input.budgetChars) ? 'explicit-budget' : budgetInfo.source,
      contextWindow: budgetInfo.contextWindow,
      model: budgetInfo.route,
    }
    const summary = {
      workId, chapterId, chapterTitle: chapter.title, mode: planning?.mode || 'original',
      sourceTag, batchId: input.batchId || null,
      generatedAt: nowIso(),
      budget: usage,
      aliasExpansions,
      recentSummaries: recentRecords.map(record => ({
        chapterId: record.chapterId, versionId: record.versionId || '', title: record.title || '',
        summaryPreview: oneLine(record.summary, 400), mode: sourceTag,
      })),
      characterStates: characterStates.map(item => ({ name: item.name, chapterId: item.chapterId, state: item.state, knowledge: item.knowledge, relationships: item.relationships })),
      openForeshadowingCount: openForeshadowing.length,
      unresolvedCount: unresolved.length,
      retrievedMemory,
      retrievedKnowledge,
      feedbackLessons: feedbackLessons.map(item => ({ id: item.id, name: item.name, practice: oneLine(item.practice, 240), whenToUse: item.whenToUse || '', exceptions: item.exceptions || '' })),
      manifest,
      promptChars: prompt.length,
      promptPreview: prompt.slice(0, 1600),
      warnings: prompt.length > budgetChars ? ['固定读取的正式资料与最近前文已超过估算预算，检索内容已按预算裁掉。'] : [],
    }
    if (input.persist) {
      try {
        await writeLog(workId, {
          at: summary.generatedAt, jobId: input.jobId || '', mode: input.mode || 'chapter', ...summary,
        })
      } catch {}
    }
    return { prompt, planning, summary, work, chapter, baseText, read }
  }

  async function getLog(workId) {
    return { entries: await readLog(workId) }
  }

  return { build, getLog, contextBudget, searchMemory }
}
