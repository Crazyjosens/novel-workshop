import { WorkshopError, errorInfo, errorText } from './errors.js'
import { clampInteger, normalizeText, nowIso, randomShortId } from './util.js'

const USAGE_FIELDS = ['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']

const SYSTEM_PROMPT = [
  '你是中文小说工作室的写手。请直接创作可读的中文小说正文。',
  '只输出正文，不要输出章节标题、提纲、说明、免责声明、元叙述或 Markdown 代码围栏。',
  '尊重已给的故事要求、章节目标和当前底稿，保持人物行动、对白与场景自然连贯，不写与设定冲突的既成事实。',
  '正式蓝图、人物卡、当前章纲和作者批准范围是硬约束：不擅自改变主线、结局或人物核心设定，不提前揭晓章纲要求暂缓揭晓的信息。',
  '原书文风只用于贴近叙述口吻、句式和节奏；选中的学徒技法是可选的写法提醒，只在适配当前场景时自然使用，不要生硬套用或提及技法名称。',
  '对白、场景和小情节可以自主设计，但人物的每个重要行动都要有动机和因果，关系变化要有可见的过程。',
  '旁白与人物对白要分开：旁白保持叙述者的观察角度，人物说话只按他自己的身份、目的、所知与当时情绪；不要让所有人用同一种腔调，也不要用对白替作者说明设定或总结主题。',
  '让在场人物各有自己的目标与选择；转折先给可见原因，选择留下代价或后果；注意读者此刻知道什么、可以暂时不说什么，用动作、细节与留白承载情绪，不堆砌同义解释。',
].join('\n')

function serializeJob(job) {
  return JSON.parse(JSON.stringify(job))
}

export function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') return null
  const usage = {}
  let any = false
  for (const field of USAGE_FIELDS) {
    if (Number.isFinite(raw[field])) {
      usage[field] = raw[field]
      any = true
    }
  }
  return any ? usage : null
}

export function aggregateUsage(list) {
  const usages = (Array.isArray(list) ? list : []).filter(item => item && typeof item === 'object')
  if (usages.length === 0) return null
  const out = {}
  let any = false
  for (const field of USAGE_FIELDS) {
    let sum = 0
    let seen = false
    let missing = false
    for (const usage of usages) {
      if (Number.isFinite(usage[field])) {
        sum += usage[field]
        seen = true
      } else {
        missing = true
      }
    }
    if (seen) {
      out[field] = sum
      any = true
      if (missing) out.partial = true
    }
  }
  return any ? out : null
}

function mergeRawUsage(previous, next) {
  if (!next || typeof next !== 'object') return previous
  return { ...(previous || {}), ...next }
}

function failureFields(errorOrFailure) {
  const source = errorOrFailure?.failure && typeof errorOrFailure.failure === 'object'
    ? errorOrFailure.failure
    : (errorOrFailure && typeof errorOrFailure === 'object' ? errorOrFailure : {})
  return source
}

function isAbortLike(errorOrFailure) {
  const failure = failureFields(errorOrFailure)
  const code = String(failure?.code ?? errorOrFailure?.code ?? errorOrFailure?.name ?? '').toUpperCase()
  const message = String(failure?.message ?? errorOrFailure?.message ?? '')
  return code.includes('ABORT') || errorOrFailure?.name === 'AbortError' || /aborted|aborterror/i.test(message)
}

function cancelledError() {
  return new WorkshopError('generation-cancelled', '已停止生成。此前已输出的内容会作为残稿保留。', { reason: 'author-cancel' })
}

function modelError(errorOrFailure) {
  if (errorOrFailure instanceof WorkshopError) return errorOrFailure
  if (isAbortLike(errorOrFailure)) return cancelledError()
  const failure = failureFields(errorOrFailure)
  const llmCode = String(failure?.code ?? errorOrFailure?.code ?? errorOrFailure?.name ?? 'LLM_ERROR')
  const status = Number.isFinite(failure?.status) ? failure.status : (Number.isFinite(errorOrFailure?.status) ? errorOrFailure.status : null)
  const message = String(failure?.message ?? errorOrFailure?.message ?? errorOrFailure ?? '模型调用失败。')
  const details = {
    llmCode,
    ...(status !== null ? { status } : {}),
    ...(Number.isFinite(failure?.providerRetryAfterMs) ? { providerRetryAfterMs: failure.providerRetryAfterMs } : {}),
  }
  return new WorkshopError('model-call-failed', message, details)
}

function attemptError(error) {
  const info = errorInfo(error)
  const details = error instanceof WorkshopError ? error.details : {}
  return {
    ...info,
    ...(details.llmCode ? { llmCode: details.llmCode } : {}),
    ...(Number.isFinite(details.status) ? { status: details.status } : {}),
  }
}

