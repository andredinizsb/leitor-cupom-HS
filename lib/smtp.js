// HS Gestão · envia e-mail direto da Cloudflare pela Locaweb (SMTP com TLS na porta 465), sem depender do computador do escritório.
// Variáveis do projeto Pages: EMAIL_USUARIO (conta que envia) e EMAIL_SENHA (segredo; só o André digita, no painel da Cloudflare).
// Opcionais: EMAIL_SERVIDOR (email-ssl.com.br) e EMAIL_PORTA (465). env.SMTP_CONNECT existe só nos testes locais.
const TEMPO_MS = 20000;

function b64(s) { const b = new TextEncoder().encode(s); let t = ""; for (let i = 0; i < b.length; i++) t += String.fromCharCode(b[i]); return btoa(t); }
function cabecalho(s) {   // texto com acento no cabeçalho (RFC 2047), em pedaços curtos; nunca deixa passar quebra de linha
  const L = Array.from(String(s || "").replace(/[\r\n]+/g, " ")), P = [];
  for (let i = 0; i < L.length; i += 14) P.push("=?UTF-8?B?" + b64(L.slice(i, i + 14).join("")) + "?=");
  return P.join("\r\n ");
}
export function emailValido(e) { return typeof e === "string" && e.length <= 120 && /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(e); }
export function emailLigado(env) { return !!(env && env.EMAIL_USUARIO && env.EMAIL_SENHA); }

async function conversa(sock, env, m) {
  const w = sock.writable.getWriter(), r = sock.readable.getReader(), dec = new TextDecoder();
  let buf = "";
  async function resposta(ok, passo) {
    for (;;) {
      const x = /^(?:\d{3}-[^\r\n]*\r?\n)*(\d{3})(?: [^\r\n]*)?\r?\n/.exec(buf);
      if (x) { buf = buf.slice(x[0].length); if (x[1] !== ok) throw new Error(passo + "_" + x[1]); return; }
      const p = await r.read();
      if (p.done) throw new Error(passo + "_conexao_fechada");
      buf += dec.decode(p.value, { stream: true });
      if (buf.length > 20000) throw new Error(passo + "_resposta_longa");
    }
  }
  const manda = function (s) { return w.write(new TextEncoder().encode(s + "\r\n")); };
  await resposta("220", "conexao");
  await manda("EHLO hsgestao.app"); await resposta("250", "ehlo");
  await manda("AUTH LOGIN"); await resposta("334", "login");
  await manda(b64(env.EMAIL_USUARIO)); await resposta("334", "login");
  await manda(b64(env.EMAIL_SENHA)); await resposta("235", "senha");
  await manda("MAIL FROM:<" + env.EMAIL_USUARIO + ">"); await resposta("250", "remetente");
  await manda("RCPT TO:<" + m.para + ">"); await resposta("250", "destinatario");
  await manda("DATA"); await resposta("354", "dados");
  await manda([
    "From: " + cabecalho("HS Gestão") + " <" + env.EMAIL_USUARIO + ">", "To: <" + m.para + ">", "Subject: " + cabecalho(m.assunto),
    "Date: " + new Date().toUTCString().replace("GMT", "+0000"), "Message-ID: <" + crypto.randomUUID() + "@hsgestao.app>", "Auto-Submitted: auto-generated",
    "MIME-Version: 1.0", "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "",
    b64(m.html).replace(/.{76}/g, "$&\r\n"), "."
  ].join("\r\n"));
  await resposta("250", "envio");
  try { await manda("QUIT"); } catch (e) {}
}

// { ok } ou { ok:false, erro } — o erro é só o passo + número do servidor, nunca a senha
export async function enviarEmail(env, m) {
  if (!emailLigado(env)) return { ok: false, erro: "email_nao_configurado" };
  if (!emailValido(m.para) || !emailValido(env.EMAIL_USUARIO)) return { ok: false, erro: "email_invalido" };
  let sock = null, t = null;
  try {
    const connect = env.SMTP_CONNECT || (await import("cloudflare:sockets")).connect;
    sock = connect({ hostname: env.EMAIL_SERVIDOR || "email-ssl.com.br", port: Number(env.EMAIL_PORTA) || 465 }, { secureTransport: "on", allowHalfOpen: false });
    if (sock.closed && sock.closed.catch) sock.closed.catch(function () {});
    const c = conversa(sock, env, m); c.catch(function () {});
    await Promise.race([c, new Promise(function (_, falha) { t = setTimeout(function () { falha(new Error("tempo_esgotado")); }, TEMPO_MS); })]);
    return { ok: true };
  } catch (e) {
    const s = String((e && e.message) || e);
    return { ok: false, erro: /^[a-z_]+(\d{3})?$/.test(s) ? s : "conexao_falhou" };
  } finally {
    clearTimeout(t);
    try { if (sock) Promise.resolve(sock.close()).catch(function () {}); } catch (e) {}
  }
}
