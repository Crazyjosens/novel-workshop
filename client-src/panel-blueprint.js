
    // ---------- 阶段 03：统一作品规划、待确认的修改与试写 ----------

    const BP_POSITIONING_FIELDS = [
      ['genre', '作品定位 / 类型'], ['targetReaders', '目标读者'], ['tone', '基调'],
      ['themes', '主题'], ['readerExperience', '读者体验'], ['protagonistPursuit', '主角追求'],
      ['coreConflict', '核心矛盾'], ['endingTendency', '结局倾向'], ['logline', '一句话故事'], ['notes', '方向补充'],
    ]
    const BP_WORLD_FIELDS = [
      ['setting', '世界观与时代背景'], ['rules', '世界硬规则'], ['locations', '地点'], ['factions', '势力与阵营'],
      ['abilities', '能力体系'], ['items', '重要物品'], ['history', '历史与成因'], ['notes', '世界观补充'],
    ]
    const BP_OUTLINE_FIELDS = [['logline', '故事内核'], ['mainline', '主线'], ['ending', '结局'], ['notes', '总纲补充']]
    const BP_CHARACTER_FIELDS = [
      ['name', '姓名 *'], ['role', '定位 / 身份'], ['identity', '人物身份'], ['desire', '表层欲望'],
      ['need', '内在需要'], ['fear', '恐惧'], ['flaw', '缺陷'], ['arc', '成长弧'],
      ['voice', '语言习惯与口吻'], ['secrets', '秘密 / 暂缓揭晓'], ['relationships', '关系'], ['notes', '备注'],
    ]
    const BP_VOLUME_FIELDS = [
      ['title', '卷名 *'], ['startChapter', '起始章（数字）'], ['endChapter', '结束章（数字）'],
      ['summary', '本卷概要'], ['conflict', '核心冲突'], ['arc', '卷内变化'], ['ending', '本卷落点'],
    ]
    const BP_CHAPTER_FIELDS = [
      ['summary', '本章概要'], ['goal', '本章目标'], ['action', '人物行动'], ['motivation', '行动动机'],
      ['conflict', '核心冲突'], ['causality', '因果链'], ['relationships', '关系变化与张力'],
      ['readerKnown', '读者已知'], ['deferredReveal', '暂缓揭晓'], ['continuity', '必要承接'],
      ['constraints', '章内约束'], ['notes', '章纲补充'],
    ]
    const BP_CHAPTER_TEXT_KEYS = BP_CHAPTER_FIELDS.map(item => item[0])
    const BP_BLANK_CHAPTER = {
      summary: '', goal: '', action: '', motivation: '', conflict: '', causality: '', relationships: '',
      readerKnown: '', deferredReveal: '', continuity: '', constraints: '', notes: '', title: '', calmChapter: false,
    }
    const BP_CLONE = value => JSON.parse(JSON.stringify(value))
    const bpProposalStatus = status => status === 'pending' ? '待确认' : status === 'accepted' ? '已采用' : status === 'rejected' ? '未采用' : status
    const bpTrialStatus = status => status === 'draft' ? '待作者反馈' : status === 'confirmed' ? '已设为正文开头' : status === 'partial' ? '残稿' : status === 'rejected' ? '已弃用' : status
    const bpUnitText = unit => unit === 'paragraphs' ? '自然段' : unit === 'scenes' ? '连续场景' : '字'
    const bpValueRows = (fields, object) => {
      const rows = fields.filter(([key]) => typeof object?.[key] === 'string' && object[key].trim())
      if (rows.length === 0) return h('div', { className: 'nw-muted nw-small' }, '尚未确认。')
      return h('dl', { className: 'nw-kv' }, rows.flatMap(([key, label]) => [
        h('dt', { key: `${key}-t` }, label),
        h('dd', { key: `${key}-d`, style: { whiteSpace: 'pre-wrap' } }, object[key]),
      ]))
    }

    function BlueprintEditor({ state, busy, onSave, onCancel }) {
      const bp = state.blueprint
      const initialOutlineIds = useMemo(() => new Set((bp.chapters || []).map(item => item.chapterId)), [bp])
      const [draft, setDraft] = useState(() => ({
        mode: bp.mode || 'original',
        positioning: { ...(bp.positioning || {}) },
        world: { ...(bp.world || {}) },
        outline: { ...(bp.outline || {}) },
        characters: BP_CLONE(bp.characters || []),
        volumes: BP_CLONE(bp.volumes || []),
        chapters: Object.fromEntries((bp.chapters || []).map(item => [item.chapterId, BP_CLONE(item)])),
      }))
      const chapterIds = useMemo(() => {
        const ids = (state.chapters || []).map(item => item.id)
        for (const id of Object.keys(draft.chapters)) if (!ids.includes(id)) ids.push(id)
        return ids
      }, [state.chapters, draft.chapters])
      const [currentChapter, setCurrentChapter] = useState(() => {
        const firstOutline = (bp.chapters || [])[0]?.chapterId
        return firstOutline || state.chapters?.[0]?.id || ''
      })
      const chapterDraft = { ...BP_BLANK_CHAPTER, chapterId: currentChapter, ...(draft.chapters[currentChapter] || {}) }

      const updateObject = (section, key, value) => setDraft(prev => ({ ...prev, [section]: { ...prev[section], [key]: value } }))
      const updateCharacter = (index, key, value) => setDraft(prev => {
        const characters = prev.characters.slice()
        characters[index] = { ...characters[index], [key]: value }
        return { ...prev, characters }
      })
      const updateVolume = (index, key, value) => setDraft(prev => {
        const volumes = prev.volumes.slice()
        volumes[index] = { ...volumes[index], [key]: value }
        return { ...prev, volumes }
      })
      const updateChapter = (key, value) => {
        if (!currentChapter) return
        setDraft(prev => ({ ...prev, chapters: { ...prev.chapters, [currentChapter]: { ...BP_BLANK_CHAPTER, ...(prev.chapters[currentChapter] || {}), chapterId: currentChapter, [key]: value } } }))
      }

      const save = () => {
        const chapters = Object.values(draft.chapters).filter(item => initialOutlineIds.has(item.chapterId)
          || [...BP_CHAPTER_TEXT_KEYS, 'title'].some(key => typeof item[key] === 'string' && item[key].trim()))
          .map(item => ({ ...item, calmChapter: item.calmChapter === true }))
        const changes = {
          mode: draft.mode,
          positioning: draft.positioning,
          world: draft.world,
          outline: {
            ...draft.outline,
            plannedChapters: Number(draft.outline.plannedChapters) || 0,
            remainingChapters: Number(draft.outline.remainingChapters) || 0,
          },
          characters: draft.characters.map(item => {
            const out = { ...item, name: item.name || '' }
            if (out._blank) delete out._blank
            return out
          }),
          volumes: draft.volumes.map((item, index) => ({
            ...item,
            order: index + 1,
            startChapter: Number(item.startChapter) || 0,
            endChapter: Number(item.endChapter) || 0,
          })),
          chapters,
        }
        onSave(changes)
      }

      return h('div', { className: 'nw-card' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-section-title' }, '编辑正式资料（直接保存为作者确认版本）'),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: onCancel }, '取消'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: save }, '保存正式资料'))),
        h('div', { className: 'nw-muted nw-small' }, '修改已批准的章纲会撤销其批准，需要重新批准。'),
        field('创作模式', h('select', { className: 'nw-select', value: draft.mode, disabled: busy, onChange: e => setDraft(prev => ({ ...prev, mode: e.target.value })) },
          h('option', { value: 'original' }, '原创小说'), h('option', { value: 'continuation' }, '续写已有小说'))),
        h('div', { className: 'nw-section-title' }, '作品定位与创作方向'),
        h('div', { className: 'nw-list' }, BP_POSITIONING_FIELDS.map(([key, label]) => field(label,
          h('textarea', { className: 'nw-textarea', rows: 2, disabled: busy, value: draft.positioning[key] || '', onChange: e => updateObject('positioning', key, e.target.value) })))),
        h('div', { className: 'nw-section-title' }, '世界观'),
        h('div', { className: 'nw-list' }, BP_WORLD_FIELDS.map(([key, label]) => field(label,
          h('textarea', { className: 'nw-textarea', rows: 2, disabled: busy, value: draft.world[key] || '', onChange: e => updateObject('world', key, e.target.value) })))),
        h('div', { className: 'nw-section-title' }, '总纲与篇幅'),
        h('div', { className: 'nw-list' }, BP_OUTLINE_FIELDS.map(([key, label]) => field(label,
          h('textarea', { className: 'nw-textarea', rows: key === 'mainline' ? 3 : 2, disabled: busy, value: draft.outline[key] || '', onChange: e => updateObject('outline', key, e.target.value) })))),
        h('div', { className: 'nw-row' },
          h('div', { style: { flex: '1 1 120px' } }, field('计划总章数', h('input', { className: 'nw-input', type: 'number', min: 0, disabled: busy, value: draft.outline.plannedChapters ?? 0, onChange: e => updateObject('outline', 'plannedChapters', e.target.value) }))),
          h('div', { style: { flex: '1 1 120px' } }, field('预计剩余章数', h('input', { className: 'nw-input', type: 'number', min: 0, disabled: busy, value: draft.outline.remainingChapters ?? 0, onChange: e => updateObject('outline', 'remainingChapters', e.target.value) })))),
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-section-title' }, '人物'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => setDraft(prev => ({ ...prev, characters: [...prev.characters, { name: '新人物', role: '', identity: '', desire: '', need: '', fear: '', flaw: '', arc: '', voice: '', secrets: '', relationships: '', notes: '' }] })) }, '＋ 人物')),
        draft.characters.map((character, index) => h('div', { key: character.id || `new-${index}`, className: 'nw-item' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-item-title' }, character.name || `人物 ${index + 1}`),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => setDraft(prev => ({ ...prev, characters: prev.characters.filter((_, i) => i !== index) })) }, '移出人物')),
          h('div', { className: 'nw-list' }, BP_CHARACTER_FIELDS.map(([key, label]) => field(label,
            h('textarea', { className: 'nw-textarea', rows: key === 'name' || key === 'role' ? 1 : 2, disabled: busy, value: character[key] || '', onChange: e => updateCharacter(index, key, e.target.value) })))))),
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-section-title' }, '分卷'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => setDraft(prev => ({ ...prev, volumes: [...prev.volumes, { title: '新分卷', order: prev.volumes.length + 1, startChapter: 0, endChapter: 0, summary: '', conflict: '', arc: '', ending: '' }] })) }, '＋ 分卷')),
        draft.volumes.map((volume, index) => h('div', { key: volume.id || `vol-new-${index}`, className: 'nw-item' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-item-title' }, `第 ${index + 1} 卷 · ${volume.title || '未命名'}`),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => setDraft(prev => ({ ...prev, volumes: prev.volumes.filter((_, i) => i !== index) })) }, '移出分卷')),
          h('div', { className: 'nw-list' }, BP_VOLUME_FIELDS.map(([key, label]) => field(label,
            key === 'startChapter' || key === 'endChapter'
              ? h('input', { className: 'nw-input', type: 'number', min: 0, disabled: busy, value: volume[key] ?? 0, onChange: e => updateVolume(index, key, e.target.value) })
              : h('textarea', { className: 'nw-textarea', rows: key === 'title' ? 1 : 2, disabled: busy, value: volume[key] || '', onChange: e => updateVolume(index, key, e.target.value) })))))),
        h('div', { className: 'nw-section-title' }, '章纲'),
        field('选择要编辑的章节', h('select', { className: 'nw-select', value: currentChapter, disabled: busy, onChange: e => setCurrentChapter(e.target.value) },
          chapterIds.map(id => {
            const chapter = (state.chapters || []).find(item => item.id === id)
            const outline = draft.chapters[id]
            return h('option', { key: id, value: id }, `${id} · ${outline?.title || chapter?.title || '章纲'}${outline ? '（已写章纲）' : '（未写章纲）'}`)
          }))),
        currentChapter ? h('div', { className: 'nw-item' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-item-title' }, currentChapter),
            h('label', { className: 'nw-checkrow' }, h('input', { type: 'checkbox', checked: chapterDraft.calmChapter === true, disabled: busy, onChange: e => updateChapter('calmChapter', e.target.checked) }), '平静章 / 自然发展，不强制反转')),
          field('章节标题', h('input', { className: 'nw-input', disabled: busy, value: chapterDraft.title || '', onChange: e => updateChapter('title', e.target.value) })),
          h('div', { className: 'nw-list' }, BP_CHAPTER_FIELDS.map(([key, label]) => field(label,
            h('textarea', { className: 'nw-textarea', rows: ['summary', 'action', 'causality'].includes(key) ? 3 : 2, disabled: busy, value: chapterDraft[key] || '', onChange: e => updateChapter(key, e.target.value) }))))) : null,
        h('div', { className: 'nw-row' },
          h('span', { className: 'nw-spacer' }),
          h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: onCancel }, '取消'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: save }, busy ? '保存中…' : '保存正式资料')))
    }

    function ProposalCard({ call, workId, proposal, busy, onChanged, setNotice }) {
      const [editing, setEditing] = useState(false)
      const [localBusy, setLocalBusy] = useState(false)
      const [title, setTitle] = useState(proposal.title || '')
      const [kind, setKind] = useState(proposal.kind || 'blueprint')
      const [summary, setSummary] = useState(proposal.summary || '')
      const [rationale, setRationale] = useState(proposal.rationale || '')
      const [consequences, setConsequences] = useState(proposal.consequences || '')
      const [changesText, setChangesText] = useState(() => JSON.stringify(proposal.changes || {}, null, 2))
      const disabled = busy || localBusy
      const reset = () => {
        setTitle(proposal.title || ''); setKind(proposal.kind || 'blueprint'); setSummary(proposal.summary || '')
        setRationale(proposal.rationale || ''); setConsequences(proposal.consequences || '')
        setChangesText(JSON.stringify(proposal.changes || {}, null, 2)); setEditing(false)
      }
      const save = async () => {
        let changes
        try { changes = JSON.parse(changesText) } catch (error) { setNotice({ kind: 'error', text: `具体修改内容格式有误：${messageOf(error)}` }); return }
        setLocalBusy(true)
        try {
          await call('updateProposal', { workId, proposalId: proposal.id, title, kind, summary, rationale, consequences, changes })
          setEditing(false); setNotice({ kind: 'success', text: '待确认的修改已更新，正式资料尚未改变。' })
          await onChanged()
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setLocalBusy(false) }
      }
      const resolve = async action => {
        setLocalBusy(true)
        try {
          const result = await call('resolveProposal', { workId, proposalId: proposal.id, action, note: action === 'accept' ? '作者在侧栏采用' : '作者在侧栏未采用' })
          setNotice({ kind: 'success', text: action === 'accept' ? `已采用修改建议「${proposal.title}」，写入正式资料。` : `已保留修改建议「${proposal.title}」并标记为未采用。` })
          await onChanged(result)
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setLocalBusy(false) }
      }
      const pending = proposal.status === 'pending'
      return h('div', { className: 'nw-item' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-item-title' }, proposal.title || '未命名修改建议'),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag' }, proposal.kind === 'chapter' ? '章纲' : proposal.kind === 'direction' ? '方向' : '规划'),
            h('span', { className: `nw-tag ${pending ? 'nw-tag-accent' : proposal.status === 'accepted' ? 'nw-tag-accent' : 'nw-tag-error'}` }, bpProposalStatus(proposal.status)))),
        pending && !editing ? h('div', { className: 'nw-small' },
          proposal.summary ? h('div', null, h('span', { className: 'nw-muted' }, '摘要：'), proposal.summary) : null,
          proposal.rationale ? h('div', null, h('span', { className: 'nw-muted' }, '理由：'), proposal.rationale) : null,
          proposal.consequences ? h('div', null, h('span', { className: 'nw-muted' }, '后果：'), proposal.consequences) : null,
          proposal.knowledgeIds?.length ? h('div', { className: 'nw-muted' }, `关联学到的写法：${proposal.knowledgeIds.join('、')}`) : null,
          proposal.questions?.length ? h('div', null, h('div', { className: 'nw-muted' }, '待回答问题：'), h('ul', { style: { margin: '3px 0 0 16px', padding: 0 } }, proposal.questions.map((question, index) => h('li', { key: index }, question)))) : null) : null,
        h('details', { open: pending && !editing },
          h('summary', { style: { cursor: 'pointer', fontSize: 'var(--nw-action)' } }, `待写入的变更（${Object.keys(proposal.changes || {}).join('、') || '无'}）`),
          h('pre', { className: 'nw-pre nw-prebox', style: { marginTop: 5 } }, JSON.stringify(proposal.changes || {}, null, 2))),
        editing ? h('div', { className: 'nw-list' },
          field('修改建议标题', h('input', { className: 'nw-input', value: title, disabled })),
          field('类型', h('select', { className: 'nw-select', value: kind, disabled, onChange: e => setKind(e.target.value) },
            h('option', { value: 'direction' }, '总体方向'), h('option', { value: 'blueprint' }, '设定 / 人物 / 总纲 / 分卷'), h('option', { value: 'chapter' }, '章纲'))),
          field('摘要', h('textarea', { className: 'nw-textarea', rows: 2, value: summary, disabled, onChange: e => setSummary(e.target.value) })),
          field('为什么这样建议', h('textarea', { className: 'nw-textarea', rows: 2, value: rationale, disabled, onChange: e => setRationale(e.target.value) })),
          field('采用后的后果 / 代价', h('textarea', { className: 'nw-textarea', rows: 2, value: consequences, disabled, onChange: e => setConsequences(e.target.value) })),
          field('具体修改内容（高级，可编辑）',
            h('textarea', { className: 'nw-textarea nw-codearea', style: { minHeight: 150 }, value: changesText, disabled, onChange: e => setChangesText(e.target.value) })),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled, onClick: save }, '保存修改建议'),
            h('button', { type: 'button', className: 'nw-btn', disabled, onClick: reset }, '取消编辑'))) : null,
        pending && !editing ? h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled, onClick: () => setEditing(true) }, '编辑修改建议'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled, onClick: () => resolve('accept') }, '采用并写入正式资料'),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled, onClick: () => resolve('reject') }, '不采用')) : null,
        !pending && proposal.resolution ? h('div', { className: 'nw-muted nw-small' }, `${bpProposalStatus(proposal.status)} · ${fmtTime(proposal.resolution.at)}${proposal.resolution.note ? ` · ${proposal.resolution.note}` : ''}`) : null)
    }

    function TrialCard({ call, workId, trial, fullText, onExpand, onChanged, onContinue, onPreviewContinue, jobRunning, setNotice, busy }) {
      const [feedback, setFeedback] = useState('')
      const [localBusy, setLocalBusy] = useState(false)
      const disabled = busy || localBusy || jobRunning
      const sendFeedback = async action => {
        setLocalBusy(true)
        try {
          await call('trialFeedback', { workId, trialId: trial.id, action, feedback })
          setFeedback('')
          setNotice({ kind: 'success', text: action === 'reject' ? '已标记弃用该试写，旧稿与反馈保留。' : '已记录试写反馈。' })
          await onChanged()
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setLocalBusy(false) }
      }
      const confirm = async () => {
        setLocalBusy(true)
        try {
          const result = await call('confirmTrial', { workId, trialId: trial.id, note: '作者在侧栏确认试写' })
          setNotice({ kind: 'success', text: `已确认试写并保存为章节正文 ${result.versionId}；可在下方“以此续写整章”，也可到“正文创作”点顶部刷新阅读。旧稿保留。` })
          await onChanged()
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setLocalBusy(false) }
      }
      const body = typeof fullText === 'string' ? fullText : (trial.textPreview || '')
      const lengthText = trial.unit === 'paragraphs' ? `约 ${trial.amount} 个自然段` : trial.unit === 'scenes' ? `约 ${trial.amount} 个场景` : `约 ${trial.targetChars} 字`
      return h('div', { className: 'nw-item' },
        h('div', { className: 'nw-row-between' },
          h('div', { className: 'nw-item-title' }, trial.chapterTitle || (trial.chapterId ? NW_CHAPTER_PENDING_TEXT : '试写')),
          h('span', { className: `nw-tag ${trial.status === 'confirmed' ? 'nw-tag-accent' : trial.status === 'partial' || trial.status === 'rejected' ? 'nw-tag-error' : ''}` }, bpTrialStatus(trial.status))),
        h('div', { className: 'nw-muted nw-small' }, `${lengthText} · ${fmtTime(trial.createdAt)}${trial.route ? ` · ${trial.route.provider}/${trial.route.model}` : ''}${trial.versionId ? ` · 章节版本 ${nwVersionDisplayName(trial.versionId, null)}` : ''}`),
        trial.instruction ? h('div', { className: 'nw-small' }, h('span', { className: 'nw-muted' }, '试写焦点：'), trial.instruction) : null,
        body ? h('pre', { className: 'nw-pre nw-prebox' }, body) : h('div', { className: 'nw-muted nw-small' }, '这条试写没有可读正文。'),
        typeof fullText !== 'string' && trial.textPreview ? h('div', { className: 'nw-row' }, h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: localBusy, onClick: () => onExpand(trial.id) }, '读取完整试写')) : null,
        trial.error ? h('div', { className: 'nw-small nw-tag-error' }, `生成未完成：${trial.error.message || '模型调用失败'}`) : null,
        trial.usage ? h('div', { className: 'nw-muted nw-small' }, usageLine(trial.usage, '试写用量')) : null,
        Array.isArray(trial.feedback) && trial.feedback.length > 0 ? h('div', { className: 'nw-note nw-small' },
          h('div', { className: 'nw-muted' }, '作者反馈：'),
          trial.feedback.map((item, index) => h('div', { key: index }, `${fmtTime(item.at)} · ${item.action === 'reject' ? '弃用' : '反馈'}：${item.text}`))) : null,
        trial.status !== 'confirmed' && trial.status !== 'rejected' ? h('div', { className: 'nw-list' },
          field('反馈 / 再试方向', h('textarea', { className: 'nw-textarea', rows: 2, value: feedback, disabled: localBusy, placeholder: '例如：雨夜的克制更贴近原书；拆信再慢一点，少解释。', onChange: e => setFeedback(e.target.value) })),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: localBusy || !feedback.trim(), onClick: () => sendFeedback('feedback') }, '记录反馈'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: localBusy, onClick: () => sendFeedback('reject') }, '弃用此稿'),
            trial.status === 'draft' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: localBusy, onClick: confirm }, '确认并设为正文起点') : null)) : null,
        trial.status === 'confirmed' ? h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: disabled, onClick: () => onContinue(trial) }, jobRunning ? '有任务进行中…' : '以此续写整章'),
          onPreviewContinue ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || jobRunning, onClick: () => onPreviewContinue(trial) }, '预览续写参考') : null,
          h('span', { className: 'nw-muted nw-small' }, '已确认开头会原样保留，模型只续写后文。')) : null)
    }

    function ChapterApprovalBox({ call, workId, chapterId, chapterName, approved, currentConstraints, onChanged, setNotice, busy }) {
      const [constraints, setConstraints] = useState(currentConstraints || '')
      const [localBusy, setLocalBusy] = useState(false)
      const disabled = busy || localBusy
      useEffect(() => { setConstraints(currentConstraints || '') }, [currentConstraints, approved])
      const approve = async () => {
        setLocalBusy(true)
        try {
          await call('approveChapters', { workId, chapterIds: [chapterId], constraints, note: '作者在侧栏确认本章章纲' })
          setNotice({ kind: 'success', text: approved ? `已重新批准 ${chapterName || '本章'} 并更新关键约束。` : `已批准 ${chapterName || '本章'} 并保存关键约束。` })
          await onChanged()
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setLocalBusy(false) }
      }
      return h('div', { className: 'nw-section-block nw-stack-sm' },
        field('本章关键约束（作者确认，可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: constraints, disabled, placeholder: '例如：保持限知视角；这个悬念到第 4 章才揭晓；不要出现某人物。', onChange: e => setConstraints(e.target.value) })),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled, onClick: approve }, approved ? '重新批准本章' : '批准本章并保存约束'),
          h('span', { className: 'nw-muted nw-small' }, '连续多章可在原生对话里一次批准。')))
    }

    function BlueprintPanel({ call, workId, workTitle, focus = 'all', highlightVolumeId = '', references = [], notesRevision = 0, onRemoveTaskReference, onTaskReferencesCleared }) {
      const [data, setData] = useState(null)
      const taskReferences = Array.isArray(references) ? references : []
      const knowledgeLibrary = useKnowledgeLibrary(call, workId)
      const knowledgeScopes = useKnowledgeSelectionScopes()
      const trialPreview = useContextPreview(call)
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      const [editing, setEditing] = useState(false)
      const [trialTexts, setTrialTexts] = useState({})
      const [trialJob, setTrialJob] = useState(null)
      const [trialChapterId, setTrialChapterId] = useState('')
      const [trialUnit, setTrialUnit] = useState('chars')
      const [trialAmount, setTrialAmount] = useState(4)
      const [trialTarget, setTrialTarget] = useState(600)
      const [trialInstruction, setTrialInstruction] = useState('')
      const [trialModelOverride, setTrialModelOverride] = useState('')
      const trialScopeKey = `trial|${workId}|${trialChapterId}`
      const trialSelection = knowledgeScopes.getSelection(trialScopeKey)
      const running = Boolean(trialJob && !isTerminalJob(trialJob))
      const disabled = busy || running
      const showError = error => setNotice({ kind: 'error', text: errorGuide('保存或读取作品规划', error, '正式资料和旧稿没有改动', '请稍后再试') })
      const show = key => focus === 'all' || focus === key

      const load = async () => {
        try {
          const next = await call('getBlueprint', { workId })
          setData(next)
          setTrialChapterId(prev => prev || next.work.selectedChapterId || next.chapters?.[0]?.id || '')
          return next
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次'); return null }
      }
      useEffect(() => {
        let cancelled = false
        const boot = async () => {
          setLoading(true)
          try {
            const [next, bundle] = await Promise.all([
              call('getBlueprint', { workId }),
              call('getWork', { workId }),
            ])
            if (cancelled) return
            setData(next)
            setTrialChapterId(prev => prev || next.work.selectedChapterId || next.chapters?.[0]?.id || '')
            if (bundle?.activeJob && bundle.activeJob.mode === 'trial' && !isTerminalJob(bundle.activeJob)) setTrialJob(bundle.activeJob)
          } catch (error) { if (!cancelled) showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { if (!cancelled) setLoading(false) }
        }
        boot()
        return () => { cancelled = true }
      }, [workId])

      const syncTrialResult = async finalJob => {
        const next = await load()
        if (finalJob.trialId) {
          try { const full = await call('getTrial', { workId, trialId: finalJob.trialId }); setTrialTexts(prev => ({ ...prev, [finalJob.trialId]: full.trial.text })) } catch {}
        }
        if (finalJob.status === 'done') setNotice({ kind: 'success', text: finalJob.trialId ? `试写已保存为 ${finalJob.trialId}，旧试写保留。可阅读、反馈或确认。` : `整章草稿已保存为 ${finalJob.versionId}，可到“正文创作”点顶部刷新阅读；已确认试写开头原样保留。` })
        else if (finalJob.status === 'cancelled') setNotice({ kind: 'info', text: finalJob.trialId ? `试写已停止，已输出内容保留为残稿 ${finalJob.trialId}。` : finalJob.versionId ? `续写已停止，已输出内容保留为残稿 ${finalJob.versionId}。` : '已停止生成，尚未输出正文。' })
        else setNotice({ kind: 'error', text: `生成失败：${finalJob.error?.message || '未知错误'}${finalJob.trialId ? `；已输出内容保留为试写残稿 ${finalJob.trialId}` : finalJob.versionId ? `；残稿已保留为 ${finalJob.versionId}` : ''}。可重试或重新试写。` })
      }
      useEffect(() => {
        if (!trialJob || !trialJob.jobId || isTerminalJob(trialJob)) return undefined
        let cancelled = false
        const tick = async () => {
          try {
            const result = await call('getJob', { workId, jobId: trialJob.jobId })
            if (cancelled) return
            setTrialJob(result.job)
            if (isTerminalJob(result.job)) await syncTrialResult(result.job)
          } catch (error) { if (!cancelled) showError(new Error(`读取试写进度失败：${messageOf(error)}`)) }
        }
        const timer = setInterval(tick, 700)
        tick()
        return () => { cancelled = true; clearInterval(timer) }
      }, [trialJob?.jobId, trialJob?.status])
      useEffect(() => {
        if (!highlightVolumeId || !data) return
        const timer = setTimeout(() => {
          try {
            const target = document.querySelector?.(`[data-nw-outline-volume="${String(highlightVolumeId).replace(/["\\]/g, '')}"]`)
            target?.scrollIntoView?.({ block: 'center' })
          } catch {}
        }, 60)
        return () => clearTimeout(timer)
      }, [highlightVolumeId, data])

      const refresh = async () => { setBusy(true); try { await load() } finally { setBusy(false) } }

      const saveCanonical = async changes => {
        setBusy(true); setNotice(null)
        try {
          const result = await call('saveBlueprint', { workId, changes })
          await load(); setEditing(false)
          setNotice({ kind: 'success', text: `正式资料已保存，当前修订 ${result.blueprint?.revision ?? ''}。${result.revokedApprovalIds?.length ? '受影响章节的原批准已撤销，请重新确认。' : ''}` })
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }

      const changeUnit = unit => {
        setTrialUnit(unit)
        if (unit === 'chars') setTrialTarget(600)
        else if (unit === 'paragraphs') { setTrialAmount(4); setTrialTarget(1000) }
        else { setTrialAmount(1); setTrialTarget(800) }
      }
      const buildTrialPayload = selection => {
        const chosen = normalizeKnowledgeSelection(selection || trialSelection)
        const payload = {
          workId, chapterId: trialChapterId, unit: trialUnit, targetChars: Math.round(Number(trialTarget) || 600),
          instruction: trialInstruction,
          knowledgeIds: chosen.selected, excludedKnowledgeIds: chosen.excluded, overrideExceptionIds: chosen.overrideExceptionIds,
          references: taskReferences,
          ...(trialModelOverride ? { modelOverride: trialModelOverride } : {}),
        }
        if (trialUnit !== 'chars') payload.amount = Math.round(Number(trialAmount) || 1)
        return payload
      }
      const buildContinueTrialPayload = (trial, selection) => {
        const chosen = normalizeKnowledgeSelection(selection || knowledgeScopes.getSelection(`trial|${workId}|${trial.chapterId}`))
        return {
          workId, chapterId: trial.chapterId, mode: 'chapter', targetChars: 1500, instruction: '',
          continueFromTrialId: trial.id,
          knowledgeIds: chosen.selected, excludedKnowledgeIds: chosen.excluded, overrideExceptionIds: chosen.overrideExceptionIds,
          references: taskReferences,
          ...(trialModelOverride ? { modelOverride: trialModelOverride } : {}),
        }
      }
      const requestTrialPreview = async payload => {
        setNotice(null)
        try { await trialPreview.preview(payload) }
        catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') }
      }
      const buildTrialPreviewPayload = selection => ({ ...buildTrialPayload(selection), mode: 'trial' })
      const previewTrial = () => requestTrialPreview(buildTrialPreviewPayload(trialSelection))
      const previewContinueTrial = trial => requestTrialPreview(buildContinueTrialPayload(trial))
      const referencesKey = `${JSON.stringify(taskReferences)}|${notesRevision}`
      useEffect(() => {
        const base = trialPreview.previewState.payload
        if (!base || base.workId !== workId) return
        requestTrialPreview({ ...base, references: taskReferences })
      }, [referencesKey])
      const overrideTrialPreview = async item => {
        const base = trialPreview.previewState.payload
        if (!base || !item?.id) return
        const scopeKey = `trial|${workId}|${base.chapterId || trialChapterId}`
        const current = knowledgeScopes.getSelection(scopeKey)
        const next = knowledgeSelectionWithOverride(current, item.id, true)
        knowledgeScopes.replaceSelection(scopeKey, next)
        await requestTrialPreview({
          ...base,
          knowledgeIds: next.selected, excludedKnowledgeIds: next.excluded, overrideExceptionIds: next.overrideExceptionIds,
        })
      }
      const mutateTrialPreviewSelection = async (item, updater) => {
        const base = trialPreview.previewState.payload
        if (!base || !item?.id) return
        const scopeKey = `trial|${workId}|${base.chapterId || trialChapterId}`
        const next = normalizeKnowledgeSelection(updater(knowledgeScopes.getSelection(scopeKey)))
        knowledgeScopes.replaceSelection(scopeKey, next)
        await requestTrialPreview({
          ...base,
          knowledgeIds: next.selected, excludedKnowledgeIds: next.excluded, overrideExceptionIds: next.overrideExceptionIds,
        })
      }
      const excludeTrialPreviewItem = item => mutateTrialPreviewSelection(item, current => current.excluded.includes(item.id)
        ? { ...current, excluded: current.excluded.filter(id => id !== item.id) }
        : {
          ...current,
          excluded: [...current.excluded, item.id],
          selected: current.selected.filter(id => id !== item.id),
          overrideExceptionIds: current.overrideExceptionIds.filter(id => id !== item.id),
        })
      const manualTrialPreviewItem = item => mutateTrialPreviewSelection(item, current => ({
        ...current,
        selected: current.selected.includes(item.id) ? current.selected : [...current.selected, item.id],
        excluded: current.excluded.filter(id => id !== item.id),
      }))
      const startTrial = async () => {
        if (!trialChapterId) { setNotice({ kind: 'error', text: '请先选择试写章节。' }); return }
        setBusy(true); setNotice(null)
        try {
          const payload = buildTrialPayload(trialSelection)
          const result = await call('generateTrial', payload)
          setTrialJob(result.job)
          if (result?.job) onTaskReferencesCleared?.(workId)
          setNotice({ kind: 'info', text: `试写任务已开始，正在读取章纲、人物、文风与选中的学到的写法。旧试写不会被覆盖。${taskReferences.length ? '本次临时引用已随试写提交并清空。' : ''}` })
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const cancelTrial = async () => {
        if (!trialJob) return
        try {
          const result = await call('cancelJob', { workId, jobId: trialJob.jobId })
          setTrialJob(result.job)
          if (isTerminalJob(result.job)) await syncTrialResult(result.job)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') }
      }
      const retryTrial = async () => {
        if (!trialJob || running) return
        setBusy(true); setNotice(null)
        try {
          const result = await call('retryJob', { workId, jobId: trialJob.jobId })
          setTrialJob(result.job)
          setNotice({ kind: 'info', text: '已按同一组参数重试；新试写另存，旧稿保留。' })
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const expandTrial = async trialId => {
        try {
          const full = await call('getTrial', { workId, trialId })
          setTrialTexts(prev => ({ ...prev, [trialId]: full.trial.text }))
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') }
      }
      const continueTrial = async trial => {
        if (running) return
        setBusy(true); setNotice(null)
        try {
          const result = await call('generate', buildContinueTrialPayload(trial))
          setTrialJob(result.job)
          if (result?.job) onTaskReferencesCleared?.(workId)
          setNotice({ kind: 'info', text: `已开始从确认的试写开头续完整章；开头会原样保留，成功后另存为新章节版本。${taskReferences.length ? '本次临时引用已随任务提交并清空。' : ''}` })
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }

      if (loading) return h('div', { className: 'nw-muted', role: 'status' }, '正在读取作品规划…')
      if (!data) return h('div', { className: 'nw-body' }, h(Notice, { notice, onDismiss: () => setNotice(null) }))
      const bp = data.blueprint || {}
      const bpChapterIndex = nwBuildChapterIndex([...(data.chapters || []), ...(bp.chapters || [])], { fullDirectory: true })
      const bpChapterName = (chapterId, recordedTitle = '') => nwChapterDisplayName(chapterId || '', bpChapterIndex, { recordedTitle })
      const outlinesById = Object.fromEntries((bp.chapters || []).map(item => [item.chapterId, item]))
      const activeApprovalFor = chapterId => (data.approvals || []).find(item => (item.chapterIds || []).includes(chapterId)) || null
      const shownChapters = (bp.chapters || []).length > 0
        ? bp.chapters
        : (data.chapters || []).slice(0, 1).map(chapter => ({ chapterId: chapter.id, title: chapter.title, _empty: true }))
      const pending = data.pendingProposals || []
      const resolved = (data.proposals || []).filter(item => item.status !== 'pending').slice(0, 12)
      const activeChapter = (data.chapters || []).find(item => item.id === trialChapterId) || null
      const currentOutline = activeChapter ? outlinesById[activeChapter.id] : null
      const currentTrialPreviewState = trialPreview.forPayload(buildTrialPreviewPayload(trialSelection))
      const lastTrialPreviewState = trialPreview.previewState
      const shownTrialPreviewState = currentTrialPreviewState || (lastTrialPreviewState.payload?.continueFromTrialId && lastTrialPreviewState.payload?.workId === workId ? lastTrialPreviewState : null)
      const refreshShownTrialPreview = () => {
        const base = shownTrialPreviewState?.payload
        if (!base) return
        if (base.continueFromTrialId) {
          const chosen = knowledgeScopes.getSelection(`trial|${workId}|${base.chapterId}`)
          return requestTrialPreview(buildContinueTrialPayload({ id: base.continueFromTrialId, chapterId: base.chapterId }, chosen))
        }
        return previewTrial()
      }
      const renderDiscussions = (data.discussions || []).length > 0 ? h('div', { className: 'nw-section-block' },
        h('div', { className: 'nw-section-title' }, '最近讨论记录'),
        h('div', { className: 'nw-list' }, (data.discussions || []).slice(0, 8).map(item => h('details', { key: item.id, className: 'nw-item' },
          h('summary', { style: { cursor: 'pointer', fontSize: 'var(--nw-action)' } }, `第 ${item.round} 轮 · ${item.mode === 'continuation' ? '续写' : '原创'} · ${fmtTime(item.createdAt)}`),
          h('div', { className: 'nw-small', style: { marginTop: 6 } },
            item.authorMessage ? h('div', null, h('span', { className: 'nw-muted' }, '作者：'), item.authorMessage) : null,
            item.assistantSummary ? h('div', { style: { marginTop: 4 } }, h('span', { className: 'nw-muted' }, 'AI：'), item.assistantSummary) : null,
            item.observations?.length ? h('div', { style: { marginTop: 4 } }, h('span', { className: 'nw-muted' }, '观察 / 矛盾：'), h('ul', { style: { margin: '2px 0 0 16px', padding: 0 } }, item.observations.map((line, i) => h('li', { key: i }, line)))) : null,
            item.tradeoffs?.length ? h('div', { style: { marginTop: 4 } }, h('span', { className: 'nw-muted' }, '取舍：'), h('ul', { style: { margin: '2px 0 0 16px', padding: 0 } }, item.tradeoffs.map((line, i) => h('li', { key: i }, line)))) : null,
            item.questions?.length ? h('div', { style: { marginTop: 4 } }, h('span', { className: 'nw-muted' }, '待回答：'), h('ul', { style: { margin: '2px 0 0 16px', padding: 0 } }, item.questions.map((q, i) => h('li', { key: i }, `${q.question}${q.why ? `（${q.why}）` : ''}`)))) : null,
            item.knowledgeSuggestions?.length ? h('div', { style: { marginTop: 4 } }, h('span', { className: 'nw-muted' }, '学到的写法：'), h('ul', { style: { margin: '2px 0 0 16px', padding: 0 } }, item.knowledgeSuggestions.map((k, i) => h('li', { key: i }, `${k.name}${k.reason ? `：${k.reason}` : ''}（${k.decision === 'adopted' ? '作者采用' : k.decision === 'declined' ? '作者未采用' : '推荐，待作者决定'}）`)))) : null))))) : null

      const formalBlocks = []
      if (show('concept')) formalBlocks.push(h('div', { key: 'direction' },
        h('div', { className: 'nw-section-title' }, '正式创作方向'),
        bpValueRows(BP_POSITIONING_FIELDS, bp.positioning)))
      if (show('world')) formalBlocks.push(h('div', { key: 'world' },
        h('div', { className: 'nw-section-title' }, '正式世界观'),
        bpValueRows(BP_WORLD_FIELDS, bp.world)))
      if (show('plot')) formalBlocks.push(h('div', { key: 'outline' },
        h('div', { className: 'nw-section-title' }, '正式总纲与篇幅'),
        bpValueRows(BP_OUTLINE_FIELDS, bp.outline),
        h('dl', { className: 'nw-kv' },
          h('dt', null, '计划总章数'), h('dd', null, bp.outline?.plannedChapters ? `${bp.outline.plannedChapters} 章` : '尚未确定'),
          h('dt', null, '预计剩余章数'), h('dd', null, bp.outline?.remainingChapters ? `${bp.outline.remainingChapters} 章` : '尚未确定'))))
      if (show('characters')) formalBlocks.push(h('div', { key: 'characters' },
        h('div', { className: 'nw-section-title' }, `正式人物（${bp.characters?.length || 0}）`),
        (bp.characters?.length || 0) === 0 ? h('div', { className: 'nw-muted nw-small' }, '尚未确认人物。') : (bp.characters || []).map((character, index) => h('details', { key: character.id || index, className: 'nw-item' },
          h('summary', { style: { cursor: 'pointer' } }, `${character.name}${character.role ? ` · ${character.role}` : ''}`),
          h('div', { className: 'nw-small', style: { marginTop: 6 } }, [
            ['identity', '身份'], ['desire', '欲望'], ['need', '需要'], ['fear', '恐惧'], ['flaw', '缺陷'], ['arc', '成长弧'], ['voice', '口吻'], ['secrets', '秘密 / 暂缓揭晓'], ['relationships', '关系'], ['notes', '备注'],
          ].filter(([key]) => character[key]).map(([key, label]) => h('div', { key }, h('span', { className: 'nw-muted' }, `${label}：`), character[key])))))))
      if (show('plot')) formalBlocks.push(h('div', { key: 'volumes' },
        h('div', { className: 'nw-section-title' }, `正式分卷（${bp.volumes?.length || 0}）`),
        (bp.volumes?.length || 0) === 0 ? h('div', { className: 'nw-muted nw-small' }, '尚未确认分卷。') : (bp.volumes || []).map((volume, index) => h('details', { key: volume.id || index, className: 'nw-item', open: volume.id === highlightVolumeId || undefined, 'data-nw-outline-volume': volume.id || undefined },
          h('summary', { style: { cursor: 'pointer' } }, `第 ${volume.order || index + 1} 卷《${volume.title}》${volume.startChapter ? ` · 第 ${volume.startChapter}–${volume.endChapter || '?'} 章` : ''}`),
          h('div', { className: 'nw-small', style: { marginTop: 6 } }, [
            ['summary', '概要'], ['conflict', '核心冲突'], ['arc', '卷内变化'], ['ending', '本卷落点'],
          ].filter(([key]) => volume[key]).map(([key, label]) => h('div', { key }, h('span', { className: 'nw-muted' }, `${label}：`), volume[key])))))))
      const formalSection = formalBlocks.flatMap((block, index) => index === 0 ? [block] : [h('hr', { key: `section-hr-${index}`, className: 'nw-divider' }), block])

      return h(React.Fragment, null,
        h(Notice, { notice, onDismiss: () => setNotice(null) }),
        h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', null,
              h('div', { className: 'nw-item-title', style: { fontSize: 'var(--nw-heading)' } }, focus === 'concept' ? '构思与方向' : focus === 'characters' ? '正式人物' : focus === 'world' ? '世界观' : focus === 'plot' ? '剧情与章纲' : '作品规划'),
              h('div', { className: 'nw-muted nw-small' }, `${workTitle} · ${bp.mode === 'continuation' ? '续写模式' : '原创模式'} · 正式修订 ${bp.revision || 0} · 更新于 ${fmtTime(data.updatedAt)}`)),
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: disabled, onClick: refresh }, '刷新'),
              !editing ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: disabled, onClick: () => setEditing(true) }, '编辑正式资料') : null)),
          h('div', { className: 'nw-row' },
            h('span', { className: `nw-tag ${bp.mode === 'continuation' ? 'nw-tag-accent' : ''}` }, bp.mode === 'continuation' ? '续写已有小说' : '原创小说'),
            h('span', { className: 'nw-tag' }, `已批准 ${data.approvedChapterIds?.length || 0} 章`),
            h('span', { className: 'nw-tag' }, `待确认的修改 ${pending.length}`),
            h('span', { className: 'nw-tag' }, `试写 ${(data.trials || []).length}`)),
          h('div', { className: 'nw-muted nw-small' }, bp.mode === 'continuation'
            ? '续写先阅读原书档案与原文资料，讨论保留、改变、剩余篇幅与结局，认可方向后再确认总纲与卷纲。'
            : '原创从灵感开始，每轮只问少量关键问题；作者认可定位、人物、主线与结局倾向后再确认。')),
        editing ? h(BlueprintEditor, { state: data, busy: disabled, onSave: saveCanonical, onCancel: () => setEditing(false) }) : h('div', { className: 'nw-section-block' }, formalSection),
        show('plot') ? h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, `章纲与批准范围 · 已批准 ${data.approvedChapterIds?.length || 0} 章`),
            h('span', { className: 'nw-muted nw-small' }, '已批准：' + ((data.approvedChapterIds || []).map(id => bpChapterName(id)).join('、') || '暂无'))),
          (data.approvals || []).map(approval => h('div', { key: approval.id, className: 'nw-alert nw-alert-success' },
            h('div', null, `批准 ${(approval.chapterIds || []).map(id => bpChapterName(id)).join('、')}${approval.constraints ? ` · 关键约束：${approval.constraints}` : ' · 未另加约束'}`),
            h('div', { className: 'nw-muted nw-small' }, `${fmtTime(approval.approvedAt)}${approval.derivedFrom ? ' · 原连续批准保留的未改动部分' : ''}`))),
          shownChapters.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '还没有章节。') : shownChapters.map(item => {
            if (item._empty) return h('div', { key: item.chapterId, className: 'nw-item' },
            h('div', { className: 'nw-item-title' }, item.title || NW_CHAPTER_PENDING_TEXT),
              h('div', { className: 'nw-muted nw-small' }, '尚未确认章纲。可以先在对话里讨论，或点“编辑正式资料”直接填写章纲。'))
            const approval = activeApprovalFor(item.chapterId)
            const approved = (data.approvedChapterIds || []).includes(item.chapterId)
            return h('details', { key: item.chapterId, className: 'nw-item', open: approved || (bp.chapters || []).length <= 2 },
              h('summary', { style: { cursor: 'pointer' } },
            h('span', { style: { fontWeight: 600 } }, item.title || NW_CHAPTER_PENDING_TEXT),
                ' ', h('span', { className: `nw-tag ${approved ? 'nw-tag-accent' : ''}` }, approved ? '已批准' : '章纲已确认，未批准'),
                item.calmChapter ? h('span', { className: 'nw-tag', style: { marginLeft: 4 } }, '平静章') : null),
              h('div', { style: { marginTop: 7 } },
                bpValueRows(BP_CHAPTER_FIELDS, item),
                approval?.constraints ? h('div', { className: 'nw-small', style: { marginTop: 5 } }, h('span', { className: 'nw-muted' }, '已批准关键约束：'), approval.constraints) : null,
                h(ChapterApprovalBox, { call, workId, chapterId: item.chapterId, chapterName: item.title || bpChapterName(item.chapterId), approved, currentConstraints: approval?.constraints || '', busy: disabled, setNotice, onChanged: load })))
          })) : null,
        show('concept') ? h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, `待确认的修改（${pending.length}）`),
          h('div', { className: 'nw-muted nw-small' }, '待确认的修改不会自动改动正式资料。'),
          pending.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '没有待确认的修改。') : h('div', { className: 'nw-list' }, pending.map(proposal => h(ProposalCard, { key: `${proposal.id}:${proposal.updatedAt}`, call, workId, proposal, busy: disabled, setNotice, onChanged: load }))),
          resolved.length > 0 ? h('details', null,
            h('summary', { style: { cursor: 'pointer', fontSize: 'var(--nw-action)' } }, `已处理的修改建议（最近 ${resolved.length} 条）`),
            h('div', { className: 'nw-list', style: { marginTop: 6 } }, resolved.map(proposal => h('div', { key: proposal.id, className: 'nw-item' },
              h('div', { className: 'nw-row-between' }, h('div', { className: 'nw-item-title' }, proposal.title), h('span', { className: `nw-tag ${proposal.status === 'accepted' ? 'nw-tag-accent' : 'nw-tag-error'}` }, bpProposalStatus(proposal.status))),
              proposal.summary ? h('div', { className: 'nw-muted nw-small' }, proposal.summary) : null,
              proposal.resolution?.note ? h('div', { className: 'nw-muted nw-small' }, `作者决定：${proposal.resolution.note}`) : null)))) : null) : null,
        show('concept') ? h('div', { className: 'nw-section-block' },
          h('div', { className: 'nw-section-title' }, '受控试写'),
          h('div', { className: 'nw-muted nw-small' }, '试写使用已确认的章纲、人物、世界观与选中的写法；只保存为试写版本，不改正文。'),
          !currentOutline ? h('div', { className: 'nw-alert nw-alert-warn' }, `${activeChapter?.title || bpChapterName(trialChapterId)} 还没有正式章纲，暂时不能试写。先讨论并确认章纲。`) : null,
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 150px' } }, field('试写章节', h('select', { className: 'nw-select', value: trialChapterId, disabled, onChange: e => setTrialChapterId(e.target.value) },
              (data.chapters || []).map(item => h('option', { key: item.id, value: item.id }, nwChapterDisplayName(item, bpChapterIndex)))))),
            h('div', { style: { flex: '1 1 110px' } }, field('长度单位', h('select', { className: 'nw-select', value: trialUnit, disabled, onChange: e => changeUnit(e.target.value) },
              h('option', { value: 'chars' }, '字数'), h('option', { value: 'paragraphs' }, '自然段数'), h('option', { value: 'scenes' }, '连续场景数'))))),
          h('div', { className: 'nw-row' },
            trialUnit !== 'chars' ? h('div', { style: { flex: '1 1 90px' } }, field(trialUnit === 'paragraphs' ? '自然段数' : '场景数',
              h('input', { className: 'nw-input', type: 'number', min: 1, max: trialUnit === 'paragraphs' ? 24 : 8, disabled, value: trialAmount, onChange: e => setTrialAmount(e.target.value) }))) : null,
          h('div', { style: { flex: '1 1 110px' } }, field(trialUnit === 'chars' ? '目标字数（80–6000）' : '大致字数（可调）',
              h('input', { className: 'nw-input', type: 'number', min: 80, max: 6000, disabled, value: trialTarget, onChange: e => setTrialTarget(e.target.value) })))),
          field('本次试写焦点', h('textarea', { className: 'nw-textarea', rows: 2, disabled, value: trialInstruction, placeholder: '例如：先试雨夜拆信前的犹豫；少解释，多动作；不要揭晓寄信人。', onChange: e => setTrialInstruction(e.target.value) })),
          h(ModelOverrideControl, { call, value: trialModelOverride, onChange: setTrialModelOverride, disabled, label: '本次试写模型' }),
          h('div', { className: 'nw-section-title' }, '学徒写法选用（手选 / 本次不用 / 仅本次覆盖例外）'),
          h(KnowledgeSelectionControls, {
            items: knowledgeLibrary.items, loading: knowledgeLibrary.loading, error: knowledgeLibrary.error,
            selection: trialSelection, disabled, onReload: knowledgeLibrary.reload,
            onChange: next => knowledgeScopes.replaceSelection(trialScopeKey, next),
          }),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: disabled || !trialChapterId, onClick: previewTrial }, '预览这次试写参考'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: disabled || !trialChapterId, onClick: startTrial }, running ? '试写生成中…' : '开始试写'),
            h('span', { className: 'nw-muted nw-small' }, '预览不调用模型；旧试写不覆盖，失败残稿也会保存。')),
          shownTrialPreviewState ? h(ContextPreviewCard, {
            result: shownTrialPreviewState.result, loading: shownTrialPreviewState.loading, error: shownTrialPreviewState.error,
            title: shownTrialPreviewState.payload?.continueFromTrialId
              ? '由已确认试写续写整章的参考预览'
              : `试写参考预览 · ${bpChapterName(data.chapters?.find(item => item.id === trialChapterId) || trialChapterId, activeChapter?.title || '')}`,
            onRefresh: refreshShownTrialPreview,
            onClose: trialPreview.clear,
            onOverrideException: overrideTrialPreview,
            onExcludeTechnique: excludeTrialPreviewItem,
            onManualTechnique: manualTrialPreviewItem,
            onRemoveReference: onRemoveTaskReference,
            refreshDisabled: disabled,
          }) : null,
          trialJob ? h('div', { className: 'nw-section-block nw-stack-sm', role: 'status', 'aria-live': 'polite' },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-section-title' }, trialJob.mode === 'trial' ? '试写进度' : '由试写续写整章 · 进度'),
              h('span', { className: `nw-tag ${trialJob.status === 'done' ? 'nw-tag-accent' : trialJob.status === 'failed' ? 'nw-tag-error' : ''}` }, statusText(trialJob))),
            h('div', { className: 'nw-muted nw-small' }, `目标约 ${trialJob.request?.targetChars || '?'} 字 · 已接收 ${trialJob.chars || 0} 字${trialJob.actual ? ` · ${requestedModelLine(trialJob.actual, trialJob.hostActualModel)}` : ''}`),
            h('div', { className: 'nw-progress', role: 'progressbar', 'aria-label': '试写进度', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.min(100, Math.round(((trialJob.chars || 0) / Math.max(1, trialJob.request?.targetChars || 1)) * 100)) },
              h('div', { className: `nw-progress-fill ${running && !trialJob.chars ? 'indeterminate' : ''}`, style: { width: `${running && !trialJob.chars ? 36 : Math.min(100, Math.round(((trialJob.chars || 0) / Math.max(1, trialJob.request?.targetChars || 1)) * 100))}%` } })),
            trialJob.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, trialJob.error.message || '生成失败。') : null,
            h('div', { className: 'nw-row' },
              running ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', onClick: cancelTrial }, '停止生成') : null,
              !running ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: retryTrial }, '重试') : null,
              trialJob.usage ? h('span', { className: 'nw-muted nw-small' }, usageLine(trialJob.usage, '本次用量')) : null),
            trialJob.context ? h(ContextUsage, { context: trialJob.context, title: '试写资料与请求记录' }) : null) : null,
          (data.trials || []).length === 0 ? h('div', { className: 'nw-muted nw-small' }, '还没有试写版本。先在上方选好章节和本次重点，再点“开始试写”。') : h('div', { className: 'nw-list' }, (data.trials || []).map(trial => h(TrialCard, {
            key: trial.id, call, workId, trial, fullText: trialTexts[trial.id], onExpand: expandTrial,
            onChanged: load, onContinue: continueTrial, onPreviewContinue: previewContinueTrial, jobRunning: running, setNotice, busy,
          })))) : null,
        show('concept') ? renderDiscussions : null)
    }
