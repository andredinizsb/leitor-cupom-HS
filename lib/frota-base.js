// HS Gestão · FROTA | Gestão de Ativos e Manutenção — base comum (parte 1 da reformulação, 10/12/2026).
// Contrato completo: nota "frota-arquitetura.md". Resumo:
// - frota_veiculos: um veículo por linha, chave = frota (texto de 3 dígitos). Placa/marca/modelo/ano/categoria/descrição/valor_km
//   são da PLANILHA (tFrota) e chegam por POST /api/fotos/frota-planilha; o resto (status, obra, responsável, chassi...) é do APP.
// - Nada é apagado: veículo sai como "inativo"; tudo que muda grava uma linha em frota_eventos (auditoria).
// - Tabelas e colunas novas são criadas aqui (garantirFrota), sem apagar nem renomear nada das tabelas que já existem.
// - Limite do plano grátis do D1 (poucas consultas por chamada): leitura em lote e gravação com db.batch.
import { txt, num, agora } from "./aut.js";
import { frotaDe, dia, garantirOrigem, FROTA_ANTIGA, TIPOS_MANUT, TIPOS_DOC, SEM_VENC } from "./frota.js";

export const STATUS_VEIC = ["operacional", "manutencao", "indisponivel", "inativo"];
export const NOME_STATUS = { operacional: "Operacional", manutencao: "Em manutenção", indisponivel: "Indisponível", inativo: "Inativo" };
export const TIPOS_VEIC = ["Leve", "Caminhão", "Munck/Guindauto", "Máquina", "Equipamento", "Reboque"];
export const MEDIDORES = ["km", "h", "km+h"];
export const CAMPOS_PLANILHA = ["placa", "marca", "modelo", "ano", "categoria", "descricao", "valor_km"];
// campos que o escritório edita na ficha (dono = app)
export const CAMPOS_APP = ["tipo", "patrimonio", "chassi", "renavam", "cor", "combustivel", "medidor", "tanque_l", "aquisicao_data", "aquisicao_obs", "obra", "responsavel"];
export const CATEGORIAS_DOC = ["Documento do veículo", "Seguro", "Laudo", "Certificado", "ART", "Licença/Autorização", "Outro"];
const PEND_FECHADA = ["Resolvida", "Ciente - não corrigir"];
const OS_FECHADA = ["concluida", "cancelada"];
export const AVISO_KM = 1000, AVISO_DIAS = 30, DOC_AVISO_DIAS = 30, SEM_MEDICAO_DIAS = 60, KM_DIA_MAX = 3000, JANELA_MEDICAO = 120, KM_VIZINHAS = 7, KM_MARGEM = 0.15;

const SQL_TABELAS = [
  "CREATE TABLE IF NOT EXISTS frota_veiculos (frota TEXT PRIMARY KEY, legado TEXT, placa TEXT, marca TEXT, modelo TEXT, ano TEXT, categoria TEXT, descricao TEXT, valor_km REAL, planilha_em TEXT, " +
    "tipo TEXT, patrimonio TEXT, chassi TEXT, renavam TEXT, cor TEXT, combustivel TEXT, medidor TEXT DEFAULT 'km', tanque_l REAL, aquisicao_data TEXT, aquisicao_obs TEXT, obra TEXT, responsavel TEXT, " +
    "status TEXT DEFAULT 'operacional', status_motivo TEXT, status_desde TEXT, km_atual INTEGER, horimetro_atual REAL, medicao_em TEXT, medicao_fonte TEXT, foto_id INTEGER, " +
    "origem TEXT DEFAULT 'planilha', ativo INTEGER DEFAULT 1, criado_em TEXT, criado_por TEXT, atualizado_em TEXT, atualizado_por TEXT)",
  "CREATE TABLE IF NOT EXISTS frota_os (numero TEXT PRIMARY KEY, frota TEXT NOT NULL, obra TEXT, titulo TEXT, descricao TEXT, tipo TEXT, prioridade TEXT DEFAULT 'Média', etapa TEXT DEFAULT 'solicitada', " +
    "origem TEXT, solicitante TEXT, responsavel TEXT, pend_ids TEXT, prev_itens TEXT, oficina TEXT, cnpj TEXT, valor_orcado REAL, aprovado_por TEXT, aprovado_em TEXT, previsto_para TEXT, " +
    "parado INTEGER DEFAULT 0, parado_desde TEXT, liberado_em TEXT, man_numero TEXT, cancel_motivo TEXT, criado_em TEXT, criado_por TEXT, atualizado_em TEXT, atualizado_por TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_os_frota ON frota_os(frota, etapa)",
  "CREATE TABLE IF NOT EXISTS frota_plano (id INTEGER PRIMARY KEY AUTOINCREMENT, aplica_a TEXT NOT NULL, item TEXT NOT NULL, intervalo_km INTEGER, intervalo_dias INTEGER, intervalo_h REAL, " +
    "aviso_km INTEGER, aviso_dias INTEGER, obs TEXT, origem TEXT DEFAULT 'planilha', ativo INTEGER DEFAULT 1, atualizado_em TEXT, atualizado_por TEXT, UNIQUE(aplica_a, item))",
  "CREATE TABLE IF NOT EXISTS frota_eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, quem TEXT, canal TEXT, ent TEXT NOT NULL, ref TEXT NOT NULL, frota TEXT, acao TEXT NOT NULL, detalhe TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_ev_ref ON frota_eventos(ent, ref)",
  "CREATE INDEX IF NOT EXISTS ix_ev_frota ON frota_eventos(frota, quando)",
  "CREATE TABLE IF NOT EXISTS frota_acessorios (id INTEGER PRIMARY KEY AUTOINCREMENT, frota TEXT NOT NULL, tipo TEXT, identificacao TEXT, capacidade TEXT, medida TEXT, fabricante TEXT, " +
    "inspecao_em TEXT, validade TEXT, situacao TEXT DEFAULT 'Apto', laudo_doc_id INTEGER, obs TEXT, ativo INTEGER DEFAULT 1, atualizado_em TEXT, atualizado_por TEXT)",
  "CREATE TABLE IF NOT EXISTS frota_abast (id INTEGER PRIMARY KEY AUTOINCREMENT, despesa_id TEXT UNIQUE, aut_numero TEXT, data TEXT, frota TEXT, obra TEXT, colaborador TEXT, combustivel TEXT, " +
    "litros REAL, valor REAL, preco_litro REAL, posto TEXT, cnpj TEXT, nf TEXT, km INTEGER, km_fonte TEXT, alerta TEXT, sincronizado_em TEXT, atualizado_por TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_abast_frota ON frota_abast(frota, data)",
  // 11/12/2026: leituras de km que a planilha manda (BaseKM = RDO; Checklist) — uma linha por leitura, sem repetir
  "CREATE TABLE IF NOT EXISTS frota_km (id INTEGER PRIMARY KEY AUTOINCREMENT, frota TEXT NOT NULL, data TEXT NOT NULL, km INTEGER, horimetro REAL, fonte TEXT, chave TEXT UNIQUE, recebido_em TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_km_frota ON frota_km(frota, data)"
];
// colunas novas em tabelas que já existem (ADD COLUMN em try: se já existir, segue)
const COLUNAS_NOVAS = [
  ["frota_manut", ["obra TEXT", "horimetro REAL", "os_numero TEXT", "itens_plano TEXT", "situacao TEXT", "canal TEXT", "validado_por TEXT", "validado_em TEXT", "ia_job INTEGER",
    "duvidas TEXT", "atualizado_em TEXT", "atualizado_por TEXT", "planilha_em TEXT"]],
  ["frota_pend", ["os_numero TEXT", "foto_ids TEXT"]],
  ["frota_docs", ["origem TEXT", "chave_ext TEXT", "arquivo_id INTEGER", "ia_job INTEGER", "categoria TEXT", "obrigatorio_locacao INTEGER"]],
  ["frota_arquivos", ["etapa TEXT", "legenda TEXT", "criado_por TEXT", "origem TEXT", "sumiu_em TEXT"]]
];
const SQL_DEPOIS = ["CREATE UNIQUE INDEX IF NOT EXISTS ux_docs_chave_ext ON frota_docs(chave_ext)"];

