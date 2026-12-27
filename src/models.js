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

export function defaultSettings() {
  return {
    version: 1,
    routes: Object.fromEntries(ROUTE_KEYS.map(key => [key, ''])),
    updatedAt: null,
  }
}

function settingsPath(root) {
  return join(root, 'settings.json')
}

export async function readSettings(root) {
  const raw = await readJson(settingsPath(root), null)
  const settings = defaultSettings()
  if (raw && typeof raw === 'object') {
    if (raw.routes && typeof raw.routes === 'object') {
      for (const key of ROUTE_KEYS) {
        if (typeof raw.routes[key] === 'string') settings.routes[key] = raw.routes[key]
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

export async function saveSettings(root, patch = {}) {
  const current = await readSettings(root)
  const incoming = patch && typeof patch.routes === 'object' && patch.routes !== null ? patch.routes : patch
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    throw new WorkshopError('invalid-settings', '模型设置必须是对象。')
  }
  for (const key of Object.keys(incoming)) {
    if (!ROUTE_KEYS.includes(key)) throw new WorkshopError('invalid-settings', `未知的模型路由字段：${key}`)
    current.routes[key] = normalizeRouteInput(incoming[key])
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
export function resolveRouteFromSettings(settings, stage, currentSelection) {
  if (!['analysis', 'plan', 'write', 'review', 'memory'].includes(stage)) {
    throw new WorkshopError('invalid-stage', `未知模型路由阶段：${stage}`)
  }
  const configured = parseRoute(settings?.routes?.[stage] || '', `${STAGE_LABELS[stage] || stage}路由`)
  if (configured) return { ...configured, source: 'setting', stage }
  const selection = cleanSelection(currentSelection)
  if (!selection) {
    throw new WorkshopError('llm-selection-unavailable', '无法读取 DSH 当前默认模型；请检查 DSH 模型设置，或为本阶段显式配置一个模型。')
  }
  return { ...selection, source: 'dsh-current', stage }
}

export function resolveGenerationRoutesFromSettings(settings, currentSelection) {
  const primary = resolveRouteFromSettings(settings, 'write', currentSelection)
  const fallback = parseRoute(settings?.routes?.fallback || '', '备用模型路由')
  const usableFallback = fallback && !(fallback.provider === primary.provider && fallback.model === primary.model)
    ? { ...fallback, source: 'fallback-setting', stage: 'fallback' }
    : null
  return { primary, fallback: usableFallback }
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
    resolveRoute: async stage => resolveRouteFromSettings(await readSettings(root), stage, await currentSelection()),
    resolveGenerationRoutes: async () => {
      const settings = await readSettings(root)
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
    resolveGenerationRoutesWithSelection: async selection => resolveGenerationRoutesFromSettings(await readSettings(root), selection),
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
