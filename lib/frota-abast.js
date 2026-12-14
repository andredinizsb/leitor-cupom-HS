// Abastecimento por frota (parte 6, contrato frota-arquitetura.md §15). NÃO é lançamento novo: junta o cupom lançado no
// Despesas (Jotform: valor e litros) com a autorização de abastecimento (D1 autorizacoes: km). frota_abast é só um índice;
// corrigir frota/litros se faz NA DESPESA (tela Despesas), e a próxima sincronização reflete.
import { FORM_ID } from "./jotform.js";
import { garantirFrota, normFrota, hojeBR, somaDias, difDias, gravarLote, KM_DIA_MAX } from "./frota-base.js";

export const INTERVALO_SYNC_MIN = 30, DIAS_SYNC = 60, MARGEM_CONSUMO = 0.25;
export const NOME_ALERTA = { consumo_fora: "Consumo fora do padrão", sem_frota: "Despesa sem frota", litros_acima_tanque: "Litros acima do tanque",
  dois_no_dia: "Dois abastecimentos no dia", sem_km: "Sem km", excluida: "Despesa excluída no Jotform" };
const CHAVE_SYNC = "frota_abast_sync";
const CFG = "CREATE TABLE IF NOT EXISTS gestao_config (chave TEXT PRIMARY KEY, valor TEXT, atualizado_em TEXT, atualizado_por TEXT)";   // a mesma de lib/acessos.js (já existe no ar)

// ---- leitura do Jotform (mesmos campos de /api/gestao/despesas) ----
function bruto(s, q) { const a = s.answers && s.answers[q]; return a ? a.answer : ""; }
function texto(x) { if (x == null) return ""; if (Array.isArray(x)) return x.map(texto).filter(Boolean).join(", "); if (typeof x === "object") return ""; return String(x).trim(); }
function numero(x) {
  let s = texto(x).replace(/\s|R\$|[a-zA-Z]/g, ""); if (!s) return null;
  if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s); return isFinite(n) ? n : null;
}
function dois(n) { return ("0" + n).slice(-2); }
function dataDe(s) {
  const d = bruto(s, "3");
  if (d && typeof d === "object" && !Array.isArray(d)) {
    if (d.year && d.month && d.day) return d.year + "-" + dois(d.month) + "-" + dois(d.day);
    if (d.datetime) return String(d.datetime).slice(0, 10);
  }
  const t = texto(d), a = /^(\d{4})-(\d{2})-(\d{2})/.exec(t), b = /^(\d{2})[\/-](\d{2})[\/-](\d{4})/.exec(t);
  if (a) return a[1] + "-" + a[2] + "-" + a[3];
  if (b) return b[3] + "-" + b[2] + "-" + b[1];
  return String(s.created_at || "").slice(0, 10);
}
function semAcento(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
// "Combustivel - Diesel S-10" -> "Diesel S-10"; "Arla" -> "Arla 32"; outra categoria -> null (não é abastecimento)
export function combustivelDe(tipo) {
  const t = semAcento(tipo);
  if (/arla/.test(t)) return "Arla 32";
  if (!/^combust/.test(t)) return null;
  if (/s-?500/.test(t)) return "Diesel S-500";
  if (/diesel|s-?10/.test(t)) return "Diesel S-10";
  if (/etanol|alcool/.test(t)) return "Etanol";
  if (/gasolina/.test(t)) return "Gasolina";
  return String(tipo).split(" - ").slice(1).join(" - ").trim() || "Combustível";
}
function itemDespesa(s) {
  const comb = combustivelDe(texto(bruto(s, "12")));
  if (!comb) return null;
  const valor = numero(bruto(s, "16")), litros = numero(bruto(s, "14")), frTxt = texto(bruto(s, "13"));
  const colab = bruto(s, "11");
  return { despesa_id: String(s.id), excluida: s.status === "DELETED", data: dataDe(s), frota: normFrota(frTxt) || "", frota_txt: frTxt, obra: texto(bruto(s, "8")),
    colaborador: (Array.isArray(colab) ? colab.map(texto) : texto(colab).split(/\r?\n|<br\s*\/?>/i)).map(function (x) { return String(x).trim(); }).filter(Boolean)[0] || "",
    combustivel: comb, litros: litros, valor: valor, preco_litro: litros > 0 && valor > 0 ? Math.round(valor / litros * 1000) / 1000 : null,
    posto: texto(bruto(s, "21")), cnpj: texto(bruto(s, "24")), nf: texto(bruto(s, "26")) };
}
async function lerJotform(env, desde) {
  const base = String(env.JOTFORM_API || "https://api.jotform.com").replace(/\/$/, "");
  const filtro = encodeURIComponent(JSON.stringify({ "created_at:gt": somaDias(desde, -15) + " 00:00:00" }));
  // 1 leitura por sincronização (cota do Jotform): até 1000 respostas desde a janela
  const r = await fetch(base + "/form/" + FORM_ID + "/submissions?limit=1000&offset=0&orderby=created_at&filter=" + filtro, { headers: { APIKEY: env.JOTFORM_API_KEY } });
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!r.ok || !j || Number(j.responseCode) !== 200) { const e = new Error(r.status === 401 || (j && Number(j.responseCode) === 401) ? "sem_permissao" : "jotform_" + r.status); throw e; }
  return j.content || [];
}

