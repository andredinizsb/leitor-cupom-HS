// Relatório gerencial de cintas e acessórios de içamento (PDF feito pelo robô do PC, igual aos outros relatórios).
// Só junta o que já está no app/planilha: não aprova nem classifica nada. Gráficos em SVG puro (sem biblioteca).
import { EMPRESAS } from "./relatorio.js";
import { ETAPAS, indicadores, porEtapa, NORMAS_GERAIS, LOCAL_ESTOQUE, ehVeiculo } from "./cintas.js";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const brl = (n) => "R$ " + (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dt = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ""); return m ? m[3] + "/" + m[2] + "/" + m[1] : (s || "—"); };
const dias = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
const COR = { Liberadas: "#15803D", "A vencer": "#B45309", Bloqueadas: "#B91C1C", "Pendente levantamento": "#5A6472", "Não localizadas / baixadas": "#0E1217" };
const GRUPOS = Object.keys(COR);

function barras(itens, larg) {   // itens: [{rot, v, cor}] -> SVG de barras horizontais
  const max = Math.max(1, ...itens.map((i) => i.v)), h = 22, W = larg || 640, L = 270;
  const linhas = itens.map((i, k) => {
    const w = Math.round((W - L - 60) * i.v / max);
    return '<text x="0" y="' + (k * h + 15) + '" font-size="11" fill="#0E1217">' + esc(String(i.rot).slice(0, 52)) + '</text><rect x="' + L + '" y="' + (k * h + 3) + '" width="' + Math.max(w, i.v ? 2 : 0) + '" height="14" rx="3" fill="' + (i.cor || "#00A0E7") + '"/><text x="' + (L + w + 6) + '" y="' + (k * h + 15) + '" font-size="11" font-weight="700">' + i.v + "</text>";
  }).join("");
  return '<svg viewBox="0 0 ' + W + " " + (itens.length * h + 4) + '" width="100%" role="img">' + linhas + "</svg>";
}
function pilha(L) {   // barra única empilhada por grupo
  const tot = Math.max(1, L.length); let x = 0; const W = 640;
  const seg = GRUPOS.map((g) => { const n = L.filter((p) => p.grupo === g).length, w = W * n / tot, r = n ? '<rect x="' + x + '" y="0" width="' + w + '" height="26" fill="' + COR[g] + '"/>' : ""; x += w; return r; }).join("");
  const leg = GRUPOS.map((g, k) => '<rect x="' + (k % 3) * 215 + '" y="' + (38 + Math.floor(k / 3) * 18) + '" width="10" height="10" fill="' + COR[g] + '"/><text x="' + ((k % 3) * 215 + 15) + '" y="' + (47 + Math.floor(k / 3) * 18) + '" font-size="10.5">' + esc(g) + ": " + L.filter((p) => p.grupo === g).length + "</text>").join("");
  return '<svg viewBox="0 0 ' + W + ' 82" width="100%" role="img">' + seg + leg + "</svg>";
}
function tabela(cab, linhas, cls) {
  return '<table class="tb ' + (cls || "") + '"><thead><tr>' + cab.map((c) => "<th>" + esc(c) + "</th>").join("") + "</tr></thead><tbody>" +
    (linhas.length ? linhas.map((l) => "<tr>" + l.map((c) => "<td>" + (typeof c === "object" && c ? c.h : esc(c)) + "</td>").join("") + "</tr>").join("") : '<tr><td colspan="' + cab.length + '" class="vz">Nada a listar.</td></tr>') + "</tbody></table>";
}
const sel = (p) => { const c = COR[p.grupo] || "#5A6472"; return { h: '<span class="sel" style="background:' + c + '">' + esc(String(p.situacao || "").replace(/ – .*/, "")) + "</span>" }; };

