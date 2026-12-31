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
      'guide.description': '创建、导入、阅读、编辑与生成中文小说草稿；原文、旧稿与每次调用的模型和用量都保留。',
      'search.button': '查找',
      'search.title': '查找功能、作品和章节',
      'search.placeholder': '输入要找的功能或内容，如：伏笔、导入、改对白、旧稿…',
    }
    const EN = {
      'tab.title': 'Novel Workshop',
      'guide.description': 'Create, import, read, edit and generate Chinese novel drafts while keeping sources, old drafts and per-call model usage.',
      'search.button': 'Search',
      'search.title': 'Find features, works and chapters',
      'search.placeholder': 'Find features, works or chapters — e.g. foreshadowing, import, dialogue…',
    }
