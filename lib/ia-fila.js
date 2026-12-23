// HS Gestão · Fila de IA. O Claude (plano Pro) roda só no PC do escritório; os botões ✨ do app criam um "job" aqui
// e o robô do PC (HSGestao\ia\fila.mjs) busca, processa e devolve o resultado. Nada é enviado sozinho: a tela só mostra o resultado e oferece "usar".
// Tabelas no D1 (criadas sozinhas na 1ª chamada, como lib/compras.js):
//   ia_fila     um job por pedido (receita, entrada, anexos, status pendente|processando|feito|erro|cancelado, resultado...)
//   ia_fila_arq arquivos (foto/PDF) enviados pela tela junto com o job (apagados quando o job termina com sucesso, ou depois de 3 dias)
//   ia_robo     "visto por último" do robô do PC (a tela avisa quando o computador do escritório está sem contato)
// Duas portas (mesma lógica):
//   /api/gestao/ia-fila               tela (login do Cloudflare Access): criar, listar/ver, cancelar, repetir, dispensar
//   /api/fotos/ia-fila e ia-anexo     robô do PC (X-HS-Token = RDO_TOKEN, como as macros): listar pendentes, pegar, resultado, erro, arquivos
// Id de anexo (o que o robô usa em ia-anexo): "u<n>" = arquivo enviado pela tela (ia_fila_arq) · "c<n>" = anexo da requisição (compras_anexos).
import { resp, origemOk, txt, agora } from "./aut.js";
import { semPerfil } from "./acessos.js";
import { garantir as garantirCompras, evento } from "./compras.js";
import { b64ParaBytes, tokenOk } from "./rdo.js";

// perfil da gestão exigido para PEDIR a receita (lib/acessos.js); o modelo de cada receita é decidido pelo robô (tabela na planilha)
export const RECEITAS = {
  ler_documento:        { titulo: "Ler orçamento", perfil: "compras" },
  avaliar_orcamento:    { titulo: "Avaliar orçamento", perfil: "compras" },
  buscar_fornecedores:  { titulo: "Buscar fornecedores", perfil: "compras" },
  escrever_mensagem:    { titulo: "Escrever mensagem", perfil: "compras" },
  cadastrar_material:   { titulo: "Cadastrar material", perfil: "compras" },
  cadastrar_fornecedor: { titulo: "Cadastrar fornecedor", perfil: "compras" },
  ler_nota_os:          { titulo: "Ler nota ou OS da oficina", perfil: "frota" },
  ler_doc_veiculo:      { titulo: "Ler documento do veículo", perfil: "frota" },
  resumir:              { titulo: "Resumir", perfil: "obras" },
  triagem_checklist:    { titulo: "Triagem do checklist", perfil: "obras" },
  classificar_nota:     { titulo: "Classificar nota", perfil: "despesas" },
  dossie_frota:         { titulo: "Pacote do dossiê no servidor", perfil: "frota" },   // Frota parte PC (10/12): sem IA; o robô do PC gera o PDF e salva no servidor
  relatorio_cintas:     { titulo: "Relatório de materiais de içamento (PDF no servidor)", perfil: "frota" },   // 21/12: relatório gerencial das cintas (robô: HSGestao\ia\cintas.mjs)
  ler_docs_equipe:      { titulo: "Ler documentos da equipe", perfil: "pessoas", planilha: true }   // 23/12: planilha, foto ou PDF com as validades (gestao/equipe)
};
export const STATUS_IA = ["pendente", "processando", "feito", "erro", "cancelado"];
const MAX_ENTRADA = 80000, MAX_RESULTADO = 300000, MAX_ARQ = 1400000, MAX_ARQS = 3, MAX_PENDENTES = 40;
const TRAVADO_MIN = 15, TENTATIVAS = 3, GUARDAR_ARQ_DIAS = 3, GUARDAR_JOB_DIAS = 90;