let pronto = false;
export async function garantirFrota(db) {
  if (pronto) return;
  await garantirOrigem(db);
  for (const s of SQL_TABELAS) await db.prepare(s).run();
  for (const t of COLUNAS_NOVAS) for (const c of t[1]) { try { await db.prepare("ALTER TABLE " + t[0] + " ADD COLUMN " + c).run(); } catch (e) {} }
  for (const s of SQL_DEPOIS) { try { await db.prepare(s).run(); } catch (e) {} }
  pronto = true;
}
export function _reiniciar() { pronto = false; }   // só para testes

// ---------- utilidades ----------
export function hojeBR() { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); }
export function somaDias(iso, n) { const t = Date.parse(iso + "T12:00:00Z"); return isFinite(t) ? new Date(t + n * 864e5).toISOString().slice(0, 10) : null; }
export function difDias(a, b) { return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5); }
export function norm(s) { return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim(); }
// "011" | 11 | "81010" | "064 BNK8D82 Munck" -> "011"; inválido -> ""
export function normFrota(v) {
  const s = String(v == null ? "" : v).trim();
  if (/^\d{1,3}$/.test(s)) return s.padStart(3, "0");
  if (FROTA_ANTIGA[s]) return FROTA_ANTIGA[s];
  return frotaDe(s).frota || "";
}
export function legadoDe(frota) { return Object.keys(FROTA_ANTIGA).find(function (k) { return FROTA_ANTIGA[k] === frota; }) || null; }
// data da planilha: "2026-12-10", "10/12/2026", número serial do Excel (46000) ou "2026-12-10T..." -> "AAAA-MM-DD" | null
export function dataIso(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number" || /^\d{5}(\.\d+)?$/.test(String(v))) { const n = Number(v); return n > 20000 && n < 80000 ? new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10) : null; }
  const s = String(v).trim(), a = /^(\d{4})-(\d{2})-(\d{2})/.exec(s), b = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (a) return a[1] + "-" + a[2] + "-" + a[3];
  if (b) return b[3] + "-" + b[2].padStart(2, "0") + "-" + b[1].padStart(2, "0");
  return null;
}
function inteiroOuNull(v) { const n = num(v); return n == null ? null : Math.round(n); }
function json(v) { try { return JSON.parse(v || "null"); } catch (e) { return null; } }
function lote(arr, n) { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; }
export async function gravarLote(db, stmts) { for (const g of lote(stmts, 80)) if (g.length) await db.batch(g); }

// ---------- auditoria ----------
export function stmtEvento(db, e) {
  return db.prepare("INSERT INTO frota_eventos (quando, quem, canal, ent, ref, frota, acao, detalhe) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)")
    .bind(e.quando || agora(), e.quem || "", e.canal || "gestao", e.ent, String(e.ref), e.frota || null, e.acao, e.detalhe == null ? null : (typeof e.detalhe === "string" ? e.detalhe : JSON.stringify(e.detalhe)));
}
export async function evento(db, e) { await stmtEvento(db, e).run(); }
// {campo:[antes, depois]} só do que mudou
export function diferencas(antes, depois, campos) {
  const d = {};
  campos.forEach(function (c) {
    if (!(c in depois)) return;
    const a = antes ? antes[c] : null, b = depois[c];
    if (String(a == null ? "" : a) !== String(b == null ? "" : b)) d[c] = [a == null ? null : a, b == null ? null : b];
  });
  return d;
}

// ---------- km / horímetro atual ----------
// maior leitura plausível entre manutenções, checklists, RDO e lançamentos manuais/planilha (eventos "medicao") dos últimos 120 dias.
// Plausível = até 3.000 km por dia corrido depois da última leitura aceita (descarta digitação errada).
// leituras de km/horímetro dos últimos JANELA_MEDICAO dias, de todas as fontes:
//   manutenções, checklist e RDO do app, medição manual, leituras da planilha (frota_km: BaseKM e Checklist) e km da autorização de abastecimento.
// 11/12/2026: o km atual é a leitura MAIS RECENTE que combina com as vizinhas (±15% da mediana das 7 leituras em volta, por data).
//   Antes era a maior leitura, e um erro de digitação alto (ex.: 59.797.038) travava o valor. As que não combinam vão para "descartadas".
export function escolherKm(rs) {
  const L = rs.filter(function (r) { return r.km != null; }).sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : a.km - b.km; });
  const meia = KM_VIZINHAS >> 1, boas = [], descartadas = [];
  L.forEach(function (r, i) {
    const viz = L.slice(Math.max(0, i - meia), i + meia + 1).map(function (x) { return x.km; }).sort(function (a, b) { return a - b; });
    const n = viz.length, med = n % 2 ? viz[n >> 1] : (viz[n / 2 - 1] + viz[n / 2]) / 2;
    // com 1 ou 2 leituras não há como julgar: vale a leitura (2 leituras muito diferentes: as duas "combinam" com a média)
    if (n < 3 || Math.abs(r.km - med) <= med * KM_MARGEM) boas.push(r); else descartadas.push(r);
  });
  return { km: boas.length ? boas[boas.length - 1] : null, boas: boas, descartadas: descartadas };
}
export async function medicoes(db, frotaUnica) {
  const desde = somaDias(hojeBR(), -JANELA_MEDICAO), L = {};
  const add = function (fr, data, km, h, fonte) {
    fr = normFrota(fr); if (!fr || !data) return;
    km = km == null || km === "" ? null : Number(km); h = h == null || h === "" ? null : Number(h);
    if ((km == null || !(km > 0)) && (h == null || !(h > 0))) return;
    (L[fr] = L[fr] || []).push({ data: String(data).slice(0, 10), km: km > 0 ? Math.round(km) : null, h: h > 0 ? h : null, fonte: fonte });
  };
  const fr = frotaUnica ? " AND frota = ?2" : "";
  const bind = function (st) { return frotaUnica ? st.bind(desde, frotaUnica) : st.bind(desde); };
  const res = await db.batch([
    bind(db.prepare("SELECT frota, data, km, horimetro FROM frota_manut WHERE excluido = 0 AND data >= ?1" + fr)),
    db.prepare("SELECT frota, data_check, hodometro FROM checklist WHERE data_check >= ?1").bind(desde),
    db.prepare("SELECT frota, frota_exec, data_inicio, km_inicial, km_final, km_exec_inicial, km_exec_final FROM rdo WHERE data_inicio >= ?1").bind(desde),
    bind(db.prepare("SELECT frota, detalhe FROM frota_eventos WHERE acao = 'medicao' AND quando >= ?1" + fr)),
    bind(db.prepare("SELECT frota, data, km, horimetro, fonte FROM frota_km WHERE data >= ?1" + fr)),
    bind(db.prepare("SELECT frota, data, km, horimetro, fonte FROM frota_km WHERE data < ?1" + fr))
  ]);
  (res[0].results || []).forEach(function (r) { add(r.frota, r.data, r.km, r.horimetro, "manutenção"); });
  (res[1].results || []).forEach(function (r) { add(r.frota, r.data_check, r.hodometro, null, "checklist"); });
  // 11/12/2026: km inicial E final do RDO (o consumo usa o km do dia do abastecimento)
  (res[2].results || []).forEach(function (r) {
    add(r.frota, r.data_inicio, r.km_inicial, null, "RDO"); add(r.frota, r.data_inicio, r.km_final, null, "RDO");
    if (r.frota_exec) { add(r.frota_exec, r.data_inicio, r.km_exec_inicial, null, "RDO"); add(r.frota_exec, r.data_inicio, r.km_exec_final, null, "RDO"); }
  });
  (res[3].results || []).forEach(function (r) { const d = json(r.detalhe) || {}; add(r.frota, d.data, d.km, d.horimetro, d.fonte || "manual"); });
  (res[4].results || []).forEach(function (r) { add(r.frota, r.data, r.km, r.horimetro, r.fonte || "planilha"); });
  // km informado na autorização de abastecimento (a tabela é do módulo de autorizações: se ainda não existir, segue sem ela)
  try {
    const a = await db.prepare("SELECT veiculo, km, solicitado_em, status FROM autorizacoes WHERE tipo = 'Abastecimento' AND km > 0 AND solicitado_em >= ?1").bind(desde).all();
    (a.results || []).forEach(function (r) { if (!/negad|recus|cancel/i.test(r.status || "")) add(r.veiculo, diaLocal(r.solicitado_em), r.km, null, "autorização"); });
  } catch (e) {}
  // 14/12/2026: km digitado pelo escritório no abastecimento (canhoto do posto, ou km corrigido na aba Abastecimento)
  try {
    const c = await bind(db.prepare("SELECT frota, data, km, despesa_id FROM frota_abast WHERE km_fonte = 'manual' AND km > 0 AND data >= ?1 AND coalesce(alerta, '') NOT LIKE '%excluida%'" + fr)).all();
    (c.results || []).forEach(function (r) { add(r.frota, r.data, r.km, null, String(r.despesa_id).indexOf("CANHOTO-") === 0 ? "canhoto" : "abastecimento"); });
  } catch (e) {}
  // 11/12/2026: veículo sem leitura de km (ou de horímetro) nos 120 dias usa as últimas leituras antigas da planilha (frota_km), cada medidor por si;
  // a saúde já avisa "sem leitura há mais de 60 dias"
  const temKm = {}, temH = {};
  Object.keys(L).forEach(function (f) { L[f].forEach(function (x) { if (x.km != null) temKm[f] = 1; if (x.h != null) temH[f] = 1; }); });
  (res[5].results || []).forEach(function (r) {
    const f = normFrota(r.frota); if (!f) return;
    const k = temKm[f] ? null : r.km, h = temH[f] ? null : r.horimetro;
    if (k != null || h != null) add(r.frota, r.data, k, h, r.fonte || "planilha");
  });
  const out = {};
  Object.keys(L).forEach(function (f) {
    if (frotaUnica && f !== frotaUnica) return;
    const rs = L[f], e = escolherKm(rs);
    let h = null;
    rs.forEach(function (r) { if (r.h != null && (!h || r.h >= h.h)) h = r; });
    const km = e.km;
    out[f] = { km: km ? km.km : null, km_em: km ? km.data : null, km_fonte: km ? km.fonte : null, horimetro: h ? h.h : null, h_em: h ? h.data : null, h_fonte: h ? h.fonte : null,
      descartadas: e.descartadas, leituras: e.boas };
  });
  return out;
}
// data/hora gravada em UTC ("2026-12-10T13:05:00.000Z") -> dia em Brasília; "2026-12-10" fica como está
function diaLocal(v) { const s = String(v || ""); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const t = Date.parse(s); return isFinite(t) ? new Date(t - 3 * 3600e3).toISOString().slice(0, 10) : s.slice(0, 10); }

