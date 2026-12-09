// GET /api/fotos/ia-anexo?id=u12 — bytes de um arquivo (foto/PDF) de um job da fila de IA (X-HS-Token, só para o robô do PC).
// id = "u<n>" arquivo enviado pela tela junto com o pedido · "c<n>" anexo de uma requisição de compras (compras_anexos). Vem na lista "anexos" do job.
import { rotaAnexo } from "../../../lib/ia-fila.js";

export async function onRequest(ctx) { return rotaAnexo(ctx); }
