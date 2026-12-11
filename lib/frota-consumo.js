// HS Gestão · FROTA — consumo (km/litro) de cada veículo, para a ficha de campo e do escritório (11/12/2026).
// Método "por período" (ninguém marca se encheu o tanque, então "tanque cheio a tanque cheio" não é confiável):
//   nos últimos DIAS_CONSUMO dias, km rodado entre o 1º e o último abastecimento ÷ litros abastecidos DEPOIS do 1º
//   (o 1º abastecimento é o combustível que já estava no tanque quando o período começa).
// Km: as leituras boas de medicoes() (RDO, checklist, manutenção, planilha, autorização) do DIA do abastecimento (no RDO, o km inicial do dia);
//   sem leitura no dia, aceita 1 dia antes/depois. As pontas são o 1º e o último abastecimento QUE TÊM km nesse dia.
// Limite de km/l por tipo (leve 4–25, pesado 1–12): fora disso o número não aparece. Máquina/equipamento por horas: sem km/l.
// Litros: frota_abast (despesas de combustível do Jotform/Despesas), sem Arla e sem as excluídas.
// Nada aqui grava: só lê e devolve o número e os avisos.
import { somaDias, difDias, hojeBR } from "./frota-base.js";

export const DIAS_CONSUMO = 90, DIAS_PERTO = 1, MIN_ABAST = 2;
export const FAIXA_LEVE = [4, 25], FAIXA_PESADO = [1, 12];
export function faixaKml(v) {
  const t = String((v && (v.tipo || "")) + " " + (v && (v.categoria || ""))).toLowerCase();
  return /leve|carro|pickup|picape|utilit|moto/.test(t) ? FAIXA_LEVE : FAIXA_PESADO;
}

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
export function consumoVeiculo(abast, leituras, hoje, veic) {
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
  if (veic && veic.medidor === "h") { avisos.push("Este equipamento é controlado por horas: o consumo em km/l não se aplica."); return out; }
  // km de cada abastecimento: o do próprio abastecimento (autorização) ou a leitura do dia (±1)
  const K = C.map(function (a) { return a.km > 0 ? { km: a.km, data: a.data } : kmPerto(leituras, a.data); });
  let ip = -1, iu = -1;
  K.forEach(function (k, i) { if (k) { if (ip < 0) ip = i; iu = i; } });
  out.de = C[0].data; out.ate = C[C.length - 1].data;
  if (ip < 0 || ip === iu) {
    avisos.push(ip < 0 ? "Nenhum abastecimento tem km no dia (RDO, checklist ou autorização): informe o km para calcular." :
      "Só 1 abastecimento tem km no dia (" + C[ip].data.split("-").reverse().join("/") + "): precisa de pelo menos 2 com km para calcular.");
    return out;
  }
  if (ip > 0 || iu < C.length - 1) avisos.push((ip + C.length - 1 - iu) + " abastecimento(s) da ponta sem km no dia ficaram fora da conta.");
  const p = C[ip], u = C[iu], ki = K[ip], kf = K[iu];
  const litros = C.slice(ip + 1, iu + 1).reduce(function (s, a) { return s + a.litros; }, 0);
  out.de = p.data; out.ate = u.data; out.litros = Math.round(litros * 10) / 10;
  if (p.data === u.data) { avisos.push("Os abastecimentos com km são do mesmo dia: precisa de dias diferentes para calcular."); return out; }
  const rod = kf.km - ki.km;
  out.km_rodado = rod;
  if (!(rod > 0)) { avisos.push("O km não andou entre o primeiro e o último abastecimento: confira as leituras de km."); return out; }
  const k = rod / litros, fx = faixaKml(veic);
  if (k < fx[0] || k > fx[1]) {
    avisos.push("Deu " + (Math.round(k * 10) / 10).toString().replace(".", ",") + " km/l, fora do normal para este tipo de veículo (" + fx[0] + " a " + fx[1] + "): provável abastecimento sem frota, sem litros ou km errado. O número não foi mostrado.");
    return out;
  }
  out.kml = Math.round(k * 100) / 100;
  if (iu - ip + 1 < 3) avisos.push("Conta feita com só " + (iu - ip + 1) + " abastecimentos: o número fica mais confiável com o tempo.");
  return out;
}

// lê o necessário para um veículo (2 consultas em lote) e calcula
export async function consumoDoBanco(db, frota, leituras) {
  const desde = somaDias(hojeBR(), -DIAS_CONSUMO - 1);
  let rs = [], v = null;
  try {
    const x = await db.batch([db.prepare("SELECT id, data, combustivel, litros, km, alerta FROM frota_abast WHERE frota = ?1 AND data >= ?2").bind(frota, desde),
      db.prepare("SELECT tipo, categoria, medidor FROM frota_veiculos WHERE frota = ?1").bind(frota)]);
    rs = x[0].results || []; v = (x[1].results || [])[0] || null;
  } catch (e) { rs = []; }
  return consumoVeiculo(rs, leituras, null, v);
}