// ---------- preventiva ----------
// plano que vale para o veículo: frota > categoria > "Todos" (o mais específico vence, por item)
export function planoDoVeiculo(v, planos) {
  // parte PL (11/12): mesma regra da consulta StatusManutencao da planilha: "Aplica a" pode ter vários alvos ("Caminhonete;Carro");
  // frota > categoria que COMEÇA com o alvo ("Caminhão Munck" casa com "Caminhão") ou modelo/tipo igual (empilhadeira) > Todos/TODAS
  const cat = norm(v.categoria), mod = norm(v.modelo), tip = norm(v.tipo);
  const porItem = {}, peso = function (p) {
    const al = String(p.aplica_a || "").split(/[;,]/).map(function (x) { return norm(x); }).filter(Boolean);
    if (al.some(function (x) { return x === norm(v.frota) || normFrota(x) === v.frota && /^\d{1,3}$/.test(x); })) return 3;
    if (al.some(function (x) { return (cat && cat.indexOf(x) === 0) || x === mod || x === tip; })) return 2;
    return al.some(function (x) { return x === "todos" || x === "todas"; }) ? 1 : 0;
  };
  planos.forEach(function (p) {
    if (!p.ativo) return;
    const w = peso(p); if (!w) return;
    const k = norm(p.item);
    if (!porItem[k] || w > porItem[k].w) porItem[k] = { w: w, p: p };
  });
  return Object.keys(porItem).map(function (k) { return porItem[k].p; });
}
function atende(m, item) {
  const k = norm(item);
  if (norm(m.item) === k) return true;
  const L = json(m.itens_plano);
  return Array.isArray(L) && L.some(function (x) { return norm(x) === k; });
}
// situação de cada item do plano: vencida | proxima | em_dia | sem_historico (vale o pior entre km, dias e horas)
// 11/12: "Manutenção Corretiva" não tem previsão: situação "corretiva", com a última corretiva (tipo Corretiva) e o serviço feito no motivo
export function statusPreventiva(v, planos, manuts, med, hoje) {
  hoje = hoje || hojeBR();
  const kmAt = med && med.km != null ? med.km : v.km_atual, hAt = med && med.horimetro != null ? med.horimetro : v.horimetro_atual;
  const doVeic = manuts.filter(function (m) { return m.frota === v.frota && !m.excluido && m.situacao !== "enviada"; });
  return planoDoVeiculo(v, planos).map(function (p) {
    if (/corretiv/.test(norm(p.item))) {
      const c = doVeic.filter(function (m) { return atende(m, p.item) || /corretiv/.test(norm(m.tipo)); }).sort(function (a, b) { return a.data < b.data ? 1 : a.data > b.data ? -1 : (a.numero < b.numero ? 1 : -1); })[0] || null;
      return { item: p.item, aplica_a: p.aplica_a, origem: p.origem, plano_id: p.id, intervalo_km: null, intervalo_dias: null, intervalo_h: null,
        ultima: c ? { numero: c.numero, data: c.data, km: c.km, horimetro: c.horimetro, oficina: c.oficina || "" } : null, proxima: {}, falta: {}, situacao: "corretiva",
        motivo: c ? "Serviço: " + String(c.servico || c.item || "não informado").slice(0, 200) : "nenhuma corretiva registrada" };
    }
    const ex = doVeic.filter(function (m) { return atende(m, p.item); }).sort(function (a, b) { return a.data < b.data ? 1 : -1; })[0] || null;
    const r = { item: p.item, aplica_a: p.aplica_a, origem: p.origem, plano_id: p.id, intervalo_km: p.intervalo_km, intervalo_dias: p.intervalo_dias, intervalo_h: p.intervalo_h,
      ultima: ex ? { numero: ex.numero, data: ex.data, km: ex.km, horimetro: ex.horimetro, oficina: ex.oficina || "" } : null, proxima: {}, falta: {}, situacao: "sem_historico", motivo: "" };
    const nivel = { em_dia: 1, proxima: 2, vencida: 3 }; let pior = 0, motivo = "";
    const avalia = function (falta, aviso, rotulo, unid) {
      if (falta == null) return;
      const s = falta <= 0 ? "vencida" : falta <= aviso ? "proxima" : "em_dia";
      if (nivel[s] > pior) { pior = nivel[s]; motivo = falta <= 0 ? rotulo + " vencida há " + Math.abs(falta).toLocaleString("pt-BR") + " " + unid : "faltam " + falta.toLocaleString("pt-BR") + " " + unid; }
    };
    const baseData = ex ? ex.data : v.aquisicao_data || null;
    if (p.intervalo_km && ex && ex.km != null && kmAt != null) {
      r.proxima.km = ex.km + p.intervalo_km; r.falta.km = r.proxima.km - kmAt;
      avalia(r.falta.km, p.aviso_km || Math.min(AVISO_KM, Math.round(p.intervalo_km * 0.2)), "por km:", "km");
    }
    if (p.intervalo_dias && baseData) {
      r.proxima.data = somaDias(baseData, p.intervalo_dias); r.falta.dias = difDias(hoje, r.proxima.data);
      avalia(r.falta.dias, p.aviso_dias || Math.min(AVISO_DIAS, Math.round(p.intervalo_dias * 0.2)), "por data:", "dias");
    }
    if (p.intervalo_h && ex && ex.horimetro != null && hAt != null) {
      r.proxima.horimetro = ex.horimetro + p.intervalo_h; r.falta.horas = Math.round((r.proxima.horimetro - hAt) * 10) / 10;
      avalia(r.falta.horas, p.aviso_h || Math.max(1, Math.round(p.intervalo_h * 0.1)), "por horímetro:", "h");
    }
    if (pior) { r.situacao = pior === 3 ? "vencida" : pior === 2 ? "proxima" : "em_dia"; r.motivo = motivo; }
    else r.motivo = ex ? "sem leitura atual de km/horímetro para comparar" : "sem histórico: registre a última execução";
    return r;
  });
}

