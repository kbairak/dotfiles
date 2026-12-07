#!/usr/bin/env node
// Draft js/deck-data.js from a /how-it-works doc: step titles, diagrams and database blocks are
// copied VERBATIM; summaries, kinds and async arrows are left for you to write.
//
//   node extract.mjs <doc.md> > <deck>/js/deck-data.js
//   node extract.mjs <doc.md> <deck-dir> > <deck-dir>/js/deck-data.js
//   node extract.mjs --source-only <doc.md> <deck-dir>
//
// Prints a digest to stderr: arrows and tables per step, plus diagram parse warnings.
import fs from 'node:fs';
import path from 'node:path';
import { readDoc, loadDeck, tl, deckSourceJs } from './lib.mjs';

const args = process.argv.slice(2);
const sourceOnly = args.includes('--source-only');
const positional = args.filter(a => a !== '--source-only');
const [file, deckDir] = positional;

if (!file || (sourceOnly && !deckDir && positional.length !== 1)) {
  console.error('usage:\n  node extract.mjs <doc.md> [<deck-dir>] > <deck-dir>/js/deck-data.js\n  node extract.mjs --source-only <deck-dir>          # reads <deck-dir>/index.md\n  node extract.mjs --source-only <doc.md> <deck-dir>');
  process.exit(2);
}

if (sourceOnly) {
  // --source-only <deckDir>: read index.md from the deck dir
  if (positional.length === 1) {
    const soDir = positional[0];
    const mdFile = path.join(soDir, 'index.md');
    if (!fs.existsSync(mdFile)) {
      console.error(`no index.md in ${soDir}: run extract.mjs <doc.md> <deck-dir> first to create it`);
      process.exit(1);
    }
    const dest = path.join(soDir, 'js/deck-source.js');
    fs.mkdirSync(path.join(soDir, 'js'), { recursive: true });
    fs.writeFileSync(dest, deckSourceJs(fs.readFileSync(mdFile, 'utf8')));
    console.error(`wrote ${dest}`);
    process.exit(0);
  }
  // --source-only <doc.md> <deck-dir>: legacy form
  const dest = path.join(deckDir, 'js/deck-source.js');
  fs.mkdirSync(path.join(deckDir, 'js'), { recursive: true });
  fs.writeFileSync(dest, deckSourceJs(fs.readFileSync(file, 'utf8')));
  console.error(`wrote ${dest}`);
  process.exit(0);
}

if (deckDir) {
  const md = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(path.join(deckDir, 'index.md'), md);
  console.error(`wrote ${path.join(deckDir, 'index.md')}`);
  const dest = path.join(deckDir, 'js/deck-source.js');
  fs.mkdirSync(path.join(deckDir, 'js'), { recursive: true });
  fs.writeFileSync(dest, deckSourceJs(md));
  console.error(`wrote ${dest}`);
}

const doc = readDoc(file);
const { Deck } = loadDeck();

const lines = [];
lines.push('/* Deck data. Diagrams and tables are verbatim from the doc: do not retype them. */');
lines.push('window.DECK_FLOW = {');
lines.push(`  title: ${JSON.stringify(doc.title.replace(/^How it works:\s*/, ''))},`);
lines.push('  // Box colours: client | cron | svc (default) | store | ledger | ext');
lines.push('  kinds: {},');
lines.push('  // Dashed arrows ("from->to"). Arrows from an `ext` box are dashed by default; list');
lines.push('  // exceptions in `sync`.');
lines.push('  async: [],');
lines.push('  sync: [],');
lines.push('  // "X …" / "… X" continuations are joined onto one row when they fit; false keeps the');
lines.push('  // markdown wrapping.');
lines.push('  // joinContinuations: true,');
lines.push('  // A step that adds several arrows reveals them one per click; false animates them together.');
lines.push('  // arrowPerStep: true,');
lines.push('  // A step with several arrows gets a `reveal` scaffold: one entry per arrow, in draw order.');
lines.push("  // rows: the table rows that arrow causes, as 'T:key' (T = table index, key = the row's");
lines.push("  // first cell) or 'T:*'; say: indexes of the summary bullets that explain it.");
lines.push('  // Optional recap for a continuation flow slide, keyed by its data-from step:');
lines.push('  // resume: { 5: { title: "…", summary: ["…"] } },');
lines.push('  steps: [');
lines.push('    { // 0: start state (before step 1)');
lines.push("      title: 'Starting point',");
lines.push("      diagram: '',");
lines.push('      tables: [],');
lines.push('      summary: [],');
lines.push('    },');
const labels = new Set();
let prevEdges = new Set(), prevSub = '';
for (const st of doc.steps) {
  const p = Deck.parseDiagram(st.diagram);
  const sub = Deck.subflowOf(st.id);
  if (sub !== prevSub) { prevEdges = new Set(); prevSub = sub; } // a sub-flow restarts the diagram
  p.nodes.forEach(n => labels.add(n.label));
  const fresh = p.edges.filter(e => !prevEdges.has(e.to));
  prevEdges = new Set(p.edges.map(e => e.to));
  console.error(`step ${String(st.id).padStart(3)}: ${fresh.length} new arrow(s), ${st.tables.length} table(s)` +
    (p.warnings.length ? `  WARN ${p.warnings.join('; ')}` : ''));
  lines.push(`    { // ${st.n}`);
  if (st.id !== String(st.n)) lines.push(`      id: ${JSON.stringify(st.id)},`);
  lines.push(`      title: ${tl(st.title)},`);
  lines.push(`      diagram: ${tl(st.diagram)},`);
  lines.push(`      tables: [${st.tables.map(t => `\n        ${tl(t)}`).join(',')}${st.tables.length ? '\n      ' : ''}],`);
  lines.push('      summary: [],');
  if (fresh.length > 1) {
    const keys = st.tables.map((t, i) => `${i}: ${(t.split('\n').find(l => /table:?\s*$/.test(l)) || '').replace(/^[+\- ]?\s*/, '').replace(/\s+service,\s+/, ' ').replace(/`/g, '').replace(/\s*table:?\s*$/, '')} ${Deck.parseMdBlock(t).diff ? `[${Deck.changedKeys(t).join(', ')}]` : `[new: ${Deck.changedKeys(t).length} row(s), use '${i}:*']`}`);
    if (keys.length) lines.push(`      // changed rows: ${keys.join(' · ')}`);
    lines.push('      reveal: [');
    fresh.forEach((e, j) => lines.push(`        { rows: [], say: [] }, // arrow ${j + 1}: ${e.fromLabel} ${e.read ? '<-' : '->'} ${e.toLabel}`));
    lines.push('      ],');
  }
  lines.push('    },');
}
lines.push('  ],');
lines.push('};');
console.log(lines.join('\n'));
console.error(`\n${doc.steps.length} steps. Boxes: ${[...labels].join(', ')}`);

if (!deckDir) {
  console.error(`\nnote: no deck dir given; js/deck-source.js not written (needed for the "m" popup)`);
}
