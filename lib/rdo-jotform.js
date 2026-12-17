// HS Gestão · RDO do app também vai para o Jotform "HS | RDO - Campo" (17/12/2026).
// Cada RDO gera UM envio no Jotform; o id do envio fica no D1 (rdo.jotform_id) e o número do RDO vai escrito na descrição
// ("RDO-2026-000002"), assim nunca sai em dobro. Usa a API com a chave secreta JOTFORM_API_KEY (a mesma da gestão Despesas).
// A planilha (tRDO) já tira do Jotform o RDO que também veio do app (mesmo dia + veículo + responsável) e a rotina de PDF do
// histórico pula pela chave "data hora|obra": por isso data, veículo, obra e responsável vão exatamente iguais ao app.
//
// jotform_status: NULL = RDO de antes desta função (só vai pela carga da gestão) · pendente = falta mandar (ou tentar de novo)
//                 enviando = em envio agora · enviado = ok · conferir = o Jotform gravou diferente (não reenvia sozinho; ver jotform_erro)
import { lista, objeto } from "./rdo.js";

export const FORM_RDO = "251662848752063";
const TRAVA_MS = 5 * 60000;
const COLUNAS = ["jotform_id TEXT", "jotform_status TEXT", "jotform_em TEXT", "jotform_erro TEXT"];
let pronto = null;

// cria as colunas no D1 na primeira vez (mesmo jeito das outras tabelas do app: sem SQL manual)
export async function prepararColunas(db) {
  if (pronto === db) return;
  for (const c of COLUNAS) { try { await db.prepare("ALTER TABLE rdo ADD COLUMN " + c).run(); } catch (e) {} }
  pronto = db;
}

function base(env) { return String(env.JOTFORM_API || "https://api.jotform.com").replace(/\/$/, ""); }
async function jf(env, caminho, metodo, corpo) {
  const h = { APIKEY: env.JOTFORM_API_KEY };
  if (corpo) h["Content-Type"] = "application/x-www-form-urlencoded; charset=utf-8";
  const r = await fetch(base(env) + caminho, { method: metodo || "GET", headers: h, body: corpo });
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!r.ok || !j || Number(j.responseCode) !== 200) throw new Error(r.status === 401 || (j && Number(j.responseCode) === 401) ? "sem_permissao" : "jotform_" + r.status);
  return j.content;
}
function corpo(pares) { return pares.map(function (p) { return encodeURIComponent(p[0]) + "=" + encodeURIComponent(p[1]); }).join("&"); }

// "8  JULIANO GUIMARÃES" (Jotform: espaço duplo / inquebrável) = "8 JULIANO GUIMARÃES" (app)
function norm(s) { return String(s || "").replace(/[\s ]+/g, " ").trim().toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }

let cacheOpcoes = null;
async function opcoesColab(env) {
  if (cacheOpcoes && Date.now() - cacheOpcoes.em < 3600e3) return cacheOpcoes.L;
  const q = await jf(env, "/form/" + FORM_RDO + "/question/50");
  const L = String((q && q.options) || "").split("|").filter(Boolean);
  cacheOpcoes = { em: Date.now(), L: L };
  return L;
}

function partesData(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || ""); return m ? { year: m[1], month: m[2], day: m[3], hour: m[4], min: m[5] } : null; }
function brData(iso) { const p = partesData(iso); return p ? p.day + "/" + p.month + "/" + p.year + " " + p.hour + ":" + p.min : ""; }
function n(v) { return v == null || v === "" ? "" : String(v).replace(".", ","); }
const sim = function (b) { return b ? "sim" : "não"; };

