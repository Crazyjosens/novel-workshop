import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WorkshopError, errorText } from './errors.js'
import { paragraphIndexAt, runRenweiDeai } from './renwei-deai.js'
import { fingerprint, diffMetrics } from '../vendor/renwei/skills/renwei-style/scripts/lib/fingerprint.mjs'
import { KeyedMutex, nowIso, readJson, writeJsonAtomic } from './util.js'

const VENDOR_DIR = fileURLToPath(new URL('../vendor/oh-story/', import.meta.url))
const SCRIPTS_DIR = join(VENDOR_DIR, 'skills', 'story-deslop', 'scripts')
const PRELOAD = join(VENDOR_DIR, 'diagnostic-offline.cjs')

export const QUALITY_SOURCE_LABELS = Object.freeze({
  renwei: 'Renwei 局部诊断（措辞/句式规则）',
  'oh-story': 'Oh Story 退化与重复检查',
  style: 'Renwei 文风指纹对照',
})

export const QUALITY_DISCLAIMER = '规则命中是本地改稿线索，不是 AI 率、作者身份或创作质量好坏的证明；客观检查与风格偏好请分开看。'

function sha(value) {
  return createHash('sha256').update(String(value || '')).digest('hex')
}

export function normalizeQuote(value) {
  return String(value || '').replace(/\s+/g, '').trim().slice(0, 200)
}

function defaultSettings() {
  return {
    schemaVersion: 1,
    enabledSources: { renwei: true, ohStory: true, styleDrift: true },
    disabledRules: [],
    ignored: [],
    exceptions: [],
    updatedAt: null,
  }
}

function cleanSettings(raw) {
  const base = defaultSettings()
  if (!raw || typeof raw !== 'object') return base
  return {
    ...base,
    enabledSources: { ...base.enabledSources, ...(raw.enabledSources && typeof raw.enabledSources === 'object' ? raw.enabledSources : {}) },
    disabledRules: Array.isArray(raw.disabledRules) ? [...new Set(raw.disabledRules.filter(item => typeof item === 'string'))] : [],
    ignored: Array.isArray(raw.ignored) ? raw.ignored.filter(item => item && typeof item.ruleId === 'string') : [],
    exceptions: Array.isArray(raw.exceptions) ? raw.exceptions.filter(item => item && typeof item.ruleId === 'string') : [],
    updatedAt: raw.updatedAt || null,
  }
}

function findingSignature(source, ruleId, quote) {
  return { source, ruleId, quote: normalizeQuote(quote) }
}

function lineColumnToOffset(text, line, column) {
  if (!Number.isInteger(line) || line < 1) return null
  const lines = text.split('\n')
  if (line > lines.length) return null
  let offset = 0
  for (let index = 0; index < line - 1; index += 1) offset += lines[index].length + 1
  const col = Number.isInteger(column) && column >= 1 ? Math.min(column - 1, lines[line - 1].length) : 0
  return offset + col
}

function nodeCommand() {
  const exe = process.execPath
  const isNode = /^node(\.exe)?$/i.test(basename(exe))
  return { exe, env: { ...process.env, ...(isNode ? {} : { ELECTRON_RUN_AS_NODE: '1' }), NODE_OPTIONS: '' } }
}

function runScript(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const { exe, env } = nodeCommand()
    execFile(exe, args, { windowsHide: true, shell: false, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8', env }, (error, stdout, stderr) => {
      if (error && (error.killed || (error.code !== undefined && error.code !== 0 && error.code !== 1))) {
        reject(new WorkshopError('oh-check-exited', `Oh Story 检查进程异常退出（${error.code ?? 'unknown'}）：${String(stderr || error.message || '').trim().slice(0, 200)}`))
        return
      }
      if (!String(stdout || '').trim()) {
        reject(new WorkshopError('oh-check-empty', `Oh Story 检查没有返回 JSON：${String(stderr || '').trim().slice(0, 200)}`))
        return
      }
      resolve({ raw: stdout, exit: typeof error?.code === 'number' ? error.code : 0, stderr: String(stderr || '') })
    })
  })
}

function parseOhJson(raw) {
  const source = String(raw || '').trim()
  try { return JSON.parse(source) } catch {}
  const first = source.indexOf('{')
  const last = source.lastIndexOf('}')
  if (first >= 0 && last > first) {
    try { return JSON.parse(source.slice(first, last + 1)) } catch {}
  }
  throw new WorkshopError('oh-check-format', 'Oh Story 检查返回的 JSON 无法解析。')
}

/**
 * Run the pinned Oh Story diagnostics on a temporary isolated copy of the text.
 * The vendor scripts never receive the active work directory, so a book-local
 * whitelist in another folder can never be inherited.
 */
