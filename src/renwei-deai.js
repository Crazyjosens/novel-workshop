/**
 * Renwei 局部诊断（规则命中）适配层。
 *
 * 只调用 vendor 的纯 API 返回可定位的规则命中与原文引句，作为改稿线索；
 * 不计算、不返回 AI 腔指数或等级，不自动改写，也不阻断写作。
 * 作者可以在本书里忽略单条、停用规则或标记例外（见 checks.js）。
 */
import { analyzeText, buildRules, loadRuleBook, resolveGenre } from '../vendor/renwei/skills/renwei-deai/scripts/lib/deai.mjs'
import { paragraphs } from '../vendor/renwei/skills/renwei-deai/scripts/lib/zh-text.mjs'

export const RENWEI_DEAI_SOURCE = Object.freeze({
  repository: 'https://github.com/MAXCUK/renwei',
  commit: '476dc23138bee549df2fac3f76484552b59a8e57',
  license: 'MIT',
  rulesVersion: 1,
  scope: '只取规则命中做本地改稿线索；不返回 AI 腔指数/等级，不代表 AI 生成或质量结论。',
})

let cachedBook = null
function book() {
  if (!cachedBook) cachedBook = loadRuleBook()
  return cachedBook
}

export function paragraphStartOffsets(text) {
  const lines = text.split('\n')
  const lineStarts = []
  let cursor = 0
  for (const line of lines) {
    lineStarts.push(cursor)
    cursor += line.length + 1
  }
  const starts = new Map()
  for (const paragraph of paragraphs(text)) {
    const line = lines[paragraph.line - 1] ?? ''
    const leading = line.length - line.trimStart().length
    let start = lineStarts[paragraph.line - 1] + leading
    const rest = line.slice(leading)
    const quotePrefix = rest.match(/^>\s?/u)
    if (quotePrefix) start += quotePrefix[0].length
    starts.set(paragraph.line, { start, end: start + paragraph.text.length })
  }
  return starts
}

export function locateOffset(text, starts, hit) {
  if (!hit || typeof hit.match !== 'string' || hit.match.length === 0) return -1
  const range = starts.get(hit.line)
  if (!range) return -1
  const { start, end } = range
  if (Number.isInteger(hit.column)) {
    const candidate = start + hit.column - 1
    if (candidate >= start && candidate + hit.match.length <= end && text.startsWith(hit.match, candidate)) return candidate
  }
  const index = text.slice(start, end).indexOf(hit.match)
  return index < 0 ? -1 : start + index
}

function lineNumberAt(text, offset) {
  if (offset < 0) return null
  let line = 1
  for (let index = 0; index < offset && index < text.length; index += 1) {
    if (text[index] === '\n') line += 1
  }
  return line
}

/** Paragraph (1-based) containing offset, counting non-empty lines as paragraphs. */
export function paragraphIndexAt(text, offset) {
  if (!Number.isInteger(offset) || offset < 0 || offset >= text.length) return null
  let ordinal = 0
  for (const line of text.matchAll(/[^\n]+/g)) {
    if (line.index > offset) break
    if (!line[0].trim()) continue
    ordinal += 1
    if (offset < line.index + line[0].length) return ordinal
  }
  return null
}

/**
 * @param {string} text
 * @param {{genre?: string, allow?: string|string[], limits?: Record<string, number>}} [options]
 * @returns {{available:boolean, rulesVersion:number|null, findings:Array<object>, counts:object, notes:string[]}}
 */
export function runRenweiDeai(text, options = {}) {
  if (typeof text !== 'string' || !text.trim()) {
    return { available: false, rulesVersion: null, findings: [], counts: { total: 0, byRule: {} }, notes: ['没有可检查的正文。'] }
  }
  const notes = []
  let rules
  let report
  let rulesBook
  try {
    rulesBook = book()
    let genre = 'default'
    if (typeof options.genre === 'string' && options.genre.trim()) {
      try {
        genre = resolveGenre(options.genre.trim())
      } catch {
        notes.push('未知题材，已回退到默认题材（default）。')
      }
    }
    const allow = Array.isArray(options.allow) ? options.allow : (typeof options.allow === 'string' ? options.allow.split(/[,，\s]+/u).filter(Boolean) : [])
    rules = buildRules(rulesBook, { genre, allow })
    report = analyzeText(text, rules, rulesBook, { allow })
  } catch (error) {
    return { available: false, rulesVersion: rulesBook?.version ?? null, findings: [], counts: { total: 0, byRule: {} }, notes: [`Renwei 局部诊断不可用：${error instanceof Error ? error.message : String(error)}`] }
  }
  const scopeByRule = new Map(rules.map(rule => [rule.id, rule.scope]))
  const starts = paragraphStartOffsets(text)
  const findings = []
  const byRule = {}
  for (const ruleResult of report.rules) {
    byRule[ruleResult.id] = ruleResult.count
    for (const hit of ruleResult.hits || []) {
      const offset = locateOffset(text, starts, hit)
      findings.push({
        source: 'renwei',
        ruleId: ruleResult.id,
        title: ruleResult.name || ruleResult.id,
        severity: ruleResult.severity || 'medium',
        scope: scopeByRule.get(ruleResult.id) || 'all',
        quote: String(hit.match || '').slice(0, 200),
        offset: offset >= 0 ? offset : null,
        line: Number.isInteger(hit.line) ? hit.line : (offset >= 0 ? lineNumberAt(text, offset) : null),
        paragraph: offset >= 0 ? paragraphIndexAt(text, offset) : null,
        ruleCount: ruleResult.count,
        suggestion: String(ruleResult.hint || '').slice(0, 400),
        preference: true,
      })
    }
  }
  notes.push(findings.length === 0
    ? '未发现可定位的规则命中；零命中不代表文本没有其他文学问题。'
    : '命中仅是局部改稿线索，不是 AI 率、作者身份或作品质量的结论；low/medium 项尤其只是风格偏好线索。')
  return {
    available: true,
    rulesVersion: typeof rulesBook.version === 'number' ? rulesBook.version : null,
    findings,
    counts: { total: findings.length, byRule, rhythmHints: Array.isArray(report.rhythm) ? report.rhythm.length : 0 },
    notes,
  }
}
