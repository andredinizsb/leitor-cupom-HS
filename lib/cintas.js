// HS Gestão · CINTAS E ACESSÓRIOS DE IÇAMENTO (21/12/2026). Leva o módulo da planilha (abas CINTAS, CIN_Inspecao, CIN_Movimentos, CIN_Cadastro) para o app.
// Regra de ouro: o app NUNCA aprova sozinho. O resultado da inspeção e a próxima data são sempre digitados pelo profissional responsável.
// Dono dos dados = a planilha (cadastro automático pelas NF, TAG PREFIXO-NF-nº). O app guarda uma cópia e as inspeções/movimentações feitas no celular,
// que a planilha puxa no "Atualizar tudo" (marcador [App INS-000123] / [App MOV-000123] na Observação, para nunca entrar duas vezes).
// Fotos: o celular manda a foto, ela fica no D1 SÓ de passagem; o robô do PC copia para Z:\ANDRE\HS GESTAO\1 - Planilha\Fotos Cintas\TAG.jpg e o app apaga os bytes.
// As regras de situação abaixo são as MESMAS fórmulas do cinCad (CIN_Cadastro!A8#) e da coluna Consistência (tCinMov), escritas em JS.
import { agora, txt } from "./aut.js";
import { assinarCaminho } from "./frota-pc.js";

export const PASTA_FOTOS = "\\\\192.168.1.223\\arquivos\\ANDRE\\HS GESTAO\\1 - Planilha\\Fotos Cintas";
export const AVISO_DIAS_PADRAO = 15;
export const LOCAL_ESTOQUE = "Estoque central (barracão)";
export const PENDENTE = "Pendente levantamento físico";
export const TIPOS_INSP = ["Pré-uso (operador)", "Periódica documentada", "Extraordinária", "Levantamento + inspeção inicial"];
export const RESULTADOS = ["APROVADO", "QUARENTENA", "REPROVADO", "NÃO LOCALIZADO"];
export const IDENT = ["S", "N", "Ilegível"];
export const CHECK = ["OK", "NC", "N/A"];
export const TIPOS_MOV = ["Retirada", "Devolução", "Transferência", "Envio p/ inspeção externa", "Quarentena", "Baixa / descarte", "Extravio", "Ajuste"];
export const LOCAIS_FIXOS = [LOCAL_ESTOQUE, "Quarentena (área segregada)", "Obra / canteiro"];
// itens do checklist, na ordem das colunas da tCinInsp ("T ·" = cinta têxtil e conjunto de amarração; "M ·" = manilha, corrente, cabo e peças metálicas)
export const ITENS_T = ["Cortes", "Rasgos", "Perfurações", "Abrasão", "Desfiamento", "Costuras", "Olhais", "Calor / queima", "Ataque químico", "Contaminação", "Deformação", "Proteções / capas", "Catraca / ganchos", "Núcleo exposto (tubular)"];
export const ITENS_M = ["Deformação", "Trincas", "Desgaste", "Corrosão", "Pino / rosca", "Trava / lingueta", "Alongamento", "Identificação gravada", "Arames rompidos", "Redução de diâmetro", "Presilha / olhal", "Solda / calor", "Ganchos / elos"];
export const NORMAS_GERAIS = "NR-11 e NR-12; ABNT NBR 15637 (cintas têxteis de elevação), NBR 15883 (cintas de amarração), NBR 13541 (lingas de cabo de aço), NBR 15516 (lingas de corrente), NBR 13545 (manilhas) e manual do fabricante, sempre na edição vigente. Critério de descarte e periodicidade: conforme norma/fabricante.";
const NORMA_CAT = { "Cinta têxtil de elevação": "NR-11, NR-12, ABNT NBR 15637 e manual do fabricante (edição vigente)", "Conjunto de amarração": "NR-11, NR-12, ABNT NBR 15883 e manual do fabricante (edição vigente)",
  "Linga multi-pernas": "NR-11, NR-12, ABNT NBR 13541 (cabo de aço) ou 15516 (corrente) e manual do fabricante (edição vigente)", "Laço de cabo de aço": "NR-11, NR-12, ABNT NBR 13541 e manual do fabricante (edição vigente)",
  "Manilha": "NR-11, NR-12, ABNT NBR 13545 e manual do fabricante (edição vigente)" };
export function normaDe(cat) { return NORMA_CAT[cat] || "NR-11, NR-12 e manual do fabricante (edição vigente); classificação técnica da peça pendente"; }
export function tipoChecklist(cat) { return /têxtil|amarração/i.test(cat || "") ? "T" : /manilha|linga|laço|acessório/i.test(cat || "") ? "M" : "TM"; }
// Checklist por tipo de material (22/12, pedido do André). Cada item é [coluna da tCinInsp, texto na tela].
// Critérios vindos das normas citadas em NORMA_CAT e de material de fabricantes; o texto integral da ABNT não foi lido.
const T_FITA = [["T · Cortes", "Cortes"], ["T · Rasgos", "Rasgos"], ["T · Perfurações", "Furos"], ["T · Abrasão", "Desgaste / abrasão"], ["T · Desfiamento", "Desfiamento"], ["T · Costuras", "Costuras"],
  ["T · Calor / queima", "Calor ou respingo de solda"], ["T · Ataque químico", "Ataque químico"], ["T · Contaminação", "Sujeira / contaminação"], ["T · Deformação", "Nó ou deformação"], ["T · Proteções / capas", "Proteções / capas"]];
const ID_ETIQUETA = { pergunta: "A etiqueta do fabricante dá para ler?", sem: "Sem etiqueta legível", serie: "Nº série / lote" };
const CABO = [["M · Arames rompidos", "Arames rompidos"], ["M · Deformação", "Amassado, dobra ou nó"], ["M · Redução de diâmetro", "Cabo afinado"], ["M · Corrosão", "Corrosão"], ["M · Solda / calor", "Queimadura ou solda"],
  ["M · Presilha / olhal", "Presilha, olhal ou sapatilha"], ["M · Trincas", "Trinca"], ["M · Ganchos / elos", "Gancho ou anel danificado"], ["M · Trava / lingueta", "Trava do gancho"]];
const CORRENTE = [["M · Alongamento", "Elo alongado"], ["M · Desgaste", "Elo gasto (ref. 10%)"], ["M · Trincas", "Trinca"], ["M · Deformação", "Elo torcido ou amassado"], ["M · Corrosão", "Corrosão"], ["M · Solda / calor", "Solda, reparo ou calor"],
  ["M · Ganchos / elos", "Gancho aberto ou torto (ref. 10%)"], ["M · Trava / lingueta", "Trava do gancho"]];
