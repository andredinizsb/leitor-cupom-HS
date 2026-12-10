// GET /api/fotos/frota-dossie?frota=064[&valores=1] — dossiê do veículo para o robô do PC montar o pacote (job dossie_frota, §17 [F-11]). X-HS-Token = RDO_TOKEN.
// O robô não passa pelo login do Access de /api/gestao/relatorio; por isso esta porta devolve o MESMO HTML (lib/relatorio.js, tipo "dossie"),
// com a foto do veículo embutida e o logo em endereço absoluto, mais os documentos "obrigatório para locação" com os arquivos.
// Resposta: { ok, frota, rotulo, pasta (relativa à pasta-base), nome, html, vencidos, anexos:[{doc_id, documento, numero, vencimento, arquivo:{id, nome, tipo, nuvem, servidor}|null}] }
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { relatorioHtml, dataUri } from "../../../lib/relatorio.js";
import { dadosDossie } from "../../../lib/frota-dossie.js";
import { anexosDossie, rotuloVeiculo } from "../../../lib/frota-pc.js";

export async function onRequestGet({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const u = new URL(request.url), q = u.searchParams;
  const d = await dadosDossie(env.DB, q.get("frota") || "", { valores: q.get("valores") === "1" });
  if (!d) return resp({ ok: false, erro: "nao_encontrado", msg: "Veículo não encontrado." }, 404);
  const mf = /id=(\d+)/.exec(d.foto || "");
  if (mf) {
    const f = await env.DB.prepare("SELECT id, tipo, r2_key FROM frota_arquivos WHERE id = ?1").bind(parseInt(mf[1], 10)).first();
    d.foto = f ? await dataUri(env, Object.assign({ tabela: "frota_arquivos" }, f)).catch(function () { return null; }) : null;
  }
  const v = d.v || {}, rot = rotuloVeiculo(v, v.frota);
  return resp({ ok: true, frota: v.frota, rotulo: rot, pasta: "RELATORIOS\\FROTA\\DOSSIÊS\\" + rot, nome: "Dossie " + v.frota + " " + d.hoje + ".pdf",
    vencidos: d.vencidos, html: relatorioHtml("dossie", d, { barra: false, base: u.origin }), anexos: await anexosDossie(env.DB, v.frota) });
}
