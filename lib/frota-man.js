// HS Gestão · Frota, parte 3: gravar, completar, editar e validar manutenções (escritório e Campo) e pedir a leitura da nota ao robô do PC.
// Contrato em frota-arquitetura.md §6–§8. Regras: a IA só sugere (nada é gravado sem clique); manutenção do Campo entra como "enviada"
// e só vai para a planilha depois de validada [F-4]; manutenção da planilha (MAN-AAAA-P#####) não se edita no app.
import { txt, num, agora } from "./aut.js";
import { garantir as garantirIA } from "./ia-fila.js";
import { lerManut, acharGemeos, proximoNumeroMan, conferirArquivo, gravarArquivo, cnpjOk, ITENS_PLANO } from "./frota.js";
import { garantirFrota, carregarFrota, semInternos, stmtEvento, normFrota, hojeBR, difDias, dataIso, diferencas, situacaoValidade, nivelDocVencido } from "./frota-base.js";
import { consumoDoBanco } from "./frota-consumo.js";

export const MAX_ARQS_MAN = 3;
export const SITUACOES_MAN = ["enviada", "lancada", "validada"];
export const MAX_FILA = 40;                  // mesmo teto da fila de IA: acima disso a manutenção é gravada sem o pedido de leitura
export const CAMPO_POR_HORA = 20;            // envios do app de campo da frota por colaborador (ou aparelho) por hora
const CAMPOS_EDIT = ["data", "km", "horimetro", "tipo", "item", "servico", "oficina", "nf", "cnpj", "doc_tipo", "materiais", "servicos",
  "valor_pecas", "valor_servico", "valor_total", "obs", "obra", "itens_plano", "os_numero", "pedido"];

