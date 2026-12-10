// /api/gestao/frota-acessorios — acessórios de içamento e segurança por veículo (parte 6, §16). Login do Access; gravar exige perfil frota (_middleware).
// GET  ?f=064               -> { acessorios:[...com situacao_validade], tipos, situacoes, laudos:[documentos do veículo que podem cobrir o item] }
// POST { acao:"salvar", id?, frota, tipo, identificacao, capacidade, medida, fabricante, inspecao_em, validade, situacao, laudo_doc_id, obs }
// POST { acao:"desativar", id, motivo? }   -> sai da lista (ativo = 0); nada é apagado
import { resp, origemOk, semBanco, ERRO_BANCO, txt, agora } from "../../../lib/aut.js";
import { garantirFrota, normFrota, dataIso, hojeBR, situacaoValidade, stmtEvento, diferencas } from "../../../lib/frota-base.js";

export const TIPOS_ACES = ["Cinta", "Manilha", "Gancho", "Cabo de aço", "Corrente", "Extintor", "Linha de vida", "Calço", "Cone/sinalização", "Outro"];
export const SITUACOES_ACES = ["Apto", "Reprovado", "Fora de uso"];
const CAMPOS = ["tipo", "identificacao", "capacidade", "medida", "fabricante", "inspecao_em", "validade", "situacao", "laudo_doc_id", "obs"];

export async function onRequestGet({ request, env }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const db = env.DB, p = new URL(request.url).searchParams, f = normFrota(p.get("f"));
  await garantirFrota(db);
  if (!f) return resp({ ok: false, erro: "frota_invalida", msg: "Informe o veículo (?f=064)." }, 400);
  const hoje = hojeBR();
  const r = await db.batch([
    db.prepare("SELECT * FROM frota_acessorios WHERE frota = ?1 AND ativo = 1 ORDER BY tipo, identificacao").bind(f),
    db.prepare("SELECT id, documento, numero, vencimento, categoria FROM frota_docs WHERE frota = ?1 AND ativo = 1 ORDER BY documento").bind(f)
  ]);
  return resp({ ok: true, frota: f, tipos: TIPOS_ACES, situacoes: SITUACOES_ACES, laudos: r[1].results || [],
    acessorios: (r[0].results || []).map(function (a) { return Object.assign({}, a, { situacao_validade: situacaoValidade(a.validade, false, hoje) }); }) });
}

export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const db = env.DB, quem = (data && data.quem) || "", quando = agora();
  await garantirFrota(db);
  if (d.acao === "desativar") {
    const a = await db.prepare("SELECT * FROM frota_acessorios WHERE id = ?1 AND ativo = 1").bind(Number(d.id) || 0).first();
    if (!a) return resp({ ok: false, erro: "nao_encontrado", msg: "Acessório não encontrado." }, 404);
    await db.batch([
      db.prepare("UPDATE frota_acessorios SET ativo = 0, atualizado_em = ?2, atualizado_por = ?3 WHERE id = ?1").bind(a.id, quando, quem),
      stmtEvento(db, { quem: quem, canal: "gestao", ent: "acessorio", ref: String(a.id), frota: a.frota, acao: "acessorio_desativado", detalhe: { tipo: a.tipo, identificacao: a.identificacao, motivo: txt(d.motivo, 200) } })
    ]);
    return resp({ ok: true, id: a.id });
  }
  if (d.acao !== "salvar") return resp({ ok: false, erro: "acao_invalida" }, 400);
  const erro = function (m) { return resp({ ok: false, erro: "dados", msg: m }, 400); };
  const n = {
    tipo: txt(d.tipo, 40), identificacao: txt(d.identificacao, 80), capacidade: txt(d.capacidade, 40), medida: txt(d.medida, 40), fabricante: txt(d.fabricante, 80),
    inspecao_em: d.inspecao_em ? dataIso(d.inspecao_em) : null, validade: d.validade ? dataIso(d.validade) : null, situacao: txt(d.situacao, 20) || "Apto",
    laudo_doc_id: d.laudo_doc_id ? Number(d.laudo_doc_id) || null : null, obs: txt(d.obs, 500)
  };
  if (!n.tipo || TIPOS_ACES.indexOf(n.tipo) < 0) return erro("Escolha o tipo.");
  if (SITUACOES_ACES.indexOf(n.situacao) < 0) return erro("Situação deve ser Apto, Reprovado ou Fora de uso.");
  if (d.inspecao_em && !n.inspecao_em) return erro("Data da inspeção inválida.");
  if (d.validade && !n.validade) return erro("Validade inválida.");
  if (n.inspecao_em && n.validade && n.validade < n.inspecao_em) return erro("A validade não pode ser antes da inspeção.");
  if (d.id) {
    const a = await db.prepare("SELECT * FROM frota_acessorios WHERE id = ?1 AND ativo = 1").bind(Number(d.id) || 0).first();
    if (!a) return resp({ ok: false, erro: "nao_encontrado", msg: "Acessório não encontrado." }, 404);
    if (n.laudo_doc_id && !(await db.prepare("SELECT 1 AS x FROM frota_docs WHERE id = ?1 AND frota = ?2").bind(n.laudo_doc_id, a.frota).first())) return erro("Esse laudo não é deste veículo.");
    const dif = diferencas(a, n, CAMPOS);
    if (!Object.keys(dif).length) return resp({ ok: true, id: a.id, sem_mudanca: true });
    await db.batch([
      db.prepare("UPDATE frota_acessorios SET " + CAMPOS.map(function (k, i) { return k + " = ?" + (i + 2); }).join(", ") + ", atualizado_em = ?12, atualizado_por = ?13 WHERE id = ?1")
        .bind(a.id, n.tipo, n.identificacao, n.capacidade, n.medida, n.fabricante, n.inspecao_em, n.validade, n.situacao, n.laudo_doc_id, n.obs, quando, quem),
      stmtEvento(db, { quem: quem, canal: "gestao", ent: "acessorio", ref: String(a.id), frota: a.frota, acao: "acessorio_editado", detalhe: dif })
    ]);
    return resp({ ok: true, id: a.id });
  }
  const f = normFrota(d.frota);
  if (!f || !(await db.prepare("SELECT 1 AS x FROM frota_veiculos WHERE frota = ?1").bind(f).first())) return resp({ ok: false, erro: "nao_encontrado", msg: "Veículo não encontrado." }, 404);
  if (n.laudo_doc_id && !(await db.prepare("SELECT 1 AS x FROM frota_docs WHERE id = ?1 AND frota = ?2").bind(n.laudo_doc_id, f).first())) return erro("Esse laudo não é deste veículo.");
  const r = await db.prepare("INSERT INTO frota_acessorios (frota, " + CAMPOS.join(", ") + ", ativo, atualizado_em, atualizado_por) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, ?12, ?13)")
    .bind(f, n.tipo, n.identificacao, n.capacidade, n.medida, n.fabricante, n.inspecao_em, n.validade, n.situacao, n.laudo_doc_id, n.obs, quando, quem).run();
  const id = r.meta && r.meta.last_row_id;
  await stmtEvento(db, { quem: quem, canal: "gestao", ent: "acessorio", ref: String(id), frota: f, acao: "acessorio_novo", detalhe: n }).run();
  return resp({ ok: true, id: id });
}
