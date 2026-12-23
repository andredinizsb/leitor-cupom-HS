// /api/gestao/acessos — perfis da gestão e PINs dos apps de campo (tela /gestao/acessos/).
// GET              -> { eu:{email, perfis, admin, transicao}, perfis_disponiveis } (+ lista completa para o administrador)
// POST {acao: "perfil", email, nome, perfis[]} | {acao: "remover", email} | {acao: "config", gestao_restrito, campo_pin, campo_limite_hora}
//      {acao: "gerar_pin", colaborador} -> {pin} (aparece só nesta resposta) | {acao: "remover_pin", id}
//      {acao: "liberar"|"bloquear", email} | {acao: "link", email} -> {link} | {acao: "derrubar", email} | {acao: "testar_email"} | {acao: "login_modo", modo}   (login próprio, lib/login.js)
// O _middleware só deixa POST aqui para quem tem o perfil admin.
import { resp, origemOk, semBanco, ERRO_BANCO, txt, agora } from "../../../lib/aut.js";
import { PERFIS, MODOS_PIN, garantir, lerConfig, contarAdmins, listaEmails, listaPerfis, novoPin } from "../../../lib/acessos.js";
import * as L from "../../../lib/login.js";
import { enviarEmail, emailLigado } from "../../../lib/smtp.js";

export async function onRequestGet({ env, data }) {
  const a = data.acesso || { perfis: [] };
  const r = { ok: true, eu: { email: data.quem, perfis: a.perfis, admin: !!a.admin, transicao: !!a.transicao }, login_modo: data.login_modo || "access", perfis_disponiveis: PERFIS };
  if (!a.admin || semBanco(env)) return resp(r);
  const db = env.DB;
  await L.garantirLogin(db);
  r.config = await lerConfig(db);
  r.usuarios = (await db.prepare("SELECT p.email, COALESCE(p.nome, u.nome) AS nome, p.perfis, p.atualizado_em, p.atualizado_por, u.situacao, u.ultimo_em FROM gestao_perfis p LEFT JOIN gestao_usuarios u ON u.email = p.email UNION ALL SELECT u.email, u.nome, '', u.criado_em, u.decidido_por, u.situacao, u.ultimo_em FROM gestao_usuarios u WHERE NOT EXISTS (SELECT 1 FROM gestao_perfis p WHERE p.email = u.email) ORDER BY 1").all()).results || [];
  r.pins = (await db.prepare("SELECT id, colaborador, criado_em, criado_por, usado_em FROM campo_pins ORDER BY colaborador").all()).results || [];
  r.envios = (await db.prepare("SELECT em, app, colaborador, ip, situacao, ref FROM campo_envios ORDER BY id DESC LIMIT 200").all()).results || [];
  r.entradas = (await db.prepare("SELECT em, situacao, email, ip, aparelho, obs FROM gestao_login_log ORDER BY id DESC LIMIT 100").all()).results || [];
  r.email_ligado = emailLigado(env); r.modo_fixo = env.LOGIN_GESTAO === "app" || env.LOGIN_GESTAO === "access";
  r.admins_fixos = listaEmails(env.GESTAO_ADMINS);
  return resp(r);
}