// ---- ligação com autorização (km) e, sem ela, km do RDO/checklist do dia ----
function diaBR(iso) { const t = Date.parse(iso); return isFinite(t) ? new Date(t - 3 * 3600e3).toISOString().slice(0, 10) : String(iso || "").slice(0, 10); }
export function ligarKm(itens, auts, rdos, chks) {
  const usadas = {};
  const porFrota = {}; auts.forEach(function (a) { const f = normFrota(a.veiculo); if (!f) return; (porFrota[f] = porFrota[f] || []).push(Object.assign({ dia: diaBR(a.solicitado_em) }, a)); });
  // primeiro quem tem autorização no mesmo dia, depois ±1 dia (a mais próxima, não usada por outro)
  const ordem = itens.slice().sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : a.despesa_id < b.despesa_id ? -1 : 1; });
  [0, 1].forEach(function (dist) {
    ordem.forEach(function (it) {
      if (it.aut_numero || !it.frota || it.combustivel === "Arla 32") return;
      const c = (porFrota[it.frota] || []).filter(function (a) { return !usadas[a.numero] && Math.abs(difDias(a.dia, it.data)) === dist; })
        .sort(function (a, b) { return (a.solicitado_em < b.solicitado_em ? -1 : 1); })[0];
      if (!c) return;
      usadas[c.numero] = 1; it.aut_numero = c.numero;
      if (c.km > 0) { it.km = c.km; it.km_fonte = "autorizacao"; }
    });
  });
  ordem.forEach(function (it) {
    if (it.km != null || !it.frota || it.combustivel === "Arla 32") return;
    const ch = chks.filter(function (c) { return normFrota(c.frota) === it.frota && c.data_check === it.data && c.hodometro > 0; })[0];
    if (ch) { it.km = ch.hodometro; it.km_fonte = "checklist"; return; }
    const rd = rdos.filter(function (r) { return r.data_inicio === it.data && (normFrota(r.frota) === it.frota && r.km_inicial > 0 || r.frota_exec && normFrota(r.frota_exec) === it.frota && r.km_exec_inicial > 0); })[0];
    if (rd) { it.km = normFrota(rd.frota) === it.frota ? rd.km_inicial : rd.km_exec_inicial; it.km_fonte = "rdo"; }
  });
  return itens;
}

