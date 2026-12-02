# Scrobble Grid

Gerador de collages com os álbuns, artistas e músicas mais ouvidos no Last.fm.

## Recursos

- Álbuns, artistas ou músicas
- Períodos: 7 dias, 1 mês, 3 meses, 6 meses, 1 ano e sempre
- Grids de 3x3 a 10x10 (padrão 5x5)
- Nome, artista, scrobbles e posição no ranking, cada um com liga/desliga
- Clique em qualquer capa para escolher outra imagem: fotos do artista, capas do álbum e da discografia, link próprio ou arquivo do computador
- Arraste as capas para trocar de lugar
- Remova itens da collage e o próximo do ranking entra no lugar
- Exporta PNG em 300, 500 ou 700 px por capa
- Escolhas de imagem ficam lembradas no navegador

## Como usar

1. Crie uma API key grátis em <https://www.last.fm/api/account/create>.
2. Abra o site, informe seu usuário e a chave. Os dados ficam salvos só no seu navegador.
3. Escolha o tipo, o período e o grid, clique em **Buscar no Last.fm** e depois em **Baixar PNG**.

## APIs usadas

| Serviço | Para quê |
| --- | --- |
| [Last.fm API](https://www.last.fm/api) | Rankings (`user.getTopAlbums`, `user.getTopArtists`, `user.getTopTracks`) e capas de álbum |
| [Deezer API](https://developers.deezer.com/api) | Fotos de artista e capas das músicas, via JSONP, sem chave |
| [wsrv.nl](https://wsrv.nl) | Proxy de imagem que recorta em quadrado e libera CORS para exportar o canvas |

O Last.fm parou de fornecer fotos de artista em 2019, por isso as fotos vêm do Deezer.

## Rodar localmente

É um site estático, sem build. Qualquer servidor serve:

```bash
python3 -m http.server 8000
```

Depois abra <http://localhost:8000>.

## Publicar no GitHub Pages

Em **Settings › Pages**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`.
