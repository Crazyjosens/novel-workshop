import { join } from 'node:path'
import { WorkshopError } from './errors.js'
import { KeyedMutex, cleanOptionalText, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'

export const KNOWLEDGE_DIMENSIONS = Object.freeze([
  '情节', '结构', '人物', '关系', '对白', '叙事', '节奏', '描写', '文风', '伏笔', '世界观', '其他',
])
export const KNOWLEDGE_STATUSES = Object.freeze(['candidate', 'active', 'disabled'])
export const KNOWLEDGE_SCOPES = Object.freeze(['work', 'general'])

const STRING_FIELDS = Object.freeze({
  name: { label: '名称', max: 120, required: true },
  dimension: { label: '维度', max: 30 },
  practice: { label: '做法', max: 4000 },
  whenToUse: { label: '适用场景', max: 2000 },
  effect: { label: '效果 / 理由', max: 2000 },
  exceptions: { label: '例外 / 反例', max: 2000 },
  authorNote: { label: '作者评价 / 批注', max: 4000 },
})

function cleanField(value, spec) {
  try {
    const text = cleanOptionalText(value, spec.label, spec.max)
    if (spec.required && !text) throw new Error(`${spec.label}不能为空。`)
    return text
  } catch (error) {
    throw new WorkshopError('invalid-input', error instanceof Error ? error.message : String(error))
  }
}

function cleanSource(value) {
  if (!value || typeof value !== 'object') return null
  const out = {}
  for (const key of ['workId', 'workTitle', 'chapterId', 'chapterTitle', 'segmentId', 'quote', 'note']) {
    if (typeof value[key] === 'string' && value[key].trim()) out[key] = value[key].trim().slice(0, key === 'quote' ? 1000 : 300)
  }
  return Object.keys(out).length > 0 ? out : null
}

function cleanRating(value) {
  if (value === undefined || value === null || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number)) throw new WorkshopError('invalid-input', '评分必须是 0–5 的数字。')
  return Math.max(0, Math.min(5, Math.round(number)))
}

function keyOf(item) {
  return `${item.workId || 'general'}::${item.scope}::${String(item.name || '').trim()}::${String(item.dimension || '其他').trim()}`
}

