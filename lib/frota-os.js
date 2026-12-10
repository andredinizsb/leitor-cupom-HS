// Ordens de serviço da frota (parte 4). Regras em frota-arquitetura.md §5.
// Etapas: solicitada → aguardando_orcamento → aguardando_aprovacao → aguardando_execucao → em_andamento → concluida; cancelada de qualquer uma.
// Para a frente pode pular etapas; voltar pede motivo. Concluir pede uma manutenção (MAN) registrada. Nada se apaga: cancelar guarda o motivo.
// Toda mudança vira evento em frota_eventos (ent 'os'); status do veículo muda sozinho quando a OS deixa o veículo parado.
import { txt, agora } from "./aut.js";
import { garantirFrota, stmtEvento, diferencas, hojeBR, gravarLote } from "./frota-base.js";
import { veiculoDe, criarJob, lerJob } from "./frota-man.js";

export const ETAPAS = ["solicitada", "aguardando_orcamento", "aguardando_aprovacao", "aguardando_execucao", "em_andamento", "concluida"];
export const NOME_ETAPA = { solicitada: "Solicitada", aguardando_orcamento: "Aguard. orçamento", aguardando_aprovacao: "Aguard. aprovação",
  aguardando_execucao: "Aguard. execução", em_andamento: "Em andamento", concluida: "Concluída", cancelada: "Cancelada" };
export const PRIORIDADES_OS = ["Baixa", "Média", "Alta", "Crítica"];
export const TIPOS_OS = ["Preventiva", "Corretiva", "Inspeção"];
export const ORIGENS_OS = ["campo", "escritorio", "checklist", "preventiva"];
const ABERTAS = "etapa NOT IN ('concluida', 'cancelada')";
const EDITAVEIS = ["titulo", "descricao", "tipo", "prioridade", "responsavel", "oficina", "cnpj", "valor_orcado", "previsto_para", "obra"];

function num(v) { if (v == null || v === "") return null; const n = Number(String(v).replace(/\./g, "").replace(",", ".")); return isFinite(n) ? Math.round(n * 100) / 100 : null; }
function dia(v) { const s = String(v || "").trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; }
function js(s) { try { const x = JSON.parse(s || "[]"); return Array.isArray(x) ? x : []; } catch (e) { return []; } }
function ids(L) { return (Array.isArray(L) ? L : []).map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x > 0; }).slice(0, 30); }
function nomes(L) { return (Array.isArray(L) ? L : []).map(function (x) { return txt(x, 80); }).filter(Boolean).slice(0, 20); }
function erro(status, codigo, msg) { return { status: status, erro: codigo, msg: msg }; }
export function idxEtapa(e) { return ETAPAS.indexOf(e); }

export async function proximoNumeroOs(db, ano) {
  const r = await db.prepare("SELECT numero FROM frota_os WHERE numero LIKE ?1 ORDER BY numero DESC LIMIT 1").bind("OS-" + ano + "-0%").first();
  const n = r ? parseInt(String(r.numero).slice(-4), 10) || 0 : 0;
  return "OS-" + ano + "-" + String(n + 1).padStart(4, "0");
}

export function saidaOs(o) {
  if (!o) return o;
  return Object.assign({}, o, { pend_ids: js(o.pend_ids), prev_itens: js(o.prev_itens), nome_etapa: NOME_ETAPA[o.etapa] || o.etapa });
}

export async function lerOs(db, numero) {
  return db.prepare("SELECT * FROM frota_os WHERE numero = ?1").bind(String(numero || "").trim().toUpperCase()).first();
}

