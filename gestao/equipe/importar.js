// HS Gestão · Documentos da equipe: ler planilha, foto ou PDF com o Claude (fila de IA, receita ler_docs_equipe) e CONFERIR antes de gravar.
// Nada entra no controle sem o botão "Gravar" da conferência. Célula vazia no arquivo nunca apaga uma data que já existe.
(function () {
  "use strict";
  var H = HSF, EQ = window.EQ, esc = H.esc, norm = EQ.norm, FILA = "/api/gestao/ia-fila", MAX = 1380000, avisoBox = document.getElementById("avisoIa"), vig = {}, visto = {};
  var MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv" };

  /* ---------- arquivos ---------- */
  function b64(blob, mime) { return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok("data:" + mime + ";base64," + String(r.result).split(",")[1]); }; r.onerror = function () { no(new Error("Não consegui abrir o arquivo.")); }; r.readAsDataURL(blob); }); }
  function reduzir(f) {
    return new Promise(function (ok, no) {
      var u = URL.createObjectURL(f), im = new Image();
      im.onload = function () {
        var lado = 2600, q = 0.88, s; do { var k = Math.min(1, lado / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas"); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); var x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); s = c.toDataURL("image/jpeg", q); if (q > 0.7) q -= 0.09; else lado -= 300; } while (s.length > MAX && lado > 1100);
        URL.revokeObjectURL(u); s.length > MAX ? no(new Error("A imagem ficou grande demais. Mande um recorte da tabela.")) : ok(s);
      };
      im.onerror = function () { URL.revokeObjectURL(u); no(new Error("Não consegui abrir “" + f.name + "”. Mande em JPG, PNG ou PDF.")); }; im.src = u;
    });
  }
  function preparar(f) {
    var ext = (/\.(\w+)$/.exec(f.name || "") || [])[1]; ext = (ext || (f.type || "").split("/")[1] || "").toLowerCase(); var m = MIME[ext];
    if (/^xls[mb]?$/.test(ext)) return Promise.reject(new Error("Salve a planilha como .xlsx (Arquivo, Salvar como) e anexe de novo."));
    if (!m && !/^image\//.test(f.type)) return Promise.reject(new Error("“" + f.name + "”: use planilha .xlsx ou .csv, foto, print ou PDF."));
    if (m && f.size * 4 / 3 < MAX - 200) return b64(f, m).then(function (d) { return { nome: f.name || "imagem." + ext, dados: d }; });
    if (!m || /^image/.test(m)) return reduzir(f).then(function (d) { return { nome: (f.name || "imagem").replace(/\.\w+$/, "") + ".jpg", dados: d }; });
    return Promise.reject(new Error("“" + f.name + "” é grande demais (máximo 1 MB). Na planilha, deixe só a aba dos documentos; no PDF, mande um print da tabela."));
  }

  /* ---------- pedir a leitura ---------- */
  function abrir() {
    if (!EQ.D) return; var fs = [], dl = EQ.dialogo({ titulo: "Ler planilha ou foto", texto: "Mande a planilha do cliente, um print, uma foto ou um PDF. O Claude lê e você confere tudo antes de gravar.", botao: "Ler com o Claude",
      corpo: '<div class="eq-form"><label class="campo">De qual cliente?<select name="cli"><option value="">Escolha</option>' + EQ.D.clientes.map(function (c) { return '<option value="' + c.id + '"' + (c.id === EQ.F.c ? " selected" : "") + ">" + esc(c.nome + (c.obra ? " · " + c.obra : "")) + "</option>"; }).join("") + '<option value="novo">Cliente novo</option></select></label><div class="duas" id="iaNovo" hidden><label class="campo">Nome do cliente<input name="nome" maxlength="60"></label><label class="campo">Obra ou unidade<input name="obra" maxlength="80"></label></div>' +
        '<label class="eq-solta" id="iaSolta"><b>Escolher arquivos</b><br>ou arraste aqui, ou cole o print com Ctrl+V<br><small>.xlsx, .csv, foto, print ou PDF. Até 3 arquivos.</small><input type="file" id="iaArq" multiple hidden accept=".xlsx,.csv,.pdf,image/*"></label><div id="iaLista"></div></div>',
      salvar: function (f, fechar) {
        var v = H.valores(f), novo = v.cli === "novo"; if (!v.cli) throw new Error("Escolha o cliente."); if (novo && !v.nome.trim()) throw new Error("Escreva o nome do cliente novo."); if (!fs.length) throw new Error("Anexe pelo menos um arquivo.");
        var igual = novo && EQ.D.clientes.filter(function (c) { return norm(c.nome + " " + (c.obra || "")) === norm(v.nome + " " + v.obra); })[0]; if (igual) throw new Error("Esse cliente já existe. Escolha na lista.");
        var c = novo ? null : EQ.X.c[+v.cli];
        return Promise.all(fs.map(preparar)).then(function (a) {
          return H.api(FILA, { acao: "criar", receita: "ler_docs_equipe", ref: "DOCS-EQUIPE", arquivos: a, entrada: { cliente: c ? c.nome : v.nome.trim(), cliente_id: c ? c.id : 0, obra: novo ? v.obra.trim() : "", docs: c ? EQ.X.dc[c.id].map(function (d) { return d.nome; }).filter(function (n) { return norm(n) !== "integracao"; }) : [], arquivo: a.map(function (x) { return x.nome; }).join(", ").slice(0, 120) } });
        }).then(function (r) { fechar(); vig[r.id] = Date.now(); olhar(); });
      } });
    var solta = dl.querySelector("#iaSolta"), inp = dl.querySelector("#iaArq"), lista = dl.querySelector("#iaLista"), sel = dl.querySelector('[name="cli"]');
    function nov() { dl.querySelector("#iaNovo").hidden = sel.value !== "novo"; } sel.addEventListener("change", nov);
    function por(L) { Array.prototype.forEach.call(L, function (f) { if (fs.length < 3) fs.push(f); }); pinta(); }
    function pinta() { lista.innerHTML = fs.map(function (f, i) { return '<div class="eq-doc">' + H.I("file") + "<span>" + esc(f.name || "print colado") + '</span><button type="button" class="eq-ib" data-i="' + i + '" aria-label="Tirar arquivo">' + H.I("x") + "</button></div>"; }).join(""); }
    inp.addEventListener("change", function () { por(inp.files); inp.value = ""; });
    lista.addEventListener("click", function (e) { var b = e.target.closest("[data-i]"); if (b) { fs.splice(+b.getAttribute("data-i"), 1); pinta(); } });
    ["dragover", "dragleave", "drop"].forEach(function (n) { solta.addEventListener(n, function (e) { e.preventDefault(); solta.classList.toggle("on", n === "dragover"); if (n === "drop") por(e.dataTransfer.files); }); });
    dl.addEventListener("paste", function (e) { var L = e.clipboardData && e.clipboardData.files; if (L && L.length) { e.preventDefault(); por(L); } });
  }
  EQ.abrirIa = abrir;

  /* ---------- acompanhar: o aviso no alto da tela sobrevive a fechar e abrir a página ---------- */
  var tempo = 0;
  function olhar() {
    clearTimeout(tempo);
    return H.api(FILA + "?receita=ler_docs_equipe&limite=5").then(function (j) {
      var L = j.jobs.filter(function (x) { return x.pedido_por === j.quem && x.status !== "cancelado"; }), corre = false;
      avisoBox.innerHTML = L.map(function (x) {
        var e = x.entrada || {}, n = "<b>" + esc(e.cliente || "") + "</b>" + (e.arquivo ? " (" + esc(e.arquivo) + ")" : ""), b = function (a, t, c) { return ' <button type="button" class="btn sm ' + (c || "ghost") + '" data-ia="' + a + '" data-id="' + x.id + '">' + t + "</button>"; };
        if (x.status === "feito" && x.resultado) return '<div class="fr-note" style="margin-bottom:12px">' + H.I("spark") + '<div style="flex:1">Leitura pronta: ' + n + ". " + esc(x.resumo || "") + ". Ainda não foi gravada.<div class=\"fr-acoes\" style=\"margin-top:8px\">" + b("ver", "Conferir", "ia") + b("sair", "Descartar") + "</div></div></div>";
        if (x.status === "erro") return '<div class="fr-note d" style="margin-bottom:12px">' + H.I("alert") + '<div style="flex:1">Não deu para ler ' + n + ": " + esc(x.erro || "erro") + '<div class="fr-acoes" style="margin-top:8px">' + b("rep", "Tentar de novo") + b("sair", "Descartar") + "</div></div></div>";
        corre = true; var ult = Math.max(Date.parse(j.robo.visto_em || 0) || 0, Date.parse(j.robo.visto_guardiao || 0) || 0), fora = !ult || Date.now() - ult > 20 * 60000;
        return '<div class="fr-note' + (fora ? " w" : "") + '" style="margin-bottom:12px" role="status">' + H.I("clock") + '<div style="flex:1">' + (x.status === "processando" ? "O Claude está lendo " : "Na fila para ler ") + n + ". " + (fora ? "O computador do escritório está sem contato: a leitura começa quando ele ligar." : "Leva de 1 a 8 minutos. Pode continuar usando o app.") + '<div class="fr-acoes" style="margin-top:8px">' + b("canc", "Cancelar") + "</div></div></div>";
      }).join("");
      L.forEach(function (x) { if (x.status === "feito" && x.resultado && vig[x.id] && !visto[x.id] && !document.querySelector("dialog[open]")) { visto[x.id] = 1; conferir(x); } });
      olhar.jobs = L; if (corre) tempo = setTimeout(olhar, 6000);
    }).catch(function () { tempo = setTimeout(olhar, 20000); });
  }
  avisoBox.addEventListener("click", function (e) {
    var b = e.target.closest("[data-ia]"); if (!b) return; var id = +b.getAttribute("data-id"), a = b.getAttribute("data-ia"), j = (olhar.jobs || []).filter(function (x) { return x.id === id; })[0];
    if (a === "ver") return conferir(j); if (a === "sair" && !confirm("Descartar esta leitura? Nada foi gravado.")) return;
    b.disabled = true; H.api(FILA, { acao: a === "canc" ? "cancelar" : "dispensar", id: id }).then(function () { }).catch(function (x) { if (a === "sair") throw x; }).then(olhar).catch(function (x) { alert(x.message); b.disabled = false; });
    if (a === "rep") H.api(FILA, { acao: "repetir", id: id }).then(function (r) { vig[r.id] = 1; olhar(); }).catch(function (x) { alert(x.message); });
  });

  /* ---------- nomes parecidos ---------- */
  function dist(a, b) { var p = [], i, j; for (j = 0; j <= b.length; j++) p[j] = j; for (i = 1; i <= a.length; i++) { var d = p[0]; p[0] = i; for (j = 1; j <= b.length; j++) { var t = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, d + (a[i - 1] === b[j - 1] ? 0 : 1)); d = t; } } return p[b.length]; }
  function partes(s) { return norm(s).split(" ").filter(function (x) { return x && !/^(da|de|do|das|dos|e)$/.test(x); }); }
  function parecido(a, b) {
    var x = partes(a), y = partes(b); if (!x.length || !y.length) return false; if (dist(x.join(" "), y.join(" ")) <= 2) return true;
    var c = x.length <= y.length ? x : y, l = c === x ? y : x; return dist(c[0], l[0]) <= 1 && c.every(function (k) { return l.some(function (m) { return k.length === 1 ? m[0] === k : dist(k, m) <= (k.length > 5 ? 1 : 0); }); });
  }
  function achar(nome) {
    var k = norm(nome), P = EQ.D.pessoas, e = P.filter(function (p) { return norm(p.nome) === k || p.apelidos.some(function (a) { return norm(a) === k; }); })[0];
    return e ? { id: e.id, sug: [] } : { id: 0, sug: P.filter(function (p) { return parecido(nome, p.nome) || p.apelidos.some(function (a) { return parecido(nome, a); }); }) };
  }
  EQ.achar = achar;
  function iso(v) {   // dd/mm/aaaa -> aaaa-mm-dd; "NA"; ""; null = não entendi
    v = String(v || "").trim(); if (!v || v === "-" || v === "—") return ""; if (/^n\s*\/?\s*a$/i.test(v)) return "NA";
    var m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})$/.exec(v); if (!m) return null; var a = +m[3] < 100 ? 2000 + +m[3] : +m[3], s = a + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2), d = new Date(s + "T12:00:00Z");
    return isFinite(d) && d.toISOString().slice(0, 10) === s && a > 2000 && a < 2100 ? s : null;
  }

  /* ---------- conferência ---------- */
  function conferir(job) {
    var R = job.resultado, D = EQ.D, X = EQ.X, e = job.entrada || {}, C = X.c[e.cliente_id] || null, meus = C ? X.dc[C.id] : [], soMuda = false;
    if (!C && e.cliente_id) { alert("O cliente desta leitura foi arquivado. Cadastre de novo e refaça a leitura."); return; }
    if (!C) { C = D.clientes.filter(function (c) { return norm(c.nome + " " + (c.obra || "")) === norm(e.cliente + " " + (e.obra || "")); })[0] || null; meus = C ? X.dc[C.id] : []; }
    // "Data Integração" do portal: é o dia em que foi feita; vira o documento Integração, com vencimento 1 ano depois
    var ehI = R.colunas.map(function (c) { return /integracao/.test(norm(c.nome)) && !/venc|valid/.test(norm(c.nome)); }), temI = R.linhas.some(function (l) { return l.integracao; });
    if (!temI && ehI.indexOf(true) >= 0) { var ki = ehI.indexOf(true); R = { avisos: R.avisos, colunas: R.colunas.filter(function (_, i) { return i !== ki; }), linhas: R.linhas.map(function (l) { var n = Object.assign({}, l); n.integracao = l.valores[ki] === "NA" ? "" : l.valores[ki]; n.valores = l.valores.filter(function (_, i) { return i !== ki; }); return n; }) }; temI = R.linhas.some(function (l) { return l.integracao; }); }
    var usados = {}, cols = R.colunas.map(function (c) {
      var d = meus.filter(function (m) { return !usados[m.id] && (norm(m.nome) === norm(c.equivale || "") || norm(m.nome) === norm(c.nome)); })[0]; if (d) usados[d.id] = 1;
      var o = D.docs.filter(function (m) { return m.tipo && (norm(m.nome) === norm(c.nome) || norm(m.tipo) === norm(c.nome)); })[0];
      return { v: d ? String(d.id) : "novo", nome: c.nome, tipo: o ? o.tipo : "", lido: c.nome };
    });
    var jaI = meus.filter(function (m) { return norm(m.nome) === "integracao"; })[0];
    if (temI && !cols.some(function (c) { return c.v === "novo" ? norm(c.nome) === "integracao" : jaI && c.v === String(jaI.id); })) { cols.unshift({ v: jaI ? String(jaI.id) : "novo", nome: "Integração", tipo: "", lido: "Data da integração", integ: 1 }); R = { avisos: R.avisos, colunas: R.colunas, linhas: R.linhas.map(function (l) { var n = Object.assign({}, l); n.valores = [l.integracao || ""].concat(l.valores); return n; }) }; }
    var lin = R.linhas.map(function (l) { var a = achar(l.nome); return { l: l, p: a.id ? String(a.id) : a.sug.length ? "?" : "novo", sug: a.sug, nome: l.nome, vals: cols.map(function (_, i) { return l.valores[i] || ""; }) }; });
    var dl = EQ.dialogo({ titulo: "Conferir antes de gravar", texto: "Lido de <b>" + esc(e.arquivo || "arquivo") + "</b> para <b>" + esc(C ? C.nome + (C.obra ? " · " + C.obra : "") : e.cliente + (e.obra ? " · " + e.obra : "") + " (cliente novo)") + "</b>. Compare com o arquivo e corrija o que precisar.", botao: "Gravar", corpo: '<div id="cf"></div>', salvar: gravar });
    dl.classList.add("eq-xl"); var cf = dl.querySelector("#cf");
    function atual(p, c) { var x = /^\d+$/.test(p) && /^\d+$/.test(c.v) ? X.x[p + "|" + c.v] : null; return !x ? "" : x.na ? "NA" : x.vencimento || ""; }
    function estado(l, i) {
      var v = iso(l.vals[i]), a = atual(l.p, cols[i]), I = cols[i].integ; if (I && v === "NA") v = ""; if (v === null || (I && v > D.hoje)) return { c: "volta", t: "data inválida", ruim: 1 }; if (!v) return { c: "", t: a ? "fica " + (a === "NA" ? "N/A" : EQ.br(a)) : "" };
      if (I) v = EQ.umAno(v); var ve = I ? "vence " + EQ.br(v) + ", " : ""; if (v === a) return { c: "", t: ve + "igual" }; if (!a) return { c: "novo", t: ve + "novo", mud: 1 };
      return { c: v !== "NA" && a !== "NA" && v < a ? "volta" : "muda", t: (v !== "NA" && a !== "NA" && v < a ? ve + "MAIS ANTIGA que " : ve + "hoje ") + (a === "NA" ? "N/A" : EQ.br(a)), mud: 1, volta: v !== "NA" && a !== "NA" && v < a };
    }
    function conta() {
      var o = { novo: 0, muda: 0, volta: 0, igual: 0, ruim: 0, duv: 0 }; lin.forEach(function (l) { if (l.p === "?") o.duv++; if (l.p === "fora") return; cols.forEach(function (c, i) { if (c.v === "fora") return; var s = estado(l, i); if (s.ruim) o.ruim++; else if (s.volta) o.volta++; else if (s.c === "novo") o.novo++; else if (s.c === "muda") o.muda++; else if (/igual$/.test(s.t)) o.igual++; }); }); return o;
    }
    function resumo() {
      var o = conta(); return '<div class="fr-tags" style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px">' + H.badge(EQ.pl(lin.filter(function (l) { return l.p !== "fora"; }).length, "colaborador", "colaboradores"), "s-neutral") + H.badge(EQ.pl(o.novo, "data nova", "datas novas"), "s-ok") + H.badge(o.muda + " mudam", "s-warn") + H.badge(o.igual + " iguais", "s-neutral") + (o.volta ? H.badge(o.volta + " mais antigas que as de hoje", "s-danger") : "") + (o.ruim ? H.badge(EQ.pl(o.ruim, "data inválida", "datas inválidas"), "s-danger") : "") + (o.duv ? H.badge(EQ.pl(o.duv, "nome para confirmar", "nomes para confirmar"), "s-danger") : "") + "</div>";
    }
    function op(v, t, s) { return '<option value="' + v + '"' + (String(s) === String(v) ? " selected" : "") + ">" + esc(t) + "</option>"; }
    function pintar() {
      var cx = cf.querySelector(".eq-cf"), sx = cx ? cx.scrollLeft : 0, sy = cx ? cx.scrollTop : 0;
      cf.innerHTML = '<div id="cfR">' + resumo() + "</div>" + (R.avisos && R.avisos.length ? '<div class="fr-note w" style="margin-bottom:10px">' + H.I("alert") + "<div><b>Confira com atenção:</b><br>" + R.avisos.map(esc).join("<br>") + "</div></div>" : "") +
        '<label class="op" style="display:flex;gap:8px;align-items:center;margin-bottom:8px;font-size:14px"><input type="checkbox" id="cfS"' + (soMuda ? " checked" : "") + '> Mostrar só colaboradores com mudança</label><div class="eq-cf"><table><thead><tr><th class="p">Colaborador</th>' + cols.map(function (c, i) {
          return '<th><span class="fr-muted">' + esc(c.lido) + '</span><select data-c="' + i + '" aria-label="Documento da coluna ' + esc(c.lido) + '">' + (c.integ ? op(jaI ? jaI.id : "novo", "Integração (vale 1 ano)", c.v) : meus.map(function (m) { return op(m.id, m.nome, c.v); }).join("") + op("novo", "Criar documento novo", c.v)) + op("fora", "Não gravar esta coluna", c.v) + "</select>" + (c.v === "novo" && !c.integ ? '<input data-cn="' + i + '" maxlength="80" aria-label="Nome do documento novo" value="' + esc(c.nome) + '"><input data-ct="' + i + '" maxlength="60" list="eqT2" aria-label="Mesmo documento que" placeholder="igual a (opcional)" value="' + esc(c.tipo) + '">' : "") + "</th>"; }).join("") + "</tr></thead><tbody>" + lin.map(function (l, n) {
          var E = cols.map(function (c, i) { return c.v === "fora" || l.p === "fora" ? { c: "", t: "", off: 1 } : estado(l, i); }); if (soMuda && l.p !== "?" && !E.some(function (s) { return s.mud || s.ruim; })) return "";
          return '<tr><td class="p"><b>' + esc(l.nome) + "</b><small>" + esc([l.l.funcao, l.l.empresa].filter(Boolean).join(" · ")) + '</small><select data-p="' + n + '" aria-label="Quem é ' + esc(l.nome) + '"' + (l.p === "?" ? ' style="border-color:var(--danger)"' : "") + ">" + (l.sug.length ? op("?", "Quem é? Confirme", l.p) + l.sug.map(function (p) { return op(p.id, "É " + p.nome, l.p); }).join("") : "") + op("novo", "Cadastrar como novo", l.p) + op("fora", "Não gravar esta linha", l.p) + '<optgroup label="Já cadastrados">' + D.pessoas.filter(function (p) { return l.sug.indexOf(p) < 0; }).map(function (p) { return op(p.id, p.nome, l.p); }).join("") + "</optgroup></select></td>" +
            cols.map(function (c, i) { return '<td class="' + E[i].c + '"><input data-v="' + n + "|" + i + '" inputmode="numeric" maxlength="10" aria-label="' + esc(l.nome + ", " + c.lido) + '" value="' + esc(l.vals[i]) + '"' + (E[i].off ? " disabled" : "") + "><small>" + esc(E[i].t) + "</small></td>"; }).join("") + "</tr>"; }).join("") + '</tbody></table></div><datalist id="eqT2">' + EQ.tipos().map(function (t) { return '<option value="' + esc(t) + '">'; }).join("") + '</datalist><p class="fr-muted fr-small" style="margin:8px 0 0">Célula vazia não apaga a data que já existe. N/A quer dizer “não se aplica”.</p>';
      cx = cf.querySelector(".eq-cf"); cx.scrollLeft = sx; cx.scrollTop = sy;
    }
    pintar();
    cf.addEventListener("change", function (ev) {
      var t = ev.target, g = function (a) { return t.getAttribute(a); };
      if (t.id === "cfS") soMuda = t.checked; else if (g("data-c") !== null) cols[+g("data-c")].v = t.value; else if (g("data-p") !== null) lin[+g("data-p")].p = t.value; else return; pintar();
    });
    cf.addEventListener("input", function (ev) {
      var t = ev.target, g = function (a) { return t.getAttribute(a); };
      if (g("data-cn") !== null) cols[+g("data-cn")].nome = t.value; else if (g("data-ct") !== null) cols[+g("data-ct")].tipo = t.value;
      else if (g("data-v") !== null) { var q = g("data-v").split("|"), s; lin[+q[0]].vals[+q[1]] = t.value; s = estado(lin[+q[0]], +q[1]); t.parentNode.className = s.c; t.parentNode.querySelector("small").textContent = s.t; cf.querySelector("#cfR").innerHTML = resumo(); }
    });
    function gravar(f, fechar) {
      var o = conta(); if (o.duv) throw new Error("Falta confirmar quem é: " + lin.filter(function (l) { return l.p === "?"; }).map(function (l) { return l.nome; }).join(", ") + "."); if (o.ruim) throw new Error("Há data inválida (em vermelho). Use dd/mm/aaaa, N/A ou deixe vazio.");
      var ii = cols.length && cols[0].integ && cols[0].v !== "fora", ic = cols.map(function (c, i) { return i; }).filter(function (i) { return cols[i].v !== "fora" && !cols[i].integ; }), L = lin.filter(function (l) { return l.p !== "fora"; }), ks = {};
      ic.forEach(function (i) { var k = cols[i].v === "novo" ? norm(cols[i].nome) : norm(X.d[cols[i].v].nome); if (!k) throw new Error("Dê um nome ao documento da coluna “" + cols[i].lido + "”."); if (ks[k]) throw new Error("Duas colunas estão indo para o mesmo documento: “" + (cols[i].v === "novo" ? cols[i].nome : X.d[cols[i].v].nome) + "”."); ks[k] = 1; });
      if (!(ic.length || ii) || !L.length) throw new Error("Não sobrou nada para gravar.");
      if (o.volta && !confirm("Atenção: " + EQ.pl(o.volta, "data é mais antiga", "datas são mais antigas") + " que a de hoje no app. Gravar assim mesmo?")) return Promise.resolve();
      return EQ.post({ acao: "importar", origem: "Leitura conferida: " + String(e.arquivo || "").slice(0, 55), cliente: C ? { id: C.id } : { nome: e.cliente, obra: e.obra || "" }, docs: ic.map(function (i) { var c = cols[i]; return c.v === "novo" ? { nome: c.nome.trim(), tipo: c.tipo.trim() } : { id: +c.v }; }),
        linhas: L.map(function (l) { return { pessoa: l.p === "novo" ? null : +l.p, nome: l.nome, funcao: l.l.funcao, empresa: l.l.empresa, situacao: l.l.situacao, integracao: ii ? iso(l.vals[0]).replace("NA", "") : "", valores: ic.map(function (i) { return iso(l.vals[i]); }) }; }) }).then(function (r) {
        fechar(); return H.api(FILA, { acao: "dispensar", id: job.id }).catch(function () {}).then(function () { EQ.ir(r.cliente); olhar(); EQ.dialogo({ titulo: "Gravado", texto: EQ.pl(r.gravados, "data gravada", "datas gravadas") + ". " + r.iguais + " já estavam iguais." }); });
      });
    }
  }
  document.getElementById("btIa").addEventListener("click", abrir);
  EQ.pronto.then(olhar).catch(function () {});
})();
