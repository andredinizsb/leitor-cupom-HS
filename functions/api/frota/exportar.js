// GET /api/frota/exportar — frota do app para a planilha: manutenções (colunas da tManutencoes), pendências (tPendFrota) e documentos (tDocFrota).
// Protegido pelo mesmo token do RDO (cabeçalho X-HS-Token = variável RDO_TOKEN).
// Frota parte 5 (10/12, acréscimo): só com ?extra=1 vêm, NO FIM, "veiculos" (colunas que o app guarda) e "ordens_servico". Sem extra=1 a resposta é a mesma de antes.
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { linhaManut, linhaPend, linhaDoc, arquivosPorRef, sincronizarPendencias, garantirOrigem } from "../../../lib/frota.js";
import { garantirFrota } from "../../../lib/frota-base.js";

export async function onRequestGet({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const db = env.DB;
  await garantirOrigem(db);   // colunas origem / ligado_a (a planilha faz upsert pelo "Numero"; "Origem" = App | Planilha)
  await sincronizarPendencias(db, 45);
  const m = (await db.prepare("SELECT * FROM frota_manut WHERE excluido = 0 ORDER BY data DESC LIMIT 20000").all()).results || [];
  // Frota parte 3 (10/12): manutenção lançada pelo Campo e ainda não validada pelo escritório ("enviada") não vai para a planilha [F-4]
  for (let i = m.length - 1; i >= 0; i--) if (m[i].situacao === "enviada") m.splice(i, 1);
  const p = (await db.prepare("SELECT * FROM frota_pend ORDER BY id LIMIT 20000").all()).results || [];
  const d = (await db.prepare("SELECT * FROM frota_docs ORDER BY id LIMIT 20000").all()).results || [];
  const am = await arquivosPorRef(db, "MAN:"), ad = await arquivosPorRef(db, "DOC:");
  const saida = { ok: true, gerado_em: new Date().toISOString(),
    manutencoes: m.map(function (x) { return linhaManut(x, am["MAN:" + x.numero], new URL(request.url).searchParams.get("extra") === "1"); }),
    pendencias: p.map(linhaPend),
    documentos: d.map(function (x) { return linhaDoc(x, ad["DOC:" + x.id]); }) };
  if (new URL(request.url).searchParams.get("extra") === "1") {
    await garantirFrota(db);
    const v = (await db.prepare("SELECT * FROM frota_veiculos ORDER BY frota").all()).results || [];
    const o = (await db.prepare("SELECT * FROM frota_os ORDER BY numero LIMIT 20000").all()).results || [];
    saida.veiculos = v.map(linhaVeiculoApp);
    saida.ordens_servico = o.map(linhaOs);
  }
  return resp(saida);
}
// [parte 5] só no ?extra=1
function linhaVeiculoApp(v) {
  return { Frota: v.frota, Status: v.status || "", "Status desde": v.status_desde || "", "Motivo do status": v.status_motivo || "", Tipo: v.tipo || "", "Patrimônio": v.patrimonio || "",
    Chassi: v.chassi || "", RENAVAM: v.renavam || "", Cor: v.cor || "", "Combustível": v.combustivel || "", Medidor: v.medidor || "", "Tanque (L)": v.tanque_l == null ? "" : v.tanque_l,
    "Aquisição": v.aquisicao_data || "", "Obs. da aquisição": v.aquisicao_obs || "", Obra: v.obra || "", "Responsável": v.responsavel || "",
    "Km atual": v.km_atual == null ? "" : v.km_atual, "Horímetro atual": v.horimetro_atual == null ? "" : v.horimetro_atual, "Medição em": v.medicao_em || "", "Fonte da medição": v.medicao_fonte || "",
    Atualizado: v.atualizado_em || "", "Atualizado por": v.atualizado_por || "" };
}
const ETAPA_OS = { solicitada: "Solicitada", aguardando_orcamento: "Aguardando orçamento", aguardando_aprovacao: "Aguardando aprovação", aguardando_execucao: "Aguardando execução", em_andamento: "Em andamento", concluida: "Concluída", cancelada: "Cancelada" };
function linhaOs(o) {
  let pend = []; try { pend = JSON.parse(o.pend_ids || "[]"); } catch (e) {}
  let prev = []; try { prev = JSON.parse(o.prev_itens || "[]"); } catch (e) {}
  return { Numero: o.numero, Frota: o.frota, Obra: o.obra || "", "Título": o.titulo || "", "Descrição": o.descricao || "", Tipo: o.tipo || "", Prioridade: o.prioridade || "",
    Etapa: ETAPA_OS[o.etapa] || o.etapa || "", Origem: o.origem || "", Solicitante: o.solicitante || "", "Responsável": o.responsavel || "", Oficina: o.oficina || "", CNPJ: o.cnpj || "",
    "Valor orçado": o.valor_orcado == null ? "" : o.valor_orcado, "Aprovado por": o.aprovado_por || "", "Aprovado em": o.aprovado_em || "", "Previsto para": o.previsto_para || "",
    Parado: o.parado ? "Sim" : "Não", "Parado desde": o.parado_desde || "", "Liberado em": o.liberado_em || "", "Manutenção": o.man_numero || "", "Pendências": pend.join(", "),
    "Itens da preventiva": prev.join(", "), "Motivo do cancelamento": o.cancel_motivo || "", Criado: o.criado_em || "", "Criado por": o.criado_por || "", Atualizado: o.atualizado_em || "" };
}
