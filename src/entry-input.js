import { WorkshopError } from './errors.js'

export function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

export function requiredString(payload, key, label = key) {
  if (typeof payload[key] !== 'string' || !payload[key].trim()) {
    throw new WorkshopError('invalid-input', `缺少 ${label}。`)
  }
  return payload[key].trim()
}

export function optionalString(payload, key) {
  if (payload[key] === undefined || payload[key] === null) return ''
  if (typeof payload[key] !== 'string') throw new WorkshopError('invalid-input', `${key} 必须是字符串。`)
  return payload[key]
}

export function sampleFiltersFrom(payload = {}) {
  const out = {}
  for (const key of ['chapterScope', 'chapterId', 'fromChapterId', 'toChapterId', 'decision', 'actor', 'source', 'status']) {
    if (typeof payload[key] === 'string' && payload[key]) out[key] = payload[key]
  }
  if (Array.isArray(payload.chapterIds)) out.chapterIds = payload.chapterIds.filter(id => typeof id === 'string' && id.trim())
  return out
}

export function practiceFieldsFrom(payload = {}) {
  const out = {}
  for (const key of ['targetChapterId', 'cutoffChapterId', 'scopeStartChapterId', 'question', 'title', 'dimension', 'instruction', 'suggestionId', 'mode']) {
    if (typeof payload[key] === 'string') out[key] = payload[key]
  }
  for (const key of ['attempts', 'targetChars', 'contextChars']) {
    if (payload[key] !== undefined && payload[key] !== null && Number.isFinite(Number(payload[key]))) out[key] = Number(payload[key])
  }
  return out
}

export function chapterMemoryPatch(payload) {
  const patch = {}
  if (typeof payload.summary === 'string') patch.summary = payload.summary
  for (const key of ['events', 'characters', 'timeline', 'worldFacts', 'foreshadowing', 'reveals', 'unresolved', 'canonSignals']) {
    if (Array.isArray(payload[key])) patch[key] = payload[key]
  }
  if (typeof payload.confirmed === 'boolean') patch.confirmed = payload.confirmed
  if (typeof payload.clearRecheck === 'boolean') patch.clearRecheck = payload.clearRecheck
  if (typeof payload.note === 'string') patch.note = payload.note
  return patch
}

export function generationFields(args) {
  return {
    chapterId: typeof args.chapterId === 'string' && args.chapterId.trim() ? args.chapterId.trim() : undefined,
    mode: args.mode === 'snippet' ? 'snippet' : 'chapter',
    targetChars: Number.isFinite(args.targetChars) ? args.targetChars : undefined,
    instruction: optionalString(args, 'instruction'),
    ...(args.continuation === true ? { continuation: true } : {}),
  }
}

export function contextPreviewFields(args) {
  return {
    chapterId: typeof args.chapterId === 'string' && args.chapterId.trim() ? args.chapterId.trim() : undefined,
    instruction: optionalString(args, 'instruction'),
    mode: ['snippet', 'chapter', 'trial'].includes(args.mode) ? args.mode : 'chapter',
    ...(typeof args.unit === 'string' && args.unit.trim() ? { unit: args.unit.trim() } : {}),
    ...(Number.isFinite(args.amount) ? { amount: args.amount } : {}),
    targetChars: args.targetChars,
    ...(args.continuation === true ? { continuation: true } : {}),
    ...(typeof args.continueFromTrialId === 'string' && args.continueFromTrialId.trim() ? { continueFromTrialId: args.continueFromTrialId.trim() } : {}),
  }
}
