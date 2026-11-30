/* Motor das demos de hospedagem (hotel e barco).
   A página define window.HOSP (nome, unidade, cardápio, serviços, passeios, setores...) e carrega este arquivo.
   Tudo roda no navegador: o celular do hóspede e o painel da equipe compartilham o mesmo estado.
   Os textos são escritos em português; i18n-hospeda.js traduz para EN/ES pelo LH (i18n-pages.js). */
(function () {
  'use strict';
  var C = window.HOSP;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var T = function (s) { return window.LH ? LH.t(s) : s; };

  /* ---------- preço: R$ em português, US$ em inglês e espanhol ---------- */
  function money(p) {
    var l = window.LH ? LH.lang : 'pt';
    if (l === 'pt') return 'R$ ' + p[0].toFixed(2).replace('.', ',');
    var v = p[1];
    return 'US$ ' + (v % 1 ? v.toFixed(2) : String(v));
  }
  function sum(lines) { return lines.reduce(function (a, x) { return [a[0] + x.p[0] * x.q, a[1] + x.p[1] * x.q]; }, [0, 0]); }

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
  var S = { tab: 'pedir', cat: C.cats[0].id, cart: {}, orders: [], acct: [], paidAll: false, filter: 'todos', seq: 40, sheet: null, view: 'hospede' };
  var now = Date.now();
  C.seed.forEach(function (o) { S.orders.push(mk(o.tipo, o.unidade, o.setor, o.itens, o.nota || '', o.pag || '', now - o.min * 60000, o.status, false)); });

  function mk(tipo, unidade, setor, itens, nota, pag, t0, status, mine) {
    return { id: ++S.seq, tipo: tipo, unidade: unidade, setor: setor, itens: itens, nota: nota, pag: pag, t0: t0, status: status, mine: mine, fresh: !mine && status === 0 };
  }
  function colOf(o) { return o.tipo === 'exp' ? (o.status ? 3 : 0) : o.status; }
  function stLabel(o) { return FLOW[o.tipo].st[o.status]; }
  function done(o) { return o.status === FLOW[o.tipo].st.length - 1; }

  /* ---------- celular do hóspede ---------- */
  var TABS = [
    { id: 'pedir', e: C.tabIco[0], t: C.tabNome[0] }, { id: 'servicos', e: C.tabIco[1], t: C.tabNome[1] },
    { id: 'exp', e: C.tabIco[2], t: C.tabNome[2] }, { id: 'conta', e: C.tabIco[3], t: C.tabNome[3] }
  ];
  function cover() {
    var h = '<div class="cover"><div class="who">' + esc('Olá, ' + C.hospede) + '</div><h2>' + esc(C.nome) + '</h2><div class="sub">' + esc(C.sub) + '</div>';
    if (C.rota) {
      h += '<div class="route" aria-label="' + esc(T('Roteiro do passeio')) + '">' + C.rota.map(function (r, i) {
        var cl = i < C.rotaAgora ? 'done' : i === C.rotaAgora ? 'now' : '';
        return '<div class="' + cl + '"><small>' + esc(i === C.rotaAgora ? 'Agora' : r.h) + '</small><span>' + esc(r.n) + '</span></div>';
      }).join('') + '</div>';
    }
    h += '<div class="fob"><i aria-hidden="true">' + C.fobIco + '</i><span><b>' + esc(C.unidade) + '</b></span></div></div>';
    return h;
  }
  function myOrders() { return S.orders.filter(function (o) { return o.mine; }); }
  function tracks(onlyOpen) {
    var list = myOrders().filter(function (o) { return !onlyOpen || !done(o); }).slice().reverse();
    return list.map(function (o) {
      var n = FLOW[o.tipo].st.length, steps = '';
      for (var i = 0; i < n; i++) steps += '<span class="' + (i <= o.status ? 'on' : '') + '"></span>';
      var name = o.itens.map(function (x) { return x.n; }).slice(0, 2);
      return '<div class="track"><div class="hd"><b>' + name.map(function (n) { return '<span>' + esc(n) + '</span>'; }).join(', ') +
        (o.itens.length > 2 ? ' …' : '') + '</b><span class="st' + (done(o) ? ' ok' : '') + '">' + esc(stLabel(o)) + '</span></div>' +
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

  function guest() {
    var h = '';
    if (S.tab === 'pedir') {
      h += cover() + tracks(true);
      h += '<div class="chips" role="group">' + C.cats.map(function (c) {
        return '<button class="chip" data-cat="' + c.id + '" aria-pressed="' + (S.cat === c.id) + '">' + esc(c.nome) + '</button>';
      }).join('') + '</div>';
      var cat = C.cats.filter(function (c) { return c.id === S.cat; })[0];
      h += '<div class="items">' + cat.itens.map(function (it) {
        var q = S.cart[it.id] || 0;
        return '<div class="it"><div class="art" aria-hidden="true">' + it.e + '</div><div><b>' + esc(it.nome) + '</b>' +
          (it.desc ? '<div class="d">' + esc(it.desc) + '</div>' : '') + '<div class="p">' + money(it.p) + '</div></div>' +
          '<button class="add" data-add="' + it.id + '" aria-label="' + esc(T('Adicionar')) + '">+' + (q ? '<span class="q">' + q + '</span>' : '') + '</button></div>';
      }).join('') + '</div>';
    } else if (S.tab === 'servicos') {
      h += '<div class="h3">' + esc(C.tabNome[1]) + '</div><div class="pad muted" style="padding-top:0">' + esc(C.servIntro) + '</div>';
      h += tracks(true);
      h += '<div class="grid2">' + C.servicos.map(function (s) {
        return '<button class="tile" data-serv="' + s.id + '"><span class="e" aria-hidden="true">' + s.e + '</span><b>' + esc(s.nome) + '</b>' +
          (s.desc ? '<small>' + esc(s.desc) + '</small>' : '') + '</button>';
      }).join('') + '</div>';
    } else if (S.tab === 'exp') {
      h += '<div class="h3">' + esc(C.tabNome[2]) + '</div><div class="pad muted" style="padding-top:0">' + esc(C.expIntro) + '</div>';
      h += C.exps.map(function (x) {
        return '<div class="exp"><div class="top"><div class="art" aria-hidden="true">' + x.e + '</div><div><b>' + esc(x.nome) + '</b><div class="d">' + esc(x.desc) + '</div>' +
          '<div class="p">' + money(x.p) + (x.porPessoa ? ' <span class="muted">' + esc(T('por pessoa')) + '</span>' : '') + '</div></div></div>' +
          '<div class="bt"><span class="muted" style="font-size:12.5px">' + esc(x.quando) + '</span><button data-exp="' + x.id + '">' + esc(T('Reservar')) + '</button></div></div>';
      }).join('');
      h += '<div style="height:20px"></div>';
    } else {
      h += '<div class="h3">' + esc(C.tabNome[3]) + '</div>';
      h += '<div class="info">' + C.info.map(function (i) { return '<div><small>' + esc(i.t) + '</small><b>' + esc(i.v) + '</b></div>'; }).join('') + '</div>';
      h += '<div class="h3" style="font-size:16px">' + esc(C.contaTitulo) + '</div><div class="acct">';
      if (!S.acct.length) h += '<div class="empty">' + esc('Nada por aqui ainda. O que você pedir aparece nesta lista.') + '</div>';
      S.acct.forEach(function (a) {
        h += '<div class="line"><span><b>' + a.q + '×</b> <span>' + esc(a.n) + '</span>' + (a.pago ? ' <span class="paid">' + esc('Pago') + '</span>' : '') + '</span><span>' + money([a.p[0] * a.q, a.p[1] * a.q]) + '</span></div>';
      });
      var open = S.acct.filter(function (a) { return !a.pago; });
      if (S.acct.length) h += '<div class="tot"><span>' + esc('Em aberto') + '</span><span>' + money(sum(open)) + '</span></div>';
      h += '</div>';
      if (C.pagarAgora && open.length) h += '<div class="pad"><button class="go" data-pixall><span>' + esc('Pagar agora com Pix') + '</span><span>' + money(sum(open)) + '</span></button></div>';
      h += '<div class="note">' + esc(C.contaNota) + '</div>';
      h += tracks(false);
      h += '<div style="height:24px"></div>';
    }
    return h;
  }

  function sheetHtml() {
    var s = S.sheet;
    if (!s) return '';
    var h = '<div class="sheet" data-close><div class="box" role="dialog" aria-modal="true"><div class="grab"></div><button class="x" data-x aria-label="' + esc(T('Fechar')) + '">✕</button>';
    if (s.k === 'cart') {
      var lines = cartLines();
      h += '<h4>' + esc('Seu pedido') + '</h4><div class="muted" style="font-size:13px">' + esc('Entregamos em') + ' <b>' + esc(C.unidade) + '</b></div><div style="margin-top:10px">';
      lines.forEach(function (l) {
        h += '<div class="line"><span>' + esc(l.n) + '<br><small class="muted">' + money(l.p) + '</small></span><span class="qt"><button data-dec="' + l.id + '" aria-label="' + esc(T('Diminuir')) + '">−</button><b>' + l.q + '</b><button data-inc="' + l.id + '" aria-label="' + esc(T('Aumentar')) + '">+</button></span></div>';
      });
      h += '</div><label class="lab" for="nota">' + esc('Observação') + '</label><input id="nota" class="in" placeholder="' + esc(C.notaPh) + '" value="' + esc(s.nota || '') + '">';
      h += '<span class="lab">' + esc('Como pagar') + '</span><div class="opts">' + C.pagar.map(function (p, i) {
        return '<button data-pag="' + i + '" aria-pressed="' + ((s.pag || 0) === i) + '">' + esc(p) + '</button>';
      }).join('') + '</div>';
      h += '<button class="go" data-send><span>' + esc('Enviar pedido') + '</span><span>' + money(sum(lines)) + '</span></button>';
    } else if (s.k === 'serv') {
      var sv = C.servicos.filter(function (x) { return x.id === s.id; })[0];
      h += '<h4>' + esc(sv.nome) + '</h4><div class="muted" style="font-size:13px">' + esc(sv.desc || '') + '</div>';
      if (sv.opcoes) {
        h += '<span class="lab">' + esc('Quando') + '</span><div class="opts">' + sv.opcoes.map(function (o, i) {
          return '<button data-opt="' + i + '" aria-pressed="' + ((s.opt || 0) === i) + '">' + esc(o) + '</button>';
        }).join('') + '</div>';
      }
      h += '<label class="lab" for="nota">' + esc('Observação') + '</label><input id="nota" class="in" placeholder="' + esc('Opcional') + '" value="' + esc(s.nota || '') + '">';
      h += '<button class="go" data-sendserv><span>' + esc('Pedir') + '</span><span>' + esc(sv.preco || 'Sem custo') + '</span></button>';
    } else if (s.k === 'exp') {
      var x = C.exps.filter(function (e) { return e.id === s.id; })[0];
      var pess = s.pess || 2, tot = x.porPessoa ? [x.p[0] * pess, x.p[1] * pess] : x.p;
      h += '<h4>' + esc(x.nome) + '</h4><div class="muted" style="font-size:13px">' + esc(x.desc) + '</div>';
      h += '<span class="lab">' + esc(x.rotuloHorario || 'Horário') + '</span><div class="opts">' + x.horarios.map(function (o, i) {
        return '<button data-opt="' + i + '" aria-pressed="' + ((s.opt || 0) === i) + '">' + esc(o) + '</button>';
      }).join('') + '</div>';
      if (x.porPessoa) h += '<span class="lab">' + esc('Pessoas') + '</span><span class="qt"><button data-pm="-1" aria-label="' + esc(T('Diminuir')) + '">−</button><b>' + pess + '</b><button data-pm="1" aria-label="' + esc(T('Aumentar')) + '">+</button></span>';
      h += '<div class="tot"><span>' + esc('Total') + '</span><span>' + money(tot) + '</span></div>';
      h += '<div class="muted" style="font-size:12.5px;margin-top:4px">' + esc(C.expNota) + '</div>';
      h += '<button class="go" data-sendexp><span>' + esc('Pedir reserva') + '</span><span>' + money(tot) + '</span></button>';
    } else if (s.k === 'pix') {
      h += '<h4>' + esc('Pagar com Pix') + '</h4><div class="pix"><div class="qr" role="img" aria-label="' + esc(T('QR Code de exemplo')) + '"></div>' +
        (s.ok ? '<b style="color:#1aa86a">' + esc('Pagamento confirmado') + '</b>' : '<div class="muted"><span class="spin"></span><span>' + esc('Aguardando pagamento') + '</span></div>') +
        '<div class="muted" style="font-size:12.5px">' + esc('Demonstração: nada é cobrado.') + '</div></div>';
    }
    return h + '</div></div>';
  }

  function renderGuest() {
    var sc = $('#g-sc'), top = sc.scrollTop, keepTab = sc.getAttribute('data-tab') === S.tab;
    sc.innerHTML = guest();
    sc.setAttribute('data-tab', S.tab);
    if (keepTab) sc.scrollTop = top; else sc.scrollTop = 0;
    var n = cartCount(), bar = $('#g-cbar');
    if (S.tab === 'pedir' && n) {
      bar.hidden = false;
      bar.innerHTML = '<span><span>' + esc('Ver pedido') + '</span> · <span class="cn">' + esc(n === 1 ? '1 item' : n + ' itens') + '</span></span><span>' + money(sum(cartLines())) + '</span>';
    } else bar.hidden = true;
    $('#g-tabs').innerHTML = TABS.map(function (t) {
      var badge = t.id === 'conta' ? S.acct.filter(function (a) { return !a.pago; }).length : 0;
      return '<button role="tab" data-tab="' + t.id + '" aria-selected="' + (S.tab === t.id) + '"><span class="e" aria-hidden="true">' + t.e + '</span><span>' + esc(t.t) + '</span>' + (badge ? '<span class="n">' + badge + '</span>' : '') + '</button>';
    }).join('');
    $('#g-sheet').innerHTML = sheetHtml();
  }

  /* ---------- painel da equipe ---------- */
  function ago(t) { var m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'agora' : 'há ' + m + ' min'; }
  function renderStaff() {
    var list = S.orders.filter(function (o) { return S.filter === 'todos' || o.setor === S.filter; });
    var cnt = [0, 0, 0, 0];
    S.orders.forEach(function (o) { cnt[colOf(o)]++; });
    $('#k-cnt').innerHTML = '<span><b>' + cnt[0] + '</b><span>' + esc('novos') + '</span></span><span><b>' + (cnt[1] + cnt[2]) + '</b><span>' + esc('em andamento') + '</span></span>';
    $('#k-f').innerHTML = [['todos', 'Todos']].concat(C.setores).map(function (s) {
      return '<button class="chip" data-f="' + s[0] + '" aria-pressed="' + (S.filter === s[0]) + '">' + esc(s[1]) + '</button>';
    }).join('') + '<button class="sim" data-sim>' + esc(C.simular) + '</button>';
    $('#k-b').innerHTML = COLS.map(function (c) {
      var os = list.filter(function (o) { return colOf(o) === c.k; }).sort(function (a, b) { return c.k === 3 ? b.t0 - a.t0 : (b.mine - a.mine) || (a.t0 - b.t0); });
      if (c.k === 3) os = os.slice(0, 5);
      return '<div class="kcol" style="--col:' + c.c + '"><h5><span>' + esc(c.t) + '</span><em>' + os.length + '</em></h5>' +
        (os.length ? os.map(card).join('') : '<div class="kempty">' + esc('Nada aqui') + '</div>') + '</div>';
    }).join('');
    var badge = S.orders.filter(function (o) { return o.status === 0 && o.mine; }).length;
    var d = $('#mt-k .dot'); if (d) { d.textContent = badge; d.className = 'dot' + (badge && S.view !== 'equipe' ? ' on' : ''); }
    S.orders.forEach(function (o) { o.fresh = false; });
  }
  function card(o) {
    var f = FLOW[o.tipo], bt = !done(o) ? f.bt[o.status] : null;
    var setor = (C.setores.filter(function (s) { return s[0] === o.setor; })[0] || ['', ''])[1];
    return '<div class="ko' + (o.fresh ? ' new' : '') + (o.mine && !done(o) ? ' me' : '') + '" style="--col:' + COLS[colOf(o)].c + '">' +
      '<div class="u"><b>' + esc(o.unidade) + '</b><span>' + esc(ago(o.t0)) + '</span></div>' +
      '<div class="sx"><span>' + esc(setor) + '</span>' + (o.mine && !done(o) ? '<span class="meb">' + esc('Você') + '</span>' : '') + '</div><ul>' + o.itens.map(function (x) { return '<li>' + (x.q ? '<b>' + x.q + '×</b> ' : '') + '<span>' + esc(x.n) + '</span>' + (x.det ? ' · <span>' + esc(x.det) + '</span>' : '') + '</li>'; }).join('') + '</ul>' +
      (o.nota ? '<div class="nt">' + esc(o.nota) + '</div>' : '') + (o.pag ? '<span class="pg' + (o.pagOk ? ' ok' : '') + '">' + esc(o.pag) + '</span>' : '') +
      (bt ? '<button class="ac" data-adv="' + o.id + '">' + esc(bt) + '</button>' : '') + '</div>';
  }

  /* ---------- ações ---------- */
  var toastT;
  function toast(msg) {
    var el = $('#g-toast');
    el.innerHTML = '<div class="toast" role="status"><span aria-hidden="true">🔔</span><span>' + esc(msg) + '</span></div>';
    clearTimeout(toastT); toastT = setTimeout(function () { el.innerHTML = ''; }, 3200);
  }
  function render() { renderGuest(); renderStaff(); }
  function advance(id) {
    var o = S.orders.filter(function (x) { return x.id === id; })[0];
    if (!o || done(o)) return;
    o.status++;
    if (o.tipo === 'exp' && o.mine && done(o)) {
      o.itens.forEach(function (x) { S.acct.push({ n: x.n, q: 1, p: o.preco, pago: false }); });
    }
    if (o.mine) toast(C.avisos[o.tipo][o.status - 1]);
    render();
  }
  function addOrder(o) { o.fresh = true; S.orders.push(o); }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button, [data-close]');
    if (!b) return;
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
    if (d.pm) { var x = C.exps.filter(function (e2) { return e2.id === S.sheet.id; })[0]; S.sheet.pess = Math.max(1, Math.min(x.max || 12, (S.sheet.pess || 2) + +d.pm)); return renderGuest(); }
    if (d.serv) { S.sheet = { k: 'serv', id: d.serv, opt: 0 }; return renderGuest(); }
    if (d.exp) { S.sheet = { k: 'exp', id: d.exp, opt: 0, pess: 2 }; return renderGuest(); }
    if (d.send !== undefined) {
      keepNote();
      var lines = cartLines(), pagI = S.sheet.pag || 0, pix = C.pagar[pagI] === 'Pix agora';
      var bySet = {};
      lines.forEach(function (l) { (bySet[l.setor] = bySet[l.setor] || []).push({ n: l.n, q: l.q }); });
      Object.keys(bySet).forEach(function (st) {
        var o = mk('pedido', C.unidade, st, bySet[st], S.sheet.nota || '', C.pagar[pagI], Date.now(), 0, true);
        o.pagOk = pix; addOrder(o);
      });
      lines.forEach(function (l) { S.acct.push({ n: l.n, q: l.q, p: l.p, pago: pix }); });
      S.cart = {}; S.sheet = null;
      toast('Pedido enviado. A equipe já recebeu.');
      return render();
    }
    if (d.sendserv !== undefined) {
      keepNote();
      var sv = C.servicos.filter(function (x2) { return x2.id === S.sheet.id; })[0];
      var det = sv.opcoes ? sv.opcoes[S.sheet.opt || 0] : '';
      addOrder(mk('servico', C.unidade, sv.setor, [{ n: sv.nome, det: det }], S.sheet.nota || '', '', Date.now(), 0, true));
      S.sheet = null; toast('Pedido enviado. A equipe já recebeu.');
      return render();
    }
    if (d.sendexp !== undefined) {
      var xx = C.exps.filter(function (e3) { return e3.id === S.sheet.id; })[0], pess = xx.porPessoa ? (S.sheet.pess || 2) : 0;
      var o2 = mk('exp', C.unidade, xx.setor, [{ n: xx.nome, det: xx.horarios[S.sheet.opt || 0] }], pess ? (pess === 1 ? '1 pessoa' : pess + ' pessoas') : '', C.pagar[0], Date.now(), 0, true);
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
      S.orders[S.orders.length - 1].fresh = true;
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
    renderStaff();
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
    if (a) { a.href = 'https://wa.me/5511989304239?text=' + encodeURIComponent(T(C.waMsg)); a.target = '_blank'; a.rel = 'noopener'; }
  }

  if (window.LH) {
    LH.switcher($('#langsw'));
    LH.meta({ title: C.titulo });
    LH.on(function () { render(); wa(); });
    LH.observe(document.body);
  }
  setView('hospede'); render(); clock(); wa();
  setInterval(function () { clock(); renderStaff(); }, 30000);
  if (window.LH) LH.start();
})();
