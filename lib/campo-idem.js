// Envio único do campo (14/12/2026): cada envio leva um código (X-HS-Envio). Se o celular mandar de novo o MESMO envio
// (caiu o sinal antes da resposta, ou saiu da fila do aparelho), o servidor devolve a resposta da 1ª vez e não grava em dobro.
// Uso: export const onRequestPost = comChave(tratar);   Sem o cabeçalho (app antigo aberto), funciona como antes.
import { resp, agora } from "./aut.js";
const SQL = "CREATE TABLE IF NOT EXISTS campo_unico (chave TEXT PRIMARY KEY, em TEXT NOT NULL, rota TEXT, resposta TEXT)";
const TRAVADO_MS = 5 * 60000, GUARDA_DIAS = 60;
let pronto = null;

export function comChave(tratar) {
  return async function (ctx) {
    const db = ctx.env && ctx.env.DB, chave = String(ctx.request.headers.get("X-HS-Envio") || "");
    if (!db || !/^[A-Za-z0-9-]{16,64}$/.test(chave)) return tratar(ctx);
    const rota = new URL(ctx.request.url).pathname;
    if (pronto !== db) { await db.prepare(SQL).run(); pronto = db; }
    const novo = await db.prepare("INSERT INTO campo_unico (chave, em, rota) VALUES (?1, ?2, ?3) ON CONFLICT(chave) DO NOTHING RETURNING chave").bind(chave, agora(), rota).first();
    if (!novo) {
      const a = await db.prepare("SELECT em, rota, resposta FROM campo_unico WHERE chave = ?1").bind(chave).first();
      if (a && a.rota !== rota) return resp({ ok: false, erro: "envio_invalido", msg: "Código de envio repetido." }, 400);
      if (a && a.resposta) return resp(Object.assign(JSON.parse(a.resposta), { repetido: true }));
      // o 1º pedido ainda está gravando; se travou há mais de 5 min, este assume
      const limite = new Date(Date.now() - TRAVADO_MS).toISOString();
      const meu = a && await db.prepare("UPDATE campo_unico SET em = ?2 WHERE chave = ?1 AND resposta IS NULL AND em < ?3 RETURNING chave").bind(chave, agora(), limite).first();
      if (!meu) return resp({ ok: false, erro: "em_andamento", msg: "Este envio ainda está sendo gravado. Aguarde um instante." }, 409);
    }
    const soltar = function () { return db.prepare("DELETE FROM campo_unico WHERE chave = ?1").bind(chave).run().catch(function () {}); };
    let r;
    try { r = await tratar(ctx); } catch (e) { await soltar(); throw e; }
    let j = null; try { j = await r.clone().json(); } catch (e) {}
    if (r.ok && j && j.ok) {
      await db.prepare("UPDATE campo_unico SET resposta = ?2 WHERE chave = ?1").bind(chave, JSON.stringify(j)).run().catch(function () {});
      if (Math.random() < 0.02) await db.prepare("DELETE FROM campo_unico WHERE em < ?1").bind(new Date(Date.now() - GUARDA_DIAS * 864e5).toISOString()).run().catch(function () {});
    } else await soltar();   // recusado (faltou campo, PIN, limite): pode corrigir e mandar de novo
    return r;
  };
}