const SQL = [
  "CREATE TABLE IF NOT EXISTS ia_fila (id INTEGER PRIMARY KEY AUTOINCREMENT, receita TEXT NOT NULL, entrada_json TEXT, anexos TEXT, pedido_por TEXT, criado_em TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pendente', resultado_json TEXT, erro TEXT, modelo TEXT, pego_em TEXT, feito_em TEXT, ref TEXT, tentativas INTEGER NOT NULL DEFAULT 0, dispensado INTEGER NOT NULL DEFAULT 0, resumo TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_ia_fila_status ON ia_fila(status, id)",
  "CREATE INDEX IF NOT EXISTS ix_ia_fila_ref ON ia_fila(ref)",
  "CREATE TABLE IF NOT EXISTS ia_fila_arq (id INTEGER PRIMARY KEY AUTOINCREMENT, job INTEGER NOT NULL, nome TEXT, tipo TEXT, dados TEXT, criado_em TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_ia_fila_arq ON ia_fila_arq(job)",
  "CREATE TABLE IF NOT EXISTS ia_robo (chave TEXT PRIMARY KEY, valor TEXT)"
];
let pronto = false;
export async function garantir(db) {
  if (pronto) return;
  await db.batch(SQL.map(function (s) { return db.prepare(s); }));
  pronto = true;
}

function json(s, padrao) { try { const v = JSON.parse(s); return v == null ? padrao : v; } catch (e) { return padrao; } }
function antes(min) { return new Date(Date.now() - min * 60000).toISOString(); }

function linha(r) {
  const o = { id: r.id, receita: r.receita, titulo: (RECEITAS[r.receita] || {}).titulo || r.receita, ref: r.ref, status: r.status, pedido_por: r.pedido_por,
    criado_em: r.criado_em, pego_em: r.pego_em, feito_em: r.feito_em, modelo: r.modelo, resumo: r.resumo, erro: r.erro, tentativas: r.tentativas,
    anexos: json(r.anexos, []), entrada: json(r.entrada_json, {}), entrada_json: r.entrada_json };
  if (r.resultado_json) o.resultado = json(r.resultado_json, null);
  return o;
}
async function robo(db) {
  const rs = (await db.prepare("SELECT chave, valor FROM ia_robo").all()).results || [], o = {};
  rs.forEach(function (x) { o[x.chave] = x.valor; });
  return { visto_em: o.visto_em || null, info: o.info || null, visto_guardiao: o.visto_guardiao || null };
}
async function tocarRobo(db, info) {
  const ops = [db.prepare("INSERT INTO ia_robo (chave, valor) VALUES ('visto_em', ?1) ON CONFLICT(chave) DO UPDATE SET valor = ?1").bind(agora())];
  if (info) ops.push(db.prepare("INSERT INTO ia_robo (chave, valor) VALUES ('info', ?1) ON CONFLICT(chave) DO UPDATE SET valor = ?1").bind(txt(info, 200)));
  await db.batch(ops);
}

// job que o PC pegou e nunca devolveu (PC desligou no meio): volta para a fila; depois de 3 tentativas vira erro
async function recuperarTravados(db) {
  const lim = antes(TRAVADO_MIN);
  await db.batch([
    db.prepare("UPDATE ia_fila SET status = 'pendente' WHERE status = 'processando' AND pego_em < ?1 AND tentativas < ?2").bind(lim, TENTATIVAS),
    db.prepare("UPDATE ia_fila SET status = 'erro', feito_em = ?3, erro = 'O computador do escritório pegou o pedido mas não devolveu a resposta (tentou " + TENTATIVAS + " vezes).' WHERE status = 'processando' AND pego_em < ?1 AND tentativas >= ?2").bind(lim, TENTATIVAS, agora())
  ]);
}
// arquivos de jobs encerrados há mais de 3 dias e jobs com mais de 90 dias
async function limpar(db) {
  await db.batch([
    db.prepare("DELETE FROM ia_fila_arq WHERE job IN (SELECT id FROM ia_fila WHERE status IN ('feito', 'erro', 'cancelado') AND coalesce(feito_em, criado_em) < ?1)").bind(antes(GUARDAR_ARQ_DIAS * 1440)),
    db.prepare("DELETE FROM ia_fila_arq WHERE job NOT IN (SELECT id FROM ia_fila)"),
    db.prepare("DELETE FROM ia_fila WHERE status IN ('feito', 'erro', 'cancelado') AND coalesce(feito_em, criado_em) < ?1").bind(antes(GUARDAR_JOB_DIAS * 1440))
  ]);
}
// anotação no histórico da requisição (a aba Registro da planilha importa compras_eventos)
function eventoRef(db, ref, quem, obs) { return /^REQ-/.test(String(ref || "")) ? evento(db, ref, quem, null, null, obs).run().catch(function () {}) : null; }

