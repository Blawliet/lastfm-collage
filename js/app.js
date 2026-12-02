import { getTop } from './lastfm.js';
import {
  defaultImage, searchArtists, bestArtist, artistAlbums, searchAlbums, searchTracks,
} from './deezer.js';
import { proxied, renderCollage, textLines } from './collage.js';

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
}, store.get('sg:prefs', {}));

// Imagens escolhidas manualmente ficam lembradas por item.
const overrides = store.get('sg:overrides', {});
const savePrefs = () => store.set('sg:prefs', prefs);
const saveOverrides = () => store.set('sg:overrides', overrides);

const PERIOD_LABEL = {
  '7day': '7 dias', '1month': '1 mês', '3month': '3 meses',
  '6month': '6 meses', '12month': '1 ano', overall: 'sempre',
};
const KIND_LABEL = { albums: 'álbuns', artists: 'artistas', tracks: 'músicas' };
const KIND_SINGULAR = { albums: 'Álbum', artists: 'Artista', tracks: 'Música' };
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
  $('#size-hint').textContent = `Imagem final: ${px} × ${px} px`;
}

function updateArtistToggle() {
  $('#artist-toggle').classList.toggle('disabled', prefs.kind === 'artists');
  $('#show-artist').disabled = prefs.kind === 'artists';
}

bindRadio('#kind', 'kind', () => { updateArtistToggle(); if (items.length) load(); });
bindRadio('#period', 'period', () => { if (items.length) load(); });
bindToggle('#show-name', 'showName');
bindToggle('#show-artist', 'showArtist');
bindToggle('#show-plays', 'showPlays');
bindToggle('#show-rank', 'showRank');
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
  if (items.length && items.filter((i) => !i.hidden).length < prefs.n * prefs.n) load();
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
  load(true);
});
function updateUserLabel() { $('#user-label').textContent = prefs.user || 'Configurar'; }
updateUserLabel();

// ---------- Status ----------
function status(html, isError = false) {
  const el = $('#status');
  el.innerHTML = html;
  el.classList.toggle('error', isError);
}

// ---------- Busca ----------
async function load(force = false) {
  if (!prefs.user || !prefs.key) { openSettings(); return; }
  const needed = prefs.n * prefs.n;
  const key = `${prefs.user}|${prefs.kind}|${prefs.period}`;
  if (!force && key === loadedFor && items.filter((i) => !i.hidden).length >= needed) {
    renderGrid();
    resolveImages();
    return;
  }
  const my = ++token;
  status(`Buscando seus ${KIND_LABEL[prefs.kind]} de ${PERIOD_LABEL[prefs.period]}…`);
  $('#fetch').disabled = true;
  try {
    const list = await getTop(prefs.kind, {
      user: prefs.user, key: prefs.key, period: prefs.period, limit: Math.min(needed + EXTRA, 200),
    });
    if (my !== token) return;
    // Mantém ordem/remoções feitas antes, se for o mesmo recorte.
    const previous = key === loadedFor ? new Map(items.map((i) => [i.id, i])) : new Map();
    items = list.map((it) => {
      const old = previous.get(it.id);
      return old ? { ...it, image: old.image, hidden: old.hidden } : it;
    });
    loadedFor = key;
    if (!items.length) {
      status(`Nenhum scrobble em ${PERIOD_LABEL[prefs.period]}. Tente outro período.`, true);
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
  status(`Buscando imagens… 0 de ${total}`);
  await Promise.all(todo.map(async (it) => {
    it.resolving = true;
    try {
      it.image = overrides[it.id] || await defaultImage(it);
    } catch { it.image = it.lfmImage; }
    it.resolving = false;
    if (my !== token) return;
    done++;
    updateTile(it);
    if (done < total) status(`Buscando imagens… ${done} de ${total}`);
  }));
  if (my === token) readyStatus();
}

function readyStatus() {
  const v = visible();
  const missing = v.length < prefs.n * prefs.n
    ? ` Só existem ${v.length} ${KIND_LABEL[prefs.kind]} nesse período.` : '';
  status(`<strong>${prefs.user}</strong> · ${KIND_LABEL[prefs.kind]} · ${PERIOD_LABEL[prefs.period]}.${missing}`);
  $('#download').disabled = !v.length;
}

// ---------- Grid ----------
const grid = $('#collage');
let dragId = null;

function tileHTML(it) {
  const lines = textLines(it, prefs).map((l) => (
    `<span class="line" style="--s:${l.scale};--a:${l.alpha};--w:${l.weight}">${escapeHTML(l.text)}</span>`
  )).join('');
  const img = it.image
    ? `<img src="${escapeAttr(proxied(it.image, 400))}" alt="" loading="lazy" draggable="false">`
    : `<span class="placeholder${it.resolving || !it.image ? ' loading' : ''}">${escapeHTML(it.name.slice(0, 1).toUpperCase())}</span>`;
  return `${img}
    ${prefs.showRank ? `<span class="rank">${it.position}</span>` : ''}
    ${lines ? `<span class="caption">${lines}</span>` : ''}`;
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
    el.draggable = true;
    el.setAttribute('aria-label', `${it.name}${it.artist ? `, ${it.artist}` : ''}. Trocar imagem`);
    el.innerHTML = tileHTML(it);
    grid.appendChild(el);
  });
  $('#tip').hidden = !v.length;
  $('#download').disabled = !v.length;
}

