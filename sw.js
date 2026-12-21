// HS Gestão · roda em segundo plano no celular/computador (14/12/2026):
// 1) apps de campo abrem sem internet: COM sinal busca sempre a versão nova; a cópia guardada só entra quando a rede falha ou demora;
// 2) envia a fila do aparelho quando o sinal volta (Android); 3) mostra os avisos de vencimento da frota (lib/avisos.js).
// O escritório (/gestao) e os envios (POST) nunca passam por aqui.
importScripts("/ds/fila.js");
var CACHE = "hs-campo-v2", ESPERA_MS = 5000;
var PAGINAS = ["/inicio/", "/rdo/", "/checklist/", "/frota/", "/cintas/", "/autorizacao/", "/despesas/"];
var DADOS = ["/api/opcoes", "/api/obras", "/api/campo/frota?lista=1", "/api/campo/cintas?lista=1", "/obras.json", "/autorizacao/frota.json"];
// imagens que os scripts montam na hora (abertura, confirmação)
var EXTRAS = ["/autorizacao/logo-hs.png"];
var EXTERNOS = /^https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net)\//;

function boa(r) { return r && r.status === 200 && !r.redirected && r.type !== "opaque"; }
function guardar(req, r) { var c = r.clone(); return caches.open(CACHE).then(function (k) { return k.put(req, c); }).catch(function () {}); }
function dadoGuardavel(u) {
  return u.pathname === "/api/opcoes" || u.pathname === "/api/obras" || (u.pathname === "/api/campo/frota" && !u.searchParams.has("job")) || (u.pathname === "/api/campo/cintas" && u.searchParams.has("lista")) || (u.pathname === "/api/compras/requisicao" && u.search === "?config=1");
}
function paginaDe(p) { p = p.replace(/index\.html$/, ""); if (p === "/") p = "/inicio/"; if (p.slice(-1) !== "/") p += "/"; return PAGINAS.indexOf(p) >= 0 ? p : ""; }

self.addEventListener("install", function (e) {
  self.skipWaiting();
  // guarda as telas, os scripts e imagens que elas usam e as listas; o que falhar agora é guardado no primeiro uso
  var pega = function (u) { return fetch(u, { cache: "no-cache" }).then(function (r) { return boa(r) ? guardar(u, r).then(function () { return r; }) : null; }).catch(function () { return null; }); };
  e.waitUntil(Promise.all(PAGINAS.map(function (p) {
    return pega(p).then(function (r) { return r ? r.text() : ""; }).then(function (h) {
      var l = {}; (h.match(/(?:src|href)="\/[^"#]+\.(?:js|css|svg|png|webmanifest)(?:\?[^"]*)?"/g) || []).forEach(function (x) { l[x.replace(/^\w+="|"$/g, "")] = 1; });
      return Promise.all(Object.keys(l).map(pega));
    });
  }).concat(DADOS.concat(EXTRAS).map(pega))));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (l) { return Promise.all(l.filter(function (n) { return /^hs-campo-/.test(n) && n !== CACHE; }).map(function (n) { return caches.delete(n); })); }).then(function () { return self.clients.claim(); }));
});

// rede primeiro; sem rede (ou demorando demais e já havendo cópia), usa a cópia
function redeOuCopia(e, req, chave, opc) {
  var daCopia = function () { return caches.open(CACHE).then(function (c) { return c.match(chave).then(function (r) { return r || (opc.semVersao ? c.match(chave, { ignoreSearch: true }) : undefined); }); }); };
  var g = null, rede = fetch(req).then(function (r) { if (boa(r)) g = guardar(chave, r); return r; });
  e.waitUntil(rede.then(function () { return g; }, function () {}));
  return new Promise(function (ok, falha) {
    var pronto = false, fim = function (r) { if (!pronto) { pronto = true; clearTimeout(t); ok(r); } };
    var t = setTimeout(function () { daCopia().then(function (r) { if (r) fim(r); }); }, ESPERA_MS);
    rede.then(fim, function (erro) { daCopia().then(function (r) { if (r) fim(r); else { clearTimeout(t); falha(erro); } }, falha); });
  });
}
self.addEventListener("fetch", function (e) {
  var req = e.request; if (req.method !== "GET") return;
  var u = new URL(req.url);
  if (u.origin !== self.location.origin) {
    if (EXTERNOS.test(req.url)) e.respondWith(caches.match(req.url).then(function (g) {
      return g || fetch(req.url, { mode: "cors", credentials: "omit" }).then(function (r) { if (boa(r)) e.waitUntil(guardar(req.url, r)); return r; }).catch(function () { return fetch(req); });
    }));
    return;
  }
  if (req.mode === "navigate") { var p = paginaDe(u.pathname); if (p) e.respondWith(redeOuCopia(e, req, p, {})); return; }
  if (/^\/(gestao|functions)\//.test(u.pathname)) return;
  if (/^\/api\//.test(u.pathname)) { if (dadoGuardavel(u)) e.respondWith(redeOuCopia(e, req, u.pathname + u.search, {})); return; }
  // scripts e imagens: só guarda o que as telas de campo pedem (o escritório também usa /ds e /icons, sem problema)
  if (/^\/(ds|icons|rdo|checklist|frota|autorizacao|despesas|inicio)\/|^\/(obras\.js|obras\.json|favicon\.ico|manifest\.webmanifest)$/.test(u.pathname)) e.respondWith(redeOuCopia(e, req, u.pathname + u.search, { semVersao: true }));
});

self.addEventListener("sync", function (e) { if (e.tag === "hs-fila") e.waitUntil(HSFila.enviarTudo()); });

self.addEventListener("push", function (e) {
  var d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.titulo || "HS Gestão · Frota", { body: d.texto || "Há vencimentos da frota para conferir.", icon: "/icons/frota-192.png", badge: "/icons/frota-192.png", tag: d.tag || "hs-frota", renotify: true, data: { url: d.url || "/gestao/frota/painel/" } }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var alvo = new URL((e.notification.data && e.notification.data.url) || "/gestao/frota/painel/", self.location.origin); if (alvo.origin !== self.location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (l) {
    var j = l.filter(function (c) { return new URL(c.url).pathname === alvo.pathname; })[0];
    return j ? j.focus() : self.clients.openWindow(alvo.href);
  }));
});
