
    function isFeedbackKnowledge(item) {
      return Boolean(item && (item.origin === 'apprentice-feedback' || item.feedbackId || (Array.isArray(item.feedbackIds) && item.feedbackIds.length > 0) || (Array.isArray(item.evidenceLinks) && item.evidenceLinks.length > 0)))
    }

    function feedbackConditionWarning(item) {
      if (typeof item?.conditionWarning === 'string' && item.conditionWarning.trim()) return item.conditionWarning.trim()
      if (item?.conditionWarning && typeof item.conditionWarning === 'object') {
        const text = item.conditionWarning.message || item.conditionWarning.reason || item.conditionWarning.note || ''
        if (text) return String(text)
      }
      return item?.needsNarrowing ? '收到反例反馈：当前适用条件可能不够具体，建议收窄适用场景或补充例外。' : ''
    }

    function FeedbackKnowledgeCards({ call, workId, items, entries, chapters = [], setNotice, onReload, loading = false }) {
      const [editId, setEditId] = useState('')
      const [editDraft, setEditDraft] = useState(null)
      const [linkDrafts, setLinkDrafts] = useState({})
      const [busyKey, setBusyKey] = useState('')
      const entryById = useMemo(() => Object.fromEntries((entries || []).map(entry => [entry.id, entry])), [entries])
      const chapterIndex = nwBuildChapterIndex(chapters || [], { fullDirectory: true })
      const chapterName = (chapterId, recordedTitle = '') => nwChapterDisplayName(chapterId || '', chapterIndex, { recordedTitle })
      const cards = (items || []).filter(isFeedbackKnowledge)
      const acceptedEntries = (entries || []).filter(entry => entry.decision === 'accepted')

      const startEdit = item => {
        setEditId(item.id)
        setEditDraft({
          name: item.name || '', practice: item.practice || '', whenToUse: item.whenToUse || '',
          exceptions: item.exceptions || '', genres: genresToInput(item.genres), status: item.status || 'candidate',
        })
      }
      const saveEdit = async item => {
        if (!editDraft) return
        setBusyKey(`edit:${item.id}`)
        try {
          await call('saveKnowledge', {
            id: item.id, name: editDraft.name, practice: editDraft.practice,
            whenToUse: editDraft.whenToUse, exceptions: editDraft.exceptions,
            genres: editDraft.genres, status: editDraft.status,
          })
          setEditId(''); setEditDraft(null)
          setNotice('success', '已修订经验卡的条件与状态；原始反馈和证据关联保留。')
          await onReload()
        } catch (error) { setNotice('error', `保存条件修订失败：${messageOf(error)}`) }
        finally { setBusyKey('') }
      }
      const toggleStatus = async item => {
        const action = item.status === 'active' ? 'disable' : 'enable'
        setBusyKey(`status:${item.id}`)
        try {
          await call('manageKnowledge', { id: item.id, action })
          setNotice('success', action === 'disable' ? '已停用这条写法；后续写作不再选用，原反馈与证据保留。' : '已启用这条写法；后续会按场景、条件与本次排除规则筛选。')
          await onReload()
        } catch (error) { setNotice('error', `更新写法状态失败：${messageOf(error)}`) }
        finally { setBusyKey('') }
      }
      const linkEvidence = async item => {
        const draft = linkDrafts[item.id] || { feedbackId: '', relation: 'support' }
        if (!draft.feedbackId) { setNotice('error', '请先选择另一条已接受反馈，再关联为支持或反例。'); return }
        setBusyKey(`link:${item.id}`)
        try {
          await call('linkKnowledgeEvidence', { workId, knowledgeId: item.id, feedbackId: draft.feedbackId, relation: draft.relation === 'counter' ? 'counter' : 'support' })
          setLinkDrafts(prev => ({ ...prev, [item.id]: { feedbackId: '', relation: 'support' } }))
          setNotice('success', draft.relation === 'counter' ? '已关联为反例；请按“需要收窄条件”的提示修订适用范围。' : '已关联为支持证据；原反馈记录保留。')
          await onReload()
        } catch (error) { setNotice('error', `关联反馈证据失败：${messageOf(error)}`) }
        finally { setBusyKey('') }
      }
      const unlinkEvidence = async (item, feedbackId) => {
        if (!window.confirm(`仅撤回反馈 ${feedbackId} 与这条写法的证据关联？原始反馈记录和其他证据都会保留。`)) return
        setBusyKey(`unlink:${item.id}:${feedbackId}`)
        try {
          const result = await call('unlinkKnowledgeEvidence', { workId, knowledgeId: item.id, feedbackId })
          const disabledNow = result?.disabled === true || result?.knowledge?.status === 'disabled'
          setNotice(disabledNow ? 'warn' : 'success', `已仅撤回这条证据关联，原始反馈与其他证据保留。${disabledNow ? '这条写法已没有剩余证据，已标为停用。' : ''}`)
          await onReload()
        } catch (error) { setNotice('error', `撤回证据关联失败：${messageOf(error)}`) }
        finally { setBusyKey('') }
      }

      if (loading) return h('div', { className: 'nw-section-block' }, h('div', { className: 'nw-muted nw-small' }, '正在读取由反馈形成的经验卡…'))
      if (cards.length === 0) return h('div', { className: 'nw-section-block' }, h('div', { className: 'nw-section-title' }, '由反馈形成的经验卡（0）'), h('div', { className: 'nw-muted nw-small' }, '还没有经验卡；作者已接受的反馈可在“记住这种写法”中提炼，默认保存为待筛选。'))
      return h('div', { className: 'nw-section-block' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-section-title' }, `由反馈形成的经验卡（${cards.length}）`),
          h('span', { className: 'nw-muted nw-small' }, '保留原反馈与出处；证据可单独撤回，没有证据时保持停用。')),
        h('div', { className: 'nw-list' }, cards.map(item => {
          const links = Array.isArray(item.evidenceLinks) ? item.evidenceLinks : []
          const linkedIds = new Set(links.map(link => link.feedbackId))
          const fallbackIds = Array.from(new Set([...(Array.isArray(item.feedbackIds) ? item.feedbackIds : []), item.feedbackId].filter(Boolean))).filter(id => !linkedIds.has(id))
          const linkedComments = links.map(link => entryById[link.feedbackId]?.comment).filter(Boolean)
          const reasons = Array.from(new Set([item.authorNote, ...linkedComments].filter(Boolean)))
          const warning = feedbackConditionWarning(item)
          const candidates = acceptedEntries.filter(entry => !linkedIds.has(entry.id) && entry.id !== item.feedbackId)
          const linkDraft = linkDrafts[item.id] || { feedbackId: '', relation: 'support' }
          const source = item.source || {}
          const sourceParts = [
            source.workTitle || source.workId || '', source.chapterTitle || (source.chapterId ? NW_CHAPTER_PENDING_TEXT : ''),
            source.segmentId || '', source.quote ? `「${source.quote}」` : (source.note || ''),
          ].filter(Boolean)
          return h('div', { key: item.id, className: 'nw-item' },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-item-title', style: { wordBreak: 'break-word' } }, item.name || item.id),
              h('div', { className: 'nw-row' },
                h('span', { className: 'nw-tag' }, item.scope === 'general' ? '跨书通用' : '本书专属'),
                h('span', { className: 'nw-tag' }, item.dimension || '其他'),
                h('span', { className: `nw-tag ${item.status === 'active' ? 'nw-tag-accent' : item.status === 'disabled' ? 'nw-tag-error' : ''}` }, item.status === 'active' ? '启用' : item.status === 'candidate' ? '待筛选（未启用）' : '已停用'),
                h('span', { className: 'nw-tag' }, originText(item.origin)))),
            h('div', { className: 'nw-muted nw-small' }, `题材范围：${genresText(item.genres)} · 证据 ${links.length} 条${item.feedbackId ? ` · 原始反馈 ${item.feedbackId}` : ''}`),
            warning ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, `需要收窄条件：${warning}`) : null,
            h('div', { className: 'nw-knowledge-text' }, h('span', { className: 'nw-muted' }, '作者理由：'), reasons.length ? reasons.join('；') : '（未填写理由）'),
            item.practice ? h('div', { className: 'nw-knowledge-text' }, h('span', { className: 'nw-muted' }, '可复用做法：'), item.practice) : null,
            item.whenToUse ? h('div', { className: 'nw-knowledge-text' }, h('span', { className: 'nw-muted' }, '适用场景：'), item.whenToUse) : null,
            item.exceptions ? h('div', { className: 'nw-knowledge-text' }, h('span', { className: 'nw-muted' }, '例外 / 反例：'), item.exceptions) : null,
            sourceParts.length ? h('div', { className: 'nw-muted nw-small' }, `来源：${sourceParts.join(' · ')}`) : null,
            links.length > 0 ? h('div', { className: 'nw-list' },
              links.map(link => {
                const entry = entryById[link.feedbackId]
                const relation = link.relation === 'counter' ? '反例' : '支持'
                return h('div', { key: `${link.feedbackId}:${link.relation}`, className: 'nw-note nw-small', style: { padding: '4px 8px' } },
                  h('div', { className: 'nw-row-between' },
                    h('div', null,
                      h('span', { className: `nw-tag ${link.relation === 'counter' ? 'nw-tag-error' : ''}` }, relation),
                      ' ', h('span', { className: 'nw-muted' }, `反馈 ${link.feedbackId}${entry ? ` · ${FEEDBACK_DECISION_TEXT[entry.decision] || entry.decision} · ${FEEDBACK_SOURCE_TEXT[entry.source] || (entry.source === 'explicit' ? '明确意见' : entry.source || '作者反馈')}` : '（不在当前列表）'}`)),
                    h('button', {
                      type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger',
                      disabled: busyKey === `unlink:${item.id}:${link.feedbackId}`,
                      onClick: () => unlinkEvidence(item, link.feedbackId),
                    }, busyKey === `unlink:${item.id}:${link.feedbackId}` ? '撤回中…' : '撤回此证据')),
                  entry?.comment ? h('div', null, `作者理由：${entry.comment}`) : null,
                  entry?.context?.chapterGoal ? h('div', { className: 'nw-muted' }, `场景/目标：${entry.context.chapterGoal}`) : null,
                  entry?.evidence?.length ? h('details', null,
                    h('summary', { style: { cursor: 'pointer' } }, `查看原始改前改后（${entry.evidence.length} 段，原记录保留）`),
                    entry.evidence.slice(0, 4).map((pair, index) => h('div', { key: index, className: 'nw-small', style: { whiteSpace: 'pre-wrap', padding: '3px 6px', borderLeft: '3px solid var(--nw-line)' } },
                      `改前：${pair.before || '（无）'}\n改后：${pair.after || '（删除）'}`))) : null)
              })) : h('div', { className: 'nw-alert nw-alert-warn' }, item.status === 'active'
                ? '当前没有反馈证据支撑，却仍为启用状态；建议核对后停用，避免无证据写法进入写作参考。'
                : '当前没有反馈证据支撑；没有证据时保持停用，不进入写作参考。'),
            fallbackIds.length ? h('div', { className: 'nw-muted nw-small' }, `原始来源反馈（未列为可撤回证据）：${fallbackIds.join('、')}`) : null,
            h('div', { className: 'nw-row' },
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small',
                disabled: Boolean(busyKey) || (item.status !== 'active' && links.length === 0),
                title: links.length === 0 && item.status !== 'active' ? '没有反馈证据支撑时保持停用；先关联支持或反例证据。' : '',
                onClick: () => toggleStatus(item),
              }, item.status === 'active' ? '停用' : links.length === 0 ? '无证据（保持停用）' : item.status === 'candidate' ? '启用' : '重新启用'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busyKey), onClick: () => editId === item.id ? setEditId('') : startEdit(item) }, editId === item.id ? '收起条件修订' : '修订条件')),
            editId === item.id && editDraft ? h('div', { className: 'nw-section-block nw-stack-sm' },
              h('div', { className: 'nw-muted nw-small' }, '修订只更新这条经验卡；原反馈记录和已有证据关联保留。'),
              field('名称', h('input', { className: 'nw-input', value: editDraft.name, disabled: busyKey === `edit:${item.id}`, onChange: e => setEditDraft(prev => ({ ...prev, name: e.target.value })) })),
              field('可复用做法', h('textarea', { className: 'nw-textarea', rows: 2, value: editDraft.practice, disabled: busyKey === `edit:${item.id}`, onChange: e => setEditDraft(prev => ({ ...prev, practice: e.target.value })) })),
              field('适用场景', h('textarea', { className: 'nw-textarea', rows: 2, value: editDraft.whenToUse, disabled: busyKey === `edit:${item.id}`, onChange: e => setEditDraft(prev => ({ ...prev, whenToUse: e.target.value })) })),
              field('例外 / 反例', h('textarea', { className: 'nw-textarea', rows: 2, value: editDraft.exceptions, disabled: busyKey === `edit:${item.id}`, onChange: e => setEditDraft(prev => ({ ...prev, exceptions: e.target.value })) })),
              h('div', { className: 'nw-row' },
                h('div', { style: { flex: '1 1 150px' } }, field('题材范围（逗号或顿号分隔）', h('input', { className: 'nw-input', value: editDraft.genres, disabled: busyKey === `edit:${item.id}`, onChange: e => setEditDraft(prev => ({ ...prev, genres: e.target.value })) }))),
                h('div', { style: { flex: '0 1 150px' } }, field('状态', h('select', { className: 'nw-select', value: editDraft.status, disabled: busyKey === `edit:${item.id}`, onChange: e => setEditDraft(prev => ({ ...prev, status: e.target.value })) },
                  h('option', { value: 'candidate' }, '待筛选（不参与写作）'), h('option', { value: 'active' }, '启用'), h('option', { value: 'disabled' }, '停用'))))),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busyKey === `edit:${item.id}`, onClick: () => saveEdit(item) }, busyKey === `edit:${item.id}` ? '保存中…' : '保存条件修订'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busyKey === `edit:${item.id}`, onClick: () => { setEditId(''); setEditDraft(null) } }, '取消'))) : null,
            h('div', { className: 'nw-section-block nw-stack-sm' },
              h('div', { className: 'nw-section-title' }, '关联另一条已接受反馈作为证据'),
              candidates.length === 0 && !linkDraft.feedbackId
                ? h('div', { className: 'nw-muted nw-small' }, '没有其他已接受反馈可关联；先在上方接受一条反馈后再来关联。')
                : h('div', { className: 'nw-row' },
                  h('select', { className: 'nw-select', style: { flex: '1 1 180px' }, value: linkDraft.feedbackId, disabled: Boolean(busyKey), onChange: e => setLinkDrafts(prev => ({ ...prev, [item.id]: { ...linkDraft, feedbackId: e.target.value } })) },
                    h('option', { value: '' }, '选择另一条已接受反馈…'),
                    candidates.map(entry => h('option', { key: entry.id, value: entry.id }, `${entry.chapterId ? chapterName(entry.chapterId, entry.context?.chapterTitle || '') : '作品级'} · ${FEEDBACK_CLASS_TEXT[entry.classification] || '未分类'}${entry.comment ? ` · ${String(entry.comment).slice(0, 30)}` : ''}`))),
                  h('select', { className: 'nw-select', style: { flex: '0 1 100px' }, value: linkDraft.relation, disabled: Boolean(busyKey), onChange: e => setLinkDrafts(prev => ({ ...prev, [item.id]: { ...linkDraft, relation: e.target.value } })) },
                    h('option', { value: 'support' }, '支持'), h('option', { value: 'counter' }, '反例')),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busyKey) || !linkDraft.feedbackId, onClick: () => linkEvidence(item) }, busyKey === `link:${item.id}` ? '关联中…' : '关联证据'))))
        })))
    }

    function FeedbackPanel({ call, workId, chapters, chapterId, setNotice }) {
      const [data, setData] = useState(null)
      const [knowledgeItems, setKnowledgeItems] = useState([])
      const [knowledgeLoading, setKnowledgeLoading] = useState(false)
      const [filter, setFilter] = useState(chapterId || 'all')
      const [comment, setComment] = useState('')
      const [classification, setClassification] = useState('unclassified')
      const [rating, setRating] = useState('')
      const [busy, setBusy] = useState(false)
      const [deriveId, setDeriveId] = useState('')
      const [deriveForm, setDeriveForm] = useState({ scope: 'work', status: 'candidate', name: '', practice: '', whenToUse: '', exceptions: '', genres: '', dimension: '其他' })
      const [sampleForm, setSampleForm] = useState(() => ({
        chapterScope: 'all', chapterId: chapterId || '',
        fromChapterId: chapters?.[0]?.id || '', toChapterId: chapterId || chapters?.[(chapters || []).length - 1]?.id || '',
        decision: 'all', actor: 'all',
      }))
      const [samplePreview, setSamplePreview] = useState(null)
      const [sampleExport, setSampleExport] = useState(null)
      const [sampleBusy, setSampleBusy] = useState('')
      const [sampleError, setSampleError] = useState('')
      const load = async () => {
        setKnowledgeLoading(true)
        try {
          const [feedbackData, knowledgeData] = await Promise.all([
            call('listFeedback', { workId, limit: 200 }),
            call('listKnowledge', { workId, includeDisabled: true, limit: 100 }).catch(() => null),
          ])
          setData(feedbackData)
          if (knowledgeData) setKnowledgeItems(Array.isArray(knowledgeData.items) ? knowledgeData.items : [])
        } catch (error) { setNotice('error', messageOf(error)) }
        finally { setKnowledgeLoading(false) }
      }
      useEffect(() => { load() }, [workId])
      useEffect(() => { setFilter(chapterId || 'all') }, [chapterId])
      useEffect(() => {
        setSampleForm(prev => ({
          ...prev,
          chapterId: prev.chapterId || chapterId || '',
          toChapterId: prev.toChapterId || chapterId || chapters?.[(chapters || []).length - 1]?.id || '',
        }))
      }, [chapterId])
      useEffect(() => { setSamplePreview(null); setSampleExport(null); setSampleError('') }, [workId])
      const updateSampleForm = patch => {
        setSampleForm(prev => ({ ...prev, ...patch }))
        setSamplePreview(null); setSampleExport(null); setSampleError('')
      }
      const buildSampleFilters = () => {
        const scope = sampleForm.chapterScope || 'all'
        const filters = { chapterScope: scope, decision: sampleForm.decision || 'all', actor: sampleForm.actor || 'all' }
        if (scope === 'chapter') filters.chapterId = sampleForm.chapterId || chapterId || ''
        else if (scope === 'range') {
          filters.fromChapterId = sampleForm.fromChapterId || ''
          filters.toChapterId = sampleForm.toChapterId || ''
        }
        return filters
      }
      const validateSampleFilters = filters => {
        if (filters.chapterScope === 'chapter' && !filters.chapterId) return '请选择要导出的章节。'
        if (filters.chapterScope === 'range') {
          if (!filters.fromChapterId || !filters.toChapterId) return '请选择章节区间的起始章和结束章。'
          const ids = (chapters || []).map(item => item.id)
          const fromIndex = ids.indexOf(filters.fromChapterId)
          const toIndex = ids.indexOf(filters.toChapterId)
          if (fromIndex >= 0 && toIndex >= 0 && fromIndex > toIndex) return '章节区间的起始章不能晚于结束章。'
        }
        return ''
      }
      const previewSampleSet = async () => {
        const filters = buildSampleFilters()
        const invalid = validateSampleFilters(filters)
        if (invalid) { setSampleError(invalid); return }
        setSampleBusy('preview'); setSampleError(''); setSampleExport(null)
        try {
          const res = await call('previewSamples', { workId, ...filters })
          setSamplePreview(res?.preview || res || {})
        } catch (error) {
          setSampleError(errorGuide('预览创作样本', error, '没有导出任何文件，反馈记录没有改动', '请检查筛选范围后重试'))
        } finally { setSampleBusy('') }
      }
      const exportSampleSet = async () => {
        const filters = buildSampleFilters()
        const invalid = validateSampleFilters(filters)
        if (invalid) { setSampleError(invalid); return }
        setSampleBusy('export'); setSampleError('')
        try {
          const res = await call('exportSamples', { workId, ...filters })
          const exported = res?.export || res || {}
          setSampleExport(exported)
          setNotice('success', `已导出创作样本 ${exported.count ?? 0} 条到 ${exported.relative || exported.file || '本地导出文件'}${exported.missingCount ? `；有 ${exported.missingCount} 个缺失项按未知保留` : ''}。`)
        } catch (error) {
          setSampleError(errorGuide('导出创作样本', error, '没有生成导出文件，反馈记录没有改动', '请检查筛选范围或稍后重试'))
        } finally { setSampleBusy('') }
      }
      const record = async () => {
        if (!comment.trim()) { setNotice('error', '请先写下作者的明确意见，再记录反馈。'); return }
        setBusy(true)
        try {
          await call('recordFeedback', { workId, chapterId: filter === 'all' ? chapterId : filter, comment, classification, ...(rating ? { rating: Number(rating) } : {}), source: rating ? 'rating' : 'explicit' })
          setComment(''); setRating('')
          setNotice('success', '已记录作者反馈；它不会自动启用任何写法。')
          await load()
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const decide = async (entry, decision) => {
        try { await call('decideFeedback', { workId, feedbackId: entry.id, decision }); setNotice('info', decision === 'rejected' ? '已退回：相关内容不会作为正面示例，已由它记住的写法会停用。' : '已采用。'); await load() }
        catch (error) { setNotice('error', messageOf(error)) }
      }
      const revoke = async entry => {
        try { const res = await call('revokeKnowledge', { workId, feedbackId: entry.id }); setNotice('success', `已撤销 ${res.removedKnowledgeIds.length} 条由这条反馈记住的写法；原始反馈保留。`); await load() }
        catch (error) { setNotice('error', messageOf(error)) }
      }
      const openDerive = entry => {
        setDeriveId(entry.id)
        const e = entry
        setDeriveForm({
          scope: 'work', status: 'candidate', name: '', dimension: e.classification === 'fact-correction' ? '设定' : '其他',
          practice: e.comment ? '' : '', whenToUse: e.context?.chapterGoal || '',
          exceptions: '', genres: '', comment: e.comment || '',
        })
      }
      const submitDerive = async entry => {
        setBusy(true)
        try {
          const isFact = entry.classification === 'fact-correction'
          const payload = {
            workId, feedbackId: entry.id, scope: isFact ? 'work' : deriveForm.scope,
            status: deriveForm.status, dimension: deriveForm.dimension, genres: deriveForm.genres,
          }
          for (const key of ['name', 'practice', 'whenToUse', 'exceptions']) if (String(deriveForm[key] || '').trim()) payload[key] = deriveForm[key]
          if (String(deriveForm.comment || '').trim()) payload.authorNote = deriveForm.comment
          const res = await call('deriveKnowledge', payload)
          setDeriveId('')
          setNotice('success', `已形成${res.knowledge.scope === 'general' ? '通用' : '本书专属'}写法「${res.knowledge.name}」（${res.knowledge.status === 'active' ? '已启用，会按需进入写作参考' : '待筛选，尚未参与写作；请到“学到的写法”页审阅并启用'}）。`)
          await load()
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const allEntries = data?.entries || []
      const entries = filter === 'all' ? allEntries : allEntries.filter(entry => entry.chapterId === filter)
      const summary = data?.summary || {}
      const chapterIndex = nwBuildChapterIndex(chapters || [], { fullDirectory: true })
      const chapterName = (chapterId, recordedTitle = '') => nwChapterDisplayName(chapterId || '', chapterIndex, { recordedTitle })
      return h('div', { className: 'nw-stack' },
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, '作者反馈与学徒学习'),
          h('div', { className: 'nw-muted nw-small' }, `原始记录 ${summary.total || 0} 条：作者亲改/意见 ${summary.authorEdits || 0} · AI 改稿 ${summary.aiRevisions || 0} · 已采用 ${summary.accepted || 0} · 已退回 ${summary.rejected || 0} · 待处理 ${summary.pending || 0} · 已记住 ${summary.learned || 0}。手动保存会自动记录改前改后。`),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-muted nw-small' }, '查看范围：'),
            h('select', { className: 'nw-select', style: { flex: '1 1 140px' }, value: filter, onChange: e => setFilter(e.target.value) },
              h('option', { value: 'all' }, '全部章节'),
              (chapters || []).map(item => h('option', { key: item.id, value: item.id }, nwChapterDisplayName(item, chapterIndex))))),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 120px' } }, field('这是事实修正还是长期偏好？', h('select', { className: 'nw-select', value: classification, onChange: e => setClassification(e.target.value) },
              h('option', { value: 'unclassified' }, '未分类 / 待判断'), h('option', { value: 'fact-correction' }, '事实修正（设定、时间线、连续性）'), h('option', { value: 'preference' }, '长期偏好（口吻、节奏、写法）')))),
            h('div', { style: { flex: '0 1 100px' } }, field('评分（可空）', h('select', { className: 'nw-select', value: rating, onChange: e => setRating(e.target.value) },
              h('option', { value: '' }, '不评分'), [1, 2, 3, 4, 5].map(n => h('option', { key: n, value: String(n) }, `${n} 星`)))))),
          field('作者明确意见', h('textarea', { className: 'nw-textarea', rows: 2, value: comment, disabled: busy, onChange: e => setComment(e.target.value), placeholder: '例如：这个角色不会直接回答，他会先岔开话；这段解释太多，留白给动作。' })),
          h('div', { className: 'nw-row' }, h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !comment.trim(), onClick: record }, busy ? '正在记录…' : '记录这条反馈'))),
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, '导出带来源的创作样本（本地 JSONL，不训练、不上传）'),
          h('div', { className: 'nw-muted nw-small' }, '只导出本作品筛选后的前/后稿与来源记录；缺失项保留为未知。'),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '0 1 150px' } }, field('章节范围', h('select', {
              className: 'nw-select', value: sampleForm.chapterScope,
              onChange: e => updateSampleForm({ chapterScope: e.target.value }),
            }, h('option', { value: 'all' }, '全部章节'), h('option', { value: 'chapter' }, '单章'), h('option', { value: 'range' }, '章节区间')))),
            sampleForm.chapterScope === 'chapter' ? h('div', { style: { flex: '1 1 170px' } }, field('章节', h('select', {
              className: 'nw-select', value: sampleForm.chapterId || '',
              onChange: e => updateSampleForm({ chapterId: e.target.value }),
            }, h('option', { value: '' }, '请选择章节'), (chapters || []).map(item => h('option', { key: item.id, value: item.id }, nwChapterDisplayName(item, chapterIndex)))))) : null,
            sampleForm.chapterScope === 'range' ? h(React.Fragment, null,
              h('div', { style: { flex: '1 1 140px' } }, field('起始章', h('select', {
                className: 'nw-select', value: sampleForm.fromChapterId || '',
                onChange: e => updateSampleForm({ fromChapterId: e.target.value }),
              }, h('option', { value: '' }, '请选择起始章'), (chapters || []).map(item => h('option', { key: item.id, value: item.id }, nwChapterDisplayName(item, chapterIndex)))))),
              h('div', { style: { flex: '1 1 140px' } }, field('结束章', h('select', {
                className: 'nw-select', value: sampleForm.toChapterId || '',
                onChange: e => updateSampleForm({ toChapterId: e.target.value }),
              }, h('option', { value: '' }, '请选择结束章'), (chapters || []).map(item => h('option', { key: item.id, value: item.id }, nwChapterDisplayName(item, chapterIndex))))))) : null,
            h('div', { style: { flex: '0 1 120px' } }, field('处理结果', h('select', {
              className: 'nw-select', value: sampleForm.decision,
              onChange: e => updateSampleForm({ decision: e.target.value }),
            }, h('option', { value: 'all' }, '全部结果'), h('option', { value: 'accepted' }, '已采用'), h('option', { value: 'rejected' }, '已退回'), h('option', { value: 'pending' }, '待确认'), h('option', { value: 'neutral' }, '中性')))),
            h('div', { style: { flex: '0 1 110px' } }, field('来源角色', h('select', {
              className: 'nw-select', value: sampleForm.actor,
              onChange: e => updateSampleForm({ actor: e.target.value }),
            }, h('option', { value: 'all' }, '全部角色'), h('option', { value: 'author' }, '作者'), h('option', { value: 'ai' }, '模型')))),
          ),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(sampleBusy), onClick: previewSampleSet }, sampleBusy === 'preview' ? '正在预览…' : '预览样本（不写文件）'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(sampleBusy), onClick: exportSampleSet }, sampleBusy === 'export' ? '正在导出…' : '导出为本地 JSONL'),
            h('span', { className: 'nw-muted nw-small' }, '建议先预览条数与缺失项。')),
          sampleError ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, sampleError) : null,
          samplePreview ? h('div', { className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-section-title' }, '样本预览'),
            h('div', { className: 'nw-small' }, `匹配 ${samplePreview.matchedCount ?? 0} 条（筛选前 ${samplePreview.totalBeforeFilter ?? '未知'} 条）`),
            h('div', { className: 'nw-muted nw-small' }, `已采用 ${samplePreview.counts?.accepted ?? 0} · 已退回 ${samplePreview.counts?.rejected ?? 0} · 待确认 ${samplePreview.counts?.pending ?? 0} · 中性 ${samplePreview.counts?.neutral ?? 0} · 作者 ${samplePreview.counts?.author ?? 0} · 模型 ${samplePreview.counts?.ai ?? 0} · 缺失版本 ${samplePreview.counts?.missingVersionCount ?? 0}`),
            (samplePreview.missing || []).length
              ? h('div', { className: 'nw-small', style: { color: 'var(--nw-warn)' } }, `缺失项 ${samplePreview.missing.length} 条：${samplePreview.missing.slice(0, 8).map(item => `${item.feedbackId || '?'} · ${item.field || '?'}${item.reason ? `（${item.reason}）` : ''}`).join('；')}${samplePreview.missing.length > 8 ? ' …' : ''}`)
              : h('div', { className: 'nw-muted nw-small' }, '没有缺失项。'),
            (samplePreview.entries || []).length ? h('div', { className: 'nw-muted nw-small' }, `前几条：${samplePreview.entries.slice(0, 5).map(entry => `${entry.chapterId ? chapterName(entry.chapterId, entry.chapterTitle || '') : '作品级'} · ${FEEDBACK_ACTOR_TEXT[entry.actor] || '未标角色'} · ${FEEDBACK_DECISION_TEXT[entry.decision] || '未标结果'}`).join('；')}${samplePreview.entries.length > 5 ? ' …' : ''}`) : null) : null,
          sampleExport ? h('div', { className: 'nw-alert nw-alert-success', role: 'status' },
            h('div', null, `已导出 ${sampleExport.count ?? 0} 条样本${sampleExport.missingCount ? `，缺失 ${sampleExport.missingCount} 项` : '，无缺失项'}`),
            h('div', { className: 'nw-small', style: { wordBreak: 'break-all' } }, `文件：${sampleExport.file || sampleExport.relative || '（未返回路径）'}`),
            sampleExport.relative && sampleExport.file && sampleExport.relative !== sampleExport.file ? h('div', { className: 'nw-small' }, `相对路径：${sampleExport.relative}`) : null,
            sampleExport.bytes !== undefined ? h('div', { className: 'nw-small' }, `大小：${sampleExport.bytes} 字节`) : null) : null),
        h(FeedbackKnowledgeCards, {
          call, workId, items: knowledgeItems.filter(item => item.scope !== 'general' || !item.source?.workId || item.source.workId === workId),
          entries: allEntries, chapters: chapters || [], setNotice, onReload: load, loading: knowledgeLoading,
        }),
        entries.length === 0 ? h('div', { className: 'nw-empty-home' }, h('div', { className: 'nw-muted' }, '还没有反馈记录。可在上方记录作者意见；手动保存正文或处理改稿后也会出现在这里。')) : entries.map(entry => h('div', { key: entry.id, className: 'nw-section-block' },
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag' }, FEEDBACK_ACTOR_TEXT[entry.actor] || entry.actor),
            h('span', { className: 'nw-tag' }, FEEDBACK_SOURCE_TEXT[entry.source] || '明确意见'),
            h('span', { className: 'nw-tag nw-tag-accent' }, FEEDBACK_DECISION_TEXT[entry.decision] || entry.decision),
            h('span', { className: 'nw-tag' }, FEEDBACK_CLASS_TEXT[entry.classification] || '未分类'),
            h('span', { className: 'nw-muted nw-small' }, `${entry.context?.chapterTitle || (entry.chapterId ? chapterName(entry.chapterId) : '作品级')} · ${fmtTime(entry.createdAt)}${entry.rating ? ` · ${entry.rating} 星` : ''}`)),
          entry.comment ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `作者意见：${entry.comment}`) : null,
          (entry.evidence || []).slice(0, 4).map((pair, index) => h('div', { key: index, className: 'nw-small', style: { whiteSpace: 'pre-wrap', padding: '3px 6px', borderLeft: '3px solid var(--nw-line)' } },
            `改前：${pair.before || '（无）'}\n改后：${pair.after || '（删除）'}`)),
          entry.context?.chapterGoal ? h('div', { className: 'nw-muted nw-small' }, `场景/目标：${entry.context.chapterGoal}`) : null,
          entry.derivedKnowledgeIds?.length ? h('div', { className: 'nw-muted nw-small' }, `已记住这种写法：${entry.derivedKnowledgeIds.join('、')}`) : null,
          h('div', { className: 'nw-row' },
            entry.decision !== 'accepted' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => decide(entry, 'accepted') }, '接受') : null,
            entry.decision !== 'rejected' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => decide(entry, 'rejected') }, '退回（不作为正面示例）') : null,
            entry.decision === 'accepted' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', onClick: () => openDerive(entry) }, '从这条反馈记住这种写法') : null,
            entry.derivedKnowledgeIds?.length ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', onClick: () => revoke(entry) }, '撤销记住的写法') : null),
          entry.decision !== 'accepted' ? h('div', { className: 'nw-muted nw-small' }, entry.decision === 'pending' ? 'AI 改稿尚未经作者接受，不能“记住这种写法”。' : entry.decision === 'rejected' ? '这条反馈已退回，不能提炼为正面写法。' : '这条反馈尚未采用，不能提炼为正面写法。') : null,
          deriveId === entry.id ? h('div', { className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-muted nw-small' }, '写法会作为后续写作的参考提示；默认保存为待筛选，启用后才参与检索。'),
            h('div', { className: 'nw-row' },
              h('div', { style: { flex: '1 1 110px' } }, field('范围', h('select', { className: 'nw-select', value: entry.classification === 'fact-correction' ? 'work' : deriveForm.scope, disabled: entry.classification === 'fact-correction', onChange: e => setDeriveForm(prev => ({ ...prev, scope: e.target.value })) }, h('option', { value: 'work' }, '本书专属'), h('option', { value: 'general', disabled: entry.classification === 'fact-correction' }, '跨书通用（保留来源）')))),
              h('div', { style: { flex: '1 1 110px' } }, field('状态', h('select', { className: 'nw-select', value: deriveForm.status, onChange: e => setDeriveForm(prev => ({ ...prev, status: e.target.value })) }, h('option', { value: 'candidate' }, '待启用（不参与写作）'), h('option', { value: 'active' }, '启用（按需检索）')))),
              h('div', { style: { flex: '1 1 110px' } }, field('维度', h('select', { className: 'nw-select', value: deriveForm.dimension, onChange: e => setDeriveForm(prev => ({ ...prev, dimension: e.target.value })) }, ['人物', '对白', '情节', '因果', '节奏', '描写', '文风', '结构', '设定', '其他'].map(name => h('option', { key: name, value: name }, name)))))),
            entry.classification === 'fact-correction' ? h('div', { className: 'nw-alert nw-alert-warn' }, '这是事实修正：只保存为本书专属的连续性/设定修正，不泛化为跨书通用写法。') : null,
            field('写法名称（可空，工具会用反馈生成草稿）', h('input', { className: 'nw-input', value: deriveForm.name, onChange: e => setDeriveForm(prev => ({ ...prev, name: e.target.value })), maxLength: 120 })),
            field('做法（可空；建议改写成可复用做法）', h('textarea', { className: 'nw-textarea', rows: 2, value: deriveForm.practice, onChange: e => setDeriveForm(prev => ({ ...prev, practice: e.target.value })) })),
            field('适用场景（可空）', h('input', { className: 'nw-input', value: deriveForm.whenToUse, onChange: e => setDeriveForm(prev => ({ ...prev, whenToUse: e.target.value })) })),
            field('例外 / 不适用范围（可空）', h('input', { className: 'nw-input', value: deriveForm.exceptions, onChange: e => setDeriveForm(prev => ({ ...prev, exceptions: e.target.value })) })),
            field('题材范围（可空，多个用逗号或顿号分隔）', h('input', { className: 'nw-input', value: deriveForm.genres, placeholder: '例如：悬疑、都市、奇幻', onChange: e => setDeriveForm(prev => ({ ...prev, genres: e.target.value })) })),
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: () => submitDerive(entry) }, busy ? '正在保存…' : '保存为写法'),
              h('button', { type: 'button', className: 'nw-btn', onClick: () => setDeriveId('') }, '取消'))) : null)))
    }

    function PolishPanel({ call, workId, chapters, selectedChapterId, onReload, onRewrite, setNotice, onLocate, onLocateOutline, onOpenHistory, onOpenFeedback, initialSection = 'review', focused = false, editorBase, selectionInfo, editorDirty }) {
      const [section, setSection] = useState(initialSection)
      const [chapterId, setChapterId] = useState(selectedChapterId || chapters?.[0]?.id || '')
      useEffect(() => { if (selectedChapterId) setChapterId(selectedChapterId) }, [selectedChapterId])
      useEffect(() => { setSection(initialSection) }, [initialSection])
      if (!chapters || chapters.length === 0) return h('div', { className: 'nw-section-block' }, h('div', { className: 'nw-muted' }, '这部作品还没有章节。'))
      const chapterIndex = nwBuildChapterIndex(chapters, { fullDirectory: true })
      return h('div', { className: 'nw-stack' },
        h('div', { className: 'nw-row' },
          field('当前章节', h('select', { className: 'nw-select', value: chapterId, onChange: e => setChapterId(e.target.value) }, chapters.map(item => h('option', { key: item.id, value: item.id }, nwChapterDisplayName(item, chapterIndex))))),
          !focused ? h('div', { className: 'nw-row', style: { alignSelf: 'flex-end', marginBottom: 2 } },
            [['review', '检查与审稿'], ['versions', '版本与快照'], ['feedback', '反馈与学习']].map(([key, label]) => h('button', {
              key, type: 'button', className: 'nw-chip', 'aria-pressed': section === key, onClick: () => setSection(key),
            }, label))) : null),
        section === 'review' ? h(QualityPanel, { call, workId, chapters, chapterId, onChapterChange: setChapterId, onReload, onRewrite, setNotice, onLocate, onLocateOutline, onOpenHistory, onOpenFeedback, editorBase, selectionInfo, editorDirty }) : null,
        section === 'versions' ? h(VersionPanel, { call, workId, chapters, chapterId, onChapterChange: setChapterId, onReload, setNotice, onLocate, onLocateOutline, selectionInfo, editorDirty, editorBase }) : null,
        section === 'feedback' ? h(FeedbackPanel, { call, workId, chapters, chapterId, setNotice }) : null)
    }
