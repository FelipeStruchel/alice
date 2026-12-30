/** Formatos que a alice-api devolve. O núcleo da Alice (Python) é a fonte da verdade. */
import type { AnexosDaMensagem, ArquivoDoPedido, OrigemLembranca, TipoArquivo } from "./arquivos";
import type { AcaoDoPedido, QuedaConector, SituacaoFerramenta } from "./ferramentas";
import type { CartaoAlice, Lembrete } from "./lembretes";

export type Conversa = {
  id: string;
  titulo: string;
  criada_em: string;
  atualizada_em: string;
  /** texto da mensagem mais recente */
  ultima?: string | null;
  /** no alto da lista, na ordem dele */
  fixada?: boolean;
  /** de quem é o nome: o começo da primeira mensagem, a Alice (uma vez) ou ele. Ausente num núcleo de antes disso. */
  nome_de?: NomeDe;
  /** ela está pensando num nome para esta conversa */
  nomeando?: boolean;
  /** quantas mensagens ele mandou apagar */
  apagadas?: number;
  frentes?: FrenteDaConversa[];
};
export type NomeDe = "comeco" | "alice" | "dele";
export type FrenteDaConversa = Pick<Frente, "id" | "nome" | "inicial" | "cor">;

/** Uma conversa que a busca achou. */
export type ConversaAchada = Conversa & {
  /** o pedaço em que as palavras aparecem; null: só no nome, ou numa frente */
  trecho: { mensagem_id: number; papel: "felipe" | "alice"; texto: string } | null;
  vezes: number;
  /** as palavras só estão no nome desta frente */
  pela_frente: string | null;
};
export type ResultadoDaBusca = { total: number; itens: ConversaAchada[] };
export type MudancaDaConversa = { titulo?: string; nome_de?: NomeDe; fixada?: boolean; posicao?: number };

export type Lembranca = {
  episodio_id: string;
  texto: string;
  ocorreu_em: string;
  /** ele corrigiu: o texto já é o que vale */
  corrigida_em?: string | null;
  /** veio de um arquivo ou de uma pasta do PC */
  origem?: OrigemLembranca;
};

export type Mensagem = AnexosDaMensagem & {
  id: number;
  papel: "felipe" | "alice";
  texto: string;
  em: string;
  episodio_id?: string | null;
  lembrancas?: Lembranca[];
  /** o que ela usou para responder, no passado ("Olhou sua agenda"); vazio sem ferramenta */
  trilha?: string[];
  /** o que ela deixou pronto nesta resposta e espera um clique dele */
  cartoes?: CartaoAlice[];
  /** ele esqueceu isto e pediu para apagar na conversa também: o texto vem vazio */
  apagada?: boolean;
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
  /** o que ela está fazendo agora; `depois` é a frase que fica sob a resposta, se ficar */
  | { tipo: "etapa"; rotulo: string; depois?: string | null }
  | { tipo: "lembrancas"; itens: Lembranca[] }
  | { tipo: "texto"; texto: string }
  | { tipo: "cartoes"; itens: CartaoAlice[] }
  /** ela começou a fazer um arquivo: o nome chega antes de ele ficar pronto */
  | { tipo: "montando"; nome: string; arquivo: TipoArquivo }
  /** o que ela fez, leu e perguntou até agora; `trilha` e `mensagem_id` só no fim */
  | { tipo: "arquivos"; anexos: AnexosDaMensagem; trilha?: string[]; mensagem_id?: number }
  /** `arquivo`: o que ela não conseguiu ler */
  | { tipo: "erro"; mensagem: string; arquivo?: string }
  /** o Felipe apertou Parar: nada foi gravado */
  | { tipo: "parada" }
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

export type TipoPedido = "mensagem" | "ferramenta" | "segredo" | "frente" | "navegador" | "convite";
export type EstadoPedido =
  "pendente" | "aprovada" | "falhou" | "enviada" | "feita" | "recusada" | "cancelada" | "descartada" | "vencida";
export type AbaAprovacoes = "pendentes" | "aprovadas" | "recusadas";

/** A frente como a fila mostra: "Este trecho da conversa entrou na frente X." */
export type FrenteDoPedido = { id: string; nome: string };
export type FrenteDaFila = FrenteDoPedido & { estado: "ativa" | "pausada" | "finalizada" };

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
  /** o arquivo que vai junto, como está agora no PC */
  arquivo?: ArquivoDoPedido;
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
  frentes: FrenteDoPedido[];
  /** ação de ferramenta: como está o conector, o que aconteceu depois do sim e o que ele pediu na conversa */
  situacao?: SituacaoFerramenta;
  acao?: AcaoDoPedido | null;
  pediu?: string | null;
};

