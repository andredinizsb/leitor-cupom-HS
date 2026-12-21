// GET /api/fotos/cintas-relatorio — HTML do relatório gerencial de cintas para o robô do PC virar PDF (job relatorio_cintas). X-HS-Token = RDO_TOKEN.
// Resposta: { ok, nome, pasta (relativa à pasta-base do servidor), html, resumo:{pecas, liberadas, bloqueadas, ...} }
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import * as C from "../../../lib/cintas.js";
import { relatorioCintasHtml } from "../../../lib/cintas-relatorio.js";

export async function onRequestGet({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const u = new URL(request.url), L = await C.listaPecas(env.DB), hoje = C.hojeBR();
  const I = C.indicadores(L.pecas);
  return resp({ ok: true, nome: "Relatorio de Cintas " + hoje + ".pdf", pasta: "RELATORIOS\\CINTAS", resumo: I, html: relatorioCintasHtml(L.pecas, hoje, { base: u.origin }) });
}
