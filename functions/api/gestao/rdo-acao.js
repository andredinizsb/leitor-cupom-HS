// POST /api/gestao/rdo-acao — a gestão revisa o RDO antes de finalizar (login do Access, ver _middleware)
//   { numero, acao: "editar", campos: { ...qualquer campo do RDO... }, fotos: [{ id, etapa, legenda }] }
//     campos: empresa, obra, obra_desc, cliente, data_inicio, data_fim, colaboradores, descricao, frota, km_inicial, km_final,
//             mesma_frota, frota_exec, km_exec_inicial, km_exec_final, houve_material, materiais, clima_manha, clima_tarde,
//             ocorrencias, seguranca {dds, apr, pt}, responsavel   (01/12/2026: todos os campos; os que não vierem ficam como estão)
//   { numero, acao: "finalizar", assinatura: "data:image/png;base64,..." }  -> assinatura da gestão + status Finalizado (aí sai o relatório final)
//   { numero, acao: "finalizar", manual: true }  -> finalizado sem assinatura digital (RDO impresso e assinado à mão)
//   editar também vale para RDO finalizado (01/12): mantém status e assinaturas e marca o relatório para ser refeito no servidor
import { resp, semBanco, ERRO_BANCO, txt, num, agora, assinaturaValida } from "../../../lib/aut.js";
import { CLIMAS, ETAPAS, SEM_VEICULO, inteiro, dataHora, bool, lista, objeto } from "../../../lib/rdo.js";
import { atualizarNoJotform } from "../../../lib/rdo-jotform.js";

