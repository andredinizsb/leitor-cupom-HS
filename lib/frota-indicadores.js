// Indicadores da frota (parte 5). Regras em frota-arquitetura.md §4.4 e §4.5.
// Realizado = manutenções não excluídas, não "enviada", com Nota fiscal / O.S. (ou sem tipo). Estimado = orçamentos e OS abertas (nunca somado ao realizado).
// Disponibilidade = horas fora de "manutencao"/"indisponivel" pelos eventos de status (frota_eventos); antes do 1º evento vale o status_desde do veículo.
import { garantirFrota, hojeBR, somaDias, normFrota } from "./frota-base.js";

const ABERTAS = ["solicitada", "aguardando_orcamento", "aguardando_aprovacao", "aguardando_execucao", "em_andamento"];
const PARADO = { manutencao: 1, indisponivel: 1 };
function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function realizado(m) { return !m.excluido && m.situacao !== "enviada" && (!m.doc_tipo || m.doc_tipo === "Nota fiscal" || m.doc_tipo === "O.S."); }
function nome(v) { return [v.marca, v.modelo].filter(Boolean).join(" ") || v.descricao || ""; }
function igual(a, b) { return !b || String(a || "") === String(b); }
function ms(iso) { return Date.parse(String(iso).length <= 10 ? iso + "T03:00:00Z" : iso); }   // dia em horário de Brasília (UTC-3)
function meses(de, ate) { const L = []; let y = +de.slice(0, 4), m = +de.slice(5, 7); const fy = +ate.slice(0, 4), fm = +ate.slice(5, 7); while (y < fy || (y === fy && m <= fm)) { L.push(y + "-" + String(m).padStart(2, "0")); m++; if (m > 12) { m = 1; y++; } } return L; }

