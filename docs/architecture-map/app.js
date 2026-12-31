// Alma 架构与运行流程地图 — 交互与渲染逻辑（纯原生 JS，无外部依赖）
(function () {
  'use strict';

  const ARCH = window.ARCH_DATA;
  const SCENARIOS = window.SCENARIOS_DATA;

  // ---------- 常量与索引 ----------
  const WORLD_W = 2500;
  const WORLD_H = 1320;
  const LAYER_COLORS = {
    client: 'var(--c-client)',
    edge: 'var(--c-edge)',
    domain: 'var(--c-domain)',
    support: 'var(--c-support)',
    data: 'var(--c-data)',
    external: 'var(--c-external)'
  };
  const KIND_LABEL = {
    sync: '同步调用',
    async: '异步 / 事件',
    data: '数据流 / 持久化',
    ws: 'WebSocket 双向流'
  };

  const nodeById = new Map(ARCH.nodes.map(n => [n.id, n]));
  const edgeById = new Map(ARCH.edges.map(e => [e.id, e]));
  const childrenOf = new Map();
  for (const n of ARCH.nodes) {
    if (n.parentId) {
      if (!childrenOf.has(n.parentId)) childrenOf.set(n.parentId, []);
      childrenOf.get(n.parentId).push(n);
    }
  }

  // ---------- 应用状态 ----------
  const state = {
    view: 'map', // map | objects | drift | unknowns
    theme: localStorage.getItem('alma-arch-map-theme') || 'dark',
    selectedNodeId: null,
    expanded: new Set(), // 默认收起子模块
    layerVisible: new Set(ARCH.layers.map(l => l.id)),
    search: '',
    labelMode: 'smart',
    kindFilter: null,
    scenarioId: null,
    stepIndex: 0,
    playing: false,
    playTimer: null,
    rpTab: 'detail', // detail | step
    rpCollapsed: false,
    showAllText: false,
    fullTextIds: new Set(),
    selectedObjectId: ARCH.objects[0] ? ARCH.objects[0].id : null
  };

  // 视图变换
  const cam = { x: 40, y: 20, k: 0.55 };

  // ---------- DOM 快捷访问 ----------
  const $ = id => document.getElementById(id);
  const els = {
    viewport: $('viewport'),
    world: $('world'),
    nodesLayer: $('nodes-layer'),
    edgesLayer: $('edges-layer'),
    edgeLabelsLayer: $('edge-labels-layer'),
    svgDefs: $('svg-defs'),
    edgeTooltip: $('edge-tooltip'),
    rightPanel: $('right-panel'),
    rpBody: $('rp-body'),
    rpTabDetail: $('rp-tab-detail'),
    rpTabStep: $('rp-tab-step'),
    scenarioSelect: $('scenario-select'),
    stepControls: $('step-controls'),
    stepIndicator: $('step-indicator'),
    btnPrev: $('btn-prev'),
    btnNext: $('btn-next'),
    btnPlay: $('btn-play'),
    scenarioBanner: $('scenario-banner'),
    sbTitle: $('sb-title'),
    moduleTree: $('module-tree'),
    layerFilters: $('layer-filters'),
    layerHudPills: $('layer-hud-pills'),
    searchInput: $('search-input'),
    edgeLabelMode: $('edge-label-mode')
  };

  // ---------- 工具函数 ----------
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shortText(s, max) {
    if (!s) return '';
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function currentScenario() {
    return state.scenarioId ? SCENARIOS.find(s => s.id === state.scenarioId) : null;
  }

  function currentStep() {
    const sc = currentScenario();
    return sc ? sc.steps[state.stepIndex] : null;
  }

  // 从 location.href 推导仓库根绝对路径（用于 vscode://file 链接）
  function repoRootAbs() {
    try {
      if (location.protocol !== 'file:') return '';
      const p = decodeURIComponent(location.pathname);
      // .../<repo>/docs/architecture-map/index.html
      const marker = '/docs/architecture-map/';
      const idx = p.lastIndexOf(marker);
      if (idx > 0) return p.slice(0, idx);
    } catch (_) {}
    return '';
  }

  function copyText(text, btn) {
    const done = () => {
      if (!btn) return;
      const old = btn.textContent;
      btn.textContent = '已复制 ✓';
      setTimeout(() => { btn.textContent = old; }, 1200);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, cb) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(ta);
    if (cb) cb();
  }

  // ---------- 布局计算（按真实 DOM 测量高度布局，父展开时向下推开同列节点，绝不遮挡或裁切） ----------
  const CHILD_GAP = 10;
  const PARENT_BOTTOM_PAD = 12;
  const measureCache = new Map();
  let measureHost = null;

  function getMeasureHost() {
    if (!measureHost) {
      measureHost = document.createElement('div');
      measureHost.className = 'world';
      measureHost.style.cssText = 'position:fixed;left:-100000px;top:0;transform:none;visibility:hidden;pointer-events:none;z-index:-1;width:3000px;height:auto;';
      document.body.appendChild(measureHost);
    }
    return measureHost;
  }

  function isFullText(id) {
    return state.showAllText || state.fullTextIds.has(id);
  }

  // 生成卡片内部 HTML；measureOnly=true 时 height 交给浏览器自然撑开，用于精确测量
  function cardInnerHtml(n, isExpanded, full, isChild, showReadMoreBtn) {
    const kids = childrenOf.get(n.id) || [];
    const hasKids = !isChild && kids.length > 0;
    const confBadge = n.confidence === 'inferred'
      ? '<span class="nc-conf inferred" title="有依据的推断"></span>'
      : '<span class="nc-conf" title="已确认事实"></span>';
    const expBtn = hasKids
      ? `<button class="nc-expand" data-exp="${escapeHtml(n.id)}" title="${state.expanded.has(n.id) ? '收起内部子模块' : '展开内部子模块'}">${state.expanded.has(n.id) ? '− 收起' : '+ 子模块 (' + kids.length + ')'}</button>`
      : '';
    const readMore = (!isExpanded && showReadMoreBtn)
      ? `<button class="nc-readmore" data-fulltext="${escapeHtml(n.id)}">${full ? '收起全文' : '展开全文'}</button>`
      : '';

    const head = `
      <div class="nc-top">
        <span class="nc-kind">${escapeHtml(isChild ? n.kind.replace('子模块 · ', '') : n.kind)}</span>
        <div class="nc-right">${confBadge}${expBtn}</div>
      </div>
      <div class="nc-title">${escapeHtml(n.title)}</div>
      <div class="nc-sub" title="${escapeHtml(n.subtitle)}">${escapeHtml(n.subtitle)}</div>`;

    if (isExpanded) {
      return head + `<div class="nc-parent-hint">内部子模块（共 ${kids.length} 个，点击卡片查看详情）：</div>`;
    }
    return head + `
      <p class="nc-desc" title="${escapeHtml(n.summary)}">${escapeHtml(n.summary)}</p>
      <div class="nc-foot">
        <span class="nc-foot-left"><span>${(n.refs || []).length} 处代码定位</span><span>${(n.objects || []).length} 类对象</span></span>
        ${readMore}
      </div>`;
  }

  function measureOnce(n, width, isExpanded, full, isChild, withBtn, forceHeight) {
    const host = getMeasureHost();
    const el = document.createElement('div');
    const cls = [
      'node-card',
      isChild ? 'is-child' : '',
      full ? 'measure-full' : '',
      'measure-card'
    ].filter(Boolean).join(' ');
    el.className = cls;
    el.style.cssText = `left:0;top:0;width:${width}px;height:${forceHeight != null ? forceHeight + 'px' : 'auto'};min-height:0;--layer-color:${LAYER_COLORS[n.layer] || 'var(--accent)'}`;
    el.innerHTML = cardInnerHtml(n, isExpanded, full, isChild, withBtn);
    host.appendChild(el);
    const rect = el.getBoundingClientRect();
    const h = Math.ceil(rect.height + 0.5);
    // 校验实际内容（子元素总高度）是否超出卡片框，防止 flex 压缩掩盖溢出
    let maxBottom = 0;
    for (const ch of el.children) {
      const r = ch.getBoundingClientRect();
      maxBottom = Math.max(maxBottom, r.bottom - rect.top);
    }
    const contentH = Math.ceil(maxBottom + parseFloat(getComputedStyle(el).paddingBottom || '0') + 3);
    host.removeChild(el);
    return { naturalH: Math.max(h, contentH) };
  }

  function measureCard(n, width, isExpanded, full, isChild) {
    const key = [n.id, width, isExpanded ? 1 : 0, full ? 1 : 0, isChild ? 1 : 0, state.expanded.has(n.id) ? 1 : 0].join('|');
    if (measureCache.has(key)) return measureCache.get(key);

    // 先按当前 full 模式（无按钮）测一次；若收起模式下文本被截断，则补带「展开全文」按钮再测一次高度
    let res = measureOnce(n, width, isExpanded, full, isChild, false);
    let truncated = false;
    if (!isExpanded && !full) {
      const fullH = measureOnce(n, width, false, true, isChild, true).naturalH;
      if (fullH > res.naturalH + 1) {
        truncated = true;
        res = measureOnce(n, width, false, false, isChild, true); // 含按钮高度
      }
    } else if (!isExpanded && full) {
      // full 模式下若有收起按钮也一并计入
      const clampedH = measureOnce(n, width, false, false, isChild, false).naturalH;
      const clampedFullBtnH = measureOnce(n, width, false, false, isChild, true).naturalH;
      if (clampedFullBtnH > clampedH + 1) {
        truncated = true;
        res = measureOnce(n, width, false, true, isChild, true);
      }
    }
    const out = { h: Math.max(res.naturalH, 64), truncated };
    measureCache.set(key, out);
    return out;
  }

  function computeLayout() {
    const posMap = new Map(); // visible top-level & child id -> rect {x,y,w,h,baseH,expanded,isChild,truncated}

    // 顶层节点按所在「列」分组（按 x 值归类，容差 25px）
    const topNodes = ARCH.nodes.filter(n => !n.parentId);
    const cols = [];
    for (const n of topNodes) {
      let col = cols.find(c => Math.abs(c.x - n.x) < 25);
      if (!col) { col = { x: n.x, items: [] }; cols.push(col); }
      col.items.push(n);
    }
    for (const col of cols) {
      col.items.sort((a, b) => a.y - b.y);
      let cursorY = col.items.length ? col.items[0].y : 0;
      // 保留每列原始的首个起始 y，之后按真实高度顺序排布（保证最小间距 >= 原设计的留白）
      let prevBottom = null;
      for (const n of col.items) {
        const kids = (childrenOf.get(n.id) || []).filter(c => state.layerVisible.has(n.layer));
        const isExpanded = state.expanded.has(n.id) && kids.length > 0;
        const full = isFullText(n.id);
        const m = measureCard(n, n.w, isExpanded, full, false);
        const baseH = m.h;

        const gapBefore = n.yGap != null ? n.yGap : 26; // 原数据中相邻卡片最小间距约 26px
        const ry = prevBottom == null ? cursorY : Math.max(n.y, prevBottom + Math.max(14, gapBefore));
        const rx = n.x;

        let effH = baseH;
        const childRects = [];
        if (isExpanded) {
          // 计算父卡片头部（不含子模块）的实际高度
          const headerH = baseH;
          let childY = ry + headerH + CHILD_GAP;
          const cw = n.w - 28;
          for (const c of kids) {
            const cm = measureCard(c, cw, false, isFullText(c.id), true);
            const chH = cm.h;
            childRects.push({ node: c, rect: { id: c.id, x: rx + 14, y: childY, w: cw, h: chH, isChild: true, truncated: cm.truncated } });
            childY += chH + CHILD_GAP;
          }
          effH = (headerH + CHILD_GAP + childRects.reduce((acc, cr) => acc + cr.rect.h + CHILD_GAP, 0) - CHILD_GAP + PARENT_BOTTOM_PAD);
          // 若父卡片自身原本较高且远大于头部，以展开子模块所需高度为准
        }

        posMap.set(n.id, { id: n.id, x: rx, y: ry, w: n.w, h: effH, baseH, expanded: isExpanded, isChild: false, truncated: m.truncated });
        for (const cr of childRects) posMap.set(cr.node.id, cr.rect);
        prevBottom = ry + effH;
        cursorY = prevBottom + 26;
      }
    }
    return posMap;
  }

  // 找到某节点当前可见的承载节点（子节点未展开时汇聚到父节点）
  function resolveVisibleId(id, posMap) {
    let cur = nodeById.get(id);
    let guard = 0;
    while (cur && guard++ < 10) {
      if (!state.layerVisible.has(cur.layer)) return null;
      const r = posMap.get(cur.id);
      if (r && (!r.isChild || state.expanded.has(cur.parentId))) return cur.id;
      cur = cur.parentId ? nodeById.get(cur.parentId) : null;
    }
    return null;
  }

  // ---------- 渲染：画布节点与连线 ----------
  // 记录上一次合并边的元数据，供 tooltip 使用
  let renderedMergedEdges = [];
  let suppressClickUntil = 0;

  function gContextClass(gid) {
    const el = document.getElementById(gid);
    if (el) el.classList.add('is-context-edge');
  }

  function visActiveNodeCount(step, posMap) {
    const s = new Set();
    step.nodes.forEach(id => { const v = resolveVisibleId(id, posMap); if (v) s.add(v); });
    return s.size;
  }

  function renderCanvas(posMap) {
    const nodeIds = Array.from(posMap.keys()).filter(id => {
      const n = nodeById.get(id);
      return n && state.layerVisible.has(n.layer);
    });

    // 1. 节点 HTML
    const html = [];
    for (const id of nodeIds) {
      const n = nodeById.get(id);
      const r = posMap.get(id);
      const kids = childrenOf.get(id) || [];
      const hasKids = !r.isChild && kids.length > 0;
      const isFull = isFullText(id);
      const cls = [
        'node-card',
        r.isChild ? 'is-child' : '',
        hasKids && state.expanded.has(id) ? 'is-parent-expanded' : '',
        isFull ? 'is-full' : ''
      ].filter(Boolean).join(' ');
      html.push(`
        <div class="${cls}" data-node="${escapeHtml(id)}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;--layer-color:${LAYER_COLORS[n.layer] || 'var(--accent)'}" tabindex="0" role="button" aria-label="${escapeHtml(n.title)}">
          ${cardInnerHtml(n, !!r.expanded, isFull, !!r.isChild, r.truncated)}
        </div>
      `);
    }
    els.nodesLayer.innerHTML = html.join('');

    // 2. 合并边（把子节点汇聚到父节点、去掉自环）
    const merged = new Map(); // key "from->to" -> {from, to, items: [edge], pairIdx}
    for (const e of ARCH.edges) {
      const vf = resolveVisibleId(e.from, posMap);
      const vt = resolveVisibleId(e.to, posMap);
      if (!vf || !vt || vf === vt) continue;
      // 仅画两端图层可见的边
      const key = vf + '->' + vt;
      if (!merged.has(key)) merged.set(key, { from: vf, to: vt, items: [], kinds: new Set() });
      const m = merged.get(key);
      m.items.push(e);
      m.kinds.add(e.kind);
    }

    // 双向连接检测，给同对正反线加弯曲偏移
    const pairSeen = new Map();
    renderedMergedEdges = [];
    let edgeMarkup = '';
    let labelMarkup = '';
    const labelCandidates = [];

    let idx = 0;
    for (const [key, m] of merged) {
      const rf = posMap.get(m.from);
      const rt = posMap.get(m.to);
      if (!rf || !rt) continue;

      // 选主类型颜色（优先级 ws > async > data > sync 不太合适，取第一条的类型，active 时统一变蓝）
      const primaryKind = m.items[0].kind;
      const pairKey = [m.from, m.to].sort().join('|');
      const revKey = m.to + '->' + m.from;
      const isBidirPair = merged.has(revKey);
      const offsetSeed = (pairSeen.get(pairKey) || 0);
      pairSeen.set(pairKey, offsetSeed + 1);

      const pathInfo = buildEdgePath(rf, rt, isBidirPair, m.from < m.to ? offsetSeed * 18 : -offsetSeed * 18, m.items.some(i => i.label && i.label.length > 30));
      const labelText = shortText(m.items[0].label, 44);
      const estW = Math.min(420, estimateTextWidth(labelText) + 16);
      const estH = 22;
      const bidir = m.items.some(i => i.bidirectional);

      const gid = 'eg-' + idx;
      const endArrow = `<polygon class="edge-arrow" data-arrow="end" points="${arrowPoints(pathInfo.end, pathInfo.endAngle, primaryKind)}" />`;
      const startArrow = bidir ? `<polygon class="edge-arrow" data-arrow="start" points="${arrowPoints(pathInfo.start, pathInfo.startAngle + Math.PI, primaryKind)}" />` : '';
      edgeMarkup += `<g class="edge-g kind-${primaryKind}" data-ekey="${escapeHtml(key)}" id="${gid}">
        <path class="edge-path" d="${pathInfo.d}"/>
        ${startArrow}${endArrow}
        <path class="edge-hit" d="${pathInfo.d}"/>
      </g>`;

      labelCandidates.push({
        gid, key, m, rf, rt, x: pathInfo.midX, y: pathInfo.midY, w: estW, h: estH, text: labelText, primaryKind
      });
      idx++;
    }

    // 标记 matched kind 类（用于底部连线类型筛选）
    const activeStep = currentStep();
    const activeEdgeIds = new Set(activeStep ? activeStep.edges : []);
    const activeNodeIds = new Set();
    if (activeStep) {
      activeStep.nodes.forEach(id => {
        const v = resolveVisibleId(id, posMap);
        if (v) activeNodeIds.add(v);
      });
    }

    // 高亮相邻边：选中节点的出入边在普通模式下智能显示标签
    const selectedVis = state.selectedNodeId ? resolveVisibleId(state.selectedNodeId, posMap) : null;

    // 先挂载边 DOM，供后续逐个设置高亮类与置顶顺序
    els.edgesLayer.innerHTML = edgeMarkup;

    // 标签优先级：active 最高 > selected 相邻 > 搜索命中相邻 > 普通
    const placedBoxes = [];
    const selectedAdj = new Set();
    if (selectedVis) {
      for (const c of labelCandidates) {
        if (c.m.from === selectedVis || c.m.to === selectedVis) selectedAdj.add(c.key);
      }
    }

    // 当本步只点亮少数模块时，把它们的直接相邻连线作为背景上下文淡色带出，便于看清上下游位置
    const contextKeys = new Set();
    if (activeStep && visActiveNodeCount(activeStep, posMap) <= 2) {
      const contextTargets = new Set();
      activeStep.nodes.forEach(nid => {
        const v = resolveVisibleId(nid, posMap);
        if (v) contextTargets.add(v);
      });
      for (const c of labelCandidates) {
        const touches = contextTargets.has(c.m.from) || contextTargets.has(c.m.to);
        if (touches && !c.m.items.some(e => activeEdgeIds.has(e.id))) contextKeys.add(c.key);
      }
    }

    for (const c of labelCandidates) {
      const isActive = c.m.items.some(e => activeEdgeIds.has(e.id));
      if (contextKeys.has(c.key)) gContextClass(c.gid);
      const isSelAdj = selectedAdj.has(c.key);
      const matchesKind = !state.kindFilter || c.m.kinds.has(state.kindFilter);
      let showLabel = false;
      if (isActive) showLabel = true;
      else if (state.labelMode === 'all') showLabel = true;
      else if (state.labelMode === 'smart') {
        if (isSelAdj || selectedAdj.size === 0) showLabel = true;
      }

      const gEl = document.getElementById(c.gid);
      if (isActive) {
        gEl.classList.add('is-active');
        // active 边置顶，避免被后画的非活跃线盖住
        els.edgesLayer.appendChild(gEl);
      }
      if (state.kindFilter && matchesKind) gEl.classList.add('is-kind-match');
      if (activeStep) {
        // 相邻活跃辅助：与当前步骤节点相连的非本步边淡一点
        if (c.m.from && activeNodeIds.has(c.m.from) && activeNodeIds.has(c.m.to) && !isActive) {
          gEl.classList.add('is-adjacent-active');
        }
      }

      if (showLabel) {
        // 碰撞检测（active 永不隐藏，仅移动避让；普通重叠则跳过）
        const box = { x1: c.x - c.w / 2, y1: c.y - c.h / 2, x2: c.x + c.w / 2, y2: c.y + c.h / 2 };
        let overlap = placedBoxes.some(b => !(box.x2 + 4 < b.x1 || box.x1 - 4 > b.x2 || box.y2 + 4 < b.y1 || box.y1 - 4 > b.y2));
        if (overlap && !isActive) {
          // 尝试微上下偏移避让
          let placed = false;
          for (const dy of [-28, 28, -48, 48]) {
            const alt = { x1: box.x1, y1: box.y1 + dy, x2: box.x2, y2: box.y2 + dy };
            if (!placedBoxes.some(b => !(alt.x2 + 4 < b.x1 || alt.x1 - 4 > b.x2 || alt.y2 + 4 < b.y1 || alt.y1 - 4 > b.y2))) {
              box.y1 += dy; box.y2 += dy; c.y += dy; overlap = false; placed = true; break;
            }
          }
          if (overlap && !placed && state.labelMode !== 'all') continue;
        }
        placedBoxes.push(box);
        labelMarkup += `
          <g class="edge-label-group ${isActive ? 'is-active' : ''}" data-for-key="${escapeHtml(c.key)}" style="opacity:${isActive || state.labelMode !== 'none' ? 1 : 0}">
            <rect class="edge-label-bg" x="${(c.x - c.w / 2).toFixed(1)}" y="${(c.y - c.h / 2).toFixed(1)}" width="${c.w.toFixed(1)}" height="${c.h}" rx="6"/>
            <text class="edge-label-text" x="${c.x.toFixed(1)}" y="${(c.y + 4).toFixed(1)}" text-anchor="middle">${escapeHtml(c.text)}</text>
          </g>`;
      }

      renderedMergedEdges.push({ ...c, gid: c.gid, isActive, gEl });
    }

    els.edgeLabelsLayer.innerHTML = labelMarkup;

    // 标签点击时也弹 tooltip（pointer-events）
    els.edgeLabelsLayer.style.pointerEvents = 'none';

    // 节点状态类
    applyNodeClasses(nodeIds, activeStep, posMap);

    // 左侧树高亮同步
    updateTreeActiveStates();
  }

  function estimateTextWidth(s) {
    let w = 0;
    for (const ch of s) w += ch.charCodeAt(0) > 255 ? 12 : 6.8;
    return Math.max(40, w);
  }

  function buildEdgePath(rf, rt, isBidirPair, offset, longEdge) {
    const fcx = rf.x + rf.w / 2, fcy = rf.y + rf.h / 2;
    const tcx = rt.x + rt.w / 2, tcy = rt.y + rt.h / 2;
    const dx = tcx - fcx, dy = tcy - fcy;
    let sx, sy, ex, ey, c1x, c1y, c2x, c2y;

    if (Math.abs(dx) > Math.abs(dy) * 0.75) {
      const dir = dx > 0 ? 1 : -1;
      sx = dir > 0 ? rf.x + rf.w : rf.x;
      sy = fcy + (isBidirPair ? offset : 0);
      ex = dir > 0 ? rt.x : rt.x + rt.w;
      ey = tcy + (isBidirPair ? -offset : 0);
      // 避免目标节点内部被贯穿：若起终点在同一侧（折返），绕外侧走
      const span = Math.abs(ex - sx);
      if ((dir > 0 && ex < sx - 20) || (dir < 0 && ex > sx + 20)) {
        // U 形绕路：从上/下绕行
        sy = fcy; ey = tcy;
        const topY = Math.min(rf.y, rt.y) - 36 - Math.abs(offset);
        c1x = sx + dir * 70; c1y = topY;
        c2x = ex - dir * 70; c2y = topY;
        // 用四控制点折线更稳，这里用两段三次近似成一个三次：直接走三段线
        const my1 = topY;
        const mx = (sx + ex) / 2;
        const d = `M ${sx} ${sy} C ${sx + dir * 55} ${sy}, ${sx + dir * 55} ${my1}, ${mx} ${my1} L ${mx + 1} ${my1} C ${ex - dir * 55} ${my1}, ${ex - dir * 55} ${ey}, ${ex} ${ey}`;
        const endAngle = Math.atan2(ey - ey, ex - (ex - dir * 55));
        // 精确终点切线方向
        const endA = Math.atan2(ey - ey, dir);
        return {
          d,
          midX: mx, midY: my1 - 12,
          start: { x: sx, y: sy }, end: { x: ex, y: ey },
          startAngle: -dir * Math.PI / 2, endAngle: endA
        };
      }
      const k = Math.max(36, span * 0.42);
      c1x = sx + dir * k; c1y = sy;
      c2x = ex - dir * k; c2y = ey;
      const bez = bezierAt(sx, sy, c1x, c1y, c2x, c2y, ex, ey, 0.5);
      return {
        d: `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${ex} ${ey}`,
        midX: bez.x, midY: bez.y,
        start: { x: sx, y: sy }, end: { x: ex, y: ey },
        startAngle: Math.atan2(c1y - sy, c1x - sx),
        endAngle: Math.atan2(ey - c2y, ex - c2x)
      };
    } else {
      const dir = dy > 0 ? 1 : -1;
      sx = fcx + (isBidirPair ? offset : 0);
      sy = dir > 0 ? rf.y + rf.h : rf.y;
      ex = tcx + (isBidirPair ? -offset : 0);
      ey = dir > 0 ? rt.y : rt.y + rt.h;
      if ((dir > 0 && ey < sy - 10) || (dir < 0 && ey > sy + 10)) {
        const rightX = Math.max(rf.x + rf.w, rt.x + rt.w) + 34 + Math.abs(offset);
        const my = (sy + ey) / 2;
        const d = `M ${sx} ${sy} C ${rightX} ${sy}, ${rightX} ${my}, ${rightX} ${my} L ${rightX - 1} ${my} C ${rightX} ${ey}, ${ex + (dir > 0 ? 1 : -1) * 60} ${ey}, ${ex} ${ey}`;
        return {
          d, midX: rightX + 8, midY: my,
          start: { x: sx, y: sy }, end: { x: ex, y: ey },
          startAngle: 0, endAngle: dir > 0 ? 0 : Math.PI
        };
      }
      const span = Math.abs(ey - sy);
      const k = Math.max(30, span * 0.45);
      c1x = sx; c1y = sy + dir * k;
      c2x = ex; c2y = ey - dir * k;
      const bez = bezierAt(sx, sy, c1x, c1y, c2x, c2y, ex, ey, 0.5);
      return {
        d: `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${ex} ${ey}`,
        midX: bez.x, midY: bez.y,
        start: { x: sx, y: sy }, end: { x: ex, y: ey },
        startAngle: Math.atan2(c1y - sy, c1x - sx),
        endAngle: Math.atan2(ey - c2y, ex - c2x)
      };
    }
  }

  function bezierAt(x0, y0, x1, y1, x2, y2, x3, y3, t) {
    const mt = 1 - t;
    return {
      x: mt * mt * mt * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3,
      y: mt * mt * mt * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3
    };
  }

  function arrowPoints(tip, angle, kind) {
    const len = 11, halfW = 5.2;
    // 把箭头往线段外退 2px 让尖刚好抵住卡片边
    const tx = tip.x - Math.cos(angle) * 2;
    const ty = tip.y - Math.sin(angle) * 2;
    const bx = tx - Math.cos(angle) * len;
    const by = ty - Math.sin(angle) * len;
    const px = -Math.sin(angle) * halfW;
    const py = Math.cos(angle) * halfW;
    return `${tx.toFixed(1)},${ty.toFixed(1)} ${(bx + px).toFixed(1)},${(by + py).toFixed(1)} ${(bx - px).toFixed(1)},${(by - py).toFixed(1)}`;
  }

  // 注入箭头颜色样式（按父 g.kind-*）
  function injectArrowStyles() {
    const style = document.createElement('style');
    style.textContent = `
      polygon.edge-arrow { fill: var(--k-sync); transition: fill 0.2s; }
      .edge-g.kind-sync polygon.edge-arrow { fill: var(--k-sync); }
      .edge-g.kind-async polygon.edge-arrow { fill: var(--k-async); }
      .edge-g.kind-data polygon.edge-arrow { fill: var(--k-data); }
      .edge-g.kind-ws polygon.edge-arrow { fill: var(--k-ws); }
      .edge-g.is-active polygon.edge-arrow { fill: var(--accent); }
      .edge-g.kind-ws.is-active polygon.edge-arrow { fill: var(--k-ws); }
      .edge-g.kind-data.is-active polygon.edge-arrow { fill: var(--k-data); }
    `;
    document.head.appendChild(style);
  }

  function applyNodeClasses(nodeIds, activeStep, posMap) {
    document.body.classList.toggle('has-scenario', !!activeStep);
    document.body.classList.toggle('has-search', !!state.search.trim());
    document.body.classList.toggle('kind-filter-active', !!state.kindFilter);

    const q = state.search.trim().toLowerCase();
    const stepNodes = new Set(activeStep ? activeStep.nodes : []);
    const primaryId = activeStep && activeStep.nodes[0];
    const visPrimaryId = primaryId ? resolveVisibleId(primaryId, posMap) : null;

    // 当前步骤中每个节点映射到的可见节点（折叠的子模块映射到父卡片）
    const visStepNodes = new Set();
    if (activeStep) {
      activeStep.nodes.forEach(id => {
        const v = resolveVisibleId(id, posMap);
        if (v) visStepNodes.add(v);
      });
    }

    document.querySelectorAll('.node-card').forEach(el => {
      const id = el.getAttribute('data-node');
      const n = nodeById.get(id);
      el.classList.remove('is-in-step', 'is-primary-step', 'is-related-step', 'is-selected', 'is-search-hit', 'is-kind-hit');

      if (activeStep && visStepNodes.has(id)) {
        if (stepNodes.has(id) || id === visPrimaryId) {
          el.classList.add('is-in-step');
          if (id === visPrimaryId) el.classList.add('is-primary-step');
        } else {
          // 父容器仅因某个未展开/子模块在本步而高亮
          el.classList.add('is-related-step');
        }
      }

      if (id === state.selectedNodeId) el.classList.add('is-selected');

      if (q) {
        const hay = [n.title, n.subtitle, n.summary, n.kind, (n.responsibilities || []).join(' '), ...(n.refs || []).map(r => r.path + ' ' + r.label)].join(' ').toLowerCase();
        if (hay.includes(q)) el.classList.add('is-search-hit');
      }
    });
  }

  // ---------- 左侧模块树与图层过滤 ----------
  function renderLayerFilters() {
    els.layerFilters.innerHTML = ARCH.layers.map(l => `
      <button class="layer-chip ${state.layerVisible.has(l.id) ? '' : 'off'}" data-layer-toggle="${l.id}" title="${escapeHtml(l.hint)}">
        <span class="lc-dot" style="background:${LAYER_COLORS[l.id]}"></span>${escapeHtml(l.name.split('与')[0].split('（')[0])}
      </button>
    `).join('');

    // HUD 分层面包屑（点击适配到该层）
    els.layerHudPills.innerHTML = ARCH.layers.map((l, i) => `
      <button class="hud-pill" data-focus-layer="${l.id}" title="点击聚焦这一层：${escapeHtml(l.hint)}">
        <span class="lc-dot" style="width:8px;height:8px;border-radius:50%;background:${LAYER_COLORS[l.id]};display:inline-block"></span>
        <b>${i + 1}</b> ${escapeHtml(l.name)}
      </button>
    `).join('');
  }

  function renderModuleTree() {
    const q = state.search.trim().toLowerCase();
    const stepNodes = currentStep() ? new Set(currentStep().nodes) : null;
    const groups = ARCH.layers.filter(l => state.layerVisible.has(l.id));
    const parts = [];
    let totalVisible = 0;

    for (const layer of groups) {
      const tops = ARCH.nodes.filter(n => n.layer === layer.id && !n.parentId);
      const itemsHtml = [];
      for (const n of tops) {
        const kids = childrenOf.get(n.id) || [];
        const matchSelf = !q || nodeMatches(n, q);
        const matchKids = kids.filter(c => !q || nodeMatches(c, q));
        if (q && !matchSelf && matchKids.length === 0) continue;
        totalVisible++;
        const isActive = state.selectedNodeId === n.id;
        const inStep = stepNodes && stepNodes.has(n.id);
        itemsHtml.push(`
          <button class="tree-item ${isActive ? 'active' : ''} ${inStep ? 'in-step' : ''}" data-tree-node="${n.id}" title="${escapeHtml(n.subtitle)}">
            <span class="tree-dot" style="background:${LAYER_COLORS[layer.id]}"></span>
            <span class="tree-item-label">${escapeHtml(n.title)}</span>
            ${kids.length ? `<span class="muted" style="font-size:10px">${state.expanded.has(n.id) ? '−' : '+' + kids.length}</span>` : ''}
          </button>
        `);
        const showKids = state.expanded.has(n.id) || (q && matchKids.length > 0 && matchSelf === false);
        if (showKids) {
          for (const c of kids) {
            if (q && !nodeMatches(c, q) && !matchSelf) continue;
            const cInStep = stepNodes && stepNodes.has(c.id);
            itemsHtml.push(`
              <button class="tree-item child ${state.selectedNodeId === c.id ? 'active' : ''} ${cInStep ? 'in-step' : ''}" data-tree-node="${c.id}">
                <span class="tree-dot" style="background:${LAYER_COLORS[layer.id]};opacity:0.6"></span>
                <span class="tree-item-label">${escapeHtml(c.title)}</span>
              </button>
            `);
          }
        }
      }
      if (itemsHtml.length) {
        parts.push(`
          <div class="tree-group">
            <div class="tree-group-head"><span class="tree-dot" style="background:${LAYER_COLORS[layer.id]}"></span>${escapeHtml(layer.name)}</div>
            ${itemsHtml.join('')}
          </div>
        `);
      }
    }

    els.moduleTree.innerHTML = parts.join('') || '<div class="tree-search-empty">没有匹配的模块</div>';
    $('visible-count').textContent = q ? `匹配 ${totalVisible}` : '';
  }

  function nodeMatches(n, q) {
    const hay = [n.title, n.subtitle, n.summary, ...(n.responsibilities || []), ...(n.refs || []).map(r => r.path)].join(' ').toLowerCase();
    return hay.includes(q);
  }

  function updateTreeActiveStates() {
    const stepNodes = currentStep() ? new Set(currentStep().nodes) : null;
    document.querySelectorAll('[data-tree-node]').forEach(el => {
      const id = el.getAttribute('data-tree-node');
      el.classList.toggle('active', id === state.selectedNodeId);
      el.classList.toggle('in-step', !!(stepNodes && stepNodes.has(id)));
    });
  }

  // ---------- 相机：平移 / 缩放 / 适配 ----------
  function applyCam() {
    els.world.style.transform = `translate(${cam.x.toFixed(1)}px, ${cam.y.toFixed(1)}px) scale(${cam.k.toFixed(4)})`;
    $('btn-zoom-fit').textContent = Math.round(cam.k * 100) + '%';
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function zoomAt(factor, cx, cy) {
    const rect = els.viewport.getBoundingClientRect();
    const px = cx != null ? cx - rect.left : rect.width / 2;
    const py = cy != null ? cy - rect.top : rect.height / 2;
    const newK = clamp(cam.k * factor, 0.15, 2.5);
    const worldX = (px - cam.x) / cam.k;
    const worldY = (py - cam.y) / cam.k;
    cam.x = px - worldX * newK;
    cam.y = py - worldY * newK;
    cam.k = newK;
    applyCam();
  }

  function fitToRect(bbox, opts) {
    opts = opts || {};
    const rect = els.viewport.getBoundingClientRect();
    if (rect.width < 50 || rect.height < 50) return;
    const padX = opts.padX != null ? opts.padX : 60;
    const padTop = opts.padTop != null ? opts.padTop : (currentScenario() ? 105 : 65);
    const padBottom = opts.padBottom != null ? opts.padBottom : 95;
    const bw = Math.max(120, bbox.x2 - bbox.x1);
    const bh = Math.max(100, bbox.y2 - bbox.y1);
    const availW = Math.max(100, rect.width - padX * 2);
    const availH = Math.max(100, rect.height - padTop - padBottom);
    const rawK = Math.min(availW / bw, availH / bh);
    const minK = opts.minK != null ? opts.minK : 0.15;
    const maxK = opts.maxK != null ? opts.maxK : 1.25;
    const k = clamp(rawK, minK, maxK);
    const cx = (bbox.x1 + bbox.x2) / 2;
    const cy = (bbox.y1 + bbox.y2) / 2;
    cam.k = k;
    cam.x = rect.width / 2 - cx * k;
    cam.y = padTop + availH / 2 - cy * k;
    applyCam();
  }

  function fitAll() {
    const posMap = computeLayout();
    const vis = Array.from(posMap.values()).filter(r => {
      const n = nodeById.get(r.id);
      return n && state.layerVisible.has(n.layer) && !r.isChild;
    });
    if (!vis.length) return;
    const x1 = Math.min(...vis.map(r => r.x));
    const y1 = Math.min(...vis.map(r => r.y));
    const x2 = Math.max(...vis.map(r => r.x + r.w));
    const y2 = Math.max(...vis.map(r => r.y + r.h));
    fitToRect({ x1, y1, x2, y2 }, { minK: 0.2, maxK: 1.05 });
  }

  function fitNodes(ids, opts) {
    const posMap = computeLayout();
    const visIds = new Set();
    ids.forEach(id => {
      const v = resolveVisibleId(id, posMap);
      if (v) visIds.add(v);
    });
    const rects = Array.from(visIds).map(id => posMap.get(id)).filter(Boolean);
    if (!rects.length) return;
    const x1 = Math.min(...rects.map(r => r.x));
    const y1 = Math.min(...rects.map(r => r.y));
    const x2 = Math.max(...rects.map(r => r.x + r.w));
    const y2 = Math.max(...rects.map(r => r.y + r.h));
    fitToRect({ x1, y1, x2, y2 }, opts || { minK: 0.35, maxK: 1.1, padX: 90 });
  }

  // 自动展开：确保给定 id 列表里的子节点在画布上可见
  function ensureNodesExpanded(ids) {
    let changed = false;
    for (const id of ids) {
      const n = nodeById.get(id);
      if (!n) continue;
      if (!state.layerVisible.has(n.layer)) {
        state.layerVisible.add(n.layer);
        changed = true;
      }
      if (n.parentId && !state.expanded.has(n.parentId)) {
        state.expanded.add(n.parentId);
        changed = true;
      }
    }
    return changed;
  }

  function refreshMap() {
    renderLayerFilters();
    renderModuleTree();
    const posMap = computeLayout();
    renderCanvas(posMap);
  }

  // ---------- 选中节点 & 右侧详情 ----------
  function selectNode(id, focusOnCanvas) {
    state.selectedNodeId = id;
    if (id) {
      ensureNodesExpanded([id]);
      state.rpTab = currentScenario() ? state.rpTab : 'detail';
    }
    refreshMap();
    renderRightPanel();
    if (id && focusOnCanvas) fitNodes([id], { minK: 0.75, maxK: 1.2 });
  }

  function renderRightPanel() {
    els.rpTabStep.hidden = !currentScenario();
    els.rpTabStep.classList.toggle('active', state.rpTab === 'step');
    els.rpTabDetail.classList.toggle('active', state.rpTab === 'detail');
    els.rightPanel.classList.toggle('collapsed', state.rpCollapsed);

    if (state.rpCollapsed) return;

    if (state.rpTab === 'step' && currentScenario()) {
      renderStepDetail();
      return;
    }

    if (state.selectedNodeId && nodeById.has(state.selectedNodeId)) {
      const n = nodeById.get(nodeById.get(state.selectedNodeId).id);
      const posMap = computeLayout();
      const rid = resolveVisibleId(n.id, posMap) || n.id;
      renderNodeDetail(nodeById.get(rid));
    } else {
      renderDefaultDetail();
    }
  }

  function refItemHtml(r) {
    const absRoot = repoRootAbs();
    const vscodeUrl = absRoot ? `vscode://file${encodeURI(absRoot + '/' + r.path)}:${r.line}` : '';
    const textAttr = escapeHtml(`${r.path}:${r.line}`);
    return `<div style="display:flex;gap:5px;align-items:stretch;">
      <button class="ref-item" style="flex:1" data-copy="${textAttr}" title="点击复制文件路径与行号">
        <div class="ref-label">${escapeHtml(r.label)}</div>
        <div class="ref-loc">${escapeHtml(r.path)}:${r.line}</div>
      </button>
      ${vscodeUrl ? `<a class="ref-item ref-open-link" href="${escapeHtml(vscodeUrl)}" title="在 VS Code 中直接打开到该行">打开</a>` : ''}
    </div>`;
  }

  function renderNodeDetail(n) {
    const layerName = (ARCH.layers.find(l => l.id === n.layer) || {}).name || n.layer;
    const kids = childrenOf.get(n.id) || [];
    const relatedEdges = ARCH.edges.filter(e => e.from === n.id || e.to === n.id);
    const parentNode = n.parentId ? nodeById.get(n.parentId) : null;

    // 找到哪些业务对象和本节点相关
    const relatedObjs = ARCH.objects.filter(o =>
      (n.objects || []).some(no => o.name.startsWith(no.split('（')[0]) || o.store.includes(no.split(' ')[0])) ||
      (o.relatedNodes || []).includes(n.id)
    );

    els.rpBody.innerHTML = `
      <div class="detail-kicker">
        <span class="pill" style="border-color:${LAYER_COLORS[n.layer]};color:${LAYER_COLORS[n.layer]}">${escapeHtml(n.kind)}</span>
        <span class="pill ${n.confidence === 'inferred' ? 'conf-inferred' : 'conf-fact'}">${n.confidence === 'inferred' ? '有依据的推断' : '已确认事实'}</span>
      </div>
      <h2 class="rp-h2">${escapeHtml(n.title)}</h2>
      <div class="rp-sub">${escapeHtml(n.subtitle)}</div>
      <div class="rp-summary">${escapeHtml(n.summary)}</div>

      ${parentNode ? `<div class="rp-sec"><div class="rp-sec-title">所属模块</div><div class="chip-wrap"><button class="chip" data-jump-node="${parentNode.id}">↰ ${escapeHtml(parentNode.title)}</button></div></div>` : ''}

      <div class="rp-sec">
        <div class="rp-sec-title">核心职责（共 ${(n.responsibilities || []).length} 条）</div>
        <ul class="rp-ul">${(n.responsibilities || []).map(r => `<li>${escapeHtml(r)}</li>`).join('') || '<li class="muted">见上方职责说明</li>'}</ul>
      </div>

      ${(n.objects && n.objects.length) ? `
      <div class="rp-sec">
        <div class="rp-sec-title">涉及的业务对象 / 数据</div>
        <div class="chip-wrap">${n.objects.map(o => `<span class="chip" style="cursor:default">${escapeHtml(o)}</span>`).join('')}</div>
      </div>` : ''}

      ${relatedObjs.length ? `
      <div class="rp-sec">
        <div class="rp-sec-title">关联业务对象模型（点击查看生命周期）</div>
        <div class="chip-wrap">${relatedObjs.map(o => `<button class="chip" data-jump-object="${o.id}">${escapeHtml(o.name.split('（')[0])}</button>`).join('')}</div>
      </div>` : ''}

      ${kids.length ? `
      <div class="rp-sec">
        <div class="rp-sec-title">内部子模块（${kids.length} 个）</div>
        <div class="chip-wrap">
          <button class="chip" data-toggle-exp="${n.id}">${state.expanded.has(n.id) ? '收起子模块' : '展开到画布'}</button>
          ${kids.map(c => `<button class="chip" data-jump-node="${c.id}">${escapeHtml(c.title)}</button>`).join('')}
        </div>
      </div>` : ''}

      ${n.uncertain && n.uncertain.length ? `
      <div class="rp-sec">
        <div class="rp-sec-title">尚未完全确认的部分</div>
        ${n.uncertain.map(u => `<div class="uncertain-box">${escapeHtml(u)}</div>`).join('')}
      </div>` : ''}

      <div class="rp-sec">
        <div class="rp-sec-title">代码证据（点击复制路径:行号，或点「打开」跳 VS Code）</div>
        <div class="ref-list">${(n.refs || []).map(refItemHtml).join('')}</div>
      </div>

      <div class="rp-sec">
        <div class="rp-sec-title">直接关联的模块（${new Set(relatedEdges.map(e => e.from === n.id ? e.to : e.from)).size} 个）</div>
        <div class="chip-wrap">
          ${Array.from(new Set(relatedEdges.map(e => e.from === n.id ? e.to : e.from))).map(nid => {
            const rn = nodeById.get(nid);
            return rn ? `<button class="chip" data-jump-node="${rn.id}" title="${escapeHtml((relatedEdges.find(e => (e.from === n.id ? e.to : e.from) === nid) || {}).label || '')}">${escapeHtml(shortText(rn.title, 14))}</button>` : '';
          }).join('')}
        </div>
      </div>

      <div style="display:flex;gap:8px;margin-top:14px;">
        <button class="ctrl-btn" data-focus-single="${n.id}">在画布中聚焦此模块</button>
        ${n.layer ? `<button class="text-btn" data-clear-sel="1">取消选中</button>` : ''}
      </div>
      <div style="margin-top:12px;font-size:11px;color:var(--muted);">所属层：${escapeHtml(layerName)}</div>
    `;
  }

  function renderDefaultDetail() {
    els.rpBody.innerHTML = `
      <h2 class="rp-h2" style="font-size:16px;">先看这三句话，你就抓住了现在的 Alma</h2>
      <div class="rp-summary">
        <b>1. UI 全是 Go + MyGo。</b>桌面是原生 GPU 窗口，浏览器里的 Web UI 也是同一份代码编译成 WASM，React/Electron 界面已经不在了。
      </div>
      <div class="rp-summary" style="border-color:color-mix(in srgb, var(--c-edge) 40%, var(--border));">
        <b>2. 后端是「Go 前门 + Node 子进程」。别再以为后端就是 Express。</b>打包运行时在 23001 监听的是 Go alma-server（本机实测接管 1194 条路由），未迁移的 API 才反代给私有端口上的 Node。
      </div>
      <div class="rp-summary" style="border-color:color-mix(in srgb, var(--c-domain) 40%, var(--border));">
        <b>3. 内置对话与 herdr 编码会话是两条平行宇宙。</b>内置对话存 SQLite chat_messages（走 Go Turn Runner 流式推理）；herdr 管的是 Claude Code / Codex / pi 外部进程，正文在各 CLI 自己的 JSONL 文件里，Alma 负责敲终端和 tail 日志。
      </div>
      <div class="rp-sec" style="margin-top:16px;">
        <div class="rp-sec-title">推荐从这里开始点</div>
        <div class="quick-links">
          <button class="quick-link-btn" data-jump-node="go-front">① Go alma-server（公开前门）—— 谁真正在监听 23001？</button>
          <button class="quick-link-btn" data-jump-node="go-turn-runner">② Go Turn Runner —— 内置 Agent 的模型与工具循环</button>
          <button class="quick-link-btn" data-jump-node="herdr-svc">③ herdr 服务 —— 外部编码 Agent 怎么被驱动</button>
          <button class="quick-link-btn" data-jump-node="sqlite-db">④ SQLite chat_threads.db —— 哪些数据在这里，哪些不在？</button>
        </div>
      </div>
      <div class="rp-sec" style="margin-top:18px;">
        <div class="rp-sec-title">或者直接看完整场景（右上角下拉框）</div>
        <div class="quick-links">
          ${SCENARIOS.map((s, i) => `<button class="quick-link-btn" data-start-scen="${s.id}">${escapeHtml(s.title)} <span class="muted">（${s.steps.length} 步）</span></button>`).join('')}
        </div>
      </div>
    `;
  }

  // ---------- 流程演示 ----------
  function populateScenarioSelect() {
    els.scenarioSelect.innerHTML =
      `<option value="">选择一个关键场景开始演示…</option>` +
      SCENARIOS.map(s => `<option value="${s.id}">${escapeHtml(s.title)}</option>`).join('');
  }

  function startScenario(id, keepStep) {
    if (!id) { exitScenario(); return; }
    const sc = SCENARIOS.find(s => s.id === id);
    if (!sc) return;
    stopPlay();
    state.view = 'map';
    switchTopView('map');
    state.scenarioId = id;
    state.stepIndex = keepStep ? state.stepIndex : 0;
    state.rpTab = 'step';
    state.rpCollapsed = false;
    state.kindFilter = null;
    ensureStepVisible();
    refreshMap();
    syncScenarioUI();
    renderRightPanel();
    const st = currentStep();
    // 聚焦当前步骤（若涉及节点跨度过大，仍以当前步骤全部可见节点为范围）
    setTimeout(() => fitNodes(st.nodes, { minK: 0.42, maxK: 1.05, padX: 80 }), 30);
  }

  function ensureStepVisible() {
    const st = currentStep();
    if (!st) return;
    return ensureNodesExpanded(st.nodes);
  }

  function goStep(idx, opts) {
    const sc = currentScenario();
    if (!sc) return;
    state.stepIndex = clamp(idx, 0, sc.steps.length - 1);
    state.rpTab = 'step';
    ensureStepVisible();
    refreshMap();
    syncScenarioUI();
    renderRightPanel();
    if (!opts || !opts.noFocus) {
      fitNodes(currentStep().nodes, { minK: 0.42, maxK: 1.05, padX: 80 });
    }
  }

  function syncScenarioUI() {
    const sc = currentScenario();
    els.stepControls.hidden = !sc;
    els.scenarioBanner.hidden = !sc;
    document.body.classList.toggle('has-scenario', !!sc);
    if (sc) {
      els.scenarioSelect.value = sc.id;
      const st = sc.steps[state.stepIndex];
      els.stepIndicator.textContent = `${state.stepIndex + 1} / ${sc.steps.length}`;
      els.btnPrev.disabled = state.stepIndex === 0;
      els.btnNext.disabled = state.stepIndex === sc.steps.length - 1;
      els.sbTitle.textContent = `${sc.shortTitle} · 第 ${state.stepIndex + 1}/${sc.steps.length} 步：${st.title}`;
      els.btnPlay.textContent = state.playing ? '⏸ 暂停' : (state.stepIndex === sc.steps.length - 1 ? '↺ 重播' : '▶ 播放');
      // 同步场景栏顶部下拉（退出状态下选回空）
      updateUrlHash();
    } else {
      els.scenarioSelect.value = '';
      els.btnPlay.textContent = '▶ 播放';
      updateUrlHash();
    }
  }

  function exitScenario() {
    stopPlay();
    state.scenarioId = null;
    state.rpTab = 'detail';
    document.body.classList.remove('has-scenario');
    refreshMap();
    syncScenarioUI();
    renderRightPanel();
    fitAll();
  }

  function togglePlay() {
    const sc = currentScenario();
    if (!sc) return;
    if (state.playing) { stopPlay(); return; }
    if (state.stepIndex >= sc.steps.length - 1) {
      goStep(0);
    }
    state.playing = true;
    els.btnPlay.textContent = '⏸ 暂停';
    state.playTimer = setInterval(() => {
      const cur = currentScenario();
      if (!cur) { stopPlay(); return; }
      if (state.stepIndex >= cur.steps.length - 1) {
        stopPlay();
        return;
      }
      goStep(state.stepIndex + 1);
    }, 5200);
  }

  function stopPlay() {
    state.playing = false;
    if (state.playTimer) { clearInterval(state.playTimer); state.playTimer = null; }
    if (currentScenario()) syncScenarioUI();
  }

  function renderStepDetail() {
    const sc = currentScenario();
    const st = currentStep();
    const total = sc.steps.length;
    const n = state.stepIndex + 1;

    els.rpBody.innerHTML = `
      <div class="detail-kicker">
        <span class="pill kind-${st.kind}">${KIND_LABEL[st.kind]}</span>
        <span class="pill ${st.confidence === 'inferred' ? 'conf-inferred' : 'conf-fact'}">${st.confidence === 'inferred' ? '有依据推断' : '已确认事实'}</span>
      </div>
      <div class="step-progress-bar"><div class="step-progress-fill" style="width:${(n / total * 100).toFixed(1)}%"></div></div>
      <div class="step-nav-strip">
        ${sc.steps.map((s, i) => `<button class="step-dot-btn ${i === state.stepIndex ? 'active' : ''}" data-goto-step="${i}" title="第 ${i + 1} 步：${escapeHtml(s.title)}">${i + 1}</button>`).join('')}
      </div>
      <h2 class="rp-h2">第 ${n} 步：${escapeHtml(st.title)}</h2>
      <div class="scenario-desc-box" style="margin-top:8px;"><b>所属场景：</b>${escapeHtml(sc.shortTitle)}</div>

      <div class="rp-sec">
        <div class="rp-sec-title">正在发生什么</div>
        <div class="rp-summary" style="font-size:13.5px;">${escapeHtml(st.what)}</div>
      </div>

      <div class="rp-sec">
        <div class="rp-sec-title">读 / 写 / 数据变化</div>
        <div class="step-io">${escapeHtml(st.io)}</div>
      </div>

      <div class="rp-sec">
        <div class="rp-sec-title">本步涉及模块（点击看模块详情）</div>
        <div class="chip-wrap">
          ${st.nodes.map((nid, i) => {
            const nd = nodeById.get(nid);
            return nd ? `<button class="chip" data-jump-node="${nid}" style="${i === 0 ? 'border-color:var(--accent);color:var(--accent)' : ''}">${i === 0 ? '★ ' : ''}${escapeHtml(shortText(nd.title, 18))}</button>` : '';
          }).join('')}
        </div>
      </div>

      <div class="rp-sec">
        <div class="rp-sec-title">分支、回退、重试与失败处理（代码已有逻辑）</div>
        <div class="branch-box"><ul class="rp-ul">${(st.branches || []).map(b => `<li>${escapeHtml(b)}</li>`).join('') || '<li class="muted">本步无特殊分支</li>'}</ul></div>
      </div>

      <div class="rp-sec">
        <div class="rp-sec-title">本步代码定位</div>
        <div class="ref-list">${(st.refs || []).map(refItemHtml).join('')}</div>
      </div>

      <div class="rp-sec">
        <div class="rp-sec-title">场景背景与最终结果</div>
        <div class="scenario-trigger"><b>触发条件：</b>${escapeHtml(sc.trigger)}</div>
        <div class="scenario-desc-box">${escapeHtml(sc.summary)}</div>
      </div>

      <div style="display:flex;gap:8px;margin-top:12px;">
        <button class="ctrl-btn" id="rp-btn-prev" ${state.stepIndex === 0 ? 'disabled' : ''}>← 上一步</button>
        <button class="ctrl-btn primary" id="rp-btn-next" ${state.stepIndex === total - 1 ? 'disabled' : ''}>下一步 →</button>
      </div>
    `;
  }

  // ---------- 其他视图：业务对象 / 文档偏差 / 未确认项 ----------
  function switchTopView(v) {
    state.view = v;
    document.querySelectorAll('.view-tab').forEach(t => {
      const is = t.getAttribute('data-view') === v;
      t.classList.toggle('active', is);
      t.setAttribute('aria-selected', is ? 'true' : 'false');
    });
    $('view-map').hidden = v !== 'map';
    $('view-objects').hidden = v !== 'objects';
    $('view-drift').hidden = v !== 'drift';
    $('view-unknowns').hidden = v !== 'unknowns';
    // 子视图不需要右侧详情面板
    if (v !== 'map') stopPlay();
    if (!state.scenarioId) {
      try {
        if (v === 'unknowns') {
          if (location.hash.indexOf('view=unknowns') < 0) {
            renderUnknownsView();
          }
        } else if (location.hash.indexOf('view=') >= 0) {
          history.replaceState(null, '', location.pathname + location.search);
        }
      } catch (_) {}
    }

    if (v === 'map') {
      // 切回地图时重新计算一次布局与适配（避免首次宽高为 0）
      refreshMap();
      if (currentScenario()) fitNodes(currentStep().nodes, { minK: 0.42, maxK: 1.05 });
      else fitAll();
    }
  }

  function renderObjectsView() {
    $('object-list').innerHTML = ARCH.objects.map(o => `
      <button class="object-list-btn ${state.selectedObjectId === o.id ? 'active' : ''}" data-select-object="${o.id}">
        <div class="ol-name">${escapeHtml(o.name)}</div>
        <div class="ol-store">${escapeHtml(o.store)}</div>
      </button>
    `).join('');

    const o = ARCH.objects.find(x => x.id === state.selectedObjectId) || ARCH.objects[0];
    if (!o) return;
    $('object-detail').innerHTML = `
      <h2 style="margin:0 0 6px;font-size:22px;">${escapeHtml(o.name)}</h2>
      <div class="rp-sub" style="margin-bottom:16px;">${escapeHtml(o.store)}</div>
      <div class="obj-kv-grid">
        <div class="obj-k">何时创建</div><div class="obj-v">${escapeHtml(o.created)}</div>
        <div class="obj-k">核心字段</div><div class="obj-v">${escapeHtml(o.fields)}</div>
        <div class="obj-k">如何关联</div><div class="obj-v">${escapeHtml(o.relations)}</div>
        <div class="obj-k">状态如何变化</div><div class="obj-v">${escapeHtml(o.lifecycle)}</div>
        <div class="obj-k">由谁读写</div><div class="obj-v"><ul class="rp-ul">${(o.writers || []).map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul></div>
      </div>
      <div class="rp-sec">
        <div class="rp-sec-title">在架构地图上查看涉及该对象的模块</div>
        <div class="chip-wrap">
          ${(o.relatedNodes || []).map(nid => {
            const n = nodeById.get(nid);
            return n ? `<button class="chip" data-object-goto-node="${nid}">${escapeHtml(n.title)}</button>` : '';
          }).join('')}
          <button class="ctrl-btn primary" data-object-highlight="${escapeHtml((o.relatedNodes || []).join(','))}" style="padding:4px 12px;">在地图上高亮这些模块</button>
        </div>
      </div>
      <div class="rp-sec">
        <div class="rp-sec-title">代码证据</div>
        <div class="ref-list">${(o.refs || []).map(refItemHtml).join('')}</div>
      </div>
    `;
  }

  function renderDriftView() {
    $('drift-count').textContent = ARCH.docDrift.length;
    $('drift-list').innerHTML = ARCH.docDrift.map((d, i) => `
      <div class="info-card">
        <h3>${i + 1}. 差异主题：${escapeHtml(d.diff.split('：')[0])}</h3>
        <div class="drift-pair">
          <div class="drift-col">
            <div class="dc-label">旧文档 / 注释说法</div>
            <div class="dc-text"><strong>${escapeHtml(d.doc)}</strong></div>
          </div>
          <div class="drift-col">
            <div class="dc-label">当前代码 / 实测位置</div>
            <div class="dc-text"><code>${escapeHtml(d.code)}</code></div>
          </div>
        </div>
        <p style="margin-top:12px;color:var(--text);"><strong>实际差异与影响：</strong>${escapeHtml(d.diff)}</p>
      </div>
    `).join('');
  }

  function renderUnknownsView(topicId) {
    if (window.AlmaAuditView && window.RUNTIME_AUDIT) {
      $('unknown-count').textContent = window.RUNTIME_AUDIT.topics.length;
      const c = $('unknown-list');
      if (topicId !== undefined) window.AlmaAuditView.render(c, topicId);
      else window.AlmaAuditView.renderDefault(c);
      return;
    }
    $('unknown-count').textContent = ARCH.unknowns.length;
    $('unknown-list').innerHTML = ARCH.unknowns.map((u, i) => `
      <div class="info-card">
        <h3><span class="pill conf-inferred" style="margin-right:8px;">待核实</span>${i + 1}. ${escapeHtml(u.title)}</h3>
        <p><strong>为什么静态代码定不下来：</strong>${escapeHtml(u.why)}</p>
        <p style="color:var(--ok);"><strong>需要什么证据：</strong>${escapeHtml(u.evidence)}</p>
      </div>
    `).join('');
    $('live-facts-list').innerHTML = ARCH.meta.liveFacts.map(f => `<li>${escapeHtml(f)}</li>`).join('');
  }

  // ---------- 顶部图层过滤 / 搜索 / URL hash ----------
  function updateUrlHash() {
    try {
      if (state.scenarioId) {
        history.replaceState(null, '', `#scenario=${encodeURIComponent(state.scenarioId)}&step=${state.stepIndex + 1}`);
      } else if (location.hash) {
        history.replaceState(null, '', location.pathname + location.search);
      }
    } catch (_) {}
  }

  function initFromHash() {
    const h = location.hash || '';
    if (h.includes('view=unknowns')) {
      const m = h.match(/topic=([^&]+)/);
      const topic = m ? decodeURIComponent(m[1]) : 'all';
      switchTopView('unknowns');
      renderUnknownsView(topic);
      return;
    }
    if (h.includes('scenario=')) {
      const m = h.match(/scenario=([^&]+)/);
      const sm = h.match(/step=(\d+)/);
      const id = m ? decodeURIComponent(m[1]) : '';
      const step = sm ? Math.max(0, parseInt(sm[1], 10) - 1) : 0;
      const sc = SCENARIOS.find(s => s.id === id);
      if (sc) {
        startScenario(id);
        goStep(clamp(step, 0, sc.steps.length - 1), { noFocus: true });
      }
    }
  }

  // ---------- 连线 Tooltip ----------
  function showEdgeTooltip(ekey, clientX, clientY) {
    const item = renderedMergedEdges.find(x => x.key === ekey);
    if (!item) return;
    const fromN = nodeById.get(item.m.from);
    const toN = nodeById.get(item.m.to);
    const areaRect = $('canvas-area').getBoundingClientRect();
    let html = `<div class="et-kind">${fromN.title} → ${toN.title}</div>`;
    for (const e of item.m.items) {
      html += `<div style="margin-top:4px;"><span class="pill kind-${e.kind}" style="font-size:10px;padding:1px 5px;">${KIND_LABEL[e.kind]}</span> <span>${escapeHtml(e.label)}</span></div>`;
    }
    els.edgeTooltip.innerHTML = html;
    els.edgeTooltip.hidden = false;
    const x = clamp(clientX - areaRect.left + 14, 10, areaRect.width - 350);
    const y = clamp(clientY - areaRect.top + 14, 10, areaRect.height - 120);
    els.edgeTooltip.style.left = x + 'px';
    els.edgeTooltip.style.top = y + 'px';
  }

  function hideEdgeTooltip() {
    els.edgeTooltip.hidden = true;
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    // 顶部 tab
    document.querySelectorAll('.view-tab').forEach(tab => {
      tab.addEventListener('click', () => switchTopView(tab.getAttribute('data-view')));
    });

    // 主题切换
    $('btn-theme').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', state.theme);
      localStorage.setItem('alma-arch-map-theme', state.theme);
    });

    // 帮助弹窗
    $('btn-help').addEventListener('click', () => { $('help-modal').hidden = false; });
    $('btn-close-help').addEventListener('click', () => { $('help-modal').hidden = true; });
    $('help-modal').addEventListener('click', e => { if (e.target === $('help-modal')) $('help-modal').hidden = true; });
    $('live-pill').addEventListener('click', () => { renderUnknownsView(); switchTopView('unknowns'); });
    window.addEventListener('hashchange', () => {
      const h = location.hash || '';
      if (h.includes('scenario=')) {
        const m = h.match(/scenario=([^&]+)/);
        const sm = h.match(/step=(\d+)/);
        const id = m ? decodeURIComponent(m[1]) : '';
        const step = sm ? Math.max(0, parseInt(sm[1], 10) - 1) : 0;
        const sc = SCENARIOS.find(s => s.id === id);
        if (sc) {
          switchTopView('map');
          if (state.scenarioId !== id) startScenario(id);
          goStep(clamp(step, 0, sc.steps.length - 1), { noFocus: true });
        }
      } else if (h.includes('view=unknowns')) {
        if (state.view !== 'unknowns') switchTopView('unknowns');
        const m = h.match(/topic=([^&]+)/);
        renderUnknownsView(m ? decodeURIComponent(m[1]) : 'all');
      }
    });

    // 场景选择与步骤按钮
    els.scenarioSelect.addEventListener('change', e => {
      const id = e.target.value;
      if (id) startScenario(id);
      else exitScenario();
    });
    els.btnPrev.addEventListener('click', () => { stopPlay(); goStep(state.stepIndex - 1); });
    els.btnNext.addEventListener('click', () => { stopPlay(); goStep(state.stepIndex + 1); });
    els.btnPlay.addEventListener('click', togglePlay);
    $('btn-exit-scenario').addEventListener('click', exitScenario);

    // 搜索与显示选项
    const onSearchChange = e => {
      state.search = e.target.value;
      if (state.search.trim()) {
        // 如果搜索到隐藏子模块，展开父容器使其可见
        const q = state.search.trim().toLowerCase();
        for (const n of ARCH.nodes) {
          if (n.parentId && nodeMatches(n, q)) state.expanded.add(n.parentId);
        }
      }
      refreshMap();
    };
    els.searchInput.addEventListener('input', onSearchChange);
    els.searchInput.addEventListener('search', onSearchChange);
    els.edgeLabelMode.addEventListener('change', e => {
      state.labelMode = e.target.value;
      refreshMap();
    });

    $('btn-expand-all').addEventListener('click', () => {
      for (const id of childrenOf.keys()) state.expanded.add(id);
      refreshMap();
    });
    const btnAllText = $('btn-toggle-all-text');
    if (btnAllText) {
      btnAllText.addEventListener('click', () => {
        state.showAllText = !state.showAllText;
        if (state.showAllText) state.fullTextIds.clear();
        btnAllText.textContent = state.showAllText ? '收起全部文字' : '显示全部文字';
        btnAllText.classList.toggle('active', state.showAllText);
        refreshMap();
      });
    }
    $('btn-collapse-all').addEventListener('click', () => {
      state.expanded.clear();
      refreshMap();
      if (!currentScenario()) fitAll();
    });
    $('btn-reset-view').addEventListener('click', () => {
      state.layerVisible = new Set(ARCH.layers.map(l => l.id));
      state.kindFilter = null;
      state.search = '';
      els.searchInput.value = '';
      state.labelMode = 'smart';
      els.edgeLabelMode.value = 'smart';
      state.showAllText = false;
      state.fullTextIds.clear();
      const bat = $('btn-toggle-all-text');
      if (bat) { bat.textContent = '显示全部文字'; bat.classList.remove('active'); }
      document.querySelectorAll('.kl-item').forEach(b => b.classList.remove('active'));
      refreshMap();
      fitAll();
    });

    // 画布缩放控制
    $('btn-zoom-in').addEventListener('click', () => zoomAt(1.2));
    $('btn-zoom-out').addEventListener('click', () => zoomAt(1 / 1.2));
    $('btn-zoom-fit').addEventListener('click', fitAll);
    $('btn-fit').addEventListener('click', fitAll);
    $('btn-focus-active').addEventListener('click', () => {
      if (currentStep()) fitNodes(currentStep().nodes, { minK: 0.42, maxK: 1.05 });
      else if (state.selectedNodeId) fitNodes([state.selectedNodeId], { minK: 0.75, maxK: 1.15 });
      else fitAll();
    });

    // 右侧面板 tab 与折叠
    els.rpTabDetail.addEventListener('click', () => { state.rpTab = 'detail'; state.rpCollapsed = false; renderRightPanel(); });
    els.rpTabStep.addEventListener('click', () => { state.rpTab = 'step'; state.rpCollapsed = false; renderRightPanel(); });
    $('btn-rp-collapse').addEventListener('click', () => {
      state.rpCollapsed = !state.rpCollapsed;
      renderRightPanel();
      // 面板收起后腾出更多画布空间
      setTimeout(() => {
        if (currentStep()) fitNodes(currentStep().nodes, { minK: 0.42, maxK: 1.05 });
        else fitAll();
      }, 220);
    });

    // 连线类型筛选（底部图例可点）
    document.querySelectorAll('.kl-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.getAttribute('data-kind-filter');
        if (state.kindFilter === k) state.kindFilter = null;
        else state.kindFilter = k;
        document.querySelectorAll('.kl-item').forEach(b => {
          b.classList.toggle('active', b.getAttribute('data-kind-filter') === state.kindFilter);
        });
        refreshMap();
      });
    });

    // 画布拖拽平移与滚轮缩放
    let dragging = false, dragStartX = 0, dragStartY = 0, camStartX = 0, camStartY = 0, moved = false;
    els.viewport.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      // 按钮类控件（展开按钮、工具栏按钮）不启动画布拖拽；节点卡片本身支持按住拖动平移
      if (e.target.closest('button:not(.node-card)') && !e.target.closest('.node-card')) return;
      if (e.target.closest('button') && !e.target.classList.contains('node-card') && !e.target.closest('.nc-title') && !e.target.closest('.nc-desc')) return;
      dragging = true; moved = false;
      dragStartX = e.clientX; dragStartY = e.clientY;
      camStartX = cam.x; camStartY = cam.y;
      els.viewport.setPointerCapture(e.pointerId);
      hideEdgeTooltip();
    });
    els.viewport.addEventListener('pointermove', e => {
      if (!dragging) return;
      const dx = e.clientX - dragStartX, dy = e.clientY - dragStartY;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      cam.x = camStartX + dx;
      cam.y = camStartY + dy;
      applyCam();
    });
    els.viewport.addEventListener('pointerup', e => {
      if (!dragging) return;
      dragging = false;
      try { els.viewport.releasePointerCapture(e.pointerId); } catch (_) {}
      if (moved) suppressClickUntil = performance.now() + 120;
      if (!moved && !e.target.closest('.node-card')) {
        // 点击空白处：如果不在演示模式，取消模块选中回到欢迎页（保留演示高亮）
        if (!currentScenario() && state.selectedNodeId) {
          state.selectedNodeId = null;
          state.rpTab = 'detail';
          refreshMap();
          renderRightPanel();
        }
      }
    });
    els.viewport.addEventListener('wheel', e => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0014);
      zoomAt(factor, e.clientX, e.clientY);
    }, { passive: false });

    // 全局事件委托：节点、树、详情内按钮、连线
    document.addEventListener('click', e => {
      // 展开/收起子模块按钮
      const ftBtn = e.target.closest('[data-fulltext]');
      if (ftBtn) {
        e.stopPropagation();
        const id = ftBtn.getAttribute('data-fulltext');
        if (state.fullTextIds.has(id)) state.fullTextIds.delete(id);
        else state.fullTextIds.add(id);
        refreshMap();
        return;
      }

      const expBtn = e.target.closest('[data-exp]');
      if (expBtn) {
        e.stopPropagation();
        const id = expBtn.getAttribute('data-exp');
        if (state.expanded.has(id)) state.expanded.delete(id);
        else state.expanded.add(id);
        refreshMap();
        if (state.selectedNodeId && state.view === 'map') renderRightPanel();
        return;
      }

      // 节点卡片点击
      const card = e.target.closest('.node-card');
      if (card) {
        if (performance.now() < suppressClickUntil) return; // 刚拖完画布，不当成点击卡片
        const id = card.getAttribute('data-node');
        e.stopPropagation();
        // 演示模式下点节点切到该模块详情，不丢场景（可点「流程讲解」回来）
        state.rpTab = 'detail';
        selectNode(id, false);
        return;
      }

      // 左侧树节点点击：选中并聚焦
      const treeBtn = e.target.closest('[data-tree-node]');
      if (treeBtn) {
        const id = treeBtn.getAttribute('data-tree-node');
        state.rpTab = 'detail';
        selectNode(id, true);
        return;
      }

      // 图层 chip 开关
      const lChip = e.target.closest('[data-layer-toggle]');
      if (lChip) {
        const lid = lChip.getAttribute('data-layer-toggle');
        if (state.layerVisible.has(lid)) {
          if (state.layerVisible.size === 1) return; // 至少保留一层
          state.layerVisible.delete(lid);
        } else state.layerVisible.add(lid);
        refreshMap();
        return;
      }

      // HUD 层聚焦
      const hPill = e.target.closest('[data-focus-layer]');
      if (hPill) {
        const lid = hPill.getAttribute('data-focus-layer');
        state.layerVisible.add(lid);
        const ids = ARCH.nodes.filter(n => n.layer === lid && !n.parentId).map(n => n.id);
        refreshMap();
        fitNodes(ids, { minK: 0.35, maxK: 1.1 });
        return;
      }

      // 详情内按钮
      const jumpNode = e.target.closest('[data-jump-node]');
      if (jumpNode) {
        state.rpTab = 'detail';
        selectNode(jumpNode.getAttribute('data-jump-node'), true);
        return;
      }
      const jumpObj = e.target.closest('[data-jump-object]');
      if (jumpObj) {
        state.selectedObjectId = jumpObj.getAttribute('data-jump-object');
        renderObjectsView();
        switchTopView('objects');
        return;
      }
      const startScen = e.target.closest('[data-start-scen]');
      if (startScen) { startScenario(startScen.getAttribute('data-start-scen')); return; }

      const toggleExp = e.target.closest('[data-toggle-exp]');
      if (toggleExp) {
        const id = toggleExp.getAttribute('data-toggle-exp');
        if (state.expanded.has(id)) state.expanded.delete(id); else state.expanded.add(id);
        refreshMap(); renderRightPanel();
        return;
      }

      const focusSingle = e.target.closest('[data-focus-single]');
      if (focusSingle) {
        const id = focusSingle.getAttribute('data-focus-single');
        ensureNodesExpanded([id]);
        refreshMap();
        fitNodes([id], { minK: 0.8, maxK: 1.2 });
        return;
      }
      const clearSel = e.target.closest('[data-clear-sel]');
      if (clearSel) { state.selectedNodeId = null; refreshMap(); renderRightPanel(); return; }

      // 步骤跳转
      const gotoStep = e.target.closest('[data-goto-step]');
      if (gotoStep) { stopPlay(); goStep(parseInt(gotoStep.getAttribute('data-goto-step'), 10)); return; }
      if (e.target.id === 'rp-btn-prev') { stopPlay(); goStep(state.stepIndex - 1); return; }
      if (e.target.id === 'rp-btn-next') { stopPlay(); goStep(state.stepIndex + 1); return; }

      // 业务对象视图交互
      const selObj = e.target.closest('[data-select-object]');
      if (selObj) { state.selectedObjectId = selObj.getAttribute('data-select-object'); renderObjectsView(); return; }
      const objGoto = e.target.closest('[data-object-goto-node]');
      if (objGoto) {
        const id = objGoto.getAttribute('data-object-goto-node');
        switchTopView('map');
        state.rpTab = 'detail';
        selectNode(id, true);
        return;
      }
      const objHighlight = e.target.closest('[data-object-highlight]');
      if (objHighlight) {
        const ids = objHighlight.getAttribute('data-object-highlight').split(',').filter(Boolean);
        switchTopView('map');
        ensureNodesExpanded(ids);
        refreshMap();
        // 给这些节点临时加一个高亮集合：借用 step 样式但不开启演示
        fitNodes(ids, { minK: 0.4, maxK: 1.0 });
        els.rpBody.innerHTML = `<h2 class="rp-h2">对象相关模块</h2><div class="chip-wrap" style="margin-top:10px;">${ids.map(nid => {
          const n = nodeById.get(nid);
          return n ? `<button class="chip" data-jump-node="${nid}">${escapeHtml(n.title)}</button>` : '';
        }).join('')}</div>`;
        return;
      }

      // 复制路径按钮
      const copyBtn = e.target.closest('[data-copy]');
      if (copyBtn) {
        const text = copyBtn.getAttribute('data-copy');
        const label = copyBtn.querySelector('.ref-loc');
        const oldText = label ? label.textContent : '';
        copyText(text, label);
        setTimeout(() => { if (label) label.textContent = oldText; }, 1200);
        return;
      }

      // 键盘焦点在节点上按 Enter
    });

    document.addEventListener('keydown', e => {
      if (e.target === els.searchInput && e.key === 'Escape') {
        e.preventDefault();
        els.searchInput.value = '';
        state.search = '';
        refreshMap();
        els.searchInput.blur();
        return;
      }
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) {
        if (e.key === 'Escape') e.target.blur();
        return;
      }
      // 键盘触发聚焦的节点
      if (e.key === 'Enter' && document.activeElement && document.activeElement.classList.contains('node-card')) {
        const id = document.activeElement.getAttribute('data-node');
        state.rpTab = 'detail';
        selectNode(id, false);
        return;
      }

      if (e.key === 'Escape') {
        if (!$('help-modal').hidden) { $('help-modal').hidden = true; return; }
        if (currentScenario()) { exitScenario(); return; }
        if (state.selectedNodeId) { state.selectedNodeId = null; refreshMap(); renderRightPanel(); }
      } else if (e.key === '/') {
        e.preventDefault();
        if (state.view !== 'map') switchTopView('map');
        els.searchInput.focus();
      } else if (e.key === 'f' || e.key === 'F') {
        if (state.view === 'map') fitAll();
      } else if (e.key === '0') {
        $('btn-reset-view').click();
      } else if (state.view === 'map' && currentScenario()) {
        if (e.key === 'ArrowRight') { e.preventDefault(); stopPlay(); goStep(state.stepIndex + 1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); stopPlay(); goStep(state.stepIndex - 1); }
        else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
      }
    });

    // 连线 hover：事件代理在 SVG 层
    els.edgesLayer.addEventListener('pointerover', e => {
      const g = e.target.closest('.edge-g');
      if (!g) return;
      const key = g.getAttribute('data-ekey');
      showEdgeTooltip(key, e.clientX, e.clientY);
    });
    els.edgesLayer.addEventListener('pointermove', e => {
      if (els.edgeTooltip.hidden) return;
      const areaRect = $('canvas-area').getBoundingClientRect();
      els.edgeTooltip.style.left = clamp(e.clientX - areaRect.left + 14, 10, areaRect.width - 350) + 'px';
      els.edgeTooltip.style.top = clamp(e.clientY - areaRect.top + 14, 10, areaRect.height - 120) + 'px';
    });
    els.edgesLayer.addEventListener('pointerout', e => {
      const g = e.target.closest('.edge-g');
      if (g && !g.contains(e.relatedTarget)) hideEdgeTooltip();
    });
    els.edgesLayer.addEventListener('click', e => {
      const g = e.target.closest('.edge-g');
      if (!g) return;
      e.stopPropagation();
      // 点击连线：如果不在演示，高亮选中起点模块方便看调用来源
      const item = renderedMergedEdges.find(x => x.key === g.getAttribute('data-ekey'));
      if (item && !currentScenario()) {
        selectNode(item.m.from, false);
      }
    });

    window.addEventListener('resize', () => {
      if (state.view === 'map') {
        if (currentStep()) fitNodes(currentStep().nodes, { minK: 0.42, maxK: 1.05 });
        else if (!cam.touchedResize) fitAll();
      }
    });
  }

  // 暴露少量只读状态供自动化测试验证（只读诊断，不影响交互）
  window.__ARCH_MAP__ = {
    getState: () => ({
      view: state.view,
      selectedNodeId: state.selectedNodeId,
      scenarioId: state.scenarioId,
      stepIndex: state.stepIndex,
      expanded: Array.from(state.expanded),
      cam: { ...cam }
    }),
    nodeCount: ARCH.nodes.length,
    edgeCount: ARCH.edges.length,
    scenarioCount: SCENARIOS.length
  };

  // ---------- 启动 ----------
  function init() {
    document.documentElement.setAttribute('data-theme', state.theme);
    $('meta-version').textContent = ARCH.meta.version;
    $('meta-commit').textContent = ARCH.meta.commit;
    $('meta-time').textContent = ARCH.meta.inspectedAt;
    injectArrowStyles();
    populateScenarioSelect();
    renderLayerFilters();
    renderModuleTree();
    renderDriftView();
    renderUnknownsView();
    renderObjectsView();
    refreshMap();
    renderRightPanel();
    bindEvents();

    // 首次渲染：同步适配一次，再在下一帧兜底一次（处理字体/布局晚到情况）
    initFromHash();
    if (!state.scenarioId) fitAll();
    requestAnimationFrame(() => {
      if (!state.scenarioId) fitAll();
    });
  }

  init();
})();
