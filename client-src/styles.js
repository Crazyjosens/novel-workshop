
    const CSS = `
      .nw-root { --nw-motion-hover: 100ms; --nw-motion-tab: 120ms; --nw-motion-popover: 160ms; --nw-motion-sidebar: 180ms; --nw-motion-ease: ease; --nw-font-ui: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif; --nw-radius-sm: 6px; --nw-radius-md: 8px; --nw-radius-lg: 10px; position: relative; height: 100%; min-height: 0; display: flex; flex-direction: column; background: var(--nw-bg); color: var(--nw-fg); font: var(--nw-ui)/1.55 var(--nw-font-ui); -webkit-font-smoothing: antialiased; }
      .nw-root *, .nw-root *::before, .nw-root *::after { box-sizing: border-box; }
      .nw-root { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--nw-fg) 30%, transparent) transparent; }
      .nw-root ::-webkit-scrollbar { width: 6px; height: 6px; }
      .nw-root ::-webkit-scrollbar-track { background: transparent; }
      .nw-root ::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--nw-fg) 28%, transparent); border-radius: 999px; }
      .nw-root ::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--nw-fg) 45%, transparent); }
      .nw-header { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 9px 12px; background: var(--nw-topbar, var(--nw-surface)); border-bottom: 1px solid var(--nw-line); position: sticky; top: 0; z-index: 3; }
      .nw-brand { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto; font-weight: 600; font-size: var(--nw-ui); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .nw-brand-icon { flex: 0 0 auto; display: inline-flex; }
      .nw-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 10px; }
      .nw-card { border: 1px solid var(--nw-line); border-radius: var(--nw-radius-lg); background: var(--nw-surface); padding: 11px; display: flex; flex-direction: column; gap: 9px; }
      .nw-card-flat { background: transparent; }
      .nw-card-title { margin: 0; font-size: var(--nw-ui); font-weight: 600; }
      .nw-section-title { margin: 0; font-size: var(--nw-ui); font-weight: 600; letter-spacing: .02em; }
      .nw-muted { color: var(--nw-muted); font-size: var(--nw-aux); }
      .nw-small { font-size: var(--nw-aux); }
      .nw-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .nw-row-between { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .nw-spacer { flex: 1 1 auto; }
      .nw-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .nw-label { font-size: var(--nw-action); color: var(--nw-muted); }
      .nw-input, .nw-select, .nw-textarea { width: 100%; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-sm); background: var(--nw-input); color: var(--nw-fg); padding: 7px 10px; font: inherit; font-size: var(--nw-reading); line-height: 1.55; outline: none; transition: border-color var(--nw-motion-hover) var(--nw-motion-ease), box-shadow var(--nw-motion-hover) var(--nw-motion-ease), background-color var(--nw-motion-hover) var(--nw-motion-ease); }
      .nw-input:hover:not(:disabled), .nw-select:hover:not(:disabled), .nw-textarea:hover:not(:disabled) { border-color: color-mix(in srgb, var(--nw-accent) 55%, var(--nw-border)); }
      .nw-input:focus, .nw-select:focus, .nw-textarea:focus { border-color: var(--nw-accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--nw-accent) 18%, transparent); }
      .nw-input::placeholder, .nw-textarea::placeholder { color: var(--nw-muted); opacity: .86; }
      .nw-textarea { resize: vertical; }
      .nw-editor { min-height: 280px; resize: vertical; white-space: pre-wrap; line-height: 1.75; font-size: var(--nw-reading); }
      .nw-codearea { min-height: 260px; resize: vertical; white-space: pre; font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace; font-size: var(--nw-reading); line-height: 1.6; }
      .nw-btn { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; border: 1px solid transparent; border-radius: var(--nw-radius-sm); background: transparent; color: var(--nw-fg); padding: 6px 10px; font: inherit; font-size: var(--nw-action); font-weight: 500; line-height: 1.35; cursor: pointer; white-space: nowrap; transition: background-color var(--nw-motion-hover) var(--nw-motion-ease), border-color var(--nw-motion-hover) var(--nw-motion-ease), color var(--nw-motion-hover) var(--nw-motion-ease); }
      .nw-btn svg { flex: 0 0 auto; }
      .nw-btn:hover:not(:disabled) { border-color: transparent; background: var(--nw-selected); color: var(--nw-fg); }
      .nw-btn:active:not(:disabled) { background: color-mix(in srgb, var(--nw-accent) 18%, var(--nw-selected)); }
      .nw-btn:disabled { opacity: .45; cursor: not-allowed; }
      .nw-btn[aria-expanded="true"]:not(:disabled), .nw-btn[aria-pressed="true"]:not(:disabled) { background: var(--nw-selected); color: var(--nw-accent); font-weight: 600; }
      .nw-btn-primary { border-color: var(--nw-accent); background: var(--nw-accent); color: var(--nw-on-accent); font-weight: 600; }
      .nw-btn-primary:hover:not(:disabled) { border-color: color-mix(in srgb, var(--nw-accent) 86%, #000); background: color-mix(in srgb, var(--nw-accent) 86%, #000); color: var(--nw-on-accent); }
      .nw-btn-primary:active:not(:disabled) { background: color-mix(in srgb, var(--nw-accent) 78%, #000); }
      .nw-btn-danger { border-color: color-mix(in srgb, var(--nw-error) 45%, transparent); background: transparent; color: var(--nw-error); }
      .nw-btn-danger:hover:not(:disabled) { border-color: var(--nw-error); background: color-mix(in srgb, var(--nw-error) 10%, transparent); color: var(--nw-error); }
      .nw-btn-ghost { border-color: transparent; background: transparent; }
      .nw-btn-small { min-height: 30px; padding: 4px 9px; font-size: var(--nw-action); }
      .nw-alert { border: 1px solid var(--nw-line); border-left: 3px solid var(--nw-accent); border-radius: var(--nw-radius-md); padding: 9px 11px; background: var(--nw-surface); color: var(--nw-fg); font-size: var(--nw-aux); line-height: 1.6; }
      .nw-alert-message { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
      .nw-alert-message > svg { flex: 0 0 auto; margin-top: 2px; }
      .nw-alert-error { border-color: color-mix(in srgb, var(--nw-error) 42%, var(--nw-line)); border-left-color: var(--nw-error); background: color-mix(in srgb, var(--nw-error) 8%, var(--nw-surface)); color: var(--nw-error); }
      .nw-alert-warn { border-color: color-mix(in srgb, var(--nw-warn) 42%, var(--nw-line)); border-left-color: var(--nw-warn); background: color-mix(in srgb, var(--nw-warn) 8%, var(--nw-surface)); color: var(--nw-warn); }
      .nw-alert-success { border-color: color-mix(in srgb, var(--nw-success) 42%, var(--nw-line)); border-left-color: var(--nw-success); background: color-mix(in srgb, var(--nw-success) 8%, var(--nw-surface)); color: var(--nw-success); }
      .nw-alert-info { border-left-color: var(--nw-accent); }
      .nw-list { display: flex; flex-direction: column; gap: 8px; }
      .nw-item { border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-surface); padding: 10px; display: flex; flex-direction: column; gap: 6px; }
      .nw-item-clickable { cursor: pointer; }
      .nw-item-clickable:hover { border-color: var(--nw-accent); }
      .nw-item-title { font-weight: 600; font-size: var(--nw-ui); word-break: break-word; }
      .nw-tag { display: inline-flex; align-items: center; border: 1px solid var(--nw-line); border-radius: 999px; padding: 0 6px; font-size: var(--nw-aux); line-height: 1.65; color: var(--nw-muted); white-space: nowrap; }
      .nw-tag-accent { color: var(--nw-accent); border-color: var(--nw-accent); }
      .nw-tag-error { color: var(--nw-error); border-color: var(--nw-error); }
      .nw-chip { appearance: none; display: inline-flex; align-items: center; justify-content: center; min-height: 30px; border: 1px solid var(--nw-border); border-radius: 999px; background: transparent; color: var(--nw-muted); padding: 3px 10px; font: inherit; font-size: var(--nw-action); white-space: nowrap; cursor: pointer; transition: background-color var(--nw-motion-hover) var(--nw-motion-ease), border-color var(--nw-motion-hover) var(--nw-motion-ease), color var(--nw-motion-hover) var(--nw-motion-ease); }
      .nw-chip:hover:not(:disabled) { background: var(--nw-selected); color: var(--nw-fg); }
      .nw-chip[aria-pressed="true"] { border-color: var(--nw-accent); color: var(--nw-accent); background: var(--nw-selected); font-weight: 600; }
      .nw-progress { height: 7px; border-radius: 999px; overflow: hidden; background: var(--nw-selected); }
      .nw-progress-fill { height: 100%; border-radius: inherit; background: var(--nw-accent); }
      .nw-progress-fill.indeterminate { width: 36% !important; animation: nw-indeterminate 1.15s ease-in-out infinite; }
      @keyframes nw-indeterminate { 0% { margin-left: -38%; } 55% { margin-left: 54%; } 100% { margin-left: 104%; } }
      .nw-kv { display: grid; grid-template-columns: minmax(82px, auto) 1fr; gap: 4px 8px; margin: 0; font-size: var(--nw-reading); }
      .nw-kv dt { color: var(--nw-muted); }
      .nw-kv dd { margin: 0; word-break: break-word; }
      .nw-attempts { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
      .nw-attempts li { border-left: 2px solid var(--nw-border); padding-left: 7px; font-size: var(--nw-aux); color: var(--nw-muted); word-break: break-word; }
      .nw-attempts li.done { border-color: var(--nw-success); }
      .nw-attempts li.failed { border-color: var(--nw-error); }
      .nw-dialog { border: 1px solid var(--nw-border); border-radius: var(--nw-radius-lg); background: var(--nw-surface); padding: 12px; display: flex; flex-direction: column; gap: 10px; }
      .nw-empty { text-align: center; padding: 22px 10px; display: flex; flex-direction: column; align-items: center; gap: 8px; }
      .nw-empty-icon { color: var(--nw-muted); }
      .nw-divider { border: 0; border-top: 1px solid var(--nw-line); margin: 2px 0; width: 100%; }
      .nw-nowrap { white-space: nowrap; }
      .nw-route-grid { display: grid; grid-template-columns: 82px minmax(0, 1fr); gap: 7px 8px; align-items: center; }
      .nw-route-label { font-size: var(--nw-action); color: var(--nw-muted); }
      .nw-usage-num { font-variant-numeric: tabular-nums; }
      .nw-checkrow { display: flex; gap: 6px; align-items: flex-start; font-size: var(--nw-action); }
      .nw-pre { margin: 0; white-space: pre-wrap; word-break: break-word; font: inherit; font-size: var(--nw-reading); line-height: 1.7; }
      .nw-prebox { max-height: 280px; overflow: auto; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); padding: 8px; background: var(--nw-bg); }
      .nw-note { border-left: 2px solid var(--nw-border); padding-left: 8px; }
      .nw-root-main { background: var(--nw-bg); }
      .nw-main-header { flex: 0 0 auto; min-height: 46px; display: flex; align-items: center; gap: 10px; padding: 7px 18px; background: var(--nw-topbar, var(--nw-bg)); border-bottom: 1px solid var(--nw-line); }
      .nw-main-brand { appearance: none; border: 0; border-radius: var(--nw-radius-md); background: transparent; color: var(--nw-fg); display: inline-flex; align-items: center; gap: 8px; padding: 5px 7px; margin-left: -7px; font: inherit; font-size: var(--nw-ui); font-weight: 600; cursor: pointer; white-space: nowrap; }
      .nw-main-brand:hover { background: var(--nw-surface); }
      .nw-main-history { display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; }
      .nw-history-btn { min-width: 32px; padding: 6px 7px; }
      .nw-history-btn:disabled { opacity: .38; cursor: default; }
      .nw-main-crumb { min-width: 0; display: flex; align-items: center; gap: 8px; color: var(--nw-muted); font-size: var(--nw-ui); }
      .nw-main-crumb span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-crumb-link { appearance: none; border: 0; border-radius: var(--nw-radius-sm); background: transparent; color: var(--nw-accent); padding: 2px 4px; margin-left: -4px; font: inherit; font-size: var(--nw-ui); cursor: pointer; white-space: nowrap; }
      .nw-crumb-link:hover { background: var(--nw-selected); }
      .nw-crumb-link:disabled { opacity: .5; cursor: default; }
      .nw-main-actions { flex-wrap: nowrap; }
      .nw-more { position: relative; }
      .nw-more > summary { list-style: none; }
      .nw-more > summary::-webkit-details-marker { display: none; }
      .nw-more-menu { position: absolute; right: 0; top: calc(100% + 5px); z-index: 20; min-width: 168px; padding: 6px; display: flex; flex-direction: column; gap: 2px; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-lg); background: var(--nw-surface); }
      .nw-more-item { appearance: none; border: 0; border-radius: var(--nw-radius-sm); background: transparent; color: var(--nw-fg); padding: 7px 9px; text-align: left; font: inherit; font-size: var(--nw-action); cursor: pointer; white-space: nowrap; }
      .nw-more-item:hover { background: var(--nw-selected); }
      .nw-home { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
      .nw-home-inner { width: 100%; max-width: 1040px; margin: 0 auto; padding: clamp(12px, 3cqw, 24px) clamp(12px, 3cqw, 24px) 40px; display: flex; flex-direction: column; gap: 18px; }
      .nw-home-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
      .nw-home-title { margin: 0; font-size: var(--nw-page-title); line-height: 1.3; font-weight: 600; letter-spacing: -.01em; }
      .nw-home-sub { margin-top: 5px; color: var(--nw-muted); font-size: var(--nw-ui); }
      .nw-home-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .nw-continue { display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; padding: 18px 20px; border: 1px solid var(--nw-border); border-left: 3px solid var(--nw-accent); border-radius: var(--nw-radius-lg); background: var(--nw-surface); }
      .nw-continue-info { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
      .nw-continue-kicker { color: var(--nw-accent); font-size: var(--nw-aux); font-weight: 600; letter-spacing: .04em; }
      .nw-continue-title { font-size: var(--nw-heading); font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
      .nw-continue-meta { color: var(--nw-muted); font-size: var(--nw-aux); }
      .nw-shelf-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
      .nw-shelf { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
      .nw-shelf-card { appearance: none; text-align: left; font: inherit; color: var(--nw-fg); display: flex; flex-direction: column; gap: 10px; min-height: 136px; padding: 16px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-lg); background: var(--nw-surface); cursor: pointer; }
      .nw-shelf-card:hover, .nw-shelf-card:focus-visible { border-color: var(--nw-accent); background: var(--nw-selected); outline: none; }
      .nw-shelf-card-static { cursor: default; }
      .nw-shelf-card-static:hover { border-color: var(--nw-line); background: var(--nw-surface); }
      .nw-shelf-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
      .nw-shelf-mark { flex: 0 0 auto; width: 30px; height: 38px; display: grid; place-items: center; border-radius: 4px 7px 7px 4px; border-left: 3px solid var(--nw-accent); background: var(--nw-selected); color: var(--nw-muted); font-size: var(--nw-ui); font-weight: 600; }
      .nw-shelf-title { font-size: var(--nw-ui); font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
      .nw-shelf-meta { color: var(--nw-muted); font-size: var(--nw-aux); }
      .nw-shelf-foot { margin-top: auto; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .nw-studio-home { display: flex; overflow: hidden; }
      .nw-studio-nav { flex: 0 0 196px; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding: 24px 12px; overflow-y: auto; border-right: 1px solid var(--nw-line); background: var(--nw-surface); }
      .nw-studio-nav-title { padding: 0 9px 10px; color: var(--nw-muted); font-size: var(--nw-aux); font-weight: 600; letter-spacing: .08em; }
      .nw-studio-nav-item { appearance: none; border: 0; border-radius: var(--nw-radius-md); background: transparent; color: var(--nw-fg); padding: 8px 10px; text-align: left; font: inherit; font-size: var(--nw-ui); cursor: pointer; }
      .nw-studio-nav-item:hover { background: var(--nw-selected); }
      .nw-studio-nav-item[aria-current="page"] { color: var(--nw-accent); background: var(--nw-selected); font-weight: 600; }
      .nw-studio-back { margin-top: 10px; }
      .nw-studio-main { flex: 1 1 auto; min-width: 0; min-height: 0; overflow-y: auto; }
      .nw-studio-home.is-compact { flex-direction: column; overflow-y: auto; }
      .nw-studio-home.is-compact .nw-studio-main { flex: 0 0 auto; overflow: visible; }
      .nw-studio-mobile-nav { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 14px; border-bottom: 1px solid var(--nw-line); background: var(--nw-surface); }
      .nw-studio-mobile-nav .nw-select { width: auto; max-width: 210px; }
      .nw-studio-home-inner { width: 100%; max-width: 1040px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
      .nw-studio-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-lg); background: var(--nw-surface); }
      .nw-studio-toolbar .nw-input { flex: 1 1 210px; min-width: 150px; width: auto; }
      .nw-studio-toolbar .nw-select { width: auto; max-width: 180px; }
      .nw-shelf-books { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 218px), 1fr)); gap: 14px; }
      .nw-shelf-books.is-list { display: flex; flex-direction: column; gap: 10px; }
      .nw-shelf-book { display: flex; flex-direction: column; gap: 9px; padding: 12px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-lg); background: var(--nw-surface); min-width: 0; }
      .nw-shelf-book.is-list { flex-direction: row; align-items: flex-start; }
      .nw-shelf-book-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 10px; cursor: pointer; }
      .nw-shelf-book.is-list .nw-shelf-book-main { flex-direction: row; align-items: flex-start; }
      .nw-shelf-book-main:focus-visible { outline: 2px solid var(--nw-accent); outline-offset: 3px; border-radius: var(--nw-radius-sm); }
      .nw-shelf-book-info { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 6px; }
      .nw-shelf-book .nw-shelf-title { font-size: var(--nw-heading); }
      .nw-shelf-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .nw-shelf-book.is-list .nw-shelf-actions { flex: 0 1 230px; align-items: flex-end; }
      .nw-book-cover { aspect-ratio: 3 / 4; width: 100%; max-width: 148px; border-radius: 5px 9px 9px 5px; padding: 13px 12px; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; color: #fff9ed; box-shadow: 0 5px 16px rgba(0, 0, 0, .16); background-size: cover; }
      .nw-book-cover.is-compact { flex: 0 0 58px; width: 58px; max-width: 58px; padding: 7px 6px; }
      .nw-book-cover img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 3px 6px 6px 3px; }
      .nw-book-cover.has-image { padding: 0; background: #222; }
      .nw-book-cover-mark { font-size: calc(var(--nw-ui) * 1.25); font-weight: 700; line-height: 1.3; letter-spacing: .06em; overflow-wrap: anywhere; }
      .nw-book-cover-author { font-size: 11px; opacity: .78; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-stat-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
      .nw-stat-card { padding: 14px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-lg); background: var(--nw-surface); display: flex; flex-direction: column; gap: 4px; }
      .nw-stat-num { font-size: calc(var(--nw-heading) * 1.15); font-weight: 600; font-variant-numeric: tabular-nums; }
      .nw-note-card { display: flex; flex-direction: column; gap: 7px; padding: 12px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-lg); background: var(--nw-surface); }
      .nw-note-card .nw-dock-quote { border-left: 3px solid var(--nw-quote-line, var(--nw-border)); border-radius: 0 6px 6px 0; padding: 9px 11px; background: var(--nw-quote-bg, var(--nw-selected)); color: var(--nw-fg); line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
      .nw-note-body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.7; }
      .nw-settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
      .nw-settings-card .nw-btn { align-self: flex-start; margin-top: auto; }
      .nw-empty-home { border: 1px dashed var(--nw-border); border-radius: var(--nw-radius-lg); padding: 34px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; background: var(--nw-surface); }
      .nw-work-categories { flex: 0 0 auto; display: flex; align-items: center; gap: 2px; padding: 0 16px; overflow-x: auto; background: var(--nw-bg); border-bottom: 1px solid var(--nw-line); }
      .nw-category { appearance: none; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--nw-muted); padding: 9px 11px 8px; font: inherit; font-size: var(--nw-action); cursor: pointer; white-space: nowrap; }
      .nw-category:hover { color: var(--nw-fg); }
      .nw-category[aria-selected="true"] { color: var(--nw-accent); border-bottom-color: var(--nw-accent); font-weight: 600; }
      .nw-workbench { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: 220px minmax(0, 1fr) 276px; }
      .nw-workbench.is-info-collapsed { grid-template-columns: 220px minmax(0, 1fr); }
      .nw-chapter-rail, .nw-info-rail { min-height: 0; overflow-y: auto; }
      .nw-chapter-rail { display: flex; flex-direction: column; background: var(--nw-bg); border-right: 1px solid var(--nw-line); }
      .nw-rail-head { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px 6px; }
      .nw-rail-head-title { min-width: 0; display: flex; align-items: baseline; gap: 8px; }
      .nw-rail-title { font-size: var(--nw-ui); font-weight: 600; white-space: nowrap; }
      .nw-rail-stats { color: var(--nw-muted); font-size: var(--nw-aux); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .nw-rail-head-actions { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 4px; }
      .nw-rail-add-btn { font-size: var(--nw-action); font-weight: 600; }
      .nw-chapter-list { flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; padding: 0 7px 10px; }
      .nw-chapter-item { position: relative; appearance: none; border: 1px solid transparent; border-radius: var(--nw-radius-md); background: transparent; color: var(--nw-fg); display: flex; flex-direction: row; align-items: center; gap: 6px; min-height: 32px; padding: 5px 8px 5px 12px; text-align: left; font: inherit; cursor: pointer; }
      .nw-chapter-item:hover { background: var(--nw-selected); }
      .nw-chapter-item.is-active { background: var(--nw-selected); border-color: transparent; color: var(--nw-fg); }
      .nw-chapter-item.is-active::before { content: ''; position: absolute; left: 0; top: 50%; width: 3px; height: 20px; border-radius: 0 3px 3px 0; background: var(--nw-accent); transform: translateY(-50%); }
      .nw-chapter-item-title { flex: 1 1 auto; min-width: 0; font-size: var(--nw-ui); font-weight: 500; line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-chapter-item.is-active .nw-chapter-item-title { font-weight: 600; }
      .nw-chapter-item-meta { flex: 0 0 auto; color: var(--nw-muted); font-size: var(--nw-aux); font-variant-numeric: tabular-nums; white-space: nowrap; }
      .nw-chapter-dirty-dot { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: var(--nw-warn); }
      .nw-rail-foot { display: flex; flex-direction: column; gap: 6px; padding: 9px 10px; border-top: 1px solid var(--nw-line); }
      .nw-main-pane { min-width: 0; min-height: 0; overflow-y: auto; background: var(--nw-bg); }
      .nw-main-pane-inner { width: 100%; max-width: 900px; margin: 0 auto; padding: 14px 16px 28px; display: flex; flex-direction: column; gap: 10px; }
      .nw-main-pane-inner > .nw-body { padding: 0; overflow: visible; }
      .nw-info-rail { background: var(--nw-surface); border-left: 1px solid var(--nw-line); padding-bottom: 18px; }
      .nw-info-head { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 11px 12px 9px; background: var(--nw-surface); border-bottom: 1px solid var(--nw-line); }
      .nw-info-body { display: flex; flex-direction: column; gap: 9px; padding: 10px 10px 0; }
      .nw-info-card { display: flex; flex-direction: column; gap: 6px; padding: 10px 0; border: 0; border-bottom: 1px solid var(--nw-line); border-radius: 0; background: transparent; }
      .nw-info-text { font-size: var(--nw-reading); line-height: 1.6; overflow-wrap: anywhere; white-space: pre-wrap; }
      .nw-info-quote { border-left: 3px solid var(--nw-quote-line, var(--nw-border)); border-radius: 0 6px 6px 0; padding: 9px 11px; background: var(--nw-quote-bg, var(--nw-selected)); }
      .nw-main-modal { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 18px; }
      .nw-main-modal-inner { width: 100%; max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; gap: 10px; }
      .nw-import-form { max-width: 760px; }
      .nw-dropzone { border: 1.5px dashed var(--nw-border); border-radius: var(--nw-radius-lg); background: var(--nw-bg); padding: 18px 14px; display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; cursor: pointer; outline: none; transition: border-color var(--nw-motion-hover) var(--nw-motion-ease), background-color var(--nw-motion-hover) var(--nw-motion-ease); }
      .nw-dropzone:hover, .nw-dropzone:focus-visible, .nw-dropzone.is-dragging { border-color: var(--nw-accent); background: var(--nw-selected); }
      .nw-dropzone-icon { color: var(--nw-muted); display: inline-flex; margin-bottom: 2px; }
      .nw-dropzone-title { font-size: var(--nw-ui); font-weight: 600; }
      .nw-import-card { display: flex; flex-direction: column; gap: 8px; padding: 11px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-lg); background: var(--nw-surface); }
      .nw-import-file { min-width: 0; font-size: var(--nw-ui); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-import-meta { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
      .nw-import-fields { align-items: flex-start; }
      .nw-import-toc { display: flex; flex-direction: column; gap: 5px; padding: 8px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-bg); }
      .nw-import-toc-list { max-height: 150px; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; }
      .nw-import-toc-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 3px 2px; border-bottom: 1px solid var(--nw-line); }
      .nw-import-toc-row:last-child { border-bottom: 0; }
      .nw-import-toc-title { min-width: 0; font-size: var(--nw-aux); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-import-correction { display: flex; flex-direction: column; gap: 6px; }
      .nw-import-advanced { border-top: 1px solid var(--nw-line); padding-top: 8px; }
      .nw-import-advanced > summary { color: var(--nw-muted); padding: 2px 0; }
      .nw-import-result-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-surface); }
      .nw-import-result-fail { align-items: flex-start; }
      .nw-drop-overlay { position: absolute; inset: 0; z-index: 40; display: grid; place-items: center; padding: 24px; background: var(--nw-bg); pointer-events: none; }
      .nw-drop-overlay-card { width: min(420px, 100%); padding: 28px; display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; border: 1.5px dashed var(--nw-accent); border-radius: var(--nw-radius-lg); background: var(--nw-surface); }
      /* ---- V0.6-04 writing shell ---- */
      .nw-workbench { position: relative; }
      .nw-resize-handle { position: relative; cursor: col-resize; background: transparent; touch-action: none; z-index: 5; min-width: 0; }
      .nw-resize-handle::after { content: ''; position: absolute; top: 0; bottom: 0; left: 2px; width: 1px; background: var(--nw-line); transition: background-color var(--nw-motion-hover) var(--nw-motion-ease), left var(--nw-motion-hover) var(--nw-motion-ease), width var(--nw-motion-hover) var(--nw-motion-ease); }
      .nw-resize-handle:hover::after { left: 1px; width: 3px; background: var(--nw-accent); }
      .nw-chapter-rail.is-collapsed { visibility: hidden; pointer-events: none; overflow: hidden; border-right: 0; }
      .nw-main-pane.is-writer { display: flex; flex-direction: column; overflow: hidden; }
      .nw-main-pane-inner.is-writer { flex: 1 1 auto; min-height: 0; max-width: none; padding: 0; gap: 0; display: flex; flex-direction: column; }
      .nw-writer-holder.is-hidden-tab { display: none !important; }
      .nw-main-pane.is-writer { background: var(--nw-paper-bg); color: var(--nw-paper-fg); }
      .nw-writer-shell { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; background: var(--nw-paper-bg); }
      .nw-writer-top { flex: 0 0 auto; z-index: 4; display: flex; align-items: center; flex-wrap: wrap; gap: 5px; min-height: 40px; padding: 4px 12px; background: var(--nw-topbar, var(--nw-surface)); color: var(--nw-fg); border-bottom: 1px solid var(--nw-line); }
      .nw-writer-bottom { flex: 0 0 auto; z-index: 4; display: flex; align-items: center; flex-wrap: wrap; gap: 7px; min-height: 34px; padding: 4px 12px; background: var(--nw-topbar, var(--nw-surface)); color: var(--nw-fg); border-top: 1px solid var(--nw-line); }
      .nw-writer-top .nw-btn, .nw-writer-bottom .nw-btn { padding: 3px 7px; }
      .nw-writer-icon-btn { padding: 3px 6px; min-width: 28px; justify-content: center; }
      .nw-writer-grow { flex: 1 1 auto; }
      .nw-writer-count { font-size: var(--nw-aux); color: var(--nw-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
      .nw-writer-status { display: inline-flex; align-items: center; gap: 5px; font-size: var(--nw-aux); color: var(--nw-muted); white-space: nowrap; }
      .nw-writer-status > svg { flex: 0 0 auto; }
      .nw-writer-status.is-dirty { color: var(--nw-warn); font-weight: 600; }
      .nw-writer-status.is-saved { color: var(--nw-success); }
      .nw-writer-status.is-busy { color: var(--nw-accent); }
      .nw-writer-status.is-readonly { color: var(--nw-muted); }
      .nw-writer-status-sep { color: var(--nw-line); }
      .nw-writer-running { display: inline-flex; align-items: center; gap: 5px; }
      .nw-writer-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--nw-accent); animation: nw-pulse 1s ease-in-out infinite; }
      @keyframes nw-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .25; } }
      .nw-version-select { width: auto; max-width: 150px; height: 28px; padding: 2px 6px; font-size: var(--nw-aux); }
      .nw-writer-alert { margin: 8px 12px 0; }
      .nw-writer-notice { margin: 8px 12px 0; }
      .nw-conflict { margin: 8px 12px 0; padding: 8px 10px; border: 1px solid var(--nw-warn); border-radius: var(--nw-radius-md); background: var(--nw-surface); color: var(--nw-fg); display: flex; flex-direction: column; gap: 6px; font-size: var(--nw-aux); line-height: 1.55; }
      .nw-editor-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; background: var(--nw-paper-bg, var(--nw-bg)); }
      .nw-editor-paper { width: 100%; min-height: 100%; margin: 0; padding: 36px max(24px, calc((100% - var(--nw-reader-width, 760px)) / 2)) 96px; border: 0; border-radius: 0; box-shadow: none; background-color: var(--nw-paper-bg, var(--nw-bg)); color: var(--nw-paper-fg, var(--nw-fg)); font-family: var(--nw-reader-font, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif); }
      .nw-paper-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px 16px; padding-bottom: 0; margin-bottom: 24px; border-bottom: 0; color: var(--nw-paper-fg, var(--nw-fg)); font-family: var(--nw-reader-font, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif); }
      .nw-paper-heading { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
      .nw-paper-volume { font-family: var(--nw-font-ui); color: color-mix(in srgb, var(--nw-paper-fg, var(--nw-fg)) 62%, transparent); font-size: var(--nw-aux); font-weight: 500; letter-spacing: .02em; overflow-wrap: anywhere; }
      .nw-paper-title { font-size: clamp(24px, calc(var(--nw-reader-size, 19px) * 1.38), 30px); line-height: 1.38; font-weight: 600; letter-spacing: .01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: text; }
      .nw-paper-meta { font-family: var(--nw-font-ui); color: color-mix(in srgb, var(--nw-paper-fg, var(--nw-fg)) 62%, transparent); font-size: var(--nw-aux); white-space: nowrap; }
      .nw-writer-edit-wrap { position: relative; }
      .nw-writer-placeholder { position: absolute; inset: 0; color: var(--nw-paper-fg); opacity: .5; pointer-events: none; font-size: var(--nw-reader-size); line-height: var(--nw-reader-line); text-indent: var(--nw-reader-indent); }
      .nw-writer-editor { outline: none; min-height: 50vh; white-space: pre-wrap; overflow-wrap: break-word; font-family: var(--nw-reader-font); font-size: var(--nw-reader-size); line-height: var(--nw-reader-line); caret-color: var(--nw-accent); }
      .nw-writer-editor p { margin: 0 0 var(--nw-reader-gap); text-indent: var(--nw-reader-indent); min-height: calc(var(--nw-reader-line) * 1em); white-space: pre-wrap; overflow-wrap: break-word; }
      .nw-writer-editor p:last-child { margin-bottom: 0; }
      .nw-writer-editor[contenteditable="false"] { opacity: .7; }
      .nw-writer-backdrop { position: absolute; inset: 0; z-index: 12; background: transparent; }
      .nw-writer-sheet { position: absolute; z-index: 13; display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-lg); background: var(--nw-surface); box-shadow: 0 12px 32px rgba(0, 0, 0, .16); max-height: calc(100% - 108px); overflow-y: auto; }
      .nw-writer-sheet.is-ai { left: 50%; bottom: 54px; transform: translateX(-50%); width: min(540px, calc(100% - 24px)); }
      .nw-writer-sheet.is-side { right: 12px; top: 60px; width: min(340px, calc(100% - 24px)); max-height: calc(100% - 128px); }
      .nw-sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .nw-sheet-title { font-size: var(--nw-ui); font-weight: 600; }
      .nw-ai-modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
      .nw-ai-mode { appearance: none; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-md); background: var(--nw-bg); color: var(--nw-fg); padding: 8px; text-align: left; font: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 3px; }
      .nw-ai-mode strong { font-size: var(--nw-aux); font-weight: 600; }
      .nw-ai-mode span { font-size: var(--nw-aux); color: var(--nw-muted); line-height: 1.45; }
      .nw-ai-mode:hover { border-color: var(--nw-accent); }
      .nw-ai-mode[aria-pressed="true"] { border-color: var(--nw-accent); background: var(--nw-selected); box-shadow: inset 0 0 0 1px var(--nw-accent); }
      .nw-ai-fields { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
      .nw-range-row { display: grid; grid-template-columns: 76px minmax(0, 1fr) 48px; align-items: center; gap: 8px; font-size: var(--nw-action); color: var(--nw-muted); }
      .nw-range-row input { width: 100%; }
      .nw-range-val { text-align: right; font-variant-numeric: tabular-nums; color: var(--nw-muted); }
      .nw-reader-section { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; border: 0; }
      .nw-reader-section legend { padding: 0; margin-bottom: 2px; font-size: var(--nw-aux); font-weight: 600; color: var(--nw-muted); }
      .nw-progress-stats { display: flex; flex-direction: column; gap: 4px; font-size: var(--nw-aux); color: var(--nw-muted); }
      .nw-progress-stats strong { color: var(--nw-fg); font-weight: 600; }
      .nw-kbd { display: inline-flex; align-items: center; padding: 0 4px; border: 1px solid var(--nw-border); border-radius: 4px; background: var(--nw-bg); color: var(--nw-muted); font: var(--nw-aux)/1.6 ui-monospace, SFMono-Regular, Consolas, monospace; white-space: nowrap; }
      .nw-search-backdrop { position: absolute; inset: 0; z-index: 60; display: flex; align-items: flex-start; justify-content: center; padding: 10vh 16px 16px; background: rgba(0, 0, 0, .28); }
      .nw-search-dialog { width: min(640px, 100%); max-height: 76vh; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-lg); background: var(--nw-surface); box-shadow: 0 18px 48px rgba(0, 0, 0, .22); }
      .nw-search-head { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--nw-line); }
      .nw-search-input { flex: 1 1 auto; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--nw-fg); font: inherit; font-size: var(--nw-action); line-height: 1.6; }
      .nw-search-input::placeholder { color: var(--nw-muted); }
      .nw-search-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
      .nw-search-group { padding: 7px 8px 3px; font-size: var(--nw-aux); font-weight: 600; letter-spacing: .04em; color: var(--nw-muted); }
      .nw-search-item { appearance: none; width: 100%; border: 0; border-radius: var(--nw-radius-md); background: transparent; color: var(--nw-fg); display: flex; align-items: flex-start; gap: 9px; padding: 8px 9px; text-align: left; font: inherit; cursor: pointer; }
      .nw-search-item:hover, .nw-search-item[aria-selected="true"] { background: var(--nw-selected); }
      .nw-search-item-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; }
      .nw-search-item-title { font-size: var(--nw-ui); font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
      .nw-search-item-desc { font-size: var(--nw-aux); color: var(--nw-muted); line-height: 1.5; overflow-wrap: anywhere; }
      .nw-search-item-tag { flex: 0 0 auto; margin-top: 1px; }
      .nw-search-empty { padding: 22px 12px; display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; }
      .nw-search-foot { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 7px 12px; border-top: 1px solid var(--nw-line); font-size: var(--nw-aux); color: var(--nw-muted); }
      .nw-search-settings { flex: 0 0 auto; max-height: 42vh; overflow-y: auto; padding: 10px 12px 12px; border-top: 1px solid var(--nw-border); display: flex; flex-direction: column; gap: 8px; background: var(--nw-bg); }
      .nw-hide-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 5px 10px; }
      .nw-details { font-size: var(--nw-aux); color: var(--nw-muted); }
      .nw-details > summary { cursor: pointer; }
      .nw-details-body { margin-top: 5px; line-height: 1.6; word-break: break-word; }
      .nw-root-main.is-focus .nw-main-header, .nw-root-main.is-focus .nw-work-categories, .nw-root-main.is-focus .nw-compat { display: none !important; }
      .nw-chapter-add { display: flex; flex-direction: column; gap: 6px; padding: 8px; border-bottom: 1px solid var(--nw-line); }
      .nw-chapter-add summary { cursor: pointer; font-size: var(--nw-aux); }
      .nw-volume-head { display: flex; align-items: center; gap: 4px; padding: 5px 4px 4px 8px; border-radius: var(--nw-radius-sm); cursor: default; min-width: 0; }
      .nw-chapter-add { flex: 0 0 auto; }
      .nw-rail-tools { flex: 0 0 auto; padding: 0 9px 8px; border-bottom: 1px solid var(--nw-line); }
      .nw-rail-search { position: relative; display: flex; align-items: center; gap: 2px; }
      .nw-rail-search .nw-input { flex: 1 1 auto; min-width: 0; font-size: var(--nw-action); padding-right: 26px; }
      .nw-rail-search-clear { position: absolute; right: 4px; appearance: none; border: 0; background: transparent; color: var(--nw-muted); font-size: var(--nw-action); line-height: 1; padding: 2px 6px; cursor: pointer; border-radius: var(--nw-radius-sm); }
      .nw-rail-search-clear:hover { color: var(--nw-fg); background: var(--nw-selected); }
      .nw-rail-add-menu { flex: 0 0 auto; display: flex; flex-direction: column; gap: 2px; padding: 5px; margin: 0 9px 4px; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-md); background: var(--nw-surface); box-shadow: 0 8px 22px rgba(0, 0, 0, .12); }
      .nw-volume-group { display: flex; flex-direction: column; gap: 2px; margin-bottom: 4px; }
      .nw-volume-group.is-selected-volume > .nw-volume-head { background: var(--nw-selected); }
      .nw-volume-toggle { appearance: none; border: 0; background: transparent; color: var(--nw-fg); font: inherit; font-size: var(--nw-aux); font-weight: 600; cursor: pointer; padding: 1px 3px; text-align: left; min-width: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-volume-title { font-size: var(--nw-aux); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
      .nw-volume-selected-dot { flex: 0 0 auto; width: 5px; height: 5px; border-radius: 50%; background: var(--nw-accent); }
      .nw-volume-meta { color: var(--nw-muted); font-size: var(--nw-aux); font-variant-numeric: tabular-nums; margin-left: auto; padding-left: 6px; white-space: nowrap; }
      .nw-volume-actions { display: inline-flex; align-items: center; gap: 2px; opacity: 0; }
      .nw-volume-head:hover .nw-volume-actions, .nw-volume-head:focus-within .nw-volume-actions, .nw-volume-head.is-menu-open .nw-volume-actions { opacity: 1; }
      .nw-icon-btn { appearance: none; border: 1px solid transparent; border-radius: 5px; background: transparent; color: var(--nw-muted); font: inherit; font-size: var(--nw-aux); padding: 1px 4px; cursor: pointer; white-space: nowrap; }
      .nw-icon-btn:hover:not(:disabled) { color: var(--nw-fg); border-color: var(--nw-border); background: var(--nw-bg); }
      .nw-icon-btn:disabled { opacity: .45; cursor: not-allowed; }
      .nw-icon-btn[aria-pressed="true"] { color: var(--nw-accent); font-weight: 600; }
      .nw-volume-empty { color: var(--nw-muted); font-size: var(--nw-aux); padding: 2px 8px 4px; }
      .nw-volume-outline { display: flex; flex-direction: column; gap: 5px; padding: 6px; margin: 2px 2px 4px; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-md); background: var(--nw-bg); }
      .nw-volume-outline .nw-select { font-size: var(--nw-action); padding: 4px 6px; }
      .nw-chapter-row { position: relative; display: flex; align-items: center; min-width: 0; }
      .nw-chapter-row .nw-chapter-item { flex: 1 1 auto; min-width: 0; }
      .nw-chapter-row.is-dragging { opacity: .4; }
      .nw-chapter-row.is-drag-target-before::after, .nw-chapter-row.is-drag-target-after::after { content: ''; position: absolute; left: 4px; right: 4px; height: 2px; background: var(--nw-accent); pointer-events: none; }
      .nw-chapter-row.is-drag-target-before::after { top: -1px; }
      .nw-chapter-row.is-drag-target-after::after { bottom: -1px; }
      .nw-chapter-row.is-drag-target-before::before, .nw-chapter-row.is-drag-target-after::before { content: ''; position: absolute; left: 0; top: 50%; width: 6px; height: 6px; margin-top: -3px; border-radius: 50%; background: var(--nw-accent); pointer-events: none; }
      .nw-volume-group.is-drop-target { outline: 1px dashed var(--nw-accent); outline-offset: 1px; border-radius: var(--nw-radius-sm); }
      .nw-trash-section { border-top: 1px solid var(--nw-line); padding: 7px 9px; display: flex; flex-direction: column; gap: 5px; }
      .nw-trash-list { display: flex; flex-direction: column; gap: 5px; max-height: 220px; overflow-y: auto; }
      .nw-trash-toggle { appearance: none; border: 0; background: transparent; color: var(--nw-fg); font: inherit; font-size: var(--nw-aux); font-weight: 600; text-align: left; cursor: pointer; padding: 2px 0; }
      .nw-trash-item { border: 1px solid var(--nw-border); border-radius: var(--nw-radius-sm); padding: 5px 6px; display: flex; flex-direction: column; gap: 3px; background: var(--nw-bg); }
      .nw-chapter-search-results { display: flex; flex-direction: column; gap: 3px; padding: 0 7px 10px; }
      .nw-search-hit { appearance: none; border: 1px solid transparent; border-radius: var(--nw-radius-md); background: transparent; color: var(--nw-fg); font: inherit; text-align: left; padding: 7px 8px; cursor: pointer; display: flex; flex-direction: column; gap: 2px; }
      .nw-search-hit:hover:not(:disabled) { background: var(--nw-selected); }
      .nw-search-hit:disabled { opacity: .5; cursor: not-allowed; }
      .nw-search-hit-title { font-size: var(--nw-action); font-weight: 600; overflow-wrap: anywhere; }
      .nw-search-hit-meta { color: var(--nw-muted); font-size: var(--nw-aux); }
      .nw-search-hit-snippet { color: var(--nw-muted); font-size: var(--nw-aux); overflow-wrap: anywhere; line-height: 1.45; }
      .nw-info-rail .nw-kv { grid-template-columns: minmax(0, 1fr); gap: 3px; }
      .nw-root-main.is-focus .nw-editor-paper { padding-top: 30px; padding-bottom: 72px; }
      /* ---- V0.6-06 unified task center ---- */
      .nw-task-toolbar .nw-field { min-width: 180px; }
      .nw-task-grid { display: grid; grid-template-columns: minmax(280px, 370px) minmax(0, 1fr); gap: 14px; align-items: start; }
      .nw-task-list { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
      .nw-task-card { appearance: none; width: 100%; text-align: left; font: inherit; color: var(--nw-fg); display: flex; flex-direction: column; gap: 6px; padding: 12px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-lg); background: var(--nw-surface); cursor: pointer; }
      .nw-task-card:hover { border-color: var(--nw-border); background: var(--nw-selected); }
      .nw-task-card[aria-pressed="true"] { border-color: var(--nw-accent); box-shadow: inset 0 0 0 1px var(--nw-accent); }
      .nw-task-card-title { font-size: var(--nw-ui); font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
      .nw-task-card-error { color: var(--nw-error); font-size: var(--nw-aux); line-height: 1.5; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .nw-task-card-row { display: flex; align-items: flex-start; gap: 6px; min-width: 0; }
      .nw-task-card-row .nw-task-card { flex: 1; min-width: 0; }
      .nw-task-check { flex: none; margin: 13px 0 0; accent-color: var(--nw-accent); }
      .nw-task-actions { padding: 8px 10px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-lg); background: var(--nw-surface); }
      .nw-task-actions .nw-field { min-width: 150px; }
      .nw-task-pager { padding: 4px 2px 0; }
      .nw-task-page .nw-details .nw-input { width: auto; flex: 1 1 180px; min-width: 0; }
      .nw-task-detail { position: sticky; top: 12px; min-width: 0; display: flex; flex-direction: column; gap: 11px; padding: 16px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-lg); background: var(--nw-surface); }
      .nw-task-detail-title { margin: 2px 0 0; font-size: var(--nw-heading); line-height: 1.45; font-weight: 600; overflow-wrap: anywhere; }
      .nw-task-stage { display: flex; flex-direction: column; gap: 5px; }
      .nw-task-preview { max-height: 44vh; overflow: auto; padding: 11px 12px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-bg); white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--nw-reading); line-height: 1.75; }
      /* ---- V0.6-07 selection menu, lookup panel and DSH handoff ---- */
      .nw-selection-menu { position: absolute; z-index: 18; width: min(260px, calc(100% - 16px)); max-height: min(70vh, 420px); overflow-y: auto; display: flex; flex-direction: column; gap: 2px; padding: 5px; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-lg); background: var(--nw-surface); box-shadow: 0 10px 28px rgba(0, 0, 0, .16); }
      .nw-selection-menu-cap { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 2px 4px 3px 8px; color: var(--nw-muted); font-size: var(--nw-aux); }
      .nw-selection-menu-cap span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-selection-menu-item { appearance: none; border: 0; border-radius: var(--nw-radius-sm); background: transparent; color: var(--nw-fg); padding: 7px 8px; text-align: left; font: inherit; font-size: var(--nw-action); line-height: 1.4; cursor: pointer; }
      .nw-selection-menu-item:hover, .nw-selection-menu-item:focus-visible { background: var(--nw-selected); outline: none; }
      .nw-lookup-panel { position: absolute; z-index: 14; right: 12px; top: 56px; bottom: 56px; width: min(420px, calc(100% - 24px)); display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-lg); background: var(--nw-surface); box-shadow: 0 12px 32px rgba(0, 0, 0, .16); overflow-y: auto; }
      .nw-lookup-section { display: flex; flex-direction: column; gap: 6px; }
      .nw-lookup-item { border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-bg); padding: 8px; display: flex; flex-direction: column; gap: 4px; font-size: var(--nw-reading); line-height: 1.6; }
      .nw-lookup-item.is-flat { background: transparent; padding: 6px 0 0; border: 0; border-top: 1px dashed var(--nw-line); border-radius: 0; }
      .nw-lookup-quote { border-left: 3px solid var(--nw-quote-line, var(--nw-border)); border-radius: 0 6px 6px 0; padding: 8px 10px; background: var(--nw-quote-bg, var(--nw-selected)); color: var(--nw-fg); font-size: var(--nw-reading); line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
      .nw-lookup-source { appearance: none; width: 100%; text-align: left; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-bg); color: var(--nw-fg); padding: 8px; font: inherit; font-size: var(--nw-reading); line-height: 1.55; cursor: pointer; display: flex; flex-direction: column; gap: 3px; }
      .nw-lookup-source:hover, .nw-lookup-source:focus-visible { border-color: var(--nw-accent); outline: none; }
      .nw-lookup-kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 8px; margin: 0; font-size: var(--nw-reading); }
      .nw-lookup-kv dt { color: var(--nw-muted); white-space: nowrap; }
      .nw-lookup-kv dd { margin: 0; overflow-wrap: anywhere; }

      /* V0.6-08: all sizes and colors are scoped to this plugin root. */
      .nw-root { width: 100%; min-width: 0; overflow: hidden; container: nw-surface / inline-size; overflow-wrap: anywhere; }
      .nw-root :where(button, input, select, textarea) { max-width: 100%; accent-color: var(--nw-accent); }
      .nw-root :where(button, input, select, textarea, summary):focus-visible { outline: 2px solid var(--nw-accent); outline-offset: 2px; }
      .nw-root :where(.nw-card, .nw-item, .nw-list, .nw-field, .nw-row, .nw-row-between, .nw-shelf-card, .nw-info-card, .nw-main-pane-inner) { min-width: 0; }
      .nw-root .nw-row-between, .nw-root .nw-shelf-head, .nw-root .nw-rail-head, .nw-root .nw-info-head { flex-wrap: wrap; }
      .nw-root :where(.nw-input, .nw-select, .nw-textarea) { background: var(--nw-input); font-size: var(--nw-action); }
      .nw-root .nw-select { -webkit-appearance: none; appearance: none; padding-right: 30px; background-image: linear-gradient(45deg, transparent 50%, var(--nw-muted) 50%), linear-gradient(135deg, var(--nw-muted) 50%, transparent 50%); background-position: calc(100% - 15px) 55%, calc(100% - 10px) 55%; background-size: 5px 5px, 5px 5px; background-repeat: no-repeat; }
      .nw-root input[type="range"] { -webkit-appearance: none; appearance: none; height: 18px; background: transparent; cursor: pointer; }
      .nw-root input[type="range"]::-webkit-slider-runnable-track { height: 4px; border-radius: 999px; background: var(--nw-selected); }
      .nw-root input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 14px; height: 14px; margin-top: -5px; border-radius: 50%; background: var(--nw-accent); border: 2px solid var(--nw-input); box-shadow: 0 1px 3px rgba(0, 0, 0, .18); }
      .nw-root input[type="range"]::-moz-range-track { height: 4px; border-radius: 999px; background: var(--nw-selected); }
      .nw-root input[type="range"]::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: var(--nw-accent); border: 2px solid var(--nw-input); box-shadow: 0 1px 3px rgba(0, 0, 0, .18); }
      .nw-root .nw-textarea, .nw-root .nw-codearea { font-size: var(--nw-reading); }
      .nw-root .nw-editor { font: var(--nw-reader-size)/var(--nw-reader-line) var(--nw-reader-font); background: var(--nw-paper-bg); color: var(--nw-paper-fg); }
      .nw-root .nw-pre, .nw-root .nw-info-text, .nw-root .nw-kv dd, .nw-root .nw-lookup-item, .nw-root .nw-lookup-source, .nw-root .nw-knowledge-text { font-size: var(--nw-reading); line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
      .nw-root .nw-details-body { font-size: var(--nw-ui); }
      .nw-root .nw-main-pane-inner:not(.is-writer) .nw-small:not(.nw-muted), .nw-root .nw-home .nw-small:not(.nw-muted) { font-size: var(--nw-reading); }
      .nw-root .nw-btn, .nw-root .nw-btn-small { font-size: var(--nw-action); white-space: nowrap; }
      .nw-root .nw-more-item { font-size: var(--nw-action); white-space: normal; }
      .nw-root .nw-tag { white-space: normal; max-width: 100%; }
      .nw-root .nw-main-header, .nw-root .nw-header, .nw-root .nw-main-actions { flex-wrap: wrap; }
      .nw-root .nw-main-header { position: relative; z-index: 6; padding: 8px 16px; gap: 8px; }
      .nw-root .nw-main-header .nw-more { position: static; }
      .nw-root .nw-main-header .nw-more-menu { right: 8px; max-width: calc(100% - 16px); max-height: 50vh; overflow: auto; }
      .nw-root .nw-main-crumb { flex: 1 1 110px; }
      .nw-root .nw-shelf { grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--nw-ui) * 17)), 1fr)); }
      .nw-root .nw-shelf-head { align-items: flex-start; }
      .nw-root .nw-version-select { height: auto; min-height: 32px; }
      .nw-root .nw-version-select { max-width: min(100%, 230px); }
      .nw-root .nw-workbench { overflow: hidden; grid-template-rows: minmax(0, 1fr); }
      .nw-root .nw-chapter-rail, .nw-root .nw-info-rail { min-width: 0; }
      .nw-root .nw-main-pane { container: nw-pane / inline-size; }
      .nw-root .nw-editor-scroll { background: var(--nw-paper-bg); padding: 0; }
      .nw-root .nw-paper-preview { background-color: var(--nw-paper-bg); color: var(--nw-paper-fg); border: 1px solid var(--nw-line); }
      .nw-root :is(.nw-editor-paper, .nw-paper-preview, .nw-editor)[data-bg="paper"] { background-color: var(--nw-paper-texture); background-image: repeating-linear-gradient(0deg, color-mix(in srgb, var(--nw-grid-color) 6%, transparent) 0 1px, transparent 1px 4px); }
      .nw-root :is(.nw-editor-paper, .nw-paper-preview, .nw-editor)[data-bg="grid"] { background-image: linear-gradient(color-mix(in srgb, var(--nw-grid-color) 13%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--nw-grid-color) 13%, transparent) 1px, transparent 1px); background-size: 24px 24px; }
      .nw-root .nw-editor-paper .nw-muted { color: var(--nw-paper-fg); }
      .nw-root .nw-writer-editor { caret-color: var(--nw-paper-fg); }
      .nw-root .nw-writer-editor::selection, .nw-root .nw-writer-editor *::selection { color: var(--nw-paper-fg); background: color-mix(in srgb, var(--nw-paper-fg) 22%, transparent); }
      .nw-root .nw-rail-drawer { position: absolute; z-index: 8; top: 0; bottom: 0; width: min(340px, 90%); max-width: 100%; box-shadow: 0 6px 24px #0003; }
      .nw-root .nw-chapter-rail.nw-rail-drawer { left: 0; }
      .nw-root .nw-info-rail.nw-rail-drawer { right: 0; }
      .nw-root .nw-drawer-backdrop { position: absolute; inset: 0; z-index: 7; background: #0002; }
      .nw-root .nw-appearance-backdrop { position: absolute; inset: 0; z-index: 39; background: #0002; }
      .nw-root .nw-appearance-sheet { position: absolute; right: 8px; top: 8px; bottom: 8px; z-index: 40; width: min(390px, calc(100% - 16px)); max-height: none; }
      .nw-root .nw-appearance-sheet .nw-sheet-head { position: sticky; top: -12px; background: var(--nw-surface); z-index: 1; padding: 6px 0; }
      .nw-root .nw-paper-preview { width: min(100%, var(--nw-reader-width)); padding: 14px; border-radius: var(--nw-radius-md); box-shadow: none; font: var(--nw-reader-size)/var(--nw-reader-line) var(--nw-reader-font); }
      .nw-root .nw-paper-preview p { margin: 0 0 var(--nw-reader-gap); text-indent: var(--nw-reader-indent); }
      .nw-root .nw-paper-preview p:last-child { margin: 0; }
      .nw-root .nw-range-row { grid-template-columns: minmax(4em, auto) minmax(0, 1fr) auto; }
      .nw-root .nw-writer-top, .nw-root .nw-writer-bottom { position: relative; }
      .nw-root .nw-more-item { overflow-wrap: anywhere; }
      .nw-root .nw-search-backdrop { padding: 12px; }
      .nw-root .nw-search-dialog { max-height: 100%; }
      .nw-root .nw-writer-sheet:not(.nw-appearance-sheet) { max-height: calc(100% - 58px); }
      .nw-root .nw-writer-sheet.is-ai { bottom: 8px; }
      .nw-root .nw-writer-sheet.is-side { top: 8px; bottom: 8px; }
      @container nw-surface (max-width: 760px) {
        .nw-root .nw-main-modal { padding: 12px; }
        .nw-root .nw-task-grid { grid-template-columns: minmax(0, 1fr); }
        .nw-root .nw-task-detail { position: static; }
        .nw-root .nw-main-crumb { flex-basis: 100%; order: 2; }
        .nw-root .nw-main-header .nw-kbd { display: none; }
        .nw-root .nw-shelf { grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); }
      }
      @container nw-pane (max-width: 470px) {
        .nw-root .nw-writer-top, .nw-root .nw-writer-bottom { padding: 6px; gap: 4px; }
        .nw-root .nw-editor-paper { padding-inline: 16px; }
        .nw-root .nw-kv { grid-template-columns: minmax(0, 1fr); }
        .nw-root .nw-kv dd { margin-bottom: 4px; }
      }
      @container nw-surface (max-width: 420px) {
        .nw-root .nw-kv, .nw-root .nw-lookup-kv { grid-template-columns: minmax(0, 1fr); }
        .nw-root .nw-kv dd, .nw-root .nw-lookup-kv dd { margin-bottom: 4px; }
      }

      /* ---- UI-03 writing desk: fixed editor + right detail / directory / tool rail ---- */
      .nw-root .nw-dock { position: relative; display: flex; flex-direction: column; align-items: stretch; min-width: 0; min-height: 0; height: 100%; padding: 0; overflow: hidden; background: var(--nw-surface); border-left: 1px solid var(--nw-line); }
      .nw-root .nw-dock.is-hidden { display: none; }
      .nw-root .nw-dock.is-overlay { position: absolute; grid-column: auto; top: 0; right: 0; bottom: 0; z-index: 14; width: var(--nw-dock-overlay-w, 360px); max-width: calc(100% - 24px); border-left: 1px solid var(--nw-line); box-shadow: -8px 0 28px rgba(0, 0, 0, .18); }
      .nw-root .nw-dock-top { flex: 0 0 auto; display: flex; align-items: center; gap: 1px; min-height: 40px; padding: 0 8px; border-bottom: 1px solid var(--nw-line); background: var(--nw-surface); }
      .nw-root .nw-dock-tab { appearance: none; border: 0; border-bottom: 2px solid transparent; border-radius: var(--nw-radius-sm) var(--nw-radius-sm) 0 0; background: transparent; color: var(--nw-muted); padding: 6px 9px 5px; font: inherit; font-size: var(--nw-action); font-weight: 500; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; }
      .nw-root .nw-dock-tab:hover { color: var(--nw-fg); background: var(--nw-selected); }
      .nw-root .nw-dock-tab[aria-selected="true"], .nw-root .nw-dock-tab[aria-pressed="true"] { color: var(--nw-accent); border-bottom-color: var(--nw-accent); font-weight: 600; }
      .nw-root .nw-dock-grow { flex: 1 1 auto; }
      .nw-root .nw-dock-more-btn { flex: 0 0 auto; white-space: nowrap; }
      .nw-root .nw-dock-collapse-btn { flex: 0 0 auto; padding: 3px 8px; }
      .nw-root .nw-dock-tools-row { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 0 10px; border-bottom: 1px solid var(--nw-line); background: var(--nw-bg); color: var(--nw-muted); font-size: var(--nw-aux); }
      .nw-root .nw-dock-tools-row strong { color: var(--nw-fg); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
      .nw-root .nw-dock-tools-row .nw-dock-row-grow { flex: 1 1 auto; }
      .nw-root .nw-dock-detail { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--nw-surface); color: var(--nw-fg); font-size: var(--nw-info, 16px); }
      .nw-root .nw-dock-detail-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 8px 14px 28px; display: flex; flex-direction: column; gap: 12px; scrollbar-width: thin; }
      .nw-root .nw-dock-detail .nw-card, .nw-root .nw-dock-detail .nw-dialog { padding: 0; border: 0; border-radius: 0; background: transparent; gap: 8px; }
      .nw-root .nw-dock-detail .nw-card + .nw-card { padding-top: 12px; border-top: 1px solid var(--nw-line); }
      .nw-root .nw-dock-detail .nw-dialog { padding: 10px 0; border-top: 1px solid var(--nw-line); }
      .nw-root .nw-dock-detail .nw-item { padding: 9px 0; border: 0; border-bottom: 1px solid var(--nw-line); border-radius: 0; background: transparent; }
      .nw-root .nw-dock-detail .nw-info-text, .nw-root .nw-dock-detail .nw-kv dd,
      .nw-root .nw-dock-detail .nw-pre, .nw-root .nw-dock-detail .nw-dock-text, .nw-root .nw-dock-detail .nw-dock-lead,
      .nw-root .nw-dock-detail .nw-dock-note-text, .nw-root .nw-dock-detail .nw-dock-quote,
      .nw-root .nw-dock-detail .nw-reading { font-size: var(--nw-info, 16px); }
      .nw-root .nw-dock-detail .nw-info-text, .nw-root .nw-dock-detail .nw-kv, .nw-root .nw-dock-detail .nw-dock-text { line-height: 1.78; }
      .nw-root .nw-dock-detail .nw-dock-lead { font-size: calc(var(--nw-info, 16px) + 1px); font-weight: 600; line-height: 1.55; overflow-wrap: anywhere; }
      .nw-root .nw-dock-detail .nw-kv { grid-template-columns: minmax(0, 1fr); gap: 2px; }
      .nw-root .nw-dock-detail .nw-kv dt { font-size: var(--nw-aux); }
      .nw-root .nw-dock-detail .nw-kv dd { margin: 0 0 7px; }
      .nw-root .nw-dock-detail .nw-muted, .nw-root .nw-dock-detail .nw-small { font-size: var(--nw-aux); }
      .nw-root .nw-dock-detail .nw-textarea { line-height: 1.7; }
      .nw-root .nw-dock-detail .nw-note { border-left: 2px solid var(--nw-quote-line, var(--nw-border)); padding-left: 10px; }
      .nw-root .nw-dock-detail .nw-dock-sub { color: var(--nw-muted); font-size: var(--nw-aux); line-height: 1.5; overflow-wrap: anywhere; }
      .nw-root .nw-dock-detail .nw-dock-quote { border-left: 3px solid var(--nw-quote-line, var(--nw-accent)); border-radius: 0 6px 6px 0; padding: 10px 12px; background: var(--nw-quote-bg, var(--nw-selected)); color: var(--nw-fg); line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
      .nw-root .nw-dock-detail .nw-dock-chiprow { display: flex; flex-wrap: wrap; gap: 5px; }
      .nw-root .nw-dock-dir-title { padding: 0 6px 6px; font-size: var(--nw-action); color: var(--nw-muted); font-weight: 600; }
      .nw-root .nw-dock-dir-group { padding: 8px 6px 3px; font-size: var(--nw-aux); color: var(--nw-muted); font-weight: 600; letter-spacing: .03em; }
      .nw-root .nw-dock-dir-item { position: relative; appearance: none; width: 100%; border: 1px solid transparent; border-radius: var(--nw-radius-sm); background: transparent; color: var(--nw-fg); display: flex; flex-direction: column; gap: 2px; padding: 6px 7px 6px 12px; text-align: left; font: inherit; font-size: var(--nw-info, 16px); line-height: 1.45; cursor: pointer; }
      .nw-root .nw-dock-dir-item:hover { background: var(--nw-selected); }
      .nw-root .nw-dock-dir-item.is-active { background: var(--nw-selected); border-color: transparent; color: var(--nw-accent); font-weight: 600; }
      .nw-root .nw-dock-dir-item.is-active::before { content: ''; position: absolute; left: 0; top: 50%; width: 3px; height: 18px; border-radius: 0 3px 3px 0; background: var(--nw-accent); transform: translateY(-50%); }
      .nw-root .nw-dock-dir-label { overflow-wrap: anywhere; }
      .nw-root .nw-dock-dir-meta { font-size: var(--nw-aux); color: var(--nw-muted); font-weight: 400; line-height: 1.4; overflow-wrap: anywhere; }
      .nw-root .nw-dock-dir-inline { flex: 0 0 auto; max-height: 36%; overflow-y: auto; margin: 8px 12px 0; padding: 5px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-surface); scrollbar-width: thin; }
      .nw-root .nw-dock-all { display: flex; flex-direction: column; gap: 6px; }
      .nw-root .nw-dock-group { display: flex; flex-direction: column; gap: 5px; }
      .nw-root .nw-dock-group-title { padding: 6px 2px 0; font-size: var(--nw-aux); color: var(--nw-muted); font-weight: 600; letter-spacing: .04em; }
      .nw-root .nw-dock-group-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; }
      .nw-root .nw-dock-tool { appearance: none; border: 1px solid transparent; border-radius: var(--nw-radius-md); background: transparent; color: var(--nw-fg); display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 6px 8px; font: inherit; font-size: var(--nw-action); font-weight: 500; text-align: left; cursor: pointer; }
      .nw-root .nw-dock-tool:hover { background: var(--nw-selected); }
      .nw-root .nw-dock-tool[aria-pressed="true"] { color: var(--nw-accent); background: var(--nw-selected); font-weight: 600; }
      .nw-root .nw-dock-tool svg { flex: 0 0 auto; color: var(--nw-muted); }
      .nw-root .nw-dock-tool[aria-pressed="true"] svg { color: var(--nw-accent); }
      .nw-root .nw-dock-tool-label { overflow-wrap: anywhere; }
      .nw-root .nw-main-book { min-width: 0; color: var(--nw-fg); font-weight: 600; font-size: var(--nw-ui); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-root .nw-crumb-sep { color: var(--nw-muted); }
      .nw-root .nw-more-sep { border-top: 1px solid var(--nw-line); margin: 4px 0; }
      .nw-root .nw-dock-status-tag { align-self: flex-start; }
      .nw-root .nw-dock-foreshadow { display: flex; flex-direction: column; gap: 5px; padding: 10px 0 12px; border: 0; border-bottom: 1px solid var(--nw-line); border-radius: 0; background: transparent; }
      .nw-root .nw-dock-foreshadow:last-child { border-bottom: 0; }
      .nw-root .nw-dock-foreshadow.is-resolved { opacity: .82; }
      .nw-root .nw-dock-foreshadow.is-history-focus { background: color-mix(in srgb, var(--nw-accent) 7%, transparent); box-shadow: inset 2px 0 0 var(--nw-accent); padding-left: 8px; }
      .nw-root .nw-foreshadow-head { align-items: flex-start; gap: 6px; }
      .nw-root .nw-foreshadow-title { font-weight: 600; font-size: var(--nw-ui); line-height: 1.5; overflow-wrap: anywhere; }
      .nw-root .nw-foreshadow-desc { margin-top: 1px; color: var(--nw-fg); }
      .nw-root .nw-foreshadow-desc > summary { cursor: pointer; color: var(--nw-accent); font-size: var(--nw-aux); }
      .nw-root .nw-foreshadow-meta { color: var(--nw-muted); line-height: 1.65; }
      .nw-root .nw-foreshadow-status.is-open { color: var(--nw-accent); border-color: color-mix(in srgb, var(--nw-accent) 55%, var(--nw-line)); }
      .nw-root .nw-foreshadow-status.is-deferred { color: var(--nw-warn); border-color: color-mix(in srgb, var(--nw-warn) 55%, var(--nw-line)); }
      .nw-root .nw-foreshadow-status.is-resolved { color: var(--nw-success); border-color: color-mix(in srgb, var(--nw-success) 55%, var(--nw-line)); }
      .nw-root .nw-foreshadow-timeline { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; padding-left: 10px; border-left: 2px solid var(--nw-line); }
      .nw-root .nw-foreshadow-event { display: flex; flex-direction: column; gap: 4px; padding: 6px 0 6px 2px; }
      .nw-root .nw-foreshadow-event + .nw-foreshadow-event { border-top: 1px dashed var(--nw-line); }
      .nw-root .nw-foreshadow-event-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
      .nw-root .nw-foreshadow-event.is-invalid { opacity: .78; }
      .nw-root .nw-foreshadow-event.is-invalid .nw-foreshadow-chapter, .nw-root .nw-foreshadow-event.is-invalid .nw-link-btn { color: var(--nw-error); }
      .nw-root .nw-foreshadow-quote { padding: 3px 8px; border-left: 3px solid var(--nw-quote-line, var(--nw-line)); border-radius: 0 6px 6px 0; background: var(--nw-quote-bg, var(--nw-surface)); color: var(--nw-fg); font-size: var(--nw-aux); line-height: 1.65; }
      .nw-root .nw-link-btn { appearance: none; border: 0; padding: 0; background: transparent; color: var(--nw-accent); font: inherit; cursor: pointer; text-align: left; text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--nw-accent) 45%, transparent); text-underline-offset: 2px; }
      .nw-root .nw-link-btn:hover { text-decoration-color: currentColor; }
      .nw-root .nw-link-btn:focus-visible { outline: 2px solid var(--nw-accent); outline-offset: 2px; border-radius: 4px; }
      .nw-root .nw-tag-verified { color: var(--nw-success); border-color: var(--nw-success); }
      .nw-root .nw-tag-warn { color: var(--nw-warn); border-color: var(--nw-warn); }
      .nw-root .nw-foreshadow-kind.is-planted, .nw-root .nw-foreshadow-kind.is-advanced { color: var(--nw-accent); border-color: color-mix(in srgb, var(--nw-accent) 55%, var(--nw-line)); }
      .nw-root .nw-foreshadow-kind.is-resolved { color: var(--nw-success); border-color: var(--nw-success); }
      .nw-root .nw-foreshadow-kind.is-deferred { color: var(--nw-warn); border-color: var(--nw-warn); }
      .nw-root .nw-dock-search { margin: 0 0 6px; }
      .nw-root .nw-dock-form { display: flex; flex-direction: column; gap: 8px; }
      .nw-root .nw-dock-form-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .nw-root .nw-dock-note { display: flex; flex-direction: column; gap: 6px; padding: 10px 0 12px; border: 0; border-bottom: 1px solid var(--nw-line); border-radius: 0; background: transparent; }
      .nw-root .nw-dock-note.is-active { padding-left: 10px; border-left: 3px solid var(--nw-accent); }
      .nw-root .nw-dock-note-title { font-weight: 600; overflow-wrap: anywhere; }
      .nw-root .nw-dock-note-text { white-space: pre-wrap; line-height: 1.78; overflow-wrap: anywhere; }
      .nw-root .nw-dock-note-meta { color: var(--nw-muted); font-size: var(--nw-aux); overflow-wrap: anywhere; }
      .nw-root .nw-dock-mention { display: flex; flex-direction: column; gap: 3px; padding: 7px 8px; border-left: 2px solid var(--nw-border); }
      .nw-root .nw-dock-unsaved { color: #b45309; font-size: var(--nw-aux); }

      /* Studio pages share the writer's controls and theme, independently of the editor. */
      .nw-studio-home .nw-studio-nav { flex-basis: 174px; padding: 12px 9px; gap: 4px; }
      .nw-studio-nav-title, .nw-studio-nav-item { display: flex; align-items: center; gap: 9px; }
      .nw-studio-home .nw-studio-nav-title { padding: 6px 10px 14px; margin-bottom: 6px; border-bottom: 1px solid var(--nw-line); color: var(--nw-fg); font-size: var(--nw-ui); letter-spacing: normal; }
      .nw-studio-nav-title svg { color: var(--nw-accent); }
      .nw-studio-home .nw-studio-nav-item { font-size: var(--nw-action); border-radius: var(--nw-radius-sm); min-height: 36px; }
      .nw-studio-nav-item:not([aria-current="page"]) svg { color: var(--nw-muted); }
      .nw-studio-home .nw-studio-back { margin-top: auto; }
      .nw-studio-main { container-type: inline-size; }
      .nw-studio-main .nw-home-inner { gap: 14px; }
      .nw-studio-main .nw-home-heading { align-items: center; gap: 10px 16px; padding-bottom: 14px; border-bottom: 1px solid var(--nw-line); }
      .nw-studio-main .nw-home-heading > :first-child { flex: 1 1 290px; min-width: 0; overflow-wrap: anywhere; }
      .nw-studio-main .nw-home-sub { font-size: var(--nw-action); line-height: 1.6; max-width: 52em; }
      .nw-studio-main .nw-home-actions { gap: 6px; }
      .nw-studio-main .nw-home-actions .nw-btn:not(.nw-btn-primary, .nw-btn-danger, .nw-btn-ghost):not(:hover) { border-color: var(--nw-line); background: var(--nw-surface); }
      .nw-studio-main .nw-studio-toolbar { padding: 0; border: 0; background: transparent; }
      .nw-studio-main .nw-studio-toolbar :is(.nw-input, .nw-select) { min-height: 34px; padding-block: 5px; font-size: var(--nw-action); min-width: 0; }
      .nw-studio-main :is(.nw-chip, .nw-btn) { border-radius: var(--nw-radius-sm); }
      .nw-studio-main .nw-chip[aria-pressed="true"] { border-color: transparent; }
      .nw-root .nw-studio-tabs { flex-wrap: wrap; background: transparent; padding: 0; }
      .nw-studio-home :is(.nw-studio-nav-item, .nw-dock-tab, .nw-chip, .nw-task-card):focus-visible { outline: 2px solid var(--nw-accent); outline-offset: -2px; }
      .nw-studio-main :is(.nw-shelf-book, .nw-shelf-card, .nw-continue, .nw-empty-home, .nw-card, .nw-note-card, .nw-task-card) { border-radius: var(--nw-radius-md); min-width: 0; }
      .nw-studio-main .nw-continue { padding: 14px 16px; gap: 12px; border-color: var(--nw-line); border-left-color: var(--nw-accent); }
      .nw-studio-main .nw-shelf-book:not(.is-list) .nw-book-cover { align-self: center; }
      .nw-studio-main .nw-shelf-book:is(:hover, :focus-within) { border-color: var(--nw-accent); }
      .nw-studio-main .nw-shelf-actions { border-top: 1px solid var(--nw-line); padding-top: 8px; }
      .nw-studio-main .nw-shelf-book.is-list .nw-shelf-actions { border: 0; padding-top: 0; }
      .nw-studio-main .nw-task-card[aria-pressed="true"] { background: var(--nw-selected); box-shadow: inset 2px 0 var(--nw-accent); border-color: var(--nw-line); }
      @container (max-width: 540px) {
        .nw-studio-main .nw-home-inner { gap: 12px; padding-inline: 12px; }
        .nw-studio-main .nw-studio-toolbar .nw-input { flex-basis: 100%; }
        .nw-studio-main .nw-studio-toolbar .nw-select { flex: 1 1 120px; max-width: 100%; }
        .nw-studio-main .nw-shelf-book.is-list { flex-direction: column; }
        .nw-studio-main .nw-shelf-book.is-list .nw-shelf-actions { flex: 0 0 auto; }
        .nw-studio-main .nw-settings-grid { grid-template-columns: minmax(0, 1fr); }
      }

      /* ---- UI-05 writing tools, replace/format previews and split reference ---- */
      .nw-root .nw-writer-top .nw-writer-grow { flex: 1 1 auto; }
      .nw-root .nw-writer-progress.is-attention { color: var(--nw-accent); background: var(--nw-selected); font-weight: 600; }
      .nw-root .nw-writer-progress.is-error { color: var(--nw-error); }
      .nw-root .nw-bottom-more { margin-left: 2px; }
      .nw-root .nw-focus-dock-trigger { position: absolute; top: 76px; right: 12px; z-index: 6; box-shadow: 0 4px 14px rgba(0, 0, 0, .12); background: var(--nw-surface); border-color: var(--nw-line); }
      .nw-root .nw-writer-task { border-radius: 999px; padding: 2px 10px; }
      .nw-root .nw-writer-task.is-attention { color: var(--nw-accent); background: var(--nw-selected); font-weight: 600; }
      .nw-root .nw-writer-task.is-error { color: var(--nw-error); }
      .nw-root .nw-find-bar { position: absolute; top: 8px; right: 12px; z-index: 20; width: min(430px, calc(100% - 24px)); max-width: calc(100% - 16px); display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-lg); background: var(--nw-surface); color: var(--nw-fg); box-shadow: 0 12px 32px rgba(0, 0, 0, .18); }
      .nw-root .nw-find-row, .nw-root .nw-find-replace-row { display: flex; align-items: center; gap: 5px; }
      .nw-root .nw-find-replace-row { border-top: 1px solid var(--nw-line); padding-top: 6px; }
      .nw-root .nw-find-input { flex: 1 1 auto; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--nw-fg); font: inherit; font-size: var(--nw-action); line-height: 1.6; }
      .nw-root .nw-find-count { flex: 0 0 auto; font-size: var(--nw-aux); color: var(--nw-muted); font-variant-numeric: tabular-nums; min-width: 36px; text-align: center; white-space: nowrap; }
      .nw-root .nw-writer-stage { flex: 1 1 auto; min-height: 0; min-width: 0; display: flex; align-items: stretch; }
      .nw-root .nw-writer-stage > .nw-editor-scroll { flex: 1 1 0; min-width: 0; }
      .nw-root .nw-split-pane { flex: 0 0 clamp(220px, 43%, 430px); min-width: 200px; min-height: 0; display: flex; flex-direction: column; background: var(--nw-surface); color: var(--nw-fg); border-left: 1px solid var(--nw-line); }
      .nw-root .nw-split-head { flex: 0 0 auto; display: flex; flex-direction: column; gap: 5px; padding: 8px 10px; background: var(--nw-surface); border-bottom: 1px solid var(--nw-line); }
      .nw-root .nw-split-title-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
      .nw-root .nw-split-title { min-width: 0; font-size: var(--nw-action); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nw-root .nw-split-pickers { display: flex; flex-wrap: wrap; gap: 5px; }
      .nw-root .nw-split-pickers .nw-select { flex: 1 1 110px; min-width: 0; max-width: 100%; height: auto; min-height: 30px; padding: 2px 5px; font-size: var(--nw-aux); }
      .nw-root .nw-split-search { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
      .nw-root .nw-split-search .nw-input { flex: 1 1 100px; min-width: 0; height: auto; min-height: 30px; padding: 3px 7px; font-size: var(--nw-aux); }
      .nw-root .nw-split-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px 13px 36px; }
      .nw-root .nw-split-text { white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--nw-reader-font, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif); font-size: calc(var(--nw-reader-size, 18px) * .92); line-height: var(--nw-reader-line, 1.9); color: var(--nw-fg); }
      .nw-root .nw-split-text .nw-split-mark { border-radius: 2px; padding: 0 1px; background: color-mix(in srgb, var(--nw-accent) 24%, transparent); color: inherit; }
      .nw-root .nw-split-text .nw-split-mark.is-current { outline: 2px solid var(--nw-accent); background: color-mix(in srgb, var(--nw-accent) 38%, transparent); }
      .nw-root .nw-split-note { padding: 6px 10px 0; }
      .nw-root .nw-writer-sheet.nw-tool-sheet { left: 50%; top: 68px; bottom: auto; transform: translateX(-50%); width: min(620px, calc(100% - 24px)); max-height: calc(100% - 132px); overflow-y: auto; }
      .nw-root .nw-tool-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .nw-root .nw-tool-grid .nw-tool-span { grid-column: 1 / -1; }
      .nw-root .nw-tool-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
      .nw-root .nw-tool-preview { margin: 0; padding: 9px 10px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-bg); color: var(--nw-fg); font: var(--nw-aux)/1.7 var(--nw-reader-font, "Microsoft YaHei", sans-serif); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 190px; overflow-y: auto; }
      .nw-root .nw-tool-example { padding: 6px 8px; border-left: 2px solid var(--nw-border); font-size: var(--nw-aux); line-height: 1.65; overflow-wrap: anywhere; }
      .nw-root .nw-tool-example del, .nw-root .nw-tool-example ins { display: block; text-decoration: none; white-space: pre-wrap; }
      .nw-root .nw-tool-example del { color: var(--nw-error); }
      .nw-root .nw-tool-example ins { color: var(--nw-success); }
      .nw-root .nw-replace-chapter { display: flex; flex-direction: column; gap: 5px; padding: 7px 8px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-bg); }
      .nw-root .nw-name-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 6px; }
      .nw-root .nw-name-grid .nw-chip { justify-content: center; }
      /* C3: dedicated format preview dialog (does not change shared tool sheets) */
      .nw-root .nw-writer-sheet.nw-format-sheet { left: 50%; top: clamp(8px, 2.5%, 24px); bottom: clamp(8px, 2.5%, 24px); transform: translateX(-50%); width: min(820px, calc(100% - 24px)); max-height: none; padding: 0; gap: 0; overflow: hidden; }
      .nw-root .nw-format-head { flex: 0 0 auto; display: flex; flex-direction: column; gap: 4px; padding: 12px 18px 10px; border-bottom: 1px solid var(--nw-line); background: var(--nw-surface); }
      .nw-root .nw-format-summary { min-width: 0; overflow-wrap: anywhere; }
      .nw-root .nw-format-stale { flex: 0 0 auto; margin: 8px 18px 0; }
      .nw-root .nw-format-tabs { flex: 0 0 auto; display: flex; align-items: center; flex-wrap: wrap; gap: 4px; padding: 8px 18px; border-bottom: 1px solid var(--nw-line); background: var(--nw-surface); }
      .nw-root .nw-format-tab { appearance: none; border: 1px solid transparent; border-radius: var(--nw-radius-sm); background: transparent; color: var(--nw-muted); padding: 6px 12px; font: inherit; font-size: var(--nw-action); cursor: pointer; }
      .nw-root .nw-format-tab:hover { background: color-mix(in srgb, var(--nw-accent) 8%, transparent); color: var(--nw-fg); }
      .nw-root .nw-format-tab.is-active, .nw-root .nw-format-tab[aria-selected="true"] { background: color-mix(in srgb, var(--nw-accent) 13%, transparent); border-color: color-mix(in srgb, var(--nw-accent) 35%, transparent); color: var(--nw-accent); font-weight: 600; }
      .nw-root .nw-format-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: var(--nw-bg); }
      .nw-root .nw-format-pane { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 16px 22px 24px; }
      .nw-root .nw-format-pane.is-after { background: var(--nw-paper-bg); color: var(--nw-paper-fg); }
      .nw-root .nw-format-pane.is-after .nw-muted { color: var(--nw-paper-fg); opacity: .78; }
      .nw-root .nw-format-pane-note { margin: 0 auto 12px; width: min(100%, var(--nw-reader-width, 760px)); }
      .nw-root .nw-format-prose { width: min(100%, var(--nw-reader-width, 760px)); margin: 0 auto; font-family: var(--nw-reader-font); font-size: var(--nw-reader-size); line-height: var(--nw-reader-line); color: var(--nw-paper-fg); }
      .nw-root .nw-format-prose p { margin: 0 0 var(--nw-reader-gap); text-indent: var(--nw-reader-indent); white-space: pre-wrap; overflow-wrap: anywhere; }
      .nw-root .nw-format-prose p:last-child { margin-bottom: 0; }
      .nw-root .nw-format-raw { margin: 0 auto; width: min(100%, var(--nw-reader-width, 760px)); white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--nw-reader-font); font-size: var(--nw-reader-size); line-height: var(--nw-reader-line); color: var(--nw-fg); }
      .nw-root .nw-format-help { margin-bottom: 10px; }
      .nw-root .nw-format-group { margin-bottom: 14px; }
      .nw-root .nw-format-group:last-child { margin-bottom: 0; }
      .nw-root .nw-format-group-head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
      .nw-root .nw-format-more { margin-top: 4px; }
      .nw-root .nw-format-actions { flex: 0 0 auto; display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 10px 18px; border-top: 1px solid var(--nw-line); background: var(--nw-surface); }
      .nw-root .nw-format-hint { flex: 1 1 auto; min-width: 0; text-align: right; }
      @container nw-surface (max-width: 560px) {
        .nw-root .nw-writer-sheet.nw-format-sheet { width: calc(100% - 12px); }
        .nw-root .nw-format-head, .nw-root .nw-format-tabs { padding-left: 10px; padding-right: 10px; }
        .nw-root .nw-format-pane { padding: 12px 12px 16px; }
        .nw-root .nw-format-actions { padding: 8px 10px; }
        .nw-root .nw-format-hint { flex-basis: 100%; text-align: left; }
      }
      @media (max-height: 560px) {
        .nw-root .nw-writer-sheet.nw-format-sheet { top: 6px; bottom: 6px; }
        .nw-root .nw-format-head { padding-top: 8px; padding-bottom: 6px; }
        .nw-root .nw-format-tabs { padding-top: 4px; padding-bottom: 4px; }
        .nw-root .nw-format-pane { padding-top: 8px; padding-bottom: 10px; }
        .nw-root .nw-format-actions { padding-top: 6px; padding-bottom: 6px; }
        .nw-root .nw-format-help { display: none; }
      }
      @container nw-pane (max-width: 720px) {
        .nw-root .nw-split-pane { flex-basis: 44%; min-width: 190px; }
      }
      @container nw-pane (max-width: 500px) {
        .nw-root .nw-split-pane { flex-basis: 48%; min-width: 0; }
        .nw-root .nw-split-scroll { padding: 10px 8px 30px; }
        .nw-root .nw-tool-grid { grid-template-columns: minmax(0, 1fr); }
      }

      /* C6-5A: shared motion tokens, lightweight transitions and static reduced-motion states. */
      .nw-root .nw-icon-btn, .nw-root .nw-more-item, .nw-root .nw-selection-menu-item,
      .nw-root .nw-dock-dir-item, .nw-root .nw-dock-tool, .nw-root .nw-shelf-card,
      .nw-root .nw-task-card, .nw-root .nw-search-item,
      .nw-root .nw-lookup-source {
        transition: background-color var(--nw-motion-hover) var(--nw-motion-ease), border-color var(--nw-motion-hover) var(--nw-motion-ease), color var(--nw-motion-hover) var(--nw-motion-ease);
      }
      .nw-root .nw-link-btn { transition: color var(--nw-motion-hover) var(--nw-motion-ease), text-decoration-color var(--nw-motion-hover) var(--nw-motion-ease); }
      .nw-root .nw-studio-nav-item, .nw-root .nw-category, .nw-root .nw-chapter-item,
      .nw-root .nw-dock-tab, .nw-root .nw-format-tab {
        transition: background-color var(--nw-motion-tab) var(--nw-motion-ease), border-color var(--nw-motion-tab) var(--nw-motion-ease), color var(--nw-motion-tab) var(--nw-motion-ease);
      }
      .nw-root .nw-studio-nav-item[aria-current="page"], .nw-root .nw-category[aria-selected="true"],
      .nw-root .nw-dock-tab[aria-selected="true"], .nw-root .nw-dock-tab[aria-pressed="true"], .nw-root .nw-format-tab.is-active,
      .nw-root .nw-format-tab[aria-selected="true"] {
        animation: nw-fade-in var(--nw-motion-tab) var(--nw-motion-ease);
      }
      .nw-root .nw-more-menu, .nw-root .nw-selection-menu, .nw-root .nw-lookup-panel,
      .nw-root .nw-writer-sheet, .nw-root .nw-search-dialog, .nw-root .nw-drop-overlay-card,
      .nw-root .nw-main-modal-inner {
        animation: nw-pop-in var(--nw-motion-popover) var(--nw-motion-ease);
      }
      .nw-root .nw-search-backdrop, .nw-root .nw-appearance-backdrop, .nw-root .nw-drop-overlay {
        animation: nw-fade-in var(--nw-motion-popover) var(--nw-motion-ease);
      }
      .nw-root .nw-chapter-rail.nw-rail-drawer { animation: nw-drawer-left-in var(--nw-motion-sidebar) var(--nw-motion-ease); }
      .nw-root .nw-info-rail.nw-rail-drawer, .nw-root .nw-dock.is-overlay { animation: nw-drawer-right-in var(--nw-motion-sidebar) var(--nw-motion-ease); }
      .nw-root .nw-drawer-backdrop { animation: nw-fade-in var(--nw-motion-sidebar) var(--nw-motion-ease); }
      @keyframes nw-fade-in { from { opacity: 0; } to { opacity: 1; } }
      @keyframes nw-pop-in { from { opacity: 0; translate: 0 4px; } to { opacity: 1; translate: 0 0; } }
      @keyframes nw-drawer-left-in { from { opacity: 0; translate: -8px 0; } to { opacity: 1; translate: 0 0; } }
      @keyframes nw-drawer-right-in { from { opacity: 0; translate: 8px 0; } to { opacity: 1; translate: 0 0; } }
      @media (prefers-reduced-motion: reduce) {
        .nw-root { --nw-motion-hover: 0ms; --nw-motion-tab: 0ms; --nw-motion-popover: 0ms; --nw-motion-sidebar: 0ms; }
        .nw-root .nw-studio-nav-item[aria-current="page"], .nw-root .nw-category[aria-selected="true"],
        .nw-root .nw-dock-tab[aria-selected="true"], .nw-root .nw-dock-tab[aria-pressed="true"], .nw-root .nw-format-tab.is-active,
        .nw-root .nw-format-tab[aria-selected="true"], .nw-root .nw-more-menu,
        .nw-root .nw-selection-menu, .nw-root .nw-lookup-panel, .nw-root .nw-writer-sheet,
        .nw-root .nw-search-dialog, .nw-root .nw-drop-overlay-card, .nw-root .nw-main-modal-inner,
        .nw-root .nw-search-backdrop, .nw-root .nw-appearance-backdrop, .nw-root .nw-drop-overlay,
        .nw-root .nw-chapter-rail.nw-rail-drawer, .nw-root .nw-info-rail.nw-rail-drawer,
        .nw-root .nw-dock.is-overlay, .nw-root .nw-drawer-backdrop,
        .nw-root .nw-progress-fill.indeterminate, .nw-root .nw-writer-dot { animation: none; }
        .nw-root .nw-progress-fill.indeterminate { margin-left: 0; opacity: .65; }
        .nw-root .nw-writer-dot { opacity: 1; }
      }
      /* ---- D2 slim directory: inline rename, floating context menu, in-plugin confirm ---- */
      .nw-inline-rename-input { appearance: none; border: 1px solid var(--nw-accent); border-radius: var(--nw-radius-sm); background: var(--nw-input); color: var(--nw-fg); font: inherit; font-size: var(--nw-action); padding: 2px 6px; width: 100%; min-width: 0; box-shadow: none; }
      .nw-inline-rename-chapter { font-size: var(--nw-ui); }
      .nw-inline-rename-volume { font-size: var(--nw-aux); font-weight: 600; }
      .nw-inline-rename-paper { font-family: var(--nw-reader-font); font-size: clamp(24px, calc(var(--nw-reader-size, 19px) * 1.38), 30px); font-weight: 600; letter-spacing: .01em; line-height: 1.38; padding: 0 4px; }
      .nw-context-backdrop { position: absolute; inset: 0; z-index: 70; background: transparent; }
      .nw-context-menu { position: absolute; z-index: 71; width: 220px; display: flex; flex-direction: column; gap: 2px; padding: 5px; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-lg); background: var(--nw-surface); box-shadow: 0 14px 36px rgba(0, 0, 0, .18); }
      .nw-menu-item { appearance: none; width: 100%; border: 0; border-radius: var(--nw-radius-sm); background: transparent; color: var(--nw-fg); font: inherit; font-size: var(--nw-action); text-align: left; padding: 7px 8px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .nw-menu-item:hover:not(:disabled), .nw-menu-item:focus-visible { background: var(--nw-selected); outline: none; }
      .nw-menu-item:disabled { opacity: .45; cursor: not-allowed; }
      .nw-menu-item.nw-menu-danger { color: var(--nw-error); }
      .nw-menu-item.nw-menu-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--nw-error) 10%, transparent); }
      .nw-context-field { display: flex; flex-direction: column; gap: 3px; padding: 4px 6px 6px; }
      .nw-context-field .nw-label { font-size: var(--nw-aux); color: var(--nw-muted); }
      .nw-context-field .nw-select { width: 100%; font-size: var(--nw-action); padding: 4px 6px; }
      .nw-context-sep { height: 1px; margin: 4px 2px; background: var(--nw-line); }
      .nw-confirm-overlay { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; padding: 24px; background: rgba(0, 0, 0, .28); }
      .nw-confirm-dialog { width: min(460px, 100%); display: flex; flex-direction: column; gap: 10px; padding: 16px; border: 1px solid var(--nw-border); border-radius: var(--nw-radius-lg); background: var(--nw-surface); box-shadow: 0 18px 48px rgba(0, 0, 0, .22); }
      .nw-confirm-title { font-size: var(--nw-ui); font-weight: 600; }
      .nw-confirm-message { font-size: var(--nw-reading); line-height: 1.6; color: var(--nw-fg); overflow-wrap: anywhere; }
      .nw-confirm-dialog .nw-row { justify-content: flex-end; flex-wrap: wrap; }

      /* ---- D4 unified studio shelves and functional pages (Style A warm paper minimal) ---- */
      .nw-root .nw-stack { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
      .nw-root .nw-stack-sm { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .nw-root .nw-section-block { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 14px 0 0; border: 0; border-top: 1px solid var(--nw-line); border-radius: 0; background: transparent; }
      .nw-root .nw-section-block:first-child { padding-top: 0; border-top: 0; }
      .nw-root .nw-section-block > .nw-section-title { font-size: var(--nw-reading); font-weight: 600; letter-spacing: .01em; }
      .nw-root .nw-card .nw-card:not(.nw-alert):not(.nw-confirm-dialog):not(.nw-context-menu) { padding: 10px 0 0; border: 0; border-top: 1px solid var(--nw-line); border-radius: 0; background: transparent; }
      .nw-root .nw-card .nw-dialog { padding: 10px 0 0; border: 0; border-top: 1px solid var(--nw-line); border-radius: 0; background: transparent; }
      .nw-root .nw-body { padding: 14px 16px; gap: 12px; }
      .nw-root .nw-tag { letter-spacing: .01em; }
      .nw-root .nw-empty-home, .nw-root .nw-empty { border-style: dashed; border-color: var(--nw-border); background: color-mix(in srgb, var(--nw-surface) 82%, var(--nw-bg)); }
      /* shelf Continue card: warm paper, restrained accent */
      .nw-root .nw-studio-main .nw-continue { padding: 18px 20px; gap: 16px; border: 1px solid var(--nw-border); border-left: 3px solid var(--nw-accent); border-radius: var(--nw-radius-md); background: linear-gradient(135deg, var(--nw-surface), color-mix(in srgb, var(--nw-quote-bg, var(--nw-selected)) 46%, var(--nw-surface))); box-shadow: 0 1px 0 color-mix(in srgb, var(--nw-fg) 4%, transparent); }
      .nw-root .nw-continue-kicker { font-size: var(--nw-aux); font-weight: 600; letter-spacing: .1em; color: var(--nw-accent); }
      .nw-root .nw-continue-title { font-family: var(--nw-reader-font, inherit); font-size: calc(var(--nw-heading) * 1.12); font-weight: 600; line-height: 1.4; }
      .nw-root .nw-continue-meta { color: var(--nw-muted); font-size: var(--nw-aux); line-height: 1.65; }
      /* shelf cards: cover, title, meta and quiet tags only */
      .nw-root .nw-shelf-book { position: relative; padding: 14px; gap: 10px; border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-surface); transition: border-color var(--nw-motion-hover) var(--nw-motion-ease), background var(--nw-motion-hover) var(--nw-motion-ease); }
      .nw-root .nw-shelf-book:is(:hover, :focus-within) { border-color: var(--nw-border); background: color-mix(in srgb, var(--nw-surface) 94%, var(--nw-selected)); }
      .nw-root .nw-shelf-book-info { gap: 5px; padding-right: 22px; }
      .nw-root .nw-shelf-book .nw-shelf-title { font-size: var(--nw-reading); font-weight: 600; line-height: 1.42; color: var(--nw-fg); }
      .nw-root .nw-shelf-book .nw-shelf-meta { color: var(--nw-muted); font-size: var(--nw-aux); line-height: 1.55; }
      .nw-root .nw-shelf-foot { margin-top: 4px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .nw-root .nw-shelf-foot:empty { display: none; }
      .nw-root .nw-shelf-book .nw-shelf-foot .nw-tag { border-color: var(--nw-line); color: var(--nw-muted); background: transparent; }
      .nw-root .nw-shelf-book .nw-shelf-foot .nw-tag-accent { color: var(--nw-accent); border-color: color-mix(in srgb, var(--nw-accent) 38%, var(--nw-line)); }
      .nw-root .nw-shelf-more { position: absolute; top: 8px; right: 8px; appearance: none; width: 26px; height: 26px; display: grid; place-items: center; padding: 0; border: 1px solid transparent; border-radius: var(--nw-radius-sm); background: color-mix(in srgb, var(--nw-surface) 86%, transparent); color: var(--nw-muted); font: inherit; font-size: 16px; line-height: 1; cursor: pointer; opacity: 0; transition: opacity var(--nw-motion-hover) var(--nw-motion-ease), background var(--nw-motion-hover) var(--nw-motion-ease), color var(--nw-motion-hover) var(--nw-motion-ease); }
      .nw-root .nw-shelf-book:is(:hover, :focus-within) .nw-shelf-more, .nw-root .nw-shelf-more:focus-visible { opacity: 1; }
      .nw-root .nw-shelf-more:hover { color: var(--nw-fg); border-color: var(--nw-line); background: var(--nw-selected); }
      .nw-root .nw-shelf-book.is-list .nw-shelf-more { top: 10px; right: 10px; }
      .nw-root .nw-shelf-menu { min-width: 184px; }
      .nw-root .nw-shelf-group-input { font-size: var(--nw-action); }
      @media (hover: none) { .nw-root .nw-shelf-more { opacity: 1; } }
      /* studio left navigation */
      .nw-root .nw-studio-home .nw-studio-nav { flex-basis: 178px; padding: 14px 10px; gap: 3px; border-right: 1px solid var(--nw-line); background: color-mix(in srgb, var(--nw-surface) 82%, var(--nw-bg)); }
      .nw-root .nw-studio-home .nw-studio-nav-title { padding: 4px 10px 12px; margin-bottom: 8px; color: var(--nw-fg); font-size: var(--nw-ui); font-weight: 600; letter-spacing: normal; }
      .nw-root .nw-studio-home .nw-studio-nav-item { position: relative; min-height: 34px; padding: 7px 10px; color: var(--nw-muted); font-size: var(--nw-action); font-weight: 400; border-radius: var(--nw-radius-sm); }
      .nw-root .nw-studio-home .nw-studio-nav-item:hover { color: var(--nw-fg); background: color-mix(in srgb, var(--nw-selected) 68%, transparent); }
      .nw-root .nw-studio-home .nw-studio-nav-item[aria-current="page"] { color: var(--nw-accent); background: color-mix(in srgb, var(--nw-accent) 10%, transparent); font-weight: 600; }
      .nw-root .nw-studio-home .nw-studio-nav-item[aria-current="page"]::before { content: ''; position: absolute; left: 0; top: 8px; bottom: 8px; width: 2px; border-radius: 2px; background: var(--nw-accent); }
      .nw-root .nw-studio-home .nw-studio-back { margin-top: auto; }
      /* functional pages read as one quiet column with hairline section breaks */
      .nw-root .nw-studio-main .nw-home-inner, .nw-root .nw-body { gap: 12px; }
      .nw-root .nw-body > .nw-card, .nw-root .nw-home-inner > .nw-card { padding: 14px 0 0; border: 0; border-top: 1px solid var(--nw-line); border-radius: 0; background: transparent; }
      .nw-root .nw-body > .nw-card:first-child, .nw-root .nw-home-inner > .nw-card:first-child { padding-top: 0; border-top: 0; }
      .nw-root .nw-studio-main .nw-task-detail { border: 1px solid var(--nw-line); border-radius: var(--nw-radius-md); background: var(--nw-surface); }
      .nw-root .nw-task-card { border-radius: var(--nw-radius-md); }
      .nw-root .nw-menu-item, .nw-root .nw-task-card, .nw-root .nw-shelf-more, .nw-root .nw-studio-nav-item { -webkit-tap-highlight-color: transparent; }

    `
