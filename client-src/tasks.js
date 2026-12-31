
    // ---------- V0.6-06：统一任务入口 ----------
    function TaskCenter({ call, works, initialWorkId, onOpenTask, onBack, backLabel = '作品书架' }) {
      const PAGE_SIZE = 50
      const [workId, setWorkId] = useState(initialWorkId || '')
      const [status, setStatus] = useState('all')
      const [kind, setKind] = useState('all')
      const [data, setData] = useState({
        tasks: [], counts: {}, warnings: [], total: 0, truncated: false, hasMore: false, nextOffset: null,
        archive: { scope: 'active', categories: [], counts: {} },
      })
      const [loading, setLoading] = useState(true)
      const [refreshing, setRefreshing] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState(null)
      const [selectedId, setSelectedId] = useState('')
      const [busyKey, setBusyKey] = useState('')
      const [previewChoice, setPreviewChoice] = useState('')
      const [preview, setPreview] = useState(null)
      const [archiveScope, setArchiveScope] = useState('active')
      const [archiveCategory, setArchiveCategory] = useState('all')
      const [archiveTargetCategory, setArchiveTargetCategory] = useState('')
      const [checkedIds, setCheckedIds] = useState([])
      const [loadingMore, setLoadingMore] = useState(false)
      const [newCategoryName, setNewCategoryName] = useState('')
      const [editingCategoryId, setEditingCategoryId] = useState('')
      const [editingCategoryName, setEditingCategoryName] = useState('')

      const tasks = data.tasks || []
      const categories = Array.isArray(data.archive?.categories) ? data.archive.categories : []
      const selected = tasks.find(item => item.id === selectedId) || null

      const taskQuery = (options = {}) => {
        const append = options.append === true
        const loaded = tasks.length
        const limit = append
          ? PAGE_SIZE
          : (options.refreshLoaded ? Math.max(PAGE_SIZE, Math.min(1000, loaded)) : PAGE_SIZE)
        const offset = append ? (Number.isFinite(data.nextOffset) ? data.nextOffset : loaded) : 0
        return {
          ...(workId ? { workId } : {}),
          status, kind, archived: archiveScope,
          ...(archiveScope !== 'active' && archiveCategory && archiveCategory !== 'all' ? { category: archiveCategory } : {}),
          offset, limit,
        }
      }

      const load = async (silent, options = {}) => {
        const append = options.append === true
        if (append) setLoadingMore(true)
        else if (silent) setRefreshing(true)
        else setLoading(true)
        try {
          const res = await call('listTasks', taskQuery({ append, refreshLoaded: silent && !append }))
          const next = res || {}
          const list = Array.isArray(next.tasks) ? next.tasks : []
          const hasMore = next.hasMore === true || next.truncated === true
          const nextData = {
            tasks: list,
            counts: next.counts || {},
            warnings: Array.isArray(next.warnings) ? next.warnings : [],
            total: Number.isFinite(next.total) ? next.total : list.length,
            truncated: next.truncated === true || hasMore,
            hasMore,
            nextOffset: Number.isFinite(next.nextOffset)
              ? next.nextOffset
              : (hasMore ? ((Number.isFinite(next.offset) ? next.offset : 0) + list.length) : null),
            archive: {
              scope: next.archive?.scope || archiveScope,
              category: next.archive?.category || (archiveScope !== 'active' ? archiveCategory : 'all'),
              categories: Array.isArray(next.archive?.categories) ? next.archive.categories : categories,
              counts: next.archive?.counts || data.archive?.counts || {},
            },
          }
          if (append) {
            setData(prev => {
              const existingIds = new Set((prev.tasks || []).map(item => item.id))
              const appended = list.filter(item => !existingIds.has(item.id))
              const merged = [...(prev.tasks || []), ...appended]
              return {
                ...nextData,
                tasks: merged,
                total: Math.max(nextData.total, merged.length),
                nextOffset: nextData.hasMore ? (nextData.nextOffset ?? merged.length) : null,
              }
            })
            setSelectedId(prev => prev || (list[0]?.id || ''))
          } else {
            setData(nextData)
            setSelectedId(prev => (prev && list.some(item => item.id === prev) ? prev : (list[0]?.id || '')))
            setCheckedIds(prev => prev.filter(id => list.some(item => item.id === id)))
          }
          setError('')
        } catch (err) {
          setError(messageOf(err, '读取任务失败。'))
        } finally {
          setLoading(false)
          setRefreshing(false)
          setLoadingMore(false)
        }
      }
      useEffect(() => { load() }, [workId, status, kind, archiveScope, archiveCategory])
      const hasRunning = Number(data.counts?.running) > 0
      useEffect(() => {
        if (!hasRunning) return undefined
        const timer = setInterval(() => { load(true) }, 1500)
        return () => clearInterval(timer)
      }, [hasRunning, workId, status, kind, archiveScope, archiveCategory, tasks.length])
      useEffect(() => { setPreviewChoice(''); setNotice(null) }, [selectedId])

      const invoke = async (task, action) => {
        const key = `${task.id}:${action.id}:${action.target || ''}`
        setBusyKey(key)
        setNotice(null)
        try {
          if (task.kind === 'memory') {
            await call('retrySelectionMemory', { workId: task.workId, chapterId: task.chapterId, expected: task.expected })
          } else if (task.kind === 'generate') {
            if (action.id === 'stop') await call('cancelJob', { workId: task.workId, jobId: task.taskId })
            else if (action.id === 'retry') await call('retryJob', { workId: task.workId, jobId: task.taskId })
          } else if (task.kind === 'batch') {
            await call('batchControl', {
              workId: task.workId, batchId: task.taskId, action: action.id,
              ...(action.target ? { target: action.target } : {}),
              ...(action.step ? { step: action.step } : {}),
              ...(action.chapterId ? { chapterId: action.chapterId } : {}),
              note: '作者在任务中心操作',
            })
          } else if (task.kind === 'analysis') {
            if (action.id === 'stop') await call('cancelAnalysis', { workId: task.workId, jobId: task.taskId })
            else if (action.id === 'retry') await call('startAnalysis', { workId: task.workId, ...(task.analysisRequest || {}) })
          } else if (task.kind === 'review') {
            if (action.id === 'stop') await call('stopReview', { workId: task.workId, jobId: task.taskId })
            else if (action.id === 'retry') await call('startReview', { workId: task.workId, chapterId: task.chapterId || '', ...(task.reviewRequest || {}) })
          } else if (task.kind === 'practice') {
            if (action.id === 'pause') await call('pausePractice', { workId: task.workId, planId: task.taskId })
            else if (action.id === 'start') await call('startPractice', { workId: task.workId, planId: task.taskId })
            else if (action.id === 'resume') await call('resumePractice', { workId: task.workId, planId: task.taskId })
          }
          setNotice({ kind: 'success', text: action.id === 'retry' ? '已按原任务参数重试，正在读取最新状态。' : '操作已提交，正在刷新任务状态。' })
          if (status !== 'all') setStatus('all')
          else await load(true)
        } catch (err) {
          setNotice({ kind: 'error', text: errorGuide(`${task.kindLabel}任务操作`, err, '已有正文、旧版本和其他任务没有改动', '可根据失败原因重试，或回到正文处理') })
        } finally { setBusyKey('') }
      }

      const selectableTask = task => Boolean(task) && task.canDelete !== false
      const confirmTaskAction = message => {
        if (typeof window === 'undefined' || typeof window.confirm !== 'function') return true
        return window.confirm(message)
      }
      const toggleChecked = (id, checked) => {
        setCheckedIds(prev => checked
          ? (prev.includes(id) ? prev : [...prev, id])
          : prev.filter(item => item !== id))
      }
      const togglePageChecked = () => {
        const pageIds = tasks.filter(selectableTask).map(task => task.id)
        if (pageIds.length === 0) return
        const allChecked = pageIds.every(id => checkedIds.includes(id))
        setCheckedIds(prev => allChecked
          ? prev.filter(id => !pageIds.includes(id))
          : [...new Set([...prev, ...pageIds])])
      }
      const runRecordAction = async (key, operation, successText, options = {}) => {
        if (busyKey) return
        setBusyKey(key)
        setNotice(null)
        try {
          const result = await operation()
          setNotice({ kind: 'success', text: typeof successText === 'function' ? successText(result) : successText })
          if (options.clearSelection !== false) setCheckedIds([])
          options.onSuccess?.(result)
          await load(true)
        } catch (err) {
          setNotice({
            kind: 'error',
            text: errorGuide(options.errorStep || '任务记录管理', err,
              options.saved || '正文、历史版本、学习成果和运行中的任务都没有改动',
              options.next || '可核对所选任务状态或稍后重试'),
          })
        } finally { setBusyKey('') }
      }
      const checkedTasks = tasks.filter(task => checkedIds.includes(task.id))
      const archiveSelected = () => {
        const ids = checkedTasks.filter(task => task.canArchive !== false).map(task => task.id)
        if (ids.length === 0) {
          setNotice({ kind: 'error', text: '所选任务中没有可归档的记录，或它们正在运行、已暂停、等待处理而受保护。' })
          return
        }
        runRecordAction('record:archive', () => call('archiveTasks', {
          ids, categoryId: archiveTargetCategory || '',
        }), res => `已归档 ${res?.count ?? ids.length} 条任务记录，可在“已归档”中查看。`)
      }
      const unarchiveSelected = () => {
        const ids = checkedTasks.filter(task => task.archived === true).map(task => task.id)
        if (ids.length === 0) {
          setNotice({ kind: 'error', text: '所选任务中没有已归档的记录。' })
          return
        }
        runRecordAction('record:unarchive', () => call('unarchiveTasks', { ids }),
          res => `已取消归档 ${res?.count ?? ids.length} 条任务记录。`)
      }
      const deleteSelected = () => {
        const ids = checkedTasks.filter(task => task.canDelete !== false).map(task => task.id)
        if (ids.length === 0) {
          setNotice({ kind: 'error', text: '所选任务正在运行、已暂停或等待处理，受保护，不能删除记录。' })
          return
        }
        if (!confirmTaskAction(`确认永久删除选中的 ${ids.length} 条任务记录？只删除任务中心的记录，不会删除正文、历史版本、学习成果或运行中的任务文件；删除后刷新或重启也不会重新出现。`)) return
        runRecordAction('record:delete', () => call('deleteTasks', { ids }),
          res => `已永久删除 ${res?.count ?? ids.length} 条任务记录（正文、版本和学习成果保留）。`)
      }
      const archiveCompleted = () => {
        runRecordAction('record:archive-done', () => call('archiveCompletedTasks', {
          ...(workId ? { workId } : {}),
          ...(kind !== 'all' ? { kind } : {}),
          categoryId: archiveTargetCategory || '',
        }), res => (res?.count ? `已归档 ${res.count} 条已完成任务。` : '当前范围内没有可归档的已完成任务。'))
      }
      const archiveOne = task => runRecordAction(`record:archive:${task.id}`, () => call('archiveTasks', {
        ids: [task.id], categoryId: archiveTargetCategory || '',
      }), '已归档 1 条任务记录。')
      const unarchiveOne = task => runRecordAction(`record:unarchive:${task.id}`, () => call('unarchiveTasks', {
        ids: [task.id],
      }), '已取消归档 1 条任务记录。')
      const deleteOne = task => {
        if (!confirmTaskAction(`确认永久删除任务记录“${task.title}”？只删除任务中心的记录，不会删除正文、历史版本、学习成果或运行中的任务文件；删除后刷新或重启也不会重新出现。`)) return
        runRecordAction(`record:delete:${task.id}`, () => call('deleteTasks', { ids: [task.id] }),
          '已永久删除 1 条任务记录（正文、版本和学习成果保留）。')
      }
      const createCategoryAction = () => {
        const name = newCategoryName.trim()
        if (!name) {
          setNotice({ kind: 'error', text: '请先填写归档分类名称。' })
          return
        }
        runRecordAction('category:create', () => call('createTaskCategory', { name }),
          res => `已新建归档分类“${res?.category?.name || name}”。`, {
            clearSelection: false,
            errorStep: '归档分类操作',
            saved: '归档任务与正文数据没有改动',
            onSuccess: () => setNewCategoryName(''),
          })
      }
      const startRenameCategory = category => {
        setEditingCategoryId(category.id)
        setEditingCategoryName(category.name)
      }
      const cancelRenameCategory = () => {
        setEditingCategoryId('')
        setEditingCategoryName('')
      }
      const saveRenameCategory = category => {
        const name = editingCategoryName.trim()
        if (!name) {
          setNotice({ kind: 'error', text: '分类名称不能为空。' })
          return
        }
        runRecordAction(`category:rename:${category.id}`, () => call('renameTaskCategory', {
          id: category.id, name,
        }), res => `已重命名为“${res?.category?.name || name}”。`, {
          clearSelection: false,
          errorStep: '归档分类操作',
          saved: '归档任务与正文数据没有改动',
          onSuccess: cancelRenameCategory,
        })
      }
      const deleteCategoryAction = category => {
        if (!confirmTaskAction(`删除归档分类“${category.name}”？其中的归档任务会移到“未分类”，任务记录本身保留。`)) return
        runRecordAction(`category:delete:${category.id}`, () => call('deleteTaskCategory', {
          id: category.id,
        }), res => `已删除分类，${res?.moved || 0} 条归档任务移到未分类。`, {
          clearSelection: false,
          errorStep: '归档分类操作',
          saved: '归档任务与正文数据没有改动',
          onSuccess: () => {
            if (archiveCategory === category.id) setArchiveCategory('all')
          },
        })
      }

      const artifactOptionsOf = task => {
        if (!task) return []
        const items = []
    if (task.partialDraft) items.push({ id: 'partial', label: `查看残稿 ${nwVersionDisplayName(task.partialDraft.versionId, task.partialDraft.version || null)}`, artifact: task.partialDraft })
    if (task.savedDraft) items.push({ id: 'saved', label: `查看已保存稿 ${nwVersionDisplayName(task.savedDraft.versionId, task.savedDraft.version || null)}`, artifact: task.savedDraft })
        if (task.trialId) items.push({ id: 'trial', label: '查看试写' })
        if (task.kind === 'generate' && ['queued', 'running'].includes(task.status) && !task.trialId) items.push({ id: 'live', label: '实时预览' })
        if (task.kind === 'batch' && task.chapterId && !task.partialDraft && !task.savedDraft) items.push({ id: 'chapter', label: '查看当前章' })
        return items
      }
      const options = artifactOptionsOf(selected)
      const activeChoice = options.find(item => item.id === previewChoice)?.id || options[0]?.id || ''
      const batchRangeText = task => {
        const rows = Array.isArray(task?.chapters) ? task.chapters : []
        const label = id => {
          if (!id) return '?'
          const found = rows.find(row => row.chapterId === id)
          return (found && found.title) || NW_CHAPTER_PENDING_TEXT
        }
        return `${label(task?.range?.startChapterId)}–${label(task?.range?.endChapterId)}`
      }
      useEffect(() => {
        if (!selected || !activeChoice) { setPreview(null); return undefined }
        let cancelled = false
        ;(async () => {
          setPreview({ loading: true, label: '', text: '', error: '' })
          try {
            if (activeChoice === 'trial') {
              const res = await call('getTrial', { workId: selected.workId, trialId: selected.trialId })
              if (!cancelled) setPreview({ loading: false, label: '试写', text: res?.trial?.text || res?.trial?.textPreview || '', error: '' })
            } else if (activeChoice === 'live') {
              const res = await call('getJob', { workId: selected.workId, jobId: selected.taskId })
              if (!cancelled) setPreview({ loading: false, label: '实时预览（最多前 2000 字）', text: res?.job?.textPreview || '', error: '' })
            } else {
              const artifact = options.find(item => item.id === activeChoice)?.artifact
              const chapterId = artifact?.chapterId || selected.chapterId
              if (!chapterId) { if (!cancelled) setPreview(null); return }
              const versionId = artifact?.versionId
              const res = await call('getChapter', { workId: selected.workId, chapterId, ...(versionId ? { versionId } : {}) })
              if (!cancelled) setPreview({
                loading: false,
        label: artifact ? `${artifact.complete ? '已保存稿' : '残稿'} ${nwVersionDisplayName(artifact.versionId, artifact.version || null)}` : '当前章',
                text: res?.text || '', error: '',
              })
            }
          } catch (err) {
            if (!cancelled) setPreview({ loading: false, label: '', text: '', error: messageOf(err, '读取稿子失败。') })
          }
        })()
        return () => { cancelled = true }
      }, [selected?.id, selected?.artifactKey, activeChoice, selected?.workId, selected?.chapterId, selected?.taskId, selected?.trialId])

      const renderModelUsage = task => {
        const info = modelUsageLines(task.modelUsage)
        const requested = requestedModelLine(task.actual, task.hostActualModel)
        return h('div', { className: 'nw-section-block nw-stack-sm' },
          h('div', { className: 'nw-section-title' }, '模型与用量'),
          requested
            ? h('div', { className: 'nw-small', title: '“已请求”仅表示发给适配层的模型，不代表宿主确认的实际服务端型号。' }, `最近请求：${requested}`)
            : h('div', { className: 'nw-muted nw-small' }, '没有返回已请求模型信息。'),
          info.buckets.length ? h('div', { className: 'nw-stack-sm', style: { gap: 2 } },
            info.buckets.map(bucket => h('div', { key: bucket.key, className: 'nw-small' }, `${bucket.label}：${bucket.text}`))) : null,
          info.notes.map((line, index) => h('div', { key: `usage-note-${index}`, className: 'nw-small' }, line)),
          h('div', { className: 'nw-muted nw-small' }, info.cost),
          !task.modelUsage && task.usage ? h('div', { className: 'nw-muted nw-small' }, usageLine(task.usage, '旧版汇总用量')) : null)
      }
      const attemptStatusText = status => status === 'done' ? '成功' : status === 'running' ? '调用中' : status === 'cancelled' ? '已停止' : status === 'failed' ? '失败' : (status || '状态未知')
      const attemptReasonText = reason => {
        if (!reason || typeof reason !== 'object') return ''
        const pieces = []
        if (reason.message) pieces.push(reason.message)
        if (reason.code) pieces.push(`代码 ${reason.code}`)
        if (reason.llmCode) pieces.push(`LLM ${reason.llmCode}`)
        if (reason.status) pieces.push(`HTTP ${reason.status}`)
        return pieces.join(' · ')
      }
      const renderAttempt = (attempt, index) => {
        const requested = attempt.requested && typeof attempt.requested === 'object' ? attempt.requested : {}
        const reqProvider = requested.provider || attempt.provider || '?'
        const reqModel = requested.model || attempt.model || '?'
        const source = attempt.source || requested.source || ''
        const hostLine = attempt.hostActualModel
          ? `宿主确认实际模型：${hostModelText(attempt.hostActualModel)}`
          : '实际服务端型号：未由宿主确认'
        const from = attempt.fallbackFrom && typeof attempt.fallbackFrom === 'object'
          ? `${attempt.fallbackFrom.provider || '?'}/${attempt.fallbackFrom.model || '?'}` : ''
        const fallbackText = attempt.fallback || attempt.role === 'fallback'
          ? `备用尝试${from ? `（来自 ${from}）` : ''}` : ''
        const fallbackReason = attemptReasonText(attempt.fallbackReason)
        const errorText = attemptReasonText(attempt.error)
        return h('div', { key: `${attempt.index ?? index}-${attempt.role || ''}-${attempt.requestId || index}`, className: 'nw-small', style: { padding: '4px 0', borderTop: '1px solid var(--nw-line)' } },
          h('div', null, `第 ${attempt.index ?? index + 1} 次 · ${modelRoleText(attempt.role)} · ${attemptStatusText(attempt.status)} · 请求 ${reqProvider}/${reqModel} · 来源 ${modelSourceText(source)}`),
          h('div', { className: 'nw-muted' }, hostLine),
          fallbackText ? h('div', null, `备用：${fallbackText}${fallbackReason ? ` · 备用原因：${fallbackReason}` : ''}`) : (fallbackReason ? h('div', null, `备用原因：${fallbackReason}`) : null),
          errorText ? h('div', { style: { color: 'var(--nw-error)' } }, `错误：${errorText}`) : null,
          h('div', { className: 'nw-muted' }, attemptUsageText(attempt)))
      }

      const renderDetail = task => {
        if (!task) return h('div', { className: 'nw-muted' }, '选择左侧任务查看当前章节、进度、失败原因与已保存稿。')
        const controls = task.controls || []
        const stepNames = { write: '正文生成', review: '审稿修订', memory: '记忆维护' }
        const specialTask = task.kind === 'analysis' && (task.analysisRequest?.scope === 'special' || String(task.taskId || '').startsWith('sjob_'))
        const taskTitle = specialTask && !String(task.title || '').includes('专项') ? `专项学习 · ${task.title || '未命名目标'}` : task.title
        return h(React.Fragment, null,
          h('div', { className: 'nw-row-between' },
            h('div', { style: { minWidth: 0 } },
              h('div', { className: 'nw-row' },
                h('span', { className: `nw-tag ${task.bucket === 'failed' ? 'nw-tag-error' : task.bucket === 'running' ? 'nw-tag-accent' : ''}` }, task.statusLabel),
                h('span', { className: 'nw-tag' }, task.kindLabel),
                specialTask ? h('span', { className: 'nw-tag nw-tag-accent' }, '专项学习') : null,
                task.archived ? h('span', { className: 'nw-tag nw-tag-accent' }, `已归档${task.archiveCategoryName ? ` · ${task.archiveCategoryName}` : ' · 未分类'}`) : null,
                h('span', { className: 'nw-muted nw-small' }, task.workTitle)),
              h('h2', { className: 'nw-task-detail-title' }, taskTitle),
              h('div', { className: 'nw-muted nw-small' }, `${task.chapterId ? (task.chapterTitle || NW_CHAPTER_PENDING_TEXT) : '作品级任务'} · 更新于 ${fmtTime(task.updatedAt) || '—'}`)),
            h('button', {
              type: 'button', className: 'nw-btn nw-btn-primary',
              disabled: busyKey.startsWith(`${task.id}:`),
              onClick: () => onOpenTask(task, task.savedDraft?.versionId || task.partialDraft?.versionId || undefined),
            }, task.chapterId ? '去正文' : '打开作品')),
          h('div', { className: 'nw-task-stage' },
            h('div', { className: 'nw-row-between' },
              h('span', { className: 'nw-small' }, `当前阶段：${task.stageLabel}`),
              h('span', { className: 'nw-muted nw-small' }, task.progress?.label || '')),
            task.progress ? h('div', {
              className: 'nw-progress', role: 'progressbar', 'aria-label': '任务进度',
              'aria-valuemin': 0, 'aria-valuemax': 100,
              ...(Number.isFinite(task.progress.percent) ? { 'aria-valuenow': task.progress.percent } : {}),
            }, h('div', {
              className: `nw-progress-fill ${Number.isFinite(task.progress.percent) ? '' : 'indeterminate'}`,
              style: { width: `${Number.isFinite(task.progress.percent) ? task.progress.percent : 36}%` },
            })) : null),
          task.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' },
            h('div', null, `${task.error.step ? `失败步骤：${stepNames[task.error.step] || task.error.step} · ` : ''}${task.error.message}`),
            task.error.code ? h('div', { className: 'nw-small' }, `错误代码：${task.error.code}${task.error.status ? ` · HTTP ${task.error.status}` : ''}`) : null,
              task.partialDraft ? h('div', { className: 'nw-small' }, `已输出内容保留为残稿（${nwVersionDisplayName(task.partialDraft.versionId, task.partialDraft.version || null)}），可在下方查看并回到正文继续写。`) : null,
              task.savedDraft && task.bucket === 'failed' ? h('div', { className: 'nw-small' }, `已保存稿（${nwVersionDisplayName(task.savedDraft.versionId, task.savedDraft.version || null)}）仍保留。`) : null) : null,
          task.kind === 'analysis' && task.failedChapters?.length ? h('div', { className: 'nw-section-block nw-stack-sm' },
            h('div', { className: 'nw-section-title' }, '失败章节'),
              task.failedChapters.map(row => h('div', { key: row.chapterId, className: 'nw-small' }, `${row.title || NW_CHAPTER_PENDING_TEXT}${row.error?.message ? `：${row.error.message}` : ''}`))) : null,
          task.kind === 'batch' && task.chapters?.length ? h('details', { className: 'nw-details' },
            h('summary', null, `批次章节（${task.chapters.length}）· 批准范围 ${batchRangeText(task)}`),
            h('div', { className: 'nw-details-body' }, task.chapters.map(chapter => h('div', {
              key: chapter.chapterId, className: 'nw-small', style: { padding: '2px 0' },
        }, `${chapter.title || NW_CHAPTER_PENDING_TEXT} · ${chapter.status}${chapter.writeStatus === 'done' ? ' · 正文已保存' : ''}${chapter.error?.message ? ` · ${chapter.error.message}` : ''}`)))) : null,
          renderModelUsage(task),
          task.kind === 'analysis' ? h('div', { className: 'nw-muted nw-small' }, `已保存 ${task.savedCount || 0} 章分析结果${task.summaryGenerated ? '，学习笔记已汇总' : ''}。`) : null,
          task.attempts?.length ? h('details', { className: 'nw-details' },
            h('summary', null, `模型尝试（${task.attempts.length}）`),
            h('div', { className: 'nw-details-body' }, task.attempts.map(renderAttempt))) : null,
          h('div', { className: 'nw-row' },
            controls.length ? controls.map((action, index) => h('button', {
              key: `${action.id}-${action.target || ''}-${index}`, type: 'button',
              className: `nw-btn nw-btn-small ${action.danger ? 'nw-btn-danger' : (index === 0 ? 'nw-btn-primary' : '')}`,
              disabled: busyKey.startsWith(`${task.id}:`),
              onClick: () => invoke(task, action),
            }, busyKey === `${task.id}:${action.id}:${action.target || ''}` ? '处理中…' : action.label))
              : h('span', { className: 'nw-muted nw-small' }, '当前没有可执行操作；可回正文查看。')),
          h('div', { className: 'nw-row', role: 'group', 'aria-label': '任务记录操作' },
            task.archived
              ? h('button', {
                  type: 'button', className: 'nw-btn nw-btn-small',
                  disabled: Boolean(busyKey),
                  onClick: () => unarchiveOne(task),
                }, busyKey === `record:unarchive:${task.id}` ? '处理中…' : '取消归档')
              : h('button', {
                  type: 'button', className: 'nw-btn nw-btn-small',
                  disabled: Boolean(busyKey) || task.canArchive === false,
                  title: task.protectedReason || '',
                  onClick: () => archiveOne(task),
                }, busyKey === `record:archive:${task.id}` ? '处理中…' : '归档'),
            h('button', {
              type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger',
              disabled: Boolean(busyKey) || task.canDelete === false,
              title: task.protectedReason || '',
              onClick: () => deleteOne(task),
            }, busyKey === `record:delete:${task.id}` ? '处理中…' : '永久删除记录')),
          task.protectedReason ? h('div', { className: 'nw-muted nw-small' }, `受保护：${task.protectedReason}。`) : null,
          selected?.id === task.id && options.length ? h('div', { className: 'nw-stack-sm' },
            h('div', { className: 'nw-row' },
              h('span', { className: 'nw-section-title' }, '稿件与内容'),
              options.map(item => h('button', {
                key: item.id, type: 'button',
                className: `nw-btn nw-btn-small ${activeChoice === item.id ? 'nw-btn-primary' : ''}`,
                onClick: () => setPreviewChoice(item.id),
              }, item.label)),
              task.partialDraft ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => onOpenTask(task, task.partialDraft.versionId) }, '在正文继续写') : null),
            preview?.loading ? h('div', { className: 'nw-muted nw-small' }, '正在读取稿件…')
              : preview?.error ? h('div', { className: 'nw-alert nw-alert-warn' }, `读取稿件失败：${preview.error}`)
                : preview ? h('div', null,
                  h('div', { className: 'nw-muted nw-small', style: { marginBottom: 4 } }, preview.label),
                  h('div', { className: 'nw-task-preview' }, preview.text || '（没有可显示的文字）')) : null) : null,
          h('div', { className: 'nw-muted nw-small' }, '操作只在你点击后发出，不会自动重试或定时启动。'))
      }

      const statusChips = [['all', '全部'], ['running', '进行中'], ['failed', '失败待处理'], ['paused', '已暂停'], ['done', '已完成']]
      const kindChips = [['all', '全部类型'], ['generate', '写作'], ['batch', '连写'], ['analysis', '拆书/学习'], ['review', '审稿'], ['practice', '自愿练习'], ['memory', '记忆']]
      const archiveScopeChips = [['active', '未归档'], ['archived', '已归档'], ['all', '全部记录']]
      const archiveScopeCount = key => key === 'active'
        ? data.archive?.counts?.active
        : key === 'archived' ? data.archive?.counts?.archived : data.archive?.counts?.all
      const pageSelectableIds = tasks.filter(selectableTask).map(task => task.id)
      const pageAllChecked = pageSelectableIds.length > 0 && pageSelectableIds.every(id => checkedIds.includes(id))
      return h('div', { className: 'nw-home-inner nw-task-page' },
        h(Notice, { notice, onDismiss: () => setNotice(null) }),
        h('div', { className: 'nw-home-heading' },
          h('div', null,
            h('h1', { className: 'nw-home-title' }, '任务中心'),
            h('div', { className: 'nw-home-sub' }, '查看写作、连写、拆书、审稿与练习任务进度，归档或清理任务记录。')),
          h('div', { className: 'nw-home-actions' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: refreshing, onClick: () => load(true) }, refreshing ? '刷新中…' : '刷新'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onBack }, backLabel))),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
        data.warnings?.length ? h('details', { className: 'nw-details' },
          h('summary', null, `有 ${data.warnings.length} 个任务模块读取不完整（不影响正文与其他任务）`),
          h('div', { className: 'nw-details-body' }, data.warnings.map((warning, index) => h('div', { key: index }, `${warning.workTitle || warning.workId} · ${warning.module}：${warning.message}`)))) : null,
        h('div', { className: 'nw-studio-toolbar nw-task-toolbar' },
          field('作品范围', h('select', {
            className: 'nw-select', value: workId, 'aria-label': '选择作品范围',
            onChange: event => { setSelectedId(''); setCheckedIds([]); setWorkId(event.target.value) },
          }, h('option', { value: '' }, `全部作品（${(works || []).length}）`),
          (works || []).map(work => h('option', { key: work.id, value: work.id }, work.title || work.id)))),
          h('div', { className: 'nw-row', role: 'group', 'aria-label': '按任务类型筛选' },
            kindChips.map(([key, label]) => h('button', {
              key, type: 'button', className: 'nw-chip', 'aria-pressed': kind === key,
              onClick: () => { setSelectedId(''); setCheckedIds([]); setKind(key) },
            }, label)))),
        h('div', { className: 'nw-row', role: 'group', 'aria-label': '按任务状态筛选' },
          statusChips.map(([key, label]) => h('button', {
            key, type: 'button', className: 'nw-chip', 'aria-pressed': status === key,
            onClick: () => { setCheckedIds([]); setStatus(key) },
          }, `${label}${data.counts?.[key] !== undefined ? ` ${data.counts[key]}` : ''}`)),
          h('span', { className: 'nw-spacer' }),
          h('span', { className: 'nw-muted nw-small' }, `当前筛选 ${data.total ?? tasks.length} 条 · 已显示 ${tasks.length} 条`)),
        h('div', { className: 'nw-row', role: 'group', 'aria-label': '归档范围与分类' },
          archiveScopeChips.map(([key, label]) => {
            const count = archiveScopeCount(key)
            return h('button', {
              key, type: 'button', className: 'nw-chip', 'aria-pressed': archiveScope === key,
              onClick: () => {
                setSelectedId('')
                setCheckedIds([])
                setArchiveCategory('all')
                setArchiveScope(key)
              },
            }, `${label}${Number.isFinite(count) ? ` ${count}` : ''}`)
          }),
          archiveScope !== 'active' ? field('归档分类', h('select', {
            className: 'nw-select', value: archiveCategory, 'aria-label': '按归档分类筛选',
            onChange: event => { setArchiveCategory(event.target.value); setCheckedIds([]) },
          }, h('option', { value: 'all' }, '全部归档分类'),
          h('option', { value: 'uncategorized' }, '未分类'),
          categories.map(category => h('option', { key: category.id, value: category.id }, category.name)))) : null),
        h('div', { className: 'nw-row nw-task-actions', role: 'group', 'aria-label': '任务记录管理' },
          h('button', {
            type: 'button', className: 'nw-btn nw-btn-small',
            disabled: loading || pageSelectableIds.length === 0,
            onClick: togglePageChecked,
          }, pageAllChecked ? '取消全选本页' : '全选本页'),
          h('span', { className: 'nw-muted nw-small' }, checkedIds.length ? `已选 ${checkedIds.length} 项` : '勾选任务后可批量归档或清理记录'),
          field('归档到', h('select', {
            className: 'nw-select', 'aria-label': '归档目标分类', value: archiveTargetCategory,
            onChange: event => setArchiveTargetCategory(event.target.value),
          }, h('option', { value: '' }, '未分类'),
          categories.map(category => h('option', { key: category.id, value: category.id }, category.name)))),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busyKey) || checkedIds.length === 0, onClick: archiveSelected },
            busyKey === 'record:archive' ? '归档中…' : (archiveScope === 'archived' ? '移入所选分类' : '归档所选')),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busyKey) || checkedIds.length === 0, onClick: unarchiveSelected },
            busyKey === 'record:unarchive' ? '处理中…' : '取消归档所选'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busyKey) || archiveScope === 'archived', onClick: archiveCompleted },
            busyKey === 'record:archive-done' ? '归档中…' : '一键归档已完成'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: Boolean(busyKey) || checkedIds.length === 0, onClick: deleteSelected },
            busyKey === 'record:delete' ? '删除中…' : '永久删除所选')),
        h('details', { className: 'nw-details' },
          h('summary', null, `归档分类管理（${categories.length}）`),
          h('div', { className: 'nw-details-body nw-stack-sm' },
            categories.length
              ? categories.map(category => h('div', { key: category.id, className: 'nw-row' },
                  editingCategoryId === category.id
                    ? h(React.Fragment, null,
                        h('input', {
                          className: 'nw-input', value: editingCategoryName,
                          'aria-label': `重命名分类 ${category.name}`,
                          onChange: event => setEditingCategoryName(event.target.value),
                        }),
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: Boolean(busyKey), onClick: () => saveRenameCategory(category) }, '保存'),
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: cancelRenameCategory }, '取消'))
                    : h(React.Fragment, null,
                        h('span', null, category.name),
                        h('span', { className: 'nw-spacer' }),
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busyKey), onClick: () => startRenameCategory(category) }, '重命名'),
                        h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: Boolean(busyKey), onClick: () => deleteCategoryAction(category) }, '删除分类'))))
              : h('div', { className: 'nw-muted nw-small' }, '还没有自定义归档分类；归档时可先选择“未分类”，之后也可把任务移入新分类。'),
            h('div', { className: 'nw-row' },
              h('input', {
                className: 'nw-input', placeholder: '新分类名称', 'aria-label': '新分类名称',
                value: newCategoryName, onChange: event => setNewCategoryName(event.target.value),
              }),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: Boolean(busyKey) || !newCategoryName.trim(), onClick: createCategoryAction }, '新建分类')))),
        loading ? h('div', { className: 'nw-muted', role: 'status' }, '正在读取任务…') : null,
        !loading && tasks.length === 0 ? h('div', { className: 'nw-empty-home' },
          h('div', { className: 'nw-card-title' }, '这里暂时没有符合条件的任务'),
          h('div', { className: 'nw-muted' }, '任务开始后会显示进度、失败原因和已保存稿。'),
          h('div', { className: 'nw-home-actions' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', onClick: () => { setStatus('all'); setKind('all'); setWorkId(''); setArchiveScope('active'); setArchiveCategory('all'); setCheckedIds([]) } }, '查看全部任务'),
            h('button', { type: 'button', className: 'nw-btn', onClick: onBack }, backLabel))) : null,
        !loading && tasks.length > 0 ? h('div', { className: 'nw-task-grid' },
          h('div', { className: 'nw-task-list', role: 'list', 'aria-label': '任务列表' }, tasks.map(task => {
            const isSelected = task.id === selectedId
            const isChecked = checkedIds.includes(task.id)
            const specialTask = task.kind === 'analysis' && (task.analysisRequest?.scope === 'special' || String(task.taskId || '').startsWith('sjob_'))
            const taskTitle = specialTask && !String(task.title || '').includes('专项') ? `专项学习 · ${task.title || '未命名目标'}` : task.title
            return h('div', { key: task.id, className: 'nw-task-card-row', role: 'listitem' },
              h('input', {
                type: 'checkbox', className: 'nw-task-check',
                checked: isChecked,
                disabled: task.canDelete === false,
                title: task.protectedReason || '选择任务记录',
                'aria-label': `选择任务记录 ${taskTitle}`,
                onChange: event => toggleChecked(task.id, event.target.checked),
              }),
              h('button', {
                type: 'button', className: 'nw-task-card', 'aria-pressed': isSelected,
                onClick: () => setSelectedId(task.id),
              },
              h('div', { className: 'nw-row-between' },
                h('div', { className: 'nw-row' },
                  h('span', { className: `nw-tag ${task.bucket === 'failed' ? 'nw-tag-error' : task.bucket === 'running' ? 'nw-tag-accent' : ''}` }, task.statusLabel),
                  h('span', { className: 'nw-tag' }, task.kindLabel),
                  specialTask ? h('span', { className: 'nw-tag nw-tag-accent' }, '专项学习') : null,
                  task.archived ? h('span', { className: 'nw-tag nw-tag-accent' }, '已归档') : null),
                h('span', { className: 'nw-muted nw-small' }, fmtTime(task.updatedAt))),
              h('div', { className: 'nw-task-card-title' }, taskTitle),
              h('div', { className: 'nw-muted nw-small' }, `${task.workTitle}${task.chapterId && task.chapterTitle && !task.title.includes(task.chapterTitle) ? ` · ${task.chapterTitle}` : ''}`),
              h('div', { className: 'nw-small' }, `${task.stageLabel} · ${task.progress?.label || ''}`),
              task.archived ? h('div', { className: 'nw-muted nw-small' }, `归档分类：${task.archiveCategoryName || '未分类'}`) : null,
              task.bucket === 'running' ? h('div', { className: 'nw-progress' },
                h('div', {
                  className: `nw-progress-fill ${Number.isFinite(task.progress?.percent) ? '' : 'indeterminate'}`,
                  style: { width: `${Number.isFinite(task.progress?.percent) ? task.progress.percent : 36}%` },
                })) : null,
              task.protectedReason ? h('div', { className: 'nw-muted nw-small' }, `受保护：${task.protectedReason}`) : null,
              task.error ? h('div', { className: 'nw-task-card-error' }, `失败：${task.error.message}`) : null))
          }),
          (data.hasMore || data.truncated) ? h('div', { className: 'nw-row nw-task-pager' },
            h('span', { className: 'nw-muted nw-small' }, `已显示 ${tasks.length} / ${data.total ?? tasks.length} 条`),
            h('span', { className: 'nw-spacer' }),
            h('button', {
              type: 'button', className: 'nw-btn nw-btn-small',
              disabled: loadingMore,
              onClick: () => load(true, { append: true }),
            }, loadingMore ? '加载中…' : '加载更多')) : null),
          h('aside', { className: 'nw-task-detail', 'aria-label': '任务详情' }, renderDetail(selected))) : null)
    }
