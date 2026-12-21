// /api/campo/frota — app de campo da Frota (/frota/), sem login, como o RDO e o checklist. Contrato: frota-arquitetura.md §6.2.
// GET  ?lista=1                       -> veículos ativos (sem valores)
// GET  ?f=064                         -> resumo do veículo: status, km, preventiva, documentos (situação), pendências, últimas 5 manutenções SEM valores [F-2]
// GET  ?job=12&numero=MAN-…&chave=…   -> leitura da nota pelo robô do PC (só para o aparelho que enviou a foto)
// GET  ?foto=064                      -> foto do veículo (quando está na nuvem)
// GET  ?elevacao=064                  -> "Materiais de Elevação de Carga": cintas e acessórios de içamento que estão neste caminhão (Munck), com foto, NF, vencimento, condição, última inspeção e conformidades (lib/cintas.js)
// POST { acao:"manutencao", rascunho:true, frota, arquivos:[{nome,dados}], colaborador }  -> grava a foto + pede a leitura; devolve { numero, chave, job }
// POST { acao:"manutencao", frota, data, km, tipo, item, ..., colaborador }                 -> manutenção completa (situação "enviada": o escritório valida) [F-4]
// POST { acao:"completar", numero, chave, data, km, tipo, item, ... }                       -> completa o rascunho enviado por este aparelho
// POST { acao:"problema", frota, texto, prioridade, arquivos:[1 foto] }                     -> pendência (origem CAMPO)
// POST { acao:"documento", frota, documento, arquivos:[1] }                                 -> documento "a conferir" + pedido de leitura (ler_doc_veiculo)
// PIN e limite: conferirCampo (lib/acessos.js) + no máximo 20 envios por hora por colaborador/aparelho.
import { comChave } from "../../../lib/campo-idem.js";
import { criarOs } from "../../../lib/frota-os.js";
import { resp, origemOk, semBanco, ERRO_BANCO, txt, agora } from "../../../lib/aut.js";
import { conferirCampo, ipDe } from "../../../lib/acessos.js";
import { comR2Contado } from "../../../lib/fotos.js";
import { b64ParaBytes } from "../../../lib/rdo.js";
import { gravarArquivo, STATUS_PEND } from "../../../lib/frota.js";
import { garantirFrota, carregarFrota, normFrota, hojeBR, stmtEvento, categoriaDoc } from "../../../lib/frota-base.js";
import { sincronizarAbast } from "../../../lib/frota-abast.js";
import { carregarTudo as cinTudo, painelElevacao, hojeBR as cinHoje, NORMAS_GERAIS, garantirCintas } from "../../../lib/cintas.js";
import { criarRascunho, criarCompleta, editarManut, resumoVeiculo, lerJob, duvidasLeitura, criarJob, lerArquivos, veiculoDe, textoVeiculo, CAMPO_POR_HORA } from "../../../lib/frota-man.js";

export const PRIORIDADES = ["Baixa", "Média", "Alta", "Crítica"];
export const DOCS_CAMPO = ["CRLV", "Seguro / apólice", "Laudo", "Certificado", "ART", "Nota do equipamento", "Outro"];

