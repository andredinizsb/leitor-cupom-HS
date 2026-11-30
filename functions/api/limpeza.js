// /api/limpeza — apaga do app um registro de TESTE, pelo número (botão "Apagar teste do app" da planilha, macro ApagarTesteApp).
// Protegido pelo token: cabeçalho X-HS-Token = variável RDO_TOKEN (o mesmo do hsgestao_token.txt). Respostas em texto (TSV).
//   GET  ?numero=AUT-2026-000001   -> o que vai sair: "info", rótulo, valor | "linhas", tabela, qtd | "arquivo", caminho no servidor | "pasta", pasta de fotos
//   POST {numero, confirmo: numero} -> apaga tudo e devolve o mesmo formato (com "apagado") para a macro limpar os arquivos do servidor
// Tipos: AUT- (autorização), RDO-, CHK- (checklist), REQ- (requisição de compras com as cotações e pedidos dela).
// Não mexe nos contadores: AUT e REQ seguem a sequência; RDO e CHK usam o maior número existente (apagar o último faz o número voltar).
import { resp, semBanco, ERRO_BANCO, txt } from "../../lib/aut.js";
import { tokenOk } from "../../lib/rdo.js";
import { tsv } from "../../lib/fotos.js";
import { garantir as garantirCompras } from "../../lib/compras.js";

const SEL = (db, sql, ...a) => db.prepare(sql).bind(...a).all().then((r) => r.results || []);
const UM = (db, sql, ...a) => db.prepare(sql).bind(...a).first();
const LISTA = (v) => v.map(() => "?").join(", ");

async function montar(db, numero) {
  const tipo = (/^(AUT|RDO|CHK|REQ)-\d{4}-\d{4,6}$/.exec(numero) || [])[1];
  if (!tipo) return { erro: "Número inválido. Use AUT-AAAA-NNNNNN, RDO-..., CHK-... ou REQ-AAAA-NNNN." };
  const info = [], del = [], r2 = [], rel = [["?", numero]];   // rel: (tipo de relatório, número)
  let pastas = [];
  if (tipo === "AUT") {
    const a = await UM(db, "SELECT * FROM autorizacoes WHERE numero = ?1", numero);
    if (!a) return { erro: numero + " não existe no app." };
    info.push(["Tipo", "Autorização (" + (a.tipo || "") + ")"], ["Data", a.solicitado_em], ["Colaborador", a.colaborador], ["Obra", (a.empresa || "") + " " + (a.obra || "")], ["Status", a.status]);
    for (const t of ["atendimentos", "autorizacao_itens", "historico"]) del.push([t, "numero = ?", [numero]]);
    del.push(["autorizacoes", "numero = ?", [numero]]);
    rel[0][0] = "autorizacao";
  } else if (tipo === "RDO" || tipo === "CHK") {
    const pai = tipo === "RDO" ? "rdo" : "checklist", fot = pai + "_fotos";
    const r = await UM(db, "SELECT * FROM " + pai + " WHERE numero = ?1", numero);
    if (!r) return { erro: numero + " não existe no app." };
    if (tipo === "RDO") info.push(["Tipo", "RDO"], ["Data", r.data_inicio], ["Colaboradores", r.colaboradores], ["Obra", (r.empresa || "") + " " + (r.obra || "")], ["Status", r.status]);
    else info.push(["Tipo", "Checklist de frota"], ["Data", r.data_check], ["Condutor", r.condutor], ["Veículo", r.frota]);
    (await SEL(db, "SELECT r2_key FROM " + fot + " WHERE numero = ?1 AND r2_key IS NOT NULL", numero)).forEach((f) => r2.push(f.r2_key));
    pastas = (await SEL(db, "SELECT DISTINCT arquivo FROM " + fot + " WHERE numero = ?1 AND arquivo IS NOT NULL", numero)).map((f) => f.arquivo);
    del.push([fot, "numero = ?", [numero]]);
    if (tipo === "CHK") del.push(["frota_pend", "origem = ?", [numero]]);   // pendências abertas por este checklist
    del.push([pai, "numero = ?", [numero]]);
    rel[0][0] = tipo === "RDO" ? "rdo" : "checklist";
  } else {
    await garantirCompras(db);
    const r = await UM(db, "SELECT * FROM compras_req WHERE numero = ?1", numero);
    if (!r) return { erro: numero + " não existe no app." };
    const pcs = (await SEL(db, "SELECT numero FROM compras_pc WHERE req = ?1", numero)).map((p) => p.numero);
    const cots = (await SEL(db, "SELECT id FROM compras_cot WHERE numero = ?1", numero)).map((c) => c.id);
    info.push(["Tipo", "Requisição de compras"], ["Data", r.criado_em], ["Solicitante", r.solicitante], ["Obra", (r.empresa || "") + " " + (r.obra || r.frota || "")], ["Status", r.status],
      ["Pedidos juntos", pcs.join(", ") || "nenhum"]);
    if (pcs.length) for (const t of [["compras_receb", "pc"], ["compras_nf", "pc"], ["compras_pc_itens", "numero"], ["compras_pc", "numero"]]) del.push([t[0], t[1] + " IN (" + LISTA(pcs) + ")", pcs]);
    if (cots.length) del.push(["compras_cot_itens", "cot_id IN (" + LISTA(cots) + ")", cots]);
    const evs = [numero].concat(pcs);
    del.push(["compras_cot", "numero = ?", [numero]], ["compras_anexos", "numero = ?", [numero]], ["compras_req_itens", "numero = ?", [numero]],
      ["compras_eventos", "numero IN (" + LISTA(evs) + ")", evs], ["compras_req", "numero = ?", [numero]]);
    rel[0][0] = "requisicao";
    pcs.forEach((p) => rel.push(["pedido", p]));
  }
  const relWhere = rel.map(() => "(tipo = ? AND numero = ?)").join(" OR "), relArgs = [].concat(...rel);
  const arquivos = (await SEL(db, "SELECT arquivo FROM relatorios WHERE (" + relWhere + ") AND arquivo IS NOT NULL", ...relArgs)).map((x) => x.arquivo);
  del.unshift(["relatorios", relWhere, relArgs]);
  for (const d of del) d.push((await UM(db, "SELECT count(*) AS n FROM " + d[0] + " WHERE " + d[1],...d[2])).n);
  return { tipo, info, del, r2, arquivos, pastas };
}

