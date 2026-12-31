/* Alma 架构地图 — 「运行实证」视图渲染与交互模块（独立自包含，零外部依赖）
 * 数据来自 window.RUNTIME_AUDIT（runtime-audit-data.js）。
 * 与 app.js 通过 window.AlmaAuditView 对接：renderUnknownsView 委托给本模块。
 */
(function () {
  'use strict';

  let currentTopicId = null;
  let selectedNodeKey = null; // 当前高亮引用的 SVG 节点
  let bound = false;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function repoRootAbs() {
    try {
      if (location.protocol !== 'file:') return '';
      const p = decodeURIComponent(location.pathname);
      const marker = '/docs/architecture-map/';
      const idx = p.lastIndexOf(marker);
      if (idx > 0) return p.slice(0, idx);
    } catch (_) {}
    return '';
  }

  function refHtml(r) {
    const root = repoRootAbs();
    const url = root ? `vscode://file${encodeURI(root + '/' + r.path)}:${r.line}` : '';
    return `<div class="ra-ref-item">
      <button type="button" class="ra-ref-btn" data-audit-copy="${esc(r.path + ':' + r.line)}" title="点击复制 file:line">
        <span class="ra-ref-label">${esc(r.label)}</span>
        <span class="ra-ref-loc">${esc(r.path)}:${r.line}</span>
      </button>
      ${url ? `<a class="ra-ref-open" href="${esc(url)}" title="在 VS Code 中打开该行">↗</a>` : ''}
    </div>`;
  }

  // 颜色定义（随主题走 CSS 变量）
  const KIND_STYLE = {
    normal: { stroke: 'var(--border-strong)', fill: 'var(--bg-elev)', title: 'var(--text)', badge: '#64748b' },
    decision: { stroke: '#d29922', fill: 'rgba(210,153,34,0.12)', title: 'var(--text)', badge: '#d29922' },
    go: { stroke: '#2f81f7', fill: 'rgba(47,129,247,0.13)', title: 'var(--text)', badge: '#2f81f7' },
    node: { stroke: '#3fb950', fill: 'rgba(63,185,80,0.13)', title: 'var(--text)', badge: '#3fb950' },
    warn: { stroke: '#f0883e', fill: 'rgba(240,136,62,0.13)', title: 'var(--text)', badge: '#f0883e' },
    ext: { stroke: '#a371f7', fill: 'rgba(163,113,247,0.12)', title: 'var(--text)', badge: '#a371f7' },
    data: { stroke: '#39c5cf', fill: 'rgba(57,197,207,0.11)', title: 'var(--text)', badge: '#39c5cf' }
  };

  const TONE_CLASS = {
    go: 'ra-tone-go', node: 'ra-tone-node', warn: 'ra-tone-warn', dim: 'ra-tone-dim',
    info: 'ra-tone-info'
  };

  // ---------------- SVG 流程图 / 架构图 ----------------
  // 共享离屏 Canvas 用于像素级精确测宽（避免中英文混排估算不准导致溢框）
  let measureCanvas = null;
  function measurePx(text, font) {
    if (!measureCanvas) measureCanvas = document.createElement('canvas');
    const ctx = measureCanvas.getContext('2d');
    ctx.font = font || '12.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    return ctx.measureText(String(text || '')).width;
  }

  // 按真实像素宽度折行，支持显式 \n；折行时优先在空格、斜杠、括号后断行，不随意截断单词
  function wrapTextPx(text, maxWidth, font) {
    const rawLines = String(text == null ? '' : text).split('\n');
    const out = [];
    for (const raw of rawLines) {
      if (!raw.trim()) { continue; }
      // token 化：英文标识符/带符号表达式片段尽量保持完整；中文逐字可断
      const tokens = raw.match(/[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)*|\s+|./g) || [];
      let cur = '';
      for (let ti = 0; ti < tokens.length; ti++) {
        const tok = tokens[ti];
        if (!cur) { cur = tok; continue; }
        if (measurePx(cur + tok, font) <= maxWidth) { cur += tok; continue; }
        // 当前行放不下 tok：
        if (measurePx(tok, font) <= maxWidth) {
          // 尝试在本行内部往前找友好的断点（空格或 / · ， ） 后）
          let breakAt = -1;
          for (let k = cur.length - 1; k >= Math.max(0, cur.length - 10); k--) {
            if (/[\s/·,，、)）\]】]/.test(cur[k])) { breakAt = k + 1; break; }
          }
          if (breakAt > 0 && breakAt < cur.length) {
            out.push(cur.slice(0, breakAt).trim());
            cur = (cur.slice(breakAt) + tok).trimStart();
          } else {
            out.push(cur.trim());
            cur = tok.trimStart();
          }
        } else {
          // 单个英文长标识符就超宽：只在点号或下划线后断（保留可读结构），实在不行才硬切
          if (cur.trim()) { out.push(cur.trim()); cur = ''; }
          let piece = tok;
          while (piece && measurePx(piece, font) > maxWidth) {
            let cut = 0;
            for (let k = 1; k < piece.length; k++) {
              if (measurePx(piece.slice(0, k), font) > maxWidth) break;
              cut = k;
            }
            // 尝试在 cut 附近找 . 或 _ 边界
            let better = -1;
            for (let k = cut; k >= Math.max(2, cut - 6); k--) {
              if (piece[k - 1] === '.' || piece[k - 1] === '_') { better = k; break; }
            }
            if (better > 0) cut = better;
            if (cut <= 0) cut = 1;
            out.push(piece.slice(0, cut));
            piece = piece.slice(cut);
          }
          cur = piece;
        }
      }
      if (cur.trim()) out.push(cur.trim());
    }
    return out;
  }

  function buildFlowSvg(d, topicId, prefix) {
    // 1. 复制节点并按真实文本高度自动撑高，同时按原 y 顺序把同一列重叠的下方节点下推
    const nodes = d.nodes.map(n => {
      const c = Object.assign({}, n);
      c._titleLines = wrapTextPx(n.label || '', n.w - 24, '650 12.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif');
      c._subLines = n.sub ? wrapTextPx(n.sub, n.w - 20, '10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif') : [];
      const titleH = c._titleLines.length * 18;
      const subH = c._subLines.length ? c._subLines.length * 14 + 6 : 0;
      const neededH = 12 + titleH + subH + 10; // top pad 12, bottom pad 10
      c.h = Math.max(n.h, neededH);
      c._contentH = neededH;
      return c;
    });

    // 按 (y, x) 排序做列内防重叠下推（只下推 x 区间相交的节点）
    const sorted = nodes.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    let changed = true, guard = 0;
    while (changed && guard++ < 20) {
      changed = false;
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
          const a = sorted[i], b = sorted[j];
          const xOverlap = a.x < b.x + b.w - 8 && b.x < a.x + a.w - 8;
          if (xOverlap && b.y < a.y + a.h + 54) {
            // 若两个节点在同一行并排且横向重叠不多，不推；否则保持最小垂直间距 44px 便于放连线标签
            b.y = Math.round(a.y + a.h + 54);
            changed = true;
          }
        }
      }
    }
    let W = Math.max(d.width || 1080, ...nodes.map(n => n.x + n.w)) + 16;
    let H = Math.max(...nodes.map(n => n.y + n.h)) + 24;
    const byId = {};
    nodes.forEach(n => { byId[n.id] = n; });

    // 2. 正交避障布线：任何连线都不穿过非端点节点卡片
    function segIntersectsRect(x1, y1, x2, y2, r) {
      // 严格相交测试：线段沿障碍边界（x===r.x 或 y===r.y）擦边不算穿过内部
      if (Math.abs(x1 - x2) < 0.5) {
        const x = x1;
        if (x <= r.x + 0.01 || x >= r.x + r.w - 0.01) return false;
        const lo = Math.min(y1, y2), hi = Math.max(y1, y2);
        return hi > r.y + 0.01 && lo < r.y + r.h - 0.01;
      } else if (Math.abs(y1 - y2) < 0.5) {
        const y = y1;
        if (y <= r.y + 0.01 || y >= r.y + r.h - 0.01) return false;
        const lo = Math.min(x1, x2), hi = Math.max(x1, x2);
        return hi > r.x + 0.01 && lo < r.x + r.w - 0.01;
      }
      return true;
    }

    function simplifyOrth(points) {
      const out = [points[0]];
      for (let i = 1; i < points.length; i++) {
        const last = out[out.length - 1];
        const cur = points[i];
        if (Math.abs(last[0] - cur[0]) < 0.5 && Math.abs(last[1] - cur[1]) < 0.5) continue;
        if (out.length >= 2) {
          const prev = out[out.length - 2];
          // 去掉同向共线中间点
          if ((Math.abs(prev[0] - last[0]) < 0.5 && Math.abs(last[0] - cur[0]) < 0.5) ||
              (Math.abs(prev[1] - last[1]) < 0.5 && Math.abs(last[1] - cur[1]) < 0.5)) {
            out[out.length - 1] = cur;
            continue;
          }
        }
        out.push(cur);
      }
      return out;
    }

    // 标准 Gate 布线：障碍为所有节点外扩 PAD 的矩形（含 a 和 b 自身）。
    // 端口向外垂直引出 D 像素到 Gate 点（D > PAD），Dijkstra 在 Gate 间求正交最短路，首尾再接端口桩。
    function routeOrthogonal(a, b, e, idx) {
      const PAD = 12;
      const D = 24;
      const axc = Math.round(a.x + a.w / 2), ayc = Math.round(a.y + a.h / 2);
      const bxc = Math.round(b.x + b.w / 2), byc = Math.round(b.y + b.h / 2);

      // 全部节点的外扩障碍盒
      const boxAll = nodes.map(n => ({ id: n.id, x: n.x - PAD, y: n.y - PAD, w: n.w + PAD * 2, h: n.h + PAD * 2 }));

      // 线段是否穿入任一外扩盒的内部（擦着盒子边界线走允许）
      function clearAnyBox(x1, y1, x2, y2) {
        for (let i = 0; i < boxAll.length; i++) {
          const r = boxAll[i];
          if (segIntersectsRect(x1, y1, x2, y2, r)) return false;
        }
        return true;
      }
      // 端口桩检查：从端口到外扩门点的线段只允许穿过「自身节点」的 PAD 外扩区，不能碰其他任何节点的原始框或外扩区
      function stubClear(excludeId, px, py, gx, gy) {
        for (let i = 0; i < boxAll.length; i++) {
          const r = boxAll[i];
          if (r.id === excludeId) continue;
          if (segIntersectsRect(px, py, gx, gy, r)) return false;
        }
        return true;
      }

      const aCands = [
        { x: a.x + a.w, y: ayc, dx: 1, dy: 0 },
        { x: a.x, y: ayc, dx: -1, dy: 0 },
        { x: axc, y: a.y + a.h, dx: 0, dy: 1 },
        { x: axc, y: a.y, dx: 0, dy: -1 }
      ].map(p => ({ x: p.x, y: p.y, gx: p.x + p.dx * D, gy: p.y + p.dy * D, dx: p.dx, dy: p.dy }))
       .filter(p => p.gx > 4 && stubClear(a.id, p.x, p.y, p.gx, p.gy));

      const bCands = [
        { x: b.x, y: byc, dx: -1, dy: 0 },
        { x: b.x + b.w, y: byc, dx: 1, dy: 0 },
        { x: bxc, y: b.y, dx: 0, dy: -1 },
        { x: bxc, y: b.y + b.h, dx: 0, dy: 1 }
      ].map(p => ({ x: p.x, y: p.y, gx: p.x + p.dx * D, gy: p.y + p.dy * D, dx: p.dx, dy: p.dy }))
       .filter(p => p.gx > 4 && stubClear(b.id, p.x, p.y, p.gx, p.gy));

      if (!aCands.length || !bCands.length) {
        return simplifyOrth([[a.x + a.w, ayc], [b.x - 24, ayc], [b.x - 24, b.y - 20], [b.x + b.w / 2, b.y - 20], [b.x + b.w / 2, b.y]]);
      }

      const xsSet = new Set([12, 24]);
      const ysSet = new Set([10, 24]);
      boxAll.forEach(r => { xsSet.add(r.x); xsSet.add(r.x + r.w); ysSet.add(r.y); ysSet.add(r.y + r.h); });
      aCands.forEach(p => { xsSet.add(p.gx); ysSet.add(p.gy); });
      bCands.forEach(p => { xsSet.add(p.gx); ysSet.add(p.gy); });
      xsSet.add(Math.max(...nodes.map(n => n.x + n.w)) + PAD + 10);
      ysSet.add(Math.max(...nodes.map(n => n.y + n.h)) + PAD + 10);

      const xs = Array.from(xsSet).sort((p, q) => p - q);
      const ys = Array.from(ysSet).sort((p, q) => p - q);
      const nX = xs.length, nY = ys.length;

      // 预建邻接表：只保留两端点段完全不碰任何外扩盒内部的正交边
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const adj = new Array(nX * nY);
      for (let xi = 0; xi < nX; xi++) {
        for (let yi = 0; yi < nY; yi++) {
          const x = xs[xi], y = ys[yi];
          const nb = [];
          if (xi + 1 < nX && clearAnyBox(x, y, xs[xi + 1], y)) nb.push([xi + 1, yi, 0, xs[xi + 1] - x]);
          if (xi - 1 >= 0 && clearAnyBox(x, y, xs[xi - 1], y)) nb.push([xi - 1, yi, 1, x - xs[xi - 1]]);
          if (yi + 1 < nY && clearAnyBox(x, y, x, ys[yi + 1])) nb.push([xi, yi + 1, 2, ys[yi + 1] - y]);
          if (yi - 1 >= 0 && clearAnyBox(x, y, x, ys[yi - 1])) nb.push([xi, yi - 1, 3, y - ys[yi - 1]]);
          adj[xi * nY + yi] = nb;
        }
      }

      // 终点门点索引（只允许沿指向端口的方向从门点前进，或抵达即停）
      const goalGates = new Map(); // "xi,yi" -> [bCandIdx...]
      bCands.forEach((bp, bi) => {
        const xi = xs.indexOf(bp.gx), yi = ys.indexOf(bp.gy);
        if (xi >= 0 && yi >= 0) {
          const key = xi + ',' + yi;
          if (!goalGates.has(key)) goalGates.set(key, []);
          goalGates.get(key).push(bi);
        }
      });

      const kOf = (xi, yi, d) => (xi * nY + yi) * 4 + d;
      const dist = new Map(), prev = new Map(), pq = [];
      const pushHeap = (item) => {
        pq.push(item);
        let i = pq.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (pq[p].c <= pq[i].c) break;
          const t = pq[p]; pq[p] = pq[i]; pq[i] = t; i = p;
        }
      };
      const popHeap = () => {
        const top = pq[0], last = pq.pop();
        if (pq.length) {
          pq[0] = last;
          let i = 0;
          for (;;) {
            const l = i * 2 + 1, r = l + 1;
            let m = i;
            if (l < pq.length && pq[l].c < pq[m].c) m = l;
            if (r < pq.length && pq[r].c < pq[m].c) m = r;
            if (m === i) break;
            const t = pq[m]; pq[m] = pq[i]; pq[i] = t; i = m;
          }
        }
        return top;
      };

      const startMeta = new Map();
      aCands.forEach((ap, ai) => {
        const xi = xs.indexOf(ap.gx), yi = ys.indexOf(ap.gy);
        if (xi < 0 || yi < 0) return;
        // 初始种子：只以该端口正方向对应的朝向状态入列（保证从端口外走廊正向出发），prev 记 { startIdx: ai }
        const key0 = kOf(xi, yi, 0);
        if (!dist.has(key0) || dist.get(key0) > 0) {
          dist.set(key0, 0);
          prev.set(key0, { startIdx: ai });
          pushHeap({ xi, yi, d: 0, c: 0 });
        }
      });

      let foundKey = null, foundBIdx = null;
      while (pq.length) {
        const cur = popHeap(pq);
        const ck = kOf(cur.xi, cur.yi, cur.d);
        if (cur.c > (dist.get(ck) ?? Infinity)) continue;

        const gHere = goalGates.get(cur.xi + ',' + cur.yi);
        if (gHere && gHere.length) {
          foundKey = ck;
          foundBIdx = gHere[0];
          break;
        }

        const nbs = adj[cur.xi * nY + cur.yi] || [];
        for (const [nxi, nyi, nd, w] of nbs) {
          if ((cur.d === 0 && nd === 1) || (cur.d === 1 && nd === 0) ||
              (cur.d === 2 && nd === 3) || (cur.d === 3 && nd === 2)) continue;
          const nc = cur.c + w + (nd !== cur.d ? 18 : 0);
          const nk = kOf(nxi, nyi, nd);
          if (nc < (dist.get(nk) ?? Infinity)) {
            dist.set(nk, nc);
            prev.set(nk, ck);
            pushHeap({ xi: nxi, yi: nyi, d: nd, c: nc });
          }
        }
      }

      if (foundKey === null) {
        // 网格完全隔离的极端情况：取首尾端口做简单折线（极少发生）
        const ap = aCands[0], bp = bCands[0];
        return simplifyOrth([[ap.x, ap.y], [ap.gx, ap.gy], [bp.gx, bp.gy], [bp.x, bp.y]]);
      }

      const pts = [];
      let k = foundKey;
      const seen = new Set();
      while (k !== undefined && k !== null && !seen.has(k)) {
        seen.add(k);
        const xi = Math.floor(k / 4 / nY), yi = Math.floor(k / 4) % nY;
        pts.push([xs[xi], ys[yi]]);
        const rec = prev.get(k);
        if (!rec || typeof rec !== 'number') {
          const ap = aCands[rec ? rec.startIdx : 0];
          pts.push([ap.gx, ap.gy]);
          pts.push([ap.x, ap.y]);
          break;
        }
        k = rec;
      }
      const bp = bCands[foundBIdx];
      // pts 当前是从终点门点回溯到起点端口（未反转）
      pts.reverse();
      const rev = pts;
      rev.push([bp.gx, bp.gy]);
      rev.push([bp.x, bp.y]);
      return simplifyOrth(rev);
    }

    // 把 points 转成 SVG 正交路径字符串，同时返回中点列表供放标签
    function orthPointsToSvg(pts) {
      return pts.map((p, i) => (i === 0 ? 'M' : 'L') + ' ' + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    }

    let edgePaths = [];
    const pendingLabels = [];
    (d.edges || []).forEach((e, idx) => {
      const a = byId[e.from], b = byId[e.to];
      if (!a || !b) return;
      let pts = routeOrthogonal(a, b, e, idx);
      // 严格后验：任何非端点节点都不被线段穿过、且倒数第二段不提前穿入终点内部
      const strictClean = (p) => {
        for (let i = 0; i < p.length - 1; i++) {
          for (const n of nodes) {
            if (n.id === a.id || n.id === b.id) continue;
            if (segIntersectsRect(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1], { x: n.x + 1, y: n.y + 1, w: n.w - 2, h: n.h - 2 })) return false;
          }
          // 除最后一段（进入终点端口的直连桩）外，其余段不能进入终点 b 内部
          if (i < p.length - 2) {
            if (segIntersectsRect(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1], { x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 })) return false;
          }
        }
        return true;
      };
      if (!strictClean(pts)) {
        const cleanCands = [
          simplifyOrth([[a.x + a.w / 2, a.y], [a.x + a.w / 2, Math.min(a.y, b.y) - 16], [b.x + b.w / 2, Math.min(a.y, b.y) - 16], [b.x + b.w / 2, b.y]]),
          simplifyOrth([[a.x + a.w / 2, a.y + a.h], [a.x + a.w / 2, Math.max(a.y + a.h, b.y + b.h) + 16], [b.x + b.w / 2, Math.max(a.y + a.h, b.y + b.h) + 16], [b.x + b.w / 2, b.y + b.h]]),
          simplifyOrth([[a.x, a.y + a.h / 2], [Math.min(a.x, b.x) - 20, a.y + a.h / 2], [Math.min(a.x, b.x) - 20, b.y + b.h / 2], [b.x, b.y + b.h / 2]]),
          simplifyOrth([[a.x + a.w, a.y + a.h / 2], [Math.max(a.x + a.w, b.x + b.w) + 22, a.y + a.h / 2], [Math.max(a.x + a.w, b.x + b.w) + 22, b.y + b.h / 2], [b.x + b.w, b.y + b.h / 2]])
        ];
        for (const c of cleanCands) { if (strictClean(c)) { pts = c; break; } }
      }
      const dAttr = orthPointsToSvg(pts);
      // 标签位置：放在最长一段空白段的中点（标签避开线拐角的视觉杂乱）
      let bestSegLen = -1, bestPt = null;
      for (let i = 0; i < pts.length - 1; i++) {
        const segL = Math.abs(pts[i + 1][0] - pts[i][0]) + Math.abs(pts[i + 1][1] - pts[i][1]);
        if (segL > bestSegLen) {
          bestSegLen = segL;
          bestPt = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
        }
      }
      if (e.label && bestPt) {
        const lblLines = wrapTextPx(e.label, 190, '10px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif');
        const maxLW = Math.max(26, ...lblLines.map(l => measurePx(l, '10px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'))) + 12;
        const boxH = lblLines.length * 13 + 6;
        pendingLabels.push({
          lx: bestPt[0], ly: bestPt[1], w: maxLW, h: boxH, lines: lblLines
        });
      }
      edgePaths.push({ dAttr, dashed: e.dashed, fromId: e.from, toId: e.to });
    });

    // 避让器：每个标签挑一个不与任何节点框、也不与已放标签重叠的位置
    const placedBoxes = [];
    const nodeBoxes = nodes.map(n => ({ x: n.x, y: n.y, w: n.w, h: n.h }));
    function overlaps(b1, b2, pad) {
      return b1.x < b2.x + b2.w + pad && b2.x < b1.x + b1.w + pad &&
             b1.y < b2.y + b2.h + pad && b2.y < b1.y + b1.h + pad;
    }

    pendingLabels.forEach(l => {
      // 候选偏移（优先离连线近）
      const offsets = [
        [0, 0], [0, -22], [0, 22], [26, 0], [-26, 0], [0, -40], [0, 40],
        [44, 0], [-44, 0], [40, -28], [-40, -28], [40, 28], [-40, 28],
        [0, -58], [0, 58], [66, 0], [-66, 0], [60, -40], [-60, -40]
      ];
      let bestBox = null;
      let found = false;
      for (const [ox, oy] of offsets) {
        const cand = { x: l.lx + ox - l.w / 2, y: l.ly + oy - l.h / 2, w: l.w, h: l.h };
        if (cand.x < 2 || cand.x + cand.w > W - 2 || cand.y < 2 || cand.y + cand.h > H - 2) continue;
        let bad = false;
        for (const nb of nodeBoxes) { if (overlaps(cand, nb, 4)) { bad = true; break; } }
        if (bad) continue;
        for (const pb of placedBoxes) { if (overlaps(cand, pb, 5)) { bad = true; break; } }
        if (!bad) { bestBox = cand; found = true; break; }
      }
      if (!found) {
        // 螺旋外扩兜底，直到找到空位
        outer: for (let r = 80; r <= 280; r += 24) {
          for (let deg = 0; deg < 360; deg += 30) {
            const ox = Math.cos(deg * Math.PI / 180) * r;
            const oy = Math.sin(deg * Math.PI / 180) * r;
            const cand = { x: l.lx + ox - l.w / 2, y: l.ly + oy - l.h / 2, w: l.w, h: l.h };
            if (cand.x < 2 || cand.x + cand.w > W - 2) continue;
            let bad = false;
            for (const nb of nodeBoxes) { if (overlaps(cand, nb, 4)) { bad = true; break; } }
            if (!bad) for (const pb of placedBoxes) { if (overlaps(cand, pb, 5)) { bad = true; break; } }
            if (!bad) { bestBox = cand; break outer; }
          }
        }
      }
      if (!bestBox) bestBox = { x: l.lx - l.w / 2, y: l.ly - l.h / 2, w: l.w, h: l.h };
      placedBoxes.push(bestBox);
      l._box = bestBox;
    });

    let edgeSvg = '';
    edgePaths.forEach(ep => {
      const isDashed = ep.dashed ? ' ra-edge-dashed' : '';
      const color = ep.dashed ? 'var(--ra-orange)' : 'var(--ra-edge-color)';
      const marker = ep.dashed ? 'url(#ra-arrow-dashed)' : 'url(#ra-arrow-solid)';
      edgeSvg += `<path class="ra-edge${isDashed}" data-from="${esc(ep.fromId)}" data-to="${esc(ep.toId)}" d="${ep.dAttr}" style="stroke:${color}" marker-end="${marker}"/>`;
    });
    pendingLabels.forEach(l => {
      const b = l._box;
      const txt = l.lines.map((ln, li) =>
        `<text class="ra-edge-label" x="${(b.x + b.w / 2).toFixed(1)}" y="${(b.y + 13 + li * 13 - 3).toFixed(1)}" text-anchor="middle">${esc(ln)}</text>`
      ).join('');
      edgeSvg += `<rect class="ra-edge-label-bg" x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.w.toFixed(1)}" height="${b.h.toFixed(1)}" rx="5"/>${txt}`;
    });

    // 3. 节点渲染（文字全部使用精确折行后的 lines，绝不截断）
    let nodeSvg = '';
    nodes.forEach(n => {
      const st = KIND_STYLE[n.kind] || KIND_STYLE.normal;
      const hasRef = !!n.ref;
      const clickAttr = hasRef ? ` data-audit-svg-node="${prefix}:${esc(n.id)}"` : '';
      const blockH = n._titleLines.length * 18 + (n._subLines.length ? n._subLines.length * 14 + 6 : 0);
      const topY = n.y + Math.max(14, (n.h - blockH) / 2 + 12);
      const titleMarkup = n._titleLines.map((ln, i) =>
        `<text class="ra-node-title" x="${(n.x + n.w / 2).toFixed(1)}" y="${(topY + i * 18).toFixed(1)}" text-anchor="middle" style="fill:${st.title}">${esc(ln)}</text>`
      ).join('');
      const subTop = topY + (n._titleLines.length - 1) * 18 + 20;
      const subMarkup = n._subLines.map((sl, i) =>
        `<text class="ra-node-sub" x="${(n.x + n.w / 2).toFixed(1)}" y="${(subTop + i * 14).toFixed(1)}" text-anchor="middle">${esc(sl)}</text>`
      ).join('');
      nodeSvg += `<g class="ra-node kind-${esc(n.kind)}${hasRef ? ' is-clickable' : ''}" data-nid="${esc(n.id)}"${clickAttr}>
        <rect class="ra-node-rect" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="10" style="fill:${st.fill};stroke:${st.stroke}"/>
        <rect x="${n.x}" y="${n.y + 10}" width="4" height="${Math.max(12, n.h - 20)}" rx="2" style="fill:${st.badge}"/>
        ${titleMarkup}
        ${subMarkup}
        ${hasRef ? `<title>${esc(n.ref.label)} — ${esc(n.ref.path)}:${n.ref.line}（点击定位代码引用）</title>` : ''}
      </g>`;
    });

    for (const pb of placedBoxes) {
      W = Math.max(W, pb.x + pb.w + 12);
      H = Math.max(H, pb.y + pb.h + 16);
    }
    return `<div class="ra-svg-wrap" data-svg-topic="${esc(topicId)}" data-svg-prefix="${esc(prefix)}">
      <svg class="ra-flow-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(d.title)}">
        <defs>
          <marker id="ra-arrow-solid" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--ra-arrow-fill)"></path>
          </marker>
          <marker id="ra-arrow-dashed" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--ra-orange)"></path>
          </marker>
        </defs>
        ${edgeSvg}
        ${nodeSvg}
      </svg>
      <div class="ra-svg-hint">图例：蓝框 = Go 本地执行；绿框 = Node 正常职责；橙/黄框 = 条件分支或回退 Node 路径；虚线 = 回流或条件回退。点击带色条的模块框可在下方查看对应源码位置。</div>
      <div class="ra-node-ref-box" id="refbox-${esc(prefix)}" hidden></div>
    </div>`;
  }

  // ---------------- 横向条形图 ----------------
  function barsHtml(bars) {
    const rows = bars.items.map((it, idx) => {
      const pct = Math.max(1.2, Math.min(100, (it.value / it.max) * 100));
      return `<div class="ra-bar-row">
        <div class="ra-bar-label" title="${esc(it.label)}">${esc(it.label)}</div>
        <div class="ra-bar-track-wrap">
          <div class="ra-bar-track">
            <div class="ra-bar-fill" style="width:${pct.toFixed(2)}%;background:${esc(it.color)}"></div>
          </div>
          <div class="ra-bar-val" style="color:${esc(it.color)}">${esc(it.display)}</div>
        </div>
        <div class="ra-bar-explain">${esc(it.explain)}</div>
      </div>`;
    }).join('');

    let extra = '';
    if (bars.toolStats) {
      const ts = bars.toolStats;
      const inPct = (ts.inNativeWhitelist / ts.total * 100).toFixed(2);
      const maxC = ts.top[0] ? ts.top[0].count : 1;
      const chips = ts.top.map(t => {
        const w = Math.max(3, (t.count / maxC) * 100);
        return `<div class="ra-mini-bar-row">
          <span class="ra-mini-name">${esc(t.name)}</span>
          <span class="ra-mini-track"><i style="width:${w.toFixed(1)}%"></i></span>
          <b>${t.count.toLocaleString()}</b>
        </div>`;
      }).join('');
      extra = `<div class="ra-sub-panel">
        <div class="ra-sub-title">${esc(ts.title)}</div>
        <div class="ra-stack-bar" title="Native 白名单覆盖 ${inPct}%">
          <div class="ra-stack-seg" style="width:${inPct}%;background:#2f81f7">Native 白名单内 ${ts.inNativeWhitelist.toLocaleString()}（${inPct}%）</div>
          <div class="ra-stack-seg" style="width:${(100 - parseFloat(inPct)).toFixed(2)}%;background:#a371f7" title="白名单外 ${ts.outsideWhitelist} 个">19</div>
        </div>
        <div class="ra-mini-bars">${chips}</div>
      </div>`;
    }

    return `<section class="ra-card" id="sec-bars">
      <h3 class="ra-sec-title">${esc(bars.title)}</h3>
      ${bars.subtitle ? `<p class="ra-sec-sub">${esc(bars.subtitle)}</p>` : ''}
      <div class="ra-bars">${rows}</div>
      ${extra}
    </section>`;
  }

  // ---------------- 表格 / 热力矩阵 ----------------
  function cellHtml(c) {
    if (typeof c === 'string') return esc(c).replace(/\n/g, '<br>');
    if (!c || typeof c !== 'object') return '';
    const cls = TONE_CLASS[c.tone] || '';
    return `<div class="ra-cell-box ${cls}">
      <div class="ra-cell-v">${esc(c.v || '')}</div>
      ${c.sub ? `<div class="ra-cell-sub">${esc(c.sub)}</div>` : ''}
    </div>`;
  }

  function tableHtml(t, id, isMatrix) {
    const ths = t.headers.map(h => `<th>${esc(h).replace(/\n/g, '<br>')}</th>`).join('');
    const trs = t.rows.map(r => `<tr>${r.map(c => `<td>${cellHtml(c)}</td>`).join('')}</tr>`).join('');
    return `<section class="ra-card ${isMatrix ? 'ra-matrix-card' : ''}" id="${esc(id)}">
      <h3 class="ra-sec-title">${esc(t.title)}</h3>
      ${t.subtitle ? `<p class="ra-sec-sub">${esc(t.subtitle)}</p>` : ''}
      <div class="ra-table-wrap">
        <table class="ra-table ${isMatrix ? 'is-matrix' : ''}">
          <thead><tr>${ths}</tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </div>
    </section>`;
  }

  // ---------------- 进程树图（图 2 of mode） ----------------
  function processTreeHtml(pt) {
    const children = pt.children.map(c => `<div class="ra-tree-child ra-tone-border-${esc(c.tone)}">
      <div class="ra-tree-line"></div>
      <div class="ra-tree-node-body">
        <div class="ra-tree-node-title">${esc(c.label)}</div>
        <div class="ra-tree-node-sub">${esc(c.sub)}</div>
        <div class="ra-tree-node-note">${esc(c.note)}</div>
      </div>
    </div>`).join('');
    const ext = (pt.external || []).map(c => `<div class="ra-tree-ext">
      <span class="ra-badge-tone tone-ext">独立外部进程（非子进程）</span>
      <strong>${esc(c.label)}</strong> · <span class="ra-mono">${esc(c.sub)}</span>
    </div>`).join('');
    return `<section class="ra-card" id="sec-proctree">
      <h3 class="ra-sec-title">${esc(pt.title)}</h3>
      <div class="ra-tree-root">
        <div class="ra-tree-root-main">
          <div class="ra-tree-node-title">${esc(pt.root.label)}</div>
          <div class="ra-tree-node-sub">${esc(pt.root.sub)}</div>
        </div>
        <div class="ra-tree-branches">${children}</div>
      </div>
      ${ext}
    </section>`;
  }

  // ---------------- 影响链分阶段卡片（pluginChain） ----------------
  function pluginChainHtml(pc, idx) {
    const steps = pc.steps.map((s, i) => `<div class="ra-chain-step">
      <div class="ra-chain-arrow-col">
        <div class="ra-chain-badge ${esc(TONE_CLASS[s.tone] || 'ra-tone-info')}">${esc(s.stage)}</div>
        ${i < pc.steps.length - 1 ? '<div class="ra-chain-arrow">↓</div>' : ''}
      </div>
      <div class="ra-chain-body">
        <div class="ra-chain-text ${esc(TONE_CLASS[s.tone] || '')}">${esc(s.box).replace(/\n/g, '<br>')}</div>
        ${s.refs && s.refs.length ? `<div class="ra-ref-grid is-compact">${s.refs.map(refHtml).join('')}</div>` : ''}
      </div>
    </div>`).join('');
    return `<section class="ra-card" id="sec-chain">
      <h3 class="ra-sec-title">${esc(pc.title)}</h3>
      <p class="ra-sec-sub">${esc(pc.subtitle)}</p>
      <div class="ra-chain">${steps}</div>
    </section>`;
  }

  // ---------------- Idle 漏斗图（funnel） ----------------
  function funnelHtml(fn) {
    const items = fn.stages.map((s, i) => `<div class="ra-funnel-step">
      <div class="ra-funnel-rank">${i + 1}</div>
      <div class="ra-funnel-card">
        <div class="ra-funnel-label">${esc(s.label)}</div>
        <div class="ra-funnel-detail">${esc(s.detail)}</div>
        ${s.ref ? `<div class="ra-ref-grid is-compact">${refHtml(s.ref)}</div>` : ''}
      </div>
    </div>`).join('<div class="ra-funnel-down">↓ 未命中上述任一交还条件，才进入下一关</div>');
    return `<section class="ra-card" id="sec-funnel">
      <h3 class="ra-sec-title">${esc(fn.title)}</h3>
      <p class="ra-sec-sub">${esc(fn.subtitle)}</p>
      <div class="ra-funnel">${items}</div>
    </section>`;
  }

  // ---------------- 顶部代码体量与全局 KPI ----------------
  function overviewHtml(R) {
    const m = R.meta;
    const cs = R.codeScale;
    const totalLines = cs.rows[0].lines + cs.rows[1].lines;
    const gPct = (cs.rows[0].lines / totalLines * 100).toFixed(1);
    const nPct = (cs.rows[1].lines / totalLines * 100).toFixed(1);
    const maxPkg = Math.max(...cs.goPkgs.map(p => p.lines));
    const pkgs = cs.goPkgs.map(p => {
      const w = (p.lines / maxPkg * 100).toFixed(1);
      return `<div class="ra-mini-bar-row">
        <span class="ra-mini-name" title="${esc(p.name)}">${esc(p.name)}</span>
        <span class="ra-mini-track"><i style="width:${w}%"></i></span>
        <b>${(p.lines / 10000).toFixed(2)}万</b>
      </div>`;
    }).join('');

    const kpis = R.kpis.map(k => `<button type="button" class="ra-kpi ra-kpi-${esc(k.tone)}" data-ra-goto="${esc(k.refIdx.topic)}" title="点击跳转到对应专题">
      <div class="ra-kpi-val">${esc(k.value)} <small>${esc(k.unit)}</small></div>
      <div class="ra-kpi-label">${esc(k.label)}</div>
      <div class="ra-kpi-sub">${esc(k.sub)}</div>
    </button>`).join('');

    const summaryRows = R.topics.map((t, i) => {
      const keyMetric = [
        { pct: 100, label: '23001 监听：Go 前门 100%', color: '#2f81f7' },
        { pct: 99.99, label: '生产 /turn/tool 回退 ≈ 0%（8 天仅 1 次）', color: '#3fb950' },
        { pct: 0, label: '生产纯冷启动 Idle Driver 命中率 0%（无插件沙箱 100%）', color: '#d29922' },
        { pct: 100, label: '默认架构：IM 渠道三层均由 Go 主导（本机仅飞书启用）', color: '#3fb950' },
        { pct: 100, label: 'Bots 与 herdr 四域服务本体当前 100% 在 Go 实例化', color: '#2f81f7' }
      ][i];
      return `<button type="button" class="ra-sum-row" data-ra-goto="${esc(t.id)}">
        <div class="ra-sum-num">${i + 1}</div>
        <div class="ra-sum-main">
          <div class="ra-sum-title">${esc(t.title)}</div>
          <div class="ra-sum-verdict">${esc(t.verdict)}</div>
          <div class="ra-sum-meter">
            <span class="ra-sum-track"><i style="width:${Math.max(keyMetric.pct, 1.5)}%;background:${keyMetric.color}"></i></span>
            <span class="ra-sum-metric" style="color:${keyMetric.color}">${esc(keyMetric.label)}</span>
          </div>
        </div>
        <span class="ra-sum-pill ra-pill-${esc(t.badgeType)}">${esc(t.badge)} →</span>
      </button>`;
    }).join('');

    return `
      <div class="ra-banner-top">
        <div>
          <h2>运行实证中心：5 项「未确认」已全部核实并细化</h2>
          <p class="page-intro">原报告列出的 4 项待核实问题 + 原页面补充的 1 项（纯 Node 开发态占比）已完成核实。结论不再只是静态猜测，而是基于：<strong>① 本机 8 天生产日志（30.3MB）全量统计 + SQLite/进程实测；② 6 组独立沙箱对照实验（真实编译 Go + Node，用 Bash 自报父进程铁证执行方）；③ 逐行核对当前代码</strong>。每个结论都能点进源码。</p>
        </div>
        <div class="ra-time-meta">采集时间：${esc(m.collectedAt)}<br>生产 daemon：v${esc(m.prodDaemonVersion)}（PID ${m.prodPid}，${esc(m.prodBootAt)} 启动）<br>日志窗口：2026-12-23 ～ 2026-12-31（${m.logWindowDays} 天，${m.logBoots} 次启动）</div>
      </div>

      <div class="ra-kpi-grid">${kpis}</div>

      <section class="ra-card ra-overview-matrix">
        <h3 class="ra-sec-title">5 项核实结论速览（点击任意一行进入该专题的全部图表与实验证据）</h3>
        <div class="ra-sum-list">${summaryRows}</div>
      </section>

      <div class="ra-two-col">
        <section class="ra-card">
          <h3 class="ra-sec-title">代码体量分布：Go 后端已比 Node 后端更大</h3>
          <p class="ra-sec-sub">统计口径：排除测试文件、third_party 与契约测试目录。Go 非第三方代码 ${cs.codeGoFiles || m.codeGoFiles} 个文件 / ${(m.codeGoLines).toLocaleString()} 行；Node 后端（electron/）${m.codeNodeFiles} 个文件 / ${(m.codeNodeLines).toLocaleString()} 行。</p>
          <div class="ra-stack-bar ra-stack-lg">
            <div class="ra-stack-seg" style="width:${gPct}%;background:#2f81f7">Go ${(m.codeGoLines / 10000).toFixed(1)} 万行（${gPct}%）</div>
            <div class="ra-stack-seg" style="width:${nPct}%;background:#3fb950">Node ${(m.codeNodeLines / 10000).toFixed(1)} 万行（${nPct}%）</div>
          </div>
          <div class="ra-legend-inline">
            <span><i style="background:#2f81f7"></i>server-go（Go）</span>
            <span><i style="background:#3fb950"></i>electron/（Node 后端 TS，Electron 壳已删）</span>
          </div>
        </section>
        <section class="ra-card">
          <h3 class="ra-sec-title">Go 侧最大的核心模块包（按非测试代码行数 Top 11）</h3>
          <div class="ra-mini-bars">${pkgs}</div>
        </section>
      </div>
    `;
  }

  // ---------------- 单个专题详情渲染 ----------------
  function topicDetailHtml(t, R) {
    const idx = R.topics.findIndex(x => x.id === t.id);
    const num = String(idx + 1).padStart(2, '0');
    const badgeCls = t.badgeType === 'fact' ? 'ra-pill-fact' : 'ra-pill-warn';

    let sections = '';

    // 顶部快速锚点导航
    const anchors = [];
    if (t.diagram) anchors.push(['sec-diagram', '核心流程图']);
    if (t.bars) anchors.push(['sec-bars', '实测数据图表']);
    if (t.pluginChain) anchors.push(['sec-chain', '插件门控影响链']);
    if (t.processTree) anchors.push(['sec-proctree', '本机进程树']);
    if (t.matrix) anchors.push(['sec-matrix', '对比矩阵']);
    if (t.funnel) anchors.push(['sec-funnel', '交还条件漏斗']);
    if (t.table) anchors.push(['sec-table', '逐域对照表']);
    if (t.killSwitches) anchors.push(['sec-killswitch', 'Kill Switch 表']);
    if (t.id === 'tools') anchors.push(['sec-experiments', '6 组沙箱实验明细']);

    sections += `<div class="ra-anchor-bar">
      ${anchors.map(a => `<a href="javascript:void(0)" data-ra-anchor="${a[0]}">${esc(a[1])}</a>`).join('')}
    </div>`;

    // 结论横幅
    sections += `<div class="ra-verdict-card">
      <div class="ra-verdict-head">
        <span class="ra-pill ${badgeCls}">${esc(t.badge)}</span>
        <span class="ra-verdict-topic">专题 ${num} · ${esc(t.shortTitle)}</span>
      </div>
      <div class="ra-verdict-text">${esc(t.verdict)}</div>
      <details class="ra-why-details">
        <summary>之前为什么「未确认」？这次用什么方法突破的？（点击展开）</summary>
        <p>${esc(t.why)}</p>
      </details>
    </div>`;

    if (t.diagram) {
      sections += `<section class="ra-card" id="sec-diagram">
        <h3 class="ra-sec-title">${esc(t.diagram.title)}</h3>
        ${t.diagram.subtitle ? `<p class="ra-sec-sub">${esc(t.diagram.subtitle)}</p>` : ''}
        ${buildFlowSvg(t.diagram, t.id, 'flow-' + t.id)}
      </section>`;
    }

    if (t.bars) sections += barsHtml(t.bars);
    if (t.pluginChain) sections += pluginChainHtml(t.pluginChain, idx);
    if (t.processTree) sections += processTreeHtml(t.processTree);
    if (t.matrix) sections += tableHtml(t.matrix, 'sec-matrix', true);
    if (t.funnel) sections += funnelHtml(t.funnel);
    if (t.table) sections += tableHtml(t.table, 'sec-table', false);
    if (t.killSwitches) sections += tableHtml(t.killSwitches, 'sec-killswitch', false);

    // 实验明细表（只在工具专题里集中展示 6 组沙箱实验，让数据可查）
    if (t.id === 'tools' || t.id === 'idle') {
      const showIdleFocus = t.id === 'idle';
      const cols = showIdleFocus
        ? ['实验场景', '启动环境说明', '启动时 Node 状态', '启动即唤醒', 'Idle / Go 直接组装 turn', '/turn/tool 次数']
        : ['实验场景', '纯文本', 'Read', 'Bash（含父进程自报）', 'Write', 'Grep', 'run_script', '插件工具'];
      let body = '';
      R.experiments.forEach(e => {
        if (showIdleFocus) {
          body += `<tr>
            <td><strong>${esc(e.name)}</strong></td>
            <td>${esc(e.env)}</td>
            <td>${esc(e.bootNode)}</td>
            <td class="ra-mono">${esc(e.bootWakes)} 次</td>
            <td>${esc(e.goIdleTurns)}</td>
            <td class="ra-mono">${esc(e.nodeToolHttp)}</td>
          </tr>`;
        } else {
          const tk = ['plain', 'Read', 'Bash', 'Write', 'Grep', 'run_script', 'pluginTool'];
          body += `<tr><td><strong>${esc(e.name)}</strong></td>${tk.map(k => {
            const v = e.tools[k];
            if (!v) return '<td>—</td>';
            let tone = 'dim';
            if (v.where.startsWith('回退')) tone = 'warn';
            else if (v.where.startsWith('Node')) tone = (k === 'pluginTool' ? 'node' : 'warn');
            else if (v.where.startsWith('Go')) tone = 'go';
            return `<td>${cellHtml({ v: v.where, sub: v.evidence, tone })}</td>`;
          }).join('')}</tr>`;
        }
      });
      sections += `<section class="ra-card" id="sec-experiments">
        <h3 class="ra-sec-title">${showIdleFocus ? '沙箱对照实验总表：Idle Driver 与各路径触发情况（6 组独立沙箱实测）' : '沙箱对照实验完整结果：每一组、每一种工具在哪里执行（Bash 父进程已实测验证）'}</h3>
        <p class="ra-sec-sub">实验隔离方式：每个场景都在 /tmp 下全新的 HOME 与临时 SQLite 库启动仓库当前源码编译的 alma-server，并用仓库已构建 bin/server.mjs 作 Node 子进程；模型请求由本地 mock LLM 按脚本精确返回指定 ToolCall。生产环境（端口 23001）与真实数据库完全未被触碰。</p>
        <div class="ra-table-wrap"><table class="ra-table ${showIdleFocus ? '' : 'is-matrix'}"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>
      </section>`;
    }

    // 边界与注意事项
    if (t.caveats && t.caveats.length) {
      sections += `<section class="ra-card ra-caveat-card" id="sec-caveats">
        <h3 class="ra-sec-title">边界条件与容易误读的地方（重要）</h3>
        <ul class="ra-caveat-list">${t.caveats.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
      </section>`;
    }

    // 代码引用总表
    sections += `<section class="ra-card" id="sec-refs">
      <h3 class="ra-sec-title">本专题核心源码证据（共 ${t.refs.length} 处，点击复制路径或点 ↗ 在 VS Code 打开）</h3>
      <div class="ra-ref-grid">${t.refs.map(refHtml).join('')}</div>
    </section>`;

    return sections;
  }

  function renderInto(container, topicId, opts) {
    const R = window.RUNTIME_AUDIT;
    if (!R || !container) return;

    const validTopic = R.topics.find(t => t.id === topicId) || null;
    // 如果 topicId 为空或 'all' 显示总览；默认展示总览还是第一个？提供「总览」+ 5 个专题按钮
    currentTopicId = validTopic ? validTopic.id : 'all';

    const navBtns = [
      `<button type="button" class="ra-topic-tab ${currentTopicId === 'all' ? 'active' : ''}" data-ra-topic="all">
        <span class="ra-tab-num">★</span>
        <span class="ra-tab-text">全局总览与速览图</span>
      </button>`
    ].concat(R.topics.map((t, i) => `<button type="button" class="ra-topic-tab ${currentTopicId === t.id ? 'active' : ''}" data-ra-topic="${esc(t.id)}">
      <span class="ra-tab-num">${i + 1}</span>
      <span class="ra-tab-text"><strong>${esc(t.shortTitle)}</strong><small>${esc(t.badge)}</small></span>
    </button>`)).join('');

    const bodyHtml = currentTopicId === 'all' ? overviewHtml(R) : topicDetailHtml(validTopic, R);

    container.innerHTML = `
      <div class="ra-root">
        <div class="ra-topic-nav">${navBtns}</div>
        <div class="ra-topic-content">${bodyHtml}</div>
      </div>
    `;

    selectedNodeKey = null;
    updateHashForTopic(currentTopicId, !!(opts && opts.fromHash));
  }

  function updateHashForTopic(topicId, fromHash) {
    try {
      if (location.hash && location.hash.indexOf('scenario=') >= 0) return;
      if (fromHash) return; // 初始化来自 URL hash 时不回写（避免改写成默认 topic）
      const params = new URLSearchParams();
      params.set('view', 'unknowns');
      params.set('topic', topicId || 'all');
      history.replaceState(null, '', '#' + params.toString());
    } catch (_) {}
  }

  function bindEvents() {
    if (bound) return;
    bound = true;

    window.addEventListener('hashchange', () => {
      const h = location.hash || '';
      if (h.indexOf('view=unknowns') >= 0 && !document.getElementById('view-unknowns').hidden) {
        const m = h.match(/topic=([^&]+)/);
        const tid = m ? decodeURIComponent(m[1]) : 'all';
        const active = document.querySelector('.ra-topic-tab.active');
        const cur = active ? active.getAttribute('data-ra-topic') : '';
        if (cur !== tid) renderInto(document.getElementById('unknown-list'), tid);
      }
    });

    document.addEventListener('click', e => {
      // 专题切换
      const tab = e.target.closest('[data-ra-topic]');
      if (tab) {
        e.preventDefault();
        const tid = tab.getAttribute('data-ra-topic');
        const c = document.getElementById('unknown-list');
        renderInto(c, tid);
        const top = document.querySelector('.ra-topic-nav');
        if (top) top.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      // KPI / 速览行跳转专题
      const goto = e.target.closest('[data-ra-goto]');
      if (goto) {
        e.preventDefault();
        const tid = goto.getAttribute('data-ra-goto');
        const c = document.getElementById('unknown-list');
        renderInto(c, tid);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(() => {
          const m = document.querySelector('.subview.single:not([hidden])');
          if (m) m.scrollTop = 0;
        }, 30);
        return;
      }

      // 专题内锚点平滑滚动（容器滚动时 scrollIntoView 也有效，但限定在最近 .ra-topic-content 内偏移更稳）
      const anchor = e.target.closest('[data-ra-anchor]');
      if (anchor) {
        e.preventDefault();
        const id = anchor.getAttribute('data-ra-anchor');
        const el = document.getElementById(id);
        const scrollParent = document.getElementById('view-unknowns');
        if (el && scrollParent) {
          const topOffset = el.getBoundingClientRect().top - scrollParent.getBoundingClientRect().top + scrollParent.scrollTop - 14;
          scrollParent.scrollTo({ top: Math.max(0, topOffset), behavior: 'smooth' });
        }
        return;
      }

      // SVG 节点点击：展示其 ref
      const svgNode = e.target.closest('[data-audit-svg-node]');
      if (svgNode) {
        const key = svgNode.getAttribute('data-audit-svg-node');
        const sep = key.indexOf(':');
        const prefix = key.slice(0, sep);
        const nodeId = key.slice(sep + 1);
        const box = document.getElementById('refbox-' + prefix);
        if (box) {
          // 找到对应 ref
          let found = null;
          for (const t of window.RUNTIME_AUDIT.topics) {
            if (t.diagram && key.startsWith('flow-' + t.id + ':')) {
              const n = (t.diagram.nodes || []).find(n => n.id === nodeId);
              if (n && n.ref) found = n.ref;
            }
          }
          if (found) {
            box.hidden = false;
            box.innerHTML = `<div class="ra-node-ref-title">模块代码定位：<strong>${esc(nodeId)}</strong></div>${refHtml(found)}`;
          }
        }
        // 高亮当前选中框
        const svg = svgNode.closest('svg');
        if (svg) svg.querySelectorAll('.ra-node.is-selected-svg').forEach(el => el.classList.remove('is-selected-svg'));
        svgNode.classList.add('is-selected-svg');
        return;
      }

      // 复制引用
      const cp = e.target.closest('[data-audit-copy]');
      if (cp) {
        const text = cp.getAttribute('data-audit-copy');
        const loc = cp.querySelector('.ra-ref-loc');
        const orig = loc ? loc.textContent : '';
        const done = () => {
          if (loc) {
            loc.textContent = '✓ 已复制';
            setTimeout(() => { loc.textContent = orig; }, 1200);
          }
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
        } else {
          fallbackCopy(text, done);
        }
      }
    });
  }

  function fallbackCopy(text, cb) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      if (cb) cb();
    } catch (_) {}
  }

  window.AlmaAuditView = {
    render(container, topicId) {
      bindEvents();
      renderInto(container, topicId);
    },
    renderDefault(container) {
      bindEvents();
      let initial = currentTopicId || 'all';
      try {
        if (location.hash && location.hash.indexOf('view=unknowns') >= 0) {
          const m = location.hash.match(/topic=([^&]+)/);
          if (m) initial = decodeURIComponent(m[1]);
        }
      } catch (_) {}
      renderInto(container, initial, { fromHash: location.hash.indexOf('view=unknowns') >= 0 });
    },
    initFromHashIfNeeded() {
      const h = location.hash || '';
      if (h.indexOf('view=unknowns') >= 0) {
        const m = h.match(/topic=([^&]+)/);
        const tid = m ? decodeURIComponent(m[1]) : 'all';
        // 切换顶部视图并渲染对应专题
        const appBtn = document.querySelector('.view-tab[data-view="unknowns"]');
        if (appBtn) appBtn.click();
        setTimeout(() => {
          const c = document.getElementById('unknown-list');
          if (c) renderInto(c, tid);
        }, 50);
        return true;
      }
      return false;
    }
  };
})();
