import { join } from 'node:path'
import { WorkshopError } from './errors.js'
import { normalizeText, nowIso, readJson, writeJsonAtomic } from './util.js'

export const ROUTE_KEYS = Object.freeze(['analysis', 'plan', 'write', 'review', 'memory', 'fallback'])
export const STAGE_LABELS = Object.freeze({
  analysis: '拆书',
  plan: '规划',
  write: '写作',
  review: '审稿/改稿',
  memory: '记忆',
  fallback: '备用模型',
})
export const FALLBACK_POLICY = [
  '默认使用 DSH 当前模型；新请求重新读取当前选择和本页设置。',
  '仅当写作主模型尚未输出任何正文、且发生模型/服务商不可用等适配层错误时，才尝试一次已配置的备用模型。',
  '作者取消、空输出、截断、格式或保存错误不切换模型；主模型已输出正文时也不切换。',
  '未设置金额限额或费用门禁，生成直接可用。',
].join('')

export const MAX_MODEL_PRICES = 200
const MODEL_STAGES = ['analysis', 'plan', 'write', 'review', 'memory']
const SUMMARY_STAGES = ['write', 'analysis', 'review', 'practice', 'memory', 'other']
const USAGE_TOKEN_FIELDS = ['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']

export function defaultSettings() {
  return {
    version: 1,
    routes: Object.fromEntries(ROUTE_KEYS.map(key => [key, ''])),
    prices: [],
    updatedAt: null,
  }
}

function settingsPath(root) {
  return join(root, 'settings.json')
}

export async function readSettings(root) {
  const raw = await readJson(settingsPath(root), null)
  const settings = defaultSettings()
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const rawRoutes = raw.routes && typeof raw.routes === 'object' && !Array.isArray(raw.routes) ? raw.routes : raw
    for (const key of ROUTE_KEYS) {
      if (typeof rawRoutes[key] === 'string') settings.routes[key] = rawRoutes[key]
    }
    if (Array.isArray(raw.prices)) {
      for (const item of raw.prices.slice(0, MAX_MODEL_PRICES)) {
        try {
          settings.prices.push(normalizePrice(item, settings.prices.length))
        } catch {}
      }
    }
    if (typeof raw.updatedAt === 'string') settings.updatedAt = raw.updatedAt
  }
  return settings
}

function routeText(value, label = '模型路由') {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new WorkshopError('invalid-model-route', `${label}必须是 provider/model 字符串。`)
  const trimmed = value.trim()
  if (!trimmed) return ''
  const slash = trimmed.indexOf('/')
  if (slash <= 0 || slash === trimmed.length - 1) {
    throw new WorkshopError('invalid-model-route', `${label}格式无效：${trimmed}。应为 provider/model。`)
  }
  const provider = trimmed.slice(0, slash).trim()
  const model = trimmed.slice(slash + 1).trim()
  if (!provider || !model || /\s/.test(provider) || /\s/.test(model)) {
    throw new WorkshopError('invalid-model-route', `${label}格式无效：${trimmed}。应为 provider/model，且不能包含空白。`)
  }
  return `${provider}/${model}`
}

export function parseRoute(value, label = '模型路由') {
  const normalized = routeText(value, label)
  if (!normalized) return null
  const slash = normalized.indexOf('/')
  return { provider: normalized.slice(0, slash), model: normalized.slice(slash + 1) }
}

export function normalizeRouteInput(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (typeof value.provider === 'string' && typeof value.model === 'string' && value.provider.trim() && value.model.trim()) {
      return routeText(`${value.provider.trim()}/${value.model.trim()}`)
    }
    throw new WorkshopError('invalid-model-route', '模型路由对象必须包含 provider 与 model。')
  }
  return routeText(value)
}

