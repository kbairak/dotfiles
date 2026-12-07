(() => {
  const slides = [...document.querySelectorAll('.slide')];
  const progress = document.getElementById('progress');
  const counter = document.getElementById('counter');
  let current = 0;
  let animating = false;

  // Every animated slide gets a controller:
  //   enter(dir)  reset when navigated to (dir: 1 forward, -1 backward)
  //   next()      advance one step; false when there is nothing left
  //   prev()      go back one step; false when at the start
  //   label()     step info for the counter

  // ── Sequence: one step counter drives several kinds of change ──
  //   [data-show=K]                  hidden until step K
  //   [data-hide=K]                  hidden from step K on
  //   .cell-val[data-step=K]         text goes data-orig → data-next at step K
  //   tr[data-role=new-row][data-step=K]  row slides in at step K
  // Things that change on the step just reached animate; the rest snap to state.
  function seqController(slide) {
    const shows = [...slide.querySelectorAll('[data-show]')];
    const hides = [...slide.querySelectorAll('[data-hide]')];
    const cells = [...slide.querySelectorAll('.cell-val[data-step]')];
    const rows = [...slide.querySelectorAll('tr[data-role="new-row"][data-step]')];
    const max = Math.max(0, ...[...shows.map(e => e.dataset.show), ...hides.map(e => e.dataset.hide),
      ...cells.map(e => e.dataset.step), ...rows.map(e => e.dataset.step)].map(Number));
    let step = 0;

    const restart = (el, cls) => { el.classList.remove(cls); el.offsetHeight; el.classList.add(cls); };

    function render(animate) {
      for (const el of new Set([...shows, ...hides])) {
        const on = (!el.dataset.show || step >= +el.dataset.show) && (!el.dataset.hide || step < +el.dataset.hide);
        el.style.display = on ? '' : 'none';
        el.classList.remove('reveal-visible');
        if (on && animate && +el.dataset.show === step) restart(el, 'reveal-visible');
      }
      for (const span of cells) {
        const k = +span.dataset.step, td = span.closest('td');
        const done = step >= k;
        span.textContent = done ? span.dataset.next : span.dataset.orig;
        span.classList.toggle('ts-highlight', done);
        span.classList.remove('cell-pop-in');
        td.classList.remove('cell-flash');
        if (done && animate && k === step) { restart(span, 'cell-pop-in'); restart(td, 'cell-flash'); }
      }
      for (const row of rows) {
        const k = +row.dataset.step, done = step >= k;
        row.style.display = done ? 'table-row' : 'none';
        row.classList.remove('row-slide-in');
        if (done && animate && k === step) restart(row, 'row-slide-in');
      }
    }

    return {
      enter(dir) { step = dir === -1 ? max : 0; render(false); },
      next() { if (step >= max) return false; step++; render(true); return true; },
      prev() { if (step <= 0) return false; step--; render(false); return true; },
      label() { return `step ${step}/${max}`; },
    };
  }

  // ── Class steps: slide gets `reached-K` (step >= K) and `at-K` (step == K); CSS does the rest ──
  function classStepsController(slide) {
    const max = +slide.dataset.steps;
    let step = 0;
    const render = () => {
      for (let k = 1; k <= max; k++) {
        slide.classList.toggle(`reached-${k}`, step >= k);
        slide.classList.toggle(`at-${k}`, step === k);
      }
    };
    return {
      enter(dir) { step = dir === -1 ? max : 0; render(); },
      next() { if (step >= max) return false; step++; render(); return true; },
      prev() { if (step <= 0) return false; step--; render(); return true; },
      label() { return `step ${step}/${max}`; },
    };
  }

  if (window.Deck) window.Deck.hydrate(); // render <pre class="md-table"> blocks before controllers read them

  const controllers = slides.map(slide => {
    if (slide.hasAttribute('data-seq-anim')) return seqController(slide);
    if (slide.hasAttribute('data-steps')) return classStepsController(slide);
    return window.Deck ? window.Deck.controllerFor(slide) : null;
  });

  // ── Slide transition ──────────────────────────
  // enterDir: how the incoming slide's steps are initialised (-1 = at its last step).
  // Defaults to the travel direction; slide jumps pass 1 to always start fresh.
  function show(idx, direction, enterDir = direction) {
    if (animating) return;
    if (idx < 0 || idx >= slides.length || idx === current) return;
    animating = true;

    const prev = slides[current];
    const next = slides[idx];

    // Restart CSS keyframe animations on the incoming slide
    next.querySelectorAll('.goals-list li, .balance-card, .pl-card, .card, .agenda li').forEach(el => {
      el.style.animation = 'none';
      el.offsetHeight;
      el.style.animation = '';
    });

    if (controllers[idx]) controllers[idx].enter(enterDir);

    prev.classList.remove('active');
    prev.classList.add(direction === 1 ? 'exit-left' : 'exit-right');

    next.style.transform = direction === 1 ? 'translateX(80px) scale(0.97)' : 'translateX(-80px) scale(0.97)';
    next.style.opacity = '0';
    next.classList.add('active');

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        next.style.transform = '';
        next.style.opacity = '';
        next.style.transition = 'opacity 0.45s cubic-bezier(.4,0,.2,1), transform 0.45s cubic-bezier(.4,0,.2,1)';
      });
    });

    setTimeout(() => {
      prev.classList.remove('exit-left', 'exit-right');
      prev.style.transform = '';
      prev.style.opacity = '';
      next.style.transition = '';
      current = idx;
      animating = false;
      updateUI();
    }, 480);
  }

  function updateUI() {
    const pct = slides.length > 1 ? (current / (slides.length - 1)) * 100 : 100;
    progress.style.width = pct + '%';

    const ctrl = controllers[current];
    counter.textContent = ctrl
      ? `${current + 1} / ${slides.length}  ·  ${ctrl.label()}`
      : `${current + 1} / ${slides.length}`;

    const url = new URL(location.href);
    url.searchParams.set('slide', current + 1);
    history.replaceState(null, '', url);
  }

  function forward() {
    if (animating) return;
    const ctrl = controllers[current];
    if (ctrl && ctrl.next()) updateUI();
    else show(current + 1, 1);
  }

  function backward() {
    if (animating) return;
    const ctrl = controllers[current];
    if (ctrl && ctrl.prev()) updateUI();
    else show(current - 1, -1);
  }

  // ── Slide palette ('g') ───────────────────────
  // Text of an element with <br> treated as a space.
  const clean = el => {
    const c = el.cloneNode(true);
    c.querySelectorAll('br').forEach(br => br.replaceWith(' '));
    return c.textContent.replace(/\s+/g, ' ').trim();
  };
  const titles = slides.map(slide => {
    if (slide.dataset.title) return slide.dataset.title;
    const label = slide.querySelector('.label');
    const heading = slide.querySelector('h1, h2');
    const text = heading ? clean(heading) : '';
    return label ? `${clean(label)} · ${text}` : text;
  });

  const palette = document.createElement('div');
  palette.id = 'palette';
  palette.innerHTML = `<div class="pal-box">
      <input class="pal-input" type="text" placeholder="Go to slide…" spellcheck="false" autocomplete="off">
      <ul class="pal-list"></ul>
      <div class="pal-hint"><kbd>↑</kbd><kbd>↓</kbd> select · <kbd>↵</kbd> go · <kbd>esc</kbd> close</div>
    </div>`;
  document.body.appendChild(palette);
  const palInput = palette.querySelector('.pal-input');
  const palList = palette.querySelector('.pal-list');
  let palItems = [], palSel = 0;

  // Subsequence match ("ldg" matches "ledgers"); also accepts a slide number.
  function matches(query, idx) {
    const q = query.toLowerCase().replace(/\s+/g, '');
    if (!q) return true;
    if (/^\d+$/.test(q)) return String(idx + 1).startsWith(q);
    const t = titles[idx].toLowerCase();
    let i = 0;
    for (const ch of t) if (ch === q[i]) i++;
    return i === q.length;
  }

  function renderPalette() {
    palItems = slides.map((_, i) => i).filter(i => matches(palInput.value, i));
    palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
    palList.innerHTML = palItems.length
      ? palItems.map((i, k) => `<li class="${k === palSel ? 'sel' : ''}${i === current ? ' cur' : ''}" data-idx="${i}">`
        + `<span class="pal-num">${i + 1}</span><span class="pal-title">${titles[i].replace(/</g, '&lt;')}</span></li>`).join('')
      : '<li class="pal-empty">No matching slide</li>';
    const sel = palList.querySelector('.sel');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  }

  const paletteOpen = () => palette.classList.contains('open');
  function openPalette() {
    palInput.value = '';
    palSel = current;
    palette.classList.add('open');
    renderPalette();
    palInput.focus();
  }
  function closePalette() {
    palette.classList.remove('open');
    palInput.blur();
  }
  function goTo(idx) {
    closePalette();
    if (idx !== current) show(idx, idx > current ? 1 : -1, 1);
  }

  palInput.addEventListener('input', () => { palSel = 0; renderPalette(); });
  palList.addEventListener('mousemove', e => {
    const li = e.target.closest('li[data-idx]');
    if (!li) return;
    const k = palItems.indexOf(+li.dataset.idx);
    if (k !== palSel) { palSel = k; renderPalette(); }
  });
  palList.addEventListener('click', e => {
    const li = e.target.closest('li[data-idx]');
    if (li) goTo(+li.dataset.idx);
  });
  palette.addEventListener('mousedown', e => { if (e.target === palette) closePalette(); });

  function paletteKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!palItems.length) return;
      palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palItems.length) % palItems.length;
      renderPalette();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (palItems.length) goTo(palItems[palSel]);
    }
  }

  // ── Source popup ('m') ──────────────────────
  const MARKED_URL = 'https://cdn.jsdelivr.net/npm/marked@18.2.1/lib/marked.umd.js';
  const HLJS_URL = 'https://cdn.jsdelivr.net/npm/@highlightjs/cdn-assets@11.12.0/highlight.min.js';
  const HLJS_CSS_URL = 'https://cdn.jsdelivr.net/npm/@highlightjs/cdn-assets@11.12.0/styles/github-dark.min.css';

  const SOURCE = typeof window.DECK_SOURCE === 'string' ? window.DECK_SOURCE : null;
  let srcEl = null, srcBody = null, rendered = false;
  const sourceOpen = () => !!srcEl && srcEl.classList.contains('open');

  const _scriptP = {};
  function loadScript(url) {
    return _scriptP[url] || (_scriptP[url] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url; s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    }));
  }
  const _cssP = {};
  function loadCss(url) {
    return _cssP[url] || (_cssP[url] = new Promise(resolve => {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = url;
      l.onload = resolve; l.onerror = resolve;
      document.head.appendChild(l);
    }));
  }

  function renderSource() {
    if (rendered) return;
    srcBody.innerHTML = '<p class="src-loading">Loading…</p>';
    Promise.race([
      Promise.all([loadScript(MARKED_URL), loadScript(HLJS_URL), loadCss(HLJS_CSS_URL)]),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000)),
    ]).then(() => {
      srcBody.innerHTML = window.marked.parse(SOURCE);
      srcBody.querySelectorAll('pre code[class*="language-"]').forEach(el => window.hljs.highlightElement(el));
      rendered = true;
    }).catch(e => {
      console.info('source popup: CDN unavailable', e.message);
      srcBody.innerHTML = '';
      const pre = document.createElement('pre');
      pre.className = 'src-raw';
      pre.textContent = SOURCE;
      srcBody.appendChild(pre);
      rendered = true;
    });
  }

  function openSource() { srcEl.classList.add('open'); renderSource(); srcBody.focus(); }
  function closeSource() { srcEl.classList.remove('open'); srcBody.blur(); }

  if (SOURCE) {
    const navHint = document.getElementById('nav-hint');
    if (navHint) navHint.insertAdjacentHTML('beforeend', '&nbsp;·&nbsp; <kbd>m</kbd> source');

    const srcBtn = document.createElement('button');
    srcBtn.id = 'source-btn'; srcBtn.type = 'button';
    srcBtn.title = 'Show the walkthrough (m)';
    srcBtn.textContent = 'md';
    srcBtn.addEventListener('mousedown', e => e.preventDefault());
    srcBtn.addEventListener('click', () => sourceOpen() ? closeSource() : openSource());
    document.body.appendChild(srcBtn);

    srcEl = document.createElement('div');
    srcEl.id = 'source';
    const _title = (window.DECK_FLOW && window.DECK_FLOW.title) || 'Walkthrough';
    srcEl.innerHTML = '<div class="src-box" role="dialog" aria-label="Walkthrough source">'
      + '<div class="src-head">'
      + '<span class="src-title">' + _title.replace(/</g, '&lt;') + '</span>'
      + '<span class="src-hint"><kbd>m</kbd> / <kbd>esc</kbd> close</span>'
      + '<button class="src-close" type="button" aria-label="Close">×</button>'
      + '</div><div class="src-body markdown-body" tabindex="-1"></div></div>';
    document.body.appendChild(srcEl);
    srcBody = srcEl.querySelector('.src-body');

    srcEl.addEventListener('mousedown', e => { if (e.target === srcEl) closeSource(); });
    srcEl.querySelector('.src-close').addEventListener('click', closeSource);

    const dlTitle = (window.DECK_FLOW && window.DECK_FLOW.title) || 'walkthrough';
    const dlFilename = 'how-it-works-' + dlTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') + '.md';
    const dlBlob = new Blob([SOURCE], { type: 'text/markdown' });
    const dlBtn = document.createElement('a');
    dlBtn.id = 'download-btn';
    dlBtn.title = `Download walkthrough as ${dlFilename}`;
    dlBtn.textContent = '↓ md';
    dlBtn.href = URL.createObjectURL(dlBlob);
    dlBtn.download = dlFilename;
    document.body.appendChild(dlBtn);
  }

  // ── Keyboard ──────────────────────────────────
  //   → / ← (also ↓ ↑ space PgDn PgUp, l / h)  next / previous step
  //   shift + → / ← (also k / j)                next / previous slide, skipping its steps
  //   g                                         slide palette
  //   (scroll wheel: down = next step, up = previous step)
  document.addEventListener('keydown', e => {
    if (paletteOpen()) { paletteKey(e); return; }
    if (sourceOpen()) {
      if (e.key === 'Escape' || e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        closeSource();
      }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'g' || e.key === 'G') { e.preventDefault(); openPalette(); return; }
    if ((e.key === 'm' || e.key === 'M') && SOURCE) { e.preventDefault(); openSource(); return; }

    const nextSlide = e.key === 'k' || (e.shiftKey && e.key === 'ArrowRight');
    const prevSlide = e.key === 'j' || (e.shiftKey && e.key === 'ArrowLeft');
    if (nextSlide || prevSlide) {
      e.preventDefault();
      if (nextSlide) show(current + 1, 1, 1);
      else show(current - 1, -1, 1);
      return;
    }

    const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown' || e.key === 'l';
    const bk = e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'h';
    if (!fwd && !bk) return;
    e.preventDefault();
    if (fwd) forward(); else backward();
  });

  // ── Scroll wheel: down = next step (like l), up = previous step (like h) ──
  // One gesture = one step. Trackpads fire many events per swipe plus momentum events after
  // the fingers lift, so after acting we stay locked until the wheel has been quiet for a moment.
  const WHEEL_THRESHOLD = 40;   // accumulated deltaY (px) before a gesture counts
  const WHEEL_QUIET_MS = 180;   // silence that ends a gesture
  let wheelAccum = 0, wheelLocked = false, wheelTimer = null;

  // True if an element under the pointer can still scroll in that direction (e.g. a long table).
  function canScroll(el, dy) {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight <= el.clientHeight + 1) continue;
      const oy = getComputedStyle(el).overflowY;
      if (oy !== 'auto' && oy !== 'scroll') continue;
      if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true;
    }
    return false;
  }

  document.addEventListener('wheel', e => {
    if (paletteOpen() || sourceOpen() || e.ctrlKey) return;  // palette/source list scrolls; ctrl+wheel = pinch zoom
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;    // horizontal swipe
    if (canScroll(e.target, e.deltaY)) return;              // let scrollable panels scroll

    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { wheelLocked = false; wheelAccum = 0; }, WHEEL_QUIET_MS);
    if (wheelLocked) return;

    wheelAccum += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; // line mode → px
    if (Math.abs(wheelAccum) < WHEEL_THRESHOLD) return;
    if (wheelAccum > 0) forward(); else backward();
    wheelLocked = true;
    wheelAccum = 0;
  }, { passive: true });

  // ── Touch / swipe ─────────────────────────────
  let touchX = null;
  document.addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', e => {
    if (touchX === null) return;
    const dx = touchX - e.changedTouches[0].clientX;
    touchX = null;
    if (sourceOpen()) return;
    if (Math.abs(dx) > 40) { if (dx > 0) forward(); else backward(); }
  }, { passive: true });

  // ── Init ──────────────────────────────────────
  controllers.forEach(c => c && c.enter(1));

  const startParam = parseInt(new URL(location.href).searchParams.get('slide'), 10);
  current = (startParam >= 1 && startParam <= slides.length) ? startParam - 1 : 0;
  slides[current].classList.add('active');
  updateUI();
})();
