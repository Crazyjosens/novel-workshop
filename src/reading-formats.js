import { randomUUID } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { WorkshopError } from './errors.js'
import { normalizeText } from './util.js'

// Reading formats (TXT / Markdown / DOCX / EPUB).
// Everything here is pure: no disk writes, no network, no third-party packages.
// ZIP is implemented on top of node:zlib (stored + deflate only).

const READING_FORMATS = Object.freeze(['txt', 'md', 'docx', 'epub'])
const READING_FORMAT_SET = new Set(READING_FORMATS)

const MAX_ZIP_ENTRIES = 8000
const MAX_ZIP_ENTRY_BYTES = 128 * 1024 * 1024
const MAX_ZIP_TOTAL_BYTES = 256 * 1024 * 1024

const STYLE_NOTE_DOCX = 'DOCX 导入仅保留书名、作者、章节标题与段落文字，原字体、字号、行内强调、图片、脚注和表格样式会丢失或降级为纯文本。'
const STYLE_NOTE_EPUB = 'EPUB 导入仅保留书名、作者、目录、章节标题与段落文字，原排版样式、字体、图片、脚注和复杂表格会丢失或降级为纯文本。'
const STYLE_LOSS_DOCX = 'DOCX 导入仅提取标题与段落文字；原字体、字号、颜色、行内强调、对齐缩进等排版样式不保留。'
const STYLE_LOSS_EPUB = 'EPUB 导入仅提取目录、章节标题与正文文字；原有 CSS、字体、字号、颜色、行内强调等排版样式不保留。'

function pad3(value) {
  return String(value).padStart(3, '0')
}

function asBytes(buffer) {
  if (buffer instanceof Uint8Array) return buffer
  if (buffer instanceof ArrayBuffer) return new Uint8Array(buffer)
  if (ArrayBuffer.isView(buffer)) return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  throw new WorkshopError('import-bad-format', '无法读取文件内容：需要二进制 Buffer。')
}

// ---------------------------------------------------------------------------
// CRC32 + ZIP (read: stored/deflate + ZIP64 sizes; write: stored/deflate)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(data) {
  let c = 0xFFFFFFFF
  for (let i = 0; i < data.length; i += 1) c = CRC_TABLE[(c ^ data[i]) & 0xFF] ^ (c >>> 8)
  return (c ^ 0xFFFFFFFF) >>> 0
}

function zipName(name) {
  return String(name ?? '').replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+/, '')
}

function badZipFormat(message) {
  return new WorkshopError('import-bad-format', message)
}

function corruptZip(message) {
  return new WorkshopError('import-corrupt', message)
}

function readZip(input) {
  const bytes = asBytes(input)
  if (bytes.length < 22) {
    throw badZipFormat('文件不是有效的 ZIP 压缩包（内容过短），无法按 DOCX/EPUB 读取。')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = offset => view.getUint16(offset, true)
  const u32 = offset => view.getUint32(offset, true)
  const u64 = offset => {
    const value = view.getBigUint64(offset, true)
    if (value > 9007199254740991n) throw new WorkshopError('import-too-large', 'ZIP 条目过大，无法导入。')
    return Number(value)
  }
  const hasMagic = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04

  let eocd = -1
  let eocdFallback = -1
  const lowest = Math.max(0, bytes.length - 65557)
  for (let i = bytes.length - 22; i >= lowest; i -= 1) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      const commentLength = u16(i + 20)
      if (i + 22 + commentLength === bytes.length) { eocd = i; break }
      if (eocdFallback < 0 && i + 22 + commentLength < bytes.length) eocdFallback = i
    }
  }
  if (eocd < 0) eocd = eocdFallback
  if (eocd < 0) {
    if (hasMagic) throw corruptZip('ZIP 文件不完整或已截断，缺少中央目录。')
    throw badZipFormat('文件不是有效的 ZIP 压缩包，无法按 DOCX/EPUB 读取。')
  }

  const diskNumber = u16(eocd + 4)
  const cdDisk = u16(eocd + 6)
  let entriesOnDisk = u16(eocd + 8)
  let entryCount = u16(eocd + 10)
  let cdSize = u32(eocd + 12)
  let cdOffset = u32(eocd + 16)
  if (diskNumber !== 0 || cdDisk !== 0 || entriesOnDisk !== entryCount) {
    throw corruptZip('不支持分卷 ZIP 文件，无法导入。')
  }

  if (entryCount === 0xFFFF || cdSize === 0xFFFFFFFF || cdOffset === 0xFFFFFFFF) {
    if (eocd < 20) throw corruptZip('ZIP64 定位信息缺失，文件可能已损坏。')
    const locator = eocd - 20
    if (u32(locator) !== 0x07064B50) throw corruptZip('ZIP64 定位信息缺失，文件可能已损坏。')
    const z64Offset = u64(locator + 8)
    if (z64Offset + 56 > bytes.length || u32(z64Offset) !== 0x06064B50) {
      throw corruptZip('ZIP64 中央目录损坏，文件可能已截断。')
    }
    entryCount = u64(z64Offset + 32)
    entriesOnDisk = entryCount
    cdSize = u64(z64Offset + 40)
    cdOffset = u64(z64Offset + 48)
  }

  if (entryCount > MAX_ZIP_ENTRIES) {
    throw new WorkshopError('import-too-large', `压缩包内条目过多（${entryCount} 个），无法导入。`)
  }
  if (cdOffset + cdSize > bytes.length || cdOffset > bytes.length) {
    throw corruptZip('ZIP 中央目录超出文件范围，文件可能已损坏或被截断。')
  }

  const entries = new Map()
  let pointer = cdOffset
  const cdEnd = cdOffset + cdSize
  for (let index = 0; index < entryCount; index += 1) {
    if (pointer + 46 > cdEnd || pointer + 46 > bytes.length) throw corruptZip('ZIP 中央目录结构损坏。')
    if (u32(pointer) !== 0x02014B50) throw corruptZip('ZIP 中央目录签名异常，文件可能已损坏。')
    const flags = u16(pointer + 8)
    const method = u16(pointer + 10)
    const crc = u32(pointer + 16)
    let compressedSize = u32(pointer + 20)
    let uncompressedSize = u32(pointer + 24)
    const nameLength = u16(pointer + 28)
    const extraLength = u16(pointer + 30)
    const commentLength = u16(pointer + 32)
    let localOffset = u32(pointer + 42)
    const nameStart = pointer + 46
    const extraStart = nameStart + nameLength
    const next = extraStart + extraLength + commentLength
    if (next > bytes.length || extraStart + extraLength > bytes.length) throw corruptZip('ZIP 中央目录条目越界，文件可能已损坏。')

    if (uncompressedSize === 0xFFFFFFFF || compressedSize === 0xFFFFFFFF || localOffset === 0xFFFFFFFF) {
      let q = extraStart
      const extraEnd = extraStart + extraLength
      let found = false
      while (q + 4 <= extraEnd) {
        const id = u16(q)
        const size = u16(q + 2)
        let r = q + 4
        if (id === 0x0001) {
          if (uncompressedSize === 0xFFFFFFFF && r + 8 <= extraEnd) { uncompressedSize = u64(r); r += 8 }
          if (compressedSize === 0xFFFFFFFF && r + 8 <= extraEnd) { compressedSize = u64(r); r += 8 }
          if (localOffset === 0xFFFFFFFF && r + 8 <= extraEnd) { localOffset = u64(r); r += 8 }
          found = true
          break
        }
        q = r + size
      }
      if (!found || uncompressedSize === 0xFFFFFFFF || compressedSize === 0xFFFFFFFF || localOffset === 0xFFFFFFFF) {
        throw corruptZip('ZIP64 扩展字段损坏，无法读取条目。')
      }
    }

    let name = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(nameStart, extraStart))
    name = zipName(name)
    if (name && !name.endsWith('/') && name.length <= 4096 && !entries.has(name)) {
      entries.set(name, {
        name, flags, method, crc, compressedSize, uncompressedSize, localOffset,
        cache: null,
      })
    }
    pointer = next
  }

  let openedBytes = 0

  function readBytes(name) {
    const key = zipName(name)
    const entry = entries.get(key)
    if (!entry) throw badZipFormat(`压缩包中缺少必要条目：${key}。`)
    if (entry.cache) return entry.cache
    if (entry.flags & 0x0001) throw badZipFormat('ZIP 条目已加密，无法读取。')
    if (entry.uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
      throw new WorkshopError('import-too-large', '压缩包内单个条目过大，无法导入。')
    }
    if (openedBytes + entry.uncompressedSize > MAX_ZIP_TOTAL_BYTES) {
      throw new WorkshopError('import-too-large', '压缩包解压后的内容过大，无法导入。')
    }
    const local = entry.localOffset
    if (local + 30 > bytes.length || u32(local) !== 0x04034B50) {
      throw corruptZip('ZIP 条目本地头损坏，文件可能已截断。')
    }
    const localNameLength = u16(local + 26)
    const localExtraLength = u16(local + 28)
    const dataStart = local + 30 + localNameLength + localExtraLength
    const dataEnd = dataStart + entry.compressedSize
    if (dataEnd > bytes.length) throw corruptZip('ZIP 条目数据超出文件范围，文件可能已截断。')
    const compressed = bytes.subarray(dataStart, dataEnd)

    let output
    if (entry.method === 0) {
      if (entry.compressedSize !== entry.uncompressedSize) throw corruptZip('ZIP 存储条目的长度记录不一致，文件可能已损坏。')
      output = Buffer.from(compressed)
    } else if (entry.method === 8) {
      try {
        output = inflateRawSync(compressed, { maxOutputLength: Math.max(1, entry.uncompressedSize) + 1 })
      } catch {
        throw corruptZip('ZIP 条目解压失败，文件可能已损坏或被截断。')
      }
      if (output.length !== entry.uncompressedSize) {
        throw corruptZip('ZIP 条目解压后大小与目录记录不一致，文件可能已损坏。')
      }
    } else {
      throw badZipFormat(`ZIP 使用了不支持的压缩方式（${entry.method}），无法读取。`)
    }
    if (crc32(output) !== (entry.crc >>> 0)) {
      throw corruptZip('ZIP 条目校验失败（CRC 不匹配），文件可能已损坏。')
    }
    openedBytes += output.length
    entry.cache = output
    return output
  }

  return {
    bytes,
    names: () => [...entries.keys()],
    has: name => entries.has(zipName(name)),
    readBytes,
  }
}

