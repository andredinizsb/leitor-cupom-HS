// /api/gestao/frota-abast — abastecimento por frota (parte 6, §15): junção do cupom do Despesas (Jotform) com a autorização (km). Login do Access, ver _middleware.
// GET  ?f=064&de=AAAA-MM-DD&ate=AAAA-MM-DD[&sync=1|forcar][&formato=csv]  -> { resumo, por_mes[], linhas[], sync }
//      sync=1: sincroniza com o Jotform se a última foi há mais de 30 min (sync=forcar: agora). Sem chave/Jotform fora: mostra o que já foi lido.
// POST { acao:"canhoto", frota, data, combustivel, litros, valor?, km?, posto?, canhoto?, obra?, colaborador?, obs?, confirmar? }  -> canhoto digitado pelo escritório (14/12)
//      { acao:"excluir_canhoto", id }  -> marca o canhoto como excluído (nada é apagado)
// POST { acao:"km", id, km }  -> corrige o km de um abastecimento (fonte "manual"; a sincronização não sobrescreve). Litros, valor e frota se corrigem NA DESPESA.
import { resp, origemOk, semBanco, ERRO_BANCO, num } from "../../../lib/aut.js";
import { garantirFrota, normFrota, dataIso, stmtEvento, hojeBR } from "../../../lib/frota-base.js";
import { sincronizarAbast, listarAbast, csvAbast, NOME_ALERTA, novoCanhoto, excluirCanhoto, COMBUSTIVEIS } from "../../../lib/frota-abast.js";

export async function onRequestGet({ request, env, data }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const p = new URL(request.url).searchParams;
  const f = p.get("f") ? normFrota(p.get("f")) : null;
  if (p.get("f") && !f) return resp({ ok: false, erro: "frota_invalida", msg: "Número de frota inválido." }, 400);
  let sync = null;
  if (p.get("sync")) { try { sync = await sincronizarAbast(env, { forcar: p.get("sync") === "forcar", quem: data && data.quem }); } catch (e) { sync = { ok: false, erro: "falha", msg: "Não deu para atualizar agora: " + e.message }; } }
  const r = await listarAbast(env.DB, { frota: f, de: dataIso(p.get("de")), ate: dataIso(p.get("ate")) });
  if (p.get("formato") === "csv") {
    return new Response(csvAbast(r), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="abastecimento' + (f ? "-" + f : "") + "-" + r.de + "-a-" + r.ate + '.csv"', "Cache-Control": "no-store" } });
  }
  return resp(Object.assign({ ok: true, quem: data && data.quem, frota: f, sync: sync, nomes_alerta: NOME_ALERTA, combustiveis: COMBUSTIVEIS }, r));
}

export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const db = env.DB, quem = (data && data.quem) || "";
  await garantirFrota(db);
  if (d.acao === "km") {
    const a = await db.prepare("SELECT * FROM frota_abast WHERE id = ?1").bind(Number(d.id) || 0).first();
    if (!a) return resp({ ok: false, erro: "nao_encontrado", msg: "Abastecimento não encontrado." }, 404);
    if (!a.frota) return resp({ ok: false, erro: "sem_frota", msg: "Primeiro corrija a frota na despesa (tela Despesas)." }, 400);
    const km = num(/^\s*\d{1,3}(\.\d{3})+\s*$/.test(String(d.km == null ? "" : d.km)) ? String(d.km).replace(/\./g, "") : d.km);   // "12.300" = doze mil e trezentos
    if (km != null && !(km > 0 && km < 5e6)) return resp({ ok: false, erro: "km", msg: "Km inválido." }, 400);
    const k = km == null ? null : Math.round(km);
    await db.batch([
      db.prepare("UPDATE frota_abast SET km = ?2, km_fonte = ?3, atualizado_por = ?4 WHERE id = ?1").bind(a.id, k, k == null ? null : "manual", quem),
      stmtEvento(db, { quem: quem, canal: "gestao", ent: "abast", ref: a.despesa_id, frota: a.frota, acao: "km_abast", detalhe: { antes: a.km, depois: k, data: a.data } })
    ]);
    return resp({ ok: true, id: a.id, km: k });
  }
  if (d.acao === "canhoto") { const r = await novoCanhoto(db, d, quem); return resp(r, r.ok ? 200 : r.erro === "duplicado" ? 409 : r.erro === "nao_encontrado" ? 404 : 400); }
  if (d.acao === "excluir_canhoto") { const r = await excluirCanhoto(db, d.id, quem); return resp(r, r.ok ? 200 : 400); }
  return resp({ ok: false, erro: "acao_invalida" }, 400);
}
