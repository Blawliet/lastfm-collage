import { getTop, fromImport } from './lastfm.js';
import { bookmarkletHref, consoleCode } from './bookmarklet.js';
import {
  defaultImage, searchArtists, artistAlbums, searchAlbums, searchTracks, norm,
} from './deezer.js';
import { proxied, renderCollage, renderStory, textLines } from './collage.js';
import {
  t, fmt, LANGS, getLang, setLang, onLangChange, applyI18n, locale,
} from './i18n.js';

const $ = (sel) => document.querySelector(sel);

// ---------- Armazenamento local (tolerante a falhas) ----------
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem armazenamento */ }
  },
};

const prefs = Object.assign({
  user: '', key: '', kind: 'albums', period: '7day', n: 5,
  showName: true, showArtist: true, showPlays: true, showRank: false, tile: 500,
  format: 'square', storyTitle: '',
}, store.get('sg:prefs', {}));

// Imagens escolhidas manualmente ficam lembradas por item.
const overrides = store.get('sg:overrides', {});
const savePrefs = () => store.set('sg:prefs', prefs);
const saveOverrides = () => store.set('sg:overrides', overrides);

// Dados importados pelo favorito.
let dataset = store.get('sg:dataset', null);
const mode = () => (prefs.user && prefs.key ? 'api' : 'import');
const dataUser = () => (mode() === 'api' ? prefs.user : dataset?.user || '');
const dataPeriod = () => (mode() === 'api' ? t(`p.${prefs.period}`) : periodText(dataset));
// Rótulo do período no idioma atual (dados antigos só têm o texto pronto).
const periodText = (d) => (d?.period ? t(`pi.${d.period.c}`, { year: d.period.y }) : d?.label || '');

const kindLabel = (k = prefs.kind) => t(`kinds.${k}`);
const EXTRA = 15; // itens a mais para repor quando você remove algum

let items = [];
let loadedFor = '';
let token = 0;

const visible = () => items.filter((i) => !i.hidden).slice(0, prefs.n * prefs.n);

// ---------- Controles ----------
function bindRadio(groupSel, key, onChange) {
  const group = $(groupSel);
  const sync = () => group.querySelectorAll('button').forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.value === prefs[key]));
  });
  group.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    prefs[key] = btn.dataset.value;
    savePrefs();
    sync();
    onChange?.();
  });
  sync();
}

function bindToggle(sel, key) {
  const el = $(sel);
  el.checked = prefs[key];
  el.addEventListener('change', () => { prefs[key] = el.checked; savePrefs(); renderGrid(); });
}

function updateSizeHint() {
  const px = prefs.n * prefs.tile;
  $('#size-hint').textContent = t('size.final', { px });
}

function updateArtistToggle() {
  $('#artist-toggle').classList.toggle('disabled', prefs.kind === 'artists');
  $('#show-artist').disabled = prefs.kind === 'artists';
}

bindRadio('#kind', 'kind', () => { updateArtistToggle(); load(); });
bindRadio('#period', 'period', () => { if (items.length) load(); });
bindToggle('#show-name', 'showName');
bindToggle('#show-artist', 'showArtist');
bindToggle('#show-plays', 'showPlays');
bindToggle('#show-rank', 'showRank');

// ---------- Enquadramento ----------
const framing = store.get('sg:framing', {});
const saveFraming = () => store.set('sg:framing', framing);
const defaultFrame = (it) => ({ x: 0.5, y: it.kind === 'artists' ? 0.3 : 0.5, z: 1 });
function getFrame(it) {
  const f = framing[it.id];
  return f && f.url === it.image ? { x: f.x, y: f.y, z: f.z } : defaultFrame(it);
}
function setFrame(it, f) {
  framing[it.id] = { url: it.image, x: f.x, y: f.y, z: f.z };
  saveFraming();
}
const frameStyle = (f) => {
  const pos = `${(f.x * 100).toFixed(2)}% ${(f.y * 100).toFixed(2)}%`;
  return `object-position:${pos};transform-origin:${pos};transform:scale(${f.z})`;
};

let adjusting = false;
const adjustBtn = $('#adjust');
adjustBtn.addEventListener('click', () => {
  adjusting = !adjusting;
  adjustBtn.setAttribute('aria-pressed', String(adjusting));
  adjustBtn.textContent = t(adjusting ? 'btn.adjustDone' : 'btn.adjust');
  renderGrid();
});
updateArtistToggle();

