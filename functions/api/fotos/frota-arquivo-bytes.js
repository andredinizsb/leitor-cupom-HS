// GET /api/fotos/frota-arquivo-bytes?id=123 — bytes de um arquivo da frota (D1 ou R2) para o robô do PC copiar ao servidor (X-HS-Token = RDO_TOKEN).
// Cabeçalho X-Tamanho = tamanho em bytes. Arquivo que já está só no servidor (ou indexado do servidor) -> 404.
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import { bytesDoArquivo } from "../../../lib/frota-pc.js";

export async function onRequestGet({ request, env }) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  const id = parseInt(new URL(request.url).searchParams.get("id") || "", 10) || 0;
  if (!id) return resp({ ok: false, erro: "sem_id" }, 400);
  const b = await bytesDoArquivo(env, id);
  if (!b) return resp({ ok: false, erro: "nao_encontrado", msg: "Arquivo sem bytes na nuvem (já está no servidor)." }, 404);
  return new Response(b.bytes, { headers: { "Content-Type": b.f.tipo || "application/octet-stream", "X-Tamanho": String(b.bytes.length), "Cache-Control": "no-store" } });
}