// lista com filtros (etapa, frota, prioridade, responsavel, de, ate, abertas=1)
export async function listarOs(db, p) {
  await garantirFrota(db);
  const w = [], b = [];
  function f(sql, v) { b.push(v); w.push(sql.replace("?", "?" + b.length)); }
  if (p.etapa) f("etapa = ?", p.etapa);
  if (p.frota) f("frota = ?", p.frota);
  if (p.prioridade) f("prioridade = ?", p.prioridade);
  if (p.responsavel) f("responsavel = ?", p.responsavel);
  if (p.de) f("substr(criado_em, 1, 10) >= ?", p.de);
  if (p.ate) f("substr(criado_em, 1, 10) <= ?", p.ate);
  if (p.abertas) w.push(ABERTAS);
  // concluídas/canceladas: só as dos últimos 90 dias, a não ser que o filtro de data peça outras
  if (!p.de && !p.abertas && !p.etapa) { b.push(hojeBR()); w.push("(" + ABERTAS + " OR substr(COALESCE(atualizado_em, criado_em), 1, 10) >= date(?" + b.length + ", '-90 day'))"); }
  const sql = "SELECT * FROM frota_os" + (w.length ? " WHERE " + w.join(" AND ") : "") + " ORDER BY CASE prioridade WHEN 'Crítica' THEN 0 WHEN 'Alta' THEN 1 WHEN 'Média' THEN 2 ELSE 3 END, criado_em DESC LIMIT 1000";
  const r = await db.prepare(sql).bind(...b).all();
  return (r.results || []).map(saidaOs);
}