const gridInput = $('#grid');
gridInput.value = prefs.n;
const setGridLabel = () => { $('#grid-label').textContent = `${prefs.n} × ${prefs.n}`; };
setGridLabel();
gridInput.addEventListener('input', () => {
  prefs.n = Number(gridInput.value);
  setGridLabel();
  updateSizeHint();
  if (items.length) renderGrid();
});
gridInput.addEventListener('change', () => {
  savePrefs();
  if (mode() === 'api' && items.length && items.filter((i) => !i.hidden).length < prefs.n * prefs.n) load();
  else resolveImages();
});

const tileSelect = $('#tile-size');
tileSelect.value = String(prefs.tile);
tileSelect.addEventListener('change', () => { prefs.tile = Number(tileSelect.value); savePrefs(); updateSizeHint(); });
updateSizeHint();

$('#fetch').addEventListener('click', () => load(true));
$('#download').addEventListener('click', download);

// ---------- Configurações ----------
const settings = $('#settings');
function openSettings() {
  $('#cfg-user').value = prefs.user;
  $('#cfg-key').value = prefs.key;
  settings.showModal();
}
$('#open-settings').addEventListener('click', openSettings);
settings.addEventListener('close', () => {
  if (settings.returnValue !== 'save') return;
  prefs.user = $('#cfg-user').value.trim();
  prefs.key = $('#cfg-key').value.trim();
  savePrefs();
  updateUserLabel();
  updateSourceUI();
  load(true);
});
function updateUserLabel() { $('#user-label').textContent = mode() === 'api' ? t('user.api', { user: prefs.user }) : t('user.apiMode'); }
updateUserLabel();

function updateSourceUI() {
  const api = mode() === 'api';
  $('#period-section').hidden = !api;
  $('#fetch').hidden = !api;
  $('#open-import').hidden = api;
  const info = $('#source-info');
  if (api) {
    info.innerHTML = t('data.api', { user: escapeHTML(prefs.user) });
  } else if (dataset) {
    const when = new Date(dataset.at).toLocaleDateString(locale());
    info.innerHTML = `<strong>${escapeHTML(dataset.user)}</strong> · ${escapeHTML(periodText(dataset))}<br><span class="hint">${t('data.imported', { date: when })}</span>`;
    $('#open-import').textContent = t('import.again');
  } else {
    info.textContent = t('data.none');
    $('#open-import').textContent = t('import.open');
  }
}

// ---------- Importação ----------
const importDialog = $('#import');
const siteUrl = location.origin + location.pathname.replace(/index\.html$/, '');
const bm = $('#bookmarklet');
bm.href = bookmarkletHref(siteUrl);
bm.addEventListener('click', (e) => {
  e.preventDefault();
  alert(t('import.dragAlert'));
});
$('#open-import').addEventListener('click', () => importDialog.showModal());
$('#import-close').addEventListener('click', () => importDialog.close());
// Abre as instruções do celular certo (iPadOS se apresenta como Mac com toque).
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
if (matchMedia('(pointer: coarse)').matches) $(isIOS ? '#ios-steps' : '#mobile-steps').open = true;
document.querySelectorAll('.copy-bookmark').forEach((btn) => btn.addEventListener('click', async (e) => {
  try {
    await navigator.clipboard.writeText(bookmarkletHref(siteUrl));
    e.target.textContent = t('btn.copied');
  } catch {
    prompt(t('prompt.copy'), bookmarkletHref(siteUrl));
  }
  setTimeout(() => { e.target.textContent = t('btn.copyBookmark'); }, 2500);
}));
$('#copy-code').addEventListener('click', async (e) => {
  try {
    await navigator.clipboard.writeText(consoleCode(siteUrl));
    e.target.textContent = t('btn.copied');
  } catch {
    e.target.textContent = t('btn.copyFail');
  }
  setTimeout(() => { e.target.textContent = t('btn.copyCode'); }, 2500);
});

function readHashImport() {
  const m = location.hash.match(/^#import=(.+)$/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const data = JSON.parse(decodeURIComponent(m[1]));
    if (!data?.user || !Array.isArray(data.albums)) throw new Error();
    dataset = data;
    store.set('sg:dataset', dataset);
    loadedFor = '';
  } catch {
    status(t('err.importRead'), true);
  }
}

// ---------- Status ----------
function status(html, isError = false) {
  const el = $('#status');
  el.innerHTML = html;
  el.classList.toggle('error', isError);
}

