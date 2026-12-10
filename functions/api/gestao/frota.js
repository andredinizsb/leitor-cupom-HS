// /api/gestao/frota — manutenções da frota lançadas pelo escritório (login do Access, ver _middleware)
// GET ?de=AAAA-MM-DD&ate=AAAA-MM-DD&q=texto[&formato=csv]   POST { data, veiculo, km, tipo, item, ..., arquivo: { nome, dados } } | { acao: "excluir", numero }
// Parte 3 da Frota (10/12, só acréscimos): GET &frota=064&situacao=enviada|lancada|validada&canal=campo|gestao|planilha · GET ?n=MAN-… (uma, com anexos, histórico e leitura do robô)
//   POST { acao: "rascunho", frota, arquivos:[{nome,dados}], itens_plano } (foto + pedido de leitura) · { acao: "nova", frota, ... } (completa, situacao lancada)
//   { acao: "editar" | "finalizar" | "validar", numero, ... } · { acao: "ligar_os", numero, os } · { acao: "excluir_motivo", numero, motivo }. Ver lib/frota-man.js.
import { resp, origemOk, semBanco, ERRO_BANCO, agora } from "../../../lib/aut.js";
import { criarRascunho, criarCompleta, editarManut, excluirManut, lerJob, duvidasLeitura, resumoVeiculo } from "../../../lib/frota-man.js";
import { garantirFrota, stmtEvento } from "../../../lib/frota-base.js";
import { arquivosDoRef } from "../../../lib/frota.js";
import { dia, lerManut, linhaManut, conferirArquivo, gravarArquivo, arquivosPorRef, proximoNumeroMan, garantirOrigem, acharGemeos, ITENS_PLANO, TIPOS_MANUT, TIPOS_DOC } from "../../../lib/frota.js";

