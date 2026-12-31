/**
 * B8-16: voluntary, isolated practice.
 *
 * Plans are stored beside the work but never alter chapter versions, formal
 * memory or the apprentice knowledge library (unless the author explicitly
 * promotes a practice suggestion as a candidate card). The prompt builder is a
 * strict whitelist: only the selected prior-chapter text range plus the
 * author's own question/instruction reaches the model. Target and future
 * chapters, summaries, archives, memory, outlines, notes, knowledge cards and
 * comparison evidence are never read into the prompt.
 */
import { join } from 'node:path'
import { WorkshopError, errorInfo } from './errors.js'
import { callStageModel } from './llm-call.js'
import { normalizeModelOverride } from './models.js'
import { suggestLearningQuestions } from './analysis.js'
import { clampInteger, KeyedMutex, normalizeText, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'

const MODES = ['predict', 'write']
const VERDICTS = ['more-reasonable', 'different-but-reasonable', 'needs-work', 'uncertain']
export const PRACTICE_VERDICT_LABELS = Object.freeze({
  'more-reasonable': '比原文更合理',
  'different-but-reasonable': '不同但合理',
  'needs-work': '还需推敲',
  uncertain: '仍不确定',
})

const SYSTEM_PROMPT = [
  '你是中文小说工作室的自愿练习学徒。只依据题面给出的材料作答，不预设自己知道后续正文。',
  '预测题：说明人物下一步可能的选择、动机、当时知情边界与可能后果；信息不足时明确不确定。',
  '试写题：只输出可读的中文正文，不输出分析、标题、提纲或说明。允许与原文不同但合理的处理。',
  '不要提到练习、隔离、标记或题目之外的资料。',
].join('\n')

function cleanText(value, max = 3000) {
  return normalizeText(value ?? '').trim().slice(0, max)
}

function listText(value, max = 2000) {
  return cleanText(value, max)
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}

function statusLabelOf(status) {
  return ({
    queued: '排队中', running: '作答中', paused: '已暂停', failed: '失败，可继续',
    answered: '已保存回答，待对照', completed: '已完成', cancelled: '已取消',
  })[status] || status
}

export function createPracticeService({ store, models, feedback, knowledge }) {
  const locks = new KeyedMutex()
  const active = new Map()
  const docFile = workId => join(store.workDir(workId), 'practice', 'plans.json')

  async function readDoc(workId) {
    const raw = await readJson(docFile(workId), null)
    return {
      schemaVersion: 1,
      updatedAt: raw?.updatedAt || null,
      plans: Array.isArray(raw?.plans) ? raw.plans : [],
    }
  }

  async function writeDoc(workId, doc) {
    await writeJsonAtomic(docFile(workId), {
      schemaVersion: 1,
      updatedAt: nowIso(),
      plans: doc.plans.slice(-200),
    })
  }

  function orderedChapters(opened) {
    return (opened.chapters || []).slice().sort((a, b) => {
      const ao = Number.isFinite(Number(a.order)) ? Number(a.order) : 0
      const bo = Number.isFinite(Number(b.order)) ? Number(b.order) : 0
      return ao - bo || String(a.id).localeCompare(String(b.id))
    })
  }

  function parseInput(work, chapters, input = {}) {
    const targetChapterId = typeof input.targetChapterId === 'string' ? input.targetChapterId.trim() : ''
    if (!targetChapterId) throw new WorkshopError('invalid-input', '请选择要保留答案的目标章。')
    const targetIndex = chapters.findIndex(chapter => chapter.id === targetChapterId)
    if (targetIndex < 0) throw new WorkshopError('chapter-not-found', `找不到目标章：${targetChapterId}`)
    if (targetIndex === 0) {
      throw new WorkshopError('practice-no-prior', '目标章之前没有可用章节；请选择至少有一章前文的章节作练习。')
    }
    const target = chapters[targetIndex]
    const cutoffId = typeof input.cutoffChapterId === 'string' && input.cutoffChapterId.trim()
      ? input.cutoffChapterId.trim()
      : chapters[targetIndex - 1].id
    const cutoffIndex = chapters.findIndex(chapter => chapter.id === cutoffId)
    if (cutoffIndex < 0 || cutoffIndex >= targetIndex) {
      throw new WorkshopError('practice-cutoff-invalid', '截止章必须是目标章之前的章节，目标章和之后的内容不会进入题面。')
    }
    const startId = typeof input.scopeStartChapterId === 'string' && input.scopeStartChapterId.trim()
      ? input.scopeStartChapterId.trim()
      : chapters[0].id
    const startIndex = chapters.findIndex(chapter => chapter.id === startId)
    if (startIndex < 0 || startIndex > cutoffIndex) {
      throw new WorkshopError('practice-scope-invalid', '范围起点必须不晚于截止章。')
    }
    const question = cleanText(input.question, 2000)
    if (!question) throw new WorkshopError('invalid-input', '请填写这次练习的问题或目标。')
    const mode = MODES.includes(input.mode) ? input.mode : 'predict'
    const attemptsTarget = clampInteger(input.attempts, 1, 5, 1)
    const targetChars = clampInteger(input.targetChars, 200, 4000, mode === 'write' ? 600 : 0)
    const contextChars = clampInteger(input.contextChars, 2000, 24000, 12000)
    let modelOverride = null
    try {
      modelOverride = normalizeModelOverride(input.modelOverride ?? input.override)
    } catch (error) {
      if (error instanceof WorkshopError) throw error
      throw new WorkshopError('invalid-model-route', `本次模型覆盖无效：${error instanceof Error ? error.message : String(error)}`)
    }
    const contextChapters = chapters.slice(startIndex, cutoffIndex + 1).filter(chapter => chapter.id !== targetChapterId)
    const usedChapterIds = [...contextChapters.map(chapter => chapter.id), targetChapterId]
    return {
      title: cleanText(input.title, 160) || `《${work.title || workIdOf(work)}》· ${target.title || target.id} 练习`,
      question,
      dimension: cleanText(input.dimension, 30) || '其他',
      mode,
      targetChapterId: target.id,
      targetChapterTitle: target.title || target.id,
      cutoffChapterId: cutoffId,
      scopeStartChapterId: startId,
      contextChapterIds: contextChapters.map(chapter => chapter.id),
      usedChapterIds,
      attemptsTarget,
      targetChars: mode === 'write' ? targetChars : null,
      instruction: cleanText(input.instruction, 1000),
      contextChars,
      modelOverride,
      sourceSuggestionId: cleanText(input.suggestionId, 120),
    }
  }

  function workIdOf(work) {
    return work?.id || ''
  }

  async function readChapterMaterial(workId, chapter) {
    if (chapter.original) {
      try {
        const read = await store.readChapterText(workId, chapter.id, { versionId: 'original' })
        return { text: normalizeText(read.text || ''), source: 'original', versionId: 'original' }
      } catch {
        // Fall through only for malformed legacy data: choose the selected
        // saved version instead of inventing or leaking a later chapter.
      }
    }
    try {
      const read = await store.readChapterText(workId, chapter.id)
      return { text: normalizeText(read.text || ''), source: read.source || 'selected', versionId: read.versionId || null }
    } catch {
      return { text: '', source: 'empty', versionId: null }
    }
  }

  /**
   * Build the only text that is allowed into a practice prompt. No blueprint,
   * memory, notes, learned knowledge, feedback or future chapter is consulted.
   */
  async function buildIsolatedMaterials(workId, opened, chapters, spec) {
    const contextSet = new Set(spec.contextChapterIds)
    const contextChapters = chapters.filter(chapter => contextSet.has(chapter.id) && chapter.id !== spec.targetChapterId)
    const budget = spec.contextChars
    const collected = []
    let remaining = budget
    // Prefer the closest chapters to the cutoff when the range exceeds budget;
    // output is restored to chronological order and truncation is explicit.
    for (let index = contextChapters.length - 1; index >= 0; index -= 1) {
      const chapter = contextChapters[index]
      const material = await readChapterMaterial(workId, chapter)
      const fullChars = material.text.length
      let text = material.text
      let truncated = false
      if (remaining <= 0) {
        collected.push({
          chapterId: chapter.id, title: chapter.title || chapter.id, chars: fullChars, includedChars: 0,
          source: material.source, versionId: material.versionId, truncated: false, omitted: true, text: '',
        })
        continue
      }
      if (text.length > remaining) {
        text = text.slice(0, remaining)
        truncated = true
      }
      remaining -= text.length
      collected.push({
        chapterId: chapter.id, title: chapter.title || chapter.id, chars: fullChars, includedChars: text.length,
        source: material.source, versionId: material.versionId, truncated, omitted: false, text,
      })
    }
    collected.reverse()
    return collected
  }

  function promptFromMaterials(work, spec, materials) {
    const sections = []
    sections.push(`【作品】《${work.title || ''}》`)
    sections.push(`【练习题】\n${spec.question}`)
    if (spec.instruction) sections.push(`【作者补充要求】\n${spec.instruction}`)
    if (spec.mode === 'write') {
      sections.push(`【作答方式】围绕后续目标章写约 ${spec.targetChars} 字中文小说试写。目标章正文与标题不在题面中，不要假装读过；只依据以下材料，允许不同但合理的发展。`)
    } else {
      sections.push('【作答方式】根据以下材料预测人物下一步的选择或行动，并说明动机、人物当时知道什么/不知道什么、可能产生的后果。目标章正文与标题不在题面中；信息不足时明确写出不确定，不要编造后续事实。')
    }
    if (materials.length === 0) sections.push('【材料】\n（所选范围内没有可用正文；请只基于作者问题作答并标明不确定。）')
    for (const material of materials) {
      if (!material.includedChars) continue
      sections.push(`【材料 · ${material.title}（${material.chapterId}）】\n${material.text}`)
    }
    return sections.join('\n\n')
  }

  function materialSummaryOf(materials) {
    return materials.map(item => ({
      chapterId: item.chapterId, title: item.title, chars: item.chars, includedChars: item.includedChars,
      source: item.source, ...(item.versionId ? { versionId: item.versionId } : {}),
      truncated: item.truncated === true, omitted: item.omitted === true,
    }))
  }

  function isolationOf() {
    return {
      whitelistOnly: true,
      targetExcluded: true,
      futureExcluded: true,
      excludedKinds: ['目标章正文与标题', '目标章之后的正文/摘要/档案', '人物状态与章纲/计划', '学徒经验/比较结论/笔记/参考书'],
      note: '题面只含所选范围起点至截止章的正文与作者问题；隔离只覆盖插件提供的上下文，不能保证底层模型从未接触原作。',
    }
  }

  async function buildPreview(workId, spec) {
    const opened = await store.getWork(workId)
    const chapters = orderedChapters(opened)
    const materials = await buildIsolatedMaterials(workId, opened, chapters, spec)
    const prompt = promptFromMaterials(opened.work, spec, materials)
    return {
      prompt,
      materialSummary: materialSummaryOf(materials),
      contextChapterIds: [...spec.contextChapterIds],
      targetChapterId: spec.targetChapterId,
      cutoffChapterId: spec.cutoffChapterId,
      isolation: isolationOf(),
      estimatedCalls: spec.attemptsTarget,
      mode: spec.mode,
      modeLabel: spec.mode === 'write' ? '选段试写' : '预测下一步',
    }
  }

  async function preview(workId, input = {}) {
    const opened = await store.getWork(workId)
    const chapters = orderedChapters(opened)
    const spec = parseInput(opened.work, chapters, input)
    const built = await buildPreview(workId, spec)
    return { ...built, ...spec }
  }

  async function suggestions(workId) {
    if (!feedback || typeof feedback.readDoc !== 'function') return []
    let doc
    try { doc = await feedback.readDoc(workId) } catch { return [] }
    const entries = (doc?.entries || []).map(entry => ({ ...entry, workId: entry.workId || workId }))
    return suggestLearningQuestions(entries).map(item => ({
      id: item.id,
      question: item.question,
      dimension: item.dimension,
      evidenceCount: item.evidenceCount,
      sufficient: item.sufficient === true,
      strength: item.sufficient === true ? 'evidenced' : 'insufficient',
      note: item.note,
      evidence: item.evidence || [],
      counterexamples: item.counterexamples || [],
    }))
  }

  function publicPlan(plan) {
    const copy = cloneJson(plan)
    delete copy.reference
    delete copy.internal
    if (copy.revealed === true && plan.reference) copy.reference = cloneJson(plan.reference)
    copy.statusLabel = statusLabelOf(copy.status)
    return copy
  }

  function usedChapterIdsOf(plan) {
    return Array.isArray(plan.usedChapterIds) ? plan.usedChapterIds : []
  }

  async function unusedChapters(workId, plan = null) {
    const opened = await store.getWork(workId)
    const chapters = orderedChapters(opened)
    const doc = await readDoc(workId)
    const used = new Set(plan ? usedChapterIdsOf(plan) : [])
    const planIdsInUse = new Set(plan ? [plan.planId] : [])
    for (const item of doc.plans) {
      if (planIdsInUse.has(item.planId)) continue
      for (const id of usedChapterIdsOf(item)) used.add(id)
      if (item.targetChapterId) used.add(item.targetChapterId)
    }
    return chapters.map((chapter, index) => ({
      chapterId: chapter.id, title: chapter.title || chapter.id, order: chapter.order ?? index + 1,
    })).filter((chapter, index) => index > 0 && !used.has(chapter.chapterId))
  }

  async function plans(workId) {
    const doc = workId ? await readDoc(workId) : null
    const list = doc ? doc.plans.slice().reverse() : []
    return list.map(publicPlan)
  }

  async function getPlan(workId, planId) {
    const doc = await readDoc(workId)
    const plan = doc.plans.find(item => item.planId === planId)
    if (!plan) throw new WorkshopError('practice-plan-not-found', `找不到练习计划：${planId}`)
    return { doc, plan }
  }

  async function previewWithSpec(workId, spec) {
    return await buildPreview(workId, spec)
  }

  async function createPlan(workId, input = {}) {
    return locks.run(workId, async () => {
      const opened = await store.getWork(workId)
      const chapters = orderedChapters(opened)
      const spec = parseInput(opened.work, chapters, input)
      const now = nowIso()
      const planId = `prac_${Date.now().toString(36)}_${randomShortId(3)}`
      const built = await buildPreview(workId, spec)
      const plan = {
        schemaVersion: 1,
        planId,
        workId,
        workTitle: opened.work.title || '',
        ...spec,
        status: 'queued',
        error: null,
        materialSummary: built.materialSummary,
        isolation: built.isolation,
        attemptsDone: 0,
        answers: [],
        revealed: false,
        callSeq: 0,
        evaluation: null,
        evaluations: [],
        suggestion: { status: 'none' },
        createdAt: now,
        updatedAt: now,
        startedAt: null,
        answeredAt: null,
        revealedAt: null,
        completedAt: null,
      }
      const doc = await readDoc(workId)
      doc.plans.push(plan)
      await writeDoc(workId, doc)
      return publicPlan(plan)
    })
  }

  async function updatePlan(workId, planId, updater) {
    return locks.run(workId, async () => {
      const { doc, plan } = await getPlan(workId, planId)
      const result = await updater(plan)
      if (result && result.plan === false) return result.value
      plan.updatedAt = nowIso()
      await writeDoc(workId, doc)
      return result?.value !== undefined ? result.value : plan
    })
  }

  function requestIdOf(plan, index, seq) {
    return `${plan.planId}:${index}:${seq}`
  }

  async function recordPracticeUsage(plan, slot, call, status) {
    const route = call?.requested || (slot.route ? { provider: slot.route.provider, model: slot.route.model, source: slot.route.source || '' } : null)
    const provider = route?.provider || slot.route?.provider || ''
    const model = route?.model || slot.route?.model || ''
    const usage = call?.usage ?? slot.usage ?? null
    const usageKnown = Boolean(call?.usageKnown ?? slot.usageKnown)
    await store.appendUsageRecord({
      at: nowIso(), workId: plan.workId, chapterId: plan.targetChapterId,
      jobId: plan.planId, stage: 'practice', requestId: slot.requestId,
      role: 'primary', provider, model,
      source: route?.source || slot.source || '',
      requested: route ? { provider, model, source: route.source || slot.source || '' } : undefined,
      hostConfirmed: false, hostActualModel: null,
      status, finishKind: call?.finishKind || null, usage, usageKnown,
      error: slot.error || call?.error || null,
    }).catch(() => {})
  }

  async function runPlan(planId, entry) {
    const { controller } = entry
    let workId = entry.workId
    try {
      for (;;) {
        if (entry.pauseRequested || controller.signal.aborted) {
          await updatePlan(workId, planId, plan => {
            if (plan.answers.some(answer => answer.status === 'running')) {
              for (const answer of plan.answers) {
                if (answer.status === 'running') {
                  answer.status = 'paused'
                  answer.partialText = answer.partialText || ''
                }
              }
            }
            plan.status = 'paused'
            plan.updatedAt = nowIso()
            return { value: null }
          })
          return
        }
        const { plan } = await getPlan(workId, planId)
        const done = (plan.answers || []).filter(item => item.status === 'done')
        if (done.length >= plan.attemptsTarget) break
        const opened = await store.getWork(workId)
        const chapters = orderedChapters(opened)
        const spec = parseInput(opened.work, chapters, { ...plan, attempts: plan.attemptsTarget })
        const built = await buildPreview(workId, spec)
        const nextIndex = done.length + 1
        const seq = (Number(plan.callSeq) || 0) + 1
        const requestId = requestIdOf(plan, nextIndex, seq)
        await updatePlan(workId, planId, current => {
          current.status = 'running'
          current.error = null
          current.callSeq = seq
          current.startedAt = current.startedAt || nowIso()
          current.answers = (current.answers || []).filter(answer => answer.status === 'done' || answer.status === 'running' || answer.status === 'failed' || answer.status === 'paused')
          let slot = current.answers.find(answer => answer.index === nextIndex && answer.status !== 'done')
          if (!slot) {
            slot = {
              index: nextIndex, status: 'running', text: '', partialText: '',
              createdAt: nowIso(), answeredAt: null, requestId, route: null, usage: null, usageKnown: false, error: null,
            }
            current.answers.push(slot)
          } else {
            Object.assign(slot, { status: 'running', text: '', partialText: '', error: null, requestId, answeredAt: null })
          }
          current.updatedAt = nowIso()
          return { value: null }
        })
        const maxTokens = spec.mode === 'write'
          ? Math.max(1024, Math.min(8000, Math.ceil((spec.targetChars || 600) * 2.2) + 512))
          : 1800
        let result
        try {
          result = await callStageModel({
            models, stage: 'write', recordStage: 'practice',
            system: SYSTEM_PROMPT, prompt: built.prompt, maxTokens,
            signal: controller.signal, modelOverride: spec.modelOverride || undefined,
          })
        } catch (error) {
          const cancelled = controller.signal.aborted || entry.pauseRequested || error?.code === 'generation-cancelled'
          const call = error?.details?.call || null
          await updatePlan(workId, planId, current => {
            const slot = current.answers.find(answer => answer.index === nextIndex && answer.status !== 'done')
            if (slot) {
              slot.status = cancelled ? 'paused' : 'failed'
              slot.partialText = slot.partialText || ''
              slot.requestId = requestId
              slot.route = call?.requested || call?.route || slot.route || null
              slot.error = errorInfo(error)
              slot.finishedAt = nowIso()
            }
            if (cancelled) {
              current.status = 'paused'
            } else {
              current.status = 'failed'
              current.error = errorInfo(error)
            }
            current.updatedAt = nowIso()
            return { value: null }
          })
          await recordPracticeUsage(
            plan,
            { requestId, route: call?.requested || null, usage: call?.usage || null, error: errorInfo(error) },
            call,
            cancelled ? 'cancelled' : 'failed',
          )
          return
        }
        const call = result.call || {
          provider: result.route?.provider || '', model: result.route?.model || '',
          source: result.route?.source || '', usage: result.usage || null,
          hostConfirmed: false, hostActualModel: null,
          requested: { provider: result.route?.provider || '', model: result.route?.model || '', source: result.route?.source || '' },
        }
        const route = call.requested || { provider: call.provider, model: call.model, source: call.source }
        const usageKnown = call.usageKnown !== undefined ? call.usageKnown === true : Boolean(call.usage && Number.isFinite(call.usage.inputTokens) && Number.isFinite(call.usage.outputTokens))
        await updatePlan(workId, planId, current => {
          const slot = current.answers.find(answer => answer.index === nextIndex && answer.status !== 'done')
          if (slot) {
            slot.status = 'done'
            slot.text = result.text
            slot.partialText = ''
            slot.requestId = requestId
            slot.answeredAt = nowIso()
            slot.finishedAt = nowIso()
            slot.route = route
            slot.source = route.source || ''
            slot.usage = result.usage || null
            slot.usageKnown = usageKnown
            slot.error = null
            slot.finishKind = result.finishKind || 'stop'
          }
          current.attemptsDone = current.answers.filter(answer => answer.status === 'done').length
          current.updatedAt = nowIso()
          return { value: null }
        })
        await recordPracticeUsage(plan, { requestId, route, usage: result.usage || null, usageKnown }, call, 'done')
        if (entry.pauseRequested || controller.signal.aborted) {
          await updatePlan(workId, planId, current => {
            current.status = 'paused'
            current.updatedAt = nowIso()
            return { value: null }
          })
          return
        }
      }
      await updatePlan(workId, planId, current => {
        current.attemptsDone = current.answers.filter(answer => answer.status === 'done').length
        current.status = current.attemptsDone >= current.attemptsTarget ? 'answered' : current.status
        current.answeredAt = current.status === 'answered' ? nowIso() : current.answeredAt
        current.error = null
        current.updatedAt = nowIso()
        return { value: null }
      })
    } catch (error) {
      await updatePlan(workId, planId, current => {
        if (current.status === 'running') {
          current.status = controller.signal.aborted ? 'paused' : 'failed'
          current.error = errorInfo(error)
          for (const answer of current.answers) {
            if (answer.status === 'running') answer.status = current.status === 'paused' ? 'paused' : 'failed'
          }
          current.updatedAt = nowIso()
        }
        return { value: null }
      }).catch(() => {})
    } finally {
      const current = active.get(planId)
      if (current === entry) active.delete(planId)
    }
  }

  async function start(workId, planId, options = {}) {
    const { plan } = await getPlan(workId, planId)
    if (['answered', 'completed'].includes(plan.status)) {
      return { ok: true, alreadyAnswered: true, plan: publicPlan(plan) }
    }
    if (active.has(planId)) {
      if (options.wait === true) await active.get(planId).done
      return publicPlan((await getPlan(workId, planId)).plan)
    }
    if (plan.status === 'running') {
      // Stale running state after an interrupted process: resume as paused.
      await updatePlan(workId, planId, current => {
        current.status = 'paused'
        for (const answer of current.answers) if (answer.status === 'running') answer.status = 'paused'
        return { value: null }
      })
    }
    const controller = new AbortController()
    const entry = { workId, controller, pauseRequested: false, done: null }
    active.set(planId, entry)
    await updatePlan(workId, planId, current => {
      current.status = 'running'
      current.error = null
      current.updatedAt = nowIso()
      return { value: null }
    })
    entry.done = runPlan(planId, entry)
    if (options.wait === true) await entry.done
    const latest = (await getPlan(workId, planId)).plan
    return publicPlan(latest)
  }

  async function pause(workId, planId) {
    const entry = active.get(planId)
    if (entry) {
      entry.pauseRequested = true
      try { entry.controller.abort() } catch {}
      await entry.done
      return publicPlan((await getPlan(workId, planId)).plan)
    }
    return updatePlan(workId, planId, plan => {
      if (plan.status === 'running') {
        plan.status = 'paused'
        for (const answer of plan.answers) if (answer.status === 'running') answer.status = 'paused'
      }
      plan.updatedAt = nowIso()
      return { value: publicPlan(plan) }
    })
  }

  async function resume(workId, planId, options = {}) {
    return await start(workId, planId, options)
  }

  async function wait(workId, planId) {
    const entry = active.get(planId)
    if (entry) await entry.done
    return publicPlan((await getPlan(workId, planId)).plan)
  }

  async function compare(workId, planId) {
    const { plan } = await getPlan(workId, planId)
    if (active.has(planId)) {
      throw new WorkshopError('practice-running', '练习还在作答中；请等全部回答保存后再对照。')
    }
    const done = (plan.answers || []).filter(item => item.status === 'done')
    if (done.length < plan.attemptsTarget || plan.attemptsDone < plan.attemptsTarget) {
      throw new WorkshopError('practice-answers-incomplete', '回答尚未全部保存，暂时不能对照原文；先完成本次设置的次数。')
    }
    if (plan.revealed && plan.reference) {
      return { plan: publicPlan(plan), reference: cloneJson(plan.reference) }
    }
    const opened = await store.getWork(workId)
    const chapter = opened.chapters.find(item => item.id === plan.targetChapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到目标章：${plan.targetChapterId}`)
    const material = await readChapterMaterial(workId, chapter)
    if (!material.text.trim()) throw new WorkshopError('practice-reference-empty', '目标章还没有可用于对照的正文（原文或已保存选稿）。')
    const reference = {
      chapterId: chapter.id,
      title: chapter.title || chapter.id,
      text: material.text,
      source: material.source,
      versionId: material.versionId,
      revealedAt: nowIso(),
    }
    await updatePlan(workId, planId, current => {
      current.revealed = true
      current.revealedAt = reference.revealedAt
      current.reference = reference
      current.updatedAt = nowIso()
      return { value: null }
    })
    const updated = (await getPlan(workId, planId)).plan
    return { plan: publicPlan(updated), reference: cloneJson(reference) }
  }

  async function evaluate(workId, planId, input = {}) {
    return updatePlan(workId, planId, async plan => {
      if (plan.revealed !== true) throw new WorkshopError('practice-not-revealed', '请先保存全部回答并点击对照原章，再填写作者评价。')
      const verdict = VERDICTS.includes(input.verdict) ? input.verdict : ''
      if (!verdict) throw new WorkshopError('invalid-input', '评价只能是 more-reasonable、different-but-reasonable、needs-work 或 uncertain。')
      let transferChapterId = cleanText(input.transferChapterId, 80)
      if (transferChapterId) {
        const opened = await store.getWork(workId)
        if (!opened.chapters.some(chapter => chapter.id === transferChapterId)) {
          throw new WorkshopError('chapter-not-found', `找不到迁移复查章节：${transferChapterId}`)
        }
        if (usedChapterIdsOf(plan).includes(transferChapterId)) {
          throw new WorkshopError('practice-transfer-used', '迁移复查需要另选一个未参与本次练习的场景（不能是本次题面材料章或目标章）。')
        }
      }
      const evaluation = {
        verdict,
        verdictLabel: PRACTICE_VERDICT_LABELS[verdict],
        notes: listText(input.notes, 3000),
        counterexample: listText(input.counterexample, 2000),
        uncertainties: listText(input.uncertainties, 2000),
        evaluatedAt: nowIso(),
        ...(transferChapterId ? { transferChapterId } : {}),
      }
      plan.evaluations = [...(Array.isArray(plan.evaluations) ? plan.evaluations : []), evaluation]
      plan.evaluation = evaluation
      plan.status = 'completed'
      plan.completedAt = nowIso()
      plan.updatedAt = nowIso()
      return { value: publicPlan(plan) }
    })
  }

  async function createSuggestion(workId, planId, input = {}) {
    return locks.run(workId, async () => {
      const { doc, plan } = await getPlan(workId, planId)
      if (plan.revealed !== true || plan.status !== 'completed') {
        throw new WorkshopError('practice-not-evaluated', '请先对照原章并保存作者评价，再把练习建议保存为候选写法。')
      }
      if (!knowledge) throw new WorkshopError('not-ready', '学徒知识服务未加载。')
      if (plan.suggestion?.knowledgeId) {
        let existing = null
        try { existing = await knowledge.get(plan.suggestion.knowledgeId) } catch {}
        if (existing) return { plan: publicPlan(plan), knowledge: existing }
      }
      const evaluation = plan.evaluation || {}
      const defaultPractice = [
        evaluation.notes ? `作者练习评价：${evaluation.notes}` : '',
        `练习问题：${plan.question}`,
        evaluation.counterexample ? `反例/不适用：${evaluation.counterexample}` : '',
      ].filter(Boolean).join('\n') || `在相近场景练习「${plan.question}」时，先核对人物动机、知情边界、信息揭示与后果。`
      const name = cleanText(input.name, 120) || `自愿练习·${plan.dimension || '其他'}（${plan.targetChapterTitle || plan.targetChapterId}）`.slice(0, 120)
      const saved = await knowledge.save({
        scope: 'work', workId, workTitle: plan.workTitle || '',
        name: name.slice(0, 120),
        dimension: plan.dimension || '其他',
        practice: cleanText(input.practice, 4000) || defaultPractice.slice(0, 4000),
        whenToUse: cleanText(input.whenToUse, 2000) || `《${plan.workTitle || ''}》相近场景；先看截止点之前的材料，不预设后续答案。`,
        exceptions: cleanText(input.exceptions, 2000) || evaluation.counterexample || '仅为单次练习的作者反思候选；不同但合理的处理也可成立，尚需更多迁移场景验证。',
        effect: evaluation.verdictLabel ? `作者自评：${evaluation.verdictLabel}` : '',
        authorNote: [evaluation.notes, evaluation.uncertainties ? `仍不确定：${evaluation.uncertainties}` : ''].filter(Boolean).join('\n'),
        status: 'candidate',
        source: {
          workId, workTitle: plan.workTitle || '', chapterId: plan.targetChapterId,
          chapterTitle: plan.targetChapterTitle || '', quote: plan.question.slice(0, 500),
          note: `来自自愿练习 ${plan.planId}；仅为候选，作者启用后才进入写作检索。`,
        },
      })
      plan.suggestion = { status: 'saved', knowledgeId: saved.id, text: saved.practice, savedAt: nowIso() }
      plan.updatedAt = nowIso()
      await writeDoc(workId, doc)
      return { plan: publicPlan(plan), knowledge: saved }
    })
  }

  async function dismissSuggestion(workId, planId) {
    return locks.run(workId, async () => {
      const { doc, plan } = await getPlan(workId, planId)
      const knowledgeId = plan.suggestion?.knowledgeId || ''
      if (knowledgeId && knowledge) {
        try { await knowledge.save({ id: knowledgeId, status: 'disabled' }) } catch {}
      }
      plan.suggestion = { ...(plan.suggestion || {}), status: 'dismissed', dismissedAt: nowIso() }
      plan.updatedAt = nowIso()
      await writeDoc(workId, doc)
      return publicPlan(plan)
    })
  }

  async function get(workId) {
    return {
      plans: await plans(workId),
      suggestions: await suggestions(workId),
      unusedChapters: await unusedChapters(workId, null),
      capabilities: {
        manual: true,
        scheduled: false,
        note: '当前仅提供手动入口：保存计划后由作者主动开始，不自动定时运行；暂停/失败后可从已完成回答继续。',
      },
    }
  }

  async function listForTasks(workId) {
    return await plans(workId)
  }

  async function recoverInterrupted() {
    let recovered = 0
    let works = []
    try { works = await store.listWorks() } catch { return 0 }
    for (const summary of works) {
      try {
        let changed = false
        await locks.run(summary.id, async () => {
          const doc = await readDoc(summary.id)
          for (const plan of doc.plans) {
            if (plan.status === 'running') {
              plan.status = 'paused'
              plan.error = { code: 'interrupted', message: '插件重启时练习被中断；已完成回答保留，可继续未完成次数。' }
              for (const answer of plan.answers || []) if (answer.status === 'running') answer.status = 'paused'
              plan.updatedAt = nowIso()
              changed = true
              recovered += 1
            }
          }
          if (changed) await writeDoc(summary.id, doc)
        })
      } catch {}
    }
    return recovered
  }

  function dispose() {
    for (const entry of active.values()) {
      try { entry.pauseRequested = true; entry.controller.abort() } catch {}
    }
  }

  return {
    preview, suggestions, createPlan, get, plans, start, pause, resume, wait,
    compare, evaluate, createSuggestion, dismissSuggestion, unusedChapters,
    listForTasks, recoverInterrupted, dispose,
    _file: docFile,
  }
}