// ---------- Busca ----------
function applyList(list, key) {
  // Mantém ordem/remoções feitas antes, se for o mesmo recorte.
  const previous = key === loadedFor ? new Map(items.map((i) => [i.id, i])) : new Map();
  items = list.map((it) => {
    const old = previous.get(it.id);
    return old ? { ...it, image: old.image, hidden: old.hidden } : it;
  });
  loadedFor = key;
}

async function load(force = false) {
  const needed = prefs.n * prefs.n;
  if (mode() === 'import') {
    if (!dataset) { status(t('status.start')); return; }
    token++;
    applyList(fromImport(dataset, prefs.kind), `import|${dataset.at}|${prefs.kind}`);
    if (!items.length) {
      status(t('err.noItems', { kind: kindLabel() }), true);
      renderGrid();
      return;
    }
    renderGrid();
    await resolveImages();
    return;
  }
  const key = `${prefs.user}|${prefs.kind}|${prefs.period}`;
  if (!force && key === loadedFor && items.filter((i) => !i.hidden).length >= needed) {
    renderGrid();
    resolveImages();
    return;
  }
  const my = ++token;
  status(t('status.fetching', { kind: kindLabel(), period: t(`p.${prefs.period}`) }));
  $('#fetch').disabled = true;
  try {
    const list = await getTop(prefs.kind, {
      user: prefs.user, key: prefs.key, period: prefs.period, limit: Math.min(needed + EXTRA, 200),
    });
    if (my !== token) return;
    applyList(list, key);
    if (!items.length) {
      status(t('err.noScrobbles', { period: t(`p.${prefs.period}`) }), true);
      renderGrid();
      return;
    }
    renderGrid();
    await resolveImages();
  } catch (err) {
    if (my === token) status(err.message, true);
  } finally {
    if (my === token) $('#fetch').disabled = false;
  }
}

async function resolveImages() {
  const my = token;
  const todo = visible().filter((it) => !it.image && !it.resolving);
  if (!todo.length) { readyStatus(); return; }
  let done = 0;
  const total = todo.length;
  status(t('status.images', { done: 0, total }));
  await Promise.all(todo.map(async (it) => {
    it.resolving = true;
    try {
      it.image = overrides[it.id] || await defaultImage(it);
    } catch { it.image = it.lfmImage; }
    it.resolving = false;
    if (my !== token) return;
    done++;
    updateTile(it);
    if (done < total) status(t('status.images', { done, total }));
  }));
  if (my === token) readyStatus();
}

function readyStatus() {
  const v = visible();
  const missing = v.length < prefs.n * prefs.n
    ? ` ${t('status.few', { count: v.length, kind: kindLabel() })}` : '';
  status(`<strong>${escapeHTML(dataUser())}</strong> · ${kindLabel()} · ${escapeHTML(dataPeriod())}.${missing}`);
  $('#download').disabled = !v.length;
  $('#share-link').disabled = !v.length;
}

// ---------- Grid ----------
const grid = $('#collage');
let dragId = null;

function tileHTML(it) {
  const lines = textLines(it, prefs).map((l) => (
    `<span class="line" style="--s:${l.scale};--a:${l.alpha};--w:${l.weight}">${escapeHTML(l.text)}</span>`
  )).join('');
  const img = it.image
    ? `<img src="${escapeAttr(proxied(it.image, 600))}" alt="" loading="lazy" draggable="false" style="${frameStyle(getFrame(it))}">`
    : `<span class="placeholder${it.resolving || !it.image ? ' loading' : ''}">${escapeHTML(it.name.slice(0, 1).toUpperCase())}</span>`;
  return `${img}
    ${prefs.showRank ? `<span class="rank">${it.position}</span>` : ''}
    ${lines ? `<span class="caption">${lines}</span>` : ''}
    ${adjusting && it.image ? `<span class="zoom-ctl"><span role="button" data-z="out" aria-label="${t('zoom.out')}">−</span><span role="button" data-z="in" aria-label="${t('zoom.in')}">+</span></span>` : ''}`;
}

