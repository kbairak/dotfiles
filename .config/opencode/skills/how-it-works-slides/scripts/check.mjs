#!/usr/bin/env node
// Check a deck against its /how-it-works doc.
//
//   node check.mjs <doc.md> <deck-dir>
//
// Errors (exit 1): step titles, diagrams or database blocks that differ from the doc; diagrams the
// parser can't read; flow slides that leave steps out or don't chain; leftover placeholders.
// Warnings: missing or long summaries, boxes without a kind, multi-arrow steps whose tables are
// not split per arrow (step.reveal), rows or bullets a reveal leaves unassigned.
import fs from 'node:fs';
import path from 'node:path';
import { readDoc, loadDeck, normBlock, readDeckSource } from './lib.mjs';

const [docFile, deckDir] = process.argv.slice(2);
if (!docFile || !deckDir) { console.error('usage: node check.mjs <doc.md> <deck-dir>'); process.exit(2); }
const doc = readDoc(docFile);
const dataFile = path.join(deckDir, 'js/deck-data.js');
const ctx = loadDeck({ dataFile });
const F = ctx.DECK_FLOW, { Deck } = ctx;
const errors = [], warns = [];
const err = m => errors.push(m), warn = m => warns.push(m);
const norm = s => normBlock(s || '');
const strip = s => String(s || '').replace(/<[^>]+>/g, '');

if (!F || !Array.isArray(F.steps)) { console.error('DECK_FLOW.steps missing'); process.exit(1); }
if (F.steps.length !== doc.steps.length + 1) err(`deck has ${F.steps.length - 1} steps (+ start), doc has ${doc.steps.length}`);

const labels = new Set();
let prevEdges = new Set(), prevSub = '';
doc.steps.forEach((ds, i) => {
  const st = F.steps[i + 1];
  if (!st) return;
  const n = ds.n;
  if (st.title !== ds.title) err(`step ${n}: title differs from the doc header\n    doc:  ${ds.title}\n    deck: ${st.title}`);
  if (norm(st.diagram) !== norm(ds.diagram)) err(`step ${n}: diagram differs from the doc (copy it verbatim; extract.mjs does)`);
  const dt = (st.tables || []).map(norm), xt = ds.tables.map(norm);
  if (dt.length !== xt.length) err(`step ${n}: ${dt.length} table block(s), doc has ${xt.length}`);
  else dt.forEach((t, k) => { if (t !== xt[k]) err(`step ${n}: table block ${k + 1} differs from the doc`); });
  const p = Deck.parseDiagram(st.diagram);
  p.warnings.forEach(w => err(`step ${n}: diagram: ${w}`));
  p.nodes.forEach(nd => labels.add(nd.label));
  const sub = Deck.subflowOf(ds.id);
  if (sub !== prevSub) { prevEdges = new Set(); prevSub = sub; } // a sub-flow restarts the diagram
  const fresh = p.edges.filter(e => !prevEdges.has(e.to));
  prevEdges = new Set(p.edges.map(e => e.to));
  const sum = st.summary || [];
  checkReveal(n, st, fresh, sum);
  if (!sum.length) warn(`step ${n}: no summary`);
  const chars = sum.map(strip).join(' ').length;
  if (sum.length > 6 || chars > 700) warn(`step ${n}: summary is long (${sum.length} bullets, ${chars} chars): it may not fit the card`);
});
if (F.steps[0] && !(F.steps[0].summary || []).length) warn('step 0 (start state): no summary');

// step.reveal: one entry per new arrow; rows 'T:key' / 'T:*' must exist, bullets must exist.
function checkReveal(n, st, fresh, sum) {
  const blocks = st.tables || [];
  const keysOf = blocks.map(b => Deck.changedKeys(b));
  const totalRows = keysOf.reduce((a, k) => a + k.length, 0);
  const perArrow = F.arrowPerStep !== false && fresh.length > 1;
  if (st.reveal == null) {
    if (perArrow && totalRows > 1) warn(`step ${n}: ${fresh.length} arrows but no reveal: all ${totalRows} changed rows appear with the first arrow`);
    return;
  }
  if (!Array.isArray(st.reveal)) { err(`step ${n}: reveal must be an array`); return; }
  if (!perArrow) { err(`step ${n}: reveal needs a step that adds 2+ arrows with arrowPerStep on (this one adds ${fresh.length})`); return; }
  if (st.reveal.length !== fresh.length) {
    err(`step ${n}: reveal has ${st.reveal.length} entries, the step adds ${fresh.length} arrows (${fresh.map(e => `${e.fromLabel}->${e.toLabel}`).join(', ')})`);
  }
  const seenRows = new Map(), seenSay = new Map();
  st.reveal.forEach((f, j) => {
    for (const r of f.rows || []) {
      const c = String(r).indexOf(':');
      const t = +String(r).slice(0, c), key = String(r).slice(c + 1);
      if (c < 0 || !Number.isInteger(t) || !keysOf[t]) { err(`step ${n}: reveal[${j}] row "${r}": no table ${String(r).slice(0, c)} (use "T:key", T = 0-based table index)`); continue; }
      const keys = key === '*' ? keysOf[t] : [key];
      if (key !== '*' && !keysOf[t].includes(key)) { err(`step ${n}: reveal[${j}] row "${r}": table ${t} has no changed row "${key}" (changed rows: ${keysOf[t].join(', ') || 'none'})`); continue; }
      for (const k of keys) {
        const id = `${t}:${k}`;
        if (seenRows.has(id)) warn(`step ${n}: row "${id}" is listed by reveal[${seenRows.get(id)}] and reveal[${j}]; the first wins`);
        else seenRows.set(id, j);
      }
    }
    for (const b of f.say || []) {
      if (!Number.isInteger(b) || b < 0 || b >= sum.length) err(`step ${n}: reveal[${j}] say ${b}: no such summary bullet (0–${sum.length - 1})`);
      else if (seenSay.has(b)) warn(`step ${n}: bullet ${b} is listed by reveal[${seenSay.get(b)}] and reveal[${j}]`);
      else seenSay.set(b, j);
    }
  });
  // a table none of whose rows is listed is reported as 'T:*'
  const missing = keysOf.flatMap((keys, t) => {
    const ids = keys.map(k => `${t}:${k}`).filter(id => !seenRows.has(id));
    return keys.length > 1 && ids.length === keys.length ? [`${t}:*`] : ids;
  });
  if (missing.length) warn(`step ${n}: reveal leaves rows unassigned (they show from the first arrow): ${missing.join(', ')}`);
}

