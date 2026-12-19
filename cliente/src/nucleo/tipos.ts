/** Formatos que a alice-api devolve. O núcleo da Alice (Python) é a fonte da verdade. */

export type Conversa = {
  id: string;
  titulo: string;
  criada_em: string;
  atualizada_em: string;
  /** texto da mensagem mais recente */
  ultima?: string | null;
};

export type Lembranca = {
  episodio_id: string;
  texto: string;
  ocorreu_em: string;
};

export type Mensagem = {
  id: number;
  papel: "felipe" | "alice";
  texto: string;
  em: string;
  episodio_id?: string | null;
  lembrancas?: Lembranca[];
};

export type Segredo = {
  nome: string;
  descricao: string;
  tipo: string;
  criado_em: string;
  rotacionado_em: string;
  validade?: string | null;
};

export type UsoSegredo = {
  em: string;
  nome: string;
  quem: string;
  motivo: string;
};

/** Um evento da resposta da Alice, na ordem em que chega. */
export type EventoResposta =
  | { tipo: "lembrancas"; itens: Lembranca[] }
  | { tipo: "texto"; texto: string }
  | { tipo: "erro"; mensagem: string }
  | { tipo: "fim" };
