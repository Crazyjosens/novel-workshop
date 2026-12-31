/**
 * Small dependency-free paragraph diff used for version comparison and for
 * turning a manual edit into concrete feedback evidence.
 */
export function splitBlocks(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n+/)
    .map(item => item.trim())
    .filter(Boolean)
}

function clip(value, max) {
  const text = String(value || '')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/**
 * @returns {{ops:Array<{type:'equal'|'delete'|'insert', text:string}>, stats:{added:number,removed:number,unchanged:number,changed:number}}}
 */
export function diffParagraphs(beforeText, afterText, options = {}) {
  const before = splitBlocks(beforeText)
  const after = splitBlocks(afterText)
  const maxCells = Number(options.maxCells) || 400000
  let ops = []
  if (before.length * after.length > maxCells) {
    // Very long chapters: trim the common prefix/suffix and summarize the
    // middle as one delete + one insert block instead of an O(n*m) table.
    let start = 0
    while (start < before.length && start < after.length && before[start] === after[start]) start += 1
    let endBefore = before.length - 1
    let endAfter = after.length - 1
    while (endBefore >= start && endAfter >= start && before[endBefore] === after[endAfter]) {
      endBefore -= 1
      endAfter -= 1
    }
    ops.push(...before.slice(0, start).map(text => ({ type: 'equal', text })))
    ops.push(...before.slice(start, endBefore + 1).map(text => ({ type: 'delete', text })))
    ops.push(...after.slice(start, endAfter + 1).map(text => ({ type: 'insert', text })))
    ops.push(...before.slice(endBefore + 1).map(text => ({ type: 'equal', text })))
  } else {
    const n = before.length
    const m = after.length
    const widths = m + 1
    const table = new Uint32Array((n + 1) * widths)
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        table[i * widths + j] = before[i] === after[j]
          ? table[(i + 1) * widths + j + 1] + 1
          : Math.max(table[(i + 1) * widths + j], table[i * widths + j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (before[i] === after[j]) {
        ops.push({ type: 'equal', text: before[i] })
        i += 1
        j += 1
      } else if (table[(i + 1) * widths + j] >= table[i * widths + j + 1]) {
        ops.push({ type: 'delete', text: before[i] })
        i += 1
      } else {
        ops.push({ type: 'insert', text: after[j] })
        j += 1
      }
    }
    while (i < n) { ops.push({ type: 'delete', text: before[i] }); i += 1 }
    while (j < m) { ops.push({ type: 'insert', text: after[j] }); j += 1 }
  }
  const stats = { added: 0, removed: 0, unchanged: 0, changed: 0 }
  for (const op of ops) {
    if (op.type === 'equal') stats.unchanged += 1
    else if (op.type === 'insert') stats.added += 1
    else stats.removed += 1
  }
  stats.changed = stats.added + stats.removed
  return { ops, stats }
}

/**
 * Character-level diff for a selected passage or one annotation suggestion.
 * Small snippets are compared exactly; long or very different passages fall
 * back to a common-prefix/suffix plus delete/insert block so UI preview stays
 * bounded and never blocks typing.
 *
 * @returns {{ops:Array<{type:'equal'|'delete'|'insert', text:string}>, stats:{added:number,removed:number,unchanged:number,changed:number}, fallback:boolean}}
 */
export function diffInline(beforeText, afterText, options = {}) {
  const before = String(beforeText ?? '').replace(/\r\n?/g, '\n')
  const after = String(afterText ?? '').replace(/\r\n?/g, '\n')
  const maxChars = Math.max(80, Number(options.maxChars) || 2400)
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1
  let endBefore = before.length
  let endAfter = after.length
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore -= 1
    endAfter -= 1
  }
  const left = before.slice(start, endBefore)
  const right = after.slice(start, endAfter)
  const ops = []
  if (start > 0) ops.push({ type: 'equal', text: before.slice(0, start) })
  let fallback = false
  if (left.length * right.length > 250000 || left.length > maxChars || right.length > maxChars) {
    fallback = true
    if (left) ops.push({ type: 'delete', text: clip(left, maxChars) })
    if (right) ops.push({ type: 'insert', text: clip(right, maxChars) })
  } else if (left || right) {
    const n = left.length
    const m = right.length
    if (n === 0 || m === 0) {
      if (n) ops.push({ type: 'delete', text: left })
      if (m) ops.push({ type: 'insert', text: right })
    } else {
      const widths = m + 1
      const table = new Uint32Array((n + 1) * widths)
      for (let i = n - 1; i >= 0; i -= 1) {
        for (let j = m - 1; j >= 0; j -= 1) {
          table[i * widths + j] = left[i] === right[j]
            ? table[(i + 1) * widths + j + 1] + 1
            : Math.max(table[(i + 1) * widths + j], table[i * widths + j + 1])
        }
      }
      let i = 0
      let j = 0
      while (i < n && j < m) {
        if (left[i] === right[j]) {
          const tail = ops[ops.length - 1]
          if (tail?.type === 'equal') tail.text += left[i]
          else ops.push({ type: 'equal', text: left[i] })
          i += 1
          j += 1
        } else if (table[(i + 1) * widths + j] >= table[i * widths + j + 1]) {
          const tail = ops[ops.length - 1]
          if (tail?.type === 'delete') tail.text += left[i]
          else ops.push({ type: 'delete', text: left[i] })
          i += 1
        } else {
          const tail = ops[ops.length - 1]
          if (tail?.type === 'insert') tail.text += right[j]
          else ops.push({ type: 'insert', text: right[j] })
          j += 1
        }
      }
      while (i < n) {
        const tail = ops[ops.length - 1]
        if (tail?.type === 'delete') tail.text += left[i]
        else ops.push({ type: 'delete', text: left[i] })
        i += 1
      }
      while (j < m) {
        const tail = ops[ops.length - 1]
        if (tail?.type === 'insert') tail.text += right[j]
        else ops.push({ type: 'insert', text: right[j] })
        j += 1
      }
    }
  }
  if (endBefore < before.length) {
    const tail = before.slice(endBefore)
    const last = ops[ops.length - 1]
    if (last?.type === 'equal') last.text += tail
    else ops.push({ type: 'equal', text: tail })
  }
  const stats = { added: 0, removed: 0, unchanged: 0, changed: 0 }
  for (const op of ops) {
    if (op.type === 'equal') stats.unchanged += op.text.length
    else if (op.type === 'insert') stats.added += op.text.length
    else stats.removed += op.text.length
  }
  stats.changed = stats.added + stats.removed
  return { ops, stats, fallback }
}

/**
 * Pair deleted and inserted paragraph runs into before/after evidence quotes.
 */
export function evidencePairs(beforeText, afterText, limit = 6) {
  const { ops } = diffParagraphs(beforeText, afterText)
  const pairs = []
  let removed = []
  let added = []
  const flush = () => {
    if (removed.length === 0 && added.length === 0) return
    pairs.push({
      before: clip(removed.join('\n'), 500),
      after: clip(added.join('\n'), 500),
    })
    removed = []
    added = []
  }
  for (const op of ops) {
    if (op.type === 'delete') removed.push(op.text)
    else if (op.type === 'insert') added.push(op.text)
    else flush()
    if (pairs.length >= limit) break
  }
  flush()
  return pairs.slice(0, limit)
}

const CHANGE_KIND_LABELS = {
  character: '人物',
  object: '物件',
  fact: '事实',
  action: '动作',
  promise: '承诺',
  knowledge: '认知',
}

const OBJECT_NOUNS = [
  '钥匙串', '钥匙扣', '钥匙', '玉佩', '玉坠', '戒指', '手镯', '项链', '簪子', '匕首', '短刀', '长剑',
  '手机', '信件', '密信', '信笺', '纸条', '日记', '账本', '名册', '地图', '令牌', '腰牌', '印章',
  '箱子', '木箱', '匣子', '盒子', '包袱', '行李', '雨伞', '灯笼', '蜡烛', '药瓶', '药包', '药材',
  '怀表', '手表', '眼镜', '背包', '书包', '水杯', '茶杯', '杯子', '筷子', '衣服', '外套', '披风',
  '靴子', '帽子', '围巾', '手帕', '绳子', '锁头', '瓶子', '酒壶', '水壶', '银子', '钱袋', '钱包',
  '铜钱', '金条', '珠宝', '宝石', '古书', '卷轴', '笛子', '马车', '小船', '钥匙圈', '短剑', '长枪',
]
const OBJECT_NOUN_SET = new Set(OBJECT_NOUNS)
const STOP_TERMS = new Set([
  '了', '的', '着', '过', '在', '是', '有', '和', '与', '把', '将', '被', '从', '到', '去', '来',
  '又', '也', '就', '还', '都', '很', '太', '更', '不', '再', '没', '让', '给', '向', '往', '于',
  '之', '其', '但', '而', '却', '仍', '然后', '但是', '于是', '随后', '后来', '其实', '原来',
  '此时', '这时', '这个', '那个', '这里', '那里', '自己', '他们', '她们', '我们', '你们', '一个',
])
const STOP_SPLIT_RE = /[的了着过在是有和与把将被从到去来又也就还都很太更不再没让给向于之其然后却但而仍]/u
const PROMISE_RE = /(答应|承诺|保证|发誓|约定|许下|许诺|立誓|会一直|绝不会|一定会)/u
const KNOWLEDGE_RE = /(知道|得知|发现|意识到|明白|记得|记起|忘记|忘了|以为|听说|相信|怀疑|认出|看见|看穿|察觉|猜到|断定)/u
const ACTION_ONLY_RE = /^(?:拿|放|捡|拾|丢|扔|递|接|握|抓|提|推|拉|打|开|关|看|听|说|问|答|走|跑|去|来|回|坐|站|躺|冲|追|逃|找|寻|藏|掏|取|收|挂|系|解|抬|转|望|盯|摸|翻)(?:起|下|住|开|走|过|出|进|回|上|掉|好|完|着|了|到|向|给|还|空|紧|住)?$/u
const PERSON_STATE_RE = /(是|成为|变成|变得|不再|当上|成了|担任|身份|性格|态度)/u
const PERSON_VERB_TAIL = '(?:又|也|已经|早已|突然|默默|还是|仍然|依旧|便|就|正|刚|才)?(?:把|将|被|是|成为|变成|不再|变得|当上|成了|担任|决定|打算|答应|承诺|知道|得知|发现|觉得|以为|记得|说|道|问|答|喊|去|到|来|走|跑|回到|离开|来到|拿|放|看|听|想|推开|转身|掏出|藏|递|接|找|寻找|望|盯|摸|翻|打开|关上|冲|追|逃|坐|站|躺|喝|吃|打|敲|捡|丢|扔|收|挂|系)'

function significantText(value) {
  return String(value ?? '').replace(/[\s\p{P}]+/gu, '')
}

function edgeTrim(value) {
  return String(value ?? '').replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '')
}

