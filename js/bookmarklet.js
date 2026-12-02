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

    const fromPath = (location.pathname.match(/^\/user\/([^/?#]+)/) || [])[1];
    let user = fromPath ? decodeURIComponent(fromPath) : '';
    if (!user) user = (prompt('Seu usuário do Last.fm:') || '').trim();
    if (!user) { box.remove(); return; }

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
        return [name, artist, Number(count.replace(/\D/g, '')) || 0, img];
      }).filter((x) => x[0]);
    };

    const page = async (kind, query, n) => {
      const res = await fetch(`/user/${encodeURIComponent(user)}/library/${kind}?${query}&page=${n}`, { credentials: 'include' });
      if (res.status === 404) throw new Error(`Usuário não encontrado: ${user}`);
      if (!res.ok) throw new Error(`O Last.fm respondeu com erro ${res.status}.`);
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
      if (!data.albums.length && !data.artists.length) {
        say('Não encontrei nenhum scrobble nesse período. Se você tem scrobbles nele, o Last.fm pode ter mudado o layout: avise quem fez o site.');
        setTimeout(() => box.remove(), 9000);
        return;
      }
      say('Pronto! Abrindo o Scrobble Grid…');
      location.href = `${SITE}#import=${encodeURIComponent(JSON.stringify(data))}`;
    } catch (err) {
      say(`Erro: ${err.message}`);
      setTimeout(() => box.remove(), 9000);
    }
  };
  run();
}

export function bookmarkletHref(site) {
  return `javascript:${encodeURIComponent(`(${scraper.toString()})(${JSON.stringify(site)});void 0`)}`;
}

export function consoleCode(site) {
  return `(${scraper.toString()})(${JSON.stringify(site)});`;
}