const TEXTIL = T_FITA.concat([["T · Olhais", "Olhais"], ["T · Núcleo exposto (tubular)", "Núcleo exposto (tubular)"]]);
export const MODELOS = {
  cinta: Object.assign({ nome: "Cinta de elevação", comprimento: true, itens: TEXTIL }, ID_ETIQUETA),
  amarracao: Object.assign({ nome: "Cinta de amarração", comprimento: true, itens: T_FITA.concat([["T · Catraca / ganchos", "Catraca e ganchos"]]) }, ID_ETIQUETA),
  cabo: { nome: "Laço de cabo de aço", comprimento: true, pergunta: "Dá para ler a plaqueta ou a gravação na presilha?", sem: "Sem plaqueta ou gravação legível", serie: "Nº série / rastreio", itens: CABO.slice(0, 8) },
  linga: { nome: "Linga de várias pernas", comprimento: true, pergunta: "Dá para ler a plaqueta da linga?", sem: "Sem plaqueta legível", serie: "Nº série / rastreio", itens: [],
    materiais: [["Cabo de aço", CABO], ["Corrente", CORRENTE], ["Cinta têxtil", TEXTIL.concat([["T · Catraca / ganchos", "Ganchos"]])]] },
  manilha: { nome: "Manilha", comprimento: false, pergunta: "Dá para ler a gravação no corpo da manilha (fabricante e carga)?", sem: "Sem gravação legível", serie: "",   // manilha não tem série
    itens: [["M · Deformação", "Corpo aberto ou torto"], ["M · Trincas", "Trinca"], ["M · Desgaste", "Desgaste (ref. 10%)"], ["M · Corrosão", "Corrosão"], ["M · Pino / rosca", "Pino torto, rosca ruim ou pino trocado"], ["M · Solda / calor", "Solda, reparo ou calor"]] },
  outro: Object.assign({ nome: "Acessório", comprimento: true, itens: TEXTIL.concat(CABO) }, ID_ETIQUETA)
};
export function modeloDe(cat) { const c = String(cat || ""); return /amarração/i.test(c) ? "amarracao" : /têxtil/i.test(c) ? "cinta" : /linga/i.test(c) ? "linga" : /laço/i.test(c) ? "cabo" : /manilha/i.test(c) ? "manilha" : "outro"; }
// todas as colunas que valem para a categoria (metálicos: inclui "Identificação gravada", preenchida pela pergunta da identificação)
export function itensDe(cat) {
  const m = MODELOS[modeloDe(cat)], ok = {};
  m.itens.concat(...(m.materiais || []).map(function (x) { return x[1]; })).forEach(function (i) { ok[i[0]] = 1; });
  if (tipoChecklist(cat) !== "T") ok["M · Identificação gravada"] = 1;
  return TODOS_ITENS.filter(function (k) { return ok[k]; });
}
export const TODOS_ITENS = ITENS_T.map(function (n) { return "T · " + n; }).concat(ITENS_M.map(function (n) { return "M · " + n; }));

export function hojeBR() { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); }
export function ehData(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && isFinite(Date.parse(s + "T12:00:00Z")); }
function dias(a, b) { return Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 864e5); }
function brData(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; }
export function ehVeiculo(local) { return / • /.test(String(local || "")); }
export function normTag(t) { return String(t || "").trim().toUpperCase(); }
export function tagValida(t) { return /^[A-Z0-9][A-Z0-9-]{3,40}$/.test(t); }