function createZip(entries) {
  const chunks = []
  const central = []
  let offset = 0
  const dosTime = 0
  const dosDate = 0x0021 // 1980-01-01, fixed for deterministic archives
  for (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name, 'utf8')
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data)
    const stored = entry.method === 'stored'
    const method = stored ? 0 : 8
    const compressed = stored ? data : deflateRawSync(data, { level: 9 })
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034B50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(dosTime, 10)
    local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuffer.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, nameBuffer, compressed)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014B50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x0800, 8)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt16LE(dosTime, 12)
    cd.writeUInt16LE(dosDate, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(compressed.length, 20)
    cd.writeUInt32LE(data.length, 24)
    cd.writeUInt16LE(nameBuffer.length, 28)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, nameBuffer)
    offset += 30 + nameBuffer.length + compressed.length
  }
  const centralBuffer = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054B50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuffer.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...chunks, centralBuffer, eocd])
}

// ---------------------------------------------------------------------------
// Entities, attributes, small XML helpers
// ---------------------------------------------------------------------------

const HTML_ENTITIES = Object.freeze({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0',
  ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwnj: '\u200C', zwj: '\u200D',
  lrm: '\u200E', rlm: '\u200F', shy: '\u00AD',
  copy: '©', reg: '®', trade: '™', times: '×', divide: '÷', middot: '·', bull: '•',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', sbquo: '‚',
  ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›',
  dagger: '†', Dagger: '‡', permil: '‰', prime: '′', Prime: '″',
  larr: '←', uarr: '↑', rarr: '→', darr: '↓', harr: '↔',
  minus: '−', plusmn: '±', sup2: '²', sup3: '³', frac12: '½', frac14: '¼', frac34: '¾',
  deg: '°', sect: '§', para: '¶', micro: 'µ', euro: '€', pound: '£', yen: '¥', cent: '¢',
  iexcl: '¡', iquest: '¿', ordf: 'ª', ordm: 'º', not: '¬', macr: '¯', acute: '´',
  cedil: '¸', uml: '¨', brvbar: '¦', curren: '¤', loz: '◊',
  hearts: '♥', spades: '♠', clubs: '♣', diams: '♦', female: '♀', male: '♂',
})

const HTML_ENTITIES_LOWER = Object.freeze(
  Object.fromEntries(Object.entries(HTML_ENTITIES).map(([key, value]) => [key.toLowerCase(), value])),
)

function decodeEntities(value) {
  return String(value ?? '').replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]+);/g, (match, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      if (!Number.isFinite(code) || code <= 0 || code > 0x10FFFF || (code >= 0xD800 && code <= 0xDFFF)) return ''
      return String.fromCodePoint(code)
    }
    if (Object.prototype.hasOwnProperty.call(HTML_ENTITIES, body)) return HTML_ENTITIES[body]
    const lower = body.toLowerCase()
    if (Object.prototype.hasOwnProperty.call(HTML_ENTITIES_LOWER, lower)) return HTML_ENTITIES_LOWER[lower]
    return match
  })
}