/** Cross-work apprentice knowledge base: reusable techniques only, with provenance. */
export function createKnowledgeService({ dataRoot }) {
  const dir = join(dataRoot, 'knowledge')
  const itemsFile = join(dir, 'items.json')
  const deletedFile = join(dir, 'deleted.json')
  const locks = new KeyedMutex()

  async function init() {
    await writeJsonAtomic(join(dir, '.keep.json'), { updatedAt: nowIso() })
  }

  async function readItems() {
    const data = await readJson(itemsFile, null)
    if (!data) return []
    return Array.isArray(data) ? data : (Array.isArray(data.items) ? data.items : [])
  }

  async function writeItems(items) {
    await writeJsonAtomic(itemsFile, { schemaVersion: 1, updatedAt: nowIso(), items })
  }

  async function readDeleted() {
    const data = await readJson(deletedFile, null)
    return new Set(Array.isArray(data?.keys) ? data.keys : [])
  }

  async function writeDeleted(keys) {
    await writeJsonAtomic(deletedFile, { updatedAt: nowIso(), keys: [...keys].slice(-5000) })
  }

  function normalizeItem(input, previous = null) {
    const item = previous ? { ...previous } : {
      id: `k_${Date.now().toString(36)}_${randomShortId(3)}`,
      createdAt: nowIso(),
      origin: 'author',
      key: '',
      scope: 'general',
      workId: '',
      workTitle: '',
      status: 'active',
      favorite: false,
      rating: null,
      authorEdited: false,
      source: null,
    }
    for (const [key, spec] of Object.entries(STRING_FIELDS)) {
      if (input[key] === undefined) continue
      item[key] = cleanField(input[key], spec)
    }
    if (!item.name) throw new WorkshopError('invalid-input', '知识条目的名称不能为空。')
    item.dimension = item.dimension || '其他'
    if (input.scope !== undefined) {
      if (!KNOWLEDGE_SCOPES.includes(input.scope)) throw new WorkshopError('invalid-input', 'scope 只能是 work 或 general。')
      item.scope = input.scope
    }
    if (input.workId !== undefined) {
      item.workId = typeof input.workId === 'string' ? input.workId.trim().slice(0, 120) : ''
      if (item.scope === 'general' && input.keepWorkContext !== true) item.workId = ''
      if (item.scope === 'work' && !item.workId) throw new WorkshopError('invalid-input', '作品专属条目必须带 workId。')
    }
    if (input.workTitle !== undefined) item.workTitle = typeof input.workTitle === 'string' ? input.workTitle.trim().slice(0, 200) : ''
    if (input.status !== undefined) {
      if (!KNOWLEDGE_STATUSES.includes(input.status)) throw new WorkshopError('invalid-input', 'status 只能是 candidate / active / disabled。')
      item.status = input.status
    }
    if (input.favorite !== undefined) item.favorite = Boolean(input.favorite)
    if (input.rating !== undefined) item.rating = cleanRating(input.rating)
    if (input.source !== undefined) item.source = cleanSource(input.source)
    if (input.authorNote !== undefined) item.authorNote = cleanField(input.authorNote, STRING_FIELDS.authorNote)
    if (!previous && input.origin === 'apprentice-feedback') {
      item.origin = 'apprentice-feedback'
      item.feedbackId = typeof input.feedbackId === 'string' ? input.feedbackId.slice(0, 120) : ''
      item.feedbackIds = Array.isArray(input.feedbackIds) ? input.feedbackIds.filter(value => typeof value === 'string').slice(0, 50) : []
      item.actor = input.actor === 'ai' ? 'ai' : 'author'
    }
    if (item.scope === 'general' && !item.workId && input.keepWorkContext !== true) {
      item.workTitle = ''
    }
    return item
  }

  async function list(filters = {}) {
    const all = await readItems()
    const includeDisabled = filters.includeDisabled === true || filters.status === 'disabled'
    return all.filter(item => {
      if (!includeDisabled && item.status === 'disabled') return false
      if (filters.workId && item.scope === 'work' && item.workId !== filters.workId) return false
      if (filters.workId && filters.scope === undefined && item.scope === 'general') return true
      if (filters.scope && item.scope !== filters.scope) return false
      if (filters.workId && item.scope === 'work' && item.workId !== filters.workId) return false
      if (filters.status && item.status !== filters.status) return false
      if (filters.dimension && item.dimension !== filters.dimension) return false
      if (filters.favorite === true && item.favorite !== true) return false
      if (Number.isFinite(filters.minRating) && !(Number(item.rating) >= filters.minRating)) return false
      if (filters.origin && item.origin !== filters.origin) return false
      if (typeof filters.query === 'string' && filters.query.trim()) { /* scored in search */ }
      return true
    })
  }

  async function get(id) {
    const item = (await readItems()).find(entry => entry.id === id)
    if (!item) throw new WorkshopError('knowledge-not-found', `找不到知识条目：${id}`)
    return item
  }

  async function save(input = {}) {
    return locks.run('knowledge', async () => {
      const all = await readItems()
      const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : ''
      let item
      let existingIndex = -1
      if (id) {
        existingIndex = all.findIndex(entry => entry.id === id)
        if (existingIndex < 0) throw new WorkshopError('knowledge-not-found', `找不到知识条目：${id}`)
        const previous = all[existingIndex]
        item = normalizeItem(input, previous)
        if (input.keepWorkContext !== true && item.scope === 'general' && previous.scope === 'work') {
          // Promoting a work-specific technique to general: only keep the
          // book context as provenance; never turn book facts into settings.
          item.workId = ''
          item.workTitle = ''
        }
        item.authorEdited = true
      } else {
        item = normalizeItem({ scope: input.workId ? 'work' : 'general', ...input })
        if (item.scope === 'general' && input.workId && input.keepWorkContext === true) item.workId = input.workId
      }
      item.updatedAt = nowIso()
      if (!item.key) item.key = keyOf(item)
      if (existingIndex >= 0) all[existingIndex] = item
      else all.push(item)
      await writeItems(all)
      if (input.id) {
        const deleted = await readDeleted()
        if (deleted.delete(item.key)) await writeDeleted(deleted)
      }
      return item
    })
  }

  async function remove(id) {
    return locks.run('knowledge', async () => {
      const all = await readItems()
      const index = all.findIndex(entry => entry.id === id)
      if (index < 0) throw new WorkshopError('knowledge-not-found', `找不到知识条目：${id}`)
      const [removed] = all.splice(index, 1)
      await writeItems(all)
      const deleted = await readDeleted()
      if (removed.origin === 'auto' && removed.key) {
        deleted.add(removed.key)
        await writeDeleted(deleted)
      }
      return { removed: removed.id, name: removed.name }
    })
  }

  async function manage(id, action, extra = {}) {
    const item = await get(id)
    switch (action) {
      case 'enable':
        return save({ id, status: 'active' })
      case 'disable':
        return save({ id, status: 'disabled' })
      case 'favorite':
        return save({ id, favorite: true })
      case 'unfavorite':
        return save({ id, favorite: false })
      case 'rate':
        return save({ id, rating: extra.rating })
      case 'delete':
        return remove(id)
      default:
        throw new WorkshopError('invalid-input', `未知操作：${action}。可用：enable / disable / favorite / unfavorite / rate / delete。`)
    }
  }

  function tokenize(query) {
    const text = String(query || '').toLowerCase()
    const terms = new Set()
    for (const word of text.split(/[\s,，。；;、:：!！?？"'“”‘’()（）\[\]【】]+/)) {
      if (word) terms.add(word)
      if (word.length > 2) {
        for (let index = 0; index < word.length - 1; index += 1) terms.add(word.slice(index, index + 2))
      }
    }
    return [...terms].filter(term => term.length > 0)
  }

  function scoreItem(item, query) {
    if (!query || !query.trim()) return 0
    const lower = query.trim().toLowerCase()
    const weighted = [
      [item.name, 6], [item.dimension, 2], [item.practice, 2.5], [item.whenToUse, 1.5],
      [item.effect, 1.5], [item.exceptions, 1], [item.authorNote, 1], [item.source?.quote, 1],
      [item.source?.chapterTitle, 0.8], [item.workTitle, 0.8],
    ]
    const haystack = weighted.map(([value]) => String(value || '').toLowerCase())
    let score = 0
    if (haystack.some(value => value.includes(lower))) score += 10
    for (const token of tokenize(lower)) {
      weighted.forEach(([value, weight], index) => {
        const text = haystack[index]
        if (!text) return
        let count = 0
        let position = 0
        while (inHaystack(text, token, position)) {
          count += 1
          position = text.indexOf(token, position) + token.length
          if (count > 20) break
        }
        score += count * weight
      })
    }
    return score
  }

  function inHaystack(text, token, from) {
    return text.indexOf(token, from) >= 0
  }

  async function search(filters = {}) {
    const query = typeof filters.query === 'string' ? filters.query : ''
    const limit = Math.max(1, Math.min(100, Number(filters.limit) || 20))
    let items = await list({
      workId: filters.workId,
      scope: filters.scope,
      status: filters.status,
      dimension: filters.dimension,
      favorite: filters.favorite,
      minRating: Number.isFinite(filters.minRating) ? filters.minRating : undefined,
      includeDisabled: filters.includeDisabled,
      origin: filters.origin,
    })
    if (filters.workId === undefined && filters.scope === undefined) {
      // No work context: the cross-work library only. Work-specific facts need
      // an explicit workId or scope.
      items = items.filter(item => item.scope === 'general')
    }
    const scored = items.map(item => ({ item, score: scoreItem(item, query) }))
    const filtered = query.trim() ? scored.filter(entry => entry.score > 0) : scored
    filtered.sort((a, b) => b.score - a.score
      || Number(Boolean(b.item.favorite)) - Number(Boolean(a.item.favorite))
      || (Number(b.item.rating) || 0) - (Number(a.item.rating) || 0)
      || String(b.item.updatedAt).localeCompare(String(a.item.updatedAt)))
    return filtered.slice(0, limit).map(entry => ({ ...entry.item, _score: query.trim() ? Math.round(entry.score * 10) / 10 : undefined }))
  }

  /**
   * Import auto-learned techniques from a work summary. Only craft-level
   * items flow here; characters, plots, world facts and threads never do.
   * Author ratings/favorites/status/comments on an existing auto item survive.
   */
  async function importFromSummary({ workId, workTitle, summary }) {
    if (!workId || !summary || typeof summary !== 'object') return { added: 0, updated: 0, items: [] }
    return locks.run('knowledge', async () => {
      const all = await readItems()
      const deleted = await readDeleted()
      const candidates = []
      for (const entry of Array.isArray(summary.techniques) ? summary.techniques : []) {
        candidates.push({ scope: 'work', status: 'active', item: entry, defaultDimension: '情节' })
      }
      for (const entry of Array.isArray(summary.generalTechniques) ? summary.generalTechniques : []) {
        candidates.push({ scope: 'general', status: 'candidate', item: entry, defaultDimension: '其他' })
      }
      let added = 0
      let updated = 0
      const ids = []
      for (const candidate of candidates) {
        const sourceItem = candidate.item && typeof candidate.item === 'object' ? candidate.item : {}
        const name = cleanOpt(sourceItem.name).slice(0, 120)
        if (!name) continue
        const dimension = cleanOpt(sourceItem.dimension).slice(0, 30) || candidate.defaultDimension
        const evidenceList = Array.isArray(sourceItem.evidence) ? sourceItem.evidence : []
        const evidence = evidenceList[0] || sourceItem
        const source = cleanSource({
          workId, workTitle, chapterId: evidence.chapterId || '', chapterTitle: evidence.chapterTitle || '',
          segmentId: evidence.segmentId || '', quote: evidence.quote || '',
          note: evidence.note || (typeof sourceItem.scope === 'string' ? `适用范围：${sourceItem.scope}` : ''),
        })
        const key = keyOf({ workId: candidate.scope === 'general' ? '' : workId, scope: candidate.scope, name, dimension })
        if (deleted.has(key)) continue
        const content = {
          name,
          dimension,
          practice: cleanOpt(sourceItem.practice ?? sourceItem.how),
          whenToUse: cleanOpt(sourceItem.whenToUse ?? sourceItem.scope),
          effect: cleanOpt(sourceItem.effect ?? sourceItem.whyItWorks),
          exceptions: cleanOpt(sourceItem.exceptions ?? sourceItem.counterexample),
          source,
        }
        const index = all.findIndex(entry => entry.key === key && entry.origin === 'auto')
        if (index >= 0) {
          const previous = all[index]
          all[index] = {
            ...previous,
            ...content,
            workId: candidate.scope === 'work' ? workId : '',
            workTitle: candidate.scope === 'work' ? workTitle : '',
            updatedAt: nowIso(),
          }
          updated += 1
          ids.push(all[index].id)
        } else {
          const item = {
            id: `k_${Date.now().toString(36)}_${randomShortId(3)}`,
            key,
            origin: 'auto',
            scope: candidate.scope,
            workId: candidate.scope === 'work' ? workId : '',
            workTitle: candidate.scope === 'work' ? workTitle : '',
            status: candidate.status,
            favorite: false,
            rating: null,
            authorNote: '',
            authorEdited: false,
            source,
            createdAt: nowIso(),
            updatedAt: nowIso(),
            ...content,
          }
          all.push(item)
          added += 1
          ids.push(item.id)
        }
      }
      if (added > 0 || updated > 0) await writeItems(all)
      return { added, updated, ids }
    })
  }

  return {
    dir,
    init,
    list,
    get,
    save,
    remove,
    manage,
    search,
    importFromSummary,
    readAll: readItems,
  }
}

function cleanOpt(value) {
  return typeof value === 'string' ? value.trim() : ''
}
