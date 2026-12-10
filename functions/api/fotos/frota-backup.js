// GET /api/fotos/frota-backup — cópia de segurança das tabelas da FROTA em JSON (sem os bytes dos arquivos), para o PC salvar no servidor
// antes de cada etapa da reformulação. X-HS-Token = RDO_TOKEN.
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { garantirFrota, backupFrota } from "../../../lib/frota-base.js";

export async function onRequestGet({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  await garantirFrota(env.DB);
  return resp(Object.assign({ ok: true }, await backupFrota(env.DB)));
}
