// /api/gestao/frota-os — ordens de serviço da frota (parte 4) — login do Access, ver _middleware (alterar pede o perfil frota)
// GET  [?etapa&frota&prioridade&responsavel&de&ate&abertas=1]  -> { os:[...], etapas, prioridades, tipos }
// GET  ?n=OS-AAAA-####                                          -> { os: {..., eventos, pendencias, manutencoes, anexos} }
// GET  ?job=<id>                                                -> estado da sugestão da IA (triagem_checklist)
// POST { acao:"criar", frota, titulo, descricao, tipo, prioridade, pend_ids[], prev_itens[], oficina, valor_orcado, previsto_para, responsavel }
//      { acao:"editar", numero, ...campos } · { acao:"etapa", numero, para, obs, motivo (voltar), oficina, valor_orcado, parado (em_andamento) }
//      { acao:"concluir", numero, man_numero } · { acao:"cancelar", numero, motivo } · { acao:"sugerir_ia", frota, pend_ids[] }
import { resp, origemOk, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { arquivosDoRef } from "../../../lib/frota.js";
import { normFrota } from "../../../lib/frota-base.js";
import { listarOs, umaOs, criarOs, editarOs, moverOs, concluirOs, cancelarOs, sugerirOsIA, lerJob, ETAPAS, NOME_ETAPA, PRIORIDADES_OS, TIPOS_OS } from "../../../lib/frota-os.js";

function saida(r) {
  if (r && r.ok) return resp(r);
  return resp({ ok: false, erro: (r && r.erro) || "erro", msg: (r && r.msg) || "Não foi possível." }, (r && r.status) || 400);
}

export async function onRequestGet({ request, env, data }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const p = new URL(request.url).searchParams;
  if (p.get("job")) {
    const j = await lerJob(env.DB, p.get("job"));
    if (!j || j.receita !== "triagem_checklist" || !/^FROTA:/.test(j.ref || "")) return resp({ ok: false, erro: "nao_encontrado" }, 404);
    return resp({ ok: true, job: j });
  }
  if (p.get("n")) {
    const o = await umaOs(env.DB, p.get("n"));
    if (!o) return resp({ ok: false, erro: "nao_encontrada", msg: "OS não encontrada." }, 404);
    o.anexos = await arquivosDoRef(env.DB, "OS:" + o.numero);
    return resp({ ok: true, quem: data && data.quem, os: o });
  }
  const L = await listarOs(env.DB, { etapa: p.get("etapa"), frota: p.get("frota") ? normFrota(p.get("frota")) : null, prioridade: p.get("prioridade"), responsavel: p.get("responsavel"),
    de: p.get("de"), ate: p.get("ate"), abertas: p.get("abertas") === "1" });
  return resp({ ok: true, quem: data && data.quem, os: L, etapas: ETAPAS.concat("cancelada").map(function (e) { return { valor: e, nome: NOME_ETAPA[e] }; }), prioridades: PRIORIDADES_OS, tipos: TIPOS_OS });
}

export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d;
  try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const quem = (data && data.quem) || "", o = { quem: quem, canal: "gestao" };
  if (d.acao === "criar") return saida(await criarOs(env, d, o));
  if (d.acao === "editar") return saida(await editarOs(env, d.numero, d, o));
  if (d.acao === "etapa") return saida(await moverOs(env, d.numero, d, o));
  if (d.acao === "concluir") return saida(await concluirOs(env, d.numero, d, o));
  if (d.acao === "cancelar") return saida(await cancelarOs(env, d.numero, d, o));
  if (d.acao === "sugerir_ia") return saida(await sugerirOsIA(env, d, quem));
  return resp({ ok: false, erro: "acao_invalida", msg: "Ação deve ser criar, editar, etapa, concluir, cancelar ou sugerir_ia." }, 400);
}
