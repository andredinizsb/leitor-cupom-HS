// /api/gestao/frota-indicadores — indicadores da frota (parte 5) — login do Access, ver _middleware
// GET ?de=AAAA-MM-DD&ate=AAAA-MM-DD[&tipo&obra&categoria&responsavel&frota]  -> { custo_total, por_mes[], por_veiculo[], por_categoria[], prev_x_corr, realizadas, pendentes,
//      disponibilidade[], tempo_parado[], top_veiculos[], top_fornecedores[] }
// GET ...&formato=csv&quadro=por_mes|por_veiculo|por_categoria|top_fornecedores|disponibilidade|tempo_parado  -> CSV (";" com BOM, abre no Excel)
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { indicadores, csvQuadro, NOMES_QUADROS } from "../../../lib/frota-indicadores.js";

export async function onRequestGet({ request, env, data }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const p = new URL(request.url).searchParams, o = {};
  ["de", "ate", "tipo", "obra", "categoria", "responsavel", "frota"].forEach(function (k) { const v = (p.get(k) || "").trim(); if (v) o[k] = v.slice(0, 40); });
  const ind = await indicadores(env.DB, o);
  if (p.get("formato") === "csv") {
    const q = p.get("quadro") || "", t = csvQuadro(ind, q);
    if (t == null) return resp({ ok: false, erro: "quadro", msg: "Quadro deve ser " + NOMES_QUADROS.join(", ") + "." }, 400);
    return new Response(t, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="frota-' + q + "-" + ind.de + "-a-" + ind.ate + '.csv"', "Cache-Control": "no-store" } });
  }
  return resp(Object.assign({ ok: true, quem: data && data.quem, quadros: NOMES_QUADROS }, ind));
}
