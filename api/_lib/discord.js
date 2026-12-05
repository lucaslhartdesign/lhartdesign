// ── Bot do Discord: botões e comandos SEMPRE ONLINE (05/12/2026) ────────────────
// O Lucas: "coloca o bot para rodar pelo site para ele sempre ficar online; quero
// colocar nele a opção do tio conseguir gerar site e proposta".
//
// Divisão do trabalho:
//   PC (SniperLeads, discord_bot.py) -> posta as fichas dos clientes (o banco está
//      no PC), manda ao site o que cada botão precisa (dc:lead:<id>) e as tabelas
//      dos comandos (dc:cfg), e aplica no banco o que foi clicado (dc:eventos).
//   Site (aqui) -> recebe TODO clique e comando do Discord (Interactions Endpoint
//      URL = /api/ops?a=discord), mesmo com o PC desligado: gera a página e a
//      proposta, marca "assumi", "fechou", "não quis", anota a ligação.
// O site não guarda token do bot: a resposta ao clique usa o token da interação.
// Toda chamada é conferida pela assinatura Ed25519 do Discord (chave pública do app).
const crypto = require('crypto');
const { curtoDe } = require('./curto');

const CHAVE_PUBLICA = process.env.DISCORD_PUBLIC_KEY ||
  '8661a36f11e789d98fd269851d203d1051d24efe37329097bfb73982e0e59ed9';
const DIAS = 7;                    // validade da página e da proposta, como no programa
const EPHEMERAL = 64;

// ── assinatura ──
function assinaturaOk(assinatura, momento, corpo) {
  try {
    if (!/^[0-9a-f]{128}$/i.test(String(assinatura || '')) || !momento) return false;
    const chave = crypto.createPublicKey({
      key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(CHAVE_PUBLICA, 'hex')]),
      format: 'der', type: 'spki',
    });
    return crypto.verify(null, Buffer.from(String(momento) + corpo), chave, Buffer.from(assinatura, 'hex'));
  } catch { return false; }
}

// ── utilidades ──
const json = (v) => { if (v == null) return null; if (typeof v === 'string') { try { return JSON.parse(v); } catch { return null; } } return v; };
const limpo = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const b64 = (obj) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');

function hojeSP(dias) {
  const d = new Date(Date.now() - 3 * 3600e3 + (dias || 0) * 86400e3);   // America/Sao_Paulo (sem horário de verão)
  return d.toISOString().slice(0, 10);
}
function agoraSP() {
  return new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
}
const quem = (it) => { const u = (it.member && it.member.user) || it.user || {}; return limpo(u.global_name || u.username || 'alguém', 40); };
const msg = (conteudo, efemera) => ({ type: 4, data: { content: String(conteudo).slice(0, 2000), allowed_mentions: { parse: [] }, ...(efemera ? { flags: EPHEMERAL } : {}) } });

// O link (curto, se der) e o texto pronto, a partir dos dados sem a validade.
async function gerar(redis, pagina, dados, texto) {
  const d = b64({ ...dados, a: hojeSP(DIAS) });
  let url = '';
  try { const c = await curtoDe(redis, pagina, d); url = c && c.url; } catch { url = ''; }
  if (!url) url = 'https://www.lhartdesign.com' + { proposta: '/previa/proposta.html', restaurante: '/previa/restaurante.html', jogos: '/previa/loja-jogos.html' }[pagina] + '?d=' + d;
  return { url, texto: String(texto || '{u}').split('{u}').join(url).split('{n}').join(dados.n || '') };
}

async function evento(redis, ev) {
  try { await redis.rpush('dc:eventos', JSON.stringify({ ...ev, t: Date.now() })); await redis.expire('dc:eventos', 86400 * 30); } catch { /* o clique já respondeu */ }
}

// ── a "📌 Situação" da ficha (o mesmo formato que o PC escreve) ──
function comSituacao(embed, chave, linha, cor) {
  const e = { ...(embed || {}) };
  const campos = (e.fields || []).map((c) => ({ ...c }));
  let sit = campos.find((c) => String(c.name || '').startsWith('📌'));
  const linhas = sit ? String(sit.value || '').split('\n').filter(Boolean) : [];
  const chaves = [].concat(chave);          // o começo das linhas que esta ação troca
  const resto = linhas.filter((l) => !chaves.some((k) => l.startsWith(k)));
  resto.push(...[].concat(linha));
  const valor = resto.join('\n').slice(-1024);
  if (sit) sit.value = valor; else campos.unshift({ name: '📌 Situação', value: valor, inline: false });
  e.fields = campos.slice(0, 25);
  if (cor) e.color = cor;
  delete e.type; delete e.video; delete e.provider;
  return e;
}

