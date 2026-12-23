// HS Gestão · login próprio da área de gestão: e-mail + código de uso único (tela /entrar/).
// Quem entra: e-mail liberado por um administrador em Gestão > Acessos (gestao_usuarios.situacao = 'ativo') ou da variável GESTAO_ADMINS.
// Quem manda (gestao_config.login_modo):
//   "access" (padrão) = vale o Cloudflare Access, como antes; o login novo só pode ser testado, não abre nada;
//   "app"             = vale SÓ a sessão deste login. Em qualquer dúvida ou erro de banco: recusa.
//   A variável LOGIN_GESTAO ("access" ou "app") no painel da Cloudflare manda por cima do banco (plano de volta).
// No banco ficam só os resumos (SHA-256) dos códigos, links e sessões.
import { usuarioAccess } from "./access.js";
import { agora } from "./aut.js";
import { PERFIS, listaEmails, listaPerfis, perfisDe, garantir as garantirAcessos } from "./acessos.js";

export const SESSAO_DIAS = 7, CODIGO_MIN = 10, LINK_HORAS = 24, MAX_TENTATIVAS = 5;
export const LIM = { ip_pedidos: 20, email_hora: 5, email_dia: 20, erros_ip_hora: 20, erros_email_dia: 20, envios_hora: 60, acesso_ip_hora: 5, acesso_dia: 20, pendentes: 50 };
const CK = "__Host-hs_sessao", CK_AP = "__Host-hs_aparelho", TODOS = Object.keys(PERFIS);

const SQL = [
  "CREATE TABLE IF NOT EXISTS gestao_usuarios (email TEXT PRIMARY KEY, nome TEXT, situacao TEXT NOT NULL, criado_em TEXT, decidido_em TEXT, decidido_por TEXT, ultimo_em TEXT)",
  "CREATE TABLE IF NOT EXISTS gestao_codigos (id TEXT PRIMARY KEY, tipo TEXT NOT NULL, email TEXT, hash TEXT, tentativas INTEGER NOT NULL DEFAULT 0, usado INTEGER NOT NULL DEFAULT 0, criado_em TEXT, expira TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS gestao_sessoes (hash TEXT PRIMARY KEY, email TEXT NOT NULL, criado_em TEXT, expira TEXT NOT NULL, ip TEXT, aparelho TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_gestao_sessoes_email ON gestao_sessoes(email)",
  "CREATE TABLE IF NOT EXISTS gestao_aparelhos (hash TEXT NOT NULL, email TEXT NOT NULL, criado_em TEXT, PRIMARY KEY (hash, email))",
  "CREATE TABLE IF NOT EXISTS gestao_login_log (id INTEGER PRIMARY KEY AUTOINCREMENT, em TEXT NOT NULL, situacao TEXT NOT NULL, email TEXT, ip TEXT, aparelho TEXT, origem TEXT, obs TEXT)",
  "CREATE INDEX IF NOT EXISTS ix_gestao_login_log ON gestao_login_log(em)"
];
let pronto = null;
export async function garantirLogin(db) {
  if (pronto === db) return;
  await garantirAcessos(db);
  await db.batch(SQL.map(function (s) { return db.prepare(s); }));
  pronto = db;
}

