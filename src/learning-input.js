import { WorkshopError } from './errors.js'
import { suggestLearningQuestions } from './analysis.js'
import { asRecord, requiredString, optionalString } from './entry-input.js'

export async function learningQuestionsFor(feedback, workIds = []) {
  const ids = [...new Set((Array.isArray(workIds) ? workIds : []).filter(id => typeof id === 'string' && id.trim()))]
  if (!ids.length) return []
  const entries = []
  for (const workId of ids) {
    if (!feedback || typeof feedback.readDoc !== 'function') continue
    try {
      const doc = await feedback.readDoc(workId)
      for (const entry of (doc?.entries || [])) {
        if (entry && typeof entry === 'object') entries.push({ ...entry, workId: entry.workId || workId })
      }
    } catch {}
  }
  return suggestLearningQuestions(entries)
}

function collectForbiddenTerms(work, summary, chapters, progress) {
  const terms = new Set()
  const add = value => {
    if (typeof value !== 'string') return
    const text = value.trim()
    if (text.length >= 2) terms.add(text)
  }
  add(work?.title)
  add(work?.author)
  const data = summary && typeof summary === 'object' ? summary : {}
  for (const item of Array.isArray(data.characters) ? data.characters : []) {
    add(item?.name)
    add(item?.realName)
    for (const alias of Array.isArray(item?.aliases) ? item.aliases : []) add(alias)
  }
  for (const item of Array.isArray(data.world) ? data.world : []) {
    add(item?.name)
    add(item?.title)
    add(item?.place)
    add(item?.location)
  }
  for (const item of Array.isArray(data.plots) ? data.plots : []) {
    add(item?.name)
    add(item?.title)
  }
  for (const chapter of Array.isArray(chapters) ? chapters : []) add(chapter?.title)
  for (const row of Array.isArray(progress?.chapters) ? progress.chapters : []) add(row?.title)
  return [...terms]
}

export async function comparisonInputFrom({ store, analysis }, payload) {
  const workIds = Array.isArray(payload.workIds)
    ? [...new Set(payload.workIds.filter(id => typeof id === 'string' && id.trim()).map(id => id.trim()))]
    : []
  if (workIds.length < 2) throw new WorkshopError('invalid-input', '多书比较至少选择两部作品。')
  const question = requiredString(payload, 'question', 'question')
  const dimension = optionalString(payload, 'dimension').trim() || '其他'
  const scope = asRecord(payload.scope)
  const includeArchives = scope.includeArchives !== false
  const includeSpecial = scope.includeSpecial !== false
  const chapterIds = Array.isArray(scope.chapterIds)
    ? [...new Set(scope.chapterIds.filter(id => typeof id === 'string' && id.trim()).map(id => id.trim()))]
    : []
  const books = []
  const allTerms = new Set()
  for (const id of workIds) {
    let opened
    try {
      opened = await store.getWork(id)
    } catch (error) {
      if (error instanceof WorkshopError) throw error
      throw new WorkshopError('work-not-found', `找不到作品：${id}`)
    }
    const work = opened?.work || {}
    const archive = await analysis.getArchive(id, { includeDeepReads: true })
    let learning = { targets: [] }
    try {
      if (typeof analysis.getSpecialLearning === 'function') learning = await analysis.getSpecialLearning(id)
    } catch {}
    const chapters = (opened?.chapters || []).map(ch => ({ chapterId: ch.id, title: ch.title || '', order: ch.order }))
    const terms = collectForbiddenTerms(work, archive.summary, chapters, archive.progress)
    for (const term of terms) allTerms.add(term)
    books.push({
      workId: id,
      workTitle: work.title || '',
      author: work.author || '',
      summary: includeArchives ? (archive.summary || null) : null,
      chapters,
      coverage: {
        analyzedChapters: archive.progress?.analyzedChapters ?? 0,
        totalChapters: archive.progress?.totalChapters ?? chapters.length,
        honestNote: archive.progress?.honestNote || archive.honestNote || '',
        chapters: (archive.progress?.chapters || []).map(row => ({
          chapterId: row.chapterId,
          title: row.title || row.chapterTitle || '',
          status: row.status || 'pending',
          analyzed: row.status === 'done',
        })),
      },
      special: includeSpecial
        ? (learning.targets || []).map(target => ({
          targetId: target.id,
          id: target.id,
          chapterId: target.chapterId,
          chapterTitle: target.chapterTitle || '',
          versionId: target.versionId ?? null,
          versionLabel: target.versionLabel || '',
          source: target.source || '',
          draft: target.draft === true,
          question: target.question || '',
          dimension: target.dimension || '',
          status: target.status || 'pending',
          items: Array.isArray(target.items) ? target.items : [],
          coverage: target.coverage || null,
          summary: target.summary || '',
        }))
        : [],
      deepReads: includeArchives ? (archive.deepReads || []) : [],
      forbiddenTerms: terms,
    })
  }
  return {
    question, dimension, books,
    forbiddenTerms: [...allTerms],
    scope: { includeArchives, includeSpecial, chapterIds },
  }
}

export async function specialLearningFor({ analysis, feedback }, workId) {
  return {
    learning: await analysis.getSpecialLearning(workId),
    questions: await learningQuestionsFor(feedback, [workId]),
  }
}
