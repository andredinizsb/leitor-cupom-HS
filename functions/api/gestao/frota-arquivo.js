// GET /api/gestao/frota-arquivo?id=123 — foto ou PDF da NF / do documento da frota (login do Access, ver _middleware)
// POST /api/gestao/frota-arquivo?doc=12&nome=apolice.pdf — corpo = o arquivo (bytes, Content-Type do arquivo), até 25 MB.
// Parte 3 da Frota (10/12, acréscimo): GET ?ref=MAN:MAN-2026-000001 lista TODOS os arquivos do registro;
//   POST ?ref=MAN:…|OS:…|VEI:064|PEND:12&nome=…[&etapa=…][&foto=1] grava mais um arquivo (VEI com foto=1 vira a foto do veículo).
//   Vai para o R2 só de passagem: a macro ArquivarFotosApp (planilha) grava em HS GESTAO APP\FROTA\... e apaga da nuvem.
import { resp, semBanco, ERRO_BANCO, origemOk } from "../../../lib/aut.js";
import { b64ParaBytes } from "../../../lib/rdo.js";
import { comR2Contado } from "../../../lib/fotos.js";
import { gravarArquivoBytes, caminhoServidor, MAX_DOC_BYTES } from "../../../lib/frota.js";
import { arquivosDoRef } from "../../../lib/frota.js";
import { garantirFrota, stmtEvento, normFrota } from "../../../lib/frota-base.js";
import { linkServidor } from "../../../lib/frota-pc.js";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export async function onRequestGet({ request, env }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  env = comR2Contado(env);   // conta as leituras do R2 (teto do plano gratis, lib/fotos.js)
  const ref0 = new URL(request.url).searchParams.get("ref");
  if (ref0) { await garantirFrota(env.DB); return resp({ ok: true, ref: ref0, arquivos: await arquivosDoRef(env.DB, ref0) }); }
  const id = parseInt(new URL(request.url).searchParams.get("id") || "", 10);
  if (!id) return resp({ ok: false, erro: "sem_id" }, 400);
  const f = await env.DB.prepare("SELECT id, nome, tipo, r2_key, dados, arquivo, arquivado_em FROM frota_arquivos WHERE id = ?1").bind(id).first();
  if (!f) return resp({ ok: false, erro: "nao_encontrado" }, 404);
  if (!f.dados && !f.r2_key) {
    const c = caminhoServidor(f) || String(f.arquivo || "HS GESTAO APP\\FROTA");
    // Parte PC (§14.4): link curto (5 min) que abre o arquivo pelo computador do escritório, quando ele estiver ligado
    const lk = caminhoServidor(f) ? await linkServidor(env, c).catch(function () { return null; }) : null;
    return new Response("<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width\"><body style=\"font:16px system-ui;margin:24px\"><h2>Arquivo guardado no servidor da empresa</h2>" +
      "<p>O arquivo fica só no servidor (não na nuvem). Abra pela rede da empresa:</p><p><b style=\"word-break:break-all\">" + esc(c) + "</b></p>" +
      "<button onclick=\"navigator.clipboard.writeText(document.querySelector('b').textContent).then(function(){this.textContent='Copiado'}.bind(this))\" style=\"font:inherit;padding:8px 14px\">Copiar caminho</button>" +
      (lk ? "<p style=\"margin-top:18px\"><a href=\"" + esc(lk) + "\" style=\"display:inline-block;padding:10px 16px;border-radius:8px;background:#0071A3;color:#fff;text-decoration:none;font-weight:600\">Abrir pelo computador do escritório</a></p>" +
        "<p style=\"color:#5A6472;font-size:14px\">Funciona quando o computador do escritório estiver ligado. Se não abrir, use o caminho acima na rede da empresa.</p>" : ""),
      { status: 410, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  const nome = String(f.nome || "arquivo").replace(/[^\w.\- ]/g, "_");
  const h = { "Content-Type": f.tipo || "application/octet-stream", "Content-Disposition": 'inline; filename="' + nome + '"', "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" };
  if (f.r2_key) {
    if (!env.FOTOS) return resp({ ok: false, erro: "r2_desligado" }, 503);
    const o = await env.FOTOS.get(f.r2_key);
    return o ? new Response(o.body, { headers: h }) : resp({ ok: false, erro: "nao_encontrado" }, 404);
  }
  return new Response(b64ParaBytes(f.dados || ""), { headers: h });
}

export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  if (new URL(request.url).searchParams.get("ref")) return anexarRef(request, env, (data && data.quem) || "");
  const q = new URL(request.url).searchParams, doc = parseInt(q.get("doc") || "", 10);
  if (!doc) return resp({ ok: false, erro: "sem_doc" }, 400);
  if (Number(request.headers.get("Content-Length") || 0) > MAX_DOC_BYTES) return resp({ ok: false, erro: "arquivo", msg: "Arquivo maior que 25 MB." }, 413);
  const d = await env.DB.prepare("SELECT id FROM frota_docs WHERE id = ?1 AND ativo = 1").bind(doc).first();
  if (!d) return resp({ ok: false, erro: "nao_encontrado", msg: "Documento não encontrado." }, 404);
  const tipo = String(request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  const bytes = new Uint8Array(await request.arrayBuffer());
  const r = await gravarArquivoBytes(env, "DOC:" + doc, q.get("nome") || "", tipo, bytes);
  if (r.erro) return resp({ ok: false, erro: "arquivo", msg: r.erro }, 400);
  return resp({ ok: true, id: r.id, bytes: r.bytes });
}

// ---------- parte 3: anexo em manutenção, OS, veículo (foto) ou pendência ----------
async function anexarRef(request, env, quem) {
  const db = env.DB, q = new URL(request.url).searchParams, ref = String(q.get("ref") || "");
  await garantirFrota(db);
  const m = /^(MAN|OS|VEI|PEND):(.+)$/.exec(ref);
  if (!m) return resp({ ok: false, erro: "ref", msg: "Registro inválido." }, 400);
  if (Number(request.headers.get("Content-Length") || 0) > MAX_DOC_BYTES) return resp({ ok: false, erro: "arquivo", msg: "Arquivo maior que 25 MB." }, 413);
  let frota = null, chave = m[2];
  if (m[1] === "MAN") { const x = await db.prepare("SELECT numero, frota FROM frota_manut WHERE numero = ?1 AND excluido = 0").bind(chave).first(); if (x) frota = x.frota; }
  else if (m[1] === "OS") { const x = await db.prepare("SELECT numero, frota FROM frota_os WHERE numero = ?1").bind(chave).first(); if (x) frota = x.frota; }
  else if (m[1] === "VEI") { const f = normFrota(chave); const x = f ? await db.prepare("SELECT frota FROM frota_veiculos WHERE frota = ?1").bind(f).first() : null; if (x) { frota = x.frota; chave = x.frota; } }
  else { const x = await db.prepare("SELECT id, frota FROM frota_pend WHERE id = ?1").bind(parseInt(chave, 10) || 0).first(); if (x) frota = x.frota; }
  if (!frota) return resp({ ok: false, erro: "nao_encontrado", msg: "Registro não encontrado." }, 404);
  const tipo = String(request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  const bytes = new Uint8Array(await request.arrayBuffer());
  const r = await gravarArquivoBytes(env, m[1] + ":" + chave, q.get("nome") || "", tipo, bytes);
  if (r.erro) return resp({ ok: false, erro: "arquivo", msg: r.erro }, 400);
  const foto = m[1] === "VEI" && q.get("foto") === "1";
  const ops = [db.prepare("UPDATE frota_arquivos SET criado_por = ?2, etapa = ?3, legenda = ?4 WHERE id = ?1").bind(r.id, quem || null, (q.get("etapa") || "").slice(0, 30) || null, (q.get("legenda") || "").slice(0, 200) || null),
    stmtEvento(db, { quem: quem, ent: m[1] === "VEI" ? "veiculo" : m[1] === "PEND" ? "pend" : m[1].toLowerCase(), ref: chave, frota: frota, acao: "anexar", detalhe: { arquivo: r.id, nome: q.get("nome") || "", foto: foto || undefined } })];
  if (foto) ops.push(db.prepare("UPDATE frota_veiculos SET foto_id = ?2, atualizado_em = datetime('now'), atualizado_por = ?3 WHERE frota = ?1").bind(frota, r.id, quem || null));
  await db.batch(ops);
  return resp({ ok: true, id: r.id, bytes: r.bytes, foto: foto });
}
