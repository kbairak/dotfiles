/*
 * deck.js: renders a /how-it-works walkthrough as an animated deck.
 *
 * Data comes from js/deck-data.js (window.DECK_FLOW). Each step carries the doc's diagram and
 * database blocks VERBATIM; this file parses them:
 *   - ASCII interaction diagrams  → boxes and arrows (layout taken from the final step's diagram,
 *     so boxes never jump; new arrows per step animate in order)
 *   - markdown tables, plain or diff → styled tables with new rows / changed cells highlighted
 *
 * Pure functions (parseDiagram, parseMdBlock) work without a DOM so scripts/check.mjs can reuse them.
 */
window.Deck = (() => {
  const CW = 1920, CH = 1080;   // logical canvas, scaled to fit the window
  const HINT_STRIP = 48;        // px kept free at the bottom for the nav hint + counter
  const ARROW_MS = 550;         // stagger between the arrows of one step

  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  // Minimal inline markdown for text taken from the doc: `code`, **bold**.
  const inline = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');

  // ════════════════════════════════════════════
  //  Markdown tables (verbatim doc blocks; diff markers allowed)
  // ════════════════════════════════════════════
  function parseMdBlock(text) {
    const lines = String(text).replace(/\s+$/, '').split('\n');
    const diff = lines.some(l => /^[+\- ]\|/.test(l) && !/^\|/.test(l));
    let title = '';
    const rows = [];
    for (const raw of lines) {
      const mark = diff ? raw[0] : ' ';
      const l = diff ? raw.slice(1) : raw;
      if (!l.trim().startsWith('|')) { if (l.trim()) title = l.trim(); continue; }
      const cells = l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      if (cells.every(c => /^:?-+:?$/.test(c))) continue; // separator row
      rows.push({ mark: mark === '+' || mark === '-' ? mark : ' ', cells });
    }
    const header = rows.shift();
    return { title, diff, header: header ? header.cells : [], rows };
  }

  function titleHTML(title) {
    const m = title.match(/^`([^`]+)`\s+service,\s+`([^`]+)`\s+table:?$/);
    if (m) return `<span class="tt-svc">${esc(m[1])}</span><span class="tt-table">${esc(m[2])}</span>`;
    return inline(title.replace(/:$/, ''));
  }

  const cellHTML = v => (v === 'NULL' ? '<span class="null">NULL</span>' : inline(v));

  // Keys of a block's changed rows: the first cell of every '+'/'-' row of a diff block, or of
  // every row of a plain block (a first appearance). A '-'/'+' pair shares one key.
  function changedKeys(text) {
    const t = parseMdBlock(text);
    return [...new Set((t.diff ? t.rows.filter(r => r.mark !== ' ') : t.rows).map(r => r.cells[0]))];
  }

  // fresh: a plain (non-diff) block inside a step = first appearance → every row is new.
  // show: Set of changed-row keys to render (null: all); unchanged context rows always render.
  // settled: keys revealed by an earlier arrow of the same step: highlighted, but not re-animated.
  function renderMdBlock(text, { fresh = false, show = null, settled = null } = {}) {
    const t = parseMdBlock(text);
    const minus = new Map(t.rows.filter(r => r.mark === '-').map(r => [r.cells[0], r.cells]));
    const plusKeys = new Set(t.rows.filter(r => r.mark === '+').map(r => r.cells[0]));
    let i = 0;
    // Stagger new rows, but keep the whole table under ~0.6s even with 20+ rows.
    const newCount = t.rows.filter(r => (r.mark === '+' && !minus.has(r.cells[0])) || (fresh && !t.diff && r.mark === ' ')).length;
    const stagger = Math.min(45, Math.round(600 / Math.max(1, newCount)));
    const body = t.rows.map(r => {
      const isChange = t.diff ? r.mark !== ' ' : true;
      if (show && isChange && !show.has(r.cells[0])) return ''; // not revealed yet
      if (r.mark === '-' && plusKeys.has(r.cells[0])) return ''; // shown as the changed '+' row
      let cls = settled && isChange && settled.has(r.cells[0]) ? 'settled ' : '', changed = new Set();
      if (r.mark === '-') cls += 'r-removed';
      else if (r.mark === '+') {
        const prev = minus.get(r.cells[0]);
        if (prev) r.cells.forEach((c, k) => { if (c !== prev[k]) changed.add(k); });
        else cls += 'r-new';
      } else if (fresh && !t.diff) cls += 'r-new';
      const style = cls.endsWith('r-new') ? ` style="--i:${i++};--stg:${stagger}ms"` : '';
      return `<tr class="${cls}"${style}>${r.cells.map((c, k) => `<td class="${changed.has(k) ? 'c-chg' : ''}">${cellHTML(c)}</td>`).join('')}</tr>`;
    }).join('');
    return `<div class="dk-table">${t.title ? `<div class="dk-table-title">${titleHTML(t.title)}</div>` : ''}`
      + `<table class="sc-table"><thead><tr>${t.header.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  // ════════════════════════════════════════════
  //  ASCII interaction diagrams
  //    a -> b            arrow            a -(label)-> b   labelled arrow
  //    a -+-> b          fan-out start    +-> c            branch from the '+' above it
  //    |                 trunk: the fan-out continues past a branch's own sub-branches (skipped)
  //    ... b …  /  … b -> c               continuation of b on a new line
  //    a line starting with a name        independent trigger (cron, webhook root)
  //    a <- b   a -+<- b   +<- b            read: a fetches data from b (arrowhead points at a)
  // ════════════════════════════════════════════
  const ARROW_PLAIN = /^-(?:\(([^)]*)\)-)?>$/;      // ->      -(label)->
  const ARROW_FAN = /^-\+-(?:\(([^)]*)\)-)?>$/;     // -+->    -+-(label)->
  const ARROW_BRANCH = /^\+-(?:\(([^)]*)\)-)?>$/;   // +->     +-(label)->
  const READ_PLAIN = /^<-(?:\(([^)]*)\)-)?$/;        // <-      <-(label)-
  const READ_FAN = /^-\+<-(?:\(([^)]*)\)-)?$/;      // -+<-    -+<-(label)-
  const READ_BRANCH = /^\+<-(?:\(([^)]*)\)-)?$/;    // +<-     +<-(label)-

  function parseDiagram(text) {
    const lines = String(text || '').replace(/\s+$/, '').split('\n');
    const nodes = [], edges = [], warnings = [], rootRows = [];
    const branchAt = new Map(); // char column of a '+' → node that fans out there
    const cuts = [];            // nodes followed by '…'
    const rootCount = {};
    let row = 0;
    lines.forEach((line, li) => {
      if (!line.trim()) return;
      const toks = [...line.matchAll(/\S+/g)].map(m => ({ t: m[0], i: m.index }));
      let prev = null, pending = null, contNext = false, first = true;
      for (const { t, i } of toks) {
        let m;
        if (t === '|') continue; // trunk: carries a fan-out past a branch's sub-branches, not a box
        if (t === '…' || t === '...') {
          if (first) contNext = true; else if (prev) cuts.push(prev);
          first = false; continue;
        }
        const read = READ_FAN.test(t) || READ_BRANCH.test(t) || READ_PLAIN.test(t);
        if ((m = t.match(ARROW_FAN) || t.match(READ_FAN))) {
          if (!prev) warnings.push(`line ${li + 1}: "${t}" without a box before it`);
          branchAt.set(i + 1, prev); pending = { from: prev, label: m[1], read }; first = false; continue;
        }
        if ((m = t.match(ARROW_BRANCH) || t.match(READ_BRANCH))) {
          const src = branchAt.get(i);
          if (!src) warnings.push(`line ${li + 1}: "+" at column ${i} has no "-+" above it`);
          pending = { from: src, label: m[1], read }; first = false; continue;
        }
        if ((m = t.match(ARROW_PLAIN) || t.match(READ_PLAIN))) {
          if (!prev) warnings.push(`line ${li + 1}: "${t}" without a box before it`);
          pending = { from: prev, label: m[1], read }; first = false; continue;
        }
        if (/^[-+]/.test(t) || t.includes('->')) warnings.push(`line ${li + 1}: unrecognised arrow "${t}"`);
        let node;
        if (contNext) {
          const target = [...cuts].reverse().find(n => n.label === t);
          if (!target) warnings.push(`line ${li + 1}: "… ${t}" does not continue any "${t} …"`);
          node = { label: t, row, col: 0, key: `${target ? target.key : t}…`, cont: target ? target.key : null };
          contNext = false;
        } else if (pending && pending.from) {
          const p = pending.from;
          p.kids = p.kids || {};
          const idx = p.kids[t] = (p.kids[t] ?? -1) + 1;
          node = { label: t, row, col: p.col + 1, key: `${p.key}>${t}#${idx}` };
          edges.push({ from: p.key, to: node.key, label: pending.label || null, fromLabel: p.label, toLabel: t, read: !!pending.read });
        } else {
          if (!first) warnings.push(`line ${li + 1}: "${t}" has no arrow before it`);
          const idx = rootCount[t] = (rootCount[t] ?? -1) + 1;
          node = { label: t, row, col: 0, key: `${t}#${idx}` };
          if (row > 0) rootRows.push(row);
        }
        nodes.push(node); prev = node; pending = null; first = false;
      }
      row++;
    });
    nodes.forEach(n => delete n.kids);
    return { nodes, edges, rows: row, rootRows, warnings };
  }

  // The markdown wraps wide chains with "X …" / "… X" to stay readable as text. The canvas is much
  // wider, so the deck joins each continuation back onto the box it continues: the "… X" box
  // disappears and its arrows start from the original X. Keys of all other boxes are unchanged.
  function joinContinuations(p) {
    const contTo = new Map(p.nodes.filter(n => n.cont).map(n => [n.key, n.cont]));
    if (!contTo.size) return p;
    return {
      ...p,
      nodes: p.nodes.filter(n => !contTo.has(n.key)),
      edges: p.edges.map(e => (contTo.has(e.from) ? { ...e, from: contTo.get(e.from) } : e)),
    };
  }

  // "A" for a sub-flow step id such as "A5"; '' for plain numbered steps.
  const subflowOf = id => (String(id || '').match(/^([A-Za-z]+)\d/) || [])[1] || '';

  // Lays boxes out from the arrows alone (no ASCII columns): roots in source order, depth first,
  // the first child stays on its parent's row, every further child takes the next free row.
  // Without continuations this reproduces the ASCII layout exactly.
  function layoutFromEdges(p) {
    const kids = new Map(), hasParent = new Set();
    p.edges.forEach(e => {
      if (!kids.has(e.from)) kids.set(e.from, []);
      kids.get(e.from).push(e.to);
      hasParent.add(e.to);
    });
    const pos = new Map(), rootRows = [];
    let next = 0;
    const place = (key, row, col) => {
      pos.set(key, { row, col });
      (kids.get(key) || []).forEach((k, i) => place(k, i === 0 ? row : next++, col + 1));
    };
    p.nodes.filter(n => !hasParent.has(n.key)).forEach(r => {
      const row = next++;
      if (row > 0) rootRows.push(row);
      place(r.key, row, 0);
    });
    return { pos, rows: next, rootRows };
  }

  // ════════════════════════════════════════════
  //  Canvas scaling
  // ════════════════════════════════════════════
  const canvases = [];
  function fit() {
    const avail = innerHeight - HINT_STRIP;
    const s = Math.min(innerWidth / CW, avail / CH);
    const x = (innerWidth - CW * s) / 2, y = (avail - CH * s) / 2;
    canvases.forEach(cv => { cv.style.transform = `translate(${x}px, ${y}px) scale(${s})`; });
  }
  function makeCanvas(slide, html) {
    const cv = document.createElement('div');
    cv.className = 'canvas';
    cv.innerHTML = html;
    slide.appendChild(cv);
    canvases.push(cv);
    fit();
    return cv;
  }
  function swapHTML(el, html, animate) {
    el.classList.toggle('anim', !!animate);
    el.innerHTML = html;
  }

  // ════════════════════════════════════════════
  //  Flow model (built once from DECK_FLOW)
  // ════════════════════════════════════════════
  let model = null, baseModel = null; // model = the one in use; story slides swap their own in
  function buildModel() {
    const F = window.DECK_FLOW;
    if (!F) throw new Error('DECK_FLOW missing: write js/deck-data.js');
    const steps = F.steps;
    let parsed = steps.map((st, n) => {
      const p = parseDiagram(st.diagram || '');
      p.warnings.forEach(w => console.warn(`step ${n} diagram: ${w}`));
      return p;
    });
    // Sub-flows (step ids A1…, B1…) restart the diagram: B's boxes are new even when they repeat
    // A's chain, so every box key gets its sub-flow letter.
    parsed = parsed.map((p, n) => {
      const sub = subflowOf(steps[n] && steps[n].id);
      if (!sub) return p;
      const pk = k => `${sub}:${k}`;
      return {
        ...p,
        nodes: p.nodes.map(nd => ({ ...nd, key: pk(nd.key), cont: nd.cont ? pk(nd.cont) : nd.cont })),
        edges: p.edges.map(e => ({ ...e, from: pk(e.from), to: pk(e.to) })),
      };
    });
    const longest = Math.max(4, ...parsed.flatMap(p => p.nodes.map(n => n.label.length)));
    const nw = Math.max(116, Math.ceil(longest * 7.3 + 22));
    const gapX = 56;

    // Final layout: every box keeps the position it has in the last diagram.
    let last = parsed[parsed.length - 1];
    let pos = new Map(last.nodes.map(n => [n.key, n]));
    let rootRows = last.rootRows, rows = last.rows;
    // Join "X …" / "… X" continuations onto one row when the result still fits the canvas with
    // readable gaps. Set DECK_FLOW.joinContinuations = false to keep the markdown's wrapping.
    if (F.joinContinuations !== false && last.nodes.some(n => n.cont)) {
      const joined = parsed.map(joinContinuations);
      const lay = layoutFromEdges(joined[joined.length - 1]);
      const joinedMaxCol = Math.max(0, ...[...lay.pos.values()].map(p => p.col));
      if (joinedMaxCol * (nw + 16) + nw <= 1840) {
        parsed = joined;
        last = joined[joined.length - 1];
        pos = lay.pos; rootRows = lay.rootRows; rows = lay.rows;
      } else {
        console.warn('diagram too wide to join continuations; keeping the markdown wrapping');
      }
    }

    const maxCol = Math.max(0, ...parsed.flatMap(p => p.nodes.map(n => (pos.get(n.key) || n).col)));
    let pitchX = nw + gapX;
    if (maxCol * pitchX + nw > 1840) pitchX = (1840 - nw) / Math.max(1, maxCol);
    const L = { nw, nh: 22, pitchX, pitchY: 30, top: 3, gap: 8, rootRows, rows };
    return { F, steps, parsed, pos, L, last: steps.length - 1 };
  }

  // Stories: <section data-flow data-story="S-T"> draws only what the story adds. Arrows that
  // already existed at step S-1 are dropped (with boxes nobody in the story touches), and boxes are
  // laid out from step T, so every flow slide of the same story keeps the same positions.
  // Context: when the story grows a line that already existed (e.g. a second run of the same cron),
  // that whole line is kept, from step S-1 on, so new arrows never hang in the air.
  const storyModels = new Map();
  function storyModel(base, S, T) {
    const id = `${S}-${T}`;
    if (storyModels.has(id)) return storyModels.get(id);
    const before = (base.parsed[S - 1] || { edges: [] }).edges;
    const baseline = new Set(before.map(e => e.to));
    const end = base.parsed[Math.min(T, base.parsed.length - 1)];
    const parent = new Map(end.edges.map(e => [e.to, e.from]));
    const rootOf = key => { let k = key; while (parent.has(k)) k = parent.get(k); return k; };
    const storyRoots = new Set(end.edges.filter(e => !baseline.has(e.to)).map(e => rootOf(e.from)));
    const context = new Set(before.filter(e => storyRoots.has(rootOf(e.from))).map(e => e.to));
    const parsed = base.parsed.map((p, n) => {
      const edges = n < S - 1 ? [] : p.edges.filter(e => (n >= S && !baseline.has(e.to)) || context.has(e.to));
      const keep = new Set(edges.flatMap(e => [e.from, e.to]));
      return { ...p, nodes: p.nodes.filter(nd => keep.has(nd.key)), edges };
    });
    const lay = layoutFromEdges(parsed[Math.min(T, parsed.length - 1)]);
    // The story's own layout can be wider than the deck-wide one (which comes from the last step):
    // recompute the column pitch so the story's widest row still fits the canvas.
    const maxCol = Math.max(0, ...[...lay.pos.values()].map(q => q.col));
    let pitchX = base.L.nw + 56;
    if (maxCol * pitchX + base.L.nw > 1840) pitchX = (1840 - base.L.nw) / Math.max(1, maxCol);
    const L = { ...base.L, pitchX, rootRows: lay.rootRows, rows: lay.rows };
    const m = { ...base, parsed, pos: lay.pos, L };
    storyModels.set(id, m);
    return m;
  }

  const kindOf = label => {
    const k = (model.F.kinds || {})[label];
    if (k) return k;
    if (label === 'db') return 'store';
    return 'svc';
  };
  const isAsync = (fromLabel, toLabel) => {
    const list = model.F.async || [];
    if (list.includes(`${fromLabel}->${toLabel}`)) return true;
    if ((model.F.sync || []).includes(`${fromLabel}->${toLabel}`)) return false;
    return kindOf(fromLabel) === 'ext'; // a provider calling us back = webhook
  };

  // ════════════════════════════════════════════
  //  Diagram rendering
  // ════════════════════════════════════════════
  function geom(n) {
    const L = model.L, p = model.pos.get(n.key) || n;
    const gaps = L.rootRows.filter(r => p.row >= r).length;
    return { cx: L.nw / 2 + p.col * L.pitchX, cy: L.top + L.nh / 2 + p.row * L.pitchY + gaps * L.gap };
  }
  // Height of the diagram area up to (and including) layout row `maxRow`.
  function diagramHeight(maxRow) {
    const L = model.L;
    return L.top + maxRow * L.pitchY + L.rootRows.filter(r => r <= maxRow).length * L.gap + L.nh + 4;
  }
  // Last layout row any box occupies at step n (a flow slide only needs room for what it shows).
  const maxRowAt = n => Math.max(0, ...model.parsed[n].nodes.map(nd => (model.pos.get(nd.key) || nd).row));
  // read = true: the same route drawn from b back to a, so the arrowhead (and the dot) end at a.
  function edgePath(a, b, read = false) {
    const L = model.L, A = geom(a), B = geom(b);
    const x1 = A.cx + L.nw / 2, y1 = A.cy, x2 = B.cx - L.nw / 2 - 1, y2 = B.cy;
    if (Math.abs(y1 - y2) < 0.5) {
      return read ? { d: `M${x2 + 1},${y2} H${x1 + 1}`, lx: (x1 + x2) / 2, ly: y1 }
        : { d: `M${x1},${y1} H${x2}`, lx: (x1 + x2) / 2, ly: y1 };
    }
    const xm = x1 + 12, r = 6, dir = y2 > y1 ? 1 : -1;
    if (read) {
      return {
        d: `M${x2 + 1},${y2} H${xm + r} Q${xm},${y2} ${xm},${y2 - r * dir} V${y1 + r * dir} Q${xm},${y1} ${xm - r},${y1} H${x1 + 1}`,
        lx: (xm + x2) / 2 + 2, ly: y2,
      };
    }
    return {
      d: `M${x1},${y1} H${xm - r} Q${xm},${y1} ${xm},${y1 + r * dir} V${y2 - r * dir} Q${xm},${y2} ${xm + r},${y2} H${x2}`,
      lx: (xm + x2) / 2 + 2, ly: y2,
    };
  }

  function newEdges(n) {
    if (n <= 0) return [];
    const before = new Set(model.parsed[n - 1].edges.map(e => e.to));
    return model.parsed[n].edges.filter(e => !before.has(e.to));
  }

  // Arrow frames: with DECK_FLOW.arrowPerStep (default true) a step that adds several arrows is
  // revealed one arrow per click. framesOf(n) = how many clicks step n takes (at least 1).
  const framesOf = n => (model.F.arrowPerStep === false ? 1 : Math.max(1, newEdges(n).length));

  // Per-arrow reveal: step.reveal = [{ rows: ['T:key' | 'T:*'], say: [bullet index] }, …], one
  // entry per new arrow in draw order. Table T's row `key` (its first cell) and summary bullet i
  // appear with the arrow that lists them; rows and bullets no entry lists show from the first
  // arrow. revealAt(n, k) = what is visible after k arrows (null: the step has no reveal).
  const hasReveal = n => Array.isArray(model.steps[n].reveal) && model.steps[n].reveal.length > 0;
  function revealAt(n, k) {
    if (!hasReveal(n) || k == null) return null;
    const st = model.steps[n], rv = st.reveal;
    const all = (st.tables || []).flatMap((b, i) => changedKeys(b).map(key => `${i}:${key}`));
    const expand = refs => (refs || []).flatMap(r => {
      const c = String(r).indexOf(':'), t = String(r).slice(0, c), key = String(r).slice(c + 1);
      return key === '*' ? all.filter(x => x.startsWith(`${t}:`)) : [`${t}:${key}`];
    });
    const rowsListed = new Set(rv.flatMap(f => expand(f.rows)));
    const sayListed = new Set(rv.flatMap(f => f.say || []));
    const rowsUpTo = j => new Set([...all.filter(x => !rowsListed.has(x)), ...rv.slice(0, j).flatMap(f => expand(f.rows))]);
    const sayUpTo = j => new Set([...(st.summary || []).map((_, i) => i).filter(i => !sayListed.has(i)),
      ...rv.slice(0, j).flatMap(f => f.say || [])]);
    return {
      rows: rowsUpTo(k), rowsBefore: k > 1 ? rowsUpTo(k - 1) : new Set(),
      say: sayUpTo(k), sayBefore: k > 1 ? sayUpTo(k - 1) : new Set(),
    };
  }

  // What step n shows after its first k new arrows (k = null: everything). A new box stays hidden
  // until an arrow reaches it; a new root (a line's first box) appears with its first arrow.
  function visibleAt(n, k) {
    const P = model.parsed[n], fresh = newEdges(n);
    if (k == null || k >= fresh.length) return { nodes: P.nodes, edges: P.edges, fresh };
    const hiddenEdges = new Set(fresh.slice(k).map(e => e.to));
    const shownFrom = new Set(fresh.slice(0, k).map(e => e.from));
    const prevKeys = n > 0 ? new Set(model.parsed[n - 1].nodes.map(nd => nd.key)) : new Set();
    const hasIn = new Set(P.edges.map(e => e.to));
    const nodes = P.nodes.filter(nd => prevKeys.has(nd.key)
      || (hasIn.has(nd.key) ? !hiddenEdges.has(nd.key) : shownFrom.has(nd.key)));
    return { nodes, edges: P.edges.filter(e => !hiddenEdges.has(e.to)), fresh: fresh.slice(0, k) };
  }

  // k = arrows of step n revealed so far (null: all). With k set, only the k-th arrow animates;
  // the step's earlier arrows stay highlighted.
  function diagramSVG(n, animate, uid, highlight, maxRow, k = null) {
    const L = model.L, H = diagramHeight(maxRow);
    const P = visibleAt(n, k);
    const byKey = new Map(P.nodes.map(nd => [nd.key, nd]));
    const fresh = highlight ? P.fresh : [];
    const moving = !animate ? [] : (k == null ? fresh : fresh.slice(-1));
    const curSet = new Set(fresh.map(e => e.to));
    const freshIdx = new Map(moving.map((e, i) => [e.to, i]));
    const prevKeys = new Set((k != null && k > 1 ? visibleAt(n, k - 1).nodes
      : n > 0 ? model.parsed[n - 1].nodes : []).map(nd => nd.key));
    const hot = new Set(fresh.flatMap(e => [e.from, e.to]));
    for (const k of [...hot]) { const nd = byKey.get(k); if (nd && nd.cont) hot.add(nd.cont); }

    const marker = (id, color) => `<marker id="${uid}-${id}" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="${color}"/></marker>`;
    let out = `<svg class="dg" viewBox="0 0 1840 ${H}" width="1840" height="${H}"><defs>${marker('c', '#7d8590')}${marker('h', '#58a6ff')}</defs>`;

    P.edges.forEach((e, k) => {
      const a = byKey.get(e.from), b = byKey.get(e.to);
      const p = edgePath(a, b, e.read);
      const i = freshIdx.get(e.to), isCur = curSet.has(e.to), anim = i !== undefined;
      const delay = (i || 0) * ARROW_MS;
      const cls = ['edge', isAsync(e.fromLabel, e.toLabel) ? 'async' : 'call', isCur ? 'cur' : '', anim ? 'anim' : ''].join(' ');
      out += `<g class="${cls}" style="--d:${delay}ms">`;
      if (anim) out += `<mask id="${uid}-mk${k}" maskUnits="userSpaceOnUse" x="0" y="0" width="1840" height="${H}"><path d="${p.d}" class="draw" pathLength="1"/></mask>`;
      out += `<path d="${p.d}" class="line" marker-end="url(#${uid}-${isCur ? 'h' : 'c'})"${anim ? ` mask="url(#${uid}-mk${k})"` : ''}/>`;
      if (e.label) {
        const w = Math.max(24, e.label.length * 7 + 10);
        out += `<g class="lbl"><rect x="${p.lx - w / 2}" y="${p.ly - 8}" width="${w}" height="16" rx="8"/><text x="${p.lx}" y="${p.ly + 4}">${esc(e.label)}</text></g>`;
      }
      if (anim) out += `<circle r="4" class="dot" data-delay="${delay}"><animateMotion dur="0.5s" begin="indefinite" fill="freeze" path="${p.d}"/></circle>`;
      out += '</g>';
    });

    for (const nd of P.nodes) {
      const g = geom(nd);
      const isNew = animate && !prevKeys.has(nd.key);
      const i = freshIdx.get(nd.key);
      const delay = i !== undefined ? i * ARROW_MS + 420 : 0;
      const cls = ['node', `k-${kindOf(nd.label)}`, hot.has(nd.key) ? 'hot' : '', isNew ? 'pop' : ''].join(' ');
      out += `<g transform="translate(${g.cx - L.nw / 2},${g.cy - L.nh / 2})"><g class="${cls}" style="--d:${delay}ms">`
        + `<rect width="${L.nw}" height="${L.nh}" rx="5"/><text x="${L.nw / 2}" y="${L.nh / 2 + 4}">${esc(nd.label)}</text></g></g>`;
      if (nd.cont && byKey.has(nd.cont)) {
        const a = geom(byKey.get(nd.cont)), pop = isNew ? ' pop' : '';
        out += `<text class="cont${pop}" x="${a.cx + L.nw / 2 + 5}" y="${a.cy + 5}">…</text>`
          + `<text class="cont${pop}" x="${g.cx - L.nw / 2 - 19}" y="${g.cy + 5}">…</text>`;
      }
    }
    return out + '</svg>';
  }

  // ════════════════════════════════════════════
  //  Step text
  // ════════════════════════════════════════════
  // The document's step id: "A5" when it groups steps into sub-flows, otherwise the number.
  const stepId = n => (model.steps[n] && model.steps[n].id) || String(n);
  const clockOf = st => st.clock || ((st.title || '').match(/^\(([^)]*)\)/) || [])[1] || '';
  function clockAt(n) {
    for (let i = n; i >= 0; i--) { const c = clockOf(model.steps[i]); if (c) return c; }
    return model.F.startClock || '';
  }

  function explainHTML(n, resume, k = null) {
    const st = model.steps[n];
    const R = resume ? null : revealAt(n, k);
    const fresh = resume ? [] : R ? newEdges(n).slice(k - 1, k) : newEdges(n);
    let kicker = '';
    if (resume) kicker = '<span class="fx-via">recap</span>';
    else if (fresh.length) {
      kicker = fresh.slice(0, 3).map(e => `<span class="fx-node">${esc(e.fromLabel)}</span><span class="fx-arrow">${e.read ? '←' : isAsync(e.fromLabel, e.toLabel) ? '⇢' : '→'}</span><span class="fx-node">${esc(e.toLabel)}</span>`).join('<span class="fx-sep">·</span>')
        + (fresh.length > 3 ? `<span class="fx-via">+${fresh.length - 3} more</span>` : '');
    } else if (n === 0) kicker = '<span class="fx-via">starting point</span>';
    const label = n === 0 || resume ? '' : `<span class="fx-num">Step ${stepId(n)}</span>`;
    const title = resume ? resume.title : st.title;
    const items = resume ? resume.summary : (st.summary || []);
    const shown = items.map((x, i) => ({ x, i })).filter(({ i }) => !R || R.say.has(i));
    const li = ({ x, i }) => `<li${R && !R.sayBefore.has(i) ? ' class="li-new"' : ''}>${x}</li>`;
    const body = items.length ? (shown.length ? `<ul>${shown.map(li).join('')}</ul>` : '') : '<p class="fx-todo">(no summary yet)</p>';
    if (R) kicker += `<span class="fx-via">arrow ${k}/${framesOf(n)}</span>`;
    return `<div class="fx-card"><div class="fx-kicker">${kicker}<span class="fx-step">${n === 0 ? 'start' : model.steps[n].id ? `step ${stepId(n)}` : `step ${n} / ${model.last}`}</span></div>`
      + `<div class="fx-title">${label}${inline(title || '')}</div><div class="fx-body">${body}</div></div>`;
  }

  function defaultResume(from) {
    const titles = model.steps.slice(1, from + 1).map((s, i) => `${s.id || i + 1}. ${inline(s.title)}`);
    return { title: 'Where we are', summary: titles.slice(-5) };
  }

  function tablesHTML(n, highlight, k = null) {
    const st = model.steps[n];
    const blocks = st.tables || [];
    if (!blocks.length) return `<div class="dk-none">${n === 0 ? 'No tables yet' : 'No database changes'}</div>`;
    const R = revealAt(n, k);
    if (!R) return blocks.map(b => renderMdBlock(b, { fresh: highlight && n > 0 })).join('');
    const html = blocks.map((b, i) => {
      const keys = changedKeys(b);
      const show = new Set(keys.filter(key => R.rows.has(`${i}:${key}`)));
      if (keys.length && !show.size) return ''; // the table appears with its first revealed row
      const settled = new Set(keys.filter(key => R.rowsBefore.has(`${i}:${key}`)));
      return renderMdBlock(b, { fresh: highlight && n > 0, show, settled });
    }).join('');
    return html || '<div class="dk-none">No database changes yet</div>';
  }

  // ════════════════════════════════════════════
  //  Flow slide controller
  //  <section class="slide canvas-slide" data-flow data-from="0" data-to="5">
  //  data-from > 0 = continuation slide: it opens on step `from` as a recap (no highlights).
  // ════════════════════════════════════════════
  let uidSeq = 0;
  function flowController(slide) {
    if (!baseModel) baseModel = buildModel();
    const story = (slide.dataset.story || '').match(/^(\d+)\s*[-–]\s*(\d+)$/);
    const own = story ? storyModel(baseModel, +story[1], +story[2]) : baseModel;
    model = own;
    const from = +(slide.dataset.from || 0);
    const to = slide.dataset.to ? +slide.dataset.to : model.last;
    const uid = `fl${uidSeq++}`;
    const canvas = makeCanvas(slide, `
      <div class="fc-header">
        <h2 class="slide-heading">${inline(slide.dataset.title || model.F.title || '')}</h2>
        <div class="fc-legend">
          <span><svg width="40" height="10"><line x1="0" y1="5" x2="32" y2="5" stroke="#7d8590" stroke-width="1.6"/><path d="M32,1 L40,5 L32,9 z" fill="#7d8590"/></svg> call / message</span>
          <span><svg width="40" height="10"><line x1="0" y1="5" x2="32" y2="5" stroke="#7d8590" stroke-width="1.6" stroke-dasharray="5 4"/><path d="M32,1 L40,5 L32,9 z" fill="#7d8590"/></svg> webhook / event</span>
          <span><svg width="40" height="10"><line x1="8" y1="5" x2="40" y2="5" stroke="#7d8590" stroke-width="1.6"/><path d="M8,1 L0,5 L8,9 z" fill="#7d8590"/></svg> read</span>
          <span class="fc-clock" data-clockwrap>now <b data-clock></b></span>
        </div>
      </div>
      <div class="fc-diagram" data-diagram></div>
      <div class="dk-bottom">
        <div class="dk-explain" data-explain></div>
        <div class="dk-tables panel" data-tables></div>
      </div>`);
    const $ = sel => canvas.querySelector(sel);
    const dEl = $('[data-diagram]'), xEl = $('[data-explain]'), tEl = $('[data-tables]'), clk = $('[data-clock]'), clkWrap = $('[data-clockwrap]');
    let n = from, k = framesOf(from), timers = [];
    const maxRow = maxRowAt(to); // boxes keep their final positions; height fits this slide's last step
    // the slide's opening recap and the start state show the whole step at once
    const framed = () => !(n === from && from > 0) && n > 0 && framesOf(n) > 1;

    function render(animate, arrowOnly = false) {
      timers.forEach(clearTimeout); timers = [];
      const resuming = n === from && from > 0;
      const highlight = !resuming && n > 0;
      dEl.innerHTML = diagramSVG(n, animate, uid, highlight, maxRow, framed() ? k : null);
      const kk = framed() ? k : null;
      if (arrowOnly) {
        if (animate) dEl.querySelectorAll('circle.dot').forEach(c => {
          timers.push(setTimeout(() => c.querySelector('animateMotion').beginElement(), +c.dataset.delay));
        });
        if (!hasReveal(n)) return; // same step: text and tables stay as they are
        // step.reveal: this arrow's bullets now, its rows once the arrow has landed
        swapHTML(xEl, explainHTML(n, null, kk), false);
        const showRows = () => { swapHTML(tEl, tablesHTML(n, highlight, kk), animate); };
        if (animate) timers.push(setTimeout(showRows, 520)); else showRows();
        return;
      }
      if (animate) {
        dEl.querySelectorAll('circle.dot').forEach(c => {
          timers.push(setTimeout(() => c.querySelector('animateMotion').beginElement(), +c.dataset.delay));
        });
      }
      swapHTML(xEl, explainHTML(n, resuming ? ((model.F.resume || {})[from] || defaultResume(from)) : null, kk), animate);
      const c = clockAt(n);
      clk.textContent = c; clkWrap.style.visibility = c ? '' : 'hidden';
      const showTables = () => { swapHTML(tEl, tablesHTML(n, highlight, kk), animate); };
      const moving = framed() ? 1 : newEdges(n).length;
      if (animate && moving) timers.push(setTimeout(showTables, (moving - 1) * ARROW_MS + 520));
      else showTables();
    }

    const use = fn => (...a) => { model = own; return fn(...a); };
    return {
      enter: use(dir => { n = dir === -1 ? to : from; k = framesOf(n); render(false); }),
      next: use(() => {
        if (framed() && k < framesOf(n)) { k++; render(true, true); return true; }
        if (n >= to) return false;
        n++; k = 1; render(true); return true;
      }),
      prev: use(() => {
        if (framed() && k > 1) { k--; render(false, true); return true; }
        if (n <= from) return false;
        n--; k = framesOf(n); render(false); return true;
      }),
      label: use(() => {
        const arrow = framed() ? ` · arrow ${k}/${framesOf(n)}` : '';
        const where = model.steps[n].id ? `step ${stepId(n)}` : `step ${n}/${model.last}`;
        return `${where}${arrow}${clockAt(n) ? ` · ${clockAt(n)}` : ''}`;
      }),
    };
  }

  // ════════════════════════════════════════════
  //  Static tables on ordinary slides: <pre class="md-table">…verbatim markdown…</pre>
  //  Keeps every attribute (data-show / data-hide for step reveals). Add data-fresh to highlight
  //  a plain table as new.
  // ════════════════════════════════════════════
  function hydrate() {
    document.querySelectorAll('pre.md-table').forEach(pre => {
      const div = document.createElement('div');
      for (const a of pre.attributes) div.setAttribute(a.name, a.value);
      div.classList.remove('md-table');
      div.classList.add('md-table-r');
      div.innerHTML = renderMdBlock(pre.textContent.replace(/^\n/, ''), { fresh: pre.hasAttribute('data-fresh') });
      pre.replaceWith(div);
    });
  }

  if (typeof addEventListener === 'function') addEventListener('resize', fit);

  function controllerFor(slide) {
    if (slide.hasAttribute('data-flow')) return flowController(slide);
    return null;
  }

  return { controllerFor, hydrate, parseDiagram, parseMdBlock, renderMdBlock, changedKeys, subflowOf };
})();
