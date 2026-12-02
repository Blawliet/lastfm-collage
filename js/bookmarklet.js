// Código que roda DENTRO do last.fm (via favorito ou console).
// Lê as páginas públicas da sua biblioteca e devolve os dados ao Scrobble Grid.
// Não usa a API, então não precisa de chave nem de Last.fm Pro.

export function scraper(SITE) {
  const run = async () => {
    if (!/(^|\.)last\.fm$/.test(location.hostname)) {
      alert('Abra o site last.fm e clique no favorito de novo.');
      location.href = 'https://www.last.fm/';
      return;
    }
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;z-index:2147483647;top:16px;right:16px;max-width:320px;padding:16px 18px;'
      + 'background:#111;color:#f2f1ec;font:14px/1.45 system-ui,sans-serif;border-radius:14px;'
      + 'box-shadow:0 10px 40px rgba(0,0,0,.5);border:1px solid #d9ff4a';
    const say = (t) => { box.textContent = t; };
    document.body.appendChild(box);

    // Aceita endereços com idioma, como /pt/user/nome.
    const fromPath = (location.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?user\/([^/?#]+)/i) || [])[1];
    let saved = '';
    try { saved = localStorage.getItem('scrobble-grid-user') || ''; } catch { /* sem armazenamento */ }
    let user = fromPath ? decodeURIComponent(fromPath) : '';
    if (!user) user = (prompt('Seu usuário do Last.fm:', saved) || '').trim();
    if (!user) { box.remove(); return; }
    try { localStorage.setItem('scrobble-grid-user', user); } catch { /* sem armazenamento */ }

    const y = new Date().getFullYear();
    const periods = [
      [`Este ano (${y})`, [`from=${y}-01-01&to=${y}-12-31`, `from=${y}-01-01&rangetype=year`]],
      [`Ano passado (${y - 1})`, [`from=${y - 1}-01-01&to=${y - 1}-12-31`, `from=${y - 1}-01-01&rangetype=year`]],
      ['Últimos 7 dias', ['date_preset=LAST_7_DAYS']],
      ['Últimos 30 dias', ['date_preset=LAST_30_DAYS']],
      ['Últimos 90 dias', ['date_preset=LAST_90_DAYS']],
      ['Últimos 180 dias', ['date_preset=LAST_180_DAYS']],
      ['Últimos 365 dias', ['date_preset=LAST_365_DAYS']],
      ['Desde sempre', ['date_preset=ALL']],
    ];
    const choice = prompt(`Qual período? (usuário: ${user})\n\n${periods.map((p, i) => `${i + 1}. ${p[0]}`).join('\n')}`, '1');
    const period = periods[Number(choice) - 1];
    if (!period) { box.remove(); return; }

    const parse = (html, kind) => {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const rows = [...doc.querySelectorAll('tr.chartlist-row, .chartlist-row')];
      return rows.map((r) => {
        const t = (sel) => (r.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
        const name = t('.chartlist-name a') || t('.chartlist-name');
        const artist = kind === 'artists' ? '' : (t('.chartlist-artist a') || t('.chartlist-artist'));
        const img = r.querySelector('.chartlist-image img, img')?.getAttribute('src') || '';
        const count = t('.chartlist-count-bar-value') || t('[class*="count-bar-value"]') || t('[class*="count"]');
        const row = [name, artist, Number(count.replace(/\D/g, '')) || 0, img];
        const href = r.querySelector('.chartlist-name a')?.getAttribute('href') || '';
        if (kind === 'artists' && href.startsWith('/music/')) row.push(href);
        return row;
      }).filter((x) => x[0]);
    };

    // Mesmo idioma da página atual (/pt/...), para evitar redirecionamentos.
    const lang = (location.pathname.match(/^\/([a-z]{2}(?:-[a-z]{2})?)\//i) || [])[1];
    const prefix = lang && lang !== 'user' && lang !== 'music' ? `/${lang}` : '';
    const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
    // Pede uma página com calma: pausa entre pedidos e novas tentativas se o Last.fm recusar.
    let last = 0;
    const get = async (path, tries = 4) => {
      let res;
      for (let attempt = 0; attempt < tries; attempt++) {
        const gap = 700 - (Date.now() - last);
        if (gap > 0) await wait(gap);
        last = Date.now();
        try {
          res = await fetch(path, { credentials: 'include', cache: 'no-store' });
        } catch {
          res = { ok: false, status: 'sem conexão' };
        }
        if (res.ok || res.status === 404 || attempt === tries - 1) return res;
        say(`O Last.fm pediu uma pausa (${res.status}). Tentando de novo…`);
        await wait(2500 * (attempt + 1));
      }
      return res;
    };

    const page = async (kind, query, n) => {
      const path = `${prefix}/user/${encodeURIComponent(user)}/library/${kind}?${query}&page=${n}`;
      const res = await get(path);
      if (res.status === 404) throw new Error(`Usuário não encontrado: ${user}`);
      if (!res.ok) throw new Error(`O Last.fm recusou a leitura (código ${res.status}) em ${path}. Confira se você está logado no last.fm (fora da aba anônima) e tente de novo.`);
      return parse(await res.text(), kind);
    };

    try {
      const labels = { albums: 'álbuns', artists: 'artistas', tracks: 'músicas' };
      let query = period[1][0];
      const data = { v: 1, user, label: period[0], at: new Date().toISOString() };
      for (const kind of ['albums', 'artists', 'tracks']) {
        say(`Lendo seus ${labels[kind]} (${period[0]})…`);
        let list = await page(kind, query, 1);
        if (!list.length && kind === 'albums') {
          for (const alt of period[1].slice(1)) {
            list = await page(kind, alt, 1);
            if (list.length) { query = alt; break; }
          }
        }
        if (list.length >= 50) list = list.concat(await page(kind, query, 2));
        data[kind] = list.slice(0, 100);
      }
      // Galeria de fotos dos artistas mais ouvidos (página /+images de cada um).
      const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
      const toHref = (n) => `/music/${encodeURIComponent(n).replace(/%20/g, '+')}`;
      const targets = new Map();
      data.artists.slice(0, 30).forEach((a) => targets.set(norm(a[0]), a[4] || toHref(a[0])));
      [...data.albums.slice(0, 25), ...data.tracks.slice(0, 25)].forEach((a) => {
        if (a[1] && targets.size < 45 && !targets.has(norm(a[1]))) targets.set(norm(a[1]), toHref(a[1]));
      });
      const gallery = async (href) => {
        const res = await get(`${prefix}${href}/+images`, 2);
        if (!res.ok) { data.gdiag = data.gdiag || { url: href, status: res.status }; queue.length = 0; return []; }
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        // 1) Extensão de cada imagem citada em qualquer atributo (src, data-src, srcset...).
        const ext = {};
        for (const m of html.matchAll(/\/i\/u\/(?:[^/"'\s]+\/)?([0-9a-f]{32})\.(jpg|jpeg|png|gif|webp)/gi)) {
          if (!ext[m[1]]) ext[m[1]] = m[2];
        }
        // 2) Cada foto da galeria tem um link /+images/<código>: essa é a lista confiável.
        const out = [];
        doc.querySelectorAll('a[href*="/+images/"]').forEach((a) => {
          const m = (a.getAttribute('href') || '').match(/\/\+images\/([0-9a-f]{32})/i);
          if (m && !out.some((x) => x.startsWith(m[1]))) out.push(`${m[1]}.${ext[m[1]] || 'jpg'}`);
        });
        // 3) Se não houver links, usa as imagens dentro da lista da galeria.
        if (!out.length) {
          const box = doc.querySelector('.image-list, [class*="image-list"]');
          for (const m of (box?.innerHTML || '').matchAll(/\/i\/u\/(?:[^/"'\s]+\/)?([0-9a-f]{32}\.\w+)/gi)) {
            if (!out.includes(m[1])) out.push(m[1]);
          }
        }
        if (!data.gdiag) {
          data.gdiag = {
            url: res.url.replace(location.origin, ''), status: res.status, found: out.length,
            links: doc.querySelectorAll('a[href*="/+images/"]').length, imgs: doc.querySelectorAll('img').length,
          };
        }
        return out.slice(0, 40);
      };
      data.galleries = {};
      const queue = [...targets.entries()];
      let done = 0;
      const worker = async () => {
        while (queue.length) {
          const [key, href] = queue.shift();
          try { data.galleries[key] = await gallery(href); } catch { /* segue */ }
          say(`Buscando galerias de fotos… ${++done} de ${targets.size}`);
        }
      };
      await worker();

      if (!data.albums.length && !data.artists.length) {
        say('Não encontrei nenhum scrobble nesse período. Se você tem scrobbles nele, o Last.fm pode ter mudado o layout: avise quem fez o site.');
        setTimeout(() => box.remove(), 9000);
        return;
      }
      say('Pronto! Abrindo o Scrobble Grid…');
      location.href = `${SITE}#import=${encodeURIComponent(JSON.stringify(data))}`;
    } catch (err) {
      say(`Erro: ${err.message}`);
      setTimeout(() => box.remove(), 20000);
    }
  };
  run();
}

// Favorito curto: só injeta o script do site. Endereços longos (o código inteiro)
// são cortados ou ignorados pelo Chrome no celular.
export function bookmarkletHref(site) {
  const src = `${site.replace(/\/?$/, '/')}js/run.js`;
  const code = `(function(){var s=document.createElement('script');s.type='module';`
    + `s.src=${JSON.stringify(src)}+'?v='+Date.now();`
    + `s.onerror=function(){alert('Não consegui carregar o Scrobble Grid. Verifique a internet e tente de novo.')};`
    + `document.body.appendChild(s)})();void 0`;
  return `javascript:${code}`;
}

export function consoleCode(site) {
  return `(${scraper.toString()})(${JSON.stringify(site)});`;
}
