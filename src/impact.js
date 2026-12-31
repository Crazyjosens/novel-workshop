import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { WorkshopError } from './errors.js'
import { KeyedMutex, nowIso, readJson, writeJsonAtomic } from './util.js'
import { buildDownstreamImpacts } from './evidence.js'

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function outlineHasContent(outline) {
  return Boolean(outline && Object.values(outline).some(value => typeof value === 'string' && value.trim()))
}

function versionKeyOf(read) {
  if (!read) return ''
  if (read.source === 'original') return 'original'
  return read.versionId || ''
}

function versionLabelOf(read, key) {
  if (!key) return '无正文'
  if (key === 'original') return '导入原文'
  const version = read?.version
  if (version?.kind || version?.createdAt) {
    return `已保存版本 ${key}`
  }
  return `已保存版本 ${key}`
}

function bindImpactId(workId, sourceChapterId, fromVersionId, toVersionId, raw) {
  const basis = [
    workId, sourceChapterId, fromVersionId, toVersionId,
    raw?.id || '', raw?.changeId || '', raw?.chapterId || '', raw?.chapterVersionId || '',
    raw?.change?.label || '', raw?.change?.before?.quote || '', raw?.change?.after?.quote || '',
  ]
  return `imp_${createHash('sha1').update(JSON.stringify(basis)).digest('hex').slice(0, 16)}`
}

/**
 * On-demand downstream impact preview and version-bound author marks.
 * It never edits chapter text, selected versions, memory or approvals and
 * never calls a model. Querying it does not feed future chapters back into
 * writing context.
 */
