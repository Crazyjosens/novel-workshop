
    // ---------- Stage 05: quality, review, versions, feedback, legacy import ----------

    const QUALITY_SOURCE_TEXT = { renwei: 'Renwei 局部诊断', 'oh-story': 'Oh Story 重复/退化', style: '文风特点对照' }
    const FEEDBACK_ACTOR_TEXT = { author: '作者', ai: 'AI 改稿' }
    const FEEDBACK_DECISION_TEXT = { accepted: '已采用', rejected: '已退回', pending: '待作者处理', neutral: '未置评' }
    const FEEDBACK_CLASS_TEXT = { 'fact-correction': '事实修正', preference: '长期偏好', unclassified: '未分类' }
    const FEEDBACK_SOURCE_TEXT = {
      'manual-edit': '作者亲改', 'ai-revision': 'AI 改稿', 'trial-feedback': '试写反馈', rating: '评分',
      'review-accept': '采纳旁批', 'review-edit-accept': '编辑后采纳', 'review-reject': '拒绝旁批',
      'review-misjudgment': '审稿误判', 'candidate-composition': '多稿组合',
    }

    function splitQuotesInput(value) {
      return String(value || '').split(/\n+/).map(item => item.trim()).filter(item => item.length >= 2)
    }
    function parseParagraphInput(value) {
      return String(value || '').split(/[,，\s]+/).map(item => Number(item)).filter(item => Number.isInteger(item) && item > 0)
    }
    function diffLineStyle(type) {
      if (type === 'delete') return { padding: '3px 6px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', borderLeft: '3px solid #dc2626', background: 'rgba(220,38,38,.08)', marginBottom: 3 }
      if (type === 'insert') return { padding: '3px 6px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', borderLeft: '3px solid #16a34a', background: 'rgba(22,163,74,.08)', marginBottom: 3 }
      return { padding: '2px 6px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--nw-muted)', marginBottom: 2 }
    }

    function reviewScopeLabel(scope) {
      if (!scope) return ''
      const provided = Number(scope.providedChars)
      const total = Number(scope.totalChars)
      const counts = Number.isFinite(provided) && Number.isFinite(total) ? `（提供 ${provided} / 共 ${total} 字）` : ''
      return `${scope.complete ? '覆盖整章正文' : '仅覆盖部分正文'}${counts}`
    }

    const SCENE_HINT_FIELDS = ['action', 'resistance', 'consequence']
    function emptySceneHintFields() {
      return { action: '', resistance: '', consequence: '' }
    }
    function plainTextOf(value) {
      if (value === null || value === undefined) return ''
      if (typeof value === 'string') return value.trim()
      if (typeof value === 'number' || typeof value === 'boolean') return String(value)
      if (Array.isArray(value)) return value.map(plainTextOf).filter(Boolean).join('；')
      if (typeof value === 'object') {
        for (const key of ['text', 'summary', 'description', 'value', 'label', 'content']) {
          const text = plainTextOf(value[key])
          if (text) return text
        }
      }
      return ''
    }
    function sceneHintFields(value) {
      const source = value && typeof value === 'object' ? value : {}
      const fields = {}
      for (const key of SCENE_HINT_FIELDS) fields[key] = typeof source[key] === 'string' ? source[key] : ''
      return fields
    }
    function sameSceneHint(left, right) {
      const a = sceneHintFields(left)
      const b = sceneHintFields(right)
      return SCENE_HINT_FIELDS.every(key => a[key] === b[key])
    }
    function downstreamClassMeta(classification) {
      if (classification === 'fact-conflict') return { label: '待查冲突', tone: 'nw-tag-error' }
      if (classification === 'possible-intentional') return { label: '可能有意', tone: 'nw-tag-accent' }
      return { label: '证据不足', tone: '' }
    }
    function downstreamKnowledgeHint(item) {
      const subtype = String(item?.subtype || '')
      const label = String(item?.label || '')
      const reason = String(item?.reason || '')
      if (/consistent[-_]?with[-_]?knowledge|knowledge[-_]?consistent/i.test(subtype)) return true
      return /可能符合当时认知|符合当时认知/.test(`${label} ${reason}`)
    }
    function downstreamConfidenceText(value) {
      if (value === null || value === undefined || value === '') return ''
      if (typeof value === 'number' && Number.isFinite(value)) return value >= 0 && value <= 1 ? `${Math.round(value * 100)}%` : String(value)
      const text = String(value).trim()
      if (/^high$/i.test(text)) return '高'
      if (/^med(ium)?$/i.test(text)) return '中'
      if (/^low$/i.test(text)) return '低'
      return text
    }
    function evidenceVerifyBase(evidence) {
      const label = String(evidence?.statusLabel || '').trim()
      if (/^待核/.test(label)) return '待核'
      if (evidence?.verified === true || /^(已核对|已核|已回查|已在章纲命中|已命中)/.test(label)) return '已核'
      if (evidence?.verified === false || /^(未核实|未核|未命中)/.test(label)) return '未核'
      return '待核'
    }
    function evidenceVerifyTone(evidence) {
      const base = evidenceVerifyBase(evidence)
      if (base === '已核') return 'nw-tag-accent'
      if (base === '未核') return 'nw-tag-error'
      return ''
    }
    function reviewEvidenceItems(value) {
      if (!value) return []
      if (Array.isArray(value)) return value.filter(item => item && typeof item === 'object')
      if (value.chapters && typeof value.chapters === 'object' && !Array.isArray(value.chapters)) {
        return Object.entries(value.chapters).flatMap(([chapterId, packet]) => {
          const items = Array.isArray(packet?.items) ? packet.items : []
          return items.filter(item => item && typeof item === 'object').map(item => ({
            ...item,
            chapterId: item.chapterId || chapterId,
          }))
        })
      }
      return (Array.isArray(value.items) ? value.items : []).filter(item => item && typeof item === 'object')
    }

    const ANNOTATION_KIND_OPTIONS = [
      ['tone', '改口吻'], ['less-explanation', '减少过度解释'], ['rewrite', '局部改写'], ['annotate', '只批注'],
    ]
    const ANNOTATION_KIND_DEFAULT_INSTRUCTION = {
      tone: '只调整选中片段的叙述口吻，使它更贴合上下文；不要整章重写，选段之外逐字保留。',
      'less-explanation': '只处理选中片段，减少过度解释，把可由动作、对白或留白传达的信息交还给场景；不要整章重写，选段之外逐字保留。',
      rewrite: '只局部改写选中片段，保留原意与必要信息；不要整章重写，选段之外逐字保留。',
      annotate: '只批注选中片段，指出具体问题并给出改前改后建议；不要直接改写整章，选段之外保持不动。',
    }
    const REVIEW_SCOPE_TYPE_OPTIONS = [
      ['chapter', '单章'], ['range', '当前选区或范围'], ['volume', '按卷'], ['book', '全书'], ['interval', '自定间隔'],
    ]
    const FALLBACK_REVIEW_DIMENSIONS = [
      { id: 'character-motivation', label: '人物动机' },
      { id: 'plot-causality', label: '情节因果' },
      { id: 'dialogue-distinction', label: '对白辨识度' },
      { id: 'setting-knowledge', label: '设定与认知' },
      { id: 'ai-overexplain', label: 'AI 腔和过度解释' },
      { id: 'pacing-expectation', label: '节奏与期待' },
      { id: 'original-features', label: '原作特点' },
      { id: 'foreshadow-impact', label: '伏笔与后文影响' },
      { id: 'typos-repetition', label: '错字病句重复' },
      { id: 'reader-experience', label: '读者体验' },
      { id: 'custom', label: '自定义' },
    ]
    const FALLBACK_REVIEW_PERSPECTIVES = [
      { id: 'general-reader', label: '普通读者' },
      { id: 'returning-reader', label: '原作老读者' },
      { id: 'plot-reader', label: '剧情读者' },
      { id: 'character-reader', label: '人物与感情戏读者' },
      { id: 'editor', label: '编辑' },
      { id: 'custom', label: '自定义视角' },
    ]
    const COVERAGE_READ_STATUS = new Set(['done', 'read', 'covered', 'reviewed', 'ok', 'success', 'included', 'complete'])
    const COVERAGE_UNCOVERED_STATUS = new Set(['missing', 'uncovered', 'skipped', 'pending', 'not-read', 'not_read', 'not-covered', 'not_covered', 'not-reviewed', 'not_reviewed', 'unreviewed', 'excluded', 'out-of-range'])
    const COVERAGE_FAILED_STATUS = new Set(['failed', 'failure', 'error', 'errored'])

    function normalizeReviewOptionList(value, fallback) {
      const list = Array.isArray(value) ? value : []
      const seen = new Set()
      const normalized = []
      for (const item of list) {
        const id = typeof item === 'string' ? item : String(item?.id ?? item?.value ?? '')
        if (!id || seen.has(id)) continue
        seen.add(id)
        const label = typeof item === 'string' ? item : String(item?.label ?? item?.name ?? id)
        normalized.push({ id, label })
      }
      return normalized.length ? normalized : fallback.map(item => ({ ...item }))
    }
    function reviewActionLabel(action) {
      if (action === 'annotate') return '旁批/逐条'
      return action === 'review' ? '审稿' : '改稿'
    }
    function annotationIdOf(issue) {
      return String(issue?.annotationId || issue?.id || '')
    }
    function annotationDispositionLabel(issue) {
      const value = String(issue?.disposition || '')
      if (value === 'accepted') return '已采纳'
      if (value === 'edit-accepted' || value === 'edited-accepted') return '编辑后采纳'
      if (value === 'rejected') return '已拒绝'
      if (value === 'misjudged') return '已标误判'
      if (value === 'relocate' || value === 'needs-relocation') return '需重新定位'
      return value || '待处理'
    }
    function issueSourceMismatch(issue, currentVersionId) {
      const source = issue?.sourceVersionId
      return Boolean(source && currentVersionId && String(source) !== String(currentVersionId))
    }
    function issueNeedsRelocation(issue) {
      return Boolean(issue?.stale || issue?.needsRelocation || issue?.quoteVerified === false
        || !String(issue?.quote || '').trim()
        || ['relocate', 'needs-relocation', 'relocated'].includes(String(issue?.disposition || '')))
    }
    function issueBlockedForApply(issue, currentVersionId) {
      return issueNeedsRelocation(issue) || issueSourceMismatch(issue, currentVersionId)
    }
    function candidateSetCandidates(job) {
      if (!job) return []
      if (Array.isArray(job.candidates)) return job.candidates.filter(item => item && typeof item === 'object')
      if (Array.isArray(job.candidateSet?.candidates)) return job.candidateSet.candidates.filter(item => item && typeof item === 'object')
      if (Array.isArray(job.set?.candidates)) return job.set.candidates.filter(item => item && typeof item === 'object')
      return []
    }
    function splitCandidateParagraphs(text) {
      const value = String(text ?? '').replace(/\r\n?/g, '\n')
      const list = []
      let offset = 0
      let ordinal = 0
      for (const line of value.split('\n')) {
        const start = offset
        const end = start + line.length
        if (line.trim()) {
          ordinal += 1
          list.push({ index: ordinal, text: line, start, end })
        }
        offset = end + 1
      }
      return list
    }
    function coverageItemText(item) {
      if (typeof item === 'string') return item
      if (!item || typeof item !== 'object') return ''
      const chapter = item.chapterTitle || item.title || (item.chapterId ? NW_CHAPTER_PENDING_TEXT : '')
      const paragraphStart = item.paragraphStart ?? item.paragraphsFrom
      const paragraphEnd = item.paragraphEnd ?? item.paragraphsTo ?? paragraphStart
      const range = paragraphStart !== undefined || paragraphEnd !== undefined
        ? `第 ${paragraphStart ?? '?'}–${paragraphEnd ?? '?'} 段`
        : (item.start !== undefined || item.end !== undefined) ? `字 ${item.start ?? '?'}–${item.end ?? '?'}` : ''
      const detail = item.label || item.reason || item.note || (typeof item.error === 'string' ? item.error : item.error?.message) || ''
      const incomplete = item.complete === false ? '未完整覆盖所选范围' : ''
      const omitted = Array.isArray(item.omittedParagraphs) && item.omittedParagraphs.length ? `未提供段落 ${item.omittedParagraphs.join('、')}` : ''
      return [chapter, range, detail, incomplete, omitted].filter(Boolean).join(' · ')
    }
    function reviewCoverageGroups(job) {
      const groups = { read: [], uncovered: [], failed: [] }
      const pushItem = (bucket, item) => {
        const text = coverageItemText(item)
        if (text) groups[bucket].push(text)
      }
      const addList = (bucket, list) => {
        if (!Array.isArray(list)) return
        for (const item of list) pushItem(bucket, item)
      }
      const coverage = job?.coverage && typeof job.coverage === 'object' ? job.coverage : null
      if (coverage) {
        addList('read', coverage.coveredChapters || coverage.read || coverage.covered || coverage.done)
        addList('uncovered', coverage.uncoveredChapters || coverage.uncovered || coverage.missing || coverage.skipped)
        addList('failed', coverage.failedRanges || coverage.failed || coverage.errors || coverage.errorItems)
        if (Array.isArray(coverage.items)) {
          for (const item of coverage.items) {
            const status = String(item?.status || '').toLowerCase()
            const bucket = COVERAGE_FAILED_STATUS.has(status) ? 'failed'
              : (COVERAGE_UNCOVERED_STATUS.has(status) || item?.covered === false) ? 'uncovered' : 'read'
            pushItem(bucket, item)
          }
        }
      }
      if (Array.isArray(job?.coverageItems)) {
        for (const item of job.coverageItems) {
          const status = String(item?.status || item?.state || '').toLowerCase()
          const bucket = COVERAGE_FAILED_STATUS.has(status) ? 'failed'
            : (COVERAGE_UNCOVERED_STATUS.has(status) || item?.covered === false || item?.read === false) ? 'uncovered' : 'read'
          pushItem(bucket, item)
        }
      }
      if (!groups.read.length && !groups.uncovered.length && !groups.failed.length) return null
      return groups
    }
    function reportValueLines(value) {
      if (value === null || value === undefined || value === '') return []
      if (Array.isArray(value)) return value.map(item => plainTextOf(item)).filter(Boolean)
      const text = plainTextOf(value)
      return text ? [text] : []
    }
    function readerReportGroups(report) {
      if (!report) return []
      if (typeof report === 'string') return [{ title: '模拟读者反馈', items: [report.trim()].filter(Boolean) }]
      if (typeof report !== 'object') return [{ title: '模拟读者反馈', items: [String(report)] }]
      const pick = keys => {
        for (const key of keys) {
          const value = report[key]
          if (value !== undefined && value !== null && value !== '' && (!Array.isArray(value) || value.length > 0)) return value
        }
        return undefined
      }
      const specs = [
        ['读到这里有什么依据', ['basis', 'evidence', 'grounds', 'basedOn', 'reasoning']],
        ['接下来想知道', ['nextWant', 'next_want', 'wantNext', 'wantsToKnow', 'wantToKnow', 'curiosity', 'nextQuestions', 'questions', 'wonder']],
        ['仍看不懂', ['confusion', 'confusions', 'confusing', 'unclear', 'notUnderstood', 'puzzling', 'confused']],
        ['事前期待', ['priorExpectation', 'priorExpectations', 'beforeExpectation', 'expectationBefore']],
        ['事后意外', ['afterSurprise', 'surprise', 'unexpected', 'postSurprise']],
        ['缺线索', ['missingClues', 'missing_clues', 'missing', 'missingInformation', 'clueGaps']],
        ['读到这里形成的期待', ['expectations', 'expectation']],
        ['总体感受', ['summary', 'overall', 'note', 'comment']],
      ]
      const groups = []
      for (const [title, keys] of specs) {
        const items = reportValueLines(pick(keys))
        if (items.length) groups.push({ title, items })
      }
      return groups
    }
    function isReaderEditorPerspective(id, options) {
      const option = (options || []).find(item => item.id === id)
      const text = `${id || ''} ${option?.label || ''}`
      return /(^|[-_\s])editor($|[-_\s])|编辑/i.test(text)
    }

    function QualityPanel({ call, workId, chapters, chapterId, onChapterChange, onReload, onRewrite, setNotice, onLocate, onLocateOutline, onOpenHistory, onOpenFeedback, editorBase, selectionInfo, editorDirty }) {
      const qualityChapterIndex = nwBuildChapterIndex(chapters, { fullDirectory: true })
      const qualityChapterLabel = (id, recordedTitle = '') => nwChapterDisplayName(id || '', qualityChapterIndex, { recordedTitle })
      const qualityVersionLabel = id => nwVersionDisplayName(id, nwFindVersionMeta(id, chapters))
      const [result, setResult] = useState(null)
      const [settings, setSettings] = useState(null)
      const [loading, setLoading] = useState(false)
      const [running, setRunning] = useState(false)
      const [job, setJob] = useState(null)
      const [jobs, setJobs] = useState([])
      const [action, setAction] = useState('review')
      const [rounds, setRounds] = useState(1)
      const [instructions, setInstructions] = useState('')
      const [modelOverride, setModelOverride] = useState('')
      const [preserveText, setPreserveText] = useState('')
      const [targetText, setTargetText] = useState('')
      const [showIgnored, setShowIgnored] = useState(false)
      const [busy, setBusy] = useState(false)
      const [annotateKind, setAnnotateKind] = useState('tone')
      const [annotateInstructions, setAnnotateInstructions] = useState('')
      const [annotateBusy, setAnnotateBusy] = useState(false)
      const [disposingKey, setDisposingKey] = useState('')
      const [issueDrafts, setIssueDrafts] = useState({})
      const [rememberable, setRememberable] = useState({})
      const [reviewOptions, setReviewOptions] = useState(() => ({
        dimensions: FALLBACK_REVIEW_DIMENSIONS.map(item => ({ ...item })),
        perspectives: FALLBACK_REVIEW_PERSPECTIVES.map(item => ({ ...item })),
      }))
      const [deepDims, setDeepDims] = useState(() => FALLBACK_REVIEW_DIMENSIONS.filter(item => item.id !== 'custom').slice(0, 6).map(item => item.id))
      const [deepPerspective, setDeepPerspective] = useState('editor')
      const [deepCustomPerspective, setDeepCustomPerspective] = useState('')
      const [deepScopeType, setDeepScopeType] = useState('chapter')
      const [deepVolumeId, setDeepVolumeId] = useState('')
      const [deepStartChapterId, setDeepStartChapterId] = useState('')
      const [deepEndChapterId, setDeepEndChapterId] = useState('')
      const [deepChapterStep, setDeepChapterStep] = useState('1')
      const [deepReaderMode, setDeepReaderMode] = useState(false)
      const [deepReadingChapterId, setDeepReadingChapterId] = useState('')
      const [deepReadingParagraph, setDeepReadingParagraph] = useState('1')
      const [deepInstructions, setDeepInstructions] = useState('')
      const [deepCustomDimension, setDeepCustomDimension] = useState('')
      const [deepBusy, setDeepBusy] = useState(false)
      const [periodicEnabled, setPeriodicEnabled] = useState(false)
      const [settingsSaving, setSettingsSaving] = useState(false)
      const active = Boolean(job && ['queued', 'running'].includes(job.status))
      const currentChapter = (chapters || []).find(item => item.id === chapterId) || null
      const activeSelection = selectionInfo && selectionInfo.chapterId === chapterId && selectionInfo.quote ? selectionInfo : null
      const currentReviewVersionId = currentChapter?.selectedVersionId
        || (editorBase && editorBase.chapterId === chapterId && editorBase.versionId && editorBase.versionId !== 'original' ? editorBase.versionId : null)
        || (activeSelection && activeSelection.canAnnotateVersion ? activeSelection.versionId : null) || null
      const volumeOptions = useMemo(() => {
        const seen = new Set()
        const list = []
        for (const chapter of chapters || []) {
          const volume = chapter.volume || null
          const id = chapter.volumeId || volume?.id || ''
          if (!id || seen.has(id)) continue
          seen.add(id)
          list.push({ id, title: volume?.title || id, order: Number(volume?.order) || 0 })
        }
        return list.sort((left, right) => left.order - right.order || String(left.id).localeCompare(String(right.id)))
      }, [chapters])
      const deepPerspectiveEditor = isReaderEditorPerspective(deepPerspective, reviewOptions.perspectives)

      const loadChecks = async () => {
        if (!chapterId) return
        try { const res = await call('getChecks', { workId, chapterId }); setResult(res.result); setSettings(res.settings) }
        catch (error) { setNotice('error', `读取检查结果失败：${messageOf(error)}`) }
      }
      const loadJobs = async () => {
        if (!chapterId) return
        try {
          const res = await call('getReview', { workId, chapterId })
          setJobs(res.jobs || [])
          const latestActive = (res.jobs || []).find(item => ['queued', 'running'].includes(item.status))
          if (latestActive) setJob(latestActive)
        } catch {}
      }
      useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const res = await call('getReviewOptions', { workId })
            if (cancelled) return
            const data = res?.options || res || {}
            setReviewOptions({
              dimensions: normalizeReviewOptionList(data.dimensions, FALLBACK_REVIEW_DIMENSIONS),
              perspectives: normalizeReviewOptionList(data.perspectives, FALLBACK_REVIEW_PERSPECTIVES),
            })
          } catch {}
          try {
            const res = await call('getReviewSettings', { workId })
            if (cancelled) return
            const saved = res?.settings || res || {}
            setPeriodicEnabled(saved.periodicEnabled === true)
            if (Array.isArray(saved.dimensions) && saved.dimensions.length > 0) setDeepDims(saved.dimensions.map(String).filter(Boolean))
            if (typeof saved.perspective === 'string' && saved.perspective) setDeepPerspective(saved.perspective)
            if (typeof saved.customPerspective === 'string') setDeepCustomPerspective(saved.customPerspective)
            if (REVIEW_SCOPE_TYPE_OPTIONS.some(item => item[0] === saved.scopeType)) setDeepScopeType(saved.scopeType)
            if (typeof saved.volumeId === 'string') setDeepVolumeId(saved.volumeId)
            if (typeof saved.startChapterId === 'string') setDeepStartChapterId(saved.startChapterId)
            if (typeof saved.endChapterId === 'string') setDeepEndChapterId(saved.endChapterId)
            if (Number.isFinite(Number(saved.chapterStep)) && Number(saved.chapterStep) > 0) setDeepChapterStep(String(Math.round(Number(saved.chapterStep))))
            if (saved.readingPosition && typeof saved.readingPosition === 'object') {
              setDeepReaderMode(true)
              if (saved.readingPosition.chapterId) setDeepReadingChapterId(String(saved.readingPosition.chapterId))
              if (Number.isFinite(Number(saved.readingPosition.paragraphEnd)) && Number(saved.readingPosition.paragraphEnd) > 0) setDeepReadingParagraph(String(Math.round(Number(saved.readingPosition.paragraphEnd))))
            } else {
              const savedPerspective = typeof saved.perspective === 'string' ? saved.perspective : ''
              setDeepReaderMode(Boolean(savedPerspective && savedPerspective !== 'editor' && !isReaderEditorPerspective(savedPerspective, FALLBACK_REVIEW_PERSPECTIVES)))
            }
          } catch {}
        })()
        return () => { cancelled = true }
      }, [workId])
      useEffect(() => {
        const validDims = reviewOptions.dimensions.map(item => item.id)
        setDeepDims(prev => {
          const kept = prev.filter(id => validDims.includes(id))
          if (kept.length) return kept
          const preferred = reviewOptions.dimensions.filter(item => !/custom|自定义/i.test(`${item.id} ${item.label}`)).slice(0, 6).map(item => item.id)
          return preferred.length ? preferred : validDims.slice(0, 1)
        })
        const validPerspectives = reviewOptions.perspectives.map(item => item.id)
        setDeepPerspective(prev => {
          if (validPerspectives.includes(prev)) return prev
          const preferred = reviewOptions.perspectives.find(item => isReaderEditorPerspective(item.id, reviewOptions.perspectives))
          return preferred?.id || validPerspectives[0] || ''
        })
      }, [reviewOptions])
      useEffect(() => { setResult(null); setJob(null); setJobs([]); loadChecks(); loadJobs() }, [chapterId, workId])
      useEffect(() => {
        setIssueDrafts({}); setRememberable({}); setDisposingKey('')
        setAnnotateInstructions('')
      }, [chapterId, workId])
      useEffect(() => {
        if (!job || !job.jobId || !['queued', 'running'].includes(job.status)) return undefined
        let cancelled = false
        const tick = async () => {
          try {
            const res = await call('getReview', { workId, jobId: job.jobId })
            if (cancelled) return
            setJob(res.job)
            if (!['queued', 'running'].includes(res.job.status)) {
              const doneScope = res.job.reviewScope || (res.job.roundsHistory || []).slice(-1)[0]?.reviewScope || null
              const partialNote = doneScope && !doneScope.complete
                ? `${reviewScopeLabel(doneScope)}：未提供的后文未审/未改${res.job.action !== 'review' && res.job.savedVersionIds?.length ? '；改稿未提供部分已原样保留' : ''}。`
                : ''
              if (res.job.status === 'done') {
                if (res.job.action === 'annotate') {
                  const count = (res.job.issues || res.job.annotations || []).length
                  setNotice('success', `旁批/逐条改稿完成：${count} 条绑定选段的意见，请逐条采纳、编辑后采纳、拒绝或标为误判；未处理的意见继续保留。${partialNote}`)
                } else if (res.job.reviewKind === 'deep') {
                  const coverageNote = plainTextOf(res.job.coverage?.note) || reviewScopeLabel(doneScope)
                  setNotice('success', `深审完成，只审不改，没有保存新的修订版本。${coverageNote}${res.job.readerReport ? ' 模拟读者反馈属模拟推测，不是真实读者反馈。' : ''}`)
                } else {
                  setNotice('success', res.job.savedVersionIds?.length
                    ? `审稿/改稿完成，已保存 ${res.job.savedVersionIds.join('、')}；初稿与中间版本保留。${partialNote}`
                    : `审稿完成，没有保存新的修订版本。${partialNote}`)
                }
              } else if (res.job.status === 'cancelled') {
                setNotice('info', '已停止；已保存的版本与初稿都保留。')
              } else {
                setNotice('error', `审稿/改稿失败：${res.job.error?.message || '未知错误'}。正文仍可阅读与编辑。`)
              }
              if ((res.job.savedVersionIds || []).length > 0 && onReload) {
                await onReload(res.job.latestVersionId, res.job.chapterId || chapterId, { background: true, workId })
              }
              loadChecks(); loadJobs()
            }
          } catch (error) { if (!cancelled) setNotice('error', `读取审稿进度失败：${messageOf(error)}`) }
        }
        const timer = setInterval(tick, 600)
        tick()
        return () => { cancelled = true; clearInterval(timer) }
      }, [job?.jobId, job?.status])

      const runCheck = async () => {
        if (!chapterId) return
        setRunning(true)
        try {
          const res = await call('runChecks', { workId, chapterId })
          setResult(res)
          const nextSettings = await call('getChecks', { workId, chapterId })
          setSettings(nextSettings.settings)
          setNotice('info', `本地检查完成：${res.summary.visible} 条可见线索，已忽略/例外 ${res.summary.ignored} 条。检查线索只是改稿线索，不代表 AI 率或质量结论。`)
        } catch (error) { setNotice('error', messageOf(error)) } finally { setRunning(false) }
      }
      const manageCheck = async (act, extra = {}) => {
        try {
          const res = await call('manageChecks', { workId, action: act, ...extra })
          setSettings(res.settings)
          await loadChecks()
        } catch (error) { setNotice('error', messageOf(error)) }
      }
      const startReview = async () => {
        if (!chapterId) return
        setBusy(true)
        try {
          const baseVersionId = editorBase && editorBase.chapterId === chapterId ? editorBase.versionId : undefined
          const payload = {
            workId, chapterId, action, rounds: Number(rounds) || 1, instructions,
            preserveQuotes: splitQuotesInput(preserveText), targetParagraphs: parseParagraphInput(targetText),
            ...(baseVersionId ? { versionId: baseVersionId } : {}),
            ...(modelOverride ? { modelOverride } : {}),
          }
          const res = await call('startReview', payload)
          setJob(res.job)
          const versionNote = baseVersionId ? `，底稿 ${baseVersionId === 'original' ? '导入原文' : baseVersionId}` : ''
          setNotice('info', action === 'review' ? `已开始只审不改${versionNote}。` : `已开始审读并改稿（最多 ${payload.rounds} 轮${versionNote}）。可随时停止，已保存的版本保留。`)
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const stopReview = async () => {
        try { const res = await call('stopReview', { workId, jobId: job?.jobId }); setJob(res.job); setNotice('info', '已请求停止。') }
        catch (error) { setNotice('error', messageOf(error)) }
      }
      const rewrite = async () => {
        if (!onRewrite) return
        setBusy(true)
        try { await onRewrite(chapterId, instructions, modelOverride || undefined) } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const updateIssueDraft = (id, patch) => setIssueDrafts(prev => ({
        ...prev, [id]: { ...(prev[id] || {}), ...patch },
      }))
      const startAnnotate = async () => {
        if (!chapterId || !activeSelection) { setNotice('error', '请先在左侧正文选中要旁批或局部改写的文字。'); return }
        if (!activeSelection.canAnnotateVersion) { setNotice('error', '旁批与逐条改稿需要绑定具体正文版本；请先保存当前文字或切回导入原文后再重新选中。'); return }
        if (activeSelection.dirty) { setNotice('error', '当前版本有未保存修改，选区偏移与已保存版本不一致。请先回正文保存草稿，再重新选中后提交。'); return }
        if (!activeSelection.targetParagraphs?.length && !String(activeSelection.quote || '').trim()) { setNotice('error', '选段没有可定位的正文段落，请重新选择。'); return }
        setAnnotateBusy(true)
        try {
          const extra = String(annotateInstructions || '').trim()
          const instructions = [ANNOTATION_KIND_DEFAULT_INSTRUCTION[annotateKind] || ANNOTATION_KIND_DEFAULT_INSTRUCTION.annotate, extra].filter(Boolean).join('\n')
          const payload = {
            workId, chapterId, action: 'annotate', rounds: 1, versionId: activeSelection.versionId,
            annotationKind: annotateKind, instructions,
            selection: { quote: activeSelection.quote, start: activeSelection.start, end: activeSelection.end },
            targetParagraphs: activeSelection.targetParagraphs || [], preserveQuotes: [],
            ...(modelOverride ? { modelOverride } : {}),
          }
          const res = await call('startReview', payload)
          setJob(res.job)
          setIssueDrafts({}); setRememberable({})
        setNotice('info', `已开始选段旁批/逐条改稿（底稿 ${qualityVersionLabel(activeSelection.versionId)}，第 ${activeSelection.start + 1}–${activeSelection.end} 字，不整章重写）。完成后请逐条处理；未处理意见会保留。`)
        } catch (error) { setNotice('error', messageOf(error)) } finally { setAnnotateBusy(false) }
      }
      const disposeIssue = async (issue, disposeAction) => {
        const annotationId = annotationIdOf(issue)
        if (!job?.jobId || !annotationId || disposingKey) return
        const draft = issueDrafts[annotationId] || {}
        if ((disposeAction === 'accept' || disposeAction === 'edit-accept') && issueBlockedForApply(issue, currentReviewVersionId)) {
          setNotice('error', '这条意见的来源版本、引句定位或替换文字不满足直接应用条件；意见已保留，请先重新定位或改用拒绝/误判。')
          return
        }
        setDisposingKey(`${annotationId}:${disposeAction}`)
        try {
          const payload = {
            workId, chapterId: job.chapterId || chapterId, jobId: job.jobId,
            annotationId, action: disposeAction,
          }
          if (issue.expectedSelectionKey) payload.expectedSelectionKey = issue.expectedSelectionKey
          if (disposeAction === 'relocate') {
            const canUseSelectedRange = activeSelection && activeSelection.canAnnotateVersion && !activeSelection.dirty
              && activeSelection.chapterId === (job.chapterId || chapterId) && activeSelection.versionId === currentReviewVersionId
            if (canUseSelectedRange) {
              payload.quote = activeSelection.quote
              payload.start = activeSelection.start
              payload.end = activeSelection.end
            } else if (issue.quote) {
              payload.quote = issue.quote
            }
          }
          if (disposeAction === 'edit-accept') payload.editedText = String(draft.text ?? '')
          if (disposeAction === 'reject' || disposeAction === 'misjudged') {
            const reason = String(draft.reason || '').trim()
            if (reason) payload.reason = reason
          }
          const res = await call('disposeAnnotation', payload)
          let nextJob = res.job || null
          if (!nextJob) {
            try { const fetched = await call('getReview', { workId, jobId: job.jobId }); nextJob = fetched.job || null } catch {}
          }
          if (nextJob) setJob(nextJob)
          const applied = res.applied === true
          const stale = res.stale === true || res.annotation?.stale === true || issue.stale === true
          if (applied) {
            const versionId = res.version?.id || res.versionId || res.appliedVersionId || nextJob?.latestVersionId
            if ((disposeAction === 'accept' || disposeAction === 'edit-accept') && versionId && (res.feedback || res.feedbackRecorded === true) && res.annotation?.disposition !== 'misjudged') {
              setRememberable(prev => ({ ...prev, [annotationId]: { versionId, feedbackId: res.feedback?.id || res.feedbackId || '' } }))
            }
            setIssueDrafts(prev => { const next = { ...prev }; delete next[annotationId]; return next })
            if (onReload) await onReload(versionId, job.chapterId || chapterId, { workId })
            loadChecks()
            await loadJobs()
        setNotice('success', `已${disposeAction === 'edit-accept' ? '编辑后采纳' : '采纳'}并保留差异${versionId ? `，另存为${qualityVersionLabel(versionId)}` : ''}；旧稿与其他未处理意见均保留。`)
          } else if (disposeAction === 'relocate' && res.relocated === true) {
            setNotice('success', res.reason || `已按当前稿重新定位，未改动正文；现在可以逐条采纳、编辑后采纳、拒绝或标误判。`)
          } else if (disposeAction === 'relocate' && res.relocated === false) {
            setNotice('warn', `未重新定位，意见保留：${res.reason || res.error?.message || '当前稿找不到唯一引句；可先在正文选中新位置，再点“需重新定位”。'}`)
          } else if (res.disposed === true) {
            const disposition = res.annotation?.disposition || disposeAction
            setNotice('info', `${res.reason || `已记录为${annotationDispositionLabel({ disposition })}`}；正文未改动，其他未处理意见保留。`)
          } else if (stale) {
            setNotice('warn', `未应用，意见保留：${res.reason || res.annotation?.reason || res.error?.message || '来源版本或选区已变化，请重新定位后再处理。'}`)
          } else {
            setNotice('warn', `本次未应用，正文未改动，意见保留：${res.reason || res.error?.message || '请检查替换文字、范围或重新定位后再处理。'}`)
          }
        } catch (error) {
          setNotice('error', `处理旁批失败，意见保留：${messageOf(error)}`)
        } finally { setDisposingKey('') }
      }
      const buildDeepPayload = () => {
        if (!chapterId) { setNotice('error', '没有可深审的章节。'); return null }
        if (!deepDims.length) { setNotice('error', '请至少选择一个深审维度。'); return null }
        if (!deepPerspective) { setNotice('error', '请选择一个审稿视角。'); return null }
        const customOption = reviewOptions.perspectives.find(item => item.id === deepPerspective)
        if ((deepPerspective === 'custom' || /custom|自定义/i.test(`${deepPerspective} ${customOption?.label || ''}`)) && !deepCustomPerspective.trim()) {
          setNotice('error', '已选自定义视角，请填写自定义视角说明。'); return null
        }
        if (deepReaderMode && deepPerspectiveEditor) {
          setNotice('error', '编辑视角不会按模拟读者的盲读位置调用；请改选读者视角，或关闭“模拟读者”后单独发起编辑视角审稿。'); return null
        }
        if (!deepPerspectiveEditor && !deepReaderMode) {
          setNotice('error', '非编辑视角按模拟读者分次调用，需要启用并填写阅读位置；只想做编辑审稿请改选“编辑”视角。'); return null
        }
        const payload = {
          workId, chapterId, action: 'review', rounds: 1,
          instructions: [deepInstructions, deepCustomDimension.trim() ? `【自定义维度】${deepCustomDimension.trim()}` : ''].filter(Boolean).join('\n'),
          dimensions: deepDims.slice(), perspective: deepPerspective,
          scopeType: deepScopeType, preserveQuotes: [], targetParagraphs: [],
          ...(modelOverride ? { modelOverride } : {}),
        }
        if (deepCustomPerspective.trim()) payload.customPerspective = deepCustomPerspective.trim()
        if (deepCustomDimension.trim() && deepDims.includes('custom')) payload.customDimension = deepCustomDimension.trim()
        if (deepScopeType === 'range') {
          if (!activeSelection) { setNotice('error', '范围深审需要先在左侧正文选中文字。'); return null }
          if (!activeSelection.canAnnotateVersion) { setNotice('error', '范围深审需要绑定具体正文版本，请先保存当前文字或切回导入原文。'); return null }
          if (activeSelection.dirty) { setNotice('error', '当前有未保存修改，选区偏移与已保存版本不一致。请先保存草稿并重新选择。'); return null }
          payload.versionId = activeSelection.versionId
          payload.selection = { quote: activeSelection.quote, start: activeSelection.start, end: activeSelection.end }
          payload.targetParagraphs = activeSelection.targetParagraphs || []
        } else if (deepScopeType === 'chapter') {
          const vid = currentReviewVersionId
          if (vid) payload.versionId = vid
        } else if (deepScopeType === 'volume') {
          const vid = deepVolumeId || volumeOptions[0]?.id || ''
          if (!vid) { setNotice('error', '这部作品还没有可选的卷。'); return null }
          payload.volumeId = vid
        } else if (deepScopeType === 'interval') {
          const chapterIds = (chapters || []).map(item => item.id)
          if (!chapterIds.length) { setNotice('error', '没有可设定间隔的章节。'); return null }
          const startChapterId = deepStartChapterId || chapterId || chapterIds[0]
          const endChapterId = deepEndChapterId || chapterIds[chapterIds.length - 1]
          if (chapterIds.indexOf(startChapterId) > chapterIds.indexOf(endChapterId)) {
            setNotice('error', '自定间隔的起始章在结束章之后，请调整范围。'); return null
          }
          payload.startChapterId = startChapterId
          payload.endChapterId = endChapterId
          payload.chapterStep = Math.max(1, Math.round(Number(deepChapterStep) || 1))
        }
        if (deepReaderMode) {
          const paragraphEnd = Math.round(Number(deepReadingParagraph))
          if (!Number.isFinite(paragraphEnd) || paragraphEnd < 1) { setNotice('error', '模拟读者阅读位置需要填写第几段末（正整数）。'); return null }
          const readingChapterId = deepReadingChapterId || chapterId
          const chapterIds = (chapters || []).map(item => item.id)
          let allowedChapterIds = chapterIds
          if (deepScopeType === 'chapter' || deepScopeType === 'range') allowedChapterIds = [chapterId]
          else if (deepScopeType === 'volume') {
            const volumeId = payload.volumeId
            allowedChapterIds = (chapters || []).filter(item => (item.volumeId || item.volume?.id || '') === volumeId).map(item => item.id)
          } else if (deepScopeType === 'interval') {
            const startIndex = chapterIds.indexOf(payload.startChapterId)
            const endIndex = chapterIds.indexOf(payload.endChapterId)
            const step = Math.max(1, Number(payload.chapterStep) || 1)
            allowedChapterIds = []
            if (startIndex >= 0 && endIndex >= startIndex) for (let index = startIndex; index <= endIndex; index += step) allowedChapterIds.push(chapterIds[index])
          }
          if (!allowedChapterIds.includes(readingChapterId)) {
            setNotice('error', '模拟读者的阅读位置必须落在本次审稿范围内；请调整阅读位置所在章或上面的审稿范围。'); return null
          }
          payload.readingPosition = { chapterId: readingChapterId, paragraphEnd }
        }
        return payload
      }
      const startDeepReview = async () => {
        const payload = buildDeepPayload()
        if (!payload) return
        setDeepBusy(true)
        try {
          const res = await call('startReview', payload)
          setJob(res.job)
          if (payload.readingPosition) {
          setNotice('info', `已开始模拟读者视角（独立调用；只按 ${qualityChapterLabel(payload.readingPosition.chapterId)} 第 ${payload.readingPosition.paragraphEnd} 段末之前的文本，属模拟推测，不是真实读者反馈）。`)
          } else {
            setNotice('info', `已开始深审（${REVIEW_SCOPE_TYPE_OPTIONS.find(item => item[0] === payload.scopeType)?.[1] || payload.scopeType}，${payload.dimensions.length} 项维度，只审不改）。`)
          }
        } catch (error) { setNotice('error', messageOf(error)) } finally { setDeepBusy(false) }
      }
      const saveReviewSettings = async () => {
        if (deepReaderMode && deepPerspectiveEditor) {
          setNotice('error', '编辑视角不附带模拟读者阅读位置；请改选读者视角或关闭“模拟读者”再保存设置。'); return
        }
        const customOption = reviewOptions.perspectives.find(item => item.id === deepPerspective)
        if ((deepPerspective === 'custom' || /custom|自定义/i.test(`${deepPerspective} ${customOption?.label || ''}`)) && !deepCustomPerspective.trim()) {
          setNotice('error', '已选自定义视角，请填写自定义视角说明后再保存设置。'); return
        }
        if (deepReaderMode && (!Number.isFinite(Number(deepReadingParagraph)) || Number(deepReadingParagraph) < 1)) {
          setNotice('error', '模拟读者阅读位置需要填写第几段末（正整数）。'); return
        }
        setSettingsSaving(true)
        try {
          const readingPosition = deepReaderMode
            ? { chapterId: deepReadingChapterId || chapterId, paragraphEnd: Math.round(Number(deepReadingParagraph)) }
            : null
          const payload = {
            workId, periodicEnabled, dimensions: deepDims.slice(), perspective: deepPerspective,
            customPerspective: deepCustomPerspective.trim(), scopeType: deepScopeType,
            volumeId: deepScopeType === 'volume' ? (deepVolumeId || volumeOptions[0]?.id || '') : '',
            startChapterId: deepScopeType === 'interval' ? (deepStartChapterId || chapterId) : '',
            endChapterId: deepScopeType === 'interval' ? (deepEndChapterId || (chapters || []).slice(-1)[0]?.id || '') : '',
            chapterStep: Math.max(1, Math.round(Number(deepChapterStep) || 1)),
            readingPosition,
          }
          const res = await call('saveReviewSettings', payload)
          const saved = res?.settings || res || {}
          if (saved.periodicEnabled !== undefined) setPeriodicEnabled(saved.periodicEnabled === true)
          setNotice('success', `深审设置已保存：周期深审${periodicEnabled ? '开启' : '关闭'}（默认关闭；保存设置不会自动启动任何审稿任务）。`)
        } catch (error) { setNotice('error', messageOf(error)) } finally { setSettingsSaving(false) }
      }

      const findings = result?.findings || []
      const visible = findings.filter(item => !item.ignored)
      const ignored = findings.filter(item => item.ignored)
      const styleSummary = drift => {
        if (!drift.available) return drift.note || '文风特点对照不可用。'
        if (!drift.comparison?.length) {
          const c = drift.current
          const metrics = c ? `当前稿 ${c.han} 汉字，句均 ${c.sentence.avg} 字，段均 ${c.paragraph.avgHan} 汉字，对话占比 ${Math.round(c.dialogueRatio * 100)}%。` : ''
          return metrics + (drift.note || '暂无可用基线。')
        }
        const status = drift.offCount ? `与原书基线有 ${drift.offCount} 项指标偏离（${(drift.offLabels || []).join('、')}）` : '与基线相比没有指标超出阈值'
        return `文风特点对照：${status}。${drift.note || ''}`
      }
      const renderFindingText = item => item.quote ? `「${item.quote}」` : (item.detail || item.title || '（无引句）')
      const renderFinding = item => h('div', { key: item.id, className: 'nw-section-block nw-stack-sm' },
        h('div', { className: 'nw-row' },
          h('span', { className: 'nw-tag' }, QUALITY_SOURCE_TEXT[item.source] || item.source),
          h('span', { className: 'nw-tag' }, '本地规则提示'),
          h('span', { className: 'nw-tag' }, item.objective ? '客观问题' : '风格偏好线索'),
          h('span', { className: 'nw-tag' }, item.severity || ''),
          item.line ? h('span', { className: 'nw-muted nw-small' }, `第 ${item.line} 行${item.paragraph ? ` · 第 ${item.paragraph} 段` : ''}${Number.isInteger(item.offset) && item.offset >= 0 ? ` · 偏移 ${item.offset}` : ''}`) : null),
        h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, renderFindingText(item)),
        h('div', { className: 'nw-small' }, `建议：${item.suggestion || '按本章语境人工判断。'}`),
        h('div', { className: 'nw-row' },
          h('span', { className: 'nw-muted nw-small' }, `${item.ruleId}${item.ignoredReason ? ` · ${item.ignoredReason}` : ''}`),
          h('span', { className: 'nw-spacer' }),
          item.quote && onLocate ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', title: '在左侧正文中选中这条引句，不改正文', onClick: () => onLocate({ chapterId, quote: item.quote, offset: item.offset }) }, '定位原文') : null,
          item.ignored
            ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => manageCheck('unignore', { ruleId: item.ruleId, source: item.source, quote: item.quote }) }, '取消忽略')
            : h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', title: '只忽略这一条线索', onClick: () => manageCheck('ignore', { ruleId: item.ruleId, source: item.source, quote: item.quote }) }, '忽略此条'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', title: '按本书把该规则整体标记为例外', onClick: () => manageCheck('exception', { ruleId: item.ruleId, note: '作者标记：本书的刻意用法' }) }, '本书例外'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => manageCheck('disableRule', { ruleId: item.ruleId }) }, '停用规则'))))

      const jobScope = job ? (job.reviewScope || (job.roundsHistory || []).slice(-1)[0]?.reviewScope || null) : null
      const jobScopeLabel = reviewScopeLabel(jobScope)
      const jobScopePartial = Boolean(jobScope && !jobScope.complete)
      const jobScopeNote = jobScopePartial
        ? `${jobScopeLabel}：未提供的后文未审/未改${job.action !== 'review' && (job.savedVersionIds || []).length ? '；改稿未提供部分已原样保留' : ''}。`
        : ''
      const jobEvidencePacket = job ? (job.evidenceContext || (job.roundsHistory || []).slice(-1)[0]?.evidenceContext || null) : null
      const jobEvidenceItems = reviewEvidenceItems(jobEvidencePacket)
      const jobEvidenceNote = jobEvidencePacket && !Array.isArray(jobEvidencePacket) ? plainTextOf(jobEvidencePacket.note) : ''
      const jobEvidenceCoverage = jobEvidencePacket && !Array.isArray(jobEvidencePacket) && jobEvidencePacket.coverage && typeof jobEvidencePacket.coverage === 'object'
        ? jobEvidencePacket.coverage
        : null
      const renderJobEvidence = (item, index) => {
        if (!item) return null
        const locator = item.locator && typeof item.locator === 'object' ? item.locator : null
        const source = item.source || locator?.source || 'text'
        const sourceLabel = source === 'outline' ? '章纲' : source === 'memory' ? '前情' : '正文'
        const quote = plainTextOf(item.quote || locator?.quote)
        const snippet = plainTextOf(item.text)
        const evidenceChapterId = item.chapterId || locator?.chapterId || ''
        const chapterTitle = item.chapterTitle || locator?.chapterTitle || ''
        const startValue = item.start ?? locator?.start
        const offset = startValue !== null && startValue !== undefined && startValue !== '' && Number.isFinite(Number(startValue)) ? Number(startValue) : undefined
        const label = plainTextOf(item.label || item.kind)
        const note = plainTextOf(item.note)
        const status = plainTextOf(item.statusLabel) || evidenceVerifyBase(item)
        const canLocateOutline = source === 'outline' && Boolean(evidenceChapterId) && typeof onLocateOutline === 'function'
        const canLocateText = source !== 'outline' && Boolean(evidenceChapterId) && Boolean(quote) && typeof onLocate === 'function'
        return h('div', { key: item.id || `${evidenceChapterId || 'evidence'}-${index}`, className: 'nw-section-block nw-stack-sm' },
          h('div', { className: 'nw-row' },
            label ? h('span', { style: { fontWeight: 600, wordBreak: 'break-word' } }, label) : null,
            h('span', { className: 'nw-tag' }, sourceLabel),
            h('span', { className: `nw-tag ${evidenceVerifyTone(item)}` }, status),
            evidenceChapterId || chapterTitle ? h('span', { className: 'nw-muted nw-small' }, `${evidenceChapterId ? qualityChapterLabel(evidenceChapterId, chapterTitle) : nwChapterDisplayName({ title: chapterTitle }, qualityChapterIndex)}${item.versionId ? ` · ${qualityVersionLabel(item.versionId)}` : ''}`) : null),
          snippet ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, snippet) : null,
          quote ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `「${quote}」`) : null,
          note ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `备注：${note}`) : null,
          canLocateText || canLocateOutline ? h('div', { className: 'nw-row' },
            canLocateText ? h('button', {
              type: 'button', className: 'nw-btn nw-btn-small',
              title: '在正文对应章节定位这条参考证据；未保存草稿会保留',
              onClick: () => onLocate({ chapterId: evidenceChapterId, quote, ...(offset !== undefined ? { offset } : {}) }),
            }, '定位') : null,
            canLocateOutline ? h('button', {
              type: 'button', className: 'nw-btn nw-btn-small',
              title: '在资料栏打开对应章的章纲（不改正文）',
              onClick: () => onLocateOutline({ chapterId: evidenceChapterId }),
            }, '定位章纲') : null) : null)
      }
      const directJobIssues = job
        ? (Array.isArray(job.issues) ? job.issues : (Array.isArray(job.annotations) ? job.annotations : (Array.isArray(job.annotations?.issues) ? job.annotations.issues : [])))
        : []
      const fallbackRound = job ? (job.roundsHistory || []).slice(-1)[0] : null
      const jobIssues = directJobIssues.length ? directJobIssues : (Array.isArray(fallbackRound?.issues) ? fallbackRound.issues : [])
      const showDisposeIssues = job?.action === 'annotate' || job?.reviewKind === 'deep'
      const jobCoverageGroups = reviewCoverageGroups(job)
      const jobReaderGroups = readerReportGroups(job?.readerReport)
      const jobPerspectiveLabel = job?.perspective
        ? (reviewOptions.perspectives.find(item => item.id === job.perspective)?.label || plainTextOf(job.perspectiveLabel) || String(job.perspective))
        : ''
      const jobReadingLabel = job?.readingPosition && typeof job.readingPosition === 'object'
        ? `${qualityChapterLabel(job.readingPosition.chapterId, job.readingPosition.chapterTitle || '') || '当前章'} · 第 ${job.readingPosition.paragraphEnd ?? job.readingPosition.paragraph ?? '?'} 段末`
        : ''
      const renderDisposeIssue = (issue, index) => {
        const id = annotationIdOf(issue)
        const key = id || `round-issue-${index}`
        const draft = issueDrafts[key] || {}
        const sourceId = issue?.sourceVersionId ? String(issue.sourceVersionId) : ''
        const canDispose = job?.action === 'annotate' && Boolean(id)
        const issueChapterId = issue?.chapterId || job?.chapterId || chapterId
        const mismatch = canDispose && issueChapterId === chapterId && issueSourceMismatch(issue, currentReviewVersionId)
        const needsRelocate = issueNeedsRelocation(issue)
        const blocked = mismatch || needsRelocate
        const dimensionLabel = plainTextOf(issue?.dimensionLabel) || reviewOptions.dimensions.find(item => item.id === issue?.dimension)?.label || plainTextOf(issue?.dimension)
        const dispositionValue = String(issue?.disposition || '')
        const negativeDisposed = ['rejected', 'misjudged'].includes(dispositionValue)
        const alreadyApplied = ['accepted', 'edit-accepted', 'edited-accepted'].includes(dispositionValue)
        const actionsDisabled = Boolean(disposingKey) || job?.status !== 'done' || !id || !canDispose
        const locked = actionsDisabled || alreadyApplied
        const editOpen = draft.editOpen === true
        const reasonOpen = draft.reasonOpen === true
        const editText = draft.text !== undefined ? draft.text : (issue?.editedText ?? issue?.replacementText ?? issue?.quote ?? '')
        const reasonText = draft.reason !== undefined ? draft.reason : (issue?.reason || '')
        const locateOffset = issue?.offset ?? issue?.start
        return h('div', { key: `dispose-${key}-${index}`, className: 'nw-section-block nw-stack-sm' },
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag' }, `意见 ${index + 1}`),
            dimensionLabel ? h('span', { className: 'nw-tag' }, dimensionLabel) : null,
            issue?.annotationKind ? h('span', { className: 'nw-tag' }, ANNOTATION_KIND_OPTIONS.find(item => item[0] === issue.annotationKind)?.[1] || plainTextOf(issue.annotationKind)) : null,
            canDispose ? h('span', { className: `nw-tag ${alreadyApplied || (issue?.disposition && issue.disposition !== 'pending') ? 'nw-tag-accent' : ''}` }, annotationDispositionLabel(issue)) : null,
            issueChapterId && job?.chapterId !== issueChapterId ? h('span', { className: 'nw-muted nw-small' }, `章节 ${qualityChapterLabel(issueChapterId)}`) : null,
            sourceId ? h('span', { className: 'nw-muted nw-small' }, `来源版本 ${qualityVersionLabel(sourceId)}`) : null,
            issue?.quoteVerified === true ? h('span', { className: 'nw-tag nw-tag-accent' }, '引句已核') : issue?.quoteVerified === false ? h('span', { className: 'nw-tag nw-tag-error' }, '引句未核') : null,
            canDispose && needsRelocate && !negativeDisposed ? h('span', { className: 'nw-tag nw-tag-error' }, issue?.stale ? '已过期，需重新定位' : '需重新定位') : null),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `原文引句：「${issue?.quote || '（无引句）'}」${issue?.quoteVerified === false ? '（引句未能核到原文）' : ''}`),
          issue?.problem ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `问题：${plainTextOf(issue.problem)}`) : null,
          issue?.suggestion ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `建议：${plainTextOf(issue.suggestion)}`) : null,
          (issue?.replacementText || issue?.quote) ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 6 } },
            h('div', { className: 'nw-note', style: { padding: '4px 8px' } },
              h('div', { className: 'nw-muted nw-small' }, '改前'),
              h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, issue?.quote || '（无）')),
            issue?.replacementText ? h('div', { className: 'nw-note', style: { padding: '4px 8px' } },
              h('div', { className: 'nw-muted nw-small' }, '改后建议'),
              h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, issue.replacementText)) : null) : null,
          canDispose && mismatch && !negativeDisposed ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, `来源版本 ${qualityVersionLabel(sourceId)} 与当前版本 ${currentReviewVersionId ? qualityVersionLabel(currentReviewVersionId) : '未知'} 不一致：不会假装已应用到当前稿；未处理意见保留。请切回来源版本，或使用“需重新定位”。`) : null,
          canDispose && negativeDisposed && plainTextOf(issue?.reason) ? h('div', { className: 'nw-alert nw-alert-info' }, `记录原因：${plainTextOf(issue.reason)}`) : null,
          canDispose && !negativeDisposed && (issue?.stale || issue?.reason) ? h('div', { className: 'nw-alert nw-alert-warn' }, `未应用原因：${plainTextOf(issue?.reason) || '来源版本、选区或偏移已变化，意见仍保留。'}`) : null,
          job?.status !== 'done' && ['queued', 'running'].includes(job?.status) ? h('div', { className: 'nw-muted nw-small' }, '任务进行中；完成后才可逐条采纳或标记。') : null,
          h('div', { className: 'nw-row' },
            issue?.quote && onLocate ? h('button', {
              type: 'button', className: 'nw-btn nw-btn-small',
              title: '打开来源版本定位原句（不改正文，未保存草稿会保留）',
              onClick: () => onLocate({
                chapterId: issueChapterId, quote: issue.quote,
                ...(locateOffset !== undefined && locateOffset !== null && Number.isFinite(Number(locateOffset)) ? { offset: Number(locateOffset) } : {}),
                ...(sourceId ? { versionId: sourceId } : {}),
              }),
            }, '定位原文') : null,
            h('span', { className: 'nw-spacer' }),
            canDispose ? h(React.Fragment, null,
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary',
                disabled: locked || blocked || !issue?.replacementText,
                title: !issue?.replacementText ? '这条只有批注或没有替换文字；请用“编辑后文本后采纳”或拒绝。' : blocked ? '来源版本、选区或引句定位不一致，需先重新定位。' : '',
                onClick: () => disposeIssue(issue, 'accept'),
              }, disposingKey === `${id}:accept` ? '采纳中…' : '采纳'),
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small',
                disabled: locked || blocked,
                'aria-expanded': editOpen,
                onClick: () => updateIssueDraft(key, { editOpen: !editOpen }),
              }, editOpen ? '收起编辑' : '编辑后文本后采纳'),
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small',
                disabled: locked || String(issue?.disposition || '') === 'rejected',
                onClick: () => disposeIssue(issue, 'reject'),
              }, disposingKey === `${id}:reject` ? '处理中…' : '拒绝'),
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small',
                disabled: locked || String(issue?.disposition || '') === 'misjudged',
                'aria-expanded': reasonOpen,
                onClick: () => updateIssueDraft(key, { reasonOpen: !reasonOpen }),
              }, reasonOpen ? '收起误判原因' : '标为误判'),
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small',
                disabled: actionsDisabled,
                title: '不改正文。若已在当前稿选中新位置，按该选段重定位；否则按当前稿唯一引句重定位；失败则保留意见。',
                onClick: () => disposeIssue(issue, 'relocate'),
              }, disposingKey === `${id}:relocate` ? '定位中…' : '需重新定位'))
              : h('span', { className: 'nw-muted nw-small' }, '深审意见只读；如需逐条采纳/拒绝，请回正文选中对应片段，使用“正文旁批与逐条改稿”。')),
        canDispose && editOpen ? h('div', { className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-muted nw-small' }, '在建议基础上手动调整后文本。只有点击“确认编辑后采纳”并实际保存了差异，才可去“记住这种写法”；若来源已变化会拒绝应用并保留意见。'),
            h('textarea', {
              className: 'nw-textarea', rows: 3, value: editText, disabled: actionsDisabled || alreadyApplied,
              'aria-label': `意见 ${index + 1} 编辑后的采纳文本`,
              onChange: event => updateIssueDraft(key, { text: event.target.value }),
            }),
            h('div', { className: 'nw-row' },
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary',
                disabled: locked || blocked,
                onClick: () => disposeIssue(issue, 'edit-accept'),
              }, disposingKey === `${id}:edit-accept` ? '保存中…' : '确认编辑后采纳'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(disposingKey), onClick: () => updateIssueDraft(key, { editOpen: false }) }, '取消'))) : null,
        canDispose && reasonOpen ? h('div', { className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-muted nw-small' }, '误判会单独记录原因供之后审稿参考，不作为正面写作经验，也不会被“记住这种写法”。'),
            h('textarea', {
              className: 'nw-textarea', rows: 2, value: reasonText, disabled: actionsDisabled || String(issue?.disposition || '') === 'misjudged',
              placeholder: '可填原因，例如：这里是作者刻意留白，不是过度解释。',
              'aria-label': `意见 ${index + 1} 标为误判的原因`,
              onChange: event => updateIssueDraft(key, { reason: event.target.value }),
            }),
            h('div', { className: 'nw-row' },
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary',
                disabled: actionsDisabled || String(issue?.disposition || '') === 'misjudged',
                onClick: () => disposeIssue(issue, 'misjudged'),
              }, disposingKey === `${id}:misjudged` ? '记录中…' : '确认标为误判'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(disposingKey), onClick: () => updateIssueDraft(key, { reasonOpen: false }) }, '取消'))) : null,
          rememberable[key] ? h('div', { className: 'nw-alert nw-alert-info' },
            h('div', null, `这次采纳实际保留了差异，已保存到 ${rememberable[key].versionId}。只有实际保留的差异才可去“反馈与学习 → 记住这种写法”；未采纳片段、拒绝和误判不会进入正面经验。`),
            onOpenFeedback ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', style: { marginTop: 4 }, onClick: onOpenFeedback }, '去反馈与学习（记住这种写法）') : null) : null,
          canDispose && ['rejected', 'misjudged'].includes(String(issue?.disposition || '')) ? h('div', { className: 'nw-muted nw-small' },
            `${annotationDispositionLabel(issue)}已单独记录，不进入正面写作经验，也不能从这条去“记住这种写法”。`) : null)
      }

      return h('div', { className: 'nw-stack' },
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '本地规则提示（不改正文）'),
          h('div', { className: 'nw-muted nw-small' }, '本地规则给出的改稿线索，不是 AI 率或质量证明；请区分“客观问题”和“风格偏好线索”。下方模型审稿与本地规则分开显示。'),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-muted nw-small' }, '检查开关：'),
            ['renwei', 'oh-story', 'style'].map(key => {
              const field = key === 'oh-story' ? 'ohStory' : key === 'style' ? 'styleDrift' : 'renwei'
              const enabling = settings?.enabledSources?.[field] === false
              return h('button', { key, type: 'button', className: 'nw-btn nw-btn-small', onClick: () => manageCheck('toggleSource', { source: key, enabled: enabling }) },
                `${QUALITY_SOURCE_TEXT[key]}：${settings?.enabledSources?.[field] === false ? '已关闭' : '开启'}`)
            }),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => manageCheck('reset') }, '恢复默认')),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: running, onClick: runCheck }, running ? '正在检查…' : '检查当前选中稿'),
            result ? h('span', { className: 'nw-muted nw-small' }, `检查于 ${fmtTime(result.at)} · ${result.chars} 字`) : h('span', { className: 'nw-muted nw-small' }, '尚未检查当前稿。'))),
        h(ModelOverrideControl, { call, value: modelOverride, onChange: setModelOverride, disabled: active || busy || annotateBusy || deepBusy, label: '本次审稿/改写模型' }),
        result ? h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('span', { className: 'nw-section-title' }, `检查结果：${visible.length} 条可见线索`),
            h('span', { className: 'nw-muted nw-small' }, `已忽略/例外 ${ignored.length} 条 · 客观问题 ${result.summary.objective} · 风格偏好 ${result.summary.preference}`)),
          result.styleDrift ? h('div', { className: 'nw-muted nw-small' }, styleSummary(result.styleDrift)) : null,
          visible.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '没有未忽略的规则命中。零命中不代表没有其他文学问题。') : visible.map(renderFinding),
          ignored.length > 0 ? h('details', null,
            h('summary', { className: 'nw-muted nw-small', style: { cursor: 'pointer' } }, `已忽略 / 例外 / 关闭的线索（${ignored.length} 条）`),
            ignored.map(renderFinding)) : null,
          h('div', { className: 'nw-muted nw-small' }, result.disclaimer || '')) : null,
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '正文旁批与逐条改稿（绑定选中版本与选区，不整章重写）'),
          h('div', { className: 'nw-muted nw-small' }, '先在左侧正文选中文字。只处理选中片段，范围外逐字保留；采纳会另存新稿并保留旧稿。只有实际保留差异的采纳才可“记住这种写法”。'),
          activeSelection ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '6px 8px' } },
            h('div', { className: 'nw-row' },
              h('span', { className: 'nw-tag nw-tag-accent' }, '当前选段'),
              activeSelection.versionId ? h('span', { className: 'nw-tag' }, activeSelection.source === 'original' ? '导入原文' : `来源版本 · ${qualityVersionLabel(activeSelection.versionId)}`) : h('span', { className: 'nw-tag nw-tag-error' }, '尚未绑定已保存版本'),
              h('span', { className: 'nw-muted nw-small' }, `第 ${activeSelection.start + 1}–${activeSelection.end} 字${activeSelection.targetParagraphs?.length ? ` · 第 ${activeSelection.targetParagraphs.join('、')} 段` : ''}`)),
            h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `「${activeSelection.quote.length > 360 ? `${activeSelection.quote.slice(0, 360)}…` : activeSelection.quote}」`),
          !activeSelection.canAnnotateVersion ? h('div', { className: 'nw-alert nw-alert-warn' }, '当前尚无已保存版本或导入原文；旁批与逐条改稿需要绑定具体正文版本，请先保存当前文字后再重新选择。') : null,
            activeSelection.dirty ? h('div', { className: 'nw-alert nw-alert-warn' }, '当前版本有未保存修改，选区偏移与已保存底稿不一致。请先保存草稿，再重新选中后提交；不会拿旧偏移去替换新正文。') : null) : h('div', { className: 'nw-alert nw-alert-info' },
            '尚未捕获当前章节的正文选区。请打开正文用鼠标选中要处理的文字，再回到“检查与改稿”。如果当前右栏或专注面板已切到别的章节，也请回到对应正文重新选择。'),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 150px' } }, field('处理方式', h('select', {
              className: 'nw-select', value: annotateKind, disabled: annotateBusy || active,
              onChange: event => setAnnotateKind(event.target.value),
            }, ANNOTATION_KIND_OPTIONS.map(([value, label]) => h('option', { key: value, value }, label))))),
            h('div', { style: { flex: '1 1 170px', alignSelf: 'flex-end' } },
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-primary',
            disabled: annotateBusy || active || !chapterId || !activeSelection || !activeSelection.canAnnotateVersion || Boolean(activeSelection.dirty),
                onClick: startAnnotate,
              }, annotateBusy ? '正在提交选段…' : `开始${ANNOTATION_KIND_OPTIONS.find(item => item[0] === annotateKind)?.[1] || '旁批'}`))),
          field('补充要求（可空）', h('textarea', {
            className: 'nw-textarea', rows: 2, value: annotateInstructions, disabled: annotateBusy || active,
            placeholder: '例如：这个角色嘴上说没事，语气要更克制；保留原句停顿；只给改法，不直接改整段。',
            onChange: event => setAnnotateInstructions(event.target.value),
          })),
          h('div', { className: 'nw-muted nw-small' }, active ? '当前有审稿/旁批任务进行中；完成后可停止或等待，再发起新任务。' : '提交只生成针对当前选区的逐条意见，不会自动应用。')),
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '按需深审与模拟读者'),
          h('div', { className: 'nw-muted nw-small' }, '按勾选的维度与视角审稿。模拟读者只按阅读位置之前的内容模拟推测，不是真实读者反馈；编辑视角不使用盲读位置，同一面板一次只发起一种视角。'),
          field('审稿维度（多选，至少 1 项）', h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '5px 12px', padding: '2px 0' } },
            reviewOptions.dimensions.map(item => h('label', { key: item.id, style: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 'var(--nw-action)' } },
              h('input', {
                type: 'checkbox', checked: deepDims.includes(item.id), disabled: deepBusy || active,
                onChange: event => setDeepDims(prev => event.target.checked ? (prev.includes(item.id) ? prev : [...prev, item.id]) : prev.filter(id => id !== item.id)),
              }),
              item.label)))),
          deepDims.some(id => /custom|自定义/i.test(`${id} ${reviewOptions.dimensions.find(item => item.id === id)?.label || ''}`)) ? field('自定义维度说明（可空，会随本次要求发送）', h('input', {
            className: 'nw-input', value: deepCustomDimension, disabled: deepBusy || active,
            placeholder: '例如：只看章节收尾的悬停与追读动力',
            onChange: event => setDeepCustomDimension(event.target.value),
          })) : null,
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 170px' } }, field('视角（6 类，可自定义）', h('select', {
              className: 'nw-select', value: deepPerspective, disabled: deepBusy || active,
              onChange: event => {
                const value = event.target.value
                setDeepPerspective(value)
                if (isReaderEditorPerspective(value, reviewOptions.perspectives)) setDeepReaderMode(false)
                else setDeepReaderMode(true)
              },
            }, reviewOptions.perspectives.map(item => h('option', { key: item.id, value: item.id }, item.label))))),
            h('div', { style: { flex: '1 1 180px' } }, field('深审范围', h('select', {
              className: 'nw-select', value: deepScopeType, disabled: deepBusy || active,
              onChange: event => setDeepScopeType(event.target.value),
            }, REVIEW_SCOPE_TYPE_OPTIONS.map(([value, label]) => h('option', { key: value, value }, label)))))),
          deepPerspective === 'custom' || /custom|自定义/i.test(`${deepPerspective} ${reviewOptions.perspectives.find(item => item.id === deepPerspective)?.label || ''}`)
            ? field('自定义视角说明', h('input', {
              className: 'nw-input', value: deepCustomPerspective, disabled: deepBusy || active,
              placeholder: '例如：偏爱慢热悬疑、在意线索公平性的老读者',
              onChange: event => setDeepCustomPerspective(event.target.value),
            })) : null,
          deepScopeType === 'range' ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '6px 8px' } },
            activeSelection ? h(React.Fragment, null,
              h('div', { className: 'nw-row' },
                h('span', { className: 'nw-tag nw-tag-accent' }, '范围选段'),
              activeSelection.versionId ? h('span', { className: 'nw-tag' }, `来源版本 · ${qualityVersionLabel(activeSelection.versionId)}`) : null,
                h('span', { className: 'nw-muted nw-small' }, `第 ${activeSelection.start + 1}–${activeSelection.end} 字${activeSelection.targetParagraphs?.length ? ` · 第 ${activeSelection.targetParagraphs.join('、')} 段` : ''}`)),
              h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `「${activeSelection.quote.length > 220 ? `${activeSelection.quote.slice(0, 220)}…` : activeSelection.quote}」`),
          (!activeSelection.canAnnotateVersion || activeSelection.dirty) ? h('div', { className: 'nw-alert nw-alert-warn' }, activeSelection.dirty ? '有未保存修改：请先保存草稿并重新选中，才能按选区深审。' : '请先把当前文字保存为版本或切回导入原文并重新选中。') : null)
              : h('div', { className: 'nw-alert nw-alert-warn' }, '范围深审需要先在左侧正文选中文字；当前没有可用选区。')) : null,
          deepScopeType === 'volume' ? h('div', null,
            volumeOptions.length ? field('选择卷', h('select', {
              className: 'nw-select', value: deepVolumeId || volumeOptions[0]?.id || '', disabled: deepBusy || active,
              onChange: event => setDeepVolumeId(event.target.value),
            }, volumeOptions.map(item => h('option', { key: item.id, value: item.id }, item.title))))
              : h('div', { className: 'nw-alert nw-alert-warn' }, '这部作品目前没有识别到卷，无法按卷深审。')) : null,
          deepScopeType === 'interval' ? h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 130px' } }, field('起始章', h('select', {
              className: 'nw-select', value: deepStartChapterId || chapterId || (chapters || [])[0]?.id || '', disabled: deepBusy || active,
              onChange: event => setDeepStartChapterId(event.target.value),
            }, (chapters || []).map(item => h('option', { key: item.id, value: item.id }, nwChapterDisplayName(item, qualityChapterIndex)))))),
            h('div', { style: { flex: '1 1 130px' } }, field('结束章', h('select', {
              className: 'nw-select', value: deepEndChapterId || (chapters || []).slice(-1)[0]?.id || '', disabled: deepBusy || active,
              onChange: event => setDeepEndChapterId(event.target.value),
            }, (chapters || []).map(item => h('option', { key: item.id, value: item.id }, nwChapterDisplayName(item, qualityChapterIndex)))))),
            h('div', { style: { flex: '0 1 92px' } }, field('步长', h('input', {
              className: 'nw-input', type: 'number', min: 1, max: 999, value: deepChapterStep, disabled: deepBusy || active,
              onChange: event => setDeepChapterStep(event.target.value),
            })))) : null,
          h('div', { className: 'nw-note nw-stack-sm', style: { padding: '6px 8px' } },
            h('label', { style: { display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 'var(--nw-action)' } },
              h('input', {
                type: 'checkbox', checked: deepReaderMode, disabled: deepBusy || active,
                onChange: event => setDeepReaderMode(event.target.checked),
              }),
              h('span', null, deepPerspectiveEditor ? '模拟读者阅读位置（仅非编辑视角；模拟推测）' : '模拟读者（非编辑视角按阅读位置盲读；模拟推测）')),
            deepReaderMode ? h(React.Fragment, null,
              h('div', { className: 'nw-row' },
                h('div', { style: { flex: '1 1 160px' } }, field('阅读位置：章', h('select', {
                  className: 'nw-select', value: deepReadingChapterId || chapterId || (chapters || [])[0]?.id || '', disabled: deepBusy || active,
                  onChange: event => setDeepReadingChapterId(event.target.value),
                }, (chapters || []).map(item => h('option', { key: item.id, value: item.id }, nwChapterDisplayName(item, qualityChapterIndex)))))),
                h('div', { style: { flex: '0 1 120px' } }, field('读到第几段末', h('input', {
                  className: 'nw-input', type: 'number', min: 1, max: 99999, value: deepReadingParagraph, disabled: deepBusy || active,
                  onChange: event => setDeepReadingParagraph(event.target.value),
                })))),
              h('div', { className: 'nw-muted nw-small' }, '模拟读者只看到阅读位置之前的内容，不读取同章后文、全章摘要或未揭晓设定。'),
              deepPerspectiveEditor ? h('div', { className: 'nw-alert nw-alert-warn' }, '当前选择的是编辑视角，不使用模拟读者的盲读位置。请改选普通读者/老读者/剧情/人物感情/自定义读者视角，或关闭“模拟读者”。') : null)
              : h('div', { className: 'nw-muted nw-small' }, deepPerspectiveEditor
                ? '当前为编辑视角，不使用阅读位置；想看模拟读者请改选读者视角。'
                : '当前为非编辑视角，模拟读者需要设置上方阅读位置。')),
          field('本次深审补充要求（可空）', h('textarea', {
            className: 'nw-textarea', rows: 2, value: deepInstructions, disabled: deepBusy || active,
            placeholder: '例如：只查人物动机与伏笔承接；没有证据的不要硬报；对白问题请给可定位的原文依据。',
            onChange: event => setDeepInstructions(event.target.value),
          })),
          h('div', { className: 'nw-row' },
            h('button', {
              type: 'button', className: 'nw-btn nw-btn-primary',
              disabled: deepBusy || active || !chapterId,
              onClick: startDeepReview,
            }, deepBusy ? '正在提交深审…' : deepReaderMode ? '开始模拟读者（独立调用，只审不改）' : '开始深审（只审不改）'),
            active ? h('button', { type: 'button', className: 'nw-btn nw-btn-danger', onClick: stopReview }, '停止') : null,
            h('span', { className: 'nw-muted nw-small' }, '仅审不改，不自动重写；失败或停止不影响正文和旧稿。')),
          h('div', { className: 'nw-note nw-stack-sm', style: { padding: '6px 8px' } },
            h('div', { className: 'nw-row-between' },
              h('span', { className: 'nw-section-title' }, '周期深审设置'),
              h('span', { className: `nw-tag ${periodicEnabled ? 'nw-tag-accent' : ''}` }, periodicEnabled ? '已开启（已保存）' : '默认关闭')),
            h('label', { style: { display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 'var(--nw-action)' } },
              h('input', {
                type: 'checkbox', checked: periodicEnabled, disabled: settingsSaving,
                onChange: event => setPeriodicEnabled(event.target.checked),
              }),
              h('span', null, '按上面保存的范围与条件进行周期深审（默认关闭）')),
            h('div', { className: 'nw-muted nw-small' }, '只有点击“保存深审设置”才会写入；之后仍需明确选择是否运行。'),
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: settingsSaving || deepBusy, onClick: saveReviewSettings },
                settingsSaving ? '保存中…' : '保存深审设置'),
              h('span', { className: 'nw-muted nw-small' }, periodicEnabled ? '将保存为开启周期深审；不会立即调用模型。' : '将保存为关闭周期深审。')))),
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '模型审稿与有限轮改稿'),
          h('div', { className: 'nw-muted nw-small' }, '只审不改不会改正文；改稿每轮另存新版本（旧稿保留）并选中，失败或停止不影响原文。'),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 130px' } }, field('方式', h('select', { className: 'nw-select', value: action, disabled: active || busy, onChange: e => setAction(e.target.value) },
              h('option', { value: 'review' }, '只审不改'), h('option', { value: 'revise' }, '审读并按有限轮数改稿')))),
            h('div', { style: { flex: '0 1 90px' } }, field('最多轮数', h('input', { className: 'nw-input', type: 'number', min: 1, max: 5, value: rounds, disabled: active || busy || action !== 'revise', onChange: e => setRounds(e.target.value) })))),
          field('给这次审稿/改稿的补充要求（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: instructions, disabled: active || busy, onChange: e => setInstructions(e.target.value), placeholder: '例如：保留雨夜氛围；这个角色的话更绕一点；只改对话，不解释悬念。' })),
          action === 'revise' ? h('div', null,
            field('只改这些段落（非空行从 1 开始，用逗号或空格分隔；留空则整章）', h('input', { className: 'nw-input', value: targetText, disabled: active || busy, onChange: e => setTargetText(e.target.value), placeholder: '例如：3, 5' })),
            field('必须逐字保留的原文片段（每行一段，可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: preserveText, disabled: active || busy, onChange: e => setPreserveText(e.target.value), placeholder: '已确认的试写开头、作者选定的句子或段落；若修订稿丢失这些内容会被拒绝保存。' }))) : null,
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: active || busy || !chapterId, onClick: startReview }, active ? '正在审稿/改稿…' : action === 'review' ? '开始审稿' : '开始审读并改稿'),
            active ? h('button', { type: 'button', className: 'nw-btn nw-btn-danger', onClick: stopReview }, '停止') : null,
            h('button', { type: 'button', className: 'nw-btn', disabled: active || busy || !onRewrite, onClick: rewrite, title: '用写作模型重新写出一章新稿，旧版本全部保留' }, '整章重写')),
          job ? h('div', { className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-row' },
              h('span', { className: 'nw-tag' }, reviewActionLabel(job.action)),
              h('span', { className: 'nw-tag nw-tag-accent' }, '模型意见'),
              h('span', { className: 'nw-tag nw-tag-accent' }, job.status === 'done' ? '完成' : job.status === 'running' ? '进行中' : job.status === 'cancelled' ? '已停止' : job.status === 'failed' ? '失败' : job.status),
              h('span', { className: 'nw-muted nw-small' }, `章节 ${job.chapterId || chapterId ? qualityChapterLabel(job.chapterId || chapterId) : '未记录'} · 第 ${job.currentRound || 0}/${job.rounds || 1} 轮 · 起始版本 ${job.startVersionId ? qualityVersionLabel(job.startVersionId) : '当前稿'}${job.reviewedVersionId ? ` · 实际审读 ${qualityVersionLabel(job.reviewedVersionId)}` : ''}${job.resultVersionId ? ` · 结果 ${qualityVersionLabel(job.resultVersionId)}` : ''}${job.scopeType ? ` · 范围 ${REVIEW_SCOPE_TYPE_OPTIONS.find(item => item[0] === job.scopeType)?.[1] || job.scopeType}` : ''}${jobPerspectiveLabel ? ` · 视角 ${jobPerspectiveLabel}` : ''}${jobReadingLabel ? ` · 阅读位置 ${jobReadingLabel}` : ''}${jobScopeLabel ? ` · ${jobScopeLabel}` : ''}${job.savedVersionIds?.length ? ` · 已保存 ${job.savedVersionIds.map(id => qualityVersionLabel(id)).join('、')}` : ''}`)),
            jobScopePartial ? h('div', { className: 'nw-alert nw-alert-warn' }, jobScopeNote) : null,
            job.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, job.error.message || '审稿失败') : null,
            job.lastRejectedReason ? h('div', { className: 'nw-alert nw-alert-warn' }, `最近一轮修订未采用：${job.lastRejectedReason}`) : null,
            jobCoverageGroups ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '5px 8px' } },
              h('div', { className: 'nw-section-title' }, '本次实际覆盖（如实标注已读 / 未覆盖 / 失败）'),
              h('div', { className: 'nw-muted nw-small' }, '未覆盖或失败的章节/段落不能当作已审，也不参与结论。'),
              h('div', { className: 'nw-row' },
                h('span', { className: 'nw-tag nw-tag-accent' }, `已读 ${jobCoverageGroups.read.length}`),
                h('span', { className: 'nw-tag' }, `未覆盖 ${jobCoverageGroups.uncovered.length}`),
                h('span', { className: `nw-tag ${jobCoverageGroups.failed.length ? 'nw-tag-error' : ''}` }, `失败 ${jobCoverageGroups.failed.length}`)),
              plainTextOf(job?.coverage?.note) ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, plainTextOf(job.coverage.note)) : null,
              jobCoverageGroups.read.length ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '已读：'), jobCoverageGroups.read.join('；')) : null,
              jobCoverageGroups.uncovered.length ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, h('span', { className: 'nw-muted' }, '未覆盖：'), jobCoverageGroups.uncovered.join('；')) : null,
              jobCoverageGroups.failed.length ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', color: 'var(--nw-error)' } }, h('span', null, '失败：'), jobCoverageGroups.failed.join('；')) : null) : (jobScopeLabel ? h('div', { className: 'nw-muted nw-small' },
              `覆盖说明：${jobScopeLabel}${jobScopePartial ? '；未提供的正文不在本次审读/改稿范围，不能视为整章覆盖。' : ''}`) : null),
            job?.readerReport ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '5px 8px' } },
              h('div', { className: 'nw-section-title' }, '模拟读者反馈（模拟推测，不是真实读者反馈）'),
              h('div', { className: 'nw-muted nw-small' }, `视角：${jobPerspectiveLabel || job.readerReport.perspectiveLabel || '模拟读者'}${job.readerReport.cutoff?.description ? ` · ${job.readerReport.cutoff.description}` : (jobReadingLabel ? ` · 阅读位置：${jobReadingLabel}` : '')}。只依据读到位置之前的内容，不把同章后文、全章摘要、未揭晓设定或编辑资料当成读者已知。`),
              jobReaderGroups.length ? jobReaderGroups.map(group => h('div', { key: group.title, className: 'nw-small' },
                h('div', { style: { fontWeight: 600 } }, group.title),
                h('div', { style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, group.items.join('；'))))
                : h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, plainTextOf(job.readerReport) || '没有可展示的模拟读者条目。')) : null,
            jobEvidenceItems.length > 0 ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '5px 8px' } },
              h('div', { className: 'nw-section-title' }, '审稿参考证据（只读，不改变“只审不改”）'),
              h('div', { className: 'nw-muted nw-small' }, '前章参考证据仅用于核对本章承接，不是本章已发生事实；未核实引句只作待核线索。'),
              jobEvidenceNote ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, jobEvidenceNote) : null,
              jobEvidenceCoverage ? h('div', { className: 'nw-muted nw-small' }, `前章人物 ${Number(jobEvidenceCoverage.priorCharacters) || 0} · 已核引句 ${Number(jobEvidenceCoverage.verifiedQuotes) || 0} · 未核引句 ${Number(jobEvidenceCoverage.unverifiedQuotes) || 0}`) : null,
              h('div', { className: 'nw-list', style: { gap: 4 } }, jobEvidenceItems.map(renderJobEvidence))) : null,
            showDisposeIssues ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '5px 8px' } },
              h('div', { className: 'nw-section-title' }, job.action === 'annotate' ? `逐条意见与处置（${jobIssues.length} 条；未处理的意见保留）` : `深审意见（${jobIssues.length} 条；只读，可定位原文）`),
              h('div', { className: 'nw-muted nw-small' }, job.action === 'annotate'
                ? '每条意见绑定来源版本、引句和定位；来源版本一致且未过期时才能直接采纳或编辑后采纳，应用后另存新稿。其他未处理意见保留；拒绝和误判单独记录，只有实际保留差异的采纳才可“记住这种写法”。'
                : '意见绑定来源版本与引句，仅供核对定位；需要逐条采纳时，请回正文选中片段并使用“正文旁批与逐条改稿”。'),
              jobIssues.length ? jobIssues.map(renderDisposeIssue) : h('div', { className: 'nw-muted nw-small' }, '任务未返回逐条意见；如失败请查看上方错误，正文仍可阅读与编辑。')) : null,
            (job.roundsHistory || []).slice().reverse().map(round => {
              const roundScope = round.reviewScope || job.reviewScope || null
              const roundScopeLabel = reviewScopeLabel(roundScope)
              const roundPartial = Boolean(roundScope && !roundScope.complete)
              const roundScopeNote = roundPartial
                ? (job.action === 'review'
                  ? `本轮${roundScopeLabel}：未提供的后文未审/未改，不能视为整章审稿结果。`
                  : round.savedVersionId
                    ? `本轮改稿${roundScopeLabel}：已按范围另存 ${round.savedVersionId}，未提供的后文未审/未改，未提供部分已原样保留。`
                    : `本轮改稿${roundScopeLabel}：未提供的后文未审/未改，本轮修订未保存。`)
                : ''
              return h('div', { key: round.round, className: 'nw-small' },
                h('div', { className: 'nw-row' }, h('span', { className: 'nw-tag' }, `第 ${round.round} 轮`), h('span', { className: 'nw-muted nw-small' }, `${round.status}${round.sourceVersionId ? ` · 实际来源版本 ${qualityVersionLabel(round.sourceVersionId)}` : ''}${round.savedVersionId ? ` · 保存为 ${qualityVersionLabel(round.savedVersionId)}` : ''}${roundScopeLabel ? ` · ${roundScopeLabel}` : ''}${round.rejectedReason ? ` · ${round.rejectedReason}` : ''}`)),
                roundPartial ? h('div', { className: 'nw-alert nw-alert-warn', style: { marginTop: 4 } }, roundScopeNote) : null,
                (showDisposeIssues ? [] : (round.issues || [])).map((issue, index) => h('div', { key: index, className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } },
                  `· [模型意见 · ${issue.dimension}] 「${issue.quote || '（无引句）'}」${issue.quoteVerified ? '' : '（引句未能核到原文）'}：${issue.problem || ''}${issue.suggestion ? ` 建议：${issue.suggestion}` : ''}`,
                  issue.quoteVerified && onLocate ? h('button', {
                    type: 'button', className: 'nw-btn nw-btn-small', style: { marginLeft: 6, display: 'inline-block' },
                    onClick: () => onLocate({ chapterId: job.chapterId || chapterId, quote: issue.quote, offset: issue.offset }),
                  }, '定位原文') : null)))
            }),
          ) : null,
          (job?.savedVersionIds || []).length > 0 ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => onReload && onReload(job.latestVersionId, job.chapterId || chapterId, { workId }) }, '读取最新修订稿'),
            h('span', { className: 'nw-muted nw-small' }, '可在“版本与快照”对照改前改后、采用或回退；旧版本不会被覆盖。')) : null),
          h('div', { className: 'nw-row' },
            onOpenHistory ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onOpenHistory }, '历史版本对照') : null,
            onOpenFeedback ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onOpenFeedback }, '反馈与学习') : null,
            h('span', { className: 'nw-muted nw-small' }, '局部改写、检查、历史与反馈沿用现有审稿/版本/反馈机制。')),
        jobs.length > 0 ? h('details', { className: 'nw-muted nw-small' },
          h('summary', { style: { cursor: 'pointer' } }, `本章审稿/改稿记录（${jobs.length} 条）`),
          jobs.slice(0, 10).map(item => h('div', { key: item.jobId, style: { padding: '3px 0' } }, `${fmtTime(item.createdAt)} · ${item.action === 'annotate' ? '逐条旁批' : item.action === 'review' ? '只审' : `改稿 ${item.rounds} 轮`} · ${item.status}${item.savedVersionIds?.length ? ` · 保存 ${item.savedVersionIds.join('、')}` : ''}`))) : null)
    }
