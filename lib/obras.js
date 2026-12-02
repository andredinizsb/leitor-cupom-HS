// HS Gestão · cadastro oficial de obras (aba CadObras / tObrasOficial da planilha) guardado no D1, tabela "obras".
// A planilha manda a lista inteira no "Atualizar tudo" (POST /api/obras/importar) e os apps leem em GET /api/obras.
// Campos para os apps (iguais ao antigo obras.json): n = nº da obra, e = empresa (HS/MC), c = cliente, d = descrição, a = 1 (em andamento).
export const SQL_OBRAS = "CREATE TABLE IF NOT EXISTS obras (ordem INTEGER PRIMARY KEY, numero TEXT NOT NULL, empresa TEXT, cliente TEXT, descricao TEXT, situacao TEXT, atualizado_em TEXT)";

export function emAndamento(situacao) { return /^em andamento/i.test(String(situacao == null ? "" : situacao).trim()); }

function paraApp(r) { return { n: r.numero, e: r.empresa || "", c: r.cliente || "", d: r.descricao || "", a: emAndamento(r.situacao) ? 1 : 0 }; }

// lista do D1; todas = false -> só "Em andamento". Devolve null se o banco/tabela não existe ou está vazio (quem chama usa o obras.json).
export async function obrasDoBanco(env, todas) {
  if (!env || !env.DB) return null;
  try {
    const rs = await env.DB.prepare("SELECT numero, empresa, cliente, descricao, situacao FROM obras ORDER BY ordem").all();
    const L = (rs.results || []).filter((r) => todas || emAndamento(r.situacao)).map(paraApp);
    return L.length ? L : null;
  } catch (e) { return null; }
}

// reserva: o arquivo fixo /obras.json do site (gerado pela macro GerarObrasApp)
export async function obrasDoArquivo(env, request) {
  try {
    const u = new URL("/obras.json", request.url);
    const r = env.ASSETS ? await env.ASSETS.fetch(new Request(u)) : await fetch(u);
    const j = await r.json();
    return Array.isArray(j) ? j : [];
  } catch (e) { return []; }
}
