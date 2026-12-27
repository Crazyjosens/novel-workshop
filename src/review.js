/**
 * Manual review and bounded, cancellable revision jobs.
 *
 * - action 'review': evidence-based issues only, never edits text.
 * - action 'revise': up to 5 author-chosen model rounds; every revised text is
 *   saved as a NEW immutable version; the pre-revision draft is always kept.
 * - can revise only selected paragraphs (JSON revisedParagraphs is applied
 *   locally, untouched paragraphs stay byte-identical) and can require literal
 *   passages to be preserved; a revision that drops preserved text is rejected.
 * - failures/cancellation keep all saved versions; reading and writing continue.
 */
import { WorkshopError, errorInfo, errorText } from './errors.js'
import { callStageModel, parseJsonObject } from './llm-call.js'
import { KeyedMutex, clampInteger, normalizeText, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'

const REVIEW_DIMENSIONS = ['人物', '对白', '情节', '因果', '设定', '读感', '节奏', '重复', '其他']
const MAX_REVIEW_TEXT = 24000
const ACTIVE = new Set(['queued', 'running'])

const REVIEW_SYSTEM = [
  '你是中文小说工作室的审稿/改稿编辑。只做有原文证据的有限审读与可选局部修订；不重写故事、不改主线、不添加新设定。',
  '审读时分开看：人物动机与口吻（旁白与人物对白不同）、情节因果与选择的后果、设定/时间/人物知情一致性、读者信息释放与读感、节奏、重复与机械表达。',
  '个人风格偏好只能作为建议，不能当成硬错；不要输出 AI 检测分数、等级或“AI 率”。问题必须引用原文片段；没有证据就少说或不說。',
  '修订时保留原叙述视角、人物口吻、本书文风与作者批准的关键约束；只改必要的地方，保留原文的优点与章内重要情节。',
  '只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。',
].join('\n')

function isCompleteRead(read) {
  if (!read || !String(read.text || '').trim()) return false
  if (read.source === 'original') return true
  const version = read.version
  if (!version) return false
  return version.complete !== false && version.kind !== 'generated-partial'
}

function versionKeyOf(read) {
  return read?.versionId || (read?.source === 'original' ? 'original' : '')
}

function compact(value, max) {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function squeeze(value) {
  return String(value || '').replace(/\s+/g, '')
}

function findOffset(text, quote) {
  if (!quote) return -1
  const direct = text.indexOf(quote)
  if (direct >= 0) return direct
  const target = squeeze(quote)
  if (!target) return -1
  let cursor = 0
  let built = ''
  const map = []
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index]
    if (/\s/.test(ch)) continue
    built += ch
    map.push(index)
  }
  cursor = built.indexOf(target)
  return cursor >= 0 ? map[cursor] : -1
}

export function splitParagraphOrdinals(text) {
  const lines = normalizeText(text).split('\n')
  const ordinals = []
  let ordinal = 0
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    if (lines[lineIndex].trim()) {
      ordinal += 1
      ordinals.push({ ordinal, lineIndex, text: lines[lineIndex] })
    }
  }
  return { lines, ordinals }
}

export function applyParagraphRevisions(text, revisions, allowedOrdinals = null) {
  const { lines, ordinals } = splitParagraphOrdinals(text)
  const byOrdinal = new Map(ordinals.map(item => [item.ordinal, item]))
  const allowed = allowedOrdinals && allowedOrdinals.length > 0 ? new Set(allowedOrdinals) : null
  const changes = []
  for (const revision of Array.isArray(revisions) ? revisions : []) {
    const ordinal = Number(revision?.index)
    if (!Number.isInteger(ordinal) || !byOrdinal.has(ordinal)) continue
    if (allowed && !allowed.has(ordinal)) continue
    const next = normalizeText(revision?.text ?? '').replace(/\n+$/, '')
    if (!next.trim()) continue
    const current = byOrdinal.get(ordinal).text
    if (next === current) continue
    changes.push({ ordinal, lineIndex: byOrdinal.get(ordinal).lineIndex, text: next })
  }
  if (changes.length === 0) return { text, changedOrdinals: [] }
  // Replace from the bottom so earlier line indexes stay valid.
  for (const change of changes.sort((a, b) => b.lineIndex - a.lineIndex)) {
    lines.splice(change.lineIndex, 1, ...change.text.split('\n'))
  }
  return { text: lines.join('\n'), changedOrdinals: changes.map(item => item.ordinal).sort((a, b) => a - b) }
}

