export function streamOptions(route, system, prompt, maxTokens, signal) {
  return {
    provider: route.provider,
    model: route.model,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    maxTokens,
    ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
    ...(signal ? { signal } : {}),
  }
}

// Keep partial usage and finish information available even if iteration throws.
export function createStreamReader() {
  const indexes = new Set()
  const stats = { textDeltas: 0, reasoningDeltas: 0, textBlocks: 0, reasoningBlocks: 0 }
  return {
    stats,
    rawUsage: null,
    finish: null,
    read(chunk) {
      if (!chunk || typeof chunk !== 'object') return
      if (chunk.type === 'usage' && chunk.usage && typeof chunk.usage === 'object') {
        this.rawUsage = { ...this.rawUsage, ...chunk.usage }
      } else if (chunk.type === 'text-delta') {
        if (Number.isInteger(chunk.index)) indexes.add(chunk.index)
        if (typeof chunk.text === 'string' && chunk.text) {
          stats.textDeltas += 1
          return chunk.text
        }
      } else if (chunk.type === 'reasoning-delta') {
        if (typeof chunk.text === 'string' && chunk.text) stats.reasoningDeltas += 1
      } else if (chunk.type === 'block-end') {
        const block = chunk.block
        if (block?.type === 'text') {
          stats.textBlocks += 1
          // Some adapters only deliver prose at block end.
          if (!indexes.has(chunk.index) && typeof block.text === 'string') return block.text
        } else if (block?.type === 'reasoning') {
          stats.reasoningBlocks += 1
        }
      } else if (chunk.type === 'finish') {
        this.finish = chunk.reason
      }
    },
  }
}
