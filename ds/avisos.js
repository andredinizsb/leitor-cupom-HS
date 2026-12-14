// HS Gestão · botão "Avisos" do Painel da frota: liga a notificação de vencimentos neste aparelho (14/12/2026).
// O robô do computador do escritório envia uma vez por dia útil (lib/avisos.js). Cada pessoa liga no próprio celular ou computador.
(function () {
  "use strict";
  var H = window.HSF, b = document.getElementById("lkAvisos"); if (!b || !H) return;
  var SINO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a2 2 0 0 0 3.4 0"/></svg> ';
  var pode = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window, iphone = /iphone|ipad|ipod/i.test(navigator.userAgent), insc = null, reg = null;
  function desenhar() { b.innerHTML = SINO + (insc ? "Avisos ligados" : "Receber avisos"); b.hidden = false; }
  function bytes(s) { var t = atob((s + "===".slice((s.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/")), a = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); return a; }
  function aparelho() { var u = navigator.userAgent; return (/Android/.test(u) ? "Android" : iphone ? "iPhone" : /Windows/.test(u) ? "Windows" : /Mac/.test(u) ? "Mac" : "Outro") + " · " + (/Edg\//.test(u) ? "Edge" : /Firefox/.test(u) ? "Firefox" : /Chrome/.test(u) ? "Chrome" : "Safari"); }
  function igual(s, k) { var x = s.options && s.options.applicationServerKey; if (!x) return true; x = new Uint8Array(x); k = bytes(k); return x.length === k.length && x.every(function (v, i) { return v === k[i]; }); }
  function gravar(s) { return H.api("/api/gestao/frota-avisos", { acao: "ligar", inscricao: s.toJSON(), aparelho: aparelho() }); }

  function ligar() {
    return Notification.requestPermission().then(function (p) {
      if (p !== "granted") throw new Error("O navegador está bloqueando as notificações deste site. Libere no cadeado ao lado do endereço (Notificações › Permitir) e tente de novo.");
      return Promise.all([navigator.serviceWorker.ready, H.api("/api/gestao/frota-avisos")]);
    }).then(function (r) {
      reg = r[0];
      return reg.pushManager.getSubscription().then(function (s) { return s && !igual(s, r[1].chave) ? s.unsubscribe().then(function () { return null; }) : s; })
        .then(function (s) { return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(r[1].chave) }); });
    }).then(function (s) { return gravar(s).then(function () { insc = s; desenhar(); }); })
      .then(function () { return reg.showNotification("Avisos da frota ligados", { body: "É assim que os vencimentos vão aparecer neste aparelho.", icon: "/icons/frota-192.png", tag: "hs-frota" }); });
  }
  function desligar() {
    var s = insc;
    return H.api("/api/gestao/frota-avisos", { acao: "desligar", endpoint: s.endpoint }).then(function () { return s.unsubscribe(); }).then(function () { insc = null; desenhar(); });
  }
  b.addEventListener("click", function () {
    if (!pode) return void H.dialogo({ titulo: "Receber avisos", texto: iphone ? "No iPhone, primeiro instale o app: toque em Compartilhar › Adicionar à Tela de Início. Depois abra por esse ícone e toque aqui de novo." : "Este navegador não recebe notificações. Use o Chrome ou o Edge atualizado." });
    if (insc) return void H.dialogo({ titulo: "Avisos ligados neste aparelho", texto: "Quer parar de receber os vencimentos da frota aqui? Os outros aparelhos continuam recebendo.", botao: "Desligar aqui", salvar: function (f, fechar) { return desligar().then(fechar); } });
    H.dialogo({ titulo: "Receber avisos neste aparelho", texto: "De segunda a sexta, de manhã, chega uma notificação quando algo da frota venceu ou está perto de vencer (30, 15, 7 dias e véspera): documento, seguro, laudo, preventiva e acessório. Na segunda-feira vem o resumo. Depende do computador do escritório ligado.",
      botao: "Ligar avisos", salvar: function (f, fechar) { return ligar().then(fechar); } });
  });
  if (!pode) return desenhar();
  navigator.serviceWorker.register("/sw.js").then(function () { return navigator.serviceWorker.ready; }).then(function (r) { reg = r; return r.pushManager.getSubscription(); })
    .then(function (s) { insc = s && Notification.permission === "granted" ? s : null; desenhar(); if (insc) gravar(insc).catch(function () {}); }).catch(desenhar);
})();
