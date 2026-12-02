const API = 'https://ws.audioscrobbler.com/2.0/';

// Hashes das imagens genéricas (estrela cinza, disco vazio) que o Last.fm usa quando não tem foto.
const PLACEHOLDERS = ['2a96cbd8b46e442fc41c2b86b821562f', 'c6f59c1e5e7240a4c0d427abd71f3dbb', '4128a6eb29f94943c9d206c08e625904'];

const METHODS = {
  albums: ['user.gettopalbums', 'topalbums', 'album'],
  artists: ['user.gettopartists', 'topartists', 'artist'],
  tracks: ['user.gettoptracks', 'toptracks', 'track'],
};

const ERRORS = {
  6: 'Usuário não encontrado no Last.fm.',
  10: 'API key inválida. Confira nas configurações.',
  26: 'Esta API key foi suspensa.',
  29: 'Muitas requisições. Espere um pouco e tente de novo.',
};

export function cleanImage(url) {
  if (!url || !/^https?:/.test(url) || PLACEHOLDERS.some((h) => url.includes(h))) return null;
  // Remove o segmento de tamanho (64s, 300x300...) para pegar a imagem original em alta.
  return url.replace(/\/i\/u\/[^/]+\/(?=[^/]+$)/, '/i/u/');
}

function pickImage(images) {
  if (!Array.isArray(images)) return null;
  return cleanImage([...images].reverse().map((i) => i['#text']).find(Boolean));
}

export function makeItem(kind, index, { name, artist, plays, image }) {
  return {
    id: `${kind}::${(artist || '').toLowerCase()}::${name.toLowerCase()}`,
    kind,
    rank: index + 1,
    name,
    artist: kind === 'artists' ? null : artist || null,
    plays: Number(plays) || 0,
    lfmImage: image || null,
    image: null,
    hidden: false,
  };
}

// Dados vindos do favorito (leitura das páginas públicas do Last.fm).
export function fromImport(dataset, kind) {
  return (dataset?.[kind] || []).map(([name, artist, plays, img], i) => makeItem(kind, i, {
    name, artist, plays, image: cleanImage(img),
  }));
}

export async function getTop(kind, { user, key, period, limit }) {
  const [method, root, field] = METHODS[kind];
  const params = new URLSearchParams({
    method, user, api_key: key, period, limit: String(limit), format: 'json',
  });
  let res;
  try {
    res = await fetch(`${API}?${params}`);
  } catch {
    throw new Error('Não foi possível falar com o Last.fm. Verifique sua conexão.');
  }
  const data = await res.json().catch(() => ({}));
  if (data.error) throw new Error(ERRORS[data.error] || data.message || 'Erro no Last.fm.');
  const list = data[root]?.[field] ?? [];
  return list.map((x, i) => makeItem(kind, i, {
    name: x.name,
    artist: x.artist?.name,
    plays: x.playcount,
    // Na API, músicas e artistas só trazem imagens genéricas.
    image: kind === 'albums' ? pickImage(x.image) : null,
  }));
}
