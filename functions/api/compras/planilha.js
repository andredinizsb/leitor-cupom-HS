// POST /api/compras/planilha — a planilha manda para o app o que nasceu nela (pedido para aprovar, requisição) e os números "gêmeos" ligados.
// Protegido pelo token das macros: cabeçalho X-HS-Token = variável RDO_TOKEN (o mesmo do hsgestao_token.txt). Sempre com origem = 'planilha'.
// Corpo: { "tipo": "pedido" | "requisicao" | "ligar", "por": "quem mandou (opcional)", "registros": [ {...}, ... ] }  (até 100 por chamada)
// Resposta: { ok, resultados: [ { numero, resultado: "criado" | "atualizado" | "mantido" | "ligado" | "erro", msg? } ] } — cada registro é independente.
//
// "pedido": { numero, req?, empresa, cnpj, fornecedor, contato, telefone, email, cond_pagto, prazo_dias, frete_tipo (CIF|FOB), frete_valor, destino (Obra|Frota|Estoque),
//             obra, frota, local_entrega, obs, total?, status?, criado_em?, criado_por?, aprovador_nome?, aprovado_em?, data_prometida?, ligado_a?,
//             itens: [ { item?, codigo_fx, descricao, qtd, unidade, preco, impostos?, total? } ] }
//    · número da planilha NUNCA pode ter a forma do app (6 dígitos de data + 9 + 2 dígitos = DDMMAA9NN): volta "erro".
//    · novo pedido sem status: segue o limite de aprovação do app (até o limite = "Aprovado/Dispensado"; acima = "Aguardando aprovação", aparece em Gestão > Pedidos para aprovar, com assinatura); com status válido, usa o que vier.
//      Aceita também "prazo" (= prazo_dias) e "data" (AAAA-MM-DD ou dd/mm/aaaa, = criado_em). Atalho de 1 pedido: POST /api/fotos/pedido-planilha (mesmo corpo, 1 registro, sem "tipo").
//    · pedido já existente da planilha: enquanto estiver "Aguardando aprovação" troca cabeçalho e itens; depois disso só avança o status (Enviado, Confirmado, Recebido, Cancelado)
//      e a data prometida — o que o app aprovou/recebeu não é desfeito. Pedido que nasceu no app nunca é alterado por aqui.
// "requisicao": { numero (REQ-AAAA-P####), criado_em?, solicitante, empresa, obra, obra_desc, frota, destino, prioridade, data_necessaria, justificativa, local_entrega,
//                 orcamento, status?, comprador?, previsao?, pedido?, ligado_a?, itens: [ { descricao, qtd, unidade, codigo_fx?, obs? } ] }
//    · existente da planilha: troca cabeçalho e itens enquanto o app não tiver cotação nem pedido dela; depois só ligado_a/pedido.
// "ligar": { entidade: "requisicao"|"pedido"|"cotacao"|"manutencao", numero, ligado_a } — grava o número gêmeo (qualquer origem) depois de "juntar" na planilha.
import { resp, semBanco, ERRO_BANCO, txt, num, agora, aleatorio } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { garantir, evento, dia, numeroDaPlanilha, config, STATUS, STATUS_PC, DESTINOS, PRIORIDADES } from "../../../lib/compras.js";
import { garantirOrigem } from "../../../lib/frota.js";

const ORDEM_PC = ["Aguardando aprovação", "Aprovado", "Enviado", "Confirmado", "Recebido parcial", "Recebido"];
const ERRO = function (numero, msg) { return { numero: numero || null, resultado: "erro", msg: msg }; };
function iso(v) { let s = String(v || "").trim(); const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); if (br) s = br[3] + "-" + br[2] + "-" + br[1]; return /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(s) ? (s.length === 10 ? s + "T12:00:00.000Z" : s) : null; }
function r2(v) { return Math.round(v * 100) / 100; }

