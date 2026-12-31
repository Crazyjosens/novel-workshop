import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildClient, checkClient, mapGeneratedLocation, sha256, writeClient } from './build-client.mjs'

const root = mkdtempSync(join(tmpdir(), 'nw-client-build-'))
function fixture(name, files, manifest) {
  const dir = join(root, name)
  mkdirSync(join(dir, 'client-src'), { recursive: true })
  const entry = manifest ?? { version: 1, sources: Object.keys(files) }
  writeFileSync(join(dir, 'client-src', 'manifest.json'), JSON.stringify(entry, null, 2) + '\n', 'utf8')
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, 'client-src', file), text, 'utf8')
  return dir
}

try {
  const files = {
    'entry.js': 'const head = 1\n\n',
    'styles.js': '// 中文\nconst style = "纸色"\n',
    'tail.js': 'console.log(head, style)\n',
  }
  const expected = Object.values(files).join('')
  const dir = fixture('basic', files)
  const first = buildClient(dir)
  const second = buildClient(dir)
  assert.deepEqual(second, first, '连续构建应完全确定')
  assert.equal(first.code, expected)
  assert.equal(first.map.version, 1)
  assert.equal(first.map.digest, sha256(expected))
  assert.deepEqual(first.map.ranges, [
    { source: 'client-src/entry.js', generatedStart: 1, generatedEnd: 2, sourceStart: 1 },
    { source: 'client-src/styles.js', generatedStart: 3, generatedEnd: 4, sourceStart: 1 },
    { source: 'client-src/tail.js', generatedStart: 5, generatedEnd: 5, sourceStart: 1 },
  ])
  assert.equal(mapGeneratedLocation(first.map, first.code, 1, 7), 'client-src/entry.js:1:7')
  assert.equal(mapGeneratedLocation(first.map, first.code, 2, 1), 'client-src/entry.js:2:1')
  assert.equal(mapGeneratedLocation(first.map, first.code, 3, 1), 'client-src/styles.js:1:1')
  assert.equal(mapGeneratedLocation(first.map, first.code, 4, 9), 'client-src/styles.js:2:9')
  assert.equal(mapGeneratedLocation(first.map, first.code, 5, 3), 'client-src/tail.js:1:3')
  for (const [line, column] of [[0, 1], [6, 1], [99, 1], [5, 0]]) {
    assert.throws(() => mapGeneratedLocation(first.map, first.code, line, column), /越界/)
  }
  assert.throws(() => mapGeneratedLocation(first.map, first.code + '// changed\n', 5, 1), /过期|build:client/)

  const written = writeClient(dir)
  assert.equal(written.code, expected)
  const artifact = readFileSync(join(dir, 'client.js'))
  const mapBytes = readFileSync(join(dir, '.nw-dev', 'client-line-map.json'))
  assert.equal(artifact.equals(Buffer.from(expected, 'utf8')), true)
  assert.equal(artifact.includes(13), false)
  assert.equal(artifact.at(-1), 10)
  assert.deepEqual(JSON.parse(mapBytes.toString('utf8')), first.map)
  writeClient(dir)
  assert.equal(readFileSync(join(dir, 'client.js')).equals(artifact), true, '重复构建应写出相同产物')
  assert.equal(readFileSync(join(dir, '.nw-dev', 'client-line-map.json')).equals(mapBytes), true, '重复构建应写出相同映射')

  rmSync(join(dir, '.nw-dev'), { recursive: true, force: true })
  assert.equal(checkClient(dir).ok, true, '没有本地映射也应能检查产物')
  const staleText = expected.replace('head = 1', 'head = 2')
  writeFileSync(join(dir, 'client.js'), staleText, 'utf8')
  const stale = checkClient(dir)
  assert.equal(stale.ok, false)
  assert.match(stale.message, /不一致|build:client/)
  assert.equal(readFileSync(join(dir, 'client.js'), 'utf8'), staleText, '检查失败不得覆盖工作树产物')
  writeFileSync(join(dir, 'client.js'), expected.replace(/\n/g, '\r\n'), 'utf8')
  assert.equal(checkClient(dir).ok, false, '构建产物应保持 LF')
  rmSync(join(dir, 'client.js'))
  assert.match(checkClient(dir).message, /缺少 client.js/)

  const crlf = fixture('crlf', {
    'entry.js': '第一行\r\n\r\n',
    'tail.js': '最后一行\r\n',
  })
  const crlfResult = buildClient(crlf)
  assert.equal(crlfResult.code, '第一行\n\n最后一行\n')
  assert.equal(crlfResult.code.includes('\r'), false)
  assert.deepEqual(crlfResult.map.ranges, [
    { source: 'client-src/entry.js', generatedStart: 1, generatedEnd: 2, sourceStart: 1 },
    { source: 'client-src/tail.js', generatedStart: 3, generatedEnd: 3, sourceStart: 1 },
  ])
  assert.equal(mapGeneratedLocation(crlfResult.map, crlfResult.code, 2, 1), 'client-src/entry.js:2:1')
  assert.equal(mapGeneratedLocation(crlfResult.map, crlfResult.code, 3, 4), 'client-src/tail.js:1:4')

  const noFinalNewline = fixture('no-final-newline', { 'entry.js': 'const value = 1' })
  assert.throws(() => buildClient(noFinalNewline), /末尾换行|完整行/)
  const duplicate = fixture('duplicate', { 'entry.js': 'const value = 1\n' },
    { version: 1, sources: ['entry.js', 'entry.js'] })
  assert.throws(() => buildClient(duplicate), /重复/)
  const missing = fixture('missing', { 'entry.js': 'const value = 1\n' },
    { version: 1, sources: ['entry.js', 'tail.js'] })
  assert.throws(() => buildClient(missing), /缺少客户端片段/)
  const omitted = fixture('omitted', { 'entry.js': 'const value = 1\n', 'tail.js': 'const tail = 2\n' },
    { version: 1, sources: ['entry.js'] })
  assert.throws(() => buildClient(omitted), /遗漏/)

  console.log('通过。覆盖客户端清单缺片、重复、遗漏、中文与空行、CRLF 输入归一化、末尾换行、确定性、首末与相邻映射、越界、过期摘要及无映射检查。')
} finally {
  rmSync(root, { recursive: true, force: true })
}
