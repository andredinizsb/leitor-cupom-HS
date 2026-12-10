// /api/gestao/frota-prev — preventiva da FROTA (parte 1; regra em frota-arquitetura.md §4.2).
// GET ?f=064 -> itens do plano do veículo com a situação (vencida | proxima | em_dia | sem_historico)
// GET        -> só vencidas e próximas de todos os veículos ativos (para o Painel)
// POST { acao:"plano_salvar", id?, aplica_a, item, intervalo_km?, intervalo_dias?, intervalo_h?, aviso_km?, aviso_dias?, obs? }  (só itens do app)
// POST { acao:"plano_desativar", id }  (só itens do app; os da planilha mudam na tPlanoManut)
// Preventiva NÃO se "marca como feita": sai de vencida quando uma manutenção com o item é registrada.
import { resp, origemOk, semBanco, ERRO_BANCO, txt, num, agora } from "../../../lib/aut.js";
import { garantirFrota, carregarFrota, normFrota, stmtEvento, gravarLote } from "../../../lib/frota-base.js";

export async function onRequestGet({ request, env }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const db = env.DB, p = new URL(request.url).searchParams;
  await garantirFrota(db);
  const f = p.get("f") ? normFrota(p.get("f")) : null;
  if (p.get("f") && !f) return resp({ ok: false, erro: "frota_invalida" }, 400);
  const r = await carregarFrota(db, { frota: f });
  if (f) {
    const v = r.veiculos[0];
    if (!v) return resp({ ok: false, erro: "nao_encontrado" }, 404);
    return resp({ ok: true, hoje: r.hoje, frota: f, km_atual: v.km_atual, horimetro_atual: v.horimetro_atual, medicao_em: v.medicao_em, itens: v._prev });
  }
  const L = [];
  r.veiculos.forEach(function (v) {
    if (v.status === "inativo") return;
    v._prev.forEach(function (x) { if (x.situacao === "vencida" || x.situacao === "proxima") L.push(Object.assign({ frota: v.frota, placa: v.placa, modelo: v.modelo }, x)); });
  });
  L.sort(function (a, b) { return (a.situacao === "vencida" ? 0 : 1) - (b.situacao === "vencida" ? 0 : 1) || (a.frota < b.frota ? -1 : 1); });
  return resp({ ok: true, hoje: r.hoje, itens: L });
}

export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem_nao_permitida" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const db = env.DB, quem = (data && data.quem) || "", quando = agora();
  await garantirFrota(db);
  if (d.acao === "plano_salvar") {
    let ap = txt(d.aplica_a, 60); const item = txt(d.item, 80);
    if (ap && /^\d{1,3}$|^81\d{3}$/.test(ap)) ap = normFrota(ap);
    if (!ap || !item) return resp({ ok: false, erro: "dados", msg: "Informe o veículo (ou a categoria) e o item." }, 400);
    if (/^tod[oa]s?$/i.test(ap)) return resp({ ok: false, erro: "dados", msg: "Item para todos os veículos se cadastra na planilha (tPlanoManut)." }, 400);
    const n = { intervalo_km: num(d.intervalo_km), intervalo_dias: num(d.intervalo_dias), intervalo_h: num(d.intervalo_h), aviso_km: num(d.aviso_km), aviso_dias: num(d.aviso_dias), obs: txt(d.obs, 300) };
    if (!n.intervalo_km && !n.intervalo_dias && !n.intervalo_h) return resp({ ok: false, erro: "dados", msg: "Informe ao menos um intervalo (km, dias ou horas)." }, 400);
    if ([n.intervalo_km, n.intervalo_dias, n.intervalo_h].some(function (x) { return x != null && x <= 0; })) return resp({ ok: false, erro: "dados", msg: "Intervalos devem ser maiores que zero." }, 400);
    const a = d.id ? await db.prepare("SELECT * FROM frota_plano WHERE id = ?1").bind(Number(d.id)).first()
      : await db.prepare("SELECT * FROM frota_plano WHERE aplica_a = ?1 AND item = ?2").bind(ap, item).first();
    if (a && a.origem === "planilha") return resp({ ok: false, erro: "da_planilha", msg: "Este item vem da planilha (tPlanoManut). Mude lá; o app recebe no \"Atualizar tudo\"." }, 409);
    const st = [];
    if (a) st.push(db.prepare("UPDATE frota_plano SET aplica_a = ?2, item = ?3, intervalo_km = ?4, intervalo_dias = ?5, intervalo_h = ?6, aviso_km = ?7, aviso_dias = ?8, obs = ?9, ativo = 1, atualizado_em = ?10, atualizado_por = ?11 WHERE id = ?1")
      .bind(a.id, ap, item, n.intervalo_km, n.intervalo_dias, n.intervalo_h, n.aviso_km, n.aviso_dias, n.obs, quando, quem));
    else st.push(db.prepare("INSERT INTO frota_plano (aplica_a, item, intervalo_km, intervalo_dias, intervalo_h, aviso_km, aviso_dias, obs, origem, ativo, atualizado_em, atualizado_por) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'app', 1, ?9, ?10)")
      .bind(ap, item, n.intervalo_km, n.intervalo_dias, n.intervalo_h, n.aviso_km, n.aviso_dias, n.obs, quando, quem));
    st.push(stmtEvento(db, { quando: quando, quem: quem, ent: "plano", ref: ap + "|" + item, frota: /^\d{3}$/.test(ap) ? ap : null, acao: a ? "editar" : "criar", detalhe: n }));
    await gravarLote(db, st);
    return resp({ ok: true });
  }
  if (d.acao === "plano_desativar") {
    const a = await db.prepare("SELECT * FROM frota_plano WHERE id = ?1").bind(Number(d.id) || 0).first();
    if (!a) return resp({ ok: false, erro: "nao_encontrado" }, 404);
    if (a.origem === "planilha") return resp({ ok: false, erro: "da_planilha", msg: "Este item vem da planilha (tPlanoManut). Tire de lá." }, 409);
    await gravarLote(db, [db.prepare("UPDATE frota_plano SET ativo = 0, atualizado_em = ?2, atualizado_por = ?3 WHERE id = ?1").bind(a.id, quando, quem),
      stmtEvento(db, { quando: quando, quem: quem, ent: "plano", ref: a.aplica_a + "|" + a.item, frota: /^\d{3}$/.test(a.aplica_a) ? a.aplica_a : null, acao: "desativar", detalhe: txt(d.motivo, 200) })]);
    return resp({ ok: true });
  }
  return resp({ ok: false, erro: "acao_invalida" }, 400);
}