export function normalizeModelOverride(value) {
  if (value === undefined || value === null) return null
  if (typeof value === 'string') {
    const normalized = routeText(value, '本次模型覆盖')
    return normalized ? parseRoute(normalized, '本次模型覆盖') : null
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const provider = typeof value.provider === 'string' ? value.provider.trim() : ''
    const model = typeof value.model === 'string' ? value.model.trim() : ''
    if (!provider && !model) return null
    if (!provider || !model) {
      throw new WorkshopError('invalid-model-route', '本次模型覆盖对象必须同时包含 provider 与 model。')
    }
    const normalized = routeText(`${provider}/${model}`, '本次模型覆盖')
    const out = parseRoute(normalized, '本次模型覆盖')
    if (typeof value.reasoningEffort === 'string' && value.reasoningEffort.trim()) {
      out.reasoningEffort = value.reasoningEffort.trim()
    }
    return out
  }
  throw new WorkshopError('invalid-model-route', '本次模型覆盖必须是 provider/model 字符串或 { provider, model } 对象。')
}

function normalizePrice(value, index = 0) {
  const label = `第 ${index + 1} 条价格配置`
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new WorkshopError('invalid-model-price', `${label}必须是对象。`)
  }
  const provider = typeof value.provider === 'string' ? value.provider.trim() : ''
  const model = typeof value.model === 'string' ? value.model.trim() : ''
  if (!provider || !model || /\s/.test(provider) || /\s/.test(model) || provider.includes('/') || provider.length > 200 || model.length > 200) {
    throw new WorkshopError('invalid-model-price', `${label}的 provider 与 model 必须是有效的非空字符串。`)
  }
  const currency = typeof value.currency === 'string' ? value.currency.trim().toUpperCase() : ''
  if (!currency || !/^[A-Z0-9._-]{1,16}$/.test(currency)) {
    throw new WorkshopError('invalid-model-price', `${label}的 currency 必须是 1–16 位货币代码。`)
  }
  const unit = value.unit === undefined || value.unit === null || value.unit === '' ? 'per_million_tokens' : value.unit
  if (unit !== 'per_million_tokens') {
    throw new WorkshopError('invalid-model-price', `${label}的计费单位只支持 per_million_tokens。`)
  }
  const inputPerMillion = value.inputPerMillion
  const outputPerMillion = value.outputPerMillion
  if (typeof inputPerMillion !== 'number' || !Number.isFinite(inputPerMillion) || inputPerMillion < 0
    || typeof outputPerMillion !== 'number' || !Number.isFinite(outputPerMillion) || outputPerMillion < 0) {
    throw new WorkshopError('invalid-model-price', `${label}的 inputPerMillion 与 outputPerMillion 必须是非负有限数字。`)
  }
  return { provider, model, currency, unit, inputPerMillion, outputPerMillion }
}

export function normalizePrices(prices) {
  if (prices === undefined || prices === null) return []
  if (!Array.isArray(prices)) throw new WorkshopError('invalid-model-price', '价格配置必须是数组。')
  if (prices.length > MAX_MODEL_PRICES) {
    throw new WorkshopError('invalid-model-price', `价格配置最多 ${MAX_MODEL_PRICES} 条。`)
  }
  return prices.map((item, index) => normalizePrice(item, index))
}

export async function saveSettings(root, patch = {}) {
  const current = await readSettings(root)
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new WorkshopError('invalid-settings', '模型设置必须是对象。')
  }
  const hasRoutesObject = patch.routes && typeof patch.routes === 'object' && !Array.isArray(patch.routes)
  const hasPrices = Object.prototype.hasOwnProperty.call(patch, 'prices')
  if (hasRoutesObject || hasPrices) {
    const incoming = hasRoutesObject ? patch.routes : null
    if (incoming) {
      for (const key of Object.keys(incoming)) {
        if (!ROUTE_KEYS.includes(key)) throw new WorkshopError('invalid-settings', `未知的模型路由字段：${key}`)
        current.routes[key] = normalizeRouteInput(incoming[key])
      }
    }
    if (hasPrices) current.prices = normalizePrices(patch.prices)
  } else {
    for (const key of Object.keys(patch)) {
      if (!ROUTE_KEYS.includes(key)) throw new WorkshopError('invalid-settings', `未知的模型路由字段：${key}`)
      current.routes[key] = normalizeRouteInput(patch[key])
    }
  }
  current.version = 1
  current.updatedAt = nowIso()
  await writeJsonAtomic(settingsPath(root), current)
  return current
}

