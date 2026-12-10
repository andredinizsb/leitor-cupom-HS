// Frota · Parte PC (§14 regras 2–5, §17 "pacote", 10/12/2026): o que o robô do PC (HSGestao\ia\frota.mjs) usa, pelas rotas com X-HS-Token em /api/fotos/.
//   arquivar_frota: todo arquivo da frota com mais de 2 dias é copiado para o servidor da empresa (cópia mestra). Depois da cópia conferida (tamanho),
//                   os bytes saem do D1/R2 e fica só o caminho (frota_arquivos.arquivado_em / arquivo = caminho completo do arquivo).
//                   Exceções que ficam TAMBÉM na nuvem [F-6]: documento vigente, foto do veículo (VEI:) e arquivo de manutenção "enviada" (a validar).
//                   Elas são copiadas uma vez (evento "copia_servidor" em frota_eventos) e os bytes continuam; quando deixam de ser exceção
//                   (documento venceu, manutenção validada), o robô só confere a cópia e o app apaga os bytes.
//   dossie_frota:   HTML do dossiê (o mesmo de /api/gestao/relatorio?tipo=dossie) + lista dos documentos "obrigatório para locação" com os arquivos.
//   Link do servidor do escritório (§14.4 [F-9]): token curto HMAC-SHA256 (5 min) com o segredo NFCE_TOKEN, que o servidor local (HSGestao\servidor) também tem.
// Pastas sugeridas são RELATIVAS à pasta-base (parâmetro do robô, padrão \\192.168.1.223\arquivos\HS GESTAO APP); nada aqui crava o servidor.
import { agora } from "./aut.js";
import { garantirFrota, stmtEvento, normFrota, hojeBR } from "./frota-base.js";
import { nomeArquivoFrota, comR2Contado } from "./fotos.js";
import { b64ParaBytes } from "./rdo.js";
import { caminhoServidor } from "./frota.js";

export const DIAS_ARQUIVAR = 2;
const SQL_TAM = "CASE WHEN a.dados IS NULL THEN a.tamanho ELSE length(a.dados) * 3 / 4 - (CASE WHEN substr(a.dados, -2) = '==' THEN 2 WHEN substr(a.dados, -1) = '=' THEN 1 ELSE 0 END) END";

