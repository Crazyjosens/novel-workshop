import { WorkshopError } from './errors.js'
import { normalizeText } from './util.js'

const SUPPORTED_ENCODINGS = Object.freeze(['utf-8', 'gb18030', 'big5', 'utf-16le', 'utf-16be'])
const COMMON_HAN = '的一是了我不人在他有这上们来到时大地为子中你说生国年着就那要出也里后自以会家可下而过天去能对小多然于心学么之都好看起发当没成只如事把还用第样道想作种开美总从无情己面最女但现前些所同日手又行意动方期它头经长儿回位分爱老因很给名法间知世什两气门明热打听声才再感深被打太里么'

function scoreText(text) {
  const sample = text.slice(0, 20000)
  let common = 0
  let cjk = 0
  let replacement = 0
  for (const char of sample) {
    if (char === '\uFFFD') replacement += 1
    else if (char >= '\u4e00' && char <= '\u9fff') {
      cjk += 1
      if (COMMON_HAN.includes(char)) common += 1
    }
  }
  const total = Math.max(1, sample.length)
  return (common * 2 + cjk) / total - (replacement / total) * 20
}

function tryDecode(bytes, label, fatal = true) {
  return new TextDecoder(label, { fatal }).decode(bytes)
}

/**
 * Decode a TXT/Markdown byte buffer without altering the saved original bytes.
 * The caller may force an encoding; otherwise BOMs are honored, strict UTF-8 is
 * tried, a BOM-less UTF-16 heuristic runs, and GB18030/Big5 are compared by a
 * simple common-character score. The original buffer is never modified.
 */
export function decodeSourceBuffer(buffer, options = {}) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  const warnings = []
  const forced = typeof options.encoding === 'string' ? options.encoding.trim().toLowerCase() : ''
  const requested = forced && forced !== 'auto' ? forced : ''
  if (requested && !SUPPORTED_ENCODINGS.includes(requested)) {
    throw new WorkshopError('unsupported-encoding', `不支持的编码：${requested}。可用：${SUPPORTED_ENCODINGS.join(' / ')}。`)
  }
  let encoding = 'utf-8'
  let body = bytes
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    body = bytes.subarray(3)
    encoding = 'utf-8-bom'
  } else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    body = bytes.subarray(2)
    encoding = 'utf-16le'
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    body = bytes.subarray(2)
    encoding = 'utf-16be'
  }

  if (requested) {
    try {
      const label = requested === 'utf-8' ? 'utf-8' : requested
      const text = tryDecode(body, label, true)
      if (requested === 'utf-8' && encoding === 'utf-8-bom') encoding = 'utf-8'
      else encoding = requested
      return { text: normalizeText(text), encoding, warnings, requested: requested }
    } catch {
      throw new WorkshopError('encoding-mismatch', `文件无法按指定的 ${requested} 解码；原始字节保持不变，请换一种编码后再导入。`)
    }
  }

  let text
  try {
    if (encoding === 'utf-8-bom') {
      text = tryDecode(body, 'utf-8')
      encoding = 'utf-8'
    } else if (encoding === 'utf-16le') {
      text = tryDecode(body, 'utf-16le')
    } else if (encoding === 'utf-16be') {
      text = tryDecode(body, 'utf-16be')
    } else {
      text = tryDecode(body, 'utf-8')
    }
  } catch {
    // No BOM: compare plausible decodings by a simple common-Chinese score
    // instead of trusting the first decoder that does not throw. UTF-16 is
    // only considered for even-length buffers.
    const labels = ['gb18030', 'big5']
    if (encoding === 'utf-8' && body.length % 2 === 0) labels.unshift('utf-16le', 'utf-16be')
    // Score candidates on a prefix that already covers the 20,000 characters
    // used by scoreText, then decode the full buffer once with the winner.
    const SAMPLE_BYTES = 131072
    const sample = body.length > SAMPLE_BYTES ? body.subarray(0, SAMPLE_BYTES) : body
    let best = null
    for (const label of labels) {
      try {
        const decoder = new TextDecoder(label, { fatal: true })
        const decoded = decoder.decode(sample, { stream: sample !== body })
        const score = scoreText(decoded)
        if (!best || score > best.score) best = { label, score }
      } catch {}
    }
    if (best) {
      try {
        text = tryDecode(body, best.label)
        encoding = best.label
      } catch {
        best = null
      }
    }
    if (!best) {
      // A candidate can look valid on the sample and fail later; fall back to
      // the full-buffer comparison so the chosen encoding stays identical.
      const candidates = []
      for (const label of labels) {
        try {
          const decoded = tryDecode(body, label)
          candidates.push({ label, text: decoded, score: scoreText(decoded) })
        } catch {}
      }
      candidates.sort((a, b) => b.score - a.score)
      best = candidates[0] || null
      if (best) {
        text = best.text
        encoding = best.label
      }
    }
    if (best) {
      warnings.push(
        best.label.startsWith('utf-16')
          ? `文件不是有效 UTF-8，按无 BOM 的 ${best.label.toUpperCase()} 识别；原始字节保持不变。可重导入并显式指定编码校正。`
          : `文件不是有效 UTF-8，按 ${best.label === 'big5' ? 'Big5' : 'GB18030'} 识别（常见汉字得分更高）；原始字节保持不变。可重导入并显式指定编码校正。`,
      )
    } else {
      text = tryDecode(body, 'utf-8', false)
      encoding = 'utf-8-replacement'
      warnings.push('无法确定文件编码，已按 UTF-8 替换无效字节；原始字节保持不变，请检查导入文字。')
    }
  }
  return { text: normalizeText(text), encoding, warnings }
}

export { SUPPORTED_ENCODINGS }

export function detectSourceFormat(fileName, text) {
  const lower = String(fileName ?? '').toLowerCase()
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'md'
  if (lower.endsWith('.txt')) return 'txt'
  return /^#{1,6}\s+\S/m.test(String(text ?? '')) ? 'md' : 'txt'
}