// ---------- documentos e acessórios ----------
export function situacaoValidade(venc, semVenc, hoje) {
  if (semVenc || !venc || venc === SEM_VENC) return "sem_vencimento";
  const d = dataIso(venc); if (!d) return "sem_vencimento";
  const f = difDias(hoje || hojeBR(), d);
  return f < 0 ? "vencido" : f <= DOC_AVISO_DIAS ? "a_vencer" : "em_dia";
}

// caminhões (munck, cesto, reboque) são alugados: seguro vencido é crítico; carro e caminhonete: só atenção
export function veiculoPesado(v) { return /caminhao|munck|guind|cesto|reboque|carreta/.test(norm((v.tipo || "") + " " + (v.categoria || ""))); }
export function nivelDocVencido(v, d) { return /seguro/.test(norm(d.documento)) && !veiculoPesado(v) ? "warn" : "danger"; }

// ---------- saúde do veículo (selo verde/amarelo/vermelho/cinza com os motivos) ----------
export function saudeVeiculo(v, x, hoje) {
  hoje = hoje || hojeBR();
  const motivos = [];   // {nivel: 'danger'|'warn', texto}
  const m = function (n, t) { motivos.push({ nivel: n, texto: t }); };
  if (v.status === "inativo" || v.ativo === 0) return { saude: "neutral", motivos: [{ nivel: "neutral", texto: "Inativo" + (v.status_motivo ? ": " + v.status_motivo : "") }] };
  if (v.status === "indisponivel") m("danger", "Indisponível" + (v.status_motivo ? ": " + v.status_motivo : ""));
  if (v.status === "manutencao") m("warn", "Em manutenção" + (v.status_motivo ? ": " + v.status_motivo : ""));
  (x.prev || []).forEach(function (p) { if (p.situacao === "vencida") m("danger", p.item + ": " + p.motivo); else if (p.situacao === "proxima") m("warn", p.item + ": " + p.motivo); });
  (x.docs || []).forEach(function (d) {
    const s = situacaoValidade(d.vencimento, d.sem_vencimento, hoje);
    if (s === "vencido") m(nivelDocVencido(v, d), d.documento + " vencido (" + d.vencimento + ")"); else if (s === "a_vencer") m("warn", d.documento + " vence em " + difDias(hoje, dataIso(d.vencimento)) + " dias");
  });
  (x.acessorios || []).forEach(function (a) {
    if (a.situacao === "Reprovado") m("danger", (a.tipo || "Acessório") + " " + (a.identificacao || "") + " reprovado");
    const s = situacaoValidade(a.validade, false, hoje);
    if (s === "vencido") m("danger", (a.tipo || "Acessório") + " " + (a.identificacao || "") + ": inspeção vencida"); else if (s === "a_vencer") m("warn", (a.tipo || "Acessório") + " " + (a.identificacao || "") + ": inspeção vence logo");
  });
  (x.pend || []).forEach(function (p) { m(p.prioridade === "Alta" || p.prioridade === "Crítica" ? "danger" : "warn", "Pendência: " + p.pendencia); });
  if (x.enviadas) m("warn", x.enviadas + " manutenção(ões) do Campo a validar");
  const temD = motivos.some(function (k) { return k.nivel === "danger"; }), temW = motivos.length > 0;
  let saude = temD ? "danger" : temW ? "warn" : "ok";
  const med = x.med || {}, ult = med.km_em || med.h_em || v.medicao_em;
  if (saude === "ok" && (!ult || difDias(String(ult).slice(0, 10), hoje) > SEM_MEDICAO_DIAS)) { saude = "neutral"; motivos.push({ nivel: "neutral", texto: "Sem leitura de km/horímetro há mais de " + SEM_MEDICAO_DIAS + " dias" }); }
  motivos.sort(function (a, b) { const o = { danger: 0, warn: 1, neutral: 2 }; return o[a.nivel] - o[b.nivel]; });
  return { saude: saude, motivos: motivos };
}