export async function onRequestGet({ request, env, waitUntil }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const db = env.DB, q = new URL(request.url).searchParams;
  await garantirFrota(db);
  if (q.get("lista")) {
    const r = await carregarFrota(db, {});
    return resp({ ok: true, hoje: r.hoje, prioridades: PRIORIDADES, documentos: DOCS_CAMPO,
      veiculos: r.veiculos.filter(function (v) { return v.status !== "inativo" && v.ativo !== 0; }).map(function (v) {
        return { frota: v.frota, placa: v.placa, marca: v.marca, modelo: v.modelo, tipo: v.tipo, categoria: v.categoria, obra: v.obra, status: v.status, saude: v.saude,
          medidor: v.medidor, km_atual: v.km_atual, horimetro_atual: v.horimetro_atual, foto: !!v.foto_id };
      }) });
  }
  if (q.get("f")) {
    // 11/12/2026: atualiza os abastecimentos do Jotform no fundo (no máximo a cada 30 min); a próxima abertura já vê os novos
    if (typeof waitUntil === "function") waitUntil(sincronizarAbast(env).catch(function () {}));
    const v = await resumoVeiculo(db, q.get("f"), { manut: 10, consumo: true });
    if (!v || v.status === "inativo") return resp({ ok: false, erro: "nao_encontrado", msg: "Veículo não encontrado. Confira o número da frota." }, 404);
    ["chassi", "renavam", "patrimonio", "aquisicao_data", "aquisicao_obs", "valor_km", "legado", "planilha_em", "criado_por", "atualizado_por"].forEach(function (k) { delete v[k]; });
    // Munck/guindauto carrega cintas e acessórios de içamento: a tela mostra o painel "Materiais de Elevação de Carga"
    const tv = String((v.tipo || "") + " " + (v.categoria || "") + " " + (v.modelo || "") + " " + (v.descricao || "")).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return resp(Object.assign({ ok: true }, v, { foto: !!v.foto_id, elevacao: /munck|guind/.test(tv) }));
  }
  if (q.get("elevacao")) {
    const f = normFrota(q.get("elevacao")), v = f ? await veiculoDe(db, f) : null;
    if (!v) return resp({ ok: false, erro: "nao_encontrado", msg: "Veículo não encontrado. Confira o número da frota." }, 404);
    await garantirCintas(db);
    const t = await cinTudo(db), hoje = cinHoje();
    return resp({ ok: true, frota: v.frota, hoje: hoje, pecas: painelElevacao(t, v.frota, hoje), normas: NORMAS_GERAIS, planilha_em: t.planilha_em });
  }
  if (q.get("job")) {
    const numero = String(q.get("numero") || "");
    if (!(await chaveOk(db, numero, q.get("chave")))) return resp({ ok: false, erro: "chave", msg: "Leitura não encontrada neste aparelho." }, 403);
    const j = await lerJob(db, q.get("job"));
    if (!j || j.ref !== numero) return resp({ ok: false, erro: "nao_encontrado", msg: "Leitura não encontrada." }, 404);
    const m = await db.prepare("SELECT frota FROM frota_manut WHERE numero = ?1").bind(numero).first();
    const v = m ? await veiculoDe(db, m.frota) : null;
    return resp({ ok: true, job: { id: j.id, status: j.status, resultado: j.resultado, erro: j.erro, resumo: j.resumo, robo_visto_em: j.robo_visto_em }, duvidas: j.resultado ? duvidasLeitura(j.resultado, v) : [] });
  }
  if (q.get("foto")) {
    const f = normFrota(q.get("foto"));
    const a = f ? await db.prepare("SELECT a.tipo, a.dados, a.r2_key FROM frota_veiculos v JOIN frota_arquivos a ON a.id = v.foto_id WHERE v.frota = ?1").bind(f).first() : null;
    if (!a || (!a.dados && !a.r2_key)) return resp({ ok: false, erro: "sem_foto" }, 404);
    const h = { "Content-Type": a.tipo || "image/jpeg", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" };
    if (a.r2_key) {
      const e2 = comR2Contado(env);
      if (!e2.FOTOS) return resp({ ok: false, erro: "r2_desligado" }, 503);
      const o = await e2.FOTOS.get(a.r2_key);
      return o ? new Response(o.body, { headers: h }) : resp({ ok: false, erro: "sem_foto" }, 404);
    }
    return new Response(b64ParaBytes(a.dados), { headers: h });
  }
  return resp({ ok: false, erro: "parametro" }, 400);
}

async function chaveOk(db, numero, chave) {
  if (!numero || !chave) return false;
  const ev = await db.prepare("SELECT detalhe FROM frota_eventos WHERE ent = 'man' AND ref = ?1 AND acao = 'criar' ORDER BY id LIMIT 1").bind(numero).first();
  try { return !!ev && JSON.parse(ev.detalhe || "{}").chave === String(chave); } catch (e) { return false; }
}
function saida(r) { return r && r.ok ? resp(r) : resp(Object.assign({ ok: false }, r, { status: undefined }), (r && r.status) || 400); }
function agoraLocal() { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 16); }

