/** A peça do navegador como o supervisor devolve, para os testes do PC e do celular. */
import type { PecaNavegador } from "../src/nucleo";

export function pecaFalsa(o: Partial<PecaNavegador> = {}): PecaNavegador {
  return {
    no_catalogo: true,
    catalogo: { versao: "1.2.0", download_bytes: 60_000_000, publicado_em: "2026-12-20T10:00:00Z" },
    conferido_em: "2026-12-28T07:00:00-0300",
    instalada: true,
    ligada: true,
    versao: "1.2.0",
    anterior: "1.1.0",
    atualizacao: null,
    atualizar_sozinha: true,
    trabalhando: null,
    progresso: null,
    erro: "",
    ligando: null,
    parte: { situacao: "funcionando", desde: null, caiu_em: null, tentativa: 0, tentativas: 3, motivo: "" },
    chrome: { achado: true, nome: "Chrome", edge: false },
    usa: "chrome",
    instalar_chrome: null,
    ...o,
  };
}
