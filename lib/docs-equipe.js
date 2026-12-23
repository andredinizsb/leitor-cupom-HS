// HS Gestão · DOCUMENTOS DA EQUIPE (23/12/2026): validade dos documentos de cada colaborador, por cliente/obra (NRs, ASO, ficha de EPI...).
// Regra do André: vale a data que o CLIENTE usa. A mesma NR pode ter datas diferentes em clientes diferentes; o app nunca iguala nem recalcula.
// Célula: data | "não se aplica" (na = 1) | não informado (sem linha). Não informado NÃO é vencido.
// Dados pessoais: só no banco (D1), atrás do login da gestão; nada de nome ou data em arquivo do site. CPF e endereço não são guardados.
// Tabelas (criadas sozinhas): dc_clientes, dc_docs (o que cada cliente pede), dc_pessoas, dc_vinculos (pessoa no cliente), dc_datas, dc_hist, dc_config.
import { agora, txt, esc } from "./aut.js";

export const DIAS_AVISO = 30;
export const CORES = ["blue", "teal", "indigo", "amber", "slate", "red"];
const SQL = [
  "CREATE TABLE IF NOT EXISTS dc_clientes (id INTEGER PRIMARY KEY AUTOINCREMENT, chave TEXT NOT NULL UNIQUE, nome TEXT NOT NULL, obra TEXT, cor TEXT, contrato TEXT, contrato_fim TEXT, obs TEXT, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT, criado_por TEXT)",
  "CREATE TABLE IF NOT EXISTS dc_docs (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente_id INTEGER NOT NULL, chave TEXT NOT NULL, nome TEXT NOT NULL, tipo TEXT, obs TEXT, ordem INTEGER NOT NULL DEFAULT 0, ativo INTEGER NOT NULL DEFAULT 1, UNIQUE(cliente_id, chave))",
  "CREATE TABLE IF NOT EXISTS dc_pessoas (id INTEGER PRIMARY KEY AUTOINCREMENT, chave TEXT NOT NULL UNIQUE, nome TEXT NOT NULL, funcao TEXT, empresa TEXT, apelidos TEXT NOT NULL DEFAULT '[]', obs TEXT, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT, criado_por TEXT)",
  "CREATE TABLE IF NOT EXISTS dc_vinculos (cliente_id INTEGER NOT NULL, pessoa_id INTEGER NOT NULL, funcao TEXT, situacao TEXT, integracao TEXT, ativo INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (cliente_id, pessoa_id))",
  "CREATE TABLE IF NOT EXISTS dc_datas (pessoa_id INTEGER NOT NULL, doc_id INTEGER NOT NULL, vencimento TEXT, na INTEGER NOT NULL DEFAULT 0, obs TEXT, em TEXT, por TEXT, PRIMARY KEY (pessoa_id, doc_id))",
  "CREATE TABLE IF NOT EXISTS dc_hist (id INTEGER PRIMARY KEY AUTOINCREMENT, em TEXT NOT NULL, por TEXT, pessoa_id INTEGER, doc_id INTEGER, de TEXT, para TEXT, obs TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_dc_hist ON dc_hist(pessoa_id, id)",
  "CREATE TABLE IF NOT EXISTS dc_config (chave TEXT PRIMARY KEY, valor TEXT)"
];
let pronto = null;
export async function garantir(db) { if (pronto === db) return; await db.batch(SQL.map(function (s) { return db.prepare(s); })); pronto = db; }

export function norm(s) { return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
export function hojeBR() { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); }
export function dataIso(v) {
  const s = String(v == null ? "" : v).trim(), b = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s), i = b ? b[3] + "-" + b[2].padStart(2, "0") + "-" + b[1].padStart(2, "0") : s;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i)) return null;
  const d = new Date(i + "T12:00:00Z"); return isNaN(d) || d.toISOString().slice(0, 10) !== i || i < "2000" || i > "2100" ? null : i;
}
// Integração: o portal (Bernhoeft) só traz o dia em que foi feita; vale 1 ano (regra do André, 23/12/2026). É um documento do cliente com a chave "integracao";
// o vencimento é sempre calculado aqui, a partir da data em que foi feita (guardada em dc_vinculos.integracao).
export const INTEG = "integracao", INTEG_OBS = "Vale 1 ano. O app calcula o vencimento a partir do dia em que a integração foi feita.";
export function umAno(iso) { const v = (Number(iso.slice(0, 4)) + 1) + iso.slice(4); return dataIso(v) || iso.slice(0, 4) * 1 + 1 + "-02-28"; }
export function dias(hoje, d) { return Math.round((Date.parse(d + "T12:00:00Z") - Date.parse(hoje + "T12:00:00Z")) / 864e5); }
export function situacao(v, na, hoje) { return na ? "na" : !v ? "sem" : v < hoje ? "vencido" : dias(hoje, v) <= DIAS_AVISO ? "vencendo" : "ok"; }
function json(s, p) { try { const v = JSON.parse(s); return v == null ? p : v; } catch (e) { return p; } }
function erro(msg, st) { return { ok: false, erro: "invalido", msg: msg, _st: st || 400 }; }
const linhas = function (r) { return r.results || []; };

