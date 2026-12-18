// HS Gestão · checklist do app também vai para o Jotform "Checklist Carros de Frota" (18/12/2026). Mesmo esquema do RDO (lib/rdo-jotform.js):
// um envio por checklist, id em checklist.jotform_id, número "CHK-AAAA-NNNNNN" escrito na OBS (marca anti-duplicado), API com JOTFORM_API_KEY.
// A planilha (tChecklist) já tira do Jotform o checklist que também veio do app (mesmo dia + placa + 1º nome do condutor).
// jotform_status: pendente / enviando / enviado / conferir (o Jotform gravou diferente: não reenvia sozinho; ver jotform_erro)
import { lista } from "./rdo.js";

export const FORM_CHK = "251734209825661";
const TRAVA_MS = 5 * 60000;
const CAMPOS_AV = { avaria_frente: "153", avaria_lat_esq: "165", avaria_traseira: "174", avaria_lat_dir: "180" };
let pronto = null;

async function prepararColunas(db) {
  if (pronto === db) return;
  for (const c of ["jotform_id TEXT", "jotform_status TEXT", "jotform_em TEXT", "jotform_erro TEXT"]) { try { await db.prepare("ALTER TABLE checklist ADD COLUMN " + c).run(); } catch (e) {} }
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
function norm(s) { return String(s || "").replace(/[\s\u00a0]+/g, " ").trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function semNumero(s) { return norm(s).replace(/^\d+\s*/, ""); }
function brData(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || ""); return m ? m[3] + "/" + m[2] + "/" + m[1] + " " + m[4] + ":" + m[5] : ""; }

let cache = null;
async function opcoesCondutor(env) {
  if (cache && Date.now() - cache.em < 3600e3) return cache.L;
  const q = await jf(env, "/form/" + FORM_CHK + "/question/217");
  cache = { em: Date.now(), L: String((q && q.options) || "").split("|").filter(Boolean) };
  return cache.L;
}

// condutor: o Jotform tem numeração própria ("28 BRUNO GUILHERME"); casa pelo nome, senão vai o texto do app
export function montarCampos(c, opcoes) {
  const P = [], put = function (k, v) { P.push(["submission[" + k + "]", v == null ? "" : String(v)]); };
  const op = (opcoes || []).find(function (o) { return norm(o) === norm(c.condutor); }) || (opcoes || []).find(function (o) { return semNumero(o) === semNumero(c.condutor); });
  const condutor = op || c.condutor || "";
  put("218", brData(c.data_check));
  put("216", c.frota || "");
  put("189", c.hodometro == null ? "" : c.hodometro);
  put("217", condutor);
  put("223", c.km_troca_oleo || "");
  for (const k of Object.keys(CAMPOS_AV)) lista(c[k]).forEach(function (v, i) { put(CAMPOS_AV[k] + "_" + i, v); });
  lista(c.itens_ok).forEach(function (v, i) { put("221_" + i, v); });
  const extra = ["Enviado pelo app HS Gestão: " + c.numero];
  const prob = lista(c.itens_problema);
  if (prob.length) extra.push("Itens com problema: " + prob.join("; "));
  extra.push("Fotos no app: " + (c.qtd_fotos || 0));
  if (c.lat != null && c.lon != null) extra.push("Local: " + c.lat + ", " + c.lon);
  put("222", (c.obs ? String(c.obs) + "\n\n" : "") + "— " + extra.join("\n— "));
  return { pares: P, condutor: condutor };
}

function conferir(sub, c, condutor) {
  const a = (sub && sub.answers) || {}, t = function (q) { const v = a[q] && a[q].answer; return v == null ? "" : Array.isArray(v) ? v.map(norm).filter(Boolean).sort().join("|") : String(v).trim(); };
  const dif = [];
  if (t("218").slice(0, 16) !== brData(c.data_check)) dif.push("data");
  if (t("216") !== String(c.frota || "").trim()) dif.push("veículo");
  if (t("189") !== String(c.hodometro == null ? "" : c.hodometro)) dif.push("hodômetro");
  if (norm(t("217")) !== norm(condutor)) dif.push("condutor");
  if (t("222").indexOf(c.numero) < 0) dif.push("obs");
  for (const k of Object.keys(CAMPOS_AV)) if (t(CAMPOS_AV[k]) !== lista(c[k]).map(norm).filter(Boolean).sort().join("|")) dif.push("avarias");
  if (t("221") !== lista(c.itens_ok).map(norm).filter(Boolean).sort().join("|")) dif.push("itens de segurança");
  return dif.filter(function (x, i, L) { return L.indexOf(x) === i; });
}

async function marcar(db, numero, status, id, erro) {
  await db.prepare("UPDATE checklist SET jotform_status = ?2, jotform_id = coalesce(?3, jotform_id), jotform_em = ?4, jotform_erro = ?5 WHERE numero = ?1")
    .bind(numero, status, id || null, new Date().toISOString(), erro || null).run();
}

// numeros: estes (inclusive sem status); sem numeros: os pendentes (até max). primeira: checklist recém-salvo (não precisa procurar no Jotform)
export async function enviarChecklists(env, opc) {
  if (!env.JOTFORM_API_KEY) return { ok: false, erro: "sem_chave" };
  const db = env.DB; await prepararColunas(db);
  const o = opc || {}, binds = [new Date().toISOString(), new Date(Date.now() - TRAVA_MS).toISOString()];
  const lista1 = Array.isArray(o.numeros) && o.numeros.length;
  const estados = lista1 ? "(jotform_status IS NULL OR jotform_status = 'pendente')" : "jotform_status = 'pendente'";
  const cond = "jotform_id IS NULL AND (" + estados + " OR (jotform_status = 'enviando' AND jotform_em < ?2))";
  let sql = "UPDATE checklist SET jotform_status = 'enviando', jotform_em = ?1 WHERE " + cond;
  if (lista1) sql += " AND numero IN (" + o.numeros.map(function (x, i) { binds.push(String(x)); return "?" + (i + 3); }).join(",") + ")";
  else sql += " AND numero IN (SELECT numero FROM checklist WHERE " + cond + " ORDER BY numero LIMIT " + Math.max(1, Math.min(50, o.max || 20)) + ")";
  const nums = ((await db.prepare(sql + " RETURNING numero").bind(...binds).all()).results || []).map(function (x) { return x.numero; }).sort();
  if (!nums.length) return { ok: true, enviados: [] };
  const rows = (await db.prepare("SELECT * FROM checklist WHERE numero IN (" + nums.map(function (x, i) { return "?" + (i + 1); }).join(",") + ") ORDER BY numero").bind(...nums).all()).results || [];
  const achados = {};
  if (!o.primeira) {   // nova tentativa: procura o número no Jotform antes, para não mandar em dobro
    try {
      for (const s of (await jf(env, "/form/" + FORM_CHK + "/submissions?limit=500&orderby=created_at")) || []) {
        const m = s.status !== "DELETED" && /Enviado pelo app HS Gestão: (CHK-\d{4}-\d{6})/.exec(String((s.answers && s.answers["222"] && s.answers["222"].answer) || ""));
        if (m && !achados[m[1]]) achados[m[1]] = String(s.id);
      }
    } catch (e) { for (const n of nums) await marcar(db, n, "pendente", null, "Jotform não respondeu: " + e.message); return { ok: false, erro: e.message }; }
  }
  const out = [];
  for (const c of rows) {
    if (achados[c.numero]) { await marcar(db, c.numero, "enviado", achados[c.numero], null); out.push({ numero: c.numero, status: "enviado", id: achados[c.numero], ja_estava: true }); continue; }
    let id = null;
    try {
      const m = montarCampos(c, await opcoesCondutor(env));
      const r = await jf(env, "/form/" + FORM_CHK + "/submissions", "POST", m.pares.map(function (p) { return encodeURIComponent(p[0]) + "=" + encodeURIComponent(p[1]); }).join("&"));
      id = r && r.submissionID ? String(r.submissionID) : null;
      if (!id) throw new Error("sem_id");
      let dif; try { dif = conferir(await jf(env, "/submission/" + id), c, m.condutor); } catch (e) { dif = ["não deu para reler"]; }
      await marcar(db, c.numero, dif.length ? "conferir" : "enviado", id, dif.length ? "Jotform gravou diferente: " + dif.join(", ") : null);
      out.push({ numero: c.numero, status: dif.length ? "conferir" : "enviado", id: id, erro: dif.length ? dif.join(", ") : undefined });
    } catch (e) {
      await marcar(db, c.numero, id ? "conferir" : "pendente", id, String(e && e.message || e));
      out.push({ numero: c.numero, status: id ? "conferir" : "pendente", erro: String(e && e.message || e) });
    }
  }
  return { ok: true, enviados: out };
}

export async function marcarPendente(db, numero) {
  await prepararColunas(db);
  await db.prepare("UPDATE checklist SET jotform_status = 'pendente' WHERE numero = ?1 AND jotform_id IS NULL").bind(numero).run();
}
