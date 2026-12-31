import { streamOptions, createStreamReader } from './llm-stream.js'
import { randomUUID } from 'node:crypto'
import { WorkshopError, errorText } from './errors.js'
import { normalizeUsage } from './generate.js'
import { nowIso } from './util.js'

function callStageOf(stage, recordStage) {
  return typeof recordStage === 'string' && recordStage.trim() ? recordStage.trim() : stage
}

function baseCallSummary({ requestId, stage, route, startedAt }) {
  const provider = route && typeof route.provider === 'string' ? route.provider : null
  const model = route && typeof route.model === 'string' ? route.model : null
  const source = route && typeof route.source === 'string' ? route.source : null
  return {
    requestId,
    stage,
    role: 'primary',
    provider,
    model,
    source,
    requested: { provider, model, source },
    hostConfirmed: false,
    hostActualModel: null,
    status: 'running',
    usage: null,
    usageKnown: false,
    finishKind: null,
    error: null,
    fallback: false,
    fallbackFrom: null,
    fallbackReason: null,
    at: startedAt,
    startedAt,
    finishedAt: null,
  }
}

function completedCall(call, status, { rawUsage, finishKind, error }) {
  const usage = normalizeUsage(rawUsage)
  return {
    ...call,
    status,
    usage,
    usageKnown: usage != null,
    finishKind: finishKind ?? null,
    error: error ?? null,
    finishedAt: nowIso(),
  }
}

/**
 * Small non-streaming convenience wrapper over the DSH streaming LLM API.
 * Used by memory extraction and optional batch review. It deliberately does
 * not fall back or retry: callers record the exact failure and let the author
 * decide what to do next.
 */
export async function callStageModel({ models, stage, system, prompt, maxTokens = 4000, signal, modelOverride, recordStage }) {
  const requestId = `req_${randomUUID()}`
  const startedAt = nowIso()
  const callStage = callStageOf(stage, recordStage)
  if (signal?.aborted) {
    const call = completedCall(baseCallSummary({ requestId, stage: callStage, route: null, startedAt }), 'cancelled', {
      rawUsage: null,
      finishKind: null,
      error: { code: 'generation-cancelled', message: '操作已停止。' },
    })
    throw new WorkshopError('generation-cancelled', '操作已停止。', { reason: 'author-cancel', call })
  }
  let route
  try {
    route = await models.resolveRoute(stage, { modelOverride })
  } catch (error) {
    const message = `无法解析「${stage}」模型路由：${errorText(error)}`
    const call = completedCall(baseCallSummary({ requestId, stage: callStage, route: null, startedAt }), 'failed', {
      rawUsage: null,
      finishKind: null,
      error: { code: 'model-route-unavailable', message },
    })
    throw new WorkshopError('model-route-unavailable', message, {
      ...(error instanceof WorkshopError ? error.details : {}),
      call,
    })
  }
  const callBase = baseCallSummary({ requestId, stage: callStage, route, startedAt })
  const llm = models.getLlm?.()
  let text = ''
  const reader = createStreamReader()

  const finishWith = (code, message, details = {}, status = 'failed', finishKind = reader.finish?.kind ?? null) => {
    const callError = { code, message }
    if (details.llmCode !== undefined) callError.llmCode = String(details.llmCode)
    if (Number.isFinite(details.status)) callError.status = details.status
    const call = completedCall(callBase, status, { rawUsage: reader.rawUsage, finishKind, error: callError })
    return new WorkshopError(code, message, { ...details, call })
  }

  if (!llm || typeof llm.stream !== 'function') {
    throw finishWith('model-call-failed', '当前 DSH 没有可用的 ctx.llm.stream。', { llmCode: 'LLM_UNAVAILABLE' })
  }
  const options = streamOptions(route, system, prompt, maxTokens, signal)
  try {
    for await (const chunk of llm.stream(options)) {
      if (signal?.aborted) throw new WorkshopError('generation-cancelled', '操作已停止。', { reason: 'author-cancel' })
      text += reader.read(chunk) || ''
    }
  } catch (error) {
    if (error instanceof WorkshopError) {
      throw finishWith(error.code, error.message, { ...error.details }, error.code === 'generation-cancelled' ? 'cancelled' : 'failed')
    }
    if (signal?.aborted || error?.name === 'AbortError') {
      throw finishWith('generation-cancelled', '操作已停止。', { reason: 'author-cancel' }, 'cancelled')
    }
    throw finishWith('model-call-failed', errorText(error, '模型调用失败。'), {
      ...(error?.code ? { llmCode: String(error.code) } : {}),
    })
  }
  if (signal?.aborted) throw finishWith('generation-cancelled', '操作已停止。', { reason: 'author-cancel' }, 'cancelled')
  const { finish, rawUsage } = reader
  if (!finish) throw finishWith('incomplete-stream', '模型流没有返回结束信号，无法确认返回内容完整。')
  if (finish.kind === 'error') {
    const failure = finish.failure || {}
    throw finishWith('model-call-failed', failure.message || '模型调用失败。', {
      ...(failure.code ? { llmCode: String(failure.code) } : {}),
      ...(Number.isFinite(failure.status) ? { status: failure.status } : {}),
    }, 'failed', 'error')
  }
  if (finish.kind === 'aborted') {
    if (signal?.aborted) throw finishWith('generation-cancelled', '操作已停止。', { reason: 'author-cancel' }, 'cancelled', 'aborted')
    throw finishWith('model-call-failed', finish.failure?.message || '模型调用被中止。', {
      ...(finish.failure?.code ? { llmCode: String(finish.failure.code) } : {}),
    }, 'cancelled', 'aborted')
  }
  if (finish.kind === 'max-tokens') {
    throw finishWith('output-incomplete', '模型输出达到上限，返回内容可能不完整。', { finishKind: 'max-tokens' }, 'failed', 'max-tokens')
  }
  if (finish.kind !== 'stop') {
    throw finishWith('output-incomplete', `模型未正常结束（${finish.kind ?? 'unknown'}）。`, { finishKind: finish.kind ?? 'unknown' }, 'failed', finish.kind ?? 'unknown')
  }
  if (!text.trim()) throw finishWith('empty-output', '模型没有返回内容。', { finishKind: 'stop' }, 'failed', 'stop')
  const usage = normalizeUsage(rawUsage)
  const call = completedCall(callBase, 'done', { rawUsage, finishKind: finish.kind, error: null })
  return {
    text,
    usage,
    route: { provider: route.provider, model: route.model, source: route.source, stage },
    finishKind: finish.kind,
    call,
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