export async function tudo(db) {
  await garantir(db);
  const R = await db.batch([
    db.prepare("SELECT id, nome, obra, cor, contrato, contrato_fim, obs FROM dc_clientes WHERE ativo = 1 ORDER BY nome, obra"),
    db.prepare("SELECT d.id, d.cliente_id, d.nome, d.tipo, d.obs, d.ordem FROM dc_docs d JOIN dc_clientes c ON c.id = d.cliente_id AND c.ativo = 1 WHERE d.ativo = 1 ORDER BY d.cliente_id, d.ordem, d.id"),
    db.prepare("SELECT id, nome, funcao, empresa, apelidos, obs FROM dc_pessoas WHERE ativo = 1 ORDER BY chave"),
    db.prepare("SELECT v.cliente_id, v.pessoa_id, v.funcao, v.situacao, v.integracao FROM dc_vinculos v JOIN dc_clientes c ON c.id = v.cliente_id AND c.ativo = 1 JOIN dc_pessoas p ON p.id = v.pessoa_id AND p.ativo = 1 WHERE v.ativo = 1"),
    db.prepare("SELECT x.pessoa_id, x.doc_id, x.vencimento, x.na, x.obs, x.em, x.por FROM dc_datas x JOIN dc_docs d ON d.id = x.doc_id AND d.ativo = 1 JOIN dc_vinculos v ON v.cliente_id = d.cliente_id AND v.pessoa_id = x.pessoa_id AND v.ativo = 1 JOIN dc_clientes c ON c.id = d.cliente_id AND c.ativo = 1 JOIN dc_pessoas p ON p.id = x.pessoa_id AND p.ativo = 1"),
    db.prepare("SELECT chave, valor FROM dc_config")
  ]);
  const cfg = {}; linhas(R[5]).forEach(function (x) { cfg[x.chave] = x.valor; });
  return { hoje: hojeBR(), clientes: linhas(R[0]), docs: linhas(R[1]), pessoas: linhas(R[2]).map(function (p) { p.apelidos = json(p.apelidos, []); return p; }), vinculos: linhas(R[3]), datas: linhas(R[4]), emails: json(cfg.emails, []) };
}

// itens com data, do pior para o melhor. "outra" = o mesmo documento com data mais nova em outro cliente (pista: talvez só falte enviar o novo)
export function itens(T) {
  const D = {}, P = {}, C = {}, porTipo = {};
  T.docs.forEach(function (d) { D[d.id] = d; }); T.pessoas.forEach(function (p) { P[p.id] = p; }); T.clientes.forEach(function (c) { C[c.id] = c; });
  T.datas.forEach(function (x) { const t = norm(D[x.doc_id].tipo); if (t && x.vencimento) { const k = x.pessoa_id + "|" + t; (porTipo[k] = porTipo[k] || []).push(x); } });
  return T.datas.filter(function (x) { return x.vencimento && !x.na; }).map(function (x) {
    const d = D[x.doc_id], t = norm(d.tipo);
    const o = (t && porTipo[x.pessoa_id + "|" + t] || []).filter(function (y) { return D[y.doc_id].cliente_id !== d.cliente_id && y.vencimento > x.vencimento && y.vencimento >= T.hoje; }).sort(function (a, b) { return a.vencimento < b.vencimento ? 1 : -1; })[0];
    return { pessoa: P[x.pessoa_id], doc: d, cliente: C[d.cliente_id], vencimento: x.vencimento, dias: dias(T.hoje, x.vencimento), sit: situacao(x.vencimento, 0, T.hoje), outra: o ? { cliente: C[D[o.doc_id].cliente_id].nome, vencimento: o.vencimento } : null };
  }).sort(function (a, b) { return a.dias - b.dias || a.pessoa.nome.localeCompare(b.pessoa.nome); });
}
export function contagem(L) { const c = { vencido: 0, vencendo: 0, ok: 0 }; L.forEach(function (i) { c[i.sit]++; }); return c; }

