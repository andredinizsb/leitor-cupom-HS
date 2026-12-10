// POST /api/fotos/frota-planilha — a planilha (macro EnviarFrotaApp, no "Atualizar tudo") manda a frota para o app. X-HS-Token = RDO_TOKEN.
// Corpo: { tipo, completo?, por?, itens:[...] } — até 500 itens por chamada (a macro fatia; "completo" só no último lote ou num envio único).
//  tipo "veiculos":   { frota, placa, marca, modelo, ano, categoria, descricao, valor_km }   (tFrota; veículo que sumiu com completo=true vira "inativo", nunca é apagado)
//  tipo "plano":      { aplica_a, item, intervalo_km, intervalo_dias, intervalo_h?, obs }    (tPlanoManut)
//  tipo "manutencoes":{ numero, data, frota, placa, km, tipo, item, servico, oficina, nf, documento, cnpj, valor_pecas, valor_servico, valor_total, obs, ligado_a? }
//                     número MAN-AAAA-P##### = grava/atualiza; MAN-AAAA-###### (do app) = só o "Ligado a"; sem número = recusado (a macro numera antes).
//  tipo "documentos": { frota, veiculo, documento, numero, emissao, vencimento, responsavel, obs, categoria?, origem? }  (tDocFrota; linhas com origem "App" são ignoradas)
//  tipo "medicoes":   { frota, data, km?, horimetro?, fonte? }                                (BaseKM)
//  tipo "arquivos_servidor": { frota, caminho, nome, tamanho, modificado }  (índice das pastas "CONTROLE MANUTENÇÃO ..."; só o caminho, nada é copiado)
// Resposta: { ok, tipo, recebidos, inseridos, atualizados, iguais, ignorados, inativados?, sem_numero?, gemeos?, sumidos?, erros:[{linha,msg}] }
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { garantirFrota, importarDaPlanilha } from "../../../lib/frota-base.js";

export async function onRequestPost({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  await garantirFrota(env.DB);
  let r;
  try { r = await importarDaPlanilha(env.DB, d); }
  catch (e) { r = { ok: false, erro: "falha", msg: "Falha ao gravar: " + String((e && e.message) || e).slice(0, 200) }; }
  return resp(r, r.ok ? 200 : 400);
}