export const onRequestPost = comChave(tratarPost);   // envio repetido não grava em dobro (lib/campo-idem.js)
async function tratarPost({ request, env }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d;
  try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido", msg: "Não foi possível ler o envio." }, 400); }
  const acoes = ["manutencao", "completar", "problema", "documento"];
  if (!acoes.includes(d.acao)) return resp({ ok: false, erro: "acao_invalida" }, 400);
  const cp = await conferirCampo(request, env, "frota");
  if (cp.bloqueio) return cp.bloqueio;
  const db = env.DB;
  await garantirFrota(db);
  const nome = cp.colaborador || txt(d.colaborador, 80);
  if (!nome) return resp({ ok: false, erro: "colaborador", msg: "Escolha o seu nome antes de enviar." }, 400);
  // no máximo 20 envios por hora deste app por colaborador (com PIN) ou por aparelho/rede (sem PIN)
  const h = new Date(Date.now() - 3600e3).toISOString();
  const c = cp.colaborador ? await db.prepare("SELECT COUNT(*) AS n FROM campo_envios WHERE em > ?1 AND app = 'frota' AND colaborador = ?2 AND situacao NOT LIKE 'bloq%'").bind(h, cp.colaborador).first()
    : await db.prepare("SELECT COUNT(*) AS n FROM campo_envios WHERE em > ?1 AND app = 'frota' AND ip = ?2 AND situacao NOT LIKE 'bloq%'").bind(h, ipDe(request)).first();
  if (c && c.n > CAMPO_POR_HORA) return resp({ ok: false, erro: "limite", msg: "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo." }, 429);
  const quem = "campo:" + nome, o = { quem: quem, canal: "campo", pedido_por: quem };
  let r;
  if (d.acao === "manutencao" && d.rascunho) r = await criarRascunho(env, Object.assign({ frota: d.frota, arquivos: d.arquivos, itens_plano: d.itens_plano, os_numero: d.os_numero }, o));
  else if (d.acao === "manutencao") r = await criarCompleta(env, campoSemExtras(d), o);
  else if (d.acao === "completar") r = await editarManut(env, d.numero, campoSemExtras(d), Object.assign({ modo: "completar" }, o));
  else if (d.acao === "problema") r = await problema(env, d, nome, quem);
  else r = await documento(env, d, nome, quem);
  if (r && r.ok) await cp.feito(r.numero || (r.id ? (d.acao === "problema" ? "PEND:" : "DOC:") + r.id : null));
  return saida(r);
}
// o Campo pode dizer "é a mesma" (gêmeo, ligar_a): fica "enviada" e o escritório confere ao validar. Dúvidas quem marca é o escritório.
function campoSemExtras(d) { const x = Object.assign({}, d); delete x.duvidas; return x; }

