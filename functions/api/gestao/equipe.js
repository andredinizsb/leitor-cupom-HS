// /api/gestao/equipe — tela "Documentos da equipe" (validade dos documentos dos colaboradores por cliente). Login do Access (_middleware.js); POST pede o perfil "pessoas".
// GET -> tudo da tela | ?contagem=1 -> só os números (menu e Painel) | ?historico=<pessoa> | ?email=1 -> prévia do e-mail diário
// POST { acao: data | cliente | documento | pessoa | vincular | desvincular | arquivar | ordem | emails | importar, ... } (lib/docs-equipe.js)
import { resp, origemOk, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import * as E from "../../../lib/docs-equipe.js";

export async function onRequestGet({ request, env, data }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const q = new URL(request.url).searchParams, h = parseInt(q.get("historico"), 10);
  if (h) return resp({ ok: true, historico: await E.historico(env.DB, h) });
  const T = await E.tudo(env.DB);
  if (q.get("contagem")) return resp({ ok: true, contagem: E.contagem(E.itens(T)) });
  if (q.get("email")) { const m = E.emailResumo(T, new URL(request.url).origin); return new Response('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prévia do e-mail</title><body style="margin:0;padding:20px;background:#fff"><!--email_off-->' + m.html + "<!--/email_off--></body></html>", { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }); }
  return resp(Object.assign({ ok: true, quem: data && data.quem }, T));
}
export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const r = await E.acao(env.DB, d || {}, (data && data.quem) || "gestao"), st = r._st || 200; delete r._st;
  return resp(r, st);
}
