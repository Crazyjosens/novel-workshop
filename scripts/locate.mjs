import { querySources, usage } from './query-sources.mjs'
import ts from 'typescript'
import { buildClient, createLocationMapper } from './build-client.mjs'
import { groupByFile, parse } from './source-map.mjs'

const args = process.argv.slice(2)
if (args.includes('--help')) { console.log('npm run locate -- selectChapter viewRef |', usage); process.exit(0) }
let remaining
try { remaining = querySources(args) } catch (error) { console.error(error.message); process.exit(1) }
if (!args.length || remaining.length) locateClient(remaining)

function locateClient(remaining) {
  const names = new Map(remaining.map(name => [name, { defs: [], lines: new Map() }]))
  if (!names.size) throw Error('用法 npm run locate -- selectChapter viewRef')
  // Parse the manifest-ordered full source in memory; never index client.js or the local map file.
  const { code, map } = buildClient()
  const locate = createLocationMapper(map, code)
  const { file, line } = parse('client.js', code, locate)

  function visit(node) {
    if (ts.isIdentifier(node) && names.has(node.text)) {
      const entry = names.get(node.text)
      const parent = node.parent
      const start = locate(line(node.getStart(file)))
      if (parent.name === node && (ts.isFunctionDeclaration(parent) || ts.isVariableDeclaration(parent)
          || ts.isMethodDeclaration(parent) || ts.isClassDeclaration(parent) || ts.isBindingElement(parent))) {
        const end = locate(line(parent.end))
        entry.defs.push({ file: start.file, start: start.line, endFile: end.file, end: end.line })
      } else {
        entry.lines.set(start.file + ':' + start.line, { file: start.file, line: start.line })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)

  function formatDefs(defs) {
    return groupByFile(defs).map(group => group.file + ':' + group.items.map(def =>
      def.endFile === def.file ? def.start + '-' + def.end : def.start + '-' + def.endFile + ':' + def.end
    ).join(', ')).join('; ')
  }

  for (const [name, { defs, lines }] of names) {
    console.log(name, '定义', formatDefs(defs) || '?', '同名行', lines.size)
    for (const group of groupByFile([...lines.values()])) {
      console.log('  ' + group.file + ':' + group.items.map(item => item.line).join(','))
    }
    if (!defs.length && !lines.size) process.exitCode = 1
  }
}