export async function runOhStoryChecks(text, options = {}) {
  const source = String(text || '')
  if (!source.trim()) return { available: false, findings: [], notes: ['没有可检查的正文。'] }
  const timeoutMs = Math.max(1500, Math.min(20000, Number(options.timeoutMs) || 9000))
  const tempRoot = await mkdtemp(join(tmpdir(), 'nw-oh-'))
  const inputFile = join(tempRoot, 'candidate.txt')
  const notes = []
  const findings = []
  let hashBefore = sha(source)
  try {
    await writeFile(inputFile, source, { encoding: 'utf8', flag: 'wx' })
    const jobs = [
      { script: 'check-ai-patterns.js', args: ['--check', '--json', '--mode=long'] },
      { script: 'check-degeneration.js', args: ['--check', '--json'] },
    ]
    for (const job of jobs) {
      try {
        const run = await runScript(['--require', PRELOAD, join(SCRIPTS_DIR, job.script), ...job.args, inputFile], timeoutMs)
        const parsed = parseOhJson(run.raw)
        const list = Array.isArray(parsed.findings) ? parsed.findings : []
        for (const item of list) {
          if (!item || typeof item !== 'object') continue
          const severity = ['blocking', 'review_required', 'advisory'].includes(item.severity) ? item.severity : 'advisory'
          const line = Number.isInteger(item.line) ? item.line : null
          const column = Number.isInteger(item.column) ? item.column : null
          const offset = lineColumnToOffset(source, line, column)
          const quote = typeof item.excerpt === 'string' && item.excerpt.trim()
            ? item.excerpt.trim().slice(0, 200)
            : (offset !== null ? source.slice(offset, offset + 80) : '')
          findings.push({
            source: 'oh-story',
            ruleId: `oh.${item.type || job.script.replace(/\.js$/, '')}`,
            title: String(item.type || '检查项').slice(0, 80),
            severity,
            quote,
            offset,
            line,
            paragraph: paragraphIndexAt(source, offset),
            ruleCount: null,
            suggestion: String(item.message || '').slice(0, 500),
            preference: severity === 'advisory',
            objective: severity !== 'advisory',
          })
        }
      } catch (error) {
        notes.push(errorText(error, 'Oh Story 检查不可用。'))
      }
    }
    if (sha(await readFile(inputFile, 'utf8')) !== hashBefore) notes.push('检查期间临时输入发生变化；本次结果仅供参考。')
  } finally {
    await rm(tempRoot, { recursive: true, force: true }).catch(() => {})
  }
  return {
    available: findings.length > 0 || notes.length < 2,
    findings,
    notes: findings.length === 0 && notes.length === 0 ? ['Oh Story 未报告重复、截断、占位/元信息泄漏等问题；零命中不代表没有其他问题。'] : notes,
  }
}

export function computeStyleDrift(text, baseline) {
  try {
    const current = fingerprint([text], ['current'])
    if (!current.han) return { available: false, note: '当前正文没有可计算的字数。' }
    const { han, sentence, dialogueRatio, paragraph } = current
    const summary = { han, sentence, dialogueRatio, paragraph }
    const lowSample = current.han < 800
    const base = baseline?.available !== false ? baseline?.metrics || null : null
    if (!base || !Number(base.han) || base.han < 1500) {
      return {
        available: true,
        lowSample: true,
        current: summary,
        currentHan: current.han,
        baselineHan: Number(base?.han) || 0,
        comparison: [],
        offCount: 0,
        note: '原书指纹基线样本不足或尚未分析；只显示当前客观指标，不做漂移判断。',
      }
    }
    const comparison = diffMetrics(base, current).map(item => ({
      key: item.key, label: item.label, base: item.base, current: item.current, delta: item.delta, off: item.off === true, pct: item.pct === true,
    }))
    const offItems = comparison.filter(item => item.off)
    return {
      available: true,
      lowSample,
      current: summary,
      currentHan: current.han,
      baselineHan: base.han,
      comparison,
      offCount: offItems.length,
      offLabels: offItems.map(item => item.label),
      note: lowSample
        ? `当前稿 ${current.han} 汉字，低于建议的 800 字；漂移提示置信度低，仅作风格偏好线索。`
        : '与本书原书指纹相比的客观指标差异，仅作风格漂移提醒；题材、场景、视角变化都可能导致差异，不代表质量好坏。',
    }
  } catch (error) {
    return { available: false, note: `文风指纹对照失败：${errorText(error)}` }
  }
}

