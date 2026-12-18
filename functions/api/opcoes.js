// GET /api/opcoes — listas de Tipo, Placa e Colaboradores.
// Tipo e Colaboradores: formulário público do Jotform (sem chave).
// Placa (14/12/2026): cadastro da frota; se o banco falhar ou estiver vazio, a do formulário.
// "placa_form" = opções do formulário: o Despesas grava no Jotform e precisa do texto exato de lá.
import { json, lerFormulario, lerOpcoes, colaboradoresRdo } from "../../lib/jotform.js";
import { veiculosDaLista, textoVeiculo } from "../../lib/frota-lista.js";

export async function onRequestGet({ request, env }) {
  const origem = request.headers.get("Origin") || "";
  try {
    const r = await Promise.all([lerFormulario(), veiculosDaLista(env && env.DB), colaboradoresRdo().catch(function () { return []; })]);
    const op = lerOpcoes(r[0]), V = r[1];
    if (!op.tipo.length) return json({ ok: false, erro: "opcoes_vazias" }, 502, origem);
    const saida = Object.assign({ ok: true, via: "formulario" }, op, { placa_form: op.placa, placa_via: V.length ? "cadastro" : "formulario" });
    if (r[2].length) saida.colaboradores_rdo = r[2];   // 18/12: lista do formulário de RDO (o app de RDO usa esta)
    if (V.length) { saida.placa = V.map(textoVeiculo); saida.veiculos = V; }
    return json(saida, 200, origem);
  } catch (e) {
    return json({ ok: false, erro: "opcoes_falhou" }, 502, origem);
  }
}
