/**
 * Situational craft guidance for writing prompts.
 *
 * The lines below are craft reminders, not a plot template or a word blacklist.
 * They are emitted only when the current work/chapter actually provides the
 * relevant situation (opening, calm chapter, a deferred reveal, established
 * character voices, archive style evidence, author feedback lessons...).
 */
const BASE = [
  '旁白与对白分工：旁白有叙述者的观察角度和语气；人物对白只按这个人物自己的身份、目的、所知和当时情绪来说。不要让所有角色用同一种腔调，也不要让人物替作者讲设定、总结主题或把潜台词全说出口。',
  '独立目标与选择：在场的重要人物各有自己的打算或顾虑，不必都围着主角转。让角色根据自己的目标做出选择；选择的代价和后果落到动作、关系、物件或他人的反应里，而不是由旁白宣布。',
  '因果与冲突变化：重要转折先给出可见的原因（已有的行动、信息、误解、物件或时限），再让结果发生。冲突可以升级、转移、受挫或转向，不要原地重复同一种僵持。',
  '读者信息释放：只在场景需要时给读者线索。暂缓揭晓的内容可以用人物只见一角、误读、回避或说漏来保持张力；不要用旁白直接替读者下结论。',
  '节奏与语言：按场景功能分配详略，关键动作和信息转折写具体，过场可以一句带过。用自然的口语和具体可感的动作、物件、声音；情绪能由动作、对白、沉默或细节承载时，就不直接命名。避免连续同长度句式和重复的起句习惯，但不必刻意求短段或金句。',
  '留白：人物没说尽的话、没做完的动作和场景里的停顿，往往比解释更有余味；但留白要让读者能凭已有线索理解，不是省掉必要的信息。',
]

const DIMENSION_LABELS = Object.freeze({
  fact: '事实修正',
  preference: '长期偏好',
  voice: '人物口吻',
  character: '人物',
  plot: '情节因果',
  pacing: '节奏',
  dialogue: '对白',
  description: '描写',
  style: '文风',
  other: '其他',
})

function clip(value, max) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : ''
}

export function dimensionLabel(key) {
  return DIMENSION_LABELS[key] || '其他'
}

/**
 * @param {object} input
 * @returns {string[]} guidance lines, most situational first
 */
export function buildCraftGuidance(input = {}) {
  const outline = input.chapterOutline || input.outline || {}
  const characters = Array.isArray(input.characters) ? input.characters : []
  const archiveStyle = input.archiveStyle || null
  const archiveTechniques = Array.isArray(input.archiveTechniques) ? input.archiveTechniques : []
  const feedbackLessons = Array.isArray(input.feedbackLessons) ? input.feedbackLessons : []
  const chapterOrder = Number(input.chapterOrder) || 0
  const isOpening = input.isOpening === true || chapterOrder === 1 || String(input.chapterId || '') === 'ch_001'
  const lines = []

  if (input.mode === 'continuation') {
    lines.push('续写本书：优先贴近原书的叙述距离、人物声音和叙事取舍；本书原文与档案是文风依据，人物、事件与设定不得违背已有事实。')
  }
  if (isOpening) {
    lines.push('开篇情境：尽早让读者看到主角的具体愿望、麻烦或失衡，并用一个可感知的小事件让人物行动；世界观和背景只在当下用得着时给，不要整段倾倒设定。')
  }

  const actionText = clip(outline.action, 400)
  const conflictText = clip(outline.conflict, 300)
  if (actionText || conflictText) {
    lines.push('本章已有章纲：把注意力放在人物为达成目标采取的具体行动上，并让行动带来新的局面或代价；不要用概括叙述替代人物真正做事。')
  }
  if (outline.calmChapter === true) {
    lines.push('平静章情境：作者已把它定为平静章，可以写日常、关系微调或暗流，不必强行安排反转、冲突升级或悬念钩子；变化可以是细微但真实的。')
  }
  if (clip(outline.deferredReveal, 200)) {
    lines.push(`本章暂缓揭晓：${clip(outline.deferredReveal, 300)}。可以用人物看到/听到的局部信息、误解或回避来铺垫，不要把答案直接说破。`)
  }
  if (clip(outline.readerKnown, 200)) {
    lines.push(`读者目前已知：${clip(outline.readerKnown, 300)}。让读者基于这些信息产生期待、担心或新的疑问，而不是重复他们已经知道的事实。`)
  }
  const withVoice = characters.filter(item => item && item.name).slice(0, 4).map(item => {
    const parts = []
    if (clip(item.desire, 80)) parts.push(`想要：${clip(item.desire, 80)}`)
    if (clip(item.fear, 80)) parts.push(`怕：${clip(item.fear, 80)}`)
    if (clip(item.voice, 100)) parts.push(`说话：${clip(item.voice, 100)}`)
    return parts.length ? `${item.name}（${parts.join('；')}）` : item.name
  })
  if (withVoice.length > 0) {
    lines.push(`在场人物的独立欲求与口吻：${withVoice.join('；')}。对白请按每个人的身份、目的和此刻所知来写，不要让他们替旁白做说明。`)
  }
  if (archiveStyle) {
    const evidence = [
      clip(archiveStyle.narrativeView, 120) ? `叙述视角：${clip(archiveStyle.narrativeView, 120)}` : '',
      clip(archiveStyle.narratorVoice, 160) ? `叙述者声音：${clip(archiveStyle.narratorVoice, 160)}` : '',
      clip(archiveStyle.dialogue, 160) ? `对白特色：${clip(archiveStyle.dialogue, 160)}` : '',
      clip(archiveStyle.pacing, 120) ? `叙事节奏：${clip(archiveStyle.pacing, 120)}` : '',
      clip(archiveStyle.prose, 160) ? `行文：${clip(archiveStyle.prose, 160)}` : '',
    ].filter(Boolean)
    if (evidence.length > 0) {
      lines.push(`从本书原文提炼的叙述证据（贴近它的做法，不照抄原句或人物事件；样本少时仅作弱参考）：${evidence.join('；')}。`)
    }
    if (Array.isArray(archiveStyle.motifs) && archiveStyle.motifs.length > 0) {
      lines.push(`原书常用意象（只在自然适合时取用，不要每段都放）：${archiveStyle.motifs.slice(0, 6).join('、')}。`)
    }
  }
  if (archiveTechniques.length > 0) {
    lines.push('原书有效写法（本章情境适合时才用，不必全用）：' + archiveTechniques.slice(0, 3).map(item => `${item.name}${item.practice ? `——${clip(item.practice, 160)}` : ''}`).join('；'))
  }
  if (feedbackLessons.length > 0) {
    lines.push('作者已确认的改稿经验（比一般技法优先；若与作者本次要求冲突，以本次要求为准）：' + feedbackLessons.slice(0, 4).map(item => `${item.name}${item.practice ? `——${clip(item.practice, 160)}` : ''}${item.whenToUse ? `（适用：${clip(item.whenToUse, 80)}）` : ''}${item.exceptions ? `（例外：${clip(item.exceptions, 80)}）` : ''}`).join('；'))
  }
  return lines
}

/**
 * Build the guidance block for a writing prompt. The fixed BASE lines are
 * always present; situational lines are inserted before them.
 */
export function renderCraftGuidance(input = {}) {
  const situational = buildCraftGuidance(input)
  return [...situational, ...BASE].join('\n')
}

export function craftGuidanceSummary(lines) {
  return Array.isArray(lines) ? `${lines.length} 条情境提示` : ''
}
