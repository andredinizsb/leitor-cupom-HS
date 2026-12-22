// 22/12: o PDF "do Jotform" é de um RDO/checklist que foi feito no APP? (o app também manda ao Jotform desde 17/12, e a planilha junta os dois)
// Se for, a rota relatorio-dados recusa e a macro não salva a 2ª cópia: o PDF certo é o do app (RDO-AAAA-NNNNNN / CHK-AAAA-NNNNNN).
// Não compara a obra: a gestão pode corrigir a obra depois e a planilha ainda estar com a antiga (era isso que duplicava).
import { brData } from "./rdo.js";
function norm(s) { return String(s == null ? "" : s).replace(/[\s\u00a0]+/g, " ").trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function nome1(s) { return norm(s).replace(/^\d+\s*/, "").split(" ")[0]; }   // "28 BRUNO GUILHERME" -> BRUNO
function texto(s) { return norm(String(s == null ? "" : s).split(/—\s*Enviado pelo app HS Gestão/)[0]); }
function placa(s) { const p = norm(s).split(" "); return p[1] || p[0]; }

// r = { inicio: "dd/mm/aaaa hh:mm", frota, responsavel, descricao } -> número do RDO do app, ou null
export async function rdoDoApp(db, r) {
  const m = /Enviado pelo app HS Gestão: (RDO-\d{4}-\d{6})/.exec(String(r.descricao || "")); if (m) return m[1];
  const ini = String(r.inicio || "").trim().slice(0, 16), quem = nome1(r.responsavel); if (!ini || !quem) return null;
  const L = (await db.prepare("SELECT numero, data_inicio, frota, responsavel, descricao FROM rdo").all()).results || [];
  const a = L.find(function (x) {
    if (nome1(x.responsavel) !== quem) return false;
    const i = brData(x.data_inicio), t = texto(x.descricao);
    return (i.slice(0, 10) === ini.slice(0, 10) && placa(x.frota) === placa(r.frota))   // mesma regra da planilha (tRDO): dia + veículo + 1º nome
      || (t.length > 15 && t === texto(r.descricao));                                   // data ou veículo corrigidos depois: mesmo texto, mesma pessoa
  });
  return a ? a.numero : null;
}
// c = { data: "dd/mm/aaaa hh:mm", frota, condutor, obs } -> número do checklist do app, ou null
export async function checklistDoApp(db, c) {
  const m = /Enviado pelo app HS Gestão: (CHK-\d{4}-\d{6})/.exec(String(c.obs || "")); if (m) return m[1];
  const dia = String(c.data || "").trim().slice(0, 10), quem = nome1(c.condutor); if (!dia || !quem) return null;
  const L = (await db.prepare("SELECT numero, data_check, frota, condutor FROM checklist").all()).results || [];
  const a = L.find(function (x) { return brData(x.data_check).slice(0, 10) === dia && placa(x.frota) === placa(c.frota) && nome1(x.condutor) === quem; });
  return a ? a.numero : null;
}