/**
 * Only provider/model availability-style failures are eligible for the single
 * configured fallback attempt, and only before any prose was received.
 */
export function isFallbackEligible(error) {
  if (!(error instanceof WorkshopError)) return false
  if ([
    'generation-cancelled', 'output-incomplete', 'empty-output',
    'incomplete-stream', 'save-failed', 'invalid-input',
  ].includes(error.code)) return false
  if (error.code !== 'model-call-failed') return false
  const raw = String(error.details?.llmCode ?? '').toUpperCase()
  if (!raw) return false
  if (/(MODEL|PROVIDER|ADAPTER|SERVICE|ENDPOINT).*(NOT.?FOUND|UNAVAIL|MISSING|UNSUPPORTED|DISABLED|UNKNOWN|NOT.?SUPPORTED)|(?:NO|UNKNOWN).*(ADAPTER|MODEL|PROVIDER)|UNSUPPORTED.*(MODEL|PROVIDER)|NOT.?FOUND.*(MODEL|PROVIDER)|QUOTA|RATE.?LIMIT|OVERLOAD|RESOURCE.?EXHAUSTED|SERVICE.?UNAVAILABLE|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN/i.test(raw)) {
    return true
  }
  const status = Number(error.details?.status)
  return [404, 408, 425, 429, 500, 502, 503, 504].includes(status)
}

