import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const CLIENT_ROOT = fileURLToPath(new URL('../', import.meta.url))
const SOURCE_DIR = 'client-src'
const ARTIFACT = 'client.js'
const MAP_PATH = '.nw-dev/client-line-map.json'

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function normalizeClientText(text) {
  return text.replace(/\r\n?/g, '\n')
}

function readUtf8(path, label) {
  if (!existsSync(path) || !statSync(path).isFile()) throw new Error(`${label}不存在: ${path}`)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path))
  if (text.charCodeAt(0) === 0xFEFF) throw new Error(`${label}不应包含 UTF-8 BOM: ${path}`)
  return text
}

function loadManifest(root) {
  const path = join(root, SOURCE_DIR, 'manifest.json')
  let manifest
  try {
    manifest = JSON.parse(readUtf8(path, '客户端构建清单'))
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`客户端构建清单不是有效 JSON: ${path}`)
    throw error
  }
  if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.sources) || !manifest.sources.length) {
    throw new Error('客户端构建清单格式无效，需要 version: 1 与非空 sources')
  }
  const seen = new Set()
  for (const name of manifest.sources) {
    if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]*\.js$/.test(name)) {
      throw new Error(`客户端构建清单片段名无效: ${String(name)}`)
    }
    if (seen.has(name)) throw new Error(`客户端构建清单重复片段: ${name}`)
    seen.add(name)
  }
  const dir = join(root, SOURCE_DIR)
  const present = readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.js'))
    .map(entry => entry.name)
    .sort()
  const omitted = present.filter(name => !seen.has(name))
  if (omitted.length) throw new Error(`客户端构建清单遗漏片段: ${omitted.join(', ')}`)
  return manifest.sources
}

export function buildClient(root = CLIENT_ROOT) {
  const sources = loadManifest(root)
  const chunks = []
  const ranges = []
  let generatedStart = 1
  for (const name of sources) {
    const relative = `${SOURCE_DIR}/${name}`
    const path = join(root, SOURCE_DIR, name)
    if (!existsSync(path) || !statSync(path).isFile()) throw new Error(`缺少客户端片段: ${relative}`)
    const text = normalizeClientText(readUtf8(path, `客户端片段 ${relative} `))
    if (!text.endsWith('\n')) throw new Error(`客户端片段必须以完整行结束（缺少末尾换行）: ${relative}`)
    const lineCount = text.split('\n').length - 1
    const generatedEnd = generatedStart + lineCount - 1
    ranges.push({ source: relative, generatedStart, generatedEnd, sourceStart: 1 })
    chunks.push(text)
    generatedStart = generatedEnd + 1
  }
  const code = chunks.join('')
  return { code, map: { version: 1, digest: sha256(code), ranges } }
}

export function writeClient(root = CLIENT_ROOT) {
  const result = buildClient(root)
  const map = join(root, MAP_PATH)
  mkdirSync(dirname(map), { recursive: true })
  writeFileSync(join(root, ARTIFACT), result.code, 'utf8')
  writeFileSync(map, JSON.stringify(result.map, null, 2) + '\n', 'utf8')
  return result
}

export function checkClient(root = CLIENT_ROOT) {
  const expected = buildClient(root)
  const artifact = join(root, ARTIFACT)
  if (!existsSync(artifact) || !statSync(artifact).isFile()) {
    return { ok: false, message: '缺少 client.js，请运行 npm run build:client', map: expected.map }
  }
  const actual = readFileSync(artifact)
  const ok = actual.equals(Buffer.from(expected.code, 'utf8'))
  return {
    ok,
    message: ok ? 'client.js 与 client-src 一致' : 'client.js 与 client-src 不一致，请运行 npm run build:client',
    map: expected.map,
    actualDigest: sha256(actual),
  }
}

export function createLocationMapper(map, artifact) {
  if (!map || map.version !== 1 || !Array.isArray(map.ranges) || typeof map.digest !== 'string') {
    throw new Error('行号映射格式无效，请运行 npm run build:client')
  }
  if (typeof artifact !== 'string' || map.digest !== sha256(artifact)) {
    throw new Error('行号映射已过期，请运行 npm run build:client')
  }
  const maxLine = artifact.endsWith('\n') ? artifact.split('\n').length - 1 : artifact.split('\n').length
  return (line, column = 1) => {
    if (!Number.isInteger(line) || !Number.isInteger(column) || line < 1 || column < 1) {
      throw new Error(`源码位置越界: ${line}:${column}`)
    }
    if (line > maxLine) throw new Error(`源码行号越界: ${line}（共 ${maxLine} 行）`)
    const range = map.ranges.find(item => line >= item.generatedStart && line <= item.generatedEnd)
    if (!range) throw new Error(`源码行号越界或不在映射区间: ${line}`)
    return { file: range.source, line: range.sourceStart + line - range.generatedStart, column }
  }
}

export function mapGeneratedLocation(map, artifact, line, column = 1) {
  const location = createLocationMapper(map, artifact)(line, column)
  return `${location.file}:${location.line}:${location.column}`
}

const invoked = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : ''
if (invoked === import.meta.url) {
  try {
    const { code, map } = writeClient()
    const lineCount = code.split('\n').length - 1
    console.log(`已生成 client.js：${lineCount} 行，${map.ranges.length} 个片段，sha256 ${map.digest}`)
    console.log(`已写入 ${MAP_PATH}`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
