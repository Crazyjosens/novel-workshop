import { workflowTools, runWorkflow } from './mcp-workflow.js'
import { createServer } from 'node:http'
import { createServer as secureServer } from 'node:https'
import { publish, tls } from './discovery.js'
import { randomUUID, createHash, randomBytes } from 'node:crypto'
import { SYSTEM_PROMPT } from './generate.js'
import { selection, inspectChapter, revise } from './chapter-flow.js'

// One host owns the store. A ticket binds one immutable result to one preview.
export function createHandoff(services) {
  const { store, context, workId } = services
  const workflow = workflowTools(services)
  const tickets = new Map()
  return async function call(name, args) {
    for (const [id, item] of tickets) {
      if (!item.pending && item.until < Date.now()) tickets.delete(id)
    }
    if (args.workId !== undefined && args.workId !== workId) throw Error('作品不匹配')
    if (workflow.has(name)) return runWorkflow(workflow.get(name), args, services)
    if (['nw_locate','nw_read','nw_materials','nw_compare','nw_select'].includes(name)) {
      if (name !== 'nw_locate' && args.workId !== workId) throw Error('作品不匹配')
      return inspectChapter(services, name, args)
    }
    if (name === 'nw_prepare_revision') {
      if (args.workId !== workId || !args.versionId || tickets.size >= 256) throw Error('请指定作品和底稿')
      const { text, chapter } = await store.readChapterText(workId, args.chapterId, { versionId: args.versionId })
      const baseVersionKey = args.versionId === 'original' ? 'original' : 'version:' + args.versionId
      const ticket = randomUUID()
      const source = { workId, chapterId: args.chapterId, baseVersionKey, expected: selection(chapter),
        mode: 'revision', promptDigest: createHash('sha256').update(text).digest('hex') }
      tickets.set(ticket, { ...source, until: Date.now() + 3600000 })
      return { ...source, ticket, text }
    }
    if (name === 'nw_prepare_snippet' || name === 'nw_prepare_chapter') {
      const mode = name === 'nw_prepare_chapter' ? 'chapter' : 'snippet'
      const { chapterId, baseVersionKey, instruction, targetChars = mode === 'chapter' ? 3000 : 300 } = args
      if (args.workId !== workId || typeof chapterId !== 'string' || !chapterId || typeof instruction !== 'string' || !instruction.trim()
        || !Number.isInteger(targetChars) || targetChars < (mode === 'chapter' ? 500 : 100) || targetChars > (mode === 'chapter' ? 12000 : 1200)) throw Error('输入或作品不匹配')
      const ticket = randomUUID()
      const built = await context.build({ workId, chapterId, instruction, targetChars, mode, persist: false })
      const { budget, promptDigest } = built.summary
      if (selection(built.chapter) !== baseVersionKey) throw Error('来源版本已变化，请重新读取')
      if (budget.blocked || budget.overBudget) return { blocked: true, budget }
      if (tickets.size >= 256) throw Error('暂存请求已满')
      const source = { workId, chapterId, baseVersionKey, promptDigest, mode, targetChars }
      await context.recordExternal(built.summary, 'mcp_' + ticket)
      tickets.set(ticket, { ...source, until: Date.now() + 3600000 })
      return { ...source, ticket, budget, manifest: built.summary.manifest?.map(({ key, status, chars, omitted, partial, items }) => ({
        key, status, chars, omitted, partial, sources: items?.map(item => item.source),
      })), usage: built.summary.techniqueUsage?.map(entry =>
        entry.status === 'included' ? { ...entry, delivery: 'unknown' } : entry), warnings: built.summary.warnings, system: SYSTEM_PROMPT, prompt: built.prompt, delivery: 'unknown' }
    }
    const item = tickets.get(args.ticket)
    if (!item) throw Error('请求已失效，请先核对章节版本')
    if (name === 'nw_cancel_snippet') {
      if (item.result) throw Error('已经提交，无法取消，请核对版本')
      item.cancelled = true
      return { cancelled: true }
    }
    if (name !== 'nw_save_' + item.mode || item.cancelled) throw Error('未知操作或请求已取消')
    let { text } = args
    if (item.mode === 'revision') {
      const versionId = item.baseVersionKey.replace(/^version:/, '')
      const base = await store.readChapterText(workId, item.chapterId, { versionId })
      if (createHash('sha256').update(base.text).digest('hex') !== item.promptDigest) throw Error('底稿内容已变化')
      if (item.cancelled) throw Error('请求已取消')
      if (args.append === undefined) {
        text = revise(base.text, args.edits)
      } else {
        if (args.edits !== undefined || typeof args.append !== 'string' || !args.append.trim() || args.append.includes('\r') || !base.text.trim())
          throw Error('续写需要非空底稿和新增正文，使用 LF 换行，不可同时局改')
        text = base.text + args.append
      }
    }
    const max = item.mode === 'snippet' ? 6000 : 24000
    if (typeof text !== 'string' || !text.trim() || text.length > max || !text.isWellFormed() || text.startsWith('\uFEFF')) throw Error('正文应为 1–' + max + ' 个有效 UTF-16 单位，不含开头 BOM')
    const digest = createHash('sha256').update(text).digest('hex')
    if (item.result) {
      if (digest !== item.digest) throw Error('同一请求已有不同内容，请另取上下文')
      return item.result
    }
    const { chapterId, baseVersionKey, promptDigest } = item
    item.digest = digest
    item.pending = true
    // A full chapter or revision saved into a still-empty chapter becomes its body;
    // otherwise it stays an unselected candidate. Snippets and dirty editor drafts never auto-select.
    const ui = services.focus?.read?.(workId)
    const editorDirty = ui && ui !== 'unknown' && ui.chapterId === chapterId && ui.dirty
    const fillEmpty = item.mode !== 'snippet' && !editorDirty && (item.expected || baseVersionKey) === 'empty'
    // Keep even a rejected promise. A failed acknowledgement may follow a durable write.
    item.result = store.saveVersion(workId, chapterId, text, {
      kind: 'candidate', source: 'external-mcp', adoptionStatus: 'unselected',
      ...(fillEmpty ? { select: true, expectedSelectionKey: 'empty', selectedAdoptionStatus: 'auto-selected-empty' } : { select: false }),
      baseVersionKey, baseVersionId: baseVersionKey.startsWith('version:') ? baseVersionKey.slice(8) : null,
      provenance: { ticket: args.ticket, mode: item.mode, targetChars: item.targetChars, expected: item.expected || baseVersionKey, promptDigest, digest, delivery: 'unknown' },
    }).then(async ({ version, chapter, selected }) => {
      const current = selection(chapter)
      const memorySync = selected && services.memory?.enqueueSelection
        ? await services.memory.enqueueSelection(workId, chapterId, current).catch(() => ({ status: 'failed' }))
        : undefined
      return {
        workId, chapterId, versionId: version.id, baseVersionKey, selected: selected === true,
        ...(selected ? { autoSelected: 'empty-chapter', memorySync } : {}),
        currentVersionKey: current, conflict: !selected && current !== (item.expected || baseVersionKey), delivery: 'unknown',
      }
    }).catch(() => { throw Error('保存结果未确认，请先核对版本，勿重复提交') })
      .finally(() => { item.pending = false })
    return item.result
  }
}

