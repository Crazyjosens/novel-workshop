
    function emptyVersionRememberForm() {
      return {
        comment: '', classification: 'unclassified', dimension: '其他', scope: 'work', status: 'candidate',
        name: '', practice: '', whenToUse: '', exceptions: '', genres: '',
      }
    }

    function CandidateComposer({ call, workId, chapters, chapterId, chapter, selectionInfo, editorDirty, editorBase, onReload, setNotice, loadVersions }) {
      const [count, setCount] = useState(2)
      const [scopeType, setScopeType] = useState('chapter')
      const [targetChars, setTargetChars] = useState('1500')
      const [instruction, setInstruction] = useState('')
      const [modelOverride, setModelOverride] = useState('')
      const [job, setJob] = useState(null)
      const [candidateSetId, setCandidateSetId] = useState('')
      const [starting, setStarting] = useState(false)
      const [texts, setTexts] = useState({})
      const [textErrors, setTextErrors] = useState({})
      const [fragments, setFragments] = useState([])
      const [separatorMode, setSeparatorMode] = useState('blank')
      const [note, setNote] = useState('')
      const [preview, setPreview] = useState(null)
      const [previewBusy, setPreviewBusy] = useState(false)
      const [previewError, setPreviewError] = useState('')
      const [previewTick, setPreviewTick] = useState(0)
      const [composeBusy, setComposeBusy] = useState(false)
      const [composed, setComposed] = useState(null)
      const [adoptBusy, setAdoptBusy] = useState(false)
      const fetchingRef = useRef(new Set())
      const terminalRef = useRef('')
      const previewSeqRef = useRef(0)
      const chapterFull = chapter || (chapters || []).find(item => item.id === chapterId) || null
      const liveSelection = selectionInfo && selectionInfo.chapterId === chapterId && selectionInfo.quote ? selectionInfo : null
      const baseVersionId = (editorBase && editorBase.chapterId === chapterId && editorBase.versionId && editorBase.versionId !== 'original' ? editorBase.versionId : '')
        || (liveSelection && liveSelection.canUseSavedVersion ? liveSelection.versionId : '')
        || chapterFull?.selectedVersionId || ''
      const candidates = candidateSetCandidates(job)
      const statusOfJob = String(job?.status || '')
      const activeJob = Boolean(job && ['queued', 'running', 'pending', 'generating'].includes(statusOfJob))
      const jobCandidateSetId = job?.candidateSetId || job?.setId || job?.jobId || job?.id || ''
      const candidatesSignature = candidates.map(item => `${item.versionId || ''}:${item.status || ''}:${item.complete === false ? 'partial' : 'complete'}:${item.text !== undefined && item.text !== null ? 'text' : 'preview'}`).join('|')
      const separator = separatorMode === 'blank' ? '\n\n' : separatorMode === 'newline' ? '\n' : ''
      const isCandidateJobActive = status => ['queued', 'running', 'pending', 'generating'].includes(String(status || ''))
      const candidateStatusText = status => {
        if (status === 'queued') return '排队中'
        if (status === 'pending') return '等待中'
        if (status === 'running' || status === 'generating') return '生成中'
        if (status === 'done' || status === 'completed') return '完成'
        if (status === 'failed') return '失败'
        if (status === 'cancelled') return '已停止'
        return status || '状态未知'
      }
      const fullTextFor = candidate => {
        if (!candidate) return undefined
        if (candidate.text !== undefined && candidate.text !== null) return String(candidate.text)
        if (candidate.versionId && texts[candidate.versionId] !== undefined) return texts[candidate.versionId]
        return undefined
      }
      const loadCandidateText = async versionId => {
        if (!versionId || fetchingRef.current.has(versionId)) return
        fetchingRef.current.add(versionId)
        try {
          const res = await call('getChapter', { workId, chapterId, versionId })
          setTexts(prev => ({ ...prev, [versionId]: String(res?.text ?? '') }))
          setTextErrors(prev => { const next = { ...prev }; delete next[versionId]; return next })
        } catch (error) {
          setTextErrors(prev => ({ ...prev, [versionId]: messageOf(error, '读取候选全文失败。') }))
        } finally { fetchingRef.current.delete(versionId) }
      }
      const fragmentsForRequest = list => (list || []).map(item => {
        if (item.mode === 'full') return { sourceVersionId: item.sourceVersionId }
        if (item.mode === 'paragraphs') {
          return { sourceVersionId: item.sourceVersionId, paragraphStart: item.paragraphStart, paragraphEnd: item.paragraphEnd }
        }
        return { sourceVersionId: item.sourceVersionId, start: item.start, end: item.end }
      })

      useEffect(() => {
        setJob(null); setCandidateSetId(''); setStarting(false)
        setTexts({}); setTextErrors({}); setFragments([]); setPreview(null); setPreviewError('')
        setComposed(null); setAdoptBusy(false); setComposeBusy(false)
        fetchingRef.current.clear(); terminalRef.current = ''
      }, [workId, chapterId])
      useEffect(() => {
        if (!job || !candidateSetId || !activeJob) return undefined
        let cancelled = false
        let timer = null
        const tick = async () => {
          if (cancelled) return
          try {
            const res = await call('getCandidateSet', { workId, candidateSetId })
            if (cancelled) return
            const next = res?.job || res || null
            if (!next) return
            setJob(next)
            const nextSetId = next.candidateSetId || next.setId || next.jobId || next.id || ''
            if (nextSetId && nextSetId !== candidateSetId) setCandidateSetId(nextSetId)
            if (!isCandidateJobActive(next.status)) {
              if (terminalRef.current !== candidateSetId) {
                terminalRef.current = candidateSetId
                await loadVersions()
                const countDone = candidateSetCandidates(next).length
                if (next.status === 'done' || next.status === 'completed') {
                  setNotice('success', `候选生成完成：已保存 ${countDone} 篇候选（默认未选中，不写入正式记忆）。请并排查看、选段组合，再决定是否采用；错误与残稿会保留在下方。`)
                } else if (next.status === 'cancelled') {
                  setNotice('info', '候选生成已停止；已保存残稿和旧稿保留，未选稿不会写入正式记忆。')
                } else {
                  setNotice('error', `候选生成失败：${next.error?.message || next.error || '未知错误'}。已保存残稿与旧稿保留，未选稿不写入正式记忆。`)
                }
              }
            } else {
              timer = setTimeout(tick, 700)
            }
          } catch (error) {
            if (!cancelled) {
              setNotice('error', `读取候选进度失败：${messageOf(error)}`)
              timer = setTimeout(tick, 1500)
            }
          }
        }
        tick()
        return () => { cancelled = true; if (timer) clearTimeout(timer) }
      }, [workId, candidateSetId, activeJob])
      useEffect(() => {
        if (activeJob) return
        for (const candidate of candidates) {
          if (!candidate?.versionId || candidate.text !== undefined && candidate.text !== null) continue
          if (texts[candidate.versionId] !== undefined || textErrors[candidate.versionId]) continue
          loadCandidateText(candidate.versionId)
        }
      }, [workId, chapterId, candidatesSignature, activeJob])
      useEffect(() => {
        const seq = ++previewSeqRef.current
        if (!chapterId || fragments.length === 0) {
          setPreview(null); setPreviewError(''); setPreviewBusy(false)
          return undefined
        }
        const timer = setTimeout(async () => {
          setPreviewBusy(true); setPreviewError('')
          try {
            const res = await call('previewComposition', {
              workId, chapterId, fragments: fragmentsForRequest(fragments), separator, note,
              ...(candidateSetId ? { candidateSetId } : {}),
            })
            if (seq !== previewSeqRef.current) return
            setPreview(res)
          } catch (error) {
            if (seq !== previewSeqRef.current) return
            setPreview(null); setPreviewError(messageOf(error, '读取组合预览失败。'))
          } finally {
            if (seq === previewSeqRef.current) setPreviewBusy(false)
          }
        }, 180)
        return () => { clearTimeout(timer); if (previewSeqRef.current === seq) previewSeqRef.current += 1 }
      }, [workId, chapterId, fragments, separator, note, previewTick, candidateSetId])

      const startCandidates = async () => {
        if (!chapterId) return
        if (scopeType !== 'chapter') {
          if (!liveSelection || !liveSelection.canUseSavedVersion) { setNotice('error', '按当前选区生成候选需要绑定已保存版本；请保存后在正文中重新选中场景或对白。'); return }
          if (liveSelection.dirty) { setNotice('error', '当前有未保存修改，选区偏移与已保存底稿不一致。请先保存草稿并重新选中，再生成候选。'); return }
          if (!baseVersionId) { setNotice('error', '按当前选区生成候选需要绑定已保存版本；请先保存一稿并重新选中。'); return }
        }
        const numericTarget = Math.round(Number(targetChars))
        const hasSelectionRange = Boolean(liveSelection && Number.isInteger(liveSelection.start) && Number.isInteger(liveSelection.end) && liveSelection.end > liveSelection.start)
        const selectionScope = scopeType === 'chapter'
          ? { type: 'chapter' }
          : {
            type: scopeType,
            ...(hasSelectionRange
              ? { start: liveSelection.start, end: liveSelection.end }
              : (liveSelection?.targetParagraphs?.length ? { targetParagraphs: liveSelection.targetParagraphs } : { quote: liveSelection?.quote || '' })),
          }
        const payload = {
          workId, chapterId, count: Number(count) || 2,
          scope: selectionScope,
          ...(baseVersionId ? { baseVersionId } : {}),
          instruction: String(instruction || '').trim(),
          ...(Number.isFinite(numericTarget) && numericTarget > 0 ? { targetChars: numericTarget } : {}),
          ...(modelOverride ? { modelOverride } : {}),
        }
        setStarting(true)
        setTexts({}); setTextErrors({}); setFragments([]); setPreview(null); setPreviewError(''); setComposed(null)
        fetchingRef.current.clear(); terminalRef.current = ''
        try {
          const res = await call('generateCandidates', payload)
          const nextJob = res?.job || null
          const nextSetId = res?.candidateSetId || nextJob?.candidateSetId || nextJob?.setId || nextJob?.jobId || nextJob?.id || ''
          setJob(nextJob); setCandidateSetId(nextSetId)
          if (nextJob && !isCandidateJobActive(nextJob.status)) {
            terminalRef.current = nextSetId
            await loadVersions()
            if (nextJob.status === 'done' || nextJob.status === 'completed') setNotice('success', '候选生成完成（默认未选中，不写入正式记忆）；请查看下方候选，失败残稿和错误会保留。')
            else setNotice(nextJob.status === 'cancelled' ? 'info' : 'error', nextJob.status === 'cancelled' ? '候选生成已停止；残稿保留。' : `候选生成失败：${nextJob.error?.message || nextJob.error || '未知错误'}。`)
          } else {
            setNotice('info', `已开始生成 ${payload.count} 篇候选（范围：${scopeType === 'chapter' ? '整章' : scopeType === 'scene' ? '当前选区场景' : '当前选区对白'}，底稿 ${baseVersionId || '空白底稿'}）。候选默认未选中、不写入正式记忆；完成或失败前仅在本面板轮询进度。`)
          }
        } catch (error) {
          setNotice('error', `生成候选失败：${messageOf(error)}`)
        } finally { setStarting(false) }
      }
      const toggleParagraph = (candidate, paragraph, order) => {
        const versionId = candidate?.versionId
        if (!versionId) return
        const exists = fragments.some(item => item.sourceVersionId === versionId && item.start === paragraph.start && item.end === paragraph.end)
        if (exists) {
          setComposed(null)
          setFragments(prev => prev.filter(item => !(item.sourceVersionId === versionId && item.start === paragraph.start && item.end === paragraph.end)))
          return
        }
        setComposed(null)
        setFragments(prev => [
          ...prev.filter(item => !(item.sourceVersionId === versionId && item.start < paragraph.end && item.end > paragraph.start)),
          {
            mode: 'paragraphs', sourceVersionId: versionId, start: paragraph.start, end: paragraph.end,
            paragraphStart: paragraph.index, paragraphEnd: paragraph.index,
            text: paragraph.text, label: `候选 ${candidate.index || order + 1} · 第 ${paragraph.index} 段`,
          },
        ])
      }
      const toggleWholeCandidate = (candidate, order) => {
        const versionId = candidate?.versionId
        const fullText = fullTextFor(candidate)
        if (!versionId || fullText === undefined) return
        const wholeExists = fragments.some(item => item.sourceVersionId === versionId && item.start === 0 && item.end === fullText.length)
        if (wholeExists) {
          setComposed(null)
          setFragments(prev => prev.filter(item => !(item.sourceVersionId === versionId && item.start === 0 && item.end === fullText.length)))
          return
        }
        const paras = splitCandidateParagraphs(fullText)
        setComposed(null)
        setFragments(prev => [
          ...prev.filter(item => item.sourceVersionId !== versionId),
          {
            mode: 'full', sourceVersionId: versionId, start: 0, end: fullText.length,
            paragraphStart: 1, paragraphEnd: paras.length || 1,
            text: fullText, label: `候选 ${candidate.index || order + 1} · 整篇`,
          },
        ])
      }
      const moveFragment = (index, direction) => {
        const target = index + direction
        if (target < 0 || target >= fragments.length) return
        setComposed(null)
        setFragments(prev => {
          const next = prev.slice()
          const current = next[index]
          next[index] = next[target]; next[target] = current
          return next
        })
      }
      const removeFragment = index => { setComposed(null); setFragments(prev => prev.filter((_, itemIndex) => itemIndex !== index)) }
      const compose = async () => {
        if (!fragments.length) { setNotice('error', '请先从候选中勾选段落或整段加入组合。'); return }
        setComposeBusy(true)
        try {
          const res = await call('composeCandidates', {
            workId, chapterId, fragments: fragmentsForRequest(fragments), separator, note,
            ...(candidateSetId ? { candidateSetId } : {}),
          })
          const version = res?.version || res?.result?.version || res?.composition?.version || null
          const versionId = version?.id || res?.versionId || res?.composition?.versionId || res?.composedVersionId || ''
          const provenanceObject = res?.provenance && typeof res.provenance === 'object' && !Array.isArray(res.provenance) ? res.provenance : null
          const provenance = Array.isArray(res?.provenance) ? res.provenance
            : Array.isArray(provenanceObject?.fragments) ? provenanceObject.fragments
              : Array.isArray(res?.composition?.provenance?.fragments) ? res.composition.provenance.fragments
                : Array.isArray(res?.composition?.provenance) ? res.composition.provenance
                  : Array.isArray(version?.provenance?.fragments) ? version.provenance.fragments
                    : Array.isArray(res?.fragments) ? res.fragments : []
          setComposed({ version, versionId, provenance, preview: res?.preview || res?.composition?.preview || null, response: res })
          await loadVersions()
        setNotice('success', `组合稿已另存${versionId ? `为${nwVersionDisplayName(versionId, version || null)}` : ''}（默认未选中、不写入正式记忆）。请先核对预览和片段来源，再点“采用此稿”；原候选与旧稿都保留可回看。`)
        } catch (error) {
          setNotice('error', `另存组合稿失败：${messageOf(error)}`)
        } finally { setComposeBusy(false) }
      }
      const adoptComposed = async () => {
        const versionId = composed?.versionId || composed?.version?.id
        if (!versionId) return
        if (editorDirty && typeof window !== 'undefined' && typeof window.confirm === 'function') {
        if (!window.confirm(`当前有未保存修改。把${nwVersionDisplayName(versionId, composed?.version || null)}选为当前稿并刷新编辑器？草稿与旧版本会保留，采用前请确认已保存需要保留的修改。`)) return
        }
        setAdoptBusy(true)
        try {
          await call('selectVersion', { workId, chapterId, versionId })
          await loadVersions()
          if (onReload) await onReload(versionId, chapterId, { workId })
          setComposed(prev => prev ? { ...prev, selectedVersionId: versionId } : prev)
        setNotice('success', `已采用组合稿（${nwVersionDisplayName(versionId, composed?.version || null)}）为当前选中稿，并刷新编辑器。原候选、旧稿和其他版本全部保留；现在它按正常选中稿规则参与后续上下文与记忆。`)
        } catch (error) {
          setNotice('error', `采用组合稿失败：${messageOf(error)}。组合稿与候选仍保留在版本列表中，当前选中稿未改动。`)
        } finally { setAdoptBusy(false) }
      }

      const previewData = preview?.preview !== undefined ? preview.preview : preview
      const previewText = typeof previewData === 'string'
        ? previewData
        : String(previewData?.text ?? previewData?.preview ?? previewData?.composedText ?? preview?.text ?? '')
      const previewSeams = Array.isArray(previewData?.seams) ? previewData.seams
        : Array.isArray(preview?.seams) ? preview.seams : []
      const seamTextOf = seam => {
        if (typeof seam === 'string') return seam
        if (seam && typeof seam === 'object' && (seam.fromFragmentIndex !== undefined || seam.boundary)) {
          const boundary = seam.boundary && typeof seam.boundary === 'object' ? seam.boundary : {}
          return `片段 ${seam.fromFragmentIndex ?? '?'}（${seam.fromVersionId || '?'}）→ 片段 ${seam.toFragmentIndex ?? '?'}（${seam.toVersionId || '?'}）：前段结尾「…${boundary.fromTail || ''}」接后段开头「${boundary.toHead || ''}…」${seam.separator ? `，分隔符 ${JSON.stringify(seam.separator)}` : ''}`
        }
        return plainTextOf(seam?.note || seam?.problem || seam?.message || seam?.warning || seam?.reason || seam?.summary || seam?.text || seam) || '（没有文字说明）'
      }
      const localSeams = fragments.slice(1).map((fragment, index) => ({
        between: `${index + 1} → ${index + 2}`,
        before: String(fragments[index]?.text || '').slice(-28).replace(/\n/g, ' '),
        after: String(fragment?.text || '').slice(0, 28).replace(/\n/g, ' '),
      }))
      const composedSelected = Boolean(composed?.versionId && ((chapterFull?.selectedVersionId && chapterFull.selectedVersionId === composed.versionId) || composed?.selectedVersionId === composed.versionId))
      const composedSources = Array.isArray(composed?.provenance) && composed.provenance.length ? composed.provenance : fragments
      const adoptBlockedByDraft = Boolean(editorDirty)

      return h('div', { className: 'nw-card' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-section-title' }, '多稿候选与组合'),
          h('span', { className: 'nw-tag' }, '默认一稿；不自动扩写')),
        h('div', { className: 'nw-muted nw-small' }, '只有主动点“生成候选”才调用模型；候选与组合稿默认未选中，点击“采用此稿”后才成为当前稿。原候选和旧稿都保留。'),
        h('div', { className: 'nw-row' },
          h('div', { style: { flex: '0 1 120px' } }, field('候选数量', h('select', {
            className: 'nw-select', value: count, disabled: starting || activeJob,
            onChange: event => setCount(Number(event.target.value)),
          }, [2, 3, 4, 5, 6].map(value => h('option', { key: value, value }, `${value} 篇`))))),
          h('div', { style: { flex: '1 1 180px' } }, field('候选范围', h('select', {
            className: 'nw-select', value: scopeType, disabled: starting || activeJob,
            onChange: event => setScopeType(event.target.value),
          }, h('option', { value: 'chapter' }, '整章'), h('option', { value: 'scene' }, '当前选区（场景）'), h('option', { value: 'dialogue' }, '当前选区（对白）'))))),
        h('div', { className: 'nw-muted nw-small' }, `绑定底稿：${baseVersionId || (scopeType === 'chapter' ? '尚无已保存版本（将从空白底稿生成）' : '尚无已保存版本（选区生成需先另存一稿）')}${editorDirty ? '；当前有未保存草稿，草稿仍保留。' : ''}`),
        scopeType !== 'chapter' ? (liveSelection ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '6px 8px' } },
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag nw-tag-accent' }, scopeType === 'dialogue' ? '对白选区' : '场景选区'),
            liveSelection.versionId ? h('span', { className: 'nw-tag' }, `来源版本 · ${nwVersionDisplayName(liveSelection.versionId, nwFindVersionMeta(liveSelection.versionId, chapter))}`) : null,
            h('span', { className: 'nw-muted nw-small' }, `第 ${liveSelection.start + 1}–${liveSelection.end} 字`)),
          h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `「${liveSelection.quote.length > 240 ? `${liveSelection.quote.slice(0, 240)}…` : liveSelection.quote}」`),
          (!liveSelection.canUseSavedVersion || liveSelection.dirty) ? h('div', { className: 'nw-alert nw-alert-warn' }, liveSelection.dirty ? '有未保存修改：请先保存草稿并重新选中，再按选区生成候选。' : '当前选区未绑定已保存版本；请先另存一稿并重新选择。') : null)
          : h('div', { className: 'nw-alert nw-alert-warn' }, '按场景/对白生成候选需要先在正文选中文字；当前没有可用选区。也可改回“整章”。')) : null,
        h('div', { className: 'nw-row' },
          h('div', { style: { flex: '0 1 130px' } }, field('每篇目标字数（可空）', h('input', {
            className: 'nw-input', type: 'number', min: 100, max: 6000, value: targetChars, disabled: starting || activeJob,
            onChange: event => setTargetChars(event.target.value),
          }))),
          h('div', { style: { flex: '1 1 220px', alignSelf: 'flex-end' } },
            h('button', {
              type: 'button', className: 'nw-btn nw-btn-primary',
              disabled: starting || activeJob || !chapterId,
              onClick: startCandidates,
            }, starting ? '正在提交候选任务…' : activeJob ? '候选生成中…' : `主动生成 ${count} 篇候选`))),
        field('本次候选补充要求（可空）', h('textarea', {
          className: 'nw-textarea', rows: 2, value: instruction, disabled: starting || activeJob,
          placeholder: '例如：一篇更克制、多留白，一篇对白更短；保留人物现有语气，不提前揭晓真相。',
          onChange: event => setInstruction(event.target.value),
        })),
        h(ModelOverrideControl, { call, value: modelOverride, onChange: setModelOverride, disabled: starting || activeJob, label: '本次候选模型' }),
        (starting || activeJob) ? h('div', { className: 'nw-alert nw-alert-info', role: 'status' },
          `候选任务${starting ? '准备中' : candidateStatusText(statusOfJob)}；已保存候选/残稿不会丢失。`) : null,
        job ? h('div', { className: 'nw-section-block nw-stack-sm' },
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag' }, '候选任务'),
            h('span', { className: `nw-tag ${['done', 'completed'].includes(statusOfJob) ? 'nw-tag-accent' : ['failed', 'error'].includes(statusOfJob) ? 'nw-tag-error' : ''}` }, candidateStatusText(statusOfJob)),
            h('span', { className: 'nw-muted nw-small' }, `候选集 ${jobCandidateSetId || candidateSetId || '待返回'} · 已收到 ${candidates.length} 篇${job?.type ? ` · 类型 ${job.type}` : ''}`)),
          job.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `任务错误：${job.error.message || job.error}`) : null,
          candidateSetId && activeJob ? h('div', { className: 'nw-muted nw-small' }, '正在读取候选进度；完成后自动刷新。') : null) : null,
        candidates.length > 0 ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '6px 8px' } },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, `候选并排对比（${candidates.length} 篇；默认均未选中）`),
            h('span', { className: 'nw-muted nw-small' }, `候选集 ${jobCandidateSetId || candidateSetId || ''}`)),
          h('div', { className: 'nw-muted nw-small' }, '勾选段落或整篇加入组合；未完成或失败的候选显示错误与残稿。'),
          h('div', { style: { overflowX: 'auto', paddingBottom: 4 } },
            h('div', { style: { display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, candidates.length)}, minmax(240px, 1fr))`, gap: 8, alignItems: 'start' } },
              candidates.map((candidate, order) => {
                const versionId = candidate.versionId || ''
                const fullText = fullTextFor(candidate)
                const loaded = fullText !== undefined
                const rawPreview = String(candidate.textPreview ?? candidate.text ?? fullText ?? '')
                const paras = loaded ? splitCandidateParagraphs(fullText) : []
                const wholeSelected = loaded && paras.length > 0 && fragments.some(item => item.sourceVersionId === versionId && item.start === 0 && item.end === fullText.length)
                const status = String(candidate.status || '')
                const composable = candidate.complete !== false && !['failed', 'cancelled'].includes(status)
        return h('div', { key: `${versionId || 'candidate'}-${order}`, className: 'nw-section-block nw-stack-sm', style: { minWidth: 0 } },
                  h('div', { className: 'nw-row' },
                    h('span', { className: 'nw-tag nw-tag-accent' }, `候选 ${candidate.index || order + 1}`),
                    h('span', { className: `nw-tag ${['failed', 'error'].includes(status) ? 'nw-tag-error' : (['done', 'completed'].includes(status) || candidate.complete === true) ? 'nw-tag-accent' : ''}` }, candidateStatusText(status || statusOfJob || (candidate.complete === false ? 'running' : 'done'))),
                    h('span', { className: 'nw-tag' }, candidate.complete === false && ['failed', 'cancelled'].includes(status) ? '残稿/未完成' : '默认未选中')),
              versionId ? h('div', { className: 'nw-muted nw-small' }, `来源版本 · ${nwVersionDisplayName(versionId, null)}`) : null,
                  candidate.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `错误：${candidate.error.message || candidate.error}`) : null,
                  !composable ? h('div', { className: 'nw-muted nw-small' }, '残稿仅供回看，不能加入组合。') : null,
                  versionId ? h('div', { className: 'nw-row' },
                    h('button', {
                      type: 'button', className: 'nw-btn nw-btn-small', disabled: activeJob || !loaded || !composable,
                      onClick: () => toggleWholeCandidate(candidate, order),
                    }, wholeSelected ? '移除整篇' : '整篇加入组合'),
                    loaded ? h('span', { className: 'nw-muted nw-small' }, `${paras.length} 段可勾选`) : textErrors[versionId] ? h('span', { className: 'nw-small', style: { color: 'var(--nw-error)' } }, '全文读取失败') : h('span', { className: 'nw-muted nw-small' }, '正在读取全文…')) : null,
                  versionId && !loaded && textErrors[versionId] ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => loadCandidateText(versionId) }, '重试读取全文') : null,
                  loaded ? h('div', { className: 'nw-stack-sm', style: { gap: 3, maxHeight: 380, overflow: 'auto', paddingRight: 2 } },
                    paras.length ? paras.map(paragraph => {
                      const covered = fragments.some(item => item.sourceVersionId === versionId && item.start < paragraph.end && item.end > paragraph.start)
                      return h('label', {
                        key: `${versionId}-${paragraph.index}`,
                        style: { display: 'flex', alignItems: 'flex-start', gap: 6, padding: '3px 5px', borderRadius: 6, background: covered ? 'var(--nw-selected)' : 'transparent', fontSize: 'var(--nw-action)', lineHeight: 1.6 },
                      },
                      h('input', { type: 'checkbox', checked: covered, disabled: activeJob || !composable, 'aria-label': `候选 ${candidate.index || order + 1} 第 ${paragraph.index} 段加入组合`, onChange: () => toggleParagraph(candidate, paragraph, order) }),
                      h('span', { style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', minWidth: 0 } }, paragraph.text))
                    }) : h('div', { className: 'nw-muted nw-small' }, '候选正文为空。'))
                    : (rawPreview || candidate.textPreview) ? h('pre', { className: 'nw-pre nw-prebox', style: { maxHeight: 300 } }, rawPreview) : h('div', { className: 'nw-muted nw-small' }, candidate.complete === false ? '尚无已保存残稿。' : '等待候选正文…'))
              })))) : null,
        h('div', { className: 'nw-note nw-stack-sm', style: { padding: '6px 8px' } },
          h('div', { className: 'nw-section-title' }, `组合顺序与来源片段（${fragments.length} 段；可上移/下移/移除）`),
          fragments.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '还没有加入片段。请在上方候选列中勾选段落，或点“整篇加入组合”；组合会按这里的顺序拼接。') : null,
        fragments.map((fragment, index) => h('div', { key: `${fragment.sourceVersionId}:${fragment.start}:${fragment.end}:${index}`, className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-row' },
              h('span', { className: 'nw-tag nw-tag-accent' }, `第 ${index + 1} 段`),
              h('span', { className: 'nw-tag' }, fragment.label || '组合片段'),
              h('span', { className: 'nw-muted nw-small' }, `来源 ${fragment.sourceVersionId} · 字 ${fragment.start}–${fragment.end} · 第 ${fragment.paragraphStart ?? '?'}–${fragment.paragraphEnd ?? fragment.paragraphStart ?? '?'} 段`)),
            h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, String(fragment.text || '').length > 180 ? `${String(fragment.text || '').slice(0, 180)}…` : (fragment.text || '（无预览文字）')),
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: composeBusy || index === 0, onClick: () => moveFragment(index, -1) }, '上移'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: composeBusy || index === fragments.length - 1, onClick: () => moveFragment(index, 1) }, '下移'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: composeBusy, onClick: () => removeFragment(index) }, '移除')))),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 150px' } }, field('片段分隔', h('select', {
              className: 'nw-select', value: separatorMode, disabled: composeBusy,
              onChange: event => { setComposed(null); setSeparatorMode(event.target.value) },
            }, h('option', { value: 'blank' }, '空行分隔（\\n\\n）'), h('option', { value: 'newline' }, '单换行（\\n）'), h('option', { value: 'none' }, '不加分隔')))),
            h('div', { style: { flex: '1 1 190px' } }, field('组合说明 / 新版本备注（可空）', h('input', {
              className: 'nw-input', value: note, disabled: composeBusy,
              placeholder: '例如：候选1开头 + 候选2收束；来源保留',
              onChange: event => { setComposed(null); setNote(event.target.value) },
            })))),
          previewBusy ? h('div', { className: 'nw-muted nw-small' }, '正在检查接缝与预览…')
            : previewError ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' },
              `预览失败：${previewError}`,
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', style: { marginLeft: 6 }, onClick: () => setPreviewTick(value => value + 1) }, '重试预览')) : null,
          localSeams.length > 0 ? h('div', { className: 'nw-small' },
            h('div', { className: 'nw-muted' }, '接缝（最终以预览为准）'),
            localSeams.map(seam => h('div', { key: seam.between, style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } },
              `片段 ${seam.between}：「…${seam.before}」 → 「${seam.after}…」`))) : (fragments.length === 1 ? h('div', { className: 'nw-muted nw-small' }, '当前只有 1 个片段，没有跨段接缝。') : null),
          previewSeams.length > 0 ? h('div', { className: 'nw-small' },
            h('div', { className: 'nw-muted' }, `接缝提示（${previewSeams.length} 条）`),
            previewSeams.map((seam, index) => h('div', { key: `preview-seam-${index}`, style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `· 接缝 ${index + 1}：${seamTextOf(seam)}`))) : null,
          previewText ? h('div', null,
            h('div', { className: 'nw-muted nw-small' }, '组合预览（尚未另存版本）'),
            h('pre', { className: 'nw-pre nw-prebox' }, previewText)) : (!previewBusy && !previewError && fragments.length > 0 ? h('div', { className: 'nw-muted nw-small' }, '等待预览文本…') : null),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: composeBusy || !fragments.length, onClick: compose },
              composeBusy ? '正在另存组合稿…' : '按此顺序另存组合稿（默认未选中）'),
            h('span', { className: 'nw-muted nw-small' }, '另存为新版本；不自动选中，不写入正式记忆。'))),
        composed ? h('div', { className: 'nw-section-block nw-stack-sm' },
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag nw-tag-accent' }, '组合稿已另存'),
            h('span', { className: `nw-tag ${composedSelected ? 'nw-tag-accent' : 'nw-tag-error'}` }, composedSelected ? '当前已选中' : '未选中（不写入正式记忆）'),
                composed.versionId ? h('span', { className: 'nw-muted nw-small' }, `版本 · ${nwVersionDisplayName(composed.versionId, composed.version || null)}`) : null),
          h('div', { className: 'nw-alert nw-alert-info' }, '点击“采用此稿”前，候选与组合稿都只是备选版本，不会成为当前稿。'),
          adoptBlockedByDraft ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, '当前正文有未保存草稿。为保留草稿、光标和阅读位置，请先回正文保存或处理草稿，再回来点“采用此稿”；组合稿已保留，不会丢失。') : null,
          h('div', { className: 'nw-small' },
            h('div', { className: 'nw-muted' }, `组合来源（${composedSources.length} 个片段，来源版本与范围可回查）`),
            composedSources.map((item, index) => h('div', { key: `source-${index}`, style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } },
              `· 第 ${item.index ?? index + 1} 段：来源 ${item.sourceVersionId || '?'} · 字 ${item.start ?? item.range?.start ?? '?'}–${item.end ?? item.range?.end ?? '?'} · 第 ${item.paragraphStart ?? item.range?.paragraphStart ?? '?'}–${item.paragraphEnd ?? item.range?.paragraphEnd ?? item.paragraphStart ?? item.range?.paragraphStart ?? '?'} 段`))),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: adoptBusy || composedSelected || !composed.versionId || adoptBlockedByDraft, onClick: adoptComposed },
              adoptBusy ? '正在采用…' : composedSelected ? '已是当前选中稿' : '采用此稿'),
            h('span', { className: 'nw-muted nw-small' }, '采用后会刷新编辑器与版本列表；未采用时不会改写当前选中稿或记忆。'))) : null)
    }

    function VersionPanel({ call, workId, chapters, chapterId, onChapterChange, onReload, setNotice, onLocate, onLocateOutline, selectionInfo, editorDirty, editorBase }) {
      const [data, setData] = useState(null)
      const [from, setFrom] = useState('')
      const [to, setTo] = useState('')
      const [diff, setDiff] = useState(null)
      const [impact, setImpact] = useState(null)
      const [impactLoading, setImpactLoading] = useState(false)
      const [impactError, setImpactError] = useState('')
      const [impactMarking, setImpactMarking] = useState('')
      const impactSeqRef = useRef(0)
      const [busy, setBusy] = useState(false)
      const [backups, setBackups] = useState([])
      const [exportScope, setExportScope] = useState('selected')
      const [fullBackups, setFullBackups] = useState([])
      const [fullBackupBusy, setFullBackupBusy] = useState(false)
      const [restoreBackupId, setRestoreBackupId] = useState('')
      const [restorePreview, setRestorePreview] = useState(null)
      const [restoreShared, setRestoreShared] = useState('copy')
      const [restoreTitle, setRestoreTitle] = useState('')
      const [restoreBusy, setRestoreBusy] = useState(false)
      const [restoreError, setRestoreError] = useState('')
      const [snap, setSnap] = useState(null)
      const [log, setLog] = useState([])
      const [snapMessage, setSnapMessage] = useState('')
      const [snapDiff, setSnapDiff] = useState(null)
      const [rememberOpen, setRememberOpen] = useState(false)
      const [rememberBusy, setRememberBusy] = useState(false)
      const [rememberFeedbackId, setRememberFeedbackId] = useState('')
      const [rememberForm, setRememberForm] = useState(emptyVersionRememberForm)
      const chapter = (data?.chapters || []).find(item => item.chapterId === chapterId) || (chapters || []).find(item => item.id === chapterId) || null
      const chapterIndex = nwBuildChapterIndex(chapters, { fullDirectory: true })
      const chapterLabel = (id, recordedTitle = '') => nwChapterDisplayName(id || '', chapterIndex, { recordedTitle })
      const diffVersionText = (versionId, label) => {
        const id = String(versionId || '').trim()
        if (id) return nwVersionDisplayName(id, nwFindVersionMeta(id, chapter, chapters, data?.chapters))
        const raw = plainTextOf(label)
        return raw ? ((nwVersionOrdinal(raw) || raw === 'original') ? nwVersionDisplayName(raw, null) : raw) : ''
      }
      const loadVersions = async () => {
        try { setData(await call('listVersions', { workId, chapterId })) } catch (error) { setNotice('error', messageOf(error)) }
      }
      const loadSnap = async () => {
        try {
          const status = await call('getSnapshotStatus', { workId })
          setSnap(status)
          if (status.enabled || status.initialized) { const res = await call('snapshotLog', { workId, limit: 20 }); setLog(res.commits || []) } else setLog([])
        } catch {}
      }
      const loadBackups = async () => {
        try { const res = await call('listBackups', { workId }); setBackups(res.backups || []) } catch {}
      }
      const loadFullBackups = async () => {
        try { const res = await call('listFullBackups', { workId }); setFullBackups(Array.isArray(res?.backups) ? res.backups : []) } catch {}
      }
      useEffect(() => {
        impactSeqRef.current += 1
        setDiff(null); setImpact(null); setImpactError(''); setImpactMarking(''); setImpactLoading(false)
        loadVersions()
      }, [chapterId, workId])
      useEffect(() => { setRestoreBackupId(''); setRestorePreview(null); setRestoreError(''); loadBackups(); loadFullBackups(); loadSnap() }, [workId])
      useEffect(() => {
        setRememberOpen(false); setRememberFeedbackId(''); setRememberBusy(false)
        setRememberForm(emptyVersionRememberForm())
      }, [chapterId, diff?.fromVersionId, diff?.toVersionId])
      const versionOptions = []
      if (chapter?.hasOriginal) versionOptions.push({ value: 'original', label: originalLabel(chapter) })
      for (const version of chapter?.versions || []) versionOptions.push({ value: version.id, label: versionLabel(version) })
      useEffect(() => {
        const values = versionOptions.map(item => item.value)
        if (values.length === 0) { setFrom(''); setTo(''); return }
        setTo(values[values.length - 1])
        setFrom(values.length > 1 ? values[values.length - 2] : '')
      }, [chapterId, data?.chapters?.length, chapter?.selectedVersionId, (chapter?.versions || []).length])

      const compare = async () => {
        if (!to) { setNotice('error', '没有可比较的目标版本。'); return }
        impactSeqRef.current += 1
        setImpact(null); setImpactError(''); setImpactMarking(''); setImpactLoading(false)
        setBusy(true)
        try {
          const res = await call('diffVersions', { workId, chapterId, ...(from ? { from } : {}), to })
          setDiff(res)
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const loadDownstreamImpact = async () => {
        if (!diff) return
        const fromKey = diff.fromVersionId || from
        const toKey = diff.toVersionId || to
        if (!toKey) { setNotice('error', '请先对照两个版本，再查看后文影响。'); return }
        const seq = ++impactSeqRef.current
        setImpactLoading(true); setImpactError(''); setImpactMarking('')
        try {
          const report = await call('getDownstreamImpact', { workId, chapterId, from: fromKey, to: toKey })
          if (seq !== impactSeqRef.current) return
          setImpact(report && typeof report === 'object' ? report : { impacts: [], summary: { total: 0 }, note: '' })
        } catch (error) {
          if (seq !== impactSeqRef.current) return
          setImpact(null)
          setImpactError(messageOf(error, '读取后文影响失败。'))
        } finally {
          if (seq === impactSeqRef.current) setImpactLoading(false)
        }
      }
      const markImpact = async (item, disposition) => {
        if (!item?.id || impactMarking) return
        const seq = impactSeqRef.current
        setImpactMarking(`${item.id}:${disposition}`)
        try {
          const payload = { workId, chapterId, itemId: item.id, disposition }
          const fromKey = impact?.fromVersionId || diff?.fromVersionId || from
          const toKey = impact?.toVersionId || diff?.toVersionId || to
          if (fromKey) payload.from = fromKey
          if (toKey) payload.to = toKey
          const res = await call('markDownstreamImpact', payload)
          if (seq !== impactSeqRef.current) return
          setImpact(prev => prev && typeof prev === 'object' ? {
            ...prev,
            impacts: (Array.isArray(prev.impacts) ? prev.impacts : []).map(entry => entry?.id === item.id
              ? { ...entry, mark: { disposition: res?.disposition || disposition, markedAt: res?.markedAt || new Date().toISOString() } }
              : entry),
          } : prev)
          setNotice('info', disposition === 'confirmed'
            ? '已记录“已核对”。只保存核对标记，不改后文正文、版本或审批，也不触发全书审稿。'
            : '已记录“有意安排”。只保存核对标记，不改后文正文、版本或审批，也不触发全书审稿。')
        } catch (error) {
          setNotice('error', `记录核对标记失败：${messageOf(error)}。后文正文与版本未改动。`)
        } finally { setImpactMarking('') }
      }
      const restore = async versionId => {
        const restoreName = nwVersionDisplayName(versionId, nwFindVersionMeta(versionId, chapter, chapters, data?.chapters))
        if (!window.confirm(`把${restoreName}的正文回退为新版本并选中？不会删除任何旧版本。`)) return
        setBusy(true)
        try {
          const res = await call('restoreVersion', { workId, chapterId, versionId })
          setNotice('success', `已从${restoreName}回退：保存为新版本 ${nwVersionDisplayName(res.version.id, res.version)}，旧版本全部保留。`)
          await loadVersions()
          if (onReload) await onReload(res.version.id, chapterId, { workId })
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const changeRememberField = (key, value) => setRememberForm(prev => {
        const next = { ...prev, [key]: value }
        if (key === 'classification' && value === 'fact-correction') next.scope = 'work'
        return next
      })
      const closeRemember = () => {
        if (rememberBusy) return
        setRememberOpen(false); setRememberFeedbackId(''); setRememberForm(emptyVersionRememberForm())
      }
      const submitRemember = async () => {
        if (!diff) return
        setRememberBusy(true)
        let feedbackId = rememberFeedbackId
        try {
          if (!feedbackId) {
            const recorded = await call('recordVersionFeedback', {
              workId, chapterId,
              from: diff.fromVersionId || from, to: diff.toVersionId || to,
              comment: rememberForm.comment.trim(), classification: rememberForm.classification,
            })
            feedbackId = recorded?.entry?.id || recorded?.feedback?.id || ''
            if (!feedbackId) throw new Error('没有返回这次亲改反馈的编号。')
            setRememberFeedbackId(feedbackId)
          }
          const isFact = rememberForm.classification === 'fact-correction'
          const payload = {
            workId, feedbackId, scope: isFact ? 'work' : rememberForm.scope,
            status: rememberForm.status, dimension: rememberForm.dimension,
            genres: rememberForm.genres.trim(),
          }
          for (const key of ['name', 'practice', 'whenToUse', 'exceptions']) {
            if (String(rememberForm[key] || '').trim()) payload[key] = rememberForm[key].trim()
          }
          if (rememberForm.comment.trim()) payload.authorNote = rememberForm.comment.trim()
          const res = await call('deriveKnowledge', payload)
          const knowledge = res?.knowledge || res
          setNotice('success', `已记录这次亲改并记住写法「${knowledge?.name || rememberForm.name || '未命名'}」（${knowledge?.status === 'active' ? '已启用，会按场景参考' : '待筛选，尚未参与写作'}）。旧稿、正文与版本选择都没有自动改动。`)
          setRememberOpen(false); setRememberFeedbackId(''); setRememberForm(emptyVersionRememberForm())
        } catch (error) {
          setNotice('error', `${feedbackId ? '亲改反馈已记录，但形成写法失败' : '记录这次亲改失败'}：${messageOf(error)}${feedbackId ? '。可再次点保存只重试提炼，不会重复记录同一条反馈。' : ''}`)
        } finally { setRememberBusy(false) }
      }
      const doBackup = async () => {
        setBusy(true)
        try {
          const res = await call('backupWork', { workId, note: '右侧面板手动备份' })
          setNotice('success', `已备份 ${res.files} 个文件（${Math.round((res.bytes || 0) / 1024)} KB）到 ${res.relative}。`)
          await loadBackups()
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const exportWork = async format => {
        setBusy(true)
        try {
          const res = await call('exportWork', { workId, format, scope: exportScope })
          setNotice('success', `已按${exportScope === 'original' ? '只读原文' : '当前选中稿'}导出 ${res.chapters} 章（${res.chars} 字）为 ${String(format).toUpperCase()} 到 ${res.relative}。${res.styleNote ? `样式说明：${res.styleNote}` : ''}`)
          try {
            let blob
            if (res.base64) {
              const binary = atob(res.base64)
              const bytes = new Uint8Array(binary.length)
              for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
              blob = new Blob([bytes], { type: res.mime || 'application/octet-stream' })
            } else {
              blob = new Blob([res.text || ''], { type: res.mime || 'text/plain;charset=utf-8' })
            }
            const url = URL.createObjectURL(blob)
            const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${(res.relative || '').split('/').pop() || `novel.${res.extension || format}`}`
            document.body.appendChild(anchor); anchor.click(); anchor.remove()
            setTimeout(() => URL.revokeObjectURL(url), 1500)
          } catch {}
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const doFullBackup = async () => {
        setFullBackupBusy(true)
        try {
          const res = await call('fullBackupWork', { workId, note: '右侧面板完整备份' })
          setNotice('success', `已完整备份到 ${res.relative || res.dir}（${res.fileCount ?? res.files ?? 0} 个文件，${Math.round((res.totalBytes || res.bytes || 0) / 1024)} KB，关联经验 ${res.knowledgeCount ?? res.counts?.knowledgeItems ?? 0} 条）。`)
          await loadFullBackups()
        } catch (error) { setNotice('error', messageOf(error)) } finally { setFullBackupBusy(false) }
      }
      const refreshRestorePreview = async (backupId, shared, title) => {
        setRestoreBusy(true); setRestoreError('')
        try {
          const res = await call('previewRestoreBackup', { backupId, sharedKnowledge: shared, ...(title && title.trim() ? { title: title.trim() } : {}) })
          setRestorePreview(res)
        } catch (error) {
          setRestorePreview(null)
          setRestoreError(messageOf(error, '读取恢复预览失败。'))
        } finally { setRestoreBusy(false) }
      }
      const openRestorePreview = async backup => {
        const id = backup.backupId
        setRestoreBackupId(id); setRestoreTitle(''); setRestoreShared('copy'); setRestoreError(''); setRestorePreview(null)
        await refreshRestorePreview(id, 'copy', '')
      }
      const changeRestoreShared = mode => {
        setRestoreShared(mode)
        if (restoreBackupId) refreshRestorePreview(restoreBackupId, mode, restoreTitle)
      }
      const confirmRestore = async () => {
        if (!restoreBackupId || restoreBusy) return
        setRestoreBusy(true); setRestoreError('')
        try {
          const res = await call('restoreBackupCopy', {
            backupId: restoreBackupId,
            sharedKnowledge: restoreShared,
            ...(restoreTitle.trim() ? { title: restoreTitle.trim() } : {}),
            note: '右侧面板恢复副本',
          })
          setNotice('success', `已另存为副本《${res.title || res.work?.title || ''}》（${res.workId || res.work?.id || ''}），原作品与其它作品未改动。共享经验方式：${res.knowledge?.label || restoreShared}；运行中的任务、审阅和练习不会恢复执行。请到书架刷新查看副本。`)
          setRestoreBackupId(''); setRestorePreview(null)
          await loadFullBackups()
        } catch (error) {
          setRestoreError(messageOf(error, '恢复副本失败。'))
        } finally { setRestoreBusy(false) }
      }
      const toggleSnapshots = async enabled => {
        setBusy(true)
        try {
          const status = await call('enableSnapshots', { workId, enabled })
          setSnap(status)
          setNotice('info', enabled ? '已为这部作品启用独立的本地 Git 快照仓库（数据目录 snapshots/ 下）；不影响源码仓库与活动书稿。' : '已关闭这部作品的作品快照；已有快照历史保留。')
          await loadSnap()
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const saveSnapshot = async () => {
        setBusy(true)
        try {
          const res = await call('snapshotWork', { workId, message: snapMessage })
          setNotice(res.committed ? 'success' : 'info', res.committed ? `已保存作品快照 ${res.shortCommit}：${res.message}` : '内容与上一个快照一致，没有新建提交。')
          setSnapMessage('')
          await loadSnap()
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const compareSnapshots = async () => {
        if (log.length < 2) return
        try { setSnapDiff(await call('snapshotDiff', { workId, from: log[1].hash, to: log[0].hash })) }
        catch (error) { setNotice('error', messageOf(error)) }
      }
      const restoreSnapshot = async entry => {
        if (!window.confirm(`把快照 ${entry.shortHash} 的章节正文恢复为新草稿？不会 git reset，也不会删除现有版本。`)) return
        setBusy(true)
        try {
          const res = await call('restoreSnapshot', { workId, hash: entry.hash })
          setNotice(res.restored.length ? 'success' : 'info', res.restored.length ? `已从快照 ${entry.shortHash} 恢复 ${res.restored.length} 章为新草稿（旧版本保留）。` : '快照内容与当前选中稿一致，无需恢复。')
          await loadVersions(); await loadSnap()
          if (res.restored.length > 0 && onReload) {
            const lastRestored = res.restored[res.restored.length - 1]
            await onReload(lastRestored.versionId, lastRestored.chapterId, { workId })
          }
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const impactItems = Array.isArray(impact?.impacts) ? impact.impacts.filter(item => item && typeof item === 'object') : []
      const impactSummary = impact?.summary && typeof impact.summary === 'object' ? impact.summary : {}
      const summaryCount = (key, fallback) => {
        const value = impactSummary[key]
        return value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback
      }
      const impactTotal = summaryCount('total', impactItems.length)
      const impactFactConflict = summaryCount('factConflict', impactItems.filter(item => item.classification === 'fact-conflict').length)
      const impactPossibleIntentional = summaryCount('possibleIntentional', impactItems.filter(item => item.classification === 'possible-intentional').length)
      const impactInsufficient = summaryCount('insufficient', impactItems.filter(item => item.classification === 'insufficient').length)
      const renderImpactEvidence = (evidenceItem, index) => {
        if (!evidenceItem) return null
        const locator = evidenceItem.locator && typeof evidenceItem.locator === 'object' ? evidenceItem.locator : null
        const source = evidenceItem.source || locator?.source || 'text'
        const sourceLabel = source === 'outline' ? '章纲' : source === 'memory' ? '前情' : '正文'
        const quote = plainTextOf(evidenceItem.quote || locator?.quote)
        const evidenceChapterId = evidenceItem.chapterId || locator?.chapterId || ''
        const chapterTitle = plainTextOf(evidenceItem.chapterTitle || locator?.chapterTitle)
        const startValue = evidenceItem.start ?? locator?.start
        const offset = startValue !== null && startValue !== undefined && startValue !== '' && Number.isFinite(Number(startValue)) ? Number(startValue) : undefined
        const baseStatus = evidenceVerifyBase(evidenceItem)
        const statusLabel = plainTextOf(evidenceItem.statusLabel)
        const note = plainTextOf(evidenceItem.note)
        const canLocateText = source !== 'outline' && Boolean(evidenceChapterId) && Boolean(quote) && typeof onLocate === 'function'
        const canLocateOutline = source === 'outline' && Boolean(evidenceChapterId) && typeof onLocateOutline === 'function'
        const locateTextLabel = evidenceItem.kind === 'before' ? '打开前文引句' : evidenceItem.kind === 'after' ? '打开改后引句' : '打开后文引句'
        return h('div', { key: evidenceItem.id || `${evidenceChapterId || 'evidence'}-${index}`, className: 'nw-section-block nw-stack-sm' },
          h('div', { className: 'nw-row' },
            plainTextOf(evidenceItem.kind) ? h('span', { className: 'nw-tag' }, plainTextOf(evidenceItem.kind)) : null,
            h('span', { className: 'nw-tag' }, sourceLabel),
            h('span', { className: `nw-tag ${evidenceVerifyTone(evidenceItem)}` }, baseStatus),
            statusLabel && statusLabel !== baseStatus ? h('span', { className: 'nw-muted nw-small' }, statusLabel) : null,
            evidenceChapterId || chapterTitle || evidenceItem.versionId
              ? h('span', { className: 'nw-muted nw-small' }, `${evidenceChapterId ? chapterLabel(evidenceChapterId, chapterTitle) : nwChapterDisplayName({ title: chapterTitle }, chapterIndex)}${evidenceItem.versionId ? ` · ${nwVersionDisplayName(evidenceItem.versionId, null)}` : ''}`)
              : null),
          plainTextOf(evidenceItem.label) ? h('div', { className: 'nw-small', style: { fontWeight: 600, wordBreak: 'break-word' } }, plainTextOf(evidenceItem.label)) : null,
          quote ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `「${quote}」`) : null,
          note ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `备注：${note}`) : null,
          canLocateText || canLocateOutline ? h('div', { className: 'nw-row' },
            canLocateText ? h('button', {
              type: 'button', className: 'nw-btn nw-btn-small',
              title: evidenceItem.kind === 'before' || evidenceItem.kind === 'after'
                ? '打开被修改的前文章节并定位这条引句，未保存草稿会保留'
                : source === 'memory' ? '尝试在对应章节正文中定位这条前情引句，未保存草稿会保留' : '打开对应后章正文并定位这条引句，未保存草稿会保留',
              onClick: () => onLocate({
                chapterId: evidenceChapterId, quote,
                ...(offset !== undefined ? { offset } : {}),
                ...(evidenceItem.versionId ? { versionId: evidenceItem.versionId } : {}),
              }),
            }, locateTextLabel) : null,
            canLocateOutline ? h('button', {
              type: 'button', className: 'nw-btn nw-btn-small',
              title: '在资料栏打开对应章的章纲（不改正文）',
              onClick: () => onLocateOutline({ chapterId: evidenceChapterId }),
            }, '打开后文章纲') : null) : null)
      }
      const renderDownstreamImpact = (impactItem, index) => {
        if (!impactItem) return null
        const meta = downstreamClassMeta(impactItem.classification)
        const changeLabel = plainTextOf(impactItem.change?.label)
        const beforeQuote = plainTextOf(impactItem.change?.before?.quote)
        const afterQuote = plainTextOf(impactItem.change?.after?.quote)
        const confidence = downstreamConfidenceText(impactItem.confidence)
        const evidenceList = (Array.isArray(impactItem.evidence) ? impactItem.evidence : []).filter(item => item && typeof item === 'object')
        const mark = impactItem.mark && typeof impactItem.mark === 'object' ? impactItem.mark : null
        const markLabel = mark ? (mark.disposition === 'intentional' ? '有意安排' : '已核对') : ''
        const itemMarking = Boolean(impactMarking && impactItem.id && impactMarking.startsWith(`${impactItem.id}:`))
        const confirmedBusy = impactMarking === `${impactItem.id}:confirmed`
        const intentionalBusy = impactMarking === `${impactItem.id}:intentional`
        const knowledgeHint = downstreamKnowledgeHint(impactItem)
        const affectedTitle = plainTextOf(impactItem.chapterTitle)
        const affectedChapterId = plainTextOf(impactItem.chapterId)
        const affectedName = affectedChapterId ? chapterLabel(affectedChapterId, affectedTitle) : (affectedTitle || '')
        const rawVersionRef = plainTextOf(impactItem.chapterVersionId) || plainTextOf(impactItem.chapterVersionLabel)
        const versionLabel = rawVersionRef
          ? ((nwVersionOrdinal(rawVersionRef) || rawVersionRef === 'original') ? nwVersionDisplayName(rawVersionRef, nwFindVersionMeta(rawVersionRef, chapter, chapters, data?.chapters)) : rawVersionRef)
          : ''
        const impactLabel = plainTextOf(impactItem.label)
        const showImpactLabel = Boolean(impactLabel && impactLabel !== meta.label)
        return h('div', { key: impactItem.id || impactItem.changeId || `impact-${index}`, className: 'nw-item' },
          h('div', { className: 'nw-row' },
            h('span', { className: `nw-tag ${meta.tone}` }, meta.label),
            knowledgeHint ? h('span', { className: 'nw-tag nw-tag-accent' }, '可能符合当时认知') : null,
            showImpactLabel ? h('div', { className: 'nw-item-title', style: { minWidth: 0, wordBreak: 'break-word' } }, impactLabel) : null,
            mark ? h('span', { className: `nw-tag ${mark.disposition === 'intentional' ? 'nw-tag-accent' : ''}` }, markLabel) : null),
          knowledgeHint ? h('div', { className: 'nw-alert nw-alert-info' }, '可能符合当时认知：人物按当时所知行动，不一定与变化后的客观事实冲突；请结合并排证据核对。') : null,
          h('div', { className: 'nw-row nw-small' },
            confidence ? h('span', { className: 'nw-muted' }, `置信度：${confidence}`) : null,
            plainTextOf(impactItem.subtype) ? h('span', { className: 'nw-muted' }, `类型：${plainTextOf(impactItem.subtype)}`) : null,
            affectedName ? h('span', null, `受影响后章：${affectedName}`) : null,
            versionLabel ? h('span', { className: 'nw-muted' }, `后章版本：${versionLabel}`) : null),
          plainTextOf(impactItem.reason) ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `原因：${plainTextOf(impactItem.reason)}`) : null,
        changeLabel || beforeQuote || afterQuote ? h('div', { className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-muted nw-small' }, `变化引句${changeLabel ? `：${changeLabel}` : ''}`),
            h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 6 } },
              beforeQuote ? h('div', { className: 'nw-note', style: { padding: '3px 8px' } },
                h('div', { className: 'nw-muted nw-small' }, '改前引句'),
                h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `「${beforeQuote}」`),
                onLocate ? h('button', {
                  type: 'button', className: 'nw-btn nw-btn-small',
                  title: '打开被修改的前文章节并定位改前引句，未保存草稿会保留',
                  onClick: () => onLocate({ chapterId, quote: beforeQuote, ...(impact.fromVersionId ? { versionId: impact.fromVersionId } : {}) }),
                }, '打开前文引句') : null) : null,
              afterQuote ? h('div', { className: 'nw-note', style: { padding: '3px 8px' } },
                h('div', { className: 'nw-muted nw-small' }, '改后引句'),
                h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `「${afterQuote}」`),
                onLocate ? h('button', {
                  type: 'button', className: 'nw-btn nw-btn-small',
                  title: '打开被修改的前文章节并定位改后引句，未保存草稿会保留',
                  onClick: () => onLocate({ chapterId, quote: afterQuote, ...(impact.toVersionId ? { versionId: impact.toVersionId } : {}) }),
                }, '打开改后引句') : null) : null)) : null,
          h('div', { className: 'nw-note nw-stack-sm', style: { padding: '5px 8px' } },
            h('div', { className: 'nw-muted nw-small' }, `并排证据（${evidenceList.length} 条；已核/未核/待核按回查结果标注）`),
            evidenceList.length
              ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 6 } }, evidenceList.map(renderImpactEvidence))
              : h('div', { className: 'nw-muted nw-small' }, '没有可并排的证据；请仅按上方原因人工核对，不把它当成定论。')),
          h('div', { className: 'nw-row' },
            h('button', {
              type: 'button', className: 'nw-btn nw-btn-small',
              disabled: itemMarking || !impactItem.id || mark?.disposition === 'confirmed',
              'aria-pressed': mark?.disposition === 'confirmed',
              title: '仅记录作者已核对，不改后文正文、版本或审批',
              onClick: () => markImpact(impactItem, 'confirmed'),
            }, confirmedBusy ? '保存中…' : '标记已核对'),
            h('button', {
              type: 'button', className: 'nw-btn nw-btn-small',
              disabled: itemMarking || !impactItem.id || mark?.disposition === 'intentional',
              'aria-pressed': mark?.disposition === 'intentional',
              title: '标为作者有意安排，不改后文正文、版本或审批',
              onClick: () => markImpact(impactItem, 'intentional'),
            }, intentionalBusy ? '保存中…' : '标为有意安排'),
            mark?.markedAt ? h('span', { className: 'nw-muted nw-small' }, `标记于 ${fmtTime(mark.markedAt)}`) : null))
      }

      return h('div', { className: 'nw-stack' },
        h(CandidateComposer, {
          call, workId, chapters, chapterId, chapter, selectionInfo, editorDirty, editorBase,
          onReload, setNotice, loadVersions,
        }),
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '正文版本历史与差异'),
          h('div', { className: 'nw-muted nw-small' }, '回退会把旧稿另存为新版本并选中，不删除或覆盖旧稿。'),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-muted nw-small' }, `${chapter ? chapterLabel(chapterId, chapter?.title || '') : chapterLabel(chapterId)} · ${(chapter?.versions || []).length} 个保存版本`),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: loadVersions }, '刷新版本')),
        (chapter?.versions || []).slice().reverse().map(version => h('div', { key: version.id, className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-row-between' },
              h('span', { className: 'nw-small', title: version.source || versionKindText(version) }, `${nwVersionDisplayName(version.id, version)} · ${versionKindText(version)} · ${countLabel(version.wordCount)} · ${version.selected ? '当前选中' : (version.kind === 'candidate' || version.kind === 'composed' ? '未选中的候选稿' : '历史旧稿')}`),
              h('span', { className: 'nw-muted nw-small' }, fullTime(version.createdAt))),
            version.note ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, version.note) : null,
            h('div', { className: 'nw-row' },
              version.selected ? null : h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => restore(version.id) }, '回退到此版本（另存新版本）')))),
          versionOptions.length > 0 ? h('div', null,
            h('div', { className: 'nw-row' },
              h('div', { style: { flex: '1 1 150px' } }, field('改前（较早版本）', h('select', { className: 'nw-select', value: from, title: versionOptions.find(item => item.value === from)?.label, onChange: e => setFrom(e.target.value) }, h('option', { value: '' }, '自动取前一版'), versionOptions.map(item => h('option', { key: item.value, value: item.value, title: item.label }, item.label))))),
              h('div', { style: { flex: '1 1 150px' } }, field('改后（较新版本）', h('select', { className: 'nw-select', value: to, title: versionOptions.find(item => item.value === to)?.label, onChange: e => setTo(e.target.value) }, versionOptions.map(item => h('option', { key: item.value, value: item.value, title: item.label }, item.label)))))),
            h('div', { className: 'nw-row' }, h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !to, onClick: compare }, busy ? '比较中…' : '对照改前改后'))) : null,
        diff ? h('div', { className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-row' }, h('span', { className: 'nw-tag' }, `${diffVersionText(diff.fromVersionId || from, diff.fromLabel)} → ${diffVersionText(diff.toVersionId || to, diff.toLabel)}`), h('span', { className: 'nw-muted nw-small' }, `新增 ${diff.stats.added} 段 · 删除 ${diff.stats.removed} 段 · 未变 ${diff.stats.unchanged} 段 · ${countLabel(diff.wordCounts?.from)} → ${countLabel(diff.wordCounts?.to)}`)),
            diff.ops.slice(0, 300).map((op, index) => h('div', { key: index, style: diffLineStyle(op.type) }, `${op.type === 'delete' ? '− ' : op.type === 'insert' ? '+ ' : '  '}${op.text}`)),
            diff.ops.length > 300 ? h('div', { className: 'nw-muted nw-small' }, `仅显示前 300 段差异（共 ${diff.ops.length} 段）。`) : null,
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || impactLoading || !(diff.toVersionId || to), onClick: loadDownstreamImpact }, impactLoading ? '正在核对后文…' : '查看后文影响'),
              h('span', { className: 'nw-muted nw-small' }, '只读核对后文章节，不自动改后文。')),
            impactError ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `读取后文影响失败：${impactError}`) : null,
        impact ? h('div', { className: 'nw-section-block nw-stack-sm' },
              h('div', { className: 'nw-row-between' },
                h('div', { className: 'nw-section-title' }, `后文影响（共 ${impactTotal} 条）`),
                h('span', { className: 'nw-muted nw-small' }, `待查冲突 ${impactFactConflict} · 可能有意 ${impactPossibleIntentional} · 证据不足 ${impactInsufficient}`)),
              h('div', { className: 'nw-muted nw-small' }, '只显示有据可查的影响；标记只记录核对状态，不会改后文。'),
              plainTextOf(impact.note) ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, plainTextOf(impact.note)) : null,
              impact.fromVersionId || impact.toVersionId ? h('div', { className: 'nw-muted nw-small' }, `核对范围：${diffVersionText(impact.fromVersionId, impact.fromVersionId)} || '—'} → ${diffVersionText(impact.toVersionId, impact.toVersionId) || '—'}`) : null,
              impactItems.length === 0
                ? h('div', { className: 'nw-alert nw-alert-info' }, plainTextOf(impact.note) ? '本次没有列出需要核对的后文影响。' : '没有发现受影响的后文章节；不列出无依据或仅标点变化的清单。')
                : h('div', { className: 'nw-list' }, impactItems.map(renderDownstreamImpact))) : null,
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || rememberBusy, onClick: () => setRememberOpen(open => !open) }, rememberOpen ? '收起“记住这次亲改”' : '记住这次亲改'),
              h('span', { className: 'nw-muted nw-small' }, '记录修改理由并形成待筛选写法；不会自动改正文。')),
        rememberOpen ? h('div', { className: 'nw-section-block nw-stack-sm' },
              h('div', { className: 'nw-section-title' }, `记住这次亲改 · ${diffVersionText(diff.fromVersionId || from, diff.fromLabel)} → ${diffVersionText(diff.toVersionId || to, diff.toLabel)}`),
              h('div', { className: 'nw-muted nw-small' }, '记录作者亲改反馈并形成可复用写法；默认“待筛选”，不会自动启用。'),
              field('作者理由', h('textarea', { className: 'nw-textarea', rows: 2, value: rememberForm.comment, disabled: rememberBusy, placeholder: '例如：这段删掉了对人物动机的解释，改成动作先说话；请记住这种处理。', onChange: e => changeRememberField('comment', e.target.value) })),
              h('div', { className: 'nw-row' },
                h('div', { style: { flex: '1 1 150px' } }, field('分类', h('select', { className: 'nw-select', value: rememberForm.classification, disabled: rememberBusy, onChange: e => changeRememberField('classification', e.target.value) },
                  h('option', { value: 'unclassified' }, '未分类 / 待判断'), h('option', { value: 'preference' }, '长期偏好（口吻、节奏、写法）'), h('option', { value: 'fact-correction' }, '事实修正（设定、时间线、连续性）')))),
                h('div', { style: { flex: '1 1 120px' } }, field('维度', h('select', { className: 'nw-select', value: rememberForm.dimension, disabled: rememberBusy, onChange: e => changeRememberField('dimension', e.target.value) },
                  KB_DIMENSIONS.map(name => h('option', { key: name, value: name }, name)))))),
              rememberForm.classification === 'fact-correction' ? h('div', { className: 'nw-alert nw-alert-warn' }, '事实修正只作为本书专属的连续性/设定修正，不泛化为跨书通用写法；范围已限制为“本书专属”。') : null,
              h('div', { className: 'nw-row' },
                h('div', { style: { flex: '1 1 120px' } }, field('范围', h('select', { className: 'nw-select', value: rememberForm.scope, disabled: rememberBusy || rememberForm.classification === 'fact-correction', onChange: e => changeRememberField('scope', e.target.value) },
                  h('option', { value: 'work' }, '本书专属'), h('option', { value: 'general' }, '跨书通用（保留来源）')))),
                h('div', { style: { flex: '1 1 120px' } }, field('状态', h('select', { className: 'nw-select', value: rememberForm.status, disabled: rememberBusy, onChange: e => changeRememberField('status', e.target.value) },
                  h('option', { value: 'candidate' }, '待筛选（默认，不参与写作）'), h('option', { value: 'active' }, '启用（按场景参考）'))))),
              field('写法名称（可空）', h('input', { className: 'nw-input', value: rememberForm.name, disabled: rememberBusy, maxLength: 120, placeholder: '例如：删解释，用动作承接', onChange: e => changeRememberField('name', e.target.value) })),
              field('可复用做法（可空；建议改写成可复用做法）', h('textarea', { className: 'nw-textarea', rows: 2, value: rememberForm.practice, disabled: rememberBusy, onChange: e => changeRememberField('practice', e.target.value) })),
              h('div', { className: 'nw-row' },
                h('div', { style: { flex: '1 1 160px' } }, field('适用场景（可空）', h('input', { className: 'nw-input', value: rememberForm.whenToUse, disabled: rememberBusy, placeholder: '例如：人物情绪转折时的对白/动作段', onChange: e => changeRememberField('whenToUse', e.target.value) }))),
                h('div', { style: { flex: '1 1 130px' } }, field('题材范围（可空）', h('input', { className: 'nw-input', value: rememberForm.genres, disabled: rememberBusy, placeholder: '例如：悬疑、都市（逗号或顿号分隔）', onChange: e => changeRememberField('genres', e.target.value) })))),
              field('例外 / 反例（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: rememberForm.exceptions, disabled: rememberBusy, placeholder: '例如：需要交代关键设定时不要省略；正式说明场景不适用。', onChange: e => changeRememberField('exceptions', e.target.value) })),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: rememberBusy || busy, onClick: submitRemember }, rememberBusy ? '正在记录并整理…' : '记录亲改并形成写法'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: rememberBusy, onClick: closeRemember }, '取消'))) : null) : null,
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: doBackup }, '立即备份这部作品'),
            h('span', { className: 'nw-muted nw-small' }, backups.length ? `已有 ${backups.length} 个备份，最近：${fmtTime(backups[0].at)}（${backups[0].files} 文件）` : '尚无备份')),
          h('div', { className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-section-title' }, '完整备份与恢复副本（独立于普通备份和 Git 快照）'),
            h('div', { className: 'nw-muted nw-small' }, '完整备份包含原书、历史版本、设定/章纲/记忆/反馈/审阅批注/学徒成果/素材与关联经验；不含凭据、运行中的任务、普通备份和 Git 快照。恢复只另存为新副本，不覆盖原作品。'),
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: fullBackupBusy || busy, onClick: doFullBackup }, fullBackupBusy ? '正在完整备份…' : '完整备份这部作品'),
              h('span', { className: 'nw-muted nw-small' }, fullBackups.length ? `已有 ${fullBackups.length} 个完整备份，最近：${fmtTime(fullBackups[0].createdAt || fullBackups[0].at)}（${fullBackups[0].fileCount ?? fullBackups[0].files ?? 0} 文件）` : '尚无完整备份')),
            fullBackups.length ? h('div', { className: 'nw-list' }, fullBackups.slice(0, 8).map(backup => h('div', { key: backup.backupId, className: 'nw-row-between', style: { padding: '4px 0', borderBottom: '1px solid var(--nw-line)', gap: 6 } },
              h('div', { style: { minWidth: 0 } },
                h('div', { className: 'nw-small' }, `${backup.title || '未命名'} · ${fmtTime(backup.createdAt || backup.at)}`),
                h('div', { className: 'nw-muted nw-small' }, `${backup.backupId}${backup.note ? ` · ${backup.note}` : ''}${backup.chapters || backup.counts?.chapters ? ` · ${backup.chapters || backup.counts.chapters} 章` : ''}${backup.versions || backup.counts?.versions ? ` · ${backup.versions || backup.counts.versions} 个版本` : ''}`)),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: restoreBusy, onClick: () => openRestorePreview(backup) }, restoreBackupId === backup.backupId ? '重新预览' : '恢复预览')))) : null,
        restoreBackupId ? h('div', { className: 'nw-section-block nw-stack-sm' },
              h('div', { className: 'nw-section-title' }, '恢复预览（只读，尚未写入任何文件）'),
              restoreError ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, restoreError) : null,
              restoreBusy && !restorePreview ? h('div', { className: 'nw-muted nw-small' }, '正在读取恢复预览…') : null,
              restorePreview ? h(React.Fragment, null,
                h('div', { className: 'nw-small' }, `来源：《${restorePreview.sourceTitle || restorePreview.sourceWorkId || ''}》 → 副本标题：《${restorePreview.targetTitle || ''}》`),
                restorePreview.titleConflict?.sameTitle?.length ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, `已有同名作品：${restorePreview.titleConflict.sameTitle.map(item => `《${item.title}》`).join('、')}；将另存为不同标题，不覆盖任何作品。`) : null,
                h('div', { className: 'nw-muted nw-small' }, `将恢复 ${restorePreview.chapters?.length || 0} 章${restorePreview.counts?.versions ? `、${restorePreview.counts.versions} 个历史版本` : ''}；原书、设定、章纲、记忆、反馈、批注、练习与素材随副本复制，内部章节/版本 ID 保持不变。`),
                restorePreview.transient?.sanitized?.length || restorePreview.transient?.excluded?.length ? h('div', { className: 'nw-muted nw-small' }, `运行态处理：不备份/不恢复 ${(restorePreview.transient?.excluded || []).length} 类临时目录；${(restorePreview.transient?.sanitized || []).length} 处运行中状态改为中断/暂停，不会自动继续。`) : null,
                restorePreview.references && (restorePreview.references.missing?.length || restorePreview.references.keptExternal?.length) ? h('div', { className: 'nw-muted nw-small' }, `引用核对：内部映射 ${restorePreview.references.remapped?.length || 0} 处，保留外部指向 ${restorePreview.references.keptExternal?.length || 0} 处，缺失 ${restorePreview.references.missing?.length || 0} 处（不按同名错接）。`) : null,
                h('div', { className: 'nw-small' }, `共享经验（${restorePreview.knowledge?.items?.length || 0} 条相关）：${Object.entries(restorePreview.knowledge?.summary || {}).filter(([, value]) => Number.isFinite(Number(value))).map(([key, value]) => `${key} ${value}`).join(' · ') || '—'}`),
                (restorePreview.knowledge?.items || []).slice(0, 12).map(item => h('div', { key: item.sourceId, className: 'nw-muted nw-small', style: { wordBreak: 'break-word' } },
                  `· ${item.name || item.sourceId}［${item.scope === 'work' ? '本书专属' : '跨书通用'} · ${item.status || '未知状态'} → ${item.action === 'copy' ? '复制为新条目' : item.action === 'reuse' ? '复用已有条目' : item.action === 'skip' ? '不恢复（标缺失）' : item.action?.startsWith?.('external') ? '保留外部指向' : item.action === 'missing' ? '缺失' : item.action || '待处理'}］`)),
                (restorePreview.knowledge?.items || []).length > 12 ? h('div', { className: 'nw-muted nw-small' }, `其余 ${(restorePreview.knowledge?.items || []).length - 12} 条未在预览中展开。`) : null,
                (restorePreview.warnings || []).length ? h('div', { className: 'nw-alert nw-alert-info', role: 'status' }, (restorePreview.warnings || []).join('；')) : null,
                h('div', { className: 'nw-row' },
                  h('div', { style: { flex: '1 1 200px' } },
                    field('共享经验的合并方式', h('select', { className: 'nw-select', value: restoreShared, disabled: restoreBusy, onChange: e => changeRestoreShared(e.target.value) },
                      h('option', { value: 'copy' }, '复制为新条目（推荐；停用/待筛选状态原样保留）'),
                      h('option', { value: 'reuse' }, '复用全局库已有通用条目（本书专属仍复制）'),
                      h('option', { value: 'skip' }, '不恢复经验条目（副本内引用标缺失）'))))),
                h('div', { className: 'nw-row' },
                  h('div', { style: { flex: '1 1 200px' } },
                    field('副本标题（可空，默认沿用预览标题）', h('input', { className: 'nw-input', value: restoreTitle, maxLength: 120, disabled: restoreBusy, placeholder: restorePreview.targetTitle || '', onChange: e => setRestoreTitle(e.target.value) })))),
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: restoreBusy, onClick: () => refreshRestorePreview(restoreBackupId, restoreShared, restoreTitle) }, restoreBusy ? '读取中…' : '按当前标题/方式刷新预览'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: restoreBusy, onClick: confirmRestore }, restoreBusy ? '正在另存副本…' : '确认另存为副本（不改原作品）'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: restoreBusy, onClick: () => { setRestoreBackupId(''); setRestorePreview(null); setRestoreError('') } }, '关闭预览')),
              h('div', { className: 'nw-muted nw-small' }, '恢复完成后请到书架刷新查看；不会自动启用停用经验或启动任务。')) : null) : null,
          h('div', { className: 'nw-row' },
            field('导出范围', h('select', { className: 'nw-select', value: exportScope, disabled: busy, onChange: e => setExportScope(e.target.value) },
              h('option', { value: 'selected' }, '当前选中稿'), h('option', { value: 'original' }, '只读原文')))),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => exportWork('txt') }, '导出 TXT'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => exportWork('md') }, '导出 Markdown'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => exportWork('docx') }, '导出 DOCX'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => exportWork('epub') }, '导出 EPUB')),
          h('div', { className: 'nw-muted nw-small' }, '阅读稿会同时尝试触发浏览器下载；DOCX/EPUB 会损失原字体、图片、脚注等样式，且不是完整备份。'))),
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '可选的本书 Git 快照（独立本地仓库）'),
            h('span', { className: 'nw-tag' }, snap?.enabled ? '已启用' : '未启用')),
          h('div', { className: 'nw-muted nw-small' }, '启用后使用本机 Git 为本书保存独立快照（元数据、设定/章纲、正式前情、有效写法、反馈与当前选中正文）；不跟踪导入原书全文、旧版本、模型配置或日志，不创建远端。普通写作不依赖 Git。'),
          h('div', { className: 'nw-muted nw-small' }, snap ? `Git：${snap.git?.available ? snap.git.version : `不可用（${snap.git?.error || '未找到 git'}）`} · 提交 ${snap.commitCount || 0} 次${snap.lastLog ? ` · 最近 ${snap.lastLog.shortHash} ${fmtTime(snap.lastLog.date)}` : ''}` : '正在读取快照状态…'),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn', disabled: busy || !snap?.git?.available, onClick: () => toggleSnapshots(!snap?.enabled) }, snap?.enabled ? '关闭作品快照' : '启用作品快照'),
            snap?.enabled ? h('input', { className: 'nw-input', style: { flex: '1 1 160px' }, value: snapMessage, onChange: e => setSnapMessage(e.target.value), placeholder: '快照说明（可空）', maxLength: 300 }) : null,
            snap?.enabled ? h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: saveSnapshot }, busy ? '保存中…' : '保存一次快照') : null),
          log.length > 0 ? h('div', null,
            h('div', { className: 'nw-row' },
              h('span', { className: 'nw-section-title' }, `快照历史（${log.length}）`),
              log.length >= 2 ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: compareSnapshots }, '对比最近两次') : null),
            log.map(entry => h('div', { key: entry.hash, className: 'nw-row-between', style: { padding: '3px 0', borderBottom: '1px solid var(--nw-line)' } },
              h('div', { style: { minWidth: 0 } },
                h('div', { className: 'nw-small' }, `${entry.shortHash} · ${entry.subject}`),
                h('div', { className: 'nw-muted nw-small' }, fmtTime(entry.date))),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => restoreSnapshot(entry) }, '恢复为新草稿'))),
        snapDiff ? h('div', { className: 'nw-section-block nw-stack-sm' },
              h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, snapDiff.stat || snapDiff.note || ''),
              h('pre', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 260, overflow: 'auto', margin: 0 } }, snapDiff.patch || '')) : null) : null)
      )
    }