export async function historico(db, pessoa) {
  await garantir(db);
  return linhas(await db.prepare("SELECT h.em, h.por, h.de, h.para, h.obs, d.nome AS doc, c.nome AS cliente FROM dc_hist h LEFT JOIN dc_docs d ON d.id = h.doc_id LEFT JOIN dc_clientes c ON c.id = d.cliente_id WHERE h.pessoa_id = ?1 ORDER BY h.id DESC LIMIT 60").bind(pessoa).all());
}

// ---------- alterações da tela ----------
const valor = function (x) { return !x ? "" : x.na ? "NA" : x.vencimento || ""; };
async function gravarData(db, d, quem) {
  const pessoa = parseInt(d.pessoa, 10) || 0, doc = parseInt(d.doc, 10) || 0, na = d.na ? 1 : 0, feita = na || !d.feita ? null : dataIso(d.feita);
  if (d.feita && !na && (!feita || feita > hojeBR())) return erro("Data da integração inválida. Use o dia em que ela foi feita.");
  const v = feita ? umAno(feita) : na || !d.vencimento ? null : dataIso(d.vencimento);
  if (!na && d.vencimento && !v) return erro("Data inválida. Confira o dia, o mês e o ano.");
  const alvo = await db.prepare("SELECT d.id, d.tipo, d.chave, d.cliente_id, x.vencimento, x.na FROM dc_docs d JOIN dc_vinculos v ON v.cliente_id = d.cliente_id AND v.pessoa_id = ?1 AND v.ativo = 1 LEFT JOIN dc_datas x ON x.doc_id = d.id AND x.pessoa_id = ?1 WHERE d.id = ?2 AND d.ativo = 1").bind(pessoa, doc).first();
  if (!alvo) return erro("Este colaborador não está mais neste cliente. Atualize a tela.", 404);
  if (d.antes != null && d.antes !== valor(alvo)) return erro("Alguém mudou esta data enquanto a tela estava aberta. Atualize e confira.", 409);
  if (feita && alvo.chave !== INTEG) return erro("Este documento usa a data de vencimento.");
  const ids = [doc], extra = (Array.isArray(d.tambem) ? d.tambem : []).map(Number).filter(Number.isInteger).slice(0, 20);
  if (extra.length && (v || na)) {
    linhas(await db.prepare("SELECT d.id, d.tipo FROM dc_docs d JOIN dc_vinculos v ON v.cliente_id = d.cliente_id AND v.pessoa_id = ?1 AND v.ativo = 1 WHERE d.ativo = 1 AND d.id IN (SELECT value FROM json_each(?2))").bind(pessoa, JSON.stringify(extra)).all())
      .forEach(function (x) { if (x.id !== doc && norm(x.tipo) && norm(x.tipo) === norm(alvo.tipo)) ids.push(x.id); });
  }
  const J = JSON.stringify(ids), para = na ? "NA" : v || "", em = agora(), obs = txt(d.obs, 200), st = [
    db.prepare("INSERT INTO dc_hist (em, por, pessoa_id, doc_id, de, para, obs) SELECT ?1, ?2, ?3, j.value, CASE WHEN x.na = 1 THEN 'NA' ELSE coalesce(x.vencimento, '') END, ?4, ?5 FROM json_each(?6) j LEFT JOIN dc_datas x ON x.doc_id = j.value AND x.pessoa_id = ?3").bind(em, quem, pessoa, para, obs, J)];
  if (!v && !na) st.push(db.prepare("DELETE FROM dc_datas WHERE pessoa_id = ?1 AND doc_id IN (SELECT value FROM json_each(?2))").bind(pessoa, J));
  else st.push(db.prepare("INSERT INTO dc_datas (pessoa_id, doc_id, vencimento, na, obs, em, por) SELECT ?1, j.value, ?2, ?3, ?4, ?5, ?6 FROM json_each(?7) j WHERE true ON CONFLICT(pessoa_id, doc_id) DO UPDATE SET vencimento = excluded.vencimento, na = excluded.na, obs = excluded.obs, em = excluded.em, por = excluded.por").bind(pessoa, v, na, obs, em, quem, J));
  if (alvo.chave === INTEG && (feita || !v)) st.push(db.prepare("UPDATE dc_vinculos SET integracao = ?3 WHERE cliente_id = ?1 AND pessoa_id = ?2").bind(alvo.cliente_id, pessoa, feita));
  await db.batch(st);
  return { ok: true, gravados: ids.length };
}

