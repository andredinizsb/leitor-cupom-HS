// Tudo em /api/gestao/* exige login, conferido aqui (lib/login.js: login próprio do app ou, enquanto não for ligado, o Cloudflare Access).
// Depois do login, as ALTERAÇÕES (POST) pedem o perfil da área (lib/acessos.js; lista na tela Gestão > Acessos).
import { resp, origemOk } from "../../../lib/aut.js";
import { perfilDaRota, semPerfil } from "../../../lib/acessos.js";
import { identificar, hostReserva, irParaLogin } from "../../../lib/login.js";

export async function onRequest(ctx) {
  const url = new URL(ctx.request.url), m = ctx.request.method, leitura = m === "GET" || m === "HEAD" || m === "OPTIONS";
  if (hostReserva(url)) return resp({ ok: false, erro: "nao_autorizado", msg: "Use hsgestao.app." }, 401);
  let u;
  try { u = await identificar(ctx.request, ctx.env); }
  catch (e) { return resp({ ok: false, erro: "banco", msg: "Não consegui conferir o seu login agora. Tente de novo em instantes." }, 503); }
  if (!u.quem) {
    // relatório ou anexo aberto direto numa aba: leva para a tela de entrada em vez de mostrar um erro
    if (u.modo === "app" && m === "GET" && ctx.request.headers.get("Sec-Fetch-Mode") === "navigate") return irParaLogin(url);
    return resp({ ok: false, erro: u.modo === "app" ? "sessao" : "nao_autorizado", msg: "Seu login venceu ou ainda não foi feito. Entre de novo." }, 401);
  }
  if (u.modo === "app" && !leitura && !origemOk(ctx.request)) return resp({ ok: false, erro: "origem" }, 403);
  ctx.data.quem = u.quem;
  ctx.data.acesso = u.acesso; ctx.data.perfis = u.acesso.perfis; ctx.data.login_modo = u.modo;
  if (!leitura) {
    const precisa = perfilDaRota(url.pathname);
    if (precisa && !u.acesso.perfis.includes(precisa)) return semPerfil(u.quem, precisa);
  }
  return ctx.next();
}
