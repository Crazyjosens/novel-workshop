
        function useRailPersistent(storeRef, key, initial) {
          const [value, setValue] = React.useState(() => {
            const store = storeRef?.current
            if (store && Object.prototype.hasOwnProperty.call(store, key)) return store[key]
            return typeof initial === 'function' ? initial() : initial
          })
          const set = next => {
            const resolved = typeof next === 'function' ? next(value) : next
            if (storeRef && storeRef.current) storeRef.current[key] = resolved
            setValue(resolved)
          }
          return [value, set]
        }
        function WorkInfoRail({
          call, bundle, selectedChapter, workTab, style, drawer, detailOpen,
          activeTool, onSelectTool, onCloseDetail, onOpenTab, onEditWork, onLookup,
          goalDraft, setGoalDraft, saveGoal, goalRef, busy, onReload, onRewrite, setNotice, onLocate, onLocateOutline, onOpenHistory, onOpenFeedback, editorBase, selectionInfo, editorDirty, onOpenChapter = null,
          aiOpen, dockScroll, onDockScroll, overlayWidth,
          railUiRef, notePrefill, onNotePrefillConsumed, outlineLocateRequest,
          taskReferences: taskReferencesProp = [], onAddTaskReference, onRemoveTaskReference, onNotesChanged,
          onRailNavigationStart = null,
        }) {
          const work = bundle.work
          const taskReferences = Array.isArray(taskReferencesProp) ? taskReferencesProp : []
          const rk = name => `${work?.id || ''}:${name}`
          const [bp, setBp] = useState(null)
          const [bpLoading, setBpLoading] = useState(true)
          const [bpError, setBpError] = useState('')
          const [memoryData, setMemoryData] = useState(null)
          const [memoryLoading, setMemoryLoading] = useState(false)
          const [memoryError, setMemoryError] = useState('')
          const [outlineTab, setOutlineTab] = useRailPersistent(railUiRef, rk('outlineTab'), 'chapter')
          const [outlineChapterId, setOutlineChapterId] = useRailPersistent(railUiRef, rk('outlineChapterId'), selectedChapter?.id || '')
          const [characterId, setCharacterId] = useRailPersistent(railUiRef, rk('characterId'), '')
          const [worldKey, setWorldKey] = useRailPersistent(railUiRef, rk('worldKey'), 'setting')
          const [memoryId, setMemoryId] = useRailPersistent(railUiRef, rk('memoryId'), selectedChapter?.id || '')
          const [charSnapshotChapterId, setCharSnapshotChapterId] = useRailPersistent(railUiRef, rk('charSnapshotChapterId'), selectedChapter?.id || '')
          const [foreshadowFilter, setForeshadowFilter] = useRailPersistent(railUiRef, rk('foreshadowFilter'), 'open')
          const [foreshadowThreadId, setForeshadowThreadId] = useRailPersistent(railUiRef, rk('foreshadowThreadId'), '')
          const [conceptSection, setConceptSection] = useRailPersistent(railUiRef, rk('conceptSection'), 'core')
          const [volumeId, setVolumeId] = useRailPersistent(railUiRef, rk('volumeId'), '')
          const [dirQuery, setDirQuery] = useRailPersistent(railUiRef, rk('dirQuery'), '')
          const [noteQuery, setNoteQuery] = useRailPersistent(railUiRef, rk('noteQuery'), '')
          const [noteCategoryFilter, setNoteCategoryFilter] = useRailPersistent(railUiRef, rk('noteCategoryFilter'), '')
          const [selectedNoteId, setSelectedNoteId] = useRailPersistent(railUiRef, rk('selectedNoteId'), '')
          const [railBusy, setRailBusy] = useState(false)
          const [railMsg, setRailMsg] = useState(null)
          const [charEdit, setCharEdit] = useState(null)
          const [worldEdit, setWorldEdit] = useState(null)
          const [customEdit, setCustomEdit] = useState(null)
          const [outlineEdit, setOutlineEdit] = useState(null)
          const [overviewEdit, setOverviewEdit] = useState(null)
          const [volumeEdit, setVolumeEdit] = useState(null)
          const [conceptEdit, setConceptEdit] = useState(null)
          const [memEdit, setMemEdit] = useState(null)
          const foreEditRef = useRef(null)
          const [foreBoardDirty, setForeBoardDirty] = useState(false)
          const [charSnapshot, setCharSnapshot] = useState(null)
          const [charSnapshotLoading, setCharSnapshotLoading] = useState(false)
          const [charSnapshotError, setCharSnapshotError] = useState('')
          const [charMentions, setCharMentions] = useState({ name: '', loading: false, error: '', matches: [] })
          const [notes, setNotes] = useState([])
          const [noteCategories, setNoteCategories] = useState([])
          const [notesLoading, setNotesLoading] = useState(false)
          const [notesError, setNotesError] = useState('')
          const [notesRev, setNotesRev] = useState(0)
          const [noteDraft, setNoteDraft] = useState(null)
          const [discussionReturnText, setDiscussionReturnText] = useState('')
          const [discussionSourceLabel, setDiscussionSourceLabel] = useState('手动带回 DSH 讨论（粘贴）')
          const [discussionParse, setDiscussionParse] = useState(null)
          const [discussionOptions, setDiscussionOptions] = useState([])
          const [discussionChoiceId, setDiscussionChoiceId] = useState('')
          const [discussionConclusion, setDiscussionConclusion] = useState('')
          const [discussionDestination, setDiscussionDestination] = useState('note')
          const [discussionTitle, setDiscussionTitle] = useState('')
          const [discussionMaterialType, setDiscussionMaterialType] = useState('inspiration')
          const [discussionTagsText, setDiscussionTagsText] = useState('')
          const [discussionOutlineChapterId, setDiscussionOutlineChapterId] = useState('')
          const [discussionCharacter, setDiscussionCharacter] = useState('')
          const [discussionField, setDiscussionField] = useState('role')
          const [discussionBusy, setDiscussionBusy] = useState(false)
          const [sceneBrief, setSceneBrief] = useState(null)
          const [sceneHintDraft, setSceneHintDraft] = useState(() => emptySceneHintFields())
          const [sceneHintBaseline, setSceneHintBaseline] = useState(() => emptySceneHintFields())
          const [sceneHintLoading, setSceneHintLoading] = useState(false)
          const [sceneHintSaving, setSceneHintSaving] = useState(false)
          const [sceneHintError, setSceneHintError] = useState('')
          const [sceneHintMsg, setSceneHintMsg] = useState(null)
          const [sceneHintLoadOk, setSceneHintLoadOk] = useState(false)
          const [sceneHintReloadTick, setSceneHintReloadTick] = useState(0)
          const sceneHintLoadedKeyRef = useRef('')
          const sceneHintEditedRef = useRef(false)
          const sceneHintSeqRef = useRef(0)
          const outlineLocateHandledRef = useRef('')
          const [dirOpen, setDirOpen] = useState(false)
          const [allToolsOpen, setAllToolsOpen] = useState(false)
          const detailScrollRef = useRef(null)
          const dirScrollRef = useRef(null)
          const selectedNoteRef = useRef(null)
          const scrollMemoryRef = useRef(dockScroll && typeof dockScroll === 'object' ? dockScroll : {})
          const charKey = (item, index) => item?.id || item?.name || `char-${index}`
          const prevToolRef = useRef(activeTool)
          const prevChapterRef = useRef(selectedChapter?.id || '')
          const snapshotSeqRef = useRef(0)
          const snapshotErrorKeyRef = useRef('')
          const chapterList = Array.isArray(bundle.chapters) ? bundle.chapters : []
          const selectedMemoryChapterId = selectedChapter?.id || ''
          const selectedVersionKey = selectedChapter?.selectedVersionId || ''
          const memoryRequestKey = `${work?.id || ''}|${work?.updatedAt || ''}|${selectedMemoryChapterId}|${selectedVersionKey}`
          const needsFullMemory = Boolean(work?.id && detailOpen && (activeTool === 'memory' || activeTool === 'foreshadow' || activeTool === 'characters'))
          const chapterJustSwitched = prevChapterRef.current !== selectedMemoryChapterId
          const snapshotChapterId = (chapterJustSwitched && selectedMemoryChapterId)
            ? selectedMemoryChapterId
            : (charSnapshotChapterId || selectedMemoryChapterId || chapterList[0]?.id || '')
          const snapshotFollowsMemory = Boolean(needsFullMemory && activeTool === 'characters' && snapshotChapterId && snapshotChapterId === selectedMemoryChapterId)
          const memoryArrived = Boolean(needsFullMemory && memoryData && typeof memoryData === 'object'
            && memoryData.__requestKey === memoryRequestKey && memoryData.__workId === work?.id
            && memoryData.__forChapterId === selectedMemoryChapterId)
          const memoryFresh = memoryArrived && memoryData.chapterId === selectedMemoryChapterId
          const memoryMismatch = memoryArrived && !memoryFresh
          const snapshotFromMemory = snapshotFollowsMemory && memoryFresh ? memoryData : null
          const snapshotTargetChapter = chapterList.find(item => item.id === snapshotChapterId) || null
          const snapshotRequestKeyNow = `${work?.id || ''}|${work?.updatedAt || ''}|${snapshotChapterId}|${snapshotTargetChapter?.selectedVersionId || ''}`
          const charSnapshotFresh = Boolean(!snapshotFollowsMemory && charSnapshot && typeof charSnapshot === 'object'
            && charSnapshot.__forChapterId === snapshotChapterId
            && charSnapshot.__requestKey === snapshotRequestKeyNow
            && charSnapshot.chapterId === snapshotChapterId)
          const snapshotData = snapshotFollowsMemory ? snapshotFromMemory : (charSnapshotFresh ? charSnapshot : null)
          const snapshotLoadingNow = snapshotFollowsMemory
            ? Boolean(!snapshotFromMemory && !memoryError && !memoryMismatch)
            : charSnapshotLoading
          const snapshotErrorNow = snapshotFollowsMemory
            ? (snapshotFromMemory ? '' : (memoryError || (memoryMismatch ? '返回的记忆章节与所选章节不一致，未显示快照。' : '')))
            : (snapshotErrorKeyRef.current === snapshotRequestKeyNow ? charSnapshotError : '')

          const loadedBpWorkRef = useRef('')
          useEffect(() => {
            let cancelled = false
            if (!work?.id) return undefined
            const firstForWork = loadedBpWorkRef.current !== work.id
            if (firstForWork) { loadedBpWorkRef.current = work.id; setBp(null); setBpLoading(true) }
            setBpError('')
            ;(async () => {
              try {
                const res = await call('getBlueprint', { workId: work.id })
                if (!cancelled) setBp(res)
              } catch (error) { if (!cancelled) { setBpError(messageOf(error)); if (firstForWork) setBp(null) } }
              finally { if (!cancelled) setBpLoading(false) }
            })()
            return () => { cancelled = true }
          }, [work?.id, work?.updatedAt, workTab])

          useEffect(() => {
            if (!needsFullMemory) return undefined
            let cancelled = false
            const key = memoryRequestKey
            const chapterId = selectedMemoryChapterId
            setMemoryLoading(true); setMemoryError('')
            ;(async () => {
              try {
                const res = await call('getMemory', { workId: work.id, chapterId: chapterId || undefined, includeAll: true })
                if (cancelled) return
                setMemoryData(res && typeof res === 'object'
                  ? { ...res, __requestKey: key, __workId: work.id, __forChapterId: chapterId }
                  : res)
                setMemoryId(prev => ((res?.chapters || []).some(ch => ch.chapterId === prev) ? prev : (chapterId || res?.chapters?.[0]?.chapterId || '')))
              } catch (error) { if (!cancelled) { setMemoryError(messageOf(error)); setMemoryData(null) } }
              finally { if (!cancelled) setMemoryLoading(false) }
            })()
            return () => { cancelled = true }
          }, [needsFullMemory, memoryRequestKey, work?.id, selectedMemoryChapterId])

          useEffect(() => {
            const id = selectedChapter?.id || ''
            if (prevChapterRef.current === id) return
            prevChapterRef.current = id
            setOutlineChapterId(id)
            setMemoryId(id)
            if (id) setCharSnapshotChapterId(id)
          }, [selectedChapter?.id])
          useEffect(() => {
            if (prevToolRef.current === activeTool) return
            prevToolRef.current = activeTool
            if (activeTool === 'outline') {
              const request = outlineLocateRequest
              const pendingLocate = Boolean(request && request.chapterId && outlineLocateHandledRef.current !== `${request.at || ''}|${request.chapterId}`)
              if (!pendingLocate) {
                setOutlineChapterId(selectedChapter?.id || '')
                setOutlineTab('chapter')
                setOutlineEdit(null); setOverviewEdit(null); setVolumeEdit(null)
              }
            }
            if (activeTool === 'memory') { setMemoryId(selectedChapter?.id || ''); setMemEdit(null) }
          }, [activeTool])
          useEffect(() => {
            if (activeTool !== 'goal' || !detailOpen || !work?.id || !selectedChapter?.id) return undefined
            const workId = work.id
            const chapterId = selectedChapter.id
            const key = `${workId}:${chapterId}`
            const seq = ++sceneHintSeqRef.current
            const freshChapter = sceneHintLoadedKeyRef.current !== key
            if (freshChapter) {
              sceneHintLoadedKeyRef.current = key
              sceneHintEditedRef.current = false
              setSceneBrief(null)
              setSceneHintDraft(emptySceneHintFields())
              setSceneHintBaseline(emptySceneHintFields())
              setSceneHintError('')
              setSceneHintMsg(null)
              setSceneHintLoadOk(false)
            }
            setSceneHintLoading(true)
            ;(async () => {
              try {
                const res = await call('getContextPreview', { workId, chapterId })
                if (seq !== sceneHintSeqRef.current) return
                const brief = res?.preview?.sceneBrief || null
                const editable = sceneHintFields(brief?.editable)
                setSceneBrief(brief)
                setSceneHintBaseline(editable)
                if (!sceneHintEditedRef.current) setSceneHintDraft(editable)
                setSceneHintError('')
                setSceneHintLoadOk(true)
              } catch (error) {
                if (seq !== sceneHintSeqRef.current) return
                setSceneBrief(null)
                setSceneHintError(`读取本章情境提示失败：${messageOf(error, '请稍后重试。')}`)
              } finally {
                if (seq === sceneHintSeqRef.current) setSceneHintLoading(false)
              }
            })()
            return () => { if (sceneHintSeqRef.current === seq) sceneHintSeqRef.current += 1 }
          }, [work?.id, selectedChapter?.id, activeTool, detailOpen, sceneHintReloadTick])
          useEffect(() => { setDirOpen(false) }, [activeTool, work?.id])

          const formal = bp?.blueprint || {}
          const positioning = formal.positioning || {}
          const outline = formal.outline || {}
          const pending = bp?.pendingProposals || []
          const discussions = (bp?.discussions || []).slice(0, 3)
          const chapters = bundle.chapters || []
          const railChapterIndex = nwBuildChapterIndex(chapters, { fullDirectory: true })
          const railChapterLabel = (chapterId, recordedTitle = '') => nwChapterDisplayName(chapterId || '', railChapterIndex, { recordedTitle })
          const characters = formal.characters || []

          useEffect(() => {
            if (activeTool !== 'characters') return
            const list = bp?.blueprint?.characters || []
            if (!list.length) return
            setCharacterId(prev => (list.some((item, index) => charKey(item, index) === prev) ? prev : (list[0] ? charKey(list[0], 0) : '')))
          }, [activeTool, bp, work?.id])
          useEffect(() => {
            foreEditRef.current = null
            setForeBoardDirty(false)
            setCharSnapshot(null)
            setCharSnapshotError('')
          }, [work?.id])
          useEffect(() => {
            const ids = chapters.map(ch => ch.id)
            if (!ids.length) return
            if (!charSnapshotChapterId || !ids.includes(charSnapshotChapterId)) {
              setCharSnapshotChapterId(selectedChapter?.id && ids.includes(selectedChapter.id) ? selectedChapter.id : ids[0])
            }
          }, [work?.id, charSnapshotChapterId, selectedChapter?.id, chapters.length])
          useEffect(() => {
            if (!work?.id || !detailOpen || activeTool !== 'characters') return undefined
            const cid = snapshotChapterId
            if (!cid) {
              snapshotSeqRef.current += 1
              snapshotErrorKeyRef.current = ''
              setCharSnapshot(null); setCharSnapshotLoading(false); setCharSnapshotError('')
              return undefined
            }
            if (snapshotFollowsMemory) {
              snapshotSeqRef.current += 1
              snapshotErrorKeyRef.current = ''
              setCharSnapshotLoading(false); setCharSnapshotError('')
              return undefined
            }
            const requestKey = snapshotRequestKeyNow
            const seq = ++snapshotSeqRef.current
            let cancelled = false
            snapshotErrorKeyRef.current = ''
            setCharSnapshotLoading(true); setCharSnapshotError('')
            ;(async () => {
              try {
                const res = await call('getMemory', { workId: work.id, chapterId: cid })
                if (cancelled || seq !== snapshotSeqRef.current) return
                if (!res || typeof res !== 'object' || res.chapterId !== cid) throw new Error(`快照返回的章节与所选 ${cid} 不一致，已丢弃。`)
                setCharSnapshot({ ...res, __forChapterId: cid, __requestKey: requestKey })
              } catch (error) {
                if (cancelled || seq !== snapshotSeqRef.current) return
                snapshotErrorKeyRef.current = requestKey
                setCharSnapshotError(messageOf(error)); setCharSnapshot(null)
              } finally { if (!cancelled && seq === snapshotSeqRef.current) setCharSnapshotLoading(false) }
            })()
            return () => { cancelled = true }
          }, [work?.id, work?.updatedAt, detailOpen, activeTool, snapshotChapterId, snapshotTargetChapter?.selectedVersionId])

          const selectedCharacterIndex = characters.findIndex((item, index) => charKey(item, index) === characterId)
          const selectedCharacter = selectedCharacterIndex >= 0 ? characters[selectedCharacterIndex] : (characters[0] || null)
          const selectedCharKey = selectedCharacter ? charKey(selectedCharacter, selectedCharacterIndex >= 0 ? selectedCharacterIndex : 0) : ''
          const outlineChapter = chapters.find(item => item.id === outlineChapterId) || selectedChapter || chapters[0] || null
          const outlineChapterIndex = chapters.findIndex(item => item.id === outlineChapter?.id)
          const outlineForChapter = (formal.chapters || []).find(item => item.chapterId === outlineChapter?.id)
          const volumeForChapter = (formal.volumes || []).filter(item => outlineChapter && outlineChapter.order >= item.startChapter && (!item.endChapter || outlineChapter.order <= item.endChapter))
          const worldField = BP_WORLD_FIELDS.find(([key]) => key === worldKey) || BP_WORLD_FIELDS[0]
          const memoryChapters = (memoryData?.chapters || []).filter(item => !selectedChapter || item.order <= selectedChapter.order || item.chapterId === selectedChapter.id)
          const selectedMemoryChapter = memoryChapters.find(item => item.chapterId === memoryId) || (memoryData?.chapters || []).find(item => item.chapterId === memoryId) || null
          const memoryRecord = selectedMemoryChapter?.record || (memoryId === memoryData?.chapterId ? memoryData?.selected : null)

          const foreshadowView = nwForeshadowView(memoryData)
          const openCount = foreshadowView.openCount
          const resolvedCount = foreshadowView.resolvedCount

          // ---------- UI-04：右栏直接编辑正式资料/前情/伏笔与独立便笺 ----------
          const pickFields = (fields, object) => Object.fromEntries(fields.map(([key]) => [key, typeof object?.[key] === 'string' ? object[key] : '']))
          const oldCharBase = selectedCharacter ? pickFields(BP_CHARACTER_FIELDS, selectedCharacter) : null
          const charDirty = Boolean(charEdit && (charEdit.isNew
            ? BP_CHARACTER_FIELDS.some(([key]) => String(charEdit.fields?.[key] || '').trim())
            : JSON.stringify(charEdit.fields) !== JSON.stringify(oldCharBase || {})))
          const worldFieldValue = typeof formal.world?.[worldField[0]] === 'string' ? formal.world[worldField[0]] : ''
          const worldDirty = Boolean(worldEdit && worldEdit.key === worldField[0] && worldEdit.value !== worldFieldValue)
          const customCategories = Array.isArray(formal.world?.custom) ? formal.world.custom : []
          const selectedCustomId = worldKey.startsWith('custom:') ? worldKey.slice(7) : ''
          const isNewCustom = worldKey === '__new_custom__'
          const selectedCustom = customCategories.find(item => item.id === selectedCustomId) || null
          const customBase = customEdit && !customEdit.isNew ? customCategories.find(item => item.id === customEdit.id) : null
          const customDirty = Boolean(customEdit && (customEdit.isNew
            ? Boolean(String(customEdit.title || '').trim() || String(customEdit.content || '').trim())
            : (!customBase || customEdit.title !== customBase.title || customEdit.content !== customBase.content)))
          const pickOutlineFields = item => ({
            ...pickFields(BP_CHAPTER_FIELDS, item || {}), title: typeof item?.title === 'string' ? item.title : '',
            calmChapter: item?.calmChapter === true,
          })
          const outlineBaseFor = id => pickOutlineFields((formal.chapters || []).find(item => item.chapterId === id))
          const outlineBase = pickOutlineFields(outlineForChapter)
          const outlineDirty = Boolean(outlineEdit && JSON.stringify(outlineEdit.fields) !== JSON.stringify(outlineBaseFor(outlineEdit.chapterId)))
          const pickOverview = source => ({
            ...pickFields(BP_OUTLINE_FIELDS, source || {}),
            plannedChapters: String(source?.plannedChapters ?? 0), remainingChapters: String(source?.remainingChapters ?? 0),
          })
          const overviewBase = pickOverview(formal.outline)
          const overviewDirty = Boolean(overviewEdit && JSON.stringify(overviewEdit) !== JSON.stringify(overviewBase))
          const volumes = formal.volumes || []
          const selectedVolume = volumes.find(item => item.id === volumeId) || volumes[0] || null
          const pickVolume = item => ({
            ...pickFields(BP_VOLUME_FIELDS.filter(([key]) => !['startChapter', 'endChapter'].includes(key)), item || {}),
            startChapter: String(item?.startChapter ?? 0), endChapter: String(item?.endChapter ?? 0),
          })
          const volumeBase = selectedVolume ? pickVolume(selectedVolume) : pickVolume(null)
          const volumeDraftBase = volumeEdit && !volumeEdit.isNew ? volumes.find(item => item.id === volumeEdit.id) : null
          const volumeDirty = Boolean(volumeEdit && (volumeEdit.isNew
            ? Boolean(String(volumeEdit.fields?.title || '').trim() || String(volumeEdit.fields?.summary || '').trim())
            : !volumeDraftBase || JSON.stringify(volumeEdit.fields) !== JSON.stringify(pickVolume(volumeDraftBase))))
          const positioningBase = pickFields(BP_POSITIONING_FIELDS, positioning)
          const conceptDirty = Boolean(conceptEdit && JSON.stringify(conceptEdit) !== JSON.stringify(positioningBase))
          const memorySummaryValue = selectedMemoryChapter?.summary || memoryRecord?.summary || ''
          const memBaseSummary = id => {
            const ch = (memoryData?.chapters || []).find(item => item.chapterId === id)
            return ch?.summary || (memoryData?.chapterId === id ? memoryData?.selected?.summary : '') || ''
          }
          const memDirty = Boolean(memEdit && memEdit.summary !== memBaseSummary(memEdit.chapterId))
          const foreDirty = foreBoardDirty
          const noteDraftBase = noteDraft && noteDraft.id ? notes.find(item => item.id === noteDraft.id) || null : null
          const makeNoteDraft = (item = {}, options = {}) => {
            const isNewNote = options.newNote === true || !item.id
            const source = normalizeNoteSource(item.source, { type: options.sourceType || 'manual' })
            const sourceLabel = item.sourceLabel !== undefined ? item.sourceLabel : source.label
            const sourceUrl = item.sourceUrl !== undefined ? item.sourceUrl : source.url
            return {
              id: item.id || '', isNew: isNewNote, title: item.title || '', text: item.text || '',
              category: item.category || (isNewNote ? (options.category || '灵感') : '未分类'),
              chapterId: item.chapterId || '', quote: item.quote || '',
              materialType: normalizeNoteMaterialType(item.materialType),
              tagsText: parseNoteTags(item.tagsText !== undefined ? item.tagsText : item.tags).join('，'),
              sourceLabel: String(sourceLabel || ''), sourceUrl: String(sourceUrl || ''), source,
            }
          }
          const noteFields = item => {
            const source = normalizeNoteSource(item?.source, { type: 'manual' })
            const sourceLabel = item?.sourceLabel !== undefined ? item.sourceLabel : source.label
            const sourceUrl = item?.sourceUrl !== undefined ? item.sourceUrl : source.url
            return {
              title: String(item?.title || '').trim(), text: String(item?.text || ''),
              category: String(item?.category || '').trim() || '未分类', chapterId: item?.chapterId || '',
              quote: String(item?.quote || '').trim(),
              materialType: normalizeNoteMaterialType(item?.materialType),
              tags: parseNoteTags(item?.tagsText !== undefined ? item.tagsText : item?.tags),
              sourceLabel: String(sourceLabel || '').trim(), sourceUrl: String(sourceUrl || '').trim(),
            }
          }
          const noteDraftDirty = Boolean(noteDraft && (noteDraft.isNew
            ? Boolean(noteFields(noteDraft).title || noteFields(noteDraft).text.trim() || noteFields(noteDraft).quote
              || noteFields(noteDraft).tags.length || noteFields(noteDraft).sourceLabel || noteFields(noteDraft).sourceUrl
              || noteFields(noteDraft).materialType !== 'inspiration')
            : !noteDraftBase || JSON.stringify(noteFields(noteDraft)) !== JSON.stringify(noteFields(noteDraftBase))))
          const anyRailDirty = Boolean(charDirty || worldDirty || customDirty || outlineDirty || overviewDirty || volumeDirty || conceptDirty || memDirty || foreDirty || noteDraftDirty)

          const clearEdits = () => {
            setCharEdit(null); setWorldEdit(null); setCustomEdit(null); setOutlineEdit(null); setOverviewEdit(null)
            setVolumeEdit(null); setConceptEdit(null); setMemEdit(null)
            foreEditRef.current = null
            setForeBoardDirty(false)
          }
          const confirmDiscard = message => (typeof window === 'undefined' || typeof window.confirm !== 'function' ? true : window.confirm(message))
          const guardDirty = (dirty, clear, message) => {
            if (!dirty) return true
            if (!confirmDiscard(message)) return false
            clear()
            return true
          }
          const navigateRail = change => {
            const finish = typeof onRailNavigationStart === 'function' ? onRailNavigationStart() : null
            change()
            if (typeof finish === 'function') finish()
          }
          if (railUiRef?.current) {
            railUiRef.current.__leaveGuard = message => guardDirty(anyRailDirty, () => { clearEdits(); setNoteDraft(null) }, message)
          }
          useEffect(() => () => {
            if (railUiRef?.current) railUiRef.current.__leaveGuard = null
          }, [])
          useEffect(() => {
            const request = outlineLocateRequest
            if (!request || !request.chapterId || activeTool !== 'outline') return
            const marker = `${request.at || ''}|${request.chapterId}`
            if (outlineLocateHandledRef.current === marker) return
            const target = chapters.find(item => item.id === request.chapterId)
            if (!target) return
            outlineLocateHandledRef.current = marker
            if (!guardDirty(outlineDirty, () => setOutlineEdit(null), `章纲有未保存的修改，定位到《${target.title || target.id}》的章纲将放弃这些修改。继续吗？`)) return
            setOverviewEdit(null)
            setVolumeEdit(null)
            setOutlineTab('chapter')
            setOutlineChapterId(target.id)
            setRailMsg({ kind: 'info', text: `已定位到《${target.title || target.id}》的章纲（未改动正文）。` })
          }, [outlineLocateRequest, activeTool, chapters.length])
          const openFull = key => {
            if (!guardDirty(anyRailDirty, () => { clearEdits(); setNoteDraft(null) }, '右栏有未保存的修改，打开完整页面会放弃这些修改。继续吗？')) return
            onOpenTab(key)
          }
          const reloadBlueprint = async () => {
            const res = await call('getBlueprint', { workId: work.id })
            setBp(res)
            return res
          }
          const reloadMemory = async () => {
            setMemoryLoading(true); setMemoryError('')
            try {
              const res = await call('getMemory', { workId: work.id, chapterId: selectedChapter?.id, includeAll: true })
              setMemoryData(res && typeof res === 'object'
                ? { ...res, __requestKey: memoryRequestKey, __workId: work.id, __forChapterId: selectedMemoryChapterId }
                : res)
              return res
            } catch (error) { setMemoryError(messageOf(error)); return null } finally { setMemoryLoading(false) }
          }
          const saveBp = async (changes, okText) => {
            setRailBusy(true); setRailMsg(null)
            try {
              const result = await call('saveBlueprint', { workId: work.id, changes })
              await reloadBlueprint()
              const revoked = result?.revokedApprovalIds?.length ? '受影响章节的原批准已撤销，请重新确认。' : ''
              setRailMsg({ kind: 'success', text: `${okText}${revoked}` })
              return result
            } catch (error) {
              setRailMsg({ kind: 'error', text: errorGuide('保存正式资料', error, '已有资料与正文没有改动', '请检查后重试') })
              return null
            } finally { setRailBusy(false) }
          }
          const updateSceneHintField = (fieldName, value) => {
            sceneHintEditedRef.current = true
            setSceneHintMsg(null)
            setSceneHintDraft(prev => ({ ...prev, [fieldName]: value }))
          }
          const sceneHintDirty = !sameSceneHint(sceneHintDraft, sceneHintBaseline)
          const saveSceneHint = async () => {
            if (!work?.id || !selectedChapter?.id || sceneHintSaving) return
            const workId = work.id
            const chapterId = selectedChapter.id
            const key = `${workId}:${chapterId}`
            const submitted = sceneHintFields(sceneHintDraft)
            setSceneHintSaving(true); setSceneHintMsg(null); setSceneHintError('')
            try {
              const saved = await call('saveSceneHint', {
                workId, chapterId,
                action: submitted.action, resistance: submitted.resistance, consequence: submitted.consequence,
              })
              if (sceneHintLoadedKeyRef.current !== key) return
              const savedFields = sceneHintFields(saved?.sceneHint || submitted)
              sceneHintEditedRef.current = false
              setSceneHintBaseline(savedFields)
              setSceneHintDraft(savedFields)
              setSceneHintMsg({ kind: 'success', text: '情境提示已保存；只用于写前参考，不改章纲、正文或审批。' })
              try {
                const res = await call('getContextPreview', { workId, chapterId })
                if (sceneHintLoadedKeyRef.current === key) {
                  const brief = res?.preview?.sceneBrief || null
                  const editable = sceneHintFields(brief?.editable)
                  setSceneBrief(brief)
                  setSceneHintBaseline(editable)
                  setSceneHintDraft(prev => (sameSceneHint(prev, savedFields) ? editable : prev))
                }
              } catch (error) {
                if (sceneHintLoadedKeyRef.current === key) {
                  setSceneHintError(`情境提示已保存，但刷新派生提示失败：${messageOf(error)}。已保存的三个字段仍保留。`)
                }
              }
            } catch (error) {
              if (sceneHintLoadedKeyRef.current === key) {
                setSceneHintMsg({ kind: 'error', text: `保存情境提示失败：${messageOf(error)}。正文、章纲与审批均未改动。` })
              }
            } finally { setSceneHintSaving(false) }
          }

          useEffect(() => {
            if (!work?.id || !detailOpen || activeTool !== 'notes') return undefined
            let cancelled = false
            setNotesLoading(true); setNotesError('')
            ;(async () => {
              try {
                const res = await call('listNotes', { workId: work.id, query: noteQuery, category: noteCategoryFilter })
                if (cancelled) return
                setNotes(res.notes || []); setNoteCategories(res.categories || [])
              } catch (error) { if (!cancelled) setNotesError(messageOf(error)) } finally { if (!cancelled) setNotesLoading(false) }
            })()
            return () => { cancelled = true }
          }, [work?.id, detailOpen, activeTool, noteQuery, noteCategoryFilter, notesRev])
          useEffect(() => {
            if (activeTool !== 'notes' || !detailOpen || !selectedNoteId || notesLoading) return
            const target = selectedNoteRef.current
            if (target && typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'nearest' })
          }, [activeTool, detailOpen, selectedNoteId, notesLoading, notes])
          useEffect(() => {
            if (!work?.id || !detailOpen || activeTool !== 'characters') return undefined
            const name = String(selectedCharacter?.name || '').trim()
            if (!name) { setCharMentions({ name: '', loading: false, error: '', matches: [] }); return undefined }
            let cancelled = false
            setCharMentions(prev => ({ ...prev, name, loading: true, error: '' }))
            ;(async () => {
              try {
                const res = await call('searchChapters', { workId: work.id, query: name, limit: 100 })
                if (!cancelled) setCharMentions({ name, loading: false, error: '', matches: res.matches || [] })
              } catch (error) { if (!cancelled) setCharMentions({ name, loading: false, error: messageOf(error), matches: [] }) }
            })()
            return () => { cancelled = true }
          }, [work?.id, detailOpen, activeTool, selectedCharacter?.name, bp?.updatedAt])
          useEffect(() => {
            if (!notePrefill || activeTool !== 'notes' || !work?.id) return
            if (notePrefill.workId && notePrefill.workId !== work.id) return
            if (noteDraft && noteDraftDirty) {
              setRailMsg({ kind: 'error', text: '当前便笺还有未保存的修改，请先保存或取消，再带入选段。' })
              return
            }
            setNoteDraft(makeNoteDraft({
              id: '', title: '', text: notePrefill.quote || '', category: '选段灵感',
              chapterId: notePrefill.chapterId || '', quote: notePrefill.quote || '',
              materialType: 'inspiration', tags: [], source: notePrefill.source,
            }, { newNote: true, category: '选段灵感', sourceType: 'selection' }))
            setSelectedNoteId('')
            setRailMsg({ kind: 'info', text: '选段已带入灵感便笺草稿，确认保存后才会写入；不会改动正文或正式设定。' })
            onNotePrefillConsumed?.()
          }, [notePrefill, activeTool, noteDraftDirty])

          const dirGroups = []
          const dirFilterText = dirQuery.trim().toLowerCase()
          const dirMatch = textValue => !dirFilterText || String(textValue || '').toLowerCase().includes(dirFilterText)
          if (activeTool === 'goal') {
            dirGroups.push({ label: '当前章', items: selectedChapter ? [{ key: selectedChapter.id, label: selectedChapter.title, meta: '本章目标', active: true }] : [] })
          } else if (activeTool === 'concept') {
            dirGroups.push({ label: '构思', items: [
              { key: 'core', label: '故事内核', active: conceptSection === 'core', onClick: () => { if (conceptSection === 'core') return; if (guardDirty(conceptDirty, () => setConceptEdit(null), '定位与方向有未保存的修改，切换将放弃。继续吗？')) navigateRail(() => setConceptSection('core')) } },
              { key: 'positioning', label: '定位与方向', active: conceptSection === 'positioning', onClick: () => { if (conceptSection === 'positioning') return; navigateRail(() => setConceptSection('positioning')) } },
              { key: 'proposals', label: '待确认提议', meta: `${pending.length} 条`, active: conceptSection === 'proposals', onClick: () => { if (conceptSection === 'proposals') return; if (guardDirty(conceptDirty, () => setConceptEdit(null), '定位与方向有未保存的修改，切换将放弃。继续吗？')) navigateRail(() => setConceptSection('proposals')) } },
              { key: 'discussions', label: '讨论记录', meta: `${discussions.length} 条`, active: conceptSection === 'discussions', onClick: () => { if (conceptSection === 'discussions') return; if (guardDirty(conceptDirty, () => setConceptEdit(null), '定位与方向有未保存的修改，切换将放弃。继续吗？')) navigateRail(() => setConceptSection('discussions')) } },
            ] })
          } else if (activeTool === 'outline') {
            dirGroups.push({ label: '全书', items: [
              { key: 'overview', label: '总纲', active: outlineTab === 'overview', onClick: () => { if (outlineTab === 'overview') return; navigateRail(() => setOutlineTab('overview')) } },
              { key: 'volumes', label: '卷纲', meta: `${(formal.volumes || []).length} 卷`, active: outlineTab === 'volumes', onClick: () => { if (outlineTab === 'volumes') return; navigateRail(() => setOutlineTab('volumes')) } },
            ] })
            if (outlineTab === 'volumes') {
              dirGroups.push({ label: '卷纲列表', items: volumes.filter(volume => dirMatch(`${volume.title} ${volume.summary || ''}`)).map(volume => ({
                key: volume.id || volume.title, label: volume.title || '未命名卷纲',
                meta: `第${volume.order || '?'}卷${volume.startChapter ? ` · ${volume.startChapter}–${volume.endChapter || '?'}章` : ''}`,
                active: selectedVolume && selectedVolume.id === volume.id,
                onClick: () => {
                  if (selectedVolume?.id === volume.id) return
                  if (!guardDirty(volumeDirty, () => setVolumeEdit(null), '卷纲有未保存的修改，切换将放弃。继续吗？')) return
                  navigateRail(() => setVolumeId(volume.id || ''))
                },
              })) })
            }
            const formalChapterIds = new Set((formal.chapters || []).map(item => item.chapterId))
            dirGroups.push({ label: '章纲', items: chapters.filter(ch => dirMatch(`${ch.title || ''} ${ch.id}`)).map(ch => {
              const has = formalChapterIds.has(ch.id)
              return {
                key: ch.id, label: railChapterLabel(ch.id),
                meta: `${ch.id === selectedChapter?.id ? '当前章' : '章节'}${has ? '' : ' · 未建章纲'}`,
                active: outlineTab === 'chapter' && outlineChapterId === ch.id,
                onClick: () => {
                  if (outlineTab === 'chapter' && outlineChapterId === ch.id) return
                  if (!guardDirty(outlineDirty, () => setOutlineEdit(null), '章纲有未保存的修改，切换将放弃。继续吗？')) return
                  navigateRail(() => { setOutlineTab('chapter'); setOutlineChapterId(ch.id) })
                },
              }
            }) })
          } else if (activeTool === 'characters') {
            const charItems = characters.map((item, index) => {
              const key = charKey(item, index)
              return {
                key, label: item.name || `人物 ${index + 1}`, meta: item.role || item.identity || '',
                active: Boolean(selectedCharacter) && selectedCharKey === key && !charEdit?.isNew,
                onClick: () => {
                  if (charEdit?.key === key) return
                  if (!guardDirty(charDirty, () => setCharEdit(null), '人物资料有未保存的修改，切换将放弃。继续吗？')) return
                  navigateRail(() => setCharacterId(key))
                },
              }
            }).filter(item => dirMatch(`${item.label} ${item.meta}`))
            if (charEdit?.isNew) charItems.push({ key: charEdit.key, label: charEdit.fields.name?.trim() || '新人物（草稿）', meta: '未保存', active: true, onClick: () => {} })
            dirGroups.push({ label: '正式人物', items: charItems })
          } else if (activeTool === 'world') {
            const worldItems = BP_WORLD_FIELDS.map(([key, label]) => ({
              key, label, meta: typeof formal.world?.[key] === 'string' && formal.world[key].trim() ? '已填写' : '未填写',
              active: worldKey === key,
              onClick: () => {
                if (worldKey === key) return
                if (!guardDirty(Boolean(worldDirty || customDirty), () => { setWorldEdit(null); setCustomEdit(null) }, '设定有未保存的修改，切换将放弃。继续吗？')) return
                navigateRail(() => setWorldKey(key))
              },
            })).filter(item => dirMatch(`${item.label} ${item.meta}`))
            const customItems = customCategories.map(item => ({
              key: `custom:${item.id}`, label: item.title, meta: '自定义分类',
              active: worldKey === `custom:${item.id}`,
              onClick: () => {
                if (worldKey === `custom:${item.id}`) return
                if (!guardDirty(Boolean(worldDirty || customDirty), () => { setWorldEdit(null); setCustomEdit(null) }, '设定有未保存的修改，切换将放弃。继续吗？')) return
                navigateRail(() => setWorldKey(`custom:${item.id}`))
              },
            })).filter(item => dirMatch(`${item.label} 自定义分类`))
            const newCustomItem = isNewCustom ? [{ key: '__new_custom__', label: customEdit?.title?.trim() || '新自定义分类', meta: '未保存', active: true, onClick: () => {} }]
              : [{ key: '__new_custom__', label: '＋ 新建分类', meta: `${customCategories.length} 个自定义分类`, active: false, onClick: () => {
                if (!guardDirty(Boolean(worldDirty || customDirty), () => { setWorldEdit(null); setCustomEdit(null) }, '设定有未保存的修改，切换将放弃。继续吗？')) return
                setWorldKey('__new_custom__'); setCustomEdit({ id: '', isNew: true, title: '', content: '' })
              } }]
            dirGroups.push({ label: '设定分类', items: worldItems })
            dirGroups.push({ label: '自定义分类', items: [...customItems.filter(item => dirMatch(item.label)), ...(dirFilterText ? [] : newCustomItem)] })
          } else if (activeTool === 'memory') {
            dirGroups.push({ label: '前情章节', items: memoryChapters.map(ch => ({
              key: ch.chapterId, label: railChapterLabel(ch.chapterId, ch.title || ''),
              meta: `${ch.chapterId === selectedChapter?.id ? '当前章 · ' : ''}${ch.status === 'done' ? '有摘要' : ch.status === 'empty' ? '尚无摘要' : '待整理'}`,
              active: memoryId === ch.chapterId, onClick: () => {
                if (memoryId === ch.chapterId) return
                if (!guardDirty(memDirty, () => setMemEdit(null), '前情修改尚未保存，切换将放弃。继续吗？')) return
                navigateRail(() => setMemoryId(ch.chapterId))
              },
            })) })
          } else if (activeTool === 'foreshadow') {
            dirGroups.push({ label: '回收状态', items: [
              { key: 'open', label: '未回收', meta: `${openCount} 条`, active: foreshadowFilter === 'open', onClick: () => { if (foreshadowFilter === 'open') return; navigateRail(() => { setForeshadowFilter('open'); setForeshadowThreadId('') }) } },
              { key: 'deferred', label: '暂缓', meta: `${foreshadowView.deferredCount} 条`, active: foreshadowFilter === 'deferred', onClick: () => { if (foreshadowFilter === 'deferred') return; navigateRail(() => { setForeshadowFilter('deferred'); setForeshadowThreadId('') }) } },
              { key: 'resolved', label: '已收束', meta: `${resolvedCount} 条`, active: foreshadowFilter === 'resolved', onClick: () => { if (foreshadowFilter === 'resolved') return; navigateRail(() => { setForeshadowFilter('resolved'); setForeshadowThreadId('') }) } },
              { key: 'all', label: '全部', meta: `${foreshadowView.total} 条`, active: foreshadowFilter === 'all', onClick: () => { if (foreshadowFilter === 'all') return; navigateRail(() => { setForeshadowFilter('all'); setForeshadowThreadId('') }) } },
            ] })
          } else if (activeTool === 'notes') {
            dirGroups.push({ label: '便笺分类', items: [
              { key: 'all', label: '全部', meta: `${notes.length} 条`, active: noteCategoryFilter === '', onClick: () => { if (noteCategoryFilter === '') return; navigateRail(() => setNoteCategoryFilter('')) } },
              ...noteCategories.map(category => ({
                key: category, label: category, active: noteCategoryFilter === category, onClick: () => { if (noteCategoryFilter === category) return; navigateRail(() => setNoteCategoryFilter(category)) },
              })),
            ] })
            dirGroups.push({ label: '便笺', items: notes.filter(item => dirMatch(`${item.title || ''} ${item.text || ''} ${item.category || ''}`)).map(item => {
              const firstLine = String(item.title || item.text || '').split(/\r?\n/).find(line => line.trim()) || '未命名便笺'
              const unsavedHere = noteDraft && noteDraft.id === item.id && noteDraftDirty
              return {
                key: item.id, label: firstLine.slice(0, 24), meta: `${item.category || '未分类'}${item.chapterId ? ` · ${railChapterLabel(item.chapterId, item.chapterTitle || '')}` : ''}${unsavedHere ? ' · 未保存' : ''}`,
                active: noteDraft && noteDraft.id === item.id,
                onClick: () => {
                  if (noteDraft && noteDraft.id === item.id) return
                  if (!guardDirty(noteDraftDirty, () => { setNoteDraft(null); setRailMsg(null) }, '当前便笺有未保存的修改，切换将放弃。继续吗？')) return
                  navigateRail(() => {
                    setNoteDraft(makeNoteDraft(item))
                    setSelectedNoteId(item.id)
                  })
                },
              }
            }) })
          } else if (activeTool === 'review') {
            dirGroups.push({ label: '当前章', items: selectedChapter ? [{ key: 'review', label: selectedChapter.title, meta: '校对/审稿', active: true }] : [] })
          }
          const dirAvailable = dirGroups.some(group => group.items.length > 0)

          const itemPart = activeTool === 'outline' ? `${outlineTab}:${outlineChapterId}`
            : activeTool === 'characters' ? characterId
              : activeTool === 'world' ? worldKey
                : activeTool === 'memory' ? memoryId
                  : activeTool === 'foreshadow' ? foreshadowFilter
                    : activeTool === 'concept' ? conceptSection : ''
          const scrollKey = `${work?.id || ''}:${activeTool || ''}:${itemPart}`
          const dirScrollKey = `dir:${work?.id || ''}:${activeTool || ''}`
          const suppressDetailScrollRef = useRef(true)
          const suppressDirScrollRef = useRef(true)
          const lastDetailKeyRef = useRef('')
          const lastDirKeyRef = useRef('')
          if (lastDetailKeyRef.current !== scrollKey) { lastDetailKeyRef.current = scrollKey; suppressDetailScrollRef.current = true }
          if (lastDirKeyRef.current !== dirScrollKey) { lastDirKeyRef.current = dirScrollKey; suppressDirScrollRef.current = true }
          const dataReady = (activeTool === 'memory' || activeTool === 'foreshadow') ? !memoryLoading
            : activeTool === 'notes' ? !notesLoading : !bpLoading
          useEffect(() => {
            if (!detailOpen) { suppressDetailScrollRef.current = true; return undefined }
            suppressDetailScrollRef.current = true
            const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : fn => setTimeout(fn, 0)
            const id = raf(() => {
              const el = detailScrollRef.current
              if (!el) { suppressDetailScrollRef.current = false; return }
              el.scrollTop = Number(scrollMemoryRef.current[`detail:${scrollKey}`]) || 0
              setTimeout(() => { suppressDetailScrollRef.current = false }, 60)
            })
            return () => { if (typeof cancelAnimationFrame === 'function' && typeof requestAnimationFrame === 'function') cancelAnimationFrame(id); else clearTimeout(id) }
          }, [detailOpen, scrollKey, dataReady])
          useEffect(() => {
            if (!detailOpen || !dirOpen || !dirAvailable) { suppressDirScrollRef.current = true; return undefined }
            suppressDirScrollRef.current = true
            const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : fn => setTimeout(fn, 0)
            const id = raf(() => {
              const el = dirScrollRef.current
              if (!el) { suppressDirScrollRef.current = false; return }
              el.scrollTop = Number(scrollMemoryRef.current[dirScrollKey]) || 0
              setTimeout(() => { suppressDirScrollRef.current = false }, 60)
            })
            return () => { if (typeof cancelAnimationFrame === 'function' && typeof requestAnimationFrame === 'function') cancelAnimationFrame(id); else clearTimeout(id) }
          }, [detailOpen, dirOpen, dirAvailable, dirScrollKey])

          const rememberScroll = key => event => {
            if (key.startsWith('detail:') ? suppressDetailScrollRef.current : suppressDirScrollRef.current) return
            const top = event.currentTarget.scrollTop
            scrollMemoryRef.current[key] = top
            onDockScroll?.(key, top)
          }

          const showDirSearch = ['characters', 'world', 'outline', 'foreshadow', 'notes'].includes(activeTool)
          const renderDirectory = () => h(React.Fragment, null,
            showDirSearch ? h('input', {
              className: 'nw-input nw-dock-search', value: dirQuery, placeholder: '筛选目录…', 'aria-label': '筛选资料目录',
              onChange: event => setDirQuery(event.target.value),
              onKeyDown: event => { if (event.key === 'Escape') { event.preventDefault(); setDirQuery('') } },
            }) : null,
            dirGroups.map(group => h('div', { key: group.label, className: 'nw-dock-dir-group-wrap' },
            h('div', { className: 'nw-dock-dir-group' }, group.label),
            group.items.length
              ? group.items.map(item => h('button', {
                key: item.key, type: 'button', className: `nw-dock-dir-item ${item.active ? 'is-active' : ''}`,
                'aria-current': item.active ? 'true' : undefined, onClick: item.onClick,
              }, h('span', { className: 'nw-dock-dir-label' }, item.label), item.meta ? h('span', { className: 'nw-dock-dir-meta' }, item.meta) : null))
              : h('div', { className: 'nw-muted nw-small', style: { padding: '4px 7px' } }, '暂无条目'))))

          let detailTitle = '资料'
          if (activeTool === 'goal') detailTitle = '本章目标'
          else if (activeTool === 'concept') detailTitle = { core: '构思 · 故事内核', positioning: '构思 · 定位与方向', proposals: '构思 · 待确认提议', discussions: '构思 · 讨论记录' }[conceptSection] || '构思'
          else if (activeTool === 'outline') detailTitle = outlineTab === 'overview' ? '总纲' : outlineTab === 'volumes' ? '卷纲' : `章纲 · ${outlineChapter?.title || '未选择章节'}`
          else if (activeTool === 'characters') detailTitle = selectedCharacter?.name ? `人物 · ${selectedCharacter.name}` : '人物'
          else if (activeTool === 'world') detailTitle = isNewCustom ? '设定 · 新自定义分类' : selectedCustom ? `设定 · ${selectedCustom.title}` : `设定 · ${worldField[1]}`
          else if (activeTool === 'memory') detailTitle = selectedMemoryChapter?.title ? `前情 · ${selectedMemoryChapter.title}` : '前情'
          else if (activeTool === 'foreshadow') detailTitle = '伏笔'
          else if (activeTool === 'notes') detailTitle = '灵感便笺'
          else if (activeTool === 'review') detailTitle = '校对/审稿'

          const fullPageButtons = (planKey, planLabel) => h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => openFull(planKey) }, planLabel))

          const discussionSourceObject = () => ({ type: 'discussion', label: String(discussionSourceLabel || '').trim() || '手动带回 DSH 讨论（粘贴）' })
          const parseDiscussion = async () => {
            if (discussionBusy) return
            const text = discussionReturnText
            if (!String(text || '').trim()) {
              setRailMsg({ kind: 'error', text: '请先粘贴 DSH 讨论回复；原文会保留，不会被解析或回填清空。' })
              return
            }
            setDiscussionBusy(true); setRailMsg(null)
            try {
              const source = discussionSourceObject()
              const result = await call('parseDiscussionReturn', { workId: work.id, text, source })
              const options = normalizeDiscussionOptions(result)
              setDiscussionParse({ replyText: text, source })
              setDiscussionOptions(options)
              setDiscussionChoiceId('')
              setDiscussionConclusion('')
              setRailMsg(options.length
                ? { kind: 'info', text: `已解析出 ${options.length} 个方向，请选择一个再整理结论；粘贴原文已保留，尚未写入任何资料。` }
                : { kind: 'info', text: '这次回复没有解析出可选方向；粘贴原文已保留，可修改后重试。' })
            } catch (error) {
              setRailMsg({ kind: 'error', text: errorGuide('解析 DSH 讨论回复', error, '粘贴原文仍保留，没有写入便笺、提议或正式资料', '可检查回复内容后重试') })
            } finally { setDiscussionBusy(false) }
          }
          const selectDiscussionOption = option => {
            setDiscussionChoiceId(option.id)
            setDiscussionConclusion(option.conclusion || option.label || '')
          }
          const addDiscussionExcerptReference = () => {
            if (!String(discussionConclusion || '').trim()) {
              setRailMsg({ kind: 'error', text: '请先选择候选方向并确认“选中结论”，再加入本次参考。' })
              return
            }
            const selected = discussionOptions.find(option => String(option.id) === String(discussionChoiceId))
            const ref = normalizeTaskReference({
              kind: 'excerpt',
              title: String(discussionTitle || '').trim() || selected?.label || 'DSH 讨论结论',
              text: String(discussionConclusion || '').trim(),
              source: discussionSourceObject(),
              role: 'reference',
            }, { workId: work.id, id: `local-discussion-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}` })
            const added = onAddTaskReference?.(ref)
            if (added?.added) setRailMsg({ kind: 'success', text: '已把选中结论加入本次参考（仅本次任务，不写便笺、提议或正式资料；任务成功启动后清空）。' })
            else if (added?.reason === 'duplicate') setRailMsg({ kind: 'info', text: '这条结论已在本次参考中，没有重复添加。' })
            else setRailMsg({ kind: 'error', text: '当前没有打开作品，无法加入本次参考。' })
          }
          const applyDiscussion = async () => {
            if (discussionBusy) return
            const selected = discussionOptions.find(option => String(option.id) === String(discussionChoiceId))
            if (!selected) { setRailMsg({ kind: 'error', text: '请先选择一条候选方向（只能选一个），再回填选中结论。' }); return }
            const conclusion = String(discussionConclusion || '').trim()
            if (!conclusion) { setRailMsg({ kind: 'error', text: '“选中结论”不能为空，请先编辑确认。' }); return }
            const destination = discussionDestination
            const chapterIds = (chapters || []).map(ch => ch.id)
            const requestedOutlineChapter = discussionOutlineChapterId || selectedChapter?.id || ''
            const outlineChapterId = chapterIds.includes(requestedOutlineChapter) ? requestedOutlineChapter : (chapterIds[0] || '')
            if (destination === 'chapter-outline' && !outlineChapterId) {
              setRailMsg({ kind: 'error', text: '当前作品还没有章节，无法生成章纲草案；原文与结论草稿仍保留。' })
              return
            }
            const characterNames = characters.map(item => String(item?.name || '').trim()).filter(Boolean)
            const requestedCharacter = String(discussionCharacter || '')
            const characterName = characterNames.includes(requestedCharacter) ? requestedCharacter : (characterNames[0] || '')
            const characterField = discussionField || 'role'
            if (destination === 'character-change' && (!characterNames.length || !characterName)) {
              setRailMsg({ kind: 'error', text: '还没有正式人物，请先在完整规划页创建人物，再生成人物变更提议；原文与结论草稿仍保留。' })
              return
            }
            setDiscussionBusy(true); setRailMsg(null)
            try {
              const source = discussionSourceObject()
              const payload = {
                workId: work.id, replyText: discussionReturnText, selectedOptionId: selected.id,
                conclusion, destination, source,
              }
              const title = String(discussionTitle || '').trim()
              if (title) payload.title = title
              if (destination === 'note') {
                payload.materialType = discussionMaterialType
                payload.tags = parseNoteTags(discussionTagsText)
              } else if (destination === 'chapter-outline') payload.chapterId = outlineChapterId
              else if (destination === 'character-change') {
                payload.characterName = characterName
                payload.field = characterField
              }
              const result = await call('applyDiscussionReturn', payload)
              if (destination === 'requirement') {
                const rawRequirement = result?.requirement
                if (!rawRequirement) {
                  setRailMsg({ kind: 'error', text: '后台没有返回可加入本次要求的 requirement；本次任务引用未改动，请检查后重试。' })
                } else {
                  const ref = normalizeTaskReference(rawRequirement, {
                    workId: work.id, sourceLabel: source.label,
                    id: rawRequirement?.id ? undefined : `local-requirement-${Date.now().toString(36)}`,
                  })
                  if (!ref) {
                    setRailMsg({ kind: 'error', text: '后台返回的 requirement 无法识别为任务引用；本次任务引用未改动。' })
                  } else {
                    ref.role = 'requirement'
                    const added = onAddTaskReference?.(ref)
                    if (added?.added) setRailMsg({ kind: 'success', text: '已加入本次要求（仅本次任务引用，不写正式设定）；任务成功启动后会清空。' })
                    else if (added?.reason === 'duplicate') setRailMsg({ kind: 'info', text: '返回的 requirement 已在本次要求中，没有重复添加；未写入正式设定。' })
                    else setRailMsg({ kind: 'error', text: '当前没有打开作品，无法加入本次要求；没有写入正式设定。' })
                  }
                }
              } else if (destination === 'note') {
                setNotesRev(value => value + 1)
                onNotesChanged?.()
                setRailMsg({ kind: 'success', text: '已存为独立灵感便笺；不会写入正式设定，也不会自动加入本次引用。' })
              } else if (destination === 'chapter-outline') {
                await reloadBlueprint()
                setRailMsg({ kind: 'success', text: '已生成待确认章纲草案，正式章纲未改动；请到“待确认提议”检查，不会自动采用。' })
              } else if (destination === 'character-change') {
                await reloadBlueprint()
                setRailMsg({ kind: 'success', text: '已生成待确认人物变更提议，正式人物未改动；请到“待确认提议”检查，不会自动采用。' })
              }
            } catch (error) {
              setRailMsg({ kind: 'error', text: errorGuide('回填讨论结论', error, '粘贴原文、选中结论草稿和正式资料都保留，没有自动采用任何改动', '请检查内容或稍后重试') })
            } finally { setDiscussionBusy(false) }
          }

          const renderDetailBody = () => {
            if (activeTool === 'goal') {
              if (!selectedChapter) return h('div', { className: 'nw-muted' }, '这部作品还没有章节。')
              const sceneKey = `${work?.id || ''}:${selectedChapter.id}`
              const sceneKeyReady = sceneHintLoadedKeyRef.current === sceneKey
              const brief = sceneKeyReady && sceneBrief && typeof sceneBrief === 'object' ? sceneBrief : null
              const sceneDraftView = sceneKeyReady ? sceneHintDraft : emptySceneHintFields()
              const sceneBusyOrLoading = sceneHintLoading || !sceneKeyReady
              const derivedInfo = brief?.derived && typeof brief.derived === 'object' ? brief.derived : null
              const inferredFields = Array.isArray(derivedInfo?.inferredFields) ? derivedInfo.inferredFields.filter(key => SCENE_HINT_FIELDS.includes(key)) : []
              const authorIntent = plainTextOf(brief?.authorIntent)
              const characterGoals = (Array.isArray(brief?.characterGoals) ? brief.characterGoals : []).filter(item => item && typeof item === 'object')
              const gaps = (Array.isArray(brief?.gaps) ? brief.gaps : []).filter(item => item && typeof item === 'object')
              const cues = (Array.isArray(brief?.cues) ? brief.cues : []).filter(item => item && typeof item === 'object' && plainTextOf(item.text))
              const lines = (Array.isArray(brief?.lines) ? brief.lines : []).map(plainTextOf).filter(Boolean)
                const savedHintFilled = Array.isArray(derivedInfo?.hintFilled)
                  ? derivedInfo.hintFilled.filter(key => SCENE_HINT_FIELDS.includes(key))
                  : []
                const hasSavedSceneHint = savedHintFilled.length > 0
              const characterGoalNodes = characterGoals.map((goal, index) => {
                const name = plainTextOf(goal.name)
                const parts = [
                  ['当时想做', plainTextOf(goal.wants)],
                  ['为什么', plainTextOf(goal.why)],
                  ['当时以为 / 以为能得到', plainTextOf(goal.believes)],
                  ['代价', plainTextOf(goal.cost)],
                  ['依据', plainTextOf(goal.basis)],
                  ['出处', plainTextOf(goal.source)],
                ].filter(([, value]) => value)
                if (!name && parts.length === 0) return null
                return h('div', { key: `${name || 'goal'}-${index}`, className: 'nw-note', style: { padding: '3px 8px' } },
                  name ? h('div', { style: { fontWeight: 600, wordBreak: 'break-word' } }, name) : null,
                  parts.map(([label, value]) => h('div', { key: label, className: 'nw-small', style: { display: 'flex', gap: 6, alignItems: 'flex-start' } },
                    h('span', { className: 'nw-muted', style: { flex: '0 0 auto' } }, `${label}：`),
                    h('span', { style: { minWidth: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, value))))
              }).filter(Boolean)
              const goalCard = h('div', { className: 'nw-card' },
                h('div', { className: 'nw-dock-sub' }, selectedChapter.title),
                field('本章目标', h('textarea', {
                  ref: goalRef, className: 'nw-textarea', rows: 5, value: goalDraft, disabled: busy,
                  onChange: event => setGoalDraft(event.target.value), placeholder: '写下本章要完成的事（作者确认后保存）',
                })),
                h('div', { className: 'nw-muted nw-small' }, '只保存作者确认的章节目标，不改正式章纲。'),
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || goalDraft === (selectedChapter.goal || ''), onClick: saveGoal }, '保存目标'),
                  h('button', { type: 'button', className: 'nw-btn', disabled: busy || goalDraft === (selectedChapter.goal || ''), onClick: () => setGoalDraft(selectedChapter.goal || '') }, '取消修改'),
                  h('button', { type: 'button', className: 'nw-btn', onClick: () => onSelectTool('outline') }, '查看正式章纲')))
              const sceneCard = h('div', { className: 'nw-card' },
                h('div', { className: 'nw-section-title' }, '本章行动、阻力、后果'),
                h('div', { className: 'nw-muted nw-small' }, '三栏都可留空，也可按既有章纲直接写；只作参考，不改章纲、正文或审批。'),
                sceneBusyOrLoading ? h('div', { className: 'nw-muted nw-small', role: 'status' }, '正在读取本章情境提示（只读预览，不调用模型）…') : null,
                sceneKeyReady && sceneHintError ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' },
                  h('div', { className: 'nw-row' },
                    h('span', { style: { flex: '1 1 120px', whiteSpace: 'pre-wrap' } }, sceneHintError),
                    !sceneHintLoading ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: sceneHintSaving, onClick: () => setSceneHintReloadTick(tick => tick + 1) }, '重试读取') : null)) : null,
                inferredFields.length ? h('div', { className: 'nw-muted nw-small' },
                  `未填栏位显示建议（${inferredFields.map(key => ({ action: '行动', resistance: '阻力', consequence: '后果' }[key])).join('、')}），可改写或留空；不是正式设定。`) : null,
                field('本章行动（人物想做什么）', h('textarea', {
                  className: 'nw-textarea', rows: 2, value: sceneDraftView.action, disabled: sceneHintSaving || sceneBusyOrLoading || !sceneHintLoadOk,
                  onChange: event => updateSceneHintField('action', event.target.value),
                  placeholder: '可留空。写清谁想做什么，不必写完整情节。',
                })),
                field('阻力（什么促使或拦住他）', h('textarea', {
                  className: 'nw-textarea', rows: 2, value: sceneDraftView.resistance, disabled: sceneHintSaving || sceneBusyOrLoading || !sceneHintLoadOk,
                  onChange: event => updateSceneHintField('resistance', event.target.value),
                  placeholder: '可留空。例如：对手的怀疑、自己的顾虑、时间限制。',
                })),
                field('后果（要付出或牵连什么）', h('textarea', {
                  className: 'nw-textarea', rows: 2, value: sceneDraftView.consequence, disabled: sceneHintSaving || sceneBusyOrLoading || !sceneHintLoadOk,
                  onChange: event => updateSceneHintField('consequence', event.target.value),
                  placeholder: '可留空。例如：暴露秘密、失去信任、错过时机。',
                })),
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: sceneHintSaving || sceneBusyOrLoading || !sceneHintLoadOk || !sceneHintDirty, onClick: saveSceneHint }, sceneHintSaving ? '保存中…' : '保存情境提示'),
                  sceneKeyReady && sceneHintDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : null,
                  !sceneHintDirty && !sceneBusyOrLoading ? h('span', { className: 'nw-muted nw-small' }, hasSavedSceneHint ? '已载入已保存的情境提示' : (inferredFields.length ? '当前显示章纲与人物证据建议；全部可留空' : '留空即可，不强制填写')) : null),
                sceneHintMsg ? h('div', { className: `nw-alert ${sceneHintMsg.kind === 'error' ? 'nw-alert-error' : 'nw-alert-success'}`, role: sceneHintMsg.kind === 'error' ? 'alert' : 'status' }, sceneHintMsg.text) : null,
                !sceneBusyOrLoading && !brief && !sceneHintError ? h('div', { className: 'nw-muted nw-small' }, '暂未生成情境提示；可直接填写上方三栏后保存。') : null,
                authorIntent || characterGoalNodes.length ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '5px 8px' } },
                  h('div', { className: 'nw-section-title' }, '作者希望 vs 人物当时'),
                  h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 6 } },
                    authorIntent ? h('div', { className: 'nw-note', style: { padding: '3px 8px' } },
                      h('div', { className: 'nw-muted nw-small' }, '作者希望发生什么'),
                      h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.7 } }, authorIntent)) : null,
                    characterGoalNodes.length ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '3px 8px' } },
                      h('div', { className: 'nw-muted nw-small' }, '人物当时想做什么'),
                      h('div', { className: 'nw-muted nw-small' }, '只列出有依据的关键行动；空白表示当前资料尚未说明。'),
                      characterGoalNodes) : null)) : null,
                gaps.length ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '5px 8px' } },
                  h('div', { className: 'nw-section-title' }, '动机缺口（仅提示，不是设定）'),
                  h('div', { className: 'nw-muted nw-small' }, '可选解释，未确认；不会自动写入设定。'),
                  gaps.map((gap, index) => {
                    const optional = plainTextOf(gap.optionalExplanation)
                    const optionalText = optional && !/可选解释|未确认|不是设定/.test(optional) ? `可选解释（未确认，不是设定）：${optional}` : optional
                    return h('div', { key: `gap-${index}`, className: 'nw-note', style: { padding: '3px 8px' } },
                      h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, [plainTextOf(gap.who), plainTextOf(gap.need), plainTextOf(gap.reason)].filter(Boolean).join(' · ') || '有缺口待写前确认'),
                      optionalText
                        ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, optionalText)
                        : h('div', { className: 'nw-muted nw-small' }, '暂无符合现有资料的可选解释；保持缺口，不补写为设定。'))
                  })) : null,
                cues.length ? h('div', { className: 'nw-note nw-stack-sm', style: { padding: '5px 8px' } },
                  h('div', { className: 'nw-section-title' }, '写前线索'),
                  cues.map((cue, index) => h('div', { key: `cue-${index}`, className: 'nw-row nw-small', style: { alignItems: 'flex-start' } },
                    plainTextOf(cue.kind) ? h('span', { className: 'nw-tag' }, plainTextOf(cue.kind)) : null,
                    h('span', { style: { minWidth: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, plainTextOf(cue.text))))) : null,
                lines.length ? h('details', { className: 'nw-details' },
                  h('summary', null, `场景提示句参考（${lines.length} 条，可选）`),
                  lines.map((line, index) => h('div', { key: `line-${index}`, className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `· ${line}`))) : null)
              return h(React.Fragment, null, goalCard, sceneCard)
            }
            if (activeTool === 'concept') {
              if (bpLoading) return h('div', { className: 'nw-muted' }, '正在读取作品构思…')
              if (bpError) return h('div', { className: 'nw-alert nw-alert-error' }, `构思读取失败：${bpError}`)
              const summary = positioning.logline || outline.logline || outline.mainline || work.synopsis || work.storyRequirements || '还没有正式方向记录。'
              if (conceptSection === 'positioning') return h(React.Fragment, null,
                h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, '定位与方向'),
                    conceptEdit ? null : h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy), onClick: () => setConceptEdit({ ...positioningBase }) }, '编辑')),
                  conceptEdit ? h('div', { className: 'nw-dock-form' },
                    BP_POSITIONING_FIELDS.map(([key, label]) => field(label,
                      h('textarea', { className: 'nw-textarea', rows: ['themes', 'readerExperience', 'protagonistPursuit', 'coreConflict', 'endingTendency', 'logline', 'notes'].includes(key) ? 3 : 2, disabled: Boolean(busy || railBusy), value: conceptEdit[key] || '', onChange: event => setConceptEdit(prev => ({ ...prev, [key]: event.target.value })) }))),
                    h('div', { className: 'nw-dock-form-actions' },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy || !conceptDirty), onClick: async () => { if (await saveBp({ positioning: conceptEdit }, '定位与方向已保存为正式资料')) setConceptEdit(null) } }, railBusy ? '保存中…' : '保存正式资料'),
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => setConceptEdit(null) }, '取消'),
                      conceptDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : null))
                  : h(React.Fragment, null, bpValueRows(BP_POSITIONING_FIELDS, positioning),
                    h('div', { className: 'nw-muted nw-small' }, '作者确认的正式定位与方向。'))),
                fullPageButtons('plan', '打开完整规划页'))
              if (conceptSection === 'proposals') return h(React.Fragment, null,
                pending.length ? pending.map((item, index) => h('div', { key: item.id || index, className: 'nw-card' },
                  h('div', { className: 'nw-row-between' }, h('div', { className: 'nw-section-title' }, item.title || item.kind || '待确认提议'), h('span', { className: 'nw-tag nw-tag-accent' }, '待确认')),
                  item.summary ? h('div', { className: 'nw-info-text' }, item.summary) : null,
                  item.rationale ? h('div', { className: 'nw-dock-text' }, `理由：${item.rationale}`) : null,
                  item.consequences ? h('div', { className: 'nw-muted nw-small' }, `影响：${item.consequences}`) : null))
                  : h('div', { className: 'nw-card nw-empty' }, h('div', { className: 'nw-muted' }, '没有待确认的提议。')),
                h('div', { className: 'nw-muted nw-small' }, '可在完整规划页里接受、拒绝或编辑。'),
                fullPageButtons('plan', '打开完整规划页'))
              if (conceptSection === 'discussions') {
                const selectedDiscussion = discussionOptions.find(option => String(option.id) === String(discussionChoiceId)) || null
                const chapterOptions = chapters || []
                const characterNames = characters.map(item => String(item?.name || '').trim()).filter(Boolean)
                const chapterIdOptions = chapterOptions.map(ch => ch.id)
                const requestedOutlineChapter = discussionOutlineChapterId || selectedChapter?.id || ''
                const chosenOutlineChapter = chapterIdOptions.includes(requestedOutlineChapter) ? requestedOutlineChapter : (chapterIdOptions[0] || '')
                const chosenCharacterName = characterNames.includes(String(discussionCharacter || '')) ? discussionCharacter : (characterNames[0] || '')
                const chosenCharacterField = discussionField || 'role'
                const characterFieldOptions = BP_CHARACTER_FIELDS.filter(([key]) => key !== 'name')
                const canUseDiscussion = !discussionBusy && !railBusy
                return h(React.Fragment, null,
                  discussions.length ? discussions.map(item => h('div', { key: item.id, className: 'nw-card' },
                    h('div', { className: 'nw-muted nw-small' }, fmtTime(item.createdAt)),
                    h('div', { className: 'nw-info-text' }, item.authorMessage || item.assistantSummary || '已记录讨论')))
                    : h('div', { className: 'nw-card nw-empty' }, h('div', { className: 'nw-muted' }, '还没有讨论记录。')),
                  h('div', { className: 'nw-muted nw-small' }, '可在 DSH 原生对话中讨论，摘要会记录在作品规划里。'),
                  h('div', { className: 'nw-card' },
                    h('div', { className: 'nw-section-title' }, '带回 DSH 讨论'),
                    h('div', { className: 'nw-muted nw-small' }, '在 DSH 原生对话中讨论并复制回复，粘贴到下方；不会自动发送，也可直接从剪贴板手动粘贴。'),
                    field('讨论回复原文（可粘贴/编辑，解析后仍保留）', h('textarea', {
                      className: 'nw-textarea', rows: 5, disabled: canUseDiscussion, value: discussionReturnText,
                      placeholder: '把 DSH 对话里讨论出的方向粘贴到这里；可手动编辑，原文不会因解析或回填被清空…',
                      onChange: event => setDiscussionReturnText(event.target.value),
                    })),
                    field('来源说明（只记出处）', h('input', {
                      className: 'nw-input', disabled: canUseDiscussion, value: discussionSourceLabel,
                      placeholder: '例如：手动带回 DSH 讨论（粘贴）',
                      onChange: event => setDiscussionSourceLabel(event.target.value),
                    })),
                    h('div', { className: 'nw-row' },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: canUseDiscussion, onClick: parseDiscussion }, discussionBusy ? '处理中…' : '解析候选方向')),
                    discussionOptions.length ? h('div', { className: 'nw-list', style: { marginTop: 6 } },
                      h('div', { className: 'nw-section-title' }, `候选方向（单选，共 ${discussionOptions.length} 个；初始不选）`),
                      discussionOptions.map((option, index) => h('label', {
                        key: `disc-opt-${String(option.id)}-${index}`, className: 'nw-note nw-small',
                        style: { padding: '5px 8px', cursor: 'pointer', display: 'block' },
                      },
                      h('div', { className: 'nw-row', style: { alignItems: 'flex-start' } },
                        h('input', {
                          type: 'radio', name: 'nw-discussion-return-option',
                          checked: String(discussionChoiceId) === String(option.id), disabled: canUseDiscussion,
                          onChange: () => selectDiscussionOption(option),
                        }),
                        h('div', { style: { minWidth: 0 } },
                          h('div', { style: { fontWeight: 600, wordBreak: 'break-word' } }, option.label),
                          option.conclusion ? h('div', { className: 'nw-muted nw-small', style: { marginTop: 2, whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, option.conclusion) : null,
                          option.impact ? h('div', { className: 'nw-muted', style: { marginTop: 2, whiteSpace: 'pre-wrap' } }, `影响 / 取舍：${option.impact}`) : null))))) : null,
                    selectedDiscussion ? h(React.Fragment, null,
                      field('选中结论（可编辑）', h('textarea', {
                        className: 'nw-textarea', rows: 4, disabled: canUseDiscussion, value: discussionConclusion,
                        placeholder: '选中候选后可在这里修改，回填只用这里的选中结论',
                        onChange: event => setDiscussionConclusion(event.target.value),
                      })),
                      h('div', { className: 'nw-row' },
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: canUseDiscussion || !String(discussionConclusion || '').trim(), onClick: addDiscussionExcerptReference }, '只把选中结论加入本次参考'),
                        h('span', { className: 'nw-muted nw-small' }, '本地引用，不发写请求；任务启动后清空。')),
                      h('div', { className: 'nw-section-title', style: { marginTop: 6 } }, '回填去向（作者选择后才写入）'),
                      field('去向', h('select', {
                        className: 'nw-select', disabled: canUseDiscussion, value: discussionDestination,
                        onChange: event => setDiscussionDestination(event.target.value),
                      },
                      h('option', { value: 'note' }, '存为灵感便笺'),
                      h('option', { value: 'requirement' }, '加入本次要求'),
                      h('option', { value: 'chapter-outline' }, '生成待确认章纲草案'),
                      h('option', { value: 'character-change' }, '生成待确认人物变更提议'))),
                      field('标题（可空；便笺 / 草案 / 本次参考用）', h('input', {
                        className: 'nw-input', disabled: canUseDiscussion, value: discussionTitle,
                        placeholder: '可空，例如：雨夜退信的处理方向',
                        onChange: event => setDiscussionTitle(event.target.value),
                      })),
                      discussionDestination === 'note' ? h(React.Fragment, null,
                        field('资料类型', h('select', {
                          className: 'nw-select', disabled: canUseDiscussion, value: discussionMaterialType,
                          onChange: event => setDiscussionMaterialType(event.target.value),
                        }, NOTE_MATERIAL_TYPES.map(item => h('option', { key: item.value, value: item.value }, item.label)))),
                        field('标签（逗号分隔，可空）', h('input', {
                          className: 'nw-input', disabled: canUseDiscussion, value: discussionTagsText,
                          placeholder: '例如：讨论结论，人物，后续',
                          onChange: event => setDiscussionTagsText(event.target.value),
                        }))) : null,
                      discussionDestination === 'chapter-outline' ? field('目标章节', chapterOptions.length
                        ? h('select', {
                          className: 'nw-select', disabled: canUseDiscussion, value: chosenOutlineChapter,
                          onChange: event => setDiscussionOutlineChapterId(event.target.value),
                        }, chapterOptions.map(ch => h('option', { key: ch.id, value: ch.id }, railChapterLabel(ch.id))))
                        : h('div', { className: 'nw-muted nw-small' }, '当前作品还没有章节，请先新建章节。')) : null,
                      discussionDestination === 'character-change' ? (characterNames.length
                        ? h(React.Fragment, null,
                          field('现有角色', h('select', {
                            className: 'nw-select', disabled: canUseDiscussion, value: chosenCharacterName,
                            onChange: event => setDiscussionCharacter(event.target.value),
                          }, characterNames.map(name => h('option', { key: name, value: name }, name)))),
                          field('变更字段', h('select', {
                            className: 'nw-select', disabled: canUseDiscussion, value: chosenCharacterField,
                            onChange: event => setDiscussionField(event.target.value),
                          }, characterFieldOptions.map(([key, label]) => h('option', { key, value: key }, label)))))
                        : h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, '还没有正式人物：请先在完整规划页创建人物，再回来生成人物变更提议，当前不会伪装成功。')) : null,
                      h('div', { className: 'nw-row', style: { marginTop: 6 } },
                        h('button', {
                          type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary',
                          disabled: canUseDiscussion || !String(discussionConclusion || '').trim()
                            || (discussionDestination === 'chapter-outline' && !chapterOptions.length)
                            || (discussionDestination === 'character-change' && !characterNames.length),
                          onClick: applyDiscussion,
                        }, discussionBusy ? '处理中…' : '回填选中结论'),
                        h('span', { className: 'nw-muted nw-small' }, discussionDestination === 'requirement'
                          ? '只加入本次要求临时引用，不写正式设定。'
                          : discussionDestination === 'note'
                            ? '保存为独立便笺，不加入本次引用、不写正式设定。'
                            : '只生成待确认草案 / 提议，需你另行采用，不会自动 accept。'))) : null,
                    discussionParse ? h('div', { className: 'nw-muted nw-small' }, '同一段粘贴原文和结论草稿会保留；可改选另一去向或再次加入本次参考。') : null),
                  fullPageButtons('plan', '打开完整规划页'))
              }
              return h(React.Fragment, null,
                h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-section-title' }, '故事内核'),
                  h('div', { className: 'nw-dock-lead' }, summary),
                  work.storyRequirements ? h('details', { className: 'nw-details' },
                    h('summary', null, '故事要求 / 灵感'),
                    h('div', { className: 'nw-info-text', style: { marginTop: 4 } }, work.storyRequirements)) : null),
                pending.length ? h('div', { className: 'nw-alert nw-alert-info' }, `有 ${pending.length} 条待确认提议，不会自动改动正式资料。`) : null,
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => setConceptSection('positioning') }, '查看 / 编辑定位与方向'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => setConceptSection('proposals') }, '看待确认提议'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => openFull('plan') }, '打开完整规划页')))
            }
            if (activeTool === 'outline') {
              if (bpLoading) return h('div', { className: 'nw-muted' }, '正在读取大纲与章纲…')
              if (bpError) return h('div', { className: 'nw-alert nw-alert-error' }, `大纲读取失败：${bpError}`)
              const chooseOutlineChapter = id => {
                if (outlineTab === 'chapter' && outlineChapterId === id) return
                if (!guardDirty(outlineDirty, () => setOutlineEdit(null), '章纲有未保存的修改，切换将放弃。继续吗？')) return
                navigateRail(() => { setOutlineTab('chapter'); setOutlineChapterId(id) })
              }
              const startOutlineEdit = () => {
                if (outlineEdit && outlineEdit.chapterId !== outlineChapter.id && outlineDirty && !confirmDiscard('另一章还有未保存的章纲修改，开始编辑本章将放弃。继续吗？')) return
                setOutlineEdit({ chapterId: outlineChapter.id, fields: { ...outlineBase } })
              }
              if (outlineTab === 'overview') return h(React.Fragment, null,
                h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, '正式总纲'),
                    overviewEdit ? null : h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy), onClick: () => setOverviewEdit({ ...overviewBase }) }, '编辑')),
                  overviewEdit ? h('div', { className: 'nw-dock-form' },
                    BP_OUTLINE_FIELDS.map(([key, label]) => field(label,
                      h('textarea', { className: 'nw-textarea', rows: key === 'mainline' ? 4 : 2, disabled: Boolean(busy || railBusy), value: overviewEdit[key] || '', onChange: event => setOverviewEdit(prev => ({ ...prev, [key]: event.target.value })) }))),
                    h('div', { className: 'nw-row' },
                      h('div', { style: { flex: '1 1 110px' } }, field('计划总章数', h('input', { className: 'nw-input', type: 'number', min: 0, disabled: Boolean(busy || railBusy), value: overviewEdit.plannedChapters, onChange: event => setOverviewEdit(prev => ({ ...prev, plannedChapters: event.target.value })) }))),
                      h('div', { style: { flex: '1 1 110px' } }, field('预计剩余章数', h('input', { className: 'nw-input', type: 'number', min: 0, disabled: Boolean(busy || railBusy), value: overviewEdit.remainingChapters, onChange: event => setOverviewEdit(prev => ({ ...prev, remainingChapters: event.target.value })) })))),
                    h('div', { className: 'nw-dock-form-actions' },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy || !overviewDirty), onClick: async () => {
                        const changes = {
                          ...pickFields(BP_OUTLINE_FIELDS, overviewEdit),
                          plannedChapters: overviewEdit.plannedChapters === '' ? 0 : Number(overviewEdit.plannedChapters),
                          remainingChapters: overviewEdit.remainingChapters === '' ? 0 : Number(overviewEdit.remainingChapters),
                        }
                        if (await saveBp({ outline: changes }, '总纲已保存为正式资料')) setOverviewEdit(null)
                      } }, railBusy ? '保存中…' : '保存正式资料'),
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => setOverviewEdit(null) }, '取消'),
                      overviewDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : null))
                  : h(React.Fragment, null, bpValueRows(BP_OUTLINE_FIELDS, formal.outline),
                    h('dl', { className: 'nw-kv' },
                      h('dt', null, '计划总章数'), h('dd', null, formal.outline?.plannedChapters ? `${formal.outline.plannedChapters} 章` : '尚未确定'),
                      h('dt', null, '预计剩余章数'), h('dd', null, formal.outline?.remainingChapters ? `${formal.outline.remainingChapters} 章` : '尚未确定')),
                    h('div', { className: 'nw-muted nw-small' }, '只修改总纲，不覆盖人物、设定或分卷。'))),
                h('div', { className: 'nw-muted nw-small' }, '默认定位当前章；这里的总纲为作者确认的正式资料。'),
                fullPageButtons('plan', '打开完整规划页'))
              if (outlineTab === 'volumes') {
                const pickVolumeFields = fields => ({
                  ...pickFields(BP_VOLUME_FIELDS, fields),
                  startChapter: Number(fields.startChapter) || 0, endChapter: Number(fields.endChapter) || 0,
                })
                const saveVolumeDraft = async () => {
                  if (!volumeEdit) return
                  setRailBusy(true); setRailMsg(null)
                  try {
                    const latest = await call('getBlueprint', { workId: work.id })
                    const current = BP_CLONE(latest.blueprint?.volumes || formal.volumes || [])
                    const fields = pickVolumeFields(volumeEdit.fields)
                    let next
                    if (volumeEdit.isNew) {
                      const order = current.reduce((max, item) => Math.max(max, Number(item.order) || 0), 0) + 1
                      next = [...current, { ...fields, order }]
                    } else {
                      if (!current.some(item => item.id === volumeEdit.id)) throw new Error('要修改的卷纲已不存在，请刷新后重试。')
                      next = current.map(item => (item.id === volumeEdit.id ? { ...item, ...fields } : item))
                    }
                    const result = await call('saveBlueprint', { workId: work.id, changes: { volumes: next } })
                    await reloadBlueprint()
                    const savedList = result?.blueprint?.volumes || []
                    const previousIds = new Set(current.map(item => item.id))
                    const saved = volumeEdit.isNew ? savedList.find(item => !previousIds.has(item.id)) : savedList.find(item => item.id === volumeEdit.id)
                    if (saved?.id) setVolumeId(saved.id)
                    setVolumeEdit(null)
                    setRailMsg({ kind: 'success', text: volumeEdit.isNew ? '新卷纲已保存为正式资料。' : '卷纲已保存为正式资料；只替换这一卷，其他卷与其他资料不变。' })
                  } catch (error) { setRailMsg({ kind: 'error', text: errorGuide('保存卷纲', error, '已有资料与正文没有改动', '请检查后重试') }) } finally { setRailBusy(false) }
                }
                return h(React.Fragment, null,
                  h('div', { className: 'nw-card' },
                    h('div', { className: 'nw-row-between' },
                      h('div', { className: 'nw-section-title' }, `正式卷纲（${volumes.length}）`),
                      !volumeEdit ? h('div', { className: 'nw-row' },
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => {
                          if (!guardDirty(volumeDirty, () => setVolumeEdit(null), '卷纲有未保存的修改，新建将放弃。继续吗？')) return
                          setVolumeEdit({ id: '', isNew: true, fields: { title: '', startChapter: '0', endChapter: '0', summary: '', conflict: '', arc: '', ending: '' } })
                        } }, '＋ 新建卷纲')) : null),
                    volumeEdit ? h('div', { className: 'nw-dock-form' },
                      h('div', { className: 'nw-dock-sub' }, volumeEdit.isNew ? '新卷纲（未保存）' : `正在编辑：第${selectedVolume?.order || '?'}卷`),
                      BP_VOLUME_FIELDS.map(([key, label]) => field(label,
                        key === 'startChapter' || key === 'endChapter'
                          ? h('input', { className: 'nw-input', type: 'number', min: 0, disabled: Boolean(busy || railBusy), value: volumeEdit.fields[key] || '', onChange: event => setVolumeEdit(prev => ({ ...prev, fields: { ...prev.fields, [key]: event.target.value } })) })
                          : h('textarea', { className: 'nw-textarea', rows: key === 'title' ? 1 : 2, disabled: Boolean(busy || railBusy), value: volumeEdit.fields[key] || '', onChange: event => setVolumeEdit(prev => ({ ...prev, fields: { ...prev.fields, [key]: event.target.value } })) }))),
                      h('div', { className: 'nw-dock-form-actions' },
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy || !volumeDirty), onClick: saveVolumeDraft }, railBusy ? '保存中…' : '保存正式资料'),
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => setVolumeEdit(null) }, '取消'),
                        volumeDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : null))
                      : selectedVolume ? h('div', { className: 'nw-dock-form' },
                        h('div', null,
                          h('div', { className: 'nw-section-title' }, `第${selectedVolume.order || '?'}卷 · ${selectedVolume.title || '未命名'}`),
                          bpValueRows(BP_VOLUME_FIELDS, selectedVolume)),
                        h('div', { className: 'nw-dock-form-actions' },
                          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy), onClick: () => setVolumeEdit({ id: selectedVolume.id, isNew: false, fields: { ...volumeBase } }) }, '编辑本卷'),
                          selectedVolume.id ? null : h('span', { className: 'nw-muted nw-small' }, '旧卷纲没有稳定 ID，保存一次以固定')))
                        : h('div', { className: 'nw-muted' }, '还没有正式卷纲，可点“＋ 新建卷纲”填写。')),
                  h('div', { className: 'nw-muted nw-small' }, '卷纲是作者确认的剧情计划，与左侧目录中的卷分别保存；在目录中按卷单独关联。'),
                  fullPageButtons('plan', '打开完整规划页'))
              }
              if (!outlineChapter) return h('div', { className: 'nw-card nw-empty' }, h('div', { className: 'nw-muted' }, '这部作品还没有章节。'))
              const prevChapter = outlineChapterIndex > 0 ? chapters[outlineChapterIndex - 1] : null
              const nextChapter = outlineChapterIndex >= 0 && outlineChapterIndex < chapters.length - 1 ? chapters[outlineChapterIndex + 1] : null
              const chapterGoal = outlineChapter.id === selectedChapter?.id ? selectedChapter?.goal : outlineChapter.goal
              return h(React.Fragment, null,
                h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { style: { minWidth: 0 } },
                      h('div', { className: 'nw-section-title' }, outlineChapter.title || outlineChapter.id),
                      h('div', { className: 'nw-muted nw-small' }, `${outlineChapter.id}${outlineChapter.id === selectedChapter?.id ? ' · 当前章' : ''}`)),
                    h('div', { className: 'nw-row', style: { flexWrap: 'nowrap' } },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: !prevChapter, title: prevChapter ? `上一章：${prevChapter.title}` : '已是第一章', 'aria-label': '上一章章纲', onClick: () => prevChapter && chooseOutlineChapter(prevChapter.id) }, '‹'),
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: !nextChapter, title: nextChapter ? `下一章：${nextChapter.title}` : '已是最后一章', 'aria-label': '下一章章纲', onClick: () => nextChapter && chooseOutlineChapter(nextChapter.id) }, '›'))),
                  selectedChapter && outlineChapter.id !== selectedChapter.id ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => chooseOutlineChapter(selectedChapter.id) }, '回到当前章') : null,
                  outlineEdit && outlineEdit.chapterId === outlineChapter.id
                    ? h('div', { className: 'nw-dock-form', style: { marginTop: 8 } },
                      h('div', { className: 'nw-row', style: { marginTop: 2 } }, h('span', { className: 'nw-tag nw-tag-accent' }, '正在编辑正式章纲'), outlineDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : null),
                      field('章纲标题', h('input', { className: 'nw-input', disabled: Boolean(busy || railBusy), value: outlineEdit.fields.title || '', onChange: event => setOutlineEdit(prev => ({ ...prev, fields: { ...prev.fields, title: event.target.value } })) })),
                      h('label', { className: 'nw-checkrow' }, h('input', { type: 'checkbox', checked: outlineEdit.fields.calmChapter === true, disabled: Boolean(busy || railBusy), onChange: event => setOutlineEdit(prev => ({ ...prev, fields: { ...prev.fields, calmChapter: event.target.checked } })) }), '平静章 / 自然发展，不强制反转'),
                      BP_CHAPTER_FIELDS.map(([key, label]) => field(label,
                        h('textarea', { className: 'nw-textarea', rows: ['summary', 'action', 'causality'].includes(key) ? 3 : 2, disabled: Boolean(busy || railBusy), value: outlineEdit.fields[key] || '', onChange: event => setOutlineEdit(prev => ({ ...prev, fields: { ...prev.fields, [key]: event.target.value } })) }))),
                      h('div', { className: 'nw-muted nw-small' }, '保存会写入作者确认的正式章纲；若本章已批准，修改会撤销其原批准，需要重新确认。'),
                      h('div', { className: 'nw-dock-form-actions' },
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy || !outlineDirty), onClick: async () => {
                          if (await saveBp({ chapters: [{ chapterId: outlineChapter.id, ...outlineEdit.fields, calmChapter: outlineEdit.fields.calmChapter === true }] }, '本章章纲已保存为正式资料') ) setOutlineEdit(null)
                        } }, railBusy ? '保存中…' : '保存正式资料'),
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => setOutlineEdit(null) }, '取消')))
                    : outlineForChapter
                      ? h('div', null,
                        h('div', { className: 'nw-row-between', style: { marginTop: 6 } },
                          h('div', { className: 'nw-row' },
                            h('span', { className: 'nw-tag nw-tag-accent' }, '正式章纲'),
                            (bp?.approvedChapterIds || []).includes(outlineChapter.id) ? h('span', { className: 'nw-tag' }, '已批准') : h('span', { className: 'nw-tag' }, '未批准')),
                          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy), onClick: startOutlineEdit }, '编辑本章章纲')),
                        h('div', { style: { marginTop: 6 } }, bpValueRows(BP_CHAPTER_FIELDS, outlineForChapter)))
                      : h(React.Fragment, null,
                        h('div', { className: 'nw-alert' }, '这一章还没有正式章纲。'),
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy), onClick: startOutlineEdit }, '编写本章章纲')),
                  volumeForChapter.length ? h('details', { className: 'nw-details' },
                    h('summary', null, '所属卷纲'),
                    volumeForChapter.map(item => h('div', { key: item.id || item.title, className: 'nw-info-text', style: { marginTop: 4 } }, `${item.title || '卷纲'}：${item.summary || item.conflict || ''}`))) : null),
                h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-section-title' }, '本章目标（独立保存）'),
                  h('div', { className: 'nw-info-text' }, chapterGoal || '还没有填写目标。'),
                  h('div', { className: 'nw-muted nw-small' }, '章节目标与正式章纲分开保存，互不覆盖。'),
                  outlineChapter.id === selectedChapter?.id ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => onSelectTool('goal') }, '查看 / 编辑本章目标') : null),
                h('div', { className: 'nw-muted nw-small' }, '默认定位当前章；可用目录或上下章查看相邻章节的章纲。'),
                fullPageButtons('plan', '打开完整规划页'))
            }
            if (activeTool === 'characters') {
              if (bpLoading) return h('div', { className: 'nw-muted' }, '正在读取人物资料…')
              if (bpError) return h('div', { className: 'nw-alert nw-alert-error' }, `人物读取失败：${bpError}`)
              const blankCharacter = () => Object.fromEntries(BP_CHARACTER_FIELDS.map(([key]) => [key, '']))
              const saveCharacter = async () => {
                if (!charEdit) return
                const fields = { ...charEdit.fields, name: String(charEdit.fields.name || '').trim() }
                if (!fields.name) { setRailMsg({ kind: 'error', text: '请先填写人物姓名，再保存正式资料。' }); return }
                setRailBusy(true); setRailMsg(null)
                try {
                  const latest = await call('getBlueprint', { workId: work.id })
                  const current = BP_CLONE(latest.blueprint?.characters || [])
                  let next, target, previousIds = new Set()
                  if (charEdit.isNew) {
                    previousIds = new Set(current.map(item => item.id))
                    next = [...current, fields]
                  } else {
                    const index = current.findIndex((item, i) => charKey(item, i) === charEdit.key || (charEdit.id && item.id === charEdit.id))
                    if (index < 0) throw new Error('要修改的人物已不存在，请刷新后重试。')
                    const keepId = current[index].id
                    next = current.map((item, i) => (i === index ? { ...item, ...fields, ...(keepId ? { id: keepId } : {}) } : item))
                  }
                  const result = await call('saveBlueprint', { workId: work.id, changes: { characters: next } })
                  await reloadBlueprint()
                  const savedList = result?.blueprint?.characters || []
                  target = charEdit.isNew ? savedList.find(item => !previousIds.has(item.id)) : savedList.find(item => item.id === charEdit.id)
                  if (target) setCharacterId(target.id || target.name)
                  setCharEdit(null)
                  setRailMsg({ kind: 'success', text: charEdit.isNew ? '新人物已保存为作者确认的正式资料。' : '人物资料已保存为作者确认的正式资料；设定、大纲和其他人物不变。' })
                } catch (error) { setRailMsg({ kind: 'error', text: errorGuide('保存人物资料', error, '已有资料与正文没有改动', '请检查后重试') }) } finally { setRailBusy(false) }
              }
              const startNewCharacter = () => {
                if (!guardDirty(charDirty, () => setCharEdit(null), '人物资料有未保存的修改，新建将放弃。继续吗？')) return
                setCharEdit({ key: `new-${Date.now()}`, isNew: true, id: '', fields: blankCharacter() })
              }
              const editCharacter = () => {
                if (!selectedCharacter) return
                setCharEdit({ key: selectedCharKey, isNew: false, id: selectedCharacter.id || '', fields: { ...oldCharBase } })
              }
              const renderCharInputs = keys => BP_CHARACTER_FIELDS.filter(([key]) => keys.includes(key)).map(([key, label]) =>
                field(label, key === 'name' || key === 'role'
                  ? h('input', { className: 'nw-input', disabled: Boolean(busy || railBusy), value: charEdit?.fields?.[key] || '', onChange: event => setCharEdit(prev => ({ ...prev, fields: { ...prev.fields, [key]: event.target.value } })) })
                  : h('textarea', { className: 'nw-textarea', rows: 2, disabled: Boolean(busy || railBusy), value: charEdit?.fields?.[key] || '', onChange: event => setCharEdit(prev => ({ ...prev, fields: { ...prev.fields, [key]: event.target.value } })) })))
              const charStates = []
              if (selectedCharacter) {
                for (const ch of memoryData?.chapters || []) {
                  for (const item of ch.record?.characters || []) {
                    if (item && item.name === selectedCharacter.name) charStates.push({ ...item, _chapterId: ch.chapterId, _chapterTitle: ch.title || ch.chapterId, _order: ch.order ?? 0 })
                  }
                }
              }
              charStates.sort((left, right) => left._order - right._order)
              const visibleStates = charStates.filter(item => !selectedChapter || item._order <= (selectedChapter.order ?? 0) || item._chapterId === selectedChapter.id)
              const latestState = visibleStates[visibleStates.length - 1] || null
              const mentionInfo = selectedCharacter && charMentions.name === selectedCharacter.name ? charMentions : { loading: Boolean(selectedCharacter), error: '', matches: [] }
              const snapshotReady = Boolean(snapshotData) && !snapshotLoadingNow
              const snapshotsAvailable = snapshotReady && Array.isArray(snapshotData.characterSnapshots)
              const allCharSnapshots = snapshotsAvailable ? snapshotData.characterSnapshots.filter(item => item && typeof item === 'object') : []
              const matchedSnapshots = selectedCharacter ? nwMatchCharacterSnapshots(allCharSnapshots, selectedCharacter.name) : []
              const snapshotReaderKnown = nwList(snapshotData?.readerKnown)
              const snapshotObjectiveFacts = nwList(snapshotData?.objectiveFacts)
              const snapshotWarnings = nwList(snapshotData?.characterWarnings)
              return h(React.Fragment, null,
                h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, charEdit?.isNew ? '新人物（未保存）' : (selectedCharacter?.name || '还没有正式人物')),
                    h('div', { className: 'nw-row' },
                      !charEdit ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: startNewCharacter }, '＋ 新建人物') : null,
                      !charEdit && selectedCharacter ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy), onClick: editCharacter }, '编辑人物') : null)),
                  charEdit ? h('div', { className: 'nw-dock-form' },
                    h('div', { className: 'nw-muted nw-small' }, charEdit.isNew ? '保存后成为正式人物；未保存不会写入设定或写作上下文。' : '只保存此人物，不影响其他资料。'),
                    h('div', { className: 'nw-dock-sub' }, '身份与定位'), renderCharInputs(['name', 'role', 'identity']),
                    h('div', { className: 'nw-dock-sub' }, '动机、恐惧与成长'), renderCharInputs(['desire', 'need', 'fear', 'flaw', 'arc']),
                    h('div', { className: 'nw-dock-sub' }, '关系、口吻与备注'), renderCharInputs(['voice', 'secrets', 'relationships', 'notes']),
                    h('div', { className: 'nw-dock-form-actions' },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy || !charDirty || !String(charEdit.fields.name || '').trim()), onClick: saveCharacter }, railBusy ? '保存中…' : '保存正式资料'),
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => setCharEdit(null) }, '取消'),
                      charDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : null))
                  : selectedCharacter ? h(React.Fragment, null,
                  h('div', { className: 'nw-row' },
                    h('span', { className: 'nw-section-title' }, selectedCharacter.name || '未命名人物'),
                    selectedCharacter.role ? h('span', { className: 'nw-tag' }, selectedCharacter.role) : null),
                  h('div', { className: 'nw-row', style: { marginTop: 4 } }, h('span', { className: 'nw-tag nw-tag-accent' }, '创作计划 / 作者设定'), h('span', { className: 'nw-muted nw-small' }, '不是已经发生的事实')),
                  bpValueRows(BP_CHARACTER_FIELDS.filter(([key]) => key !== 'name' && key !== 'role'), selectedCharacter),
                  h('div', { className: 'nw-muted nw-small' }, '以上是作者设定；人物在某章的实际认知以快照为准，不能把后续设定当作已知。'))
                    : h('div', { className: 'nw-muted' }, '还没有正式人物资料。可新建一个，或打开完整人物页查看导入的原书资料。')),
                selectedCharacter && !charEdit?.isNew ? h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, '截至所选章节的认知快照'),
                    h('span', { className: 'nw-tag' }, `截至 ${snapshotChapterId ? railChapterLabel(snapshotChapterId) : '—'}`)),
                  h('div', { className: 'nw-row' },
                    h('span', { className: 'nw-label' }, '选择章节查看'),
                    h('select', { className: 'nw-select', 'aria-label': '选择章节查看人物截至本章的快照', value: snapshotChapterId, disabled: Boolean(busy || railBusy), onChange: event => { snapshotErrorKeyRef.current = ''; setCharSnapshotChapterId(event.target.value); setCharSnapshotError('') } },
                      chapters.map(ch => h('option', { key: ch.id, value: ch.id }, `${railChapterLabel(ch.id)}${ch.id === selectedChapter?.id ? ' · 当前章' : ''}`)))),
                  h('div', { className: 'nw-muted nw-small' }, '截至所选章节及之前的认知；没有证据时显示未知。切换章节不会改写正式人物资料。'),
                  snapshotWarnings.length ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, snapshotWarnings.join('；')) : null,
                  snapshotErrorNow ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, `快照读取失败：${snapshotErrorNow}`)
                    : !snapshotsAvailable
                      ? (snapshotReady ? h('div', { className: 'nw-muted nw-small' }, '暂无人物快照，以下显示前情状态。')
                        : h('div', { className: 'nw-muted nw-small', role: 'status' }, snapshotChapterId ? '正在读取截至本章的人物快照…' : '这部作品还没有章节，无法按章节查看人物快照。'))
                      : (matchedSnapshots.length
                        ? matchedSnapshots.map((snapshot, index) => h(CharacterSnapshotBlock, {
                          key: `${snapshot.name || 'snap'}-${index}`, snapshot, chapterIndex: railChapterIndex,
                          title: snapshot.name === selectedCharacter.name ? snapshot.name : `候选人物：${snapshot.name || '未命名'}（与“${selectedCharacter.name}”同名或别名匹配）`,
                        }))
                        : h('div', { className: 'nw-muted nw-small' }, `截至 ${snapshotChapterId ? railChapterLabel(snapshotChapterId) : '所选章节'} 没有匹配的人物快照；没有记录不代表人物不知道。`)),
                  (snapshotReaderKnown.length || snapshotObjectiveFacts.length) ? h('details', { className: 'nw-details' },
                    h('summary', null, '截至所选章节的读者已知 / 客观事实（全书层面，不等于该人物所知）'),
                    snapshotReaderKnown.length ? h(NwTextBlock, { label: '读者已知', value: snapshotReaderKnown, chapterIndex: railChapterIndex }) : null,
                    snapshotObjectiveFacts.length ? h(NwTextBlock, { label: '客观事实', value: snapshotObjectiveFacts, chapterIndex: railChapterIndex }) : null) : null) : null,
                selectedCharacter && !charEdit?.isNew && !snapshotsAvailable && snapshotReady ? h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, '当前状态'),
                    h('span', { className: 'nw-tag' }, latestState ? (latestState.origin === 'author' ? '作者纠正' : '前情摘要') : '尚无记录')),
                  latestState ? h('div', { className: 'nw-list' },
                    h('div', { className: 'nw-small' }, h('span', { className: 'nw-muted' }, '状态：'), latestState.state || '未记录'),
                    h('div', { className: 'nw-small' }, h('span', { className: 'nw-muted' }, '所知：'), latestState.knowledge || '未记录'),
                    h('div', { className: 'nw-small' }, h('span', { className: 'nw-muted' }, '关系：'), latestState.relationships || '未记录'),
                    h('div', { className: 'nw-muted nw-small' }, `${railChapterLabel(latestState._chapterId, latestState._chapterTitle || '')}${latestState.source?.versionId ? ` · ${nwVersionDisplayName(latestState.source.versionId, null)}` : ''}${latestState.origin === 'author' ? ' · 作者纠正' : ' · 自动摘要，不是正式人物设定'}`))
                    : h('div', { className: 'nw-muted nw-small' }, memoryLoading ? '正在读取前情状态…' : memoryError ? `前情读取失败：${memoryError}` : '前情中还没有这个人物的状态记录。'),
                  visibleStates.length > 1 ? h('details', { className: 'nw-details' },
                    h('summary', null, `此前状态（${visibleStates.length - 1} 条）`),
                    visibleStates.slice(0, -1).reverse().map((item, index) => h('div', { key: `${item._chapterId}-${item.id || index}`, className: 'nw-small', style: { marginTop: 4 } },
                      `${railChapterLabel(item._chapterId, item._chapterTitle || '')}${item.source?.versionId ? ` · ${nwVersionDisplayName(item.source.versionId, null)}` : ''}${item.origin === 'author' ? ' · 作者纠正' : ' · 前情摘要'}：${item.state || '状态未记录'}`))) : null,
                  h('div', { className: 'nw-muted nw-small' }, '来自跨章前情（自动摘要或作者纠正）；可在完整前情页纠正。')) : null,
                selectedCharacter && !charEdit?.isNew ? h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, '提及章节'),
                    h('span', { className: 'nw-muted nw-small' }, mentionInfo.loading ? '查找中…' : `${mentionInfo.matches.length} 章有命中`)),
                  mentionInfo.error ? h('div', { className: 'nw-alert nw-alert-error' }, `提及查找失败：${mentionInfo.error}`)
                    : mentionInfo.matches.length ? mentionInfo.matches.map((match, index) => h('div', { key: `${match.chapterId}-${match.field}-${index}`, className: 'nw-dock-mention' },
                      h('div', { className: 'nw-row-between' },
                        h('span', { className: 'nw-small', style: { fontWeight: 600 } }, railChapterLabel(match.chapterId, match.title || '')),
                        h('span', { className: 'nw-tag' }, match.field === 'title' ? '标题匹配' : '正文匹配')),
                      match.field === 'body' ? h('div', { className: 'nw-muted nw-small' }, `摘录：${match.snippet || ''}`) : null))
                    : h('div', { className: 'nw-muted nw-small' }, mentionInfo.loading ? '正在按姓名查找已保存正文…' : '没有在已保存正文或导入原文中找到这个姓名。'),
                  h('div', { className: 'nw-muted nw-small' }, selectedCharacter ? `仅按姓名“${selectedCharacter.name}”逐字匹配已保存正文与导入原文；同名不代表同一人物，未保存草稿不参与。` : '')) : null,
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => openFull('characters') }, '打开完整人物页'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || !selectedChapter, onClick: onLookup }, '查人物及原文（当前章）')))
            }
            if (activeTool === 'world') {
              if (bpLoading) return h('div', { className: 'nw-muted' }, '正在读取设定资料…')
              if (bpError) return h('div', { className: 'nw-alert nw-alert-error' }, `设定读取失败：${bpError}`)
              const saveCustom = async (deleteMode = false) => {
                if (!customEdit) return
                if (!deleteMode && !String(customEdit.title || '').trim()) { setRailMsg({ kind: 'error', text: '请先填写自定义分类名称。' }); return }
                setRailBusy(true); setRailMsg(null)
                try {
                  const latest = await call('getBlueprint', { workId: work.id })
                  const current = BP_CLONE(latest.blueprint?.world?.custom || [])
                  let next, target = null
                  if (deleteMode) {
                    if (!customEdit.id || !current.some(item => item.id === customEdit.id)) throw new Error('要删除的分类已不存在，请刷新后重试。')
                    next = current.filter(item => item.id !== customEdit.id)
                  } else if (customEdit.isNew) {
                    const previousIds = new Set(current.map(item => item.id))
                    next = [...current, { title: String(customEdit.title || '').trim(), content: customEdit.content || '' }]
                    var previousIdsForNew = previousIds
                  } else {
                    if (!current.some(item => item.id === customEdit.id)) throw new Error('要修改的分类已不存在，请刷新后重试。')
                    next = current.map(item => (item.id === customEdit.id ? { ...item, title: String(customEdit.title || '').trim(), content: customEdit.content || '' } : item))
                  }
                  const result = await call('saveBlueprint', { workId: work.id, changes: { world: { custom: next } } })
                  await reloadBlueprint()
                  const savedList = result?.blueprint?.world?.custom || []
                  target = deleteMode ? null : customEdit.isNew ? savedList.find(item => !previousIdsForNew.has(item.id)) : savedList.find(item => item.id === customEdit.id)
                  setCustomEdit(null)
                  if (deleteMode) setWorldKey('setting')
                  else if (target?.id) setWorldKey(`custom:${target.id}`)
                  setRailMsg({ kind: 'success', text: deleteMode ? '自定义分类已从正式设定移除；其他标准设定不受影响。' : (customEdit.isNew ? '新自定义分类已保存为作者确认的正式设定。' : '自定义分类已保存为作者确认的正式设定。') })
                } catch (error) { setRailMsg({ kind: 'error', text: errorGuide('保存自定义设定分类', error, '已有资料与正文没有改动', '请检查后重试') }) } finally { setRailBusy(false) }
              }
              const editingCustom = customEdit && ((customEdit.isNew && isNewCustom) || (!customEdit.isNew && selectedCustom && customEdit.id === selectedCustom.id))
              const editingWorldField = worldEdit && worldEdit.key === worldField[0] && !isNewCustom && !selectedCustomId
              if (isNewCustom || selectedCustom) {
                const customValue = editingCustom ? customEdit : { id: selectedCustom?.id || '', isNew: isNewCustom, title: selectedCustom?.title || '', content: selectedCustom?.content || '' }
                return h(React.Fragment, null,
                  h('div', { className: 'nw-card' },
                    h('div', { className: 'nw-row-between' },
                      h('div', { className: 'nw-section-title' }, customValue.isNew ? '新自定义分类（未保存）' : (customValue.title || '自定义分类')),
                      !editingCustom && !isNewCustom ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy), onClick: () => setCustomEdit({ id: selectedCustom.id, isNew: false, title: selectedCustom.title || '', content: selectedCustom.content || '' }) }, '编辑分类') : null),
                    editingCustom ? h('div', { className: 'nw-dock-form' },
                      h('div', { className: 'nw-muted nw-small' }, '保存为作者确认的正式设定，只更新自定义分类。'),
                      field('分类名称 *', h('input', { className: 'nw-input', disabled: Boolean(busy || railBusy), value: customEdit.title || '', placeholder: '例如：风物志 / 组织暗语 / 怪物图鉴', onChange: event => setCustomEdit(prev => ({ ...prev, title: event.target.value })) })),
                      field('分类内容', h('textarea', { className: 'nw-textarea', rows: 7, disabled: Boolean(busy || railBusy), value: customEdit.content || '', onChange: event => setCustomEdit(prev => ({ ...prev, content: event.target.value })) })),
                      h('div', { className: 'nw-dock-form-actions' },
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy || !customDirty), onClick: () => saveCustom(false) }, railBusy ? '保存中…' : '保存正式资料'),
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => { if (isNewCustom) { setCustomEdit(null); setWorldKey('setting') } else setCustomEdit(null) } }, '取消'),
                        !customEdit.isNew ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: Boolean(busy || railBusy), onClick: () => { if (confirmDiscard('确定从正式设定移除这个自定义分类吗？分类内容会从当前正式蓝图删除（普通备份中保留旧副本）。')) saveCustom(true) } }, '删除分类') : null,
                        customDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : null))
                      : h(React.Fragment, null,
                        typeof customValue.content === 'string' && customValue.content.trim() ? h('div', { className: 'nw-info-text', style: { whiteSpace: 'pre-wrap' } }, customValue.content) : h('div', { className: 'nw-muted' }, '尚未填写内容。'),
                        h('div', { className: 'nw-muted nw-small' }, '这是作者确认的正式设定分类。'))),
                  fullPageButtons('world', '打开完整世界观页'))
              }
              const value = worldFieldValue
              return h(React.Fragment, null,
                h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, worldField[1]),
                    editingWorldField ? null : h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy), onClick: () => setWorldEdit({ key: worldField[0], value: worldFieldValue }) }, '编辑')),
                  editingWorldField ? h('div', { className: 'nw-dock-form' },
                    field(worldField[1], h('textarea', { className: 'nw-textarea', rows: 8, disabled: Boolean(busy || railBusy), value: worldEdit.value || '', onChange: event => setWorldEdit(prev => ({ ...prev, value: event.target.value })) })),
                    h('div', { className: 'nw-muted nw-small' }, '只保存这一项；其他分类不变。'),
                    h('div', { className: 'nw-dock-form-actions' },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy || !worldDirty), onClick: async () => { if (await saveBp({ world: { [worldField[0]]: worldEdit.value } }, `${worldField[1]}已保存为正式设定`)) setWorldEdit(null) } }, railBusy ? '保存中…' : '保存正式资料'),
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => setWorldEdit(null) }, '取消'),
                      worldDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : null))
                    : typeof value === 'string' && value.trim() ? h('div', { className: 'nw-info-text', style: { whiteSpace: 'pre-wrap' } }, value) : h('div', { className: 'nw-muted' }, '尚未确认。')),
                h('div', { className: 'nw-muted nw-small' }, '各项设定分开保存，互不覆盖。'),
                fullPageButtons('world', '打开完整世界观页'))
            }
            if (activeTool === 'memory') {
              if (memoryLoading && !memoryData) return h('div', { className: 'nw-muted' }, '正在读取前情…')
              if (memoryError) return h('div', { className: 'nw-alert nw-alert-error' }, `前情读取失败：${memoryError}`)
              if (!selectedMemoryChapter) return h(React.Fragment, null,
                h('div', { className: 'nw-card nw-empty' }, h('div', { className: 'nw-muted' }, '还没有可查看的前情章节。')),
                fullPageButtons('memory', '打开跨章记忆'))
              const memEditing = Boolean(memEdit && memEdit.chapterId === selectedMemoryChapter.chapterId)
              const saveMemorySummary = async () => {
                if (!memEditing) return
                setRailBusy(true); setRailMsg(null)
                try {
                  await call('updateMemory', { workId: work.id, chapterId: selectedMemoryChapter.chapterId, summary: memEdit.summary })
                  await reloadMemory()
                  setMemEdit(null)
                  setRailMsg({ kind: 'success', text: '前情摘要已保存为作者纠正；其他前情条目、出处与正文不变。' })
                } catch (error) { setRailMsg({ kind: 'error', text: errorGuide('保存前情摘要', error, '前情与正文没有改动', '请检查后重试') }) } finally { setRailBusy(false) }
              }
              const startMemEdit = () => {
                if (memEdit && memEdit.chapterId !== selectedMemoryChapter.chapterId && memDirty && !confirmDiscard('另一章还有未保存的前情修改，编辑本章将放弃。继续吗？')) return
                setMemEdit({ chapterId: selectedMemoryChapter.chapterId, summary: memorySummaryValue })
              }
              return h(React.Fragment, null,
                h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, railChapterLabel(selectedMemoryChapter.chapterId, selectedMemoryChapter.title || '')),
                    h('div', { className: 'nw-row' },
                      memoryRecord?.authorEdited ? h('span', { className: 'nw-tag nw-tag-accent' }, '作者纠正') : null,
                      memoryRecord?.confirmed ? h('span', { className: 'nw-tag' }, '已核对') : null,
                      h('span', { className: 'nw-tag' }, MEMORY_RECORD_STATUS[selectedMemoryChapter.status] || selectedMemoryChapter.status || ''))),
                  h('div', { className: 'nw-muted nw-small' }, `${railChapterLabel(selectedMemoryChapter.chapterId, selectedMemoryChapter.title || '')}${selectedMemoryChapter.versionId ? ` · ${nwVersionDisplayName(selectedMemoryChapter.versionId, null)}` : ''}${memoryRecord?.model ? ` · 整理模型 ${memoryRecord.model.provider || ''}/${memoryRecord.model.model || ''}` : ''}`),
                  memEditing ? h('div', { className: 'nw-dock-form' },
                    field('前情摘要（作者纠正）', h('textarea', { className: 'nw-textarea', rows: 6, disabled: Boolean(busy || railBusy), value: memEdit.summary, onChange: event => setMemEdit({ chapterId: selectedMemoryChapter.chapterId, summary: event.target.value }) })),
                    h('div', { className: 'nw-muted nw-small' }, '只修改本章前情摘要；不改正文、设定或其他记录。'),
                    h('div', { className: 'nw-dock-form-actions' },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy || !memDirty), onClick: saveMemorySummary }, railBusy ? '保存中…' : '保存前情纠正'),
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => setMemEdit(null) }, '取消'),
                      memDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : null))
                    : h(React.Fragment, null,
                      h('div', { className: 'nw-info-text', style: { whiteSpace: 'pre-wrap' } }, memorySummaryValue || '该章尚无前情摘要。'),
                      h('div', { className: 'nw-dock-form-actions', style: { marginTop: 8 } },
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy), onClick: startMemEdit }, '编辑摘要')))),
                memoryRecord ? h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-section-title' }, '事实与出处'),
                  h(MemoryRecordSources, { record: memoryRecord, chapters })) : null,
                h('div', { className: 'nw-muted nw-small' }, '前情来自已保存版本或作者纠正；未保存草稿不会写入。'),
                fullPageButtons('memory', '打开跨章记忆'))
            }
            if (activeTool === 'foreshadow') {
              if (memoryLoading && !memoryData) return h('div', { className: 'nw-muted' }, '正在读取伏笔…')
              if (memoryError) return h('div', { className: 'nw-alert nw-alert-error' }, `伏笔读取失败：${memoryError}`)
              return h(React.Fragment, null,
                h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, `伏笔 · 未回收 ${openCount}${foreshadowView.deferredCount ? `（含暂缓 ${foreshadowView.deferredCount}）` : ''} · 已收束 ${resolvedCount}`),
                    h('span', { className: 'nw-muted nw-small' }, `查看章节 ${memoryId || selectedChapter?.id ? railChapterLabel(memoryId || selectedChapter?.id) : '—'}`)),
                  h(ForeshadowBoard, {
                    call, workId: work.id, data: memoryData, chapters, defaultChapterId: memoryId || selectedChapter?.id || '', onLocate, onOpenChapter,
                    filter: foreshadowFilter, query: dirQuery, onSaved: () => reloadMemory(),
                    compact: true, editStore: foreEditRef, onDirtyChange: setForeBoardDirty, disabled: Boolean(busy || railBusy),
                    focusedThreadId: foreshadowThreadId, onFocusThread: threadId => setForeshadowThreadId(threadId || ''),
                  })),
                h('div', { className: 'nw-muted nw-small' }, '伏笔来自跨章记忆或作者补充；可在任一线索中追加事件并关联收束。“未回收”包含推进中与暂缓。'),
                fullPageButtons('memory', '打开跨章记忆'))
            }
            if (activeTool === 'notes') {
              const saveNoteDraft = async () => {
                if (!noteDraft) return
                const fields = noteFields(noteDraft)
                const body = fields.text
                const quote = fields.quote
                if (!body.trim() && !quote) { setRailMsg({ kind: 'error', text: '请填写便笺正文，或保留关联选段后再保存。' }); return }
                setRailBusy(true); setRailMsg(null)
                try {
                  const baseSource = normalizeNoteSource(noteDraftBase?.source || noteDraft.source, { type: 'manual' })
                  const linkedChapter = chapters.find(ch => ch.id === fields.chapterId)
                  const source = {
                    ...baseSource,
                    workId: baseSource.workId || work.id,
                    workTitle: baseSource.workTitle || work.title || '',
                    chapterId: baseSource.chapterId || fields.chapterId || '',
                    chapterTitle: baseSource.chapterTitle || linkedChapter?.title || '',
                    label: fields.sourceLabel, url: fields.sourceUrl,
                  }
                  const payload = {
                    workId: work.id, title: fields.title, text: body,
                    category: fields.category, chapterId: fields.chapterId || '', quote,
                    materialType: fields.materialType, tags: fields.tags,
                    source,
                  }
                  if (noteDraft.id) payload.id = noteDraft.id
                  const result = await call('saveNote', payload)
                  const saved = result?.note
                  setNoteDraft(null)
                  setSelectedNoteId(saved?.id || '')
                  setNoteQuery('')
                  if (noteCategoryFilter && saved?.category && noteCategoryFilter !== saved.category) setNoteCategoryFilter('')
                  setNotesRev(value => value + 1)
                  onNotesChanged?.()
                  setRailMsg({ kind: 'success', text: noteDraft.id ? '便笺已保存；仍独立存放，不会自动进入正式设定、前情或写作上下文（仅手动“仅本次引用”后随本次任务参考）。' : '新便笺已保存；独立存放，不会自动进入正式设定、前情或写作上下文（仅手动“仅本次引用”后随本次任务参考）。' })
                } catch (error) { setRailMsg({ kind: 'error', text: errorGuide('保存灵感便笺', error, '已有便笺草稿仍在编辑框，正文与正式资料没有改动', '请检查后重试') }) } finally { setRailBusy(false) }
              }
              const deleteNoteItem = async item => {
                if (!item?.id) return
                if (!confirmDiscard('确定删除这条便笺吗？只删除独立便笺，不影响正文、正式设定与前情。')) return
                setRailBusy(true); setRailMsg(null)
                try {
                  await call('deleteNote', { workId: work.id, noteId: item.id })
                  if (noteDraft && noteDraft.id === item.id) { setNoteDraft(null); setSelectedNoteId('') }
                  setNotesRev(value => value + 1)
                  onNotesChanged?.()
                  setRailMsg({ kind: 'success', text: '便笺已删除；正文、正式设定与前情不变。' })
                } catch (error) { setRailMsg({ kind: 'error', text: errorGuide('删除便笺', error, '已有便笺与正文没有改动', '请稍后重试') }) } finally { setRailBusy(false) }
              }
              const startNewNote = () => {
                if (!guardDirty(noteDraftDirty, () => { setNoteDraft(null); setRailMsg(null) }, '当前便笺有未保存的修改，新建将放弃。继续吗？')) return
                setNoteDraft(makeNoteDraft({ id: '', title: '', text: '', category: noteCategoryFilter || '灵感', chapterId: selectedChapter?.id || '', quote: '' }, { newNote: true, category: noteCategoryFilter || '灵感' }))
                setSelectedNoteId('')
              }
              const startEditNote = item => {
                if (noteDraft && noteDraft.id === item.id) return
                if (!guardDirty(noteDraftDirty, () => { setNoteDraft(null); setRailMsg(null) }, '当前便笺有未保存的修改，切换将放弃。继续吗？')) return
                navigateRail(() => {
                  setNoteDraft(makeNoteDraft(item))
                  setSelectedNoteId(item.id)
                })
              }
              return h(React.Fragment, null,
                h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, '灵感便笺（独立存放）'),
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy), onClick: startNewNote }, '＋ 新建便笺')),
                  h('input', {
                    className: 'nw-input', value: noteQuery, placeholder: '搜索标题、正文、分类或选段…', 'aria-label': '搜索灵感便笺',
                    onChange: event => setNoteQuery(event.target.value),
                    onKeyDown: event => { if (event.key === 'Escape') { event.preventDefault(); setNoteQuery('') } },
                  }),
                  h('div', { className: 'nw-muted nw-small' }, `当前筛选 ${notes.length} 条 · 分类：${noteCategoryFilter || '全部'}`)),
                taskReferences.length ? h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, `本次任务引用（仅本次，${taskReferences.length} 条）`),
                    h('span', { className: 'nw-tag' }, '不写正式设定')),
                  h('div', { className: 'nw-muted nw-small' }, '仅随当前作品的写作任务参考；任务启动后清空，切换作品也会重置。取消引用不删除便笺或提议。'),
                  h('div', { className: 'nw-list' }, taskReferences.map((ref, index) => {
                    const linkedNote = ref.kind === 'note' ? notes.find(item => item.id === ref.noteId) || null : null
                    const refTitle = ref.kind === 'note'
                      ? (linkedNote?.title || (String(linkedNote?.text || '').split(/\r?\n/).find(line => line.trim()) || `便笺 ${ref.noteId}`).slice(0, 40))
                      : (ref.title || '讨论摘录')
                    const refSource = ref.kind === 'note'
                      ? `便笺${linkedNote ? ` · ${noteSourceText(linkedNote.source)}` : ''}`
                      : `讨论摘录 · ${ref.source?.label || 'DSH 讨论'}`
                    return h('div', { key: `task-ref-${taskReferenceKey(ref)}-${index}`, className: 'nw-note nw-small', style: { padding: '4px 8px' } },
                      h('div', { className: 'nw-row-between' },
                        h('div', { style: { minWidth: 0 } },
                          h('span', { style: { fontWeight: 600, wordBreak: 'break-word' } }, refTitle),
                          h('span', { className: 'nw-tag', style: { marginLeft: 5 } }, ref.role === 'requirement' ? '本次要求' : '仅参考')),
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => { if (onRemoveTaskReference?.(ref)) setRailMsg({ kind: 'info', text: '已从本次任务引用中移除；便笺、提议与正式资料未改动。' }) } }, '取消引用')),
                      h('div', { className: 'nw-muted' }, `来源：${refSource}`))
                  }))) : null,
                noteDraft ? h('div', { className: 'nw-card' },
                  h('div', { className: 'nw-row-between' },
                    h('div', { className: 'nw-section-title' }, noteDraft.isNew ? '新便笺（未保存）' : '编辑便笺'),
                    noteDraftDirty ? h('span', { className: 'nw-dock-unsaved' }, '未保存') : h('span', { className: 'nw-tag' }, '已保存')),
                  h('div', { className: 'nw-dock-form' },
                    field('标题（可空）', h('input', { className: 'nw-input', disabled: Boolean(busy || railBusy), value: noteDraft.title || '', placeholder: '给这条灵感起个短标题', onChange: event => setNoteDraft(prev => ({ ...prev, title: event.target.value })) })),
                    field('灵感 / 笔记内容', h('textarea', { className: 'nw-textarea', rows: 6, disabled: Boolean(busy || railBusy), value: noteDraft.text || '', placeholder: '随手记下想法、对白、场景、人物原型……', onChange: event => setNoteDraft(prev => ({ ...prev, text: event.target.value })) })),
                    field('分类', h('input', { className: 'nw-input', disabled: Boolean(busy || railBusy), value: noteDraft.category || '', placeholder: '例如：灵感 / 对白 / 人物 / 情节 / 设定', onChange: event => setNoteDraft(prev => ({ ...prev, category: event.target.value })) })),
                    field('资料类型', h('select', { className: 'nw-select', disabled: Boolean(busy || railBusy), value: normalizeNoteMaterialType(noteDraft.materialType), onChange: event => setNoteDraft(prev => ({ ...prev, materialType: event.target.value })) },
                      NOTE_MATERIAL_TYPES.map(item => h('option', { key: item.value, value: item.value }, item.label)))),
                    field('标签（逗号分隔，可空）', h('input', { className: 'nw-input', disabled: Boolean(busy || railBusy), value: noteDraft.tagsText || '', placeholder: '例如：对白，雨夜，人物原型', onChange: event => setNoteDraft(prev => ({ ...prev, tagsText: event.target.value })) })),
                    field('关联章节（可空）', h('select', { className: 'nw-select', disabled: Boolean(busy || railBusy), value: noteDraft.chapterId || '', onChange: event => setNoteDraft(prev => ({ ...prev, chapterId: event.target.value })) },
                      h('option', { value: '' }, '不关联章节'),
                      chapters.map(ch => h('option', { key: ch.id, value: ch.id }, railChapterLabel(ch.id))))),
                    field('关联选段（可空）', h('textarea', { className: 'nw-textarea', rows: 3, disabled: Boolean(busy || railBusy), value: noteDraft.quote || '', placeholder: '从正文选段“记到灵感便笺”会带入原文摘录；可修改或清空', onChange: event => setNoteDraft(prev => ({ ...prev, quote: event.target.value })) })),
                    field('来源说明（只记出处，可空）', h('input', { className: 'nw-input', disabled: Boolean(busy || railBusy), value: noteDraft.sourceLabel || '', placeholder: '例如：手记 / 选段 / 某次讨论；旧便笺可补记', onChange: event => setNoteDraft(prev => ({ ...prev, sourceLabel: event.target.value })) })),
                    field('来源链接（只记出处，可空）', h('input', { className: 'nw-input', disabled: Boolean(busy || railBusy), value: noteDraft.sourceUrl || '', placeholder: '手动粘贴出处链接，不会自动联网抓取', onChange: event => setNoteDraft(prev => ({ ...prev, sourceUrl: event.target.value })) })),
                    noteDraft.source?.type === 'selection' ? h('div', { className: 'nw-muted nw-small' }, `选段来源：${noteSourceText(noteDraft.source)}`) : null,
                    h('div', { className: 'nw-muted nw-small' }, '来源说明与链接只记录出处，不会联网抓取；保存不会改动正文或正式资料。'),
                    h('div', { className: 'nw-dock-form-actions' },
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busy || railBusy || !noteDraftDirty), onClick: saveNoteDraft }, railBusy ? '保存中…' : '保存便笺'),
                      h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => { setNoteDraft(null); setSelectedNoteId('') } }, '取消'),
                      noteDraft.id ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: Boolean(busy || railBusy), onClick: () => deleteNoteItem(noteDraft) }, '删除便笺') : null))) : null,
                notesLoading && notes.length === 0 ? h('div', { className: 'nw-muted' }, '正在读取便笺…')
                  : notesError ? h('div', { className: 'nw-alert nw-alert-error' }, `便笺读取失败：${notesError}`)
                    : notes.length ? notes.map(item => {
                      const linkedChapter = chapters.find(ch => ch.id === item.chapterId)
                      const noteWorkId = item.workId || work.id
                      const referenced = taskReferences.some(ref => ref.kind === 'note' && ref.workId === noteWorkId && ref.noteId === item.id)
                      return h('div', {
                        key: item.id, ref: selectedNoteId === item.id ? selectedNoteRef : undefined,
                        className: `nw-dock-note ${(noteDraft && noteDraft.id === item.id) || selectedNoteId === item.id ? 'is-active' : ''}`,
                      },
                        h('div', { className: 'nw-row-between' },
                          h('div', { className: 'nw-dock-note-title' }, item.title || (String(item.text || '').split(/\r?\n/).find(line => line.trim()) || '未命名便笺').slice(0, 40)),
                          h('span', { className: 'nw-tag' }, item.category || '未分类')),
                        h('div', { className: 'nw-row', style: { flexWrap: 'wrap', gap: 4 } },
                          h('span', { className: 'nw-tag nw-tag-accent' }, noteMaterialTypeLabel(item.materialType)),
                          parseNoteTags(item.tags).map(tag => h('span', { key: tag, className: 'nw-tag' }, `#${tag}`))),
                        item.text ? h('div', { className: 'nw-dock-note-text' }, item.text) : null,
                        item.quote && item.quote.trim() !== String(item.text || '').trim() ? h('div', { className: 'nw-dock-quote' }, `选段：“${item.quote}”`) : null,
                        h('div', { className: 'nw-muted nw-small' }, `来源：${noteSourceText(item.source)}`),
                        h('div', { className: 'nw-dock-note-meta' }, `${item.chapterId ? `关联 ${railChapterLabel(item.chapterId, linkedChapter?.title || '')}` : '未关联章节'} · 更新于 ${fmtTime(item.updatedAt)}`),
                        h('div', { className: 'nw-dock-form-actions' },
                          h('button', {
                            type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy || referenced),
                            title: referenced ? '已在本次任务引用中；可在预览或上方引用列表取消引用' : '只把这条已保存便笺加入本次写作任务参考；不写正式设定、不改便笺',
                            onClick: () => {
                              const added = onAddTaskReference?.({ kind: 'note', workId: noteWorkId, noteId: item.id, role: 'reference' })
                              if (added?.added) setRailMsg({ kind: 'success', text: '已加入本次任务引用（仅本次）。' })
                              else if (added?.reason === 'duplicate') setRailMsg({ kind: 'info', text: '这条便笺已在本次引用中。' })
                              else setRailMsg({ kind: 'error', text: '当前没有打开作品，无法加入本次引用。' })
                            },
                          }, referenced ? '已在本次引用' : '仅本次引用'),
                          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busy || railBusy), onClick: () => startEditNote(item) }, '编辑'),
                          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: Boolean(busy || railBusy), onClick: () => deleteNoteItem(item) }, '删除')))
                    }) : h('div', { className: 'nw-card nw-empty' }, h('div', { className: 'nw-muted' }, noteQuery || noteCategoryFilter ? '当前搜索或分类下没有便笺。' : '还没有便笺。点“新建便笺”随手记下灵感，或在正文选中文字后“记到灵感便笺”。')),
                h('div', { className: 'nw-muted nw-small' }, '便笺独立保存，不属于正式设定；需点“仅本次引用”才会随本次任务参考。'))
            }
            if (activeTool === 'review') return h(React.Fragment, null,
              h('div', { className: 'nw-muted nw-small' }, '审稿使用已保存版本；当前未保存草稿会保留。'),
              h(PolishPanel, { call, workId: work.id, chapters: bundle.chapters, selectedChapterId: selectedChapter?.id || '', onReload, onRewrite, setNotice, onLocate, onLocateOutline, onOpenHistory, onOpenFeedback, initialSection: 'review', focused: true, editorBase, selectionInfo, editorDirty }))
            return h('div', { className: 'nw-muted' }, '请选择右侧工具查看资料。')
          }

          const asideStyle = {
            ...(drawer ? {} : (style || {})),
            '--nw-dock-overlay-w': `${overlayWidth || 360}px`,
          }
          const activeToolItem = DOCK_TOOL_ITEMS.find(item => item.key === activeTool)
          const activeIsCommon = COMMON_DOCK_TOOLS.some(item => item.key === activeTool)
          const chooseTool = key => {
            setAllToolsOpen(false)
            onSelectTool?.(key, { toggle: false })
          }
          const renderAllTools = () => h('div', { className: 'nw-dock-all' },
            h('div', { className: 'nw-muted nw-small' }, '全部写作工具，按用途分组。'),
            DOCK_TOOL_GROUPS.map(group => h('section', { key: group.label, className: 'nw-dock-group' },
              h('div', { className: 'nw-dock-group-title' }, group.label),
              h('div', { className: 'nw-dock-group-grid' }, group.items.map(item => {
                const pressed = item.key === 'ai' ? Boolean(aiOpen) : Boolean(detailOpen && activeTool === item.key && !allToolsOpen)
                return h('button', {
                  key: item.key, type: 'button', className: 'nw-dock-tool', 'aria-label': item.title || item.label,
                  title: item.title || item.label, 'aria-pressed': pressed, onClick: () => chooseTool(item.key),
                }, h(DockIcon, { name: item.icon, size: 18 }), h('span', { className: 'nw-dock-tool-label' }, item.title || item.label))
              })))))
          const detailPanel = () => h('div', { className: 'nw-dock-detail' },
            dirOpen && !allToolsOpen && dirAvailable
              ? h('div', { className: 'nw-dock-dir-inline', 'aria-label': '资料目录', ref: dirScrollRef, onScroll: rememberScroll(dirScrollKey) },
                h('div', { className: 'nw-dock-dir-title' }, '资料目录'), renderDirectory())
              : null,
            h('div', { className: 'nw-dock-detail-body', ref: detailScrollRef, onScroll: rememberScroll(`detail:${scrollKey}`) },
              railMsg ? h(Notice, { notice: railMsg, onDismiss: () => setRailMsg(null) }) : null,
              allToolsOpen ? renderAllTools() : renderDetailBody()))

          return h('aside', {
            className: `nw-info-rail nw-dock ${drawer ? 'has-drawer is-overlay' : ''} ${detailOpen ? '' : 'is-hidden'}`, style: asideStyle, 'aria-label': '写作资料',
            // Keep editor caret/selection when clicking dock buttons with a mouse;
            // inputs and textareas keep normal mousedown focus behavior.
            onMouseDown: event => { if (event.target?.closest?.('button')) event.preventDefault() },
          },
            detailOpen ? [
              h('div', { key: 'top', className: 'nw-dock-top' },
                COMMON_DOCK_TOOLS.map(item => h('button', {
                  key: item.key, type: 'button', className: 'nw-dock-tab', 'aria-label': item.title || item.label,
                  title: item.title || item.label, 'aria-pressed': !allToolsOpen && activeTool === item.key,
                  onClick: () => chooseTool(item.key),
                }, item.label)),
                h('span', { className: 'nw-dock-grow' }),
                h('button', {
                  type: 'button', className: 'nw-btn nw-btn-small nw-dock-more-btn', 'aria-expanded': allToolsOpen,
                  'aria-label': '全部工具', title: '全部写作工具', onClick: () => setAllToolsOpen(value => !value),
                }, '更多 ▾'),
                h('button', {
                  type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost nw-dock-collapse-btn', 'aria-label': '收起资料详情',
                  title: '收起资料', onClick: onCloseDetail,
                }, '›')),
              !allToolsOpen && (dirAvailable || (activeTool && !activeIsCommon)) ? h('div', { key: 'tools-row', className: 'nw-dock-tools-row' },
                !allToolsOpen && activeTool && !activeIsCommon ? h(React.Fragment, null,
                  h('strong', null, activeToolItem?.label || activeToolItem?.title || '当前工具'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', title: '返回全部工具', onClick: () => setAllToolsOpen(true) }, '返回')) : null,
                h('span', { className: 'nw-dock-row-grow' }),
                dirAvailable ? h('button', {
                  type: 'button', className: 'nw-btn nw-btn-small', 'aria-expanded': dirOpen,
                  title: dirOpen ? '收起资料目录' : '按需展开资料目录', onClick: () => setDirOpen(value => !value),
                }, dirOpen ? '收起目录' : '目录') : null) : null,
              h('div', { key: 'detail-wrap', style: { display: 'flex', flexDirection: 'column', minHeight: 0, flex: '1 1 auto' } }, detailPanel()),
            ] : null)
        }
