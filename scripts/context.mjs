import { querySources, usage } from './query-sources.mjs'
import { readFileSync } from 'node:fs'
import { buildClient, createLocationMapper } from './build-client.mjs'
import { inspect, ranges, testIndex, groupByFile } from './source-map.mjs'

const input = process.argv.slice(2)
const read = name => readFileSync(new URL('../'+name, import.meta.url),'utf8')

function show(label, items, token) {
  if (!items.length) return
  console.log('  ' + label + ' ' + items.length)
  for (const group of groupByFile(items)) {
    console.log('    ' + group.file + ':' + group.items.map(token).join(', '))
  }
}

function formatRange(def) {
  return def.endFile === def.file ? def.file + ':' + def.start + '-' + def.end
    : def.file + ':' + def.start + '-' + def.endFile + ':' + def.end
}

function sourceSegments(merged, map) {
  const segments = []
  for (const range of merged) {
    for (const part of map.ranges) {
      const start = Math.max(range.start, part.generatedStart)
      const end = Math.min(range.end, part.generatedEnd)
      if (start > end) continue
      segments.push({
        file: part.source,
        start: part.sourceStart + start - part.generatedStart,
        end: part.sourceStart + end - part.generatedStart,
      })
    }
  }
  return segments
}

function main() {
  if (!input.length || input.includes('--help')) {
    console.log('npm run context -- selectChapter [名称@行号 ...] [--body] [--test b10-01[:406]]')
    console.log(usage)
    return
  }
  const args = querySources(input, true)
  const tests = [], names = []
  let body = false
  for (let i=0; i<args.length; i++) {
    if (args[i] === '--body') body = true
    else if (args[i] === '--test') {
      const match = /^([\w-]+)(?::([1-9]\d*))?$/.exec(args[++i] ?? '')
      if (!match) throw Error('--test 后接测试短名，可加 :行号')
      tests.push([match[1], Number(match[2]) || undefined])
    } else if (/^[\p{L}_$][\p{L}\d_$]*(?:@(?:[\w./-]+:)?[1-9]\d*)?$/u.test(args[i])) names.push(args[i])
    else throw Error('无法识别参数 '+args[i])
  }
  if (body && !names.length) throw Error('--body 需要指定源码符号')
  if (names.length) {
    const { code, map } = buildClient()
    const locate = createLocationMapper(map, code)
    const defs = inspect(code, names, locate)
    if (!body) for (const d of defs) {
      console.log(formatRange(d), d.signature)
      show('调用处',d.refs.filter(r=>r.call),r=>r.line+'('+r.owner+')')
      show('其他引用',d.refs.filter(r=>!r.call),r=>r.line+'('+r.owner+')')
      show('调用定义',d.calls,r=>r.line+'('+r.name+')')
      show('RPC',d.rpc,r=>r.line+'('+r.name+')')
      show('引用状态',d.state,r=>r.line+'('+r.name+')')
      show('条件及异常行',d.guards,r=>r.line)
    }
    if (body) {
      const sources = new Map()
      for (const segment of sourceSegments(ranges(defs), map)) {
        let lines = sources.get(segment.file)
        if (!lines) {
          lines = read(segment.file).split(/\r?\n/)
          sources.set(segment.file, lines)
        }
        console.log('--- ' + segment.file + ':' + segment.start + '-' + segment.end + ' ---')
        for (let i=segment.start;i<=segment.end;i++) console.log(i+' '+lines[i-1])
      }
    }
  }
  for (const [name,at] of tests) {
    const file = 'test/'+name+'.test.mjs'
    for (const c of testIndex(file,read(file),at)) {
      console.log(name+':'+c.start+'-'+c.end, c.title, '('+c.assertions.length+' 处断言)')
      if (at) for (const a of c.assertions) console.log(a.line+' '+a.text)
    }
  }
}
try { main() } catch (error) { console.error(error.message); process.exitCode=1 }
