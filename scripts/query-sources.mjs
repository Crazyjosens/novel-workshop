import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { buildClient, createLocationMapper } from './build-client.mjs'
import { inspect, parse, walk, ranges } from './source-map.mjs'

export const usage = 'src/review.js:符号[@行号] | rpc:listWorks | tool:nw_read [--body] | --outline 文件'

// Index static registrations only. Never import plugin modules or run their factories.
export function endpoints({ file, line }) {
  const entries = new Map(), schemas = new Map()
  function add(key, node, end = node) {
    const items = entries.get(key) ?? []
    items.push({ start: line(node.getStart()), end: line(end.end) })
    entries.set(key, items)
  }
  walk(file, node => {
    // Compatibility probes can return before the main switch and readiness check.
    if (ts.isIfStatement(node) && ts.isBinaryExpression(node.expression)) {
      const { left, operatorToken, right } = node.expression
      if (ts.isIdentifier(left) && left.text === 'endpoint'
          && operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken && ts.isStringLiteralLike(right))
        add('rpc:' + right.text, node, node.thenStatement)
    }
    if (ts.isCaseBlock(node) && node.parent.expression.getText() === 'endpoint') {
      let handler
      for (const clause of [...node.clauses].reverse()) {
        if (clause.statements.length) handler = clause
        if (ts.isCaseClause(clause) && ts.isStringLiteralLike(clause.expression))
          add('rpc:' + clause.expression.text, clause, handler)
      }
    }
    if (!ts.isObjectLiteralExpression(node)) return
    for (const prop of node.properties) {
      if (ts.isPropertyAssignment(prop) && prop.name.getText() === 'name'
          && ts.isStringLiteralLike(prop.initializer) && prop.initializer.text.startsWith('nw_')) {
        const key = 'tool:' + prop.initializer.text
        if (ts.isVariableDeclaration(node.parent)) schemas.set(node.parent.name.getText(), key)
        add(key, node)
      }
      if (ts.isSpreadAssignment(prop)) {
        const key = schemas.get(prop.expression.getText())
        if (key) add(key, node)
      }
    }
  })
  return entries
}

function showLinks(label, links, field) {
  const groups = new Map()
  for (const link of links) {
    const key = link[field]
    if (!groups.has(key)) groups.set(key, new Set())
    groups.get(key).add(link.line)
  }
  for (const [name, lines] of groups) console.log('  '+label, name, [...lines].join(','))
}

function outline(parsed, locate, path) {
  const rows = []
  walk(parsed.file, node => {
    if (!(ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isMethodDeclaration(node)
        || (ts.isVariableDeclaration(node) && node.initializer && ts.isFunctionLike(node.initializer)))) return
    if (!node.name) return
    const start = locate(parsed.line(node.getStart()))
    if (start.file !== path) return
    const end = locate(parsed.line(node.end))
    rows.push([start.line, end.file === path ? end.line : end.file + ':' + end.line, node.name.getText()])
  })
  if (path.startsWith('src/')) for (const [key, items] of endpoints(parsed)) {
    for (const item of items) rows.push([item.start, item.end, key])
  }
  console.log(path)
  for (const [start, end, name] of rows.sort((a,b) => a[0]-b[0])) console.log(start+'-'+end, name)
}

// Consume only file/endpoint queries. Leave legacy client and test arguments intact.
export function querySources(args, detailed = false) {
  const rest = [], groups = new Map()
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    const match = /^(src\/[\w/-]+\.js):([\p{L}_$][\p{L}\d_$]*(?:@[1-9]\d*)?)$/u.exec(arg)
    let path, selector
    if (match) [, path, selector] = match
    else if (arg === '--outline') path = args[++i]
    else if (/^rpc:\w+$/.test(arg)) path = 'src/rpc.js'
    else if (/^tool:nw_\w+$/.test(arg)) path = 'src/tools.js'
    else { rest.push(arg); continue }
    if (!/^(?:src\/(?:[\w-]+\/)*|client-src\/)[\w-]+\.js$/.test(path)) throw Error('无效源码路径 '+path)
    const group = groups.get(path) ?? { names: [], keys: [] }
    if (selector) group.names.push(selector)
    else if (arg === '--outline') group.outline = true
    else group.keys.push(arg)
    groups.set(path, group)
  }
  const body = args.includes('--body')
  for (const [path, group] of groups) {
    if (path.startsWith('client-src/')) {
      const { code, map } = buildClient()
      if (!map.ranges.some(r => r.source === path)) throw Error('清单中没有 '+path)
      const locate = createLocationMapper(map, code)
      outline(parse('client.js', code, locate), locate, path)
      continue
    }
    const code = readFileSync(new URL('../'+path, import.meta.url), 'utf8')
    const locate = line => ({ file: path, line })
    const parsed = parse('client.js', code, locate)
    if (group.outline) outline(parsed, locate, path)
    const defs = group.names.length ? inspect(code, group.names, locate, parsed) : []
    for (const d of defs) {
      console.log(path+':'+d.start+'-'+d.end, d.signature)
      if (detailed && !body) {
        showLinks('文件内引用', d.refs, 'owner')
        showLinks('文件内调用定义', d.calls, 'name')
      }
    }
    if (group.keys.length) {
      const index = endpoints(parsed)
      for (const key of new Set(group.keys)) {
        const items = index.get(key)
        if (!items) throw Error('未找到 '+key)
        for (const item of items) console.log(path+':'+item.start+'-'+item.end, key)
        defs.push(...items)
      }
    }
    if (body) {
      const lines = code.split(/\r?\n/)
      for (const { start, end } of ranges(defs)) {
        for (let i=start; i<=end; i++) console.log(i+' '+lines[i-1])
      }
    }
  }
  if (groups.size && body && !rest.some((arg,i) => !arg.startsWith('--') && rest[i-1] !== '--test'))
    return rest.filter(arg => arg !== '--body')
  return rest
}
