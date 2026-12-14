// HS Gestão · envio do campo com ou sem internet (14/12/2026). O mesmo arquivo roda na tela e no sw.js.
// HSFila.enviar(url, corpo, { app, titulo, info }) -> Promise com a resposta do servidor, igual ao fetch de antes.
//   Sem internet: guarda neste aparelho (IndexedDB, com as fotos) e devolve { ok: true, guardado: true }. Vai sozinho quando a conexão volta.
// HSFila.aoEnviar(app, fn)  -> fn(info, resposta) para cada envio da fila que chegou ao escritório (a tela põe na lista "Enviados").
// Cada envio tem um código único (X-HS-Envio; lib/campo-idem.js): repetir não grava em dobro.
(function (raiz) {
  "use strict";
  var BANCO = "hs-campo", LOJA = "fila", TELA = typeof document !== "undefined", LIMITE_MS = 120000, rodando = false, ouvintes = {}, redesenhar = function () {};

  function codigo() {
    if (raiz.crypto && crypto.randomUUID) return crypto.randomUUID();
    var a = new Uint8Array(16); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  function abrir() {
    return new Promise(function (ok, erro) {
      var r = indexedDB.open(BANCO, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(LOJA, { keyPath: "id" }); };
      r.onsuccess = function () { ok(r.result); }; r.onerror = function () { erro(r.error); };
    });
  }
  function banco(modo, fn) {
    return abrir().then(function (db) {
      return new Promise(function (ok, erro) {
        var t = db.transaction(LOJA, modo), q = fn(t.objectStore(LOJA));
        t.oncomplete = function () { db.close(); ok(q && q.result); };
        t.onerror = t.onabort = function () { db.close(); erro(t.error || new Error("banco")); };
      });
    });
  }
  function todos() { return banco("readonly", function (s) { return s.getAll(); }).then(function (l) { return (l || []).sort(function (a, b) { return a.em < b.em ? -1 : 1; }); }); }
  function guardar(x) { return banco("readwrite", function (s) { return s.put(x); }); }
  function apagar(id) { return banco("readwrite", function (s) { return s.delete(id); }); }
  function pin() { try { var p = JSON.parse(localStorage.getItem("hsPinCampo") || "null"); return (p && p.pin) || ""; } catch (e) { return ""; } }

  function postar(x) {
    var c = raiz.AbortController ? new AbortController() : null, t = c && setTimeout(function () { c.abort(); }, LIMITE_MS);
    var h = { "Content-Type": "application/json", "X-HS-Envio": x.id }; if (x.pin) h["X-HS-Pin"] = x.pin;
    return fetch(x.url, { method: "POST", headers: h, body: JSON.stringify(x.corpo), signal: c ? c.signal : undefined }).then(function (r) {
      return r.json().catch(function () { return { ok: false, erro: "http_" + r.status }; }).then(function (j) { clearTimeout(t); j._status = r.status; return j; });
    }, function (e) { clearTimeout(t); e.rede = true; throw e; });
  }

  function enviar(url, corpo, o) {
    o = o || {};
    var x = { id: o.id || codigo(), em: new Date().toISOString(), url: url, corpo: corpo, app: o.app || "", titulo: o.titulo || "Envio", info: o.info || null, pin: TELA ? pin() : "", situacao: "guardado", tentativas: 0 };
    var semRede = function () {
      return guardar(x).then(function () {
        try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
        try { navigator.serviceWorker.ready.then(function (r) { if (r.sync) r.sync.register("hs-fila").catch(function () {}); }); } catch (e) {}
        redesenhar();
        return { ok: true, guardado: true, id: x.id };
      }, function () { throw new Error("Sem internet, e este aparelho não deixou guardar o envio. Não feche a tela: tente de novo quando tiver sinal."); });
    };
    if (navigator.onLine === false) return semRede();
    return postar(x).then(function (j) {
      if (j.erro === "em_andamento") return semRede();   // a 1ª tentativa ainda está gravando: a fila confere depois
      return j;
    }, semRede);
  }

  // manda um por um, do mais antigo para o mais novo; para na primeira falta de sinal
  function rodarFila() {
    return todos().then(function (l) {
      l = l.filter(function (x) { return x.situacao === "guardado"; });
      return l.reduce(function (p, x) {
        return p.then(function (segue) {
          if (!segue) return false;
          return postar(x).then(function (j) {
            if (j.ok) return guardar({ id: x.id, em: x.em, enviado_em: new Date().toISOString(), app: x.app, titulo: x.titulo, info: x.info, situacao: "enviado", resposta: j }).then(function () { return true; });
            x.tentativas++; x.msg = j.msg || "O escritório não aceitou (" + (j.erro || "erro") + ")."; x.erro = j.erro || ""; x.gemeo = j.gemeos && j.gemeos[0] ? j.gemeos[0].numero : "";
            if (j.erro === "em_andamento" || j._status === 429 || j._status >= 500) return guardar(x).then(function () { return j._status !== 429; });   // tenta de novo mais tarde
            x.situacao = "recusado";
            return guardar(x).then(function () { return true; });
          }, function () { return false; });
        });
      }, Promise.resolve(true));
    });
  }
  function enviarTudo() {
    if (rodando || navigator.onLine === false) return Promise.resolve();
    rodando = true; redesenhar();
    var r = navigator.locks ? navigator.locks.request("hs-fila", { ifAvailable: true }, function (k) { return k ? rodarFila() : null; }) : rodarFila();
    return Promise.resolve(r).catch(function () {}).then(function () { rodando = false; return entregar(); }).then(function () { redesenhar(); });
  }
  // conta para a tela o que já chegou (enviado por esta tela ou pelo celular em segundo plano)
  function entregar() {
    if (!TELA) return Promise.resolve();
    return todos().then(function (l) {
      var velho = new Date(Date.now() - 30 * 864e5).toISOString();
      return Promise.all(l.filter(function (x) { return x.situacao === "enviado"; }).map(function (x) {
        if (ouvintes[x.app]) { try { ouvintes[x.app](x.info || {}, x.resposta || {}); } catch (e) {} avisar(x.titulo + ": enviado" + (x.resposta && x.resposta.numero ? " (" + x.resposta.numero + ")" : "") + "."); return apagar(x.id); }
        return x.em < velho ? apagar(x.id) : null;
      }));
    }).catch(function () {});
  }
  function avisar() {}

  raiz.HSFila = { enviar: enviar, enviarTudo: enviarTudo, todos: todos, codigo: codigo, aoEnviar: function (app, fn) { ouvintes[app] = fn; entregar().then(function () { redesenhar(); }); } };
  if (!TELA) return;

  // ---------- tela: faixa no topo e lista do que está guardado ----------
  var css = document.createElement("style");
  css.textContent = ".hsFx{position:relative;z-index:50;display:flex;align-items:center;gap:10px;justify-content:space-between;background:#FFF4D6;color:#4A3500;border-bottom:1px solid #E8B93A;padding:10px 14px;padding-top:calc(10px + env(safe-area-inset-top));font:600 14px/1.35 Inter,system-ui,sans-serif}.hsFx[hidden]{display:none}.hsFx.ok{background:#DDF3EA;color:#0B4F38;border-color:#7CC9AB}.hsFx.ruim{background:#FDE7E5;color:#7A1B12;border-color:#E79A92}" +
    ".hsFx button{flex:0 0 auto;min-height:40px;padding:0 14px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;font:700 14px Inter,system-ui,sans-serif}" +
    ".hsFd{border:0;border-radius:14px;padding:18px;max-width:440px;width:calc(100% - 28px);max-height:86vh;overflow:auto;font:15px/1.45 Inter,system-ui,sans-serif;background:#fff;color:#14171C}.hsFd::backdrop{background:rgba(0,0,0,.45)}.hsFd h3{margin:0 0 6px;font-size:18px}.hsFd .it{border:1px solid #DFE3EA;border-radius:10px;padding:12px;margin:10px 0}.hsFd .it small{display:block;color:#5C6577}.hsFd .it .er{color:#B00020;margin-top:6px}.hsFd .bs{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.hsFd button{min-height:44px;padding:0 14px;border-radius:8px;border:1px solid #B8C0CC;background:#F4F6F8;color:#14171C;font:600 14px Inter,system-ui,sans-serif}.hsFd button.p{background:#0071A3;border-color:#0071A3;color:#fff}" +
    "@media (prefers-color-scheme:dark){.hsFd{background:#171D25;color:#EEF2F6}.hsFd .it{border-color:#263040}.hsFd .it small{color:#9AA5B3}.hsFd .it .er{color:#FF9C92}.hsFd button{background:#202833;color:#EEF2F6;border-color:#3A475A}}";
  document.head.appendChild(css);
  var fx = document.createElement("div"); fx.className = "hsFx"; fx.hidden = true; fx.setAttribute("role", "status");
  var dl = document.createElement("dialog"); dl.className = "hsFd"; dl.setAttribute("aria-label", "Envios guardados neste aparelho");
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function quando(iso) { var d = new Date(iso), p = function (n) { return ("0" + n).slice(-2); }; return p(d.getDate()) + "/" + p(d.getMonth() + 1) + " às " + p(d.getHours()) + ":" + p(d.getMinutes()); }
  var recado = "", tRecado = null;
  avisar = function (t) { recado = t; clearTimeout(tRecado); tRecado = setTimeout(function () { recado = ""; redesenhar(); }, 8000); };
  redesenhar = function () {
    return todos().catch(function () { return []; }).then(function (l) {
      var g = l.filter(function (x) { return x.situacao === "guardado"; }).length, r = l.filter(function (x) { return x.situacao === "recusado"; }).length, fora = navigator.onLine === false;
      var n = function (q) { return q + (q === 1 ? " envio guardado" : " envios guardados"); };
      var t = r ? r + (r === 1 ? " envio precisa" : " envios precisam") + " da sua atenção." : fora ? "Sem internet. Pode preencher e enviar: fica guardado aqui e vai sozinho quando o sinal voltar." + (g ? " " + n(g) + "." : "")
        : rodando && g ? "Enviando o que estava guardado…" : g ? n(g) + " neste aparelho, esperando o sinal." : recado;
      fx.hidden = !t; fx.className = "hsFx" + (r ? " ruim" : !fora && !g && recado ? " ok" : "");
      fx.innerHTML = "<span>" + esc(t) + "</span>" + (g || r ? '<button type="button">Ver</button>' : "");
      var b = fx.querySelector("button"); if (b) b.addEventListener("click", mostrar);
      if (dl.open) lista(l);
    });
  };
  function lista(l) {
    l = l.filter(function (x) { return x.situacao !== "enviado"; });
    dl.innerHTML = "<h3>Guardados neste aparelho</h3>" + (l.length ? "<div>Não limpe os dados do navegador antes de enviar.</div>" : "<div>Nada guardado. Tudo já foi enviado.</div>") + l.map(function (x) {
      return '<div class="it"><b>' + esc(x.titulo) + "</b><small>guardado em " + quando(x.em) + "</small>" + (x.msg ? '<div class="er">' + esc(x.msg) + "</div>" : "") +
        (x.situacao === "recusado" ? '<div class="bs">' + (x.erro === "gemeo" && x.gemeo ? '<button type="button" data-l="' + esc(x.id) + '">É a mesma: enviar ligada</button>' : '<button type="button" data-r="' + esc(x.id) + '">Tentar de novo</button>') + '<button type="button" data-x="' + esc(x.id) + '">Descartar</button></div>' : "") + "</div>";
    }).join("") + '<div class="bs">' + (l.some(function (x) { return x.situacao === "guardado"; }) ? '<button type="button" class="p" data-e>Enviar agora</button>' : "") + "<button type=\"button\" data-f>Fechar</button></div>";
    var pega = function (id) { return l.filter(function (x) { return x.id === id; })[0]; };
    var liga = function (s, fn) { dl.querySelectorAll("[data-" + s + "]").forEach(function (b) { b.addEventListener("click", function () { fn(b.getAttribute("data-" + s)); }); }); };
    liga("f", function () { dl.close(); });
    liga("e", function () { if (navigator.onLine === false) return void alert("Ainda sem internet. Assim que o sinal voltar, vai sozinho."); enviarTudo(); });
    var de_novo = function (id, muda) { var x = pega(id); x.situacao = "guardado"; x.msg = ""; x.erro = ""; x.pin = pin(); if (muda) muda(x); guardar(x).then(enviarTudo); };
    liga("r", function (id) { de_novo(id); });
    liga("l", function (id) { de_novo(id, function (x) { x.corpo.ligar_a = x.gemeo; }); });
    liga("x", function (id) { if (confirm("Descartar este envio? O que foi preenchido e as fotos serão perdidos.")) apagar(id).then(redesenhar); });
  }
  function mostrar() { todos().then(function (l) { lista(l); if (!dl.open) { try { dl.showModal(); } catch (e) { dl.setAttribute("open", ""); } } }); }

  function iniciar() {
    document.body.insertBefore(fx, document.body.firstChild); document.body.appendChild(dl);
    redesenhar(); setTimeout(enviarTudo, 1500);
    setInterval(function () { if (document.visibilityState === "visible") todos().then(function (l) { if (l.some(function (x) { return x.situacao === "guardado"; })) enviarTudo(); }).catch(function () {}); }, 60000);
  }
  if (document.body) iniciar(); else document.addEventListener("DOMContentLoaded", iniciar);
  raiz.addEventListener("online", function () { redesenhar(); setTimeout(enviarTudo, 1000); });
  raiz.addEventListener("offline", function () { redesenhar(); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") enviarTudo(); });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(function () {});
})(typeof self !== "undefined" ? self : this);
