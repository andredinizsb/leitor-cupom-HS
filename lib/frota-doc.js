// Documentos da frota — acréscimos da parte 4 (a rota /api/gestao/frota-docs continua igual para quem já usa).
// - ler_ia: manda o arquivo do documento ao robô do PC (receita ler_doc_veiculo). Só sugere: o escritório confere e salva.
// - conferir: documento enviado pelo Campo ("a conferir") passa a valer.
// - vigente: escolhe qual arquivo é o atual do documento (frota_docs.arquivo_id), quando há mais de um.
// - categoria / obrigatorio_locacao: gravados quando vierem no POST de salvar.
import { txt, agora } from "./aut.js";
import { garantirFrota, stmtEvento, CATEGORIAS_DOC, categoriaDoc } from "./frota-base.js";
import { criarJob, lerJob } from "./frota-man.js";
import { comR2Contado } from "./fotos.js";

export const MAX_B64_IA = 1400000;   // o pedido ao robô vai numa linha do D1 (até ~1 MB de arquivo)
export function aConferir(d) { return !!d && d.origem === "campo" && /a conferir/i.test(String(d.obs || "")); }

// arquivo de cada documento: o vigente (arquivo_id) ou, sem ele, o último enviado (mesma regra de antes)
export async function arquivosVigentes(db, docs, ultimos) {
  const ids = docs.map(function (d) { return d.arquivo_id; }).filter(Boolean);
  const m = {};
  if (ids.length) {
    const r = await db.prepare("SELECT id, ref, nome, tipo, arquivado_em, arquivo FROM frota_arquivos WHERE id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(ids)).all();
    (r.results || []).forEach(function (x) { m[x.id] = x; });
  }
  return function (d, caminhoServidor) {
    const a = d.arquivo_id && m[d.arquivo_id];
    return a ? { id: a.id, nome: a.nome, tipo: a.tipo, servidor: caminhoServidor(a), vigente: true } : (ultimos["DOC:" + d.id] || null);
  };
}

async function base64DoArquivo(env, id) {
  const f = await env.DB.prepare("SELECT id, nome, tipo, r2_key, dados FROM frota_arquivos WHERE id = ?1").bind(id).first();
  if (!f) return { erro: "Arquivo não encontrado." };
  if (f.dados) return { arq: { nome: f.nome, tipo: f.tipo, b64: f.dados } };
  if (f.r2_key && env.FOTOS) {
    const o = await comR2Contado(env).FOTOS.get(f.r2_key);
    if (!o) return { erro: "Arquivo não encontrado na nuvem." };
    const b = new Uint8Array(await o.arrayBuffer());
    if (b.length * 4 / 3 > MAX_B64_IA) return { erro: "Arquivo grande demais para a leitura pela nuvem (máx. 1 MB). Tire uma foto só da página com o vencimento." };
    let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return { arq: { nome: f.nome, tipo: f.tipo, b64: btoa(s) } };
  }
  return { erro: "O arquivo já está só no servidor da empresa. Anexe uma foto do documento para ler." };
}

export async function lerDocIA(env, id, quem) {
  const db = env.DB;
  await garantirFrota(db);
  const d = await db.prepare("SELECT id, frota, documento, arquivo_id FROM frota_docs WHERE id = ?1 AND ativo = 1").bind(parseInt(id, 10) || 0).first();
  if (!d) return { status: 404, erro: "nao_encontrado", msg: "Documento não encontrado." };
  const ult = d.arquivo_id ? { id: d.arquivo_id } : await db.prepare("SELECT id FROM frota_arquivos WHERE ref = ?1 AND sumiu_em IS NULL ORDER BY id DESC LIMIT 1").bind("DOC:" + d.id).first();
  if (!ult) return { status: 400, erro: "sem_arquivo", msg: "Anexe o arquivo do documento antes de pedir a leitura." };
  const a = await base64DoArquivo(env, ult.id);
  if (a.erro) return { status: 400, erro: "arquivo", msg: a.erro };
  if (a.arq.b64.length > MAX_B64_IA) return { status: 400, erro: "arquivo", msg: "Arquivo grande demais para a leitura pela nuvem (máx. 1 MB)." };
  const j = await criarJob(db, { receita: "ler_doc_veiculo", ref: "DOC:" + d.id, entrada: { frota: d.frota || "", tipo_documento: d.documento || "" }, arquivos: [a.arq], pedido_por: quem });
  if (j.fila_cheia) return { status: 503, erro: "fila_cheia", msg: "A fila de leitura está cheia. Tente mais tarde." };
  await db.batch([db.prepare("UPDATE frota_docs SET ia_job = ?2 WHERE id = ?1").bind(d.id, j.id),
    stmtEvento(db, { quem: quem, ent: "doc", ref: String(d.id), frota: d.frota, acao: "editar", detalhe: { ia_job: j.id, pedido: "ler_doc_veiculo" } })]);
  return { ok: true, job: j.id };
}

// estado da leitura (só de documento da frota)
export async function jobDoc(db, id) {
  const j = await lerJob(db, id);
  return j && j.receita === "ler_doc_veiculo" && /^DOC:/.test(j.ref || "") ? j : null;
}

export async function conferirDoc(db, id, quem) {
  await garantirFrota(db);
  const d = await db.prepare("SELECT id, frota, origem, obs FROM frota_docs WHERE id = ?1 AND ativo = 1").bind(parseInt(id, 10) || 0).first();
  if (!d) return { status: 404, erro: "nao_encontrado", msg: "Documento não encontrado." };
  if (!aConferir(d)) return { ok: true, mudou: false };
  const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10).split("-").reverse().join("/");
  const obs = String(d.obs || "").replace(/a conferir/i, "conferido por " + (quem || "escritório") + " em " + hoje);
  await db.batch([db.prepare("UPDATE frota_docs SET obs = ?2, atualizado_em = ?3, atualizado_por = ?4 WHERE id = ?1").bind(d.id, obs, agora(), quem),
    stmtEvento(db, { quem: quem, ent: "doc", ref: String(d.id), frota: d.frota, acao: "validar", detalhe: { obs: [d.obs, obs] } })]);
  return { ok: true, mudou: true };
}

