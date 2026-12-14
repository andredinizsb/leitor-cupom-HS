// HS Gestão · FROTA · Nova manutenção em 5 passos — o MESMO componente no escritório (/gestao/frota/nova/) e no Campo (/frota/).
// Depende de ds/frota.js (window.HSF). Contrato: frota-arquitetura.md §7.3 e §8.
//   1 Veículo (e o que a manutenção atende) · 2 Foto ou digitar · 3 Conferir a leitura do robô do PC · 4 Completar · 5 Salvar
// Regras: a leitura só SUGERE (nada é gravado sem clique); o que ficou em dúvida aparece em amarelo; PC desligado, erro ou demora
// = passa para o preenchimento à mão na hora. A foto é salva antes (rascunho), então fechar a tela não perde nada.
// Uso: HSNova.abrir(elemento, { canal: "gestao"|"campo", frota, item, os, numero, modo: "nova"|"editar"|"validar", cheia, colaborador(), voltar(), trocar(), aoFim(res) })
(function () {
  "use strict";
  var H = window.HSF, I = H.I, esc = H.esc;
  var PASSOS = ["Veículo", "Foto", "Conferir", "Completar", "Salvar"];
  var TIPOS = ["Preventiva", "Corretiva"], DOCS = ["Nota fiscal", "Orçamento", "O.S."];
  var ITENS = ["Troca de Óleo", "Inspeção mensal", "Revisão trimestral", "Revisão semestral", "Revisão anual", "Revisão de Freios", "Rodízio de Pneus", "Alinhamento/Balanc.", "Revisão da empilhadeira", "Manutenção em Tacógrafo"];
  var ESPERA_MS = 90000, ROBO_PARADO_MS = 5 * 60000, RASCUNHO_DIAS = 2, MAX_ARQS = 3;

  function ler(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function gravar(k, v) { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch (e) { try { v && localStorage.setItem(k, JSON.stringify(Object.assign({}, v, { arqs: [] }))); } catch (x) {} } }
  function isoDe(s) {
    var t = String(s || "").trim(), m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
    return m ? m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2) : /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "";
  }
  function numBR(s) {
    if (s == null || s === "") return null; if (typeof s === "number") return isFinite(s) ? s : null;
    var t = String(s).trim().replace(/[R$\s]/g, ""); if (/,/.test(t)) t = t.replace(/\./g, "").replace(",", "."); else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    var n = Number(t); return t !== "" && isFinite(n) ? n : null;
  }
  function v2(n) { return n == null || n === "" ? "" : Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function soDig(s) { return String(s || "").replace(/\D/g, ""); }
  function cnpjOk(c) {
    if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
    var dv = function (n) { var s = 0, p = n - 7; for (var i = 0; i < n; i++) { s += Number(c[i]) * p--; if (p < 2) p = 9; } var r = s % 11; return r < 2 ? 0 : 11 - r; };
    return dv(12) === Number(c[12]) && dv(13) === Number(c[13]);
  }
  function cnpjFmt(c) { c = soDig(c); return c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : c; }
  // mesmos critérios do servidor (lib/frota-man.js duvidasLeitura)
  function duvidasDe(res, v) {
    var d = [], hoje = H.hoje();
    if (!res) return d;
    ["data", "oficina", "nf", "valor_total"].forEach(function (k) { if (res[k] == null || res[k] === "" || res[k] === 0) d.push(k); });
    if (!(Number(res.km) > 0)) d.push("km");
    var cn = soDig(res.cnpj); if (!cn || !cnpjOk(cn)) d.push("cnpj");
    var pl = String(res.placa || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!pl || (v && v.placa && pl !== String(v.placa).toUpperCase().replace(/[^A-Z0-9]/g, ""))) d.push("placa");
    var soma = (res.pecas || []).concat(res.servicos || []).reduce(function (s, x) { return s + (Number(x && x.valor) || 0); }, 0);
    if (Number(res.valor_total) > 0 && soma > 0 && Math.abs(soma - Number(res.valor_total)) > 0.05 && d.indexOf("valor_total") < 0) d.push("valor_total");
    var dt = isoDe(res.data);
    if (dt && (dt > hoje || (Date.parse(hoje) - Date.parse(dt)) / 864e5 > 90) && d.indexOf("data") < 0) d.push("data");
    return d;
  }

  // foto: reduz no aparelho (1600 px, JPEG ~0,7, alvo ≤ 400 KB); PDF vai como está (até 1 MB)
  function prepararArquivo(f) {
    return new Promise(function (ok, erro) {
      if (f.type === "application/pdf") {
        if (f.size > 1048576) return erro(new Error("PDF maior que 1 MB. Tire uma foto da página."));
        var fr = new FileReader(); fr.onload = function () { ok({ nome: f.name || "documento.pdf", dados: fr.result, tipo: "application/pdf" }); }; fr.onerror = function () { erro(new Error("Não foi possível ler o arquivo.")); }; fr.readAsDataURL(f); return;
      }
      if (!/^image\//.test(f.type)) return erro(new Error("Escolha uma foto ou um PDF."));
      var url = URL.createObjectURL(f), img = new Image();
      img.onload = function () {
        var max = 1600, s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        var q = 0.7, d = c.toDataURL("image/jpeg", q);
        while (d.length > 540000 && q > 0.4) { q -= 0.1; d = c.toDataURL("image/jpeg", q); }
        ok({ nome: (f.name || "foto").replace(/\.[^.]+$/, "") + ".jpg", dados: d, tipo: "image/jpeg" });
      };
      img.onerror = function () { URL.revokeObjectURL(url); erro(new Error("Não foi possível abrir a foto.")); };
      img.src = url;
    });
  }

  function abrir(raiz, o) {
    o = o || {};
    var campo = o.canal === "campo", modo = o.modo || "nova";
    var KEY = "hsFrotaNova:" + (campo ? "campo" : "gestao");
    var S = { passo: 1, frota: o.frota || "", itens: o.item ? [o.item] : [], os: o.os || "", arqs: [], numero: null, chave: null, job: null, ia: null, leitura: null, duvidas: [],
      digitar: false, form: { linhasP: [], linhasS: [] }, aviso: "", erro: "", criado: Date.now() };
    var V = null, vivo = Date.now(), timer = null, todosV = null, anexos = [], recuperado = false;
    raiz.__hsNova = vivo;

    function salvarRascunho() { if (modo === "nova" && !S.fim) gravar(KEY, Object.assign({}, S, { ia: null, t: Date.now() })); }
    function limparRascunho() { gravar(KEY, null); }
    function api(url, corpo) { return H.api(url, corpo); }
    function urlVeic(f) { return campo ? "/api/campo/frota?f=" + encodeURIComponent(f) : "/api/gestao/frota-veiculos?f=" + encodeURIComponent(f); }

    // ---------- início ----------
    if (modo !== "nova" && o.numero) {
      raiz.innerHTML = '<div class="hs-skel" style="height:320px"></div>';
      api("/api/gestao/frota?n=" + encodeURIComponent(o.numero)).then(function (j) {
        var m = j.manutencao; V = j.veiculo; anexos = j.anexos || [];
        if (!V) throw new Error("Veículo " + m.frota + " não está no cadastro.");
        S.frota = V.frota; S.numero = m.numero;
        S.form = doRegistro(m); S.itens = S.form.itens_plano || [];
        if (m.situacao === "validada" && modo === "validar") modo = "editar";
        if (j.leitura && j.leitura.status === "feito") { S.leitura = j.leitura.resultado; S.duvidas = j.duvidas || duvidasDe(S.leitura, V); S.passo = 3; }
        else { S.passo = 4; if (j.leitura) S.aviso = j.leitura.status === "erro" ? "A leitura da nota não funcionou: " + (j.leitura.erro || "erro") + "." : "A leitura da nota ainda está na fila do computador do escritório."; }
        S.m = m;
        desenhar();
      }).catch(function (e) { raiz.innerHTML = H.erroHtml(e); });
      return;
    }
    var r0 = ler(KEY);
    if (r0 && r0.t && Date.now() - r0.t < RASCUNHO_DIAS * 864e5 && (!o.frota || r0.frota === o.frota) && (r0.numero || r0.passo > 1 || (r0.arqs || []).length)) {
      S = Object.assign(S, r0); S.ia = null; recuperado = true;
    }
    carregarVeiculo(S.frota);

    function carregarVeiculo(f) {
      if (!f) { raiz.innerHTML = '<div class="msg">Escolha o veículo.</div>'; if (!campo) escolherVeiculo(); return; }
      raiz.innerHTML = '<div class="hs-skel" style="height:320px"></div>';
      api(urlVeic(f)).then(function (j) { V = j.veiculo || j; S.frota = V.frota; if (S.passo === 3 && S.job) acompanhar(); desenhar(); })
        .catch(function (e) {
          // sem internet (campo): segue com o veículo que a tela já tem
          if (campo && e && !e.j && o.veiculo && o.veiculo.frota === f) { V = o.veiculo; if (S.passo === 3) S.passo = 4; return desenhar(); }
          raiz.innerHTML = H.erroHtml(e);
        });
    }
    function escolherVeiculo() {
      var p = todosV ? Promise.resolve(todosV) : api("/api/gestao/frota-veiculos").then(function (j) { todosV = j.veiculos.filter(function (v) { return v.status !== "inativo"; }); return todosV; });
      p.then(function (L) {
        H.dialogo({ titulo: "Escolher o veículo", corpo: '<div class="fr-form"><label class="full">Veículo<select name="f">' + L.map(function (v) {
          return '<option value="' + esc(v.frota) + '"' + (v.frota === S.frota ? " selected" : "") + ">" + esc(v.frota + " · " + H.nome(v) + (v.placa ? " · " + v.placa : "")) + "</option>"; }).join("") + "</select></label></div>",
          botao: "Usar este", salvar: function (form, fechar) { var f = form.elements.f.value; fechar(); if (f !== S.frota) { S.itens = []; S.os = ""; } carregarVeiculo(f); } });
      }).catch(function (e) { raiz.innerHTML = H.erroHtml(e); });
    }

    // ---------- valores do formulário ----------
    function doRegistro(m) {
      var js = function (s) { try { var x = JSON.parse(s || "null"); return Array.isArray(x) ? x : []; } catch (e) { return []; } };
      var P = js(m.materiais).map(function (l) { return { desc: l.descricao, qtd: l.qtd, valor: l.total }; }), Sv = js(m.servicos).map(function (l) { return { desc: l.descricao, valor: l.total }; });
      return { data: m.data || "", km: m.km, horimetro: m.horimetro, tipo: m.tipo || "", item: m.item || "", doc_tipo: m.doc_tipo || "", nf: m.nf || "", oficina: m.oficina || "", cnpj: m.cnpj || "",
        servico: Sv.length ? "" : (m.servico || ""), linhasP: P, linhasS: Sv, valor_total: P.length || Sv.length ? null : m.valor_total, obs: m.obs || "", itens_plano: js(m.itens_plano), os_numero: m.os_numero || "" };
    }
    function daLeitura(r) {
      var f = S.form;
      var at = Array.isArray(r.itens_plano_atendidos) ? r.itens_plano_atendidos : [];
      at.forEach(function (x) { if (S.itens.indexOf(x) < 0) S.itens.push(x); });
      f.data = isoDe(r.data) || f.data || "";
      if (Number(r.km) > 0) f.km = Number(r.km);
      if (TIPOS.indexOf(r.tipo) >= 0) f.tipo = r.tipo;
      if (r.oficina) f.oficina = r.oficina;
      if (soDig(r.cnpj)) f.cnpj = soDig(r.cnpj);
      if (r.nf) f.nf = String(r.nf);
      f.linhasP = (r.pecas || []).map(function (x) { return { desc: x.desc || "", qtd: Number(x.qtd) > 0 ? Number(x.qtd) : null, valor: Number(x.valor) || null }; });
      f.linhasS = (r.servicos || []).map(function (x) { return { desc: x.desc || "", valor: Number(x.valor) || null }; });
      f.valor_total = f.linhasP.length || f.linhasS.length ? null : (Number(r.valor_total) || null);
      if (!f.item) f.item = at[0] || S.itens[0] || "";
      if (r.resumo && !f.servico && !f.linhasS.length) f.servico = r.resumo;
      if (r.observacao && !f.obs) f.obs = String(r.observacao).slice(0, 1500);
    }
    function total() {
      var f = S.form, L = f.linhasP.concat(f.linhasS);
      if (!L.length) return numBR(f.valor_total);
      return Math.round(L.reduce(function (s, l) { return s + (numBR(l.valor) || 0); }, 0) * 100) / 100;
    }
    function corpoSalvar() {
      var f = S.form, c = { frota: S.frota, data: f.data, km: numBR(f.km), horimetro: numBR(f.horimetro), tipo: f.tipo, item: f.item, itens_plano: S.itens, doc_tipo: f.doc_tipo, nf: f.nf,
        oficina: f.oficina, cnpj: soDig(f.cnpj), obs: f.obs, os_numero: S.os || f.os_numero || "", duvidas: S.duvidas };
      var P = f.linhasP.filter(function (l) { return l.desc || numBR(l.valor) != null; }), Sv = f.linhasS.filter(function (l) { return l.desc || numBR(l.valor) != null; });
      if (P.length || Sv.length) {
        c.materiais = P.map(function (l) { return { descricao: l.desc, qtd: numBR(l.qtd), total: numBR(l.valor) }; });
        c.servicos = Sv.map(function (l) { return { descricao: l.desc, total: numBR(l.valor) }; });
        if (!Sv.length && f.servico) c.servicos = [];
      } else c.valor_total = numBR(f.valor_total);
      c.servico = f.servico;
      var novos = S.arqs.filter(function (a) { return !a.enviado; }).map(function (a) { return { nome: a.nome, dados: a.dados }; });
      if (novos.length) c.arquivos = novos;
      if (campo) { c.colaborador = o.colaborador ? o.colaborador() : ""; }
      return c;
    }

    // ---------- desenho ----------
    function titulo() { return modo === "validar" ? "Validar manutenção" : modo === "editar" ? "Editar manutenção" : "Nova manutenção"; }
    function desenhar() {
      if (raiz.__hsNova !== vivo) return;
      if (S.fim) return fim();
      var st = S.passo, sub = V ? V.frota + " · " + H.nome(V) + (V.placa ? " · " + V.placa : "") : "";
      var h = '<div class="fr-m' + (o.cheia ? " cheia" : "") + '"><div class="fr-mtop"><button class="back" type="button" data-a="voltar" aria-label="Voltar">' + I("back") + '</button><div class="tt"><b>' + titulo() + (S.numero ? " · " + esc(S.numero) : "") + "</b><span>" + esc(sub) + "</span></div></div>" +
        '<div class="fr-stepper" aria-hidden="true">' + PASSOS.map(function (p, i) { return '<i class="' + (i < st ? "on" : "") + '"></i>'; }).join("") + '</div><div class="fr-steplbl">Passo ' + st + " de 5 · <b>" + PASSOS[st - 1] + "</b></div>";
      var c = st === 1 ? p1() : st === 2 ? p2() : st === 3 ? p3() : st === 4 ? p4() : p5();
      raiz.innerHTML = h + '<div class="fr-mbody">' + (recuperado && st > 0 ? '<div class="fr-note">' + I("info") + '<div>Continuando o lançamento que ficou aberto neste aparelho. <button class="fr-mais" type="button" data-a="recomecar">Começar de novo</button></div></div>' : "") +
        (S.erro ? '<div class="msg" role="alert">' + esc(S.erro) + "</div>" : "") + c[0] + '</div><div class="fr-mfoot">' + c[1] + "</div></div>";
      ligar();
      salvarRascunho();
    }
    function itemPend(p) { return "Pendência: " + String(p.pendencia || "").slice(0, 68); }
    function outroTx() { var x = S.itens.filter(function (i) { return /^Outro: /.test(i); })[0]; return x ? x.slice(7) : ""; }
    function outroOn() { return !!S.outroOn || !!outroTx(); }
    function mini(v) { return '<div class="mini">' + H.foto(v) + "</div>"; }
    function p1() {
      var prev = (V.preventiva || []).slice().sort(function (a, b) { var o2 = { vencida: 0, proxima: 1, sem_historico: 2, em_dia: 3, corretiva: 4 }; return o2[a.situacao] - o2[b.situacao]; });
      var chk = function (p) { var b = H.PREV[p.situacao] || H.PREV.sem_historico; return '<label class="fr-check"><input type="checkbox" data-item="' + esc(p.item) + '"' + (S.itens.indexOf(p.item) >= 0 ? " checked" : "") + '><span class="grow">' + esc(p.item) + "</span>" + H.badge(b[0], b[1]) + "</label>"; };
      var os = (H.PRONTO.os && V.os_abertas && V.os_abertas.length) ? '<div><span class="fr-l">É de uma OS aberta?</span><div style="display:flex;flex-direction:column;gap:8px">' + V.os_abertas.map(function (x) {
        return '<label class="fr-check"><input type="radio" name="os" value="' + esc(x.numero) + '"' + (S.os === x.numero ? " checked" : "") + '><span class="grow">' + esc(x.numero + " · " + (x.titulo || "")) + "</span></label>"; }).join("") +
        '<label class="fr-check"><input type="radio" name="os" value=""' + (!S.os ? " checked" : "") + '><span class="grow">Não é de OS</span></label></div></div>' : "";
      var b = '<div class="fr-vpick sel">' + mini(V) + '<div class="grow"><b>' + esc(V.frota + " · " + H.nome(V)) + "</b><span>" + esc((V.placa || "sem placa") + " · " + H.med(V)) + "</span></div>" +
        (modo === "nova" && (campo ? o.trocar : true) ? '<button class="btn ghost sm" type="button" data-a="trocar">Trocar</button>' : "") + "</div>" +
        // 11/12: itens do plano, pendências abertas e "Outro" aparecem direto (vão juntos em itens_plano: "Pendência: …", "Outro: …")
        '<div><span class="fr-l">O que foi feito nesta manutenção?</span><div style="display:flex;flex-direction:column;gap:8px">' + prev.map(chk).join("") +
          ((V.pendencias || []).length ? '<span class="fr-l" style="margin-top:6px">Pendências abertas do veículo</span>' + V.pendencias.map(function (p) {
            var it = itemPend(p), pr = p.prioridade === "Alta" || p.prioridade === "Crítica" ? "s-danger" : "s-warn";
            return '<label class="fr-check"><input type="checkbox" data-item="' + esc(it) + '"' + (S.itens.indexOf(it) >= 0 ? " checked" : "") + '><span class="grow">' + esc(p.pendencia) + "</span>" + (p.prioridade ? H.badge(p.prioridade, pr) : "") + "</label>"; }).join("") : "") +
          '<label class="fr-check"><input type="checkbox" data-outro' + (outroOn() ? " checked" : "") + '><span class="grow">Outro</span></label>' +
          (outroOn() ? '<input data-outro-tx maxlength="70" placeholder="Qual serviço foi feito?" aria-label="Outro serviço" value="' + esc(outroTx()) + '">' : "") + "</div></div>" +
        os;
      return [b, '<button class="btn lg" type="button" data-ir="2">Continuar</button>'];
    }
    function p2() {
      var th = S.arqs.map(function (a, i) {
        return '<div class="th">' + (/^data:image/.test(a.dados || "") ? '<img src="' + a.dados + '" alt="Foto ' + (i + 1) + '">' : I("file") + "<span>" + esc(a.nome) + "</span>") + (a.enviado ? "" : '<button type="button" data-tira="' + i + '" aria-label="Tirar">×</button>') + "</div>"; }).join("");
      var b = (S.arqs.length ? '<div class="fr-thumbs">' + th + "</div>" : '<div class="fr-slot"><div>' + I("cam") + '<div style="margin-top:6px">Foto da nota, orçamento ou O.S. da oficina</div></div></div>') +
        (S.arqs.length < MAX_ARQS ? '<div class="fr-fgrid" style="grid-template-columns:1fr 1fr"><label class="btn lg" style="cursor:pointer">' + I("cam") + (S.arqs.length ? "Mais uma foto" : "Tirar foto") +
          '<input type="file" accept="image/*" capture="environment" data-arq hidden></label><label class="btn ghost lg" style="cursor:pointer">' + I("up") + 'Arquivo<input type="file" accept="image/*,application/pdf" data-arq hidden></label></div>' : "") +
        (S.numero ? "" : '<button class="btn ghost block" type="button" data-a="digitar">' + I("pen") + "Prefiro digitar</button>") +
        '<p class="fr-muted fr-small" style="margin:0">Até 3 fotos. A foto é reduzida no próprio ' + (campo ? "celular" : "computador") + " antes de enviar." + (S.numero ? " A foto já enviada está guardada em " + esc(S.numero) + "." : "") + "</p>";
      var f = '<button class="btn ghost lg" type="button" data-ir="1">Voltar</button>' + (S.numero ? '<button class="btn lg" type="button" data-ir="' + (S.job ? 3 : 4) + '">Continuar</button>' :
        '<button class="btn lg" type="button" data-a="enviar"' + (S.arqs.length ? "" : " disabled") + ">Enviar para leitura</button>");
      return [b, f];
    }
    function p3() {
      if (!S.leitura) {
        return ['<div class="fr-loading"><div class="fr-spin"></div><b>Lendo a nota…</b><span class="fr-muted fr-small">O computador do escritório está lendo a foto. Costuma levar menos de 1 minuto.</span></div>',
          '<button class="btn ghost lg" type="button" data-a="manual">Não esperar: preencher à mão</button>'];
      }
      var r = S.leitura, q = function (k) { return S.duvidas.indexOf(k) >= 0; };
      var rr = function (rot, val, k) { return '<div class="rr' + (q(k) ? " q" : "") + '"><span>' + rot + (q(k) ? ' <span class="fr-qmark">' + I("alert") + "dúvida</span>" : "") + "</span><b>" + (val == null || val === "" ? "não lido" : esc(val)) + "</b></div>"; };
      var pl = String(r.placa || "").toUpperCase();
      var itens = (r.pecas || []).map(function (x) { return '<div class="it"><div class="l1"><span>' + esc(x.desc) + '</span><span class="fr-num">' + H.brl(x.valor) + '</span></div><div class="l2">' + (x.qtd ? esc(H.n(x.qtd, 2)) + " × " + H.brl(x.valor && x.qtd ? x.valor / x.qtd : null) : "peça") + "</div></div>"; })
        .concat((r.servicos || []).map(function (x) { return '<div class="it"><div class="l1"><span>' + esc(x.desc) + '</span><span class="fr-num">' + H.brl(x.valor) + '</span></div><div class="l2">serviço</div></div>'; })).join("");
      var at = (r.itens_plano_atendidos || []), pr = (r.pendencias_resolvidas || []).map(function (n) { var p = (V.pendencias || []).filter(function (x) { return x.id === n; })[0]; return p ? p.pendencia : "nº " + n; });
      var b = '<div class="fr-note">' + I("spark") + "<div>Confira o que foi lido. <b>Em amarelo</b>: o que ficou em dúvida. Nada foi inventado: o que não deu para ler está vazio.</div></div>" +
        '<div class="fr-rd"><div class="rh">Documento <span>' + esc(r.tipo || "") + "</span></div>" + rr("Fornecedor", r.oficina, "oficina") + rr("CNPJ", r.cnpj ? cnpjFmt(r.cnpj) : "", "cnpj") + rr("Data", r.data, "data") +
        rr("Nº da NF / OS", r.nf, "nf") + rr("Placa", pl ? pl + (q("placa") ? " (o veículo é " + (V.placa || "sem placa") + ")" : " ✓") : "", "placa") + rr("Km", Number(r.km) > 0 ? H.n(r.km) : "", "km") + "</div>" +
        (itens ? '<div class="fr-rd"><div class="rh">Peças e serviços <span>' + ((r.pecas || []).length + (r.servicos || []).length) + " itens</span></div>" + itens + '<div class="tot"><span>Total da nota</span><span class="fr-num">' + H.brl(r.valor_total) + "</span></div></div>" :
          '<div class="fr-rd"><div class="rh">Total</div><div class="tot"><span>Total da nota</span><span class="fr-num">' + H.brl(r.valor_total) + "</span></div></div>") +
        (q("valor_total") ? '<div class="fr-ok-linha w">' + I("alert") + " A soma dos itens não bate com o total (ou o total não foi lido). Confira.</div>" : itens ? '<div class="fr-ok-linha">' + I("check") + " Soma dos itens confere com o total</div>" : "") +
        (at.length ? '<div class="fr-ok-linha">' + I("check") + " Atende: <b>" + esc(at.join(", ")) + "</b></div>" : "") +
        (pr.length ? '<div class="fr-ok-linha w">' + I("info") + " A nota parece resolver: " + esc(pr.join("; ")) + ". O escritório confirma na pendência.</div>" : "") +
        (r.observacao ? '<p class="fr-muted fr-small" style="margin:0">Observação da leitura: ' + esc(r.observacao) + "</p>" : "");
      var f = modo === "nova" ? '<button class="btn ghost lg" type="button" data-a="ignorar">Digitar eu mesmo</button><button class="btn lg" type="button" data-a="usar">Está certo</button>' :
        '<button class="btn ghost lg" type="button" data-a="ignorar">Manter o que foi digitado</button><button class="btn lg" type="button" data-a="usar">Usar a leitura</button>';
      return [b, f];
    }
    function campoQ(k) { return S.duvidas.indexOf(k) >= 0 && S.usouLeitura; }
    function rot(t, k) { return '<span class="fr-l">' + t + (campoQ(k) ? ' <span class="fr-qmark">' + I("alert") + "confira</span>" : "") + "</span>"; }
    function p4() {
      var f = S.form, med = V.medidor || "km";
      var tg = function (nome, L, atual) { return '<div class="fr-toggle" data-tg="' + nome + '">' + L.map(function (x) { return '<button type="button" class="' + (atual === x ? "on" : "") + '" data-v="' + esc(x) + '">' + esc(x) + "</button>"; }).join("") + "</div>"; };
      var dl = (V.preventiva || []).map(function (p) { return p.item; }); ITENS.forEach(function (x) { if (dl.indexOf(x) < 0) dl.push(x); });
      var lP = f.linhasP.map(function (l, i) { return '<div class="fr-linha"><input data-lp="' + i + '" data-k="desc" value="' + esc(l.desc || "") + '" placeholder="Peça" aria-label="Peça"><input data-lp="' + i + '" data-k="qtd" inputmode="decimal" value="' + esc(l.qtd == null ? "" : String(l.qtd).replace(".", ",")) + '" placeholder="Qtd" aria-label="Quantidade"><input data-lp="' + i + '" data-k="valor" inputmode="decimal" value="' + esc(v2(l.valor)) + '" placeholder="R$" aria-label="Valor"><button type="button" data-tiralp="' + i + '" aria-label="Tirar">×</button></div>'; }).join("");
      var lS = f.linhasS.map(function (l, i) { return '<div class="fr-linha sv"><input data-ls="' + i + '" data-k="desc" value="' + esc(l.desc || "") + '" placeholder="Serviço" aria-label="Serviço"><input data-ls="' + i + '" data-k="valor" inputmode="decimal" value="' + esc(v2(l.valor)) + '" placeholder="R$" aria-label="Valor"><button type="button" data-tirals="' + i + '" aria-label="Tirar">×</button></div>'; }).join("");
      var temL = f.linhasP.length || f.linhasS.length;
      var b = (S.aviso ? '<div class="fr-note w">' + I("pen") + "<div>" + esc(S.aviso) + "</div></div>" : S.digitar ? '<div class="fr-note">' + I("pen") + "<div>Preencha os dados da manutenção.</div></div>" : "") +
        '<div class="fr-fgrid">' +
        '<div class="' + (campoQ("data") ? "fr-campo-q" : "") + '">' + rot("Data", "data") + '<input type="date" data-f="data" value="' + esc(f.data || "") + '" max="' + H.hoje() + '"></div>' +
        (med !== "h" ? '<div class="' + (campoQ("km") ? "fr-campo-q" : "") + '">' + rot("Km", "km") + '<input data-f="km" inputmode="numeric" value="' + esc(f.km == null ? "" : String(f.km)) + '" placeholder="último: ' + esc(V.km_atual == null ? "—" : H.n(V.km_atual)) + '"></div>' : "") +
        (med !== "km" ? "<div>" + rot("Horímetro (h)", "h") + '<input data-f="horimetro" inputmode="decimal" value="' + esc(f.horimetro == null ? "" : String(f.horimetro).replace(".", ",")) + '" placeholder="último: ' + esc(V.horimetro_atual == null ? "—" : H.n(V.horimetro_atual, 1)) + '"></div>' : "") +
        '<div class="full">' + rot("Tipo", "tipo") + tg("tipo", TIPOS, f.tipo) + "</div>" +
        '<div class="full">' + rot("Documento da oficina", "doc") + tg("doc_tipo", DOCS, f.doc_tipo) + "</div>" +
        '<div class="full">' + rot("Item principal", "item") + '<input data-f="item" list="frItens" value="' + esc(f.item || "") + '" placeholder="Ex.: Troca de Óleo, Freio, Pneu"><datalist id="frItens">' + dl.map(function (x) { return '<option value="' + esc(x) + '">'; }).join("") + "</datalist></div>" +
        '<div class="full ' + (campoQ("oficina") ? "fr-campo-q" : "") + '">' + rot("Oficina / fornecedor", "oficina") + '<input data-f="oficina" value="' + esc(f.oficina || "") + '" placeholder="Nome da oficina"></div>' +
        '<div class="' + (campoQ("cnpj") ? "fr-campo-q" : "") + '">' + rot("CNPJ (opcional)", "cnpj") + '<input data-f="cnpj" inputmode="numeric" value="' + esc(cnpjFmt(f.cnpj || "")) + '" placeholder="só números"></div>' +
        '<div class="' + (campoQ("nf") ? "fr-campo-q" : "") + '">' + rot("Nº da NF / OS / orçamento", "nf") + '<input data-f="nf" value="' + esc(f.nf || "") + '"></div>' +
        '<div class="full">' + rot("O que foi feito", "servico") + '<input data-f="servico" value="' + esc(f.servico || "") + '" placeholder="Ex.: troca de óleo e filtros"></div>' +
        '<div class="full"><span class="fr-l">Peças</span><div class="fr-linhas">' + lP + '</div><button class="fr-mais" type="button" data-a="maisP">+ Adicionar peça</button></div>' +
        '<div class="full"><span class="fr-l">Serviços (mão de obra)</span><div class="fr-linhas">' + lS + '</div><button class="fr-mais" type="button" data-a="maisS">+ Adicionar serviço</button></div>' +
        '<div class="full ' + (campoQ("valor_total") ? "fr-campo-q" : "") + '">' + rot("Valor total", "valor_total") + (temL ? '<div class="fr-rd"><div class="tot" style="border-top:0"><span>Soma das linhas</span><span class="fr-num" data-total>' + H.brl(total()) + "</span></div></div>" :
          '<input data-f="valor_total" inputmode="decimal" value="' + esc(v2(f.valor_total)) + '" placeholder="R$">') + "</div>" +
        '<div class="full">' + rot("Observação", "obs") + '<textarea data-f="obs" rows="2" placeholder="Opcional">' + esc(f.obs || "") + "</textarea></div></div>";
      var volta = modo !== "nova" ? (S.leitura ? 3 : 0) : S.job && !S.digitar ? 3 : 2;
      return [b, (volta ? '<button class="btn ghost lg" type="button" data-ir="' + volta + '">Voltar</button>' : "") + '<button class="btn lg" type="button" data-a="revisar">Revisar</button>'];
    }
    function p5() {
      var f = S.form, tot = total();
      var rr = function (a, b2) { return '<div class="rr"><span>' + a + "</span><b>" + esc(b2 == null || b2 === "" ? "—" : b2) + "</b></div>"; };
      var nArq = S.arqs.length + anexos.length;
      var b = '<div class="fr-rd"><div class="rh">Resumo</div>' + rr("Veículo", V.frota + " · " + H.nome(V)) + rr("Data · " + (V.medidor === "h" ? "horímetro" : "km"), H.data(f.data) + " · " + (V.medidor === "h" ? (f.horimetro || "—") + " h" : (f.km ? H.n(numBR(f.km)) + " km" : "—"))) +
        rr("Tipo · documento", [f.tipo, f.doc_tipo].filter(Boolean).join(" · ")) + rr("Item", f.item) + rr("Oficina", f.oficina) + rr("Nº", f.nf) +
        (S.itens.length ? rr("Atende", S.itens.join(", ")) : "") + (S.os ? rr("OS", S.os) : "") + rr("Anexos", nArq ? nArq + " arquivo(s)" : "nenhum") +
        '<div class="tot"><span>Total</span><span class="fr-num">' + H.brl(tot) + "</span></div></div>" +
        (anexos.length ? '<div class="fr-rd"><div class="rh">Arquivos guardados</div>' + anexos.map(function (a) { return '<div class="rr"><span>' + esc(a.nome || "arquivo") + "</span><b>" + (a.nuvem ? '<a href="/api/gestao/frota-arquivo?id=' + a.id + '" target="_blank" rel="noopener">Abrir</a>' : esc(a.servidor ? "no servidor" : "—")) + "</b></div>"; }).join("") + "</div>" : "") +
        '<div class="fr-note">' + I("info") + "<div>" + (modo === "validar" ? "Ao validar, a manutenção entra no histórico, conta no custo e vai para a planilha no próximo “Atualizar tudo”." :
          campo ? "Vai para o escritório validar. Depois de validada, entra na planilha." : modo === "editar" ? "A alteração fica registrada no histórico (antes e depois)." : "Vai para o histórico do veículo e para a planilha no próximo “Atualizar tudo”.") + "</div></div>" +
        (!campo && modo !== "nova" ? '<button class="fr-mais" type="button" data-a="excluir" style="color:var(--danger-text)">Excluir esta manutenção…</button>' : "");
      return [b, '<button class="btn ghost lg" type="button" data-ir="4">Corrigir</button><button class="btn lg" type="button" data-a="salvar">' + I("check") + (modo === "validar" ? "Validar" : modo === "editar" ? "Salvar alterações" : "Salvar") + "</button>"];
    }
    function fim() {
      var r = S.fim;
      var txt = modo === "validar" ? "Validada. Já conta no histórico e vai para a planilha." : campo ? "O escritório vai conferir e validar." : modo === "editar" ? "Alteração salva." : "Lançada pelo escritório.";
      if (r.guardado) txt = "Sem internet agora. Vai sozinha para o escritório quando o sinal voltar.";
      var fila = !r.guardado && campo && S.job && (!S.ia || S.ia.status !== "feito") && !S.usouLeitura;
      raiz.innerHTML = '<div class="fr-m' + (o.cheia ? " cheia" : "") + '"><div class="fr-mbody"><div class="fr-done"><div class="ok">' + I("check") + "</div><h2>" + (modo === "validar" ? "Manutenção validada" : r.guardado ? "Manutenção guardada no celular" : "Manutenção salva") + '</h2><p class="fr-muted" style="margin:0">' + (r.numero ? "<b>" + esc(r.numero) + "</b> · " : "") + txt + "</p>" +
        (fila ? '<div class="fr-note w" style="text-align:left">' + I("info") + "<div>A leitura da nota ficou na fila. Quando o computador do escritório ligar, o resultado aparece para o escritório conferir.</div></div>" : "") + "</div></div>" +
        '<div class="fr-mfoot" style="flex-direction:column">' + (o.botoesFim ? o.botoesFim(r, V) : "") + "</div></div>";
      if (o.aoFim) o.aoFim(r, V, raiz);
    }

    // ---------- eventos ----------
    function ir(n) {
      S.erro = "";
      if (n === 0) { if (o.voltar) o.voltar(); return; }
      if (n === 3 && !S.job && !S.leitura) n = S.passo < 3 ? 4 : 2;
      S.passo = n; desenhar(); window.scrollTo(0, 0);
      if (n === 3 && S.job && !S.leitura) acompanhar();
    }
    function ligar() {
      raiz.querySelectorAll("[data-ir]").forEach(function (b) { b.addEventListener("click", function () { ir(+b.getAttribute("data-ir")); }); });
      raiz.querySelectorAll("[data-a]").forEach(function (b) { b.addEventListener("click", function () { acao(b.getAttribute("data-a"), b); }); });
      raiz.querySelectorAll("[data-item]").forEach(function (c) { c.addEventListener("change", function () { var it = c.getAttribute("data-item"), i = S.itens.indexOf(it); if (c.checked && i < 0) S.itens.push(it); if (!c.checked && i >= 0) S.itens.splice(i, 1); salvarRascunho(); }); });
      raiz.querySelectorAll("[data-outro]").forEach(function (c) { c.addEventListener("change", function () { S.outroOn = c.checked; if (!c.checked) S.itens = S.itens.filter(function (i) { return !/^Outro: /.test(i); }); desenhar(); if (c.checked) { var t = raiz.querySelector("[data-outro-tx]"); if (t) t.focus(); } }); });
      raiz.querySelectorAll("[data-outro-tx]").forEach(function (c) { c.addEventListener("input", function () { S.itens = S.itens.filter(function (i) { return !/^Outro: /.test(i); }); var t = c.value.trim(); if (t) S.itens.push("Outro: " + t); salvarRascunho(); }); });
      raiz.querySelectorAll('input[name="os"]').forEach(function (c) { c.addEventListener("change", function () { if (c.checked) S.os = c.value; salvarRascunho(); }); });
      raiz.querySelectorAll("[data-arq]").forEach(function (inp) { inp.addEventListener("change", function () { var f = inp.files && inp.files[0]; if (!f) return; prepararArquivo(f).then(function (a) { S.arqs.push(a); S.erro = ""; desenhar(); }).catch(function (e) { S.erro = e.message; desenhar(); }); }); });
      raiz.querySelectorAll("[data-tira]").forEach(function (b) { b.addEventListener("click", function () { S.arqs.splice(+b.getAttribute("data-tira"), 1); desenhar(); }); });
      raiz.querySelectorAll("[data-f]").forEach(function (inp) {
        inp.addEventListener("input", function () { S.form[inp.getAttribute("data-f")] = inp.value; salvarRascunho(); });
        if (inp.getAttribute("data-f") === "cnpj") inp.addEventListener("blur", function () { inp.value = cnpjFmt(inp.value); });
      });
      raiz.querySelectorAll("[data-tg]").forEach(function (g) { g.querySelectorAll("button").forEach(function (b) { b.addEventListener("click", function () { S.form[g.getAttribute("data-tg")] = b.getAttribute("data-v"); g.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === b); }); salvarRascunho(); }); }); });
      var tt = function () { var t = raiz.querySelector("[data-total]"); if (t) t.textContent = H.brl(total()); };
      raiz.querySelectorAll("[data-lp]").forEach(function (inp) { inp.addEventListener("input", function () { S.form.linhasP[+inp.getAttribute("data-lp")][inp.getAttribute("data-k")] = inp.value; tt(); salvarRascunho(); }); });
      raiz.querySelectorAll("[data-ls]").forEach(function (inp) { inp.addEventListener("input", function () { S.form.linhasS[+inp.getAttribute("data-ls")][inp.getAttribute("data-k")] = inp.value; tt(); salvarRascunho(); }); });
      raiz.querySelectorAll("[data-tiralp]").forEach(function (b) { b.addEventListener("click", function () { S.form.linhasP.splice(+b.getAttribute("data-tiralp"), 1); desenhar(); }); });
      raiz.querySelectorAll("[data-tirals]").forEach(function (b) { b.addEventListener("click", function () { S.form.linhasS.splice(+b.getAttribute("data-tirals"), 1); desenhar(); }); });
    }
    function acao(a, b) {
      if (a === "voltar") return ir(S.passo === 1 || (modo !== "nova" && S.passo === (S.leitura ? 3 : 4)) ? 0 : S.passo === 4 && S.digitar ? 2 : S.passo === 4 && !S.job ? 2 : S.passo - 1);
      if (a === "recomecar") { limparRascunho(); recuperado = false; S = { passo: 1, frota: S.frota, itens: o.item ? [o.item] : [], os: o.os || "", arqs: [], numero: null, chave: null, job: null, ia: null, leitura: null, duvidas: [], digitar: false, form: { linhasP: [], linhasS: [] }, aviso: "", erro: "" }; return desenhar(); }
      if (a === "trocar") { if (campo) { limparRascunho(); return o.trocar && o.trocar(); } return escolherVeiculo(); }
      if (a === "digitar") { S.digitar = true; S.aviso = ""; return ir(4); }
      if (a === "enviar") return enviar(b);
      if (a === "manual") { S.aviso = "Preencha à mão. A leitura chega depois e o escritório confere."; return ir(4); }
      if (a === "ignorar") { S.usouLeitura = false; return ir(4); }
      if (a === "usar") { daLeitura(S.leitura); S.usouLeitura = true; S.aviso = ""; return ir(4); }
      if (a === "maisP") { S.form.linhasP.push({ desc: "", qtd: null, valor: null }); return desenhar(); }
      if (a === "maisS") { S.form.linhasS.push({ desc: "", valor: null }); return desenhar(); }
      if (a === "revisar") return revisar();
      if (a === "salvar") return salvar(b, null);
      if (a === "excluir") return excluir();
    }
    function enviar(b) {
      if (!S.arqs.length) return;
      if (campo && o.mandar && navigator.onLine === false) { S.aviso = "Sem internet: a foto fica guardada com o lançamento. Preencha à mão e salve; vai tudo junto quando o sinal voltar."; return ir(4); }
      b.disabled = true; b.textContent = "Enviando…";
      var corpo = campo ? { acao: "manutencao", rascunho: true, frota: S.frota, colaborador: o.colaborador ? o.colaborador() : "", itens_plano: S.itens, os_numero: S.os, arquivos: S.arqs.map(function (x) { return { nome: x.nome, dados: x.dados }; }) }
        : { acao: "rascunho", frota: S.frota, itens_plano: S.itens, os_numero: S.os, arquivos: S.arqs.map(function (x) { return { nome: x.nome, dados: x.dados }; }) };
      api(campo ? "/api/campo/frota" : "/api/gestao/frota", corpo).then(function (j) {
        S.numero = j.numero; S.chave = j.chave || null; S.job = j.job || null; S.desde = Date.now();
        S.arqs = S.arqs.map(function (x) { return { nome: x.nome, dados: /^data:image/.test(x.dados) && x.dados.length < 140000 ? x.dados : "", enviado: true }; });
        if (j.aviso) S.aviso = j.aviso;
        if (!S.job) { S.aviso = j.fila_cheia ? "A fila de leitura está cheia. Preencha à mão; a foto já está guardada." : "Preencha à mão; a foto já está guardada."; return ir(4); }
        ir(3);
      }).catch(function (e) {
        if (campo && o.mandar && !e.j) { S.aviso = "Não deu para enviar a foto agora. Preencha à mão e salve: a foto vai junto, mesmo que o sinal só volte depois."; return ir(4); }
        S.erro = e.message; desenhar();
      });
    }
    // espera a leitura do robô do PC (até 90 s); PC desligado, erro ou demora = preencher à mão na hora
    function acompanhar() {
      clearTimeout(timer);
      if (raiz.__hsNova !== vivo || S.passo !== 3 || S.leitura) return;
      var url = campo ? "/api/campo/frota?job=" + S.job + "&numero=" + encodeURIComponent(S.numero) + "&chave=" + encodeURIComponent(S.chave || "") : "/api/gestao/ia-fila?id=" + S.job;
      api(url).then(function (j) {
        if (raiz.__hsNova !== vivo || S.passo !== 3) return;
        var job = j.job || {}, visto = job.robo_visto_em || (j.robo && j.robo.visto_em);
        S.ia = job;
        if (job.status === "feito" && job.resultado) { S.leitura = job.resultado; S.duvidas = duvidasDe(S.leitura, V); return desenhar(); }
        if (job.status === "erro" || job.status === "cancelado") { S.aviso = "A leitura da nota não funcionou" + (job.erro ? " (" + job.erro + ")" : "") + ". Preencha à mão; o escritório confere."; return ir(4); }
        var parado = !visto || Date.now() - Date.parse(visto) > ROBO_PARADO_MS;
        if (parado && job.status === "pendente") { S.aviso = "O computador do escritório está desligado. A leitura chega depois; preencha à mão e o escritório confere."; return ir(4); }
        if (Date.now() - (S.desde || Date.now()) > ESPERA_MS) { S.aviso = "A leitura está demorando. Preencha à mão; o escritório confere quando ela chegar."; return ir(4); }
        timer = setTimeout(acompanhar, 3000);
      }).catch(function () {
        if (raiz.__hsNova !== vivo || S.passo !== 3) return;
        if (navigator.onLine === false || Date.now() - (S.desde || Date.now()) > ESPERA_MS) { S.aviso = "Sem internet para buscar a leitura. Preencha à mão; a foto já está com o escritório."; return ir(4); }
        timer = setTimeout(acompanhar, 5000);
      });
    }
    function revisar() {
      var f = S.form, falta = [];
      if (!f.data) falta.push("a data");
      if (!f.tipo) falta.push("o tipo (Preventiva ou Corretiva)");
      if (!String(f.item || "").trim()) falta.push("o item principal");
      if (f.nf && !f.doc_tipo) falta.push("o tipo de documento (nota fiscal, orçamento ou O.S.)");
      if (soDig(f.cnpj) && !cnpjOk(soDig(f.cnpj))) falta.push("um CNPJ válido (ou deixe vazio)");
      if (f.data && f.data > H.hoje()) falta.push("uma data que não seja no futuro");
      if (falta.length) { S.erro = "Falta " + falta.join(", ") + "."; return desenhar(); }
      S.erro = ""; ir(5);
    }
    function salvar(b, ligarA) {
      var c = corpoSalvar(), url = campo ? "/api/campo/frota" : "/api/gestao/frota";
      if (ligarA) c.ligar_a = ligarA;
      if (modo === "validar") c.acao = "validar";
      else if (modo === "editar") c.acao = "editar";
      else if (campo) { c.acao = S.numero ? "completar" : "manutencao"; if (S.numero) { c.numero = S.numero; c.chave = S.chave; } }
      else c.acao = S.numero ? "finalizar" : "nova";
      if (modo !== "nova" || (!campo && S.numero)) c.numero = S.numero;
      if (b) { b.disabled = true; }
      return (campo && modo === "nova" && o.mandar ? o.mandar(c, "Manutenção · frota " + S.frota) : api(url, c)).then(function (j) {
        S.fim = j; limparRascunho(); S.arqs = []; fim();
      }).catch(function (e) {
        if (b) b.disabled = false;
        var j = e.j || {};
        if (j.erro === "gemeo" && j.gemeos && j.gemeos.length) {
          var g = j.gemeos[0];
          H.dialogo({ titulo: "Parece que já foi lançada", texto: "Já existe manutenção parecida neste veículo (data próxima e mesma NF ou mesmo valor):",
            corpo: '<div class="fr-rd">' + j.gemeos.map(function (x) { return '<div class="rr"><span>' + esc(x.numero) + "</span><b>" + esc(H.data(x.data) + " · " + (x.oficina || "") + (x.nf ? " · nº " + x.nf : "")) + "</b></div>"; }).join("") + "</div>" +
              '<p class="fr-muted fr-small">Se for a mesma (lançada também na planilha), salve ligada a ela: as duas ficam juntas e não conta em dobro. Se for outra, volte e confira a data, a NF e o valor.</p>',
            botao: "É a mesma: salvar ligada", salvar: function (form, fechar) { fechar(); return salvar(null, g.numero); } });
          return;
        }
        S.erro = e.message; desenhar();
      });
    }
    function excluir() {
      H.dialogo({ titulo: "Excluir " + S.numero, texto: "A manutenção sai do histórico e do custo, mas continua guardada (exclusão com motivo).", perigo: true, botao: "Excluir",
        corpo: '<div class="fr-form"><label class="full">Motivo<textarea name="motivo" required placeholder="ex.: lançada em dobro"></textarea></label></div>',
        salvar: function (form, fechar) {
          var m = form.elements.motivo.value.trim(); if (!m) throw new Error("Escreva o motivo.");
          return api("/api/gestao/frota", { acao: "excluir_motivo", numero: S.numero, motivo: m }).then(function () { fechar(); S.fim = { numero: S.numero, excluida: true }; limparRascunho();
            raiz.innerHTML = '<div class="fr-m"><div class="fr-mbody"><div class="fr-done"><h2>Manutenção excluída</h2><p class="fr-muted">' + esc(S.numero) + " saiu do histórico. O motivo ficou registrado.</p></div></div><div class=\"fr-mfoot\" style=\"flex-direction:column\">" + (o.botoesFim ? o.botoesFim(S.fim, V) : "") + "</div></div>"; });
        } });
    }
  }

  window.HSNova = { abrir: abrir, duvidasDe: duvidasDe, prepararArquivo: prepararArquivo, numBR: numBR, cnpjOk: cnpjOk };
})();
