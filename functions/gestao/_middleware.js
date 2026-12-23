// Páginas e scripts de /gestao/*: sem login vai para /entrar/. Com o login do app desligado, quem protege é o Cloudflare Access, como antes.
// Os DADOS nunca ficam nestas páginas: vêm de /api/gestao/*, que confere o login de novo.
import { identificar, modoLogin, hostReserva, irParaLogin } from "../../lib/login.js";

export async function onRequest(ctx) {
  const url = new URL(ctx.request.url);
  if (hostReserva(url)) return Response.redirect("https://hsgestao.app/gestao/", 302);
  try {
    const modo = await modoLogin(ctx.env);
    if (modo !== "app") return ctx.next();
    if ((await identificar(ctx.request, ctx.env, modo)).quem) return ctx.next();
  } catch (e) {
    return new Response("Não consegui conferir o seu login agora. Tente de novo em instantes.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  return irParaLogin(url);
}
