// GET /api/aut/exportar — canhotos (autorizações com cupom registrado) para a planilha: Integração de custos, Fase B (11/12/2026).
// A planilha usa o nº do cupom (NFC-e) + CNPJ do posto para ratear a NF mensal do posto (que lista os cupons) pela obra/veículo de cada canhoto.
// Só leitura. Protegido pelo mesmo token do RDO (cabeçalho X-HS-Token = variável RDO_TOKEN).
import { resp, semBanco, ERRO_BANCO, statusVisivel } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { frotaDe } from "../../../lib/frota.js";

export async function onRequestGet({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const rs = await env.DB.prepare(
    "SELECT a.numero, a.tipo, a.status, a.validade, a.empresa, a.obra, a.veiculo, a.combustivel, " +
    "t.data_cupom, t.cnpj, t.estabelecimento, t.chave_nfce, t.numero_nf, t.valor_total, t.parcial " +
    "FROM atendimentos t JOIN autorizacoes a ON a.numero = t.numero ORDER BY t.id LIMIT 50000").all();
  const canhotos = (rs.results || []).map(function (x) {
    return { Numero: x.numero, Tipo: x.tipo || "", Status: statusVisivel(x), Empresa: x.empresa || "", Obra: x.obra || "",
      Veiculo: x.veiculo || "", Frota: frotaDe(x.veiculo).frota || "", Combustivel: x.combustivel || "",
      "Data cupom": x.data_cupom || "", CNPJ: String(x.cnpj || "").replace(/\D/g, ""), Estabelecimento: x.estabelecimento || "",
      "NFC-e": x.numero_nf == null ? "" : String(x.numero_nf), "Chave NFC-e": x.chave_nfce || "",
      Valor: x.valor_total == null ? null : Number(x.valor_total), Parcial: x.parcial ? "Sim" : "Não" };
  });
  return resp({ ok: true, gerado_em: new Date().toISOString(), canhotos: canhotos });
}