// detalhe: OS + eventos + pendências ligadas + manutenção da conclusão
export async function umaOs(db, numero) {
  await garantirFrota(db);
  const o = await lerOs(db, numero);
  if (!o) return null;
  const P = js(o.pend_ids);
  const r = await db.batch([
    db.prepare("SELECT quando, quem, canal, acao, detalhe FROM frota_eventos WHERE ent = 'os' AND ref = ?1 ORDER BY id").bind(o.numero),
    db.prepare("SELECT id, pendencia, prioridade, status, aberta_em, origem, condutor, foto_ids FROM frota_pend WHERE id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(P)),
    db.prepare("SELECT numero, data, tipo, item, oficina, nf, doc_tipo, valor_total, situacao FROM frota_manut WHERE excluido = 0 AND (os_numero = ?1 OR numero = ?2) ORDER BY data DESC").bind(o.numero, o.man_numero || "")
  ]);
  const ev = (r[0].results || []).map(function (e) { let d = e.detalhe; try { d = JSON.parse(e.detalhe); } catch (x) {} return Object.assign({}, e, { detalhe: d }); });
  return Object.assign(saidaOs(o), { eventos: ev, pendencias: r[1].results || [], manutencoes: r[2].results || [] });
}

// pendências que podem entrar na OS: do mesmo veículo, abertas e sem outra OS aberta
async function conferirPend(db, frota, L, numeroAtual) {
  if (!L.length) return { ok: true, lista: [] };
  const r = await db.prepare("SELECT p.id, p.frota, p.status, p.os_numero, o.etapa FROM frota_pend p LEFT JOIN frota_os o ON o.numero = p.os_numero WHERE p.id IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(L)).all();
  const P = r.results || [];
  for (const id of L) {
    const p = P.find(function (x) { return x.id === id; });
    if (!p || p.frota !== frota) return { erro: "Pendência " + id + " não é deste veículo." };
    if (p.os_numero && p.os_numero !== numeroAtual && p.etapa && p.etapa !== "concluida" && p.etapa !== "cancelada") return { erro: "A pendência " + id + " já está na " + p.os_numero + "." };
  }
  return { ok: true, lista: P };
}

// cria a OS (escritório, Campo, checklist ou preventiva)
export async function criarOs(env, d, o) {
  const db = env.DB;
  await garantirFrota(db);
  const v = await veiculoDe(db, d.frota);
  if (!v) return erro(400, "veiculo", "Escolha o veículo.");
  const prio = PRIORIDADES_OS.includes(d.prioridade) ? d.prioridade : "Média";
  const P = ids(d.pend_ids), prev = nomes(d.prev_itens);
  const titulo = txt(d.titulo, 120) || (prev.length ? prev.join(", ") : ""), descricao = txt(d.descricao, 2000);
  if (!titulo && !descricao) return erro(400, "descricao", "Escreva o que precisa ser feito.");
  const cp = await conferirPend(db, v.frota, P, null);
  if (cp.erro) return erro(409, "pendencia", cp.erro);
  const origem = ORIGENS_OS.includes(d.origem) ? d.origem : (o.canal === "campo" ? "campo" : prev.length ? "preventiva" : P.length ? "checklist" : "escritorio");
  const tipo = TIPOS_OS.includes(d.tipo) ? d.tipo : (prev.length ? "Preventiva" : "Corretiva");
  const quando = agora(), ano = hojeBR().slice(0, 4);
  for (let t = 0; t < 5; t++) {
    const numero = await proximoNumeroOs(db, ano);
    const st = [db.prepare("INSERT OR IGNORE INTO frota_os (numero, frota, obra, titulo, descricao, tipo, prioridade, etapa, origem, solicitante, responsavel, pend_ids, prev_itens, oficina, cnpj, valor_orcado, previsto_para, criado_em, criado_por, atualizado_em, atualizado_por) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'solicitada', ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?17, ?18)")
      .bind(numero, v.frota, txt(d.obra, 20) || v.obra || null, titulo || descricao.slice(0, 120), descricao || null, tipo, prio, origem, txt(d.solicitante, 80) || o.quem,
        txt(d.responsavel, 80), JSON.stringify(P), JSON.stringify(prev), txt(d.oficina, 120), String(d.cnpj || "").replace(/\D/g, "").slice(0, 14) || null, num(d.valor_orcado), dia(d.previsto_para), quando, o.quem)];
    const r = await st[0].run();
    if (!(r.meta && r.meta.changes)) continue;   // outro gravou o mesmo número ao mesmo tempo: tenta o próximo
    const lote = [stmtEvento(db, { quando: quando, quem: o.quem, canal: o.canal || "gestao", ent: "os", ref: numero, frota: v.frota, acao: "criar", detalhe: { titulo: titulo, prioridade: prio, origem: origem, pend_ids: P, prev_itens: prev } })];
    P.forEach(function (id) {
      lote.push(db.prepare("UPDATE frota_pend SET os_numero = ?2, status = CASE WHEN status IN ('Aberta') THEN 'Em andamento' ELSE status END, atualizado_em = ?3, atualizado_por = ?4 WHERE id = ?1").bind(id, numero, quando, o.quem));
      lote.push(stmtEvento(db, { quando: quando, quem: o.quem, canal: o.canal || "gestao", ent: "pend", ref: id, frota: v.frota, acao: "ligar", detalhe: { os_numero: [null, numero] } }));
    });
    await gravarLote(db, lote);
    return { ok: true, numero: numero, os: saidaOs(await lerOs(db, numero)) };
  }
  return erro(409, "numero", "Não foi possível reservar o número da OS. Tente de novo.");
}

// editar campos (OS aberta). pend_ids/prev_itens trocam a lista inteira.
export async function editarOs(env, numero, d, o) {
  const db = env.DB;
  await garantirFrota(db);
  const a = await lerOs(db, numero);
  if (!a) return erro(404, "nao_encontrada", "OS não encontrada.");
  if (a.etapa === "concluida" || a.etapa === "cancelada") return erro(409, "fechada", "Esta OS já foi " + (a.etapa === "concluida" ? "concluída" : "cancelada") + ".");
  const novo = {};
  EDITAVEIS.forEach(function (k) {
    if (!(k in d)) return;
    if (k === "valor_orcado") novo[k] = num(d[k]);
    else if (k === "previsto_para") novo[k] = dia(d[k]);
    else if (k === "prioridade") novo[k] = PRIORIDADES_OS.includes(d[k]) ? d[k] : a[k];
    else if (k === "tipo") novo[k] = TIPOS_OS.includes(d[k]) ? d[k] : a[k];
    else if (k === "cnpj") novo[k] = String(d[k] || "").replace(/\D/g, "").slice(0, 14) || null;
    else novo[k] = txt(d[k], k === "descricao" ? 2000 : 120);
  });
  const quando = agora(), lote = [];
  let P = js(a.pend_ids);
  if ("pend_ids" in d) {
    const N = ids(d.pend_ids), cp = await conferirPend(db, a.frota, N, a.numero);
    if (cp.erro) return erro(409, "pendencia", cp.erro);
    P.filter(function (x) { return !N.includes(x); }).forEach(function (id) {
      lote.push(db.prepare("UPDATE frota_pend SET os_numero = NULL, status = CASE WHEN status = 'Em andamento' THEN 'Aberta' ELSE status END, atualizado_em = ?2, atualizado_por = ?3 WHERE id = ?1 AND os_numero = ?4").bind(id, quando, o.quem, a.numero));
    });
    N.filter(function (x) { return !P.includes(x); }).forEach(function (id) {
      lote.push(db.prepare("UPDATE frota_pend SET os_numero = ?2, status = CASE WHEN status = 'Aberta' THEN 'Em andamento' ELSE status END, atualizado_em = ?3, atualizado_por = ?4 WHERE id = ?1").bind(id, a.numero, quando, o.quem));
    });
    novo.pend_ids = JSON.stringify(N); P = N;
  }
  if ("prev_itens" in d) novo.prev_itens = JSON.stringify(nomes(d.prev_itens));
  const dif = diferencas(a, Object.assign({}, a, novo), Object.keys(novo));
  if (!Object.keys(dif).length && !lote.length) return { ok: true, mudou: false, os: saidaOs(a) };
  const ks = Object.keys(novo);
  if (ks.length) lote.unshift(db.prepare("UPDATE frota_os SET " + ks.map(function (k, i) { return k + " = ?" + (i + 2); }).join(", ") + ", atualizado_em = ?" + (ks.length + 2) + ", atualizado_por = ?" + (ks.length + 3) + " WHERE numero = ?1")
    .bind(a.numero, ...ks.map(function (k) { return novo[k]; }), quando, o.quem));
  lote.push(stmtEvento(db, { quando: quando, quem: o.quem, canal: "gestao", ent: "os", ref: a.numero, frota: a.frota, acao: "editar", detalhe: dif }));
  await gravarLote(db, lote);
  return { ok: true, mudou: true, os: saidaOs(await lerOs(db, a.numero)) };
}

// status do veículo: parado numa OS em andamento -> "manutencao"; ao liberar volta a "operacional" se não houver outra OS parada
async function stmtsParado(db, a, parar, quando, quem, motivo) {
  const L = [], v = await db.prepare("SELECT frota, status FROM frota_veiculos WHERE frota = ?1").bind(a.frota).first();
  if (!v) return L;
  if (parar) {
    if (v.status === "operacional") {
      L.push(db.prepare("UPDATE frota_veiculos SET status = 'manutencao', status_motivo = ?2, status_desde = ?3, atualizado_em = ?3, atualizado_por = ?4 WHERE frota = ?1").bind(a.frota, "Parado na " + a.numero, quando, quem));
      L.push(stmtEvento(db, { quando: quando, quem: quem, ent: "veiculo", ref: a.frota, frota: a.frota, acao: "status", detalhe: { de: v.status, para: "manutencao", motivo: "Parado na " + a.numero, os: a.numero } }));
    }
  } else {
    const outra = await db.prepare("SELECT numero FROM frota_os WHERE frota = ?1 AND numero <> ?2 AND parado = 1 AND " + ABERTAS + " AND liberado_em IS NULL LIMIT 1").bind(a.frota, a.numero).first();
    if (!outra && v.status === "manutencao") {
      L.push(db.prepare("UPDATE frota_veiculos SET status = 'operacional', status_motivo = ?2, status_desde = ?3, atualizado_em = ?3, atualizado_por = ?4 WHERE frota = ?1").bind(a.frota, motivo || "Liberado da " + a.numero, quando, quem));
      L.push(stmtEvento(db, { quando: quando, quem: quem, ent: "veiculo", ref: a.frota, frota: a.frota, acao: "status", detalhe: { de: "manutencao", para: "operacional", motivo: motivo || "Liberado da " + a.numero, os: a.numero } }));
    }
  }
  return L;
}

// mover de etapa (não conclui nem cancela: ver concluirOs/cancelarOs)
export async function moverOs(env, numero, d, o) {
  const db = env.DB;
  await garantirFrota(db);
  const a = await lerOs(db, numero);
  if (!a) return erro(404, "nao_encontrada", "OS não encontrada.");
  if (a.etapa === "concluida" || a.etapa === "cancelada") return erro(409, "fechada", "Esta OS já foi " + (a.etapa === "concluida" ? "concluída" : "cancelada") + ".");
  const para = String(d.para || "");
  if (para === "concluida") return erro(400, "concluir", "Para concluir, registre ou escolha a manutenção (botão Concluir).");
  if (para === "cancelada") return erro(400, "cancelar", "Use Cancelar OS (pede o motivo).");
  const i = idxEtapa(para), i0 = idxEtapa(a.etapa);
  if (i < 0) return erro(400, "etapa", "Etapa inválida.");
  if (i === i0) return { ok: true, mudou: false, os: saidaOs(a) };
  const motivo = txt(d.motivo, 300), obs = txt(d.obs, 300);
  if (i < i0 && !motivo) return erro(400, "motivo", "Para voltar a OS de etapa, diga o motivo.");
  const novo = {};
  if (d.oficina != null && txt(d.oficina, 120)) novo.oficina = txt(d.oficina, 120);
  if (d.valor_orcado != null && num(d.valor_orcado) != null) novo.valor_orcado = num(d.valor_orcado);
  if (d.previsto_para != null && dia(d.previsto_para)) novo.previsto_para = dia(d.previsto_para);
  const of = novo.oficina || a.oficina, val = novo.valor_orcado != null ? novo.valor_orcado : a.valor_orcado;
  // o que cada etapa exige (vale para quem chega nela, mesmo pulando)
  if (para === "aguardando_orcamento" && !of) return erro(400, "oficina", "Informe a oficina que vai fazer o orçamento.");
  if (para === "aguardando_aprovacao" && !(val > 0)) {
    const anexo = await db.prepare("SELECT id FROM frota_arquivos WHERE ref = ?1 AND sumiu_em IS NULL LIMIT 1").bind("OS:" + a.numero).first();
    if (!anexo) return erro(400, "orcamento", "Informe o valor do orçamento ou anexe o orçamento da oficina.");
  }
  const quando = agora();
  if (i >= idxEtapa("aguardando_execucao") && i0 < idxEtapa("aguardando_execucao") && !a.aprovado_em) { novo.aprovado_por = o.quem; novo.aprovado_em = quando; }
  if (i < idxEtapa("aguardando_execucao") && a.aprovado_em) { novo.aprovado_por = null; novo.aprovado_em = null; }
  let lote = [];
  if (para === "em_andamento") {
    if (d.parado !== true && d.parado !== false && d.parado !== 1 && d.parado !== 0) return erro(400, "parado", "O veículo fica parado durante o serviço? Responda sim ou não.");
    const p = d.parado === true || d.parado === 1 ? 1 : 0;
    novo.parado = p;
    if (p) { novo.parado_desde = a.parado_desde && !a.liberado_em ? a.parado_desde : quando; novo.liberado_em = null; lote = lote.concat(await stmtsParado(db, a, true, quando, o.quem)); }
  } else if (a.etapa === "em_andamento" && a.parado && !a.liberado_em) {
    // saiu de "em andamento" para trás: o veículo é liberado
    novo.liberado_em = quando;
    lote = lote.concat(await stmtsParado(db, a, false, quando, o.quem, "OS " + a.numero + " voltou para " + (NOME_ETAPA[para] || para)));
  }
  novo.etapa = para;
  const ks = Object.keys(novo);
  lote.unshift(db.prepare("UPDATE frota_os SET " + ks.map(function (k, j) { return k + " = ?" + (j + 2); }).join(", ") + ", atualizado_em = ?" + (ks.length + 2) + ", atualizado_por = ?" + (ks.length + 3) + " WHERE numero = ?1 AND etapa = ?" + (ks.length + 4))
    .bind(a.numero, ...ks.map(function (k) { return novo[k]; }), quando, o.quem, a.etapa));
  const det = { de: a.etapa, para: para };
  if (obs) det.obs = obs; if (motivo) det.motivo = motivo;
  if ("parado" in novo) det.parado = novo.parado; if (novo.oficina) det.oficina = novo.oficina; if (novo.valor_orcado != null) det.valor_orcado = novo.valor_orcado; if (novo.aprovado_em) det.aprovado = true;
  lote.push(stmtEvento(db, { quando: quando, quem: o.quem, canal: "gestao", ent: "os", ref: a.numero, frota: a.frota, acao: "etapa", detalhe: det }));
  await gravarLote(db, lote);
  return { ok: true, mudou: true, os: saidaOs(await lerOs(db, a.numero)) };
}

// concluir: exige a MAN (do mesmo veículo, não excluída, não ligada a outra OS). Resolve as pendências ligadas e libera o veículo.
export async function concluirOs(env, numero, d, o) {
  const db = env.DB;
  await garantirFrota(db);
  const a = await lerOs(db, numero);
  if (!a) return erro(404, "nao_encontrada", "OS não encontrada.");
  if (a.etapa === "concluida" || a.etapa === "cancelada") return erro(409, "fechada", "Esta OS já foi " + (a.etapa === "concluida" ? "concluída" : "cancelada") + ".");
  const mn = String(d.man_numero || "").trim().toUpperCase();
  if (!mn) return erro(400, "manutencao", "Para concluir, registre a manutenção (nota ou O.S. da oficina) ou escolha uma já lançada.");
  const m = await db.prepare("SELECT numero, frota, os_numero, itens_plano, situacao FROM frota_manut WHERE numero = ?1 AND excluido = 0").bind(mn).first();
  if (!m) return erro(404, "manutencao", "Manutenção " + mn + " não encontrada.");
  if (m.frota !== a.frota) return erro(409, "manutencao", "A manutenção " + mn + " é de outro veículo.");
  if (m.os_numero && m.os_numero !== a.numero) {
    const outra = await lerOs(db, m.os_numero);
    if (outra && outra.etapa !== "cancelada") return erro(409, "manutencao", "A manutenção " + mn + " já está ligada à " + m.os_numero + ".");
  }
  const quando = agora(), hoje = hojeBR();
  const itens = js(m.itens_plano); js(a.prev_itens).forEach(function (x) { if (!itens.includes(x)) itens.push(x); });
  const P = js(a.pend_ids);
  let lote = [
    db.prepare("UPDATE frota_os SET etapa = 'concluida', man_numero = ?2, liberado_em = CASE WHEN parado = 1 AND liberado_em IS NULL THEN ?3 ELSE liberado_em END, atualizado_em = ?3, atualizado_por = ?4 WHERE numero = ?1 AND etapa = ?5")
      .bind(a.numero, m.numero, quando, o.quem, a.etapa),
    db.prepare("UPDATE frota_manut SET os_numero = ?2, itens_plano = ?3, atualizado_em = ?4, atualizado_por = ?5 WHERE numero = ?1").bind(m.numero, a.numero, itens.length ? JSON.stringify(itens) : null, quando, o.quem),
    stmtEvento(db, { quando: quando, quem: o.quem, canal: "gestao", ent: "os", ref: a.numero, frota: a.frota, acao: "etapa", detalhe: { de: a.etapa, para: "concluida", man_numero: m.numero, obs: txt(d.obs, 300) || undefined } }),
    stmtEvento(db, { quando: quando, quem: o.quem, canal: "gestao", ent: "man", ref: m.numero, frota: a.frota, acao: "ligar", detalhe: { os_numero: [m.os_numero || null, a.numero] } })
  ];
  P.forEach(function (id) {
    lote.push(db.prepare("UPDATE frota_pend SET status = 'Resolvida', resolvida_em = ?2, os_obs = ?3, atualizado_em = ?4, atualizado_por = ?5 WHERE id = ?1 AND status NOT IN ('Resolvida', 'Ciente - não corrigir')")
      .bind(id, hoje, a.numero, quando, o.quem));
    lote.push(stmtEvento(db, { quando: quando, quem: o.quem, canal: "gestao", ent: "pend", ref: id, frota: a.frota, acao: "editar", detalhe: { status: ["", "Resolvida"], os: a.numero } }));
  });
  if (a.parado && !a.liberado_em) lote = lote.concat(await stmtsParado(db, a, false, quando, o.quem, "Concluída a " + a.numero));
  await gravarLote(db, lote);
  return { ok: true, os: saidaOs(await lerOs(db, a.numero)), man_numero: m.numero, pendencias_resolvidas: P.length, manutencao_enviada: m.situacao === "enviada" };
}

// cancelar (motivo obrigatório): pendências voltam a "Aberta" sem OS; veículo liberado
export async function cancelarOs(env, numero, d, o) {
  const db = env.DB;
  await garantirFrota(db);
  const a = await lerOs(db, numero);
  if (!a) return erro(404, "nao_encontrada", "OS não encontrada.");
  if (a.etapa === "concluida" || a.etapa === "cancelada") return erro(409, "fechada", "Esta OS já foi " + (a.etapa === "concluida" ? "concluída" : "cancelada") + ".");
  const motivo = txt(d.motivo, 300);
  if (!motivo) return erro(400, "motivo", "Diga o motivo do cancelamento.");
  const quando = agora();
  let lote = [
    db.prepare("UPDATE frota_os SET etapa = 'cancelada', cancel_motivo = ?2, liberado_em = CASE WHEN parado = 1 AND liberado_em IS NULL THEN ?3 ELSE liberado_em END, atualizado_em = ?3, atualizado_por = ?4 WHERE numero = ?1 AND etapa = ?5")
      .bind(a.numero, motivo, quando, o.quem, a.etapa),
    db.prepare("UPDATE frota_pend SET os_numero = NULL, status = CASE WHEN status = 'Em andamento' THEN 'Aberta' ELSE status END, atualizado_em = ?2, atualizado_por = ?3 WHERE os_numero = ?1 AND status NOT IN ('Resolvida', 'Ciente - não corrigir')")
      .bind(a.numero, quando, o.quem),
    stmtEvento(db, { quando: quando, quem: o.quem, canal: "gestao", ent: "os", ref: a.numero, frota: a.frota, acao: "etapa", detalhe: { de: a.etapa, para: "cancelada", motivo: motivo } })
  ];
  if (a.parado && !a.liberado_em) lote = lote.concat(await stmtsParado(db, a, false, quando, o.quem, "Cancelada a " + a.numero));
  await gravarLote(db, lote);
  return { ok: true, os: saidaOs(await lerOs(db, a.numero)) };
}

// "Sugerir com IA" (triagem_checklist): organiza as pendências escolhidas e escreve a mensagem para a oficina. Só sugere.
export async function sugerirOsIA(env, d, quem) {
  const db = env.DB;
  await garantirFrota(db);
  const v = await veiculoDe(db, d.frota);
  if (!v) return erro(400, "veiculo", "Escolha o veículo.");
  const r = await db.prepare("SELECT id, pendencia, aberta_em, condutor, prioridade FROM frota_pend WHERE frota = ?1 AND status NOT IN ('Resolvida', 'Ciente - não corrigir') ORDER BY aberta_em DESC LIMIT 60").bind(v.frota).all();
  const L = r.results || [], esc = ids(d.pend_ids);
  const rel = (esc.length ? L.filter(function (p) { return esc.includes(p.id); }) : L).map(function (p) { return { data: String(p.aberta_em || "").slice(0, 10), condutor: p.condutor || "", texto: p.pendencia }; });
  if (!rel.length) return erro(400, "pendencias", "Não há pendências abertas para organizar.");
  const ab = L.filter(function (p) { return !esc.includes(p.id); }).map(function (p) { return { n: p.id, texto: p.pendencia }; });
  const j = await criarJob(db, { receita: "triagem_checklist", ref: "FROTA:" + v.frota, entrada: { frota: v.frota, relatos: rel, abertas: ab }, pedido_por: quem });
  if (j.fila_cheia) return erro(503, "fila_cheia", "A fila de leitura está cheia. Tente mais tarde.");
  return { ok: true, job: j.id };
}
export { lerJob };
