// GET /api/gestao/frota-eventos?ent=veiculo&ref=064 | ?frota=064 — histórico/auditoria da FROTA (quem criou e alterou o quê), últimos 200.
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { garantirFrota, normFrota } from "../../../lib/frota-base.js";

export async function onRequestGet({ request, env }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const db = env.DB, p = new URL(request.url).searchParams;
  await garantirFrota(db);
  let rs;
  if (p.get("ent") && p.get("ref")) rs = await db.prepare("SELECT * FROM frota_eventos WHERE ent = ?1 AND ref = ?2 ORDER BY id DESC LIMIT 200").bind(p.get("ent"), p.get("ref")).all();
  else if (p.get("frota")) {
    const f = normFrota(p.get("frota"));
    if (!f) return resp({ ok: false, erro: "frota_invalida" }, 400);
    rs = await db.prepare("SELECT * FROM frota_eventos WHERE frota = ?1 ORDER BY id DESC LIMIT 200").bind(f).all();
  } else rs = await db.prepare("SELECT * FROM frota_eventos ORDER BY id DESC LIMIT 200").all();
  return resp({ ok: true, eventos: (rs.results || []).map(function (e) { let d = e.detalhe; try { d = JSON.parse(d); } catch (x) {} return Object.assign({}, e, { detalhe: d }); }) });
}
