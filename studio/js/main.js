// Art Studio: wiring between the controls, the art sources and the preview.

import { createPreview, } from './preview.js';
import {
  STYLES, FINISH, buildGrid, styleSource, imageSource, dataSource,
  parseNpy, parseCsv, toArtJson, fromArtJson, emptyEdges,
} from './sources.js';

const $ = (id) => document.getElementById(id);

// ---------- state ----------
const state = {
  kind: 'pattern',
  style: 'ripples',
  params: Object.fromEntries(Object.entries(STYLES).map(([k, s]) => [k, Object.fromEntries(Object.entries(s.params).map(([p, d]) => [p, d.value]))])),
  finish: Object.fromEntries(Object.entries(FINISH).map(([k, d]) => [k, d.value])),
  seed: 7,
  image: { bitmap: null, name: '', invert: false, zoom: 1, panX: 0, panY: 0 },
  data: { arr: null, name: '', invert: false, zoom: 1, panX: 0, panY: 0 },
  fixed: null,   // an art.json opened as-is (made from an image or data we don't have)
};
const finishDefaults = { pattern: { cloudMask: 1 }, image: { cloudMask: 0.25 }, data: { cloudMask: 0.25 } };
let grid = null, posts = [], site = null;
let notice = null;   // a message to show once, after the next rebuild

// ---------- controls ----------
function slider(host, key, def, get, set) {
  const id = `s-${host.id}-${key}`;
  const wrap = document.createElement('label');
  const fmt = (v) => (def.step >= 1 ? String(Math.round(v)) : Number(v).toFixed(def.step < 0.1 ? 2 : 1));
  wrap.innerHTML = `<span class="row"><span></span><output></output></span><input type="range" id="${id}" min="${def.min}" max="${def.max}" step="${def.step}">${def.note ? '<span class="hint"></span>' : ''}`;
  wrap.querySelector('.row span').textContent = def.label;
  if (def.note) wrap.querySelector('.hint').textContent = def.note;
  const input = wrap.querySelector('input'), out = wrap.querySelector('output');
  input.value = get(); out.textContent = fmt(get());
  input.addEventListener('input', () => { set(Number(input.value)); out.textContent = fmt(input.value); update(); });
  host.append(wrap);
  return { sync() { input.value = get(); out.textContent = fmt(get()); } };
}

function select(host, key, def, get, set) {
  const wrap = document.createElement('label');
  wrap.innerHTML = '<span class="row"><span></span></span><select></select>';
  wrap.querySelector('.row span').textContent = def.label;
  const sel = wrap.querySelector('select');
  for (const [v, text] of Object.entries(def.options)) sel.add(new Option(text, v));
  sel.value = get();
  sel.addEventListener('change', () => { set(sel.value); update(); });
  host.append(wrap);
  return { sync() { sel.value = get(); } };
}

function checkbox(host, label, get, set) {
  const wrap = document.createElement('label');
  wrap.className = 'check';
  wrap.innerHTML = '<input type="checkbox"> <span></span>';
  wrap.querySelector('span').textContent = label;
  const box = wrap.querySelector('input');
  box.checked = get();
  box.addEventListener('change', () => { set(box.checked); update(); });
  host.append(wrap);
  return { sync() { box.checked = get(); } };
}

let styleControls = [];
function buildStyleControls() {
  const host = $('styleParams');
  host.innerHTML = '';
  const s = STYLES[state.style];
  $('styleNote').textContent = s.note;
  styleControls = Object.entries(s.params).map(([k, d]) =>
    slider(host, k, d, () => state.params[state.style][k], (v) => (state.params[state.style][k] = v)));
}

for (const [k, s] of Object.entries(STYLES)) $('style').add(new Option(s.label, k));
$('style').addEventListener('change', () => { state.style = $('style').value; buildStyleControls(); update(); });

const finishControls = Object.entries(FINISH).map(([k, d]) =>
  (d.options ? select : slider)($('finishParams'), k, d, () => state.finish[k], (v) => (state.finish[k] = v)));

const framing = {
  zoom: { label: 'Zoom', min: 1, max: 4, step: 0.05 },
  panX: { label: 'Move left ↔ right', min: -1, max: 1, step: 0.01 },
  panY: { label: 'Move up ↕ down', min: -1, max: 1, step: 0.01 },
};
const imageControls = [checkbox($('imgParams'), 'Invert (light parts become dense)', () => state.image.invert, (v) => (state.image.invert = v)),
  ...Object.entries(framing).map(([k, d]) => slider($('imgParams'), k, d, () => state.image[k], (v) => (state.image[k] = v)))];
