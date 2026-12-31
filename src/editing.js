/**
 * Literal find/replace helpers for the writing desk.
 *
 * Whole-book replacement works only on each chapter's currently selected
 * saved text. It writes new immutable versions and never edits imported
 * source files, old versions, or unsaved client drafts.
 */
import { countWords } from './util.js'
import { WorkshopError } from './errors.js'

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function literalMatches(text, query, caseSensitive = true) {
  const source = String(text ?? '')
  const needle = String(query ?? '')
  if (!needle) return []
  const flags = caseSensitive ? 'g' : 'gi'
  const pattern = new RegExp(escapeRegExp(needle), flags)
  const matches = []
  let found
  while ((found = pattern.exec(source)) !== null) {
    if (!found[0]) { pattern.lastIndex += 1; continue }
    matches.push({ index: found.index, length: found[0].length })
    if (matches.length >= 50000) break
  }
  return matches
}

export function replaceLiteral(text, query, replacement, caseSensitive = true) {
  const source = String(text ?? '')
  const needle = String(query ?? '')
  if (!needle) return source
  const flags = caseSensitive ? 'g' : 'gi'
  const pattern = new RegExp(escapeRegExp(needle), flags)
  return source.replace(pattern, () => String(replacement ?? ''))
}

function clip(value, max) {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function replacementExamples(text, query, replacement, caseSensitive) {
  const matches = literalMatches(text, query, caseSensitive).slice(0, 3)
  return matches.map(match => {
    const start = Math.max(0, match.index - 20)
    const end = Math.min(text.length, match.index + match.length + 20)
    const before = `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\n/g, '↵')}${end < text.length ? '…' : ''}`
    const afterRaw = `${text.slice(start, match.index)}${replacement}${text.slice(match.index + match.length, end)}`
    const after = `${start > 0 ? '…' : ''}${afterRaw.replace(/\n/g, '↵')}${end < text.length ? '…' : ''}`
    return { before, after }
  })
}

function normalizeReplaceInput(input) {
  const query = input && typeof input.query === 'string' ? input.query : ''
  if (!query.trim()) throw new WorkshopError('invalid-replace', '查找内容不能为空或只包含空白。')
  if (query.length > 5000) throw new WorkshopError('invalid-replace', '查找内容过长（最多 5000 字符）。')
  if (input && input.replacement !== undefined && typeof input.replacement !== 'string') {
    throw new WorkshopError('invalid-replace', '替换内容必须是字符串。')
  }
  const replacement = typeof input?.replacement === 'string' ? input.replacement : ''
  if (replacement.length > 5000) throw new WorkshopError('invalid-replace', '替换内容过长（最多 5000 字符）。')
  return { query, replacement, caseSensitive: input?.caseSensitive !== false }
}

export function createEditingService({ store }) {
  async function buildPreview(workId, input) {
    const { query, replacement, caseSensitive } = normalizeReplaceInput(input)
    const opened = await store.getWork(workId)
    const chapters = []
    let totalMatches = 0
    for (const chapter of opened.chapters || []) {
      const read = await store.readChapterText(workId, chapter.id)
      const text = String(read.text ?? '')
      const matches = literalMatches(text, query, caseSensitive)
      if (matches.length === 0) continue
      const after = replaceLiteral(text, query, replacement, caseSensitive)
      totalMatches += matches.length
      chapters.push({
        chapterId: chapter.id,
        title: chapter.title || chapter.id,
        count: matches.length,
        source: read.source || 'empty',
        versionId: read.versionId || null,
        baseKey: read.source === 'original' ? 'original' : (read.versionId || 'empty'),
        beforeChars: text.length,
        afterChars: after.length,
        examples: replacementExamples(text, query, replacement, caseSensitive),
      })
    }
    return {
      scope: 'work', query, replacement, caseSensitive,
      totalMatches, totalChapters: chapters.length, chapters,
    }
  }

  async function previewReplace(workId, input) {
    return buildPreview(workId, input)
  }

  async function applyReplace(workId, input) {
    const preview = await buildPreview(workId, input)
    const expected = input?.expected
    if (expected && typeof expected === 'object') {
      const expectedChapters = Array.isArray(expected.chapters) ? expected.chapters : []
      const stale = Number(expected.totalMatches) !== preview.totalMatches
        || expectedChapters.length !== preview.chapters.length
        || expectedChapters.some((item, index) => {
          const current = preview.chapters[index]
          return !current
            || String(item.chapterId) !== current.chapterId
            || Number(item.count) !== current.count
            || (item.versionId || null) !== current.versionId
            || String(item.source || '') !== current.source
        })
      if (stale) {
        throw new WorkshopError('replace-preview-stale', '预览后正文或版本已变化，请重新预览命中章节和数量，再确认替换。')
      }
    }
    if (preview.totalMatches === 0) {
      throw new WorkshopError('replace-no-match', '当前没有可替换的命中。')
    }
    const tasks = []
    for (const item of preview.chapters) {
      const read = await store.readChapterText(workId, item.chapterId, item.versionId ? { versionId: item.versionId } : {})
      const after = replaceLiteral(read.text, preview.query, preview.replacement, preview.caseSensitive)
      if (!after.trim()) {
        throw new WorkshopError('replace-empty-version', `章节「${item.title}」替换后正文为空，不能保存为空版本；请调整查找或替换内容。`)
      }
      tasks.push({ ...item, after, sourceWas: read.source || item.source })
    }
    const applied = []
    for (const task of tasks) {
      const note = `全书替换：「${clip(preview.query, 40)}」→「${clip(preview.replacement, 40)}」，${task.count} 处`
      const saved = await store.saveVersion(workId, task.chapterId, task.after, {
        kind: 'replace',
        source: 'work-replace',
        complete: true,
        note,
      })
      applied.push({
        chapterId: task.chapterId,
        title: task.title,
        count: task.count,
        versionId: saved.version.id,
        sourceBefore: task.sourceWas,
        chars: countWords(task.after),
      })
    }
    return {
      workId, totalMatches: preview.totalMatches, totalChapters: applied.length, applied,
    }
  }

  return { previewReplace, applyReplace }
}