function botoesDesligados(componentes, exceto) {
  return (componentes || []).map((linha) => ({
    type: 1, components: (linha.components || []).map((b) => ({
      type: 2, style: b.style, label: b.label, custom_id: b.custom_id,
      disabled: !String(b.custom_id || '').startsWith(exceto) ? true : !!b.disabled,
    })),
  }));
}

function atualiza(it, embed, componentes) {
  const m = it.message || {};
  return { type: 7, data: { embeds: [embed], components: componentes || m.components || [], allowed_mentions: { parse: [] } } };
}

// ── botões da ficha ──
async function botao(it, redis) {
  const [acao, idTxt] = String((it.data && it.data.custom_id) || '').split(':');
  const id = String(parseInt(idTxt, 10) || '');
  const m = it.message || {};
  const embed = (m.embeds && m.embeds[0]) || { title: 'Cliente' };
  const nome = limpo(embed.title, 80) || 'cliente';
  const eu = quem(it);
  const base = { lead_id: id, quem: eu, channel_id: it.channel_id, message_id: m.id };

  if (acao === 'pag' || acao === 'prop') {
    const lead = json(await redis.get('dc:lead:' + id));
    const fonte = lead && (acao === 'pag' ? lead.pag : lead.prop);
    if (!fonte || !fonte.dados) {
      return msg(acao === 'prop' && lead && !lead.prop
        ? '⚠ Este cliente não leva proposta (loja de jogos ou sem nome).'
        : '⚠ O PC ainda não mandou os dados deste cliente para o site. Tente de novo em 2 min com o SniperLeads aberto.', true);
    }
    const r = await gerar(redis, fonte.pagina, fonte.dados, fonte.texto);
    await evento(redis, { ...base, acao, url: r.url, nome: fonte.dados.n || nome, pagina: fonte.pagina, modelo: fonte.dados.m || fonte.dados.e || '' });
    const titulo = acao === 'pag' ? '🌐 Página' : '📄 Proposta';
    return msg(titulo + ' de **' + nome + '** pronta (pedida por ' + eu + '): ' + r.url +
      '\n\n**Texto pronto para mandar ao cliente:**\n```\n' + r.texto + '\n```');
  }
  if (acao === 'assumir') {
    // 05/12/2026 — por onde falar com ele. As linhas vêm prontas do PC: canal
    // (WhatsApp, Instagram ou os dois), telefone escrito e o Instagram inteiro.
    await evento(redis, { ...base, acao });
    const lead = json(await redis.get('dc:lead:' + id));
    const contato = (lead && Array.isArray(lead.contato) ? lead.contato : []).map((l) => String(l).slice(0, 200)).slice(0, 3);
    return atualiza(it, comSituacao(embed, ['📞', '🔀 Canal:', '☎️ Telefone:', '📸 Instagram:'],
      ['📞 Com **' + eu + '** desde ' + agoraSP()].concat(contato)));
  }
  if (acao === 'fechou' || acao === 'naoquis') {
    await evento(redis, { ...base, acao });
    const linha = acao === 'fechou' ? '✅ **FECHOU** em ' + agoraSP() + ' (' + eu + ')' : '❌ **Não quis** (' + eu + ', ' + agoraSP() + ')';
    return atualiza(it, comSituacao(embed, acao === 'fechou' ? '✅' : '❌', linha, acao === 'fechou' ? 0x1ABC9C : 0x95A5A6),
      botoesDesligados(m.components, 'atual'));
  }
  if (acao === 'anotar') {
    const campo = (cid, rotulo, estilo, obrig, max, dica) => ({ type: 1, components: [{ type: 4, custom_id: cid, label: rotulo, style: estilo, required: obrig, max_length: max, ...(dica ? { placeholder: dica } : {}) }] });
    return {
      type: 9, data: {
        custom_id: 'nota:' + id, title: ('Ligação: ' + nome).slice(0, 45),
        components: [
          campo('atendeu', 'Atendeu?', 1, true, 40, 'sim / não atendeu / caixa postal / era o robô'),
          campo('disse', 'O que ele disse', 2, true, 1000, 'gostou, quer ver o preço, já tem app...'),
          campo('proximo', 'Próximo passo', 1, false, 200, 'mandar a proposta, ligar sexta...'),
          campo('retorno', 'Ligar de novo em (dia/mês)', 1, false, 5, '12/12'),
        ],
      },
    };
  }
  if (acao === 'atual') {
    await evento(redis, { ...base, acao });
    return msg('🔄 Pedido anotado: a ficha de **' + nome + '** se atualiza em até 2 min (precisa do SniperLeads aberto no PC).', true);
  }
  return msg('Botão desconhecido.', true);
}