function exactQuote(value, max = 400) {
  const text = String(value ?? '')
  return text.length > max ? text.slice(0, max) : text
}

export function stableHash(value) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function splitTextUnits(source, { splitCommas = false } = {}) {
  const text = String(source ?? '')
  const units = []
  const delimiter = splitCommas ? /[\r\n。！？!?；;，,]+/g : /[\r\n。！？!?；;]+/g
  const closing = /[”’」』）》】"']/
  let cursor = 0
  let match
  const push = (rawStart, rawEnd) => {
    let start = rawStart
    let end = rawEnd
    while (start < end && /\s/.test(text[start])) start += 1
    while (end > start && /\s/.test(text[end - 1])) end -= 1
    if (end > start) units.push({ text: text.slice(start, end), start, end })
  }
  while ((match = delimiter.exec(text))) {
    let end = match.index + match[0].length
    while (end < text.length && closing.test(text[end])) end += 1
    push(cursor, end)
    cursor = end
    delimiter.lastIndex = end
  }
  push(cursor, text.length)
  return units
}

function contrastParts(beforeText, afterText) {
  const before = String(beforeText ?? '')
  const after = String(afterText ?? '')
  const limit = Math.min(before.length, after.length)
  let start = 0
  while (start < limit && before[start] === after[start]) start += 1
  let endBefore = before.length - 1
  let endAfter = after.length - 1
  while (endBefore >= start && endAfter >= start && before[endBefore] === after[endAfter]) {
    endBefore -= 1
    endAfter -= 1
  }
  let beforeSlice = before.slice(start, endBefore + 1)
  let afterSlice = after.slice(start, endAfter + 1)
  if (edgeTrim(beforeSlice).length <= 1 && edgeTrim(afterSlice).length <= 1) {
    const nextBefore = before[endBefore + 1]
    const nextAfter = after[endAfter + 1]
    const prevBefore = before[start - 1]
    const prevAfter = after[start - 1]
    if (nextBefore && nextBefore === nextAfter && /[\p{Script=Han}]/u.test(nextBefore)) {
      beforeSlice += nextBefore
      afterSlice += nextAfter
    } else if (prevBefore && prevBefore === prevAfter && /[\p{Script=Han}]/u.test(prevBefore)) {
      beforeSlice = prevBefore + beforeSlice
      afterSlice = prevAfter + afterSlice
    }
  }
  return {
    before: edgeTrim(beforeSlice),
    after: edgeTrim(afterSlice),
    common: before.slice(0, start),
  }
}

function findObjectWords(text) {
  const source = String(text ?? '')
  const hits = []
  for (const word of OBJECT_NOUNS) {
    let from = 0
    let count = 0
    while (count < 2) {
      const at = source.indexOf(word, from)
      if (at < 0) break
      hits.push({ word, index: at })
      from = at + word.length
      count += 1
    }
  }
  hits.sort((left, right) => left.index - right.index || right.word.length - left.word.length)
  const words = []
  for (const hit of hits) {
    if (!words.includes(hit.word)) words.push(hit.word)
  }
  return words
}

function findPersonSubject(text) {
  const source = String(text ?? '')
  if (!source) return ''
  const name = source.match(new RegExp(`^[\\s"'“”‘’「」『』（(【\\[]*([\\p{Script=Han}]{2,4}?|[A-Za-z][A-Za-z0-9_-]{1,24}?)(?=${PERSON_VERB_TAIL})`, 'u'))
  if (name && !OBJECT_NOUN_SET.has(name[1]) && !STOP_TERMS.has(name[1])) return name[1]
  const pronoun = source.match(new RegExp(`^[\\s"'“”‘’「」『』（(【\\[]*(他们|她们|我们|你们|他|她|我|你)(?=${PERSON_VERB_TAIL})`, 'u'))
  return pronoun ? pronoun[1] : ''
}

function fallbackSubject(beforeText, afterText, beforeDiff, afterDiff, object, person) {
  if (object) return object
  if (person) return person
  const source = String(beforeText || afterText || '')
    .replace(/^[\s\p{P}\p{S}]+/gu, '')
    .replace(/^(?:但是|然而|于是|随后|后来|接着|其实|原来|此时|这时)/u, '')
  const head = source.match(/^[\p{Script=Han}]{2,8}?(?=在|是|有|很|太|不|没|了|会|能|已经|一直|始终|仍然|又|也|还|将|把|被|从|到|让|给|向|往|成|为|变|增|减|多|少|早|晚|快|慢|冷|热|晴|雨|开始|结束|取消|恢复|决定|宣布|改为|变成|推迟|提前)/u)
  if (head && !STOP_TERMS.has(head[0])) return head[0]
  const token = edgeTrim(beforeDiff || afterDiff || source).match(/[\p{Script=Han}]{2,8}|[A-Za-z0-9_]{2,16}/u)
  return token ? token[0] : '叙述内容'
}

function addKeyword(list, rawValue) {
  const value = edgeTrim(rawValue)
  if (!value || value.length > 32 || STOP_TERMS.has(value)) return
  if (list.some(item => item.toLowerCase() === value.toLowerCase())) return
  list.push(value)
}

function addFragmentKeywords(list, fragment) {
  const clean = edgeTrim(fragment)
  if (!clean) return
  addKeyword(list, clean)
  for (const run of clean.match(/[\p{Script=Han}]+|[A-Za-z0-9_]+/gu) || []) {
    if (!/^[\p{Script=Han}]+$/u.test(run)) {
      if (run.length >= 2) addKeyword(list, run)
      continue
    }
    if (run.length >= 2 && run.length <= 24) addKeyword(list, run)
    for (const piece of run.split(STOP_SPLIT_RE).filter(Boolean)) {
      if (piece.length >= 2 && piece.length <= 24) addKeyword(list, piece)
      if (piece.length >= 3 && piece.length <= 10) addKeyword(list, piece.slice(0, 2))
    }
    if (run.length >= 3) {
      for (let index = 0; index < run.length - 1; index += 1) {
        const bigram = run.slice(index, index + 2)
        if (!STOP_TERMS.has(bigram)) addKeyword(list, bigram)
      }
    }
  }
}

function buildSignal(beforeUnit, afterUnit) {
  const beforeQuote = exactQuote(beforeUnit?.text || '')
  const afterQuote = exactQuote(afterUnit?.text || '')
  if (beforeQuote && afterQuote && significantText(beforeQuote) === significantText(afterQuote)) return null
  if (!beforeQuote && !afterQuote) return null
  const combined = `${beforeQuote}\n${afterQuote}`
  const parts = contrastParts(beforeQuote, afterQuote)
  const diffText = `${parts.before} ${parts.after}`
  const objectWords = findObjectWords(combined)
  const object = objectWords[0] || ''
  const person = findPersonSubject(beforeQuote) || findPersonSubject(afterQuote)
  const hasPromiseTerm = PROMISE_RE.test(combined)
  const hasKnowledgeTerm = KNOWLEDGE_RE.test(combined)
  const promiseChanged = PROMISE_RE.test(diffText)
    || (PROMISE_RE.test(beforeQuote) !== PROMISE_RE.test(afterQuote))
    || (!object && hasPromiseTerm)
  const knowledgeChanged = KNOWLEDGE_RE.test(diffText)
    || (KNOWLEDGE_RE.test(beforeQuote) !== KNOWLEDGE_RE.test(afterQuote))
    || (!object && hasKnowledgeTerm)
  const actionOnly = Boolean(parts.before && parts.after)
    && ACTION_ONLY_RE.test(parts.before)
    && ACTION_ONLY_RE.test(parts.after)

  let kind = 'fact'
  let subject = ''
  if (promiseChanged) {
    kind = 'promise'
    subject = person || object || '承诺'
  } else if (knowledgeChanged) {
    kind = 'knowledge'
    subject = person || object || fallbackSubject(beforeQuote, afterQuote, parts.before, parts.after, object, person)
  } else if (object) {
    if (person && actionOnly) {
      kind = 'action'
      subject = person
    } else {
      kind = 'object'
      subject = object
    }
  } else if (person) {
    kind = PERSON_STATE_RE.test(combined) ? 'character' : 'action'
    subject = person
  } else {
    kind = 'fact'
    subject = fallbackSubject(beforeQuote, afterQuote, parts.before, parts.after, object, person)
  }

  const keywords = []
  addKeyword(keywords, subject)
  for (const word of objectWords.slice(0, 4)) addKeyword(keywords, word)
  if (person) addKeyword(keywords, person)
  addFragmentKeywords(keywords, parts.before)
  addFragmentKeywords(keywords, parts.after)
  if (keywords.length === 0) addKeyword(keywords, subject || CHANGE_KIND_LABELS[kind])
  const limitKeywords = keywords.slice(0, 18)
  return {
    id: '',
    kind,
    label: CHANGE_KIND_LABELS[kind] || '事实',
    subject,
    before: { text: beforeQuote, quote: beforeQuote },
    after: { text: afterQuote, quote: afterQuote },
    keywords: limitKeywords,
  }
}

function pairChangedRuns(removed, added) {
  if (removed.length === 0 || added.length === 0) {
    return [
      ...removed.map(unit => [unit, null]),
      ...added.map(unit => [null, unit]),
    ]
  }
  if (removed.length === added.length) return removed.map((unit, index) => [unit, added[index]])
  const pairs = []
  const used = new Set()
  for (const beforeUnit of removed) {
    let best = -1
    let bestScore = 0
    const beforeCompact = significantText(beforeUnit.text)
    const beforeObjects = new Set(findObjectWords(beforeUnit.text))
    for (let index = 0; index < added.length; index += 1) {
      if (used.has(index)) continue
      const afterCompact = significantText(added[index].text)
      const afterObjects = findObjectWords(added[index].text)
      let score = 0
      if ([...beforeObjects].some(word => afterObjects.includes(word))) score += 0.5
      const a = new Set(beforeCompact)
      const b = new Set(afterCompact)
      let shared = 0
      for (const char of a) if (b.has(char)) shared += 1
      score += shared / Math.max(1, Math.max(a.size, b.size))
      if (score > bestScore) {
        bestScore = score
        best = index
      }
    }
    if (best >= 0 && bestScore >= 0.12) {
      used.add(best)
      pairs.push([beforeUnit, added[best]])
    } else {
      pairs.push([beforeUnit, null])
    }
  }
  for (let index = 0; index < added.length; index += 1) {
    if (!used.has(index)) pairs.push([null, added[index]])
  }
  return pairs
}

/**
 * Extract deterministic, dependency-free change signals from before/after text.
 * Pure punctuation, whitespace or line-ending changes are trivial and produce no
 * changes, so callers can skip downstream checks without a model call.
 */
export function extractChangeSignals(beforeText, afterText, options = {}) {
  const before = String(beforeText ?? '')
  const after = String(afterText ?? '')
  if (significantText(before) === significantText(after)) return { trivial: true, changes: [] }

  const maxChanges = Math.max(1, Math.min(24, Number(options.maxChanges) || 12))
  const beforeUnits = splitTextUnits(before, { splitCommas: true })
  const afterUnits = splitTextUnits(after, { splitCommas: true })
  const { ops } = diffParagraphs(beforeUnits.map(unit => unit.text).join('\n'), afterUnits.map(unit => unit.text).join('\n'))
  const signals = []
  let beforeIndex = 0
  let afterIndex = 0
  let removed = []
  let added = []
  const flush = () => {
    if (removed.length === 0 && added.length === 0) return
    for (const [beforeUnit, afterUnit] of pairChangedRuns(removed, added)) {
      const signal = buildSignal(beforeUnit, afterUnit)
      if (signal) signals.push(signal)
    }
    removed = []
    added = []
  }
  for (const op of ops) {
    if (op.type === 'equal') {
      flush()
      beforeIndex += 1
      afterIndex += 1
    } else if (op.type === 'delete') {
      if (beforeUnits[beforeIndex]) removed.push(beforeUnits[beforeIndex])
      beforeIndex += 1
    } else {
      if (afterUnits[afterIndex]) added.push(afterUnits[afterIndex])
      afterIndex += 1
    }
  }
  flush()

  if (signals.length === 0) {
    const changed = buildSignal(
      { text: exactQuote(before.trim()) },
      { text: exactQuote(after.trim()) },
    )
    if (changed) signals.push(changed)
  }
  if (signals.length === 0) return { trivial: true, changes: [] }

  const seenBase = new Map()
  const changes = []
  for (const signal of signals) {
    const base = `chg_${stableHash([signal.kind, signal.subject, signal.before.quote, signal.after.quote].join('\u0001'))}`
    const count = (seenBase.get(base) || 0) + 1
    seenBase.set(base, count)
    changes.push({ ...signal, id: count === 1 ? base : `${base}_${count}` })
    if (changes.length >= maxChanges) break
  }
  return { trivial: false, changes }
}
