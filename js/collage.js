// Monta o PNG final num canvas.

const PROXY = 'https://wsrv.nl/';

// O proxy recorta em quadrado e adiciona CORS, o que permite exportar o canvas.
export function proxied(url, size) {
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return url;
  // fit=outside mantém a proporção original (o menor lado fica com `size`);
  // o enquadramento é feito depois, na prévia e no canvas, com a mesma conta.
  const params = new URLSearchParams({ url, w: size, h: size, fit: 'outside', output: 'jpg', q: '90' });
  return `${PROXY}?${params}`;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function loadAny(url, size) {
  if (!url) return null;
  for (const src of [proxied(url, size), url]) {
    try { return await loadImage(src); } catch { /* tenta a próxima */ }
  }
  return null;
}

// Mesma conta do CSS: object-fit: cover + object-position: fx fy + scale(z) com origem em fx fy.
function drawCover(ctx, img, x, y, s, frame = { x: 0.5, y: 0.5, z: 1 }) {
  const r = Math.max(s / img.width, s / img.height) * frame.z;
  const w = img.width * r;
  const h = img.height * r;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, s, s);
  ctx.clip();
  ctx.drawImage(img, x + frame.x * (s - w), y + frame.y * (s - h), w, h);
  ctx.restore();
}

function fit(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

export function textLines(item, opts) {
  const lines = [];
  if (opts.showName) lines.push({ text: item.name, weight: 700, scale: 1, alpha: 1 });
  if (opts.showArtist && item.artist) lines.push({ text: item.artist, weight: 500, scale: 0.86, alpha: 0.88 });
  if (opts.showPlays) lines.push({ text: `${item.plays.toLocaleString('pt-BR')} scrobbles`, weight: 500, scale: 0.76, alpha: 0.72 });
  return lines;
}

async function loadFonts(size) {
  await Promise.all([
    document.fonts.load(`700 ${size}px Inter`),
    document.fonts.load(`500 ${size}px Inter`),
    document.fonts.load(`800 ${size}px Inter`),
    document.fonts.load(`italic 400 ${size}px "Instrument Serif"`),
  ]).catch(() => {});
}

// Desenha a grid com o canto superior esquerdo em (ox, oy) e capas de S px.
function drawGrid(ctx, items, images, opts, ox, oy, S) {
  const { n } = opts;
  ctx.fillStyle = '#111';
  ctx.fillRect(ox, oy, n * S, n * S);
  items.forEach((item, i) => {
    const x = ox + (i % n) * S;
    const y = oy + Math.floor(i / n) * S;
    const img = images[i];

    if (img) {
      drawCover(ctx, img, x, y, S, item.frame);
    } else {
      ctx.fillStyle = '#1d1d1f';
      ctx.fillRect(x, y, S, S);
      ctx.fillStyle = '#3a3a3e';
      ctx.font = `800 ${S * 0.3}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.name.slice(0, 1).toUpperCase(), x + S / 2, y + S / 2);
      ctx.textAlign = 'left';
    }

    const pad = S * 0.055;
    const base = S * 0.062 * (opts.textScale || 1);

    if (opts.showRank) {
      ctx.font = `800 ${base * 0.9}px Inter, sans-serif`;
      ctx.textBaseline = 'top';
      const label = String(item.position);
      const w = ctx.measureText(label).width + base * 0.8;
      const h = base * 1.45;
      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      ctx.beginPath();
      ctx.roundRect(x + pad * 0.7, y + pad * 0.7, w, h, h / 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(label, x + pad * 0.7 + base * 0.4, y + pad * 0.7 + base * 0.3);
    }

    const lines = textLines(item, opts);
    if (!lines.length) return;

    const lh = 1.22;
    const block = lines.reduce((sum, l) => sum + base * l.scale * lh, 0);
    const gTop = y + S - block - pad * 3.2;
    const grad = ctx.createLinearGradient(0, gTop, 0, y + S);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.82)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, gTop, S, y + S - gTop);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = S * 0.012;
    ctx.textBaseline = 'alphabetic';
    let cy = y + S - pad - block;
    for (const l of lines) {
      const fs = base * l.scale;
      cy += fs * lh;
      ctx.font = `${l.weight} ${fs}px Inter, sans-serif`;
      ctx.fillStyle = `rgba(255,255,255,${l.alpha})`;
      ctx.fillText(fit(ctx, l.text, S - pad * 2), x + pad, cy - fs * 0.22);
    }
    ctx.restore();
  });
}

const loadAll = (items, S) => Promise.all(
  items.map((it) => loadAny(it.image, Math.min(2400, Math.round(S * (it.frame?.z || 1))))),
);

export async function renderCollage(items, opts) {
  const { n, tile: S } = opts;
  const canvas = document.createElement('canvas');
  canvas.width = n * S;
  canvas.height = n * S;
  const ctx = canvas.getContext('2d');
  await loadFonts(S * 0.06);
  const images = await loadAll(items, S);
  drawGrid(ctx, items, images, opts, 0, 0, S);
  return canvas;
}

// Story do Instagram: 1080 × 1920. O topo e a base (cerca de 250 px) ficam
// cobertos pela interface do Instagram, então o conteúdo fica no meio.
export const STORY = { w: 1080, h: 1920, margin: 60 };

export async function renderStory(items, opts, meta) {
  const { w: W, h: H, margin } = STORY;
  const scale = 2; // desenha em 2x e reduz no fim para textos mais nítidos
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  await loadFonts(40);

  const gridSize = W - margin * 2;
  const S = gridSize / opts.n;
  const images = await loadAll(items, S * scale);

  // Fundo: a primeira capa bem desfocada (reduzir e ampliar funciona em todo navegador).
  ctx.fillStyle = '#0e0e10';
  ctx.fillRect(0, 0, W, H);
  const hero = images.find(Boolean);
  if (hero) {
    const tiny = document.createElement('canvas');
    tiny.width = 18;
    tiny.height = 32;
    const t = tiny.getContext('2d');
    drawCoverRect(t, hero, 0, 0, 18, 32);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 0.9;
    ctx.drawImage(tiny, -40, -40, W + 80, H + 80);
    ctx.restore();
  }
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(8,8,10,0.55)');
  shade.addColorStop(0.5, 'rgba(8,8,10,0.72)');
  shade.addColorStop(1, 'rgba(8,8,10,0.85)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  const gridTop = Math.round((H - gridSize) / 2) + 30;

  // Cabeçalho
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#d9ff4a';
  ctx.font = '800 30px Inter, sans-serif';
  ctx.letterSpacing = '4px';
  ctx.fillText(meta.eyebrow.toUpperCase(), margin, gridTop - 160);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = '#f2f1ec';
  let titleSize = 118;
  ctx.font = `italic 400 ${titleSize}px "Instrument Serif", serif`;
  while (ctx.measureText(meta.title).width > gridSize && titleSize > 60) {
    titleSize -= 4;
    ctx.font = `italic 400 ${titleSize}px "Instrument Serif", serif`;
  }
  ctx.fillText(meta.title, margin - 4, gridTop - 40);

  // Capas pequenas no Story: textos maiores para continuarem legíveis no celular.
  drawGrid(ctx, items, images, { ...opts, textScale: opts.n >= 7 ? 1.25 : 1.5 }, margin, gridTop, S);

  // Rodapé
  ctx.fillStyle = 'rgba(242,241,236,0.85)';
  ctx.font = '500 32px Inter, sans-serif';
  ctx.fillText(fit(ctx, meta.footer, gridSize), margin, gridTop + gridSize + 64);
  ctx.fillStyle = 'rgba(242,241,236,0.5)';
  ctx.font = '500 26px Inter, sans-serif';
  ctx.fillText(meta.credit, margin, gridTop + gridSize + 108);

  // Reduz para 1080 × 1920, o tamanho nativo do Story.
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const o = out.getContext('2d');
  o.imageSmoothingQuality = 'high';
  o.drawImage(canvas, 0, 0, W, H);
  return out;
}

function drawCoverRect(ctx, img, x, y, w, h) {
  const r = Math.max(w / img.width, h / img.height);
  ctx.drawImage(img, x + (w - img.width * r) / 2, y + (h - img.height * r) / 2, img.width * r, img.height * r);
}
