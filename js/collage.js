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

export async function renderCollage(items, opts) {
  const { n, tile: S } = opts;
  const canvas = document.createElement('canvas');
  canvas.width = n * S;
  canvas.height = n * S;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await Promise.all([
    document.fonts.load(`700 ${S * 0.06}px Inter`),
    document.fonts.load(`500 ${S * 0.06}px Inter`),
    document.fonts.load(`800 ${S * 0.06}px Inter`),
  ]).catch(() => {});

  const images = await Promise.all(items.map((it) => loadAny(it.image, Math.min(2400, Math.round(S * (it.frame?.z || 1))))));

  items.forEach((item, i) => {
    const x = (i % n) * S;
    const y = Math.floor(i / n) * S;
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
    const base = S * 0.062;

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

  return canvas;
}