// ---------- lista de veículos com o resumo (uma ida ao banco em lote) ----------
function custoValido(m) { return !m.excluido && m.situacao !== "enviada" && (!m.doc_tipo || m.doc_tipo === "Nota fiscal" || m.doc_tipo === "O.S."); }
export async function carregarFrota(db, opc) {
  opc = opc || {};
  const hoje = hojeBR(), de = opc.de || somaDias(hoje, -365), ate = opc.ate || hoje, f = opc.frota || null;
  const w = f ? " WHERE frota = ?1" : "", b = function (st) { return f ? st.bind(f) : st; };
  const r = await db.batch([
    b(db.prepare("SELECT * FROM frota_veiculos" + w + " ORDER BY frota")),
    db.prepare("SELECT * FROM frota_plano WHERE ativo = 1"),
    b(db.prepare("SELECT numero, frota, data, km, horimetro, tipo, item, itens_plano, situacao, doc_tipo, valor_total, excluido, oficina, servico FROM frota_manut WHERE excluido = 0" + (f ? " AND frota = ?1" : ""))),
    b(db.prepare("SELECT id, frota, veiculo, documento, numero, emissao, vencimento, sem_vencimento, responsavel, categoria, obrigatorio_locacao, arquivo_id FROM frota_docs WHERE ativo = 1" + (f ? " AND frota = ?1" : ""))),
    b(db.prepare("SELECT id, frota, pendencia, prioridade, status, aberta_em, os_numero FROM frota_pend WHERE status NOT IN ('Resolvida', 'Ciente - não corrigir')" + (f ? " AND frota = ?1" : ""))),
    b(db.prepare("SELECT numero, frota, etapa, prioridade, titulo, parado FROM frota_os WHERE etapa NOT IN ('concluida', 'cancelada')" + (f ? " AND frota = ?1" : ""))),
    b(db.prepare("SELECT * FROM frota_acessorios WHERE ativo = 1" + (f ? " AND frota = ?1" : "")))
  ]);
  const V = r[0].results || [], planos = r[1].results || [], manuts = r[2].results || [], docs = r[3].results || [], pend = r[4].results || [], os = r[5].results || [], aces = r[6].results || [];
  const med = await medicoes(db, f);
  const grupo = function (L) { const g = {}; L.forEach(function (x) { const k = normFrota(x.frota); (g[k] = g[k] || []).push(x); }); return g; };
  const gD = grupo(docs), gP = grupo(pend), gO = grupo(os), gA = grupo(aces), gM = grupo(manuts);
  const atualizar = [];
  const lista = V.map(function (v) {
    const mm = gM[v.frota] || [], md = med[v.frota] || {};
    const prev = statusPreventiva(v, planos, mm, md, hoje);
    const enviadas = mm.filter(function (m) { return m.situacao === "enviada"; }).length;
    const s = saudeVeiculo(v, { prev: prev, docs: gD[v.frota], acessorios: gA[v.frota], pend: gP[v.frota], enviadas: enviadas, med: md }, hoje);
    const custo = mm.filter(function (m) { return custoValido(m) && m.data >= de && m.data <= ate; }).reduce(function (t, m) { return t + (Number(m.valor_total) || 0); }, 0);
    // cache do km/horímetro na própria linha (só quando muda)
    if ((md.km != null && md.km !== v.km_atual) || (md.horimetro != null && md.horimetro !== v.horimetro_atual)) {
      atualizar.push(db.prepare("UPDATE frota_veiculos SET km_atual = ?2, horimetro_atual = ?3, medicao_em = ?4, medicao_fonte = ?5 WHERE frota = ?1")
        .bind(v.frota, md.km != null ? md.km : v.km_atual, md.horimetro != null ? md.horimetro : v.horimetro_atual, md.km_em || md.h_em, md.km_fonte || md.h_fonte || "manual"));
    }
    return Object.assign({}, v, {
      km_atual: md.km != null ? md.km : v.km_atual, horimetro_atual: md.horimetro != null ? md.horimetro : v.horimetro_atual,
      medicao_em: md.km_em || md.h_em || v.medicao_em, medicao_fonte: md.km_fonte || md.h_fonte || v.medicao_fonte, leituras_descartadas: (md.descartadas || []).length, _leituras: md.leituras || [],
      saude: s.saude, motivos_saude: s.motivos,
      pend_abertas: (gP[v.frota] || []).length, os_abertas: (gO[v.frota] || []).length, manut_a_validar: enviadas,
      prev: { vencidas: prev.filter(function (p) { return p.situacao === "vencida"; }).length, proximas: prev.filter(function (p) { return p.situacao === "proxima"; }).length },
      docs: { vencidos: (gD[v.frota] || []).filter(function (d) { return situacaoValidade(d.vencimento, d.sem_vencimento, hoje) === "vencido"; }).length,
        a_vencer: (gD[v.frota] || []).filter(function (d) { return situacaoValidade(d.vencimento, d.sem_vencimento, hoje) === "a_vencer"; }).length },
      custo_periodo: Math.round(custo * 100) / 100,
      _prev: prev, _docs: gD[v.frota] || [], _pend: gP[v.frota] || [], _os: gO[v.frota] || [], _aces: gA[v.frota] || []
    });
  });
  if (atualizar.length) { try { await gravarLote(db, atualizar); } catch (e) {} }
  // documentos / pendências com frota que não casa com nenhum veículo (ex.: equipamento sem nº): aparecem em "Sem veículo"
  const conhecidas = {}; V.forEach(function (v) { conhecidas[v.frota] = 1; });
  const semVeiculo = { docs: docs.filter(function (d) { return !conhecidas[normFrota(d.frota)]; }).length, pend: pend.filter(function (p) { return !conhecidas[normFrota(p.frota)]; }).length };
  return { hoje: hoje, de: de, ate: ate, veiculos: lista, sem_veiculo: semVeiculo };
}
export function semInternos(v) { const o = {}; Object.keys(v).forEach(function (k) { if (k[0] !== "_") o[k] = v[k]; }); return o; }

// ===================== envio da planilha (POST /api/fotos/frota-planilha) =====================
const MAX_ITENS = 500;
function docTipoDe(x) {
  const d = String(x.documento || x.doc_tipo || "").trim();
  if (TIPOS_DOC.includes(d)) return d;
  if (/^or[cç]amento/i.test(d)) return "Orçamento";
  if (/^o\.?\s*s\.?(\s|$)/i.test(d)) return "O.S.";
  if (x.nf || /^nf/i.test(d)) return "Nota fiscal";
  return null;
}
function nfDe(x) { if (x.nf) return txt(x.nf, 40); const m = /^(?:nf|or[cç]amento|o\.?\s*s\.?)\s*[:nº°#-]*\s*(.+)$/i.exec(String(x.documento || "").trim()); return m ? txt(m[1], 40) : null; }
function ligadoDe(x) { if (x.ligado_a) return txt(x.ligado_a, 30); const m = /ligad[oa] a:?\s*(MAN-\d{4}-P?\d+)/i.exec(String(x.obs || "")); return m ? m[1].toUpperCase() : null; }
export function categoriaDoc(nome) {
  const n = norm(nome);
  if (/crlv|crv|licenciamento|renavam/.test(n)) return "Documento do veículo";
  if (/seguro|apolice/.test(n)) return "Seguro";
  if (/laudo|inspec|nr-?1[12]|linha de vida|opacidade/.test(n)) return "Laudo";
  if (/\bart\b/.test(n)) return "ART";
  if (/certific|aferic|tacograf/.test(n)) return "Certificado";
  if (/antt|rntrc|licen[cs]a|autoriza/.test(n)) return "Licença/Autorização";
  return "Outro";
}

export async function importarDaPlanilha(db, corpo) {
  const tipo = String(corpo && corpo.tipo || ""), itens = Array.isArray(corpo && corpo.itens) ? corpo.itens : null, completo = !!(corpo && corpo.completo);
  const por = txt(corpo && corpo.por, 60) || "planilha";
  if (!itens) return { ok: false, erro: "sem_itens", msg: "Mande {tipo, itens:[...]}." };
  if (itens.length > MAX_ITENS) return { ok: false, erro: "muitos_itens", msg: "No máximo " + MAX_ITENS + " itens por envio (a macro deve fatiar)." };
  const fn = { veiculos: impVeiculos, plano: impPlano, manutencoes: impManut, documentos: impDocs, medicoes: impMedicoes, arquivos_servidor: impArquivosSrv }[tipo];
  if (!fn) return { ok: false, erro: "tipo_invalido", msg: "tipo deve ser veiculos, plano, manutencoes, documentos, medicoes ou arquivos_servidor." };
  const r = Object.assign({ ok: true, tipo: tipo, recebidos: itens.length, inseridos: 0, atualizados: 0, iguais: 0, ignorados: 0, erros: [] }, await fn(db, itens, completo, por));
  await evento(db, { quem: por, canal: "planilha", ent: "importacao", ref: tipo, acao: "importar",
    detalhe: { recebidos: r.recebidos, inseridos: r.inseridos, atualizados: r.atualizados, iguais: r.iguais, ignorados: r.ignorados, inativados: r.inativados || 0, erros: r.erros.length } });
  return r;
}

async function impVeiculos(db, itens, completo, por) {
  const quando = agora(), ex = {}, st = [], out = { inativados: 0, reativados: 0 };
  ((await db.prepare("SELECT * FROM frota_veiculos").all()).results || []).forEach(function (v) { ex[v.frota] = v; });
  const vistos = {};
  itens.forEach(function (x, i) {
    const f = normFrota(x && x.frota);
    if (!f) { out.ignorados = (out.ignorados || 0) + 1; (out.erros = out.erros || []).push({ linha: i + 1, msg: "frota inválida: " + (x && x.frota) }); return; }
    if (vistos[f]) { (out.erros = out.erros || []).push({ linha: i + 1, msg: "frota repetida no envio: " + f }); return; }
    vistos[f] = 1;
    const n = { placa: txt(String(x.placa || "").toUpperCase().replace(/[^A-Z0-9]/g, ""), 10), marca: txt(x.marca, 60), modelo: txt(x.modelo, 80), ano: txt(x.ano, 10),
      categoria: txt(x.categoria, 40), descricao: txt(x.descricao, 200), valor_km: num(x.valor_km) };
    const a = ex[f];
    if (!a) {
      st.push(db.prepare("INSERT INTO frota_veiculos (frota, legado, placa, marca, modelo, ano, categoria, descricao, valor_km, planilha_em, status, status_desde, origem, ativo, criado_em, criado_por) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'operacional', ?10, 'planilha', 1, ?10, ?11)").bind(f, legadoDe(f), n.placa, n.marca, n.modelo, n.ano, n.categoria, n.descricao, n.valor_km, quando, por));
      st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "veiculo", ref: f, frota: f, acao: "criar", detalhe: n }));
      out.inseridos = (out.inseridos || 0) + 1;
      return;
    }
    const d = diferencas(a, n, CAMPOS_PLANILHA);
    const reativa = a.status === "inativo" && /^fora da tFrota/i.test(a.status_motivo || "");
    st.push(db.prepare("UPDATE frota_veiculos SET placa = ?2, marca = ?3, modelo = ?4, ano = ?5, categoria = ?6, descricao = ?7, valor_km = ?8, planilha_em = ?9" +
      (reativa ? ", status = 'operacional', status_motivo = 'voltou à tFrota', status_desde = ?9, ativo = 1" : "") + " WHERE frota = ?1")
      .bind(f, n.placa, n.marca, n.modelo, n.ano, n.categoria, n.descricao, n.valor_km, quando));
    if (Object.keys(d).length) { st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "veiculo", ref: f, frota: f, acao: "editar", detalhe: d })); out.atualizados = (out.atualizados || 0) + 1; }
    else out.iguais = (out.iguais || 0) + 1;
    if (reativa) { st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "veiculo", ref: f, frota: f, acao: "status", detalhe: { de: "inativo", para: "operacional", motivo: "voltou à tFrota" } })); out.reativados++; }
  });
  if (completo) Object.keys(ex).forEach(function (f) {
    const a = ex[f];
    if (vistos[f] || a.origem !== "planilha" || a.status === "inativo") return;
    const mot = "fora da tFrota em " + hojeBR().split("-").reverse().join("/");
    st.push(db.prepare("UPDATE frota_veiculos SET status = 'inativo', status_motivo = ?2, status_desde = ?3 WHERE frota = ?1").bind(f, mot, quando));
    st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "veiculo", ref: f, frota: f, acao: "status", detalhe: { de: a.status, para: "inativo", motivo: mot } }));
    out.inativados++;
  });
  await gravarLote(db, st);
  return out;
}

