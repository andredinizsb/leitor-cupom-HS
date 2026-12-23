// HS Gestão · Documentos da equipe: painel por cliente, quadro colaborador × documento, ficha e cadastros. Dados: /api/gestao/equipe (lib/docs-equipe.js).
// A leitura de planilha/foto pela IA fica em importar.js. Vale sempre a data do cliente: a tela nunca iguala datas entre clientes, só avisa.
(function () {
  "use strict";
  var H = HSF, esc = H.esc, URLA = "/api/gestao/equipe", AVISO = 30, app = document.getElementById("app");
  var EQ = window.EQ = { D: null }, D, X, F = { c: 0, v: "agora", q: "", sit: "", tipo: "", emp: "", mes: "" };
  var CORES = ["blue", "teal", "indigo", "amber", "slate", "red"], NCOR = { blue: "Azul", teal: "Verde", indigo: "Roxo", amber: "Laranja", slate: "Cinza", red: "Vermelho" };
  // erro de preenchimento aparece dentro da janela (o dialogo comum só trata promessa recusada)
  function dialogo(o) { var s = o.salvar; if (s) o.salvar = function (f, x) { return new Promise(function (ok) { ok(s(f, x)); }); }; return H.dialogo(o); } EQ.dialogo = dialogo;
  function el(i) { return document.getElementById(i); }
  function norm(s) { return H.norm(s).replace(/[^a-z0-9]+/g, " ").trim(); } EQ.norm = norm;
  function br(i) { return i ? i.split("-").reverse().join("/") : ""; }
  function difd(d) { return Math.round((Date.parse(d + "T12:00:00Z") - Date.parse(D.hoje + "T12:00:00Z")) / 864e5); }
  function sit(x) { return !x ? "sem" : x.na ? "na" : !x.vencimento ? "sem" : x.vencimento < D.hoje ? "vencido" : difd(x.vencimento) <= AVISO ? "vencendo" : "ok"; }
  // integração: a lista do cliente traz o dia em que foi feita; vale 1 ano (o servidor faz a mesma conta)
  function ehInt(d) { return norm(d.nome) === "integracao"; }
  function umAno(i) { var v = +i.slice(0, 4) + 1 + i.slice(4), d = new Date(v + "T12:00:00Z"); return d.toISOString().slice(0, 10) === v ? v : v.slice(0, 4) + "-02-28"; }
  EQ.umAno = umAno;
  function prazo(n) { return n < 0 ? "vencido há " + -n + (n === -1 ? " dia" : " dias") : n === 0 ? "vence hoje" : n === 1 ? "vence amanhã" : n < 60 ? "em " + n + " dias" : "em " + Math.round(n / 30.4) + " meses"; }
  function ini(n) { var p = String(n).split(/\s+/); return ((p[0] || "")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase(); }
  function av(p, g) { return '<span class="eq-av g-' + CORES[p.id % 5] + (g ? " g" : "") + '" aria-hidden="true">' + esc(ini(p.nome)) + "</span>"; }
  function tag(c) { return '<span class="eq-tag g-' + (c.cor || "blue") + '"><i></i>' + esc(c.nome) + "</span>"; }
  function pl(n, um, v) { return n + " " + (n === 1 ? um : v); }

  // índices para as telas
  function indexar() {
    X = { c: {}, d: {}, p: {}, dc: {}, v: {}, x: {}, pc: {} };
    D.clientes.forEach(function (c) { X.c[c.id] = c; X.dc[c.id] = []; X.v[c.id] = {}; });
    D.docs.forEach(function (d) { X.d[d.id] = d; X.dc[d.cliente_id].push(d); });
    D.pessoas.forEach(function (p) { X.p[p.id] = p; X.pc[p.id] = []; });
    D.vinculos.forEach(function (v) { X.v[v.cliente_id][v.pessoa_id] = v; X.pc[v.pessoa_id].push(v.cliente_id); });
    D.datas.forEach(function (x) { X.x[x.pessoa_id + "|" + x.doc_id] = x; });
    X.it = D.datas.filter(function (x) { return x.vencimento && !x.na; }).map(function (x) {
      var d = X.d[x.doc_id]; return { x: x, d: d, p: X.p[x.pessoa_id], c: X.c[d.cliente_id], n: difd(x.vencimento), s: sit(x) };
    }).sort(function (a, b) { return a.n - b.n || a.p.nome.localeCompare(b.p.nome); });
  }
  function dado(p, d) { return X.x[p + "|" + d]; }
  // mesmo documento com data mais nova em outro cliente
  function outra(p, d, venc) {
    var t = norm(d.tipo), m = null; if (!t) return null;
    X.pc[p].forEach(function (c) { if (c === d.cliente_id) return; X.dc[c].forEach(function (o) { var y = norm(o.tipo) === t && dado(p, o.id); if (y && y.vencimento && y.vencimento >= D.hoje && y.vencimento > (venc || "") && (!m || y.vencimento > m.v)) m = { c: X.c[c], v: y.vencimento }; }); });
    return m;
  }
  function pessoaOk(p, c) {
    var q = norm(F.q); if (F.emp && p.empresa !== F.emp) return false;
    return !q || norm([p.nome, p.funcao, p.apelidos.join(" "), X.pc[p.id].map(function (i) { var v = X.v[i][p.id]; return (v.funcao || "") + " " + (v.situacao || ""); }).join(" ")].join(" ")).indexOf(q) >= 0;
  }
  function tipoOk(d) { return !F.tipo || norm(d.tipo || d.nome) === F.tipo; }
  function base() { return X.it.filter(function (i) { return (!F.c || i.c.id === F.c) && pessoaOk(i.p) && tipoOk(i.d); }); }
  function conta(L) { var o = { vencido: 0, vencendo: 0, ok: 0 }; L.forEach(function (i) { o[i.s]++; }); return o; }
  function semDado(c) {   // documentos que o cliente pede e que estão sem data e sem "não se aplica"
    var n = 0; D.clientes.forEach(function (k) { if (c && k.id !== c) return; Object.keys(X.v[k.id]).forEach(function (p) { if (!pessoaOk(X.p[p])) return; X.dc[k.id].forEach(function (d) { if (tipoOk(d) && sit(dado(p, d.id)) === "sem") n++; }); }); }); return n;
  }

  function anel(o) {
    var t = o.vencido + o.vencendo + o.ok, r = 25, C = 2 * Math.PI * r, a = 0, pct = t ? Math.floor((o.ok + o.vencendo) / t * 100) : 0;
    var arco = function (n, cor) { if (!n) return ""; var l = n / t * C, s = '<circle cx="32" cy="32" r="' + r + '" fill="none" stroke="var(--' + cor + ')" stroke-width="7" stroke-dasharray="' + l + " " + (C - l) + '" stroke-dashoffset="' + -a + '"/>'; a += l; return s; };
    return '<span class="eq-anel" title="' + pct + '% dentro da validade"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="' + r + '" fill="none" stroke="var(--border)" stroke-width="7"/>' + (t ? arco(o.ok, "success") + arco(o.vencendo, "warning") + arco(o.vencido, "danger") : "") + "</svg><span>" + (t ? pct + "%" : "—") + "</span></span>";
  }
  function cartoes() {
    var c = function (id, nome, sub, L, extra) {
      var o = conta(L); return '<button type="button" class="eq-c' + (F.c === id ? " on" : "") + '" data-c="' + id + '" aria-pressed="' + (F.c === id) + '">' + anel(o) + '<span class="tx"><b>' + esc(nome) + "</b><small>" + esc(sub) + '</small><span class="nn">' +
        (o.vencido ? '<span class="t-d">' + pl(o.vencido, "vencido", "vencidos") + "</span>" : "") + (o.vencendo ? '<span class="t-w">' + o.vencendo + " a vencer</span>" : "") + (!o.vencido && !o.vencendo ? '<span class="t-ok">' + (L.length ? "tudo em dia" : "sem datas") + "</span>" : "") + "</span>" + (extra || "") + "</span></button>";
    };
    return '<div class="eq-cli">' + c(0, "Todos", pl(D.pessoas.length, "colaborador", "colaboradores"), X.it) + D.clientes.map(function (k) {
      return c(k.id, k.nome, [k.obra, pl(Object.keys(X.v[k.id]).length, "colaborador", "colaboradores")].filter(Boolean).join(" · "), X.it.filter(function (i) { return i.c.id === k.id; }));
    }).join("") + '<button type="button" class="eq-c novo" data-novo data-perfil>' + H.I("plus") + "Novo cliente</button></div>";
  }
  function kpis() {
    var L = base(), o = conta(L), p60 = L.filter(function (i) { return i.n > AVISO && i.n <= 90; }).length, k = function (s, t, n, sub, cls) { return '<button type="button" class="fr-kpi ' + cls + (F.sit === s ? " on" : "") + '" data-s="' + s + '" aria-pressed="' + (F.sit === s) + '"><span class="t">' + t + "</span><b>" + n + "</b><small>" + sub + "</small></button>"; };
    return '<div class="fr-kpis">' + k("vencido", "Vencidos", o.vencido, "renovar agora", "k-danger") + k("vencendo", "Vencem em 30 dias", o.vencendo, "programar já", "k-warn") + k("90", "De 31 a 90 dias", p60, "ficar de olho", "k-info") + k("ok", "Em dia", o.ok, "mais de 30 dias", "k-ok") + k("sem", "Não informado", semDado(F.c), "sem data na lista", "k-neutral") + "</div>";
  }
  var VIS = [["agora", "Prioridades", "alert"], ["quadro", "Quadro", "grid"], ["pessoas", "Colaboradores", "list"], ["meses", "Por mês", "cal"]];
  function barra() {
    var t = {}; D.docs.forEach(function (d) { if (!F.c || d.cliente_id === F.c) t[norm(d.tipo || d.nome)] = d.tipo || d.nome; });
    if (F.tipo && !t[F.tipo]) F.tipo = "";
    return '<div class="eq-bar"><div class="fr-seg" role="group" aria-label="Modo de ver">' + VIS.map(function (v) { return '<button type="button" data-v="' + v[0] + '" class="' + (F.v === v[0] ? "on" : "") + '" aria-pressed="' + (F.v === v[0]) + '">' + H.I(v[2]) + v[1] + "</button>"; }).join("") + '</div><label class="fr-busca">' + H.I("search") + '<input id="q" type="search" placeholder="Buscar colaborador ou função" aria-label="Buscar" value="' + esc(F.q) + '"></label>' +
      '<select id="fT" aria-label="Documento"><option value="">Todos os documentos</option>' + Object.keys(t).sort(function (a, b) { return t[a].localeCompare(t[b], "pt-BR", { numeric: true }); }).map(function (k) { return '<option value="' + esc(k) + '"' + (k === F.tipo ? " selected" : "") + ">" + esc(t[k]) + "</option>"; }).join("") + "</select>" +
      '<select id="fE" aria-label="Empresa"><option value="">HS e MC</option><option' + (F.emp === "HS" ? " selected" : "") + ' value="HS">Só HS</option><option value="MC"' + (F.emp === "MC" ? " selected" : "") + ">Só MC</option></select>" +
      (F.c ? '<button class="btn ghost" type="button" id="btCli">' + H.I("pen") + "Cliente e documentos</button>" : "") + "</div>";
  }
  function passaSit(i) { return !F.sit || (F.sit === "90" ? i.n > AVISO && i.n <= 90 : i.s === F.sit); }

  function linha(i) {
    var o = i.n <= AVISO ? outra(i.p.id, i.d, i.x.vencimento) : null;
    return '<div class="eq-li">' + av(i.p) + '<div style="min-width:0"><button type="button" class="n" data-p="' + i.p.id + '">' + esc(i.p.nome) + "</button><small>" + esc([X.v[i.c.id][i.p.id].funcao || i.p.funcao, i.p.empresa].filter(Boolean).join(" · ")) + '</small></div><div class="doc" style="min-width:0"><b>' + esc(i.d.nome) + "</b><small>" + tag(i.c) + "</small>" + (o ? '<span class="eq-dica">' + esc(o.c.nome) + " tem até " + br(o.v) + ". Talvez só falte enviar.</span>" : "") +
      '</div><div class="pz"><b class="' + (i.s === "vencido" ? "t-d" : i.s === "vencendo" ? "t-w" : "") + '">' + prazo(i.n) + "</b><small>" + br(i.x.vencimento) + '</small></div><div class="ac"><button type="button" class="btn ghost sm" data-perfil data-e="' + i.p.id + "|" + i.d.id + '">Renovar</button></div></div>';
  }
  function grupo(t, L, cls) { return L.length ? '<section class="eq-g"><h2 class="' + cls + '">' + t + ' <span class="q">' + L.length + '</span></h2><div class="fr-card">' + L.slice(0, 150).map(linha).join("") + "</div>" + (L.length > 150 ? '<p class="fr-muted">Mostrando 150. Use a busca ou os filtros.</p>' : "") + "</section>" : ""; }
  function vAgora() {
    var L = base(), g = function (a, b) { return L.filter(function (i) { return i.n >= a && i.n <= b; }); };
    if (F.sit === "sem") return semInfo();
    if (F.sit === "ok") return grupo("Em dia", L.filter(passaSit), "t-ok");
    var h = (!F.sit || F.sit === "vencido" ? grupo("Vencidos", g(-1e6, -1), "t-d") : "") + (!F.sit || F.sit === "vencendo" ? grupo("Vencem em até 30 dias", g(0, AVISO), "t-w") : "") + (F.sit === "90" || !F.sit ? grupo("De 31 a 90 dias", g(AVISO + 1, 90), "") : "");
    return h || '<div class="vazio"><b>Nada vencido nem vencendo.</b><br>Tudo em dia com esses filtros.</div>';
  }
  function semInfo() {
    var h = ""; D.clientes.forEach(function (k) {
      if (F.c && k.id !== F.c) return;
      var L = Object.keys(X.v[k.id]).map(function (p) { return X.p[p]; }).filter(pessoaOk).map(function (p) { return [p, X.dc[k.id].filter(function (d) { return tipoOk(d) && sit(dado(p.id, d.id)) === "sem"; })]; }).filter(function (x) { return x[1].length; });
      if (L.length) h += '<section class="eq-g"><h2>' + tag(k) + ' <span class="q">' + pl(L.length, "colaborador", "colaboradores") + '</span></h2><div class="fr-card">' + L.map(function (x) { return '<div class="eq-li" style="grid-template-columns:auto minmax(0,1fr)">' + av(x[0]) + '<div style="min-width:0"><button type="button" class="n" data-p="' + x[0].id + '">' + esc(x[0].nome) + '</button><div class="fr-tags" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">' + x[1].map(function (d) { return '<button type="button" class="fr-tag" style="cursor:pointer" data-e="' + x[0].id + "|" + d.id + '">' + esc(d.nome) + "</button>"; }).join("") + "</div></div></div>"; }).join("") + "</div></section>";
    });
    return '<p class="fr-muted" style="margin:0 0 12px">Documentos sem data na lista do cliente. Se o colaborador não precisa, toque e marque “não se aplica”.</p>' + (h || '<div class="vazio">Nada sem informação.</div>');
  }

  function cel(p, d) {
    var x = dado(p, d.id), s = sit(x), n = x && x.vencimento ? difd(x.vencimento) : 0, ok = !F.sit || (F.sit === "90" ? s === "ok" && n <= 90 : F.sit === s);
    var t = s === "na" ? "não se aplica" : s === "sem" ? "não informado" : br(x.vencimento) + ", " + prazo(n);
    return '<button type="button" class="eq-d ' + s + (ok ? "" : " fraco") + '" data-e="' + p + "|" + d.id + '" title="' + esc(d.nome + ": " + t + (x && x.obs ? " · " + x.obs : "")) + '" aria-label="' + esc(X.p[p].nome + ", " + d.nome + ": " + t) + '">' + (s === "na" ? "N/A" : s === "sem" ? "—" : br(x.vencimento) + "<small>" + prazo(n) + "</small>") + "</button>";
  }
  function pior(p, c) { var o = { vencido: 0, vencendo: 0, ok: 0, sem: 0, prox: null }; X.dc[c].forEach(function (d) { if (!tipoOk(d)) return; var x = dado(p, d.id), s = sit(x); if (s === "na") return; o[s]++; if (x && x.vencimento && (!o.prox || x.vencimento < o.prox)) o.prox = x.vencimento; }); return o; }
  function pessoasDe(c) { return D.pessoas.filter(function (p) { return (!c ? X.pc[p.id].length || !F.c : X.v[c][p.id]) && pessoaOk(p); }); }
  function filtraPes(L, c) {
    if (!F.sit) return L;
    return L.filter(function (p) { return X.pc[p.id].some(function (k) { return (!c || k === c) && X.dc[k].some(function (d) { if (!tipoOk(d)) return false; var x = dado(p.id, d.id), s = sit(x); return F.sit === "90" ? s === "ok" && difd(x.vencimento) <= 90 : s === F.sit; }); }); });
  }
  function vQuadro() {
    var L = filtraPes(pessoasDe(F.c), F.c), h;
    if (!L.length) return '<div class="vazio">Nenhum colaborador com esses filtros.</div>';
    if (F.c) {
      var ds = X.dc[F.c].filter(tipoOk); if (!ds.length) return '<div class="vazio">Este cliente ainda não tem documentos. <button type="button" class="link" id="btCli2">Cadastrar documentos</button></div>';
      h = '<div class="eq-q"><table><thead><tr><th class="p">Colaborador</th>' + ds.map(function (d) { return "<th" + (d.obs ? ' title="' + esc(d.obs) + '"' : "") + ">" + esc(d.nome) + "</th>"; }).join("") + "</tr></thead><tbody>" + L.map(function (p) {
        var v = X.v[F.c][p.id]; return '<tr><td class="p"><button type="button" data-p="' + p.id + '">' + esc(p.nome) + "</button><small>" + esc(v.funcao || p.funcao || "") + "</small></td>" + ds.map(function (d) { return "<td>" + cel(p.id, d) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
    } else h = '<div class="eq-q"><table><thead><tr><th class="p">Colaborador</th>' + D.clientes.map(function (c) { return "<th><button type=\"button\" data-c=\"" + c.id + "\">" + tag(c) + "</button></th>"; }).join("") + "</tr></thead><tbody>" + L.map(function (p) {
      return '<tr><td class="p"><button type="button" data-p="' + p.id + '">' + esc(p.nome) + "</button><small>" + esc([p.funcao, p.empresa].filter(Boolean).join(" · ")) + "</small></td>" + D.clientes.map(function (c) {
        if (!X.v[c.id][p.id]) return "<td></td>"; var o = pior(p.id, c.id), s = o.vencido ? "vencido" : o.vencendo ? "vencendo" : o.ok ? "ok" : "sem";
        return '<td><button type="button" class="eq-d ' + s + '" data-p="' + p.id + '">' + (o.vencido ? pl(o.vencido, "vencido", "vencidos") : o.vencendo ? o.vencendo + " a vencer" : o.ok ? "Em dia" : "Sem datas") + (o.prox ? "<small>" + (o.vencido ? "desde " : "próximo ") + br(o.prox) + "</small>" : "") + "</button></td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
    return h + '<div class="eq-leg"><span><i class="f-vencido"></i>Vencido</span><span><i class="f-vencendo"></i>Vence em até 30 dias</span><span><i class="f-ok"></i>Em dia</span><span><i style="border-style:dashed"></i>— não informado</span><span>N/A não se aplica</span>' + (F.c ? "<span>Toque numa data para mudar</span>" : "<span>Escolha um cliente em cima para ver documento por documento</span>") + "</div>";
  }
  function vPessoas() {
    var L = filtraPes(pessoasDe(F.c), F.c); if (!L.length) return '<div class="vazio">Nenhum colaborador com esses filtros.</div>';
    return '<div class="eq-ps">' + L.map(function (p) {
      return '<button type="button" class="eq-p" data-p="' + p.id + '"><span class="cab">' + av(p) + "<span><b>" + esc(p.nome) + "</b><small>" + esc([p.funcao, p.empresa].filter(Boolean).join(" · ")) + "</small></span></span>" + (X.pc[p.id].length ? "" : "<small>Ainda não está em nenhum cliente</small>") + D.clientes.filter(function (c) { return X.v[c.id][p.id]; }).map(function (c) {
        var o = pior(p.id, c.id), t = o.vencido + o.vencendo + o.ok + o.sem || 1;
        return '<span class="eq-lc">' + tag(c) + '<span class="eq-fx">' + ["vencido", "vencendo", "ok", "sem"].map(function (s) { return o[s] ? '<i class="f-' + s + '" style="width:' + o[s] / t * 100 + '%"></i>' : ""; }).join("") + '</span><span class="' + (o.vencido ? "t-d" : o.vencendo ? "t-w" : "t-ok") + '" style="font-weight:600">' + (o.vencido ? pl(o.vencido, "vencido", "vencidos") : o.vencendo ? o.vencendo + " a vencer" : o.ok ? "em dia" : '<span class="fr-muted">sem datas</span>') + "</span></span>"; }).join("") + "</button>"; }).join("") + "</div>";
  }
  function vMeses() {
    var L = base(), M = [], a = +D.hoje.slice(0, 4), m = +D.hoje.slice(5, 7); for (var i = 0; i < 12; i++) { M.push(a + "-" + ("0" + m).slice(-2)); if (++m > 12) { m = 1; a++; } }
    var q = {}, max = 1; L.forEach(function (i) { var k = i.x.vencimento.slice(0, 7); q[k] = (q[k] || 0) + 1; }); M.forEach(function (k) { max = Math.max(max, q[k] || 0); }); if (M.indexOf(F.mes) < 0) F.mes = M.filter(function (k) { return q[k]; })[0] || M[0];
    var NM = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"], S = L.filter(function (i) { return i.x.vencimento.slice(0, 7) === F.mes; });
    return '<div class="eq-ms">' + M.map(function (k) { return '<button type="button" class="eq-m' + (k === F.mes ? " on" : "") + '" data-m="' + k + '" aria-label="' + NM[+k.slice(5) - 1] + " de " + k.slice(0, 4) + ": " + (q[k] || 0) + ' vencimentos"><span class="col"><i style="height:' + (q[k] ? Math.max(5, q[k] / max * 100) : 0) + '%"></i></span><b>' + (q[k] || 0) + "</b><small>" + NM[+k.slice(5) - 1] + "/" + k.slice(2, 4) + "</small></button>"; }).join("") + "</div>" + (grupo("Vencem em " + NM[+F.mes.slice(5) - 1] + "/" + F.mes.slice(0, 4), S, "") || '<div class="vazio">Nada vence neste mês.</div>');
  }

  function desenhar() {
    if (F.c && !X.c[F.c]) F.c = 0;
    var k = X.c[F.c], av1 = k && k.contrato_fim && k.contrato_fim < D.hoje ? '<div class="fr-note w" style="margin-bottom:14px">' + H.I("alert") + "<div>O contrato deste cliente consta encerrado em <b>" + br(k.contrato_fim) + "</b>. Se foi renovado, corrija em “Cliente e documentos”.</div></div>" : "";
    app.innerHTML = cartoes() + av1 + kpis() + barra() + '<div id="vis">' + ({ quadro: vQuadro, pessoas: vPessoas, meses: vMeses }[F.v] || vAgora)() + "</div>";
    try { history.replaceState(null, "", "#v=" + F.v + (F.c ? "&c=" + F.c : "")); } catch (e) {}
    var sel = app.querySelector(".eq-c.on"), cx = sel && sel.parentNode; if (cx && cx.scrollWidth > cx.clientWidth) cx.scrollLeft = Math.max(0, sel.offsetLeft - 40);
  }
  function soVista() { el("vis").innerHTML = ({ quadro: vQuadro, pessoas: vPessoas, meses: vMeses }[F.v] || vAgora)(); var o = document.createElement("div"); o.innerHTML = kpis(); app.querySelector(".fr-kpis").innerHTML = o.firstChild.innerHTML; }
  app.addEventListener("input", function (e) { if (e.target.id === "q") { F.q = e.target.value; soVista(); } });
  app.addEventListener("change", function (e) { if (e.target.id === "fT") { F.tipo = e.target.value; desenhar(); } else if (e.target.id === "fE") { F.emp = e.target.value; desenhar(); } });
  function clique(e) {
    var b = e.target.closest("button"); if (!b) return; var a = function (n) { return b.getAttribute(n); };
    if (b.hasAttribute("data-e")) { var q = a("data-e").split("|"); editar(+q[0], +q[1]); }
    else if (b.hasAttribute("data-p")) ficha(+a("data-p"));
    else if (b.hasAttribute("data-c")) { F.c = +a("data-c"); if (F.c && F.v === "agora" && !F.sit) F.v = "quadro"; desenhar(); }
    else if (b.hasAttribute("data-s")) { F.sit = F.sit === a("data-s") ? "" : a("data-s"); desenhar(); }
    else if (b.hasAttribute("data-v")) { F.v = a("data-v"); desenhar(); }
    else if (b.hasAttribute("data-m")) { F.mes = a("data-m"); soVista(); }
    else if (b.hasAttribute("data-novo")) cliente(0);
    else if (b.id === "btCli" || b.id === "btCli2") gerir(F.c);
  }
  app.addEventListener("click", clique);

  function carregar() { return H.api(URLA).then(function (j) { D = EQ.D = j; indexar(); EQ.X = X; desenhar(); return j; }); }
  function post(o) { return H.api(URLA, o).then(function (r) { try { sessionStorage.removeItem("hsCont_equipe"); } catch (e) {} return carregar().then(function () { return r; }); }); }
  EQ.carregar = carregar; EQ.post = post; EQ.br = br; EQ.pl = pl; EQ.F = F; EQ.ir = function (c) { F.c = c; F.v = "quadro"; F.sit = F.q = F.tipo = F.emp = ""; desenhar(); };

  /* ---------- mudar uma data ---------- */
  function editar(p, d, depois) {
    var P = X.p[p], Q = X.d[d], C = X.c[Q.cliente_id], x = dado(p, d), s = sit(x), t = norm(Q.tipo), ig = [], it = ehInt(Q), fe = (X.v[C.id][p] || {}).integracao || "";
    if (t) X.pc[p].forEach(function (c) { if (c !== C.id) X.dc[c].forEach(function (o) { if (norm(o.tipo) === t) ig.push(o); }); });
    var antes = !x ? "" : x.na ? "NA" : x.vencimento || "", dl = dialogo({ titulo: Q.nome, texto: esc(P.nome) + " · " + tag(C), botao: "Salvar",
      corpo: '<div class="eq-form"><div class="fr-note">' + H.I("cal") + "<div>Hoje consta: <b>" + (s === "na" ? "não se aplica" : s === "sem" ? "não informado" : br(x.vencimento) + "</b> (" + prazo(difd(x.vencimento)) + ")<b>") + "</b>" + (x && x.em ? '<br><span class="fr-muted">Atualizado em ' + esc(H.dataHora(x.em)) + (x.por ? " por " + esc(x.por) : "") + "</span>" : "") + (x && x.obs ? "<br>" + esc(x.obs) : "") + "</div></div>" +
        '<label class="op"><input type="radio" name="t" value="data"' + (s !== "na" ? " checked" : "") + '> ' + (it ? "Integração feita em" : "Vence em") + '</label><input type="date" name="venc" min="2000-01-01" max="' + (it ? D.hoje : "2100-12-31") + '" aria-label="' + (it ? "Dia da integração" : "Novo vencimento") + '" value="' + (it ? fe : x && x.vencimento || "") + '">' + (it ? '<div class="fr-muted fr-small" id="edV"></div>' : "") + '<label class="op"><input type="radio" name="t" value="na"' + (s === "na" ? " checked" : "") + '> Não se aplica a este colaborador</label><label class="op"><input type="radio" name="t" value="sem"> Não informado (limpar)</label>' +
        (ig.length ? '<div><span class="fr-l">Usar a mesma data também em</span>' + ig.map(function (o) { var y = dado(p, o.id); return '<label class="op"><input type="checkbox" class="tb" value="' + o.id + '"> ' + esc(X.c[o.cliente_id].nome) + " · " + esc(o.nome) + ' <span class="fr-muted">(' + (!y ? "não informado" : y.na ? "N/A" : br(y.vencimento)) + ")</span></label>"; }).join("") + "</div>" : "") +
        '<label class="campo">Observação (opcional)<input name="obs" maxlength="200" value=""></label></div>',
      salvar: function (f, fechar) {
        var m = f.elements.t.value, v = f.elements.venc.value; if (m === "data" && !v) throw new Error(it ? "Escolha o dia em que a integração foi feita." : "Escolha a nova data de vencimento.");
        return post({ acao: "data", pessoa: p, doc: d, vencimento: m === "data" && !it ? v : "", feita: m === "data" && it ? v : "", na: m === "na", antes: antes, obs: f.elements.obs.value, tambem: m === "sem" ? [] : Array.prototype.map.call(f.querySelectorAll(".tb:checked"), function (c) { return +c.value; }) }).then(function () { fechar(); if (depois) depois(); });
      } });
    var vi = dl.querySelector('[name="venc"]'); vi.addEventListener("input", function () { dl.querySelector('[value="data"]').checked = true; mostra(); }); vi.focus();
    function mostra() { if (it) dl.querySelector("#edV").textContent = vi.value ? "Vence em " + br(umAno(vi.value)) + " (1 ano depois)." : "O vencimento é calculado: 1 ano depois."; } mostra();
  }

  /* ---------- ficha: todos os clientes lado a lado ---------- */
  function ficha(p) {
    var dl = dialogo({ titulo: "", corpo: '<div id="fi"></div>' }); dl.classList.add("lado", "eq-l");
    function pintar() {
      var P = X.p[p]; if (!P) { dl.remove(); return; }
      var cs = D.clientes.filter(function (c) { return X.v[c.id][p]; }), rows = {}, ord = [];
      cs.forEach(function (c) { X.dc[c.id].forEach(function (d) { var k = ehInt(d) ? "integracao" : d.tipo ? norm(d.tipo) : c.id + "#" + d.id; if (rows[k] && rows[k].d[c.id]) k += "#" + d.id; if (!rows[k]) { rows[k] = { n: d.tipo || d.nome, d: {} }; ord.push(k); } rows[k].d[c.id] = d; }); });
      ord.sort(function (a, b) { return rows[a].n.localeCompare(rows[b].n, "pt-BR", { numeric: true }); });
      ord = ord.filter(function (k) { return cs.some(function (c) { var d = rows[k].d[c.id]; return d && sit(dado(p, d.id)) !== "na"; }); }).concat(ord.filter(function (k) { return !cs.some(function (c) { var d = rows[k].d[c.id]; return d && sit(dado(p, d.id)) !== "na"; }); }));
      dl.querySelector("h3").innerHTML = '<span style="display:flex;gap:14px;align-items:center">' + av(P, 1) + '<span style="min-width:0">' + esc(P.nome) + '<span class="fr-muted" style="display:block;font-size:14px;font-weight:400">' + esc([P.funcao, P.empresa === "MC" ? "MC Manutenções" : P.empresa === "HS" ? "HS Eletricidade" : ""].filter(Boolean).join(" · ")) + "</span></span></span>";
      dl.querySelector("#fi").innerHTML = '<div class="fr-acoes" style="margin:14px 0"><button type="button" class="btn ghost sm" data-perfil data-fx="ed">Editar cadastro</button><button type="button" class="btn ghost sm" data-perfil data-fx="cli">Clientes deste colaborador</button><button type="button" class="btn ghost sm" data-fx="hist">Histórico</button></div>' +
        (P.apelidos.length ? '<p class="fr-muted fr-small">Também aparece como: ' + esc(P.apelidos.join("; ")) + "</p>" : "") + (P.obs ? '<div class="fr-note" style="margin-bottom:10px"><div>' + esc(P.obs) + "</div></div>" : "") +
        (cs.length ? '<div style="overflow-x:auto"><table class="eq-ft"><thead><tr><th>Documento</th>' + cs.map(function (c) { return "<th>" + tag(c) + "</th>"; }).join("") + "</tr></thead><tbody>" + ord.map(function (k) { return "<tr><td>" + esc(rows[k].n) + "</td>" + cs.map(function (c) { var d = rows[k].d[c.id]; return "<td>" + (d ? cel(p, d).replace(" fraco", "") : "") + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>" +
          '<h4 class="fr-h">No cliente</h4>' + cs.map(function (c) { var v = X.v[c.id][p]; return '<div class="fr-small" style="padding:6px 0;border-top:1px solid var(--border)">' + tag(c) + ' <span class="fr-muted">' + esc([v.funcao, v.situacao, v.integracao ? "integração em " + br(v.integracao) : ""].filter(Boolean).join(" · ") || "sem mais dados") + "</span></div>"; }).join("") : '<div class="vazio">Ainda não está em nenhum cliente.</div>') + '<div id="fiH"></div>';
    }
    pintar();
    dl.querySelector("#fi").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return; var fx = b.getAttribute("data-fx");
      if (b.hasAttribute("data-e")) { var q = b.getAttribute("data-e").split("|"); editar(+q[0], +q[1], pintar); }
      else if (fx === "ed") pessoa(p, pintar); else if (fx === "cli") clientesDe(p, pintar);
      else if (fx === "hist") H.api(URLA + "?historico=" + p).then(function (j) {
        var t = function (v) { return v === "NA" ? "não se aplica" : v ? br(v) : "não informado"; };
        dl.querySelector("#fiH").innerHTML = '<h4 class="fr-h">Histórico</h4>' + (j.historico.length ? j.historico.map(function (h) { return '<div class="fr-small" style="padding:6px 0;border-top:1px solid var(--border)"><b>' + esc([h.cliente, h.doc].filter(Boolean).join(" · ")) + "</b>: " + t(h.de) + " → " + t(h.para) + '<br><span class="fr-muted">' + esc([H.dataHora(h.em), h.por, h.obs].filter(Boolean).join(" · ")) + "</span></div>"; }).join("") : '<p class="fr-muted">Nada mudou ainda.</p>');
        dl.querySelector("#fiH").scrollIntoView({ behavior: "smooth" });
      }).catch(function (x) { alert(x.message); });
    });
  }
  function checks(L, marca) { return '<div class="eq-quem">' + L.map(function (o) { return '<label class="op"><input type="checkbox" class="ck" value="' + o.id + '"' + (marca(o) ? " checked" : "") + "> <span>" + esc(o.nome + (o.obra ? " · " + o.obra : "")) + "</span></label>"; }).join("") + "</div>"; }
  function marcados(f) { return Array.prototype.map.call(f.querySelectorAll(".ck:checked"), function (c) { return +c.value; }); }
  function pessoa(id, depois) {
    var P = X.p[id] || {}; var dl = dialogo({ titulo: id ? "Editar colaborador" : "Novo colaborador", corpo: '<div class="eq-form"><label class="campo">Nome completo<input name="nome" maxlength="90" autocomplete="off" value="' + esc(P.nome || "") + '"></label><div class="duas"><label class="campo">Função<input name="funcao" maxlength="60" value="' + esc(P.funcao || "") + '"></label><label class="campo">Empresa<select name="empresa"><option value="HS">HS Eletricidade</option><option value="MC"' + (P.empresa === "MC" ? " selected" : "") + '>MC Manutenções</option></select></label></div><label class="campo">Observação<input name="obs" maxlength="300" value="' + esc(P.obs || "") + '"></label>' + (id ? '<button type="button" class="link" style="justify-self:start;color:var(--danger-text)" data-arq>Arquivar colaborador (saiu da empresa)</button>' : '<div><span class="fr-l">Em quais clientes?</span>' + checks(D.clientes, function (c) { return c.id === F.c; }) + "</div>") + "</div>",
      salvar: function (f, fechar) { var v = H.valores(f); return post({ acao: "pessoa", id: id || 0, nome: v.nome, funcao: v.funcao, empresa: v.empresa, obs: v.obs, clientes: id ? null : marcados(f) }).then(function (r) { fechar(); if (depois) depois(); else ficha(r.id); }); } });
    var a = dl.querySelector("[data-arq]"); if (a) a.addEventListener("click", function () { if (confirm("Arquivar " + P.nome + "? Some das telas e do e-mail. Nada é apagado: para voltar, cadastre o mesmo nome de novo.")) post({ acao: "arquivar", o_que: "pessoa", id: id }).then(function () { dl.remove(); if (depois) depois(); }).catch(function (e) { alert(e.message); }); });
  }
  function clientesDe(p, depois) {
    dialogo({ titulo: "Clientes de " + X.p[p].nome, texto: "Marque onde este colaborador é controlado. Ao desmarcar, as datas ficam guardadas.", corpo: checks(D.clientes, function (c) { return X.v[c.id][p]; }), salvar: function (f, fechar) {
      var m = marcados(f), tirar = X.pc[p].filter(function (c) { return m.indexOf(c) < 0; });
      return tirar.reduce(function (a, c) { return a.then(function () { return H.api(URLA, { acao: "desvincular", cliente: c, pessoa: p }); }); }, Promise.resolve()).then(function () { return post({ acao: "vincular", clientes: m, pessoas: [p] }); }).then(function () { fechar(); if (depois) depois(); }); } });
  }

  /* ---------- cliente e a lista de documentos dele ---------- */
  function cliente(id, depois) {
    var C = X.c[id] || {}; dialogo({ titulo: id ? "Editar cliente" : "Novo cliente", texto: id ? "" : "Cada cliente/obra tem a sua lista de documentos e as suas datas.", botao: id ? "Salvar" : "Criar", corpo: '<div class="eq-form"><div class="duas"><label class="campo">Cliente<input name="nome" maxlength="60" value="' + esc(C.nome || "") + '"></label><label class="campo">Obra ou unidade<input name="obra" maxlength="80" value="' + esc(C.obra || "") + '"></label></div><div class="duas"><label class="campo">Contrato<input name="contrato" maxlength="40" value="' + esc(C.contrato || "") + '"></label><label class="campo">Fim do contrato<input type="date" name="contrato_fim" value="' + esc(C.contrato_fim || "") + '"></label></div><label class="campo">Cor<select name="cor">' + CORES.map(function (c) { return '<option value="' + c + '"' + (c === (C.cor || CORES[D.clientes.length % 6]) ? " selected" : "") + ">" + NCOR[c] + "</option>"; }).join("") + "</select></label>" +
      (id ? "" : '<label class="campo">Começar com os documentos de<select name="copiar_de"><option value="">Nenhum (monto a lista depois)</option>' + D.clientes.map(function (c) { return '<option value="' + c.id + '">' + esc(c.nome) + "</option>"; }).join("") + "</select></label>") + "</div>",
      salvar: function (f, fechar) { var v = H.valores(f); v.acao = "cliente"; v.id = id || 0; v.obs = C.obs || ""; return post(v).then(function (r) { fechar(); if (id) { if (depois) depois(); } else { F.sit = ""; F.v = "quadro"; F.c = r.id; desenhar(); gerir(r.id); } }); } });
  }
  function tipos() { var o = {}; D.docs.forEach(function (d) { if (d.tipo) o[norm(d.tipo)] = d.tipo; }); return Object.keys(o).map(function (k) { return o[k]; }).sort(); } EQ.tipos = tipos;
  function documento(c, id, depois) {
    var Q = X.d[id] || {}; dialogo({ titulo: id ? "Editar documento" : "Novo documento", corpo: '<div class="eq-form"><label class="campo">Nome do documento neste cliente<input name="nome" maxlength="80" value="' + esc(Q.nome || "") + '" placeholder="Ex.: NR35 Trabalho em Altura"></label><label class="campo">É o mesmo documento que (para comparar entre clientes)<input name="tipo" maxlength="60" list="eqTipos" value="' + esc(Q.tipo || "") + '" placeholder="Ex.: NR35"></label><datalist id="eqTipos">' + tipos().map(function (t) { return '<option value="' + esc(t) + '">'; }).join("") + '</datalist><label class="campo">Observação<input name="obs" maxlength="300" value="' + esc(Q.obs || "") + '"></label></div>',
      salvar: function (f, fechar) { var v = H.valores(f); return post({ acao: "documento", id: id || 0, cliente: c, nome: v.nome, tipo: v.tipo, obs: v.obs }).then(function () { fechar(); depois(); }); } });
  }
  function gerir(c) {
    var dl = dialogo({ titulo: "", corpo: '<div id="ge"></div>' }); dl.classList.add("lado");
    function pintar() {
      var C = X.c[c]; if (!C) { dl.remove(); return; } var ds = X.dc[c];
      dl.querySelector("h3").textContent = C.nome + (C.obra ? " · " + C.obra : "");
      dl.querySelector("#ge").innerHTML = '<p class="fr-muted fr-small">' + esc([C.contrato && "Contrato " + C.contrato, C.contrato_fim && "até " + br(C.contrato_fim)].filter(Boolean).join(" · ")) + '</p><div class="fr-acoes" style="margin:10px 0 18px"><button type="button" class="btn ghost sm" data-g="cli" data-perfil>Editar cliente</button><button type="button" class="btn ghost sm" data-g="pes" data-perfil>Incluir colaboradores</button><button type="button" class="btn ghost sm" data-g="arq" data-perfil>Arquivar cliente</button></div><div class="fr-vtop"><h4 class="fr-h" style="margin:0">Documentos que este cliente pede (' + ds.length + ')</h4><button type="button" class="btn sm" data-g="doc" data-perfil>' + H.I("plus") + "Documento</button></div>" +
        (ds.length ? ds.map(function (d, i) { return '<div class="eq-doc"><span class="mv" data-perfil><button type="button" class="eq-ib" data-sobe="' + i + '" aria-label="Subir ' + esc(d.nome) + '"' + (i ? "" : " disabled") + ">↑</button></span><span><b>" + esc(d.nome) + "</b>" + (d.obs ? "<small>" + esc(d.obs) + "</small>" : "") + '</span><span class="mv" data-perfil><button type="button" class="eq-ib" data-de="' + d.id + '" aria-label="Editar ' + esc(d.nome) + '">' + H.I("pen") + '</button><button type="button" class="eq-ib" data-dx="' + d.id + '" aria-label="Tirar ' + esc(d.nome) + '">' + H.I("x") + "</button></span></div>"; }).join("") : '<div class="vazio">Nenhum documento ainda.</div>');
    }
    pintar();
    dl.querySelector("#ge").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return; var g = b.getAttribute("data-g"), er = function (x) { alert(x.message); };
      if (g === "cli") cliente(c, pintar); else if (g === "doc") documento(c, 0, pintar); else if (b.hasAttribute("data-de")) documento(c, +b.getAttribute("data-de"), pintar);
      else if (g === "pes") dialogo({ titulo: "Incluir colaboradores", texto: "Marque quem trabalha neste cliente. Para tirar alguém, abra a ficha do colaborador.", corpo: checks(D.pessoas.filter(function (p) { return !X.v[c][p.id]; }), function () { return false; }), botao: "Incluir", salvar: function (f, fechar) { return post({ acao: "vincular", clientes: [c], pessoas: marcados(f) }).then(function () { fechar(); pintar(); }); } });
      else if (g === "arq") { if (confirm("Arquivar " + X.c[c].nome + "? O cliente some das telas e do e-mail. As datas ficam guardadas: para voltar, cadastre o mesmo nome e obra de novo.")) post({ acao: "arquivar", o_que: "cliente", id: c }).then(function () { dl.remove(); }).catch(er); }
      else if (b.hasAttribute("data-dx")) { var d = X.d[+b.getAttribute("data-dx")]; if (confirm("Tirar “" + d.nome + "” da lista deste cliente? As datas ficam guardadas: para voltar, cadastre o mesmo nome de novo.")) post({ acao: "arquivar", o_que: "documento", id: d.id }).then(pintar).catch(er); }
      else if (b.hasAttribute("data-sobe")) { var i = +b.getAttribute("data-sobe"), L = X.dc[c].map(function (d) { return d.id; }); L.splice(i - 1, 0, L.splice(i, 1)[0]); post({ acao: "ordem", cliente: c, docs: L }).then(pintar).catch(er); }
    });
  }

  /* ---------- topo ---------- */
  el("btPes").addEventListener("click", function () { if (D) pessoa(0); });
  el("btCsv").addEventListener("click", function () {
    if (!D) return; var c = function (s) { s = String(s == null ? "" : s); return /^[=+\-@]/.test(s) ? "'" + s : s; }, S = { vencido: "Vencido", vencendo: "Vence em 30 dias", ok: "Em dia", na: "Não se aplica", sem: "Não informado" }, L = [];
    D.clientes.forEach(function (k) { if (F.c && k.id !== F.c) return; pessoasDe(k.id).forEach(function (p) { X.dc[k.id].filter(tipoOk).forEach(function (d) { var x = dado(p.id, d.id), s = sit(x); if (F.sit && F.sit !== s && !(F.sit === "90" && s === "ok" && difd(x.vencimento) <= 90)) return; L.push([k.nome, k.obra, p.nome, X.v[k.id][p.id].funcao || p.funcao, p.empresa, d.nome, x && !x.na ? br(x.vencimento) : "", S[s], x && x.vencimento ? difd(x.vencimento) : ""].map(c)); }); }); });
    H.csv("documentos da equipe " + D.hoje + ".csv", ["Cliente", "Obra", "Colaborador", "Função", "Empresa", "Documento", "Vencimento", "Situação", "Dias"], L);
  });
  el("btMail").addEventListener("click", function () {
    if (!D) return; dialogo({ titulo: "E-mail diário", texto: "De segunda a sexta, depois das 7h, o computador do escritório manda o resumo para o e-mail da HS já usado nos avisos da frota. Aqui você inclui mais pessoas <b>da equipe HS</b>. Quem for incluído recebe o resumo de hoje assim que você salvar e já pode entrar na gestão com esse e-mail, <b>só para consultar</b> (vê tudo, inclusive despesas). Confira bem o endereço. Tirar daqui para o e-mail, mas não tira a entrada: isso é em Acessos. Nunca coloque e-mail de cliente.",
      corpo: '<div class="eq-form"><label class="campo">Mandar também para (um por linha)<textarea name="em" rows="3" style="padding:9px 12px" placeholder="nome@hseletricidade.com.br">' + esc((D.emails || []).join("\n")) + '</textarea></label><div><span class="fr-l">Prévia do e-mail de hoje</span><iframe title="Prévia do e-mail" src="' + URLA + '?email=1" style="width:100%;height:46vh;border:1px solid var(--border);border-radius:var(--r-md);background:#fff"></iframe></div></div>',
      salvar: function (f, fechar) { return post({ acao: "emails", emails: f.elements.em.value }).then(function (r) {
        fechar(); var t = [];
        if (r.enviados && r.enviados.length) t.push("Resumo de hoje enviado para " + esc(r.enviados.join(", ")) + ".");
        if (r.falharam && r.falharam.length) t.push("O endereço foi salvo, mas o envio de agora falhou para " + esc(r.falharam.join(", ")) + ". O resumo diário tenta de novo no próximo dia útil.");
        var a = r.acesso || {}, l = function (k) { return a[k] && a[k].length ? esc(a[k].join(", ")) : ""; };
        if (l("liberados")) t.push("Entrada na gestão liberada: " + l("liberados") + ".");
        if (l("pendentes")) t.push("Entrada na gestão aguardando um administrador liberar em Acessos: " + l("pendentes") + ".");
        if (l("bloqueados")) t.push("Continua bloqueado em Acessos: " + l("bloqueados") + ".");
        if (t.length) dialogo({ titulo: "E-mail diário", texto: t.join("<br>") });
      }); } });
  });
  var h = /v=(\w+)(?:&c=(\d+))?/.exec(location.hash); if (h) { F.v = h[1]; F.c = +h[2] || 0; }
  EQ.pronto = carregar().catch(function (e) { app.innerHTML = H.erroHtml(e); throw e; }); EQ.pronto.catch(function () {});
})();
