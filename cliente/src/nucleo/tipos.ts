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

// --- fila de aprovação e WhatsApp (etapa 5) --------------------------------------------------

export type TipoPedido = "mensagem" | "ferramenta" | "segredo" | "frente";
export type EstadoPedido =
  "pendente" | "aprovada" | "falhou" | "enviada" | "feita" | "recusada" | "cancelada" | "descartada" | "vencida";
export type AbaAprovacoes = "pendentes" | "aprovadas" | "recusadas";

export type FrenteCurta = { id: string; nome: string };
export type Frente = FrenteCurta & { estado: "ativa" | "pausada" | "finalizada" };

/** Uma lembrança que a Alice usou no rascunho, com de onde veio ("Você contou na conversa..."). */
export type LembrancaUsada = Lembranca & { fonte: string };

export type Pedido = {
  id: string;
  tipo: TipoPedido;
  estado: EstadoPedido;
  aba: AbaAprovacoes;
  criado_em: string;
  atualizado_em: string;
  resolvido_em: string | null;
  /** alice: ela sugeriu; pedido: ele pediu numa conversa com a Alice */
  origem: "alice" | "pedido";
  por_que: string;
  conversa_origem: string | null;
  conversa_origem_titulo: string | null;
  destino: string;
  conversa_ext: string | null;
  trecho: string | null;
  responde: { nome: string; em: string; texto: string } | null;
  base_em: string | null;
  /** o que a Alice escreveu ([[ ]] = veio da memória) */
  texto_alice: string;
  /** o que vai sair (a versão dele, se editou) */
  texto: string;
  editado: boolean;
  versoes: number;
  lembrancas: LembrancaUsada[] | null;
  dados: Record<string, unknown> | null;
  /** a conversa andou depois do rascunho (texto null: conversa desligada, nada guardado) */
  desatualizado: { nome: string; em: string; texto: string | null } | null;
  aprovado_em: string | null;
  aprovado_onde: "pc" | "celular" | null;
  aparelho: string | null;
  confirmado_com: "digital" | "pin" | null;
  expira_em: string | null;
  vence_em: string | null;
  motivo: string | null;
  nota: string | null;
  falha: string | null;
  entrega: "enviada" | "entregue" | "lida" | null;
  frentes: FrenteCurta[];
};

export type ListaAprovacoes = { itens: Pedido[]; frentes: Frente[]; pendentes: number; resolvidas_hoje: number };

export type ConexaoWhatsApp = "conectado" | "vincular" | "parado" | "desvinculado";

export type ResumoAprovacoes = {
  ativo: boolean;
  pendentes: number;
  whatsapp: { configurado: boolean; conexao: ConexaoWhatsApp; pausado: boolean };
};

export type ConversaZap = {
  id: string;
  nome: string;
  grupo: boolean;
  participantes: number;
  ultima_em: string | null;
  memoria: boolean;
  sugerir: boolean;
  retencao_dias: number;
  nova: boolean;
  grande: boolean;
  guardadas: number;
  frentes: (FrenteCurta & { trechos: number })[];
};

export type MensagemZap = { id: string; autor: string; de_mim: boolean; texto: string; em: string };

export type DetalhePedido = { pedido: Pedido; conversa: ConversaZap | null; mensagens: MensagemZap[] };

export type PecaWhatsApp = { nome: string; estado: string; tom: "ok" | "warn" | "bad" | "neutral"; detalhe?: string };

export type ResumoWhatsApp = {
  configurado: boolean;
  conexao: ConexaoWhatsApp;
  pausado?: boolean;
  desde?: string | null;
  numero_final?: string | null;
  aparelho?: string | null;
  motivo?: string | null;
  tentativas?: number;
  pecas?: PecaWhatsApp[];
  hoje?: { recebidas: number; guardadas: number; descartadas: number; enviadas: number };
  esperando?: { id: string; destino: string; expira_em: string | null; estado: EstadoPedido }[];
  atividade?: { em: string; texto: string }[];
  conversas: number;
  ligadas: number;
  vinculo?: {
    modo: "qr" | "codigo";
    qr_modulos?: string[] | null;
    codigo?: string | null;
    expira_em?: string | null;
  } | null;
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