export function buildWritingPrompt({
  work, chapter, baseText, mode, targetChars, instruction, unit, amount, planning, anchorText,
}) {
  const blocks = []
  blocks.push(`【作品】《${work.title}》${work.author ? `，作者：${work.author}` : ''}`)
  if (work.synopsis?.trim()) blocks.push(`【简介】\n${work.synopsis.trim().slice(0, 3000)}`)
  if (work.storyRequirements?.trim()) blocks.push(`【故事要求 / 灵感】\n${work.storyRequirements.trim().slice(0, 6000)}`)
  if (work.notes?.trim()) blocks.push(`【作品资料与补充设定】\n${work.notes.trim().slice(0, 6000)}`)
  if (planning) {
    const named = entries => entries.filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([label, value]) => `${label}：${value.trim()}`).join('\n')
    if (planning.mode) blocks.push(`【创作模式】${planning.mode === 'continuation' ? '续写已有小说' : '原创小说'}`)
    const positioning = named([
      ['作品定位', planning.positioning?.genre],
      ['目标读者', planning.positioning?.targetReaders],
      ['基调', planning.positioning?.tone],
      ['主题', planning.positioning?.themes],
      ['读者体验', planning.positioning?.readerExperience],
      ['主角追求', planning.positioning?.protagonistPursuit],
      ['核心矛盾', planning.positioning?.coreConflict],
      ['结局倾向', planning.positioning?.endingTendency],
      ['一句话故事', planning.positioning?.logline],
      ['创作方向补充', planning.positioning?.notes],
    ])
    if (positioning) blocks.push(`【已确认的创作方向（作者认可，不得改变）】\n${positioning}`)
    const world = named([
      ['世界观与时代背景', planning.world?.setting],
      ['世界硬规则', planning.world?.rules],
      ['势力与阵营', planning.world?.factions],
      ['历史与成因', planning.world?.history],
      ['世界观补充', planning.world?.notes],
    ])
    if (world) blocks.push(`【已确认的世界观】\n${world}`)
    if (Array.isArray(planning.characters) && planning.characters.length > 0) {
      const chars = planning.characters.map(character => {
        const parts = [
          ['身份', character.identity], ['所处位置', character.role], ['欲望', character.desire], ['需要', character.need],
          ['恐惧', character.fear], ['缺陷', character.flaw], ['成长弧', character.arc], ['语言习惯与口吻', character.voice],
          ['关系', character.relationships], ['秘密 / 暂缓揭晓', character.secrets],
        ].filter(([, value]) => typeof value === 'string' && value.trim()).map(([label, value]) => `${label}：${value.trim()}`)
        return `· ${character.name}${parts.length ? `\n  ${parts.join('；')}` : ''}`
      }).join('\n')
      blocks.push(`【已确认的人物】\n${chars}`)
    }
    const outline = named([
      ['故事内核', planning.outline?.logline],
      ['主线', planning.outline?.mainline],
      ['结局', planning.outline?.ending],
      ['计划总章数', planning.outline?.plannedChapters ? String(planning.outline.plannedChapters) : ''],
      ['预计剩余章数', planning.outline?.remainingChapters ? String(planning.outline.remainingChapters) : ''],
      ['总纲补充', planning.outline?.notes],
    ])
    if (outline) blocks.push(`【正式总纲】\n${outline}`)
    if (Array.isArray(planning.volumes) && planning.volumes.length > 0) {
      blocks.push(`【相关卷纲】\n${planning.volumes.map(volume => `· 第${volume.order || '?'}卷《${volume.title}》${volume.startChapter ? `（第${volume.startChapter}–${volume.endChapter || '?'}章）` : ''}${volume.summary ? `：${volume.summary}` : ''}${volume.conflict ? ` 核心冲突：${volume.conflict}` : ''}${volume.arc ? ` 卷内变化：${volume.arc}` : ''}`).join('\n')}`)
    }
    if (planning.chapterOutline) {
      const co = planning.chapterOutline
      const chapterPlan = named([
        ['章节标题', co.title], ['本章概要', co.summary], ['本章目标', co.goal], ['人物行动', co.action],
        ['行动动机', co.motivation], ['核心冲突', co.conflict], ['因果链', co.causality], ['关系变化与张力', co.relationships],
        ['读者已知', co.readerKnown], ['暂缓揭晓', co.deferredReveal], ['必要承接', co.continuity], ['章内约束', co.constraints],
        ['本章性质', co.calmChapter ? '平静章 / 自然发展，不强制安排反转' : ''], ['章纲补充', co.notes],
      ])
      if (chapterPlan) blocks.push(`【已确认的本章章纲（按此写，改变需作者同意）】\n${chapterPlan}`)
    }
    if (planning.craftGuidance) {
      blocks.push(`【本章写作工艺提示（按本章情境给出，不是固定情节模板或词汇清单；与作者本次要求冲突时以本次要求为准）】\n${planning.craftGuidance}`)
    }
    if (planning.approval) {
      blocks.push(`【作者已批准的章节范围与关键约束】\n${planning.approval.chapterIds.join('、')}${planning.approval.constraints ? `\n关键约束：${planning.approval.constraints}` : ''}`)
    }
    if (planning.archiveStyle) {
      const style = planning.archiveStyle
      const lines = named([
        ['叙述视角', style.narrativeView], ['叙述者声音', style.narratorVoice], ['对白特色', style.dialogue],
        ['叙事节奏', style.pacing], ['行文风格', style.prose],
        ['常用意象', (style.motifs || []).join('、')], ['应避免', (style.avoid || []).join('；')],
      ])
      if (lines) blocks.push(`【原书文风档案（学习其叙述方式，不照抄原句或人物事件）】\n${lines}${style.lowSample ? `\n（样本偏少，仅作弱参考：${style.fingerprintNote || '置信度低'}）` : ''}`)
    }
    if (Array.isArray(planning.archiveTechniques) && planning.archiveTechniques.length > 0) {
      blocks.push(`【原书可借鉴的写法】\n${planning.archiveTechniques.map(item => `· ${item.name}：${item.practice}`).join('\n')}`)
    }
    if (Array.isArray(planning.selectedKnowledge) && planning.selectedKnowledge.length > 0) {
      blocks.push(`【作者为本篇选中的学徒技法（适合时自然使用，不必全用）】\n${planning.selectedKnowledge.map(item => `· ${item.name}（${item.dimension || '其他'}）：${item.practice}${item.whenToUse ? ` 适用：${item.whenToUse}` : ''}${item.exceptions ? ` 例外：${item.exceptions}` : ''}`).join('\n')}`)
    }
    if (Array.isArray(planning.retrievedBlocks)) {
      for (const block of planning.retrievedBlocks) {
        if (!block || typeof block.title !== 'string' || typeof block.text !== 'string') continue
        if (!block.title.trim() || !block.text.trim()) continue
        blocks.push(`【${block.title}】\n${block.text}`)
      }
    }
    if (planning.recentText?.trim()) {
      const label = planning.recentChapter ? `${planning.recentChapter.title}（${planning.recentChapter.id}）` : '前文章节'
      blocks.push(`【前文结尾（${label}，用于承接语气、人物状态与悬念）】\n${planning.recentText.trim().slice(-2200)}`)
    }
  }
  blocks.push(`【当前章节】${chapter.title}`)
  if (chapter.goal?.trim()) blocks.push(`【作者已确认的章节目标】\n${chapter.goal.trim().slice(0, 4000)}`)
  if (baseText?.trim() && !anchorText?.trim()) {
    blocks.push(`【当前底稿（原文或作者选中的版本，供承接与参考，不要照抄）】\n${normalizeText(baseText).slice(-6000)}`)
  }
  if (anchorText?.trim()) {
    blocks.push(`【作者已确认的试写开头（将原样保留在正文最前面，不要复述、摘要或改写）】\n${normalizeText(anchorText).trim()}`)
  }
  if (instruction?.trim()) blocks.push(`【本次写作补充要求】\n${instruction.trim().slice(0, 2500)}`)
  const lengthText = unit === 'paragraphs'
    ? `约 ${amount} 个自然段（约 ${targetChars} 字）`
    : unit === 'scenes'
      ? `约 ${amount} 个连续场景（约 ${targetChars} 字）`
      : `约 ${targetChars} 字`
  if (mode === 'snippet') {
    blocks.push(`【任务】写一个约 ${targetChars} 字的中文小说短片段，围绕当前章节目标推进一个小场景，结尾自然收束。只输出片段正文。`)
  } else if (mode === 'trial') {
    blocks.push(`【任务】写一段${lengthText}的中文小说试写，用于让作者检验本章的方向、人物口吻与氛围。可以是一个未写完的场景或片段，但要自然推进本章的行动与冲突，结尾停在合适的画面或句子上。只输出试写正文，不要输出章节标题、提纲、解释或说明。`)
  } else if (anchorText?.trim()) {
    blocks.push(`【任务】作者已确认上面的试写开头并将其作为本章正文起点。请从中断处自然续写，写约 ${targetChars} 字的新内容，直到把这一章续完；不得重复、删改或概括已有开头，不得输出章节标题或说明，只输出紧接着开头的续写正文。`)
  } else {
    blocks.push(`【任务】写一章约 ${targetChars} 字的中文小说候选正文，围绕当前章节目标形成完整的一幕或一章。只输出正文，不要输出章节标题，不要附加说明。`)
  }
  return blocks.join('\n\n')
}

