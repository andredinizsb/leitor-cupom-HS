// /api/gestao/cintas — tela "Cintas e içamento" do escritório (indicadores, lista e relatório). Login do Cloudflare Access (_middleware.js).
// GET              -> peças (resumo), indicadores e a data da última sincronização com a planilha
// GET ?relatorio=1 -> o relatório gerencial pronto para ver e imprimir (o mesmo que vira PDF no servidor)
// POST { acao:"relatorio" } -> pede ao robô do PC para guardar o PDF no servidor
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { criarJob } from "../../../lib/frota-man.js";
import * as C from "../../../lib/cintas.js";
import { relatorioCintasHtml } from "../../../lib/cintas-relatorio.js";

export async function onRequestGet({ request, env }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const u = new URL(request.url), L = await C.listaPecas(env.DB);
  if (u.searchParams.get("relatorio")) return new Response(relatorioCintasHtml(L.pecas, L.hoje, { base: u.origin }), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  return resp({ ok: true, hoje: L.hoje, planilha_em: L.planilha_em, pecas: L.pecas.map(C.slim), indicadores: C.indicadores(L.pecas), pendentes_planilha: await C.pendentesQtde(env.DB) });
}

export async function onRequestPost({ request, env, data }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { d = {}; }
  if (d.acao !== "relatorio") return resp({ ok: false, erro: "acao_invalida" }, 400);
  const quem = (data && data.quem) || "gestao";
  const j = await criarJob(env.DB, { receita: "relatorio_cintas", ref: "CINTAS", entrada: { pedido_por: quem }, pedido_por: quem });
  return j.fila_cheia ? resp({ ok: false, erro: "fila_cheia", msg: "Há pedidos demais na fila do computador do escritório. Tente mais tarde." }, 503)
    : resp({ ok: true, msg: "Pedido enviado. Em alguns minutos o PDF aparece no servidor, em RELATORIOS\\CINTAS." });
}