function parseAttributes(source) {
  const attrs = {}
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match
  while ((match = re.exec(String(source ?? '')))) {
    const name = match[1].toLowerCase()
    if (name in attrs) continue
    attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return attrs
}

function stripTags(value) {
  return String(value ?? '').replace(/<[^>]*>/g, ' ')
}

const CJK_CLASS = '[\\u2E80-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u2018-\\u201F\\u2026\\u2014\\u2013]'
const CJK_NEWLINE_SPACE_RE = new RegExp(`(${CJK_CLASS})[ \\t]*[\\n\\r][ \\t\\n\\r\\f\\v]*(?=${CJK_CLASS})`, 'g')

function tidyInlineText(raw) {
  return String(raw ?? '')
    .replace(/\u00A0/g, ' ')
    // A source line break between two CJK characters is layout, not a space;
    // ordinary spaces in titles such as "第一章 雾起" are kept as written.
    .replace(CJK_NEWLINE_SPACE_RE, '$1')
    .replace(/[ \t\n\r\f\v]+/g, ' ')
    .trim()
}

function metadataTexts(xml, tag) {
  const re = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_-]+:)?${tag}\\s*>`, 'gi')
  const values = []
  for (const match of String(xml ?? '').matchAll(re)) {
    const text = tidyInlineText(decodeEntities(stripTags(match[1])))
    if (text) values.push(text)
  }
  return values
}

function uniqueJoin(values, separator = '、') {
  return [...new Set(values.filter(Boolean))].join(separator)
}

// ---------------------------------------------------------------------------
// HTML / XHTML -> ordered text blocks (headings kept)
// ---------------------------------------------------------------------------

const HTML_SKIP_TAGS = new Set(['script', 'style', 'head', 'nav', 'noscript', 'rt', 'rp', 'template', 'svg', 'math'])
const HTML_BLOCK_TAGS = new Set([
  'p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'li', 'ul', 'ol',
  'dl', 'dt', 'dd', 'blockquote', 'pre', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
  'figure', 'figcaption', 'hr', 'address', 'fieldset', 'form', 'details', 'summary', 'center', 'caption',
])

function tokenizeMarkup(source) {
  const tokens = []
  const text = String(source ?? '')
  let index = 0
  while (index < text.length) {
    const lt = text.indexOf('<', index)
    if (lt < 0) { tokens.push({ type: 'text', value: text.slice(index) }); break }
    if (lt > index) tokens.push({ type: 'text', value: text.slice(index, lt) })
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4)
      index = end < 0 ? text.length : end + 3
      continue
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9)
      const raw = end < 0 ? text.slice(lt + 9) : text.slice(lt + 9, end)
      tokens.push({ type: 'text', value: raw })
      index = end < 0 ? text.length : end + 3
      continue
    }
    if (text.startsWith('<?', lt) || text.startsWith('<!', lt)) {
      const end = text.indexOf('>', lt + 2)
      index = end < 0 ? text.length : end + 1
      continue
    }
    let cursor = lt + 1
    let quote = ''
    for (; cursor < text.length; cursor += 1) {
      const char = text[cursor]
      if (quote) {
        if (char === quote) quote = ''
      } else if (char === '"' || char === "'") {
        quote = char
      } else if (char === '>') {
        break
      }
    }
    if (cursor >= text.length) { tokens.push({ type: 'text', value: text.slice(lt) }); break }
    const raw = text.slice(lt + 1, cursor)
    const nameMatch = raw.match(/^(\/?)\s*([A-Za-z][\w:.-]*)/)
    if (!nameMatch) { tokens.push({ type: 'text', value: '<' }); index = lt + 1; continue }
    const closing = nameMatch[1] === '/'
    const name = nameMatch[2].toLowerCase()
    const rest = raw.slice(nameMatch[0].length)
    const selfClosing = /\/\s*$/.test(rest)
    const attrs = parseAttributes(selfClosing ? rest.replace(/\/\s*$/, '') : rest)
    tokens.push({ type: closing ? 'close' : 'open', name, attrs, selfClosing })
    index = cursor + 1
  }
  return tokens
}

function extractHtmlDocument(source) {
  const tokens = tokenizeMarkup(source)
  const hasBody = tokens.some(token => token.type === 'open' && token.name === 'body')
  const blocks = []
  const anchorMap = new Map()
  const features = { images: false, tables: false, notes: false, links: false }
  let pendingAnchors = []
  let buffer = []
  let activeHeading = 0
  let skipDepth = 0
  let bodyDepth = 0

  const addAnchor = value => {
    const anchor = String(value ?? '').trim()
    if (anchor && anchor.length <= 256) pendingAnchors.push(anchor)
  }

  const pushParsed = (raw, kind, level) => {
    for (const piece of raw.split('\u0001')) {
      const text = tidyInlineText(piece)
      if (!text) continue
      const blockIndex = blocks.length
      blocks.push({ kind, level, text })
      for (const anchor of pendingAnchors) if (!anchorMap.has(anchor)) anchorMap.set(anchor, blockIndex)
      pendingAnchors = []
    }
  }

  const flushBody = () => {
    if (!buffer.length) return
    const raw = buffer.join('')
    buffer = []
    if (raw) pushParsed(raw, 'body', 0)
  }

  const flushHeading = () => {
    const raw = buffer.join('')
    buffer = []
    const level = activeHeading
    activeHeading = 0
    if (raw) pushParsed(raw, 'heading', level)
  }

  for (const token of tokens) {
    if (token.type === 'text') {
      if (skipDepth > 0) continue
      if (hasBody && bodyDepth <= 0) continue
      buffer.push(decodeEntities(token.value))
      continue
    }
    const name = token.name
    if (HTML_SKIP_TAGS.has(name)) {
      if (token.type === 'close') {
        if (skipDepth > 0) skipDepth -= 1
      } else if (!token.selfClosing) {
        skipDepth += 1
      }
      continue
    }
    if (skipDepth > 0) continue
    if (hasBody && name === 'body') {
      if (token.type === 'open') {
        if (!token.selfClosing) bodyDepth += 1
      } else {
        bodyDepth = Math.max(0, bodyDepth - 1)
      }
      continue
    }
    if (hasBody && bodyDepth <= 0) continue

    if (token.type === 'open') {
      const headingMatch = name.match(/^h([1-6])$/)
      if (headingMatch) {
        if (activeHeading > 0) flushHeading()
        else flushBody()
        activeHeading = Number(headingMatch[1])
        addAnchor(token.attrs.id)
        addAnchor(token.attrs.name)
        continue
      }
      if (name === 'br') {
        buffer.push(activeHeading > 0 ? ' ' : '\u0001')
        continue
      }
      if (name === 'img' || name === 'image') { features.images = true; continue }
      if (name === 'table') features.tables = true
      if (name === 'a') features.links = true
      if (name === 'hr') {
        if (activeHeading === 0) flushBody()
        continue
      }
      if (HTML_BLOCK_TAGS.has(name) && activeHeading === 0) flushBody()
      addAnchor(token.attrs.id)
      if (name === 'a') addAnchor(token.attrs.name)
      const epubType = String(token.attrs['epub:type'] || token.attrs.type || '').toLowerCase()
      if (/(?:^|\s)(?:noteref|footnote|endnote|rearnote|note)(?:\s|$)/.test(epubType)) features.notes = true
      continue
    }

    const headingMatch = name.match(/^h([1-6])$/)
    if (headingMatch) {
      if (activeHeading > 0) flushHeading()
      else flushBody()
      continue
    }
    if (HTML_BLOCK_TAGS.has(name) && activeHeading === 0) flushBody()
  }
  if (activeHeading > 0) flushHeading()
  else flushBody()
  return { blocks, anchorMap, features }
}

// ---------------------------------------------------------------------------
// DOCX
// ---------------------------------------------------------------------------

function headingLevelOfStyle(value) {
  const compact = String(value ?? '').trim().replace(/[\s_\-]+/g, '')
  if (!compact) return null
  const match = compact.match(/^(?:heading|标题|h)([1-9])$/i)
  return match ? Number(match[1]) : null
}

function isTitleStyle(value) {
  const compact = String(value ?? '').trim().replace(/[\s_\-]+/g, '').toLowerCase()
  return ['title', '标题', 'booktitle', '书名', '文档标题', 'doctitle'].includes(compact)
}

function parseDocxStyles(xml) {
  const styles = new Map()
  if (!xml) return styles
  const re = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style\s*>/gi
  let match
  while ((match = re.exec(xml))) {
    const attrs = parseAttributes(match[1])
    const id = attrs['w:styleid']
    if (!id) continue
    const inner = match[2]
    const nameMatch = inner.match(/<w:name\b([^>]*?)\/?>/i)
    const name = nameMatch ? (parseAttributes(nameMatch[1])['w:val'] || '') : ''
    const outlineMatch = inner.match(/<w:outlineLvl\b([^>]*?)\/?>/i)
    let outlineLvl = null
    if (outlineMatch) {
      const value = Number(parseAttributes(outlineMatch[1])['w:val'])
      if (Number.isInteger(value)) outlineLvl = value
    }
    const baseMatch = inner.match(/<w:basedOn\b([^>]*?)\/?>/i)
    const basedOn = baseMatch ? (parseAttributes(baseMatch[1])['w:val'] || '') : ''
    styles.set(id, { id, name, outlineLvl, basedOn })
  }
  return styles
}

function classifyDocxStyle(styleId, styles) {
  let level = headingLevelOfStyle(styleId)
  let title = isTitleStyle(styleId)
  let outlineLvl = null
  let current = styleId
  const seen = new Set()
  while (current && !seen.has(current)) {
    seen.add(current)
    const style = styles.get(current)
    if (!style) break
    if (level == null) level = headingLevelOfStyle(style.name)
    if (!title) title = isTitleStyle(style.name)
    if (outlineLvl == null && style.outlineLvl != null) outlineLvl = style.outlineLvl
    current = style.basedOn
  }
  if (level == null && outlineLvl != null && outlineLvl >= 0 && outlineLvl <= 5) level = outlineLvl + 1
  return { level, title }
}

function extractDocxBlocks(xml, styles) {
  if (!/<w:document\b/i.test(xml)) {
    throw new WorkshopError('import-corrupt', 'DOCX 正文文件结构异常：缺少 w:document 根节点。')
  }
  const bodyMatch = xml.match(/<w:body\b[^>]*>([\s\S]*)<\/w:body\s*>/i)
  const body = bodyMatch ? bodyMatch[1] : xml
  const blocks = []
  const features = {
    images: false, tables: false, notes: false, links: false,
    lists: false, fields: false, textBoxes: false, math: false,
  }

  const tableRanges = []
  const tableRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl\s*>/gi
  let tableMatch
  while ((tableMatch = tableRe.exec(body))) tableRanges.push([tableMatch.index, tableMatch.index + tableMatch[0].length])
  if (tableRanges.length) features.tables = true
  if (/<w:drawing\b|<w:pict\b|<w:object\b/i.test(body)) features.images = true
  if (/<w:footnoteReference\b|<w:endnoteReference\b|<w:footnote\b|<w:endnote\b/i.test(body)) features.notes = true
  if (/<w:hyperlink\b/i.test(body)) features.links = true
  if (/<w:instrText\b|<w:fldChar\b/i.test(body)) features.fields = true
  if (/<w:txbxContent\b/i.test(body)) features.textBoxes = true
  if (/<m:oMath\b/i.test(body)) features.math = true

  const paragraphRe = /<w:p\b[^>]*\/>|<w:p\b[^>]*>([\s\S]*?)<\/w:p\s*>/gi
  const textRe = /<w:t(?:\s[^>]*?)?>([\s\S]*?)<\/w:t\s*>|<w:tab\b[^>]*?\/?>|<w:br\b[^>]*?\/?>|<w:cr\b[^>]*?\/?>|<w:noBreakHyphen\b[^>]*?\/?>|<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText\s*>/gi
  let paragraphMatch
  while ((paragraphMatch = paragraphRe.exec(body))) {
    const inner = paragraphMatch[1]
    if (inner == null) continue
    const inTable = tableRanges.some(range => paragraphMatch.index >= range[0] && paragraphMatch.index < range[1])
    let styleId = ''
    let directOutline = null
    const pPrMatch = inner.match(/<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr\s*>/i)
    if (pPrMatch) {
      const pPr = pPrMatch[1]
      const styleMatch = pPr.match(/<w:pStyle\b([^>]*?)\/?>/i)
      if (styleMatch) styleId = parseAttributes(styleMatch[1])['w:val'] || ''
      const outlineMatch = pPr.match(/<w:outlineLvl\b([^>]*?)\/?>/i)
      if (outlineMatch) {
        const value = Number(parseAttributes(outlineMatch[1])['w:val'])
        if (Number.isInteger(value)) directOutline = value
      }
      if (/<w:numPr\b/i.test(pPr)) features.lists = true
    }
    const cls = classifyDocxStyle(styleId, styles)
    let level = cls.level
    if (level == null && directOutline != null && directOutline >= 0 && directOutline <= 5) level = directOutline + 1

    let text = ''
    let textMatch
    textRe.lastIndex = 0
    while ((textMatch = textRe.exec(inner))) {
      if (textMatch[1] !== undefined) text += decodeEntities(textMatch[1])
      else if (/^<w:tab\b/i.test(textMatch[0])) text += '\t'
      else if (/^<w:(?:br|cr)\b/i.test(textMatch[0])) text += '\n'
      else if (/^<w:noBreakHyphen\b/i.test(textMatch[0])) text += '-'
    }
    text = normalizeText(text)
    if (!text.trim()) continue
    blocks.push({
      kind: cls.title ? 'title' : (level != null ? 'heading' : 'body'),
      level: level ?? 0,
      text,
      fromTable: inTable,
    })
  }
  return { blocks, features }
}

function sameLooseText(a, b) {
  return String(a ?? '').replace(/\s+/g, '').toLowerCase() === String(b ?? '').replace(/\s+/g, '').toLowerCase()
}

function docxWarnings(features, notes) {
  const warnings = [STYLE_LOSS_DOCX]
  if (features.images) warnings.push('图片已忽略，未提取图片内容。')
  if (features.tables) warnings.push('表格已线性化为逐段落文字，未保留单元格合并与表格样式。')
  if (features.notes) warnings.push('脚注/尾注引用已忽略，脚注内容未导入。')
  if (features.lists) warnings.push('列表编号与项目符号未保留，仅保留条目文字。')
  if (features.fields) warnings.push('页眉页脚、域代码与自动编号已忽略。')
  if (features.links) warnings.push('超链接仅保留显示文字，链接地址未保留。')
  if (features.textBoxes) warnings.push('文本框/形状中的文字可能未完整提取。')
  if (features.math) warnings.push('公式未保留，仅提取普通段落文字。')
  warnings.push(...notes)
  return [...new Set(warnings)]
}

function parseDocx(buffer) {
  const zip = readZip(buffer)
  if (!zip.has('word/document.xml')) {
    throw new WorkshopError('import-bad-format', 'DOCX 缺少 word/document.xml，可能不是有效的 Word 文档。')
  }
  const notes = []
  const stylesXml = zip.has('word/styles.xml') ? decodeXmlBytes(zip.readBytes('word/styles.xml'), notes) : ''
  const coreXml = zip.has('docProps/core.xml') ? decodeXmlBytes(zip.readBytes('docProps/core.xml'), notes) : ''
  const styles = parseDocxStyles(stylesXml)
  let title = metadataTexts(coreXml, 'title')[0] || ''
  let author = uniqueJoin(metadataTexts(coreXml, 'creator'))
  const documentXml = decodeXmlBytes(zip.readBytes('word/document.xml'), notes)
  const { blocks, features } = extractDocxBlocks(documentXml, styles)
  if (!blocks.length) throw new WorkshopError('import-empty', 'DOCX 中没有可导入的正文。')

  // Title / author paragraphs written by our own export (or present in the
  // document's first page) are kept as metadata instead of becoming a chapter.
  let start = 0
  if (blocks[0].kind === 'title') {
    if (!title) title = blocks[0].text.trim()
    start = 1
  } else if (title && sameLooseText(blocks[0].text, title)) {
    start = 1
  }
  if (start < blocks.length) {
    const firstLine = blocks[start].text.trim()
    const authorMatch = firstLine.match(/^(?:作者|著者|Author|By)\s*[:：]\s*(.+)$/i)
    if (authorMatch && (!author || sameLooseText(authorMatch[1], author))) {
      if (!author) author = authorMatch[1].trim()
      start += 1
    } else if (author && sameLooseText(firstLine, author)) {
      start += 1
    }
  }
  const content = blocks.slice(start)
  if (!content.length) throw new WorkshopError('import-empty', 'DOCX 中没有可导入的正文。')

  let headingIndexes = []
  for (let index = 0; index < content.length; index += 1) {
    if (content[index].kind === 'heading' && content[index].level >= 1 && content[index].level <= 3) headingIndexes.push(index)
  }
  if (!headingIndexes.length) {
    for (let index = 0; index < content.length; index += 1) {
      if (content[index].kind === 'heading' && content[index].level >= 1) headingIndexes.push(index)
    }
  }

  const pieces = content.map(block => normalizeText(block.text))
  const text = normalizeText(pieces.join('\n'))
  const starts = []
  let cursor = 0
  for (const piece of pieces) {
    starts.push(cursor)
    cursor += piece.length + 1
  }
  const rangeEnd = blockIndex => (blockIndex < pieces.length ? starts[blockIndex] : text.length)

  const definitions = []
  const summaryWarnings = []
  if (headingIndexes.length > 0) {
    if (headingIndexes[0] > 0) {
      definitions.push({ title: '序言', heading: false, startBlock: 0, endBlock: headingIndexes[0], level: 1 })
    }
    for (let index = 0; index < headingIndexes.length; index += 1) {
      const startBlock = headingIndexes[index]
      const endBlock = index + 1 < headingIndexes.length ? headingIndexes[index + 1] : content.length
      definitions.push({
        title: content[startBlock].text.trim(),
        heading: true,
        startBlock,
        endBlock,
        level: content[startBlock].level || 1,
      })
    }
  } else {
    summaryWarnings.push('DOCX 中没有识别到标题样式段落，已保留段落文字，将由常见章号规则尝试分章；如分章不准可在“手动分章”中校正。')
  }

  const chapters = definitions.map(definition => ({
    title: definition.title,
    original: {
      start: starts[definition.startBlock],
      end: rangeEnd(definition.endBlock),
      title: definition.title,
      heading: definition.heading,
    },
    volume: null,
  }))
  const toc = definitions.map((definition, index) => ({
    title: definition.title,
    level: Math.max(1, definition.level || 1),
    chapterId: `ch_${pad3(index + 1)}`,
  }))

  return {
    format: 'docx',
    title,
    author,
    text,
    parsed: {
      chapters,
      volumes: [],
      summary: {
        method: headingIndexes.length > 0 ? 'docx-headings' : 'docx-plain',
        headingCount: headingIndexes.length,
        volumeCount: 0,
        needsManualAttention: headingIndexes.length === 0,
        warnings: summaryWarnings,
      },
    },
    toc,
    warnings: docxWarnings(features, notes),
    styleNote: STYLE_NOTE_DOCX,
  }
}

// ---------------------------------------------------------------------------
// EPUB
// ---------------------------------------------------------------------------

const HTML_MEDIA_TYPES = new Set([
  'application/xhtml+xml', 'text/html', 'application/xml', 'text/xml', 'text/xhtml',
])

function decodeXmlBytes(input, notes) {
  const bytes = asBytes(input)
  if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    return new TextDecoder('utf-8').decode(bytes)
  }
  if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes)
  const head = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 2048))).toString('latin1')
  let label = ''
  const xmlDecl = head.match(/<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i)
  if (xmlDecl) label = xmlDecl[1]
  else {
    const meta = head.match(/<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9_\-]+)/i)
    if (meta) label = meta[1]
  }
  label = String(label).trim().toLowerCase()
  if (!label || label === 'utf-8' || label === 'utf8') return new TextDecoder('utf-8').decode(bytes)
  try {
    return new TextDecoder(label).decode(bytes)
  } catch {
    if (Array.isArray(notes)) notes.push(`XML/XHTML 声明的编码 ${label} 不受支持，已按 UTF-8 解码。`)
    return new TextDecoder('utf-8').decode(bytes)
  }
}

function readEntryText(zip, name, notes) {
  return decodeXmlBytes(zip.readBytes(name), notes)
}

function dirPosix(path) {
  const value = String(path ?? '')
  const index = value.lastIndexOf('/')
  return index >= 0 ? value.slice(0, index) : ''
}

function safeDecodeUri(value) {
  try { return decodeURIComponent(value) } catch { return value }
}

function resolveZipPath(baseDir, href) {
  let raw = String(href ?? '').trim()
  if (!raw) return null
  raw = raw.split('#')[0].split('?')[0]
  if (!raw) return null
  raw = raw.replace(/\\/g, '/')
  const decoded = safeDecodeUri(raw)
  const combined = decoded.startsWith('/') ? decoded.slice(1) : (baseDir ? `${baseDir}/${decoded}` : decoded)
  const parts = []
  for (const segment of combined.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      if (!parts.length) return null
      parts.pop()
      continue
    }
    parts.push(segment)
  }
  return parts.length ? parts.join('/') : null
}

function resolveTocHref(baseDir, href) {
  const raw = String(href ?? '').trim()
  const hashIndex = raw.indexOf('#')
  const beforeHash = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw
  const rawFragment = hashIndex >= 0 ? raw.slice(hashIndex + 1) : ''
  let fragment = ''
  try { fragment = decodeURIComponent(rawFragment) } catch { fragment = rawFragment }
  return { path: beforeHash ? resolveZipPath(baseDir, beforeHash) : null, fragment }
}

function parseOpfMetadata(opf) {
  const titles = metadataTexts(opf, 'title')
  const creators = metadataTexts(opf, 'creator')
  return {
    title: titles[0] || '',
    author: uniqueJoin(creators),
  }
}

function parseManifest(opf, opfDir) {
  const items = new Map()
  const manifestMatch = String(opf).match(/<manifest\b[^>]*>([\s\S]*?)<\/manifest\s*>/i)
  if (!manifestMatch) return items
  const re = /<item\b([^>]*?)\/?>/gi
  let match
  while ((match = re.exec(manifestMatch[1]))) {
    const attrs = parseAttributes(match[1])
    if (!attrs.id || !attrs.href) continue
    items.set(attrs.id, {
      id: attrs.id,
      href: attrs.href,
      mediaType: (attrs['media-type'] || '').toLowerCase(),
      properties: (attrs.properties || '').toLowerCase().split(/\s+/).filter(Boolean),
      path: resolveZipPath(opfDir, attrs.href),
    })
  }
  return items
}

function parseSpine(opf) {
  const match = String(opf).match(/<spine\b([^>]*)>([\s\S]*?)<\/spine\s*>/i)
  if (!match) return { items: [], tocId: '' }
  const attrs = parseAttributes(match[1])
  const items = []
  const re = /<itemref\b([^>]*?)\/?>/gi
  let itemMatch
  while ((itemMatch = re.exec(match[2]))) {
    const itemAttrs = parseAttributes(itemMatch[1])
    if (!itemAttrs.idref) continue
    items.push({ idref: itemAttrs.idref, linear: (itemAttrs.linear || 'yes').toLowerCase() !== 'no' })
  }
  return { items, tocId: attrs.toc || '' }
}

function parseGuideTocPaths(opf, opfDir) {
  const paths = new Set()
  const guideMatch = String(opf).match(/<guide\b[^>]*>([\s\S]*?)<\/guide\s*>/i)
  if (!guideMatch) return paths
  const re = /<reference\b([^>]*?)\/?>/gi
  let match
  while ((match = re.exec(guideMatch[1]))) {
    const attrs = parseAttributes(match[1])
    if ((attrs.type || '').toLowerCase() !== 'toc' || !attrs.href) continue
    const path = resolveZipPath(opfDir, attrs.href)
    if (path) paths.add(path)
  }
  return paths
}

function parseNavXhtml(html) {
  const navRe = /<nav\b([^>]*)>([\s\S]*?)<\/nav\s*>/gi
  let chosen = null
  let match
  while ((match = navRe.exec(html))) {
    const attrs = parseAttributes(match[1])
    const type = String(attrs['epub:type'] || attrs.type || '').toLowerCase()
    const isToc = /(?:^|\s)toc(?:\s|$)/.test(type)
    if (!chosen || isToc) chosen = { inner: match[2], isToc }
    if (chosen.isToc) break
  }
  if (!chosen) return []
  const entries = []
  const re = /<(\/?)(ol|ul)\b[^>]*>|<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi
  let depth = 0
  let token
  while ((token = re.exec(chosen.inner))) {
    if (token[2]) {
      if (token[1] === '/') depth = Math.max(0, depth - 1)
      else depth += 1
      continue
    }
    const attrs = parseAttributes(token[3] || '')
    const href = attrs.href
    if (!href) continue
    const title = tidyInlineText(decodeEntities(stripTags(token[4] || '')))
    if (!title) continue
    entries.push({ title, level: Math.max(1, depth), href })
  }
  return entries
}

function parseNcx(xml) {
  const entries = []
  const re = /<(\/?)(navPoint)\b[^>]*>|<navLabel\b[^>]*>([\s\S]*?)<\/navLabel\s*>|<content\b([^>]*?)\/?>/gi
  let depth = 0
  let pendingTitle = ''
  let token
  while ((token = re.exec(xml))) {
    if (token[2]) {
      if (token[1] === '/') depth = Math.max(0, depth - 1)
      else depth += 1
      continue
    }
    if (token[3] !== undefined) {
      const textMatch = token[3].match(/<text\b[^>]*>([\s\S]*?)<\/text\s*>/i)
      pendingTitle = tidyInlineText(decodeEntities(stripTags(textMatch ? textMatch[1] : token[3])))
      continue
    }
    if (token[4] !== undefined) {
      const attrs = parseAttributes(token[4])
      if (attrs.src && pendingTitle) entries.push({ title: pendingTitle, level: Math.max(1, depth), href: attrs.src })
      pendingTitle = ''
    }
  }
  return entries
}

function isTitleOnlyDoc(blocks, title, author) {
  if (!title && !author) return false
  const full = blocks.map(block => block.text).join('\n')
  if (full.replace(/\s+/g, '').length > 320) return false
  let rest = full
  for (const piece of [title, author]) if (piece) rest = rest.split(piece).join('')
  rest = rest.replace(/作者|著者|Author|by/gi, '').replace(/[\s:：·\-—|/\\()（）[\]【】]+/g, '')
  return rest.length === 0
}

function planEpubDocument(doc, countSoFar) {
  const blocks = doc.blocks
  const entries = doc.tocEntries || []
  const titleAtBlock = index => (entries.find(entry => entry.blockIndex === index && entry.title)?.title || '')

  const splitAt = (boundaries, pick) => {
    const specs = []
    if (boundaries[0] > 0) {
      specs.push({ doc, blockStart: 0, blockEnd: boundaries[0], title: '序言', titleSource: 'preamble', heading: false })
    }
    for (let index = 0; index < boundaries.length; index += 1) {
      const start = boundaries[index]
      const end = index + 1 < boundaries.length ? boundaries[index + 1] : blocks.length
      const picked = pick(start)
      const title = picked.title || `第${countSoFar + specs.length + 1}章`
      specs.push({
        doc, blockStart: start, blockEnd: end, title,
        titleSource: picked.title ? (picked.source || 'heading') : 'fallback',
        heading: true,
      })
    }
    return specs
  }

  const anchored = [...new Set(entries.filter(entry => entry.fragment && entry.blockIndex != null).map(entry => entry.blockIndex))]
    .sort((a, b) => a - b)
  if (anchored.length >= 2) {
    return splitAt(anchored, index => {
      const title = titleAtBlock(index)
      return title ? { title, source: 'toc' } : { title: blocks[index]?.text || '', source: 'heading' }
    })
  }

  const headings = blocks
    .map((block, index) => ({ block, index }))
    .filter(item => item.block.kind === 'heading' && item.block.level >= 1 && item.block.level <= 6)
  let eligible = headings.filter(item => item.block.level <= 3)
  if (!eligible.length) eligible = headings
  if (eligible.length) {
    const topLevel = Math.min(...eligible.map(item => item.block.level))
    const top = eligible.filter(item => item.block.level === topLevel)
    if (top.length >= 2 || (top.length === 1 && top[0].index > 0)) {
      return splitAt(top.map(item => item.index), index => {
        const title = titleAtBlock(index)
        return title ? { title, source: 'toc' } : { title: blocks[index]?.text || '', source: 'heading' }
      })
    }
  }

  const tocTitle = (entries.find(entry => entry.blockIndex === 0 && entry.title)
    || entries.find(entry => !entry.fragment && entry.title)
    || entries.find(entry => entry.title))?.title || ''
  const firstHeading = blocks.find(block => block.kind === 'heading' && block.level <= 3)
    || blocks.find(block => block.kind === 'heading')
  const title = tocTitle || firstHeading?.text || `第${countSoFar + 1}章`
  const titleSource = tocTitle ? 'toc' : (firstHeading?.text ? 'heading' : 'fallback')
  return [{ doc, blockStart: 0, blockEnd: blocks.length, title, titleSource, heading: true }]
}

function parseEpub(buffer) {
  const zip = readZip(buffer)
  if (!zip.has('META-INF/container.xml')) {
    throw new WorkshopError('import-bad-format', 'EPUB 缺少 META-INF/container.xml，可能不是有效的 EPUB 文件。')
  }
  const notes = []
  const containerXml = readEntryText(zip, 'META-INF/container.xml', notes)
  const rootfiles = [...containerXml.matchAll(/<rootfile\b([^>]*?)\/?>/gi)].map(match => parseAttributes(match[1]))
  const rootfile = rootfiles.find(attrs => (attrs['media-type'] || '').toLowerCase() === 'application/oebps-package+xml') || rootfiles[0]
  const opfPath = rootfile && rootfile['full-path'] ? resolveZipPath('', rootfile['full-path']) : null
  if (!opfPath || !zip.has(opfPath)) {
    throw new WorkshopError('import-bad-format', 'EPUB 缺少有效的 OPF 包文件，无法读取目录与正文。')
  }
  const opf = readEntryText(zip, opfPath, notes)
  const opfDir = dirPosix(opfPath)
  const meta = parseOpfMetadata(opf)
  const manifest = parseManifest(opf, opfDir)
  const spine = parseSpine(opf)
  if (spine.items.length === 0) {
    throw new WorkshopError('import-bad-format', 'EPUB 的 OPF 中没有 spine 阅读顺序，无法读取正文。')
  }
  const guideToc = parseGuideTocPaths(opf, opfDir)

  let tocRaw = []
  const navItem = [...manifest.values()].find(item => item.properties.includes('nav') && item.path && zip.has(item.path))
  if (navItem) {
    const navHtml = readEntryText(zip, navItem.path, notes)
    const navEntries = parseNavXhtml(navHtml)
    const navDir = dirPosix(navItem.path)
    if (navEntries.length) {
      tocRaw = navEntries.map(entry => ({ ...resolveTocHref(navDir, entry.href), title: entry.title, level: entry.level }))
    }
  }
  if (!tocRaw.length) {
    const ncxItem = (spine.tocId && manifest.get(spine.tocId))
      || [...manifest.values()].find(item => item.mediaType === 'application/x-dtbncx+xml')
      || [...manifest.values()].find(item => /\.ncx$/i.test(item.href))
    if (ncxItem && ncxItem.path && zip.has(ncxItem.path)) {
      const ncxXml = readEntryText(zip, ncxItem.path, notes)
      const ncxEntries = parseNcx(ncxXml)
      const ncxDir = dirPosix(ncxItem.path)
      if (ncxEntries.length) {
        tocRaw = ncxEntries.map(entry => ({ ...resolveTocHref(ncxDir, entry.href), title: entry.title, level: entry.level }))
      }
    }
  }

  const warnings = []
  const features = { images: false, tables: false, notes: false, links: false }
  let skippedEmpty = 0
  let skippedNav = 0
  let skippedTitlePage = 0
  let skippedLinear = 0
  let missingSpine = 0
  let skippedNonHtml = 0
  const docs = []

  for (const reference of spine.items) {
    if (!reference.linear) { skippedLinear += 1; continue }
    const item = manifest.get(reference.idref)
    if (!item) { missingSpine += 1; continue }
    if (item.properties.includes('nav')) { skippedNav += 1; continue }
    if (item.path && guideToc.has(item.path)) { skippedNav += 1; continue }
    const looksHtml = HTML_MEDIA_TYPES.has(item.mediaType) || /\.x?html?$/i.test(item.href || '')
    if (!looksHtml) { skippedNonHtml += 1; continue }
    if (!item.path || !zip.has(item.path)) { missingSpine += 1; continue }
    const html = readEntryText(zip, item.path, notes)
    const extracted = extractHtmlDocument(html)
    for (const key of Object.keys(features)) if (extracted.features[key]) features[key] = true
    if (!extracted.blocks.length) { skippedEmpty += 1; continue }
    if (isTitleOnlyDoc(extracted.blocks, meta.title, meta.author)) { skippedTitlePage += 1; continue }
    docs.push({ path: item.path, blocks: extracted.blocks, anchorMap: extracted.anchorMap, tocEntries: [] })
  }
  if (!docs.length) throw new WorkshopError('import-empty', 'EPUB 中没有可提取的正文。')

  for (const entry of tocRaw) {
    if (!entry.path) continue
    const doc = docs.find(item => item.path === entry.path)
    if (!doc) continue
    entry.doc = doc
    entry.blockIndex = entry.fragment ? (doc.anchorMap.get(entry.fragment) ?? null) : null
    doc.tocEntries.push(entry)
  }

  const specs = []
  for (const doc of docs) specs.push(...planEpubDocument(doc, specs.length))
  const slices = specs.map(spec => spec.doc.blocks.slice(spec.blockStart, spec.blockEnd)
    .map(block => normalizeText(block.text)).join('\n'))
  const text = normalizeText(slices.join('\n'))
  if (!text.trim()) throw new WorkshopError('import-empty', 'EPUB 中没有可提取的正文。')

  const starts = []
  let cursor = 0
  for (const slice of slices) {
    starts.push(cursor)
    cursor += slice.length + 1
  }
  const chapters = specs.map((spec, index) => ({
    title: spec.title,
    original: {
      start: starts[index],
      end: index + 1 < specs.length ? starts[index + 1] : text.length,
      title: spec.title,
      heading: spec.heading,
    },
    volume: null,
  }))

  const chapterMetas = specs.map((spec, index) => ({
    doc: spec.doc,
    blockStart: spec.blockStart,
    blockEnd: spec.blockEnd,
    chapterId: `ch_${pad3(index + 1)}`,
  }))
  let toc
  if (tocRaw.length) {
    toc = tocRaw.map(entry => {
      let chapterId = ''
      if (entry.doc) {
        const candidates = chapterMetas.filter(metaItem => metaItem.doc === entry.doc)
        const hit = entry.blockIndex != null
          ? candidates.find(metaItem => metaItem.blockStart <= entry.blockIndex && entry.blockIndex < metaItem.blockEnd)
          : candidates[0]
        if (hit) chapterId = hit.chapterId
      }
      return { title: entry.title, level: Math.max(1, entry.level || 1), ...(chapterId ? { chapterId } : {}) }
    })
  } else {
    toc = specs.map((spec, index) => ({ title: spec.title, level: 1, chapterId: chapterMetas[index].chapterId }))
  }

  const tocTitleCount = specs.filter(spec => spec.titleSource === 'toc').length
  const headingTitleCount = specs.filter(spec => spec.titleSource === 'heading').length
  const fallbackCount = specs.filter(spec => spec.titleSource === 'fallback').length
  const method = tocTitleCount > 0 ? 'epub-toc' : (headingTitleCount > 0 ? 'epub-headings' : 'epub-spine')

  const splitWarnings = []
  if (fallbackCount > 0) splitWarnings.push('未找到可用目录或章节标题，已按阅读顺序命名为“第N章”；可在手动分章中校正。')
  if (skippedEmpty > 0) splitWarnings.push(`已跳过 ${skippedEmpty} 个没有可提取文字的页面项。`)
  if (skippedLinear > 0) splitWarnings.push(`已跳过 ${skippedLinear} 个 linear="no" 的辅助项（通常为脚注或弹窗页）。`)
  if (missingSpine > 0) splitWarnings.push(`有 ${missingSpine} 个 spine 项缺少清单或文件，已跳过；请检查原书是否完整。`)
  if (skippedNonHtml > 0) splitWarnings.push(`已跳过 ${skippedNonHtml} 个非 XHTML 文本的 spine 项。`)

  warnings.push(STYLE_LOSS_EPUB)
  if (features.images) warnings.push('图片已忽略，未提取图片内容。')
  if (features.tables) warnings.push('表格已线性化为逐段落文字，未保留表格结构与样式。')
  if (features.notes) warnings.push('脚注/尾注引用已忽略，脚注内容可能未导入。')
  if (features.links) warnings.push('超链接仅保留显示文字，链接地址未保留。')
  if (skippedNav > 0) warnings.push('已跳过 EPUB 导航目录页，不导入为正文。')
  if (skippedTitlePage > 0) warnings.push('已跳过只含书名/作者的书名页，不导入为正文。')
  warnings.push(...notes)

  return {
    format: 'epub',
    title: meta.title,
    author: meta.author,
    text,
    parsed: {
      chapters,
      volumes: [],
      summary: {
        method,
        headingCount: chapters.length,
        volumeCount: 0,
        needsManualAttention: fallbackCount > 0 || missingSpine > 0 || skippedNonHtml > 0,
        warnings: [...new Set(splitWarnings)],
      },
    },
    toc,
    warnings: [...new Set(warnings)],
    styleNote: STYLE_NOTE_EPUB,
  }
}

// ---------------------------------------------------------------------------
// Public: format detection and import
// ---------------------------------------------------------------------------

/**
 * Resolve the requested reading format first (case-insensitive, only
 * txt/md/docx/epub), then fall back to the file extension.
 * @returns {'txt'|'md'|'docx'|'epub'|''}
 */
export function readingFormatOf(fileName, requested) {
  const wanted = String(requested ?? '').trim().toLowerCase()
  if (READING_FORMAT_SET.has(wanted)) return wanted
  const name = String(fileName ?? '').trim().toLowerCase()
  if (name.endsWith('.txt')) return 'txt'
  if (name.endsWith('.md') || name.endsWith('.markdown')) return 'md'
  if (name.endsWith('.docx')) return 'docx'
  if (name.endsWith('.epub')) return 'epub'
  return ''
}

/**
 * Parse a DOCX or EPUB buffer into normalized plain text + chapter ranges.
 * TXT/Markdown still go through decodeSourceBuffer. The input buffer is never
 * modified and nothing is written to disk.
 */
export function parseReadingBook(buffer, options = {}) {
  const bytes = asBytes(buffer)
  if (bytes.length === 0) throw new WorkshopError('import-empty', '导入内容为空，无法解析阅读文件。')
  const format = readingFormatOf(options.fileName, options.format)
  try {
    if (format === 'docx') return parseDocx(bytes)
    if (format === 'epub') return parseEpub(bytes)
    throw new WorkshopError('import-bad-format', '阅读格式解析仅支持 DOCX 与 EPUB；TXT/Markdown 请使用 decodeSourceBuffer 解码。')
  } catch (error) {
    if (error instanceof WorkshopError) throw error
    throw new WorkshopError('import-corrupt', `解析 ${format ? format.toUpperCase() : '阅读'} 文件失败，文件可能已损坏。`, {
      cause: error instanceof Error ? error.message : String(error),
    })
  }
}

// ---------------------------------------------------------------------------
// Public: export TXT / MD / DOCX / EPUB
// ---------------------------------------------------------------------------

function stripInvalidXml(value) {
  // XML 1.0 forbids most C0 controls, U+FFFE and U+FFFF.
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
}

function escapeXmlText(value) {
  return stripInvalidXml(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeXmlAttr(value) {
  return escapeXmlText(value).replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function docxParagraph(text, styleId) {
  const pPr = styleId ? `<w:pPr><w:pStyle w:val="${escapeXmlAttr(styleId)}"/></w:pPr>` : ''
  let runs = ''
  const lines = String(text ?? '').split('\n')
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    if (lineIndex > 0) runs += '<w:r><w:br/></w:r>'
    const parts = lines[lineIndex].split('\t')
    for (let partIndex = 0; partIndex < parts.length; partIndex += 1) {
      if (partIndex > 0) runs += '<w:r><w:tab/></w:r>'
      const part = parts[partIndex]
      if (!part) continue
      const preserve = /^\s|\s$/.test(part) ? ' xml:space="preserve"' : ''
      runs += `<w:r><w:t${preserve}>${escapeXmlText(part)}</w:t></w:r>`
    }
  }
  return `<w:p>${pPr}${runs}</w:p>`
}

function buildDocxBuffer(title, author, chapters) {
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const paragraphs = [docxParagraph(title, 'Title')]
  if (author) paragraphs.push(docxParagraph(`作者：${author}`, 'Author'))
  for (const chapter of chapters) {
    paragraphs.push(docxParagraph(chapter.title, 'Heading1'))
    for (const line of chapter.text.split('\n')) {
      if (!line.trim()) continue
      paragraphs.push(docxParagraph(line, null))
    }
  }
  const documentXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<w:body>',
    ...paragraphs,
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>',
    '</w:body>',
    '</w:document>',
    '',
  ].join('\n')

  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '</Types>',
    '',
  ].join('\n')

  const rootRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
    '</Relationships>',
    '',
  ].join('\n')

  const documentRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '</Relationships>',
    '',
  ].join('\n')

  const styleBlock = (id, name, extraPPr, extraRPr) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr>${extraPPr}</w:pPr><w:rPr>${extraRPr}</w:rPr></w:style>`
  const stylesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="24"/><w:lang w:val="zh-CN" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>',
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>',
    styleBlock('Title', 'Title', '<w:jc w:val="center"/><w:spacing w:before="240" w:after="240"/>', '<w:b/><w:sz w:val="44"/>'),
    styleBlock('Author', 'Author', '<w:jc w:val="center"/><w:spacing w:after="240"/>', '<w:sz w:val="24"/>'),
    styleBlock('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="360" w:after="240"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="32"/>'),
    styleBlock('Heading2', 'heading 2', '<w:keepNext/><w:spacing w:before="240" w:after="160"/><w:outlineLvl w:val="1"/>', '<w:b/><w:sz w:val="28"/>'),
    styleBlock('Heading3', 'heading 3', '<w:keepNext/><w:spacing w:before="200" w:after="120"/><w:outlineLvl w:val="2"/>', '<w:b/><w:sz w:val="26"/>'),
    '</w:styles>',
    '',
  ].join('\n')

  const coreParts = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    `<dc:title>${escapeXmlText(title)}</dc:title>`,
  ]
  if (author) coreParts.push(`<dc:creator>${escapeXmlText(author)}</dc:creator>`)
  coreParts.push(
    `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>`,
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>`,
    '</cp:coreProperties>',
    '',
  )

  return createZip([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(documentXml, 'utf8') },
    { name: 'word/styles.xml', data: Buffer.from(stylesXml, 'utf8') },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(documentRels, 'utf8') },
    { name: 'docProps/core.xml', data: Buffer.from(coreParts.join('\n'), 'utf8') },
  ])
}

function buildChapterXhtml(title, text, language, index) {
  const paragraphs = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    paragraphs.push(`        <p>${escapeXmlText(line)}</p>`)
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE html>',
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXmlAttr(language)}" lang="${escapeXmlAttr(language)}">`,
    '  <head>',
    '    <meta charset="utf-8" />',
    `<title>${escapeXmlText(title)}</title>`,
    '    <link rel="stylesheet" type="text/css" href="../css/style.css" />',
    '  </head>',
    '  <body>',
    `    <section epub:type="chapter" id="chapter-${pad3(index + 1)}">`,
    `      <h1>${escapeXmlText(title)}</h1>`,
    ...paragraphs,
    '    </section>',
    '  </body>',
    '</html>',
    '',
  ].join('\n')
}