// monta os campos do Jotform a partir da linha do D1. qtdColabAntes: no envio editado, posições a mais ficam " " (o Jotform não apaga posição)
export function montarCampos(r, opcoes, qtdColabAntes) {
  const P = [], put = function (k, v) { P.push(["submission[" + k + "]", v == null ? "" : String(v)]); };
  for (const [q, iso] of [["3", r.data_inicio], ["63", r.data_fim]]) {
    const p = partesData(iso);
    if (p) { put(q + "_year", p.year); put(q + "_month", p.month); put(q + "_day", p.day); put(q + "_hour", p.hour); put(q + "_min", p.min); put(q + "_timeInput", p.hour + ":" + p.min); }
  }
  // colaboradores: só os que existem na lista do Jotform; quem não estiver lá vai escrito na descrição
  const porNome = {}; (opcoes || []).forEach(function (o) { porNome[norm(o)] = o; });
  const colabs = lista(r.colaboradores), marcados = [], fora = [];
  colabs.forEach(function (c) { const o = porNome[norm(c)]; if (o) { if (marcados.indexOf(o) < 0) marcados.push(o); } else fora.push(c); });
  for (let i = 0; i < Math.max(marcados.length, qtdColabAntes || 0); i++) put("50_" + i, i < marcados.length ? marcados[i] : " ");
  put("85", /^emerg/i.test(String(r.obra || "")) ? "Sim" : "Não");
  put("78", r.cliente || "");
  put("79", r.obra || "");
  put("6", r.frota || "");
  put("14", r.km_inicial == null ? "" : r.km_inicial);
  put("15", r.km_final == null ? "" : r.km_final);
  put("64", r.mesma_frota ? "SIM" : "NÃO");
  put("65", r.mesma_frota ? "" : (r.frota_exec || ""));
  put("66", r.mesma_frota || r.km_exec_inicial == null ? "" : r.km_exec_inicial);
  put("67", r.mesma_frota || r.km_exec_final == null ? "" : r.km_exec_final);
  put("71", r.houve_material ? "SIM" : "NÃO");
  const mats = r.houve_material ? lista(r.materiais) : [];
  for (let i = 0; i < 12; i++) {   // tabela de 12 linhas x (descrição, quantidade, unidade); linha sem material vai em branco
    const m = mats[i] || {};
    put("69_" + i + "_0", mats[i] ? m.descricao || "" : ""); put("69_" + i + "_1", mats[i] ? n(m.qtd) : ""); put("69_" + i + "_2", mats[i] ? m.unidade || "" : "");
  }
  put("81", r.responsavel || "");
  // o que o Jotform não tem campo para guardar vai no fim da descrição, com o número do RDO (marca anti-duplicado)
  const s = objeto(r.seguranca), extra = ["Enviado pelo app HS Gestão: " + r.numero];
  if (r.empresa || r.obra_desc) extra.push("Obra: " + [r.empresa, r.obra_desc].filter(Boolean).join(" · "));
  extra.push("Fotos no app: " + (r.qtd_fotos || 0));
  if (r.clima_manha || r.clima_tarde) extra.push("Tempo: manhã " + (r.clima_manha || "-") + ", tarde " + (r.clima_tarde || "-"));
  extra.push("Segurança: DDS " + sim(s.dds) + ", APR " + sim(s.apr) + ", PT " + sim(s.pt));
  if (r.ocorrencias) extra.push("Ocorrências: " + r.ocorrencias);
  if (fora.length) extra.push("Outros colaboradores: " + fora.join(", "));
  if (mats.length > 12) extra.push("Mais materiais: " + mats.slice(12).map(function (m) { return [n(m.qtd), m.unidade, m.descricao].filter(Boolean).join(" "); }).join("; "));
  if (r.lat != null && r.lon != null) extra.push("Local: " + r.lat + ", " + r.lon);
  put("11", String(r.descricao || "") + "\n\n— " + extra.join("\n— "));
  return { pares: P, marcados: marcados, fora: fora };
}

// o que o Jotform gravou bate com o RDO? (devolve a lista do que ficou diferente)
function conferir(sub, r, marcados) {
  const a = (sub && sub.answers) || {}, g = function (q) { return a[q] || {}; }, t = function (v) { return v == null ? "" : String(Array.isArray(v) ? v.join("|") : v).trim(); };
  const dif = [];
  const dt = function (q) { const x = g(q); return String(x.prettyFormat || (x.answer && x.answer.datetime) || "").slice(0, 16); };
  if (dt("3").replace(/^(\d{4})-(\d{2})-(\d{2}) /, "$3/$2/$1 ") !== brData(r.data_inicio)) dif.push("data de início");
  if (dt("63").replace(/^(\d{4})-(\d{2})-(\d{2}) /, "$3/$2/$1 ") !== brData(r.data_fim)) dif.push("data de fim");
  if (t(g("78").answer) !== String(r.cliente || "").trim()) dif.push("cliente");
  if (t(g("79").answer) !== String(r.obra || "").trim()) dif.push("obra");
  if (t(g("6").answer) !== String(r.frota || "").trim()) dif.push("veículo");
  if (t(g("81").answer) !== String(r.responsavel || "").trim()) dif.push("responsável");
  if (t(g("11").answer).indexOf(r.numero) < 0) dif.push("descrição");
  const c = g("50").answer, gravados = (Array.isArray(c) ? c : c ? [c] : []).map(norm).filter(Boolean);
  if (marcados.map(norm).sort().join("|") !== gravados.sort().join("|")) dif.push("colaboradores");
  if (lista(r.materiais).length && r.houve_material) {
    const m = g("69").answer, txt = JSON.stringify(m || "");
    const primeiro = lista(r.materiais)[0];
    if (primeiro && primeiro.descricao && txt.indexOf(JSON.stringify(String(primeiro.descricao)).slice(1, -1)) < 0) dif.push("materiais");
  }
  return dif;
}

