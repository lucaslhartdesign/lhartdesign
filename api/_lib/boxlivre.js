// Box Livre: agenda, orçamento, fidelidade e lista de espera. Vercel + Upstash Redis (ou arquivo local em teste).
const crypto = require('crypto');
const CARROS = { hatch: [3.99, 1.74, 1], seda: [4.54, 1.79, 1.1], suv: [4.4, 1.8, 1.25], picape: [5.3, 1.87, 1.4] };
const FOLGA = .5, PASSO = 30;
const FLUXO = { lava: ['ag', 'box', 'fazendo', 'pronto', 'entregue'], mec: ['ag', 'box', 'orc', 'fazendo', 'pronto', 'entregue'] };
class Erro extends Error { constructor(m, s = 400) { super(m); this.s = s; } }

// ---------- banco ----------
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, TOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
async function r(...c) {
  if (globalThis.__bancoLocal) return globalThis.__bancoLocal(c);
  if (!URL_ || !TOK) throw new Erro('Banco não configurado.', 503);
  const x = await fetch(URL_, { method: 'POST', headers: { Authorization: 'Bearer ' + TOK, 'Content-Type': 'application/json' }, body: JSON.stringify(c.map(String)) }), j = await x.json();
  if (j.error) throw new Error('redis: ' + j.error); return j.result;
}
const ler = async k => { const v = await r('GET', k); return v ? JSON.parse(v) : null; };
const hler = async (k, f) => { const v = await r('HGET', k, f); return v ? JSON.parse(v) : null; };
const hgrava = (k, f, v) => r('HSET', k, f, JSON.stringify(v));
const htodos = async k => { const v = await r('HGETALL', k) || [], o = []; for (let i = 1; i < v.length; i += 2) o.push(JSON.parse(v[i])); return o; };
async function trava(k, fn) { // um de cada vez no mesmo registro
  const t = crypto.randomUUID(), kk = 'bl:trv:' + k;
  for (let i = 0; i < 40; i++) { if (await r('SET', kk, t, 'NX', 'PX', 8000)) { try { return await fn(); } finally { if (await r('GET', kk) === t) await r('DEL', kk); } } await new Promise(f => setTimeout(f, 60)); }
  throw new Erro('Muita gente usando agora. Tente de novo.', 409);
}
async function limite(k, max, seg) { const n = await r('INCR', 'bl:lim:' + k); if (n === 1) await r('EXPIRE', 'bl:lim:' + k, seg); if (n > max) throw new Erro('Muitas tentativas. Espere alguns minutos.', 429); }