/**
 * Create and run streaming generation jobs. A job is persisted; successful
 * text becomes an immutable version before the job is marked done. Failures
 * and cancellations preserve any streamed text as an incomplete version.
 */
export function createJobRunner({ store, models, blueprint, context, memory }) {
  const active = new Map()
  const activeByWork = new Map()
  const lastPersistAt = new Map()

  async function persist(job, force = false) {
    const now = Date.now()
    const last = lastPersistAt.get(job.jobId) ?? 0
    if (!force && now - last < 300) return
    lastPersistAt.set(job.jobId, now)
    job.updatedAt = new Date(now).toISOString()
    await store.writeJobRecord(job)
  }

  function activeJobForWork(workId) {
    const jobId = activeByWork.get(workId)
    if (!jobId) return null
    return active.get(jobId)?.job.jobId || null
  }

  function hasActive(jobId) {
    return active.has(jobId)
  }

  async function start(input = {}) {
    const workId = String(input.workId || '')
    const { work, chapters } = await store.getWork(workId)
    const chapterId = String(input.chapterId || work.selectedChapterId || chapters[0]?.id || '')
    const chapter = chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const mode = ['snippet', 'chapter', 'trial'].includes(input.mode) ? input.mode : 'chapter'
    if (mode === 'trial' && !blueprint) {
      throw new WorkshopError('trial-unavailable', '试写功能尚未接入作品蓝图。')
    }
    let unit = 'chars'
    let amount = 0
    let targetChars
    if (mode === 'trial') {
      unit = ['chars', 'paragraphs', 'scenes'].includes(input.unit) ? input.unit : 'chars'
      if (unit === 'chars') {
        targetChars = clampInteger(input.targetChars ?? input.amount, 80, 6000, 600)
        amount = targetChars
      } else {
        const maxAmount = unit === 'paragraphs' ? 24 : 8
        const fallbackAmount = unit === 'paragraphs' ? 4 : 1
        amount = clampInteger(input.amount, 1, maxAmount, fallbackAmount)
        const estimate = unit === 'paragraphs' ? amount * 250 : amount * 800
        targetChars = clampInteger(input.targetChars, 80, 6000, estimate)
      }
    } else {
      targetChars = clampInteger(input.targetChars, 100, mode === 'snippet' ? 1200 : 6000, mode === 'snippet' ? 300 : 1500)
    }
    const instruction = normalizeText(input.instruction ?? '').trim().slice(0, 2500)
    const knowledgeIds = mode === 'trial' && Array.isArray(input.knowledgeIds)
      ? [...new Set(input.knowledgeIds.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim()))].slice(0, 16)
      : []
    const continueFromTrialId = mode === 'chapter' && typeof input.continueFromTrialId === 'string'
      ? input.continueFromTrialId.trim()
      : ''
    const batchId = typeof input.batchId === 'string' ? input.batchId.trim() : ''
    if (activeByWork.has(workId)) {
      const busyId = activeByWork.get(workId)
      throw new WorkshopError('work-busy', `这部作品正在生成中（${busyId}）。请等待完成、停止，或稍后重试。`, { jobId: busyId })
    }
    const jobId = `job_${Date.now().toString(36)}_${randomShortId(3)}`
    const job = {
      schemaVersion: 1,
      jobId,
      workId,
      chapterId,
      mode,
      request: {
        workId, chapterId, mode, targetChars, instruction,
        ...(mode === 'trial' ? { unit, amount, knowledgeIds } : {}),
        ...(continueFromTrialId ? { continueFromTrialId } : {}),
        ...(batchId ? { batchId } : {}),
      },
      status: 'queued',
      stage: 'queued',
      text: '',
      chars: 0,
      anchorChars: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      startedAt: null,
      finishedAt: null,
      attempts: [],
      actual: null,
      usage: null,
      error: null,
      versionId: null,
      trialId: null,
      continueFromTrialId: continueFromTrialId || null,
      batchId: batchId || null,
      partialSaved: false,
      savedVersionId: null,
    }
    const controller = new AbortController()
    const entry = { job, controller, done: null }
    active.set(jobId, entry)
    activeByWork.set(workId, jobId)
    await store.writeJobRecord(job)
    entry.done = run(job, controller).catch(async error => {
      // run() catches its own failures; this is only a last-resort guard.
      job.status = controller.signal.aborted ? 'cancelled' : 'failed'
      job.stage = job.status
      job.error = errorInfo(error instanceof WorkshopError ? error : new WorkshopError('generation-runner-error', errorText(error)))
      job.finishedAt = nowIso()
      job.updatedAt = nowIso()
      await persist(job, true).catch(() => {})
      return job
    }).finally(() => {
      active.delete(jobId)
      if (activeByWork.get(workId) === jobId) activeByWork.delete(workId)
      lastPersistAt.delete(jobId)
    })
    return serializeJob(job)
  }

  async function run(job, controller) {
    try {
      job.status = 'running'
      job.stage = 'resolving'
      job.startedAt = nowIso()
      job.updatedAt = job.startedAt
      await persist(job, true)

      let chapter
      let baseText = ''
      try {
        const opened = await store.getWork(job.workId)
        chapter = opened.chapters.find(item => item.id === job.chapterId)
        if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${job.chapterId}`)
        const current = await store.readChapterText(job.workId, job.chapterId)
        baseText = current.text || ''
      } catch (error) {
        throw error instanceof WorkshopError ? error : new WorkshopError('context-unreadable', errorText(error))
      }
      let planning = null
      let built = null
      if (context) {
        try {
          built = await context.build({
            workId: job.workId,
            chapterId: job.chapterId,
            knowledgeIds: job.request.knowledgeIds || [],
            continueFromTrialId: job.request.continueFromTrialId || '',
            instruction: job.request.instruction || '',
            batchId: job.request.batchId || '',
            mode: job.mode,
            targetChars: job.request.targetChars,
            unit: job.request.unit,
            amount: job.request.amount,
            jobId: job.jobId,
            persist: true,
          })
          planning = built.planning
          job.context = built.summary
        } catch (error) {
          throw error instanceof WorkshopError ? error : new WorkshopError('planning-context-unreadable', errorText(error))
        }
        if (job.mode === 'trial') {
          const co = planning?.chapterOutline
          const hasContent = co && ['summary', 'action', 'motivation', 'conflict', 'causality', 'readerKnown', 'deferredReveal', 'continuity']
            .some(key => typeof co[key] === 'string' && co[key].trim())
          if (!hasContent) {
            throw new WorkshopError('chapter-outline-missing', `章节 ${job.chapterId} 还没有已确认的章纲，不能试写。请先在对话中讨论并确认本章章纲。`)
          }
        }
      } else if (blueprint) {
        try {
          planning = await blueprint.getWritingInputs(job.workId, {
            chapterId: job.chapterId,
            knowledgeIds: job.request.knowledgeIds || [],
            continueFromTrialId: job.request.continueFromTrialId || '',
          })
        } catch (error) {
          throw error instanceof WorkshopError ? error : new WorkshopError('planning-context-unreadable', errorText(error))
        }
        if (job.mode === 'trial') {
          const co = planning.chapterOutline
          const hasContent = co && ['summary', 'action', 'motivation', 'conflict', 'causality', 'readerKnown', 'deferredReveal', 'continuity']
            .some(key => typeof co[key] === 'string' && co[key].trim())
          if (!hasContent) {
            throw new WorkshopError('chapter-outline-missing', `章节 ${job.chapterId} 还没有已确认的章纲，不能试写。请先在对话中讨论并确认本章章纲。`)
          }
        }
      }
      const anchorText = planning?.anchorText || ''
      if (job.mode !== 'trial' && anchorText) {
        job.text = anchorText
        job.chars = anchorText.length
        job.anchorChars = anchorText.length
      } else {
        job.anchorChars = 0
      }
      const prompt = built?.prompt || buildWritingPrompt({
        work: (await store.getWork(job.workId)).work,
        chapter,
        baseText,
        mode: job.mode,
        targetChars: job.request.targetChars,
        instruction: job.request.instruction,
        unit: job.request.unit,
        amount: job.request.amount,
        planning,
        anchorText,
      })
      // Generous headroom for reasoning-capable models; writing still targets
      // the author-selected length. No small fixed review-style cap is used.
      const maxTokens = Math.max(1024, Math.min(12000, Math.ceil(job.request.targetChars * 2.8) + 512))

      let routes
      try {
        routes = await models.resolveGenerationRoutes()
      } catch (error) {
        throw error instanceof WorkshopError ? error : new WorkshopError('model-route-unavailable', errorText(error))
      }
      const candidates = [routes.primary, ...(routes.fallback ? [routes.fallback] : [])]
      let terminalError = null
      let lastAttempt = null

      for (let index = 0; index < candidates.length; index += 1) {
        const route = candidates[index]
        if (controller.signal.aborted) {
          terminalError = cancelledError()
          break
        }
        const attempt = {
          index: index + 1,
          role: index === 0 ? 'primary' : 'fallback',
          provider: route.provider,
          model: route.model,
          source: route.source,
          status: 'running',
          startedAt: nowIso(),
          finishedAt: null,
          chars: 0,
          usage: null,
          finishKind: null,
          error: null,
        }
        lastAttempt = attempt
        job.attempts.push(attempt)
        job.actual = { provider: route.provider, model: route.model }
        job.stage = 'streaming'
        await persist(job, true)
        let rawUsage = null
        let finish = null
        let attemptText = ''
        let stats = null
        try {
          const llm = models.getLlm()
          if (!llm || typeof llm.stream !== 'function') {
            throw new WorkshopError('model-call-failed', '当前 DSH 没有可用的 ctx.llm.stream。', { llmCode: 'LLM_UNAVAILABLE' })
          }
          const options = {
            provider: route.provider,
            model: route.model,
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
            maxTokens,
            signal: controller.signal,
          }
          if (route.reasoningEffort) options.reasoningEffort = route.reasoningEffort
          const stream = llm.stream(options)
          stats = { textDeltas: 0, reasoningDeltas: 0, textBlocks: 0, reasoningBlocks: 0 }
          const indexesWithTextDelta = new Set()
          const appendText = delta => {
            if (!delta) return
            attemptText += delta
            job.text += delta
            job.chars = job.text.length
            attempt.chars = attemptText.length
            job.stage = 'streaming'
          }
          for await (const chunk of stream) {
            if (controller.signal.aborted) throw cancelledError()
            if (!chunk || typeof chunk !== 'object') continue
            if (chunk.type === 'usage') {
              rawUsage = mergeRawUsage(rawUsage, chunk.usage)
            } else if (chunk.type === 'text-delta') {
              const delta = typeof chunk.text === 'string' ? chunk.text : ''
              if (Number.isInteger(chunk.index)) indexesWithTextDelta.add(chunk.index)
              if (!delta) continue
              stats.textDeltas += 1
              appendText(delta)
              await persist(job)
            } else if (chunk.type === 'reasoning-delta') {
              if (typeof chunk.text === 'string' && chunk.text.length > 0) stats.reasoningDeltas += 1
            } else if (chunk.type === 'block-end') {
              const block = chunk.block
              if (block?.type === 'text') {
                stats.textBlocks += 1
                // Some adapters deliver a non-streamed text block only at its
                // end. Append it when no text-delta was seen for that index, so
                // prose is not lost without duplicating normal streaming.
                if (!indexesWithTextDelta.has(chunk.index) && typeof block.text === 'string') {
                  appendText(block.text)
                  await persist(job)
                }
              } else if (block?.type === 'reasoning') {
                stats.reasoningBlocks += 1
              }
            } else if (chunk.type === 'finish') {
              finish = chunk.reason
            }
          }
          if (controller.signal.aborted) throw cancelledError()
          if (!finish) throw new WorkshopError('incomplete-stream', '模型流没有返回结束信号，无法确认候选完整。')
          if (finish.kind === 'error') throw modelError(finish.failure || finish)
          if (finish.kind === 'aborted') {
            if (controller.signal.aborted) throw cancelledError()
            throw modelError(finish.failure || { code: 'ABORTED', message: '模型调用被中止。' })
          }
          if (finish.kind === 'max-tokens') {
            const message = attemptText.trim()
              ? '模型输出达到上限，候选可能未写完。'
              : stats.reasoningDeltas > 0 || stats.reasoningBlocks > 0
                ? '模型在输出上限内只返回了推理内容，没有写出正文；可重试、增大目标字数或换用其他模型。'
                : '模型输出达到上限，尚未返回正文。'
            throw new WorkshopError('output-incomplete', message, { finishKind: 'max-tokens', streamStats: stats })
          }
          if (finish.kind !== 'stop') {
            throw new WorkshopError('output-incomplete', `模型未正常结束（${finish.kind ?? 'unknown'}）。`, { finishKind: finish.kind ?? 'unknown' })
          }
          if (!attemptText.trim()) throw new WorkshopError('empty-output', '模型没有返回正文。', { finishKind: 'stop' })

          const usage = normalizeUsage(rawUsage)
          attempt.status = 'done'
          attempt.finishKind = finish.kind
          attempt.usage = usage
          attempt.finishedAt = nowIso()
          if (stats) attempt.streamStats = stats
          job.usage = aggregateUsage(job.attempts.map(item => item.usage))
          job.actual = { provider: route.provider, model: route.model }
          job.stage = 'saving'
          await persist(job, true)
          await store.appendUsageRecord({
            at: nowIso(), workId: job.workId, chapterId: job.chapterId, jobId: job.jobId,
            attempt: attempt.index, provider: route.provider, model: route.model,
            status: 'done', finishKind: finish.kind, usage,
          }).catch(() => {})

          if (job.mode === 'trial') {
            try {
              const trial = await blueprint.createTrial(job.workId, {
                chapterId: job.chapterId,
                text: job.text,
                unit: job.request.unit,
                amount: job.request.amount,
                targetChars: job.request.targetChars,
                instruction: job.request.instruction,
                knowledgeIds: job.request.knowledgeIds || [],
                status: 'draft',
                jobId: job.jobId,
                route: { provider: route.provider, model: route.model },
                usage: job.usage,
                finishReason: finish.kind,
              })
              job.trialId = trial.id
            } catch (saveError) {
              throw new WorkshopError('save-failed', `模型已生成试写，但保存试写版本失败：${errorText(saveError)}`)
            }
          } else {
            let saved
            try {
              saved = await store.saveVersion(job.workId, job.chapterId, job.text, {
                kind: job.request.continueFromTrialId ? 'trial-continued' : 'generated',
                source: job.request.continueFromTrialId
                  ? `nw_generate_candidate:chapter:continue:${job.request.continueFromTrialId}`
                  : `nw_generate_candidate:${job.mode}`,
                complete: true,
                jobId: job.jobId,
                route: { provider: route.provider, model: route.model },
                usage: job.usage,
                finishReason: finish.kind,
                ...(job.request.continueFromTrialId ? { note: `续写自已确认试写 ${job.request.continueFromTrialId}，保留其正文开头` } : {}),
              })
            } catch (saveError) {
              throw new WorkshopError('save-failed', `模型已生成正文，但保存新版本失败：${errorText(saveError)}`)
            }
            job.versionId = saved.version.id
            job.savedVersionId = saved.version.id
          }
          if (job.mode !== 'trial') {
            if (memory && !job.request.batchId && job.mode === 'chapter') {
              job.memory = { status: 'running', stage: 'memory' }
              await persist(job, true)
              try {
                const outcome = await memory.maintainAfterSave({
                  workId: job.workId,
                  chapterId: job.chapterId,
                  versionId: job.versionId,
                  kind: job.request.continueFromTrialId ? 'trial-continued' : 'generated',
                })
                job.memory = {
                  status: outcome.status === 'done' ? 'done' : outcome.status,
                  ...(outcome.error ? { error: outcome.error } : {}),
                  ...(outcome.record?.versionId ? { recordVersion: outcome.record.versionId } : {}),
                  ...(outcome.downstreamMarked ? { downstreamMarked: outcome.downstreamMarked } : {}),
                }
              } catch (memoryError) {
                job.memory = { status: 'failed', error: attemptError(memoryError) }
              }
              job.memoryIncomplete = job.memory.status === 'failed'
            } else if (job.request.batchId) {
              job.memory = { status: 'deferred', reason: 'batch-working-memory' }
            } else {
              job.memory = { status: 'skipped', reason: memory ? 'snippet' : 'memory-unavailable' }
            }
          }
          job.partialSaved = true
          job.status = 'done'
          job.stage = 'done'
          job.error = null
          job.finishedAt = nowIso()
          await persist(job, true).catch(() => {})
          return job
        } catch (error) {
          const cancelled = controller.signal.aborted || isAbortLike(error) ||
            (error instanceof WorkshopError && error.code === 'generation-cancelled')
          const wrapped = cancelled ? cancelledError() : (error instanceof WorkshopError ? error : modelError(error))
          attempt.status = cancelled ? 'cancelled' : 'failed'
          attempt.finishKind = finish?.kind ?? null
          attempt.finishedAt = nowIso()
          attempt.error = attemptError(wrapped)
          attempt.usage = normalizeUsage(rawUsage)
          if (!attempt.chars) attempt.chars = attemptText.length
          if (stats) attempt.streamStats = stats
          job.usage = aggregateUsage(job.attempts.map(item => item.usage))
          await store.appendUsageRecord({
            at: nowIso(), workId: job.workId, chapterId: job.chapterId, jobId: job.jobId,
            attempt: attempt.index, provider: route.provider, model: route.model,
            status: cancelled ? 'cancelled' : 'failed', finishKind: attempt.finishKind, usage: attempt.usage,
          }).catch(() => {})
          terminalError = wrapped
          const canFallback = !cancelled &&
            index < candidates.length - 1 &&
            job.chars === job.anchorChars &&
            isFallbackEligible(wrapped)
          if (canFallback) {
            // The primary produced no prose at all; discard only whitespace
            // before making the single explicit fallback attempt.
            job.text = job.text.slice(0, job.anchorChars)
            job.chars = job.anchorChars
            job.actual = null
            job.usage = null
            job.stage = 'fallback'
            attempt.fallbackUsed = true
            await persist(job, true).catch(() => {})
            continue
          }
          break
        }
      }

      if (!terminalError) terminalError = new WorkshopError('generation-failed', '模型没有生成候选正文。')
      const cancelled = terminalError.code === 'generation-cancelled'
      job.status = cancelled ? 'cancelled' : 'failed'
      job.stage = 'saving-partial'
      job.error = errorInfo(terminalError)
      job.updatedAt = nowIso()

      // Preserve any streamed text as an incomplete version before surfacing
      // the error. A version that was already saved above is never duplicated.
      const newlyWritten = job.text.slice(job.anchorChars).trim()
      if (job.mode === 'trial' && job.text.trim() && !job.trialId) {
        try {
          const trial = await blueprint.createTrial(job.workId, {
            chapterId: job.chapterId,
            text: job.text,
            unit: job.request.unit,
            amount: job.request.amount,
            targetChars: job.request.targetChars,
            instruction: job.request.instruction,
            knowledgeIds: job.request.knowledgeIds || [],
            status: 'partial',
            jobId: job.jobId,
            route: job.actual || (lastAttempt ? { provider: lastAttempt.provider, model: lastAttempt.model } : null),
            usage: job.usage,
            finishReason: lastAttempt?.finishKind || null,
            error: job.error,
          })
          job.trialId = trial.id
          job.partialSaved = true
        } catch (saveError) {
          job.saveError = errorText(saveError)
          job.error.message = `${job.error.message}；保存试写残稿也失败：${job.saveError}`
        }
      } else if (job.mode !== 'trial' && newlyWritten && !job.versionId) {
        try {
          const saved = await store.saveVersion(job.workId, job.chapterId, job.text, {
            kind: 'generated-partial',
            source: `nw_generate_candidate:${job.mode}:partial`,
            complete: false,
            jobId: job.jobId,
            route: job.actual || (lastAttempt ? { provider: lastAttempt.provider, model: lastAttempt.model } : undefined),
            usage: job.usage,
            finishReason: lastAttempt?.finishKind || null,
            error: job.error,
          })
          job.versionId = saved.version.id
          job.savedVersionId = saved.version.id
          job.partialSaved = true
        } catch (saveError) {
          job.saveError = errorText(saveError)
          job.error.message = `${job.error.message}；保存残稿也失败：${job.saveError}`
        }
      }
      job.stage = job.status
      job.finishedAt = nowIso()
      job.updatedAt = job.finishedAt
      await persist(job, true).catch(() => {})
      return job
    } catch (error) {
      job.status = controller.signal.aborted ? 'cancelled' : 'failed'
      job.stage = job.status
      job.error = errorInfo(error instanceof WorkshopError ? error : new WorkshopError('generation-runner-error', errorText(error)))
      job.finishedAt = nowIso()
      job.updatedAt = job.finishedAt
      await persist(job, true).catch(() => {})
      return job
    }
  }

  async function wait(jobId, signal) {
    const entry = active.get(jobId)
    if (!entry) return null
    if (signal) {
      if (signal.aborted) {
        entry.controller.abort()
      } else {
        const onAbort = () => entry.controller.abort()
        signal.addEventListener('abort', onAbort, { once: true })
        try {
          return await entry.done
        } finally {
          signal.removeEventListener('abort', onAbort)
        }
      }
    }
    return await entry.done
  }

  async function cancel(jobId) {
    const entry = active.get(jobId)
    if (!entry) return null
    entry.controller.abort()
    return await entry.done
  }

  async function getJob(workId, jobId) {
    const entry = active.get(jobId)
    if (entry && entry.job.workId === workId) return serializeJob(entry.job)
    return await store.readJob(workId, jobId)
  }

  async function retry(workId, jobId) {
    const old = active.get(jobId) ? serializeJob(active.get(jobId).job) : await store.readJob(workId, jobId)
    if (!old.request) throw new WorkshopError('retry-unavailable', '这个任务没有可重试的请求参数。')
    return await start({ ...old.request, workId, chapterId: old.chapterId })
  }

  function dispose() {
    for (const entry of active.values()) {
      try { entry.controller.abort() } catch {}
    }
  }

  return {
    start,
    wait,
    cancel,
    getJob,
    retry,
    activeJobForWork,
    hasActive,
    dispose,
  }
}