export async function onRequestPost({ request, env, data, waitUntil }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d;
  try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const db = env.DB, numero = txt(d.numero, 30), quem = (data && data.quem) || "gestao";
  const r = numero && await db.prepare("SELECT * FROM rdo WHERE numero = ?1").bind(numero).first();
  if (!r) return resp({ ok: false, erro: "nao_encontrado", msg: "RDO não encontrado." }, 404);
  const fin = r.status === "Finalizado";
  // 01/12: RDO finalizado também pode ser editado (correções depois); só não pode ser finalizado de novo
  if (fin && d.acao !== "editar") return resp({ ok: false, erro: "finalizado", msg: "Este RDO já foi finalizado." }, 409);

  if (d.acao === "editar") {
    const c = d.campos || {}, tem = function (k) { return Object.prototype.hasOwnProperty.call(c, k); };
    const ruim = function (msg) { return resp({ ok: false, msg: msg }, 400); };
    const v = {};   // valores finais (o que não veio fica como está)
    v.empresa = tem("empresa") ? (["HS", "MC"].includes(c.empresa) ? c.empresa : null) : r.empresa;
    v.obra = tem("obra") ? txt(c.obra, 30) : r.obra;
    v.obra_desc = tem("obra_desc") ? txt(c.obra_desc, 160) : r.obra_desc;
    v.cliente = tem("cliente") ? txt(c.cliente, 120) : r.cliente;
    if (!v.cliente) return ruim("Informe o cliente.");
    v.data_inicio = tem("data_inicio") ? dataHora(c.data_inicio) : r.data_inicio;
    v.data_fim = tem("data_fim") ? dataHora(c.data_fim) : r.data_fim;
    if (!v.data_inicio || !v.data_fim) return ruim("Informe a data e hora de início e de fim.");
    if (v.data_fim < v.data_inicio) return ruim("O fim não pode ser antes do início.");
    const colabs = tem("colaboradores") ? (Array.isArray(c.colaboradores) ? c.colaboradores : String(c.colaboradores || "").split(/[,;\n]/)).map(function (x) { return txt(x, 80); }).filter(Boolean).slice(0, 40) : lista(r.colaboradores);
    if (!colabs.length) return ruim("Informe os colaboradores.");
    v.colaboradores = JSON.stringify(colabs);
    v.descricao = tem("descricao") ? txt(c.descricao, 4000) : r.descricao;
    if (!v.descricao) return ruim("Informe as atividades.");
    v.frota = tem("frota") ? txt(c.frota, 60) : r.frota;
    if (!v.frota) return ruim("Informe o veículo do deslocamento.");
    v.km_inicial = tem("km_inicial") ? inteiro(c.km_inicial) : r.km_inicial;
    v.km_final = tem("km_final") ? inteiro(c.km_final) : r.km_final;
    if (v.km_inicial == null || v.km_final == null || v.km_final < v.km_inicial) return ruim("Confira o km inicial e o final.");
    const mesma = tem("mesma_frota") ? bool(c.mesma_frota) : !!r.mesma_frota;
    v.mesma_frota = mesma ? 1 : 0;
    if (mesma) { v.frota_exec = null; v.km_exec_inicial = null; v.km_exec_final = null; }
    else {
      v.frota_exec = (tem("frota_exec") ? txt(c.frota_exec, 60) : r.frota_exec) || SEM_VEICULO;
      if (v.frota_exec === SEM_VEICULO) { v.km_exec_inicial = null; v.km_exec_final = null; }
      else {
        v.km_exec_inicial = tem("km_exec_inicial") ? inteiro(c.km_exec_inicial) : r.km_exec_inicial;
        v.km_exec_final = tem("km_exec_final") ? inteiro(c.km_exec_final) : r.km_exec_final;
        if (v.km_exec_inicial == null || v.km_exec_final == null || v.km_exec_final < v.km_exec_inicial) return ruim("Confira o km do veículo da execução.");
      }
    }
    const houve = tem("houve_material") ? bool(c.houve_material) : !!r.houve_material;
    const mats = !houve ? [] : tem("materiais") ? (Array.isArray(c.materiais) ? c.materiais : []).slice(0, 40).map(function (m) {
      return { descricao: txt(m && m.descricao, 160), qtd: num(m && m.qtd), unidade: txt(m && m.unidade, 10) };
    }).filter(function (m) { return m.descricao; }) : lista(r.materiais);
    if (houve && !mats.length) return ruim("Informe os materiais aplicados (ou marque que não houve material).");
    v.houve_material = houve ? 1 : 0; v.materiais = JSON.stringify(mats);
    v.clima_manha = tem("clima_manha") ? (CLIMAS.includes(c.clima_manha) ? c.clima_manha : null) : r.clima_manha;
    v.clima_tarde = tem("clima_tarde") ? (CLIMAS.includes(c.clima_tarde) ? c.clima_tarde : null) : r.clima_tarde;
    v.ocorrencias = tem("ocorrencias") ? txt(c.ocorrencias, 2000) : r.ocorrencias;
    const s = tem("seguranca") ? (c.seguranca || {}) : objeto(r.seguranca);
    v.seguranca = JSON.stringify({ dds: !!s.dds, apr: !!s.apr, pt: !!s.pt });
    v.responsavel = tem("responsavel") ? txt(c.responsavel, 80) : r.responsavel;
    if (!v.responsavel) return ruim("Informe o responsável.");
    v.editado_por = quem; v.editado_em = agora();

    const cols = Object.keys(v), stmts = [];
    stmts.push(db.prepare("UPDATE rdo SET " + cols.map(function (k, i) { return k + " = ?" + (i + 2); }).join(", ") + " WHERE numero = ?1").bind(numero, ...cols.map(function (k) { return v[k]; })));
    // fotos: etapa e legenda
    (Array.isArray(d.fotos) ? d.fotos : []).slice(0, 40).forEach(function (f) {
      const id = inteiro(f && f.id); if (!id) return;
      stmts.push(db.prepare("UPDATE rdo_fotos SET etapa = ?3, legenda = ?4 WHERE id = ?1 AND numero = ?2").bind(id, numero, ETAPAS.includes(f.etapa) ? f.etapa : null, txt(f.legenda, 200)));
    });
    // finalizado: apaga a marca de "relatório salvo" -> o Atualizar tudo da planilha refaz o PDF no servidor (com as fotos que já estão lá)
    if (fin) stmts.push(db.prepare("DELETE FROM relatorios WHERE tipo = 'rdo' AND numero = ?1").bind(numero));
    await db.batch(stmts);
    // 17/12: a correção também vai para o envio do Jotform (se o RDO ainda não foi, vai já corrigido)
    if (typeof waitUntil === "function") waitUntil(atualizarNoJotform(env, numero).catch(function () {}));
    return resp({ ok: true, numero: numero, refazer_relatorio: fin });
  }

  if (d.acao === "finalizar" && d.manual === true) {   // 01/12: impresso e assinado à mão pelo gestor -> finaliza sem assinatura digital
    await db.prepare("UPDATE rdo SET assinatura_gestao = NULL, assinado_gestao_por = ?2, assinado_gestao_em = ?3, status = 'Finalizado' WHERE numero = ?1")
      .bind(numero, quem, agora()).run();
    return resp({ ok: true, numero: numero, status: "Finalizado", manual: true });
  }
  if (d.acao === "finalizar") {
    if (!assinaturaValida(d.assinatura)) return resp({ ok: false, erro: "sem_assinatura", msg: "Assine para finalizar o RDO." }, 400);
    await db.prepare("UPDATE rdo SET assinatura_gestao = ?2, assinado_gestao_por = ?3, assinado_gestao_em = ?4, status = 'Finalizado' WHERE numero = ?1")
      .bind(numero, d.assinatura, quem, agora()).run();
    return resp({ ok: true, numero: numero, status: "Finalizado" });
  }
  return resp({ ok: false, erro: "acao_invalida" }, 400);
}
