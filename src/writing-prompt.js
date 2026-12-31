import { clampInteger, normalizeText } from './util.js'
import { renderCraftGuidance } from './craft.js'

export const SYSTEM_PROMPT = [
  '你是中文小说工作室的写手。请直接创作可读的中文小说正文。',
  '只输出正文，不要输出章节标题、提纲、说明、免责声明、元叙述或 Markdown 代码围栏。',
  '尊重已给的故事要求、章节目标和当前底稿，保持人物行动、对白与场景自然连贯，不写与设定冲突的既成事实。',
  '正式蓝图、人物卡、当前章纲和作者批准范围是硬约束：不擅自改变主线、结局或人物核心设定，不提前揭晓章纲要求暂缓揭晓的信息。',
  '原书文风只用于贴近叙述口吻、句式和节奏；选中的学徒技法是可选的写法提醒，只在适配当前场景时自然使用，不要生硬套用或提及技法名称。',
  '对白、场景和小情节可以自主设计，但人物的每个重要行动都要有动机和因果，关系变化要有可见的过程。',
  '旁白与人物对白要分开：旁白保持叙述者的观察角度，人物说话只按他自己的身份、目的、所知与当时情绪；不要让所有人用同一种腔调，也不要用对白替作者说明设定或总结主题。',
  '让在场人物各有自己的目标与选择；转折先给可见原因，选择留下代价或后果；注意读者此刻知道什么、可以暂时不说什么，用动作、细节与留白承载情绪，不堆砌同义解释。',
].join('\n')

export function renderWritingContextBlock(title, text) {
  return `【${title}】\n${text}`
}

export function writingTaskInput(input) {
  const mode = ['snippet', 'chapter', 'trial'].includes(input.mode) ? input.mode : 'chapter'
  let unit = 'chars'
  let amount = 0
  let targetChars
  if (mode === 'trial') {
    unit = ['chars', 'paragraphs', 'scenes'].includes(input.unit) ? input.unit : 'chars'
    if (unit === 'chars') {
      targetChars = clampInteger(input.targetChars ?? input.amount, 80, 6000, 600)
      amount = targetChars
    } else {
      const maxAmount = unit === 'paragraphs' ? 24 : 8
      const fallbackAmount = unit === 'paragraphs' ? 4 : 1
      amount = clampInteger(input.amount, 1, maxAmount, fallbackAmount)
      const estimate = unit === 'paragraphs' ? amount * 250 : amount * 800
      targetChars = clampInteger(input.targetChars, 80, 6000, estimate)
    }
  } else {
    targetChars = clampInteger(input.targetChars, 100, mode === 'snippet' ? 1200 : 6000, mode === 'snippet' ? 300 : 1500)
  }
  const instruction = normalizeText(input.instruction ?? '').trim()
  return { mode, unit, amount, targetChars, instruction }
}

