/**
 * 文风指纹：复用已固定版本的 Renwei 指纹实现（MIT，见
 * vendor/renwei/PROVENANCE.md）。只做客观指标描述，不作 AI 腔判定，也不阻断写作。
 */
import { fingerprint } from '../vendor/renwei/skills/renwei-style/scripts/lib/fingerprint.mjs'

export const RENWEI_FINGERPRINT_SOURCE = Object.freeze({
  repository: 'https://github.com/MAXCUK/renwei',
  commit: '476dc23138bee549df2fac3f76484552b59a8e57',
  license: 'MIT',
  scope: '只计算文风指标作作者参考；低样本置信度会如实标注，不用于自动判定或阻塞。',
})

export const RENWEI_MIN_SAMPLE_HAN = 1500

export function computeStyleFingerprint(texts) {
  const list = (Array.isArray(texts) ? texts : [texts]).filter(item => typeof item === 'string' && item.trim())
  if (list.length === 0) {
    return { available: false, reason: '没有可计算文风指纹的已分析章节正文。' }
  }
  try {
    // Keep the computation bounded for long books: sample evenly across the
    // provided texts rather than feeding a million characters.
    let budget = 300000
    const perText = Math.max(2000, Math.floor(budget / list.length))
    const sampled = []
    for (const text of list) {
      if (text.length <= perText) sampled.push(text)
      else {
        const head = text.slice(0, Math.floor(perText * 0.6))
        const tail = text.slice(text.length - Math.floor(perText * 0.4))
        sampled.push(`${head}\n${tail}`)
      }
    }
    const metrics = fingerprint(sampled, list.map((_, index) => `ch_${index + 1}`))
    const lowSample = metrics.han < RENWEI_MIN_SAMPLE_HAN
    return {
      available: true,
      source: RENWEI_FINGERPRINT_SOURCE,
      texts: list.length,
      metrics,
      lowSample,
      note: lowSample
        ? `样本 ${metrics.han} 汉字，低于上游建议的 ${RENWEI_MIN_SAMPLE_HAN}；指标仅供参考，置信度低。`
        : '仅作客观文风描述；不代表质量评分，不用于阻断或自动改写。',
    }
  } catch (error) {
    return { available: false, reason: `Renwei 指纹计算失败：${error instanceof Error ? error.message : String(error)}` }
  }
}