// envios do formulário que já têm o número de um RDO do app (proteção extra contra envio em dobro)
async function jaNoJotform(env, numeros) {
  const achados = {};
  if (!numeros.length) return achados;
  const subs = await jf(env, "/form/" + FORM_RDO + "/submissions?limit=500&orderby=created_at");
  for (const s of subs || []) {
    if (s.status === "DELETED") continue;
    const d = String((s.answers && s.answers["11"] && s.answers["11"].answer) || "");
    const m = /Enviado pelo app HS Gestão: (RDO-\d{4}-\d{6})/.exec(d);
    if (m && numeros.indexOf(m[1]) >= 0 && !achados[m[1]]) achados[m[1]] = String(s.id);
  }
  return achados;
}

async function marcar(db, numero, status, id, erro) {
  await db.prepare("UPDATE rdo SET jotform_status = ?2, jotform_id = coalesce(?3, jotform_id), jotform_em = ?4, jotform_erro = ?5 WHERE numero = ?1")
    .bind(numero, status, id || null, new Date().toISOString(), erro || null).run();
}

// manda UM RDO (já reservado). Devolve { numero, status, id?, erro? }
async function mandar(env, r, achado) {
  const db = env.DB;
  if (achado) { await marcar(db, r.numero, "enviado", achado, null); return { numero: r.numero, status: "enviado", id: achado, ja_estava: true }; }
  let id = null;
  try {
    const campos = montarCampos(r, await opcoesColab(env), 0);
    const c = await jf(env, "/form/" + FORM_RDO + "/submissions", "POST", corpo(campos.pares));
    id = c && c.submissionID ? String(c.submissionID) : null;
    if (!id) throw new Error("sem_id");
    let dif = [];
    try { dif = conferir(await jf(env, "/submission/" + id), r, campos.marcados); } catch (e) { dif = ["não deu para reler"]; }
    const st = dif.length ? "conferir" : "enviado", erro = dif.length ? "Jotform gravou diferente: " + dif.join(", ") : (campos.fora.length ? "Fora da lista do Jotform (foram na descrição): " + campos.fora.join(", ") : null);
    await marcar(db, r.numero, st, id, erro);
    return { numero: r.numero, status: st, id: id, erro: erro || undefined };
  } catch (e) {
    // sem id: não sabemos se gravou -> fica "pendente"; antes de tentar de novo, a busca pelo número no Jotform evita o dobro
    await marcar(db, r.numero, id ? "conferir" : "pendente", id, String(e && e.message || e));
    return { numero: r.numero, status: id ? "conferir" : "pendente", id: id || undefined, erro: String(e && e.message || e) };
  }
}