// ---------- tela (Access) ----------
export async function rotaGestao({ request, env, data }) {
  if (!env || !env.DB) return resp({ ok: false, erro: "banco_nao_configurado", msg: "O banco D1 (DB) ainda não foi ligado a este site." }, 503);
  const db = env.DB, quem = (data && data.quem) || "gestao", perfis = (data && data.perfis) || [];
  await garantir(db);
  if (request.method === "GET") {
    const q = new URL(request.url).searchParams, id = parseInt(q.get("id") || "", 10);
    await recuperarTravados(db);
    if (id) {
      const r = await db.prepare("SELECT * FROM ia_fila WHERE id = ?1").bind(id).first();
      return r ? resp({ ok: true, job: linha(r), robo: await robo(db) }) : resp({ ok: false, erro: "nao_encontrado", msg: "Pedido não encontrado." }, 404);
    }
    const w = [], b = [];
    if (q.get("ref")) { w.push("ref = ?" + (b.length + 1)); b.push(txt(q.get("ref"), 40)); }
    if (q.get("receita")) { w.push("receita = ?" + (b.length + 1)); b.push(txt(q.get("receita"), 40)); }
    if (q.get("status") && STATUS_IA.includes(q.get("status"))) { w.push("status = ?" + (b.length + 1)); b.push(q.get("status")); }
    if (q.get("dispensados") !== "1") w.push("dispensado = 0");
    const lim = Math.min(60, Math.max(1, parseInt(q.get("limite") || "20", 10) || 20));
    const rs = (await db.prepare("SELECT * FROM ia_fila" + (w.length ? " WHERE " + w.join(" AND ") : "") + " ORDER BY id DESC LIMIT " + lim).bind(...b).all()).results || [];
    const pend = await db.prepare("SELECT COUNT(*) AS n FROM ia_fila WHERE status IN ('pendente', 'processando')").first();
    return resp({ ok: true, quem: quem, jobs: rs.map(linha), na_fila: (pend && pend.n) || 0, robo: await robo(db) });
  }
  if (request.method !== "POST") return resp({ ok: false, erro: "metodo" }, 405);
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  let d;
  try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const acao = String(d.acao || "criar");

  if (acao === "criar") return criar(db, d, quem, perfis);

  const j = await db.prepare("SELECT * FROM ia_fila WHERE id = ?1").bind(parseInt(d.id, 10) || 0).first();
  if (!j) return resp({ ok: false, erro: "nao_encontrado", msg: "Pedido não encontrado." }, 404);
  const rec = RECEITAS[j.receita];
  if (rec && !perfis.includes(rec.perfil)) return semPerfil(quem, rec.perfil);
  if (acao === "cancelar") {
    if (!["pendente", "processando"].includes(j.status)) return resp({ ok: false, erro: "status", msg: "Este pedido já terminou." }, 409);
    await db.prepare("UPDATE ia_fila SET status = 'cancelado', feito_em = ?2 WHERE id = ?1").bind(j.id, agora()).run();
    return resp({ ok: true });
  }
  if (acao === "dispensar") {
    if (["pendente", "processando"].includes(j.status)) return resp({ ok: false, erro: "status", msg: "Cancele o pedido antes de tirá-lo da lista." }, 409);
    await db.prepare("UPDATE ia_fila SET dispensado = 1 WHERE id = ?1").bind(j.id).run();
    return resp({ ok: true });
  }
  if (acao === "repetir") {   // refaz um pedido que deu erro ou foi cancelado (copia a entrada e os arquivos)
    if (!["erro", "cancelado"].includes(j.status)) return resp({ ok: false, erro: "status", msg: "Só dá para repetir pedido com erro ou cancelado." }, 409);
    const arqs = (await db.prepare("SELECT id, nome, tipo, dados FROM ia_fila_arq WHERE job = ?1 ORDER BY id").bind(j.id).all()).results || [];
    const antigos = json(j.anexos, []), ups = antigos.filter(function (a) { return /^u/.test(a.id); });
    if (ups.length && arqs.length < ups.length) return resp({ ok: false, erro: "sem_arquivo", msg: "O arquivo enviado já foi apagado do servidor. Envie de novo." }, 410);
    const novo = await db.prepare("INSERT INTO ia_fila (receita, entrada_json, anexos, pedido_por, criado_em, status, ref) VALUES (?1, ?2, '[]', ?3, ?4, 'pendente', ?5) RETURNING id").bind(j.receita, j.entrada_json, quem, agora(), j.ref).first();
    const anexos = [];
    for (const a of antigos) {
      if (/^u/.test(a.id)) {
        const o = arqs.filter(function (x) { return "u" + x.id === a.id; })[0]; if (!o) continue;
        const r = await db.prepare("INSERT INTO ia_fila_arq (job, nome, tipo, dados, criado_em) VALUES (?1, ?2, ?3, ?4, ?5) RETURNING id").bind(novo.id, o.nome, o.tipo, o.dados, agora()).first();
        anexos.push({ id: "u" + r.id, nome: o.nome, tipo: o.tipo });
      } else anexos.push(a);
    }
    await db.prepare("UPDATE ia_fila SET anexos = ?2 WHERE id = ?1").bind(novo.id, JSON.stringify(anexos)).run();
    return resp({ ok: true, id: novo.id });
  }
  return resp({ ok: false, erro: "acao_invalida" }, 400);
}