function renderGrid() {
  const v = visible();
  grid.style.setProperty('--n', prefs.n);
  grid.innerHTML = '';
  v.forEach((it, i) => {
    it.position = i + 1;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'tile';
    el.dataset.id = it.id;
    el.draggable = !adjusting;
    el.setAttribute('aria-label', t('tile.aria', { name: `${it.name}${it.artist ? `, ${it.artist}` : ''}` }));
    el.innerHTML = tileHTML(it);
    grid.appendChild(el);
  });
  $('#tip').hidden = !v.length;
  grid.classList.toggle('adjusting', adjusting);
  $('#tip').textContent = adjusting
    ? t('tip.adjust')
    : t('tip.normal');
  $('#download').disabled = !v.length;
  $('#share-link').disabled = !v.length;
}

function updateTile(it) {
  const el = grid.querySelector(`[data-id="${CSS.escape(it.id)}"]`);
  if (el) el.innerHTML = tileHTML(it);
}

grid.addEventListener('click', (e) => {
  if (adjusting) return;
  const el = e.target.closest('.tile');
  if (el) openPicker(items.find((i) => i.id === el.dataset.id));
});
grid.addEventListener('dragstart', (e) => {
  const el = e.target.closest('.tile');
  if (!el) return;
  dragId = el.dataset.id;
  el.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
});
grid.addEventListener('dragend', () => {
  dragId = null;
  grid.querySelectorAll('.dragging, .over').forEach((n) => n.classList.remove('dragging', 'over'));
});
grid.addEventListener('dragover', (e) => {
  const el = e.target.closest('.tile');
  if (!el || !dragId) return;
  e.preventDefault();
  grid.querySelectorAll('.over').forEach((n) => n.classList.remove('over'));
  if (el.dataset.id !== dragId) el.classList.add('over');
});
grid.addEventListener('drop', (e) => {
  const el = e.target.closest('.tile');
  if (!el || !dragId || el.dataset.id === dragId) return;
  e.preventDefault();
  const a = items.findIndex((i) => i.id === dragId);
  const b = items.findIndex((i) => i.id === el.dataset.id);
  [items[a], items[b]] = [items[b], items[a]];
  renderGrid();
});

// ---------- Ajuste de enquadramento (arrastar e zoom) ----------
const itemOf = (el) => items.find((i) => i.id === el.dataset.id);
function applyFrame(el, f) {
  const img = el.querySelector('img');
  if (img) img.style.cssText = frameStyle(f);
}
function zoomTile(el, factor) {
  const it = itemOf(el);
  if (!it?.image) return;
  const f = getFrame(it);
  f.z = Math.min(4, Math.max(1, f.z * factor));
  setFrame(it, f);
  applyFrame(el, f);
}

let pan = null;
grid.addEventListener('pointerdown', (e) => {
  if (!adjusting || e.target.closest('[data-z]')) return;
  const el = e.target.closest('.tile');
  const img = el?.querySelector('img');
  if (!img || !img.naturalWidth) return;
  e.preventDefault();
  el.setPointerCapture(e.pointerId);
  const it = itemOf(el);
  pan = { el, it, sx: e.clientX, sy: e.clientY, f: getFrame(it), img };
  el.classList.add('panning');
});
grid.addEventListener('pointermove', (e) => {
  if (!pan) return;
  const { el, f, img } = pan;
  const T = el.clientWidth;
  const r = Math.max(T / img.naturalWidth, T / img.naturalHeight) * f.z;
  // Quanto a imagem sobra além do quadrado em cada eixo (em px da prévia).
  const overX = img.naturalWidth * r - T;
  const overY = img.naturalHeight * r - T;
  const nf = { ...f };
  if (overX > 0.5) nf.x = Math.min(1, Math.max(0, f.x - (e.clientX - pan.sx) / overX));
  if (overY > 0.5) nf.y = Math.min(1, Math.max(0, f.y - (e.clientY - pan.sy) / overY));
  pan.next = nf;
  applyFrame(el, nf);
});
const endPan = () => {
  if (!pan) return;
  if (pan.next) setFrame(pan.it, pan.next);
  pan.el.classList.remove('panning');
  pan = null;
};
grid.addEventListener('pointerup', endPan);
grid.addEventListener('pointercancel', endPan);
grid.addEventListener('wheel', (e) => {
  if (!adjusting) return;
  const el = e.target.closest('.tile');
  if (!el) return;
  e.preventDefault();
  zoomTile(el, Math.exp(-e.deltaY * 0.0015));
}, { passive: false });
grid.addEventListener('click', (e) => {
  const z = e.target.closest('[data-z]');
  if (!adjusting || !z) return;
  zoomTile(z.closest('.tile'), z.dataset.z === 'in' ? 1.15 : 1 / 1.15);
});
grid.addEventListener('dblclick', (e) => {
  if (!adjusting || e.target.closest('[data-z]')) return;
  const el = e.target.closest('.tile');
  const it = el && itemOf(el);
  if (!it) return;
  delete framing[it.id];
  saveFraming();
  applyFrame(el, getFrame(it));
});

