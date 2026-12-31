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

export const SESSION_READ_FALLBACK = 'manual-paste'

/**
 * Report whether the running Host exposes the verified read-only session
 * query surface. This probe never reads a session: callers must explicitly
 * pass a chosen session id and still keep manual paste as the fallback.
 */
export function probeSessionRead(ctx) {
  const query = readService(ctx, 'sessionQuery')
  const has = name => {
    try {
      return typeof query?.[name] === 'function'
    } catch {
      return false
    }
  }
  const methods = []
  if (has('listSessions')) methods.push('listSessions')
  if (has('readSession')) methods.push('readSession')
  const supported = methods.includes('listSessions') && methods.includes('readSession')
  if (!supported) {
    return {
      capability: 'specified-session-read',
      supported: false,
      status: 'unsupported',
      code: 'unsupported',
      service: 'sessionQuery',
      methods,
      fallback: SESSION_READ_FALLBACK,
      note: '未检测到可核实的 sessionQuery.listSessions/readSession；不接入猜测性聊天读取，请由作者选择或手动粘贴讨论回复。',
    }
  }
  return {
    capability: 'specified-session-read',
    supported: true,
    status: 'supported',
    code: 'supported',
    service: 'sessionQuery',
    methods,
    fallback: SESSION_READ_FALLBACK,
    explicitSessionOnly: true,
    note: '已核实本机宿主提供 sessionQuery.listSessions/readSession（只读、按指定会话 ID）；本探测不读取任何会话，讨论回填仍保留手动粘贴回退。',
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
