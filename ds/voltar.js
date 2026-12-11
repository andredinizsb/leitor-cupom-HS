// HS Gestão · botão "Voltar" no topo dos apps de campo (Despesas, Compras, RDO, Checklist).
// Uso: <script src="/ds/voltar.js?v=1" defer></script> antes do </body>.
// Ordem do que o botão faz:
//   1) se o app definir window.hsVoltar() e ela devolver true, foi tratado pelo próprio app;
//   2) janela aberta (<dialog open>): fecha;
//   3) aba que não é a primeira (ex.: "Enviados", "Minhas"): volta para a primeira;
//   4) volta para a tela anterior (se veio de outra tela do site) ou para o início dos apps.
(function () {
  "use strict";
  if (/^\/inicio\/?$/.test(location.pathname)) return;
  var top = document.querySelector("header.hs-topbar, header.topbar");
  if (!top || top.querySelector(".hsVoltar")) return;
  var css = document.createElement("style");
  css.textContent = ".hsVoltar{display:inline-flex;align-items:center;gap:2px;flex:none;min-height:40px;padding:0 10px 0 4px;margin-right:2px;border:0;border-radius:999px;" +
    "background:rgba(127,127,127,.14);color:inherit;font:600 14px/1 Inter,system-ui,sans-serif;cursor:pointer}" +
    ".hsVoltar svg{width:20px;height:20px}.hsVoltar:focus-visible{outline:2px solid #0071A3;outline-offset:2px}" +
    "@media (max-width:420px){header.topbar .hsVoltar{font-size:0;padding:0 8px}}";   // topo do Despesas é mais cheio: só a seta
  document.head.appendChild(css);
  var b = document.createElement("button");
  b.type = "button"; b.className = "hsVoltar"; b.setAttribute("aria-label", "Voltar para a tela anterior");
  b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>Voltar';
  top.insertBefore(b, top.firstChild);
  function doSite() { try { return !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (e) { return false; } }
  b.addEventListener("click", function () {
    try { if (typeof window.hsVoltar === "function" && window.hsVoltar() === true) return; } catch (e) {}
    var d = document.querySelector("dialog[open]");
    if (d) { try { d.close(); } catch (e) { d.removeAttribute("open"); } return; }
    var abas = document.querySelectorAll(".tabs .tab");
    if (abas.length > 1 && !abas[0].classList.contains("on")) { abas[0].click(); window.scrollTo(0, 0); return; }
    if (doSite() && history.length > 1) history.back();
    else location.href = "/inicio/";
  });
})();
