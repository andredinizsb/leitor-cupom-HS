// Lista de veículos dos apps (14/12/2026): vem do cadastro da frota (frota_veiculos, alimentado pela planilha no "Atualizar tudo"),
// e não mais do campo "Placa da frota" do Jotform. Veículo inativo não aparece.
// O texto é o mesmo de sempre (coluna Frota+Placa da BaseFrota): "064 BNK8D82 Munck", "011 FUB1B28 Saveiro".
function semAcento(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
function limpo(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

export function textoVeiculo(v) {
  const cat = limpo(v.categoria), cam = /^caminhao\s+\S/.test(semAcento(cat));   // "Caminhão Munck" -> "Munck"; carro -> modelo
  return [limpo(v.frota), limpo(v.placa).toUpperCase(), cam ? cat.replace(/^\S+\s+/, "") : limpo(v.modelo) || cat].filter(Boolean).join(" ");
}

// Lista vazia = sem banco, tabela ainda não criada ou sem veículos: quem chama usa a lista do formulário.
export async function veiculosDaLista(db) {
  if (!db) return [];
  try {
    const r = await db.prepare("SELECT frota, placa, marca, modelo, categoria FROM frota_veiculos WHERE COALESCE(ativo, 1) = 1 AND COALESCE(status, '') <> 'inativo' ORDER BY frota").all();
    return (r.results || []).filter(function (v) { return limpo(v.frota); });
  } catch (e) { return []; }
}
