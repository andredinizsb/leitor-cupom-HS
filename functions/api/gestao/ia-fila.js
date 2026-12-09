// /api/gestao/ia-fila — fila de pedidos ao Claude, lado da TELA (login do Access; as alterações pedem o perfil da receita — lib/ia-fila.js).
//   GET  ?ref=REQ-2026-0001 | ?status=pendente | ?id=12     -> pedidos (com o resultado) + "na_fila" + quando o computador do escritório deu sinal pela última vez
//   POST {acao:"criar", receita, ref, entrada:{...}, arquivos:[{nome, dados:"data:..."}], anexos:[{fonte:"compras_anexo", id}]} -> {id}
//   POST {acao:"cancelar"|"dispensar"|"repetir", id}
// O robô do PC NÃO usa esta rota (o Access só deixa passar quem entra pelo login): ele usa /api/ia/fila com o X-HS-Token.
import { rotaGestao } from "../../../lib/ia-fila.js";

export async function onRequest(ctx) { return rotaGestao(ctx); }
