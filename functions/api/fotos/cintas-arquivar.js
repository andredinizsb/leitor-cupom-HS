// /api/fotos/cintas-arquivar — fotos das cintas: o robô do PC (HSGestao\ia\cintas.mjs) copia cada foto para Fotos Cintas\TAG.jpg e o app apaga os bytes. X-HS-Token = RDO_TOKEN.
//   GET  ?listar=1          -> { itens:[{id, tag, tipo, tamanho}], pasta }
//   GET  ?bytes=<id>        -> os bytes da foto (cabeçalho X-Tamanho)
//   POST { id, caminho, tamanho } -> confere o tamanho e apaga os bytes do D1
//   POST { tipo:"fotos", tags:[...] } -> quais TAGs já têm TAG.jpg no servidor (o robô lista a pasta)
import { resp, semBanco, ERRO_BANCO } from "../../../lib/aut.js";
import { tokenOk } from "../../../lib/rdo.js";
import * as C from "../../../lib/cintas.js";

function negado(request, env) {
  if (!env.RDO_TOKEN) return resp({ ok: false, erro: "token_nao_configurado" }, 503);
  if (!tokenOk(request.headers.get("X-HS-Token"), env.RDO_TOKEN)) return resp({ ok: false, erro: "nao_autorizado" }, 401);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  return null;
}
export async function onRequestGet({ request, env }) {
  const n = negado(request, env); if (n) return n;
  const q = new URL(request.url).searchParams;
  if (q.get("listar")) return resp(await C.fotosParaArquivar(env.DB));
  if (q.get("bytes")) {
    const b = await C.bytesFoto(env.DB, parseInt(q.get("bytes"), 10) || 0);
    if (!b) return resp({ ok: false, erro: "nao_encontrado" }, 404);
    return new Response(b.bytes, { headers: { "Content-Type": b.tipo, "X-Tamanho": String(b.bytes.length), "Cache-Control": "no-store" } });
  }
  return resp({ ok: false, erro: "parametros" }, 400);
}
export async function onRequestPost({ request, env }) {
  const n = negado(request, env); if (n) return n;
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json_invalido" }, 400); }
  if (d.tipo === "fotos") return resp(await C.atualizarFotosServidor(env.DB, d.tags));
  const r = await C.confirmarFoto(env.DB, parseInt(d.id, 10) || 0, d.caminho, d.tamanho);
  return resp(r.j, r.status);
}