export async function pedido(db, r, por) {
  const numero = txt(r.numero, 20);
  if (!numero) return ERRO(null, "Informe o número do pedido.");
  if (/^\d{6}9\d{2}$/.test(numero)) return ERRO(numero, "Número no formato do app (DDMMAA9NN): a planilha não pode usar a faixa 9NN.");
  const fornecedor = txt(r.fornecedor, 120);
  if (!fornecedor) return ERRO(numero, "Informe o fornecedor.");
  const itens = (Array.isArray(r.itens) ? r.itens : []).slice(0, 80).map(function (x, i) {
    const qtd = num(x && x.qtd), preco = num(x && x.preco), imp = num(x && x.impostos);
    return { item: i + 1, req_item: parseInt(x && x.req_item, 10) || null, codigo_fx: txt(x && x.codigo_fx, 20), descricao: txt(x && x.descricao, 200), qtd: qtd, unidade: txt(x && x.unidade, 12), preco: preco, impostos: imp,
      total: num(x && x.total) != null ? num(x.total) : (qtd != null && preco != null ? r2((preco + (imp || 0)) * qtd) : null) };
  }).filter(function (x) { return x.descricao; });
  if (!itens.length) return ERRO(numero, "Informe ao menos um item.");
  const frete = ["CIF", "FOB"].includes(r.frete_tipo) ? r.frete_tipo : null, freteV = frete === "FOB" ? num(r.frete_valor) : null;
  const total = num(r.total) != null ? num(r.total) : r2(itens.reduce(function (s, x) { return s + (x.total || 0); }, 0) + (freteV || 0));
  const destino = DESTINOS.includes(r.destino) ? r.destino : null, req = txt(r.req, 30) || numero, quando = agora();
  const ex = await db.prepare("SELECT numero, origem, status FROM compras_pc WHERE numero = ?1").bind(numero).first();
  if (ex && (ex.origem || "app") !== "planilha") return ERRO(numero, "Esse número já é de um pedido que nasceu no app; a planilha não altera pedido do app.");
  const cab = [txt(r.empresa, 4), txt(r.cnpj, 20), fornecedor, txt(r.contato, 80), txt(r.telefone, 40), txt(r.email, 120), txt(r.cond_pagto, 80), (parseInt(r.prazo_dias != null ? r.prazo_dias : r.prazo, 10) >= 0 ? parseInt(r.prazo_dias != null ? r.prazo_dias : r.prazo, 10) : null),
    frete, freteV, destino, txt(r.obra, 60), txt(r.frota, 60), txt(r.local_entrega, 200), txt(r.obs, 500), total];
  // sem status: segue o limite de aprovação do app (até o limite = "Dispensado", como no pedido gerado pela cotação do app)
  const cfg = await config(db), dispensa = !STATUS_PC.includes(r.status) && cfg.limite > 0 && total <= cfg.limite;
  const stNovo = STATUS_PC.includes(r.status) ? r.status : dispensa ? "Aprovado" : "Aguardando aprovação";
  const ops = [];
  if (!ex) {
    ops.push(db.prepare("INSERT INTO compras_pc (numero, req, empresa, cnpj, fornecedor, contato, telefone, email, cond_pagto, prazo_dias, frete_tipo, frete_valor, destino, obra, frota, local_entrega, obs, total, status, criado_em, criado_por, aprovador_nome, aprovado_em, data_prometida, atualizado_em, origem, ligado_a) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?20, 'planilha', ?25)")
      .bind(numero, req, cab[0], cab[1], cab[2], cab[3], cab[4], cab[5], cab[6], cab[7], cab[8], cab[9], cab[10], cab[11], cab[12], cab[13], cab[14], cab[15], stNovo, iso(r.criado_em || r.data) || quando,
        txt(r.criado_por, 80) || por, txt(r.aprovador_nome, 80) || (dispensa ? "Dispensado (até R$ " + cfg.limite.toFixed(2).replace(".", ",") + ")" : null), iso(r.aprovado_em) || (dispensa ? quando : null), dia(r.data_prometida), txt(r.ligado_a, 30)));
    itens.forEach(function (x) { ops.push(itemPc(db, numero, x)); });
    ops.push(evento(db, req, "planilha" + (por ? ": " + por : ""), null, null, "pedido " + numero + " (" + fornecedor + ", " + total.toFixed(2).replace(".", ",") + ") veio da planilha · " + stNovo));
    // a requisição (se já está no app) acompanha o pedido
    const rq = await db.prepare("SELECT numero, status FROM compras_req WHERE numero = ?1").bind(req).first();
    if (rq && ["Nova", "Em cotação", "Aguardando aprovação"].includes(rq.status)) {
      const nv = stNovo === "Aguardando aprovação" ? "Aguardando aprovação" : "Pedido emitido";
      if (nv !== rq.status) { ops.push(db.prepare("UPDATE compras_req SET status = ?2, pedido = ?3, atualizado_em = ?4 WHERE numero = ?1").bind(req, nv, numero, quando)); ops.push(evento(db, req, "planilha", rq.status, nv, null)); }
    }
    await db.batch(ops);
    return { numero: numero, resultado: "criado", status: stNovo };
  }
  if (ex.status === "Aguardando aprovação") {
    ops.push(db.prepare("UPDATE compras_pc SET req = ?2, empresa = ?3, cnpj = ?4, fornecedor = ?5, contato = ?6, telefone = ?7, email = ?8, cond_pagto = ?9, prazo_dias = ?10, frete_tipo = ?11, frete_valor = ?12, destino = ?13, obra = ?14, frota = ?15, local_entrega = ?16, obs = ?17, total = ?18, ligado_a = coalesce(?19, ligado_a), atualizado_em = ?20 WHERE numero = ?1")
      .bind(numero, req, cab[0], cab[1], cab[2], cab[3], cab[4], cab[5], cab[6], cab[7], cab[8], cab[9], cab[10], cab[11], cab[12], cab[13], cab[14], cab[15], txt(r.ligado_a, 30), quando));
    ops.push(db.prepare("DELETE FROM compras_pc_itens WHERE numero = ?1").bind(numero));
    itens.forEach(function (x) { ops.push(itemPc(db, numero, x)); });
    if (r.status === "Cancelado") ops.push(db.prepare("UPDATE compras_pc SET status = 'Cancelado', atualizado_em = ?2 WHERE numero = ?1").bind(numero, quando));
    await db.batch(ops);
    return { numero: numero, resultado: "atualizado", status: r.status === "Cancelado" ? "Cancelado" : ex.status };
  }
  // já passou da aprovação no app: não desfaz; só avança a situação, a data prometida e o vínculo
  const novo = STATUS_PC.includes(r.status) && r.status !== ex.status && (r.status === "Cancelado" ? !["Recebido", "Cancelado", "Recusado"].includes(ex.status) : ORDEM_PC.indexOf(r.status) > ORDEM_PC.indexOf(ex.status)) ? r.status : null;
  const dp = dia(r.data_prometida), lig = txt(r.ligado_a, 30);
  if (!novo && !dp && !lig) return { numero: numero, resultado: "mantido", status: ex.status, msg: "O app já está adiante (" + ex.status + ")." };
  ops.push(db.prepare("UPDATE compras_pc SET status = coalesce(?2, status), data_prometida = coalesce(?3, data_prometida), ligado_a = coalesce(?4, ligado_a), atualizado_em = ?5 WHERE numero = ?1").bind(numero, novo, dp, lig, quando));
  if (novo) ops.push(evento(db, req, "planilha" + (por ? ": " + por : ""), null, null, "pedido " + numero + ": " + ex.status.toLowerCase() + " → " + novo.toLowerCase() + " (planilha)"));
  await db.batch(ops);
  return { numero: numero, resultado: "atualizado", status: novo || ex.status };
}
function itemPc(db, numero, x) {
  return db.prepare("INSERT INTO compras_pc_itens (numero, item, req_item, codigo_fx, descricao, qtd, unidade, preco, impostos, total) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)")
    .bind(numero, x.item, x.req_item, x.codigo_fx, x.descricao, x.qtd, x.unidade, x.preco, x.impostos, x.total);
}