function valoresDoModal(it) {
  const v = {};
  for (const linha of (it.data && it.data.components) || []) for (const c of linha.components || []) v[c.custom_id] = c.value || '';
  return v;
}

async function modal(it, redis) {
  const [tipo, idTxt] = String((it.data && it.data.custom_id) || '').split(':');
  if (tipo !== 'nota') return msg('Formulário desconhecido.', true);
  const v = valoresDoModal(it);
  const nota = { atendeu: limpo(v.atendeu, 40), disse: limpo(v.disse, 1000), proximo: limpo(v.proximo, 200), retorno: limpo(v.retorno, 5) };
  const eu = quem(it);
  const m = it.message || {};
  await evento(redis, { acao: 'nota', lead_id: String(parseInt(idTxt, 10) || ''), quem: eu, channel_id: it.channel_id, message_id: m.id, ...nota });
  const linha = '📝 ' + eu + ' (' + agoraSP() + '): atendeu: ' + nota.atendeu + ' · ' + nota.disse.slice(0, 300) +
    (nota.proximo ? ' · próximo: ' + nota.proximo : '') + (nota.retorno ? ' · ligar de novo em ' + nota.retorno : '');
  if (m.embeds && m.embeds[0]) return atualiza(it, comSituacao(m.embeds[0], '📝', linha));
  return msg('📝 Anotado: ' + linha, true);
}

// ── comandos livres (/pagina, /proposta, /loja, /avisar-me) ──
const opcoes = (it) => { const o = {}; for (const x of (it.data && it.data.options) || []) o[x.name] = x.value; return o; };

const MODELOS = ['burger-neon', 'forno-a-lenha', 'acai-tropical', 'marmita-caseira', 'sushi-zen', 'sabor-express'];
function modeloPeloNome(nome) {
  const t = nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/sushi|japon|temaki|poke/.test(t)) return 'sushi-zen';
  if (/pizz/.test(t)) return 'forno-a-lenha';
  if (/acai/.test(t)) return 'acai-tropical';
  if (/marmit|caseir|quilo/.test(t)) return 'marmita-caseira';
  if (/burg|hamb|smash|bar\b|boteco|chopp/.test(t)) return 'burger-neon';
  return 'sabor-express';
}
const ESTILOS = ['gramado-fc', 'neon-arena', 'magma-cubo', 'gamepass-galaxy', 'apex-boost-hub', 'barao-dos-cards', 'loja-cofre-arcano', 'reliquia-bazar'];
function estiloPeloJogo(jogo) {
  const t = String(jogo || '').toLowerCase();
  if (/\bfc\b|fifa|ea fc|futebol|coins/.test(t)) return 'gramado-fc';
  if (/minecraft|cubo/.test(t)) return 'magma-cubo';
  if (/roblox|robux|gamepass/.test(t)) return 'gamepass-galaxy';
  if (/valorant|lol|league|boost|elo/.test(t)) return 'apex-boost-hub';
  if (/carta|card|pokemon|tcg|magic|yugi/.test(t)) return 'barao-dos-cards';
  return 'neon-arena';
}

