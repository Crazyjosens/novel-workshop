import assert from 'node:assert/strict'
import { endpoints } from './query-sources.mjs'
import { parse, groupByFile, inspect, ranges, testIndex } from './source-map.mjs'

const source = [
  'const guard = () => true',
  'const activeRef = {current: 1}',
  'function outer() {',
  '  const move = async id => { if (guard()) await call("load", activeRef.current) }',
  '  const later = () => move(1)',
  '  const button = { onClick: move }',
  '  move(2)',
  '}',
  'function other() { const move = () => 2; move() }',
].join('\n')
assert.throws(()=>inspect(source,['move']),/同名/)
assert.throws(()=>inspect(source,['unknown']),/未找到/)
assert.throws(()=>inspect('const x = (', ['x']),/client.js:1/)
const [move,outer] = inspect(source,['move@4','outer'])
assert.deepEqual(move.refs.map(r=>[r.file,r.line,r.owner,r.call]),[
  ['client.js',5,'later',true],['client.js',6,'outer',false],['client.js',7,'outer',true]])
assert.deepEqual(move.calls,[{name:'guard',file:'client.js',line:1}])
assert.deepEqual(move.rpc,[{name:'load',file:'client.js',line:4}])
assert.deepEqual(move.state,[{name:'activeRef',file:'client.js',line:4}])
assert.deepEqual(move.guards,[{file:'client.js',line:4}])
assert.deepEqual(outer.calls,[{name:'move',file:'client.js',line:4}])
assert.deepEqual([move.file,move.start,move.end,move.generatedStart,move.generatedEnd],['client.js',4,4,4,4])
assert.deepEqual(ranges([move,outer,{start:9,end:12},{start:15,end:17}]),[{start:3,end:12},{start:15,end:17}])

function assemble(chunks) {
  const map = []
  let next = 1
  let text = ''
  for (const [source, lines] of Object.entries(chunks)) {
    map.push({ source, generatedStart: next, generatedEnd: next + lines.length - 1, sourceStart: 1 })
    text += lines.join('\n') + '\n'
    next += lines.length
  }
  return { text, map }
}
function lineLocator(map) {
  return line => {
    const part = map.find(item => line >= item.generatedStart && line <= item.generatedEnd)
    assert.ok(part, '测试行号应落在映射内: ' + line)
    return { file: part.source, line: part.sourceStart + line - part.generatedStart, column: 1 }
  }
}

// 跨片段定义与引用：完整拼接后解析，再按同一映射还原到各自源文件。
const split = assemble({
  'client-src/a.js': [
    'function chunkA() {',
    '  const same = () => shared(1)',
    '  const again = () => same()',
    '  return shared(2)',
    '}',
  ],
  'client-src/b.js': [
    'function chunkB() {',
    '  const use = () => 1',
    '  const same = () => 2',
    '  return shared(3)',
    '}',
  ],
  'client-src/c.js': [
    'const shared = n => n + 1',
    'const local = () => shared(4)',
  ],
})
const locate = lineLocator(split.map)
const [shared] = inspect(split.text, ['shared'], locate)
assert.deepEqual([shared.file,shared.start,shared.end,shared.generatedStart,shared.generatedEnd],
  ['client-src/c.js',1,1,11,11])
assert.deepEqual(shared.signature, 'shared(n)')
assert.deepEqual(shared.refs, [
  {file:'client-src/a.js',line:2,owner:'same',call:true},
  {file:'client-src/a.js',line:4,owner:'chunkA',call:true},
  {file:'client-src/b.js',line:4,owner:'chunkB',call:true},
  {file:'client-src/c.js',line:2,owner:'local',call:true},
])
assert.deepEqual(groupByFile(shared.refs).map(g=>[g.file,g.items.map(i=>i.line)]), [
  ['client-src/a.js',[2,4]],['client-src/b.js',[4]],['client-src/c.js',[2]]])
assert.throws(()=>inspect(split.text,['same'],locate),
  /同名定义，请指定 same@client-src\/a\.js:2 或 same@client-src\/b\.js:3/)
assert.equal(inspect(split.text,['same@2'],locate)[0].file, 'client-src/a.js')
assert.equal(inspect(split.text,['same@3'],locate)[0].file, 'client-src/b.js')
assert.equal(inspect(split.text,['same@client-src/b.js:3'],locate)[0].file, 'client-src/b.js')
assert.throws(()=>inspect(split.text,['same@client-src/c.js:1'],locate),/未找到/)
assert.equal(inspect(split.text,['shared@1'],locate)[0].file, 'client-src/c.js')
assert.throws(()=>inspect(split.text,['shared@11'],locate),/未找到/)
assert.throws(()=>inspect(split.text,['shared@bad'],locate),/定义位置无效/)
const shorthand = assemble({
  'client-src/use.js': ['function local() { return 1 }', 'const exposed = { local }'],
})
assert.deepEqual(inspect(shorthand.text,['local'],lineLocator(shorthand.map))[0].refs,
  [{file:'client-src/use.js',line:2,owner:'<top>',call:false}])

// 超过 12 个命中必须全部保留，行号来自映射且不重复。
const many = assemble({
  'client-src/many.js': [
    'const target = () => 1',
    'function many() {',
    ...Array.from({length:14}, () => '  target()'),
    '}',
  ],
})
const manyLocate = lineLocator(many.map)
const [manyDef] = inspect(many.text, ['many'], manyLocate)
const [targetDef] = inspect(many.text, ['target'], manyLocate)
assert.equal(targetDef.refs.length, 14)
assert.deepEqual(targetDef.refs.map(r=>r.line), Array.from({length:14}, (_,i)=>i+3))
assert.equal(new Set(targetDef.refs.map(r=>r.line)).size, 14)
assert.ok(targetDef.refs.every(r=>r.file==='client-src/many.js' && r.owner==='many' && r.call))
assert.deepEqual(ranges([targetDef,manyDef]),[{start:1,end:17}])
assert.equal(inspect(many.text,['many'],manyLocate)[0].calls.length, 1)

const text = "test('first',()=>{assert.ok(a)})\ntest('second',()=>{\n assert.equal(b, 2)\n})"
assert.equal(testIndex('test',text).length,2)
assert.deepEqual(testIndex('test',text,3)[0].assertions,[{line:3,text:'assert.equal(b, 2)'}])
assert.throws(()=>testIndex('test',text,9),/未找到/)

const registrations = endpoints(parse('sample.js', [
  'switch (endpoint) {',
  "case 'alias':",
  "case 'read': return read()",
  "case 'write': return write()",
  '}',
  "const schema = { name: 'nw_read' }",
  'makeTool({ ...schema, execute() {} })',
  "makeTool({ name: 'nw_write', execute() {} })",
  "if (endpoint === 'probe') return probe()",
].join('\n')))
assert.deepEqual(registrations.get('rpc:probe'), [{ start: 9, end: 9 }])
assert.deepEqual(registrations.get('rpc:alias'), [{ start: 2, end: 3 }])
assert.deepEqual(registrations.get('tool:nw_read'), [{ start: 6, end: 6 }, { start: 7, end: 7 }])
assert.deepEqual(registrations.get('tool:nw_write'), [{ start: 8, end: 8 }])
console.log('通过。覆盖同名绑定消歧、跨片段引用与映射、对象简写引用、超过 12 个命中、调用与引用分类、嵌套函数、区间合并、断言定位及解析错误。')