async function requisicao(db, r, por) {
  const numero = txt(r.numero, 30);
  if (!numero || !numeroDaPlanilha(numero) || !/^REQ-/.test(numero)) return ERRO(numero, "Número de requisição da planilha deve ser REQ-AAAA-P#### (o app usa REQ-AAAA-####).");
  const solicitante = txt(r.solicitante, 80);
  if (!solicitante) return ERRO(numero, "Informe o solicitante.");
  const itens = (Array.isArray(r.itens) ? r.itens : []).slice(0, 80).map(function (x, i) {
    return { item: i + 1, descricao: txt(x && x.descricao, 200), qtd: num(x && x.qtd) > 0 ? num(x.qtd) : 1, unidade: txt(x && x.unidade, 12), codigo_fx: txt(x && x.codigo_fx, 20), obs: txt(x && x.obs, 200) };
  }).filter(function (x) { return x.descricao; });
  if (!itens.length) return ERRO(numero, "Informe ao menos um item.");
  const destino = DESTINOS.includes(r.destino) ? r.destino : "Obra", quando = agora();
  const c = { empresa: ["HS", "MC"].includes(r.empresa) ? r.empresa : null, obra: txt(r.obra, 60), obra_desc: txt(r.obra_desc, 160), frota: txt(r.frota, 60), destino: destino,
    prioridade: PRIORIDADES.includes(r.prioridade) ? r.prioridade : "Normal", data_necessaria: dia(r.data_necessaria), justificativa: txt(r.justificativa, 500), local_entrega: txt(r.local_entrega, 200),
    orcamento: txt(r.orcamento, 120), comprador: txt(r.comprador, 80), previsao: dia(r.previsao), pedido: txt(r.pedido, 60), ligado_a: txt(r.ligado_a, 30) };
  const st = STATUS.includes(r.status) ? r.status : null;
  const ex = await db.prepare("SELECT numero, origem, status FROM compras_req WHERE numero = ?1").bind(numero).first();
  if (ex && (ex.origem || "app") !== "planilha") return ERRO(numero, "Esse número é de uma requisição do app.");
  const ops = [];
  if (!ex) {
    ops.push(db.prepare("INSERT INTO compras_req (numero, criado_em, solicitante, empresa, obra, obra_desc, frota, destino, prioridade, data_necessaria, justificativa, local_entrega, status, comprador, previsao, pedido, atualizado_em, chave, orcamento, origem, ligado_a) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, 'planilha', ?20)")
      .bind(numero, iso(r.criado_em) || quando, solicitante, c.empresa, c.obra, c.obra_desc, c.frota, c.destino, c.prioridade, c.data_necessaria, c.justificativa, c.local_entrega, st || "Nova", c.comprador, c.previsao, c.pedido, quando, aleatorio(18), c.orcamento, c.ligado_a));
    itens.forEach(function (x) { ops.push(itemReq(db, numero, x)); });
    ops.push(evento(db, numero, "planilha" + (por ? ": " + por : ""), null, st || "Nova", "criada na planilha"));
    await db.batch(ops);
    return { numero: numero, resultado: "criado" };
  }
  const tem = await db.prepare("SELECT (SELECT COUNT(*) FROM compras_cot WHERE numero = ?1) AS cot, (SELECT COUNT(*) FROM compras_pc WHERE req = ?1) AS pc").bind(numero).first();
  if (tem && (tem.cot || tem.pc)) {
    if (!c.ligado_a && !c.pedido) return { numero: numero, resultado: "mantido", msg: "O app já tem cotação ou pedido desta requisição." };
    await db.prepare("UPDATE compras_req SET ligado_a = coalesce(?2, ligado_a), pedido = coalesce(?3, pedido), atualizado_em = ?4 WHERE numero = ?1").bind(numero, c.ligado_a, c.pedido, quando).run();
    return { numero: numero, resultado: "atualizado" };
  }
  ops.push(db.prepare("UPDATE compras_req SET solicitante = ?2, empresa = ?3, obra = ?4, obra_desc = ?5, frota = ?6, destino = ?7, prioridade = ?8, data_necessaria = ?9, justificativa = ?10, local_entrega = ?11, orcamento = ?12, comprador = coalesce(?13, comprador), previsao = coalesce(?14, previsao), status = coalesce(?15, status), ligado_a = coalesce(?16, ligado_a), atualizado_em = ?17 WHERE numero = ?1")
    .bind(numero, solicitante, c.empresa, c.obra, c.obra_desc, c.frota, c.destino, c.prioridade, c.data_necessaria, c.justificativa, c.local_entrega, c.orcamento, c.comprador, c.previsao, st, c.ligado_a, quando));
  ops.push(db.prepare("DELETE FROM compras_req_itens WHERE numero = ?1").bind(numero));
  itens.forEach(function (x) { ops.push(itemReq(db, numero, x)); });
  await db.batch(ops);
  return { numero: numero, resultado: "atualizado" };
}
function itemReq(db, numero, x) {
  return db.prepare("INSERT INTO compras_req_itens (numero, item, descricao, qtd, unidade, codigo_fx, obs) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)").bind(numero, x.item, x.descricao, x.qtd, x.unidade, x.codigo_fx, x.obs);
}

