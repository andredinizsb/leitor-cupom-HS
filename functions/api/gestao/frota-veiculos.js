// /api/gestao/frota-veiculos — cadastro de veículos da FROTA (parte 1 da reformulação; contrato em frota-arquitetura.md).
// GET  [?tipo&obra&status&categoria&responsavel&saude&q&de&ate]  -> { veiculos:[resumo], sem_veiculo }
// GET  ?f=064                                                    -> ficha completa do veículo
// GET  ?saude=1                                                  -> nuvem (R2), uso do banco e colunas das tabelas (conferir migração)
// POST { acao:"salvar", frota, campos:{...só campos do app} } | { acao:"status", frota, status, motivo } | { acao:"medicao", frota, data, km?, horimetro? }
// Placa, marca, modelo, ano e categoria NÃO se editam aqui: vêm da planilha (tFrota) por /api/fotos/frota-planilha.
import { resp, origemOk, semBanco, ERRO_BANCO, txt, num, agora } from "../../../lib/aut.js";
import { uso, comR2Contado } from "../../../lib/fotos.js";
import { frotaDe, caminhoServidor } from "../../../lib/frota.js";
import { garantirFrota, carregarFrota, semInternos, normFrota, norm, dataIso, hojeBR, somaDias, diferencas, stmtEvento, gravarLote, colunas,
  STATUS_VEIC, NOME_STATUS, TIPOS_VEIC, MEDIDORES, CAMPOS_APP, situacaoValidade, nivelDocVencido } from "../../../lib/frota-base.js";

export async function onRequestGet({ request, env, data }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const db = env.DB, u = new URL(request.url), p = u.searchParams;
  await garantirFrota(db);
  if (p.get("saude") === "1") {
    let u2 = null; try { u2 = await uso(comR2Contado(env)); } catch (e) {}
    return resp({ ok: true, r2: !!env.FOTOS, uso: u2, colunas: await colunas(db) });
  }
  const f = p.get("f") ? normFrota(p.get("f")) : null;
  if (p.get("f")) {
    if (!f) return resp({ ok: false, erro: "frota_invalida", msg: "Número de frota inválido." }, 400);
    return ficha(db, f, p, data);
  }
  const de = dataIso(p.get("de")), ate = dataIso(p.get("ate"));
  const r = await carregarFrota(db, { de: de, ate: ate });
  const q = norm(p.get("q")).replace(/[\s-]/g, "");
  const igual = function (campo, valor) { return !valor || norm(campo) === norm(valor); };
  const L = r.veiculos.filter(function (v) {
    if (q && norm([v.frota, v.legado, v.placa, v.marca, v.modelo, v.descricao].join(" ")).replace(/[\s-]/g, "").indexOf(q) < 0) return false;
    return igual(v.tipo, p.get("tipo")) && igual(v.categoria, p.get("categoria")) && igual(v.obra, p.get("obra")) && igual(v.status, p.get("status")) &&
      igual(v.responsavel, p.get("responsavel")) && igual(v.saude, p.get("saude_sel"));
  }).map(semInternos);
  return resp({ ok: true, quem: data && data.quem, hoje: r.hoje, de: r.de, ate: r.ate, total: r.veiculos.length, veiculos: L, sem_veiculo: r.sem_veiculo,
    opcoes: { status: STATUS_VEIC.map(function (s) { return { valor: s, nome: NOME_STATUS[s] }; }), tipos: TIPOS_VEIC, medidores: MEDIDORES } });
}

async function ficha(db, f, p, data) {
  const r = await carregarFrota(db, { frota: f, de: dataIso(p.get("de")), ate: dataIso(p.get("ate")) });
  const v = r.veiculos[0];
  if (!v) return resp({ ok: false, erro: "nao_encontrado", msg: "Veículo " + f + " não está no cadastro. Ele entra pela planilha (aba BaseFrota) no \"Atualizar tudo\"." }, 404);
  const hoje = r.hoje, d90 = somaDias(hoje, -90), d30 = somaDias(hoje, -30);
  const x = await db.batch([
    db.prepare("SELECT numero, data, km, horimetro, tipo, item, servico, oficina, doc_tipo, nf, valor_total, origem, canal, situacao, os_numero, ligado_a FROM frota_manut WHERE excluido = 0 AND frota = ?1 ORDER BY data DESC, numero DESC LIMIT 20").bind(f),
    db.prepare("SELECT numero, data_check, frota, condutor, hodometro, itens_problema, obs FROM checklist WHERE data_check >= ?1 ORDER BY data_check DESC").bind(d90),
    db.prepare("SELECT numero, data_inicio, obra, frota, km_inicial, km_final, frota_exec, km_exec_inicial, km_exec_final FROM rdo WHERE data_inicio >= ?1 ORDER BY data_inicio DESC").bind(d30),
    db.prepare("SELECT id, ref, nome, tipo, tamanho, criado_em, arquivado_em, arquivo, origem, sumiu_em FROM frota_arquivos WHERE (ref = ?1 OR ref = ?2) AND sumiu_em IS NULL ORDER BY nome").bind("SRV:" + f, "VEI:" + f),
    db.prepare("SELECT quando, quem, canal, ent, ref, acao, detalhe FROM frota_eventos WHERE frota = ?1 AND acao <> 'medicao' ORDER BY id DESC LIMIT 30").bind(f)
  ]);
  const doVeic = function (row, campo) { return normFrota(row[campo]) === f; };
  const out = semInternos(v);
  out.preventiva = v._prev;
  out.documentos = v._docs.map(function (d) { return Object.assign({}, d, { situacao: situacaoValidade(d.vencimento, d.sem_vencimento, hoje), nivel: nivelDocVencido(v, d) }); });
  out.acessorios = v._aces.map(function (a) { return Object.assign({}, a, { situacao_validade: situacaoValidade(a.validade, false, hoje) }); });
  out.pendencias = v._pend;
  out.os_abertas = v._os;
  out.manutencoes = x[0].results || [];
  out.checklists = (x[1].results || []).filter(function (c) { return doVeic(c, "frota"); }).slice(0, 15);
  out.rdo = (x[2].results || []).filter(function (c) { return doVeic(c, "frota") || (c.frota_exec && doVeic(c, "frota_exec")); }).slice(0, 30);
  out.arquivos_servidor = (x[3].results || []).filter(function (a) { return a.origem === "servidor"; }).map(function (a) { return { id: a.id, nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, caminho: caminhoServidor(a) || a.arquivo, modificado: a.criado_em }; });
  out.historico = x[4].results || [];
  return resp({ ok: true, quem: data && data.quem, hoje: hoje, veiculo: out });
}