const dataControls = [checkbox($('dataParams'), 'Invert (small values become dense)', () => state.data.invert, (v) => (state.data.invert = v)),
  ...Object.entries(framing).map(([k, d]) => slider($('dataParams'), k, d, () => state.data[k], (v) => (state.data[k] = v)))];

function setKind(kind, { keepFinish = false } = {}) {
  state.kind = kind;
  state.fixed = null;
  for (const k of ['pattern', 'image', 'data']) {
    $(`k-${k}`).setAttribute('aria-pressed', String(k === kind));
    $(`pane-${k}`).hidden = k !== kind;
  }
  if (!keepFinish) { Object.assign(state.finish, finishDefaults[kind]); finishControls.forEach((c) => c.sync()); }
  update();
}
for (const k of ['pattern', 'image', 'data']) $(`k-${k}`).addEventListener('click', () => setKind(k));

$('seed').addEventListener('input', () => { state.seed = Math.max(1, Number($('seed').value) | 0); update(); });
$('reseed').addEventListener('click', () => { state.seed = 1 + Math.floor(Math.random() * 99999); $('seed').value = state.seed; update(); });

// ---------- files ----------
function wireDrop(dropId, inputId, onFile) {
  const drop = $(dropId), input = $(inputId);
  input.addEventListener('change', () => input.files[0] && onFile(input.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); });
  drop.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) onFile(f); });
}

wireDrop('imgDrop', 'imgFile', async (file) => {
  try {
    state.image.bitmap = await createImageBitmap(file);
    state.image.name = file.name;
    $('imgDrop').classList.add('has');
    $('imgDrop').querySelector('span').textContent = file.name;
    update();
  } catch { say("That file couldn't be read as an image.", true); }
});

wireDrop('dataDrop', 'dataFile', async (file) => {
  try {
    const name = file.name.toLowerCase();
    if (name.endsWith('.json')) return openArt(JSON.parse(await file.text()), file.name);
    state.data.arr = name.endsWith('.npy') ? parseNpy(await file.arrayBuffer()) : parseCsv(await file.text());
    state.data.name = file.name;
    $('dataDrop').classList.add('has');
    $('dataDrop').querySelector('span').textContent = `${file.name} · ${state.data.arr.rows} × ${state.data.arr.cols}`;
    update();
  } catch (e) { say(`Couldn't read that file: ${e.message}`, true); }
});

function openArt(art, label) {
  const g = fromArtJson(art);
  const r = art.recipe;
  if (r && r.source === 'pattern' && STYLES[r.style]) {
    state.style = r.style;
    Object.assign(state.params[r.style], r.params || {});
    Object.assign(state.finish, r.finish || {});
    state.seed = r.seed || state.seed;
    $('style').value = state.style; $('seed').value = state.seed;
    buildStyleControls(); finishControls.forEach((c) => c.sync());
    setKind('pattern', { keepFinish: true });
    notice = `Opened ${label}. Its settings are restored, so you can keep adjusting.`;
  } else {
    state.fixed = g;
    notice = `Opened ${label}. It was made from ${r?.source === 'image' ? 'an image' : 'data'}, so open that file again to change it.`;
    update();
  }
}

// ---------- building + preview ----------
const stage = $('stage');
const preview = createPreview(stage);
let pending = 0;

function currentSource() {
  if (state.kind === 'pattern') return styleSource(state.style, state.params[state.style], state.seed);
  if (state.kind === 'image') return state.image.bitmap ? imageSource(state.image.bitmap, state.image) : null;
  return state.data.arr ? dataSource(state.data.arr, state.data) : null;
}

function update() {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(() => {
    if (state.fixed) grid = state.fixed;
    else {
      const src = currentSource();
      grid = src ? buildGrid(src, state.finish, state.seed) : null;
    }
    preview.setGrid(grid);
    report();
  });
}

function recipe() {
  return {
    source: state.kind,
    style: state.kind === 'pattern' ? state.style : undefined,
    params: state.kind === 'pattern' ? { ...state.params[state.style] } : undefined,
    file: state.kind === 'image' ? state.image.name : state.kind === 'data' ? state.data.name : undefined,
    framing: state.kind !== 'pattern' ? (({ invert, zoom, panX, panY }) => ({ invert, zoom, panX, panY }))(state[state.kind]) : undefined,
    finish: { ...state.finish },
    seed: state.seed,
    made: new Date().toISOString().slice(0, 10),
  };
}

function artJson() { return grid ? toArtJson(grid, state.fixed ? undefined : recipe()) : null; }

function say(msg, warn = false) {
  const s = $('status');
  s.textContent = '';
  const span = document.createElement('span');
  if (warn) span.className = 'warn';
  span.textContent = msg;
  s.append(span);
}

