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

/** Um celular pareado, visto do PC (rota /api/celulares). Datas em milissegundos. */
export type Celular = {
  id: string;
  nome: string;
  criado_em: number;
  visto_em: number | null;
  /** null quando o servidor de passagem não respondeu */
  online: boolean | null;
  push: boolean | null;
  /** false: o servidor conhece o celular, mas as chaves dele não estão neste PC */
  chaves_aqui: boolean;
};

export type ResumoCelulares =
  | { registrado: false }
  | {
      registrado: true;
      nome: string;
      relay: string;
      impressao: string;
      ligado: boolean;
      desde: number | null;
      relay_respondeu: boolean;
      aparelhos: Celular[];
    };

export type FasePareamento = "abrindo" | "aguardando" | "conferir" | "pareado" | "recusado" | "vencido" | "erro";

export type PareamentoCelular = {
  id: string;
  fase: FasePareamento;
  qr: string | null;
  /** o QR já em módulos ("0"/"1" por linha, com margem), feito no PC: a tela só desenha */
  qr_modulos: string[] | null;
  codigo: string | null;
  expira_em: number | null;
  aparelho: string | null;
  sas: string | null;
  dispositivo_id: string | null;
  motivo: string | null;
};

/** Um conector (plugin com tela de conexão), como o Google Agenda. Rota /api/conectores. */
export type FaseConexaoConector = "nenhuma" | "aguardando" | "conectado" | "erro";

export type ConexaoConector = {
  fase: FaseConexaoConector;
  /** a página do Google, só na resposta de quem pediu a conexão */
  url?: string;
  conta?: string;
  erro?: string;
};

export type Conector = {
  nome: string;
  titulo: string;
  /** sem_cliente: o app ainda não foi registrado no Google (passo do dono, uma vez) */
  situacao: "sem_cliente" | "desconectado" | "conectado" | "reconectar";
  conta: string;
  conectado_em: string;
  motivo: string;
  preferencias: { calendario: string; fuso: string; lembrete_minutos: number };
  lembretes_possiveis: number[];
  atividade: { em: string; texto: string }[];
  pendentes: { id: string; resumo: string; vence_em: string }[];
  conexao: ConexaoConector;
};
