import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { WorkshopError } from './errors.js'

export function nowIso() {
  return new Date().toISOString()
}

export function normalizeText(value) {
  return String(value ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
}

/** Tokenizer shared by indexing and relevance matching: Chinese bigrams + Latin words. */
export function searchTokens(text) {
  const tokens = []
  const runs = String(text || '').toLowerCase().match(/[a-z0-9_]+|[\u3400-\u9fff]+/g) || []
  for (const run of runs) {
    if (/^[a-z0-9_]/.test(run)) {
      if (run.length >= 2) tokens.push(run)
    } else if (run.length === 1) {
      tokens.push(run)
    } else {
      for (let index = 0; index < run.length - 1; index += 1) tokens.push(run.slice(index, index + 2))
    }
  }
  return tokens
}

export function cleanOptionalText(value, field, maxLength) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new Error(`${field} 必须是字符串。`)
  if (value.length > maxLength) throw new Error(`${field} 不能超过 ${maxLength} 个字符。`)
  return normalizeText(value).trim()
}

export function requiredText(value, field, maxLength) {
  const text = cleanOptionalText(value, field, maxLength)
  if (!text) throw new Error(`${field} 不能为空。`)
  return text
}

export async function ensureDir(dir) {
  await mkdir(dir, { recursive: true })
}

export async function writeJsonAtomic(file, value) {
  await ensureDir(dirname(file))
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  const body = `${JSON.stringify(value, null, 2)}\n`
  try {
    await writeFile(temp, body, 'utf8')
    // On Windows a rename can transiently fail while another handle (for
    // example a progress poll reading the old JSON) is still open. Retry a few
    // times; the content was already fully written to the temp file.
    let lastError
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        await rename(temp, file)
        lastError = null
        break
      } catch (error) {
        lastError = error
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(error?.code)) break
        await new Promise(resolve => setTimeout(resolve, 12 * (attempt + 1)))
      }
    }
    if (lastError) throw lastError
  } catch (error) {
    // Leave no temp file behind if a rename is rejected on a locked target.
    try { await (await import('node:fs/promises')).unlink(temp) } catch {}
    throw error
  }
}

export async function readJson(file, fallback = null) {
  let lastError
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const body = await readFile(file, 'utf8')
      return JSON.parse(body)
    } catch (error) {
      lastError = error
      if (error?.code === 'ENOENT') return fallback
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error?.code)) break
      await new Promise(resolve => setTimeout(resolve, 10 * (attempt + 1)))
    }
  }
  throw lastError
}

export async function readTextIfExists(file) {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

export function randomShortId(bytes = 3) {
  return randomBytes(bytes).toString('hex')
}

export class KeyedMutex {
  constructor() {
    this.tails = new Map()
  }

  async run(key, operation) {
    const previous = this.tails.get(key) ?? Promise.resolve()
    let release
    const current = new Promise(resolve => { release = resolve })
    const tail = previous.catch(() => {}).then(() => current)
    this.tails.set(key, tail)
    await previous.catch(() => {})
    try {
      return await operation()
    } finally {
      release()
      // Only clean up if nobody queued behind this holder.
      if (this.tails.get(key) === tail) this.tails.delete(key)
    }
  }
}

export function clampInteger(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, Math.round(number)))
}

export function stringArray(value) {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
}

export function cleanTechniqueIds(value, max = 80) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new WorkshopError('invalid-input', '写法 ID 列表必须是字符串数组。')
  const out = []
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) throw new WorkshopError('invalid-input', '写法 ID 只能包含非空字符串。')
    const id = item.trim()
    if (!out.includes(id)) out.push(id)
  }
  if (out.length > max) throw new WorkshopError('invalid-input', `一次最多指定 ${max} 条写法 ID。`)
  return out
}

// UI 字数口径：与正文编辑器一致，排除所有空白字符。
export function countWords(text) { return String(text ?? '').replace(/\s/g, '').length }
