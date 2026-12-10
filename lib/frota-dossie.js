// Dossiê do veículo para locação (parte 6, §17): reúne os dados; o HTML A4 sai de lib/relatorio.js (tipo "dossie").
import { garantirFrota, carregarFrota, hojeBR, somaDias, situacaoValidade, normFrota } from "./frota-base.js";
import { frotaDe } from "./frota.js";

export const CATEG_LAUDO = ["Laudo", "Certificado", "ART"];
export async function dadosDossie(db, frota, opc) {
  opc = opc || {};
  await garantirFrota(db);
  const f = normFrota(frota); if (!f) return null;
  const r = await carregarFrota(db, { frota: f });
  const v = r.veiculos[0]; if (!v) return null;
  const hoje = r.hoje, d365 = somaDias(hoje, -365);
  const x = await db.batch([
    db.prepare("SELECT numero, data, km, horimetro, tipo, item, servico, oficina, doc_tipo, valor_total FROM frota_manut WHERE excluido = 0 AND frota = ?1 AND coalesce(situacao, 'lancada') <> 'enviada' ORDER BY data DESC, numero DESC LIMIT 40").bind(f),
    db.prepare("SELECT numero, data_check, frota, condutor, hodometro, itens_problema FROM checklist WHERE data_check >= ?1 ORDER BY data_check DESC LIMIT 200").bind(somaDias(hoje, -400)),
    db.prepare("SELECT id FROM frota_arquivos WHERE ref = ?1 AND sumiu_em IS NULL AND (dados IS NOT NULL OR r2_key IS NOT NULL) AND tipo LIKE 'image/%' ORDER BY id DESC LIMIT 1").bind("VEI:" + f)
  ]);
  const M = x[0].results || [];
  const ult12 = M.filter(function (m) { return m.data >= d365; });
  const manut = (ult12.length >= 10 ? ult12 : M.slice(0, 10)).map(function (m) { return opc.valores ? m : Object.assign({}, m, { valor_total: null }); });
  const chk = (x[1].results || []).filter(function (c) { return normFrota(c.frota) === f || frotaDe(c.frota).frota === f; })[0] || null;
  let chkPend = [];
  if (chk) chkPend = ((await db.prepare("SELECT pendencia, status, resolvida_em, os_numero FROM frota_pend WHERE frota = ?1 AND origem = ?2 ORDER BY id").bind(f, chk.numero).all()).results || []);
  const docs = v._docs.map(function (d) { return Object.assign({}, d, { situacao: situacaoValidade(d.vencimento, d.sem_vencimento, hoje) }); })
    .sort(function (a, b) { return String(a.documento).localeCompare(String(b.documento), "pt-BR"); });
  const aces = v._aces.map(function (a) { return Object.assign({}, a, { situacao_validade: situacaoValidade(a.validade, false, hoje) }); });
  const venc = docs.filter(function (d) { return d.situacao === "vencido"; }).length + aces.filter(function (a) { return a.situacao_validade === "vencido" || a.situacao === "Reprovado"; }).length +
    v._prev.filter(function (p) { return p.situacao === "vencida"; }).length;
  return { numero: "Frota " + f, data: hoje, empresa: "HS", hoje: hoje, com_valores: !!opc.valores, vencidos: venc,
    v: Object.assign({}, v, { _prev: undefined, _docs: undefined, _pend: undefined, _os: undefined, _aces: undefined }),
    foto: x[2].results && x[2].results[0] ? "/api/gestao/frota-arquivo?id=" + x[2].results[0].id : null,
    documentos: docs.filter(function (d) { return CATEG_LAUDO.indexOf(d.categoria) < 0; }), laudos: docs.filter(function (d) { return CATEG_LAUDO.indexOf(d.categoria) >= 0; }),
    acessorios: aces, plano: v._prev, manutencoes: manut, checklist: chk, checklist_pend: chkPend };
}
