/**
 * Primeiros passos (canvas "Alice: primeira instalação revisada", D3): o que a lista no topo das conversas novas
 * mostra, no PC e no celular. Cada passo se marca sozinho pelo que já existe; fechar fica guardado no PC.
 */
import type { ApiAlice, DadosPrimeirosPassos } from "./api";

export type Passos = { celular: boolean; whatsapp: boolean; agenda: boolean; frente: boolean };
export type EstadoPassos = DadosPrimeirosPassos & { passos: Passos; feitos: number };

export const PASSOS: { id: keyof Passos; titulo: string; texto: string; acao: string }[] = [
  {
    id: "celular",
    titulo: "Parear o celular",
    texto: "Falar com a Alice fora de casa e aprovar pelo celular o que ela prepara.",
    acao: "Parear",
  },
  {
    id: "whatsapp",
    titulo: "Ligar o WhatsApp",
    texto: "Ela aprende com as conversas que você escolher e rascunha respostas que só saem com o seu sim.",
    acao: "Ligar",
  },
  {
    id: "agenda",
    titulo: "Conectar a Agenda",
    texto: "Ela sabe o que você tem marcado, avisa antes e acha horário livre.",
    acao: "Conectar",
  },
  {
    id: "frente",
    titulo: "Criar uma frente",
    texto: "Junta num lugar só as conversas de um assunto, como uma viagem, com o andamento de tudo.",
    acao: "Criar",
  },
];

/** Lê tudo de uma vez. ``noCelular``: quem abre já está num celular pareado, então esse passo está feito. */
export async function lerPrimeirosPassos(api: ApiAlice, noCelular: boolean): Promise<EstadoPassos> {
  const [pp, zap, conectores, frentes, celulares] = await Promise.all([
    api.primeirosPassos(),
    api.whatsapp().catch(() => null),
    api.conectores().catch(() => []),
    api.frentes().catch(() => null),
    noCelular ? Promise.resolve(null) : api.celulares().catch(() => null),
  ]);
  const passos: Passos = {
    celular: noCelular || (!!celulares && celulares.registrado && celulares.aparelhos.length > 0),
    whatsapp: zap?.conexao === "conectado",
    agenda: conectores.some((c) => c.nome === "google-agenda" && c.situacao === "conectado"),
    frente: (frentes?.frentes.length ?? 0) > 0,
  };
  const feitos = Object.values(passos).filter(Boolean).length;
  return { ...pp, passos, feitos };
}