async function problema(env, d, nome, quem) {
  const db = env.DB, v = await veiculoDe(db, d.frota);
  if (!v) return { status: 400, erro: "veiculo", msg: "Escolha o veículo." };
  const texto = txt(d.texto, 250), prio = PRIORIDADES.includes(d.prioridade) ? d.prioridade : "Média";
  if (!texto || texto.length < 4) return { status: 400, erro: "texto", msg: "Escreva qual é o problema." };
  const la = lerArquivos(env, d.arquivos);
  if (la.erro) return { status: 400, erro: "arquivo", msg: la.erro };
  // mesma chave da tPendFrota (Frota | texto em minúsculas): repetir o mesmo problema não cria outra linha
  const chave = v.frota + "|" + texto.toLowerCase(), quando = agora();
  const ja = await db.prepare("SELECT id, status FROM frota_pend WHERE chave = ?1").bind(chave).first();
  let id;
  if (ja && ja.status !== "Resolvida" && ja.status !== STATUS_PEND[4]) return { ok: true, id: ja.id, ja_existe: true, msg: "Este problema já estava registrado e continua aberto." };
  if (ja) {
    id = ja.id;
    await db.batch([db.prepare("UPDATE frota_pend SET status = 'Aberta', prioridade = ?2, resolvida_em = NULL, atualizado_em = ?3, atualizado_por = ?4 WHERE id = ?1").bind(id, prio, quando, quem),
      stmtEvento(db, { quando: quando, quem: quem, canal: "campo", ent: "pend", ref: id, frota: v.frota, acao: "editar", detalhe: { status: [ja.status, "Aberta"], motivo: "registrado de novo pelo Campo" } })]);
  } else {
    const r = await db.prepare("INSERT INTO frota_pend (chave, origem, aberta_em, frota, veiculo, condutor, km, tipo, pendencia, prioridade, status, atualizado_em, atualizado_por) " +
      "VALUES (?1, 'CAMPO', ?2, ?3, ?4, ?5, ?6, 'Relato do Campo', ?7, ?8, 'Aberta', ?9, ?10) RETURNING id")
      .bind(chave, agoraLocal(), v.frota, textoVeiculo(v), nome, v.km_atual, texto, prio, quando, quem).first();
    id = r.id;
    await stmtEvento(db, { quando: quando, quem: quem, canal: "campo", ent: "pend", ref: id, frota: v.frota, acao: "criar", detalhe: { pendencia: texto, prioridade: prio } }).run();
  }
  const ids = [];
  for (const a of la.arqs.slice(0, 1)) { const x = await gravarArquivo(env, "PEND:" + id, a); if (x) ids.push(x); }
  if (ids.length) await db.prepare("UPDATE frota_pend SET foto_ids = ?2 WHERE id = ?1").bind(id, JSON.stringify(ids)).run();
  // [parte 4] Alta/Crítica já abre a OS "solicitada" para o escritório (§5)
  let os = null;
  if (prio === "Alta" || prio === "Crítica") {
    const r = await criarOs(env, { frota: v.frota, titulo: texto, descricao: "Relatado pelo Campo (" + nome + "): " + texto, prioridade: prio, pend_ids: [id], origem: "campo", solicitante: nome }, { quem: quem, canal: "campo" });
    if (r && r.ok) os = r.numero;
  }
  return { ok: true, id: id, prioridade: prio, foto: ids.length > 0, os: os };
}

async function documento(env, d, nome, quem) {
  const db = env.DB, v = await veiculoDe(db, d.frota);
  if (!v) return { status: 400, erro: "veiculo", msg: "Escolha o veículo." };
  const doc = txt(d.documento, 60);
  if (!doc) return { status: 400, erro: "documento", msg: "Escolha qual é o documento." };
  const la = lerArquivos(env, d.arquivos);
  if (la.erro) return { status: 400, erro: "arquivo", msg: la.erro };
  if (!la.arqs.length) return { status: 400, erro: "arquivo", msg: "Tire a foto do documento." };
  const quando = agora();
  const r = await db.prepare("INSERT INTO frota_docs (frota, veiculo, documento, obs, ativo, atualizado_em, atualizado_por, origem, categoria) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, 'campo', ?7) RETURNING id")
    .bind(v.frota, textoVeiculo(v), doc, "Enviado pelo Campo (" + nome + ") em " + hojeBR().split("-").reverse().join("/") + " · a conferir", quando, quem, categoriaDoc(doc)).first();
  const arq = await gravarArquivo(env, "DOC:" + r.id, la.arqs[0]);
  const job = await criarJob(db, { receita: "ler_doc_veiculo", ref: "DOC:" + r.id, entrada: { frota: v.frota, tipo_documento: doc }, arquivos: la.arqs.slice(0, 1), pedido_por: quem });
  await db.batch([db.prepare("UPDATE frota_docs SET arquivo_id = ?2, ia_job = ?3 WHERE id = ?1").bind(r.id, arq || null, job.id || null),
    stmtEvento(db, { quando: quando, quem: quem, canal: "campo", ent: "doc", ref: r.id, frota: v.frota, acao: "criar", detalhe: { documento: doc, a_conferir: true, job: job.id || null } })]);
  return { ok: true, id: r.id, arquivo: !!arq, job: job.id || null };
}