// reserva os RDOs (ninguém manda o mesmo ao mesmo tempo) e envia.
//   numeros: lista certa de RDOs; antigos: true inclui os de antes desta função (status NULL). Sem numeros: pendentes (até max).
export async function enviarRdos(env, opc) {
  if (!env.JOTFORM_API_KEY) return { ok: false, erro: "sem_chave", msg: "Falta a chave do Jotform (JOTFORM_API_KEY) no Cloudflare Pages." };
  const db = env.DB; await prepararColunas(db);
  const o = opc || {}, agoraIso = new Date().toISOString(), velho = new Date(Date.now() - TRAVA_MS).toISOString();
  // trava do piloto: o envio AUTOMÁTICO (RDO novo / pendentes) só liga depois que um RDO foi mandado pela gestão e conferido
  // no Jotform real (status "enviado"). Até lá os novos ficam "pendente" e vão depois, sem perder nada.
  const automatico = o.primeira || (!(Array.isArray(o.numeros) && o.numeros.length) && !o.antigos);
  if (automatico && !(await db.prepare("SELECT 1 AS x FROM rdo WHERE jotform_status = 'enviado' LIMIT 1").first())) return { ok: true, enviados: [], aguardando_piloto: true };
  const estados = o.antigos ? "(jotform_status IS NULL OR jotform_status = 'pendente')" : "jotform_status = 'pendente'";
  let sql = "UPDATE rdo SET jotform_status = 'enviando', jotform_em = ?1 WHERE jotform_id IS NULL AND (" + estados + " OR (jotform_status = 'enviando' AND jotform_em < ?2))";
  const binds = [agoraIso, velho];
  if (Array.isArray(o.numeros) && o.numeros.length) { sql += " AND numero IN (" + o.numeros.map(function (x, i) { binds.push(String(x)); return "?" + (i + 3); }).join(",") + ")"; }
  else sql += " AND numero IN (SELECT numero FROM rdo WHERE jotform_id IS NULL AND (" + estados + " OR (jotform_status = 'enviando' AND jotform_em < ?2)) ORDER BY numero LIMIT " + Math.max(1, Math.min(50, o.max || 20)) + ")";
  const res = await db.prepare(sql + " RETURNING numero").bind(...binds).all();
  const nums = (res.results || []).map(function (x) { return x.numero; }).sort();
  if (!nums.length) return { ok: true, enviados: [] };
  const rows = (await db.prepare("SELECT * FROM rdo WHERE numero IN (" + nums.map(function (x, i) { return "?" + (i + 1); }).join(",") + ") ORDER BY numero").bind(...nums).all()).results || [];
  let achados = {};
  // RDO novo, 1ª tentativa: não precisa procurar. Qualquer outro caso (carga, nova tentativa): procura o número no Jotform antes
  if (!o.primeira) {
    try { achados = await jaNoJotform(env, nums); }
    catch (e) { for (const n of nums) await marcar(db, n, "pendente", null, "Jotform não respondeu: " + e.message); return { ok: false, erro: e.message, msg: "O Jotform não respondeu. Nada foi enviado; tente de novo." }; }
  }
  const out = [];
  for (const r of rows) out.push(await mandar(env, r, achados[r.numero]));
  return { ok: true, enviados: out };
}

// RDO editado pela gestão: atualiza o envio que já está no Jotform (se ainda não foi, fica para o envio normal)
export async function atualizarNoJotform(env, numero) {
  if (!env.JOTFORM_API_KEY) return { ok: false, erro: "sem_chave" };
  const db = env.DB; await prepararColunas(db);
  const r = await db.prepare("SELECT * FROM rdo WHERE numero = ?1").bind(numero).first();
  if (!r || !r.jotform_id) return { ok: true, sem_envio: true };
  try {
    const antes = await jf(env, "/submission/" + r.jotform_id);
    const c = antes && antes.answers && antes.answers["50"] && antes.answers["50"].answer;
    const campos = montarCampos(r, await opcoesColab(env), Array.isArray(c) ? c.length : (c ? 1 : 0));
    await jf(env, "/submission/" + r.jotform_id, "POST", corpo(campos.pares));
    const dif = conferir(await jf(env, "/submission/" + r.jotform_id), r, campos.marcados);
    await marcar(db, numero, dif.length ? "conferir" : "enviado", null, dif.length ? "Edição: Jotform gravou diferente: " + dif.join(", ") : null);
    return { ok: !dif.length, dif: dif };
  } catch (e) {
    await marcar(db, numero, "conferir", null, "Edição não chegou ao Jotform: " + (e && e.message));
    return { ok: false, erro: String(e && e.message) };
  }
}

// resumo para a tela/planilha
export async function situacao(env) {
  const db = env.DB; await prepararColunas(db);
  const rs = await db.prepare("SELECT numero, data_inicio, cliente, obra, responsavel, jotform_id, coalesce(jotform_status, 'antigo') AS jotform_status, jotform_em, jotform_erro FROM rdo ORDER BY numero").all();
  const L = rs.results || [], cont = {};
  L.forEach(function (x) { cont[x.jotform_status] = (cont[x.jotform_status] || 0) + 1; });
  return { ok: true, total: L.length, por_status: cont, rdos: L };
}
