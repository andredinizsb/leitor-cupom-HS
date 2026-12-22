// HS Gestão · FROTA — funções comuns das telas (Painel, Inventário, Ficha, OS, Indicadores, Nova manutenção, app de Campo).
// Uso: <script src="/ds/frota.js?v=1"></script> (depois do shell.js na gestão). Expõe window.HSF.
// Visual do protótipo aprovado (Z:\ANDRE\HS GESTAO\4 - Documentacao\Frota\Prototipo); classes em ds/frota.css (prefixo fr-).
(function () {
  "use strict";
  var HSF = window.HSF = {};
  // telas que já estão publicadas (os botões que levam a telas ainda não publicadas ficam escondidos)
  HSF.PRONTO = { nova: true, os: true, docia: true, dossie: true, indicadores: true, abast: true, acessorios: true };

  /* ---------- ícones (traço no estilo Lucide) ---------- */
  var P = {
    painel: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    clip: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
    chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
    file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    phone: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    cam: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    up: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    hist: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
    spark: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    print: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    dl: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
    off: '<path d="M18.36 6.64A9 9 0 1 1 5.64 6.64M12 2v10"/>',
    fuel: '<path d="M3 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18"/><path d="M3 22h12M6 8h6"/><path d="M15 13h2a2 2 0 0 1 2 2v3a2 2 0 0 0 4 0V9.83a2 2 0 0 0-.59-1.42L18 4"/>',
    gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    cal: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'
  };
  HSF.I = function (n, cls) { return '<svg class="fr-i ' + (cls || "") + '" viewBox="0 0 24 24" aria-hidden="true">' + (P[n] || "") + "</svg>"; };

  /* ---------- silhuetas (no lugar da foto do veículo) ---------- */
  var E = "var(--fr-veh-dark)";
  var S = {
    munck: '<path d="M6 46h78V24H6z M84 46h22V34l-6-10H84z" fill="currentColor" opacity=".95"/><path d="M20 24 L54 6 L58 10 L26 26z" fill="currentColor"/><rect x="54" y="5" width="3" height="16" fill="currentColor"/><circle cx="22" cy="48" r="7" fill="' + E + '" stroke="currentColor" stroke-width="3"/><circle cx="92" cy="48" r="7" fill="' + E + '" stroke="currentColor" stroke-width="3"/><rect x="88" y="27" width="10" height="7" rx="1" fill="' + E + '" opacity=".5"/>',
    truck: '<path d="M4 46h76V14H4z M80 46h26V32l-7-12H80z" fill="currentColor"/><circle cx="22" cy="48" r="7" fill="' + E + '" stroke="currentColor" stroke-width="3"/><circle cx="92" cy="48" r="7" fill="' + E + '" stroke="currentColor" stroke-width="3"/><rect x="85" y="23" width="12" height="8" rx="1" fill="' + E + '" opacity=".5"/>',
    pickup: '<path d="M6 44V32h40l10-12h26l12 12h14v12z" fill="currentColor"/><path d="M60 23h10v9H52zM73 23h8l9 9H73z" fill="' + E + '" opacity=".45"/><circle cx="26" cy="45" r="8" fill="' + E + '" stroke="currentColor" stroke-width="3"/><circle cx="90" cy="45" r="8" fill="' + E + '" stroke="currentColor" stroke-width="3"/>',
    van: '<path d="M6 44V12h70l18 14 14 4v14z" fill="currentColor"/><path d="M78 15l13 11H78z" fill="' + E + '" opacity=".45"/><circle cx="26" cy="45" r="8" fill="' + E + '" stroke="currentColor" stroke-width="3"/><circle cx="90" cy="45" r="8" fill="' + E + '" stroke="currentColor" stroke-width="3"/>',
    car: '<path d="M8 44V34l14-4 14-12h36l16 12 16 4v10z" fill="currentColor"/><path d="M40 21h14v9H31zM58 21h12l12 9H58z" fill="' + E + '" opacity=".45"/><circle cx="30" cy="45" r="8" fill="' + E + '" stroke="currentColor" stroke-width="3"/><circle cx="88" cy="45" r="8" fill="' + E + '" stroke="currentColor" stroke-width="3"/>',
    retro: '<path d="M30 40V18h26v10h20l6 12z" fill="currentColor"/><path d="M34 21h16v8H34z" fill="' + E + '" opacity=".45"/><path d="M82 34 L102 22 L108 40 L98 44 L100 32 L86 40z" fill="currentColor"/><path d="M30 26 L12 14 L6 30 L14 32 L12 22 L28 32z" fill="currentColor"/><circle cx="40" cy="44" r="8" fill="' + E + '" stroke="currentColor" stroke-width="3"/><circle cx="74" cy="46" r="6" fill="' + E + '" stroke="currentColor" stroke-width="3"/>',
    gen: '<rect x="12" y="16" width="92" height="28" rx="3" fill="currentColor"/><path d="M20 22h30v16H20z" fill="' + E + '" opacity=".35"/><path d="M58 24h38M58 30h38M58 36h38" stroke="' + E + '" stroke-opacity=".35" stroke-width="2"/><rect x="18" y="44" width="10" height="6" fill="currentColor"/><rect x="88" y="44" width="10" height="6" fill="currentColor"/><path d="M40 8l-6 10h6l-4 8 10-12h-6l4-6z" fill="var(--fr-raio)" opacity=".9"/>',
    reboque: '<path d="M10 40V16h84v24z" fill="currentColor"/><path d="M94 34h14" stroke="currentColor" stroke-width="3"/><circle cx="34" cy="44" r="7" fill="' + E + '" stroke="currentColor" stroke-width="3"/><circle cx="54" cy="44" r="7" fill="' + E + '" stroke="currentColor" stroke-width="3"/>'
  };
  function silhueta(v) {
    var t = HSF.norm(v.tipo), c = HSF.norm(v.categoria);
    if (/munck|guind/.test(t + c)) return "munck";
    if (/maquina|retro|trator|escav/.test(t + c)) return "retro";
    if (/equip|gerador|compressor/.test(t + c)) return "gen";
    if (/reboque|carreta/.test(t + c)) return "reboque";
    if (/caminhonete/.test(c)) return "pickup";
    if (/caminh/.test(t + c)) return "truck";
    if (/pickup|pick-up|picape/.test(c)) return "pickup";
    if (/furg|van|utilit/.test(c)) return "van";
    return t === "leve" ? "car" : "truck";
  }
  var GRAD = { munck: "g-amber", truck: "g-slate", reboque: "g-slate", retro: "g-teal", gen: "g-indigo", pickup: "g-blue", van: "g-blue", car: "g-blue" };
  HSF.veh = function (v) { return '<svg class="veh" viewBox="0 0 112 56" aria-hidden="true">' + S[silhueta(v)] + "</svg>"; };
  HSF.grad = function (v) { return GRAD[silhueta(v)] || "g-slate"; };
  // área da foto (foto real quando tiver; senão a silhueta)
  HSF.fotoUrl = function (v) { return "/api/gestao/frota-arquivo?id=" + v.foto_id; };   // o app de campo troca por /api/campo/frota?foto=
  HSF.foto = function (v, extra, cls) {
    return '<div class="fr-vphoto ' + HSF.grad(v) + " " + (cls || "") + '">' + (v.foto_id || v.foto === true ? '<img src="' + HSF.fotoUrl(v) + '" alt="" loading="lazy">' : HSF.veh(v)) +
      '<span class="fr">' + HSF.esc(v.frota) + "</span>" + (extra || "") + "</div>";
  };

  /* ---------- textos e selos ---------- */
  HSF.ST = { operacional: ["Operacional", "s-ok"], manutencao: ["Em manutenção", "s-warn"], indisponivel: ["Indisponível", "s-danger"], inativo: ["Inativo", "s-neutral"] };
  HSF.SA = { ok: ["Em dia", "s-ok"], warn: ["Atenção", "s-warn"], danger: ["Crítico", "s-danger"], neutral: ["Sem dado", "s-neutral"] };
  HSF.PREV = { vencida: ["Vencida", "s-danger", "danger"], proxima: ["Próxima", "s-warn", "warn"], em_dia: ["Em dia", "s-ok", "ok"], corretiva: ["Corretiva", "s-neutral", "neutral"], sem_historico: ["Sem histórico", "s-neutral", "neutral"] };
  HSF.DOC = { vencido: ["Vencido", "s-danger"], a_vencer: ["A vencer", "s-warn"], em_dia: ["Em dia", "s-ok"], sem_vencimento: ["Sem vencimento", "s-neutral"] };
  // seguro vencido de carro/caminhonete vem com nivel "warn" do servidor (amarelo); caminhão continua vermelho
  HSF.docSit = function (d) { return d.situacao === "vencido" && d.nivel === "warn" ? ["Vencido", "s-warn"] : (HSF.DOC[d.situacao] || HSF.DOC.sem_vencimento); };
  HSF.badge = function (t, cls) { return '<span class="badge ' + cls + '">' + HSF.esc(t) + "</span>"; };
  HSF.stBadge = function (v) { var s = HSF.ST[v.status] || HSF.ST.operacional; return HSF.badge(s[0], s[1]); };
  HSF.saBadge = function (v) { var s = HSF.SA[v.saude] || HSF.SA.neutral; return HSF.badge(s[0], s[1]); };
  HSF.plate = function (p, lg) { return p ? '<span class="fr-plate' + (lg ? " lg" : "") + '"><span>' + HSF.esc(p.slice(0, 3) + " " + p.slice(3)) + "</span></span>" : '<span class="fr-tag">sem placa</span>'; };
  HSF.tags = function (v, max) {
    var L = (v.motivos_saude || []).filter(function (m) { return m.nivel !== "neutral" || v.saude === "neutral"; });
    var out = L.slice(0, max || 3).map(function (m) { return '<span class="fr-tag ' + (m.nivel === "danger" ? "d" : m.nivel === "warn" ? "w" : "") + '" title="' + HSF.esc(m.texto) + '">' + HSF.esc(HSF.curto(m.texto)) + "</span>"; }).join("");
    // "+N" abre as demais (o clique é tratado mais abaixo, em qualquer tela)
    if (L.length > (max || 3)) out += '<button type="button" class="fr-tag fr-mais-tags" aria-label="Ver mais ' + (L.length - (max || 3)) + '">+' + (L.length - (max || 3)) + "</button>" +
      '<span class="fr-tags-resto" hidden>' + L.slice(max || 3).map(function (m) { return '<span class="fr-tag ' + (m.nivel === "danger" ? "d" : m.nivel === "warn" ? "w" : "") + '" title="' + HSF.esc(m.texto) + '">' + HSF.esc(HSF.curto(m.texto)) + "</span>"; }).join("") + "</span>";
    return out;
  };
  // "Seguro vencido (2026-12-08)" -> "Seguro vencido (08/12/2026)"
  HSF.curto = function (t) { return String(t || "").replace(/(\d{4})-(\d{2})-(\d{2})/g, "$3/$2/$1"); };

  /* ---------- formatação ---------- */
  HSF.esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  HSF.norm = function (s) { return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); };
  HSF.n = function (x, dec) { return x == null || x === "" || isNaN(x) ? "—" : Number(x).toLocaleString("pt-BR", { maximumFractionDigits: dec == null ? 0 : dec }); };
  HSF.brl = function (x) { return x == null || isNaN(x) ? "—" : "R$ " + Number(x).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  HSF.brk = function (x) { x = Number(x) || 0; return Math.abs(x) >= 1000 ? "R$ " + (x / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil" : HSF.brl(x); };
  HSF.data = function (iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? m[3] + "/" + m[2] + "/" + m[1] : (iso ? String(iso) : "—"); };
  HSF.dataHora = function (iso) {
    if (!iso) return "—";
    var t = Date.parse(iso); if (!isFinite(t)) return HSF.data(iso);
    if (!/T/.test(iso)) return HSF.data(iso);
    var d = new Date(t - 3 * 3600e3).toISOString();
    return HSF.data(d) + " " + d.slice(11, 16);
  };
  HSF.hoje = function () { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); };
  HSF.somaDias = function (iso, n) { return new Date(Date.parse(iso + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10); };
  HSF.med = function (v) {
    if (v.medidor === "h") return v.horimetro_atual != null ? HSF.n(v.horimetro_atual, 1) + " h" : "—";
    if (v.medidor === "km+h") return (v.km_atual != null ? HSF.n(v.km_atual) + " km" : "—") + (v.horimetro_atual != null ? " · " + HSF.n(v.horimetro_atual, 1) + " h" : "");
    return v.km_atual != null ? HSF.n(v.km_atual) + " km" : (v.horimetro_atual != null ? HSF.n(v.horimetro_atual, 1) + " h" : "—");
  };
  HSF.rotMed = function (v) { return v.medidor === "h" ? "Horímetro" : "Km"; };
  // utilidade do veículo: "Caminhão Munck" -> "Munck"; "Carro", "Caminhonete", "Equipamento" ficam como estão
  HSF.uso = function (v) { var c = String(v.categoria || v.tipo || "").trim(); return c.replace(/^caminh[aã]o\s+/i, "").trim() || c; };
  // 22/12/2026 (André): "011 • FUB1B28 • VW Saveiro"; caminhões ganham a utilidade no fim: "061 • EPT5B36 • VW 24250 • Munck"
  HSF.rotulo = function (v) { var n = [v.marca, v.modelo].filter(Boolean).join(" ") || v.descricao || "", c = String(v.categoria || v.tipo || ""), u = /^caminh[aã]o\s+/i.test(c) ? HSF.uso(v) : "", p = String(v.placa || "").toUpperCase(); if (/^EMP0+$/.test(p)) p = ""; return [v.frota, p, n, u && HSF.norm(n).indexOf(HSF.norm(u)) < 0 ? u : ""].filter(Boolean).join(" • "); };
  HSF.nome = function (v) { return [v.marca, v.modelo].filter(Boolean).join(" ") || v.descricao || "Veículo " + v.frota; };
  HSF.obras = {};
  HSF.obraTxt = function (n) { if (!n) return "—"; var o = HSF.obras[n]; return o ? n + " · " + o : String(n); };
  HSF.carregarObras = function () {
    return fetch("/obras.json").then(function (r) { return r.json(); }).then(function (L) { (L || []).forEach(function (o) { HSF.obras[o.n] = [o.c, o.d].filter(Boolean).join(" · "); }); return L; }).catch(function () { return []; });
  };

  /* ---------- servidor ---------- */
  HSF.api = function (url, corpo) {
    var op = corpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : {};
    return fetch(url, op).then(function (r) {
      return r.json().catch(function () { return { ok: false, erro: "http_" + r.status, msg: "O servidor não respondeu direito (" + r.status + ")." }; }).then(function (j) { j._status = r.status; return j; });
    }).then(function (j) {
      var q = document.getElementById("quem"); if (q && j.quem && !q.textContent) q.textContent = j.quem;
      if (!j.ok) { var e = new Error(j.msg || j.erro || "erro"); e.j = j; throw e; }
      return j;
    });
  };
  HSF.erroHtml = function (e) { return '<div class="msg" role="alert">' + HSF.esc((e && e.message) || "Não foi possível carregar. Confira a internet e tente de novo.") + "</div>"; };

  /* ---------- filtros (Painel e Inventário dividem o mesmo estado) ---------- */
  var KF = "hsFrotaFiltro";
  HSF.F = { q: "", tipo: "", obra: "", status: "", resp: "", periodo: "12m", prev: "", docs: "", saude: "" };
  try { Object.assign(HSF.F, JSON.parse(sessionStorage.getItem(KF) || "{}")); } catch (e) {}
  (function () {   // link de um número do Painel (?status=…, ?prev=…): vale só o filtro do link (busca, obra e período continuam)
    var p = new URLSearchParams(location.search), algum = ["status", "prev", "docs", "saude"].some(function (k) { return p.has(k); });
    if (algum) ["status", "prev", "docs", "saude"].forEach(function (k) { HSF.F[k] = ""; });
    Object.keys(HSF.F).forEach(function (k) { if (p.has(k)) HSF.F[k] = p.get(k); });
  })();
  HSF.guardarFiltro = function () { try { sessionStorage.setItem(KF, JSON.stringify(HSF.F)); } catch (e) {} };
  function uniq(L, k) { var o = {}; L.forEach(function (v) { if (v[k]) o[v[k]] = 1; }); return Object.keys(o).sort(); }
  function opts(lista, atual, rot, nomes) {
    return '<option value="">' + rot + "</option>" + lista.map(function (x) { return '<option value="' + HSF.esc(x) + '"' + (x === atual ? " selected" : "") + ">" + HSF.esc(nomes ? nomes(x) : x) + "</option>"; }).join("");
  }
  HSF.PERIODOS = [["12m", "Últimos 12 meses"], ["mes", "Este mês"], ["ano", "Este ano"], ["90d", "Últimos 90 dias"]];
  HSF.periodo = function (p) {
    var h = HSF.hoje();
    if (p === "mes") return { de: h.slice(0, 8) + "01", ate: h };
    if (p === "ano") return { de: h.slice(0, 5) + "01-01", ate: h };
    if (p === "90d") return { de: HSF.somaDias(h, -90), ate: h };
    return { de: HSF.somaDias(h, -365), ate: h };
  };
  HSF.filtrosHtml = function (V, comPeriodo) {
    var F = HSF.F;
    return '<div class="fr-filtros">' +
      '<label class="fr-busca">' + HSF.I("search") + '<span class="sr-only">Buscar</span><input id="fq" type="search" placeholder="Buscar por placa, modelo ou nº da frota" value="' + HSF.esc(F.q) + '"></label>' +
      '<select data-k="tipo" aria-label="Tipo">' + opts(uniq(V, "tipo").concat(uniq(V, "categoria")).filter(function (x, i, a) { return a.indexOf(x) === i; }), F.tipo, "Tipo / categoria") + "</select>" +
      '<select data-k="obra" aria-label="Obra">' + opts(uniq(V, "obra"), F.obra, "Obra", HSF.obraTxt) + "</select>" +
      '<select data-k="status" aria-label="Status">' + opts(["operacional", "manutencao", "indisponivel", "inativo"], F.status, "Status", function (s) { return HSF.ST[s][0]; }) + "</select>" +
      '<select data-k="resp" aria-label="Responsável">' + opts(uniq(V, "responsavel"), F.resp, "Responsável") + "</select>" +
      (comPeriodo ? '<select data-k="periodo" aria-label="Período">' + HSF.PERIODOS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === F.periodo ? " selected" : "") + ">" + p[1] + "</option>"; }).join("") + "</select>" : "") +
      "</div>";
  };
  HSF.filtrar = function (V) {
    var F = HSF.F, q = HSF.norm(F.q).replace(/[\s-]/g, "");
    return V.filter(function (v) {
      if (q && HSF.norm([v.frota, v.legado, v.placa, v.marca, v.modelo, v.descricao].join(" ")).replace(/[\s-]/g, "").indexOf(q) < 0) return false;
      if (F.tipo && v.tipo !== F.tipo && v.categoria !== F.tipo) return false;
      if (F.obra && v.obra !== F.obra) return false;
      if (F.status && v.status !== F.status) return false;
      if (F.resp && v.responsavel !== F.resp) return false;
      if (F.prev === "vencida" && !(v.prev && v.prev.vencidas)) return false;
      if (F.prev === "proxima" && !(v.prev && v.prev.proximas)) return false;
      if (F.docs === "1" && !(v.docs && (v.docs.vencidos || v.docs.a_vencer))) return false;
      if (F.saude && v.saude !== F.saude) return false;
      return true;
    });
  };
  HSF.ligarFiltros = function (raiz, redesenha) {
    var q = raiz.querySelector("#fq");
    if (q) q.addEventListener("input", function () { HSF.F.q = q.value; HSF.guardarFiltro(); redesenha(true); });
    raiz.querySelectorAll(".fr-filtros select[data-k]").forEach(function (s) { s.addEventListener("change", function () { HSF.F[s.dataset.k] = s.value; HSF.guardarFiltro(); redesenha(false, s.dataset.k); }); });
  };
  HSF.focarBusca = function () { var q = document.getElementById("fq"); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } };

  /* ---------- card do veículo ---------- */
  HSF.urlFicha = function (f, aba) { return "/gestao/frota/veiculo/?f=" + encodeURIComponent(f) + (aba ? "#" + aba : ""); };
  HSF.vcard = function (v) {
    return '<a class="fr-vcard" href="' + HSF.urlFicha(v.frota) + '">' + HSF.foto(v, HSF.saBadge(v)) +
      '<div class="fr-vbody"><div class="fr-vtop">' + HSF.plate(v.placa) + HSF.stBadge(v) + "</div>" +
      '<div class="mod">' + HSF.esc(HSF.nome(v)) + (v.ano ? ' <span class="fr-muted fr-small">· ' + HSF.esc(v.ano) + "</span>" : "") + "</div>" +
      '<div class="fr-vmeta"><span>Obra</span><b>' + HSF.esc(HSF.obraTxt(v.obra)) + "</b><span>Resp.</span><b>" + HSF.esc(v.responsavel || "—") + "</b><span>" + HSF.rotMed(v) + '</span><b class="fr-num">' + HSF.med(v) + "</b></div>" +
      '<div class="fr-vchips">' + HSF.tags(v, 3) + "</div></div></a>";
  };

  /* ---------- planilha (CSV que abre no Excel com acento) ---------- */
  HSF.csv = function (nome, cab, linhas) {
    var c = function (x) { if (x == null) return ""; var s = String(x); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    var txt = "\uFEFF" + [cab.map(c).join(";")].concat(linhas.map(function (l) { return l.map(c).join(";"); })).join("\r\n");
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/csv;charset=utf-8" })); a.download = nome;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  HSF.numCsv = function (x) { return x == null || x === "" ? "" : String(x).replace(".", ","); };

  /* ---------- diálogo simples (formulário) ---------- */
  // HSF.dialogo({titulo, texto, corpo (html), botao, salvar: function(form, fechar, erro){...}})
  HSF.dialogo = function (o) {
    var d = document.createElement("dialog"); d.className = "fr-dlg";
    d.innerHTML = "<form method=\"dialog\" novalidate><h3>" + HSF.esc(o.titulo) + "</h3>" + (o.texto ? "<p>" + o.texto + "</p>" : "") + (o.corpo || "") +
      '<div class="erro" role="alert"></div><div class="pe"><button type="button" class="btn ghost" data-x="fechar">' + (o.salvar ? "Cancelar" : "Fechar") + '</button>' +
      (o.salvar ? '<button type="submit" class="btn' + (o.perigo ? " red" : "") + '" data-x="ok">' + HSF.esc(o.botao || "Salvar") + "</button>" : "") + "</div></form>";
    document.body.appendChild(d);
    var f = d.querySelector("form"), er = d.querySelector(".erro"), ok = d.querySelector('[data-x="ok"]');
    function fechar() { try { d.close(); } catch (e) {} d.remove(); }
    d.querySelector('[data-x="fechar"]').addEventListener("click", fechar);
    d.addEventListener("cancel", function (e) { e.preventDefault(); fechar(); });
    f.addEventListener("submit", function (e) {
      e.preventDefault(); er.textContent = "";
      if (ok) ok.disabled = true;
      Promise.resolve(o.salvar(f, fechar)).catch(function (x) { er.textContent = (x && x.message) || "Não foi possível salvar."; }).then(function () { if (ok) ok.disabled = false; });
    });
    try { d.showModal(); } catch (e) { d.setAttribute("open", ""); }
    var pri = d.querySelector("input,select,textarea"); if (pri) pri.focus();
    return d;
  };
  HSF.valores = function (f) { var o = {}; Array.prototype.forEach.call(f.elements, function (el) { if (!el.name) return; o[el.name] = el.type === "checkbox" ? el.checked : el.value; }); return o; };

  /* ---------- histórico (frota_eventos) em texto simples ---------- */
  var CAMPO_NOME = { tipo: "Tipo", patrimonio: "Patrimônio", chassi: "Chassi", renavam: "RENAVAM", cor: "Cor", combustivel: "Combustível", medidor: "Medidor", tanque_l: "Tanque (L)",
    aquisicao_data: "Aquisição", aquisicao_obs: "Obs. da aquisição", obra: "Obra", responsavel: "Responsável", placa: "Placa", marca: "Marca", modelo: "Modelo", ano: "Ano", categoria: "Categoria", descricao: "Descrição", valor_km: "Valor/km" };
  var CANAL = { gestao: "escritório", campo: "Campo", planilha: "planilha", robo: "computador do escritório" };
  HSF.eventoTexto = function (e) {
    var d = e.detalhe, tit = "", cls = "";
    if (typeof d === "string") { try { d = JSON.parse(d); } catch (x) {} }
    if (e.acao === "status" && d && d.para) { tit = "Status → " + ((HSF.ST[d.para] || [d.para])[0]); cls = d.para === "indisponivel" ? "d" : d.para === "manutencao" ? "w" : ""; }
    else if (e.acao === "editar" && d && typeof d === "object") tit = Object.keys(d).map(function (k) { var a = d[k] || []; return (CAMPO_NOME[k] || k) + ": " + (a[0] == null || a[0] === "" ? "—" : HSF.curto(a[0])) + " → " + (a[1] == null || a[1] === "" ? "—" : HSF.curto(a[1])); }).join(" · ") || "Cadastro alterado";
    else if (e.acao === "criar" && e.ent === "veiculo") tit = "Veículo entrou pela planilha";
    else if (e.acao === "criar" && e.ent === "plano") tit = "Item do plano criado: " + String(e.ref).split("|")[1];
    else if (e.acao === "desativar") tit = "Item do plano desativado: " + String(e.ref).split("|")[1];
    else if (e.acao === "importar" && e.ent === "doc") tit = "Documento veio da planilha: " + ((d && d.documento) || "") + (d && d.vencimento ? " (vence " + HSF.data(d.vencimento) + ")" : "");
    else if (e.acao === "importar" && e.ent === "man") tit = "Manutenção veio da planilha: " + e.ref + (d && d.item ? " · " + d.item : "");
    else if (e.acao === "importar") tit = "Importado da planilha";
    else if (e.acao === "gemeo?") { tit = "Possível lançamento repetido: " + e.ref + " × " + ((d && d.possiveis) || []).join(", "); cls = "w"; }
    else if (e.acao === "ligar") tit = e.ref + " ligado a " + ((d && d.ligado_a && d.ligado_a[1]) || "");
    else if (e.acao === "validar") tit = "Manutenção validada: " + e.ref;
    else if (e.acao === "etapa" && d) tit = e.ref + ": " + (d.de || "") + " → " + (d.para || "");
    else if (e.acao === "anexar") tit = "Arquivo anexado" + (e.ref ? " (" + e.ref + ")" : "");
    else if (e.acao === "excluir") { tit = "Excluído: " + e.ref; cls = "d"; }
    else tit = (e.acao || "") + " " + (e.ref || "");
    var quem = e.canal === "planilha" ? "planilha" : (e.quem || CANAL[e.canal] || "");
    var obs = d && d.motivo ? " · “" + d.motivo + "”" : d && d.obs ? " · “" + d.obs + "”" : "";
    return { titulo: tit, sub: HSF.dataHora(e.quando) + " · " + quem + obs, cls: cls };
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".fr-mais-tags"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var r = b.nextElementSibling; if (r && r.classList.contains("fr-tags-resto")) { r.hidden = false; b.remove(); }
  }, true);
})();