export function createQualityService({ store, analysis }) {
  const locks = new KeyedMutex()
  const dir = workId => join(store.workDir(workId), 'checks')
  const settingsFile = workId => join(dir(workId), 'settings.json')

  async function getSettings(workId) {
    return cleanSettings(await readJson(settingsFile(workId), null))
  }

  async function saveSettings(workId, settings) {
    const next = cleanSettings({ ...settings, updatedAt: nowIso() })
    await writeJsonAtomic(settingsFile(workId), next)
    return next
  }

  function applyOverrides(findings, settings) {
    return findings.map(finding => {
      const sig = findingSignature(finding.source, finding.ruleId, finding.quote)
      const ignoredBy = settings.ignored.find(item => item.ruleId === finding.ruleId
        && (finding.source ? (item.source === undefined || item.source === finding.source) : true)
        && normalizeQuote(item.quote) === sig.quote)
      const exception = settings.exceptions.find(item => item.ruleId === finding.ruleId)
      const ruleDisabled = settings.disabledRules.includes(finding.ruleId)
      const sourceEnabled = finding.source === 'renwei' ? settings.enabledSources.renwei !== false
        : finding.source === 'oh-story' ? settings.enabledSources.ohStory !== false : true
      return {
        ...finding,
        ignored: Boolean(ignoredBy) || Boolean(exception) || ruleDisabled || !sourceEnabled,
        ignoredReason: ignoredBy ? '作者忽略此条' : exception ? `本书例外：${exception.note || '已标记'}` : ruleDisabled ? '作者停用此规则' : !sourceEnabled ? '作者关闭了此类检查' : '',
      }
    })
  }

  function finalize(workId, chapterId, versionId, text, rawFindings, settings, extra = {}) {
    const findings = applyOverrides(rawFindings, settings).map((finding, index) => ({
      ...finding,
      id: `f_${sha(`${finding.source}|${finding.ruleId}|${normalizeQuote(finding.quote)}|${finding.offset ?? ''}`).slice(0, 12)}_${index}`,
    }))
    const visible = findings.filter(item => !item.ignored)
    const summary = {
      total: findings.length,
      visible: visible.length,
      ignored: findings.length - visible.length,
      bySource: {},
      bySeverity: {},
      objective: visible.filter(item => item.objective === true).length,
      preference: visible.filter(item => item.objective !== true).length,
    }
    for (const item of visible) {
      summary.bySource[item.source] = (summary.bySource[item.source] || 0) + 1
      summary.bySeverity[item.severity || 'unknown'] = (summary.bySeverity[item.severity || 'unknown'] || 0) + 1
    }
    return {
      workId, chapterId, versionId: versionId || null, at: nowIso(),
      textHash: sha(text), chars: text.length,
      findings, summary,
      ...extra,
      disclaimer: QUALITY_DISCLAIMER,
    }
  }

  function resultFile(workId, chapterId, versionId) {
    const safe = String(versionId || 'none').replace(/[^a-zA-Z0-9_-]/g, '_')
    return join(dir(workId), `${chapterId}__${safe}.json`)
  }

  async function run(workId, chapterId, options = {}) {
    return locks.run(workId, async () => {
      const opened = await store.getWork(workId)
      const chapter = opened.chapters.find(item => item.id === chapterId)
      if (!chapter) throw new WorkshopError('chapter-not-found', `找不到章节：${chapterId}`)
      const read = await store.readChapterText(workId, chapterId, options.versionId ? { versionId: options.versionId } : {})
      const text = String(read.text || '')
      if (!text.trim()) throw new WorkshopError('check-empty-text', '这一章还没有可检查的正文。')
      const versionKey = read.versionId || (read.source === 'original' ? 'original' : 'none')
      const settings = await getSettings(workId)
      const rawFindings = []
      const notes = []
      const extra = {}

      if (settings.enabledSources.renwei !== false) {
        const renwei = runRenweiDeai(text, { genre: options.genre || 'default' })
        rawFindings.push(...renwei.findings.map(item => ({ ...item, paragraph: item.paragraph ?? null, objective: false })))
        extra.renwei = { available: renwei.available, rulesVersion: renwei.rulesVersion, counts: renwei.counts, notes: renwei.notes }
        notes.push(...renwei.notes)
      } else {
        extra.renwei = { available: false, skipped: true, notes: ['作者关闭了 Renwei 局部诊断。'] }
      }

      if (settings.enabledSources.ohStory !== false) {
        const oh = await runOhStoryChecks(text, { timeoutMs: options.timeoutMs })
        rawFindings.push(...oh.findings)
        extra.ohStory = { available: oh.available, notes: oh.notes }
        notes.push(...oh.notes)
      } else {
        extra.ohStory = { available: false, skipped: true, notes: ['作者关闭了 Oh Story 检查。'] }
      }

      if (settings.enabledSources.styleDrift !== false) {
        let baseline = null
        try {
          const archive = await analysis?.getArchive(workId, { includeDeepReads: false })
          baseline = archive?.summary?.style?.fingerprint || null
        } catch {}
        extra.styleDrift = computeStyleDrift(text, baseline)
      } else {
        extra.styleDrift = { available: false, skipped: true, note: '作者关闭了文风指纹对照。' }
      }

      const result = finalize(workId, chapterId, versionKey, text, rawFindings, settings, { ...extra, notes })
      await writeJsonAtomic(resultFile(workId, chapterId, versionKey), result)
      await writeJsonAtomic(join(dir(workId), 'index.json'), {
        schemaVersion: 1, updatedAt: nowIso(), latest: { workId, chapterId, versionId: versionKey, at: result.at, total: result.summary.total, visible: result.summary.visible },
      })
      return result
    })
  }

  async function getLatest(workId, chapterId, versionId) {
    let files
    if (versionId) {
      files = [resultFile(workId, chapterId, versionId)]
    } else {
      try {
        files = (await readdir(dir(workId)))
          .filter(name => name.startsWith(chapterId + '__') && name.endsWith('.json'))
          .map(name => join(dir(workId), name))
      } catch { return null }
    }
    let newest = null
    for (const name of files) {
      const value = await readJson(name, null)
      if (value && (!newest || String(value.at) > String(newest.at))) newest = value
    }
    if (!newest) return null
    // Re-apply the current overrides so ignores made after the check are reflected.
    const settings = await getSettings(workId)
    const raw = newest.findings.map(item => {
      const copy = { ...item }
      delete copy.ignored
      delete copy.ignoredReason
      return copy
    })
    const findings = applyOverrides(raw, settings).map((finding, index) => ({ ...finding, id: newest.findings[index]?.id || finding.id }))
    const visible = findings.filter(item => !item.ignored)
    const summary = {
      ...newest.summary,
      total: findings.length,
      visible: visible.length,
      ignored: findings.length - visible.length,
      objective: visible.filter(item => item.objective === true).length,
      preference: visible.filter(item => item.objective !== true).length,
      bySource: {},
      bySeverity: {},
    }
    for (const item of visible) {
      summary.bySource[item.source] = (summary.bySource[item.source] || 0) + 1
      summary.bySeverity[item.severity || 'unknown'] = (summary.bySeverity[item.severity || 'unknown'] || 0) + 1
    }
    return { ...newest, findings, summary }
  }

  async function manage(workId, action, payload = {}) {
    return locks.run(workId, async () => {
      let settings = await getSettings(workId)
      const ruleId = typeof payload.ruleId === 'string' ? payload.ruleId.trim() : ''
      const source = typeof payload.source === 'string' ? payload.source.trim() : ''
      const quote = normalizeQuote(payload.quote)
      const note = typeof payload.note === 'string' ? payload.note.trim().slice(0, 300) : ''
      if (action === 'ignore') {
        if (!ruleId) throw new WorkshopError('invalid-input', '忽略单条命中需要 ruleId 与 quote。')
        if (!settings.ignored.some(item => item.ruleId === ruleId && normalizeQuote(item.quote) === quote && (!item.source || !source || item.source === source))) {
          settings.ignored.push({ ruleId, ...(source ? { source } : {}), quote, at: nowIso(), ...(note ? { note } : {}) })
        }
      } else if (action === 'unignore') {
        settings.ignored = settings.ignored.filter(item => !(item.ruleId === ruleId && normalizeQuote(item.quote) === quote && (!source || !item.source || item.source === source)))
      } else if (action === 'exception') {
        if (!ruleId) throw new WorkshopError('invalid-input', '按本书标记例外需要 ruleId。')
        settings.exceptions = settings.exceptions.filter(item => item.ruleId !== ruleId)
        settings.exceptions.push({ ruleId, note: note || '作者标记本书例外', at: nowIso() })
      } else if (action === 'removeException') {
        settings.exceptions = settings.exceptions.filter(item => item.ruleId !== ruleId)
      } else if (action === 'disableRule') {
        if (!ruleId) throw new WorkshopError('invalid-input', '停用规则需要 ruleId。')
        if (!settings.disabledRules.includes(ruleId)) settings.disabledRules.push(ruleId)
      } else if (action === 'enableRule') {
        settings.disabledRules = settings.disabledRules.filter(item => item !== ruleId)
      } else if (action === 'toggleSource') {
        const key = source === 'ohStory' || source === 'oh-story' ? 'ohStory' : source === 'styleDrift' || source === 'style' ? 'styleDrift' : source === 'renwei' ? 'renwei' : ''
        if (!key) throw new WorkshopError('invalid-input', 'source 只能是 renwei / oh-story / style。')
        settings.enabledSources[key] = payload.enabled !== false
      } else if (action === 'reset') {
        settings = defaultSettings()
      } else {
        throw new WorkshopError('invalid-input', `未知检查设置动作：${action}。可用：ignore / unignore / exception / removeException / disableRule / enableRule / toggleSource / reset。`)
      }
      return saveSettings(workId, settings)
    })
  }

  return { getSettings, manage, run, getLatest, resultFile, dir }
}