export function createImpactService({ store, blueprint, memory } = {}) {
  const locks = new KeyedMutex()
  const marksFile = workId => join(store.workDir(workId), 'impacts.json')

  async function readMarks(workId) {
    try {
      const raw = await readJson(marksFile(workId), null)
      return raw && typeof raw === 'object' && raw.marks && typeof raw.marks === 'object' ? raw : { schemaVersion: 1, marks: {} }
    } catch {
      return { schemaVersion: 1, marks: {} }
    }
  }

  function resolveVersionPair(opened, chapter, from, to) {
    const versions = Array.isArray(chapter.versions) ? chapter.versions : []
    const clean = value => (value && value !== 'selected' && value !== 'current' ? String(value) : '')
    let toKey = clean(to)
    if (!toKey) toKey = chapter.selectedVersionId || (chapter.original ? 'original' : '')
    if (!toKey) throw new WorkshopError('version-required', '这一章还没有可比较的版本。')
    let fromKey = clean(from)
    if (!fromKey) {
      const index = versions.findIndex(item => item.id === toKey)
      if (index > 0) fromKey = versions[index - 1].id
      else if (index === 0 && chapter.original) fromKey = 'original'
      else if (index < 0 && versions.length > 0) fromKey = versions[versions.length - 1].id
      else throw new WorkshopError('version-required', '没有更早的版本可供比较。')
    }
    if (fromKey === toKey) throw new WorkshopError('same-version', '请选择两个不同的版本进行比较。')
    return { fromKey, toKey }
  }

  async function readBound(workId, chapterId, key) {
    const read = key === 'original'
      ? await store.readChapterText(workId, chapterId, { versionId: 'original' })
      : await store.readChapterText(workId, chapterId, { versionId: key })
    return { read, key: versionKeyOf(read), text: String(read.text || '') }
  }

  async function getDownstreamImpact(workId, chapterId, from, to) {
    const opened = await store.getWork(workId)
    const ordered = opened.chapters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const sourceIndex = ordered.findIndex(item => item.id === chapterId)
    if (sourceIndex < 0) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
    const sourceChapter = ordered[sourceIndex]
    const { fromKey, toKey } = resolveVersionPair(opened, sourceChapter, from, to)
    const [left, right] = await Promise.all([
      readBound(workId, chapterId, fromKey),
      readBound(workId, chapterId, toKey),
    ])

    let outlineById = {}
    try {
      if (blueprint?.getState) {
        const state = await blueprint.getState(workId, { includeTrialText: false, proposalLimit: 1, trialLimit: 1 })
        outlineById = state?.blueprint?.chapterOutlines || {}
      }
    } catch {}

    const laterChapters = []
    for (const later of ordered.slice(sourceIndex + 1)) {
      let read = null
      let text = ''
      let key = ''
      let versionSource = 'empty'
      try {
        read = await store.readChapterText(workId, later.id)
        key = versionKeyOf(read)
        text = String(read.text || '')
        versionSource = key === 'original' ? 'original' : (key ? 'version' : 'empty')
      } catch {}
      const outline = outlineById[later.id] || {}
      if (!text.trim() && !outlineHasContent(outline)) continue
      let memState = null
      try { if (memory?.getState) memState = await memory.getState(workId, { chapterId: later.id }) } catch {}
      const snaps = Array.isArray(memState?.characterSnapshots) ? memState.characterSnapshots : []
      const record = memState?.selected || null
      const recordVersionMismatch = Boolean(record && key && record.versionId !== key)
      const warnings = [
        ...(Array.isArray(memState?.characterWarnings) ? memState.characterWarnings : []),
        record?.needsRecheck ? (record.staleReason || '该章记忆标记待复核') : '',
        recordVersionMismatch ? `该章记忆基于版本 ${record.versionId || '旧稿'}，与当前版本 ${key} 不一致` : '',
      ].filter(Boolean)
      laterChapters.push({
        chapterId: later.id,
        title: later.title || later.id,
        order: later.order ?? 0,
        versionId: key,
        versionLabel: versionLabelOf(read, key),
        versionSource,
        text,
        outline,
        characterSnapshots: snaps,
        objectiveFacts: Array.isArray(memState?.objectiveFacts) ? memState.objectiveFacts : [],
        readerKnown: Array.isArray(memState?.readerKnown) ? memState.readerKnown : [],
        memoryStatus: {
          needsVerification: snaps.some(item => item?.needsVerification === true),
          needsRecheck: record?.needsRecheck === true,
          versionMismatch: recordVersionMismatch,
          warnings,
        },
        memoryWarning: warnings.join('；'),
      })
    }

    let raw = null
    try {
      raw = await buildDownstreamImpacts({
        workId,
        sourceChapter: { chapterId, title: sourceChapter.title || chapterId, order: sourceChapter.order ?? 0 },
        fromVersionId: left.key,
        toVersionId: right.key,
        beforeText: left.text,
        afterText: right.text,
        laterChapters,
        worldFacts: [],
      })
    } catch (error) {
      throw new WorkshopError('impact-failed', `后文影响分析失败：${error?.message || error}`)
    }
    const doc = await readMarks(workId)
    const rawImpacts = Array.isArray(raw?.impacts) ? raw.impacts : []
    const impacts = rawImpacts.slice(0, 36).map(item => {
      const id = bindImpactId(workId, chapterId, left.key, right.key, item)
      const mark = doc.marks?.[id] && typeof doc.marks[id] === 'object'
        ? { disposition: doc.marks[id].disposition, markedAt: doc.marks[id].markedAt || '' }
        : null
      return { ...item, id, sourceImpactId: item.id || '', mark }
    })
    const summary = {
      total: impacts.length,
      factConflict: impacts.filter(item => item.classification === 'fact-conflict').length,
      possibleIntentional: impacts.filter(item => item.classification === 'possible-intentional').length,
      insufficient: impacts.filter(item => item.classification === 'insufficient').length,
    }
    return {
      workId,
      sourceChapterId: chapterId,
      sourceChapterTitle: sourceChapter.title || chapterId,
      fromVersionId: left.key,
      toVersionId: right.key,
      fromLabel: versionLabelOf(left.read, left.key),
      toLabel: versionLabelOf(right.read, right.key),
      changes: Array.isArray(raw?.changes) ? raw.changes : [],
      impacts,
      summary,
      note: raw?.note || '',
    }
  }

  async function markDownstreamImpact(workId, chapterId, itemId, disposition, options = {}) {
    if (!['confirmed', 'intentional'].includes(disposition)) {
      throw new WorkshopError('invalid-input', 'disposition 只能是 confirmed 或 intentional。')
    }
    const report = await getDownstreamImpact(workId, chapterId, options.from, options.to)
    const item = report.impacts.find(entry => entry.id === itemId)
    if (!item) throw new WorkshopError('impact-not-found', '没有找到这条后文影响，可能版本或正文已变化；请重新查看后文影响。')
    const markedAt = nowIso()
    await locks.run(`impact:${workId}`, async () => {
      const doc = await readMarks(workId)
      doc.marks = doc.marks && typeof doc.marks === 'object' ? doc.marks : {}
      doc.marks[itemId] = {
        disposition, markedAt, sourceChapterId: chapterId, fromVersionId: report.fromVersionId,
        toVersionId: report.toVersionId, laterChapterId: item.chapterId || '',
        laterVersionId: item.chapterVersionId || '',
      }
      doc.updatedAt = markedAt
      await writeJsonAtomic(marksFile(workId), { schemaVersion: 1, ...doc })
    })
    return { itemId, disposition, markedAt }
  }

  return { getDownstreamImpact, markDownstreamImpact }
}
