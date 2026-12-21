// /api/fotos/cintas-planilha — a planilha (macro ModCintasApp, no "Atualizar tudo") troca dados das cintas com o app. X-HS-Token = RDO_TOKEN.
//  POST { tipo:"pecas", itens:[[27 colunas do cinCad + etapa]], aviso_dias, locais:[...], completo?, todas?:[tags] }   cadastro automático -> app (até 500 por chamada)
//  POST { tipo:"eventos", insp:[{data,tag,tipo,local,fabricante,...,checks:{}}], mov:[{data,tipo,tag,de,para,...}] }     o que está nas tabelas tCinInsp/tCinMov -> app
//  GET  ?pendentes=1                    inspeções e movimentações feitas no celular que a planilha ainda não puxou (texto com TAB, uma por linha: I... / M...)
//  POST { tipo:"baixa", refs:["INS-000001","MOV-000002"] }   a planilha já gravou essas linhas
//  GET  ?conferir=1                     diferenças entre a situação calculada aqui e a da planilha (deve vir vazio)
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import * as C from "../../../lib/cintas.js";

function negado(request, env) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  return null;
}
export async function onRequestGet({ request, env }) {
  const n = negado(request, env); if (n) return n;
  const q = new URL(request.url).searchParams, db = env.DB;
  if (q.get("pendentes")) { const L = await C.pendentesParaPlanilha(db); return new Response(L.join("\n"), { headers: { "Content-Type": "text/tab-separated-values; charset=utf-8", "Cache-Control": "no-store", "X-Total": String(L.length) } }); }
  if (q.get("conferir")) return resp({ ok: true, diferencas: await C.conferirComPlanilha(db) });
  return resp({ ok: false, erro: "parametros" }, 400);
}
export async function onRequestPost({ request, env }) {
  const n = negado(request, env); if (n) return n;
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const db = env.DB; let r;
  try {
    if (d.tipo === "pecas") r = await C.importarPecas(db, d);
    else if (d.tipo === "eventos") r = await C.importarEventos(db, d);
    else if (d.tipo === "baixa") r = await C.baixarRefs(db, d.refs);
    else if (d.tipo === "fotos") r = await C.atualizarFotosServidor(db, d.tags);
    else r = { ok: false, erro: "tipo" };
  } catch (e) { r = { ok: false, erro: "falha", msg: "Falha ao gravar: " + String((e && e.message) || e).slice(0, 200) }; }
  return resp(r, r.ok ? 200 : 400);
}