// ---------- ajuda ----------
const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v, a, b) => { const n = Number(v); if (!Number.isFinite(n) || n < a || n > b) throw new Erro('Valor inválido.'); return n; };
const slugOk = s => { s = String(s || ''); if (!/^[a-z0-9-]{3,40}$/.test(s)) throw new Erro('Loja não encontrada.', 404); return s; };
const foneOk = f => { let d = String(f || '').replace(/\D/g, ''); if (d.length > 11 && d.startsWith('55')) d = d.slice(2); if (!/^[1-9]{2}9?\d{8}$/.test(d)) throw new Erro('Confira o WhatsApp com DDD.'); return '55' + d; };
const agora = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value])); return { dia: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute }; };
const somaDia = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const diaOk = d => { d = String(d || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(new Date(d + 'T12:00:00Z')) || new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) !== d) throw new Erro('Dia inválido.'); return d; };
const hm = m => String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'), mh = h => { if (!/^\d{2}:\d{2}$/.test(h || '')) throw new Erro('Horário inválido.'); const [a, b] = h.split(':').map(Number); if (a > 23 || b > 59) throw new Erro('Horário inválido.'); return a * 60 + b; };
const preco = (p, t) => Math.round(p * CARROS[t][2] / 5) * 5;
const cabe = (b, t) => CARROS[t][0] + FOLGA <= b.c + 1e-9 && CARROS[t][1] + FOLGA <= b.l + 1e-9;
const senha = (pin, sal) => crypto.scryptSync(String(pin), sal, 32).toString('hex');
const igual = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const kAg = (s, d) => `bl:ag:${s}:${d}`, kFid = s => 'bl:fid:' + s, kEsp = s => 'bl:esp:' + s;
const celas = (s, d, b, i, f) => { const o = []; for (let m = i; m < f; m += PASSO) o.push(`bl:cel:${s}:${d}:${b}:${m}`); return o; };
// lojas de exemplo: nascem sozinhas no primeiro acesso (aqui só fica o resumo da senha)
const DEMO = { 'demo-lava': ['lava', 'Lava Rápido Exemplo'], 'demo-oficina': ['mec', 'Oficina Exemplo'] }, DEMO_SAL = 'def7fc035d78eb7824a60313a86a4ffd', DEMO_PIN = 'fa1e16e8b527e3da9fda6683173ec968f3bc29b4d11c6b939a62244957f27b4c';
const loja = async s => { let l = await ler('bl:loja:' + slugOk(s)); if (!l && Object.hasOwn(DEMO, s)) { await r('SET', 'bl:loja:' + s, JSON.stringify(nova(s, DEMO[s][0], DEMO[s][1], '5511989304239', 'Loja de exemplo', DEMO_SAL, DEMO_PIN)), 'NX'); l = await ler('bl:loja:' + s); } if (!l) throw new Erro('Loja não encontrada.', 404); return l; };
const publica = l => ({ slug: l.slug, nome: l.nome, tipo: l.tipo, fone: l.fone, end: l.end, boxes: l.boxes.map(({ n, c, l }) => ({ n, c, l })), dias: l.dias, abre: l.abre, fecha: l.fecha, servicos: l.servicos.filter(s => s.on), selos: l.selos, premio: l.premio, hoje: agora().dia });
const tipoOk = t => { if (!Object.hasOwn(CARROS, t)) throw new Erro('Escolha o tamanho do carro.'); return t; };
function pega(l, ids, t) { if (!Array.isArray(ids)) throw new Erro('Escolha um serviço.'); const s = l.servicos.filter(x => x.on && ids.includes(x.id)).map(x => ({ id: x.id, n: x.n, p: preco(x.p, t), m: x.m })); if (!s.length) throw new Erro('Escolha um serviço.'); return { s, tot: s.reduce((a, x) => a + x.p, 0), min: Math.ceil(s.reduce((a, x) => a + x.m, 0) / PASSO) * PASSO }; }
const diaLivre = (l, d, dono) => { const h = agora().dia; return d >= h && d <= somaDia(h, 30) && (dono || l.dias.includes(new Date(d + 'T12:00:00Z').getUTCDay())); };
async function vagas(l, d, t, min, dono) {
  if (!diaLivre(l, d, dono)) return []; const a = agora(), boxes = l.boxes.map((b, i) => ({ ...b, i })).filter(b => cabe(b, t)); if (!boxes.length) return [];
  const ks = []; for (const b of boxes) ks.push(...celas(l.slug, d, b.i, l.abre, l.fecha)); const v = await r('MGET', ...ks), oc = new Set(ks.filter((_, i) => v[i])), out = [];
  for (let m = l.abre; m < l.fecha; m += PASSO) { if (d === a.dia && m < a.min + (dono ? -PASSO : 15)) continue; const fim = m + min; if (fim > l.fecha) break;
    const b = boxes.sort((x, y) => x.c * x.l - y.c * y.l).find(b => celas(l.slug, d, b.i, m, fim).every(k => !oc.has(k))); out.push({ h: hm(m), box: b ? b.n : null }); }
  return out;
}
const cartao = (l, f) => ({ selos: Math.min(f?.selos || 0, l.selos), de: l.selos, premio: l.premio, ganhou: (f?.selos || 0) >= l.selos });
const paraCliente = async (l, b) => ({ loja: publica(l), b: { data: b.data, h: b.h, box: b.box, tipo: b.tipo, cor: b.cor, placa: b.placa, serv: b.serv.map(({ id, n, p }) => ({ id, n, p })), tot: b.tot, nome: b.nome, st: b.st, orc: b.orc, obs: b.obs }, cartao: cartao(l, await hler(kFid(l.slug), b.fone)) });
async function acha(cod) { if (!/^[A-Za-z0-9_-]{16,40}$/.test(cod || '')) throw new Erro('Link inválido.', 404); const c = await ler('bl:cod:' + cod); if (!c) throw new Erro('Esse agendamento não existe mais.', 404); return c; }
const muda = (s, d, id, fn) => trava(`${s}:${d}:${id}`, async () => { const b = await hler(kAg(s, d), id); if (!b) throw new Erro('Agendamento não encontrado.', 404); const v = await fn(b); await hgrava(kAg(s, d), id, b); return v === undefined ? b : v; });
const solta = async (l, b) => { const ks = celas(l.slug, b.data, b.bi, mh(b.h), mh(b.h) + b.min), v = await r('MGET', ...ks), meus = ks.filter((_, i) => v[i] === b.id); if (meus.length) await r('DEL', ...meus); };

