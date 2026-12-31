
    function Icon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('path', { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15.5H6.5A2.5 2.5 0 0 0 4 21z' }),
      h('path', { d: 'M4 18.5A2.5 2.5 0 0 1 6.5 16H20' }),
      h('path', { d: 'M8.5 7.5h7M8.5 11h5' }))
    }

    function ApprenticeIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('path', { d: 'M3 9.5 12 5l9 4.5-9 4.5z' }),
      h('path', { d: 'M7 12v4.2c1.4 1 3 1.5 5 1.5s3.6-.5 5-1.5V12' }),
      h('path', { d: 'M21 9.5v5' }))
    }

    function DockIcon({ name, size = 18 }) {
      const paths = {
        chart: [h('path', { key: 'a', d: 'M4 4v16h17M8 16v-5m5 5V5m5 11V8' })],
        trash: [h('path', { key: 'a', d: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7' })],
        target: [h('circle', { key: 'c', cx: 12, cy: 12, r: 7 }), h('circle', { key: 'd', cx: 12, cy: 12, r: 2 }), h('path', { key: 'p', d: 'M12 2v3M12 19v3M2 12h3M19 12h3' })],
        sparkles: [h('path', { key: 'a', d: 'M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z' }), h('path', { key: 'b', d: 'M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z' })],
        list: [h('path', { key: 'a', d: 'M8 6h12M8 12h12M8 18h12' }), h('path', { key: 'b', d: 'M4 6h.01M4 12h.01M4 18h.01' })],
        users: [h('circle', { key: 'a', cx: 9, cy: 8, r: 3 }), h('path', { key: 'b', d: 'M3 20c0-3 2.5-5 6-5s6 2 6 5' }), h('path', { key: 'c', d: 'M16 5.5a3 3 0 0 1 0 5.8' }), h('path', { key: 'd', d: 'M17 15c2.4.4 4 1.8 4 4.5' })],
        globe: [h('circle', { key: 'a', cx: 12, cy: 12, r: 9 }), h('path', { key: 'b', d: 'M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18' })],
        book: [h('path', { key: 'a', d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15.5H6.5A2.5 2.5 0 0 0 4 21z' }), h('path', { key: 'b', d: 'M4 18.5A2.5 2.5 0 0 1 6.5 16H20' })],
        flag: [h('path', { key: 'a', d: 'M5 21V4' }), h('path', { key: 'b', d: 'M5 4h11l-2 4 2 4H5' })],
        check: [h('path', { key: 'a', d: 'M4 12.5l5 5L20 6.5' }), h('path', { key: 'b', d: 'M4 5h8' })],
        checkCircle: [h('circle', { key: 'a', cx: 12, cy: 12, r: 9 }), h('path', { key: 'b', d: 'M8 12.5l2.7 2.7L16 9.5' })],
        ai: [h('path', { key: 'a', d: 'M12 2l2.2 6.3L20 10.5l-5.8 2.2L12 19l-2.2-6.3L4 10.5l5.8-2.2z' }), h('path', { key: 'b', d: 'M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z' })],
        chevronLeft: [h('path', { key: 'a', d: 'M14.5 6l-6 6 6 6' })],
        chevronRight: [h('path', { key: 'a', d: 'M9.5 6l6 6-6 6' })],
        plus: [h('path', { key: 'a', d: 'M12 5v14M5 12h14' })],
        undo: [h('path', { key: 'a', d: 'M9 7l-5 5 5 5' }), h('path', { key: 'b', d: 'M4 12h9a5 5 0 0 1 5 5' })],
        redo: [h('path', { key: 'a', d: 'M15 7l5 5-5 5' }), h('path', { key: 'b', d: 'M20 12h-9a5 5 0 0 0-5 5' })],
        format: [h('path', { key: 'a', d: 'M5 6h14M5 12h9M5 18h7' }), h('path', { key: 'b', d: 'M18 11.5l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z' })],
        replace: [h('path', { key: 'a', d: 'M4 7h12M4 7l3-3M4 7l3 3' }), h('path', { key: 'b', d: 'M20 17H8M20 17l-3-3M20 17l-3 3' })],
        split: [h('path', { key: 'a', d: 'M4 5h16v14H4zM12 5v14' }), h('path', { key: 'b', d: 'M7 9h2M7 12h2M15 9h2M15 12h2' })],
        focus: [h('path', { key: 'a', d: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5' })],
        history: [h('path', { key: 'a', d: 'M4 12a8 8 0 1 0 2.3-5.6L4 8M4 4v4h4' }), h('path', { key: 'b', d: 'M12 8v4l3 2' })],
        more: [h('path', { key: 'a', d: 'M5 12h.01M12 12h.01M19 12h.01', strokeWidth: 2.2 })],
        search: [h('circle', { key: 'a', cx: 11, cy: 11, r: 6 }), h('path', { key: 'b', d: 'M16 16l4 4' })],
        theme: [h('circle', { key: 'a', cx: 12, cy: 12, r: 4 }), h('path', { key: 'b', d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' })],
        save: [h('path', { key: 'a', d: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6' })],
        clock: [h('circle', { key: 'a', cx: 12, cy: 12, r: 9 }), h('path', { key: 'b', d: 'M12 7v5l3 2' })],
        refresh: [h('path', { key: 'a', d: 'M20 6v5h-5M4 18v-5h5' }), h('path', { key: 'b', d: 'M6.1 9a7 7 0 0 1 11.5-2.6L20 11M4 13l2.4 4.6A7 7 0 0 0 17.9 15' })],
        lock: [h('path', { key: 'a', d: 'M7 11V8a5 5 0 0 1 10 0v3' }), h('path', { key: 'b', d: 'M5 11h14v9H5z' })],
        file: [h('path', { key: 'a', d: 'M6 3h8l4 4v14H6zM14 3v5h5' }), h('path', { key: 'b', d: 'M9 13h6M9 17h4' })],
        settings: [h('path', { key: 'a', d: 'M4 7h9M18 7h2M4 17h2M10 17h10' }), h('circle', { key: 'b', cx: 16, cy: 7, r: 2.2 }), h('circle', { key: 'c', cx: 8, cy: 17, r: 2.2 })],
        warning: [h('path', { key: 'a', d: 'M12 3L2.8 20h18.4z' }), h('path', { key: 'b', d: 'M12 9v5M12 17h.01' })],
        info: [h('circle', { key: 'a', cx: 12, cy: 12, r: 9 }), h('path', { key: 'b', d: 'M12 11v6M12 7.5h.01' })],
      }
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, paths[name] || paths.book)
    }

    const DOCK_TOOL_GROUPS = [
      { label: '当前', items: [{ key: 'goal', label: '目标', title: '本章目标', icon: 'target' }] },
      { label: '资料', items: [
        { key: 'concept', label: '构思', title: '构思与方向', icon: 'sparkles' },
        { key: 'outline', label: '大纲', title: '大纲与章纲', icon: 'list' },
        { key: 'characters', label: '人物', title: '人物', icon: 'users' },
        { key: 'world', label: '设定', title: '设定', icon: 'globe' },
      ] },
      { label: '线索', items: [
        { key: 'memory', label: '前情', title: '前情', icon: 'book' },
        { key: 'foreshadow', label: '伏笔', title: '伏笔', icon: 'flag' },
      ] },
      { label: '打磨', items: [
        { key: 'review', label: '校对/审稿', title: '校对/审稿', icon: 'check' },
        { key: 'ai', label: 'AI', title: 'AI 写作', icon: 'ai' },
      ] },
      { label: '随手记', items: [
        { key: 'notes', label: '灵感', title: '灵感便笺', icon: 'sparkles' },
      ] },
    ]
    const DOCK_TOOL_KEYS = DOCK_TOOL_GROUPS.flatMap(group => group.items.map(item => item.key))
    const DOCK_TOOL_ITEMS = DOCK_TOOL_GROUPS.flatMap(group => group.items)
    const DOCK_DETAIL_KEYS = DOCK_TOOL_KEYS.filter(key => key !== 'ai')
    const COMMON_DOCK_TOOLS = ['outline', 'characters', 'world', 'foreshadow', 'notes']
      .map(key => DOCK_TOOL_ITEMS.find(item => item.key === key))
      .filter(Boolean)

    function Title({ t }) {
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', minWidth: 0 } },
        h('span', { className: 'nw-brand-icon' }, h(Icon, { size: 14 })),
        h('span', { style: { overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } }, t('tab.title')))
    }

    function messageOf(error, fallback = '操作失败。') {
      if (!error) return fallback
      if (typeof error === 'string') return error
      return error.message || error.error || fallback
    }

    const PURPOSE_OPTIONS = [['write', '我要续写'], ['learn', '只供学徒学习'], ['both', '两者都要']]
    function purposeText(value) {
      return value === 'write' ? '续写' : value === 'learn' ? '仅供学习' : value === 'both' ? '续写 + 学习' : ''
    }
    function fmtBytes(value) {
      const bytes = Number(value) || 0
      if (bytes < 1024) return `${bytes} B`
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
      return `${(bytes / 1024 / 1024).toFixed(1)} MB`
    }
    function readFileBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(reader.error || new Error('读取文件失败。'))
        reader.onload = () => {
          const value = String(reader.result || '')
          const comma = value.indexOf(',')
          if (comma < 0) reject(new Error('无法读取文件内容。'))
          else resolve(value.slice(comma + 1))
        }
        reader.readAsDataURL(file)
      })
    }

    let timeFormatter = null
    let fullTimeFormatter = null
    let numberFormatter = null
    const fmtTimeCache = new Map()
    const fullTimeCache = new Map()
    const fmtNumberCache = new Map()
    function cachedFormat(cache, key, compute, limit = 800) {
      if (key === null || key === undefined) return compute()
      const hit = cache.get(key)
      if (hit !== undefined) return hit
      const value = compute()
      if (cache.size >= limit) cache.clear()
      cache.set(key, value)
      return value
    }
    function fmtTime(value) {
      if (!value) return ''
      const key = typeof value === 'object' ? null : value
      return cachedFormat(fmtTimeCache, key, () => {
        const date = new Date(value)
        if (!Number.isFinite(date.getTime())) return 'Invalid Date'
        try {
          if (!timeFormatter) timeFormatter = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
          return timeFormatter.format(date)
        } catch { return String(value) }
      }, 300)
    }
    function fmtNumber(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return '0'
      return cachedFormat(fmtNumberCache, number, () => {
        if (!numberFormatter) numberFormatter = new Intl.NumberFormat('zh-CN')
        return numberFormatter.format(Math.round(number))
      }, 1500)
    }
    function signedNumber(value) {
      const number = Number(value) || 0
      return `${number > 0 ? '+' : ''}${fmtNumber(number)}`
    }
    function localDayKey(date = new Date()) {
      const pad = value => String(value).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    }

    function kindText(kind) { return kind === 'imported' ? '导入' : '原创' }
    const NW_CHAPTER_PENDING_TEXT = '章节信息待加载'
    const NW_CHAPTER_MISSING_TEXT = '来源章节不可用'
    const NW_CHAPTER_MARKER = /^\s*(?:第\s*[0-9０-９零〇一二两三四五六七八九十百千万]+\s*[章节回卷部篇集幕话]|序章|序幕|序言|楔子|引子|前言|后记|尾声|终章|番外|外传|特别篇|附录|人物表|设定集)/
    const NW_FORESHADOW_STATUS_SHORT = { open: '推进中', deferred: '暂缓', resolved: '已回收' }
    function nwChapterNumberText(number) {
      const n = Number(number)
      return Number.isFinite(n) && n > 0 ? `第${Math.floor(n)}章` : ''
    }
    function nwChapterHasMarker(title) { return NW_CHAPTER_MARKER.test(String(title || '')) }
    function nwChapterLabelFromTitle(title, number) {
      const raw = String(title || '').trim()
      if (!raw) return nwChapterNumberText(number)
      if (nwChapterHasMarker(raw)) return raw
      const prefix = nwChapterNumberText(number)
      return prefix ? `${prefix} ${raw}` : raw
    }
    // 章号只按当前目录位置（或记录中的 order）计算，绝不从内部 ID 的数字猜章号。
    function nwBuildChapterIndex(chapters, options = {}) {
      const map = new Map()
      const list = Array.isArray(chapters) ? chapters : []
      const fullDirectory = options.fullDirectory === true
      list.forEach((item, position) => {
        if (!item || typeof item !== 'object') return
        const id = String(item.id || item.chapterId || item.chapter_id || '').trim()
        if (!id || map.has(id)) return
        const orderRaw = Number(item.order ?? item.index ?? item.number)
        const number = fullDirectory ? position + 1 : (Number.isFinite(orderRaw) && orderRaw > 0 ? orderRaw : position + 1)
        map.set(id, { id, title: String(item.title || '').trim(), number, order: Number.isFinite(orderRaw) ? orderRaw : number })
      })
      return map
    }
    function nwMergeChapterIndexes(...indexes) {
      const merged = new Map()
      for (const index of indexes) {
        if (!index || typeof index.entries !== 'function') continue
        for (const [id, entry] of index.entries()) if (!merged.has(id)) merged.set(id, entry)
      }
      return merged
    }
    function nwChapterDisplayName(chapterOrId, index, options = {}) {
      const raw = chapterOrId && typeof chapterOrId === 'object' ? chapterOrId : null
      const id = String(raw ? (raw.id || raw.chapterId || '') : (chapterOrId || '')).trim()
      const map = index && typeof index.get === 'function' ? index : null
      const loaded = Boolean(map && map.size > 0)
      const entry = id && loaded ? map.get(id) : null
      const recordedRaw = String(options.recordedTitle || raw?.recordedTitle || '').trim()
      let base = ''
      let currentRaw = ''
      if (entry) {
        currentRaw = entry.title
        base = nwChapterLabelFromTitle(entry.title, entry.number)
      } else if (raw) {
        currentRaw = String(raw.title || '').trim()
        if (currentRaw) {
          const number = Number(raw.order ?? raw.index ?? raw.number)
          base = nwChapterLabelFromTitle(currentRaw, Number.isFinite(number) && number > 0 ? number : 0)
        } else base = loaded && id ? NW_CHAPTER_MISSING_TEXT : NW_CHAPTER_PENDING_TEXT
      } else if (id) base = loaded ? NW_CHAPTER_MISSING_TEXT : NW_CHAPTER_PENDING_TEXT
      else return ''
      if (!base) base = NW_CHAPTER_PENDING_TEXT
      if (recordedRaw && id && entry) {
        const recordedIsId = recordedRaw === id || /^ch_[A-Za-z0-9_-]+$/.test(recordedRaw)
        const recordedDisplay = nwChapterLabelFromTitle(recordedRaw, entry.number)
        const currentDisplay = nwChapterLabelFromTitle(currentRaw, entry.number)
        if (!recordedIsId && recordedDisplay && recordedDisplay !== currentDisplay && recordedRaw !== currentRaw) {
          return `${base}（记录时：${recordedDisplay}）`
        }
      }
      return base
    }
    function nwVersionOrdinal(versionId) {
      const match = /^v0*(\d+)$/i.exec(String(versionId || '').trim())
      if (!match) return 0
      const n = Number(match[1])
      return Number.isFinite(n) && n > 0 ? n : 0
    }
    function nwVersionDisplayName(versionId, versionMeta) {
      const raw = versionId && typeof versionId === 'object' ? versionId : null
      const id = String(raw ? (raw.id || raw.versionId || '') : (versionId || '')).trim()
      if (id === 'original') return '导入原文'
      if (!id || id === 'empty') return '空白底稿'
      const ordinal = nwVersionOrdinal(id)
      if (ordinal) return `第${ordinal}版`
      const meta = raw || (versionMeta && typeof versionMeta === 'object' ? versionMeta : null)
      if (meta) {
        const named = [meta.displayName, meta.label, meta.name, meta.title].find(value => typeof value === 'string' && value.trim() && value.trim() !== id)
        if (named) return named.trim()
        const hasKind = Boolean(meta.kind || meta.source || meta.complete === false)
        const kind = hasKind ? versionKindText(meta) : ''
        const time = meta.createdAt ? fmtTime(meta.createdAt) : ''
        if (kind && time) return `${kind} · ${time}`
        if (kind) return kind
        if (time) return `非标准版本 · ${time}`
      }
      return '非标准版本'
    }
    function nwFindVersionMeta(versionId, ...sources) {
      const id = String(versionId || '').trim()
      if (!id) return null
      for (const source of sources) {
        const list = Array.isArray(source) ? source : (Array.isArray(source?.versions) ? source.versions : [])
        const hit = list.find(version => version && String(version.id) === id)
        if (hit) return hit
      }
      return null
    }
    function nwVersionLabelFor(versionId, ...sources) {
      const id = String(versionId || '').trim()
      if (!id) return '空白底稿'
      return nwVersionDisplayName(id, nwFindVersionMeta(id, ...sources))
    }
    function nwReadableVersionText(value) {
      const raw = String(value ?? '')
      if (!raw) return ''
      return raw
        .replace(/已保存版本\s*[（(]?\s*(v0*\d+|original)\s*[）)]?/gi, (_, id) => (id.toLowerCase() === 'original' ? '导入原文' : nwVersionDisplayName(id, null)))
        .replace(/版本\s*(v0*\d+)/gi, (_, id) => `版本 ${nwVersionDisplayName(id, null)}`)
        .replace(/版本\s*original\b/gi, '版本 导入原文')
    }
    function nwForeshadowTitle(thread) {
      const raw = thread && typeof thread === 'object' ? thread : {}
      const manual = [raw.title, raw.heading, raw.label, raw.name].map(value => typeof value === 'string' ? value.trim() : '').find(value => value && value !== raw.threadId)
      if (manual) return manual
      const text = String(raw.text || '').replace(/\s+/g, ' ').trim()
      if (!text) return '未命名伏笔'
      return text.length > 28 ? `${text.slice(0, 28)}…` : text
    }
    function nwForeshadowStatusText(status) {
      const key = status === 'resolved' || status === 'deferred' ? status : 'open'
      return NW_FORESHADOW_STATUS_SHORT[key]
    }
    function nwDisplayTextKey(value) { return String(value ?? '').replace(/\s+/g, ' ').trim() }
    function nwReadableRef(value, chapterIndex) {
      const raw = String(value || '').trim()
      if (!raw) return ''
      if (chapterIndex && chapterIndex.has(raw)) return nwChapterDisplayName(raw, chapterIndex)
      if (/^ch_[A-Za-z0-9_-]+$/.test(raw)) return nwChapterDisplayName(raw, chapterIndex)
      return raw
    }
    function versionKindText(version) {
      if (version.complete === false || version.kind === 'generated-partial') return '残稿'
      if (version.kind === 'candidate') return '多稿候选'
      if (version.kind === 'composed') return '组合稿'
      if (version.kind === 'annotation') return '旁批采纳'
      if (version.kind === 'manual') return version.source === 'agent-tool-save' ? '对话保存稿' : '手动稿'
      if (version.kind === 'legacy-import') return '旧稿导入'
      if (version.kind === 'restored') return '回退稿'
      if (version.kind === 'snapshot-restore') return '快照恢复'
      if (version.kind === 'reviewed') return '审稿修订'
      return 'AI 草稿'
    }
    function countWords(text) {
      const value = String(text ?? '')
      const spaces = value.match(/\s/g)
      return spaces ? value.length - spaces.length : value.length
    }
    function countLabel(count) { return Number.isInteger(count) ? `${fmtNumber(count)} 字` : '待统计' }
    function cnNumber(value) {
      const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']
      const number = Math.max(1, Math.floor(Number(value) || 1))
      if (number < 10) return digits[number]
      if (number < 20) return `十${number % 10 ? digits[number % 10] : ''}`
      if (number < 100) return `${digits[Math.floor(number / 10)]}十${number % 10 ? digits[number % 10] : ''}`
      return String(number)
    }
    function fullTime(value) {
      const key = value === null || value === undefined || typeof value === 'object' ? null : value
      return cachedFormat(fullTimeCache, key, () => {
        const date = new Date(value || '')
        if (!Number.isFinite(date.getTime())) return '日期未知'
        try {
          if (!fullTimeFormatter) fullTimeFormatter = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
          return fullTimeFormatter.format(date)
        } catch { return date.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) }
      }, 1200)
    }
    function versionLabel(version) {
      if (!version || typeof version !== 'object') return ''
      const name = nwVersionDisplayName(version.id, version)
      const kind = versionKindText(version)
      const count = countLabel(version.wordCount)
      const time = fullTime(version.createdAt)
      const parts = [name]
      if (kind && !name.includes(kind)) parts.push(kind)
      if (count && !name.includes(count)) parts.push(count)
      if (time && !name.includes(time)) parts.push(time)
      return parts.join(' · ')
    }
    const NOTE_MATERIAL_TYPES = [
      { value: 'inspiration', label: '灵感' },
      { value: 'dialogue', label: '对白' },
      { value: 'character-archetype', label: '人物原型' },
      { value: 'plot', label: '情节' },
      { value: 'image', label: '图片' },
      { value: 'reality', label: '现实资料' },
    ]
    const NOTE_MATERIAL_LABELS = Object.fromEntries(NOTE_MATERIAL_TYPES.map(item => [item.value, item.label]))
    const NOTE_SOURCE_TYPE_LABELS = {
      manual: '手动记录', selection: '选段保存', discussion: '讨论回填', external: '外部资料', note: '引自便笺', import: '导入',
    }
    const TASK_REFERENCE_STATUS_TEXT = {
      included: '已纳入', 'trimmed-budget': '超出预算，已裁切', 'not-included': '未纳入', missing: '来源缺失', invalid: '引用无效',
    }
    function normalizeNoteMaterialType(value) {
      return Object.prototype.hasOwnProperty.call(NOTE_MATERIAL_LABELS, value) ? value : 'inspiration'
    }
    function noteMaterialTypeLabel(value) {
      return NOTE_MATERIAL_LABELS[normalizeNoteMaterialType(value)]
    }
    function parseNoteTags(value) {
      const raw = Array.isArray(value) ? value.join(',') : String(value || '')
      const out = []
      for (const part of raw.split(/[,，]/)) {
        const tag = part.trim()
        if (tag && !out.includes(tag)) out.push(tag)
      }
      return out
    }
    function normalizeNoteSource(source, fallback = {}) {
      const base = fallback && typeof fallback === 'object' && !Array.isArray(fallback) ? { ...fallback } : {}
      if (typeof source === 'string') return { ...base, type: base.type || 'manual', label: source }
      if (source && typeof source === 'object' && !Array.isArray(source)) {
        return { ...base, ...source, type: source.type || base.type || 'manual' }
      }
      return { ...base, type: base.type || 'manual' }
    }
    function noteSourceText(source) {
      if (typeof source === 'string') return source.trim() || '未标来源（旧便笺）'
      if (!source || typeof source !== 'object' || Array.isArray(source)) return '未标来源（旧便笺）'
      const label = String(source.label || '').trim()
      const first = label || NOTE_SOURCE_TYPE_LABELS[source.type] || String(source.type || '').trim() || '未标来源'
      const parts = [first]
      if (source.workTitle && !first.includes(source.workTitle)) parts.push(`《${source.workTitle}》`)
      if (source.chapterTitle && !first.includes(source.chapterTitle)) parts.push(source.chapterTitle)
      if (source.versionLabel && !first.includes(source.versionLabel)) parts.push(source.versionLabel)
      if (source.dirty && !/草稿|未保存/.test(first)) parts.push('含未保存草稿')
      if (source.url && !first.includes(source.url)) parts.push(String(source.url))
      return parts.join(' · ')
    }
    function buildSelectionNoteSource({ work, chapter, editor, selectionText } = {}) {
      const ed = editor || {}
      const versionLabelText = ed.source === 'original'
        ? '导入原文'
        : ed.versionId ? nwVersionDisplayName(ed.versionId, null) : '空白底稿（暂无已保存版本）'
      const dirty = typeof ed.text === 'string' && typeof ed.baseline === 'string' && ed.text !== ed.baseline
      const label = [
        '选段', work?.title ? `《${work.title}》` : '', chapter ? nwChapterDisplayName(chapter) : '',
        versionLabelText, dirty ? '未保存草稿' : '',
      ].filter(Boolean).join(' · ')
      return {
        type: 'selection', label,
        workId: work?.id || '', workTitle: work?.title || '',
        chapterId: chapter?.id || ed.chapterId || '', chapterTitle: chapter?.title || '',
        versionId: ed.source === 'original' ? 'original' : (ed.versionId || ''),
        versionLabel: versionLabelText, dirty, capturedAt: new Date().toISOString(),
      }
    }
    function firstNonEmptyValue(...values) {
      for (const value of values) {
        if (value !== undefined && value !== null && String(value).trim()) return String(value).trim()
      }
      return ''
    }
    function normalizeTaskReference(raw, options = {}) {
      if (raw === undefined || raw === null) return null
      let value = raw
      if (typeof value === 'string') value = { kind: 'excerpt', text: value }
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null
      if (value.kind === 'note' || value.noteId) {
        const workId = String(value.workId || options.workId || '').trim()
        const noteId = String(value.noteId || value.id || '').trim()
        if (!workId || !noteId) return null
        return { kind: 'note', workId, noteId, role: 'reference' }
      }
      const title = firstNonEmptyValue(value.title, value.label, value.name, value.optionTitle)
      const text = firstNonEmptyValue(value.text, value.conclusion, value.excerpt, value.content, value.summary)
      if (!title && !text) return null
      const rawSource = value.source
      let source
      if (typeof rawSource === 'string') source = { type: 'discussion', label: rawSource }
      else if (rawSource && typeof rawSource === 'object' && !Array.isArray(rawSource)) {
        source = { type: String(rawSource.type || 'discussion'), label: firstNonEmptyValue(rawSource.label, rawSource.sourceLabel, rawSource.name) }
      } else source = { type: 'discussion', label: '' }
      if (!source.label) source.label = firstNonEmptyValue(value.sourceLabel, options.sourceLabel) || 'DSH 讨论'
      const out = {
        kind: 'excerpt',
        title: title || '讨论结论',
        text: text || title,
        source: { type: source.type || 'discussion', label: source.label },
        role: value.role === 'requirement' ? 'requirement' : 'reference',
      }
      const id = value.id !== undefined && value.id !== null ? String(value.id).trim() : String(options.id || '').trim()
      if (id) out.id = id
      return out
    }
    function taskReferenceKey(ref) {
      if (!ref || typeof ref !== 'object') return ''
      if (ref.kind === 'note') return `note|${ref.workId || ''}|${ref.noteId || ''}`
      return `excerpt|${ref.role || 'reference'}|${ref.source?.type || ''}|${ref.source?.label || ''}|${ref.title || ''}|${ref.text || ''}`
    }
    function normalizeTaskReferences(list, options = {}) {
      const out = []
      const seen = new Set()
      for (const raw of Array.isArray(list) ? list : []) {
        const ref = normalizeTaskReference(raw, options)
        if (!ref) continue
        const key = taskReferenceKey(ref)
        if (seen.has(key)) continue
        seen.add(key)
        out.push(ref)
      }
      return out
    }
    function normalizeDiscussionOptions(result) {
      let raw = result?.options ?? result?.candidates ?? result?.directions ?? result?.choices
      if (raw && !Array.isArray(raw) && typeof raw === 'object') {
        raw = Object.entries(raw).map(([id, item]) => (item && typeof item === 'object' ? { id, ...item } : { id, label: String(item || ''), conclusion: String(item || '') }))
      }
      if (!Array.isArray(raw)) raw = []
      if (!raw.length && result && (result.conclusion || result.text) && (result.selectedOptionId !== undefined || result.optionId !== undefined || result.conclusion)) {
        raw = [{ id: result.selectedOptionId ?? result.optionId ?? 'main', label: result.title || '讨论结论', conclusion: result.conclusion ?? result.text }]
      }
      return raw.map((item, index) => {
        if (typeof item === 'string') return { id: `opt_${index + 1}`, label: item, conclusion: item, impact: '' }
        const opt = item && typeof item === 'object' ? item : {}
        const optionLabel = firstNonEmptyValue(opt.label, opt.title, opt.name)
        const optionTitle = firstNonEmptyValue(opt.title, opt.label, opt.name)
        const label = optionLabel && optionTitle && optionLabel !== optionTitle
          ? `${optionLabel} · ${optionTitle}`
          : (optionLabel || optionTitle || `方向 ${index + 1}`)
        const conclusion = firstNonEmptyValue(opt.conclusion, opt.text, opt.summary, opt.description, opt.title, opt.label, opt.name) || label
        const impact = firstNonEmptyValue(opt.impact, opt.consequence, opt.consequences, opt.effects, opt.rationale, opt.reason, opt.detail, opt.notes)
        return {
          id: opt.id ?? opt.optionId ?? opt.key ?? `opt_${index + 1}`,
          label, conclusion, impact,
        }
      })
    }
    function originalLabel(chapter) { return `导入原文 · ${countLabel(chapter?.originalWordCount)}` }
    const chapterInfoCache = new WeakMap()
    const editorWordsCache = new WeakMap()
    const draftWordsCache = new WeakMap()
    function chapterStaticInfo(chapter) {
      const cached = chapterInfoCache.get(chapter)
      if (cached) return cached
      const versions = chapter.versions || []
      const version = versions.find(item => item.id === chapter.selectedVersionId) || null
      let saved = ''
      for (const item of versions) {
        const at = String(item?.createdAt || '')
        if (at > saved) saved = at
      }
      const info = {
        base: chapterBaseKey(chapter),
        version,
        saved,
        savedLabel: saved ? fullTime(saved) : versions.length ? '保存日期未知' : chapter.hasOriginal ? '原文' : '未写',
      }
      chapterInfoCache.set(chapter, info)
      return info
    }
    function wordsOfEditor(editor) {
      if (!editor) return 0
      let words = editorWordsCache.get(editor)
      if (words === undefined) { words = countWords(editor.text); editorWordsCache.set(editor, words) }
      return words
    }
    function wordsOfDraft(draft) {
      if (!draft) return 0
      let words = draftWordsCache.get(draft)
      if (words === undefined) { words = countWords(draft.text); draftWordsCache.set(draft, words) }
      return words
    }
    function buildChapterDraftIndex(drafts, workId) {
      const index = new Map()
      if (!drafts) return index
      const entries = typeof drafts.entries === 'function' ? drafts.entries() : null
      if (entries) {
        for (const [key, draft] of entries) {
          if (!draft || !draft.chapterId) continue
          if (workId && draft.workId !== workId) continue
          let entry = index.get(draft.chapterId)
          if (!entry) { entry = { drafts: new Map(), dirty: false }; index.set(draft.chapterId, entry) }
          const prefix = workId ? `${workId}::${draft.chapterId}::` : ''
          const base = prefix && typeof key === 'string' && key.startsWith(prefix) ? key.slice(prefix.length) : (draft.baseKey || '')
          entry.drafts.set(base, draft)
          if (draft.text !== draft.baseline) entry.dirty = true
        }
        return index
      }
      const list = Array.isArray(drafts) ? drafts : []
      for (const draft of list) {
        if (!draft || !draft.chapterId) continue
        if (workId && draft.workId !== workId) continue
        let entry = index.get(draft.chapterId)
        if (!entry) { entry = { drafts: new Map(), dirty: false }; index.set(draft.chapterId, entry) }
        entry.drafts.set(draft.baseKey || '', draft)
        if (draft.text !== draft.baseline) entry.dirty = true
      }
      return index
    }
    function chapterDisplayStats(chapter, editor, drafts, workId, draftIndex) {
      const current = editor?.chapterId === chapter.id
      const info = chapterStaticInfo(chapter)
      let draft = null
      let otherDraft = false
      if (draftIndex) {
        const entry = draftIndex.get(chapter.id)
        if (entry) { draft = entry.drafts.get(info.base) || null; otherDraft = entry.dirty }
      } else if (drafts && typeof drafts.get === 'function') {
        draft = drafts.get(draftKeyOf(workId, chapter.id, info.base)) || null
        const values = typeof drafts.values === 'function' ? drafts.values() : []
        for (const item of values) {
          if (item && item.workId === workId && item.chapterId === chapter.id && item.text !== item.baseline) { otherDraft = true; break }
        }
      } else if (Array.isArray(drafts)) {
        for (const item of drafts) {
          if (!item || item.workId !== workId || item.chapterId !== chapter.id) continue
          if ((item.baseKey || '') === info.base) draft = item
          if (item.text !== item.baseline) otherDraft = true
        }
      }
      const words = current ? wordsOfEditor(editor) : draft ? wordsOfDraft(draft) : info.version ? info.version.wordCount : chapter.hasOriginal ? chapter.originalWordCount : 0
      return { words, dirty: current ? editor.text !== editor.baseline || otherDraft : otherDraft, saved: info.saved, label: info.savedLabel }
    }
    // Builds the chapter rail rows and reuses unchanged row objects by value
    // signature, so typing never re-derives every chapter's date/word label.
    function buildChapterRows(chapters, editor, drafts, workId, cache) {
      const state = cache || { workId: '', rows: new Map() }
      if (state.workId !== workId) { state.workId = workId; state.rows = new Map() }
      const draftIndex = buildChapterDraftIndex(drafts, workId)
      const rows = (chapters || []).map(chapter => {
        const info = chapterStaticInfo(chapter)
        const current = editor?.chapterId === chapter.id
        const entry = draftIndex.get(chapter.id)
        const draft = entry ? entry.drafts.get(info.base) || null : null
        const otherDraft = entry ? entry.dirty : false
        const words = current ? wordsOfEditor(editor) : draft ? wordsOfDraft(draft) : info.version ? info.version.wordCount : chapter.hasOriginal ? chapter.originalWordCount : 0
        const dirty = current ? editor.text !== editor.baseline || otherDraft : otherDraft
        const prev = state.rows.get(chapter.id)
        if (prev && prev.chapter === chapter && prev.words === words && prev.dirty === dirty && prev.saved === info.saved && prev.label === info.savedLabel) return prev.row
        const row = { item: chapter, words, dirty, saved: info.saved, label: info.savedLabel }
        state.rows.set(chapter.id, { chapter, words, dirty, saved: info.saved, label: info.savedLabel, row })
        return row
      })
      if (state.rows.size > rows.length + 32) {
        const keep = new Set((chapters || []).map(chapter => chapter.id))
        for (const id of state.rows.keys()) if (!keep.has(id)) state.rows.delete(id)
      }
      return rows
    }
    function totalLabel(rows) {
      const known = rows.filter(item => Number.isInteger(item.words))
      if (rows.length && !known.length) return `${rows.length} 章待统计`
      return known.length === rows.length ? countLabel(known.reduce((sum, item) => sum + item.words, 0)) : `已统计 ${countLabel(known.reduce((sum, item) => sum + item.words, 0))} · ${rows.length - known.length} 章待统计`
    }
    const EMPTY_RAIL_LIST = Object.freeze([])
    // Caches directory structure (volume grouping, next numbers) by bundle
    // reference; typing changes only the editor, so these stay reused.
    function buildChapterRailStructure(chapters, volumes, trash, workId, cache) {
      const state = cache || { workId: '', chaptersRef: null, volumesRef: null, trashRef: null, version: 0 }
      const list = Array.isArray(chapters) ? chapters : EMPTY_RAIL_LIST
      const volumeList = Array.isArray(volumes) ? volumes : EMPTY_RAIL_LIST
      const trashList = Array.isArray(trash) ? trash : EMPTY_RAIL_LIST
      if (state.workId === workId && state.chaptersRef === list
        && state.volumesRef === volumeList && state.trashRef === trashList) return state
      const volumeMap = new Map()
      for (const volume of volumeList) if (volume?.id) volumeMap.set(volume.id, { ...volume })
      for (const chapter of list) {
        const volume = chapter.volume
        const vid = chapter.volumeId || volume?.id
        if (volume && vid && !volumeMap.has(vid)) volumeMap.set(vid, { id: vid, title: volume.title, order: volume.order })
      }
      const orderedVolumes = Array.from(volumeMap.values()).sort((left, right) => (Number(left.order) || 0) - (Number(right.order) || 0) || String(left.id).localeCompare(String(right.id)))
      const groups = orderedVolumes.map(volume => ({ key: volume.id, volume, name: volume.title || '未命名卷', chapterIndexes: [] }))
      const groupIndexById = new Map(groups.map((group, index) => [group.key, index]))
      const unassigned = []
      const groupOfChapter = new Array(list.length).fill(-1)
      for (let index = 0; index < list.length; index += 1) {
        const chapter = list[index]
        const vid = chapter.volumeId || chapter.volume?.id
        const groupIndex = vid ? groupIndexById.get(vid) : undefined
        if (groupIndex !== undefined) { groups[groupIndex].chapterIndexes.push(index); groupOfChapter[index] = groupIndex }
        else unassigned.push(index)
      }
      if (unassigned.length) {
        const groupIndex = groups.length
        groups.push({ key: 'none', volume: null, name: '未分卷', chapterIndexes: unassigned })
        for (const index of unassigned) groupOfChapter[index] = groupIndex
      }
      const nextVolumeNumber = orderedVolumes.reduce((max, volume) => Math.max(max, Number(volume.order) || 0), 0) + 1
      const maxKnownChapterNumber = [
        ...list.map(item => Number(String(item.id).replace(/^ch_/, '')) || 0),
        ...trashList.flatMap(entry => (entry.chapters || []).map(item => Number(String(item.id).replace(/^ch_/, '')) || 0)),
      ].reduce((max, value) => Math.max(max, value), 0)
      state.workId = workId
      state.chaptersRef = list
      state.volumesRef = volumeList
      state.trashRef = trashList
      state.version = (state.version || 0) + 1
      state.orderedVolumes = orderedVolumes
      state.groups = groups
      state.groupOfChapter = groupOfChapter
      state.nextVolumeNumber = nextVolumeNumber
      state.maxKnownChapterNumber = maxKnownChapterNumber
      state.nextNumber = maxKnownChapterNumber + 1
      return state
    }
    function railTotalText(knownSum, knownCount, total) {
      if (total && !knownCount) return `${total} 章待统计`
      return knownCount === total ? countLabel(knownSum) : `已统计 ${countLabel(knownSum)} · ${total - knownCount} 章待统计`
    }
    // Incrementally updates per-volume and whole-book word totals: only rows
    // whose object changed (usually the current chapter) touch the sums.
    function updateChapterRailTotals(structure, chapterRows, cache) {
      const state = cache || { version: -1, rows: [], words: [], stats: [], signatures: [], labels: [], book: null, bookSignature: '', bookLabel: '' }
      const rows = chapterRows || EMPTY_RAIL_LIST
      const groupCount = structure.groups.length
      if (state.version !== structure.version || state.rows.length !== rows.length || state.stats.length !== groupCount) {
        state.version = structure.version
        state.rows = rows.slice()
        state.words = rows.map(row => row.words)
        state.stats = Array.from({ length: groupCount }, () => ({ knownSum: 0, knownCount: 0, total: 0 }))
        state.book = { knownSum: 0, knownCount: 0, total: 0 }
        for (let index = 0; index < rows.length; index += 1) {
          const words = rows[index].words
          for (const target of [state.stats[structure.groupOfChapter[index]], state.book]) {
            if (!target) continue
            target.total += 1
            if (Number.isInteger(words)) { target.knownSum += words; target.knownCount += 1 }
          }
        }
        state.signatures = state.stats.map(stat => `${stat.knownSum}|${stat.knownCount}|${stat.total}`)
        state.labels = state.stats.map(stat => railTotalText(stat.knownSum, stat.knownCount, stat.total))
        state.bookSignature = `${state.book.knownSum}|${state.book.knownCount}|${state.book.total}`
        state.bookLabel = railTotalText(state.book.knownSum, state.book.knownCount, state.book.total)
        return state
      }
      let changed = false
      for (let index = 0; index < rows.length; index += 1) {
        if (rows[index] === state.rows[index]) continue
        const prevWords = state.words[index]
        const nextWords = rows[index].words
        const stat = state.stats[structure.groupOfChapter[index]]
        for (const target of [stat, state.book]) {
          if (!target) continue
          if (Number.isInteger(prevWords)) { target.knownSum -= prevWords; target.knownCount -= 1 }
          if (Number.isInteger(nextWords)) { target.knownSum += nextWords; target.knownCount += 1 }
        }
        state.rows[index] = rows[index]
        state.words[index] = nextWords
        changed = true
      }
      if (!changed) return state
      for (let index = 0; index < state.stats.length; index += 1) {
        const stat = state.stats[index]
        const signature = `${stat.knownSum}|${stat.knownCount}|${stat.total}`
        if (signature !== state.signatures[index]) {
          state.signatures[index] = signature
          state.labels[index] = railTotalText(stat.knownSum, stat.knownCount, stat.total)
        }
      }
      const book = state.book
      const bookSignature = `${book.knownSum}|${book.knownCount}|${book.total}`
      if (bookSignature !== state.bookSignature) {
        state.bookSignature = bookSignature
        state.bookLabel = railTotalText(book.knownSum, book.knownCount, book.total)
      }
      return state
    }
    function sameRailDeps(previous, next) {
      if (!previous || !next || previous.length !== next.length) return false
      for (let index = 0; index < next.length; index += 1) if (!Object.is(previous[index], next[index])) return false
      return true
    }
    const READER_DEFAULTS = { font: 'system', fontSize: 19, infoSize: 16, lineHeight: 2, paraGap: 0.55, indent: 2, width: 760, theme: 'system', interfaceSize: 'standard', paperTone: 'theme', background: 'plain' }
    const READER_FONTS = {
      system: 'var(--nw-font-ui)',
      hei: '"PingFang SC", "Microsoft YaHei UI", "Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", sans-serif',
      serif: '"Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", "FangSong", Georgia, serif',
      kai: '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", "楷体", serif',
    }
    const READER_THEMES = [['system', '跟随系统'], ['day', '日间'], ['bamboo', '青竹'], ['night', '夜间'], ['eye', '护眼'], ['warm', '暖纸']]
    const READER_BACKGROUNDS = [['plain', '纯色'], ['paper', '纸张'], ['grid', '淡格']]
    const INTERFACE_SIZES = [['small', '小', -1], ['standard', '标准', 0], ['large', '大', 2], ['xlarge', '特大', 4]]
    const PAPER_TONES = [['theme', '随主题'], ['white', '白纸'], ['cream', '米白'], ['green', '浅绿'], ['dark', '深色']]

    // Plugin-local palette. Never override DSH's tokens on the host tree.
    const PALETTES = {
      day:   ['#f5f4ef', '#faf9f6', '#ebe8e0', '#ffffff', '#262b30', '#686e75', '#e8e5dd', '#d7d3c8', '#3b5d80', '#ffffff', '#a83232', '#945a16', '#276b45', '#fffefa', '#faf3e6', '#3d5368', '#fffefa', '#f2f0ea', '#b5c4d4'],
      night: ['#151a20', '#1c2229', '#293644', '#252c34', '#e7ecf1', '#b3bdc8', '#323d4a', '#5b6b7a', '#8fb9ec', '#101923', '#ff9a9a', '#efcb89', '#85d6a5', '#1e252d', '#252e37', '#8fa8bf', '#1e252d', '#26323e', '#6e8ca8'],
      bamboo: ['#e3efe6', '#eff7ef', '#c9dfd1', '#f7fbf7', '#213a32', '#536b61', '#c2d7c7', '#a3c1ad', '#1c6b57', '#ffffff', '#a52828', '#8a5311', '#247044', '#d3e8d8', '#c4dfcf', '#5b8a77', '#eff7ef', '#dcebe0', '#7faf9a'],
      eye:   ['#e3eade', '#eef2e8', '#d4e2cf', '#f5f8f1', '#293a2d', '#4e6451', '#c6d3bf', '#9cb494', '#376543', '#ffffff', '#a33232', '#815520', '#27683e', '#edf4e8', '#e7edda', '#556c51', '#f5f8f1', '#e1ecdf', '#8eaa91'],
      warm:  ['#ede6db', '#f6efe5', '#e5d8c4', '#fffbf2', '#3d3329', '#6e5d4d', '#dbcdbe', '#baa892', '#8a5b32', '#ffffff', '#a33232', '#845414', '#316a40', '#fff8e9', '#f8ecd5', '#795e45', '#fffbf2', '#f3e9da', '#bfa380'],
    }
    const PALETTE_KEYS = ['bg', 'surface', 'selected', 'input', 'fg', 'muted', 'line', 'border', 'accent', 'on-accent', 'error', 'warn', 'success', 'paper-bg', 'paper-texture', 'grid-color', 'topbar', 'quote-bg', 'quote-line']
    const PAPER_PALETTES = {
      white: ['#ffffff', '#232a32', '#fff5e4', '#354d65'],
      cream: ['#fff8e9', '#3d3329', '#f8ecd5', '#795e45'],
      green: ['#edf4e8', '#293a2d', '#e2ebd9', '#556c51'],
      dark: ['#1c2026', '#e5e9ee', '#292623', '#a4b8cb'],
    }
    function interfaceDelta(reader) {
      return INTERFACE_SIZES.find(([key]) => key === reader.interfaceSize)?.[2] ?? 0
    }
    function appearanceStyle(reader, hostDark) {
      const theme = reader.theme === 'system' ? (hostDark ? 'night' : 'day') : reader.theme
      const colors = PALETTES[theme] || PALETTES.day
      const delta = interfaceDelta(reader)
      const style = Object.fromEntries(PALETTE_KEYS.map((key, index) => ['--nw-' + key, colors[index]]))
      const paper = PAPER_PALETTES[reader.paperTone] || [style['--nw-paper-bg'], style['--nw-fg'], style['--nw-paper-texture'], style['--nw-grid-color']]
      return {
        ...style, colorScheme: theme === 'night' ? 'dark' : 'light',
        '--nw-paper-bg': paper[0], '--nw-paper-fg': paper[1], '--nw-paper-texture': paper[2], '--nw-grid-color': paper[3],
        '--nw-ui': `${13 + delta}px`, '--nw-action': `${13 + delta}px`, '--nw-aux': `${12 + delta}px`,
        '--nw-reading': `${15 + delta}px`, '--nw-info': `${reader.infoSize}px`, '--nw-heading': `${15 + delta}px`, '--nw-page-title': `${20 + delta}px`,
      }
    }
    function hostIsDark(probe, fallback) {
      // The existing client depends on this DSH background token. Resolve it
      // via a local probe (including CSS var aliases), not the plugin palette.
      try {
        const color = window.getComputedStyle(probe).backgroundColor
        const match = color.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/)
        if (match && (match[4] === undefined || Number(match[4]) > 0.5)) {
          const [, r, g, b] = match.map(Number)
          return (r * .2126 + g * .7152 + b * .0722) < 128
        }
      } catch {}
      return fallback
    }
    function workbenchLayout(width, reader, leftWidth, rightWidth, leftCollapsed, infoCollapsed) {
      const delta = Math.max(0, interfaceDelta(reader))
      // Three-column writing desk: chapter directory, editor, writing info.
      // The right panel's directory is always an on-demand section. When space
      // runs out the chapter rail becomes a drawer first; only at very narrow
      // widths does the writing info panel also become a temporary drawer.
      const detailMin = Math.round(272 + delta * 14)
      const leftMin = Math.round(180 + delta * 10)
      const editorMin = Math.round(480 + delta * 24)
      const handleWidth = 5
      const dockOverlay = width < editorMin + detailMin + handleWidth
      const detailOn = infoCollapsed !== true && !dockOverlay
      const leftInlineMin = editorMin + leftMin + handleWidth + (detailOn ? detailMin + handleWidth : 0)
      const leftDrawer = width < leftInlineMin
      const leftOn = leftCollapsed !== true && !leftDrawer
      const desiredLeft = leftOn ? Math.max(leftMin, leftWidth) : 0
      const desiredDetail = detailOn ? Math.max(detailMin, rightWidth) : 0
      const effectiveHandles = (leftOn ? handleWidth : 0) + (detailOn ? handleWidth : 0)
      const room = Math.max(0, width - editorMin - effectiveHandles)
      const minLeft = leftOn ? leftMin : 0
      const minDetail = detailOn ? detailMin : 0
      const excess = Math.max(0, desiredLeft + desiredDetail - room)
      const slack = desiredLeft + desiredDetail - minLeft - minDetail
      const fraction = slack > 0 ? Math.min(1, excess / slack) : 0
      const left = Math.round(desiredLeft - (desiredLeft - minLeft) * fraction)
      const right = Math.round(desiredDetail - (desiredDetail - minDetail) * fraction)
      const editorWidth = Math.max(0, width - effectiveHandles - left - right)
      return {
        leftDrawer, rightDrawer: dockOverlay, left, right, editorWidth,
        dockOverlay, detailOn, leftOn, rightOn: detailOn,
        detailOverlayWidth: Math.min(Math.round(360 + delta * 16), Math.max(272, width - 24)),
      }
    }

    // 界面统一用作者日常说法；旧技术词只保留为搜索别名。
    const TERM_ALIASES = {
      '阶段路由': '各功能使用的模型',
      '上下文预览': 'AI 这次参考了什么',
      '检索命中': '找到的相关资料',
      '工作记忆': '这批草稿的临时前情',
      '候选版本': '草稿',
      '批次验收': '确认这批章节',
      '提炼技法': '记住这种写法',
      '文风指纹': '文风特点',
    }

    const SHORTCUT_DEFAULTS = { enabled: true, ctrl: true, meta: false, alt: false, shift: false, key: 'k' }
    function normalizeShortcut(raw) {
      const value = raw && typeof raw === 'object' ? raw : {}
      const key = String(value.key || '').trim()
      const isLetter = /^[a-z0-9]$/i.test(key)
      const isFunctionKey = /^F([1-9]|1[0-2])$/i.test(key)
      const hasModifier = Boolean(value.ctrl || value.meta || value.alt)
      if ((!isLetter && !isFunctionKey) || (!isFunctionKey && !hasModifier)) return { ...SHORTCUT_DEFAULTS, enabled: value.enabled !== false }
      return {
        enabled: value.enabled !== false,
        ctrl: Boolean(value.ctrl),
        meta: Boolean(value.meta),
        alt: Boolean(value.alt),
        shift: Boolean(value.shift),
        key: isLetter ? key.toLowerCase() : key.toUpperCase(),
      }
    }
    function shortcutLabel(shortcut) {
      const value = normalizeShortcut(shortcut)
      if (value.enabled === false) return '未启用'
      const parts = []
      if (value.ctrl) parts.push('Ctrl')
      if (value.meta) parts.push('⌘')
      if (value.alt) parts.push('Alt')
      if (value.shift) parts.push('Shift')
      parts.push(value.key.length === 1 ? value.key.toUpperCase() : value.key)
      return parts.join('+')
    }
    function eventHasShortcut(event, shortcut) {
      const value = normalizeShortcut(shortcut)
      if (value.enabled === false) return false
      if (Boolean(event.ctrlKey) !== value.ctrl || Boolean(event.metaKey) !== value.meta || Boolean(event.altKey) !== value.alt || Boolean(event.shiftKey) !== value.shift) return false
      return String(event.key || '').toLowerCase() === value.key.toLowerCase()
    }
    function isTypingTarget(target) {
      if (!target) return false
      const tag = String(target.tagName || '').toLowerCase()
      return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable === true
    }
    function errorGuide(step, error, saved, next) {
      const topic = step || '操作'
      const reason = messageOf(error, '未知原因').replace(/[。.\s]+$/, '')
      return `${topic}没有完成：${reason}。${saved ? `已保留：${saved}。` : ''}${next || '请稍后再试一次。'}`
    }

    const FEATURE_CATALOG = [
      { id: 'works', title: '我的作品', desc: '回到书架，继续上次创作或打开其他作品', aliases: ['首页', '书架', '作品列表', '返回', '继续写'], action: { type: 'view', view: 'works' }, group: '常用' },
      { id: 'apprentice', title: '学徒', desc: '查看从作品里学到的写法与进度，可导入想学的书', aliases: ['学习', '学写法', '原书分析', '学到的写法'], action: { type: 'view', view: 'apprentice' }, group: '常用' },
      { id: 'notes-library', title: '灵感库', desc: '汇总各作品的独立灵感便笺，按作品、分类和关键词查找', aliases: ['灵感', '便笺', '笔记', '素材', '所有灵感'], action: { type: 'view', view: 'notes' }, group: '常用' },
      { id: 'writing-stats', title: '码字统计', desc: '查看现存字数、启用后手动保存增量与最近编辑章节', aliases: ['统计', '字数', '写了多少', '码字', '进度'], action: { type: 'view', view: 'stats' }, group: '常用' },
      { id: 'tasks', title: '任务', desc: '统一查看写作、连写、拆书与审稿的真实状态、失败原因和已保存稿', aliases: ['任务中心', '进度', '失败', '残稿', '连写', '拆书', '审稿', '重试', '暂停'], action: { type: 'view', view: 'tasks' }, group: '常用' },
      { id: 'trash', title: '回收站', desc: '按分类查找或搜索移入回收站的作品、分卷与章节，支持多选恢复、永久删除与清空', aliases: ['恢复', '撤销删除', '已删除', '永久删除', '清空回收站', '作品回收', '卷章回收'], action: { type: 'view', view: 'trash' }, group: '常用' },
      { id: 'studio-settings', title: '设置', desc: '打开外观排版、模型与用量、查找快捷键设置', aliases: ['设置', '偏好', '外观', '快捷键', '模型'], action: { type: 'view', view: 'settings' }, group: '设置' },
      { id: 'new', title: '新建作品', desc: '从一句灵感或简单要求开始原创', aliases: ['新建', '原创', '开新书', '灵感'], action: { type: 'modal', modal: 'new' }, group: '常用' },
      { id: 'import', title: '导入小说', desc: '选择或拖入 TXT / Markdown，预览后确认导入', aliases: ['导入', 'TXT', 'MD', '已有小说', '文件'], action: { type: 'import', purpose: 'both' }, group: '常用' },
      { id: 'write', title: '写正文', desc: '回到固定的正文编辑器，右侧查阅资料、目标和 AI 写作', aliases: ['写作', '正文', '码字', '续写', '保存', 'AI 写作', '候选版本', '草稿'], action: { type: 'work-tab', tab: 'write' }, tab: 'write', scope: 'work', group: '写作' },
      { id: 'ai-write', title: 'AI 写作', desc: '短段、整章、连写或重写，可填写本次要求', aliases: ['生成', '续写', '连写', '重写', '整章', '短段', 'AI 写作'], action: { type: 'work-tab', tab: 'write', sheet: 'ai' }, tab: 'write', scope: 'work', group: '写作' },
      { id: 'format-text', title: '一键排版', desc: '清理空行、段首空白和行尾空白，先预览再应用，可撤销；首行缩进仍是显示设置', aliases: ['排版', '整理格式', '缩进', '空行', '清理格式', '去掉空格'], action: { type: 'work-tab', tab: 'write', sheet: 'format' }, tab: 'write', scope: 'work', group: '编辑' },
      { id: 'replace-text', title: '查找替换', desc: '本章草稿或全书替换，先预览命中和涉及章节，应用后保留原文与旧稿', aliases: ['查找替换', '替换', '全文替换', '全书替换', '查找正文', '搜索正文'], action: { type: 'work-tab', tab: 'write', sheet: 'replace' }, tab: 'write', scope: 'work', group: '编辑' },
      { id: 'split-view', title: '双栏对照', desc: '左侧继续写，右侧只读看其他章节、原文或历史版本，可独立搜索与滚动', aliases: ['双栏', '分栏', '对照', '旧稿对照', '原文对照', 'split'], action: { type: 'toggle-split' }, tab: 'write', scope: 'work', group: '写作' },
      { id: 'name-picker', title: '取名', desc: '本地生成候选名字并手动选用，不调用模型，也不自动改正文', aliases: ['取名', '起名', '人名', '角色名', '名字', '候选名'], action: { type: 'work-tab', tab: 'write', sheet: 'name' }, tab: 'write', scope: 'work', group: '写作' },
      { id: 'reader', title: '外观与排版', desc: '全插件配色、界面字号与正文排版', aliases: ['阅读设置', '阅读', '外观', '字体', '字号', '夜间', '护眼'], action: { type: 'appearance' }, group: '常用' },
      { id: 'progress', title: '写作进度', desc: '查看当前生成、连写进度与可继续的操作', aliases: ['进度', '任务', '连写', '生成', '残稿'], action: { type: 'work-tab', tab: 'write', sheet: 'progress' }, tab: 'write', scope: 'work', group: '写作' },
      { id: 'focus', title: '专注模式', desc: '收起侧栏，只留正文和必要操作', aliases: ['专注', '全屏', '沉浸', '收起'], action: { type: 'toggle-focus' }, scope: 'work', group: '写作' },
      { id: 'add-chapter', title: '新增章节', desc: '在当前作品末尾加一章', aliases: ['新增', '添加章节', '新章', '＋'], action: { type: 'work-modal', modal: 'addChapter' }, scope: 'work', group: '写作' },
      { id: 'goal', title: '章节目标', desc: '写下当前章要完成的事，保存前由你确认', aliases: ['目标', '本章目标', '章纲'], action: { type: 'work-modal', modal: 'goal' }, scope: 'work', group: '写作' },
      { id: 'concept', title: '构思', desc: '在正文右侧查看故事内核、定位方向、待确认提议和讨论', aliases: ['构思', '故事内核', '定位', '方向', '待确认', '讨论', '想法'], action: { type: 'dock-tool', tool: 'concept' }, scope: 'work', group: '写作资料' },
      { id: 'outline', title: '大纲与章纲', desc: '在正文右侧看总纲、卷纲和本章章纲，可翻看前后章节', aliases: ['大纲', '章纲', '卷纲', '总纲', '剧情', '情节', '悬念'], action: { type: 'dock-tool', tool: 'outline' }, scope: 'work', group: '写作资料' },
      { id: 'characters', title: '人物', desc: '在正文右侧查看、新建和修改人物身份、动机、关系、口吻、当前状态与提及章节', aliases: ['角色', '人物卡', '关系', '性格', '动机'], action: { type: 'dock-tool', tool: 'characters' }, scope: 'work', group: '写作资料' },
      { id: 'world', title: '设定', desc: '在正文右侧查看和修改背景、规则、地点、势力、能力、物品与自定义分类', aliases: ['设定', '世界观', '世界', '规则', '背景', '地点', '势力'], action: { type: 'dock-tool', tool: 'world' }, scope: 'work', group: '写作资料' },
      { id: 'memory-tool', title: '前情', desc: '在正文右侧按章节查看、修改前情摘要与事实出处', aliases: ['前情', '前情摘要', '记忆', '人物状态', '出处'], action: { type: 'dock-tool', tool: 'memory' }, scope: 'work', group: '写作资料' },
      { id: 'foreshadow', title: '伏笔', desc: '在正文右侧记录、修改和筛选伏笔的埋设、计划揭晓、回收状态与来源', aliases: ['伏笔', '回收', '未回收', '线索', '揭晓'], action: { type: 'dock-tool', tool: 'foreshadow' }, scope: 'work', group: '写作资料' },
      { id: 'notes', title: '灵感便笺', desc: '随手记录、搜索和整理独立便笺，可关联章节或选段；不会自动写入正式设定或写作上下文', aliases: ['灵感', '便笺', '笔记', '素材', '随手记', '选集'], action: { type: 'dock-tool', tool: 'notes' }, scope: 'work', group: '写作资料' },
      { id: 'review', title: '校对/审稿', desc: '在正文右侧检查文字、审稿、改对白或有限轮修订', aliases: ['审稿', '校对', '改稿', '改对白', '对白', '润色', '打磨', '检查', 'AI 腔'], action: { type: 'dock-tool', tool: 'review' }, scope: 'work', group: '写作资料' },
      { id: 'plan', title: '完整故事规划页', desc: '打开完整规划页：编辑正式定位、人物、世界、总纲、卷纲和章纲', aliases: ['完整规划', '蓝图', '故事蓝图', '创作蓝图', '编辑设定', '审批提议', '试写'], action: { type: 'work-tab', tab: 'plan' }, tab: 'plan', scope: 'work', group: '构思想法' },
      { id: 'analysis', title: '原书分析', desc: '逐章分析原书，整理作品学习笔记', aliases: ['原书', '拆书', '拆解', '分析', '精读', '细读', '学习笔记', '文风指纹'], action: { type: 'work-tab', tab: 'analysis' }, tab: 'analysis', scope: 'work', group: '检查与回看' },
      { id: 'history', title: '历史与旧稿', desc: '查看每次保存的稿子、对比差异或回退', aliases: ['历史', '版本', '旧稿', '回退', '快照', '备份', '导出'], action: { type: 'work-tab', tab: 'history' }, tab: 'history', scope: 'work', group: '检查与回看' },
      { id: 'memory', title: '跨章记忆与批次', desc: '打开完整跨章记忆页：纠正前情、查看批次与写作上下文', aliases: ['跨章记忆', '记忆管理', '工作记忆', '上下文预览', '检索命中', '批次验收', '确认这批章节', '连写批次', '事实'], action: { type: 'work-tab', tab: 'memory' }, tab: 'memory', scope: 'work', group: '检查与回看' },
      { id: 'knowledge', title: '学到的写法', desc: '管理可复用的写法，启用后会按需参考', aliases: ['学徒知识', '学徒技法', '技法', '写法', '经验', '知识库'], action: { type: 'work-tab', tab: 'knowledge' }, tab: 'knowledge', scope: 'work', group: '学徒' },
      { id: 'feedback', title: '反馈与学习', desc: '记录作者意见，从取舍里记住写法', aliases: ['反馈', '提炼技法', '学习', '采用', '退回', '评分'], action: { type: 'work-tab', tab: 'feedback' }, tab: 'feedback', scope: 'work', group: '学徒' },
      { id: 'work-meta', title: '作品资料', desc: '编辑书名、作者、简介、故事要求与补充设定', aliases: ['资料', '简介', '书名', '作者', '设定'], action: { type: 'work-modal', modal: 'workMeta' }, scope: 'work', group: '作品' },
      { id: 'manual-split', title: '手动分章', desc: '校正导入作品的分卷与章节标题，不改原文字句', aliases: ['分章', '分卷', '章节标题', '拆章', '校正'], action: { type: 'work-modal', modal: 'manualSplit' }, scope: 'work', group: '作品' },
      { id: 'models', title: '模型与用量设置', desc: '选择各功能使用的模型，查看已请求模型与用量、可选价格估算', aliases: ['阶段路由', '模型路由', '上下文预览', 'Token', 'API', '模型', '用量', 'provider'], action: { type: 'modal', modal: 'models' }, group: '设置' },
      { id: 'shortcut', title: '查找与快捷键设置', desc: '设置全局查找快捷键，隐藏不常用入口', aliases: ['快捷键', 'Ctrl+K', '搜索设置', '隐藏入口', '改键', '查找'], action: { type: 'shortcut-settings' }, group: '设置' },
      { id: 'apprentice-import', title: '导入想学的书', desc: '只会进入学习用途，导入后不会自动开始分析', aliases: ['学徒导入', '只供学徒学习', '学习书', '导入'], action: { type: 'import', purpose: 'learn' }, group: '学徒' },
    ]

    function searchEverything(query, works, bundle, hiddenTabs) {
      const q = String(query || '').trim().toLowerCase()
      const tokens = q ? q.split(/\s+/).filter(Boolean) : []
      const hidden = new Set(Array.isArray(hiddenTabs) ? hiddenTabs : [])
      const scoreText = (text, exact = 0, starts = 0, includes = 0) => {
        if (!q) return 0
        const value = String(text || '').toLowerCase()
        if (!tokens.every(token => value.includes(token))) return -1
        if (value === q) return exact
        if (value.startsWith(q)) return starts
        return includes
      }
      const featureHits = FEATURE_CATALOG.map((item, order) => {
        if (tokens.length) {
          const haystack = `${item.title} ${item.desc} ${(item.aliases || []).join(' ')} ${item.group || ''}`.toLowerCase()
          if (!tokens.every(token => haystack.includes(token))) return null
        }
        let score = scoreText(item.title, 100, 40, 20)
        for (const alias of item.aliases || []) {
          const aliasScore = scoreText(alias, 70, 35, 12)
          if (aliasScore > score) score = aliasScore
        }
        const descScore = scoreText(item.desc, 0, 0, 4)
        if (descScore > score) score = descScore
        const tabHidden = item.tab ? hidden.has(item.tab) : false
        return {
          kind: 'feature', id: `feature-${item.id}`, order, score: tokens.length ? score : 0,
          title: item.title, desc: item.desc, group: item.group || '功能',
          tag: tabHidden ? '已隐藏' : (item.scope === 'work' ? '作品内' : '通用'),
          feature: item,
        }
      }).filter(Boolean).sort((a, b) => b.score - a.score || a.order - b.order)

      const workHits = tokens.length ? (Array.isArray(works) ? works : []).map((work, order) => {
        const titleScore = scoreText(work.title, 90, 36, 18)
        const authorScore = scoreText(work.author, 0, 0, 8)
        const idScore = scoreText(work.id, 0, 0, 6)
        const extraScore = scoreText(`${work.synopsis || ''} ${work.storyRequirements || ''}`, 0, 0, 3)
        const score = Math.max(titleScore, authorScore, idScore, extraScore)
        if (score < 0) return null
        return {
          kind: 'work', id: `work-${work.id}`, order, score,
          title: work.title || '未命名作品',
          desc: `${work.author || '未填作者'} · ${work.chapterCount || 0} 章${work.kind ? ` · ${kindText(work.kind)}` : ''}`,
          group: '我的作品', tag: '作品', work,
        }
      }).filter(Boolean).sort((a, b) => b.score - a.score || a.order - b.order) : []

      const chapterHits = tokens.length && bundle && bundle.work ? (Array.isArray(bundle.chapters) ? bundle.chapters : []).map((chapter, order) => {
        const titleScore = scoreText(chapter.title, 88, 34, 16)
        const idScore = scoreText(chapter.id, 0, 0, 10)
        const goalScore = scoreText(chapter.goal, 0, 0, 4)
        const score = Math.max(titleScore, idScore, goalScore)
        if (score < 0) return null
        return {
          kind: 'chapter', id: `chapter-${chapter.id}`, order, score,
          title: chapter.title || chapter.id,
              desc: `${bundle.work.title || ''} · ${nwChapterDisplayName(chapter, nwBuildChapterIndex(bundle.chapters || [], { fullDirectory: true }))}${chapter.goal ? ` · ${chapter.goal}` : ''}`,
          group: '当前作品的章节', tag: '章节', chapter,
        }
      }).filter(Boolean).sort((a, b) => b.score - a.score || a.order - b.order) : []

      return [...featureHits, ...workHits, ...chapterHits]
    }

    function normalizeReader(raw) {
      const source = raw && typeof raw === 'object' ? raw : {}
      const num = (value, min, max, fallback) => {
        const n = Number(value)
        return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
      }
      return {
        font: Object.prototype.hasOwnProperty.call(READER_FONTS, source.font) ? source.font : READER_DEFAULTS.font,
        fontSize: Math.round(num(source.fontSize, 13, 28, READER_DEFAULTS.fontSize)),
        infoSize: Math.round(num(source.infoSize, 14, 22, READER_DEFAULTS.infoSize)),
        lineHeight: Math.round(num(source.lineHeight, 1.3, 2.6, READER_DEFAULTS.lineHeight) * 10) / 10,
        paraGap: Math.round(num(source.paraGap, 0, 2, READER_DEFAULTS.paraGap) * 20) / 20,
        indent: Math.round(num(source.indent, 0, 4, READER_DEFAULTS.indent) * 2) / 2,
        width: Math.round(num(source.width, 520, 1100, READER_DEFAULTS.width)),
        theme: READER_THEMES.some(item => item[0] === source.theme) ? source.theme : READER_DEFAULTS.theme,
        interfaceSize: INTERFACE_SIZES.some(item => item[0] === source.interfaceSize) ? source.interfaceSize : READER_DEFAULTS.interfaceSize,
        paperTone: PAPER_TONES.some(item => item[0] === source.paperTone) ? source.paperTone : READER_DEFAULTS.paperTone,
        background: READER_BACKGROUNDS.some(item => item[0] === source.background) ? source.background : READER_DEFAULTS.background,
      }
    }
    function clampNumber(value, min, max, fallback) {
      const n = Number(value)
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback
    }
    function editorBaseKey(ed) {
      if (!ed) return 'empty'
      if (ed.source === 'original') return 'original'
      if (ed.source === 'empty') return 'empty'
      return ed.versionId || 'empty'
    }
    function chapterBaseKey(ch) {
      if (!ch) return 'empty'
      if (ch.selectedVersionId) return ch.selectedVersionId
      return ch.hasOriginal ? 'original' : 'empty'
    }
    function chapterDataLabel(data) {
      if (!data) return '空白底稿'
      if (data.version) return versionLabel(data.version)
      if (data.source === 'original') return '导入原文'
      return data.versionId ? nwVersionDisplayName(data.versionId, data.version || null) : '空白底稿'
    }
    function editorViewKey(workId, chapterId) { return `${workId}::${chapterId}` }
    function draftKeyOf(workId, chapterId, baseKey) { return `${workId}::${chapterId}::${baseKey}` }
    function statusText(job) {
      if (!job) return ''
      switch (job.status) {
        case 'queued': return '排队中'
        case 'running':
          if (job.stage === 'resolving') return '准备参考资料与模型设置'
          if (job.stage === 'fallback') return '尝试已配置的备用模型'
          if (job.stage === 'saving') return '正在保存新版本'
          if (job.stage === 'saving-partial') return '正在保存已输出残稿'
          return '生成中'
        case 'done': return '生成成功，已保存新版本'
        case 'failed': return '生成失败'
        case 'cancelled': return '已停止'
        default: return job.stage || job.status || ''
      }
    }
    function isTerminalJob(job) { return Boolean(job && ['done', 'failed', 'cancelled'].includes(job.status)) }
    function usageLine(usage, label = '用量') {
      if (!usage) return `${label}：模型未返回可用 Token 用量（未知）。`
      const pieces = []
      for (const [key, name] of [['inputTokens', '输入'], ['outputTokens', '输出'], ['cacheReadTokens', '缓存读'], ['cacheWriteTokens', '缓存写'], ['reasoningTokens', '推理']]) {
        if (Number.isFinite(usage[key])) pieces.push(`${name} ${usage[key]}`)
      }
      if (pieces.length === 0) return `${label}：未知。`
      return `${label}：${pieces.join(' · ')}${usage.partial ? '（部分尝试未知）' : ''}`
    }
    function usageSummaryLine(usage) {
      if (!usage) return '暂无用量记录。'
      return `请求 ${usage.requests || 0} 次（成功 ${usage.succeeded || 0} / 失败 ${usage.failed || 0} / 停止 ${usage.cancelled || 0}）；输入 ${usage.inputTokens || 0} tokens，输出 ${usage.outputTokens || 0} tokens，缓存读 ${usage.cacheReadTokens || 0}，缓存写 ${usage.cacheWriteTokens || 0}，推理 ${usage.reasoningTokens || 0}${usage.unknownUsageRequests ? `；${usage.unknownUsageRequests} 次用量未知` : ''}。`
    }

    // B8: requested model / per-stage usage / optional price estimate helpers.
    const MODEL_SOURCE_TEXT = {
      manual: '本次手动覆盖', setting: '阶段设置', 'dsh-current': '跟随 DSH 当前模型',
      'fallback-setting': '备用模型设置', fallback: '备用模型', retry: '重试沿用原请求',
    }
    const MODEL_ROLE_TEXT = { primary: '主模型', fallback: '备用', retry: '重试' }
    const MODEL_USAGE_STAGES = [
      ['write', '写作'], ['analysis', '分析'], ['review', '审稿'], ['practice', '练习'], ['memory', '记忆'], ['other', '其他'],
    ]
    function modelSourceText(source) {
      if (!source) return '未记录来源'
      return MODEL_SOURCE_TEXT[source] || String(source)
    }
    function modelRoleText(role) {
      if (!role) return '主模型'
      return MODEL_ROLE_TEXT[role] || String(role)
    }
    function hostModelText(host) {
      if (!host) return ''
      if (typeof host === 'string') return host
      if (typeof host === 'object') {
        const provider = host.provider || host.providerId || ''
        const model = host.model || host.modelId || ''
        if (provider || model) return [provider, model].filter(Boolean).join('/')
      }
      return ''
    }
    function requestedModelLine(actual, hostActualModel) {
      const host = hostModelText(hostActualModel)
      if (!actual) return host ? `宿主确认的实际模型：${host}` : ''
      const requested = `${actual.provider || '?'}/${actual.model || '?'}`
      return host
        ? `已请求模型：${requested} · 宿主确认的实际模型：${host}`
        : `已请求模型：${requested}（实际服务端型号未由宿主确认）`
    }
    function tokenCountText(value) {
      return Number.isFinite(value) ? String(value) : '未知'
    }
    function modelUsageBucketLine(bucket) {
      const b = bucket || {}
      const attempts = Number(b.attempts) || 0
      const pieces = [`尝试 ${attempts} 次`]
      if (Number(b.done) > 0) pieces.push(`成功 ${b.done}`)
      if (Number(b.failed) > 0) pieces.push(`失败 ${b.failed}`)
      if (Number(b.cancelled) > 0) pieces.push(`停止 ${b.cancelled}`)
      pieces.push(`备用 ${Number(b.fallbackAttempts) || 0}`)
      const known = Number(b.usageKnownAttempts) || 0
      const unknown = Number(b.usageUnknownAttempts) || 0
      pieces.push(`已知输入 ${tokenCountText(b.inputTokens)} / 已知输出 ${tokenCountText(b.outputTokens)}`)
      if (unknown > 0) pieces.push(`用量未知 ${unknown} 次${attempts > 0 ? `（已计量 ${known}/${attempts} 次）` : ''}`)
      return pieces.join(' · ')
    }
    function modelCostText(cost) {
        if (!cost || typeof cost !== 'object') return '费用估算：未配置匹配价格，仅显示原始用量。'
      const formatAmount = value => {
        const n = Number(value)
        if (!Number.isFinite(n)) return '未知'
        return n.toFixed(6).replace(/\.?0+$/, '')
      }
      const pieces = []
      const byCurrency = cost.byCurrency && typeof cost.byCurrency === 'object' && !Array.isArray(cost.byCurrency) ? cost.byCurrency : null
      if (byCurrency && Object.keys(byCurrency).length > 0) {
        for (const [currency, amount] of Object.entries(byCurrency)) pieces.push(`${currency} ${formatAmount(amount)}`)
      } else if (cost.amount !== null && cost.amount !== undefined && Number.isFinite(Number(cost.amount))) {
        pieces.push(`${cost.currency || ''} ${formatAmount(cost.amount)}`.trim())
      }
      const coverage = `覆盖 ${Number(cost.coveredAttempts) || 0} 次${Number(cost.unpricedAttempts) > 0 ? `，另有 ${cost.unpricedAttempts} 次未匹配价格` : ''}`
      const amountText = pieces.length ? `估算约 ${pieces.join(' / ')}` : '金额未知'
      const note = cost.note || '仅估算输入/输出 Token，不含缓存、推理或其他未计项。'
      return `费用估算（可选，不是实际账单）：${amountText}；${coverage}${cost.unit === 'per_million_tokens' ? '；按每百万 Token 单价' : ''}。${note}`
    }
    function modelUsageLines(modelUsage) {
      if (!modelUsage || typeof modelUsage !== 'object') {
        return { buckets: [], notes: ['这个任务没有可汇总的模型调用记录，用量显示为未知。'], cost: modelCostText(null) }
      }
      const byStage = modelUsage.byStage && typeof modelUsage.byStage === 'object' ? modelUsage.byStage : {}
      const buckets = []
      for (const [key, label] of MODEL_USAGE_STAGES) {
        const bucket = byStage[key]
        if (!bucket || !(Number(bucket.attempts) > 0)) continue
        buckets.push({ key, label, text: modelUsageBucketLine(bucket) })
      }
      const totals = modelUsage.totals && typeof modelUsage.totals === 'object' ? modelUsage.totals : null
      const notes = []
      if (totals) {
        const attempts = Number(totals.attempts) || 0
        notes.push(`合计：尝试 ${attempts} 次 · 失败 ${Number(totals.failed) || 0} 次 · 备用 ${Number(totals.fallbackAttempts) || 0} 次${Number(totals.cancelled) > 0 ? ` · 停止 ${totals.cancelled} 次` : ''} · 已知输入 ${tokenCountText(totals.inputTokens)} / 已知输出 ${tokenCountText(totals.outputTokens)}`)
        const unknown = Number(totals.usageUnknownAttempts) || 0
        if (totals.partial === true || unknown > 0) {
          const known = Number(totals.usageKnownAttempts) || 0
          notes.push(`计量不完整：${unknown} 次调用的 Token 用量未知${attempts > 0 ? `，已知值只覆盖 ${known}/${attempts} 次尝试` : ''}；未知不显示为 0。`)
        }
      } else if (buckets.length === 0) {
        notes.push('没有模型调用记录；用量显示为未知，不按 0 计算。')
      }
      return { buckets, notes, cost: modelCostText(modelUsage.cost) }
    }
    function attemptUsageText(attempt) {
      if (!attempt || attempt.usageKnown === false || !attempt.usage) return '用量：未知（模型未返回可用 Token）'
      return usageLine(attempt.usage, '用量')
    }
    const MODEL_CATALOG_CACHE = new WeakMap()
    function loadModelCatalog(call) {
      if (!call) return Promise.resolve({ ok: false, error: '当前无法读取可选模型。' })
      let entry = MODEL_CATALOG_CACHE.get(call)
      if (!entry) {
        entry = Promise.resolve()
          .then(() => call('getModels', {}))
          .then(data => ({ ok: true, data }))
          .catch(error => {
            MODEL_CATALOG_CACHE.delete(call)
            return { ok: false, error: messageOf(error, '读取可选模型失败。') }
          })
        MODEL_CATALOG_CACHE.set(call, entry)
      }
      return entry
    }
    // Lazy per-request model override picker: only reads getModels when opened,
    // so ordinary typing/rendering never triggers extra RPCs.
    function ModelOverrideControl({ call, value, onChange, disabled = false, label = '本次模型' }) {
      const [open, setOpen] = useState(false)
      const [catalog, setCatalog] = useState({ loaded: false, loading: false, error: '', data: null })
      const [manual, setManual] = useState('')
      const [manualError, setManualError] = useState('')
      const fetchCatalog = async () => {
        setCatalog(prev => ({ ...prev, loading: true, error: '' }))
        const res = await loadModelCatalog(call)
        if (res.ok) setCatalog({ loaded: true, loading: false, error: '', data: res.data })
        else setCatalog(prev => ({ ...prev, loaded: false, loading: false, error: res.error }))
      }
      const toggle = () => {
        const next = !open
        setOpen(next)
        if (next && !catalog.loaded && !catalog.loading) fetchCatalog()
      }
      const models = Array.isArray(catalog.data?.catalog?.models) ? catalog.data.catalog.models : []
      const providers = Array.isArray(catalog.data?.catalog?.providers) ? catalog.data.catalog.providers : []
      const providerName = id => providers.find(item => item.id === id)?.name || id
      const optionValues = new Set(models.map(model => `${model.provider}/${model.id}`))
      const selectable = catalog.data?.catalog?.enumerable === true && models.length > 0
      const applyManual = () => {
        const text = String(manual || '').trim()
        const slash = text.indexOf('/')
        if (slash <= 0 || slash === text.length - 1 || /\s/.test(text)) { setManualError('请填写 provider/model 形式，例如 provider/model-id。'); return }
        setManualError('')
        onChange(text)
        setManual('')
        setOpen(false)
      }
      return h('div', { className: 'nw-card nw-card-flat', style: { padding: '6px 8px', gap: 5, border: '1px solid var(--nw-line)' } },
        h('div', { className: 'nw-row' },
          h('span', { className: 'nw-label' }, `${label}：`),
          h('span', { className: 'nw-small' }, value ? `手动覆盖 ${value}（只影响本次请求）` : '跟随阶段设置'),
          h('span', { className: 'nw-spacer' }),
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled, onClick: toggle }, open ? '收起选项' : '选择本次模型')),
        open ? h('div', { className: 'nw-alert nw-alert-info', style: { padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 5 } },
          h('div', { className: 'nw-muted nw-small' }, '只覆盖本次请求，不改阶段路由；留空跟随阶段设置。'),
          catalog.loading ? h('div', { className: 'nw-muted nw-small' }, '正在读取可选模型…')
            : catalog.error ? h('div', { className: 'nw-row' },
              h('span', { className: 'nw-small', style: { color: 'var(--nw-error)' } }, catalog.error),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled, onClick: fetchCatalog }, '重试读取'))
              : selectable ? h('select', {
                className: 'nw-select', value: value || '', disabled, 'aria-label': `${label}覆盖`,
                onChange: event => { onChange(event.target.value); setOpen(false) },
              },
                h('option', { value: '' }, '跟随阶段设置（默认，不手动覆盖）'),
                value && !optionValues.has(value) ? h('option', { value }, `已手动指定（当前列表未列出）：${value}`) : null,
                models.map(model => h('option', { key: `${model.provider}/${model.id}`, value: `${model.provider}/${model.id}` }, `${providerName(model.provider)} / ${model.name || model.id}（${model.provider}/${model.id}）`)))
              : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
                h('div', { className: 'nw-muted nw-small' }, catalog.data?.catalog?.reason || '当前无法枚举模型，可直接填写 provider/model 编号。'),
                h('div', { className: 'nw-row' },
                  h('input', { className: 'nw-input', style: { flex: '1 1 180px' }, value: manual, disabled, placeholder: 'provider/model', 'aria-label': `${label}手动编号`, onChange: event => { setManual(event.target.value); setManualError('') } }),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: disabled || !manual.trim(), onClick: applyManual }, '使用此模型')),
                manualError ? h('div', { className: 'nw-small', style: { color: 'var(--nw-error)' } }, manualError) : null),
          value ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled, onClick: () => { onChange(''); setOpen(false) } }, '恢复跟随阶段设置')) : null) : null)
    }

    function field(label, control, hint) {
      return h('label', { className: 'nw-field' },
        h('span', { className: 'nw-label' }, label),
        control,
        hint ? h('span', { className: 'nw-muted nw-small' }, hint) : null)
    }

    // Paragraph-aware plain text editor used by the main writing shell.
    // The DOM is managed imperatively so typing/IME never loses the caret,
    // while external chapter switches rebuild from the canonical text.
    function buildEditableDom(root, text) {
      root.textContent = ''
      const lines = String(text ?? '').split('\n')
      for (const line of lines) {
        const p = document.createElement('p')
        if (line) p.appendChild(document.createTextNode(line))
        else p.appendChild(document.createElement('br'))
        root.appendChild(p)
      }
    }
    function serializeEditable(parent) {
      const nodes = Array.from(parent.childNodes || [])
      const parentBlock = parent.nodeType === 1 && ['P', 'DIV', 'LI', 'BLOCKQUOTE'].includes(parent.nodeName)
      let out = ''
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i]
        if (node.nodeType === 3) { out += node.nodeValue || ''; continue }
        if (node.nodeType !== 1) continue
        if (node.nodeName === 'BR') {
          if (parentBlock && i === nodes.length - 1) continue
          out += '\n'
          continue
        }
        const block = ['P', 'DIV', 'LI', 'BLOCKQUOTE'].includes(node.nodeName)
        const inner = serializeEditable(node)
        if (block) {
          if (out && !out.endsWith('\n')) out += '\n'
          out += inner
          const rest = nodes.slice(i + 1).some(n => n.nodeType === 1 || (n.nodeType === 3 && n.nodeValue))
          if (rest && !out.endsWith('\n')) out += '\n'
        } else out += inner
      }
      return out
    }
    function editableTextOf(root) { return root ? serializeEditable(root) : '' }
    function editableBlocks(root) {
      const blocks = Array.from(root.childNodes || []).filter(n => n.nodeType === 1 && !['BR', 'SCRIPT', 'STYLE'].includes(n.nodeName))
      return blocks.length ? blocks : [root]
    }
    function measureEditableNode(node) {
      if (!node || node.nodeType !== 1) return 0
      if (node.nodeName === 'BR') return 1
      return serializeEditable(node).length
    }
    function offsetInsideBlock(block, targetNode, targetOffset) {
      let offset = 0
      let found = false
      const visit = node => {
        if (found) return
        if (node === targetNode) {
          found = true
          if (node.nodeType === 3) { offset += targetOffset; return }
          if (node.nodeType === 1) {
            const kids = Array.from(node.childNodes)
            const limit = Math.min(targetOffset, kids.length)
            for (let i = 0; i < limit; i += 1) offset += measureEditableNode(kids[i])
          }
          return
        }
        if (node.nodeType === 3) { offset += (node.nodeValue || '').length; return }
        if (node.nodeType === 1) {
          if (node.nodeName === 'BR') { offset += 1; return }
          for (const child of node.childNodes) { visit(child); if (found) return }
        }
      }
      visit(block)
      return offset
    }
    function captureEditableSelection(root) {
      if (!root || typeof window === 'undefined' || typeof window.getSelection !== 'function') return null
      const selection = window.getSelection()
      if (!selection || !selection.rangeCount) return null
      const range = selection.getRangeAt(0)
      if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
      const blocks = editableBlocks(root)
      const blockIndex = node => {
        if (node === root) return 0
        let current = node
        while (current && current.parentNode && current.parentNode !== root) current = current.parentNode
        const index = blocks.indexOf(current)
        return index >= 0 ? index : 0
      }
      const startBlock = blockIndex(range.startContainer)
      const endBlock = blockIndex(range.endContainer)
      const startOffset = range.startContainer === root ? 0 : offsetInsideBlock(blocks[startBlock], range.startContainer, range.startOffset)
      const endOffset = range.endContainer === root ? (range.endOffset === 0 ? 0 : serializeEditable(blocks[endBlock]).length) : offsetInsideBlock(blocks[endBlock], range.endContainer, range.endOffset)
      return { startBlock, startOffset, endBlock, endOffset, collapsed: range.collapsed }
    }
    function resolveEditablePoint(block, charOffset) {
      let remaining = Math.max(0, charOffset)
      let lastNode = null
      const walk = node => {
        if (node.nodeType === 3) {
          const len = (node.nodeValue || '').length
          if (remaining <= len) return { node, offset: remaining }
          remaining -= len
          lastNode = node
          return null
        }
        if (node.nodeType === 1) {
          if (node.nodeName === 'BR') {
            if (remaining === 0) {
              const parent = node.parentNode
              return { node: parent, offset: Array.from(parent.childNodes).indexOf(node) }
            }
            remaining -= 1
            lastNode = node
            return null
          }
          for (const child of node.childNodes) {
            const hit = walk(child)
            if (hit) return hit
          }
        }
        return null
      }
      const hit = walk(block)
      if (hit) return hit
      if (lastNode && lastNode.nodeType === 3) return { node: lastNode, offset: (lastNode.nodeValue || '').length }
      return { node: block, offset: block.childNodes.length }
    }
    function restoreEditableSelection(root, saved) {
      if (!root || !saved || typeof window === 'undefined' || typeof window.getSelection !== 'function') return false
      try {
        const blocks = editableBlocks(root)
        const clampIndex = value => Math.min(Math.max(Number(value) || 0, 0), blocks.length - 1)
        const startBlock = blocks[clampIndex(saved.startBlock)]
        const endBlock = blocks[clampIndex(saved.endBlock)]
        const start = resolveEditablePoint(startBlock, Number(saved.startOffset) || 0)
        const end = resolveEditablePoint(endBlock, Number(saved.endOffset) || 0)
        const range = document.createRange()
        range.setStart(start.node, start.offset)
        range.setEnd(end.node, end.offset)
        const selection = window.getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        return true
      } catch { return false }
    }
    // V0.6-07: selection helpers kept pure so entry/context assembly can be tested without React.
    const SELECTION_MENU_ITEMS = [
      { id: 'lookup', label: '查人物及原文', hint: '沿用已有拆书档案、人物设定与前情，查正文/原文出处' },
      { id: 'rewrite', label: '改写选段', hint: '用现有审稿模型只改写选段所在段落，另存新版本，旧稿与未保存草稿保留' },
      { id: 'explain', label: '解释选段', hint: '把选段和解释请求放进指定 DSH 原生会话的未发送草稿（不自动发送）' },
      { id: 'discuss', label: '就近讨论', hint: '把简短上下文放进原生对话输入框（不自动发送）' },
      { id: 'discuss-opinion', label: '带意见讨论', hint: '附上你的意见，再放进指定原生对话的未发送草稿' },
      { id: 'note', label: '记到灵感便笺', hint: '把选段带进右侧灵感便笺并关联当前章节，保存前不改动作品资料或正文' },
      { id: 'apprentice', label: '交给学徒', hint: '先展示作品、章节、版本和选段，由你决定是否保存为待筛选写法；不自动开始学习' },
    ]
    const SELECTION_EXPLAIN_OPINION = '请解释这段文字的意思、语气，以及它在当前场景里的作用；先只讨论，不要直接改稿。'
    const EDITOR_SCRATCH_KEY = 'novel-workshop:editor-scratch:v1'
    function selectionTextOf(text, selection) {
      if (!selection || selection.collapsed) return ''
      const lines = String(text ?? '').split('\n')
      const clampBlock = value => Math.min(Math.max(Number(value) || 0, 0), Math.max(0, lines.length - 1))
      const startBlock = clampBlock(selection.startBlock)
      const endBlock = clampBlock(selection.endBlock)
      const startOffset = Math.max(0, Number(selection.startOffset) || 0)
      const endOffset = Math.max(0, Number(selection.endOffset) || 0)
      if (startBlock === endBlock) return String(lines[startBlock] ?? '').slice(startOffset, Math.max(startOffset, endOffset))
      const parts = [String(lines[startBlock] ?? '').slice(startOffset)]
      for (let index = startBlock + 1; index < endBlock; index += 1) parts.push(String(lines[index] ?? ''))
      parts.push(String(lines[endBlock] ?? '').slice(0, endOffset))
      return parts.join('\n')
    }
    // Collect every unsaved chapter draft of a work, including drafts left in
    // other chapters behind a clean current chapter. Pure helper for leave/discard guards.
    function collectUnsavedDrafts({ drafts, workId, editor } = {}) {
      const map = new Map()
      const list = !drafts
        ? []
        : (typeof drafts.get === 'function' && typeof drafts.forEach === 'function')
          ? Array.from(drafts.values())
          : (Array.isArray(drafts) ? drafts : [])
      for (const draft of list) {
        if (!draft || !draft.chapterId) continue
        if (workId && draft.workId && draft.workId !== workId) continue
        if (String(draft.text ?? '') === String(draft.baseline ?? '')) continue
        map.set(draft.chapterId, {
          chapterId: draft.chapterId, workId: draft.workId || workId || '',
          text: draft.text, baseline: draft.baseline,
        })
      }
      if (editor && editor.chapterId && String(editor.text ?? '') !== String(editor.baseline ?? '')) {
        map.set(editor.chapterId, {
          chapterId: editor.chapterId, workId: workId || '',
          text: editor.text, baseline: editor.baseline,
        })
      }
      return Array.from(map.values())
    }
    function selectionRangeFromQuote(text, start, length) {
      const value = String(text ?? '')
      const from = Math.max(0, Math.min(value.length, Number(start) || 0))
      const len = Math.max(0, Math.min(value.length - from, Number(length) || 0))
      if (len <= 0) return null
      const before = value.slice(0, from).split('\n')
      const selected = value.slice(from, from + len).split('\n')
      return {
        startBlock: before.length - 1,
        startOffset: before[before.length - 1].length,
        endBlock: before.length - 1 + selected.length - 1,
        endOffset: selected[selected.length - 1].length,
        collapsed: false,
      }
    }
    // Find a quote in the current editor text. Hints from checks/reviews are
    // used when they still point at the same text; whitespace differences fall
    // back to the same squeeze matching used by the backend.
    function findQuoteRange(text, quote, hintOffset) {
      const source = String(text ?? '')
      const raw = String(quote ?? '')
      if (!raw.trim()) return null
      const candidates = [raw]
      if (raw.length > 1 && /…$/.test(raw)) candidates.push(raw.slice(0, -1))
      for (const needle of candidates) {
        const hint = Number(hintOffset)
        if (Number.isInteger(hint) && hint >= 0 && source.slice(hint, hint + needle.length) === needle) {
          return { start: hint, length: needle.length }
        }
        const direct = source.indexOf(needle)
        if (direct >= 0) return { start: direct, length: needle.length }
      }
      const target = candidates[1] || candidates[0]
      const squeezed = target.replace(/\s+/g, '')
      if (!squeezed) return null
      let built = ''
      const map = []
      for (let index = 0; index < source.length; index += 1) {
        const ch = source[index]
        if (/\s/.test(ch)) continue
        built += ch
        map.push(index)
      }
      const at = built.indexOf(squeezed)
      if (at < 0) return null
      const start = map[at]
      const end = map[at + squeezed.length - 1]
      return { start, length: end - start + 1 }
    }
    // 1-based ordinals of non-empty paragraphs touched by a selection, matching
    // the review service's targetParagraphs convention.
    function selectionParagraphOrdinals(text, selection) {
      if (!selection || selection.collapsed) return []
      const lines = String(text ?? '').split('\n')
      const clampBlock = value => Math.min(Math.max(Number(value) || 0, 0), Math.max(0, lines.length - 1))
      const startBlock = clampBlock(selection.startBlock)
      const endBlock = clampBlock(selection.endBlock)
      if (endBlock < startBlock) return []
      const ordinals = []
      let ordinal = 0
      for (let index = 0; index < lines.length; index += 1) {
        if (!lines[index].trim()) continue
        ordinal += 1
        if (index >= startBlock && index <= endBlock) ordinals.push(ordinal)
      }
      return ordinals
    }
    function editorSelectionSnapshot(editor, selection, dirty) {
      if (!editor || !editor.chapterId || !selection || selection.collapsed) return null
      const quote = selectionTextOf(editor.text, selection)
      if (!quote.trim()) return null
      const range = selectionGlobalRange(editor.text, selection)
      if (!range || range.end <= range.start) return null
      const source = editor.source || 'empty'
      const versionId = source === 'original' ? 'original' : (editor.versionId || null)
      return {
        chapterId: editor.chapterId, versionId, source,
        canUseSavedVersion: source !== 'original' && source !== 'empty' && Boolean(editor.versionId),
        canAnnotateVersion: source !== 'empty' && Boolean(versionId),
        dirty: Boolean(dirty), quote, start: range.start, end: range.end,
        selection, targetParagraphs: selectionParagraphOrdinals(editor.text, selection),
        text: editor.text, length: editor.text.length,
      }
    }
    function collapsedRangeFromOffset(text, offset) {
      const value = String(text ?? '')
      const from = Math.max(0, Math.min(value.length, Number(offset) || 0))
      const before = value.slice(0, from).split('\n')
      const block = before.length - 1
      const blockOffset = before[before.length - 1].length
      return { startBlock: block, startOffset: blockOffset, endBlock: block, endOffset: blockOffset, collapsed: true }
    }
    function escapeLiteralRegExp(value) {
      return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }
    function literalMatches(text, query, caseSensitive = true) {
      const source = String(text ?? '')
      const needle = String(query ?? '')
      if (!needle) return []
      const pattern = new RegExp(escapeLiteralRegExp(needle), caseSensitive ? 'g' : 'gi')
      const matches = []
      let found
      while ((found = pattern.exec(source)) !== null) {
        if (!found[0]) { pattern.lastIndex += 1; continue }
        matches.push({ index: found.index, length: found[0].length })
        if (matches.length >= 50000) break
      }
      return matches
    }
    function replaceLiteral(text, query, replacement, caseSensitive = true) {
      const source = String(text ?? '')
      const needle = String(query ?? '')
      if (!needle) return source
      const pattern = new RegExp(escapeLiteralRegExp(needle), caseSensitive ? 'g' : 'gi')
      return source.replace(pattern, () => String(replacement ?? ''))
    }
    function replacementExamples(text, query, replacement, caseSensitive = true, limit = 3) {
      const source = String(text ?? '')
      return literalMatches(source, query, caseSensitive).slice(0, limit).map(match => {
        const start = Math.max(0, match.index - 20)
        const end = Math.min(source.length, match.index + match.length + 20)
        const before = `${start > 0 ? '…' : ''}${source.slice(start, end).replace(/\n/g, '↵')}${end < source.length ? '…' : ''}`
        const afterRaw = `${source.slice(start, match.index)}${replacement}${source.slice(match.index + match.length, end)}`
        const after = `${start > 0 ? '…' : ''}${afterRaw.replace(/\n/g, '↵')}${end < source.length ? '…' : ''}`
        return { before, after }
      })
    }
    function buildChapterReplacePreview(text, query, replacement, caseSensitive = true) {
      const matches = literalMatches(text, query, caseSensitive)
      const afterText = replaceLiteral(text, query, replacement, caseSensitive)
      return {
        scope: 'chapter', query, replacement, caseSensitive,
        totalMatches: matches.length,
        totalChapters: matches.length ? 1 : 0,
        chapters: matches.length ? [{
          count: matches.length,
          beforeChars: String(text ?? '').length,
          afterChars: afterText.length,
          examples: replacementExamples(text, query, replacement, caseSensitive),
        }] : [],
        afterText,
      }
    }
    const FORMAT_SAMPLE_LIMIT = 12
    function formatNovelText(input) {
      const before = String(input ?? '')
      const crlfCount = (before.match(/\r\n/g) || []).length
      const crCount = (before.match(/\r(?!\n)/g) || []).length
      const lineEndingCount = crlfCount + crCount
      if (!before) {
        return {
          before, after: '', changed: false,
          blankLinesRemoved: 0, trimmedLines: 0,
          lineEndingsChanged: false, lineEndingCount: 0, crlfCount: 0, crCount: 0,
          beforeChars: 0, afterChars: 0,
          examples: [], blankGroups: [], trimItems: [],
        }
      }
      const normalized = before.replace(/\r\n?/g, '\n')
      const rawLines = normalized.split('\n')
      const kept = []
      const blankGroups = []
      const trimItems = []
      const examples = []
      let blankLinesRemoved = 0
      let trimmedLines = 0
      let blankRun = null
      for (let index = 0; index < rawLines.length; index += 1) {
        const line = rawLines[index]
        const lineNo = index + 1
        if (!line.trim()) {
          blankLinesRemoved += 1
          if (blankRun) blankRun.count += 1
          else {
            blankRun = { kind: 'blank', startLine: lineNo, count: 1, whitespaceRows: 0 }
            blankGroups.push(blankRun)
          }
          if (line.length > 0) blankRun.whitespaceRows += 1
          continue
        }
        blankRun = null
        const leadingMatch = line.match(/^[\u3000 \t]+/)
        const trailingMatch = line.match(/[\s\u3000]+$/)
        const cleaned = line.replace(/^[\u3000 \t]+/, '').replace(/[\s\u3000]+$/, '')
        if (cleaned !== line) {
          const places = []
          if (leadingMatch) places.push('行首')
          if (trailingMatch) places.push('行尾')
          trimmedLines += 1
          trimItems.push({ kind: 'trim', line: lineNo, where: `${places.join('与')}空白`, before: line, after: cleaned })
        }
        kept.push(cleaned)
      }
      blankGroups.forEach(group => {
        if (examples.length < FORMAT_SAMPLE_LIMIT * 2) examples.push({ kind: 'blank', startLine: group.startLine, count: group.count, before: `第 ${group.startLine} 行起连续 ${group.count} 个空行`, after: '（删除空行）' })
      })
      trimItems.slice(0, FORMAT_SAMPLE_LIMIT).forEach(item => examples.push({ kind: 'trim', line: item.line, before: item.before, after: item.after }))
      const after = kept.join('\n')
      return {
        before, after, changed: after !== before,
        blankLinesRemoved, trimmedLines,
        lineEndingsChanged: lineEndingCount > 0, lineEndingCount, crlfCount, crCount,
        beforeChars: before.length, afterChars: after.length,
        examples, blankGroups, trimItems,
      }
    }
    function formatSummaryLine(formatted) {
      const parts = []
      if (formatted.blankLinesRemoved > 0) parts.push(`删除 ${formatted.blankLinesRemoved} 个空行`)
      if (formatted.trimmedLines > 0) parts.push(`清理 ${formatted.trimmedLines} 行首尾空白`)
      if (formatted.lineEndingsChanged) parts.push(`统一 ${formatted.lineEndingCount} 处换行`)
      if (!parts.length) parts.unshift('没有可应用的排版变化')
      parts.push(formatted.changed ? `${formatted.beforeChars} → ${formatted.afterChars} 字符` : `${formatted.beforeChars} 字符`)
      parts.push('仅当前章草稿')
      return parts.join(' · ')
    }
    const FORMAT_REFRESH_NOTICE = '当前正文或章节已变化，预览已刷新为最新草稿，请重新查看后再应用。'
    const NAME_STYLE_POOLS = {
      中性: ['清和', '知远', '明溪', '云舟', '景行', '安然', '予安', '星野', '望舒', '听澜', '书宁', '见山'],
      清冷: ['霜白', '寒川', '月泠', '疏影', '雪青', '孤竹', '夜岚', '素弦', '冷泉', '秋辞', '白露', '朝霁'],
      温润: ['怀瑾', '温言', '润之', '春和', '景明', '玉衡', '清晏', '嘉木', '南乔', '如晦', '可期', '元安'],
      明亮: ['昭昭', '晴川', '朝阳', '星回', '明烛', '初阳', '乐知', '温晴', '云舒', '向晚', '鹿鸣', '朝露'],
      锋利: ['锋回', '长策', '破云', '岁寒', '戡乱', '惊蛰', '逐风', '无咎', '断川', '凌霜', '照野', '问津'],
    }
    function localNameCandidates(seed = '', surname = '', style = '中性', count = 8) {
      const pool = NAME_STYLE_POOLS[style] || NAME_STYLE_POOLS['中性']
      const text = `${String(seed || '')}|${String(surname || '')}|${style}`
      let hash = 0
      for (let i = 0; i < text.length; i += 1) hash = ((hash * 31) + text.charCodeAt(i)) >>> 0
      const prefix = String(surname || '').trim().slice(0, 2)
      const wanted = Math.max(1, Math.min(pool.length, Math.round(Number(count) || 8)))
      const names = []
      for (let i = 0; i < wanted; i += 1) names.push(`${prefix}${pool[(hash + i * 5) % pool.length]}`)
      return Array.from(new Set(names))
    }
    function highlightedParts(text, query, caseSensitive = false) {
      const source = String(text ?? '')
      const matches = literalMatches(source, query, caseSensitive)
      if (!matches.length) return [{ text: source, match: -1 }]
      const parts = []
      let cursor = 0
      matches.forEach((match, index) => {
        if (match.index > cursor) parts.push({ text: source.slice(cursor, match.index), match: -1 })
        parts.push({ text: source.slice(match.index, match.index + match.length), match: index })
        cursor = match.index + match.length
      })
      if (cursor < source.length) parts.push({ text: source.slice(cursor), match: -1 })
      return parts
    }
    function buildDshHandoffText({ workTitle, workId, chapterTitle, chapterId, versionLabel, dirty, selectionText, selection, opinion, intent, versionId }) {
      const raw = String(selectionText ?? '').replace(/\r\n?/g, '\n')
      const clipped = !intent && raw.length > 1200 ? `${raw.slice(0, 1200)}\n……（选段较长，已截断，仅保留前 1200 字）` : raw
      const lines = [
        intent ? '【小说工作室 · 对话创作】' + intent : '【小说工作室 · 选段讨论】',
        `作品：《${String(workTitle || '未命名')}》`,
        `章节：${chapterTitle || (chapterId ? NW_CHAPTER_PENDING_TEXT : '未选择')}`,
        `版本：${versionLabel || '空白底稿'}`,
        `来源：${dirty ? '未保存草稿（以下文字尚未保存，不代表正式稿）' : '已保存内容'}`,
      ]
      if (intent) {
        lines.push('作品 ID：' + workId, '章节 ID：' + chapterId, '版本 ID：' + (versionId || '无'))
        lines.push('如需正文，请只读核对上述章节和版本。版本不符或资料不足时先询问，不要自行换稿。')
        if (dirty) lines.push('未保存的修改仅限下方引用，未附整章草稿。')
      }
      if (selection && !selection.collapsed) lines.push(`选区：第 ${Number(selection.startBlock) + 1} 段第 ${Number(selection.startOffset) + 1} 字 → 第 ${Number(selection.endBlock) + 1} 段第 ${Number(selection.endOffset)} 字`)
      if (raw.trim()) lines.push('', dirty ? '【选段原文（未保存草稿）】' : '【选段原文】', clipped)
      else lines.push('', '【范围】当前章（未选中文字）')
      const authorOpinion = String(opinion ?? '').replace(/\r\n?/g, '\n').trim()
      if (authorOpinion) lines.push('', intent ? '【本次要求】' : '【作者意见】', authorOpinion)
      if (intent) {
        lines.push('', '请按“' + intent + '”在聊天中回答。写作只给候选文本，讨论和分析只给意见。不要启动生成任务、写入作品或确认设定。')
        return lines.join('\n')
      }
      lines.push('', '说明：请在原生对话里讨论以上内容；正式设定或正文的修改仍由我在小说工作室确认，不要直接当成已保存稿件。')
      return lines.join('\n')
    }
    // DSH 0.4.0-rc.1 quote API, adapted from cuigengji 0.8.2's session-scoped composer.
    // A supplied slot session takes precedence; never redirect a missing/stale explicit binding.
    function dshTargetSession(ctx, sessionId) {
      if (typeof sessionId === 'string' && sessionId.trim()) return sessionId
      try {
        const id = serviceOf(ctx, 'sidebarRight')?.mounted?.getSnapshot?.()
        return typeof id === 'string' && id.trim() ? id : ''
      } catch { return '' }
    }
    function dshQuoteInput(ctx, sessionId) {
      if (!sessionId) return null
      try {
        const sessions = serviceOf(ctx, 'sessions') || (typeof ctx?.get === 'function' ? ctx.get('sessions') : undefined)
        const binding = sessions?.binding?.(sessionId)
        if (!binding?.ctx) return null
        let conversation
        try { conversation = typeof ctx?.get === 'function' ? ctx.get('conversation') : undefined } catch {}
        conversation ||= serviceOf(ctx, 'conversation')
        const input = conversation?.input?.for?.(binding.ctx)
        return typeof input?.insertQuote === 'function' ? input : null
      } catch { return null }
    }
    async function insertDshQuote(ctx, sessionId, payload) {
      const input = dshQuoteInput(ctx, sessionId)
      if (!input) return 'unavailable'
      try {
        const result = await input.insertQuote(payload.text, payload.summary)
        return result === true ? 'inserted' : result === false ? 'unavailable' : 'unknown'
      } catch { return 'unknown' }
    }
    function buildDshQuotePayload(context, opinion) {
      const text = buildDshHandoffText({ ...context, opinion })
      const title = `《${context.workTitle || '未命名'}》 / ${context.chapterTitle || context.chapterId || '未选章节'}`
      return { text, summary: {
        label: `${context.chapterTitle || '当前章'} · ${context.selectionText ? '选段' : '当前章'}`,
        title,
        detail: context.dirty ? '未保存草稿' : context.versionLabel,
        body: String(opinion || context.intent || context.selectionText || '当前章讨论').slice(0, 240),
      } }
    }
    function readEditorScratch() {
      try {
        if (typeof window === 'undefined' || !window.sessionStorage) return null
        const parsed = JSON.parse(window.sessionStorage.getItem(EDITOR_SCRATCH_KEY) || 'null')
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
      } catch { return null }
    }
    function writeEditorScratch(snapshot) {
      try {
        if (typeof window === 'undefined' || !window.sessionStorage) return false
        window.sessionStorage.setItem(EDITOR_SCRATCH_KEY, JSON.stringify(snapshot))
        return true
      } catch { return false }
    }
    function clearEditorScratch() {
      try {
        if (typeof window === 'undefined' || !window.sessionStorage) return
        window.sessionStorage.removeItem(EDITOR_SCRATCH_KEY)
      } catch {}
    }
    async function copyTextToClipboard(text) {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch {}
      try {
        if (typeof document === 'undefined' || !document.body) return false
        const area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false
        document.body.removeChild(area)
        return ok === true
      } catch { return false }
    }
    function EditableText({ value, disabled, onChange, onSelectionChange, onSelectionMenu, onUndoRedo, onOpenFindReplace, apiRef, placeholder, ariaLabel }) {
      const ref = useRef(null)
      const lastValueRef = useRef(null)
      const lastNodeRef = useRef(null)
      const syncDom = (node = ref.current) => {
        if (!node) return
        if (lastNodeRef.current !== node || lastValueRef.current !== value) {
          buildEditableDom(node, value)
          lastNodeRef.current = node
          lastValueRef.current = value
        }
      }
      useEffect(() => {
        syncDom()
      }, [value])
      useEffect(() => {
        if (!apiRef) return undefined
        apiRef.current = {
          getSelection: () => captureEditableSelection(ref.current),
          setSelection: saved => restoreEditableSelection(ref.current, saved),
          focus: () => { try { ref.current?.focus?.() } catch {} },
          root: () => ref.current,
        }
        return () => { if (apiRef.current) apiRef.current = null }
      }, [apiRef])
      const syncSelection = () => {
        if (!onSelectionChange || !ref.current) return
        const selection = captureEditableSelection(ref.current)
        let rect = null
        try {
          if (selection && !selection.collapsed && typeof window !== 'undefined' && typeof window.getSelection === 'function') {
            const current = window.getSelection()
            if (current && current.rangeCount) rect = current.getRangeAt(0).getBoundingClientRect()
          }
        } catch {}
        onSelectionChange(selection, rect)
      }
      const handleInput = () => {
        const root = ref.current
        if (!root) return
        const next = editableTextOf(root)
        lastValueRef.current = next
        if (onChange) onChange(next)
        syncSelection()
      }
      const handlePaste = event => {
        const text = event.clipboardData?.getData?.('text/plain')
        if (typeof text !== 'string') return
        event.preventDefault()
        if (disabled) return
        const normalized = text.replace(/\r\n?/g, '\n')
        try {
          if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, normalized)) return
        } catch {}
        const selection = window.getSelection()
        if (!selection || !selection.rangeCount) return
        const range = selection.getRangeAt(0)
        range.deleteContents()
        range.insertNode(document.createTextNode(normalized))
        range.collapse(false)
        selection.removeAllRanges()
        selection.addRange(range)
        handleInput()
      }
      return h('div', { className: 'nw-writer-edit-wrap' },
        value === '' && placeholder ? h('div', { className: 'nw-writer-placeholder', 'aria-hidden': true }, placeholder) : null,
        h('div', {
          ref: node => {
            ref.current = node
            if (node) syncDom(node)
          },
          className: 'nw-writer-editor',
          contentEditable: !disabled,
          suppressContentEditableWarning: true,
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': ariaLabel || '章节正文编辑器',
          'aria-keyshortcuts': onSelectionMenu ? 'Shift+F10' : undefined,
          spellCheck: false,
          onInput: handleInput,
          onSelect: syncSelection,
          onKeyDown: event => {
            if (!disabled && !event.isComposing && event.keyCode !== 229 && !event.altKey && (event.ctrlKey || event.metaKey)) {
              const key = String(event.key || '').toLowerCase()
              if (key === 'z') {
                event.preventDefault()
                onUndoRedo?.(event.shiftKey ? 'redo' : 'undo')
                return
              }
              if (key === 'y' && !event.shiftKey) {
                event.preventDefault()
                onUndoRedo?.('redo')
                return
              }
              if (key === 'f' && !event.shiftKey) {
                event.preventDefault()
                onOpenFindReplace?.()
                return
              }
            }
            if ((event.shiftKey && event.key === 'F10' || event.key === 'ContextMenu') && onSelectionMenu) { event.preventDefault(); event.stopPropagation(); onSelectionMenu() }
          },
          onKeyUp: syncSelection,
          onMouseUp: syncSelection,
          onBlur: syncSelection,
          onPaste: handlePaste,
        }))
    }

    function Notice({ notice, onDismiss }) {
      if (!notice) return null
      const cls = notice.kind === 'error' ? 'nw-alert-error' : notice.kind === 'success' ? 'nw-alert-success' : notice.kind === 'warn' ? 'nw-alert-warn' : 'nw-alert-info'
      const icon = notice.kind === 'error' || notice.kind === 'warn' ? 'warning' : notice.kind === 'success' ? 'checkCircle' : 'info'
      return h('div', { className: `nw-alert ${cls}`, role: notice.kind === 'error' ? 'alert' : 'status', 'aria-live': notice.kind === 'error' ? 'assertive' : 'polite' },
        h('div', { className: 'nw-row-between' },
          h('span', { className: 'nw-alert-message', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, h(DockIcon, { name: icon, size: 16 }), h('span', null, notice.text)),
          onDismiss ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭提示', onClick: onDismiss }, '×') : null))
    }
