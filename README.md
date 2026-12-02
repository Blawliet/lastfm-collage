# Scrobble Grid

Gerador de collages com os álbuns, artistas e músicas mais ouvidos no Last.fm.

## Recursos

- Álbuns, artistas ou músicas
- Períodos: 7 dias, 1 mês, 3 meses, 6 meses, 1 ano e sempre
- Grids de 3x3 a 10x10 (padrão 5x5)
- Nome, artista, scrobbles e posição no ranking, cada um com liga/desliga
- Clique em qualquer capa para escolher outra imagem: fotos do artista, capas do álbum e da discografia, link próprio ou arquivo do computador
- Arraste as capas para trocar de lugar
- Modo **Ajustar enquadramento**: arraste a foto dentro do quadrado e dê zoom (rodinha do mouse ou + e −); dois cliques voltam ao padrão
- Remova itens da collage e o próximo do ranking entra no lugar
- Exporta PNG quadrado (300, 500 ou 700 px por capa) ou **Story 9:16** (1080 × 1920) com título editável
- Botão **Compartilhar** que abre o menu do celular (Instagram › Stories)
- **Link para o celular**: leva a collage montada, com fotos e enquadramentos, para abrir e compartilhar no telefone
- Escolhas de imagem ficam lembradas no navegador
- Interface em **português, inglês, espanhol e russo** (seletor no topo; o idioma do navegador é usado na primeira visita)

## Como usar

Desde 1º de dezembro de 2026 a API do Last.fm exige assinatura Pro para ler dados. Por isso o site importa direto das páginas públicas da sua biblioteca, sem chave:

1. Abra o site e clique em **Importar do Last.fm**.
2. Arraste o botão **Scrobble Grid** para a barra de favoritos.
3. Vá até o last.fm (de preferência no seu perfil) e clique no favorito.
4. Escolha o período, por exemplo **Este ano**. Você volta para o site com álbuns, artistas e músicas carregados.
5. Ajuste o grid, troque as imagens que quiser e clique em **Baixar PNG**.

Os dados ficam salvos só no seu navegador. Se você tiver Last.fm Pro, dá para usar a API em **Modo API**, no canto superior.

## Fontes de dados

| Serviço | Para quê |
| --- | --- |
| Biblioteca pública do Last.fm | Rankings por período, scrobbles e capas (via favorito, sem API) |
| [Last.fm API](https://www.last.fm/api) | Opcional, exige Pro |
| [Deezer API](https://developers.deezer.com/api) | Opções extras de fotos de artista e capas, via JSONP, sem chave |
| [wsrv.nl](https://wsrv.nl) | Proxy de imagem que recorta em quadrado e libera CORS para exportar o canvas |

## Rodar localmente

É um site estático, sem build. Qualquer servidor serve:

```bash
python3 -m http.server 8000
```

Depois abra <http://localhost:8000>.

## Publicar no GitHub Pages

Em **Settings › Pages**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`.
