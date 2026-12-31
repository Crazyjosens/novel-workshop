
    // ---------- V0.6-02：学徒一级入口 ----------
    function analysisStatusOf(item) {
      const a = item?.analysis
      if (!a) return { label: '尚未读取', tone: '', detail: '还没有读取分析进度。' }
      if (a.error) return { label: '进度读取失败', tone: 'error', detail: a.error }
      const total = Number(a.totalChapters) || 0
      const done = Number(a.analyzedChapters) || 0
      const failed = Number(a.counts?.failed) || 0
      const running = Boolean(a.activeJob && !isTerminalJob(a.activeJob))
      if (running) return { label: '正在分析', tone: 'accent', detail: `已处理 ${done}/${total} 章${failed ? `，${failed} 章失败` : ''}。` }
      if (failed > 0) return { label: '有章节失败', tone: 'error', detail: `已处理 ${done}/${total} 章，${failed} 章失败；进入学习笔记可查看原因并续做。` }
      if (total === 0) return { label: '暂无章节', tone: '', detail: '作品还没有章节，暂时没有可分析的内容。' }
      if (done === 0) return { label: '尚未开始', tone: '', detail: `共 ${total} 章，尚未开始分析。` }
      if (done < total) return { label: '分析未完成', tone: 'accent', detail: `已处理 ${done}/${total} 章，还有 ${total - done} 章未完成。` }
      return { label: '分析完成', tone: 'accent', detail: `已处理全部 ${total} 章。` }
    }

    const workCoverCache = new Map()
    const COVER_TONES = [
      ['#315c57', '#7ba39a'], ['#6d3f52', '#c79299'], ['#4a4e73', '#9ca3cf'],
      ['#6b4e35', '#c8a577'], ['#334e68', '#8cb3cf'], ['#4f5d3b', '#a7b98a'],
    ]
    function coverTone(work) {
      const key = `${work?.id || ''}${work?.title || ''}`
      let hash = 0
      for (let index = 0; index < key.length; index += 1) hash = (hash * 31 + key.charCodeAt(index)) | 0
      return COVER_TONES[Math.abs(hash) % COVER_TONES.length]
    }
    function useWorkCover(call, work) {
      const cacheKey = work?.hasCover ? `${work.id}:${work.coverUpdatedAt || ''}` : ''
      const [url, setUrl] = useState(() => cacheKey ? (workCoverCache.get(cacheKey) || null) : null)
      useEffect(() => {
        if (!cacheKey) { setUrl(null); return undefined }
        if (workCoverCache.has(cacheKey)) { setUrl(workCoverCache.get(cacheKey)); return undefined }
        let cancelled = false
        ;(async () => {
          try {
            const result = await call('getWorkCover', { workId: work.id })
            const next = result?.cover?.dataUrl || ''
            if (next) {
              workCoverCache.set(cacheKey, next)
              if (workCoverCache.size > 80) {
                const oldest = workCoverCache.keys().next().value
                if (oldest && oldest !== cacheKey) workCoverCache.delete(oldest)
              }
            }
            if (!cancelled) setUrl(next || null)
          } catch { if (!cancelled) setUrl(null) }
        })()
        return () => { cancelled = true }
      }, [cacheKey, work?.id])
      return url
    }
    function WorkCoverArt({ call, work, compact = false }) {
      const url = useWorkCover(call, work)
      const [from, to] = coverTone(work)
      const mark = String(work.title || '书').trim().slice(0, 2) || '书'
      return h('div', {
        className: `nw-book-cover ${compact ? 'is-compact' : ''} ${url ? 'has-image' : ''}`,
        style: url ? undefined : { backgroundImage: `linear-gradient(150deg, ${from}, ${to})` },
        'aria-hidden': true,
      },
      url ? h('img', { src: url, alt: '' }) : h(React.Fragment, null,
        h('span', { className: 'nw-book-cover-mark' }, mark),
        h('span', { className: 'nw-book-cover-author' }, work.author || '未填作者')))
    }
    function shelfBookTree({
      call, work, viewMode, busy, isLast, onOpen, onMenu, onCoverFile,
    }) {
      const stats = work.stats || null
      const wordsText = !stats
        ? '字数待统计'
        : stats.existingKnown
          ? `${fmtNumber(stats.existingWords)} 字`
          : `已统计 ${fmtNumber(stats.existingWords)} 字 · ${Number(stats.unknownChapters) || 0} 章未计`
      const recentText = stats?.lastChapterTitle
        ? `最近编辑：${stats.lastChapterTitle}${stats.lastEditedAt ? ` · ${fmtTime(stats.lastEditedAt)}` : ''}`
        : `更新于 ${fmtTime(work.updatedAt) || '—'}`
      const open = () => { if (!busy) return onOpen(work) }
      const openMenu = event => { if (!busy) onMenu?.(work, event) }
      return h('article', {
        key: work.id, className: `nw-shelf-book ${viewMode === 'list' ? 'is-list' : ''}`, 'aria-label': `作品 ${work.title}`,
        onContextMenu: event => { event.preventDefault?.(); openMenu(event) },
      },
        h('div', {
          className: 'nw-shelf-book-main', role: 'button', tabIndex: 0,
          'aria-label': `打开作品 ${work.title}`,
          onClick: open,
          onKeyDown: event => {
            if ((event.key === 'Enter' || event.key === ' ') && !busy) {
              event.preventDefault()
              open()
            }
          },
        },
        h(WorkCoverArt, { call, work, compact: viewMode === 'list' }),
        h('div', { className: 'nw-shelf-book-info' },
          h('div', { className: 'nw-shelf-title' }, work.title),
          h('div', { className: 'nw-shelf-meta' }, `${work.author || '未填作者'} · ${work.chapterCount || 0} 章`),
          h('div', { className: 'nw-shelf-meta' }, wordsText),
          h('div', { className: 'nw-shelf-meta' }, recentText),
          h('div', { className: 'nw-shelf-foot' },
            isLast ? h('span', { className: 'nw-tag nw-tag-accent' }, '最近打开') : null,
            work.splitNeedsManualAttention ? h('span', { className: 'nw-tag nw-tag-accent' }, '待手动分章') : null))),
        h('button', {
          type: 'button', className: 'nw-shelf-more', disabled: busy,
          'aria-label': `作品操作 ${work.title}`, 'aria-haspopup': 'menu', title: '更多操作',
          onClick: event => { event.stopPropagation?.(); openMenu(event) },
        }, '⋯'),
        h('input', {
          id: `nw-cover-file-${work.id}`,
          type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', disabled: busy,
          style: { display: 'none' }, 'aria-label': `选择《${work.title}》的封面图片`, tabIndex: -1,
          onChange: event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) return onCoverFile(work, file)
          },
        }))
    }

    function NotesLibrary({ call, notice, onDismissNotice, onOpenNote, onBackHome }) {
      const [items, setItems] = useState([])
      const [meta, setMeta] = useState({ totalAll: 0, workCount: 0 })
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [query, setQuery] = useState('')
      const [category, setCategory] = useState('')
      const [workFilter, setWorkFilter] = useState('')
      const [revision, setRevision] = useState(0)
      const [withKnowledge, setWithKnowledge] = useState(false)
      const [combined, setCombined] = useState({ loading: false, error: '', materials: [], knowledge: [], meta: null })
      useEffect(() => {
        let cancelled = false
        setLoading(true); setError('')
        ;(async () => {
          try {
            const result = await call('listAllNotes', {})
            if (cancelled) return
            setItems(Array.isArray(result?.items) ? result.items : [])
            setMeta({ totalAll: Number(result?.totalAll) || 0, workCount: Number(result?.workCount) || 0 })
          } catch (err) {
            if (!cancelled) setError(messageOf(err, '读取灵感库失败。'))
          } finally { if (!cancelled) setLoading(false) }
        })()
        return () => { cancelled = true }
      }, [revision])
      useEffect(() => {
        if (!withKnowledge) {
          setCombined(prev => (prev.loading || prev.error || prev.materials.length || prev.knowledge.length
            ? { loading: false, error: '', materials: [], knowledge: [], meta: null } : prev))
          return undefined
        }
        let cancelled = false
        setCombined(prev => ({ ...prev, loading: true, error: '' }))
        const args = { query: query.trim() }
        if (workFilter) args.workId = workFilter
        if (category) args.category = category
        ;(async () => {
          try {
            const result = await call('searchReferences', args)
            if (cancelled) return
            const materials = Array.isArray(result?.materials)
              ? result.materials
              : (Array.isArray(result?.materials?.items) ? result.materials.items : (Array.isArray(result?.materials?.notes) ? result.materials.notes : []))
            const rawKnowledge = Array.isArray(result?.knowledge?.items)
              ? result.knowledge.items
              : (Array.isArray(result?.knowledge) ? result.knowledge : [])
            const knowledge = rawKnowledge.filter(item => !item?.status || item.status === 'active')
            setCombined({ loading: false, error: '', materials, knowledge, meta: result?.meta || null })
          } catch (err) {
            if (!cancelled) setCombined({ loading: false, error: messageOf(err, '联合检索失败。'), materials: [], knowledge: [], meta: null })
          }
        })()
        return () => { cancelled = true }
      }, [withKnowledge, query, workFilter, category, revision])
      const categories = Array.from(new Set(items.map(item => item.category || '未分类'))).sort((a, b) => a.localeCompare(b, 'zh-CN'))
      const workOptions = []
      const seenWorks = new Set()
      for (const item of items) {
        if (seenWorks.has(item.workId)) continue
        seenWorks.add(item.workId)
        workOptions.push({ id: item.workId, title: item.workTitle || item.workId })
      }
      const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
      const filtered = items.filter(item => {
        if (category && (item.category || '未分类') !== category) return false
        if (workFilter && item.workId !== workFilter) return false
        if (!tokens.length) return true
        const haystack = [
          item.title, item.text, item.category, item.quote, item.workTitle, item.chapterTitle,
          noteMaterialTypeLabel(item.materialType), parseNoteTags(item.tags).join(' '), noteSourceText(item.source),
        ].join('\n').toLowerCase()
        return tokens.every(token => haystack.includes(token))
      })
      const noteCard = item => h('article', { key: `${item.workId}:${item.id}`, className: 'nw-note-card' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-shelf-title' }, item.title || (String(item.text || '').split(/\r?\n/).find(line => line.trim()) || '未命名便笺').slice(0, 40)),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag nw-tag-accent' }, item.workTitle || item.workId),
            h('span', { className: 'nw-tag nw-tag-accent' }, noteMaterialTypeLabel(item.materialType)),
            h('span', { className: 'nw-tag' }, item.category || '未分类'))),
        parseNoteTags(item.tags).length ? h('div', { className: 'nw-row', style: { flexWrap: 'wrap', gap: 4 } },
          parseNoteTags(item.tags).map(tag => h('span', { key: tag, className: 'nw-tag' }, `#${tag}`))) : null,
        item.text ? h('div', { className: 'nw-note-body' }, item.text) : null,
        item.quote && item.quote.trim() !== String(item.text || '').trim() ? h('div', { className: 'nw-dock-quote' }, `关联选段：“${item.quote}”`) : null,
        h('div', { className: 'nw-muted nw-small' }, `来源：${noteSourceText(item.source)}`),
        h('div', { className: 'nw-row' },
          h('span', { className: 'nw-muted nw-small' }, `${item.chapterId ? `关联 ${item.chapterTitle || NW_CHAPTER_PENDING_TEXT}${item.chapterInTrash ? '（回收站中）' : ''}` : '未关联章节'} · 更新于 ${fmtTime(item.updatedAt) || '—'}`),
          h('span', { className: 'nw-spacer' }),
          h('button', {
            type: 'button', className: 'nw-btn nw-btn-small',
            onClick: () => onOpenNote(item.workId, item.chapterId || '', item.id),
          }, '在作品中查看')))
      const knowledgeCard = (item, index) => h('article', { key: item?.id || `knowledge-${index}`, className: 'nw-note-card' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-shelf-title' }, item?.name || item?.id || '未命名写法'),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag nw-tag-accent' }, '学徒写法 · 已启用'),
            h('span', { className: 'nw-tag' }, item?.dimension || '其他'))),
        item?.practice ? h('div', { className: 'nw-note-body' }, item.practice) : null,
        item?.whenToUse ? h('div', { className: 'nw-muted nw-small' }, `适用：${item.whenToUse}`) : null,
        item?.exceptions ? h('div', { className: 'nw-muted nw-small' }, `例外 / 反例：${item.exceptions}`) : null,
        h('div', { className: 'nw-muted nw-small' }, `来源：${[item?.source?.workTitle, item?.source?.chapterTitle, item?.source?.note].filter(Boolean).join(' · ') || (item?.scope === 'general' ? '通用学徒库' : '学徒库')} · 只读，不在此修改`))
      const knowledgeSection = () => h('div', { className: 'nw-section-block' },
        h('div', { className: 'nw-section-title' }, `学徒写法（${combined.knowledge.length}）`),
        h('div', { className: 'nw-muted nw-small' }, '来源：学徒库中已启用的条目。'),
        combined.knowledge.length
          ? h('div', { className: 'nw-list' }, combined.knowledge.map(knowledgeCard))
          : h('div', { className: 'nw-note-card nw-muted' }, '没有匹配的已启用学徒写法。'))
      return h('div', { className: 'nw-home-inner' },
        h(Notice, { notice, onDismiss: onDismissNotice }),
        h('div', { className: 'nw-home-heading' },
          h('div', null,
            h('h1', { className: 'nw-home-title' }, '灵感库'),
            h('div', { className: 'nw-home-sub' }, '汇总各作品的灵感便笺，与写作页「灵感」共用同一份数据。')),
          h('div', { className: 'nw-home-actions' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: loading, onClick: () => setRevision(value => value + 1) }, loading ? '刷新中…' : '刷新'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onBackHome }, '作品书架'))),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `灵感库读取失败：${error}`) : null,
        h('div', { className: 'nw-studio-toolbar' },
          h('input', {
            className: 'nw-input', value: query, placeholder: '搜索标题、正文、分类、关联作品或章节…',
            'aria-label': '搜索灵感库', onChange: event => setQuery(event.target.value),
          }),
          h('select', { className: 'nw-select', value: workFilter, 'aria-label': '按作品筛选灵感', onChange: event => setWorkFilter(event.target.value) },
            h('option', { value: '' }, '全部作品'),
            workOptions.map(item => h('option', { key: item.id, value: item.id }, item.title))),
          h('select', { className: 'nw-select', value: category, 'aria-label': '按分类筛选灵感', onChange: event => setCategory(event.target.value) },
            h('option', { value: '' }, '全部分类'),
            categories.map(name => h('option', { key: name, value: name }, name))),
          h('label', { className: 'nw-row nw-small', style: { cursor: 'pointer', gap: 4, whiteSpace: 'nowrap' } },
            h('input', { type: 'checkbox', checked: withKnowledge, onChange: event => setWithKnowledge(event.target.checked) }),
            '同时检索学徒写法')),
        h('div', { className: 'nw-muted nw-small' },
          `${withKnowledge ? '联合检索：素材与学徒写法分区显示。' : `共 ${meta.totalAll} 条便笺${meta.workCount ? `，涉及 ${meta.workCount} 部作品` : ''}${filtered.length !== items.length ? `；当前筛选 ${filtered.length} 条` : ''}。`}新增、编辑和删除在写作页右侧「灵感」完成。`),
        withKnowledge && combined.loading ? h('div', { className: 'nw-muted', role: 'status' }, '正在联合检索素材与已启用的学徒写法…') : null,
        withKnowledge && combined.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `学徒写法联合检索失败：${combined.error}。下方仍显示素材便笺的本地筛选结果。`) : null,
        loading && !withKnowledge ? h('div', { className: 'nw-muted', role: 'status' }, '正在读取灵感库…')
          : !error && withKnowledge && !combined.error ? (combined.loading ? null : h(React.Fragment, null,
            h('div', { className: 'nw-section-title' }, `素材结果（${combined.materials.length}）`),
            combined.materials.length
              ? h('div', { className: 'nw-list' }, combined.materials.map(noteCard))
              : h('div', { className: 'nw-note-card nw-muted' }, '没有匹配的素材便笺。'),
            knowledgeSection()))
          : !error && items.length === 0 ? h('div', { className: 'nw-empty-home' },
            h('div', { className: 'nw-card-title' }, '还没有灵感便笺'),
            h('div', { className: 'nw-muted' }, '打开一部作品，在右侧「灵感」随手记下想法，或在正文选中文字后“记到灵感便笺”。'),
            h('div', { className: 'nw-home-actions' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-primary', onClick: onBackHome }, '作品书架')))
            : !loading && filtered.length === 0 ? h('div', { className: 'nw-empty-home' },
              h('div', { className: 'nw-card-title' }, '没有符合条件的灵感'),
              h('div', { className: 'nw-muted' }, '可以清空搜索词或切换作品、分类筛选。'),
              h('div', { className: 'nw-home-actions' },
                h('button', { type: 'button', className: 'nw-btn', onClick: () => { setQuery(''); setCategory(''); setWorkFilter('') } }, '清除筛选')))
              : filtered.map(noteCard))
    }

    function TrashLibrary({ call, onRestored, onBackHome }) {
      const [data, setData] = useState({ trashedWorks: [], entryGroups: [], entries: [], totalWorks: 0, totalEntries: 0, warnings: [] })
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busyKey, setBusyKey] = useState('')
      const [notice, setNotice] = useState(null)
      const [revision, setRevision] = useState(0)
      const [query, setQuery] = useState('')
      const [category, setCategory] = useState('all')
      const [selectedKeys, setSelectedKeys] = useState([])
      const [confirm, setConfirm] = useState(null)
      const retentionLabels = { inspiration: '灵感', knowledge: '学徒知识', analysis: '拆书与精读成果', 'characters-world': '人物与世界观', outline: '大纲与章纲' }
      const isUnknownEndpointError = err => {
        const code = err?.code || ''
        const message = String(err?.message || '')
        return code === 'novel-workshop/unknown-operation' || /unexpected RPC|unknown operation|未知操作/i.test(message)
      }
      const callFirst = async (endpoints, payload = {}) => {
        let lastError = null
        for (const endpoint of endpoints) {
          try {
            return await call(endpoint, payload)
          } catch (err) {
            lastError = err
            if (isUnknownEndpointError(err)) continue
            throw err
          }
        }
        throw lastError || new Error('没有可用的回收站操作接口。')
      }
      useEffect(() => {
        let cancelled = false
        setLoading(true); setError('')
        ;(async () => {
          try {
            const result = await call('getTrashOverview', {})
            if (cancelled) return
            const trashedWorks = Array.isArray(result?.trashedWorks) ? result.trashedWorks : []
            const entryGroups = Array.isArray(result?.entryGroups) ? result.entryGroups : []
            let entries = Array.isArray(result?.entries)
              ? result.entries.map(entry => {
                  if (entry && entry.workTitle) return entry
                  const group = entryGroups.find(item => item.workId === entry?.workId)
                  return { ...entry, workTitle: group?.title || entry?.workTitle || '' }
                })
              : entryGroups.flatMap(group => (Array.isArray(group.entries) ? group.entries : []).map(entry => ({
                  ...entry, workId: entry.workId || group.workId, workTitle: entry.workTitle || group.title || '', workTrashed: entry.workTrashed === true || group.workTrashed === true,
                })))
            if (entries.length === 0 && entryGroups.length > 0) {
              entries = entryGroups.flatMap(group => (Array.isArray(group.entries) ? group.entries : []).map(entry => ({
                ...entry, workId: entry.workId || group.workId, workTitle: entry.workTitle || group.title || '', workTrashed: entry.workTrashed === true || group.workTrashed === true,
              })))
            }
            const allKeys = new Set()
            for (const work of trashedWorks) allKeys.add(`work:${work.id}`)
            for (const entry of entries) allKeys.add(`entry:${entry.workId || ''}:${entry.trashId || ''}`)
            setSelectedKeys(prev => prev.filter(key => allKeys.has(key)))
            setData({
              trashedWorks,
              entryGroups,
              entries,
              totalWorks: Number(result?.totalWorks) || trashedWorks.length,
              totalEntries: Number(result?.totalEntries) || entries.length,
              warnings: Array.isArray(result?.warnings) ? result.warnings : [],
            })
          } catch (err) {
            if (!cancelled) setError(messageOf(err, '读取回收站失败。'))
          } finally { if (!cancelled) setLoading(false) }
        })()
        return () => { cancelled = true }
      }, [revision])
      const restoreWork = async work => {
        const key = `work:${work.id}`
        setBusyKey(key); setNotice(null)
        try {
          await call('restoreWork', { workId: work.id })
          setNotice({ kind: 'success', text: `《${work.title}》已恢复到作品书架；原有正文、版本、资料、灵感与学习关联保持原样，独立编辑的保留成果不会被覆盖或复制。` })
          setRevision(value => value + 1)
          onRestored?.()
        } catch (err) {
          setNotice({ kind: 'error', text: errorGuide('恢复作品', err, '回收站中的作品与所有资料没有改动', '请稍后重试') })
        } finally { setBusyKey('') }
      }
      const restoreEntry = async item => {
        const entry = item.entry || item
        const workId = item.workId || entry.workId || ''
        const workTitle = item.workTitle || entry.workTitle || ''
        const key = `${workId}:${entry.trashId}`
        setBusyKey(key); setNotice(null)
        try {
          await call('restoreTrash', { workId, trashId: entry.trashId })
          const restoredText = entry.kind === 'volume'
            ? `卷《${entry.title}》已恢复${entry.chapterAction === 'keep' ? '；此前留在「未分卷」的章节不会自动归回。' : '，卷内章节按原 ID 与顺序一并恢复。'}`
            : `章节《${entry.title}》已恢复；章节 ID、正文、历史版本与原卷归属保留。`
          setNotice({ kind: 'success', text: `${restoredText} 可在《${workTitle || workId}》中继续查看。` })
          setRevision(value => value + 1)
          onRestored?.()
        } catch (err) {
          setNotice({ kind: 'error', text: errorGuide('恢复卷章', err, '回收站条目的内容与作品没有改动', '请稍后重试') })
        } finally { setBusyKey('') }
      }
      const workItems = (data.trashedWorks || []).map(work => ({
        key: `work:${work.id}`,
        type: 'work',
        workId: work.id,
        title: work.title || '未命名作品',
        deletedAt: work.trashedAt || work.deletedAt || '',
        work,
      }))
      const entryItems = (data.entries || []).map(entry => ({
        key: `entry:${entry.workId || ''}:${entry.trashId || ''}`,
        type: entry.kind === 'volume' ? 'volume' : 'chapter',
        workId: entry.workId || '',
        workTitle: entry.workTitle || '',
        entry,
        title: entry.title || (entry.kind === 'volume' ? '未命名卷' : (entry.chapterId || '未命名章节')),
        deletedAt: entry.deletedAt || '',
        workTrashed: entry.workTrashed === true,
      }))
      const allItems = [...workItems, ...entryItems].sort((left, right) =>
        String(right.deletedAt || '').localeCompare(String(left.deletedAt || ''))
        || String(left.title || '').localeCompare(String(right.title || ''), 'zh-CN'))
      const counts = {
        all: allItems.length,
        work: workItems.length,
        volume: entryItems.filter(item => item.type === 'volume').length,
        chapter: entryItems.filter(item => item.type === 'chapter').length,
      }
      const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
      const filteredItems = allItems.filter(item => {
        if (category !== 'all' && item.type !== category) return false
        if (!tokens.length) return true
        const haystack = [
          item.title, item.workTitle, item.work?.author, item.work?.title,
          item.entry?.volumeTitle, item.entry?.title, item.entry?.chapterId,
          item.entry?.kind === 'volume' ? '分卷 卷' : '章节 章',
          item.type === 'work' ? '作品' : '',
        ].filter(Boolean).join('\n').toLowerCase()
        return tokens.every(token => haystack.includes(token))
      })
      const selectedSet = new Set(selectedKeys)
      const filteredKeys = filteredItems.map(item => item.key)
      const allFilteredSelected = filteredKeys.length > 0 && filteredKeys.every(key => selectedSet.has(key))
      const toggleSelected = key => setSelectedKeys(prev => prev.includes(key) ? prev.filter(item => item !== key) : [...prev, key])
      const toggleSelectAllFiltered = () => setSelectedKeys(prev => {
        const next = new Set(prev)
        if (allFilteredSelected) filteredKeys.forEach(key => next.delete(key))
        else filteredKeys.forEach(key => next.add(key))
        return [...next]
      })
      const restoreSelected = async () => {
        if (busyKey || selectedKeys.length === 0) return
        const selectedItems = allItems.filter(item => selectedSet.has(item.key))
        if (selectedItems.length === 0) return
        const ordered = selectedItems.slice().sort((left, right) => Number(right.type === 'work') - Number(left.type === 'work'))
        setBusyKey('batch:restore'); setNotice(null)
        const restored = []
        const failed = []
        for (const item of ordered) {
          try {
            if (item.type === 'work') await call('restoreWork', { workId: item.workId })
            else await call('restoreTrash', { workId: item.workId, trashId: item.entry.trashId })
            restored.push(item)
          } catch (err) {
            failed.push({ item, message: messageOf(err, '恢复失败。') })
          }
        }
        if (restored.length > 0) {
          setSelectedKeys([])
          setRevision(value => value + 1)
          onRestored?.()
          setNotice({
            kind: failed.length > 0 ? 'warn' : 'success',
            text: failed.length > 0
              ? `已恢复 ${restored.length} 项，另有 ${failed.length} 项恢复失败：${failed[0].message}其余项保持原样。`
              : `已恢复所选 ${restored.length} 项；原有正文、版本与资料保持原样。`,
          })
        } else {
          setNotice({ kind: 'error', text: `恢复所选没有完成：${failed[0]?.message || '未知原因'}` })
        }
        setBusyKey('')
      }
      const askPermanentDelete = item => {
        if (busyKey) return
        const label = item.type === 'work' ? '作品' : (item.type === 'volume' ? '卷' : '章节')
        setConfirm({
          kind: 'single', item, title: '永久删除', actionLabel: '永久删除',
          message: `永久删除${label}《${item.title}》？未独立保留的内容将删除，独立保留的成果与备份不受影响。此操作不可撤销。`,
        })
      }
      const askBatchDelete = () => {
        if (busyKey || selectedKeys.length === 0) return
        setConfirm({
          kind: 'batch', title: '批量删除', actionLabel: '批量删除',
          message: `永久删除选中的 ${selectedKeys.length} 项？未独立保留的内容将删除，独立保留的成果与备份不受影响。此操作不可撤销。`,
        })
      }
      const askEmptyTrash = () => {
        if (busyKey || allItems.length === 0) return
        setConfirm({
          kind: 'empty', title: '清空回收站', actionLabel: '清空回收站',
          message: `清空回收站并永久删除全部 ${allItems.length} 项？未独立保留的内容将删除，独立保留的成果与备份不受影响。此操作不可撤销。`,
        })
      }
      const deleteSingleItem = async item => {
        if (item.type === 'work') {
          await callFirst(['permanentlyDeleteWork', 'deleteWorkPermanently', 'purgeTrashWork', 'purgeWork'], { workId: item.workId })
        } else {
          await callFirst(
            ['permanentlyDeleteTrashEntry', 'deleteTrashEntryPermanently', 'purgeTrashEntry', 'deleteTrashEntry', 'permanentlyDeleteEntry'],
            { workId: item.workId, trashId: item.entry.trashId },
          )
        }
      }
      const executeConfirm = async () => {
        const current = confirm
        if (!current || busyKey) return
        setConfirm(null)
        if (current.kind === 'single') {
          const item = current.item
          setBusyKey(item.key); setNotice(null)
          try {
            await deleteSingleItem(item)
            setNotice({ kind: 'success', text: `已永久删除《${item.title}》；独立保留的成果与备份保留。` })
            setSelectedKeys(prev => prev.filter(key => key !== item.key))
            setRevision(value => value + 1)
            onRestored?.()
          } catch (err) {
            setNotice({ kind: 'error', text: errorGuide('永久删除', err, '回收站项目、独立保留成果与备份没有改动', '请稍后重试') })
          } finally { setBusyKey('') }
          return
        }
        const targetItems = current.kind === 'batch'
          ? allItems.filter(item => selectedSet.has(item.key))
          : allItems.slice()
        if (targetItems.length === 0) return
        setBusyKey(current.kind === 'empty' ? 'batch:empty' : 'batch:delete'); setNotice(null)
        try {
          if (current.kind === 'empty') {
            try {
              await callFirst(['emptyTrash', 'clearTrash', 'purgeTrash', 'emptyRecycleBin'], {})
            } catch (err) {
              if (!isUnknownEndpointError(err)) throw err
              for (const item of targetItems) await deleteSingleItem(item)
            }
          } else {
            const payload = {
              items: targetItems.map(item => item.type === 'work'
                ? { type: 'work', workId: item.workId }
                : { type: 'entry', workId: item.workId, trashId: item.entry.trashId }),
              workIds: targetItems.filter(item => item.type === 'work').map(item => item.workId),
              entries: targetItems.filter(item => item.type !== 'work').map(item => ({ workId: item.workId, trashId: item.entry.trashId })),
            }
            try {
              await callFirst(['batchDeleteTrash', 'permanentlyDeleteTrash', 'deleteTrashBatch', 'batchPermanentlyDeleteTrash'], payload)
            } catch (err) {
              if (!isUnknownEndpointError(err)) throw err
              for (const item of targetItems) await deleteSingleItem(item)
            }
          }
          setSelectedKeys([])
          setNotice({
            kind: 'success',
            text: current.kind === 'empty'
              ? `回收站已清空，共永久删除 ${targetItems.length} 项；独立保留的成果与备份保留。`
              : `已批量永久删除选中的 ${targetItems.length} 项；独立保留的成果与备份保留。`,
          })
          setRevision(value => value + 1)
          onRestored?.()
        } catch (err) {
          setNotice({ kind: 'error', text: errorGuide(current.kind === 'empty' ? '清空回收站' : '批量删除', err, '已保留的项目与备份没有改动', '请刷新后重试') })
        } finally { setBusyKey('') }
      }
      const retentionTextOf = work => {
        const retention = work?.trashRetention
        if (!retention || typeof retention !== 'object') return ''
        const byKind = retention.byKind && typeof retention.byKind === 'object' ? retention.byKind : {}
        const parts = Object.keys(retentionLabels)
          .filter(id => Number(byKind[id]) > 0)
          .map(id => `${retentionLabels[id]} ${Number(byKind[id])} 条`)
        return parts.length > 0 ? `已独立保留：${parts.join('、')}` : '未选择独立保留成果，成果随作品暂存'
      }
      const typeLabelOf = type => type === 'work' ? '作品' : (type === 'volume' ? '卷' : '章节')
      const renderItem = item => {
        const typeLabel = typeLabelOf(item.type)
        let subtitle = ''
        let retentionText = ''
        if (item.type === 'work') {
          const work = item.work || {}
          subtitle = `${work.author || '未填作者'} · ${work.chapterCount || 0} 章${work.chapterTrashCount ? ` · 其中另有 ${work.chapterTrashCount} 条卷章回收记录` : ''}`
          retentionText = retentionTextOf(work)
        } else {
          const entry = item.entry || {}
          const entryNote = entry.kind === 'volume'
            ? (entry.chapterAction === 'keep'
              ? `仅卷移入，${entry.chapterCount || 0} 章仍留在未分卷；恢复卷不会自动带回章节。`
              : `卷与 ${entry.chapterCount || 0} 章一起移入，恢复时一并还原原顺序。`)
            : `原卷：${entry.volumeTitle || '未分卷'}`
          subtitle = `${item.workTitle ? `所属《${item.workTitle}》 · ` : ''}${entryNote}${item.workTrashed ? ' · 作品也在回收站中' : ''}`
        }
        const restoreKey = item.type === 'work' ? `work:${item.workId}` : `${item.workId}:${item.entry.trashId}`
        const restoreLabel = busyKey === restoreKey
          ? '恢复中…'
          : (item.type === 'work'
              ? '恢复作品'
              : (item.type === 'volume'
                  ? (item.entry.chapterAction === 'keep' || !item.entry.chapterCount ? '恢复卷' : '恢复卷和章节')
                  : '恢复章节'))
        return h('article', { key: item.key, className: 'nw-note-card', 'aria-label': `${typeLabel} ${item.title}` },
          h('div', { className: 'nw-row-between' },
            h('label', { className: 'nw-row', style: { cursor: 'pointer', gap: 6, minWidth: 0 } },
              h('input', {
                type: 'checkbox', checked: selectedSet.has(item.key), disabled: Boolean(busyKey),
                'aria-label': `选择${typeLabel} ${item.title}`, onChange: () => toggleSelected(item.key),
              }),
              h('span', { className: 'nw-tag' }, typeLabel),
              h('span', { className: 'nw-shelf-title' }, item.title)),
            h('span', { className: 'nw-muted nw-small' }, `删除于 ${fmtTime(item.deletedAt) || '—'}`)),
          h('div', { className: 'nw-muted nw-small' }, subtitle),
          retentionText ? h('div', { className: 'nw-muted nw-small' }, retentionText) : null,
          h('div', { className: 'nw-shelf-actions' },
            h('button', {
              type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busyKey),
              onClick: () => item.type === 'work' ? restoreWork(item.work) : restoreEntry(item),
            }, restoreLabel),
            h('button', {
              type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: Boolean(busyKey),
              onClick: () => askPermanentDelete(item),
            }, '永久删除')))
      }
      const categoryTabs = [
        ['all', '全部'], ['work', '作品'], ['volume', '分卷'], ['chapter', '章节'],
      ]
      return h('div', { className: 'nw-home-inner' },
        notice ? h(Notice, { notice, onDismiss: () => setNotice(null) }) : null,
        h('div', { className: 'nw-home-heading' },
          h('div', null,
            h('h1', { className: 'nw-home-title' }, '回收站'),
            h('div', { className: 'nw-home-sub' }, '已移入回收站的作品、卷与章节，可按分类或关键词查找，恢复、永久删除或清空。')),
          h('div', { className: 'nw-home-actions' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: loading, onClick: () => setRevision(value => value + 1) }, loading ? '刷新中…' : '刷新'),
            h('button', {
              type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger',
              disabled: loading || Boolean(busyKey) || allItems.length === 0, onClick: askEmptyTrash,
            }, '清空回收站'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onBackHome }, '作品书架'))),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `回收站读取失败：${error}`) : null,
        data.warnings?.length ? h('details', { className: 'nw-details' },
          h('summary', null, `有 ${data.warnings.length} 部作品的回收站条目读取不完整`),
          h('div', { className: 'nw-details-body' }, data.warnings.map((warning, index) => h('div', { key: index }, `${warning.workTitle || warning.workId}：${warning.message}`)))) : null,
        loading ? h('div', { className: 'nw-muted', role: 'status' }, '正在读取回收站…') : null,
        !loading && allItems.length === 0 ? h('div', { className: 'nw-empty-home' },
          h('div', { className: 'nw-card-title' }, '回收站是空的'),
          h('div', { className: 'nw-muted' }, '从书架移入作品，或在作品目录中移入章节/卷后，会显示在这里。'),
          h('div', { className: 'nw-home-actions' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', onClick: onBackHome }, '作品书架'))) : null,
        !loading && allItems.length > 0 ? h(React.Fragment, null,
          h('div', { className: 'nw-studio-toolbar' },
            h('input', {
              className: 'nw-input', value: query, placeholder: '搜索作品、分卷或章节…',
              'aria-label': '搜索回收站', onChange: event => setQuery(event.target.value),
            }),
            h('div', { className: 'nw-row', role: 'group', 'aria-label': '回收站分类' }, categoryTabs.map(([id, label]) => h('button', {
              key: id, type: 'button',
              className: `nw-btn nw-btn-small ${category === id ? 'nw-btn-primary' : ''}`,
              'aria-pressed': category === id, onClick: () => setCategory(id),
            }, label))),
            h('label', { className: 'nw-row nw-small', style: { cursor: 'pointer', gap: 6, whiteSpace: 'nowrap' } },
              h('input', {
                type: 'checkbox', checked: allFilteredSelected, disabled: filteredItems.length === 0 || Boolean(busyKey),
                'aria-label': '全选当前回收站列表', onChange: toggleSelectAllFiltered,
              }),
              '全选')),
          h('div', { className: 'nw-muted nw-small' },
            `共 ${counts.all} 项（作品 ${counts.work} · 分卷 ${counts.volume} · 章节 ${counts.chapter}）${filteredItems.length !== allItems.length ? `；当前筛选 ${filteredItems.length} 项` : ''}。删除时间按最新在前排列。`),
          selectedKeys.length > 0 ? h('div', { className: 'nw-note-card nw-row-between' },
            h('span', { className: 'nw-small' }, `已选 ${selectedKeys.length} 项`),
            h('div', { className: 'nw-row' },
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary',
                disabled: Boolean(busyKey), onClick: restoreSelected,
              }, busyKey === 'batch:restore' ? '恢复中…' : '恢复所选'),
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger',
                disabled: Boolean(busyKey), onClick: askBatchDelete,
              }, '批量删除'),
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost',
                disabled: Boolean(busyKey), onClick: () => setSelectedKeys([]),
              }, '取消选择'))) : null,
          filteredItems.length === 0 ? h('div', { className: 'nw-empty-home' },
            h('div', { className: 'nw-card-title' }, '没有符合条件的回收站项目'),
            h('div', { className: 'nw-muted' }, '可以清空搜索词或切换分类筛选。'),
            h('div', { className: 'nw-home-actions' },
              h('button', { type: 'button', className: 'nw-btn', onClick: () => { setQuery(''); setCategory('all') } }, '清除筛选')))
            : h('div', { className: 'nw-list' }, filteredItems.map(renderItem))) : null,
        confirm ? h('div', { className: 'nw-confirm-overlay' },
          h('div', { className: 'nw-confirm-dialog', role: 'dialog', 'aria-modal': true, 'aria-label': confirm.title },
            h('div', { className: 'nw-confirm-title' }, confirm.title),
            h('div', { className: 'nw-confirm-message' }, confirm.message),
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-ghost', disabled: Boolean(busyKey), onClick: () => setConfirm(null) }, '取消'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-danger', disabled: Boolean(busyKey), onClick: executeConfirm }, confirm.actionLabel || '永久删除')))) : null)
    }

    const UNKNOWN_ARCHIVE_TEXT = '未知（现有档案未覆盖）'
    const SPECIAL_VERDICT_META = {
      worth: { label: '值得学', tone: 'nw-tag-accent', desc: '可复用且有效，值得优先学习' },
      conditional: { label: '有条件', tone: 'nw-tag-accent', desc: '只在特定条件下有效，需连同条件一起看' },
      normal: { label: '普通', tone: '', desc: '常见做法，不作重点推荐' },
      defect: { label: '缺陷', tone: 'nw-tag-error', desc: '这里是问题写法，只作反面教训' },
      not_applicable: { label: '不涉及', tone: '', desc: '与所问问题无关' },
      unsure: { label: '看不准', tone: '', desc: '证据不足，暂不下结论' },
    }
    const SPECIAL_DRAFT_DEFAULT = { chapterId: '', selectionText: '', start: '', end: '', dimension: '其他', question: '' }
    const COMPARE_DRAFT_DEFAULT = { workIds: [], dimension: '其他', question: '', includeArchives: true, includeSpecial: true, chapterIds: '' }

    function learningDisplayText(value) {
      if (value === null || value === undefined) return ''
      if (Array.isArray(value)) return value.map(item => learningDisplayText(item)).filter(Boolean).join('；')
      if (typeof value === 'object') return JSON.stringify(value)
      return String(value).trim()
    }

    function orUnknownText(value) {
      const text = learningDisplayText(value)
      return (!text || text === '未知' || text === '未知。' || text === '未知（现有档案未覆盖）') ? UNKNOWN_ARCHIVE_TEXT : text
    }

    function learningListText(value) {
      if (Array.isArray(value)) {
        return value.map(item => {
          if (item && typeof item === 'object') return learningDisplayText(item.text || item.note || item.message || item.reason || item.label || item)
          return learningDisplayText(item)
        }).filter(Boolean).join('；')
      }
      return learningDisplayText(value)
    }

    function formatCoverageRanges(ranges) {
      if (ranges === null || ranges === undefined || ranges === '') return '未记录'
      if (Array.isArray(ranges)) {
        if (ranges.length === 0) return '无'
        return ranges.map(item => {
          if (Array.isArray(item)) return `${item[0]}–${item[1]}`
          if (item && typeof item === 'object') {
            const start = item.start ?? item.from ?? item.locatorStart
            const end = item.end ?? item.to ?? item.locatorEnd
            const chapter = item.chapterTitle || (item.chapterId ? NW_CHAPTER_PENDING_TEXT : '')
            if (start !== undefined && end !== undefined) return `${chapter ? `${chapter} ` : ''}${start}–${end}`
            return learningDisplayText(item)
          }
          return learningDisplayText(item)
        }).filter(Boolean).join('、')
      }
      if (typeof ranges === 'object') return JSON.stringify(ranges)
      return String(ranges)
    }

    function specialVerdictMeta(verdict) {
      return SPECIAL_VERDICT_META[verdict] || { label: verdict ? `未识别（${verdict}）` : '未给出判断', tone: '', desc: '未给出可识别的判断类型' }
    }

    function selectionGlobalRange(text, selection) {
      if (!selection || selection.collapsed) return null
      const lines = String(text ?? '').split('\n')
      if (lines.length === 0) return null
      const startBlock = Math.max(0, Math.min(lines.length - 1, Number(selection.startBlock) || 0))
      const endBlock = Math.max(0, Math.min(lines.length - 1, Number(selection.endBlock) || 0))
      const startOffset = Math.max(0, Math.min(lines[startBlock].length, Number(selection.startOffset) || 0))
      const endOffset = Math.max(0, Math.min(lines[endBlock].length, Number(selection.endOffset) || 0))
      let start = startOffset
      for (let index = 0; index < startBlock; index += 1) start += lines[index].length + 1
      let end = endOffset
      for (let index = 0; index < endBlock; index += 1) end += lines[index].length + 1
      return { start, end: Math.max(start, end) }
    }

    function LearningEvidence({ evidence, workId, workTitle, onOpenEvidence }) {
      const list = Array.isArray(evidence) ? evidence : []
      if (list.length === 0) return h('div', { className: 'nw-muted nw-small' }, '没有可回查的原文证据。')
      return h('div', { className: 'nw-list', style: { gap: 5 } }, list.map((ev, index) => {
        const quote = learningDisplayText(ev?.quote)
        const isDraft = Boolean(ev?.draft) || ev?.source === 'draft'
        const targetWorkId = ev?.workId || workId
        const sourceLabel = ev?.source === 'original' ? '导入原文' : ev?.source === 'draft' ? '未保存草稿选段' : (ev?.source === 'version' || ev?.source === 'saved') ? '已保存版本' : learningDisplayText(ev?.source)
        const canOpen = Boolean(onOpenEvidence && quote && ev?.chapterId && targetWorkId)
        const openPayload = {
          workId: targetWorkId, chapterId: ev?.chapterId, quote,
          ...(Number.isInteger(ev?.chapterStart) ? { start: ev.chapterStart } : {}),
          ...(Number.isInteger(ev?.chapterEnd) ? { end: ev.chapterEnd } : {}),
          ...(isDraft ? { draft: true, versionId: null } : ev?.source ? { source: ev.source } : {}),
        }
        return h('div', { key: index, className: 'nw-note nw-stack-sm', style: { gap: 3 } },
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag' }, `${ev?.workTitle || workTitle || ''}${(ev?.workTitle || workTitle) ? ' · ' : ''}${ev?.chapterTitle || (ev?.chapterId ? NW_CHAPTER_PENDING_TEXT : '未标章节')}`),
            Number.isInteger(ev?.chapterStart) ? h('span', { className: 'nw-muted nw-small' }, `第 ${ev.chapterStart}–${Number.isInteger(ev.chapterEnd) ? ev.chapterEnd : ev.chapterStart} 字符`) : null,
            ev?.verified === true ? h('span', { className: 'nw-tag nw-tag-accent' }, '✓ 已回查原文') : ev?.verified === false ? h('span', { className: 'nw-tag nw-tag-error' }, '⚠ 未回查原文') : h('span', { className: 'nw-tag' }, '未标注是否回查'),
            isDraft ? h('span', { className: 'nw-tag nw-tag-error' }, '未保存草稿') : null,
            sourceLabel ? h('span', { className: 'nw-muted nw-small' }, `来源：${sourceLabel}`) : null),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, quote ? `「${quote}」` : '（这条证据缺少引文）'),
          canOpen ? h('div', null, h('button', {
            type: 'button', className: 'nw-btn nw-btn-small',
            onClick: () => onOpenEvidence(openPayload),
          }, '回查原文出处')) : null)
      }))
    }

    function LearningQuestionSuggestions({ questions, activeQuestion, onPick, emptyText }) {
      const list = Array.isArray(questions) ? questions : []
      if (list.length === 0) return h('div', { className: 'nw-muted nw-small' }, emptyText || '还没有来自作者反馈的建议问题；可以直接自拟。')
      return h('details', { className: 'nw-details' },
        h('summary', null, `参考学习问题（${list.length}）· 来自已有作者反馈，可带入或自拟`),
        h('div', { className: 'nw-details-body nw-list' }, list.map((item, index) => {
          const evidence = Array.isArray(item?.evidence) ? item.evidence : []
          const counterexamples = Array.isArray(item?.counterexamples) ? item.counterexamples : []
          const evidenceCount = Number.isFinite(Number(item?.evidenceCount)) ? Number(item.evidenceCount) : evidence.length
          return h('div', { key: item?.id || index, className: 'nw-item' },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-row', style: { minWidth: 0 } },
                h('span', { className: 'nw-item-title' }, item?.question || '（没有填写问题）'),
                h('span', { className: 'nw-tag' }, item?.dimension || '其他')),
              onPick ? h('button', {
                type: 'button', className: 'nw-btn nw-btn-small',
                onClick: () => onPick(item),
              }, activeQuestion && activeQuestion === item?.question ? '已带入（可再点一次）' : '带入问题') : null),
            h('div', { className: 'nw-row' },
              h('span', { className: 'nw-tag' }, `关联证据 ${evidenceCount} 条`),
              counterexamples.length ? h('span', { className: 'nw-tag' }, `反例 ${counterexamples.length} 条`) : null,
              item?.sufficient === false ? h('span', { className: 'nw-tag nw-tag-error' }, '证据不足，仅供自拟参考') : item?.sufficient === true ? h('span', { className: 'nw-tag' }, '证据较充分') : h('span', { className: 'nw-tag' }, '充分性未标注')),
            item?.note ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, learningDisplayText(item.note)) : null,
            evidence.length ? h('details', { className: 'nw-details' },
              h('summary', null, `关联段落证据（${evidence.length}）`),
              h('div', { className: 'nw-details-body nw-list' }, evidence.map((ev, evIndex) => h('div', { key: ev?.feedbackId || evIndex, className: 'nw-note' },
                h('div', { className: 'nw-muted nw-small' }, `${ev?.workTitle || ev?.workId || ''}${ev?.chapterId ? ` · ${ev?.chapterTitle || NW_CHAPTER_PENDING_TEXT}` : ''}${ev?.decision ? ` · ${FEEDBACK_DECISION_TEXT[ev.decision] || ev.decision}` : ''}${ev?.feedbackId ? ` · 反馈 ${ev.feedbackId}` : ''}`),
                ev?.comment ? h('div', { className: 'nw-small' }, `作者意见：${learningDisplayText(ev.comment)}`) : null,
                ev?.excerpt ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `原文：${learningDisplayText(ev.excerpt)}`) : null,
                ev?.before ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, `改前：${learningDisplayText(ev.before)}`) : null,
                ev?.after ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, `改后：${learningDisplayText(ev.after)}`) : null)))) : null,
            counterexamples.length ? h('details', { className: 'nw-details' },
              h('summary', null, `反例（${counterexamples.length}）`),
              h('div', { className: 'nw-details-body nw-list' }, counterexamples.map((ev, evIndex) => h('div', { key: ev?.feedbackId || evIndex, className: 'nw-note' },
                h('div', { className: 'nw-muted nw-small' }, `${ev?.workTitle || ev?.workId || ''}${ev?.chapterId ? ` · ${ev?.chapterTitle || NW_CHAPTER_PENDING_TEXT}` : ''}`),
                ev?.excerpt ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `原文：${learningDisplayText(ev.excerpt)}`) : null,
                ev?.reason ? h('div', { className: 'nw-small' }, `反例原因：${learningDisplayText(ev.reason)}`) : null)))) : null)
        })))
    }

    function SpecialLearningPanel({ call, workId, workTitle, onOpenEvidence, draft, onDraftChange }) {
      const form = { ...SPECIAL_DRAFT_DEFAULT, ...(draft || {}) }
      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState(null)
      const [busyKey, setBusyKey] = useState('')
      const [editor, setEditor] = useState(null)
      const seqRef = useRef(0)

      const load = async silent => {
        const seq = ++seqRef.current
        if (!silent) setLoading(true)
        try {
          const next = await call('getSpecialLearning', { workId })
          if (seq !== seqRef.current) return
          setData({ learning: next?.learning || null, questions: Array.isArray(next?.questions) ? next.questions : [] })
          setError('')
        } catch (caught) {
          if (seq !== seqRef.current) return
          if (!silent) setError(messageOf(caught, '读取专项学习失败。'))
        } finally {
          if (seq === seqRef.current && !silent) setLoading(false)
        }
      }
      useEffect(() => {
        setData(null); setError(''); setNotice(null); setEditor(null); setLoading(true)
        load()
        return () => { seqRef.current += 1 }
      }, [workId])

      const learning = data?.learning || null
      const activeJob = learning?.activeJob && !isTerminalJob(learning.activeJob) ? learning.activeJob : null
      const activeJobKey = activeJob ? (activeJob.jobId || activeJob.id || 'active') : ''
      useEffect(() => {
        if (!activeJobKey) return undefined
        let disposed = false
        const tick = async () => {
          try {
            const next = await call('getSpecialLearning', { workId })
            if (disposed) return
            setData(prev => ({ learning: next?.learning || null, questions: Array.isArray(next?.questions) ? next.questions : (prev?.questions || []) }))
          } catch {}
        }
        const timer = setInterval(tick, 1500)
        return () => { disposed = true; clearInterval(timer) }
      }, [workId, activeJobKey])

      const updateForm = patch => { if (onDraftChange) onDraftChange(patch) }
      const chapters = Array.isArray(learning?.chapters) ? learning.chapters : []
      const specialChapterIndex = nwBuildChapterIndex(chapters, { fullDirectory: true })
      const targets = Array.isArray(learning?.targets) ? learning.targets : []
      const counts = learning?.counts || {}
      const coverage = learning?.coverage || {}
      const running = Boolean(activeJob)
      const unfinishedIds = targets.filter(item => ['pending', 'failed', 'paused'].includes(item.status)).map(item => item.id).filter(Boolean)
      const startedBefore = Number(counts.done) > 0 || Number(counts.failed) > 0 || Number(counts.paused) > 0
      const startLabel = running ? '专项学习进行中…' : busyKey === 'start' ? '正在开始…' : startedBefore ? '续学未完成' : '开始专项学习'

      const queue = async () => {
        const question = String(form.question || '').trim()
        if (!question) { setNotice({ kind: 'error', text: '请先填写或选择学习问题，再加入待学。' }); return }
        if (!form.chapterId) { setNotice({ kind: 'error', text: '请先选择要学习的章节。' }); return }
        const startText = String(form.start ?? '').trim()
        const endText = String(form.end ?? '').trim()
        const start = startText === '' ? null : Number(startText)
        const end = endText === '' ? null : Number(endText)
        if ((startText !== '' && (!Number.isInteger(start) || start < 0)) || (endText !== '' && (!Number.isInteger(end) || end < 0))) {
          setNotice({ kind: 'error', text: '起止字符需为不小于 0 的整数；不填则按整章或仅按选区文字处理。' }); return
        }
        if (start !== null && end !== null && end < start) { setNotice({ kind: 'error', text: '结束字符不能小于起始字符。' }); return }
        const selectionText = String(form.selectionText || '').trim()
        setBusyKey('queue'); setNotice(null)
        try {
          const result = await call('queueSpecialLearning', {
            workId, chapterId: form.chapterId, question, dimension: form.dimension || '其他',
            ...(selectionText ? { selectionText } : {}),
            ...(start !== null ? { locatorStart: start } : {}),
            ...(end !== null ? { locatorEnd: end } : {}),
          })
          if (result?.learning) setData(prev => ({ learning: result.learning, questions: prev?.questions || [] }))
          else await load(true)
          setNotice({ kind: 'success', text: '待学已加入（只写入待学队列，未调用模型）。需要时点“开始专项学习/续学未完成”。' })
        } catch (caught) { setNotice({ kind: 'error', text: messageOf(caught, '加入待学失败。') }) }
        finally { setBusyKey('') }
      }

      const start = async () => {
        if (unfinishedIds.length === 0) { setNotice({ kind: 'info', text: '没有待学、失败或已暂停的目标可开始。' }); return }
        setBusyKey('start'); setNotice(null)
        try {
          const result = await call('startSpecialLearning', { workId, targetIds: unfinishedIds })
          if (result?.learning) setData(prev => ({ learning: result.learning, questions: prev?.questions || [] }))
          else await load(true)
          setNotice({ kind: 'info', text: '已开始专项学习；只处理未完成目标，已学内容不会重复重拆。' })
        } catch (caught) { setNotice({ kind: 'error', text: messageOf(caught, '开始专项学习失败。') }) }
        finally { setBusyKey('') }
      }

      const stop = async () => {
        const jobId = activeJob?.jobId || activeJob?.id
        setBusyKey('stop'); setNotice(null)
        try {
          const result = await call('cancelSpecialLearning', { workId, ...(jobId ? { jobId } : {}) })
          if (result?.learning) setData(prev => ({ learning: result.learning, questions: prev?.questions || [] }))
          else await load(true)
          setNotice({ kind: 'info', text: '已请求停止；已经完成的目标与结果会保留。' })
        } catch (caught) { setNotice({ kind: 'error', text: messageOf(caught, '停止专项学习失败。') }) }
        finally { setBusyKey('') }
      }

      const saveCandidate = async payload => {
        if (!editor) return
        setBusyKey('save-candidate'); setNotice(null)
        try {
          const forced = {
            ...payload,
            scope: 'work', status: 'candidate', workId, workTitle: workTitle || '',
            source: {
              ...(payload?.source || {}),
              workId, workTitle: workTitle || '',
              chapterId: editor.chapterId || payload?.source?.chapterId || '',
              chapterTitle: editor.chapterTitle || payload?.source?.chapterTitle || '',
              segmentId: editor.segmentId || payload?.source?.segmentId || '',
              quote: payload?.source?.quote || editor.quote || '',
            },
          }
          await call('saveKnowledge', forced)
          setEditor(null)
          setNotice({ kind: 'success', text: '已存为待筛选候选，未进入自动启用；可在“学到的写法”中由你决定是否采用。' })
        } catch (caught) { setNotice({ kind: 'error', text: messageOf(caught, '保存专项写法候选失败。') }) }
        finally { setBusyKey('') }
      }

      const renderItem = (target, item, index) => {
        const meta = specialVerdictMeta(item?.verdict)
        const canSave = item?.verdict === 'worth' || item?.verdict === 'conditional'
        const narrative = item?.narrative && typeof item.narrative === 'object' ? item.narrative : {}
        const editorKey = `${target.id}:${item?.id || index}`
        const firstQuote = (Array.isArray(item?.evidence) ? item.evidence : []).find(ev => learningDisplayText(ev?.quote))?.quote || target.quote || ''
        const openEditor = () => {
          const nameBase = learningDisplayText(item?.practice) || target.question || '专项学习写法'
          setEditor({
            key: editorKey, chapterId: target.chapterId || '', chapterTitle: target.chapterTitle || '', segmentId: target.segmentId || '', quote: learningDisplayText(firstQuote),
            initial: {
              name: nameBase.slice(0, 60),
              dimension: target.dimension || '其他', scope: 'work', status: 'candidate',
              workId, workTitle: workTitle || '',
              practice: learningDisplayText(item?.practice),
              whenToUse: learningDisplayText(item?.conditions),
              effect: learningDisplayText(item?.effect),
              exceptions: learningDisplayText(item?.exceptions),
              genres: '',
              authorNote: [
                learningDisplayText(item?.observation) ? `观察：${learningDisplayText(item.observation)}` : '',
                learningDisplayText(item?.intentionNote) ? `作者意图推测（待核）：${learningDisplayText(item.intentionNote)}` : '',
                `叙事：目标=${orUnknownText(narrative.goal)}；读者已知=${orUnknownText(narrative.readerKnown)}；说或省=${orUnknownText(narrative.saidOrOmitted)}；后果=${orUnknownText(narrative.consequences)}`,
              ].filter(Boolean).join('\n'),
              source: {
                workId, workTitle: workTitle || '', chapterId: target.chapterId || '', chapterTitle: target.chapterTitle || '',
                segmentId: target.segmentId || '', quote: learningDisplayText(firstQuote),
              },
            },
          })
        }
        return h('div', { key: item?.id || `${target.id}-item-${index}`, className: 'nw-section-block nw-stack-sm' },
          h('div', { className: 'nw-row' },
            h('span', { className: `nw-tag ${meta.tone}` }, meta.label),
            h('span', { className: 'nw-muted nw-small' }, meta.desc)),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, h('span', { className: 'nw-muted' }, '做法：'), orUnknownText(item?.practice)),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, h('span', { className: 'nw-muted' }, '观察：'), orUnknownText(item?.observation)),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, h('span', { className: 'nw-muted' }, '效果推测：'), orUnknownText(item?.effect)),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, h('span', { className: 'nw-muted' }, '条件：'), orUnknownText(item?.conditions)),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, h('span', { className: 'nw-muted' }, '例外：'), orUnknownText(item?.exceptions)),
          h('div', { className: 'nw-alert nw-alert-warn', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `作者意图推测（待核）：${orUnknownText(item?.intentionNote)}`),
          h('div', { className: 'nw-note nw-stack-sm', style: { gap: 3 } },
            h('div', { className: 'nw-muted nw-small' }, '叙事选择'),
            h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `角色目标：${orUnknownText(narrative.goal)}`),
            h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `读者此前知道：${orUnknownText(narrative.readerKnown)}`),
            h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `作者让人物说出或省去：${orUnknownText(narrative.saidOrOmitted)}`),
            h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `随后产生的后果：${orUnknownText(narrative.consequences)}`)),
          h('div', null,
            h('div', { className: 'nw-muted nw-small', style: { marginBottom: 3 } }, `原文证据（${Array.isArray(item?.evidence) ? item.evidence.length : 0} 条）`),
            h(LearningEvidence, { evidence: item?.evidence, workId, workTitle, onOpenEvidence })),
          canSave
            ? h('div', { className: 'nw-row' },
              editor?.key === editorKey ? null : h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busyKey === 'save-candidate', onClick: openEditor }, '存为待筛选写法'),
              h('span', { className: 'nw-muted nw-small' }, '保存为本书专属待筛选候选。'))
            : h('div', { className: 'nw-muted nw-small' }, '不进入正面推荐。'),
          editor?.key === editorKey ? h('div', { className: 'nw-stack-sm' },
            h('div', { className: 'nw-muted nw-small' }, '保存到“学到的写法”：本书专属待筛选候选。'),
            h(KnowledgeEditor, { key: editorKey, initial: editor.initial, workId, workTitle, isNew: true, busy: busyKey === 'save-candidate', onCancel: () => setEditor(null), onSave: saveCandidate })) : null)
      }

      const renderTarget = (target, index) => {
        const statusMap = { pending: '待学', running: '学习中', done: '已学', failed: '失败', paused: '已暂停' }
        const statusTone = target.status === 'done' || target.status === 'running' ? 'nw-tag-accent' : target.status === 'failed' ? 'nw-tag-error' : ''
        const draftIdentity = Boolean(target.draft) || target.source === 'draft' || target.versionId === null || target.versionId === 'draft'
        const versionText = target.versionLabel || (target.versionId === 'original' ? '导入原文' : target.versionId || (draftIdentity ? '未保存草稿' : '版本未标注'))
        const sourceText = target.source === 'original' ? '导入原文' : target.source === 'draft' ? '未保存草稿' : (target.source === 'version' || target.source === 'saved') ? '已保存版本' : learningDisplayText(target.source)
        const cov = target.coverage && typeof target.coverage === 'object' ? target.coverage : null
        const errorText = target.error ? (typeof target.error === 'string' ? target.error : target.error.message || JSON.stringify(target.error)) : ''
        return h('div', { key: target.id || index, className: 'nw-item' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-row', style: { minWidth: 0 } },
              h('span', { className: `nw-tag ${statusTone}` }, statusMap[target.status] || target.status || '未标注状态'),
              h('span', { className: 'nw-tag' }, target.dimension || '其他'),
              h('span', { className: 'nw-item-title' }, target.question || '（没有填写学习问题）')),
            h('span', { className: 'nw-muted nw-small' }, target.chapterTitle || (target.chapterId ? NW_CHAPTER_PENDING_TEXT : '未标章节'))),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag' }, `版本：${versionText}`),
            draftIdentity ? h('span', { className: 'nw-tag nw-tag-error' }, '未保存草稿（不保存/不改写稿件版本）') : null,
            sourceText ? h('span', { className: 'nw-muted nw-small' }, `来源：${sourceText}`) : null,
            target.segmentId ? h('span', { className: 'nw-muted nw-small' }, `片段：${target.segmentId}`) : null),
          draftIdentity ? h('div', { className: 'nw-alert nw-alert-warn' }, '未保存草稿选段：只学习草稿文字，不保存或改写稿件版本。') : null,
          learningDisplayText(target.quote) ? h('div', { className: 'nw-note nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `选段：「${learningDisplayText(target.quote)}」`) : null,
          errorText ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `学习失败：${errorText}`) : null,
          cov ? h('div', { className: 'nw-muted nw-small' },
            `覆盖：${Number.isFinite(Number(cov.chars)) ? Number(cov.chars) : 0} 字符${Number.isInteger(cov.start) || Number.isInteger(cov.end) ? `（第 ${cov.start ?? '?'}–${cov.end ?? '?'} 字符）` : ''} · ${cov.complete === true ? '完整' : cov.complete === false ? '不完整' : '完整性未标注'}${learningDisplayText(cov.note) ? ` · ${learningDisplayText(cov.note)}` : ''}${cov.analyzedAt ? ` · 分析于 ${fmtTime(cov.analyzedAt)}` : ''}`) : null,
          learningDisplayText(target.summary) ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, h('span', { className: 'nw-muted' }, '小结：'), learningDisplayText(target.summary)) : null,
          target.status === 'done'
            ? (Array.isArray(target.items) && target.items.length
              ? h('div', { className: 'nw-list' }, target.items.map((item, itemIndex) => renderItem(target, item, itemIndex)))
              : h('div', { className: 'nw-muted nw-small' }, '目标已完成，但没有可展示的条目。'))
            : null)
      }

      if (loading && !data) return h('div', { className: 'nw-body' }, h('div', { className: 'nw-muted' }, '正在读取专项学习进度…'))
      if (error && !data) {
        return h('div', { className: 'nw-body' },
          h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `读取专项学习失败：${error}`),
          h('div', { className: 'nw-row' }, h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => load() }, '重试读取')))
      }

      const topHonest = learningDisplayText(learning?.honestNote)
      const coverageHonest = learningDisplayText(coverage?.honestNote)
      return h('div', { className: 'nw-body' },
        h(Notice, { notice, onDismiss: () => setNotice(null) }),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `专项学习读取失败：${error}`) : null,
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-section-title' }, `专项学习 · ${workTitle || '当前作品'}`),
            h('span', { className: `nw-tag ${running ? 'nw-tag-accent' : ''}` }, running ? '专项学习进行中' : '当前未运行')),
          topHonest ? h('div', { className: 'nw-alert nw-alert-info', style: { whiteSpace: 'pre-wrap' } }, topHonest) : null,
          coverageHonest && coverageHonest !== topHonest ? h('div', { className: 'nw-alert nw-alert-info', style: { whiteSpace: 'pre-wrap' } }, `覆盖说明：${coverageHonest}`) : null,
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag' }, `目标共 ${counts.total ?? targets.length}`),
            h('span', { className: 'nw-tag nw-tag-accent' }, `已学 ${counts.done ?? coverage.doneTargets ?? 0}`),
            h('span', { className: 'nw-tag' }, `待学 ${counts.pending ?? coverage.pendingTargets ?? 0}`),
            counts.running ? h('span', { className: 'nw-tag nw-tag-accent' }, `学习中 ${counts.running}`) : null,
            h('span', { className: `nw-tag ${(counts.failed ?? coverage.failedTargets) ? 'nw-tag-error' : ''}` }, `失败 ${counts.failed ?? coverage.failedTargets ?? 0}`),
            h('span', { className: 'nw-tag' }, `已暂停 ${counts.paused ?? 0}`)),
          h('div', { className: 'nw-muted nw-small' },
            `真实覆盖：${Number(coverage.coveredChars) || 0}/${Number(coverage.totalChars) || 0} 字符 · 目标 已学 ${coverage.doneTargets ?? counts.done ?? 0} / 待学 ${coverage.pendingTargets ?? counts.pending ?? 0} / 失败 ${coverage.failedTargets ?? counts.failed ?? 0} · 覆盖范围：${formatCoverageRanges(coverage.coveredRanges)}`),
          h('div', { className: 'nw-muted nw-small' }, '未学章节不算已读；未开始或未完成的目标不计入覆盖。'),
          chapters.length ? h('div', { className: 'nw-row' }, chapters.map((chapter, index) => {
            const chapterTargets = targets.filter(item => item.chapterId === chapter.chapterId)
            const done = chapterTargets.filter(item => item.status === 'done').length
            return h('span', { key: chapter.chapterId || index, className: `nw-tag ${done > 0 ? 'nw-tag-accent' : ''}` }, `${nwChapterDisplayName(chapter, specialChapterIndex)}：已学 ${done}/${chapterTargets.length}${chapterTargets.length === 0 ? '（未学）' : ''}`)
          })) : null,
          activeJob ? h('div', { className: 'nw-muted nw-small' }, `当前任务：${activeJob.status || '进行中'}`) : learning?.lastJob ? h('div', { className: 'nw-muted nw-small' }, `最近任务：${learning.lastJob.status || '—'}`) : null),
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '指定学徒学哪一段、学什么'),
          h('div', { className: 'nw-muted nw-small' }, '“加入待学”只写入队列；点“开始专项学习/续学未完成”后才会分析，已学目标不会重复重拆。'),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 220px' } }, field('章节', h('select', {
              className: 'nw-select', value: form.chapterId, disabled: chapters.length === 0,
              onChange: event => updateForm({ chapterId: event.target.value }),
            }, h('option', { value: '' }, chapters.length ? '请选择章节' : '暂无可选章节'),
            chapters.map((chapter, index) => {
              const chapterTargets = targets.filter(item => item.chapterId === chapter.chapterId)
              const done = chapterTargets.filter(item => item.status === 'done').length
              return h('option', { key: chapter.chapterId || index, value: chapter.chapterId }, `${nwChapterDisplayName(chapter, specialChapterIndex)} · 目标 ${chapterTargets.length}（已学 ${done}）`)
            })))),
            h('div', { style: { flex: '0 1 110px' } }, field('维度', h('select', {
              className: 'nw-select', value: form.dimension || '其他',
              onChange: event => updateForm({ dimension: event.target.value }),
            }, KB_DIMENSIONS.map(item => h('option', { key: item, value: item }, item)))))),
          field('可选章段：选区文字（留空表示整章）', h('textarea', {
            className: 'nw-textarea', rows: 2, value: form.selectionText || '', placeholder: '可粘贴或填写要限定学习的选段文字；不填则默认整章',
            onChange: event => updateForm({ selectionText: event.target.value }),
          })),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '0 1 150px' } }, field('起始字符（可选）', h('input', {
              className: 'nw-input', type: 'number', min: 0, value: form.start ?? '', placeholder: '如 0',
              onChange: event => updateForm({ start: event.target.value }),
            }))),
            h('div', { style: { flex: '0 1 150px' } }, field('结束字符（可选）', h('input', {
              className: 'nw-input', type: 'number', min: 0, value: form.end ?? '', placeholder: '如 120',
              onChange: event => updateForm({ end: event.target.value }),
            }))),
            h('div', { className: 'nw-muted nw-small', style: { flex: '1 1 180px', alignSelf: 'flex-end', paddingBottom: 6 } }, '只填文字也可；起止字符是相对于该章节版本正文的字符位置。全部留空即整章。')),
          field('学习问题（可自拟，也可从下方建议带入）', h('textarea', {
            className: 'nw-textarea', rows: 2, value: form.question || '', maxLength: 600,
            placeholder: '例如：这一章的对白如何把潜台词藏住？人物如何拒绝请求？',
            onChange: event => updateForm({ question: event.target.value }),
          })),
          h(LearningQuestionSuggestions, {
            questions: data?.questions, activeQuestion: form.question,
            onPick: item => updateForm({ question: item?.question || '', ...(item?.dimension ? { dimension: item.dimension } : {}) }),
            emptyText: '还没有来自作者反馈的建议问题；可以直接自拟后加入待学。',
          }),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busyKey !== '' || chapters.length === 0, onClick: queue }, busyKey === 'queue' ? '正在加入待学…' : '加入待学'),
            h('button', { type: 'button', className: 'nw-btn', disabled: busyKey !== '' || running || unfinishedIds.length === 0, onClick: start }, startLabel),
            running ? h('button', { type: 'button', className: 'nw-btn nw-btn-danger', disabled: busyKey !== '', onClick: stop }, busyKey === 'stop' ? '正在停止…' : '停止') : null,
            h('span', { className: 'nw-muted nw-small' }, running ? '正在处理目标；完成后自动停止轮询，只更新真实进度。' : `可开始 ${unfinishedIds.length} 个未完成目标（待学/失败/暂停）。`))),
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, `学习目标（${targets.length}）`),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: loading || busyKey !== '', onClick: () => load() }, loading ? '刷新中…' : '刷新')),
          targets.length === 0
            ? h('div', { className: 'nw-muted' }, '还没有待学目标。在上方选择章节、填写问题后加入待学，或从写作页“交给学徒”的选段回执加入。')
            : h('div', { className: 'nw-list' }, targets.map(renderTarget))))
    }

    function ComparePanel({ call, works, loadingWorks, draft, onDraftChange, onOpenEvidence }) {
      const form = { ...COMPARE_DRAFT_DEFAULT, ...(draft || {}) }
      const selectedIds = Array.isArray(form.workIds) ? form.workIds.filter(id => typeof id === 'string' && id) : []
      const selectedKey = [...selectedIds].sort().join('|')
      const [questions, setQuestions] = useState([])
      const [questionsLoading, setQuestionsLoading] = useState(false)
      const [questionsError, setQuestionsError] = useState('')
      const [comparison, setComparison] = useState(null)
      const [comparing, setComparing] = useState(false)
      const [error, setError] = useState('')
      const [editor, setEditor] = useState(null)
      const [saved, setSaved] = useState({})
      const [notice, setNotice] = useState(null)
      const [saveBusy, setSaveBusy] = useState(false)

      useEffect(() => {
        if (selectedIds.length === 0) { setQuestions([]); setQuestionsError(''); setQuestionsLoading(false); return undefined }
        let cancelled = false
        setQuestionsLoading(true); setQuestionsError('')
        call('getLearningQuestions', { workIds: selectedIds }).then(result => {
          if (cancelled) return
          setQuestions(Array.isArray(result?.questions) ? result.questions : [])
        }).catch(caught => {
          if (cancelled) return
          setQuestions([]); setQuestionsError(messageOf(caught, '读取建议问题失败。'))
        }).finally(() => { if (!cancelled) setQuestionsLoading(false) })
        return () => { cancelled = true }
      }, [selectedKey])

      const update = patch => { if (onDraftChange) onDraftChange(patch) }
      const toggleWork = id => update({ workIds: selectedIds.includes(id) ? selectedIds.filter(item => item !== id) : [...selectedIds, id] })
      const parseChapters = () => [...new Set(String(form.chapterIds || '').split(/[,，、\s]+/).map(item => item.trim()).filter(Boolean))]
      const workList = Array.isArray(works) ? works : []

      const startCompare = async () => {
        const question = String(form.question || '').trim()
        if (selectedIds.length < 2) { setNotice({ kind: 'error', text: '多书比较至少选择两部作品。' }); return }
        if (!question) { setNotice({ kind: 'error', text: '请填写或采用一个学习问题再比较。' }); return }
        const includeArchives = form.includeArchives !== false
        const includeSpecial = form.includeSpecial !== false
        if (!includeArchives && !includeSpecial) { setNotice({ kind: 'error', text: '请至少打开“已有档案”或“专项学习”之一；本功能不会自动补拆。' }); return }
        const chapterIds = parseChapters()
        setComparing(true); setNotice(null); setError(''); setComparison(null); setEditor(null); setSaved({})
        try {
          const result = await call('compareBooks', {
            workIds: selectedIds, question, dimension: form.dimension || '其他',
            scope: { includeArchives, includeSpecial, ...(chapterIds.length ? { chapterIds } : {}) },
          })
          if (!result?.comparison) throw new Error('比较接口没有返回结果。')
          setComparison(result.comparison)
        } catch (caught) {
          setComparison(null); setError(messageOf(caught, '多书比较失败，未生成结果。'))
        } finally { setComparing(false) }
      }

      const openCandidateEditor = (candidate, index) => {
        if (!comparison) return
        const baseMeta = candidate?.comparison && typeof candidate.comparison === 'object' ? candidate.comparison : {}
        const meta = {
          ...baseMeta,
          id: baseMeta.id || comparison.id,
          comparisonId: baseMeta.comparisonId || baseMeta.id || comparison.id,
          question: baseMeta.question || comparison.question || String(form.question || '').trim(),
          dimension: baseMeta.dimension || comparison.dimension || candidate?.dimension || form.dimension || '其他',
          ...(comparison.createdAt && !baseMeta.createdAt ? { createdAt: comparison.createdAt } : {}),
        }
        const initial = {
          name: candidate?.name || '', dimension: candidate?.dimension || comparison.dimension || form.dimension || '其他',
          scope: 'general', status: 'candidate',
          practice: candidate?.practice || '', whenToUse: candidate?.whenToUse || '', effect: candidate?.effect || '', exceptions: candidate?.exceptions || '',
          genres: candidate?.genres || '', authorNote: candidate?.authorNote || '',
          workId: '', workTitle: '', origin: 'comparison', comparison: meta,
          source: { workId: '', workTitle: '', chapterId: '', chapterTitle: '', segmentId: '', quote: '' },
        }
        setEditor({ index, key: `${comparison.id || 'cmp'}:${index}`, initial, meta })
        setNotice(null)
      }

      const saveCandidate = async payload => {
        if (!editor) return
        setSaveBusy(true); setNotice(null)
        try {
          const forced = {
            ...payload,
            scope: 'general', status: 'candidate', origin: 'comparison',
            comparison: payload?.comparison || editor.meta,
            workId: '', workTitle: '',
          }
          await call('saveKnowledge', forced)
          setSaved(prev => ({ ...prev, [editor.index]: true }))
          setEditor(null)
          setNotice({ kind: 'success', text: '已存为待筛选候选，未进入正式设定/自动启用。' })
        } catch (caught) { setNotice({ kind: 'error', text: messageOf(caught, '保存比较候选失败。') }) }
        finally { setSaveBusy(false) }
      }

      const renderNarrative = narrative => {
        const n = narrative && typeof narrative === 'object' ? narrative : {}
        return h('div', { className: 'nw-note nw-stack-sm', style: { gap: 2 } },
          h('div', { className: 'nw-muted nw-small' }, '叙事选择'),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `角色目标：${orUnknownText(n.goal)}`),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `读者此前知道：${orUnknownText(n.readerKnown)}`),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `作者让人物说出或省去：${orUnknownText(n.saidOrOmitted)}`),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `随后产生的后果：${orUnknownText(n.consequences)}`))
      }

      const renderCompareRow = (row, key, fallbackWorkId, fallbackWorkTitle) => {
        const item = row && typeof row === 'object' ? row : {}
        const wId = item.workId || fallbackWorkId
        const wTitle = item.workTitle || fallbackWorkTitle
        const meta = item.verdict ? specialVerdictMeta(item.verdict) : null
        return h('div', { key, className: 'nw-item' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-row', style: { minWidth: 0 } },
              h('span', { className: 'nw-item-title' }, item.pathName || item.name || '写法路径'),
              meta ? h('span', { className: `nw-tag ${meta.tone}` }, meta.label) : null,
              item.sourceKind ? h('span', { className: 'nw-tag' }, `来源：${item.sourceKind === 'archive' ? '档案' : item.sourceKind === 'special' ? '专项学习' : item.sourceKind}`) : null),
            wTitle ? h('span', { className: 'nw-muted nw-small' }, wTitle) : null),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '触发条件：'), orUnknownText(item.trigger)),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '做法：'), orUnknownText(item.practice)),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '效果：'), orUnknownText(item.effect)),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '例外：'), orUnknownText(item.exceptions)),
          renderNarrative(item.narrative),
          Array.isArray(item.evidence) && item.evidence.length
            ? h('div', null,
              h('div', { className: 'nw-muted nw-small', style: { marginBottom: 3 } }, `原文证据（${item.evidence.length} 条）`),
              h(LearningEvidence, { evidence: item.evidence, workId: wId, workTitle: wTitle, onOpenEvidence }))
            : h('div', { className: 'nw-muted nw-small' }, '没有可回查的原文证据。'))
      }

      const renderPathCard = (path, index) => {
        const byBook = Array.isArray(path?.byBook) ? path.byBook : []
        return h('div', { key: path?.pathId || index, className: 'nw-section-block', style: { minWidth: 0 } },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-item-title' }, path?.name || path?.pathId || `路径 ${index + 1}`),
            h('span', { className: 'nw-tag' }, path?.dimension || comparison?.dimension || form.dimension || '其他')),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '适用条件：'), orUnknownText(path?.conditions)),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '例外：'), orUnknownText(path?.exceptions)),
          learningListText(path?.gaps) ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, `覆盖缺口：${learningListText(path.gaps)}`) : null,
          byBook.length ? h('div', { className: 'nw-list', style: { gap: 6 } }, byBook.map((entry, entryIndex) => {
            if (entry && typeof entry === 'object' && Array.isArray(entry.rows)) {
              return h('div', { key: entryIndex, className: 'nw-note nw-list', style: { gap: 5 } },
                h('div', { className: 'nw-muted nw-small' }, `${entry.workTitle || entry.workId || '作品'}（${entry.rows.length} 条）`),
                entry.rows.map((row, rowIndex) => renderCompareRow(row, rowIndex, entry.workId, entry.workTitle)))
            }
            const normalized = entry && typeof entry === 'object'
              ? (entry.row && typeof entry.row === 'object' ? { ...entry.row, workId: entry.row.workId || entry.workId, workTitle: entry.row.workTitle || entry.workTitle } : entry)
              : { practice: learningDisplayText(entry) }
            return renderCompareRow(normalized, entryIndex)
          })) : h('div', { className: 'nw-muted nw-small' }, '没有分书路径条目。'))
      }

      const renderComparison = () => {
        if (!comparison) return null
        const books = Array.isArray(comparison.books) ? comparison.books : []
        const paths = Array.isArray(comparison.paths) ? comparison.paths : []
        const candidates = Array.isArray(comparison.candidates) ? comparison.candidates : []
        const coverageNote = learningListText(comparison.coverageNotes)
        return h('div', { className: 'nw-stack' },
          h('div', { className: 'nw-section-block' },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-section-title' }, `比较结果：${comparison.question || form.question || ''}`),
              h('span', { className: 'nw-tag' }, comparison.dimension || form.dimension || '其他')),
            h('div', { className: 'nw-muted nw-small' }, comparison.createdAt ? `生成于 ${fmtTime(comparison.createdAt)}` : ''),
            learningDisplayText(comparison.honestNote) ? h('div', { className: 'nw-alert nw-alert-info', style: { whiteSpace: 'pre-wrap' } }, `如实说明：${learningDisplayText(comparison.honestNote)}`) : null,
            coverageNote ? h('div', { className: 'nw-alert nw-alert-warn', style: { whiteSpace: 'pre-wrap' } }, `覆盖说明：${coverageNote}`) : null),
          h('div', { className: 'nw-section-title' }, `各书证据（${books.length}）`),
          books.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '比较结果没有返回分书条目。') : h('div', { className: 'nw-list' }, books.map((book, bookIndex) => {
            const cov = book?.coverage && typeof book.coverage === 'object' ? book.coverage : {}
            const rows = Array.isArray(book?.rows) ? book.rows : []
            const gaps = learningListText(cov.gaps)
            return h('div', { key: book?.workId || bookIndex, className: 'nw-item' },
              h('div', { className: 'nw-row-between' },
                h('div', { className: 'nw-row', style: { minWidth: 0 } },
                  h('span', { className: 'nw-item-title' }, book?.workTitle || book?.workId || '未命名作品'),
                  book?.sufficient === false ? h('span', { className: 'nw-tag nw-tag-error' }, '证据不足') : book?.sufficient === true ? h('span', { className: 'nw-tag nw-tag-accent' }, '资料足够') : h('span', { className: 'nw-tag' }, '充分性未标注')),
                h('span', { className: 'nw-muted nw-small' }, `已分析 ${Number(cov.analyzedChapters) || 0}/${Number(cov.totalChapters) || 0} 章`)),
              learningDisplayText(cov.honestNote) ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, learningDisplayText(cov.honestNote)) : null,
              gaps ? h('div', { className: 'nw-alert nw-alert-warn', style: { whiteSpace: 'pre-wrap' } }, `覆盖缺口：${gaps}`) : null,
              learningDisplayText(book?.note) ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `说明：${learningDisplayText(book.note)}`) : null,
              rows.length
                ? h('div', { className: 'nw-list' }, rows.map((row, rowIndex) => renderCompareRow(row, rowIndex, book?.workId, book?.workTitle)))
                : h('div', { className: 'nw-muted nw-small' }, '这本书没有产出可比较的写法行。'))
          })),
          h('div', { className: 'nw-section-block' },
            h('div', { className: 'nw-section-title' }, `并排路径（${paths.length}）`),
            h('div', { className: 'nw-muted nw-small' }, '每条路径单独保留；请对照关系、适用条件与例外分别判断。'),
            paths.length === 0
              ? h('div', { className: 'nw-muted nw-small' }, '本次没有形成并排路径。')
              : h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 8, alignItems: 'start' } }, paths.map(renderPathCard))),
          h('div', { className: 'nw-section-block' },
            h('div', { className: 'nw-section-title' }, `通用候选（${candidates.length}）`),
            h('div', { className: 'nw-muted nw-small' }, '候选只包含跨书可复用的抽象做法；保存后仍为待筛选。'),
            candidates.length === 0
              ? h('div', { className: 'nw-muted nw-small' }, '本次没有形成通用候选。')
              : h('div', { className: 'nw-list' }, candidates.map((candidate, index) => h('div', { key: index, className: 'nw-item' },
                h('div', { className: 'nw-row-between' },
                  h('div', { className: 'nw-row', style: { minWidth: 0 } },
                    h('span', { className: 'nw-item-title' }, candidate?.name || '（未命名候选）'),
                    h('span', { className: 'nw-tag' }, candidate?.dimension || comparison.dimension || '其他')),
                  saved[index] ? h('span', { className: 'nw-tag nw-tag-accent' }, '已存为待筛选候选') : null),
                h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '做法：'), orUnknownText(candidate?.practice)),
                h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '何时使用：'), orUnknownText(candidate?.whenToUse)),
                h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '效果 / 理由：'), orUnknownText(candidate?.effect)),
                h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '例外：'), orUnknownText(candidate?.exceptions)),
                editor?.index === index
                  ? h('div', { className: 'nw-stack-sm' },
                    h('div', { className: 'nw-muted nw-small' }, '保存为跨作品通用、待筛选候选，并保留比较元数据。'),
                    h(KnowledgeEditor, { key: editor.key, initial: editor.initial, workId: '', workTitle: '', isNew: true, busy: saveBusy, onCancel: () => setEditor(null), onSave: saveCandidate }))
                  : h('div', { className: 'nw-row' },
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: saveBusy || comparing, onClick: () => openCandidateEditor(candidate, index) }, '编辑并保存为待筛选候选'),
                    saved[index] ? h('span', { className: 'nw-muted nw-small' }, '可再次编辑后保存为新条目') : null))))))
      }

      return h('div', { className: 'nw-body' },
        h(Notice, { notice, onDismiss: () => setNotice(null) }),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `比较失败：${error}`) : null,
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '多书对比（只读已有档案与专项学习）'),
          h('div', { className: 'nw-muted nw-small' }, '只读取已有档案、专项学习结果与作者反馈；至少选择两部作品。'),
          h('div', { className: 'nw-label', style: { marginTop: 4 } }, '选择作品（可多选，至少 2 部）'),
          loadingWorks ? h('div', { className: 'nw-muted nw-small' }, '正在读取作品列表与档案覆盖…') : null,
          workList.length > 0 ? h('div', { className: 'nw-list', style: { gap: 5 } }, workList.map(item => {
            const analysis = item?.analysis || {}
            const total = Number(analysis.totalChapters ?? item?.chapterCount ?? 0)
            const done = Number(analysis.analyzedChapters ?? 0)
            const hasArchive = Boolean(analysis.summary?.exists) || done > 0
            const checked = selectedIds.includes(item.id)
            const coverage = analysis.error
              ? `档案读取失败：${analysis.error}`
              : hasArchive
                ? `已有档案：已分析 ${done}/${total} 章${analysis.summary?.stale ? '（档案待更新）' : ''}`
                : `无档案：已分析 ${done}/${total} 章`
            return h('label', { key: item.id, className: 'nw-checkrow', style: { alignItems: 'center', padding: '5px 7px', border: '1px solid var(--nw-line)', borderRadius: 7 } },
              h('input', { type: 'checkbox', checked, onChange: () => toggleWork(item.id) }),
              h('span', { style: { flex: '1 1 auto', minWidth: 0 } }, item.title || item.id),
              h('span', { className: `nw-tag ${hasArchive && !analysis.error ? '' : 'nw-tag-error'}` }, hasArchive && !analysis.error ? '已有档案' : analysis.error ? '档案读取失败' : '无档案'),
              h('span', { className: 'nw-muted nw-small' }, coverage))
          })) : (!loadingWorks ? h('div', { className: 'nw-muted nw-small' }, '没有可选作品；请先导入或新建作品。') : null),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '0 1 120px' } }, field('维度', h('select', {
              className: 'nw-select', value: form.dimension || '其他',
              onChange: event => update({ dimension: event.target.value }),
            }, KB_DIMENSIONS.map(item => h('option', { key: item, value: item }, item))))),
            h('label', { className: 'nw-checkrow', style: { alignSelf: 'flex-end', paddingBottom: 6 } }, h('input', { type: 'checkbox', checked: form.includeArchives !== false, onChange: event => update({ includeArchives: event.target.checked }) }), h('span', null, '已有档案')),
            h('label', { className: 'nw-checkrow', style: { alignSelf: 'flex-end', paddingBottom: 6 } }, h('input', { type: 'checkbox', checked: form.includeSpecial !== false, onChange: event => update({ includeSpecial: event.target.checked }) }), h('span', null, '专项学习')),
            h('span', { className: 'nw-muted nw-small', style: { alignSelf: 'flex-end', paddingBottom: 6 } }, '默认都读取已有资料，不自动补拆。')),
          field('可选章节范围（章节编号用逗号分隔；留空 = 全部章节）', h('input', {
            className: 'nw-input', value: form.chapterIds || '', placeholder: '例如：ch_001, ch_002',
            onChange: event => update({ chapterIds: event.target.value }),
          })),
          field('学习问题（可自拟，也可从下方建议带入）', h('textarea', {
            className: 'nw-textarea', rows: 2, value: form.question || '', maxLength: 600,
            placeholder: '例如：人物如何拒绝不想答应的请求？',
            onChange: event => update({ question: event.target.value }),
          })),
          questionsLoading ? h('div', { className: 'nw-muted nw-small' }, '正在读取建议问题…')
            : questionsError ? h('div', { className: 'nw-muted nw-small' }, `建议问题读取失败：${questionsError}。仍可直接自拟问题。`)
              : selectedIds.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '先选择作品，再从作者反馈里读取可参考的问题建议；也可以直接自拟。')
                : h(LearningQuestionSuggestions, {
                  questions, activeQuestion: form.question,
                  onPick: item => update({ question: item?.question || '', ...(item?.dimension ? { dimension: item.dimension } : {}) }),
                  emptyText: '这部/这些作品还没有来自作者反馈的建议问题；可以直接自拟。',
                }),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: comparing, onClick: startCompare }, comparing ? '正在比较…' : '开始比较'),
            h('span', { className: 'nw-muted nw-small' }, '点击“开始比较”才读取已有资料，不会调用写作模型。'))),
        comparing ? h('div', { className: 'nw-muted', role: 'status' }, '正在比较多部作品的已有资料…') : null,
        comparison ? renderComparison() : (!comparing ? h('div', { className: 'nw-card nw-empty' },
          h('div', { className: 'nw-card-title' }, '还没有比较结果'),
          h('div', { className: 'nw-muted' }, '选好至少两部作品、问题和范围后，点“开始比较”。资料不足时会标出缺口。')) : null))
    }

    // ---------- B8: 自愿练习（手动、隔离题面、对照与迁移复查） ----------
    const PRACTICE_STATUS_TEXT = {
      queued: '已排队（待手动开始）', running: '进行中', paused: '已暂停', failed: '失败（可继续）',
      answered: '已回答（待对照原章）', completed: '已完成', cancelled: '已取消',
    }
    const PRACTICE_MODE_TEXT = { predict: '预测下一步', write: '选段试写' }
    const PRACTICE_VERDICT_OPTIONS = [
      ['more-reasonable', '更有道理'], ['different-but-reasonable', '不同但合理'], ['needs-work', '还需打磨'], ['uncertain', '仍不确定'],
    ]
    const PRACTICE_VERDICT_TEXT = Object.fromEntries(PRACTICE_VERDICT_OPTIONS)
    function practiceChapterRef(row) {
      if (!row) return null
      if (typeof row === 'string') return { id: row, title: row }
      const id = row.chapterId || row.id || ''
      if (!id) return null
      return { id, title: row.title || row.chapterTitle || row.chapterName || id }
    }
    // Metadata-only formatter: text fields from materials are never printed,
    // so a preview cannot surface the held-out target chapter.
    function practicePreviewValueText(value, maxLength = 240) {
      if (value === null || value === undefined || value === '') return '（未返回）'
      if (typeof value === 'string') return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value
      if (Array.isArray(value)) return value.length ? value.map(item => practicePreviewValueText(item, maxLength)).join('；') : '（无）'
      if (typeof value === 'object') {
        const parts = []
        for (const key of ['chapterId', 'id', 'title', 'chapterTitle', 'label', 'name', 'chars', 'charCount', 'length', 'reason', 'note']) {
          const item = value[key]
          if (item === undefined || item === null || item === '') continue
          parts.push(['chars', 'charCount', 'length'].includes(key) ? `${item} 字` : String(item))
        }
        if (parts.length) return parts.join(' · ')
        try { const text = JSON.stringify(value); return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text } catch { return '（无法显示）' }
      }
      return String(value)
    }
    function practicePreviewLines(value) {
      if (Array.isArray(value)) return value.length ? value.map(item => `· ${practicePreviewValueText(item)}`) : ['（无）']
      return [`· ${practicePreviewValueText(value)}`]
    }
    function practiceIsolationText(value) {
      if (!value) return '（未返回）'
      if (typeof value === 'string') return value
      if (typeof value === 'object' && !Array.isArray(value)) {
        const parts = []
        if (value.note) parts.push(String(value.note))
        if (Array.isArray(value.excludedKinds) && value.excludedKinds.length) parts.push(`排除项：${value.excludedKinds.join('、')}`)
        if (parts.length) return parts.join('；')
      }
      return practicePreviewValueText(value)
    }
    function defaultPracticeForm(chapters, selectedChapterId) {
      const list = Array.isArray(chapters) ? chapters : []
      let targetId = ''
      if (list.length) {
        const selectedIndex = list.findIndex(item => item.id === selectedChapterId)
        targetId = selectedIndex > 0 ? list[selectedIndex].id : (list[1]?.id || list[0].id)
      }
      const targetIndex = list.findIndex(item => item.id === targetId)
      return {
        question: '', suggestionId: '', suggestionDimension: '', mode: 'predict',
        targetChapterId: targetId, cutoffChapterId: targetIndex > 0 ? list[targetIndex - 1].id : '',
        scopeStartChapterId: '', attempts: 1, targetChars: '', instruction: '',
      }
    }

    function PracticePanel({ call, works }) {
      const [workId, setWorkId] = useState(works?.[0]?.id || '')
      const [chapters, setChapters] = useState([])
      const [data, setData] = useState({ plans: [], suggestions: [], capabilities: null, unusedChapters: [] })
      const [loading, setLoading] = useState(false)
      const [loadError, setLoadError] = useState('')
      const [notice, setNotice] = useState(null)
      const [busyKey, setBusyKey] = useState('')
      const [form, setForm] = useState(() => defaultPracticeForm([], ''))
      const [preview, setPreview] = useState(null)
      const [previewError, setPreviewError] = useState('')
      const [previewBusy, setPreviewBusy] = useState(false)
      const [evalDrafts, setEvalDrafts] = useState({})
      const [transferChoice, setTransferChoice] = useState({})
      const pollBusyRef = useRef(false)

      useEffect(() => { if (!workId && works?.length) setWorkId(works[0].id) }, [works])
      useEffect(() => {
        if (!workId) {
          setChapters([]); setData({ plans: [], suggestions: [], capabilities: null, unusedChapters: [] })
          setLoadError(''); setLoading(false)
          return undefined
        }
        let cancelled = false
        setLoading(true); setLoadError(''); setPreview(null); setPreviewError('')
        setEvalDrafts({}); setTransferChoice({}); setNotice(null)
        ;(async () => {
          const [bundleRes, practiceRes] = await Promise.allSettled([
            call('getWork', { workId }),
            call('getPractice', { workId }),
          ])
          if (cancelled) return
          const errors = []
          let list = []
          if (bundleRes.status === 'fulfilled') {
            const bundle = bundleRes.value || {}
            list = Array.isArray(bundle.chapters) ? bundle.chapters : []
            setChapters(list)
            setForm(defaultPracticeForm(list, bundle.work?.selectedChapterId || bundle.selectedChapterId || ''))
          } else errors.push(messageOf(bundleRes.reason, '读取章节失败。'))
          if (practiceRes.status === 'fulfilled') {
            const practice = practiceRes.value || {}
            setData({
              plans: Array.isArray(practice.plans) ? practice.plans : [],
              suggestions: Array.isArray(practice.suggestions) ? practice.suggestions : [],
              capabilities: practice.capabilities || null,
              unusedChapters: Array.isArray(practice.unusedChapters) ? practice.unusedChapters : [],
            })
          } else errors.push(messageOf(practiceRes.reason, '读取练习计划失败。'))
          if (errors.length) setLoadError(errors.join('；'))
          setLoading(false)
        })()
        return () => { cancelled = true }
      }, [workId])

      const refreshPractice = async (silent = false) => {
        if (!workId) return
        try {
          const practice = await call('getPractice', { workId }) || {}
          setData(prev => ({
            plans: Array.isArray(practice.plans) ? practice.plans : prev.plans,
            suggestions: Array.isArray(practice.suggestions) ? practice.suggestions : prev.suggestions,
            capabilities: practice.capabilities || prev.capabilities,
            unusedChapters: Array.isArray(practice.unusedChapters) ? practice.unusedChapters : prev.unusedChapters,
          }))
          if (!silent) setLoadError('')
        } catch (error) {
          if (!silent) setLoadError(messageOf(error, '刷新练习计划失败。'))
        }
      }

      const plans = Array.isArray(data.plans) ? data.plans : []
      const suggestions = Array.isArray(data.suggestions) ? data.suggestions : []
      const unusedChapters = (Array.isArray(data.unusedChapters) ? data.unusedChapters : []).map(practiceChapterRef).filter(Boolean)
      const practiceChapterIndex = nwBuildChapterIndex(chapters, { fullDirectory: true })
      const practiceChapterLabel = (itemOrId, recordedTitle = '') => {
        if (itemOrId && typeof itemOrId === 'object') {
          const id = itemOrId.id || itemOrId.chapterId || ''
          const title = itemOrId.title && itemOrId.title !== id ? itemOrId.title : ''
          return nwChapterDisplayName({ id, title, order: itemOrId.order }, practiceChapterIndex, { recordedTitle })
        }
        return nwChapterDisplayName(itemOrId || '', practiceChapterIndex, { recordedTitle })
      }
      const hasRunning = plans.some(plan => plan && plan.status === 'running')
      useEffect(() => {
        if (!workId || !hasRunning) return undefined
        let cancelled = false
        const timer = setInterval(async () => {
          if (cancelled || pollBusyRef.current) return
          pollBusyRef.current = true
          try { await refreshPractice(true) } finally { pollBusyRef.current = false }
        }, 1200)
        return () => { cancelled = true; clearInterval(timer) }
      }, [workId, hasRunning])

      const upsertPlan = plan => {
        if (!plan || !plan.planId) return
        setData(prev => {
          const list = Array.isArray(prev.plans) ? prev.plans : []
          const exists = list.some(item => item && item.planId === plan.planId)
          return { ...prev, plans: exists ? list.map(item => item && item.planId === plan.planId ? plan : item) : [plan, ...list] }
        })
      }
      const chapterIndexById = id => chapters.findIndex(item => item.id === id)
      const buildPracticeInput = () => {
        const question = String(form.question || '').trim()
        if (!question) return { error: '请先填写题目，或点击上方建议带入。' }
        const targetIndex = chapterIndexById(form.targetChapterId)
        if (targetIndex < 0) return { error: '请选择目标章。' }
        if (targetIndex === 0) return { error: '目标章是第一章，没有更早的截止章可用于隔离题面；请另选目标章。' }
        const cutoffId = form.cutoffChapterId || ''
        const cutoffIndex = chapterIndexById(cutoffId)
        if (cutoffIndex < 0 || cutoffIndex >= targetIndex) return { error: '截止章必须早于目标章；请选择目标章之前的章节作为截止章。' }
        if (form.scopeStartChapterId) {
          const scopeIndex = chapterIndexById(form.scopeStartChapterId)
          if (scopeIndex < 0 || scopeIndex > cutoffIndex) return { error: '范围起点必须不晚于截止章。' }
        }
        const attempts = Number(form.attempts)
        if (!Number.isInteger(attempts) || attempts < 1 || attempts > 5) return { error: '次数需为 1–5 的整数。' }
        const input = {
          targetChapterId: form.targetChapterId, cutoffChapterId: cutoffId, question,
          mode: form.mode === 'write' ? 'write' : 'predict', attempts,
        }
        if (form.scopeStartChapterId) input.scopeStartChapterId = form.scopeStartChapterId
        if (form.mode === 'write') {
          const raw = String(form.targetChars ?? '').trim()
          if (raw !== '') {
            const targetChars = Math.round(Number(raw))
            if (!Number.isFinite(targetChars) || targetChars <= 0) return { error: '试写字数需为正整数，或留空使用默认值。' }
            input.targetChars = targetChars
          }
        }
        const instruction = String(form.instruction || '').trim()
        if (instruction) input.instruction = instruction
        if (form.suggestionId) input.suggestionId = form.suggestionId
        if (form.suggestionDimension) input.dimension = form.suggestionDimension
        return { input }
      }

      const pickSuggestion = suggestion => {
        setForm(prev => ({
          ...prev,
          question: suggestion?.question || '',
          suggestionId: suggestion?.id || '',
          suggestionDimension: suggestion?.dimension || '',
        }))
        setPreview(null); setPreviewError('')
      }
      const changeTargetChapter = id => {
        const idx = chapterIndexById(id)
        setForm(prev => ({
          ...prev, targetChapterId: id,
          cutoffChapterId: idx > 0 ? chapters[idx - 1].id : '',
          scopeStartChapterId: '',
        }))
        setPreview(null); setPreviewError('')
      }
      const changeCutoffChapter = id => {
        const cutoffIdx = chapterIndexById(id)
        setForm(prev => {
          const startIdx = prev.scopeStartChapterId ? chapterIndexById(prev.scopeStartChapterId) : -1
          return { ...prev, cutoffChapterId: id, scopeStartChapterId: startIdx > cutoffIdx ? '' : prev.scopeStartChapterId }
        })
        setPreview(null); setPreviewError('')
      }
      const runPreview = async () => {
        const built = buildPracticeInput()
        if (built.error) { setPreviewError(built.error); setPreview(null); return }
        setPreviewBusy(true); setPreviewError(''); setNotice(null)
        try {
          const res = await call('previewPractice', { workId, ...built.input })
          setPreview(res?.preview || res || {})
        } catch (error) {
          setPreviewError(messageOf(error, '预览练习题面失败。')); setPreview(null)
        } finally { setPreviewBusy(false) }
      }
      const savePlan = async () => {
        const built = buildPracticeInput()
        if (built.error) { setNotice({ kind: 'error', text: built.error }); return }
        setBusyKey('save'); setNotice(null)
        try {
          const res = await call('savePracticePlan', { workId, ...built.input })
          if (res?.plan) upsertPlan(res.plan)
          else await refreshPractice(true)
          setNotice({ kind: 'success', text: '已保存到队列（未调用模型）。只有点击计划上的“开始”后才会调用模型；题目与隔离范围已保存。' })
          setPreview(null)
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error, '保存练习计划失败。') }) } finally { setBusyKey('') }
      }
      const planAction = async (plan, action) => {
        const endpoint = { start: 'startPractice', pause: 'pausePractice', resume: 'resumePractice', compare: 'comparePractice' }[action]
        if (!endpoint || !plan?.planId) return
        setBusyKey(`${plan.planId}:${action}`); setNotice(null)
        try {
          const res = await call(endpoint, { workId, planId: plan.planId })
          if (res?.plan) {
            let next = res.plan
            if (action === 'compare' && res?.reference && !next.reference) next = { ...next, reference: res.reference, revealed: true }
            upsertPlan(next)
            if (action === 'compare' && next.reference) setNotice({ kind: 'info', text: '已显示原章参考与回答，请并排对照动机、知情边界、信息揭示与后果（不按字面相似度评分），再填写作者评价。' })
            else if (action === 'start' || action === 'resume') setNotice({ kind: 'info', text: '已开始；仅本轮未完成尝试会调用模型，可随时暂停，已完成回答会保留。' })
            else if (action === 'pause') setNotice({ kind: 'info', text: '已请求暂停；已完成的回答和当前残段会保留，可稍后继续。' })
          }
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error, '练习计划操作失败。') }) } finally { setBusyKey('') }
      }
      const evalDraftOf = plan => {
        const saved = plan?.evaluation || {}
        const draft = evalDrafts[plan?.planId] || {}
        return {
          verdict: draft.verdict !== undefined ? draft.verdict : (saved.verdict || ''),
          notes: draft.notes !== undefined ? draft.notes : (saved.notes || ''),
          counterexample: draft.counterexample !== undefined ? draft.counterexample : (saved.counterexample || ''),
          uncertainties: draft.uncertainties !== undefined ? draft.uncertainties : (saved.uncertainties || ''),
        }
      }
      const updateEvalDraft = (planId, patch) => setEvalDrafts(prev => ({ ...prev, [planId]: { ...(prev[planId] || {}), ...patch } }))
      const submitEvaluation = async plan => {
        if (!plan?.planId) return
        const draft = evalDraftOf(plan)
        if (!draft.verdict) { setNotice({ kind: 'error', text: '请先选择你的评价，再保存。' }); return }
        const transferChapterId = transferChoice[plan.planId] || ''
        setBusyKey(`${plan.planId}:evaluate`); setNotice(null)
        try {
          const res = await call('evaluatePractice', {
            workId, planId: plan.planId, verdict: draft.verdict, notes: draft.notes,
            counterexample: draft.counterexample, uncertainties: draft.uncertainties,
            ...(transferChapterId ? { transferChapterId } : {}),
          })
          if (res?.plan) upsertPlan(res.plan)
          setEvalDrafts(prev => { const next = { ...prev }; delete next[plan.planId]; return next })
          setNotice({ kind: 'success', text: '已保存作者评价；练习仅作可选学习记录，不改正文、记忆或学习库。' })
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error, '保存作者评价失败。') }) } finally { setBusyKey('') }
      }
      const saveSuggestion = async plan => {
        if (!plan?.planId) return
        setBusyKey(`${plan.planId}:save-suggestion`); setNotice(null)
        try {
          const res = await call('createPracticeSuggestion', { workId, planId: plan.planId })
          if (res?.plan) upsertPlan(res.plan)
          setNotice({ kind: 'success', text: `已保存为待筛选写法${res?.knowledge?.name ? `「${res.knowledge.name}」` : ''}（候选、未启用，不会自动进入日常写作）。请到“学到的写法”页审阅并决定是否启用。` })
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error, '保存练习建议失败。') }) } finally { setBusyKey('') }
      }
      const dismissSuggestion = async plan => {
        if (!plan?.planId) return
        setBusyKey(`${plan.planId}:dismiss-suggestion`); setNotice(null)
        try {
          const res = await call('dismissPracticeSuggestion', { workId, planId: plan.planId })
          if (res?.plan) upsertPlan(res.plan)
          setNotice({ kind: 'info', text: '已忽略这条练习建议；不会生成或启用写法。' })
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error, '忽略练习建议失败。') }) } finally { setBusyKey('') }
      }
      const fillTransfer = plan => {
        const planId = plan?.planId || ''
        const choiceId = transferChoice[planId] || ''
        if (!choiceId) { setNotice({ kind: 'error', text: '请先选择一个未参与比较的章节用于迁移复查。' }); return }
        const idx = chapterIndexById(choiceId)
        setForm(prev => ({
          ...prev,
          question: plan?.question || prev.question,
          suggestionId: '', suggestionDimension: plan?.dimension || '',
          mode: plan?.mode === 'write' ? 'write' : 'predict',
          targetChapterId: choiceId,
          cutoffChapterId: idx > 0 ? chapters[idx - 1].id : '',
          scopeStartChapterId: '',
          attempts: Math.min(5, Math.max(1, Number(plan?.attemptsTarget) || prev.attempts || 1)),
          targetChars: plan?.mode === 'write' && plan?.targetChars ? String(plan.targetChars) : prev.targetChars,
          instruction: plan?.instruction || prev.instruction,
        }))
        setPreview(null); setPreviewError('')
        setNotice({ kind: 'info', text: `已把原计划题目与设置填入新计划，并另选未参与比较的场景 ${choiceId} 作为目标章（迁移复查）；请核对截止章与范围后预览/保存为新的练习。` })
      }

      const renderPracticeAnswer = (plan, answer, index) => {
        const text = answer?.text !== undefined && answer?.text !== null && answer.text !== '' ? String(answer.text) : (answer?.partialText ? String(answer.partialText) : '')
        const isPartial = !(answer?.text !== undefined && answer?.text !== null && answer.text !== '') && Boolean(answer?.partialText)
        const status = answer?.status || 'unknown'
        const statusLabel = status === 'done' || status === 'completed' ? '完成' : status === 'running' ? '生成中' : status === 'failed' ? '失败' : status === 'cancelled' ? '已停止' : status === 'queued' || status === 'pending' ? '排队中' : String(status)
        const route = answer?.route || null
        const routeLine = route && (route.provider || route.model)
          ? `${requestedModelLine({ provider: route.provider, model: route.model }, route.hostActualModel)}${route.source ? ` · 来源 ${modelSourceText(route.source)}` : ''}`
          : ''
        const errorText = typeof answer?.error === 'string' ? answer.error : (answer?.error?.message || '')
        return h('div', { key: `${plan?.planId || 'plan'}-answer-${answer?.index ?? index}`, className: 'nw-section-block nw-stack-sm', style: { minWidth: 0 } },
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag' }, `第 ${answer?.index ?? index + 1} 次`),
            h('span', { className: `nw-tag ${status === 'failed' ? 'nw-tag-error' : status === 'done' || status === 'completed' ? 'nw-tag-accent' : ''}` }, statusLabel),
            isPartial ? h('span', { className: 'nw-tag' }, '残段') : null),
          routeLine ? h('div', { className: 'nw-muted nw-small' }, routeLine) : null,
          errorText ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, errorText) : null,
          text ? h('pre', { className: 'nw-pre nw-prebox', style: { maxHeight: 240 } }, text)
            : (status === 'done' || status === 'completed' ? h('div', { className: 'nw-muted nw-small' }, '（没有返回文字）') : h('div', { className: 'nw-muted nw-small' }, '尚无文字。')),
          h('div', { className: 'nw-muted nw-small' }, attemptUsageText({ usage: answer?.usage, usageKnown: answer?.usageKnown })))
      }

      const renderPreview = () => {
        if (previewBusy) return h('div', { className: 'nw-muted nw-small' }, '正在读取题面预览（不调用模型）…')
        if (previewError) return h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, previewError)
        if (!preview) return null
        const materialValue = preview.materials ?? preview.materialSummary ?? preview.materialsSummary ?? '（未返回材料列表）'
        const isolationRaw = preview.isolation ?? preview.isolationNote ?? ''
        const excludedValue = preview.excluded ?? preview.excludedItems
          ?? (isolationRaw && typeof isolationRaw === 'object' && Array.isArray(isolationRaw.excludedKinds) ? isolationRaw.excludedKinds : [])
        const contextText = Array.isArray(preview.contextChapterIds) && preview.contextChapterIds.length
          ? preview.contextChapterIds.join('、')
          : Array.isArray(preview.usedChapterIds) && preview.usedChapterIds.length ? preview.usedChapterIds.join('、') : ''
        const stageExtra = preview.estimatedCalls ?? preview.expectedCalls ?? preview.stages ?? preview.estimatedStages ?? preview.calls ?? ''
        return h('div', { className: 'nw-section-block nw-stack-sm' },
          h('div', { className: 'nw-section-title' }, '题面预览（不调用模型；不显示参考原文）'),
          h('div', { className: 'nw-small' }, `预计调用：写作模型 × ${Number(form.attempts) || 1} 次；仅在点击“开始/继续”后调用。`),
          stageExtra !== '' ? h('div', { className: 'nw-muted nw-small' }, typeof stageExtra === 'number' ? `预计调用次数：${stageExtra}` : `预计：${practicePreviewValueText(stageExtra)}`) : null,
          contextText ? h('div', { className: 'nw-muted nw-small' }, `进入题面的范围章节：${contextText}`) : null,
          h('div', { className: 'nw-small' }, '题面材料（仅范围起点..截止章，只显示元数据）：'),
          ...practicePreviewLines(materialValue).map((line, index) => h('div', { key: `material-${index}`, className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, line)),
          h('div', { className: 'nw-small' }, '已排除（目标章及之后正文/摘要/档案/人物状态/计划/知识/比较结论）：'),
          ...practicePreviewLines(excludedValue).map((line, index) => h('div', { key: `excluded-${index}`, className: 'nw-muted nw-small' }, line)),
          h('div', { className: 'nw-small' }, `隔离说明：${practiceIsolationText(isolationRaw)}`),
          h('div', { className: 'nw-muted nw-small' }, '隔离只覆盖插件提供的上下文，不能保证底层模型从未接触原作。'))
      }

      const renderPlanCard = (plan, index) => {
        const planId = plan?.planId || ''
        const status = plan?.status || 'queued'
        const answers = Array.isArray(plan?.answers) ? plan.answers : []
        const revealed = plan?.revealed === true
        const reference = revealed ? (plan?.reference || null) : null
        const attemptsTarget = Number(plan?.attemptsTarget) || 0
        const attemptsDone = Number(plan?.attemptsDone) || 0
        const busy = Boolean(busyKey)
        const keyOf = action => `${planId}:${action}`
        const answerColumn = h('div', { className: 'nw-stack-sm' },
          h('div', { className: 'nw-section-title' }, `回答（${answers.length}/${attemptsTarget || '?'}）`),
          answers.length ? answers.map((answer, answerIndex) => renderPracticeAnswer(plan, answer, answerIndex))
            : h('div', { className: 'nw-muted nw-small' }, '还没有回答。只有点击“开始”后才会调用模型。'))
        const controls = []
        if (status === 'queued') controls.push(h('button', { key: 'start', type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => planAction(plan, 'start') }, busyKey === keyOf('start') ? '正在开始…' : '开始（仅手动）'))
        if (status === 'running') controls.push(h('button', { key: 'pause', type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => planAction(plan, 'pause') }, busyKey === keyOf('pause') ? '正在暂停…' : '暂停'))
        if (status === 'paused' || status === 'failed') controls.push(h('button', { key: 'resume', type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => planAction(plan, 'resume') }, busyKey === keyOf('resume') ? '正在继续…' : status === 'failed' ? '继续（重试未完成尝试）' : '继续'))
        if (!revealed && (status === 'answered' || status === 'completed') && planId) controls.push(h('button', { key: 'compare', type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => planAction(plan, 'compare') }, busyKey === keyOf('compare') ? '正在读取原章…' : '对照原章'))
        const evalDraft = evalDraftOf(plan)
        const suggestion = plan?.suggestion || null
        const suggestionStatus = suggestion?.status || 'none'
        const choiceId = transferChoice[planId] || ''
        const errorText = typeof plan?.error === 'string' ? plan.error : (plan?.error?.message || '')
        return h('div', { key: planId || `plan-${index}`, className: 'nw-section-block nw-stack-sm' },
          h('div', { className: 'nw-row-between' },
            h('div', { style: { minWidth: 0 } },
              h('div', { className: 'nw-row' },
                h('span', { className: `nw-tag ${status === 'failed' ? 'nw-tag-error' : status === 'running' ? 'nw-tag-accent' : ''}` }, PRACTICE_STATUS_TEXT[status] || status),
                h('span', { className: 'nw-tag' }, PRACTICE_MODE_TEXT[plan?.mode] || plan?.mode || '预测'),
                plan?.dimension ? h('span', { className: 'nw-tag' }, plan.dimension) : null,
                h('span', { className: 'nw-muted nw-small' }, `${attemptsDone}/${attemptsTarget || '?'} 次`)),
              h('div', { className: 'nw-item-title' }, plan?.title || plan?.question || '练习计划')),
            h('span', { className: 'nw-muted nw-small' }, fmtTime(plan?.updatedAt || plan?.createdAt) || '—')),
          plan?.question && plan.question !== plan.title ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `题目：${plan.question}`) : null,
          h('div', { className: 'nw-muted nw-small' }, `目标章 ${practiceChapterLabel(plan?.targetChapterId || '', plan?.targetChapterTitle || '') || '未标'} · 截止章 ${plan?.cutoffChapterId ? practiceChapterLabel(plan.cutoffChapterId, plan.cutoffChapterTitle || '') : '默认'} · 范围 ${Array.isArray(plan?.contextChapterIds) && plan.contextChapterIds.length ? plan.contextChapterIds.map(id => practiceChapterLabel(id)).join('、') : '默认起点至截止章'}`),
          plan?.materialSummary ? h('div', { className: 'nw-muted nw-small' }, `材料摘要：${practicePreviewValueText(plan.materialSummary)}`) : null,
          plan?.isolation ? h('div', { className: 'nw-muted nw-small' }, `隔离：${practiceIsolationText(plan.isolation)}`) : null,
          errorText ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `失败原因：${errorText}`) : null,
          controls.length ? h('div', { className: 'nw-row' }, controls,
            h('span', { className: 'nw-muted nw-small' }, status === 'running'
              ? '正在更新进度；可随时暂停，已完成回答与当前残段保留。'
              : status === 'paused' || status === 'failed' ? '继续时会复用已完成的回答，只重试未完成尝试。' : '')) : null,
          reference
            ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 8, alignItems: 'start' } },
              answerColumn,
              h('div', { className: 'nw-section-block nw-stack-sm' },
                h('div', { className: 'nw-section-title' }, `原章参考${reference.title ? ` · ${reference.title}` : ''}`),
                h('div', { className: 'nw-muted nw-small' }, `章节 ${practiceChapterLabel(reference.chapterId || plan?.targetChapterId || '', reference.title || '') || '未标'}${reference.sourceLabel ? ` · 来源 ${reference.sourceLabel}` : ''}`),
                h('pre', { className: 'nw-pre nw-prebox', style: { maxHeight: 360 } }, reference.text || '（参考原文为空）')))
            : answerColumn,
          (revealed || plan?.evaluation || status === 'completed') ? h('div', { className: 'nw-note nw-stack-sm' },
            h('div', { className: 'nw-section-title' }, '作者评价（仅保存到本练习，不改正文）'),
            h('div', { className: 'nw-muted nw-small' }, '对照看动机、知情边界、信息揭示和后果，不按原文字面相似度评分。'),
            field('评价', h('select', {
              className: 'nw-select', value: evalDraft.verdict, disabled: busy,
              onChange: event => updateEvalDraft(planId, { verdict: event.target.value }),
            }, h('option', { value: '' }, '请选择你的评价'), PRACTICE_VERDICT_OPTIONS.map(([value, label]) => h('option', { key: value, value }, label)))),
            field('说明（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: evalDraft.notes, disabled: busy, onChange: event => updateEvalDraft(planId, { notes: event.target.value }) })),
            h('div', { className: 'nw-row', style: { alignItems: 'flex-start' } },
              h('div', { style: { flex: '1 1 180px' } }, field('反例（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: evalDraft.counterexample, disabled: busy, onChange: event => updateEvalDraft(planId, { counterexample: event.target.value }) }))),
              h('div', { style: { flex: '1 1 180px' } }, field('仍不确定（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: evalDraft.uncertainties, disabled: busy, onChange: event => updateEvalDraft(planId, { uncertainties: event.target.value }) })))),
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy || !evalDraft.verdict, onClick: () => submitEvaluation(plan) }, busyKey === keyOf('evaluate') ? '保存中…' : '保存作者评价'),
              plan?.evaluation?.evaluatedAt ? h('span', { className: 'nw-muted nw-small' }, `已保存：${PRACTICE_VERDICT_TEXT[plan.evaluation.verdict] || plan.evaluation.verdict || '—'} · ${fmtTime(plan.evaluation.evaluatedAt)}`) : null)) : null,
          (status === 'completed' || plan?.evaluation || suggestionStatus !== 'none') ? h('div', { className: 'nw-note nw-stack-sm' },
            h('div', { className: 'nw-section-title' }, '练习建议写法（仅候选，不启用）'),
            h('div', { className: 'nw-muted nw-small' }, '保存为“待筛选写法”，可在“学到的写法”页审阅启用。'),
            suggestionStatus === 'saved'
              ? h('div', { className: 'nw-small' }, `已保存为待筛选写法${suggestion.knowledgeId ? `（${suggestion.knowledgeId}）` : ''}；尚未启用。`)
              : suggestionStatus === 'dismissed'
                ? h('div', { className: 'nw-small' }, '已忽略这条练习建议。')
                : h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => saveSuggestion(plan) }, busyKey === keyOf('save-suggestion') ? '保存中…' : '保存为待筛选写法'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => dismissSuggestion(plan) }, busyKey === keyOf('dismiss-suggestion') ? '处理中…' : '忽略建议'))) : null,
          (revealed || plan?.evaluation || status === 'completed') ? h('div', { className: 'nw-note nw-stack-sm' },
            h('div', { className: 'nw-section-title' }, '迁移复查：另选一个未参与比较的场景'),
            h('div', { className: 'nw-muted nw-small' }, '另选一个未参与比较、也未被已有计划用过的章节，填入新计划；原目标章和参考原文不会成为新题面的材料。'),
            unusedChapters.length
              ? h('div', { className: 'nw-row' },
                h('select', { className: 'nw-select', style: { flex: '1 1 200px' }, value: choiceId, disabled: busy, 'aria-label': '迁移复查未用章节', onChange: event => setTransferChoice(prev => ({ ...prev, [planId]: event.target.value })) },
                  h('option', { value: '' }, '选择未参与比较的章节'),
                  unusedChapters.map(item => h('option', { key: item.id, value: item.id }, practiceChapterLabel(item)))),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || !choiceId, onClick: () => fillTransfer(plan) }, '另选场景并填入新计划'))
              : h('div', { className: 'nw-muted nw-small' }, '暂无可用的未用章节（需排除本计划范围、目标章与已有计划用过的章节）。')) : null)
      }

      const targetIndex = chapterIndexById(form.targetChapterId)
      const cutoffIndex = chapterIndexById(form.cutoffChapterId)
      const targetOptions = chapters
      const cutoffOptions = targetIndex > 0 ? chapters.slice(0, targetIndex) : []
      const scopeOptions = cutoffIndex >= 0 ? chapters.slice(0, cutoffIndex + 1) : []

      return h('div', { className: 'nw-stack' },
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '自愿练习（离线准备，手动开始）'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: loading || !workId, onClick: () => refreshPractice(false) }, '刷新计划')),
          h('div', { className: 'nw-alert nw-alert-info' }, '仅手动开始，“保存到队列”只保存计划；不会自动调用模型。隔离只覆盖插件提供的上下文，不能保证底层模型从未接触原作。'),
          data.capabilities?.note ? h('div', { className: 'nw-muted nw-small' }, data.capabilities.note) : null,
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 220px' } }, field('选择作品', h('select', {
              className: 'nw-select', value: workId, disabled: loading || Boolean(busyKey),
              onChange: event => { setWorkId(event.target.value); setNotice(null) },
            }, (works || []).length ? (works || []).map(work => h('option', { key: work.id, value: work.id }, work.title || work.id)) : h('option', { value: '' }, '暂无作品'))))),
          loading ? h('div', { className: 'nw-muted nw-small', role: 'status' }, '正在读取章节与练习计划…') : null,
          loadError ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, loadError) : null,
          h(Notice, { notice, onDismiss: () => setNotice(null) })),
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, '准备一道题'),
          h('div', { className: 'nw-muted nw-small' }, '题目与范围只决定题面；可带入有证据的薄弱项建议或自拟。证据条数与反例只显示在这里，不进入题面。'),
          suggestions.length === 0
            ? h('div', { className: 'nw-muted nw-small' }, '暂无薄弱项建议；可以直接自拟题目。')
            : h('div', { className: 'nw-list' }, suggestions.map((suggestion, index) => {
              const count = Number.isFinite(Number(suggestion?.evidenceCount)) ? Number(suggestion.evidenceCount) : (Array.isArray(suggestion?.evidence) ? suggestion.evidence.length : 0)
              const sufficient = suggestion?.sufficient === true
              const active = Boolean((form.suggestionId && suggestion?.id && form.suggestionId === suggestion.id) || (form.question && suggestion?.question && form.question === suggestion.question))
              const counterexamples = suggestion?.counterexamples
              const counterText = Array.isArray(counterexamples) ? counterexamples.map(item => plainTextOf(item) || String(item)).join('；') : (counterexamples ? String(counterexamples) : '')
              return h('button', {
                key: suggestion?.id || `suggestion-${index}`, type: 'button', className: 'nw-item nw-item-clickable',
                style: { textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer', width: '100%' },
                disabled: loading || Boolean(busyKey), onClick: () => pickSuggestion(suggestion),
              },
                h('div', { className: 'nw-row' },
                  h('span', { className: `nw-tag ${sufficient ? 'nw-tag-accent' : ''}` }, sufficient ? `有证据建议 · ${count} 条` : `证据不足 · ${count} 条（少于 2 条）`),
                  h('span', { className: 'nw-tag' }, suggestion?.dimension || '未分维度'),
                  active ? h('span', { className: 'nw-tag nw-tag-accent' }, '已带入') : null),
                h('div', { className: 'nw-small' }, suggestion?.question || '（无题目）'),
                suggestion?.note ? h('div', { className: 'nw-muted nw-small' }, `说明：${suggestion.note}`) : null,
                counterText ? h('div', { className: 'nw-muted nw-small' }, `反例/例外：${counterText}`) : null,
                !sufficient ? h('div', { className: 'nw-muted nw-small' }, '证据不足 2 条：仅作候选，不强制；可改用自拟题目。') : null)
            })),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 130px' } }, field('模式', h('select', {
              className: 'nw-select', value: form.mode, disabled: loading || Boolean(busyKey),
              onChange: event => { setForm(prev => ({ ...prev, mode: event.target.value })); setPreview(null) },
            }, h('option', { value: 'predict' }, '预测下一步'), h('option', { value: 'write' }, '选段试写')))),
            h('div', { style: { flex: '0 1 100px' } }, field('次数（1–5）', h('select', {
              className: 'nw-select', value: String(form.attempts), disabled: loading || Boolean(busyKey),
              onChange: event => { setForm(prev => ({ ...prev, attempts: Number(event.target.value) })); setPreview(null) },
            }, [1, 2, 3, 4, 5].map(value => h('option', { key: value, value: String(value) }, `${value} 次`))))),
            h('div', { style: { flex: '1 1 170px' } }, field('目标章（被保留，不进入题面）', h('select', {
              className: 'nw-select', value: form.targetChapterId, disabled: loading || Boolean(busyKey),
              onChange: event => changeTargetChapter(event.target.value),
            }, targetOptions.length ? targetOptions.map(item => h('option', { key: item.id, value: item.id }, practiceChapterLabel(item))) : h('option', { value: '' }, '暂无章节')))),
            h('div', { style: { flex: '1 1 170px' } }, field('截止章（默认目标章前一章）', h('select', {
              className: 'nw-select', value: form.cutoffChapterId, disabled: loading || Boolean(busyKey) || cutoffOptions.length === 0,
              onChange: event => changeCutoffChapter(event.target.value),
            }, cutoffOptions.length ? cutoffOptions.map(item => h('option', { key: item.id, value: item.id }, practiceChapterLabel(item))) : h('option', { value: '' }, '目标章之前没有章节')))),
            h('div', { style: { flex: '1 1 160px' } }, field('范围起点（可选，默认第一章）', h('select', {
              className: 'nw-select', value: form.scopeStartChapterId, disabled: loading || Boolean(busyKey) || scopeOptions.length === 0,
              onChange: event => { setForm(prev => ({ ...prev, scopeStartChapterId: event.target.value })); setPreview(null) },
            }, h('option', { value: '' }, '默认第一章'), scopeOptions.map(item => h('option', { key: item.id, value: item.id }, practiceChapterLabel(item)))))),
          ),
          h('div', { className: 'nw-row' },
            form.mode === 'write' ? h('div', { style: { flex: '0 1 130px' } }, field('试写字数（可空）', h('input', {
              className: 'nw-input', type: 'number', min: 1, step: 1, value: form.targetChars, disabled: loading || Boolean(busyKey),
              placeholder: '默认自动决定', onChange: event => { setForm(prev => ({ ...prev, targetChars: event.target.value })); setPreview(null) },
            }))) : null,
            form.suggestionDimension ? h('span', { className: 'nw-tag' }, `带入建议维度：${form.suggestionDimension}`) : null),
          field('题目（可点击上方建议带入，或自己写）', h('textarea', {
            className: 'nw-textarea', rows: 3, value: form.question, disabled: loading || Boolean(busyKey), maxLength: 800,
            placeholder: '例如：在这个截止点之后，主角会先做什么选择？为什么？',
            onChange: event => { const value = event.target.value; setForm(prev => ({ ...prev, question: value, suggestionId: '', suggestionDimension: '' })); setPreview(null); setPreviewError('') },
          })),
          field('补充要求（可空，仅作者主动写入才进入题面）', h('textarea', {
            className: 'nw-textarea', rows: 2, value: form.instruction, disabled: loading || Boolean(busyKey),
            placeholder: '例如：只回答人物下一步行动与理由，不写旁白。',
            onChange: event => { setForm(prev => ({ ...prev, instruction: event.target.value })); setPreview(null) },
          })),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: loading || previewBusy || Boolean(busyKey) || !workId, onClick: runPreview }, previewBusy ? '正在预览…' : '预览题面（不调用模型）'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: loading || Boolean(busyKey) || !workId, onClick: savePlan }, busyKey === 'save' ? '正在保存…' : '保存到队列（不调用模型）'),
            h('span', { className: 'nw-muted nw-small' }, '保存不会调用模型，也不会改动正文、版本、记忆或学习库。')),
          renderPreview()),
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, `练习计划（${plans.length}）`),
            h('span', { className: 'nw-muted nw-small' }, hasRunning ? '有练习正在运行，正在更新进度。' : '仅手动开始，不自动定时。')),
          plans.length === 0
            ? h('div', { className: 'nw-muted nw-small' }, '还没有练习计划。先在上方准备题目、预览题面，再保存到队列。')
            : h('div', { className: 'nw-list' }, plans.map((plan, index) => renderPlanCard(plan, index)))))
    }

    function ApprenticeView({ call, shelfRevision, learningTarget, onTargetOpened, notice, onDismissNotice, onImport, onBackHome, onBackWork, receipt, onClearReceipt, onOpenEvidence, onNotice }) {
      const [mode, setMode] = useState('shelf')
      const [works, setWorks] = useState([])
      const [shelfLoaded, setShelfLoaded] = useState(false)
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [selected, setSelected] = useState(null)
      const [bookTab, setBookTab] = useState('analysis')
      const [receiptEdit, setReceiptEdit] = useState(false)
      const [receiptSaved, setReceiptSaved] = useState('')
      const [receiptQuestion, setReceiptQuestion] = useState('')
      const [receiptQuestionId, setReceiptQuestionId] = useState('')
      const [receiptDimension, setReceiptDimension] = useState('其他')
      const [receiptQuestions, setReceiptQuestions] = useState([])
      const [receiptQueued, setReceiptQueued] = useState(null)
      const [receiptQueueBusy, setReceiptQueueBusy] = useState(false)
      const [specialDrafts, setSpecialDrafts] = useState({})
      const [compareDraft, setCompareDraft] = useState(COMPARE_DRAFT_DEFAULT)
      useEffect(() => {
        setReceiptEdit(false); setReceiptSaved('')
        setReceiptQuestion(''); setReceiptQuestionId(''); setReceiptDimension('其他')
        setReceiptQueued(null); setReceiptQueueBusy(false)
      }, [receipt?.capturedAt])
      useEffect(() => {
        if (!receipt?.workId) { setReceiptQuestions([]); return undefined }
        let cancelled = false
        call('getLearningQuestions', { workIds: [receipt.workId] }).then(result => {
          if (!cancelled) setReceiptQuestions(Array.isArray(result?.questions) ? result.questions : [])
        }).catch(() => { if (!cancelled) setReceiptQuestions([]) })
        return () => { cancelled = true }
      }, [receipt?.workId])

      const load = async silent => {
        if (!silent) setLoading(true)
        try {
          const value = await call('getApprenticeShelf', {})
          const list = value?.works || []
          setWorks(list)
          setShelfLoaded(true)
          setSelected(prev => (prev ? list.find(item => item.id === prev.id) || prev : null))
          setError('')
        } catch (err) {
          setError(messageOf(err, '读取学习书架失败。'))
        } finally { if (!silent) setLoading(false) }
      }
      useEffect(() => { load() }, [shelfRevision])
      useEffect(() => {
        if (!learningTarget) return
        openBook(works.find(item => item.id === learningTarget.id) || learningTarget)
        onTargetOpened()
      }, [learningTarget])
      const hasRunning = works.some(item => item.analysis?.activeJob && !isTerminalJob(item.analysis.activeJob))
      useEffect(() => {
        if (mode !== 'shelf' || !hasRunning) return undefined
        const timer = setInterval(() => { load(true) }, 2500)
        return () => clearInterval(timer)
      }, [mode, hasRunning])

      const refresh = async () => {
        setBusy(true)
        try { await load(true) } finally { setBusy(false) }
      }
      const saveReceiptKnowledge = async payload => {
        setBusy(true)
        try {
          const result = await call('saveKnowledge', payload)
          setReceiptEdit(false)
          setReceiptSaved(result?.knowledge?.id || 'saved')
          onNotice?.({ kind: 'success', text: payload.status === 'active'
            ? '选段写法已按所选状态保存。'
            : '选段写法已保存为待筛选候选；需在“学到的写法”里启用。' })
        } catch (error) {
          onNotice?.({ kind: 'error', text: messageOf(error) })
        } finally { setBusy(false) }
      }
      const openBook = (item, tab) => { setSelected(item); setBookTab(tab || 'analysis'); setMode('book') }
      const backToShelf = async () => { setSelected(null); setMode('shelf'); await refresh() }
      const specialDraftOf = id => ({ ...SPECIAL_DRAFT_DEFAULT, ...(specialDrafts[id] || {}) })
      const updateSpecialDraft = (id, patch) => setSpecialDrafts(prev => ({ ...prev, [id]: { ...SPECIAL_DRAFT_DEFAULT, ...(prev[id] || {}), ...patch } }))
      const updateCompareDraft = patch => setCompareDraft(prev => ({ ...COMPARE_DRAFT_DEFAULT, ...prev, ...patch }))
      const queueReceiptSpecial = async () => {
        if (!receipt) return
        const question = String(receiptQuestion || '').trim()
        if (!question) { onNotice?.({ kind: 'error', text: '请先填写或选择学习问题，再加入专项待学。' }); return }
        if (!receipt.chapterId) { onNotice?.({ kind: 'error', text: '这条选段缺少章节信息，无法加入专项待学。' }); return }
        setReceiptQueueBusy(true)
        try {
          const dirty = Boolean(receipt.dirty)
          let source = ''
          let versionId
          if (dirty) { source = 'draft'; versionId = null }
          else if (receipt.source === 'original' || receipt.versionId === 'original') { source = 'original'; versionId = 'original' }
          else if (receipt.versionId) { source = 'version'; versionId = receipt.versionId }
          else { source = 'draft'; versionId = null }
          const payload = {
            workId: receipt.workId, chapterId: receipt.chapterId, question, dimension: receiptDimension || '其他',
            source, versionId,
            ...(dirty ? { dirty: true } : {}),
            ...(receipt.versionLabel ? { versionLabel: receipt.versionLabel } : {}),
            ...(receipt.selectionText ? { selectionText: receipt.selectionText } : {}),
            ...(Number.isInteger(receipt.locatorStart) ? { locatorStart: receipt.locatorStart } : {}),
            ...(Number.isInteger(receipt.locatorEnd) ? { locatorEnd: receipt.locatorEnd } : {}),
            ...(Number.isInteger(receipt.locatorStart) && Number.isInteger(receipt.locatorEnd)
              ? { locator: { anchor: receipt.locatorStart, head: receipt.locatorEnd } }
              : {}),
          }
          const result = await call('queueSpecialLearning', payload)
          setReceiptQueued({ targetId: result?.target?.id || '', workId: receipt.workId, chapterId: receipt.chapterId })
          onNotice?.({ kind: 'success', text: '已加入待学，可在该书的“专项学习”面板查看并决定是否开始。' })
        } catch (error) {
          onNotice?.({ kind: 'error', text: messageOf(error, '加入专项待学失败。') })
        } finally { setReceiptQueueBusy(false) }
      }
      const goReceiptSpecial = () => {
        if (!receipt?.workId) return
        const item = works.find(work => work.id === receipt.workId) || { id: receipt.workId, title: receipt.workTitle || receipt.workId, analysis: null }
        openBook(item, 'special')
      }

      const tabs = (label, active, select, items) => h('div', {
        className: 'nw-dock-tabs nw-studio-tabs', role: 'tablist', 'aria-label': label,
      }, items.map(([id, title]) => h('button', {
        key: id, type: 'button', role: 'tab', 'aria-selected': active === id,
        className: 'nw-dock-tab', onClick: () => select(id),
      }, title)))

      const renderReceipt = () => {
        if (!receipt) return null
        const sourceLabel = receipt.dirty ? '未保存草稿（以下文字尚未保存，不代表正式稿）' : '已保存内容'
        const questionOptions = receiptQuestions.map((item, index) => {
          const count = Number.isFinite(Number(item.evidenceCount)) ? Number(item.evidenceCount) : (Array.isArray(item.evidence) ? item.evidence.length : 0)
          return h('option', { key: item.id || index, value: item.id || '' }, `${item.question || '（无问题）'} · ${item.dimension || '其他'} · 证据 ${count} 条${item.sufficient === false ? ' · 证据不足，仅供自拟参考' : ''}`)
        })
        const queueCard = h('div', { className: 'nw-section-block nw-stack-sm', style: { marginTop: 8 } },
          h('div', { className: 'nw-section-title' }, '加入专项待学（只排队，不调用模型）'),
          h('div', { className: 'nw-muted nw-small' }, receipt.dirty
            ? '未保存草稿选段：只记录草稿文字与选段定位，不保存或改写稿件版本。'
            : '已保存版本选段：只记录待学目标，开始前不会调用模型。'),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 240px' } }, field('学习问题（可自拟，或选已有反馈问题带入）', h('input', {
              className: 'nw-input', value: receiptQuestion, maxLength: 300, placeholder: '例如：这一章的对白如何把潜台词藏住？',
              onChange: event => setReceiptQuestion(event.target.value),
            }))),
            h('div', { style: { flex: '0 1 110px' } }, field('维度', h('select', {
              className: 'nw-select', value: receiptDimension,
              onChange: event => setReceiptDimension(event.target.value),
            }, KB_DIMENSIONS.map(item => h('option', { key: item, value: item }, item)))))),
          h('div', { style: { flex: '1 1 260px' } }, field('从建议问题带入（可选）', h('select', {
            className: 'nw-select', value: receiptQuestionId,
            onChange: event => {
              const id = event.target.value
              setReceiptQuestionId(id)
              const picked = receiptQuestions.find(item => item.id === id)
              if (picked) { setReceiptQuestion(picked.question || ''); if (picked.dimension) setReceiptDimension(picked.dimension) }
            },
          }, h('option', { value: '' }, receiptQuestions.length ? '自拟 / 不使用建议' : '暂无建议问题，可直接自拟'), questionOptions))),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy || receiptQueueBusy, onClick: queueReceiptSpecial }, receiptQueueBusy ? '正在加入待学…' : '加入专项待学（不调用模型）'),
            receiptQueued ? h('span', { className: 'nw-tag nw-tag-accent' }, '待学已加入') : null,
            receiptQueued ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: goReceiptSpecial }, `去《${receipt.workTitle || receipt.workId}》的“专项学习”查看/开始`) : null,
            h('span', { className: 'nw-muted nw-small' }, '只写入待学队列，是否开始由你决定。')))
        return h('section', { className: 'nw-card', 'aria-label': '学徒收到的选段' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '学徒收到的选段（尚未开始学习）'),
            h('div', { className: 'nw-row' },
              receipt.dirty ? h('span', { className: 'nw-tag nw-tag-error' }, '未保存草稿') : h('span', { className: 'nw-tag' }, '已保存内容'),
              onClearReceipt ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', disabled: busy, onClick: onClearReceipt }, '清除这条选段') : null)),
            h('div', { className: 'nw-muted nw-small' }, `作品：《${receipt.workTitle || '未命名'}》 · 章节：${receipt.chapterTitle || (receipt.chapterId ? NW_CHAPTER_PENDING_TEXT : '未选择')} · 版本：${receipt.versionLabel}`),
          h('div', { className: 'nw-muted nw-small' }, `来源：${sourceLabel}${receipt.dirty ? '；不会保存或覆盖草稿。' : '。'}`),
          receipt.dirty ? h('div', { className: 'nw-alert nw-alert-warn' }, '未保存草稿：不会保存或改写稿件版本，加入待学也只记录草稿选段与定位。') : null,
          h('pre', { className: 'nw-pre nw-prebox', 'aria-label': '学徒收到的选段原文' }, receipt.selectionText || '（没有选中文字）'),
          h('div', { className: 'nw-muted nw-small' }, '保存为待筛选写法只写入学徒库，不调用模型，也不自动开始学习。'),
          h('div', { className: 'nw-row' },
            receiptSaved
              ? h('span', { className: 'nw-tag nw-tag-accent' }, '已保存为待筛选写法')
              : h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => setReceiptEdit(value => !value) }, receiptEdit ? '收起写法表单' : '存为待筛选写法（候选）'),
            receiptSaved && mode !== 'knowledge' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { setSelected(null); setMode('knowledge') } }, '去“学到的写法”审阅') : null,
            onBackWork ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: onBackWork }, '回写作查看原段') : null),
          receiptEdit ? h('div', { style: { marginTop: 8 } },
            h(KnowledgeEditor, {
              key: `receipt-${receipt.capturedAt}`, isNew: true, busy, workId: receipt.workId, workTitle: receipt.workTitle,
              initial: {
                name: '', dimension: '其他', scope: 'work', status: 'candidate',
                workId: receipt.workId, workTitle: receipt.workTitle,
                practice: '', whenToUse: '', effect: '', exceptions: '',
                authorNote: receipt.dirty ? '来自未保存草稿选段；使用前请先核对实际定稿。' : `来自 ${receipt.versionLabel}`,
                source: { workId: receipt.workId, workTitle: receipt.workTitle, chapterId: receipt.chapterId, chapterTitle: receipt.chapterTitle, segmentId: '', quote: receipt.selectionText || '' },
              },
              onCancel: () => setReceiptEdit(false),
              onSave: saveReceiptKnowledge,
            })) : null,
          queueCard)
      }

      const renderShelf = () => {
        if (loading) return h('div', { className: 'nw-muted', role: 'status' }, '正在读取学习书架…')
        if (!shelfLoaded) return null
        if (works.length === 0) {
          return h('div', { className: 'nw-empty-home' },
            h('div', { className: 'nw-empty-icon' }, h(ApprenticeIcon, { size: 34 })),
            h('div', { className: 'nw-card-title' }, '还没有可学习的作品'),
            h('div', { className: 'nw-muted' }, '点击上方“导入小说”，或把 TXT / Markdown 文件拖到这里。'))
        }
        return h('section', { 'aria-label': '学习书架' },
          h('div', { className: 'nw-shelf-head' },
            h('div', { className: 'nw-section-title' }, `学习书架 · ${works.length} 部`),
            h('span', { className: 'nw-muted nw-small' }, '进入分析后可启动学习、查看笔记或做专项学习')),
          h('div', { className: 'nw-shelf' }, works.map(item => {
            const analysis = item.analysis || {}
            const status = analysisStatusOf(item)
            const summary = analysis.summary
            const total = Number(analysis.totalChapters) || 0
            const done = Number(analysis.analyzedChapters) || 0
            const pct = total > 0 ? Math.min(100, Math.round(done / total * 100)) : 0
            return h('div', { key: item.id, className: 'nw-shelf-card nw-shelf-card-static' },
              h('div', { className: 'nw-shelf-top' },
                h('div', { className: 'nw-shelf-mark' }, String(item.title || '书').trim().slice(0, 1) || '书'),
                h('span', { className: 'nw-tag' }, kindText(item.kind))),
              h('div', { className: 'nw-shelf-title' }, item.title),
              h('div', { className: 'nw-shelf-meta' }, `${item.author || '未填作者'} · ${item.chapterCount || 0} 章`),
              h('div', { className: 'nw-row' },
                item.purpose ? h('span', { className: 'nw-tag' }, purposeText(item.purpose)) : null,
                h('span', { className: `nw-tag ${status.tone ? `nw-tag-${status.tone}` : ''}` }, status.label),
                !analysis.error ? h('span', { className: 'nw-tag' }, summary?.exists ? (summary.stale ? '档案待更新' : '已有档案') : '暂无档案') : null),
              total > 0 ? h('div', {
                className: 'nw-progress', role: 'progressbar', 'aria-label': `${item.title} 的分析进度`,
                'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct,
              }, h('div', { className: 'nw-progress-fill', style: { width: `${pct}%` } })) : null,
              h('div', { className: 'nw-muted nw-small' }, status.detail),
              h('div', { className: 'nw-shelf-foot' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => openBook(item, 'analysis') }, '进入分析'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openBook(item, 'knowledge') }, '学到的写法')))
          })))
      }

      const renderBook = () => {
        if (!selected) return null
        const status = bookTab === 'analysis' ? null : analysisStatusOf(selected)
        return h('div', { className: 'nw-stack' },
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: backToShelf }, '← 学习书架'),
            h('span', { className: 'nw-section-title' }, selected.title),
            status && h('span', { className: `nw-tag ${status.tone ? `nw-tag-${status.tone}` : ''}` }, status.label),
            h('span', { className: 'nw-spacer' }),
            status && h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: refresh }, '刷新状态')),
          status && h('div', { className: 'nw-muted nw-small' }, status.detail),
          tabs('这本书的学徒功能', bookTab, setBookTab, [
            ['analysis', '学习笔记'], ['knowledge', '学到的写法'], ['special', '专项学习'],
          ]),
          bookTab === 'analysis'
            ? h(AnalysisPanel, { key: `analysis-${selected.id}`, call, workId: selected.id, onOpenEvidence })
            : bookTab === 'knowledge'
              ? h(KnowledgePanel, { key: `knowledge-${selected.id}`, call, workId: selected.id, workTitle: selected.title, onOpenEvidence })
              : h(SpecialLearningPanel, {
                key: `special-${selected.id}`, call, workId: selected.id, workTitle: selected.title, onOpenEvidence,
                draft: specialDraftOf(selected.id), onDraftChange: patch => updateSpecialDraft(selected.id, patch),
              }))
      }

      return h('div', { className: 'nw-home-inner' },
          h(Notice, { notice, onDismiss: onDismissNotice }),
          h('div', { className: 'nw-home-heading' },
            h('div', null,
              h('h1', { className: 'nw-home-title' }, '学徒'),
              h('div', { className: 'nw-home-sub' }, mode === 'book'
                ? '在“学习笔记”启动分析，在“学到的写法”审阅和启用写法。'
                : mode === 'compare'
                  ? '按同一问题并排比较多本书的已有档案与专项学习。'
                  : mode === 'practice'
                    ? '离线准备、仅手动开始的自愿练习；隔离只覆盖插件提供的上下文。'
                  : '导入小说后手动启动分析。写作时按需参考已启用的写法，不会自动写入创作资料。')),
            h('div', { className: 'nw-home-actions' },
              mode !== 'book' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || loading, onClick: refresh }, '刷新状态') : null,
              onBackWork ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: onBackWork }, '返回写作') : null,
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: onImport }, '导入小说'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: onBackHome }, '作品书架'))),
          error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
          renderReceipt(),
          mode !== 'book' ? tabs('学徒功能', mode, setMode, [
            ['shelf', '学习书架'], ['compare', '多书对比'], ['knowledge', '学到的写法'], ['practice', '自愿练习'],
          ]) : null,
          mode === 'book' ? renderBook() : mode === 'knowledge'
            ? h(KnowledgePanel, { key: 'knowledge-general', call, workId: '', workTitle: '', onOpenEvidence })
            : mode === 'practice'
              ? h(PracticePanel, { key: 'practice', call, works })
              : mode === 'compare'
                ? h(ComparePanel, {
                  call, works, loadingWorks: loading && !shelfLoaded,
                  draft: compareDraft, onDraftChange: updateCompareDraft, onOpenEvidence,
                })
                : renderShelf())
    }
