import ts from 'typescript'

const atGeneratedLine = line => ({ file: 'client.js', line })

export function parse(name, text, locate = line => ({ file: name, line })) {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const line = pos => file.getLineAndCharacterOfPosition(pos).line + 1
  const err = file.parseDiagnostics[0]
  if (err) {
    const at = locate(line(err.start ?? 0))
    throw Error(at.file + ':' + at.line + ' ' + ts.flattenDiagnosticMessageText(err.messageText, ' '))
  }
  return { file, line }
}

export function walk(node, fn) {
  if (fn(node) !== false) ts.forEachChild(node, child => { walk(child, fn) })
}

function declaration(node) {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) return node
  if (ts.isVariableDeclaration(node) && node.initializer && ts.isFunctionLike(node.initializer)) return node.initializer
}

function enclosing(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (!ts.isFunctionLike(p)) continue
    const name = p.name ?? p.parent?.name
    if (name && ts.isIdentifier(name) && !/^on[A-Z]/.test(name.text)) return name.text
  }
  return '<top>'
}

// Parse the complete source once. locate maps generated lines back to storage files.
export function inspect(text, selectors, locate = atGeneratedLine, parsed) {
  const { file, line } = parsed ?? parse('client.js', text, locate)
  const options = { allowJs: true, noLib: true, noResolve: true, types: [], target: ts.ScriptTarget.Latest }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = name => name === 'client.js' ? file : undefined
  const checker = ts.createProgram(['client.js'], options, host).getTypeChecker()
  const targets = new Set(selectors.map(s=>s.split('@')[0]))
  const defs = new Map(), usages = new Map()
  walk(file, node => {
    if (!ts.isIdentifier(node) || !targets.has(node.text)) return
    const parent = node.parent
    const shorthand = ts.isShorthandPropertyAssignment(parent) && parent.name === node
    const symbol = shorthand ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(node)
    if (!symbol) return
    if (parent.name === node && (declaration(parent) || ts.isVariableDeclaration(parent) ||
        ts.isBindingElement(parent) || ts.isClassDeclaration(parent))) {
      defs.set(symbol, parent)
    } else {
      const hits = usages.get(symbol) ?? []
      const at = locate(line(node.getStart()))
      hits.push({ file: at.file, line: at.line, owner: enclosing(node),
        call: ts.isCallExpression(parent) && parent.expression === node })
      usages.set(symbol,hits)
    }
  })
  const found = []
  for (const selector of new Set(selectors)) {
    const [name, at] = selector.split('@')
    const wanted = at ? /^(?:(.+):)?([1-9]\d*)$/.exec(at) : null
    if (at && !wanted) throw Error('定义位置无效 ' + selector + '，应为 名称@行号 或 名称@文件:行号')
    const candidates = [...defs].filter(([sym]) => sym.name === name)
    const entries = candidates.filter(([,decl]) => {
      if (!wanted) return true
      const here = locate(line(decl.getStart()))
      return here.line === Number(wanted[2]) && (!wanted[1] || here.file === wanted[1])
    })
    if (!entries.length) throw Error('未找到本地定义 ' + selector + '，可用 npm run locate 或 rg 核对')
    if (entries.length > 1) throw Error('同名定义，请指定 ' + entries.map(([,d]) => {
      const here = locate(line(d.getStart()))
      return name + '@' + here.file + ':' + here.line
    }).join(' 或 '))
    const [symbol, decl] = entries[0]
    const fn = declaration(decl)
    const start = line(decl.getStart()), end = line(decl.end)
    const startAt = locate(start), endAt = locate(end)
    const signature = fn ? name + '(' + fn.parameters.map(p=>p.getText(file)).join(', ') + ')' : name
    const calls = new Map(), state = new Map(), rpc = new Map(), guards = new Map()
    if (fn?.body) walk(fn.body, node => {
      if (ts.isFunctionLike(node)) return false
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const callee = node.expression
        const target = checker.getSymbolAtLocation(callee)?.valueDeclaration
        if (target && declaration(target)) {
          const here = locate(line(target.getStart()))
          calls.set(target, { name: callee.text, file: here.file, line: here.line })
        }
        if (callee.text === 'call' && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
          const here = locate(line(node.getStart()))
          const rpcName = node.arguments[0].text
          rpc.set(rpcName + '\0' + here.file + ':' + here.line, { name: rpcName, file: here.file, line: here.line })
        }
      }
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'current' && ts.isIdentifier(node.expression)) {
        const here = locate(line(node.getStart()))
        const stateName = node.expression.text
        state.set(stateName + '\0' + here.file + ':' + here.line, { name: stateName, file: here.file, line: here.line })
      }
      if (ts.isIfStatement(node) || ts.isCatchClause(node) || (ts.isTryStatement(node) && node.finallyBlock)) {
        const here = locate(line((ts.isTryStatement(node) ? node.finallyBlock : node).getStart()))
        guards.set(here.file + ':' + here.line, { file: here.file, line: here.line })
      }
    })
    found.push({ name, signature, file: startAt.file, start: startAt.line, end: endAt.line, endFile: endAt.file,
      generatedStart: start, generatedEnd: end, refs: usages.get(symbol) ?? [],
      calls: [...calls.values()], state: [...state.values()], rpc: [...rpc.values()],
      guards: [...guards.values()].sort((a,b) => a.line - b.line || a.file.localeCompare(b.file)) })
  }
  return found
}

export function groupByFile(items) {
  const groups = new Map()
  for (const item of items) {
    const list = groups.get(item.file)
    if (list) list.push(item)
    else groups.set(item.file, [item])
  }
  return [...groups].map(([file, items]) => ({ file, items }))
}

export function ranges(defs) {
  const merged = []
  const bounds = defs.map(def => ({
    start: Number.isInteger(def.generatedStart) ? def.generatedStart : def.start,
    end: Number.isInteger(def.generatedEnd) ? def.generatedEnd : def.end,
  })).sort((a,b)=>a.start-b.start)
  for (const { start, end } of bounds) {
    const prev = merged.at(-1)
    if (prev && start <= prev.end+1) prev.end = Math.max(prev.end,end)
    else merged.push({ start, end })
  }
  return merged
}

export function testIndex(name, text, at) {
  const { file, line } = parse(name, text)
  const cases = []
  walk(file, node => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== 'test') return
    const title = node.arguments[0]
    if (!title || !ts.isStringLiteralLike(title)) return
    const start = line(node.getStart()), end = line(node.end)
    if (at && (at<start || at>end)) return
    const assertions = []
    walk(node, part => {
      if (ts.isCallExpression(part) && /^assert(?:\.|$)/.test(part.expression.getText(file))) {
        assertions.push({ line: line(part.getStart()), text: part.getText(file) })
      }
    })
    cases.push({ start, end, title: title.text, assertions })
  })
  if (!cases.length) throw Error('未找到指定 test 用例 '+name+(at ? ':'+at : ''))
  return cases
}