export type ListaAprovacoes = { itens: Pedido[]; frentes: FrenteDaFila[]; pendentes: number; resolvidas_hoje: number };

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
  /** As frentes que a conversa alimenta (a cor, a inicial e a situação vêm para a tela "Ver trechos"). */
  frentes: (FrenteDoPedido & { trechos: number; inicial?: string; cor?: CorFrente; status?: StatusFrente })[];
};

export type MensagemZap = { id: string; autor: string; de_mim: boolean; texto: string; em: string };

/** Um trecho de conversa do WhatsApp numa frente: uma mensagem, com as outras frentes em que ela também está. */
export type TrechoZap = {
  id: string;
  autor: string;
  de_mim: boolean;
  texto: string;
  em: string;
  outras: FrenteDoPedido[];
};

/** Tela "Ver trechos": o que de uma conversa do WhatsApp entra numa frente, dos mais novos para os antigos. */
export type TrechosDaConversa = {
  conversa: { id: string; nome: string; retencao_dias: number };
  frente: FrenteCurta & { status: StatusFrente; finalizada_em: string | null };
  frentes: ConversaZap["frentes"];
  /** quantos trechos a frente tem desta conversa (a lista vem cortada em `limite`) */
  total: number;
  trechos: TrechoZap[];
};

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

// ---------------------------------------------------------------- frentes (rotas /api/frentes)

export type CorFrente = "laranja" | "verde" | "indigo" | "azul" | "rosa";
export type StatusFrente = "ativa" | "pausada" | "finalizada";

export type ContagensFrente = {
  /** demandas em aberto (propostas, na fila, em andamento ou esperando resposta) */
  demandas: number;
  propostas: number;
  esperam_voce: number;
  tarefas: number;
  relatorios_novos: number;
  /** nada em aberto e o último relatório ainda não lido */
  relatorio_pronto: boolean;
  chats: number;
};

export type Frente = {
  id: string;
  nome: string;
  inicial: string;
  cor: CorFrente;
  para_que_serve: string;
  status: StatusFrente;
  /** "Como está": texto com [[ ]] no que veio da memória */
  resumo: string;
  resumo_em: string | null;
  criada_em: string;
  atualizada_em: string;
  pausada_em: string | null;
  finalizada_em: string | null;
  relatorio_final_id: string | null;
  contagens: ContagensFrente;
};

export type FrenteCurta = { id: string; nome: string; inicial: string; cor: CorFrente; status?: StatusFrente };

export type StatusDemanda = "proposta" | "na_fila" | "em_andamento" | "pergunta" | "concluida" | "parada" | "recusada";

export type Demanda = {
  id: string;
  frente_id: string;
  texto: string;
  origem: "voce" | "alice";
  status: StatusDemanda;
  /** "sem", "hoje", "amanha-cedo" ou uma data dita por ele */
  prazo: string;
  avisar: boolean;
  /** proposta: o que mudou e levou a Alice a propor */
  motivo: string;
  /** proposta: variações do sim (botões "Aprovar, ...") */
  opcoes: { id: string; rotulo: string }[];
  pergunta: { texto: string; opcoes: string[] } | null;
  progresso: string;
  criada_em: string;
  iniciada_em: string | null;
  concluida_em: string | null;
  relatorio_id: string | null;
};

export type ItemRelatorio = { titulo: string; preco: string; onde: string; nota: string };