// ---- pequenos ajudantes ----
export async function resumo(s) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))));
  return Array.from(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
}
export function aleatorio(n) { const b = new Uint8Array(n || 32); crypto.getRandomValues(b); return Array.from(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
export function seisNumeros() {   // sem viés: descarta a sobra
  const n = new Uint32Array(1); do { crypto.getRandomValues(n); } while (n[0] >= 4294000000);
  return String(n[0] % 1000000).padStart(6, "0");
}
export function daquiA(min) { return new Date(Date.now() + min * 60000).toISOString(); }
export function haMin(min) { return new Date(Date.now() - min * 60000).toISOString(); }
export function normal(e) { return String(e || "").trim().toLowerCase(); }
export function cookie(request, nome) {
  const p = String(request.headers.get("Cookie") || "").split(/;\s*/).find(function (x) { return x.indexOf(nome + "=") === 0; });
  const v = p ? p.slice(nome.length + 1) : "";
  return /^[0-9a-f]{64}$/.test(v) ? v : "";
}
export function biscoito(nome, v, seg) { return nome + "=" + v + "; Path=/; Max-Age=" + seg + "; HttpOnly; Secure; SameSite=Lax"; }
export const COOKIES = { sessao: CK, aparelho: CK_AP };
export function aparelhoDe(request) {
  const u = String(request.headers.get("User-Agent") || "");
  return (/Android/.test(u) ? "Android" : /iPhone|iPad/.test(u) ? "iPhone" : /Windows/.test(u) ? "Windows" : /Mac/.test(u) ? "Mac" : "Outro") + " · " +
    (/Edg/.test(u) ? "Edge" : /Firefox/.test(u) ? "Firefox" : /Chrome|CriOS/.test(u) ? "Chrome" : /Safari/.test(u) ? "Safari" : "Outro");
}
// só caminhos da própria gestão (nunca outro site)
export function voltaSegura(v) { v = String(v || ""); return /^\/(gestao|api\/gestao)\/[^\\\s]*$/.test(v) && v.indexOf("//") < 0 && v.indexOf("..") < 0 ? v : "/gestao/painel/"; }

// ---- quem manda ----
export async function modoLogin(env) {
  if (env.LOGIN_GESTAO === "app" || env.LOGIN_GESTAO === "access") return env.LOGIN_GESTAO;
  if (!env.DB) return "access";
  try {
    const r = await env.DB.prepare("SELECT valor FROM gestao_config WHERE chave = 'login_modo'").first();
    return r && r.valor === "app" ? "app" : "access";
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return "access";
    throw e;
  }
}

// e-mail pode entrar? (administrador fixo ou liberado)
export async function liberado(env, email) {
  if (listaEmails(env.GESTAO_ADMINS).includes(email)) return true;
  const r = await env.DB.prepare("SELECT situacao FROM gestao_usuarios WHERE email = ?1").bind(email).first();
  return !!r && r.situacao === "ativo";
}

// sessão válida -> { email, perfis, admin } ; senão null. Uma consulta só, a cada chamada: bloquear alguém vale na hora.
export async function usuarioSessao(request, env) {
  const t = cookie(request, CK);
  if (!t || !env.DB) return null;
  const r = await env.DB.prepare("SELECT s.email, u.situacao, p.perfis FROM gestao_sessoes s LEFT JOIN gestao_usuarios u ON u.email = s.email LEFT JOIN gestao_perfis p ON p.email = s.email WHERE s.hash = ?1 AND s.expira > ?2")
    .bind(await resumo(t), new Date().toISOString()).first();
  if (!r) return null;
  if (listaEmails(env.GESTAO_ADMINS).includes(r.email)) return { email: r.email, perfis: TODOS.slice(), admin: true, fonte: "GESTAO_ADMINS" };
  if (r.situacao !== "ativo") return null;
  const p = listaPerfis(r.perfis);
  return p.includes("admin") ? { email: r.email, perfis: TODOS.slice(), admin: true } : { email: r.email, perfis: p, admin: false };
}

// usada pelos dois _middleware: { quem, acesso, modo } ou { quem: null, modo }
export async function identificar(request, env, jaSei) {
  const modo = jaSei || await modoLogin(env);
  if (modo === "app") { const s = await usuarioSessao(request, env); return s ? { quem: s.email, acesso: s, modo: modo } : { quem: null, modo: modo }; }
  const q = await usuarioAccess(request, env);
  return q ? { quem: q, acesso: await perfisDe(env, q), modo: modo } : { quem: null, modo: modo };
}

// endereço reserva do projeto (*.pages.dev): a gestão só atende em hsgestao.app
export function hostReserva(url) { return /\.pages\.dev$/i.test(url.hostname); }
export function irParaLogin(url) {
  return new Response(null, { status: 302, headers: { Location: "/entrar/?volta=" + encodeURIComponent(voltaSegura(url.pathname + url.search)), "Cache-Control": "no-store" } });
}

export function log(db, request, situacao, email, obs, origem) {
  return db.prepare("INSERT INTO gestao_login_log (em, situacao, email, ip, aparelho, origem, obs) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(new Date().toISOString(), situacao, email || null, request.headers.get("CF-Connecting-IP") || "?", aparelhoDe(request), origem || null, obs || null);
}

// administradores que conseguem mesmo entrar pelo login novo
export async function adminsAtivos(db) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM gestao_perfis p JOIN gestao_usuarios u ON u.email = p.email AND u.situacao = 'ativo' WHERE ',' || p.perfis || ',' LIKE '%,admin,%'").first();
  return (r && r.n) || 0;
}

// quem entra na lista do e-mail diário também ganha entrada na gestão, SÓ CONSULTA. Só vale na hora se quem salvou é administrador;
// de outra pessoa vira pedido pendente em Acessos. Nunca muda perfil de quem já tem, nem desbloqueia ninguém.
export async function liberarConsulta(db, request, emails, quem, admin) {
  await garantirLogin(db);
  const q = agora(), r = { liberados: [], pendentes: [], bloqueados: [] };
  for (const e of emails) {
    const m = await db.prepare(admin
      ? "INSERT INTO gestao_usuarios (email, situacao, criado_em, decidido_em, decidido_por) VALUES (?1, 'ativo', ?2, ?2, ?3) ON CONFLICT(email) DO UPDATE SET situacao = 'ativo', decidido_em = ?2, decidido_por = ?3 WHERE situacao = 'pendente' RETURNING situacao"
      : "INSERT INTO gestao_usuarios (email, situacao, criado_em, decidido_por) VALUES (?1, 'pendente', ?2, ?3) ON CONFLICT(email) DO NOTHING RETURNING situacao").bind(e, q, quem).first();
    if (m) await log(db, request, admin ? "liberar" : "pediu_acesso", e, "por " + quem + ": e-mail diário, só consulta").run();
    const s = m || await db.prepare("SELECT situacao FROM gestao_usuarios WHERE email = ?1").bind(e).first();
    r[s.situacao === "ativo" ? "liberados" : s.situacao === "pendente" ? "pendentes" : "bloqueados"].push(e);
  }
  return r;
}

// link de entrada (uma vez, 24 h) para mandar pelo WhatsApp quando o e-mail falhar
export async function criarLink(db, email) {
  const t = aleatorio(32);
  await db.batch([
    db.prepare("UPDATE gestao_codigos SET usado = 1 WHERE tipo = 'link' AND email = ?1").bind(email),
    db.prepare("INSERT INTO gestao_codigos (id, tipo, email, criado_em, expira) VALUES (?1, 'link', ?2, ?3, ?4)").bind(await resumo(t), email, agora(), daquiA(LINK_HORAS * 60))
  ]);
  return "https://hsgestao.app/entrar/#link=" + t;
}