// ---- km/l e alertas (sobre o índice inteiro do veículo, para a média de 90 dias) ----
export function calcular(linhas, tanques) {
  const ativos = linhas.filter(function (l) { return !(l.alerta || "").includes("excluida"); });
  const porFrota = {};
  ativos.forEach(function (l) { if (l.frota && l.combustivel !== "Arla 32") (porFrota[l.frota] = porFrota[l.frota] || []).push(l); });
  const kml = {};
  Object.keys(porFrota).forEach(function (f) {
    const L = porFrota[f].sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : (a.km || 0) - (b.km || 0); });
    let ant = null;
    L.forEach(function (l) {
      if (l.km != null && l.km > 0) {
        if (ant && l.km > ant.km && l.litros > 0 && l.km - ant.km <= KM_DIA_MAX * Math.max(1, difDias(ant.data, l.data))) kml[l.id] = Math.round((l.km - ant.km) / l.litros * 100) / 100;
        ant = l;
      }
    });
  });
  const out = {};
  linhas.forEach(function (l) {
    const a = [];
    if ((l.alerta || "").includes("excluida")) { out[l.id] = { kml: null, alertas: ["excluida"] }; return; }
    if (!l.frota) a.push("sem_frota");
    if (l.frota && l.combustivel !== "Arla 32") {
      if (l.km == null) a.push("sem_km");
      const t = tanques[l.frota]; if (t > 0 && l.litros > t * 1.05) a.push("litros_acima_tanque");
      if ((porFrota[l.frota] || []).some(function (o) { return o.id !== l.id && o.data === l.data; })) a.push("dois_no_dia");
      const k = kml[l.id];
      if (k != null) {
        // referência = mediana do km/l do veículo em ±90 dias (mediana: um abastecimento estranho não puxa os outros para "fora")
        const ref = (porFrota[l.frota] || []).filter(function (o) { return kml[o.id] != null && Math.abs(difDias(o.data, l.data)) <= 90; }).map(function (o) { return kml[o.id]; }).sort(function (x, y) { return x - y; });
        if (ref.length >= 3) { const h = ref.length >> 1, m = ref.length % 2 ? ref[h] : (ref[h - 1] + ref[h]) / 2; if (Math.abs(k - m) > m * MARGEM_CONSUMO) a.push("consumo_fora"); }
      }
    }
    out[l.id] = { kml: kml[l.id] != null ? kml[l.id] : null, alertas: a };
  });
  return out;
}

// ---- sincronização (no máximo a cada 30 min, ou forçada pelo botão "Atualizar agora") ----
export async function sincronizarAbast(env, opc) {
  opc = opc || {};
  const db = env.DB; await garantirFrota(db);
  await db.prepare(CFG).run();
  const cfg = await db.prepare("SELECT valor FROM gestao_config WHERE chave = ?1").bind(CHAVE_SYNC).first().catch(function () { return null; });
  const ultima = cfg && cfg.valor ? cfg.valor : null;
  if (!opc.forcar && ultima && Date.now() - Date.parse(ultima) < INTERVALO_SYNC_MIN * 60e3) return { ok: true, feito: false, ultima: ultima };
  if (!env.JOTFORM_API_KEY) return { ok: false, feito: false, ultima: ultima, erro: "sem_chave", msg: "Falta a chave do Jotform (JOTFORM_API_KEY) no Cloudflare: o abastecimento mostra o que já foi lido." };
  const hoje = hojeBR(), desde = somaDias(hoje, -(opc.dias || DIAS_SYNC));
  let subs;
  try { subs = await lerJotform(env, desde); }
  catch (e) { return { ok: false, feito: false, ultima: ultima, erro: e.message, msg: e.message === "sem_permissao" ? "A chave do Jotform não tem acesso ao formulário." : "O Jotform não respondeu. O abastecimento mostra o que já foi lido." }; }
  const itens = subs.map(itemDespesa).filter(function (x) { return x && x.data >= desde; });
  const de1 = somaDias(desde, -1);
  const x = await db.batch([
    db.prepare("SELECT numero, veiculo, km, solicitado_em, status FROM autorizacoes WHERE tipo = 'Abastecimento' AND solicitado_em >= ?1").bind(de1),
    db.prepare("SELECT data_inicio, frota, km_inicial, frota_exec, km_exec_inicial FROM rdo WHERE data_inicio >= ?1").bind(de1),
    db.prepare("SELECT data_check, frota, hodometro FROM checklist WHERE data_check >= ?1").bind(de1)
  ]);
  const auts = (x[0].results || []).filter(function (a) { return !/negad|recus|cancel/i.test(a.status || ""); });
  ligarKm(itens.filter(function (i) { return !i.excluida; }), auts, x[1].results || [], x[2].results || []);
  const agoraIso = new Date().toISOString(), quem = opc.quem || "sincronização";
  const st = itens.map(function (i) {
    return db.prepare("INSERT INTO frota_abast (despesa_id, aut_numero, data, frota, obra, colaborador, combustivel, litros, valor, preco_litro, posto, cnpj, nf, km, km_fonte, alerta, sincronizado_em, atualizado_por) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18) ON CONFLICT(despesa_id) DO UPDATE SET aut_numero = excluded.aut_numero, data = excluded.data, frota = excluded.frota, " +
      "obra = excluded.obra, colaborador = excluded.colaborador, combustivel = excluded.combustivel, litros = excluded.litros, valor = excluded.valor, preco_litro = excluded.preco_litro, posto = excluded.posto, " +
      "cnpj = excluded.cnpj, nf = excluded.nf, km = CASE WHEN frota_abast.km_fonte = 'manual' THEN frota_abast.km ELSE excluded.km END, km_fonte = CASE WHEN frota_abast.km_fonte = 'manual' THEN 'manual' ELSE excluded.km_fonte END, " +
      "alerta = excluded.alerta, sincronizado_em = excluded.sincronizado_em, atualizado_por = excluded.atualizado_por")
      .bind(i.despesa_id, i.aut_numero || null, i.data, i.frota || null, i.obra, i.colaborador, i.combustivel, i.litros, i.valor, i.preco_litro, i.posto, i.cnpj, i.nf,
        i.km != null ? i.km : null, i.km != null ? i.km_fonte : null, i.excluida ? '["excluida"]' : null, agoraIso, quem);
  });
  await gravarLote(db, st);
  await recalcularAlertas(db, desde);
  await db.prepare("INSERT INTO gestao_config (chave, valor, atualizado_em, atualizado_por) VALUES (?1, ?2, ?2, ?3) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, atualizado_em = excluded.atualizado_em, atualizado_por = excluded.atualizado_por")
    .bind(CHAVE_SYNC, agoraIso, quem).run();
  return { ok: true, feito: true, ultima: agoraIso, lidas: itens.length };
}
async function recalcularAlertas(db, desde) {
  const r = await db.batch([
    db.prepare("SELECT * FROM frota_abast WHERE data >= ?1").bind(somaDias(desde, -120)),
    db.prepare("SELECT frota, tanque_l FROM frota_veiculos WHERE tanque_l > 0")
  ]);
  const L = r[0].results || [], T = {}; (r[1].results || []).forEach(function (v) { T[v.frota] = v.tanque_l; });
  const c = calcular(L, T);
  const st = L.filter(function (l) { return l.data >= desde; }).map(function (l) {
    const a = c[l.id].alertas.length ? JSON.stringify(c[l.id].alertas) : null;
    return a === (l.alerta || null) ? null : db.prepare("UPDATE frota_abast SET alerta = ?2 WHERE id = ?1").bind(l.id, a);
  }).filter(Boolean);
  await gravarLote(db, st);
}