export type Relatorio = {
  id: string;
  frente_id: string;
  demanda_id: string | null;
  tipo: "demanda" | "tarefa" | "final";
  titulo: string;
  conteudo: {
    o_que_fiz?: string;
    o_que_falta?: string;
    itens?: ItemRelatorio[];
    itens_nota?: string;
    como_chegou?: string[];
    /** o resultado inteiro, com as mesmas formas da conversa */
    detalhes?: string;
    /** relatório final */
    aconteceu?: string;
    lembrar?: string;
    aberto?: string;
  };
  criado_em: string;
  duracao_s: number | null;
  lido: boolean;
  arquivado: boolean;
  novo: boolean;
  ajuste: string | null;
  guardado_episodio: string | null;
  /** relatório de tarefa agendada: o "quando" dela, como ele escreveu ("todo dia às 19h") */
  tarefa_quando?: string | null;
  /** só no GET de um relatório */
  pedido?: string;
  pedido_em?: string;
  demanda_status?: StatusDemanda;
  historico?: { id: string; criado_em: string; ajuste: string | null }[];
  frente?: FrenteCurta;
};

export type ChatDaFrente = { conversa_id: string; origem: string; titulo: string; trechos: number };
export type Tarefa = {
  id: string;
  frente_id: string;
  titulo: string;
  quando: string;
  status: string;
  criada_em: string;
  /** próxima vez que o agendador roda (UTC); null quando não vai rodar mais */
  proxima_em?: string | null;
  /** todo dia, toda semana, todo mês */
  repete?: boolean;
};
/** Uma rodada da tarefa agendada: a da hora marcada ou a de Rodar agora. */
export type RodadaTarefa = {
  id: string;
  status: "na_fila" | "rodando" | "concluida" | "lembrete" | "falhou" | "parada";
  disparada_em: string;
  concluida_em: string | null;
  motivo: string;
  relatorio_id: string | null;
};
/** Linha da tela "Tarefas agendadas": a tarefa com a frente e a última rodada. */
export type TarefaAgendada = Omit<Tarefa, "frente_id"> & {
  frente: FrenteCurta & { status: StatusFrente };
  ultima: RodadaTarefa | null;
};
export type TarefasAgendadas = {
  tarefas: TarefaAgendada[];
  /** as próximas execuções, em ordem, só de frentes ativas */
  proximas: { em: string; tarefa_id: string; titulo: string }[];
};
export type Espera = { tipo: "proposta" | "pergunta" | "relatorio"; titulo: string; ref: string };

export type DetalheFrente = Frente & {
  desde_visita: { desde: string; eventos: { texto: string; fonte: string; em: string }[] };
  demandas: Demanda[];
  concluidas: number;
  relatorios: Relatorio[];
  esperam_voce: Espera[];
  chats: ChatDaFrente[];
  tarefas: Tarefa[];
  /** os lembretes ligados a esta frente (moram em Avisos) */
  lembretes?: Lembrete[];
  /** nomes dos segredos liberados para esta frente */
  segredos: string[];
  memoria: { lembrancas: number };
};

export type TrechoSugerido = {
  episodio_id: string;
  conversa_id?: string | null;
  mensagem_id?: number | null;
  chat: string;
  origem?: string;
  quem: string;
  em: string;
  texto: string;
  marcado: boolean;
  nota?: string;
};

export type SugestaoFrente = {
  id: string;
  tipo: "criar_frente";
  titulo: string;
  nome: string;
  motivo: string;
  para_que_serve: string;
  trechos: TrechoSugerido[];
  tarefa: { titulo: string; quando: string } | null;
  status: string;
  criada_em: string;
};

export type SugestaoMover = {
  id: string;
  tipo: "mover_trecho";
  titulo: string;
  de: string;
  para: string;
  para_nome: string;
  conversa_id: string;
  mensagem_ids: number[];
  motivo: string;
  criada_em: string;
};

export type ListaFrentes = { frentes: Frente[]; sugestoes: SugestaoFrente[]; cores: CorFrente[] };

export type CartaoDemanda = {
  id: string;
  texto: string;
  status: StatusDemanda;
  relatorio_id: string | null;
  frente: FrenteCurta;
};

/** O que a conversa mostra das frentes. Chaves dos mapas: id da mensagem DO FELIPE (como texto). */
export type FrentesDaConversa = {
  alimenta: (FrenteCurta & { trechos: number })[];
  trechos: Record<string, FrenteCurta[]>;
  demandas: Record<string, CartaoDemanda>;
  sugestoes: SugestaoMover[];
};