export async function indicadores(db, p) {
  await garantirFrota(db);
  const hoje = hojeBR();
  const de = /^\d{4}-\d{2}-\d{2}$/.test(p.de || "") ? p.de : somaDias(hoje, -365), ate = /^\d{4}-\d{2}-\d{2}$/.test(p.ate || "") && p.ate <= hoje ? p.ate : hoje;
  const r = await db.batch([
    db.prepare("SELECT frota, placa, marca, modelo, descricao, categoria, tipo, obra, responsavel, status, status_desde, ativo FROM frota_veiculos ORDER BY frota"),
    db.prepare("SELECT numero, frota, data, km, tipo, item, oficina, cnpj, doc_tipo, valor_total, situacao, excluido FROM frota_manut WHERE excluido = 0 AND data >= ?1 AND data <= ?2").bind(de, ate),
    db.prepare("SELECT numero, frota, titulo, etapa, prioridade, valor_orcado, parado, parado_desde, liberado_em, criado_em FROM frota_os WHERE etapa <> 'cancelada'"),
    db.prepare("SELECT frota, status FROM frota_pend WHERE status NOT IN ('Resolvida', 'Ciente - não corrigir')"),
    db.prepare("SELECT ref, quando, detalhe FROM frota_eventos WHERE ent = 'veiculo' AND acao = 'status' ORDER BY quando, id"),
    db.prepare("SELECT MIN(quando) AS q FROM frota_eventos")
  ]);
  const todos = r[0].results || [];
  const V = todos.filter(function (v) {
    return (igual(v.tipo, p.tipo) || igual(v.categoria, p.tipo)) && igual(v.categoria, p.categoria) && igual(v.obra, p.obra) && igual(v.responsavel, p.responsavel) && (!p.frota || v.frota === normFrota(p.frota));
  });
  const set = {}; V.forEach(function (v) { set[v.frota] = v; });
  const M = (r[1].results || []).filter(function (m) { return set[normFrota(m.frota)]; });
  const OS = (r[2].results || []).filter(function (o) { return set[o.frota]; });
  const P = (r[3].results || []).filter(function (x) { return set[normFrota(x.frota)]; });

  // custo
  const R = M.filter(realizado), E = M.filter(function (m) { return m.doc_tipo === "Orçamento"; });
  const total = r2(R.reduce(function (t, m) { return t + (Number(m.valor_total) || 0); }, 0));
  const L = meses(de, ate), pm = {}; L.forEach(function (k) { pm[k] = { mes: k, realizado: 0, estimado: 0, qtd: 0 }; });
  R.forEach(function (m) { const k = String(m.data).slice(0, 7); if (pm[k]) { pm[k].realizado += Number(m.valor_total) || 0; pm[k].qtd++; } });
  E.forEach(function (m) { const k = String(m.data).slice(0, 7); if (pm[k]) pm[k].estimado += Number(m.valor_total) || 0; });
  const osAb = OS.filter(function (o) { return ABERTAS.includes(o.etapa); });
  const estimadoOs = r2(osAb.reduce(function (t, o) { return t + (Number(o.valor_orcado) || 0); }, 0));
  const kMes = hoje.slice(0, 7); if (pm[kMes]) pm[kMes].estimado += estimadoOs;   // OS aberta entra como estimado do mês corrente
  const porMes = L.map(function (k) { return { mes: k, realizado: r2(pm[k].realizado), estimado: r2(pm[k].estimado), qtd: pm[k].qtd }; });

  const pv = {};
  R.forEach(function (m) {
    const f = normFrota(m.frota), x = pv[f] = pv[f] || { frota: f, nome: nome(set[f]), placa: set[f].placa || "", realizado: 0, qtd: 0, kmMin: null, kmMax: null };
    x.realizado += Number(m.valor_total) || 0; x.qtd++;
  });
  M.forEach(function (m) { const f = normFrota(m.frota), x = pv[f]; const k = Number(m.km) || 0; if (!x || !(k > 0)) return; x.kmMin = x.kmMin == null ? k : Math.min(x.kmMin, k); x.kmMax = x.kmMax == null ? k : Math.max(x.kmMax, k); });
  const porVeiculo = Object.keys(pv).map(function (f) {
    const x = pv[f], km = x.kmMax != null && x.kmMax > x.kmMin ? x.kmMax - x.kmMin : null;
    return { frota: f, nome: x.nome, placa: x.placa, realizado: r2(x.realizado), qtd: x.qtd, km_rodado: km, custo_km: km ? r2(x.realizado / km) : null };
  }).sort(function (a, b) { return b.realizado - a.realizado; });

  const pc = {};
  R.forEach(function (m) { const k = (m.tipo || "—") + "|" + (m.item || "Outros"); const x = pc[k] = pc[k] || { tipo: m.tipo || "—", item: m.item || "Outros", valor: 0, qtd: 0 }; x.valor += Number(m.valor_total) || 0; x.qtd++; });
  const porCategoria = Object.keys(pc).map(function (k) { return Object.assign(pc[k], { valor: r2(pc[k].valor) }); }).sort(function (a, b) { return b.valor - a.valor; });
  const prev = r2(R.filter(function (m) { return m.tipo === "Preventiva"; }).reduce(function (t, m) { return t + (Number(m.valor_total) || 0); }, 0));
  const corr = r2(total - prev);

  const pf = {};
  R.forEach(function (m) { const k = String(m.oficina || "Sem oficina").trim(); const x = pf[k] = pf[k] || { oficina: k, cnpj: m.cnpj || "", qtd: 0, valor: 0 }; x.qtd++; x.valor += Number(m.valor_total) || 0; if (!x.cnpj && m.cnpj) x.cnpj = m.cnpj; });
  const topFornecedores = Object.keys(pf).map(function (k) { return Object.assign(pf[k], { valor: r2(pf[k].valor) }); }).sort(function (a, b) { return b.qtd - a.qtd || b.valor - a.valor; }).slice(0, 15);

  // disponibilidade (veículos ativos)
  const t0 = ms(de), t1 = Math.min(ms(somaDias(ate, 1)), Date.now()), periodoH = Math.max(1, (t1 - t0) / 36e5);
  const ev = {}; (r[4].results || []).forEach(function (e) { let d = {}; try { d = JSON.parse(e.detalhe || "{}"); } catch (x) {} (ev[e.ref] = ev[e.ref] || []).push({ t: ms(e.quando), de: d.de, para: d.para }); });
  const disp = V.filter(function (v) { return v.status !== "inativo" && v.ativo !== 0; }).map(function (v) {
    const L2 = ev[v.frota] || [];
    let est, desde = t0, parado = 0;
    if (L2.length) { const antes = L2.filter(function (e) { return e.t <= t0; }); est = antes.length ? antes[antes.length - 1].para : L2[0].de; }
    else { const sd = v.status_desde ? ms(v.status_desde) : null; est = sd && sd > t0 ? "operacional" : v.status; if (sd && sd > t0 && sd < t1 && PARADO[v.status]) L2.push({ t: sd, de: "operacional", para: v.status }); }
    L2.filter(function (e) { return e.t > t0 && e.t < t1; }).forEach(function (e) { if (PARADO[est]) parado += e.t - desde; est = e.para; desde = e.t; });
    if (PARADO[est]) parado += t1 - desde;
    const h = Math.round(parado / 36e5);
    return { frota: v.frota, nome: nome(v), status: v.status, horas_parado: h, dias_parado: Math.round(h / 24 * 10) / 10, pct: Math.round((1 - h / periodoH) * 1000) / 10 };
  }).sort(function (a, b) { return a.pct - b.pct; });
  const dispGeral = disp.length ? Math.round(disp.reduce(function (t, x) { return t + x.pct; }, 0) / disp.length * 10) / 10 : null;

  const tempoParado = OS.filter(function (o) { return o.parado && o.parado_desde && ms(o.parado_desde) < t1 && (!o.liberado_em || ms(o.liberado_em) > t0); }).map(function (o) {
    const ini = ms(o.parado_desde), fim = o.liberado_em ? ms(o.liberado_em) : Date.now();
    return { numero: o.numero, frota: o.frota, titulo: o.titulo || "", parado_desde: o.parado_desde, liberado_em: o.liberado_em || null, dias: Math.round((fim - ini) / 864e5 * 10) / 10, em_aberto: !o.liberado_em };
  }).sort(function (a, b) { return b.dias - a.dias; });

  const nMeses = Math.max(1, Math.round(((ms(ate) - ms(de)) / 864e5 + 1) / 30.44));   // 12 meses = 12, mesmo pegando pedaço de 13 meses
  return {
    de: de, ate: ate, hoje: hoje, desde_eventos: r[5].results && r[5].results[0] && r[5].results[0].q ? String(r[5].results[0].q).slice(0, 10) : null,
    veiculos: V.length, meses: nMeses, custo_total: total, custo_medio_mensal: r2(total / nMeses), estimado_os: estimadoOs, estimado_orcamentos: r2(E.reduce(function (t, m) { return t + (Number(m.valor_total) || 0); }, 0)),
    prev_x_corr: { preventiva: prev, corretiva: corr, pct_preventiva: total ? Math.round(prev / total * 100) : null },
    realizadas: R.length, pendentes: { pendencias: P.length, os_abertas: osAb.length },
    disponibilidade_geral: dispGeral, tempo_parado_dias: Math.round(tempoParado.reduce(function (t, x) { return t + x.dias; }, 0) * 10) / 10,
    por_mes: porMes, por_veiculo: porVeiculo, por_categoria: porCategoria, top_veiculos: porVeiculo.slice(0, 10), top_fornecedores: topFornecedores,
    disponibilidade: disp, tempo_parado: tempoParado
  };
}

