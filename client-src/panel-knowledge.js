
    const ANALYSIS_ITEM_SECTIONS = [
      { key: 'characters', title: '人物设定', fields: [['name', '人物名'], ['role', '角色定位'], ['description', '人物设定'], ['motivation', '核心动机'], ['arc', '人物弧线']], titleOf: item => item.name || '未命名人物' },
      { key: 'plots', title: '情节设定', fields: [['name', '情节线名'], ['setup', '铺垫'], ['development', '发展'], ['climax', '高潮 / 关键转折'], ['resolution', '结果 / 待解']], titleOf: item => item.name || '未命名情节' },
      { key: 'world', title: '世界设定', fields: [['name', '设定名'], ['detail', '设定内容']], titleOf: item => item.name || '未命名设定' },
      { key: 'threads', title: '伏笔与揭晓', fields: [['name', '线索名'], ['kind', '类型'], ['state', '状态'], ['description', '说明']], titleOf: item => item.name || '未命名线索' },
      { key: 'timeline', title: '事件时间线', fields: [['when', '时间线索'], ['event', '事件'], ['chapterId', '章节编号']], titleOf: item => item.event ? `${item.when || '时间未定'} · ${item.event}` : (item.when || '未命名事件') },
      { key: 'volumes', title: '分卷索引', fields: [['title', '卷名'], ['summary', '卷摘要'], ['arc', '卷弧线']], titleOf: item => item.title || '未命名卷' },
      { key: 'techniques', title: '作者独到手法（作品专属）', fields: [['name', '手法名'], ['dimension', '维度'], ['practice', '具体做法'], ['whenToUse', '适用场景'], ['effect', '效果 / 为何有效'], ['exceptions', '例外与反例']], titleOf: item => item.name || '未命名手法' },
      { key: 'generalTechniques', title: '可跨书复用的通用写法（待筛选）', fields: [['name', '写法名'], ['dimension', '维度'], ['practice', '做法'], ['whenToUse', '适用场景'], ['effect', '效果 / 理由'], ['exceptions', '例外与反例']], titleOf: item => item.name || '未命名写法' },
    ]
    const ANALYSIS_OVERVIEW_FIELDS = [
      ['overview.premise', '故事前提'], ['overview.mainConflict', '主要矛盾'], ['overview.structure', '整体结构'],
      ['overview.ending', '已分析部分的结束状态'], ['overview.themes', '主题'],
      ['style.narrativeView', '叙述视角'], ['style.narratorVoice', '叙述者口吻'], ['style.dialogue', '对白特色'],
      ['style.pacing', '叙事节奏'], ['style.prose', '语言与描写'],
    ]
    const KB_DIMENSIONS = ['情节', '结构', '人物', '关系', '对白', '叙事', '节奏', '描写', '文风', '伏笔', '世界观', '其他']

    function analysisStatusLabel(row) {
      if (row?.processing && row.status !== 'done') return '处理中'
      if (row?.status === 'done') return '已处理'
      if (row?.status === 'failed') return '失败'
      return '待处理'
    }

    function originText(origin) {
      if (origin === 'explicit') return '原书'
      if (origin === 'author') return '作者附加'
      if (origin === 'auto') return '自动学习'
      if (origin === 'apprentice-feedback') return '反馈提炼'
      if (origin === 'comparison') return '多书对比'
      return 'AI 推断'
    }

    function genresToInput(genres) {
      if (Array.isArray(genres)) return genres.filter(Boolean).join('、')
      return String(genres || '')
    }

    function genresText(genres) {
      const text = genresToInput(genres).trim()
      return text || '未限定'
    }

    const EMPTY_KNOWLEDGE_SELECTION = { selected: [], excluded: [], overrideExceptionIds: [] }
    const TECHNIQUE_STATUS_TEXT = {
      included: '已纳入参考',
      'trimmed-budget': '预算筛选',
      excluded: '作者排除',
      'exception-blocked': '命中例外',
      'optional-conflict': '可选冲突，保留待定',
      inactive: '未启用',
      'out-of-scope': '不在适用范围',
      'no-match': '与本章场景不匹配',
      counterexample: '例外 / 反例',
      duplicate: '重复，只注入一次',
    }


    function deliveryInfo(delivery) {
      const value = delivery && typeof delivery === 'object' ? delivery : {}
      const status = typeof delivery === 'string' ? delivery : (value.phase || value.status || value.delivered || '')
      const labels = {
        preview: '预览 · 未发起请求', prepared: '已组装 · 未发起请求', 'not-called': '未发起请求',
        'external-unknown': '外置 MCP · 模型发送状态未知',
        requested: '已发起模型请求', succeeded: '模型请求成功',
        failed: '请求失败', cancelled: '请求已取消', blocked: '资料冲突 · 未发起请求',
        'not-requested': '未发起请求', sent: '旧记录显示已发起 · 结果未知',
      }
      return { status, text: labels[status] || '旧记录缺少回执 · 无法判定', sent: status === 'succeeded' }
    }

    function normalizeKnowledgeSelection(value) {
      const source = value && typeof value === 'object' ? value : {}
      const unique = list => Array.from(new Set((Array.isArray(list) ? list : []).filter(id => typeof id === 'string' && id)))
      const selected = unique(source.selected)
      const excluded = unique(source.excluded)
      const overrideExceptionIds = unique(source.overrideExceptionIds).filter(id => selected.includes(id) && !excluded.includes(id))
      return { selected, excluded, overrideExceptionIds }
    }

    function knowledgeSelectionWithManual(value, id, on) {
      const current = normalizeKnowledgeSelection(value)
      if (!id) return current
      if (on && current.excluded.includes(id)) return current
      return normalizeKnowledgeSelection({
        ...current,
        selected: on ? [...current.selected, id] : current.selected.filter(item => item !== id),
        overrideExceptionIds: on ? current.overrideExceptionIds : current.overrideExceptionIds.filter(item => item !== id),
      })
    }

    function knowledgeSelectionWithExcluded(value, id, on) {
      const current = normalizeKnowledgeSelection(value)
      if (!id) return current
      return normalizeKnowledgeSelection({
        ...current,
        selected: on ? current.selected.filter(item => item !== id) : current.selected,
        excluded: on ? [...current.excluded, id] : current.excluded.filter(item => item !== id),
        overrideExceptionIds: on ? current.overrideExceptionIds.filter(item => item !== id) : current.overrideExceptionIds,
      })
    }

    function knowledgeSelectionWithOverride(value, id, on) {
      const current = normalizeKnowledgeSelection(value)
      if (!id || !current.selected.includes(id) || current.excluded.includes(id)) return current
      return normalizeKnowledgeSelection({
        ...current,
        overrideExceptionIds: on ? [...current.overrideExceptionIds, id] : current.overrideExceptionIds.filter(item => item !== id),
      })
    }

    function useKnowledgeLibrary(call, workId) {
      const [items, setItems] = useState([])
      const [loading, setLoading] = useState(false)
      const [error, setError] = useState('')
      const [tick, setTick] = useState(0)
      useEffect(() => {
        let cancelled = false
        if (!workId) { setItems([]); setError(''); setLoading(false); return undefined }
        setLoading(true); setError('')
        call('listKnowledge', { workId, status: 'active', limit: 100 }).then(result => {
          if (cancelled) return
          setItems((Array.isArray(result?.items) ? result.items : []).filter(item => item && item.id && item.status !== 'disabled'))
        }).catch(caught => {
          if (!cancelled) { setError(messageOf(caught, '读取学徒写法失败。')); setItems([]) }
        }).finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
      }, [workId, tick])
      return { items, loading, error, reload: () => setTick(n => n + 1) }
    }

    function useKnowledgeSelectionScopes() {
      const [byScope, setByScope] = useState({})
      const getSelection = scopeKey => normalizeKnowledgeSelection(byScope[scopeKey])
      const replaceSelection = (scopeKey, next) => setByScope(prev => ({ ...prev, [scopeKey]: normalizeKnowledgeSelection(next) }))
      const updateSelection = (scopeKey, updater) => setByScope(prev => {
        const current = normalizeKnowledgeSelection(prev[scopeKey])
        return { ...prev, [scopeKey]: normalizeKnowledgeSelection(updater(current)) }
      })
      return {
        getSelection, replaceSelection,
        setManual: (scopeKey, id, on) => updateSelection(scopeKey, current => knowledgeSelectionWithManual(current, id, on)),
        setExcluded: (scopeKey, id, on) => updateSelection(scopeKey, current => knowledgeSelectionWithExcluded(current, id, on)),
        setOverride: (scopeKey, id, on) => updateSelection(scopeKey, current => knowledgeSelectionWithOverride(current, id, on)),
        clearSelection: scopeKey => replaceSelection(scopeKey, EMPTY_KNOWLEDGE_SELECTION),
      }
    }

    function useContextPreview(call) {
      const [state, setState] = useState({ key: '', payload: null, loading: false, result: null, error: '' })
      const seqRef = useRef(0)
      const preview = async payload => {
        const key = JSON.stringify(payload)
        const seq = ++seqRef.current
        setState({ key, payload, loading: true, result: null, error: '' })
        try {
          const result = await call('getContextPreview', payload)
          if (seq === seqRef.current) setState({ key, payload, loading: false, result, error: '' })
          return result
        } catch (caught) {
          if (seq === seqRef.current) setState({ key, payload, loading: false, result: null, error: messageOf(caught, '预览参考资料失败。') })
          throw caught
        }
      }
      const clear = () => {
        seqRef.current += 1
        setState({ key: '', payload: null, loading: false, result: null, error: '' })
      }
      const forPayload = payload => (state.key === JSON.stringify(payload) ? state : null)
      return { previewState: state, preview, clear, forPayload }
    }

    function KnowledgeSelectionControls({ items, loading, error, selection, onChange, onReload, disabled = false, emptyText = '' }) {
      const current = normalizeKnowledgeSelection(selection)
      const setManual = (id, on) => onChange(knowledgeSelectionWithManual(current, id, on))
      const setExcluded = (id, on) => onChange(knowledgeSelectionWithExcluded(current, id, on))
      return h('div', { className: 'nw-list', style: { gap: 5 } },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-muted nw-small' }, `手选 ${current.selected.length} · 本次不用 ${current.excluded.length} · 例外覆盖 ${current.overrideExceptionIds.length}。排除优先于手选；未手选时按场景自动筛选。`),
          h('div', { className: 'nw-row' },
            onReload ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: disabled || loading, onClick: onReload }, loading ? '读取中…' : '刷新写法列表') : null,
            (current.selected.length || current.excluded.length || current.overrideExceptionIds.length) ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled, onClick: () => onChange(EMPTY_KNOWLEDGE_SELECTION) }, '清空本次选择') : null)),
        loading ? h('div', { className: 'nw-muted nw-small' }, '正在读取本书可用写法…') : null,
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
        !loading && !error && items.length === 0 ? h('div', { className: 'nw-muted nw-small' }, emptyText || '学徒库暂无启用写法；可到“学到的写法”页启用。') : null,
        !error ? items.map(item => {
          const manual = current.selected.includes(item.id)
          const excluded = current.excluded.includes(item.id)
          const active = manual && !excluded
          const source = item.source || {}
          const sourceParts = [
            source.workTitle || source.workId || '',
            source.chapterTitle || (source.chapterId ? NW_CHAPTER_PENDING_TEXT : ''),
            source.segmentId || '',
            source.quote ? `「${source.quote}」` : (source.note || ''),
          ].filter(Boolean)
          return h('div', { key: item.id, className: 'nw-note', style: { padding: '4px 8px' } },
            h('div', { className: 'nw-row-between' },
              h('div', { style: { minWidth: 0 } },
                h('span', { style: { fontWeight: 600, wordBreak: 'break-word' } }, item.name || item.id),
                h('span', { className: 'nw-tag', style: { marginLeft: 5 } }, item.scope === 'general' ? '通用' : '作品专属'),
                h('span', { className: 'nw-tag', style: { marginLeft: 5 } }, item.dimension || '其他'),
                item.status && item.status !== 'active' ? h('span', { className: 'nw-tag nw-tag-error', style: { marginLeft: 5 } }, item.status === 'candidate' ? '待筛选' : '已停用') : null,
                excluded ? h('span', { className: 'nw-tag nw-tag-error', style: { marginLeft: 5 } }, '本次不用') : null),
              h('div', { className: 'nw-row' },
                h('button', {
                  type: 'button', className: 'nw-chip', 'aria-pressed': active, disabled: disabled || excluded,
                  title: excluded ? '已设为本次不用；请先取消“本次不用”再手选' : '仅本次任务手选',
                  onClick: () => setManual(item.id, !active),
                }, '手选'),
                h('button', {
                  type: 'button', className: 'nw-chip', 'aria-pressed': excluded, disabled,
                  onClick: () => setExcluded(item.id, !excluded),
                }, excluded ? '本次不用 ✓' : '本次不用'))),
            h('details', { style: { marginTop: 3 } },
              h('summary', { style: { cursor: 'pointer', fontSize: 'var(--nw-aux)' } }, '查看来源与适用条件'),
              h('div', { className: 'nw-small', style: { marginTop: 3, whiteSpace: 'pre-wrap' } },
                item.practice ? h('div', null, `做法：${item.practice}`) : null,
                item.whenToUse ? h('div', null, `适用：${item.whenToUse}`) : null,
                item.exceptions ? h('div', null, `例外 / 反例：${item.exceptions}`) : null,
                h('div', null, `题材范围：${genresText(item.genres)}`),
                h('div', { className: 'nw-muted' }, `来源：${sourceParts.join(' · ') || '未标来源'}`))))
        }) : null)
    }

    function TechniqueUsageSummary({ context, onOverrideException, onExcludeTechnique, onManualTechnique, disabled = false }) {
      const usage = Array.isArray(context?.techniqueUsage) ? context.techniqueUsage : []
      const delivery = deliveryInfo(context?.delivery || context?.summary?.delivery)
      if (usage.length === 0 && context?.manifestVersion === 2) return null
      return h('details', { className: 'nw-details nw-note', style: { marginTop: 5 } },
        h('summary', null, '学徒写法筛选与回执'),
        h('div', { className: 'nw-row-between' },
          h('span', { className: `nw-tag ${delivery.sent ? 'nw-tag-accent' : delivery.status === 'preview' ? '' : 'nw-tag-error'}` }, delivery.text)),
        usage.length === 0
            ? h('div', { className: 'nw-muted nw-small' }, '没有返回写法使用明细（可能尚无候选，或为旧记录）。')
          : h('div', { className: 'nw-list', style: { marginTop: 4 } }, usage.map((item, index) => {
            const statusText = TECHNIQUE_STATUS_TEXT[item.status] || item.status || '未知状态'
            const itemDelivery = item.status === 'included' ? delivery : null
            const deliveryText = item.status === 'included'
              ? (itemDelivery ? itemDelivery.text : delivery.text)
              : item.status === 'trimmed-budget' ? '超出预算，未发给模型' : '本次不用/未选用'
            const reasons = []
            if (item.reason) reasons.push(String(item.reason))
            if (Array.isArray(item.reasons)) reasons.push(...item.reasons.filter(Boolean).map(String))
            const reasonText = Array.from(new Set(reasons)).join('；')
            const sourceLabel = item.sourceLabel || (typeof item.source === 'string' ? item.source : item.source?.label) || '未标来源'
            const warningText = typeof item.warning === 'string' && item.warning ? item.warning : item.warning ? '命中例外或条件限制，请查看选用原因。' : ''
            const canOverride = item.status === 'exception-blocked' && item.manual && !item.overrideException && typeof onOverrideException === 'function'
            const canExclude = Boolean(item.id) && typeof onExcludeTechnique === 'function'
            const canManual = Boolean(item.id) && !item.manual && item.status !== 'excluded' && typeof onManualTechnique === 'function'
            return h('div', { key: `${item.id || item.name || 'item'}-${index}`, className: 'nw-note nw-small', style: { padding: '4px 8px' } },
              h('div', { className: 'nw-row' },
                h('span', { style: { fontWeight: 600 } }, item.name || item.id || '未命名写法'),
                h('span', { className: 'nw-tag' }, statusText),
                h('span', { className: 'nw-tag' }, deliveryText),
                item.manual ? h('span', { className: 'nw-tag nw-tag-accent' }, '手选') : null,
                item.overrideException ? h('span', { className: 'nw-tag nw-tag-accent' }, '仅本次覆盖例外') : null,
                warningText ? h('span', { className: 'nw-tag nw-tag-error' }, '需留意') : null),
              h('div', { className: 'nw-muted' }, `来源：${sourceLabel}${item.dimension ? ` · ${item.dimension}` : ''}${item.selected !== undefined ? ` · ${item.selected ? '本次选中' : '未选中'}` : ''}`),
              reasonText ? h('div', null, `原因：${reasonText}`) : null,
              warningText ? h('div', { className: 'nw-tag-error' }, `提示：${warningText}`) : null,
              (canOverride || canExclude || canManual) ? h('div', { className: 'nw-row', style: { marginTop: 3 } },
                canManual ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled, onClick: () => onManualTechnique(item) }, '手选本条') : null,
                canExclude ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled, onClick: () => onExcludeTechnique(item) }, item.status === 'excluded' ? '取消排除' : '本次不用') : null,
                canOverride ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled, onClick: () => onOverrideException(item) }, '仅本次覆盖该例外') : null) : null)
          })))
    }

    function ContextPreviewCard({ result, loading = false, error = '', title = 'AI 这次参考了什么', onRefresh, onClose, onOverrideException, onExcludeTechnique, onManualTechnique, onRemoveReference, refreshDisabled = false, referenceDisabled = refreshDisabled }) {
      const preview = result?.preview || null
      const lastUsed = result?.lastUsedForChapter || null
      const referenceSummary = preview?.references || result?.references || null
      const referenceItems = Array.isArray(referenceSummary?.items) ? referenceSummary.items : []
      if (!loading && !error && !preview) return null
      return h('div', { className: 'nw-section-block nw-stack-sm' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-section-title' }, title),
          h('div', { className: 'nw-row' },
            onRefresh ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: refreshDisabled || loading, onClick: onRefresh }, loading ? '正在预览…' : '刷新预览') : null,
            onClose ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onClose }, '收起预览') : null)),
        loading ? h('div', { className: 'nw-muted nw-small', role: 'status' }, '正在读取预览（不调用模型）…') : null,
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `预览失败：${error}`) : null,
        preview ? h('div', null,
          h(ContextUsage, { context: preview, title: '本次预览资料', defaultOpen: true, onOverrideException, onExcludeTechnique, onManualTechnique, overrideDisabled: refreshDisabled }),
          referenceItems.length > 0 ? h('div', { className: 'nw-note nw-small', style: { marginTop: 6 } },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-section-title' }, `本次引用（${referenceItems.length}）`),
              h('span', { className: 'nw-tag' }, '仅本次任务')),
            h('div', { className: 'nw-muted nw-small' }, '引用只随本次任务发送，不写入正式设定；取消引用不移除便笺或提议。任务启动后列表清空。'),
            h('div', { className: 'nw-list', style: { marginTop: 4 } }, referenceItems.map((item, index) => {
              const status = String(item?.status || '')
              const statusText = TASK_REFERENCE_STATUS_TEXT[status] || status || '状态未知'
              const itemTitle = item?.title || item?.name || item?.noteId || '未命名引用'
              const sourceLabel = item?.sourceLabel || (typeof item?.source === 'string' ? item.source : item?.source?.label) || '未标来源'
              const itemPreview = item?.preview ?? item?.previewText ?? ''
              const roleText = item?.role === 'requirement' ? '本次要求' : '仅参考'
              const statusTone = ['missing', 'invalid', 'not-included'].includes(status) ? 'nw-tag-error' : status === 'trimmed-budget' ? 'nw-tag-accent' : ''
              return h('div', { key: `${item?.id || item?.noteId || itemTitle}-${index}`, className: 'nw-note nw-small', style: { padding: '4px 8px' } },
                h('div', { className: 'nw-row-between' },
                  h('div', { style: { minWidth: 0 } },
                    h('span', { style: { fontWeight: 600, wordBreak: 'break-word' } }, itemTitle),
                    h('span', { className: `nw-tag ${statusTone}`, style: { marginLeft: 5 } }, statusText)),
                  onRemoveReference ? h('button', {
                    type: 'button', className: 'nw-btn nw-btn-small', disabled: referenceDisabled,
                    onClick: () => onRemoveReference(item, index),
                  }, '取消引用') : null),
                h('div', { className: 'nw-muted' }, `来源：${sourceLabel} · ${roleText}`),
                itemPreview ? h('div', { className: 'nw-muted', style: { marginTop: 3, whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, itemPreview) : null,
                item?.reason ? h('div', { className: 'nw-muted', style: { marginTop: 2 } }, `说明：${item.reason}`) : null)
            }))) : referenceSummary ? h('div', { className: 'nw-muted nw-small', style: { marginTop: 6 } }, '本次没有任务引用。') : null,
          result?.contextLogWarning ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, result.contextLogWarning) : null,
          lastUsed
            ? h('div', { style: { marginTop: 6 } }, h(ContextUsage, { context: lastUsed, title: `本章最近的写作请求记录（${lastUsed.jobId || '试写'} · ${lastUsed.at || ''}）` }))
            : !result?.contextLogWarning ? h('div', { className: 'nw-muted nw-small', style: { marginTop: 4 } }, '这一章还没有写作请求记录。') : null,
          result?.prompt ? h('details', { className: 'nw-details', style: { marginTop: 4 } },
            h('summary', null, result.promptTruncated
              ? `提示词预览 · 显示前 ${result.promptPreviewChars ?? result.prompt.length} / ${result.promptChars} 字符`
              : `提示词预览 · ${result.promptChars ?? result.prompt.length} 字符`),
            h('pre', { className: 'nw-pre nw-prebox', style: { marginTop: 6 } }, result.prompt)) : null) : null)
    }

    function EvidenceList({ evidence, onOpenEvidence, workId }) {
      if (!Array.isArray(evidence) || evidence.length === 0) return null
      return h('div', { className: 'nw-muted nw-small' },
        evidence.map((ev, index) => h('div', { key: index },
          `出处：${ev.chapterTitle || (ev.chapterId ? '关联章节' : '未标章节')}${Number.isInteger(ev.chapterStart) ? `（第 ${ev.chapterStart}–${ev.chapterEnd} 字符）` : ''}${ev.verified === false ? ' · 未回查原文' : ev.verified === true ? ' · 已回查' : ''}：「${ev.quote || ''}」`,
          onOpenEvidence && ev.quote && ev.chapterId ? h('button', {
            type: 'button', className: 'nw-btn nw-btn-small', style: { marginLeft: 6 },
            onClick: () => onOpenEvidence({ workId: workId || ev.workId, chapterId: ev.chapterId, quote: ev.quote }),
          }, '回查原文出处') : null)))
    }

    function ArchiveItemEditor({ fields, initial, busy, onSave, onCancel }) {
      const [draft, setDraft] = useState(() => Object.fromEntries(fields.map(([key]) => [key, initial?.[key] ?? ''])))
      const submit = event => {
        event.preventDefault()
        const patch = Object.fromEntries(fields.map(([key]) => [key, draft[key] ?? '']))
        onSave(patch)
      }
      return h('form', { className: 'nw-dialog', onSubmit: submit },
        fields.map(([key, label]) => field(label, key === 'chapterId' || key === 'dimension' || key === 'kind' || key === 'state'
          ? h('input', { className: 'nw-input', value: draft[key], onChange: e => setDraft(prev => ({ ...prev, [key]: e.target.value })) })
          : h('textarea', { className: 'nw-textarea', rows: key === 'name' || key === 'title' ? 1 : 2, value: draft[key], onChange: e => setDraft(prev => ({ ...prev, [key]: e.target.value })) }))),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: onCancel }, '取消'),
          h('button', { type: 'submit', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy }, busy ? '保存中…' : '保存这一项')))
    }

    function AnalysisPanel({ call, workId, onOpenEvidence }) {
      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      const [segChars, setSegChars] = useState(3200)
      const [detail, setDetail] = useState(null)
      const [detailChapterId, setDetailChapterId] = useState('')
      const [editing, setEditing] = useState(null)
      const [adding, setAdding] = useState('')
      const [overviewDraft, setOverviewDraft] = useState(null)
      const [searchQuery, setSearchQuery] = useState('')
      const [searchResult, setSearchResult] = useState(null)
      const [topic, setTopic] = useState('')
      const [deepChapter, setDeepChapter] = useState('')
      const [deepSegment, setDeepSegment] = useState('')
      const [deepBusy, setDeepBusy] = useState(false)

      const load = async silent => {
        if (!silent) setLoading(true)
        try {
          const next = await call('getAnalysis', { workId })
          setData(next)
          if (!silent) setNotice(null)
        } catch (error) {
          setNotice({ kind: 'error', text: messageOf(error) })
        } finally {
          if (!silent) setLoading(false)
        }
      }
      useEffect(() => { load() }, [workId])

      useEffect(() => {
        const job = data?.progress?.activeJob
        if (!job || isTerminalJob(job)) return undefined
        let disposed = false
        const tick = async () => {
          try {
            const value = await call('getAnalysisProgress', { workId })
            if (disposed) return
            setData(prev => prev ? { ...prev, progress: value.progress } : prev)
            const active = value.progress.activeJob
            if (!active || isTerminalJob(active)) {
              const full = await call('getAnalysis', { workId })
              if (disposed) return
              setData(full)
              const finished = active || (value.progress.lastJob?.jobId === job.jobId ? value.progress.lastJob : null)
              if (finished?.status === 'cancelled') setNotice({ kind: 'info', text: '已停止分析；已完成章节与片段会保留，可用“续做缺失章”继续。' })
              else if (finished?.status === 'failed') setNotice({ kind: 'error', text: `分析任务有失败：${finished.error?.message || finished.summaryError?.message || '未知错误'}。已保存的其他章节结果仍保留。` })
              else if (finished) setNotice({ kind: 'success', text: `分析任务完成。${finished.failedChapters ? `其中 ${finished.failedChapters} 章失败，可续做缺失章。` : ''}${finished.summaryGenerated ? '作品档案已更新。' : ''}` })
            }
          } catch {}
        }
        const timer = setInterval(tick, 1200)
        return () => { disposed = true; clearInterval(timer) }
      }, [data?.progress?.activeJob?.jobId, workId])

      const startJob = async (payload, message) => {
        setBusy(true); setNotice(null); setSearchResult(null)
        try {
          await call('startAnalysis', { workId, segmentChars: Math.round(Number(segChars) || 3200), ...payload })
          setNotice({ kind: 'info', text: message })
          await load(true)
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setBusy(false) }
      }
      const cancelJob = async () => {
        setBusy(true)
        try { const value = await call('cancelAnalysis', { workId }); setData(prev => prev ? { ...prev, progress: value.progress } : prev); setNotice({ kind: 'info', text: '已请求停止；已完成的章节和片段会保留。' }) }
        catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setBusy(false) }
      }
      const openChapter = async chapterId => {
        if (detailChapterId === chapterId && detail) { setDetail(null); setDetailChapterId(''); return }
        try {
          const value = await call('getAnalysis', { workId, chapterId })
          setDetailChapterId(chapterId); setDetail(value.chapterAnalysis || null)
          if (!value.chapterAnalysis) setNotice({ kind: 'info', text: value.chapterAnalysisNote || '这一章还没有逐章分析。' })
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) }
      }
      const saveItem = async (section, itemId, patch) => {
        setBusy(true); setNotice(null)
        try {
          const value = await call('updateArchive', { workId, section, itemId, patch })
          setData(prev => prev ? { ...prev, summary: value.summary } : prev)
          setEditing(null)
          setNotice({ kind: 'success', text: '修订已保存；旧 AI 原稿不被覆盖，重新汇总后修订仍会保留。' })
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setBusy(false) }
      }
      const addItem = async (section, patch) => {
        setBusy(true); setNotice(null)
        try {
          const value = await call('updateArchive', { workId, section, add: patch })
          setData(prev => prev ? { ...prev, summary: value.summary } : prev)
          setAdding('')
          setNotice({ kind: 'success', text: '已新增作者条目。' })
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setBusy(false) }
      }
      const removeItem = async (section, item) => {
        if (!window.confirm('确认删除这个档案条目？只会删除档案里的这条记录，不改原文。')) return
        setBusy(true); setNotice(null)
        try {
          const value = await call('updateArchive', { workId, section, remove: item.id })
          setData(prev => prev ? { ...prev, summary: value.summary } : prev)
          setNotice({ kind: 'info', text: '条目已从档案中移除。' })
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setBusy(false) }
      }
      const saveOverview = async () => {
        if (!overviewDraft) return
        setBusy(true); setNotice(null)
        try {
          const value = await call('updateArchive', { workId, fields: overviewDraft })
          setData(prev => prev ? { ...prev, summary: value.summary } : prev)
          setOverviewDraft(null)
          setNotice({ kind: 'success', text: '总纲与文风的修订已保存。' })
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setBusy(false) }
      }
      const runSearch = async event => {
        event.preventDefault()
        if (!searchQuery.trim()) return
        try { setSearchResult(await call('searchArchive', { workId, query: searchQuery, limit: 10 })) }
        catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) }
      }
      const runDeepRead = async event => {
        event.preventDefault()
        if (!topic.trim() && !deepChapter) { setNotice({ kind: 'error', text: '请填写主题，或选择一个章节做章 / 片段细读。' }); return }
        setDeepBusy(true); setNotice({ kind: 'info', text: '正在做专项细读（单次模型调用）…' })
        try {
          const payload = { workId }
          if (topic.trim()) payload.topic = topic.trim()
          if (deepChapter) payload.chapterId = deepChapter
          if (deepChapter && deepSegment.trim()) payload.segmentId = deepSegment.trim()
          const value = await call('deepRead', payload)
          setData(prev => prev ? { ...prev, deepReads: [value.deepRead, ...(prev.deepReads || []).filter(item => item.id !== value.deepRead.id)] } : prev)
          setNotice({ kind: 'success', text: `专项细读完成：原文证据 ${value.deepRead.evidenceSummary.verified}/${value.deepRead.evidenceSummary.total} 条已回查${value.deepRead.evidenceSummary.unverified ? `，${value.deepRead.evidenceSummary.unverified} 条未回查` : ''}。` })
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setDeepBusy(false) }
      }

      if (loading && !data) return h('div', { className: 'nw-body' }, h('div', { className: 'nw-muted' }, '正在读取原书分析进度与档案…'))
      const progress = data?.progress
      const summary = data?.summary
      const job = progress?.activeJob || progress?.lastJob || null
      const running = Boolean(progress?.activeJob && !isTerminalJob(progress.activeJob))
      const chapters = progress?.chapters || []
      const chapterIndex = nwBuildChapterIndex(chapters, { fullDirectory: true })
      const chapterLabel = (chapterId, recordedTitle = '') => nwChapterDisplayName(chapterId || '', chapterIndex, { recordedTitle })
      const summarize = h('button', { type: 'button', className: 'nw-btn', disabled: busy || running, onClick: () => startJob({ scope: 'summary' }, '正在按已处理章节重新汇总；不同卷会分别汇总后再生成作品档案。') }, '重新汇总')
      const children = []
      children.push(h(Notice, { key: 'notice', notice, onDismiss: () => setNotice(null) }))

      children.push(h('div', { key: 'run', className: 'nw-section-block' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-section-title' }, '原书分析（逐章 / 按卷 / 可续做）'),
          h('span', { className: `nw-tag ${running ? 'nw-tag-accent' : ''}` }, running ? '进行中' : progress?.complete ? '全部章节已处理' : '未完成')),
        h('div', { className: 'nw-muted' }, progress?.honestNote || '尚未读取进度。'),
        progress ? h('div', { className: 'nw-row' },
          h('span', { className: 'nw-tag' }, `已处理 ${progress.counts.done}`),
          h('span', { className: 'nw-tag' }, `待处理 ${progress.counts.pending}`),
          progress.counts.processing ? h('span', { className: 'nw-tag nw-tag-accent' }, `处理中 ${progress.counts.processing}`) : null,
          h('span', { className: `nw-tag ${progress.counts.failed ? 'nw-tag-error' : ''}` }, `失败 ${progress.counts.failed}`),
          h('span', { className: 'nw-muted nw-small' }, `共 ${progress.totalChapters} 章`)) : null,
        h('div', { className: 'nw-muted nw-small' }, '分析和汇总会调用模型，可能产生费用。首次学习会处理全书，续做只补缺失章节。'),
        h('div', { className: 'nw-row' },
          progress?.complete ? summarize : h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || running, onClick: () => startJob({ scope: 'missing' }, '已开始 / 续做缺失章节；完成后会按卷汇总。') },
            progress?.counts.done || job ? '续做缺失章（并汇总）' : '开始分析并汇总'),
          running ? h('button', { type: 'button', className: 'nw-btn nw-btn-danger', disabled: busy, onClick: cancelJob }, '停止') : null,
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => load() }, '刷新')),
        h('details', null,
          h('summary', null, '高级选项 · 长章切片、重分析', progress?.complete ? '' : '、重新汇总'),
          h('div', { style: { flex: '0 1 120px' } }, field('长章切片（字符）', h('input', { className: 'nw-input', type: 'number', min: 800, max: 12000, value: segChars, disabled: running || busy, onChange: e => setSegChars(e.target.value) }))),
          h('span', { className: 'nw-muted nw-small', style: { flex: '1 1 120px' } }, '长章按场景分隔与连续文本切片；每片完成即保存。'),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn', disabled: busy || running, onClick: () => { if (window.confirm('确认重新分析全部章节？已有逐章结果会被新的分析结果替换（原书不动）。')) startJob({ scope: 'all' }, '已开始重分析全部章节。') } }, '重分析全部'),
            !progress?.complete && summarize))))

      if (job) {
        children.push(h('div', { key: 'job', className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '分析任务'),
            h('span', { className: `nw-tag ${job.status === 'done' ? 'nw-tag-accent' : job.status === 'failed' ? 'nw-tag-error' : ''}` }, statusText(job))),
          h('div', { className: 'nw-muted nw-small' }, `阶段：${job.stage || '—'} · 章节 ${job.completedChapters || 0}/${job.totalChapters || 0}${job.failedChapters ? ` · 失败 ${job.failedChapters}` : ''}${job.currentChapterId ? ` · 当前 ${chapterLabel(job.currentChapterId, job.currentChapterTitle || '')}${job.currentSegmentId ? ' · 分片段处理中' : ''}` : ''}`),
          job.stage === 'summarizing' || String(job.stage || '').startsWith('summarizing') ? h('div', { className: 'nw-muted nw-small' }, '正在按卷汇总并生成作品档案…') : null,
        job.actual ? h('div', { className: 'nw-muted nw-small' }, `最近调用：${requestedModelLine(job.actual, job.hostActualModel)} · 调用 ${job.calls || 0} 次 · ${usageLine(job.usage, '用量')}`) : null,
          job.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, job.error.message || '任务失败。') : null,
          job.summaryError ? h('div', { className: 'nw-alert nw-alert-warn' }, `汇总失败：${job.summaryError.message || ''}。逐章结果已保留，可点“重新汇总”。`) : null,
          Array.isArray(job.attempts) && job.attempts.length ? h('details', null,
            h('summary', { className: 'nw-muted nw-small', style: { cursor: 'pointer' } }, `最近尝试（${job.attempts.length}）`),
            h('ul', { className: 'nw-attempts' }, job.attempts.slice(-8).map(attempt => h('li', { key: attempt.index, className: attempt.status },
              `${attempt.chapterId ? chapterLabel(attempt.chapterId, attempt.chapterTitle || '') : '汇总'} · ${attempt.provider || ''}/${attempt.model || ''} · ${attempt.status}${attempt.error ? ` · ${attempt.error.message || ''}` : ''}`)))) : null))
      }

      children.push(h('div', { key: 'chapters', className: 'nw-section-block' },
        h('div', { className: 'nw-section-title' }, `逐章进度（${chapters.length} 章）`),
        chapters.length === 0 ? h('div', { className: 'nw-muted' }, '没有章节。') : h('div', { className: 'nw-list' }, chapters.map(row => h('div', { key: row.chapterId, className: 'nw-item' },
          h('div', { className: 'nw-row-between' },
            h('div', { style: { minWidth: 0 } },
              h('div', { className: 'nw-item-title' }, row.title),
                h('div', { className: 'nw-muted nw-small' }, `${row.title || NW_CHAPTER_PENDING_TEXT} · ${row.volume?.title || '未分卷'} · ${row.chars || 0} 字 · 片段 ${row.segmentsDone || 0}/${row.segmentsTotal || '?'}`)),
            h('div', { className: 'nw-row' },
              h('span', { className: `nw-tag ${row.status === 'done' ? 'nw-tag-accent' : row.status === 'failed' ? 'nw-tag-error' : ''}` }, analysisStatusLabel(row)),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || running, onClick: () => startJob({ scope: 'selected', chapterIds: [row.chapterId] }, `已开始重分析 ${row.title || NW_CHAPTER_PENDING_TEXT}。`) }, '重分析'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => openChapter(row.chapterId) }, detailChapterId === row.chapterId && detail ? '收起' : '查看分析'))),
          row.error ? h('div', { className: 'nw-alert nw-alert-error nw-small' }, `失败：${row.error.message || '未知错误'}`) : null,
          detailChapterId === row.chapterId && detail ? h('div', { className: 'nw-knowledge-text', style: { whiteSpace: 'pre-wrap' } },
            detail.merged?.summary || '（该章暂无摘要）',
            (detail.segments || []).map((seg, index) => h('div', { key: seg.id || index, className: 'nw-small' }, `第 ${index + 1} 片 · 第 ${seg.start}–${seg.end} 字符 · ${seg.kind === 'scene' ? '场景' : '连续文本'} · ${seg.status}`))) : null,
          detailChapterId === row.chapterId && detail?.merged ? h('details', null,
            h('summary', { className: 'nw-muted nw-small', style: { cursor: 'pointer' } }, '本章结构化分析（剧情 / 人物 / 设定 / 对白 / 节奏 / 写法）'),
            h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', marginTop: 6 } }, JSON.stringify({
              plot: detail.merged.plot, characters: detail.merged.characters, relationships: detail.merged.relationships,
              timeline: detail.merged.timeline, world: detail.merged.world, threads: detail.merged.threads,
              knowledge: detail.merged.knowledge, dialogue: detail.merged.dialogue, pacing: detail.merged.pacing, craft: detail.merged.craft,
            }, null, 2).slice(0, 12000))) : null)))))

      children.push(h('div', { key: 'search', className: 'nw-section-block' },
        h('div', { className: 'nw-section-title' }, '在学习笔记中查找角色 / 事件 / 写法'),
        h('form', { className: 'nw-row', onSubmit: runSearch },
          h('input', { className: 'nw-input', style: { flex: '1 1 160px' }, value: searchQuery, placeholder: '例如：悬念、人物、伏笔', onChange: e => setSearchQuery(e.target.value) }),
          h('button', { type: 'submit', className: 'nw-btn' }, '查找')),
        searchResult ? h('div', { className: 'nw-list' },
          h('div', { className: 'nw-muted nw-small' }, `找到 ${searchResult.totalHits || 0} 条；只检索已保存的逐章分析与档案。${searchResult.honestNote || ''}`),
          (searchResult.hits || []).map((hit, index) => h('div', { key: index, className: 'nw-item' },
            h('div', { className: 'nw-row-between' }, h('div', { className: 'nw-item-title' }, hit.title || hit.chapterTitle || hit.section || '命中'),
              h('span', { className: 'nw-tag' }, hit.type === 'chapter' ? '逐章分析' : hit.type === 'archive' ? `学习笔记 · ${hit.section}` : hit.type === 'deepRead' ? '细读' : '总纲')),
            h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, String(hit.text || '').slice(0, 600))))) : null))

      if (summary) {
        children.push(h('div', { key: 'materials', className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '纲要与作者资料'),
            h('span', { className: 'nw-tag nw-tag-accent' }, summary.outline?.origin === 'explicit' ? '原书已有纲要' : summary.outline?.origin === 'author' ? '作者另附纲要' : 'AI 推断，不是原作者纲要')),
          h('div', { className: 'nw-muted nw-small' }, summary.outline?.note || ''),
          summary.outline?.origin === 'inferred' && summary.inferredOutline ? h('div', { className: 'nw-item' },
            h('div', { className: 'nw-item-title' }, summary.inferredOutline.logline || 'AI 推断的故事梗概'),
            summary.inferredOutline.premise ? h('div', { className: 'nw-small' }, `前提：${summary.inferredOutline.premise}`) : null,
            summary.inferredOutline.mainArc ? h('div', { className: 'nw-small' }, `主线：${summary.inferredOutline.mainArc}`) : null,
            (summary.inferredOutline.volumes || []).map((vol, index) => h('div', { key: index, className: 'nw-muted nw-small' }, `${vol.title}：${vol.arc}`))) : null,
          (summary.outline?.items || []).map(item => h('details', { key: item.id, className: 'nw-item' },
            h('summary', { style: { cursor: 'pointer' } }, `${originText(item.origin)} · ${item.title}`),
            h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', marginTop: 6 } }, item.excerpt || ''))),
          (summary.materials || []).length ? h('div', { className: 'nw-muted nw-small' }, `原书/作者资料 ${summary.materials.length} 项：` + summary.materials.map(item => `${item.title}（${originText(item.origin)}）`).join('、')) : null))

        children.push(h('div', { key: 'overview', className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '作品总纲与作者文风'),
            overviewDraft
              ? h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => setOverviewDraft(null) }, '取消'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: saveOverview }, busy ? '保存中…' : '保存修订'))
              : h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => setOverviewDraft(Object.fromEntries(ANALYSIS_OVERVIEW_FIELDS.map(([path]) => [path, path.split('.').reduce((obj, key) => obj?.[key], summary) || '']))) }, '编辑总纲与文风'))),
          h('div', { className: 'nw-muted nw-small' }, `${summary.honestNote || ''} 生成于 ${fmtTime(summary.generatedAt)}${summary.model ? ` · ${summary.model.provider}/${summary.model.model}` : ''}`),
          overviewDraft
            ? h('div', { className: 'nw-list' }, ANALYSIS_OVERVIEW_FIELDS.map(([path, label]) => field(label, h('textarea', { className: 'nw-textarea', rows: 2, value: overviewDraft[path], onChange: e => setOverviewDraft(prev => ({ ...prev, [path]: e.target.value })) }))))
            : h('div', null,
              h('dl', { className: 'nw-kv' }, Object.entries(summary.overview || {}).filter(([, value]) => value).flatMap(([key, value]) => [h('dt', { key: `${key}-dt` }, { premise: '故事前提', mainConflict: '主要矛盾', structure: '整体结构', ending: '结束状态', themes: '主题' }[key] || key), h('dd', { key: `${key}-dd` }, value)])),
              h('hr', { className: 'nw-divider' }),
              h('dl', { className: 'nw-kv' }, Object.entries(summary.style || {}).filter(([key, value]) => typeof value === 'string' && value).flatMap(([key, value]) => [h('dt', { key: `${key}-dt` }, { narrativeView: '叙述视角', narratorVoice: '叙述者口吻', dialogue: '对白特色', pacing: '叙事节奏', prose: '语言与描写' }[key] || key), h('dd', { key: `${key}-dd` }, value)])),
              summary.style?.motifs?.length ? h('div', { className: 'nw-small' }, `母题 / 意象：${summary.style.motifs.join('、')}`) : null,
              summary.style?.avoid?.length ? h('div', { className: 'nw-small' }, `应避免的仿写：${summary.style.avoid.join('；')}`) : null,
              summary.style?.fingerprint?.available
                ? h('details', { className: 'nw-item' },
                  h('summary', { style: { cursor: 'pointer' } }, `Renwei 文风特点（${summary.style.fingerprint.texts} 章采样 · ${summary.style.fingerprint.metrics?.han || 0} 汉字${summary.style.fingerprint.lowSample ? ' · 低样本' : ''}）`),
                  h('div', { className: 'nw-muted nw-small', style: { marginTop: 6 } }, summary.style.fingerprint.note || ''),
                  h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, JSON.stringify(summary.style.fingerprint.metrics || {}, null, 1).slice(0, 5000)))
                : h('div', { className: 'nw-muted nw-small' }, summary.style?.fingerprint?.reason || '未计算文风特点。'))))

        children.push(h('div', { key: 'chapterIndex', className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, `卷 / 章索引（逐章处理 ${summary.coverage?.analyzedChapters || 0}/${summary.coverage?.totalChapters || 0}）`),
          h('div', { className: 'nw-muted nw-small' }, summary.honestNote || ''),
          h('div', { className: 'nw-list' }, (summary.chapterIndex || []).map(row => h('div', { key: row.chapterId, className: 'nw-item' },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-item-title' }, row.title),
              h('span', { className: `nw-tag ${row.status === 'done' ? 'nw-tag-accent' : row.status === 'failed' ? 'nw-tag-error' : ''}` }, analysisStatusLabel(row))),
            h('div', { className: 'nw-muted nw-small' }, `${row.title || NW_CHAPTER_PENDING_TEXT} · ${row.volume || '未分卷'} · ${row.status === 'done' ? '已处理' : '未处理，不计入档案结论'}`),
            row.summary ? h('div', { className: 'nw-small' }, row.summary) : null)))))

        for (const cfg of ANALYSIS_ITEM_SECTIONS) {
          const items = Array.isArray(summary[cfg.key]) ? summary[cfg.key] : []
          children.push(h('div', { key: cfg.key, className: 'nw-section-block' },
            h('div', { className: 'nw-row-between' },
              h('span', { className: 'nw-section-title' }, `${cfg.title}（${items.length}）`),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { setAdding(cfg.key); setEditing(null) } }, '＋ 新增')),
            items.length === 0 ? h('div', { className: 'nw-muted' }, '暂无条目；可重新汇总或手动新增。') : h('div', { className: 'nw-list' }, items.map(item => {
              const isEditing = editing && editing.section === cfg.key && editing.itemId === item.id
              if (isEditing) return h(ArchiveItemEditor, { key: item.id, fields: cfg.fields, initial: item, busy, onCancel: () => setEditing(null), onSave: patch => saveItem(cfg.key, item.id, patch) })
              return h('div', { key: item.id, className: 'nw-item' },
                h('div', { className: 'nw-row-between' },
                  h('div', { className: 'nw-item-title' }, cfg.titleOf(item)),
                  h('div', { className: 'nw-row' },
                    item.authorEdited ? h('span', { className: 'nw-tag nw-tag-accent' }, '作者修订') : null,
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { setEditing({ section: cfg.key, itemId: item.id }); setAdding('') } }, '编辑'),
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => removeItem(cfg.key, item) }, '删除'))),
                cfg.key === 'timeline' ? null : cfg.fields.filter(([key]) => key !== 'name' && key !== 'title').map(([key, label]) => item[key] ? h('div', { key, className: 'nw-small' }, h('span', { className: 'nw-muted' }, `${label}：`), item[key]) : null),
                item.aliases?.length ? h('div', { className: 'nw-muted nw-small' }, `别名：${item.aliases.join('、')}`) : null,
                item.relationships?.length ? h('div', { className: 'nw-muted nw-small' }, `关系：${item.relationships.map(rel => `${rel.with}：${rel.relation}`).join('；')}`) : null,
                h(EvidenceList, { evidence: item.evidence, onOpenEvidence, workId }))
            })),
            adding === cfg.key ? h(ArchiveItemEditor, { key: `new-${cfg.key}`, fields: cfg.fields, initial: {}, busy, onCancel: () => setAdding(''), onSave: patch => addItem(cfg.key, patch) }) : null))
        }
        } else {
          children.push(h('div', { key: 'nosummary', className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, '还没有学习笔记'),
          h('div', { className: 'nw-muted nw-small' }, '逐章分析完成后会按卷汇总生成学习笔记；只覆盖已处理章节。')))
      }

      children.push(h('div', { key: 'deepread', className: 'nw-section-block' },
        h('div', { className: 'nw-section-title' }, '专项细读（为什么有效 / 如何复用 / 适用范围 / 反例）'),
        h('form', { className: 'nw-list', onSubmit: runDeepRead },
          field('主题或想研究的问题（可只填主题，自动检索相关章节）', h('input', { className: 'nw-input', value: topic, placeholder: '例如：悬念如何逐层收紧；旧物如何承担伏笔', onChange: e => setTopic(e.target.value) })),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 140px' } }, field('聚焦章节（可空）', h('select', { className: 'nw-select', value: deepChapter, onChange: e => setDeepChapter(e.target.value) },
            h('option', { value: '' }, '按主题检索'), chapters.map(row => h('option', { key: row.chapterId, value: row.chapterId }, `${row.title || NW_CHAPTER_PENDING_TEXT}`))))),
            h('div', { style: { flex: '0 1 110px' } }, field('片段编号（可空）', h('input', { className: 'nw-input', value: deepSegment, placeholder: '如 s2', disabled: !deepChapter, onChange: e => setDeepSegment(e.target.value) })))),
          h('div', { className: 'nw-row' },
            h('button', { type: 'submit', className: 'nw-btn nw-btn-primary', disabled: deepBusy }, deepBusy ? '正在细读…' : '开始专项细读'),
            h('span', { className: 'nw-muted nw-small' }, '单次模型调用；结果与证据出处存入学习笔记，不写正文。'))),
        (data?.deepReads || []).length === 0 ? h('div', { className: 'nw-muted nw-small' }, '还没有专项细读。') : h('div', { className: 'nw-list' }, (data?.deepReads || []).map(item => h('details', { key: item.id, className: 'nw-item' },
          h('summary', { style: { cursor: 'pointer' } }, `${item.title} · ${fmtTime(item.createdAt)}`),
          h('div', { className: 'nw-small', style: { marginTop: 6, whiteSpace: 'pre-wrap' } },
            item.topic ? `主题：${item.topic}\n` : '', item.focus ? `聚焦：${item.focus}\n` : '', item.verdict ? `结论：${item.verdict}\n` : '',
            (item.whyItWorks || []).map((why, index) => `为何有效 ${index + 1}：${why.point} — ${why.explanation}${why.evidence?.length ? `（${why.evidence.map(ev => `「${ev.quote}」${ev.verified === false ? '[未回查]' : ''}`).join('；')}）` : ''}`).join('\n'),
            item.mechanisms?.length ? `\n机制：${item.mechanisms.join('、')}` : '',
            (item.reuseSteps || []).length ? `\n如何复用：\n${item.reuseSteps.map((step, index) => `${index + 1}. ${step.step}${step.note ? `（${step.note}）` : ''}`).join('\n')}` : '',
            (item.scope || []).length ? `\n适用范围：\n${item.scope.map(step => `· ${step.situation}${step.fit ? `：${step.fit}` : ''}`).join('\n')}` : '',
            (item.counterexamples || []).length ? `\n反例 / 不适用：\n${item.counterexamples.map(step => `· ${step.situation}${step.whyNot ? `：${step.whyNot}` : ''}${step.instead ? `；改用：${step.instead}` : ''}`).join('\n')}` : '',
            item.evidenceSummary ? `\n证据：${item.evidenceSummary.verified}/${item.evidenceSummary.total} 条已回查${item.evidenceSummary.unverified ? `；${item.evidenceSummary.unverified} 条未回查原文` : ''}` : ''))))
      ))

      return h('div', { className: 'nw-body' }, ...children)
    }

    function KnowledgeEditor({ initial, workId, workTitle, isNew, busy, onSave, onCancel }) {
      const [draft, setDraft] = useState(() => ({
        name: initial?.name || '', dimension: initial?.dimension || '情节', scope: initial?.scope || (workId ? 'work' : 'general'),
        practice: initial?.practice || '', whenToUse: initial?.whenToUse || '', effect: initial?.effect || '', exceptions: initial?.exceptions || '',
        genres: genresToInput(initial?.genres), authorNote: initial?.authorNote || '', status: initial?.status || 'active', favorite: Boolean(initial?.favorite),
        rating: initial?.rating ?? '', chapterId: initial?.source?.chapterId || '', chapterTitle: initial?.source?.chapterTitle || '',
        segmentId: initial?.source?.segmentId || '', quote: initial?.source?.quote || '', sourceWorkId: initial?.source?.workId || workId || '',
        workId: initial?.workId || workId || '', workTitle: initial?.workTitle || workTitle || '',
      }))
      const set = (key, value) => setDraft(prev => ({ ...prev, [key]: value }))
      const submit = event => {
        event.preventDefault()
        const payload = {
          ...(isNew ? {} : { id: initial.id }), name: draft.name, dimension: draft.dimension, scope: draft.scope,
          practice: draft.practice, whenToUse: draft.whenToUse, effect: draft.effect, exceptions: draft.exceptions,
          genres: draft.genres, authorNote: draft.authorNote, status: draft.status, favorite: draft.favorite,
          ...(draft.rating === '' ? {} : { rating: Number(draft.rating) }),
          workId: draft.scope === 'work' ? (draft.workId || '') : '', workTitle: draft.scope === 'work' ? (draft.workTitle || '') : '',
          source: { workId: draft.sourceWorkId || '', workTitle: draft.workTitle || '', chapterId: draft.chapterId, chapterTitle: draft.chapterTitle, segmentId: draft.segmentId, quote: draft.quote },
          ...(initial?.origin === 'comparison' ? { origin: 'comparison', ...(initial.comparison ? { comparison: initial.comparison } : {}) } : {}),
        }
        onSave(payload)
      }
      return h('form', { className: 'nw-dialog', onSubmit: submit },
        h('div', { className: 'nw-muted nw-small' }, '通用条目用于跨书复用；作品专属条目只带作品编号查阅。'),
        h('div', { className: 'nw-row' },
          h('div', { style: { flex: '1 1 140px' } }, field('名称 *', h('input', { className: 'nw-input', value: draft.name, onChange: e => set('name', e.target.value) }))),
          h('div', { style: { flex: '0 1 90px' } }, field('维度', h('select', { className: 'nw-select', value: draft.dimension, onChange: e => set('dimension', e.target.value) }, KB_DIMENSIONS.map(item => h('option', { key: item, value: item }, item))))),
          h('div', { style: { flex: '0 1 100px' } }, field('归属', h('select', { className: 'nw-select', value: draft.scope, onChange: e => set('scope', e.target.value) },
            h('option', { value: 'work' }, '作品专属'), h('option', { value: 'general' }, '跨作品通用'))))),
        h('div', { className: 'nw-row' },
          h('div', { style: { flex: '1 1 120px' } }, field('作品编号（专属时）', h('input', { className: 'nw-input', value: draft.workId, onChange: e => set('workId', e.target.value) }))),
          h('div', { style: { flex: '1 1 120px' } }, field('作品名', h('input', { className: 'nw-input', value: draft.workTitle, onChange: e => set('workTitle', e.target.value) })))),
        field('做法', h('textarea', { className: 'nw-textarea', rows: 2, value: draft.practice, onChange: e => set('practice', e.target.value) })),
        field('适用场景', h('textarea', { className: 'nw-textarea', rows: 2, value: draft.whenToUse, onChange: e => set('whenToUse', e.target.value) })),
        field('效果 / 理由', h('textarea', { className: 'nw-textarea', rows: 2, value: draft.effect, onChange: e => set('effect', e.target.value) })),
        field('例外 / 反例', h('textarea', { className: 'nw-textarea', rows: 2, value: draft.exceptions, onChange: e => set('exceptions', e.target.value) })),
        field('题材范围（可空，多个用逗号或顿号分隔）', h('input', { className: 'nw-input', value: draft.genres, placeholder: '例如：悬疑、都市、奇幻', onChange: e => set('genres', e.target.value) })),
        field('作者评价 / 批注', h('textarea', { className: 'nw-textarea', rows: 2, value: draft.authorNote, onChange: e => set('authorNote', e.target.value) })),
        h('div', { className: 'nw-row' },
          h('div', { style: { flex: '1 1 100px' } }, field('来源章节', h('input', { className: 'nw-input', value: draft.chapterId, onChange: e => set('chapterId', e.target.value) }))),
          h('div', { style: { flex: '1 1 120px' } }, field('来源章节标题', h('input', { className: 'nw-input', value: draft.chapterTitle, onChange: e => set('chapterTitle', e.target.value) }))),
          h('div', { style: { flex: '0 1 90px' } }, field('片段编号', h('input', { className: 'nw-input', value: draft.segmentId, onChange: e => set('segmentId', e.target.value) })))),
        field('来源引文', h('textarea', { className: 'nw-textarea', rows: 2, value: draft.quote, onChange: e => set('quote', e.target.value) })),
        h('div', { className: 'nw-row' },
          h('div', { style: { flex: '0 1 100px' } }, field('状态', h('select', { className: 'nw-select', value: draft.status, onChange: e => set('status', e.target.value) },
            h('option', { value: 'active' }, '启用'), h('option', { value: 'candidate' }, '待筛选（未启用）'), h('option', { value: 'disabled' }, '停用')))),
          h('div', { style: { flex: '0 1 90px' } }, field('评分（0–5）', h('select', { className: 'nw-select', value: draft.rating, onChange: e => set('rating', e.target.value) },
            h('option', { value: '' }, '未评分'), [0, 1, 2, 3, 4, 5].map(value => h('option', { key: value, value }, String(value)))))),
          h('label', { className: 'nw-checkrow', style: { alignSelf: 'flex-end', marginBottom: 6 } }, h('input', { type: 'checkbox', checked: draft.favorite, onChange: e => set('favorite', e.target.checked) }), h('span', null, '收藏'))),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: onCancel }, '取消'),
          h('button', { type: 'submit', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy }, busy ? '保存中…' : '保存学习条目')))
    }

    function KnowledgePanel({ call, workId, workTitle, onOpenEvidence }) {
      const [items, setItems] = useState([])
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      const [query, setQuery] = useState('')
      const [scope, setScope] = useState('')
      const [dimension, setDimension] = useState('')
      const [status, setStatus] = useState('')
      const [favoriteOnly, setFavoriteOnly] = useState(false)
      const [includeDisabled, setIncludeDisabled] = useState(false)
      const [editing, setEditing] = useState(null)

      const load = async silent => {
        if (!silent) setLoading(true)
        try {
          const value = await call('listKnowledge', {
            query, ...(workId ? { workId } : {}), ...(scope ? { scope } : {}), ...(dimension ? { dimension } : {}),
            ...(status ? { status } : {}), ...(favoriteOnly ? { favorite: true } : {}), includeDisabled, limit: 100,
          })
          setItems(value.items || [])
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { if (!silent) setLoading(false) }
      }
      useEffect(() => { load() }, [workId, scope, dimension, status, favoriteOnly, includeDisabled])
      const submitSearch = event => { event.preventDefault(); load() }
      const save = async payload => {
        setBusy(true); setNotice(null)
        try { await call('saveKnowledge', payload); setEditing(null); setNotice({ kind: 'success', text: '学习条目已保存。' }); await load(true) }
        catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setBusy(false) }
      }
      const manage = async (id, action, extra) => {
        if (action === 'delete' && !window.confirm('确认删除这条学习记录？')) return
        setBusy(true); setNotice(null)
        try { await call('manageKnowledge', { id, action, ...(extra || {}) }); await load(true) }
        catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setBusy(false) }
      }
      const children = []
      children.push(h(Notice, { key: 'notice', notice, onDismiss: () => setNotice(null) }))
      children.push(h('div', { key: 'filters', className: 'nw-section-block' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-section-title' }, '学到的写法'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => setEditing({ isNew: true }) }, '＋ 新增条目')),
        h('div', { className: 'nw-muted nw-small' }, workId ? `当前作品《${workTitle || workId}》的专属条目 + 跨作品通用写法。` : '只显示跨作品通用写法。'),
        h('form', { className: 'nw-row', onSubmit: submitSearch },
          h('input', { className: 'nw-input', style: { flex: '1 1 150px' }, value: query, placeholder: '搜索名称、做法、场景、理由、来源…', onChange: e => setQuery(e.target.value) }),
          h('button', { type: 'submit', className: 'nw-btn' }, '搜索'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => load(true) }, '刷新')),
        h('div', { className: 'nw-row' },
          h('select', { className: 'nw-select', style: { flex: '0 1 110px' }, value: scope, 'aria-label': '归属筛选', onChange: e => setScope(e.target.value) },
            h('option', { value: '' }, '全部归属'), h('option', { value: 'general' }, '跨作品通用'), ...(workId ? [h('option', { key: 'work', value: 'work' }, '本作品专属')] : [])),
          h('select', { className: 'nw-select', style: { flex: '0 1 90px' }, value: dimension, 'aria-label': '维度筛选', onChange: e => setDimension(e.target.value) },
            h('option', { value: '' }, '全部维度'), KB_DIMENSIONS.map(item => h('option', { key: item, value: item }, item))),
          h('select', { className: 'nw-select', style: { flex: '0 1 110px' }, value: status, 'aria-label': '状态筛选', onChange: e => setStatus(e.target.value) },
            h('option', { value: '' }, '全部状态'), h('option', { value: 'active' }, '启用'), h('option', { value: 'candidate' }, '待筛选（未启用）'), h('option', { value: 'disabled' }, '已停用')),
          h('label', { className: 'nw-checkrow' }, h('input', { type: 'checkbox', checked: favoriteOnly, onChange: e => setFavoriteOnly(e.target.checked) }), h('span', null, '只看收藏')),
          h('label', { className: 'nw-checkrow' }, h('input', { type: 'checkbox', checked: includeDisabled, onChange: e => setIncludeDisabled(e.target.checked) }), h('span', null, '含已停用')))))
      if (editing) children.push(h('div', { key: 'editor', className: 'nw-section-block' },
        h('div', { className: 'nw-section-title' }, editing.isNew ? '新增学习条目' : '编辑学习条目'),
        h(KnowledgeEditor, { key: editing.isNew ? 'new' : editing.item.id, initial: editing.item || null, workId, workTitle, isNew: Boolean(editing.isNew), busy, onCancel: () => setEditing(null), onSave: save })))
      if (loading) children.push(h('div', { key: 'loading', className: 'nw-muted' }, '正在读取学到的写法…'))
      if (!loading && items.length === 0) children.push(h('div', { key: 'empty', className: 'nw-card nw-empty' },
        h('div', { className: 'nw-card-title' }, '没有匹配的学习条目'),
        h('div', { className: 'nw-muted' }, '先在“学习笔记”里完成逐章分析与汇总，自动学习会产出作品专属手法和通用写法（待筛选）；也可以手动新增。'),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-primary nw-btn-small', disabled: busy, onClick: () => setEditing({ isNew: true }) }, '新增写法'))))
      children.push(h('div', { key: 'items', className: 'nw-list' }, items.map(item => h('div', { key: item.id, className: 'nw-item' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-item-title' }, item.name),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag' }, item.dimension || '其他'),
            h('span', { className: `nw-tag ${item.scope === 'general' ? '' : 'nw-tag-accent'}` }, item.scope === 'general' ? '跨作品通用' : '作品专属'),
            h('span', { className: `nw-tag ${item.status === 'candidate' ? 'nw-tag-accent' : item.status === 'disabled' ? 'nw-tag-error' : ''}` }, item.status === 'active' ? '启用' : item.status === 'candidate' ? '待筛选（未启用）' : '已停用'),
            h('span', { className: 'nw-tag' }, originText(item.origin)))),
        h('div', { className: 'nw-muted nw-small' }, `${item.workTitle || (item.scope === 'general' ? '通用写法' : item.workId)}${item.rating !== null && item.rating !== undefined ? ` · 评分 ${item.rating}/5` : ''}${item.favorite ? ' · ⭐ 收藏' : ''}`),
        item.practice ? h('div', { className: 'nw-knowledge-text' }, h('span', { className: 'nw-muted' }, '做法：'), item.practice) : null,
        item.whenToUse ? h('div', { className: 'nw-knowledge-text' }, h('span', { className: 'nw-muted' }, '适用：'), item.whenToUse) : null,
        item.effect ? h('div', { className: 'nw-knowledge-text' }, h('span', { className: 'nw-muted' }, '效果 / 理由：'), item.effect) : null,
        item.exceptions ? h('div', { className: 'nw-knowledge-text' }, h('span', { className: 'nw-muted' }, '例外 / 反例：'), item.exceptions) : null,
        h('div', { className: 'nw-knowledge-text' }, h('span', { className: 'nw-muted' }, '题材范围：'), genresText(item.genres)),
        (Array.isArray(item.evidenceLinks) && item.evidenceLinks.length > 0) ? h('div', { className: 'nw-muted nw-small' }, `反馈证据（${item.evidenceLinks.length}）：${item.evidenceLinks.map(link => `${link.feedbackId}（${link.relation === 'counter' ? '反例' : '支持'}）`).join('、')}`) : null,
        (item.needsNarrowing || item.conditionWarning) ? h('div', { className: 'nw-alert nw-alert-warn' },
          typeof item.conditionWarning === 'string' && item.conditionWarning ? item.conditionWarning : '收到反例提示：当前适用条件可能不够具体，建议收窄范围。') : null,
        (!Array.isArray(item.evidenceLinks) || item.evidenceLinks.length === 0) && item.status === 'disabled' ? h('div', { className: 'nw-muted nw-small' }, '当前没有反馈证据支撑，已停用。') : null,
        item.authorNote ? h('div', { className: 'nw-knowledge-text' }, h('span', { className: 'nw-muted' }, '作者评价：'), item.authorNote) : null,
        item.source ? h('div', { className: 'nw-muted nw-small' },
          `来源：${item.source.workTitle || item.source.workId || ''}${item.source.chapterTitle || item.source.chapterId ? ` · ${item.source.chapterTitle || '关联章节'}` : ''}${item.source.quote ? `：「${item.source.quote}」` : ''}`,
          onOpenEvidence && item.source.quote && item.source.chapterId && (item.source.workId || workId) ? h('button', {
            type: 'button', className: 'nw-btn nw-btn-small', style: { marginLeft: 6 },
            onClick: () => onOpenEvidence({ workId: item.source.workId || workId, chapterId: item.source.chapterId, quote: item.source.quote }),
          }, '回查原文出处') : null) : null,
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => setEditing({ item }) }, '编辑'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => manage(item.id, item.favorite ? 'unfavorite' : 'favorite') }, item.favorite ? '取消收藏' : '收藏'),
          item.status === 'active'
            ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => manage(item.id, 'disable') }, '停用')
            : h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => manage(item.id, 'enable') }, item.status === 'candidate' ? '采用' : '启用'),
          h('select', { className: 'nw-select', style: { width: 86 }, value: item.rating ?? '', 'aria-label': `给 ${item.name} 评分`, disabled: busy, onChange: e => manage(item.id, 'rate', { rating: e.target.value === '' ? null : Number(e.target.value) }) },
            h('option', { value: '' }, '未评分'), [0, 1, 2, 3, 4, 5].map(value => h('option', { key: value, value }, `${value} 分`))),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => manage(item.id, 'delete') }, '删除'))))))
      return h('div', { className: 'nw-body' }, ...children)
    }
