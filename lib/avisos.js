// Avisos automáticos de vencimento da frota (14/12/2026): o que vence e quais aparelhos ligaram a notificação.
// Quem envia é o robô do computador do escritório (HSGestao\ia\avisos.mjs), uma vez por dia útil: notificação + e-mail.
import { agora } from "./aut.js";
import { garantirFrota, carregarFrota, situacaoValidade, dataIso, difDias, nivelDocVencido, norm, normFrota } from "./frota-base.js";
import { textoVeiculo } from "./frota-lista.js";
export const CHAVE_PUBLICA = "BP5hiIy-SW7oO8wZr6LpVlhRVK6qpTRNOLPdFyKv_gdNj6QB6nnjd2kKYB4hWo3S-XhkohxMi6XDVj7lyWOmgDE";   // a parte secreta fica só no computador do escritório

const SQL = "CREATE TABLE IF NOT EXISTS avisos_push (id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, quem TEXT, aparelho TEXT, criado_em TEXT, enviado_em TEXT)";
// só os serviços de notificação dos navegadores (o robô não manda nada para outro endereço)
const SERVICOS = /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)\//;
let pronto = null;
async function garantir(db) { if (pronto !== db) { await db.prepare(SQL).run(); pronto = db; } }

export async function ligar(db, s, quem, aparelho) {
  const k = (s && s.keys) || {}, ok = s && typeof s.endpoint === "string" && s.endpoint.length < 1000 && SERVICOS.test(s.endpoint) && /^[\w-]{80,100}$/.test(k.p256dh || "") && /^[\w-]{20,30}$/.test(k.auth || "");
  if (!ok) return { ok: false, erro: "inscricao", msg: "Este navegador não devolveu uma inscrição válida para avisos." };
  await garantir(db);
  await db.prepare("INSERT INTO avisos_push (endpoint, p256dh, auth, quem, aparelho, criado_em) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(endpoint) DO UPDATE SET p256dh = ?2, auth = ?3, quem = ?4, aparelho = ?5")
    .bind(s.endpoint, k.p256dh, k.auth, quem || null, String(aparelho || "").slice(0, 60), agora()).run();
  return { ok: true };
}
export async function desligar(db, endpoint) { await garantir(db); await db.prepare("DELETE FROM avisos_push WHERE endpoint = ?1").bind(String(endpoint || "")).run(); return { ok: true }; }
export async function inscricoes(db) { await garantir(db); return (await db.prepare("SELECT id, endpoint, p256dh, auth, CASE WHEN enviado_em IS NULL THEN 1 ELSE 0 END AS novo FROM avisos_push ORDER BY id LIMIT 200").all()).results || []; }
export async function resultadoEnvio(db, d) {
  await garantir(db);
  const ids = function (l) { return (Array.isArray(l) ? l : []).map(Number).filter(Number.isInteger).slice(0, 200); }, st = [];
  ids(d.sumiram).forEach(function (i) { st.push(db.prepare("DELETE FROM avisos_push WHERE id = ?1").bind(i)); });
  ids(d.enviados).forEach(function (i) { st.push(db.prepare("UPDATE avisos_push SET enviado_em = ?2 WHERE id = ?1").bind(i, agora())); });
  if (st.length) await db.batch(st.slice(0, 200));
  return { ok: true };
}

function faixa(dias) { return dias < 0 ? "vencido" : dias <= 1 ? "1" : dias <= 7 ? "7" : dias <= 15 ? "15" : "30"; }
function prazo(dias) { return dias < 0 ? "vencido há " + Math.abs(dias) + (dias === -1 ? " dia" : " dias") : dias === 0 ? "vence hoje" : dias === 1 ? "vence amanhã" : "vence em " + dias + " dias"; }
// documento renovado: se há outro igual do mesmo veículo com vencimento mais novo, o antigo não gera aviso
export function semRenovados(docs) {
  const novo = {}, k = function (d) { return norm(d.documento); };
  docs.forEach(function (d) { const v = dataIso(d.vencimento); if (v && (!novo[k(d)] || v > novo[k(d)])) novo[k(d)] = v; });
  return docs.filter(function (d) { return dataIso(d.vencimento) === novo[k(d)]; });
}

// -> { hoje, itens: [{ chave, frota, veiculo, tipo, item, dias, faixa, nivel, texto }] }  (vencidos e os dos próximos 30 dias, do pior para o melhor)
export async function vencimentos(db) {
  await garantirFrota(db);
  const r = await carregarFrota(db, {}), hoje = r.hoje, L = [], conhecidas = {};
  const porData = function (o, venc, sem) {
    const s = situacaoValidade(venc, sem, hoje); if (s !== "vencido" && s !== "a_vencer") return;
    const d = dataIso(venc), dias = difDias(hoje, d);
    L.push(Object.assign(o, { chave: o.chave + "|" + d, dias: dias, vencimento: d, faixa: faixa(dias), nivel: dias < 0 ? o.nivel : "warn", texto: prazo(dias) }));
  };
  r.veiculos.forEach(function (v) {
    conhecidas[v.frota] = 1;
    if (v.status === "inativo" || v.ativo === 0) return;
    const b = { frota: v.frota, veiculo: textoVeiculo(v) };
    semRenovados(v._docs).forEach(function (d) { porData(Object.assign({ chave: "D" + d.id, tipo: "Documento", item: d.documento, nivel: nivelDocVencido(v, d) }, b), d.vencimento, d.sem_vencimento); });
    v._aces.forEach(function (a) { porData(Object.assign({ chave: "A" + a.id, tipo: "Acessório", item: [a.tipo, a.identificacao].filter(Boolean).join(" ") + " (inspeção)", nivel: "danger" }, b), a.validade, false); });
    v._prev.forEach(function (p) {
      if (p.situacao !== "vencida" && p.situacao !== "proxima") return;
      L.push(Object.assign({ chave: "P" + v.frota + "|" + norm(p.item) + "|" + ((p.ultima && p.ultima.numero) || ""), tipo: "Preventiva", item: p.item, dias: p.falta && p.falta.dias != null ? p.falta.dias : null,
        faixa: p.situacao === "vencida" ? "vencido" : "proxima", nivel: p.situacao === "vencida" ? "danger" : "warn", texto: p.motivo }, b));
    });
  });
  // documentos de equipamentos (sem nº de frota): laudos e calibrações
  const eq = (await db.prepare("SELECT id, frota, veiculo, documento, numero, vencimento, sem_vencimento FROM frota_docs WHERE ativo = 1").all()).results || [];
  eq.filter(function (d) { return !conhecidas[normFrota(d.frota)]; }).forEach(function (d) {
    porData({ chave: "D" + d.id, tipo: "Documento", item: [d.documento, d.numero].filter(Boolean).join(" · "), nivel: "danger", frota: "", veiculo: d.veiculo || "Equipamento" }, d.vencimento, d.sem_vencimento);
  });
  const o = function (x) { return x.faixa === "vencido" ? (x.nivel === "danger" ? 0 : 1) : 2; };
  L.sort(function (a, b) { return o(a) - o(b) || (a.dias == null ? 999 : a.dias) - (b.dias == null ? 999 : b.dias) || String(a.frota).localeCompare(String(b.frota)); });
  return { hoje: hoje, itens: L };
}
