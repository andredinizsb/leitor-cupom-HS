// /api/gestao/frota-docs — documentos da frota com vencimento (CRLV, seguro, laudos, tacógrafo...) — login do Access, ver _middleware
// GET: lista.   POST { id?, frota, veiculo, documento (qualquer nome), numero, emissao, vencimento, sem_vencimento, responsavel, obs } | { acao: "excluir", id }
// O arquivo do documento vai depois, em bytes: POST /api/gestao/frota-arquivo?doc=<id>&nome=<arquivo> (até 25 MB, ver frota-arquivo.js).
// (arquivo: { nome, dados } em base64 ainda é aceito aqui, até ~1 MB, por compatibilidade)
// Parte 4 da Frota (acréscimos): GET ?f=064 (só um veículo) · GET ?job=<id> (leitura da IA) · cada documento traz a_conferir e o arquivo vigente;
//   POST { acao:"ler_ia", id } · { acao:"conferir", id } · { acao:"vigente", id, arquivo_id } · salvar aceita categoria e obrigatorio_locacao. Ver lib/frota-doc.js.
import { resp, origemOk, semBanco, ERRO_BANCO, txt, agora } from "../../../lib/aut.js";
import { dia, frotaDe, conferirArquivo, gravarArquivo, arquivosPorRef, caminhoServidor } from "../../../lib/frota.js";
import { normFrota, garantirFrota } from "../../../lib/frota-base.js";
import { arquivosVigentes, aConferir, lerDocIA, jobDoc, conferirDoc, vigenteDoc, extrasDoc, CATEGORIAS_DOC } from "../../../lib/frota-doc.js";

export async function onRequestGet({ request, env, data }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const p = request ? new URL(request.url).searchParams : new URLSearchParams();
  if (p.get("job")) {
    const j = await jobDoc(env.DB, p.get("job"));
    return j ? resp({ ok: true, job: j }) : resp({ ok: false, erro: "nao_encontrado" }, 404);
  }
  await garantirFrota(env.DB);
  const f = p.get("f") ? normFrota(p.get("f")) : null;
  const rs = await (f ? env.DB.prepare("SELECT * FROM frota_docs WHERE ativo = 1 AND frota = ?1 ORDER BY (vencimento IS NULL), vencimento, documento LIMIT 3000").bind(f)
    : env.DB.prepare("SELECT * FROM frota_docs WHERE ativo = 1 ORDER BY (vencimento IS NULL), vencimento, frota, documento LIMIT 3000")).all();
  const L = rs.results || [];
  const arqs = await arquivosPorRef(env.DB, "DOC:");
  const arqDe = await arquivosVigentes(env.DB, L, arqs);
  return resp({ ok: true, quem: data && data.quem, hoje: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), categorias: CATEGORIAS_DOC,
    documentos: L.map(function (x) { return Object.assign({}, x, { arquivo: arqDe(x, caminhoServidor), a_conferir: aConferir(x) }); }) });
}

export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d;
  try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const quem = (data && data.quem) || "", db = env.DB, quando = agora();
  let id = parseInt(d.id, 10) || null;
  if (d.acao === "ler_ia" || d.acao === "conferir" || d.acao === "vigente") {
    const r = d.acao === "ler_ia" ? await lerDocIA(env, id, quem) : d.acao === "conferir" ? await conferirDoc(db, id, quem) : await vigenteDoc(db, id, d.arquivo_id, quem);
    return r.ok ? resp(r) : resp({ ok: false, erro: r.erro, msg: r.msg }, r.status || 400);
  }
  if (d.acao === "excluir") {
    const r = await db.prepare("UPDATE frota_docs SET ativo = 0, atualizado_em = ?2, atualizado_por = ?3 WHERE id = ?1").bind(id, quando, quem).run();
    return r.meta && r.meta.changes ? resp({ ok: true }) : resp({ ok: false, erro: "nao_encontrado" }, 404);
  }
  const documento = txt(d.documento, 120);
  if (!documento) return resp({ ok: false, erro: "dados", msg: "Informe o documento." }, 400);
  const v = frotaDe(d.veiculo), veiculo = txt(d.veiculo, 120), frota = txt(d.frota, 20) || v.frota || null;
  if (!frota && !veiculo) return resp({ ok: false, erro: "dados", msg: "Informe o veículo ou o equipamento." }, 400);
  const a = conferirArquivo(env, d.arquivo);
  if (!a.ok) return resp({ ok: false, erro: "arquivo", msg: a.msg }, 400);
  // "Sem vencimento" (ANTT etc.): dispensa a data e não entra como "Sem data" nem vencido
  const semVenc = d.sem_vencimento === true || d.sem_vencimento === 1 || d.sem_vencimento === "1" ? 1 : 0;
  const val = [frota, veiculo, documento, txt(d.numero, 60), dia(d.emissao), semVenc ? null : dia(d.vencimento), txt(d.responsavel, 80), txt(d.obs, 500), quando, quem, semVenc];
  if (id) {
    const ok = await db.prepare("UPDATE frota_docs SET frota = ?2, veiculo = ?3, documento = ?4, numero = ?5, emissao = ?6, vencimento = ?7, responsavel = ?8, obs = ?9, atualizado_em = ?10, atualizado_por = ?11, sem_vencimento = ?12 WHERE id = ?1 AND ativo = 1")
      .bind(id, ...val).run();
    if (!(ok.meta && ok.meta.changes)) return resp({ ok: false, erro: "nao_encontrado", msg: "Documento não encontrado." }, 404);
  } else {
    const r = await db.prepare("INSERT INTO frota_docs (frota, veiculo, documento, numero, emissao, vencimento, responsavel, obs, atualizado_em, atualizado_por, sem_vencimento) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)")
      .bind(...val).run();
    id = r.meta && r.meta.last_row_id;
  }
  if (a.arq) await gravarArquivo(env, "DOC:" + id, a.arq);
  await extrasDoc(db, id, d, quem);
  return resp({ ok: true, id: id });
}
