// /api/fotos/frota-arquivar — arquivamento rápido da frota pelo robô do PC (HSGestao\ia\frota.mjs, tarefa arquivar_frota). X-HS-Token = RDO_TOKEN.
//   GET  ?listar=1[&dias=2][&limite=200] -> { ok, itens:[{id, ref, frota, nome, tipo, tamanho, pasta (relativa à pasta-base), fica_na_nuvem, ja_copiado}] }
//   POST {id, caminho, tamanho}          -> confere o tamanho; exceção (documento vigente, foto VEI:, manutenção "enviada") só registra a cópia;
//                                           o resto: apaga os bytes do D1/R2 e guarda o caminho. Resposta { ok, apagado, fica_na_nuvem? } (409 se o tamanho não confere)
// Os bytes saem em /api/fotos/frota-arquivo-bytes?id=. Regras em lib/frota-pc.js (§14 regra 2 do contrato da frota).
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { listarParaArquivar, confirmarArquivo } from "../../../lib/frota-pc.js";

function negado(request, env) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  return null;
}
export async function onRequestGet({ request, env }) {
  const n = negado(request, env); if (n) return n;
  const q = new URL(request.url).searchParams;
  if (q.get("listar") !== "1") return resp({ ok: false, erro: "parametros", msg: "Use ?listar=1" }, 400);
  const dias = q.get("dias") != null && q.get("dias") !== "" ? Math.max(0, parseInt(q.get("dias"), 10) || 0) : undefined;
  return resp(await listarParaArquivar(env.DB, { dias: dias, limite: parseInt(q.get("limite") || "200", 10) || 200 }));
}
export async function onRequestPost({ request, env }) {
  const n = negado(request, env); if (n) return n;
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const r = await confirmarArquivo(env, d, "robo-pc");
  return resp(r.j, r.status);
}