function c(v) { if (v == null) return ""; const s = String(v); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

export async function onRequestGet({ request, env, data }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const u = new URL(request.url);
  const de = dia(u.searchParams.get("de")) || "2000-01-01", ate = dia(u.searchParams.get("ate")) || "2999-12-31";
  const q = (u.searchParams.get("q") || "").trim().toLowerCase();
  await garantirOrigem(env.DB);
  if (u.searchParams.get("n")) return umaManut(env.DB, u.searchParams.get("n"), data);
  const rs = await env.DB.prepare("SELECT * FROM frota_manut WHERE excluido = 0 AND data >= ?1 AND data <= ?2 ORDER BY data DESC, numero DESC LIMIT 2000").bind(de, ate).all();
  let L = rs.results || [];
  const fF = (u.searchParams.get("frota") || "").trim(), fS = (u.searchParams.get("situacao") || "").trim(), fC = (u.searchParams.get("canal") || "").trim();
  if (fF) L = L.filter(function (x) { return x.frota === fF; });
  if (fS) L = L.filter(function (x) { return (x.situacao || "lancada") === fS; });
  if (fC) L = L.filter(function (x) { return (x.canal || (x.origem === "planilha" ? "planilha" : "gestao")) === fC; });
  if (q) L = L.filter(function (x) { return [x.numero, x.veiculo, x.item, x.tipo, x.servico, x.oficina, x.nf, x.obs, x.cnpj, x.materiais, x.pedido].join(" ").toLowerCase().indexOf(q) >= 0; });
  const arqs = await arquivosPorRef(env.DB, "MAN:");
  if (u.searchParams.get("formato") === "csv") {
    const P = L.map(function (x) { return linhaManut(x, arqs["MAN:" + x.numero]); }), cab = Object.keys(linhaManut({}));
    const out = [cab.join(";")].concat(P.map(function (x) { return cab.map(function (k) { return c(x[k]); }).join(";"); }));
    return new Response("﻿" + out.join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="manutencoes.csv"', "Cache-Control": "no-store" } });
  }
  return resp({ ok: true, quem: data && data.quem, itens: ITENS_PLANO, tipos: TIPOS_MANUT, tipos_doc: TIPOS_DOC,
    manutencoes: L.map(function (x) { const a = arqs["MAN:" + x.numero]; return Object.assign({}, x, { arquivo: a || null }); }) });
}

export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d;
  try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido", msg: "Não foi possível ler o lançamento." }, 400); }
  const quem = (data && data.quem) || "", db = env.DB;
  await garantirOrigem(db);
  if (["rascunho", "nova", "editar", "finalizar", "validar", "ligar_os", "excluir_motivo"].includes(d.acao)) return acaoParte3(env, d, quem);
  if (d.acao === "excluir") {
    const r = await db.prepare("UPDATE frota_manut SET excluido = 1, excluido_por = ?2, excluido_em = ?3 WHERE numero = ?1 AND excluido = 0").bind(String(d.numero || ""), quem, agora()).run();
    return r.meta && r.meta.changes ? resp({ ok: true }) : resp({ ok: false, erro: "nao_encontrada", msg: "Lançamento não encontrado." }, 404);
  }
  const l = lerManut(d);
  if (l.erro) return resp({ ok: false, erro: "dados", msg: l.erro }, 400);
  const a = conferirArquivo(env, d.arquivo);
  if (!a.ok) return resp({ ok: false, erro: "arquivo", msg: a.msg }, 400);
  const m = l.m, ano = Number(m.data.slice(0, 4)), quando = agora();
  // registro único (09/12): antes de gravar, procura o "gêmeo" (mesma frota, data ±3 dias, mesma NF ou mesmo valor). A tela pergunta; "ligar_a" grava mesmo assim com os dois números ligados.
  let ligado = null;
  if (d.ligar_a) {
    const g = await db.prepare("SELECT numero FROM frota_manut WHERE numero = ?1 AND excluido = 0").bind(String(d.ligar_a).slice(0, 30)).first();
    if (!g) return resp({ ok: false, erro: "gemeo_invalido", msg: "A manutenção indicada para ligar não foi encontrada." }, 400);
    ligado = g.numero;
  } else {
    const gs = await acharGemeos(db, m);
    if (gs.length) return resp({ ok: false, erro: "gemeo", gemeos: gs, msg: "Já existe lançamento parecido: " + gs.map(function (g) { return g.numero; }).join(", ") + " (mesmo veículo, data próxima e mesma NF ou mesmo valor)." }, 409);
  }
  let numero = null;
  for (let t = 0; t < 3 && !numero; t++) {
    const n = await proximoNumeroMan(db, ano);
    try {
      await db.prepare("INSERT INTO frota_manut (numero, criado_em, criado_por, data, veiculo, frota, placa, km, tipo, item, servico, oficina, nf, valor_pecas, valor_servico, valor_total, obs, cnpj, doc_tipo, materiais, servicos, pedido, origem, ligado_a) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, 'app', ?23)")
        .bind(n, quando, quem, m.data, m.veiculo, m.frota, m.placa, m.km, m.tipo, m.item, m.servico, m.oficina, m.nf, m.valor_pecas, m.valor_servico, m.valor_total, m.obs,
          m.cnpj, m.doc_tipo, m.materiais, m.servicos, m.pedido, ligado).run();
      numero = n;
    } catch (e) { if (!/UNIQUE|constraint/i.test(String(e && e.message))) throw e; }
  }
  if (!numero) return resp({ ok: false, erro: "numero_ocupado", msg: "Tente salvar de novo." }, 503);
  if (a.arq) await gravarArquivo(env, "MAN:" + numero, a.arq);
  return resp({ ok: true, numero: numero, arquivo: !!a.arq });
}

// ---------- parte 3 da Frota (10/12) ----------
function saida(r) { return r && r.ok ? resp(r) : resp(Object.assign({ ok: false }, r, { status: undefined }), (r && r.status) || 400); }
async function acaoParte3(env, d, quem) {
  const db = env.DB;
  await garantirFrota(db);
  const o = { quem: quem, canal: "gestao", pedido_por: quem };
  if (d.acao === "rascunho") return saida(await criarRascunho(env, Object.assign({ frota: d.frota, arquivos: d.arquivos, itens_plano: d.itens_plano, os_numero: d.os_numero }, o)));
  if (d.acao === "nova") return saida(await criarCompleta(env, d, o));
  if (d.acao === "editar" || d.acao === "finalizar" || d.acao === "validar") return saida(await editarManut(env, d.numero, d, Object.assign({ modo: d.acao }, o)));
  if (d.acao === "excluir_motivo") {
    if (!String(d.motivo || "").trim()) return resp({ ok: false, erro: "motivo", msg: "Escreva o motivo da exclusão." }, 400);
    return saida(await excluirManut(db, d.numero, d.motivo, quem));
  }
  if (d.acao === "ligar_os") {
    const m = await db.prepare("SELECT numero, frota, os_numero FROM frota_manut WHERE numero = ?1 AND excluido = 0").bind(String(d.numero || "")).first();
    if (!m) return resp({ ok: false, erro: "nao_encontrada", msg: "Manutenção não encontrada." }, 404);
    const os = String(d.os || "").trim().slice(0, 30) || null;
    if (os) {
      const x = await db.prepare("SELECT numero, frota FROM frota_os WHERE numero = ?1").bind(os).first();
      if (!x) return resp({ ok: false, erro: "os", msg: "OS não encontrada." }, 404);
      if (x.frota !== m.frota) return resp({ ok: false, erro: "os", msg: "A OS é de outro veículo." }, 400);
    }
    await db.batch([db.prepare("UPDATE frota_manut SET os_numero = ?2, atualizado_em = ?3, atualizado_por = ?4 WHERE numero = ?1").bind(m.numero, os, agora(), quem),
      stmtEvento(db, { quem: quem, ent: "man", ref: m.numero, frota: m.frota, acao: "ligar", detalhe: { os_numero: [m.os_numero, os] } })]);
    return resp({ ok: true });
  }
  return resp({ ok: false, erro: "acao_invalida" }, 400);
}
async function umaManut(db, n, data) {
  await garantirFrota(db);
  const m = await db.prepare("SELECT * FROM frota_manut WHERE numero = ?1").bind(String(n).slice(0, 30)).first();
  if (!m) return resp({ ok: false, erro: "nao_encontrada", msg: "Manutenção não encontrada." }, 404);
  const ev = (await db.prepare("SELECT quando, quem, canal, acao, detalhe FROM frota_eventos WHERE ent = 'man' AND ref = ?1 ORDER BY id").bind(m.numero).all()).results || [];
  const job = m.ia_job ? await lerJob(db, m.ia_job) : null;
  const v = await resumoVeiculo(db, m.frota);
  return resp({ ok: true, quem: data && data.quem, manutencao: m, anexos: await arquivosDoRef(db, "MAN:" + m.numero),
    eventos: ev.map(function (e) { let x = e.detalhe; try { x = JSON.parse(e.detalhe); if (x && x.chave) delete x.chave; } catch (er) {} return Object.assign({}, e, { detalhe: x }); }),
    leitura: job, duvidas: job && job.resultado ? duvidasLeitura(job.resultado, v) : [], veiculo: v });
}