async function criar(db, d, quem, perfis) {
  const receita = String(d.receita || ""), rec = RECEITAS[receita];
  if (!rec) return resp({ ok: false, erro: "receita_invalida", msg: "Receita desconhecida." }, 400);
  if (!perfis.includes(rec.perfil)) return semPerfil(quem, rec.perfil);
  const ref = txt(d.ref, 40), entrada = d.entrada && typeof d.entrada === "object" ? d.entrada : {};
  const eJson = JSON.stringify(entrada);
  if (eJson.length > MAX_ENTRADA) return resp({ ok: false, erro: "entrada_grande", msg: "Pedido grande demais." }, 413);
  const ups = Array.isArray(d.arquivos) ? d.arquivos.slice(0, MAX_ARQS) : [], refs = Array.isArray(d.anexos) ? d.anexos.slice(0, MAX_ARQS) : [];
  for (const u of ups) {
    const m = u && typeof u.dados === "string" ? /^data:(image\/(jpeg|png|webp)|application\/pdf|application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|text\/csv);base64,[A-Za-z0-9+/=]+$/.exec(u.dados) : null;
    if (!m || (!rec.planilha && /sheet$|csv$/.test(m[1]))) return resp({ ok: false, erro: "arquivo_invalido", msg: "O arquivo precisa ser foto (JPG/PNG) ou PDF" + (rec.planilha ? " ou planilha (.xlsx ou .csv)." : ".") }, 400);
    if (u.dados.length > MAX_ARQ) return resp({ ok: false, erro: "arquivo_grande", msg: "Arquivo grande demais (máx. ~1 MB). Mande uma foto menor ou um PDF menor." }, 400);
    u._tipo = m[1];
  }
  const anexos = [];
  if (refs.length) {
    await garantirCompras(db);
    for (const a of refs) {
      if (!a || a.fonte !== "compras_anexo") return resp({ ok: false, erro: "anexo_invalido" }, 400);
      const x = await db.prepare("SELECT id, nome, tipo, (dados IS NOT NULL) AS tem FROM compras_anexos WHERE id = ?1 AND numero = ?2").bind(parseInt(a.id, 10) || 0, ref || "").first();
      if (!x) return resp({ ok: false, erro: "anexo_invalido", msg: "Esse anexo não é desta requisição." }, 400);
      if (!x.tem) return resp({ ok: false, erro: "anexo_arquivado", msg: "Esse anexo já foi levado ao servidor da empresa e não está mais no app." }, 410);
      anexos.push({ id: "c" + x.id, nome: x.nome, tipo: x.tipo });
    }
  }
  // clique duplo / mesma pergunta ainda na fila: devolve o pedido que já existe
  const igual = await db.prepare("SELECT id FROM ia_fila WHERE receita = ?1 AND coalesce(ref, '') = ?2 AND entrada_json = ?3 AND status IN ('pendente', 'processando') AND pedido_por = ?4 ORDER BY id DESC LIMIT 1").bind(receita, ref || "", eJson, quem).first();
  if (igual && !ups.length && !refs.length) return resp({ ok: true, id: igual.id, repetido: true });
  const pend = await db.prepare("SELECT COUNT(*) AS n FROM ia_fila WHERE status IN ('pendente', 'processando')").first();
  if (pend && pend.n >= MAX_PENDENTES) return resp({ ok: false, erro: "fila_cheia", msg: "A fila do Claude está cheia (" + pend.n + " pedidos). Espere o computador do escritório responder." }, 429);
  await limpar(db).catch(function () {});
  const novo = await db.prepare("INSERT INTO ia_fila (receita, entrada_json, anexos, pedido_por, criado_em, status, ref) VALUES (?1, ?2, '[]', ?3, ?4, 'pendente', ?5) RETURNING id").bind(receita, eJson, quem, agora(), ref).first();
  for (const u of ups) {
    const r = await db.prepare("INSERT INTO ia_fila_arq (job, nome, tipo, dados, criado_em) VALUES (?1, ?2, ?3, ?4, ?5) RETURNING id").bind(novo.id, txt(u.nome, 120) || "arquivo", u._tipo, u.dados, agora()).first();
    anexos.push({ id: "u" + r.id, nome: txt(u.nome, 120) || "arquivo", tipo: u._tipo });
  }
  if (anexos.length) await db.prepare("UPDATE ia_fila SET anexos = ?2 WHERE id = ?1").bind(novo.id, JSON.stringify(anexos)).run();
  if (/^REQ-/.test(ref || "")) { await garantirCompras(db); await eventoRef(db, ref, quem, "✨ pediu ao Claude: " + rec.titulo.toLowerCase() + " (fila nº " + novo.id + ")"); }
  return resp({ ok: true, id: novo.id });
}