// ---- consulta (lista + resumo do período) ----
function liga(st, a) { return st.bind.apply(st, a); }
function mesDe(d) { return String(d).slice(0, 7); }
function r2(n) { return Math.round(n * 100) / 100; }
export async function listarAbast(db, p) {
  await garantirFrota(db);
  const hoje = hojeBR(), de = p.de || somaDias(hoje, -90), ate = p.ate || hoje, f = p.frota || null;
  const r = await db.batch([
    db.prepare(CFG),
    liga(db.prepare("SELECT * FROM frota_abast WHERE data >= ?1 AND data <= ?2" + (f ? " AND frota = ?3" : "") + " ORDER BY data DESC, id DESC"), [de, ate].concat(f ? [f] : [])),
    liga(db.prepare("SELECT * FROM frota_abast WHERE data >= ?1 AND data < ?2" + (f ? " AND frota = ?3" : "")), [somaDias(de, -120), de].concat(f ? [f] : [])),
    db.prepare("SELECT frota, tanque_l, marca, modelo, placa FROM frota_veiculos"),
    db.prepare("SELECT valor FROM gestao_config WHERE chave = ?1").bind(CHAVE_SYNC)
  ]);
  r.shift();
  const L = r[0].results || [], antes = r[1].results || [], V = {}, T = {};
  (r[2].results || []).forEach(function (v) { V[v.frota] = v; if (v.tanque_l > 0) T[v.frota] = v.tanque_l; });
  const c = calcular(L.concat(antes), T);
  const linhas = L.map(function (l) {
    return Object.assign({}, l, { alertas: c[l.id].alertas, kml: c[l.id].kml, veiculo: l.frota && V[l.frota] ? [V[l.frota].marca, V[l.frota].modelo].filter(Boolean).join(" ") : "" });
  });
  const validas = linhas.filter(function (l) { return l.alertas.indexOf("excluida") < 0; });
  const meses = {};
  validas.forEach(function (l) {
    const m = meses[mesDe(l.data)] = meses[mesDe(l.data)] || { mes: mesDe(l.data), litros: 0, valor: 0, qtd: 0, km: 0 };
    m.litros += Number(l.litros) || 0; m.valor += Number(l.valor) || 0; m.qtd++;
  });
  // km rodado no mês (por veículo: maior - menor km do mês, somado)
  const kmMesFrota = {};
  validas.forEach(function (l) { if (l.km > 0 && l.frota) { const k = mesDe(l.data) + "|" + l.frota; const o = kmMesFrota[k] = kmMesFrota[k] || { min: l.km, max: l.km }; o.min = Math.min(o.min, l.km); o.max = Math.max(o.max, l.km); } });
  Object.keys(kmMesFrota).forEach(function (k) { const m = meses[k.split("|")[0]]; if (m) m.km += kmMesFrota[k].max - kmMesFrota[k].min; });
  const porMes = Object.keys(meses).sort().map(function (k) { const m = meses[k]; return { mes: m.mes, qtd: m.qtd, litros: r2(m.litros), valor: r2(m.valor), km: m.km, rs_km: m.km > 0 ? r2(m.valor / m.km) : null }; });
  const tot = validas.reduce(function (t, l) { t.litros += Number(l.litros) || 0; t.valor += Number(l.valor) || 0; return t; }, { litros: 0, valor: 0 });
  const K = validas.filter(function (l) { return l.kml != null; });
  const contAl = {}; validas.forEach(function (l) { l.alertas.forEach(function (a) { contAl[a] = (contAl[a] || 0) + 1; }); });
  return { de: de, ate: ate, hoje: hoje, ultima_sync: r[3].results && r[3].results[0] ? r[3].results[0].valor : null,
    resumo: { qtd: validas.length, litros: r2(tot.litros), valor: r2(tot.valor), preco_medio: tot.litros > 0 ? Math.round(tot.valor / tot.litros * 1000) / 1000 : null,
      kml_medio: K.length ? r2(K.reduce(function (s, l) { return s + l.kml; }, 0) / K.length) : null, alertas: contAl },
    por_mes: porMes, linhas: linhas };
}