export async function onRequestPost({ request, env, data }) {
  if (!origemOk(request)) return resp({ ok: false, erro: "origem" }, 403);
  if (semBanco(env)) return resp(ERRO_BANCO, 503);
  let d; try { d = await request.json(); } catch (e) { return resp({ ok: false, erro: "json" }, 400); }
  const db = env.DB, quem = data.quem, quando = agora(), fixos = listaEmails(env.GESTAO_ADMINS).length;
  await L.garantirLogin(db);
  const cfg = await lerConfig(db);
  // nunca deixar a gestão sem administrador quando só quem está na lista pode alterar
  async function trancaria(restrito) {
    if (data.login_modo === "app") return !fixos && (await L.adminsAtivos(db)) === 0; 
    return restrito === "1" && !fixos && (await contarAdmins(db)) === 0; }
  const acao = d && d.acao;

  if (acao === "perfil" || acao === "remover") {
    const email = String(d.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return resp({ ok: false, erro: "email", msg: "E-mail inválido." }, 400);
    const antesU = await db.prepare("SELECT * FROM gestao_usuarios WHERE email = ?1").bind(email).first();
    const antes = await db.prepare("SELECT perfis FROM gestao_perfis WHERE email = ?1").bind(email).first();
    if (acao === "remover") await db.batch(["gestao_perfis", "gestao_usuarios", "gestao_sessoes", "gestao_codigos"].map(function (t) { return db.prepare("DELETE FROM " + t + " WHERE email = ?1").bind(email); })
      .concat(L.log(db, request, "removido", email, "por " + quem)));
    else {
      const p = listaPerfis((Array.isArray(d.perfis) ? d.perfis : []).join(","));
      await db.prepare("INSERT INTO gestao_perfis (email, perfis, nome, atualizado_em, atualizado_por) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(email) DO UPDATE SET perfis = ?2, nome = ?3, atualizado_em = ?4, atualizado_por = ?5")
        .bind(email, p.join(","), txt(d.nome, 80), quando, quem).run();
      // salvar aqui também libera a entrada (convite ou pedido aprovado); quem está bloqueado continua bloqueado
      await db.batch([
        db.prepare("INSERT INTO gestao_usuarios (email, nome, situacao, criado_em, decidido_em, decidido_por) VALUES (?1, ?2, 'ativo', ?3, ?3, ?4) ON CONFLICT(email) DO UPDATE SET situacao = 'ativo', nome = COALESCE(?2, nome), decidido_em = ?3, decidido_por = ?4 WHERE situacao = 'pendente'").bind(email, txt(d.nome, 80), quando, quem),
        L.log(db, request, "perfis", email, "por " + quem + ": " + (p.join(",") || "só consulta"))
      ]);
    }
    if (await trancaria(cfg.gestao_restrito)) {   // desfaz
      if (antes) await db.prepare("INSERT INTO gestao_perfis (email, perfis, atualizado_em, atualizado_por) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(email) DO UPDATE SET perfis = ?2").bind(email, antes.perfis, quando, quem).run();
      else await db.prepare("DELETE FROM gestao_perfis WHERE email = ?1").bind(email).run();
      if (antesU && acao === "remover") await db.prepare("INSERT OR REPLACE INTO gestao_usuarios (email, nome, situacao, criado_em, decidido_em, decidido_por, ultimo_em) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)").bind(email, antesU.nome, antesU.situacao, antesU.criado_em, antesU.decidido_em, antesU.decidido_por, antesU.ultimo_em).run();
      return resp({ ok: false, erro: "ultimo_admin", msg: "Não dá: a gestão ficaria sem nenhum administrador." }, 409);
    }
    return resp({ ok: true, msg: acao === "remover" ? "Removido: não entra mais." : "Salvo. Esta pessoa já pode entrar com o e-mail dela." });
  }

  if (acao === "liberar" || acao === "bloquear" || acao === "derrubar" || acao === "link") {
    const email = L.normal(d.email), u = await db.prepare("SELECT situacao FROM gestao_usuarios WHERE email = ?1").bind(email).first();
    if (acao === "link") {
      if (!(await L.liberado(env, email))) return resp({ ok: false, erro: "nao_liberado", msg: "Libere esta pessoa antes de gerar o link." }, 409);
      const link = await L.criarLink(db, email);
      await L.log(db, request, "gerou_link", email, "por " + quem).run();
      return resp({ ok: true, link: link, email: email, msg: "Link criado: vale uma vez, por " + L.LINK_HORAS + " horas." });
    }
    if (!u) return resp({ ok: false, erro: "nao_encontrado", msg: "Esta pessoa ainda não está cadastrada. Preencha o e-mail e salve." }, 404);
    if (acao === "bloquear" && email === quem) return resp({ ok: false, erro: "voce", msg: "Você não pode bloquear a si mesmo." }, 409);
    const novo = acao === "liberar" ? "ativo" : acao === "bloquear" ? "bloqueado" : u.situacao;
    const lote = [db.prepare("UPDATE gestao_usuarios SET situacao = ?2, decidido_em = ?3, decidido_por = ?4 WHERE email = ?1").bind(email, novo, quando, quem), L.log(db, request, acao, email, "por " + quem)];
    if (acao !== "liberar") lote.push(db.prepare("DELETE FROM gestao_sessoes WHERE email = ?1").bind(email), db.prepare("DELETE FROM gestao_codigos WHERE email = ?1").bind(email));
    await db.batch(lote);
    if (acao === "bloquear" && (await trancaria(cfg.gestao_restrito))) {
      await db.prepare("UPDATE gestao_usuarios SET situacao = ?2 WHERE email = ?1").bind(email, u.situacao).run();
      return resp({ ok: false, erro: "ultimo_admin", msg: "Não dá: a gestão ficaria sem nenhum administrador." }, 409);
    }
    return resp({ ok: true, msg: acao === "liberar" ? "Entrada liberada." : acao === "bloquear" ? "Bloqueado e desconectado." : "Desconectado de todos os aparelhos." });
  }
  if (acao === "testar_email") {
    const r = await enviarEmail(env, { para: quem, assunto: "Teste do HS Gestão", html: "<p>O envio de e-mail do HS Gestão está funcionando.</p>" });
    await L.log(db, request, r.ok ? "email_teste" : "envio_falhou", quem, r.erro).run();
    return resp(r.ok ? { ok: true, msg: "E-mail de teste enviado para " + quem + "." } : { ok: false, erro: r.erro, msg: "O envio falhou (" + r.erro + ")." }, r.ok ? 200 : 502);
  }
  if (acao === "login_modo") {
    const modo = d.modo === "app" ? "app" : "access";
    if (modo === "app") {   // só liga quem provou, neste navegador, que consegue entrar como administrador pelo login novo
      const s = await L.usuarioSessao(request, env);
      if (!s || !s.admin) return resp({ ok: false, erro: "sem_sessao", msg: "Antes, entre como administrador em hsgestao.app/entrar neste mesmo navegador." }, 409);
    }
    await db.batch([
      db.prepare("INSERT INTO gestao_config (chave, valor, atualizado_em, atualizado_por) VALUES ('login_modo', ?1, ?2, ?3) ON CONFLICT(chave) DO UPDATE SET valor = ?1, atualizado_em = ?2, atualizado_por = ?3").bind(modo, quando, quem),
      L.log(db, request, "login_modo", quem, modo)
    ]);
    return resp({ ok: true, msg: modo === "app" ? "Login do app ligado." : "Voltou a valer o login do Cloudflare." });
  }

  if (acao === "config") {
    const novo = {};
    if (d.gestao_restrito != null) novo.gestao_restrito = d.gestao_restrito === true || String(d.gestao_restrito) === "1" ? "1" : "0";
    if (d.campo_pin != null) { if (!MODOS_PIN.includes(d.campo_pin)) return resp({ ok: false, erro: "campo_pin" }, 400); novo.campo_pin = d.campo_pin; }
    if (d.campo_limite_hora != null) { const n = parseInt(d.campo_limite_hora, 10); if (!(n >= 5 && n <= 10000)) return resp({ ok: false, erro: "limite", msg: "Limite por hora: de 5 a 10000." }, 400); novo.campo_limite_hora = String(n); }
    if (novo.gestao_restrito === "1" && (await trancaria("1"))) return resp({ ok: false, erro: "sem_admin", msg: "Antes de ligar, coloque você mesmo na lista com o perfil Administrador." }, 409);
    await db.batch(Object.keys(novo).map(function (k) {
      return db.prepare("INSERT INTO gestao_config (chave, valor, atualizado_em, atualizado_por) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(chave) DO UPDATE SET valor = ?2, atualizado_em = ?3, atualizado_por = ?4").bind(k, novo[k], quando, quem);
    }));
    return resp({ ok: true, config: await lerConfig(db), msg: "Parâmetros salvos." });
  }

  if (acao === "gerar_pin") {
    const c = txt(d.colaborador, 80);
    if (!c) return resp({ ok: false, erro: "colaborador", msg: "Escolha o colaborador." }, 400);
    const pin = await novoPin(db, c, quem);
    return resp({ ok: true, colaborador: c, pin: pin, msg: "PIN de " + c + ": " + pin + ". Anote e passe ao colaborador (ele não aparece de novo)." });
  }
  if (acao === "remover_pin") {
    await db.prepare("DELETE FROM campo_pins WHERE id = ?1").bind(Number(d.id) || 0).run();
    return resp({ ok: true, msg: "PIN removido." });
  }
  return resp({ ok: false, erro: "acao" }, 400);
}