export function ehPlanilha(numero) { return /^MAN-\d{4}-P/i.test(String(numero || "")); }
export function textoVeiculo(v) { return [v.frota, v.placa, v.modelo].filter(Boolean).join(" "); }
function lista(v, max, tam) {
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = v ? [v] : []; } }
  return (Array.isArray(v) ? v : []).map(function (x) { return txt(x, tam || 80); }).filter(Boolean).slice(0, max || 20);
}
function chaveNova() { const b = new Uint8Array(12); crypto.getRandomValues(b); return Array.from(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }

export async function veiculoDe(db, frota) {
  const f = normFrota(frota);
  return f ? await db.prepare("SELECT * FROM frota_veiculos WHERE frota = ?1").bind(f).first() : null;
}

// ficha resumida para a tela de 5 passos e para o Campo (sem valores) [F-2]
export async function resumoVeiculo(db, frota, opc) {
  opc = opc || {};
  const r = await carregarFrota(db, { frota: normFrota(frota) });
  const v = r.veiculos[0];
  if (!v) return null;
  const out = semInternos(v);
  delete out.custo_periodo;
  out.preventiva = v._prev.map(function (p) { return { item: p.item, situacao: p.situacao, motivo: p.motivo, ultima: p.ultima ? { numero: p.ultima.numero, data: p.ultima.data, km: p.ultima.km, horimetro: p.ultima.horimetro, oficina: p.ultima.oficina } : null }; });
  out.documentos = v._docs.map(function (d) { return { id: d.id, documento: d.documento, vencimento: d.vencimento, situacao: situacaoValidade(d.vencimento, d.sem_vencimento, r.hoje), nivel: nivelDocVencido(v, d) }; });
  out.pendencias = v._pend.map(function (p) { return { id: p.id, pendencia: p.pendencia, prioridade: p.prioridade, status: p.status, aberta_em: p.aberta_em, os_numero: p.os_numero }; });
  out.os_abertas = v._os;
  if (opc.consumo) out.consumo = await consumoDoBanco(db, v.frota, v._leituras);   // 11/12/2026: km/l dos últimos 90 dias
  if (opc.consumo) {   // 11/12/2026: último abastecimento (Despesas/Jotform via frota_abast), para o painel do Campo
    try { out.ultimo_abast = await db.prepare("SELECT data, posto, combustivel, litros, preco_litro, valor, obra, km, colaborador FROM frota_abast WHERE frota = ?1 AND coalesce(alerta, '') NOT LIKE '%excluida%' ORDER BY data DESC, id DESC LIMIT 1").bind(v.frota).first() || null; }
    catch (e) { out.ultimo_abast = null; }
  }
  if (opc.manut) {
    const L = (await db.prepare("SELECT numero, data, km, horimetro, tipo, item, servico, oficina, situacao, canal, origem FROM frota_manut WHERE excluido = 0 AND frota = ?1 ORDER BY data DESC, numero DESC LIMIT ?2")
      .bind(v.frota, opc.manut).all()).results || [];
    out.manutencoes = L;
  }
  out.hoje = r.hoje;
  return out;
}

// entrada da receita ler_nota_os (HSGestao\ia\receitas\ler_nota_os.json): itens do plano e pendências abertas do veículo
export function entradaNota(v) {
  const itens = (v.preventiva || []).map(function (p) { return p.item; });
  return { frota: v.frota, placa: v.placa || "", itens_plano: itens.length ? itens : ITENS_PLANO,
    pendencias: (v.pendencias || []).map(function (p) { return { n: p.id, texto: p.pendencia }; }), texto: "" };
}

// pedido para o robô do PC criado pelo próprio servidor (o Campo não tem perfil da gestão) — mesmas tabelas de lib/ia-fila.js
export async function criarJob(db, j) {
  await garantirIA(db);
  const pend = await db.prepare("SELECT COUNT(*) AS n FROM ia_fila WHERE status IN ('pendente', 'processando')").first();
  if (pend && pend.n >= MAX_FILA) return { fila_cheia: true };
  const novo = await db.prepare("INSERT INTO ia_fila (receita, entrada_json, anexos, pedido_por, criado_em, status, ref) VALUES (?1, ?2, '[]', ?3, ?4, 'pendente', ?5) RETURNING id")
    .bind(j.receita, JSON.stringify(j.entrada || {}), txt(j.pedido_por, 120) || "app", agora(), txt(j.ref, 40)).first();
  const anexos = [];
  for (const a of (j.arquivos || []).slice(0, MAX_ARQS_MAN)) {
    const r = await db.prepare("INSERT INTO ia_fila_arq (job, nome, tipo, dados, criado_em) VALUES (?1, ?2, ?3, ?4, ?5) RETURNING id")
      .bind(novo.id, a.nome || "arquivo", a.tipo, "data:" + a.tipo + ";base64," + a.b64, agora()).first();
    anexos.push({ id: "u" + r.id, nome: a.nome || "arquivo", tipo: a.tipo });
  }
  if (anexos.length) await db.prepare("UPDATE ia_fila SET anexos = ?2 WHERE id = ?1").bind(novo.id, JSON.stringify(anexos)).run();
  return { id: novo.id };
}
export async function lerJob(db, id) {
  await garantirIA(db);
  const r = await db.prepare("SELECT id, receita, ref, status, resultado_json, erro, resumo, criado_em, feito_em FROM ia_fila WHERE id = ?1").bind(parseInt(id, 10) || 0).first();
  if (!r) return null;
  let res = null; try { res = r.resultado_json ? JSON.parse(r.resultado_json) : null; } catch (e) {}
  const robo = await db.prepare("SELECT valor FROM ia_robo WHERE chave = 'visto_em'").first();
  return { id: r.id, receita: r.receita, ref: r.ref, status: r.status, resultado: res, erro: r.erro, resumo: r.resumo, criado_em: r.criado_em, feito_em: r.feito_em,
    robo_visto_em: robo ? robo.valor : null };
}

// arquivos do envio: [{nome, dados:"data:...;base64,..."}] -> lista conferida (até 3)
export function lerArquivos(env, L) {
  const out = [];
  for (const a of (Array.isArray(L) ? L : []).slice(0, MAX_ARQS_MAN)) {
    const c = conferirArquivo(env, a);
    if (!c.ok) return { erro: c.msg };
    if (c.arq) out.push(c.arq);
  }
  return { arqs: out };
}

// pontos em dúvida no resultado da leitura (a tela pinta de amarelo; nada é preenchido por suposição)
export function duvidasLeitura(res, v, hoje) {
  const d = [];
  if (!res || typeof res !== "object") return d;
  hoje = hoje || hojeBR();
  ["data", "oficina", "nf", "valor_total"].forEach(function (k) { if (res[k] == null || res[k] === "" || res[k] === 0) d.push(k); });
  if (!(Number(res.km) > 0)) d.push("km");
  const cn = String(res.cnpj || "").replace(/\D/g, "");
  if (!cn || !cnpjOk(cn)) d.push("cnpj");
  const pl = String(res.placa || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!pl || (v && v.placa && pl !== String(v.placa).toUpperCase().replace(/[^A-Z0-9]/g, ""))) d.push("placa");
  const soma = (Array.isArray(res.pecas) ? res.pecas : []).concat(Array.isArray(res.servicos) ? res.servicos : []).reduce(function (s, x) { return s + (Number(x && x.valor) || 0); }, 0);
  if (Number(res.valor_total) > 0 && soma > 0 && Math.abs(soma - Number(res.valor_total)) > 0.05 && d.indexOf("valor_total") < 0) d.push("valor_total");
  const dt = dataIso(res.data);
  if (dt && (dt > hoje || difDias(dt, hoje) > 90) && d.indexOf("data") < 0) d.push("data");
  return d;
}

// ---------- gravar ----------
async function inserir(db, m, x) {
  const ano = Number(String(m.data).slice(0, 4)) || Number(hojeBR().slice(0, 4));
  for (let t = 0; t < 4; t++) {
    const n = await proximoNumeroMan(db, ano);
    try {
      await db.prepare("INSERT INTO frota_manut (numero, criado_em, criado_por, data, veiculo, frota, placa, km, tipo, item, servico, oficina, nf, valor_pecas, valor_servico, valor_total, obs, cnpj, doc_tipo, materiais, servicos, pedido, origem, ligado_a, " +
        "obra, horimetro, os_numero, itens_plano, situacao, canal, ia_job, duvidas, atualizado_em, atualizado_por) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, 'app', ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?2, ?3)")
        .bind(n, x.quando, x.quem, m.data, m.veiculo, m.frota, m.placa, m.km, m.tipo, m.item, m.servico, m.oficina, m.nf, m.valor_pecas, m.valor_servico, m.valor_total, m.obs,
          m.cnpj, m.doc_tipo, m.materiais, m.servicos, m.pedido, x.ligado || null,
          x.obra || null, x.horimetro == null ? null : x.horimetro, x.os_numero || null, x.itens_plano && x.itens_plano.length ? JSON.stringify(x.itens_plano) : null,
          x.situacao, x.canal, x.ia_job || null, x.duvidas && x.duvidas.length ? JSON.stringify(x.duvidas) : null).run();
      return n;
    } catch (e) { if (!/UNIQUE|constraint/i.test(String(e && e.message))) throw e; }
  }
  return null;
}
async function anexar(env, numero, arqs, quem) {
  const ids = [];
  for (const a of arqs) { const id = await gravarArquivo(env, "MAN:" + numero, a); if (id) ids.push(id); }
  if (ids.length && quem) await env.DB.prepare("UPDATE frota_arquivos SET criado_por = ?1 WHERE id IN (" + ids.join(",") + ")").bind(quem).run().catch(function () {});
  return ids;
}
function extras(d, v) {
  return { obra: txt(d.obra, 20) || (v && v.obra) || null, horimetro: num(d.horimetro), os_numero: txt(d.os_numero, 30), itens_plano: lista(d.itens_plano) };
}

// rascunho: a foto já fica salva (com o pedido de leitura) antes de a pessoa completar; o Campo pode fechar o app sem perder nada
export async function criarRascunho(env, o) {
  const db = env.DB; await garantirFrota(db);
  const v = await veiculoDe(db, o.frota);
  if (!v) return { status: 400, erro: "veiculo", msg: "Veículo não encontrado no cadastro." };
  const la = lerArquivos(env, o.arquivos);
  if (la.erro) return { status: 400, erro: "arquivo", msg: la.erro };
  if (!la.arqs.length) return { status: 400, erro: "arquivo", msg: "Tire a foto da nota (ou escolha o arquivo) antes de enviar." };
  const quando = agora(), chave = o.canal === "campo" ? chaveNova() : null;
  const m = { data: hojeBR(), veiculo: textoVeiculo(v), frota: v.frota, placa: v.placa || null, km: null, tipo: null, item: null, servico: null, oficina: null, nf: null,
    valor_pecas: null, valor_servico: null, valor_total: null, obs: null, cnpj: null, doc_tipo: null, materiais: null, servicos: null, pedido: null };
  const numero = await inserir(db, m, { quando: quando, quem: o.quem, situacao: "enviada", canal: o.canal, obra: v.obra, itens_plano: lista(o.itens_plano), os_numero: txt(o.os_numero, 30) });
  if (!numero) return { status: 503, erro: "numero_ocupado", msg: "Tente enviar de novo." };
  const ids = await anexar(env, numero, la.arqs, o.quem);
  const rv = await resumoVeiculo(db, v.frota);
  const job = await criarJob(db, { receita: "ler_nota_os", ref: numero, entrada: entradaNota(rv || v), arquivos: la.arqs, pedido_por: o.pedido_por || o.quem });
  const ops = [stmtEvento(db, { quando: quando, quem: o.quem, canal: o.canal, ent: "man", ref: numero, frota: v.frota, acao: "criar",
    detalhe: { situacao: "enviada", rascunho: true, arquivos: ids.length, chave: chave, job: job.id || null } })];
  if (job.id) ops.push(db.prepare("UPDATE frota_manut SET ia_job = ?2 WHERE numero = ?1").bind(numero, job.id));
  await db.batch(ops);
  return { ok: true, numero: numero, chave: chave, job: job.id || null, fila_cheia: !!job.fila_cheia, arquivos: ids.length,
    aviso: ids.length < la.arqs.length ? "Parte das fotos não foi salva: o espaço grátis do app está cheio. Avise o escritório." : null };
}

// manutenção completa de uma vez (escritório "Prefiro digitar" ou Campo sem foto)
export async function criarCompleta(env, d, o) {
  const db = env.DB; await garantirFrota(db);
  const v = await veiculoDe(db, d.frota);
  if (!v) return { status: 400, erro: "veiculo", msg: "Escolha o veículo." };
  const l = lerManut(Object.assign({}, d, { veiculo: textoVeiculo(v) }));
  if (l.erro) return { status: 400, erro: "dados", msg: l.erro };
  const la = lerArquivos(env, d.arquivos);
  if (la.erro) return { status: 400, erro: "arquivo", msg: la.erro };
  const g = await gemeo(db, l.m, null, d.ligar_a);
  if (g.erro) return g;
  const x = extras(d, v), quando = agora(), situacao = o.canal === "campo" ? "enviada" : "lancada";
  const numero = await inserir(db, l.m, Object.assign(x, { quando: quando, quem: o.quem, situacao: situacao, canal: o.canal, ligado: g.ligado }));
  if (!numero) return { status: 503, erro: "numero_ocupado", msg: "Tente salvar de novo." };
  const ids = await anexar(env, numero, la.arqs, o.quem);
  await stmtEvento(db, { quando: quando, quem: o.quem, canal: o.canal, ent: "man", ref: numero, frota: v.frota, acao: "criar", detalhe: { situacao: situacao, arquivos: ids.length, ligado_a: g.ligado || undefined } }).run();
  return { ok: true, numero: numero, situacao: situacao, arquivos: ids.length };
}

async function gemeo(db, m, numero, ligarA) {
  if (ligarA) {
    const g = await db.prepare("SELECT numero FROM frota_manut WHERE numero = ?1 AND excluido = 0").bind(String(ligarA).slice(0, 30)).first();
    if (!g || g.numero === numero) return { status: 400, erro: "gemeo_invalido", msg: "A manutenção indicada para ligar não foi encontrada." };
    return { ligado: g.numero };
  }
  const gs = (await acharGemeos(db, m)).filter(function (x) { return x.numero !== numero; });
  if (gs.length) return { status: 409, erro: "gemeo", gemeos: gs, msg: "Já existe lançamento parecido: " + gs.map(function (x) { return x.numero; }).join(", ") + " (mesmo veículo, data próxima e mesma NF ou mesmo valor)." };
  return {};
}

// completar (Campo, rascunho próprio) · editar (escritório, só manutenção do app) · validar (escritório, manutenção "enviada")
export async function editarManut(env, numero, d, o) {
  const db = env.DB; await garantirFrota(db);
  const a = await db.prepare("SELECT * FROM frota_manut WHERE numero = ?1 AND excluido = 0").bind(String(numero || "").slice(0, 30)).first();
  if (!a) return { status: 404, erro: "nao_encontrada", msg: "Manutenção não encontrada." };
  if (ehPlanilha(a.numero) || a.origem === "planilha") return { status: 409, erro: "planilha", msg: "Esta manutenção veio da planilha: corrija na planilha (aba OficinaFrota)." };
  const sit = a.situacao || "lancada";
  if (o.modo === "completar") {
    if (a.canal !== "campo" || sit !== "enviada") return { status: 409, erro: "ja_validada", msg: "Esta manutenção já foi conferida pelo escritório." };
    const ev = await db.prepare("SELECT detalhe FROM frota_eventos WHERE ent = 'man' AND ref = ?1 AND acao = 'criar' ORDER BY id LIMIT 1").bind(a.numero).first();
    let ch = null; try { ch = JSON.parse((ev && ev.detalhe) || "{}").chave; } catch (e) {}
    if (!ch || ch !== String(d.chave || "")) return { status: 403, erro: "chave", msg: "Só o aparelho que enviou a foto pode completar esta manutenção." };
    if (difDias(String(a.criado_em).slice(0, 10), hojeBR()) > 2) return { status: 409, erro: "prazo", msg: "Passou o prazo para completar pelo celular. O escritório completa." };
  }
  if (o.modo === "validar" && sit !== "enviada") return { status: 409, erro: "situacao", msg: "Esta manutenção não está aguardando validação." };
  const v = await veiculoDe(db, d.frota || a.frota);
  if (!v) return { status: 400, erro: "veiculo", msg: "Escolha o veículo." };
  const l = lerManut(Object.assign({}, d, { veiculo: textoVeiculo(v) }));
  if (l.erro) return { status: 400, erro: "dados", msg: l.erro };
  const la = lerArquivos(env, d.arquivos);
  if (la.erro) return { status: 400, erro: "arquivo", msg: la.erro };
  const g = await gemeo(db, l.m, a.numero, d.ligar_a || a.ligado_a);
  if (g.erro) return g;
  const x = extras(d, v), m = l.m, quando = agora();
  const novo = Object.assign({}, m, { obra: x.obra, horimetro: x.horimetro, os_numero: x.os_numero || a.os_numero || null, itens_plano: x.itens_plano.length ? JSON.stringify(x.itens_plano) : null });
  const dif = diferencas(a, novo, CAMPOS_EDIT.concat(["frota"]));
  let situacao = sit, acao = "editar";
  if (o.modo === "validar") { situacao = "validada"; acao = "validar"; }
  else if (o.modo === "finalizar" && sit === "enviada" && a.canal !== "campo") situacao = "lancada";   // rascunho do próprio escritório
  const duv = Array.isArray(d.duvidas) ? lista(d.duvidas, 20, 30) : null;
  const ops = [db.prepare("UPDATE frota_manut SET data = ?2, veiculo = ?3, frota = ?4, placa = ?5, km = ?6, tipo = ?7, item = ?8, servico = ?9, oficina = ?10, nf = ?11, valor_pecas = ?12, valor_servico = ?13, " +
    "valor_total = ?14, obs = ?15, cnpj = ?16, doc_tipo = ?17, materiais = ?18, servicos = ?19, pedido = ?20, ligado_a = ?21, obra = ?22, horimetro = ?23, os_numero = ?24, itens_plano = ?25, situacao = ?26, " +
    "atualizado_em = ?27, atualizado_por = ?28, duvidas = coalesce(?29, duvidas), validado_por = CASE WHEN ?26 = 'validada' THEN ?28 ELSE validado_por END, validado_em = CASE WHEN ?26 = 'validada' THEN ?27 ELSE validado_em END WHERE numero = ?1")
    .bind(a.numero, m.data, m.veiculo, m.frota, m.placa, m.km, m.tipo, m.item, m.servico, m.oficina, m.nf, m.valor_pecas, m.valor_servico, m.valor_total, m.obs, m.cnpj, m.doc_tipo, m.materiais, m.servicos,
      m.pedido || a.pedido || null, g.ligado || null, novo.obra, novo.horimetro, novo.os_numero, novo.itens_plano, situacao, quando, o.quem, duv && duv.length ? JSON.stringify(duv) : null),
    stmtEvento(db, { quando: quando, quem: o.quem, canal: o.canal, ent: "man", ref: a.numero, frota: v.frota, acao: acao, detalhe: Object.assign({}, dif, situacao !== sit ? { situacao: [sit, situacao] } : {}) })];
  await db.batch(ops);
  const ids = la.arqs.length ? await anexar(env, a.numero, la.arqs, o.quem) : [];
  return { ok: true, numero: a.numero, situacao: situacao, mudou: Object.keys(dif), arquivos: ids.length };
}

// exclusão sempre lógica, com motivo; Campo não exclui
export async function excluirManut(db, numero, motivo, quem) {
  const a = await db.prepare("SELECT numero, frota, origem FROM frota_manut WHERE numero = ?1 AND excluido = 0").bind(String(numero || "")).first();
  if (!a) return { status: 404, erro: "nao_encontrada", msg: "Lançamento não encontrado." };
  const q = agora();
  await db.batch([
    db.prepare("UPDATE frota_manut SET excluido = 1, excluido_por = ?2, excluido_em = ?3 WHERE numero = ?1").bind(a.numero, quem, q),
    stmtEvento(db, { quando: q, quem: quem, ent: "man", ref: a.numero, frota: a.frota, acao: "excluir", detalhe: { motivo: txt(motivo, 300) } })
  ]);
  return { ok: true };
}