function updateTile(it) {
  const el = grid.querySelector(`[data-id="${CSS.escape(it.id)}"]`);
  if (el) el.innerHTML = tileHTML(it);
}

grid.addEventListener('click', (e) => {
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
  $('#picker-kind').textContent = `${KIND_SINGULAR[it.kind]} · #${it.position} · ${it.plays.toLocaleString('pt-BR')} scrobbles`;
  $('#picker-title').textContent = it.artist ? `${it.name} · ${it.artist}` : it.name;
  $('#custom-url').value = '';
  const body = $('#picker-body');
  body.innerHTML = '<p class="loading-text">Procurando imagens…</p>';
  picker.showModal();

  const artistName = it.artist || it.name;
  try {
    const [own, artists] = await Promise.all([
      it.kind === 'albums' ? searchAlbums(it.artist, it.name)
        : it.kind === 'tracks' ? searchTracks(it.artist, it.name) : Promise.resolve([]),
      searchArtists(artistName, 10),
    ]);
    const best = bestArtist(artists, artistName);
    const discography = best ? await artistAlbums(best.id) : [];
    if (current !== it) return;

    const ownOptions = [
      ...(it.lfmImage ? [{ name: 'Last.fm', url: it.lfmImage }] : []),
      ...own,
    ];
    const artistPhotos = artists.map((a) => ({ name: a.name, url: a.url }));
    const html = it.kind === 'artists'
      ? section('Fotos do artista', artistPhotos) + section('Capas da discografia', discography)
      : section(it.kind === 'albums' ? 'Capas deste álbum' : 'Capas desta música', ownOptions)
        + section('Fotos do artista', artistPhotos)
        + section('Outras capas do artista', discography);
    body.innerHTML = html || '<p class="loading-text">Nada encontrado no Deezer. Cole um link ou envie um arquivo abaixo.</p>';
  } catch (err) {
    if (current === it) body.innerHTML = `<p class="loading-text">${escapeHTML(err.message)} Você ainda pode colar um link ou enviar um arquivo.</p>`;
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
  const url = $('#custom-url').value.trim();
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

// ---------- Download ----------
async function download() {
  const v = visible();
  if (!v.length) return;
  const btn = $('#download');
  btn.disabled = true;
  btn.textContent = 'Gerando…';
  try {
    const canvas = await renderCollage(v, { ...prefs, n: prefs.n });
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `scrobble-grid_${prefs.user}_${prefs.kind}_${prefs.period}_${prefs.n}x${prefs.n}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch {
    status('Não foi possível gerar o PNG. Alguma imagem bloqueou a exportação; troque por outra e tente de novo.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Baixar PNG';
  }
}

// ---------- Util ----------
function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const escapeAttr = escapeHTML;

// ---------- Início ----------
if (prefs.user && prefs.key) load();
else openSettings();