async function salvarCliente(db, d, quem) {
  const nome = txt(d.nome, 60), obra = txt(d.obra, 80), id = parseInt(d.id, 10) || 0;
  if (!nome) return erro("Escreva o nome do cliente.");
  const fim = d.contrato_fim ? dataIso(d.contrato_fim) : null; if (d.contrato_fim && !fim) return erro("Data de fim do contrato inválida.");
  const ch = norm(nome + " " + (obra || "")), cor = CORES.includes(d.cor) ? d.cor : null;
  const ig = await db.prepare("SELECT id, ativo FROM dc_clientes WHERE chave = ?1").bind(ch).first();
  if (ig && ig.id !== id && (ig.ativo || id)) return erro(ig.ativo ? "Já existe esse cliente com essa obra." : "Já existiu um cliente com esse nome e obra (está arquivado). Use outro nome de obra.", 409);
  if (ig && !id) { await db.prepare("UPDATE dc_clientes SET ativo = 1 WHERE id = ?1").bind(ig.id).run(); return { ok: true, id: ig.id, voltou: true }; }   // cliente arquivado volta com os documentos e as datas que tinha
  if (id) { await db.prepare("UPDATE dc_clientes SET chave = ?2, nome = ?3, obra = ?4, cor = coalesce(?5, cor), contrato = ?6, contrato_fim = ?7, obs = ?8 WHERE id = ?1").bind(id, ch, nome, obra, cor, txt(d.contrato, 40), fim, txt(d.obs, 300)).run(); return { ok: true, id: id }; }
  const n = await db.prepare("SELECT COUNT(*) AS n FROM dc_clientes").first();
  const r = await db.prepare("INSERT INTO dc_clientes (chave, nome, obra, cor, contrato, contrato_fim, obs, criado_em, criado_por) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) RETURNING id").bind(ch, nome, obra, cor || CORES[n.n % CORES.length], txt(d.contrato, 40), fim, txt(d.obs, 300), agora(), quem).first();
  const de = parseInt(d.copiar_de, 10) || 0;   // começa com a mesma lista de documentos de outro cliente (sem as datas)
  if (de) await db.prepare("INSERT INTO dc_docs (cliente_id, chave, nome, tipo, obs, ordem) SELECT ?1, chave, nome, tipo, obs, ordem FROM dc_docs WHERE cliente_id = ?2 AND ativo = 1").bind(r.id, de).run();
  return { ok: true, id: r.id };
}
async function salvarDoc(db, d) {
  const nome = txt(d.nome, 80), id = parseInt(d.id, 10) || 0, tipo = txt(d.tipo, 60), ch = norm(nome);
  if (!ch) return erro("Escreva o nome do documento.");
  const cli = id ? (await db.prepare("SELECT cliente_id FROM dc_docs WHERE id = ?1").bind(id).first() || {}).cliente_id : parseInt(d.cliente, 10) || 0;
  if (!cli || !(await db.prepare("SELECT id FROM dc_clientes WHERE id = ?1 AND ativo = 1").bind(cli).first())) return erro("Cliente não encontrado.", 404);
  const ig = await db.prepare("SELECT id, ativo FROM dc_docs WHERE cliente_id = ?1 AND chave = ?2").bind(cli, ch).first();
  if (ig && ig.id !== id) {
    if (ig.ativo || id) return erro("Este cliente já tem um documento com esse nome.", 409);
    await db.prepare("UPDATE dc_docs SET ativo = 1, nome = ?2, tipo = ?3, obs = ?4 WHERE id = ?1").bind(ig.id, nome, tipo, txt(d.obs, 300)).run(); return { ok: true, id: ig.id, voltou: true };
  }
  if (id) { await db.prepare("UPDATE dc_docs SET chave = ?2, nome = ?3, tipo = ?4, obs = ?5 WHERE id = ?1").bind(id, ch, nome, tipo, txt(d.obs, 300)).run(); return { ok: true, id: id }; }
  const r = await db.prepare("INSERT INTO dc_docs (cliente_id, chave, nome, tipo, obs, ordem) VALUES (?1, ?2, ?3, ?4, ?5, (SELECT coalesce(max(ordem), 0) + 1 FROM dc_docs WHERE cliente_id = ?1)) RETURNING id").bind(cli, ch, nome, tipo, txt(d.obs, 300)).first();
  return { ok: true, id: r.id };
}
async function salvarPessoa(db, d, quem) {
  const nome = txt(d.nome, 90), id = parseInt(d.id, 10) || 0, ch = norm(nome), emp = d.empresa === "MC" ? "MC" : d.empresa === "HS" ? "HS" : null;
  if (ch.split(" ").length < 2) return erro("Escreva o nome completo do colaborador.");
  const ig = await db.prepare("SELECT id, ativo FROM dc_pessoas WHERE chave = ?1").bind(ch).first();
  const ap = linhas(await db.prepare("SELECT id, nome, apelidos FROM dc_pessoas WHERE ativo = 1 AND apelidos <> '[]'").all()).find(function (p) { return p.id !== id && json(p.apelidos, []).map(norm).includes(ch); });
  if (ap) return erro("Este nome já é de “" + ap.nome + "” (aparece escrito assim em um cliente).", 409);
  if (ig && ig.id !== id && ig.ativo) return erro("Este colaborador já está cadastrado.", 409);
  if (ig && ig.id !== id && id) return erro("Já existiu um colaborador com esse nome (está arquivado).", 409);
  let pid = id || (ig && ig.id) || 0;
  if (pid) await db.prepare("UPDATE dc_pessoas SET ativo = 1, chave = ?2, nome = ?3, funcao = ?4, empresa = ?5, obs = ?6 WHERE id = ?1").bind(pid, ch, nome, txt(d.funcao, 60), emp, txt(d.obs, 300)).run();
  else pid = (await db.prepare("INSERT INTO dc_pessoas (chave, nome, funcao, empresa, obs, criado_em, criado_por) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id").bind(ch, nome, txt(d.funcao, 60), emp, txt(d.obs, 300), agora(), quem).first()).id;
  if (Array.isArray(d.clientes)) await vincular(db, { pessoas: [pid], clientes: d.clientes });
  return { ok: true, id: pid };
}
async function vincular(db, d) {
  const n = function (l) { return JSON.stringify((Array.isArray(l) ? l : []).map(Number).filter(Number.isInteger).slice(0, 300)); };
  await db.prepare("INSERT INTO dc_vinculos (cliente_id, pessoa_id) SELECT c.id, p.id FROM dc_clientes c, dc_pessoas p WHERE c.ativo = 1 AND p.ativo = 1 AND c.id IN (SELECT value FROM json_each(?1)) AND p.id IN (SELECT value FROM json_each(?2)) ON CONFLICT(cliente_id, pessoa_id) DO UPDATE SET ativo = 1").bind(n(d.clientes), n(d.pessoas)).run();
  return { ok: true };
}
async function salvarEmails(db, d) {
  const L = Array.from(new Set(String(Array.isArray(d.emails) ? d.emails.join(";") : d.emails || "").toLowerCase().split(/[;,\s]+/).filter(Boolean)));
  if (L.length > 15) return erro("Máximo de 15 endereços.");
  const ruim = L.find(function (e) { return !/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e); }); if (ruim) return erro("Endereço inválido: " + ruim);
  // nada vai para clientes: recusa endereço cujo domínio tenha o nome de um cliente/obra cadastrado
  const nomes = linhas(await db.prepare("SELECT nome, obra FROM dc_clientes").all()).map(function (c) { return norm(c.nome + " " + (c.obra || "")).split(" "); }).flat().filter(function (x) { return x.length > 4 && x !== "obra"; });
  const cli = L.find(function (e) { const dom = e.split("@")[1]; return nomes.some(function (n) { return dom.replace(/[^a-z0-9]/g, "").indexOf(n) >= 0; }); });
  if (cli) return erro("Este resumo é só para a equipe da HS. O endereço " + cli + " parece ser de um cliente.");
  await db.prepare("INSERT INTO dc_config (chave, valor) VALUES ('emails', ?1) ON CONFLICT(chave) DO UPDATE SET valor = ?1").bind(JSON.stringify(L)).run();
  return { ok: true, emails: L };
}
export async function acao(db, d, quem) {
  await garantir(db);
  const id = parseInt(d.id, 10) || 0;
  switch (String(d.acao || "")) {
    case "data": return gravarData(db, d, quem);
    case "cliente": return salvarCliente(db, d, quem);
    case "documento": return salvarDoc(db, d);
    case "pessoa": return salvarPessoa(db, d, quem);
    case "vincular": return vincular(db, d);
    case "desvincular": await db.prepare("UPDATE dc_vinculos SET ativo = 0 WHERE cliente_id = ?1 AND pessoa_id = ?2").bind(parseInt(d.cliente, 10) || 0, parseInt(d.pessoa, 10) || 0).run(); return { ok: true };
    case "arquivar": {   // nada é apagado: some das telas e do e-mail
      const t = { cliente: "dc_clientes", documento: "dc_docs", pessoa: "dc_pessoas" }[d.o_que]; if (!t || !id) return erro("Nada para arquivar.");
      await db.prepare("UPDATE " + t + " SET ativo = 0 WHERE id = ?1").bind(id).run(); return { ok: true };
    }
    case "ordem": await db.prepare("UPDATE dc_docs SET ordem = (SELECT j.key + 1 FROM json_each(?2) j WHERE j.value = dc_docs.id) WHERE cliente_id = ?1 AND id IN (SELECT value FROM json_each(?2))").bind(parseInt(d.cliente, 10) || 0, JSON.stringify((Array.isArray(d.docs) ? d.docs : []).map(Number).filter(Number.isInteger))).run(); return { ok: true };
    case "emails": return salvarEmails(db, d);
    case "importar": return importar(db, d, quem);
  }
  return erro("Ação desconhecida.");
}

