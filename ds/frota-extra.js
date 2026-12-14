// HS Gestão · Frota parte 6 (10/12): aba Abastecimento, cadastro de acessórios e linha de combustível nos Custos da ficha do veículo.
// Uso: <script src="/ds/frota-extra.js?v=1"></script> depois do frota.js. Liga nos ganchos que a ficha já chama (FrotaAbast, FrotaDocsExtra, FrotaCustosExtra).
(function () {
  "use strict";
  var H = window.HSF; if (!H) return;
  var I = H.I, esc = H.esc;
  var NM = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  function dec(n, c) { return n == null ? "—" : Number(n).toLocaleString("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c }); }
  var FONTE = { autorizacao: "autorização", rdo: "RDO", checklist: "checklist", manual: "corrigido" };
  function ehCanhoto(l) { return String(l.despesa_id || "").indexOf("CANHOTO-") === 0; }
  var ULT = {};   // 14/12: último combustível/posto/data digitados (para lançar o caderninho em sequência)

  /* ---------------- Abastecimento ---------------- */
  window.FrotaAbast = function (el, v) {
    var meses = 6, de = H.somaDias(H.hoje(), -183);
    function carregar(sync) {
      de = H.somaDias(H.hoje(), -Math.round(meses * 30.5));
      el.innerHTML = '<div class="hs-skel" style="height:160px"></div>';
      return H.api("/api/gestao/frota-abast?f=" + encodeURIComponent(v.frota) + "&de=" + de + "&sync=" + (sync || "1")).then(desenhar).catch(function (e) { el.innerHTML = H.erroHtml(e); });
    }
    function desenhar(j) {
      var R = j.resumo, L = j.linhas, NA = j.nomes_alerta || {};
      var aviso = j.sync && j.sync.ok === false ? '<div class="fr-note w" style="margin-bottom:12px">' + I("info") + "<div>" + esc(j.sync.msg || "Não deu para atualizar agora.") + "</div></div>" : "";
      var mx = Math.max.apply(null, j.por_mes.map(function (m) { return m.valor; }).concat([1]));
      var nAl = 0; L.forEach(function (l) { if (l.alertas.length && l.alertas.indexOf("excluida") < 0) nAl++; });
      el.innerHTML = aviso +
        '<div class="fr-acoes" style="margin-bottom:12px;align-items:center"><button class="btn sm" type="button" data-perfil id="abNovo">' + I("plus") + "Lançar canhoto</button>" +
          '<button class="btn ghost sm" type="button" id="abSync">' + I("refresh") + 'Atualizar agora</button>' +
          '<select id="abPer" aria-label="Período" style="width:auto">' + [[6, "Últimos 6 meses"], [12, "Últimos 12 meses"], [24, "Últimos 2 anos"], [60, "Últimos 5 anos"]].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === meses ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select>" +
          '<a class="btn ghost sm" href="/api/gestao/frota-abast?f=' + encodeURIComponent(v.frota) + "&de=" + de + '&formato=csv">' + I("dl") + "Excel</a>" +
          '<span class="fr-muted fr-small">Lido do Despesas ' + (j.ultima_sync ? "em " + esc(H.dataHora(j.ultima_sync)) : "(ainda não lido)") + "</span></div>" +
        '<div class="fr-split"><div class="fr-card"><span>Gasto com combustível</span><b>' + H.brl(R.valor) + '</b></div><div class="fr-card"><span>Litros</span><b>' + dec(R.litros, 1) + " L</b></div>" +
          '<div class="fr-card"><span>Preço médio</span><b>' + (R.preco_medio ? "R$ " + dec(R.preco_medio, 3) + "/L" : "—") + '</b></div><div class="fr-card"><span>Consumo médio</span><b>' + (R.kml_medio ? dec(R.kml_medio, 2) + " km/L" : "—") + "</b></div></div>" +
        (j.por_mes.length ? '<div class="fr-card pad" style="margin-bottom:14px"><h3>Gasto por mês</h3><div class="fr-bars" role="img" aria-label="Gasto com combustível por mês">' + j.por_mes.map(function (m) {
          return '<div class="b" title="' + NM[+m.mes.slice(5) - 1] + ": " + H.brl(m.valor) + " · " + dec(m.litros, 1) + " L" + (m.rs_km ? " · " + H.brl(m.rs_km) + "/km" : "") + '"><i style="height:' + (m.valor / mx * 88) + '%"></i><span>' + NM[+m.mes.slice(5) - 1] + "</span></div>";
        }).join("") + "</div></div>" : "") +
        (nAl ? '<div class="fr-note w" style="margin-bottom:12px">' + I("alert") + "<div>" + nAl + " abastecimento(s) com alerta. Frota, litros ou valor errados se corrigem <b>na despesa</b> (Gestão › Despesas); o km pode ser corrigido aqui.</div></div>" : "") +
        (L.length ? '<div class="fr-tw"><table class="fr-t"><thead><tr><th>Data</th><th>Combustível</th><th class="r">Litros</th><th class="r">Valor</th><th class="r">R$/L</th><th class="r">Km</th><th class="r">Km/L</th><th>Posto</th><th>Alertas</th></tr></thead><tbody>' +
          L.map(function (l) {
            var exc = l.alertas.indexOf("excluida") >= 0;
            var can = ehCanhoto(l);
            return "<tr" + (exc ? ' style="opacity:.55"' : "") + "><td>" + H.data(l.data) + (l.aut_numero ? '<br><span class="fr-muted fr-small">' + esc(l.aut_numero) + "</span>" : "") +
              (can ? '<br><span class="fr-tag">' + esc(l.nf || "Canhoto") + "</span>" + (exc ? "" : ' <button class="btn ghost sm" type="button" data-perfil data-exc="' + l.id + '" title="Excluir este canhoto">Excluir</button>') : "") + "</td><td>" + esc(l.combustivel) + '</td><td class="r fr-num">' + dec(l.litros, 2) +
              '</td><td class="r fr-num">' + H.brl(l.valor) + '</td><td class="r fr-num">' + dec(l.preco_litro, 3) + '</td><td class="r fr-num">' +
              (l.combustivel === "Arla 32" || exc ? (l.km != null ? H.n(l.km) : "—") : '<button class="btn ghost sm" type="button" data-perfil data-km="' + l.id + '" title="Corrigir o km">' + (l.km != null ? H.n(l.km) : "informar") + "</button>") +
              (l.km_fonte ? '<br><span class="fr-muted fr-small">' + esc(can && l.km_fonte === "manual" ? "canhoto" : FONTE[l.km_fonte] || l.km_fonte) + "</span>" : "") + '</td><td class="r fr-num">' + dec(l.kml, 2) + "</td><td>" + esc(l.posto || "—") + "</td><td>" +
              l.alertas.map(function (a) { return '<span class="fr-tag ' + (a === "consumo_fora" || a === "litros_acima_tanque" ? "d" : "w") + '">' + esc(NA[a] || a) + "</span>"; }).join(" ") + "</td></tr>";
          }).join("") + "</tbody></table></div>" : '<div class="fr-card pad fr-muted">Nenhum abastecimento deste veículo no período (Despesas ou canhoto).</div>') +
        '<p class="fr-rodape">Vem do cupom lançado no app Despesas (litros e valor) junto com a autorização de abastecimento (km). Abasteceu no posto pelo canhoto (sem cupom no app)? Use <b>Lançar canhoto</b>: o km do canhoto entra no último km e no consumo.' +
 ' Para abastecer: <a href="/autorizacao/">autorização</a> e depois o <a href="https://despesas.hsgestao.app/" target="_blank" rel="noopener">Despesas</a>.</p>';
      el.querySelector("#abSync").addEventListener("click", function () { carregar("forcar"); });
      el.querySelector("#abPer").addEventListener("change", function () { meses = Number(this.value) || 6; carregar("0"); });
      el.querySelector("#abNovo").addEventListener("click", function () { canhoto(j.combustiveis || ["Diesel S-10", "Diesel S-500", "Gasolina", "Etanol", "Arla 32"]); });
      Array.prototype.forEach.call(el.querySelectorAll("[data-exc]"), function (b) {
        b.addEventListener("click", function () {
          var l = L.filter(function (x) { return String(x.id) === b.getAttribute("data-exc"); })[0];
          H.dialogo({ titulo: "Excluir canhoto", texto: H.data(l.data) + " · " + esc(l.combustivel) + " · " + dec(l.litros, 2) + " L" + (l.km ? " · km " + H.n(l.km) : "") + ". Ele sai das contas, mas fica registrado no histórico.",
            botao: "Excluir", perigo: true, salvar: function (f, fechar) { return H.api("/api/gestao/frota-abast", { acao: "excluir_canhoto", id: l.id }).then(function () { fechar(); return carregar("0"); }); } });
        });
      });
      Array.prototype.forEach.call(el.querySelectorAll("[data-km]"), function (b) {
        b.addEventListener("click", function () {
          var l = L.filter(function (x) { return String(x.id) === b.getAttribute("data-km"); })[0];
          H.dialogo({ titulo: "Km do abastecimento", texto: H.data(l.data) + " · " + esc(l.combustivel) + " · " + dec(l.litros, 2) + " L",
            corpo: '<div class="fr-form"><label class="full">Km no hodômetro<input name="km" inputmode="numeric" value="' + (l.km != null ? l.km : "") + '"></label></div><p class="fr-rodape">Deixe vazio para tirar o km. A sincronização não troca um km corrigido aqui.</p>',
            salvar: function (f, fechar) { return H.api("/api/gestao/frota-abast", { acao: "km", id: l.id, km: H.valores(f).km }).then(function () { fechar(); return carregar("0"); }); } });
        });
      });
    }
    // canhoto: abastecimento no posto "no manual" (sem cupom no Despesas). O km é o principal.
    function canhoto(COMB) {
      var ini = ULT[v.frota] || {}, cv = String(v.combustivel || "");
      var comb = ini.combustivel || (/diesel/i.test(cv) ? "Diesel S-10" : /etanol|lcool/i.test(cv) ? "Etanol" : /gasolina|flex/i.test(cv) ? "Gasolina" : "");
      var d = H.dialogo({ titulo: "Lançar canhoto de abastecimento", texto: "Frota " + esc(v.frota) + " · " + esc(H.nome(v)) + (v.km_atual != null ? " · último km " + H.n(v.km_atual) : ""), botao: "Salvar canhoto",
        corpo: '<div class="fr-form">' +
          '<label>Data<input name="data" type="date" required max="' + H.hoje() + '" value="' + esc(ini.data || "") + '"></label>' +
          '<label>Combustível<select name="combustivel" required><option value="">Escolha…</option>' + COMB.map(function (c) { return "<option" + (c === comb ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") + "</select></label>" +
          '<label>Litros<input name="litros" inputmode="decimal" required placeholder="ex.: 120,5"></label>' +
          '<label>Km no hodômetro<input name="km" inputmode="numeric" placeholder="ex.: 205.300"></label>' +
          '<label>Valor (R$, se tiver)<input name="valor" inputmode="decimal" placeholder="opcional"></label>' +
          '<label>Nº do canhoto<input name="canhoto" maxlength="40" placeholder="opcional"></label>' +
          '<label class="full">Posto<input name="posto" maxlength="120" value="' + esc(ini.posto || "") + '" placeholder="nome do posto"></label>' +
          '<label class="full">Observação<input name="obs" maxlength="200" placeholder="opcional (motorista, obra...)"></label>' +
          '<label class="fr-check full" style="flex-direction:row"><input type="checkbox" name="outro"' + (ini.outro === false ? "" : " checked") + '><span class="grow">Lançar outro canhoto em seguida (caderninho)</span></label>' +
          '<input type="hidden" name="confirmar" value=""></div>' +
          '<p class="fr-rodape">O km é o mais importante: entra no último km do veículo e no consumo (km/l). O valor aqui é só informativo; o custo chega pela nota do posto.</p>',
        salvar: function (f, fechar) {
          var x = H.valores(f);
          var corpo = { acao: "canhoto", frota: v.frota, data: x.data, combustivel: x.combustivel, litros: x.litros, km: x.km, valor: x.valor, canhoto: x.canhoto, posto: x.posto, obs: x.obs, confirmar: x.confirmar === "1" };
          return H.api("/api/gestao/frota-abast", corpo).then(function () {
            ULT[v.frota] = { data: x.data, combustivel: x.combustivel, posto: x.posto, outro: !!x.outro };
            fechar();
            return carregar("0").then(function () { if (x.outro) canhoto(COMB); });
          }).catch(function (e) {
            if (e.j && e.j.erro === "duplicado") { f.elements.confirmar.value = "1"; var b = f.querySelector('[data-x="ok"]'); if (b) b.textContent = "Lançar mesmo assim"; }
            throw e;
          });
        } });
      setTimeout(function () { var c = document.querySelector("dialog.fr-dlg [name=" + (ini.data ? "litros" : "data") + "]"); if (c) c.focus(); }, 50);
    }
    carregar("1");
  };

  /* ---------------- Acessórios (aba Documentos) ---------------- */
  var TIPOS = ["Cinta", "Manilha", "Gancho", "Cabo de aço", "Corrente", "Extintor", "Linha de vida", "Calço", "Cone/sinalização", "Outro"], SIT = ["Apto", "Reprovado", "Fora de uso"];
  function sel(nome, lista, atual, vazio) {
    return '<select name="' + nome + '">' + (vazio ? '<option value="">' + esc(vazio) + "</option>" : "") + lista.map(function (o) { var val = Array.isArray(o) ? o[0] : o, t = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(val) + '"' + (String(val) === String(atual == null ? "" : atual) ? " selected" : "") + ">" + esc(t) + "</option>"; }).join("") + "</select>";
  }
  function fld(rot, html, larga) { return "<label" + (larga ? ' class="full"' : "") + ">" + esc(rot) + html + "</label>"; }
  function inp(nome, val, tipo) { return '<input name="' + nome + '" type="' + (tipo || "text") + '" value="' + esc(val == null ? "" : val) + '">'; }
  function formAces(v, a, recarregar) {
    a = a || {};
    var laudos = (v.documentos || []).map(function (d) { return [d.id, d.documento + (d.numero ? " nº " + d.numero : "") + (d.vencimento ? " · vence " + H.data(d.vencimento) : "")]; });
    var dlg = H.dialogo({ titulo: a.id ? [a.tipo, a.identificacao].filter(Boolean).join(" ") + " · " + v.frota : "Novo acessório · " + v.frota,
      corpo: '<div class="fr-form">' +
        fld("Tipo", sel("tipo", TIPOS, a.tipo, "Escolha…")) + fld("Identificação / nº de série", inp("identificacao", a.identificacao)) +
        fld("Capacidade (CMT)", inp("capacidade", a.capacidade)) + fld("Medida", inp("medida", a.medida)) + fld("Fabricante", inp("fabricante", a.fabricante)) +
        fld("Situação", sel("situacao", SIT, a.situacao || "Apto")) + fld("Inspeção em", inp("inspecao_em", a.inspecao_em, "date")) + fld("Validade", inp("validade", a.validade, "date")) +
        fld("Laudo / certificado que cobre", sel("laudo_doc_id", laudos, a.laudo_doc_id, "Nenhum"), true) + fld("Observação", '<textarea name="obs" rows="2">' + esc(a.obs || "") + "</textarea>", true) + "</div>" +
        (a.id ? '<p style="margin:10px 0 0"><button type="button" class="btn ghost sm" id="acDes">' + I("x") + "Tirar da lista (não usa mais)</button></p>" : ""),
      salvar: function (f, fechar) {
        var c = H.valores(f); c.acao = "salvar"; c.frota = v.frota; if (a.id) c.id = a.id;
        if (!c.tipo) return Promise.reject(new Error("Escolha o tipo."));
        return H.api("/api/gestao/frota-acessorios", c).then(function () { fechar(); return recarregar(); });
      } });
    var bd = dlg.querySelector("#acDes");
    if (bd) bd.addEventListener("click", function () {
      if (!confirm("Tirar " + (a.tipo || "o acessório") + " " + (a.identificacao || "") + " da lista? O histórico fica guardado.")) return;
      H.api("/api/gestao/frota-acessorios", { acao: "desativar", id: a.id }).then(function () { try { dlg.close(); } catch (e) {} dlg.remove(); return recarregar(); })
        .catch(function (e) { dlg.querySelector(".erro").textContent = e.message; });
    });
  }
  window.FrotaDocsExtra = function (el, v, recarregar) {
    if (!H.PRONTO.acessorios) return;
    var b = el.querySelector("#btAces"); if (b) b.addEventListener("click", function () { formAces(v, null, recarregar); });
    Array.prototype.forEach.call(el.querySelectorAll("tr[data-aces]"), function (tr) {
      tr.style.cursor = "pointer"; tr.tabIndex = 0;
      var abre = function () { var a = v.acessorios.filter(function (x) { return String(x.id) === tr.getAttribute("data-aces"); })[0]; if (a) formAces(v, a, recarregar); };
      tr.addEventListener("click", abre); tr.addEventListener("keydown", function (e) { if (e.key === "Enter") abre(); });
    });
  };

  /* ---------------- Quadro "Combustível no período" (Painel e Indicadores) ---------------- */
  // el: onde desenhar; o: { de, ate, frotas: {"064":1,...} | null (frota toda) }. Uma leitura por período (cache); filtra as frotas na tela.
  var CACHE_C = {};
  H.quadroCombustivel = function (el, o) {
    if (!el || !H.PRONTO.abast) return;
    var k = o.de + "|" + o.ate;
    el.innerHTML = '<div class="fr-card pad"><h3>' + I("fuel") + 'Combustível no período</h3><div class="hs-skel" style="height:90px"></div></div>';
    (CACHE_C[k] = CACHE_C[k] || H.api("/api/gestao/frota-abast?sync=1&de=" + o.de + "&ate=" + o.ate)).then(function (j) {
      var L = j.linhas.filter(function (l) { return l.alertas.indexOf("excluida") < 0 && (!o.frotas || !l.frota || o.frotas[l.frota]); });
      var t = L.reduce(function (s, l) { s.v += Number(l.valor) || 0; s.l += Number(l.litros) || 0; return s; }, { v: 0, l: 0 });
      var K = L.filter(function (l) { return l.kml != null; }), kml = K.length ? K.reduce(function (s, l) { return s + l.kml; }, 0) / K.length : null;
      var fora = L.filter(function (l) { return l.alertas.indexOf("consumo_fora") >= 0 || l.alertas.indexOf("litros_acima_tanque") >= 0; });
      var semF = L.filter(function (l) { return !l.frota; }).length;
      var porV = {}; fora.forEach(function (l) { (porV[l.frota] = porV[l.frota] || []).push(l); });
      el.innerHTML = '<div class="fr-card pad"><h3 style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' + I("fuel") + 'Combustível no período<span style="flex:1"></span>' +
          '<a class="xl" style="font-size:12px;font-weight:500" href="/api/gestao/frota-abast?de=' + o.de + "&ate=" + o.ate + '&formato=csv">' + I("dl") + "Excel</a></h3>" +
        '<div class="fr-split"><div class="fr-card"><span>Gasto</span><b>' + H.brl(t.v) + '</b></div><div class="fr-card"><span>Litros</span><b>' + dec(t.l, 0) + " L</b></div>" +
          '<div class="fr-card"><span>Consumo médio</span><b>' + (kml ? dec(kml, 2) + " km/L" : "—") + "</b></div></div>" +
        '<h4 style="margin:4px 0 8px;font-size:14px">Consumo fora do padrão</h4>' +
        (fora.length ? '<div class="fr-list">' + Object.keys(porV).slice(0, 6).map(function (f) {
          var x = porV[f];
          return '<a class="fr-li" href="' + H.urlFicha(f, "abast") + '"><span class="fr-dot warn"></span><div class="grow"><b>' + esc(f + (x[0].veiculo ? " · " + x[0].veiculo : "")) + "</b><span>" +
            esc(x.map(function (l) { return H.data(l.data) + ": " + (l.alertas.indexOf("consumo_fora") >= 0 ? (l.kml != null ? dec(l.kml, 2) + " km/L" : "consumo") : dec(l.litros, 0) + " L, acima do tanque"); }).join(" · ")) + "</span></div></a>";
        }).join("") + "</div>" : '<div class="fr-vazio">Nenhum abastecimento fora do padrão.</div>') +
        (semF ? '<div class="fr-note w" style="margin-top:10px">' + I("alert") + "<div>" + semF + " despesa(s) de combustível <b>sem frota</b>: corrija na tela Despesas.</div></div>" : "") +
        '<p class="fr-rodape">Cupons do app Despesas ligados à autorização de abastecimento' + (j.ultima_sync ? " · lido em " + esc(H.dataHora(j.ultima_sync)) : "") + ".</p></div>";
    }).catch(function (e) { delete CACHE_C[k]; el.innerHTML = '<div class="fr-card pad"><h3>' + I("fuel") + "Combustível no período</h3>" + H.erroHtml(e) + "</div>"; });
  };

  /* ---------------- Custos: combustível em linha separada ---------------- */
  window.FrotaCustosExtra = function (el, v) {
    if (!H.PRONTO.abast) return;
    H.api("/api/gestao/frota-abast?f=" + encodeURIComponent(v.frota) + "&de=" + H.somaDias(H.hoje(), -365)).then(function (j) {
      var sp = el.querySelector(".fr-split"); if (!sp) return;
      var man = 0; try { man = Number(String(sp.querySelector(".fr-card b").textContent).replace(/[^\d,]/g, "").replace(",", ".")) || 0; } catch (e) {}
      var d = document.createElement("div"); d.className = "fr-split";
      d.innerHTML = '<div class="fr-card"><span>Combustível · 12 meses</span><b>' + H.brl(j.resumo.valor) + '</b></div><div class="fr-card"><span>Manutenção + combustível</span><b>' + H.brl(man + j.resumo.valor) + "</b></div>" +
        '<div class="fr-card"><span>Consumo médio</span><b>' + (j.resumo.kml_medio ? dec(j.resumo.kml_medio, 2) + " km/L" : "—") + "</b></div>";
      sp.parentNode.insertBefore(d, sp.nextSibling);
      var r = el.querySelector(".fr-rodape"); if (r) r.textContent = "Manutenção (planilha + app) e combustível (cupons do Despesas) em linhas separadas. Orçamento fica como estimado. O custo total oficial continua no Power BI.";
    }).catch(function () {});
  };
})();
