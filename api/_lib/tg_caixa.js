// O Telegram do Lucas como controle remoto (22/12/2026).
// O aviso do SniperLeads chega com botões; o toque entra na fila que o PC leva.
//   · "Enviar a N" pede confirmação ("Sim, enviar") e guarda a escolha (alerta:escolhas).
//   · Responder a mensagem do aviso, escrevendo, manda o SEU texto (caixa:cmds).
// Só o chat ligado no painel (telegram:chat) é atendido.
const crypto = require('crypto');
const { parse } = require('./util');
const { tg, chatId, webhookSecret } = require('./telegram');

const SITE = 'https://www.lhartdesign.com';
const DIAS = 7;
const VIDA = 86400 * DIAS;

function chaveCaixa() {
  const k = String(process.env.OPS_KEY || '');
  if (k.length < 16) return '';
  return crypto.createHmac('sha256', k).update('caixa-celular').digest('base64url').slice(0, 32);
}

// O webhook antigo só recebia mensagens: sem isto o toque no botão nunca chega.
async function garantirWebhook(redis) {
  if (String(await redis.get('telegram:wh') || '') === 'v2') return true;
  const r = await tg('setWebhook', { url: SITE + '/api/telegram', secret_token: webhookSecret(), allowed_updates: ['message', 'callback_query'] });
  if (r && r.ok) { await redis.set('telegram:wh', 'v2', { ex: 86400 * 7 }); return true; }
  return false;
}

function teclado(tok, n) {
  const linhas = [];
  for (let i = 1; i <= n; i++) linhas.push([{ text: '✅ Enviar a ' + i, callback_data: 'e:' + tok + ':' + i }]);
  const k = chaveCaixa();
  if (k) linhas.push([{ text: '📥 Abrir a Caixa', url: SITE + '/caixa?k=' + k }]);
  return { inline_keyboard: linhas };
}

async function mandarAlerta(redis, tok, texto, opcoes, temPhone) {
  const dest = await chatId(redis);
  if (!dest) return false;
  try { await garantirWebhook(redis); } catch { /* o aviso sai mesmo assim */ }
  let corpo = texto.replace(/\n*📥 Abrir na Caixa do celular:[^\n]*/g, '')
    .replace('(toque no link da que quiser e confirme)', '(toque no botão da que quiser)');
  opcoes.forEach((o, i) => { corpo += '\n\n' + (i + 1) + ') ' + o; });
  if (temPhone) corpo += '\n\n✍️ Para mandar outro texto, responda esta mensagem.';
  if (corpo.length > 3900) corpo = corpo.slice(0, 3890) + '…';
  const r = await tg('sendMessage', { chat_id: dest, text: corpo, disable_web_page_preview: true, reply_markup: teclado(tok, opcoes.length) });
  if (!r || !r.ok) return false;
  try { await redis.set('tg:msg:' + r.result.message_id, tok, { ex: VIDA }); } catch { /* só a resposta escrita depende disto */ }
  return true;
}

async function pcLigado(redis) {
  const v = parseInt(await redis.get('caixa:vivo') || '0', 10) || 0;
  return Date.now() - v < 90000;
}
const quandoSai = (ligado) => ligado ? 'O PC envia em instantes e eu confirmo aqui.' : '🔴 O PC está desligado. Envio assim que ele ligar e confirmo aqui.';

