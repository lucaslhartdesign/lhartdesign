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
const ehDemo = k => /:demo-(lava|oficina)(:|$)/.test(k), SEMANA = 86400 * 7; // lojas de exemplo: o que o visitante escreve some em 7 dias
const hgrava = async (k, f, v) => { await r('HSET', k, f, JSON.stringify(v)); if (ehDemo(k)) await r('EXPIRE', k, SEMANA, 'NX'); };
const gravaImg = (k, v) => ehDemo(k) && !k.endsWith(':logo') ? r('SET', k, v, 'EX', SEMANA) : r('SET', k, v);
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
const TAM = Object.keys(CARROS), CONH = ['ext', 'int', 'rod', 'vid', 'pol', 'ole', 'fre', 'sus', 'bat', 'are', 'pne'];
const REP = { ext: 15, int: 30, vid: 90, pol: 180, ole: 180, fre: 365, bat: 730, are: 365, pne: 180 }; // dias até lembrar de novo
const DESC = { ext: 'Espuma, enxágue e secagem', int: 'Aspiração, painel, bancos e tapetes', rod: 'Tira a fuligem do freio e aplica pretinho', vid: 'A água da chuva escorre sem embaçar', pol: 'Remove riscos finos e devolve o brilho', ole: 'Óleo, filtro e conferência dos níveis', fre: 'Pastilhas, discos e fluido', sus: 'Molas, amortecedores e buchas', bat: 'Teste de carga e troca', are: 'Gás, filtro de cabine e limpeza', pne: 'Alinhar, balancear e calibrar' };
const preco = (s, t) => s.pp[TAM.indexOf(t)];
const normal = l => { for (const s of l.servicos) { s.pp ??= TAM.map(t => Math.round(s.p * CARROS[t][2] / 5) * 5); s.rep ??= REP[s.id] || 0; s.d ??= DESC[s.id] || ''; s.des ??= CONH.includes(s.id) ? s.id : ''; } return l; };
const cabe = (b, t) => CARROS[t][0] + FOLGA <= b.c + 1e-9 && CARROS[t][1] + FOLGA <= b.l + 1e-9;
const senha = (pin, sal) => crypto.scryptSync(String(pin), sal, 32).toString('hex');
const igual = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const kAg = (s, d) => `bl:ag:${s}:${d}`, kFid = s => 'bl:fid:' + s, kEsp = s => 'bl:esp:' + s, kCad = s => 'bl:cad:' + s, kHis = s => 'bl:his:' + s, kAvl = s => 'bl:avl:' + s, kImg = (s, ...a) => ['bl:img', s, ...a].join(':');
const celas = (s, d, b, i, f) => { const o = []; for (let m = i; m < f; m += PASSO) o.push(`bl:cel:${s}:${d}:${b}:${m}`); return o; };
// lojas de exemplo: nascem sozinhas no primeiro acesso (aqui só fica o resumo da senha)
const DEMO = { 'demo-lava': ['lava', 'Lava Rápido Exemplo'], 'demo-oficina': ['mec', 'Oficina Exemplo'] }, DEMO_SAL = 'def7fc035d78eb7824a60313a86a4ffd', DEMO_PIN = 'fa1e16e8b527e3da9fda6683173ec968f3bc29b4d11c6b939a62244957f27b4c';
const loja = async s => { let l = await ler('bl:loja:' + slugOk(s)); if (!l && Object.hasOwn(DEMO, s)) { await r('SET', 'bl:loja:' + s, JSON.stringify(nova(s, DEMO[s][0], DEMO[s][1], '5511989304239', 'Loja de exemplo', DEMO_SAL, DEMO_PIN)), 'NX'); l = await ler('bl:loja:' + s); } if (!l) throw new Erro('Loja não encontrada.', 404); return normal(l); };
const situacao = l => { if (l.st === 'suspensa' || l.st === 'cancelada') return l.st; if (!l.venc) return l.st || 'ativa'; const h = agora().dia; return h > somaDia(l.venc, 5) ? 'suspensa' : h > l.venc ? 'atrasada' : l.st || 'ativa'; }, fora = l => ['suspensa', 'cancelada'].includes(situacao(l)); // 5 dias de folga, igual ao Hub do delivery
const abertaOk = l => { if (fora(l)) throw new Erro('Esta loja está fora do ar no momento.', 403); return l; };
const publica = l => ({ demo: Object.hasOwn(DEMO, l.slug), slug: l.slug, nome: l.nome, tipo: l.tipo, fone: l.fone, end: l.end, boxes: l.boxes.map(({ n, c, l }) => ({ n, c, l })), dias: l.dias, abre: l.abre, fecha: l.fecha, servicos: l.servicos.filter(s => s.on), logo: l.logo || 0, geo: l.geo || null, selos: l.selos, premio: l.premio, hoje: agora().dia });
const tipoOk = t => { if (!Object.hasOwn(CARROS, t)) throw new Erro('Escolha o tamanho do carro.'); return t; };
function pega(l, ids, t) { if (!Array.isArray(ids)) throw new Erro('Escolha um serviço.'); const s = l.servicos.filter(x => x.on && ids.includes(x.id)).map(x => ({ id: x.id, n: x.n, p: preco(x, t), m: x.m })); if (!s.length) throw new Erro('Escolha um serviço.'); return { s, tot: s.reduce((a, x) => a + x.p, 0), min: Math.ceil(s.reduce((a, x) => a + x.m, 0) / PASSO) * PASSO }; }
const diaLivre = (l, d, dono) => { const h = agora().dia; return d >= h && d <= somaDia(h, 30) && (dono || l.dias.includes(new Date(d + 'T12:00:00Z').getUTCDay())); };
async function vagas(l, d, t, min, dono) {
  if (!diaLivre(l, d, dono)) return []; const a = agora(), boxes = l.boxes.map((b, i) => ({ ...b, i })).filter(b => cabe(b, t)); if (!boxes.length) return [];
  const ks = []; for (const b of boxes) ks.push(...celas(l.slug, d, b.i, l.abre, l.fecha)); const v = await r('MGET', ...ks), oc = new Set(ks.filter((_, i) => v[i])), out = [];
  for (let m = l.abre; m < l.fecha; m += PASSO) { if (d === a.dia && m < a.min + (dono ? -PASSO : 15)) continue; const fim = m + min; if (fim > l.fecha) break;
    const b = boxes.sort((x, y) => x.c * x.l - y.c * y.l).find(b => celas(l.slug, d, b.i, m, fim).every(k => !oc.has(k))); out.push({ h: hm(m), box: b ? b.n : null }); }
  return out;
}
const cartao = (l, f) => ({ selos: Math.min(f?.selos || 0, l.selos), de: l.selos, premio: l.premio, ganhou: (f?.selos || 0) >= l.selos });
const paraCliente = async (l, b) => ({ loja: publica(l), b: { data: b.data, h: b.h, box: b.box, tipo: b.tipo, cor: b.cor, placa: b.placa, modelo: b.modelo, ano: b.ano, por: b.por, serv: b.serv.map(({ id, n, p }) => ({ id, n, p })), tot: b.tot, nome: b.nome, st: b.st, orc: b.orc, obs: b.obs }, cartao: cartao(l, await hler(kFid(l.slug), b.fone)) });
async function acha(cod) { if (!/^[A-Za-z0-9_-]{16,40}$/.test(cod || '')) throw new Erro('Link inválido.', 404); const c = await ler('bl:cod:' + cod); if (!c) throw new Erro('Esse agendamento não existe mais.', 404); return c; }
const muda = (s, d, id, fn) => trava(`${s}:${d}:${id}`, async () => { const b = await hler(kAg(s, d), id); if (!b) throw new Erro('Agendamento não encontrado.', 404); const v = await fn(b); await hgrava(kAg(s, d), id, b); return v === undefined ? b : v; });
const solta = async (l, b) => { const ks = celas(l.slug, b.data, b.bi, mh(b.h), mh(b.h) + b.min), v = await r('MGET', ...ks), meus = ks.filter((_, i) => v[i] === b.id); if (meus.length) await r('DEL', ...meus); };