// ---------- robô do PC (X-HS-Token) ----------
function conferirRobo(env, request) {
  if (!env || !env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (!env.DB) return resp({ ok: false, erro: "banco_nao_configurado" }, 503);
  return null;
}
export async function rotaRobo({ request, env }) {
  const negado = conferirRobo(env, request);
  if (negado) return negado;
  const db = env.DB;
  await garantir(db);
  if (request.method === "GET") {
    const q = new URL(request.url).searchParams, id = parseInt(q.get("id") || "", 10);
    if (id) {
      const r = await db.prepare("SELECT * FROM ia_fila WHERE id = ?1").bind(id).first();
      return r ? resp({ ok: true, job: linha(r) }) : resp({ ok: false, erro: "nao_encontrado" }, 404);
    }
    // ?so=<receita>: passada do Guardião (planilha fechada), que atende só essa receita; não conta como o robô completo em contato
    const so = RECEITAS[q.get("so")] ? q.get("so") : null;
    if (so) await db.prepare("INSERT INTO ia_robo (chave, valor) VALUES ('visto_guardiao', ?1) ON CONFLICT(chave) DO UPDATE SET valor = ?1").bind(agora()).run();
    else await tocarRobo(db, q.get("v"));
    await recuperarTravados(db);
    const st = STATUS_IA.includes(q.get("status")) ? q.get("status") : "pendente", lim = Math.min(50, Math.max(1, parseInt(q.get("limite") || "20", 10) || 20));
    const rs = (await db.prepare("SELECT * FROM ia_fila WHERE status = ?1 AND (?2 IS NULL OR receita = ?2) ORDER BY id LIMIT " + lim).bind(st, so).all()).results || [];
    return resp({ ok: true, jobs: rs.map(linha) });
  }
  if (request.method !== "POST") return resp({ ok: false, erro: "metodo" }, 405);
  let d;
  try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const acao = String(d.acao || "");
  if (acao === "ping") { await tocarRobo(db, d.info); return resp({ ok: true }); }
  if (acao === "pegar") {
    if (!d.so) await tocarRobo(db, d.info);
    await recuperarTravados(db);
    for (let t = 0; t < 3; t++) {
      let id = parseInt(d.id, 10) || 0;
      if (!id) { const p = await db.prepare("SELECT id FROM ia_fila WHERE status = 'pendente' ORDER BY id LIMIT 1").first(); if (!p) return resp({ ok: true, job: null }); id = p.id; }
      const u = await db.prepare("UPDATE ia_fila SET status = 'processando', pego_em = ?2, tentativas = tentativas + 1 WHERE id = ?1 AND status = 'pendente'").bind(id, agora()).run();
      if (u.meta && u.meta.changes) return resp({ ok: true, job: linha(await db.prepare("SELECT * FROM ia_fila WHERE id = ?1").bind(id).first()) });
      if (d.id) return resp({ ok: false, erro: "indisponivel", msg: "O pedido já foi pego, terminou ou foi cancelado." }, 409);
    }
    return resp({ ok: true, job: null });
  }
  const j = await db.prepare("SELECT * FROM ia_fila WHERE id = ?1").bind(parseInt(d.id, 10) || 0).first();
  if (!j) return resp({ ok: false, erro: "nao_encontrado" }, 404);
  if (j.status === "cancelado" || j.status === "feito") return resp({ ok: true, ignorado: j.status });   // o escritório cancelou enquanto o PC trabalhava (ou já respondeu)
  const rec = RECEITAS[j.receita] || { titulo: j.receita };
  if (acao === "resultado") {
    const res = d.resultado;
    if (res == null || typeof res !== "object") return resp({ ok: false, erro: "resultado_invalido", msg: "resultado precisa ser um objeto ou lista JSON." }, 400);
    const s = JSON.stringify(res);
    if (s.length > MAX_RESULTADO) return resp({ ok: false, erro: "resultado_grande", msg: "Resultado grande demais (máx. ~300 KB)." }, 413);
    const resumo = txt(d.resumo, 300) || txt(res.resumo, 300);
    await db.batch([
      db.prepare("UPDATE ia_fila SET status = 'feito', resultado_json = ?2, modelo = ?3, resumo = ?4, erro = NULL, feito_em = ?5 WHERE id = ?1").bind(j.id, s, txt(d.modelo, 40), resumo, agora()),
      db.prepare("DELETE FROM ia_fila_arq WHERE job = ?1").bind(j.id)
    ]);
    if (/^REQ-/.test(j.ref || "")) { await garantirCompras(db); await eventoRef(db, j.ref, "Claude" + (d.modelo ? " (" + txt(d.modelo, 40) + ")" : ""), "✨ " + rec.titulo.toLowerCase() + (resumo ? ": " + resumo : " · feito") + " · fila nº " + j.id); }
    return resp({ ok: true });
  }
  if (acao === "erro") {
    const msg = txt(d.msg, 400) || txt(d.erro, 400) || "O Claude não conseguiu fazer este pedido.";
    await db.prepare("UPDATE ia_fila SET status = 'erro', erro = ?2, feito_em = ?3 WHERE id = ?1").bind(j.id, msg, agora()).run();
    if (/^REQ-/.test(j.ref || "")) { await garantirCompras(db); await eventoRef(db, j.ref, "Claude", "✨ " + rec.titulo.toLowerCase() + " não funcionou: " + msg + " · fila nº " + j.id); }
    return resp({ ok: true });
  }
  return resp({ ok: false, erro: "acao_invalida" }, 400);
}

// bytes de um anexo ("u12" = enviado pela tela, "c34" = anexo da requisição); o robô grava na pasta do job e roda a receita
export async function rotaAnexo({ request, env }) {
  const negado = conferirRobo(env, request);
  if (negado) return negado;
  const db = env.DB, id = String(new URL(request.url).searchParams.get("id") || ""), m = /^([uc])(\d+)$/.exec(id);
  if (!m) return resp({ ok: false, erro: "id_invalido" }, 400);
  await garantir(db);
  let tipo = null, dados = null, nome = "arquivo";
  if (m[1] === "u") { const r = await db.prepare("SELECT nome, tipo, dados FROM ia_fila_arq WHERE id = ?1").bind(+m[2]).first(); if (r) { tipo = r.tipo; dados = r.dados; nome = r.nome || nome; } }
  else { await garantirCompras(db); const r = await db.prepare("SELECT nome, tipo, dados FROM compras_anexos WHERE id = ?1").bind(+m[2]).first(); if (r) { tipo = r.tipo; dados = r.dados; nome = r.nome || nome; } }
  if (tipo == null) return resp({ ok: false, erro: "nao_encontrado" }, 404);
  if (!dados) return resp({ ok: false, erro: "arquivo_apagado", msg: "O arquivo não está mais no app." }, 410);
  nome = String(nome).replace(/[^\w.\- ]+/g, "_").slice(0, 80);
  return new Response(b64ParaBytes(String(dados).replace(/^data:[^,]*,/, "")), { headers: { "Content-Type": tipo || "application/octet-stream", "Content-Disposition": 'inline; filename="' + nome + '"', "Cache-Control": "no-store" } });
}