async function impPlano(db, itens, completo, por) {
  const quando = agora(), ex = {}, st = [], out = { inativados: 0 }, vistos = {};
  ((await db.prepare("SELECT * FROM frota_plano").all()).results || []).forEach(function (p) { ex[norm(p.aplica_a) + "|" + norm(p.item)] = p; });
  itens.forEach(function (x, i) {
    let ap = txt(x && x.aplica_a, 60) || "Todos";
    if (/^\d{1,3}$|^81\d{3}$/.test(ap)) ap = normFrota(ap);
    if (/^tod[oa]s?$/i.test(ap)) ap = "Todos";
    const item = txt(x && x.item, 80);
    if (!item) { out.ignorados = (out.ignorados || 0) + 1; (out.erros = out.erros || []).push({ linha: i + 1, msg: "item vazio" }); return; }
    const k = norm(ap) + "|" + norm(item); vistos[k] = 1;
    const n = { intervalo_km: inteiroOuNull(x.intervalo_km), intervalo_dias: inteiroOuNull(x.intervalo_dias), intervalo_h: num(x.intervalo_h), obs: txt(x.obs, 300) };
    const a = ex[k];
    if (!a) {
      st.push(db.prepare("INSERT INTO frota_plano (aplica_a, item, intervalo_km, intervalo_dias, intervalo_h, obs, origem, ativo, atualizado_em, atualizado_por) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'planilha', 1, ?7, ?8)")
        .bind(ap, item, n.intervalo_km, n.intervalo_dias, n.intervalo_h, n.obs, quando, por));
      st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "plano", ref: ap + "|" + item, acao: "criar", detalhe: n }));
      out.inseridos = (out.inseridos || 0) + 1; return;
    }
    const d = diferencas(a, n, ["intervalo_km", "intervalo_dias", "intervalo_h", "obs"]);
    if (Object.keys(d).length || !a.ativo || a.origem !== "planilha") {
      st.push(db.prepare("UPDATE frota_plano SET intervalo_km = ?2, intervalo_dias = ?3, intervalo_h = coalesce(?4, intervalo_h), obs = ?5, origem = 'planilha', ativo = 1, atualizado_em = ?6, atualizado_por = ?7 WHERE id = ?1")
        .bind(a.id, n.intervalo_km, n.intervalo_dias, n.intervalo_h, n.obs, quando, por));
      st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "plano", ref: ap + "|" + item, acao: "editar", detalhe: d }));
      out.atualizados = (out.atualizados || 0) + 1;
    } else out.iguais = (out.iguais || 0) + 1;
  });
  if (completo) Object.keys(ex).forEach(function (k) {
    const a = ex[k]; if (vistos[k] || a.origem !== "planilha" || !a.ativo) return;
    st.push(db.prepare("UPDATE frota_plano SET ativo = 0, atualizado_em = ?2, atualizado_por = ?3 WHERE id = ?1").bind(a.id, quando, por));
    st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "plano", ref: a.aplica_a + "|" + a.item, acao: "desativar", detalhe: "fora da tPlanoManut" }));
    out.inativados++;
  });
  await gravarLote(db, st);
  return out;
}