async function marcar(l, q, dono) {
  const d = diaOk(q.data), t = tipoOk(q.tipo), nome = txt(q.nome, 40), fone = foneOk(q.fone), { s, tot, min } = pega(l, q.serv, t), ini = mh(q.h); if (nome.length < 2) throw new Erro('Escreva o seu nome.');
  if (ini % PASSO !== l.abre % PASSO) throw new Erro('Horário inválido.'); const id = crypto.randomBytes(6).toString('hex'), cod = crypto.randomBytes(16).toString('base64url');
  for (let k = 0; k < l.boxes.length + 1; k++) {
    const v = (await vagas(l, d, t, min, dono)).find(x => x.h === q.h); if (!v || !v.box) throw new Erro('Esse horário acabou de ser ocupado. Escolha outro.', 409);
    const bi = l.boxes.findIndex(b => b.n === v.box), ks = celas(l.slug, d, bi, ini, ini + min); if (!await r('MSETNX', ...ks.flatMap(x => [x, id]))) continue;
    const ttl = 86400 * 40; await Promise.all(ks.map(x => r('EXPIRE', x, ttl)));
    const cor = /^#[0-9a-f]{6}$/i.test(q.cor) ? q.cor : '#9a9ea4', b = { id, cod, data: d, h: q.h, box: v.box, bi, tipo: t, cor, placa: txt(q.placa, 7).toUpperCase().replace(/[^A-Z0-9]/g, ''), serv: s, tot, min, nome, fone, st: 'ag', orc: null, obs: '', av: null, por: dono ? 'loja' : 'cliente', em: Date.now() };
    await hgrava(kAg(l.slug, d), id, b); await r('SET', 'bl:cod:' + cod, JSON.stringify({ s: l.slug, d, id }), 'EX', 86400 * 120); return b;
  }
  throw new Erro('Esse horário acabou de ser ocupado. Escolha outro.', 409);
}

