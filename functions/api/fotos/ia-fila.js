// /api/fotos/ia-fila — fila de pedidos ao Claude, lado do ROBÔ do PC (HSGestao\ia\fila.mjs). Mesma porta e mesmo token das macros:
// cabeçalho X-HS-Token = variável RDO_TOKEN (o mesmo do hsgestao_token.txt). Respostas em JSON.
//   GET  ?status=pendente[&limite=20][&v=<versão>]  -> { jobs:[{id, receita, entrada_json (texto JSON), anexos:[{id, nome, tipo}], pedido_por, ref, ...}] }  (conta como "sinal do robô")
//   GET  ?id=12                                     -> um job
//   POST {acao:"pegar", id?}                        -> { job }  (id pedido, ou o mais antigo pendente; job:null = fila vazia; 409 se já foi pego/cancelado)
//   POST {acao:"resultado", id, resultado:{...}, modelo, resumo?, segundos?} -> grava o resultado (status feito)
//   POST {acao:"erro", id, msg}                     -> status erro (a tela mostra o texto e oferece "tentar de novo")
//   POST {acao:"ping", info}                        -> só avisa que o robô está vivo
// Os arquivos do job (foto/PDF) saem em /api/fotos/ia-anexo?id=<id do anexo>.
// A tela (login do Access) usa /api/gestao/ia-fila — o Access só deixa passar quem entra pelo login, por isso o robô não usa aquela.
import { rotaRobo } from "../../../lib/ia-fila.js";

export async function onRequest(ctx) { return rotaRobo(ctx); }
