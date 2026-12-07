#!/usr/bin/env node
// Drive a deck in headless Chrome: screenshot every slide and step, and flag layout problems.
//
//   node shoot.mjs <deck-dir> <out-dir> [--size 1920x1080] [--from N] [--only N,M] [--settle MS] [--timeout S]
//
// Writes <out-dir>/NN-SS[-A].png (slide NN, step SS, arrow A when a step reveals several arrows)
// and prints one line per shot, with problems:
//   overflow-x / overflow-y  a container clips or scrolls its content, with the hidden amount
//   offscreen                ordinary-slide content runs below the hint strip / off the right edge
//   console / exception      JS errors and the deck's diagram-parse warnings
// Requires Google Chrome. Uses its own throwaway profile and a free debugging port.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

const args = process.argv.slice(2);
const [deckDir, outDir] = args;
if (!deckDir || !outDir) { console.error('usage: node shoot.mjs <deck-dir> <out-dir> [--size WxH] [--from N] [--only N,M] [--settle MS]'); process.exit(2); }
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const [W, H] = opt('size', '1920x1080').split('x').map(Number);
const settle = +opt('settle', '500'); // minimum wait per step; then waits for animations to finish
const fromSlide = +opt('from', '1');
const only = opt('only', '') ? new Set(opt('only').split(',').map(Number)) : null;
fs.mkdirSync(outDir, { recursive: true });

const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find(p => fs.existsSync(p));
if (!CHROME) { console.error('Google Chrome not found'); process.exit(2); }
const port = await new Promise(res => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-shoot-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--window-size=${W},${H}`,
  '--hide-scrollbars', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Watchdog: never hang an agent. Default 10 minutes; override with --timeout SECONDS.
const watchdog = setTimeout(() => {
  console.error(`shoot.mjs: timed out after ${opt('timeout', '600')}s`);
  chrome.kill(); process.exit(1);
}, +opt('timeout', '600') * 1000);
watchdog.unref();

let ws, opened;
for (let i = 0; i < 60 && !ws; i++) {
  try {
    const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
    if (page) {
      ws = new WebSocket(page.webSocketDebuggerUrl);
      opened = new Promise(r => ws.addEventListener('open', r)); // listen right away: 'open' can fire before the next await
      break;
    }
  } catch { }
  await sleep(200);
}
if (!ws) { console.error('could not connect to Chrome'); chrome.kill(); process.exit(1); }
await opened;
let id = 0; const pending = new Map(); let logs = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(`console: ${m.params.args.map(a => a.value ?? a.description).join(' ')}`);
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.result.value;
const key = async k => {
  const code = { ArrowRight: 39, ArrowLeft: 37 }[k];
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code });
};

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'file://' + path.resolve(deckDir, 'index.html') + `?slide=${fromSlide}` });
await sleep(1800);

// Wait until the slide transition and every CSS animation (arrows, rows, pops) has finished.
async function settleDown() {
  await sleep(Math.min(settle, 500));
  for (let t = 0; t < 40; t++) {
    const running = await evaluate(`document.getAnimations().filter(a => a.playState === 'running').length`);
    if (!running) break;
    await sleep(150);
  }
  await sleep(150);
}

const PROBE = `(() => {
  const s = document.querySelector('.slide.active');
  const out = [];
  // Any visible container that clips or scrolls its content (panels, cards, rounded table frames).
  const seen = new Set();
  s.querySelectorAll('*').forEach(p => {
    if (!p.offsetParent || seen.has(p)) return;
    const ov = getComputedStyle(p);
    if (ov.overflowX === 'visible' && ov.overflowY === 'visible') return;
    if (p.tagName === 'svg' || p.closest('svg')) return;
    const name = p.dataset.tables !== undefined ? 'tables' : p.classList.contains('fx-card') ? 'explanation'
      : (p.className && typeof p.className === 'string' ? p.className.split(' ')[0] : p.tagName.toLowerCase());
    const dx = p.scrollWidth - p.clientWidth, dy = p.scrollHeight - p.clientHeight;
    if (dx > 2) out.push('overflow-x ' + name + ' +' + dx + 'px');
    if (dy > 2) out.push('overflow-y ' + name + ' +' + dy + 'px');
    if (dx > 2 || dy > 2) p.querySelectorAll('*').forEach(c => seen.add(c));
  });
  if (!s.classList.contains('canvas-slide')) {
    // measure the content, not the full-screen section
    const els = s.querySelector('.slide-inner') ? [s.querySelector('.slide-inner')] : [...s.children];
    const bottom = Math.max(...els.map(e => e.getBoundingClientRect().bottom));
    const right = Math.max(...els.map(e => e.getBoundingClientRect().right));
    if (bottom > innerHeight - 48) out.push('offscreen bottom +' + Math.round(bottom - innerHeight + 48) + 'px');
    if (right > innerWidth) out.push('offscreen right +' + Math.round(right - innerWidth) + 'px');
  }
  return { counter: document.getElementById('counter').textContent, problems: out };
})()`;

let lastCounter = null, problems = 0, shots = 0;
for (let guard = 0; guard < 2000; guard++) {
  const st = await evaluate(PROBE);
  if (st.counter === lastCounter) break; // the last → changed nothing: end of deck
  lastCounter = st.counter;
  // step is a number ("step 5/22") or a sub-flow id ("step A5")
  const m = st.counter.match(/^(\d+) \/ \d+(?:.*?step ([A-Z]?\d+))?/);
  const slide = +m[1], step = m[2] || '0';
  const arrow = (st.counter.match(/arrow (\d+)\/\d+/) || [])[1]; // one frame per arrow inside a step
  if (!only || only.has(slide)) {
    const file = `${String(slide).padStart(2, '0')}-${step.padStart(2, '0')}${arrow ? `-${arrow}` : ''}.png`;
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(outDir, file), Buffer.from(r.result.data, 'base64'));
    shots++;
    const issues = [...st.problems, ...logs];
    problems += issues.length;
    console.log(`${file}  ${st.counter}${issues.length ? '  ⚠ ' + issues.join(' | ') : ''}`);
  }
  logs = [];
  await key('ArrowRight');
  await settleDown();
}
console.log(`\n${shots} screenshot(s) in ${outDir}, ${problems} problem(s).`);
ws.close();
const exited = new Promise(r => chrome.once('exit', r));
chrome.kill();
await Promise.race([exited, sleep(3000)]);
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold files; it's a temp dir */ }
process.exit(0);
