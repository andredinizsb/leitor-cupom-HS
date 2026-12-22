// /api/campo/cintas — app de campo "Gestão de Cintas" (/cintas/), sem login, com PIN como os outros apps de campo.
// GET  ?lista=1            -> todas as peças (resumo), filtros, locais, "hoje" e quantos envios do celular a planilha ainda não puxou
// GET  ?tag=HS-CIN-16754-01 -> a peça + histórico (inspeções e movimentações) + checklist aplicável
// GET  ?foto=<TAG>         -> foto: se ainda está no app (de passagem) devolve os bytes; se já está no servidor do escritório, manda para o link curto (5 min)
// POST { acao:"inspecao", tag, tipo, resultado, ident, profissional, proxima, checks:{"T · Cortes":"OK"}, fabricante, capacidade, comprimento, serie, local, obs, colaborador }
// POST { acao:"movimento", tag, tipo, para, de?, obra?, responsavel, obs, confirmar?, colaborador }
// POST { acao:"foto", tag, dados:"data:image/jpeg;base64,...", colaborador }     (o robô do PC copia para Fotos Cintas\TAG.jpg e o app apaga os bytes)
// POST { acao:"relatorio", colaborador }                                          (pede ao robô do PC o PDF do relatório de gestão)
// O app NUNCA aprova sozinho: o resultado é sempre do profissional (lib/cintas.js).
import { comChave } from "../../../lib/campo-idem.js";
import { resp, origemOk, semBanco, ERRO_BANCO, txt } from "../../../lib/aut.js";
import { conferirCampo, ipDe } from "../../../lib/acessos.js";
import { criarJob } from "../../../lib/frota-man.js";
import * as C from "../../../lib/cintas.js";

export async function onRequestGet({ request, env }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const db = env.DB, q = new URL(request.url).searchParams;
  await C.garantirCintas(db);
  if (q.get("lista")) {
    const L = await C.listaPecas(db), pecas = L.pecas;
    return resp({ ok: true, hoje: L.hoje, aviso_dias: L.aviso, planilha_em: L.planilha_em, pecas: pecas.map(C.slim), filtros: C.filtrosDe(pecas), locais: await C.locaisLista(db), pendentes_planilha: await C.pendentesQtde(db),
      tipos_insp: C.TIPOS_INSP, resultados: C.RESULTADOS, tipos_mov: C.TIPOS_MOV, locais_fixos: C.LOCAIS_FIXOS, etapas: C.ETAPAS, modelos: C.MODELOS, normas: C.NORMAS_GERAIS });
  }
  if (q.get("tag")) {
    const tag = C.normTag(q.get("tag")), p = await db.prepare("SELECT * FROM cin_pecas WHERE tag = ?1").bind(tag).first();
    if (!p) return resp({ ok: false, erro: "nao_encontrado", msg: "Peça não encontrada." }, 404);
    const ev = await C.eventosDe(db, tag), av = (await C.carregarTudo(db)).aviso, hoje = C.hojeBR(), peca = C.montarPeca(p, ev, hoje, av);
    return resp({ ok: true, hoje: hoje, peca: Object.assign(C.slim(peca), { subcat: p.subcat, uso: p.uso, cnpj: p.cnpj, empresa: p.empresa, origem: p.origem, norma: C.normaDe(p.cat), itens: C.itensDe(p.cat), ult_mov_tipo: peca.ult_mov_tipo, serie: peca.serie }), historico: C.historico(ev) });
  }
  if (q.get("foto")) {
    const tag = C.normTag(q.get("foto")), f = await C.bytesFotoPendente(db, tag);
    if (f) { const bin = atob(f.dados), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return new Response(b, { headers: { "Content-Type": f.tipo || "image/jpeg", "Cache-Control": "private, max-age=60", "X-Content-Type-Options": "nosniff" } }); }
    const p = await db.prepare("SELECT foto FROM cin_pecas WHERE tag = ?1").bind(tag).first();
    if (!p || !p.foto) return resp({ ok: false, erro: "sem_foto" }, 404);
    const url = await C.linkFoto(env, tag);
    if (!url) return resp({ ok: false, erro: "sem_servidor" }, 503);
    return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store" } });
  }
  return resp({ ok: false, erro: "parametro" }, 400);
}

export const onRequestPost = comChave(tratarPost);
async function tratarPost({ request, env }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido", msg: "Não foi possível ler o envio." }, 400); }
  if (["inspecao", "movimento", "foto", "relatorio"].indexOf(d.acao) < 0) return resp({ ok: false, erro: "acao_invalida" }, 400);
  const cp = await conferirCampo(request, env, "cintas");
  if (cp.bloqueio) return cp.bloqueio;
  const db = env.DB;
  await C.garantirCintas(db);
  const nome = cp.colaborador || txt(d.colaborador, 80);
  if (!nome) return resp({ ok: false, erro: "colaborador", msg: "Escolha o seu nome antes de enviar." }, 400);
  const h = new Date(Date.now() - 3600e3).toISOString();
  const c = cp.colaborador ? await db.prepare("SELECT COUNT(*) AS n FROM campo_envios WHERE em > ?1 AND app = 'cintas' AND colaborador = ?2 AND situacao NOT LIKE 'bloq%'").bind(h, cp.colaborador).first()
    : await db.prepare("SELECT COUNT(*) AS n FROM campo_envios WHERE em > ?1 AND app = 'cintas' AND ip = ?2 AND situacao NOT LIKE 'bloq%'").bind(h, ipDe(request)).first();
  if (c && c.n > 120) return resp({ ok: false, erro: "limite", msg: "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo." }, 429);
  const quem = "campo:" + nome;
  let r;
  if (d.acao === "inspecao") r = await C.gravarInspecao(env, d, quem);
  else if (d.acao === "movimento") r = await C.gravarMovimento(env, d, quem);
  else if (d.acao === "foto") r = await C.gravarFoto(env, d, quem);
  else {
    const j = await criarJob(db, { receita: "relatorio_cintas", ref: "CINTAS", entrada: { pedido_por: nome }, pedido_por: quem });
    r = j.fila_cheia ? { status: 503, erro: "fila_cheia", msg: "Há pedidos demais na fila do computador do escritório. Tente mais tarde." } : { ok: true, job: j.id, msg: "Pedido enviado. O computador do escritório gera o PDF e guarda no servidor." };
  }
  if (r && r.ok) await cp.feito(r.ref || r.tag || null);
  return r && r.ok ? resp(r) : resp(Object.assign({ ok: false }, r, { status: undefined }), (r && r.status) || 400);
}