const RX_P = /^MAN-(\d{4})-P\d+$/i, RX_APP = /^MAN-\d{4}-\d{6}$/i;
async function impManut(db, itens, completo, por) {
  const quando = agora(), st = [], out = { do_app: 0, ligados: 0, sem_numero: [], gemeos: [], sumidos: [] }, novos = [];
  const ex = {};
  ((await db.prepare("SELECT numero, origem, ligado_a, excluido, data, frota, placa, km, tipo, item, servico, oficina, nf, cnpj, doc_tipo, valor_pecas, valor_servico, valor_total, obs FROM frota_manut WHERE numero LIKE 'MAN-%'").all()).results || [])
    .forEach(function (m) { ex[m.numero.toUpperCase()] = m; });
  const vistos = {};
  itens.forEach(function (x, i) {
    const numero = String(x && x.numero || "").trim().toUpperCase();
    if (!numero) { out.sem_numero.push(i + 1); out.ignorados = (out.ignorados || 0) + 1; return; }
    vistos[numero] = 1;
    if (RX_APP.test(numero)) {   // nasceu no app: o app é o dono; da planilha só vem o "Ligado a" (gêmeos juntados lá)
      out.do_app++;
      const lig = ligadoDe(x), a = ex[numero];
      if (a && lig && lig !== a.ligado_a) {
        st.push(db.prepare("UPDATE frota_manut SET ligado_a = ?2 WHERE numero = ?1").bind(numero, lig));
        st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "man", ref: numero, frota: a.frota, acao: "ligar", detalhe: { ligado_a: [a.ligado_a, lig] } }));
        out.ligados++;
      } else out.iguais = (out.iguais || 0) + 1;
      return;
    }
    if (!RX_P.test(numero)) { out.ignorados = (out.ignorados || 0) + 1; out.erros = (out.erros || []); out.erros.push({ linha: i + 1, msg: "número fora do padrão MAN-AAAA-P#####: " + numero }); return; }
    const f = normFrota(x.frota) || normFrota(x.placa), data = dataIso(x.data);
    if (!f || !data) { out.ignorados = (out.ignorados || 0) + 1; out.erros = (out.erros || []); out.erros.push({ linha: i + 1, msg: numero + ": " + (!f ? "frota" : "data") + " inválida" }); return; }
    const n = { data: data, frota: f, placa: txt(String(x.placa || "").toUpperCase().replace(/[^A-Z0-9]/g, ""), 10), km: inteiroOuNull(x.km),
      tipo: TIPOS_MANUT.includes(x.tipo) ? x.tipo : (/^prev/i.test(x.tipo || "") ? "Preventiva" : /^corr/i.test(x.tipo || "") ? "Corretiva" : null),
      item: txt(x.item, 80), servico: txt(x.servico, 1000), oficina: txt(x.oficina, 120), nf: nfDe(x), cnpj: String(x.cnpj || "").replace(/\D/g, "") || null, doc_tipo: docTipoDe(x),
      valor_pecas: num(x.valor_pecas), valor_servico: num(x.valor_servico), valor_total: num(x.valor_total), obs: txt(x.obs, 1500) };
    if (n.valor_total == null && (n.valor_pecas != null || n.valor_servico != null)) n.valor_total = Math.round(((n.valor_pecas || 0) + (n.valor_servico || 0)) * 100) / 100;
    const lig = ligadoDe(x), a = ex[numero], veic = [f, n.placa].filter(Boolean).join(" ");
    if (!a) {
      st.push(db.prepare("INSERT INTO frota_manut (numero, criado_em, criado_por, data, veiculo, frota, placa, km, tipo, item, servico, oficina, nf, cnpj, doc_tipo, valor_pecas, valor_servico, valor_total, obs, " +
        "origem, ligado_a, excluido, situacao, canal, planilha_em) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, 'planilha', ?20, 0, 'lancada', 'planilha', ?2)")
        .bind(numero, quando, por, n.data, veic, n.frota, n.placa, n.km, n.tipo, n.item, n.servico, n.oficina, n.nf, n.cnpj, n.doc_tipo, n.valor_pecas, n.valor_servico, n.valor_total, n.obs, lig));
      st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "man", ref: numero, frota: f, acao: "importar", detalhe: { valor_total: n.valor_total, item: n.item } }));
      out.inseridos = (out.inseridos || 0) + 1;
      novos.push(Object.assign({ numero: numero, ligado_a: lig }, n));
      return;
    }
    if (a.origem && a.origem !== "planilha") { out.ignorados = (out.ignorados || 0) + 1; return; }
    const campos = ["data", "frota", "placa", "km", "tipo", "item", "servico", "oficina", "nf", "cnpj", "doc_tipo", "valor_pecas", "valor_servico", "valor_total", "obs"];
    const d = diferencas(a, n, campos);
    if (lig && lig !== a.ligado_a) d.ligado_a = [a.ligado_a, lig];
    if (!Object.keys(d).length) { out.iguais = (out.iguais || 0) + 1; return; }
    st.push(db.prepare("UPDATE frota_manut SET data = ?2, veiculo = ?3, frota = ?4, placa = ?5, km = ?6, tipo = ?7, item = ?8, servico = ?9, oficina = ?10, nf = ?11, cnpj = ?12, doc_tipo = ?13, " +
      "valor_pecas = ?14, valor_servico = ?15, valor_total = ?16, obs = ?17, ligado_a = coalesce(?18, ligado_a), planilha_em = ?19, atualizado_em = ?19, atualizado_por = ?20 WHERE numero = ?1")
      .bind(numero, n.data, veic, n.frota, n.placa, n.km, n.tipo, n.item, n.servico, n.oficina, n.nf, n.cnpj, n.doc_tipo, n.valor_pecas, n.valor_servico, n.valor_total, n.obs, lig, quando, por));
    st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "man", ref: numero, frota: f, acao: "editar", detalhe: d }));
    out.atualizados = (out.atualizados || 0) + 1;
  });
  if (completo) Object.keys(ex).forEach(function (k) { const a = ex[k]; if (RX_P.test(k) && a.origem === "planilha" && !a.excluido && !vistos[k]) out.sumidos.push(k); });
  await gravarLote(db, st);
  // detector de gêmeo (mesma regra de acharGemeos: frota + data ±3 dias + mesma NF ou mesmo valor), em memória para não
  // estourar o limite de consultas do plano grátis. Só marca para o escritório conferir; nunca junta sozinho.
  const evG = [], pend = novos.filter(function (m) { return !m.ligado_a; });
  if (pend.length) {
    const doApp = ((await db.prepare("SELECT numero, data, frota, nf, valor_total FROM frota_manut WHERE excluido = 0 AND numero NOT LIKE 'MAN-%-P%'").all()).results || []);
    pend.forEach(function (m) {
      const nf = String(m.nf || "").trim().toLowerCase();
      const gs = doApp.filter(function (x) {
        if (x.frota !== m.frota || !x.data || Math.abs(difDias(x.data, m.data)) > 3) return false;
        const mesmaNF = nf && String(x.nf || "").trim().toLowerCase() === nf;
        const mesmoValor = m.valor_total != null && x.valor_total != null && Math.abs(Number(x.valor_total) - Number(m.valor_total)) < 0.005;
        return mesmaNF || mesmoValor;
      }).map(function (x) { return x.numero; });
      if (!gs.length) return;
      out.gemeos.push({ numero: m.numero, possiveis: gs });
      evG.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "man", ref: m.numero, frota: m.frota, acao: "gemeo?", detalhe: { possiveis: gs } }));
    });
  }
  await gravarLote(db, evG);
  return out;
}

async function impDocs(db, itens, completo, por) {
  const quando = agora(), st = [], ex = {}, out = { do_app: 0 };
  const antigos = [];   // parte PL (11/12): documentos que vieram da planilha antes da chave (atualizado_por 'planilha', sem chave_ext) são adotados, não duplicados
  ((await db.prepare("SELECT * FROM frota_docs").all()).results || []).forEach(function (d) {
    if (d.chave_ext) ex[d.chave_ext] = d; else if (d.atualizado_por === "planilha" || d.origem === "planilha") antigos.push(d);
  });
  const vistos = {}, adotados = {};
  itens.forEach(function (x, i) {
    if (/^app$/i.test(String(x && x.origem || "")) || x && x.id_app) { out.do_app++; return; }   // veio do app (tDocApp): o app já tem
    const f = normFrota(x && x.frota), documento = txt(x && x.documento, 80);
    if (!documento) { out.ignorados = (out.ignorados || 0) + 1; return; }
    const semV = /^sem venc/i.test(String(x.vencimento || "")) || !!x.sem_vencimento;
    const n = { frota: f || null, veiculo: txt(x.veiculo, 80), documento: documento, numero: txt(x.numero, 60), emissao: dataIso(x.emissao), vencimento: semV ? null : dataIso(x.vencimento),
      sem_vencimento: semV ? 1 : 0, responsavel: txt(x.responsavel, 80), obs: txt(x.obs, 500), categoria: txt(x.categoria, 40) || categoriaDoc(documento) };
    const chave = "P:" + [n.frota || norm(n.veiculo), norm(documento), norm(n.numero), n.emissao || ""].join("|");
    if (vistos[chave]) return; vistos[chave] = 1;
    const a = ex[chave];
    const velho = a ? null : antigos.find(function (d) {
      return !adotados[d.id] && (normFrota(d.frota) || norm(d.veiculo)) === (n.frota || norm(n.veiculo)) && norm(d.documento) === norm(documento) && norm(d.numero) === norm(n.numero) && (dataIso(d.emissao) || "") === (n.emissao || "");
    });
    if (velho) {
      adotados[velho.id] = 1;
      const dv = diferencas(velho, n, ["frota", "veiculo", "vencimento", "sem_vencimento", "responsavel", "obs"]);
      st.push(db.prepare("UPDATE frota_docs SET frota = ?2, veiculo = ?3, vencimento = ?4, sem_vencimento = ?5, responsavel = ?6, obs = ?7, ativo = 1, origem = 'planilha', chave_ext = ?8, categoria = coalesce(categoria, ?9), atualizado_em = ?10, atualizado_por = ?11 WHERE id = ?1")
        .bind(velho.id, n.frota, n.veiculo, n.vencimento, n.sem_vencimento, n.responsavel, n.obs, chave, n.categoria, quando, por));
      if (Object.keys(dv).length) { st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "doc", ref: String(velho.id), frota: n.frota, acao: "editar", detalhe: dv })); out.atualizados = (out.atualizados || 0) + 1; }
      else out.iguais = (out.iguais || 0) + 1;
      out.adotados = (out.adotados || 0) + 1; return;
    }
    if (!a) {
      st.push(db.prepare("INSERT INTO frota_docs (frota, veiculo, documento, numero, emissao, vencimento, sem_vencimento, responsavel, obs, ativo, atualizado_em, atualizado_por, origem, chave_ext, categoria) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, ?11, 'planilha', ?12, ?13)")
        .bind(n.frota, n.veiculo, n.documento, n.numero, n.emissao, n.vencimento, n.sem_vencimento, n.responsavel, n.obs, quando, por, chave, n.categoria));
      st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "doc", ref: chave, frota: n.frota, acao: "importar", detalhe: { documento: documento, vencimento: n.vencimento } }));
      out.inseridos = (out.inseridos || 0) + 1; return;
    }
    const d = diferencas(a, n, ["veiculo", "vencimento", "sem_vencimento", "responsavel", "obs"]);
    if (!Object.keys(d).length && a.ativo) { out.iguais = (out.iguais || 0) + 1; return; }
    st.push(db.prepare("UPDATE frota_docs SET veiculo = ?2, vencimento = ?3, sem_vencimento = ?4, responsavel = ?5, obs = ?6, ativo = 1, atualizado_em = ?7, atualizado_por = ?8 WHERE id = ?1")
      .bind(a.id, n.veiculo, n.vencimento, n.sem_vencimento, n.responsavel, n.obs, quando, por));
    st.push(stmtEvento(db, { quando: quando, quem: por, canal: "planilha", ent: "doc", ref: String(a.id), frota: n.frota, acao: "editar", detalhe: d }));
    out.atualizados = (out.atualizados || 0) + 1;
  });
  await gravarLote(db, st);
  return out;
}