// "064 - BNK8D82 - Munck" (o mesmo formato das pastas que a macro já cria), sem caracteres proibidos no Windows
export function limparNome(s) { return String(s == null ? "" : s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").replace(/[. ]+$/, "").trim().slice(0, 80); }
export function rotuloVeiculo(v, frota) {
  v = v || {};
  return [frota || v.frota, v.placa, v.modelo].map(limparNome).filter(Boolean).join(" - ") || limparNome(frota) || "sem frota";
}
// caminho absoluto (UNC ou unidade) sem ".."
export function caminhoValido(c) {
  const s = String(c || "");
  return s.length > 3 && s.length <= 400 && /^(\\\\[^\\]+\\[^\\]+|[A-Za-z]:)\\/.test(s) && !/(^|[\\/])\.\.([\\/]|$)/.test(s) && !/[\u0000-\u001f<>"|?*]/.test(s.replace(/^[A-Za-z]:/, ""));
}

function pastaDe(a, rot) {
  const p = String(a.ref || ""), m = /^([A-Z]+):(.*)$/.exec(p) || ["", "", ""], id = limparNome(m[2]);
  const F = "RELATORIOS\\FROTA\\";
  if (m[1] === "MAN") return F + "MANUTENÇÕES\\" + rot + "\\" + id;
  if (m[1] === "OS") return F + "OS\\" + rot + "\\" + id;
  if (m[1] === "DOC") return F + "DOCUMENTOS\\" + rot + "\\" + (limparNome(a.documento) || "Documento " + id);
  if (m[1] === "VEI") return F + "FOTOS\\" + rot;
  if (m[1] === "PEND") return F + "FOTOS\\" + rot + "\\Pendencia " + id;
  return F + "OUTROS";
}

// exceção que continua na nuvem (F-6)
function ficaNaNuvem(a, hoje) {
  const r = String(a.ref || "");
  if (/^VEI:/.test(r)) return "foto do veículo";
  if (/^MAN:/.test(r) && a.m_situacao === "enviada") return "manutenção a validar";
  if (/^DOC:/.test(r) && a.d_ativo === 1 && (a.d_sem === 1 || !a.d_venc || a.d_venc >= hoje)) return "documento vigente";
  return "";
}

const SEL = "SELECT a.id, a.ref, a.nome, a.tipo, a.r2_key, a.criado_em, a.origem, " + SQL_TAM + " AS bytes, " +
  "m.situacao AS m_situacao, m.frota AS m_frota, d.frota AS d_frota, d.documento, d.ativo AS d_ativo, coalesce(d.sem_vencimento, 0) AS d_sem, d.vencimento AS d_venc, " +
  "o.frota AS o_frota, p.frota AS p_frota, " +
  "(SELECT e.detalhe FROM frota_eventos e WHERE e.ent = 'arquivo' AND e.ref = CAST(a.id AS TEXT) AND e.acao = 'copia_servidor' ORDER BY e.id DESC LIMIT 1) AS copia " +
  "FROM frota_arquivos a LEFT JOIN frota_manut m ON a.ref = 'MAN:' || m.numero LEFT JOIN frota_docs d ON a.ref = 'DOC:' || d.id " +
  "LEFT JOIN frota_os o ON a.ref = 'OS:' || o.numero LEFT JOIN frota_pend p ON a.ref = 'PEND:' || p.id ";

function frotaDoArq(a) {
  const r = String(a.ref || "");
  return normFrota(/^VEI:/.test(r) ? r.slice(4) : a.m_frota || a.d_frota || a.o_frota || a.p_frota || "");
}
function jsonOu(s) { try { return JSON.parse(s); } catch (e) { return null; } }

// GET /api/fotos/frota-arquivar?listar=1 -> { ok, itens:[{id, ref, frota, nome, tipo, tamanho, pasta, fica_na_nuvem, ja_copiado}] }
export async function listarParaArquivar(db, opc) {
  opc = opc || {};
  await garantirFrota(db);
  const dias = opc.dias != null ? opc.dias : DIAS_ARQUIVAR, lim = Math.min(500, Math.max(1, opc.limite || 200));
  const corte = new Date(Date.now() - dias * 864e5).toISOString(), hoje = hojeBR();
  const r = await db.batch([
    db.prepare(SEL + "WHERE (a.dados IS NOT NULL OR a.r2_key IS NOT NULL) AND coalesce(a.origem, '') <> 'servidor' AND a.sumiu_em IS NULL AND a.criado_em < ?1 ORDER BY a.id LIMIT 2000").bind(corte),
    db.prepare("SELECT frota, placa, modelo FROM frota_veiculos")
  ]);
  const V = {}; (r[1].results || []).forEach(function (v) { V[v.frota] = v; });
  const itens = [];
  for (const a of r[0].results || []) {
    const fica = ficaNaNuvem(a, hoje), copia = a.copia ? jsonOu(a.copia) : null;
    if (fica && copia) continue;                 // já tem a cópia no servidor e continua na nuvem: nada a fazer
    const f = frotaDoArq(a);
    itens.push({ id: a.id, ref: a.ref, frota: f, nome: nomeArquivoFrota(a), tipo: a.tipo, tamanho: a.bytes, pasta: pastaDe(a, rotuloVeiculo(V[f], f)),
      fica_na_nuvem: fica || null, ja_copiado: copia && copia.caminho ? copia.caminho : null });
    if (itens.length >= lim) break;
  }
  return { ok: true, dias: dias, itens: itens };
}

// bytes de um arquivo da frota (D1 ou R2)
export async function bytesDoArquivo(env, id) {
  const f = await env.DB.prepare("SELECT id, nome, tipo, r2_key, dados, origem FROM frota_arquivos WHERE id = ?1").bind(id).first();
  if (!f || f.origem === "servidor") return null;
  if (f.r2_key) {
    const e = comR2Contado(env);
    const o = e.FOTOS ? await e.FOTOS.get(f.r2_key) : null;
    if (!o) return null;
    return { f: f, bytes: new Uint8Array(await new Response(o.body).arrayBuffer()) };
  }
  if (!f.dados) return null;
  const d = String(f.dados), b64 = /^data:/.test(d) ? d.slice(d.indexOf(",") + 1) : d;
  return { f: f, bytes: b64ParaBytes(b64) };
}

// POST /api/fotos/frota-arquivar {id, caminho, tamanho}: o robô já copiou e conferiu. Exceção -> só registra a cópia; resto -> apaga os bytes e guarda o caminho.
export async function confirmarArquivo(env, d, quem) {
  const db = env.DB;
  await garantirFrota(db);
  const id = parseInt(d && d.id, 10) || 0, caminho = String(d && d.caminho || "").trim(), tam = Number(d && d.tamanho);
  if (!id || !caminhoValido(caminho) || !(tam >= 0)) return { status: 400, j: { ok: false, erro: "parametros", msg: "Informe id, caminho completo (sem ..) e tamanho." } };
  const a = await db.prepare(SEL + "WHERE a.id = ?1").bind(id).first();
  if (!a) return { status: 404, j: { ok: false, erro: "nao_encontrado" } };
  if (a.origem === "servidor") return { status: 400, j: { ok: false, erro: "arquivo_do_servidor" } };
  const temBytes = await db.prepare("SELECT (dados IS NOT NULL OR r2_key IS NOT NULL) AS tem FROM frota_arquivos WHERE id = ?1").bind(id).first();
  if (!temBytes || !temBytes.tem) return { status: 200, j: { ok: true, ja_arquivado: true } };
  let real = a.bytes;
  if (a.r2_key) {
    const e = comR2Contado(env);
    const h = e.FOTOS && e.FOTOS.head ? await e.FOTOS.head(a.r2_key) : null;
    if (h && h.size != null) real = h.size;
  }
  if (real == null || Number(real) !== tam) return { status: 409, j: { ok: false, erro: "tamanho_diferente", msg: "O tamanho copiado (" + tam + ") não confere com o do app (" + real + "). Nada foi apagado.", esperado: real } };
  const quando = agora(), f = frotaDoArq(a), fica = ficaNaNuvem(a, hojeBR());
  const ev = stmtEvento(db, { quando: quando, quem: quem || "robo-pc", canal: "pc", ent: "arquivo", ref: id, frota: f || null, acao: "copia_servidor",
    detalhe: { caminho: caminho, tamanho: tam, ref: a.ref, fica_na_nuvem: fica || null } });
  if (fica) { await ev.run(); return { status: 200, j: { ok: true, apagado: false, fica_na_nuvem: fica } }; }
  if (a.r2_key) { const e = comR2Contado(env); if (e.FOTOS) await e.FOTOS.delete(a.r2_key); }
  await db.batch([db.prepare("UPDATE frota_arquivos SET dados = NULL, r2_key = NULL, arquivado_em = ?2, arquivo = ?3 WHERE id = ?1").bind(id, quando, caminho), ev]);
  return { status: 200, j: { ok: true, apagado: true } };
}

// ---------- dossiê para o pacote (job dossie_frota) ----------
// documentos ativos "obrigatório para locação" do veículo, cada um com o arquivo vigente (ligado) ou o último anexado
export async function anexosDossie(db, frota) {
  const f = normFrota(frota);
  const r = await db.batch([
    db.prepare("SELECT id, documento, numero, vencimento, sem_vencimento, arquivo_id FROM frota_docs WHERE frota = ?1 AND coalesce(ativo, 1) = 1 AND coalesce(obrigatorio_locacao, 0) = 1 ORDER BY documento, id").bind(f),
    db.prepare("SELECT a.id, a.ref, a.nome, a.tipo, a.arquivado_em, a.arquivo, a.sumiu_em, (a.dados IS NOT NULL OR a.r2_key IS NOT NULL) AS nuvem FROM frota_arquivos a " +
      "WHERE a.ref IN (SELECT 'DOC:' || id FROM frota_docs WHERE frota = ?1) OR a.id IN (SELECT arquivo_id FROM frota_docs WHERE frota = ?1 AND arquivo_id IS NOT NULL) ORDER BY a.id").bind(f)
  ]);
  const A = r[1].results || [];
  return (r[0].results || []).map(function (d) {
    let a = d.arquivo_id ? A.filter(function (x) { return x.id === d.arquivo_id; })[0] : null;
    if (!a) a = A.filter(function (x) { return x.ref === "DOC:" + d.id && !x.sumiu_em; }).pop() || null;
    return { doc_id: d.id, documento: d.documento, numero: d.numero, vencimento: d.vencimento,
      arquivo: a ? { id: a.id, nome: a.nome, tipo: a.tipo, nuvem: !!a.nuvem, servidor: caminhoServidor(a) || null } : null };
  });
}

// ---------- link curto para o servidor do escritório (§14.4) ----------
function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, "0"); }).join(""); }
export async function assinarCaminho(segredo, caminho, exp) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(segredo)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("frota-arquivo|" + exp + "|" + caminho)));
}
// URL que abre o arquivo pelo computador do escritório (validade 5 min). null sem segredo ou com caminho inválido.
export async function linkServidor(env, caminho, agoraMs) {
  if (!env || !env.NFCE_TOKEN || !caminhoValido(caminho)) return null;
  const exp = Math.floor((agoraMs || Date.now()) / 1000) + 300;
  const t = exp + "." + await assinarCaminho(env.NFCE_TOKEN, caminho, exp);
  return String(env.NFCE_URL || "https://nfce.hsgestao.app").replace(/\/+$/, "") + "/frota-arquivo?caminho=" + encodeURIComponent(caminho) + "&t=" + t;
}
