export class WorkshopError extends Error {
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'WorkshopError'
    this.code = code
    this.details = details && typeof details === 'object' ? details : {}
  }
}

export function errorInfo(error) {
  if (error instanceof WorkshopError) {
    return {
      code: error.code,
      message: error.message,
      ...(Object.keys(error.details).length > 0 ? { details: error.details } : {}),
    }
  }
  return {
    code: 'internal-error',
    message: error instanceof Error ? error.message : String(error),
  }
}

export function errorText(error, fallback = '未知错误') {
  if (!error) return fallback
  if (typeof error === 'string') return error
  const message = error.message || error.error || error.code
  return typeof message === 'string' && message.trim() ? message : fallback
}
