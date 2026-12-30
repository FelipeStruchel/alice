// Pareado com um PC de mentira: as telas falam com a alice-api falsa, sem relay.
import { useSyncExternalStore } from "react";
import { ApiAlice, transporteLocal } from "../../../src/nucleo";

type Buscar = (url: string, init?: RequestInit) => Promise<Response>;
let api = new ApiAlice(transporteLocal("", (u, i) => fetch(u, i)));
export const definirServidor = (b: Buscar) => {
  api = new ApiAlice(transporteLocal("", b));
};
let conexao = {
  fase: "pareado" as const,
  get api() {
    return api;
  },
  // ?desligado: o PC de casa desligado. A medição também desliga no meio, com ligarPc(false).
  estado: { tipo: "pronto" as const, pcLigado: !new URLSearchParams(location.search).has("desligado") },
  canal: { tentarAgora: () => {}, aoAvisar: () => () => {} },
  aparelho: { relay: "https://relay.exemplo.com" },
  desparear: async () => {},
};
const ouvintes = new Set<() => void>();
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
};
Object.assign(globalThis, {
  ligarPc: (pcLigado: boolean) => {
    conexao = { ...conexao, estado: { tipo: "pronto", pcLigado } };
    for (const f of ouvintes) f();
  },
});
export const useConexao = () => useSyncExternalStore(ouvir, () => conexao);
export const useApi = () => api;
export const ProvedorDeConexao = ({ children }: { children: React.ReactNode }) => children;
