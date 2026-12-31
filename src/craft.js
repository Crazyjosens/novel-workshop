/**
 * Situational craft guidance for writing prompts.
 *
 * The lines below are craft reminders, not a plot template or a word blacklist.
 * They are emitted only when the current work/chapter actually provides the
 * relevant situation (opening, calm chapter, a deferred reveal, established
 * character voices, archive style evidence, author feedback lessons...).
 *
 * buildSceneBrief separates "what the author wants to happen" from "what each
 * character believes they can get and what it may cost them" (IPOCL-inspired,
 * evidence-based, no planner/model call). Missing motivation is left as a gap
 * with at most one clearly-labelled optional explanation.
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

const SCENE_FIELDS = Object.freeze(['action', 'resistance', 'consequence'])
const SCENE_HINT_TEXT_LIMIT = 1500
const HINT_LABELS = Object.freeze({ action: '行动', resistance: '阻力', consequence: '后果' })
const GAP_TRIGGER_RE = /(泄露|泄密|透露|告密|说出|告知|坦白|供出|出卖|拒绝|回绝|推辞|反对|阻拦|阻止|劝说|说服|请求|求助|求援|推动|促成|迫使|催促|逼迫)/
const PURPOSE_WITH_VERB_RE = /为了?([^，。；,;]{2,30}?)(?=而|去|来|拒绝|回绝|推辞|不|泄露|泄密|透露|告密|说出|告知|坦白|供出|出卖|反对|阻拦|阻止|劝|说服|请求|求助|推动|促成|迫使|催|逼)/
const PURPOSE_FOR_RE = /为了([^，。；,;]{2,40})/
const PURPOSE_BECAUSE_RE = /(?:因为|由于|只因)([^，。；,;]{2,40}?)(?=而|去|来|所以|才|便|就|拒绝|回绝|推辞|泄露|透露|告密|说出|告知|反对|阻拦|阻止|劝|请求|求助|推动|促成|迫使|催|逼|$)/
const SILENCE_RE = /(沉默|不语|没说话|没有说话|一言不发|沉默以对|说不出|咽下|没有开口|不开口)/
const DIALOGUE_SIGNAL_RE = /(对白|对话|说|问|回答|答|谈|劝|吵|争论|质问|沉默|开口|告诉|解释|请求|拒绝|重逢|见面|告别|道歉)/

function clip(value, max) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : ''
}

function asText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function uniqueParts(parts) {
  const out = []
  for (const raw of parts) {
    const part = typeof raw === 'string' ? raw.trim() : ''
    if (!part) continue
    if (out.some(existing => existing === part || existing.includes(part) || part.includes(existing))) continue
    out.push(part)
  }
  return out
}

function joinUnique(parts, max, separator = '；') {
  return clip(uniqueParts(parts).join(separator), max)
}

function splitSentences(value, max = 900) {
  const source = clip(typeof value === 'string' ? value : '', max)
  if (!source) return []
  return source.split(/[。；;！!？?\n]+/).map(item => item.trim()).filter(Boolean)
}

function collectSentences(fields) {
  const out = []
  for (const field of fields) {
    for (const sentence of splitSentences(field)) {
      if (!out.includes(sentence)) out.push(sentence)
    }
  }
  return out
}

function mentions(text, tokens) {
  if (!text) return false
  return tokens.some(token => text.includes(token))
}

function firstMentionClause(fields, tokens) {
  for (const sentence of collectSentences(fields)) {
    if (mentions(sentence, tokens)) return sentence
  }
  return ''
}

function actorNameOfSentence(sentence, roster) {
  let actor = ''
  let earliest = Number.POSITIVE_INFINITY
  for (const entry of roster) {
    for (const token of characterTokens(entry)) {
      const index = sentence.indexOf(token)
      if (index >= 0 && index < earliest) {
        actor = entry.name
        earliest = index
      }
    }
  }
  return actor
}

function characterTokens(entry) {
  const raw = [entry?.name, entry?.plan?.name, entry?.snapshot?.name]
  for (const source of [entry?.plan?.aliases, entry?.snapshot?.aliases]) {
    if (Array.isArray(source)) raw.push(...source)
    else if (typeof source === 'string') raw.push(...source.split(/[，,、;；\s]+/))
  }
  return [...new Set(raw.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim()))]
}

function fieldValue(source, key) {
  if (!source || typeof source !== 'object') return ''
  const direct = source[key]
  if (typeof direct === 'string' && direct.trim()) return direct.trim()
  const nested = source.fields?.[key]
  if (typeof nested === 'string' && nested.trim()) return nested.trim()
  if (nested && typeof nested === 'object' && nested.status === 'recorded' && typeof nested.value === 'string' && nested.value.trim()) {
    return nested.value.trim()
  }
  return ''
}

function itemTexts(value, limit = 4, max = 70) {
  const list = Array.isArray(value) ? value : []
  const out = []
  for (const item of list) {
    const raw = typeof item === 'string' ? item : (item && typeof item === 'object' ? (item.fact ?? item.text ?? item.claim ?? '') : '')
    const text = clip(String(raw ?? ''), max)
    if (!text) continue
    if (out.some(existing => existing.includes(text) || text.includes(existing))) continue
    out.push(text)
    if (out.length >= limit) break
  }
  return out
}

function extractPurpose(sentence) {
  const text = clip(sentence, 300)
  if (!text) return ''
  for (const pattern of [PURPOSE_WITH_VERB_RE, PURPOSE_FOR_RE, PURPOSE_BECAUSE_RE]) {
    const match = text.match(pattern)
    if (match && match[1]) {
      const value = clip(match[1].replace(/^了/, ''), 60)
      if (value) return value
    }
  }
  return ''
}

function resolveRoster(characters, snapshots) {
  const planByName = new Map()
  for (const item of Array.isArray(characters) ? characters : []) {
    if (!item || typeof item.name !== 'string' || !item.name.trim()) continue
    if (!planByName.has(item.name.trim())) planByName.set(item.name.trim(), item)
  }
  const snapshotByName = new Map()
  for (const item of Array.isArray(snapshots) ? snapshots : []) {
    if (!item || typeof item.name !== 'string' || !item.name.trim()) continue
    if (item.placeholder) continue
    if (!snapshotByName.has(item.name.trim())) snapshotByName.set(item.name.trim(), item)
  }
  return [...new Set([...planByName.keys(), ...snapshotByName.keys()])]
    .map(name => ({ name, plan: planByName.get(name) || null, snapshot: snapshotByName.get(name) || null }))
}

function snapshotBeliefs(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return ''
  const parts = []
  const known = itemTexts(snapshot.knownFacts, 4, 70)
  const beliefs = itemTexts(snapshot.activeBeliefs, 4, 70)
  const secrets = itemTexts(snapshot.secrets, 3, 60)
  if (known.length) parts.push(`已知：${known.join('、')}`)
  else {
    const legacy = fieldValue(snapshot, 'knowledge')
    if (legacy) parts.push(`已知（记录）：${clip(legacy, 120)}`)
  }
  if (beliefs.length) parts.push(`误信/猜测：${beliefs.join('、')}`)
  if (secrets.length) parts.push(`刻意隐瞒：${secrets.join('、')}`)
  if (snapshot.needsVerification) parts.push('含旧版本或待核记录，不当作确定事实')
  if (snapshot.ambiguous) parts.push('姓名或别名有歧义待确认')
  return clip(parts.join('；'), 300)
}

function optionalExplanation(entry, objectiveFacts) {
  const plan = entry?.plan || {}
  const desire = clip(plan.desire, 80)
  const need = clip(plan.need, 80)
  const fear = clip(plan.fear, 80)
  const relationships = clip(plan.relationships, 80)
  const snapshotGoal = fieldValue(entry?.snapshot, 'goal')
  const candidates = []
  if (desire) candidates.push(`可能出于想${desire}`)
  if (need) candidates.push(`可能出于需要${need}`)
  if (fear) candidates.push(`可能为了避开所怕的「${fear}」`)
  if (relationships) candidates.push(`可能受现有关系影响（${relationships}）`)
  if (snapshotGoal) candidates.push(`可能延续前章目标（${snapshotGoal}）`)
  const fact = (Array.isArray(objectiveFacts) ? objectiveFacts : [])
    .map(item => clip(typeof item === 'string' ? item : (item?.text || item?.fact || ''), 60))
    .find(Boolean)
  if (fact) candidates.push(`可能与已有事实「${fact}」有关`)
  const first = candidates.find(Boolean)
  if (!first) return ''
  return `仅为可选解释，未确认、不是设定：${first}。`
}

function isSceneBrief(value) {
  return Boolean(value && typeof value === 'object' && value.editable && typeof value.editable === 'object' && Array.isArray(value.lines))
}

/**
 * Build an evidence-based scene brief for the current chapter.
 * Pure function: deterministic, no I/O, no model calls. Missing evidence stays
 * empty; inferred editable fields are labelled as suggestions in `derived`.
 */