async function impMedicoes(db, itens, completo, por) {
  // 11/12/2026: leituras da BaseKM (RDO) e do Checklist da planilha -> frota_km. Chave = frota|data|km|horímetro|fonte: mandar de novo não repete.
  const quando = agora(), st = [], out = { inseridos: 0, iguais: 0 }, vistos = {};
  const ex = {}; ((await db.prepare("SELECT chave FROM frota_km").all()).results || []).forEach(function (r) { ex[r.chave] = 1; });
  itens.forEach(function (x) {
    const f = normFrota(x && x.frota), d = dataIso(x && x.data), km = inteiroOuNull(x && x.km), h = num(x && x.horimetro), fonte = txt(x && x.fonte, 30) || "planilha";
    if (!f || !d || (!(km > 0) && !(h > 0))) { out.ignorados = (out.ignorados || 0) + 1; return; }
    const ch = [f, d, km > 0 ? km : "", h > 0 ? h : "", fonte].join("|");
    if (ex[ch] || vistos[ch]) { out.iguais++; return; }
    vistos[ch] = 1;
    st.push(db.prepare("INSERT INTO frota_km (frota, data, km, horimetro, fonte, chave, recebido_em) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(chave) DO NOTHING")
      .bind(f, d, km > 0 ? km : null, h > 0 ? h : null, fonte, ch, quando));
    out.inseridos++;
  });
  await gravarLote(db, st);
  return out;
}

// índice dos arquivos que já estão no servidor (pastas "CONTROLE MANUTENÇÃO ..."): só o caminho, sem bytes. Nada no servidor é tocado.
const EXT_TIPO = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
async function impArquivosSrv(db, itens, completo, por) {
  const quando = agora(), st = [], ex = {}, out = { marcados_sumidos: 0 }, vistos = {}, frotasNoEnvio = {};
  ((await db.prepare("SELECT id, ref, arquivo, tamanho, sumiu_em FROM frota_arquivos WHERE origem = 'servidor'").all()).results || []).forEach(function (a) { ex[norm(a.arquivo)] = a; });
  itens.forEach(function (x, i) {
    const f = normFrota(x && x.frota), cam = txt(x && x.caminho, 400);
    if (!f || !cam || !/^\\\\|^[A-Za-z]:\\/.test(cam) || /\.\.[\\/]/.test(cam)) { out.ignorados = (out.ignorados || 0) + 1; return; }
    frotasNoEnvio[f] = 1;
    const k = norm(cam); if (vistos[k]) return; vistos[k] = 1;
    const nome = txt(x.nome, 160) || cam.split("\\").pop(), ext = (nome.split(".").pop() || "").toLowerCase(), tam = inteiroOuNull(x.tamanho), mod = txt(x.modificado, 30);
    const a = ex[k];
    if (!a) {
      st.push(db.prepare("INSERT INTO frota_arquivos (ref, nome, tipo, tamanho, r2_key, dados, criado_em, arquivado_em, arquivo, origem, criado_por) VALUES (?1, ?2, ?3, ?4, NULL, NULL, ?5, ?6, ?7, 'servidor', ?8)")
        .bind("SRV:" + f, nome, EXT_TIPO[ext] || "application/octet-stream", tam, mod || quando, quando, cam, por));
      out.inseridos = (out.inseridos || 0) + 1; return;
    }
    if (a.tamanho !== tam || a.sumiu_em || a.ref !== "SRV:" + f) {
      st.push(db.prepare("UPDATE frota_arquivos SET ref = ?2, tamanho = ?3, sumiu_em = NULL WHERE id = ?1").bind(a.id, "SRV:" + f, tam));
      out.atualizados = (out.atualizados || 0) + 1;
    } else out.iguais = (out.iguais || 0) + 1;
  });
  if (completo) Object.keys(ex).forEach(function (k) {   // arquivo que sumiu da pasta: a linha fica (histórico), só marcada
    const a = ex[k], f = String(a.ref || "").slice(4);
    if (vistos[k] || a.sumiu_em || !frotasNoEnvio[f]) return;
    st.push(db.prepare("UPDATE frota_arquivos SET sumiu_em = ?2 WHERE id = ?1").bind(a.id, quando)); out.marcados_sumidos++;
  });
  await gravarLote(db, st);
  return out;
}

// ---------- backup (GET /api/fotos/frota-backup) ----------
export const TABELAS_BACKUP = ["frota_veiculos", "frota_plano", "frota_os", "frota_eventos", "frota_acessorios", "frota_abast", "frota_manut", "frota_pend", "frota_docs"];
export async function backupFrota(db) {
  const out = { gerado_em: agora(), tabelas: {} };
  const st = TABELAS_BACKUP.map(function (t) { return db.prepare("SELECT * FROM " + t); });
  st.push(db.prepare("SELECT id, ref, nome, tipo, tamanho, r2_key, criado_em, arquivado_em, arquivo, origem, sumiu_em, CASE WHEN dados IS NULL THEN 0 ELSE 1 END AS tem_dados_d1 FROM frota_arquivos"));
  st.push(db.prepare("SELECT numero, criado_em, data_check, frota, condutor, hodometro, km_troca_oleo, avaria_frente, avaria_lat_esq, avaria_traseira, avaria_lat_dir, itens_ok, itens_problema, obs, qtd_fotos FROM checklist"));
  const r = await db.batch(st);
  TABELAS_BACKUP.concat(["frota_arquivos", "checklist"]).forEach(function (t, i) { out.tabelas[t] = r[i].results || []; });
  out.contagem = {}; Object.keys(out.tabelas).forEach(function (t) { out.contagem[t] = out.tabelas[t].length; });
  return out;
}
// colunas de cada tabela (para conferir a migração em produção)
export async function colunas(db) {
  const T = ["frota_veiculos", "frota_os", "frota_plano", "frota_eventos", "frota_acessorios", "frota_abast", "frota_manut", "frota_pend", "frota_docs", "frota_arquivos"];
  const r = await db.batch(T.map(function (t) { return db.prepare("SELECT name FROM pragma_table_info('" + t + "')"); }));
  const o = {}; T.forEach(function (t, i) { o[t] = (r[i].results || []).map(function (c) { return c.name; }); });
  return o;
}
export { dia };
