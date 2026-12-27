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
