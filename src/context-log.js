import { constants } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { KeyedMutex, nowIso, randomShortId, readJson, writeJsonAtomic } from './util.js'

export const CONTEXT_LOG_LIMIT = 15
const mutex = new KeyedMutex()
const absent = Symbol('missing context log')

function usedManifest(manifest = []) {
  return manifest.map(item => ({
    ...item,
    ...(item.omissions ? { omissions: item.omissions.map(({ reason, count }) => ({ reason, count })) } : {}),
  }))
}

function logEntry(summary) {
  const {
    workId, chapterId, chapterTitle, mode, sourceTag, batchId, generatedAt, jobId, budget,
    references, aliasExpansions, techniqueUsage, delivery, manifestVersion, manifest,
    promptChars, promptPreview, promptDigest, warnings,
  } = summary
  return {
    at: generatedAt, workId, chapterId, chapterTitle, mode, sourceTag, batchId, generatedAt, jobId, budget,
    references, aliasExpansions, techniqueUsage, manifestVersion, manifest: usedManifest(manifest),
    promptChars, promptPreview, promptDigest, warnings,
    delivery: {
      ...delivery,
      attempts: (delivery?.attempts || []).map(attempt => attempt.context ? {
        ...attempt, context: { ...attempt.context, manifest: usedManifest(attempt.context.manifest) },
      } : attempt),
    },
  }
}

async function readSnapshot(file) {
  try {
    const value = await readJson(file, absent)
    if (value === absent) return { entries: [], missing: true }
    if (Array.isArray(value?.entries) && value.entries.every(entry => entry && typeof entry === 'object' && !Array.isArray(entry))) {
      return { entries: value.entries }
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
  }
  return { entries: [], damaged: true }
}

export function createContextLog(store) {
  const pathFor = workId => join(store.workDir(workId), 'memory', 'context-log.json')
  const previousPath = file => file.replace(/\.json$/, '.previous.json')

  async function read(file) {
    const current = await readSnapshot(file)
    if (!current.damaged) return current
    const previous = await readSnapshot(previousPath(file))
    return {
      entries: previous.entries, damaged: true,
      warning: previous.damaged || previous.missing
        ? '写作请求日志已损坏，暂无可读取的上一份日志。'
        : '写作请求日志已损坏，当前读取上一份可用日志，最近一次更新可能缺失。',
    }
  }

  async function getLog(workId, { chapterId, jobId, latest = false } = {}) {
    const file = pathFor(workId)
    return mutex.run(file, async () => {
      const { entries, warning } = await read(file)
      const matches = entry => (!chapterId || entry.chapterId === chapterId) && (!jobId || entry.jobId === jobId)
      const selected = latest ? [entries.find(matches)].filter(Boolean) : entries.filter(matches)
      return { entries: selected, ...(warning ? { warning } : {}) }
    })
  }

  async function save(workId, summary) {
    const file = pathFor(workId)
    await mutex.run(file, async () => {
      const { entries, damaged, missing } = await read(file)
      const entry = logEntry(summary)
      const position = entry.jobId ? entries.findIndex(item => item.jobId === entry.jobId) : -1
      if (position >= 0) {
        entries[position] = { ...entry, at: entries[position].at || entry.at }
      } else {
        // A late status update must not push an evicted job ahead of newer jobs.
        const before = entries.findIndex(item => !item.at || item.at <= entry.at)
        const index = before < 0 ? entries.length : before
        if (index >= CONTEXT_LOG_LIMIT && !damaged) return
        entries.splice(index, 0, entry)
      }
      if (damaged) {
        await copyFile(file, `${file}.${randomShortId(6)}.corrupt`, constants.COPYFILE_EXCL)
      } else if (!missing) {
        await copyFile(file, previousPath(file))
      }
      await writeJsonAtomic(file, { schemaVersion: 1, updatedAt: nowIso(), entries: entries.slice(0, CONTEXT_LOG_LIMIT) })
    })
  }

  return { getLog, save }
}
