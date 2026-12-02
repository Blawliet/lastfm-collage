// Carregado pelo favorito curto. Roda o leitor mais recente direto do site,
// então o favorito nunca precisa ser refeito quando o código muda.
import { scraper } from './bookmarklet.js';

scraper(new URL('../', import.meta.url).href);