// CSV por quadro (";" e vírgula decimal, com BOM: abre direto no Excel)
const QUADROS = {
  por_mes: [["Mês", "mes"], ["Realizado (R$)", "realizado"], ["Estimado (R$)", "estimado"], ["Manutenções", "qtd"]],
  por_veiculo: [["Frota", "frota"], ["Veículo", "nome"], ["Placa", "placa"], ["Realizado (R$)", "realizado"], ["Manutenções", "qtd"], ["Km rodado (pelas manutenções)", "km_rodado"], ["Custo por km (R$)", "custo_km"]],
  por_categoria: [["Tipo", "tipo"], ["Item", "item"], ["Valor (R$)", "valor"], ["Manutenções", "qtd"]],
  top_fornecedores: [["Oficina / fornecedor", "oficina"], ["CNPJ", "cnpj"], ["Serviços", "qtd"], ["Valor (R$)", "valor"]],
  disponibilidade: [["Frota", "frota"], ["Veículo", "nome"], ["Status atual", "status"], ["Horas parado", "horas_parado"], ["Dias parado", "dias_parado"], ["Disponibilidade (%)", "pct"]],
  tempo_parado: [["OS", "numero"], ["Frota", "frota"], ["Serviço", "titulo"], ["Parado desde", "parado_desde"], ["Liberado em", "liberado_em"], ["Dias", "dias"]]
};
export function csvQuadro(ind, quadro) {
  const C = QUADROS[quadro];
  if (!C) return null;
  const c = function (v) { if (v == null) return ""; const s = typeof v === "number" ? String(v).replace(".", ",") : String(v); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const linhas = [C.map(function (x) { return c(x[0]); }).join(";")].concat((ind[quadro] || []).map(function (l) { return C.map(function (x) { return c(l[x[1]]); }).join(";"); }));
  return "﻿" + linhas.join("\r\n");
}
export const NOMES_QUADROS = Object.keys(QUADROS);
