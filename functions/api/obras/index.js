// GET /api/obras — lista pública (só leitura) das obras "Em andamento" do cadastro oficial da planilha (tabela D1 obras).
// Mesmo formato do antigo /obras.json: [{n, e, c, d, a}]. Sem banco ou tabela vazia: 503 (os apps usam o /obras.json de reserva).
import { resp } from "../../../lib/aut.js";
import { obrasDoBanco } from "../../../lib/obras.js";

export async function onRequestGet({ env }) {
  const L = await obrasDoBanco(env, false);
  if (!L) return resp({ ok: false, erro: "obras_indisponiveis" }, 503);
  return resp(L, 200, { "Cache-Control": "public, max-age=60" });
}
