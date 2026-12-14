// /api/gestao/frota-avisos — liga/desliga a notificação de vencimentos NESTE aparelho (Painel da frota). POST pede o perfil Frota (_middleware).
// GET -> { ok, chave }   POST { acao: "ligar", inscricao, aparelho } | { acao: "desligar", endpoint }
import { resp, origemOk, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { CHAVE_PUBLICA, ligar, desligar } from "../../../lib/avisos.js";

export async function onRequestGet() { return resp({ ok: true, chave: CHAVE_PUBLICA }); }
export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const r = d.acao === "ligar" ? await ligar(env.DB, d.inscricao, data && data.quem, d.aparelho) : d.acao === "desligar" ? await desligar(env.DB, d.endpoint) : { ok: false, erro: "acao_invalida" };
  return resp(r, r.ok ? 200 : 400);
}
