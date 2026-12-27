/**
 * DSH runtime compatibility helpers.
 *
 * DSH is pre-1.0 and has changed service names and signatures between
 * releases. The plugin manifest deliberately declares no engines.dsh gate
 * (see package.json): a DSH version bump should never block the bundle.
 * Instead every DSH surface is resolved and feature-checked at runtime, and
 * failures are reported as degradable issues rather than thrown while loading.
 */

/** Read a Cordis service without declaring a hard `inject` dependency. */
export function readService(ctx, name) {
  if (!ctx) return undefined
  try {
    if (typeof ctx.reflect?.get === 'function') {
      const value = ctx.reflect.get(name, true)
      if (value !== undefined) return value
    }
  } catch {}
  try {
    return ctx[name]
  } catch {
    return undefined
  }
}

/** Collect non-fatal DSH incompatibilities so the panel can surface them. */
export function createCompatTracker() {
  const issues = []
  return {
    issue(surface, message) {
      if (issues.some(item => item.surface === surface)) return
      issues.push({ surface, message })
      console.warn(`[novel-workshop] DSH 接口不可用（${surface}）：${message}`)
    },
    snapshot() {
      return { ok: issues.length === 0, issues: issues.map(item => ({ ...item })) }
    },
  }
}

export function errorText(error, fallback = '未知错误') {
  if (!error) return fallback
  if (typeof error === 'string') return error
  return error.message || error.error || fallback
}

/**
 * Run callback with the named service(s). When any service is not available
 * yet, wait through Cordis' `ctx.inject` (which re-runs the callback if the
 * service is later replaced). Pass an array to wait for several services
 * together; the callback then receives each one in order. Without Cordis'
 * inject helper the callback still runs once so the caller can record a
 * degradation issue.
 */
export function whenService(ctx, name, callback) {
  const names = Array.isArray(name) ? name : [name]
  const services = names.map(item => readService(ctx, item))
  if (services.every(service => service !== undefined)) return callback(ctx, ...services)
  if (typeof ctx?.inject === 'function') {
    try {
      return ctx.inject(names, inner => callback(inner, ...names.map(item => readService(inner, item))))
    } catch (error) {
      console.warn(`[novel-workshop] 无法等待 DSH 服务 ${names.join(', ')}：`, error)
      return undefined
    }
  }
  return callback(ctx, ...services)
}