export type Finalizacao = {
  frente: Frente;
  relatorio_final: Relatorio | null;
  tarefas: Tarefa[];
  /** quantos lembretes continuam em Avisos, sem frente */
  lembretes?: number;
  chats: number;
  segredos: string[];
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
  /** sem_cliente: esta instalação não tem o app de login do Google (cópia montada do código; não aparece na lista) */
  situacao: "sem_cliente" | "desconectado" | "conectado" | "reconectar";
  conta: string;
  conectado_em: string;
  motivo: string;
  /** o Google ainda está conferindo o app oficial: ele avisa que não verificou o app antes de Continuar */
  aviso_nao_verificado?: boolean;
  preferencias: { calendario: string; fuso: string; lembrete_minutos: number };
  lembretes_possiveis: number[];
  atividade: { em: string; texto: string }[];
  pendentes: { id: string; resumo: string; vence_em: string }[];
  conexao: ConexaoConector;
  queda?: QuedaConector | null;
};

// --- convite da agenda na fila ---------------------------------------------------------------

/** Os dados de um pedido do tipo "convite" (Google Agenda). Título, local e choques vêm da agenda: só texto. */
export type DadosConvite = {
  pedido_conector: string;
  conector: string;
  evento_id: string;
  titulo: string;
  inicio: string;
  fim: string | null;
  dia_inteiro: boolean;
  local: string;
  link: string;
  pessoas: { nome: string; email: string }[];
  choque: { titulo: string; inicio: string; fim: string }[];
  /** por que o último envio não saiu */
  erro?: "sem_conexao" | "precisa_conectar_de_novo" | "evento_sumiu" | "erro";
  enviados?: string[];
  ja_estavam?: string[];
};

// --- navegador da Alice (alice-navegador) ----------------------------------------------------

export type ChaveLogin = "usuario" | "senha" | "codigo";
/** Um campo de login que a Alice achou na página, numerado como o selo na foto da aba. */
export type CampoLogin = { chave: ChaveLogin; numero: number; rotulo: string };

/** Os dados de um pedido do tipo "navegador" na fila. Título, URL e elemento vêm da página: mostrar só como texto. */
export type DadosNavegador = {
  navegador_id: string;
  pedido: "confirmacao" | "hand_off";
  acao: string;
  handoff: "login" | "senha" | "2fa" | "captcha" | "pagamento" | "outro" | null;
  aba: string;
  dominio: string | null;
  url: string;
  titulo: string;
  elemento: string;
  efeito: string;
  motivo: string;
  valores: string[];
  campos: CampoLogin[];
  enviar: { numero: number; rotulo: string } | null;
  vence: string | null;
  tem_imagem: boolean;
  sensivel: boolean;
  digital: boolean;
  resumo: string;
  dominio_atual?: string;
  dominio_mudou?: boolean;
};

export type NivelSite = "livre" | "confirmar" | "leitura" | "bloqueado";
export type LoginNoPerfil = { dominio: string; desde: string; ultimo: string };
export type ConfigNavegador = {
  modo: "cdp" | "extensao";
  sites: Record<string, NivelSite>;
  /** quantos domínios (bancos, corretoras, cofres de senha) ficam sempre bloqueados */
  sempreBloqueados: number;
  extensao: { perfil: string; cor: string; comToken: boolean };
};

export type ResumoNavegador =
  | { instalado: false }
  | {
      instalado: true;
      online: boolean;
      parado?: boolean;
      modo?: "cdp" | "extensao";
      conexao: { estado: "desconhecido" | "conectando" | "conectado" | "desconectado"; motivo?: string | null };
      logins?: LoginNoPerfil[];
      config?: ConfigNavegador;
    };

export type FotoDaAba = { tipo: string; dados: string };

/** O que volta de preencher um login pelo app. Nunca traz o que foi digitado. */
export type RespostaPreencher = {
  desfecho: "entrou" | "preenchido" | "proximo_passo" | "dominio_mudou";
  pedido: Pedido;
  proximo: Pedido | null;
};
