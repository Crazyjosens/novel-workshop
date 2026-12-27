window.__ModuleLoader__.load({
  id: 'novel-workshop',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useMemo, useRef, useState } = React

    const PACKAGE = 'novel-workshop'
    const CHANNEL = '/novel-workshop'
    const NS = 'novelWorkshop'
    const ROUTE_KEYS = ['analysis', 'plan', 'write', 'review', 'memory', 'fallback']
    const STAGE_LABELS = {
      analysis: '原书分析', plan: '构思与规划', write: '写作', review: '审稿/改稿', memory: '前情整理', fallback: '备用模型',
    }

    const ZH = {
      'tab.title': '小说工作室',
      'tab.apprentice': '学徒',
      'guide.description': '创建、导入、阅读、编辑与生成中文小说草稿；原文、旧稿与每次调用的模型和用量都保留。',
      'search.button': '查找',
      'search.title': '查找功能、作品和章节',
      'search.placeholder': '输入要找的功能或内容，如：伏笔、导入、改对白、旧稿…',
    }
    const EN = {
      'tab.title': 'Novel Workshop',
      'tab.apprentice': 'Apprentice',
      'guide.description': 'Create, import, read, edit and generate Chinese novel drafts while keeping sources, old drafts and per-call model usage.',
      'search.button': 'Search',
      'search.title': 'Find features, works and chapters',
      'search.placeholder': 'Find features, works or chapters — e.g. foreshadowing, import, dialogue…',
    }

    const CSS = `
      .nw-root { position: relative; height: 100%; min-height: 0; display: flex; flex-direction: column; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: 13px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; }
      .nw-root *, .nw-root *::before, .nw-root *::after { box-sizing: border-box; }
      .nw-header { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; padding: 9px 10px; background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-layer-1)); border-bottom: 1px solid var(--dsw-alias-border-l1); position: sticky; top: 0; z-index: 3; }
      .nw-brand { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto; font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .nw-brand-icon { flex: 0 0 auto; display: inline-flex; }
      .nw-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 10px; }
      .nw-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); padding: 11px; display: flex; flex-direction: column; gap: 9px; }
      .nw-card-flat { background: transparent; }
      .nw-card-title { margin: 0; font-size: 14px; font-weight: 600; }
      .nw-section-title { margin: 0; font-size: 12px; font-weight: 600; letter-spacing: .02em; }
      .nw-muted { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .nw-small { font-size: 11px; }
      .nw-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .nw-row-between { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .nw-spacer { flex: 1 1 auto; }
      .nw-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .nw-label { font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .nw-input, .nw-select, .nw-textarea { width: 100%; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 6px 8px; font: inherit; font-size: 12px; line-height: 1.55; outline: none; }
      .nw-input:focus, .nw-select:focus, .nw-textarea:focus { border-color: var(--dsw-alias-brand-primary); }
      .nw-textarea { resize: vertical; }
      .nw-editor { min-height: 280px; resize: vertical; white-space: pre-wrap; line-height: 1.75; font-size: 13px; }
      .nw-codearea { min-height: 260px; resize: vertical; white-space: pre; font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace; font-size: 12px; line-height: 1.6; }
      .nw-btn { appearance: none; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); padding: 5px 9px; font: inherit; font-size: 12px; line-height: 1.35; cursor: pointer; white-space: nowrap; }
      .nw-btn:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); }
      .nw-btn:disabled { opacity: .45; cursor: not-allowed; }
      .nw-btn-primary { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-weight: 600; }
      .nw-btn-danger { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
      .nw-btn-ghost { background: transparent; }
      .nw-btn-small { padding: 3px 7px; font-size: 11px; }
      .nw-alert { border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 8px 9px; background: var(--dsw-alias-bg-layer-1); font-size: 12px; line-height: 1.55; }
      .nw-alert-error { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
      .nw-alert-warn { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-primary); }
      .nw-alert-success { border-color: var(--dsw-alias-state-success-primary); color: var(--dsw-alias-state-success-primary); }
      .nw-alert-info { border-color: var(--dsw-alias-border-l2); }
      .nw-list { display: flex; flex-direction: column; gap: 8px; }
      .nw-item { border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); padding: 10px; display: flex; flex-direction: column; gap: 6px; }
      .nw-item-clickable { cursor: pointer; }
      .nw-item-clickable:hover { border-color: var(--dsw-alias-brand-primary); }
      .nw-item-title { font-weight: 600; font-size: 13px; word-break: break-word; }
      .nw-tag { display: inline-flex; align-items: center; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; padding: 0 6px; font-size: 10px; line-height: 1.65; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .nw-tag-accent { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
      .nw-tag-error { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .nw-chip { appearance: none; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); padding: 2px 8px; font: inherit; font-size: 11px; cursor: pointer; }
      .nw-chip[aria-pressed="true"] { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
      .nw-progress { height: 7px; border-radius: 999px; overflow: hidden; background: var(--dsw-alias-bg-layer-2); }
      .nw-progress-fill { height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); transition: width .25s ease; }
      .nw-progress-fill.indeterminate { width: 36% !important; animation: nw-indeterminate 1.15s ease-in-out infinite; }
      @keyframes nw-indeterminate { 0% { margin-left: -38%; } 55% { margin-left: 54%; } 100% { margin-left: 104%; } }
      .nw-kv { display: grid; grid-template-columns: minmax(82px, auto) 1fr; gap: 4px 8px; margin: 0; font-size: 12px; }
      .nw-kv dt { color: var(--dsw-alias-label-secondary); }
      .nw-kv dd { margin: 0; word-break: break-word; }
      .nw-attempts { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
      .nw-attempts li { border-left: 2px solid var(--dsw-alias-border-l2); padding-left: 7px; font-size: 11px; color: var(--dsw-alias-label-secondary); word-break: break-word; }
      .nw-attempts li.done { border-color: var(--dsw-alias-state-success-primary); }
      .nw-attempts li.failed { border-color: var(--dsw-alias-state-error-primary); }
      .nw-dialog { border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); padding: 12px; display: flex; flex-direction: column; gap: 10px; }
      .nw-empty { text-align: center; padding: 22px 10px; display: flex; flex-direction: column; align-items: center; gap: 8px; }
      .nw-empty-icon { color: var(--dsw-alias-label-secondary); }
      .nw-divider { border: 0; border-top: 1px solid var(--dsw-alias-border-l1); margin: 2px 0; width: 100%; }
      .nw-nowrap { white-space: nowrap; }
      .nw-route-grid { display: grid; grid-template-columns: 82px minmax(0, 1fr); gap: 7px 8px; align-items: center; }
      .nw-route-label { font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .nw-usage-num { font-variant-numeric: tabular-nums; }
      .nw-checkrow { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; }
      .nw-pre { margin: 0; white-space: pre-wrap; word-break: break-word; font: inherit; font-size: 12px; line-height: 1.7; }
      .nw-prebox { max-height: 280px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px; background: var(--dsw-alias-bg-base); }
      .nw-note { border-left: 2px solid var(--dsw-alias-border-l2); padding-left: 8px; }
      .nw-root-main { background: var(--dsw-alias-bg-base); }
      .nw-main-header { flex: 0 0 auto; min-height: 52px; display: flex; align-items: center; gap: 10px; padding: 8px 18px; background: var(--dsw-alias-bg-base); border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .nw-main-brand { appearance: none; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); display: inline-flex; align-items: center; gap: 8px; padding: 5px 7px; margin-left: -7px; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; white-space: nowrap; }
      .nw-main-brand:hover { background: var(--dsw-alias-bg-layer-1); }
      .nw-main-crumb { min-width: 0; display: flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-secondary); font-size: 13px; }
      .nw-main-crumb span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-main-actions { flex-wrap: nowrap; }
      .nw-more { position: relative; }
      .nw-more > summary { list-style: none; }
      .nw-more > summary::-webkit-details-marker { display: none; }
      .nw-more-menu { position: absolute; right: 0; top: calc(100% + 5px); z-index: 20; min-width: 168px; padding: 6px; display: flex; flex-direction: column; gap: 2px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
      .nw-more-item { appearance: none; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); padding: 7px 9px; text-align: left; font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
      .nw-more-item:hover { background: var(--dsw-alias-bg-layer-2); }
      .nw-home { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
      .nw-home-inner { width: 100%; max-width: 1120px; margin: 0 auto; padding: 28px 28px 40px; display: flex; flex-direction: column; gap: 22px; }
      .nw-home-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
      .nw-home-title { margin: 0; font-size: 22px; line-height: 1.3; font-weight: 650; letter-spacing: -.01em; }
      .nw-home-sub { margin-top: 5px; color: var(--dsw-alias-label-secondary); font-size: 13px; }
      .nw-home-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .nw-continue { display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; padding: 18px 20px; border: 1px solid var(--dsw-alias-border-l2); border-left: 3px solid var(--dsw-alias-brand-primary); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
      .nw-continue-info { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
      .nw-continue-kicker { color: var(--dsw-alias-brand-primary); font-size: 11px; font-weight: 600; letter-spacing: .04em; }
      .nw-continue-title { font-size: 17px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
      .nw-continue-meta { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .nw-shelf-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
      .nw-shelf { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
      .nw-shelf-card { appearance: none; text-align: left; font: inherit; color: var(--dsw-alias-label-primary); display: flex; flex-direction: column; gap: 10px; min-height: 136px; padding: 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; background: var(--dsw-alias-bg-layer-1); cursor: pointer; }
      .nw-shelf-card:hover, .nw-shelf-card:focus-visible { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); outline: none; }
      .nw-shelf-card-static { cursor: default; }
      .nw-shelf-card-static:hover { border-color: var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
      .nw-shelf-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
      .nw-shelf-mark { flex: 0 0 auto; width: 30px; height: 38px; display: grid; place-items: center; border-radius: 4px 7px 7px 4px; border-left: 3px solid var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 13px; font-weight: 600; }
      .nw-shelf-title { font-size: 14px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
      .nw-shelf-meta { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .nw-shelf-foot { margin-top: auto; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .nw-empty-home { border: 1px dashed var(--dsw-alias-border-l2); border-radius: 12px; padding: 34px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; background: var(--dsw-alias-bg-layer-1); }
      .nw-work-categories { flex: 0 0 auto; display: flex; align-items: center; gap: 2px; padding: 0 16px; overflow-x: auto; background: var(--dsw-alias-bg-base); border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .nw-category { appearance: none; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); padding: 9px 11px 8px; font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
      .nw-category:hover { color: var(--dsw-alias-label-primary); }
      .nw-category[aria-selected="true"] { color: var(--dsw-alias-brand-primary); border-bottom-color: var(--dsw-alias-brand-primary); font-weight: 600; }
      .nw-workbench { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: 220px minmax(0, 1fr) 276px; }
      .nw-workbench.is-info-collapsed { grid-template-columns: 220px minmax(0, 1fr); }
      .nw-chapter-rail, .nw-info-rail { min-height: 0; overflow-y: auto; background: var(--dsw-alias-bg-layer-1); }
      .nw-chapter-rail { display: flex; flex-direction: column; border-right: 1px solid var(--dsw-alias-border-l1); }
      .nw-rail-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 13px 12px 9px; }
      .nw-rail-title { font-size: 12px; font-weight: 600; }
      .nw-chapter-list { flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; padding: 0 7px 10px; }
      .nw-chapter-item { appearance: none; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); display: flex; flex-direction: column; gap: 2px; padding: 8px 9px; text-align: left; font: inherit; cursor: pointer; }
      .nw-chapter-item:hover { background: var(--dsw-alias-bg-layer-2); }
      .nw-chapter-item.is-active { background: var(--dsw-alias-bg-base); border-color: var(--dsw-alias-border-l2); }
      .nw-chapter-item-title { font-size: 12px; font-weight: 600; line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-chapter-item-meta { color: var(--dsw-alias-label-secondary); font-size: 10px; }
      .nw-rail-foot { display: flex; flex-direction: column; gap: 6px; padding: 9px 10px; border-top: 1px solid var(--dsw-alias-border-l1); }
      .nw-main-pane { min-width: 0; min-height: 0; overflow-y: auto; background: var(--dsw-alias-bg-base); }
      .nw-main-pane-inner { width: 100%; max-width: 900px; margin: 0 auto; padding: 14px 16px 28px; display: flex; flex-direction: column; gap: 10px; }
      .nw-main-pane-inner > .nw-body { padding: 0; overflow: visible; }
      .nw-info-rail { border-left: 1px solid var(--dsw-alias-border-l1); padding-bottom: 18px; }
      .nw-info-head { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 11px 12px 9px; background: var(--dsw-alias-bg-layer-1); border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .nw-info-body { display: flex; flex-direction: column; gap: 9px; padding: 10px 10px 0; }
      .nw-info-card { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); }
      .nw-info-text { font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; white-space: pre-wrap; }
      .nw-info-quote { border-left: 2px solid var(--dsw-alias-border-l2); padding-left: 8px; }
      .nw-main-modal { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 18px; }
      .nw-main-modal-inner { width: 100%; max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; gap: 10px; }
      .nw-import-form { max-width: 760px; }
      .nw-dropzone { border: 1.5px dashed var(--dsw-alias-border-l2); border-radius: 11px; background: var(--dsw-alias-bg-base); padding: 18px 14px; display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; cursor: pointer; outline: none; transition: border-color .15s ease, background-color .15s ease; }
      .nw-dropzone:hover, .nw-dropzone:focus-visible, .nw-dropzone.is-dragging { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
      .nw-dropzone-icon { color: var(--dsw-alias-label-secondary); display: inline-flex; margin-bottom: 2px; }
      .nw-dropzone-title { font-size: 13px; font-weight: 600; }
      .nw-import-card { display: flex; flex-direction: column; gap: 8px; padding: 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
      .nw-import-file { min-width: 0; font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-import-meta { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
      .nw-import-fields { align-items: flex-start; }
      .nw-import-toc { display: flex; flex-direction: column; gap: 5px; padding: 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); }
      .nw-import-toc-list { max-height: 150px; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; }
      .nw-import-toc-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 3px 2px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .nw-import-toc-row:last-child { border-bottom: 0; }
      .nw-import-toc-title { min-width: 0; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-import-correction { display: flex; flex-direction: column; gap: 6px; }
      .nw-import-advanced { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 8px; }
      .nw-import-advanced > summary { color: var(--dsw-alias-label-secondary); padding: 2px 0; }
      .nw-import-result-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); }
      .nw-import-result-fail { align-items: flex-start; }
      .nw-drop-overlay { position: absolute; inset: 0; z-index: 40; display: grid; place-items: center; padding: 24px; background: var(--dsw-alias-bg-base); pointer-events: none; }
      .nw-drop-overlay-card { width: min(420px, 100%); padding: 28px; display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; border: 1.5px dashed var(--dsw-alias-brand-primary); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
      /* ---- V0.6-04 writing shell ---- */
      .nw-workbench { position: relative; }
      .nw-resize-handle { position: relative; cursor: col-resize; background: transparent; touch-action: none; z-index: 5; min-width: 0; }
      .nw-resize-handle::after { content: ''; position: absolute; top: 0; bottom: 0; left: 2px; width: 1px; background: var(--dsw-alias-border-l1); transition: background-color .12s ease, left .12s ease, width .12s ease; }
      .nw-resize-handle:hover::after { left: 1px; width: 3px; background: var(--dsw-alias-brand-primary); }
      .nw-chapter-rail.is-collapsed { visibility: hidden; pointer-events: none; overflow: hidden; border-right: 0; }
      .nw-main-pane.is-writer { display: flex; flex-direction: column; overflow: hidden; }
      .nw-main-pane-inner.is-writer { flex: 1 1 auto; min-height: 0; max-width: none; padding: 0; gap: 0; display: flex; flex-direction: column; }
      .nw-writer-holder.is-hidden-tab { display: none !important; }
      .nw-writer-shell { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; background: var(--dsw-alias-bg-base); }
      .nw-writer-top { flex: 0 0 auto; z-index: 4; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 7px 12px; background: var(--dsw-alias-bg-base); border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .nw-writer-bottom { flex: 0 0 auto; z-index: 4; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 7px 12px; background: var(--dsw-alias-bg-layer-1); border-top: 1px solid var(--dsw-alias-border-l1); }
      .nw-writer-top .nw-btn, .nw-writer-bottom .nw-btn { padding: 4px 8px; }
      .nw-writer-title { min-width: 90px; flex: 1 1 140px; font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .nw-writer-grow { flex: 1 1 auto; }
      .nw-writer-count { font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
      .nw-writer-status { font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .nw-writer-status.is-dirty { color: var(--dsw-alias-state-warn-primary); font-weight: 600; }
      .nw-writer-running { display: inline-flex; align-items: center; gap: 5px; }
      .nw-writer-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-brand-primary); animation: nw-pulse 1s ease-in-out infinite; }
      @keyframes nw-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .25; } }
      .nw-chapter-search { position: relative; flex: 0 1 180px; min-width: 120px; }
      .nw-chapter-search .nw-input { height: 28px; padding: 3px 8px; }
      .nw-chapter-search-pop { position: absolute; left: 0; right: 0; top: calc(100% + 4px); z-index: 30; max-height: 260px; overflow-y: auto; padding: 4px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 8px 22px rgba(0, 0, 0, .12); display: flex; flex-direction: column; gap: 2px; }
      .nw-chapter-search-item { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 6px 8px; text-align: left; font: inherit; font-size: 12px; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .nw-chapter-search-item:hover { background: var(--dsw-alias-bg-layer-2); }
      .nw-chapter-search-item span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-chapter-search-item em { font-style: normal; font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .nw-version-select { width: auto; max-width: 150px; height: 28px; padding: 2px 6px; font-size: 11px; }
      .nw-writer-alert { margin: 8px 12px 0; }
      .nw-writer-notice { margin: 8px 12px 0; }
      .nw-conflict { margin: 8px 12px 0; padding: 8px 10px; border: 1px solid var(--dsw-alias-state-warn-primary); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); display: flex; flex-direction: column; gap: 6px; font-size: 12px; line-height: 1.55; }
      .nw-editor-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; background: var(--dsw-alias-bg-base); }
      .nw-editor-paper { width: min(var(--nw-reader-width, 760px), calc(100% - 24px)); min-height: 100%; margin: 0 auto; padding: 26px 34px 96px; background-color: var(--nw-paper-bg, var(--dsw-alias-bg-base)); color: var(--nw-paper-fg, var(--dsw-alias-label-primary)); font-family: var(--nw-reader-font, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif); }
      .nw-editor-paper[data-theme="day"] { --nw-paper-bg: var(--dsw-alias-bg-base); --nw-paper-fg: var(--dsw-alias-label-primary); }
      .nw-editor-paper[data-theme="night"] { --nw-paper-bg: #181a1e; --nw-paper-fg: #d9d6cf; }
      .nw-editor-paper[data-theme="eye"] { --nw-paper-bg: #ebf1e6; --nw-paper-fg: #2d3829; }
      .nw-editor-paper[data-bg="paper"] { background-image: radial-gradient(circle at 18% 22%, rgba(255, 255, 255, .42), transparent 46%), repeating-linear-gradient(0deg, rgba(96, 78, 48, .03) 0 1px, transparent 1px 4px); }
      .nw-editor-paper[data-bg="grid"] { background-image: linear-gradient(rgba(120, 120, 120, .07) 1px, transparent 1px), linear-gradient(90deg, rgba(120, 120, 120, .07) 1px, transparent 1px); background-size: 24px 24px; }
      .nw-paper-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding-bottom: 10px; margin-bottom: 16px; border-bottom: 1px solid rgba(128, 128, 128, .22); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; }
      .nw-paper-title { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-paper-meta { font-size: 11px; opacity: .65; white-space: nowrap; }
      .nw-writer-edit-wrap { position: relative; }
      .nw-writer-placeholder { position: absolute; inset: 0; color: var(--nw-paper-fg); opacity: .38; pointer-events: none; font-size: var(--nw-reader-size); line-height: var(--nw-reader-line); text-indent: var(--nw-reader-indent); }
      .nw-writer-editor { outline: none; min-height: 50vh; white-space: pre-wrap; overflow-wrap: break-word; font-family: var(--nw-reader-font); font-size: var(--nw-reader-size); line-height: var(--nw-reader-line); caret-color: var(--dsw-alias-brand-primary); }
      .nw-writer-editor p { margin: 0 0 var(--nw-reader-gap); text-indent: var(--nw-reader-indent); min-height: calc(var(--nw-reader-line) * 1em); white-space: pre-wrap; overflow-wrap: break-word; }
      .nw-writer-editor p:last-child { margin-bottom: 0; }
      .nw-writer-editor[contenteditable="false"] { opacity: .7; }
      .nw-writer-backdrop { position: absolute; inset: 0; z-index: 12; background: transparent; }
      .nw-writer-sheet { position: absolute; z-index: 13; display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 12px 32px rgba(0, 0, 0, .16); max-height: calc(100% - 108px); overflow-y: auto; }
      .nw-writer-sheet.is-ai { left: 50%; bottom: 54px; transform: translateX(-50%); width: min(540px, calc(100% - 24px)); }
      .nw-writer-sheet.is-side { right: 12px; top: 60px; width: min(340px, calc(100% - 24px)); max-height: calc(100% - 128px); }
      .nw-sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .nw-sheet-title { font-size: 13px; font-weight: 600; }
      .nw-ai-modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
      .nw-ai-mode { appearance: none; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 8px; text-align: left; font: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 3px; }
      .nw-ai-mode strong { font-size: 12px; font-weight: 600; }
      .nw-ai-mode span { font-size: 10px; color: var(--dsw-alias-label-secondary); line-height: 1.45; }
      .nw-ai-mode:hover { border-color: var(--dsw-alias-brand-primary); }
      .nw-ai-mode[aria-pressed="true"] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary); }
      .nw-ai-fields { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
      .nw-range-row { display: grid; grid-template-columns: 76px minmax(0, 1fr) 48px; align-items: center; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .nw-range-row input { width: 100%; }
      .nw-range-val { text-align: right; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary); }
      .nw-reader-section { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; border: 0; }
      .nw-reader-section legend { padding: 0; margin-bottom: 2px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
      .nw-progress-stats { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .nw-progress-stats strong { color: var(--dsw-alias-label-primary); font-weight: 600; }
      .nw-kbd { display: inline-flex; align-items: center; padding: 0 4px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 4px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font: 10px/1.6 ui-monospace, SFMono-Regular, Consolas, monospace; white-space: nowrap; }
      .nw-search-backdrop { position: absolute; inset: 0; z-index: 60; display: flex; align-items: flex-start; justify-content: center; padding: 10vh 16px 16px; background: rgba(0, 0, 0, .28); }
      .nw-search-dialog { width: min(640px, 100%); max-height: 76vh; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 18px 48px rgba(0, 0, 0, .22); }
      .nw-search-head { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .nw-search-input { flex: 1 1 auto; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 14px; line-height: 1.6; }
      .nw-search-input::placeholder { color: var(--dsw-alias-label-secondary); }
      .nw-search-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
      .nw-search-group { padding: 7px 8px 3px; font-size: 10px; font-weight: 600; letter-spacing: .04em; color: var(--dsw-alias-label-secondary); }
      .nw-search-item { appearance: none; width: 100%; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); display: flex; align-items: flex-start; gap: 9px; padding: 8px 9px; text-align: left; font: inherit; cursor: pointer; }
      .nw-search-item:hover, .nw-search-item[aria-selected="true"] { background: var(--dsw-alias-bg-layer-2); }
      .nw-search-item-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; }
      .nw-search-item-title { font-size: 13px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
      .nw-search-item-desc { font-size: 11px; color: var(--dsw-alias-label-secondary); line-height: 1.5; overflow-wrap: anywhere; }
      .nw-search-item-tag { flex: 0 0 auto; margin-top: 1px; }
      .nw-search-empty { padding: 22px 12px; display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; }
      .nw-search-foot { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 7px 12px; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .nw-search-settings { flex: 0 0 auto; max-height: 42vh; overflow-y: auto; padding: 10px 12px 12px; border-top: 1px solid var(--dsw-alias-border-l2); display: flex; flex-direction: column; gap: 8px; background: var(--dsw-alias-bg-base); }
      .nw-hide-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 5px 10px; }
      .nw-details { font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .nw-details > summary { cursor: pointer; }
      .nw-details-body { margin-top: 5px; line-height: 1.6; word-break: break-word; }
      .nw-root-main.is-focus .nw-main-header, .nw-root-main.is-focus .nw-work-categories, .nw-root-main.is-focus .nw-chapter-rail, .nw-root-main.is-focus .nw-info-rail, .nw-root-main.is-focus .nw-resize-handle, .nw-root-main.is-focus .nw-compat { display: none !important; }
      .nw-root-main.is-focus .nw-workbench { grid-template-columns: minmax(0, 1fr) !important; }
      .nw-root-main.is-focus .nw-main-pane { grid-column: 1 !important; }
      .nw-root-main.is-focus .nw-editor-paper { padding-top: 22px; padding-bottom: 72px; }
      /* ---- V0.6-06 unified task center ---- */
      .nw-task-page { flex: 1 1 auto; min-height: 0; overflow-y: auto; background: var(--dsw-alias-bg-base); }
      .nw-task-inner { width: 100%; max-width: 1180px; margin: 0 auto; padding: 24px 24px 40px; display: flex; flex-direction: column; gap: 14px; }
      .nw-task-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
      .nw-task-toolbar { display: flex; align-items: flex-end; justify-content: space-between; gap: 10px 18px; flex-wrap: wrap; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; background: var(--dsw-alias-bg-layer-1); }
      .nw-task-toolbar .nw-field { min-width: 180px; }
      .nw-task-grid { display: grid; grid-template-columns: minmax(280px, 370px) minmax(0, 1fr); gap: 14px; align-items: start; }
      .nw-task-list { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
      .nw-task-card { appearance: none; width: 100%; text-align: left; font: inherit; color: var(--dsw-alias-label-primary); display: flex; flex-direction: column; gap: 6px; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); cursor: pointer; }
      .nw-task-card:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
      .nw-task-card[aria-pressed="true"] { border-color: var(--dsw-alias-brand-primary); box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary); }
      .nw-task-card-title { font-size: 13px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
      .nw-task-card-error { color: var(--dsw-alias-state-error-primary); font-size: 11px; line-height: 1.5; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .nw-task-detail { position: sticky; top: 12px; min-width: 0; display: flex; flex-direction: column; gap: 11px; padding: 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
      .nw-task-detail-title { margin: 2px 0 0; font-size: 16px; line-height: 1.45; font-weight: 600; overflow-wrap: anywhere; }
      .nw-task-stage { display: flex; flex-direction: column; gap: 5px; }
      .nw-task-preview { max-height: 44vh; overflow: auto; padding: 11px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; line-height: 1.75; }
      /* ---- V0.6-07 selection menu, lookup panel and DSH handoff ---- */
      .nw-selection-menu { position: absolute; z-index: 18; width: min(260px, calc(100% - 16px)); display: flex; flex-direction: column; gap: 2px; padding: 5px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 10px 28px rgba(0, 0, 0, .16); }
      .nw-selection-menu-cap { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 2px 4px 3px 8px; color: var(--dsw-alias-label-secondary); font-size: 10px; }
      .nw-selection-menu-cap span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-selection-menu-item { appearance: none; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-primary); padding: 7px 8px; text-align: left; font: inherit; font-size: 12px; line-height: 1.4; cursor: pointer; }
      .nw-selection-menu-item:hover, .nw-selection-menu-item:focus-visible { background: var(--dsw-alias-bg-layer-2); outline: none; }
      .nw-lookup-panel { position: absolute; z-index: 14; right: 12px; top: 56px; bottom: 56px; width: min(420px, calc(100% - 24px)); display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 12px 32px rgba(0, 0, 0, .16); overflow-y: auto; }
      .nw-lookup-section { display: flex; flex-direction: column; gap: 6px; }
      .nw-lookup-item { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); padding: 8px; display: flex; flex-direction: column; gap: 4px; font-size: 12px; line-height: 1.6; }
      .nw-lookup-item.is-flat { background: transparent; padding: 6px 0 0; border: 0; border-top: 1px dashed var(--dsw-alias-border-l1); border-radius: 0; }
      .nw-lookup-quote { border-left: 2px solid var(--dsw-alias-border-l2); padding-left: 7px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
      .nw-lookup-source { appearance: none; width: 100%; text-align: left; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 8px; font: inherit; font-size: 11px; line-height: 1.55; cursor: pointer; display: flex; flex-direction: column; gap: 3px; }
      .nw-lookup-source:hover, .nw-lookup-source:focus-visible { border-color: var(--dsw-alias-brand-primary); outline: none; }
      .nw-lookup-kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 8px; margin: 0; font-size: 11px; }
      .nw-lookup-kv dt { color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .nw-lookup-kv dd { margin: 0; overflow-wrap: anywhere; }
      @media (max-width: 760px) {
        .nw-task-inner { padding: 18px 14px 30px; }
        .nw-task-grid { grid-template-columns: minmax(0, 1fr); }
        .nw-task-detail { position: static; }
      }
    `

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

    function fmtTime(value) {
      if (!value) return ''
      try {
        return new Date(value).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      } catch { return String(value) }
    }

    function kindText(kind) { return kind === 'imported' ? '导入' : '原创' }
    function versionKindText(version) {
      if (version.complete === false || version.kind === 'generated-partial') return '残稿'
      if (version.kind === 'manual') return '手动稿'
      if (version.kind === 'legacy-import') return '旧稿导入'
      if (version.kind === 'restored') return '回退稿'
      if (version.kind === 'snapshot-restore') return '快照恢复'
      if (version.kind === 'reviewed') return '审稿修订'
      return 'AI 草稿'
    }
    function versionLabel(version) {
      return `${version.id} · ${versionKindText(version)} · ${version.chars || 0} 字`
    }
    const READER_DEFAULTS = { font: 'system', fontSize: 16, lineHeight: 1.9, paraGap: 0.55, indent: 2, width: 760, theme: 'day', background: 'plain' }
    const READER_FONTS = {
      system: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif',
      hei: '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
      serif: '"Songti SC", SimSun, "Noto Serif CJK SC", Georgia, serif',
      kai: '"Kaiti SC", KaiTi, STKaiti, "楷体", "KaiTi_GB2312", serif',
    }
    const READER_THEMES = [['day', '日间'], ['night', '夜间'], ['eye', '护眼']]
    const READER_BACKGROUNDS = [['plain', '纯色'], ['paper', '纸张'], ['grid', '淡格']]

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
      { id: 'tasks', title: '任务', desc: '统一查看写作、连写、拆书与审稿的真实状态、失败原因和已保存稿', aliases: ['任务中心', '进度', '失败', '残稿', '连写', '拆书', '审稿', '重试', '暂停'], action: { type: 'view', view: 'tasks' }, group: '常用' },
      { id: 'new', title: '新建作品', desc: '从一句灵感或简单要求开始原创', aliases: ['新建', '原创', '开新书', '灵感'], action: { type: 'modal', modal: 'new' }, group: '常用' },
      { id: 'import', title: '导入小说', desc: '选择或拖入 TXT / Markdown，预览后确认导入', aliases: ['导入', 'TXT', 'MD', '已有小说', '文件'], action: { type: 'import', purpose: 'both' }, group: '常用' },
      { id: 'write', title: '写正文', desc: '打开正文编辑、章节目标、保存与 AI 写作', aliases: ['写作', '正文', '码字', '续写', '保存', 'AI 写作', '候选版本', '草稿'], action: { type: 'work-tab', tab: 'write' }, tab: 'write', scope: 'work', group: '写作' },
      { id: 'ai-write', title: 'AI 写作', desc: '短段、整章、连写或重写，可填写本次要求', aliases: ['生成', '续写', '连写', '重写', '整章', '短段', 'AI 写作'], action: { type: 'work-tab', tab: 'write', sheet: 'ai' }, tab: 'write', scope: 'work', group: '写作' },
      { id: 'reader', title: '阅读设置', desc: '字体、字号、行距、配色、背景与正文宽度', aliases: ['阅读', '外观', '字体', '字号', '夜间', '护眼'], action: { type: 'work-tab', tab: 'write', sheet: 'settings' }, tab: 'write', scope: 'work', group: '写作' },
      { id: 'progress', title: '写作进度', desc: '查看当前生成、连写进度与可继续的操作', aliases: ['进度', '任务', '连写', '生成', '残稿'], action: { type: 'work-tab', tab: 'write', sheet: 'progress' }, tab: 'write', scope: 'work', group: '写作' },
      { id: 'focus', title: '专注模式', desc: '收起侧栏，只留正文和必要操作', aliases: ['专注', '全屏', '沉浸', '收起'], action: { type: 'toggle-focus' }, scope: 'work', group: '写作' },
      { id: 'add-chapter', title: '新增章节', desc: '在当前作品末尾加一章', aliases: ['新增', '添加章节', '新章', '＋'], action: { type: 'work-modal', modal: 'addChapter' }, scope: 'work', group: '写作' },
      { id: 'goal', title: '章节目标', desc: '写下当前章要完成的事，保存前由你确认', aliases: ['目标', '本章目标', '章纲'], action: { type: 'work-modal', modal: 'goal' }, scope: 'work', group: '写作' },
      { id: 'plan', title: '故事规划', desc: '定位、主题、人物、世界、总纲、卷纲和章纲', aliases: ['构思', '蓝图', '故事蓝图', '创作蓝图', '大纲', '章纲', '卷纲'], action: { type: 'work-tab', tab: 'plan' }, tab: 'plan', scope: 'work', group: '构思想法' },
      { id: 'characters', title: '人物', desc: '人物设定、动机、关系和口吻', aliases: ['角色', '人物卡', '关系', '性格'], action: { type: 'work-tab', tab: 'characters' }, tab: 'characters', scope: 'work', group: '构思想法' },
      { id: 'world', title: '世界观', desc: '时代背景、规则、势力与历史', aliases: ['设定', '世界', '规则', '背景'], action: { type: 'work-tab', tab: 'world' }, tab: 'world', scope: 'work', group: '构思想法' },
      { id: 'plot', title: '剧情与章纲', desc: '安排剧情走向、章纲、伏笔与揭晓', aliases: ['剧情', '伏笔', '章纲', '大纲', '情节', '悬念'], action: { type: 'work-tab', tab: 'plot' }, tab: 'plot', scope: 'work', group: '构思想法' },
      { id: 'review', title: '审稿与改稿', desc: '检查文字、审稿、改对白或有限轮修订', aliases: ['审稿', '改稿', '改对白', '对白', '润色', '打磨', '检查', 'AI 腔'], action: { type: 'work-tab', tab: 'review' }, tab: 'review', scope: 'work', group: '检查与回看' },
      { id: 'analysis', title: '原书分析', desc: '逐章分析原书，整理作品学习笔记', aliases: ['原书', '拆书', '拆解', '分析', '精读', '细读', '学习笔记', '文风指纹'], action: { type: 'work-tab', tab: 'analysis' }, tab: 'analysis', scope: 'work', group: '检查与回看' },
      { id: 'history', title: '历史与旧稿', desc: '查看每次保存的稿子、对比差异或回退', aliases: ['历史', '版本', '旧稿', '回退', '快照', '备份', '导出'], action: { type: 'work-tab', tab: 'history' }, tab: 'history', scope: 'work', group: '检查与回看' },
      { id: 'memory', title: '前情与伏笔', desc: '查看章节前情、人物状态、伏笔与未解决事件', aliases: ['记忆', '跨章记忆', '工作记忆', '上下文预览', '检索命中', '批次验收', '确认这批章节', '伏笔', '前情', '人物状态', '事实'], action: { type: 'work-tab', tab: 'memory' }, tab: 'memory', scope: 'work', group: '检查与回看' },
      { id: 'knowledge', title: '学到的写法', desc: '管理可复用的写法，启用后会按需参考', aliases: ['学徒知识', '学徒技法', '技法', '写法', '经验', '知识库'], action: { type: 'work-tab', tab: 'knowledge' }, tab: 'knowledge', scope: 'work', group: '学徒' },
      { id: 'feedback', title: '反馈与学习', desc: '记录作者意见，从取舍里记住写法', aliases: ['反馈', '提炼技法', '学习', '采用', '退回', '评分'], action: { type: 'work-tab', tab: 'feedback' }, tab: 'feedback', scope: 'work', group: '学徒' },
      { id: 'work-meta', title: '作品资料', desc: '编辑书名、作者、简介、故事要求与补充设定', aliases: ['资料', '简介', '书名', '作者', '设定'], action: { type: 'work-modal', modal: 'workMeta' }, scope: 'work', group: '作品' },
      { id: 'manual-split', title: '手动分章', desc: '校正导入作品的分卷与章节标题，不改原文字句', aliases: ['分章', '分卷', '章节标题', '拆章', '校正'], action: { type: 'work-modal', modal: 'manualSplit' }, scope: 'work', group: '作品' },
      { id: 'models', title: '模型与用量设置', desc: '选择各功能使用的模型，查看实际调用与用量', aliases: ['阶段路由', '模型路由', '上下文预览', 'Token', 'API', '模型', '用量', 'provider'], action: { type: 'modal', modal: 'models' }, group: '设置' },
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
          desc: `${bundle.work.title || ''} · ${chapter.id}${chapter.goal ? ` · ${chapter.goal}` : ''}`,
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
        lineHeight: Math.round(num(source.lineHeight, 1.3, 2.6, READER_DEFAULTS.lineHeight) * 10) / 10,
        paraGap: Math.round(num(source.paraGap, 0, 2, READER_DEFAULTS.paraGap) * 20) / 20,
        indent: Math.round(num(source.indent, 0, 4, READER_DEFAULTS.indent) * 2) / 2,
        width: Math.round(num(source.width, 520, 1100, READER_DEFAULTS.width)),
        theme: READER_THEMES.some(item => item[0] === source.theme) ? source.theme : READER_DEFAULTS.theme,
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
      if (data.source === 'original') return '原文'
      return data.versionId ? `版本 ${data.versionId}` : '空白底稿'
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
      { id: 'discuss', label: '带到 DSH 讨论', hint: '把简短上下文放进原生对话输入框（不自动发送）' },
    ]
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
    function buildDshHandoffText({ workTitle, workId, chapterTitle, chapterId, versionLabel, dirty, selectionText, selection }) {
      const raw = String(selectionText ?? '').replace(/\r\n?/g, '\n')
      const clipped = raw.length > 1200 ? `${raw.slice(0, 1200)}\n……（选段较长，已截断，仅保留前 1200 字）` : raw
      const lines = [
        '【小说工作室 · 选段讨论】',
        `作品：《${String(workTitle || '未命名')}》（${workId || '未知作品'}）`,
        `章节：${chapterTitle || chapterId || '未选择'}（${chapterId || '无章节编号'}）`,
        `版本：${versionLabel || '空白底稿'}`,
        `来源：${dirty ? '未保存草稿（以下文字尚未保存，不代表正式稿）' : '已保存内容'}`,
      ]
      if (selection && !selection.collapsed) lines.push(`选区：第 ${Number(selection.startBlock) + 1} 段第 ${Number(selection.startOffset) + 1} 字 → 第 ${Number(selection.endBlock) + 1} 段第 ${Number(selection.endOffset)} 字`)
      if (raw.trim()) lines.push('', dirty ? '【选段原文（未保存草稿）】' : '【选段原文】', clipped)
      else lines.push('', '【范围】当前章（未选中文字）')
      lines.push('', '说明：请在原生对话里讨论以上内容；正式设定或正文的修改仍由我在小说工作室确认，不要直接当成已保存稿件。')
      return lines.join('\n')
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
    function EditableText({ value, disabled, onChange, onSelectionChange, apiRef, placeholder, ariaLabel }) {
      const ref = useRef(null)
      const lastValueRef = useRef(null)
      useEffect(() => {
        const root = ref.current
        if (!root) return
        if (lastValueRef.current !== value) {
          buildEditableDom(root, value)
          lastValueRef.current = value
        }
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
          ref,
          className: 'nw-writer-editor',
          contentEditable: !disabled,
          suppressContentEditableWarning: true,
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': ariaLabel || '章节正文编辑器',
          spellCheck: false,
          onInput: handleInput,
          onSelect: syncSelection,
          onKeyUp: syncSelection,
          onMouseUp: syncSelection,
          onBlur: syncSelection,
          onPaste: handlePaste,
        }))
    }

    function Notice({ notice, onDismiss }) {
      if (!notice) return null
      const cls = notice.kind === 'error' ? 'nw-alert-error' : notice.kind === 'success' ? 'nw-alert-success' : notice.kind === 'warn' ? 'nw-alert-warn' : 'nw-alert-info'
      return h('div', { className: `nw-alert ${cls}`, role: notice.kind === 'error' ? 'alert' : 'status', 'aria-live': notice.kind === 'error' ? 'assertive' : 'polite' },
        h('div', { className: 'nw-row-between' },
          h('span', { style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, notice.text),
          onDismiss ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭提示', onClick: onDismiss }, '×') : null))
    }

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
        h('div', { className: 'nw-muted' }, '先写下简单的故事要求即可；原始设定、章节目标与每次保存的稿子都会保存在独立数据目录。'),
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

    function ImportWorkForm({ call, defaultPurpose = 'both', initialFiles = null, onChanged, onOpen, onCancel }) {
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
          if (!/\.(txt|md|markdown)$/i.test(fileName)) {
            next.push({ ...base, status: 'error', error: '目前只支持导入 TXT / Markdown 文件。' })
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
        if (ready.length === 0) { setError('当前没有可导入的文件；请先选好 TXT / MD 文件。'); return }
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
          if (!adv.path.trim()) { setAdv(prev => ({ ...prev, error: '请填写 TXT/MD 文件的本地路径，或切换到“粘贴文本”。' })); return }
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
          await onOpen?.(bundle.work.id)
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
              h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', onClick: () => onOpen?.(entry.work.id) }, '打开'))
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
              h('summary', { style: { cursor: 'pointer', fontSize: 12 } }, '分章纠错（可选）'),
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
        h('summary', { style: { cursor: 'pointer', fontSize: 12 } }, '高级选项：粘贴文本 / 本地路径'),
        h('form', { className: 'nw-card', onSubmit: submitAdvanced },
          h('div', { className: 'nw-muted nw-small' }, '粘贴文本和本地路径保留原有导入方式；会直接创建作品并打开。大文件建议使用本地路径。'),
          adv.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, adv.error) : null,
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: `nw-btn nw-btn-small ${adv.mode === 'paste' ? 'nw-btn-primary' : ''}`, disabled: adv.busy, onClick: () => setAdvField('mode', 'paste') }, '粘贴文本'),
            h('button', { type: 'button', className: `nw-btn nw-btn-small ${adv.mode === 'path' ? 'nw-btn-primary' : ''}`, disabled: adv.busy, onClick: () => setAdvField('mode', 'path') }, '本地文件路径')),
          adv.mode === 'path'
            ? field('TXT / MD 文件路径', h('input', { className: 'nw-input', value: adv.path, spellCheck: false, onChange: e => setAdvField('path', e.target.value), placeholder: '例如：书稿/样章.txt' }))
            : field('粘贴原文', h('textarea', { className: 'nw-textarea', rows: 7, value: adv.text, onChange: e => setAdvField('text', e.target.value), placeholder: '将 TXT / Markdown 全文粘贴到这里。' })),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 180px' } }, field('书名 *', h('input', { className: 'nw-input', value: adv.title, maxLength: 120, onChange: e => setAdvField('title', e.target.value) }))),
            h('div', { style: { flex: '1 1 120px' } }, field('作者（可空）', h('input', { className: 'nw-input', value: adv.author, maxLength: 80, onChange: e => setAdvField('author', e.target.value) })))),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 150px' } }, field('用途', h('select', { className: 'nw-select', value: adv.purpose, onChange: e => setAdvField('purpose', e.target.value) },
              PURPOSE_OPTIONS.map(([value, label]) => h('option', { key: value, value }, label))))),
            h('div', { style: { flex: '1 1 120px' } }, field('格式', h('select', { className: 'nw-select', value: adv.format, onChange: e => setAdvField('format', e.target.value) },
              h('option', { value: 'auto' }, '自动判断'), h('option', { value: 'txt' }, 'TXT'), h('option', { value: 'md' }, 'Markdown'))))),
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
        h('div', { className: 'nw-muted' }, '选择或拖入一个或多个 TXT / MD，先预览编码、目录、章节和正文样例，确认后才保存并创建作品。原文按上传的原始字节独立保存；用途只作记录，不会自动开始写作、原书分析或学习。'),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
        h('div', {
          className: `nw-dropzone${dragging ? ' is-dragging' : ''}`,
          role: 'button', tabIndex: 0, 'aria-label': '选择或拖入 TXT / MD 文件',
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
        h('div', { className: 'nw-dropzone-title' }, items.length ? '继续添加文件' : '选择文件，或把 TXT / MD 拖到这里'),
        h('div', { className: 'nw-muted nw-small' }, '可一次多选；单文件不超过 64 MB。'),
        h('input', {
          ref: fileRef, type: 'file', multiple: true, accept: '.txt,.md,.markdown,text/plain,text/markdown',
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

    function AddChapterForm({ call, workId, nextNumber, onAdded, onCancel }) {
      const [title, setTitle] = useState(`第${nextNumber}章`)
      const [goal, setGoal] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const submit = async event => {
        event.preventDefault(); setBusy(true); setError('')
        try { const bundle = await call('addChapter', { workId, title, goal }); await onAdded(bundle) }
        catch (err) { setError(messageOf(err)) } finally { setBusy(false) }
      }
      return h('form', { className: 'nw-dialog', onSubmit: submit },
        h('h3', { className: 'nw-card-title' }, '新增章节'),
        error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
        field('章节标题', h('input', { className: 'nw-input', value: title, onChange: e => setTitle(e.target.value), maxLength: 120 })),
        field('章节目标（可空）', h('textarea', { className: 'nw-textarea', rows: 3, value: goal, onChange: e => setGoal(e.target.value), placeholder: '作者确认的简单目标，可稍后在正文区保存。' })),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: onCancel }, '取消'),
          h('button', { type: 'submit', className: 'nw-btn nw-btn-primary', disabled: busy }, busy ? '正在新增…' : '新增并打开')))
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
        h('div', { className: 'nw-muted' }, '每一章的标题写在一行“=== 章节标题 ===”里；卷标题写“=== [卷] 第一卷 卷名 ===”，放在该卷第一章的章标记之前。只能插入、移动或修改这些标记行；原文字句必须保持完全一致，原文文件不会被改动。已有正文版本的导入作品会被锁定，避免旧稿失去章节归属；已有原书分析结果会在重分章后清空（逐章 ID 会变化），原文不受影响。'),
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
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const applyData = snapshot => {
        setData(snapshot)
        setDrafts(Object.fromEntries(ROUTE_KEYS.map(key => [key, snapshot?.settings?.routes?.[key] || ''])))
      }
      const load = async () => {
        setLoading(true); setError('')
        try { applyData(await call('getModels', {})) } catch (err) { setError(errorGuide('读取模型设置', err, '原来的设置没有改动', '可点“刷新可用模型”再试')) } finally { setLoading(false) }
      }
      useEffect(() => { load() }, [])
      const save = async () => {
        setBusy(true); setError(''); setNotice('')
        try {
          const snapshot = await call('saveModels', { routes: drafts })
          applyData(snapshot)
          setNotice('模型设置已保存。之后的新请求会读取这份设置；正在进行的请求不受影响。')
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
        data ? h('div', { className: 'nw-card nw-card-flat' },
          h('div', { className: 'nw-section-title' }, 'DSH 正在使用的模型'),
          h('div', { className: 'nw-muted' }, data.current?.available ? currentFriendly : `不可读取：${data.current?.error || '未知原因'}`),
          selection?.reasoningEffort ? h('div', { className: 'nw-muted nw-small' }, `当前推理强度：${selection.reasoningEffort}`) : null,
          h('hr', { className: 'nw-divider' }),
          h('div', { className: 'nw-section-title' }, '各功能使用的模型'),
          h('div', { className: 'nw-muted nw-small' }, '留空的功能会跟随 DSH 当前模型，每次新请求都会重新读取当前设置，不会锁定旧模型来源。这里只改小说工作室的模型设置，不改 DSH 自己的默认模型。'),
          catalog?.enumerable
            ? h('div', { className: 'nw-muted nw-small' }, `可选模型 ${models.length} 个`)
            : h('div', { className: 'nw-alert nw-alert-warn' }, catalog?.reason || '当前 DSH 版本不能列出模型；可以直接填写提供方和模型编号，不会伪造下拉项。'),
          h('div', { className: 'nw-route-grid' }, ROUTE_KEYS.flatMap(key => [
            h('div', { key: `${key}-label`, className: 'nw-route-label' }, STAGE_LABELS[key]),
            h('div', { key: `${key}-control` }, renderRouteControl(key)),
          ])),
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
      return 'AI 推断'
    }

    function EvidenceList({ evidence }) {
      if (!Array.isArray(evidence) || evidence.length === 0) return null
      return h('div', { className: 'nw-muted nw-small' },
        evidence.map((ev, index) => h('div', { key: index },
          `出处：${ev.chapterTitle || ev.chapterId || '未标章节'}${ev.segmentId ? ` · ${ev.segmentId}` : ''}${Number.isInteger(ev.chapterStart) ? `（第 ${ev.chapterStart}–${ev.chapterEnd} 字符）` : ''}${ev.verified === false ? ' · 未回查原文' : ev.verified === true ? ' · 已回查' : ''}：「${ev.quote || ''}」`)))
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

    function AnalysisPanel({ call, workId }) {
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
          setNotice({ kind: 'success', text: '总纲与文风字段的修订已保存。' })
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
      const children = []
      children.push(h(Notice, { key: 'notice', notice, onDismiss: () => setNotice(null) }))

      children.push(h('div', { key: 'run', className: 'nw-card' },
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
        h('div', { className: 'nw-row' },
          h('div', { style: { flex: '0 1 120px' } }, field('长章切片（字符）', h('input', { className: 'nw-input', type: 'number', min: 800, max: 12000, value: segChars, disabled: running || busy, onChange: e => setSegChars(e.target.value) }))),
          h('span', { className: 'nw-muted nw-small', style: { flex: '1 1 120px' } }, '长章按场景分隔与连续文本切片；每片完成即保存。')),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || running, onClick: () => startJob({ scope: 'missing' }, '已开始 / 续做缺失章节；完成后会按卷汇总。') }, '续做缺失章（并汇总）'),
          h('button', { type: 'button', className: 'nw-btn', disabled: busy || running, onClick: () => { if (window.confirm('确认重新分析全部章节？已有逐章结果会被新的分析结果替换（原书不动）。')) startJob({ scope: 'all' }, '已开始重分析全部章节。') } }, '重分析全部'),
          h('button', { type: 'button', className: 'nw-btn', disabled: busy || running, onClick: () => startJob({ scope: 'summary' }, '正在按已处理章节重新汇总；不同卷会分别汇总后再生成作品档案。') }, '重新汇总'),
          running ? h('button', { type: 'button', className: 'nw-btn nw-btn-danger', disabled: busy, onClick: cancelJob }, '停止') : null,
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => load() }, '刷新'))))

      if (job) {
        children.push(h('div', { key: 'job', className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '分析任务'),
            h('span', { className: `nw-tag ${job.status === 'done' ? 'nw-tag-accent' : job.status === 'failed' ? 'nw-tag-error' : ''}` }, statusText(job))),
          h('div', { className: 'nw-muted nw-small' }, `${job.jobId} · 阶段：${job.stage || '—'} · 章节 ${job.completedChapters || 0}/${job.totalChapters || 0}${job.failedChapters ? ` · 失败 ${job.failedChapters}` : ''}${job.currentChapterId ? ` · 当前 ${job.currentChapterId}${job.currentSegmentId ? ` / ${job.currentSegmentId}` : ''}` : ''}`),
          job.stage === 'summarizing' || String(job.stage || '').startsWith('summarizing') ? h('div', { className: 'nw-muted nw-small' }, '正在按卷汇总并生成作品档案…') : null,
          job.actual ? h('div', { className: 'nw-muted nw-small' }, `最近调用：${job.actual.provider}/${job.actual.model} · 调用 ${job.calls || 0} 次 · ${usageLine(job.usage, '用量')}`) : null,
          job.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, job.error.message || '任务失败。') : null,
          job.summaryError ? h('div', { className: 'nw-alert nw-alert-warn' }, `汇总失败：${job.summaryError.message || ''}。逐章结果已保留，可点“重新汇总”。`) : null,
          Array.isArray(job.attempts) && job.attempts.length ? h('details', null,
            h('summary', { className: 'nw-muted nw-small', style: { cursor: 'pointer' } }, `最近尝试（${job.attempts.length}）`),
            h('ul', { className: 'nw-attempts' }, job.attempts.slice(-8).map(attempt => h('li', { key: attempt.index, className: attempt.status },
              `${attempt.chapterId || '汇总'}/${attempt.segmentId || ''} · ${attempt.provider || ''}/${attempt.model || ''} · ${attempt.status}${attempt.error ? ` · ${attempt.error.message || ''}` : ''}`)))) : null))
      }

      children.push(h('div', { key: 'chapters', className: 'nw-card' },
        h('div', { className: 'nw-section-title' }, `逐章进度（${chapters.length} 章）`),
        chapters.length === 0 ? h('div', { className: 'nw-muted' }, '没有章节。') : h('div', { className: 'nw-list' }, chapters.map(row => h('div', { key: row.chapterId, className: 'nw-item' },
          h('div', { className: 'nw-row-between' },
            h('div', { style: { minWidth: 0 } },
              h('div', { className: 'nw-item-title' }, row.title),
              h('div', { className: 'nw-muted nw-small' }, `${row.chapterId} · ${row.volume?.title || '未分卷'} · ${row.chars || 0} 字 · 片段 ${row.segmentsDone || 0}/${row.segmentsTotal || '?'}`)),
            h('div', { className: 'nw-row' },
              h('span', { className: `nw-tag ${row.status === 'done' ? 'nw-tag-accent' : row.status === 'failed' ? 'nw-tag-error' : ''}` }, analysisStatusLabel(row)),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || running, onClick: () => startJob({ scope: 'selected', chapterIds: [row.chapterId] }, `已开始重分析 ${row.chapterId}。`) }, '重分析'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => openChapter(row.chapterId) }, detailChapterId === row.chapterId && detail ? '收起' : '查看分析'))),
          row.error ? h('div', { className: 'nw-alert nw-alert-error nw-small' }, `失败：${row.error.message || '未知错误'}`) : null,
          detailChapterId === row.chapterId && detail ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } },
            detail.merged?.summary || '（该章暂无摘要）',
            (detail.segments || []).map(seg => h('div', { key: seg.id, className: 'nw-small' }, `${seg.id} · 第 ${seg.start}–${seg.end} 字符 · ${seg.kind === 'scene' ? '场景' : '连续文本'} · ${seg.status}`))) : null,
          detailChapterId === row.chapterId && detail?.merged ? h('details', null,
            h('summary', { className: 'nw-muted nw-small', style: { cursor: 'pointer' } }, '本章结构化分析（剧情 / 人物 / 设定 / 对白 / 节奏 / 写法）'),
            h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', marginTop: 6 } }, JSON.stringify({
              plot: detail.merged.plot, characters: detail.merged.characters, relationships: detail.merged.relationships,
              timeline: detail.merged.timeline, world: detail.merged.world, threads: detail.merged.threads,
              knowledge: detail.merged.knowledge, dialogue: detail.merged.dialogue, pacing: detail.merged.pacing, craft: detail.merged.craft,
            }, null, 2).slice(0, 12000))) : null)))))

      children.push(h('div', { key: 'search', className: 'nw-card' },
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
        children.push(h('div', { key: 'materials', className: 'nw-card' },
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

        children.push(h('div', { key: 'overview', className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '作品总纲与作者文风'),
            overviewDraft
              ? h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => setOverviewDraft(null) }, '取消'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: saveOverview }, busy ? '保存中…' : '保存修订'))
              : h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => setOverviewDraft(Object.fromEntries(ANALYSIS_OVERVIEW_FIELDS.map(([path]) => [path, path.split('.').reduce((obj, key) => obj?.[key], summary) || '']))) }, '编辑总纲与文风'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || running, onClick: () => startJob({ scope: 'summary' }, '正在重新汇总故事档案。') }, '重新汇总'))),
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

        children.push(h('div', { key: 'chapterIndex', className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, `卷 / 章索引（逐章处理 ${summary.coverage?.analyzedChapters || 0}/${summary.coverage?.totalChapters || 0}）`),
          h('div', { className: 'nw-muted nw-small' }, summary.honestNote || ''),
          h('div', { className: 'nw-list' }, (summary.chapterIndex || []).map(row => h('div', { key: row.chapterId, className: 'nw-item' },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-item-title' }, row.title),
              h('span', { className: `nw-tag ${row.status === 'done' ? 'nw-tag-accent' : row.status === 'failed' ? 'nw-tag-error' : ''}` }, analysisStatusLabel(row))),
            h('div', { className: 'nw-muted nw-small' }, `${row.chapterId} · ${row.volume || '未分卷'} · ${row.status === 'done' ? '已处理' : '未处理，不计入档案结论'}`),
            row.summary ? h('div', { className: 'nw-small' }, row.summary) : null)))))

        for (const cfg of ANALYSIS_ITEM_SECTIONS) {
          const items = Array.isArray(summary[cfg.key]) ? summary[cfg.key] : []
          children.push(h('div', { key: cfg.key, className: 'nw-card' },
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
                h(EvidenceList, { evidence: item.evidence }))
            })),
            adding === cfg.key ? h(ArchiveItemEditor, { key: `new-${cfg.key}`, fields: cfg.fields, initial: {}, busy, onCancel: () => setAdding(''), onSave: patch => addItem(cfg.key, patch) }) : null))
        }
        } else {
          children.push(h('div', { key: 'nosummary', className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '还没有学习笔记'),
          h('div', { className: 'nw-muted' }, '逐章分析全部或部分完成后会自动按卷汇总生成学习笔记；也可以直接开始。学习笔记只覆盖已处理章节，不会把未处理章节算作已读。'),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary nw-btn-small', disabled: busy || running, onClick: () => startJob({ scope: 'missing' }, '已开始分析缺失章节；完成后会按卷汇总。') }, '开始分析并汇总'))))
      }

      children.push(h('div', { key: 'deepread', className: 'nw-card' },
        h('div', { className: 'nw-section-title' }, '专项细读（为什么有效 / 如何复用 / 适用范围 / 反例）'),
        h('form', { className: 'nw-list', onSubmit: runDeepRead },
          field('主题或想研究的问题（可只填主题，自动检索相关章节）', h('input', { className: 'nw-input', value: topic, placeholder: '例如：悬念如何逐层收紧；旧物如何承担伏笔', onChange: e => setTopic(e.target.value) })),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 140px' } }, field('聚焦章节（可空）', h('select', { className: 'nw-select', value: deepChapter, onChange: e => setDeepChapter(e.target.value) },
              h('option', { value: '' }, '按主题检索'), chapters.map(row => h('option', { key: row.chapterId, value: row.chapterId }, `${row.title}（${row.chapterId}）`))))),
            h('div', { style: { flex: '0 1 110px' } }, field('片段编号（可空）', h('input', { className: 'nw-input', value: deepSegment, placeholder: '如 s2', disabled: !deepChapter, onChange: e => setDeepSegment(e.target.value) })))),
          h('div', { className: 'nw-row' },
            h('button', { type: 'submit', className: 'nw-btn nw-btn-primary', disabled: deepBusy }, deepBusy ? '正在细读…' : '开始专项细读'),
            h('span', { className: 'nw-muted nw-small' }, '单次读模型调用；结果与证据出处存入学习笔记，不写正文。'))),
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
        authorNote: initial?.authorNote || '', status: initial?.status || 'active', favorite: Boolean(initial?.favorite),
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
          authorNote: draft.authorNote, status: draft.status, favorite: draft.favorite,
          ...(draft.rating === '' ? {} : { rating: Number(draft.rating) }),
          workId: draft.scope === 'work' ? (draft.workId || '') : '', workTitle: draft.scope === 'work' ? (draft.workTitle || '') : '',
          source: { workId: draft.sourceWorkId || '', workTitle: draft.workTitle || '', chapterId: draft.chapterId, chapterTitle: draft.chapterTitle, segmentId: draft.segmentId, quote: draft.quote },
        }
        onSave(payload)
      }
      return h('form', { className: 'nw-dialog', onSubmit: submit },
        h('div', { className: 'nw-muted nw-small' }, '通用条目只收可跨书复用的写法，不要把某本书独有的角色、地点、功法、事件写成通用设定；作品专属条目只带作品编号查阅。'),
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
        field('作者评价 / 批注', h('textarea', { className: 'nw-textarea', rows: 2, value: draft.authorNote, onChange: e => set('authorNote', e.target.value) })),
        h('div', { className: 'nw-row' },
          h('div', { style: { flex: '1 1 100px' } }, field('来源章节编号', h('input', { className: 'nw-input', value: draft.chapterId, onChange: e => set('chapterId', e.target.value) }))),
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

    function KnowledgePanel({ call, workId, workTitle }) {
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
      children.push(h('div', { key: 'filters', className: 'nw-card' },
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
      if (editing) children.push(h('div', { key: 'editor', className: 'nw-card' },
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
        item.practice ? h('div', { className: 'nw-small' }, h('span', { className: 'nw-muted' }, '做法：'), item.practice) : null,
        item.whenToUse ? h('div', { className: 'nw-small' }, h('span', { className: 'nw-muted' }, '适用：'), item.whenToUse) : null,
        item.effect ? h('div', { className: 'nw-small' }, h('span', { className: 'nw-muted' }, '效果 / 理由：'), item.effect) : null,
        item.exceptions ? h('div', { className: 'nw-small' }, h('span', { className: 'nw-muted' }, '例外 / 反例：'), item.exceptions) : null,
        item.authorNote ? h('div', { className: 'nw-small' }, h('span', { className: 'nw-muted' }, '作者评价：'), item.authorNote) : null,
        item.source ? h('div', { className: 'nw-muted nw-small' }, `来源：${item.source.workTitle || item.source.workId || ''}${item.source.chapterTitle || item.source.chapterId ? ` · ${item.source.chapterTitle || item.source.chapterId}` : ''}${item.source.segmentId ? ` · ${item.source.segmentId}` : ''}${item.source.quote ? `：「${item.source.quote}」` : ''}`) : null,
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

    // ---------- 阶段 03：统一作品规划、待确认的修改与试写 ----------

    const BP_POSITIONING_FIELDS = [
      ['genre', '作品定位 / 类型'], ['targetReaders', '目标读者'], ['tone', '基调'],
      ['themes', '主题'], ['readerExperience', '读者体验'], ['protagonistPursuit', '主角追求'],
      ['coreConflict', '核心矛盾'], ['endingTendency', '结局倾向'], ['logline', '一句话故事'], ['notes', '方向补充'],
    ]
    const BP_WORLD_FIELDS = [
      ['setting', '世界观与时代背景'], ['rules', '世界硬规则'], ['factions', '势力与阵营'],
      ['history', '历史与成因'], ['notes', '世界观补充'],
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
        h('div', { className: 'nw-muted nw-small' }, '这里的修改由作者直接确认。修改已批准的章纲会撤销受影响章节的批准，需要重新批准。'),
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
          h('summary', { style: { cursor: 'pointer', fontSize: 12 } }, `待写入的变更（${Object.keys(proposal.changes || {}).join('、') || '无'}）`),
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

    function TrialCard({ call, workId, trial, fullText, onExpand, onChanged, onContinue, jobRunning, setNotice, busy }) {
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
          h('div', { className: 'nw-item-title' }, `${trial.id} · ${trial.chapterId}`),
          h('span', { className: `nw-tag ${trial.status === 'confirmed' ? 'nw-tag-accent' : trial.status === 'partial' || trial.status === 'rejected' ? 'nw-tag-error' : ''}` }, bpTrialStatus(trial.status))),
        h('div', { className: 'nw-muted nw-small' }, `${lengthText} · ${fmtTime(trial.createdAt)}${trial.route ? ` · ${trial.route.provider}/${trial.route.model}` : ''}${trial.versionId ? ` · 章节版本 ${trial.versionId}` : ''}`),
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
          h('span', { className: 'nw-muted nw-small' }, '已确认开头会原样保留，模型只续写后文。')) : null)
    }

    function ChapterApprovalBox({ call, workId, chapterId, approved, currentConstraints, onChanged, setNotice, busy }) {
      const [constraints, setConstraints] = useState(currentConstraints || '')
      const [localBusy, setLocalBusy] = useState(false)
      const disabled = busy || localBusy
      useEffect(() => { setConstraints(currentConstraints || '') }, [currentConstraints, approved])
      const approve = async () => {
        setLocalBusy(true)
        try {
          await call('approveChapters', { workId, chapterIds: [chapterId], constraints, note: '作者在侧栏确认本章章纲' })
          setNotice({ kind: 'success', text: approved ? `已重新批准 ${chapterId} 并更新关键约束。` : `已批准 ${chapterId} 并保存关键约束。` })
          await onChanged()
        } catch (error) { setNotice({ kind: 'error', text: messageOf(error) }) } finally { setLocalBusy(false) }
      }
      return h('div', { className: 'nw-card nw-card-flat', style: { padding: 8 } },
        field('本章关键约束（作者确认，可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: constraints, disabled, placeholder: '例如：保持限知视角；这个悬念到第 4 章才揭晓；不要出现某人物。', onChange: e => setConstraints(e.target.value) })),
        h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled, onClick: approve }, approved ? '重新批准本章' : '批准本章并保存约束'),
          h('span', { className: 'nw-muted nw-small' }, '连续多章可在原生对话里用 nw_approve_chapters 一次批准。')))
    }

    function BlueprintPanel({ call, workId, workTitle, focus = 'all' }) {
      const [data, setData] = useState(null)
      const [knowledgeItems, setKnowledgeItems] = useState([])
      const [selectedKnowledge, setSelectedKnowledge] = useState([])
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
            const [next, knowledge, bundle] = await Promise.all([
              call('getBlueprint', { workId }),
              call('listKnowledge', { workId, status: 'active', limit: 50 }),
              call('getWork', { workId }),
            ])
            if (cancelled) return
            setData(next); setKnowledgeItems(knowledge.items || [])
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
      const startTrial = async () => {
        if (!trialChapterId) { setNotice({ kind: 'error', text: '请先选择试写章节。' }); return }
        setBusy(true); setNotice(null)
        try {
          const payload = {
            workId, chapterId: trialChapterId, unit: trialUnit, targetChars: Math.round(Number(trialTarget) || 600),
            instruction: trialInstruction, knowledgeIds: selectedKnowledge,
          }
          if (trialUnit !== 'chars') payload.amount = Math.round(Number(trialAmount) || 1)
          const result = await call('generateTrial', payload)
          setTrialJob(result.job)
          setNotice({ kind: 'info', text: '试写任务已开始，正在读取章纲、人物、文风与选中的学到的写法。旧试写不会被覆盖。' })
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
          const result = await call('generate', { workId, chapterId: trial.chapterId, mode: 'chapter', targetChars: 1500, instruction: '', continueFromTrialId: trial.id })
          setTrialJob(result.job)
          setNotice({ kind: 'info', text: '已开始从确认的试写开头续完整章；开头会原样保留，成功后另存为新章节版本。' })
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }

      if (loading) return h('div', { className: 'nw-muted', role: 'status' }, '正在读取作品规划…')
      if (!data) return h('div', { className: 'nw-body' }, h(Notice, { notice, onDismiss: () => setNotice(null) }))
      const bp = data.blueprint || {}
      const outlinesById = Object.fromEntries((bp.chapters || []).map(item => [item.chapterId, item]))
      const activeApprovalFor = chapterId => (data.approvals || []).find(item => (item.chapterIds || []).includes(chapterId)) || null
      const shownChapters = (bp.chapters || []).length > 0
        ? bp.chapters
        : (data.chapters || []).slice(0, 1).map(chapter => ({ chapterId: chapter.id, title: chapter.title, _empty: true }))
      const pending = data.pendingProposals || []
      const resolved = (data.proposals || []).filter(item => item.status !== 'pending').slice(0, 12)
      const activeChapter = (data.chapters || []).find(item => item.id === trialChapterId) || null
      const currentOutline = activeChapter ? outlinesById[activeChapter.id] : null
      const renderDiscussions = (data.discussions || []).length > 0 ? h('div', { className: 'nw-card' },
        h('div', { className: 'nw-section-title' }, '最近讨论记录'),
        h('div', { className: 'nw-list' }, (data.discussions || []).slice(0, 8).map(item => h('details', { key: item.id, className: 'nw-item' },
          h('summary', { style: { cursor: 'pointer', fontSize: 12 } }, `第 ${item.round} 轮 · ${item.mode === 'continuation' ? '续写' : '原创'} · ${fmtTime(item.createdAt)}`),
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
        (bp.volumes?.length || 0) === 0 ? h('div', { className: 'nw-muted nw-small' }, '尚未确认分卷。') : (bp.volumes || []).map((volume, index) => h('details', { key: volume.id || index, className: 'nw-item' },
          h('summary', { style: { cursor: 'pointer' } }, `第 ${volume.order || index + 1} 卷《${volume.title}》${volume.startChapter ? ` · 第 ${volume.startChapter}–${volume.endChapter || '?'} 章` : ''}`),
          h('div', { className: 'nw-small', style: { marginTop: 6 } }, [
            ['summary', '概要'], ['conflict', '核心冲突'], ['arc', '卷内变化'], ['ending', '本卷落点'],
          ].filter(([key]) => volume[key]).map(([key, label]) => h('div', { key }, h('span', { className: 'nw-muted' }, `${label}：`), volume[key])))))))
      const formalSection = formalBlocks.flatMap((block, index) => index === 0 ? [block] : [h('hr', { key: `section-hr-${index}`, className: 'nw-divider' }), block])

      return h(React.Fragment, null,
        h(Notice, { notice, onDismiss: () => setNotice(null) }),
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('div', null,
              h('div', { className: 'nw-item-title', style: { fontSize: 15 } }, focus === 'concept' ? '构思与方向' : focus === 'characters' ? '正式人物' : focus === 'world' ? '世界观' : focus === 'plot' ? '剧情与章纲' : '作品规划'),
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
            ? '续写先在原生对话里阅读原书档案与 recentOriginal，讨论保留什么、改变什么、剩余篇幅和完本结局；作者认可总体方向后再确认总纲与卷纲。'
            : '原创从灵感开始，每轮只回答少量最有价值的问题；AI 会指出矛盾与选择后果，作者认可定位、主题、人物、主线与结局倾向后再确认。')),
        editing ? h(BlueprintEditor, { state: data, busy: disabled, onSave: saveCanonical, onCancel: () => setEditing(false) }) : h('div', { className: 'nw-card' }, formalSection),
        show('plot') ? h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, `章纲与批准范围 · 已批准 ${data.approvedChapterIds?.length || 0} 章`),
            h('span', { className: 'nw-muted nw-small' }, '已批准：' + ((data.approvedChapterIds || []).join('、') || '暂无'))),
          (data.approvals || []).map(approval => h('div', { key: approval.id, className: 'nw-alert nw-alert-success' },
            h('div', null, `批准 ${approval.chapterIds?.join('、')}${approval.constraints ? ` · 关键约束：${approval.constraints}` : ' · 未另加约束'}`),
            h('div', { className: 'nw-muted nw-small' }, `${fmtTime(approval.approvedAt)}${approval.derivedFrom ? ' · 原连续批准保留的未改动部分' : ''}`))),
          shownChapters.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '还没有章节。') : shownChapters.map(item => {
            if (item._empty) return h('div', { key: item.chapterId, className: 'nw-item' },
              h('div', { className: 'nw-item-title' }, `${item.chapterId} · ${item.title || '章节'}`),
              h('div', { className: 'nw-muted nw-small' }, '尚未确认章纲。可以先在对话里讨论，或点“编辑正式资料”直接填写章纲。'))
            const approval = activeApprovalFor(item.chapterId)
            const approved = (data.approvedChapterIds || []).includes(item.chapterId)
            return h('details', { key: item.chapterId, className: 'nw-item', open: approved || (bp.chapters || []).length <= 2 },
              h('summary', { style: { cursor: 'pointer' } },
                h('span', { style: { fontWeight: 600 } }, `${item.chapterId} · ${item.title || '章纲'}`),
                ' ', h('span', { className: `nw-tag ${approved ? 'nw-tag-accent' : ''}` }, approved ? '已批准' : '章纲已确认，未批准'),
                item.calmChapter ? h('span', { className: 'nw-tag', style: { marginLeft: 4 } }, '平静章') : null),
              h('div', { style: { marginTop: 7 } },
                bpValueRows(BP_CHAPTER_FIELDS, item),
                approval?.constraints ? h('div', { className: 'nw-small', style: { marginTop: 5 } }, h('span', { className: 'nw-muted' }, '已批准关键约束：'), approval.constraints) : null,
                h(ChapterApprovalBox, { call, workId, chapterId: item.chapterId, approved, currentConstraints: approval?.constraints || '', busy: disabled, setNotice, onChanged: load })))
          })) : null,
        show('concept') ? h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, `待确认的修改（${pending.length}）`),
          h('div', { className: 'nw-muted nw-small' }, '待确认的修改不会改动正式资料。你可以直接编辑摘要、理由或具体修改内容；只有点击“采用”或明确同意后才写入正式资料。'),
          pending.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '没有待确认的修改。') : h('div', { className: 'nw-list' }, pending.map(proposal => h(ProposalCard, { key: `${proposal.id}:${proposal.updatedAt}`, call, workId, proposal, busy: disabled, setNotice, onChanged: load }))),
          resolved.length > 0 ? h('details', null,
            h('summary', { style: { cursor: 'pointer', fontSize: 12 } }, `已处理的修改建议（最近 ${resolved.length} 条）`),
            h('div', { className: 'nw-list', style: { marginTop: 6 } }, resolved.map(proposal => h('div', { key: proposal.id, className: 'nw-item' },
              h('div', { className: 'nw-row-between' }, h('div', { className: 'nw-item-title' }, proposal.title), h('span', { className: `nw-tag ${proposal.status === 'accepted' ? 'nw-tag-accent' : 'nw-tag-error'}` }, bpProposalStatus(proposal.status))),
              proposal.summary ? h('div', { className: 'nw-muted nw-small' }, proposal.summary) : null,
              proposal.resolution?.note ? h('div', { className: 'nw-muted nw-small' }, `作者决定：${proposal.resolution.note}`) : null)))) : null) : null,
        show('concept') ? h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '受控试写'),
          h('div', { className: 'nw-muted nw-small' }, '试写使用已确认的章纲、人物、世界观、原书文风和作者选中的学到的写法；只保存为试写版本，不改正文。满意后确认，旧试写都会保留。'),
          !currentOutline ? h('div', { className: 'nw-alert nw-alert-warn' }, `${activeChapter?.title || trialChapterId} 还没有正式章纲，暂时不能试写。先讨论并确认章纲。`) : null,
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 150px' } }, field('试写章节', h('select', { className: 'nw-select', value: trialChapterId, disabled, onChange: e => setTrialChapterId(e.target.value) },
              (data.chapters || []).map(item => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.title}`))))),
            h('div', { style: { flex: '1 1 110px' } }, field('长度单位', h('select', { className: 'nw-select', value: trialUnit, disabled, onChange: e => changeUnit(e.target.value) },
              h('option', { value: 'chars' }, '字数'), h('option', { value: 'paragraphs' }, '自然段数'), h('option', { value: 'scenes' }, '连续场景数'))))),
          h('div', { className: 'nw-row' },
            trialUnit !== 'chars' ? h('div', { style: { flex: '1 1 90px' } }, field(trialUnit === 'paragraphs' ? '自然段数' : '场景数',
              h('input', { className: 'nw-input', type: 'number', min: 1, max: trialUnit === 'paragraphs' ? 24 : 8, disabled, value: trialAmount, onChange: e => setTrialAmount(e.target.value) }))) : null,
            h('div', { style: { flex: '1 1 110px' } }, field(trialUnit === 'chars' ? '目标字数（80–6000）' : '大致字数（可调）',
              h('input', { className: 'nw-input', type: 'number', min: 80, max: 6000, disabled, value: trialTarget, onChange: e => setTrialTarget(e.target.value) })))),
          field('本次试写焦点', h('textarea', { className: 'nw-textarea', rows: 2, disabled, value: trialInstruction, placeholder: '例如：先试雨夜拆信前的犹豫；少解释，多动作；不要揭晓寄信人。', onChange: e => setTrialInstruction(e.target.value) })),
          h('div', { className: 'nw-section-title' }, `选中学到的写法（${selectedKnowledge.length}）`),
          knowledgeItems.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '学徒库暂无启用条目。可先在“学到的写法”页筛选采用。') : h('div', { className: 'nw-list' }, knowledgeItems.map(item => {
            const checked = selectedKnowledge.includes(item.id)
            return h('label', { key: item.id, className: 'nw-checkrow' },
              h('input', { type: 'checkbox', checked, disabled, onChange: () => setSelectedKnowledge(prev => checked ? prev.filter(id => id !== item.id) : [...prev, item.id]) }),
              h('span', null, h('span', { style: { fontWeight: 600 } }, item.name), h('span', { className: 'nw-tag', style: { marginLeft: 5 } }, item.scope === 'general' ? '通用' : '作品'), h('span', { className: 'nw-muted nw-small' }, ` · ${item.dimension || '其他'}${item.practice ? `：${String(item.practice).slice(0, 70)}${String(item.practice).length > 70 ? '…' : ''}` : ''}`)))
          })),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: disabled || !trialChapterId, onClick: startTrial }, running ? '试写生成中…' : '开始试写'),
            h('span', { className: 'nw-muted nw-small' }, '旧试写不覆盖；成功或失败残稿都会保存。')),
          trialJob ? h('div', { className: 'nw-card', style: { background: 'var(--dsw-alias-bg-base)' }, role: 'status', 'aria-live': 'polite' },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-section-title' }, trialJob.mode === 'trial' ? '试写进度' : '由试写续写整章 · 进度'),
              h('span', { className: `nw-tag ${trialJob.status === 'done' ? 'nw-tag-accent' : trialJob.status === 'failed' ? 'nw-tag-error' : ''}` }, statusText(trialJob))),
            h('div', { className: 'nw-muted nw-small' }, `目标约 ${trialJob.request?.targetChars || '?'} 字 · 已接收 ${trialJob.chars || 0} 字${trialJob.actual ? ` · 实际调用 ${trialJob.actual.provider}/${trialJob.actual.model}` : ''}`),
            h('div', { className: 'nw-progress', role: 'progressbar', 'aria-label': '试写进度', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.min(100, Math.round(((trialJob.chars || 0) / Math.max(1, trialJob.request?.targetChars || 1)) * 100)) },
              h('div', { className: `nw-progress-fill ${running && !trialJob.chars ? 'indeterminate' : ''}`, style: { width: `${running && !trialJob.chars ? 36 : Math.min(100, Math.round(((trialJob.chars || 0) / Math.max(1, trialJob.request?.targetChars || 1)) * 100))}%` } })),
            trialJob.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, trialJob.error.message || '生成失败。') : null,
            h('div', { className: 'nw-row' },
              running ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', onClick: cancelTrial }, '停止生成') : null,
              !running ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: retryTrial }, '重试') : null,
              trialJob.usage ? h('span', { className: 'nw-muted nw-small' }, usageLine(trialJob.usage, '本次用量')) : null)) : null,
          (data.trials || []).length === 0 ? h('div', { className: 'nw-muted nw-small' }, '还没有试写版本。先在上方选好章节和本次重点，再点“开始试写”。') : h('div', { className: 'nw-list' }, (data.trials || []).map(trial => h(TrialCard, {
            key: trial.id, call, workId, trial, fullText: trialTexts[trial.id], onExpand: expandTrial,
            onChanged: load, onContinue: continueTrial, jobRunning: running, setNotice, busy,
          })))) : null,
        show('concept') ? renderDiscussions : null)
    }

    // ---------- Stage 04: cross-chapter memory, context preview and batch creation ----------

    const MEMORY_UI_SECTIONS = [
      ['events', '重要事件', '每行一条重要事件'],
      ['characters', '人物状态 / 所知 / 关系', '每行：姓名｜本章状态｜本章所知｜关系变化'],
      ['timeline', '时间线', '每行：故事内时间｜事件'],
      ['worldFacts', '世界事实', '每行一条后续应遵守的世界/物件/规则事实'],
      ['foreshadowing', '伏笔', '每行一条；已收束的行首写 [已收束]'],
      ['reveals', '已揭晓', '每行一条本章向读者揭晓的信息'],
      ['unresolved', '未解决事件', '每行一条仍然悬而未决的问题/承诺/威胁'],
    ]
    function memoryDraftFromRecord(record) {
      const draft = { summary: record?.summary || '' }
      for (const [key] of MEMORY_UI_SECTIONS) {
        const items = Array.isArray(record?.[key]) ? record[key] : []
        draft[key] = items.map(item => {
          if (typeof item === 'string') return item
          if (key === 'characters') return [item.name || '', item.state || '', item.knowledge || '', item.relationships || ''].join('｜')
          if (key === 'timeline') return `${item.time || ''}｜${item.text || ''}`
          if (key === 'foreshadowing') return `${item.status === 'resolved' ? '[已收束] ' : ''}${item.text || ''}`
          return item.text || ''
        }).join('\n')
      }
      return draft
    }
    function memoryDraftPatch(draft) {
      const patch = { summary: draft.summary || '' }
      for (const [key] of MEMORY_UI_SECTIONS) {
        patch[key] = String(draft[key] || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      }
      return patch
    }
    const MEMORY_RECORD_STATUS = { done: '已完成', failed: '未完成（失败）', empty: '还没有整理前情', pending: '待处理', skipped: '已跳过' }
    const BATCH_STATUS_TEXT = { queued: '排队中', running: '运行中', paused: '已暂停', 'awaiting-choice': '等待作者选择', done: '全部处理完（待确认）', cancelled: '已结束', accepted: '已确认' }
    const BATCH_STEP_TEXT = { pending: '待处理', done: '完成', failed: '失败', skipped: '已跳过', 'not-needed': '不需要', writing: '生成中', reviewing: '审稿中', remembering: '整理前情中' }
    function memorySourceLine(item) {
      const source = item?.source || {}
      const parts = []
      if (source.chapterId) parts.push(`${source.chapterId}${source.versionId ? ` / ${source.versionId}` : ''}`)
      if (source.verified && source.quote) parts.push(`原文：“${source.quote}”`)
      else if (source.note) parts.push(source.note)
      else if (source.quoteRejected) parts.push('模型引句未在正文中逐字命中，未作为原文出处')
      if (item?.origin === 'author') parts.push('作者纠正')
      return parts.join(' · ')
    }

    function MemoryRecordSources({ record }) {
      if (!record) return null
      const rows = []
      for (const [key, label] of MEMORY_UI_SECTIONS) {
        const items = Array.isArray(record[key]) ? record[key] : []
        if (items.length > 0) rows.push(h('div', { key, className: 'nw-note' },
          h('div', { className: 'nw-section-title' }, label),
          h('div', { className: 'nw-list', style: { marginTop: 4 } }, items.map((item, index) => h('div', { key: item.id || index, className: 'nw-small' },
            h('div', null, item.name ? `${item.name}：${item.state || ''}${item.knowledge ? `；所知：${item.knowledge}` : ''}${item.relationships ? `；关系：${item.relationships}` : ''}` : (item.time ? `${item.time}：` : '') + (item.text || '')),
            h('div', { className: 'nw-muted nw-small' }, memorySourceLine(item)))))))
      }
      if ((record.canonSignals || []).length > 0) {
        rows.push(h('div', { key: 'canon', className: 'nw-alert nw-alert-warn' },
          h('div', { className: 'nw-section-title' }, '检测到的重大设定/主线变更信号（仅修改建议，不改正式资料）'),
          record.canonSignals.map((item, index) => h('div', { key: item.id || index, className: 'nw-small' }, `· [${item.kind}] ${item.summary}${item.reason ? `（${item.reason}）` : ''}`))))
      }
      return rows.length ? h('details', null,
        h('summary', { style: { cursor: 'pointer', fontSize: 12 } }, '查看每条事实的出处 / 引文核验'),
        h('div', { className: 'nw-list', style: { marginTop: 6 } }, rows)) : h('div', { className: 'nw-muted nw-small' }, '这条前情还没有条目。')
    }

    function ContextUsage({ context, title = '实际使用的关键资料' }) {
      if (!context) return null
      const summaries = Array.isArray(context.recentSummaries) ? context.recentSummaries : []
      const memoryHits = Array.isArray(context.retrievedMemory) ? context.retrievedMemory : []
      const knowledge = Array.isArray(context.retrievedKnowledge) ? context.retrievedKnowledge : []
      const manifest = Array.isArray(context.manifest) ? context.manifest : []
      const budget = context.budget || {}
      return h('details', { className: 'nw-alert nw-alert-info' },
        h('summary', { style: { cursor: 'pointer', fontSize: 12, fontWeight: 600 } }, title),
        h('div', { className: 'nw-muted nw-small', style: { marginTop: 4 } },
          `${context.sourceTag || (context.batchId ? '这批草稿的临时前情（未确认）' : '正式前情')} · 参考内容 ${budget.usedChars ?? context.promptChars ?? '?'} 字 / 上限 ${budget.maxInputChars ?? '?'} 字${budget.overBudget ? '（固定资料已超过篇幅上限）' : ''}${budget.contextWindow ? ` · 模型参考资料上限 ${budget.contextWindow}` : ''}${budget.overBudget ? '。参考资料已按篇幅上限缩减，正式资料优先。' : ''}`),
        (context.aliasExpansions || []).length ? h('div', { className: 'nw-small' }, `别名扩展：${context.aliasExpansions.map(item => `${item.alias}→${item.name}`).join('、')}`) : null,
        summaries.length ? h('div', { style: { marginTop: 5 } },
          h('div', { className: 'nw-section-title' }, '每章都会参考的前情摘要'),
          summaries.map(item => h('div', { key: item.chapterId, className: 'nw-small' }, `· ${item.chapterId}${item.versionId ? ` / ${item.versionId}` : ''}：${item.summaryPreview || ''}`))) : null,
        memoryHits.length ? h('div', { style: { marginTop: 5 } },
          h('div', { className: 'nw-section-title' }, `找到的相关资料（${memoryHits.length} 条）`),
          memoryHits.map((item, index) => h('div', { key: item.id || index, className: 'nw-small' }, `· [${item.chapterId}${item.versionId ? `/${item.versionId}` : ''} · ${item.type} · 分 ${item.score}] ${item.text}${item.quote ? `（原文：“${item.quote}”）` : ''}`))) : null,
        knowledge.length ? h('div', { style: { marginTop: 5 } },
          h('div', { className: 'nw-section-title' }, `按当前场景找到的学到的写法（${knowledge.length} 条）`),
          knowledge.map((item, index) => h('div', { key: item.id || index, className: 'nw-small' }, `· ${item.name}（${item.dimension || '其他'}，${item.scope === 'general' ? '通用库' : '本书专属'}，分 ${item.score}）`))) : null,
        manifest.length ? h('details', { style: { marginTop: 5 } },
          h('summary', { style: { cursor: 'pointer', fontSize: 12 } }, `资料清单（${manifest.length} 项，固定 ${manifest.filter(item => item.kind === 'fixed').length} / 检索 ${manifest.filter(item => item.kind === 'retrieved').length}）`),
          h('div', { className: 'nw-list', style: { marginTop: 4 } }, manifest.map((item, index) => h('div', { key: item.key || index, className: 'nw-small' },
            h('div', null, `${item.kind === 'fixed' ? '【固定】' : '【检索】'}${item.title}${item.chars ? ` · ${item.chars} 字` : ''}`),
            h('div', { className: 'nw-muted nw-small' }, `${item.reason || ''}${item.preview ? `\n${item.preview}` : ''}`))))) : null)
    }

    function MemoryPanel({ call, workId, workTitle, chapters, selectedChapterId, onOpenChapter }) {
      const [data, setData] = useState(null)
      const [batchState, setBatchState] = useState(null)
      const [contextLog, setContextLog] = useState([])
      const [memoryChapterId, setMemoryChapterId] = useState(selectedChapterId || '')
      const [editTarget, setEditTarget] = useState('formal')
      const [draft, setDraft] = useState(memoryDraftFromRecord(null))
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      const [contextPreview, setContextPreview] = useState(null)
      const [acceptNote, setAcceptNote] = useState('')
      const [batchForm, setBatchForm] = useState({ startChapterId: '', endChapterId: '', targetChars: 1500, instruction: '', autoReview: false, reviewInstructions: '' })
      const draftKeyRef = useRef('')

      const showNotice = (kind, text) => setNotice({ kind, text })
      const showError = error => setNotice({ kind: 'error', text: errorGuide('读取或保存前情', error, '正文与已保存的稿件没有改动', '请稍后再试') })

      const refresh = async (chapterOverride) => {
        try {
          const cid = chapterOverride || memoryChapterId || selectedChapterId || undefined
          const [mem, batch, log] = await Promise.all([
            call('getMemory', { workId, chapterId: cid }),
            call('getBatch', { workId, fullWorkingMemory: true }).catch(() => null),
            call('getContextLog', { workId }).catch(() => ({ entries: [] })),
          ])
          setData(mem)
          setBatchState(batch)
          setContextLog(log?.entries || [])
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setLoading(false) }
      }

      useEffect(() => {
        setMemoryChapterId(selectedChapterId || chapters?.[0]?.id || '')
        setEditTarget('formal')
        setContextPreview(null)
        setNotice(null)
        const first = selectedChapterId || chapters?.[0]?.id || ''
        setBatchForm(prev => ({ ...prev, startChapterId: prev.startChapterId || first, endChapterId: prev.endChapterId || (chapters?.[chapters.length - 1]?.id || first) }))
      }, [workId])
      useEffect(() => {
        if (!memoryChapterId) return
        setEditTarget('formal')
        setContextPreview(null)
        refresh(memoryChapterId)
      }, [workId, memoryChapterId])

      const batch = batchState?.batch || null
      const batchStatus = batch?.status || ''
      const workingRecord = batch?.workingMemoryEntries?.[memoryChapterId] || null
      const workingAvailable = Boolean(workingRecord) && batchStatus !== 'accepted'
      const useWorking = editTarget === 'working' && workingAvailable
      const activeRecord = useWorking ? workingRecord : (data?.selected || null)
      const activeKey = `${memoryChapterId}|${useWorking ? 'working' : 'formal'}|${activeRecord?.updatedAt || ''}|${activeRecord?.versionId || ''}|${activeRecord?.authorEdited ? 'e' : 'a'}`
      useEffect(() => {
        if (draftKeyRef.current === activeKey) return
        draftKeyRef.current = activeKey
        setDraft(memoryDraftFromRecord(activeRecord))
      }, [activeKey])

      useEffect(() => {
        if (!['running', 'queued', 'paused'].includes(batchStatus)) return undefined
        let cancelled = false
        const tick = async () => {
          try {
            const next = await call('getBatch', { workId, fullWorkingMemory: true })
            if (cancelled) return
            setBatchState(next)
            if (next?.batch?.status !== 'paused') {
              const mem = await call('getMemory', { workId, chapterId: memoryChapterId || undefined })
              if (!cancelled) setData(mem)
            }
          } catch {}
        }
        const timer = setInterval(tick, 1800)
        if (batchStatus === 'running' || batchStatus === 'queued') tick()
        return () => { cancelled = true; clearInterval(timer) }
      }, [batchStatus, workId, memoryChapterId])

      const saveCorrection = async () => {
        if (!memoryChapterId) return
        if (useWorking && ['running', 'queued'].includes(batchStatus)) { showNotice('error', '批次正在运行，请先暂停，再纠正这批草稿的临时前情。'); return }
        setBusy(true); setNotice(null)
        try {
          const patch = memoryDraftPatch(draft)
          const result = await call('updateMemory', {
            workId, chapterId: memoryChapterId, ...patch,
            ...(useWorking ? { batchId: batch.batchId } : {}),
          })
          setNotice({ kind: 'success', text: useWorking ? '已纠正这批草稿的临时前情（未确认，不改正式前情）。后文若已生成会收到复核提醒。' : '已保存作者纠正；正式前情已更新，后续生成会优先使用。' })
          draftKeyRef.current = ''
          await refresh(memoryChapterId)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const confirmRecord = async () => {
        if (!memoryChapterId) return
        setBusy(true); setNotice(null)
        try {
          await call('updateMemory', { workId, chapterId: memoryChapterId, confirmed: true, clearRecheck: true, ...(useWorking ? { batchId: batch.batchId } : {}) })
          showNotice('success', useWorking ? '已标记这批草稿的临时前情为已核对。' : '已把这条正式前情标记为作者已核对，并清除核对提醒。')
          draftKeyRef.current = ''
          await refresh(memoryChapterId)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const reextract = async () => {
        if (!memoryChapterId) return
        setBusy(true); setNotice(null)
        try {
          const result = await call('maintainMemory', { workId, chapterId: memoryChapterId, force: true })
          const row = (result.results || [])[0]
          if (row?.status === 'done') showNotice('success', `已按当前选中正文重新整理 ${memoryChapterId} 的正式前情。`)
          else if (row?.status === 'failed') showNotice('error', `前情整理失败：${row.error?.message || '未知错误'}。正文仍可读，可重试或手动补充。`)
          else if (row?.status === 'current-author-edited') showNotice('info', '这条前情有作者纠正，同一版本下已保留你的纠正，没有被自动覆盖。')
          else showNotice('info', `前情状态：${row?.status || '未知'}`)
          draftKeyRef.current = ''
          await refresh(memoryChapterId)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const previewContext = async () => {
        if (!memoryChapterId) return
        setBusy(true); setNotice(null)
        try {
          const result = await call('getContextPreview', { workId, chapterId: memoryChapterId })
          setContextPreview(result)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const startBatch = async () => {
        const ordered = chapters || []
        const startIndex = ordered.findIndex(item => item.id === batchForm.startChapterId)
        const endIndex = ordered.findIndex(item => item.id === batchForm.endChapterId)
        if (startIndex < 0 || endIndex < 0) { showNotice('error', '请选择起始和结束章节。'); return }
        if (endIndex < startIndex) { showNotice('error', '结束章节不能早于起始章节。'); return }
        setBusy(true); setNotice(null)
        try {
          const chapterIds = ordered.slice(startIndex, endIndex + 1).map(item => item.id)
          const result = await call('startBatch', {
            workId, chapterIds,
            targetChars: Math.round(Number(batchForm.targetChars) || 1500),
            instruction: batchForm.instruction || '',
            autoReview: batchForm.autoReview === true,
            reviewInstructions: batchForm.reviewInstructions || '',
          })
          setBatchState(result)
          showNotice('info', `批量任务已开始：${chapterIds[0]}–${chapterIds[chapterIds.length - 1]}（${chapterIds.length} 章）。已确认范围就是上限；每章写完即时保存，可随时暂停。`)
          await refresh(memoryChapterId)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }
      const batchAction = async (action, extra = {}) => {
        if (!batch) return
        setBusy(true); setNotice(null)
        try {
          const result = await call('batchControl', { workId, batchId: batch.batchId, action, ...extra })
          if (result?.batch) setBatchState(result)
          if (action === 'pause') showNotice('info', result.batch?.pauseReason?.message || '已请求暂停；已完成章和当前残稿保留。')
          else if (action === 'resume') showNotice('info', '已恢复连续生成：已完成章节不会重写，将从当前章当前步骤继续。')
          else if (action === 'retry') showNotice('info', '已重试当前失败的步骤。')
          else if (action === 'continue') showNotice('info', '已按作者选择继续。')
          else if (action === 'skip') showNotice('info', '已按作者选择跳过；已生成的正文仍保留。')
          else if (action === 'end') showNotice('info', '本批连续生成已结束；已生成章节与残稿保留，可稍后显式恢复。')
          else if (action === 'accept') {
            const acceptance = result?.batch?.acceptance
            showNotice(acceptance?.failed ? 'warn' : 'success', acceptance?.failed
              ? `批次已由作者确认，但 ${acceptance.failed} 章正式前情未完成（正文仍可读）。可在本页对该章“重新整理正式前情”或手动补充。`
              : '批次已由作者确认这批章节，正式前情已按各章当前选中的正文版本更新。')
          } else if (action === 'regenerate') showNotice('info', '已重写指定章；旧版本仍保留，后文只标记待复核，不会删除。')
          await refresh(memoryChapterId)
        } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') } finally { setBusy(false) }
      }

      if (loading && !data) return h('div', { className: 'nw-card' }, h('div', { className: 'nw-muted' }, '正在读取前情、伏笔与连续写作记录…'))

      const chapterOptions = chapters || []
      const lastBatchChapter = batch?.chapters?.[batch?.cursor?.chapterId] || null
      const failedChapter = batch?.pauseReason?.chapterId
        ? batch.chapters?.find(item => item.chapterId === batch.pauseReason.chapterId)
        : null
      const failedStep = batch?.pauseReason?.step || failedChapter?.error?.step || ''
      const currentChapterIdForFail = batch?.pauseReason?.chapterId || batch?.cursor?.chapterId || failedChapter?.chapterId || ''
      const lastUsed = contextLog.find(entry => entry.chapterId === memoryChapterId) || null
      const activeChapterData = data?.chapters?.find(item => item.chapterId === memoryChapterId) || null
      const formalRecordExists = Boolean(data?.selected)
      const canAccept = batch && ['done', 'paused', 'cancelled'].includes(batchStatus)
      const showBatchForm = !batch || ['accepted'].includes(batchStatus)

      const renderBatch = () => {
        if (!batch) return h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '批量创作'),
          h('div', { className: 'nw-muted nw-small' }, '只会在作者正式章纲已确认、且已用 nw_approve_chapters 批准的连续范围内生成；范围就是上限。每章写完即时保存并在本批独立临时前情中交接，未确认不会改正式前情。已完成章节不会重复生成。'))
        const pausedStep = batch.pauseReason?.step || ''
        const pauseChapter = batch.pauseReason?.chapterId || ''
        return h('div', { className: 'nw-card', 'aria-live': 'polite' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, `批量创作 · ${batch.batchId}`),
            h('span', { className: `nw-tag ${batchStatus === 'accepted' || batchStatus === 'done' ? 'nw-tag-accent' : batchStatus === 'awaiting-choice' ? 'nw-tag-error' : ''}` }, BATCH_STATUS_TEXT[batchStatus] || batchStatus)),
          h('div', { className: 'nw-muted nw-small' }, `范围 ${batch.range.startChapterId}–${batch.range.endChapterId}（共 ${batch.range.chapterIds.length} 章，上限）；${batch.settings.autoReview ? '已开启可选审稿修订' : '未开启审稿'}；每章约 ${batch.settings.targetChars} 字`),
          h('div', { className: 'nw-progress', role: 'progressbar', 'aria-label': '批量进度', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(((batch.progress.done + batch.progress.skipped) / Math.max(1, batch.progress.total)) * 100) },
            h('div', { className: 'nw-progress-fill', style: { width: `${Math.round(((batch.progress.done + batch.progress.skipped) / Math.max(1, batch.progress.total)) * 100)}%` } })),
          h('div', { className: 'nw-muted nw-small' }, `已完成 ${batch.progress.done} · 跳过 ${batch.progress.skipped} · 失败待处理 ${batch.progress.failed} · 剩余 ${batch.progress.remaining}${batch.cursor ? ` · 当前 ${batch.cursor.chapterId} / ${batch.cursor.step}` : ''}${batch.acceptedAt ? ` · 确认于 ${fmtTime(batch.acceptedAt)}` : ''}`),
          batch.pauseReason ? h('div', { className: `nw-alert ${batch.pauseReason.kind === 'error' ? 'nw-alert-error' : 'nw-alert-warn'}`, role: batch.pauseReason.kind === 'error' ? 'alert' : 'status' },
            h('div', null, batch.pauseReason.message || ''),
            batch.pauseReason.kind === 'error' ? h('div', { className: 'nw-small', style: { marginTop: 4 } }, '已生成章仍可阅读；当前残稿（如有）已保存为新版本并选中。可先到“正文创作”编辑残稿并保存成完整新版本，再回来点“编辑后继续”。') : null,
            batch.pauseReason.kind === 'author' ? h('div', { className: 'nw-row', style: { marginTop: 6 } },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => batchAction('resume') }, '恢复'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => { if (window.confirm('结束本次连续生成？已生成章节与残稿都会保留，之后仍可显式恢复。')) batchAction('end') } }, '结束批次')) : null) : null,
          batchStatus === 'awaiting-choice' ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => batchAction('retry', { chapterId: currentChapterIdForFail, step: failedStep }) }, `重试当前${failedStep === 'write' ? '章 / 生成' : failedStep === 'review' ? '审稿步骤' : '前情整理'}`),
            failedStep !== 'write' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => batchAction('continue', { chapterId: currentChapterIdForFail, step: failedStep }) }, failedStep === 'memory' ? '跳过前情整理并继续' : '保留原稿并继续') : null,
            failedStep === 'write' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => batchAction('continue', { chapterId: currentChapterIdForFail, step: 'write' }) }, '编辑后继续（采用当前完整稿）') : null,
            failedStep !== 'write' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => batchAction('skip', { chapterId: currentChapterIdForFail, step: failedStep, target: 'step' }) }, '明确跳过此步骤') : null,
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { if (window.confirm(`明确跳过 ${currentChapterIdForFail} 整章？已写出的正文/残稿仍会保留，不会删除。`)) batchAction('skip', { chapterId: currentChapterIdForFail, step: failedStep || 'write', target: 'chapter' }) } }, '跳过本章'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => batchAction('end') }, '结束批次')) : null,
          ['running', 'queued'].includes(batchStatus) ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => batchAction('pause') }, '暂停连续生成'),
            h('span', { className: 'nw-muted nw-small' }, '暂停会停止当前模型调用；已完成章与当前章残稿保留。')) : null,
          batchStatus === 'paused' ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => batchAction('resume') }, '恢复'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', disabled: busy, onClick: () => { if (window.confirm('结束本次连续生成？已生成章节与残稿都会保留，之后仍可显式恢复。')) batchAction('end') } }, '结束批次')) : null,
          batchStatus === 'cancelled' ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => batchAction('resume') }, '显式恢复（已完成章不重写）')) : null,
          canAccept ? h('div', { className: 'nw-alert nw-alert-info' },
            h('div', { className: 'nw-section-title' }, '作者确认这批章节'),
            h('div', { className: 'nw-muted nw-small' }, '确认后把这批草稿的临时前情按各章当前选中的正文版本并入正式前情；如果作者已为某章另选旧稿/新稿，会按选中的版本重新整理。不要求逐章重新批准。'),
            h('div', { className: 'nw-row' },
              h('input', { className: 'nw-input', style: { flex: '1 1 160px' }, placeholder: '确认说明（可空）', value: acceptNote, onChange: e => setAcceptNote(e.target.value), disabled: busy }),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => batchAction('accept', { note: acceptNote }) }, '作者确认这批章节'))) : null,
          h('div', { className: 'nw-list' }, (batch.chapters || []).map(item => h('div', { key: item.chapterId, className: 'nw-item' },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-item-title' }, `${item.chapterId} · ${item.title || ''}`),
              h('span', { className: `nw-tag ${item.status === 'done' ? 'nw-tag-accent' : item.status === 'failed' ? 'nw-tag-error' : ''}` }, BATCH_STEP_TEXT[item.status] || item.status)),
            h('div', { className: 'nw-muted nw-small' }, `写作：${BATCH_STEP_TEXT[item.writeStatus] || item.writeStatus} · 审稿：${BATCH_STEP_TEXT[item.reviewStatus] || item.reviewStatus} · 前情整理：${BATCH_STEP_TEXT[item.memoryStatus] || item.memoryStatus}${item.finalVersionId ? ` · 当前采用 ${item.finalVersionId}` : ''}${item.jobId ? ` · 任务 ${item.jobId}` : ''}`),
            item.note ? h('div', { className: 'nw-small' }, item.note) : null,
            item.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' },
              h('div', null, `${item.error.step === 'write' ? '正文生成' : item.error.step === 'review' ? '审稿修订' : item.error.step === 'memory' ? '前情整理' : item.error.step}失败：${item.error.message || '未知错误'}`),
              h('div', { className: 'nw-small' }, item.error.partialVersionId ? `已输出残稿已保存为 ${item.error.partialVersionId}，可在“正文创作”阅读/编辑；旧稿保留。` : '本次失败没有产生新残稿；已有正文不受影响。')) : null,
            item.review ? h('div', { className: 'nw-muted nw-small' }, `审稿：${item.review.revised ? `已另存修订稿 ${item.review.savedVersionId}（审前版本保留）` : '未保存修订稿，保留原正文'}${item.review.issues?.length ? `；问题 ${item.review.issues.length} 条` : ''}${item.review.revisedRejected ? `；${item.review.revisedRejected}` : ''}`) : null,
            item.workingSummary ? h('div', { className: 'nw-muted nw-small' }, `这批草稿的临时前情摘要：${item.workingSummary.slice(0, 160)}${item.workingSummary.length > 160 ? '…' : ''}${item.workingNeedsRecheck ? '（前章改动后待复核）' : ''}`) : null,
            item.context ? h(ContextUsage, { context: item.context, title: '本章实际参考的前情 / 关键资料' }) : null,
            h('div', { className: 'nw-row' },
              item.finalVersionId || item.versionId ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => onOpenChapter && onOpenChapter(item.chapterId) }, '在正文创作中查看') : null,
              item.status === 'done' && !['accepted', 'running', 'queued'].includes(batchStatus) ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { if (window.confirm(`重新生成 ${item.chapterId}？旧版本会保留，后文只标记待复核，不会删除。`)) batchAction('regenerate', { chapterId: item.chapterId }) } }, '重新生成本章') : null)))))
      }

      return h('div', { className: 'nw-list' },
        h(Notice, { notice, onDismiss: () => setNotice(null) }),
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '前情、伏笔与连续写作'),
            h('span', { className: 'nw-muted nw-small' }, `${workTitle} · ${chapterOptions.length} 章`)),
          h('div', { className: 'nw-muted nw-small' }, '正文保存后会自动整理前情；每条事实带章节、版本与可核验的原文引句。重大设定或主线变更只会进入“故事规划”的待确认修改，不自动覆盖正式资料。')),
        (data?.reminders || []).length > 0 ? h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, `需要你留意的提醒（${data.reminders.length}）`),
          h('div', { className: 'nw-list' }, data.reminders.slice(0, 12).map((item, index) => h('div', { key: `${item.kind}-${item.chapterId}-${index}`, className: `nw-alert ${item.kind === 'memory-failed' ? 'nw-alert-error' : 'nw-alert-warn'}` },
            h('div', null, `${item.chapterId} · ${item.title || ''}`),
            h('div', { className: 'nw-small' }, item.message || ''),
            h('div', { className: 'nw-row', style: { marginTop: 5 } },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { setMemoryChapterId(item.chapterId); setEditTarget('formal') } }, '查看/纠正这条前情'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => onOpenChapter && onOpenChapter(item.chapterId) }, '查看正文')))))) : null,
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row' },
            field('查看本章前情', h('select', { className: 'nw-select', value: memoryChapterId, disabled: busy, onChange: e => { setMemoryChapterId(e.target.value); setEditTarget('formal') } },
              chapterOptions.map(item => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.title}${item.versionCount ? ` · ${item.versionCount} 版` : ''}${item.hasOriginal ? ' · 原文' : ''}`)))),
            h('div', { style: { alignSelf: 'flex-end', display: 'flex', gap: 6, flexWrap: 'wrap' } },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || !memoryChapterId, onClick: previewContext }, '查看 AI 这次参考了什么'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || !memoryChapterId, onClick: reextract }, '按当前正文重新整理前情'))),
          h('div', { className: 'nw-muted nw-small' }, '正式前情来自当前选中的正文版本；前章改动后会为后文章节标“待复核”，只提醒不删除后文。重新整理同一版本时会保留作者的纠正。'),
          contextPreview ? h('div', { className: 'nw-card', style: { background: 'var(--dsw-alias-bg-base)' } },
            h('div', { className: 'nw-row-between' },
              h('div', { className: 'nw-section-title' }, `写作AI 这次参考了什么 · ${contextPreview.preview?.chapterId || memoryChapterId}`),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => setContextPreview(null) }, '关闭')),
            h(ContextUsage, { context: contextPreview.preview, title: 'AI 这次会参考的资料（固定资料 + 少量相关旧章）' }),
            contextPreview.lastUsedForChapter ? h('div', { className: 'nw-muted nw-small' }, `上次实际生成（任务 ${contextPreview.lastUsedForChapter.jobId || '试写'}）也记录了资料清单，可在下方“上次实际使用”查看。`) : null,
            h('details', null,
              h('summary', { style: { cursor: 'pointer', fontSize: 12 } }, `详情（发给 AI 的完整参考资料，${contextPreview.promptChars || contextPreview.prompt?.length || 0} 字）`),
              h('pre', { className: 'nw-pre nw-prebox', style: { marginTop: 6 } }, contextPreview.prompt || ''))) : null,
          lastUsed ? h(ContextUsage, { context: lastUsed, title: `上次实际生成用到的资料（${lastUsed.jobId || '试写'} · ${lastUsed.at || ''}）` }) : h('div', { className: 'nw-muted nw-small' }, '这一章还没有“上次实际生成”的参考记录。')),
        renderBatch(),
        !batch || batch.status === 'accepted' ? h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, batch?.status === 'accepted' ? '开始新的一批（上一批已确认）' : '开始批量创作'),
          h('div', { className: 'nw-muted nw-small' }, '范围必须连续且每章都已有正式章纲和作者批准（在“故事规划”页批准/查看）；不满足会被拒绝，不会越界，也不会把未批准章当作已批准。'),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 140px' } }, field('起始章节', h('select', { className: 'nw-select', value: batchForm.startChapterId, disabled: busy, onChange: e => setBatchForm(prev => ({ ...prev, startChapterId: e.target.value })) },
              chapterOptions.map(item => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.title}`))))),
            h('div', { style: { flex: '1 1 140px' } }, field('结束章节（含）', h('select', { className: 'nw-select', value: batchForm.endChapterId, disabled: busy, onChange: e => setBatchForm(prev => ({ ...prev, endChapterId: e.target.value })) },
              chapterOptions.map(item => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.title}`)))))),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '0 1 130px' } }, field('每章目标字数', h('input', { className: 'nw-input', type: 'number', min: 300, max: 6000, value: batchForm.targetChars, disabled: busy, onChange: e => setBatchForm(prev => ({ ...prev, targetChars: e.target.value })) }))),
            h('label', { className: 'nw-checkrow', style: { alignSelf: 'flex-end', paddingBottom: 4 } },
              h('input', { type: 'checkbox', checked: batchForm.autoReview, disabled: busy, onChange: e => setBatchForm(prev => ({ ...prev, autoReview: e.target.checked })) }),
              h('span', null, '可选审稿：每章写完用 审稿模型审读，并另存局部修订稿为新版本（旧稿保留；失败会停下等你选择）'))),
          field('本批统一补充要求（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: batchForm.instruction, disabled: busy, placeholder: '作者本次要求优先于检索到的写法；每章仍按各自章纲推进。', onChange: e => setBatchForm(prev => ({ ...prev, instruction: e.target.value })) })),
          batchForm.autoReview ? field('审稿/修订补充要求（可空）', h('input', { className: 'nw-input', value: batchForm.reviewInstructions, disabled: busy, placeholder: '例如：只收紧重复表达，不改情节和人物口吻。', onChange: e => setBatchForm(prev => ({ ...prev, reviewInstructions: e.target.value })) })) : null,
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !batchForm.startChapterId || !batchForm.endChapterId, onClick: startBatch }, '开始批量创作'),
            h('span', { className: 'nw-muted nw-small' }, '仅作者明确要求批量时使用；无需逐章重新批准，最终由作者确认。默认没有审稿。'))) : null,
        (data?.pendingCanonProposals || []).length > 0 ? h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '前情发现的待确认的修改'),
          h('div', { className: 'nw-muted nw-small' }, '这些只是修改建议，正式世界观、人物与总纲没有被覆盖。请到“故事规划”页查看理由并决定采用或拒绝；如同意修改，请明确要改的正式字段。'),
          h('div', { className: 'nw-list' }, data.pendingCanonProposals.map(item => h('div', { key: item.id, className: 'nw-item' },
            h('div', { className: 'nw-item-title' }, item.title),
            h('div', { className: 'nw-muted nw-small' }, item.summary || ''))))) : null,
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, `本章前情 · ${memoryChapterId || '未选择'}`),
            h('div', { className: 'nw-row' },
              activeChapterData?.currentVersion ? h('span', { className: 'nw-tag' }, `当前正文 ${activeChapterData.currentVersion}`) : null,
              activeRecord ? h('span', { className: `nw-tag ${activeRecord.status === 'failed' ? 'nw-tag-error' : activeRecord.status === 'done' ? 'nw-tag-accent' : ''}` }, MEMORY_RECORD_STATUS[activeRecord.status] || activeRecord.status) : h('span', { className: 'nw-tag' }, '还没有整理前情'))),
          workingAvailable ? h('div', { className: 'nw-row' },
            h('span', { className: 'nw-label' }, '纠正对象'),
            h('button', { type: 'button', className: 'nw-chip', 'aria-pressed': editTarget === 'formal', disabled: busy, onClick: () => setEditTarget('formal') }, '正式前情'),
            h('button', { type: 'button', className: 'nw-chip', 'aria-pressed': editTarget === 'working', disabled: busy, onClick: () => setEditTarget('working') }, '这批草稿的临时前情（未确认）')) : null,
          activeRecord ? h('div', { className: 'nw-muted nw-small' },
            `来源版本 ${activeRecord.versionId || '无'}${activeRecord.versionKind ? `（${activeRecord.versionKind}）` : ''} · 提取于 ${fmtTime(activeRecord.extractedAt)}${activeRecord.authorEdited ? ' · 有作者纠正' : ''}${activeRecord.confirmed ? ' · 作者已核对' : ''}${activeRecord.needsRecheck ? ' · 待复核' : ''}${activeRecord.staleReason ? `：${activeRecord.staleReason}` : ''}`) : null,
          activeRecord?.status === 'failed' ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' },
            h('div', null, `前情整理未完成：${activeRecord.error?.message || '未知错误'}`),
            h('div', { className: 'nw-small' }, '正文与正文版本已保留。可点上方“按当前正文重新整理前情”重试，或在下面手动填写摘要/事实后保存纠正。')) : null,
          !workingAvailable && editTarget === 'working' ? h('div', { className: 'nw-alert nw-alert-warn' }, '这批草稿的临时前情里没有这一章的记录；已切回查看正式前情。') : null,
          h('div', { className: 'nw-list' },
            field('章节摘要', h('textarea', { className: 'nw-textarea', rows: 4, value: draft.summary, disabled: busy, placeholder: '客观写清本章实际发生了什么与结果；作者可直接纠正。', onChange: e => setDraft(prev => ({ ...prev, summary: e.target.value })) })),
            MEMORY_UI_SECTIONS.map(([key, label, hint]) => field(`${label}（每行一条）`, h('textarea', {
              className: 'nw-textarea', rows: key === 'characters' || key === 'events' ? 3 : 2, value: draft[key] || '', disabled: busy,
              placeholder: hint, onChange: e => setDraft(prev => ({ ...prev, [key]: e.target.value })),
            })))),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !memoryChapterId, onClick: saveCorrection }, useWorking ? '保存为这批草稿的临时前情纠正' : '保存作者纠正'),
            h('button', { type: 'button', className: 'nw-btn', disabled: busy || !activeRecord, onClick: confirmRecord }, '标记为已核对'),
            h('span', { className: 'nw-muted nw-small' }, useWorking ? '未确认批次的临时前情会用于后续章节；不会立即改正式前情。' : '保存后会重新读取前情并清除待复核标记。')),
          h(MemoryRecordSources, { record: activeRecord })),
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '全部本章前情一览'),
          (data?.chapters || []).length === 0 ? h('div', { className: 'nw-muted nw-small' }, '还没有章节。') : h('div', { className: 'nw-list' },
            data.chapters.map(item => h('div', { key: item.chapterId, className: 'nw-item nw-item-clickable', role: 'button', tabIndex: 0, onClick: () => { setMemoryChapterId(item.chapterId); setEditTarget('formal') }, onKeyDown: e => { if (e.key === 'Enter') { setMemoryChapterId(item.chapterId); setEditTarget('formal') } } },
              h('div', { className: 'nw-row-between' },
                h('div', { className: 'nw-item-title' }, `${item.chapterId} · ${item.title || ''}`),
                h('div', { className: 'nw-row' },
                  item.currentVersion && item.versionId && item.versionId !== item.currentVersion ? h('span', { className: 'nw-tag nw-tag-accent' }, '版本不一致') : null,
                  item.needsRecheck ? h('span', { className: 'nw-tag nw-tag-accent' }, '待复核') : null,
                  h('span', { className: `nw-tag ${item.status === 'failed' ? 'nw-tag-error' : item.status === 'done' ? 'nw-tag-accent' : ''}` }, MEMORY_RECORD_STATUS[item.status] || item.status || '还没有整理前情'))),
              h('div', { className: 'nw-muted nw-small' }, item.summary ? `${item.summary.slice(0, 130)}${item.summary.length > 130 ? '…' : ''}` : '尚无摘要；可在正文保存后自动提取，或用工具/上方按钮维护。'),
              (item.counts && Object.values(item.counts).some(value => value > 0)) ? h('div', { className: 'nw-muted nw-small' }, `事件 ${item.counts.events || 0} · 人物 ${item.counts.characters || 0} · 时间线 ${item.counts.timeline || 0} · 世界事实 ${item.counts.worldFacts || 0} · 伏笔 ${item.counts.foreshadowing || 0} · 揭晓 ${item.counts.reveals || 0} · 未解决 ${item.counts.unresolved || 0}`) : null)))))
    }

    // ---------- Stage 05: quality, review, versions, feedback, legacy import ----------

    const QUALITY_SOURCE_TEXT = { renwei: 'Renwei 局部诊断', 'oh-story': 'Oh Story 重复/退化', style: '文风特点对照' }
    const FEEDBACK_ACTOR_TEXT = { author: '作者', ai: 'AI 改稿' }
    const FEEDBACK_DECISION_TEXT = { accepted: '已采用', rejected: '已退回', pending: '待作者处理', neutral: '未置评' }
    const FEEDBACK_CLASS_TEXT = { 'fact-correction': '事实修正', preference: '长期偏好', unclassified: '未分类' }

    function splitQuotesInput(value) {
      return String(value || '').split(/\n+/).map(item => item.trim()).filter(item => item.length >= 2)
    }
    function parseParagraphInput(value) {
      return String(value || '').split(/[,，\s]+/).map(item => Number(item)).filter(item => Number.isInteger(item) && item > 0)
    }
    function diffLineStyle(type) {
      if (type === 'delete') return { padding: '3px 6px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', borderLeft: '3px solid #dc2626', background: 'rgba(220,38,38,.08)', marginBottom: 3 }
      if (type === 'insert') return { padding: '3px 6px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', borderLeft: '3px solid #16a34a', background: 'rgba(22,163,74,.08)', marginBottom: 3 }
      return { padding: '2px 6px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--dsw-alias-label-secondary)', marginBottom: 2 }
    }

    function QualityPanel({ call, workId, chapters, chapterId, onChapterChange, onReload, onRewrite, setNotice }) {
      const [result, setResult] = useState(null)
      const [settings, setSettings] = useState(null)
      const [loading, setLoading] = useState(false)
      const [running, setRunning] = useState(false)
      const [job, setJob] = useState(null)
      const [jobs, setJobs] = useState([])
      const [action, setAction] = useState('review')
      const [rounds, setRounds] = useState(1)
      const [instructions, setInstructions] = useState('')
      const [preserveText, setPreserveText] = useState('')
      const [targetText, setTargetText] = useState('')
      const [showIgnored, setShowIgnored] = useState(false)
      const [busy, setBusy] = useState(false)
      const active = Boolean(job && ['queued', 'running'].includes(job.status))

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
      useEffect(() => { setResult(null); setJob(null); setJobs([]); loadChecks(); loadJobs() }, [chapterId, workId])
      useEffect(() => {
        if (!job || !job.jobId || !['queued', 'running'].includes(job.status)) return undefined
        let cancelled = false
        const tick = async () => {
          try {
            const res = await call('getReview', { workId, jobId: job.jobId })
            if (cancelled) return
            setJob(res.job)
            if (!['queued', 'running'].includes(res.job.status)) {
              if (res.job.status === 'done') {
                setNotice('success', res.job.savedVersionIds?.length
                  ? `审稿/改稿完成，已保存 ${res.job.savedVersionIds.join('、')}；初稿与中间版本保留。`
                  : '审稿完成，没有保存新的修订版本。')
              } else if (res.job.status === 'cancelled') {
                setNotice('info', '已停止；已保存的版本与初稿都保留。')
              } else {
                setNotice('error', `审稿/改稿失败：${res.job.error?.message || '未知错误'}。正文仍可阅读与编辑。`)
              }
              if ((res.job.savedVersionIds || []).length > 0 && onReload) await onReload(res.job.latestVersionId)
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
          const payload = {
            workId, chapterId, action, rounds: Number(rounds) || 1, instructions,
            preserveQuotes: splitQuotesInput(preserveText), targetParagraphs: parseParagraphInput(targetText),
          }
          const res = await call('startReview', payload)
          setJob(res.job)
          setNotice('info', action === 'review' ? '已开始只审不改。' : `已开始审读并改稿（最多 ${payload.rounds} 轮）。可随时停止，已保存的版本保留。`)
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const stopReview = async () => {
        try { const res = await call('stopReview', { workId, jobId: job?.jobId }); setJob(res.job); setNotice('info', '已请求停止。') }
        catch (error) { setNotice('error', messageOf(error)) }
      }
      const rewrite = async () => {
        if (!onRewrite) return
        setBusy(true)
        try { await onRewrite(chapterId, instructions) } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }

      const findings = result?.findings || []
      const visible = findings.filter(item => !item.ignored)
      const ignored = findings.filter(item => item.ignored)
      const renderFinding = item => h('div', { key: item.id, className: 'nw-card nw-card-flat', style: { padding: '7px 8px', gap: 4, border: '1px solid var(--dsw-alias-border-l1)' } },
        h('div', { className: 'nw-row' },
          h('span', { className: 'nw-tag' }, QUALITY_SOURCE_TEXT[item.source] || item.source),
          h('span', { className: 'nw-tag' }, item.objective ? '客观问题' : '风格偏好线索'),
          h('span', { className: 'nw-tag' }, item.severity || ''),
          item.line ? h('span', { className: 'nw-muted nw-small' }, `第 ${item.line} 行${item.paragraph ? ` · 第 ${item.paragraph} 段` : ''}${item.offset >= 0 ? ` · 偏移 ${item.offset}` : ''}`) : null),
        h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, `「${item.quote || '（无引句）'}」`),
        h('div', { className: 'nw-small' }, `建议：${item.suggestion || '按本章语境人工判断。'}`),
        h('div', { className: 'nw-row' },
          h('span', { className: 'nw-muted nw-small' }, `${item.ruleId}${item.ignoredReason ? ` · ${item.ignoredReason}` : ''}`),
          h('span', { className: 'nw-spacer' }),
          item.ignored
            ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => manageCheck('unignore', { ruleId: item.ruleId, source: item.source, quote: item.quote }) }, '取消忽略')
            : h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', title: '只忽略这一条线索', onClick: () => manageCheck('ignore', { ruleId: item.ruleId, source: item.source, quote: item.quote }) }, '忽略此条'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', title: '按本书把该规则整体标记为例外', onClick: () => manageCheck('exception', { ruleId: item.ruleId, note: '作者标记：本书的刻意用法' }) }, '本书例外'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => manageCheck('disableRule', { ruleId: item.ruleId }) }, '停用规则'))))

      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '本地客观检查（不调用模型，不改正文）'),
          h('div', { className: 'nw-muted nw-small' }, 'Renwei 局部诊断 + Oh Story 重复/退化/元信息检查 + Renwei 文风特点与原书基线对照。检查线索仅是改稿线索，不是 AI 率或质量好坏的证明；请区分“客观问题”和“风格偏好线索”。'),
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
            result ? h('span', { className: 'nw-muted nw-small' }, `检查于 ${fmtTime(result.at)} · ${result.chars} 字`) : h('span', { className: 'nw-muted nw-small' }, '尚未检查当前稿。点上方“检查当前选中稿”即可开始，不会改动正文。'))),
        result ? h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('span', { className: 'nw-section-title' }, `检查结果：${visible.length} 条可见线索`),
            h('span', { className: 'nw-muted nw-small' }, `已忽略/例外 ${ignored.length} 条 · 客观问题 ${result.summary.objective} · 风格偏好 ${result.summary.preference}`)),
          result.styleDrift ? h('div', { className: 'nw-muted nw-small' }, result.styleDrift.available
            ? `文风特点对照：${result.styleDrift.offCount ? `与原书基线有 ${result.styleDrift.offCount} 项指标偏离（${(result.styleDrift.offLabels || []).join('、')}）` : '与基线相比没有指标超出阈值'}。${result.styleDrift.note || ''}`
            : (result.styleDrift.note || '文风特点对照不可用。')) : null,
          visible.length === 0 ? h('div', { className: 'nw-muted nw-small' }, '没有未忽略的规则命中。零命中不代表没有其他文学问题。') : visible.map(renderFinding),
          ignored.length > 0 ? h('details', null,
            h('summary', { className: 'nw-muted nw-small', style: { cursor: 'pointer' } }, `已忽略 / 例外 / 关闭的线索（${ignored.length} 条）`),
            ignored.map(renderFinding)) : null,
          h('div', { className: 'nw-muted nw-small' }, result.disclaimer || '')) : null,
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '审稿与有限轮改稿（审稿模型，真实调用模型）'),
          h('div', { className: 'nw-muted nw-small' }, '只审不改不会改正文。改稿每轮把修订另存为新的一稿（旧稿保留）并选中，初稿与中间版本全部保留；审读失败/停止不影响阅读、手动保存或继续写作。'),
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
          job ? h('div', { className: 'nw-card nw-card-flat', style: { gap: 4, border: '1px solid var(--dsw-alias-border-l1)' } },
            h('div', { className: 'nw-row' },
              h('span', { className: 'nw-tag' }, job.action === 'review' ? '审稿' : '改稿'),
              h('span', { className: 'nw-tag nw-tag-accent' }, job.status === 'done' ? '完成' : job.status === 'running' ? '进行中' : job.status === 'cancelled' ? '已停止' : job.status === 'failed' ? '失败' : job.status),
              h('span', { className: 'nw-muted nw-small' }, `第 ${job.currentRound || 0}/${job.rounds || 1} 轮 · 起始版本 ${job.startVersionId || '当前稿'}${job.savedVersionIds?.length ? ` · 已保存 ${job.savedVersionIds.join('、')}` : ''}`)),
            job.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, job.error.message || '审稿失败') : null,
            job.lastRejectedReason ? h('div', { className: 'nw-alert nw-alert-warn' }, `最近一轮修订未采用：${job.lastRejectedReason}`) : null,
            (job.roundsHistory || []).slice().reverse().map(round => h('div', { key: round.round, className: 'nw-small' },
              h('div', { className: 'nw-row' }, h('span', { className: 'nw-tag' }, `第 ${round.round} 轮`), h('span', { className: 'nw-muted nw-small' }, `${round.status}${round.savedVersionId ? ` · 保存为 ${round.savedVersionId}` : ''}${round.rejectedReason ? ` · ${round.rejectedReason}` : ''}`)),
              (round.issues || []).map((issue, index) => h('div', { key: index, className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } },
                `· [${issue.dimension}] 「${issue.quote || '（无引句）'}」${issue.quoteVerified ? '' : '（引句未能在原文核到）'}：${issue.problem || ''}${issue.suggestion ? ` 建议：${issue.suggestion}` : ''}`)))),
          ) : null,
          (job?.savedVersionIds || []).length > 0 ? h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => onReload && onReload(job.latestVersionId) }, '读取最新修订稿'),
            h('span', { className: 'nw-muted nw-small' }, '可在“版本与快照”对照改前改后、采用或回退；旧版本不会被覆盖。')) : null),
        jobs.length > 0 ? h('details', { className: 'nw-muted nw-small' },
          h('summary', { style: { cursor: 'pointer' } }, `本章审稿/改稿记录（${jobs.length} 条）`),
          jobs.slice(0, 10).map(item => h('div', { key: item.jobId, style: { padding: '3px 0' } }, `${fmtTime(item.createdAt)} · ${item.action === 'review' ? '只审' : `改稿 ${item.rounds} 轮`} · ${item.status}${item.savedVersionIds?.length ? ` · 保存 ${item.savedVersionIds.join('、')}` : ''}`))) : null)
    }

    function VersionPanel({ call, workId, chapters, chapterId, onChapterChange, onReload, setNotice }) {
      const [data, setData] = useState(null)
      const [from, setFrom] = useState('')
      const [to, setTo] = useState('')
      const [diff, setDiff] = useState(null)
      const [busy, setBusy] = useState(false)
      const [backups, setBackups] = useState([])
      const [snap, setSnap] = useState(null)
      const [log, setLog] = useState([])
      const [snapMessage, setSnapMessage] = useState('')
      const [snapDiff, setSnapDiff] = useState(null)
      const chapter = (data?.chapters || []).find(item => item.chapterId === chapterId) || (chapters || []).find(item => item.id === chapterId) || null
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
      useEffect(() => { setDiff(null); loadVersions() }, [chapterId, workId])
      useEffect(() => { loadBackups(); loadSnap() }, [workId])
      const versionOptions = []
      if (chapter?.hasOriginal) versionOptions.push({ value: 'original', label: '原文' })
      for (const version of chapter?.versions || []) versionOptions.push({ value: version.id, label: versionLabel(version) })
      useEffect(() => {
        const values = versionOptions.map(item => item.value)
        if (values.length === 0) { setFrom(''); setTo(''); return }
        setTo(values[values.length - 1])
        setFrom(values.length > 1 ? values[values.length - 2] : '')
      }, [chapterId, data?.chapters?.length, chapter?.selectedVersionId, (chapter?.versions || []).length])

      const compare = async () => {
        if (!to) { setNotice('error', '没有可比较的目标版本。'); return }
        setBusy(true)
        try {
          const res = await call('diffVersions', { workId, chapterId, ...(from ? { from } : {}), to })
          setDiff(res)
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const restore = async versionId => {
        if (!window.confirm(`把 ${versionId} 的正文回退为新版本并选中？不会删除任何旧版本。`)) return
        setBusy(true)
        try {
          const res = await call('restoreVersion', { workId, chapterId, versionId })
          setNotice('success', `已从 ${versionId} 回退：保存为新版本 ${res.version.id}，旧版本全部保留。`)
          await loadVersions()
          if (onReload) await onReload(res.version.id)
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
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
          const res = await call('exportWork', { workId, format, scope: 'selected' })
          setNotice('success', `已导出 ${res.chapters} 章（${res.chars} 字）到 ${res.relative}。`)
          try {
            const blob = new Blob([res.text], { type: 'text/plain;charset=utf-8' })
            const url = URL.createObjectURL(blob)
            const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${(res.relative || '').split('/').pop() || `novel.${format}`}`
            document.body.appendChild(anchor); anchor.click(); anchor.remove()
            setTimeout(() => URL.revokeObjectURL(url), 1500)
          } catch {}
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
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
          if (res.restored.length > 0 && onReload) await onReload(res.restored[res.restored.length - 1].versionId)
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }

      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '普通正文版本历史与差异（不依赖 Git）'),
          h('div', { className: 'nw-muted nw-small' }, '所有版本都是独立保存的稿件文件。回退会把旧稿文字另存为新的版本并选中，绝不删除或覆盖任何旧稿。'),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-muted nw-small' }, `${chapter?.title || chapterId} · ${(chapter?.versions || []).length} 个保存版本`),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: loadVersions }, '刷新版本')),
          (chapter?.versions || []).slice().reverse().map(version => h('div', { key: version.id, className: 'nw-card nw-card-flat', style: { padding: '6px 8px', gap: 3, border: '1px solid var(--dsw-alias-border-l1)' } },
            h('div', { className: 'nw-row-between' },
              h('span', { className: 'nw-small' }, `${version.id} · ${versionKindText(version)} · ${version.chars} 字${version.selected ? ' · 当前选中' : ''}`),
              h('span', { className: 'nw-muted nw-small' }, fmtTime(version.createdAt))),
            version.note ? h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, version.note) : null,
            h('div', { className: 'nw-row' },
              version.selected ? null : h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => restore(version.id) }, '回退到此版本（另存新版本）')))),
          versionOptions.length > 0 ? h('div', null,
            h('div', { className: 'nw-row' },
              h('div', { style: { flex: '1 1 150px' } }, field('改前（较早版本）', h('select', { className: 'nw-select', value: from, onChange: e => setFrom(e.target.value) }, h('option', { value: '' }, '自动取前一版'), versionOptions.map(item => h('option', { key: item.value, value: item.value }, item.label))))),
              h('div', { style: { flex: '1 1 150px' } }, field('改后（较新版本）', h('select', { className: 'nw-select', value: to, onChange: e => setTo(e.target.value) }, versionOptions.map(item => h('option', { key: item.value, value: item.value }, item.label)))))),
            h('div', { className: 'nw-row' }, h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !to, onClick: compare }, busy ? '比较中…' : '对照改前改后'))) : null,
          diff ? h('div', { className: 'nw-card nw-card-flat', style: { border: '1px solid var(--dsw-alias-border-l1)', gap: 4 } },
            h('div', { className: 'nw-row' }, h('span', { className: 'nw-tag' }, `${diff.fromLabel} → ${diff.toLabel}`), h('span', { className: 'nw-muted nw-small' }, `新增 ${diff.stats.added} 段 · 删除 ${diff.stats.removed} 段 · 未变 ${diff.stats.unchanged} 段 · ${diff.chars.from}→${diff.chars.to} 字`)),
            diff.ops.slice(0, 300).map((op, index) => h('div', { key: index, style: diffLineStyle(op.type) }, `${op.type === 'delete' ? '− ' : op.type === 'insert' ? '+ ' : '  '}${op.text}`)),
            diff.ops.length > 300 ? h('div', { className: 'nw-muted nw-small' }, `仅显示前 300 段差异（共 ${diff.ops.length} 段）。`) : null) : null,
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: doBackup }, '立即备份这部作品'),
            h('span', { className: 'nw-muted nw-small' }, backups.length ? `已有 ${backups.length} 个备份，最近：${fmtTime(backups[0].at)}（${backups[0].files} 文件）` : '尚无备份')),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => exportWork('txt') }, '导出当前选中稿为 TXT'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => exportWork('md') }, '导出 Markdown'),
            h('span', { className: 'nw-muted nw-small' }, '导出文件保存在数据目录 exports/ 下，同时尝试触发浏览器下载。DOCX/EPUB 导出尚未接通（不阻断创作）。'))),
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-row-between' },
            h('div', { className: 'nw-section-title' }, '可选的本书 Git 快照（独立本地仓库）'),
            h('span', { className: 'nw-tag' }, snap?.enabled ? '已启用' : '未启用')),
          h('div', { className: 'nw-muted nw-small' }, '只在作者启用后使用本机 Git CLI，在数据目录 snapshots/<workId>/ 建立独立仓库，保存作品元数据、设定/章纲、正式前情、本书有效写法、反馈与各章当前选中正文；不跟踪导入的原书全文、旧版本、模型配置或日志，不创建远端。普通阅读、写作与保存不依赖 Git。'),
          h('div', { className: 'nw-muted nw-small' }, snap ? `Git：${snap.git?.available ? snap.git.version : `不可用（${snap.git?.error || '未找到 git'}）`} · 提交 ${snap.commitCount || 0} 次${snap.lastLog ? ` · 最近 ${snap.lastLog.shortHash} ${fmtTime(snap.lastLog.date)}` : ''}` : '正在读取快照状态…'),
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn', disabled: busy || !snap?.git?.available, onClick: () => toggleSnapshots(!snap?.enabled) }, snap?.enabled ? '关闭作品快照' : '启用作品快照'),
            snap?.enabled ? h('input', { className: 'nw-input', style: { flex: '1 1 160px' }, value: snapMessage, onChange: e => setSnapMessage(e.target.value), placeholder: '快照说明（可空）', maxLength: 300 }) : null,
            snap?.enabled ? h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: saveSnapshot }, busy ? '保存中…' : '保存一次快照') : null),
          log.length > 0 ? h('div', null,
            h('div', { className: 'nw-row' },
              h('span', { className: 'nw-section-title' }, `快照历史（${log.length}）`),
              log.length >= 2 ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: compareSnapshots }, '对比最近两次') : null),
            log.map(entry => h('div', { key: entry.hash, className: 'nw-row-between', style: { padding: '3px 0', borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
              h('div', { style: { minWidth: 0 } },
                h('div', { className: 'nw-small' }, `${entry.shortHash} · ${entry.subject}`),
                h('div', { className: 'nw-muted nw-small' }, fmtTime(entry.date))),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => restoreSnapshot(entry) }, '恢复为新草稿'))),
            snapDiff ? h('div', { className: 'nw-card nw-card-flat', style: { border: '1px solid var(--dsw-alias-border-l1)', gap: 4 } },
              h('div', { className: 'nw-muted nw-small', style: { whiteSpace: 'pre-wrap' } }, snapDiff.stat || snapDiff.note || ''),
              h('pre', { className: 'nw-small', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 260, overflow: 'auto', margin: 0 } }, snapDiff.patch || '')) : null) : null)
      )
    }

    function FeedbackPanel({ call, workId, chapters, chapterId, setNotice }) {
      const [data, setData] = useState(null)
      const [filter, setFilter] = useState(chapterId || 'all')
      const [comment, setComment] = useState('')
      const [classification, setClassification] = useState('unclassified')
      const [rating, setRating] = useState('')
      const [busy, setBusy] = useState(false)
      const [deriveId, setDeriveId] = useState('')
      const [deriveForm, setDeriveForm] = useState({ scope: 'work', status: 'candidate', name: '', practice: '', whenToUse: '', exceptions: '', dimension: '其他' })
      const load = async () => {
        try { setData(await call('listFeedback', { workId, ...(filter !== 'all' ? { chapterId: filter } : {}) })) }
        catch (error) { setNotice('error', messageOf(error)) }
      }
      useEffect(() => { load() }, [workId, filter])
      useEffect(() => { setFilter(chapterId || 'all') }, [chapterId])
      const record = async () => {
        if (!comment.trim()) { setNotice('error', '请先写下作者的明确意见，再记录反馈。'); return }
        setBusy(true)
        try {
          await call('recordFeedback', { workId, chapterId: filter === 'all' ? chapterId : filter, comment, classification, ...(rating ? { rating: Number(rating) } : {}), source: rating ? 'rating' : 'explicit' })
          setComment(''); setRating('')
          setNotice('success', '已记录作者反馈；它不会自动启用任何写法。')
          await load()
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const decide = async (entry, decision) => {
        try { await call('decideFeedback', { workId, feedbackId: entry.id, decision }); setNotice('info', decision === 'rejected' ? '已退回：相关内容不会作为正面示例，已由它记住的写法会停用。' : '已采用。'); await load() }
        catch (error) { setNotice('error', messageOf(error)) }
      }
      const revoke = async entry => {
        try { const res = await call('revokeKnowledge', { workId, feedbackId: entry.id }); setNotice('success', `已撤销 ${res.removedKnowledgeIds.length} 条由这条反馈记住的写法；原始反馈保留。`); await load() }
        catch (error) { setNotice('error', messageOf(error)) }
      }
      const openDerive = entry => {
        setDeriveId(entry.id)
        const e = entry
        setDeriveForm({
          scope: 'work', status: 'candidate', name: '', dimension: '其他',
          practice: e.comment ? '' : '', whenToUse: e.context?.chapterGoal || '',
          exceptions: '', comment: e.comment || '',
        })
      }
      const submitDerive = async entry => {
        setBusy(true)
        try {
          const payload = { workId, feedbackId: entry.id, scope: deriveForm.scope, status: deriveForm.status, dimension: deriveForm.dimension }
          for (const key of ['name', 'practice', 'whenToUse', 'exceptions']) if (String(deriveForm[key] || '').trim()) payload[key] = deriveForm[key]
          if (String(deriveForm.comment || '').trim()) payload.authorNote = deriveForm.comment
          const res = await call('deriveKnowledge', payload)
          setDeriveId('')
          setNotice('success', `已形成${res.knowledge.scope === 'general' ? '通用' : '本书专属'}写法「${res.knowledge.name}」（${res.knowledge.status === 'active' ? '已启用，会按需进入写作参考' : '待筛选，尚未参与写作；请到“学到的写法”页审阅并启用'}）。`)
          await load()
        } catch (error) { setNotice('error', messageOf(error)) } finally { setBusy(false) }
      }
      const entries = data?.entries || []
      const summary = data?.summary || {}
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        h('div', { className: 'nw-card' },
          h('div', { className: 'nw-section-title' }, '作者反馈与学徒学习'),
          h('div', { className: 'nw-muted nw-small' }, `原始记录 ${summary.total || 0} 条：作者亲改/意见 ${summary.authorEdits || 0} · AI 改稿 ${summary.aiRevisions || 0} · 已采用 ${summary.accepted || 0} · 已退回 ${summary.rejected || 0} · 待处理 ${summary.pending || 0} · 已记住 ${summary.learned || 0}。作者手动保存的改动会自动记录改前改后片段；对 AI 改稿的接受/退回需在下方明确选择。`),
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-muted nw-small' }, '查看范围：'),
            h('select', { className: 'nw-select', style: { flex: '1 1 140px' }, value: filter, onChange: e => setFilter(e.target.value) },
              h('option', { value: 'all' }, '全部章节'),
              (chapters || []).map(item => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.title}`)))),
          h('div', { className: 'nw-row' },
            h('div', { style: { flex: '1 1 120px' } }, field('这是事实修正还是长期偏好？', h('select', { className: 'nw-select', value: classification, onChange: e => setClassification(e.target.value) },
              h('option', { value: 'unclassified' }, '未分类 / 待判断'), h('option', { value: 'fact-correction' }, '事实修正（设定、时间线、连续性）'), h('option', { value: 'preference' }, '长期偏好（口吻、节奏、写法）')))),
            h('div', { style: { flex: '0 1 100px' } }, field('评分（可空）', h('select', { className: 'nw-select', value: rating, onChange: e => setRating(e.target.value) },
              h('option', { value: '' }, '不评分'), [1, 2, 3, 4, 5].map(n => h('option', { key: n, value: String(n) }, `${n} 星`)))))),
          field('作者明确意见', h('textarea', { className: 'nw-textarea', rows: 2, value: comment, disabled: busy, onChange: e => setComment(e.target.value), placeholder: '例如：这个角色不会直接回答，他会先岔开话；这段解释太多，留白给动作。' })),
          h('div', { className: 'nw-row' }, h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !comment.trim(), onClick: record }, busy ? '正在记录…' : '记录这条反馈'))),
        entries.length === 0 ? h('div', { className: 'nw-empty nw-card' }, h('div', { className: 'nw-muted' }, '还没有反馈记录。先在上方写一句作者意见，再点“记录这条反馈”；直接编辑并保存正文，或对改稿选择采用/退回后，也会出现在这里。')) : entries.map(entry => h('div', { key: entry.id, className: 'nw-card', style: { gap: 5 } },
          h('div', { className: 'nw-row' },
            h('span', { className: 'nw-tag' }, FEEDBACK_ACTOR_TEXT[entry.actor] || entry.actor),
            h('span', { className: 'nw-tag' }, entry.source === 'manual-edit' ? '作者亲改' : entry.source === 'ai-revision' ? 'AI 改稿' : entry.source === 'trial-feedback' ? '试写反馈' : entry.source === 'rating' ? '评分' : '明确意见'),
            h('span', { className: 'nw-tag nw-tag-accent' }, FEEDBACK_DECISION_TEXT[entry.decision] || entry.decision),
            h('span', { className: 'nw-tag' }, FEEDBACK_CLASS_TEXT[entry.classification] || '未分类'),
            h('span', { className: 'nw-muted nw-small' }, `${entry.context?.chapterTitle || entry.chapterId || '作品级'} · ${fmtTime(entry.createdAt)}${entry.rating ? ` · ${entry.rating} 星` : ''}`)),
          entry.comment ? h('div', { className: 'nw-small', style: { whiteSpace: 'pre-wrap' } }, `作者意见：${entry.comment}`) : null,
          (entry.evidence || []).slice(0, 4).map((pair, index) => h('div', { key: index, className: 'nw-small', style: { whiteSpace: 'pre-wrap', padding: '3px 6px', borderLeft: '3px solid var(--dsw-alias-border-l1)' } },
            `改前：${pair.before || '（无）'}\n改后：${pair.after || '（删除）'}`)),
          entry.context?.chapterGoal ? h('div', { className: 'nw-muted nw-small' }, `场景/目标：${entry.context.chapterGoal}`) : null,
          entry.derivedKnowledgeIds?.length ? h('div', { className: 'nw-muted nw-small' }, `已记住这种写法：${entry.derivedKnowledgeIds.join('、')}`) : null,
          h('div', { className: 'nw-row' },
            entry.decision !== 'accepted' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => decide(entry, 'accepted') }, '接受') : null,
            entry.decision !== 'rejected' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => decide(entry, 'rejected') }, '退回（不作为正面示例）') : null,
            entry.decision !== 'rejected' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', onClick: () => openDerive(entry) }, '从这条反馈记住这种写法') : null,
            entry.derivedKnowledgeIds?.length ? h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-danger', onClick: () => revoke(entry) }, '撤销记住的写法') : null),
          deriveId === entry.id ? h('div', { className: 'nw-card nw-card-flat', style: { border: '1px solid var(--dsw-alias-border-l1)', gap: 4 } },
            h('div', { className: 'nw-muted nw-small' }, '写法是给后续写作的可复用提示，不是原句复读。默认先保存为待筛选；选择“启用”后才会在相关场景按需参考。'),
            h('div', { className: 'nw-row' },
              h('div', { style: { flex: '1 1 110px' } }, field('范围', h('select', { className: 'nw-select', value: deriveForm.scope, onChange: e => setDeriveForm(prev => ({ ...prev, scope: e.target.value })) }, h('option', { value: 'work' }, '本书专属'), h('option', { value: 'general' }, '跨书通用（保留来源）')))),
              h('div', { style: { flex: '1 1 110px' } }, field('状态', h('select', { className: 'nw-select', value: deriveForm.status, onChange: e => setDeriveForm(prev => ({ ...prev, status: e.target.value })) }, h('option', { value: 'candidate' }, '待启用（不参与写作）'), h('option', { value: 'active' }, '启用（按需检索）')))),
              h('div', { style: { flex: '1 1 110px' } }, field('维度', h('select', { className: 'nw-select', value: deriveForm.dimension, onChange: e => setDeriveForm(prev => ({ ...prev, dimension: e.target.value })) }, ['人物', '对白', '情节', '因果', '节奏', '描写', '文风', '结构', '设定', '其他'].map(name => h('option', { key: name, value: name }, name)))))),
            field('写法名称（可空，工具会用反馈生成草稿）', h('input', { className: 'nw-input', value: deriveForm.name, onChange: e => setDeriveForm(prev => ({ ...prev, name: e.target.value })), maxLength: 120 })),
            field('做法（可空；建议改写成可复用做法）', h('textarea', { className: 'nw-textarea', rows: 2, value: deriveForm.practice, onChange: e => setDeriveForm(prev => ({ ...prev, practice: e.target.value })) })),
            field('适用场景（可空）', h('input', { className: 'nw-input', value: deriveForm.whenToUse, onChange: e => setDeriveForm(prev => ({ ...prev, whenToUse: e.target.value })) })),
            field('例外 / 不适用范围（可空）', h('input', { className: 'nw-input', value: deriveForm.exceptions, onChange: e => setDeriveForm(prev => ({ ...prev, exceptions: e.target.value })) })),
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: () => submitDerive(entry) }, busy ? '正在保存…' : '保存为写法'),
              h('button', { type: 'button', className: 'nw-btn', onClick: () => setDeriveId('') }, '取消'))) : null)))
    }

    function PolishPanel({ call, workId, chapters, selectedChapterId, onReload, onRewrite, setNotice, initialSection = 'review', focused = false }) {
      const [section, setSection] = useState(initialSection)
      const [chapterId, setChapterId] = useState(selectedChapterId || chapters?.[0]?.id || '')
      useEffect(() => { if (selectedChapterId) setChapterId(selectedChapterId) }, [selectedChapterId])
      useEffect(() => { setSection(initialSection) }, [initialSection])
      if (!chapters || chapters.length === 0) return h('div', { className: 'nw-card' }, h('div', { className: 'nw-muted' }, '这部作品还没有章节。'))
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        h('div', { className: 'nw-row' },
          field('当前章节', h('select', { className: 'nw-select', value: chapterId, onChange: e => setChapterId(e.target.value) }, chapters.map(item => h('option', { key: item.id, value: item.id }, `${item.id} · ${item.title}`)))),
          !focused ? h('div', { className: 'nw-row', style: { alignSelf: 'flex-end', marginBottom: 2 } },
            [['review', '检查与审稿'], ['versions', '版本与快照'], ['feedback', '反馈与学习']].map(([key, label]) => h('button', {
              key, type: 'button', className: `nw-btn nw-btn-small ${section === key ? 'nw-btn-primary' : ''}`, onClick: () => setSection(key),
            }, label))) : null),
        section === 'review' ? h(QualityPanel, { call, workId, chapters, chapterId, onChapterChange: setChapterId, onReload, onRewrite, setNotice }) : null,
        section === 'versions' ? h(VersionPanel, { call, workId, chapters, chapterId, onChapterChange: setChapterId, onReload, setNotice }) : null,
        section === 'feedback' ? h(FeedbackPanel, { call, workId, chapters, chapterId, setNotice }) : null)
    }

    // ---------- V0.6-02：学徒一级入口 ----------
    function analysisStatusOf(item) {
      const a = item?.analysis
      if (!a) return { label: '尚未读取', tone: '', detail: '还没有读取分析进度。' }
      if (a.error) return { label: '进度读取失败', tone: 'error', detail: a.error }
      const total = Number(a.totalChapters) || 0
      const done = Number(a.analyzedChapters) || 0
      const failed = Number(a.counts?.failed) || 0
      const running = Boolean(a.activeJob && !isTerminalJob(a.activeJob))
      if (running) return { label: '正在分析', tone: 'accent', detail: `已处理 ${done}/${total} 章${failed ? `，${failed} 章失败` : ''}。` }
      if (failed > 0) return { label: '有章节失败', tone: 'error', detail: `已处理 ${done}/${total} 章，${failed} 章失败；进入学习笔记可查看原因并续做。` }
      if (total === 0) return { label: '暂无章节', tone: '', detail: '作品还没有章节，暂时没有可分析的内容。' }
      if (done === 0) return { label: '尚未开始', tone: '', detail: `共 ${total} 章，尚未开始分析。` }
      if (done < total) return { label: '分析未完成', tone: 'accent', detail: `已处理 ${done}/${total} 章，还有 ${total - done} 章未完成。` }
      return { label: '分析完成', tone: 'accent', detail: `已处理全部 ${total} 章。` }
    }

    function ApprenticeView({ call, notice, onDismissNotice, onImport, onBackHome }) {
      const [mode, setMode] = useState('shelf')
      const [works, setWorks] = useState([])
      const [shelfLoaded, setShelfLoaded] = useState(false)
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [selected, setSelected] = useState(null)
      const [bookTab, setBookTab] = useState('analysis')

      const load = async silent => {
        if (!silent) setLoading(true)
        try {
          const value = await call('getApprenticeShelf', {})
          const list = value?.works || []
          setWorks(list)
          setShelfLoaded(true)
          setSelected(prev => (prev ? list.find(item => item.id === prev.id) || prev : null))
          setError('')
        } catch (err) {
          setError(messageOf(err, '读取学习书架失败。'))
        } finally { if (!silent) setLoading(false) }
      }
      useEffect(() => { load() }, [])
      const hasRunning = works.some(item => item.analysis?.activeJob && !isTerminalJob(item.analysis.activeJob))
      useEffect(() => {
        if (mode !== 'shelf' || !hasRunning) return undefined
        const timer = setInterval(() => { load(true) }, 2500)
        return () => clearInterval(timer)
      }, [mode, hasRunning])

      const refresh = async () => {
        setBusy(true)
        try { await load(true) } finally { setBusy(false) }
      }
      const openBook = (item, tab) => { setSelected(item); setBookTab(tab || 'analysis'); setMode('book') }
      const backToShelf = async () => { setSelected(null); setMode('shelf'); await refresh() }

      const mainTabs = h('div', { className: 'nw-row', role: 'tablist', 'aria-label': '学徒功能' },
        h('button', {
          type: 'button', role: 'tab', 'aria-selected': mode !== 'knowledge',
          className: `nw-btn nw-btn-small ${mode !== 'knowledge' ? 'nw-btn-primary' : ''}`,
          onClick: () => { setMode('shelf'); setSelected(null) },
        }, '学习书架'),
        h('button', {
          type: 'button', role: 'tab', 'aria-selected': mode === 'knowledge',
          className: `nw-btn nw-btn-small ${mode === 'knowledge' ? 'nw-btn-primary' : ''}`,
          onClick: () => { setSelected(null); setMode('knowledge') },
        }, '学到的写法'))

      const renderShelf = () => {
        if (loading) return h('div', { className: 'nw-muted', role: 'status' }, '正在读取学习书架…')
        if (!shelfLoaded) return null
        if (works.length === 0) {
          return h('div', { className: 'nw-empty-home' },
            h('div', { className: 'nw-empty-icon' }, h(ApprenticeIcon, { size: 34 })),
            h('div', { className: 'nw-card-title' }, '还没有可学习的作品'),
            h('div', { className: 'nw-muted' }, '先在“小说工作室”导入 TXT / Markdown，或新建一部作品。导入后不会自动开始分析。'),
            h('div', { className: 'nw-home-actions' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: onImport }, '导入小说'),
              h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: onBackHome }, '去作品书架')))
        }
        return h('section', { 'aria-label': '学习书架' },
          h('div', { className: 'nw-shelf-head' },
            h('div', { className: 'nw-section-title' }, `学习书架 · ${works.length} 部`),
            h('span', { className: 'nw-muted nw-small' }, '点书进入已有的学习笔记或学到的写法，不会自动开始学习')),
          h('div', { className: 'nw-shelf' }, works.map(item => {
            const analysis = item.analysis || {}
            const status = analysisStatusOf(item)
            const summary = analysis.summary
            const total = Number(analysis.totalChapters) || 0
            const done = Number(analysis.analyzedChapters) || 0
            const pct = total > 0 ? Math.min(100, Math.round(done / total * 100)) : 0
            return h('div', { key: item.id, className: 'nw-shelf-card nw-shelf-card-static' },
              h('div', { className: 'nw-shelf-top' },
                h('div', { className: 'nw-shelf-mark' }, String(item.title || '书').trim().slice(0, 1) || '书'),
                h('span', { className: 'nw-tag' }, kindText(item.kind))),
              h('div', { className: 'nw-shelf-title' }, item.title),
              h('div', { className: 'nw-shelf-meta' }, `${item.author || '未填作者'} · ${item.chapterCount || 0} 章`),
              h('div', { className: 'nw-row' },
                item.purpose ? h('span', { className: 'nw-tag' }, purposeText(item.purpose)) : null,
                h('span', { className: `nw-tag ${status.tone ? `nw-tag-${status.tone}` : ''}` }, status.label),
                !analysis.error ? h('span', { className: 'nw-tag' }, summary?.exists ? (summary.stale ? '档案待更新' : '已有档案') : '暂无档案') : null),
              total > 0 ? h('div', {
                className: 'nw-progress', role: 'progressbar', 'aria-label': `${item.title} 的分析进度`,
                'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct,
              }, h('div', { className: 'nw-progress-fill', style: { width: `${pct}%` } })) : null,
              h('div', { className: 'nw-muted nw-small' }, status.detail),
              h('div', { className: 'nw-shelf-foot' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', disabled: busy, onClick: () => openBook(item, 'analysis') }, '进入分析'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openBook(item, 'knowledge') }, '学到的写法')))
          })))
      }

      const renderBook = () => {
        if (!selected) return null
        const status = analysisStatusOf(selected)
        return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h('div', { className: 'nw-row' },
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: backToShelf }, '← 学徒书架'),
            h('span', { className: 'nw-section-title' }, selected.title),
            h('span', { className: `nw-tag ${status.tone ? `nw-tag-${status.tone}` : ''}` }, status.label),
            h('span', { className: 'nw-spacer' }),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: refresh }, '刷新状态')),
          h('div', { className: 'nw-muted nw-small' }, status.detail),
          h('div', { className: 'nw-row', role: 'tablist', 'aria-label': '这本书的学徒功能' },
            h('button', {
              type: 'button', role: 'tab', 'aria-selected': bookTab === 'analysis',
              className: `nw-btn nw-btn-small ${bookTab === 'analysis' ? 'nw-btn-primary' : ''}`,
              onClick: () => setBookTab('analysis'),
            }, '学习笔记'),
            h('button', {
              type: 'button', role: 'tab', 'aria-selected': bookTab === 'knowledge',
              className: `nw-btn nw-btn-small ${bookTab === 'knowledge' ? 'nw-btn-primary' : ''}`,
              onClick: () => setBookTab('knowledge'),
            }, '学到的写法')),
          bookTab === 'analysis'
            ? h(AnalysisPanel, { key: `analysis-${selected.id}`, call, workId: selected.id })
            : h(KnowledgePanel, { key: `knowledge-${selected.id}`, call, workId: selected.id, workTitle: selected.title }))
      }

      return h('div', { className: 'nw-home' },
        h('div', { className: 'nw-home-inner' },
          h(Notice, { notice, onDismiss: onDismissNotice }),
          h('div', { className: 'nw-home-heading' },
            h('div', null,
              h('h1', { className: 'nw-home-title' }, '学徒'),
              h('div', { className: 'nw-home-sub' }, mode === 'book'
                ? '查看这本书已有的学习笔记与学习条目。'
                : '从已有作品里分析写法。这里只显示真实进度，不会自动开始学习。')),
            h('div', { className: 'nw-home-actions' },
              mode !== 'book' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || loading, onClick: refresh }, '刷新状态') : null,
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: onImport }, '导入小说'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: onBackHome }, '作品书架'))),
          error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
          mode !== 'book' ? mainTabs : null,
          mode === 'book' ? renderBook() : mode === 'knowledge'
            ? h(KnowledgePanel, { key: 'knowledge-general', call, workId: '', workTitle: '' })
            : renderShelf()))
    }

    // ---------- V0.6-06：统一任务入口 ----------
    function TaskCenter({ call, works, initialWorkId, onOpenTask, onBack }) {
      const [workId, setWorkId] = useState(initialWorkId || '')
      const [status, setStatus] = useState('all')
      const [kind, setKind] = useState('all')
      const [data, setData] = useState({ tasks: [], counts: {}, warnings: [], total: 0, truncated: false })
      const [loading, setLoading] = useState(true)
      const [refreshing, setRefreshing] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState(null)
      const [selectedId, setSelectedId] = useState('')
      const [busyKey, setBusyKey] = useState('')
      const [previewChoice, setPreviewChoice] = useState('')
      const [preview, setPreview] = useState(null)

      const load = async silent => {
        if (silent) setRefreshing(true)
        else setLoading(true)
        try {
          const res = await call('listTasks', { ...(workId ? { workId } : {}), status, kind })
          const next = res || {}
          const list = next.tasks || []
          setData({
            tasks: list, counts: next.counts || {}, warnings: next.warnings || [],
            total: next.total || list.length, truncated: next.truncated === true,
          })
          setSelectedId(prev => (prev && list.some(item => item.id === prev) ? prev : (list[0]?.id || '')))
          setError('')
        } catch (err) {
          setError(messageOf(err, '读取任务失败。'))
        } finally {
          setLoading(false)
          setRefreshing(false)
        }
      }
      useEffect(() => { load() }, [workId, status, kind])
      const hasRunning = Number(data.counts?.running) > 0
      useEffect(() => {
        if (!hasRunning) return undefined
        const timer = setInterval(() => { load(true) }, 1500)
        return () => clearInterval(timer)
      }, [hasRunning, workId, status, kind])

      const tasks = data.tasks || []
      const selected = tasks.find(item => item.id === selectedId) || null
      useEffect(() => { setPreviewChoice(''); setNotice(null) }, [selectedId])

      const invoke = async (task, action) => {
        const key = `${task.id}:${action.id}:${action.target || ''}`
        setBusyKey(key)
        setNotice(null)
        try {
          if (task.kind === 'generate') {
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
          }
          setNotice({ kind: 'success', text: action.id === 'retry' ? '已按原任务参数重试，正在读取最新状态。' : '操作已提交，正在刷新任务状态。' })
          if (status !== 'all') setStatus('all')
          else await load(true)
        } catch (err) {
          setNotice({ kind: 'error', text: errorGuide(`${task.kindLabel}任务操作`, err, '已有正文、旧版本和其他任务没有改动', '可根据失败原因重试，或回到正文处理') })
        } finally { setBusyKey('') }
      }

      const artifactOptionsOf = task => {
        if (!task) return []
        const items = []
        if (task.partialDraft) items.push({ id: 'partial', label: `查看残稿 ${task.partialDraft.versionId}`, artifact: task.partialDraft })
        if (task.savedDraft) items.push({ id: 'saved', label: `查看已保存稿 ${task.savedDraft.versionId}`, artifact: task.savedDraft })
        if (task.trialId) items.push({ id: 'trial', label: '查看试写' })
        if (task.kind === 'generate' && ['queued', 'running'].includes(task.status) && !task.trialId) items.push({ id: 'live', label: '实时预览' })
        if (task.kind === 'batch' && task.chapterId && !task.partialDraft && !task.savedDraft) items.push({ id: 'chapter', label: '查看当前章' })
        return items
      }
      const options = artifactOptionsOf(selected)
      const activeChoice = options.find(item => item.id === previewChoice)?.id || options[0]?.id || ''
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
                label: artifact ? `${artifact.complete ? '已保存稿' : '残稿'} ${artifact.versionId}` : '当前章',
                text: res?.text || '', error: '',
              })
            }
          } catch (err) {
            if (!cancelled) setPreview({ loading: false, label: '', text: '', error: messageOf(err, '读取稿子失败。') })
          }
        })()
        return () => { cancelled = true }
      }, [selected?.id, selected?.artifactKey, activeChoice, selected?.workId, selected?.chapterId, selected?.taskId, selected?.trialId])

      const renderDetail = task => {
        if (!task) return h('div', { className: 'nw-muted' }, '选择左侧任务查看当前章节、进度、失败原因与已保存稿。')
        const controls = task.controls || []
        const stepNames = { write: '正文生成', review: '审稿修订', memory: '记忆维护' }
        return h(React.Fragment, null,
          h('div', { className: 'nw-row-between' },
            h('div', { style: { minWidth: 0 } },
              h('div', { className: 'nw-row' },
                h('span', { className: `nw-tag ${task.bucket === 'failed' ? 'nw-tag-error' : task.bucket === 'running' ? 'nw-tag-accent' : ''}` }, task.statusLabel),
                h('span', { className: 'nw-tag' }, task.kindLabel),
                h('span', { className: 'nw-muted nw-small' }, task.workTitle)),
              h('h2', { className: 'nw-task-detail-title' }, task.title),
              h('div', { className: 'nw-muted nw-small' }, `${task.chapterId ? `${task.chapterId} · ${task.chapterTitle || ''}` : '作品级任务'} · 更新于 ${fmtTime(task.updatedAt) || '—'}`)),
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
            task.partialDraft ? h('div', { className: 'nw-small' }, `已输出内容保留为残稿 ${task.partialDraft.versionId}，可在下方查看并回到正文继续写。`) : null,
            task.savedDraft && task.bucket === 'failed' ? h('div', { className: 'nw-small' }, `已保存稿 ${task.savedDraft.versionId} 仍保留。`) : null) : null,
          task.kind === 'analysis' && task.failedChapters?.length ? h('div', { className: 'nw-card nw-card-flat', style: { padding: '8px', gap: 4 } },
            h('div', { className: 'nw-section-title' }, '失败章节'),
            task.failedChapters.map(row => h('div', { key: row.chapterId, className: 'nw-small' }, `${row.chapterId} · ${row.title}${row.error?.message ? `：${row.error.message}` : ''}`))) : null,
          task.kind === 'batch' && task.chapters?.length ? h('details', { className: 'nw-details' },
            h('summary', null, `批次章节（${task.chapters.length}）· 批准范围 ${task.range?.startChapterId || '?'}–${task.range?.endChapterId || '?'}`),
            h('div', { className: 'nw-details-body' }, task.chapters.map(chapter => h('div', {
              key: chapter.chapterId, className: 'nw-small', style: { padding: '2px 0' },
            }, `${chapter.chapterId} · ${chapter.title} · ${chapter.status}${chapter.writeStatus === 'done' ? ' · 正文已保存' : ''}${chapter.error?.message ? ` · ${chapter.error.message}` : ''}`)))) : null,
          task.usage || task.actual ? h('div', { className: 'nw-card nw-card-flat', style: { padding: '8px', gap: 4 } },
            h('div', { className: 'nw-section-title' }, '模型与用量'),
            task.actual ? h('div', { className: 'nw-small' }, `实际调用：${task.actual.provider}/${task.actual.model}`) : null,
            h('div', { className: 'nw-muted nw-small' }, usageLine(task.usage, '本次用量'))) : h('div', { className: 'nw-muted nw-small' }, usageLine(null, '本次用量')),
          task.kind === 'analysis' ? h('div', { className: 'nw-muted nw-small' }, `已保存 ${task.savedCount || 0} 章分析结果${task.summaryGenerated ? '，学习笔记已汇总' : ''}。拆书结果逐章保存，不是正文草稿。`) : null,
          task.attempts?.length ? h('details', { className: 'nw-details' },
            h('summary', null, `模型尝试（${task.attempts.length}）`),
            h('div', { className: 'nw-details-body' }, task.attempts.map(attempt => h('div', {
              key: `${attempt.index}-${attempt.role}`, className: 'nw-small', style: { padding: '2px 0' },
            }, `第 ${attempt.index} 次${attempt.role === 'fallback' ? '（备用）' : ''}：${attempt.provider}/${attempt.model} · ${attempt.status === 'done' ? '成功' : attempt.status === 'running' ? '调用中' : attempt.status === 'cancelled' ? '已停止' : '失败'}${attempt.error?.message ? ` · ${attempt.error.message}` : ''}${attempt.usage ? ` · ${usageLine(attempt.usage, '用量')}` : ''}`)))) : null,
          h('div', { className: 'nw-row' },
            controls.length ? controls.map((action, index) => h('button', {
              key: `${action.id}-${action.target || ''}-${index}`, type: 'button',
              className: `nw-btn nw-btn-small ${action.danger ? 'nw-btn-danger' : 'nw-btn-primary'}`,
              disabled: busyKey.startsWith(`${task.id}:`),
              onClick: () => invoke(task, action),
            }, busyKey === `${task.id}:${action.id}:${action.target || ''}` ? '处理中…' : action.label))
              : h('span', { className: 'nw-muted nw-small' }, '这个任务当前没有可执行的控制；可回正文查看或继续处理。')),
          selected?.id === task.id && options.length ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 7 } },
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
          h('div', { className: 'nw-muted nw-small' }, '任务中心只读取并转发现有控制；批准范围、批次验收、模型路由和记忆规则没有改变，也不会自动重试。'))
      }

      const statusChips = [['all', '全部'], ['running', '进行中'], ['failed', '失败待处理'], ['paused', '已暂停'], ['done', '已完成']]
      const kindChips = [['all', '全部类型'], ['generate', '写作'], ['batch', '连写'], ['analysis', '拆书/学习'], ['review', '审稿']]
      return h('div', { className: 'nw-task-page' },
        h('div', { className: 'nw-task-inner' },
          h('div', { className: 'nw-task-head' },
            h('div', null,
              h('h1', { className: 'nw-home-title' }, '任务'),
              h('div', { className: 'nw-home-sub' }, '查看正在和最近进行的写作、连写、拆书与审稿任务。这里只显示真实状态，不会自动继续或重试。')),
            h('div', { className: 'nw-row' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: refreshing, onClick: () => load(true) }, refreshing ? '刷新中…' : '刷新'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onBack }, '返回'))),
          h(Notice, { notice, onDismiss: () => setNotice(null) }),
          error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' }, error) : null,
          data.warnings?.length ? h('details', { className: 'nw-details' },
            h('summary', null, `有 ${data.warnings.length} 个任务模块读取不完整（不影响正文与其他任务）`),
            h('div', { className: 'nw-details-body' }, data.warnings.map((warning, index) => h('div', { key: index }, `${warning.workTitle || warning.workId} · ${warning.module}：${warning.message}`)))) : null,
          h('div', { className: 'nw-task-toolbar' },
            field('作品范围', h('select', {
              className: 'nw-select', value: workId, 'aria-label': '选择作品范围',
              onChange: event => { setSelectedId(''); setWorkId(event.target.value) },
            }, h('option', { value: '' }, `全部作品（${(works || []).length}）`),
            (works || []).map(work => h('option', { key: work.id, value: work.id }, work.title || work.id)))),
            h('div', { className: 'nw-row', role: 'group', 'aria-label': '按任务类型筛选' },
              kindChips.map(([key, label]) => h('button', {
                key, type: 'button', className: 'nw-chip', 'aria-pressed': kind === key,
                onClick: () => { setSelectedId(''); setKind(key) },
              }, label)))),
          h('div', { className: 'nw-row', role: 'group', 'aria-label': '按任务状态筛选' },
            statusChips.map(([key, label]) => h('button', {
              key, type: 'button', className: 'nw-chip', 'aria-pressed': status === key,
              onClick: () => setStatus(key),
            }, `${label}${data.counts?.[key] !== undefined ? ` ${data.counts[key]}` : ''}`)),
            h('span', { className: 'nw-spacer' }),
            h('span', { className: 'nw-muted nw-small' }, `最近任务 · ${data.total ?? tasks.length} 条${data.truncated ? '（显示最近 120 条）' : ''}`)),
          loading ? h('div', { className: 'nw-muted', role: 'status' }, '正在读取任务…') : null,
          !loading && tasks.length === 0 ? h('div', { className: 'nw-empty-home' },
            h('div', { className: 'nw-card-title' }, '这里暂时没有符合条件的任务'),
            h('div', { className: 'nw-muted' }, '写作、连写、拆书或审稿开始后，会显示真实进度、失败原因和已保存稿；任务失败不会锁住正文。'),
            h('div', { className: 'nw-home-actions' },
              h('button', { type: 'button', className: 'nw-btn nw-btn-primary nw-btn-small', onClick: () => { setStatus('all'); setKind('all'); setWorkId('') } }, '查看全部任务'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onBack }, '返回正文并继续写'))) : null,
          !loading && tasks.length > 0 ? h('div', { className: 'nw-task-grid' },
            h('div', { className: 'nw-task-list', role: 'list', 'aria-label': '任务列表' }, tasks.map(task => {
              const isSelected = task.id === selectedId
              return h('button', {
                key: task.id, type: 'button', className: 'nw-task-card', 'aria-pressed': isSelected,
                onClick: () => setSelectedId(task.id),
              },
                h('div', { className: 'nw-row-between' },
                  h('div', { className: 'nw-row' },
                    h('span', { className: `nw-tag ${task.bucket === 'failed' ? 'nw-tag-error' : task.bucket === 'running' ? 'nw-tag-accent' : ''}` }, task.statusLabel),
                    h('span', { className: 'nw-tag' }, task.kindLabel)),
                  h('span', { className: 'nw-muted nw-small' }, fmtTime(task.updatedAt))),
                h('div', { className: 'nw-task-card-title' }, task.title),
                h('div', { className: 'nw-muted nw-small' }, `${task.workTitle}${task.chapterId && task.chapterTitle && !task.title.includes(task.chapterTitle) ? ` · ${task.chapterId}` : ''}`),
                h('div', { className: 'nw-small' }, `${task.stageLabel} · ${task.progress?.label || ''}`),
                task.bucket === 'running' ? h('div', { className: 'nw-progress' },
                  h('div', {
                    className: `nw-progress-fill ${Number.isFinite(task.progress?.percent) ? '' : 'indeterminate'}`,
                    style: { width: `${Number.isFinite(task.progress?.percent) ? task.progress.percent : 36}%` },
                  })) : null,
                task.error ? h('div', { className: 'nw-task-card-error' }, `失败：${task.error.message}`) : null)
            })),
            h('aside', { className: 'nw-task-detail', 'aria-label': '任务详情' }, renderDetail(selected))) : null))
    }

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

    return {
      // 不再硬性要求全部客户端服务：DSH 改名或暂缺某个服务时，其余部分仍可加载，
      // 缺少的能力在调用处给出明确错误，而不是让整个插件失效。
      inject: [],
      __test: {
        TERM_ALIASES, FEATURE_CATALOG, normalizeShortcut, shortcutLabel, eventHasShortcut, searchEverything, TaskCenter,
        SELECTION_MENU_ITEMS, selectionTextOf, selectionRangeFromQuote, buildDshHandoffText,
        readEditorScratch, writeEditorScratch, clearEditorScratch, collectUnsavedDrafts,
      },
      apply(ctx) {
        const KIND = `${PACKAGE}:workspace`
        const ID = PACKAGE
        const APPRENTICE_ID = `${ID}-apprentice`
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
        const MAIN_TABS = [
          ['write', '写作'], ['plan', '构思'], ['characters', '人物'], ['world', '世界观'],
          ['plot', '剧情'], ['review', '审稿'], ['analysis', '原书分析'], ['history', '历史'],
        ]
        const MAIN_EXTRA_TABS = [['memory', '前情与伏笔'], ['knowledge', '学到的写法'], ['feedback', '反馈与学习']]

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

        function WorkInfoRail({ call, bundle, selectedChapter, workTab, onToggleInfo, onOpenTab, onEditWork, style }) {
          const work = bundle.work
          const [bp, setBp] = useState(null)
          const [bpLoading, setBpLoading] = useState(true)
          useEffect(() => {
            let cancelled = false
            if (!work?.id) return undefined
            setBp(null)
            setBpLoading(true)
            ;(async () => {
              try {
                const res = await call('getBlueprint', { workId: work.id })
                if (!cancelled) setBp(res)
              } catch {}
              finally { if (!cancelled) setBpLoading(false) }
            })()
            return () => { cancelled = true }
          }, [work?.id, work?.updatedAt, workTab])
          const discussions = (bp?.discussions || []).slice(0, 3)
          const pending = bp?.pendingProposals || []
          const positioning = bp?.blueprint?.positioning || {}
          const outline = bp?.blueprint?.outline || {}
          const summary = positioning.logline || outline.logline || outline.mainline || work.synopsis || work.storyRequirements || '还没有正式方向记录。'
          return h('aside', { className: 'nw-info-rail', style, 'aria-label': '资料与讨论' },
            h('div', { className: 'nw-info-head' },
              h('div', { className: 'nw-section-title' }, '资料与讨论'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onToggleInfo }, '收起')),
            h('div', { className: 'nw-info-body' },
              h('div', { className: 'nw-info-card' },
                h('div', { className: 'nw-row-between' },
                  h('div', { className: 'nw-section-title' }, '当前作品'),
                  h('span', { className: 'nw-tag' }, kindText(work.kind))),
                h('div', { style: { fontWeight: 600, fontSize: 13, overflowWrap: 'anywhere' } }, work.title),
                h('div', { className: 'nw-muted nw-small' }, `${work.author || '未填作者'} · ${work.chapterCount ?? bundle.chapters.length} 章 · ${fmtTime(work.updatedAt)}`),
                work.synopsis ? h('div', { className: 'nw-info-text' }, work.synopsis) : null,
                work.storyRequirements ? h('details', { className: 'nw-muted nw-small' },
                  h('summary', { style: { cursor: 'pointer' } }, '故事要求 / 灵感'),
                  h('div', { className: 'nw-info-text', style: { marginTop: 4 } }, work.storyRequirements)) : null,
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: onEditWork }, '作品资料'))),
              selectedChapter ? h('div', { className: 'nw-info-card' },
                h('div', { className: 'nw-section-title' }, '当前章节'),
                h('div', { style: { fontWeight: 600, fontSize: 13, overflowWrap: 'anywhere' } }, selectedChapter.title),
                h('div', { className: 'nw-muted nw-small' }, `${selectedChapter.id} · ${selectedChapter.versionCount || 0} 个保存版本${selectedChapter.hasOriginal ? ' · 含导入原文' : ''}`),
                h('div', { className: 'nw-info-text' }, selectedChapter.goal || '尚未设置章节目标。'),
                workTab !== 'write' ? h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => onOpenTab('write') }, '去写正文')) : null)
                : h('div', { className: 'nw-info-card' }, h('div', { className: 'nw-muted nw-small' }, '这部作品还没有章节。')),
              h('div', { className: 'nw-info-card' },
                h('div', { className: 'nw-row-between' },
                  h('div', { className: 'nw-section-title' }, '构思与讨论'),
                  pending.length ? h('span', { className: 'nw-tag nw-tag-accent' }, `待确认 ${pending.length}`) : null),
                bpLoading ? h('div', { className: 'nw-muted nw-small' }, '正在读取作品构思…') : h('div', { className: 'nw-info-text' }, summary),
                discussions.length
                  ? discussions.map(item => h('div', { key: item.id, className: 'nw-info-quote' },
                    h('div', { className: 'nw-muted nw-small' }, fmtTime(item.createdAt)),
                    h('div', { className: 'nw-info-text' }, item.authorMessage || item.assistantSummary || '已记录讨论')))
                  : h('div', { className: 'nw-muted nw-small' }, '还没有讨论记录。可在 DSH 原生对话中讨论，摘要会显示在这里。'),
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => onOpenTab('plan') }, '查看构思'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => onOpenTab('plot') }, '剧情与章纲')))))
        }

        function Workspace({ sessionId, t: slotT, surface = 'sidebar', initialView = 'works' }) {
          const tt = typeof slotT === 'function' ? slotT : t
          const isMain = surface === 'main'
          const initialPrefs = useMemo(() => isMain ? readUiPrefs() : {}, [isMain])
          const [prefs, setPrefs] = useState(initialPrefs)
          const [infoCollapsed, setInfoCollapsed] = useState(() => initialPrefs.infoCollapsed === true)
          const [leftCollapsed, setLeftCollapsed] = useState(() => initialPrefs.leftCollapsed === true)
          const [leftWidth, setLeftWidth] = useState(() => clampNumber(initialPrefs.leftWidth, 160, 420, 220))
          const [rightWidth, setRightWidth] = useState(() => clampNumber(initialPrefs.rightWidth, 220, 520, 276))
          const [focusMode, setFocusMode] = useState(() => initialPrefs.focusMode === true)
          const [reader, setReader] = useState(() => normalizeReader(initialPrefs.reader))
          const [hiddenTabs, setHiddenTabs] = useState(() => Array.isArray(initialPrefs.hiddenTabs) ? initialPrefs.hiddenTabs : [])
          const [shortcut, setShortcut] = useState(() => normalizeShortcut(initialPrefs.shortcut))
          const [searchOpen, setSearchOpen] = useState(false)
          const [searchQuery, setSearchQuery] = useState('')
          const [searchCursor, setSearchCursor] = useState(0)
          const [searchSettingsOpen, setSearchSettingsOpen] = useState(false)
          const [recordingShortcut, setRecordingShortcut] = useState(false)
          const [shortcutError, setShortcutError] = useState('')
          const [writerSheet, setWriterSheet] = useState(null)
          const [chapterQuery, setChapterQuery] = useState('')
          const [chapterSearchOpen, setChapterSearchOpen] = useState(false)
          const [versionConflict, setVersionConflict] = useState(null)
          const [batchInfo, setBatchInfo] = useState(null)
          const [aiKind, setAiKind] = useState('chapter')
          const [batchCount, setBatchCount] = useState(1)
          const [works, setWorks] = useState([])
          const [compat, setCompat] = useState(null)
          const [bundle, setBundle] = useState(null)
          const [selectedChapterId, setSelectedChapterId] = useState('')
          const [editor, setEditor] = useState({ chapterId: '', source: 'empty', versionId: null, text: '', baseline: '' })
          const [goalDraft, setGoalDraft] = useState('')
          const [view, setView] = useState(initialView)
          const [modal, setModal] = useState(null)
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
          const [workTab, setWorkTab] = useState('write')
          const [selectionMenu, setSelectionMenu] = useState(null)
          const [lookupState, setLookupState] = useState(null)
          const [handoffFallback, setHandoffFallback] = useState(null)
          const selectedChapterRef = useRef('')
          const terminalSyncRef = useRef(new Set())
          const dragDepthRef = useRef(0)
          const bundleRef = useRef(null)
          const editorRef = useRef(editor)
          const prefsRef = useRef(initialPrefs)
          const draftsRef = useRef(new Map())
          const viewRef = useRef(new Map())
          const externalAckRef = useRef(new Map())
          const editableApiRef = useRef(null)
          const editorScrollRef = useRef(null)
          const workbenchRef = useRef(null)
          const pendingRestoreRef = useRef(null)
          const scrollTimerRef = useRef(null)
          const searchInputRef = useRef(null)
          const searchListRef = useRef(null)
          const writerShellRef = useRef(null)
          const lookupSeqRef = useRef(0)
          const pendingQuoteRef = useRef(null)
          const scratchTimerRef = useRef(null)
          const workTabRef = useRef(workTab)
          const [initialScratch] = useState(() => isMain && initialView === 'works' ? readEditorScratch() : null)
          const scratchRestoreRef = useRef(initialScratch)

          // V0.6-07: keep the current editor scratch (unsaved text, selection,
          // position) in sessionStorage so switching to the native conversation
          // and back restores the same state on remount.
          const persistEditorScratch = () => {
            if (!isMain || initialView !== 'works') return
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
            if (!isMain || initialView !== 'works') return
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
          const jobRunning = Boolean(job && !isTerminalJob(job))
          const searchResults = useMemo(
            () => searchEverything(searchQuery, works, bundle, hiddenTabs),
            [searchQuery, works, bundle, hiddenTabs],
          )

          useEffect(() => { selectedChapterRef.current = selectedChapterId }, [selectedChapterId])
          useEffect(() => {
            if (selectedChapter) setGoalDraft(selectedChapter.goal || '')
          }, [selectedChapterId, selectedChapter?.goal])
          useEffect(() => { bundleRef.current = bundle }, [bundle])
          useEffect(() => { editorRef.current = editor }, [editor])
          useEffect(() => { prefsRef.current = prefs }, [prefs])
          useEffect(() => { workTabRef.current = workTab }, [workTab])
          useEffect(() => {
            if (!isMain || initialView !== 'works') return undefined
            return () => {
              if (scratchTimerRef.current) { clearTimeout(scratchTimerRef.current); scratchTimerRef.current = null }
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
          }, [isMain, view, workTab, focusMode, infoCollapsed, leftCollapsed, editor.chapterId, editor.versionId, editor.source, reader, modal])
          useEffect(() => {
            if (!isMain || searchOpen) return undefined
            const onKeyDown = event => {
              if (event.key !== 'Escape') return
              if (selectionMenu) { setSelectionMenu(null); return }
              if (lookupState) { lookupSeqRef.current += 1; setLookupState(null); return }
              if (handoffFallback) { setHandoffFallback(null); return }
              if (writerSheet) { setWriterSheet(null); return }
              if (chapterSearchOpen) { setChapterSearchOpen(false) }
            }
            window.addEventListener('keydown', onKeyDown)
            return () => window.removeEventListener('keydown', onKeyDown)
          }, [isMain, writerSheet, chapterSearchOpen, searchOpen, selectionMenu, lookupState, handoffFallback])
          useEffect(() => {
            if (writerSheet !== 'progress' || !bundle?.work?.id) return undefined
            let cancelled = false
            const loadBatch = async () => {
              try {
                const res = await call('getBatch', { workId: bundle.work.id })
                if (!cancelled) setBatchInfo(res?.batch || null)
              } catch {}
            }
            loadBatch()
            const timer = setInterval(() => {
              if (['running', 'queued', 'paused'].includes(batchInfo?.status)) loadBatch()
            }, 1600)
            return () => { cancelled = true; clearInterval(timer) }
          }, [writerSheet, bundle?.work?.id, batchInfo?.status])

          const showNotice = (kind, text) => setNotice({ kind, text })
          const showError = (error, step = '操作', saved = '', next = '') => showNotice('error', errorGuide(step, error, saved, next))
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
          const wordCount = useMemo(() => editor.text.replace(/\s/g, '').length, [editor.text])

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
            setWriterSheet(null)
            setChapterQuery('')
            setChapterSearchOpen(false)
            setBatchInfo(null)
            setAiKind('chapter')
            setBatchCount(1)
            setSelectionMenu(null)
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
            const selection = captured || view.selection || null
            const ratio = currentScrollRatio()
            const nextView = { ...view, selection, scrollRatio: ratio === null ? view.scrollRatio : ratio }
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
          const handleEditorChange = text => {
            const prev = editorRef.current
            const workId = bundleRef.current?.work?.id
            const captured = editableApiRef.current?.getSelection?.()
            const ratio = currentScrollRatio()
            const nextEditor = { ...prev, text }
            editorRef.current = nextEditor
            setEditor(nextEditor)
            if (!workId || !prev.chapterId) return
            const baseKey = editorBaseKey(prev)
            const key = draftKeyOf(workId, prev.chapterId, baseKey)
            const viewKey = editorViewKey(workId, prev.chapterId)
            const view = viewRef.current.get(viewKey) || {}
            const selection = captured || view.selection || null
            if (ratio !== null) viewRef.current.set(viewKey, { ...view, selection, scrollRatio: ratio })
            if (text !== prev.baseline) {
              const existing = draftsRef.current.get(key)
              draftsRef.current.set(key, {
                workId, chapterId: prev.chapterId, baseKey, text, baseline: prev.baseline,
                selection: existing?.selection || selection, scrollRatio: ratio === null ? (existing?.scrollRatio ?? 0) : ratio,
                updatedAt: Date.now(),
              })
            } else {
              draftsRef.current.delete(key)
            }
            scheduleEditorScratch()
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
            viewRef.current.set(viewKey, { ...view, selection })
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
                setRightWidth(clampNumber(next.rightWidth, 220, 520, 276))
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
          const toggleInfo = () => {
            const next = !infoCollapsed
            setInfoCollapsed(next)
            updateUiPrefs({ infoCollapsed: next })
          }
          const toggleLeft = () => {
            const next = !leftCollapsed
            setLeftCollapsed(next)
            updateUiPrefs({ leftCollapsed: next })
          }
          const toggleFocus = () => {
            const next = !focusMode
            setFocusMode(next)
            updateUiPrefs({ focusMode: next })
            if (next) { setWriterSheet(null); setChapterSearchOpen(false) }
          }
          const updateReader = patch => {
            const ratio = currentScrollRatio()
            const next = normalizeReader({ ...reader, ...patch })
            const nextPrefs = writeUiPrefs({ reader: next })
            prefsRef.current = nextPrefs
            setReader(next)
            pendingRestoreRef.current = { selection: null, scrollRatio: ratio === null ? null : ratio }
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
          const applyWorkFeature = item => {
            const action = item?.action || {}
            if (action.type === 'work-tab') {
              setWorkTab(action.tab || 'write')
              setWriterSheet(action.sheet || null)
              setModal(null)
            } else if (action.type === 'work-modal') {
              setModal(action.modal)
            } else if (action.type === 'toggle-focus') {
              toggleFocus()
            }
          }
          const runFeature = async item => {
            const action = item?.action || {}
            if (action.type === 'shortcut-settings') {
              setSearchSettingsOpen(true)
              setRecordingShortcut(false)
              setShortcutError('')
              return
            }
            closeSearch()
            setNotice(null)
            if (action.type === 'view') {
              if (action.view === 'tasks') {
                setModal(null)
                setView('tasks')
                return
              }
              if (view === 'work' && bundle) {
                const left = goWorks()
                if (!left) return
                if (action.view === 'apprentice') setView('apprentice')
              } else {
                setModal(null)
                setView(action.view)
              }
              return
            }
            if (action.type === 'modal') { setModal(action.modal); return }
            if (action.type === 'import') { openImport(action.purpose); return }
            if (action.type === 'work-tab' || action.type === 'work-modal' || action.type === 'toggle-focus') {
              if (bundle) { setView('work'); applyWorkFeature(item); return }
              const lastWork = works.find(work => work.id === prefsRef.current.lastWorkId) || works[0]
              if (!lastWork) {
                setView('works')
                showNotice('info', `先新建或打开一部作品，再使用「${item.title}」。`)
                return
              }
              await openWork(lastWork.id, undefined, item)
            }
          }
          const runSearchItem = item => {
            if (!item) return
            if (item.kind === 'work') { closeSearch(); openWork(item.work.id); return }
            if (item.kind === 'chapter') { closeSearch(); openChapterFromTab(item.chapter.id); return }
            if (item.kind === 'feature') { runFeature(item.feature) }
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
          }, [isMain, recordingShortcut, shortcut, searchOpen, searchSettingsOpen, searchResults, searchCursor, hiddenTabs, works, bundle, view, dirty, shortcutError])
          useEffect(() => { setSearchCursor(0) }, [searchQuery])
          useEffect(() => {
            if (!searchOpen || !isMain) return undefined
            const timer = setTimeout(() => { if (searchInputRef.current?.focus) searchInputRef.current.focus() }, 0)
            return () => clearTimeout(timer)
          }, [searchOpen, isMain])
          useEffect(() => {
            if (!searchOpen || !searchListRef.current) return
            const el = searchListRef.current.querySelector?.(`[data-search-index="${searchCursor}"]`)
            if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
          }, [searchOpen, searchCursor, searchQuery])
          const startResize = (side, event) => {
            if (event && event.button !== undefined && event.button !== 0) return
            if (event?.preventDefault) event.preventDefault()
            const startX = event?.clientX || 0
            const startWidth = side === 'left' ? leftWidth : rightWidth
            const containerWidth = workbenchRef.current?.clientWidth || 1200
            const minWidth = side === 'left' ? 160 : 220
            const room = Math.max(minWidth, containerWidth - 420)
            const maxWidth = side === 'left' ? Math.min(420, room) : Math.min(520, room)
            let latest = startWidth
            const onMove = moveEvent => {
              const delta = moveEvent.clientX - startX
              const raw = side === 'left' ? startWidth + delta : startWidth - delta
              latest = Math.round(Math.min(maxWidth, Math.max(minWidth, raw)))
              if (side === 'left') setLeftWidth(latest)
              else setRightWidth(latest)
            }
            const cleanup = () => {
              window.removeEventListener('pointermove', onMove)
              window.removeEventListener('pointerup', cleanup)
              window.removeEventListener('pointercancel', cleanup)
              try { document.body.style.cursor = ''; document.body.style.userSelect = '' } catch {}
            }
            const onUp = () => {
              cleanup()
              const patch = side === 'left' ? { leftWidth: latest } : { rightWidth: latest }
              updateUiPrefs(patch)
            }
            try { document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none' } catch {}
            window.addEventListener('pointermove', onMove)
            window.addEventListener('pointerup', onUp)
            window.addEventListener('pointercancel', onUp)
          }
          const resetPanelWidth = side => {
            const width = side === 'left' ? 220 : 276
            const patch = side === 'left' ? { leftWidth: width } : { rightWidth: width }
            if (side === 'left') setLeftWidth(width)
            else setRightWidth(width)
            updateUiPrefs(patch)
          }

          const setEditorFrom = (chapterId, data, restore = {}) => {
            const text = typeof data.text === 'string' ? data.text : ''
            const next = {
              chapterId,
              source: data.source || 'empty',
              versionId: data.versionId || null,
              text,
              baseline: text,
            }
            editorRef.current = next
            setEditor(next)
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

          const loadText = async (workId, chapterId, versionId, options = {}) => {
            const args = { workId, chapterId }
            if (versionId) args.versionId = versionId
            const data = await call('getChapter', args)
            const serverText = typeof data.text === 'string' ? data.text : ''
            const baseKey = editorBaseKey({ source: data.source, versionId: data.versionId })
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
              setEditorFrom(chapterId, data, { selection: null, scrollRatio: typeof position.ratio === 'number' ? position.ratio : 0 })
              setVersionConflict({
                reason: 'external-open', chapterId,
                latestVersionId: data.versionId || null, latestSource: data.source || 'empty', latestLabel: chapterDataLabel(data),
                draftKey: staleDraft.key, draftText: staleDraft.text, draftBaseline: staleDraft.baseline, draftBaseKey: staleDraft.baseKey,
                draftSelection: staleDraft.selection || null, draftScrollRatio: staleDraft.scrollRatio ?? 0,
              })
              showNotice('warn', '检测到章节有更新版本，这一章还有你未保存的修改。请选择取回修改或保留最新版本。')
              return data
            }
            const restored = exactDraft && exactDraft.text !== serverText ? exactDraft : null
            const nextEditor = {
              chapterId,
              source: data.source || 'empty',
              versionId: data.versionId || null,
              text: restored ? restored.text : serverText,
              baseline: serverText,
            }
            editorRef.current = nextEditor
            setEditor(nextEditor)
            const ratio = restored
              ? (typeof restored.scrollRatio === 'number' ? restored.scrollRatio : (typeof position.ratio === 'number' ? position.ratio : 0))
              : (typeof view.scrollRatio === 'number' ? view.scrollRatio : (typeof position.ratio === 'number' ? position.ratio : 0))
            const pendingQuote = pendingQuoteRef.current && pendingQuoteRef.current.chapterId === chapterId ? pendingQuoteRef.current : null
            if (pendingQuote) pendingQuoteRef.current = null
            const quoteSelection = pendingQuote ? selectionRangeFromQuote(nextEditor.text, pendingQuote.start, pendingQuote.length) : null
            const quoteRatio = quoteSelection && pendingQuote ? Math.min(1, Math.max(0, pendingQuote.start / Math.max(1, nextEditor.text.length))) : ratio
            pendingRestoreRef.current = {
              selection: quoteSelection || restored?.selection || view.selection || null,
              scrollRatio: quoteRatio,
              ...(quoteSelection ? { scrollToSelection: true } : {}),
            }
            setVersionConflict(null)
            return data
          }

          const useBundle = async (nextBundle, chapterId, versionId) => {
            bundleRef.current = nextBundle
            setBundle(nextBundle)
            const cid = chapterId || nextBundle.work.selectedChapterId || nextBundle.chapters[0]?.id || ''
            setSelectedChapterId(cid)
            setJob(nextBundle.activeJob || (nextBundle.jobs && nextBundle.jobs[0]) || null)
            setVersionConflict(null)
            setWriterSheet(null)
            if (cid) await loadText(nextBundle.work.id, cid, versionId)
            else {
              const empty = { chapterId: '', source: 'empty', versionId: null, text: '', baseline: '' }
              editorRef.current = empty
              setEditor(empty)
            }
          }

          const reloadWork = async versionId => {
            if (!bundle) return
            try {
              const next = await call('getWork', { workId: bundle.work.id })
              bundleRef.current = next
              setBundle(next)
              const cid = selectedChapterRef.current || selectedChapterId || next.work.selectedChapterId || next.chapters[0]?.id
              if (!cid) return
              setSelectedChapterId(cid)
              const ed = editorRef.current
              const nextChapter = (next.chapters || []).find(item => item.id === cid)
              const dirtyCurrent = ed.chapterId === cid && ed.text !== ed.baseline
              const serverBase = chapterBaseKey(nextChapter)
              const editorBase = editorBaseKey(ed)
              if (dirtyCurrent && ((versionId && versionId !== ed.versionId) || (serverBase !== editorBase))) {
                const latestVersionId = versionId || (serverBase !== 'empty' && serverBase !== 'original' ? serverBase : null)
                setVersionConflict({
                  reason: 'external-live', chapterId: cid,
                  latestVersionId,
                  latestSource: latestVersionId ? 'version' : (serverBase === 'original' ? 'original' : 'empty'),
                  latestLabel: latestVersionId ? `版本 ${latestVersionId}` : (serverBase === 'original' ? '原文' : '空白底稿'),
                })
                showNotice('warn', '检测到新的已保存版本；当前未保存修改已保留，请选择如何处理。')
                return
              }
              await loadText(next.work.id, cid, versionId)
            } catch (error) { showError(error, '刷新作品', '当前界面里的未保存文字仍保留，已保存稿子没有改动', '可稍后再点“刷新”') }
          }

          const startRewriteFromPolish = async (chapterId, instructions) => {
            if (!bundle) return
            const res = await call('rewriteChapter', { workId: bundle.work.id, chapterId, instructions: instructions || '', targetChars: 1500 })
            if (res.generateJob) {
              setJob(res.generateJob)
              setWorkTab('write')
              showNotice('info', '已开始整章重写（写作模型，旧版本与当前稿都保留）；进度与停止按钮可在底部“进度”查看。')
            }
          }

          const openWork = async (workId, chapterId, feature = null, versionId = undefined, restoreScratch = null) => {
            const currentBundle = bundleRef.current
            const currentEditor = editorRef.current
            const currentDirty = Boolean(currentEditor && currentEditor.text !== currentEditor.baseline)
            if (view === 'tasks' && currentBundle && currentDirty && currentBundle.work.id === workId
              && !versionId && (!chapterId || chapterId === selectedChapterRef.current)) {
              setModal(null)
              setView('work')
              setWorkTab('write')
              if (feature) applyWorkFeature(feature)
              return
            }
            let clearDiscard = false
            if (currentBundle) {
              if (!confirmDiscardAll(workId === currentBundle.work.id ? '重新打开作品' : '切换作品')) return
              clearDiscard = true
              if (view === 'work') persistReadingPositionNow()
            } else if (view === 'work') {
              persistReadingPositionNow()
            }
            setBusy(true); setNotice(null)
            try {
              const args = { workId }
              if (chapterId) args.chapterId = chapterId
              let nextBundle
              let openedChapterId = chapterId
              try {
                nextBundle = await call('openWork', args)
              } catch (error) {
                if (!chapterId) throw error
                nextBundle = await call('openWork', { workId })
                openedChapterId = undefined
                showNotice('info', '上次章节已不存在，已打开这部作品的默认章节。')
              }
              if (clearDiscard) clearEditorScratch()
              resetWorkSession({ discardDrafts: clearDiscard })
              if (restoreScratch) hydrateScratchMaps(restoreScratch)
              const cid = openedChapterId || nextBundle.work.selectedChapterId || nextBundle.chapters[0]?.id
              setView('work'); setModal(null)
              setWorkTab('write')
              await useBundle(nextBundle, cid, versionId)
              if (restoreScratch && typeof restoreScratch.workTab === 'string'
                && ['write', 'plan', 'characters', 'world', 'plot', 'review', 'analysis', 'history', 'memory', 'knowledge', 'feedback', 'polish'].includes(restoreScratch.workTab)) {
                setWorkTab(restoreScratch.workTab)
              }
              if (feature) applyWorkFeature(feature)
            } catch (error) { showError(error, '打开作品', '书架与其他作品的稿件没有改动', '可返回作品列表重新打开，或稍后再试') } finally { setBusy(false) }
          }

          const goWorks = () => {
            if (!confirmDiscardAll('返回作品首页')) return false
            persistReadingPositionNow()
            resetWorkSession({ discardDrafts: true })
            clearEditorScratch()
            scratchRestoreRef.current = null
            const empty = { chapterId: '', source: 'empty', versionId: null, text: '', baseline: '' }
            editorRef.current = empty
            setEditor(empty)
            setView('works'); bundleRef.current = null; setBundle(null); setSelectedChapterId(''); setJob(null); setModal(null); setNotice(null)
            setWorkTab('write')
            loadWorks()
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
            if (view === 'work' && bundle) {
              setBusy(true)
              try {
                const next = await call('getWork', { workId: bundle.work.id })
                bundleRef.current = next
                setBundle(next)
                const cid = selectedChapterRef.current || selectedChapterId || next.work.selectedChapterId || next.chapters[0]?.id
                const latest = next.activeJob || (next.jobs && next.jobs[0]) || null
                const ed = editorRef.current
                const dirtyCurrent = ed.chapterId === cid && ed.text !== ed.baseline
                const matchingVersion = latest && latest.chapterId === cid && latest.versionId ? latest.versionId : undefined
                if (cid) {
                  setSelectedChapterId(cid)
                  if (dirtyCurrent) {
                    await loadText(next.work.id, cid, undefined)
                    showNotice('info', '已刷新作品；当前未保存修改已保留。')
                  } else {
                    await loadText(next.work.id, cid, matchingVersion)
                    showNotice('info', '已刷新作品与最新保存的版本。')
                  }
                }
                setJob(latest)
              } catch (error) { showError(error, '刷新作品', '当前界面里的未保存文字仍保留，已保存稿子没有改动', '可稍后再点“刷新”') } finally { setBusy(false) }
            } else await loadWorks()
          }

          const selectChapter = async event => {
            const cid = event && event.target && 'value' in event.target ? event.target.value : event
            if (!bundle || !cid || cid === selectedChapterId) return
            if (busy || jobRunning) return
            persistCurrentDraft()
            persistReadingPositionNow()
            pendingQuoteRef.current = null
            lookupSeqRef.current += 1
            setSelectionMenu(null); setLookupState(null); setHandoffFallback(null)
            setBusy(true); setNotice(null)
            try {
              const next = await call('openWork', { workId: bundle.work.id, chapterId: cid })
              bundleRef.current = next
              setBundle(next); setSelectedChapterId(cid); setJob(null)
              setVersionConflict(null); setWriterSheet(null)
              await loadText(next.work.id, cid)
            } catch (error) { showError(error, '切换章节', '当前章节的未保存修改仍保留在界面会话中', '可稍后重试或先保存当前章') } finally { setBusy(false) }
          }

          const openChapterFromTab = async cid => {
            if (!bundle || !cid) return
            if (cid === selectedChapterId) { setWorkTab('write'); return }
            persistCurrentDraft()
            persistReadingPositionNow()
            lookupSeqRef.current += 1
            setSelectionMenu(null); setLookupState(null); setHandoffFallback(null)
            setBusy(true); setNotice(null)
            try {
              const next = await call('openWork', { workId: bundle.work.id, chapterId: cid })
              bundleRef.current = next
              setBundle(next); setSelectedChapterId(cid); setJob(null)
              setVersionConflict(null); setWriterSheet(null)
              await loadText(next.work.id, cid)
              setWorkTab('write')
            } catch (error) { showError(error, '打开章节', '当前章节的未保存修改仍保留', '可稍后重试') } finally { setBusy(false) }
          }

          const saveGoal = async () => {
            if (!bundle || !selectedChapter) return false
            setBusy(true); setNotice(null)
            try {
              await call('saveGoal', { workId: bundle.work.id, chapterId: selectedChapter.id, goal: goalDraft })
              const next = await call('getWork', { workId: bundle.work.id })
              bundleRef.current = next
              setBundle(next)
              showNotice('success', '章节目标已保存。')
              return true
            } catch (error) { showError(error, '保存章节目标', '原有目标没有改动', '请检查后再点一次“保存本章目标”'); return false } finally { setBusy(false) }
          }

          const doSaveVersion = async force => {
            if (!bundle || !selectedChapter) return
            const ed = editorRef.current
            if (!ed.text.trim()) { showNotice('error', '正文为空，不能保存版本。'); return }
            setBusy(true); setNotice(null)
            try {
              if (!force) {
                const latest = await call('getChapter', { workId: bundle.work.id, chapterId: selectedChapter.id })
                const latestBase = editorBaseKey({ source: latest.source, versionId: latest.versionId })
                const currentBase = editorBaseKey(ed)
                if (latestBase !== currentBase) {
                  const ack = externalAckRef.current.get(selectedChapter.id)
                  if (!(ack && ack.baseKey === latestBase)) {
                    setVersionConflict({
                      reason: 'save', chapterId: selectedChapter.id,
                      latestVersionId: latest.versionId || null, latestSource: latest.source || 'empty', latestLabel: chapterDataLabel(latest),
                    })
                    setWriterSheet(null)
                    return
                  }
                }
              }
              const saved = await call('saveVersion', { workId: bundle.work.id, chapterId: selectedChapter.id, text: ed.text })
              removeChapterDrafts(bundle.work.id, selectedChapter.id)
              externalAckRef.current.delete(selectedChapter.id)
              setVersionConflict(null)
              const next = await call('getWork', { workId: bundle.work.id })
              bundleRef.current = next
              setBundle(next)
              await loadText(bundle.work.id, selectedChapter.id, saved.version.id, { ignoreDraft: true, forceLatest: true })
              showNotice('success', `已保存为 ${saved.version.id}（手动稿）。旧版本保持原样。`)
            } catch (error) { showError(error, '保存正文', '当前未保存的文字仍在编辑区，旧稿没有被改动', '可稍后再点“保存”，或先复制文字备份') } finally { setBusy(false) }
          }
          const saveManualVersion = () => doSaveVersion(false)

          const selectVersion = async value => {
            if (!bundle || !selectedChapter) return
            if (!confirmDiscard()) return
            setBusy(true); setNotice(null)
            try {
              const versionId = value === 'original' || value === '' ? null : value
              const result = await call('selectVersion', { workId: bundle.work.id, chapterId: selectedChapter.id, versionId })
              removeChapterDrafts(bundle.work.id, selectedChapter.id)
              externalAckRef.current.delete(selectedChapter.id)
              setVersionConflict(null)
              const next = await call('getWork', { workId: bundle.work.id })
              bundleRef.current = next
              setBundle(next)
              setEditorFrom(selectedChapter.id, result)
              showNotice('info', result.source === 'original' ? '正在阅读原文；原文不会被编辑覆盖。' : result.versionId ? `已选择旧稿 ${result.versionId}；旧稿不会被覆盖。` : '已选择空白底稿。')
            } catch (error) { showError(error, '切换底稿', '已保存的稿子都没有改动', '可刷新后重试') } finally { setBusy(false) }
          }

          const changeGenMode = mode => {
            setGenMode(mode)
            setGenTarget(mode === 'snippet' ? 300 : 1500)
          }

          const launchGeneration = async (mode, targetValue, instruction, options = {}) => {
            if (!bundle || !selectedChapter || jobRunning) return
            const target = Math.round(Number(targetValue) || 0)
            const min = mode === 'snippet' ? 100 : 300
            const max = mode === 'snippet' ? 1200 : 6000
            if (!Number.isFinite(target) || target < min || target > max) {
              showNotice('error', mode === 'snippet' ? '短片段目标字数需在 100–1200 之间。' : '整章草稿目标字数需在 300–6000 之间（建议至少 300）。'); return
            }
            setBusy(true); setNotice(null)
            try {
              const result = await call('generate', {
                workId: bundle.work.id, chapterId: selectedChapter.id, mode, targetChars: target, instruction,
              })
              setJob(result.job)
              if (options.openProgress) setWriterSheet('progress')
              showNotice('info', `生成任务已开始，目标约 ${target} 字。${options.openProgress ? '进度显示在“进度”面板。' : '可继续阅读，进度显示在正文区下方。'}`)
            } catch (error) { showError(error, '生成草稿', '已有章节和旧稿没有改动', '可检查模型设置或稍后重试') } finally { setBusy(false) }
          }
          const startGeneration = () => launchGeneration(genMode, genTarget, genInstruction)

          const changeAiKind = kind => {
            setAiKind(kind)
            if (kind === 'snippet') setGenTarget(prev => { const n = Number(prev); return n >= 100 && n <= 1200 ? n : 300 })
            else setGenTarget(prev => { const n = Number(prev); return n >= 300 && n <= 6000 ? n : 1500 })
          }
          const launchAiWrite = async () => {
            if (!bundle || !selectedChapter || jobRunning) return
            if (aiKind === 'snippet' || aiKind === 'chapter') {
              await launchGeneration(aiKind, genTarget, genInstruction, { openProgress: true })
              return
            }
            if (aiKind === 'batch') {
              const count = Math.max(1, Math.min(100, Math.round(Number(batchCount) || 1)))
              const target = Math.round(Number(genTarget) || 0)
              if (!Number.isFinite(target) || target < 300 || target > 6000) { showNotice('error', '连写每章目标字数需在 300–6000 之间。'); return }
              setBusy(true); setNotice(null)
              try {
                const result = await call('startBatch', {
                  workId: bundle.work.id, startChapterId: selectedChapter.id, count, targetChars: target,
                  instruction: genInstruction, autoReview: false, reviewInstructions: '',
                })
                setBatchInfo(result?.batch || null)
                setWriterSheet('progress')
                showNotice('info', `连写已开始：从 ${selectedChapter.id} 起，最多 ${count} 章。只会在作者已确认章纲并批准的范围内生成；每章写完即时保存，可在进度面板查看。`)
              } catch (error) { showError(error, '开始连写', '已写好的章节和旧稿没有改动', '可检查已确认的章节范围或稍后重试') } finally { setBusy(false) }
              return
            }
            if (aiKind === 'rewrite') {
              const target = Math.round(Number(genTarget) || 0)
              if (!Number.isFinite(target) || target < 300 || target > 6000) { showNotice('error', '重写目标字数需在 300–6000 之间。'); return }
              setBusy(true); setNotice(null)
              try {
                const res = await call('rewriteChapter', { workId: bundle.work.id, chapterId: selectedChapter.id, instructions: genInstruction || '', targetChars: target })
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
            const token = `${finalJob.jobId}:${finalJob.status}`
            if (terminalSyncRef.current.has(token)) return
            terminalSyncRef.current.add(token)
            try {
              const next = await call('getWork', { workId: finalJob.workId })
              bundleRef.current = next
              setBundle(next)
              const cid = selectedChapterRef.current || next.work.selectedChapterId
              let keptDraft = false
              if (cid && finalJob.chapterId === cid && finalJob.versionId) {
                const ed = editorRef.current
                if (ed.chapterId === cid && ed.text !== ed.baseline) {
                  keptDraft = true
                  setVersionConflict({
                    reason: 'external-live', chapterId: cid,
                    latestVersionId: finalJob.versionId, latestSource: 'version', latestLabel: `版本 ${finalJob.versionId}`,
                  })
                } else {
                  await loadText(finalJob.workId, cid, finalJob.versionId)
                }
              }
              if (finalJob.status === 'done') {
                showNotice('success', finalJob.versionId
                  ? `已生成并保存为 ${finalJob.versionId}。${keptDraft ? '当前未保存修改已保留；请在提示条选择保留修改或载入新版本。' : '可在上方阅读或继续编辑；旧稿仍保留。'}`
                  : '生成已完成；没有新的正文版本。')
              } else if (finalJob.status === 'cancelled') {
                showNotice('info', finalJob.versionId ? `已停止生成，已输出内容保留为残稿 ${finalJob.versionId}。` : '已停止生成。模型尚未输出正文，未产生新版本。')
              } else {
                const partial = finalJob.versionId ? `；已输出内容保留为残稿 ${finalJob.versionId}` : ''
                showNotice('error', `生成失败：${finalJob.error?.message || '未知错误'}${partial}。可点击“重试”重新请求。`)
              }
            } catch (error) { showError(error, '这一步', '已有内容没有改动', '请稍后再试一次') }
          }

          const conflictTakeLatest = async () => {
            if (!bundle || !versionConflict) return
            const info = versionConflict
            const cid = info.chapterId || selectedChapterId
            setVersionConflict(null)
            setWriterSheet(null)
            setBusy(true); setNotice(null)
            try {
              removeChapterDrafts(bundle.work.id, cid)
              externalAckRef.current.delete(cid)
              const next = await call('getWork', { workId: bundle.work.id })
              bundleRef.current = next
              setBundle(next)
              await loadText(bundle.work.id, cid, info.latestVersionId || undefined, { ignoreDraft: true, forceLatest: true })
              showNotice('info', `已载入最新版本${info.latestLabel ? `（${info.latestLabel}）` : ''}，未保存的旧草稿已放弃。`)
            } catch (error) { showError(error, '载入最新版本', '你原来的未保存文字仍在当前界面会话中', '可重新点“刷新”或选择保留修改') } finally { setBusy(false) }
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
          const renderHome = () => {
            const lastWork = works.find(item => item.id === prefs.lastWorkId) || null
            const lastChapter = prefs.lastChapterTitle || (prefs.lastChapterId ? `上次章节 · ${prefs.lastChapterId}` : '回到上次章节')
            return h('div', { className: 'nw-home' },
              h('div', { className: 'nw-home-inner' },
                h(Notice, { notice, onDismiss: () => setNotice(null) }),
                h('div', { className: 'nw-home-heading' },
                  h('div', null,
                    h('h1', { className: 'nw-home-title' }, '我的作品'),
                    h('div', { className: 'nw-home-sub' }, '继续写作、整理资料，或从本地导入一本已有小说。')),
                  h('div', { className: 'nw-home-actions' },
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, title: '查看写作、连写、拆书与审稿任务', onClick: () => { setNotice(null); setView('tasks') } }, '任务'),
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, title: '打开学徒入口', onClick: () => { setNotice(null); setView('apprentice') } }, '学徒'),
                    h('button', { type: 'button', className: 'nw-btn', disabled: busy, onClick: () => openImport('both') }, '导入 TXT / MD'),
                    h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: () => { setNotice(null); setModal('new') } }, '＋ 新建作品'))),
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
                !loading && works.length > 0 ? h('section', { 'aria-label': '作品书架' },
                  h('div', { className: 'nw-shelf-head' },
                    h('div', { className: 'nw-section-title' }, `书架 · ${works.length} 部`),
                    h('span', { className: 'nw-muted nw-small' }, '点击作品进入工作台')),
                  h('div', { className: 'nw-shelf' }, works.map(work => h('button', {
                    key: work.id, type: 'button', className: 'nw-shelf-card', disabled: busy,
                    'aria-label': `打开作品 ${work.title}`, onClick: () => openWork(work.id),
                  },
                  h('div', { className: 'nw-shelf-top' },
                    h('div', { className: 'nw-shelf-mark' }, String(work.title || '书').trim().slice(0, 1) || '书'),
                    h('span', { className: 'nw-tag' }, kindText(work.kind))),
                  h('div', { className: 'nw-shelf-title' }, work.title),
                  h('div', { className: 'nw-shelf-meta' }, `${work.author || '未填作者'} · ${work.chapterCount || 0} 章`),
                  h('div', { className: 'nw-shelf-foot' },
                    h('span', { className: 'nw-muted nw-small' }, `更新于 ${fmtTime(work.updatedAt)}`),
                    work.purpose ? h('span', { className: 'nw-tag' }, purposeText(work.purpose)) : null,
                    work.id === prefs.lastWorkId ? h('span', { className: 'nw-tag nw-tag-accent' }, '最近打开') : null,
                    work.splitNeedsManualAttention ? h('span', { className: 'nw-tag nw-tag-accent' }, '待手动分章') : null))))) : null))
          }

          const renderApprentice = () => h(ApprenticeView, {
            call, notice, onDismissNotice: () => setNotice(null),
            onImport: () => openImport('learn'),
            onBackHome: goWorks,
          })

          const renderTasks = () => h(TaskCenter, {
            call,
            works,
            initialWorkId: bundle?.work?.id || '',
            onOpenTask: (task, versionId) => openWork(task.workId, task.chapterId || undefined, null, versionId),
            onBack: () => {
              if (bundleRef.current) setView('work')
              else goWorks()
            },
          })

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
            const hideCandidates = [...MAIN_TABS.filter(([key]) => key !== 'write'), ...MAIN_EXTRA_TABS]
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
            const pct = job.status === 'done' ? 100 : Math.min(95, Math.max(4, Math.round((job.chars || 0) / Math.max(1, target * 1.1) * 100)))
            const attemptItems = (job.attempts || []).map(attempt => h('li', { key: attempt.index, className: attempt.status },
              h('div', { className: 'nw-row-between' },
                h('span', null, `第 ${attempt.index} 次${attempt.role === 'fallback' ? '（备用）' : '（主模型）'}：${attempt.provider}/${attempt.model}`),
                h('span', null, attempt.status === 'done' ? '成功' : attempt.status === 'running' ? '调用中' : attempt.status === 'cancelled' ? '已停止' : '失败')),
              attempt.error ? h('div', null, `${attempt.error.llmCode ? `[${attempt.error.llmCode}] ` : ''}${attempt.error.message || ''}`) : null,
              attempt.status === 'done' ? h('div', null, usageLine(attempt.usage, '该次用量')) : null))
            return h('div', { className: 'nw-card', 'aria-live': 'polite' },
              h('div', { className: 'nw-row-between' },
                h('div', { className: 'nw-section-title' }, '生成进度'),
                h('span', { className: `nw-tag ${job.status === 'done' ? 'nw-tag-accent' : job.status === 'failed' ? 'nw-tag-error' : ''}` }, statusText(job))),
              h('div', { className: 'nw-muted nw-small' }, `${job.mode === 'snippet' ? '短片段' : '整章草稿'} · 目标约 ${job.request?.targetChars || '?'} 字 · 已接收 ${job.chars || 0} 字`),
              h('div', { className: 'nw-progress', role: 'progressbar', 'aria-label': '生成进度', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct },
                h('div', { className: `nw-progress-fill ${running && !job.chars ? 'indeterminate' : ''}`, style: { width: `${running && !job.chars ? 36 : pct}%` } })),
              job.actual ? h('div', { className: 'nw-muted nw-small' }, `实际调用：${job.actual.provider}/${job.actual.model}`) : null,
              attemptItems.length ? h('ul', { className: 'nw-attempts' }, attemptItems) : null,
              job.status === 'done' && job.versionId ? h('div', { className: 'nw-alert nw-alert-success' }, `正文已先保存为 ${job.versionId}。`) : null,
              job.error ? h('div', { className: 'nw-alert nw-alert-error', role: 'alert' },
                h('div', null, job.error.message || '生成失败。'),
                job.error.details?.llmCode || job.error.details?.status ? h('div', { className: 'nw-small' }, `错误码：${job.error.details?.llmCode || ''}${Number.isFinite(job.error.details?.status) ? ` · HTTP ${job.error.details.status}` : ''}`) : null,
                job.versionId ? h('div', { className: 'nw-small' }, `已输出内容已保留为不完整草稿 ${job.versionId}，可在上方继续阅读或编辑。`) : null,
                job.partialSaved && job.versionId ? null : h('div', { className: 'nw-small' }, '没有可保留的输出正文。')) : null,
              h('div', { className: 'nw-muted nw-small' }, usageLine(job.usage, '本次用量')),
              job.saveError ? h('div', { className: 'nw-alert nw-alert-error' }, `残稿保存失败：${job.saveError}`) : null,
              h('div', { className: 'nw-row' },
                running ? h('button', { type: 'button', className: 'nw-btn nw-btn-danger', onClick: cancelGeneration }, '停止生成') : null,
                !running ? h('button', { type: 'button', className: 'nw-btn', onClick: retryGeneration }, '重试') : null,
                running ? h('span', { className: 'nw-muted nw-small' }, '停止后已输出内容会保留为残稿。') : null))
          }

          const renderVersionControls = () => {
            if (!selectedChapter) return null
            const options = []
            if (selectedChapter.hasOriginal) options.push({ value: 'original', label: '原文' })
            ;(selectedChapter.versions || []).slice().reverse().forEach(version => options.push({ value: version.id, label: versionLabel(version) }))
            if (options.length === 0) options.push({ value: '', label: '空白底稿' })
            const currentValue = editor.source === 'original' ? 'original' : (editor.versionId || '')
            return h('div', { className: 'nw-field' },
              h('span', { className: 'nw-label' }, '阅读 / 选择底稿（旧稿不覆盖）'),
              h('div', { className: 'nw-row', role: 'group', 'aria-label': '选择章节底稿或旧稿' }, options.map(option => h('button', {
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
            const queryText = chapterQuery.trim().toLowerCase()
            const matches = queryText ? chapters.filter(item => `${item.title} ${item.id}`.toLowerCase().includes(queryText)).slice(0, 8) : []
            const versionOptions = []
            if (selectedChapter?.hasOriginal) versionOptions.push({ value: 'original', label: '原文' })
            ;(selectedChapter?.versions || []).slice().reverse().forEach(version => versionOptions.push({ value: version.id, label: `${version.id} · ${versionKindText(version)} · ${version.chars || 0} 字` }))
            if (versionOptions.length === 0) versionOptions.push({ value: '', label: '空白底稿' })
            const currentVersionValue = editor.source === 'original' ? 'original' : (editor.versionId || '')
            const jump = cid => {
              setChapterQuery(''); setChapterSearchOpen(false)
              if (cid && cid !== selectedChapterId) selectChapter(cid)
            }
            const controls = []
            if (focusMode) {
              controls.push(h('button', { key: 'exit-focus', type: 'button', className: 'nw-btn nw-btn-small nw-btn-primary', onClick: toggleFocus }, '退出专注'))
              controls.push(h('div', { key: 'title', className: 'nw-writer-title' }, selectedChapter ? selectedChapter.title : '正文'))
              controls.push(h('button', { key: 'prev', type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || jobRunning || !prevChapter, title: prevChapter ? `上一章：${prevChapter.title}` : '已是第一章', 'aria-label': '上一章', onClick: () => prevChapter && jump(prevChapter.id) }, '‹'))
              controls.push(h('button', { key: 'next', type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || jobRunning || !nextChapter, title: nextChapter ? `下一章：${nextChapter.title}` : '已是最后一章', 'aria-label': '下一章', onClick: () => nextChapter && jump(nextChapter.id) }, '›'))
              return h('div', { className: 'nw-writer-top' }, controls)
            }
            controls.push(h('button', {
              key: 'chapters', type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost',
              'aria-label': leftCollapsed ? '展开章节列表' : '收起章节列表', 'aria-expanded': !leftCollapsed,
              title: leftCollapsed ? '展开章节列表' : '收起章节列表', onClick: toggleLeft,
            }, '☰'))
            controls.push(h('div', { key: 'title', className: 'nw-writer-title', title: selectedChapter ? selectedChapter.title : '' }, selectedChapter ? selectedChapter.title : '正文'))
            controls.push(h('div', { key: 'search', className: 'nw-chapter-search', onBlur: event => { if (!event.currentTarget.contains(event.relatedTarget)) setChapterSearchOpen(false) } },
              h('input', {
                className: 'nw-input', value: chapterQuery, placeholder: '搜索章节…', 'aria-label': '搜索章节',
                onFocus: () => { if (chapterQuery.trim()) setChapterSearchOpen(true) },
                onChange: event => { setChapterQuery(event.target.value); setChapterSearchOpen(true) },
                onKeyDown: event => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    if (matches[0]) jump(matches[0].id)
                  } else if (event.key === 'Escape') { setChapterSearchOpen(false) }
                },
              }),
              chapterSearchOpen && chapterQuery.trim() ? h('div', { className: 'nw-chapter-search-pop', role: 'listbox', 'aria-label': '匹配的章节' },
                matches.length > 0 ? matches.map(item => h('button', {
                  key: item.id, type: 'button', role: 'option', className: 'nw-chapter-search-item',
                  onMouseDown: event => event.preventDefault(), onClick: () => jump(item.id),
                }, h('span', null, item.title), h('em', null, item.id))) : h('div', { className: 'nw-muted nw-small', style: { padding: '6px 8px' } }, '没有匹配的章节')) : null))
            controls.push(h('button', { key: 'prev', type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || jobRunning || !prevChapter, title: prevChapter ? `上一章：${prevChapter.title}` : '已是第一章', onClick: () => prevChapter && jump(prevChapter.id) }, '‹ 上一章'))
            controls.push(h('button', { key: 'next', type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || jobRunning || !nextChapter, title: nextChapter ? `下一章：${nextChapter.title}` : '已是最后一章', onClick: () => nextChapter && jump(nextChapter.id) }, '下一章 ›'))
            controls.push(h('button', { key: 'add', type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, title: '新增章节', onClick: () => { setNotice(null); setModal('addChapter') } }, '＋ 新增'))
            controls.push(h('span', { key: 'grow', className: 'nw-writer-grow' }))
            controls.push(h('button', { key: 'goal', type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || !selectedChapter, title: '编辑本章目标（作者确认后保存）', onClick: () => { setNotice(null); setModal('goal') } }, '章节目标'))
            controls.push(h('select', {
              key: 'version', className: 'nw-select nw-version-select', value: currentVersionValue, disabled: busy || !selectedChapter,
              'aria-label': '选择阅读底稿或旧稿', title: '切换底稿或旧稿（旧稿不会覆盖）',
              onChange: event => { const value = event.target.value; if (value !== currentVersionValue) selectVersion(value) },
            }, versionOptions.map(option => h('option', { key: option.value || 'empty', value: option.value }, option.label))))
            controls.push(h('button', { key: 'focus', type: 'button', className: 'nw-btn nw-btn-small', title: '专注模式：只留正文和必要操作', onClick: toggleFocus }, '专注'))
            return h('div', { className: 'nw-writer-top' }, controls)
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
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: () => { setNotice(null); setModal('addChapter') } }, '＋ 新增章节'))))
            return h('div', { className: 'nw-editor-scroll', ref: editorScrollRef, onScroll: handleEditorScroll },
              h('div', { className: 'nw-editor-paper', 'data-theme': reader.theme, 'data-bg': reader.background, style: paperStyle },
                h('div', { className: 'nw-paper-head' },
                  h('div', { className: 'nw-paper-title' }, chapter.title),
                  h('div', { className: 'nw-paper-meta' }, `${chapter.id} · ${editor.source === 'original' ? '原文' : editor.versionId ? `底稿 ${editor.versionId}` : '空白底稿'}${dirty ? ' · 未保存草稿' : ''}`)),
                editor.source === 'original'
                  ? h('div', { className: 'nw-muted nw-small', style: { marginBottom: 12, opacity: .7 } }, '原文只读保留；编辑后保存会新建版本，不会覆盖原文。')
                  : null,
                h(EditableText, {
                  value: editor.text, disabled: busy, apiRef: editableApiRef,
                  onChange: handleEditorChange, onSelectionChange: handleEditorSelection,
                  placeholder: editor.source === 'original' ? '当前显示导入原文。原文只读保留，编辑后保存只会创建新的草稿。' : '在这里写正文…',
                  ariaLabel: '章节正文编辑器',
                })))
          }

          const openReviewFromWriter = () => {
            if (dirty) showNotice('info', '当前有未保存修改；审稿使用已保存的版本，草稿会保留。')
            setWriterSheet(null)
            setChapterSearchOpen(false)
            setWorkTab('review')
          }

          const renderWriterBottom = () => h('div', { className: 'nw-writer-bottom' },
            h('span', { className: 'nw-writer-count', title: `含空白 ${editor.text.length} 字符` }, `${wordCount} 字`),
            h('span', { className: `nw-writer-status ${dirty ? 'is-dirty' : ''}` }, dirty ? '未保存草稿' : (busy ? '处理中…' : '已保存')),
            h('button', {
              type: 'button', className: `nw-btn ${dirty ? 'nw-btn-primary' : ''}`, disabled: busy || !dirty || !editor.text.trim(),
              title: '保存为新的一稿（旧稿保留），旧稿保留', onClick: saveManualVersion,
            }, '保存'),
            h('button', {
              type: 'button', className: `nw-btn ${selectionMenu ? 'nw-btn-primary' : ''}`, disabled: busy || !selectedChapter,
              'aria-haspopup': 'menu', 'aria-expanded': Boolean(selectionMenu),
              title: '选段菜单：查人物及原文，或带到 DSH 讨论（也可直接在正文选中一段）',
              onClick: openSelectionMenuFromButton,
            }, '选段'),
            h('button', {
              type: 'button', className: `nw-btn ${writerSheet === 'ai' ? 'nw-btn-primary' : ''}`, disabled: busy || !selectedChapter,
              'aria-expanded': writerSheet === 'ai', title: '展开 AI 写作：短段、整章、连写、重写',
              onClick: () => setWriterSheet(writerSheet === 'ai' ? null : 'ai'),
            }, jobRunning ? h('span', { className: 'nw-writer-running' }, h('span', { className: 'nw-writer-dot' }), 'AI 写作') : 'AI 写作'),
            h('button', { type: 'button', className: 'nw-btn', disabled: busy || jobRunning || !selectedChapter, title: '用已保存版本审稿或改稿；未保存草稿会保留', onClick: openReviewFromWriter }, '审稿'),
            h('button', {
              type: 'button', className: `nw-btn ${writerSheet === 'progress' ? 'nw-btn-primary' : ''}`, disabled: !selectedChapter,
              'aria-expanded': writerSheet === 'progress', title: '查看当前章与生成任务、连写进度',
              onClick: () => setWriterSheet(writerSheet === 'progress' ? null : 'progress'),
            }, jobRunning ? h('span', { className: 'nw-writer-running' }, h('span', { className: 'nw-writer-dot' }), '进度') : '进度'),
            h('span', { className: 'nw-writer-grow' }),
            h('button', {
              type: 'button', className: `nw-btn ${writerSheet === 'settings' ? 'nw-btn-primary' : ''}`,
              'aria-expanded': writerSheet === 'settings', title: '阅读设置：字体、字号、行距、段距、缩进、宽度、配色与背景',
              onClick: () => setWriterSheet(writerSheet === 'settings' ? null : 'settings'),
            }, 'Aa 阅读'))

          const renderAiSheet = () => {
            const options = [
              ['snippet', '短段', '生成约 100–1200 字的小段草稿'],
              ['chapter', '整章', '生成完整一章草稿（300–6000 字）'],
              ['batch', '连写', '在已批准范围内从当前章连续写多章'],
              ['rewrite', '重写', '按本次要求重写当前章，旧稿保留'],
            ]
            const hints = {
              snippet: '这一小段想看的场景、语气或必须包含的细节；留空则按作品资料与章节目标写。',
              chapter: '本章想推进的情节、语气或必须包含的细节；留空则按作品资料与章节目标写。',
              batch: '本批统一要求；每章仍按各自章纲推进。只有已确认章纲并批准的连续章节才会生成。',
              rewrite: '重写方向，例如：节奏更紧凑、加强对话交锋、去掉解释；旧版本全部保留。',
            }
            const launchLabel = { snippet: '生成短段', chapter: '生成整章', batch: '开始连写', rewrite: '开始重写' }[aiKind]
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
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: jobRunning || busy, onClick: launchAiWrite }, jobRunning ? '正在生成…' : launchLabel),
                  jobRunning
                    ? h('span', { className: 'nw-muted nw-small' }, '当前有生成任务，可在“进度”查看或停止。')
                    : h('span', { className: 'nw-muted nw-small' }, aiKind === 'batch'
                      ? '仅使用已确认章纲并批准的连续范围；未批准会直接提示。'
                      : aiKind === 'rewrite'
                        ? '调用现有整章重写（写作模型）；原稿与旧版本保留。'
                        : '默认跟随 DSH 当前模型；成功正文先保存为新版本，失败或停止保留残稿。')))
            )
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
                job ? renderJobPanel() : h('div', { className: 'nw-muted nw-small' }, '当前没有生成任务。可在底部“AI 写作”发起短段、整章、连写或重写。'),
                batchInfo ? h('div', { className: 'nw-info-card' },
                  h('div', { className: 'nw-section-title' }, '连写批次'),
                  h('div', { className: 'nw-muted nw-small' }, `${batchInfo.batchId || ''} · ${statusLabels[batchInfo.status] || batchInfo.status || '未知'} · 已完成 ${batchInfo.progress?.done ?? 0} / ${batchInfo.progress?.total ?? '?'}${batchInfo.cursor?.chapterId ? ` · 当前 ${batchInfo.cursor.chapterId}` : ''}`),
                  batchInfo.pauseReason?.message ? h('div', { className: 'nw-small' }, batchInfo.pauseReason.message) : null,
                  h('div', { className: 'nw-row' },
                    h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setWriterSheet(null); setWorkTab('memory') } }, '查看与控制连写批次'))) : null,
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setWriterSheet(null); setWorkTab('history') } }, '历史版本'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setWriterSheet(null); setWorkTab('review') } }, '审稿与改稿')),
                h('details', { className: 'nw-details' }, h('summary', null, '详情（保存位置）'), h('div', { className: 'nw-details-body' }, `数据目录：novel-workshop-data/works/bundle.work.id · 原文与每次保存的稿子分别保存，旧稿只选不删。`)))
            )
          }

          const renderSettingsSheet = () => {
            const rangeRow = (label, key, min, max, step, format) => h('label', { key, className: 'nw-range-row' },
              h('span', null, label),
              h('input', { type: 'range', min, max, step, value: reader[key], onChange: event => updateReader({ [key]: Number(event.target.value) }) }),
              h('span', { className: 'nw-range-val' }, format(reader[key])))
            return h(React.Fragment, null,
              h('div', { className: 'nw-writer-backdrop', onClick: () => setWriterSheet(null) }),
              h('div', { className: 'nw-writer-sheet is-side', role: 'dialog', 'aria-label': '阅读设置' },
                h('div', { className: 'nw-sheet-head' },
                  h('div', { className: 'nw-sheet-title' }, '阅读设置'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭阅读设置', onClick: () => setWriterSheet(null) }, '×')),
                h('fieldset', { className: 'nw-reader-section' },
                  h('legend', null, '配色'),
                  h('div', { className: 'nw-row' }, READER_THEMES.map(([value, label]) => h('button', {
                    key: value, type: 'button', className: 'nw-chip', 'aria-pressed': reader.theme === value,
                    onClick: () => updateReader({ theme: value }),
                  }, label)))),
                h('fieldset', { className: 'nw-reader-section' },
                  h('legend', null, '背景'),
                  h('div', { className: 'nw-row' }, READER_BACKGROUNDS.map(([value, label]) => h('button', {
                    key: value, type: 'button', className: 'nw-chip', 'aria-pressed': reader.background === value,
                    onClick: () => updateReader({ background: value }),
                  }, label)))),
                field('字体', h('select', { className: 'nw-select', value: reader.font, onChange: event => updateReader({ font: event.target.value }) },
                  h('option', { value: 'system' }, '系统默认'),
                  h('option', { value: 'hei' }, '黑体'),
                  h('option', { value: 'serif' }, '宋体（衬线）'),
                  h('option', { value: 'kai' }, '楷体'))),
                rangeRow('字号', 'fontSize', 13, 28, 1, value => `${value} px`),
                rangeRow('行距', 'lineHeight', 1.3, 2.6, 0.1, value => Number(value).toFixed(1)),
                rangeRow('段距', 'paraGap', 0, 2, 0.05, value => `${Number(value).toFixed(2)} em`),
                rangeRow('首行缩进', 'indent', 0, 4, 0.5, value => `${Number(value).toFixed(1)} em`),
                rangeRow('正文宽度', 'width', 520, 1100, 20, value => `${value} px`),
                h('div', { className: 'nw-row' },
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => updateReader(READER_DEFAULTS) }, '恢复默认'),
                  h('span', { className: 'nw-muted nw-small' }, '只保存在本机界面偏好中，不写入作品数据。')))
            )
          }

          // V0.6-07: selection menu actions (lookup + native DSH handoff) and renderers.
          const openSelectionMenuFromButton = () => {
            if (busy || !selectedChapter) return
            const ed = editorRef.current
            const workId = bundleRef.current?.work?.id
            let menuSelection = null
            let rect = null
            try {
              const captured = editableApiRef.current?.getSelection?.()
              if (captured && !captured.collapsed) {
                menuSelection = captured
                const current = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null
                if (current && current.rangeCount) rect = current.getRangeAt(0).getBoundingClientRect()
              }
            } catch {}
            if (!menuSelection && workId && ed.chapterId) {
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

          const runSelectionDiscuss = async menu => {
            const ed = editorRef.current
            const work = bundleRef.current?.work
            if (!work || !ed.chapterId) return
            persistCurrentDraft()
            persistReadingPositionNow()
            persistEditorScratch()
            const dirtyNow = ed.text !== ed.baseline
            const chapter = (bundleRef.current?.chapters || []).find(item => item.id === ed.chapterId) || null
            const versionLabel = ed.source === 'original' ? '导入原文' : ed.versionId ? `已保存版本 ${ed.versionId}` : '空白底稿（尚无已保存版本）'
            const contextText = buildDshHandoffText({
              workTitle: work.title, workId: work.id, chapterTitle: chapter?.title || '',
              chapterId: ed.chapterId, versionLabel, dirty: dirtyNow,
              selectionText: menu?.text || '', selection: menu?.selection || null,
            })
            setSelectionMenu(null)
            setHandoffFallback(null)
            const copied = await copyTextToClipboard(contextText)
            let requestedOpen = false
            const uiWorkspace = serviceOf(ctx, 'uiWorkspace')
            if (uiWorkspace && typeof uiWorkspace.startSession === 'function') {
              let readyToOpen = true
              try {
                const workspaces = serviceOf(ctx, 'workspaces')
                const snapshot = workspaces?.list?.getSnapshot?.()
                if (snapshot && (snapshot.phase !== 'ready' || !Array.isArray(snapshot.items) || snapshot.items.length === 0)) readyToOpen = false
              } catch {}
              if (readyToOpen) {
                try {
                  uiWorkspace.startSession(undefined, { prompt: contextText, whenDraftExists: 'append' })
                  requestedOpen = true
                } catch {}
              }
            }
            if (requestedOpen) {
              showNotice('info', copied
                ? '已复制选段上下文到剪贴板，并已调用 DSH 打开原生对话（尝试填入未发送草稿）。宿主异步处理，当前无法确认是否已填入：请到对话输入框查看，已出现即可直接讨论，未出现请粘贴剪贴板内容。不会自动发送。'
                : '已调用 DSH 尝试打开原生对话并填入未发送草稿，但无法确认是否成功，剪贴板写入也失败。请手动复制下方上下文后粘贴到对话。')
              if (!copied) setHandoffFallback(contextText)
            } else if (copied) {
              showNotice('success', '已复制选段上下文。请切到 DSH 原生对话粘贴后讨论；回到“小说工作室”时未保存文字、选区和位置会保留。')
            } else {
              setHandoffFallback(contextText)
              showNotice('error', '未能写入剪贴板，也没有可用的原生对话入口。请手动复制下方上下文，再去 DSH 原生对话粘贴。')
            }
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
              ? `已选中 ${selectionMenu.text.length} 字 · ${selectionMenu.text.replace(/\s+/g, ' ').slice(0, 18)}${selectionMenu.text.length > 18 ? '…' : ''}`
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
                  else if (item.id === 'discuss') runSelectionDiscuss(selectionMenu)
                },
              }, item.label)))
          }

          const renderHandoffFallback = () => {
            if (!handoffFallback) return null
            return h(React.Fragment, null,
              h('div', { className: 'nw-writer-backdrop', onClick: () => setHandoffFallback(null) }),
              h('div', { className: 'nw-writer-sheet is-ai', role: 'dialog', 'aria-label': '选段上下文' },
                h('div', { className: 'nw-sheet-head' },
                  h('div', { className: 'nw-sheet-title' }, '选段上下文（请手动复制）'),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', 'aria-label': '关闭', onClick: () => setHandoffFallback(null) }, '×')),
                h('textarea', { className: 'nw-textarea', rows: 10, readOnly: true, value: handoffFallback, 'aria-label': '选段上下文文本' }),
                h('div', { className: 'nw-muted nw-small' }, '复制后切到 DSH 原生对话粘贴即可；这里只包含当前作品、章节、版本、选段与是否未保存。')))
          }

          const renderLookupPanel = () => {
            if (!lookupState) return null
            const state = lookupState
            const result = state.result
            const section = (title, items, renderItem) => (Array.isArray(items) && items.length
              ? h('div', { className: 'nw-lookup-section' },
                h('div', { className: 'nw-section-title' }, `${title} · ${items.length}`),
                items.map(renderItem))
              : null)
            const scopeLine = state.selectionText
              ? `选段：${state.selectionText.replace(/\s+/g, ' ').slice(0, 60)}${state.selectionText.length > 60 ? '…' : ''}`
              : `当前章：${selectedChapter?.title || state.chapterId}（未选中文字）`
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
                    h('div', { className: 'nw-muted nw-small' }, `${entry.chapterId} · ${entry.chapterTitle || ''}`),
                    entry.state ? h('div', null, `状态：${entry.state}`) : null,
                    entry.knowledge ? h('div', null, `所知：${entry.knowledge}`) : null,
                    entry.relationships ? h('div', null, `关系：${entry.relationships}`) : null,
                    entry.quote ? h('div', { className: 'nw-lookup-quote' }, `“${entry.quote}”`) : null,
                    entry.chapterId && entry.chapterId !== state.chapterId
                      ? h('div', null, h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openChapterFromLookup(entry.chapterId) }, `打开 ${entry.chapterId}`))
                      : null)))),
                section('设定', result.settings, (item, index) => h('div', { key: `${item.label}-${index}`, className: 'nw-lookup-item' },
                  h('div', { className: 'nw-row' },
                    h('span', { className: 'nw-tag nw-tag-accent' }, item.label),
                    h('span', { className: 'nw-muted nw-small' }, item.chapterId ? `${item.chapterId} · ${item.chapterTitle || ''}` : item.source)),
                  h('div', null, item.text),
                  item.quote ? h('div', { className: 'nw-lookup-quote' }, `“${item.quote}”`) : null,
                  item.chapterId && item.chapterId !== state.chapterId
                    ? h('div', null, h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openChapterFromLookup(item.chapterId) }, `打开 ${item.chapterId}`))
                    : null)),
                section('学习笔记', result.archiveHits, (hit, index) => h('div', { key: `${hit.type}-${hit.section}-${index}`, className: 'nw-lookup-item' },
                  h('div', { className: 'nw-row' },
                    h('span', { className: 'nw-tag' }, hit.sectionLabel || '档案'),
                    h('strong', { style: { minWidth: 0, overflowWrap: 'anywhere' } }, hit.title)),
                  hit.chapterId ? h('div', { className: 'nw-muted nw-small' }, `${hit.chapterId} · ${hit.chapterTitle || ''}`) : null,
                  hit.text ? h('div', null, hit.text) : null,
                  (hit.evidence || []).map((evidence, evidenceIndex) => h('div', { key: `${evidence.chapterId}-${evidenceIndex}` },
                    evidence.quote ? h('div', { className: 'nw-lookup-quote' }, `${evidence.chapterId ? `[${evidence.chapterId}] ` : ''}“${evidence.quote}”`) : null,
                    evidence.chapterId && evidence.chapterId !== state.chapterId
                      ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openChapterFromLookup(evidence.chapterId) }, `打开 ${evidence.chapterId}`)
                      : null)),
                  hit.type === 'chapter' && hit.chapterId && hit.chapterId !== state.chapterId
                    ? h('div', null, h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => openChapterFromLookup(hit.chapterId) }, `打开 ${hit.chapterId}`))
                    : null)),
                section('原文/章节出处', result.occurrences, (hit, index) => h('button', {
                  key: `${hit.chapterId}-${hit.source}-${hit.start}-${index}`, type: 'button', className: 'nw-lookup-source',
                  title: '打开出处并定位这段文字',
                  onClick: () => openLookupSource(hit),
                },
                  h('div', { className: 'nw-row' },
                    h('strong', null, `${hit.chapterTitle || hit.chapterId}`),
                    h('span', { className: 'nw-tag' }, `${hit.chapterId} · ${hit.sourceLabel}`),
                    hit.character ? h('span', { className: 'nw-tag nw-tag-accent' }, hit.character) : null),
                  h('div', { className: 'nw-lookup-quote' }, hit.quote),
                  h('div', { className: 'nw-muted nw-small' }, hit.kind === 'selection' ? '与选段文字相同' : '人物出现处'))),
                (result.notes || []).map((note, index) => h('div', { key: index, className: 'nw-muted nw-small' }, note))) : null)
          }

          const renderWriterShell = () => {
            const warnings = bundle?.work?.source?.warnings || []
            const sheets = writerSheet === 'ai' ? renderAiSheet() : writerSheet === 'progress' ? renderProgressSheet() : writerSheet === 'settings' ? renderSettingsSheet() : null
            return h('div', { className: 'nw-writer-shell', ref: writerShellRef },
              h(React.Fragment, null, renderWriterTop()),
              warnings.length ? h('div', { className: 'nw-alert nw-alert-warn nw-writer-alert', role: 'status' }, warnings.join('；')) : null,
              renderConflictBanner(),
              notice ? h('div', { className: 'nw-writer-notice' }, h(Notice, { notice, onDismiss: () => setNotice(null) })) : null,
              renderWriterMiddle(),
              selectedChapter ? renderWriterBottom() : null,
              renderSelectionMenu(),
              renderLookupPanel(),
              renderHandoffFallback(),
              sheets)
          }

          const renderWork = () => {
            if (!bundle) return null
            const work = bundle.work
            const chapter = selectedChapter
            const active = work.selectedChapterId || selectedChapterId
            const nextNumber = (bundle.chapters || []).reduce((max, item) => Math.max(max, Number(String(item.id).replace(/^ch_/, '')) || 0), 0) + 1
            const warnings = work.source?.warnings || []
            const tabBar = h('div', { className: 'nw-row', role: 'tablist', 'aria-label': '作品功能页' },
        [['plan', '故事规划'], ['write', '写正文'], ['memory', '前情与伏笔'], ['polish', '检查与改稿'], ['analysis', '学习笔记'], ['knowledge', '学到的写法']].map(([key, label]) => h('button', {
                key, type: 'button', role: 'tab', 'aria-selected': workTab === key, className: `nw-btn nw-btn-small ${workTab === key ? 'nw-btn-primary' : ''}`,
                onClick: () => { setNotice(null); setWorkTab(key) },
              }, label)))
        const sectionHeader = h('div', { className: 'nw-row' },
          h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setNotice(null); setWorkTab('write') }, disabled: busy }, '← 正文创作'),
              h('span', { className: 'nw-spacer' }),
              h('span', { className: 'nw-muted nw-small' }, `${work.title}${work.author ? ` · ${work.author}` : ''}`))

        const renderChapterWorkCards = ({ main = false } = {}) => {
          const warningBlock = main && warnings.length > 0 ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, warnings.join('；')) : null
          if (!chapter) {
            if (!main) return h(React.Fragment, null, renderJobPanel(), h('details', { className: 'nw-details' }, h('summary', null, '详情（保存位置）'), h('div', { className: 'nw-details-body' }, `数据目录：novel-workshop-data/works/work.id · 原文与每次保存的稿子分别保存，旧稿只选不删。`)))
            return h(React.Fragment, null, warningBlock, h('div', { className: 'nw-card nw-empty' },
              h('div', { className: 'nw-card-title' }, '还没有章节'),
              h('div', { className: 'nw-muted' }, '先新增一章，再开始写正文或整理资料。'),
              h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy, onClick: () => { setNotice(null); setModal('addChapter') } }, '＋ 新增章节')))
          }
          return h(React.Fragment, null,
            warningBlock,
            h('div', { className: 'nw-card' },
              h('div', { className: 'nw-row-between' },
                h('div', { style: { minWidth: 0 } },
                  h('div', { className: 'nw-section-title' }, chapter.title),
                  h('div', { className: 'nw-muted nw-small' }, `${chapter.id} · ${chapter.versionCount || 0} 个保存版本${chapter.hasOriginal ? ' · 含导入原文' : ''}`)),
                h('span', { className: 'nw-tag' }, active === chapter.id ? '当前章节' : '')),
              field('本章目标（作者确认后保存）',
                h('textarea', { className: 'nw-textarea', rows: 3, value: goalDraft, onChange: e => setGoalDraft(e.target.value), placeholder: '用一两句话写下当前确认的章节目标，例如：主角在雨夜发现店里的留声机自己响了。', disabled: busy }),
                '只保存你确认的目标；空着也可以先保存正文，不会强制要求审批。'),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || goalDraft === (chapter.goal || ''), onClick: saveGoal }, '保存本章目标'),
                h('span', { className: 'nw-muted nw-small' }, goalDraft === (chapter.goal || '') ? '目标与已保存内容一致' : '目标有未保存修改'))),
            h('div', { className: 'nw-card' },
              renderVersionControls(),
              h('div', { className: 'nw-row-between' },
                h('span', { className: 'nw-section-title' }, editor.source === 'original' ? '原文阅读（编辑后另存新版本）' : editor.versionId ? `正文 · ${editor.versionId}` : '正文 / 草稿'),
                h('span', { className: 'nw-muted nw-small' }, `${editor.text.length} 字${dirty ? ' · 有未保存修改' : ''}`)),
              h('textarea', {
                className: 'nw-textarea nw-editor', rows: 18, value: editor.text,
                onChange: e => setEditor(prev => ({ ...prev, text: e.target.value })),
                placeholder: '正文会显示在这里。你可以直接编辑，然后保存为新的一稿（旧稿保留）；也可以使用下方生成短片段或整章草稿。',
                'aria-label': '章节正文编辑器', spellCheck: false, disabled: busy,
              }),
              editor.source === 'original'
                ? h('div', { className: 'nw-muted nw-small' }, '当前显示导入原文。原文文件与原文全文只读保留；编辑这里的文字并保存，只会创建新的草稿，不会覆盖原文。')
                : editor.source === 'empty'
                  ? h('div', { className: 'nw-muted nw-small' }, '这个章节还没有正文。你可以直接输入后保存，或在下面生成短片段/整章草稿。')
                  : h('div', { className: 'nw-muted nw-small' }, `正在查看 ${editor.versionId || '已选底稿'}。保存会新建下一个版本，旧稿不会被覆盖；也可以点击上方旧稿切换阅读。`),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: busy || !dirty || !editor.text.trim(), onClick: saveManualVersion }, dirty ? '保存为新版本' : '已保存，无未保存修改'),
                h('span', { className: 'nw-muted nw-small' }, dirty ? '保存后版本号自动递增' : '修改正文后可保存'))),
            h('div', { className: 'nw-card' },
              h('div', { className: 'nw-section-title' }, '生成草稿（会调用 AI 模型）'),
              h('div', { className: 'nw-muted nw-small' }, '默认跟随 DSH 当前模型；新请求会重新读取模型设置。不强制审稿，也没有金额限制。成功正文先保存成新版本；失败或停止会保留已输出残稿并显示具体错误。'),
              h('div', { className: 'nw-row' },
                h('div', { style: { flex: '1 1 110px' } }, field('生成类型', h('select', { className: 'nw-select', value: genMode, disabled: jobRunning || busy, onChange: e => changeGenMode(e.target.value) },
                  h('option', { value: 'snippet' }, '短片段（约 100–1200 字）'), h('option', { value: 'chapter' }, '一章草稿（约 300–6000 字）')))),
                h('div', { style: { flex: '0 1 110px' } }, field('目标字数', h('input', { className: 'nw-input', type: 'number', min: 100, max: genMode === 'snippet' ? 1200 : 6000, value: genTarget, onChange: e => setGenTarget(e.target.value), disabled: jobRunning || busy })))),
              field('补充要求（可空）', h('textarea', { className: 'nw-textarea', rows: 2, value: genInstruction, onChange: e => setGenInstruction(e.target.value), placeholder: '本次想看的场景、语气或必须包含的细节；留空则按作品资料与章节目标写。', disabled: jobRunning || busy })),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-primary', disabled: jobRunning || busy, onClick: startGeneration }, jobRunning ? '正在生成…' : `生成${genMode === 'snippet' ? '短片段' : '整章草稿'}`),
                jobRunning ? h('span', { className: 'nw-muted nw-small' }, '进度见下方，可随时停止') : null)),
            renderJobPanel(),
            h('details', { className: 'nw-details' }, h('summary', null, '详情（保存位置）'), h('div', { className: 'nw-details-body' }, `数据目录：novel-workshop-data/works/work.id · 原文与每次保存的稿子分别保存，旧稿只选不删。`)))
        }

        const renderPanel = mainMode => {
          const shared = { call, workId: work.id, chapters: bundle.chapters, selectedChapterId: chapter?.id || active, onReload: reloadWork, onRewrite: startRewriteFromPolish, setNotice: showNotice }
          if (workTab === 'plan') return h(BlueprintPanel, { call, workId: work.id, workTitle: work.title, focus: mainMode ? 'concept' : 'all' })
          if (workTab === 'characters') return h(BlueprintPanel, { call, workId: work.id, workTitle: work.title, focus: 'characters' })
          if (workTab === 'world') return h(BlueprintPanel, { call, workId: work.id, workTitle: work.title, focus: 'world' })
          if (workTab === 'plot') return h(BlueprintPanel, { call, workId: work.id, workTitle: work.title, focus: 'plot' })
          if (workTab === 'analysis') return h(AnalysisPanel, { call, workId: work.id })
          if (workTab === 'knowledge') return h(KnowledgePanel, { call, workId: work.id, workTitle: work.title })
          if (workTab === 'memory') return h(MemoryPanel, { call, workId: work.id, workTitle: work.title, chapters: bundle.chapters, selectedChapterId: chapter?.id || active, onOpenChapter: openChapterFromTab })
          if (workTab === 'review') return h(PolishPanel, { ...shared, initialSection: 'review', focused: true })
          if (workTab === 'history') return h(PolishPanel, { ...shared, initialSection: 'versions', focused: true })
          if (workTab === 'feedback') return h(PolishPanel, { ...shared, initialSection: 'feedback', focused: true })
          if (workTab === 'polish') return h(PolishPanel, shared)
          return null
        }

        if (isMain) {
          const focusActive = focusMode && !modal && workTab === 'write'
          const visibleMainTabs = MAIN_TABS.filter(([key]) => key === 'write' || !hiddenTabs.includes(key))
          const gridColumns = focusActive
            ? 'minmax(0, 1fr)'
            : `${leftCollapsed ? 0 : leftWidth}px ${leftCollapsed ? 0 : 5}px minmax(0, 1fr) ${infoCollapsed ? 0 : 5}px ${infoCollapsed ? 0 : rightWidth}px`
          const chapterRail = h('aside', { className: `nw-chapter-rail ${leftCollapsed ? 'is-collapsed' : ''}`, style: { gridColumn: '1' }, 'aria-label': '章节列表' },
            h('div', { className: 'nw-rail-head' },
              h('div', null,
                h('div', { className: 'nw-rail-title' }, '章节'),
                h('div', { className: 'nw-muted nw-small' }, `${bundle.chapters.length} 章`)),
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, title: '新增章节', 'aria-label': '新增章节', onClick: () => { setNotice(null); setModal('addChapter') } }, '＋'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small nw-btn-ghost', disabled: busy, title: '收起章节列表', 'aria-label': '收起章节列表', onClick: toggleLeft }, '‹'))),
            h('div', { className: 'nw-chapter-list' }, bundle.chapters.length > 0
              ? bundle.chapters.map(item => h('button', {
                key: item.id, type: 'button', className: `nw-chapter-item ${selectedChapterId === item.id ? 'is-active' : ''}`,
                'aria-current': selectedChapterId === item.id ? 'true' : undefined, disabled: busy || jobRunning,
                onClick: () => { if (item.id !== selectedChapterId) selectChapter({ target: { value: item.id } }) },
              },
              h('span', { className: 'nw-chapter-item-title' }, item.title),
              h('span', { className: 'nw-chapter-item-meta' }, `${item.id} · ${item.versionCount ? `${item.versionCount} 版` : item.hasOriginal ? '原文' : '空白'}`)))
              : h('div', { className: 'nw-muted nw-small', style: { padding: '8px 6px' } }, '还没有章节')),
            h('div', { className: 'nw-rail-foot' },
              h('div', { className: 'nw-muted nw-small' }, `${work.author || '未填作者'} · ${kindText(work.kind)}`),
              work.source?.split?.needsManualAttention ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy, onClick: () => { setNotice(null); setModal('manualSplit') } }, '手动分章校正') : null))
          return h(React.Fragment, null,
            h('div', { className: 'nw-work-categories', role: 'tablist', 'aria-label': '作品功能分类' },
              visibleMainTabs.map(([key, label]) => h('button', {
                key, type: 'button', role: 'tab', 'aria-selected': workTab === key, className: 'nw-category',
                onClick: () => { setNotice(null); setWorkTab(key) },
              }, label))),
            h('div', {
              ref: workbenchRef,
              className: `nw-workbench ${infoCollapsed ? 'is-info-collapsed' : ''} ${focusActive ? 'is-focus-workbench' : ''}`,
              style: { gridTemplateColumns: gridColumns },
            },
              chapterRail,
              leftCollapsed || focusActive ? null : h('div', {
                className: 'nw-resize-handle', style: { gridColumn: '2' }, role: 'separator', 'aria-orientation': 'vertical', 'aria-label': '拖动调整章节栏宽度',
                title: '拖动调整章节栏宽度，双击恢复默认', onPointerDown: event => startResize('left', event), onDoubleClick: () => resetPanelWidth('left'),
              }),
              h('div', { className: `nw-main-pane ${workTab === 'write' ? 'is-writer' : ''}`, style: { gridColumn: focusActive ? '1' : '3' } },
                workTab !== 'write' ? h('div', { className: 'nw-main-pane-inner' },
                  h(Notice, { notice, onDismiss: () => setNotice(null) }),
                  renderPanel(true)) : null,
                h('div', { className: `nw-main-pane-inner is-writer nw-writer-holder ${workTab === 'write' ? '' : 'is-hidden-tab'}` },
                  renderWriterShell())),
              infoCollapsed || focusActive ? null : h('div', {
                className: 'nw-resize-handle', style: { gridColumn: '4' }, role: 'separator', 'aria-orientation': 'vertical', 'aria-label': '拖动调整资料栏宽度',
                title: '拖动调整资料栏宽度，双击恢复默认', onPointerDown: event => startResize('right', event), onDoubleClick: () => resetPanelWidth('right'),
              }),
              !infoCollapsed && !focusActive ? h(WorkInfoRail, {
                call, bundle, selectedChapter: chapter, workTab,
                style: { gridColumn: '5' },
                onToggleInfo: toggleInfo,
                onOpenTab: key => { setNotice(null); setWorkTab(key) },
                onEditWork: () => { setNotice(null); setModal('workMeta') },
              }) : null))
        }

        if (workTab === 'plan') {
          return h('div', { className: 'nw-body' },
            h(Notice, { notice, onDismiss: () => setNotice(null) }),
            sectionHeader,
            h(BlueprintPanel, { call, workId: work.id, workTitle: work.title }))
        }
        if (workTab === 'analysis') {
              return h('div', { className: 'nw-body' },
                h(Notice, { notice, onDismiss: () => setNotice(null) }),
                sectionHeader, tabBar,
                h(AnalysisPanel, { call, workId: work.id }))
            }
            if (workTab === 'knowledge') {
              return h('div', { className: 'nw-body' },
                h(Notice, { notice, onDismiss: () => setNotice(null) }),
                sectionHeader, tabBar,
                h(KnowledgePanel, { call, workId: work.id, workTitle: work.title }))
            }
            if (workTab === 'memory') {
              return h('div', { className: 'nw-body' },
                h(Notice, { notice, onDismiss: () => setNotice(null) }),
                sectionHeader, tabBar,
                h(MemoryPanel, {
                  call, workId: work.id, workTitle: work.title,
                  chapters: bundle.chapters,
                  selectedChapterId: selectedChapter?.id || active,
                  onOpenChapter: openChapterFromTab,
                }))
            }
            if (workTab === 'polish') {
              return h('div', { className: 'nw-body' },
                h(Notice, { notice, onDismiss: () => setNotice(null) }),
                sectionHeader, tabBar,
                h(PolishPanel, {
                  call, workId: work.id, chapters: bundle.chapters,
                  selectedChapterId: selectedChapter?.id || active,
                  onReload: reloadWork, onRewrite: startRewriteFromPolish, setNotice: showNotice,
                }))
            }
            return h('div', { className: 'nw-body' },
              h(Notice, { notice, onDismiss: () => setNotice(null) }),
              tabBar,
              h('div', { className: 'nw-row' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: goWorks, disabled: busy }, '← 作品列表'),
                h('span', { className: 'nw-spacer' }),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setNotice(null); setModal('workMeta') }, disabled: busy }, '作品资料'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setNotice(null); setWorkTab('polish') }, disabled: busy }, '检查 · 审稿 · 版本'),
                work.kind === 'imported' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => { setNotice(null); setModal('manualSplit') }, disabled: busy }, '手动分章') : null),
              h('div', { className: 'nw-card' },
                h('div', { className: 'nw-row-between' },
                  h('div', { style: { minWidth: 0 } },
                    h('div', { className: 'nw-item-title', style: { fontSize: 15 } }, work.title),
                    h('div', { className: 'nw-muted nw-small' }, `${work.author || '未填作者'} · ${kindText(work.kind)} · ${bundle.chapters.length} 章 · 更新于 ${fmtTime(work.updatedAt)}`)),
                  h('div', { className: 'nw-row' },
                    work.purpose ? h('span', { className: 'nw-tag' }, purposeText(work.purpose)) : null,
                    work.source?.split?.needsManualAttention ? h('span', { className: 'nw-tag nw-tag-accent' }, '待手动分章') : null)),
                warnings.length > 0 ? h('div', { className: 'nw-alert nw-alert-warn', role: 'status' }, warnings.join('；')) : null,
                work.storyRequirements ? h('details', { className: 'nw-muted nw-small' },
                  h('summary', { style: { cursor: 'pointer' } }, '故事要求 / 灵感'),
                  h('div', { style: { marginTop: 5, whiteSpace: 'pre-wrap', color: 'var(--dsw-alias-label-primary)' } }, work.storyRequirements)) : null,
                h('div', { className: 'nw-row' },
                  field('章节', h('select', { className: 'nw-select', value: selectedChapterId, disabled: busy || jobRunning, onChange: selectChapter, 'aria-label': '选择章节' },
                    bundle.chapters.map(item => h('option', { key: item.id, value: item.id }, `${item.title}${item.versionCount ? ` · ${item.versionCount} 版` : item.hasOriginal ? ' · 原文' : ''}`)))),
                  h('button', { type: 'button', className: 'nw-btn nw-btn-small', style: { alignSelf: 'flex-end', marginBottom: 1 }, disabled: busy, onClick: () => setModal('addChapter') }, '＋ 新增章节'))),
              renderChapterWorkCards({ main: false }))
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
              onChanged: loadWorks,
              onOpen: async workId => { setModal(null); setImportSeed(null); await openWork(workId) },
            })
            if (modal === 'workMeta' && bundle) return h(WorkMetaForm, { call, work: bundle.work, onCancel: () => setModal(null), onSaved: async next => { bundleRef.current = next; setBundle(next); setModal(null); showNotice('success', '作品资料已保存。') } })
            if (modal === 'addChapter' && bundle) {
              const max = (bundle.chapters || []).reduce((acc, item) => Math.max(acc, Number(String(item.id).replace(/^ch_/, '')) || 0), 0)
              return h(AddChapterForm, { call, workId: bundle.work.id, nextNumber: max + 1, onCancel: () => setModal(null), onAdded: async next => { setModal(null); await useBundle(next, next.work.selectedChapterId); showNotice('success', '新章节已添加。') } })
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
          const header = h('div', { className: 'nw-header' },
            h('span', { className: 'nw-brand' }, h('span', { className: 'nw-brand-icon' }, h(Icon, { size: 15 })), h('span', null, tt('tab.title'))),
            isMain ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', title: `查找功能（${shortcutLabel(shortcut)}）`, onClick: () => openSearch(false) }, tt('search.button')) : null,
            modal ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => setModal(null) }, '返回') : (view === 'work' ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: goWorks }, '作品列表') : null),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || loading, onClick: refreshCurrent }, '刷新'),
            h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || jobRunning, onClick: () => { setNotice(null); setModal('models') } }, '模型设置'))

          if (isMain) {
            const focusActive = view === 'work' && !!bundle && !modal && workTab === 'write' && focusMode
            const mainHeader = h('header', { className: 'nw-main-header' },
              h('button', { type: 'button', className: 'nw-main-brand', title: '返回作品首页', onClick: goWorks },
                h('span', { className: 'nw-brand-icon' }, h(Icon, { size: 16 })),
                h('span', null, tt('tab.title'))),
              view === 'work' && bundle ? h('div', { className: 'nw-main-crumb' },
                h('span', null, '/'),
                h('span', null, bundle.work.title)) : null,
              view === 'apprentice' ? h('div', { className: 'nw-main-crumb' },
                h('span', null, '/'),
                h('span', null, '学徒')) : null,
              view === 'tasks' ? h('div', { className: 'nw-main-crumb' },
                h('span', null, '/'),
                h('span', null, '任务')) : null,
              h('span', { className: 'nw-spacer' }),
              h('button', { type: 'button', className: 'nw-btn nw-btn-small', title: `查找功能（${shortcutLabel(shortcut)}）`, onClick: () => openSearch(false) }, tt('search.button') + ' ', h('kbd', { className: 'nw-kbd' }, shortcutLabel(shortcut))),
              !modal && view !== 'tasks' ? h('button', {
                type: 'button', className: 'nw-btn nw-btn-small', title: '查看写作、连写、拆书与审稿任务',
                onClick: () => { setNotice(null); setView('tasks') },
              }, '任务') : null,
              modal ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', onClick: () => setModal(null) }, '返回') : null,
              view === 'work' && bundle && !modal ? h('div', { className: 'nw-row nw-main-actions' },
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || loading, onClick: refreshCurrent }, '刷新'),
                h('button', { type: 'button', className: 'nw-btn nw-btn-small', 'aria-expanded': !infoCollapsed, onClick: toggleInfo }, infoCollapsed ? '展开资料' : '收起资料'),
                h('details', { className: 'nw-more' },
                  h('summary', { className: 'nw-btn nw-btn-small' }, '更多功能'),
                  h('div', { className: 'nw-more-menu' },
                    MAIN_EXTRA_TABS.filter(([key]) => !hiddenTabs.includes(key)).map(([key, label]) => h('button', {
                      key, type: 'button', className: 'nw-more-item',
                      onClick: event => { closeMenu(event); setNotice(null); setWorkTab(key) },
                    }, label)),
                    h('button', { type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); openSearch(true) } }, '查找与快捷键设置'),
                    bundle.work.kind === 'imported' ? h('button', {
                      type: 'button', className: 'nw-more-item',
                      onClick: event => { closeMenu(event); setNotice(null); setModal('manualSplit') },
                    }, '手动分章') : null,
                    h('button', { type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); setNotice(null); setModal('workMeta') } }, '作品资料'),
                    h('button', { type: 'button', className: 'nw-more-item', onClick: event => { closeMenu(event); setNotice(null); setModal('models') } }, '模型设置')))) : null,
              !modal && (view !== 'work' || !bundle) ? h('button', { type: 'button', className: 'nw-btn nw-btn-small', disabled: busy || jobRunning, onClick: () => { setNotice(null); setModal('models') } }, '模型设置') : null)
            return h('div', {
              className: `nw-root nw-root-main ${focusActive ? 'is-focus' : ''}`,
              onDragEnter: onPageDragEnter,
              onDragOver: onPageDragOver,
              onDragLeave: onPageDragLeave,
              onDrop: onPageDrop,
            },
              h('style', null, CSS),
              mainHeader,
              compatNotice,
              modal ? h('div', { className: 'nw-main-modal' }, h('div', { className: 'nw-main-modal-inner' },
                h(Notice, { notice, onDismiss: () => setNotice(null) }), renderModal())) : (view === 'tasks' ? renderTasks() : view === 'work' && bundle ? renderWork() : view === 'apprentice' ? renderApprentice() : renderHome()),
              homeDragging && canDropImport ? h('div', { className: 'nw-drop-overlay', 'aria-hidden': true },
                h('div', { className: 'nw-drop-overlay-card' },
                  h('div', { className: 'nw-dropzone-icon' }, h(Icon, { size: 30 })),
                  h('div', { className: 'nw-card-title' }, '松开以导入 TXT / MD'),
                  h('div', { className: 'nw-muted' }, view === 'apprentice'
                    ? '默认只供学徒学习；预览后仍可修改。'
                    : '支持多选文件；确认前不会创建作品。'))) : null,
              searchOpen ? renderSearchOverlay() : null)
          }

          return h('div', { className: 'nw-root' },
            h('style', null, CSS),
            header,
            compatNotice,
            modal ? h('div', { className: 'nw-body' }, h(Notice, { notice, onDismiss: () => setNotice(null) }), renderModal()) : (view === 'work' && bundle ? renderWork() : renderWorksList()))
        }

        const MainWorkspace = props => h(Workspace, { ...props, surface: 'main' })
        const ApprenticeMain = props => h(Workspace, { ...props, surface: 'main', initialView: 'apprentice' })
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
            const disposePanelApprentice = slots && typeof slots.inject === 'function' && typeof slots.register === 'function'
              ? attempt('slots.inject(sidebar.panellist apprentice)', () => slots.inject('sidebar.panellist', () => slots.register({
                name: 'sidebar.panellist',
                id: APPRENTICE_ID,
                order: 61,
                label: () => t('tab.apprentice'),
                locale: NS,
              }, ApprenticeIcon)))
              : () => {}
            const disposeMain = slots && typeof slots.inject === 'function' && typeof slots.register === 'function'
              ? attempt('slots.inject(main)', () => slots.inject('main', () => slots.register({
                name: 'main',
                key: ID,
                locale: NS,
              }, MainWorkspace)))
              : () => {}
            const disposeMainApprentice = slots && typeof slots.inject === 'function' && typeof slots.register === 'function'
              ? attempt('slots.inject(main apprentice)', () => slots.inject('main', () => slots.register({
                name: 'main',
                key: APPRENTICE_ID,
                locale: NS,
              }, ApprenticeMain)))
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
              for (const dispose of [disposeTitle, disposeBody, disposeType, disposePanelIcon, disposePanelApprentice, disposeMain, disposeMainApprentice, disposeLocale]) {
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
  },
})