export function createReviewService({ store, models, blueprint, feedback, runner }) {
  const locks = new KeyedMutex()
  const active = new Map()
  const activeByWork = new Map()
  const jobsFile = workId => `${store.workDir(workId)}/reviews/jobs.json`

  async function readJobs(workId) {
    const raw = await readJson(jobsFile(workId), null)
    return raw && Array.isArray(raw.jobs) ? raw.jobs : []
  }

  async function writeJobs(workId, jobs) {
    await writeJsonAtomic(jobsFile(workId), { schemaVersion: 1, updatedAt: nowIso(), jobs: jobs.slice(-60) })
  }

  async function persist(job) {
    await locks.run(`review-jobs:${job.workId}`, async () => {
      const jobs = await readJobs(job.workId)
      const index = jobs.findIndex(item => item.jobId === job.jobId)
      job.updatedAt = nowIso()
      if (index >= 0) jobs[index] = job
      else jobs.push(job)
      await writeJobs(job.workId, jobs)
    })
  }

  function publicJob(job) {
    if (!job) return null
    return JSON.parse(JSON.stringify(job))
  }

  function normalizeParagraphList(value, text) {
    const out = []
    if (!Array.isArray(value)) return out
    const { ordinals } = splitParagraphOrdinals(text)
    for (const item of value) {
      if (Number.isInteger(item) && item >= 1) {
        if (item <= ordinals.length) out.push(item)
      } else if (typeof item === 'string' && item.trim()) {
        const needle = squeeze(item).slice(0, 60)
        if (!needle) continue
        for (const entry of ordinals) {
          if (squeeze(entry.text).includes(needle)) { out.push(entry.ordinal); break }
        }
      }
    }
    return [...new Set(out)].sort((a, b) => a - b)
  }

  async function outlineBlock(workId, chapterId) {
    try {
      const state = await blueprint.getState(workId, { includeTrialText: false, proposalLimit: 1, trialLimit: 1 })
      const outline = state?.blueprint?.chapterOutlines?.[chapterId] || null
      const approval = (state?.approvals || []).find(item => (item.chapterIds || []).includes(chapterId)) || null
      const outlineText = outline
        ? [['本章概要', outline.summary], ['本章目标', outline.goal], ['人物行动', outline.action], ['行动动机', outline.motivation],
          ['冲突', outline.conflict], ['因果', outline.causality], ['关系', outline.relationships], ['读者已知', outline.readerKnown],
          ['暂缓揭晓', outline.deferredReveal], ['必要承接', outline.continuity], ['章内约束', outline.constraints]]
          .filter(([, value]) => typeof value === 'string' && value.trim()).map(([label, value]) => `${label}：${value.trim()}`).join('\n')
        : '（本章暂无正式章纲）'
      return `${outlineText}${approval?.constraints ? `\n作者批准约束：${approval.constraints}` : ''}`
    } catch {
      return '（章纲读取失败；请按已有正文与作者要求审读，不假设未提供的设定）'
    }
  }

  async function buildPrompt(job, text, round) {
    const opened = await store.getWork(job.workId)
    const chapter = opened.chapters.find(item => item.id === job.chapterId)
    const outline = await outlineBlock(job.workId, job.chapterId)
    const cuts = text.length > MAX_REVIEW_TEXT ? `（正文较长，仅提供前 ${MAX_REVIEW_TEXT} 字；审读范围以所给文本为准）` : ''
    const revise = job.action === 'revise'
    const paragraphsMode = revise && Array.isArray(job.targetParagraphs) && job.targetParagraphs.length > 0
    const schema = revise
      ? (paragraphsMode
        ? { verdict: 'issues 或 pass', issues: [{ dimension: '人物/对白/情节/因果/设定/读感/节奏/重复/其他', quote: '原文片段（≤80字，须能在原文找到）', problem: '具体问题', suggestion: '局部修改建议' }], revisedParagraphs: [{ index: '段落序号（从 1 开始，只允许作者指定的段）', text: '该段修订后的完整文字' }] }
        : { verdict: 'issues 或 pass', issues: [{ dimension: '同上维度之一', quote: '原文片段（≤80字，须能在原文找到）', problem: '具体问题', suggestion: '局部修改建议' }], revisedText: '在保留原文优点与章内重要情节前提下完成必要局部修订后的完整正文；若无需修订留空字符串' })
      : { verdict: 'issues 或 pass', issues: [{ dimension: '人物/对白/情节/因果/设定/读感/节奏/重复/其他', quote: '原文片段（≤80字，须能在原文找到）', problem: '具体问题', suggestion: '局部修改建议' }] }
    const lines = [
      `【作品】《${opened.work.title}》`,
      `【章节】${chapter?.title || job.chapterId}（${job.chapterId}），起始版本 ${versionKeyOf(job.startRead || {}) || job.startVersionId || '当前稿'}，${text.length} 字，第 ${round}/${job.rounds} 轮，任务：${revise ? '审读并按以下方式改稿' : '只审不改'}`,
      `【本章章纲与约束】\n${outline}`,
      job.instructions ? `【作者本次审稿/改稿补充要求】\n${compact(job.instructions, 3000)}` : '',
      paragraphsMode ? `【改稿范围：只改作者选中的段落】\n段落序号（按非空行从 1 开始）：${job.targetParagraphs.join('、')}\n其余段落必须原样保留；请用 revisedParagraphs 返回这些段修订后的完整文字，不要返回整章。` : '',
      Array.isArray(job.preserveQuotes) && job.preserveQuotes.length > 0
        ? `【必须逐字保留的原文片段（不得改写、删除或移动得太远）】\n${job.preserveQuotes.map((quote, index) => `${index + 1}. ${compact(quote, 400)}`).join('\n')}`
        : '',
      `【待审正文】${cuts}\n${text.length > MAX_REVIEW_TEXT ? text.slice(0, MAX_REVIEW_TEXT) : text}`,
      '【任务】按维度检查并只列出有原文依据的具体问题，最多 6 条；每条给局部建议。不要把个人风格偏好当成硬错，不要编造原文没有的问题。' + (revise ? ' 然后在保留优点与重要情节的前提下给出必要修订；没有必要时把修订内容留空。' : ''),
      `【输出 JSON】\n${JSON.stringify(schema, null, 2)}`,
    ]
    return lines.filter(Boolean).join('\n\n')
  }

  function validateIssues(parsed, text) {
    const issues = (Array.isArray(parsed?.issues) ? parsed.issues : []).slice(0, 6).map(item => {
      const quote = compact(String(item?.quote || '').trim(), 160)
      const offset = findOffset(text, quote)
      return {
        dimension: REVIEW_DIMENSIONS.includes(item?.dimension) ? item.dimension : '其他',
        quote,
        problem: compact(String(item?.problem || '').trim(), 600),
        suggestion: compact(String(item?.suggestion || '').trim(), 600),
        quoteVerified: offset >= 0,
        ...(offset >= 0 ? { offset } : {}),
      }
    }).filter(item => item.problem || item.suggestion)
    const verdict = issues.length === 0 && (parsed?.verdict === 'pass' || issues.length === 0) ? 'pass' : 'issues'
    return { issues, verdict }
  }

  async function appendUsage(job, round, result) {
    try {
      await store.appendUsageRecord({
        at: nowIso(), workId: job.workId, chapterId: job.chapterId, jobId: job.jobId, attempt: round,
        provider: result.route.provider, model: result.route.model,
        status: 'done', finishKind: result.finishKind || 'stop', usage: result.usage, stage: 'review',
      })
    } catch {}
  }

  async function runJob(job, controller) {
    try {
      for (let round = 1; round <= job.rounds; round += 1) {
        if (controller.signal.aborted) throw new WorkshopError('generation-cancelled', '改稿已停止。已保存的版本保留。', { reason: 'author-cancel' })
        job.status = 'running'
        job.currentRound = round
        job.updatedAt = nowIso()
        await persist(job)
        const read = await store.readChapterText(job.workId, job.chapterId)
        const currentText = normalizeText(read.text || '')
        if (!currentText.trim()) throw new WorkshopError('review-empty-text', '章节没有正文，无法审稿或改稿。')
        const prompt = await buildPrompt(job, currentText, round)
        const paragraphsMode = job.action === 'revise' && Array.isArray(job.targetParagraphs) && job.targetParagraphs.length > 0
        // Review output is JSON that includes original quotes and suggestions;
        // reasoning-capable providers may also spend part of the same budget
        // before emitting it. A too-small fixed cap caused real truncated
        // reviews in stage 05 verification, so keep generous headroom (without
        // exceeding the 12000-token stage budget used by batch review).
        const maxTokens = job.action === 'review'
          ? 6000
          : paragraphsMode
            ? 6000
            : clampInteger(Math.ceil(currentText.length * 2.5) + 3500, 6000, 12000, 7000)
        const result = await callStageModel({ models, stage: 'review', system: REVIEW_SYSTEM, prompt, maxTokens, signal: controller.signal })
        await appendUsage(job, round, result)
        let parsed
        try {
          parsed = parseJsonObject(result.text, 'review-format')
        } catch (error) {
          job.roundsHistory.push({ round, at: nowIso(), status: 'failed', error: errorInfo(error), route: result.route, usage: result.usage || null })
          throw error
        }
        const { issues, verdict } = validateIssues(parsed, currentText)
        const roundRecord = {
          round, at: nowIso(), status: 'done', verdict, issues, route: result.route, usage: result.usage || null,
          revised: false, savedVersionId: null, rejectedReason: '',
        }
        job.issues = issues
        job.roundsHistory.push(roundRecord)
        if (job.action !== 'revise') {
          roundRecord.status = 'review-only'
          continue
        }
        let revisedText = ''
        let changedOrdinals = []
        if (paragraphsMode) {
          const applied = applyParagraphRevisions(currentText, parsed.revisedParagraphs, job.targetParagraphs)
          revisedText = applied.text
          changedOrdinals = applied.changedOrdinals
          if (!Array.isArray(parsed.revisedParagraphs)) {
            roundRecord.rejectedReason = '模型没有按作者选中的段落返回 revisedParagraphs，本次修订未采用。'
          }
        } else {
          revisedText = typeof parsed.revisedText === 'string' ? normalizeText(parsed.revisedText).trim() : ''
        }
        const originalTrimmed = currentText.trim()
        if (!roundRecord.rejectedReason) {
          if (!revisedText || revisedText.trim() === originalTrimmed) {
            roundRecord.status = 'no-change'
            await persist(job)
            if (issues.length === 0) break
            continue
          }
          if (Array.isArray(job.preserveQuotes) && job.preserveQuotes.length > 0) {
            const missing = job.preserveQuotes.filter(quote => !squeeze(revisedText).includes(squeeze(quote)))
            if (missing.length > 0) {
              roundRecord.rejectedReason = `修订稿没有保留作者指定保留的内容（${missing.map(item => `「${compact(item, 30)}」`).join('、')}），本次修订未采用，原正文保留。`
            }
          }
          if (!roundRecord.rejectedReason && !paragraphsMode && revisedText.length < Math.max(80, Math.floor(originalTrimmed.length * 0.55))) {
            roundRecord.rejectedReason = '修订稿明显短于原文，疑似截断，已保留原正文。'
          } else if (!roundRecord.rejectedReason && !paragraphsMode && revisedText.length > Math.ceil(originalTrimmed.length * 2.5) + 800) {
            roundRecord.rejectedReason = '修订稿长度异常膨胀，已保留原正文。'
          }
        }
        if (roundRecord.rejectedReason) {
          roundRecord.status = 'rejected'
          job.lastRejectedReason = roundRecord.rejectedReason
          await persist(job)
          if (job.preserveQuotes?.length && roundRecord.rejectedReason.startsWith('修订稿没有保留')) break
          continue
        }
        const saved = await store.saveVersion(job.workId, job.chapterId, revisedText, {
          kind: 'reviewed',
          source: paragraphsMode ? 'paragraph-revision' : 'review-revision',
          complete: true,
          route: result.route,
          usage: result.usage || undefined,
          note: `${paragraphsMode ? `按作者选中段落改稿（第 ${changedOrdinals.join('、')} 段）` : `第 ${round} 轮审稿改稿`}：${issues.length ? issues.slice(0, 3).map(item => item.problem || item.suggestion).filter(Boolean).join('；') : '未列出问题'}（基于 ${versionKeyOf(read) || '当前稿'}；原版本保留）`.slice(0, 500),
        })
        roundRecord.revised = true
        roundRecord.savedVersionId = saved.version.id
        roundRecord.changedOrdinals = changedOrdinals
        job.savedVersionIds.push(saved.version.id)
        job.latestVersionId = saved.version.id
        if (feedback) {
          try {
            await feedback.recordAiRevision(job.workId, job.chapterId, read, { version: saved.version, text: revisedText }, {
              note: `第 ${round} 轮审稿改稿（原版本 ${versionKeyOf(read) || '当前稿'} 保留）`,
              comment: job.instructions || '',
            })
          } catch {}
        }
        await persist(job)
      }
      job.status = 'done'
      job.finishedAt = nowIso()
      await persist(job)
    } catch (error) {
      const info = errorInfo(error)
      if (controller.signal.aborted || info.code === 'generation-cancelled') {
        job.status = 'cancelled'
        job.error = { code: 'cancelled', message: '改稿已停止；已保存的新版本与初稿都保留。' }
      } else {
        job.status = 'failed'
        job.error = { code: info.code, message: info.message || errorText(error) }
      }
      job.finishedAt = nowIso()
      await persist(job).catch(() => {})
    } finally {
      active.delete(job.jobId)
      if (activeByWork.get(job.workId) === job.jobId) activeByWork.delete(job.workId)
    }
  }

  async function start(input = {}) {
    const workId = String(input.workId || '')
    const opened = await store.getWork(workId)
    const chapterId = String(input.chapterId || opened.work.selectedChapterId || opened.chapters[0]?.id || '')
    const chapter = opened.chapters.find(item => item.id === chapterId)
    if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    if (activeByWork.has(workId)) {
      const busy = activeByWork.get(workId)
      throw new WorkshopError('work-busy', `这部作品正在进行审稿/改稿（${busy}）。请等待完成、停止，或稍后重试。`, { jobId: busy })
    }
    const read = input.versionId ? await store.readChapterText(workId, chapterId, { versionId: input.versionId }) : await store.readChapterText(workId, chapterId)
    const text = normalizeText(read.text || '')
    if (!text.trim()) throw new WorkshopError('review-empty-text', '章节没有正文，无法审稿或改稿。')
    if (read.source !== 'original' && !isCompleteRead(read)) throw new WorkshopError('review-incomplete-text', '当前稿是残稿或不完整版本；请先选择/编辑成完整稿，或明确选择要审的版本。')
    const action = input.action === 'review' || input.revise === false ? 'review' : 'revise'
    const rounds = action === 'revise' ? clampInteger(input.rounds ?? 1, 1, 5, 1) : 1
    const instructions = compact(typeof input.instructions === 'string' ? input.instructions.trim() : '', 3000)
    const preserveQuotes = (Array.isArray(input.preserveQuotes) ? input.preserveQuotes : [])
      .filter(item => typeof item === 'string' && item.trim().length >= 2)
      .map(item => compact(item.trim(), 1000)).slice(0, 12)
    const targetParagraphs = normalizeParagraphList(input.targetParagraphs, text)
    const job = {
      schemaVersion: 1,
      jobId: `rv_${Date.now().toString(36)}_${randomShortId(3)}`,
      workId, chapterId, action, rounds,
      instructions,
      preserveQuotes,
      targetParagraphs,
      startVersionId: versionKeyOf(read) || null,
      startChars: text.length,
      status: 'queued',
      currentRound: 0,
      issues: [],
      roundsHistory: [],
      savedVersionIds: [],
      latestVersionId: null,
      lastRejectedReason: '',
      error: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      finishedAt: null,
    }
    const controller = new AbortController()
    active.set(job.jobId, { controller, job })
    activeByWork.set(workId, job.jobId)
    await persist(job)
    // Detach: runJob persists its own terminal state and never throws to caller.
    runJob(job, controller).catch(() => {})
    return publicJob(job)
  }

  async function getJob(workId, jobId) {
    if (jobId) {
      const live = active.get(jobId)
      if (live?.job) return publicJob(live.job)
    }
    const jobs = await readJobs(workId)
    if (jobId) {
      const found = jobs.find(item => item.jobId === jobId)
      if (!found) throw new WorkshopError('review-job-not-found', `找不到审稿/改稿任务：${jobId}`)
      return publicJob(found)
    }
    return null
  }

  async function listJobs(workId, chapterId) {
    const jobs = await readJobs(workId)
    return jobs.filter(job => !chapterId || job.chapterId === chapterId).slice().reverse().map(publicJob)
  }

  async function waitFor(workId, jobId, options = {}) {
    const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 300000)
    const started = Date.now()
    for (;;) {
      const job = await getJob(workId, jobId)
      if (!ACTIVE.has(job.status)) return job
      if (Date.now() - started > timeoutMs) return job
      await new Promise(resolve => setTimeout(resolve, 250))
    }
  }

  async function stop(workId, jobId) {
    let id = jobId
    if (!id) {
      const jobs = await readJobs(workId)
      const current = jobs.slice().reverse().find(job => ACTIVE.has(job.status))
      id = current?.jobId || activeByWork.get(workId)
    }
    if (id && active.has(id)) {
      active.get(id).controller.abort()
      // Wait briefly for runJob to persist its terminal state.
      const deadline = Date.now() + 4000
      while (active.has(id) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50))
    }
    if (!id) {
      const jobs = await readJobs(workId)
      const current = jobs.slice().reverse().find(job => ACTIVE.has(job.status))
      if (!current) throw new WorkshopError('review-job-not-found', '没有正在运行的审稿/改稿任务。')
      current.status = 'cancelled'
      current.error = { code: 'cancelled', message: '已标记停止；已保存的版本保留。' }
      current.finishedAt = nowIso()
      await persist(current)
      return publicJob(current)
    }
    return getJob(workId, id)
  }

  /** Whole-chapter rewrite through the normal writing runner (old versions kept). */
  async function rewrite(workId, chapterId, input = {}) {
    if (!runner) throw new WorkshopError('not-ready', '写作任务服务未加载，无法整章重写。')
    const instruction = [
      '整章重写：沿用已确认的章纲、人物设定和主线，重新组织并写出这一章；不要沿用当前底稿的措辞和句式，但仍要遵守已确认的设定与连续性。',
      typeof input.instructions === 'string' && input.instructions.trim() ? `作者补充要求：${input.instructions.trim().slice(0, 2000)}` : '',
    ].filter(Boolean).join('\n')
    const job = await runner.start({
      workId, chapterId, mode: 'chapter',
      targetChars: Number.isFinite(input.targetChars) ? input.targetChars : undefined,
      instruction,
    })
    return { action: 'rewrite', jobId: job.jobId, generateJob: job }
  }

  async function recoverInterrupted() {
    let recovered = 0
    let works = []
    try { works = await store.listWorks() } catch {}
    for (const summary of works) {
      try {
        const jobs = await readJobs(summary.id)
        let changed = false
        for (const job of jobs) {
          if (!ACTIVE.has(job.status)) continue
          job.status = 'cancelled'
          job.error = { code: 'interrupted', message: '插件重启时任务被中断；已保存的版本保留，可重新开始审稿/改稿。' }
          job.finishedAt = nowIso()
          job.updatedAt = nowIso()
          recovered += 1
          changed = true
        }
        if (changed) await writeJobs(summary.id, jobs)
      } catch {}
    }
    return recovered
  }

  function dispose() {
    for (const entry of active.values()) {
      try { entry.controller.abort() } catch {}
    }
  }

  return { start, getJob, listJobs, waitFor, stop, rewrite, recoverInterrupted, dispose, REVIEW_DIMENSIONS }
}
