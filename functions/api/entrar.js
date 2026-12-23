// /api/entrar — login próprio da gestão (tela /entrar/). Aberta ao público: tudo aqui tem limite e resposta igual para e-mail que existe ou não.
// GET                              -> { modo, eu? }
// POST {acao:"codigo", email}      -> { desafio } e, se o e-mail for liberado, manda o código de 6 números
// POST {acao:"entrar", desafio, codigo} | {acao:"link", token} -> abre a sessão (cookie HttpOnly)
// POST {acao:"pedir", email, nome} -> pedido de acesso; só vale depois que um administrador liberar em Gestão > Acessos
// POST {acao:"sair"}
import { resp, origemOk, semBanco, ERRO_BANCO, txt, agora } from "../../lib/aut.js";
import { ipDe, listaEmails } from "../../lib/acessos.js";
import { enviarEmail, emailValido } from "../../lib/smtp.js";
import * as L from "../../lib/login.js";

const LIMITE = { ok: false, erro: "limite", msg: "Muitas tentativas. Espere um pouco e tente de novo, ou peça um link de entrada ao administrador." };
const RUIM = { ok: false, erro: "codigo", msg: "Código errado ou vencido. Confira os números ou peça um novo código." };
function h(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function carta(titulo, corpo) {
  return '<div style="font-family:Segoe UI,Arial,sans-serif;color:#14171C;max-width:480px"><h2 style="font-size:19px;margin:0 0 12px">' + titulo + "</h2>" + corpo +
    '<p style="font-size:13px;color:#667085;margin-top:20px">Mensagem automática do HS Gestão (hsgestao.app).</p></div>';
}
async function conta(db, sql, ...b) { const r = await db.prepare(sql).bind(...b).first(); return (r && r.n) || 0; }

export async function onRequestGet({ request, env }) {
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let u = null, modo = "access";
  try { modo = await L.modoLogin(env); u = await L.usuarioSessao(request, env); } catch (e) {}
  return resp({ ok: true, modo: modo, eu: u ? { email: u.email } : null });
}

export async function onRequestPost(ctx) {
  const { request, env } = ctx;
  if (L.hostReserva(new URL(request.url)) || !origemOk(request)) return resp({ ok: false, erro: "origem" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { d = null; }
  if (!d || typeof d !== "object") return resp({ ok: false, erro: "json" }, 400);
  const db = env.DB, ip = ipDe(request);
  await L.garantirLogin(db);
  // aparelho em que esta pessoa já entrou tem contagem própria: um estranho errando de longe não tranca o dono do e-mail
  const ap = L.cookie(request, L.COOKIES.aparelho), apHash = ap ? await L.resumo(ap) : "";
  async function origemDe(email) {
    return apHash && (await db.prepare("SELECT 1 AS n FROM gestao_aparelhos WHERE hash = ?1 AND email = ?2").bind(apHash, email).first()) ? "ap:" + apHash.slice(0, 32) : "novo";
  }

  if (d.acao === "codigo") {
    const email = L.normal(d.email);
    if (!emailValido(email)) return resp({ ok: false, erro: "email", msg: "Confira o e-mail digitado." }, 400);
    const org = await origemDe(email), hora = L.haMin(60), dia = L.haMin(1440);
    const n = await db.prepare("SELECT (SELECT COUNT(*) FROM gestao_login_log WHERE em > ?1 AND situacao = 'pediu_codigo' AND ip = ?2) AS ip, (SELECT COUNT(*) FROM gestao_login_log WHERE em > ?1 AND situacao = 'pediu_codigo' AND email = ?3 AND origem = ?4) AS hora, (SELECT COUNT(*) FROM gestao_login_log WHERE em > ?5 AND situacao = 'pediu_codigo' AND email = ?3 AND origem = ?4) AS dia, (SELECT COUNT(*) FROM gestao_login_log WHERE em > ?1 AND situacao = 'codigo_enviado') AS envios")
      .bind(hora, ip, email, org, dia).first();
    if (n.ip >= L.LIM.ip_pedidos || n.hora >= L.LIM.email_hora || n.dia >= L.LIM.email_dia || n.envios >= L.LIM.envios_hora) return resp(LIMITE, 429);
    const pode = await L.liberado(env, email), desafio = L.aleatorio(32), codigo = L.seisNumeros();
    await db.batch([
      db.prepare("DELETE FROM gestao_codigos WHERE expira < ?1").bind(dia),
      db.prepare("DELETE FROM gestao_sessoes WHERE expira < ?1").bind(new Date().toISOString()),
      db.prepare("DELETE FROM gestao_login_log WHERE em < ?1").bind(L.haMin(180 * 1440)),
      // e-mail sem acesso também ganha a linha (com um código que ninguém recebe): por fora, é tudo igual
      db.prepare("INSERT INTO gestao_codigos (id, tipo, email, hash, criado_em, expira) VALUES (?1, 'codigo', ?2, ?3, ?4, ?5)")
        .bind(await L.resumo(desafio), pode ? email : null, await L.resumo(desafio + ":" + codigo), agora(), L.daquiA(L.CODIGO_MIN)),
      L.log(db, request, "pediu_codigo", email, pode ? null : "e-mail sem acesso", org)
    ]);
    if (pode) ctx.waitUntil((async function () {
      const r = await enviarEmail(env, { para: email, assunto: "Seu código do HS Gestão: " + codigo,
        html: carta("Código para entrar na gestão", '<p style="font-size:32px;font-weight:700;letter-spacing:.2em;margin:0 0 12px">' + codigo + "</p><p>Vale por " + L.CODIGO_MIN + " minutos e só uma vez. Não passe este código para ninguém.</p><p>Se não foi você que pediu, ignore este e-mail.</p>") });
      await L.log(db, request, r.ok ? "codigo_enviado" : "envio_falhou", email, r.erro).run();
    })());
    return resp({ ok: true, desafio: desafio, minutos: L.CODIGO_MIN });
  }

  if (d.acao === "entrar" || d.acao === "link") {
    const erros = await conta(db, "SELECT COUNT(*) AS n FROM gestao_login_log WHERE em > ?1 AND situacao = 'errou' AND ip = ?2", L.haMin(60), ip);
    if (erros >= L.LIM.erros_ip_hora) return resp(LIMITE, 429);
    let email = null, falhou = null;
    if (d.acao === "entrar") {
      const desafio = String(d.desafio || ""), codigo = String(d.codigo || "").replace(/\D/g, "");
      if (!/^[0-9a-f]{64}$/.test(desafio) || codigo.length !== 6) return resp(RUIM, 400);
      const id = await L.resumo(desafio);
      // gasta a tentativa ANTES de conferir, num comando só: chamadas ao mesmo tempo não ganham tentativa extra
      const c = await db.prepare("UPDATE gestao_codigos SET tentativas = tentativas + 1 WHERE id = ?1 AND tipo = 'codigo' AND usado = 0 AND tentativas < ?2 AND expira > ?3 RETURNING email, hash").bind(id, L.MAX_TENTATIVAS, new Date().toISOString()).first();
      if (c && c.email) {
        falhou = c.email;
        const org = await origemDe(c.email);
        if ((await conta(db, "SELECT COUNT(*) AS n FROM gestao_login_log WHERE em > ?1 AND situacao = 'errou' AND email = ?2 AND origem = ?3", L.haMin(1440), c.email, org)) >= L.LIM.erros_email_dia) return resp(LIMITE, 429);
        if (c.hash === await L.resumo(desafio + ":" + codigo) &&
          (await db.prepare("UPDATE gestao_codigos SET usado = 1 WHERE id = ?1 AND usado = 0 RETURNING id").bind(id).first())) email = c.email;
      }
      if (!email) { await L.log(db, request, "errou", falhou, null, falhou ? await origemDe(falhou) : null).run(); return resp(RUIM, 401); }
    } else {
      const t = String(d.token || "");
      const c = /^[0-9a-f]{64}$/.test(t) ? await db.prepare("UPDATE gestao_codigos SET usado = 1 WHERE id = ?1 AND tipo = 'link' AND usado = 0 AND expira > ?2 RETURNING email").bind(await L.resumo(t), new Date().toISOString()).first() : null;
      if (!c) { await L.log(db, request, "errou", null, "link").run(); return resp({ ok: false, erro: "link", msg: "Este link já foi usado ou venceu. Peça outro ao administrador." }, 401); }
      email = c.email;
    }
    if (!(await L.liberado(env, email))) return resp(RUIM, 401);   // bloqueado depois de pedir o código
    const token = L.aleatorio(32), novoAp = ap || L.aleatorio(32), antiga = L.cookie(request, L.COOKIES.sessao), quando = agora();
    await db.batch([
      db.prepare("DELETE FROM gestao_sessoes WHERE hash = ?1").bind(antiga ? await L.resumo(antiga) : ""),
      db.prepare("INSERT INTO gestao_sessoes (hash, email, criado_em, expira, ip, aparelho) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(await L.resumo(token), email, quando, L.daquiA(L.SESSAO_DIAS * 1440), ip, L.aparelhoDe(request)),
      db.prepare("INSERT OR IGNORE INTO gestao_aparelhos (hash, email, criado_em) VALUES (?1, ?2, ?3)").bind(await L.resumo(novoAp), email, quando),
      db.prepare("UPDATE gestao_usuarios SET ultimo_em = ?2 WHERE email = ?1").bind(email, quando),
      L.log(db, request, "entrou", email, d.acao === "link" ? "por link" : null)
    ]);
    const r = resp({ ok: true, email: email, modo: await L.modoLogin(env) });
    r.headers.append("Set-Cookie", L.biscoito(L.COOKIES.sessao, token, L.SESSAO_DIAS * 86400));
    r.headers.append("Set-Cookie", L.biscoito(L.COOKIES.aparelho, novoAp, 365 * 86400));
    return r;
  }

  if (d.acao === "pedir") {
    const email = L.normal(d.email), nome = txt(d.nome, 80);
    if (!emailValido(email) || !nome) return resp({ ok: false, erro: "dados", msg: "Preencha o nome e o e-mail." }, 400);
    const n = await db.prepare("SELECT (SELECT COUNT(*) FROM gestao_login_log WHERE em > ?1 AND situacao = 'pediu_acesso' AND ip = ?2) AS ip, (SELECT COUNT(*) FROM gestao_login_log WHERE em > ?3 AND situacao = 'pediu_acesso') AS dia, (SELECT COUNT(*) FROM gestao_usuarios WHERE situacao = 'pendente') AS pend").bind(L.haMin(60), ip, L.haMin(1440)).first();
    if (n.ip >= L.LIM.acesso_ip_hora || n.dia >= L.LIM.acesso_dia || n.pend >= L.LIM.pendentes) return resp(LIMITE, 429);
    const novo = await db.prepare("INSERT INTO gestao_usuarios (email, nome, situacao, criado_em) VALUES (?1, ?2, 'pendente', ?3) ON CONFLICT(email) DO NOTHING RETURNING email").bind(email, nome, agora()).first();
    await L.log(db, request, "pediu_acesso", email).run();
    if (novo) ctx.waitUntil((async function () {
      for (const a of listaEmails(env.GESTAO_ADMINS).slice(0, 3)) {
        const r = await enviarEmail(env, { para: a, assunto: "HS Gestão: pedido de acesso", html: carta("Alguém pediu acesso à gestão", "<p><b>" + h(nome) + "</b><br>" + h(email) + "</p><p>Se você conhece a pessoa, libere em Gestão &gt; Acessos: <a href=\"https://hsgestao.app/gestao/acessos/\">hsgestao.app/gestao/acessos</a>. Se não conhece, recuse.</p>") });
        if (!r.ok) await L.log(db, request, "envio_falhou", a, r.erro).run();
      }
    })());
    return resp({ ok: true, msg: "Pedido registrado. Quando o administrador liberar, você entra com este e-mail." });
  }

  if (d.acao === "sair") {
    const t = L.cookie(request, L.COOKIES.sessao);
    if (t) {
      const s = await db.prepare("DELETE FROM gestao_sessoes WHERE hash = ?1 RETURNING email").bind(await L.resumo(t)).first();
      if (s) await L.log(db, request, "saiu", s.email).run();
    }
    const r = resp({ ok: true });
    r.headers.append("Set-Cookie", L.biscoito(L.COOKIES.sessao, "", 0));
    return r;
  }
  return resp({ ok: false, erro: "acao" }, 400);
}