function cleanSelection(selection) {
  if (!selection || typeof selection !== 'object') return null
  const provider = typeof selection.provider === 'string' ? selection.provider.trim() : ''
  const model = typeof selection.model === 'string' ? selection.model.trim() : ''
  if (!provider || !model) return null
  const out = { provider, model }
  if (typeof selection.reasoningEffort === 'string' && selection.reasoningEffort.trim()) {
    out.reasoningEffort = selection.reasoningEffort.trim()
  }
  return out
}

/**
 * Resolve a stage route for a new request. An empty stage setting always reads
 * the current DSH default selection passed in by the caller.
 */
export function resolveRouteFromSettings(settings, stage, currentSelection, override = null) {
  if (!MODEL_STAGES.includes(stage)) {
    throw new WorkshopError('invalid-stage', `未知模型路由阶段：${stage}`)
  }
  const manual = normalizeModelOverride(override)
  if (manual) return { ...manual, source: 'manual', stage }
  const configured = parseRoute(settings?.routes?.[stage] || '', `${STAGE_LABELS[stage] || stage}路由`)
  if (configured) return { ...configured, source: 'setting', stage }
  const selection = cleanSelection(currentSelection)
  if (!selection) {
    throw new WorkshopError('llm-selection-unavailable', '无法读取 DSH 当前默认模型；请检查 DSH 模型设置，或为本阶段显式配置一个模型。')
  }
  return { ...selection, source: 'dsh-current', stage }
}

export function resolveGenerationRoutesFromSettings(settings, currentSelection, override = null) {
  const primary = resolveRouteFromSettings(settings, 'write', currentSelection, override)
  const fallback = parseRoute(settings?.routes?.fallback || '', '备用模型路由')
  const usableFallback = fallback && !(fallback.provider === primary.provider && fallback.model === primary.model)
    ? { ...fallback, source: 'fallback-setting', stage: 'fallback' }
    : null
  return { primary, fallback: usableFallback }
}

function isTerminalStatus(status) {
  return status === 'done' || status === 'failed' || status === 'cancelled'
}

function hasNumericUsage(usage) {
  return Boolean(usage && typeof usage === 'object' && USAGE_TOKEN_FIELDS.some(field => Number.isFinite(usage[field])))
}

function mergeCallRecord(group) {
  let chosen = group[group.length - 1]
  for (let index = group.length - 1; index >= 0; index -= 1) {
    if (isTerminalStatus(group[index].status)) {
      chosen = group[index]
      break
    }
  }
  const merged = { ...chosen }
  for (const item of group) {
    if (!hasNumericUsage(merged.usage) && hasNumericUsage(item.usage)) {
      merged.usage = item.usage
      merged.usageKnown = item.usageKnown
    } else if (merged.usageKnown === undefined && typeof item.usageKnown === 'boolean') {
      merged.usageKnown = item.usageKnown
    }
    for (const field of ['status', 'stage', 'role', 'fallback', 'provider', 'model']) {
      if (merged[field] === undefined && item[field] !== undefined) merged[field] = item[field]
    }
  }
  return merged
}

function createSummaryAccumulator() {
  return {
    attempts: 0,
    done: 0,
    failed: 0,
    cancelled: 0,
    fallbackAttempts: 0,
    usageKnownAttempts: 0,
    usageUnknownAttempts: 0,
    sums: Object.fromEntries(USAGE_TOKEN_FIELDS.map(field => [field, 0])),
    seen: Object.fromEntries(USAGE_TOKEN_FIELDS.map(field => [field, 0])),
  }
}

function addToSummaryAccumulator(acc, record) {
  acc.attempts += 1
  if (record.status === 'done') acc.done += 1
  else if (record.status === 'failed') acc.failed += 1
  else if (record.status === 'cancelled') acc.cancelled += 1
  if (record.fallback === true || record.role === 'fallback') acc.fallbackAttempts += 1
  const usage = record.usage && typeof record.usage === 'object' ? record.usage : null
  const known = typeof record.usageKnown === 'boolean' ? record.usageKnown : hasNumericUsage(usage)
  if (known) acc.usageKnownAttempts += 1
  else acc.usageUnknownAttempts += 1
  if (usage) {
    for (const field of USAGE_TOKEN_FIELDS) {
      if (Number.isFinite(usage[field])) {
        acc.sums[field] += usage[field]
        acc.seen[field] += 1
      }
    }
  }
}

