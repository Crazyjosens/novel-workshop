import { chapterReadTool } from './tools.js'
import { workflowTools } from './mcp-workflow.js'
// This process never opens a library or invokes a model.
import { createInterface } from 'node:readline'
import { discover, exchange } from './discovery.js'

const string = { type: 'string', minLength: 1 }
function tool(name, description, properties, optional = ['targetChars']) {
  return { name, description, inputSchema: { type: 'object', properties,
    required: Object.keys(properties).filter(key => !optional.includes(key)), additionalProperties: false } }
}
const chapter = { workId: string, chapterId: string }
const integer = { type: 'integer' }
const tools = [
  ...Array.from(workflowTools().values(), ({ name, description, inputSchema }) => ({ name, description, inputSchema })),
  tool('nw_locate', '查作品、目录、选中稿、未选外部稿及维护。超过50章默认末10章，按 start（从0开始）和 limit 分页。partial 表示目录不完整。焦点可能未知。', { start: integer, limit: integer }, ['start','limit']),
  { name: chapterReadTool.name, description: chapterReadTool.description, inputSchema: chapterReadTool.parameters },
  tool('nw_materials', '讨论先查本章正式章纲、批准范围和章前记忆。推断及待确认项不可当作设定，缺失时回读原文。', chapter),
  tool('nw_compare', '列版本及来源，指定 from 和 to 返回包含全部变化的最小连续区间。', { ...chapter, from: string, to: string }, ['from','to']),
  tool('nw_prepare_chapter', '动笔前按选中稿 version:v0001、original 或 empty 取整章上下文。blocked 时停止，外部发送未知。',
    { ...chapter, baseVersionKey: string, instruction: string, targetChars: { ...integer, minimum: 500, maximum: 12000 } }),
  tool('nw_save_chapter', '另存整章，最多 24000 UTF-16 单位；空章且作者未在编辑中时自动采用为正文，已有正文则存未采纳候选。仅同票同文重试。冲突先对照。', { ticket: string, text: { ...string, maxLength: 24000 } }),
  tool('nw_prepare_revision', '续写或局改前绑定保存版本（可为 original），返回全文与票据。核对选区原句和版本，失效先重新定位。', { ...chapter, versionId: string }),
  tool('nw_save_revision', '续写只传 append（含必要换行），局改只传 edits（唯一原文，或从 1 起非空段首尾编号及原文）。另存完整稿，范围不能重叠；章节仍为空章时自动采用，否则存未采纳候选。',
    { ticket: string, append: string, edits: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', additionalProperties: false,
      properties: { original: string, replacement: { type: 'string' }, first: integer, last: integer }, required: ['original','replacement'] } } }, ['append','edits']),
  tool('nw_select', '仅作者明确要求时采纳或回退。expected 为当前 version:v0001、original 或 empty。目标为版本 ID、original 或 empty。会安排记忆提取。',
    { ...chapter, expected: string, versionId: string, authorConfirmed: { type: 'boolean', const: true } }),
  tool('nw_prepare_snippet', '按已核对的作品、章节和来源版本（version:v0001、original 或 empty）读取短片段上下文。blocked 时停止。外部模型发送状态未知。',
    { workId: string, chapterId: string, baseVersionKey: string, instruction: string, targetChars: { type: 'integer', minimum: 100, maximum: 1200 } }),
  tool('nw_save_snippet', '用原 ticket 另存短片段为未采纳版本。冲突保留两稿。回执不明先查版本，勿换票重发。重试须用相同 ticket 和正文。',
    { ticket: string, text: { ...string, maxLength: 6000 } }),
  tool('nw_cancel_snippet', '取消短段、整章或局改尚未提交的 ticket。不能撤销已开始的保存或停止外部模型。', { ticket: string }),
]
const { NW_MCP_CHANNEL: channel, NW_MCP_WORK_ID: workId } = process.env
const { NW_MCP_PORT: port, NW_MCP_TOKEN: token } = process.env
if (!channel && (!/^\d{4,5}$/.test(port || '') || !/^[a-f0-9]{64}$/.test(token || ''))) throw Error('缺少本次连接参数')
async function dispatch(method, params) {
  if (method === 'initialize') return { protocolVersion: '2025-06-18', capabilities: { tools: {} },
    serverInfo: { name: 'novel-workshop-snippets', version: '1.0.0' },
    instructions: '只讨论或聊天试写不写入。先 nw_locate 核对目标，用 nw_materials 查章纲、批准与章前记忆，按需 nw_read 读本章或前章末尾。人物只按当时所知行动，不提前揭谜。作者授权后整章用 nw_prepare_chapter，续写和局改用 nw_prepare_revision，按票据保存。冲突先对照，不擅自选稿、扩大批次或确认设定。' }
  if (method === 'ping') return {}
  if (method === 'tools/list') return { tools }
  if (method !== 'tools/call') return null
  try {
    let reply
    const timeout = params.name === 'nw_deep_read' ? 300000 : 60000
    if (channel) {
      const owner = await discover(channel, workId).catch(() => null)
      if (!owner) return { isError: true, content: [{ type: 'text', text: '未找到唯一匹配实例，请检查 DSH、作品 ID 和专用目录权限，关闭重复实例。' }] }
      reply = await exchange(owner, params, timeout)
    } else {
      const response = await fetch('http://127.0.0.1:' + port + '/', {
        method: 'POST', redirect: 'error', headers: { authorization: 'Bearer ' + token },
        body: JSON.stringify(params), signal: AbortSignal.timeout(timeout),
      })
      if (!response.ok) throw Error()
      reply = await response.json()
    }
    const { value, error } = reply
    return { isError: !!error, content: [{ type: 'text', text: error || JSON.stringify(value) }] }
  } catch {
    return { isError: true, content: [{ type: 'text', text: '连接失败，结果未知。请检查 DSH，先核对章节版本及来源，勿换票重发。' }] }
  }
}

for await (const line of createInterface({ input: process.stdin })) {
  let reply
  try {
    const { id, method, params } = JSON.parse(line)
    if (id === undefined) continue
    const result = await dispatch(method, params)
    reply = result ? { id, result } : { id, error: { code: -32601, message: 'Method not found' } }
  } catch {
    reply = { id: null, error: { code: -32700, message: 'Parse error' } }
  }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...reply }) + '\n')
}
