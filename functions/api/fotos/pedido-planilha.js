// POST /api/fotos/pedido-planilha — atalho para a planilha mandar UM pedido para aprovação no app (X-HS-Token = RDO_TOKEN, como as outras macros Enviar*App).
// Corpo: o pedido direto (sem "tipo"/"registros"): { numero, data, req, empresa, cnpj, fornecedor, contato, telefone, email, cond_pagto, prazo, frete_tipo, frete_valor, obra, frota, obs, total, criado_por, itens:[...] }
// Resposta: { ok, numero, status, resultado: criado|atualizado|mantido|erro, msg? }. Regras (número da planilha nunca DDMMAA9NN, pedido do app nunca é alterado...) em functions/api/compras/planilha.js.
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { garantir } from "../../../lib/compras.js";
import { pedido } from "../compras/planilha.js";

export async function onRequestPost({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d;
  try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  await garantir(env.DB);
  const por = String((d && d.criado_por) || "").slice(0, 60);
  let r;
  try { r = await pedido(env.DB, d || {}, por); } catch (e) { r = { numero: d && d.numero, resultado: "erro", msg: "Falha ao gravar: " + String((e && e.message) || e).slice(0, 160) }; }
  return resp(Object.assign({ ok: r.resultado !== "erro" }, r), r.resultado === "erro" ? 400 : 200);
}