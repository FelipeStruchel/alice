import type { EstadoAlice, Parte } from "../src/main/supervisor";

export function parte(nome: string, situacao: Parte["situacao"], extra: Partial<Parte> = {}): Parte {
  return {
    nome,
    titulo: nome,
    peca: nome !== "api" && nome !== "no",
    situacao,
    detalhe: "",
    desde: "2026-12-20T10:00:00-03:00",
    caiu_em: null,
    tentativa: 0,
    tentativas: 3,
    motivo: "",
    proxima_em_s: null,
    ...extra,
  };
}

export function estado(e: EstadoAlice["alice"]["estado"], partes: Parte[]): EstadoAlice {
  return {
    alice: {
      estado: e,
      desde: "2026-12-20T08:12:00-03:00",
      como: "bandeja",
      problema: false,
      versao: "0.9.2",
      api: "http://127.0.0.1:8766",
    },
    partes,
  };
}
