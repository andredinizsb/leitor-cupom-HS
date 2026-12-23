// /api/fotos/equipe — documentos da equipe, lado do robô do computador do escritório (HSGestao\ia\docs-equipe.mjs). X-HS-Token = RDO_TOKEN.
// GET -> { ok, hoje, email: { assunto, html, para, contagem } }   GET ?dados=1 -> tudo (conferência)   POST { acao: "importar", ... } -> carga conferida
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import * as E from "../../../lib/docs-equipe.js";

function negado(request, env) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  return semBanco(env) ? resp(ERRO_BANCO, 503) : null;
}
export async function onRequestGet({ request, env }) {
  const n = negado(request, env); if (n) return n;
  const T = await E.tudo(env.DB);
  return resp(new URL(request.url).searchParams.get("dados") ? Object.assign({ ok: true }, T) : { ok: true, hoje: T.hoje, email: E.emailResumo(T) });
}
export async function onRequestPost({ request, env }) {
  const n = negado(request, env); if (n) return n;
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  if (!d || d.acao !== "importar") return resp({ ok: false, erro: "acao_invalida" }, 400);
  const r = await E.importar(env.DB, d, "carga inicial (planilhas)"), st = r._st || 200; delete r._st;
  return resp(r, st);
}