function buildEpubBuffer(title, author, chapters, language) {
  const identifier = `urn:uuid:${randomUUID()}`
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const chapterFiles = chapters.map((chapter, index) => ({
    id: `ch${pad3(index + 1)}`,
    href: `text/chapter-${pad3(index + 1)}.xhtml`,
    title: chapter.title,
    text: chapter.text,
  }))

  const containerXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
    '  <rootfiles>',
    '    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>',
    '  </rootfiles>',
    '</container>',
    '',
  ].join('\n')

  const manifestLines = [
    '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '    <item id="css" href="css/style.css" media-type="text/css"/>',
    ...chapterFiles.map(file => `    <item id="${file.id}" href="${file.href}" media-type="application/xhtml+xml"/>`),
  ]
  const spineLines = chapterFiles.map(file => `    <itemref idref="${file.id}"/>`)
  const opfLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="${escapeXmlAttr(language)}">`,
    '  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
    `    <dc:identifier id="pub-id">${escapeXmlText(identifier)}</dc:identifier>`,
    `    <dc:title>${escapeXmlText(title)}</dc:title>`,
  ]
  if (author) opfLines.push(`    <dc:creator>${escapeXmlText(author)}</dc:creator>`)
  opfLines.push(
    `    <dc:language>${escapeXmlText(language)}</dc:language>`,
    `    <meta property="dcterms:modified">${modified}</meta>`,
    '  </metadata>',
    '  <manifest>',
    ...manifestLines,
    '  </manifest>',
    '  <spine toc="ncx">',
    ...spineLines,
    '  </spine>',
    '</package>',
    '',
  )

  const navList = chapterFiles.map(file => `        <li><a href="${file.href}">${escapeXmlText(file.title)}</a></li>`).join('\n')
  const navXhtml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE html>',
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXmlAttr(language)}" lang="${escapeXmlAttr(language)}">`,
    '  <head>',
    '    <meta charset="utf-8" />',
    '    <title>目录</title>',
    '  </head>',
    '  <body>',
    '    <nav epub:type="toc" id="toc">',
    '      <h1>目录</h1>',
    '      <ol>',
    navList,
    '      </ol>',
    '    </nav>',
    '  </body>',
    '</html>',
    '',
  ].join('\n')

  const navPoints = chapterFiles.map((file, index) => [
    `    <navPoint id="navPoint-${index + 1}" playOrder="${index + 1}">`,
    `      <navLabel><text>${escapeXmlText(file.title)}</text></navLabel>`,
    `      <content src="${file.href}"/>`,
    '    </navPoint>',
  ].join('\n')).join('\n')
  const ncxLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${escapeXmlAttr(language)}">`,
    '  <head>',
    `    <meta name="dtb:uid" content="${escapeXmlAttr(identifier)}"/>`,
    '    <meta name="dtb:depth" content="1"/>',
    '    <meta name="dtb:totalPageCount" content="0"/>',
    '    <meta name="dtb:maxPageNumber" content="0"/>',
    '  </head>',
    `  <docTitle><text>${escapeXmlText(title)}</text></docTitle>`,
  ]
  if (author) ncxLines.push(`  <docAuthor><text>${escapeXmlText(author)}</text></docAuthor>`)
  ncxLines.push('  <navMap>', navPoints, '  </navMap>', '</ncx>', '')

  const css = [
    'body { margin: 1em; line-height: 1.8; }',
    'h1 { font-size: 1.5em; margin: 1.2em 0 1em; }',
    'p { margin: 0.45em 0; text-indent: 0; white-space: pre-wrap; }',
    '',
  ].join('\n')

  const zipEntries = [
    { name: 'mimetype', data: Buffer.from('application/epub+zip', 'ascii'), method: 'stored' },
    { name: 'META-INF/container.xml', data: Buffer.from(containerXml, 'utf8') },
    { name: 'OEBPS/content.opf', data: Buffer.from(opfLines.join('\n'), 'utf8') },
    { name: 'OEBPS/nav.xhtml', data: Buffer.from(navXhtml, 'utf8') },
    { name: 'OEBPS/toc.ncx', data: Buffer.from(ncxLines.join('\n'), 'utf8') },
    { name: 'OEBPS/css/style.css', data: Buffer.from(css, 'utf8') },
    ...chapterFiles.map((file, index) => ({
      name: `OEBPS/${file.href}`,
      data: Buffer.from(buildChapterXhtml(file.title, file.text, language, index), 'utf8'),
    })),
  ]
  return createZip(zipEntries)
}

