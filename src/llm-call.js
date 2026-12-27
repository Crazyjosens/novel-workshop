import { WorkshopError, errorText } from './errors.js'
import { normalizeUsage } from './generate.js'

/**
 * Small non-streaming convenience wrapper over the DSH streaming LLM API.
 * Used by memory extraction and optional batch review. It deliberately does
 * not fall back or retry: callers record the exact failure and let the author
 * decide what to do next.
 */
export async function callStageModel({ models, stage, system, prompt, maxTokens = 4000, signal }) {
  if (signal?.aborted) throw new WorkshopError('generation-cancelled', '操作已停止。', { reason: 'author-cancel' })
  let route
  try {
    route = await models.resolveRoute(stage)
  } catch (error) {
    throw new WorkshopError('model-route-unavailable', `无法解析「${stage}」模型路由：${errorText(error)}`)
  }
  const llm = models.getLlm?.()
  if (!llm || typeof llm.stream !== 'function') {
    throw new WorkshopError('model-call-failed', '当前 DSH 没有可用的 ctx.llm.stream。', { llmCode: 'LLM_UNAVAILABLE' })
  }
  const options = {
    provider: route.provider,
    model: route.model,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    maxTokens,
    ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
  }
  if (signal) options.signal = signal

  let text = ''
  let rawUsage = null
  let finish = null
  const deltaIndexes = new Set()
  try {
    for await (const chunk of llm.stream(options)) {
      if (signal?.aborted) throw new WorkshopError('generation-cancelled', '操作已停止。', { reason: 'author-cancel' })
      if (!chunk || typeof chunk !== 'object') continue
      if (chunk.type === 'usage' && chunk.usage && typeof chunk.usage === 'object') {
        rawUsage = { ...(rawUsage || {}), ...chunk.usage }
      } else if (chunk.type === 'text-delta') {
        if (Number.isInteger(chunk.index)) deltaIndexes.add(chunk.index)
        if (typeof chunk.text === 'string') text += chunk.text
      } else if (chunk.type === 'block-end') {
        const block = chunk.block
        if (block?.type === 'text' && !deltaIndexes.has(chunk.index) && typeof block.text === 'string') {
          text += block.text
        }
      } else if (chunk.type === 'finish') {
        finish = chunk.reason
      }
    }
  } catch (error) {
    if (error instanceof WorkshopError) throw error
    if (signal?.aborted || error?.name === 'AbortError') {
      throw new WorkshopError('generation-cancelled', '操作已停止。', { reason: 'author-cancel' })
    }
    throw new WorkshopError('model-call-failed', errorText(error, '模型调用失败。'), {
      ...(error?.code ? { llmCode: String(error.code) } : {}),
    })
  }
  if (signal?.aborted) throw new WorkshopError('generation-cancelled', '操作已停止。', { reason: 'author-cancel' })
  if (!finish) throw new WorkshopError('incomplete-stream', '模型流没有返回结束信号，无法确认返回内容完整。')
  if (finish.kind === 'error') {
    const failure = finish.failure || {}
    throw new WorkshopError('model-call-failed', failure.message || '模型调用失败。', {
      ...(failure.code ? { llmCode: String(failure.code) } : {}),
      ...(Number.isFinite(failure.status) ? { status: failure.status } : {}),
    })
  }
  if (finish.kind === 'aborted') {
    if (signal?.aborted) throw new WorkshopError('generation-cancelled', '操作已停止。', { reason: 'author-cancel' })
    throw new WorkshopError('model-call-failed', finish.failure?.message || '模型调用被中止。', {
      ...(finish.failure?.code ? { llmCode: String(finish.failure.code) } : {}),
    })
  }
  if (finish.kind === 'max-tokens') {
    throw new WorkshopError('output-incomplete', '模型输出达到上限，返回内容可能不完整。', { finishKind: 'max-tokens' })
  }
  if (finish.kind !== 'stop') {
    throw new WorkshopError('output-incomplete', `模型未正常结束（${finish.kind ?? 'unknown'}）。`, { finishKind: finish.kind ?? 'unknown' })
  }
  if (!text.trim()) throw new WorkshopError('empty-output', '模型没有返回内容。', { finishKind: 'stop' })
  return {
    text,
    usage: normalizeUsage(rawUsage),
    route: { provider: route.provider, model: route.model, source: route.source, stage },
    finishKind: finish.kind,
  }
}

/**
 * Extract a single JSON object from model text. Accepts plain JSON or a JSON
 * block inside a Markdown fence; throws a WorkshopError instead of guessing.
 */
export function parseJsonObject(raw, code = 'json-format') {
  const source = String(raw ?? '').trim()
  if (!source) throw new WorkshopError(code, '模型返回为空，无法解析 JSON。')
  const unfenced = source.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const candidates = [unfenced]
  const first = unfenced.indexOf('{')
  const last = unfenced.lastIndexOf('}')
  if (first >= 0 && last > first) candidates.push(unfenced.slice(first, last + 1))
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate)
      if (value && typeof value === 'object' && !Array.isArray(value)) return value
    } catch {}
  }
  throw new WorkshopError(code, '模型返回的内容不是可解析的 JSON 对象。')
}