function finalizeSummaryAccumulator(acc, { withPartial = false } = {}) {
  const out = {
    attempts: acc.attempts,
    done: acc.done,
    failed: acc.failed,
    cancelled: acc.cancelled,
    fallbackAttempts: acc.fallbackAttempts,
    usageKnownAttempts: acc.usageKnownAttempts,
    usageUnknownAttempts: acc.usageUnknownAttempts,
  }
  let partial = acc.usageUnknownAttempts > 0
  for (const field of USAGE_TOKEN_FIELDS) {
    if (acc.seen[field] > 0) {
      out[field] = acc.sums[field]
      if (acc.usageKnownAttempts > 0 && acc.seen[field] < acc.usageKnownAttempts) partial = true
    } else {
      out[field] = null
    }
  }
  if (withPartial) out.partial = partial
  return out
}

function summaryStage(stage) {
  const value = typeof stage === 'string' ? stage.trim().toLowerCase() : ''
  if (['write', 'generate', 'batch'].includes(value)) return 'write'
  if (['analysis', 'special-learning', 'deep-read', 'learning'].includes(value)) return 'analysis'
  if (['review', 'batch-review', 'annotation', 'deep-review'].includes(value)) return 'review'
  if (['practice'].includes(value)) return 'practice'
  if (value === 'memory') return 'memory'
  return 'other'
}

function usablePriceList(rawPrices) {
  if (!Array.isArray(rawPrices)) return []
  const out = []
  for (const item of rawPrices.slice(0, MAX_MODEL_PRICES)) {
    try {
      out.push(normalizePrice(item, out.length))
    } catch {}
  }
  return out
}

function estimateCallCost(records, rawPrices, attempts) {
  const prices = usablePriceList(rawPrices)
  if (prices.length === 0) return null
  let matchedAny = false
  let coveredAttempts = 0
  let partialSides = false
  const matchedCurrencies = new Set()
  const currencyTotals = new Map()
  for (const record of records) {
    const provider = typeof record.provider === 'string'
      ? record.provider.trim()
      : (typeof record.requested?.provider === 'string' ? record.requested.provider.trim() : '')
    const model = typeof record.model === 'string'
      ? record.model.trim()
      : (typeof record.requested?.model === 'string' ? record.requested.model.trim() : '')
    if (!provider || !model) continue
    const price = prices.find(item => item.provider === provider && item.model === model && item.unit === 'per_million_tokens')
    if (!price) continue
    matchedAny = true
    matchedCurrencies.add(price.currency)
    const usage = record.usage && typeof record.usage === 'object' ? record.usage : null
    const input = usage && Number.isFinite(usage.inputTokens) ? usage.inputTokens : null
    const output = usage && Number.isFinite(usage.outputTokens) ? usage.outputTokens : null
    if (input === null && output === null) continue
    if (input === null || output === null) partialSides = true
    coveredAttempts += 1
    const amount = (input ?? 0) * price.inputPerMillion / 1e6 + (output ?? 0) * price.outputPerMillion / 1e6
    currencyTotals.set(price.currency, (currencyTotals.get(price.currency) || 0) + amount)
  }
  if (!matchedAny) return null
  const unpricedAttempts = attempts - coveredAttempts
  const unit = 'per_million_tokens'
  const note = [
    '仅按已配置的每百万 Token 价格估算输入/输出费用，不含缓存读写、推理或其他计费项。',
    `已覆盖 ${coveredAttempts}/${attempts} 次调用；其余调用缺少匹配价格或可用输入/输出用量，未估算。`,
    ...(partialSides ? ['部分调用只有输入或输出一侧用量，仅估算已知一侧。'] : []),
  ].join('')
  const currencies = [...currencyTotals.keys()]
  if (currencies.length === 0) {
    return {
      currency: matchedCurrencies.size === 1 ? [...matchedCurrencies][0] : null,
      coveredAttempts,
      unpricedAttempts,
      unit,
      note,
    }
  }
  if (currencies.length === 1) {
    return {
      currency: currencies[0],
      amount: currencyTotals.get(currencies[0]),
      coveredAttempts,
      unpricedAttempts,
      unit,
      note,
    }
  }
  return {
    currency: null,
    byCurrency: Object.fromEntries(currencies.map(currency => [currency, currencyTotals.get(currency)])),
    coveredAttempts,
    unpricedAttempts,
    unit,
    note,
  }
}

