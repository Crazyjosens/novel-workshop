import assert from 'node:assert/strict'
import { compare, outcome } from './results.mjs'

const file = 'sample.test.mjs'
function failure(name, message, line) {
  const cause = { message, code: 'ERR_ASSERTION', stack: '    at check (' + file + ':' + line + ':9)' }
  return outcome('test:fail', { file, name, details: { error: { cause } } })
}
const a = failure('A', 'expected 1', 12)
const b = outcome('test:pass', { file, name: 'B' })
const baseline = [a, b, { ...a, file: 'outside.test.mjs' }]
const kinds = rows => compare(baseline, rows, [file]).map(row => row.kind)
assert.deepEqual(kinds([a, b]), ['原有失败'])
assert.deepEqual(kinds([{ ...b, name: 'A' }, { ...a, name: 'B' }]), ['已修复', '新增失败'])
assert.deepEqual(kinds([failure('A', 'expected 2', 12), b]), ['失败变化'])
assert.deepEqual(kinds([failure('A', 'expected 1', 14), b]), ['失败变化'])
assert.deepEqual(kinds([b]), ['用例缺失'])
for (const status of ['skip', 'todo']) {
  assert.deepEqual(kinds([outcome('test:pass', { file, name: 'A', [status]: true }), b]), ['未验证'])
}
assert.throws(() => kinds([a, b, b]), /用例名重复/)
console.log('通过。覆盖失败替换、断言变化、缺失、跳过、重名和局部范围。')