// ---------- importação (planilha ou imagem já conferida na tela) ----------
// { cliente: {id} | {nome, obra, ...}, docs: [{id | nome, tipo, obs}], linhas: [{pessoa: id | null, nome, funcao, empresa, situacao, integracao, valores: ["aaaa-mm-dd" | "NA" | ""]}] }
// Valor vazio não apaga a data que já existe. Tudo entra de uma vez (ou nada).
export async function importar(db, d, quem) {
  await garantir(db);
  const docs = (Array.isArray(d.docs) ? d.docs : []).slice(0, 59), L = (Array.isArray(d.linhas) ? d.linhas : []).slice(0, 400), c = d.cliente || {}, em = agora();
  const temInteg = L.some(function (l) { return l.integracao && dataIso(l.integracao); });
  if (!(docs.length || temInteg) || !L.length) return erro("Nada para gravar.");
  let cid = parseInt(c.id, 10) || 0; const velho = cid ? await db.prepare("SELECT id FROM dc_clientes WHERE id = ?1 AND ativo = 1").bind(cid).first() : null;
  if (cid && !velho) return erro("Cliente não encontrado.", 404);
  const meus = cid ? linhas(await db.prepare("SELECT id, chave, nome, tipo, ordem FROM dc_docs WHERE cliente_id = ?1").bind(cid).all()) : [], todos = linhas(await db.prepare("SELECT id, chave, nome, apelidos FROM dc_pessoas").all());
  const Dk = [], novosD = []; let ord = meus.reduce(function (m, x) { return Math.max(m, x.ordem); }, 0);
  for (const x of docs) {
    const e = x.id ? meus.find(function (m) { return m.id === Number(x.id); }) : null; if (x.id && !e) return erro("Documento não encontrado neste cliente.", 404);
    const nome = e ? e.nome : txt(x.nome, 80), ch = e ? e.chave : norm(nome); if (!ch) return erro("Há uma coluna de documento sem nome.");
    if (Dk.includes(ch)) return erro("O documento “" + nome + "” aparece duas vezes. Dê nomes diferentes às colunas.");
    Dk.push(ch); novosD.push({ ch: ch, nome: nome, tipo: e ? null : txt(x.tipo, 60), obs: e ? null : txt(x.obs, 300), ordem: e ? e.ordem : ++ord });
  }
  if (temInteg && !Dk.includes(INTEG)) { Dk.push(INTEG); novosD.push({ ch: INTEG, nome: "Integração", tipo: null, obs: INTEG_OBS, ordem: 0 }); }
  const pes = [], vin = [], dat = [], apel = {}, vistos = {};
  for (const l of L) {
    const nome = txt(l.nome, 90), k = norm(nome); let p = l.pessoa ? todos.find(function (t) { return t.id === Number(l.pessoa); }) : null;
    if (l.pessoa && !p) return erro("Colaborador não encontrado. Atualize a tela.", 404);
    if (!p) p = todos.find(function (t) { return t.chave === k || json(t.apelidos, []).map(norm).includes(k); });
    if (!p && k.split(" ").length < 2) return erro("Nome incompleto: “" + (nome || "") + "”.");
    const ch = p ? p.chave : k;
    if (vistos[ch]) return erro("“" + (p ? p.nome : nome) + "” aparece em duas linhas. Deixe só uma."); vistos[ch] = 1;
    if (p && k && k !== p.chave) { const a = apel[p.id] || json(p.apelidos, []); if (!a.map(norm).includes(k)) a.push(nome); apel[p.id] = a; }
    const emp = l.empresa === "MC" ? "MC" : l.empresa === "HS" ? "HS" : null, integ = l.integracao ? dataIso(l.integracao) : null;
    pes.push({ ch: ch, nome: p ? p.nome : nome, funcao: txt(l.funcao, 60), emp: emp }); vin.push({ ch: ch, funcao: txt(l.funcao, 60), sit: txt(l.situacao, 60), integ: integ });
    const V = Array.isArray(l.valores) ? l.valores : [];
    for (let i = 0; i < Dk.length; i++) {
      let v = String(V[i] == null ? "" : V[i]).trim(); if (!v && integ && Dk[i] === INTEG) v = umAno(integ); if (!v) continue;
      const iso = v === "NA" ? null : dataIso(v); if (v !== "NA" && !iso) return erro("Data inválida em “" + nome + "” / " + novosD[i].nome + ": " + v.slice(0, 20));
      dat.push({ p: ch, d: Dk[i], v: iso, na: v === "NA" ? 1 : 0 });
    }
  }
  if (!cid) { const r = await salvarCliente(db, c, quem); if (!r.ok) return r; cid = r.id; }
  const JD = JSON.stringify(dat), J = "FROM json_each(?1) j JOIN dc_pessoas p ON p.chave = json_extract(j.value, '$.p') JOIN dc_docs d ON d.cliente_id = ?2 AND d.chave = json_extract(j.value, '$.d') LEFT JOIN dc_datas x ON x.pessoa_id = p.id AND x.doc_id = d.id";
  const novoV = "CASE WHEN json_extract(j.value, '$.na') = 1 THEN 'NA' ELSE json_extract(j.value, '$.v') END", velhoV = "CASE WHEN x.na = 1 THEN 'NA' ELSE coalesce(x.vencimento, '') END";
  const g = function (k) { return "json_extract(j.value, '$." + k + "')"; };
  const R = await db.batch([
    db.prepare("INSERT INTO dc_docs (cliente_id, chave, nome, tipo, obs, ordem) SELECT ?2, " + g("ch") + ", " + g("nome") + ", " + g("tipo") + ", " + g("obs") + ", " + g("ordem") + " FROM json_each(?1) j WHERE true ON CONFLICT(cliente_id, chave) DO UPDATE SET ativo = 1").bind(JSON.stringify(novosD), cid),
    db.prepare("INSERT INTO dc_pessoas (chave, nome, funcao, empresa, criado_em, criado_por) SELECT " + g("ch") + ", " + g("nome") + ", " + g("funcao") + ", " + g("emp") + ", ?2, ?3 FROM json_each(?1) j WHERE true ON CONFLICT(chave) DO UPDATE SET ativo = 1, funcao = coalesce(dc_pessoas.funcao, excluded.funcao), empresa = coalesce(dc_pessoas.empresa, excluded.empresa)").bind(JSON.stringify(pes), em, quem),
    db.prepare("UPDATE dc_pessoas SET apelidos = (SELECT j.value FROM json_each(?1) j WHERE CAST(j.key AS INTEGER) = dc_pessoas.id) WHERE id IN (SELECT CAST(key AS INTEGER) FROM json_each(?1))").bind(JSON.stringify(Object.fromEntries(Object.entries(apel).map(function (e) { return [e[0], JSON.stringify(e[1])]; })))),
    db.prepare("INSERT INTO dc_vinculos (cliente_id, pessoa_id, funcao, situacao, integracao) SELECT ?2, p.id, " + g("funcao") + ", " + g("sit") + ", " + g("integ") + " FROM json_each(?1) j JOIN dc_pessoas p ON p.chave = " + g("ch") + " WHERE true ON CONFLICT(cliente_id, pessoa_id) DO UPDATE SET ativo = 1, funcao = coalesce(excluded.funcao, dc_vinculos.funcao), situacao = coalesce(excluded.situacao, dc_vinculos.situacao), integracao = coalesce(excluded.integracao, dc_vinculos.integracao)").bind(JSON.stringify(vin), cid),
    db.prepare("INSERT INTO dc_hist (em, por, pessoa_id, doc_id, de, para, obs) SELECT ?3, ?4, p.id, d.id, " + velhoV + ", " + novoV + ", ?5 " + J + " WHERE " + velhoV + " <> " + novoV).bind(JD, cid, em, quem, txt(d.origem, 80) || "Importação"),
    db.prepare("INSERT INTO dc_datas (pessoa_id, doc_id, vencimento, na, em, por) SELECT p.id, d.id, " + g("v") + ", " + g("na") + ", ?3, ?4 " + J + " WHERE " + velhoV + " <> " + novoV + " ON CONFLICT(pessoa_id, doc_id) DO UPDATE SET vencimento = excluded.vencimento, na = excluded.na, obs = NULL, em = excluded.em, por = excluded.por").bind(JD, cid, em, quem)
  ]);
  const mud = (R[4].meta && R[4].meta.changes) || 0;
  return { ok: true, cliente: cid, colaboradores: L.length, valores: dat.length, gravados: mud, iguais: dat.length - mud };
}