async function comando(it, redis, cfg) {
  const nomeCmd = it.data && it.data.name;
  const o = opcoes(it);
  const eu = quem(it);
  if (nomeCmd === 'avisar-me') {
    const u = (it.member && it.member.user) || it.user || {};
    await evento(redis, { acao: 'avisar', user_id: String(u.id || ''), quem: eu });
    return msg('🔔 Combinado, ' + eu + ': quando chegar cliente novo no canal do **sim**, eu te marco. (Para parar, use /avisar-me de novo.)', true);
  }
  const nome = limpo(o.nome, 40);
  if (!nome) return msg('Faltou o nome.', true);
  if (nomeCmd === 'pagina') {
    const modelo = MODELOS.includes(o.tipo) ? o.tipo : modeloPeloNome(nome);
    const dados = { n: nome, m: modelo, ...(o.idioma === 'en' ? { l: 'en' } : {}) };
    const texto = (cfg.textos && cfg.textos['pagina_' + (o.idioma === 'en' ? 'en' : 'pt')]) || '{u}';
    const r = await gerar(redis, 'restaurante', dados, texto);
    await evento(redis, { acao: 'pag_livre', quem: eu, url: r.url, nome, pagina: 'restaurante', modelo });
    return msg('🌐 Página de **' + nome + '** pronta (vale ' + DIAS + ' dias): ' + r.url + '\n\n**Texto pronto para mandar:**\n```\n' + r.texto + '\n```');
  }
  if (nomeCmd === 'loja') {
    const idioma = ['pt', 'en', 'es'].includes(o.idioma) ? o.idioma : 'pt';
    const jogo = limpo(o.jogo, 30);
    const estilo = ESTILOS.includes(o.estilo) ? o.estilo : estiloPeloJogo(jogo + ' ' + (o.vende || ''));
    const dados = { n: nome, j: jogo, i: limpo(o.vende, 30) || 'itens', e: estilo, l: idioma };
    const texto = (cfg.textos && cfg.textos['jogos_' + idioma]) || '{u}';
    const r = await gerar(redis, 'jogos', dados, texto);
    await evento(redis, { acao: 'pag_livre', quem: eu, url: r.url, nome, pagina: 'jogos', modelo: 'jogos:' + estilo });
    return msg('🎮 Página da loja **' + nome + '** pronta (vale ' + DIAS + ' dias): ' + r.url + '\n\n**Texto pronto para mandar:**\n```\n' + r.texto + '\n```');
  }
  if (nomeCmd === 'proposta') {
    const tabela = cfg.proposta && cfg.proposta[o.tipo || 'restaurante'];
    const modelo = tabela && tabela[o.regiao === 'fora' ? 'fora' : 'sp'];
    if (!modelo || !modelo.dados) return msg('⚠ O PC ainda não mandou a tabela de preços para o site. Abra o SniperLeads e tente de novo em 2 min.', true);
    const dados = { ...modelo.dados, n: limpo(o.nome, 60) };
    const cidade = limpo(o.cidade, 40);
    if (cidade) dados.c = cidade; else delete dados.c;
    const r = await gerar(redis, 'proposta', dados, modelo.texto);
    await evento(redis, { acao: 'prop_livre', quem: eu, url: r.url, nome });
    return msg('📄 Proposta de **' + nome + '** pronta (vale ' + DIAS + ' dias' + (o.regiao === 'fora' ? ', só o plano Digital: fora da Grande SP' : '') + '): ' + r.url +
      '\n\n**Texto pronto para mandar:**\n```\n' + r.texto + '\n```');
  }
  return msg('Comando desconhecido.', true);
}

// ── a porta de entrada ──
async function interacao(it, redis) {
  if (it.type === 1) return { type: 1 };                                 // PING do Discord
  const cfg = json(await redis.get('dc:cfg')) || {};
  if (!cfg.guild || String(it.guild_id || '') !== String(cfg.guild)) {
    return msg('Este bot só trabalha no servidor da equipe.', true);
  }
  if (it.type === 2) return comando(it, redis, cfg);
  if (it.type === 3) return botao(it, redis);
  if (it.type === 5) return modal(it, redis);
  return msg('Não entendi esse pedido.', true);
}

// ── o PC sincroniza: entrega fichas e tabelas, leva os cliques ──
//   POST /api/ops?a=discord_sync (OPS_KEY) { cfg?, leads?: [{id, nome, pag, prop}] }
//   -> { ok, eventos: [...] }
async function sincronizar(corpo, redis) {
  if (corpo && corpo.cfg && typeof corpo.cfg === 'object') {
    await redis.set('dc:cfg', JSON.stringify(corpo.cfg).slice(0, 200000));
  }
  const leads = Array.isArray(corpo && corpo.leads) ? corpo.leads.slice(0, 40) : [];
  for (const l of leads) {
    const id = String(parseInt(l && l.id, 10) || '');
    if (!id) continue;
    await redis.set('dc:lead:' + id, JSON.stringify({ nome: limpo(l.nome, 80), pag: l.pag || null, prop: l.prop || null, contato: Array.isArray(l.contato) ? l.contato.slice(0, 3) : [] }).slice(0, 20000), { ex: 86400 * 120 });
  }
  let eventos = [];
  try {
    const brutos = await redis.lpop('dc:eventos', 50);
    eventos = (Array.isArray(brutos) ? brutos : brutos ? [brutos] : []).map(json).filter(Boolean);
  } catch { eventos = []; }
  return { ok: true, eventos, leads: leads.length };
}

module.exports = { assinaturaOk, interacao, sincronizar, comSituacao, modeloPeloNome, estiloPeloJogo, hojeSP };