// ---------- ações do cliente ----------
const CLI = {
  loja: async q => publica(await loja(q.slug)),
  vagas: async q => { const l = await loja(q.slug), t = tipoOk(q.tipo); return { vagas: await vagas(l, diaOk(q.data), t, pega(l, q.serv, t).min), cabe: l.boxes.some(b => cabe(b, t)) }; },
  marcar: async (q, ip) => { await limite('mar:' + ip, 12, 3600); return { cod: (await marcar(await loja(q.slug), q)).cod }; },
  ver: async q => { const c = await acha(q.cod), l = await loja(c.s), b = await hler(kAg(c.s, c.d), c.id); if (!b) throw new Erro('Esse agendamento não existe mais.', 404); return paraCliente(l, b); },
  aprovar: async q => { const c = await acha(q.cod), l = await loja(c.s); const b = await muda(c.s, c.d, c.id, b => { if (b.st !== 'orc' || b.orc !== 'enviado') throw new Erro('Esse orçamento já foi respondido.', 409); b.orc = q.ok ? 'ok' : 'nao'; }); return paraCliente(l, b); },
  cancelar: async q => { const c = await acha(q.cod), l = await loja(c.s); const b = await muda(c.s, c.d, c.id, async b => { if (b.st !== 'ag') throw new Erro('O carro já está na loja. Fale com a equipe.', 409); b.st = 'cancelado'; b.av = 'cancelado'; await solta(l, b); }); return paraCliente(l, b); },
  espera: async (q, ip) => { await limite('esp:' + ip, 8, 3600); const l = await loja(q.slug), id = crypto.randomBytes(6).toString('hex'), t = tipoOk(q.tipo), d = diaOk(q.data); if (!diaLivre(l, d)) throw new Erro('Dia inválido.'); const nome = txt(q.nome, 40); if (nome.length < 2) throw new Erro('Escreva o seu nome.'); await hgrava(kEsp(l.slug), id, { id, data: d, tipo: t, serv: pega(l, q.serv, t).s.map(s => s.id), nome, fone: foneOk(q.fone), em: Date.now() }); return { ok: 1 }; },
  entrar: async (q, ip) => { const s = slugOk(q.slug); await limite(`pin:${s}:${ip}`, 6, 900); await limite('pin:' + s, 40, 900); const l = await loja(s).catch(e => { if (e.s === 404) return null; throw e; }); if (!l || !igual(senha(q.pin, l.sal), l.pin)) throw new Erro('Loja ou senha incorreta.', 401); await r('DEL', `bl:lim:pin:${s}:${ip}`); const t = crypto.randomBytes(24).toString('base64url'); await r('SET', 'bl:ses:' + t, JSON.stringify({ s, v: l.ver }), 'EX', 86400 * 60); return { t }; },
  criar: async (q, ip) => { await limite('cri:' + ip, 10, 3600); const ch = process.env.BOXLIVRE_CHAVE; if (!ch || !igual(crypto.createHash('sha256').update(String(q.chave || '')).digest('hex'), crypto.createHash('sha256').update(ch).digest('hex'))) throw new Erro('Sem permissão.', 403); return criar(q); }
};
const MODELO = {
  lava: { selos: 6, premio: 'uma lavagem completa', servicos: [['ext', 'Lavagem externa', 45, 30], ['int', 'Limpeza interna', 60, 60], ['rod', 'Rodas e pneus', 25, 30], ['vid', 'Cristalização dos vidros', 80, 30], ['pol', 'Polimento', 280, 180]] },
  mec: { selos: 5, premio: 'uma troca de óleo', servicos: [['ole', 'Troca de óleo e filtro', 220, 60], ['fre', 'Freios', 360, 120], ['sus', 'Suspensão', 480, 180], ['bat', 'Bateria', 420, 30], ['are', 'Ar-condicionado', 180, 60], ['pne', 'Alinhamento e pneus', 140, 60]] }
};
const nova = (slug, tipo, nome, fone, end, sal, pin) => { const m = MODELO[tipo]; return { slug, tipo, nome, fone, end, boxes: [{ n: 'Box 1', c: 4.8, l: 2.3 }, { n: 'Box 2', c: 5.5, l: 2.6 }, { n: 'Box 3', c: 6.2, l: 3 }], dias: [1, 2, 3, 4, 5, 6], abre: 480, fecha: 1080, servicos: m.servicos.map(([id, n, p, m]) => ({ id, n, p, m, on: true })), selos: m.selos, premio: m.premio, sal, pin, ver: 1 }; };
async function criar(q) {
  const slug = slugOk(q.slug), tipo = q.tipo === 'mec' ? 'mec' : 'lava', sal = crypto.randomBytes(16).toString('hex'); if (!/^\d{6,12}$/.test(q.pin || '')) throw new Erro('A senha precisa de 6 números ou mais.');
  const l = nova(slug, tipo, txt(q.nome, 40) || slug, foneOk(q.fone), txt(q.end, 90), sal, senha(q.pin, sal));
  if (!await r('SET', 'bl:loja:' + slug, JSON.stringify(l), 'NX')) throw new Erro('Já existe uma loja com esse endereço.', 409); return { ok: 1, slug };
}

