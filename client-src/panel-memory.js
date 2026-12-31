
    // ---------- Stage 04: cross-chapter memory, context preview and batch creation ----------

    const MEMORY_UI_SECTIONS = [
      ['events', '重要事件', '每行一条重要事件'],
      ['characters', '人物状态 / 所知 / 关系', '每行：姓名｜本章状态｜本章所知｜关系变化'],
      ['timeline', '时间线', '每行：故事内时间｜事件'],
      ['worldFacts', '世界事实', '每行一条后续应遵守的世界/物件/规则事实'],
      ['foreshadowing', '伏笔', '每行一条；已收束的行首写 [已收束]，延后的行首写 [暂缓]'],
      ['reveals', '已揭晓', '每行一条本章向读者揭晓的信息'],
      ['unresolved', '未解决事件', '每行一条仍然悬而未决的问题/承诺/威胁'],
    ]
    function memoryDraftFromRecord(record) {
      const draft = { summary: record?.summary || '' }
      for (const [key] of MEMORY_UI_SECTIONS) {
        const items = Array.isArray(record?.[key]) ? record[key] : []
        draft[key] = items.map(item => {
          if (typeof item === 'string') return item
          if (key === 'characters') return [item.name || '', item.state || '', item.knowledge || '', item.relationships || ''].join('｜')
          if (key === 'timeline') return `${item.time || ''}｜${item.text || ''}`
          if (key === 'foreshadowing') return `${item.status === 'resolved' ? '[已收束] ' : item.status === 'deferred' ? '[暂缓] ' : ''}${item.text || ''}`
          return item.text || ''
        }).join('\n')
      }
      return draft
    }
    function memoryDraftPatch(draft, record) {
      const patch = { summary: draft.summary || '' }
      const baseline = memoryDraftFromRecord(record)
      for (const [key] of MEMORY_UI_SECTIONS) {
        // Untouched sections stay omitted so structured fields (knowledgeItems,
        // clearedFields, threadId, source, etc.) are never flattened just
        // because the author edited the chapter summary.
        if (String(draft[key] || '') === String(baseline[key] || '')) continue
        const lines = String(draft[key] || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
        if (key === 'foreshadowing') {
          const previous = Array.isArray(record?.foreshadowing) ? record.foreshadowing : []
          const used = new Set()
          patch[key] = lines.map(line => {
            const resolved = /^\[(已收束|收束|已回收|回收|resolved)\]/i.test(line)
            const deferred = !resolved && /^\[(暂缓|延后|deferred)\]/i.test(line)
            const text = line.replace(/^\[(已收束|收束|已回收|回收|resolved|暂缓|延后|deferred)\]\s*/i, '')
            const index = previous.findIndex((item, i) => !used.has(i) && item && (typeof item === 'string' ? item : item.text) === text)
            if (index < 0) return line
            used.add(index)
            const item = previous[index]
            if (!item || typeof item !== 'object') return { text, status: resolved ? 'resolved' : deferred ? 'deferred' : 'open' }
            // 保留原条目的 id / threadId / source / event 等字段，只改作者在文本框中改到的内容。
            return {
              ...item, id: item.id || '', text,
              status: resolved ? 'resolved' : deferred ? 'deferred' : 'open',
              plannedReveal: item.plannedReveal || '',
              resolvedAt: resolved ? (item.resolvedAt || '') : '',
            }
          })
        } else if (key === 'characters') {
          const previous = Array.isArray(record?.characters) ? record.characters : []
          const used = new Set()
          patch[key] = lines.map(line => {
            const parts = line.split(/[｜|]/).map(part => part.trim())
            const name = parts[0] || ''
            const index = previous.findIndex((item, i) => !used.has(i) && (
              typeof item === 'string' ? (item.split(/[｜|]/, 1)[0] || '').trim() === name : item?.name === name
            ))
            if (index < 0) return line
            const item = previous[index]
            if (!item || typeof item !== 'object') return line
            used.add(index)
            return {
              ...item,
              name,
              ...(parts.length > 1 ? { state: parts[1] || '' } : {}),
              ...(parts.length > 2 ? { knowledge: parts[2] || '' } : {}),
              ...(parts.length > 3 ? { relationships: parts.slice(3).join('；') } : {}),
            }
          })
        } else {
          patch[key] = lines
        }
      }
      return patch
    }
    const MEMORY_RECORD_STATUS = { done: '已完成', failed: '未完成（失败）', empty: '还没有整理前情', pending: '待处理', skipped: '已跳过' }
    const BATCH_STATUS_TEXT = { queued: '排队中', running: '运行中', paused: '已暂停', 'awaiting-choice': '等待作者选择', done: '全部处理完（待确认）', cancelled: '已结束', accepted: '已确认' }
    const BATCH_STEP_TEXT = { pending: '待处理', done: '完成', failed: '失败', skipped: '已跳过', 'not-needed': '不需要', writing: '生成中', reviewing: '审稿中', remembering: '整理前情中' }
    function memorySourceLine(item, chapterIndex) {
      const source = item?.source || {}
      const parts = []
      if (source.chapterId) parts.push(nwChapterDisplayName(source.chapterId, chapterIndex, { recordedTitle: source.chapterTitle || '' }))
      if (source.versionId) parts.push(nwVersionDisplayName(source.versionId, null))
      if (source.verified && source.quote) parts.push(`原文：“${source.quote}”`)
      else if (source.note) parts.push(source.note)
      else if (source.quoteRejected) parts.push('模型引句未在正文中逐字命中，未作为原文出处')
      if (item?.origin === 'author') parts.push('作者纠正')
      return parts.join(' · ')
    }

    function MemoryRecordSources({ record, chapters }) {
      if (!record) return null
      const chapterIndex = nwBuildChapterIndex(chapters, { fullDirectory: true })
      const rows = []
      for (const [key, label] of MEMORY_UI_SECTIONS) {
        const items = Array.isArray(record[key]) ? record[key] : []
        if (items.length > 0) rows.push(h('div', { key, className: 'nw-note' },
          h('div', { className: 'nw-section-title' }, label),
          h('div', { className: 'nw-list', style: { marginTop: 4 } }, items.map((item, index) => h('div', { key: item.id || index, className: 'nw-small' },
            h('div', null, item.name ? `${item.name}：${item.state || ''}${item.knowledge ? `；所知：${item.knowledge}` : ''}${item.relationships ? `；关系：${item.relationships}` : ''}` : (item.time ? `${item.time}：` : '') + (key === 'foreshadowing' && item.status ? `[${NW_FORESHADOW_STATUS_TEXT[nwForeshadowStatus(item.status)] || item.status}] ` : '') + (item.text || '')),
            h('div', { className: 'nw-muted nw-small' }, memorySourceLine(item, chapterIndex)))))))
      }
      if ((record.canonSignals || []).length > 0) {
        rows.push(h('div', { key: 'canon', className: 'nw-alert nw-alert-warn' },
          h('div', { className: 'nw-section-title' }, '检测到的重大设定/主线变更信号（仅修改建议，不改正式资料）'),
          record.canonSignals.map((item, index) => h('div', { key: item.id || index, className: 'nw-small' }, `· [${item.kind}] ${item.summary}${item.reason ? `（${item.reason}）` : ''}`))))
      }
      return rows.length ? h('details', null,
        h('summary', { style: { cursor: 'pointer', fontSize: 'var(--nw-action)' } }, '查看每条事实的出处 / 引文核验'),
        h('div', { className: 'nw-list', style: { marginTop: 6 } }, rows)) : h('div', { className: 'nw-muted nw-small' }, '这条前情还没有条目。')
    }

    // ---------- B3: foreshadow threads, per-chapter character snapshots, context cognition ----------

    const NW_FORESHADOW_STATUS_TEXT = { open: '推进中（未回收）', deferred: '暂缓', resolved: '已回收' }
    const NW_FORESHADOW_KIND_TEXT = { planted: '埋设', advanced: '推进', deferred: '暂缓', resolved: '回收', updated: '更新' }
    const NW_TOKEN_TEXT = { known: '已知', misbelief: '误信', suspect: '推测', secret: '隐瞒', witness: '亲见', relayed: '转述', inferred: '推断', other: '其他', recorded: '已记录', unrecorded: '未记录', cleared: '明确清空', explicit: '明确记录', legacy: '旧记录', mixed: '混合来源', planted: '埋设', advanced: '推进', updated: '更新', open: '未回收', deferred: '暂缓', resolved: '已回收' }
    const NW_VALUE_TEXT_KEYS = ['text', 'fact', 'statement', 'belief', 'secret', 'claim', 'knowledge', 'summary', 'description', 'content', 'value', 'label', 'detail', 'message']

    function nwList(value) { return Array.isArray(value) ? value : [] }
    function nwForeshadowStatus(value) { return value === 'resolved' || value === 'deferred' ? value : 'open' }
    function nwConfirmDiscard(message) { return (typeof window === 'undefined' || typeof window.confirm !== 'function') ? true : window.confirm(message) }

    // 把后端返回的字符串 / 对象 / 数组安全转成可读文字，并保留章、版本与原句信息；不推断缺失事实。
    function nwFormatValue(value, depth = 0, chapterIndex = null) {
      if (value === null || value === undefined) return ''
      if (typeof value === 'string') return value.trim()
      if (typeof value === 'number' || typeof value === 'boolean') return String(value)
      if (typeof value !== 'object') return ''
      if (depth > 5) return '…'
      if (Array.isArray(value)) return value.map(entry => nwFormatValue(entry, depth + 1, chapterIndex)).filter(Boolean).join('\n')
      const src = value.source && typeof value.source === 'object' ? value.source : {}
      const chapterId = value.chapterId || value.firstChapterId || value.latestChapterId || value.chapter || src.chapterId || ''
      const versionId = value.versionId || src.versionId || ''
      const quote = value.quote || src.quote || ''
      const meta = []
      if (chapterId) meta.push(nwChapterDisplayName(chapterId, chapterIndex, { recordedTitle: value.chapterTitle || src.chapterTitle || '' }))
      if (versionId) meta.push(nwVersionDisplayName(versionId, null))
      if (value.origin === 'author' || src.note === '作者纠正') meta.push('作者纠正')
      if (value.needsVerification === true) meta.push('待核对')
      if (value.ambiguous === true) meta.push('歧义待确认')
      if (value.valid === false || src.valid === false) meta.push('已失效')
      if (value.cleared === true || value.status === 'cleared') meta.push('明确清空')
      if (quote && value.verified === false) meta.push('引文待核验')
      const head = []
      for (const key of ['time', 'when', 'kind', 'type', 'trust', 'mode', 'via', 'status', 'action']) {
        const raw = value[key]
        if (typeof raw === 'string' && raw.trim()) head.push(NW_TOKEN_TEXT[raw.trim()] || raw.trim())
      }
      let main = ''
      for (const key of NW_VALUE_TEXT_KEYS) if (typeof value[key] === 'string' && value[key].trim()) { main = value[key].trim(); break }
      const changeShape = value.cleared === true || value.before !== undefined || value.after !== undefined || value.from !== undefined || value.to !== undefined || value.oldValue !== undefined || value.newValue !== undefined || value.previous !== undefined || value.next !== undefined || value.current !== undefined
      if (!main && typeof value.field === 'string' && value.field.trim()) {
        const beforeRaw = value.before !== undefined ? value.before : (value.from !== undefined ? value.from : (value.oldValue !== undefined ? value.oldValue : value.previous))
        const beforeText = nwFormatValue(beforeRaw, depth + 1, chapterIndex).replace(/\s*\n\s*/g, '；')
        const afterRaw = value.after !== undefined ? value.after : (value.to !== undefined ? value.to : (value.newValue !== undefined ? value.newValue : (value.next !== undefined ? value.next : value.current)))
        const cleared = value.cleared === true || value.status === 'cleared'
        const afterText = cleared ? '已清除' : (nwFormatValue(afterRaw, depth + 1, chapterIndex).replace(/\s*\n\s*/g, '；') || '未记录')
        main = `${value.field.trim()}：${beforeText || '未记录'} → ${afterText}`
      } else if (!main && changeShape) {
        const beforeRaw = value.before !== undefined ? value.before : (value.from !== undefined ? value.from : (value.oldValue !== undefined ? value.oldValue : value.previous))
        const beforeText = nwFormatValue(beforeRaw, depth + 1, chapterIndex).replace(/\s*\n\s*/g, '；')
        const afterRaw = value.after !== undefined ? value.after : (value.to !== undefined ? value.to : (value.newValue !== undefined ? value.newValue : (value.next !== undefined ? value.next : value.current)))
        const cleared = value.cleared === true || value.status === 'cleared'
        const afterText = cleared ? '已清除' : (nwFormatValue(afterRaw, depth + 1, chapterIndex).replace(/\s*\n\s*/g, '；') || '未记录')
        main = `${beforeText || '未记录'} → ${afterText}`
      }
      const skip = new Set(['id', 'factId', 'eventId', 'firstEventId', 'latestEventId', 'threadId', 'key', 'chapterId', 'firstChapterId', 'latestChapterId', 'chapter', 'versionId', 'quote', 'source', 'origin', 'verified', 'needsVerification', 'ambiguous', 'valid', 'cleared', 'field', 'before', 'after', 'from', 'to', 'oldValue', 'newValue', 'previous', 'next', 'current', 'time', 'when', 'kind', 'type', 'trust', 'mode', 'via', 'status', 'action', 'name', ...NW_VALUE_TEXT_KEYS])
      const rest = []
      for (const [key, raw] of Object.entries(value)) {
        if (skip.has(key) || raw === null || raw === undefined || raw === '') continue
        const formatted = nwFormatValue(raw, depth + 1, chapterIndex)
        if (formatted) rest.push(`${key}：${formatted.replace(/\s*\n\s*/g, '；')}`)
      }
      if (!main && rest.length) main = rest.shift()
      const label = typeof value.name === 'string' ? value.name.trim() : ''
      const first = label && main && !main.startsWith(label) ? `${label}：${main}` : (main || label)
      const lines = []
      if (first) lines.push(`${head.length ? `[${head.join(' / ')}] ` : ''}${first}`)
      else if (head.length) lines.push(`[${head.join(' / ')}]`)
      for (const row of rest) lines.push(`  ${row}`)
      if (meta.length) lines.push(`  （${meta.join(' · ')}）`)
      if (quote) lines.push(`  原句：“${quote}”`)
      return lines.join('\n')
    }

    function NwTextBlock({ label, value, empty = '未记录', style, chapterIndex = null, chapters = null }) {
      const index = chapterIndex || (chapters ? nwBuildChapterIndex(chapters, { fullDirectory: true }) : null)
      const text = nwFormatValue(value, 0, index)
      return h('div', { style: style || { marginTop: 4 } },
        h('div', { className: 'nw-section-title' }, label),
        text ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, text)
          : h('div', { className: 'nw-muted nw-small' }, empty))
    }

    function NwSourceLine({ item, chapterIndex = null, chapters = null }) {
      if (!item || typeof item !== 'object') return null
      const index = chapterIndex || (chapters ? nwBuildChapterIndex(chapters, { fullDirectory: true }) : null)
      const src = item.source && typeof item.source === 'object' ? item.source : {}
      const parts = []
      const chapterId = item.chapterId || src.chapterId || ''
      const versionId = item.versionId || src.versionId || ''
      const quote = item.quote || src.quote || ''
      const verified = item.verified !== undefined ? item.verified : src.verified
      if (chapterId) parts.push(nwChapterDisplayName(chapterId, index, { recordedTitle: item.chapterTitle || src.chapterTitle || '' }))
      if (versionId) parts.push(nwVersionDisplayName(versionId, null))
      if (item.origin === 'author' || src.note === '作者纠正') parts.push('作者纠正')
      if (quote && verified === true) parts.push('引文已核验')
      else if (quote && verified === false) parts.push(src.quoteRejected ? '模型引句未逐字命中' : '引文待核验')
      if (!quote && src.note && src.note !== '作者纠正') parts.push(src.note)
      if (!parts.length && !quote) return null
      return h('div', { className: 'nw-muted nw-small' },
        parts.join(' · '),
        quote ? h('div', { className: 'nw-dock-quote' }, `“${quote}”`) : null)
    }

    function CharacterSnapshotBlock({ snapshot, title, chapterIndex = null }) {
      if (!snapshot || typeof snapshot !== 'object') return null
      const aliases = nwList(snapshot.aliases).filter(Boolean)
      const candidates = nwList(snapshot.candidateNames).filter(Boolean)
      const warnings = []
      if (snapshot.ambiguous) warnings.push(`同名或指代有歧义${candidates.length ? `（候选：${candidates.join('、')}）` : ''}；确认对应人物前，不要把它当作确定事实。`)
      if (snapshot.needsVerification) warnings.push('这条快照有待核对项：可能缺少匹配的已保存版本或来源已失效；显示内容仅供核对，不代表确定发生。')
      const line = (label, value, empty = '未记录') => {
        const text = nwFormatValue(value, 0, chapterIndex).replace(/\s*\n\s*/g, '；')
        return h('div', { className: 'nw-small' }, h('span', { className: 'nw-muted' }, `${label}：`), text || empty)
      }
      const hasFields = snapshot.fields && typeof snapshot.fields === 'object' && Object.keys(snapshot.fields).length > 0
      return h('div', { className: 'nw-card' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-item-title' }, title || snapshot.name || '未命名人物'),
          h('div', { className: 'nw-row' },
            snapshot.ambiguous ? h('span', { className: 'nw-tag nw-tag-accent' }, '歧义待确认') : null,
            snapshot.needsVerification ? h('span', { className: 'nw-tag nw-tag-accent' }, '待核对') : null)),
        aliases.length ? h('div', { className: 'nw-muted nw-small' }, `别名：${aliases.join('、')}`) : null,
        warnings.map((text, index) => h('div', { key: `warn-${index}`, className: 'nw-alert nw-alert-warn', role: 'status', style: { marginTop: 4 } }, text)),
        h('div', { style: { marginTop: 4 } },
          line('目标', snapshot.goal), line('位置', snapshot.location), line('情绪', snapshot.emotion), line('状态', snapshot.state),
          line('关系', snapshot.relationships), line('最近出场', snapshot.recentAppearance), line('最后出场', snapshot.lastSeen)),
        h(NwTextBlock, { label: '人物已知', value: snapshot.knownFacts, empty: '未记录（没有证据时不推断人物知情）', chapterIndex }),
        h(NwTextBlock, { label: '误信 / 仍持信念（尚未更正）', value: snapshot.activeBeliefs, empty: '未记录（没有证据时不推断人物误信）', chapterIndex }),
        h(NwTextBlock, { label: '认知来源（何时、经由什么得知）', value: snapshot.knowledgeItems, empty: '未记录', chapterIndex }),
        h(NwTextBlock, { label: '刻意隐瞒', value: snapshot.secrets, empty: '未记录', chapterIndex }),
        h(NwTextBlock, { label: '认知变化与出处（章 / 版本 / 原句）', value: snapshot.changes, empty: '未记录', chapterIndex }),
        nwList(snapshot.clearedFields).length ? h(NwTextBlock, { label: '明确清空', value: snapshot.clearedFields, chapterIndex }) : null,
        nwList(snapshot.unrecordedFields).length ? h(NwTextBlock, { label: '未记录字段（未记录 ≠ 没有发生或被清空）', value: snapshot.unrecordedFields, chapterIndex }) : null,
        h(NwTextBlock, { label: '出处 / 依据（章 / 版本 / 原句）', value: snapshot.provenance, empty: '未记录', chapterIndex }),
        hasFields ? h('details', { className: 'nw-details' },
          h('summary', null, '字段记录情况'),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, nwFormatValue(snapshot.fields, 0, chapterIndex))) : null)
    }

    function CharacterSnapshotList({ snapshots, chapters, chapterIndex = null }) {
      const list = nwList(snapshots).filter(item => item && typeof item === 'object')
      if (!list.length) return null
      const index = chapterIndex || (chapters ? nwBuildChapterIndex(chapters, { fullDirectory: true }) : null)
      return h('div', { className: 'nw-list', style: { marginTop: 4 } }, list.map((snapshot, position) => h(CharacterSnapshotBlock, {
        key: snapshot.name ? `${snapshot.name}-${position}` : position, snapshot, chapterIndex: index,
        title: `${snapshot.name || '未命名人物'} · 截至所选章节（来自跨章记忆，不是正式人物设定）`,
      })))
    }

    function nwMatchCharacterSnapshots(snapshots, name) {
      const target = String(name || '').trim()
      if (!target) return []
      const list = nwList(snapshots).filter(item => item && typeof item === 'object')
      const direct = list.filter(item => String(item.name || '').trim() === target)
      if (direct.length) return direct
      const byAlias = list.filter(item => nwList(item.aliases).map(alias => String(alias).trim()).includes(target))
      if (byAlias.length) return byAlias
      return list.filter(item => nwList(item.candidateNames).map(candidate => String(candidate).trim()).includes(target))
    }

    function nwForeshadowLegacyItems(data) {
      const chapters = nwList(data?.chapters).slice()
      if (data?.chapterId && data?.selected && !chapters.some(ch => (ch.chapterId || ch.id) === data.chapterId)) {
        chapters.push({ chapterId: data.chapterId, title: data.title || '', record: data.selected })
      }
      const out = []
      for (const chapter of chapters) {
        const record = chapter?.record
        if (!record) continue
        for (const [index, raw] of nwList(record.foreshadowing).entries()) {
          if (!raw) continue
          const item = typeof raw === 'object' ? raw : { text: String(raw) }
          const text = String(item.text || '').trim()
          if (!text) continue
          const chapterId = chapter.chapterId || chapter.id || ''
          out.push({
            id: item.id || `${chapterId}-${index}`, index, chapterId,
            chapterTitle: chapter.title || chapterId, versionId: chapter.versionId || record.versionId || '',
            order: chapter.order ?? 0, text, status: nwForeshadowStatus(item.status), threadId: item.threadId || '',
            quote: item.quote || item.source?.quote || '', plannedReveal: item.plannedReveal || '', resolvedAt: item.resolvedAt || '',
            source: item.source || null, origin: item.origin || '', raw: item,
            rawId: item.id || '',
          })
        }
      }
      out.sort((left, right) => left.order - right.order)
      return out
    }

    function nwForeshadowView(data) {
      const hasThreads = Array.isArray(data?.threads)
      const threads = hasThreads
        ? data.threads.filter(thread => thread && typeof thread === 'object').map(thread => ({ ...thread, status: nwForeshadowStatus(thread.status), events: nwList(thread.events) }))
        : []
      const legacy = nwForeshadowLegacyItems(data)
      const useThreads = hasThreads && (threads.length > 0 || legacy.length === 0)
      const rows = useThreads ? threads : legacy
      const resolvedCount = rows.filter(row => row.status === 'resolved').length
      const deferredCount = rows.filter(row => row.status === 'deferred').length
      return { hasThreads, useThreads, threads, legacy, rows, total: rows.length, resolvedCount, deferredCount, openCount: rows.length - resolvedCount }
    }

    function nwBoardChapterOptions(data, chapters, chapterIndex = null) {
      const out = []
      const seen = new Set()
      const index = chapterIndex || nwBuildChapterIndex(chapters, { fullDirectory: true })
      const push = item => {
        const cid = String(item?.chapterId || item?.id || '')
        if (!cid || seen.has(cid)) return
        seen.add(cid)
        const entry = index.get(cid)
        const label = entry
          ? nwChapterDisplayName(cid, index)
          : (item?.title ? nwChapterDisplayName({ id: cid, title: item.title, order: item.order }, index) : nwChapterDisplayName(cid, index))
        out.push({ chapterId: cid, title: label || NW_CHAPTER_PENDING_TEXT })
      }
      for (const ch of nwList(chapters)) push(ch)
      for (const ch of nwList(data?.chapters)) push(ch)
      return out
    }

    function ForeshadowBoard({ call, workId, data, chapters, defaultChapterId = '', filter = 'all', query = '', onSaved, onLocate = null, onOpenChapter = null, compact = false, editStore = null, onDirtyChange = null, disabled = false, focusedThreadId = '', onFocusThread = null }) {
      const [, setEditRev] = useState(0)
      const [localEdit, setLocalEdit] = useState(null)
      const [saving, setSaving] = useState(false)
      const [notice, setNotice] = useState(null)
      const boardRef = useRef(null)
      const edit = editStore ? editStore.current : localEdit
      const setEdit = next => {
        if (editStore) {
          editStore.current = typeof next === 'function' ? next(editStore.current) : next
          setEditRev(value => value + 1)
        } else setLocalEdit(typeof next === 'function' ? next(localEdit) : next)
      }
      const view = nwForeshadowView(data)
      const directoryIndex = nwBuildChapterIndex(chapters, { fullDirectory: true })
      const memoryIndex = nwBuildChapterIndex(nwList(data?.chapters).map(ch => ({ id: ch.chapterId || ch.id, title: ch.title, order: ch.order })), {})
      const chapterIndex = nwMergeChapterIndexes(directoryIndex, memoryIndex)
      const chapterLabel = (chapterId, recordedTitle = '') => nwChapterDisplayName(chapterId || '', chapterIndex, { recordedTitle })
      const chapterOptions = nwBoardChapterOptions(data, chapters, chapterIndex)
      const threadLabels = new Map()
      {
        const bases = view.threads.filter(thread => thread.threadId).map(thread => {
          const firstEvent = nwList(thread.events).find(event => event && typeof event === 'object')
          const firstChapter = thread.firstChapterId ? chapterLabel(thread.firstChapterId, firstEvent?.chapterTitle) : '未记录'
          return { thread, base: `${NW_FORESHADOW_STATUS_TEXT[thread.status] || thread.status} · ${nwForeshadowTitle(thread)} · 首见 ${firstChapter}` }
        })
        const counts = new Map()
        for (const entry of bases) counts.set(entry.base, (counts.get(entry.base) || 0) + 1)
        const seen = new Map()
        for (const entry of bases) {
          const total = counts.get(entry.base) || 1
          let label = entry.base
          if (total > 1) {
            const position = (seen.get(entry.base) || 0) + 1
            seen.set(entry.base, position)
            label = `${entry.base}（同名线索 ${position}）`
          }
          threadLabels.set(entry.thread.threadId, label)
        }
      }

      const recordListFor = chapterId => {
        const entry = nwList(data?.chapters).find(ch => (ch.chapterId || ch.id) === chapterId)
        let list = entry?.record?.foreshadowing
        if (!Array.isArray(list) && data?.chapterId === chapterId) list = data?.selected?.foreshadowing
        return Array.isArray(list) ? list : []
      }
      const findIndexById = (list, id) => (id ? list.findIndex(item => item && typeof item === 'object' && item.id === id) : -1)
      const fieldsOf = item => ({
        text: String(item?.text || ''), status: nwForeshadowStatus(item?.status),
        plannedReveal: String(item?.plannedReveal || ''), resolvedAt: String(item?.resolvedAt || ''), threadId: String(item?.threadId || ''),
      })
      const currentFields = edit?.fields || {}
      const editDirty = Boolean(edit && (edit.isNew
        ? Boolean(String(currentFields.text || '').trim() || ['status', 'plannedReveal', 'resolvedAt', 'threadId'].some(key => String(currentFields[key] || '') !== String(edit.base?.[key] || '')))
        : ['text', 'status', 'plannedReveal', 'resolvedAt', 'threadId'].some(key => String(currentFields[key] || '') !== String(edit.base?.[key] || ''))))
      useEffect(() => { if (onDirtyChange) onDirtyChange(editDirty) }, [editDirty])

      const startNew = thread => {
        if (disabled || saving || !data) return
        if (editDirty && !nwConfirmDiscard('伏笔修改尚未保存，切换将放弃。继续吗？')) return
        const base = { text: '', status: 'open', plannedReveal: String(thread?.plannedReveal || ''), resolvedAt: '', threadId: String(thread?.threadId || '') }
        setEdit({ isNew: true, chapterId: defaultChapterId || chapterOptions[0]?.chapterId || '', index: -1, id: '', originalThreadId: String(thread?.threadId || ''), fields: { ...base }, base: { ...base } })
        setNotice(null)
      }
      const startEditThreadEvent = (thread, event) => {
        if (disabled || saving) return
        const chapterId = event.chapterId || ''
        const list = recordListFor(chapterId)
        const index = findIndexById(list, event.id)
        if (index < 0) {
          setNotice({ kind: 'error', text: `在「${chapterLabel(chapterId)}」的原始伏笔条目里找不到这条事件，可能已被修改；请刷新后重试。` })
          return
        }
        if (editDirty && !nwConfirmDiscard('伏笔修改尚未保存，切换将放弃。继续吗？')) return
        const base = fieldsOf(list[index])
        if (!base.threadId) base.threadId = String(event.threadId || thread?.threadId || '')
        setEdit({ isNew: false, chapterId, index, id: list[index].id || event.id || '', originalThreadId: String(event.threadId || thread?.threadId || ''), fields: { ...base }, base: { ...base } })
        setNotice(null)
      }
      const startEditLegacy = item => {
        if (disabled || saving) return
        const list = recordListFor(item.chapterId)
        const index = Number.isInteger(item.index) ? item.index : -1
        const target = index >= 0 ? list[index] : null
        if (!target || typeof target !== 'object' || (item.rawId && target.id !== item.rawId)) {
          setNotice({ kind: 'error', text: '找不到这条伏笔的原始条目，可能已被修改；请刷新后重试。' })
          return
        }
        if (editDirty && !nwConfirmDiscard('伏笔修改尚未保存，切换将放弃。继续吗？')) return
        const base = fieldsOf(target)
        if (!base.threadId) base.threadId = String(item.threadId || '')
        setEdit({ isNew: false, chapterId: item.chapterId, index, id: target.id || '', originalThreadId: String(item.threadId || ''), fields: { ...base }, base: { ...base } })
        setNotice(null)
      }
      const save = async () => {
        if (!edit || saving) return
        const body = String(edit.fields?.text || '').trim()
        const chapterId = edit.chapterId || defaultChapterId
        if (!body) { setNotice({ kind: 'error', text: '请先填写伏笔内容，再保存。' }); return }
        if (!chapterId) { setNotice({ kind: 'error', text: '请选择伏笔所属章节。' }); return }
        setSaving(true); setNotice(null)
        try {
          const currentList = recordListFor(chapterId)
          const list = currentList.map(item => (item && typeof item === 'object' ? { ...item } : item))
          const status = nwForeshadowStatus(edit.fields.status)
          const nextFields = {
            text: body, status,
            plannedReveal: String(edit.fields.plannedReveal || '').trim(),
            resolvedAt: status === 'resolved' ? String(edit.fields.resolvedAt || '').trim() : '',
          }
          const threadId = String(edit.fields.threadId || '').trim()
          if (threadId) nextFields.threadId = threadId
          if (edit.isNew) {
            list.push(nextFields)
          } else {
            const prev = list[edit.index]
            if (!prev || typeof prev !== 'object') throw new Error('要修改的伏笔条目已不存在，请刷新后重试。')
            if (edit.id && prev.id !== edit.id) throw new Error('原始伏笔条目已变化，请刷新后重试。')
            list[edit.index] = { ...prev, ...nextFields }
            if (!threadId && prev.threadId) list[edit.index].threadId = prev.threadId
          }
          await call('updateMemory', { workId, chapterId, foreshadowing: list })
          const wasNew = edit.isNew
          const savedChapterName = chapterLabel(chapterId)
          const linkedThread = threadId ? view.threads.find(item => item.threadId === threadId) : null
          const linkedLabel = linkedThread ? nwForeshadowTitle(linkedThread) : '已有线索'
          setEdit(null)
          setNotice({ kind: 'success', text: wasNew
            ? `已在「${savedChapterName}」新增伏笔记录${threadId ? `，并关联线索「${linkedLabel}」` : ''}；其他章节与其他前情条目不变。`
            : `已保存「${savedChapterName}」的伏笔纠正；原条目的内部关联、来源与事件记录随原条目保留。` })
          if (onSaved) await onSaved(chapterId)
        } catch (error) {
          setNotice({ kind: 'error', text: errorGuide('保存伏笔', error, '已有前情、资料与正文没有改动，编辑框内容仍保留', '请检查后重试') })
        } finally { setSaving(false) }
      }

      const q = String(query || '').trim().toLowerCase()
      const statusPass = status => filter === 'resolved' ? status === 'resolved'
        : filter === 'deferred' ? status === 'deferred'
          : filter === 'open' ? status !== 'resolved' : true
      const shownThreads = view.useThreads ? view.threads.filter(thread => {
        if (!statusPass(thread.status)) return false
        if (!q) return true
        const events = nwList(thread.events)
        const hay = [thread.threadId, thread.text, thread.plannedReveal, thread.resolvedAt, thread.firstChapterId, thread.latestChapterId, thread.invalidReason,
          ...events.map(ev => `${ev?.text || ''} ${ev?.chapterId || ''} ${ev?.chapterTitle || ''} ${ev?.versionId || ''} ${ev?.quote || ''} ${ev?.plannedReveal || ''} ${ev?.resolvedAt || ''}`)].join(' ')
        return hay.toLowerCase().includes(q)
      }) : []
      const shownLegacy = view.useThreads ? [] : view.legacy.filter(item => statusPass(item.status)
        && (!q || `${item.text} ${item.plannedReveal} ${item.resolvedAt} ${item.chapterTitle} ${item.chapterId} ${item.versionId} ${item.quote} ${item.threadId}`.toLowerCase().includes(q)))

      const renderEditor = () => {
        if (!edit) return null
        const fields = edit.fields || {}
        const status = nwForeshadowStatus(fields.status)
        const threadChoices = view.threads.filter(thread => thread.threadId)
        const baseThreadId = edit.originalThreadId || ''
        const baseThread = threadChoices.find(thread => thread.threadId === baseThreadId) || null
        const baseThreadLabel = baseThreadId ? (threadLabels.get(baseThreadId) || (baseThread ? nwForeshadowTitle(baseThread) : '')) : ''
        const busyHere = Boolean(disabled || saving)
        return h('div', { className: compact ? 'nw-card' : 'nw-alert nw-alert-info', style: { marginTop: compact ? 8 : 6 } },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, edit.isNew ? (baseThreadId ? '追加线索事件 / 关联收束（未保存）' : '新增伏笔（未保存）') : `编辑伏笔事件 · ${chapterLabel(edit.chapterId)}`),
            editDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : null),
          edit.isNew ? field('所属章节', h('select', { className: 'nw-select', disabled: busyHere, value: edit.chapterId, onChange: event => setEdit(prev => ({ ...prev, chapterId: event.target.value })) },
            chapterOptions.map(ch => h('option', { key: ch.chapterId, value: ch.chapterId }, ch.title)))) : null,
          field('关联已有线索', h('select', { className: 'nw-select', disabled: Boolean(busyHere || !threadChoices.length), value: fields.threadId || '', onChange: event => setEdit(prev => ({ ...prev, fields: { ...prev.fields, threadId: event.target.value } })) },
            h('option', { value: '' }, baseThreadId ? `保持当前关联${baseThreadLabel ? `（${baseThreadLabel}）` : ''}` : '不关联（独立线索）'),
            threadChoices.map(thread => h('option', { key: thread.threadId, value: thread.threadId }, threadLabels.get(thread.threadId) || `${NW_FORESHADOW_STATUS_TEXT[thread.status] || thread.status} · ${nwForeshadowTitle(thread)}`)))),
          !threadChoices.length
            ? h('div', { className: 'nw-muted nw-small' }, '还没有可关联的已有线索；新记录会先作为独立线索显示。')
            : h('div', { className: 'nw-muted nw-small' }, '可把这条记录挂到已有线索上；同名线索按首见出处区分，不会自动合并。'),
          field('伏笔 / 事件内容 *', h('textarea', { className: 'nw-textarea', rows: 3, disabled: busyHere, value: fields.text || '', placeholder: '这条线索埋下了什么，或本次推进 / 暂缓 / 收束了什么', onChange: event => setEdit(prev => ({ ...prev, fields: { ...prev.fields, text: event.target.value } })) })),
          field('事件状态', h('select', { className: 'nw-select', disabled: busyHere, value: status, onChange: event => setEdit(prev => ({ ...prev, fields: { ...prev.fields, status: event.target.value } })) },
            h('option', { value: 'open' }, '推进中（未回收）'), h('option', { value: 'deferred' }, '暂缓（延后兑现）'), h('option', { value: 'resolved' }, '已回收（收束）'))),
          field('预计兑现 / 计划揭晓（延后时更新）', h('input', { className: 'nw-input', disabled: busyHere, value: fields.plannedReveal || '', placeholder: '例如：第二卷末尾 / 第十二章', onChange: event => setEdit(prev => ({ ...prev, fields: { ...prev.fields, plannedReveal: event.target.value } })) })),
          status === 'resolved' ? field('回收于（章节 / 位置）', h('input', { className: 'nw-input', disabled: busyHere, value: fields.resolvedAt || '', placeholder: '例如：第二十章码头对峙', onChange: event => setEdit(prev => ({ ...prev, fields: { ...prev.fields, resolvedAt: event.target.value } })) })) : null,
          h('div', { className: 'nw-muted nw-small' }, edit.isNew ? '新记录会追加到所选章节的前情伏笔列表；不改正文或正式设定。' : '只更新这一条；原有来源、核验与事件记录保留。'),
          h('div', { className: 'nw-dock-form-actions' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busyHere || !editDirty || !String(fields.text || '').trim()), onClick: save }, saving ? '保存中…' : '保存伏笔纠正'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busyHere, onClick: () => { setEdit(null); setNotice(null) } }, '取消')))
      }

      const eventChapterLabel = (chapterId, recordedTitle) => chapterId ? chapterLabel(chapterId, recordedTitle || '') : '章节未记录'
      const eventJump = (chapterId, quote, verified, versionId, threadId = '') => {
        if (!chapterId || !chapterIndex.has(chapterId)) return null
        const safeQuote = quote && verified === true ? quote : ''
        const markFocus = () => {
          if (threadId && typeof onFocusThread === 'function') onFocusThread(threadId)
        }
        if (safeQuote && typeof onLocate === 'function') return () => {
          markFocus()
          onLocate({ chapterId, quote: safeQuote, ...(versionId ? { versionId } : {}) })
        }
        if (typeof onOpenChapter === 'function') return () => {
          markFocus()
          onOpenChapter(chapterId, versionId || undefined)
        }
        return null
      }

      const renderThread = thread => {
        const events = nwList(thread.events)
        const status = nwForeshadowStatus(thread.status)
        const manual = [thread.title, thread.heading, thread.label, thread.name].map(value => typeof value === 'string' ? value.trim() : '').find(value => value && value !== thread.threadId) || ''
        const title = manual || nwForeshadowTitle(thread)
        const fullText = String(thread.text || '').trim()
        const showDesc = Boolean(fullText) && nwDisplayTextKey(fullText) !== nwDisplayTextKey(manual || title)
        const firstEvent = events.find(event => event && typeof event === 'object') || null
        const validEvents = events.filter(event => event && typeof event === 'object' && event.valid !== false)
        const lastEvent = validEvents[validEvents.length - 1] || events.filter(event => event && typeof event === 'object').slice(-1)[0] || null
        const firstId = String(thread.firstChapterId || firstEvent?.chapterId || '')
        const latestId = String(thread.latestChapterId || lastEvent?.chapterId || '')
        const firstLabel = firstId ? eventChapterLabel(firstId, firstEvent?.chapterTitle) : '未记录'
        const latestLabel = latestId ? eventChapterLabel(latestId, lastEvent?.chapterTitle) : '未记录'
        const sameEnds = Boolean(firstId && latestId && firstLabel === latestLabel)
        const seenTexts = new Set([nwDisplayTextKey(thread.text)])
        return h('article', {
          key: thread.threadId || title,
          className: `nw-dock-foreshadow is-thread is-${status}${status === 'resolved' ? ' is-resolved' : ''}${focusedThreadId && focusedThreadId === thread.threadId ? ' is-history-focus' : ''}`,
          'data-thread-id': thread.threadId || undefined,
          'aria-current': focusedThreadId && focusedThreadId === thread.threadId ? 'true' : undefined,
        },
          h('div', { className: 'nw-row-between nw-foreshadow-head' },
            h('div', { className: 'nw-row' },
              h('span', { className: `nw-tag nw-foreshadow-status is-${status}` }, nwForeshadowStatusText(status)),
              thread.needsVerification ? h('span', { className: 'nw-tag nw-tag-error' }, '待核对') : null),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(disabled || saving), onClick: () => startNew(thread) }, '＋ 追加事件')),
          h('div', { className: 'nw-foreshadow-title' }, title),
          showDesc ? (manual || fullText.length <= 28 || title.endsWith('…') === false
            ? h('div', { className: 'nw-foreshadow-desc nw-small', style: { whiteSpace: 'pre-wrap' } }, fullText)
            : h('details', { className: 'nw-foreshadow-desc' },
                h('summary', null, '展开完整内容'),
                h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, fullText))) : null,
          h('div', { className: 'nw-foreshadow-meta nw-small' },
            sameEnds ? `首见 / 最近：${firstLabel}` : `首见：${firstLabel} · 最近：${latestLabel}`,
            ` · 预计揭晓：${nwReadableRef(thread.plannedReveal, chapterIndex) || '未填写'}`,
            status === 'resolved' ? ` · 回收：${nwReadableRef(thread.resolvedAt, chapterIndex) || '位置未填写'}` : ''),
          thread.needsVerification
            ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, `待核对：${thread.invalidReason || '部分事件来源缺失或已失效；当前状态只按有效事件计算'}`)
            : null,
          h('div', { className: 'nw-foreshadow-timeline' },
            h('div', { className: 'nw-section-title' }, events.length ? `发展记录（${events.length}）` : '发展记录'),
            events.length ? events.map((rawEvent, index) => {
              const event = rawEvent && typeof rawEvent === 'object' ? rawEvent : { text: String(rawEvent || '') }
              const evStatus = nwForeshadowStatus(event.status || thread.status)
              const kind = ['planted', 'advanced', 'deferred', 'resolved', 'updated'].includes(event.kind) ? event.kind : (index === 0 ? 'planted' : 'updated')
              const valid = event.valid !== false
              const chapterId = String(event.chapterId || '')
              const chapterName = eventChapterLabel(chapterId, event.chapterTitle)
              const versionName = event.versionId ? nwVersionDisplayName(event.versionId, null) : ''
              const quote = String(event.quote || event.source?.quote || '').trim()
              const verified = event.verified !== undefined ? event.verified : (event.source && typeof event.source === 'object' ? event.source.verified : undefined)
              const rejected = Boolean(event.source && event.source.quoteRejected)
              const verifiedLabel = quote ? (verified === true ? '引文已核验' : verified === false ? (rejected ? '引文未逐字命中' : '引文待核验') : '未标核验') : ''
              const canEdit = Boolean(chapterId) && !disabled && !saving
              const jump = valid ? eventJump(chapterId, quote, verified, event.versionId, thread.threadId || '') : null
              const eventText = String(event.text || '').trim()
              const duplicateText = !eventText || seenTexts.has(nwDisplayTextKey(eventText))
              if (eventText) seenTexts.add(nwDisplayTextKey(eventText))
              return h('div', {
                key: event.id || `event-${index}`,
                className: `nw-foreshadow-event${valid ? '' : ' is-invalid'}${duplicateText ? ' is-condensed' : ''}`,
                'data-event-id': event.id || undefined,
              },
                h('div', { className: 'nw-foreshadow-event-head' },
                  h('span', { className: `nw-tag nw-foreshadow-kind is-${kind}` }, NW_FORESHADOW_KIND_TEXT[event.kind] || nwForeshadowStatusText(evStatus)),
                  jump
                    ? h('button', {
                        type: 'button', className: 'nw-link-btn',
                        title: `打开 ${chapterName}${versionName ? ` · ${versionName}` : ''}${quote && verified === true ? ' 并定位引文' : ''}`,
                        onClick: jump,
                      }, chapterName)
                    : h('span', { className: 'nw-foreshadow-chapter' }, chapterName),
                  versionName ? h('span', { className: 'nw-muted nw-small' }, `· ${versionName}`) : null,
                  !valid ? h('span', { className: 'nw-tag nw-tag-error' }, '来源已失效') : null,
                  quote ? h('span', { className: `nw-tag ${verified === true ? 'nw-tag-verified' : 'nw-tag-warn'}` }, verifiedLabel) : null,
                  event.origin === 'author' ? h('span', { className: 'nw-tag' }, '作者纠正') : null,
                  canEdit ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(disabled || saving), onClick: () => startEditThreadEvent(thread, event) }, '编辑事件') : null),
                duplicateText ? null : h('div', { className: 'nw-foreshadow-event-text nw-small' }, event.text),
                quote ? h('div', { className: 'nw-foreshadow-quote' }, `“${quote}”`) : null,
                !valid && event.invalidReason ? h('div', { className: 'nw-muted nw-small' }, `失效原因：${event.invalidReason}`) : null,
                (event.plannedReveal && event.plannedReveal !== thread.plannedReveal) || (evStatus === 'resolved' && event.resolvedAt && event.resolvedAt !== thread.resolvedAt)
                  ? h('div', { className: 'nw-muted nw-small' }, [
                      event.plannedReveal && event.plannedReveal !== thread.plannedReveal ? `预计揭晓：${nwReadableRef(event.plannedReveal, chapterIndex)}` : '',
                      evStatus === 'resolved' && event.resolvedAt && event.resolvedAt !== thread.resolvedAt ? `回收：${nwReadableRef(event.resolvedAt, chapterIndex)}` : '',
                    ].filter(Boolean).join(' · '))
                  : null)
            }) : h('div', { className: 'nw-muted nw-small' }, '还没有事件记录；不补出未记录的推进，也不默认已核验。')))
      }

      const renderLegacy = item => {
        const status = nwForeshadowStatus(item.status)
        const manual = [item.raw?.title, item.raw?.label, item.raw?.name].map(value => typeof value === 'string' ? value.trim() : '').find(Boolean) || ''
        const title = manual || nwForeshadowTitle(item)
        const text = String(item.text || '').trim()
        const quote = String(item.quote || '').trim()
        const verified = item.raw?.verified !== undefined ? item.raw.verified : (item.raw?.source && typeof item.raw.source === 'object' ? item.raw.source.verified : undefined)
        const chapterName = eventChapterLabel(item.chapterId, item.chapterTitle)
        const versionName = item.versionId ? nwVersionDisplayName(item.versionId, null) : ''
        const jump = item.chapterId && chapterIndex.has(item.chapterId) ? eventJump(item.chapterId, quote, verified, item.versionId, item.threadId || item.raw?.threadId || '') : null
        return h('article', { key: `${item.chapterId}-${item.index}-${item.id}`, className: `nw-dock-foreshadow is-legacy is-${status}${status === 'resolved' ? ' is-resolved' : ''}` },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-row' },
              h('span', { className: `nw-tag nw-foreshadow-status is-${status}` }, nwForeshadowStatusText(status)),
              item.origin === 'author' ? h('span', { className: 'nw-tag' }, '作者纠正') : null),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(disabled || saving), onClick: () => startEditLegacy(item) }, '编辑')),
          h('div', { className: 'nw-foreshadow-title' }, title),
          text && nwDisplayTextKey(text) !== nwDisplayTextKey(title)
            ? h('div', { className: 'nw-foreshadow-desc nw-small', style: { whiteSpace: 'pre-wrap' } }, text) : null,
          h('div', { className: 'nw-foreshadow-meta nw-small' },
            h('span', { className: 'nw-muted' }, '计划揭晓：'), nwReadableRef(item.plannedReveal, chapterIndex) || '未填写',
            status === 'resolved' ? h(React.Fragment, null, ' · ', h('span', { className: 'nw-muted' }, '回收：'), nwReadableRef(item.resolvedAt, chapterIndex) || '位置未填写') : null),
          h('div', { className: 'nw-foreshadow-event is-condensed' },
            h('div', { className: 'nw-foreshadow-event-head' },
              h('span', { className: 'nw-tag nw-foreshadow-kind is-planted' }, NW_FORESHADOW_KIND_TEXT[item.raw?.event] || '埋设'),
              jump ? h('button', { type: 'button', className: 'nw-link-btn', onClick: jump }, chapterName) : h('span', { className: 'nw-foreshadow-chapter' }, chapterName),
              versionName ? h('span', { className: 'nw-muted nw-small' }, `· ${versionName}`) : null,
              quote ? h('span', { className: `nw-tag ${verified === true ? 'nw-tag-verified' : 'nw-tag-warn'}` }, verified === true ? '引文已核验' : verified === false ? '引文待核验' : '未标核验') : null),
            quote ? h('div', { className: 'nw-foreshadow-quote' }, `“${quote}”`) : null))
      }

      useEffect(() => {
        if (!focusedThreadId) return undefined
        const root = boardRef.current
        if (!root || typeof root.querySelectorAll !== 'function') return undefined
        const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : fn => setTimeout(fn, 0)
        const id = raf(() => {
          try {
            const node = Array.from(root.querySelectorAll('[data-thread-id]'))
              .find(el => el.getAttribute?.('data-thread-id') === focusedThreadId)
            node?.scrollIntoView?.({ block: 'nearest' })
          } catch {}
        })
        return () => { if (typeof cancelAnimationFrame === 'function' && typeof requestAnimationFrame === 'function') cancelAnimationFrame(id); else clearTimeout(id) }
      }, [focusedThreadId, shownThreads.length, filter, query])
      const shown = view.useThreads ? shownThreads : shownLegacy
      return h('div', { className: 'nw-list', ref: boardRef },
        notice ? h(Notice, { notice, onDismiss: () => setNotice(null) }) : null,
        h('div', { className: 'nw-row-between', style: { marginTop: 4 } },
          h('div', { className: 'nw-muted nw-small' }, view.useThreads
            ? `按线索合并：共 ${view.total} 条 · 未回收 ${view.openCount}${view.deferredCount ? `（含暂缓 ${view.deferredCount}）` : ''} · 已回收 ${view.resolvedCount}`
            : '暂按各章原始伏笔条目显示（未合并）。'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(disabled || saving || !data), onClick: () => startNew(null) }, '＋ 新增伏笔')),
        renderEditor(),
        shown.length ? shown.map(item => (view.useThreads ? renderThread(item) : renderLegacy(item)))
          : h('div', { className: 'nw-card nw-empty' }, h('div', { className: 'nw-muted' }, data ? (q || filter !== 'all' ? '当前筛选下没有伏笔记录。' : '还没有伏笔线索；可点“＋ 新增伏笔”记录第一条。') : '还没有读取到前情记录。')),
        h('div', { className: 'nw-muted nw-small' }, view.useThreads
          ? '带“已失效”的事件保留为历史，但不计入当前线索状态。'
          : '旧记录按各章原条目显示。'))
    }


    function contextSourceText(source = {}) {
      return [source.label, source.workId, source.chapterId, source.versionId, source.character,
        source.factId, source.id, source.updatedAt || source.capturedAt, source.sourceDigest, source.url].filter(Boolean).join(' · ')
    }

    function MaterialUsageList({ manifest }) {
      const [open, setOpen] = useState(false)
      return h('details', { className: 'nw-details', onToggle: event => setOpen(event.currentTarget.open) },
        h('summary', null, `资料使用清单（${manifest.length} 类）`),
        open ? manifest.map(item => h(MaterialUsageGroup, { key: item.key, item })) : null)
    }

    function MaterialUsageGroup({ item }) {
      const [open, setOpen] = useState(false)
      return h('details', { className: 'nw-details nw-small', onToggle: event => setOpen(event.currentTarget.open) },
        h('summary', null, `${item.title} · 可用 ${item.available} / 入选 ${item.selected} / 装入 ${item.included}${item.partial ? ` / 部分裁切 ${item.partial}` : ''}${item.wholeBlockUnused ? ' · 整块未用' : ''}`),
        open ? h('div', null,
          h('div', { className: 'nw-muted' }, item.reason || ''),
          (item.items || []).map((entry, index) => h('div', { key: index, className: 'nw-note nw-small' },
            h('div', { className: 'nw-muted' }, contextSourceText(entry.source)),
            Object.entries(entry.source?.fields || {}).map(([key, source]) =>
              h('div', { key, className: 'nw-muted' }, `${key} · ${contextSourceText(source)}`)),
            (entry.source?.events || []).map((source, index) =>
              h('div', { key: index, className: 'nw-muted' }, contextSourceText(source))),
            entry.range ? h('div', { className: 'nw-muted' }, `原文第 ${entry.range.start + 1}–${entry.range.end} 字符`) : null,
            entry.reason ? h('div', { className: 'nw-muted' }, entry.reason) : null,
            entry.sha256 ? h('div', { className: 'nw-muted', title: entry.sha256 }, `引用快照指纹 ${entry.sha256.slice(0, 12)} · ${entry.chars} 字符`) : null,
            h('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, entry.text || entry.preview || ''))),
          (item.omissions || []).length ? h('details', { className: 'nw-details' },
            h('summary', null, `筛选与裁切原因（${item.omitted} 条）`),
            item.omissions.map((entry, index) => h('div', { key: index },
              h('div', null, `${entry.reason} · ${entry.count} 条`),
              entry.sources?.length ? h('div', { className: 'nw-muted' }, entry.sources.map(contextSourceText).filter(Boolean).join('；')) : null))) : null) : null)
    }

    function ContextDeliveryAttempts({ delivery }) {
      const attempts = delivery?.attempts || []
      if (!attempts.length) return null
      const fields = [
        ['inputTokens', '输入'], ['cacheReadTokens', '缓存读取'], ['cacheWriteTokens', '缓存写入'],
        ['outputTokens', '输出'], ['reasoningTokens', '推理'],
      ]
      return h('details', { className: 'nw-details nw-small' },
        h('summary', null, `模型请求记录（${attempts.length} 次尝试）`),
        attempts.map(item => {
          const actual = fields.filter(([key]) => Number.isFinite(item.usage?.[key]))
            .map(([key, label]) => `${label} ${item.usage[key]}`)
          return h('div', { key: item.attempt, className: 'nw-note nw-small' },
            h('div', null, `第 ${item.attempt} 次 · ${[item.provider, item.model].filter(Boolean).join('/')} · ${deliveryInfo(item).text}`),
            item.requestedAt ? h('div', { className: 'nw-muted' }, `发起时间 ${fmtTime(item.requestedAt)}`) : null,
            h('div', { className: 'nw-muted' }, actual.length ? `模型回报 Token · ${actual.join(' / ')}` : '模型 Token 用量未知'),
            item.error?.message ? h('div', { className: 'nw-muted' }, item.error.message) : null,
            item.context ? h('div', null,
              h('div', null, `该次组装 ${item.context.budget.requestChars} / ${item.context.budget.maxInputChars} 字符`),
              (item.context.warnings || []).length ? h('div', { className: 'nw-muted' }, item.context.warnings.join('；')) : null,
              h(MaterialUsageList, { manifest: item.context.manifest })) : null)
        }))
    }

    function ContextUsage({ context, title = '本次写作资料', defaultOpen = false, onOverrideException, onExcludeTechnique, onManualTechnique, overrideDisabled = false, chapters = null, chapterIndex = null }) {
      if (!context) return null
      const refIndex = chapterIndex || (chapters ? nwBuildChapterIndex(chapters, { fullDirectory: true }) : new Map())
      const summaries = Array.isArray(context.recentSummaries) ? context.recentSummaries : []
      const memoryHits = Array.isArray(context.retrievedMemory) ? context.retrievedMemory : []
      const knowledge = Array.isArray(context.retrievedKnowledge) ? context.retrievedKnowledge : []
      const manifest = Array.isArray(context.manifest) ? context.manifest : []
      const budget = context.budget || {}
      const deliveryRecord = context.delivery || context.summary?.delivery
      const delivery = deliveryInfo(deliveryRecord)
      const currentManifest = context.manifestVersion === 2
      const summary = context.summary && typeof context.summary === 'object' ? context.summary : {}
      const pickList = key => (Array.isArray(summary[key]) ? summary[key] : (Array.isArray(context[key]) ? context[key] : []))
      const characterSnapshots = pickList('characterSnapshots')
      const foreshadowing = pickList('foreshadowing')
      const readerKnown = pickList('readerKnown')
      const objectiveFacts = pickList('objectiveFacts')
      const cognitionWarnings = []
      for (const snap of characterSnapshots) {
        if (!snap || typeof snap !== 'object') continue
        if (snap.ambiguous) cognitionWarnings.push(`人物 ${snap.name || '未命名'} 同名/指代歧义${nwList(snap.candidateNames).length ? `（候选：${nwList(snap.candidateNames).join('、')}）` : ''}`)
        if (snap.needsVerification) cognitionWarnings.push(`人物 ${snap.name || '未命名'} 待核对`)
      }
      for (const item of foreshadowing) {
        if (!item || typeof item !== 'object') continue
        const label = String(item.text || item.threadId || '').slice(0, 24)
        if (item.needsVerification) cognitionWarnings.push(`伏笔${label ? `“${label}”` : ''}待核对${item.invalidReason ? `：${item.invalidReason}` : ''}`)
      }
      const hasCognition = characterSnapshots.length > 0 || foreshadowing.length > 0 || readerKnown.length > 0 || objectiveFacts.length > 0
      return h('details', { className: 'nw-alert nw-alert-info', open: defaultOpen || delivery.status === 'preview' ? true : undefined },
        h('summary', { style: { cursor: 'pointer', fontSize: 'var(--nw-action)', fontWeight: 600 } }, `${title}${delivery.text ? ` · ${delivery.text}` : ''}`),

        h('div', { className: 'nw-muted nw-small', style: { marginTop: 4 } },
          `${context.sourceTag || (context.batchId ? '这批草稿的临时前情（未确认）' : '正式前情')} · ${budget.requestChars ?? budget.usedChars ?? context.promptChars ?? '?'} / ${budget.maxInputChars ?? '?'} 字符${budget.systemChars ? '（含系统提示）' : ''}${budget.estimatedInputTokens ? ` · 估算输入 ${budget.estimatedInputTokens} Token` : ''}${budget.contextWindow ? ` · 模型窗口 ${budget.contextWindow} Token` : ''}`),
        (context.warnings || []).length ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status', style: { marginTop: 4 } }, context.warnings.join('；')) : null,
        h(ContextDeliveryAttempts, { delivery: deliveryRecord }),
        (context.aliasExpansions || []).length ? h('div', { className: 'nw-small' }, `别名扩展：${context.aliasExpansions.map(item => `${item.alias}→${item.name}`).join('、')}`) : null,
        h(TechniqueUsageSummary, { context, onOverrideException, onExcludeTechnique, onManualTechnique, disabled: overrideDisabled }),
        !currentManifest && hasCognition ? h('div', { style: { marginTop: 6 } },
          h('div', { className: 'nw-section-title' }, '本章认知核对（人物所知 / 读者已知 / 有效伏笔 / 待核警告）'),
          cognitionWarnings.length
            ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, `待核警告：${cognitionWarnings.join('；')}`)
            : h('div', { className: 'nw-muted nw-small' }, '没有待核警告。'),
          characterSnapshots.length ? h('div', { style: { marginTop: 4 } },
            h('div', { className: 'nw-small', style: { fontWeight: 600 } }, `本章人物所知（截至本章，共 ${characterSnapshots.length} 条快照）`),
            h(CharacterSnapshotList, { snapshots: characterSnapshots, chapterIndex: refIndex })) : null,
          objectiveFacts.length ? h(NwTextBlock, { label: '客观事实（截至本章已成立，不等于人物已知）', value: objectiveFacts, chapterIndex: refIndex }) : null,
          readerKnown.length ? h(NwTextBlock, { label: '读者已知（正文揭示位置以内，不提前泄露未来）', value: readerKnown, chapterIndex: refIndex }) : null,
          foreshadowing.length ? h('div', { style: { marginTop: 4 } },
            h('div', { className: 'nw-small', style: { fontWeight: 600 } }, `有效伏笔（尚未回收 / 暂缓，共 ${foreshadowing.length} 条）`),
            foreshadowing.map((item, index) => {
              if (!item || typeof item !== 'object') return h('div', { key: index, className: 'nw-small' }, `· ${String(item || '')}`)
              const status = nwForeshadowStatus(item.status)
              return h('div', { key: item.threadId || item.id || index, className: 'nw-small' },
                `· [${nwForeshadowStatusText(status)}] ${nwForeshadowTitle(item) === '未命名伏笔' ? '（无文字）' : (item.text || '（无文字）')}${item.plannedReveal ? `（预计揭晓：${nwReadableRef(item.plannedReveal, refIndex)}）` : ''}${item.latestChapterId ? ` · 最近 ${nwChapterDisplayName(item.latestChapterId, refIndex)}` : ''}`,
                item.needsVerification ? h('div', { className: 'nw-muted nw-small', style: { paddingLeft: 10 } }, `待核对${item.invalidReason ? `：${item.invalidReason}` : ''}`) : null)
            })) : null) : null,
        !currentManifest && summaries.length ? h('div', { style: { marginTop: 5 } },
          h('div', { className: 'nw-section-title' }, '每章都会参考的前情摘要'),
          summaries.map(item => h('div', { key: item.chapterId, className: 'nw-small' }, `· ${nwChapterDisplayName(item.chapterId, refIndex, { recordedTitle: item.chapterTitle || '' })}${item.versionId ? ` · ${nwVersionDisplayName(item.versionId, null)}` : ''}：${item.summaryPreview || ''}`))) : null,
        !currentManifest && memoryHits.length ? h('div', { style: { marginTop: 5 } },
          h('div', { className: 'nw-section-title' }, `找到的相关资料（${memoryHits.length} 条）`),
          memoryHits.map((item, index) => h('div', { key: item.id || index, className: 'nw-small' }, `· [${nwChapterDisplayName(item.chapterId, refIndex, { recordedTitle: item.chapterTitle || '' })}${item.versionId ? ` · ${nwVersionDisplayName(item.versionId, null)}` : ''} · ${item.type} · 分 ${item.score}] ${item.text}${item.quote ? `（原文：“${item.quote}”）` : ''}`))) : null,
        !currentManifest && knowledge.length ? h('div', { style: { marginTop: 5 } },
          h('div', { className: 'nw-section-title' }, `旧版检索记录：按当前场景找到的学到的写法（${knowledge.length} 条；兼容显示，不代表发送回执）`),
          knowledge.map((item, index) => h('div', { key: item.id || index, className: 'nw-small' }, `· ${item.name}（${item.dimension || '其他'}，${item.scope === 'general' ? '通用库' : '本书专属'}，分 ${item.score}）`))) : null,
        currentManifest ? h(MaterialUsageList, { manifest }) : manifest.length ? h('details', { style: { marginTop: 5 } },
          h('summary', { style: { cursor: 'pointer', fontSize: 'var(--nw-action)' } }, `资料清单（${manifest.length} 项，固定 ${manifest.filter(item => item.kind === 'fixed').length} / 检索 ${manifest.filter(item => item.kind === 'retrieved').length}）`),
          h('div', { className: 'nw-list', style: { marginTop: 4 } }, manifest.map((item, index) => h('div', { key: item.key || index, className: 'nw-small' },
            h('div', null, `${item.kind === 'fixed' ? '【固定】' : '【检索】'}${item.title}${item.chars ? ` · ${item.chars} 字` : ''}`),
            h('div', { className: 'nw-muted nw-small' }, `${item.reason || ''}${item.preview ? `\n${item.preview}` : ''}`))))) : null)
    }

    function ChapterContextHistory({ call, workId, chapterId, chapters }) {
      const [open, setOpen] = useState(false)
      const [log, setLog] = useState(null)
      useEffect(() => {
        if (!open) return undefined
        let active = true
        setLog(null)
        call('getContextLog', { workId, chapterId, latest: true }).then(result => {
          if (active) setLog(result)
        }).catch(error => {
          if (active) setLog({ warning: errorGuide('读取写作请求记录', error) })
        })
        return () => { active = false }
      }, [open, workId, chapterId])
      const entry = log?.entries?.find(item => item.chapterId === chapterId)
      return h('details', { className: 'nw-details', onToggle: event => setOpen(event.currentTarget.open) },
        h('summary', null, '本章最近的写作请求记录'),
        open ? h(React.Fragment, null,
          log?.warning ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, log.warning) : null,
          entry ? h(ContextUsage, { context: entry, chapters, title: `${entry.at || '试写'} · 使用详情`, defaultOpen: true })
            : !log?.warning ? h('div', { className: 'nw-muted nw-small', role: 'status' }, log ? '这一章还没有写作请求记录。' : '正在读取写作请求记录…') : null) : null)
    }

    function MemoryPanel({ call, workId, workTitle, chapters, selectedChapterId, onOpenChapter, onLocate = null, references = [], notesRevision = 0, onRemoveTaskReference, onTaskReferencesCleared }) {
      const taskReferences = Array.isArray(references) ? references : []
      const knowledgeLibrary = useKnowledgeLibrary(call, workId)
      const knowledgeScopes = useKnowledgeSelectionScopes()
      const [data, setData] = useState(null)
      const [batchState, setBatchState] = useState(null)
      const [memoryChapterId, setMemoryChapterId] = useState(selectedChapterId || '')
      const [editTarget, setEditTarget] = useState('formal')
      const [draft, setDraft] = useState(memoryDraftFromRecord(null))
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      const [contextPreview, setContextPreview] = useState(null)
      const [acceptNote, setAcceptNote] = useState('')
      const [batchForm, setBatchForm] = useState({ startChapterId: '', endChapterId: '', targetChars: 1500, instruction: '', autoReview: false, reviewInstructions: '' })
      const [batchModelOverride, setBatchModelOverride] = useState('')
      const draftKeyRef = useRef('')

      const showNotice = (kind, text) => setNotice({ kind, text })
      const showError = error => setNotice({ kind: 'error', text: errorGuide('读取或保存前情', error, '正文与已保存的稿件没有改动', '请稍后再试') })
      const chapterOptions = chapters || []
      const chapterIndex = nwBuildChapterIndex(chapterOptions, { fullDirectory: true })
      const chapterLabel = (chapterId, recordedTitle = '') => nwChapterDisplayName(chapterId || '', chapterIndex, { recordedTitle })

      const refresh = async (chapterOverride) => {
        try {
          const cid = chapterOverride || memoryChapterId || selectedChapterId || undefined
          const [mem, batch] = await Promise.all([
            call('getMemory', { workId, chapterId: cid, includeAll: true }),
            call('getBatch', { workId, fullWorkingMemory: true }).catch(() => null),
          ])
          setData(mem)
          setBatchState(batch)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setLoading(false) }
      }

      useEffect(() => {
        setMemoryChapterId(selectedChapterId || chapters?.[0]?.id || '')
        setEditTarget('formal')
        setContextPreview(null)
        setNotice(null)
        const first = selectedChapterId || chapters?.[0]?.id || ''
        setBatchForm(prev => ({ ...prev, startChapterId: prev.startChapterId || first, endChapterId: prev.endChapterId || (chapters?.[chapters.length - 1]?.id || first) }))
      }, [workId])
      useEffect(() => {
        if (!memoryChapterId) return
        setEditTarget('formal')
        setContextPreview(null)
        refresh(memoryChapterId)
      }, [workId, memoryChapterId])

      const batch = batchState?.batch || null
      const batchStatus = batch?.status || ''
      const batchScopeKey = `batch|${workId}`
      const batchSelection = knowledgeScopes.getSelection(batchScopeKey)
      const workingRecord = batch?.workingMemoryEntries?.[memoryChapterId] || null
      const workingAvailable = Boolean(workingRecord) && batchStatus !== 'accepted'
      const useWorking = editTarget === 'working' && workingAvailable
      const activeRecord = useWorking ? workingRecord : (data?.selected || null)
      const activeKey = `${memoryChapterId}|${useWorking ? 'working' : 'formal'}|${activeRecord?.updatedAt || ''}|${activeRecord?.versionId || ''}|${activeRecord?.authorEdited ? 'e' : 'a'}`
      useEffect(() => {
        if (draftKeyRef.current === activeKey) return
        draftKeyRef.current = activeKey
        setDraft(memoryDraftFromRecord(activeRecord))
      }, [activeKey])

      useEffect(() => {
        if (!['running', 'queued', 'paused'].includes(batchStatus)) return undefined
        let cancelled = false
        const tick = async () => {
          try {
            const next = await call('getBatch', { workId, fullWorkingMemory: true })
            if (cancelled) return
            setBatchState(next)
            if (next?.batch?.status !== 'paused') {
              const mem = await call('getMemory', { workId, chapterId: memoryChapterId || undefined, includeAll: true })
              if (!cancelled) setData(mem)
            }
          } catch {}
        }
        const timer = setInterval(tick, 1800)
        if (batchStatus === 'running' || batchStatus === 'queued') tick()
        return () => { cancelled = true; clearInterval(timer) }
      }, [batchStatus, workId, memoryChapterId])

      const saveCorrection = async () => {
        if (!memoryChapterId) return
        if (useWorking && ['running', 'queued'].includes(batchStatus)) { showNotice('error', '批次正在运行，请先暂停，再纠正这批草稿的临时前情。'); return }
        setBusy(true); setNotice(null)
        try {
          const patch = memoryDraftPatch(draft, activeRecord)
          const result = await call('updateMemory', {
            workId, chapterId: memoryChapterId, ...patch,
            ...(useWorking ? { batchId: batch.batchId } : {}),
          })
          setNotice({ kind: 'success', text: useWorking ? '已纠正这批草稿的临时前情（未确认，不改正式前情）。后文若已生成会收到复核提醒。' : '已保存作者纠正；正式前情已更新，后续生成会优先使用。' })
          draftKeyRef.current = ''
          await refresh(memoryChapterId)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const confirmRecord = async () => {
        if (!memoryChapterId) return
        setBusy(true); setNotice(null)
        try {
          await call('updateMemory', { workId, chapterId: memoryChapterId, confirmed: true, clearRecheck: true, ...(useWorking ? { batchId: batch.batchId } : {}) })
          showNotice('success', useWorking ? '已标记这批草稿的临时前情为已核对。' : '已把这条正式前情标记为作者已核对，并清除核对提醒。')
          draftKeyRef.current = ''
          await refresh(memoryChapterId)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const reextract = async () => {
        if (!memoryChapterId) return
        setBusy(true); setNotice(null)
        try {
          const result = await call('maintainMemory', { workId, chapterId: memoryChapterId, force: true })
          const row = (result.results || [])[0]
          if (row?.status === 'done') showNotice('success', `已按当前选中正文重新整理 ${chapterLabel(memoryChapterId)} 的正式前情。`)
          else if (row?.status === 'failed') showNotice('error', `前情整理失败：${row.error?.message || '未知错误'}。正文仍可读，可重试或手动补充。`)
          else if (row?.status === 'current-author-edited') showNotice('info', '这条前情有作者纠正，同一版本下已保留你的纠正，没有被自动覆盖。')
          else showNotice('info', `前情状态：${row?.status || '未知'}`)
          draftKeyRef.current = ''
          await refresh(memoryChapterId)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const previewContext = async () => {
        if (!memoryChapterId) return
        setBusy(true); setNotice(null)
        try {
          const result = await call('getContextPreview', { workId, chapterId: memoryChapterId, references: taskReferences })
          setContextPreview(result)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const referencesKey = `${JSON.stringify(taskReferences)}|${notesRevision}`
      useEffect(() => {
        if (!contextPreview) return undefined
        let cancelled = false
        ;(async () => {
          try {
            const result = await call('getContextPreview', { workId, chapterId: memoryChapterId, references: taskReferences })
            if (!cancelled) setContextPreview(result)
          } catch (error) {
            if (!cancelled) showNotice('error', `刷新本次引用预览失败：${messageOf(error, '请稍后重试。')}`)
          }
        })()
        return () => { cancelled = true }
      }, [referencesKey])
      const startBatch = async () => {
        const ordered = chapters || []
        const startIndex = ordered.findIndex(item => item.id === batchForm.startChapterId)
        const endIndex = ordered.findIndex(item => item.id === batchForm.endChapterId)
        if (startIndex < 0 || endIndex < 0) { showNotice('error', '请选择起始和结束章节。'); return }
        if (endIndex < startIndex) { showNotice('error', '结束章节不能早于起始章节。'); return }
        setBusy(true); setNotice(null)
        try {
          const chapterIds = ordered.slice(startIndex, endIndex + 1).map(item => item.id)
          const result = await call('startBatch', {
            workId, chapterIds,
            targetChars: Math.round(Number(batchForm.targetChars) || 1500),
            instruction: batchForm.instruction || '',
            autoReview: batchForm.autoReview === true,
            reviewInstructions: batchForm.reviewInstructions || '',
            knowledgeIds: batchSelection.selected, excludedKnowledgeIds: batchSelection.excluded,
            overrideExceptionIds: batchSelection.overrideExceptionIds,
            references: taskReferences,
            ...(batchModelOverride ? { modelOverride: batchModelOverride } : {}),
          })
          setBatchState(result)
          if (result?.batch) onTaskReferencesCleared?.(workId)
          showNotice('info', `批量任务已开始：${chapterLabel(chapterIds[0])}–${chapterLabel(chapterIds[chapterIds.length - 1])}（${chapterIds.length} 章）。已保存本批选用规则，每章按场景重新筛选；范围即上限，随时可暂停。${taskReferences.length ? '本次临时引用已随批次提交并清空。' : ''}`)
          await refresh(memoryChapterId)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const batchAction = async (action, extra = {}) => {
        if (!batch) return
        setBusy(true); setNotice(null)
        try {
          const result = await call('batchControl', { workId, batchId: batch.batchId, action, ...extra })
          if (result?.batch) setBatchState(result)
          if (action === 'pause') showNotice('info', result.batch?.pauseReason?.message || '已请求暂停；已完成章和当前残稿保留。')
          else if (action === 'resume') showNotice('info', '已恢复连续生成：已完成章节不会重写，将从当前章当前步骤继续。')
          else if (action === 'retry') showNotice('info', '已重试当前失败的步骤。')
          else if (action === 'continue') showNotice('info', '已按作者选择继续。')
          else if (action === 'skip') showNotice('info', '已按作者选择跳过；已生成的正文仍保留。')
          else if (action === 'end') showNotice('info', '本批连续生成已结束；已生成章节与残稿保留，可稍后显式恢复。')
          else if (action === 'accept') {
            const acceptance = result?.batch?.acceptance
            showNotice(acceptance?.failed ? 'warn' : 'success', acceptance?.failed
              ? `批次已由作者确认，但 ${acceptance.failed} 章正式前情未完成（正文仍可读）。可在本页对该章“重新整理正式前情”或手动补充。`
              : '批次已由作者确认这批章节，正式前情已按各章当前选中的正文版本更新。')
          } else if (action === 'regenerate') showNotice('info', '已重写指定章；旧版本仍保留，后文只标记待复核，不会删除。')
          await refresh(memoryChapterId)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }

      if (loading && !data) return h('div', { className: 'nw-card' }, h('div', { className: 'nw-muted' }, '正在读取前情、伏笔与连续写作记录…'))

      const lastBatchChapter = batch?.chapters?.[batch?.cursor?.chapterId] || null
      const failedChapter = batch?.pauseReason?.chapterId
        ? batch.chapters?.find(item => item.chapterId === batch.pauseReason.chapterId)
        : null
      const failedStep = batch?.pauseReason?.step || failedChapter?.error?.step || ''
      const currentChapterIdForFail = batch?.pauseReason?.chapterId || batch?.cursor?.chapterId || failedChapter?.chapterId || ''
      const activeChapterData = data?.chapters?.find(item => item.chapterId === memoryChapterId) || null
      const formalRecordExists = Boolean(data?.selected)
      const foreshadowOverview = nwForeshadowView(data)
      const memorySnapshots = Array.isArray(data?.characterSnapshots) ? data.characterSnapshots : []
      const memoryReaderKnown = Array.isArray(data?.readerKnown) ? data.readerKnown : []
      const memoryObjectiveFacts = Array.isArray(data?.objectiveFacts) ? data.objectiveFacts : []
      const hasSnapshotFields = Array.isArray(data?.characterSnapshots) || Array.isArray(data?.readerKnown) || Array.isArray(data?.objectiveFacts)
      const canAccept = batch && ['done', 'paused', 'cancelled'].includes(batchStatus)
      const showBatchForm = !batch || ['accepted'].includes(batchStatus)

      const renderBatch = () => {
        if (!batch) return h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, '批量创作'),
          h('div', { className: 'nw-muted nw-small' }, '只在已确认并批准的连续章纲范围内生成；范围即上限，写完即时保存，未确认不改正式前情。'))
        const pausedStep = batch.pauseReason?.step || ''
        const pauseChapter = batch.pauseReason?.chapterId || ''
        return h('div', { className: 'nw-section-block', 'aria-live': 'polite' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '批量创作'),
            h('span', { className: `nw-tag ${batchStatus === 'accepted' || batchStatus === 'done' ? 'nw-tag-accent' : batchStatus === 'awaiting-choice' ? 'nw-tag-error' : ''}` }, BATCH_STATUS_TEXT[batchStatus] || batchStatus)),
          h('div', { className: 'nw-muted nw-small' }, `范围 ${chapterLabel(batch.range.startChapterId)}–${chapterLabel(batch.range.endChapterId)}（共 ${batch.range.chapterIds.length} 章，上限）；${batch.settings.autoReview ? '已开启可选审稿修订' : '未开启审稿'}；每章约 ${batch.settings.targetChars} 字`),
          h('div', { className: 'nw-muted nw-small' }, `学徒选用规则：手选 ${(batch.settings.knowledgeIds || []).length} · 本次不用 ${(batch.settings.excludedKnowledgeIds || []).length} · 例外覆盖 ${(batch.settings.overrideExceptionIds || []).length}。每章仍按各自章纲与场景重新筛选，下面显示各章实际上下文。`),
          h('div', { className: 'nw-progress', role: 'progressbar', 'aria-label': '批量进度', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(((batch.progress.done + batch.progress.skipped) / Math.max(1, batch.progress.total)) * 100) },
            h('div', { className: 'nw-progress-fill', style: { width: `${Math.round(((batch.progress.done + batch.progress.skipped) / Math.max(1, batch.progress.total)) * 100)}%` } })),
          h('div', { className: 'nw-muted nw-small' }, `已完成 ${batch.progress.done} · 跳过 ${batch.progress.skipped} · 失败待处理 ${batch.progress.failed} · 剩余 ${batch.progress.remaining}${batch.cursor ? ` · 当前 ${chapterLabel(batch.cursor.chapterId)} / ${batch.cursor.step === 'write' ? '正文' : batch.cursor.step === 'review' ? '审稿' : batch.cursor.step === 'memory' ? '前情' : batch.cursor.step}` : ''}${batch.acceptedAt ? ` · 确认于 ${fmtTime(batch.acceptedAt)}` : ''}`),
          batch.pauseReason ? h('div', { className: `nw-alert ${batch.pauseReason.kind === 'error' ? 'nw-alert-error' : 'nw-alert-warn'}`, role: batch.pauseReason.kind === 'error' ? 'alert' : 'status' },
            h('div', null, batch.pauseReason.message || ''),
            batch.pauseReason.kind === 'error' ? h('div', { className: 'nw-small', style: { marginTop: 4 } }, '已生成章仍可阅读；当前残稿（如有）已保存为新版本并选中。可先到“正文创作”编辑残稿并保存成完整新版本，再回来点“编辑后继续”。') : null,
            batch.pauseReason.kind === 'author' ? h('div', { className: 'nw-row', style: { marginTop: 6 } },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => batchAction('resume') }, '恢复'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => { if (window.confirm('结束本次连续生成？已生成章节与残稿都会保留，之后仍可显式恢复。')) batchAction('end') } }, '结束批次')) : null) : null,
          batchStatus === 'awaiting-choice' ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => batchAction('retry', { chapterId: currentChapterIdForFail, step: failedStep }) }, `重试当前${failedStep === 'write' ? '章 / 生成' : failedStep === 'review' ? '审稿步骤' : '前情整理'}`),
            failedStep !== 'write' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => batchAction('continue', { chapterId: currentChapterIdForFail, step: failedStep }) }, failedStep === 'memory' ? '跳过前情整理并继续' : '保留原稿并继续') : null,
            failedStep === 'write' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => batchAction('continue', { chapterId: currentChapterIdForFail, step: 'write' }) }, '编辑后继续（采用当前完整稿）') : null,
            failedStep !== 'write' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => batchAction('skip', { chapterId: currentChapterIdForFail, step: failedStep, target: 'step' }) }, '明确跳过此步骤') : null,
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { if (window.confirm(`明确跳过 ${chapterLabel(currentChapterIdForFail, failedChapter?.title || '')} 整章？已写出的正文/残稿仍会保留，不会删除。`)) batchAction('skip', { chapterId: currentChapterIdForFail, step: failedStep || 'write', target: 'chapter' }) } }, '跳过本章'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => batchAction('end') }, '结束批次')) : null,
          ['running', 'queued'].includes(batchStatus) ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => batchAction('pause') }, '暂停连续生成'),
            h('span', { className: 'nw-muted nw-small' }, '暂停会停止当前模型调用；已完成章与当前章残稿保留。')) : null,
          batchStatus === 'paused' ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => batchAction('resume') }, '恢复'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => { if (window.confirm('结束本次连续生成？已生成章节与残稿都会保留，之后仍可显式恢复。')) batchAction('end') } }, '结束批次')) : null,
          batchStatus === 'cancelled' ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => batchAction('resume') }, '显式恢复（已完成章不重写）')) : null,
          canAccept ? h('div', { className: 'nw-alert nw-alert-info' },
            h('div', { className: 'nw-section-title' }, '作者确认这批章节'),
            h('div', { className: 'nw-muted nw-small' }, '确认后按各章当前选中的正文版本并入正式前情；另选旧稿/新稿时按选中的版本重新整理。'),
            h('div', { className: 'nw-row' },
              h('input', { className: 'nw-input', style: { flex: '1 1 160px' }, placeholder: '确认说明（可空）', value: acceptNote, onChange: e => setAcceptNote(e.target.value), disabled: busy }),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => batchAction('accept', { note: acceptNote }) }, '作者确认这批章节'))) : null,
          h('div', { className: 'nw-list' }, (batch.chapters || []).map(item => h('div', { key: item.chapterId, className: 'nw-item' },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-item-title' }, chapterLabel(item.chapterId, item.title || '')),
              h('span', { className: `nw-tag ${item.status === 'done' ? 'nw-tag-accent' : item.status === 'failed' ? 'nw-tag-error' : ''}` }, BATCH_STEP_TEXT[item.status] || item.status)),
            h('div', { className: 'nw-muted nw-small' }, `写作：${BATCH_STEP_TEXT[item.writeStatus] || item.writeStatus} · 审稿：${BATCH_STEP_TEXT[item.reviewStatus] || item.reviewStatus} · 前情整理：${BATCH_STEP_TEXT[item.memoryStatus] || item.memoryStatus}${item.finalVersionId ? ` · 当前采用 ${nwVersionDisplayName(item.finalVersionId, null)}` : ''}${item.jobId ? ' · 已记录任务' : ''}`),
            item.note ? h('div', { className: 'nw-small' }, item.note) : null,
            item.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' },
              h('div', null, `${item.error.step === 'write' ? '正文生成' : item.error.step === 'review' ? '审稿修订' : item.error.step === 'memory' ? '前情整理' : item.error.step}失败：${item.error.message || '未知错误'}`),
              h('div', { className: 'nw-small' }, item.error.partialVersionId ? `已输出残稿已保存为 ${nwVersionDisplayName(item.error.partialVersionId, null)}，可在“正文创作”阅读/编辑；旧稿保留。` : '本次失败没有产生新残稿；已有正文不受影响。')) : null,
            item.review ? h('div', { className: 'nw-muted nw-small' }, `审稿：${item.review.revised ? `已另存修订稿 ${nwVersionDisplayName(item.review.savedVersionId, null)}（审前版本保留）` : '未保存修订稿，保留原正文'}${item.review.issues?.length ? `；问题 ${item.review.issues.length} 条` : ''}${item.review.revisedRejected ? `；${item.review.revisedRejected}` : ''}`) : null,
            item.workingSummary ? h('div', { className: 'nw-muted nw-small' }, `这批草稿的临时前情摘要：${item.workingSummary.slice(0, 160)}${item.workingSummary.length > 160 ? '…' : ''}${item.workingNeedsRecheck ? '（前章改动后待复核）' : ''}`) : null,
            item.context ? h(ContextUsage, { context: item.context, chapters: chapterOptions, title: '本章写作资料与请求记录' }) : null,
            h('div', { className: 'nw-row' },
              item.finalVersionId || item.versionId ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => onOpenChapter && onOpenChapter(item.chapterId) }, '在正文创作中查看') : null,
              item.status === 'done' && !['accepted', 'running', 'queued'].includes(batchStatus) ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { if (window.confirm(`重新生成 ${chapterLabel(item.chapterId, item.title || '')}？旧版本会保留，后文只标记待复核，不会删除。`)) batchAction('regenerate', { chapterId: item.chapterId }) } }, '重新生成本章') : null)))))
      }

      return h('div', { className: 'nw-stack' },
        h(Notice, { notice, onDismiss: () => setNotice(null) }),
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '前情、伏笔与连续写作'),
            h('span', { className: 'nw-muted nw-small' }, `${workTitle} · ${chapterOptions.length} 章`)),
          h('div', { className: 'nw-muted nw-small' }, '正文保存后自动整理前情，每条事实带章节、版本与可核验引句；重大设定变更只进入“故事规划”待确认。')),
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '伏笔线索（正式记忆，按线索合并）'),
            h('span', { className: 'nw-muted nw-small' }, `截至 ${memoryChapterId ? chapterLabel(memoryChapterId) : '未选择'} · 共 ${foreshadowOverview.total} 条 · 未回收 ${foreshadowOverview.openCount}${foreshadowOverview.deferredCount ? `（含暂缓 ${foreshadowOverview.deferredCount}）` : ''} · 已回收 ${foreshadowOverview.resolvedCount}`)),
          h('div', { className: 'nw-muted nw-small' }, '按线索合并埋设、推进、暂缓、回收与预计揭晓；同名线索按首见出处区分。'),
          h(ForeshadowBoard, {
            call, workId, data, chapters: chapterOptions, defaultChapterId: memoryChapterId || '', onLocate, onOpenChapter,
            onSaved: () => refresh(memoryChapterId), disabled: busy,
          })),
        (data?.reminders || []).length > 0 ? h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, `需要你留意的提醒（${data.reminders.length}）`),
          h('div', { className: 'nw-list' }, data.reminders.slice(0, 12).map((item, index) => h('div', { key: `${item.kind}-${item.chapterId}-${index}`, className: `nw-alert ${item.kind === 'memory-failed' ? 'nw-alert-error' : 'nw-alert-warn'}` },
            h('div', null, chapterLabel(item.chapterId, item.title || '')),
            h('div', { className: 'nw-small' }, item.message || ''),
            h('div', { className: 'nw-row', style: { marginTop: 5 } },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { setMemoryChapterId(item.chapterId); setEditTarget('formal') } }, '查看/纠正这条前情'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => onOpenChapter && onOpenChapter(item.chapterId) }, '查看正文')))))) : null,
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-row' },
            field('查看本章前情', h('select', { className: 'nw-select', value: memoryChapterId, disabled: busy, onChange: e => { setMemoryChapterId(e.target.value); setEditTarget('formal') } },
              chapterOptions.map(item => h('option', { key: item.id, value: item.id }, `${chapterLabel(item.id)}${item.versionCount ? ` · ${item.versionCount} 个保存版本` : ''}${item.hasOriginal ? ' · 含导入原文' : ''}`)))),
            h('div', { style: { alignSelf: 'flex-end', display: 'flex', gap: 6, flexWrap: 'wrap' } },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || !memoryChapterId, onClick: previewContext }, '查看 AI 这次参考了什么'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || !memoryChapterId, onClick: reextract }, '按当前正文重新整理前情'))),
          h('div', { className: 'nw-muted nw-small' }, '正式前情来自当前选中正文；前章改动只会给后文标“待复核”，不会删除后文。'),
          contextPreview ? h(ContextPreviewCard, {
            result: contextPreview, title: `写作 AI 这次参考了什么 · ${chapterLabel(contextPreview.preview?.chapterId || memoryChapterId)}`,
            onRefresh: previewContext, onClose: () => setContextPreview(null), refreshDisabled: busy,
            onRemoveReference: onRemoveTaskReference, referenceDisabled: busy,
          }) : null,
          memoryChapterId ? h(ChapterContextHistory, { key: `${workId}:${memoryChapterId}`, call, workId, chapterId: memoryChapterId, chapters: chapterOptions }) : null),
        renderBatch(),
        !batch || batch.status === 'accepted' ? h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, batch?.status === 'accepted' ? '开始新的一批（上一批已确认）' : '开始批量创作'),
          h('div', { className: 'nw-muted nw-small' }, '范围必须连续，且每章都有正式章纲与作者批准。'),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 140px' } }, field('起始章节', h('select', { className: 'nw-select', value: batchForm.startChapterId, disabled: busy, onChange: e => setBatchForm(prev => ({ ...prev, startChapterId: e.target.value })) },
              chapterOptions.map(item => h('option', { key: item.id, value: item.id }, chapterLabel(item.id)))))),
            h('div', { style: { flex: '1 1 140px' } }, field('结束章节（含）', h('select', { className: 'nw-select', value: batchForm.endChapterId, disabled: busy, onChange: e => setBatchForm(prev => ({ ...prev, endChapterId: e.target.value })) },
              chapterOptions.map(item => h('option', { key: item.id, value: item.id }, chapterLabel(item.id))))))),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '0 1 130px' } }, field('每章目标字数', h('input', { className: 'nw-input', type: 'number', min: 300, max: 6000, value: batchForm.targetChars, disabled: busy, onChange: e => setBatchForm(prev => ({ ...prev, targetChars: e.target.value })) }))),
            h('label', { className: 'nw-checkrow', style: { alignSelf: 'flex-end', paddingBottom: 4 } },
              h('input', { type: 'checkbox', checked: batchForm.autoReview, disabled: busy, onChange: e => setBatchForm(prev => ({ ...prev, autoReview: e.target.checked })) }),
              h('span', null, '可选审稿：每章写完审读并另存修订稿（旧稿保留；失败会停下等你选择）'))),
          field('本批统一补充要求（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: batchForm.instruction, disabled: busy, placeholder: '作者本次要求优先于检索到的写法；每章仍按各自章纲推进。', onChange: e => setBatchForm(prev => ({ ...prev, instruction: e.target.value })) })),
          batchForm.autoReview ? field('审稿/修订补充要求（可空）', h('input', { className: 'nw-input', value: batchForm.reviewInstructions, disabled: busy, placeholder: '例如：只收紧重复表达，不改情节和人物口吻。', onChange: e => setBatchForm(prev => ({ ...prev, reviewInstructions: e.target.value })) })) : null,
          h(ModelOverrideControl, { call, value: batchModelOverride, onChange: setBatchModelOverride, disabled: busy, label: '本批模型覆盖' }),
          h('div', { className: 'nw-section-title' }, '本批学徒写法规则（不默认选择；每章按各自场景重新筛选）'),
          h('div', { className: 'nw-muted nw-small' }, '手选、本次不用与例外覆盖随批次保存，每章仍按各自章纲与场景重新筛选。'),
          h(KnowledgeSelectionControls, {
            items: knowledgeLibrary.items, loading: knowledgeLibrary.loading, error: knowledgeLibrary.error,
            selection: batchSelection, disabled: busy, onReload: knowledgeLibrary.reload,
            onChange: next => knowledgeScopes.replaceSelection(batchScopeKey, next),
          }),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !batchForm.startChapterId || !batchForm.endChapterId, onClick: startBatch }, '开始批量创作'),
            h('span', { className: 'nw-muted nw-small' }, '仅作者明确要求批量时使用；最终由作者确认。默认没有审稿。'))) : null,
        (data?.pendingCanonProposals || []).length > 0 ? h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, '前情发现的待确认的修改'),
          h('div', { className: 'nw-muted nw-small' }, '这些只是修改建议，请到“故事规划”页采用或拒绝。'),
          h('div', { className: 'nw-list' }, data.pendingCanonProposals.map(item => h('div', { key: item.id, className: 'nw-item' },
            h('div', { className: 'nw-item-title' }, item.title),
            h('div', { className: 'nw-muted nw-small' }, item.summary || ''))))) : null,
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, `本章前情 · ${memoryChapterId ? chapterLabel(memoryChapterId) : '未选择'}`),
            h('div', { className: 'nw-row' },
              activeChapterData?.currentVersion ? h('span', { className: 'nw-tag' }, `当前正文 · ${nwVersionDisplayName(activeChapterData.currentVersion, null)}`) : null,
              activeRecord ? h('span', { className: `nw-tag ${activeRecord.status === 'failed' ? 'nw-tag-error' : activeRecord.status === 'done' ? 'nw-tag-accent' : ''}` }, MEMORY_RECORD_STATUS[activeRecord.status] || activeRecord.status) : h('span', { className: 'nw-tag' }, '还没有整理前情'))),
          workingAvailable ? h('div', { className: 'nw-row' },
            h('span', { className: 'nw-label' }, '纠正对象'),
            h('button', { type: 'button', className: 'nw-chip', 'aria-pressed': editTarget === 'formal', disabled: busy, onClick: () => setEditTarget('formal') }, '正式前情'),
            h('button', { type: 'button', className: 'nw-chip', 'aria-pressed': editTarget === 'working', disabled: busy, onClick: () => setEditTarget('working') }, '这批草稿的临时前情（未确认）')) : null,
          activeRecord ? h('div', { className: 'nw-muted nw-small' },
            `来源：${activeRecord.versionId ? nwVersionDisplayName(activeRecord.versionId, activeRecord.versionKind ? { kind: activeRecord.versionKind } : null) : '未记录'} · 提取于 ${fmtTime(activeRecord.extractedAt)}${activeRecord.authorEdited ? ' · 有作者纠正' : ''}${activeRecord.confirmed ? ' · 作者已核对' : ''}${activeRecord.needsRecheck ? ' · 待复核' : ''}${activeRecord.staleReason ? `：${activeRecord.staleReason}` : ''}`) : null,
          activeRecord?.status === 'failed' ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' },
            h('div', null, `前情整理未完成：${activeRecord.error?.message || '未知错误'}`),
            h('div', { className: 'nw-small' }, '正文与版本已保留；可点上方“按当前正文重新整理前情”重试，或手动填写后保存纠正。')) : null,
          !workingAvailable && editTarget === 'working' ? h('div', { className: 'nw-alert nw-alert-warn' }, '这批草稿的临时前情里没有这一章的记录；已切回查看正式前情。') : null,
          h('div', { className: 'nw-list' },
            field('章节摘要', h('textarea', { className: 'nw-textarea', rows: 4, value: draft.summary, disabled: busy, placeholder: '客观写清本章实际发生了什么与结果；作者可直接纠正。', onChange: e => setDraft(prev => ({ ...prev, summary: e.target.value })) })),
            MEMORY_UI_SECTIONS.map(([key, label, hint]) => field(`${label}（每行一条）`, h('textarea', {
              className: 'nw-textarea', rows: key === 'characters' || key === 'events' ? 3 : 2, value: draft[key] || '', disabled: busy,
              placeholder: hint, onChange: e => setDraft(prev => ({ ...prev, [key]: e.target.value })),
            })))),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !memoryChapterId, onClick: saveCorrection }, useWorking ? '保存为这批草稿的临时前情纠正' : '保存作者纠正'),
            h('button', { type: 'button', className: 'nw-btn', disabled: busy || !activeRecord, onClick: confirmRecord }, '标记为已核对'),
            h('span', { className: 'nw-muted nw-small' }, useWorking ? '未确认批次的临时前情会用于后续章节；不会立即改正式前情。' : '保存后会重新读取前情并清除待复核标记。')),
          h(MemoryRecordSources, { record: activeRecord, chapters: chapterOptions })),
        hasSnapshotFields ? h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, `人物截至本章的认知 · ${memoryChapterId ? chapterLabel(memoryChapterId) : '未选择'}`),
            h('span', { className: 'nw-muted nw-small' }, `人物快照 ${memorySnapshots.length} 条`)),
          h('div', { className: 'nw-muted nw-small' }, '快照只反映所选章节及之前已保存版本与作者纠正；没有证据时显示未记录。'),
          memoryObjectiveFacts.length ? h(NwTextBlock, { label: '客观事实（截至本章已成立）', value: memoryObjectiveFacts, chapterIndex }) : null,
          memoryReaderKnown.length ? h(NwTextBlock, { label: '读者已知（正文揭示位置以内，不提前泄露未来）', value: memoryReaderKnown, chapterIndex }) : null,
          memorySnapshots.length ? h(CharacterSnapshotList, { snapshots: memorySnapshots, chapterIndex })
            : h('div', { className: 'nw-muted nw-small' }, '本章没有人物快照记录；未记录不代表人物不知道。')) : null,
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, '全部本章前情一览'),
          (data?.chapters || []).length === 0 ? h('div', { className: 'nw-muted nw-small' }, '还没有章节。') : h('div', { className: 'nw-list' },
            data.chapters.map(item => h('div', { key: item.chapterId, className: 'nw-item nw-item-clickable', role: 'button', tabIndex: 0, onClick: () => { setMemoryChapterId(item.chapterId); setEditTarget('formal') }, onKeyDown: e => { if (e.key === 'Enter') { setMemoryChapterId(item.chapterId); setEditTarget('formal') } } },
              h('div', { className: 'nw-row-between' },
                h('div', { className: 'nw-item-title' }, chapterLabel(item.chapterId, item.title || '')),
                h('div', { className: 'nw-row' },
                  item.currentVersion && item.versionId && item.versionId !== item.currentVersion ? h('span', { className: 'nw-tag nw-tag-accent' }, '版本不一致') : null,
                  item.needsRecheck ? h('span', { className: 'nw-tag nw-tag-accent' }, '待复核') : null,
                  h('span', { className: `nw-tag ${item.status === 'failed' ? 'nw-tag-error' : item.status === 'done' ? 'nw-tag-accent' : ''}` }, MEMORY_RECORD_STATUS[item.status] || item.status || '还没有整理前情'))),
              h('div', { className: 'nw-muted nw-small' }, item.summary ? `${item.summary.slice(0, 130)}${item.summary.length > 130 ? '…' : ''}` : '尚无摘要；可在正文保存后自动提取，或在上方维护。'),
              (item.counts && Object.values(item.counts).some(value => value > 0)) ? h('div', { className: 'nw-muted nw-small' }, `事件 ${item.counts.events || 0} · 人物 ${item.counts.characters || 0} · 时间线 ${item.counts.timeline || 0} · 世界事实 ${item.counts.worldFacts || 0} · 伏笔 ${item.counts.foreshadowing || 0} · 揭晓 ${item.counts.reveals || 0} · 未解决 ${item.counts.unresolved || 0}`) : null)))))
    }
