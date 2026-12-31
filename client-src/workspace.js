        function useRefState(initial) {
          const [state, setState] = useState(initial)
          const ref = useRef(state)
          const update = value => {
            const next = typeof value === 'function' ? value(ref.current) : value
            ref.current = next
            setState(next)
          }
          return [state, update, ref]
        }

        function Workspace({ sessionId, t: slotT, surface = 'sidebar' }) {
          const tt = typeof slotT === 'function' ? slotT : t
          const isMain = surface === 'main'
          const initialPrefs = useMemo(() => readUiPrefs(), [])
          const [prefs, setPrefs] = useState(initialPrefs)
          const [infoCollapsed, setInfoCollapsed, infoCollapsedRef] = useRefState(() => initialPrefs.infoCollapsed === true)
          const [leftCollapsed, setLeftCollapsed, leftCollapsedRef] = useRefState(() => initialPrefs.leftCollapsed === true)
          const [leftWidth, setLeftWidth] = useState(() => clampNumber(initialPrefs.leftWidth, 160, 420, 220))
          const [rightWidth, setRightWidth] = useState(() => clampNumber(initialPrefs.rightWidth, 260, 560, 320))
          const [activeTool, setActiveTool, activeToolRef] = useRefState(() => (DOCK_DETAIL_KEYS.includes(initialPrefs.writerTool) ? initialPrefs.writerTool : 'characters'))
          const [focusMode, setFocusMode, focusModeRef] = useRefState(() => initialPrefs.focusMode === true)
          const [immersive, setImmersive, immersiveRef] = useRefState(false)
          const [chapterAddOpen, setChapterAddOpen] = useState(false)
          const [addKind, setAddKind] = useState(null)
          const goalInputRef = useRef(null)
          const [goalFocusRequested, setGoalFocusRequested] = useState(false)
          const referencePositionRef = useRef(null)
          const railUiRef = useRef({})
          const focusNewChapterRef = useRef(false)
          const [reader, setReader] = useState(() => normalizeReader(initialPrefs.reader))
          const [hostDark, setHostDark] = useState(() => Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches))
          const [containerWidth, setContainerWidth] = useState(1300)
          const [railDrawer, setRailDrawer] = useState(null)
          const rootRef = useRef(null)
          const themeProbeRef = useRef(null)
          const [hiddenTabs, setHiddenTabs] = useState(() => Array.isArray(initialPrefs.hiddenTabs) ? initialPrefs.hiddenTabs : [])
          const [shortcut, setShortcut] = useState(() => normalizeShortcut(initialPrefs.shortcut))
          const [searchOpen, setSearchOpen] = useState(false)
          const [searchQuery, setSearchQuery] = useState('')
          const [searchCursor, setSearchCursor] = useState(0)
          const [searchSettingsOpen, setSearchSettingsOpen] = useState(false)
          const [recordingShortcut, setRecordingShortcut] = useState(false)
          const [shortcutError, setShortcutError] = useState('')
          const [writerSheet, setWriterSheet] = useState(null)
          const [formatPreviewBase, setFormatPreviewBase] = useState(null)
          const [formatTab, setFormatTab] = useState('after')
          const [formatStaleNotice, setFormatStaleNotice] = useState('')
          const formatShownRef = useRef(null)
          const [treeQuery, setTreeQuery] = useState('')
          const [treeSearch, setTreeSearch] = useState({ query: '', loading: false, error: '', matches: [] })
          const [selectedVolumeId, setSelectedVolumeId] = useState(null)
          const [collapsedVolumes, setCollapsedVolumes] = useState(() => (initialPrefs.collapsedVolumes && typeof initialPrefs.collapsedVolumes === 'object' && !Array.isArray(initialPrefs.collapsedVolumes) ? initialPrefs.collapsedVolumes : {}))
          const [renaming, setRenaming] = useState(null)
          const [outlinePicker, setOutlinePicker] = useState(null)
          const [chapterMenu, setChapterMenu] = useState(null)
          const [insertTarget, setInsertTarget] = useState(null)
          const [volumeDelete, setVolumeDelete] = useState(null)
          const [trashOpen, setTrashOpen] = useState(false)
          const [dragTarget, setDragTarget] = useState(null)
          const dragInfoRef = useRef(null)
          const [draggingItem, setDraggingItem] = useState(null)
          const [contextMenu, setContextMenu] = useState(null)
          const [confirmDialog, setConfirmDialog] = useState(null)
          const [shelfMenu, setShelfMenu] = useState(null)
          const [railAddOpen, setRailAddOpen] = useState(false)
          const dragHoverTimerRef = useRef(null)
          const [outlineData, setOutlineData] = useState({ workId: '', loading: false, error: '', volumes: [] })
          const [planFocus, setPlanFocus] = useState(null)
          const [highlightOutlineId, setHighlightOutlineId] = useState('')
          const [outlineLocateRequest, setOutlineLocateRequest] = useState(null)
          const [versionConflict, setVersionConflict] = useState(null)
          const [batchInfo, setBatchInfo] = useState(null)
          const [aiKind, setAiKind] = useState('chapter')
          const [batchCount, setBatchCount] = useState(1)
          const [works, setWorks] = useState([])
          const [compat, setCompat] = useState(null)
          const [bundle, setBundle] = useState(null)
          const [selectedChapterId, setSelectedChapterId] = useState('')
          const [editor, setEditor] = useState({ chapterId: '', source: 'empty', versionId: null, text: '', baseline: '' })
          const [editorLoadState, setEditorLoadState] = useState({ chapterId: '', status: 'idle', error: '', verified: false, foreground: false, seq: 0 })
          const [goalDraft, setGoalDraft] = useState('')
          const [view, setViewState] = useState('works')
          const [homeQuery, setHomeQuery] = useState('')
          const [homeGroup, setHomeGroup] = useState('all')
          const [homeSort, setHomeSort] = useState(() => ['recent', 'title', 'words', 'created'].includes(initialPrefs.shelfSort) ? initialPrefs.shelfSort : 'recent')
          const [homeView, setHomeView] = useState(() => initialPrefs.shelfView === 'list' ? 'list' : 'grid')
          const [modal, setModal] = useState(null)
          const [learningTarget, setLearningTarget] = useState(null)
          const [shelfRevision, setShelfRevision] = useState(0)
          const [importPurpose, setImportPurpose] = useState('both')
          const [importSeed, setImportSeed] = useState(null)
          const [importSeq, setImportSeq] = useState(0)
          const [homeDragging, setHomeDragging] = useState(false)
          const [loading, setLoading] = useState(true)
          const [busy, setBusy] = useState(false)
          const [notice, setNotice] = useState(null)
          const [job, setJob] = useState(null)
          const [genMode, setGenMode] = useState('chapter')
          const [genTarget, setGenTarget] = useState(1500)
          const [genInstruction, setGenInstruction] = useState('')
          const [writerModelOverride, setWriterModelOverride] = useState('')
          const [workTab, setWorkTab, workTabRef] = useRefState('write')
          const [historyState, setHistoryState] = useState({ index: -1, length: 0 })
          const [navPending, setNavPending] = useState(false)
          const [railRestoreEpoch, setRailRestoreEpoch] = useState(0)
          const focusActive = isMain && view === 'work' && workTab === 'write' && !modal && focusMode
          const temporaryLeft = railDrawer === 'left' || chapterAddOpen
          const writingTab = workTab === 'write'
          const layout = workbenchLayout(containerWidth, reader, leftWidth, rightWidth, leftCollapsed || focusActive, infoCollapsed || focusActive || !writingTab)
          const leftHidden = focusActive ? (immersive || !temporaryLeft) : (leftCollapsed && !temporaryLeft)
          const leftVisible = !leftHidden && (!layout.leftDrawer || temporaryLeft)
          const leftAsDrawer = leftVisible && (layout.leftDrawer || focusActive)
          const dockOverlayOpen = !immersive && railDrawer === 'right' && (focusActive || layout.dockOverlay)
          const detailInlineOpen = writingTab && !focusActive && !immersive && layout.detailOn
          const detailVisible = detailInlineOpen || dockOverlayOpen
          const infoVisible = detailVisible
          const [selectionMenu, setSelectionMenu] = useState(null)
          const [selectionRewrite, setSelectionRewrite] = useState(null)
          const [selectionRewriteModelOverride, setSelectionRewriteModelOverride] = useState('')
          const [apprenticeReceipt, setApprenticeReceipt] = useState(null)
          const [replaceForm, setReplaceForm] = useState({ query: '', replacement: '', scope: 'chapter', caseSensitive: true })
          const [replacePreview, setReplacePreview] = useState(null)
          const [replaceBusy, setReplaceBusy] = useState(false)
          const [replaceError, setReplaceError] = useState('')
          const [findBar, setFindBar] = useState({ open: false, query: '', replacement: '', caseSensitive: false, index: 0, replaceOpen: false })
          const findInputRef = useRef(null)
          const findButtonRef = useRef(null)
          const findReplacementRef = useRef(null)
          const findComposingRef = useRef(false)
          const [nameForm, setNameForm] = useState({ surname: '', style: '中性', seed: '', candidates: [], chosen: '', chapterId: '' })
          const [split, setSplit] = useState({ open: false, chapterId: '', versionKey: 'selected', query: '' })
          const [splitData, setSplitData] = useState({ key: '', loading: false, error: '', text: '', source: '', versionId: null, version: null, chapter: null })
          const [splitMatchIndex, setSplitMatchIndex] = useState(0)
          const [splitRefreshTick, setSplitRefreshTick] = useState(0)
          const [historyTick, setHistoryTick] = useState(0)
          const [notePrefill, setNotePrefill] = useState(null)
          const [notesRevision, setNotesRevision] = useState(0)
          const [taskRefState, setTaskRefState] = useState({ workId: '', items: [] })
          const [lookupState, setLookupState] = useState(null)
          const [handoffFallback, setHandoffFallback] = useState(null)
          const handoffBusyRef = useRef(false)
          const selectedChapterRef = useRef('')
          const terminalSyncRef = useRef(new Set())
          const terminalRetryRef = useRef({ token: '', count: 0, timer: null })
          const externalSyncRef = useRef({ inFlight: false, queued: false, queuedReason: '', timer: null })
          const batchSyncRef = useRef({ workId: '', sig: '' })
          const dragDepthRef = useRef(0)
          const bundleRef = useRef(null)
          const editorRef = useRef(editor)
          const editorLoadRef = useRef(editorLoadState)
          const editorLoadSeqRef = useRef(0)
          const screenRef = useRef(view)
          const prefsRef = useRef(initialPrefs)
          const draftsRef = useRef(new Map())
          const viewRef = useRef(new Map())
          const chapterRowsCacheRef = useRef({ workId: '', rows: new Map() })
          const chapterRailCacheRef = useRef({
            structure: { workId: '', chaptersRef: null, volumesRef: null, trashRef: null, version: 0 },
            totals: null, uiDeps: null, uiEpoch: 0, rows: new Map(),
          })
          const chapterRailRef = useRef(null)
          const railLocatePending = useRef(false)
          const [railLocateRequest, requestRailLocate] = useState(0)
          const locateCurrentChapter = () => {
            setTreeQuery('')
            requestRailLocate(value => value + 1)
          }
          const chapterRailScrollRef = useRef({ workId: '', top: 0 })
          const chapterRailVisibleRef = useRef(false)
          const externalAckRef = useRef(new Map())
          const editableApiRef = useRef(null)
          const editHistoryRef = useRef({ key: '', past: [], future: [], lastAt: 0, kind: '' })
          const pendingProgrammaticRef = useRef(null)
          const splitSeqRef = useRef(0)
          const splitScrollRef = useRef(null)
          const splitCurrentMarkRef = useRef(null)
          const editorScrollRef = useRef(null)
          const workbenchRef = useRef(null)
          const pendingRestoreRef = useRef(null)
          const scrollTimerRef = useRef(null)
          const dockScrollTimerRef = useRef(null)
          const dockScrollMapRef = useRef(initialPrefs.dockScroll && typeof initialPrefs.dockScroll === 'object' ? { ...initialPrefs.dockScroll } : {})
          const searchInputRef = useRef(null)
          const searchListRef = useRef(null)
          const searchQueryRef = useRef('')
          const writerShellRef = useRef(null)
          const lookupSeqRef = useRef(0)
          const pendingQuoteRef = useRef(null)
          const scratchTimerRef = useRef(null)
          const taskRefStateRef = useRef({ workId: '', items: [] })
          const taskReferenceIdRef = useRef(0)
          const [initialScratch] = useState(() => isMain ? readEditorScratch() : null)
          const scratchRestoreRef = useRef(initialScratch)
          const editorRequestSeqRef = useRef(0)
          const editorPassiveSeqRef = useRef(0)
          const editorActiveRequestRef = useRef(0)
          const navEntriesRef = useRef([])
          const navIndexRef = useRef(-1)
          const navSeqRef = useRef(0)
          const navBusyRef = useRef(false)
          const historyReplayRef = useRef(0)
          const mouseSideRef = useRef({ type: '', button: 0, at: 0 })
          const composingRef = useRef(false)
          const historyEventRef = useRef(null)
          const busyRef = useRef(false)
          searchQueryRef.current = searchQuery
          busyRef.current = busy
          const railStructureOf = targetBundle => buildChapterRailStructure(
            targetBundle?.chapters, targetBundle?.volumes, targetBundle?.trash,
            targetBundle?.work?.id || '', chapterRailCacheRef.current.structure,
          )
          const setView = (next, options = {}) => {
            const value = typeof next === 'function' ? next(screenRef.current) : next
            if (value !== screenRef.current) {
              screenRef.current = value
              if (!options.keepEditorRequest) {
                editorRequestSeqRef.current += 1
                editorPassiveSeqRef.current += 1
                editorActiveRequestRef.current = 0
              }
            }
            setViewState(value)
          }
          const focusChapter = chapterId => {
            const cid = chapterId || ''
            selectedChapterRef.current = cid
            setSelectedChapterId(cid)
          }
          const beginEditorRequest = () => {
            const token = { kind: 'active', seq: ++editorRequestSeqRef.current }
            editorPassiveSeqRef.current += 1
            editorActiveRequestRef.current = token.seq
            return token
          }
          const finishEditorRequest = token => {
            if (token && token.kind === 'active' && token.seq === editorRequestSeqRef.current
              && editorActiveRequestRef.current === token.seq) {
              editorActiveRequestRef.current = 0
            }
          }
          const captureEditorBarrier = () => {
            if (editorActiveRequestRef.current) return null
            return { kind: 'passive', seq: editorRequestSeqRef.current, passiveId: ++editorPassiveSeqRef.current }
          }
          const isEditorGuardCurrent = guard => {
            if (!guard) return false
            if (guard.kind === 'active') return guard.seq === editorRequestSeqRef.current
            return editorActiveRequestRef.current === 0
              && guard.seq === editorRequestSeqRef.current
              && guard.passiveId === editorPassiveSeqRef.current
          }
          const editorContextCurrent = (workId, chapterId) => (
            screenRef.current === 'work'
            && (!workId || bundleRef.current?.work?.id === workId)
            && (!chapterId || selectedChapterRef.current === chapterId)
          )
          const captureEditorState = () => {
            const ed = editorRef.current || {}
            return {
              chapterId: ed.chapterId || '',
              source: ed.source || 'empty',
              versionId: ed.versionId || null,
              baseKey: editorBaseKey(ed),
              text: typeof ed.text === 'string' ? ed.text : '',
              baseline: typeof ed.baseline === 'string' ? ed.baseline : '',
              dirty: Boolean(ed.chapterId && ed.text !== ed.baseline),
            }
          }
          const writerKnowledge = useKnowledgeLibrary(call, bundle?.work?.id || '')
          const writerKnowledgeScopes = useKnowledgeSelectionScopes()
          const writerContextPreview = useContextPreview(call)
          const taskRefWorkId = bundle?.work?.id || ''
          const taskReferences = taskRefState.workId === taskRefWorkId ? taskRefState.items : []
          const commitTaskReferences = (workId, items) => {
            const next = { workId: workId || '', items: normalizeTaskReferences(items, { workId: workId || '' }) }
            taskRefStateRef.current = next
            setTaskRefState(next)
            return next.items
          }
          const taskRefsForWork = workId => {
            const current = taskRefStateRef.current
            return current.workId === workId ? current.items : []
          }
          const refreshWriterPreviewForReferences = (workId, references) => {
            const base = writerContextPreview.previewState?.payload
            if (!base || base.workId !== workId) return
            writerContextPreview.preview({ ...base, references }).catch(error => {
              try { showError(error, '刷新本次引用预览', '引用已更新，正文与旧稿没有改动', '可稍后点“刷新预览”重试') } catch {}
            })
          }
          const addTaskReference = raw => {
            const workId = bundleRef.current?.work?.id || ''
            if (!workId) return { added: false, reason: 'no-work' }
            const isNote = raw && typeof raw === 'object' && (raw.kind === 'note' || raw.noteId)
            const id = isNote || (raw && raw.id) ? undefined : `local-ref-${Date.now().toString(36)}-${++taskReferenceIdRef.current}`
            const reference = normalizeTaskReference(raw, { workId, id })
            if (!reference) return { added: false, reason: 'invalid' }
            const current = taskRefsForWork(workId)
            if (current.some(item => taskReferenceKey(item) === taskReferenceKey(reference))) {
              return { added: false, reason: 'duplicate', reference }
            }
            const next = commitTaskReferences(workId, [...current, reference])
            refreshWriterPreviewForReferences(workId, next)
            return { added: true, reference }
          }
          const removeTaskReference = rawTarget => {
            const workId = bundleRef.current?.work?.id || ''
            if (!workId || !rawTarget) return false
            const current = taskRefsForWork(workId)
            const target = normalizeTaskReference(rawTarget, { workId }) || rawTarget
            let next = current.filter(item => taskReferenceKey(item) !== taskReferenceKey(target))
            if (next.length === current.length) {
              const wantsNote = target.kind === 'note' || Boolean(rawTarget.noteId)
              const rawText = String(rawTarget.text ?? rawTarget.preview ?? rawTarget.previewText ?? '').trim()
              next = current.filter(item => {
                if (item.kind === 'note') {
                  if (!wantsNote) return true
                  const rawId = String(rawTarget.id || '')
                  return !(item.noteId === target.noteId || item.noteId === rawId || item.noteId === rawTarget.noteId
                    || rawId === `${item.workId}:${item.noteId}`
                    || rawId.endsWith(`:${item.workId}:${item.noteId}`))
                }
                if (wantsNote) return true
                const sameId = Boolean(rawTarget.id) && item.id === rawTarget.id
                const sameText = Boolean(rawText) && item.text === rawText
                const sameTitle = !rawText && Boolean(rawTarget.title) && item.title === rawTarget.title
                return !(sameId || sameText || sameTitle)
              })
            }
            if (next.length === current.length) return false
            commitTaskReferences(workId, next)
            refreshWriterPreviewForReferences(workId, next)
            return true
          }
          const clearTaskReferences = workIdArg => {
            const workId = workIdArg || bundleRef.current?.work?.id || ''
            const current = taskRefStateRef.current
            if (!workId || current.workId !== workId) return
            const hadItems = current.items.length > 0
            commitTaskReferences(workId, [])
            if (hadItems) refreshWriterPreviewForReferences(workId, [])
          }
          const handleNotesChanged = () => {
            setNotesRevision(value => value + 1)
            const workId = bundleRef.current?.work?.id || ''
            if (!workId) return
            const refs = taskRefsForWork(workId)
            if (refs.some(ref => ref.kind === 'note')) refreshWriterPreviewForReferences(workId, refs)
          }
          useEffect(() => {
            const current = taskRefStateRef.current
            if (current.workId && current.workId !== taskRefWorkId) commitTaskReferences(taskRefWorkId, [])
          }, [taskRefWorkId])

          // Measure the actual plugin slot, not the whole desktop window.
          // This also responds when the DSH sidebar/other panels resize.
          useEffect(() => {
            const root = rootRef.current
            if (!root) return undefined
            const measure = () => {
              const width = root.clientWidth
              if (width > 0) setContainerWidth(width)
            }
            measure()
            const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
            observer?.observe(root)
            window.addEventListener('resize', measure)
            return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
          }, [])
          useEffect(() => {
            const media = window.matchMedia?.('(prefers-color-scheme: dark)')
            const update = () => setHostDark(hostIsDark(themeProbeRef.current, Boolean(media?.matches)))
            update()
            const observer = typeof MutationObserver === 'function' ? new MutationObserver(update) : null
            // DSH changes inherited theme tokens on the shell/ancestors; the
            // observer never observes editor content or plugin state.
            for (let node = rootRef.current?.parentElement; node; node = node.parentElement) {
              observer?.observe(node, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode', 'data-color-scheme'] })
            }
            if (observer && document.head) observer.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true })
            if (media?.addEventListener) media.addEventListener('change', update)
            else media?.addListener?.(update)
            return () => { observer?.disconnect(); if (media?.removeEventListener) media.removeEventListener('change', update); else media?.removeListener?.(update) }
          }, [])
          useEffect(() => {
            const sync = event => {
              if (event.type === 'storage' && event.key !== UI_PREFS_KEY) return
              setReader(normalizeReader(readUiPrefs().reader))
            }
            window.addEventListener('novel-workshop:appearance', sync)
            window.addEventListener('storage', sync)
            return () => { window.removeEventListener('novel-workshop:appearance', sync); window.removeEventListener('storage', sync) }
          }, [])
          useEffect(() => { if (modal || view !== 'work') { setRailDrawer(null); setChapterAddOpen(false) } }, [view, modal])


          // V0.6-07: keep the current editor scratch (unsaved text, selection,
          // position) in sessionStorage so switching to the native conversation
          // and back restores the same state on remount.
          const persistEditorScratch = () => {
            if (!isMain) return
            const workId = bundleRef.current?.work?.id
            if (!workId) return
            const ed = editorRef.current
            writeEditorScratch({
              workId,
              chapterId: ed.chapterId || selectedChapterRef.current || '',
              editor: { chapterId: ed.chapterId, source: ed.source, versionId: ed.versionId || null, text: ed.text, baseline: ed.baseline },
              drafts: Array.from(draftsRef.current.entries())
                .filter(([, draft]) => !draft.workId || draft.workId === workId)
                .map(([key, draft]) => ({ key, ...draft })),
              views: Array.from(viewRef.current.entries())
                .filter(([key]) => key.startsWith(`${workId}::`))
                .map(([key, view]) => ({ key, ...view })),
              workTab: workTabRef.current || 'write',
              savedAt: Date.now(),
            })
          }
          const scheduleEditorScratch = () => {
            if (!isMain) return
            if (scratchTimerRef.current) clearTimeout(scratchTimerRef.current)
            scratchTimerRef.current = setTimeout(() => { scratchTimerRef.current = null; persistEditorScratch() }, 250)
          }
          const hydrateScratchMaps = scratch => {
            if (!scratch || !scratch.workId) return
            for (const item of Array.isArray(scratch.drafts) ? scratch.drafts : []) {
              if (item && item.key) draftsRef.current.set(item.key, { ...item })
            }
            for (const item of Array.isArray(scratch.views) ? scratch.views : []) {
              if (item && item.key) viewRef.current.set(item.key, { ...item })
            }
            const ed = scratch.editor
            if (ed && ed.chapterId && typeof ed.text === 'string' && ed.text !== ed.baseline) {
              const baseKey = editorBaseKey(ed)
              const key = draftKeyOf(scratch.workId, ed.chapterId, baseKey)
              if (!draftsRef.current.has(key)) {
                const savedView = viewRef.current.get(editorViewKey(scratch.workId, ed.chapterId)) || {}
                draftsRef.current.set(key, {
                  workId: scratch.workId, chapterId: ed.chapterId, baseKey, text: ed.text, baseline: ed.baseline,
                  selection: savedView.selection || null, scrollRatio: typeof savedView.scrollRatio === 'number' ? savedView.scrollRatio : 0,
                  updatedAt: Date.now(),
                })
              }
            }
          }

          const selectedChapter = useMemo(
            () => (bundle?.chapters || []).find(chapter => chapter.id === selectedChapterId) || null,
            [bundle, selectedChapterId],
          )
          const dirty = editor.text !== editor.baseline
          const focusSession = useRef(null)
          useEffect(() => {
            if (!bundle?.work?.id || !editor.chapterId || editor.chapterId !== selectedChapterId) return
            const session = focusSession.current ||= { id: Date.now() + '-' + Math.random(), seq: 0 }
            const report = closed => call('reportFocus', {
              session: session.id, seq: ++session.seq, closed, workId: bundle.work.id,
              chapterId: editor.chapterId, versionKey: editor.versionId ? 'version:' + editor.versionId : editor.source, dirty,
            }).catch(() => {})
            report(false)
            const timer = setInterval(() => report(false), 10000)
            return () => { clearInterval(timer); report(true) }
          }, [bundle?.work?.id, selectedChapterId, editor.chapterId, editor.versionId, editor.source, dirty])
          const editorSavedBase = editor.chapterId
            ? { chapterId: editor.chapterId, versionId: editor.source === 'original' ? 'original' : (editor.versionId || undefined) }
            : null
          const jobRunning = Boolean(job && !isTerminalJob(job))
          const searchResults = useMemo(
            () => searchEverything(searchQuery, works, bundle, hiddenTabs),
            [searchQuery, works, bundle, hiddenTabs],
          )

          useEffect(() => { selectedChapterRef.current = selectedChapterId }, [selectedChapterId])
          useEffect(() => {
            if (!bundle) { setSelectedVolumeId(null); return }
            const chapter = (bundle.chapters || []).find(item => item.id === selectedChapterId)
            if (chapter) setSelectedVolumeId(chapter.volumeId || chapter.volume?.id || null)
          }, [bundle?.work?.id, selectedChapterId])
          useEffect(() => {
            setTreeQuery(''); setTreeSearch({ query: '', loading: false, error: '', matches: [] })
            setRenaming(null); setOutlinePicker(null)
            setChapterMenu(null); setInsertTarget(null); setVolumeDelete(null); setTrashOpen(false); setDragTarget(null)
            dragInfoRef.current = null
            setOutlineData({ workId: '', loading: false, error: '', volumes: [] })
            setPlanFocus(null); setHighlightOutlineId('')
            setAddKind(null); setChapterAddOpen(false)
          }, [bundle?.work?.id])
          useEffect(() => {
            const query = treeQuery.trim()
            const workId = bundle?.work?.id
            if (!query || !workId) {
              setTreeSearch({ query: '', loading: false, error: '', matches: [] })
              return undefined
            }
            let cancelled = false
            setTreeSearch(prev => ({ ...prev, query, loading: true, error: '' }))
            const timer = setTimeout(async () => {
              try {
                const result = await call('searchChapters', { workId, query, limit: 50 })
                if (!cancelled) setTreeSearch({ query, loading: false, error: '', matches: result.matches || [] })
              } catch (error) {
                if (!cancelled) setTreeSearch({ query, loading: false, error: messageOf(error), matches: [] })
              }
            }, 220)
            return () => { cancelled = true; clearTimeout(timer) }
          }, [treeQuery, bundle?.work?.id, bundle?.work?.updatedAt])
          useEffect(() => {
            if (selectedChapter) setGoalDraft(selectedChapter.goal || '')
          }, [bundle?.work?.id, selectedChapterId, selectedChapter?.goal])
          useEffect(() => {
            const pending = pendingProgrammaticRef.current
            if (!pending || pending.text !== editor.text) return undefined
            pendingProgrammaticRef.current = null
            const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : fn => setTimeout(fn, 0)
            const id = schedule(() => {
              if (editorRef.current.text !== pending.text) return
              if (pending.selection) editableApiRef.current?.setSelection?.(pending.selection)
              editableApiRef.current?.focus?.()
            })
            return () => {
              if (typeof cancelAnimationFrame === 'function' && typeof requestAnimationFrame === 'function') cancelAnimationFrame(id)
              else clearTimeout(id)
            }
          }, [editor.text])
          useEffect(() => {
            if (!isMain || !split.open || !bundle?.work?.id || !split.chapterId) return undefined
            const workId = bundle.work.id
            const chapterId = split.chapterId
            const versionKey = split.versionKey || 'selected'
            const key = `${workId}::${chapterId}::${versionKey}`
            const requestId = ++splitSeqRef.current
            setSplitData({ key, loading: true, error: '', text: '', source: '', versionId: null, version: null, chapter: null })
            const args = { workId, chapterId }
            if (versionKey !== 'selected') args.versionId = versionKey
            call('getChapter', args).then(data => {
              if (splitSeqRef.current !== requestId) return
              setSplitData({
                key, loading: false, error: '', text: String(data?.text ?? ''),
                source: data?.source || 'empty', versionId: data?.versionId || null,
                version: data?.version || null, chapter: data?.chapter || null,
              })
              setSplitMatchIndex(0)
            }).catch(error => {
              if (splitSeqRef.current !== requestId) return
              setSplitData({ key, loading: false, error: messageOf(error), text: '', source: '', versionId: null, version: null, chapter: null })
            })
            return undefined
          }, [isMain, split.open, split.chapterId, split.versionKey, bundle?.work?.id, bundle?.work?.updatedAt, splitRefreshTick])
          useEffect(() => {
            if (!split.open) return
            try { splitCurrentMarkRef.current?.scrollIntoView?.({ block: 'center' }) } catch {}
          }, [split.open, splitData.key, split.query, splitMatchIndex])
          useEffect(() => { bundleRef.current = bundle }, [bundle])
          useEffect(() => { editorRef.current = editor }, [editor])
          useEffect(() => { prefsRef.current = prefs }, [prefs])
          useEffect(() => { workTabRef.current = workTab }, [workTab])
          useEffect(() => {
            if (!isMain) return undefined
            return () => {
              if (scratchTimerRef.current) { clearTimeout(scratchTimerRef.current); scratchTimerRef.current = null }
              if (scrollTimerRef.current) { clearTimeout(scrollTimerRef.current); scrollTimerRef.current = null }
              if (dockScrollTimerRef.current) { clearTimeout(dockScrollTimerRef.current); dockScrollTimerRef.current = null; writeUiPrefs({ dockScroll: { ...dockScrollMapRef.current } }) }
              if (terminalRetryRef.current.timer) { clearTimeout(terminalRetryRef.current.timer); terminalRetryRef.current.timer = null }
              if (externalSyncRef.current.timer) { clearTimeout(externalSyncRef.current.timer); externalSyncRef.current.timer = null }
              persistEditorScratch()
            }
          }, [])
          useEffect(() => {
            if (!isMain || view !== 'work' || workTab !== 'write' || !bundle || modal) return undefined
            const run = () => {
              const ed = editorRef.current
              const workId = bundleRef.current?.work?.id
              if (!workId || !ed.chapterId) return
              const key = editorViewKey(workId, ed.chapterId)
              const pending = pendingRestoreRef.current
              const savedView = viewRef.current.get(key) || {}
              const position = prefsRef.current.positions?.[key] || {}
              const ratio = pending && typeof pending.scrollRatio === 'number'
                ? pending.scrollRatio
                : (typeof savedView.scrollRatio === 'number' ? savedView.scrollRatio : (typeof position.ratio === 'number' ? position.ratio : null))
              const selection = pending && pending.selection ? pending.selection : savedView.selection
              const scrollToSelection = Boolean(pending && pending.scrollToSelection)
              pendingRestoreRef.current = null
              const scroller = editorScrollRef.current
              if (scroller && ratio !== null) {
                const max = scroller.scrollHeight - scroller.clientHeight
                scroller.scrollTop = max > 0 ? Math.round(max * Math.max(0, Math.min(1, ratio))) : 0
              }
              if (selection && editableApiRef.current?.setSelection) {
                editableApiRef.current.setSelection(selection)
                if (scrollToSelection) {
                  try {
                    const current = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null
                    if (scroller && current && current.rangeCount) {
                      const rangeRect = current.getRangeAt(0).getBoundingClientRect()
                      const box = scroller.getBoundingClientRect()
                      if (rangeRect.height > 0 && (rangeRect.top < box.top + 8 || rangeRect.bottom > box.bottom - 8)) {
                        scroller.scrollTop += rangeRect.top - box.top - Math.max(24, box.height * 0.25)
                      }
                    }
                  } catch {}
                }
              }
            }
            const timer = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : setTimeout(run, 0)
            return () => { if (typeof cancelAnimationFrame === 'function' && typeof requestAnimationFrame === 'function') cancelAnimationFrame(timer); else clearTimeout(timer) }
          }, [isMain, view, workTab, focusMode, infoCollapsed, leftCollapsed, writerSheet, editor.chapterId, editor.versionId, editor.source, modal])
          // Keep the relative reading position stable when container width or
          // font metrics change (maximize/restore/sidebars) without remounting editor.
          useEffect(() => {
            if (!isMain || view !== 'work' || workTab !== 'write') return undefined
            const workId = bundle?.work?.id
            const chapterId = editor.chapterId
            if (!workId || !chapterId) return undefined
            const key = editorViewKey(workId, chapterId)
            const saved = viewRef.current.get(key)
            const ratio = typeof saved?.scrollRatio === 'number' ? saved.scrollRatio : (prefsRef.current.positions?.[key]?.ratio ?? 0)
            const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : fn => setTimeout(fn, 0)
            const id = raf(() => {
              const sc = editorScrollRef.current
              if (!sc) return
              const max = sc.scrollHeight - sc.clientHeight
              if (max > 0) sc.scrollTop = Math.round(max * Math.max(0, Math.min(1, ratio)))
            })
            return () => { if (typeof cancelAnimationFrame === 'function' && typeof requestAnimationFrame === 'function') cancelAnimationFrame(id); else clearTimeout(id) }
          }, [containerWidth, reader.fontSize, reader.lineHeight, reader.interfaceSize])
          useEffect(() => {
            if (!leftVisible) return
            const node = chapterRailRef.current
            if (!node) return
            const saved = chapterRailScrollRef.current
            const workId = bundle?.work?.id || ''
            if (saved.workId === workId) {
              if (saved.top > 0 && node.scrollTop !== saved.top) node.scrollTop = saved.top
            } else {
              node.scrollTop = 0
              chapterRailScrollRef.current = { workId, top: 0 }
            }
          }, [leftVisible, focusActive, bundle?.work?.id, view])
          const currentVolumeId = selectedChapter?.volumeId || selectedChapter?.volume?.id
          const currentVolumeCollapsed = Boolean(currentVolumeId && collapsedVolumes[bundle?.work?.id]?.includes?.(currentVolumeId))
          useEffect(() => {
            railLocatePending.current = Boolean(selectedChapterId)
          }, [bundle?.work?.id, selectedChapterId, railLocateRequest])
          useEffect(() => {
            // Keep navigation pending while the drawer is hidden or the target row is unmounted.
            const rail = chapterRailRef.current
            if (!railLocatePending.current || !leftVisible || !rail || treeQuery.trim() || !selectedChapter) return
            if (currentVolumeCollapsed) {
              toggleVolumeCollapsed(currentVolumeId)
              return
            }
            const item = rail.querySelector?.('.nw-chapter-item.is-active')
            if (!item) return
            railLocatePending.current = false
            const bounds = rail.getBoundingClientRect()
            const row = item.getBoundingClientRect()
            const delta = row.top < bounds.top ? row.top - bounds.top : Math.max(0, row.bottom - bounds.bottom)
            if (delta) rail.scrollTop += delta
          }, [leftVisible, view, bundle?.work?.id, selectedChapterId, Boolean(selectedChapter), railLocateRequest, treeQuery, currentVolumeCollapsed])
          useEffect(() => {
            if (searchOpen) return undefined
            const onKeyDown = event => {
              if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
              if (!isMain) { if (writerSheet === 'settings') setWriterSheet(null); return }
              if (confirmDialog) { setConfirmDialog(null); return }
              if (shelfMenu) { setShelfMenu(null); return }
              if (contextMenu) { setContextMenu(null); return }
              if (railAddOpen) { setRailAddOpen(false); return }
              if (selectionMenu) { setSelectionMenu(null); return }
              if (selectionRewrite) { setSelectionRewrite(null); return }
              if (lookupState) { lookupSeqRef.current += 1; setLookupState(null); return }
              if (handoffFallback) { closeHandoff(); return }
              if (writerSheet) { setWriterSheet(null); return }
              if (chapterAddOpen) return
              if (railDrawer) { closeReferenceRail(); return }
            }
            window.addEventListener('keydown', onKeyDown)
            return () => window.removeEventListener('keydown', onKeyDown)
          }, [isMain, writerSheet, searchOpen, selectionMenu, selectionRewrite, lookupState, handoffFallback, railDrawer, chapterAddOpen, contextMenu, confirmDialog, railAddOpen, shelfMenu])
          useEffect(() => {
            const workId = bundle?.work?.id || ''
            if (!workId) return undefined
            const active = ['running', 'queued', 'paused'].includes(batchInfo?.status)
            if (!active && writerSheet !== 'progress') return undefined
            let cancelled = false
            const loadBatch = async () => {
              try {
                const res = await call('getBatch', { workId })
                if (!cancelled) setBatchInfo(res?.batch || null)
              } catch {}
            }
            loadBatch()
            // Only keep polling while a batch can actually change. Terminal or
            // idle batches do not need a 1.6s wakeup. An active batch keeps
            // polling even after the progress sheet is closed, so its saved
            // chapter versions still sync into the open work/editor.
            if (!active) return () => { cancelled = true }
            const timer = setInterval(() => {
              if (!cancelled) loadBatch()
            }, 1600)
            return () => { cancelled = true; clearInterval(timer) }
          }, [writerSheet, bundle?.work?.id, batchInfo?.status])

          const showNotice = (kind, text) => setNotice({ kind, text })
          const showError = (error, step = '操作', saved = '', next = '') => showNotice('error', errorGuide(step, error, saved, next))
          const saveWorkGroup = async (work, group) => {
            if (!work || busy) return
            setBusy(true); setNotice(null)
            try {
              const nextGroup = String(group || '').trim()
              const result = await call('setWorkGroup', { workId: work.id, group: nextGroup })
              setWorks(list => list.map(item => item.id === work.id ? { ...item, group: result?.group || nextGroup } : item))
              showNotice('success', nextGroup ? `《${work.title}》已归入分组「${nextGroup}」。` : `《${work.title}》已移到未分组。`)
            } catch (error) {
              showError(error, '保存作品分组', '作品分组、稿件与学习记录没有改动', '请稍后重试')
            } finally { setBusy(false) }
          }
          const saveWorkCover = async (work, file) => {
            if (!work || !file || busy) return
            const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
            if (!allowed.includes(file.type)) {
              showNotice('error', '封面只支持 PNG、JPG、WebP 或 GIF 图片。')
              return
            }
            if (file.size > 2 * 1024 * 1024) {
              showNotice('error', '封面图片不能超过 2 MB；作品正文与旧封面都没有改动。')
              return
            }
            setBusy(true); setNotice(null)
            try {
              const contentBase64 = await readFileBase64(file)
              const result = await call('saveWorkCover', { workId: work.id, mime: file.type, contentBase64 })
              const cover = result?.cover || {}
              setWorks(list => list.map(item => item.id === work.id ? { ...item, hasCover: true, coverUpdatedAt: cover.updatedAt || new Date().toISOString() } : item))
              showNotice('success', `《${work.title}》的自选封面已保存；默认封面与正文未改动。`)
            } catch (error) {
              showError(error, '保存作品封面', '书目、正文和原封面没有改动', '请换一张不超过 2 MB 的 PNG / JPG / WebP / GIF 图片后重试')
            } finally { setBusy(false) }
          }
          const removeWorkCover = async work => {
            if (!work || busy) return
            setBusy(true); setNotice(null)
            try {
              await call('removeWorkCover', { workId: work.id })
              setWorks(list => list.map(item => item.id === work.id ? { ...item, hasCover: false, coverUpdatedAt: '' } : item))
              showNotice('success', `《${work.title}》已恢复默认封面。`)
            } catch (error) {
              showError(error, '恢复默认封面', '书目、正文与已有封面没有改动', '请稍后重试')
            } finally { setBusy(false) }
          }
          const trashWorkFromShelf = async (work, selectedKinds) => {
            if (!work || busy) return
            setBusy(true); setNotice(null)
            try {
              const payload = { workId: work.id }
              if (Array.isArray(selectedKinds)) {
                payload.retainKinds = selectedKinds
                payload.selectedKinds = selectedKinds
              }
              const result = await call('trashWork', payload)
              const previous = readUiPrefs()
              let nextPrefs = previous
              if (previous.lastWorkId === work.id) {
                nextPrefs = writeUiPrefs({ lastWorkId: '', lastChapterId: '', lastChapterTitle: '', lastWorkTitle: '', lastOpenedAt: '' })
                prefsRef.current = nextPrefs
                setPrefs(nextPrefs)
              }
              setWorks(list => list.filter(item => item.id !== work.id))
              const kindLabels = { inspiration: '灵感', knowledge: '学徒知识', analysis: '拆书与精读成果', 'characters-world': '人物与世界观', outline: '大纲与章纲' }
              const byKind = result?.retention?.byKind || result?.retained?.byKind || {}
              const retainedText = Object.entries(kindLabels)
                .filter(([id]) => Number(byKind[id]) > 0)
                .map(([id, label]) => `${label} ${Number(byKind[id])} 条`)
                .join('、')
              showNotice('success', `《${work.title}》已移入回收站；${retainedText ? `已独立保留：${retainedText}。` : ''}未选中的成果随作品暂存，可从“回收站”按作品恢复。`)
            } catch (error) {
              showError(error, '移入回收站', '作品、章节、版本、成果与任务没有改动', '请先停止正在进行的任务或稍后重试')
            } finally { setBusy(false) }
          }
          const openShelfMenuAt = (work, event) => {
            if (!work || busy) return
            event?.preventDefault?.(); event?.stopPropagation?.()
            let x = event?.clientX; let y = event?.clientY
            if (!Number.isFinite(x) || !Number.isFinite(y)) {
              const rect = event?.currentTarget?.getBoundingClientRect?.()
              if (rect) { x = rect.right ?? rect.left; y = rect.top ?? 0 }
            }
            const root = rootRef.current
            const rect = root && typeof root.getBoundingClientRect === 'function' ? root.getBoundingClientRect() : null
            const menuW = 200; const menuH = 220
            let cx = Number.isFinite(x) ? x : 0
            let cy = Number.isFinite(y) ? y : 0
            if (rect && Number.isFinite(rect.left) && Number.isFinite(rect.top)) {
              cx = Math.min(Math.max(cx - rect.left, 4), Math.max(4, rect.width - menuW - 4))
              cy = Math.min(Math.max(cy - rect.top, 4), Math.max(4, rect.height - menuH - 4))
            }
            setShelfMenu({ workId: work.id, x: cx, y: cy, mode: 'menu', groupValue: work.group || '' })
          }
          const commitShelfGroup = (work, value) => {
            setShelfMenu(null)
            const next = String(value || '').trim()
            if (!busy && next !== String(work.group || '')) saveWorkGroup(work, next)
          }
          const triggerShelfCoverPicker = work => {
            if (!work || typeof document === 'undefined') return
            const input = document.getElementById(`nw-cover-file-${work.id}`)
            input?.click?.()
          }
          const openRemoveCoverConfirm = work => {
            if (!work) return
            setShelfMenu(null)
            setConfirmDialog({
              title: '恢复默认封面',
              message: `把《${work.title}》恢复为默认封面？只移除自选封面图片，正文、版本和资料不变。`,
              actions: [
                { label: '取消', onPick: () => setConfirmDialog(null) },
                { label: '恢复默认封面', danger: true, onPick: () => { setConfirmDialog(null); removeWorkCover(work) } },
              ],
            })
          }
          const toggleTrashOutcomeOption = (id, checked) => {
            setConfirmDialog(prev => {
              if (!prev || !Array.isArray(prev.options)) return prev
              return { ...prev, options: prev.options.map(option => option.id === id ? { ...option, checked: Boolean(checked) } : option) }
            })
          }
          const renderTrashOutcomeOptions = dialog => {
            if (!dialog || (!dialog.loadingOptions && !Array.isArray(dialog.options))) return null
            return h('div', { className: 'nw-stack nw-stack-sm' },
              dialog.loadingOptions ? h('div', { className: 'nw-muted nw-small', role: 'status' }, '正在统计可独立保留的成果…') : null,
              Array.isArray(dialog.options) ? h('div', { className: 'nw-stack nw-stack-sm' },
                dialog.options.map(option => h('label', {
                  key: option.id, className: 'nw-row nw-small', style: { cursor: 'pointer', gap: 6 },
                },
                h('input', {
                  type: 'checkbox', checked: option.checked === true,
                  onChange: event => toggleTrashOutcomeOption(option.id, event.target.checked),
                }),
                h('span', null, `${option.label}（${option.count}）`)))) : null)
          }
          const openWorkTrashConfirm = work => {
            if (!work) return
            setShelfMenu(null)
            setConfirmDialog({
              title: '移入回收站',
              workId: work.id,
              loadingOptions: true,
              options: null,
              message: `把《${work.title}》移入回收站？勾选要独立保留的成果，未选中的成果随作品暂存；恢复后可继续使用。独立保留的成果在永久删除作品后仍会保留，可在“回收站”恢复。`,
              actions: [
                { label: '取消', onPick: () => setConfirmDialog(null) },
                {
                  label: '移入回收站', danger: true,
                  onPick: dialog => {
                    const selected = Array.isArray(dialog?.options)
                      ? dialog.options.filter(option => option.checked).map(option => option.id)
                      : undefined
                    setConfirmDialog(null)
                    trashWorkFromShelf(work, selected)
                  },
                },
              ],
            })
            ;(async () => {
              let preview = null
              for (const endpoint of ['getWorkTrashPreview', 'previewWorkTrash', 'previewTrashWork', 'getTrashWorkPreview', 'getWorkTrashOptions', 'getWorkOutcomeCounts']) {
                try {
                  preview = await call(endpoint, { workId: work.id })
                  break
                } catch (error) {
                  const code = error?.code || ''
                  const message = String(error?.message || '')
                  if (code === 'novel-workshop/unknown-operation' || /unexpected RPC|unknown operation|未知操作/i.test(message)) continue
                  break
                }
              }
              setConfirmDialog(prev => {
                if (!prev || prev.workId !== work.id || prev.title !== '移入回收站') return prev
                const rawKinds = preview && (
                  (Array.isArray(preview.kinds) && preview.kinds)
                  || (Array.isArray(preview.categories) && preview.categories)
                  || (Array.isArray(preview.options) && preview.options)
                  || (Array.isArray(preview.items) && preview.items)
                )
                if (!preview || !rawKinds) return { ...prev, loadingOptions: false, options: null }
                const defaults = new Set(Array.isArray(preview.defaultKinds) ? preview.defaultKinds : (Array.isArray(preview.defaults) ? preview.defaults : ['inspiration', 'knowledge']))
                const labels = { inspiration: '灵感', knowledge: '学徒知识', analysis: '拆书与精读成果', 'characters-world': '人物与世界观', outline: '大纲与章纲' }
                const counts = preview.counts && typeof preview.counts === 'object' ? preview.counts : {}
                const options = rawKinds
                  .map(kind => typeof kind === 'string' ? { id: kind, label: labels[kind] || kind, count: counts[kind] ?? 1 } : kind)
                  .filter(kind => kind && typeof kind.id === 'string' && Number(kind.count ?? counts[kind.id] ?? 0) > 0)
                  .map(kind => ({
                    id: kind.id,
                    label: kind.label || labels[kind.id] || kind.id,
                    count: Number(kind.count ?? counts[kind.id]) || 0,
                    checked: kind.defaultSelected === true || defaults.has(kind.id),
                  }))
                return { ...prev, loadingOptions: false, options }
              })
            })()
          }
          const confirmDiscard = () => !dirty || window.confirm('当前正文有未保存的修改，继续后会丢失这些修改。是否继续？')
          const unsavedWorkDrafts = () => collectUnsavedDrafts({
            drafts: draftsRef.current, workId: bundleRef.current?.work?.id, editor: editorRef.current,
          })
          const confirmDiscardAll = (actionLabel = '继续') => {
            persistCurrentDraft()
            const list = unsavedWorkDrafts()
            if (list.length === 0) return true
            persistEditorScratch()
            const names = list.map(item => item.chapterId).join('、')
            const message = list.length > 1
              ? `当前作品还有 ${list.length} 章未保存的临时草稿（${names}），${actionLabel}会丢弃这些草稿（不会自动保存为正式版本）。是否继续？`
              : `第 ${names} 章还有未保存的临时草稿，${actionLabel}会丢弃这些草稿（不会自动保存为正式版本）。是否继续？`
            return window.confirm(message)
          }
          const wordCount = useMemo(() => wordsOfEditor(editor), [editor])

          const currentScrollRatio = () => {
            const el = editorScrollRef.current
            if (!el) return null
            const max = el.scrollHeight - el.clientHeight
            return max > 0 ? Math.max(0, Math.min(1, el.scrollTop / max)) : 0
          }
          const persistReadingPositionNow = () => {
            const ed = editorRef.current
            const workId = bundleRef.current?.work?.id
            if (!workId || !ed.chapterId) return
            const ratio = currentScrollRatio()
            if (ratio === null) return
            const positions = { ...(prefsRef.current.positions || {}) }
            const key = editorViewKey(workId, ed.chapterId)
            positions[key] = { ratio, updatedAt: new Date().toISOString() }
            const kept = Object.entries(positions)
              .sort((a, b) => String(b[1]?.updatedAt || '').localeCompare(String(a[1]?.updatedAt || '')))
              .slice(0, 60)
            const next = writeUiPrefs({ positions: Object.fromEntries(kept) })
            prefsRef.current = next
          }
          const removeChapterDrafts = (workId, chapterId) => {
            for (const [key, draft] of draftsRef.current.entries()) {
              if (draft.workId === workId && draft.chapterId === chapterId) draftsRef.current.delete(key)
            }
          }
          const resetWorkSession = ({ discardDrafts = false } = {}) => {
            if (discardDrafts) {
              draftsRef.current.clear()
              viewRef.current.clear()
            }
            externalAckRef.current.clear()
            pendingRestoreRef.current = null
            pendingQuoteRef.current = null
            if (scrollTimerRef.current) { clearTimeout(scrollTimerRef.current); scrollTimerRef.current = null }
            setVersionConflict(null)
            setRailDrawer(null); setChapterAddOpen(false); setImmersive(false)
            setChapterMenu(null); setInsertTarget(null); setVolumeDelete(null); setDragTarget(null)
            dragInfoRef.current = null
            setWriterSheet(null)
            setBatchInfo(null)
            batchSyncRef.current = { workId: '', sig: '' }
            setAiKind('chapter')
            setBatchCount(1)
            setSelectionMenu(null)
            setSelectionRewrite(null)
            setSplit({ open: false, chapterId: '', versionKey: 'selected', query: '' })
            setSplitData({ key: '', loading: false, error: '', text: '', source: '', versionId: null, version: null, chapter: null })
            setSplitMatchIndex(0)
            setReplacePreview(null)
            setReplaceBusy(false)
            setReplaceError('')
            setLookupState(null)
            setHandoffFallback(null)
            lookupSeqRef.current += 1
          }
          const persistCurrentDraft = () => {
            const ed = editorRef.current
            const workId = bundleRef.current?.work?.id
            if (!workId || !ed.chapterId) return
            const baseKey = editorBaseKey(ed)
            const key = draftKeyOf(workId, ed.chapterId, baseKey)
            const viewKey = editorViewKey(workId, ed.chapterId)
            const view = viewRef.current.get(viewKey) || {}
            const captured = editableApiRef.current?.getSelection?.()
            const selection = captured || (view.selectionBaseKey === baseKey ? view.selection : null)
            const ratio = currentScrollRatio()
            const nextView = { ...view, selection, selectionBaseKey: selection ? baseKey : '', scrollRatio: ratio === null ? view.scrollRatio : ratio }
            viewRef.current.set(viewKey, nextView)
            if (ed.text !== ed.baseline) {
              draftsRef.current.set(key, {
                workId, chapterId: ed.chapterId, baseKey, text: ed.text, baseline: ed.baseline,
                selection, scrollRatio: nextView.scrollRatio ?? 0, updatedAt: Date.now(),
              })
            } else {
              draftsRef.current.delete(key)
            }
            scheduleEditorScratch()
          }
          const editHistoryKey = (ed = editorRef.current) => `${bundleRef.current?.work?.id || ''}::${ed?.chapterId || ''}::${editorBaseKey(ed || {})}`
          const resetEditHistory = (ed = editorRef.current) => {
            editHistoryRef.current = { key: editHistoryKey(ed), past: [], future: [], lastAt: 0, kind: '' }
            pendingProgrammaticRef.current = null
            setHistoryTick(value => value + 1)
          }
          const commitEditorText = (text, options = {}) => {
            const prev = editorRef.current
            const workId = bundleRef.current?.work?.id
            const typing = options.typing === true
            // Typing only needs the draft text and baseline. Selection and
            // scroll ratio are captured by their own events / on chapter switch,
            // avoiding layout reads (scrollHeight) on every keystroke.
            let captured = null
            let ratio = null
            if (!typing) {
              captured = editableApiRef.current?.getSelection?.() || null
              ratio = currentScrollRatio()
            }
            referencePositionRef.current = null
            const nextEditor = { ...prev, text }
            editorRef.current = nextEditor
            setEditor(nextEditor)
            if (!workId || !prev.chapterId) return
            const baseKey = editorBaseKey(prev)
            const key = draftKeyOf(workId, prev.chapterId, baseKey)
            const viewKey = editorViewKey(workId, prev.chapterId)
            const view = viewRef.current.get(viewKey) || {}
            const selection = typing
              ? (view.selectionBaseKey === baseKey ? view.selection : null)
              : (captured || (view.selectionBaseKey === baseKey ? view.selection : null))
            if (!typing && ratio !== null) viewRef.current.set(viewKey, { ...view, selection, selectionBaseKey: selection ? baseKey : '', scrollRatio: ratio })
            if (text !== prev.baseline) {
              const existing = draftsRef.current.get(key)
              const positionRatio = prefsRef.current.positions?.[viewKey]?.ratio
              const fallbackRatio = typeof existing?.scrollRatio === 'number' ? existing.scrollRatio
                : typeof view.scrollRatio === 'number' ? view.scrollRatio
                  : typeof positionRatio === 'number' ? positionRatio : 0
              draftsRef.current.set(key, {
                workId, chapterId: prev.chapterId, baseKey, text, baseline: prev.baseline,
                selection: existing?.selection || selection, scrollRatio: typing ? fallbackRatio : (ratio === null ? (existing?.scrollRatio ?? 0) : ratio),
                updatedAt: Date.now(),
              })
            } else {
              draftsRef.current.delete(key)
            }
            scheduleEditorScratch()
          }
          const handleEditorChange = text => {
            const prev = editorRef.current
            if (text === prev.text) return
            const hist = editHistoryRef.current
            const key = editHistoryKey(prev)
            const now = Date.now()
            if (hist.key !== key) {
              hist.key = key
              hist.past = []
              hist.future = []
              hist.lastAt = 0
              hist.kind = ''
            }
            // Coalesce a short run of typing (including one IME commit) into one undo step.
            const coalesce = hist.kind === 'typing' && now - hist.lastAt < 700 && hist.past.length > 0
            if (!coalesce) {
              hist.past.push(prev.text)
              if (hist.past.length > 120) hist.past.shift()
            }
            hist.future = []
            hist.lastAt = now
            hist.kind = 'typing'
            commitEditorText(text, { typing: true })
          }
          const applyProgrammaticText = (text, options = {}) => {
            const prev = editorRef.current
            const nextText = String(text ?? '')
            if (nextText === prev.text) return false
            const hist = editHistoryRef.current
            const key = editHistoryKey(prev)
            if (hist.key !== key) {
              hist.key = key
              hist.past = []
              hist.future = []
            }
            hist.past.push(prev.text)
            if (hist.past.length > 120) hist.past.shift()
            hist.future = []
            hist.lastAt = 0
            hist.kind = 'programmatic'
            const selection = options.selection !== undefined
              ? options.selection
              : (editableApiRef.current?.getSelection?.() || null)
            pendingProgrammaticRef.current = { text: nextText, selection }
            commitEditorText(nextText)
            setHistoryTick(value => value + 1)
            return true
          }
          const stepEditHistory = direction => {
            const hist = editHistoryRef.current
            const ed = editorRef.current
            const key = editHistoryKey(ed)
            if (hist.key !== key) return false
            if (direction === 'undo' ? hist.past.length === 0 : hist.future.length === 0) return false
            const selection = editableApiRef.current?.getSelection?.() || null
            const target = direction === 'undo' ? hist.past.pop() : hist.future.pop()
            if (direction === 'undo') hist.future.push(ed.text)
            else hist.past.push(ed.text)
            hist.lastAt = 0
            hist.kind = 'history'
            pendingProgrammaticRef.current = { text: target, selection }
            commitEditorText(target)
            editableApiRef.current?.focus?.()
            setHistoryTick(value => value + 1)
            return true
          }
          const handleEditorSelection = (selection, rect) => {
            const ed = editorRef.current
            const workId = bundleRef.current?.work?.id
            if (!workId || !ed.chapterId || !selection) {
              if (!selection) setSelectionMenu(menu => menu && menu.anchor === 'selection' ? null : menu)
              return
            }
            const viewKey = editorViewKey(workId, ed.chapterId)
            const view = viewRef.current.get(viewKey) || {}
            const selectionBaseKey = editorBaseKey(ed)
            viewRef.current.set(viewKey, {
              ...view, selection, selectionBaseKey,
              ...(selection && !selection.collapsed ? { lastSelection: selection, lastSelectionBaseKey: selectionBaseKey } : {}),
            })
            const key = draftKeyOf(workId, ed.chapterId, editorBaseKey(ed))
            const draft = draftsRef.current.get(key)
            if (draft) draft.selection = selection
            if (selection.collapsed) {
              setSelectionMenu(menu => menu && menu.anchor === 'selection' ? null : menu)
            } else {
              const text = selectionTextOf(ed.text, selection)
              if (text.trim()) setSelectionMenu({ selection, text, rect: rect || null, anchor: 'selection' })
              else setSelectionMenu(null)
            }
            scheduleEditorScratch()
          }
          const handleEditorScroll = () => {
            const ed = editorRef.current
            const workId = bundleRef.current?.work?.id
            if (!workId || !ed.chapterId) return
            setSelectionMenu(menu => menu ? null : menu)
            const ratio = currentScrollRatio()
            if (ratio === null) return
            const viewKey = editorViewKey(workId, ed.chapterId)
            const view = viewRef.current.get(viewKey) || {}
            viewRef.current.set(viewKey, { ...view, scrollRatio: ratio })
            const key = draftKeyOf(workId, ed.chapterId, editorBaseKey(ed))
            const draft = draftsRef.current.get(key)
            if (draft) draft.scrollRatio = ratio
            if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
            scrollTimerRef.current = setTimeout(() => { scrollTimerRef.current = null; persistReadingPositionNow(); scheduleEditorScratch() }, 450)
          }

          const loadWorks = async () => {
            setLoading(true)
            try {
              const value = await call('listWorks', {})
              const list = value.works || []
              setWorks(list)
              if (isMain) {
                const saved = readUiPrefs()
                let next = saved
                if (saved.lastWorkId && !list.some(work => work.id === saved.lastWorkId)) {
                  next = writeUiPrefs({ lastWorkId: '', lastChapterId: '', lastChapterTitle: '', lastWorkTitle: '', lastOpenedAt: '' })
                }
                setPrefs(next)
                prefsRef.current = next
                setInfoCollapsed(next.infoCollapsed === true)
                setLeftCollapsed(next.leftCollapsed === true)
                setLeftWidth(clampNumber(next.leftWidth, 160, 420, 220))
                setRightWidth(clampNumber(next.rightWidth, 260, 560, 320))
                setActiveTool(DOCK_DETAIL_KEYS.includes(next.writerTool) ? next.writerTool : 'characters')
                setFocusMode(next.focusMode === true)
                setReader(normalizeReader(next.reader))
                setHiddenTabs(Array.isArray(next.hiddenTabs) ? next.hiddenTabs : [])
                setShortcut(normalizeShortcut(next.shortcut))
                const scratch = scratchRestoreRef.current
                if (scratch && scratch.workId && !scratch.__restored && list.some(work => work.id === scratch.workId)) {
                  scratchRestoreRef.current = { ...scratch, __restored: true }
                  await openWork(scratch.workId, scratch.chapterId || undefined, null, undefined, scratch)
                }
              }
            }
            catch (error) { showError(error, '读取作品列表', '书架里已有的作品和稿件没有改动', '请检查连接后再点“刷新”') } finally { setLoading(false) }
          }
          const loadCompat = async () => {
            try { setCompat(await call('getCompat', {})) } catch {}
          }
          useEffect(() => { loadWorks(); loadCompat() }, [])
          useEffect(() => {
            if (!isMain || view !== 'stats') return
            loadWorks()
          }, [view])
          useEffect(() => {
            if (!isMain || view !== 'work' || !bundle) return
            const previous = readUiPrefs()
            const next = writeUiPrefs({
              lastWorkId: bundle.work.id,
              lastWorkTitle: bundle.work.title || '',
              lastChapterId: selectedChapterId || '',
              lastChapterTitle: selectedChapter?.title || '',
              lastOpenedAt: new Date().toISOString(),
              lastChapterByWork: {
                ...(previous.lastChapterByWork && typeof previous.lastChapterByWork === 'object' ? previous.lastChapterByWork : {}),
                ...(selectedChapterId ? { [bundle.work.id]: selectedChapterId } : {}),
              },
            })
            prefsRef.current = next
            setPrefs(next)
          }, [isMain, view, bundle?.work?.id, bundle?.work?.title, selectedChapterId, selectedChapter?.title])
          const updateUiPrefs = patch => {
            const next = writeUiPrefs(patch)
            prefsRef.current = next
            setPrefs(next)
            return next
          }
          const saveReferencePosition = () => {
            persistCurrentDraft()
            const key = editorViewKey(bundleRef.current?.work?.id, editorRef.current.chapterId)
            referencePositionRef.current = { key, ...viewRef.current.get(key) }
          }
          const restoreReferencePosition = () => {
            const key = editorViewKey(bundleRef.current?.work?.id, editorRef.current.chapterId)
            const saved = referencePositionRef.current?.key === key ? referencePositionRef.current : viewRef.current.get(key)
            referencePositionRef.current = null
            const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : fn => setTimeout(fn, 0)
            schedule(() => {
              if (key !== editorViewKey(bundleRef.current?.work?.id, editorRef.current.chapterId)) return
              const scroller = editorScrollRef.current
              editableApiRef.current?.focus()
              if (saved?.selection) editableApiRef.current?.setSelection(saved.selection)
              if (scroller && typeof saved?.scrollRatio === 'number') scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight) * saved.scrollRatio
            })
          }
          const closeReferenceRail = () => {
            if (chapterAddOpen) return
            const closing = railDrawer
            setRailDrawer(null)
            if (closing === 'right' && layout.dockOverlay && !focusActive) {
              setInfoCollapsed(true)
              updateUiPrefs({ infoCollapsed: true })
            }
            restoreReferencePosition()
          }
          const closeDockDetail = () => {
            if (chapterAddOpen) return
            if (focusActive || layout.dockOverlay) { closeReferenceRail(); return }
            if (!infoCollapsed) {
              saveReferencePosition()
              setInfoCollapsed(true)
              updateUiPrefs({ infoCollapsed: true })
              restoreReferencePosition()
            }
          }
          const openDockTool = (tool, options = {}) => {
            if (!tool || chapterAddOpen) return
            flushDockScroll()
            if (tool === 'ai') {
              if (railDrawer === 'right') closeReferenceRail()
              setWriterSheet(writerSheet === 'ai' ? null : 'ai')
              return
            }
            if (!DOCK_DETAIL_KEYS.includes(tool)) return
            if (workTabRef.current !== 'write') setWorkTab('write')
            const toggle = options.toggle !== false
            const overlay = focusActive || layout.dockOverlay
            const visible = overlay ? railDrawer === 'right' : (!infoCollapsed && layout.detailOn)
            const same = activeTool === tool && visible
            if (same && toggle) {
              if (overlay) closeReferenceRail()
              else { saveReferencePosition(); setInfoCollapsed(true); updateUiPrefs({ infoCollapsed: true }); restoreReferencePosition() }
              return
            }
            if (overlay) {
              if (railDrawer !== 'right') saveReferencePosition()
              setImmersive(false)
              setActiveTool(tool)
              if (!focusActive) { setInfoCollapsed(false); updateUiPrefs({ infoCollapsed: false, writerTool: tool }) }
              else updateUiPrefs({ writerTool: tool })
              setRailDrawer('right')
              setWriterSheet(null)
              return
            }
            setActiveTool(tool)
            setInfoCollapsed(false)
            updateUiPrefs({ infoCollapsed: false, writerTool: tool })
          }
          const toggleInfo = () => {
            if (detailVisible) closeDockDetail()
            else openDockTool(activeTool, { toggle: false })
          }
          const flushDockScroll = () => {
            if (dockScrollTimerRef.current) { clearTimeout(dockScrollTimerRef.current); dockScrollTimerRef.current = null }
            const map = { ...dockScrollMapRef.current }
            writeUiPrefs({ dockScroll: map })
            prefsRef.current = { ...prefsRef.current, dockScroll: map }
          }
          const handleDockScroll = (key, top) => {
            dockScrollMapRef.current = { ...dockScrollMapRef.current, [key]: top }
            const entries = Object.entries(dockScrollMapRef.current)
            if (entries.length > 80) dockScrollMapRef.current = Object.fromEntries(entries.slice(-80))
            prefsRef.current = { ...prefsRef.current, dockScroll: dockScrollMapRef.current }
            if (dockScrollTimerRef.current) clearTimeout(dockScrollTimerRef.current)
            dockScrollTimerRef.current = setTimeout(() => { dockScrollTimerRef.current = null; writeUiPrefs({ dockScroll: { ...dockScrollMapRef.current } }) }, 300)
          }

          // C5: one lightweight, session-only navigation history shared by the
          // header arrows, mouse side buttons and Alt+Left/Right. It records
          // locations, never manuscript text or book data.
          const NAV_HISTORY_LIMIT = 60
          const railNavigationSnapshot = workId => {
            const store = railUiRef.current || {}
            const valueOf = (name, fallback = '') => Object.prototype.hasOwnProperty.call(store, `${workId}:${name}`)
              ? store[`${workId}:${name}`] : fallback
            return {
              characterId: String(valueOf('characterId', '') || ''),
              foreshadowFilter: String(valueOf('foreshadowFilter', 'open') || 'open'),
              foreshadowThreadId: String(valueOf('foreshadowThreadId', '') || ''),
              outlineTab: String(valueOf('outlineTab', 'chapter') || 'chapter'),
              outlineChapterId: String(valueOf('outlineChapterId', '') || ''),
              worldKey: String(valueOf('worldKey', 'setting') || 'setting'),
              memoryId: String(valueOf('memoryId', '') || ''),
              conceptSection: String(valueOf('conceptSection', 'core') || 'core'),
              selectedNoteId: String(valueOf('selectedNoteId', '') || ''),
              noteCategoryFilter: String(valueOf('noteCategoryFilter', '') || ''),
              dirQuery: String(valueOf('dirQuery', '') || ''),
              noteQuery: String(valueOf('noteQuery', '') || ''),
            }
          }
          const navigationRailKey = rail => {
            if (!rail || typeof rail !== 'object') return ''
            return [
              rail.characterId, rail.foreshadowFilter, rail.foreshadowThreadId,
              rail.outlineTab, rail.outlineChapterId, rail.worldKey, rail.memoryId,
              rail.conceptSection, rail.selectedNoteId, rail.noteCategoryFilter,
            ].map(value => String(value || '')).join('|')
          }
          const navigationEntryKey = entry => {
            if (!entry) return ''
            if (entry.view !== 'work') return `view|${entry.view || 'works'}`
            return [
              'work', entry.workId || '', entry.chapterId || '', entry.baseKey || '',
              entry.workTab || 'write', entry.activeTool || '', navigationRailKey(entry.rail),
            ].join('|')
          }
          const captureNavigationLocation = (overrides = {}) => {
            const opts = overrides && typeof overrides === 'object' ? overrides : {}
            const currentBundle = bundleRef.current
            const ed = editorRef.current || {}
            const viewName = opts.view !== undefined ? opts.view : screenRef.current
            const currentWorkId = currentBundle?.work?.id || ''
            const targetWorkId = 'workId' in opts ? opts.workId : currentWorkId
            const currentChapterId = ed.chapterId || selectedChapterRef.current || ''
            const targetChapterId = 'chapterId' in opts ? opts.chapterId : currentChapterId
            const currentBaseKey = editorBaseKey(ed)
            const targetBaseKey = 'baseKey' in opts ? opts.baseKey : currentBaseKey
            const workTabs = ['write', 'plan', 'characters', 'world', 'plot', 'review', 'analysis', 'history', 'memory', 'knowledge', 'feedback', 'polish']
            const targetWorkTab = opts.workTab || workTabRef.current || 'write'
            const targetTool = opts.activeTool || activeToolRef.current || 'characters'
            const viewKey = targetWorkId && targetChapterId ? editorViewKey(targetWorkId, targetChapterId) : ''
            const savedView = viewKey ? (viewRef.current.get(viewKey) || {}) : {}
            let selection = null
            let scrollRatio = null
            if (viewName === 'work') {
              const sameEditor = currentWorkId === targetWorkId && ed.chapterId === targetChapterId && currentBaseKey === targetBaseKey
              if (sameEditor) {
                const captured = editableApiRef.current?.getSelection?.()
                selection = captured || (savedView.selectionBaseKey === targetBaseKey ? savedView.selection || null : null)
                const ratio = currentScrollRatio()
                scrollRatio = ratio === null
                  ? (typeof savedView.scrollRatio === 'number' ? savedView.scrollRatio : null)
                  : ratio
              } else {
                selection = savedView.selectionBaseKey === targetBaseKey ? savedView.selection || null : null
                scrollRatio = typeof savedView.scrollRatio === 'number' ? savedView.scrollRatio : null
              }
            }
            if ('selection' in opts) selection = opts.selection || null
            if ('scrollRatio' in opts) scrollRatio = typeof opts.scrollRatio === 'number' ? opts.scrollRatio : null
            let editorFocused = Boolean(viewName === 'work' && editableApiRef.current?.root && typeof document !== 'undefined'
              && document.activeElement && editableApiRef.current.root()?.contains?.(document.activeElement))
            if ('editorFocused' in opts) editorFocused = Boolean(opts.editorFocused)
            return {
              view: viewName,
              workId: targetWorkId || '',
              chapterId: targetChapterId || '',
              baseKey: targetBaseKey || '',
              workTab: workTabs.includes(targetWorkTab) ? targetWorkTab : 'write',
              activeTool: targetTool,
              rail: targetWorkId ? railNavigationSnapshot(targetWorkId) : {},
              selection,
              scrollRatio,
              editorFocused,
              infoCollapsed: Boolean(infoCollapsedRef.current),
              leftCollapsed: Boolean(leftCollapsedRef.current),
              focusMode: Boolean(focusModeRef.current),
              immersive: Boolean(immersiveRef.current),
              searchQuery: opts.searchQuery !== undefined ? String(opts.searchQuery || '') : String(searchQueryRef.current || ''),
            }
          }
          const publishHistory = () => {
            const entries = navEntriesRef.current
            const index = navIndexRef.current
            setHistoryState({ index, length: entries.length })
          }
          const syncCurrentHistory = snapshot => {
            if (!snapshot) return
            const entries = navEntriesRef.current
            if (!entries.length || navIndexRef.current < 0) {
              navEntriesRef.current = [snapshot]
              navIndexRef.current = 0
            } else {
              const index = Math.min(navIndexRef.current, entries.length - 1)
              entries[index] = { ...entries[index], ...snapshot }
              navIndexRef.current = index
            }
            publishHistory()
          }
          const mergeHistoryMeta = (entry, meta) => {
            if (!meta || typeof meta !== 'object') return entry
            const next = { ...entry }
            if (meta.searchQuery !== undefined) next.searchQuery = String(meta.searchQuery || '')
            return next
          }
          const pushHistoryEntry = entry => {
            if (!entry) return
            const entries = navEntriesRef.current
            if (!entries.length || navIndexRef.current < 0) {
              navEntriesRef.current = [entry]
              navIndexRef.current = 0
              publishHistory()
              return
            }
            const index = Math.min(navIndexRef.current, entries.length - 1)
            const current = entries[index]
            if (navigationEntryKey(current) === navigationEntryKey(entry)) {
              entries[index] = {
                ...current, ...entry,
                selection: entry.selection || current.selection || null,
                scrollRatio: typeof entry.scrollRatio === 'number' ? entry.scrollRatio : current.scrollRatio,
                searchQuery: entry.searchQuery || current.searchQuery || '',
              }
              navIndexRef.current = index
              publishHistory()
              return
            }
            const next = entries.slice(0, index + 1)
            next.push(entry)
            while (next.length > NAV_HISTORY_LIMIT) next.shift()
            navEntriesRef.current = next
            navIndexRef.current = next.length - 1
            publishHistory()
          }
          const beginHistoryJump = () => {
            if (!isMain || historyReplayRef.current > 0) return null
            navSeqRef.current += 1
            return captureNavigationLocation()
          }
          const commitHistoryJump = (from, meta = null, overrides = null) => {
            if (!from || historyReplayRef.current > 0) return
            try { flushDockScroll() } catch {}
            syncCurrentHistory(from)
            let destination = captureNavigationLocation(overrides && typeof overrides === 'object' ? overrides : {})
            destination = mergeHistoryMeta(destination, meta)
            pushHistoryEntry(destination)
          }
          const goWorkTab = (key, options = {}) => {
            if (!bundleRef.current || !key) return false
            if (workTabRef.current === key) {
              if (options?.closeSheets) setWriterSheet(null)
              return true
            }
            const from = beginHistoryJump()
            setNotice(null)
            setPlanFocus(null)
            setHighlightOutlineId('')
            setWriterSheet(null)
            if (typeof options?.beforeChange === 'function') options.beforeChange()
            setWorkTab(key)
            if (from) commitHistoryJump(from, options?.historyMeta)
            return true
          }
          const applyHistoryLocalState = entry => {
            if (!entry || entry.view !== 'work') return
            const workId = entry.workId || ''
            if (workId && entry.rail && typeof entry.rail === 'object') {
              const store = railUiRef.current || (railUiRef.current = {})
              for (const [name, value] of Object.entries(entry.rail)) {
                if (!['characterId', 'foreshadowFilter', 'foreshadowThreadId', 'outlineTab', 'outlineChapterId',
                  'worldKey', 'memoryId', 'conceptSection', 'selectedNoteId', 'noteCategoryFilter', 'dirQuery', 'noteQuery'].includes(name)) continue
                store[`${workId}:${name}`] = value == null ? '' : value
              }
              if (!store[`${workId}:outlineChapterId`] && entry.chapterId) store[`${workId}:outlineChapterId`] = entry.chapterId
            }
            if (typeof entry.infoCollapsed === 'boolean') {
              setInfoCollapsed(entry.infoCollapsed)
              updateUiPrefs({ infoCollapsed: entry.infoCollapsed })
            }
            if (typeof entry.leftCollapsed === 'boolean') {
              setLeftCollapsed(entry.leftCollapsed)
              updateUiPrefs({ leftCollapsed: entry.leftCollapsed })
            }
            if (typeof entry.focusMode === 'boolean') {
              setFocusMode(entry.focusMode)
              updateUiPrefs({ focusMode: entry.focusMode })
            }
            setImmersive(Boolean(entry.immersive))
            if (entry.workTab) setWorkTab(entry.workTab)
            if (entry.activeTool) {
              setActiveTool(entry.activeTool)
              updateUiPrefs({ writerTool: entry.activeTool })
            }
            setRailRestoreEpoch(value => value + 1)
          }
          const restoreHistoryEditorPosition = entry => {
            if (!entry || entry.view !== 'work') return
            const workId = bundleRef.current?.work?.id || ''
            const ed = editorRef.current || {}
            if (!workId || workId !== entry.workId || !entry.chapterId || ed.chapterId !== entry.chapterId) return
            const baseMatches = !entry.baseKey || editorBaseKey(ed) === entry.baseKey
            const selection = baseMatches && entry.selection ? entry.selection : null
            const ratio = typeof entry.scrollRatio === 'number' ? Math.max(0, Math.min(1, entry.scrollRatio)) : null
            const viewKey = editorViewKey(workId, entry.chapterId)
            if (baseMatches && selection) {
              const saved = viewRef.current.get(viewKey) || {}
              viewRef.current.set(viewKey, {
                ...saved, selection, selectionBaseKey: entry.baseKey || editorBaseKey(ed),
                ...(ratio !== null ? { scrollRatio: ratio } : {}),
              })
            }
            pendingRestoreRef.current = {
              selection,
              scrollRatio: ratio,
              ...(entry.editorFocused ? { focus: true } : {}),
            }
            const applyNow = () => {
              if (bundleRef.current?.work?.id !== entry.workId || editorRef.current?.chapterId !== entry.chapterId) return
              const scroller = editorScrollRef.current
              if (scroller && ratio !== null) {
                const max = Math.max(0, (scroller.scrollHeight || 0) - (scroller.clientHeight || 0))
                scroller.scrollTop = max > 0 ? Math.round(max * ratio) : 0
              }
              if (selection) editableApiRef.current?.setSelection?.(selection)
              if (entry.editorFocused) editableApiRef.current?.focus?.()
            }
            const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : fn => setTimeout(fn, 0)
            schedule(applyNow)
          }
          const applyHistoryEntry = async (entry, token) => {
            if (!entry) return { ok: false }
            if (token !== navSeqRef.current) return { ok: false, stale: true }
            if (entry.view !== 'work') {
              if (entry.view !== screenRef.current) {
                let switched = false
                if (entry.view === 'works') switched = goWorks({ fromHistory: true })
                else if (entry.view === 'apprentice') switched = enterApprentice({ fromHistory: true })
                else switched = goStudioSection(entry.view, { fromHistory: true })
                if (token !== navSeqRef.current) return { ok: false, stale: true }
                if (!switched) return { ok: false }
              }
              return { ok: true }
            }
            if (!entry.workId) return { ok: false, missing: true }
            if (works.length > 0 && !works.some(work => work.id === entry.workId)) return { ok: false, missing: true }
            const targetBase = entry.baseKey || ''
            const versionArg = targetBase && targetBase !== 'empty' ? targetBase : undefined
            const currentBundle = bundleRef.current
            const sameWork = currentBundle?.work?.id === entry.workId
            if (!sameWork) {
              const opened = await openWork(entry.workId, entry.chapterId || undefined, null, versionArg, null, null, {
                fromHistory: true, strictChapter: true, historyEntry: entry,
              })
              if (token !== navSeqRef.current) return { ok: false, stale: true }
              if (opened && typeof opened === 'object' && opened.missing) return { ok: false, missing: true }
              if (opened && typeof opened === 'object' && opened.error) return { ok: false, error: opened.error }
              if (!opened) return { ok: false }
            } else {
              if (screenRef.current !== 'work') {
                const returned = returnToWork({ fromHistory: true })
                if (!returned) return { ok: false }
              }
              if (entry.chapterId && selectedChapterRef.current !== entry.chapterId) {
                if (!(currentBundle.chapters || []).some(chapter => chapter.id === entry.chapterId)) return { ok: false, missing: true }
                const selected = await selectChapter({ target: { value: entry.chapterId } }, { fromHistory: true })
                if (token !== navSeqRef.current) return { ok: false, stale: true }
                if (selected && typeof selected === 'object' && selected.missing) return { ok: false, missing: true }
                if (selected && typeof selected === 'object' && selected.error) return { ok: false, error: selected.error }
                if (!selected) return { ok: false }
              } else if (entry.chapterId && targetBase && targetBase !== editorBaseKey(editorRef.current)) {
                const currentEditor = editorRef.current
                const dirtyCurrent = Boolean(currentEditor && currentEditor.text !== currentEditor.baseline)
                if (!dirtyCurrent) {
                  const opened = await openChapterFromTab(entry.chapterId, versionArg, { fromHistory: true })
                  if (token !== navSeqRef.current) return { ok: false, stale: true }
                  if (opened && typeof opened === 'object' && opened.missing) return { ok: false, missing: true }
                  if (opened && typeof opened === 'object' && opened.error) return { ok: false, error: opened.error }
                  if (!opened) return { ok: false }
                }
              }
            }
            if (token !== navSeqRef.current) return { ok: false, stale: true }
            if (bundleRef.current?.work?.id !== entry.workId) return { ok: false, missing: true }
            if (entry.chapterId && editorRef.current?.chapterId && editorRef.current.chapterId !== entry.chapterId) {
              return { ok: false, missing: true }
            }
            applyHistoryLocalState(entry)
            restoreHistoryEditorPosition(entry)
            return { ok: true }
          }
          const navigateHistory = async direction => {
            if (!isMain || navBusyRef.current) return false
            if (busy || chapterAddOpen) return false
            const delta = direction === 'back' ? -1 : 1
            const entries = navEntriesRef.current
            let targetIndex = navIndexRef.current + delta
            if (targetIndex < 0 || targetIndex >= entries.length) return false
            if (typeof railUiRef.current?.__leaveGuard === 'function'
              && !railUiRef.current.__leaveGuard(direction === 'back'
                ? '后退到该位置将放弃右栏未保存的修改。继续吗？'
                : '前进到该位置将放弃右栏未保存的修改。继续吗？')) return false
            const token = ++navSeqRef.current
            navBusyRef.current = true
            setNavPending(true)
            const from = captureNavigationLocation()
            syncCurrentHistory(from)
            let scanned = 0
            let skippedMissing = false
            try {
              historyReplayRef.current += 1
              while (targetIndex >= 0 && targetIndex < navEntriesRef.current.length && scanned < 24) {
                scanned += 1
                const targetEntry = navEntriesRef.current[targetIndex]
                const result = await applyHistoryEntry(targetEntry, token)
                if (token !== navSeqRef.current) return false
                if (result?.ok) {
                  navIndexRef.current = targetIndex
                  publishHistory()
                  if (skippedMissing) showNotice('info', '导航目标已不存在，已跳过这条记录。')
                  return true
                }
                if (result?.missing) {
                  skippedMissing = true
                  const currentIndex = navIndexRef.current
                  navEntriesRef.current.splice(targetIndex, 1)
                  if (targetIndex < currentIndex) navIndexRef.current = currentIndex - 1
                  publishHistory()
                  targetIndex = navIndexRef.current + delta
                  continue
                }
                if (result?.error) {
                  showError(result.error, direction === 'back' ? '后退' : '前进', '当前稿件与未保存草稿仍保留', '可稍后重试')
                }
                return false
              }
              if (skippedMissing) showNotice('info', '导航目标已不存在，已跳过这条记录。')
              return false
            } finally {
              historyReplayRef.current = Math.max(0, historyReplayRef.current - 1)
              navBusyRef.current = false
              setNavPending(false)
            }
          }
          const closeTopOverlay = () => {
            if (modal) {
              setModal(null)
              if (modal === 'import') setImportSeed(null)
              return true
            }
            if (searchOpen) {
              if (searchSettingsOpen) {
                setSearchSettingsOpen(false); setRecordingShortcut(false); setShortcutError('')
              } else closeSearch()
              return true
            }
            if (selectionMenu) { setSelectionMenu(null); return true }
            if (selectionRewrite) { setSelectionRewrite(null); return true }
            if (lookupState) { lookupSeqRef.current += 1; setLookupState(null); return true }
            if (handoffFallback) { closeHandoff(); return true }
            if (writerSheet) { setWriterSheet(null); return true }
            if (chapterAddOpen) return true
            if (railDrawer) { closeReferenceRail(); return true }
            return false
          }
          const historyOverlayOpen = () => Boolean(
            modal || searchOpen || selectionMenu || selectionRewrite || lookupState
            || handoffFallback || writerSheet || chapterAddOpen || railDrawer
          )
          const runHistoryAction = direction => {
            if (!isMain) return false
            if (closeTopOverlay()) return true
            const delta = direction === 'back' ? -1 : 1
            const targetIndex = navIndexRef.current + delta
            const entries = navEntriesRef.current
            if (targetIndex < 0 || targetIndex >= entries.length) return false
            if (busy || chapterAddOpen || navBusyRef.current) {
              if ((busy || chapterAddOpen) && !navBusyRef.current) showNotice('info', '当前操作还在进行，完成后可以继续后退或前进。')
              return true
            }
            navigateHistory(direction).catch(() => {})
            return true
          }
          const handleHistoryEvent = event => {
            if (!isMain || !event || event.defaultPrevented) return
            const root = rootRef.current
            const target = event.target
            const targetIsOutside = Boolean(
              target && root && typeof root.contains === 'function'
              && target !== window && (typeof document === 'undefined' || target !== document) && !root.contains(target)
            )
            if (event.type === 'keydown') {
              if (event.repeat || event.isComposing || composingRef.current || event.keyCode === 229 || event.getModifierState?.('AltGraph')) return
              if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
              const direction = event.key === 'ArrowLeft' ? 'back' : event.key === 'ArrowRight' ? 'forward' : ''
              if (!direction) return
              if (isTypingTarget(target) || targetIsOutside) return
              if (runHistoryAction(direction)) {
                event.preventDefault?.()
                event.stopPropagation?.()
              }
              return
            }
            if (!['mousedown', 'mouseup', 'auxclick'].includes(event.type)) return
            const button = Number(event.button)
            if (button !== 3 && button !== 4) return
            if (targetIsOutside) return
            if (composingRef.current) return
            const direction = button === 3 ? 'back' : 'forward'
            const delta = direction === 'back' ? -1 : 1
            const targetIndex = navIndexRef.current + delta
            const canAct = historyOverlayOpen() || (targetIndex >= 0 && targetIndex < navEntriesRef.current.length)
            if (!canAct) return
            if (event.type === 'mousedown') {
              event.preventDefault?.()
              event.stopPropagation?.()
              return
            }
            const now = Date.now()
            const last = mouseSideRef.current
            if (last && last.button === button && last.type !== event.type && now - last.at < 250) {
              event.preventDefault?.()
              event.stopPropagation?.()
              return
            }
            mouseSideRef.current = { type: event.type, button, at: now }
            if (runHistoryAction(direction)) {
              event.preventDefault?.()
              event.stopPropagation?.()
            }
          }
          historyEventRef.current = handleHistoryEvent
          useEffect(() => {
            if (!isMain || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
            const onKey = event => historyEventRef.current?.(event)
            const onMouse = event => historyEventRef.current?.(event)
            const onCompositionStart = () => { composingRef.current = true }
            const onCompositionEnd = () => { composingRef.current = false }
            window.addEventListener('keydown', onKey, true)
            window.addEventListener('mousedown', onMouse, true)
            window.addEventListener('mouseup', onMouse, true)
            window.addEventListener('auxclick', onMouse, true)
            window.addEventListener('compositionstart', onCompositionStart, true)
            window.addEventListener('compositionend', onCompositionEnd, true)
            return () => {
              window.removeEventListener('keydown', onKey, true)
              window.removeEventListener('mousedown', onMouse, true)
              window.removeEventListener('mouseup', onMouse, true)
              window.removeEventListener('auxclick', onMouse, true)
              window.removeEventListener('compositionstart', onCompositionStart, true)
              window.removeEventListener('compositionend', onCompositionEnd, true)
              composingRef.current = false
            }
          }, [isMain])
          const toggleLeft = () => {
            if (chapterAddOpen) return
            if (railDrawer === 'left') { closeReferenceRail(); return }
            if (focusActive || layout.leftDrawer) { saveReferencePosition(); setRailDrawer('left'); return }
            const next = !leftCollapsed
            setLeftCollapsed(next)
            updateUiPrefs({ leftCollapsed: next })
          }
          const toggleFocus = () => {
            const next = !focusMode
            saveReferencePosition()
            setRailDrawer(null); setImmersive(false)
            restoreReferencePosition()
            setFocusMode(next)
            updateUiPrefs({ focusMode: next })
            if (next) setWriterSheet(null)
          }
          const applyMetaBundle = next => {
            if (!next || !next.work || bundleRef.current?.work?.id !== next.work.id) return false
            bundleRef.current = next
            setBundle(next)
            return true
          }
          const toggleVolumeCollapsed = volumeId => {
            const workId = bundleRef.current?.work?.id
            if (!workId) return
            const current = new Set(Array.isArray(collapsedVolumes[workId]) ? collapsedVolumes[workId] : [])
            if (current.has(volumeId)) current.delete(volumeId)
            else current.add(volumeId)
            const next = { ...collapsedVolumes, [workId]: Array.from(current) }
            setCollapsedVolumes(next)
            updateUiPrefs({ collapsedVolumes: next })
          }
          const openVolumeOutline = async volume => {
            if (!volume) return
            if (outlinePicker === volume.id) { setOutlinePicker(null); return }
            setOutlinePicker(volume.id)
            const workId = bundleRef.current?.work?.id
            if (!workId) return
            setOutlineData({ workId, loading: true, error: '', volumes: [] })
            try {
              const result = await call('getBlueprint', { workId })
              if (bundleRef.current?.work?.id !== workId) return
              setOutlineData({ workId, loading: false, error: '', volumes: result.blueprint?.volumes || [] })
            } catch (error) {
              if (bundleRef.current?.work?.id !== workId) return
              setOutlineData({ workId, loading: false, error: messageOf(error), volumes: [] })
            }
          }
          const renameChapterRpc = async (chapterId, title) => {
            const workId = bundleRef.current?.work?.id
            if (!workId) throw new Error('没有打开的作品。')
            const next = await call('renameChapter', { workId, chapterId, title })
            if (!applyMetaBundle(next)) throw new Error('作品已切换，请重新操作。')
          }
          const saveChapterRename = async (chapterId, title) => {
            await renameChapterRpc(chapterId, title)
            setRenaming(null)
            showNotice('success', '章节已重命名；章节 ID、顺序和正文未变。')
          }
          const savePaperTitleRename = async (chapterId, title) => {
            await renameChapterRpc(chapterId, title)
            setRenaming(null)
            showNotice('success', '章节已重命名；章节 ID、顺序和正文未变。')
            try { editableApiRef.current?.focus() } catch {}
          }
          const saveVolumeRename = async (volumeId, title) => {
            const workId = bundleRef.current?.work?.id
            if (!workId) throw new Error('没有打开的作品。')
            const next = await call('updateVolume', { workId, volumeId, title })
            if (!applyMetaBundle(next)) throw new Error('作品已切换，请重新操作。')
            setRenaming(null)
            showNotice('success', '卷已重命名；所属章节与卷 ID 未变。')
          }
          const startChapterRename = chapter => {
            if (!chapter || busy || jobRunning || chapterAddOpen) return
            setContextMenu(null); setChapterMenu(null)
            setRenaming({ type: 'chapter', id: chapter.id })
          }
          const startVolumeRename = volume => {
            if (!volume || busy || jobRunning || chapterAddOpen) return
            setContextMenu(null); setVolumeDelete(null)
            setRenaming({ type: 'volume', id: volume.id })
          }
          const startPaperRename = chapter => {
            if (!chapter || busy || chapterAddOpen || chapter.id !== selectedChapterId) return
            setContextMenu(null)
            setRenaming({ type: 'paper', id: chapter.id })
          }
          const clearDragHoverTimer = () => {
            if (dragHoverTimerRef.current) {
              try { if (typeof clearTimeout === 'function') clearTimeout(dragHoverTimerRef.current) } catch {}
              dragHoverTimerRef.current = null
            }
          }
          const openContextMenu = (kind, id, clientX, clientY) => {
            const root = rootRef.current
            const rect = root && typeof root.getBoundingClientRect === 'function' ? root.getBoundingClientRect() : null
            const menuW = 220; const menuH = 300
            let cx = clientX; let cy = clientY
            if (rect && Number.isFinite(rect.left) && Number.isFinite(rect.top)) {
              cx = Math.min(Math.max(clientX - rect.left, 4), Math.max(4, rect.width - menuW - 4))
              cy = Math.min(Math.max(clientY - rect.top, 4), Math.max(4, rect.height - menuH - 4))
            }
            setContextMenu({ kind, id, x: cx, y: cy })
          }
          const openChapterMenuAt = (item, event) => {
            if (!item || busy || jobRunning || chapterAddOpen) return
            event?.preventDefault?.(); event?.stopPropagation?.()
            let x = event?.clientX; let y = event?.clientY
            if (!Number.isFinite(x) || !Number.isFinite(y)) {
              const rect = event?.currentTarget?.getBoundingClientRect?.()
              if (rect) { x = rect.left; y = rect.bottom + 2 }
            }
            openContextMenu('chapter', item.id, Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0)
          }
          const openVolumeMenuAt = (volume, event) => {
            if (!volume || busy || jobRunning || chapterAddOpen) return
            event?.preventDefault?.(); event?.stopPropagation?.()
            let x = event?.clientX; let y = event?.clientY
            if (!Number.isFinite(x) || !Number.isFinite(y)) {
              const rect = event?.currentTarget?.getBoundingClientRect?.()
              if (rect) { x = rect.left; y = rect.bottom + 2 }
            }
            openContextMenu('volume', volume.id, Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0)
          }
          const openChapterConfirm = chapter => {
            if (!chapter) return
            setContextMenu(null); setChapterMenu(null)
            setConfirmDialog({
              title: '移入回收站',
              message: `把《${chapter.title}》移入回收站？正文、所有历史版本、导入原文位置、章纲与学习出处都会保留，可随时从目录下方“回收站”恢复；不会永久删除。`,
              actions: [
                { label: '取消', onPick: () => setConfirmDialog(null) },
                { label: '移入回收站', danger: true, onPick: () => { setConfirmDialog(null); performTrashChapter(chapter) } },
              ],
            })
          }
          const openVolumeConfirm = (volume, chapterCount) => {
            if (!volume) return
            setContextMenu(null); setVolumeDelete(null)
            setConfirmDialog({
              title: `删除卷《${volume.title}》`,
              message: '正式卷纲计划不会被删除。',
              actions: [
                { label: '取消', onPick: () => setConfirmDialog(null) },
                { label: chapterCount ? '仅删卷，章节移到未分卷' : '仅删除空卷', onPick: () => { setConfirmDialog(null); performTrashVolume(volume, 'keep') } },
                { label: chapterCount ? '卷和章节一起移入回收站' : '卷移入回收站', danger: true, onPick: () => { setConfirmDialog(null); performTrashVolume(volume, 'trash') } },
              ],
            })
          }
          const openAddChapter = (afterOpen = false) => {
            if (afterOpen !== true && (busy || jobRunning || chapterAddOpen)) return
            setNotice(null)
            setInsertTarget(null); setChapterMenu(null)
            saveReferencePosition(); persistReadingPositionNow(); persistEditorScratch()
            if (!isMain) { setModal('addChapter'); return }
            setImmersive(false); setWorkTab('write'); setAddKind('chapter'); setChapterAddOpen(true)
            if (afterOpen === true || !leftVisible || focusActive) setRailDrawer('left')
          }
          const openAddChapterInVolume = volume => {
            if (!volume || busy || jobRunning || chapterAddOpen) return
            setNotice(null)
            setInsertTarget(null); setChapterMenu(null); setContextMenu(null)
            saveReferencePosition(); persistReadingPositionNow(); persistEditorScratch()
            setSelectedVolumeId(volume.id)
            if (!isMain) { setModal('addChapter'); return }
            setImmersive(false); setWorkTab('write'); setAddKind('chapter'); setChapterAddOpen(true)
            if (!leftVisible || focusActive) setRailDrawer('left')
          }
          const openAddVolume = () => {
            if (busy || jobRunning || chapterAddOpen) return
            setNotice(null)
            setInsertTarget(null); setChapterMenu(null)
            saveReferencePosition(); persistReadingPositionNow(); persistEditorScratch()
            if (!isMain) return
            setImmersive(false); setWorkTab('write'); setAddKind('volume'); setChapterAddOpen(true)
            if (!leftVisible || focusActive) setRailDrawer('left')
          }
          const cancelAddChapter = () => {
            setChapterAddOpen(false)
            setAddKind(null)
            setInsertTarget(null)
            setRailDrawer(null)
            restoreReferencePosition()
          }
          const acceptAddedChapter = next => {
            if (bundleRef.current?.work?.id !== next.work.id) return
            const guard = beginEditorRequest()
            const cid = next.work.selectedChapterId
            bundleRef.current = next; setBundle(next); focusChapter(cid)
            const created = (next.chapters || []).find(item => item.id === cid)
            setSelectedVolumeId(created ? (created.volumeId || created.volume?.id || null) : null)
            setJob(null); setVersionConflict(null); setWriterSheet(null)
            setSelectionMenu(null); setLookupState(null); setHandoffFallback(null); lookupSeqRef.current += 1
            const empty = { chapterId: cid, source: 'empty', versionId: null, text: '', baseline: '' }
            editorRef.current = empty; setEditor(empty)
            markEditorReady(cid)
            focusNewChapterRef.current = true
            setChapterAddOpen(false); setAddKind(null); setRailDrawer(null); setWorkTab('write')
            setInsertTarget(null); setChapterMenu(null)
            scheduleEditorScratch(); showNotice('success', '新章节已添加。')
            finishEditorRequest(guard)
          }
          const acceptAddedVolume = next => {
            if (bundleRef.current?.work?.id !== next.work.id) return
            bundleRef.current = next; setBundle(next)
            const added = next.addedVolume || (next.volumes || [])[(next.volumes || []).length - 1]
            if (added?.id) setSelectedVolumeId(added.id)
            setChapterAddOpen(false); setAddKind(null); setRailDrawer(null)
            restoreReferencePosition()
            showNotice('success', added?.title ? `新卷“${added.title}”已添加并选中；正文没有改动。` : '新卷已添加。')
          }
          const openInsertChapter = (chapter, side) => {
            if (!isMain || busy || jobRunning || chapterAddOpen || !chapter) return
            setNotice(null)
            saveReferencePosition(); persistReadingPositionNow(); persistEditorScratch()
            setImmersive(false); setWorkTab('write')
            setInsertTarget({ anchorId: chapter.id, side, volumeId: chapter.volumeId || chapter.volume?.id || null, title: chapter.title })
            setSelectedVolumeId(chapter.volumeId || chapter.volume?.id || null)
            setAddKind('chapter'); setChapterAddOpen(true); setChapterMenu(null); setVolumeDelete(null)
            if (!leftVisible || focusActive) setRailDrawer('left')
          }
          const performMoveChapter = async (chapterId, target, successText = '章节顺序已更新') => {
            if (!bundleRef.current || busy || jobRunning || chapterAddOpen) return
            setBusy(true); setNotice(null)
            try {
              persistCurrentDraft(); persistEditorScratch()
              const next = await call('moveChapter', { workId: bundleRef.current.work.id, chapterId, ...target })
              if (!applyMetaBundle(next)) return
              const moved = (next.chapters || []).find(item => item.id === chapterId)
              if (chapterId === selectedChapterId && moved) setSelectedVolumeId(moved.volumeId || moved.volume?.id || null)
              setChapterMenu(null); setDragTarget(null); dragInfoRef.current = null
              showNotice('success', `${successText}；章节 ID、正文与历史版本未变。`)
            } catch (error) {
              showError(error, '移动章节或卷', '章节顺序、正文与版本没有改动', '请先停止正在进行的生成或处理批次后重试')
            } finally { setBusy(false); dragInfoRef.current = null }
          }
          const performMoveVolume = async (volumeId, target, successText = '卷顺序已更新') => {
            if (!bundleRef.current || busy || jobRunning || chapterAddOpen) return
            setBusy(true); setNotice(null)
            try {
              persistCurrentDraft(); persistEditorScratch()
              const next = await call('moveVolume', { workId: bundleRef.current.work.id, volumeId, ...target })
              if (!applyMetaBundle(next)) return
              setVolumeDelete(null); setDragTarget(null); dragInfoRef.current = null
              showNotice('success', `${successText}；卷 ID、卷内章节与折叠状态随卷保留。`)
            } catch (error) {
              showError(error, '移动卷', '卷顺序、章节与版本没有改动', '请先停止正在进行的生成或处理批次后重试')
            } finally { setBusy(false); dragInfoRef.current = null }
          }
          const performTrashChapter = async chapter => {
            if (!chapter || !bundleRef.current || busy || jobRunning || chapterAddOpen) return
            const workId = bundleRef.current.work.id
            setBusy(true); setNotice(null)
            try {
              persistCurrentDraft(); persistReadingPositionNow(); persistEditorScratch()
              const next = await call('trashChapter', { workId, chapterId: chapter.id })
              const removedCurrent = editorRef.current.chapterId === chapter.id
              setChapterMenu(null); setTrashOpen(true)
              if (removedCurrent) await useBundle(next, next.work.selectedChapterId || undefined)
              else if (!applyMetaBundle(next)) return
              showNotice('success', '章节已移入回收站；正文、版本、章纲与学习出处保留，可在目录下方“回收站”恢复。')
            } catch (error) {
              showError(error, '移入回收站', '章节、正文、版本和草稿没有改动', '请先停止正在进行的生成或处理批次后重试')
            } finally { setBusy(false) }
          }
          const performTrashVolume = async (volume, chapterAction) => {
            if (!volume || !bundleRef.current || busy || jobRunning || chapterAddOpen) return
            const workId = bundleRef.current.work.id
            const affectedIds = new Set((bundleRef.current.chapters || [])
              .filter(item => (item.volumeId || item.volume?.id) === volume.id).map(item => item.id))
            setBusy(true); setNotice(null)
            try {
              persistCurrentDraft(); persistReadingPositionNow(); persistEditorScratch()
              const next = await call('trashVolume', { workId, volumeId: volume.id, chapterAction })
              const removedCurrent = chapterAction === 'trash' && affectedIds.has(editorRef.current.chapterId)
              setVolumeDelete(null); setTrashOpen(true); setChapterMenu(null)
              if (removedCurrent) await useBundle(next, next.work.selectedChapterId || undefined)
              else if (!applyMetaBundle(next)) return
              setSelectedVolumeId(prev => (next.volumes || []).some(item => item.id === prev) ? prev : null)
              showNotice('success', chapterAction === 'keep'
                ? '卷已移入回收站；卷内章节保留在「未分卷」，章节 ID、正文与版本未变。恢复卷不会自动带回这些章节。'
                : '卷与卷内章节已一起移入回收站；正文、版本、章纲与学习出处保留，可随时恢复。')
            } catch (error) {
              showError(error, '移入回收站', '卷、章节、正文和版本没有改动', '请先停止正在进行的生成或处理批次后重试')
            } finally { setBusy(false) }
          }
          const performRestoreTrash = async entry => {
            if (!entry || !bundleRef.current || busy || jobRunning || chapterAddOpen) return
            const workId = bundleRef.current.work.id
            setBusy(true); setNotice(null)
            try {
              persistCurrentDraft(); persistEditorScratch()
              const beforeSelected = selectedChapterId
              const next = await call('restoreTrash', { workId, trashId: entry.trashId })
              if (!beforeSelected) await useBundle(next, next.work.selectedChapterId || undefined)
              else if (!applyMetaBundle(next)) return
              showNotice('success', entry.kind === 'volume'
                ? `卷《${entry.title}》已恢复${entry.chapterAction === 'keep' ? '；此前移到未分卷的章节不会自动归回。' : '，卷内章节按原 ID 与顺序一并恢复。'}`
                : `章节《${entry.title}》已恢复；章节 ID、正文、历史版本、章纲和原卷归属保留。`)
            } catch (error) {
              showError(error, '从回收站恢复', '回收站条目与当前正文没有改动', '请先停止正在进行的生成或处理批次后重试')
            } finally { setBusy(false) }
          }
          const readDragPayload = event => {
            let payload = dragInfoRef.current
            try {
              const raw = event?.dataTransfer?.getData?.('text/plain') || ''
              if (raw) {
                const parsed = JSON.parse(raw)
                if (parsed && typeof parsed === 'object' && parsed.type && parsed.id) payload = parsed
              }
            } catch {}
            return payload && typeof payload === 'object' ? payload : null
          }
          const startDrag = (event, payload) => {
            dragInfoRef.current = payload
            setDraggingItem(payload && typeof payload === 'object' ? { type: payload.type, id: payload.id } : null)
            try {
              if (event.dataTransfer) {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', JSON.stringify(payload))
              }
            } catch {}
            event.stopPropagation?.()
          }
          const endDrag = () => {
            dragInfoRef.current = null
            setDragTarget(null)
            setDraggingItem(null)
            clearDragHoverTimer()
          }
          const dropPosition = (event, node) => {
            const rect = node?.getBoundingClientRect?.()
            if (rect && rect.height > 0 && Number.isFinite(event?.clientY)) {
              return event.clientY > rect.top + rect.height / 2 ? 'after' : 'before'
            }
            return 'before'
          }
          const handleChapterDragOver = (event, item) => {
            const payload = readDragPayload(event)
            if (!payload || payload.type !== 'chapter' || payload.id === item.id) return
            event.preventDefault(); event.stopPropagation?.()
            const position = dropPosition(event, event.currentTarget)
            setDragTarget({ type: 'chapter', id: item.id, position })
            try { if (event.dataTransfer) event.dataTransfer.dropEffect = 'move' } catch {}
          }
          const handleChapterDrop = async (event, item) => {
            const payload = readDragPayload(event)
            const position = dropPosition(event, event.currentTarget)
            event.preventDefault(); event.stopPropagation?.()
            endDrag()
            if (payload?.type === 'chapter' && payload.id && payload.id !== item.id) {
              const volumeId = item.volumeId || item.volume?.id || null
              const target = position === 'after'
                ? { volumeId, afterChapterId: item.id }
                : { volumeId, beforeChapterId: item.id }
              await performMoveChapter(payload.id, target, '已拖动调整章节顺序')
            }
          }
          const scheduleGroupExpand = volume => {
            clearDragHoverTimer()
            if (!volume) return
            const workId = bundleRef.current?.work?.id
            const collapsedRaw = collapsedVolumes[workId]
            const collapsedList = Array.isArray(collapsedRaw) ? collapsedRaw : EMPTY_RAIL_LIST
            if (!collapsedList.includes(volume.id)) return
            dragHoverTimerRef.current = setTimeout(() => {
              dragHoverTimerRef.current = null
              if (collapsedVolumes[bundleRef.current?.work?.id]?.includes?.(volume.id)) toggleVolumeCollapsed(volume.id)
            }, 450)
          }
          const handleGroupDragOver = (event, volume) => {
            const payload = readDragPayload(event)
            if (!payload) return
            if (payload.type === 'chapter') {
              event.preventDefault()
              setDragTarget({ type: 'group', id: volume?.id || 'none' })
              if (volume) scheduleGroupExpand(volume)
            } else if (payload.type === 'volume' && volume && payload.id !== volume.id) {
              event.preventDefault()
              setDragTarget({ type: 'volume', id: volume.id })
            }
          }
          const handleGroupDragLeave = () => {
            clearDragHoverTimer()
          }
          const handleGroupDrop = async (event, volume) => {
            const payload = readDragPayload(event)
            event.preventDefault(); event.stopPropagation?.()
            const head = event?.currentTarget?.querySelector?.('.nw-volume-head') || event?.currentTarget
            const position = dropPosition(event, head)
            clearDragHoverTimer()
            endDrag()
            if (payload?.type === 'chapter' && payload.id) {
              await performMoveChapter(payload.id, { volumeId: volume?.id || null }, volume ? `已移动到《${volume.title}》` : '已移动到未分卷')
            } else if (payload?.type === 'volume' && payload.id && volume && payload.id !== volume.id) {
              const target = position === 'after' ? { afterVolumeId: volume.id } : { beforeVolumeId: volume.id }
              await performMoveVolume(payload.id, target, '已拖动调整卷顺序')
            }
          }
          useEffect(() => () => clearDragHoverTimer(), [])
          useEffect(() => {
            if (busy || !focusNewChapterRef.current) return
            focusNewChapterRef.current = false
            const run = () => { editableApiRef.current?.focus(); if (editorScrollRef.current) editorScrollRef.current.scrollTop = 0 }
            const timer = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : setTimeout(run, 0)
            return () => { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(timer); else clearTimeout(timer) }
          }, [busy, editor.chapterId])
          const openGoal = () => {
            if (chapterAddOpen) return
            if (!isMain) { setModal('goal'); return }
            openDockTool('goal', { toggle: false })
            setGoalFocusRequested(true)
          }
          useEffect(() => {
            if (!goalFocusRequested || !infoVisible || !goalInputRef.current) return
            goalInputRef.current.scrollIntoView?.({ block: 'nearest' })
            goalInputRef.current.focus()
            setGoalFocusRequested(false)
          }, [goalFocusRequested, infoVisible, selectedChapterId])
          const updateReader = patch => {
            const latest = normalizeReader(readUiPrefs().reader)
            const next = normalizeReader({ ...latest, ...patch })
            const nextPrefs = writeUiPrefs({ reader: next })
            prefsRef.current = nextPrefs
            setPrefs(nextPrefs)
            setReader(next)
            window.dispatchEvent?.(new Event('novel-workshop:appearance'))
          }
          const updateReplaceForm = patch => {
            setReplaceForm(prev => ({ ...prev, ...patch }))
            setReplacePreview(null)
            setReplaceError('')
          }
          const openFormatSheet = () => {
            if (!selectedChapter) return
            const ed = editor && editor.chapterId ? editor : editorRef.current
            setNotice(null); setSelectionMenu(null)
            setFormatPreviewBase({
              workId: bundleRef.current?.work?.id || '',
              chapterId: ed.chapterId || selectedChapter.id,
              text: ed.text,
            })
            setFormatTab('after')
            setFormatStaleNotice('')
            setWriterSheet('format')
          }
          const openReplaceSheet = () => {
            if (!selectedChapter) return
            setNotice(null); setSelectionMenu(null)
            setReplaceForm({ query: '', replacement: '', scope: 'chapter', caseSensitive: true })
            setReplacePreview(null); setReplaceError(''); setReplaceBusy(false)
            setWriterSheet('replace')
          }
          const openFindBar = () => {
            if (!selectedChapter) return
            setNotice(null); setSelectionMenu(null); setWriterSheet(null)
            setFindBar(prev => ({ ...prev, open: true }))
          }
          const closeFindBar = () => {
            setFindBar(prev => ({ ...prev, open: false }))
            try { editableApiRef.current?.focus?.() } catch {}
          }
          const toggleFindBar = () => {
            if (findBar.open) closeFindBar()
            else openFindBar()
          }
          const findSelectMatch = match => {
            const api = editableApiRef.current
            const text = editorRef.current?.text || ''
            if (!match || !api) return
            const selection = selectionRangeFromQuote(text, match.index, match.length)
            if (selection) api.setSelection?.(selection)
            api.focus?.()
            try {
              const sel = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null
              if (sel && sel.rangeCount) {
                const rect = sel.getRangeAt(0).getBoundingClientRect()
                const scroll = editorScrollRef.current
                if (scroll && rect && rect.top !== 0 && typeof scroll.getBoundingClientRect === 'function') {
                  const top = rect.top - scroll.getBoundingClientRect().top + scroll.scrollTop
                  scroll.scrollTop = Math.max(0, top - 80)
                }
              }
            } catch {}
          }
          const jumpFindMatch = delta => {
            const text = editorRef.current?.text || ''
            const matches = literalMatches(text, findBar.query, findBar.caseSensitive)
            if (!matches.length) return
            const index = (Math.max(0, findBar.index) + delta + matches.length) % matches.length
            setFindBar(prev => ({ ...prev, index }))
            findSelectMatch(matches[index])
          }
          const findReplaceOne = () => {
            const text = editorRef.current?.text || ''
            const matches = literalMatches(text, findBar.query, findBar.caseSensitive)
            if (!matches.length) return
            const index = Math.min(Math.max(findBar.index, 0), matches.length - 1)
            const match = matches[index]
            const after = text.slice(0, match.index) + findBar.replacement + text.slice(match.index + match.length)
            const selection = selectionRangeFromQuote(after, match.index, findBar.replacement.length)
              || collapsedRangeFromOffset(after, match.index)
            if (applyProgrammaticText(after, { selection })) {
              setFindBar(prev => ({ ...prev, index: Math.min(index, Math.max(0, literalMatches(after, prev.query, prev.caseSensitive).length - 1)) }))
            }
          }
          const findReplaceAll = () => {
            const text = editorRef.current?.text || ''
            const matches = literalMatches(text, findBar.query, findBar.caseSensitive)
            if (!matches.length) return
            const after = replaceLiteral(text, findBar.query, findBar.replacement, findBar.caseSensitive)
            if (after === text) return
            const first = matches[0]
            const selection = first
              ? (selectionRangeFromQuote(after, first.index, findBar.replacement.length) || collapsedRangeFromOffset(after, first.index))
              : collapsedRangeFromOffset(after, 0)
            applyProgrammaticText(after, { selection })
            setFindBar(prev => ({ ...prev, index: 0 }))
          }
          const openReplaceSheetFromFind = () => {
            closeFindBar()
            openReplaceSheet()
          }
          const openNameSheet = (chapter = selectedChapter) => {
            const target = chapter || selectedChapter
            if (!target) return
            const seed = target.title || ''
            setNotice(null); setSelectionMenu(null)
            setNameForm({ surname: '', style: '中性', seed, candidates: localNameCandidates(seed, '', '中性', 8), chosen: '', chapterId: target.id })
            setWriterSheet('name')
          }
          const refreshNameCandidates = () => {
            setNameForm(prev => {
              const target = (bundleRef.current?.chapters || []).find(item => item.id === (prev.chapterId || selectedChapter?.id)) || selectedChapter
              return {
                ...prev,
                candidates: localNameCandidates(prev.seed || target?.title || '', prev.surname, prev.style, 8),
                chosen: '',
              }
            })
          }
          const copyChosenName = async () => {
            const value = nameForm.chosen.trim()
            if (!value) return
            const ok = await copyTextToClipboard(value)
            showNotice(ok ? 'success' : 'error', ok ? `已复制名字「${value}」。` : '复制失败，可手动选中名字后复制。')
          }
          const applyChosenName = async () => {
            const title = nameForm.chosen.trim()
            const workId = bundleRef.current?.work?.id
            const targetId = nameForm.chapterId || selectedChapter?.id
            const target = (bundleRef.current?.chapters || []).find(item => item.id === targetId) || selectedChapter
            if (!workId || !target || !title) return
            setBusy(true)
            try {
              const next = await call('renameChapter', { workId, chapterId: target.id, title })
              if (!applyMetaBundle(next)) return
              setWriterSheet(null)
              showNotice('success', `章节标题已改为「${title}」；正文未改动，名字由你手动选用。`)
            } catch (error) {
              showError(error, '修改章节标题', '原名和正文都没有改动', '可稍后重试')
            } finally { setBusy(false) }
          }
          const runReplacePreview = async () => {
            const form = replaceForm
            const workId = bundleRef.current?.work?.id
            if (!form.query.trim()) {
              setReplaceError('请输入要查找的文字。')
              setReplacePreview(null)
              return
            }
            if (!workId) return
            setReplaceBusy(true); setReplaceError('')
            try {
              if (form.scope === 'chapter') {
                const ed = editorRef.current
                if (!ed.chapterId) throw new Error('当前没有可替换的章节正文。')
                const result = buildChapterReplacePreview(ed.text, form.query, form.replacement, form.caseSensitive)
                setReplacePreview({
                  ...result,
                  chapterId: ed.chapterId,
                  title: selectedChapter?.title || ed.chapterId,
                  query: form.query, replacement: form.replacement, caseSensitive: form.caseSensitive,
                })
              } else {
                const result = await call('previewWorkReplace', {
                  workId, query: form.query, replacement: form.replacement, caseSensitive: form.caseSensitive,
                })
                if (bundleRef.current?.work?.id !== workId) return
                setReplacePreview(result)
              }
            } catch (error) {
              setReplaceError(messageOf(error))
              setReplacePreview(null)
            } finally { setReplaceBusy(false) }
          }
          const applyFormatPreview = () => {
            const ed = editorRef.current
            const workId = bundleRef.current?.work?.id || ''
            const result = formatNovelText(ed.text)
            const shown = formatShownRef.current
            if (!shown || shown.workId !== workId || shown.chapterId !== ed.chapterId || shown.after !== result.after) {
              setFormatPreviewBase({ workId, chapterId: ed.chapterId, text: ed.text })
              setFormatTab('after')
              setFormatStaleNotice(FORMAT_REFRESH_NOTICE)
              return
            }
            if (!result.changed) {
              showNotice('info', '正文已经整齐，无需排版。')
              return
            }
            if (!applyProgrammaticText(result.after)) return
            setWriterSheet(null)
            setFormatPreviewBase(null)
            setFormatStaleNotice('')
            showNotice('success', `已应用一键排版：${formatSummaryLine(result).replace(' · 仅当前章草稿', '')}。可用“撤销”返回；保存后才新建版本。`)
          }
          const applyReplaceFromPreview = async () => {
            const form = replaceForm
            const preview = replacePreview
            const workId = bundleRef.current?.work?.id
            if (!workId || !preview || preview.totalMatches === 0) return
            setReplaceBusy(true); setReplaceError('')
            try {
              if (form.scope === 'chapter') {
                const ed = editorRef.current
                if (!ed.chapterId || ed.chapterId !== preview.chapterId) {
                  setReplaceError('当前章节已变化，请重新预览。')
                  setReplacePreview(null)
                  return
                }
                const after = replaceLiteral(ed.text, form.query, form.replacement, form.caseSensitive)
                if (after === ed.text) {
                  setReplaceError('当前草稿已变化或没有命中，请重新预览。')
                  setReplacePreview(null)
                  return
                }
                const first = literalMatches(ed.text, form.query, form.caseSensitive)[0]
                const selection = first
                  ? (form.replacement.length
                      ? selectionRangeFromQuote(after, first.index, form.replacement.length)
                      : collapsedRangeFromOffset(after, first.index))
                  : null
                applyProgrammaticText(after, { selection: selection || { startBlock: 0, startOffset: 0, endBlock: 0, endOffset: 0, collapsed: true } })
                setWriterSheet(null)
                setReplacePreview(null)
                showNotice('success', `已替换当前草稿 ${preview.totalMatches} 处；可点“撤销”返回，保存后才新建版本，不改原文与历史。`)
                return
              }
              const result = await call('applyWorkReplace', {
                workId, query: form.query, replacement: form.replacement, caseSensitive: form.caseSensitive,
                expected: {
                  totalMatches: preview.totalMatches,
                  chapters: (preview.chapters || []).map(item => ({
                    chapterId: item.chapterId, count: item.count, versionId: item.versionId || null, source: item.source,
                  })),
                },
              })
              const nextBundle = await call('getWork', { workId })
              bundleRef.current = nextBundle
              setBundle(nextBundle)
              const ed = editorRef.current
              const currentApplied = (result.applied || []).find(item => item.chapterId === ed.chapterId)
              const keptDraft = Boolean(currentApplied && ed.text !== ed.baseline)
              if (currentApplied) {
                if (!keptDraft) {
                  await loadText(workId, ed.chapterId, currentApplied.versionId, { ignoreDraft: true, forceLatest: true })
                } else {
                  setVersionConflict({
                    reason: 'external-live', chapterId: ed.chapterId,
                latestVersionId: currentApplied.versionId, latestSource: 'version', latestLabel: nwVersionDisplayName(currentApplied.versionId, null),
                  })
                }
              }
              setReplacePreview(null)
              setWriterSheet(null)
              showNotice('success', `已替换 ${result.totalChapters} 章、${result.totalMatches} 处，并将受影响章节逐章保存为不可变新版本；导入原文、旧版本和其他章的未保存草稿都保留。${keptDraft ? '当前章的未保存草稿没有改动，请在上方选择如何处理新版本。' : ''}`)
            } catch (error) {
              const message = messageOf(error)
              setReplaceError(message)
              if (/预览|命中|变化/.test(message)) setReplacePreview(null)
              showNotice('error', `替换未应用：${message}`)
            } finally { setReplaceBusy(false) }
          }
          const toggleSplit = () => {
            if (!selectedChapterRef.current) return
            if (split.open) {
              setSplit(prev => ({ ...prev, open: false }))
              return
            }
            const chapters = bundleRef.current?.chapters || []
            const ed = editorRef.current
            const other = chapters.find(item => item.id !== ed.chapterId)
              || chapters.find(item => item.id === ed.chapterId)
              || chapters[0]
            if (!other) {
              showNotice('info', '还没有可对照的章节。')
              return
            }
            const keepChapter = split.chapterId && chapters.some(item => item.id === split.chapterId)
            setNotice(null); setSelectionMenu(null); setWriterSheet(null)
            setSplit(prev => ({
              ...prev, open: true,
              chapterId: keepChapter ? prev.chapterId : other.id,
              versionKey: keepChapter ? prev.versionKey : 'selected',
              query: keepChapter ? prev.query : '',
            }))
            setSplitMatchIndex(0)
            if (railDrawer) setRailDrawer(null)
            setImmersive(false)
            if (!focusActive && !infoCollapsed) {
              setInfoCollapsed(true)
              updateUiPrefs({ infoCollapsed: true })
            }
          }
          const changeSplitSource = patch => {
            setSplit(prev => ({ ...prev, ...patch }))
            setSplitMatchIndex(0)
            if (splitScrollRef.current) splitScrollRef.current.scrollTop = 0
          }
          const closeSearch = () => {
            setSearchOpen(false)
            setSearchQuery('')
            setSearchCursor(0)
            setSearchSettingsOpen(false)
            setRecordingShortcut(false)
            setShortcutError('')
          }
          const openSearch = (settings = false) => {
            setSearchQuery('')
            setSearchCursor(0)
            setSearchSettingsOpen(Boolean(settings))
            setRecordingShortcut(false)
            setShortcutError('')
            setSearchOpen(true)
          }
          // 临时进入学徒只切换视图，不离开当前作品，也不清理草稿与会话。
          const enterApprentice = (options = {}) => {
            const suppressHistory = options?.fromHistory === true || options?.suppressHistory === true || historyReplayRef.current > 0
            const from = suppressHistory ? null : beginHistoryJump()
            if (bundleRef.current) {
              persistCurrentDraft()
              persistReadingPositionNow()
            }
            setNotice(null)
            setModal(null)
            closeSearch()
            setView('apprentice')
            if (!suppressHistory) commitHistoryJump(from, options?.historyMeta)
            return true
          }
          const applyWorkFeature = (item, afterOpen = false) => {
            const action = item?.action || {}
            if (action.type === 'work-tab') {
              setWorkTab(action.tab || 'write')
              if (action.sheet === 'name') openNameSheet(selectedChapter)
              else setWriterSheet(action.sheet || null)
              setModal(null)
            } else if (action.type === 'work-modal') {
              if (action.modal === 'goal') openGoal()
              else if (action.modal === 'addChapter') openAddChapter(afterOpen)
              else setModal(action.modal)
            } else if (action.type === 'toggle-focus') {
              toggleFocus()
            } else if (action.type === 'toggle-split') {
              setWorkTab('write')
              setModal(null)
              toggleSplit()
            } else if (action.type === 'dock-tool') {
              setModal(null)
              setWorkTab('write')
              openDockTool(action.tool, { toggle: false })
            }
          }
          const runFeature = async (item, options = {}) => {
            const action = item?.action || {}
            if (action.type === 'shortcut-settings') {
              setSearchSettingsOpen(true)
              setRecordingShortcut(false)
              setShortcutError('')
              return
            }
            closeSearch()
            setNotice(null)
            if (action.type === 'appearance') { setWriterSheet('settings'); return }
            if (action.type === 'view') {
              if (action.view === 'tasks') {
                goStudioSection('tasks', options)
                return
              }
              if (action.view === 'apprentice') { enterApprentice(options); return }
              goStudioSection(action.view, options)
              return
            }
            if (action.type === 'modal') { setModal(action.modal); return }
            if (action.type === 'import') { openImport(action.purpose); return }
            if (action.type === 'work-tab' || action.type === 'work-modal' || action.type === 'toggle-focus' || action.type === 'toggle-split' || action.type === 'dock-tool') {
              if (bundle) {
                const before = { view: screenRef.current, tab: workTabRef.current, tool: activeToolRef.current }
                const from = beginHistoryJump()
                setView('work')
                applyWorkFeature(item)
                if (before.view !== screenRef.current || before.tab !== workTabRef.current || before.tool !== activeToolRef.current) {
                  commitHistoryJump(from, options?.historyMeta)
                }
                return
              }
              const lastWork = works.find(work => work.id === prefsRef.current.lastWorkId) || works[0]
              if (!lastWork) {
                setView('works')
                showNotice('info', `先新建或打开一部作品，再使用「${item.title}」。`)
                return
              }
              await openWork(lastWork.id, undefined, item, undefined, null, null, options)
            }
          }
          const runSearchItem = item => {
            if (!item) return
            const historyMeta = { searchQuery: searchQuery.trim() }
            if (item.kind === 'work') { closeSearch(); openWork(item.work.id, undefined, null, undefined, null, null, { historyMeta }); return }
            if (item.kind === 'chapter') { closeSearch(); openChapterFromTab(item.chapter.id, undefined, { historyMeta }); return }
            if (item.kind === 'feature') { runFeature(item.feature, { historyMeta }) }
          }
          useEffect(() => {
            if (!isMain) return undefined
            const onKeyDown = event => {
              if (recordingShortcut) {
                if (event.key === 'Escape') { setRecordingShortcut(false); setShortcutError(''); return }
                if (['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'Tab'].includes(event.key)) return
                event.preventDefault(); event.stopPropagation()
                const key = String(event.key || '')
                const isLetter = /^[a-z0-9]$/i.test(key)
                const isFunctionKey = /^F([1-9]|1[0-2])$/i.test(key)
                if ((!isLetter && !isFunctionKey) || (!isFunctionKey && !(event.ctrlKey || event.metaKey || event.altKey))) {
                  setShortcutError('请按 Ctrl / Alt / Command 加一个字母，或单按 F1–F12。')
                  return
                }
                const next = normalizeShortcut({ enabled: true, ctrl: event.ctrlKey, meta: event.metaKey, alt: event.altKey, shift: event.shiftKey, key })
                const saved = updateUiPrefs({ shortcut: next })
                setShortcut(normalizeShortcut(saved.shortcut))
                setRecordingShortcut(false)
                setShortcutError('')
                return
              }
              const typing = isTypingTarget(event.target) && event.target !== searchInputRef.current
              const findShortcut = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && String(event.key || '').toLowerCase() === 'f'
              if (findShortcut && !typing) {
                event.preventDefault(); event.stopPropagation()
                if (bundle && view === 'work' && workTab === 'write') openFindBar()
                else if (searchOpen) closeSearch()
                return
              }
              if (findBar.open && event.key === 'Escape') {
                event.preventDefault(); event.stopPropagation()
                closeFindBar()
                return
              }
              if (eventHasShortcut(event, shortcut) && !typing) {
                event.preventDefault(); event.stopPropagation()
                if (searchOpen) closeSearch()
                else openSearch(false)
                return
              }
              if (!searchOpen) return
              if (event.key === 'Escape') {
                event.preventDefault()
                if (searchSettingsOpen) {
                  setSearchSettingsOpen(false); setRecordingShortcut(false); setShortcutError('')
                } else closeSearch()
                return
              }
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                if (!searchResults.length) return
                event.preventDefault()
                setSearchCursor(prev => {
                  const delta = event.key === 'ArrowDown' ? 1 : -1
                  return (prev + delta + searchResults.length) % searchResults.length
                })
                return
              }
              if (event.key === 'Enter') {
                const item = searchResults[searchCursor]
                if (item) { event.preventDefault(); runSearchItem(item) }
              }
            }
            window.addEventListener('keydown', onKeyDown)
            return () => window.removeEventListener('keydown', onKeyDown)
          }, [isMain, recordingShortcut, shortcut, searchOpen, searchSettingsOpen, searchResults, searchCursor, hiddenTabs, works, bundle, view, dirty, shortcutError, workTab, findBar.open])
          useEffect(() => { setSearchCursor(0) }, [searchQuery])
          useEffect(() => {
            if (!searchOpen || !isMain) return undefined
            const timer = setTimeout(() => { if (searchInputRef.current?.focus) searchInputRef.current.focus() }, 0)
            return () => clearTimeout(timer)
          }, [searchOpen, isMain])
          useEffect(() => {
            if (!findBar.open || !isMain) return undefined
            const timer = setTimeout(() => { if (findInputRef.current?.focus) findInputRef.current.focus() }, 0)
            return () => clearTimeout(timer)
          }, [findBar.open, isMain])
          useEffect(() => {
            if (!searchOpen || !searchListRef.current) return
            const el = searchListRef.current.querySelector?.(`[data-search-index="${searchCursor}"]`)
            if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
          }, [searchOpen, searchCursor, searchQuery])
          const startResize = (side, event) => {
            if (event && event.button !== undefined && event.button !== 0) return
            if (event?.preventDefault) event.preventDefault()
            const startX = event?.clientX || 0
            const startWidth = side === 'left' ? layout.left : layout.right
            const width = workbenchRef.current?.clientWidth || containerWidth
            const delta = Math.max(0, interfaceDelta(reader))
            const minWidth = side === 'left' ? 180 + delta * 10 : 260 + delta * 14
            const otherWidth = side === 'left' ? layout.right : layout.left
            const fixed = 10 + (480 + delta * 24)
            const room = Math.max(minWidth, width - otherWidth - fixed)
            const maxWidth = side === 'left' ? Math.min(420, room) : Math.min(560, room)
            let latest = startWidth
            let moved = false
            const onMove = moveEvent => {
              const delta = moveEvent.clientX - startX
              if (!moved && Math.abs(delta) < 2) return
              moved = true
              const raw = side === 'left' ? startWidth + delta : startWidth - delta
              latest = Math.round(Math.min(maxWidth, Math.max(minWidth, raw)))
              if (side === 'left') setLeftWidth(latest)
              else setRightWidth(latest)
            }
            const cleanup = () => {
              window.removeEventListener('pointermove', onMove)
              window.removeEventListener('pointerup', onUp)
              window.removeEventListener('pointercancel', onUp)
              try { document.body.style.cursor = ''; document.body.style.userSelect = '' } catch {}
            }
            const onUp = () => {
              cleanup()
              if (!moved) return
              const patch = side === 'left' ? { leftWidth: latest } : { rightWidth: latest }
              updateUiPrefs(patch)
            }
            try { document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none' } catch {}
            window.addEventListener('pointermove', onMove)
            window.addEventListener('pointerup', onUp)
            window.addEventListener('pointercancel', onUp)
          }
          const resetPanelWidth = side => {
            const width = side === 'left' ? 220 : 320
            const patch = side === 'left' ? { leftWidth: width } : { rightWidth: width }
            if (side === 'left') setLeftWidth(width)
            else setRightWidth(width)
            updateUiPrefs(patch)
          }

          const CHAPTER_PAYLOAD_SOURCES = ['original', 'version', 'empty']
          const isValidChapterPayload = data => Boolean(data && typeof data === 'object'
            && typeof data.text === 'string' && CHAPTER_PAYLOAD_SOURCES.includes(data.source))
          const normalizeChapterPayload = data => {
            if (!isValidChapterPayload(data)) {
              throw new Error('读取章节正文失败：返回内容不完整，未改动当前正文，也不会保存空白内容。')
            }
            return data
          }
          const updateEditorLoad = next => {
            editorLoadRef.current = next
            setEditorLoadState(next)
            return next
          }
          const markEditorLoading = (chapterId, foreground = true) => updateEditorLoad({
            chapterId, status: 'loading', error: '', verified: false, foreground,
            seq: ++editorLoadSeqRef.current,
          })
          const markEditorReady = (chapterId, extra = {}) => updateEditorLoad({
            chapterId, status: 'ready', error: '', verified: true, foreground: false,
            seq: ++editorLoadSeqRef.current, ...extra,
          })
          const markEditorError = (chapterId, error, options = {}) => updateEditorLoad({
            chapterId, status: 'error', error: messageOf(error, '读取章节正文失败。'),
            verified: options.verified === true, foreground: false, seq: ++editorLoadSeqRef.current,
          })
          const restoreEditorLoad = (previous, seq) => {
            if (editorLoadRef.current.seq === seq) {
              editorLoadRef.current = previous
              setEditorLoadState(previous)
            }
          }

          const setEditorFrom = (chapterId, data, restore = {}) => {
            const payload = normalizeChapterPayload(data)
            const text = payload.text
            const next = {
              chapterId,
              source: payload.source,
              versionId: payload.versionId || null,
              text,
              baseline: text,
            }
            editorRef.current = next
            setEditor(next)
            resetEditHistory(next)
            markEditorReady(chapterId)
            const workId = bundleRef.current?.work?.id
            if (workId && chapterId) {
              const viewKey = editorViewKey(workId, chapterId)
              const view = viewRef.current.get(viewKey) || {}
              const position = prefsRef.current.positions?.[viewKey] || {}
              pendingRestoreRef.current = {
                selection: restore.selection !== undefined ? restore.selection : (view.selection || null),
                scrollRatio: restore.scrollRatio !== undefined ? restore.scrollRatio : (typeof view.scrollRatio === 'number' ? view.scrollRatio : (typeof position.ratio === 'number' ? position.ratio : 0)),
              }
            }
          }

          const applyServerChapter = (workId, chapterId, data, options = {}) => {
            if (options.request && !isEditorGuardCurrent(options.request)) return { applied: false, stale: true }
            if (!editorContextCurrent(workId, chapterId)) return { applied: false, stale: true }
            const payload = normalizeChapterPayload(data)
            const serverText = payload.text
            const baseKey = editorBaseKey({ source: payload.source, versionId: payload.versionId })
            const key = draftKeyOf(workId, chapterId, baseKey)
            const viewKey = editorViewKey(workId, chapterId)
            const exactDraft = options.ignoreDraft ? null : draftsRef.current.get(key)
            let staleDraft = null
            if (!options.ignoreDraft && !options.forceLatest) {
              for (const [draftKey, draft] of draftsRef.current.entries()) {
                if (draft.workId === workId && draft.chapterId === chapterId && draft.baseKey !== baseKey && draft.text !== draft.baseline) {
                  staleDraft = { ...draft, key: draftKey }
                  break
                }
              }
            }
            const view = viewRef.current.get(viewKey) || {}
            const position = prefsRef.current.positions?.[viewKey] || {}
            if (staleDraft) {
              setEditorFrom(chapterId, payload, { selection: null, scrollRatio: typeof position.ratio === 'number' ? position.ratio : 0 })
              setVersionConflict({
                reason: 'external-open', chapterId,
                latestVersionId: payload.versionId || null, latestSource: payload.source || 'empty', latestLabel: chapterDataLabel(payload),
                draftKey: staleDraft.key, draftText: staleDraft.text, draftBaseline: staleDraft.baseline, draftBaseKey: staleDraft.baseKey,
                draftSelection: staleDraft.selection || null, draftScrollRatio: staleDraft.scrollRatio ?? 0,
              })
              showNotice('warn', '检测到章节有更新版本，这一章还有你未保存的修改。请选择取回修改或保留最新版本。')
              return { applied: true, conflict: true, data: payload }
            }
            const restored = exactDraft && exactDraft.text !== serverText ? exactDraft : null
            const nextEditor = {
              chapterId,
              source: payload.source,
              versionId: payload.versionId || null,
              text: restored ? restored.text : serverText,
              baseline: serverText,
            }
            editorRef.current = nextEditor
            setEditor(nextEditor)
            resetEditHistory(nextEditor)
            markEditorReady(chapterId)
            const ratio = restored
              ? (typeof restored.scrollRatio === 'number' ? restored.scrollRatio : (typeof position.ratio === 'number' ? position.ratio : 0))
              : (typeof view.scrollRatio === 'number' ? view.scrollRatio : (typeof position.ratio === 'number' ? position.ratio : 0))
            const pendingQuote = pendingQuoteRef.current && pendingQuoteRef.current.chapterId === chapterId ? pendingQuoteRef.current : null
            if (pendingQuote) pendingQuoteRef.current = null
            let quoteSelection = null
            let quoteRatio = ratio
            if (pendingQuote) {
              let range = null
              if (pendingQuote.quote) range = findQuoteRange(nextEditor.text, pendingQuote.quote, pendingQuote.start)
              else if (Number.isFinite(Number(pendingQuote.start))) range = { start: Math.max(0, Number(pendingQuote.start)), length: Math.max(0, Number(pendingQuote.length) || 0) }
              if (range && range.length > 0) {
                quoteSelection = selectionRangeFromQuote(nextEditor.text, range.start, range.length)
                quoteRatio = Math.min(1, Math.max(0, range.start / Math.max(1, nextEditor.text.length)))
              } else if (pendingQuote.quote) {
                showNotice('info', '这条出处引文未能在当前底稿找到；它可能来自导入原文或其他版本，请先切换底稿再核对。')
              }
            }
            pendingRestoreRef.current = {
              selection: quoteSelection || restored?.selection || view.selection || null,
              scrollRatio: quoteRatio,
              ...(quoteSelection ? { scrollToSelection: true } : {}),
            }
            setVersionConflict(null)
            return { applied: true, conflict: false, data: payload }
          }

          const loadText = async (workId, chapterId, versionId, options = {}) => {
            const guard = options.request
            if (guard && !isEditorGuardCurrent(guard)) return { applied: false, stale: true }
            if (!editorContextCurrent(workId, chapterId)) return { applied: false, stale: true }
            const before = captureEditorState()
            const foreground = options.background !== true
            const previousLoad = editorLoadRef.current
            const loadingSeq = foreground ? markEditorLoading(chapterId, true).seq : null
            const args = { workId, chapterId }
            if (versionId) args.versionId = versionId
            try {
              const data = normalizeChapterPayload(await call('getChapter', args))
              if (guard && !isEditorGuardCurrent(guard)) {
                if (loadingSeq !== null) restoreEditorLoad(previousLoad, loadingSeq)
                return { applied: false, stale: true }
              }
              if (!editorContextCurrent(workId, chapterId)) {
                if (loadingSeq !== null) restoreEditorLoad(previousLoad, loadingSeq)
                return { applied: false, stale: true }
              }
              const now = captureEditorState()
              if (before.chapterId === chapterId && now.chapterId === chapterId) {
                const editedDuring = now.text !== before.text || now.baseline !== before.baseline || now.baseKey !== before.baseKey
                if (editedDuring && now.text !== now.baseline) {
                  if (loadingSeq !== null) restoreEditorLoad(previousLoad, loadingSeq)
                  const payloadBase = editorBaseKey({ source: data.source, versionId: data.versionId })
                  const differentBase = payloadBase !== now.baseKey
                  if (differentBase) {
                    setVersionConflict({
                      reason: 'external-live', chapterId,
                      latestVersionId: data.versionId || (payloadBase !== 'empty' && payloadBase !== 'original' ? payloadBase : null),
                      latestSource: data.source === 'original' ? 'original' : data.versionId ? 'version' : 'empty',
                      latestLabel: chapterDataLabel(data),
                    })
                  }
                  return { applied: false, keptDraft: true, conflict: differentBase, data }
                }
              }
              const applied = applyServerChapter(workId, chapterId, data, { ...options, request: guard })
              if (applied?.stale && loadingSeq !== null) restoreEditorLoad(previousLoad, loadingSeq)
              return applied
            } catch (error) {
              if (loadingSeq !== null) {
                if (previousLoad.chapterId === chapterId && previousLoad.verified === true) {
                  markEditorError(chapterId, error, { verified: true })
                } else {
                  restoreEditorLoad(previousLoad, loadingSeq)
                }
              } else if (editorLoadRef.current.chapterId === chapterId && editorLoadRef.current.verified === true) {
                markEditorError(chapterId, error, { verified: true })
              }
              throw error
            }
          }

          const useBundle = async (nextBundle, chapterId, versionId, serverChapter, request = null) => {
            const guard = request || beginEditorRequest()
            const ownsRequest = !request
            try {
              if (!isEditorGuardCurrent(guard) || screenRef.current !== 'work') return false
              const cid = chapterId || nextBundle.work.selectedChapterId || nextBundle.chapters[0]?.id || ''
              let payload = null
              if (cid) {
                if (isValidChapterPayload(serverChapter)) payload = normalizeChapterPayload(serverChapter)
                else {
                  const previousLoad = editorLoadRef.current
                  const loadingSeq = markEditorLoading(cid, true).seq
                  const args = { workId: nextBundle.work.id, chapterId: cid }
                  if (versionId) args.versionId = versionId
                  try {
                    payload = normalizeChapterPayload(await call('getChapter', args))
                  } catch (error) {
                    restoreEditorLoad(previousLoad, loadingSeq)
                    throw error
                  }
                  if (!isEditorGuardCurrent(guard)) { restoreEditorLoad(previousLoad, loadingSeq); return false }
                }
              }
              bundleRef.current = nextBundle
              setBundle(nextBundle)
              focusChapter(cid)
              setJob(nextBundle.activeJob || (nextBundle.jobs && nextBundle.jobs[0]) || null)
              setVersionConflict(null)
              setWriterSheet(null)
              if (cid) {
                const applied = applyServerChapter(nextBundle.work.id, cid, payload, { versionId, request: guard })
                if (applied?.stale) return false
              } else {
                const empty = { chapterId: '', source: 'empty', versionId: null, text: '', baseline: '' }
                editorRef.current = empty
                setEditor(empty)
                resetEditHistory(empty)
                updateEditorLoad({ chapterId: '', status: 'idle', error: '', verified: false, foreground: false, seq: ++editorLoadSeqRef.current })
              }
              return true
            } finally { if (ownsRequest) finishEditorRequest(guard) }
          }

          const reloadWork = async (versionId, targetChapterId, options = {}) => {
            const currentBundle = bundleRef.current
            if (!currentBundle || screenRef.current !== 'work') return { applied: false, stale: true }
            const requestedWorkId = options?.workId || ''
            if (requestedWorkId && currentBundle.work.id !== requestedWorkId) return { applied: false, stale: true }
            const workId = requestedWorkId || currentBundle.work.id
            const passive = options?.background === true
            const guard = passive ? captureEditorBarrier() : beginEditorRequest()
            if (!guard) return { applied: false, stale: true, busy: true }
            try {
              const next = await call('getWork', { workId })
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || screenRef.current !== 'work') {
                return { applied: false, stale: true }
              }
              const previousCid = selectedChapterRef.current || editorRef.current?.chapterId || ''
              const previousChapter = (currentBundle.chapters || []).find(item => item.id === previousCid) || null
              const nextCid = selectedChapterRef.current || editorRef.current?.chapterId || next.work.selectedChapterId || next.chapters[0]?.id
              const nextChapter = (next.chapters || []).find(item => item.id === nextCid) || null
              bundleRef.current = next
              setBundle(next)
              const cid = nextCid
              if (!cid) return { applied: false }
              if (selectedChapterRef.current !== cid) focusChapter(cid)
              const target = targetChapterId || cid
              if (target !== cid) return { applied: false, backgroundUpdated: true, otherChapter: true }
              if (!nextChapter) return { applied: false, missing: true, backgroundUpdated: true }
              const ed = editorRef.current
              const dirtyCurrent = ed.chapterId === cid && ed.text !== ed.baseline
              const serverBase = chapterBaseKey(nextChapter)
              const previousServerBase = chapterBaseKey(previousChapter)
              const editorBase = editorBaseKey(ed)
              const incomingBase = versionId ? (versionId === 'original' ? 'original' : versionId) : serverBase
              const serverChanged = serverBase !== previousServerBase
              const incomingChanged = versionId
                ? incomingBase !== editorBase
                : (serverChanged && incomingBase !== editorBase)
              if (dirtyCurrent && incomingChanged) {
                const latestVersionId = versionId || (serverBase !== 'empty' && serverBase !== 'original' ? serverBase : null)
                setVersionConflict({
                  reason: 'external-live', chapterId: cid,
                  latestVersionId,
                  latestSource: latestVersionId ? 'version' : (serverBase === 'original' ? 'original' : 'empty'),
                latestLabel: latestVersionId ? nwVersionDisplayName(latestVersionId, nwFindVersionMeta(latestVersionId, bundleRef.current?.chapters || [])) : (serverBase === 'original' ? '导入原文' : '空白底稿'),
                })
                showNotice('warn', '检测到新的已保存版本；当前未保存修改已保留，请选择如何处理。')
                return { applied: false, keptDraft: true, conflict: true }
              }
              if (dirtyCurrent) return { applied: false, keptDraft: true }
              if (!incomingChanged && !versionId) return { applied: true, unchanged: true, backgroundUpdated: true }
              const selectedVersionArg = versionId || nextChapter.selectedVersionId
                || (nextChapter.hasOriginal && serverBase === 'original' ? 'original' : undefined)
              const result = await loadText(next.work.id, cid, selectedVersionArg, { request: guard, background: passive, foreground: !passive })
              if (result?.keptDraft) {
                showNotice('warn', result.conflict
                  ? '读取最新版本期间你又修改了正文；当前草稿已保留，请选择如何处理新版本。'
                  : '读取期间又有未保存修改；当前草稿已保留。')
              }
              return result
            } catch (error) {
              if (isEditorGuardCurrent(guard)) showError(error, '刷新作品', '当前界面里的未保存文字仍保留，已保存稿子没有改动', '可稍后再点“刷新”')
              return { applied: false, error: true }
            } finally { if (!passive) finishEditorRequest(guard) }
          }

          const syncWorkFromServer = async (options = {}) => {
            const current = bundleRef.current
            if (screenRef.current !== 'work' || !current) return { applied: false }
            const workId = options.workId || current.work.id
            if (current.work.id !== workId) return { applied: false }
            const state = externalSyncRef.current
            if (state.inFlight) {
              state.queued = true
              state.queuedReason = options.reason || state.queuedReason || ''
              return { applied: false, busy: true }
            }
            state.inFlight = true
            try {
              let changed = true
              try {
                const revision = await call('getWorkRevision', { workId })
                const local = bundleRef.current
                if (!local || local.work.id !== workId || screenRef.current !== 'work') return { applied: false, stale: true }
                const remoteChapters = Array.isArray(revision?.chapters) ? revision.chapters : null
                if (!remoteChapters) changed = true
                else {
                  const localChapters = local.chapters || []
                  changed = revision.updatedAt !== local.work.updatedAt
                    || revision.selectedChapterId !== local.work.selectedChapterId
                    || remoteChapters.length !== localChapters.length
                  if (!changed) {
                    for (const remote of remoteChapters) {
                      const mine = localChapters.find(chapter => chapter.id === remote.id)
                      if (!mine || chapterBaseKey(mine) !== chapterBaseKey(remote)
                        || (Number(mine.versionCount) || 0) !== (Number(remote.versionCount) || 0)) {
                        changed = true
                        break
                      }
                    }
                  }
                }
              } catch {
                // Older host/mocks without the lightweight probe: fall back to
                // the full work bundle so external writes still sync.
                changed = true
              }
              if (!changed) return { applied: true, unchanged: true }
              const result = await reloadWork(undefined, undefined, { background: true, workId })
              if (result?.busy) {
                if (state.timer) clearTimeout(state.timer)
                state.timer = setTimeout(() => {
                  state.timer = null
                  if (bundleRef.current?.work?.id === workId && screenRef.current === 'work') syncWorkFromServer({ workId, reason: options.reason })
                }, 180)
                return result
              }
              if (result?.applied && !result.unchanged && !result.keptDraft && !result.otherChapter && options.announce !== false) {
                showNotice('info', options.reason === 'batch'
                  ? '已同步连写生成的新版本；当前未保存草稿未受影响。'
                  : '已同步外部写入的章节版本；当前未保存草稿未受影响。')
              }
              return result
            } finally {
              state.inFlight = false
              if (state.queued) {
                state.queued = false
                const reason = state.queuedReason
                state.queuedReason = ''
                setTimeout(() => {
                  if (bundleRef.current?.work?.id === workId && screenRef.current === 'work') {
                    syncWorkFromServer({ workId, reason })
                  }
                }, 0)
              }
            }
          }

          const refreshBatchInfo = async workId => {
            if (!workId) return null
            try {
              const res = await call('getBatch', { workId })
              if (bundleRef.current?.work?.id === workId) setBatchInfo(res?.batch || null)
              return res?.batch || null
            } catch { return null }
          }

          const batchSyncSignature = batchInfo && bundle?.work?.id
            ? JSON.stringify([
              batchInfo.batchId || '', batchInfo.status || '', batchInfo.progress?.done ?? '',
              batchInfo.progress?.failed ?? '', batchInfo.cursor?.chapterId || '',
              (Array.isArray(batchInfo.chapters) ? batchInfo.chapters : []).map(item => [
                item.chapterId, item.status, item.writeStatus, item.reviewStatus,
                item.versionId || '', item.finalVersionId || '', item.updatedAt || '',
              ]),
            ])
            : ''
          useEffect(() => {
            const workId = bundle?.work?.id || ''
            if (!workId || !batchSyncSignature) return
            if (batchSyncRef.current.workId !== workId) {
              batchSyncRef.current = { workId, sig: batchSyncSignature }
              return
            }
            if (batchSyncRef.current.sig === batchSyncSignature) return
            batchSyncRef.current.sig = batchSyncSignature
            syncWorkFromServer({ workId, reason: 'batch' })
          }, [batchSyncSignature, bundle?.work?.id])

          useEffect(() => {
            if (!isMain) return undefined
            const requestSync = () => {
              const current = bundleRef.current
              if (screenRef.current !== 'work' || !current) return
              if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
              const workId = current.work.id
              refreshBatchInfo(workId)
              syncWorkFromServer({ workId, reason: 'external' })
            }
            const onFocus = () => requestSync()
            const onVisibility = () => {
              if (typeof document === 'undefined' || document.visibilityState === 'visible') requestSync()
            }
            window.addEventListener('focus', onFocus)
            if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
              document.addEventListener('visibilitychange', onVisibility)
            }
            return () => {
              window.removeEventListener('focus', onFocus)
              if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
                document.removeEventListener('visibilitychange', onVisibility)
              }
            }
          }, [isMain])

          useEffect(() => {
            if (!isMain || view !== 'work' || !bundle?.work?.id) return undefined
            const workId = bundle.work.id
            const timer = setInterval(() => {
              if (busyRef.current) return
              if (screenRef.current !== 'work' || bundleRef.current?.work?.id !== workId) return
              if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
              refreshBatchInfo(workId)
              syncWorkFromServer({ workId, reason: 'external' })
            }, 6000)
            return () => clearInterval(timer)
          }, [isMain, view, bundle?.work?.id])

          const startRewriteFromPolish = async (chapterId, instructions, modelOverride) => {
            if (!bundle) return
            const res = await call('rewriteChapter', { workId: bundle.work.id, chapterId, instructions: instructions || '', targetChars: 1500, ...(modelOverride ? { modelOverride } : {}) })
            if (res.generateJob) {
              setJob(res.generateJob)
              setWorkTab('write')
              showNotice('info', '已开始整章重写（写作模型，旧版本与当前稿都保留）；进度与停止按钮可在底部“进度”查看。')
            }
          }

          const openWork = async (workId, chapterId, feature = null, versionId = undefined, restoreScratch = null, pendingQuote = null, options = {}) => {
            const fromHistory = options?.fromHistory === true
            const suppressHistory = fromHistory || options?.suppressHistory === true || historyReplayRef.current > 0
            const historyFrom = suppressHistory ? null : beginHistoryJump()
            const currentBundle = bundleRef.current
            const currentEditor = editorRef.current
            const currentDirty = Boolean(currentEditor && currentEditor.text !== currentEditor.baseline)
            if (view === 'tasks' && currentBundle && currentDirty && currentBundle.work.id === workId
              && !versionId && (!chapterId || chapterId === selectedChapterRef.current)) {
              setModal(null)
              setView('work')
              setWorkTab('write')
              if (feature) applyWorkFeature(feature, true)
              if (!suppressHistory) commitHistoryJump(historyFrom, options?.historyMeta)
              return true
            }
            let clearDiscard = false
            if (currentBundle) {
              if (!confirmDiscardAll(workId === currentBundle.work.id ? '重新打开作品' : '切换作品')) return false
              clearDiscard = true
              if (view === 'work') persistReadingPositionNow()
            } else if (view === 'work') {
              persistReadingPositionNow()
            }
            const request = beginEditorRequest()
            setBusy(true); setNotice(null)
            try {
              const args = { workId }
              if (chapterId) args.chapterId = chapterId
              let nextBundle
              let openedChapterId = chapterId
              try {
                nextBundle = await call('openWork', { ...args, includeText: true, ...(versionId ? { versionId } : {}) })
              } catch (error) {
                if (!isEditorGuardCurrent(request)) return false
                if (!chapterId || options?.strictChapter) throw error
                const missingChapter = error?.code === 'chapter-not-found'
                  || /chapter-not-found|找不到章节|章节不存在/i.test(String(error?.message || ''))
                if (!missingChapter) throw error
                nextBundle = await call('openWork', { workId, includeText: true })
                openedChapterId = undefined
                showNotice('info', '上次章节已不存在，已打开这部作品的默认章节。')
              }
              if (!isEditorGuardCurrent(request)) return false
              if (options?.strictChapter && chapterId && !(nextBundle?.chapters || []).some(item => item.id === chapterId)) {
                throw new Error(`chapter-not-found ${chapterId}`)
              }
              const cid = nextBundle.chapter?.id || openedChapterId || nextBundle.work.selectedChapterId || nextBundle.chapters[0]?.id
              let payload = null
              if (cid) {
                if (isValidChapterPayload(nextBundle)) payload = normalizeChapterPayload(nextBundle)
                else {
                  const readArgs = { workId: nextBundle.work.id, chapterId: cid }
                  if (versionId) readArgs.versionId = versionId
                  payload = normalizeChapterPayload(await call('getChapter', readArgs))
                  if (!isEditorGuardCurrent(request)) return false
                }
              }
              if (clearDiscard) clearEditorScratch()
              resetWorkSession({ discardDrafts: clearDiscard })
              if (currentBundle?.work?.id !== workId) commitTaskReferences(workId, [])
              pendingQuoteRef.current = pendingQuote && typeof pendingQuote === 'object' ? pendingQuote : null
              setApprenticeReceipt(null)
              if (restoreScratch) hydrateScratchMaps(restoreScratch)
              setView('work', { keepEditorRequest: true }); setModal(null)
              setWorkTab('write')
              const applied = await useBundle(nextBundle, cid, versionId, payload || nextBundle, request)
              if (!applied) return false
              if (restoreScratch && typeof restoreScratch.workTab === 'string'
                && ['write', 'plan', 'characters', 'world', 'plot', 'review', 'analysis', 'history', 'memory', 'knowledge', 'feedback', 'polish'].includes(restoreScratch.workTab)) {
                setWorkTab(restoreScratch.workTab)
              }
              if (feature) applyWorkFeature(feature)
              if (!suppressHistory) commitHistoryJump(historyFrom, options?.historyMeta)
              return true
            } catch (error) {
              if (options?.strictChapter) {
                const message = String(error?.message || error || '')
                if (/not[- ]?found|not exist|不存在|找不到|missing/i.test(message)) return { applied: false, missing: true }
                return { applied: false, error }
              }
              if (isEditorGuardCurrent(request)) showError(error, '打开作品', '书架与其他作品的稿件没有改动', '可返回作品列表重新打开，或稍后再试')
              return false
            } finally { setBusy(false); finishEditorRequest(request) }
          }

          const goWorks = (options = {}) => {
            const suppressHistory = options?.fromHistory === true || options?.suppressHistory === true || historyReplayRef.current > 0
            const from = suppressHistory ? null : beginHistoryJump()
            if (!confirmDiscardAll('返回作品首页')) return false
            persistReadingPositionNow()
            resetWorkSession({ discardDrafts: true })
            clearEditorScratch()
            scratchRestoreRef.current = null
            const empty = { chapterId: '', source: 'empty', versionId: null, text: '', baseline: '' }
            editorRef.current = empty
            setEditor(empty)
            resetEditHistory(empty)
            updateEditorLoad({ chapterId: '', status: 'idle', error: '', verified: false, foreground: false, seq: ++editorLoadSeqRef.current })
            setView('works'); bundleRef.current = null; setBundle(null); focusChapter(''); setJob(null); setModal(null); setNotice(null)
            commitTaskReferences('', [])
            setApprenticeReceipt(null)
            setWorkTab('write')
            loadWorks()
            if (!suppressHistory) commitHistoryJump(from, options?.historyMeta)
            return true
          }

          // 从学徒返回原来的写作现场，保留当前作品、底稿、草稿与阅读位置。
          const returnToWork = (options = {}) => {
            if (!bundleRef.current) return false
            const suppressHistory = options?.fromHistory === true || options?.suppressHistory === true || historyReplayRef.current > 0
            const from = suppressHistory ? null : beginHistoryJump()
            setNotice(null)
            setModal(null)
            setView('work')
            if (!suppressHistory) commitHistoryJump(from, options?.historyMeta)
            return true
          }

          const openNoteInWork = async (workId, chapterId, noteId) => {
            if (!workId || busy) return
            const from = beginHistoryJump()
            railUiRef.current[`${workId}:selectedNoteId`] = noteId || ''
            railUiRef.current[`${workId}:noteQuery`] = ''
            railUiRef.current[`${workId}:noteCategoryFilter`] = ''
            let missingChapter = false
            const currentBundle = bundleRef.current
            if (currentBundle?.work?.id === workId) {
              setNotice(null)
              setModal(null)
              setView('work')
              setWorkTab('write')
              const currentChapterId = selectedChapterRef.current || currentBundle.work.selectedChapterId || ''
              const targetExists = Boolean(chapterId && (currentBundle.chapters || []).some(item => item.id === chapterId))
              if (chapterId && chapterId !== currentChapterId) {
                if (targetExists) {
                  const switched = await selectChapter(chapterId, { suppressHistory: true })
                  if (!switched) { publishHistory(); return }
                }
                else missingChapter = true
              }
            } else {
              const opened = await openWork(workId, chapterId || undefined, null, undefined, null, null, { suppressHistory: true })
              if (!opened) return
              const openedChapterId = selectedChapterRef.current || bundleRef.current?.work?.selectedChapterId || ''
              missingChapter = Boolean(chapterId && openedChapterId && openedChapterId !== chapterId)
            }
            setActiveTool('notes')
            setInfoCollapsed(false)
            setWorkTab('write')
            updateUiPrefs({ writerTool: 'notes', infoCollapsed: false })
            openDockTool('notes', { toggle: false })
            if (missingChapter) showNotice('info', '关联章节当前不可打开（可能已在回收站或已删除），已打开作品并定位到便笺；原有关联仍保留。')
            else showNotice('success', '已打开作品右侧的“灵感”工具，并定位到这条便笺；便笺仍是独立记录。')
            commitHistoryJump(from)
          }

          const goStudioSection = (section, options = {}) => {
            if (!section || section === view) { setNotice(null); return true }
            if (section === 'apprentice') return enterApprentice(options)
            if (section === 'works' && bundleRef.current) return goWorks(options)
            const suppressHistory = options?.fromHistory === true || options?.suppressHistory === true || historyReplayRef.current > 0
            const from = suppressHistory ? null : beginHistoryJump()
            setNotice(null)
            setModal(null)
            setWriterSheet(null)
            setView(section)
            if (!suppressHistory) commitHistoryJump(from, options?.historyMeta)
            return true
          }

          const openImport = (purpose = 'both', files = null) => {
            setNotice(null)
            setImportPurpose(purpose)
            setImportSeed(files && files.length ? Array.from(files) : null)
            setImportSeq(value => value + 1)
            setModal('import')
          }

          const canDropImport = view !== 'work' && !modal
          const eventHasFiles = event => {
            try { return Array.from(event.dataTransfer?.types || []).includes('Files') } catch { return false }
          }
          const onPageDragEnter = event => {
            if (!canDropImport || !eventHasFiles(event)) return
            event.preventDefault()
            dragDepthRef.current += 1
            setHomeDragging(true)
          }
          const onPageDragOver = event => {
            if (!canDropImport || !eventHasFiles(event)) return
            event.preventDefault()
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
            if (!homeDragging) setHomeDragging(true)
          }
          const onPageDragLeave = event => {
            if (!canDropImport) return
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
            if (dragDepthRef.current === 0) setHomeDragging(false)
          }
          const onPageDrop = event => {
            if (!canDropImport || !eventHasFiles(event)) return
            event.preventDefault()
            dragDepthRef.current = 0
            setHomeDragging(false)
            const files = Array.from(event.dataTransfer?.files || [])
            if (files.length > 0) openImport(view === 'apprentice' ? 'learn' : 'both', files)
          }

          const refreshCurrent = async () => {
            const currentBundle = bundleRef.current
            if (screenRef.current !== 'work' || !currentBundle) { await loadWorks(); return }
            const workId = currentBundle.work.id
            const guard = beginEditorRequest()
            setBusy(true)
            try {
              const next = await call('getWork', { workId })
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || screenRef.current !== 'work') return
              bundleRef.current = next
              setBundle(next)
              const cid = selectedChapterRef.current || editorRef.current?.chapterId || next.work.selectedChapterId || next.chapters[0]?.id
              const latest = next.activeJob || (next.jobs && next.jobs[0]) || null
              const ed = editorRef.current
              const nextChapter = (next.chapters || []).find(item => item.id === cid)
              const dirtyCurrent = Boolean(cid && ed.chapterId === cid && ed.text !== ed.baseline)
              const serverBase = chapterBaseKey(nextChapter)
              const editorBase = editorBaseKey(ed)
              const matchingVersion = latest && latest.chapterId === cid && latest.versionId && latest.selected !== false ? latest.versionId : undefined
              if (cid) {
                if (selectedChapterRef.current !== cid) focusChapter(cid)
                if (dirtyCurrent) {
                  if ((matchingVersion && matchingVersion !== editorBase) || serverBase !== editorBase) {
                    const serverLatestId = serverBase !== 'empty' && serverBase !== 'original' ? serverBase : null
                    const latestVersionId = matchingVersion && matchingVersion !== editorBase ? matchingVersion : serverLatestId
                    setVersionConflict({
                      reason: 'external-live', chapterId: cid,
                      latestVersionId,
                      latestSource: latestVersionId ? 'version' : (serverBase === 'original' ? 'original' : 'empty'),
                latestLabel: latestVersionId ? nwVersionDisplayName(latestVersionId, nwFindVersionMeta(latestVersionId, bundleRef.current?.chapters || [])) : (serverBase === 'original' ? '导入原文' : '空白底稿'),
                    })
                    showNotice('warn', '检测到新的已保存版本；当前未保存修改已保留，请选择如何处理。')
                  } else {
                    showNotice('info', '已刷新作品；当前未保存修改已保留。')
                  }
                } else {
                  const result = await loadText(workId, cid, matchingVersion, { request: guard })
                  if (result?.stale) return
                  if (result?.keptDraft) {
                    showNotice('warn', result.conflict
                      ? '读取最新版本期间你又修改了正文；当前草稿已保留，请选择如何处理新版本。'
                      : '读取期间又有未保存修改；当前草稿已保留。')
                  } else showNotice('info', '已刷新作品与最新保存的版本。')
                }
              }
              if (isEditorGuardCurrent(guard)) setJob(latest)
            } catch (error) {
              if (isEditorGuardCurrent(guard)) showError(error, '刷新作品', '当前界面里的未保存文字仍保留，已保存稿子没有改动', '可稍后再点“刷新”')
            } finally { setBusy(false); finishEditorRequest(guard) }
          }

          const selectChapter = async (event, options = {}) => {
            const fromHistory = options?.fromHistory === true
            const suppressHistory = fromHistory || options?.suppressHistory === true || historyReplayRef.current > 0
            const cid = event && event.target && 'value' in event.target ? event.target.value : event
            const currentBundle = bundleRef.current
            if (!currentBundle || !cid) return fromHistory ? { ok: false, missing: true } : false
            if (cid === selectedChapterRef.current) {
              if (fromHistory) return { ok: true }
              if (chapterAddOpen || busy) return false
              await syncWorkFromServer({ workId: currentBundle.work.id, reason: 'external' })
              return true
            }
            if (fromHistory && !(currentBundle.chapters || []).some(chapter => chapter.id === cid)) {
              return { ok: false, missing: true }
            }
            if (chapterAddOpen || busy) return false
            const workId = currentBundle.work.id
            const from = suppressHistory ? null : beginHistoryJump()
            const guard = beginEditorRequest()
            persistCurrentDraft()
            persistReadingPositionNow()
            referencePositionRef.current = null
            pendingQuoteRef.current = null
            lookupSeqRef.current += 1
            setSelectionMenu(null); setSelectionRewrite(null); setLookupState(null); setHandoffFallback(null)
            setBusy(true); setNotice(null)
            const previousLoad = editorLoadRef.current
            let loadingSeq = null
            try {
              loadingSeq = markEditorLoading(cid, true).seq
              const next = await call('openWork', { workId, chapterId: cid, includeText: true })
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || screenRef.current !== 'work' || next?.work?.id !== workId) {
                restoreEditorLoad(previousLoad, loadingSeq)
                return
              }
              let payload = null
              if (isValidChapterPayload(next)) payload = normalizeChapterPayload(next)
              else {
                payload = normalizeChapterPayload(await call('getChapter', { workId, chapterId: cid }))
                if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || screenRef.current !== 'work') {
                  restoreEditorLoad(previousLoad, loadingSeq)
                  return
                }
              }
              if (editorRef.current?.chapterId && editorRef.current.chapterId !== cid) {
                persistCurrentDraft()
                persistReadingPositionNow()
              }
              bundleRef.current = next
              setBundle(next); focusChapter(cid)
              setJob(prev => prev && prev.workId === next.work?.id ? prev : (next.activeJob || (next.jobs && next.jobs[0]) || null))
              setVersionConflict(null); setWriterSheet(null)
              const applied = applyServerChapter(next.work.id, cid, payload, { request: guard })
              if (applied?.stale || (applied && applied.applied === false)) {
                restoreEditorLoad(previousLoad, loadingSeq)
                return fromHistory ? { ok: false, stale: true } : false
              }
              if (!suppressHistory) commitHistoryJump(from, options?.historyMeta)
              return fromHistory ? { ok: true } : true
            } catch (error) {
              if (loadingSeq !== null) restoreEditorLoad(previousLoad, loadingSeq)
              if (isEditorGuardCurrent(guard)) showError(error, '切换章节', '当前章节的未保存修改仍保留在界面会话中', '可稍后重试或先保存当前章')
              return fromHistory ? { ok: false, error } : false
            } finally { setBusy(false); finishEditorRequest(guard) }
          }

          const openChapterFromTab = async (cid, versionId, options = {}) => {
            const fromHistory = options?.fromHistory === true
            const suppressHistory = fromHistory || options?.suppressHistory === true || historyReplayRef.current > 0
            const currentBundle = bundleRef.current
            if (!currentBundle || !cid) return fromHistory ? { ok: false, missing: true } : false
            if (fromHistory && !(currentBundle.chapters || []).some(chapter => chapter.id === cid)) {
              return { ok: false, missing: true }
            }
            if (chapterAddOpen || busy) return false
              if (cid === selectedChapterRef.current) {
                const from = !suppressHistory && workTabRef.current !== 'write' ? beginHistoryJump() : null
                setWorkTab('write')
                if (versionId && editorRef.current.versionId !== versionId) {
                if (editorRef.current.text !== editorRef.current.baseline) {
                  showNotice('info', '当前章有未保存草稿，已保留；可在“历史”里对照新稿。')
                  if (from) commitHistoryJump(from)
                  return fromHistory ? { ok: false, keptDraft: true } : false
                } else {
                  if (!from && !suppressHistory) {
                    // A version change on the current chapter is also a navigable location.
                  }
                  const jumpFrom = from || (suppressHistory ? null : beginHistoryJump())
                  const workId = currentBundle.work.id
                  const guard = beginEditorRequest()
                  try {
                    const result = await loadText(workId, cid, versionId, { request: guard, foreground: true })
                    if (result?.stale) return fromHistory ? { ok: false, stale: true } : false
                    if (result?.keptDraft) {
                      showNotice('warn', result.conflict
                        ? '读取最新版本期间你又修改了正文；当前草稿已保留，请选择如何处理新版本。'
                        : '读取期间又有未保存修改；当前草稿已保留。')
                      return fromHistory ? { ok: false, keptDraft: true } : false
                    }
                    if (result && result.applied === false) return fromHistory ? { ok: false, stale: true } : false
                    setWorkTab('write')
                    if (!suppressHistory) commitHistoryJump(jumpFrom, options?.historyMeta)
                    return fromHistory ? { ok: true } : true
                  } catch (error) {
                    if (isEditorGuardCurrent(guard)) showError(error, '打开章节', '当前章节的未保存修改仍保留', '可稍后重试')
                    return fromHistory ? { ok: false, error } : false
                  } finally { finishEditorRequest(guard) }
                }
              }
              if (!versionId && !fromHistory) await syncWorkFromServer({ workId: currentBundle.work.id, reason: 'external' })
              if (from) commitHistoryJump(from, options?.historyMeta)
              return fromHistory ? { ok: true } : true
            }
            const workId = currentBundle.work.id
            const from = suppressHistory ? null : beginHistoryJump()
            const guard = beginEditorRequest()
            persistCurrentDraft()
            persistReadingPositionNow()
            lookupSeqRef.current += 1
            setSelectionMenu(null); setSelectionRewrite(null); setLookupState(null); setHandoffFallback(null)
            setBusy(true); setNotice(null)
            const previousLoad = editorLoadRef.current
            let loadingSeq = null
            try {
              loadingSeq = markEditorLoading(cid, true).seq
              const next = await call('openWork', { workId, chapterId: cid, includeText: true, ...(versionId ? { versionId } : {}) })
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || screenRef.current !== 'work' || next?.work?.id !== workId) {
                restoreEditorLoad(previousLoad, loadingSeq)
                return
              }
              let payload = null
              if (isValidChapterPayload(next)) payload = normalizeChapterPayload(next)
              else {
                const readArgs = { workId, chapterId: cid }
                if (versionId) readArgs.versionId = versionId
                payload = normalizeChapterPayload(await call('getChapter', readArgs))
                if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || screenRef.current !== 'work') {
                  restoreEditorLoad(previousLoad, loadingSeq)
                  return
                }
              }
              if (editorRef.current?.chapterId && editorRef.current.chapterId !== cid) {
                persistCurrentDraft()
                persistReadingPositionNow()
              }
              bundleRef.current = next
              setBundle(next); focusChapter(cid)
              setJob(prev => prev && prev.workId === next.work?.id ? prev : (next.activeJob || (next.jobs && next.jobs[0]) || null))
              setVersionConflict(null); setWriterSheet(null)
              const applied = applyServerChapter(next.work.id, cid, payload, { versionId: versionId || undefined, request: guard })
              if (applied?.stale || (applied && applied.applied === false)) {
                restoreEditorLoad(previousLoad, loadingSeq)
                return fromHistory ? { ok: false, stale: true } : false
              }
              setWorkTab('write')
              if (!suppressHistory) commitHistoryJump(from, options?.historyMeta)
              return fromHistory ? { ok: true } : true
            } catch (error) {
              if (loadingSeq !== null) restoreEditorLoad(previousLoad, loadingSeq)
              if (isEditorGuardCurrent(guard)) showError(error, '打开章节', '当前章节的未保存修改仍保留', '可稍后重试')
              return fromHistory ? { ok: false, error } : false
            } finally { setBusy(false); finishEditorRequest(guard) }
          }

          // Locate a rule/review/evidence quote in the current editor without
          // touching the text. The same helper is used by the review dock,
          // selection lookup and apprentice evidence links.
          const locateInCurrentEditor = ({ quote, offset, quiet = false } = {}) => {
            const ed = editorRef.current
            const range = findQuoteRange(ed.text, quote, offset)
            if (!range) {
              if (!quiet) showNotice('info', '当前编辑稿里没有找到这条引文；它可能来自已保存版本、导入原文或其他底稿，请先切换底稿再核对。')
              return false
            }
            const sel = selectionRangeFromQuote(ed.text, range.start, range.length)
            if (!sel) return false
            const workId = bundleRef.current?.work?.id
            if (workId && ed.chapterId) {
              const key = editorViewKey(workId, ed.chapterId)
              const view = viewRef.current.get(key) || {}
              viewRef.current.set(key, { ...view, selection: sel })
              const draft = draftsRef.current.get(draftKeyOf(workId, ed.chapterId, editorBaseKey(ed)))
              if (draft) draft.selection = sel
              scheduleEditorScratch()
            }
            pendingRestoreRef.current = {
              selection: sel,
              scrollRatio: Math.min(1, Math.max(0, range.start / Math.max(1, ed.text.length))),
              scrollToSelection: true,
            }
            try {
              editableApiRef.current?.setSelection?.(sel)
              if (workTabRef.current === 'write' && editorScrollRef.current && typeof window !== 'undefined' && typeof window.getSelection === 'function') {
                const scroller = editorScrollRef.current
                const current = window.getSelection()
                if (current && current.rangeCount) {
                  const rangeRect = current.getRangeAt(0).getBoundingClientRect()
                  const box = scroller.getBoundingClientRect()
                  if (rangeRect.height > 0 && (rangeRect.top < box.top + 8 || rangeRect.bottom > box.bottom - 8)) {
                    scroller.scrollTop += rangeRect.top - box.top - Math.max(24, box.height * 0.25)
                  }
                }
              }
            } catch {}
            return true
          }

          const displayChapterName = (chapterId, recordedTitle = '') => nwChapterDisplayName(chapterId || '', nwBuildChapterIndex(bundleRef.current?.chapters || [], { fullDirectory: true }), { recordedTitle })
          const displayVersionName = (versionId, chapterId = '') => {
            const list = bundleRef.current?.chapters || []
            const chapter = chapterId ? list.find(item => item.id === chapterId) : null
            return nwVersionDisplayName(versionId, nwFindVersionMeta(versionId, chapter, list))
          }
          const locateQuotation = async (payload, options = {}) => {
            if (!payload || !String(payload.quote || '').trim()) return false
            if (payload.fromThreadId) {
              const sourceWorkId = bundleRef.current?.work?.id
              if (sourceWorkId) railUiRef.current[`${sourceWorkId}:foreshadowThreadId`] = String(payload.fromThreadId)
            }
            const fromHistory = options?.fromHistory === true
            const suppressHistory = fromHistory || options?.suppressHistory === true || historyReplayRef.current > 0
            const from = suppressHistory ? null : beginHistoryJump()
            const currentChapterId = editorRef.current?.chapterId || selectedChapterRef.current
            const targetChapterId = payload.chapterId || currentChapterId
            if (!targetChapterId) return false
            const requestedVersion = typeof payload.versionId === 'string' && payload.versionId.trim() ? payload.versionId.trim() : ''
            const offsetPart = Number.isFinite(Number(payload.offset)) ? { start: Number(payload.offset) } : {}
            const positionOverrides = () => {
              const pending = pendingRestoreRef.current
              if (!pending) return null
              return {
                ...(pending.selection ? { selection: pending.selection } : {}),
                ...(typeof pending.scrollRatio === 'number' ? { scrollRatio: pending.scrollRatio } : {}),
                ...(pending.focus ? { editorFocused: true } : {}),
              }
            }
            if (currentChapterId !== targetChapterId) {
              pendingQuoteRef.current = {
                chapterId: targetChapterId, quote: payload.quote,
                ...offsetPart,
                ...(requestedVersion ? { versionId: requestedVersion } : {}),
              }
              const opened = await openChapterFromTab(targetChapterId, requestedVersion || undefined, { suppressHistory: true })
              if (!opened || typeof opened === 'object' && opened.ok === false) return fromHistory ? opened : false
              setWorkTab('write')
              setModal(null)
              if (!suppressHistory) commitHistoryJump(from, options?.historyMeta, positionOverrides())
              return fromHistory ? { ok: true } : true
            }
            if (requestedVersion && requestedVersion !== editorBaseKey(editorRef.current)) {
              if (editorRef.current && editorRef.current.text !== editorRef.current.baseline) {
                showNotice('info', '当前章有未保存草稿，已保留；请先存一稿，再从“历史”切换绑定版本核对旧版本引句。')
                return false
              }
              pendingQuoteRef.current = { chapterId: targetChapterId, quote: payload.quote, ...offsetPart, versionId: requestedVersion }
              const opened = await openChapterFromTab(targetChapterId, requestedVersion, { suppressHistory: true })
              if (!opened || typeof opened === 'object' && opened.ok === false) return fromHistory ? opened : false
              setWorkTab('write')
              setModal(null)
              if (!suppressHistory) commitHistoryJump(from, options?.historyMeta, positionOverrides())
              return fromHistory ? { ok: true } : true
            }
            const found = locateInCurrentEditor({ quote: payload.quote, offset: payload.offset })
            setWorkTab('write')
            setModal(null)
            if (found) {
              setNotice(null)
              if (!suppressHistory) commitHistoryJump(from, options?.historyMeta, positionOverrides())
            }
            return fromHistory ? { ok: found } : found
          }
          const locateOutline = async (payload, options = {}) => {
            const targetChapterId = payload?.chapterId || selectedChapterRef.current || editorRef.current?.chapterId
            if (!targetChapterId) return false
            if (!(bundleRef.current?.chapters || []).some(chapter => chapter.id === targetChapterId)) return false
            const fromHistory = options?.fromHistory === true
            const suppressHistory = fromHistory || options?.suppressHistory === true || historyReplayRef.current > 0
            const from = suppressHistory ? null : beginHistoryJump()
            const currentWorkId = bundleRef.current?.work?.id
            if (currentWorkId) {
              railUiRef.current[`${currentWorkId}:outlineTab`] = 'chapter'
              railUiRef.current[`${currentWorkId}:outlineChapterId`] = targetChapterId
            }
            setNotice(null)
            setModal(null)
            setOutlineLocateRequest({ chapterId: targetChapterId, at: `${Date.now()}:${Math.random()}` })
            openDockTool('outline', { toggle: false })
            if (!suppressHistory) commitHistoryJump(from, options?.historyMeta)
            return fromHistory ? { ok: true } : true
          }

          const openEvidence = async evidence => {
            if (!evidence || !String(evidence.quote || '').trim()) {
              showNotice('info', '这条学习证据缺少引文，无法回查原文。')
              return
            }
            const targetWorkId = evidence.workId || bundleRef.current?.work?.id
            if (!targetWorkId) return
            const chapterId = evidence.chapterId || ''
            if (bundleRef.current?.work?.id !== targetWorkId) {
              await openWork(targetWorkId, chapterId || undefined, null, undefined, null, { chapterId, quote: evidence.quote })
              return
            }
            const from = beginHistoryJump()
            setView('work')
            setModal(null)
            setNotice(null)
            const found = await locateQuotation({ chapterId: chapterId || editorRef.current?.chapterId || selectedChapterRef.current, quote: evidence.quote }, { suppressHistory: true })
            const ok = found && typeof found === 'object' ? found.ok !== false : Boolean(found)
            if (ok) commitHistoryJump(from)
          }

          const saveGoal = async () => {
            if (!bundle || !selectedChapter) return false
            setBusy(true); setNotice(null)
            try {
              const saved = await call('saveGoal', { workId: bundle.work.id, chapterId: selectedChapter.id, goal: goalDraft })
              const next = { ...bundle, work: saved.work || bundle.work, chapters: bundle.chapters.map(item => item.id === selectedChapter.id ? { ...item, goal: saved.chapter.goal } : item) }
              setGoalDraft(saved.chapter.goal || '')
              bundleRef.current = next
              setBundle(next)
              showNotice('success', '章节目标已保存。')
              return true
            } catch (error) { showError(error, '保存章节目标', '原有目标没有改动', '请检查后再点一次“保存本章目标”'); return false } finally { setBusy(false) }
          }

          const doSaveVersion = async force => {
            const currentBundle = bundleRef.current
            const chapterId = selectedChapterRef.current || selectedChapterId
            const ed = editorRef.current
            if (!currentBundle || !chapterId) return
            if (editorActiveRequestRef.current || busyRef.current) {
              showNotice('error', '当前正在切换或读取章节，编辑器所属章节与目录选中的章节不一致，未保存；请等待读取完成后再试。')
              return
            }
            if (!ed.chapterId || ed.chapterId !== chapterId) {
              showNotice('error', '当前编辑器所属章节与目录选中的章节不一致，未保存；请重新打开该章节后再试。')
              return
            }
            if (!(currentBundle.chapters || []).some(item => item.id === chapterId)) {
              showNotice('error', '当前章节已不在目录中，未保存。')
              return
            }
            const loadState = editorLoadRef.current
            if (!loadState.verified || loadState.chapterId !== chapterId || loadState.status === 'loading') {
              showNotice('error', '当前章节正文尚未成功读取，未保存，避免把空白内容保存成新版本。请先重试读取当前章节。')
              return
            }
            if (!String(ed.text || '').trim()) { showNotice('error', '正文为空，不能保存版本。'); return }
            const workId = currentBundle.work.id
            const guard = beginEditorRequest()
            setBusy(true); setNotice(null)
            try {
              if (!force) {
                const latest = normalizeChapterPayload(await call('getChapter', { workId, chapterId }))
                if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || selectedChapterRef.current !== chapterId) return
                const now = editorRef.current
                if (!now || now.chapterId !== chapterId) return
                const latestBase = editorBaseKey({ source: latest.source, versionId: latest.versionId })
                const currentBase = editorBaseKey(now)
                if (latestBase !== currentBase) {
                  const ack = externalAckRef.current.get(chapterId)
                  if (!(ack && ack.baseKey === latestBase)) {
                    setVersionConflict({
                      reason: 'save', chapterId,
                      latestVersionId: latest.versionId || null, latestSource: latest.source || 'empty', latestLabel: chapterDataLabel(latest),
                    })
                    setWriterSheet(null)
                    return
                  }
                }
              }
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || selectedChapterRef.current !== chapterId) return
              const beforeSave = editorRef.current
              if (!beforeSave || beforeSave.chapterId !== chapterId) {
                showNotice('error', '当前编辑器所属章节已变化，未保存。')
                return
              }
              const saveText = beforeSave.text
              if (!String(saveText || '').trim()) { showNotice('error', '正文为空，不能保存版本。'); return }
              const saved = await call('saveVersion', { workId, chapterId, text: saveText })
              const reportSavedElsewhere = () => showNotice('success', `已保存为${nwVersionDisplayName(saved.version.id, saved.version)}（${displayChapterName(chapterId)}）；当前编辑状态或位置已变化，未自动载入正文。`)
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || selectedChapterRef.current !== chapterId) {
                reportSavedElsewhere()
                return
              }
              const afterSave = editorRef.current
              if (!afterSave || afterSave.chapterId !== chapterId) {
                reportSavedElsewhere()
                return
              }
              if (afterSave.text !== saveText) {
                let next = null
                try { next = await call('getWork', { workId }) } catch {}
                if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || selectedChapterRef.current !== chapterId) {
                  reportSavedElsewhere()
                  return
                }
                if (next && next.work?.id === workId) { bundleRef.current = next; setBundle(next) }
                setVersionConflict({
                  reason: 'external-live', chapterId,
                latestVersionId: saved.version.id, latestSource: 'version', latestLabel: nwVersionDisplayName(saved.version.id, saved.version),
                })
                showNotice('warn', `已保存为 ${saved.version.id}，但保存期间正文又有修改；当前未保存草稿已保留，请选择保留修改或载入新版本。`)
                return
              }
              removeChapterDrafts(workId, chapterId)
              externalAckRef.current.delete(chapterId)
              setVersionConflict(null)
              const next = await call('getWork', { workId })
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || selectedChapterRef.current !== chapterId || next?.work?.id !== workId) {
                reportSavedElsewhere()
                return
              }
              bundleRef.current = next
              setBundle(next)
              const afterWork = editorRef.current
              if (!afterWork || afterWork.chapterId !== chapterId) {
                reportSavedElsewhere()
                return
              }
              if (afterWork.text !== saveText) {
                setVersionConflict({
                  reason: 'external-live', chapterId,
                latestVersionId: saved.version.id, latestSource: 'version', latestLabel: nwVersionDisplayName(saved.version.id, saved.version),
                })
                showNotice('warn', `已保存为 ${saved.version.id}，但读取作品时正文又有修改；当前未保存草稿已保留，请选择保留修改或载入新版本。`)
                return
              }
              const loaded = await loadText(workId, chapterId, saved.version.id, { ignoreDraft: true, forceLatest: true, request: guard })
              if (loaded?.stale) { reportSavedElsewhere(); return }
              if (loaded?.keptDraft) {
                showNotice('warn', `已保存为 ${saved.version.id}，但读取新版本期间正文又有修改；当前未保存草稿已保留，请选择保留修改或载入新版本。`)
                return
              }
              showNotice('success', `已保存为 ${saved.version.id}（手动稿）。旧版本保持原样。`)
            } catch (error) {
              if (isEditorGuardCurrent(guard)) showError(error, '保存正文', '当前未保存的文字仍在编辑区，旧稿没有被改动', '可稍后再点“保存”，或先复制文字备份')
            } finally { setBusy(false); finishEditorRequest(guard) }
          }
          const saveManualVersion = () => doSaveVersion(false)

          const selectVersion = async value => {
            const currentBundle = bundleRef.current
            const chapterId = selectedChapterRef.current || selectedChapterId
            const before = editorRef.current
            if (!currentBundle || !chapterId) return
            if (!before || before.chapterId !== chapterId) {
              showNotice('error', '当前编辑器所属章节与目录选中的章节不一致，未切换底稿。')
              return
            }
            if (!confirmDiscard()) return
            const workId = currentBundle.work.id
            const from = beginHistoryJump()
            const guard = beginEditorRequest()
            setBusy(true); setNotice(null)
            try {
              const versionId = value === 'original' || value === '' ? null : value
              const result = await call('selectVersion', { workId, chapterId, versionId,
                expected: before.versionId ? 'version:' + before.versionId : before.source })
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || selectedChapterRef.current !== chapterId) return
              const next = await call('getWork', { workId })
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || selectedChapterRef.current !== chapterId || next?.work?.id !== workId) return
              bundleRef.current = next
              setBundle(next)
              const now = editorRef.current
              if (!now || now.chapterId !== chapterId) return
              if (now.text !== before.text || editorBaseKey(now) !== editorBaseKey(before)) {
                setVersionConflict({
                  reason: 'external-live', chapterId,
                  latestVersionId: result.versionId || null,
                  latestSource: result.source || 'empty',
                  latestLabel: chapterDataLabel(result),
                })
                showNotice('warn', '切换底稿期间正文又有修改；当前未保存草稿已保留，请选择如何处理。')
                return
              }
              removeChapterDrafts(workId, chapterId)
              externalAckRef.current.delete(chapterId)
              setVersionConflict(null)
              setEditorFrom(chapterId, result)
              commitHistoryJump(from)
              showNotice('info', result.source === 'original' ? '正在阅读原文；原文不会被编辑覆盖。' : result.versionId ? `已选择${nwVersionDisplayName(result.versionId, nwFindVersionMeta(result.versionId, bundleRef.current?.chapters || []))}；旧稿不会被覆盖。` : '已选择空白底稿。')
            } catch (error) {
              if (isEditorGuardCurrent(guard)) showError(error, '切换底稿', '已保存的稿子都没有改动', '可刷新后重试')
            } finally { setBusy(false); finishEditorRequest(guard) }
          }

          const changeGenMode = mode => {
            setGenMode(mode)
            setGenTarget(mode === 'snippet' ? 300 : 1500)
          }
          const writerScopeKeyFor = kind => `writer|${bundle?.work?.id || ''}|${selectedChapterId || ''}|${kind}`
          const writerSelectionFor = kind => {
            if (!['snippet', 'chapter', 'continue', 'batch'].includes(kind)) return normalizeKnowledgeSelection(EMPTY_KNOWLEDGE_SELECTION)
            return writerKnowledgeScopes.getSelection(writerScopeKeyFor(kind))
          }
          const writerBuildGenerate = (kind, targetValue, instruction, selectionOverride) => {
            const selection = normalizeKnowledgeSelection(selectionOverride || writerSelectionFor(kind))
            const target = Math.round(Number(targetValue) || 0)
            const continuation = kind === 'continue'
            const workId = bundle?.work?.id || ''
            return {
              kind, target, continuation, selection,
              payload: {
                workId, chapterId: selectedChapter?.id || selectedChapterId || '',
                mode: kind === 'snippet' ? 'snippet' : 'chapter', continuation,
                targetChars: target, instruction: instruction || '',
                knowledgeIds: selection.selected, excludedKnowledgeIds: selection.excluded, overrideExceptionIds: selection.overrideExceptionIds,
                references: taskRefsForWork(workId),
                ...(writerModelOverride ? { modelOverride: writerModelOverride } : {}),
              },
            }
          }
          const writerTargetError = (targetValue, kind) => {
            const target = Math.round(Number(targetValue) || 0)
            if (kind === 'snippet') return Number.isFinite(target) && target >= 100 && target <= 1200 ? '' : '短片段目标字数需在 100–1200 之间。'
            if (kind === 'continue') return Number.isFinite(target) && target >= 300 && target <= 6000 ? '' : '续写目标字数需在 300–6000 之间。'
            return Number.isFinite(target) && target >= 300 && target <= 6000 ? '' : '整章草稿目标字数需在 300–6000 之间（建议至少 300）。'
          }

          const launchGeneration = async (mode, targetValue, instruction, options = {}) => {
            if (!bundle || !selectedChapter || jobRunning) return
            const continuation = options.continuation === true
            const kind = options.kind || (continuation ? 'continue' : mode)
            const target = Math.round(Number(targetValue) || 0)
            const min = mode === 'snippet' ? 100 : 300
            const max = mode === 'snippet' ? 1200 : 6000
            if (!Number.isFinite(target) || target < min || target > max) {
              showNotice('error', mode === 'snippet' ? '短片段目标字数需在 100–1200 之间。' : continuation ? '续写目标字数需在 300–6000 之间。' : '整章草稿目标字数需在 300–6000 之间（建议至少 300）。'); return
            }
            setBusy(true); setNotice(null)
            try {
              const selection = normalizeKnowledgeSelection(options.selection || writerSelectionFor(kind))
              const workId = bundle.work.id
              const references = taskRefsForWork(workId)
              const payload = {
                workId, chapterId: selectedChapter.id, mode, continuation,
                targetChars: target, instruction: instruction || '',
                knowledgeIds: selection.selected, excludedKnowledgeIds: selection.excluded, overrideExceptionIds: selection.overrideExceptionIds,
                references,
                ...(writerModelOverride ? { modelOverride: writerModelOverride } : {}),
              }
              const result = await call('generate', payload)
              setJob(result.job)
              if (result?.job) clearTaskReferences(workId)
              if (options.openProgress) setWriterSheet('progress')
              showNotice('info', `${continuation ? '续写' : '生成'}任务已开始，目标约 ${target} 字。${options.openProgress ? '进度显示在“进度”面板。' : '可继续阅读，进度显示在正文区下方。'}任务绑定原作品与章节 ${selectedChapter.id}，切到其他章节阅读不会改写它。${references.length ? '本次临时引用已随任务提交并清空。' : ''}`)
            } catch (error) { showError(error, '生成草稿', '已有章节和旧稿没有改动', '可检查模型设置或稍后重试') } finally { setBusy(false) }
          }
          const startGeneration = () => {
            const kind = genMode === 'continue' ? 'continue' : genMode
            launchGeneration(genMode === 'continue' ? 'chapter' : genMode, genTarget, genInstruction, {
              continuation: genMode === 'continue', kind, selection: writerSelectionFor(kind),
            })
          }
          const previewWriterContext = async () => {
            if (!bundle || !selectedChapter || !['snippet', 'chapter', 'continue'].includes(aiKind)) return
            const built = writerBuildGenerate(aiKind, genTarget, genInstruction)
            const errorText = writerTargetError(genTarget, aiKind)
            if (errorText) { showNotice('error', errorText); return }
            if (aiKind === 'continue' && !String(editorRef.current?.baseline || '').trim()) {
              showNotice('error', '当前章还没有可续写的已保存底稿；请先存一稿，或改用“整章”生成初稿。未保存草稿会保留。')
              return
            }
            setNotice(null)
            try { await writerContextPreview.preview(built.payload) }
            catch (error) { showError(error, '预览参考资料', '没有调用模型，正文与旧稿未改动', '请稍后再试一次') }
          }
          const overrideWriterPreview = async item => {
            const base = writerContextPreview.previewState.payload
            if (!base || !item?.id) return
            const kind = base.mode === 'snippet' ? 'snippet' : base.continuation ? 'continue' : 'chapter'
            const scopeKey = writerScopeKeyFor(kind)
            const next = knowledgeSelectionWithOverride(writerKnowledgeScopes.getSelection(scopeKey), item.id, true)
            writerKnowledgeScopes.replaceSelection(scopeKey, next)
            setNotice(null)
            try {
              await writerContextPreview.preview({
                ...base, knowledgeIds: next.selected, excludedKnowledgeIds: next.excluded, overrideExceptionIds: next.overrideExceptionIds,
              })
            } catch (error) { showError(error, '预览参考资料', '没有调用模型，正文与旧稿未改动', '请稍后再试一次') }
          }
          const mutateWriterPreviewSelection = async (item, updater) => {
            const base = writerContextPreview.previewState.payload
            if (!base || !item?.id) return
            const kind = base.mode === 'snippet' ? 'snippet' : base.continuation ? 'continue' : 'chapter'
            const scopeKey = writerScopeKeyFor(kind)
            const next = normalizeKnowledgeSelection(updater(writerKnowledgeScopes.getSelection(scopeKey)))
            writerKnowledgeScopes.replaceSelection(scopeKey, next)
            setNotice(null)
            try {
              await writerContextPreview.preview({
                ...base, knowledgeIds: next.selected, excludedKnowledgeIds: next.excluded, overrideExceptionIds: next.overrideExceptionIds,
              })
            } catch (error) { showError(error, '预览参考资料', '没有调用模型，正文与旧稿未改动', '请稍后再试一次') }
          }
          const excludeWriterPreviewItem = item => mutateWriterPreviewSelection(item, current => current.excluded.includes(item.id)
            ? { ...current, excluded: current.excluded.filter(id => id !== item.id) }
            : {
              ...current,
              excluded: [...current.excluded, item.id],
              selected: current.selected.filter(id => id !== item.id),
              overrideExceptionIds: current.overrideExceptionIds.filter(id => id !== item.id),
            })
          const manualWriterPreviewItem = item => mutateWriterPreviewSelection(item, current => ({
            ...current,
            selected: current.selected.includes(item.id) ? current.selected : [...current.selected, item.id],
            excluded: current.excluded.filter(id => id !== item.id),
          }))

          const changeAiKind = kind => {
            setAiKind(kind)
            if (kind === 'snippet') setGenTarget(prev => { const n = Number(prev); return n >= 100 && n <= 1200 ? n : 300 })
            else setGenTarget(prev => { const n = Number(prev); return n >= 300 && n <= 6000 ? n : 1500 })
          }
          const launchAiWrite = async () => {
            if (!bundle || !selectedChapter || jobRunning) return
            if (aiKind === 'snippet' || aiKind === 'chapter') {
              await launchGeneration(aiKind, genTarget, genInstruction, { openProgress: true, kind: aiKind, selection: writerSelectionFor(aiKind) })
              return
            }
            if (aiKind === 'continue') {
              const edNow = editorRef.current
              if (!String(edNow?.baseline || '').trim()) {
                showNotice('error', '当前章还没有可续写的已保存底稿；请先存一稿，或改用“整章”生成初稿。未保存草稿会保留。')
                return
              }
              await launchGeneration('chapter', genTarget, genInstruction, { openProgress: true, continuation: true, kind: 'continue', selection: writerSelectionFor('continue') })
              return
            }
            if (aiKind === 'batch') {
              const count = Math.max(1, Math.min(100, Math.round(Number(batchCount) || 1)))
              const target = Math.round(Number(genTarget) || 0)
              if (!Number.isFinite(target) || target < 300 || target > 6000) { showNotice('error', '连写每章目标字数需在 300–6000 之间。'); return }
              setBusy(true); setNotice(null)
              try {
                const selection = writerSelectionFor('batch')
                const workId = bundle.work.id
                const references = taskRefsForWork(workId)
                const result = await call('startBatch', {
                  workId, startChapterId: selectedChapter.id, count, targetChars: target,
                  instruction: genInstruction, autoReview: false, reviewInstructions: '',
                  knowledgeIds: selection.selected, excludedKnowledgeIds: selection.excluded, overrideExceptionIds: selection.overrideExceptionIds,
                  references,
                  ...(writerModelOverride ? { modelOverride: writerModelOverride } : {}),
                })
                setBatchInfo(result?.batch || null)
                if (result?.batch) clearTaskReferences(workId)
                setWriterSheet('progress')
                showNotice('info', `连写已开始：从 ${selectedChapter.id} 起，最多 ${count} 章。只会在作者已确认章纲并批准的范围内生成；每章写完即时保存，可在进度面板查看。${references.length ? '本次临时引用已随批次提交并清空，批次范围由后台保存。' : ''}`)
              } catch (error) { showError(error, '开始连写', '已写好的章节和旧稿没有改动', '可检查已确认的章节范围或稍后重试') } finally { setBusy(false) }
              return
            }
            if (aiKind === 'rewrite') {
              const target = Math.round(Number(genTarget) || 0)
              if (!Number.isFinite(target) || target < 300 || target > 6000) { showNotice('error', '重写目标字数需在 300–6000 之间。'); return }
              setBusy(true); setNotice(null)
              try {
                const res = await call('rewriteChapter', { workId: bundle.work.id, chapterId: selectedChapter.id, instructions: genInstruction || '', targetChars: target, ...(writerModelOverride ? { modelOverride: writerModelOverride } : {}) })
                if (res.generateJob) {
                  setJob(res.generateJob)
                  setWriterSheet('progress')
                  showNotice('info', '已开始整章重写（写作模型，旧版本与当前稿都保留）；进度显示在“进度”面板。')
                } else showNotice('info', '已提交重写请求。')
              } catch (error) { showError(error, '重写本章', '当前稿与旧稿都保留', '可稍后在“进度”里查看或重试') } finally { setBusy(false) }
            }
          }

          const cancelGeneration = async () => {
            if (!job) return
            setNotice(null)
            try {
              const result = await call('cancelJob', { workId: job.workId, jobId: job.jobId })
              setJob(result.job)
              if (isTerminalJob(result.job)) await syncTerminal(result.job)
            } catch (error) { showError(error, '停止生成', '已生成的正文和旧稿都保留', '可稍后在“进度”里刷新状态') }
          }

          const retryGeneration = async () => {
            if (!job || jobRunning) return
            setBusy(true); setNotice(null)
            try {
              const result = await call('retryJob', { workId: job.workId, jobId: job.jobId })
              setJob(result.job)
              showNotice('info', '已按同一请求参数重试，并重新读取当前模型设置。')
            } catch (error) { showError(error, '重试生成', '已有正文和旧稿没有改动', '可稍后再点“重试”') } finally { setBusy(false) }
          }

          const syncTerminal = async finalJob => {
            const savedId = finalJob.savedVersionId || finalJob.versionId || null
            const token = `${finalJob.jobId}:${finalJob.status}:${savedId || ''}`
            if (terminalSyncRef.current.has(token)) return
            terminalSyncRef.current.add(token)
            const notSelected = finalJob.selected === false
            const incomplete = finalJob.complete === false
            const staleNotice = () => {
              if (finalJob.status === 'done') {
                if (!savedId) {
                  showNotice('info', '生成已完成；没有新的正文版本，当前正文与编辑位置未改动。')
                  return
                }
                const savedLabel = nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, bundleRef.current?.chapters || []))
                const lead = incomplete ? `已生成并保存不完整残稿（${savedLabel}）` : `已生成并保存为${savedLabel}`
                const selectedNote = notSelected ? '；未替换当前选中的底稿' : ''
                showNotice(incomplete ? 'warn' : 'success', `${lead}（${displayChapterName(finalJob.chapterId)}）${selectedNote}。当前编辑状态或位置已变化，未自动载入正文，可在“任务进度”中打开。`)
              } else if (finalJob.status === 'cancelled') {
                showNotice('info', savedId
                  ? `已停止生成，已输出内容保留为残稿（${nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, bundleRef.current?.chapters || []))}，${displayChapterName(finalJob.chapterId)}）${notSelected ? '；未替换当前选中的底稿' : ''}。当前编辑状态或位置已变化，未自动载入。`
                  : '已停止生成。模型尚未输出正文，未产生新版本。')
              } else {
                const partial = savedId ? `；已输出内容保留为残稿（${nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, bundleRef.current?.chapters || []))}）${notSelected ? '，未替换当前选中的底稿' : ''}` : ''
                showNotice('error', `生成失败：${finalJob.error?.message || '未知错误'}${partial}。可点击“重试”重新请求。`)
              }
            }
            if (screenRef.current !== 'work' || bundleRef.current?.work?.id !== finalJob.workId) {
              staleNotice()
              return
            }
            const guard = captureEditorBarrier()
            if (!guard) {
              const retry = terminalRetryRef.current
              if (retry.token !== token) terminalRetryRef.current = { token, count: 0, timer: null }
              if (terminalRetryRef.current.count < 40) {
                terminalRetryRef.current.count += 1
                if (terminalRetryRef.current.timer) clearTimeout(terminalRetryRef.current.timer)
                terminalRetryRef.current.timer = setTimeout(() => {
                  terminalRetryRef.current.timer = null
                  terminalSyncRef.current.delete(token)
                  if (bundleRef.current?.work?.id === finalJob.workId && screenRef.current === 'work') syncTerminal(finalJob)
                  else staleNotice()
                }, 150)
                return
              }
              terminalSyncRef.current.delete(token)
              staleNotice()
              return
            }
            try {
              const previousBundle = bundleRef.current
              const next = await call('getWork', { workId: finalJob.workId })
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== finalJob.workId || screenRef.current !== 'work' || next?.work?.id !== finalJob.workId) {
                staleNotice()
                return
              }
              const previousCid = editorRef.current?.chapterId || selectedChapterRef.current || ''
              const previousChapter = (previousBundle?.chapters || []).find(item => item.id === previousCid) || null
              bundleRef.current = next
              setBundle(next)
              const cid = editorRef.current?.chapterId || selectedChapterRef.current || next.work.selectedChapterId
              const otherChapter = Boolean(cid && finalJob.chapterId && finalJob.chapterId !== cid)
              let keptDraft = false
              const nextChapter = (next.chapters || []).find(item => item.id === cid) || null
              if (cid && finalJob.chapterId === cid && savedId && !notSelected && nextChapter) {
                const ed = editorRef.current
                const serverBase = chapterBaseKey(nextChapter)
                const previousBase = chapterBaseKey(previousChapter)
                const editorBase = editorBaseKey(ed)
                const serverChanged = serverBase !== previousBase
                if (ed.chapterId === cid && ed.text !== ed.baseline) {
                  if (serverChanged && serverBase !== editorBase) {
                    keptDraft = true
                    setVersionConflict({
                      reason: 'external-live', chapterId: cid,
                      latestVersionId: savedId, latestSource: 'version', latestLabel: nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, next?.chapters || [])),
                    })
                  }
                } else if (serverChanged && serverBase !== editorBase && editorBase === previousBase) {
                  const selectedVersionArg = nextChapter.selectedVersionId
                    || (nextChapter.hasOriginal && serverBase === 'original' ? 'original' : undefined)
                  const result = await loadText(finalJob.workId, cid, selectedVersionArg, { request: guard, background: true })
                  if (result?.stale) { staleNotice(); return }
                  if (result?.keptDraft) keptDraft = true
                }
              }
              if (finalJob.status === 'done') {
                if (savedId && notSelected) {
                  showNotice(incomplete ? 'warn' : 'success', incomplete
                    ? `已生成并保存不完整残稿（${nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, next?.chapters || []))}，${displayChapterName(finalJob.chapterId)}），不是完整新稿；未替换当前选中的底稿，当前查看的稿件与未保存草稿保持原样，可在“任务进度”中打开。`
                    : `已生成并保存为${nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, next?.chapters || []))}（${displayChapterName(finalJob.chapterId)}），但未替换当前选中的底稿；当前查看的稿件与未保存草稿保持原样，可在“任务进度”中打开。`)
                } else if (savedId && incomplete) {
                  showNotice('warn', `已保存不完整残稿（${nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, next?.chapters || []))}，${displayChapterName(finalJob.chapterId)}），不是完整新稿。${otherChapter ? '当前正在查看其他章节，原稿未被改写；可在“任务进度”中打开所属章节与稿件。' : keptDraft ? '当前未保存修改已保留；请在提示条选择保留修改或载入新版本。' : '可在上方继续阅读或编辑；旧稿仍保留。'}`)
                } else {
                  showNotice('success', savedId
                    ? `已生成并保存为${nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, next?.chapters || []))}（${displayChapterName(finalJob.chapterId)}）。${otherChapter ? '当前正在查看其他章节，原稿未被改写；可在“任务进度”中打开所属章节与稿件。' : keptDraft ? '当前未保存修改已保留；请在提示条选择保留修改或载入新版本。' : '可在上方阅读或继续编辑；旧稿仍保留。'}`
                    : '生成已完成；没有新的正文版本。')
                }
              } else if (finalJob.status === 'cancelled') {
                showNotice('info', savedId
                  ? `已停止生成，已输出内容保留为残稿（${nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, next?.chapters || []))}）${notSelected ? '；未替换当前选中的底稿，当前查看的稿件与未保存草稿保持原样' : ''}。`
                  : '已停止生成。模型尚未输出正文，未产生新版本。')
              } else {
                const partial = savedId ? `；已输出内容保留为残稿（${nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, next?.chapters || []))}）${notSelected ? '，未替换当前选中的底稿' : ''}` : ''
                showNotice('error', `生成失败：${finalJob.error?.message || '未知错误'}${partial}。可点击“重试”重新请求。`)
              }
            } catch (error) {
              terminalSyncRef.current.delete(token)
              if (isEditorGuardCurrent(guard)) showError(error, '这一步', '已有内容没有改动', '请稍后再试一次')
            }
          }

          const conflictTakeLatest = async () => {
            const currentBundle = bundleRef.current
            if (!currentBundle || !versionConflict) return
            const info = versionConflict
            const cid = info.chapterId || selectedChapterRef.current || selectedChapterId
            const ed = editorRef.current
            if (!cid || selectedChapterRef.current !== cid || !ed || ed.chapterId !== cid) {
              setVersionConflict(null)
              showNotice('warn', '当前章节已切换，未载入旧提示中的版本。')
              return
            }
            const workId = currentBundle.work.id
            const guard = beginEditorRequest()
            const before = { text: ed.text, baseKey: editorBaseKey(ed) }
            setVersionConflict(null)
            setWriterSheet(null)
            setBusy(true); setNotice(null)
            try {
              const next = await call('getWork', { workId })
              if (!isEditorGuardCurrent(guard) || bundleRef.current?.work?.id !== workId || selectedChapterRef.current !== cid || screenRef.current !== 'work' || next?.work?.id !== workId) return
              bundleRef.current = next
              setBundle(next)
              const now = editorRef.current
              if (!now || now.chapterId !== cid) return
              if (now.text !== before.text || editorBaseKey(now) !== before.baseKey) {
                setVersionConflict(info)
                showNotice('warn', '载入最新版本期间正文又有修改；当前草稿已保留，请重新选择。')
                return
              }
              removeChapterDrafts(workId, cid)
              externalAckRef.current.delete(cid)
              const result = await loadText(workId, cid, info.latestVersionId || undefined, { ignoreDraft: true, forceLatest: true, request: guard })
              if (result?.stale) return
              if (result?.keptDraft) {
                showNotice('warn', '载入最新版本期间正文又有修改；当前草稿已保留，请重新选择。')
                return
              }
              showNotice('info', `已载入最新版本${info.latestLabel ? `（${info.latestLabel}）` : ''}，未保存的旧草稿已放弃。`)
            } catch (error) {
              if (isEditorGuardCurrent(guard)) showError(error, '载入最新版本', '你原来的未保存文字仍在当前界面会话中', '可重新点“刷新”或选择保留修改')
            } finally { setBusy(false); finishEditorRequest(guard) }
          }
          const conflictKeepDraft = () => {
            if (!bundle || !versionConflict) return
            const info = versionConflict
            const cid = info.chapterId
            if (info.reason === 'external-open' && info.draftKey) {
              const stored = draftsRef.current.get(info.draftKey)
              const draft = stored || {
                workId: bundle.work.id, chapterId: cid, baseKey: info.draftBaseKey,
                text: info.draftText, baseline: info.draftBaseline,
                selection: info.draftSelection || null, scrollRatio: info.draftScrollRatio || 0,
              }
              draftsRef.current.set(info.draftKey, draft)
              const source = draft.baseKey === 'original' ? 'original' : draft.baseKey === 'empty' ? 'empty' : 'version'
              const versionId = draft.baseKey === 'original' || draft.baseKey === 'empty' ? null : draft.baseKey
              const nextEditor = { chapterId: cid, source, versionId, text: draft.text, baseline: draft.baseline }
              editorRef.current = nextEditor
              setEditor(nextEditor)
              resetEditHistory(nextEditor)
              markEditorReady(cid)
              pendingRestoreRef.current = { selection: draft.selection || null, scrollRatio: draft.scrollRatio ?? 0 }
              externalAckRef.current.set(cid, { baseKey: info.latestSource === 'original' ? 'original' : (info.latestVersionId || 'empty') })
              showNotice('info', '已取回未保存修改；保存时会另存为新版本，旧稿仍保留。')
            } else if (info.reason === 'external-live') {
              externalAckRef.current.set(cid, { baseKey: info.latestSource === 'original' ? 'original' : (info.latestVersionId || 'empty') })
              showNotice('info', '已保留当前未保存修改；处理完后请点“保存”另存为新版本。')
            }
            setVersionConflict(null)
          }
          const conflictSaveMine = async () => {
            setVersionConflict(null)
            await doSaveVersion(true)
          }

          useEffect(() => {
            if (!job || !job.jobId || isTerminalJob(job)) return undefined
            let cancelled = false
            const workId = job.workId
            const jobId = job.jobId
            const tick = async () => {
              try {
                const result = await call('getJob', { workId, jobId })
                if (cancelled) return
                setJob(result.job)
                if (isTerminalJob(result.job)) await syncTerminal(result.job)
              } catch (error) {
                if (!cancelled) showNotice('error', `读取生成进度失败：${messageOf(error)}`)
              }
            }
            const timer = setInterval(tick, 650)
            tick()
            return () => { cancelled = true; clearInterval(timer) }
          }, [job?.jobId, job?.status])

          // Rendered fragments
          const renderShelfOverlays = () => {
            const shelfWork = shelfMenu ? works.find(item => item.id === shelfMenu.workId) || null : null
            const shelfMenuNode = shelfWork ? h(React.Fragment, null,
              h('div', { className: 'nw-context-backdrop', 'aria-hidden': true, onClick: () => setShelfMenu(null), onContextMenu: event => { event.preventDefault?.(); setShelfMenu(null) } }),
              h('div', {
                className: 'nw-context-menu nw-shelf-menu', role: 'menu', style: { left: shelfMenu.x, top: shelfMenu.y },
                'aria-label': `作品操作 ${shelfWork.title}`, onContextMenu: event => event.preventDefault?.(),
              },
                shelfMenu.mode === 'group'
                  ? h('div', { className: 'nw-context-field' },
                    h('span', { className: 'nw-label' }, '设置分组'),
                    h('input', {
                      className: 'nw-input nw-shelf-group-input', value: shelfMenu.groupValue || '', autoFocus: true, disabled: busy,
                      placeholder: '留空为未分组', 'aria-label': `设置《${shelfWork.title}》的分组`,
                      onChange: event => setShelfMenu(prev => prev ? { ...prev, groupValue: event.target.value } : prev),
                      onBlur: event => commitShelfGroup(shelfWork, event.currentTarget?.value ?? event.target?.value),
                      onKeyDown: event => {
                        if (event.nativeEvent?.isComposing || event.keyCode === 229) return
                        if (event.key === 'Enter') { event.preventDefault(); commitShelfGroup(shelfWork, event.currentTarget?.value ?? event.target?.value) }
                        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation?.(); setShelfMenu(null) }
                      },
                    }))
                  : h(React.Fragment, null,
                    h('button', {
                      type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy,
                      onClick: () => setShelfMenu(prev => prev ? { ...prev, mode: 'group', groupValue: shelfWork.group || '' } : prev),
                    }, '设置分组…'),
                    h('button', {
                      type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy,
                      onClick: () => { setShelfMenu(null); triggerShelfCoverPicker(shelfWork) },
                    }, shelfWork.hasCover ? '更换封面' : '选择封面'),
                    shelfWork.hasCover ? h('button', {
                      type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy,
                      onClick: () => openRemoveCoverConfirm(shelfWork),
                    }, '恢复默认封面') : null,
                    h('div', { className: 'nw-context-sep' }),
                    h('button', {
                      type: 'button', role: 'menuitem', className: 'nw-menu-item nw-menu-danger', disabled: busy,
                      onClick: () => openWorkTrashConfirm(shelfWork),
                    }, '移入回收站')))
            ) : null
            const shelfConfirmNode = confirmDialog && !(view === 'work' && bundle) ? h('div', { className: 'nw-confirm-overlay' },
              h('div', { className: 'nw-confirm-dialog', role: 'dialog', 'aria-modal': true, 'aria-label': confirmDialog.title },
                h('div', { className: 'nw-confirm-title' }, confirmDialog.title),
                h('div', { className: 'nw-confirm-message' }, confirmDialog.message),
                renderTrashOutcomeOptions(confirmDialog),
                h('div', { className: 'nw-row' }, (confirmDialog.actions || []).map((action, index) => h('button', {
                  key: index, type: 'button', className: `nw-btn ${action.danger ? 'nw-btn-danger' : (index === 0 ? 'nw-btn-ghost' : 'nw-btn-primary')}`,
                  onClick: () => action.onPick(confirmDialog),
                }, action.label))))) : null
            return h(React.Fragment, null, shelfMenuNode, shelfConfirmNode)
          }
          const renderHome = () => {
            const lastWork = works.find(item => item.id === prefs.lastWorkId) || null
            const lastChapter = prefs.lastChapterTitle || (prefs.lastChapterId ? '上次章节（章节信息待加载）' : '回到上次章节')
            const groups = Array.from(new Set(works.map(work => work.group).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'zh-CN'))
            const activeGroup = homeGroup === 'all' || homeGroup === 'ungrouped' || groups.includes(homeGroup) ? homeGroup : 'all'
            const tokens = homeQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
            const filteredWorks = works.filter(work => {
              if (activeGroup === 'ungrouped' && work.group) return false
              if (activeGroup !== 'all' && activeGroup !== 'ungrouped' && work.group !== activeGroup) return false
              if (!tokens.length) return true
              const haystack = [work.title, work.author, work.group, work.purpose, work.stats?.lastChapterTitle].join('\n').toLowerCase()
              return tokens.every(token => haystack.includes(token))
            })
            const sortedWorks = filteredWorks.slice().sort((left, right) => {
              if (homeSort === 'title') return String(left.title || '').localeCompare(String(right.title || ''), 'zh-CN')
              if (homeSort === 'words') return (Number(right.stats?.existingWords) || 0) - (Number(left.stats?.existingWords) || 0) || String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''))
              if (homeSort === 'created') return String(right.createdAt || '').localeCompare(String(left.createdAt || ''))
              return String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''))
            })
            const ungroupedCount = works.filter(work => !work.group).length
            const setViewMode = mode => {
              setHomeView(mode)
              updateUiPrefs({ shelfView: mode })
            }
            return h('div', { className: 'nw-home-inner' },
                h(Notice, { notice, onDismiss: () => setNotice(null) }),
                h('div', { className: 'nw-home-heading' },
                  h('div', null,
                    h('h1', { className: 'nw-home-title' }, '我的作品')),
                  h('div', { className: 'nw-home-actions' },
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openImport('both') }, '导入 TXT / MD'),
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => { setNotice(null); setModal('new') } }, '＋ 新建作品'))),
                lastWork ? h('section', { className: 'nw-continue', 'aria-label': '继续上次创作' },
                  h('div', { className: 'nw-continue-info' },
                    h('div', { className: 'nw-continue-kicker' }, '继续上次创作'),
                    h('div', { className: 'nw-continue-title' }, lastWork.title),
                    h('div', { className: 'nw-continue-meta' }, `${lastChapter} · ${lastWork.author || '未填作者'} · ${lastWork.chapterCount || 0} 章${prefs.lastOpenedAt ? ` · ${fmtTime(prefs.lastOpenedAt)}` : ''}`)),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: () => openWork(lastWork.id, prefs.lastChapterId || undefined) }, '继续写作')) : null,
                loading ? h('div', { className: 'nw-muted', role: 'status' }, '正在读取作品列表…') : null,
                !loading && works.length === 0 ? h('div', { className: 'nw-empty-home' },
                  h('div', { className: 'nw-empty-icon' }, h(Icon, { size: 34 })),
                  h('div', { className: 'nw-card-title' }, '书架还是空的'),
                  h('div', { className: 'nw-muted' }, '新建一部原创作品，或导入已有的 TXT / Markdown 全文。'),
                  h('div', { className: 'nw-home-actions' },
                    h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: () => { setNotice(null); setModal('new') } }, '新建原创作品'),
                    h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: () => openImport('both') }, '导入已有小说'))) : null,
                !loading && works.length > 0 ? h(React.Fragment, null,
                  h('div', { className: 'nw-studio-toolbar' },
                    h('input', {
                      className: 'nw-input', value: homeQuery, placeholder: '本地搜索书名、作者、分组或最近章节…',
                      'aria-label': '搜索我的作品', onChange: event => setHomeQuery(event.target.value),
                    }),
                    h('select', {
                      className: 'nw-select', value: homeSort, 'aria-label': '排序作品',
                      onChange: event => { const next = event.target.value; setHomeSort(next); updateUiPrefs({ shelfSort: next }) },
                    },
                    h('option', { value: 'recent' }, '按最近更新'),
                    h('option', { value: 'title' }, '按书名'),
                    h('option', { value: 'words' }, '按已统计字数'),
                    h('option', { value: 'created' }, '按创建时间')),
                    h('div', { className: 'nw-row', role: 'group', 'aria-label': '切换书架显示方式' },
                      h('button', { type: 'button', className: 'nw-chip', 'aria-pressed': homeView === 'grid', onClick: () => setViewMode('grid') }, '封面'),
                      h('button', { type: 'button', className: 'nw-chip', 'aria-pressed': homeView === 'list', onClick: () => setViewMode('list') }, '列表'))),
                  h('div', { className: 'nw-row', role: 'group', 'aria-label': '按分组筛选作品' },
                    h('button', { type: 'button', className: 'nw-chip', 'aria-pressed': activeGroup === 'all', onClick: () => setHomeGroup('all') }, `全部 ${works.length}`),
                    h('button', { type: 'button', className: 'nw-chip', 'aria-pressed': activeGroup === 'ungrouped', onClick: () => setHomeGroup('ungrouped') }, `未分组 ${ungroupedCount}`),
                    groups.map(name => h('button', {
                      key: name, type: 'button', className: 'nw-chip', 'aria-pressed': activeGroup === name,
                      onClick: () => setHomeGroup(name),
                    }, `${name} ${works.filter(work => work.group === name).length}`))),
                  h('section', { 'aria-label': '作品书架' },
                    h('div', { className: 'nw-shelf-head' },
                      h('div', { className: 'nw-section-title' }, `书架 · ${sortedWorks.length} 部${sortedWorks.length !== works.length ? `（共 ${works.length} 部）` : ''}`),
                      h('span', { className: 'nw-muted nw-small' }, '字数来自已保存的当前选中稿')),
                    sortedWorks.length === 0 ? h('div', { className: 'nw-empty-home' },
                      h('div', { className: 'nw-card-title' }, '没有符合条件的作品'),
                      h('div', { className: 'nw-muted' }, '换个关键词或分组筛选，或清除当前筛选。'),
                      h('div', { className: 'nw-home-actions' },
                        h('button', { type: 'button', className: 'nw-btn', onClick: () => { setHomeQuery(''); setHomeGroup('all') } }, '清除筛选')))
                      : h('div', { className: `nw-shelf-books ${homeView === 'list' ? 'is-list' : ''}` }, sortedWorks.map(work => shelfBookTree({
                        call, work, viewMode: homeView, busy,
                        isLast: work.id === prefs.lastWorkId,
                        onOpen: item => openWork(item.id),
                        onMenu: openShelfMenuAt,
                        onCoverFile: saveWorkCover,
                      }))))) : null)
          }

          const renderStats = () => {
            const totalWords = works.reduce((sum, work) => sum + (Number(work.stats?.existingWords) || 0), 0)
            const unknownChapters = works.reduce((sum, work) => sum + (Number(work.stats?.unknownChapters) || 0), 0)
            const trackedWorks = works.filter(work => work.stats?.tracked)
            const netWords = trackedWorks.reduce((sum, work) => sum + (Number(work.stats.tracked.netWords) || 0), 0)
            const addedWords = trackedWorks.reduce((sum, work) => sum + (Number(work.stats.tracked.addedWords) || 0), 0)
            const removedWords = trackedWorks.reduce((sum, work) => sum + (Number(work.stats.tracked.removedWords) || 0), 0)
            const today = localDayKey()
            const todayNet = trackedWorks.reduce((sum, work) => sum + (Number(work.stats.tracked.days?.[today]?.netWords) || 0), 0)
            const enabledAt = trackedWorks.map(work => work.stats.tracked.enabledAt).filter(Boolean).sort()[0] || ''
            return h('div', { className: 'nw-home-inner' },
              h(Notice, { notice, onDismiss: () => setNotice(null) }),
              h('div', { className: 'nw-home-heading' },
                h('div', null,
                  h('h1', { className: 'nw-home-title' }, '码字统计')),
                h('div', { className: 'nw-home-actions' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: loading || busy, onClick: loadWorks }, loading ? '刷新中…' : '刷新统计'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: goWorks }, '作品书架'))),
              h('div', { className: 'nw-stat-cards' },
                h('div', { className: 'nw-stat-card' },
                  h('span', { className: 'nw-muted nw-small', title: '取各章当前选中的已保存版本或导入原文已记录字数；旧章节缺字数记录时仅显示已统计范围。' }, '现存字数（已保存的当前稿）'),
                  h('span', { className: 'nw-stat-num' }, `${fmtNumber(totalWords)} 字`),
                  h('span', { className: 'nw-muted nw-small' }, unknownChapters > 0 ? `另有 ${unknownChapters} 章缺少记录，未计入；不是全书精确值` : `覆盖 ${works.length} 部作品的全部在册章节`)),
                h('div', { className: 'nw-stat-card' },
                  h('span', { className: 'nw-muted nw-small', title: '只累计启用后的手动保存净变化；AI 生成、审稿修订、回退和快照恢复不计入。' }, '启用后净增（手动保存）'),
                  h('span', { className: 'nw-stat-num' }, trackedWorks.length ? `${signedNumber(netWords)} 字` : '尚无记录'),
                  h('span', { className: 'nw-muted nw-small' }, trackedWorks.length
                    ? `写入 ${fmtNumber(addedWords)} 字 / 删减 ${fmtNumber(removedWords)} 字 · 今日 ${signedNumber(todayNet)} 字`
                    : '首次手动“存一稿”后开始累计')),
                h('div', { className: 'nw-stat-card' },
                  h('span', { className: 'nw-muted nw-small' }, '统计起点与范围'),
                  h('span', { className: 'nw-stat-num' }, enabledAt ? fullTime(enabledAt) : '尚未启用记录'),
                  h('span', { className: 'nw-muted nw-small' }, '仅统计手动保存的净变化')),),
              loading ? h('div', { className: 'nw-muted', role: 'status' }, '正在读取统计…')
                : works.length === 0 ? h('div', { className: 'nw-empty-home' },
                  h('div', { className: 'nw-card-title' }, '还没有作品'),
                  h('div', { className: 'nw-muted' }, '新建或导入作品后，这里会显示码字统计。'),
                  h('div', { className: 'nw-home-actions' },
                    h('button', { type: 'button', className: 'nw-btn', onClick: goWorks }, '作品书架')))
                  : h('section', { 'aria-label': '各作品码字统计' },
                    h('div', { className: 'nw-section-title', style: { marginBottom: 8 } }, `分作品 · ${works.length} 部`),
                    h('div', { className: 'nw-list' }, works.map(work => {
                      const stats = work.stats || {}
                      const tracked = stats.tracked
                      const words = stats.existingKnown ? `${fmtNumber(stats.existingWords)} 字` : `已统计 ${fmtNumber(stats.existingWords)} 字 · ${Number(stats.unknownChapters) || 0} 章未计`
                      return h('article', { key: work.id, className: 'nw-note-card' },
                        h('div', { className: 'nw-row-between' },
                          h('div', { className: 'nw-shelf-title' }, work.title),
                          h('span', { className: 'nw-tag' }, kindText(work.kind))),
                        h('div', { className: 'nw-muted nw-small' }, `现存：${words} · ${work.chapterCount || 0} 章`),
                        h('div', { className: 'nw-muted nw-small' }, tracked
                          ? `启用后净增 ${signedNumber(tracked.netWords)} 字（写入 ${fmtNumber(tracked.addedWords)} / 删减 ${fmtNumber(tracked.removedWords)}，${tracked.trackedSaves} 次手动保存${tracked.untrackedSaves ? `；另有 ${tracked.untrackedSaves} 次旧稿缺少可比字数` : ''}）· 起于 ${fmtTime(tracked.enabledAt) || '—'}`
                          : '启用后增量：尚无记录（首次手动保存后开始统计）'),
                        h('div', { className: 'nw-muted nw-small' }, stats.lastChapterTitle
                          ? `最近编辑：${stats.lastChapterTitle}${stats.lastEditedAt ? ` · ${fmtTime(stats.lastEditedAt)}` : ''}`
                          : `更新于 ${fmtTime(work.updatedAt) || '—'}`))
                    }))))
          }

          const renderSettings = () => h('div', { className: 'nw-home-inner' },
            h(Notice, { notice, onDismiss: () => setNotice(null) }),
            h('div', { className: 'nw-home-heading' },
              h('div', null,
                h('h1', { className: 'nw-home-title' }, '设置')),
              h('div', { className: 'nw-home-actions' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: goWorks }, '作品书架'))),
            h('div', { className: 'nw-settings-grid' },
              h('article', { className: 'nw-card nw-settings-card' },
                h('div', { className: 'nw-section-title' }, '外观与排版'),
                h('div', { className: 'nw-muted nw-small' }, '主题、界面字号、资料字号与正文纸张排版。'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => setWriterSheet('settings') }, '打开外观设置')),
              h('article', { className: 'nw-card nw-settings-card' },
                h('div', { className: 'nw-section-title' }, '模型与用量'),
            h('div', { className: 'nw-muted nw-small' }, '查看各功能路由、模型与用量、价格估算。'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setNotice(null); setModal('models') } }, '打开模型设置')),
              h('article', { className: 'nw-card nw-settings-card' },
                h('div', { className: 'nw-section-title' }, '查找与快捷键'),
                h('div', { className: 'nw-muted nw-small' }, '设置全局查找快捷键，隐藏不常用入口。'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => openSearch(true) }, '打开查找设置')),
              h('article', { className: 'nw-card nw-settings-card' },
                h('div', { className: 'nw-section-title' }, '数据与恢复'),
                h('div', { className: 'nw-muted nw-small' }, '删除的章节或作品先进入可恢复回收站。'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => goStudioSection('trash') }, '打开回收站'))))

          const renderNotes = () => h(NotesLibrary, {
            call,
            notice,
            onDismissNotice: () => setNotice(null),
            onOpenNote: openNoteInWork,
            onBackHome: goWorks,
          })

          const renderTrash = () => h(TrashLibrary, {
            call,
            onRestored: loadWorks,
            onBackHome: goWorks,
          })

          const renderStudio = (section, content) => {
            const navItems = [
              ['works', '我的作品'], ['apprentice', '学徒'], ['notes', '灵感库'], ['stats', '码字统计'],
              ['tasks', '任务中心'], ['trash', '回收站'], ['settings', '设置'],
            ]
            const navIcons = { works: 'book', apprentice: 'sparkles', notes: 'file', stats: 'chart', tasks: 'checkCircle', trash: 'trash', settings: 'settings' }
            const compact = containerWidth < 760
            if (compact) {
              return h('div', { className: 'nw-home nw-studio-home is-compact' },
                h('div', { className: 'nw-studio-mobile-nav' },
                  h('strong', null, '小说工作室'),
                  h('select', {
                    className: 'nw-select', 'aria-label': '工作室导航', value: section,
                    onChange: event => goStudioSection(event.target.value),
                  }, navItems.map(([key, label]) => h('option', { key, value: key }, label))),
                  bundleRef.current && section !== 'apprentice'
                    ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: returnToWork }, '返回写作')
                    : null),
                h('main', { className: 'nw-studio-main' }, content))
            }
            return h('div', { className: 'nw-home nw-studio-home' },
              h('aside', { className: 'nw-studio-nav', 'aria-label': '工作室导航' },
                h('div', { className: 'nw-studio-nav-title' }, h(Icon, { size: 18 }), '小说工作室'),
                navItems.map(([key, label]) => h('button', {
                  key, type: 'button', className: 'nw-studio-nav-item',
                  'aria-current': section === key ? 'page' : undefined,
                  'aria-pressed': section === key,
                  onClick: () => goStudioSection(key),
                }, h(DockIcon, { name: navIcons[key], size: 17 }), label)),
                bundleRef.current && section !== 'apprentice'
                  ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary nw-studio-back', disabled: busy, onClick: returnToWork }, '返回写作')
                  : null),
              h('main', { className: 'nw-studio-main' }, content))
          }

          const renderApprentice = () => h(ApprenticeView, {
            call, notice, onDismissNotice: () => setNotice(null),
            onImport: () => openImport('learn'),
            onBackHome: goWorks,
            onBackWork: bundle ? returnToWork : null,
            shelfRevision, learningTarget, onTargetOpened: () => setLearningTarget(null),
            receipt: apprenticeReceipt,
            onClearReceipt: () => setApprenticeReceipt(null),
            onOpenEvidence: openEvidence,
            onNotice: value => { if (value) showNotice(value.kind || 'info', value.text || '') },
          })

          const renderTasks = () => h(TaskCenter, {
            call,
            works,
            initialWorkId: bundle?.work?.id || '',
            backLabel: bundle ? '返回写作' : '作品书架',
            onOpenTask: (task, versionId) => openWork(task.workId, task.chapterId || undefined, null, versionId),
            onBack: () => {
              if (bundleRef.current) returnToWork()
              else goWorks()
            },
          })

          const renderStudioView = () => {
            if (view === 'work' && bundle) return renderWork()
            if (view === 'tasks') return renderStudio('tasks', renderTasks())
            if (view === 'apprentice') return renderStudio('apprentice', renderApprentice())
            if (view === 'notes') return renderStudio('notes', renderNotes())
            if (view === 'stats') return renderStudio('stats', renderStats())
            if (view === 'trash') return renderStudio('trash', renderTrash())
            if (view === 'settings') return renderStudio('settings', renderSettings())
            return renderStudio('works', renderHome())
          }

          const renderWorksList = () => h('div', { className: 'nw-body' },
            h(Notice, { notice, onDismiss: () => setNotice(null) }),
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: () => { setNotice(null); setModal('new') } }, '＋ 新建作品'),
              h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: () => openImport('both') }, '导入 TXT / MD'),
              h('span', { className: 'nw-spacer' }),
              h('span', { className: 'nw-muted nw-small' }, `${works.length} 部作品`)),
            loading ? h('div', { className: 'nw-muted', role: 'status' }, '正在读取作品列表…') : null,
            !loading && works.length === 0 ? h('div', { className: 'nw-card nw-empty' },
              h('div', { className: 'nw-empty-icon' }, h(Icon, { size: 34 })),
              h('div', { className: 'nw-card-title' }, '还没有作品'),
              h('div', { className: 'nw-muted' }, '从一句灵感新建原创，或导入已有的 TXT / Markdown 全文。'),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-primary', onClick: () => setModal('new') }, '新建原创作品'),
                h('button', { type: 'button', className: 'nw-btn', onClick: () => openImport('both') }, '导入已有小说'))) : null,
            h('div', { className: 'nw-list' }, works.map(work => h('div', {
              key: work.id, className: 'nw-item nw-item-clickable', role: 'button', tabIndex: 0,
              'aria-label': `打开作品 ${work.title}`,
              onClick: () => { if (!busy) openWork(work.id) },
              onKeyDown: event => { if ((event.key === 'Enter' || event.key === ' ') && !busy) { event.preventDefault(); openWork(work.id) } },
            },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-item-title' }, work.title),
              h('span', { className: 'nw-tag' }, kindText(work.kind))),
            h('div', { className: 'nw-muted nw-small' }, `${work.author || '未填作者'} · ${work.chapterCount || 0} 章${work.purpose ? ` · ${purposeText(work.purpose)}` : ''} · 更新于 ${fmtTime(work.updatedAt)}`),
            work.splitNeedsManualAttention ? h('div', { className: 'nw-tag nw-tag-accent' }, '待手动分章校正') : null))))

          const renderSearchOverlay = () => {
            const groupMap = new Map()
            let index = 0
            for (const result of searchResults) {
              const groupName = result.kind === 'feature' ? (result.group || '功能') : result.group
              if (!groupMap.has(groupName)) groupMap.set(groupName, [])
              groupMap.get(groupName).push({ ...result, index: index++ })
            }
            const groups = Array.from(groupMap.entries()).map(([name, items]) => ({ name, items }))
            const hasQuery = searchQuery.trim().length > 0
          const hideCandidates = LEGACY_PAGES
            return h('div', {
              className: 'nw-search-backdrop',
              onMouseDown: event => { if (event.target === event.currentTarget) closeSearch() },
            },
              h('div', { className: 'nw-search-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': tt('search.title') },
                h('div', { className: 'nw-search-head' },
                  h('span', { className: 'nw-muted', 'aria-hidden': true }, h(Icon, { size: 16 })),
                  h('input', {
                    ref: searchInputRef, className: 'nw-search-input', value: searchQuery, spellCheck: false, autoComplete: 'off',
                    placeholder: tt('search.placeholder'), 'aria-label': '查找功能、作品和章节',
                    onChange: event => setSearchQuery(event.target.value),
                  }),
                  h('kbd', { className: 'nw-kbd' }, shortcutLabel(shortcut)),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', onClick: closeSearch }, '关闭')),
                h('div', { className: 'nw-search-body', ref: searchListRef, role: 'listbox', 'aria-label': '查找结果' },
                  groups.length === 0 ? h('div', { className: 'nw-search-empty' },
                    h('div', { className: 'nw-section-title' }, hasQuery ? '没有找到匹配的内容' : '还没有可查找的内容'),
                    h('div', { className: 'nw-muted nw-small' }, hasQuery
                      ? '换个日常词试试，比如“伏笔”“导入”“改对白”；当前作品里的章节也可以直接搜。'
                      : '可以先新建或导入一部作品，或设置查找快捷键。'),
                    h('div', { className: 'nw-row' },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-primary nw-btn-small', onClick: () => { closeSearch(); setNotice(null); openImport('both') } }, '导入小说'),
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { closeSearch(); setNotice(null); setModal('new') } }, '新建作品'))) : null,
                  groups.map(group => h('div', { key: group.name },
                    h('div', { className: 'nw-search-group' }, group.name),
                    group.items.map(item => h('button', {
                      key: item.id, type: 'button', role: 'option', 'aria-selected': searchCursor === item.index,
                      className: 'nw-search-item', 'data-search-index': item.index,
                      onMouseEnter: () => setSearchCursor(item.index),
                      onClick: () => runSearchItem(item),
                    },
                    h('span', { className: 'nw-search-item-main' },
                      h('span', { className: 'nw-search-item-title' }, item.title),
                      item.desc ? h('span', { className: 'nw-search-item-desc' }, item.desc) : null),
                    h('span', { className: `nw-tag nw-search-item-tag ${item.tag === '已隐藏' ? 'nw-tag-accent' : ''}` }, item.tag)))))),
                h('div', { className: 'nw-search-foot' },
                  h('span', null, '↑↓ 选择 · Enter 打开 · Esc 关闭'),
                  h('span', { className: 'nw-spacer' }),
                  h('button', {
                    type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost',
                    onClick: () => { setSearchSettingsOpen(prev => !prev); setRecordingShortcut(false); setShortcutError('') },
                  }, searchSettingsOpen ? '收起快捷键设置' : '快捷键与入口设置')),
                searchSettingsOpen ? h('div', { className: 'nw-search-settings' },
                  h('div', { className: 'nw-section-title' }, '查找快捷键'),
                  h('label', { className: 'nw-checkrow' },
                    h('input', {
                      type: 'checkbox', checked: shortcut.enabled !== false,
                      onChange: event => {
                        const next = normalizeShortcut({ ...shortcut, enabled: event.target.checked })
                        setShortcut(next)
                        updateUiPrefs({ shortcut: next })
                      },
                    }), '启用全局查找快捷键'),
                  h('div', { className: 'nw-row' },
                    h('span', { className: 'nw-muted' }, `当前：${shortcutLabel(shortcut)}`),
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: shortcut.enabled === false, onClick: () => { setRecordingShortcut(true); setShortcutError('') } }, recordingShortcut ? '请按新快捷键…' : '改键'),
                    h('button', {
                      type: 'button', className: 'nw-btn nw-btn-small',
                      onClick: () => {
                        setRecordingShortcut(false); setShortcutError('')
                        const next = normalizeShortcut(SHORTCUT_DEFAULTS)
                        setShortcut(next); updateUiPrefs({ shortcut: next })
                      },
                    }, '恢复 Ctrl+K')),
                  shortcutError ? h('div', { className: 'nw-alert nw-alert-warn' }, shortcutError) : null,
                  h('div', { className: 'nw-muted nw-small' }, '在输入框里打字时不会抢占快捷键；与 DSH 冲突时可以改键或关闭。'),
                  h('div', { className: 'nw-section-title', style: { marginTop: 4 } }, '隐藏不常用入口'),
                  h('div', { className: 'nw-muted nw-small' }, '隐藏只影响导航显示，不删除正文、学习记录或作品数据；仍可从查找打开。'),
                  h('div', { className: 'nw-hide-grid' }, hideCandidates.map(([key, label]) => h('label', { key, className: 'nw-checkrow' },
                    h('input', {
                      type: 'checkbox', checked: !hiddenTabs.includes(key),
                      onChange: event => {
                        const visible = event.target.checked
                        const nextSet = new Set(hiddenTabs)
                        if (visible) nextSet.delete(key)
                        else nextSet.add(key)
                        const nextHidden = Array.from(nextSet)
                        setHiddenTabs(nextHidden)
                        updateUiPrefs({ hiddenTabs: nextHidden })
                        if (!visible && workTab === key) setWorkTab('write')
                      },
                    }), label)))) : null))
          }

          const renderJobPanel = () => {
            if (!job) return null
            const running = !isTerminalJob(job)
            const target = job.request?.targetChars || 300
            const modeLabel = job.request?.continuation ? '续写（接着已保存底稿）' : job.mode === 'snippet' ? '短片段' : '整章草稿'
            const jobChapter = (bundle?.chapters || []).find(item => item.id === job.chapterId) || null
            const boundHere = job.chapterId === selectedChapterId
            const totalChars = Number(job.chars) || 0
            const anchorChars = Math.max(0, Number(job.anchorChars) || 0)
            const newChars = job.newChars !== undefined && job.newChars !== null && Number.isFinite(Number(job.newChars))
              ? Math.max(0, Number(job.newChars))
              : Math.max(0, totalChars - anchorChars)
            const pct = job.status === 'done' ? 100 : Math.min(95, Math.max(4, Math.round(newChars / Math.max(1, target * 1.1) * 100)))
            const savedId = job.savedVersionId || job.versionId || null
            const notSelected = job.selected === false
            const incomplete = job.complete === false || (job.partialSaved === true && job.complete !== true)
            const indeterminate = running && !newChars
            const attemptItems = (job.attempts || []).map(attempt => h('li', { key: attempt.index, className: attempt.status },
              h('div', { className: 'nw-row-between' },
                h('span', null, `第 ${attempt.index} 次（${modelRoleText(attempt.role)}）：请求 ${attempt.requested?.provider || attempt.provider}/${attempt.requested?.model || attempt.model} · 来源 ${modelSourceText(attempt.source || attempt.requested?.source)}`),
                h('span', null, attempt.status === 'done' ? '成功' : attempt.status === 'running' ? '调用中' : attempt.status === 'cancelled' ? '已停止' : '失败')),
              attempt.fallbackReason?.message || attempt.fallbackReason?.code ? h('div', null, `备用原因：${[attempt.fallbackReason.message, attempt.fallbackReason.code, attempt.fallbackReason.llmCode, attempt.fallbackReason.status ? `HTTP ${attempt.fallbackReason.status}` : ''].filter(Boolean).join(' · ')}`) : null,
              attempt.error ? h('div', null, `${attempt.error.llmCode ? `[${attempt.error.llmCode}] ` : ''}${attempt.error.message || ''}`) : null,
              h('div', null, attemptUsageText(attempt))))
            return h('div', { className: 'nw-card', 'aria-live': 'polite' },
              h('div', { className: 'nw-row-between' },
                h('div', { className: 'nw-section-title' }, '生成进度'),
                h('span', { className: `nw-tag ${job.status === 'done' ? 'nw-tag-accent' : job.status === 'failed' ? 'nw-tag-error' : ''}` }, statusText(job))),
              h('div', { className: 'nw-muted nw-small' }, `${modeLabel} · 目标约 ${job.request?.targetChars || '?'} 字 · 新增 ${newChars} 字 / 当前共 ${totalChars} 字`),
              h('div', { className: 'nw-muted nw-small' }, `归属：作品《${bundle?.work?.title || '未命名作品'}》 · 章节 ${nwChapterDisplayName(jobChapter || job.chapterId || '', writerChapterIndex)}${boundHere ? '' : ' · 当前正在查看其他章节，任务仍绑定原章节且不会改写当前章'}`),
              h('div', { className: 'nw-progress', role: 'progressbar', 'aria-label': '生成进度', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct },
                h('div', { className: `nw-progress-fill ${indeterminate ? 'indeterminate' : ''}`, style: { width: `${indeterminate ? 36 : pct}%` } })),
              job.actual ? h('div', { className: 'nw-muted nw-small' }, requestedModelLine(job.actual, job.hostActualModel)) : null,
              attemptItems.length ? h('ul', { className: 'nw-attempts' }, attemptItems) : null,
              job.status === 'done' && savedId ? h('div', { className: `nw-alert ${incomplete ? 'nw-alert-warn' : 'nw-alert-success'}` },
                incomplete ? `已保存不完整残稿 ${savedId}${notSelected ? '，未替换当前选中的底稿' : ''}；尚未生成完整新稿。` : (notSelected ? `新稿已保存为 ${savedId}，未替换当前选中的底稿。` : `正文已先保存为 ${savedId}。`)) : null,
              job.status === 'cancelled' && savedId ? h('div', { className: 'nw-alert nw-alert-warn' }, `已停止生成，已输出内容保留为残稿 ${savedId}${notSelected ? '；未替换当前选中的底稿' : ''}。`) : null,
              job.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' },
                h('div', null, job.error.message || '生成失败。'),
                job.error.details?.llmCode || job.error.details?.status ? h('div', { className: 'nw-small' }, `错误码：${job.error.details?.llmCode || ''}${Number.isFinite(job.error.details?.status) ? ` · HTTP ${job.error.details.status}` : ''}`) : null,
                savedId ? h('div', { className: 'nw-small' }, `已输出内容已保留为不完整残稿 ${savedId}${notSelected ? '，未替换当前选中的底稿' : '，可在上方继续阅读或编辑'}。`) : null,
                job.partialSaved && savedId ? null : h('div', { className: 'nw-small' }, '没有可保留的输出正文。')) : null,
              h('div', { className: 'nw-muted nw-small' }, usageLine(job.usage, '本次用量')),
              job.saveError ? h('div', { className: 'nw-alert nw-alert-error' }, `残稿保存失败：${job.saveError}`) : null,
              job.context ? h(ContextUsage, { context: job.context, chapters: bundle?.chapters, title: 'AI 写作资料与请求记录' }) : null,
              h('div', { className: 'nw-row' },
                running ? h('button', { type: 'button', className: 'nw-btn nw-btn-danger', onClick: cancelGeneration }, '停止生成') : null,
                !running ? h('button', { type: 'button', className: 'nw-btn', onClick: retryGeneration }, '重试') : null,
                job.chapterId && (!boundHere || savedId) ? h('button', {
                  type: 'button', className: 'nw-btn nw-btn-small', disabled: busy,
                  onClick: () => openChapterFromTab(job.chapterId, savedId || undefined),
                }, savedId ? `打开所属章节与稿件（${nwVersionDisplayName(savedId, nwFindVersionMeta(savedId, selectedChapter))}）` : '打开所属章节') : null,
                job.status === 'done' && savedId && !incomplete ? h('button', {
                  type: 'button', className: 'nw-btn nw-btn-small', disabled: busy,
                  onClick: async () => { await openChapterFromTab(job.chapterId, savedId); setWorkTab('history') },
                }, '对照旧稿') : null,
                running ? h('span', { className: 'nw-muted nw-small' }, '停止后已输出内容会保留为残稿。') : null))
          }

          const writerChapterIndex = nwBuildChapterIndex(bundle?.chapters || [], { fullDirectory: true })
          const writerChapterLabel = (target, recordedTitle = '') => typeof target === 'object' && target !== null
            ? nwChapterDisplayName(target, writerChapterIndex, { recordedTitle })
            : nwChapterDisplayName(target || '', writerChapterIndex, { recordedTitle })
          const writerVersionLabel = versionId => nwVersionDisplayName(versionId, nwFindVersionMeta(versionId, selectedChapter, bundle?.chapters))

          const renderVersionControls = () => {
            if (!selectedChapter) return null
            const options = []
            if (selectedChapter.hasOriginal) options.push({ value: 'original', label: '导入原文' })
            ;(selectedChapter.versions || []).slice().reverse().forEach(version => options.push({ value: version.id, label: versionLabel(version) }))
            if (options.length === 0) options.push({ value: '', label: '空白底稿' })
            const currentValue = editor.source === 'original' ? 'original' : (editor.versionId || '')
            return h('div', { className: 'nw-field' },
              h('span', { className: 'nw-label' }, '阅读 / 选择底稿（旧稿不覆盖）'),
              h('div', { className: 'nw-row', role: 'group', 'aria-label': `${writerChapterLabel(selectedChapter)}：选择章节底稿或旧稿` }, options.map(option => h('button', {
                key: option.value || 'empty', type: 'button', className: 'nw-chip',
                'aria-pressed': currentValue === option.value, disabled: busy,
                onClick: () => { if (currentValue !== option.value) selectVersion(option.value) },
              }, option.label))))
          }

          const renderConflictBanner = () => {
            if (!versionConflict) return null
            const info = versionConflict
            let text = ''
            let buttons = []
            if (info.reason === 'save') {
              text = `保存前检测到新的已保存版本${info.latestLabel ? `（${info.latestLabel}）` : ''}。当前编辑基于更早的底稿，请选择如何处理。`
              buttons = [
                h('button', { key: 'mine', type: 'button', className: 'nw-btn nw-btn-primary nw-btn-small', disabled: busy, onClick: conflictSaveMine }, '把我的修改另存为新版本'),
                h('button', { key: 'latest', type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: conflictTakeLatest }, '放弃修改，载入最新版本'),
                h('button', { key: 'later', type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', onClick: () => setVersionConflict(null) }, '稍后'),
              ]
            } else if (info.reason === 'external-open') {
              text = `检测到更新版本${info.latestLabel ? `（${info.latestLabel}）` : ''}，而这一章还有你未保存的修改。`
              buttons = [
                h('button', { key: 'mine', type: 'button', className: 'nw-btn nw-btn-primary nw-btn-small', disabled: busy, onClick: conflictKeepDraft }, '取回我的未保存修改'),
                h('button', { key: 'latest', type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: conflictTakeLatest }, '保留最新版本'),
              ]
            } else {
              text = `新的已保存版本${info.latestLabel ? `（${info.latestLabel}）` : ''}已产生；当前还有未保存的修改。`
              buttons = [
                h('button', { key: 'mine', type: 'button', className: 'nw-btn nw-btn-primary nw-btn-small', disabled: busy, onClick: conflictKeepDraft }, '保留我的修改'),
                h('button', { key: 'latest', type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: conflictTakeLatest }, '载入最新版本'),
              ]
            }
            return h('div', { className: 'nw-conflict', role: 'status' },
              h('div', null, text),
              h('div', { className: 'nw-row' }, buttons))
          }

          const renderWriterTop = () => {
            const chapters = bundle?.chapters || []
            const index = chapters.findIndex(item => item.id === selectedChapterId)
            const prevChapter = index > 0 ? chapters[index - 1] : null
            const nextChapter = index >= 0 && index < chapters.length - 1 ? chapters[index + 1] : null
            const versionOptions = []
            if (selectedChapter?.hasOriginal) versionOptions.push({ value: 'original', label: originalLabel(selectedChapter) })
            ;(selectedChapter?.versions || []).slice().reverse().forEach(version => versionOptions.push({ value: version.id, label: versionLabel(version) }))
            if (versionOptions.length === 0) versionOptions.push({ value: '', label: '空白底稿' })
            const currentVersionValue = editor.source === 'original' ? 'original' : (editor.versionId || '')
            const jump = cid => {
              if (cid && cid !== selectedChapterId) selectChapter(cid)
            }
            const versionSelect = h('select', {
              key: 'version', className: 'nw-select nw-version-select', value: currentVersionValue, disabled: busy || !selectedChapter,
              'aria-label': '选择阅读底稿或旧稿', title: versionOptions.find(option => option.value === currentVersionValue)?.label || '切换底稿或旧稿（旧稿不会覆盖）',
              onChange: event => { const value = event.target.value; if (value !== currentVersionValue) selectVersion(value) },
            }, versionOptions.map(option => h('option', { key: option.value || 'empty', value: option.value, title: option.label }, option.label)))
            const hist = editHistoryRef.current
            const histCurrent = hist.key === editHistoryKey(editor)
            const canUndo = histCurrent && hist.past.length > 0
            const canRedo = histCurrent && hist.future.length > 0
            if (focusMode && immersive) {
              return h('div', { className: 'nw-writer-top is-immersive' },
                h('button', {
                  type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', title: '退出沉浸，回到专注模式',
                  onClick: () => setImmersive(false),
                }, h(DockIcon, { name: 'focus', size: 16 }), '退出沉浸'))
            }
            const focusControls = focusMode
              ? [
                  h('button', { key: 'focus-tool', type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', 'aria-pressed': true, title: '退出专注模式', onClick: toggleFocus }, h(DockIcon, { name: 'focus', size: 16 }), '退出专注'),
                  h('button', { key: 'immersive', type: 'button', className: 'nw-btn nw-btn-small', disabled: chapterAddOpen, title: '进入沉浸：暂时隐藏所有辅助区', onClick: () => { persistCurrentDraft(); setRailDrawer(null); setImmersive(true) } }, h(DockIcon, { name: 'focus', size: 16 }), '沉浸'),
                ]
              : [h('button', { key: 'focus-tool', type: 'button', className: 'nw-btn nw-btn-small', 'aria-pressed': false, title: '专注模式：收起目录，仍可临时查资料', onClick: toggleFocus }, h(DockIcon, { name: 'focus', size: 16 }), '专注')]
            const tools = [
              h('button', {
                key: 'chapters', type: 'button', className: 'nw-btn nw-btn-small nw-writer-icon-btn',
                'aria-label': leftVisible ? '收起章节列表' : '展开章节列表', 'aria-expanded': leftVisible,
                title: leftVisible ? '收起章节列表' : '展开章节列表', onClick: toggleLeft,
              }, h(DockIcon, { name: 'list', size: 16 })),
              h('button', { key: 'undo', type: 'button', className: 'nw-btn nw-btn-small nw-writer-icon-btn', disabled: busy || !canUndo, title: '撤销（Ctrl+Z）', 'aria-label': '撤销', onClick: () => stepEditHistory('undo') }, h(DockIcon, { name: 'undo', size: 16 })),
              h('button', { key: 'redo', type: 'button', className: 'nw-btn nw-btn-small nw-writer-icon-btn', disabled: busy || !canRedo, title: '重做（Ctrl+Y / Ctrl+Shift+Z）', 'aria-label': '重做', onClick: () => stepEditHistory('redo') }, h(DockIcon, { name: 'redo', size: 16 })),
              h('button', { key: 'prev', type: 'button', className: 'nw-btn nw-btn-small nw-writer-icon-btn', disabled: busy || chapterAddOpen || !prevChapter, title: prevChapter ? `上一章：${writerChapterLabel(prevChapter)}` : '已是第一章', 'aria-label': '上一章', onClick: () => prevChapter && jump(prevChapter.id) }, h(DockIcon, { name: 'chevronLeft', size: 16 })),
              h('button', { key: 'next', type: 'button', className: 'nw-btn nw-btn-small nw-writer-icon-btn', disabled: busy || chapterAddOpen || !nextChapter, title: nextChapter ? `下一章：${writerChapterLabel(nextChapter)}` : '已是最后一章', 'aria-label': '下一章', onClick: () => nextChapter && jump(nextChapter.id) }, h(DockIcon, { name: 'chevronRight', size: 16 })),
              h('button', { key: 'format', type: 'button', className: `nw-btn nw-btn-small ${writerSheet === 'format' ? 'nw-btn-primary' : ''}`, disabled: busy || !selectedChapter, 'aria-expanded': writerSheet === 'format', title: '一键排版：先预览，可撤销；不写入首行缩进空格', onClick: openFormatSheet }, h(DockIcon, { name: 'format', size: 16 }), '排版'),
              h('button', { key: 'find', ref: findButtonRef, type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || !selectedChapter, 'aria-label': '本章查找替换', 'aria-expanded': findBar.open, title: '本章查找/替换（Ctrl+F）', onClick: toggleFindBar }, h(DockIcon, { name: 'search', size: 16 }), '查找'),
              h('button', { key: 'split', type: 'button', className: `nw-btn nw-btn-small ${split.open ? 'nw-btn-primary' : ''}`, disabled: busy || !selectedChapter, 'aria-pressed': split.open, title: '双栏对照：右侧只读看其他章节、原文或旧版本', onClick: toggleSplit }, h(DockIcon, { name: 'split', size: 16 }), split.open ? '收起双栏' : '双栏'),
              ...focusControls,
              h('button', { key: 'info-tool', type: 'button', className: 'nw-btn nw-btn-small', 'aria-pressed': detailVisible, title: detailVisible ? '收起写作资料' : '展开写作资料', onClick: toggleInfo }, h(DockIcon, { name: 'book', size: 16 }), '资料'),
              h('span', { key: 'grow', className: 'nw-writer-grow' }),
              versionSelect,
              h('button', { key: 'history', type: 'button', className: 'nw-btn nw-btn-small nw-writer-icon-btn', disabled: busy || !selectedChapter, title: '历史版本与恢复入口', 'aria-label': '历史版本', onClick: () => goWorkTab('history') }, h(DockIcon, { name: 'history', size: 16 })),
            ]
            return h('div', { className: 'nw-writer-top' }, ...tools)
          }

          const paperStyle = {
            '--nw-reader-font': READER_FONTS[reader.font] || READER_FONTS.system,
            '--nw-reader-size': `${reader.fontSize}px`,
            '--nw-reader-line': String(reader.lineHeight),
            '--nw-reader-gap': `${reader.paraGap}em`,
            '--nw-reader-indent': `${reader.indent}em`,
            '--nw-reader-width': `${reader.width}px`,
          }

          const renderWriterMiddle = () => {
            const chapter = selectedChapter
            if (!chapter) return h('div', { className: 'nw-editor-scroll' },
              h('div', { className: 'nw-editor-paper', 'data-theme': reader.theme, 'data-bg': reader.background, style: paperStyle },
                h('div', { className: 'nw-card nw-empty' },
                  h('div', { className: 'nw-card-title' }, '还没有章节'),
                  h('div', { className: 'nw-muted' }, '先新增一章，再开始写正文或整理资料。'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: openAddChapter }, '＋ 新增章节'))))
            const chapterVolume = chapter.volume || (Array.isArray(bundle?.volumes) ? bundle.volumes.find(item => item.id === chapter.volumeId) : null)
            const volumeLabel = chapterVolume
              ? (String(chapterVolume.title || '').trim() || `第${chapterVolume.order || '?'}卷`)
              : ((bundle?.volumes || []).length ? '未分卷' : '')
            const chapterLoad = editorLoadState.chapterId === chapter.id ? editorLoadState : null
            if (editorLoadState.status === 'loading' && editorLoadState.foreground) {
              return h('div', { className: 'nw-editor-scroll' },
                h('div', { className: 'nw-editor-paper', 'data-theme': reader.theme, 'data-bg': reader.background, style: paperStyle },
                  h('div', { className: 'nw-muted', role: 'status' }, '正在读取章节正文…')))
            }
            if (chapterLoad && chapterLoad.status === 'error' && !chapterLoad.verified) {
              return h('div', { className: 'nw-editor-scroll' },
                h('div', { className: 'nw-editor-paper', 'data-theme': reader.theme, 'data-bg': reader.background, style: paperStyle },
                  h('div', { className: 'nw-alert nw-alert-error', role: 'alert' },
                    `读取章节正文失败：${chapterLoad.error || '未知错误'}。当前没有改动已保存稿件，也不会把空白内容保存成新版本。`),
                  h('div', { className: 'nw-row' },
                    h('button', {
                      type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy,
                      onClick: () => {
                        if (selectedChapterRef.current === chapter.id) reloadWork(undefined, chapter.id, { workId: bundle.work.id })
                        else openChapterFromTab(chapter.id)
                      },
                    }, '重试读取'))))
            }
            const renderSplitPane = () => {
              const chapters = bundle?.chapters || []
              const rightChapter = chapters.find(item => item.id === split.chapterId) || null
              const rightVersions = []
              if (rightChapter?.hasOriginal) rightVersions.push({ value: 'original', label: originalLabel(rightChapter) })
              ;(rightChapter?.versions || []).slice().reverse().forEach(version => rightVersions.push({ value: version.id, label: versionLabel(version) }))
              let selectedLabel = '当前选中（已保存）'
              if (rightChapter) {
                if (rightChapter.selectedVersionId) {
                  const selectedVersion = (rightChapter.versions || []).find(version => version.id === rightChapter.selectedVersionId)
                  selectedLabel = selectedVersion ? versionLabel(selectedVersion) : nwVersionDisplayName(rightChapter.selectedVersionId, null)
                } else if (rightChapter.hasOriginal) selectedLabel = '导入原文（当前选中）'
                else selectedLabel = '空白底稿'
              }
              const versionChoices = [{ value: 'selected', label: selectedLabel }, ...rightVersions]
              const query = split.query
              const splitMatches = literalMatches(splitData.text, query, false)
              const activeMatch = splitMatches.length ? Math.min(Math.max(splitMatchIndex, 0), splitMatches.length - 1) : -1
              const parts = highlightedParts(splitData.text, query, false)
              return h('aside', { className: 'nw-split-pane', 'aria-label': '双栏对照（只读）' },
                h('div', { className: 'nw-split-head' },
                  h('div', { className: 'nw-split-title-row' },
                    h('div', { className: 'nw-split-title', title: rightChapter ? writerChapterLabel(rightChapter) : '' }, `对照 · ${rightChapter ? writerChapterLabel(rightChapter) : '未选择章节'}`),
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭双栏对照', onClick: () => setSplit(prev => ({ ...prev, open: false })) }, '关闭')),
                  h('div', { className: 'nw-split-pickers' },
                    h('select', {
                      className: 'nw-select', 'aria-label': '对照章节', value: split.chapterId,
                      onChange: event => changeSplitSource({ chapterId: event.target.value, versionKey: 'selected' }),
                    }, chapters.map(item => h('option', { key: item.id, value: item.id }, writerChapterLabel(item)))),
                    h('select', {
                      className: 'nw-select', 'aria-label': '对照底稿', value: split.versionKey,
                      onChange: event => changeSplitSource({ versionKey: event.target.value }),
                    }, versionChoices.map(option => h('option', { key: option.value, value: option.value, title: option.label }, option.label)))),
                  h('div', { className: 'nw-split-search' },
                    h('input', {
                      className: 'nw-input', value: split.query, placeholder: '在右栏中查找…', 'aria-label': '在对照栏中查找',
                      onChange: event => { const value = event.target.value; setSplit(prev => ({ ...prev, query: value })); setSplitMatchIndex(0) },
                    }),
                    query.trim() ? h('span', { className: 'nw-muted nw-small' }, splitMatches.length ? `${activeMatch + 1}/${splitMatches.length}` : '0 处') : null,
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', disabled: !splitMatches.length, title: '上一处匹配', 'aria-label': '对照栏上一处匹配', onClick: () => setSplitMatchIndex(value => { const current = Math.min(Math.max(value, 0), splitMatches.length - 1); return (current - 1 + splitMatches.length) % splitMatches.length }) }, '‹'),
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', disabled: !splitMatches.length, title: '下一处匹配', 'aria-label': '对照栏下一处匹配', onClick: () => setSplitMatchIndex(value => { const current = Math.min(Math.max(value, 0), splitMatches.length - 1); return (current + 1) % splitMatches.length }) }, '›'),
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', title: '重新读取右栏内容', 'aria-label': '刷新双栏对照', onClick: () => { setSplitRefreshTick(value => value + 1) } }, '刷新'))),
                h('div', { className: 'nw-split-scroll', ref: splitScrollRef },
                  h('div', { className: 'nw-muted nw-small nw-split-note' },
                    `${splitData.loading ? '正在读取…' : splitData.source === 'original' ? '导入原文（只读）' : splitData.versionId ? `底稿 ${writerVersionLabel(splitData.versionId)}（只读）` : '空白底稿（只读）'} · 右栏只读，不影响左侧底稿和未保存草稿。`),
                  splitData.loading ? h('div', { className: 'nw-muted nw-small', role: 'status' }, '正在读取对照内容…')
                    : splitData.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `读取失败：${splitData.error}`)
                      : !splitData.text ? h('div', { className: 'nw-muted nw-small' }, '这一底稿没有正文。')
                        : h('div', { className: 'nw-split-text' }, parts.map((part, partIndex) => part.match >= 0
                          ? h('mark', {
                            key: `m-${partIndex}`, className: `nw-split-mark ${part.match === activeMatch ? 'is-current' : ''}`,
                            ref: part.match === activeMatch ? el => { if (el) splitCurrentMarkRef.current = el } : undefined,
                          }, part.text)
                          : h('span', { key: `t-${partIndex}` }, part.text)))))
            }
            const editorPane = h('div', { className: 'nw-editor-scroll', ref: editorScrollRef, onScroll: handleEditorScroll },
              h('div', { className: 'nw-editor-paper', 'data-theme': reader.theme, 'data-bg': reader.background, style: paperStyle },
                h('div', { className: 'nw-paper-head' },
                  h('div', { className: 'nw-paper-heading' },
                    volumeLabel ? h('div', { className: 'nw-paper-volume' }, volumeLabel) : null,
                    renaming?.type === 'paper' && renaming.id === chapter.id
                      ? h(InlineRenameInput, {
                        key: `paper-rename-${chapter.id}`, initial: writerChapterLabel(chapter), ariaLabel: '章题',
                        className: 'nw-inline-rename-paper', onSave: title => savePaperTitleRename(chapter.id, title), onCancel: () => setRenaming(null),
                      })
                      : h('div', {
                        className: 'nw-paper-title', title: `${writerChapterLabel(chapter)} · 双击重命名`,
                        onDoubleClick: event => { event.preventDefault(); event.stopPropagation(); startPaperRename(chapter) },
                      }, writerChapterLabel(chapter))),
                  h('div', { className: 'nw-paper-meta', title: writerChapterLabel(chapter) }, `${editor.source === 'original' ? '导入原文' : editor.versionId ? `底稿 ${writerVersionLabel(editor.versionId)}` : '空白底稿'}${dirty ? ' · 未保存草稿' : ''}`)),
                editor.source === 'original'
                ? h('div', { className: 'nw-muted nw-small', style: { marginBottom: 12, opacity: .7 } }, '原文只读；编辑后保存会新建版本。')
                  : null,
                h(EditableText, {
                  value: editor.text, disabled: busy, apiRef: editableApiRef,
                  onChange: handleEditorChange, onSelectionChange: handleEditorSelection, onSelectionMenu: openSelectionMenu,
                  onUndoRedo: stepEditHistory, onOpenFindReplace: openFindBar,
                  placeholder: editor.source === 'original' ? '当前显示导入原文。原文只读保留，编辑后保存只会创建新的草稿。' : '在这里写正文…',
                  ariaLabel: '章节正文编辑器（划选或 Shift+F10 打开选段菜单）',
                })))
            return h('div', { className: `nw-writer-stage ${split.open ? 'has-split' : ''}` },
              editorPane,
              split.open ? renderSplitPane() : null)
          }

          const renderWriterBottom = () => {
            const loadPending = editorLoadState.status === 'loading' && editorLoadState.foreground
            const loadFailed = editorLoadState.status === 'error' && !editorLoadState.verified
            const saveState = loadFailed ? '读取失败' : loadPending ? '正在读取…' : dirty ? '未保存草稿' : busy ? '处理中…' : editor.source === 'original' ? '原文只读' : editor.versionId ? `已保存 · ${writerVersionLabel(editor.versionId)}` : '空白底稿'
            const statusKind = loadFailed ? 'error' : loadPending ? 'busy' : dirty ? 'dirty' : busy ? 'busy' : editor.source === 'original' ? 'readonly' : editor.versionId ? 'saved' : 'blank'
            const jobIssue = Boolean(job && (job.error || job.saveError || job.status === 'failed'))
            const countNode = h('span', { key: 'count', className: 'nw-writer-count', title: `含空白 ${editor.text.length} 字符` }, `本章 ${wordCount} 字`)
            const statusNode = h('span', { key: 'status', className: `nw-writer-status is-${statusKind}`, role: 'status' }, saveState)
            const saveNode = h('button', {
              key: 'save', type: 'button', className: `nw-btn ${dirty ? 'nw-btn-primary' : 'nw-btn-ghost'}`,
              disabled: busy || !dirty || !editor.text.trim() || !editorLoadState.verified
                || editorLoadState.status === 'loading' || editorLoadState.chapterId !== (selectedChapter?.id || ''),
              title: '保存为新的一稿（旧稿保留）', onClick: saveManualVersion,
            }, h(DockIcon, { name: 'save', size: 16 }), '存一稿')
            const aiNode = h('button', {
              key: 'ai', type: 'button', className: `nw-btn ${writerSheet === 'ai' ? 'nw-btn-primary' : ''}`, disabled: busy || !selectedChapter,
              'aria-expanded': writerSheet === 'ai', title: '展开 AI 写作：短段、整章、连写、重写',
              onClick: () => setWriterSheet(writerSheet === 'ai' ? null : 'ai'),
            }, h(DockIcon, { name: 'sparkles', size: 16 }), jobRunning ? h('span', { className: 'nw-writer-running' }, h('span', { className: 'nw-writer-dot' }), 'AI 写作') : 'AI 写作')
            const taskNode = h('button', {
              key: 'task', type: 'button',
              className: `nw-btn nw-writer-task ${writerSheet === 'progress' ? 'nw-btn-primary' : ''} ${jobRunning ? 'is-attention' : ''} ${jobIssue ? 'is-error' : ''}`,
              disabled: !selectedChapter, 'aria-expanded': writerSheet === 'progress',
              title: jobRunning ? '有生成任务进行中，查看进度' : jobIssue ? '任务出现异常，查看详情' : '查看本章参考记录、版本操作与后台任务',
              onClick: () => setWriterSheet(writerSheet === 'progress' ? null : 'progress'),
            }, jobRunning ? h('span', { className: 'nw-writer-running' }, h('span', { className: 'nw-writer-dot' }), '任务') : (jobIssue ? '任务失败' : '任务'))
            return h('div', { className: `nw-writer-bottom ${jobRunning ? 'has-active-job' : ''}` },
              countNode, h('span', { key: 'sep', className: 'nw-writer-status-sep' }, '·'), statusNode, h('span', { className: 'nw-writer-grow' }),
              saveNode, aiNode, h('button', {
                key: 'chat', type: 'button', className: 'nw-btn',
                disabled: busy || !editorLoadState.verified || editorLoadState.status === 'loading' || editorLoadState.chapterId !== selectedChapter?.id,
                onMouseDown: event => event.preventDefault(),
                onClick: () => runSelectionDiscuss(null, true, '', '对话创作', '续写'),
              }, '对话创作'), taskNode)
          }

          const renderAiSheet = () => {
            const options = [
              ['snippet', '短段', '生成约 100–1200 字的小段草稿'],
              ['chapter', '整章', '生成完整一章草稿（300–6000 字）'],
              ['continue', '续写', '从当前已保存底稿最后一句接着写，不重写已有内容'],
              ['batch', '连写', '在已批准范围内从当前章连续写多章'],
              ['rewrite', '重写', '按本次要求重写当前章，旧稿保留'],
            ]
            const hints = {
              snippet: '这一小段想看的场景、语气或必须包含的细节；留空则按作品资料与章节目标写。',
              chapter: '本章想推进的情节、语气或必须包含的细节；留空则按作品资料与章节目标写。',
              continue: '续写方向，例如：承接刚才的动作，让对话更克制；留空则按章纲与前文自然续写。基于已保存底稿，未保存草稿会保留。',
              batch: '本批统一要求；每章仍按各自章纲推进。只有已确认章纲并批准的连续章节才会生成。',
              rewrite: '重写方向，例如：节奏更紧凑、加强对话交锋、去掉解释；旧版本全部保留。',
            }
            const launchLabel = { snippet: '生成短段', chapter: '生成整章', continue: '开始续写', batch: '开始连写', rewrite: '开始重写' }[aiKind]
            const supportsKnowledge = ['snippet', 'chapter', 'continue', 'batch'].includes(aiKind)
            const previewable = ['snippet', 'chapter', 'continue'].includes(aiKind)
            const writerSelection = supportsKnowledge ? writerSelectionFor(aiKind) : normalizeKnowledgeSelection(EMPTY_KNOWLEDGE_SELECTION)
            const builtPreview = previewable ? writerBuildGenerate(aiKind, genTarget, genInstruction) : null
            const activePreviewState = builtPreview ? writerContextPreview.forPayload(builtPreview.payload) : null
            return h(React.Fragment, null,
              h('div', { className: 'nw-writer-backdrop', onClick: () => setWriterSheet(null) }),
              h('div', { className: 'nw-writer-sheet is-ai', role: 'dialog', 'aria-label': 'AI 写作' },
                h('div', { className: 'nw-sheet-head' },
                  h('div', { className: 'nw-sheet-title' }, 'AI 写作'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭 AI 写作', onClick: () => setWriterSheet(null) }, '×')),
                h('div', { className: 'nw-ai-modes' }, options.map(([kind, label, desc]) => h('button', {
                  key: kind, type: 'button', className: 'nw-ai-mode', 'aria-pressed': aiKind === kind,
                  disabled: jobRunning || busy, onClick: () => changeAiKind(kind),
                }, h('strong', null, label), h('span', null, desc)))),
              h('div', { className: 'nw-ai-fields' },
                  h('div', { style: { flex: '0 1 118px' } }, field('目标字数', h('input', {
                    className: 'nw-input', type: 'number', value: genTarget, disabled: jobRunning || busy,
                    min: aiKind === 'snippet' ? 100 : 300, max: aiKind === 'snippet' ? 1200 : 6000,
                    onChange: event => setGenTarget(event.target.value),
                  }))),
                  aiKind === 'batch' ? h('div', { style: { flex: '0 1 110px' } }, field('连写章数', h('input', {
                    className: 'nw-input', type: 'number', min: 1, max: 100, value: batchCount, disabled: jobRunning || busy,
                    onChange: event => setBatchCount(event.target.value),
                  }))) : null),
                field('本次要求（可空）', h('textarea', {
                  className: 'nw-textarea', rows: 3, value: genInstruction, disabled: jobRunning || busy,
                  placeholder: hints[aiKind], onChange: event => setGenInstruction(event.target.value),
                })),
                h(ModelOverrideControl, { call, value: writerModelOverride, onChange: setWriterModelOverride, disabled: jobRunning || busy, label: '本次写作模型' }),
                supportsKnowledge ? h('div', { className: 'nw-section-title' }, aiKind === 'batch' ? '本批学徒写法规则（每章按场景重新筛选）' : 'AI 这次参考了什么（学徒写法）') : h('div', { className: 'nw-section-title' }, 'AI 这次参考了什么'),
                supportsKnowledge && aiKind === 'batch' ? h('div', { className: 'nw-muted nw-small' }, '本批保存手选/排除/例外覆盖规则；每章仍按各自章纲与场景筛选。') : null,
                supportsKnowledge && aiKind !== 'batch' ? h('div', { className: 'nw-muted nw-small' }, '手选与排除按当前作品、章节和模式分别保存；预览与生成使用同一组参数。') : null,
                supportsKnowledge ? h(KnowledgeSelectionControls, {
                  items: writerKnowledge.items, loading: writerKnowledge.loading, error: writerKnowledge.error,
                  selection: writerSelection, disabled: jobRunning || busy, onReload: writerKnowledge.reload,
                  onChange: next => writerKnowledgeScopes.replaceSelection(writerScopeKeyFor(aiKind), next),
                }) : h('div', { className: 'nw-muted nw-small' }, '整章重写不选用学徒写法；原稿与旧版本保留。'),
                h('div', { className: 'nw-row' },
                  previewable ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: jobRunning || busy || !selectedChapter, onClick: previewWriterContext }, '预览这次参考') : null,
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: jobRunning || busy, onClick: launchAiWrite }, jobRunning ? '正在生成…' : launchLabel),
                  jobRunning
                    ? h('span', { className: 'nw-muted nw-small' }, '当前有生成任务，可在“进度”查看或停止。')
                    : h('span', { className: 'nw-muted nw-small' }, aiKind === 'batch'
                      ? '仅使用已确认章纲并批准的连续范围；未批准会直接提示。'
                      : aiKind === 'continue'
                        ? '从当前已保存底稿接着写，另存新版本；未保存草稿不会被覆盖。'
                      : aiKind === 'rewrite'
                        ? '整章重写使用写作模型；原稿与旧版本保留。'
                      : '默认跟随写作阶段设置；成功正文先保存为新版本，失败或停止保留残稿。')),
                activePreviewState ? h(ContextPreviewCard, {
                  result: activePreviewState.result, loading: activePreviewState.loading, error: activePreviewState.error,
                  title: `AI 这次参考了什么 · ${selectedChapter?.title || '当前章'} · ${aiKind === 'snippet' ? '短段' : aiKind === 'continue' ? '续写' : '整章'}`,
                onRefresh: previewWriterContext, onClose: writerContextPreview.clear,
                  onOverrideException: overrideWriterPreview,
                  onExcludeTechnique: excludeWriterPreviewItem, onManualTechnique: manualWriterPreviewItem,
                  onRemoveReference: removeTaskReference,
                  refreshDisabled: jobRunning || busy,
                }) : null,
                job && job.context && job.chapterId === selectedChapterId ? h(ContextUsage, { context: job.context, chapters: bundle?.chapters, title: '最近一次写作请求记录' }) : null
            ))
          }

          const renderProgressSheet = () => {
            if (!selectedChapter) return null
            const chapters = bundle.chapters || []
            const index = chapters.findIndex(item => item.id === selectedChapterId) + 1
            const statusLabels = { running: '进行中', queued: '排队中', paused: '已暂停', 'awaiting-choice': '等待你的选择', done: '已完成', cancelled: '已结束', accepted: '已确认' }
            return h(React.Fragment, null,
              h('div', { className: 'nw-writer-backdrop', onClick: () => setWriterSheet(null) }),
              h('div', { className: 'nw-writer-sheet is-side', role: 'dialog', 'aria-label': '写作进度' },
                h('div', { className: 'nw-sheet-head' },
                  h('div', { className: 'nw-sheet-title' }, '进度'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭进度', onClick: () => setWriterSheet(null) }, '×')),
                h('div', { className: 'nw-progress-stats' },
                  h('div', null, '当前章节：', h('strong', null, `${index} / ${chapters.length} · ${selectedChapter.title}`)),
                  h('div', null, '本章字数：', h('strong', null, `${wordCount} 字`), `（含空白 ${editor.text.length}）`),
                  h('div', null, '已保存版本：', h('strong', null, `${selectedChapter.versionCount || 0} 个`)),
                  h('div', null, '编辑状态：', h('strong', null, dirty ? '有未保存草稿' : '已保存'))),
                h(ChapterContextHistory, { key: bundle.work.id + ':' + selectedChapterId, call, workId: bundle.work.id, chapterId: selectedChapterId, chapters }),
                h('details', { className: 'nw-details' }, h('summary', null, '写一章、采纳与回退'),
                  h('ol', { className: 'nw-details-body' },
                    h('li', null, '打开 AI 写作，填写要求并预览本次参考；生成后可核对记录与来源。'),
                    h('li', null, 'DSH 生成成功会另存新版本；T3 需另接 MCP，交到空章时自动采用，已有正文时仅按作者明确指令选版。外部模型发送状态未知。'),
                    h('li', null, '外部交稿后刷新版本，在双栏右侧选取候选合入左稿，再点“存一稿”。'),
                    h('li', null, '整稿采纳或回退，在编辑器底稿列表选对应版本；后台任务在任务中心查看。'))),
                job ? renderJobPanel() : h('div', { className: 'nw-muted nw-small' }, '当前没有生成任务；可在底部“AI 写作”发起。'),
                batchInfo ? h('div', { className: 'nw-info-card' },
                  h('div', { className: 'nw-section-title' }, '连写批次'),
                  h('div', { className: 'nw-muted nw-small' }, `${statusLabels[batchInfo.status] || batchInfo.status || '未知'} · 已完成 ${batchInfo.progress?.done ?? 0} / ${batchInfo.progress?.total ?? '?'}${batchInfo.cursor?.chapterId ? ` · 当前 ${nwChapterDisplayName(batchInfo.cursor.chapterId, writerChapterIndex, { recordedTitle: batchInfo.cursor.chapterTitle || '' })}` : ''}`),
                  batchInfo.pauseReason?.message ? h('div', { className: 'nw-small' }, batchInfo.pauseReason.message) : null,
                  h('div', { className: 'nw-row' },
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => goWorkTab('memory') }, '查看与控制连写批次'))) : null,
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => setWriterSheet('ai') }, 'AI 写作'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: refreshCurrent }, '刷新版本'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => {
                    setWriterSheet(null)
                    setSplit(prev => ({ ...prev, open: true, chapterId: selectedChapterId, versionKey: 'selected', query: '' }))
                  } }, '双栏对照本章'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => goWorkTab('history') }, '历史版本'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => goStudioSection('tasks') }, '任务中心'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => goWorkTab('review') }, '审稿与改稿')),
                h('details', { className: 'nw-details' }, h('summary', null, '详情（保存位置）'), h('div', { className: 'nw-details-body' }, `数据目录：novel-workshop-data/works/bundle.work.id · 原文与每次保存的稿子分别保存，旧稿只选不删。`)))
            )
          }

          const renderSettingsSheet = () => {
            const rangeRow = (label, key, min, max, step, format) => h('label', { key, className: 'nw-range-row' },
              h('span', null, label),
              h('input', { type: 'range', min, max, step, value: reader[key], onChange: event => updateReader({ [key]: Number(event.target.value) }) }),
              h('span', { className: 'nw-range-val' }, format(reader[key])))
            const readerChoices = (legend, fieldName, options) => h('fieldset', { className: 'nw-reader-section' },
              h('legend', null, legend),
              h('div', { className: 'nw-row' }, options.map(([value, label]) => h('button', {
                key: value, type: 'button', className: 'nw-chip', 'aria-pressed': reader[fieldName] === value,
                onClick: () => updateReader({ [fieldName]: value }),
              }, label))))
            const READER_PRESETS = [
              ['书卷日间', { theme: 'day', paperTone: 'theme', background: 'plain', font: 'serif' }],
              ['暖纸精读', { theme: 'warm', paperTone: 'cream', background: 'paper', font: 'serif' }],
              ['深夜专注', { theme: 'night', paperTone: 'dark', background: 'plain', font: 'system' }],
            ]
            return h(React.Fragment, null,
              h('div', { className: 'nw-appearance-backdrop', onClick: () => setWriterSheet(null) }),
              h('div', { className: 'nw-writer-sheet nw-appearance-sheet', role: 'dialog', 'aria-label': '外观与排版' },
                h('div', { className: 'nw-sheet-head' },
                  h('div', { className: 'nw-sheet-title' }, '外观与排版'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭外观与排版', onClick: () => setWriterSheet(null) }, '×')),
                h('div', { className: 'nw-section-title' }, '配色与纸张'),
                h('fieldset', { className: 'nw-reader-section' },
                  h('legend', null, '一键预设'),
                  h('div', { className: 'nw-row' }, READER_PRESETS.map(([label, preset]) => h('button', {
                    key: label, type: 'button', className: 'nw-chip', 'aria-label': label, title: label,
                    'aria-pressed': reader.theme === preset.theme && reader.paperTone === preset.paperTone && reader.background === preset.background && reader.font === preset.font,
                    onClick: () => updateReader(preset),
                  }, label)))),
                readerChoices('全插件配色', 'theme', READER_THEMES),
                readerChoices('正文底色（独立于界面）', 'paperTone', PAPER_TONES),
                readerChoices('正文纹理', 'background', READER_BACKGROUNDS),
                h('div', { className: 'nw-section-title' }, '排版与字号'),
                readerChoices('界面字号', 'interfaceSize', INTERFACE_SIZES),
                h('fieldset', { className: 'nw-reader-section' },
                  h('legend', null, '资料字号（右侧资料、目录与面板，独立于界面和正文）'),
                  rangeRow('资料字号', 'infoSize', 14, 22, 1, value => `${value} px`)),
                field('字体', h('select', { className: 'nw-select', value: reader.font, onChange: event => updateReader({ font: event.target.value }) },
                  h('option', { value: 'system' }, '系统默认'),
                  h('option', { value: 'hei' }, '黑体'),
                  h('option', { value: 'serif' }, '宋体（衬线）'),
                  h('option', { value: 'kai' }, '楷体'))),
                rangeRow('正文字号', 'fontSize', 13, 28, 1, value => `${value} px`),
                rangeRow('行距', 'lineHeight', 1.3, 2.6, 0.1, value => Number(value).toFixed(1)),
                rangeRow('段距', 'paraGap', 0, 2, 0.05, value => `${Number(value).toFixed(2)} em`),
                rangeRow('首行缩进', 'indent', 0, 4, 0.5, value => `${Number(value).toFixed(1)} em`),
                rangeRow('正文宽度', 'width', 520, 1100, 20, value => `${value} px`),
                h('div', { className: 'nw-paper-preview', 'data-bg': reader.background, style: paperStyle },
                  h('p', null, '窗外天光初亮，桌上的书翻到了新的一页。'),
                  h('p', null, '正文排版预览。')),
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => updateReader(READER_DEFAULTS) }, '恢复默认'),
                  h('span', { className: 'nw-muted nw-small' }, '只保存在本机界面偏好中，不写入作品数据。')))
            )
          }

          const renderReplaceSheet = () => {
            const preview = replacePreview
            return h(React.Fragment, null,
              h('div', { className: 'nw-writer-backdrop', onClick: () => { if (!replaceBusy) setWriterSheet(null) } }),
              h('div', { className: 'nw-writer-sheet nw-tool-sheet', role: 'dialog', 'aria-label': '查找替换' },
                h('div', { className: 'nw-sheet-head' },
                  h('div', { className: 'nw-sheet-title' }, '查找替换'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', disabled: replaceBusy, 'aria-label': '关闭查找替换', onClick: () => setWriterSheet(null) }, '×')),
                h('div', { className: 'nw-tool-grid' },
                  field('查找内容', h('input', {
                    className: 'nw-input', value: replaceForm.query, disabled: replaceBusy,
                    placeholder: '输入要查找的文字（按字面匹配）', 'aria-label': '查找内容',
                    onChange: event => updateReplaceForm({ query: event.target.value }),
                  })),
                  field('替换为（可留空表示删除）', h('input', {
                    className: 'nw-input', value: replaceForm.replacement, disabled: replaceBusy,
                    placeholder: '输入替换后的文字', 'aria-label': '替换为',
                    onChange: event => updateReplaceForm({ replacement: event.target.value }),
                  }))),
                h('div', { className: 'nw-row', role: 'group', 'aria-label': '替换范围与大小写' },
                  h('label', { className: 'nw-checkrow' },
                    h('input', { type: 'radio', name: 'nw-replace-scope', checked: replaceForm.scope === 'chapter', disabled: replaceBusy, onChange: () => updateReplaceForm({ scope: 'chapter' }) }), '本章草稿'),
                  h('label', { className: 'nw-checkrow' },
                    h('input', { type: 'radio', name: 'nw-replace-scope', checked: replaceForm.scope === 'work', disabled: replaceBusy, onChange: () => updateReplaceForm({ scope: 'work' }) }), '全书（已保存的当前选中版本）'),
                  h('label', { className: 'nw-checkrow' },
                    h('input', { type: 'checkbox', checked: replaceForm.caseSensitive, disabled: replaceBusy, onChange: event => updateReplaceForm({ caseSensitive: event.target.checked }) }), '区分大小写')),
                h('div', { className: 'nw-muted nw-small' },
                  replaceForm.scope === 'chapter'
                    ? '只改当前章草稿（含未保存修改）；可撤销，保存后才生成新版本。'
                    : '按各章已保存的当前选中底稿替换，逐章另存新版本；未保存草稿不受影响。'),
                h('div', { className: 'nw-tool-actions' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary nw-btn-small', disabled: replaceBusy || !replaceForm.query.trim(), onClick: runReplacePreview }, replaceBusy && !preview ? '预览中…' : '预览替换'),
                  preview ? h('span', { className: 'nw-muted nw-small' }, `命中 ${preview.totalMatches} 处 · 涉及 ${preview.totalChapters} 章`) : null),
                replaceError ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, replaceError) : null,
                preview ? (preview.totalMatches === 0
                  ? h('div', { className: 'nw-alert nw-alert-info' }, '没有找到匹配文字，未改动正文。')
                  : h(React.Fragment, null,
                    h('div', { className: 'nw-section-title' },
                      preview.scope === 'chapter' ? `本章预览 · ${preview.title || ''} · ${preview.totalMatches} 处` : `全书预览 · ${preview.totalChapters} 章 · ${preview.totalMatches} 处`),
                    preview.scope === 'work'
                      ? (preview.chapters || []).map(item => h('div', { key: item.chapterId, className: 'nw-replace-chapter' },
                        h('div', { className: 'nw-row-between' },
                          h('strong', { className: 'nw-small' }, item.title),
                          h('span', { className: 'nw-muted nw-small' }, `${nwChapterDisplayName(item.chapterId, writerChapterIndex, { recordedTitle: item.title || '' })} · ${item.count} 处 · ${item.source === 'original' ? '基于导入原文另存' : item.versionId ? `基于 ${writerVersionLabel(item.versionId)}` : '空白底稿'}`)),
                        (item.examples || []).map((example, index) => h('div', { key: index, className: 'nw-tool-example' },
                          h('del', null, `− ${example.before}`), h('ins', null, `+ ${example.after}`)))))
                      : (preview.chapters?.[0]?.examples || []).map((example, index) => h('div', { key: index, className: 'nw-tool-example' },
                        h('del', null, `− ${example.before}`), h('ins', null, `+ ${example.after}`))),
                    preview.scope === 'chapter' && typeof preview.afterText === 'string'
                      ? h('pre', { className: 'nw-tool-preview', 'aria-label': '替换后预览' },
                        `${preview.afterText.slice(0, 1400)}${preview.afterText.length > 1400 ? '\n…（仅预览前 1400 字符，应用时处理全文）' : ''}`)
                      : null,
                    h('div', { className: 'nw-tool-actions' },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: replaceBusy || !preview.totalMatches, onClick: applyReplaceFromPreview },
                        replaceBusy ? '应用中…' : (preview.scope === 'chapter' ? '应用到当前草稿' : '应用到全书并逐章存新版本')),
                      h('button', { type: 'button', className: 'nw-btn', disabled: replaceBusy, onClick: () => { setReplacePreview(null); setReplaceError('') } }, '取消预览')))) : null,
                h('div', { className: 'nw-muted nw-small' }, '按字面文字匹配，不解析正则；替换文字中的 $ 等符号会按原样写入。')
              ))
          }

          const renderFormatSheet = () => {
            const ed = editor && editor.chapterId ? editor : (editorRef.current || { chapterId: '', text: '' })
            const workId = bundle?.work?.id || bundleRef.current?.work?.id || ''
            const formatted = formatNovelText(ed.text)
            const base = formatPreviewBase
            const refreshed = Boolean(base && (base.workId !== workId || base.chapterId !== ed.chapterId || base.text !== formatted.before))
            const staleMessage = formatStaleNotice || (refreshed ? FORMAT_REFRESH_NOTICE : '')
            formatShownRef.current = { workId, chapterId: ed.chapterId || '', text: ed.text, after: formatted.after, changed: formatted.changed }
            const activeTab = formatTab === 'before' || formatTab === 'detail' ? formatTab : 'after'
            const blankGroups = formatted.blankGroups || []
            const trimItems = formatted.trimItems || []
            const paragraphs = formatted.after ? formatted.after.split('\n') : []
            const tabs = [
              { key: 'after', label: '排版后预览' },
              { key: 'before', label: '原文' },
              { key: 'detail', label: '修改详情' },
            ]
            const panelId = `nw-format-panel-${activeTab}`
            const renderDetail = () => {
              if (!formatted.changed) {
                return h('div', { className: 'nw-alert nw-alert-info nw-format-empty' }, '正文已经整齐，没有可应用的排版变化。')
              }
              return h(React.Fragment, null,
                formatted.blankLinesRemoved > 0 ? h('section', { className: 'nw-format-group', 'data-group': 'blank', 'aria-label': '删除空行详情' },
                  h('div', { className: 'nw-format-group-head' },
                    h('strong', null, '删除空行'),
                    h('span', { className: 'nw-muted nw-small' }, `共 ${formatted.blankLinesRemoved} 行 · 合并为 ${blankGroups.length} 组`)),
                  blankGroups.slice(0, FORMAT_SAMPLE_LIMIT).map((group, index) => h('div', { key: index, className: 'nw-tool-example' },
                    h('del', null, `− 原第 ${group.startLine}${group.count > 1 ? `–${group.startLine + group.count - 1}` : ''} 行：连续 ${group.count} 个空行${group.whitespaceRows ? `（其中 ${group.whitespaceRows} 行仅含空白）` : ''}`),
                    h('ins', null, '+ 删除空行'))),
                  blankGroups.length > FORMAT_SAMPLE_LIMIT
                    ? h('div', { className: 'nw-format-more nw-muted nw-small' }, `仅列出前 ${FORMAT_SAMPLE_LIMIT} 组；其余 ${blankGroups.length - FORMAT_SAMPLE_LIMIT} 组已计入总数。`)
                    : null) : null,
                formatted.trimmedLines > 0 ? h('section', { className: 'nw-format-group', 'data-group': 'trim', 'aria-label': '清理行首行尾详情' },
                  h('div', { className: 'nw-format-group-head' },
                    h('strong', null, '清理行首行尾'),
                    h('span', { className: 'nw-muted nw-small' }, `共 ${formatted.trimmedLines} 行`)),
                  trimItems.slice(0, FORMAT_SAMPLE_LIMIT).map((item, index) => h('div', { key: index, className: 'nw-tool-example' },
                    h('del', null, `− 第 ${item.line} 行（${item.where}）：${item.before}`),
                    h('ins', null, `+ 第 ${item.line} 行：${item.after}`))),
                  trimItems.length > FORMAT_SAMPLE_LIMIT
                    ? h('div', { className: 'nw-format-more nw-muted nw-small' }, `仅列出前 ${FORMAT_SAMPLE_LIMIT} 行；其余 ${trimItems.length - FORMAT_SAMPLE_LIMIT} 行已计入总数。`)
                    : null) : null,
                formatted.lineEndingsChanged ? h('section', { className: 'nw-format-group', 'data-group': 'newline', 'aria-label': '统一换行详情' },
                  h('div', { className: 'nw-format-group-head' },
                    h('strong', null, '统一换行'),
                    h('span', { className: 'nw-muted nw-small' }, `共 ${formatted.lineEndingCount} 处`)),
                  h('div', { className: 'nw-tool-example' },
                    h('del', null, `− 检测到 ${formatted.crlfCount ? `CRLF ${formatted.crlfCount} 处` : ''}${formatted.crlfCount && formatted.crCount ? '、' : ''}${formatted.crCount ? `CR ${formatted.crCount} 处` : ''}`),
                    h('ins', null, '+ 全部统一为 LF 换行'))) : null)
            }
            return h(React.Fragment, null,
              h('div', { className: 'nw-writer-backdrop', onClick: () => setWriterSheet(null) }),
              h('div', { className: 'nw-writer-sheet nw-format-sheet', role: 'dialog', 'aria-label': '一键排版预览' },
                h('div', { className: 'nw-format-head' },
                  h('div', { className: 'nw-sheet-head' },
                    h('div', { className: 'nw-sheet-title' }, '一键排版 · 预览'),
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭一键排版', onClick: () => setWriterSheet(null) }, '×')),
                  h('div', { className: 'nw-format-summary nw-muted nw-small', 'aria-label': '排版汇总' }, formatSummaryLine(formatted))),
                staleMessage ? h('div', { className: 'nw-alert nw-alert-info nw-format-stale', role: 'status' }, staleMessage) : null,
                h('div', { className: 'nw-format-tabs', role: 'tablist', 'aria-label': '排版查看内容' },
                  tabs.map(item => h('button', {
                    key: item.key, type: 'button', role: 'tab', id: `nw-format-tab-${item.key}`,
                    'aria-selected': activeTab === item.key,
                    'aria-controls': `nw-format-panel-${item.key}`,
                    className: `nw-format-tab${activeTab === item.key ? ' is-active' : ''}`,
                    onClick: () => {
                      setFormatTab(item.key)
                      if (refreshed) setFormatPreviewBase({ workId, chapterId: ed.chapterId || '', text: formatted.before })
                      if (formatStaleNotice) setFormatStaleNotice('')
                    },
                  }, item.label))),
                h('div', { className: 'nw-format-body' },
                  activeTab === 'after' ? h('div', { className: 'nw-format-pane is-after', role: 'tabpanel', id: panelId, 'aria-labelledby': 'nw-format-tab-after', tabIndex: 0 },
                    h('div', { className: 'nw-format-pane-note nw-muted nw-small' }, '按阅读设置显示；只整理当前章草稿。'),
                    paragraphs.length
                      ? h('div', { className: 'nw-format-prose', 'aria-label': '排版后预览' }, paragraphs.map((text, index) => h('p', { key: index }, text)))
                      : h('div', { className: 'nw-muted nw-small' }, '当前章草稿为空。'))
                  : activeTab === 'before' ? h('div', { className: 'nw-format-pane is-before', role: 'tabpanel', id: panelId, 'aria-labelledby': 'nw-format-tab-before', tabIndex: 0 },
                    h('div', { className: 'nw-format-pane-note nw-muted nw-small' }, '原文指操作前的当前章草稿，不是导入原文；保留原有空行和空白。'),
                    formatted.before
                      ? h('pre', { className: 'nw-format-raw', 'aria-label': '原文草稿全文' }, formatted.before)
                      : h('div', { className: 'nw-muted nw-small' }, '当前章草稿为空。'))
                  : h('div', { className: 'nw-format-pane is-detail', role: 'tabpanel', id: panelId, 'aria-labelledby': 'nw-format-tab-detail', tabIndex: 0 },
                    h('div', { className: 'nw-format-help nw-muted nw-small' }, '只改当前章草稿；首行缩进仅为显示设置，不写入空格。导入原文、旧版本和其他章不改动。'),
                    renderDetail())),
                h('div', { className: 'nw-format-actions' },
                  h('button', { type: 'button', className: 'nw-btn', onClick: () => setWriterSheet(null) }, '取消'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !formatted.changed, onClick: applyFormatPreview }, '应用排版'),
                  h('span', { className: 'nw-format-hint nw-muted nw-small' }, '应用后可一次撤销；保存后才产生版本。')))
              )
          }

          const renderNameSheet = () => h(React.Fragment, null,
            h('div', { className: 'nw-writer-backdrop', onClick: () => setWriterSheet(null) }),
            h('div', { className: 'nw-writer-sheet nw-tool-sheet', role: 'dialog', 'aria-label': '取名' },
              h('div', { className: 'nw-sheet-head' },
                h('div', { className: 'nw-sheet-title' }, '取名 · 本地候选'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭取名', onClick: () => setWriterSheet(null) }, '×')),
              h('div', { className: 'nw-muted nw-small' }, '本机按固定字库生成候选，不调用模型；选中或手动填写后再决定是否用于章节标题。'),
              h('div', { className: 'nw-tool-grid' },
                field('姓氏（可空）', h('input', {
                  className: 'nw-input', value: nameForm.surname, 'aria-label': '取名姓氏', placeholder: '例如：林',
                  onChange: event => setNameForm(prev => ({ ...prev, surname: event.target.value })),
                })),
                field('气质（本地字库）', h('select', {
                  className: 'nw-select', value: nameForm.style, 'aria-label': '取名气质',
                  onChange: event => setNameForm(prev => ({ ...prev, style: event.target.value })),
                }, Object.keys(NAME_STYLE_POOLS).map(style => h('option', { key: style, value: style }, style)))),
                h('div', { className: 'nw-tool-span' }, field('种子 / 备注（可空）', h('input', {
                  className: 'nw-input', value: nameForm.seed, 'aria-label': '取名种子',
                  placeholder: '章节名、人物气质或任意备注，用于本地变化候选',
                  onChange: event => setNameForm(prev => ({ ...prev, seed: event.target.value })),
                })))),
              h('div', { className: 'nw-tool-actions' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: refreshNameCandidates }, '生成本地候选'),
                h('span', { className: 'nw-muted nw-small' }, '点一下候选名字即可选中，不是最终修改。')),
              h('div', { className: 'nw-name-grid', role: 'group', 'aria-label': '本地候选名字' },
                (nameForm.candidates || []).map(name => h('button', {
                  key: name, type: 'button', className: 'nw-chip', 'aria-pressed': nameForm.chosen === name,
                  onClick: () => setNameForm(prev => ({ ...prev, chosen: name })),
                }, name))),
              field('手动填写 / 修改选用的名字', h('input', {
                className: 'nw-input', value: nameForm.chosen, 'aria-label': '选用的名字',
                placeholder: '可点上方候选，也可直接输入',
                onChange: event => setNameForm(prev => ({ ...prev, chosen: event.target.value })),
              })),
              h('div', { className: 'nw-tool-actions' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !nameForm.chosen.trim() || !(nameForm.chapterId || selectedChapter?.id), onClick: applyChosenName }, '用此名改章节标题'),
                h('button', { type: 'button', className: 'nw-btn', disabled: !nameForm.chosen.trim(), onClick: copyChosenName }, '复制名字'),
                h('button', { type: 'button', className: 'nw-btn', onClick: () => setWriterSheet(null) }, '取消'))
            ))

          // V0.6-07: selection menu actions (lookup + native DSH handoff) and renderers.
          const openSelectionMenu = () => {
            if (busy || !selectedChapter) return
            const ed = editorRef.current
            const workId = bundleRef.current?.work?.id
            let menuSelection = null
            let rect = null
            let capturedSelection = null
            try {
              const captured = editableApiRef.current?.getSelection?.()
              capturedSelection = captured
              if (captured && !captured.collapsed) {
                menuSelection = captured
                const current = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null
                if (current && current.rangeCount) rect = current.getRangeAt(0).getBoundingClientRect()
              }
            } catch {}
            if (!capturedSelection && !menuSelection && workId && ed.chapterId) {
              const saved = viewRef.current.get(editorViewKey(workId, ed.chapterId))
              if (saved?.selection && !saved.selection.collapsed) menuSelection = saved.selection
            }
            const text = menuSelection ? selectionTextOf(ed.text, menuSelection) : ''
            setWriterSheet(null)
            setSelectionMenu({ selection: menuSelection || null, text, rect: rect || null, anchor: 'toolbar' })
          }

          const closeLookup = () => {
            lookupSeqRef.current += 1
            setLookupState(null)
          }

          const runSelectionLookup = async menu => {
            const ed = editorRef.current
            const workId = bundleRef.current?.work?.id
            if (!workId || !ed.chapterId) return
            persistCurrentDraft()
            persistEditorScratch()
            const selectionText = menu?.text || ''
            const dirtyNow = ed.text !== ed.baseline
            const requestId = ++lookupSeqRef.current
            setSelectionMenu(null)
            setWriterSheet(null)
            setHandoffFallback(null)
            setLookupState({ loading: true, error: '', result: null, selectionText, dirty: dirtyNow, chapterId: ed.chapterId })
            try {
              const result = await call('lookupSelection', {
                workId,
                chapterId: ed.chapterId,
                selection: selectionText,
                ...(dirtyNow ? { currentText: ed.text, currentDirty: true } : {}),
              })
              if (lookupSeqRef.current !== requestId) return
              setLookupState({ loading: false, error: '', result, selectionText, dirty: dirtyNow, chapterId: ed.chapterId })
            } catch (error) {
              if (lookupSeqRef.current !== requestId) return
              setLookupState({ loading: false, error: error?.message || '查找失败，请稍后重试。', result: null, selectionText, dirty: dirtyNow, chapterId: ed.chapterId })
            }
          }

          const openChapterFromLookup = async chapterId => {
            if (!chapterId) return
            if (chapterId === editorRef.current.chapterId) {
              showNotice('info', '这就是当前章节。')
              return
            }
            await openChapterFromTab(chapterId)
          }

          const openLookupSource = async hit => {
            if (!hit || !hit.chapterId) return
            const ed = editorRef.current
            const workId = bundleRef.current?.work?.id
            if (hit.chapterId === ed.chapterId) {
              const sameSource = hit.source === 'draft' ? ed.text !== ed.baseline
                : hit.source === 'original' ? ed.source === 'original'
                  : hit.source === 'version' ? ed.versionId === hit.versionId
                    : true
              if (!sameSource) {
                showNotice('info', '这条出处来自其他底稿或原文，请在“阅读底稿”切换后再核对。')
                return
              }
              const sel = selectionRangeFromQuote(ed.text, hit.start, hit.length)
              if (sel) {
                editableApiRef.current?.setSelection?.(sel)
                try {
                  const scroller = editorScrollRef.current
                  const current = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null
                  if (scroller && current && current.rangeCount) {
                    const rangeRect = current.getRangeAt(0).getBoundingClientRect()
                    const box = scroller.getBoundingClientRect()
                    if (rangeRect.height > 0 && (rangeRect.top < box.top + 8 || rangeRect.bottom > box.bottom - 8)) {
                      scroller.scrollTop += rangeRect.top - box.top - Math.max(24, box.height * 0.25)
                    }
                  }
                } catch {}
                if (workId) {
                  const viewKey = editorViewKey(workId, ed.chapterId)
                  const view = viewRef.current.get(viewKey) || {}
                  viewRef.current.set(viewKey, { ...view, selection: sel })
                  const key = draftKeyOf(workId, ed.chapterId, editorBaseKey(ed))
                  const draft = draftsRef.current.get(key)
                  if (draft) draft.selection = sel
                  scheduleEditorScratch()
                }
              }
              return
            }
            pendingQuoteRef.current = { chapterId: hit.chapterId, start: hit.start, length: hit.length }
            await openChapterFromTab(hit.chapterId)
          }

          const runSelectionDiscuss = (menu, withOpinion = false, presetOpinion = '', title = '', intent = '') => {
            const ed = editorRef.current
            const work = bundleRef.current?.work
            if (!work || !ed.chapterId) return
            persistCurrentDraft()
            persistReadingPositionNow()
            persistEditorScratch()
            const dirtyNow = ed.text !== ed.baseline
            const chapter = (bundleRef.current?.chapters || []).find(item => item.id === ed.chapterId) || null
            const versionLabel = ed.source === 'original' ? '导入原文' : ed.versionId ? `已保存 · ${nwVersionDisplayName(ed.versionId, nwFindVersionMeta(ed.versionId, chapter, bundleRef.current?.chapters || []))}` : '空白底稿（暂无已保存版本）'
            const restoreSelection = menu?.selection || editableApiRef.current?.getSelection?.() || viewRef.current.get(editorViewKey(work.id, ed.chapterId))?.selection || null
            const context = {
              workTitle: work.title, workId: work.id, chapterTitle: chapter?.title || '',
              chapterId: ed.chapterId, versionLabel, dirty: dirtyNow,
              intent, versionId: ed.versionId,
              selectionText: intent ? selectionTextOf(ed.text, restoreSelection) : menu?.text || '',
              selection: intent ? restoreSelection : menu?.selection || null,
            }
            setSelectionMenu(null)
            setWriterSheet(null)
            setHandoffFallback({
              context, restoreSelection, withOpinion, opinion: presetOpinion,
              title: title || (withOpinion ? '带意见讨论' : '就近讨论'),
              targetId: dshTargetSession(ctx, sessionId), status: 'ready', message: '', copyMessage: '', scrollTop: editorScrollRef.current?.scrollTop,
            })
          }

          const closeHandoff = () => {
            if (handoffBusyRef.current) return
            const state = handoffFallback
            setHandoffFallback(null)
            if (!state) return
            const restore = () => {
              if (bundleRef.current?.work?.id !== state.context.workId || editorRef.current.chapterId !== state.context.chapterId) return
              editableApiRef.current?.focus?.()
              if (state.restoreSelection) editableApiRef.current?.setSelection?.(state.restoreSelection)
              if (editorScrollRef.current && typeof state.scrollTop === 'number') editorScrollRef.current.scrollTop = state.scrollTop
            }
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restore)
            else restore()
          }

          const refreshHandoffTarget = () => {
            if (handoffBusyRef.current) return
            setHandoffFallback(state => state && { ...state, targetId: dshTargetSession(ctx, sessionId), message: '已刷新目标，请核对后再插入。', status: 'ready' })
          }

          const confirmHandoff = async () => {
            const state = handoffFallback
            if (!state || handoffBusyRef.current || state.status !== 'ready') return
            const targetId = dshTargetSession(ctx, sessionId)
            if (targetId !== state.targetId) {
              setHandoffFallback({ ...state, targetId, message: 'DSH 当前会话已变化，请核对新的目标后再次点击插入。' })
              return
            }
            handoffBusyRef.current = true
            setHandoffFallback({ ...state, status: 'inserting', message: '' })
            const result = await insertDshQuote(ctx, targetId, buildDshQuotePayload(state.context, state.opinion))
            handoffBusyRef.current = false
            const message = result === 'inserted' ? '宿主已确认插入目标会话的未发送草稿。原生对话中由你决定何时发送。'
              : result === 'unknown' ? '宿主未明确确认插入结果。请先核对目标对话，避免重复插入；如果没有出现，可手动复制。'
                : '目标会话没有可用的引用入口或宿主拒绝插入。可复制下方文本，手动粘贴到指定对话。'
            setHandoffFallback(current => current && current.context === state.context ? { ...current, status: result, message } : current)
          }

          const copyHandoff = async () => {
            const state = handoffFallback
            if (!state || handoffBusyRef.current) return
            const copied = await copyTextToClipboard(buildDshQuotePayload(state.context, state.opinion).text)
            setHandoffFallback(current => current && current.context === state.context ? { ...current, copyMessage: copied ? '已复制，可手动粘贴；请先核对目标对话是否已有该引用。' : '剪贴板写入失败，请选中下方文本手动复制。' } : current)
          }
          const runSelectionNote = menu => {
            const ed = editorRef.current
            const work = bundleRef.current?.work
            const chapterId = ed?.chapterId || selectedChapter?.id
            if (!work || !chapterId) return
            const chapter = (bundleRef.current?.chapters || []).find(item => item.id === chapterId) || null
            const source = buildSelectionNoteSource({ work, chapter, editor: ed, selectionText: menu?.text })
            setNotePrefill({
              workId: work.id, chapterId, chapterTitle: chapter?.title || '', quote: String(menu?.text || '').trim(), at: Date.now(),
              source,
            })
            setSelectionMenu(null)
            openDockTool('notes', { toggle: false })
          }
          const runSelectionRewriteOpen = menu => {
            const ed = editorRef.current
            const work = bundleRef.current?.work
            if (!work || !ed.chapterId) return
            if (!String(menu?.text || '').trim()) { showNotice('info', '请先选中要改写的文字。'); return }
            persistCurrentDraft()
            persistEditorScratch()
            const chapter = (bundleRef.current?.chapters || []).find(item => item.id === ed.chapterId) || null
            const versionLabel = ed.source === 'original' ? '导入原文' : ed.versionId ? `已保存 · ${nwVersionDisplayName(ed.versionId, nwFindVersionMeta(ed.versionId, chapter, bundleRef.current?.chapters || []))}` : '空白底稿（暂无已保存版本）'
            const paragraphs = selectionParagraphOrdinals(ed.text, menu?.selection)
            if (!paragraphs.length) { showNotice('info', '选段没有落在可定位的正文段落上，无法局部改写。'); return }
            setSelectionMenu(null)
            setWriterSheet(null)
            setSelectionRewriteModelOverride('')
            setSelectionRewrite({
              workId: work.id, chapterId: ed.chapterId, chapterTitle: chapter?.title || ed.chapterId,
              versionLabel, dirty: ed.text !== ed.baseline,
              selectionText: menu.text, selection: menu.selection || null, paragraphs,
              instruction: '', busy: false, error: '',
            })
          }
          const confirmSelectionRewrite = async () => {
            const state = selectionRewrite
            if (!state || state.busy) return
            if (state.dirty) {
              setSelectionRewrite(prev => prev ? { ...prev, error: '当前有未保存草稿。局部改写使用已保存底稿，请先“存一稿”再改写。' } : prev)
              return
            }
            const workId = bundleRef.current?.work?.id
            if (!workId || bundleRef.current?.work?.id !== state.workId || editorRef.current.chapterId !== state.chapterId) {
              setSelectionRewrite(prev => prev ? { ...prev, error: '当前作品或章节已切换，请回到原章重新选择选段。' } : prev)
              return
            }
            setSelectionRewrite(prev => prev ? { ...prev, busy: true, error: '' } : prev)
            try {
              const edNow = editorRef.current
              const baseVersionId = edNow.source === 'original' ? 'original' : (edNow.versionId || undefined)
              const res = await call('startReview', {
                workId, chapterId: state.chapterId, action: 'revise', rounds: 1,
                ...(baseVersionId ? { versionId: baseVersionId } : {}),
                instructions: String(state.instruction || '').trim() || '只改写作者选中的这段文字，保持选中段落以外的内容逐字不变，贴合当前人物口吻、场景与上下文。',
                targetParagraphs: state.paragraphs, preserveQuotes: [],
                ...(selectionRewriteModelOverride ? { modelOverride: selectionRewriteModelOverride } : {}),
              })
              setSelectionRewrite(null)
              setWorkTab('write')
              openDockTool('review', { toggle: false })
              showNotice('info', `已开始局部改写（审稿模型，仅针对第 ${state.paragraphs.join('、')} 段，另存新版本、旧稿保留）；进度可在右侧“校对/审稿”查看。${state.dirty ? '本次基于已保存底稿，当前未保存草稿会保留。' : ''}`)
            } catch (error) {
              setSelectionRewrite(prev => prev ? { ...prev, busy: false, error: messageOf(error) } : prev)
            }
          }
          const runSelectionApprentice = menu => {
            const ed = editorRef.current
            const work = bundleRef.current?.work
            if (!work || !ed.chapterId) return
            if (!String(menu?.text || '').trim()) { showNotice('info', '请先选中要交给学徒的文字。'); return }
            persistCurrentDraft()
            persistReadingPositionNow()
            persistEditorScratch()
            const chapter = (bundleRef.current?.chapters || []).find(item => item.id === ed.chapterId) || null
            const versionLabel = ed.source === 'original' ? '导入原文' : ed.versionId ? `已保存 · ${nwVersionDisplayName(ed.versionId, nwFindVersionMeta(ed.versionId, chapter, bundleRef.current?.chapters || []))}` : '空白底稿（暂无已保存版本）'
            const range = selectionGlobalRange(ed.text, menu.selection)
            setSelectionMenu(null)
            setWriterSheet(null)
            setLookupState(null)
            setHandoffFallback(null)
            setApprenticeReceipt({
              workId: work.id, workTitle: work.title,
              chapterId: ed.chapterId, chapterTitle: chapter?.title || ed.chapterId,
              versionLabel, versionId: ed.versionId || null, source: ed.source || 'empty',
              dirty: ed.text !== ed.baseline, selectionText: menu.text, selection: menu.selection || null,
              ...(range ? { locatorStart: range.start, locatorEnd: range.end } : {}),
              capturedAt: Date.now(),
            })
            enterApprentice()
          }
          const renderSelectionMenu = () => {
            if (!selectionMenu || !selectedChapter) return null
            const shellRect = writerShellRef.current?.getBoundingClientRect?.()
            let style
            if (selectionMenu.anchor === 'selection' && selectionMenu.rect && shellRect) {
              const width = 260
              const left = Math.max(8, Math.min(Math.max(0, (shellRect.width || 620) - width - 8), selectionMenu.rect.left - shellRect.left + selectionMenu.rect.width / 2 - width / 2))
              const below = selectionMenu.rect.top - shellRect.top < 64
              const top = below ? selectionMenu.rect.bottom - shellRect.top + 6 : selectionMenu.rect.top - shellRect.top - 46
              style = { left: `${left}px`, top: `${Math.max(6, top)}px` }
            } else {
              style = { right: '12px', bottom: '48px' }
            }
            const caption = selectionMenu.text
              ? `已选中 ${countWords(selectionMenu.text)} 字 · ${selectionMenu.text.replace(/\s+/g, ' ').slice(0, 18)}${selectionMenu.text.length > 18 ? '…' : ''}`
              : `当前章 · ${selectedChapter.title}`
            return h('div', { className: 'nw-selection-menu', role: 'menu', 'aria-label': '选段菜单', style, onMouseDown: event => event.preventDefault() },
              h('div', { className: 'nw-selection-menu-cap' },
                h('span', { title: caption }, caption),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭选段菜单', onClick: () => setSelectionMenu(null) }, '×')),
              SELECTION_MENU_ITEMS.map(item => h('button', {
                key: item.id, type: 'button', role: 'menuitem', className: 'nw-selection-menu-item', title: item.hint,
                onMouseDown: event => event.preventDefault(),
                onClick: () => {
                  if (item.id === 'lookup') runSelectionLookup(selectionMenu)
                  else if (item.id === 'rewrite') runSelectionRewriteOpen(selectionMenu)
                  else if (item.id === 'explain') runSelectionDiscuss(selectionMenu, true, SELECTION_EXPLAIN_OPINION, '解释选段（未发送）')
                  else if (item.id === 'note') runSelectionNote(selectionMenu)
                  else if (item.id === 'discuss') runSelectionDiscuss(selectionMenu)
                  else if (item.id === 'discuss-opinion') runSelectionDiscuss(selectionMenu, true)
                  else if (item.id === 'apprentice') runSelectionApprentice(selectionMenu)
                },
              }, item.label)))
          }

          const renderSelectionRewrite = () => {
            const state = selectionRewrite
            if (!state) return null
            return h(React.Fragment, null,
              h('div', { className: 'nw-writer-backdrop', onClick: () => { if (!state.busy) setSelectionRewrite(null) } }),
              h('div', { className: 'nw-writer-sheet is-ai', role: 'dialog', 'aria-label': '改写选段' },
                h('div', { className: 'nw-sheet-head' },
                  h('div', { className: 'nw-sheet-title' }, '改写选段（局部改写，另存新版本）'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭改写选段', disabled: state.busy, onClick: () => setSelectionRewrite(null) }, '×')),
            h('div', { className: 'nw-muted nw-small' }, `作品：《${bundle?.work?.title || ''}》 · 章节：${displayChapterName(state.chapterId, state.chapterTitle || '')} · 版本：${state.versionLabel}`),
                state.dirty
                ? h('div', { className: 'nw-alert nw-alert-warn' }, '当前章有未保存草稿：局部改写使用已保存底稿，请先“存一稿”后再改写；草稿不会被覆盖或丢弃。')
                  : null,
              h('div', { className: 'nw-muted nw-small' }, `只改第 ${state.paragraphs.join('、')} 段（非空段落序号）；其余段落逐字保留。结果另存为新版本，旧稿不覆盖。`),
                h('pre', { className: 'nw-pre nw-prebox', 'aria-label': '要改写的选段' }, state.selectionText),
                field('改写要求（可空）', h('textarea', {
                  className: 'nw-textarea', rows: 3, value: state.instruction, disabled: state.busy,
                  placeholder: '例如：对白更克制，少解释心理；保留原有动作和悬念。',
                  onChange: event => setSelectionRewrite(prev => prev ? { ...prev, instruction: event.target.value } : prev),
                })),
                h(ModelOverrideControl, { call, value: selectionRewriteModelOverride, onChange: setSelectionRewriteModelOverride, disabled: state.busy, label: '本次改写模型' }),
                state.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, state.error) : null,
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: state.busy || state.dirty, onClick: confirmSelectionRewrite }, state.busy ? '正在提交…' : '开始局部改写'),
                  h('button', { type: 'button', className: 'nw-btn', disabled: state.busy, onClick: () => setSelectionRewrite(null) }, '取消'),
                  h('span', { className: 'nw-muted nw-small' }, '沿用审稿阶段设置或本次覆盖的模型；可停止，失败不丢原稿。')))
            )
          }

          const renderHandoffFallback = () => {
            if (!handoffFallback) return null
            const state = handoffFallback
            const editable = state.status === 'ready' || state.status === 'unavailable'
            const { intent, selectionText, dirty } = state.context
            const canInsert = Boolean(state.targetId && dshQuoteInput(ctx, state.targetId))
            const payload = buildDshQuotePayload(state.context, state.opinion)
            return h(React.Fragment, null,
              h('div', { className: 'nw-writer-backdrop', onClick: closeHandoff }),
              h('div', { className: 'nw-writer-sheet is-ai', role: 'dialog', 'aria-label': intent ? '对话创作' : '选段讨论上下文' },
                h('div', { className: 'nw-sheet-head' },
                  h('div', { className: 'nw-sheet-title' }, state.title || (state.withOpinion ? '带意见讨论' : '就近讨论')),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭', disabled: state.status === 'inserting', onClick: closeHandoff }, '×')),
                h('div', { className: 'nw-field' },
                  h('div', { className: 'nw-label' }, '目标 DSH 原生会话'),
                  h('div', { className: 'nw-info-text', style: { overflowWrap: 'anywhere' } }, state.targetId || '没有可核对的会话'),
                  h('div', { className: 'nw-muted' }, canInsert ? '将引用添加到该会话已有的输入内容，不发送消息。' : '当前没有可用的定向引用入口。请切换到目标会话后刷新，或手动复制。')),
                intent ? h('div', { className: 'nw-row' },
                  ...['续写', '讨论剧情', '修改选段', '重写本章', '分析', '自由对话'].map(action => h('button', {
                    key: action, type: 'button', className: 'nw-btn' + (intent === action ? ' nw-btn-primary' : ''),
                    'aria-pressed': intent === action, disabled: !editable || (action === '修改选段' && !selectionText.trim()),
                    onClick: () => setHandoffFallback({ ...state, context: { ...state.context, intent: action }, copyMessage: '' }),
                  }, action)),
                  !selectionText.trim() ? h('span', { className: 'nw-muted' }, '修改选段前请先选中文字。') : null) : null,
                intent && dirty ? h('div', { role: 'status' }, '有未保存修改。仅带入选中的草稿文字，若需使用整份草稿，请先存一稿。') : null,
                state.withOpinion ? h('label', { className: 'nw-field' }, h('span', { className: 'nw-label' }, intent ? '本次要求（可选）' : '你的意见（可选）'),
                  h('textarea', { className: 'nw-textarea', rows: 3, value: state.opinion, disabled: !editable, placeholder: intent ? '填写具体要求' : '想讨论什么？', onChange: event => setHandoffFallback({ ...state, opinion: event.target.value, copyMessage: '' }) })) : null,
                h('textarea', { className: 'nw-textarea', rows: 6, readOnly: true, value: payload.text, 'aria-label': '选段上下文文本' }),
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: !canInsert || state.status !== 'ready', onClick: confirmHandoff }, state.status === 'inserting' ? '正在插入…' : '插入未发送草稿'),
                  h('button', { type: 'button', className: 'nw-btn', disabled: !editable, onClick: refreshHandoffTarget }, '刷新目标'),
                  h('button', { type: 'button', className: 'nw-btn', disabled: state.status === 'inserting', onClick: copyHandoff }, '复制文本')),
                state.message ? h('div', { className: 'nw-muted', role: 'status' }, state.message) : null,
                state.copyMessage ? h('div', { className: 'nw-muted', role: 'status' }, state.copyMessage) : null,
                h('div', { className: 'nw-muted nw-small' }, intent ? '只准备对话草稿。发送后仅在聊天中回答，不写入作品。' : '讨论不会保存正文或确认设定，也不会自动发送。')))
          }
          const renderLookupPanel = () => {
            if (!lookupState) return null
            const state = lookupState
            const result = state.result
            const lookupChapterIndex = nwBuildChapterIndex(bundle?.chapters || [], { fullDirectory: true })
            const lookupChapterLabel = (chapterId, recordedTitle = '') => nwChapterDisplayName(chapterId || '', lookupChapterIndex, { recordedTitle })
            const lookupVersionLabel = id => nwVersionDisplayName(id, nwFindVersionMeta(id, bundle?.chapters || []))
            const section = (title, items, renderItem) => (Array.isArray(items) && items.length
              ? h('div', { className: 'nw-lookup-section' },
                h('div', { className: 'nw-section-title' }, `${title} · ${items.length}`),
                items.map(renderItem))
              : null)
            const scopeLine = state.selectionText
              ? `选段：${state.selectionText.replace(/\s+/g, ' ').slice(0, 60)}${state.selectionText.length > 60 ? '…' : ''}`
              : `当前章：${selectedChapter ? lookupChapterLabel(selectedChapter.id, selectedChapter.title || '') : lookupChapterLabel(state.chapterId)}（未选中文字）`
            return h('aside', { className: 'nw-lookup-panel', role: 'dialog', 'aria-label': '查人物及原文' },
              h('div', { className: 'nw-sheet-head' },
                h('div', { className: 'nw-sheet-title' }, '查人物及原文'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭查找结果', onClick: closeLookup }, '×')),
              h('div', { className: 'nw-row' },
                h('span', { className: 'nw-muted nw-small', style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: scopeLine }, scopeLine),
                state.dirty ? h('span', { className: 'nw-tag' }, '含未保存草稿') : null),
              state.loading ? h('div', { className: 'nw-muted nw-small' }, '正在翻查已有档案、人物/设定资料和正文/原文…') : null,
              state.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' },
                h('div', null, state.error),
                h('div', { className: 'nw-muted nw-small' }, '原有稿件和资料没有改动，可重试。'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => runSelectionLookup({ text: state.selectionText }) }, '重试')) : null,
              result ? h(React.Fragment, null,
                result.coverageNote ? h('div', { className: 'nw-muted nw-small' }, result.coverageNote) : null,
                !result.hasResults ? h('div', { className: 'nw-alert' }, result.emptyNote || '没有找到相关内容。') : null,
                section('人物', result.characters, (character, index) => h('div', { key: `${character.name}-${index}`, className: 'nw-lookup-item' },
                  h('div', { className: 'nw-row-between' },
                    h('strong', null, character.name),
                    h('span', { className: 'nw-muted nw-small' }, (character.reasons || []).join(' · '))),
                  character.fields?.length ? h('dl', { className: 'nw-lookup-kv' }, character.fields.flatMap(item => [
                    h('dt', { key: `${item.key}-t` }, item.label),
                    h('dd', { key: `${item.key}-d` }, item.value),
                  ])) : null,
                  (character.memory || []).map((entry, entryIndex) => h('div', { key: `${entry.chapterId}-${entryIndex}`, className: 'nw-lookup-item is-flat' },
                    h('div', { className: 'nw-muted nw-small' }, lookupChapterLabel(entry.chapterId, entry.chapterTitle || '')),
                    entry.state ? h('div', null, `状态：${entry.state}`) : null,
                    entry.knowledge ? h('div', null, `所知：${entry.knowledge}`) : null,
                    entry.relationships ? h('div', null, `关系：${entry.relationships}`) : null,
                    entry.quote ? h('div', { className: 'nw-lookup-quote' }, `“${entry.quote}”`) : null,
                    entry.chapterId && entry.chapterId !== state.chapterId
                      ? h('div', null, h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openChapterFromLookup(entry.chapterId) }, `打开 ${lookupChapterLabel(entry.chapterId, entry.chapterTitle || '')}`))
                      : null)))),
                section('设定', result.settings, (item, index) => h('div', { key: `${item.label}-${index}`, className: 'nw-lookup-item' },
                  h('div', { className: 'nw-row' },
                    h('span', { className: 'nw-tag nw-tag-accent' }, item.label),
                    h('span', { className: 'nw-muted nw-small' }, item.chapterId ? lookupChapterLabel(item.chapterId, item.chapterTitle || '') : item.source)),
                  h('div', null, item.text),
                  item.quote ? h('div', { className: 'nw-lookup-quote' }, `“${item.quote}”`) : null,
                  item.chapterId && item.chapterId !== state.chapterId
                    ? h('div', null, h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openChapterFromLookup(item.chapterId) }, `打开 ${lookupChapterLabel(item.chapterId, item.chapterTitle || '')}`))
                    : null)),
                section('学习笔记', result.archiveHits, (hit, index) => h('div', { key: `${hit.type}-${hit.section}-${index}`, className: 'nw-lookup-item' },
                  h('div', { className: 'nw-row' },
                    h('span', { className: 'nw-tag' }, hit.sectionLabel || '档案'),
                    h('strong', { style: { minWidth: 0, overflowWrap: 'anywhere' } }, hit.title)),
                  hit.chapterId ? h('div', { className: 'nw-muted nw-small' }, lookupChapterLabel(hit.chapterId, hit.chapterTitle || '')) : null,
                  hit.text ? h('div', null, hit.text) : null,
                  (hit.evidence || []).map((evidence, evidenceIndex) => h('div', { key: `${evidence.chapterId}-${evidenceIndex}` },
                    evidence.quote ? h('div', { className: 'nw-lookup-quote' }, `${evidence.chapterId ? `[${lookupChapterLabel(evidence.chapterId, evidence.chapterTitle || '')}] ` : ''}“${evidence.quote}”`) : null,
                    evidence.chapterId && evidence.chapterId !== state.chapterId
                      ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openChapterFromLookup(evidence.chapterId) }, `打开 ${lookupChapterLabel(evidence.chapterId, evidence.chapterTitle || '')}`)
                      : null)),
                  hit.type === 'chapter' && hit.chapterId && hit.chapterId !== state.chapterId
                    ? h('div', null, h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openChapterFromLookup(hit.chapterId) }, `打开 ${lookupChapterLabel(hit.chapterId, hit.chapterTitle || '')}`))
                    : null)),
                section('原文/章节出处', result.occurrences, (hit, index) => h('button', {
                  key: `${hit.chapterId}-${hit.source}-${hit.start}-${index}`, type: 'button', className: 'nw-lookup-source',
                  title: '打开出处并定位这段文字',
                  onClick: () => openLookupSource(hit),
                },
                  h('div', { className: 'nw-row' },
                    h('strong', null, lookupChapterLabel(hit.chapterId, hit.chapterTitle || '')),
                    h('span', { className: 'nw-tag' }, nwReadableVersionText(hit.sourceLabel)),
                    hit.character ? h('span', { className: 'nw-tag nw-tag-accent' }, hit.character) : null),
                  h('div', { className: 'nw-lookup-quote' }, hit.quote),
                  h('div', { className: 'nw-muted nw-small' }, hit.kind === 'selection' ? '与选段文字相同' : '人物出现处'))),
                (result.notes || []).map((note, index) => h('div', { key: index, className: 'nw-muted nw-small' }, note))) : null)
          }

          const renderFindBar = () => {
            if (!findBar.open) return null
            const matches = literalMatches(editor.text, findBar.query, findBar.caseSensitive)
            const activeIndex = matches.length ? Math.min(Math.max(findBar.index, 0), matches.length - 1) : 0
            const findKeyDown = event => {
              if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeFindBar() }
              else if (event.key === 'Enter' && !(findComposingRef.current || event.nativeEvent?.isComposing || event.keyCode === 229)) { event.preventDefault(); jumpFindMatch(event.shiftKey ? -1 : 1) }
            }
            const shellRect = writerShellRef.current?.getBoundingClientRect?.()
            const buttonRect = findButtonRef.current?.getBoundingClientRect?.()
            let anchorStyle
            if (shellRect && buttonRect && buttonRect.width > 0 && shellRect.width > 0) {
              const shellWidth = shellRect.width || 0
              const barWidth = Math.min(430, Math.max(0, shellWidth - 24))
              const maxLeft = Math.max(8, shellWidth - barWidth - 8)
              const left = Math.max(8, Math.min(maxLeft, buttonRect.left - shellRect.left))
              const top = Math.max(6, buttonRect.bottom - shellRect.top + 6)
              anchorStyle = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, right: 'auto' }
            }
            return h('div', { className: 'nw-find-bar', role: 'search', 'aria-label': '本章查找替换条', style: anchorStyle },
              h('div', { className: 'nw-find-row' },
                h('input', {
                  ref: findInputRef, className: 'nw-input nw-find-input', type: 'text', value: findBar.query, placeholder: '查找…',
                  'aria-label': '查找内容', spellCheck: false, autoComplete: 'off',
                  onCompositionStart: () => { findComposingRef.current = true },
                  onCompositionEnd: () => { findComposingRef.current = false },
                  onChange: event => setFindBar(prev => ({ ...prev, query: event.target.value, index: 0 })),
                  onKeyDown: findKeyDown,
                }),
                h('span', { className: 'nw-find-count' }, matches.length ? `${activeIndex + 1}/${matches.length}` : '0'),
                h('button', { type: 'button', className: `nw-btn nw-btn-small ${findBar.caseSensitive ? 'nw-btn-primary' : ''}`, title: '区分大小写', 'aria-label': '区分大小写', 'aria-pressed': findBar.caseSensitive, onClick: () => setFindBar(prev => ({ ...prev, caseSensitive: !prev.caseSensitive })) }, 'Aa'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', disabled: !matches.length, title: '上一处匹配', 'aria-label': '上一处匹配', onClick: () => jumpFindMatch(-1) }, '↑'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', disabled: !matches.length, title: '下一处匹配', 'aria-label': '下一处匹配', onClick: () => jumpFindMatch(1) }, '↓'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', title: findBar.replaceOpen ? '收起替换' : '展开替换', 'aria-label': findBar.replaceOpen ? '收起替换' : '展开替换', 'aria-expanded': findBar.replaceOpen, onClick: () => setFindBar(prev => ({ ...prev, replaceOpen: !prev.replaceOpen })) }, findBar.replaceOpen ? '▴' : '▾'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', title: '关闭查找', 'aria-label': '关闭查找', onClick: closeFindBar }, '×')),
              findBar.replaceOpen ? h('div', { className: 'nw-find-replace-row' },
                h('input', {
                  ref: findReplacementRef, className: 'nw-input nw-find-input', type: 'text', value: findBar.replacement, placeholder: '替换为…',
                  'aria-label': '替换为', spellCheck: false, autoComplete: 'off',
                  onCompositionStart: () => { findComposingRef.current = true },
                  onCompositionEnd: () => { findComposingRef.current = false },
                  onChange: event => setFindBar(prev => ({ ...prev, replacement: event.target.value })),
                  onKeyDown: event => {
                    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeFindBar() }
                    else if (event.key === 'Enter' && !(findComposingRef.current || event.nativeEvent?.isComposing || event.keyCode === 229)) { event.preventDefault(); findReplaceOne() }
                  },
                }),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: !matches.length, onClick: findReplaceOne }, '替换'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: !matches.length, onClick: findReplaceAll }, '全部替换'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', onClick: openReplaceSheetFromFind }, '全书替换…')) : null)
          }

          const renderWriterShell = () => {
            const warnings = bundle?.work?.source?.warnings || []
            const sheets = writerSheet === 'ai' ? renderAiSheet()
              : writerSheet === 'progress' ? renderProgressSheet()
                : writerSheet === 'replace' ? renderReplaceSheet()
                  : writerSheet === 'format' ? renderFormatSheet()
                    : writerSheet === 'name' ? renderNameSheet()
                      : null
            return h('div', { className: 'nw-writer-shell', ref: writerShellRef },
              h(React.Fragment, null, renderWriterTop()),
              warnings.length ? h('div', { className: 'nw-alert nw-alert-warn nw-writer-alert', role: 'status' }, warnings.join('；')) : null,
              renderConflictBanner(),
              notice ? h('div', { className: 'nw-writer-notice' }, h(Notice, { notice, onDismiss: () => setNotice(null) })) : null,
              renderWriterMiddle(),
              selectedChapter ? renderWriterBottom() : focusMode ? h('div', { className: 'nw-writer-bottom' }, h('button', { type: 'button', className: 'nw-btn', onClick: () => setWriterSheet('settings') }, 'Aa 外观')) : null,
              renderFindBar(),
              renderSelectionMenu(),
              renderSelectionRewrite(),
              renderLookupPanel(),
              renderHandoffFallback(),
              sheets)
          }

          const renderWork = () => {
            if (!bundle) return null
            const work = bundle.work
            const chapter = selectedChapter
            const active = work.selectedChapterId || selectedChapterId
            const liveView = editor.chapterId ? viewRef.current.get(editorViewKey(work.id, editor.chapterId)) : null
            const liveBaseKey = editorBaseKey(editor)
            const liveViewSelection = liveView && liveView.lastSelectionBaseKey === liveBaseKey && liveView.lastSelection
              ? liveView.lastSelection
              : (liveView && liveView.selectionBaseKey === liveBaseKey ? liveView.selection : null)
            const selectionInfo = editorSelectionSnapshot(editor, liveViewSelection, dirty)
            const trashItems = Array.isArray(bundle.trash) ? bundle.trash : EMPTY_RAIL_LIST
            const railStructure = railStructureOf(bundle)
            const chapterDisplayIndex = nwBuildChapterIndex(bundle.chapters || [], { fullDirectory: true })
            const nextNumber = railStructure.nextNumber
            const warnings = work.source?.warnings || []
            const tabBar = h('div', { className: 'nw-row', role: 'tablist', 'aria-label': '作品功能页' },
        [['plan', '故事规划'], ['write', '写正文'], ['memory', '前情与伏笔'], ['polish', '检查与改稿'], ['analysis', '学习笔记'], ['knowledge', '学到的写法']].map(([key, label]) => h('button', {
                key, type: 'button', role: 'tab', 'aria-selected': workTab === key, className: `nw-btn nw-btn-small ${workTab === key ? 'nw-btn-primary' : ''}`,
                disabled: busy && chapterAddOpen, onClick: () => goWorkTab(key),
              }, label)))
        const sectionHeader = h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => goWorkTab('write'), disabled: busy }, '← 正文创作'),
              h('span', { className: 'nw-spacer' }),
              h('span', { className: 'nw-muted nw-small' }, `${work.title}${work.author ? ` · ${work.author}` : ''}`))

        const renderSidebarChapter = () => {
          const footer = h(React.Fragment, null,
            renderJobPanel(),
            h('details', { className: 'nw-details' }, h('summary', null, '详情（保存位置）'), h('div', { className: 'nw-details-body' }, `数据目录：novel-workshop-data/works/work.id · 原文与每次保存的稿子分别保存，旧稿只选不删。`)))
          if (!chapter) return footer
          return h(React.Fragment, null,
            h('div', { className: 'nw-card' },
              h('div', { className: 'nw-row-between' },
                h('div', { style: { minWidth: 0 } },
                  h('div', { className: 'nw-section-title' }, chapter.title),
                  h('div', { className: 'nw-muted nw-small' }, `${chapter.id} · ${chapter.versionCount || 0} 个保存版本${chapter.hasOriginal ? ' · 含导入原文' : ''}`)),
                h('span', { className: 'nw-tag' }, active === chapter.id ? '当前章节' : '')),
              field('本章目标（作者确认后保存）',
                h('textarea', { className: 'nw-textarea', rows: 3, value: goalDraft, onChange: e => setGoalDraft(e.target.value), placeholder: '用一两句话写下当前确认的章节目标，例如：主角在雨夜发现店里的留声机自己响了。', disabled: busy }),
                '只保存你确认的目标；也可先保存正文。'),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || goalDraft === (chapter.goal || ''), onClick: saveGoal }, '保存本章目标'),
                h('span', { className: 'nw-muted nw-small' }, goalDraft === (chapter.goal || '') ? '目标与已保存内容一致' : '目标有未保存修改'))),
            h('div', { className: 'nw-card' },
              renderVersionControls(),
              h('div', { className: 'nw-row-between' },
                h('span', { className: 'nw-section-title' }, editor.source === 'original' ? '原文阅读（编辑后另存新版本）' : editor.versionId ? `正文 · ${editor.versionId}` : '正文 / 草稿'),
                h('span', { className: 'nw-muted nw-small' }, `${editor.text.length} 字${dirty ? ' · 有未保存修改' : ''}`)),
              h('textarea', {
                className: 'nw-textarea nw-editor', 'data-bg': reader.background, rows: 18, value: editor.text,
                onChange: e => setEditor(prev => ({ ...prev, text: e.target.value })),
                placeholder: editorLoadState.status === 'loading' ? '正在读取章节正文…'
                  : editorLoadState.status === 'error' && !editorLoadState.verified ? '读取章节正文失败，未改动已保存稿。'
                    : '正文会显示在这里；可直接编辑并保存为新的一稿，或在下方生成草稿。',
                'aria-label': '章节正文编辑器', spellCheck: false, disabled: busy || !editorLoadState.verified,
              }),
              editor.source === 'original'
                ? h('div', { className: 'nw-muted nw-small' }, '当前显示导入原文；编辑并保存只会创建新草稿，不会覆盖原文。')
                : editor.source === 'empty'
                  ? h('div', { className: 'nw-muted nw-small' }, '这个章节还没有正文；可直接输入保存，或在下方生成草稿。')
                  : h('div', { className: 'nw-muted nw-small' }, `正在查看 ${editor.versionId || '已选底稿'}；保存会新建下一个版本，旧稿保留。`),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-primary',
                  disabled: busy || !dirty || !editor.text.trim() || !editorLoadState.verified || editorLoadState.status === 'loading',
                  onClick: saveManualVersion }, dirty ? '保存为新版本' : '已保存，无未保存修改'),
                h('span', { className: 'nw-muted nw-small' }, dirty ? '保存后版本号自动递增' : '修改正文后可保存'))),
            h('div', { className: 'nw-card' },
              h('div', { className: 'nw-section-title' }, '生成草稿（会调用 AI 模型）'),
              h('div', { className: 'nw-muted nw-small' }, '默认跟随 DSH 当前模型；成功正文先保存为新版本，失败或停止会保留残稿并显示错误。'),
              h('div', { className: 'nw-row' },
                h('div', { style: { flex: '1 1 110px' } }, field('生成类型', h('select', { className: 'nw-select', value: genMode, disabled: jobRunning || busy, onChange: e => changeGenMode(e.target.value) },
                  h('option', { value: 'snippet' }, '短片段（约 100–1200 字）'), h('option', { value: 'chapter' }, '一章草稿（约 300–6000 字）'), h('option', { value: 'continue' }, '续写（从已保存底稿接着写）')))),
                h('div', { style: { flex: '0 1 110px' } }, field('目标字数', h('input', { className: 'nw-input', type: 'number', min: 100, max: genMode === 'snippet' ? 1200 : 6000, value: genTarget, onChange: e => setGenTarget(e.target.value), disabled: jobRunning || busy })))),
              field('补充要求（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: genInstruction, onChange: e => setGenInstruction(e.target.value), placeholder: '本次想看的场景、语气或必须包含的细节；留空则按作品资料与章节目标写。', disabled: jobRunning || busy })),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: jobRunning || busy, onClick: startGeneration }, jobRunning ? '正在生成…' : genMode === 'continue' ? '开始续写' : `生成${genMode === 'snippet' ? '短片段' : '整章草稿'}`),
                jobRunning ? h('span', { className: 'nw-muted nw-small' }, '进度见下方，可随时停止') : null)),
            footer)
        }

        const renderPanel = () => {
          const shared = {
            call, workId: work.id, chapters: bundle.chapters, selectedChapterId: chapter?.id || active,
            onReload: reloadWork, onRewrite: startRewriteFromPolish, setNotice: showNotice,
            onLocate: locateQuotation,
            onLocateOutline: locateOutline,
            ...(isMain ? {
              onOpenHistory: () => goWorkTab('history'),
              onOpenFeedback: () => goWorkTab('feedback'),
            } : {}),
            editorBase: editorSavedBase,
            selectionInfo, editorDirty: dirty,
          }
          const references = { references: taskReferences, notesRevision, onRemoveTaskReference: removeTaskReference, onTaskReferencesCleared: clearTaskReferences }
          if (['plan', 'characters', 'world', 'plot'].includes(workTab)) {
            const focus = workTab === 'plan' ? (isMain ? planFocus || 'concept' : 'all') : workTab
            return h(BlueprintPanel, { call, workId: work.id, workTitle: work.title, focus, highlightVolumeId: isMain && workTab === 'plan' ? highlightOutlineId : '', ...references })
          }
          if (workTab === 'analysis') return h(AnalysisPanel, { call, workId: work.id, onOpenEvidence: openEvidence })
          if (workTab === 'knowledge') return h(KnowledgePanel, { call, workId: work.id, workTitle: work.title, onOpenEvidence: openEvidence })
          if (workTab === 'memory') return h(MemoryPanel, { call, workId: work.id, workTitle: work.title, chapters: bundle.chapters, selectedChapterId: chapter?.id || active, onOpenChapter: openChapterFromTab, onLocate: locateQuotation, ...references })
          if (workTab === 'review') return h(PolishPanel, { ...shared, initialSection: 'review', focused: true })
          if (workTab === 'history') return h(PolishPanel, { ...shared, initialSection: 'versions', focused: true })
          if (workTab === 'feedback') return h(PolishPanel, { ...shared, initialSection: 'feedback', focused: true })
          if (workTab === 'polish') return h(PolishPanel, shared)
          return null
        }

        if (isMain) {
          const showDock = writingTab && !immersive
          const dockWidth = showDock && detailInlineOpen ? layout.right : 0
          const showRightHandle = writingTab && layout.detailOn && !focusActive && !immersive && layout.right > 0
          const gridColumns = writingTab
            ? `${layout.left}px ${layout.left ? 5 : 0}px minmax(0, 1fr) ${showRightHandle ? 5 : 0}px ${dockWidth}px`
            : `${layout.left}px ${layout.left ? 5 : 0}px minmax(0, 1fr) 0px 0px`
          const railCache = chapterRailCacheRef.current
          const orderedVolumes = railStructure.orderedVolumes
          const groups = railStructure.groups
          const nextVolumeNumber = railStructure.nextVolumeNumber
          const collapsedRaw = collapsedVolumes[work.id]
          const collapsedForWork = Array.isArray(collapsedRaw) ? collapsedRaw : EMPTY_RAIL_LIST
          const treeActive = treeQuery.trim().length > 0
          const railVisibleNow = Boolean(leftVisible)
          chapterRailVisibleRef.current = railVisibleNow
          const handleChapterRailScroll = event => {
            if (!chapterRailVisibleRef.current) return
            const top = event?.currentTarget?.scrollTop
            if (typeof top === 'number' && work?.id) chapterRailScrollRef.current = { workId: work.id, top }
          }
          let chapterRows = EMPTY_RAIL_LIST
          let railTotals = { labels: [], bookLabel: '' }
          let railEpoch = railCache.uiEpoch
          if (railVisibleNow) {
            chapterRows = buildChapterRows(bundle.chapters, editor, draftsRef.current, work.id, chapterRowsCacheRef.current)
            if (railCache.structureVersion !== railStructure.version) {
              railCache.structureVersion = railStructure.version
              railCache.rows.clear()
            }
            railTotals = updateChapterRailTotals(railStructure, chapterRows, railCache.totals)
            railCache.totals = railTotals
            const railDeps = [
              work.id, selectedVolumeId, busy, jobRunning, chapterAddOpen, addKind,
              insertTarget, renaming, dragTarget, draggingItem, contextMenu, railAddOpen, outlinePicker, outlineData,
              collapsedRaw, leftAsDrawer, focusActive, treeActive, treeQuery, treeSearch,
              trashOpen, bundle.trash, railStructure.version,
            ]
            if (!sameRailDeps(railCache.uiDeps, railDeps)) {
              railCache.uiDeps = railDeps
              railCache.uiEpoch += 1
              railCache.rows.clear()
            }
            railEpoch = railCache.uiEpoch
          }
          const renderVolumeOutlinePicker = volume => {
            const data = outlineData.workId === work.id ? outlineData : { loading: true, error: '', volumes: [] }
            const linked = volume.outlineId ? (data.volumes || []).find(item => item.id === volume.outlineId) : null
            const changeOutline = async value => {
              try {
                const next = await call('updateVolume', { workId: work.id, volumeId: volume.id, outlineId: value || null })
                if (!applyMetaBundle(next)) return
                showNotice('success', value ? '已关联卷纲；卷纲内容没有改动。' : '已取消卷纲关联。')
              } catch (error) { showError(error, '关联卷纲', '卷纲与目录均未改动', '请稍后重试') }
            }
            return h('div', { className: 'nw-volume-outline' },
              h('div', { className: 'nw-muted nw-small' }, '卷纲来自“故事规划”的作者确认计划；按卷单独关联，不按同名自动合并。'),
              data.loading ? h('div', { className: 'nw-muted nw-small' }, '正在读取正式卷纲…')
                : data.error ? h('div', { className: 'nw-muted nw-small' }, `读取失败：${data.error}`)
                  : h(React.Fragment, null,
                    h('select', { className: 'nw-select', value: volume.outlineId || '', disabled: busy || jobRunning, 'aria-label': '关联卷纲', onChange: event => changeOutline(event.target.value) },
                      h('option', { value: '' }, '不关联卷纲'),
                      (data.volumes || []).map(item => h('option', { key: item.id, value: item.id }, `第${item.order || '?'}卷《${item.title || '未命名'}》${item.startChapter ? ` · 第${item.startChapter}–${item.endChapter || '?'}章` : ''}`))),
                    linked ? h('div', { className: 'nw-row' },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setPlanFocus('plot'); setHighlightOutlineId(linked.id); setOutlinePicker(null); setWorkTab('plan') } }, '打开关联卷纲'),
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || jobRunning, onClick: () => changeOutline('') }, '取消关联'))
                      : h('div', { className: 'nw-muted nw-small' }, volume.outlineId ? '关联的卷纲已不存在，可重新选择。' : (data.volumes || []).length ? '尚未关联卷纲。未关联时写作只按目录实际位置匹配唯一卷纲；章序变化导致范围归属不清时会提示你选择，不会静默套用。' : '还没有正式卷纲，可在故事规划里编辑正式资料。')))
          }
          const chapterRail = !leftVisible
            ? h('aside', {
              ref: chapterRailRef, onScroll: handleChapterRailScroll,
              className: `nw-chapter-rail is-collapsed ${leftAsDrawer ? 'nw-rail-drawer' : ''}`,
              style: leftAsDrawer ? undefined : { gridColumn: '1' }, 'aria-label': '章节列表',
            })
            : h('aside', {
              ref: chapterRailRef, onScroll: handleChapterRailScroll,
              className: `nw-chapter-rail ${leftAsDrawer ? 'nw-rail-drawer' : ''}`,
              style: leftAsDrawer ? undefined : { gridColumn: '1' }, 'aria-label': '章节列表',
            },
            h('div', { className: 'nw-rail-head' },
              h('div', { className: 'nw-rail-head-title' },
                h('span', { className: 'nw-rail-title' }, '目录'),
                h('span', { className: 'nw-rail-stats' }, `${orderedVolumes.length} 卷 · ${bundle.chapters.length} 章 · 全书 ${railTotals.bookLabel}`)),
              h('div', { className: 'nw-rail-head-actions' },
                h('button', { type: 'button', className: 'nw-icon-btn', title: '定位当前章', 'aria-label': '定位当前章', disabled: !selectedChapter, onClick: locateCurrentChapter }, '◎'),
                h('button', { type: 'button', className: 'nw-icon-btn nw-rail-add-btn', title: '新建章或卷', 'aria-label': '新建章或卷', 'aria-expanded': railAddOpen, disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); setRailAddOpen(value => !value) } }, '+'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', disabled: busy, title: '收起章节列表', 'aria-label': '收起章节列表', onClick: toggleLeft }, '‹'))),
            railAddOpen ? h('div', { className: 'nw-rail-add-menu', role: 'menu', 'aria-label': '新建' },
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setRailAddOpen(false); openAddChapter() } }, '新建章'),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setRailAddOpen(false); openAddVolume() } }, '新建卷')) : null,
            h('div', { className: 'nw-rail-tools' },
              h('div', { className: 'nw-rail-search' },
                h('input', {
                  className: 'nw-input', value: treeQuery, placeholder: '搜索章节或正文…', 'aria-label': '搜索目录',
                  onChange: event => setTreeQuery(event.target.value),
                  onKeyDown: event => { if (event.key === 'Escape') { event.preventDefault(); setTreeQuery('') } },
                }),
                treeQuery ? h('button', { type: 'button', className: 'nw-rail-search-clear', title: '清空搜索', 'aria-label': '清空搜索', onClick: () => setTreeQuery('') }, '×') : null)),
            chapterAddOpen && addKind === 'chapter' && !insertTarget ? h(AddChapterForm, { key: `${work.id}-chapter`, inline: true, call, workId: work.id, nextNumber, volumes: orderedVolumes, defaultVolumeId: selectedVolumeId, onSubmitting: next => { if (next) { persistCurrentDraft(); persistEditorScratch() } setBusy(next) }, onCancel: cancelAddChapter, onAdded: acceptAddedChapter }) : null,
            chapterAddOpen && addKind === 'volume' ? h(AddVolumeForm, { key: `${work.id}-volume`, inline: true, call, workId: work.id, nextNumber: nextVolumeNumber, onSubmitting: next => { if (next) { persistCurrentDraft(); persistEditorScratch() } setBusy(next) }, onCancel: cancelAddChapter, onAdded: acceptAddedVolume }) : null,
            treeActive ? h('div', { className: 'nw-chapter-search-results' },
              h('div', { className: 'nw-muted nw-small', style: { padding: '4px 4px 2px' } }, '搜索已保存的标题和正文；未保存草稿请先保存。'),
              treeSearch.loading ? h('div', { className: 'nw-muted nw-small', style: { padding: '6px 4px' } }, '正在搜索…')
                : treeSearch.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, treeSearch.error)
                  : (treeSearch.matches || []).length ? treeSearch.matches.map(match => h('button', {
                  key: `${match.chapterId}-${match.field}`, type: 'button', className: 'nw-search-hit', disabled: busy || chapterAddOpen,
                    onClick: () => { setTreeQuery(''); if (leftAsDrawer) setRailDrawer(null); if (match.chapterId !== selectedChapterId) selectChapter(match.chapterId); else locateCurrentChapter() },
                  },
                  h('span', { className: 'nw-search-hit-title' }, nwChapterDisplayName(match.chapterId, chapterDisplayIndex, { recordedTitle: match.title || '' })),
                  h('span', { className: 'nw-search-hit-meta' }, match.field === 'title' ? '标题匹配' : '正文匹配'),
                  match.field === 'body' ? h('span', { className: 'nw-search-hit-snippet' }, match.snippet) : null))
                    : h('div', { className: 'nw-muted nw-small', style: { padding: '6px 4px' } }, '没有匹配的章节。'))
              : h('div', { className: 'nw-chapter-list' }, groups.length > 0 ? groups.map((group, groupIndex) => {
                const volume = group.volume
                const collapsed = Boolean(volume && collapsedForWork.includes(volume.id))
                const selected = volume ? selectedVolumeId === volume.id : false
                const volumeMenuOpen = contextMenu?.kind === 'volume' && contextMenu.id === volume?.id
                const volumeRenaming = Boolean(volume && renaming?.type === 'volume' && renaming.id === volume.id)
                const groupDropActive = (dragTarget?.type === 'group' && dragTarget.id === group.key)
                  || (dragTarget?.type === 'volume' && dragTarget.id === volume?.id)
                return h('div', {
                  key: group.key,
                  className: `nw-volume-group ${selected ? 'is-selected-volume' : ''} ${groupDropActive ? 'is-drop-target' : ''}`,
                  onDragOver: event => handleGroupDragOver(event, volume),
                  onDragLeave: handleGroupDragLeave,
                  onDrop: event => handleGroupDrop(event, volume),
                },
                  h('div', {
                    className: `nw-volume-head ${volumeMenuOpen ? 'is-menu-open' : ''} ${volumeRenaming ? 'is-renaming' : ''}`,
                    draggable: volume ? !busy && !jobRunning && !chapterAddOpen && !volumeRenaming : false,
                    title: volume ? `拖动移动卷 ${group.name}` : undefined,
                    'aria-label': volume ? `卷 ${group.name}` : undefined,
                    onDragStart: volume ? event => startDrag(event, { type: 'volume', id: volume.id }) : undefined,
                    onDragEnd: volume ? endDrag : undefined,
                    onContextMenu: volume ? event => openVolumeMenuAt(volume, event) : undefined,
                    onDoubleClick: volume ? event => { event.preventDefault(); startVolumeRename(volume) } : undefined,
                  },
                    volumeRenaming
                      ? h(InlineRenameInput, { key: `vol-rename-${volume.id}`, initial: volume.title, ariaLabel: '卷名', className: 'nw-inline-rename-volume', onSave: title => saveVolumeRename(volume.id, title), onCancel: () => setRenaming(null) })
                      : h(React.Fragment, null,
                        volume ? h('button', {
                          type: 'button', className: 'nw-volume-toggle', 'aria-expanded': !collapsed, title: collapsed ? '展开此卷' : '折叠此卷',
                          onClick: () => toggleVolumeCollapsed(volume.id),
                          onKeyDown: event => { if (event.key === 'F2') { event.preventDefault(); startVolumeRename(volume) } },
                        }, `${collapsed ? '▸' : '▾'} ${group.name}`)
                          : h('span', { className: 'nw-volume-title' }, group.name),
                        volume && selected ? h('span', { className: 'nw-volume-selected-dot', title: '新建章默认归此卷', 'aria-label': '新建章默认归此卷' }) : null,
                        h('span', { className: 'nw-volume-meta', title: `${group.chapterIndexes.length} 章 · ${railTotals.labels[groupIndex]}` }, collapsed && volume.id === currentVolumeId ? `当前章 · ${group.chapterIndexes.length}` : String(group.chapterIndexes.length)),
                        volume ? h('span', { className: 'nw-volume-actions' },
                          h('button', { type: 'button', className: 'nw-icon-btn nw-volume-add-chapter', title: `在卷 ${group.name} 新建章`, 'aria-label': `在卷 ${group.name} 新建章`, disabled: busy || jobRunning || chapterAddOpen, onDragStart: event => event.stopPropagation(), onClick: () => openAddChapterInVolume(volume) }, '+'),
                          h('button', { type: 'button', className: 'nw-icon-btn nw-volume-menu-btn', title: `卷操作 ${group.name}`, 'aria-label': `卷操作 ${group.name}`, 'aria-expanded': volumeMenuOpen, disabled: busy || jobRunning || chapterAddOpen, onDragStart: event => event.stopPropagation(), onClick: event => openVolumeMenuAt(volume, event) }, '⋯')) : null)),
                  volume && outlinePicker === volume.id ? renderVolumeOutlinePicker(volume) : null,
                  !collapsed && group.chapterIndexes.length === 0 ? h('div', { className: 'nw-volume-empty' }, '空卷，可在上方“新建章”并归入此卷。') : null,
                  !collapsed ? group.chapterIndexes.map((chapterIndex) => {
                    const row = chapterRows[chapterIndex]
                    const { item, words, dirty } = row
                    const itemVolumeId = item.volumeId || item.volume?.id || null
                    const beforeTarget = dragTarget?.type === 'chapter' && dragTarget.id === item.id && dragTarget.position === 'before'
                    const afterTarget = dragTarget?.type === 'chapter' && dragTarget.id === item.id && dragTarget.position === 'after'
                    const rowActive = selectedChapterId === item.id
                    const chapterRenaming = renaming?.type === 'chapter' && renaming.id === item.id
                    const displayName = nwChapterDisplayName(item, chapterDisplayIndex)
                    const cachedRow = railCache.rows.get(item.id)
                    if (cachedRow && cachedRow.row === row && cachedRow.structureVersion === railStructure.version
                      && cachedRow.epoch === railEpoch && cachedRow.active === rowActive) return cachedRow.element
                    const element = h(React.Fragment, { key: item.id },
                      h('div', {
                        className: `nw-chapter-row ${beforeTarget ? 'is-drag-target-before' : ''} ${afterTarget ? 'is-drag-target-after' : ''} ${draggingItem?.type === 'chapter' && draggingItem.id === item.id ? 'is-dragging' : ''} ${chapterRenaming ? 'is-renaming' : ''}`,
                        draggable: !chapterRenaming && !busy && !jobRunning && !chapterAddOpen,
                        onDragStart: event => startDrag(event, { type: 'chapter', id: item.id }),
                        onDragEnd: endDrag,
                        onDragOver: event => handleChapterDragOver(event, item),
                        onDrop: event => handleChapterDrop(event, item),
                        onContextMenu: event => openChapterMenuAt(item, event),
                        onDoubleClick: event => { event.preventDefault(); startChapterRename(item) },
                      },
                        chapterRenaming
                          ? h(InlineRenameInput, { key: `ch-rename-${item.id}`, initial: item.title, ariaLabel: '章节标题', className: 'nw-inline-rename-chapter', onSave: title => saveChapterRename(item.id, title), onCancel: () => setRenaming(null) })
                          : h('button', {
                            key: item.id, type: 'button', className: `nw-chapter-item ${selectedChapterId === item.id ? 'is-active' : ''}`,
                            'aria-current': selectedChapterId === item.id ? 'true' : undefined, disabled: busy || chapterAddOpen,
                            title: displayName,
                            onClick: () => { if (leftAsDrawer) setRailDrawer(null); if (item.id !== selectedChapterId) selectChapter({ target: { value: item.id } }) },
                            onKeyDown: event => { if (event.key === 'F2') { event.preventDefault(); startChapterRename(item) } },
                          },
                            h('span', { className: 'nw-chapter-item-title' }, displayName),
                            h('span', { className: 'nw-chapter-item-meta', title: `${countLabel(words)}${dirty ? ' · 有未保存草稿' : ''}` }, countLabel(words)),
                            dirty ? h('span', { className: 'nw-chapter-dirty-dot', 'aria-label': '有未保存草稿', title: '有未保存草稿' }) : null)),
                      chapterAddOpen && addKind === 'chapter' && insertTarget?.anchorId === item.id ? h(AddChapterForm, {
                        key: `${work.id}-insert-${item.id}-${insertTarget.side}`,
                        inline: true, call, workId: work.id, nextNumber, volumes: orderedVolumes,
                        defaultVolumeId: itemVolumeId || null, anchorChapterId: item.id,
                        insertMode: insertTarget.side, anchorTitle: item.title,
                        onSubmitting: next => { if (next) { persistCurrentDraft(); persistEditorScratch() } setBusy(next) },
                        onCancel: cancelAddChapter, onAdded: acceptAddedChapter,
                      }) : null)
                    railCache.rows.set(item.id, { row, structureVersion: railStructure.version, epoch: railEpoch, active: rowActive, element })
                    return element
                  }) : null)
              }) : h('div', { className: 'nw-muted nw-small', style: { padding: '8px 6px' } }, orderedVolumes.length ? '还没有章节；可选中卷后新建章。' : '还没有章节')),
            h('div', { className: 'nw-trash-section' },
              h('button', { type: 'button', className: 'nw-trash-toggle', 'aria-expanded': trashOpen, disabled: busy || jobRunning || chapterAddOpen, onClick: () => setTrashOpen(value => !value) }, `${trashOpen ? '▾' : '▸'} 回收站${trashItems.length ? `（${trashItems.length}）` : ''}`),
              trashOpen ? (trashItems.length ? h('div', { className: 'nw-trash-list' }, trashItems.map(entry => h('div', { key: entry.trashId, className: 'nw-trash-item' },
                h('div', { className: 'nw-small' }, entry.kind === 'volume' ? `卷《${entry.title}》 · ${entry.chapterCount || 0} 章` : `章节《${entry.title}》`),
                h('div', { className: 'nw-muted nw-small' }, entry.kind === 'volume'
                  ? (entry.chapterAction === 'keep'
                    ? (entry.chapterCount ? '章节保留在未分卷；恢复只恢复卷' : '空卷；可恢复')
                    : '卷与章节一起保留；恢复时一并还原')
                  : `${entry.volumeTitle ? `原属《${entry.volumeTitle}》` : '原属未分卷'} · 原文/版本/章纲保留`),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || jobRunning || chapterAddOpen, onClick: () => performRestoreTrash(entry) }, entry.kind === 'volume' ? (entry.chapterAction === 'keep' || !entry.chapterCount ? '恢复卷' : '恢复卷和章节') : '恢复章节'))))
                : h('div', { className: 'nw-muted nw-small' }, '回收站是空的。删除的章节或卷会暂存在这里，可随时恢复。')) : null),
            work.source?.split?.needsManualAttention ? h('div', { className: 'nw-rail-foot' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { setNotice(null); setModal('manualSplit') } }, '手动分章校正')) : null)
          const contextMenuChapter = contextMenu?.kind === 'chapter' ? (bundle.chapters || []).find(item => item.id === contextMenu.id) : null
          const contextMenuVolume = contextMenu?.kind === 'volume' ? orderedVolumes.find(item => item.id === contextMenu.id) : null
          const contextMenuNode = contextMenu && (contextMenuChapter || contextMenuVolume) ? h('div', {
            className: 'nw-context-menu', role: 'menu', style: { left: contextMenu.x, top: contextMenu.y },
            'aria-label': contextMenu.kind === 'chapter' ? `章节操作 ${contextMenuChapter?.title || ''}` : `卷操作 ${contextMenuVolume?.title || ''}`,
          },
            contextMenu.kind === 'chapter' && contextMenuChapter ? h(React.Fragment, null,
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); startChapterRename(contextMenuChapter) } }, '重命名 (F2)'),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); openNameSheet(contextMenuChapter) } }, '取名'),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); openInsertChapter(contextMenuChapter, 'before') } }, '前插章'),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); openInsertChapter(contextMenuChapter, 'after') } }, '后插章'),
              h('label', { className: 'nw-context-field' },
                h('span', { className: 'nw-label' }, '移到卷'),
                h('select', {
                  className: 'nw-select', value: (contextMenuChapter.volumeId || contextMenuChapter.volume?.id) || '', disabled: busy || jobRunning || chapterAddOpen,
                  'aria-label': `移动章节《${contextMenuChapter.title}》到卷`,
                  onChange: event => {
                    const value = event.target.value || null
                    const current = (contextMenuChapter.volumeId || contextMenuChapter.volume?.id) || null
                    setContextMenu(null)
                    if (value !== current) performMoveChapter(contextMenuChapter.id, { volumeId: value }, '已移动章节到目标卷末尾')
                  },
                },
                  h('option', { value: '' }, '未分卷'),
                  orderedVolumes.map(option => h('option', { key: option.id, value: option.id }, option.title)))),
              h('div', { className: 'nw-context-sep' }),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item nw-menu-danger', disabled: busy || jobRunning || chapterAddOpen, onClick: () => openChapterConfirm(contextMenuChapter) }, '移入回收站'))
            : contextMenu.kind === 'volume' && contextMenuVolume ? h(React.Fragment, null,
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); openAddChapterInVolume(contextMenuVolume) } }, '在此卷新建章'),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); startVolumeRename(contextMenuVolume) } }, '重命名 (F2)'),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); setSelectedVolumeId(contextMenuVolume.id) } }, '设为默认新建卷'),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); openVolumeOutline(contextMenuVolume) } }, '关联卷纲'),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); performMoveVolume(contextMenuVolume.id, { direction: 'up' }, '卷顺序已上移') } }, '上移此卷'),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item', disabled: busy || jobRunning || chapterAddOpen, onClick: () => { setContextMenu(null); performMoveVolume(contextMenuVolume.id, { direction: 'down' }, '卷顺序已下移') } }, '下移此卷'),
              h('div', { className: 'nw-context-sep' }),
              h('button', { type: 'button', role: 'menuitem', className: 'nw-menu-item nw-menu-danger', disabled: busy || jobRunning || chapterAddOpen, onClick: () => openVolumeConfirm(contextMenuVolume, (groups.find(g => g.key === contextMenuVolume.id)?.chapterIndexes || []).length) }, '删除卷…'))
            : null)
          : null
          const confirmDialogNode = confirmDialog ? h('div', { className: 'nw-confirm-overlay' },
            h('div', { className: 'nw-confirm-dialog', role: 'dialog', 'aria-modal': true, 'aria-label': confirmDialog.title },
              h('div', { className: 'nw-confirm-title' }, confirmDialog.title),
              h('div', { className: 'nw-confirm-message' }, confirmDialog.message),
              renderTrashOutcomeOptions(confirmDialog),
              h('div', { className: 'nw-row' }, (confirmDialog.actions || []).map((action, index) => h('button', {
                key: index, type: 'button', className: `nw-btn ${action.danger ? 'nw-btn-danger' : (index === 0 ? 'nw-btn-ghost' : 'nw-btn-primary')}`,
                onClick: () => action.onPick(confirmDialog),
              }, action.label)))))
            : null
          return h(React.Fragment, null,
            h('div', {
              ref: workbenchRef,
              className: `nw-workbench ${infoCollapsed ? 'is-info-collapsed' : ''} ${focusActive ? 'is-focus-workbench' : ''} ${writingTab ? 'is-writing-desk' : ''}`,
              style: { gridTemplateColumns: gridColumns },
            },
              chapterRail,
              !layout.leftOn || !layout.left || focusActive ? null : h('div', {
                className: 'nw-resize-handle', style: { gridColumn: '2' }, role: 'separator', 'aria-orientation': 'vertical', 'aria-label': '拖动调整章节栏宽度',
                title: '拖动调整章节栏宽度，双击恢复默认', onPointerDown: event => startResize('left', event), onDoubleClick: () => resetPanelWidth('left'),
              }),
              h('div', { className: `nw-main-pane ${workTab === 'write' ? 'is-writer' : ''}`, style: { gridColumn: '3' } },
                workTab !== 'write' ? h('div', { className: 'nw-main-pane-inner' },
                  h(Notice, { notice, onDismiss: () => setNotice(null) }),
                  renderPanel()) : null,
                h('div', { className: `nw-main-pane-inner is-writer nw-writer-holder ${workTab === 'write' ? '' : 'is-hidden-tab'}` },
                  renderWriterShell())),
              !writingTab || !layout.detailOn || !layout.right || focusActive || immersive ? null : h('div', {
                className: 'nw-resize-handle', style: { gridColumn: '4' }, role: 'separator', 'aria-orientation': 'vertical', 'aria-label': '拖动调整资料栏宽度',
                title: '拖动调整资料栏宽度，双击恢复默认', onPointerDown: event => startResize('right', event), onDoubleClick: () => resetPanelWidth('right'),
              }),
              showDock ? h(WorkInfoRail, {
                key: `${work.id}:${railRestoreEpoch}`,
                call, bundle, selectedChapter: chapter, workTab, goalDraft, setGoalDraft, saveGoal, goalRef: goalInputRef, busy,
                onLookup: () => { setRailDrawer(null); runSelectionLookup({ text: '' }) },
                onReload: reloadWork, onRewrite: startRewriteFromPolish, setNotice: showNotice,
                onLocate: locateQuotation,
                onOpenChapter: openChapterFromTab,
                onLocateOutline: locateOutline,
                onOpenHistory: () => goWorkTab('history'),
                onOpenFeedback: () => goWorkTab('feedback'),
                editorBase: editorSavedBase,
                selectionInfo, editorDirty: dirty,
                style: dockOverlayOpen ? undefined : { gridColumn: '5' }, drawer: dockOverlayOpen, detailOpen: detailVisible,
                activeTool, onSelectTool: (key, options) => {
                  const beforeTool = activeToolRef.current
                  const from = key !== beforeTool ? beginHistoryJump() : null
                  openDockTool(key, options)
                  if (from && activeToolRef.current !== beforeTool) commitHistoryJump(from)
                }, onCloseDetail: closeDockDetail, aiOpen: writerSheet === 'ai',
                dockScroll: dockScrollMapRef.current, onDockScroll: handleDockScroll,
                overlayWidth: layout.detailOverlayWidth,
                onOpenTab: key => { setRailDrawer(null); goWorkTab(key) },
                onEditWork: () => { setNotice(null); setModal('workMeta') },
                railUiRef, notePrefill, onNotePrefillConsumed: () => setNotePrefill(null),
                outlineLocateRequest,
                taskReferences, onAddTaskReference: addTaskReference, onRemoveTaskReference: removeTaskReference, onNotesChanged: handleNotesChanged,
                onRailNavigationStart: () => {
                  const from = beginHistoryJump()
                  return () => { if (from) commitHistoryJump(from) }
                },
              }) : null,
              focusActive && !immersive && writingTab && !detailVisible ? h('button', {
                type: 'button', className: 'nw-btn nw-btn-small nw-focus-dock-trigger',
                title: '临时查看写作资料与工具', onClick: toggleInfo,
              }, h(DockIcon, { name: 'book', size: 16 }), '资料与工具') : null,
              (leftAsDrawer || dockOverlayOpen) ? h('div', { className: 'nw-drawer-backdrop', 'aria-hidden': true, onClick: () => { if (!chapterAddOpen) closeReferenceRail() } }) : null,
              contextMenu ? h('div', { className: 'nw-context-backdrop', 'aria-hidden': true, onClick: () => setContextMenu(null), onContextMenu: event => { event.preventDefault(); setContextMenu(null) } }) : null,
              contextMenuNode,
              confirmDialogNode))
        }

            if (['plan', 'analysis', 'knowledge', 'memory', 'polish'].includes(workTab)) {
              return h('div', { className: 'nw-body' },
                h(Notice, { notice, onDismiss: () => setNotice(null) }),
                sectionHeader, workTab === 'plan' ? null : tabBar,
                renderPanel())
            }
            return h('div', { className: 'nw-body' },
              h(Notice, { notice, onDismiss: () => setNotice(null) }),
              tabBar,
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: goWorks, disabled: busy }, '← 作品列表'),
                h('span', { className: 'nw-spacer' }),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setNotice(null); setModal('workMeta') }, disabled: busy }, '作品资料'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => goWorkTab('polish'), disabled: busy }, '检查 · 审稿 · 版本'),
                work.kind === 'imported' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setNotice(null); setModal('manualSplit') }, disabled: busy }, '手动分章') : null),
              h('div', { className: 'nw-card' },
                h('div', { className: 'nw-row-between' },
                  h('div', { style: { minWidth: 0 } },
                    h('div', { className: 'nw-item-title', style: { fontSize: 'var(--nw-heading)' } }, work.title),
                    h('div', { className: 'nw-muted nw-small' }, `${work.author || '未填作者'} · ${kindText(work.kind)} · ${bundle.chapters.length} 章 · 更新于 ${fmtTime(work.updatedAt)}`)),
                  h('div', { className: 'nw-row' },
                    work.purpose ? h('span', { className: 'nw-tag' }, purposeText(work.purpose)) : null,
                    work.source?.split?.needsManualAttention ? h('span', { className: 'nw-tag nw-tag-accent' }, '待手动分章') : null)),
                warnings.length > 0 ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, warnings.join('；')) : null,
                work.storyRequirements ? h('details', { className: 'nw-muted nw-small' },
                  h('summary', { style: { cursor: 'pointer' } }, '故事要求 / 灵感'),
                  h('div', { style: { marginTop: 5, whiteSpace: 'pre-wrap', color: 'var(--nw-fg)' } }, work.storyRequirements)) : null,
                h('div', { className: 'nw-row' },
                  field('章节', h('select', { className: 'nw-select', value: selectedChapterId, disabled: busy || jobRunning, onChange: selectChapter, 'aria-label': '选择章节' },
                    bundle.chapters.map(item => h('option', { key: item.id, value: item.id }, `${item.title}${item.versionCount ? ` · ${item.versionCount} 版` : item.hasOriginal ? ' · 原文' : ''}`)))),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', style: { alignSelf: 'flex-end', marginBottom: 1 }, disabled: busy, onClick: openAddChapter }, '＋ 新增章节'))),
              renderSidebarChapter())
          }

          const renderModal = () => {
            if (modal === 'new') return h(NewWorkForm, {
              call, onCancel: () => setModal(null),
              onCreated: async next => {
                if (!confirmDiscardAll('打开新作品')) { setModal(null); return }
                resetWorkSession({ discardDrafts: true })
                clearEditorScratch()
                setModal(null); setView('work'); setNotice(null); await useBundle(next)
              },
            })
            if (modal === 'import') return h(ImportWorkForm, {
              key: `import-${importSeq}`,
              call,
              defaultPurpose: importPurpose,
              initialFiles: importSeed,
              onCancel: () => { setModal(null); setImportSeed(null) },
              onChanged: () => {
                setShelfRevision(value => value + 1)
                return loadWorks()
              },
              onLearn: work => {
                setImportSeed(null)
                setLearningTarget(work)
                enterApprentice()
              },
              onOpen: async workId => { setModal(null); setImportSeed(null); await openWork(workId) },
            })
            if (modal === 'workMeta' && bundle) return h(WorkMetaForm, { call, work: bundle.work, onCancel: () => setModal(null), onSaved: async next => { bundleRef.current = next; setBundle(next); setModal(null); showNotice('success', '作品资料已保存。') } })
            if (modal === 'addChapter' && bundle) {
              return h(AddChapterForm, { call, workId: bundle.work.id, nextNumber: railStructureOf(bundle).nextNumber, volumes: bundle.volumes || [], defaultVolumeId: selectedVolumeId, onCancel: () => setModal(null), onAdded: next => { setModal(null); acceptAddedChapter(next) } })
            }
            if (modal === 'manualSplit' && bundle) return h(ManualSplitForm, { call, workId: bundle.work.id, onCancel: () => setModal(null), onApplied: async next => { setModal(null); resetWorkSession(); await useBundle(next); showNotice('success', `分章已校正为 ${next.chapters.length} 章。原文未改动。`) } })
            if (modal === 'goal' && bundle && selectedChapter) return h('div', { className: 'nw-dialog' },
              h('div', { className: 'nw-card-title' }, `章节目标 · ${selectedChapter.title}`),
              field('本章目标（作者确认后保存）',
                h('textarea', {
                  className: 'nw-textarea', rows: 4, value: goalDraft, disabled: busy,
                  placeholder: '用一两句话写下当前确认的章节目标，例如：主角在雨夜发现店里的留声机自己响了。',
                  onChange: event => setGoalDraft(event.target.value),
                }),
                '只保存你确认的目标；空着也可以先保存正文，不会强制要求审批。'),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || goalDraft === (selectedChapter.goal || ''), onClick: async () => { if (await saveGoal()) setModal(null) } }, '保存本章目标'),
                h('button', { type: 'button', className: 'nw-btn', onClick: () => setModal(null) }, '取消')))
            if (modal === 'models') return h(ModelsPanel, { call, onClose: () => setModal(null) })
            return null
          }

          const closeMenu = event => {
            try {
              const details = event?.currentTarget?.closest?.('details')
              if (details) details.open = false
            } catch {}
          }
          const compatNotice = compat && compat.ok === false ? h('div', { className: 'nw-alert nw-alert-warn nw-small nw-compat', style: { margin: '8px 10px 0' } },
            h('div', null, '当前 DSH 版本有部分接口不兼容，相关功能已降级：'),
            (compat.issues || []).map((item, index) => h('div', { key: index }, `· ${item.surface}${item.message ? '：' + item.message : ''}`))) : null
          const appearanceButton = h('button', {
            type: 'button', className: 'nw-btn nw-btn-small', 'aria-expanded': writerSheet === 'settings',
            title: '外观与排版', onClick: () => setWriterSheet(writerSheet === 'settings' ? null : 'settings'),
          }, h(DockIcon, { name: 'theme', size: 16 }), 'Aa 外观')
          const themeProbe = h('span', { ref: themeProbeRef, 'aria-hidden': true, style: { position: 'absolute', width: 0, height: 0, visibility: 'hidden', pointerEvents: 'none', backgroundColor: 'var(--dsw-alias-bg-base, transparent)' } })
          const rootStyle = { ...appearanceStyle(reader, hostDark), ...paperStyle }
          const header = h('div', { className: 'nw-header' },
            h('span', { className: 'nw-brand' }, h('span', { className: 'nw-brand-icon' }, h(Icon, { size: 15 })), h('span', null, tt('tab.title'))),
            appearanceButton,
            isMain ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', title: `查找功能（${shortcutLabel(shortcut)}）`, onClick: () => openSearch(false) }, h(DockIcon, { name: 'search', size: 16 }), tt('search.button')) : null,
            modal ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => setModal(null) }, h(DockIcon, { name: 'chevronLeft', size: 16 }), '返回') : (view === 'work' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: goWorks }, h(DockIcon, { name: 'chevronLeft', size: 16 }), '作品列表') : null),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || loading, onClick: refreshCurrent }, h(DockIcon, { name: 'refresh', size: 16 }), '刷新'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || jobRunning, onClick: () => { setNotice(null); setModal('models') } }, h(DockIcon, { name: 'settings', size: 16 }), '模型设置'))

          if (isMain) {
            const inWork = view === 'work' && !!bundle && !modal
            const pageLabel = (LEGACY_PAGES.find(([key]) => key === workTab) || [, ''])[1]
            const moreItems = []
            if (inWork) {
              moreItems.push(
                h('button', { key: 'apprentice', type: 'button', className: 'nw-more-item', title: '打开学徒（保留当前稿件、选区和阅读位置）', onClick: event => { closeMenu(event); enterApprentice() } }, '学徒'),
                h('button', { key: 'tasks', type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); goStudioSection('tasks') } }, '任务'),
                h('button', { key: 'notes-library', type: 'button', className: 'nw-more-item', title: '打开灵感库（保留当前稿件、选区和阅读位置）', onClick: event => { closeMenu(event); goStudioSection('notes') } }, '灵感库'),
                h('button', { key: 'stats', type: 'button', className: 'nw-more-item', title: '查看码字统计（保留当前稿件、选区和阅读位置）', onClick: event => { closeMenu(event); goStudioSection('stats') } }, '码字统计'),
                h('button', { key: 'trash', type: 'button', className: 'nw-more-item', title: '打开回收站（保留当前稿件、选区和阅读位置）', onClick: event => { closeMenu(event); goStudioSection('trash') } }, '回收站'),
                h('div', { key: 'sep-1', className: 'nw-more-sep' }),
                LEGACY_PAGES.filter(([key]) => key !== 'history' && !hiddenTabs.includes(key)).map(([key, label]) => h('button', {
                  key, type: 'button', className: 'nw-more-item',
                  onClick: event => { closeMenu(event); goWorkTab(key) },
                }, label)),
                h('div', { key: 'sep-2', className: 'nw-more-sep' }),
                bundle.work.kind === 'imported' ? h('button', {
                  key: 'manualSplit', type: 'button', className: 'nw-more-item',
                  onClick: event => { closeMenu(event); setNotice(null); setModal('manualSplit') },
                }, '手动分章') : null,
                h('button', { key: 'workMeta', type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); setNotice(null); setModal('workMeta') } }, '作品资料'),
                h('button', { key: 'models', type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); setNotice(null); setModal('models') } }, '模型设置'),
                h('button', { key: 'shortcut', type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); openSearch(true) } }, '查找与快捷键设置'),
                h('button', { key: 'refresh', type: 'button', className: 'nw-more-item', disabled: busy || loading, onClick: event => { closeMenu(event); refreshCurrent() } }, '刷新'))
            } else {
              if (view === 'apprentice' && bundleRef.current) {
                moreItems.push(h('button', { key: 'return-write', type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); returnToWork() } }, '返回写作'))
              }
              if (view !== 'tasks') {
                moreItems.push(h('button', { key: 'tasks', type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); goStudioSection('tasks') } }, '任务'))
              }
              if (view === 'works') {
                moreItems.push(h('button', { key: 'apprentice', type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); enterApprentice() } }, '学徒'))
              }
              moreItems.push(
                h('div', { key: 'sep-1', className: 'nw-more-sep' }),
                h('button', { key: 'models', type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); setNotice(null); setModal('models') } }, '模型设置'),
                h('button', { key: 'shortcut', type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); openSearch(true) } }, '查找与快捷键设置'),
                h('button', { key: 'refresh', type: 'button', className: 'nw-more-item', disabled: busy || loading, onClick: event => { closeMenu(event); refreshCurrent() } }, '刷新'))
            }
            const canGoBack = historyState.index > 0 && !busy && !navPending && !chapterAddOpen
            const canGoForward = historyState.index >= 0 && historyState.index < historyState.length - 1 && !busy && !navPending && !chapterAddOpen
            const historyButtons = h('div', { className: 'nw-main-history', role: 'group', 'aria-label': '插件内导航' },
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small nw-history-btn', 'aria-label': '后退',
                title: '后退（Alt+← / 鼠标侧键）', disabled: !canGoBack, 'data-history-action': 'back',
                onClick: () => runHistoryAction('back'),
              }, h(DockIcon, { name: 'chevronLeft', size: 16 })),
              h('button', {
                type: 'button', className: 'nw-btn nw-btn-small nw-history-btn', 'aria-label': '前进',
                title: '前进（Alt+→ / 鼠标侧键）', disabled: !canGoForward, 'data-history-action': 'forward',
                onClick: () => runHistoryAction('forward'),
              }, h(DockIcon, { name: 'chevronRight', size: 16 })))
            const mainHeader = h('header', { className: 'nw-main-header' },
              h('span', { className: 'nw-main-brand', title: tt('tab.title') },
                h('span', { className: 'nw-brand-icon' }, h(Icon, { size: 16 })),
                h('span', null, tt('tab.title'))),
              historyButtons,
              inWork ? h('div', { className: 'nw-main-crumb' },
                h('button', { type: 'button', className: 'nw-crumb-link', title: '返回书架', disabled: busy && chapterAddOpen, onClick: goWorks }, '书架'),
                h('span', { className: 'nw-crumb-sep' }, '/'),
                h('span', { className: 'nw-main-book', title: bundle.work.title }, bundle.work.title),
                workTab !== 'write' && pageLabel ? h('span', { className: 'nw-crumb-sep' }, '/') : null,
                workTab !== 'write' && pageLabel ? h('span', null, pageLabel) : null) : null,
              (() => {
                const crumb = { apprentice: '学徒', tasks: '任务中心', notes: '灵感库', stats: '码字统计', trash: '回收站', settings: '设置' }[view] || ''
                return crumb ? h('div', { className: 'nw-main-crumb' },
                  h('span', null, '/'),
                  h('span', null, crumb)) : null
              })(),
              h('span', { className: 'nw-spacer' }),
              appearanceButton,
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', title: `查找功能（${shortcutLabel(shortcut)}）`, onClick: () => openSearch(false) }, h(DockIcon, { name: 'search', size: 16 }), tt('search.button'), h('kbd', { className: 'nw-kbd' }, shortcutLabel(shortcut))),
              inWork && workTab !== 'write' ? h('button', {
                type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', title: '返回固定的正文写作界面',
                onClick: () => goWorkTab('write'),
              }, h(DockIcon, { name: 'file', size: 16 }), '返回写作') : null,
              modal ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => setModal(null) }, h(DockIcon, { name: 'chevronLeft', size: 16 }), '返回') : null,
              h('details', { className: 'nw-more' },
                h('summary', { className: 'nw-btn nw-btn-small' }, h(DockIcon, { name: 'more', size: 16 }), '更多'),
                h('div', { className: 'nw-more-menu' }, moreItems)))
            return h('div', {
              className: `nw-root nw-root-main ${focusActive ? 'is-focus' : ''}`, ref: rootRef, style: rootStyle,
              onDragEnter: onPageDragEnter,
              onDragOver: onPageDragOver,
              onDragLeave: onPageDragLeave,
              onDrop: onPageDrop,
            },
              h('style', null, CSS),
              themeProbe,
              mainHeader,
              compatNotice,
              modal ? h('div', { className: 'nw-main-modal' }, h('div', { className: 'nw-main-modal-inner' },
                h(Notice, { notice, onDismiss: () => setNotice(null) }), renderModal())) : renderStudioView(),
              homeDragging && canDropImport ? h('div', { className: 'nw-drop-overlay', 'aria-hidden': true },
                h('div', { className: 'nw-drop-overlay-card' },
                  h('div', { className: 'nw-dropzone-icon' }, h(Icon, { size: 30 })),
                  h('div', { className: 'nw-card-title' }, '松开以导入 TXT / MD'),
                  h('div', { className: 'nw-muted' }, view === 'apprentice'
                    ? '默认只供学徒学习；预览后仍可修改。'
                    : '支持多选文件；确认前不会创建作品。'))) : null,
              searchOpen ? renderSearchOverlay() : null,
              writerSheet === 'settings' ? renderSettingsSheet() : null,
              renderShelfOverlays())
          }

          return h('div', { className: 'nw-root', ref: rootRef, style: rootStyle },
            h('style', null, CSS),
            themeProbe,
            header,
            compatNotice,
            modal ? h('div', { className: 'nw-body' }, h(Notice, { notice, onDismiss: () => setNotice(null) }), renderModal()) : (view === 'work' && bundle ? renderWork() : renderWorksList()),
            writerSheet === 'settings' ? renderSettingsSheet() : null)
        }

        const MainWorkspace = props => h(Workspace, { ...props, surface: 'main' })
        const PanelIcon = ({ size = 16 }) => h(Icon, { size })

        const registerUi = hostCtx => {
          hostCtx.effect(() => {
            const attempt = (label, fn) => {
              try {
                const dispose = fn()
                return typeof dispose === 'function' ? dispose : () => {}
              } catch (error) {
                console.error(`[novel-workshop] 注册 ${label} 失败（DSH 接口可能已变更），已跳过：`, error)
                return () => {}
              }
            }
            const locale = serviceOf(hostCtx, 'locale')
            const tabs = serviceOf(hostCtx, 'sidebarRightTabs')
            const slots = serviceOf(hostCtx, 'slots')
            const sidebarRight = serviceOf(hostCtx, 'sidebarRight')
            const disposeLocale = locale && typeof locale.register === 'function'
              ? attempt('locale.register', () => locale.register(NS, { zh: ZH, en: EN }))
              : () => {}
            if (!tabs || typeof tabs.register !== 'function') console.error('[novel-workshop] 当前 DSH 未提供 sidebarRightTabs.register，右侧栏标签无法注册。')
            if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') console.error('[novel-workshop] 当前 DSH 未提供 slots.inject/register，右侧栏面板无法渲染。')
            const disposePanelIcon = slots && typeof slots.inject === 'function' && typeof slots.register === 'function'
              ? attempt('slots.inject(sidebar.panellist)', () => slots.inject('sidebar.panellist', () => slots.register({
                name: 'sidebar.panellist',
                id: ID,
                order: 60,
                label: () => t('tab.title'),
                locale: NS,
              }, PanelIcon)))
              : () => {}
            const disposeMain = slots && typeof slots.inject === 'function' && typeof slots.register === 'function'
              ? attempt('slots.inject(main)', () => slots.inject('main', () => slots.register({
                name: 'main',
                key: ID,
                locale: NS,
              }, MainWorkspace)))
              : () => {}
            const disposeType = tabs && typeof tabs.register === 'function' ? attempt('sidebarRightTabs.register', () => tabs.register({
              id: ID,
              kind: KIND,
              title: () => t('tab.title'),
              guide: [{
                id: 'novel-workshop',
                order: 41,
                title: () => t('tab.title'),
                description: () => t('guide.description'),
                icon: Icon,
              }],
            })) : () => {}
            const disposeBody = slots && typeof slots.inject === 'function' && typeof slots.register === 'function'
              ? attempt('slots.inject(sidebar.right.pane.tab)', () => slots.inject('sidebar.right.pane.tab', () => slots.register({
                name: 'sidebar.right.pane.tab',
                key: ID,
                locale: NS,
              }, Workspace)))
              : () => {}
            const disposeTitle = slots && typeof slots.inject === 'function' && typeof slots.register === 'function'
              ? attempt('slots.inject(sidebar.right.pane.tab.title)', () => slots.inject('sidebar.right.pane.tab.title', () => slots.register({
                name: 'sidebar.right.pane.tab.title',
                key: ID,
                locale: NS,
              }, Title)))
              : () => {}
            return () => {
              try {
                const openTabs = sidebarRight?.openTabs && typeof sidebarRight.openTabs.getSnapshot === 'function'
                  ? sidebarRight.openTabs.getSnapshot()
                  : []
                for (const tab of openTabs) {
                  if (tab.kind !== KIND) continue
                  if (typeof sidebarRight.closeIn === 'function') sidebarRight.closeIn(tab.sessionId, tab.tabId)
                }
              } catch (error) {
                console.warn('[novel-workshop] 关闭既有侧栏标签时出错：', error)
              }
              for (const dispose of [disposeTitle, disposeBody, disposeType, disposePanelIcon, disposeMain, disposeLocale]) {
                try { dispose() } catch {}
              }
            }
          }, 'novel-workshop: right-sidebar tab and registration')
        }
        if (typeof ctx.inject === 'function') {
          ctx.inject(['slots', 'sidebarRightTabs', 'sidebarRight'], hostCtx => registerUi(hostCtx))
        } else {
          registerUi(ctx)
        }
      },
    }