const kinds = F.kinds || {};
const noKind = [...labels].filter(l => !kinds[l] && l !== 'db');
if (noKind.length) warn(`boxes drawn as plain services (no kind): ${noKind.join(', ')}`);
for (const k of Object.keys(kinds)) if (!labels.has(k)) warn(`kinds["${k}"] matches no box`);
for (const a of [...(F.async || []), ...(F.sync || [])]) {
  const [f, t] = a.split('->');
  if (!labels.has(f) || !labels.has(t)) warn(`async/sync "${a}" matches no arrow`);
}

// Flow slides must cover every step and chain: each continuation starts where the previous ended.
const html = fs.readFileSync(path.join(deckDir, 'index.html'), 'utf8');
if (html.includes('__TITLE__')) err('index.html: replace __TITLE__');
const flows = [...html.matchAll(/<section[^>]*\bdata-flow\b[^>]*>/g)].map(m => ({
  from: +((m[0].match(/data-from="(\d+)"/) || [])[1] || 0),
  to: +((m[0].match(/data-to="(\d+)"/) || [])[1] ?? (F.steps.length - 1)),
  raw: m[0],
}));
flows.forEach(f => { if (!/data-to=/.test(f.raw)) f.to = F.steps.length - 1; });
if (!flows.length) err('index.html: no data-flow slide');
else {
  if (flows[0].from !== 0) warn(`first flow slide starts at step ${flows[0].from}, not 0`);
  for (let i = 1; i < flows.length; i++) {
    if (flows[i].from !== flows[i - 1].to) err(`flow slide ${i + 1} starts at ${flows[i].from} but the previous one ends at ${flows[i - 1].to}`);
  }
  if (flows[flows.length - 1].to !== F.steps.length - 1) err(`flow slides end at step ${flows[flows.length - 1].to}, last step is ${F.steps.length - 1}`);
  // Stories (data-story="S-T"): the slide must sit inside its story; a slide may open on S-1 as a recap.
  flows.forEach((f, i) => {
    const st = f.raw.match(/data-story="([^"]*)"/);
    if (!st) return;
    const m = st[1].match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (!m) { err(`flow slide ${i + 1}: data-story="${st[1]}" must be "S-T" (first and last step of the story)`); return; }
    const [S, T] = [+m[1], +m[2]];
    if (S > T || T > F.steps.length - 1) err(`flow slide ${i + 1}: data-story="${st[1]}" is out of range`);
    if (f.from < S - 1 || f.to > T) err(`flow slide ${i + 1}: steps ${f.from}–${f.to} fall outside its story ${S}–${T}`);
  });
}
const pres = [...html.matchAll(/<pre class="md-table"[^>]*>([\s\S]*?)<\/pre>/g)];
pres.forEach((m, i) => {
  const body = m[1].replace(/^\n/, '');
  if (/^[ \t]{2,}\S/m.test(body.split('\n')[0] || '')) warn(`md-table ${i + 1}: content is indented; it must start at column 0`);
  if (/<(?!\/?(code|b)\b)/.test(body)) warn(`md-table ${i + 1}: contains "<": escape it as &lt;`);
});

// Source embed checks
const src = readDeckSource(deckDir);
if (src === undefined) {
  err('js/deck-source.js missing: run node <skill>/scripts/extract.mjs --source-only <doc.md> <deck-dir>');
} else if (src !== fs.readFileSync(docFile, 'utf8')) {
  err('js/deck-source.js is out of date with the doc: run node <skill>/scripts/extract.mjs --source-only <doc.md> <deck-dir>');
}

const srcTagIdx = html.indexOf('<script src="js/deck-source.js"></script>');
const slidesTagIdx = html.indexOf('<script src="js/slides.js"></script>');
if (srcTagIdx === -1 || slidesTagIdx === -1 || srcTagIdx >= slidesTagIdx) {
  err('index.html: load js/deck-source.js before js/slides.js');
}

for (const w of warns) console.log(`warn  ${w}`);
for (const e of errors) console.log(`ERROR ${e}`);
console.log(`\n${errors.length} error(s), ${warns.length} warning(s). ${doc.steps.length} steps, ${flows.length} flow slide(s).`);
process.exit(errors.length ? 1 : 0);