// ---------- Seletor de imagem ----------
const picker = $('#picker');
let current = null;

function section(title, options) {
  if (!options.length) return '';
  const seen = new Set();
  const cards = options.filter((o) => (seen.has(o.url) ? false : seen.add(o.url))).map((o) => `
    <button type="button" class="option${o.url === current.image ? ' selected' : ''}" data-url="${escapeAttr(o.url)}">
      <img src="${escapeAttr(proxied(o.url, 240))}" alt="" loading="lazy">
      <span>${escapeHTML(o.name || '')}</span>
    </button>`).join('');
  return `<h3>${title}</h3><div class="options">${cards}</div>`;
}

async function openPicker(it) {
  if (!it) return;
  current = it;
  $('#picker-kind').textContent = t('picker.meta', { kind: t(`kind1.${it.kind}`), pos: it.position, scrobbles: t('scrobbles', { count: it.plays }) });
  $('#picker-title').textContent = it.artist ? `${it.name} · ${it.artist}` : it.name;
  $('#custom-url').value = '';
  const artistForGallery = it.artist || it.name;
  $('#picker-gallery').href = `https://www.last.fm/music/${encodeURIComponent(artistForGallery).replace(/%20/g, '+')}/+images`;
  const body = $('#picker-body');
  body.innerHTML = `<p class="loading-text">${t('picker.searching')}</p>`;
  picker.showModal();

  const artistName = it.artist || it.name;
  try {
    const [own, artists] = await Promise.all([
      it.kind === 'albums' ? searchAlbums(it.artist, it.name)
        : it.kind === 'tracks' ? searchTracks(it.artist, it.name) : Promise.resolve([]),
      searchArtists(artistName, 10),
    ]);
    // Só aceita resultados do Deezer com o nome exato do artista.
    const exact = artists.filter((a) => norm(a.name) === norm(artistName));
    const best = exact[0] || null;
    const discography = best ? await artistAlbums(best.id) : [];
    const galleryRaw = dataset?.galleries?.[norm(artistName)];
    const gallery = (galleryRaw || []).map((h, i) => ({ name: `Last.fm ${i + 1}`, url: `https://lastfm.freetls.fastly.net/i/u/${h}` }));
    let galleryNote = '';
    if (mode() === 'import' && !galleryRaw) {
      galleryNote = `<p class="hint">${t('picker.reimport')}</p>`;
    } else if (mode() === 'import' && !galleryRaw.length) {
      galleryNote = `<p class="hint">${t('picker.galleryEmpty', { diag: escapeHTML(JSON.stringify(dataset.gdiag || {})) })}</p>`;
    }
    if (current !== it) return;

    const ownOptions = [
      ...(it.lfmImage ? [{ name: 'Last.fm', url: it.lfmImage }] : []),
      ...own,
    ];
    const artistPhotos = exact.map((a) => ({ name: 'Deezer', url: a.url }));
    const photos = [...(it.kind === 'artists' ? ownOptions : []), ...gallery, ...artistPhotos];
    const html = it.kind === 'artists'
      ? section(t('sec.artistPhotos'), photos) + galleryNote + section(t('sec.discography'), discography)
      : section(t(it.kind === 'albums' ? 'sec.thisAlbum' : 'sec.thisTrack'), ownOptions)
        + section(t('sec.artistPhotos'), photos)
        + section(t('sec.otherCovers'), discography);
    body.innerHTML = html || `<p class="loading-text">${t('picker.nothing')}</p>`;
  } catch (err) {
    if (current === it) body.innerHTML = `<p class="loading-text">${t('picker.error', { msg: escapeHTML(err.message) })}</p>`;
  }
}

function choose(url) {
  if (!current) return;
  current.image = url;
  // Arquivos enviados são grandes demais para guardar; só links ficam lembrados.
  if (!url.startsWith('data:')) { overrides[current.id] = url; saveOverrides(); }
  updateTile(current);
  picker.close();
}