const TABELA = { requisicao: ["compras_req", "numero"], pedido: ["compras_pc", "numero"], cotacao: ["compras_cot", "numero_cot"], manutencao: ["frota_manut", "numero"] };
async function ligar(db, r) {
  const t = TABELA[r && r.entidade], numero = txt(r && r.numero, 30);
  if (!t || !numero) return ERRO(numero, "Informe entidade (requisicao, pedido, cotacao ou manutencao) e numero.");
  if (r.entidade === "manutencao") await garantirOrigem(db);
  const x = await db.prepare("UPDATE " + t[0] + " SET ligado_a = ?2 WHERE " + t[1] + " = ?1").bind(numero, txt(r.ligado_a, 30)).run();
  return x.meta && x.meta.changes ? { numero: numero, resultado: "ligado" } : ERRO(numero, "Não encontrado no app.");
}

export async function onRequestPost({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d;
  try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const tipo = String(d.tipo || ""), fn = { pedido: pedido, requisicao: requisicao, ligar: ligar }[tipo];
  if (!fn) return resp({ ok: false, erro: "tipo_invalido", msg: "tipo deve ser pedido, requisicao ou ligar." }, 400);
  const L = (Array.isArray(d.registros) ? d.registros : []).slice(0, 100), por = txt(d.por, 60), db = env.DB;
  if (!L.length) return resp({ ok: false, erro: "sem_registros" }, 400);
  await garantir(db);
  const out = [];
  for (const r of L) {
    try { out.push(await fn(db, r || {}, por)); }
    catch (e) { out.push(ERRO(r && r.numero, "Falha ao gravar: " + String((e && e.message) || e).slice(0, 160))); }
  }
  return resp({ ok: true, resultados: out });
}
