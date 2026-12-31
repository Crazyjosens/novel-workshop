/**
 * Small, read-only prior-chapter evidence packet for review-only and batch
 * review. It deliberately stops at the target chapter's time boundary: only
 * memory reconciled before the target and exact bound prior versions are read.
 * No model is called and no chapter/manuscript state is changed.
 */
const MAX_ITEMS = 8

function oneLine(value, max = 500) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function locateInText(text, quote) {
  const needle = String(quote || '').trim()
  if (!needle) return null
  const start = String(text || '').indexOf(needle)
  if (start < 0) return null
  return { start, length: needle.length, quote: needle }
}

function knowledgeModeLabel(mode) {
  if (mode === 'misbelief') return '误信'
  if (mode === 'suspect') return '猜测'
  if (mode === 'secret') return '刻意隐瞒'
  return '已知'
}

export function formatReviewEvidence(packet) {
  if (!packet || !Array.isArray(packet.items) || packet.items.length === 0) return ''
  const lines = packet.items.map(item => {
    const origin = [item.chapterId, item.versionId].filter(Boolean).join('/')
    const state = item.verified === true ? '已回查' : (item.quote ? '未核实' : '状态记录')
    const quote = item.quote ? `：「${item.quote}」` : ''
    return `· ${item.label}${origin ? `（${origin} · ${state}）` : `（${state}）`}：${item.text || ''}${quote}${item.note ? `〔${item.note}〕` : ''}`
  })
  return [
    '【前章证据（只读参考，仅用于核对本章承接，不是本章已发生事实，也不要求人物知道未传到他的事）】',
    ...lines,
    packet.note || '仅使用本章之前的有效资料；未核实项只作待核线索。不要用未提供的后文，也不要把作者计划当成已发生事实。',
  ].join('\n')
}

