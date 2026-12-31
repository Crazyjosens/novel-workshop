
    // ---------- Main workspace ----------

    const serviceOf = (ctx, name) => {
      try {
        if (ctx && ctx.reflect && typeof ctx.reflect.get === 'function') {
          const value = ctx.reflect.get(name, true)
          if (value !== undefined) return value
        }
      } catch {}
      try { return ctx ? ctx[name] : undefined } catch { return undefined }
    }

    // 单行原地改名输入：无外框、无保存/取消按钮；Enter/blur 提交、Escape 取消，
    // 严守中文输入法（composingRef + isComposing/keyCode 229），committedRef 防重复 RPC。
    function InlineRenameInput({ initial, ariaLabel, className, onSave, onCancel }) {
      const [value, setValue] = useState(String(initial ?? ''))
      const [busy, setBusy] = useState(false)
      const committedRef = useRef(false)
      const composingRef = useRef(false)
      const inputRef = useRef(null)
      useEffect(() => {
        const input = inputRef.current
        if (input) { try { input.focus(); input.select() } catch {} }
      }, [])
      const commit = async () => {
        if (committedRef.current || busy || composingRef.current) return
        const text = String(value).trim()
        if (!text) { committedRef.current = true; onCancel(); return }
        committedRef.current = true
        setBusy(true)
        try {
          await onSave(text)
        } catch {
          committedRef.current = false
          setBusy(false)
          try { inputRef.current?.focus() } catch {}
        }
      }
      return h('input', {
        ref: inputRef, type: 'text', className: `nw-inline-rename-input${className ? ` ${className}` : ''}`,
        value, 'aria-label': ariaLabel, maxLength: 120, disabled: busy, spellCheck: false,
        onChange: event => setValue(event.target.value),
        onCompositionStart: () => { composingRef.current = true },
        onCompositionEnd: () => { composingRef.current = false },
        onKeyDown: event => {
          if (event.key === 'Escape' && !composingRef.current && !event.nativeEvent?.isComposing) {
            event.preventDefault(); event.stopPropagation()
            if (!committedRef.current) { committedRef.current = true; onCancel() }
          } else if (event.key === 'Enter' && !(composingRef.current || event.nativeEvent?.isComposing || event.keyCode === 229)) {
            event.preventDefault()
            commit()
          }
        },
        onBlur: () => { if (!committedRef.current) commit() },
      })
    }

    return {
      // 不再硬性要求全部客户端服务：DSH 改名或暂缺某个服务时，其余部分仍可加载，
      // 缺少的能力在调用处给出明确错误，而不是让整个插件失效。
      inject: [],
      __test: {
        TERM_ALIASES, FEATURE_CATALOG, normalizeShortcut, shortcutLabel, eventHasShortcut, searchEverything, TaskCenter,
        SELECTION_MENU_ITEMS, SELECTION_EXPLAIN_OPINION, selectionTextOf, selectionRangeFromQuote, selectionParagraphOrdinals, findQuoteRange, buildDshHandoffText, buildDshQuotePayload, dshTargetSession, dshQuoteInput, insertDshQuote,
        readEditorScratch, writeEditorScratch, clearEditorScratch, collectUnsavedDrafts,
        literalMatches, replaceLiteral, replacementExamples, buildChapterReplacePreview, formatNovelText, localNameCandidates, highlightedParts,
        normalizeReader, appearanceStyle, hostIsDark, workbenchLayout, countWords, chapterDisplayStats, buildChapterRows, buildChapterDraftIndex, chapterStaticInfo, totalLabel, versionLabel, fmtTime, fullTime, fmtNumber, countLabel,
        nwChapterDisplayName, nwBuildChapterIndex, nwMergeChapterIndexes, nwVersionDisplayName, nwVersionLabelFor, nwForeshadowTitle, nwForeshadowStatusText,
        ForeshadowBoard, MemoryRecordSources, ContextPreviewCard, ContextUsage, ChapterContextHistory,
        plainTextOf, sceneHintFields, sameSceneHint, downstreamClassMeta, downstreamKnowledgeHint, downstreamConfidenceText,
        evidenceVerifyBase, reviewEvidenceItems, emptySceneHintFields,
        NOTE_MATERIAL_TYPES, NOTE_MATERIAL_LABELS, TASK_REFERENCE_STATUS_TEXT,
        normalizeNoteMaterialType, noteMaterialTypeLabel, parseNoteTags, normalizeNoteSource, noteSourceText,
        buildSelectionNoteSource, normalizeTaskReference, normalizeTaskReferences, taskReferenceKey, normalizeDiscussionOptions,
      },
      apply(ctx) {
        const KIND = `${PACKAGE}:workspace`
        const ID = PACKAGE
        const t = key => {
          try {
            const locale = serviceOf(ctx, 'locale')
            if (locale && typeof locale.bind === 'function') return locale.bind(NS)(key)
          } catch {}
          return ZH[key] || key
        }
        const call = async (endpoint, payload = {}, signal) => {
          let result
          try {
            const connection = serviceOf(ctx, 'connection')
            if (!connection || typeof connection.rpc?.call !== 'function') {
              throw new Error('当前 DSH 版本未提供 connection.rpc.call，小说工作室暂时无法连接后台。')
            }
            result = await connection.rpc.call(CHANNEL, endpoint, payload, signal)
          } catch (error) {
            if (error?.name === 'AbortError') throw error
            throw new Error(messageOf(error, 'Novel Workshop 连接失败。'))
          }
          if (result && result.ok === true) return result.value
          const failure = result?.error || {}
          const error = new Error(failure.message || 'Novel Workshop 操作失败。')
          error.code = failure.code || 'novel-workshop/transport'
          error.details = failure.details || {}
          throw error
        }

        const UI_PREFS_KEY = 'novel-workshop:ui-preferences:v1'
        const LEGACY_PAGES = [
          ['plan', '完整故事规划页'], ['analysis', '原书分析'], ['history', '历史'],
          ['memory', '跨章记忆与批次'], ['polish', '检查与审稿（完整页）'],
          ['knowledge', '学到的写法'], ['feedback', '反馈与学习'],
        ]

        let uiPrefsMemory = {}
        function readUiPrefs() {
          try {
            if (typeof window === 'undefined' || !window.localStorage) return { ...uiPrefsMemory }
            const parsed = JSON.parse(window.localStorage.getItem(UI_PREFS_KEY) || '{}')
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              uiPrefsMemory = parsed
              return parsed
            }
          } catch {}
          return { ...uiPrefsMemory }
        }
        function writeUiPrefs(patch) {
          const next = { ...readUiPrefs(), ...patch }
          uiPrefsMemory = next
          try {
            if (typeof window !== 'undefined' && window.localStorage) window.localStorage.setItem(UI_PREFS_KEY, JSON.stringify(next))
          } catch {}
          return next
        }
