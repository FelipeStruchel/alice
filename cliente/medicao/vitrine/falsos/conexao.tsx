// Pareado com um PC de mentira: as telas falam com a alice-api falsa, sem relay.
import { ApiAlice, transporteLocal } from "../../../src/nucleo";

type Buscar = (url: string, init?: RequestInit) => Promise<Response>;
let api = new ApiAlice(transporteLocal("", (u, i) => fetch(u, i)));
export const definirServidor = (b: Buscar) => {
  api = new ApiAlice(transporteLocal("", b));
};
const conexao = {
  fase: "pareado" as const,
  get api() {
    return api;
  },
  // ?desligado: o PC de casa desligado
  estado: { tipo: "pronto" as const, pcLigado: !new URLSearchParams(location.search).has("desligado") },
  canal: { tentarAgora: () => {}, aoAvisar: () => () => {} },
  aparelho: { relay: "https://relay.exemplo.com" },
  desparear: async () => {},
};
export const useConexao = () => conexao;
export const useApi = () => api;
export const ProvedorDeConexao = ({ children }: { children: React.ReactNode }) => children;