export function buildSceneBrief(input = {}) {
  const source = input && typeof input === 'object' ? input : {}
  if (isSceneBrief(source.sceneBrief)) return source.sceneBrief
  const memoryInBlocks = source.memoryInBlocks === true
  const outline = source.chapterOutline || source.outline || {}
  const hintSource = source.sceneHint && typeof source.sceneHint === 'object' ? source.sceneHint : {}
  const sceneHint = {
    action: asText(hintSource.action, SCENE_HINT_TEXT_LIMIT),
    resistance: asText(hintSource.resistance, SCENE_HINT_TEXT_LIMIT),
    consequence: asText(hintSource.consequence, SCENE_HINT_TEXT_LIMIT),
  }
  const instruction = clip(typeof source.instruction === 'string' ? source.instruction : '', 800)
  const chapterGoal = clip(typeof source.chapterGoal === 'string' ? source.chapterGoal : (outline.goal || ''), 600)
  const characters = Array.isArray(source.characters) ? source.characters : []
  const snapshots = Array.isArray(source.characterSnapshots) ? source.characterSnapshots : []
  const objectiveFacts = Array.isArray(source.objectiveFacts) ? source.objectiveFacts : []
  const readerKnown = Array.isArray(source.readerKnown) ? source.readerKnown : []
  const chapterOrder = Number(source.chapterOrder) || 0
  const isOpening = source.isOpening === true || chapterOrder === 1 || String(source.chapterId || '') === 'ch_001'
  const calmChapter = outline.calmChapter === true
  const hintFilled = SCENE_FIELDS.filter(key => sceneHint[key])
  const derivedAction = clip(outline.action || outline.goal || chapterGoal || outline.summary || '', 600)
  const derivedResistance = clip(outline.conflict || '', 600)
  const derivedConsequence = clip(outline.causality || '', 600)
  const editable = {
    action: sceneHint.action || derivedAction,
    resistance: sceneHint.resistance || derivedResistance,
    consequence: sceneHint.consequence || derivedConsequence,
  }
  const inferredFields = SCENE_FIELDS.filter(key => !sceneHint[key] && editable[key])
  const actionSource = sceneHint.action ? 'author-hint' : (outline.action ? 'chapter-outline' : (outline.goal || chapterGoal ? 'chapter-goal' : (outline.summary ? 'chapter-summary' : 'none')))
  const resistanceSource = sceneHint.resistance ? 'author-hint' : (outline.conflict ? 'chapter-outline' : 'none')
  const consequenceSource = sceneHint.consequence ? 'author-hint' : (outline.causality ? 'chapter-outline' : 'none')

  const goalText = clip(chapterGoal || outline.goal || '', 300)
  const outlineAction = clip(outline.action || '', 400)
  let authorIntent = ''
  if (goalText && outlineAction && !goalText.includes(outlineAction)) authorIntent = clip(`${goalText}；本章行动：${outlineAction}`, 700)
  else authorIntent = joinUnique([
    goalText || outlineAction,
    !goalText && !outlineAction ? (clip(outline.summary || '', 400) || sceneHint.action || instruction) : '',
  ], 700)

  const focusText = [
    outline.title, outline.summary, outline.goal, chapterGoal, outline.action, outline.motivation, outline.conflict,
    outline.causality, outline.relationships, outline.readerKnown, outline.deferredReveal, outline.continuity,
    outline.constraints, outline.notes, sceneHint.action, sceneHint.resistance, sceneHint.consequence, instruction,
  ].filter(value => typeof value === 'string' && value.trim()).join('\n')

  const roster = resolveRoster(characters, snapshots)
  let selected = roster.filter(entry => mentions(focusText, characterTokens(entry)))
  if (selected.length === 0) selected = roster.filter(entry => entry.plan || entry.snapshot).slice(0, 3)
  else selected = selected.slice(0, 5)

  const allGoals = []
  const allGaps = []
  const secretNotes = []
  const actionSentences = collectSentences([outline.action, sceneHint.action, instruction, outline.summary])
  const goalSentences = collectSentences([chapterGoal, outline.goal])
  const actorClauseFrom = (sentences, entry, tokens) => {
    for (const sentence of sentences) {
      if (!mentions(sentence, tokens)) continue
      if (actorNameOfSentence(sentence, roster) === entry.name) return sentence
    }
    return ''
  }
  for (const entry of selected) {
    const tokens = characterTokens(entry)
    const plan = entry.plan || {}
    const snapshot = entry.snapshot || null
    // Attribute an action/goal to the character who is the grammatical subject
    // (earliest mentioned name) in the sentence, not to everyone named in it.
    const actionClause = actorClauseFrom(actionSentences, entry, tokens)
    const goalClause = actorClauseFrom(goalSentences, entry, tokens)
    const consequenceClause = firstMentionClause([outline.causality, outline.relationships, sceneHint.consequence], tokens)
    const relationClause = firstMentionClause([outline.relationships], tokens)
    let motivationClause = ''
    for (const sentence of collectSentences([outline.motivation])) {
      if (!mentions(sentence, tokens)) continue
      const actor = actorNameOfSentence(sentence, roster)
      if (!actor || actor === entry.name) { motivationClause = sentence; break }
    }
    if (!motivationClause) {
      for (const sentence of collectSentences([outline.motivation])) {
        const mentionsAnyone = roster.some(other => mentions(sentence, characterTokens(other)))
        if (!mentionsAnyone) { motivationClause = sentence; break }
      }
    }
    const needClause = actionClause || goalClause
    const purpose = extractPurpose(needClause)
    const snapshotGoal = clip(fieldValue(snapshot, 'goal'), 120)
    const planDesire = clip(plan.desire, 120)
    const planNeed = clip(plan.need, 120)
    const planFear = clip(plan.fear, 100)
    const planRelationships = clip(plan.relationships, 160)
    const planSecrets = clip(plan.secrets, 140)

    let wants = joinUnique([purpose, memoryInBlocks ? '' : snapshotGoal, planDesire], 240)
    if (!wants) wants = clip(actionClause || goalClause, 160)
    const whyParts = []
    if (purpose) whyParts.push(purpose)
    if (motivationClause) whyParts.push(motivationClause)
    if (whyParts.length === 0) {
      if (planNeed) whyParts.push(`人物计划中的需要：${clip(planNeed, 100)}`)
      else if (planDesire && !wants.includes(clip(planDesire, 120)) && !clip(planDesire, 120).includes(wants)) whyParts.push(`人物计划中的欲望：${clip(planDesire, 100)}`)
      else if (!memoryInBlocks && snapshotGoal && !wants.includes(clip(snapshotGoal, 120)) && !clip(snapshotGoal, 120).includes(wants)) whyParts.push(`延续前章目标：${clip(snapshotGoal, 100)}`)
      else if (planFear) whyParts.push(`人物计划中的恐惧：${clip(planFear, 100)}`)
    }
    const why = joinUnique(whyParts, 240)

    const believes = memoryInBlocks ? '' : snapshotBeliefs(snapshot)
    const costParts = []
    if (consequenceClause) costParts.push(consequenceClause)
    if (relationClause) costParts.push(`关系影响：${relationClause}`)
    const affectVerb = /(拒绝|回绝|推辞|反对|阻拦|阻止|泄露|泄密|透露|告密|出卖)/
    if (costParts.length === 0 && needClause && affectVerb.test(needClause)) {
      const others = roster
        .filter(other => other.name !== entry.name && mentions(needClause, characterTokens(other)))
        .map(other => other.name)
      if (others.length === 0) {
        const generic = needClause.match(/(主角|男主|女主|对方|师父|父亲|母亲|亲人|朋友|上司|同事)/g)
        if (generic) others.push(...new Set(generic))
      }
      if (others.length > 0) {
        const refusing = /(拒绝|回绝|推辞|反对|阻拦|阻止)/.test(needClause)
        costParts.push(refusing
          ? `拒绝或阻拦${others.join('、')}可能影响与${others.join('、')}的关系或信任（由章纲行动推断）`
          : `向${others.join('、')}泄露或告密可能影响与${others.join('、')}的关系或信任（由章纲行动推断）`)
      }
    }
    if (costParts.length === 0) {
      if (planFear) costParts.push(`人物计划中的恐惧（仅作代价推断依据）：${clip(planFear, 90)}`)
      else if (sceneHint.consequence) costParts.push(`作者提示的后果：${clip(sceneHint.consequence, 110)}`)
    }
    const cost = joinUnique(costParts, 260)

    if (wants || why || believes || cost) {
      const basisParts = []
      if (actionClause) basisParts.push(`章纲行动「${clip(actionClause, 70)}」`)
      if (goalClause) basisParts.push(`章纲目标「${clip(goalClause, 70)}」`)
      if (purpose) basisParts.push(`行动目的「${clip(purpose, 40)}」`)
      if (motivationClause) basisParts.push(`章纲动机「${clip(motivationClause, 70)}」`)
      if (consequenceClause) basisParts.push(`章纲因果或关系「${clip(consequenceClause, 60)}」`)
      if (snapshotGoal && !memoryInBlocks) basisParts.push(`前章记忆目标「${clip(snapshotGoal, 56)}」`)
      if (believes) basisParts.push('前章人物认知记录')
      const planBits = []
      if (planDesire) planBits.push('欲望')
      if (planNeed) planBits.push('需要')
      if (planFear) planBits.push('恐惧')
      if (planRelationships) planBits.push('关系')
      if (planSecrets) planBits.push('秘密')
      if (planBits.length) basisParts.push(`作者人物计划（${planBits.join('/')}）`)
      const basis = clip(uniqueParts(basisParts).join('；'), 340)
      const sourceLabels = []
      if (actionClause || goalClause || purpose || motivationClause || consequenceClause) sourceLabels.push('作者章纲')
      if ((sceneHint.action && needClause && needClause.includes(sceneHint.action))
        || (sceneHint.consequence && costParts.some(part => part.includes(sceneHint.consequence)))) {
        sourceLabels.push('作者情境提示')
      }
      if (planDesire || planNeed || planFear || planRelationships || planSecrets) sourceLabels.push('作者人物计划')
      if (snapshot) sourceLabels.push('前章记忆')
      allGoals.push({
        name: entry.name,
        wants,
        why,
        basis,
        believes,
        cost,
        source: [...new Set(sourceLabels)].join('+'),
      })
    }

    const hasMotive = Boolean(purpose || motivationClause || planDesire || planNeed || planFear || snapshotGoal)
    if (needClause && GAP_TRIGGER_RE.test(needClause) && !hasMotive) {
      allGaps.push({
        who: entry.name,
        need: clip(needClause, 130),
        reason: '章纲或情境提示需要该人物这样做，但人物计划、章纲动机和前章记忆里都找不到可核对的动机依据。',
        optionalExplanation: memoryInBlocks ? '' : optionalExplanation(entry, objectiveFacts),
      })
    }

    const snapshotSecrets = memoryInBlocks ? [] : itemTexts(snapshot?.secrets, 2, 50)
    const secretValues = snapshotSecrets.length > 0 ? snapshotSecrets : (planSecrets ? [planSecrets] : [])
    if (!memoryInBlocks && secretValues.length > 0) {
      secretNotes.push(`${entry.name}隐瞒「${clip(secretValues.slice(0, 2).join('、'), 90)}」`)
    }
  }

  if (allGaps.length === 0) {
    for (const sentence of collectSentences([outline.action, sceneHint.action, instruction, outline.summary])) {
      if (!GAP_TRIGGER_RE.test(sentence)) continue
      if (roster.some(entry => mentions(sentence, characterTokens(entry)))) continue
      if (extractPurpose(sentence) || collectSentences([outline.motivation]).length > 0) continue
      allGaps.push({
        who: '章纲中未指明的人物',
        need: clip(sentence, 130),
        reason: '章纲要求有人做出这一行动，但没有可核对的人物动机依据。',
        optionalExplanation: '',
      })
      if (allGaps.length >= 4) break
    }
  }

  const characterGoals = allGoals.slice(0, 5)
  const gaps = allGaps.slice(0, 4)

  const allCues = []
  const previousContext = memoryInBlocks ? '' : clip(source.previousContext || source.previousSummary || source.previous, 400)
  const continuity = clip(source.continuity || outline.continuity, 300)
  if (previousContext || continuity) {
    const previous = previousContext || continuity
    const carry = previousContext && continuity ? `；本章承接要求：${clip(continuity, 160)}` : ''
    allCues.push({
      kind: 'transition',
      text: `转场先看前章后果：${clip(previous, 240)}${carry}。让人物带着上一场留下的结果（位置、关系、损失或情绪）进入本章，不重新交代读者已经知道的前情。`,
    })
  }

  const relationText = clip(outline.relationships, 160)
  const dialogueSignal = DIALOGUE_SIGNAL_RE.test(focusText)
  if (dialogueSignal || relationText) {
    const intentParts = characterGoals.slice(0, 3).map(goal => `${goal.name}${goal.wants ? `此刻目标：${clip(goal.wants, 40)}` : '此刻有自己的打算'}`)
    const parts = []
    if (intentParts.length) parts.push(intentParts.join('；'))
    if (relationText) parts.push(`关系线索：${relationText}`)
    if (parts.length > 0) {
      let text = `对白看意图与关系：${parts.join('；')}。`
      if (secretNotes.length > 0) text += `谁在隐瞒：${secretNotes.join('；')}。哪些话不用点破按暂缓揭晓和人物顾忌处理，不让人物替作者把潜台词全说出口。`
      else text += '话说到哪一步取决于彼此关系和顾忌，哪些话不用点破就留白，不让人物替作者说明设定。'
      allCues.push({ kind: 'dialogue', text: clip(text, 650) })
    }
  } else if (secretNotes.length > 0) {
    allCues.push({ kind: 'secret', text: `谁在隐瞒：${secretNotes.join('；')}。写这些人的行动与对白时保留遮掩，不自动揭穿，暂缓揭晓的信息不提前说破。` })
  }

  if (SILENCE_RE.test(focusText)) {
    allCues.push({
      kind: 'silence',
      text: '沉默、犹豫或没有开口也可以是有代价的选择：人物可以此刻不解释，理由暂不揭示；沉默会改变对方怎么想或两人关系的走向，不必用旁白补足原因，也不必强行安排反转或冲突升级。',
    })
  }

  if (clip(sceneHint.consequence, 200) || clip(outline.causality, 200) || relationText) {
    const parts = []
    if (sceneHint.consequence) parts.push(`作者提示的后果：${clip(sceneHint.consequence, 120)}`)
    else if (outline.causality) parts.push(`章纲因果：${clip(outline.causality, 120)}`)
    if (relationText) parts.push(`关系变化：${relationText}`)
    allCues.push({ kind: 'consequence', text: `让选择的结果落到具体的人与关系上（${parts.join('；')}）；不要只用旁白总结代价。` })
  }

  const readerItems = (memoryInBlocks ? [] : readerKnown)
    .map(item => clip(typeof item === 'string' ? item : (item?.text || item?.fact || ''), 80))
    .filter(Boolean)
  const outlineReader = clip(outline.readerKnown, 200)
  const deferred = clip(outline.deferredReveal, 200)
  if (readerItems.length > 0 || outlineReader || deferred) {
    const knownText = readerItems.length > 0
      ? `读者已知${readerItems.slice(-3).map(item => `「${item}」`).join('、')}`
      : (outlineReader ? `章纲约定读者已知「${outlineReader}」` : '')
    const deferredText = deferred ? `暂缓揭晓「${deferred}」` : ''
    allCues.push({
      kind: 'ending',
      text: `章末看读者期待：${[knownText, deferredText].filter(Boolean).join('；')}。结尾可停在读者的期待、担心或新疑问上，也可以开放收束；不必直接点破或复述读者已经知道的信息。`,
    })
  }

  const cues = allCues.slice(0, 6)

  const lines = []
  if (authorIntent) lines.push(`作者希望本章发生什么（来自作者目标或章纲，是作者意图而非角色视角，也不是已发生事实）：${authorIntent}。`)
  if (!memoryInBlocks && hintFilled.length > 0) {
    const shown = hintFilled.map(key => `${HINT_LABELS[key]}：${clip(sceneHint[key], SCENE_HINT_TEXT_LIMIT)}`).join('；')
    lines.push(`作者为本章填写的情境提示（作者直接保存，优先于推断，可改写或清空）：${shown}。`)
  }
  if (inferredFields.length > 0) {
    const shown = inferredFields.map(key => `${HINT_LABELS[key]}：${clip(editable[key], 500)}`).join('；')
    lines.push(`未填写的情境栏按章纲与人物证据浓缩（仅为建议，作者可改写或留空）：${shown}。缺项可以留空，不必为凑满三项编造。`)
  }
  for (const goal of characterGoals.slice(0, 4)) {
    const segments = []
    if (goal.wants) segments.push(`目标与行动：${goal.wants}`)
    if (goal.why) segments.push(`为什么：${goal.why}`)
    if (goal.believes) segments.push(goal.believes)
    if (goal.cost) segments.push(`代价与关系影响：${goal.cost}`)
    lines.push(`人物自己的目标与依据——${goal.name}：${segments.join('；')}。依据：${goal.basis || goal.source}${goal.source ? `（来源：${goal.source}）` : ''}。这是该人物此刻的视角，不等于作者希望发生的结果。`)
  }
  for (const gap of gaps) {
    lines.push(`动机缺口（写前待作者决定，不替人物在正文中补成设定）——${gap.who}：${gap.need}；${gap.reason}${gap.optionalExplanation ? ` ${gap.optionalExplanation}` : ''}`)
  }
  for (const cue of cues) lines.push(cue.text)

  const hasEvidence = Boolean(
    authorIntent || editable.action || editable.resistance || editable.consequence
    || characterGoals.length > 0 || gaps.length > 0 || cues.length > 0 || hintFilled.length > 0,
  )

  return {
    editable,
    authorIntent,
    characterGoals,
    gaps,
    cues,
    lines,
    derived: {
      chapterId: String(source.chapterId || outline.chapterId || ''),
      chapterOrder,
      isOpening,
      calmChapter,
      hintFilled: [...hintFilled],
      inferredFields,
      sources: { action: actionSource, resistance: resistanceSource, consequence: consequenceSource },
      counts: { characterGoals: characterGoals.length, gaps: gaps.length, cues: cues.length },
    },
    hasEvidence,
  }
}

