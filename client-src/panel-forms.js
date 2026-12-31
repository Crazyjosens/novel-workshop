
    // ---------- Dialogs / forms ----------

    function NewWorkForm({ call, onCreated, onCancel }) {
      const [title, setTitle] = useState('')
      const [author, setAuthor] = useState('')
      const [requirements, setRequirements] = useState('')
      const [notes, setNotes] = useState('')
      const [chapterTitle, setChapterTitle] = useState('第1章')
      const [goal, setGoal] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const submit = async event => {
        event.preventDefault()
        if (!title.trim()) { setError('请填写书名。'); return }
        setBusy(true); setError('')
        try {
          const bundle = await call('createWork', {
            title, author, storyRequirements: requirements, notes, firstChapterTitle: chapterTitle, goal,
          })
          await onCreated(bundle)
        } catch (err) { setError(errorGuide('新建作品', err, '表单里已填的内容还在', '请检查后重新点“创建并打开”')) } finally { setBusy(false) }
      }
      return h('form', { className: 'nw-dialog', onSubmit: submit },
        h('h3', { className: 'nw-card-title' }, '新建原创作品'),
          h('div', { className: 'nw-muted' }, '先写下简单的故事要求即可；设定、章节目标与稿件会自动保存。'),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
        field('书名 *', h('input', { className: 'nw-input', value: title, onChange: e => setTitle(e.target.value), placeholder: '例如：灯塔小店的一夜', maxLength: 120 })),
        field('作者', h('input', { className: 'nw-input', value: author, onChange: e => setAuthor(e.target.value), placeholder: '可留空', maxLength: 80 })),
        field('故事要求 / 灵感', h('textarea', { className: 'nw-textarea', rows: 5, value: requirements, onChange: e => setRequirements(e.target.value), placeholder: '题材、人物关系、氛围、想看到的情节，或只写一句灵感。' })),
        field('作品资料 / 补充设定', h('textarea', { className: 'nw-textarea', rows: 3, value: notes, onChange: e => setNotes(e.target.value), placeholder: '可留空；之后可在“作品资料”继续编辑。' })),
        h('div', { className: 'nw-row' },
          h('div', { style: { flex: '1 1 120px' } }, field('首章标题', h('input', { className: 'nw-input', value: chapterTitle, onChange: e => setChapterTitle(e.target.value), maxLength: 120 }))),
          h('div', { style: { flex: '1 1 160px' } }, field('首章目标（可空）', h('input', { className: 'nw-input', value: goal, onChange: e => setGoal(e.target.value), placeholder: '一句话即可', maxLength: 200 })))),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: onCancel }, '取消'),
          h('button', { type: 'submit', className: 'nw-btn nw-btn-primary', disabled: busy }, busy ? '正在创建…' : '创建并打开')))
    }

    function ImportWorkForm({ call, defaultPurpose = 'both', initialFiles = null, onChanged, onOpen, onLearn, onCancel }) {
      const [items, setItems] = useState([])
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [result, setResult] = useState(null)
      const [dragging, setDragging] = useState(false)
      const [adv, setAdv] = useState({
        mode: 'paste', title: '', author: '', path: '', text: '', format: 'auto', encoding: 'auto',
        requirements: '', notes: '', purpose: defaultPurpose, busy: false, error: '',
      })
      const fileRef = useRef(null)
      const keyRef = useRef(0)
      const initialLoadedRef = useRef(false)

      const nextKey = () => `import-${Date.now()}-${keyRef.current++}`
      const setAdvField = (key, value) => setAdv(prev => ({ ...prev, [key]: value }))
      const updateItem = (key, patch) => setItems(prev => prev.map(item => item.key === key ? { ...item, ...patch } : item))

      async function addFiles(fileList) {
        const incoming = Array.from(fileList || [])
        if (incoming.length === 0) return
        setResult(null)
        setError('')
        const next = []
        for (const file of incoming) {
          const fileName = String(file?.name || '未命名文件')
          const base = {
            key: nextKey(), fileName, bytes: Number(file?.size) || 0, contentBase64: '',
            status: 'probing', error: '', correctionError: '', preview: null,
            title: fileName.replace(/\.[^.]+$/, '').trim() || '未命名作品', author: '',
            purpose: defaultPurpose, markedText: '',
          }
          if (!/\.(txt|md|markdown|docx|epub)$/i.test(fileName)) {
            next.push({ ...base, status: 'error', error: '目前只支持导入 TXT / Markdown / DOCX / EPUB 文件。' })
            continue
          }
          if ((Number(file?.size) || 0) > 64 * 1024 * 1024) {
            next.push({ ...base, status: 'error', error: '文件超过 64 MB，无法导入；大文件可在高级选项用本地路径导入。' })
            continue
          }
          try {
            const contentBase64 = await readFileBase64(file)
            next.push({ ...base, contentBase64 })
          } catch (err) {
            next.push({ ...base, status: 'error', error: errorGuide('读取文件', err, '这个文件还没有加入导入列表，其他文件不受影响', '可重新选择该文件，或换一个文件再试') })
          }
        }
        setItems(prev => [...prev, ...next])
        const probing = next.filter(item => item.status === 'probing')
        if (probing.length === 0) return
        try {
          const value = await call('previewImports', {
            files: probing.map(item => ({ fileName: item.fileName, contentBase64: item.contentBase64 })),
          })
          const results = Array.isArray(value?.results) ? value.results : []
          const updates = new Map()
          for (const entry of results) {
            const item = probing[Number(entry.index)]
            if (!item) continue
            if (entry.ok) {
              const preview = entry.preview || {}
              updates.set(item.key, {
                status: 'ready', preview,
                title: item.title || preview.title || item.title,
                author: item.author || preview.author || '',
                markedText: preview.markedText || '',
              })
            } else {
              updates.set(item.key, { status: 'error', error: entry.error?.message || '无法识别这个文件。' })
            }
          }
          for (const item of probing) {
            if (!updates.has(item.key)) updates.set(item.key, { status: 'error', error: '预览没有返回这个文件的结果。' })
          }
          setItems(prev => prev.map(item => updates.has(item.key) ? { ...item, ...updates.get(item.key) } : item))
        } catch (err) {
          const keys = new Set(probing.map(item => item.key))
          setItems(prev => prev.map(item => keys.has(item.key) ? { ...item, status: 'error', error: errorGuide('预览文件', err, '文件还没有导入，未创建作品', '可移除后重新选择，或检查文件格式') } : item))
        }
      }

      useEffect(() => {
        if (initialFiles && initialFiles.length > 0 && !initialLoadedRef.current) {
          initialLoadedRef.current = true
          addFiles(initialFiles)
        }
      }, [])

      const removeItem = key => setItems(prev => prev.filter(item => item.key !== key))

      const reparseItem = async item => {
        if (!item || item.status !== 'ready' || !item.contentBase64) return
        setError('')
        setItems(prev => prev.map(current => current.key === item.key ? { ...current, status: 'reparsing', correctionError: '' } : current))
        try {
          const preview = await call('previewImport', {
            fileName: item.fileName,
            contentBase64: item.contentBase64,
            markedText: item.markedText,
          })
          setItems(prev => prev.map(current => current.key === item.key ? {
            ...current,
            status: 'ready',
            preview,
            title: current.title.trim() || preview.title || current.title,
            markedText: preview.markedText || current.markedText,
            correctionError: '',
          } : current))
        } catch (err) {
          setItems(prev => prev.map(current => current.key === item.key ? {
            ...current, status: 'ready', correctionError: errorGuide('应用分章标记', err, '原文件内容和上一次预览仍在', '可修正标记后重试'),
          } : current))
        }
      }

      const confirmImport = async () => {
        if (busy) return
        const ready = items.filter(item => item.status === 'ready' && item.preview)
        if (ready.length === 0) { setError('当前没有可导入的文件；请先选好 TXT / Markdown / DOCX / EPUB 文件。'); return }
        if (ready.some(item => !item.title.trim())) { setError('请为每个可导入的文件填写书名。'); return }
        setBusy(true)
        setError('')
        try {
          const value = await call('importWorks', {
            files: ready.map(item => ({
              fileName: item.fileName,
              contentBase64: item.contentBase64,
              title: item.title.trim(),
              author: item.author.trim(),
              purpose: item.purpose,
              ...(item.markedText ? { markedText: item.markedText } : {}),
            })),
          })
          const serverResults = Array.isArray(value?.results) ? value.results : []
          const combined = []
          let readyIndex = 0
          for (const item of items) {
            if (item.status === 'ready' && item.preview) {
              const entry = serverResults[readyIndex] || {}
              readyIndex += 1
              if (entry.ok) {
                const work = entry.work || {
                  title: item.title.trim(),
                  purpose: item.purpose,
                  chapterCount: item.preview.chapters?.length || 0,
                }
                combined.push({
                  ok: true,
                  fileName: entry.fileName || item.fileName,
                  work,
                  chapterCount: entry.chapterCount ?? work.chapterCount ?? item.preview.chapters?.length ?? 0,
                  warnings: entry.warnings || [],
                })
              } else {
                combined.push({
                  ok: false, fileName: entry.fileName || item.fileName,
                  error: entry.error || { message: '导入服务没有返回这个文件的结果。' },
                })
              }
            } else {
              combined.push({
                ok: false, fileName: item.fileName,
                error: { message: item.error || '文件无法预览，未导入。' },
              })
            }
          }
          const successCount = combined.filter(item => item.ok).length
          setResult({ results: combined, successCount, failureCount: combined.length - successCount })
          if (successCount > 0) {
            try { await onChanged?.() } catch {}
          }
        } catch (err) {
          setError(errorGuide('批量导入', err, '已填写的书名与预览没有丢失，已成功导入的作品不受影响', '可检查文件后重新确认导入'))
        } finally { setBusy(false) }
      }

      const submitAdvanced = async event => {
        event.preventDefault()
        if (adv.busy) return
        if (!adv.title.trim()) { setAdv(prev => ({ ...prev, error: '请填写书名。' })); return }
        const payload = {
          title: adv.title,
          author: adv.author,
          storyRequirements: adv.requirements,
          notes: adv.notes,
          purpose: adv.purpose,
          ...(adv.format === 'auto' ? {} : { format: adv.format }),
          ...(adv.encoding === 'auto' ? {} : { encoding: adv.encoding }),
        }
        if (adv.mode === 'path') {
          if (!adv.path.trim()) { setAdv(prev => ({ ...prev, error: '请填写 TXT/MD/DOCX/EPUB 文件的本地路径，或切换到“粘贴文本”。' })); return }
          payload.path = adv.path.trim()
        } else {
          if (!adv.text.trim()) { setAdv(prev => ({ ...prev, error: '请粘贴要导入的原文。' })); return }
          payload.text = adv.text
          payload.fileName = 'paste.txt'
        }
        setAdv(prev => ({ ...prev, busy: true, error: '' }))
        try {
          const bundle = await call('importWork', payload)
          setAdv(prev => ({ ...prev, busy: false }))
          try { await onChanged?.() } catch {}
          if (bundle.work.purpose === 'learn' && onLearn) onLearn(bundle.work)
          else await onOpen?.(bundle.work.id)
        } catch (err) {
          setAdv(prev => ({ ...prev, busy: false, error: errorGuide('导入作品', err, '粘贴的文字或路径还在表单里，未创建作品', '检查后重新点“导入”') }))
        }
      }

      if (result) {
        return h('div', { className: 'nw-dialog nw-import-form' },
          h('h3', { className: 'nw-card-title' }, '导入结果'),
          h('div', { className: `nw-alert ${result.successCount > 0 ? 'nw-alert-success' : 'nw-alert-error'}`, role: 'status' },
            `已导入 ${result.successCount} 本${result.failureCount ? `，${result.failureCount} 本未导入` : ''}。原文与全文已独立保存；不会自动开始写作、原书分析或学习。`),
          h('div', { className: 'nw-list' }, result.results.map((entry, index) => entry.ok
            ? h('div', { key: `result-${index}`, className: 'nw-import-result-row' },
              h('div', { style: { minWidth: 0, flex: '1 1 220px' } },
                h('div', { className: 'nw-item-title' }, `${index + 1}. ${entry.work?.title || entry.fileName || '未命名作品'}`),
                h('div', { className: 'nw-muted nw-small' }, `${entry.fileName || ''} · ${entry.chapterCount || entry.work?.chapterCount || 0} 章${entry.warnings?.length ? ` · ${entry.warnings.length} 条提示` : ''}`),
                entry.warnings?.length ? h('div', { className: 'nw-muted nw-small' }, entry.warnings.join('；')) : null),
              purposeText(entry.work?.purpose) ? h('span', { className: 'nw-tag' }, purposeText(entry.work.purpose)) : null,
              entry.work?.id && onLearn && ['learn', 'both'].includes(entry.work.purpose)
                ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', onClick: () => onLearn(entry.work) }, '去学习') : null,
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => onOpen?.(entry.work.id) }, '打开'))
            : h('div', { key: `result-${index}`, className: 'nw-import-result-row nw-import-result-fail' },
              h('div', { style: { minWidth: 0, flex: '1 1 220px' } },
                h('div', { className: 'nw-item-title' }, `${index + 1}. ${entry.fileName || '未命名文件'}`),
                h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, entry.error?.message || '导入失败。')),
              h('span', { className: 'nw-tag nw-tag-error' }, '未导入')))),
          h('div', { className: 'nw-row' },
            result.successCount > 0 ? h('button', { type: 'button', className: 'nw-btn', onClick: () => { setResult(null); setItems([]); setError('') } }, '继续导入') : null,
            h('span', { className: 'nw-spacer' }),
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', onClick: () => onCancel?.() }, '完成')))
      }

      const readyCount = items.filter(item => item.status === 'ready').length

      const renderItem = (item, index) => {
        const preview = item.preview
        const isReady = item.status === 'ready'
        const isLoading = item.status === 'probing' || item.status === 'reparsing'
        return h('section', { key: item.key, className: 'nw-import-card' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-import-file', title: item.fileName }, `${index + 1}. ${item.fileName}`),
            h('div', { className: 'nw-row' },
              isReady ? h('span', { className: 'nw-tag nw-tag-accent' }, '已识别') : null,
              item.status === 'probing' ? h('span', { className: 'nw-tag' }, '识别中') : null,
              item.status === 'reparsing' ? h('span', { className: 'nw-tag' }, '重新识别中') : null,
              item.status === 'error' ? h('span', { className: 'nw-tag nw-tag-error' }, '无法导入') : null,
              h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', disabled: busy, onClick: () => removeItem(item.key) }, '移除'))),
          item.status === 'error' ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, item.error || '无法识别这个文件。') : null,
          isLoading ? h('div', { className: 'nw-muted nw-small' }, item.status === 'probing' ? '正在读取原始字节并识别编码、目录和章节结构…' : '正在用修改后的分章标记重新识别…') : null,
          preview ? h(React.Fragment, null,
            h('div', { className: 'nw-import-meta' },
              h('span', { className: 'nw-tag' }, String(preview.format || '').toUpperCase() || 'TXT'),
              h('span', { className: 'nw-tag' }, `编码 ${preview.encoding || '未知'}`),
              h('span', { className: 'nw-tag' }, `${fmtBytes(preview.bytes)} · ${preview.chars || 0} 字`),
              h('span', { className: 'nw-tag' }, `${preview.chapters?.length || 0} 章${preview.volumes?.length ? ` · ${preview.volumes.length} 卷` : ''}`)),
            preview.warnings?.length ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, preview.warnings.join('；')) : null,
            preview.styleNote && !(preview.warnings || []).some(item => String(item).includes(preview.styleNote)) ? h('div', { className: 'nw-muted nw-small' }, `样式说明：${preview.styleNote}`) : null,
            h('div', { className: 'nw-row nw-import-fields' },
              h('div', { style: { flex: '1 1 190px' } }, field('书名 *', h('input', {
                className: 'nw-input', value: item.title, maxLength: 120, disabled: busy || !isReady,
                onChange: e => updateItem(item.key, { title: e.target.value }),
              }))),
              h('div', { style: { flex: '1 1 120px' } }, field('作者（可空）', h('input', {
                className: 'nw-input', value: item.author, maxLength: 80, disabled: busy || !isReady,
                onChange: e => updateItem(item.key, { author: e.target.value }),
              })))),
            field('用途', h('select', {
              className: 'nw-select', value: item.purpose, disabled: busy || !isReady,
              onChange: e => updateItem(item.key, { purpose: e.target.value }),
            }, PURPOSE_OPTIONS.map(([value, label]) => h('option', { key: value, value }, label)))),
            h('div', { className: 'nw-import-toc' },
              h('div', { className: 'nw-section-title' }, '目录结构'),
              preview.volumes?.length ? h('div', { className: 'nw-muted nw-small' }, preview.volumes.map(volume => `${volume.title}（${volume.chapterCount} 章）`).join(' · ')) : null,
              h('div', { className: 'nw-import-toc-list' }, (preview.chapters || []).map(chapter => h('div', { key: chapter.id, className: 'nw-import-toc-row' },
                h('span', { className: 'nw-import-toc-title' }, chapter.title),
                h('span', { className: 'nw-muted nw-small' }, `${chapter.volume?.title ? `${chapter.volume.title} · ` : ''}${chapter.chars || 0} 字`))))),
            preview.materials?.length ? h('div', { className: 'nw-muted nw-small' }, `识别到原书资料：${preview.materials.map(material => `${material.label}「${material.title}」`).join('、')}`) : null,
            field('正文样例', h('div', { className: 'nw-prebox' }, h('pre', { className: 'nw-pre' }, preview.sample || '（空）'))),
            h('details', { className: 'nw-import-correction' },
              h('summary', { style: { cursor: 'pointer', fontSize: 'var(--nw-action)' } }, '分章纠错（可选）'),
              h('div', { className: 'nw-muted nw-small' }, '每章标题单独一行写成“=== 章节标题 ===”；卷标题写成“=== [卷] 卷名 ===”并放在该卷第一章之前。只能增删、移动或修改标记行，原文字句必须保持不变。'),
              h('textarea', {
                className: 'nw-textarea nw-codearea', rows: 8, value: item.markedText, disabled: busy || !isReady, spellCheck: false,
                onChange: e => updateItem(item.key, { markedText: e.target.value, correctionError: '' }),
              }),
              item.correctionError ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, item.correctionError) : null,
              h('div', { className: 'nw-row' },
                h('span', { className: 'nw-muted nw-small' }, '确认时会沿用这里的章节边界。'),
                h('span', { className: 'nw-spacer' }),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || !isReady, onClick: () => reparseItem(item) }, '按标记重新识别')))) : null)
      }

      const advanced = h('details', { className: 'nw-import-advanced' },
        h('summary', { style: { cursor: 'pointer', fontSize: 'var(--nw-action)' } }, '高级选项：粘贴文本 / 本地路径'),
        h('form', { className: 'nw-card', onSubmit: submitAdvanced },
          h('div', { className: 'nw-muted nw-small' }, '会直接创建作品并打开；大文件建议使用本地路径。'),
          adv.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, adv.error) : null,
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: `nw-btn nw-btn-small ${adv.mode === 'paste' ? 'nw-btn-primary' : ''}`, disabled: adv.busy, onClick: () => setAdvField('mode', 'paste') }, '粘贴文本'),
            h('button', { type: 'button', className: `nw-btn nw-btn-small ${adv.mode === 'path' ? 'nw-btn-primary' : ''}`, disabled: adv.busy, onClick: () => setAdvField('mode', 'path') }, '本地文件路径')),
          adv.mode === 'path'
            ? field('TXT / MD / DOCX / EPUB 文件路径', h('input', { className: 'nw-input', value: adv.path, spellCheck: false, onChange: e => setAdvField('path', e.target.value), placeholder: '例如：书稿/样章.txt 或 样章.docx' }))
            : field('粘贴原文', h('textarea', { className: 'nw-textarea', rows: 7, value: adv.text, onChange: e => setAdvField('text', e.target.value), placeholder: '将 TXT / Markdown 全文粘贴到这里。' })),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 180px' } }, field('书名 *', h('input', { className: 'nw-input', value: adv.title, maxLength: 120, onChange: e => setAdvField('title', e.target.value) }))),
            h('div', { style: { flex: '1 1 120px' } }, field('作者（可空）', h('input', { className: 'nw-input', value: adv.author, maxLength: 80, onChange: e => setAdvField('author', e.target.value) })))),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 150px' } }, field('用途', h('select', { className: 'nw-select', value: adv.purpose, onChange: e => setAdvField('purpose', e.target.value) },
              PURPOSE_OPTIONS.map(([value, label]) => h('option', { key: value, value }, label))))),
            h('div', { style: { flex: '1 1 120px' } }, field('格式', h('select', { className: 'nw-select', value: adv.format, onChange: e => setAdvField('format', e.target.value) },
              h('option', { value: 'auto' }, '自动判断'), h('option', { value: 'txt' }, 'TXT'), h('option', { value: 'md' }, 'Markdown'), h('option', { value: 'docx' }, 'DOCX'), h('option', { value: 'epub' }, 'EPUB'))))),
          field('文本编码', h('select', { className: 'nw-select', value: adv.encoding, onChange: e => setAdvField('encoding', e.target.value) },
            h('option', { value: 'auto' }, '自动识别（UTF-8 / UTF-16 / GB18030 / Big5）'),
            h('option', { value: 'utf-8' }, 'UTF-8'), h('option', { value: 'gb18030' }, 'GB18030 / GBK'),
            h('option', { value: 'big5' }, 'Big5'), h('option', { value: 'utf-16le' }, 'UTF-16 LE'), h('option', { value: 'utf-16be' }, 'UTF-16 BE'))),
          field('补充的故事要求（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: adv.requirements, onChange: e => setAdvField('requirements', e.target.value) })),
          field('补充资料（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: adv.notes, onChange: e => setAdvField('notes', e.target.value) })),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-spacer' }),
            h('button', { type: 'submit', className: 'nw-btn nw-btn-primary', disabled: adv.busy }, adv.busy ? '正在导入与分章…' : '按高级选项导入并打开'))))

      return h('div', { className: 'nw-dialog nw-import-form' },
        h('h3', { className: 'nw-card-title' }, '导入已有小说'),
        h('div', { className: 'nw-muted' }, '选择或拖入 TXT / Markdown / DOCX / EPUB，先预览目录、章节与正文样例，可纠正分章后再导入。DOCX/EPUB 只提取目录与正文，原字体、图片、脚注等样式会损失。'),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
        h('div', {
          className: `nw-dropzone${dragging ? ' is-dragging' : ''}`,
          role: 'button', tabIndex: 0, 'aria-label': '选择或拖入 TXT / Markdown / DOCX / EPUB 文件',
          onClick: () => { if (!busy) fileRef.current?.click() },
          onKeyDown: event => {
            if (!busy && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault()
              fileRef.current?.click()
            }
          },
          onDragOver: event => { event.preventDefault(); if (!busy) setDragging(true) },
          onDragLeave: () => setDragging(false),
          onDrop: event => { event.preventDefault(); setDragging(false); if (!busy) addFiles(event.dataTransfer?.files) },
        },
        h('div', { className: 'nw-dropzone-icon' }, h(Icon, { size: 26 })),
        h('div', { className: 'nw-dropzone-title' }, items.length ? '继续添加文件' : '选择文件，或把 TXT / MD / DOCX / EPUB 拖到这里'),
        h('div', { className: 'nw-muted nw-small' }, '可一次多选；单文件不超过 64 MB。'),
        h('input', {
          ref: fileRef, type: 'file', multiple: true, accept: '.txt,.md,.markdown,.docx,.epub,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/epub+zip',
          style: { display: 'none' },
          onChange: event => {
            const files = Array.from(event.target.files || [])
            event.target.value = ''
            if (files.length) addFiles(files)
          },
        })),
        items.length ? h('div', { className: 'nw-muted nw-small' }, `已选择 ${items.length} 个文件：${readyCount} 个可导入${items.length - readyCount ? `，${items.length - readyCount} 个需要处理或无法导入` : ''}。`) : null,
        h('div', { className: 'nw-list' }, items.map(renderItem)),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: () => onCancel?.() }, '取消'),
          items.length ? h('button', {
            type: 'button', className: 'nw-btn nw-btn-ghost', disabled: busy,
            onClick: () => { setItems([]); setError(''); setResult(null) },
          }, '清空') : null,
          h('span', { className: 'nw-spacer' }),
          h('button', {
            type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || readyCount === 0,
            onClick: confirmImport,
          }, busy ? '正在逐本保存…' : `确认导入（${readyCount} 本）`)),
        advanced)
    }

    function WorkMetaForm({ call, work, onSaved, onCancel }) {
      const [title, setTitle] = useState(work.title || '')
      const [author, setAuthor] = useState(work.author || '')
      const [synopsis, setSynopsis] = useState(work.synopsis || '')
      const [requirements, setRequirements] = useState(work.storyRequirements || '')
      const [notes, setNotes] = useState(work.notes || '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const submit = async event => {
        event.preventDefault(); setBusy(true); setError('')
        try {
          const bundle = await call('updateWork', { workId: work.id, title, author, synopsis, storyRequirements: requirements, notes })
          await onSaved(bundle)
        } catch (err) { setError(errorGuide('新建作品', err, '表单里已填的内容还在', '请检查后重新点“创建并打开”')) } finally { setBusy(false) }
      }
      return h('form', { className: 'nw-dialog', onSubmit: submit },
        h('h3', { className: 'nw-card-title' }, '作品资料'),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
        field('书名 *', h('input', { className: 'nw-input', value: title, onChange: e => setTitle(e.target.value), maxLength: 120 })),
        field('作者', h('input', { className: 'nw-input', value: author, onChange: e => setAuthor(e.target.value), maxLength: 80 })),
        field('简介', h('textarea', { className: 'nw-textarea', rows: 3, value: synopsis, onChange: e => setSynopsis(e.target.value) })),
        field('故事要求 / 灵感', h('textarea', { className: 'nw-textarea', rows: 5, value: requirements, onChange: e => setRequirements(e.target.value) })),
        field('作品资料 / 补充设定', h('textarea', { className: 'nw-textarea', rows: 5, value: notes, onChange: e => setNotes(e.target.value) })),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: onCancel }, '取消'),
          h('button', { type: 'submit', className: 'nw-btn nw-btn-primary', disabled: busy }, busy ? '保存中…' : '保存作品资料')))
    }

    function useAddForm({ inline, onCancel, onSubmitting, onAdded }, options) {
      const { title, setTitle, titleLabel, submitLabel, add, small = inline } = options
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const inputRef = useRef(null)
      const submitting = useRef(false)
      const composing = useRef(false)
      useEffect(() => {
        const input = inputRef.current
        input?.focus()
        input?.setSelectionRange(input.value.length, input.value.length)
      }, [])
      const submit = async event => {
        event.preventDefault()
        if (submitting.current || composing.current) return
        submitting.current = true; setBusy(true); setError(''); onSubmitting?.(true)
        try {
          const bundle = await add()
          await onAdded(bundle)
        } catch (err) { setError(messageOf(err)) }
        finally { submitting.current = false; setBusy(false); onSubmitting?.(false) }
      }
      const formProps = { className: inline ? 'nw-chapter-add' : 'nw-dialog', onSubmit: submit,
        onKeyDown: event => {
          if (event.key === 'Escape' && !composing.current && !event.nativeEvent?.isComposing && !submitting.current) {
            event.preventDefault(); event.stopPropagation(); onCancel()
          }
        } }
      const alert = error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null
      const titleInput = h('input', { ref: inputRef, className: 'nw-input', value: title, 'aria-label': titleLabel, maxLength: 120, disabled: busy,
        onChange: e => setTitle(e.target.value), onCompositionStart: () => { composing.current = true }, onCompositionEnd: () => { composing.current = false },
        onKeyDown: e => { if (e.key === 'Enter' && (composing.current || e.nativeEvent?.isComposing || e.keyCode === 229)) e.preventDefault() } })
      const actions = h('div', { className: 'nw-row' },
        h('button', { type: 'button', className: `nw-btn${small ? ' nw-btn-small' : ''}`, disabled: busy, onClick: onCancel }, '取消'),
        h('button', { type: 'submit', className: `nw-btn${small ? ' nw-btn-small' : ''} nw-btn-primary`, disabled: busy || !title.trim() }, busy ? '正在新增…' : submitLabel))
      return { busy, formProps, alert, titleInput, actions }
    }

    function AddChapterForm(props) {
      const {
        call, workId, nextNumber, volumes = [], defaultVolumeId = null, inline = false,
        anchorChapterId = '', insertMode = '', anchorTitle = '',
      } = props
      const [title, setTitle] = useState(`第${nextNumber}章 `)
      const [goal, setGoal] = useState('')
      const [volumeId, setVolumeId] = useState(() => volumes.some(item => item.id === defaultVolumeId) ? defaultVolumeId : '')
      const add = () => {
        const payload = { workId, title, goal, volumeId: volumeId || null }
        if (anchorChapterId && insertMode === 'before') payload.beforeChapterId = anchorChapterId
        if (anchorChapterId && insertMode === 'after') payload.afterChapterId = anchorChapterId
        return call('addChapter', payload)
      }
      const { busy, formProps, alert, titleInput, actions } = useAddForm(props, {
        title, setTitle, titleLabel: '章节标题', submitLabel: '新增并打开', add,
      })
      return h('form', formProps,
        !inline ? h('h3', { className: 'nw-card-title' }, '新增章节') : null,
        alert,
        anchorChapterId ? h('div', { className: 'nw-muted nw-small' }, `插入位置：在《${anchorTitle || anchorChapterId}》${insertMode === 'before' ? '之前' : '之后'} · 新章继承同一卷。`) : null,
        titleInput,
        anchorChapterId ? null : volumes.length > 0 ? h('label', { className: 'nw-field' },
          h('span', { className: 'nw-label' }, '归属卷'),
          h('select', { className: 'nw-select', value: volumeId, disabled: busy, 'aria-label': '归属卷', onChange: e => setVolumeId(e.target.value) },
            h('option', { value: '' }, '未分卷'),
            volumes.map(item => h('option', { key: item.id, value: item.id }, item.title)))) : null,
        h('details', null, h('summary', null, '章节目标（可空）'),
          h('textarea', { className: 'nw-textarea', rows: 2, value: goal, onChange: e => setGoal(e.target.value), disabled: busy, placeholder: '作者确认的目标，可稍后填写。' })),
        actions)
    }

    function AddVolumeForm(props) {
      const { call, workId, nextNumber, inline = false } = props
      const [title, setTitle] = useState(`第${cnNumber(nextNumber)}卷 `)
      const { formProps, alert, titleInput, actions } = useAddForm(props, {
        title, setTitle, titleLabel: '卷名', submitLabel: '新增卷', small: true,
        add: () => call('addVolume', { workId, title }),
      })
      return h('form', formProps,
        !inline ? h('h3', { className: 'nw-card-title' }, '新增卷') : null,
        alert,
        titleInput,
        h('div', { className: 'nw-muted nw-small' }, '新卷可以先空着，之后新建章时可选择归入此卷。'),
        actions)
    }

    function ManualSplitForm({ call, workId, onApplied, onCancel }) {
      const [draft, setDraft] = useState(null)
      const [marked, setMarked] = useState('')
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const result = await call('getManualSplitDraft', { workId })
            if (cancelled) return
            setDraft(result); setMarked(result.markedText || '')
          } catch (err) { if (!cancelled) setError(messageOf(err)) }
          finally { if (!cancelled) setLoading(false) }
        })()
        return () => { cancelled = true }
      }, [workId])
      const submit = async event => {
        event.preventDefault(); setBusy(true); setError(''); setNotice('')
        try {
          const bundle = await call('applyManualChapters', { workId, markedText: marked })
          await onApplied(bundle)
        } catch (err) { setError(errorGuide('新建作品', err, '表单里已填的内容还在', '请检查后重新点“创建并打开”')) } finally { setBusy(false) }
      }
      const restore = () => { if (draft?.markedText && window.confirm('恢复为当前自动分章标记？你刚才对标记的改动将丢失。')) setMarked(draft.markedText) }
      return h('form', { className: 'nw-dialog', onSubmit: submit },
        h('h3', { className: 'nw-card-title' }, '手动分卷分章校正'),
        h('div', { className: 'nw-muted' }, '每章标题单独一行写“=== 章节标题 ===”；卷标题写“=== [卷] 卷名 ===”，放在该卷第一章之前。只能增删、移动或修改标记行，原文字句必须保持不变。已有正文版本的导入作品会被锁定；已有原书分析结果会在重分章后清空。'),
        loading ? h('div', { className: 'nw-muted' }, '正在载入原文与当前分章标记…') : null,
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
        notice ? h('div', { className: 'nw-alert nw-alert-info' }, notice) : null,
        draft?.hasVersions ? h('div', { className: 'nw-alert nw-alert-warn' }, '这部作品已经保存过正文版本，当前不能重分章；可以在现有章节里阅读、编辑或另行导入校正版。') : null,
        draft ? h('div', { className: 'nw-muted nw-small' }, `原文 ${draft.originalChars || 0} 字 · 当前方式：${draft.split?.method === 'manual' ? '手动' : draft.split?.method === 'headings' ? '章号识别' : '单章兜底'}`) : null,
        field('分章稿', h('textarea', { className: 'nw-textarea nw-codearea', rows: 20, value: marked, onChange: e => setMarked(e.target.value), disabled: loading || busy || draft?.hasVersions, spellCheck: false })),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: !draft?.markedText || busy, onClick: restore }, '恢复当前标记'),
          h('span', { className: 'nw-spacer' }),
          h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: onCancel }, '取消'),
          h('button', { type: 'submit', className: 'nw-btn nw-btn-primary', disabled: busy || loading || draft?.hasVersions }, busy ? '正在应用…' : '应用手动分章')))
    }

    function ModelsPanel({ call, onClose }) {
      const [data, setData] = useState(null)
      const [drafts, setDrafts] = useState({})
      const [prices, setPrices] = useState([])
      const priceSeqRef = useRef(0)
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const makePriceRow = (row = {}) => ({
        key: `price-${++priceSeqRef.current}`,
        provider: row.provider || '',
        model: row.model || '',
        currency: row.currency || 'CNY',
        inputPerMillion: row.inputPerMillion === undefined || row.inputPerMillion === null ? '' : String(row.inputPerMillion),
        outputPerMillion: row.outputPerMillion === undefined || row.outputPerMillion === null ? '' : String(row.outputPerMillion),
      })
      const applyData = snapshot => {
        setData(snapshot)
        setDrafts(Object.fromEntries(ROUTE_KEYS.map(key => [key, snapshot?.settings?.routes?.[key] || ''])))
        const savedPrices = Array.isArray(snapshot?.settings?.prices) ? snapshot.settings.prices : []
        setPrices(savedPrices.map(row => makePriceRow(row)))
      }
      const load = async () => {
        setLoading(true); setError('')
        try { applyData(await call('getModels', {})) } catch (err) { setError(errorGuide('读取模型设置', err, '原来的设置没有改动', '可点“刷新可用模型”再试')) } finally { setLoading(false) }
      }
      useEffect(() => { load() }, [])
      const updatePrice = (key, patch) => setPrices(prev => prev.map(row => row.key === key ? { ...row, ...patch } : row))
      const addPrice = () => setPrices(prev => [...prev, makePriceRow()])
      const removePrice = key => setPrices(prev => prev.filter(row => row.key !== key))
      const collectPrices = () => {
        const out = []
        for (let index = 0; index < prices.length; index += 1) {
          const row = prices[index]
          const provider = String(row.provider || '').trim()
          const model = String(row.model || '').trim()
          const currency = String(row.currency || '').trim()
          const inputRaw = String(row.inputPerMillion ?? '').trim()
          const outputRaw = String(row.outputPerMillion ?? '').trim()
          if (!provider && !model && !inputRaw && !outputRaw) continue
          if (!provider || !model) throw new Error(`价格配置第 ${index + 1} 行：请填写供应商与模型。`)
          if (!currency) throw new Error(`价格配置第 ${index + 1} 行：请填写币种（例如 CNY / USD）。`)
          const inputPerMillion = Number(inputRaw)
          const outputPerMillion = Number(outputRaw)
          if (inputRaw === '' || outputRaw === '' || !Number.isFinite(inputPerMillion) || !Number.isFinite(outputPerMillion) || inputPerMillion < 0 || outputPerMillion < 0) {
            throw new Error(`价格配置第 ${index + 1} 行：每百万输入/输出单价需填写不小于 0 的数字。`)
          }
          out.push({ provider, model, currency, unit: 'per_million_tokens', inputPerMillion, outputPerMillion })
        }
        return out
      }
      const save = async () => {
        setError(''); setNotice('')
        let pricePayload
        try { pricePayload = collectPrices() } catch (validationError) { setError(validationError.message); return }
        setBusy(true)
        try {
          const snapshot = await call('saveModels', { routes: drafts, prices: pricePayload })
          MODEL_CATALOG_CACHE.delete(call)
          applyData(snapshot)
          setNotice('模型与价格设置已保存。之后的新请求会读取这份设置；正在进行的请求不受影响。')
        } catch (err) { setError(errorGuide('保存模型设置', err, '这次修改还没有保存', '当前仍可继续使用 DSH 当前模型，稍后再试')) } finally { setBusy(false) }
      }
      const catalog = data?.catalog
      const models = Array.isArray(catalog?.models) ? catalog.models : []
      const providerName = id => catalog?.providers?.find(item => item.id === id)?.name || id
      const modelSet = new Set(models.map(item => `${item.provider}/${item.id}`))
      const selection = data?.current?.selection
      const currentText = selection ? `${selection.provider}/${selection.model}` : '（当前 DSH 默认模型不可读）'
      const currentModel = selection ? models.find(model => model.provider === selection.provider && model.id === selection.model) : null
      const currentFriendly = selection ? `${providerName(selection.provider)} / ${currentModel?.name || selection.model}` : '不可读取'
      const renderRouteControl = key => {
        const value = drafts[key] || ''
        if (catalog?.enumerable) {
          const followLabel = key === 'fallback' ? '不设备用模型' : `跟随 DSH 当前模型（${currentFriendly}）`
          return h('select', { className: 'nw-select', value, 'aria-label': STAGE_LABELS[key], onChange: e => setDrafts(prev => ({ ...prev, [key]: e.target.value })) },
            h('option', { value: '' }, followLabel),
            value && !modelSet.has(value) ? h('option', { value }, `已保存的模型（当前列表未列出）`) : null,
            models.map(model => h('option', { key: `${model.provider}/${model.id}`, value: `${model.provider}/${model.id}` }, `${providerName(model.provider)} / ${model.name || model.id}`)))
        }
        return h('input', { className: 'nw-input', value, 'aria-label': STAGE_LABELS[key], placeholder: key === 'fallback' ? '提供方/模型编号（留空表示不设备用）' : '提供方/模型编号（留空跟随 DSH 当前模型）', onChange: e => setDrafts(prev => ({ ...prev, [key]: e.target.value })) })
      }
      return h('div', { className: 'nw-dialog' },
        h('div', { className: 'nw-row-between' },
          h('h3', { className: 'nw-card-title' }, '模型与用量设置'),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: loading || busy, onClick: load }, loading ? '读取中…' : '刷新可用模型'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onClose }, '关闭'))),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
        notice ? h('div', { className: 'nw-alert nw-alert-success', role: 'status' }, notice) : null,
        loading && !data ? h('div', { className: 'nw-muted' }, '正在读取可用模型与各功能设置…') : null,
        data ? h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, 'DSH 正在使用的模型'),
          h('div', { className: 'nw-muted' }, data.current?.available ? currentFriendly : `不可读取：${data.current?.error || '未知原因'}`),
          selection?.reasoningEffort ? h('div', { className: 'nw-muted nw-small' }, `当前推理强度：${selection.reasoningEffort}`) : null,
          h('hr', { className: 'nw-divider' }),
          h('div', { className: 'nw-section-title' }, '各功能使用的模型'),
          h('div', { className: 'nw-muted nw-small' }, '留空跟随 DSH 当前模型；这里只改小说工作室设置，不改 DSH 默认模型。'),
          catalog?.enumerable
            ? h('div', { className: 'nw-muted nw-small' }, `可选模型 ${models.length} 个`)
            : h('div', { className: 'nw-alert nw-alert-warn' }, catalog?.reason || '当前 DSH 版本不能列出模型；可直接填写提供方和模型编号。'),
          h('div', { className: 'nw-route-grid' }, ROUTE_KEYS.flatMap(key => [
            h('div', { key: `${key}-label`, className: 'nw-route-label' }, STAGE_LABELS[key]),
            h('div', { key: `${key}-control` }, renderRouteControl(key)),
          ])),
          h('hr', { className: 'nw-divider' }),
          h('div', { className: 'nw-section-title' }, '可选价格配置（仅用于任务详情的费用估算）'),
          h('div', { className: 'nw-muted nw-small' }, '仅当供应商、模型、币种与每百万 Token 单价匹配时估算；不含缓存与推理费用，不是实际账单。'),
          prices.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '未配置价格，仅显示原始用量。') : null,
          prices.map((row, index) => h('div', { key: row.key, className: 'nw-row', style: { alignItems: 'flex-end' } },
            h('div', { style: { flex: '1 1 110px' } }, field('供应商', h('input', { className: 'nw-input', value: row.provider, disabled: busy, placeholder: '例如 openai', onChange: e => updatePrice(row.key, { provider: e.target.value }) }))),
            h('div', { style: { flex: '1 1 120px' } }, field('模型', h('input', { className: 'nw-input', value: row.model, disabled: busy, placeholder: '例如 gpt-4.1', onChange: e => updatePrice(row.key, { model: e.target.value }) }))),
            h('div', { style: { flex: '0 1 80px' } }, field('币种', h('input', { className: 'nw-input', value: row.currency, disabled: busy, placeholder: 'CNY', maxLength: 12, onChange: e => updatePrice(row.key, { currency: e.target.value }) }))),
            h('div', { style: { flex: '0 1 100px' } }, field('输入/百万', h('input', { className: 'nw-input', type: 'number', min: 0, step: 'any', value: row.inputPerMillion, disabled: busy, placeholder: '0', onChange: e => updatePrice(row.key, { inputPerMillion: e.target.value }) }))),
            h('div', { style: { flex: '0 1 100px' } }, field('输出/百万', h('input', { className: 'nw-input', type: 'number', min: 0, step: 'any', value: row.outputPerMillion, disabled: busy, placeholder: '0', onChange: e => updatePrice(row.key, { outputPerMillion: e.target.value }) }))),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, 'aria-label': `删除第 ${index + 1} 行价格`, onClick: () => removePrice(row.key) }, '删除'))),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: addPrice }, '添加价格行'),
            prices.length ? h('span', { className: 'nw-muted nw-small' }, '整行留空会被忽略；保存时按供应商、模型与币种精确匹配。') : null),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: save }, busy ? '保存中…' : '保存模型设置')),
          h('details', { className: 'nw-details' },
            h('summary', null, '详情（模型编号与提供方）'),
            h('div', { className: 'nw-details-body' },
              h('div', null, `当前模型编号：${currentText}`),
              catalog?.enumerable ? h('div', null, `可选来源 ${catalog.providers?.length || 0} 个，模型 ${models.length} 个${catalog.errors?.length ? `；${catalog.errors.length} 个来源读取失败` : ''}`) : null,
              catalog?.errors?.length ? h('div', null, catalog.errors.map(item => `${item.provider || '未知'}：${item.error}`).join('；')) : null)),
          h('hr', { className: 'nw-divider' }),
          h('div', { className: 'nw-section-title' }, '备用模型与费用'),
          h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, data.fallbackPolicy || ''),
          h('div', { className: 'nw-muted nw-small' }, data.noBudgetGate ? '当前未设置金额或价格限制，生成直接可用。' : ''),
          h('hr', { className: 'nw-divider' }),
          h('div', { className: 'nw-section-title' }, '最近用量'),
          h('div', { className: 'nw-muted nw-small' }, usageSummaryLine(data.usage)),
          data.usage?.recent?.length ? h('details', { className: 'nw-details' },
            h('summary', null, '详情（最近调用记录）'),
            h('div', { className: 'nw-details-body nw-list' }, data.usage.recent.slice(0, 5).map((item, index) => h('div', { key: `${item.at}-${index}`, className: 'nw-muted nw-small' },
              `${fmtTime(item.at)} · ${item.provider}/${item.model} · ${item.status} · ${item.usage?.inputTokens ?? '未知'} 入 / ${item.usage?.outputTokens ?? '未知'} 出`)))) : null) : null)
    }