// ---------- e-mail diário (só equipe da HS). Quem envia é o robô do PC: HSGestao\ia\docs-equipe.mjs ----------
export function emailResumo(T, base) {
  const br = function (i) { return i.split("-").reverse().join("/"); }, L = itens(T), n = contagem(L), dia = br(T.hoje), url = (base || "https://hsgestao.app").replace(/\/$/, "") + "/gestao/equipe/";
  const prazo = function (d) { return d < 0 ? "vencido há " + -d + (d === -1 ? " dia" : " dias") : d === 0 ? "vence hoje" : d === 1 ? "vence amanhã" : "vence em " + d + " dias"; };
  const num = function (v, t, cor, fundo) { return '<td style="padding:12px 14px;background:' + fundo + ';border-radius:10px;width:33%"><div style="font-size:26px;font-weight:700;color:' + cor + ';line-height:30px">' + v + '</div><div style="font-size:13px;color:#5C6577">' + t + "</div></td>"; };
  const tab = function (l) {
    return '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:14px">' + l.map(function (i) {
      const cor = i.dias < 0 ? "#AD1F27" : "#8A5A00";
      return '<tr><td style="padding:9px 0;border-bottom:1px solid #E4E7EC"><b>' + esc(i.pessoa.nome) + '</b><br><span style="color:#5C6577">' + esc(i.doc.nome) + (i.outra ? ' · <span style="color:#0071A3">em ' + esc(i.outra.cliente) + " consta até " + br(i.outra.vencimento) + ": veja se é só enviar</span>" : "") + '</span></td><td style="padding:9px 0 9px 10px;border-bottom:1px solid #E4E7EC;text-align:right;white-space:nowrap;vertical-align:top"><b style="color:' + cor + '">' + prazo(i.dias) + '</b><br><span style="color:#5C6577">' + br(i.vencimento) + "</span></td></tr>";
    }).join("") + "</table>";
  };
  const partes = T.clientes.map(function (c) {
    const m = L.filter(function (i) { return i.cliente.id === c.id; }), v = m.filter(function (i) { return i.sit === "vencido"; }), a = m.filter(function (i) { return i.sit === "vencendo"; }), p = T.vinculos.filter(function (x) { return x.cliente_id === c.id; }).length;
    const prox = m.find(function (i) { return i.sit === "ok"; });
    return '<h3 style="margin:26px 0 2px;font-size:17px;color:#14171C">' + esc(c.nome) + (c.obra ? ' <span style="font-weight:400;color:#5C6577">· ' + esc(c.obra) + "</span>" : "") + '</h3><div style="font-size:13px;color:#5C6577;margin-bottom:6px">' + p + (p === 1 ? " colaborador" : " colaboradores") + " · " + v.length + (v.length === 1 ? " vencido" : " vencidos") + " · " + a.length + " a vencer em " + DIAS_AVISO + " dias" + (c.contrato_fim && c.contrato_fim < T.hoje ? ' · <span style="color:#AD1F27">contrato consta encerrado em ' + br(c.contrato_fim) + "</span>" : "") + "</div>" +
      (v.length || a.length ? tab(v.concat(a)) : '<div style="padding:10px 12px;background:#E4FBF2;color:#117E52;border-radius:8px;font-size:14px">Tudo em dia.' + (prox ? " Próximo vencimento: " + esc(prox.pessoa.nome) + ", " + esc(prox.doc.nome) + ", em " + br(prox.vencimento) + "." : "") + "</div>");
  }).join("");
  const resumo = [n.vencido && n.vencido + (n.vencido === 1 ? " vencido" : " vencidos"), n.vencendo && n.vencendo + " a vencer"].filter(Boolean).join(", ") || "tudo em dia";
  return { assunto: "Documentos da equipe HS · " + resumo + " · " + dia, contagem: n, para: T.emails,
    html: '<div style="font-family:Segoe UI,Arial,sans-serif;color:#14171C;max-width:680px"><div style="height:5px;border-radius:3px;background:#00A0E7;margin-bottom:16px"></div><h2 style="font-size:20px;margin:0 0 4px">Documentos da equipe em ' + dia + '</h2><div style="color:#5C6577;font-size:14px;margin-bottom:14px">Vencidos e o que vence nos próximos ' + DIAS_AVISO + ' dias, por cliente. Ao renovar, troque a data no app e o item some daqui.</div>' +
      '<table cellpadding="0" cellspacing="6" style="width:100%;border-collapse:separate"><tr>' + num(n.vencido, "vencidos", "#AD1F27", "#FDF2F3") + num(n.vencendo, "vencem em " + DIAS_AVISO + " dias", "#8A5A00", "#FCF2E3") + num(n.ok, "em dia", "#117E52", "#E4FBF2") + "</tr></table>" + partes +
      '<p style="margin:26px 0 0"><a href="' + esc(url) + '" style="display:inline-block;background:#0071A3;color:#fff;text-decoration:none;font-weight:600;padding:11px 18px;border-radius:10px;font-size:14px">Abrir Documentos da equipe</a></p><p style="color:#5C6577;font-size:12px;margin-top:18px">Enviado sozinho pelo computador do escritório, de segunda a sexta. Uso interno da HS: contém dados pessoais, não encaminhe para fora.</p></div>' };
}