export function createReviewEvidence({ store, blueprint, memory } = {}) {
  async function collect(workId, chapterId, options = {}) {
    const packet = {
      workId, chapterId, items: [],
      note: '仅使用本章之前的有效资料；未核实项只作待核线索，不混用版本、不读取后文。',
      coverage: { priorCharacters: 0, verifiedQuotes: 0, unverifiedQuotes: 0, skippedFuture: 0 },
      editorOnly: true,
    }
    if (!store || !chapterId) return packet
    // Simulated readers must never receive editor-side dossiers, outlines,
    // memory ledgers or prior-chapter spoilers as hidden answer material.
    if (options.forReader === true) {
      return {
        ...packet,
        editorOnly: false,
        note: '模拟读者不使用编辑证据、章纲或前章台账；只读取所选截止点之前的正文。',
        coverage: { priorCharacters: 0, verifiedQuotes: 0, unverifiedQuotes: 0, skippedFuture: 0 },
      }
    }
    let opened
    try { opened = await store.getWork(workId) } catch { return packet }
    const ordered = (opened.chapters || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const targetIndex = ordered.findIndex(item => item.id === chapterId)
    if (targetIndex <= 0) return packet
    const chapterById = new Map(ordered.map(item => [item.id, item]))
    const chapterOrder = new Map(ordered.map((item, index) => [item.id, index]))
    const targetChapter = ordered[targetIndex]

    let state = null
    try { if (memory?.getState) state = await memory.getState(workId, { chapterId }) } catch {}
    const snapshots = Array.isArray(state?.characterSnapshots) ? state.characterSnapshots : []
    const objectiveFacts = Array.isArray(state?.objectiveFacts) ? state.objectiveFacts : []
    const readerKnown = Array.isArray(state?.readerKnown) ? state.readerKnown : []

    let outline = null
    let priorOutline = null
    try {
      if (blueprint?.getState) {
        const bpState = await blueprint.getState(workId, { includeTrialText: false, proposalLimit: 1, trialLimit: 1 })
        outline = bpState?.blueprint?.chapterOutlines?.[chapterId] || null
        const prior = ordered[targetIndex - 1]
        priorOutline = prior ? (bpState?.blueprint?.chapterOutlines?.[prior.id] || null) : null
      }
    } catch {}
    const visibleText = typeof options.visibleText === 'string'
      ? options.visibleText
      : (typeof options.text === 'string' ? options.text : '')
    const compactVisible = visibleText.length > 4800
      ? `${visibleText.slice(0, 2400)}\n${visibleText.slice(-2400)}`
      : visibleText
    const targetText = [
      targetChapter.title, targetChapter.goal, outline ? Object.values(outline).filter(value => typeof value === 'string').join(' ') : '',
      compactVisible,
    ].filter(Boolean).join('\n')
    const mentioned = snapshots.filter(snapshot => {
      if (!snapshot?.name) return false
      const names = [snapshot.name, ...(Array.isArray(snapshot.aliases) ? snapshot.aliases : [])].filter(Boolean)
      return names.some(name => targetText.includes(name))
    })
    const fallback = snapshots.filter(snapshot => snapshot?.goal || snapshot?.knownFacts?.length || snapshot?.activeBeliefs?.length || snapshot?.secrets?.length)
    const relevant = (mentioned.length > 0 ? mentioned : fallback).slice(0, 3)
    packet.coverage.priorCharacters = relevant.length

    const textCache = new Map()
    const readBound = async (sourceChapterId, versionId) => {
      if (!sourceChapterId || !versionId) return null
      const key = `${sourceChapterId}|${versionId}`
      if (textCache.has(key)) return textCache.get(key)
      let loaded = null
      try {
        if (!chapterById.has(sourceChapterId)) loaded = null
        else {
          const read = await store.readChapterText(workId, sourceChapterId, { versionId })
          loaded = {
            chapterId: sourceChapterId,
            chapterTitle: chapterById.get(sourceChapterId)?.title || '',
            source: read.source || 'version',
            versionId: read.source === 'original' ? 'original' : (read.versionId || versionId),
            text: String(read.text || ''),
          }
        }
      } catch { loaded = null }
      textCache.set(key, loaded)
      return loaded
    }
    const push = item => {
      if (!item || packet.items.length >= MAX_ITEMS) return
      if (item.chapterId && chapterOrder.has(item.chapterId) && chapterOrder.get(item.chapterId) >= targetIndex) {
        packet.coverage.skippedFuture += 1
        return
      }
      const duplicate = packet.items.some(existing => existing.kind === item.kind && existing.chapterId === item.chapterId
        && existing.versionId === item.versionId && existing.quote === item.quote && existing.text === item.text)
      if (duplicate) return
      if (item.quote) {
        if (item.verified === true) packet.coverage.verifiedQuotes += 1
        else packet.coverage.unverifiedQuotes += 1
      }
      packet.items.push(item)
    }
    const bindQuote = async ({ kind, label, text, quote, chapterId: sourceChapterId, versionId, title, mode, needsVerification, note }) => {
      const cleanQuote = oneLine(quote, 240)
      const boundVersion = versionId || ''
      const record = cleanQuote ? await readBound(sourceChapterId, boundVersion) : null
      const found = record ? locateInText(record.text, cleanQuote) : null
      const verified = Boolean(found)
      const locator = {
        chapterId: sourceChapterId || '', chapterTitle: record?.chapterTitle || title || '',
        source: 'text', versionId: boundVersion ? (record?.versionId || boundVersion) : '',
        field: '', start: found?.start ?? null, length: found?.length ?? (cleanQuote ? cleanQuote.length : 0),
        quote: cleanQuote, verified, statusLabel: verified ? '已回查原文' : (cleanQuote ? '未核实（指定版本未逐字命中或无版本）' : '状态记录'),
      }
      return {
        kind, label, text: oneLine(text, 320), quote: cleanQuote,
        chapterId: sourceChapterId || '', chapterTitle: record?.chapterTitle || title || '',
        source: 'text', versionId: locator.versionId, start: verified ? found.start : null,
        length: locator.length, verified, statusLabel: locator.statusLabel,
        mode: mode || '', locator,
        note: [needsVerification ? '人物台账含待核旧记忆' : '', note || ''].filter(Boolean).join('；'),
      }
    }

    for (const snapshot of relevant) {
      const summary = [
        snapshot.goal ? `目标：${oneLine(snapshot.goal, 100)}` : '',
        snapshot.location ? `位置：${oneLine(snapshot.location, 60)}` : '',
        snapshot.emotion ? `情绪：${oneLine(snapshot.emotion, 60)}` : '',
        snapshot.knownFacts?.length ? `已知：${snapshot.knownFacts.slice(0, 3).map(item => oneLine(item.fact, 70)).join('；')}` : '',
        snapshot.activeBeliefs?.length ? `误信/猜测：${snapshot.activeBeliefs.slice(0, 2).map(item => oneLine(item.fact, 70)).join('；')}` : '',
        snapshot.secrets?.length ? `隐瞒：${snapshot.secrets.slice(0, 2).map(item => oneLine(item.fact, 70)).join('；')}` : '',
      ].filter(Boolean).join('；')
      if (summary) push({
        kind: 'character-state', label: `${snapshot.name} · 截至本章写前`,
        text: summary, quote: '', chapterId: snapshot.lastSeen?.chapterId || snapshot.chapterId || '',
        chapterTitle: snapshot.lastSeen?.title || snapshot.title || '',
        versionId: snapshot.lastSeen?.versionId || snapshot.versionId || '', source: 'text',
        start: null, length: 0, verified: null, statusLabel: '人物台账',
        locator: null, mode: '', note: snapshot.needsVerification ? '含待核旧记忆，仅作核对线索' : '',
      })
      const sources = [
        ...(snapshot.knownFacts || []).map(entry => ['known', entry]),
        ...(snapshot.activeBeliefs || []).map(entry => [entry.mode === 'suspect' ? 'suspect' : 'misbelief', entry]),
        ...(snapshot.secrets || []).slice(0, 1).map(entry => ['secret', entry]),
      ].slice(0, 4)
      for (const [mode, entry] of sources) {
        if (!entry?.fact) continue
        const versionId = entry?.source?.versionId || entry?.versionId || ''
        const sourceChapterId = entry?.source?.chapterId || entry?.chapterId || ''
        const explicitQuote = entry.quote || entry?.source?.quote || ''
        push(await bindQuote({
          kind: `character-${mode}`, label: `${snapshot.name} · ${knowledgeModeLabel(mode)}`,
          text: entry.fact, quote: explicitQuote || entry.fact,
          chapterId: sourceChapterId, versionId, title: entry.title || '',
          mode, needsVerification: snapshot.needsVerification === true,
          note: [
            explicitQuote ? '' : '引句取自该条知识文字并回查绑定版本',
            mode === 'secret' ? '人物刻意隐瞒，不等于读者已知或客观事实' : '人物当时所知，不等于本章仍正确或旁白真相',
          ].filter(Boolean).join('；'),
        }))
        if (packet.items.length >= MAX_ITEMS) break
      }
      if (packet.items.length >= MAX_ITEMS) break
    }

    if (packet.items.length < MAX_ITEMS) {
      for (const fact of objectiveFacts.slice(-2)) {
        if (!fact?.text) continue
        push(await bindQuote({
          kind: 'objective-fact', label: '前章客观事实（审稿参考）', text: fact.text,
          quote: fact.quote || fact.text, chapterId: fact.chapterId || '', versionId: fact.versionId || '',
          title: fact.title || '', note: '来自前章有效记忆；不自动成为所有人物已知',
        }))
        if (packet.items.length >= MAX_ITEMS) break
      }
    }
    if (packet.items.length < MAX_ITEMS) {
      for (const item of readerKnown.slice(-2)) {
        if (!item?.text) continue
        push(await bindQuote({
          kind: 'reader-known', label: '前章读者已知（审稿参考）', text: item.text,
          quote: item.quote || item.text, chapterId: item.chapterId || '', versionId: item.versionId || '',
          title: item.title || '', note: '读者信息，不等于每个角色已知',
        }))
        if (packet.items.length >= MAX_ITEMS) break
      }
    }
    const priorChapter = ordered[targetIndex - 1]
    if (packet.items.length < MAX_ITEMS && priorChapter && priorOutline) {
      const field = ['continuity', 'conflict', 'causality'].find(key => typeof priorOutline[key] === 'string' && priorOutline[key].trim())
      if (field) {
        const quote = priorOutline[field].trim().slice(0, 160)
        const start = String(priorOutline[field]).indexOf(quote)
        push({
          kind: 'prior-outline', label: `前章章纲 · ${field === 'continuity' ? '必要承接' : field === 'conflict' ? '核心冲突' : '因果链'}`,
          text: priorOutline[field], quote,
          chapterId: priorChapter.id, chapterTitle: priorChapter.title || '',
          source: 'outline', field, versionId: '', start, length: quote.length,
          verified: true, statusLabel: '已在章纲命中',
          locator: {
            chapterId: priorChapter.id, chapterTitle: priorChapter.title || '', source: 'outline',
            versionId: '', field, start, length: quote.length, quote, verified: true, statusLabel: '已在章纲命中',
          },
          note: '前章作者计划/承接提示，不是正文已发生事实',
        })
      }
    }
    return packet
  }

  return { collect }
}