function cel(v) { if (v == null) return ""; const s = String(v); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function dec(n, c) { return n == null || n === "" ? "" : Number(n).toFixed(c == null ? 2 : c).replace(".", ","); }
export function csvAbast(r) {
  const cab = ["Data", "Frota", "Veículo", "Combustível", "Litros", "Valor (R$)", "R$/litro", "Km", "Fonte do km", "Km/l", "Posto", "CNPJ", "NF", "Obra", "Colaborador", "Autorização", "Alertas", "Despesa (Jotform)"];
  const l = r.linhas.map(function (x) {
    return [x.data.split("-").reverse().join("/"), x.frota || "", x.veiculo, x.combustivel, dec(x.litros), dec(x.valor), dec(x.preco_litro, 3), x.km == null ? "" : x.km, x.km_fonte || "", dec(x.kml),
      x.posto, x.cnpj, x.nf, x.obra, x.colaborador, x.aut_numero || "", x.alertas.map(function (a) { return NOME_ALERTA[a] || a; }).join(", "), x.despesa_id].map(cel).join(";");
  });
  return "﻿" + [cab.join(";")].concat(l).join("\r\n");
}

// ---- canhoto (abastecimento feito no posto "no manual", sem cupom no Despesas) — 14/12/2026 ----
// O escritório digita o canhoto: data, combustível, litros, km (o mais importante), valor se tiver, posto e nº do canhoto.
// Fica em frota_abast com despesa_id "CANHOTO-…" e km_fonte "manual": a sincronização do Jotform nunca mexe nele.
// O valor é só informativo aqui (o custo real chega pela NF do posto no FX). Nada é apagado: "excluir" marca a linha como excluída.
export const COMBUSTIVEIS = ["Diesel S-10", "Diesel S-500", "Gasolina", "Etanol", "Arla 32"];
function numBR(v) {
  if (v == null || v === "") return null;
  let s = String(v).trim().replace(/\s/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "");   // "12.300" ou "1.234,5"
  s = s.replace(",", ".");
  const n = Number(s); return isFinite(n) ? n : NaN;
}
export async function novoCanhoto(db, d, quem) {
  await garantirFrota(db);
  const erros = [], f = normFrota(d.frota), data = /^\d{4}-\d{2}-\d{2}$/.test(String(d.data || "")) ? d.data : null, hoje = hojeBR();
  const litros = numBR(d.litros), valor = numBR(d.valor), km = numBR(d.km);
  const comb = COMBUSTIVEIS.indexOf(d.combustivel) >= 0 ? d.combustivel : null;
  if (!f) erros.push("Frota inválida.");
  if (!data || data > hoje || data < "2015-01-01") erros.push("Data inválida (não pode ser futura).");
  if (!comb) erros.push("Escolha o combustível.");
  if (!(litros > 0 && litros < 3000)) erros.push("Informe os litros do canhoto.");
  if (valor != null && !(valor >= 0 && valor < 100000)) erros.push("Valor inválido.");
  if (km != null && !(km > 0 && km < 5e6)) erros.push("Km inválido.");
  if (erros.length) return { ok: false, erro: "dados", msg: erros.join(" ") };
  const v = await db.prepare("SELECT frota, medidor FROM frota_veiculos WHERE frota = ?1").bind(f).first();
  if (!v) return { ok: false, erro: "nao_encontrado", msg: "Veículo " + f + " não encontrado." };
  if (!d.confirmar) {
    const ja = await db.prepare("SELECT id, data, litros, km, despesa_id FROM frota_abast WHERE frota = ?1 AND data = ?2 AND abs(coalesce(litros, 0) - ?3) < 0.5 AND coalesce(alerta, '') NOT LIKE '%excluida%' LIMIT 1").bind(f, data, litros).first();
    if (ja) return { ok: false, erro: "duplicado", msg: "Já existe um abastecimento deste veículo em " + data.split("-").reverse().join("/") + " com " + String(ja.litros).replace(".", ",") + " L" + (String(ja.despesa_id).indexOf("CANHOTO-") === 0 ? " (canhoto já lançado)" : " (cupom do Despesas)") + ". Se for outro abastecimento, confirme.", ja: ja };
  }
  const id = "CANHOTO-" + data.replace(/-/g, "") + "-" + f + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const txt = function (x, n) { x = String(x == null ? "" : x).trim(); return x ? x.slice(0, n) : null; };
  const k = km == null ? null : Math.round(km), agoraIso = new Date().toISOString();
  await db.batch([
    db.prepare("INSERT INTO frota_abast (despesa_id, aut_numero, data, frota, obra, colaborador, combustivel, litros, valor, preco_litro, posto, cnpj, nf, km, km_fonte, alerta, sincronizado_em, atualizado_por) " +
      "VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11, ?12, ?13, NULL, ?14, ?15)")
      .bind(id, data, f, txt(d.obra, 80), txt(d.colaborador, 80), comb, Math.round(litros * 1000) / 1000, valor == null ? null : Math.round(valor * 100) / 100,
        valor > 0 ? Math.round(valor / litros * 1000) / 1000 : null, txt(d.posto, 120), txt(d.canhoto, 40) ? "Canhoto " + txt(d.canhoto, 40) : "Canhoto", k, k == null ? null : "manual", agoraIso, quem || null),
    db.prepare("INSERT INTO frota_eventos (quando, quem, canal, ent, ref, frota, acao, detalhe) VALUES (?1, ?2, 'gestao', 'abast', ?3, ?4, 'canhoto', ?5)")
      .bind(agoraIso, quem || null, id, f, JSON.stringify({ data: data, combustivel: comb, litros: litros, valor: valor, km: k, posto: txt(d.posto, 120), canhoto: txt(d.canhoto, 40), obs: txt(d.obs, 200) }))
  ]);
  await recalcularAlertas(db, somaDias(data, -1));
  return { ok: true, despesa_id: id };
}
export async function excluirCanhoto(db, id, quem) {
  const a = await db.prepare("SELECT id, despesa_id, frota, data FROM frota_abast WHERE id = ?1").bind(Number(id) || 0).first();
  if (!a) return { ok: false, erro: "nao_encontrado", msg: "Abastecimento não encontrado." };
  if (String(a.despesa_id).indexOf("CANHOTO-") !== 0) return { ok: false, erro: "nao_e_canhoto", msg: "Só o canhoto lançado aqui pode ser excluído. O cupom se corrige no Despesas." };
  const agoraIso = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE frota_abast SET alerta = '[\"excluida\"]', atualizado_por = ?2 WHERE id = ?1").bind(a.id, quem || null),
    db.prepare("INSERT INTO frota_eventos (quando, quem, canal, ent, ref, frota, acao, detalhe) VALUES (?1, ?2, 'gestao', 'abast', ?3, ?4, 'canhoto_excluido', ?5)")
      .bind(agoraIso, quem || null, a.despesa_id, a.frota, JSON.stringify({ data: a.data }))
  ]);
  return { ok: true };
}