function saida(m, apagado) {
  const L = m.info.map((i) => ["info", i[0], i[1]]);
  m.del.filter((d) => d[3] > 0).forEach((d) => L.push(["linhas", d[0], d[3]]));
  if (m.r2.length) L.push(["linhas", "fotos guardadas na nuvem", m.r2.length]);
  m.arquivos.forEach((a) => L.push(["arquivo", a]));
  m.pastas.forEach((p) => L.push(["pasta", p]));
  if (apagado) L.push(["apagado", "ok"]);
  return tsv(L);
}

export async function onRequest({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const db = env.DB;
  let numero, d = {};
  if (request.method === "POST") {
    try { d = await request.json(); } catch (e) { return tsv([["erro", "json inválido"]]); }
    numero = String(txt(d.numero, 30) || "").toUpperCase();
    if (String(d.confirmo || "").toUpperCase() !== numero) return tsv([["erro", "confirmação não confere com o número"]]);
  } else if (request.method === "GET") numero = String(txt(new URL(request.url).searchParams.get("numero"), 30) || "").toUpperCase();
  else return resp({ ok: false, erro: "metodo" }, 405);

  const m = await montar(db, numero);
  if (m.erro) return tsv([["erro", m.erro]]);
  if (request.method === "GET") return saida(m, false);

  // apaga: banco numa transação só (batch) e depois as fotos da nuvem
  await db.batch(m.del.map((x) => db.prepare("DELETE FROM " + x[0] + " WHERE " + x[1]).bind(...x[2])));
  if (env.FOTOS) for (const k of m.r2) { try { await env.FOTOS.delete(k); } catch (e) {} }
  return saida(m, true);
}