export function buildWritingPrompt({
  work, chapter, baseText, mode, targetChars, instruction, unit, amount, planning, anchorText, continuation,
  extraBlocks, taskText, fixedSections, contextBlocks, baseSource,
}) {
  const blocks = []
  const authorText = (value, limit) => contextBlocks ? value.trim() : value.trim().slice(0, limit)
  const fixed = (key, title, text, sourceChars = text.length) => {
    const block = title ? renderWritingContextBlock(title, text) : text
    blocks.push(block)
    if (fixedSections) fixedSections.push({ key, title, text, chars: block.length + 2, sourceChars })
  }
  fixed('work', '作品', `《${work.title}》${work.author ? `，作者：${work.author}` : ''}`)
  if (work.synopsis?.trim()) fixed('synopsis', '简介', authorText(work.synopsis, 3000))
  if (work.storyRequirements?.trim()) fixed('storyRequirements', '故事要求 / 灵感', authorText(work.storyRequirements, 6000))
  if (work.notes?.trim()) fixed('workNotes', '作品资料与补充设定', authorText(work.notes, 6000))
  if (planning) {
    const named = entries => entries.filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([label, value]) => `${label}：${value.trim()}`).join('\n')
    if (planning.mode) blocks.push(`【创作模式】${planning.mode === 'continuation' ? '续写已有小说' : '原创小说'}`)
    const positioning = named([
      ['作品定位', planning.positioning?.genre],
      ['目标读者', planning.positioning?.targetReaders],
      ['基调', planning.positioning?.tone],
      ['主题', planning.positioning?.themes],
      ['读者体验', planning.positioning?.readerExperience],
      ['主角追求', planning.positioning?.protagonistPursuit],
      ['核心矛盾', planning.positioning?.coreConflict],
      ['结局倾向', planning.positioning?.endingTendency],
      ['一句话故事', planning.positioning?.logline],
      ['创作方向补充', planning.positioning?.notes],
    ])
    if (positioning) fixed('positioning', '已确认的创作方向（作者认可，不得改变）', `${positioning}`)
    const world = named([
      ['世界观与时代背景', planning.world?.setting],
      ['世界硬规则', planning.world?.rules],
      ['地点', planning.world?.locations],
      ['势力与阵营', planning.world?.factions],
      ['能力体系', planning.world?.abilities],
      ['重要物品', planning.world?.items],
      ['历史与成因', planning.world?.history],
      ['世界观补充', planning.world?.notes],
      ...((Array.isArray(planning.world?.custom) ? planning.world.custom : [])
        .map(item => [item?.title, item?.content]).filter(([label, value]) => label && value)),
    ])
    if (world) fixed('world', '已确认的世界观', `${world}`)
    if (Array.isArray(planning.characters) && planning.characters.length > 0) {
      const chars = planning.characters.map(character => {
        const parts = [
          ['身份', character.identity], ['所处位置', character.role], ['欲望', character.desire], ['需要', character.need],
          ['恐惧', character.fear], ['缺陷', character.flaw], ['成长弧', character.arc], ['语言习惯与口吻', character.voice],
          ['关系', character.relationships], ['秘密 / 暂缓揭晓', character.secrets], ['人物补充', character.notes],
        ].filter(([, value]) => typeof value === 'string' && value.trim()).map(([label, value]) => `${label}：${value.trim()}`)
        return `· ${character.name}${parts.length ? `\n  ${parts.join('；')}` : ''}`
      }).join('\n')
      fixed('characters', '已确认的人物（作者创作计划，不是已发生事实；成长弧、秘密与人物设定不得自动当作角色已知）', `${chars}`)
    }
    const outline = named([
      ['故事内核', planning.outline?.logline],
      ['主线', planning.outline?.mainline],
      ['结局', planning.outline?.ending],
      ['计划总章数', planning.outline?.plannedChapters ? String(planning.outline.plannedChapters) : ''],
      ['预计剩余章数', planning.outline?.remainingChapters ? String(planning.outline.remainingChapters) : ''],
      ['总纲补充', planning.outline?.notes],
    ])
    if (outline) fixed('outline', '正式总纲', `${outline}`)
    if (Array.isArray(planning.volumes) && planning.volumes.length > 0) {
      fixed('volumes', '相关卷纲', `${planning.volumes.map(volume => `· 第${volume.order || '?'}卷《${volume.title}》${volume.startChapter ? `（第${volume.startChapter}–${volume.endChapter || '?'}章）` : ''}${volume.summary ? `：${volume.summary}` : ''}${volume.conflict ? ` 核心冲突：${volume.conflict}` : ''}${volume.arc ? ` 卷内变化：${volume.arc}` : ''}${volume.ending ? ` 卷末走向：${volume.ending}` : ''}`).join('\n')}`)
    }
    if (planning.chapterOutline) {
      const co = planning.chapterOutline
      const chapterPlan = named([
        ['章节标题', co.title], ['本章概要', co.summary], ['本章目标', co.goal], ['人物行动', co.action],
        ['行动动机', co.motivation], ['核心冲突', co.conflict], ['因果链', co.causality], ['关系变化与张力', co.relationships],
        ['读者已知', co.readerKnown], ['暂缓揭晓', co.deferredReveal], ['必要承接', co.continuity], ['章内约束', co.constraints],
        ['本章性质', co.calmChapter ? '平静章 / 自然发展，不强制安排反转' : ''], ['章纲补充', co.notes],
      ])
      if (chapterPlan) fixed('chapterOutline', '已确认的本章章纲（作者计划与写作约束，不是已发生事实；正文揭示以有效前章记忆为准）', `${chapterPlan}`)
    }
    // One unified guidance block: context assembly already computes
    // planning.craftGuidance from renderCraftGuidance; direct callers that only
    // bring chapterOutline/sceneBrief get the same rendering (and never a
    // second copy of the same brief).
    const providedGuidance = Array.isArray(planning.craftGuidance) ? planning.craftGuidance.join('\n') : planning.craftGuidance
    const craftGuidance = typeof providedGuidance === 'string'
      ? providedGuidance
      : (planning.sceneBrief || planning.chapterOutline
          ? renderCraftGuidance({ ...planning, chapterOutline: planning.chapterOutline || {}, sceneBrief: planning.sceneBrief || null })
          : '')
    if (craftGuidance) {
      fixed('craftGuidance', '本章写作工艺提示（按本章情境给出，不是固定情节模板或词汇清单；与作者本次要求冲突时以本次要求为准）', `${craftGuidance}`)
    }
    if (contextBlocks && planning.sceneHint) {
      const hints = named([['行动', planning.sceneHint.action], ['阻力', planning.sceneHint.resistance], ['后果', planning.sceneHint.consequence]])
      if (hints) fixed('sceneHint', '作者为本章填写的情境提示', hints)
    }
    if (planning.approval) {
      fixed('approval', '作者已批准的章节范围与关键约束', `${planning.approval.chapterIds.join('、')}${planning.approval.constraints ? `\n关键约束：${planning.approval.constraints}` : ''}`)
    }
    if (planning.archiveStyle) {
      const style = planning.archiveStyle
      const lines = named([
        ['叙述视角', style.narrativeView], ['叙述者声音', style.narratorVoice], ['对白特色', style.dialogue],
        ['叙事节奏', style.pacing], ['行文风格', style.prose],
        ['常用意象', (style.motifs || []).join('、')], ['应避免', (style.avoid || []).join('；')],
      ])
      if (lines) fixed('archiveStyle', '原书文风档案（学习其叙述方式，不照抄原句或人物事件）', `${lines}${style.lowSample ? `\n（样本偏少，仅作弱参考：${style.fingerprintNote || '置信度低'}）` : ''}`)
    }
    // Direct blueprint-only callers (without the context service) still keep
    // the author's explicit picks. Context assembly marks planning with
    // selectedTechniques and injects one unified, budget-aware section instead.
    if (!contextBlocks && !Array.isArray(planning.selectedTechniques) && Array.isArray(planning.selectedKnowledge) && planning.selectedKnowledge.length > 0) {
      blocks.push(`【作者本次手选的学徒写法（适合时自然使用，不必全用）】\n${planning.selectedKnowledge.map(item => `· ${item.name}（${item.dimension || '其他'}）：${item.practice}${item.whenToUse ? ` 适用：${item.whenToUse}` : ''}${item.exceptions ? ` 例外：${item.exceptions}` : ''}`).join('\n')}`)
    }
    if (planning.recentText?.trim()) {
      const label = planning.recentChapter ? `${planning.recentChapter.title}（${[planning.recentChapter.id, planning.recentChapter.versionId].filter(Boolean).join('/')}）` : '前文章节'
      fixed('recentText', `前文结尾（${label}，用于承接语气、人物状态与悬念）`, planning.recentText.trim().slice(-2200), planning.recentChapter?.sourceChars ?? planning.recentText.trim().length)
    }
  }
  const retrievedBlocks = contextBlocks || planning?.retrievedBlocks
  if (Array.isArray(retrievedBlocks)) {
    for (const block of retrievedBlocks) {
      if (block?.title?.trim() && block?.text?.trim()) blocks.push(renderWritingContextBlock(block.title, block.text))
    }
  }
  blocks.push(`【当前章节】${chapter.title}`)
  if (chapter.goal?.trim()) fixed('chapterGoal', '作者已确认的章节目标', authorText(chapter.goal, 4000))
  if (baseSource && (baseSource.versionId || planning?.anchorTrialId)) {
    const anchorId = anchorText?.trim() ? [planning?.anchorTrialId, planning?.anchorVersionId].filter(Boolean).join('/') : baseSource.versionId
    if (anchorId) fixed('versionAnchor', '本章承接版本', `${chapter.id}/${anchorId}`)
  }
  if (baseText?.trim() && !anchorText?.trim()) {
    fixed('baseText', '当前底稿（原文或作者选中的版本，供承接与参考，不要照抄）', normalizeText(baseText).slice(-6000), normalizeText(baseText).length)
  }
  if (anchorText?.trim()) {
    fixed('trialAnchor', '作者已确认的试写开头（将原样保留在正文最前面，不要复述、摘要或改写）', `${normalizeText(anchorText).trim()}`)
  }
  if (instruction?.trim()) fixed('instruction', '本次写作补充要求', authorText(instruction, 2500))
  if (Array.isArray(extraBlocks)) {
    for (const block of extraBlocks) {
      if (typeof block === 'string' && block.trim()) blocks.push(block.trim())
    }
  }
  const lengthText = unit === 'paragraphs'
    ? `约 ${amount} 个自然段（约 ${targetChars} 字）`
    : unit === 'scenes'
      ? `约 ${amount} 个连续场景（约 ${targetChars} 字）`
      : `约 ${targetChars} 字`
  if (typeof taskText === 'string' && taskText.trim()) {
    blocks.push(`【任务】${taskText.trim()}`)
  } else if (mode === 'snippet') {
    blocks.push(`【任务】写一个约 ${targetChars} 字的中文小说短片段，围绕当前章节目标推进一个小场景，结尾自然收束。只输出片段正文。`)
  } else if (mode === 'trial') {
    blocks.push(`【任务】写一段${lengthText}的中文小说试写，用于让作者检验本章的方向、人物口吻与氛围。可以是一个未写完的场景或片段，但要自然推进本章的行动与冲突，结尾停在合适的画面或句子上。只输出试写正文，不要输出章节标题、提纲、解释或说明。`)
  } else if (anchorText?.trim()) {
    blocks.push(`【任务】作者已确认上面的试写开头并将其作为本章正文起点。请从中断处自然续写，写约 ${targetChars} 字的新内容，直到把这一章续完；不得重复、删改或概括已有开头，不得输出章节标题或说明，只输出紧接着开头的续写正文。`)
  } else if (continuation) {
    blocks.push(`【任务】请从当前底稿的最后一句自然续写，写约 ${targetChars} 字新内容，承接已有情节、人物状态与语气；不得重复、删改或概括已写部分，不要输出章节标题或说明，只输出紧接着底稿的续写正文。`)
  } else {
    blocks.push(`【任务】写一章约 ${targetChars} 字的中文小说候选正文，围绕当前章节目标形成完整的一幕或一章。只输出正文，不要输出章节标题，不要附加说明。`)
  }
  return blocks.join('\n\n')
}
