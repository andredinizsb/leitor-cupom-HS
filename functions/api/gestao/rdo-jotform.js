// /api/gestao/rdo-jotform — RDOs do app no Jotform "HS | RDO - Campo" (login do Access + perfil Obras, ver _middleware)
//   GET                                   -> situação de cada RDO (enviado / pendente / conferir / antigo)
//   POST { numeros: ["RDO-2026-000001"] } -> manda estes (inclusive os de antes de 17/12), sem repetir os que já foram
//   POST { antigos: true, max: 20 }       -> carga dos RDOs de antes de 17/12 + pendentes, até max por vez
//   POST {}                               -> só os pendentes (os novos que falharam)
//   POST { atualizar: ["RDO-2026-000001"] } -> regrava no MESMO envio do Jotform (corrige um "conferir" sem criar outro)
import { resp, semBanco, ERRO_BANCO, txt } from "../../../lib/aut.js";
import { enviarRdos, situacao, atualizarNoJotform } from "../../../lib/rdo-jotform.js";

export async function onRequestGet({ env }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  return resp(await situacao(env));
}

export async function onRequestPost({ request, env }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d = {};
  try { d = await request.json(); } catch (e) {}
  const ok = function (x) { return /^RDO-\d{4}-\d{6}$/.test(x || ""); };
  if (Array.isArray(d.atualizar)) {
    const out = [];
    for (const n of d.atualizar.map(function (x) { return txt(x, 30); }).filter(ok).slice(0, 20)) out.push(Object.assign({ numero: n }, await atualizarNoJotform(env, n)));
    return resp({ ok: out.every(function (x) { return x.ok; }), atualizados: out });
  }
  const numeros = (Array.isArray(d.numeros) ? d.numeros : []).map(function (x) { return txt(x, 30); }).filter(function (x) { return /^RDO-\d{4}-\d{6}$/.test(x || ""); }).slice(0, 50);
  const r = await enviarRdos(env, { numeros: numeros, antigos: numeros.length > 0 || d.antigos === true, max: Number(d.max) || 20 });
  return resp(r, r.ok ? 200 : (r.erro === "sem_chave" ? 503 : 502));
}