// ---------- cadastro do cliente ----------
const placaOk = p => txt(p, 7).toUpperCase().replace(/[^A-Z0-9]/g, ''), corOk = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#9a9ea4';
const anoOk = a => { if (a === undefined || a === null || a === '') return ''; const n = Number(a); if (!Number.isInteger(n) || n < 1930 || n > new Date().getFullYear() + 1) throw new Erro('Confira o ano do carro, com 4 números.'); return n; };
const carroOk = q => ({ tipo: tipoOk(q.tipo), modelo: txt(q.modelo, 40), ano: anoOk(q.ano), cor: corOk(q.cor), placa: placaOk(q.placa) });
const chaveCarro = c => c.placa || c.tipo + ':' + (c.modelo || '').toLowerCase();
const senhaCli = s => { s = String(s ?? ''); if (s.length < 6 || s.length > 60) throw new Erro('A senha precisa de 6 letras ou números, no mínimo.'); return s; };
function imgOk(v, max) { const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(typeof v === 'string' && v.length <= max ? v : ''); if (!m) throw new Erro('Não deu para usar essa imagem. Tente outra.'); const b = Buffer.from(m[2].slice(0, 24), 'base64'), ok = { png: b.readUInt32BE(0) === 0x89504e47, jpeg: b[0] === 255 && b[1] === 216, webp: b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' }; if (!ok[m[1]]) throw new Erro('Não deu para usar essa imagem. Tente outra.'); return v; }
const cadMuda = (s, fone, fn) => trava('cad:' + s + fone, async () => { const c = await hler(kCad(s), fone); if (!c) throw new Erro('Entre de novo.', 401); const v = await fn(c); await hgrava(kCad(s), fone, c); return v === undefined ? c : v; });
async function abreSes(s, c) { const t = crypto.randomBytes(24).toString('base64url'); await r('SET', 'bl:cses:' + t, JSON.stringify({ s, fone: c.fone, v: c.ver, cid: c.cid }), 'EX', 86400 * 180); return t; }
async function sesCli(t) { const s = /^[A-Za-z0-9_-]{32}$/.test(t || '') && await ler('bl:cses:' + t); if (!s) return null; const c = await hler(kCad(s.s), s.fone); return c && c.ver === s.v && c.cid === s.cid ? { s: s.s, c } : null; }
function poeCarro(c, q) { const n = carroOk(q); let k = n.placa && c.carros.find(x => x.placa === n.placa) || c.carros.find(x => x.id === q.carro && (!x.placa || !n.placa)) || c.carros.find(x => !x.placa && chaveCarro(x) === chaveCarro({ ...n, placa: '' })); if (k) Object.assign(k, n, { modelo: n.modelo || k.modelo, ano: n.ano || k.ano, placa: n.placa || k.placa }); else if (c.carros.length < 5) c.carros.push(k = { id: crypto.randomBytes(4).toString('hex'), ...n }); return k; }
// Histórico: só o que a própria conta marcou, ou tudo do telefone se ela já provou que o WhatsApp é dela (c.ok).
const his = async (s, fone) => (await hler(kHis(s), fone))?.v || [];
function lembretes(l, hs) { const g = {}, o = []; for (const x of hs) (g[x.k] ||= []).push(x); for (const k in g) { const v = g[k].sort((a, b) => a.data.localeCompare(b.data)), u = v.at(-1), ult = {}; for (const x of v) for (const s of x.serv) ult[s.id] = x.data; for (const s of l.servicos) if (s.on && s.rep && ult[s.id]) o.push({ carro: u.carro, id: s.id, n: s.n, ult: ult[s.id], data: somaDia(ult[s.id], s.rep) }); if (u.prox) o.push({ carro: u.carro, id: '', n: u.prox.txt, ult: u.data, data: u.prox.data }); } return o.sort((a, b) => a.data.localeCompare(b.data)); }
// Quem abre um link que só a loja mandou (agendamento feito por ela) prova que o WhatsApp é dele.
async function liga(l, fone, cods) { if (!Array.isArray(cods)) return; for (const cod of cods.slice(0, 10)) { const c = await acha(cod).catch(() => null); if (!c || c.s !== l.slug) continue; const b = await hler(kAg(c.s, c.d), c.id); if (!b || b.fone !== fone) continue; const cad = await cadMuda(c.s, fone, k => { if (b.por === 'loja') k.ok = 1; k.cods = [cod, ...(k.cods || []).filter(x => x !== cod)].slice(0, 10); }); if (b.conta !== cad.cid) await muda(c.s, c.d, c.id, x => { x.conta = cad.cid; }); await trava('fid:' + c.s + fone, async () => { const h = await his(c.s, fone), x = h.find(x => x.id === c.id); if (x && x.conta !== cad.cid) { x.conta = cad.cid; await hgrava(kHis(c.s), fone, { fone, v: h }); } }); } }
async function eu(l, c) { const h = (await his(l.slug, c.fone)).filter(x => c.ok || x.conta === c.cid), f = await hler(kFid(l.slug), c.fone); return { loja: publica(l), nome: c.nome, fone: c.fone, ok: !!c.ok, av: c.av, carros: c.carros, fotos: c.f || {}, cods: c.cods || [], his: h.map(({ data, carro, serv, tot }) => ({ data, carro, serv, tot })).reverse(), lem: lembretes(l, h), cartao: cartao(l, c.ok || h.length ? f : null) }; }

async function marcar(l, q, dono, cad) {
  const d = diaOk(q.data), t = tipoOk(q.tipo), nome = txt(q.nome, 40), fone = foneOk(q.fone), car = carroOk(q), { s, tot, min } = pega(l, q.serv, t), ini = mh(q.h); if (nome.length < 2) throw new Erro('Escreva o seu nome.');
  if (ini % PASSO !== l.abre % PASSO) throw new Erro('Horário inválido.'); const id = crypto.randomBytes(6).toString('hex'), cod = crypto.randomBytes(16).toString('base64url');
  for (let k = 0; k < l.boxes.length + 1; k++) {
    const v = (await vagas(l, d, t, min, dono)).find(x => x.h === q.h); if (!v || !v.box) throw new Erro('Esse horário acabou de ser ocupado. Escolha outro.', 409);
    const bi = l.boxes.findIndex(b => b.n === v.box), ks = celas(l.slug, d, bi, ini, ini + min); if (!await r('MSETNX', ...ks.flatMap(x => [x, id]))) continue;
    const ttl = ehDemo(ks[0]) ? SEMANA : 86400 * 40; await Promise.all(ks.map(x => r('EXPIRE', x, ttl)));
    const b = { id, cod, data: d, h: q.h, box: v.box, bi, ...car, serv: s, tot, min, nome, fone, st: 'ag', orc: null, obs: '', av: null, conta: cad?.fone === fone ? cad.cid : null, por: dono ? 'loja' : 'cliente', em: Date.now() };
    await hgrava(kAg(l.slug, d), id, b); await r('SET', 'bl:cod:' + cod, JSON.stringify({ s: l.slug, d, id }), 'EX', 86400 * 120); return b;
  }
  throw new Erro('Esse horário acabou de ser ocupado. Escolha outro.', 409);
}

// ---------- ações do cliente ----------
const CLI = {
  loja: async q => publica(abertaOk(await loja(q.slug))),
  vagas: async q => { const l = await loja(q.slug), t = tipoOk(q.tipo); return { vagas: await vagas(l, diaOk(q.data), t, pega(l, q.serv, t).min), cabe: l.boxes.some(b => cabe(b, t)) }; },
  marcar: async (q, ip, t) => { await limite('mar:' + ip, 12, 3600); const l = abertaOk(await loja(q.slug)), s = await sesCli(t), cad = s?.s === l.slug ? s.c : null; if (cad) q = { ...q, fone: cad.fone, nome: q.nome || cad.nome }; const b = await marcar(l, q, false, cad); if (cad) await cadMuda(l.slug, cad.fone, c => { poeCarro(c, q); c.cods = [b.cod, ...(c.cods || [])].slice(0, 10); }); return { cod: b.cod }; },
  logo: async q => { const l = await loja(q.slug); return { v: l.logo || 0, img: l.logo ? await r('GET', kImg(l.slug, 'logo')) : null }; },
  cadastrar: async (q, ip) => { await limite('cad:' + ip, 12, 3600); const l = abertaOk(await loja(q.slug)), nome = txt(q.nome, 40), fone = foneOk(q.fone), sn = senhaCli(q.senha); if (nome.length < 2) throw new Erro('Escreva o seu nome.'); const sal = crypto.randomBytes(16).toString('hex'), c = { fone, nome, sal, pin: senha(sn, sal), ver: 1, cid: crypto.randomBytes(8).toString('hex'), carros: [], f: {}, cods: [], av: q.av !== false, em: agora().dia }; if (q.tipo) poeCarro(c, q);
    await trava('cad:' + l.slug + fone, async () => { if (await hler(kCad(l.slug), fone)) throw new Erro('Esse WhatsApp já tem cadastro. Entre com a sua senha.', 409); await hgrava(kCad(l.slug), fone, c); }); await liga(l, fone, q.cods); return { t: await abreSes(l.slug, c) }; },
  logar: async (q, ip) => { const l = await loja(q.slug), fone = foneOk(q.fone); await limite(`cli:${l.slug}${fone}:${ip}`, 6, 900); await limite('cli:' + l.slug + fone, 30, 900); await limite('cli:' + ip, 40, 900); const c = await hler(kCad(l.slug), fone); if (!c || !igual(senha(String(q.senha ?? '').slice(0, 60), c.sal), c.pin)) throw new Erro('WhatsApp ou senha incorretos.', 401); await r('DEL', `bl:lim:cli:${l.slug}${fone}:${ip}`); await liga(l, fone, q.cods); return { t: await abreSes(l.slug, c) }; },
  redefinir: async (q, ip) => { await limite('red:' + ip, 15, 900); const k = 'bl:red:' + (/^[A-Za-z0-9_-]{32}$/.test(q.tk || '') ? q.tk : 'x'), x = await ler(k); if (!x) throw new Erro('Esse link já foi usado ou venceu. Peça outro para a loja.', 404); if (q.so) return { slug: x.s }; const sn = senhaCli(q.senha), c = await cadMuda(x.s, x.fone, c => { c.sal = crypto.randomBytes(16).toString('hex'); c.pin = senha(sn, c.sal); c.ver++; c.ok = 1; }); await r('DEL', k); return { slug: x.s, t: await abreSes(x.s, c) }; },
  ver: async q => { const c = await acha(q.cod), l = await loja(c.s), b = await hler(kAg(c.s, c.d), c.id); if (!b) throw new Erro('Esse agendamento não existe mais.', 404); return paraCliente(l, b); },
  aprovar: async q => { const c = await acha(q.cod), l = await loja(c.s); const b = await muda(c.s, c.d, c.id, b => { if (b.st !== 'orc' || b.orc !== 'enviado') throw new Erro('Esse orçamento já foi respondido.', 409); b.orc = q.ok ? 'ok' : 'nao'; }); return paraCliente(l, b); },
  cancelar: async q => { const c = await acha(q.cod), l = await loja(c.s); const b = await muda(c.s, c.d, c.id, async b => { if (b.st !== 'ag') throw new Erro('O carro já está na loja. Fale com a equipe.', 409); b.st = 'cancelado'; b.av = 'cancelado'; await solta(l, b); }); return paraCliente(l, b); },
  espera: async (q, ip) => { await limite('esp:' + ip, 8, 3600); const l = abertaOk(await loja(q.slug)), id = crypto.randomBytes(6).toString('hex'), t = tipoOk(q.tipo), d = diaOk(q.data); if (!diaLivre(l, d)) throw new Erro('Dia inválido.'); const nome = txt(q.nome, 40); if (nome.length < 2) throw new Erro('Escreva o seu nome.'); await hgrava(kEsp(l.slug), id, { id, data: d, tipo: t, serv: pega(l, q.serv, t).s.map(s => s.id), nome, fone: foneOk(q.fone), em: Date.now() }); return { ok: 1 }; },
  entrar: async (q, ip) => { const s = slugOk(q.slug); await limite(`pin:${s}:${ip}`, 6, 900); await limite('pin:' + s, 40, 900); const l = await loja(s).catch(e => { if (e.s === 404) return null; throw e; }); if (!l || !igual(senha(q.pin, l.sal), l.pin)) throw new Erro('Loja ou senha incorreta.', 401); await r('DEL', `bl:lim:pin:${s}:${ip}`); const t = crypto.randomBytes(24).toString('base64url'); await r('SET', 'bl:ses:' + t, JSON.stringify({ s, v: l.ver }), 'EX', 86400 * 60); return { t }; },
  senhaDono: async (q, ip) => { await limite('red:' + ip, 15, 900); const k = 'bl:rdo:' + (/^[A-Za-z0-9_-]{32}$/.test(q.tk || '') ? q.tk : 'x'), x = await ler(k); if (!x) throw new Erro('Esse link já foi usado ou venceu. Peça outro para a Lhart Design.', 404); if (q.so) return { slug: x.s }; if (!/^\d{6,12}$/.test(q.pin || '')) throw new Erro('A senha precisa de 6 números ou mais.'); await loja(x.s); await mudaLoja(x.s, n => { n.sal = crypto.randomBytes(16).toString('hex'); n.pin = senha(q.pin, n.sal); n.ver++; }); await r('DEL', k); return { ok: 1, slug: x.s }; },
  criar: async (q, ip) => { await limite('cri:' + ip, 10, 3600); const ch = process.env.BOXLIVRE_CHAVE; if (!ch || !igual(crypto.createHash('sha256').update(String(q.chave || '')).digest('hex'), crypto.createHash('sha256').update(ch).digest('hex'))) throw new Erro('Sem permissão.', 403); return criar(q); }
};
// ---------- ações do cliente com cadastro ----------
const alvoOk = (c, a) => { a = String(a); if (a !== 'eu' && !c.carros.some(x => x.id === a)) throw new Erro('Foto não encontrada.', 404); return a; };
const CONTA = {
  eu: (l, c) => eu(l, c),
  liga: async (l, c, q) => { await liga(l, c.fone, q.cods); return eu(l, await hler(kCad(l.slug), c.fone)); },
  salvar: async (l, c, q) => { const nome = txt(q.nome, 40); if (nome.length < 2) throw new Erro('Escreva o seu nome.'); return eu(l, await cadMuda(l.slug, c.fone, c => { c.nome = nome; c.av = q.av !== false; })); },
  carro: async (l, c, q) => eu(l, await cadMuda(l.slug, c.fone, c => { const n = carroOk(q); if (!n.modelo) throw new Erro('Escreva o modelo do carro.'); const x = c.carros.find(x => x.id === q.id); if (n.placa && c.carros.some(y => y !== x && y.placa === n.placa)) throw new Erro('Esse carro já está no cadastro.'); if (x) Object.assign(x, n); else { if (c.carros.length >= 5) throw new Erro('O cadastro aceita até 5 carros.'); c.carros.push({ id: crypto.randomBytes(4).toString('hex'), ...n }); } })),
  tiraCarro: async (l, c, q) => { const a = alvoOk(c, q.id); if (a === 'eu') throw new Erro('Carro não encontrado.', 404); const n = await cadMuda(l.slug, c.fone, c => { c.carros = c.carros.filter(x => x.id !== a); delete c.f[a]; }); await r('DEL', kImg(l.slug, c.fone, a)); return eu(l, n); },
  foto: async (l, c, q) => { const a = alvoOk(c, q.alvo); await limite('fot:' + l.slug + c.fone, 40, 3600); const k = kImg(l.slug, c.fone, a); if (q.img) await gravaImg(k, imgOk(q.img, 80000)); else await r('DEL', k); return eu(l, await cadMuda(l.slug, c.fone, c => { c.f ||= {}; if (q.img) c.f[a] = Date.now(); else delete c.f[a]; })); },
  verFoto: async (l, c, q) => ({ img: await r('GET', kImg(l.slug, c.fone, alvoOk(c, q.alvo))) }),
  senha: async (l, c, q) => { const sn = senhaCli(q.nova); await limite('trc:' + l.slug + c.fone, 8, 900); if (!igual(senha(String(q.atual ?? '').slice(0, 60), c.sal), c.pin)) throw new Erro('A senha atual não confere.', 403); const n = await cadMuda(l.slug, c.fone, c => { c.sal = crypto.randomBytes(16).toString('hex'); c.pin = senha(sn, c.sal); c.ver++; }); return { t: await abreSes(l.slug, n) }; },
  apagar: async (l, c, q) => { await limite('trc:' + l.slug + c.fone, 8, 900); if (!igual(senha(String(q.senha ?? '').slice(0, 60), c.sal), c.pin)) throw new Erro('A senha não confere.', 403); await trava('cad:' + l.slug + c.fone, () => r('HDEL', kCad(l.slug), c.fone)); await r('DEL', ...['eu', ...c.carros.map(x => x.id)].map(a => kImg(l.slug, c.fone, a))); return { ok: 1 }; },
  sair: async (l, c, q, t) => { await r('DEL', 'bl:cses:' + t); return { ok: 1 }; }
};
const MODELO = {
  lava: { selos: 6, premio: 'uma lavagem completa', servicos: [['ext', 'Lavagem externa', 45, 30], ['int', 'Limpeza interna', 60, 60], ['rod', 'Rodas e pneus', 25, 30], ['vid', 'Cristalização dos vidros', 80, 30], ['pol', 'Polimento', 280, 180]] },
  mec: { selos: 5, premio: 'uma troca de óleo', servicos: [['ole', 'Troca de óleo e filtro', 220, 60], ['fre', 'Freios', 360, 120], ['sus', 'Suspensão', 480, 180], ['bat', 'Bateria', 420, 30], ['are', 'Ar-condicionado', 180, 60], ['pne', 'Alinhamento e pneus', 140, 60]] }
};
const nova = (slug, tipo, nome, fone, end, sal, pin) => { const m = MODELO[tipo]; return { slug, tipo, nome, fone, end, boxes: [{ n: 'Box 1', c: 4.8, l: 2.3 }, { n: 'Box 2', c: 5.5, l: 2.6 }, { n: 'Box 3', c: 6.2, l: 3 }], dias: [1, 2, 3, 4, 5, 6], abre: 480, fecha: 1080, servicos: m.servicos.map(([id, n, p, m]) => ({ id, n, p, m, on: true })), selos: m.selos, premio: m.premio, sal, pin, ver: 1 }; };
async function criar(q) {
  const slug = slugOk(q.slug), tipo = q.tipo === 'mec' ? 'mec' : 'lava', sal = crypto.randomBytes(16).toString('hex'); if (!/^\d{6,12}$/.test(q.pin || '')) throw new Erro('A senha precisa de 6 números ou mais.');
  const l = nova(slug, tipo, txt(q.nome, 40) || slug, foneOk(q.fone), txt(q.end, 90), sal, senha(q.pin, sal));
  if (!await r('SET', 'bl:loja:' + slug, JSON.stringify(l), 'NX')) throw new Erro('Já existe uma loja com esse endereço.', 409); await hgrava('bl:idx', slug, { slug, em: agora().dia }); return { ok: 1, slug };
}

const mudaLoja = (s, fn) => trava('loja:' + s, async () => { const n = await loja(s); await fn(n); await r('SET', 'bl:loja:' + s, JSON.stringify(n)); return n; });
// ---------- Hub da Lhart (servidor do delivery): só com a chave de operação ----------
const chaveHub = req => { const d = String(req.headers['x-ops-key'] || ''), h = v => crypto.createHash('sha256').update(v).digest(); return [process.env.OPS_KEY, process.env.BOXLIVRE_CHAVE].some(k => k && k.length >= 16 && crypto.timingSafeEqual(h(d), h(k))); };
const linkSenha = async s => { const tk = crypto.randomBytes(24).toString('base64url'); await r('SET', 'bl:rdo:' + tk, JSON.stringify({ s }), 'EX', 86400 * 3); return 'https://www.lhartdesign.com/boxlivre/painel.html?nova=' + tk; };
const resumo = async l => { const [f, c] = await Promise.all([htodos(kFid(l.slug)), htodos(kCad(l.slug))]); return { slug: l.slug, nome: l.nome, tipo: l.tipo, fone: l.fone, sit: situacao(l), st: l.st || 'ativa', venc: l.venc || null, valor: l.valor || 0, nota: l.nota || '', em: l.em || null, exemplo: Object.hasOwn(DEMO, l.slug), servicos: l.servicos.filter(s => s.on).length, visitas: f.reduce((a, x) => a + x.vis, 0), clientes: new Set([...f, ...c].map(x => x.fone)).size, ult: f.map(x => x.ult).sort().at(-1) || null }; };
const HUB = {
  lojas: async () => { const v = [...new Set([...Object.keys(DEMO), ...(await htodos('bl:idx')).map(x => x.slug)])]; return { hoje: agora().dia, lojas: (await Promise.all(v.map(s => loja(s).then(resumo).catch(e => { if (e.s === 404) return null; throw e; })))).filter(Boolean) }; },
  criar: async q => { const { slug } = await criar({ ...q, pin: String(crypto.randomInt(1e11, 1e12 - 1)) }); await mudaLoja(slug, n => { n.st = 'teste'; n.em = agora().dia; n.venc = somaDia(n.em, 14); }); return { slug, link: await linkSenha(slug) }; },
  link: async q => { if (Object.hasOwn(DEMO, slugOk(q.slug))) throw new Erro('As lojas de exemplo não trocam de senha por aqui.'); return { link: await linkSenha((await loja(q.slug)).slug) }; },
  conta: async q => { if (Object.hasOwn(DEMO, slugOk(q.slug))) throw new Erro('As lojas de exemplo não têm conta.'); if (!['ativa', 'teste', 'suspensa', 'cancelada'].includes(q.st)) throw new Erro('Situação inválida.'); return resumo(await mudaLoja(q.slug, n => { n.st = q.st; n.venc = q.venc ? diaOk(q.venc) : null; n.valor = Math.round(num(q.valor || 0, 0, 100000) * 100) / 100; n.nota = txt(q.nota, 200); })); },
  pago: async q => { if (Object.hasOwn(DEMO, slugOk(q.slug))) throw new Erro('As lojas de exemplo não têm conta.'); return resumo(await mudaLoja(q.slug, n => { if (q.venc !== (n.venc || '')) throw new Erro('O vencimento já mudou. Atualize a tela.', 409); const h = agora().dia, b = n.venc && n.venc > somaDia(h, -30) ? n.venc : h, [a, m, d] = b.split('-').map(Number), u = new Date(Date.UTC(a, m + 1, 0)).getUTCDate(); n.venc = new Date(Date.UTC(a, m, Math.min(d, u))).toISOString().slice(0, 10); n.st = 'ativa'; })); }
};
// ---------- ações do dono ----------
const DONO = {
  agenda: async (l, q) => { const d = diaOk(q.data), e = await htodos(kEsp(l.slug)), h = agora().dia; for (const x of e) if (x.data < h) await r('HDEL', kEsp(l.slug), x.id);
    const v = await htodos(kAg(l.slug, d)), f = v.length ? await r('HMGET', kFid(l.slug), ...v.map(b => b.fone)) : []; return { hoje: h, ags: v.map((b, i) => ({ ...b, cartao: cartao(l, f[i] && JSON.parse(f[i])) })).sort((a, b) => a.h.localeCompare(b.h) || a.bi - b.bi), espera: e.filter(x => x.data >= h).sort((a, b) => a.data.localeCompare(b.data) || a.em - b.em) }; },
  passo: async (l, q) => muda(l.slug, diaOk(q.data), txt(q.id, 20), async b => { const F_ = FLUXO[l.tipo], i = F_.indexOf(b.st);
    if (q.para === 'cancelado' || q.para === 'faltou') { if (b.st !== 'ag') throw new Erro('Esse carro já está na loja.', 409); b.st = q.para; await solta(l, b); return; }
    if (q.de !== b.st) throw new Erro('A agenda mudou. Atualizei para você.', 409); if (i < 0 || i === F_.length - 1) throw new Erro('Esse atendimento já terminou.', 409);
    if (b.st === 'orc') { if (b.orc !== 'ok' && !q.combinado) throw new Erro('O cliente ainda não aprovou o orçamento.', 409); b.orc = 'ok'; }
    b.st = F_[i + 1]; if (q.obs !== undefined) b.obs = txt(q.obs, 200);
    if (b.st === 'entregue') { b.pag = txt(q.pag, 20); await trava('fid:' + l.slug + b.fone, async () => { const f = await hler(kFid(l.slug), b.fone) || { fone: b.fone, selos: 0, vis: 0, gasto: 0 }; if (q.premio) { if (f.selos < l.selos) throw new Erro('O cartão ainda não está completo.'); f.selos -= l.selos; b.premio = 1; } f.selos++; f.vis++; f.gasto += b.tot; Object.assign(f, { nome: b.nome, tipo: b.tipo, cor: b.cor, placa: b.placa, ult: agora().dia }); let prox = null; if (q.prox?.txt) { prox = { txt: txt(q.prox.txt, 60), data: diaOk(q.prox.data) }; if (prox.data <= agora().dia) throw new Erro('A próxima manutenção precisa ser num dia que ainda não passou.'); }
      const { tipo, cor, placa, modelo, ano } = b, carro = { tipo, cor, placa, modelo, ano }, h = await his(l.slug, b.fone); h.push({ id: b.id, data: agora().dia, k: chaveCarro(carro), carro, serv: b.serv.map(({ id, n }) => ({ id, n })), tot: b.tot, prox, conta: b.conta || null }); await hgrava(kHis(l.slug), b.fone, { fone: b.fone, v: h.slice(-40) }); await hgrava(kFid(l.slug), b.fone, f); }); await solta(l, b); } }),
  orcar: async (l, q) => { if (!Array.isArray(q.itens) || !q.itens.length || q.itens.length > 20) throw new Erro('Coloque pelo menos um item.'); const it = q.itens.map(x => ({ id: txt(x.id, 12), n: txt(x.n, 60), p: Math.round(num(x.p, 0, 100000) * 100) / 100 })); if (it.some(x => !x.n)) throw new Erro('Escreva o nome de cada item.'); return muda(l.slug, diaOk(q.data), txt(q.id, 20), b => { if (b.st !== 'orc') throw new Erro('O carro não está em orçamento.', 409); b.serv = it; b.tot = it.reduce((a, x) => a + x.p, 0); b.orc = 'enviado'; b.av = null; }); },
  avisei: (l, q) => muda(l.slug, diaOk(q.data), txt(q.id, 20), b => { b.av = b.st; }),
  vagas: async (l, q) => { const t = tipoOk(q.tipo); return { vagas: await vagas(l, diaOk(q.data), t, pega(l, q.serv, t).min, true) }; },
  encaixar: async (l, q) => { const b = await marcar(l, q, true); if (q.espera) await r('HDEL', kEsp(l.slug), txt(q.espera, 20)); return b; },
  tiraEspera: async (l, q) => { await r('HDEL', kEsp(l.slug), txt(q.id, 20)); return { ok: 1 }; },
  clientes: async l => { const [fs, cs, hs, as] = await Promise.all([kFid, kCad, kHis, kAvl].map(k => htodos(k(l.slug)))), hoje = agora().dia, lim = somaDia(hoje, 7), m = new Map(), por = f => { if (!m.has(f)) m.set(f, { fone: f, vis: 0, gasto: 0, ult: null, av: true, lem: [], carros: [] }); return m.get(f); };
    for (const f of fs) Object.assign(por(f.fone), f, { cartao: cartao(l, f) }); for (const h of hs) por(h.fone).lem = lembretes(l, h.v).filter(x => x.data <= lim); for (const c of cs) { const p = por(c.fone); Object.assign(p, { cad: 1, nome: c.nome, av: c.av, foto: c.f?.eu || 0, carros: c.carros }); if (!p.tipo && c.carros[0]) Object.assign(p, { tipo: c.carros[0].tipo, cor: c.carros[0].cor, placa: c.carros[0].placa }); } for (const a of as) if (m.has(a.fone)) m.get(a.fone).avisado = a.dia;
    return { hoje, clientes: [...m.values()].map(c => ({ ...c, cartao: c.cartao || cartao(l) })).sort((a, b) => (a.ult || '9').localeCompare(b.ult || '9')) }; },
  cliente: async (l, q) => { const f = foneOk(q.fone), c = await hler(kCad(l.slug), f), h = await his(l.slug, f), fi = await hler(kFid(l.slug), f); return { fone: f, nome: c?.nome || fi?.nome, cad: !!c, av: c ? c.av : true, fotos: c?.f || {}, carros: c?.carros || [], his: h.map(({ data, carro, serv, tot, prox, k }) => ({ data, carro, serv, tot, prox, k })).reverse(), lem: lembretes(l, h), cartao: cartao(l, fi) }; },
  foto: async (l, q) => { const f = foneOk(q.fone), c = await hler(kCad(l.slug), f); if (!c) throw new Erro('Cliente sem cadastro.', 404); return { img: await r('GET', kImg(l.slug, f, alvoOk(c, q.alvo))) }; },
  lembrei: async (l, q) => { const fone = foneOk(q.fone); await hgrava(kAvl(l.slug), fone, { fone, dia: agora().dia }); return { ok: 1 }; },
  redef: async (l, q) => { const fone = foneOk(q.fone); if (!await hler(kCad(l.slug), fone)) throw new Erro('Esse cliente ainda não tem cadastro.', 404); const tk = crypto.randomBytes(24).toString('base64url'); await r('SET', 'bl:red:' + tk, JSON.stringify({ s: l.slug, fone }), 'EX', 86400 * 2); return { tk }; },
  servico: async (l, q) => trava('loja:' + l.slug, async () => { const n = await loja(l.slug), s = q.s || {}, v = { n: txt(s.n, 50), d: txt(s.d, 90), pp: TAM.map((_, i) => Math.round(num(s.pp?.[i], 0, 100000) * 100) / 100), m: Math.ceil(num(s.m, 30, 600) / 30) * 30, rep: Math.round(num(s.rep, 0, 1500)), des: CONH.includes(s.des) ? s.des : '', on: !!s.on }; v.p = v.pp[0]; if (v.n.length < 2) throw new Erro('Escreva o nome do serviço.'); const x = n.servicos.find(x => x.id === s.id); if (s.id && !x) throw new Erro('Esse serviço não existe mais.', 404); if (x) Object.assign(x, v); else { if (n.servicos.length >= 40) throw new Erro('A loja aceita até 40 serviços.'); n.servicos.push({ id: crypto.randomBytes(4).toString('hex'), ...v }); } if (!n.servicos.some(x => x.on)) throw new Erro('Deixe pelo menos um serviço ligado.'); await r('SET', 'bl:loja:' + l.slug, JSON.stringify(n)); return DONO.config(n); }),
  tiraServico: async (l, q) => trava('loja:' + l.slug, async () => { const n = await loja(l.slug); n.servicos = n.servicos.filter(x => x.id !== q.id); if (!n.servicos.some(x => x.on)) throw new Erro('Deixe pelo menos um serviço ligado.'); await r('SET', 'bl:loja:' + l.slug, JSON.stringify(n)); return DONO.config(n); }),
  logo: async (l, q) => trava('loja:' + l.slug, async () => { const n = await loja(l.slug); if (q.img) { await r('SET', kImg(l.slug, 'logo'), imgOk(q.img, 120000)); n.logo = Date.now(); } else { await r('DEL', kImg(l.slug, 'logo')); n.logo = 0; } await r('SET', 'bl:loja:' + l.slug, JSON.stringify(n)); return DONO.config(n); }),
  config: async l => { const { pin, sal, ver, valor, nota, em, ...o } = l; return { ...o, sit: situacao(l) }; },
  salvar: async (l, q) => trava('loja:' + l.slug, async () => { const n = await loja(l.slug), c = q.cfg || {}; n.nome = txt(c.nome, 40) || n.nome; n.fone = foneOk(c.fone); n.end = txt(c.end, 90); n.abre = num(c.abre, 0, 1410); n.fecha = num(c.fecha, 30, 1440); if (n.abre % 30 || n.fecha % 30 || n.fecha - n.abre < 60) throw new Erro('Confira o horário de abrir e fechar.');
    n.dias = [...new Set((c.dias || []).map(Number))].filter(d => d >= 0 && d <= 6); if (!n.dias.length) throw new Erro('Escolha pelo menos um dia.'); if (!Array.isArray(c.boxes) || c.boxes.length !== n.boxes.length && (c.boxes.length < 1 || c.boxes.length > 12)) throw new Erro('Confira os boxes.');
    n.boxes = c.boxes.map((b, i) => ({ n: 'Box ' + (i + 1), c: num(b.c, 2, 15), l: num(b.l, 1.5, 8) }));
    if (c.geo !== undefined) n.geo = c.geo ? { la: num(c.geo.la, -90, 90), lo: num(c.geo.lo, -180, 180) } : null; n.selos = Math.round(num(c.selos, 2, 12)); n.premio = txt(c.premio, 60) || n.premio;
    await r('SET', 'bl:loja:' + l.slug, JSON.stringify(n)); return DONO.config(n); }),
  senha: async (l, q) => { if (!/^\d{6,12}$/.test(q.nova || '')) throw new Erro('A senha nova precisa de 6 números ou mais.'); await limite('tro:' + l.slug, 8, 900); if (!igual(senha(q.atual, l.sal), l.pin)) throw new Erro('A senha atual não confere.', 403); return trava('loja:' + l.slug, async () => { const n = await loja(l.slug); n.sal = crypto.randomBytes(16).toString('hex'); n.pin = senha(q.nova, n.sal); n.ver++; await r('SET', 'bl:loja:' + l.slug, JSON.stringify(n)); return { ok: 1 }; }); },
  sair: async (l, q, t) => { await r('DEL', 'bl:ses:' + t); return { ok: 1 }; }
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); const manda = (s, o) => { res.statusCode = s; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); };
  try {
    const man = req.method === 'GET' && (req.query ? req.query.man : new URL(req.url, 'http://x').searchParams.get('man')); // nome da loja no ícone do celular
    if (man) { const l = await loja(man), i = '/boxlivre/?loja=' + l.slug; res.statusCode = 200; res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8'); return res.end(JSON.stringify({ name: l.nome, short_name: l.nome.slice(0, 14).trim(), id: i, start_url: i, scope: '/boxlivre/', display: 'standalone', background_color: '#ffffff', theme_color: '#ffffff', lang: 'pt-BR', icons: [192, 512].map(n => ({ src: `/boxlivre/icone-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' })) })); }
    if (req.method !== 'POST') throw new Erro('Método inválido.', 405); if (!/application\/json/.test(req.headers['content-type'] || '')) throw new Erro('Formato inválido.', 415);
    const q = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; if (!q || typeof q !== 'object') throw new Erro('Pedido vazio.');
    const ip = txt(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'local', 60);
    const t = String(req.headers.authorization || '').replace(/^Bearer /, ''); if (Object.hasOwn(CLI, q.a)) return manda(200, await CLI[q.a](q, ip, t));
    if (String(q.a).startsWith('m.') && Object.hasOwn(HUB, q.a.slice(2))) { if (!chaveHub(req)) { await limite('hub:' + ip, 20, 900); throw new Erro('Sem permissão.', 403); } return manda(200, await HUB[q.a.slice(2)](q)); }
    if (String(q.a).startsWith('c.') && Object.hasOwn(CONTA, q.a.slice(2))) { const s = await sesCli(t); if (!s) throw new Erro('Entre de novo.', 401); return manda(200, await CONTA[q.a.slice(2)](await loja(s.s), s.c, q, t)); }
    if (!String(q.a).startsWith('d.') || !Object.hasOwn(DONO, q.a.slice(2))) throw new Erro('Ação desconhecida.', 404);
    const s = /^[A-Za-z0-9_-]{32}$/.test(t) && await ler('bl:ses:' + t); if (!s) throw new Erro('Entre de novo.', 401);
    const l = await loja(s.s); if (l.ver !== s.v) throw new Erro('Entre de novo.', 401); if (fora(l)) throw new Erro('A conta desta loja está parada. Fale com a Lhart Design para voltar a usar.', 403); return manda(200, await DONO[q.a.slice(2)](l, q, t));
  } catch (e) { if (!(e instanceof Erro)) console.error(e); manda(e instanceof Erro ? e.s : 500, { erro: e instanceof Erro ? e.message : 'Algo falhou aqui. Tente de novo.' }); }
};
module.exports.criar = criar;