// ---------- ações do dono ----------
const DONO = {
  agenda: async (l, q) => { const d = diaOk(q.data), e = await htodos(kEsp(l.slug)), h = agora().dia; for (const x of e) if (x.data < h) await r('HDEL', kEsp(l.slug), x.id);
    const v = await htodos(kAg(l.slug, d)), f = v.length ? await r('HMGET', kFid(l.slug), ...v.map(b => b.fone)) : []; return { hoje: h, ags: v.map((b, i) => ({ ...b, cartao: cartao(l, f[i] && JSON.parse(f[i])) })).sort((a, b) => a.h.localeCompare(b.h) || a.bi - b.bi), espera: e.filter(x => x.data >= h).sort((a, b) => a.data.localeCompare(b.data) || a.em - b.em) }; },
  passo: async (l, q) => muda(l.slug, diaOk(q.data), txt(q.id, 20), async b => { const F_ = FLUXO[l.tipo], i = F_.indexOf(b.st);
    if (q.para === 'cancelado' || q.para === 'faltou') { if (b.st !== 'ag') throw new Erro('Esse carro já está na loja.', 409); b.st = q.para; await solta(l, b); return; }
    if (q.de !== b.st) throw new Erro('A agenda mudou. Atualizei para você.', 409); if (i < 0 || i === F_.length - 1) throw new Erro('Esse atendimento já terminou.', 409);
    if (b.st === 'orc') { if (b.orc !== 'ok' && !q.combinado) throw new Erro('O cliente ainda não aprovou o orçamento.', 409); b.orc = 'ok'; }
    b.st = F_[i + 1]; if (q.obs !== undefined) b.obs = txt(q.obs, 200);
    if (b.st === 'entregue') { b.pag = txt(q.pag, 20); await solta(l, b); await trava('fid:' + l.slug + b.fone, async () => { const f = await hler(kFid(l.slug), b.fone) || { fone: b.fone, selos: 0, vis: 0, gasto: 0 }; if (q.premio) { if (f.selos < l.selos) throw new Erro('O cartão ainda não está completo.'); f.selos -= l.selos; b.premio = 1; } f.selos++; f.vis++; f.gasto += b.tot; Object.assign(f, { nome: b.nome, tipo: b.tipo, cor: b.cor, placa: b.placa, ult: agora().dia }); await hgrava(kFid(l.slug), b.fone, f); }); } }),
  orcar: async (l, q) => { if (!Array.isArray(q.itens) || !q.itens.length || q.itens.length > 20) throw new Erro('Coloque pelo menos um item.'); const it = q.itens.map(x => ({ id: txt(x.id, 12), n: txt(x.n, 60), p: Math.round(num(x.p, 0, 100000) * 100) / 100 })); if (it.some(x => !x.n)) throw new Erro('Escreva o nome de cada item.'); return muda(l.slug, diaOk(q.data), txt(q.id, 20), b => { if (b.st !== 'orc') throw new Erro('O carro não está em orçamento.', 409); b.serv = it; b.tot = it.reduce((a, x) => a + x.p, 0); b.orc = 'enviado'; b.av = null; }); },
  avisei: (l, q) => muda(l.slug, diaOk(q.data), txt(q.id, 20), b => { b.av = b.st; }),
  vagas: async (l, q) => { const t = tipoOk(q.tipo); return { vagas: await vagas(l, diaOk(q.data), t, pega(l, q.serv, t).min, true) }; },
  encaixar: async (l, q) => { const b = await marcar(l, q, true); if (q.espera) await r('HDEL', kEsp(l.slug), txt(q.espera, 20)); return b; },
  tiraEspera: async (l, q) => { await r('HDEL', kEsp(l.slug), txt(q.id, 20)); return { ok: 1 }; },
  clientes: async l => ({ hoje: agora().dia, clientes: (await htodos(kFid(l.slug))).sort((a, b) => a.ult.localeCompare(b.ult)).map(f => ({ ...f, cartao: cartao(l, f) })) }),
  config: async l => { const { pin, sal, ver, ...o } = l; return o; },
  salvar: async (l, q) => trava('loja:' + l.slug, async () => { const n = await loja(l.slug), c = q.cfg || {}; n.nome = txt(c.nome, 40) || n.nome; n.fone = foneOk(c.fone); n.end = txt(c.end, 90); n.abre = num(c.abre, 0, 1410); n.fecha = num(c.fecha, 30, 1440); if (n.abre % 30 || n.fecha % 30 || n.fecha - n.abre < 60) throw new Erro('Confira o horário de abrir e fechar.');
    n.dias = [...new Set((c.dias || []).map(Number))].filter(d => d >= 0 && d <= 6); if (!n.dias.length) throw new Erro('Escolha pelo menos um dia.'); if (!Array.isArray(c.boxes) || c.boxes.length !== n.boxes.length && (c.boxes.length < 1 || c.boxes.length > 12)) throw new Erro('Confira os boxes.');
    n.boxes = c.boxes.map((b, i) => ({ n: 'Box ' + (i + 1), c: num(b.c, 2, 15), l: num(b.l, 1.5, 8) })); if (!Array.isArray(c.servicos) || !c.servicos.length || c.servicos.length > 30) throw new Erro('Confira os serviços.');
    n.servicos = c.servicos.map(s => ({ id: /^[a-z0-9]{2,12}$/.test(s.id) ? s.id : crypto.randomBytes(4).toString('hex'), n: txt(s.n, 50), p: num(s.p, 0, 100000), m: Math.ceil(num(s.m, 30, 600) / 30) * 30, on: !!s.on })); if (n.servicos.some(s => !s.n)) throw new Erro('Todo serviço precisa de nome.'); n.selos = Math.round(num(c.selos, 2, 12)); n.premio = txt(c.premio, 60) || n.premio;
    await r('SET', 'bl:loja:' + l.slug, JSON.stringify(n)); return DONO.config(n); }),
  senha: async (l, q) => { if (!/^\d{6,12}$/.test(q.nova || '')) throw new Erro('A senha nova precisa de 6 números ou mais.'); await limite('tro:' + l.slug, 8, 900); if (!igual(senha(q.atual, l.sal), l.pin)) throw new Erro('A senha atual não confere.', 403); return trava('loja:' + l.slug, async () => { const n = await loja(l.slug); n.sal = crypto.randomBytes(16).toString('hex'); n.pin = senha(q.nova, n.sal); n.ver++; await r('SET', 'bl:loja:' + l.slug, JSON.stringify(n)); return { ok: 1 }; }); },
  sair: async (l, q, t) => { await r('DEL', 'bl:ses:' + t); return { ok: 1 }; }
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); const manda = (s, o) => { res.statusCode = s; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); };
  try {
    if (req.method !== 'POST') throw new Erro('Método inválido.', 405); if (!/application\/json/.test(req.headers['content-type'] || '')) throw new Erro('Formato inválido.', 415);
    const q = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; if (!q || typeof q !== 'object') throw new Erro('Pedido vazio.');
    const ip = txt(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'local', 60);
    if (Object.hasOwn(CLI, q.a)) return manda(200, await CLI[q.a](q, ip));
    if (!String(q.a).startsWith('d.') || !Object.hasOwn(DONO, q.a.slice(2))) throw new Erro('Ação desconhecida.', 404);
    const t = String(req.headers.authorization || '').replace(/^Bearer /, ''), s = /^[A-Za-z0-9_-]{32}$/.test(t) && await ler('bl:ses:' + t); if (!s) throw new Erro('Entre de novo.', 401);
    const l = await loja(s.s); if (l.ver !== s.v) throw new Erro('Entre de novo.', 401); return manda(200, await DONO[q.a.slice(2)](l, q, t));
  } catch (e) { if (!(e instanceof Erro)) console.error(e); manda(e instanceof Erro ? e.s : 500, { erro: e instanceof Erro ? e.message : 'Algo falhou aqui. Tente de novo.' }); }
};
module.exports.criar = criar;