export function summarizeModelCalls(records, { prices } = {}) {
  const groups = new Map()
  const input = Array.isArray(records) ? records : []
  input.forEach((record, index) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return
    const requestId = typeof record.requestId === 'string' ? record.requestId.trim() : ''
    const key = requestId ? `id:${requestId}` : `row:${index}`
    const group = groups.get(key)
    if (group) group.push(record)
    else groups.set(key, [record])
  })
  const canonical = [...groups.values()].map(mergeCallRecord)
  const totalsAcc = createSummaryAccumulator()
  const stageAcc = Object.fromEntries(SUMMARY_STAGES.map(stage => [stage, createSummaryAccumulator()]))
  for (const record of canonical) {
    addToSummaryAccumulator(totalsAcc, record)
    addToSummaryAccumulator(stageAcc[summaryStage(record.stage)], record)
  }
  const totals = finalizeSummaryAccumulator(totalsAcc, { withPartial: true })
  const byStage = Object.fromEntries(SUMMARY_STAGES.map(stage => [stage, finalizeSummaryAccumulator(stageAcc[stage])]))
  return {
    totals,
    byStage,
    cost: estimateCallCost(canonical, prices, totals.attempts),
  }
}

function overrideFromOptions(options) {
  if (options === undefined || options === null) return null
  if (typeof options === 'string') return options
  if (options && typeof options === 'object' && !Array.isArray(options)) {
    if (Object.prototype.hasOwnProperty.call(options, 'modelOverride')) return options.modelOverride
    if (Object.prototype.hasOwnProperty.call(options, 'override')) return options.override
  }
  return options
}

export async function listModelCatalog(llm) {
  if (!llm || typeof llm.listProviders !== 'function' || typeof llm.listModels !== 'function') {
    return {
      enumerable: false,
      providers: [],
      models: [],
      errors: [],
      reason: '当前 DSH ctx.llm 未同时提供 listProviders 与 listModels，不能枚举真实模型；不会伪造下拉选项。',
    }
  }
  let rawProviders
  try {
    rawProviders = await Promise.resolve(llm.listProviders())
  } catch (error) {
    return {
      enumerable: false,
      providers: [],
      models: [],
      errors: [{ provider: null, error: error instanceof Error ? error.message : String(error) }],
      reason: 'DSH 模型提供方枚举失败，不会伪造下拉选项。',
    }
  }
  const providers = (Array.isArray(rawProviders) ? rawProviders : [])
    .map(item => ({
      id: typeof item?.id === 'string' ? item.id : '',
      name: typeof item?.name === 'string' && item.name ? item.name : String(item?.id ?? ''),
    }))
    .filter(item => item.id)
  const models = []
  const errors = []
  for (const provider of providers.slice(0, 50)) {
    try {
      const listed = await llm.listModels(provider.id)
      for (const model of Array.isArray(listed) ? listed : []) {
        if (!model || typeof model.id !== 'string' || !model.id) continue
        models.push({
          provider: provider.id,
          id: model.id,
          name: typeof model.name === 'string' && model.name ? model.name : model.id,
          ...(typeof model.description === 'string' && model.description ? { description: model.description } : {}),
          ...(model.badge ? { badge: model.badge } : {}),
        })
        if (models.length >= 2000) break
      }
    } catch (error) {
      errors.push({ provider: provider.id, error: error instanceof Error ? error.message : String(error) })
    }
    if (models.length >= 2000) break
  }
  return {
    enumerable: true,
    providers,
    models,
    errors,
    ...(errors.length > 0 ? { reason: '部分提供方枚举失败；下拉仅展示实际返回的模型。' } : {}),
  }
}

