import { run } from 'node:test'
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { compare, digest, outcome } from './results.mjs'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const groups = {
  c1: 'writer-shell ui03',
  c2: 'c2-workbench writer-shell ui02 ui03 ui04 ui05 ui06 b10-02',
  c3: 'ui05 writer-shell',
  c4: 'c4-display writer-shell ui04 b3-memory-state',
  c5: 'ui07 b10-01 ui03 ui08 b10-02 c4-display',
  c6: 'ui07 apprentice-entry b10-02 ui03 writer-shell c2-workbench c4-display',
  'rpc-suite': 'rpc rpc-stage05 b6-rpc b7-rpc',
  load: 'client-load client-compat compat',
  backup: 'b9-formats b9-backup b9-integration',
}
const args = process.argv.slice(2)
if (args.length === 0 || args.includes('--help')) {
  console.log('npm run verify -- c5 [ui04 ...] 或 npm run verify -- --all。也可用测试文件短名。')
  console.table(groups)
  process.exit(args.length ? 0 : 2)
}
const all = args.length === 1 && args[0] === '--all'
const available = readdirSync('test', { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith('.test.mjs')).map(entry => entry.name).sort()
function expand(arg) {
  const group = arg.toLowerCase()
  if (!Object.hasOwn(groups, group)) return [arg + '.test.mjs']
  const exact = groups[group].split(' ').map(name => name + '.test.mjs')
  return /^c\d+$/.test(group) ? exact.concat(available.filter(file => file.startsWith(group + '-'))) : exact
}
const files = all ? available : [...new Set(args.flatMap(expand))]
if (!files.length) throw Error('没有可执行的测试')
for (const file of files) if (!available.includes(file)) throw Error('找不到测试 ' + file)
const baseline = '../novel-workshop-tests/baseline.json'
const base = existsSync(baseline) ? JSON.parse(readFileSync(baseline, 'utf8')) : null
if (base && (base.version !== 1 || !base.complete || !base.all)) throw Error('无效的全量基线')
const missing = Object.keys(base?.hashes ?? {}).filter(file => !available.includes(file))
const hashes = Object.fromEntries(files.map(file => [file, digest(readFileSync('test/' + file))]))
const changed = base ? files.filter(file => hashes[file] !== base.hashes[file]) : []
if (missing.length) console.error('测试文件缺失', missing.join(', '))
if (changed.length) console.warn('待核对测试差异', changed.join(', '))
if (!base) console.warn('没有本地基线，仅报告本次结果')
else console.log('对照基线', base.commit, base.date)
const clientCheck = spawnSync(process.execPath, ['scripts/check-client.mjs'], { stdio: 'inherit' })
if (clientCheck.status !== 0) process.exit(2)
for (const target of ['index.js', 'client.js']) {
  const check = spawnSync(process.execPath, ['--check', target], { stdio: 'inherit' })
  if (check.status !== 0) process.exit(2)
}
console.log('语法通过。执行', all ? '全部 ' + files.length + ' 份测试' :
  files.map(file => file.replace('.test.mjs', '')).join(' '))
const rows = [], logs = []
let summary
for await (const { type, data } of run({ files: files.map(file => 'test/' + file) })) {
  if (type === 'test:pass' || type === 'test:fail') rows.push(outcome(type, data))
  if (type === 'test:stderr' || type === 'test:stdout') logs.push(data.message)
  if (type === 'test:summary' && !data.file) summary = data
}
const complete = !!summary && rows.length === summary.counts.tests &&
  files.every(file => rows.some(row => row.file === file) && hashes[file] === digest(readFileSync('test/' + file))) &&
  !missing.length && rows.every(row => row.status === 'pass' || row.status === 'fail')
const changes = compare(base?.rows ?? [], rows, files)
const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout?.trim()
const report = { version: 1, date: new Date().toISOString(), commit, all, complete,
  hashes, rows, counts: summary?.counts, changed, missing, changes, logs }
mkdirSync('.nw-dev', { recursive: true })
const path = '.nw-dev/' + (all ? 'all' : 'selected') + '.json'
writeFileSync(path, JSON.stringify(report, null, 2) + '\n')
const counts = summary?.counts
console.log('通过 ' + counts?.passed + '/' + counts?.tests + '，失败 ' + counts?.failed + '。详情 ' + path)
for (const row of changes) {
  let label = !base && row.kind === '新增失败' ? '本次失败' : row.kind
  if (row.kind === '已修复' && changed.includes(row.file)) label = '已转通过，需核对断言'
  console.log(label, row.file + (row.location ? ':' + row.location : ''), row.name,
    row.status === 'fail' ? row.message.replace(/\s+/g, ' ').slice(0, 190) : '')
}
if (!complete) console.error('检查不完整，请检查文件、跳过项和测试运行环境')
if (!summary?.success || !complete || changes.some(x => x.kind !== '已修复')) process.exitCode = 1
