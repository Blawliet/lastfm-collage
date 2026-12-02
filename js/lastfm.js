const API = 'https://ws.audioscrobbler.com/2.0/';

// Hash da imagem genérica (estrela cinza) que o Last.fm devolve quando não tem foto.
const PLACEHOLDER_HASH = '2a96cbd8b46e442fc41c2b86b821562f';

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

function pickImage(images) {
  if (!Array.isArray(images)) return null;
  const url = [...images].reverse().map((i) => i['#text']).find(Boolean);
  if (!url || url.includes(PLACEHOLDER_HASH)) return null;
  // Remove o segmento de tamanho para pegar a imagem original em alta.
  return url.replace(/\/i\/u\/[^/]+\//, '/i/u/');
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
  return list.map((x, i) => ({
    id: `${kind}::${(x.artist?.name || '').toLowerCase()}::${x.name.toLowerCase()}`,
    kind,
    rank: i + 1,
    name: x.name,
    artist: kind === 'artists' ? null : x.artist?.name ?? null,
    plays: Number(x.playcount) || 0,
    url: x.url,
    lfmImage: kind === 'tracks' ? null : pickImage(x.image),
    image: null,
    hidden: false,
  }));
}