export function relatorioCintasHtml(pecas, hoje, op) {
  op = op || {}; const emp = EMPRESAS.HS, base = String(op.base || "https://hsgestao.app").replace(/\/+$/, "");
  const I = indicadores(pecas), E = porEtapa(pecas), n = pecas.length;
  // por local (veículo / estoque / quarentena...)
  const loc = {}; pecas.forEach((p) => { const k = p.local || "(sem local)"; (loc[k] = loc[k] || []).push(p); });
  const locais = Object.keys(loc).sort((a, b) => (ehVeiculo(b) - ehVeiculo(a)) || a.localeCompare(b, "pt-BR"));
  const cnt = (L, g) => L.filter((p) => p.grupo === g).length;
  const porLocal = locais.map((k) => [k, loc[k].length, cnt(loc[k], "Liberadas"), cnt(loc[k], "A vencer"), cnt(loc[k], "Bloqueadas"), cnt(loc[k], "Pendente levantamento"), cnt(loc[k], "Não localizadas / baixadas"), brl(loc[k].reduce((a, p) => a + (Number(p.valor) || 0), 0))]);
  // por fornecedor + NF
  const fn = {}; pecas.forEach((p) => { const k = (p.fornecedor || "—") + "|" + (p.nf || "Sem NF"); (fn[k] = fn[k] || { f: p.fornecedor || "—", nf: p.nf || "Sem NF", d: p.data_nf, L: [] }).L.push(p); });
  const porNF = Object.values(fn).sort((a, b) => (b.d || "").localeCompare(a.d || "")).map((x) => [x.f, x.nf, dt(x.d), x.L.length, cnt(x.L, "Liberadas"), x.L.length - cnt(x.L, "Liberadas"), brl(x.L.reduce((a, p) => a + (Number(p.valor) || 0), 0))]);
  // pendências: bloqueadas + a vencer + sem inspeção
  const pend = pecas.filter((p) => p.grupo === "Bloqueadas" || p.grupo === "A vencer").sort((a, b) => (a.grupo === b.grupo ? 0 : a.grupo === "Bloqueadas" ? -1 : 1) || (a.proxima || "").localeCompare(b.proxima || ""));
  const perdas = pecas.filter((p) => p.grupo === "Não localizadas / baixadas" || /REPROVADO/.test(p.situacao || ""));
  const venc = pecas.filter((p) => p.proxima && p.grupo !== "Não localizadas / baixadas").map((p) => ({ p, d: dias(hoje, p.proxima) })).filter((x) => x.d <= 60).sort((a, b) => a.d - b.d);
  const pendLev = pecas.filter((p) => p.grupo === "Pendente levantamento").length;
  const css = "@page{size:A4;margin:0}*{box-sizing:border-box}body{font:11.5px/1.45 Arial,Helvetica,sans-serif;color:#0E1217;margin:0}h1{font-size:20px;margin:6px 0 2px}h2{font-size:13.5px;margin:16px 0 6px;color:#005F8A;border-bottom:2px solid #00A0E7;padding-bottom:2px}" +
    "header{display:grid;grid-template-columns:90px 1fr auto;gap:12px;align-items:center;border-bottom:1px solid #D5DCE3;padding-bottom:8px}header img{width:84px}.emp b{display:block;font-size:12px}.emp span{display:block;font-size:9.5px;color:#5A6472}.doc{text-align:right}.doc small{display:block;font-size:9.5px;color:#5A6472}.doc b{font-size:13px}" +
    ".faixa{height:4px;background:linear-gradient(90deg,#00A0E7 0 70%,#E30613 70% 85%,#FFD500 85%);margin:0 0 6px}.kpi{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:8px 0}.kpi div{border:1px solid #D5DCE3;border-radius:8px;padding:7px 10px;break-inside:avoid}.kpi small{display:block;font-size:9px;color:#5A6472;text-transform:uppercase;letter-spacing:.05em}.kpi b{font-size:18px}" +
    ".tb{width:100%;border-collapse:collapse;font-size:10px;margin:4px 0}.tb th{background:#EEF2F6;text-align:left;padding:4px 5px;border:1px solid #D5DCE3}.tb td{padding:3px 5px;border:1px solid #E6EBF0;vertical-align:top}.tb tr{break-inside:avoid}.vz{color:#5A6472;text-align:center}.sel{color:#fff;border-radius:9px;padding:1px 7px;font-size:9px;white-space:nowrap;display:inline-block}" +
    ".nota{background:#F0FAFF;border-left:3px solid #00A0E7;padding:6px 9px;font-size:10px;margin:8px 0}.alerta{background:#FEF3C7;border-left:3px solid #B45309;padding:6px 9px;font-size:10px;margin:8px 0}.dois{display:grid;grid-template-columns:1fr 1fr;gap:14px}footer{margin-top:14px;font-size:9px;color:#5A6472;display:flex;justify-content:space-between}.folha{padding:0}";
  const hdr = '<header><img src="' + esc(base + emp.logo) + '" alt=""><div class="emp"><b>' + esc(emp.razao) + "</b><span>CNPJ " + esc(emp.cnpj) + " · CREA " + esc(emp.crea) + "</span><span>" + esc(emp.endereco) + '</span></div><div class="doc"><small>Relatório gerencial</small><b>Materiais de içamento</b><small>Posição de ' + esc(dt(hoje)) + "</small></div></header>";
  const kpi = [["Peças cadastradas", I.pecas], ["Liberadas para uso", I.liberadas], ["A vencer (" + 15 + " d)", I.a_vencer], ["Bloqueadas", I.bloqueadas], ["Pendente levantamento físico", I.pendentes], ["Baixadas / não localizadas", I.perdidas], ["Valor cadastrado", brl(I.valor)], ["Valor em perda / reprovado", brl(I.valor_perdido)]];
  const nf = I.ultima_nf ? "NF " + I.ultima_nf.nf + " · " + dt(I.ultima_nf.data) + " · " + I.ultima_nf.fornecedor : "—";
  const body = hdr + '<div class="faixa"></div><h1>Materiais de Içamento: situação do estoque e dos caminhões</h1>' +
    '<div class="nota">Este relatório reúne o que está registrado na planilha e no app (inspeções e movimentações). <b>O app não aprova peças</b>: a aprovação é sempre do profissional que inspeciona. Última NF cadastrada: ' + esc(nf) + ".</div>" +
    '<div class="kpi">' + kpi.map((k) => "<div><small>" + esc(k[0]) + "</small><b>" + esc(k[1]) + "</b></div>").join("") + "</div>" +
    "<h2>1. Situação geral</h2>" + pilha(pecas) +
    (pendLev ? '<div class="alerta"><b>' + pendLev + " peças ainda sem levantamento físico</b> (sem fabricante, capacidade ou identificação conferidos). Enquanto não forem inspecionadas, não podem sair do estoque.</div>" : "") +
    "<h2>2. Fluxo de controle (5 etapas)</h2>" + barras(ETAPAS.map((e, k) => ({ rot: e, v: E[e] || 0, cor: k < 5 ? "#0071A3" : k === 5 ? "#5A6472" : "#0E1217" }))) +
    "<h2>3. Situação por veículo / local</h2>" + tabela(["Local", "Peças", "Liberadas", "A vencer", "Bloqueadas", "Pendente", "Baixa/perda", "Valor"], porLocal) +
    "<h2>4. Por fornecedor e nota fiscal</h2>" + tabela(["Fornecedor", "NF", "Data", "Peças", "Liberadas", "Não liberadas", "Valor"], porNF) +
    "<h2>5. Pendências (o que fazer)</h2>" + tabela(["TAG", "Peça", "Local", "Situação", "Próx. inspeção", "O que fazer"], pend.map((p) => [p.tag, p.produto, p.local, sel(p), dt(p.proxima), p.acao])) +
    "<h2>6. Perdas e reprovações</h2>" + tabela(["TAG", "Peça", "NF", "Situação", "Último local", "Valor"], perdas.map((p) => [p.tag, p.produto, p.nf, sel(p), p.local, brl(p.valor)])) +
    "<h2>7. Vencimentos (vencidas e próximos 60 dias)</h2>" + tabela(["TAG", "Peça", "Local", "Vence em", "Dias", "Situação"], venc.map((x) => [x.p.tag, x.p.produto, x.p.local, dt(x.p.proxima), x.d < 0 ? "vencida há " + (-x.d) : x.d, sel(x.p)])) +
    '<h2>8. Base técnica</h2><div class="nota">' + esc(NORMAS_GERAIS) + " Os critérios de aceitação e descarte seguem a norma e o manual do fabricante; este relatório não os substitui. Dados não levantados aparecem como “Pendente levantamento físico”.</div>" +
    "<footer><span>Materiais de Içamento · app HS Gestão</span><span>Gerado em " + esc(dt(hoje)) + "</span></footer>";
  return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório de Materiais de Içamento ' + esc(hoje) + "</title><style>" + css + '</style></head><body><div class="folha">' + body + "</div></body></html>";
}