/**
 * Render reading copy as TXT, Markdown, DOCX or EPUB.
 * TXT/MD byte-for-byte match the legacy versioning exportWork layout.
 */
export function buildReadingExport(input = {}) {
  const format = String(input.format ?? '').trim().toLowerCase()
  if (!READING_FORMAT_SET.has(format)) {
    throw new WorkshopError('export-bad-format', `不支持的导出格式：${input.format ?? ''}。可用：txt / md / docx / epub。`)
  }
  const scope = input.scope === 'original' ? 'original' : 'selected'
  const scopeLabel = scope === 'original' ? '原文' : '当前稿'
  const rawTitle = input.title == null ? '' : String(input.title)
  const rawAuthor = input.author == null ? '' : String(input.author)

  const list = []
  for (const chapter of Array.isArray(input.chapters) ? input.chapters : []) {
    const body = String(chapter?.text ?? '').trim()
    if (!body) continue
    list.push({
      chapterId: chapter?.chapterId,
      title: chapter?.title == null ? '' : String(chapter.title),
      text: body,
    })
  }
  if (!list.length) {
    throw new WorkshopError('export-empty', scope === 'original' ? '没有可导出的原文。' : '还没有可导出的正文。')
  }

  if (format === 'txt' || format === 'md') {
    const parts = list.map(chapter => (format === 'md' ? `## ${chapter.title}\n\n${chapter.text}` : `${chapter.title}\n\n${chapter.text}`))
    const titleLine = format === 'md' ? `# ${rawTitle}` : rawTitle
    const header = `${titleLine}${rawAuthor ? `\n作者：${rawAuthor}` : ''}\n\n`
    const text = `${header}${parts.join('\n\n')}\n`
    const styleNote = format === 'md'
      ? `Markdown 阅读稿导出的是${scopeLabel}的纯文字，仅保留书名、作者、章节标题与段落，不包含字体、字号、行内强调、图片、脚注等样式。`
      : `TXT 阅读稿导出的是${scopeLabel}的纯文字，仅保留书名、作者、章节标题与段落，不包含字体、字号、行内强调、图片、脚注等样式。`
    return {
      format,
      buffer: Buffer.from(text, 'utf8'),
      text,
      mime: format === 'md' ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8',
      extension: format,
      warnings: [],
      styleNote,
    }
  }

  const title = rawTitle.replace(/\s+/g, ' ').trim() || '未命名作品'
  const author = rawAuthor.replace(/\s+/g, ' ').trim()
  const chapters = list.map(chapter => ({
    chapterId: chapter.chapterId,
    title: chapter.title.replace(/\s+/g, ' ').trim() || '未命名章节',
    text: chapter.text,
  }))

  if (format === 'docx') {
    const buffer = buildDocxBuffer(title, author, chapters)
    return {
      format,
      buffer,
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx',
      warnings: [`DOCX 阅读稿导出的是${scopeLabel}的文字，仅保留书名、作者、章节标题与段落文字，不保留原字体、字号、颜色、行内强调、图片、脚注、批注和复杂排版。`],
      styleNote: `DOCX 阅读稿仅保留书名、作者、章节标题与段落文字，导出自${scopeLabel}；原字体、字号、行内强调、图片、脚注和表格样式不保留。`,
    }
  }

  const language = String(input.language ?? '').trim().replace(/[^A-Za-z0-9_-]/g, '') || 'zh-CN'
  const buffer = buildEpubBuffer(title, author, chapters, language)
  return {
    format,
    buffer,
    mime: 'application/epub+zip',
    extension: 'epub',
    warnings: [`EPUB 阅读稿导出的是${scopeLabel}的文字，仅保留书名、作者、章节标题与段落文字，不保留原字体、字号、行内强调、图片、脚注和复杂表格版式。`],
    styleNote: `EPUB 阅读稿仅保留书名、作者、章节标题与段落文字，导出自${scopeLabel}；原字体、字号、行内强调、图片、脚注和复杂表格样式不保留。`,
  }
}