$('#picker-body').addEventListener('click', (e) => {
  const opt = e.target.closest('.option');
  if (opt) choose(opt.dataset.url);
});
$('#picker-close').addEventListener('click', () => picker.close());
picker.addEventListener('click', (e) => { if (e.target === picker) picker.close(); });
picker.addEventListener('close', () => { current = null; });

$('#url-form').addEventListener('submit', (e) => {
  e.preventDefault();
  let url = $('#custom-url').value.trim();
  // Página de foto da galeria do Last.fm: .../music/Artista/+images/<código>
  const page = url.match(/last\.fm\/.*\/\+images\/([0-9a-f]{32})/i);
  if (page) url = `https://lastfm.freetls.fastly.net/i/u/${page[1]}.jpg`;
  if (/^https?:\/\//.test(url)) choose(url);
});
$('#custom-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => choose(reader.result);
  reader.readAsDataURL(file);
  e.target.value = '';
});
$('#picker-reset').addEventListener('click', async () => {
  const it = current;
  if (!it) return;
  delete overrides[it.id];
  saveOverrides();
  picker.close();
  it.image = null;
  it.resolving = true;
  updateTile(it);
  try { it.image = await defaultImage(it); } catch { it.image = it.lfmImage; }
  it.resolving = false;
  updateTile(it);
});
$('#picker-hide').addEventListener('click', () => {
  if (!current) return;
  current.hidden = true;
  picker.close();
  renderGrid();
  resolveImages();
});

// ---------- Formato ----------
function applyFormat() {
  document.body.classList.toggle('fmt-story', prefs.format === 'story');
  $('#story-title').placeholder = defaultTitle();
}
function defaultTitle() {
  const year = (dataPeriod().match(/\b(20\d\d)\b/) || [])[1];
  return year ? t('story.title', { year }) : dataPeriod() || t('story.titleFallback');
}
bindRadio('#format', 'format', applyFormat);
const titleInput = $('#story-title');
titleInput.value = prefs.storyTitle || '';
titleInput.addEventListener('input', () => { prefs.storyTitle = titleInput.value; savePrefs(); });

function storyMeta(v) {
  const total = v.reduce((sum, it) => sum + it.plays, 0);
  const user = dataUser();
  return {
    eyebrow: t('story.eyebrow', { n: v.length, kind: kindLabel() }),
    title: prefs.storyTitle?.trim() || defaultTitle(),
    footer: t('story.footer', { scrobbles: t('scrobbles', { count: total }), n: v.length, kind: kindLabel() }),
    credit: user ? `last.fm/user/${user}` : 'Scrobble Grid',
  };
}

// ---------- Gerar imagem ----------
const slug = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const resultDialog = $('#result');
let result = null;

async function download() {
  const v = visible();
  if (!v.length) return;
  const btn = $('#download');
  btn.disabled = true;
  btn.textContent = t('btn.generating');
  try {
    const framed = v.map((it) => ({ ...it, frame: getFrame(it) }));
    const story = prefs.format === 'story';
    const canvas = story
      ? await renderStory(framed, { ...prefs }, storyMeta(v))
      : await renderCollage(framed, { ...prefs });
    const blob = await new Promise((res, rej) => {
      try { canvas.toBlob((b) => (b ? res(b) : rej(new Error('vazio'))), 'image/png'); } catch (e) { rej(e); }
    });
    const name = `scrobble-grid_${slug(dataUser())}_${prefs.kind}_${slug(dataPeriod())}_${story ? 'story' : `${prefs.n}x${prefs.n}`}.png`;
    if (result) URL.revokeObjectURL(result.url);
    result = { blob, name, url: URL.createObjectURL(blob), file: new File([blob], name, { type: 'image/png' }) };
    $('#result-img').src = result.url;
    const canShare = !!navigator.canShare?.({ files: [result.file] });
    $('#result-share').hidden = !canShare;
    $('#result-hint').textContent = canShare
      ? t('result.hintShare')
      : t('result.hintNoShare');
    resultDialog.showModal();
  } catch {
    status(t('err.generate'), true);
  } finally {
    btn.disabled = false;
    btn.textContent = t('btn.generate');
  }
}

$('#result-close').addEventListener('click', () => resultDialog.close());
$('#result-download').addEventListener('click', () => {
  if (!result) return;
  const a = document.createElement('a');
  a.href = result.url;
  a.download = result.name;
  a.click();
});
$('#result-share').addEventListener('click', async () => {
  if (!result) return;
  try {
    await navigator.share({ files: [result.file], title: storyMeta(visible()).title });
  } catch (err) {
    if (err?.name !== 'AbortError') toast(t('err.share'));
  }
});