export function startHandoff(services) {
  const { ready, workId, port, token, channel } = services
  const manual = Number.isInteger(port) && port >= 1024 && port <= 65535 && /^[a-f0-9]{64}$/.test(token || '')
  if (!workId || (!channel && !manual)) {
    throw Error('请检查作品、端口和临时密钥')
  }
  const call = createHandoff(services)
  const key = channel && randomBytes(32)
  const server = channel ? secureServer({ ...tls, pskCallback: (_, id) => id === 'nw' ? key : null }) : createServer()
  server.on('request', async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/' || req.headers.origin ||
      (!channel && req.headers.authorization !== 'Bearer ' + token)) return res.writeHead(403).end()
    try {
      let raw = ''
      for await (const chunk of req.setEncoding('utf8')) {
        raw += chunk
        if (raw.length > 160000) throw Error('请求超过 160000 字符')
      }
      const { name, arguments: args } = JSON.parse(raw)
      if (raw.length > 64000 && !['nw_save_chapter','nw_save_revision'].includes(name)) throw Error('请求超过 64000 字符')
      await ready
      const value = await call(name, args)
      res.end(JSON.stringify({ value }))
    } catch (error) {
      res.end(JSON.stringify({ error: error.message }))
    }
  })
  server.on('error', error => console.error('[novel-workshop] MCP listener:', error.code))
  let closed = false
  let remove
  function close() {
    closed = true
    remove?.()
    server.close()
    server.closeAllConnections()
  }
  server.listen(channel ? 0 : port, '127.0.0.1', async () => {
    if (!channel) return
    try {
      remove = await publish(channel, workId, server.address().port, key)
      if (closed) await remove()
    } catch {
      console.error('[novel-workshop] 检查 MCP 专用目录和当前用户权限')
      close()
    }
  })
  return close
}