// ---------- banco ----------
const SQL = [
  "CREATE TABLE IF NOT EXISTS cin_pecas (tag TEXT PRIMARY KEY, cat TEXT, subcat TEXT, uso TEXT, produto TEXT, nf TEXT, data_nf TEXT, fornecedor TEXT, cnpj TEXT, cod_fx TEXT, valor REAL, peca_linha TEXT, empresa TEXT, origem TEXT, foto INTEGER NOT NULL DEFAULT 0, plan_sit TEXT, plan_etapa TEXT, planilha_em TEXT, atualizado_em TEXT)",
  "CREATE TABLE IF NOT EXISTS cin_eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT NOT NULL, tag TEXT NOT NULL, data TEXT NOT NULL, ord INTEGER NOT NULL DEFAULT 0, origem TEXT NOT NULL, ref TEXT, dados TEXT, colaborador TEXT, criado_em TEXT, baixado_em TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_cin_ev_tag ON cin_eventos(tag, tipo)",
  "CREATE INDEX IF NOT EXISTS ix_cin_ev_pend ON cin_eventos(origem, baixado_em)",
  "CREATE TABLE IF NOT EXISTS cin_fotos (id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL, tipo TEXT, dados TEXT, tamanho INTEGER, quem TEXT, criado_em TEXT, arquivado_em TEXT, caminho TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_cin_fotos_tag ON cin_fotos(tag, arquivado_em)",
  "CREATE TABLE IF NOT EXISTS cin_param (chave TEXT PRIMARY KEY, valor TEXT)"
];
let pronto = null;
export async function garantirCintas(db) {
  if (pronto === db) return;
  for (const s of SQL) await db.prepare(s).run();
  pronto = db;
}
async function param(db, k) { const r = await db.prepare("SELECT valor FROM cin_param WHERE chave = ?1").bind(k).first(); return r ? r.valor : null; }
async function gravarParam(db, k, v) { await db.prepare("INSERT INTO cin_param (chave, valor) VALUES (?1, ?2) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(k, String(v)).run(); }

// ---------- regras (as fórmulas do cinCad, em JS) ----------
// ev: { tipo:'insp'|'mov', tag, data, ord, dados:{...} }. Mesma ordem das linhas da planilha: o ÚLTIMO a aparecer vence em empate de data.
function porOrdem(a, b) { return a.ord - b.ord || a.id - b.id; }
function ultimo(lista, filtro) { let r = null; for (const x of lista) if (filtro(x)) r = x; return r; }
export function consistOk(m) { return String((m.dados && m.dados.consist) || "").charAt(0) !== "⛔"; }

// estado da peça com os eventos conhecidos (peça = linha do cadastro). hoje: 'AAAA-MM-DD'
export function estadoPeca(insps, movs, hoje, aviso) {
  const I = insps.slice().sort(porOrdem), M = movs.slice().sort(porOrdem), av = aviso == null ? AVISO_DIAS_PADRAO : aviso;
  const dI = I.reduce(function (a, x) { return x.data > a ? x.data : a; }, "");
  const nb = function (k) { const r = ultimo(I, function (x) { return String(x.dados[k] || "") !== ""; }); return r ? String(r.dados[k]) : ""; };
  const emDI = dI ? ultimo(I, function (x) { return x.data === dI; }) : null;
  const res = emDI ? String(emDI.dados.resultado || "") : "", idn = emDI ? String(emDI.dados.ident || "") : "";
  const fab = nb("fabricante"), cap = nb("capacidade"), cmp = nb("comprimento"), ser = nb("serie"), fot = nb("foto");
  const px = (ultimo(I, function (x) { return x.dados.tipo !== "Pré-uso (operador)" && String(x.dados.proxima || "") !== ""; }) || { dados: {} }).dados.proxima || "";
  const locI = nb("local"), rLI = ultimo(I, function (x) { return String(x.dados.local || "") !== ""; }), dLI = rLI ? rLI.data : "";
  const Mok = M.filter(consistOk), comPara = Mok.filter(function (x) { return String(x.dados.para || "") !== ""; });
  const dM = comPara.reduce(function (a, x) { return x.data > a ? x.data : a; }, "");
  const locM = dM ? String(ultimo(comPara, function (x) { return x.data === dM; }).dados.para || "") : "";
  const dMt = Mok.reduce(function (a, x) { return x.data > a ? x.data : a; }, "");
  const tpM = dMt ? String(ultimo(Mok, function (x) { return x.data === dMt; }).dados.tipo || "") : "";
  const dPre = I.filter(function (x) { return x.dados.tipo === "Pré-uso (operador)"; }).reduce(function (a, x) { return x.data > a ? x.data : a; }, "");
  const dNP = I.filter(function (x) { return x.dados.tipo !== "Pré-uso (operador)"; }).reduce(function (a, x) { return x.data > a ? x.data : a; }, "");   // conferência = inspeção que NÃO é pré-uso
  const loc = !locM && !locI ? PENDENTE : (locM && (!locI || dM >= dLI)) ? locM : locI;
  const ge = function (a, b) { return (a || "") >= (b || ""); };   // data vazia = 0
  const dm0 = dMt, di0 = dI;
  let sit;
  if (tpM === "Baixa / descarte") sit = "BAIXADO / DESCARTADO";
  else if (tpM === "Extravio" && dm0 && ge(dm0, di0)) sit = "NÃO LOCALIZADO";
  else if (res === "NÃO LOCALIZADO") sit = "NÃO LOCALIZADO";
  else if (res === "REPROVADO") sit = "REPROVADO – BLOQUEADO";
  else if (res === "QUARENTENA" || (tpM === "Quarentena" && ge(dm0, di0))) sit = "QUARENTENA – BLOQUEADO";
  else if (tpM === "Envio p/ inspeção externa" && ge(dm0, di0)) sit = "EM INSPEÇÃO EXTERNA – BLOQUEADO";
  else if (!dI) sit = "PENDENTE LEVANTAMENTO FÍSICO";
  else if (res === "") sit = "AGUARDANDO RESULTADO – BLOQUEADO";
  else if (idn !== "S") sit = "SEM IDENTIFICAÇÃO DO FABRICANTE – BLOQUEADO";
  else if (px === "") sit = "SEM INSPEÇÃO PERIÓDICA – BLOQUEADO";
  else if (px < hoje) sit = "INSPEÇÃO VENCIDA – BLOQUEADO";
  else if (dias(px, hoje) <= av) sit = "APROVADO – INSPEÇÃO A VENCER";
  else sit = "APROVADO – LIBERADO";
  // atenção: no Excel a comparação "dm>=di" de uma data 0 (sem movimento) com di>0 dá FALSO, e com di=0 dá VERDADEIRO. O "dm0 &&" acima cobre o Extravio; Quarentena/Envio sem movimento nunca chegam aqui (tpM vazio).
  const lib = sit.slice(0, 8) === "APROVADO" ? "SIM" : "NÃO";
  const acaoDe = {
    "PENDENTE LEVANTAMENTO FÍSICO": "Localizar a peça, etiquetar com a TAG e fazer a 1ª inspeção",
    "APROVADO – LIBERADO": "—",
    "APROVADO – INSPEÇÃO A VENCER": "Agendar a inspeção até " + brData(px),
    "INSPEÇÃO VENCIDA – BLOQUEADO": "Não usar: fazer a inspeção periódica",
    "SEM INSPEÇÃO PERIÓDICA – BLOQUEADO": "Fazer a inspeção periódica com o profissional",
    "AGUARDANDO RESULTADO – BLOQUEADO": "Preencher o resultado da inspeção",
    "SEM IDENTIFICAÇÃO DO FABRICANTE – BLOQUEADO": "Não usar: sem etiqueta do fabricante (avaliar descarte)",
    "REPROVADO – BLOQUEADO": "Inutilizar e registrar Baixa / descarte",
    "QUARENTENA – BLOQUEADO": "Separar e aguardar a avaliação do profissional",
    "EM INSPEÇÃO EXTERNA – BLOQUEADO": "Aguardar o retorno da inspeção externa",
    "NÃO LOCALIZADO": "Procurar; se não achar, registrar Extravio"
  };
  const acao = acaoDe[sit] || "—";
  // fluxo de controle (5 etapas). Mesma regra da fórmula cinEtapa (CIN_Config!BN6#).
  const sai = tpM === "Retirada" || tpM === "Transferência" || tpM === "" || tpM === "Ajuste";
  const campo = sai && (tpM === "Retirada" || ehVeiculo(loc));
  let etapa;
  if (sit === "BAIXADO / DESCARTADO" || sit === "NÃO LOCALIZADO") etapa = "Baixa / perda";
  else if (sit === "PENDENTE LEVANTAMENTO FÍSICO") etapa = "Levantamento físico pendente";
  else if (campo) etapa = dPre && dPre >= dMt ? "3 · Em utilização (pré-uso feito)" : "2 · Retirada (aguardando pré-uso)";
  else if (tpM === "Devolução" && dNP < dMt) etapa = "4 · Devolvida (aguardando conferência)";
  else if (lib === "SIM") etapa = "1 · Estoque central (aprovada e disponível)";
  else etapa = "5 · Inspeção e armazenamento (bloqueada)";
  const ultI = emDI ? emDI : null;
  return { fabricante: fab || PENDENTE, capacidade: cap || PENDENTE, comprimento: cmp || "Pendente", serie: ser || "Pendente", ident: idn || "Pendente",
    ult_insp: dI || "", resultado: res, proxima: px, local: loc, situacao: sit, liberado: lib, acao: acao, etapa: etapa, foto_arq: fot,
    ult_tipo: ultI ? String(ultI.dados.tipo || "") : "", ult_prof: ultI ? String(ultI.dados.profissional || "") : "",
    ult_mov_data: dMt, ult_mov_tipo: tpM, n_insp: I.length, laudo: nb("laudo") };
}
export function grupo(sit) {
  if (sit.slice(0, 8) === "APROVADO") return /A VENCER/.test(sit) ? "A vencer" : "Liberadas";
  if (sit === "PENDENTE LEVANTAMENTO FÍSICO") return "Pendente levantamento";
  if (sit === "BAIXADO / DESCARTADO" || sit === "NÃO LOCALIZADO") return "Não localizadas / baixadas";
  return "Bloqueadas";
}
export const ORDEM_GRUPO = { "Bloqueadas": 1, "A vencer": 2, "Liberadas": 3, "Pendente levantamento": 4, "Não localizadas / baixadas": 5 };

// por que a peça NÃO pode sair (Retirada/Transferência) agora. null = pode.
export function motivoNaoSai(e, hojeIso) {
  if (e.n_insp === 0) return "⛔ BLOQUEIO: peça sem inspeção (faça a 1ª inspeção)";
  if (e.resultado === "REPROVADO") return "⛔ BLOQUEIO: peça REPROVADA não pode sair";
  if (e.resultado === "QUARENTENA" || e.resultado === "NÃO LOCALIZADO" || e.resultado === "") return "⛔ BLOQUEIO: peça em quarentena ou sem resultado";
  if (e.ident !== "S") return "⛔ BLOQUEIO: sem identificação do fabricante";
  if (!e.proxima || e.proxima < hojeIso) return "⛔ BLOQUEIO: sem inspeção periódica válida nesta data";
  return null;
}
// Consistência de uma movimentação (mesma fórmula da coluna Consistência da tCinMov). insps/movs = eventos da peça ANTERIORES a esta movimentação.
export function consistencia(mv, insps, movsAntes, cadastrada) {
  const tp = mv.tipo || "", dt = mv.data, sai = tp === "Retirada" || tp === "Transferência";
  if (!cadastrada) return "⚠ TAG não cadastrada";
  if (!tp) return "⚠ Informe o tipo";
  if (!dt) return "⚠ Informe a data";
  const bx = movsAntes.filter(function (x) { return x.dados.tipo === "Baixa / descarte" || x.dados.tipo === "Extravio"; }).length;
  if (bx > 0 && tp !== "Devolução" && tp !== "Ajuste") return "⛔ BLOQUEIO: peça baixada/extraviada";
  if ((sai || tp === "Devolução") && !mv.para) return "⚠ Informe o destino (Para)";
  if (sai) {
    const ate = insps.filter(function (x) { return x.data <= dt; }).sort(porOrdem);
    if (!ate.length) return "⛔ BLOQUEIO: peça sem inspeção (faça a 1ª inspeção)";
    const ld = ate.reduce(function (a, x) { return x.data > a ? x.data : a; }, ""), ult = ultimo(ate, function (x) { return x.data === ld; });
    const res = String(ult.dados.resultado || ""), idn = String(ult.dados.ident || "");
    const px = (ultimo(ate, function (x) { return x.dados.tipo !== "Pré-uso (operador)" && String(x.dados.proxima || "") !== ""; }) || { dados: {} }).dados.proxima || "";
    if (res === "REPROVADO") return "⛔ BLOQUEIO: peça REPROVADA não pode sair";
    if (res === "QUARENTENA" || res === "NÃO LOCALIZADO" || res === "") return "⛔ BLOQUEIO: peça em quarentena ou sem resultado";
    if (idn !== "S") return "⛔ BLOQUEIO: sem identificação do fabricante";
    if (!px || px < dt) return "⛔ BLOQUEIO: sem inspeção periódica válida nesta data";
    const de6 = String(mv.de || "").slice(0, 6), pa6 = String(mv.para || "").slice(0, 6);
    if (tp === "Retirada" && / • /.test(de6) && de6 !== pa6) return "⚠ Já está em " + mv.de + ": registre Transferência";
  }
  return "OK";
}

// ---------- leitura ----------
// 22/12: o nome do veículo passou a ser "062 • PLACA • Munck". Registros antigos (com o modelo) são mostrados com o nome atual da planilha, pelo número da frota.
export function nomeAtual(locais) {
  const m = {}; (locais || []).forEach(function (x) { const k = /^(\d{3}) • /.exec(x); if (k) m[k[1]] = x; });
  return function (d) { ["local", "para", "de"].forEach(function (c) { const k = /^(\d{3}) • /.exec(d[c] || ""); if (k && m[k[1]]) d[c] = m[k[1]]; if (d[c] === "Estoque central (almoxarifado)") d[c] = LOCAL_ESTOQUE; }); return d; };
}
function lerJson(s) { try { const v = JSON.parse(s || "{}"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } }
export async function carregarTudo(db) {
  await garantirCintas(db);
  const r = await Promise.all([db.prepare("SELECT * FROM cin_pecas ORDER BY tag").all(), db.prepare("SELECT id, tipo, tag, data, ord, origem, ref, dados, colaborador, criado_em, baixado_em FROM cin_eventos ORDER BY ord, id").all(), param(db, "aviso_dias"), param(db, "planilha_em"), locaisLista(db)]);
  const porTag = {}, atual = nomeAtual(r[4]);
  for (const e of r[1].results || []) {
    const x = { id: e.id, tipo: e.tipo, tag: e.tag, data: e.data, ord: e.origem === "app" ? 1e6 + e.id : e.ord, origem: e.origem, ref: e.ref, dados: atual(lerJson(e.dados)), colaborador: e.colaborador, criado_em: e.criado_em, baixado_em: e.baixado_em };
    (porTag[e.tag] = porTag[e.tag] || { insp: [], mov: [] })[e.tipo === "insp" ? "insp" : "mov"].push(x);
  }
  return { pecas: r[0].results || [], eventos: porTag, aviso: r[2] != null ? parseInt(r[2], 10) : AVISO_DIAS_PADRAO, planilha_em: r[3] || null };
}
export function montarPeca(p, ev, hoje, aviso) {
  const e = estadoPeca((ev && ev.insp) || [], (ev && ev.mov) || [], hoje, aviso);
  return Object.assign({ tag: p.tag, cat: p.cat, subcat: p.subcat, uso: p.uso, produto: p.produto, nf: p.nf, data_nf: p.data_nf, fornecedor: p.fornecedor, valor: p.valor, peca_linha: p.peca_linha, empresa: p.empresa, origem: p.origem,
    foto: !!p.foto, grupo: grupo(e.situacao), bloqueio_saida: motivoNaoSai(e, hoje) }, e);
}
export async function locaisLista(db) { try { return JSON.parse((await param(db, "locais")) || "[]"); } catch (e) { return []; } }
export async function listaPecas(db) {
  const t = await carregarTudo(db), hoje = hojeBR();
  return { hoje: hoje, aviso: t.aviso, planilha_em: t.planilha_em, pecas: t.pecas.map(function (p) { return montarPeca(p, t.eventos[p.tag], hoje, t.aviso); }), _t: t };
}
export function slim(p) {
  return { tag: p.tag, cat: p.cat, produto: p.produto, nf: p.nf, data_nf: p.data_nf, fornecedor: p.fornecedor, valor: p.valor, peca_linha: p.peca_linha, foto: p.foto, grupo: p.grupo,
    fab: p.fabricante, cap: p.capacidade, cmp: p.comprimento, ser: p.serie, ident: p.ident, ult: p.ult_insp, res: p.resultado, prox: p.proxima, local: p.local, sit: p.situacao, lib: p.liberado,
    acao: p.acao, etapa: p.etapa, bloq: p.bloqueio_saida, ult_tipo: p.ult_tipo, ult_prof: p.ult_prof, ult_mov: p.ult_mov_tipo, ult_mov_data: p.ult_mov_data, lau: p.laudo || "" };
}
export function filtrosDe(pecas) {
  const u = function (k) { const o = {}; pecas.forEach(function (p) { if (p[k]) o[p[k]] = 1; }); return Object.keys(o).sort(function (a, b) { return a.localeCompare(b, "pt-BR"); }); };
  return { locais: u("local"), categorias: u("cat"), fornecedores: u("fornecedor") };
}
// indicadores (cards do painel). A máscara (local, categoria, fornecedor/NF) vale para os cards; a situação só filtra a lista.
export function mascara(p, f) {
  const fl = f.local || "", fc = f.cat || "", fb = String(f.forn || "").trim();
  if (fl && fl !== "Todos" && p.local !== fl) return false;
  if (fc && fc !== "Todas" && p.cat !== fc) return false;
  if (fb && fb !== "Todos os fornecedores") {
    const forn = String(p.fornecedor || ""), exato = forn === fb;
    if (!exato && !(String(p.nf || "") === fb || forn.toLowerCase().indexOf(fb.toLowerCase()) >= 0)) return false;
  }
  return true;
}
export function indicadores(L) {
  const n = function (f) { return L.filter(f).length; }, v = function (f) { return L.filter(f).reduce(function (a, p) { return a + (Number(p.valor) || 0); }, 0); };
  const bloq = function (p) { return p.liberado === "NÃO" && p.situacao !== "PENDENTE LEVANTAMENTO FÍSICO" && p.situacao !== "BAIXADO / DESCARTADO" && p.situacao !== "NÃO LOCALIZADO"; };
  const perd = function (p) { return p.situacao === "BAIXADO / DESCARTADO" || p.situacao === "NÃO LOCALIZADO" || p.situacao === "REPROVADO – BLOQUEADO"; };
  const dts = L.map(function (p) { return p.data_nf || ""; }).sort(), ult = dts.length ? dts[dts.length - 1] : "";
  const pu = ult ? L.filter(function (p) { return p.data_nf === ult; })[0] : null;
  return { pecas: L.length, liberadas: n(function (p) { return p.liberado === "SIM"; }), a_vencer: n(function (p) { return /A VENCER/.test(p.situacao); }), bloqueadas: n(bloq),
    pendentes: n(function (p) { return p.situacao === "PENDENTE LEVANTAMENTO FÍSICO"; }), perdidas: n(function (p) { return p.situacao === "BAIXADO / DESCARTADO" || p.situacao === "NÃO LOCALIZADO"; }),
    valor: v(function () { return true; }), valor_perdido: v(perd), ultima_nf: pu ? { nf: pu.nf, data: pu.data_nf, fornecedor: pu.fornecedor } : null };
}
export const ETAPAS = ["1 · Estoque central (aprovada e disponível)", "2 · Retirada (aguardando pré-uso)", "3 · Em utilização (pré-uso feito)", "4 · Devolvida (aguardando conferência)", "5 · Inspeção e armazenamento (bloqueada)", "Levantamento físico pendente", "Baixa / perda"];
export function porEtapa(L) { const o = {}; ETAPAS.forEach(function (e) { o[e] = 0; }); L.forEach(function (p) { o[p.etapa] = (o[p.etapa] || 0) + 1; }); return o; }

// peças de um veículo (local começa com "064 • "). frota = 3 dígitos.
export function pecasDoVeiculo(L, frota) { const k = String(frota) + " • "; return L.filter(function (p) { return String(p.local || "").indexOf(k) === 0; }); }

// ---------- gravação (celular) ----------
function limpar(v, n) { return txt(v, n || 120); }
function dadosInsp(d, cat) {
  const o = { tipo: d.tipo, local: limpar(d.local, 120), fabricante: limpar(d.fabricante, 80), capacidade: limpar(d.capacidade, 40), comprimento: limpar(d.comprimento, 20), serie: limpar(d.serie, 60), ident: d.ident,
    resultado: d.resultado, proxima: d.proxima || "", profissional: limpar(d.profissional, 80), qualificacao: limpar(d.qualificacao, 120), laudo: limpar(d.laudo, 120), obs: limpar(d.obs, 400), checks: {} };
  const ok = {}; itensDe(cat).forEach(function (k) { ok[k] = 1; });
  Object.keys(d.checks || {}).forEach(function (k) { if (ok[k] && CHECK.indexOf(d.checks[k]) >= 0) o.checks[k] = d.checks[k]; });
  return o;
}
export async function eventosDe(db, tag) {
  const r = await db.prepare("SELECT id, tipo, tag, data, ord, origem, ref, dados, colaborador, criado_em, baixado_em FROM cin_eventos WHERE tag = ?1 ORDER BY ord, id").bind(tag).all();
  const out = { insp: [], mov: [] }, atual = nomeAtual(await locaisLista(db));
  for (const e of r.results || []) { const x = { id: e.id, tipo: e.tipo, tag: e.tag, data: e.data, ord: e.origem === "app" ? 1e6 + e.id : e.ord, origem: e.origem, ref: e.ref, dados: atual(lerJson(e.dados)), colaborador: e.colaborador, criado_em: e.criado_em, baixado_em: e.baixado_em }; out[e.tipo === "insp" ? "insp" : "mov"].push(x); }
  return out;
}
async function pecaDe(db, tag) { return db.prepare("SELECT * FROM cin_pecas WHERE tag = ?1").bind(tag).first(); }
async function refDo(db, tipo, id) { const ref = (tipo === "insp" ? "INS-" : "MOV-") + String(id).padStart(6, "0"); await db.prepare("UPDATE cin_eventos SET ref = ?2 WHERE id = ?1").bind(id, ref).run(); return ref; }

export async function gravarInspecao(env, d, quem) {
  const db = env.DB; await garantirCintas(db);
  const tag = normTag(d.tag), p = tagValida(tag) ? await pecaDe(db, tag) : null;
  if (!p) return { status: 400, erro: "tag", msg: "Esta TAG não está no cadastro da planilha. Escolha a peça na lista." };
  if (TIPOS_INSP.indexOf(d.tipo) < 0) return { status: 400, erro: "tipo", msg: "Escolha o tipo de inspeção." };
  if (RESULTADOS.indexOf(d.resultado) < 0) return { status: 400, erro: "resultado", msg: "O resultado é sempre do profissional: escolha Aprovado, Quarentena, Reprovado ou Não localizado. O app não aprova sozinho." };
  if (IDENT.indexOf(d.ident) < 0) return { status: 400, erro: "ident", msg: "Informe se a identificação do fabricante está legível (S, N ou Ilegível)." };
  const prof = limpar(d.profissional, 80);
  if (!prof) return { status: 400, erro: "profissional", msg: d.tipo === "Pré-uso (operador)" ? "Informe quem fez a verificação." : "Informe o profissional responsável pela inspeção." };
  const hoje = hojeBR(), data = ehData(d.data) ? d.data : hoje;
  if (data > hoje) return { status: 400, erro: "data", msg: "A data da inspeção não pode ser no futuro." };
  const prx = d.proxima ? String(d.proxima) : "";
  if (prx && !ehData(prx)) return { status: 400, erro: "proxima", msg: "Data da próxima inspeção inválida." };
  const pre = d.tipo === "Pré-uso (operador)";
  if (!pre && d.resultado === "APROVADO" && !prx) return { status: 400, erro: "proxima", msg: "Informe a data da próxima inspeção definida pelo profissional (o app não sugere prazo)." };
  if (!pre && d.resultado === "APROVADO" && prx && prx <= data) return { status: 400, erro: "proxima", msg: "A próxima inspeção precisa ser depois da data desta inspeção." };
  const o = dadosInsp(Object.assign({}, d, { proxima: pre ? "" : prx }), p.cat);
  const nc = Object.keys(o.checks).filter(function (k) { return o.checks[k] === "NC"; });
  if (pre && nc.length && !o.obs) return { status: 400, erro: "obs", msg: "Você marcou NC. Descreva a anormalidade no campo de observação para avisar o responsável." };
  if (pre && d.resultado !== "APROVADO" && !o.obs) return { status: 400, erro: "obs", msg: "Descreva a anormalidade encontrada." };
  const primeira = (await db.prepare("SELECT COUNT(*) AS n FROM cin_eventos WHERE tag = ?1 AND tipo = 'insp'").bind(tag).first()).n === 0;
  if (primeira && o.ident === "S" && (!o.fabricante || !o.capacidade)) return { status: 400, erro: "etiqueta", msg: "Na 1ª inspeção copie da etiqueta o fabricante e a capacidade (e, se tiver, comprimento e série). Se a etiqueta não existe ou está ilegível, marque N ou Ilegível." };
  const r = await db.prepare("INSERT INTO cin_eventos (tipo, tag, data, ord, origem, dados, colaborador, criado_em) VALUES ('insp', ?1, ?2, 0, 'app', ?3, ?4, ?5) RETURNING id").bind(tag, data, JSON.stringify(o), quem, agora()).first();
  const ref = await refDo(db, "insp", r.id);
  const ev = await eventosDe(db, tag), e = estadoPeca(ev.insp, ev.mov, hoje, await avisoDias(db));
  return { ok: true, ref: ref, tag: tag, situacao: e.situacao, liberado: e.liberado, acao: e.acao, etapa: e.etapa, avisos: nc.length ? [nc.length + " item(ns) NC. Confira se o resultado escolhido é o do profissional."] : [], peca: slim(montarPeca(p, ev, hoje, await avisoDias(db))) };
}
async function avisoDias(db) { const a = await param(db, "aviso_dias"); return a != null ? parseInt(a, 10) : AVISO_DIAS_PADRAO; }

export async function gravarMovimento(env, d, quem) {
  const db = env.DB; await garantirCintas(db);
  const tag = normTag(d.tag), p = tagValida(tag) ? await pecaDe(db, tag) : null;
  if (!p) return { status: 400, erro: "tag", msg: "Esta TAG não está no cadastro da planilha. Escolha a peça na lista." };
  if (TIPOS_MOV.indexOf(d.tipo) < 0) return { status: 400, erro: "tipo", msg: "Escolha o tipo de movimentação." };
  const hoje = hojeBR(), data = ehData(d.data) ? d.data : hoje;
  if (data > hoje) return { status: 400, erro: "data", msg: "A data não pode ser no futuro." };
  const ev = await eventosDe(db, tag), av = await avisoDias(db), antes = estadoPeca(ev.insp, ev.mov, data, av);
  // destino automático nos tipos que não pedem escolha
  const mv = { tipo: d.tipo, data: data, de: limpar(d.de, 120) || (antes.local === PENDENTE ? "" : antes.local), para: limpar(d.para, 120), obra: limpar(d.obra, 60), responsavel: limpar(d.responsavel, 80), registrado_por: quem, obs: limpar(d.obs, 400) };
  if (d.tipo === "Quarentena" && !mv.para) mv.para = "Quarentena (área segregada)";
  if (d.tipo === "Envio p/ inspeção externa" && !mv.para) mv.para = "Em inspeção externa";
  if ((d.tipo === "Baixa / descarte" || d.tipo === "Extravio") && !mv.obs) return { status: 400, erro: "obs", msg: d.tipo === "Extravio" ? "Conte onde e quando a peça foi vista pela última vez." : "Informe o motivo da baixa/descarte." };
  if ((d.tipo === "Retirada" || d.tipo === "Transferência") && !mv.responsavel) return { status: 400, erro: "responsavel", msg: "Informe quem está retirando a peça (o munqueiro)." };
  if (d.tipo === "Retirada" && !mv.obra && !/ • /.test(mv.para)) return { status: 400, erro: "destino", msg: "Escolha o veículo/equipamento que vai usar a peça." };
  const c = consistencia(mv, ev.insp, ev.mov, true);
  if (c.charAt(0) === "⛔") return { status: 409, erro: "bloqueio", msg: c.replace(/^⛔ /, "") + ".", consistencia: c };
  if (c.charAt(0) === "⚠" && !d.confirmar) return { status: 409, erro: "aviso", msg: c.replace(/^⚠ /, "") + ".", consistencia: c, pede_confirmacao: /^⚠ Já está/.test(c) };
  if (c.charAt(0) === "⚠" && !/^⚠ Já está/.test(c)) return { status: 400, erro: "dados", msg: c.replace(/^⚠ /, "") + "." };
  mv.consist = c;
  const r = await db.prepare("INSERT INTO cin_eventos (tipo, tag, data, ord, origem, dados, colaborador, criado_em) VALUES ('mov', ?1, ?2, 0, 'app', ?3, ?4, ?5) RETURNING id").bind(tag, data, JSON.stringify(mv), quem, agora()).first();
  const ref = await refDo(db, "mov", r.id);
  const ev2 = await eventosDe(db, tag), e = estadoPeca(ev2.insp, ev2.mov, hoje, av);
  return { ok: true, ref: ref, tag: tag, situacao: e.situacao, liberado: e.liberado, local: e.local, etapa: e.etapa, consistencia: c, peca: slim(montarPeca(p, ev2, hoje, av)) };
}

// foto: fica no D1 só até o robô do PC copiar para o servidor
export const MAX_FOTO_B64 = 700000;
export async function gravarFoto(env, d, quem) {
  const db = env.DB; await garantirCintas(db);
  const tag = normTag(d.tag), p = tagValida(tag) ? await pecaDe(db, tag) : null;
  if (!p) return { status: 400, erro: "tag", msg: "Esta TAG não está no cadastro da planilha." };
  const m = /^data:(image\/jpeg|image\/png);base64,([A-Za-z0-9+/=]+)$/.exec(String(d.dados || ""));
  if (!m) return { status: 400, erro: "foto", msg: "Tire a foto da peça." };
  if (m[2].length > MAX_FOTO_B64) return { status: 400, erro: "foto", msg: "A foto ficou grande demais. Tire de novo." };
  const n = (await db.prepare("SELECT COUNT(*) AS n FROM cin_fotos WHERE arquivado_em IS NULL").first()).n;
  if (n >= 300) return { status: 503, erro: "fila_cheia", msg: "Há fotos demais esperando o computador do escritório. Tente mais tarde." };
  const tam = Math.floor(m[2].length * 3 / 4);
  const r = await db.prepare("INSERT INTO cin_fotos (tag, tipo, dados, tamanho, quem, criado_em) VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING id").bind(tag, m[1], m[2], tam, quem, agora()).first();
  await db.prepare("UPDATE cin_pecas SET foto = 1 WHERE tag = ?1").bind(tag).run();
  return { ok: true, id: r.id, tag: tag, msg: "Foto enviada. O computador do escritório guarda no servidor." };
}
export async function bytesFotoPendente(db, tag) {
  const r = await db.prepare("SELECT tipo, dados FROM cin_fotos WHERE tag = ?1 AND dados IS NOT NULL ORDER BY id DESC LIMIT 1").bind(tag).first();
  return r || null;
}
// link curto (5 min) para a foto no servidor do escritório (reaproveita a rota /frota-arquivo do servidor local, que confere o HMAC e as pastas)
export async function linkFoto(env, tag) {
  if (!env.NFCE_TOKEN) return null;
  const caminho = PASTA_FOTOS + "\\" + tag + ".jpg", exp = Math.floor(Date.now() / 1000) + 300;
  return String(env.NFCE_URL || "https://nfce.hsgestao.app").replace(/\/+$/, "") + "/frota-arquivo?caminho=" + encodeURIComponent(caminho) + "&t=" + exp + "." + await assinarCaminho(env.NFCE_TOKEN, caminho, exp);
}

// ---------- robô do PC (fotos) ----------
export async function fotosParaArquivar(db) {
  await garantirCintas(db);
  const r = await db.prepare("SELECT id, tag, tipo, tamanho, criado_em FROM cin_fotos WHERE arquivado_em IS NULL AND dados IS NOT NULL ORDER BY id LIMIT 60").all();
  return { ok: true, itens: r.results || [], pasta: PASTA_FOTOS };
}
export async function bytesFoto(db, id) {
  const r = await db.prepare("SELECT tipo, dados FROM cin_fotos WHERE id = ?1 AND dados IS NOT NULL").bind(id).first();
  if (!r) return null;
  const bin = atob(r.dados), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return { tipo: r.tipo, bytes: b };
}
export async function confirmarFoto(db, id, caminho, tamanho) {
  const r = await db.prepare("SELECT id, tag, tamanho FROM cin_fotos WHERE id = ?1").bind(id).first();
  if (!r) return { status: 404, j: { ok: false, erro: "nao_encontrado" } };
  if (tamanho != null && r.tamanho != null && Math.abs(Number(tamanho) - r.tamanho) > 4) return { status: 409, j: { ok: false, erro: "tamanho", msg: "O tamanho copiado não confere." } };
  await db.prepare("UPDATE cin_fotos SET arquivado_em = ?2, caminho = ?3, dados = NULL WHERE id = ?1").bind(id, agora(), String(caminho || "").slice(0, 300)).run();
  await db.prepare("UPDATE cin_pecas SET foto = 1 WHERE tag = ?1").bind(r.tag).run();
  return { status: 200, j: { ok: true, apagado: true, tag: r.tag } };
}
export async function atualizarFotosServidor(db, tags) {
  await garantirCintas(db);
  const set = {}; (tags || []).forEach(function (t) { set[normTag(t)] = 1; });
  const pend = await db.prepare("SELECT DISTINCT tag FROM cin_fotos WHERE arquivado_em IS NULL AND dados IS NOT NULL").all();
  (pend.results || []).forEach(function (x) { set[x.tag] = 1; });
  const r = await db.prepare("SELECT tag, foto FROM cin_pecas").all(), ops = [];
  for (const p of r.results || []) { const f = set[p.tag] ? 1 : 0; if (f !== p.foto) ops.push(db.prepare("UPDATE cin_pecas SET foto = ?2 WHERE tag = ?1").bind(p.tag, f)); }
  for (let i = 0; i < ops.length; i += 90) await db.batch(ops.slice(i, i + 90));
  return { ok: true, mudou: ops.length };
}

// ---------- planilha → app ----------
// pecas: linhas na ordem das 27 colunas do cinCad. Até 400 por chamada; completo=true (último lote) remove do app as TAGs que sumiram do cadastro (sem eventos de app).
const CAMPOS = ["tag", "cat", "subcat", "uso", "produto", "nf", "data_nf", "fornecedor", "cnpj", "cod_fx", "valor", "peca_linha", "empresa", "origem"];
export async function importarPecas(db, d) {
  await garantirCintas(db);
  const itens = Array.isArray(d.itens) ? d.itens.slice(0, 500) : [];
  if (d.aviso_dias != null && isFinite(parseInt(d.aviso_dias, 10))) await gravarParam(db, "aviso_dias", parseInt(d.aviso_dias, 10));
  if (Array.isArray(d.locais) && d.locais.length) await gravarParam(db, "locais", JSON.stringify(d.locais.map(function (x) { return String(x).slice(0, 120); }).slice(0, 200)));
  const ops = [], quando = agora(), vistas = [];
  let nValidas = 0;
  for (const it of itens) {
    const tag = normTag(it[0]); if (!tagValida(tag)) continue;
    nValidas++; vistas.push(tag);
    const v = CAMPOS.map(function (k, i) { return i === 10 ? (isFinite(Number(it[i])) ? Number(it[i]) : 0) : (it[i] == null ? "" : String(it[i])); });
    ops.push(db.prepare("INSERT INTO cin_pecas (tag, cat, subcat, uso, produto, nf, data_nf, fornecedor, cnpj, cod_fx, valor, peca_linha, empresa, origem, plan_sit, plan_etapa, planilha_em, atualizado_em) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?17) " +
      "ON CONFLICT(tag) DO UPDATE SET cat=excluded.cat, subcat=excluded.subcat, uso=excluded.uso, produto=excluded.produto, nf=excluded.nf, data_nf=excluded.data_nf, fornecedor=excluded.fornecedor, cnpj=excluded.cnpj, cod_fx=excluded.cod_fx, valor=excluded.valor, peca_linha=excluded.peca_linha, empresa=excluded.empresa, origem=excluded.origem, plan_sit=excluded.plan_sit, plan_etapa=excluded.plan_etapa, planilha_em=excluded.planilha_em, atualizado_em=excluded.atualizado_em")
      .bind(...v, it[23] == null ? "" : String(it[23]), it[27] == null ? "" : String(it[27]), quando));
  }
  for (let i = 0; i < ops.length; i += 90) await db.batch(ops.slice(i, i + 90));
  let removidas = 0;
  if (d.completo && d.todas && Array.isArray(d.todas)) {
    const keep = {}; d.todas.forEach(function (t) { keep[normTag(t)] = 1; });
    const r = await db.prepare("SELECT p.tag FROM cin_pecas p WHERE NOT EXISTS (SELECT 1 FROM cin_eventos e WHERE e.tag = p.tag AND e.origem = 'app')").all();
    const sumiram = (r.results || []).filter(function (x) { return !keep[x.tag]; }).map(function (x) { return x.tag; });
    for (let i = 0; i < sumiram.length; i += 90) await db.batch(sumiram.slice(i, i + 90).map(function (t) { return db.prepare("DELETE FROM cin_pecas WHERE tag = ?1").bind(t); }));
    removidas = sumiram.length;
  }
  if (d.completo) await gravarParam(db, "planilha_em", quando);
  return { ok: true, tipo: "pecas", recebidos: itens.length, gravados: nValidas, removidas: removidas };
}
// eventos que estão na planilha (tCinInsp / tCinMov). Substitui TODOS os de origem 'planilha'. Linha com marcador [App INS-000123] já é do app: ignorada.
export async function importarEventos(db, d) {
  await garantirCintas(db);
  const insp = Array.isArray(d.insp) ? d.insp : [], mov = Array.isArray(d.mov) ? d.mov : [], ops = [], quando = agora();
  const marcadas = [];
  let ord = 0, ign = 0;
  const tem = /\[App ((?:INS|MOV)-\d{6})\]/;
  for (const x of insp) {
    const m = tem.exec(String(x.obs || "")); if (m) { marcadas.push(m[1]); ign++; continue; }
    const tag = normTag(x.tag); if (!tagValida(tag) || !ehData(x.data)) { ign++; continue; }
    ord++;
    ops.push(db.prepare("INSERT INTO cin_eventos (tipo, tag, data, ord, origem, dados, criado_em, baixado_em) VALUES ('insp', ?1, ?2, ?3, 'planilha', ?4, ?5, ?5)").bind(tag, x.data, ord, JSON.stringify({ tipo: String(x.tipo || ""), local: String(x.local || ""), fabricante: String(x.fabricante || ""), capacidade: String(x.capacidade || ""), comprimento: String(x.comprimento || ""), serie: String(x.serie || ""), ident: String(x.ident || ""), resultado: String(x.resultado || ""), proxima: ehData(x.proxima) ? x.proxima : "", profissional: String(x.profissional || ""), qualificacao: String(x.qualificacao || ""), laudo: String(x.laudo || ""), foto: String(x.foto || ""), obs: String(x.obs || "").slice(0, 400), checks: x.checks && typeof x.checks === "object" ? x.checks : {} }), quando));
  }
  for (const x of mov) {
    const m = tem.exec(String(x.obs || "")); if (m) { marcadas.push(m[1]); ign++; continue; }
    const tag = normTag(x.tag); if (!tagValida(tag) || !ehData(x.data)) { ign++; continue; }
    ord++;
    ops.push(db.prepare("INSERT INTO cin_eventos (tipo, tag, data, ord, origem, dados, criado_em, baixado_em) VALUES ('mov', ?1, ?2, ?3, 'planilha', ?4, ?5, ?5)").bind(tag, x.data, ord, JSON.stringify({ tipo: String(x.tipo || ""), de: String(x.de || ""), para: String(x.para || ""), obra: String(x.obra || ""), responsavel: String(x.responsavel || ""), registrado_por: String(x.registrado_por || ""), obs: String(x.obs || "").slice(0, 400), consist: String(x.consist || "") }), quando));
  }
  await db.prepare("DELETE FROM cin_eventos WHERE origem = 'planilha'").run();
  for (let i = 0; i < ops.length; i += 90) await db.batch(ops.slice(i, i + 90));
  // o que a planilha já puxou (marcador na Observação) fica "baixado" mesmo que o VBA tenha caído antes de confirmar
  let baixados = 0;
  for (const ref of marcadas) { const r = await db.prepare("UPDATE cin_eventos SET baixado_em = ?2 WHERE origem = 'app' AND ref = ?1 AND baixado_em IS NULL RETURNING id").bind(ref, quando).first(); if (r) baixados++; }
  return { ok: true, tipo: "eventos", insp: insp.length, mov: mov.length, gravados: ops.length, ignorados: ign, baixados_por_marcador: baixados };
}
// confere a situação calculada aqui com a que a planilha calculou: diferença = bug (a planilha vence, mas avisa)
export async function conferirComPlanilha(db) {
  const t = await carregarTudo(db), hoje = hojeBR(), dif = [];
  for (const p of t.pecas) {
    const evs = t.eventos[p.tag];
    const jaNaPlanilha = function (x) { return x.origem !== "app" || !!x.baixado_em; };   // evento do celular que a planilha já puxou conta; o que ainda não puxou, não
    const semApp = { insp: ((evs && evs.insp) || []).filter(jaNaPlanilha), mov: ((evs && evs.mov) || []).filter(jaNaPlanilha) };
    const e = estadoPeca(semApp.insp, semApp.mov, hoje, t.aviso);
    if (p.plan_sit && (e.situacao !== p.plan_sit || (p.plan_etapa && e.etapa !== p.plan_etapa))) dif.push({ tag: p.tag, app: e.situacao + " / " + e.etapa, planilha: p.plan_sit + " / " + (p.plan_etapa || "") });
  }
  return dif;
}
// app → planilha: eventos do celular que a planilha ainda não puxou, em TSV (sem tabs/quebras no texto)
const T = function (s) { return String(s == null ? "" : s).replace(/[\t\r\n]+/g, " ").trim(); };
export async function pendentesParaPlanilha(db) {
  await garantirCintas(db);
  const r = await db.prepare("SELECT e.id, e.tipo, e.tag, e.data, e.ref, e.dados, p.produto, p.nf, p.cat FROM cin_eventos e LEFT JOIN cin_pecas p ON p.tag = e.tag WHERE e.origem = 'app' AND e.baixado_em IS NULL ORDER BY e.id").all();
  const linhas = [];
  for (const e of r.results || []) {
    const d = lerJson(e.dados);
    if (e.tipo === "insp") {
      const ch = Object.keys(d.checks || {}).map(function (k) { return k + "=" + d.checks[k]; }).join("|");
      linhas.push(["I", e.ref, e.data, e.tag, d.tipo, d.local, d.fabricante, d.capacidade, d.comprimento, d.serie, d.ident, d.resultado, d.proxima, d.profissional, d.qualificacao, d.laudo, d.foto || "", d.obs, ch, e.produto || "", e.nf || "", e.cat || ""].map(T).join("\t"));
    } else {
      linhas.push(["M", e.ref, e.data, e.tag, d.tipo, d.de, d.para, d.obra, d.responsavel, d.registrado_por, d.obs, e.produto || "", e.nf || "", ""].map(T).join("\t"));
    }
  }
  return linhas;
}
export async function baixarRefs(db, refs) {
  await garantirCintas(db);
  let n = 0; const q = agora();
  for (const ref of (refs || []).slice(0, 200)) { if (!/^(INS|MOV)-\d{6}$/.test(ref)) continue; const r = await db.prepare("UPDATE cin_eventos SET baixado_em = ?2 WHERE origem = 'app' AND ref = ?1 AND baixado_em IS NULL RETURNING id").bind(ref, q).first(); if (r) n++; }
  return { ok: true, baixados: n };
}
export async function pendentesQtde(db) { const r = await db.prepare("SELECT COUNT(*) AS n FROM cin_eventos WHERE origem = 'app' AND baixado_em IS NULL").first(); return r ? r.n : 0; }

// resumo da peça para a tela de detalhe: histórico (inspeções e movimentações) e o último checklist
export function historico(ev) {
  const insp = (ev.insp || []).slice().sort(function (a, b) { return a.data < b.data ? 1 : a.data > b.data ? -1 : b.ord - a.ord; }).map(function (x) {
    return { ref: x.ref, data: x.data, tipo: x.dados.tipo, resultado: x.dados.resultado, proxima: x.dados.proxima, profissional: x.dados.profissional, ident: x.dados.ident, obs: x.dados.obs, checks: x.dados.checks || {}, origem: x.origem, local: x.dados.local };
  });
  const mov = (ev.mov || []).slice().sort(function (a, b) { return a.data < b.data ? 1 : a.data > b.data ? -1 : b.ord - a.ord; }).map(function (x) {
    return { ref: x.ref, data: x.data, tipo: x.dados.tipo, de: x.dados.de, para: x.dados.para, obra: x.dados.obra, responsavel: x.dados.responsavel, obs: x.dados.obs, consist: x.dados.consist, origem: x.origem };
  });
  return { insp: insp, mov: mov };
}
export function resumoChecks(checks) {
  const k = Object.keys(checks || {}); let ok = 0, nc = 0, na = 0; const ncs = [];
  k.forEach(function (n) { const v = checks[n]; if (v === "OK") ok++; else if (v === "NC") { nc++; ncs.push(n); } else if (v === "N/A") na++; });
  return { ok: ok, nc: nc, na: na, itens_nc: ncs };
}
// painel "Materiais de Elevação de Carga" de um Munck: peças com foto, NF, vencimento, condição, última inspeção e conformidades
export function painelElevacao(t, frota, hoje) {
  const L = pecasDoVeiculo(t.pecas.map(function (p) { return montarPeca(p, t.eventos[p.tag], hoje, t.aviso); }), frota);
  return L.map(function (p) {
    const ev = t.eventos[p.tag] || { insp: [] }, h = historico(ev), u = h.insp[0] || null, rc = u ? resumoChecks(u.checks) : null;
    return { tag: p.tag, cat: p.cat, produto: p.produto, nf: p.nf, data_nf: p.data_nf, fornecedor: p.fornecedor, foto: p.foto, situacao: p.situacao, liberado: p.liberado, grupo: p.grupo, acao: p.acao, vencimento: p.proxima,
      dias_para_vencer: p.proxima ? dias(p.proxima, hoje) : null, ult_insp: p.ult_insp, ult_resultado: p.resultado, ult_tipo: p.ult_tipo, profissional: p.ult_prof, checks: rc, fabricante: p.fabricante, capacidade: p.capacidade, comprimento: p.comprimento, serie: p.serie, norma: normaDe(p.cat), etapa: p.etapa };
  });
}
