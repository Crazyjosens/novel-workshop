import { createHash } from 'node:crypto'
import { basename } from 'node:path'

export const digest = value => createHash('sha256').update(value).digest('hex')

export function outcome(type, data) {
  const file = basename(data.file)
  const result = { file, name: data.name, status: data.skip ? 'skip' : data.todo ? 'todo' :
    type === 'test:pass' ? 'pass' : 'fail' }
  if (result.status !== 'fail') return result
  const error = data.details.error.cause ?? data.details.error
  const frame = error.stack?.split('\n').find(line => line.includes(file + ':'))
  const location = frame?.match(/:(\d+:\d+)\)?$/)?.[1] || String(data.line)
  const message = String(error.message ?? error)
  return { ...result, location, code: error.code, message,
    signature: digest(JSON.stringify([location, error.code, error.operator, message])) }
}

// Limit comparisons to files actually selected. Absent and skipped tests are never fixes.
export function compare(before, current, files) {
  const key = row => JSON.stringify([row.file, row.name])
  const old = new Map(before.filter(row => files.includes(row.file)).map(row => [key(row), row]))
  const seen = new Set()
  const changes = []
  for (const row of current) {
    const id = key(row)
    if (seen.has(id)) throw Error('用例名重复 ' + id)
    seen.add(id)
    const previous = old.get(id)
    old.delete(id)
    let kind
    if (row.status === 'fail') {
      kind = previous?.status !== 'fail' ? '新增失败' :
        row.signature === previous.signature ? '原有失败' : '失败变化'
    } else if (row.status !== 'pass') kind = '未验证'
    else if (previous?.status === 'fail') kind = '已修复'
    if (kind) changes.push({ kind, ...row })
  }
  for (const row of old.values()) changes.push({ ...row, kind: '用例缺失' })
  return changes
}