function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

// ---------- Link para o celular ----------
// Guarda a collage montada (itens visíveis, fotos, enquadramentos e opções) no próprio link.
const b64url = {
  enc: (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (str) => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};
async function pack(obj) {
  const json = new TextEncoder().encode(JSON.stringify(obj));
  if (!window.CompressionStream) return `j${b64url.enc(json)}`;
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return `z${b64url.enc(new Uint8Array(await new Response(stream).arrayBuffer()))}`;
}
async function unpack(str) {
  const bytes = b64url.dec(str.slice(1));
  if (str[0] === 'j') return JSON.parse(new TextDecoder().decode(bytes));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(stream).text());
}

$('#share-link').addEventListener('click', async () => {
  const v = visible();
  if (!v.length) return;
  const skipped = v.filter((it) => it.image?.startsWith('data:')).length;
  const state = {
    v: 1, u: dataUser(), l: dataPeriod(), p: mode() === 'import' ? dataset?.period : undefined, k: prefs.kind, n: prefs.n, f: prefs.format, t: prefs.storyTitle || '',
    o: [prefs.showName, prefs.showArtist, prefs.showPlays, prefs.showRank].map(Number).join(''),
    i: v.map((it) => {
      const f = getFrame(it);
      const img = it.image && !it.image.startsWith('data:') ? it.image : '';
      return [it.name, it.artist || '', it.plays, img, +f.x.toFixed(3), +f.y.toFixed(3), +f.z.toFixed(3)];
    }),
  };
  const url = `${siteUrl}#s=${await pack(state)}`;
  const note = skipped ? ` ${t('link.skipped', { n: skipped })}` : '';
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ url, title: 'Scrobble Grid' }); return; } catch { /* cai para copiar */ }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast(`${t('link.copied')}${note}`);
  } catch {
    prompt(t('prompt.copyLink'), url);
  }
});

async function readSharedState(str) {
  const s = await unpack(str);
  const kind = s.k;
  const rows = s.i.map(([name, artist, plays, img]) => [name, artist, plays, img]);
  dataset = { v: 1, user: s.u, label: s.l, period: s.p, at: new Date().toISOString(), albums: [], artists: [], tracks: [], shared: true };
  dataset[kind] = rows;
  store.set('sg:dataset', dataset);
  // Enquadramentos e imagens exatamente como foram montados.
  fromImport(dataset, kind).forEach((it, idx) => {
    const [, , , , x, y, z] = s.i[idx];
    delete overrides[it.id];
    if (it.lfmImage) framing[it.id] = { url: it.lfmImage, x, y, z };
  });
  saveOverrides();
  saveFraming();
  const [nm, ar, pl, rk] = s.o.split('').map((c) => c === '1');
  Object.assign(prefs, {
    kind, n: s.n, format: s.f || 'square', storyTitle: s.t || '',
    showName: nm, showArtist: ar, showPlays: pl, showRank: rk, user: '', key: '',
  });
  savePrefs();
  location.reload();
}

// ---------- Util ----------
function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const escapeAttr = escapeHTML;

// ---------- Idioma ----------
const langSelect = $('#lang');
langSelect.innerHTML = Object.entries(LANGS).map(([code, name]) => `<option value="${code}">${name}</option>`).join('');
langSelect.value = getLang();
langSelect.addEventListener('change', () => setLang(langSelect.value));

function translateStatic() {
  applyI18n();
  document.querySelectorAll('#tile-size option').forEach((o) => { o.textContent = t('size.opt', { px: o.dataset.px }); });
  adjustBtn.textContent = t(adjusting ? 'btn.adjustDone' : 'btn.adjust');
  updateSizeHint();
  updateUserLabel();
  updateSourceUI();
  applyFormat();
}
onLangChange(() => {
  translateStatic();
  if (items.length) { renderGrid(); readyStatus(); } else load();
});
translateStatic();

// ---------- Início ----------
const shared = location.hash.match(/^#s=(.+)$/);
if (shared) {
  history.replaceState(null, '', location.pathname + location.search);
  try { await readSharedState(shared[1]); } catch { status(t('err.badLink'), true); }
}
readHashImport();
applyFormat();
updateSourceUI();
load();