export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const db = env.DB, quem = (data && data.quem) || "", quando = agora();
  await garantirFrota(db);
  const f = normFrota(d && d.frota);
  const v = f ? await db.prepare("SELECT * FROM frota_veiculos WHERE frota = ?1").bind(f).first() : null;
  if (!v) return resp({ ok: false, erro: "nao_encontrado", msg: "Veículo não encontrado." }, 404);

  if (d.acao === "salvar") {
    const c = d.campos || {}, n = {};
    const erros = [];
    CAMPOS_APP.forEach(function (k) {
      if (!(k in c)) return;
      let val = c[k];
      if (k === "tanque_l") { val = num(val); if (val != null && (val <= 0 || val > 2000)) erros.push("Tanque deve ficar entre 1 e 2.000 litros."); }
      else if (k === "aquisicao_data") { val = val ? dataIso(val) : null; if (c[k] && !val) erros.push("Data de aquisição inválida."); }
      else if (k === "medidor") { if (val && !MEDIDORES.includes(val)) erros.push("Medidor deve ser km, h ou km+h."); val = val || "km"; }
      else if (k === "tipo") { if (val && !TIPOS_VEIC.includes(val)) erros.push("Tipo inválido."); val = val || null; }
      else if (k === "chassi") { val = txt(String(val || "").toUpperCase().replace(/\s/g, ""), 17); if (val && !/^[A-HJ-NPR-Z0-9]{17}$/.test(val)) erros.push("Chassi deve ter 17 letras/números (sem I, O, Q)."); }
      else if (k === "renavam") { val = String(val || "").replace(/\D/g, "") || null; if (val && !/^\d{9,11}$/.test(val)) erros.push("RENAVAM deve ter de 9 a 11 números."); }
      else val = txt(val, k === "aquisicao_obs" ? 300 : 80);
      n[k] = val;
    });
    if (erros.length) return resp({ ok: false, erro: "dados", msg: erros.join(" ") }, 400);
    const dif = diferencas(v, n, Object.keys(n));
    if (!Object.keys(dif).length) return resp({ ok: true, mudou: false });
    const ks = Object.keys(dif);
    const sql = "UPDATE frota_veiculos SET " + ks.map(function (k, i) { return k + " = ?" + (i + 2); }).join(", ") + ", atualizado_em = ?" + (ks.length + 2) + ", atualizado_por = ?" + (ks.length + 3) + " WHERE frota = ?1";
    await gravarLote(db, [db.prepare(sql).bind(...[f].concat(ks.map(function (k) { return n[k]; }), [quando, quem])),
      stmtEvento(db, { quando: quando, quem: quem, ent: "veiculo", ref: f, frota: f, acao: "editar", detalhe: dif })]);
    return resp({ ok: true, mudou: true, alterado: dif });
  }

  if (d.acao === "status") {
    const s = String(d.status || ""), mot = txt(d.motivo, 300);
    if (!STATUS_VEIC.includes(s)) return resp({ ok: false, erro: "dados", msg: "Status inválido." }, 400);
    if (!mot) return resp({ ok: false, erro: "dados", msg: "Informe o motivo da mudança de status." }, 400);
    if (s === v.status) return resp({ ok: true, mudou: false });
    await gravarLote(db, [db.prepare("UPDATE frota_veiculos SET status = ?2, status_motivo = ?3, status_desde = ?4, ativo = ?5, atualizado_em = ?4, atualizado_por = ?6 WHERE frota = ?1")
      .bind(f, s, mot, quando, s === "inativo" ? 0 : 1, quem),
      stmtEvento(db, { quando: quando, quem: quem, ent: "veiculo", ref: f, frota: f, acao: "status", detalhe: { de: v.status, para: s, motivo: mot } })]);
    return resp({ ok: true, mudou: true });
  }

  if (d.acao === "medicao") {
    const dt = dataIso(d.data) || hojeBR(), km = num(d.km), h = num(d.horimetro);
    if (!(km > 0) && !(h > 0)) return resp({ ok: false, erro: "dados", msg: "Informe o km ou o horímetro." }, 400);
    if (dt > hojeBR()) return resp({ ok: false, erro: "dados", msg: "A data não pode ser no futuro." }, 400);
    await stmtEvento(db, { quando: quando, quem: quem, ent: "veiculo", ref: f, frota: f, acao: "medicao", detalhe: { data: dt, km: km > 0 ? Math.round(km) : null, horimetro: h > 0 ? h : null, fonte: "manual" } }).run();
    return resp({ ok: true });
  }
  return resp({ ok: false, erro: "acao_invalida", msg: "Ação deve ser salvar, status ou medicao." }, 400);
}
