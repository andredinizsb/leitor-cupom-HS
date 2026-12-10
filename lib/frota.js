// HS Gestão · Frota (escritório): manutenções com a NF, pendências da oficina e documentos com vencimento.
// Banco: D1 (DB). Arquivos (foto/PDF): R2 (vínculo FOTOS) quando ligado; até lá ficam no próprio D1 (frota_arquivos, base64).
import { txt, num, agora } from "./aut.js";
import { inteiro, lista, criadoLocal, b64ParaBytes } from "./rdo.js";
import { NADA } from "./checklist.js";
import { ondeGuardar, comR2Contado, bytesB64, nomeArquivoFrota, uso, LIMITES } from "./fotos.js";

export const TIPOS_MANUT = ["Preventiva", "Corretiva"];
// itens da tabela tPlanoManut (aba PlanoFrota) — a consulta StatusManutencao casa pelo nome do item
export const ITENS_PLANO = ["Troca de Óleo", "Inspeção mensal", "Revisão trimestral", "Revisão semestral", "Revisão anual",
  "Revisão de Freios", "Rodízio de Pneus", "Alinhamento/Balanc.", "Revisão da empilhadeira", "Manutenção em Tacógrafo"];
export const STATUS_PEND = ["Aberta", "Em andamento", "Aguardando peça", "Resolvida", "Ciente - não corrigir"];   // mesma lista da tPendFrota
export const MAX_ARQ_D1 = 1400000;     // base64 (~1 MB): a linha do D1 aceita até 2 MB
export const MAX_ARQ_R2 = 14000000;    // base64 (~10 MB) com o R2 ligado
// Documentos da frota (26/11): o arquivo sobe direto (bytes, sem base64) para o R2 só de passagem — a macro ArquivarFotosApp
// grava no servidor da empresa (HS GESTAO APP\FROTA\...) e apaga da nuvem na próxima "Atualizar tudo". Apólice passa de 3 MB.
export const MAX_DOC_BYTES = 25 * 1048576;
export const SEM_VENC = "Sem vencimento";
const TIPOS_ARQ = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
// confere o começo do arquivo (não confia só no Content-Type)
function assinaturaOk(tipo, b) {
  if (tipo === "application/pdf") return b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;          // %PDF
  if (tipo === "image/jpeg") return b[0] === 0xFF && b[1] === 0xD8;
  if (tipo === "image/png") return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
  if (tipo === "image/webp") return b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;             // ....WEBP
  return false;
}
// grava o arquivo (bytes) de um registro da frota no R2; sem R2 só aceita o que cabe no D1 (~1 MB)
export async function gravarArquivoBytes(env, ref, nome, tipo, bytes) {
  const ext = TIPOS_ARQ[tipo];
  if (!ext || !assinaturaOk(tipo, bytes)) return { erro: "O arquivo precisa ser PDF ou foto (JPG/PNG)." };
  if (!bytes.length) return { erro: "Arquivo vazio." };
  if (bytes.length > MAX_DOC_BYTES) return { erro: "Arquivo maior que 25 MB." };
  env = comR2Contado(env);
  let r2 = null, dados = null;
  if (env.FOTOS) {
    const u = await uso(env);
    if (u.r2_bytes + bytes.length > LIMITES.R2_TETO_GB * 1073741824 || u.r2_a >= LIMITES.R2_A_MES) return { erro: "Espaço grátis da nuvem cheio. Rode o \"Atualizar tudo\" da planilha para levar os arquivos ao servidor." };
    r2 = "frota/" + ref.replace(/[^A-Za-z0-9_-]/g, "_") + "-" + Date.now() + "." + ext;
    await env.FOTOS.put(r2, bytes, { httpMetadata: { contentType: tipo } });
  } else {
    let s = ""; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    dados = btoa(s);
    if (dados.length > MAX_ARQ_D1) return { erro: "Arquivo maior que 1 MB (a nuvem de arquivos R2 não está ligada)." };
  }
  const r = await env.DB.prepare("INSERT INTO frota_arquivos (ref, nome, tipo, tamanho, r2_key, dados, criado_em) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(ref, txt(nome, 120) || "arquivo." + ext, tipo, bytes.length, r2, dados, agora()).run();
  return { id: r && r.meta ? r.meta.last_row_id : null, bytes: bytes.length };
}

export function dia(v) { const s = String(v || "").trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; }
export function brDia(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; }

// 30/11/2026: frotas renumeradas com 3 dígitos (011, 064...). Os códigos antigos (81000...) ainda chegam de RDOs/listas antigas e viram o novo.
export const FROTA_ANTIGA = { "81000": "064", "81001": "082", "81002": "014", "81003": "062", "81004": "041", "81005": "042", "81006": "043", "81007": "061", "81008": "063",
  "81009": "013", "81010": "011", "81011": "081", "81012": "012", "81013": "015", "81014": "091", "81015": "044", "81016": "045", "81017": "065" };
const PLACA_FROTA = { BNK8D82: "064", CLK7038: "082", CWQ4E89: "014", CXQ2B91: "062", DGC1D51: "041", EGE5A54: "042", EHE0E18: "043", EPT5B36: "061", KRF6D05: "063",
  NRU8G86: "013", FUB1B28: "011", PWQ7F72: "081", RMN7J01: "012", SWJ3F00: "015", EMP0000: "091", EIA9E21: "044", RNI1A34: "045", UQP1H01: "065" };
// "064 BNK8D82 Munck" / "81000 BNK8D82 Munck" (lista de placas do /api/opcoes) -> { frota: "064", placa: "BNK8D82" }
export function frotaDe(v) {
  const t = String(v || "").toUpperCase().split(/[\s.,;:]+/);
  const placa = t.find(function (x) { return /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(x); }) || "";
  const ant = t.find(function (x) { return FROTA_ANTIGA[x]; });
  const nova = t.find(function (x) { return /^\d{3}$/.test(x); });
  return { frota: ant ? FROTA_ANTIGA[ant] : nova || PLACA_FROTA[placa] || "", placa: placa };
}

// "data:application/pdf;base64,..." ou imagem -> { tipo, b64 }
export function separarArquivo(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  return m ? { tipo: m[1], b64: m[2] } : null;
}
export function conferirArquivo(env, a) {
  if (!a || !a.dados) return { ok: true, arq: null };
  const p = separarArquivo(a.dados);
  if (!p) return { ok: false, msg: "O arquivo precisa ser foto (JPG/PNG) ou PDF." };
  if (p.b64.length > (env.FOTOS ? MAX_ARQ_R2 : MAX_ARQ_D1)) return { ok: false, msg: env.FOTOS ? "Arquivo maior que 10 MB." : "Arquivo maior que 1 MB. Mande foto (o app reduz) ou um PDF menor." };
  return { ok: true, arq: { tipo: p.tipo, b64: p.b64, nome: txt(a.nome, 120) || "arquivo" } };
}
export async function gravarArquivo(env, ref, a) {
  const ext = a.tipo === "application/pdf" ? "pdf" : a.tipo === "image/png" ? "png" : a.tipo === "image/webp" ? "webp" : "jpg";
  let r2 = null, dados = a.b64;
  // tetos do plano grátis (lib/fotos.js): sem espaço (ou grande demais para o D1) = registro salvo sem o arquivo
  env = comR2Contado(env);
  const onde = await ondeGuardar(env, bytesB64(a.b64));
  if (!onde || (onde === "d1" && a.b64.length > MAX_ARQ_D1)) return null;
  if (onde === "r2") { r2 = "frota/" + ref.replace(/[^A-Za-z0-9_-]/g, "_") + "-" + Date.now() + "." + ext; await env.FOTOS.put(r2, b64ParaBytes(a.b64), { httpMetadata: { contentType: a.tipo } }); dados = null; }
  const r = await env.DB.prepare("INSERT INTO frota_arquivos (ref, nome, tipo, tamanho, r2_key, dados, criado_em) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(ref, a.nome, a.tipo, Math.round(a.b64.length * 3 / 4), r2, dados, agora()).run();
  return r && r.meta ? r.meta.last_row_id : null;
}
// último arquivo de cada ref ("MAN:MAN-2026-000001", "DOC:12")
export async function arquivosPorRef(db, prefixo) {
  const rs = await db.prepare("SELECT id, ref, nome, tipo, arquivado_em, arquivo FROM frota_arquivos WHERE ref LIKE ?1 ORDER BY id").bind(prefixo + "%").all();
  const m = {}; (rs.results || []).forEach(function (x) { m[x.ref] = { id: x.id, nome: x.nome, tipo: x.tipo, servidor: caminhoServidor(x) }; });
  return m;
}
export const URL_ARQ = "https://hsgestao.app/api/gestao/frota-arquivo?id=";
// arquivo já levado ao servidor pela macro: pasta gravada no "apagar" + nome do arquivo na pasta.
// Arquivo que já estava no servidor (ex.: ANTT do 81017): `arquivo` guarda o caminho completo (termina em .pdf/.jpg...).
export function caminhoServidor(f) {
  if (!f || !f.arquivado_em || !f.arquivo) return "";
  const a = String(f.arquivo).replace(/\\+$/, "");
  return /\.(pdf|jpe?g|png|webp)$/i.test(a) ? a : a + "\\" + nomeArquivoFrota(f);
}
function link(arq) { return arq ? arq.servidor || URL_ARQ + arq.id : ""; }

// reformulação 09/12: origem ('app' | 'planilha') e ligado_a (número gêmeo do outro lado, depois de juntar) em frota_manut. Número do app: MAN-AAAA-######; da planilha: MAN-AAAA-P#####.
let origemPronta = false;
export async function garantirOrigem(db) {
  if (origemPronta) return;
  for (const a of ["origem TEXT DEFAULT 'app'", "ligado_a TEXT"]) { try { await db.prepare("ALTER TABLE frota_manut ADD COLUMN " + a).run(); } catch (e) {} }
  origemPronta = true;
}
// "gêmeo": mesma frota, data a até 3 dias e mesma NF (ou mesmo valor total) — a tela pergunta antes de gravar duas vezes a mesma manutenção
export async function acharGemeos(db, m) {
  if (!m || !m.data || !m.frota) return [];
  const t = Date.parse(m.data + "T12:00:00Z"), de = new Date(t - 3 * 864e5).toISOString().slice(0, 10), ate = new Date(t + 3 * 864e5).toISOString().slice(0, 10);
  const L = (await db.prepare("SELECT numero, data, item, oficina, nf, valor_total FROM frota_manut WHERE excluido = 0 AND frota = ?1 AND data >= ?2 AND data <= ?3").bind(m.frota, de, ate).all()).results || [];
  const nf = String(m.nf || "").trim().toLowerCase();
  return L.filter(function (x) {
    const mesmaNF = nf && String(x.nf || "").trim().toLowerCase() === nf;
    const mesmoValor = m.valor_total != null && x.valor_total != null && Math.abs(Number(x.valor_total) - Number(m.valor_total)) < 0.005;
    return mesmaNF || mesmoValor;
  });
}
export async function proximoNumeroMan(db, ano) {
  const r = await db.prepare("SELECT numero FROM frota_manut WHERE numero LIKE ?1 AND numero NOT LIKE ?2 ORDER BY numero DESC LIMIT 1").bind("MAN-" + ano + "-%", "MAN-" + ano + "-P%").first();
  const n = r && r.numero ? parseInt(String(r.numero).slice(9), 10) + 1 : 1;
  return "MAN-" + ano + "-" + String(n).padStart(6, "0");
}

// documento do fornecedor (27/11): oficinas de Valparaíso trabalham sem nota. Só "Nota fiscal" vai para a coluna "Nº NF"
// (o BI Custos tira do custo da manutenção o que tem NF, porque ele já entra pelo FX); orçamento e O.S. entram pelo valor total.
export const TIPOS_DOC = ["Nota fiscal", "Orçamento", "O.S."];
const r2c = function (v) { return Math.round(v * 100) / 100; };
// linhas de materiais / serviços: { descricao, qtd, unitario, total } — total = qtd × unitário quando não vier digitado
export function lerLinhas(L, nome) {
  if (!Array.isArray(L)) return { linhas: null };
  const out = [];
  for (const x of L.slice(0, 40)) {
    const l = { descricao: txt(x && x.descricao, 120), qtd: num(x && x.qtd), unitario: num(x && x.unitario), total: num(x && x.total) };
    if (l.total == null && l.qtd != null && l.unitario != null) l.total = r2c(l.qtd * l.unitario);
    if (!l.descricao && l.total == null && l.qtd == null && l.unitario == null) continue;
    if (!l.descricao) return { erro: "Informe a descrição do " + nome + "." };
    out.push(l);
  }
  return { linhas: out };
}
export function soma(L) { return L && L.length ? r2c(L.reduce(function (s, l) { return s + (l.total || 0); }, 0)) : null; }
export function cnpjOk(c) {
  if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = function (n) { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += Number(c[i]) * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return dv(12) === Number(c[12]) && dv(13) === Number(c[13]);
}
function lerJson(s) { try { const v = JSON.parse(s || "null"); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
// "Pastilha (2 × R$ 50,00 = R$ 100,00); Óleo 15W40 (R$ 120,00)" — para a planilha e a busca
export function textoLinhas(L) {
  const br = function (v) { return "R$ " + Number(v).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, "."); };
  return (L || []).map(function (l) {
    const q = l.qtd != null && l.unitario != null ? String(l.qtd).replace(".", ",") + " × " + br(l.unitario) + " = " : "";
    return l.descricao + (l.total != null ? " (" + q + br(l.total) + ")" : "");
  }).join("; ");
}
export function docManut(m) { const t = m.doc_tipo || (m.nf ? "Nota fiscal" : ""); return t === "Nota fiscal" ? (m.nf ? "NF " + m.nf : "") : [t, m.nf].filter(Boolean).join(" "); }

export function lerManut(d) {
  const v = frotaDe(d.veiculo);
  const m = { data: dia(d.data), veiculo: txt(d.veiculo, 80), frota: v.frota, placa: v.placa, km: inteiro(d.km), tipo: TIPOS_MANUT.includes(d.tipo) ? d.tipo : null,
    item: txt(d.item, 80), servico: txt(d.servico, 1000), oficina: txt(d.oficina, 120), nf: txt(d.nf, 40), pedido: txt(d.pedido, 30),
    cnpj: String(d.cnpj || "").replace(/\D/g, "") || null, doc_tipo: TIPOS_DOC.includes(d.doc_tipo) ? d.doc_tipo : null, materiais: null, servicos: null,
    valor_pecas: num(d.valor_pecas), valor_servico: num(d.valor_servico), valor_total: num(d.valor_total), obs: txt(d.obs, 1500) };
  const lm = lerLinhas(d.materiais, "material"), ls = lerLinhas(d.servicos, "serviço");
  if (lm.erro || ls.erro) return { erro: lm.erro || ls.erro };
  if (lm.linhas || ls.linhas) {   // formulário novo: os valores saem das linhas
    m.materiais = JSON.stringify(lm.linhas || []); m.servicos = JSON.stringify(ls.linhas || []);
    m.valor_pecas = soma(lm.linhas); m.valor_servico = soma(ls.linhas);
    m.valor_total = m.valor_pecas == null && m.valor_servico == null ? null : r2c((m.valor_pecas || 0) + (m.valor_servico || 0));
    if ((ls.linhas || []).length) m.servico = txt(ls.linhas.map(function (l) { return l.descricao; }).join("; "), 1000);
  } else if (m.valor_total == null && (m.valor_pecas != null || m.valor_servico != null)) m.valor_total = r2c((m.valor_pecas || 0) + (m.valor_servico || 0));
  if (!m.data) return { erro: "Informe a data." };
  if (!m.frota) return { erro: "Escolha o veículo da lista." };
  if (!m.tipo) return { erro: "Escolha o tipo (Preventiva ou Corretiva)." };
  if (!m.item) return { erro: "Informe o item." };
  if (m.cnpj && !cnpjOk(m.cnpj)) return { erro: "CNPJ do fornecedor inválido. Confira os 14 números." };
  if (m.nf && !m.doc_tipo && Array.isArray(d.materiais)) return { erro: "Escolha o tipo do documento (nota fiscal, orçamento ou O.S.)." };
  return { m: m };
}

// mesmas colunas da tabela tManutencoes (aba OficinaFrota) + extras do app.
// "Nº NF" só com nota fiscal (regra do BI Custos e da ResumoCustos); orçamento / O.S. ficam em "Documento".
export function linhaManut(m, arq, extra) {
  const temNF = !m.doc_tipo || m.doc_tipo === "Nota fiscal";
  const o = { Data: m.data, Frota: m.frota, Placa: m.placa, Km: m.km, Tipo: m.tipo, Item: m.item, "Serviço realizado": m.servico || "",
    "Oficina / Fornecedor": m.oficina || "", "Nº NF": temNF ? m.nf || "" : "", "Valor Peças": m.valor_pecas, "Valor Serviço": m.valor_servico,
    "Valor Total": m.valor_total, "Observação": m.obs || "", Numero: m.numero, Arquivo: link(arq), Criado: criadoLocal(m.criado_em), Origem: m.origem === "planilha" ? "Planilha" : "App",
    CNPJ: m.cnpj || "", Documento: docManut(m), Materiais: textoLinhas(lerJson(m.materiais)), "Serviços": textoLinhas(lerJson(m.servicos)), "Nº Pedido": m.pedido || "" };
  if (extra) o["Ligado a"] = m.ligado_a || "";   // só com ?extra=1 (não muda a tManutApp da planilha até ela pedir)
  return o;
}
export function linhaPend(p) {
  return { "Aberta em": p.aberta_em ? p.aberta_em.replace("T", " ") : "", Frota: p.frota, "Veículo": p.veiculo || "", Condutor: p.condutor || "", Km: p.km,
    Tipo: p.tipo || "", "Pendência": p.pendencia, Prioridade: p.prioridade || "", Status: p.status, "Resolvida em": p.resolvida_em || "",
    "OS / observação da oficina": p.os_obs || "", Origem: p.origem || "", Atualizado: p.atualizado_em ? criadoLocal(p.atualizado_em) : "", AtualizadoPor: p.atualizado_por || "" };
}
export function linhaDoc(d, arq) {
  return { Frota: d.frota || "", "Veículo": d.veiculo || "", Documento: d.documento, "Número / Apólice": d.numero || "", "Emissão": d.emissao || "",
    Vencimento: d.sem_vencimento ? SEM_VENC : d.vencimento || "", "Responsável": d.responsavel || "", "Observação": d.obs || "",
    Arquivo: link(arq), Ativo: d.ativo ? 1 : 0, Id: d.id, Atualizado: d.atualizado_em ? criadoLocal(d.atualizado_em) : "", AtualizadoPor: d.atualizado_por || "" };
}

// ===== Pendências nascidas do checklist do app — mesmas regras do ModFrota (planilha), com o mesmo texto,
// para a macro casar a pendência do app com a linha da tPendFrota (chave = Frota | texto em minúsculas).
const PADRAO = ["Nível de Óleo do motor", "Freio de mão", "Freio de pé", "Cintos de segurança", "Buzina", "Farol Alto", "Farol baixo",
  "Pisca-alerta", "Setas dianteiras e traseiras", "Luz de óleo, motor, freio e bateria", "Medidor de combustível", "Limpador de para-brisa",
  "Pneus sem desgaste", "Portas abrem e fecham", "Vidros sobem e descem", "Retrovisores intactos", "Dirigibilidade", "Documento do veículo (CRLV)"];
const LADOS = [["Frente", "avaria_frente"], ["Lat.Esq", "avaria_lat_esq"], ["Traseira", "avaria_traseira"], ["Lat.Dir", "avaria_lat_dir"]];
function semProblema(t) {
  const x = t.toLowerCase().trim();
  return /^(nada|ok|nenhum|tudo ok|tudo certo|sem problema|sem avaria|sem pend|sem altera|-)/.test(x) || x === "n/a";
}
export function pendenciasDoChecklist(c) {
  const out = [];
  LADOS.forEach(function (l) { const v = lista(c[l[1]]).filter(function (x) { return x !== NADA; }); if (v.length) out.push({ tipo: "Avaria", texto: "Avaria - " + l[0] + ": " + v.join(", "), prio: "Baixa" }); });
  const ok = lista(c.itens_ok), marc = ok.join(", ").toLowerCase(), prob = lista(c.itens_problema);
  const item = function (i) { out.push({ tipo: "Item de segurança", texto: "Item não conforme: " + i, prio: "Alta" }); };
  const doPadrao = function (i) { return PADRAO.find(function (p) { return i.toLowerCase().indexOf(p.toLowerCase()) >= 0; }); };
  if (ok.length) {
    const falta = PADRAO.filter(function (i) { return marc.indexOf(i.toLowerCase()) < 0; });
    if (falta.length >= 6) out.push({ tipo: "Checklist", texto: "Checklist incompleto: " + falta.length + " itens de segurança não marcados - conferir com o condutor", prio: "Média" });
    else falta.forEach(item);
    prob.forEach(function (i) { if (!doPadrao(i)) item(i); });
  } else prob.forEach(function (i) { item(doPadrao(i) || i); });   // tudo marcado como problema (a planilha não vê esse caso)
  String(c.obs || "").replace(/\r/g, "\n").split("\n").forEach(function (k) { k = k.trim(); if (k.length > 3 && !semProblema(k)) out.push({ tipo: "Relato do condutor", texto: k.slice(0, 250), prio: "Média" }); });
  return out;
}
// Lê os checklists dos últimos dias e abre as pendências que faltam. Não duplica pendência em aberto;
// reabre só se um checklist de dia posterior à resolução repetir o defeito; "Ciente - não corrigir" nunca volta.
export async function sincronizarPendencias(db, dias) {
  const desde = new Date(Date.now() - (dias || 45) * 864e5).toISOString().slice(0, 10);
  const cs = (await db.prepare("SELECT * FROM checklist WHERE data_check >= ?1 ORDER BY data_check").bind(desde).all()).results || [];
  if (!cs.length) return 0;
  const bloq = {};
  ((await db.prepare("SELECT chave, status, resolvida_em FROM frota_pend").all()).results || []).forEach(function (p) {
    const b = p.status === "Resolvida" ? (p.resolvida_em || new Date().toISOString().slice(0, 10)) : "9999";
    if (!bloq[p.chave] || b > bloq[p.chave]) bloq[p.chave] = b;
  });
  let novas = 0;
  for (const c of cs) {
    const fr = frotaDe(c.frota).frota || String(c.frota || "");
    for (const p of pendenciasDoChecklist(c)) {
      const chave = fr + "|" + p.texto.toLowerCase(), d = String(c.data_check).slice(0, 10);
      if (bloq[chave] && d <= bloq[chave]) continue;
      const r = await db.prepare("INSERT OR IGNORE INTO frota_pend (chave, origem, aberta_em, frota, veiculo, condutor, km, tipo, pendencia, prioridade, status) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'Aberta')")
        .bind(chave, c.numero, c.data_check, fr, c.frota, c.condutor, c.hodometro, p.tipo, p.texto, p.prio).run();
      bloq[chave] = "9999";
      if (r && r.meta && r.meta.changes) novas++;
    }
  }
  return novas;
}

// parte 3 da Frota (10/12): TODOS os arquivos de um registro ("MAN:MAN-2026-000001", "OS:OS-2026-0001", "VEI:064", "PEND:12", "DOC:7"),
// do mais antigo ao mais novo. O arquivosPorRef acima continua igual (só o último de cada ref, usado no export da planilha).
export async function arquivosDoRef(db, ref) {
  const rs = await db.prepare("SELECT * FROM frota_arquivos WHERE ref = ?1 ORDER BY id").bind(String(ref || "")).all();
  return (rs.results || []).filter(function (x) { return !x.sumiu_em; }).map(function (x) {
    return { id: x.id, ref: x.ref, nome: x.nome, tipo: x.tipo, tamanho: x.tamanho, criado_em: x.criado_em, criado_por: x.criado_por || null, etapa: x.etapa || null,
      legenda: x.legenda || null, nuvem: !!(x.dados || x.r2_key), servidor: caminhoServidor(x) || null };
  });
}
