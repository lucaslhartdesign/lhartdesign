// Link curto (16/11/2026), separado do ops.js em 05/12/2026 para o bot do Discord
// (api/_lib/discord.js) encurtar com a mesma regra: www.lhartdesign.com/p/<id>.
const crypto = require('crypto');

const PAGINAS_CURTAS = { proposta: '/previa/proposta.html', restaurante: '/previa/restaurante.html', jogos: '/previa/loja-jogos.html' };
const SITE = 'https://www.lhartdesign.com';

function lerD(d) {
  if (!/^[A-Za-z0-9_-]{8,6000}$/.test(String(d || ''))) return null;
  try {
    const j = JSON.parse(Buffer.from(d, 'base64url').toString('utf8'));
    return j && typeof j === 'object' && typeof j.n === 'string' && j.n.trim()
      && /^\d{4}-\d{2}-\d{2}$/.test(String(j.a || '')) ? j : null;
  } catch { return null; }
}

function apelido(texto, tamanho) {
  const h = crypto.createHash('sha256').update(texto).digest();
  let n = BigInt('0x' + h.toString('hex').slice(0, 24));
  let s = '';
  const ab = 'abcdefghijkmnpqrstuvwxyz23456789';     // sem l, o, 0, 1 (não confundem)
  while (s.length < tamanho) { s += ab[Number(n % 32n)]; n /= 32n; }
  return s;
}

// O link curto de uma das nossas páginas, ou null se o ?d= não abre.
async function curtoDe(redis, pagina, d) {
  const j = lerD(d);
  if (!PAGINAS_CURTAS[pagina] || !j) return null;
  const vence = Date.parse(j.a + 'T23:59:59Z');
  const ttl = Math.max(86400, Math.min(86400 * 120, Math.round((vence - Date.now()) / 1000) + 86400 * 30));
  const valor = pagina + '|' + d;
  for (const tam of [7, 10, 14]) {
    const id = apelido(valor, tam);
    const atual = await redis.get('curto:' + id);
    if (atual && atual !== valor) continue;           // colisão: apelido maior
    await redis.set('curto:' + id, valor, { ex: ttl });
    return { id, url: SITE + '/p/' + id };
  }
  throw new Error('colisao');
}

module.exports = { PAGINAS_CURTAS, SITE, lerD, apelido, curtoDe };
