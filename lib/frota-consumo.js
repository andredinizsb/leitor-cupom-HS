// HS Gestão · FROTA — consumo (km/litro) de cada veículo, para a ficha de campo e do escritório (11/12/2026).
// Método "por período" (ninguém marca se encheu o tanque, então "tanque cheio a tanque cheio" não é confiável):
//   nos últimos DIAS_CONSUMO dias, km rodado entre o 1º e o último abastecimento ÷ litros abastecidos DEPOIS do 1º
//   (o 1º abastecimento é o combustível que já estava no tanque quando o período começa).
// Km: as leituras boas de medicoes() (RDO, checklist, manutenção, planilha, autorização) — a mais perto de cada ponta, até DIAS_PERTO dias.
// Litros: frota_abast (despesas de combustível do Jotform/Despesas), sem Arla e sem as excluídas.
// Nada aqui grava: só lê e devolve o número e os avisos.
import { somaDias, difDias, hojeBR } from "./frota-base.js";

export const DIAS_CONSUMO = 90, DIAS_PERTO = 3, MIN_ABAST = 2, KML_MIN = 0.5, KML_MAX = 30;

function kmPerto(leituras, data) {
  let m = null;
  (leituras || []).forEach(function (r) {
    if (r.km == null) return;
    const d = Math.abs(difDias(r.data, data));
    if (d <= DIAS_PERTO && (!m || d < m.d || (d === m.d && r.data <= data && m.r.data > data))) m = { d: d, r: r };
  });
  return m ? m.r : null;
}

// abast: linhas de frota_abast do veículo (qualquer período); leituras: medicoes()[frota].leituras; hoje opcional
export function consumoVeiculo(abast, leituras, hoje) {
  hoje = hoje || hojeBR();
  const desde = somaDias(hoje, -DIAS_CONSUMO), avisos = [];
  const L = (abast || []).filter(function (a) {
    return a.data >= desde && a.data <= hoje && a.combustivel !== "Arla 32" && !String(a.alerta || "").includes("excluida");
  }).sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : (a.id || 0) - (b.id || 0); });
  const semLitros = L.filter(function (a) { return !(a.litros > 0); }).length;
  const C = L.filter(function (a) { return a.litros > 0; });
  const out = { kml: null, dias: DIAS_CONSUMO, abastecimentos: C.length, litros: null, km_rodado: null, de: null, ate: null,
    ultimo: C.length ? C[C.length - 1].data : null, avisos: avisos };
  if (semLitros) avisos.push(semLitros + " abastecimento(s) sem litros (recibo sem a quantidade): ficaram fora da conta.");
  if (C.length < MIN_ABAST) {
    avisos.push(C.length ? "Só 1 abastecimento com frota nos últimos " + DIAS_CONSUMO + " dias: precisa de pelo menos 2 para calcular." :
      "Nenhum abastecimento com esta frota nos últimos " + DIAS_CONSUMO + " dias.");
    return out;
  }
  const p = C[0], u = C[C.length - 1];
  // ponta: km do próprio abastecimento (autorização) ou a leitura mais perto do dia
  const ki = p.km > 0 ? { km: p.km, data: p.data } : kmPerto(leituras, p.data);
  const kf = u.km > 0 ? { km: u.km, data: u.data } : kmPerto(leituras, u.data);
  const litros = C.slice(1).reduce(function (s, a) { return s + a.litros; }, 0);
  out.de = p.data; out.ate = u.data; out.litros = Math.round(litros * 10) / 10;
  if (p.data === u.data) { avisos.push("Os abastecimentos são todos do mesmo dia: precisa de dias diferentes para calcular."); return out; }
  if (!ki || !kf) { avisos.push("Falta o km perto do " + (!ki ? "primeiro" : "último") + " abastecimento (" + (!ki ? p.data : u.data).split("-").reverse().join("/") + "): informe o km na autorização, no checklist ou no RDO."); return out; }
  const rod = kf.km - ki.km;
  out.km_rodado = rod;
  if (!(rod > 0)) { avisos.push("O km não andou entre o primeiro e o último abastecimento: confira as leituras de km."); return out; }
  const k = rod / litros;
  if (k < KML_MIN || k > KML_MAX) {
    avisos.push("Deu " + (Math.round(k * 10) / 10).toString().replace(".", ",") + " km/l, fora do normal: provável abastecimento sem frota, sem litros ou km errado. O número não foi mostrado.");
    return out;
  }
  out.kml = Math.round(k * 100) / 100;
  if (C.length < 3) avisos.push("Conta feita com só " + C.length + " abastecimentos: o número fica mais confiável com o tempo.");
  return out;
}

// lê o necessário para um veículo (2 consultas em lote) e calcula
export async function consumoDoBanco(db, frota, leituras) {
  const desde = somaDias(hojeBR(), -DIAS_CONSUMO - 1);
  let rs = [];
  try { rs = (await db.prepare("SELECT id, data, combustivel, litros, km, alerta FROM frota_abast WHERE frota = ?1 AND data >= ?2").bind(frota, desde).all()).results || []; }
  catch (e) { rs = []; }
  return consumoVeiculo(rs, leituras);
}