async function toque(cb, redis) {
  const chat = cb.message && cb.message.chat && cb.message.chat.id;
  const mid = cb.message && cb.message.message_id;
  const responder = (text, alerta) => tg('answerCallbackQuery', { callback_query_id: cb.id, text: text || '', show_alert: !!alerta });
  const trocar = (kb) => tg('editMessageReplyMarkup', { chat_id: chat, message_id: mid, reply_markup: kb });
  const [acao, tokCru, nTxt] = String(cb.data || '').split(':');
  const tok = String(tokCru || '').replace(/[^\w-]/g, '').slice(0, 32);
  const n = parseInt(nTxt || '0', 10);

  if (acao === 't' || acao === 'x') {                       // o texto que ele escreveu
    const cmd = parse(await redis.get('tg:txt:' + tok));
    if (!cmd) { await responder('Isso já foi usado ou venceu.', true); await trocar({ inline_keyboard: [] }); return; }
    if (acao === 'x') { await redis.del('tg:txt:' + tok); await responder('Cancelado'); await trocar({ inline_keyboard: [[{ text: 'Cancelado', callback_data: 'n' }]] }); return; }
    if (!(await redis.set('alerta:usado:' + tok, '1', { ex: VIDA, nx: true }))) { await responder('Já está na fila.'); return; }
    await redis.rpush('caixa:cmds', JSON.stringify({ ...cmd, em: Date.now() }));
    await redis.expire('caixa:cmds', VIDA);
    await redis.del('tg:txt:' + tok);
    await responder(quandoSai(await pcLigado(redis)), true);
    await trocar({ inline_keyboard: [[{ text: '⏳ Na fila do PC', callback_data: 'n' }]] });
    return;
  }
  if (acao !== 'e' && acao !== 's' && acao !== 'v') { await responder(); return; }
  const dados = parse(await redis.get('alerta:' + tok));
  if (!dados) { await responder('Este aviso venceu. Responda pela Caixa.', true); await trocar(teclado(tok, 0)); return; }
  if (acao === 'v') { await responder(); await trocar(teclado(tok, dados.n)); return; }
  if (!(n >= 1 && n <= dados.n)) { await responder(); return; }
  if (acao === 'e') {
    await responder();
    await trocar({ inline_keyboard: [[{ text: '📤 Sim, enviar a ' + n + ' ao cliente', callback_data: 's:' + tok + ':' + n }], [{ text: 'Voltar', callback_data: 'v:' + tok }]] });
    return;
  }
  if (!(await redis.set('alerta:usado:' + tok, '1', { ex: VIDA, nx: true }))) { await responder('Você já escolheu a resposta deste aviso.', true); await trocar(teclado(tok, 0)); return; }
  await redis.rpush('alerta:escolhas', JSON.stringify({ id: dados.id, n, em: Date.now() }));
  await redis.expire('alerta:escolhas', VIDA);
  await responder(quandoSai(await pcLigado(redis)), true);
  await trocar({ inline_keyboard: [[{ text: '⏳ Opção ' + n + ' na fila do PC', callback_data: 'n' }]] });
}

// Respondeu o aviso escrevendo: mostra o que vai sair e pede o ok.
async function escrito(msg, redis) {
  const tok = String(await redis.get('tg:msg:' + msg.reply_to_message.message_id) || '');
  const dados = tok ? parse(await redis.get('alerta:' + tok)) : null;
  const texto = String(msg.text || '').trim().slice(0, 2000);
  const falar = (text, kb) => tg('sendMessage', { chat_id: msg.chat.id, text, disable_web_page_preview: true, ...(kb ? { reply_markup: kb } : {}) });
  if (!dados || !dados.phone) { await falar('Não achei o cliente desse aviso (vale por ' + DIAS + ' dias). Responda pela Caixa.', teclado('', 0)); return; }
  if (!texto) { await falar('Só consigo mandar texto. Escreva a resposta.'); return; }
  const novo = crypto.randomBytes(9).toString('base64url');
  await redis.set('tg:txt:' + novo, JSON.stringify({ id: novo, acao: 'escrever', phone: dados.phone, texto, de: 'telegram' }), { ex: 86400 });
  await falar('Mandar para ' + (dados.nome || 'o cliente') + '?\n\n' + texto,
    { inline_keyboard: [[{ text: '📤 Sim, enviar', callback_data: 't:' + novo }], [{ text: 'Cancelar', callback_data: 'x:' + novo }]] });
}

// true = era do Lucas e já foi tratado aqui.
async function tratar(upd, redis) {
  const cb = upd && upd.callback_query;
  const msg = upd && upd.message;
  const chat = cb ? cb.message && cb.message.chat : msg && msg.chat;
  if (!chat || (!cb && !(msg && msg.reply_to_message))) return false;
  const dono = String(await chatId(redis) || '');
  if (!dono || String(chat.id) !== dono || chat.type !== 'private') return !!cb;
  if (cb) await toque(cb, redis); else await escrito(msg, redis);
  return true;
}

// O PC leva a fila e confirma na volta seguinte o que recebeu: se a internet cair
// no meio, o pedido continua aqui. `recebidos` = ids do começo da fila.
async function levar(redis, lista, idDe, corpo, max) {
  const ler = async () => ((await redis.lrange(lista, 0, max - 1)) || []).map(parse);
  let fila = await ler();
  if (!Array.isArray(corpo.recebidos)) {                      // programa antigo: leva e apaga
    if (fila.length) await redis.ltrim(lista, fila.length, -1);
    return fila.filter(Boolean);
  }
  const vistos = new Set(corpo.recebidos.map(String));
  let n = 0;
  while (n < fila.length && (!fila[n] || vistos.has(idDe(fila[n])))) n++;
  if (n) { await redis.ltrim(lista, n, -1); fila = await ler(); }
  return fila.filter(Boolean);
}

module.exports = { mandarAlerta, tratar, levar, garantirWebhook, chaveCaixa, VIDA };
