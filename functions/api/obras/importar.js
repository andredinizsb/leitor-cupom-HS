// POST /api/obras/importar — a planilha (macro EnviarObrasApp, no "Atualizar tudo") manda o cadastro de obras inteiro e ele substitui o anterior.
// Protegido por token: cabeçalho X-HS-Token = variável RDO_TOKEN (o mesmo do hsgestao_token.txt).
// Corpo: {"obras": [[empresa, obra, cliente, descricao, situacao], ...]} na ordem da aba CadObras.
// Recusa lista vazia ou sem nenhuma obra "Em andamento" (uma planilha com defeito não apaga a lista do app).
import { resp, semBanco, ERRO_BANCO, agora } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { SQL_OBRAS, emAndamento } from "../../../lib/obras.js";

export async function onRequestPost({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d;
  try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  const S = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const L = (Array.isArray(d && d.obras) ? d.obras : []).slice(0, 5000)
    .filter((l) => Array.isArray(l) && S(l[1], 30))
    .map((l) => [S(l[0], 10), S(l[1], 30), S(l[2], 200), S(l[3], 300), S(l[4], 60)]);
  const ativas = L.filter((l) => emAndamento(l[4])).length;
  if (!L.length || !ativas) return resp({ ok: false, erro: "lista_vazia", msg: "Nenhuma obra em andamento na lista; a lista do app não foi trocada." }, 400);
  const db = env.DB, em = agora();
  await db.prepare(SQL_OBRAS).run();
  const ins = db.prepare("INSERT INTO obras (ordem, numero, empresa, cliente, descricao, situacao, atualizado_em) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)");
  // batch do D1 = uma transação só: ou troca tudo, ou nada
  await db.batch([db.prepare("DELETE FROM obras")].concat(L.map((l, i) => ins.bind(i + 1, l[1], l[0], l[2], l[3], l[4], em))));
  return resp({ ok: true, total: L.length, andamento: ativas, em });
}