function report() {
  const slug = $('post').value;
  $('save').disabled = !grid || !slug || !site;
  if (notice) { say(notice); notice = null; return; }
  if (!grid) {
    return say(state.kind === 'image' ? 'Choose an image to start.' : state.kind === 'data' ? 'Choose a data file to start.' : '');
  }
  const kb = (JSON.stringify(artJson()).length / 1024).toFixed(1);
  const edges = emptyEdges(grid);
  if (edges.length) say(`${kb} KB · The art barely reaches the ${edges.join(' and ')} edge. Try more coverage, zoom, or less thinning.`, true);
  else say(`${kb} KB · Ready`);
}

// ---------- preview size, scroll, motion ----------
function fit() {
  const [w, h] = $('screen').value.split('x').map(Number);
  stage.style.width = `${w}px`; stage.style.height = `${h}px`;
  stage.classList.toggle('phone', w < 600);
  $('pTitle').style.fontSize = `${Math.min(52, Math.max(34, 0.046 * w))}px`;
  const area = $('main').getBoundingClientRect();
  const scale = Math.min((area.width - 48) / w, (area.height - 56) / h, 1);
  stage.style.transform = `scale(${scale})`;
  $('frame').style.width = `${w * scale}px`; $('frame').style.height = `${h * scale}px`;
  $('sizeNote').textContent = `${w} × ${h} shown at ${Math.round(scale * 100)}%`;
  preview.relayout();
  preview.setScroll(Number($('scroll').value));
}
$('screen').addEventListener('change', fit);
addEventListener('resize', fit);
$('scroll').addEventListener('input', () => {
  const q = Number($('scroll').value);
  $('scrollOut').textContent = q === 0 ? 'top' : q >= 1 ? 'text reached the top' : `${Math.round(q * 100)}%`;
  preview.setScroll(q);
});
$('motion').addEventListener('change', () => preview.setAnimate($('motion').checked));
$('title').addEventListener('input', () => { $('pTitle').textContent = $('title').value || ' '; preview.relayout(); preview.setScroll(Number($('scroll').value)); });

// ---------- posts, saving, downloading ----------
async function loadPosts() {
  try {
    const res = await fetch('/api/posts');
    const data = await res.json();
    site = data.site; posts = data.posts || [];
    if (data.name) $('pName').textContent = data.name;
    for (const p of posts) $('post').add(new Option(`${p.title}${p.hasArt ? '  · has art' : ''}`, p.slug));
    if (!site) say('Website not found, so Save is off. Download still works (see README).');
  } catch { say('Open this through studio.py to save straight into posts. Download still works.'); }
}

$('post').addEventListener('change', () => {
  const p = posts.find((x) => x.slug === $('post').value);
  $('loadArt').hidden = !p?.hasArt;
  if (p) { $('title').value = p.title; $('pTitle').textContent = p.title; preview.relayout(); preview.setScroll(Number($('scroll').value)); }
  report();
});

$('loadArt').addEventListener('click', async () => {
  const slug = $('post').value;
  try {
    const res = await fetch(`/api/art?post=${encodeURIComponent(slug)}`);
    if (!res.ok) throw new Error();
    openArt(await res.json(), `${slug}/art.json`);
  } catch { say("Couldn't open that post's art.", true); }
});

$('save').addEventListener('click', async () => {
  const slug = $('post').value, art = artJson();
  if (!slug || !art) return;
  const p = posts.find((x) => x.slug === slug);
  if (p?.hasArt && !confirmReplace(slug)) return;
  try {
    const res = await fetch(`/api/save?post=${encodeURIComponent(slug)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(art),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error);
    if (p) p.hasArt = true;
    say(`Saved to ${out.saved}. Your site's preview shows it now.`);
  } catch (e) { say(`Couldn't save: ${e.message || 'unknown error'}`, true); }
});

let armed = '';
function confirmReplace(slug) {
  // a second click within a few seconds replaces the existing art
  if (armed === slug) { armed = ''; return true; }
  armed = slug;
  say(`${slug} already has art. Click Save again to replace it.`, true);
  setTimeout(() => { if (armed === slug) armed = ''; }, 5000);
  return false;
}

$('download').addEventListener('click', () => {
  const art = artJson();
  if (!art) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(art)], { type: 'application/json' }));
  a.download = 'art.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

// ---------- start ----------
$('pDate').textContent = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
buildStyleControls();
await document.fonts.load('15px "Latin Modern Mono"');
await document.fonts.load('15px "Latin Modern Roman"');
preview.start();
fit();
update();
loadPosts();
