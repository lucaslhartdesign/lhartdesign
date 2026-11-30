/* Motor das demos de hospedagem (hotel e barco).
   A página define window.HOSP (nome, unidade, cardápio, serviços, reservas, conversa, setores...) e carrega este arquivo.
   Tudo roda no navegador: o celular do hóspede e o painel da equipe compartilham o mesmo estado.
   Os textos são escritos em português; i18n-hospeda.js traduz para EN/ES pelo LH (i18n-pages.js).
   Link: ?n=<nome do cliente> troca o nome do hotel/barco; ?p=<link da proposta> faz o "Voltar" levar à proposta. */
(function () {
  'use strict';
  var C = window.HOSP;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var T = function (s) { return window.LH ? LH.t(s) : s; };
  var find = function (list, id) { return list.filter(function (x) { return x.id === id; })[0]; };

  /* ---------- nome do cliente e volta para a proposta, pelo link ---------- */
  var Q = new URLSearchParams(location.search);
  var nomeLink = (Q.get('n') || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (nomeLink) {
    C.nome = nomeLink;
    C.titulo = { pt: nomeLink + ' | Lhart Design', en: nomeLink + ' | Lhart Design', es: nomeLink + ' | Lhart Design' };
    Array.prototype.forEach.call(document.querySelectorAll('.pn'), function (e) { e.textContent = nomeLink; });
    document.body.classList.add('pessoal');
  }
  var volta = Q.get('p') || '';
  if (/^https:\/\/www\.lhartdesign\.com\//.test(volta)) {
    var vb = $('#volta');
    if (vb) { vb.href = volta; vb.innerHTML = '<span>' + esc('← Voltar para a proposta') + '</span>'; }
  }

  /* ---------- preço: R$ em português, US$ em inglês e espanhol ---------- */
  function money(p) {
    if (!p[0]) return esc(T('Sem custo'));
    var l = window.LH ? LH.lang : 'pt';
    if (l === 'pt') return 'R$ ' + p[0].toFixed(2).replace('.', ',');
    var v = p[1];
    return 'US$ ' + (v % 1 ? v.toFixed(2) : String(v));
  }
  function sum(lines) { return lines.reduce(function (a, x) { return [a[0] + x.p[0] * x.q, a[1] + x.p[1] * x.q]; }, [0, 0]); }
  function parts(det) { return (Array.isArray(det) ? det : det ? [det] : []).map(function (d) { return '<span>' + esc(d) + '</span>'; }).join(', '); }

  /* ---------- estado ---------- */
  var FLOW = {
    pedido: { st: ['Recebido', 'Preparando', 'A caminho', 'Entregue'], bt: ['Aceitar', 'Saiu para entregar', 'Entregue'] },
    servico: { st: ['Recebido', 'Em andamento', 'A caminho', 'Feito'], bt: ['Aceitar', 'A caminho', 'Feito'] },
    exp: { st: ['Pedido de reserva', 'Confirmada'], bt: ['Confirmar reserva'] }
  };
  var COLS = [
    { k: 0, t: 'Novos', c: 'var(--c0)' }, { k: 1, t: 'Em andamento', c: 'var(--c1)' },
    { k: 2, t: 'A caminho', c: 'var(--c2)' }, { k: 3, t: 'Concluídos', c: 'var(--c3)' }
  ];
  var S = { tab: 'inicio', cat: C.cats[0].id, cart: {}, orders: [], acct: [], filter: 'todos', seq: 40, sheet: null,
    view: 'hospede', staff: 'pedidos', conv: C.unidade, chats: {}, unreadG: 0 };
  var now = Date.now();
  C.seed.forEach(function (o) { S.orders.push(mk(o.tipo, o.unidade, o.setor, o.itens, o.nota || '', o.pag || '', now - o.min * 60000, o.status, false)); });
  S.chats[C.unidade] = { msgs: [{ de: 'eq', t: C.chatBoasVindas, at: now }], unread: 0 };
  C.chatSeed.forEach(function (c) { S.chats[c.unidade] = { msgs: c.msgs.map(function (m) { return { de: m[0], t: m[1], at: now - m[2] * 60000 }; }), unread: c.unread || 0 }; });

  function mk(tipo, unidade, setor, itens, nota, pag, t0, status, mine) {
    return { id: ++S.seq, tipo: tipo, unidade: unidade, setor: setor, itens: itens, nota: nota, pag: pag, t0: t0, status: status, mine: mine, fresh: !mine && status === 0 };
  }
  function colOf(o) { return o.tipo === 'exp' ? (o.status ? 3 : 0) : o.status; }
  function stLabel(o) { return FLOW[o.tipo].st[o.status]; }
  function done(o) { return o.status === FLOW[o.tipo].st.length - 1; }
  function unreadStaff() { var n = 0; for (var k in S.chats) n += S.chats[k].unread; return n; }

  /* ---------- celular do hóspede ---------- */
  var TABS = [
    { id: 'inicio', e: '🏠', t: 'Início' }, { id: 'pedir', e: C.icoPedir, t: 'Pedir' },
    { id: 'reservar', e: '📅', t: 'Reservar' }, { id: 'chat', e: '💬', t: 'Conversa' }, { id: 'conta', e: '🧾', t: C.contaAba }
  ];
  function cover() {
    var h = '<div class="cover"><div class="who">' + esc('Olá, ' + C.hospede) + '</div><h2>' + esc(C.nome) + '</h2><div class="sub">' + esc(C.sub) + '</div>';
    if (C.rota) {
      h += '<div class="route" aria-label="' + esc(T('Roteiro do passeio')) + '">' + C.rota.map(function (r, i) {
        var cl = i < C.rotaAgora ? 'done' : i === C.rotaAgora ? 'now' : '';
        return '<div class="' + cl + '"><small>' + esc(i === C.rotaAgora ? 'Agora' : r.h) + '</small><span>' + esc(r.n) + '</span></div>';
      }).join('') + '</div>';
    }
    return h + '<div class="fob"><i aria-hidden="true">' + C.fobIco + '</i><span><b>' + esc(C.unidade) + '</b></span></div></div>';
  }
  function myOrders() { return S.orders.filter(function (o) { return o.mine; }); }
  function tracks(onlyOpen) {
    return myOrders().filter(function (o) { return !onlyOpen || !done(o); }).slice().reverse().map(function (o) {
      var n = FLOW[o.tipo].st.length, steps = '';
      for (var i = 0; i < n; i++) steps += '<span class="' + (i <= o.status ? 'on' : '') + '"></span>';
      var name = o.itens.map(function (x) { return x.n; }).slice(0, 2);
      return '<div class="track"><div class="hd"><b>' + name.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join(', ') +
        (o.itens.length > 2 ? ' …' : '') + '</b><span class="st' + (done(o) ? ' ok' : '') + '">' + esc(stLabel(o)) + '</span></div>' +
        (o.tipo === 'exp' && o.itens[0].det ? '<div class="when">' + parts(o.itens[0].det) + '</div>' : '') +
        '<div class="steps" style="--n:' + n + '">' + steps + '</div>' +
        (done(o) ? '' : '<div class="hint">' + esc(o.tipo === 'exp' ? C.dicaExp : C.dicaPedido) + '</div>') + '</div>';
    }).join('');
  }
  function cartCount() { var n = 0; for (var k in S.cart) n += S.cart[k]; return n; }
  function cartLines() {
    var out = [];
    C.cats.forEach(function (c) { c.itens.forEach(function (it) { if (S.cart[it.id]) out.push({ id: it.id, n: it.nome, p: it.p, q: S.cart[it.id], setor: c.setor }); }); });
    return out;
  }
  function chatHtml(unidade, lado) {
    var ch = S.chats[unidade];
    return ch.msgs.map(function (m) {
      var meu = lado === 'g' ? m.de === 'g' : m.de === 'eq';
      return '<div class="bb ' + (meu ? 'me' : 'ot') + '"><span>' + esc(m.t) + '</span></div>';
    }).join('');
  }

  function guest() {
    var h = '';
    if (S.tab === 'inicio') {
      h += cover();
      h += '<div class="intro"><h3>' + esc(C.introTit) + '</h3><div class="acts">' +
        '<button class="act" data-tab="pedir"><span class="e" aria-hidden="true">' + C.icoPedir + '</span><span><b>' + esc('Fazer um pedido') + '</b><small>' + esc(C.introPedir) + '</small></span></button>' +
        '<button class="act" data-tab="reservar"><span class="e" aria-hidden="true">📅</span><span><b>' + esc('Reservar um horário') + '</b><small>' + esc(C.introReservar) + '</small></span></button>' +
        '<button class="act" data-tab="chat"><span class="e" aria-hidden="true">💬</span><span><b>' + esc(C.chatNome) + '</b><small>' + esc('Responde em poucos minutos') + '</small></span></button>' +
        '</div></div>';
      h += tracks(true);
      h += '<div class="h3">' + esc('Precisa de algo?') + '</div><div class="pad muted" style="padding-top:0">' + esc(C.servIntro) + '</div>';
      h += '<div class="grid2">' + C.servicos.map(function (s) {
        return '<button class="tile" data-serv="' + s.id + '"><span class="e" aria-hidden="true">' + s.e + '</span><b>' + esc(s.nome) + '</b>' +
          (s.desc ? '<small>' + esc(s.desc) + '</small>' : '') + '</button>';
      }).join('') + '</div>';
      h += '<div class="h3" style="font-size:16px">' + esc(C.infoTit) + '</div>';
      h += '<div class="info">' + C.info.map(function (i) { return '<div><small>' + esc(i.t) + '</small><b>' + esc(i.v) + '</b></div>'; }).join('') + '</div><div style="height:16px"></div>';
    } else if (S.tab === 'pedir') {
      h += '<div class="h3">' + esc('Fazer um pedido') + '</div><div class="pad muted" style="padding-top:0">' + esc(C.pedirIntro) + '</div>';
      h += '<div class="chips" role="group">' + C.cats.map(function (c) {
        return '<button class="chip" data-cat="' + c.id + '" aria-pressed="' + (S.cat === c.id) + '">' + esc(c.nome) + '</button>';
      }).join('') + '</div>';
      var cat = find(C.cats, S.cat);
      h += '<div class="items">' + cat.itens.map(function (it) {
        var q = S.cart[it.id] || 0;
        return '<div class="it"><div class="art" aria-hidden="true">' + it.e + '</div><div><b>' + esc(it.nome) + '</b>' +
          (it.desc ? '<div class="d">' + esc(it.desc) + '</div>' : '') + '<div class="p">' + money(it.p) + '</div></div>' +
          '<button class="add" data-add="' + it.id + '" aria-label="' + esc(T('Adicionar')) + '">+' + (q ? '<span class="q">' + q + '</span>' : '') + '</button></div>';
      }).join('') + '</div>';
    } else if (S.tab === 'reservar') {
      h += '<div class="h3">' + esc('Reservar um horário') + '</div><div class="pad muted" style="padding-top:0">' + esc(C.expIntro) + '</div>';
      h += tracks(true).replace(/<div class="track">/g, '<div class="track" style="margin-bottom:12px">');
      h += C.exps.map(function (x) {
        return '<div class="exp"><div class="top"><div class="art" aria-hidden="true">' + x.e + '</div><div><b>' + esc(x.nome) + '</b><div class="d">' + esc(x.desc) + '</div>' +
          '<div class="p">' + money(x.p) + (x.porPessoa && x.p[0] ? ' <span class="muted">' + esc(T('por pessoa')) + '</span>' : '') + '</div></div></div>' +
          '<div class="bt"><span class="muted" style="font-size:12.5px">' + esc(x.quando) + '</span><button data-exp="' + x.id + '">' + esc(x.dias ? 'Ver horários' : 'Reservar') + '</button></div></div>';
      }).join('') + '<div style="height:20px"></div>';
    } else if (S.tab === 'chat') {
      h += '<div class="chathd"><span class="av" aria-hidden="true">' + C.chatIco + '</span><span><b>' + esc(C.chatQuem) + '</b><small>' + esc('Responde em poucos minutos') + '</small></span></div>';
      h += '<div class="msgs" id="g-msgs">' + chatHtml(C.unidade, 'g') + '</div>';
      h += '<div class="sug">' + C.chatSugestoes.map(function (s, i) { return '<button class="chip" data-sug="' + i + '">' + esc(s) + '</button>'; }).join('') + '</div>';
      h += '<div class="hint" style="margin:0 16px 10px">' + esc(C.dicaChat) + '</div>';
    } else {
      h += '<div class="h3">' + esc(C.contaTitulo) + '</div><div class="acct">';
      if (!S.acct.length) h += '<div class="empty">' + esc('Nada por aqui ainda. O que você pedir aparece nesta lista.') + '</div>';
      S.acct.forEach(function (a) {
        h += '<div class="line"><span><b>' + a.q + '×</b> <span>' + esc(a.n) + '</span>' + (a.pago ? ' <span class="paid">' + esc('Pago') + '</span>' : '') + '</span><span>' + money([a.p[0] * a.q, a.p[1] * a.q]) + '</span></div>';
      });
      var open = S.acct.filter(function (a) { return !a.pago; });
      if (S.acct.length) h += '<div class="tot"><span>' + esc('Em aberto') + '</span><span>' + money(sum(open)) + '</span></div>';
      h += '</div>';
      if (C.pagarAgora && open.length) h += '<div class="pad"><button class="go" data-pixall><span>' + esc('Pagar agora com Pix') + '</span><span>' + money(sum(open)) + '</span></button></div>';
      h += '<div class="note">' + esc(C.contaNota) + '</div>' + tracks(false) + '<div style="height:24px"></div>';
    }
    return h;
  }

  function sheetHtml() {
    var s = S.sheet;
    if (!s) return '';
    var h = '<div class="sheet" data-close><div class="box" role="dialog" aria-modal="true"><div class="grab"></div><button class="x" data-x aria-label="' + esc(T('Fechar')) + '">✕</button>';
    if (s.k === 'cart') {
      var lines = cartLines();
      h += '<h4>' + esc('Seu pedido') + '</h4><div class="muted" style="font-size:13px"><span>' + esc('Entregamos em') + '</span> <b>' + esc(C.unidade) + '</b></div><div style="margin-top:10px">';
      lines.forEach(function (l) {
        h += '<div class="line"><span>' + esc(l.n) + '<br><small class="muted">' + money(l.p) + '</small></span><span class="qt"><button data-dec="' + l.id + '" aria-label="' + esc(T('Diminuir')) + '">−</button><b>' + l.q + '</b><button data-inc="' + l.id + '" aria-label="' + esc(T('Aumentar')) + '">+</button></span></div>';
      });
      h += '</div><label class="lab" for="nota">' + esc('Observação') + '</label><input id="nota" class="in" placeholder="' + esc(C.notaPh) + '" value="' + esc(s.nota || '') + '">';
      h += '<span class="lab">' + esc('Como pagar') + '</span><div class="opts">' + C.pagar.map(function (p, i) {
        return '<button data-pag="' + i + '" aria-pressed="' + ((s.pag || 0) === i) + '">' + esc(p) + '</button>';
      }).join('') + '</div>';
      h += '<button class="go" data-send><span>' + esc('Enviar pedido') + '</span><span>' + money(sum(lines)) + '</span></button>';
    } else if (s.k === 'serv') {
      var sv = find(C.servicos, s.id);
      h += '<h4>' + esc(sv.nome) + '</h4>' + (sv.desc ? '<div class="muted" style="font-size:13px">' + esc(sv.desc) + '</div>' : '');
      if (sv.opcoes) {
        h += '<span class="lab">' + esc(sv.rotulo || 'Quando') + '</span><div class="opts">' + sv.opcoes.map(function (o, i) {
          return '<button data-opt="' + i + '" aria-pressed="' + ((s.opt || 0) === i) + '">' + esc(o) + '</button>';
        }).join('') + '</div>';
      }
      h += '<label class="lab" for="nota">' + esc('Observação') + '</label><input id="nota" class="in" placeholder="' + esc(T('Opcional')) + '" value="' + esc(s.nota || '') + '">';
      h += '<button class="go" data-sendserv><span>' + esc('Pedir') + '</span><span>' + esc('Sem custo') + '</span></button>';
    } else if (s.k === 'exp') {
      var x = find(C.exps, s.id), pess = s.pess || x.pessIni || 2, tot = x.porPessoa ? [x.p[0] * pess, x.p[1] * pess] : x.p;
      h += '<h4>' + esc(x.nome) + '</h4><div class="muted" style="font-size:13px">' + esc(x.desc) + '</div>';
      if (x.dias) {
        var dia = s.dia || 0;
        h += '<span class="lab">' + esc('Dia') + '</span><div class="opts">' + x.dias.map(function (d, i) {
          return '<button data-dia="' + i + '" aria-pressed="' + (dia === i) + '">' + esc(d) + '</button>';
        }).join('') + '</div>';
        h += '<span class="lab">' + esc('Horário') + '</span><div class="slots">' + x.horas.map(function (hr, i) {
          var cheio = (x.lotado || []).indexOf(dia + '|' + hr) > -1;
          return '<button data-hora="' + i + '" aria-pressed="' + (s.hora === i) + '"' + (cheio ? ' disabled' : '') + '><span>' + esc(hr) + '</span>' + (cheio ? '<small>' + esc('Lotado') + '</small>' : '') + '</button>';
        }).join('') + '</div>';
      } else {
        h += '<span class="lab">' + esc(x.rotulo || 'Horário') + '</span><div class="opts">' + x.horarios.map(function (o, i) {
          return '<button data-opt="' + i + '" aria-pressed="' + ((s.opt || 0) === i) + '">' + esc(o) + '</button>';
        }).join('') + '</div>';
      }
      if (x.porPessoa || x.pessoas) h += '<span class="lab">' + esc('Pessoas') + '</span><span class="qt"><button data-pm="-1" aria-label="' + esc(T('Diminuir')) + '">−</button><b>' + pess + '</b><button data-pm="1" aria-label="' + esc(T('Aumentar')) + '">+</button></span>';
      h += '<div class="tot"><span>' + esc('Total') + '</span><span>' + money(tot) + '</span></div>';
      h += '<div class="muted" style="font-size:12.5px;margin-top:4px">' + esc(x.p[0] ? C.expNota : C.expNotaGratis) + '</div>';
      var pronto = !x.dias || s.hora != null;
      h += '<button class="go" data-sendexp' + (pronto ? '' : ' disabled') + '><span>' + esc(pronto ? 'Pedir reserva' : 'Escolha um horário') + '</span><span>' + money(tot) + '</span></button>';
    } else if (s.k === 'pix') {
      h += '<h4>' + esc('Pagar com Pix') + '</h4><div class="pix"><div class="qr" role="img" aria-label="' + esc(T('QR Code de exemplo')) + '"></div>' +
        (s.ok ? '<b style="color:#1aa86a">' + esc('Pagamento confirmado') + '</b>' : '<div class="muted"><span class="spin"></span><span>' + esc('Aguardando pagamento') + '</span></div>') +
        '<div class="muted" style="font-size:12.5px">' + esc('Demonstração: nada é cobrado.') + '</div></div>';
    }
    return h + '</div></div>';
  }

  function renderGuest() {
    var sc = $('#g-sc'), top = sc.scrollTop, keepTab = sc.getAttribute('data-tab') === S.tab;
    if (S.tab === 'chat' && (window.innerWidth > 1100 || S.view === 'hospede')) S.unreadG = 0;
    sc.innerHTML = guest();
    sc.setAttribute('data-tab', S.tab);
    sc.scrollTop = keepTab ? top : 0;
    var m = $('#g-msgs'); if (m) m.scrollTop = m.scrollHeight;
    $('#g-comp').hidden = S.tab !== 'chat';
    var n = cartCount(), bar = $('#g-cbar');
    if (S.tab === 'pedir' && n) {
      bar.hidden = false;
      bar.innerHTML = '<span><span>' + esc('Ver pedido') + '</span> · <span class="cn">' + esc(n === 1 ? '1 item' : n + ' itens') + '</span></span><span>' + money(sum(cartLines())) + '</span>';
    } else bar.hidden = true;
    $('#g-tabs').innerHTML = TABS.map(function (t) {
      var badge = t.id === 'conta' ? S.acct.filter(function (a) { return !a.pago; }).length : t.id === 'chat' ? S.unreadG : 0;
      return '<button role="tab" data-tab="' + t.id + '" aria-selected="' + (S.tab === t.id) + '"><span class="e" aria-hidden="true">' + t.e + '</span><span>' + esc(t.t) + '</span>' + (badge ? '<span class="n">' + badge + '</span>' : '') + '</button>';
    }).join('');
    $('#g-sheet').innerHTML = sheetHtml();
  }

  /* ---------- painel da equipe ---------- */
  function ago(t) { var m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'agora' : 'há ' + m + ' min'; }
  function renderStaff() {
    var cnt = [0, 0, 0, 0];
    S.orders.forEach(function (o) { cnt[colOf(o)]++; });
    var un = unreadStaff();
    $('#k-cnt').innerHTML = '<span><b>' + cnt[0] + '</b><span>' + esc('novos') + '</span></span><span><b>' + (cnt[1] + cnt[2]) + '</b><span>' + esc('em andamento') + '</span></span>';
    $('#k-seg').innerHTML = '<button data-staff="pedidos" aria-pressed="' + (S.staff === 'pedidos') + '">' + esc('Pedidos') + '</button>' +
      '<button data-staff="conversas" aria-pressed="' + (S.staff === 'conversas') + '"><span>' + esc('Conversas') + '</span>' + (un ? ' <em>' + un + '</em>' : '') + '</button>';
    var ped = S.staff === 'pedidos';
    $('#k-f').hidden = !ped; $('#k-b').hidden = !ped; $('#k-c').hidden = ped;
    if (ped) {
      var list = S.orders.filter(function (o) { return S.filter === 'todos' || o.setor === S.filter; });
      $('#k-f').innerHTML = [['todos', 'Todos']].concat(C.setores).map(function (s) {
        return '<button class="chip" data-f="' + s[0] + '" aria-pressed="' + (S.filter === s[0]) + '">' + esc(s[1]) + '</button>';
      }).join('') + '<button class="sim" data-sim>' + esc(C.simular) + '</button>';
      $('#k-b').innerHTML = COLS.map(function (c) {
        var os = list.filter(function (o) { return colOf(o) === c.k; }).sort(function (a, b) { return c.k === 3 ? b.t0 - a.t0 : (b.mine - a.mine) || (a.t0 - b.t0); });
        if (c.k === 3) os = os.slice(0, 5);
        return '<div class="kcol" style="--col:' + c.c + '"><h5><span>' + esc(c.t) + '</span><em>' + os.length + '</em></h5>' +
          (os.length ? os.map(card).join('') : '<div class="kempty">' + esc('Nada aqui') + '</div>') + '</div>';
      }).join('');
      S.orders.forEach(function (o) { o.fresh = false; });
    } else {
      if (S.chats[S.conv]) S.chats[S.conv].unread = 0;
      var keys = Object.keys(S.chats).sort(function (a, b) { var la = S.chats[a].msgs, lb = S.chats[b].msgs; return lb[lb.length - 1].at - la[la.length - 1].at; });
      var ch = S.chats[S.conv];
      $('#k-c').innerHTML = '<div class="cl">' + keys.map(function (k) {
        var c = S.chats[k], last = c.msgs[c.msgs.length - 1];
        return '<button data-conv="' + esc(k) + '" aria-pressed="' + (S.conv === k) + '"><b>' + esc(k) + '</b>' + (k === C.unidade ? '<span class="meb">' + esc('Você') + '</span>' : '') +
          (c.unread ? '<em>' + c.unread + '</em>' : '') + '<small>' + esc(last.t) + '</small></button>';
      }).join('') + '</div><div class="ct"><div class="cth"><b>' + esc(S.conv) + '</b><span>' + esc(ago(ch.msgs[ch.msgs.length - 1].at)) + '</span></div>' +
        '<div class="msgs" id="k-msgs">' + chatHtml(S.conv, 'k') + '</div>' +
        '<div class="sug">' + C.chatRespostas.map(function (r, i) { return '<button class="chip" data-resp="' + i + '">' + esc(r) + '</button>'; }).join('') + '</div>' +
        '<form class="comp" data-kform><input class="in" id="k-in" placeholder="' + esc(T('Escreva uma resposta')) + '" autocomplete="off"><button class="send" aria-label="' + esc(T('Enviar')) + '">➤</button></form></div>';
      var km = $('#k-msgs'); if (km) km.scrollTop = km.scrollHeight;
    }
    var badge = S.orders.filter(function (o) { return o.status === 0 && o.mine; }).length + (S.chats[C.unidade] ? S.chats[C.unidade].unread : 0);
    var d = $('#mt-k .dot'); if (d) { d.textContent = badge; d.className = 'dot' + (badge && S.view !== 'equipe' ? ' on' : ''); }
    var dg = $('#mt-g .dot'); if (dg) { dg.textContent = S.unreadG; dg.className = 'dot' + (S.unreadG && S.view !== 'hospede' ? ' on' : ''); }
  }
  function card(o) {
    var f = FLOW[o.tipo], bt = !done(o) ? f.bt[o.status] : null;
    var setor = (C.setores.filter(function (s) { return s[0] === o.setor; })[0] || ['', ''])[1];
    return '<div class="ko' + (o.fresh ? ' new' : '') + (o.mine && !done(o) ? ' me' : '') + '" style="--col:' + COLS[colOf(o)].c + '">' +
      '<div class="u"><b>' + esc(o.unidade) + '</b><span>' + esc(ago(o.t0)) + '</span></div>' +
      '<div class="sx"><span>' + esc(setor) + '</span>' + (o.mine && !done(o) ? '<span class="meb">' + esc('Você') + '</span>' : '') + '</div>' +
      '<ul>' + o.itens.map(function (x) { return '<li>' + (x.q ? '<b>' + x.q + '×</b> ' : '') + '<span>' + esc(x.n) + '</span>' + (x.det ? ' · ' + parts(x.det) : '') + '</li>'; }).join('') + '</ul>' +
      (o.nota ? '<div class="nt">' + esc(o.nota) + '</div>' : '') + (o.pag ? '<span class="pg' + (o.pagOk ? ' ok' : '') + '">' + esc(o.pag) + '</span>' : '') +
      (bt ? '<button class="ac" data-adv="' + o.id + '">' + esc(bt) + '</button>' : '') + '</div>';
  }

  /* ---------- ações ---------- */
  var toastT;
  function toast(msg, quem) {
    var el = $('#g-toast');
    el.innerHTML = '<div class="toast" role="status"><span aria-hidden="true">' + (quem ? '💬' : '🔔') + '</span><span>' + (quem ? '<b>' + esc(quem) + '</b> ' : '') + '<span>' + esc(msg) + '</span></span></div>';
    clearTimeout(toastT); toastT = setTimeout(function () { el.innerHTML = ''; }, 3200);
  }
  function render() { renderGuest(); renderStaff(); }
  function advance(id) {
    var o = S.orders.filter(function (x) { return x.id === id; })[0];
    if (!o || done(o)) return;
    o.status++;
    if (o.tipo === 'exp' && o.mine && done(o) && o.preco && o.preco[0]) S.acct.push({ n: o.itens[0].n, q: 1, p: o.preco, pago: false });
    if (o.mine) toast(o.tipo === 'exp' && !(o.preco && o.preco[0]) ? C.avisoReservaGratis : C.avisos[o.tipo][o.status - 1]);
    render();
  }
  function addOrder(o) { o.fresh = true; S.orders.push(o); }
  function say(unidade, de, txt) {
    txt = String(txt || '').trim().slice(0, 300);
    if (!txt) return;
    var ch = S.chats[unidade]; ch.msgs.push({ de: de, t: txt, at: Date.now() });
    if (de === 'g' && !(S.view === 'equipe' && S.staff === 'conversas' && S.conv === unidade) && !(window.innerWidth > 1100 && S.staff === 'conversas' && S.conv === unidade)) ch.unread++;
    if (de === 'eq' && unidade === C.unidade) {
      if (S.tab !== 'chat' || (window.innerWidth <= 1100 && S.view !== 'hospede')) S.unreadG++;
      if (S.tab !== 'chat') toast(txt, C.chatQuem);
    }
    render();
  }

  document.addEventListener('submit', function (e) {
    e.preventDefault();
    if (e.target.matches('[data-gform]')) { var i = $('#g-in'); say(C.unidade, 'g', i.value); $('#g-in').value = ''; $('#g-in').focus(); }
    if (e.target.matches('[data-kform]')) { var k = $('#k-in'); say(S.conv, 'eq', k.value); var k2 = $('#k-in'); if (k2) k2.focus(); }
  });

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button, [data-close]');
    if (!b || b.closest('form') && b.type !== 'button' && !b.dataset.sug && !b.dataset.resp) return;
    var d = b.dataset;
    if (d.close !== undefined && e.target !== b) return;
    if (d.close !== undefined || d.x !== undefined) { S.sheet = null; return renderGuest(); }
    if (d.tab) { S.tab = d.tab; S.sheet = null; return renderGuest(); }
    if (d.cat) { S.cat = d.cat; return renderGuest(); }
    if (d.add) { S.cart[d.add] = (S.cart[d.add] || 0) + 1; return renderGuest(); }
    if (d.inc) { S.cart[d.inc]++; return renderGuest(); }
    if (d.dec) { S.cart[d.dec]--; if (S.cart[d.dec] <= 0) delete S.cart[d.dec]; if (!cartCount()) S.sheet = null; return renderGuest(); }
    if (b.id === 'g-cbar') { S.sheet = { k: 'cart', pag: 0 }; return renderGuest(); }
    if (d.pag) { keepNote(); S.sheet.pag = +d.pag; return renderGuest(); }
    if (d.opt) { keepNote(); S.sheet.opt = +d.opt; return renderGuest(); }
    if (d.dia) { S.sheet.dia = +d.dia; S.sheet.hora = null; return renderGuest(); }
    if (d.hora) { S.sheet.hora = +d.hora; return renderGuest(); }
    if (d.pm) { var x = find(C.exps, S.sheet.id); S.sheet.pess = Math.max(1, Math.min(x.max || 12, (S.sheet.pess || x.pessIni || 2) + +d.pm)); return renderGuest(); }
    if (d.serv) { S.sheet = { k: 'serv', id: d.serv, opt: 0 }; return renderGuest(); }
    if (d.exp) { var x0 = find(C.exps, d.exp); S.sheet = { k: 'exp', id: d.exp, opt: 0, dia: 0, hora: null, pess: x0.pessIni || 2 }; return renderGuest(); }
    if (d.sug) { return say(C.unidade, 'g', C.chatSugestoes[+d.sug]); }
    if (d.resp) { return say(S.conv, 'eq', C.chatRespostas[+d.resp]); }
    if (d.staff) { S.staff = d.staff; return renderStaff(); }
    if (d.conv) { S.conv = d.conv; return renderStaff(); }
    if (d.send !== undefined) {
      keepNote();
      var lines = cartLines(), pagI = S.sheet.pag || 0, pix = C.pagar[pagI] === 'Pix agora', bySet = {};
      lines.forEach(function (l) { (bySet[l.setor] = bySet[l.setor] || []).push({ n: l.n, q: l.q }); });
      Object.keys(bySet).forEach(function (st) {
        var o = mk('pedido', C.unidade, st, bySet[st], S.sheet.nota || '', C.pagar[pagI], Date.now(), 0, true);
        o.pagOk = pix; addOrder(o);
      });
      lines.forEach(function (l) { S.acct.push({ n: l.n, q: l.q, p: l.p, pago: pix }); });
      S.cart = {}; S.sheet = null; S.tab = 'inicio';
      toast('Pedido enviado. A equipe já recebeu.');
      return render();
    }
    if (d.sendserv !== undefined) {
      keepNote();
      var sv = find(C.servicos, S.sheet.id);
      addOrder(mk('servico', C.unidade, sv.setor, [{ n: sv.nome, det: sv.opcoes ? sv.opcoes[S.sheet.opt || 0] : '' }], S.sheet.nota || '', '', Date.now(), 0, true));
      S.sheet = null; toast('Pedido enviado. A equipe já recebeu.');
      return render();
    }
    if (d.sendexp !== undefined) {
      var xx = find(C.exps, S.sheet.id), pess = (xx.porPessoa || xx.pessoas) ? (S.sheet.pess || xx.pessIni || 2) : 0;
      var det = xx.dias ? [xx.dias[S.sheet.dia || 0], xx.horas[S.sheet.hora]] : [xx.horarios[S.sheet.opt || 0]];
      var o2 = mk('exp', C.unidade, xx.setor, [{ n: xx.nome, det: det }], pess ? (pess === 1 ? '1 pessoa' : pess + ' pessoas') : '', xx.p[0] ? C.pagar[0] : '', Date.now(), 0, true);
      o2.preco = xx.porPessoa ? [xx.p[0] * pess, xx.p[1] * pess] : xx.p;
      addOrder(o2); S.sheet = null; toast('Pedido de reserva enviado.');
      return render();
    }
    if (d.pixall !== undefined) {
      S.sheet = { k: 'pix' }; renderGuest();
      setTimeout(function () {
        if (!S.sheet || S.sheet.k !== 'pix') return;
        S.acct.forEach(function (a) { a.pago = true; }); S.sheet.ok = true; renderGuest();
        setTimeout(function () { S.sheet = null; renderGuest(); toast('Pagamento confirmado'); }, 1400);
      }, 2200);
      return;
    }
    if (d.adv) return advance(+d.adv);
    if (d.f) { S.filter = d.f; return renderStaff(); }
    if (d.sim !== undefined) {
      var r = C.simulados[Math.floor(Math.random() * C.simulados.length)];
      addOrder(mk(r.tipo, r.unidade, r.setor, r.itens, r.nota || '', r.pag || '', Date.now(), 0, false));
      return renderStaff();
    }
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'nota' && S.sheet) S.sheet.nota = e.target.value; });
  function keepNote() { var n = $('#nota'); if (n && S.sheet) S.sheet.nota = n.value; }

  /* abas Hóspede / Equipe na tela estreita */
  function setView(v, scroll) {
    S.view = v;
    $('#col-g').classList.toggle('on', v === 'hospede'); $('#col-k').classList.toggle('on', v === 'equipe');
    $('#mt-g').setAttribute('aria-pressed', v === 'hospede'); $('#mt-k').setAttribute('aria-pressed', v === 'equipe');
    if (v === 'hospede' && S.tab === 'chat') S.unreadG = 0;
    render();
    if (scroll && window.innerWidth <= 1100) $(v === 'hospede' ? '#col-g' : '#col-k').scrollIntoView({ block: 'start' });
  }
  $('#mt-g').addEventListener('click', function () { setView('hospede', true); });
  $('#mt-k').addEventListener('click', function () { setView('equipe', true); });

  function clock() {
    var d = new Date(), s = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    Array.prototype.forEach.call(document.querySelectorAll('.clk'), function (e) { e.textContent = s; });
  }

  /* WhatsApp do Lucas com mensagem no idioma da página */
  function wa() {
    var a = $('#wa');
    if (a) { a.href = 'https://wa.me/5511989304239?text=' + encodeURIComponent(T(C.waMsg) + (nomeLink ? ' (' + nomeLink + ')' : '')); a.target = '_blank'; a.rel = 'noopener'; }
  }

  if (window.LH) {
    LH.switcher($('#langsw'));
    LH.meta({ title: C.titulo });
    LH.on(function () { render(); wa(); });
    LH.observe(document.body);
  }
  setView('hospede'); clock(); wa();
  setInterval(function () { clock(); if (!(S.staff === 'conversas' && document.activeElement && document.activeElement.id === 'k-in')) renderStaff(); }, 30000);
  if (window.LH) LH.start();
})();