export function createModelService({ root, getLlm, getSelection }) {
  async function currentSelection() {
    let raw
    try {
      raw = await Promise.resolve(getSelection())
    } catch (error) {
      throw new WorkshopError('llm-selection-unavailable', `无法读取 DSH 当前默认模型：${error instanceof Error ? error.message : String(error)}`)
    }
    const selection = cleanSelection(raw)
    if (!selection) throw new WorkshopError('llm-selection-unavailable', 'DSH 当前默认模型为空或格式不完整。')
    return selection
  }

  async function catalog() {
    return listModelCatalog(getLlm?.())
  }

  async function snapshot() {
    const settings = await readSettings(root)
    let current
    try {
      current = { available: true, selection: await currentSelection() }
    } catch (error) {
      current = {
        available: false,
        selection: null,
        error: error instanceof Error ? error.message : String(error),
      }
    }
    const catalogResult = await catalog()
    const usage = await getLlmUsage()
    const stageRoutes = {}
    for (const stage of ['analysis', 'plan', 'write', 'review', 'memory']) {
      try {
        stageRoutes[stage] = resolveRouteFromSettings(settings, stage, current.selection)
      } catch (error) {
        stageRoutes[stage] = {
          stage,
          provider: '',
          model: '',
          source: 'unavailable',
          error: error instanceof Error ? error.message : String(error),
        }
      }
    }
    const fallback = parseRoute(settings.routes.fallback || '', '备用模型路由')
    return {
      routeKeys: [...ROUTE_KEYS],
      stageLabels: { ...STAGE_LABELS },
      settings,
      prices: settings.prices,
      current,
      catalog: catalogResult,
      stageRoutes,
      fallback: fallback ? { ...fallback, source: 'setting' } : null,
      usage,
      fallbackPolicy: FALLBACK_POLICY,
      noBudgetGate: true,
    }
  }

  let usageLoader
  function setUsageLoader(loader) {
    usageLoader = loader
  }
  async function getLlmUsage() {
    if (typeof usageLoader !== 'function') return null
    try { return await usageLoader() } catch { return null }
  }

  return {
    root,
    readSettings: () => readSettings(root),
    saveRoutes: async patch => saveSettings(root, patch),
    currentSelection,
    catalog,
    snapshot,
    resolveRoute: async (stage, options) => {
      const override = normalizeModelOverride(overrideFromOptions(options))
      const settings = await readSettings(root)
      if (override) return resolveRouteFromSettings(settings, stage, null, override)
      return resolveRouteFromSettings(settings, stage, await currentSelection())
    },
    resolveGenerationRoutes: async (options = {}) => {
      const override = normalizeModelOverride(overrideFromOptions(options))
      const settings = await readSettings(root)
      if (override) return resolveGenerationRoutesFromSettings(settings, null, override)
      let selection = null
      let selectionError = null
      try {
        selection = await currentSelection()
      } catch (error) {
        selectionError = error
      }
      try {
        return resolveGenerationRoutesFromSettings(settings, selection)
      } catch (error) {
        if (selectionError && !settings.routes.write) {
          throw new WorkshopError('llm-selection-unavailable', `无法读取 DSH 当前默认模型：${selectionError.message}`)
        }
        throw error
      }
    },
    resolveGenerationRoutesWithSelection: async (selection, options = {}) => resolveGenerationRoutesFromSettings(await readSettings(root), selection, overrideFromOptions(options)),
    resolveModelInfo: async (provider, model) => {
      const llm = getLlm?.()
      if (!llm || typeof llm.resolveModelInfo !== 'function') return null
      try {
        const info = await llm.resolveModelInfo(provider, model)
        if (!info || typeof info !== 'object') return null
        return {
          provider,
          model,
          name: typeof info.name === 'string' ? info.name : '',
          contextWindow: Number.isFinite(info.context?.contextWindow) ? info.context.contextWindow : null,
          maxTokens: Number.isFinite(info.defaultMaxTokens) ? info.defaultMaxTokens : null,
        }
      } catch {
        return null
      }
    },
    setUsageLoader,
    getLlm: () => getLlm?.(),
    normalizeText,
  }
}
