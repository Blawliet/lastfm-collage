// A API do Deezer não envia cabeçalhos CORS, então usamos JSONP (output=jsonp).
// Uma fila simples respeita o limite de ~50 requisições a cada 5 segundos.

const BASE = 'https://api.deezer.com/';
const MAX_CONCURRENT = 4;
const MIN_GAP_MS = 110;

let seq = 0;
let active = 0;
let lastStart = 0;
const queue = [];

function jsonp(path, params) {
  return new Promise((resolve, reject) => {
    const cb = `__dz_${Date.now()}_${++seq}`;
    const qs = new URLSearchParams({ ...params, output: 'jsonp', callback: cb });
    const script = document.createElement('script');
    const timer = setTimeout(() => done(new Error('Deezer demorou para responder.')), 12000);
    function done(err, data) {
      clearTimeout(timer);
      window[cb] = () => {};
      script.remove();
      err ? reject(err) : resolve(data);
    }
    window[cb] = (data) => {
      if (data?.error) done(new Error(data.error.message || 'Erro no Deezer'));
      else done(null, data);
    };
    script.onerror = () => done(new Error('Falha ao acessar o Deezer.'));
    script.src = `${BASE}${path}?${qs}`;
    document.head.appendChild(script);
  });
}

function pump() {
  if (active >= MAX_CONCURRENT || !queue.length) return;
  const wait = Math.max(0, lastStart + MIN_GAP_MS - Date.now());
  if (wait) { setTimeout(pump, wait); return; }
  const { path, params, resolve, reject } = queue.shift();
  active++;
  lastStart = Date.now();
  jsonp(path, params)
    .then(resolve, reject)
    .finally(() => { active--; pump(); });
  pump();
}

function request(path, params = {}) {
  return new Promise((resolve, reject) => {
    queue.push({ path, params, resolve, reject });
    pump();
  });
}

const cache = new Map();
function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn().catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
}

export const norm = (s = '') => s
  .toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\(.*?\)|\[.*?\]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

// Fotos vazias do Deezer têm o md5 em branco: .../images/artist//500x500...
const isBlank = (url) => !url || /\/images\/(artist|cover)\/\//.test(url);

export function searchArtists(name, limit = 10) {
  return cached(`sa:${name}:${limit}`, async () => {
    const res = await request('search/artist', { q: name, limit });
    return (res.data || [])
      .filter((a) => !isBlank(a.picture_xl))
      .map((a) => ({ id: a.id, name: a.name, url: a.picture_xl, fans: a.nb_fan }));
  });
}

export function bestArtist(list, name) {
  const n = norm(name);
  return list.find((a) => norm(a.name) === n) || list[0] || null;
}

export function artistAlbums(id, limit = 40) {
  return cached(`aa:${id}`, async () => {
    const res = await request(`artist/${id}/albums`, { limit });
    return (res.data || [])
      .filter((a) => !isBlank(a.cover_xl))
      .map((a) => ({ name: a.title, url: a.cover_xl }));
  });
}

export function searchAlbums(artist, album, limit = 12) {
  return cached(`sl:${artist}:${album}`, async () => {
    let res = await request('search/album', { q: `artist:"${artist}" album:"${album}"`, limit });
    if (!res.data?.length) res = await request('search/album', { q: `${artist} ${album}`, limit });
    return (res.data || [])
      .filter((a) => !isBlank(a.cover_xl))
      .map((a) => ({ name: `${a.title} · ${a.artist?.name ?? ''}`, title: a.title, artist: a.artist?.name, url: a.cover_xl }));
  });
}

export function searchTracks(artist, track, limit = 12) {
  return cached(`st:${artist}:${track}`, async () => {
    let res = await request('search/track', { q: `artist:"${artist}" track:"${track}"`, limit });
    if (!res.data?.length) res = await request('search/track', { q: `${artist} ${track}`, limit });
    return (res.data || [])
      .filter((t) => !isBlank(t.album?.cover_xl))
      .map((t) => ({ name: `${t.album.title} · ${t.artist?.name ?? ''}`, title: t.title, artist: t.artist?.name, url: t.album.cover_xl }));
  });
}

// Imagem padrão de cada item.
export async function defaultImage(item) {
  if (item.kind === 'artists') {
    const list = await searchArtists(item.name, 5);
    return bestArtist(list, item.name)?.url ?? null;
  }
  if (item.kind === 'albums') {
    if (item.lfmImage) return item.lfmImage;
    const list = await searchAlbums(item.artist, item.name);
    return pickMatch(list, item.artist, item.name)?.url ?? null;
  }
  const list = await searchTracks(item.artist, item.name);
  return pickMatch(list, item.artist, item.name)?.url ?? null;
}

function pickMatch(list, artist, title) {
  const a = norm(artist);
  const t = norm(title);
  return list.find((x) => norm(x.artist) === a && norm(x.title) === t)
    || list.find((x) => norm(x.artist) === a)
    || list[0]
    || null;
}