export async function vigenteDoc(db, id, arquivoId, quem) {
  await garantirFrota(db);
  const d = await db.prepare("SELECT id, frota, arquivo_id FROM frota_docs WHERE id = ?1 AND ativo = 1").bind(parseInt(id, 10) || 0).first();
  if (!d) return { status: 404, erro: "nao_encontrado", msg: "Documento não encontrado." };
  const aid = parseInt(arquivoId, 10) || null;
  if (aid) {
    const a = await db.prepare("SELECT id, ref FROM frota_arquivos WHERE id = ?1").bind(aid).first();
    if (!a || (a.ref !== "DOC:" + d.id && a.ref !== "SRV:" + d.frota)) return { status: 400, erro: "arquivo", msg: "Esse arquivo não é deste documento nem da pasta deste veículo." };
  }
  await db.batch([db.prepare("UPDATE frota_docs SET arquivo_id = ?2, atualizado_em = ?3, atualizado_por = ?4 WHERE id = ?1").bind(d.id, aid, agora(), quem),
    stmtEvento(db, { quem: quem, ent: "doc", ref: String(d.id), frota: d.frota, acao: "ligar", detalhe: { arquivo_id: [d.arquivo_id, aid] } })]);
  return { ok: true };
}

// categoria e "entra no dossiê de locação", depois do salvar normal (só se vierem no corpo)
export async function extrasDoc(db, id, d, quem) {
  if (!("categoria" in d) && !("obrigatorio_locacao" in d)) return;
  await garantirFrota(db);
  const cat = CATEGORIAS_DOC.includes(d.categoria) ? d.categoria : categoriaDoc(txt(d.documento, 120) || "");
  const ob = d.obrigatorio_locacao === true || d.obrigatorio_locacao === 1 || d.obrigatorio_locacao === "1" ? 1 : 0;
  await db.prepare("UPDATE frota_docs SET categoria = ?2, obrigatorio_locacao = ?3, atualizado_por = ?4 WHERE id = ?1").bind(id, cat, ob, quem).run();
}
export { CATEGORIAS_DOC };
