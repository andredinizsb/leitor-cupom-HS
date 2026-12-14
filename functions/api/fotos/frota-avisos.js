// /api/fotos/frota-avisos — usado pelo robô do computador do escritório (HSGestao\ia\avisos.mjs). X-HS-Token = RDO_TOKEN.
// GET -> { ok, hoje, itens, inscricoes, chave }   POST { enviados: [id], sumiram: [id] } (aparelho que desligou os avisos sai da lista)
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { CHAVE_PUBLICA, vencimentos, inscricoes, resultadoEnvio } from "../../../lib/avisos.js";

function negado(request, env) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  return null;
}
export async function onRequestGet({ request, env }) {
  const n = negado(request, env); if (n) return n;
  return resp(Object.assign({ ok: true, chave: CHAVE_PUBLICA, inscricoes: await inscricoes(env.DB) }, await vencimentos(env.DB)));
}
export async function onRequestPost({ request, env }) {
  const n = negado(request, env); if (n) return n;
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  return resp(await resultadoEnvio(env.DB, d || {}));
}