export function dimensionLabel(key) {
  return DIMENSION_LABELS[key] || '其他'
}

/**
 * @param {object} input
 * @param {object|null} sceneBrief pre-built brief from buildSceneBrief
 * @returns {string[]} guidance lines, most situational first
 */
export function buildCraftGuidance(input = {}, sceneBrief = null) {
  const source = input && typeof input === 'object' ? input : {}
  const outline = source.chapterOutline || source.outline || {}
  const characters = Array.isArray(source.characters) ? source.characters : []
  const memoryInBlocks = source.memoryInBlocks === true
  const snapshots = !memoryInBlocks && Array.isArray(source.characterSnapshots) ? source.characterSnapshots : []
  const foreshadowing = !memoryInBlocks && Array.isArray(source.foreshadowing) ? source.foreshadowing : []
  const readerKnown = Array.isArray(source.readerKnown) ? source.readerKnown : []
  const archiveStyle = source.archiveStyle || null
  const archiveTechniques = (Array.isArray(source.archiveTechniques) ? source.archiveTechniques : []).filter(item => item && item.name)
  const feedbackLessons = (Array.isArray(source.feedbackLessons) ? source.feedbackLessons : []).filter(item => item && item.name)
  const chapterOrder = Number(source.chapterOrder) || 0
  const isOpening = source.isOpening === true || chapterOrder === 1 || String(source.chapterId || '') === 'ch_001'
  const lines = []

  if (source.mode === 'continuation') {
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
    lines.push(`本章章纲约定的读者已知（作者计划/写作约束，不自动当作正文已发生事实）：${clip(outline.readerKnown, 300)}。让读者基于已有信息产生期待、担心或新的疑问，而不是重复他们已经知道的事实。`)
  }
  if (!memoryInBlocks && readerKnown.length > 0) {
    const shown = readerKnown.slice(-6).map(item => {
      const origin = [item.chapterId, item.versionId].filter(Boolean).join('/')
      return `${clip(item.text || item.fact || '', 120)}${origin ? `（${origin}）` : ''}`
    }).filter(Boolean)
    if (shown.length > 0) {
      lines.push(`截至本章前正文已向读者揭示：${shown.join('；')}。这是读者信息，不等于每个人物都已知或已相信。`)
    }
  }
  if (memoryInBlocks) {
    lines.push('人物只按当时所知行动。误信和猜测仅属于该人物的视角；读者已知、客观事实与人物所知各有边界。按有效伏笔的状态安排信息释放。')
  }
  const withVoice = characters.filter(item => item && item.name).slice(0, 4).map(item => {
    const parts = []
    if (clip(item.desire, 80)) parts.push(`想要：${clip(item.desire, 80)}`)
    if (clip(item.fear, 80)) parts.push(`怕：${clip(item.fear, 80)}`)
    if (clip(item.voice, 100)) parts.push(`说话：${clip(item.voice, 100)}`)
    return parts.length ? `${item.name}（${parts.join('；')}）` : item.name
  })
  if (!memoryInBlocks && withVoice.length > 0) {
    lines.push(`在场人物的独立欲求与口吻（作者人物计划，不是已经发生的事实）：${withVoice.join('；')}。对白请按每个人的身份、目的和此刻所知来写，不要让他们替旁白做说明。`)
  }
  if (snapshots.length > 0) {
    const shown = snapshots.slice(0, 5).map(item => {
      const bits = []
      for (const [key, label] of [['goal', '目标'], ['location', '位置'], ['emotion', '情绪']]) {
        const value = clip(item?.[key] || item?.fields?.[key]?.value || '', 60)
        if (value) bits.push(`${label}${value}`)
      }
      const known = (Array.isArray(item.knownFacts) ? item.knownFacts : []).map(one => clip(typeof one === 'string' ? one : one?.fact || one?.text, 90)).filter(Boolean)
      const beliefs = (Array.isArray(item.activeBeliefs) ? item.activeBeliefs : []).map(one => clip(typeof one === 'string' ? one : one?.fact || one?.text, 90)).filter(Boolean)
      const secrets = (Array.isArray(item.secrets) ? item.secrets : []).map(one => clip(typeof one === 'string' ? one : one?.fact || one?.text, 90)).filter(Boolean)
      if (known.length) bits.push(`已知：${known.join('、')}`)
      if (beliefs.length) bits.push(`尚未更正的误信/猜测：${beliefs.join('、')}`)
      if (secrets.length) bits.push(`刻意隐瞒：${secrets.join('、')}`)
      if (item?.needsVerification) bits.push('含旧版本记录待核，不当作事实')
      if (item?.ambiguous) bits.push('姓名/别名有歧义待确认')
      return bits.length ? `${item.name}（${bits.join('；')}）` : ''
    }).filter(Boolean)
    if (shown.length > 0) {
      lines.push(`截至本章的人物所知与认知边界（来自目标章之前的有效正文，疑点/误信/隐瞒分开）：${shown.join('；')}。人物能说什么、做什么只能依据当时所知；误信只能作为该人物视角，不能由旁白直接当成客观真相；未记录不等于已知或不知。`)
    }
  }
  if (foreshadowing.length > 0) {
    const shown = foreshadowing.slice(0, 6).map(item => {
      const status = item.status === 'deferred' ? '暂缓' : '未收束'
      const due = item.plannedReveal ? `，预计${clip(item.plannedReveal, 40)}` : ''
      return `${clip(item.text, 100)}（${status}${due}${item.latestChapterId ? `，最新章节 ${item.latestChapterId}` : ''}）`
    }).filter(Boolean)
    if (shown.length > 0) {
      lines.push(`截至本章仍有效或暂缓的线索（先合并同一线索、已回收的退出提醒；只作提醒，不自动触发剧情）：${shown.join('；')}。`)
    }
  }
  if (!memoryInBlocks && archiveStyle) {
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
    lines.push('原书有效写法（本章情境适合时才用，不必全用）：' + archiveTechniques.map(item => `${item.name}${item.practice ? `——${clip(item.practice, 160)}` : ''}`).join('；'))
  }
  if (feedbackLessons.length > 0) {
    lines.push('作者已确认的改稿经验（比一般技法优先；若与作者本次要求冲突，以本次要求为准）：' + feedbackLessons.map(item => `${item.name}${item.practice ? `——${clip(item.practice, 160)}` : ''}${item.whenToUse ? `（适用：${clip(item.whenToUse, 80)}）` : ''}${item.exceptions ? `（例外：${clip(item.exceptions, 80)}）` : ''}`).join('；'))
  }

  const brief = isSceneBrief(sceneBrief) ? sceneBrief : buildSceneBrief(source)
  for (const line of brief.lines) {
    if (!lines.includes(line)) lines.push(line)
  }
  return lines
}

/**
 * Build the guidance block for a writing prompt. The fixed BASE lines are
 * always present; situational lines (including the evidence-based scene brief)
 * are inserted before them. Previews and final prompts use this same function.
 */
export function renderCraftGuidance(input = {}) {
  const source = input && typeof input === 'object' ? input : {}
  const brief = isSceneBrief(source.sceneBrief) ? source.sceneBrief : buildSceneBrief(source)
  const situational = buildCraftGuidance(source, brief)
  return [...situational, ...BASE].join('\n')
}

export function craftGuidanceSummary(lines) {
  return Array.isArray(lines) ? `${lines.length} 条情境提示` : ''
}
