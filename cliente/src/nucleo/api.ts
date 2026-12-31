import type {
  AntesDeApagar,
  Arquivo,
  FotoPedida,
  OQueMudou,
  PastaLiberada,
  PedacoArquivo,
  PerguntaAlice,
  Previa,
  ResumoArquivos,
} from "./arquivos";
import type { CartaoEntendi } from "./entendi";
import type {
  AcaoDela,
  BuscaHistorico,
  CampoDaAcao,
  ConectorFora,
  Historico,
  LigandoFora,
  ModoPadrao,
  QuedaConector,
  RegrasDela,
  VistoDeFora,
} from "./ferramentas";
import type {
  CampoNovo,
  CartaoGuardado,
  CliqueGuardado,
  CofreInteiro,
  Confirmado,
  Dado,
  DadosENotas,
  ItemAberto,
  ItemCofre,
  Liberar,
  MudancaDoItem,
  NotaAberta,
  NovoItem,
  PastaCofre,
  SugestaoGuardar,
  Vence,
} from "./guardados";
import type { AcaoLembrete, CartaoAlice, Lembrete, ListaLembretes, MudancaCartao, OpcaoAdiar } from "./lembretes";
import type {
  AcaoMexer,
  Liberadas,
  ModoPasta,
  PainelMexer,
  PastaOlhada,
  PastaParaLiberar,
  PrazoInteiro,
  SugestaoDePasta,
} from "./mexer";
import type { AcaoPecaNavegador, PecaNavegador } from "./navegadorPeca";
import type {
  AndamentoEsquecer,
  CorrecaoSabe,
  DetalheSabe,
  EscolhaSabe,
  FiltrosSabe,
  LembrancaSabe,
  ListaSabe,
  OpcoesSabe,
  PreviaEsquecer,
  ResultadoSabe,
} from "./sabe";
import type {
  AbaAprovacoes,
  Conector,
  ConexaoConector,
  ConfigNavegador,
  Conversa,
  ConversaZap,
  Demanda,
  DetalheFrente,
  DetalhePedido,
  EventoResposta,
  Finalizacao,
  FotoDaAba,
  Frente,
  FrentesDaConversa,
  Lembranca,
  ListaAprovacoes,
  ListaFrentes,
  Mensagem,
  MudancaDaConversa,
  PareamentoCelular,
  Pedido,
  Relatorio,
  RespostaPreencher,
  ResultadoDaBusca,
  ResumoAprovacoes,
  ResumoCelulares,
  ResumoNavegador,
  ResumoWhatsApp,
  RodadaTarefa,
  SugestaoFrente,
  Tarefa,
  TarefasAgendadas,
  TrechosDaConversa,
} from "./tipos";
import type { Transporte } from "./transporte";

/** Tudo que as telas pedem ao núcleo, sobre qualquer transporte. */
export type GastoGrafo = {
  mes_usd: number;
  dia_usd: number;
  limite_mes_usd: number;
  limite_dia_usd: number;
  mes: number;
  parou_em?: string | null;
  parou_por?: "mes" | "dia" | null;
};
export type CoberturaBusca = { jeito: string; episodios: number; com_vetor: number; modelo: string | null };

export class ApiAlice {
  constructor(private readonly t: Transporte) {}

  // conversas
  /** `limite`: quantas além das fixadas, que vêm sempre todas. */
  conversas = (limite?: number) =>
    this.t.pedir<Conversa[]>("GET", `/api/conversas${limite ? `?limite=${limite}` : ""}`);
  umaConversa = (id: string) => this.t.pedir<Conversa>("GET", `/api/conversas/${e(id)}`);
  procurarConversas = (q: string) => this.t.pedir<ResultadoDaBusca>("GET", `/api/conversas/buscar${consulta({ q })}`);
  mudarConversa = (id: string, m: MudancaDaConversa) => this.t.pedir<Conversa>("PATCH", `/api/conversas/${e(id)}`, m);
  /** Um nome dado pela Alice, sem salvar. `menos`: os que ele já viu. */
  pedirNome = (id: string, menos: string[] = []) =>
    this.t.pedir<{ nome: string }>("POST", `/api/conversas/${e(id)}/nome`, { menos });
  novaConversa = () => this.t.pedir<Conversa>("POST", "/api/conversas");
  mensagens = (id: string) => this.t.pedir<Mensagem[]>("GET", `/api/conversas/${id}/mensagens`);
  /** `arquivos` e `pastas`: os ids do que ele anexou; com eles o texto pode ir vazio. */
  responder = (
    id: string,
    texto: string,
    anexos: { arquivos?: string[]; pastas?: string[] } = {},
  ): AsyncIterable<EventoResposta> => this.t.fluxo(`/api/conversas/${id}/mensagens`, { texto, ...anexos });
  reenviar = (id: string): AsyncIterable<EventoResposta> =>
    this.t.fluxo(`/api/conversas/${id}/mensagens`, { reenviar: true });
  /** Botão Parar: a resposta em curso termina com o evento "parada". */
  parar = (id: string) => this.t.pedir<null>("POST", `/api/conversas/${id}/parar`);

  // arquivos na conversa. O núcleo sem arquivos responde 404 em resumoArquivos: a tela não mostra o clipe.
  resumoArquivos = () => this.t.pedir<ResumoArquivos>("GET", "/api/arquivos");
  comecarEnvio = (conversa: string, nome: string, tamanho: number) =>
    this.t.pedir<Arquivo>("POST", "/api/arquivos/envios", { conversa, nome, tamanho });
  mandarPedaco = (id: string, de: number, dados: string) =>
    this.t.pedir<Arquivo>("PUT", `/api/arquivos/envios/${e(id)}`, { de, dados });
  descartarEnvio = (id: string) => this.t.pedir<null>("DELETE", `/api/arquivos/envios/${e(id)}`);
  abrirComSenha = (id: string, senha: string) =>
    this.t.pedir<Arquivo>("POST", `/api/arquivos/${e(id)}/senha`, { senha });
  verArquivo = (id: string) => this.t.pedir<Arquivo & { fotos: string[] }>("GET", `/api/arquivos/${e(id)}`);
  /** `lado`: o maior lado da imagem, em pixels. `resumo`: só o começo, para o cartão. */
  previaDoArquivo = (
    id: string,
    /** `original`: o texto de um CSV, em vez da tabela */
    o: { pagina?: number; lado?: number; resumo?: boolean; original?: boolean } = {},
  ) => this.t.pedir<Previa>("GET", `/api/arquivos/${e(id)}/previa${busca(o)}`);
  pedacoDoArquivo = (id: string, de: number) =>
    this.t.pedir<PedacoArquivo>("GET", `/api/arquivos/${e(id)}/pedaco?de=${de}`);
  /** De um arquivo de texto que ela refez: o que entrou e o que saiu. */
  oQueMudou = (id: string) => this.t.pedir<OQueMudou>("GET", `/api/arquivos/${e(id)}/mudou`);
  /** A versão anterior volta a valer, como uma versão nova. */
  voltarVersao = (id: string) => this.t.pedir<Arquivo>("POST", `/api/arquivos/${e(id)}/voltar`);
  planilhaDaTabela = (titulo: string, linhas: string[][], total: boolean) =>
    this.t.pedir<{ nome: string; dados: string }>("POST", "/api/planilha", { titulo, linhas, total });
  // fotos de cartões que uma tela precisa fazer
  fotosPedidas = () => this.t.pedir<{ fotos: FotoPedida[] }>("GET", "/api/fotos");
  pedirFoto = (mensagem: number, titulo: string) =>
    this.t.pedir<{ id: string }>("POST", "/api/fotos", { mensagem, titulo });
  pegarFoto = (id: string) => this.t.pedir<{ pegou: boolean }>("POST", `/api/fotos/${e(id)}/pegar`);
  fotoPronta = (id: string, arquivo: string) =>
    this.t.pedir<unknown>("POST", `/api/fotos/${e(id)}/pronta`, { arquivo });
  fotoFalhou = (id: string) => this.t.pedir<unknown>("POST", `/api/fotos/${e(id)}/falhou`);
  /** Um PDF, uma planilha ou um documento que ela não conseguiu montar. */
  montarDeNovo = (id: string) => this.t.pedir<Arquivo>("POST", `/api/arquivos/${e(id)}/tentar`);
  antesDeApagarArquivo = (id: string) => this.t.pedir<AntesDeApagar>("GET", `/api/arquivos/${e(id)}/apagar`);
  apagarArquivo = (id: string, esquecer: boolean) =>
    this.t.pedir<Arquivo>("DELETE", `/api/arquivos/${e(id)}?esquecer=${esquecer}`);
  /** As pastas do PC que ela pode ler. `conversa`: só as que valem nela. */
  pastas = (conversa?: string) =>
    this.t.pedir<{ pastas: PastaLiberada[] }>("GET", `/api/pastas${conversa ? `?conversa=${e(conversa)}` : ""}`);
  arquivoDaPasta = (pasta: string, nome: string) =>
    this.t.pedir<Pick<Arquivo, "nome" | "tipo" | "selo" | "detalhe" | "tamanho">>(
      "GET",
      `/api/pastas/${e(pasta)}/arquivo${busca({ nome })}`,
    );
  previaDaPasta = (pasta: string, nome: string, o: { pagina?: number; lado?: number } = {}) =>
    this.t.pedir<Previa>("GET", `/api/pastas/${e(pasta)}/previa${busca({ nome, ...o })}`);
  /** Copia um arquivo da pasta para a conversa. */
  trazerDaPasta = (pasta: string, nome: string, conversa: string) =>
    this.t.pedir<Arquivo>("POST", `/api/pastas/${e(pasta)}/trazer`, { nome, conversa });
  /** Ele respondeu a uma pergunta da Alice (pasta, senha ou escolha). */
  responderPergunta = (id: string, como: string) =>
    this.t.pedir<PerguntaAlice>("POST", `/api/perguntas/${e(id)}`, { como });

  // só no PC: caminhos deste computador, que o celular nunca vê nem escolhe
  olharPasta = (caminho: string, conversa: string | null) =>
    this.t.pedir<PastaOlhada>("POST", "/api/no-pc/pastas/olhar", { caminho, conversa });
  /** `assim_mesmo`: a pasta é muito grande, a tela avisou e ele quis mesmo assim. */
  liberarPasta = (caminho: string, alcance: "conversa" | "sempre", conversa: string | null, assim_mesmo = false) =>
    this.t.pedir<{ id: string; nome: string }>("POST", "/api/no-pc/pastas", {
      caminho,
      alcance,
      conversa,
      assim_mesmo,
    });
  antesDeTirarPasta = (id: string) =>
    this.t.pedir<{ lembrancas: number; assuntos: string[] }>("GET", `/api/no-pc/pastas/${e(id)}/tirar`);
  tirarPasta = (id: string, esquecer = false) =>
    this.t.pedir<{ id: string; nome: string; esquecidas: number }>(
      "POST",
      `/api/no-pc/pastas/${e(id)}/tirar?esquecer=${esquecer}`,
    );
  voltarPasta = (id: string) => this.t.pedir<{ id: string; nome: string }>("POST", `/api/no-pc/pastas/${e(id)}/voltar`);
  acharPasta = (id: string, caminho: string) =>
    this.t.pedir<{ id: string; nome: string }>("POST", `/api/no-pc/pastas/${e(id)}/achar`, { caminho });
  apagarTodosOsArquivos = () =>
    this.t.pedir<{ apagados: number; liberei: string; ficaram: number }>("POST", "/api/no-pc/arquivos/apagar-tudo");

  // mexer no PC: o painel, o que cada ação mudou, e (só no computador) o que dá poder a ela
  painelMexer = () => this.t.pedir<PainelMexer>("GET", "/api/mexer");
  acaoMexer = (id: string) => this.t.pedir<AcaoMexer>("GET", `/api/mexer/acoes/${e(id)}`);
  refazerMexer = (id: string) => this.t.pedir<AcaoMexer>("POST", `/api/mexer/acoes/${e(id)}/refazer`);
  continuarMexer = (id: string) => this.t.pedir<AcaoMexer>("POST", `/api/mexer/acoes/${e(id)}/continuar`);
  modoDaPasta = (id: string, modo: ModoPasta) =>
    this.t.pedir<PainelMexer>("PUT", `/api/mexer/pastas/${e(id)}/modo`, { modo });
  tirarPastaMexer = (id: string) => this.t.pedir<PainelMexer>("POST", `/api/mexer/pastas/${e(id)}/tirar`);
  desligarInteiro = () => this.t.pedir<PainelMexer>("POST", "/api/mexer/inteiro/desligar");
  ligarMexer = (sim: boolean) => this.t.pedir<PainelMexer>("PUT", "/api/no-pc/mexer/ligado", { sim });
  sugestoesDePasta = () => this.t.pedir<SugestaoDePasta[]>("GET", "/api/no-pc/mexer/sugestoes");
  liberarPastas = (pastas: PastaParaLiberar[]) =>
    this.t.pedir<Liberadas>("POST", "/api/no-pc/mexer/pastas", { pastas });
  criarSemPerguntar = (id: string, sim: boolean) =>
    this.t.pedir<PainelMexer>("PUT", `/api/no-pc/mexer/pastas/${e(id)}/criar`, { sim });
  /** O computador pede a digital ou a senha antes. `mesmo_assim`: ele não tem como pedir e ele já foi avisado. */
  ligarInteiro = (prazo: PrazoInteiro, mesmo_assim = false) =>
    this.t.pedir<PainelMexer>("POST", "/api/no-pc/mexer/inteiro", { prazo, mesmo_assim });
  prazoDoInteiro = (prazo: PrazoInteiro, mesmo_assim = false) =>
    this.t.pedir<PainelMexer>("PUT", "/api/no-pc/mexer/inteiro/prazo", { prazo, mesmo_assim });
  viDesligarSozinho = () => this.t.pedir<PainelMexer>("POST", "/api/no-pc/mexer/inteiro/visto");
  abrirNoObsidian = (acao: string) => this.t.pedir<null>("POST", `/api/no-pc/mexer/acoes/${e(acao)}/obsidian`);

  // lembretes: a visão Avisos e os cartões da conversa
  lembretes = () => this.t.pedir<ListaLembretes>("GET", "/api/lembretes");
  criarLembrete = (l: { titulo: string; quando: string; frente_id?: string | null }) =>
    this.t.pedir<Lembrete>("POST", "/api/lembretes", l);
  /** Enquanto ele digita o "quando": como a Alice entendeu, ou um erro com a frase que diz como escrever. */
  entenderQuando = (quando: string) =>
    this.t.pedir<{ em: string; repete: boolean; texto: string }>(
      "GET",
      `/api/lembretes/entender?quando=${encodeURIComponent(quando)}`,
    );
  editarLembrete = (id: string, m: { titulo?: string; quando?: string; frente_id?: string | null }) =>
    this.t.pedir<AcaoLembrete>("PATCH", `/api/lembretes/${e(id)}`, m);
  /** `ocorrencia`: a vez que a tela mostrava. `em`: a hora do toque, quando ele chega depois. */
  lembreteFeito = (id: string, v: { ocorrencia?: string; em?: string } = {}) =>
    this.t.pedir<AcaoLembrete>("POST", `/api/lembretes/${e(id)}/feito`, v);
  adiarLembrete = (id: string, a: { opcao?: OpcaoAdiar; quando?: string; ocorrencia?: string; em?: string }) =>
    this.t.pedir<AcaoLembrete>("POST", `/api/lembretes/${e(id)}/adiar`, a);
  apagarLembrete = (id: string) => this.t.pedir<AcaoLembrete>("DELETE", `/api/lembretes/${e(id)}`);
  desfazerLembrete = (acao: string) =>
    this.t.pedir<{ lembrete: Lembrete }>("POST", `/api/lembretes/acoes/${e(acao)}/desfazer`);
  aceitarCartao = (id: string, m: MudancaCartao = {}) =>
    this.t.pedir<CartaoAlice>("POST", `/api/lembretes/cartoes/${e(id)}/aceitar`, m);
  recusarCartao = (id: string) => this.t.pedir<CartaoAlice>("POST", `/api/lembretes/cartoes/${e(id)}/recusar`);
  desfazerCartao = (id: string) => this.t.pedir<CartaoAlice>("POST", `/api/lembretes/cartoes/${e(id)}/desfazer`);

  // o que a Alice sabe
  /** `com`: uma lembrança que a página precisa alcançar. */
  sabe = (f: FiltrosSabe, p: { antes?: string; limite?: number; com?: string } = {}) =>
    this.t.pedir<ListaSabe>("GET", `/api/sabe${consulta({ ...f, ...p })}`);
  opcoesSabe = (f: FiltrosSabe) => this.t.pedir<OpcoesSabe>("GET", `/api/sabe/filtros${consulta(f)}`);
  procurarSabe = (q: string, f: FiltrosSabe) =>
    this.t.pedir<ResultadoSabe>("GET", `/api/sabe/procurar${consulta({ q, ...f })}`);
  /** As mensagens que não contam nada e ficam fora da lista. */
  vaziasSabe = (f: FiltrosSabe) => this.t.pedir<LembrancaSabe[]>("GET", `/api/sabe/vazias${consulta(f)}`);
  /** As mensagens de uma conversa do WhatsApp num dia, na ordem em que chegaram. */
  diaSabe = (conversa: string, dia: string, f: FiltrosSabe) =>
    this.t.pedir<LembrancaSabe[]>("GET", `/api/sabe/dia${consulta({ ...f, conversa, dia })}`);
  lembrancaSabe = (id: string) => this.t.pedir<DetalheSabe>("GET", `/api/sabe/lembrancas/${e(id)}`);
  /** `daAntiga`: depois de corrigir, as que ainda dizem o que a versão antiga dizia. */
  parecidasSabe = (id: string, daAntiga = false) =>
    this.t.pedir<LembrancaSabe[]>("GET", `/api/sabe/lembrancas/${e(id)}/parecidas${daAntiga ? "?da_antiga=true" : ""}`);
  corrigirSabe = (id: string, texto: string) =>
    this.t.pedir<CorrecaoSabe>("POST", `/api/sabe/lembrancas/${e(id)}/corrigir`, { texto });
  voltarSabe = (id: string) => this.t.pedir<LembrancaSabe>("POST", `/api/sabe/lembrancas/${e(id)}/voltar`);
  previaSabe = (x: EscolhaSabe) => this.t.pedir<PreviaEsquecer>("POST", "/api/sabe/previa", x);
  esquecerSabe = (x: EscolhaSabe & { na_conversa?: boolean }) =>
    this.t.pedir<AndamentoEsquecer>("POST", "/api/sabe/esquecer", x);
  andamentoSabe = (id: string) => this.t.pedir<AndamentoEsquecer>("GET", `/api/sabe/esquecer/${e(id)}`);

  // cofre: nenhuma rota devolve senha nem chave; o valor de um dado ou nota só vem de `mostrar`, depois da digital
  cofre = () => this.t.pedir<CofreInteiro>("GET", "/api/cofre");
  avisosDoCofre = () => this.t.pedir<ItemCofre[]>("GET", "/api/cofre/avisos");
  itemDoCofre = (id: string) => this.t.pedir<ItemAberto>("GET", `/api/cofre/itens/${e(id)}`);
  guardarNoCofre = (n: NovoItem) => this.t.pedir<ItemAberto>("POST", "/api/cofre", n);
  editarNoCofre = (id: string, m: MudancaDoItem) => this.t.pedir<ItemAberto>("PATCH", `/api/cofre/itens/${e(id)}`, m);
  trocarNoCofre = (id: string, v: { valor: string; mesmo_assim?: boolean } & Partial<Vence>) =>
    this.t.pedir<ItemAberto>("POST", `/api/cofre/itens/${e(id)}/valor`, v);
  adiarNoCofre = (id: string) => this.t.pedir<ItemAberto>("POST", `/api/cofre/itens/${e(id)}/adiar`);
  mostrarDoCofre = (id: string, m: { campo?: string; copiar?: boolean } & Confirmado) =>
    this.t.pedir<{ valor: string }>("POST", `/api/cofre/itens/${e(id)}/mostrar`, m);
  deixarLer = (id: string, m: { campo?: string } & Confirmado) =>
    this.t.pedir<{ tipo: "dado" | "nota"; id: string }>("POST", `/api/cofre/itens/${e(id)}/deixar-ler`, m);
  apagarDoCofre = (id: string) => this.t.pedir<null>("DELETE", `/api/cofre/itens/${e(id)}`);
  tirarLiberacao = (id: string) => this.t.pedir<ItemAberto>("DELETE", `/api/cofre/liberacoes/${e(id)}`);
  moverNoCofre = (ids: string[], pasta_id: string | null) =>
    this.t.pedir<{ movidos: number }>("POST", "/api/cofre/mover", { ids, pasta_id });
  criarPastaDoCofre = (nome: string) => this.t.pedir<PastaCofre>("POST", "/api/cofre/pastas", { nome });
  renomearPastaDoCofre = (id: string, nome: string) =>
    this.t.pedir<PastaCofre>("PATCH", `/api/cofre/pastas/${e(id)}`, { nome });
  apagarPastaDoCofre = (id: string) => this.t.pedir<null>("DELETE", `/api/cofre/pastas/${e(id)}`);

  // dados e notas: o que ela lê e repete igual
  dados = (q = "") => this.t.pedir<DadosENotas>("GET", `/api/dados${consulta({ q })}`);
  guardarDados = (d: {
    sobre: string;
    campos: CampoNovo[];
    quem?: "alice" | "eu";
    trocar?: boolean;
    com_numero?: boolean;
  }) => this.t.pedir<{ item?: string }>("POST", "/api/dados", d);
  editarGrupo = (d: { sobre: string; novo: string; campos: CampoNovo[] }) =>
    this.t.pedir<{ ok: boolean }>("PUT", "/api/dados/grupo", d);
  editarDado = (id: string, m: { sobre?: string; nome?: string; valor?: string }) =>
    this.t.pedir<Dado>("PATCH", `/api/dados/${e(id)}`, m);
  apagarDado = (id: string) => this.t.pedir<null>("DELETE", `/api/dados/${e(id)}`);
  antesDeProteger = (id: string) =>
    this.t.pedir<{ mensagens: number; titulo: string }>("GET", `/api/dados/${e(id)}/proteger`);
  protegerDado = (id: string, esquecer: boolean) =>
    this.t.pedir<{ item: string; nome: string }>("POST", `/api/dados/${e(id)}/proteger`, { esquecer });
  nota = (id: string) => this.t.pedir<NotaAberta>("GET", `/api/notas/${e(id)}`);
  versaoDaNota = (id: string, versao: number) =>
    this.t.pedir<{ nome: string; texto: string; em: string }>("GET", `/api/notas/${e(id)}/versoes/${versao}`);
  guardarNota = (n: { nome: string; texto: string; quem?: "alice" | "eu" }) =>
    this.t.pedir<{ id?: string; item?: string }>("POST", "/api/notas", n);
  editarNota = (id: string, n: { nome?: string; texto?: string }) =>
    this.t.pedir<NotaAberta>("PATCH", `/api/notas/${e(id)}`, n);
  apagarNota = (id: string) => this.t.pedir<null>("DELETE", `/api/notas/${e(id)}`);
  protegerNota = (id: string) => this.t.pedir<{ item: string }>("POST", `/api/notas/${e(id)}/proteger`);
  guardarSugestao = (id: string, n: { nome?: string; texto?: string } = {}) =>
    this.t.pedir<{ tipo: "nota" | "dado"; id: string }>("POST", `/api/sugestoes/${e(id)}/guardar`, n);
  dispensarSugestao = (id: string) => this.t.pedir<SugestaoGuardar>("POST", `/api/sugestoes/${e(id)}/dispensar`);
  voltarSugestao = (id: string) => this.t.pedir<SugestaoGuardar>("POST", `/api/sugestoes/${e(id)}/desfazer`);
  ligarSugestoes = (ligado: boolean) => this.t.pedir<{ sugerir: boolean }>("PUT", "/api/sugestoes", { ligado });
  /** Um botão num cartão de dados ou do cofre, embaixo de uma resposta. */
  clicarGuardado = (id: string, acao: string, c: CliqueGuardado = {}) =>
    this.t.pedir<{ cartao: CartaoGuardado; novos: CartaoGuardado[] }>("POST", `/api/guardados/${e(id)}/${acao}`, c);
  /** O sim num pedido de segredo. */
  liberarSegredo = (pid: string, l: Liberar) => this.t.pedir<Pedido>("POST", `/api/aprovacoes/${e(pid)}/liberar`, l);
  comoVaiChegar = (pid: string, m: { texto?: string } & Confirmado) =>
    this.t.pedir<{ texto: string }>("POST", `/api/aprovacoes/${e(pid)}/como-vai-chegar`, m);

  // grafo: gasto da extração no mês e nas últimas 24 h (Este computador e Ajustes > Memória)
  grafoGasto = () => this.t.pedir<GastoGrafo>("GET", "/api/grafo/gasto");
  buscaCobertura = () => this.t.pedir<CoberturaBusca>("GET", "/api/busca/cobertura");

  // celulares: só o PC (o nó não repassa estas rotas aos aparelhos)
  celulares = () => this.t.pedir<ResumoCelulares>("GET", "/api/celulares");
  revogarCelular = (id: string) => this.t.pedir<null>("DELETE", `/api/celulares/${encodeURIComponent(id)}`);
  parearCelular = () => this.t.pedir<PareamentoCelular>("POST", "/api/celulares/pareamento");
  pareamento = () => this.t.pedir<PareamentoCelular>("GET", "/api/celulares/pareamento");
  conferirPareamento = (id: string, igual: boolean) =>
    this.t.pedir<PareamentoCelular>("POST", `/api/celulares/pareamento/${encodeURIComponent(id)}/conferencia`, {
      igual,
    });
  cancelarPareamento = () => this.t.pedir<null>("DELETE", "/api/celulares/pareamento");

  // fila de aprovação
  resumoAprovacoes = () => this.t.pedir<ResumoAprovacoes>("GET", "/api/aprovacoes/resumo");
  aprovacoes = (aba: AbaAprovacoes = "pendentes") => this.t.pedir<ListaAprovacoes>("GET", `/api/aprovacoes?aba=${aba}`);
  pedido = (id: string) => this.t.pedir<DetalhePedido>("GET", `/api/aprovacoes/${encodeURIComponent(id)}`);
  /** `arquivo_visto`: o hash do arquivo que a tela mostrou; se ele mudou de novo, o núcleo recusa. */
  aprovar = (
    id: string,
    o: { texto?: string; mesmo_assim?: boolean; confirmado_com?: "digital" | "pin"; arquivo_visto?: string } & {
      /** ação de ferramenta: o que ele editou, "Não perguntar mais" e a marca do que a tela mostrou */
      campos?: Record<string, string>;
      nao_perguntar?: boolean;
      visto?: string;
    } = {},
  ) => this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/aprovar`, o);
  /** Como a ação fica com o que ele está editando. Não grava nada. */
  previaDaAcao = (id: string, campos: Record<string, string>) =>
    this.t.pedir<{ resumo: string; curto: string; aviso: string; campos: CampoDaAcao[]; tela?: unknown; sim?: string }>(
      "POST",
      `/api/aprovacoes/${encodeURIComponent(id)}/previa`,
      { campos },
    );
  recusar = (id: string, motivo = "") =>
    this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/recusar`, { motivo });
  reabrir = (id: string) => this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/reabrir`);
  /** Convite cujo evento sumiu da agenda: sai da fila para Recusadas, sem nada enviado. */
  tirarDaFila = (id: string) => this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/tirar`);
  tentarEnvio = (id: string) => this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/tentar`);
  cancelarEnvio = (id: string) => this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/cancelar`);
  outraVersao = (id: string, pedido: string) =>
    this.t.pedir<Pedido>("POST", `/api/aprovacoes/${encodeURIComponent(id)}/outra-versao`, { pedido });
  mudarPedido = (id: string, o: { texto?: string; nome?: string }) =>
    this.t.pedir<Pedido>("PATCH", `/api/aprovacoes/${encodeURIComponent(id)}`, o);

  // navegador da Alice: os pedidos dele estão na fila; mudar modo e níveis por site é só no PC
  navegador = () => this.t.pedir<ResumoNavegador>("GET", "/api/navegador");
  pararNavegador = () => this.t.pedir<ResumoNavegador>("POST", "/api/navegador/parar");
  retomarNavegador = () => this.t.pedir<ResumoNavegador>("POST", "/api/navegador/retomar");
  /** A peça do navegador (Conectores, ligar, versão nova, "Esta peça"): o supervisor deste PC responde. */
  /** null quando a Alice roda sem o supervisor (direto do código): aí o navegador não é uma peça. */
  pecaNavegador = () => this.t.pedir<PecaNavegador | null>("GET", "/api/navegador/peca");
  agirNaPecaNavegador = (acao: AcaoPecaNavegador, corpo?: { sim: boolean }) =>
    this.t.pedir<PecaNavegador>("POST", `/api/navegador/peca/${acao}`, corpo ?? {});
  entrarNoSite = (url: string) => this.t.pedir<Pedido>("POST", "/api/navegador/entrar", { url });
  mudarNavegador = (m: {
    modo?: ConfigNavegador["modo"];
    sites?: Record<string, ConfigNavegador["sites"][string] | null>;
  }) => this.t.pedir<ResumoNavegador>("PUT", "/api/navegador/config", m);
  fotoDaAba = (id: string) => this.t.pedir<FotoDaAba>("GET", `/api/aprovacoes/${e(id)}/navegador/imagem`);
  /** Login do cofre ou digitado no app: vai direto para o navegador no PC; só fica guardado se ele pedir. */
  preencherLogin = (
    id: string,
    o: {
      usuario?: string;
      senha?: string;
      codigo?: string;
      enviar: boolean;
      confirmado_com?: "digital" | "pin";
      /** o login do cofre que ele escolheu */
      item?: string;
      nao_perguntar?: boolean;
      /** o que ele digitou vai para o cofre, se o site aceitar */
      guardar?: { nome: string; pasta_id: string | null };
      /** a senha digitada substitui a do item que o site recusou */
      atualizar?: boolean;
    },
  ) => this.t.pedir<RespostaPreencher>("POST", `/api/aprovacoes/${e(id)}/navegador/preencher`, o);
  digitarNaJanela = (id: string) => this.t.pedir<{ ok: boolean }>("POST", `/api/aprovacoes/${e(id)}/navegador/janela`);

  // WhatsApp
  whatsapp = () => this.t.pedir<ResumoWhatsApp>("GET", "/api/whatsapp");
  pausarWhatsapp = (pausar: boolean) => this.t.pedir<ResumoWhatsApp>("POST", "/api/whatsapp/pausar", { pausar });
  desvincularWhatsapp = () => this.t.pedir<ResumoWhatsApp>("POST", "/api/whatsapp/desvincular");
  religarWhatsapp = () => this.t.pedir<ResumoWhatsApp>("POST", "/api/whatsapp/religar");
  vincularWhatsapp = (modo: "qr" | "codigo") =>
    this.t.pedir<ResumoWhatsApp>("POST", "/api/whatsapp/vincular", { modo });
  conversasZap = () => this.t.pedir<ConversaZap[]>("GET", "/api/whatsapp/conversas");
  configurarConversa = (id: string, o: { memoria?: boolean; sugerir?: boolean; retencao_dias?: number }) =>
    this.t.pedir<ConversaZap>("PATCH", `/api/whatsapp/conversas/${encodeURIComponent(id)}`, o);
  esquecerConversa = (id: string) =>
    this.t.pedir<{ esquecidas: number }>("DELETE", `/api/whatsapp/conversas/${encodeURIComponent(id)}/memoria`);
  /** "Ver trechos": os trechos desta conversa que estão numa frente (os `limite` mais novos). */
  trechosDaConversa = (conversaId: string, frenteId: string, limite = 30) =>
    this.t.pedir<TrechosDaConversa>("GET", `${caminhoDaFrente(conversaId, frenteId)}?limite=${limite}`);
  /** Tirar desta frente e Desfazer: é ele mesmo agindo, então não passa por Aprovações. */
  tirarTrecho = (conversaId: string, frenteId: string, trecho: string) =>
    this.t.pedir<{ ok: boolean }>("DELETE", caminhoDoTrecho(conversaId, frenteId, trecho));
  religarTrecho = (conversaId: string, frenteId: string, trecho: string) =>
    this.t.pedir<{ ok: boolean }>("POST", caminhoDoTrecho(conversaId, frenteId, trecho));

  // frentes (o nó repassa todas aos celulares)
  frentes = () => this.t.pedir<ListaFrentes>("GET", "/api/frentes");
  frente = (id: string) => this.t.pedir<DetalheFrente>("GET", `/api/frentes/${e(id)}`);
  criarFrente = (f: { nome: string; para_que_serve?: string; cor?: string }) =>
    this.t.pedir<Frente>("POST", "/api/frentes", f);
  editarFrente = (id: string, f: { nome?: string; para_que_serve?: string; cor?: string }) =>
    this.t.pedir<Frente>("PATCH", `/api/frentes/${e(id)}`, f);
  visitarFrente = (id: string) => this.t.pedir<null>("POST", `/api/frentes/${e(id)}/visita`);
  mudarSituacao = (id: string, status: "ativa" | "pausada") =>
    this.t.pedir<Frente>("POST", `/api/frentes/${e(id)}/situacao`, { status });
  finalizacao = (id: string) => this.t.pedir<Finalizacao>("GET", `/api/frentes/${e(id)}/finalizacao`);
  guardarRelatorioFinal = (id: string, r: { aconteceu: string; lembrar: string; aberto: string }) =>
    this.t.pedir<Relatorio>("PUT", `/api/frentes/${e(id)}/relatorio-final`, r);
  finalizar = (
    id: string,
    relatorio: { aconteceu: string; lembrar: string; aberto: string },
    destinos: Record<string, string>,
  ) => this.t.pedir<Frente>("POST", `/api/frentes/${e(id)}/finalizar`, { relatorio, destinos });
  demandasConcluidas = (id: string) => this.t.pedir<Demanda[]>("GET", `/api/frentes/${e(id)}/demandas?concluidas=true`);
  deixarDemanda = (id: string, d: { texto: string; prazo: string; avisar: boolean }) =>
    this.t.pedir<Demanda>("POST", `/api/frentes/${e(id)}/demandas`, d);
  aprovarDemanda = (id: string, a: { opcao?: string; texto?: string }) =>
    this.t.pedir<Demanda>("POST", `/api/frentes/demandas/${e(id)}/aprovar`, a);
  recusarDemanda = (id: string) => this.t.pedir<Demanda>("POST", `/api/frentes/demandas/${e(id)}/recusar`);
  pararDemanda = (id: string) => this.t.pedir<Demanda>("POST", `/api/frentes/demandas/${e(id)}/parar`);
  responderDemanda = (id: string, opcao: string) =>
    this.t.pedir<Demanda>("POST", `/api/frentes/demandas/${e(id)}/responder`, { opcao });
  relatorios = (id: string, arquivados = false) =>
    this.t.pedir<Relatorio[]>("GET", `/api/frentes/${e(id)}/relatorios${arquivados ? "?arquivados=true" : ""}`);
  relatorio = (id: string) => this.t.pedir<Relatorio>("GET", `/api/frentes/relatorios/${e(id)}`);
  marcarLido = (id: string) => this.t.pedir<Relatorio>("POST", `/api/frentes/relatorios/${e(id)}/lido`);
  arquivarRelatorio = (id: string) => this.t.pedir<Relatorio>("POST", `/api/frentes/relatorios/${e(id)}/arquivar`);
  pedirAjuste = (id: string, texto: string) =>
    this.t.pedir<Demanda>("POST", `/api/frentes/relatorios/${e(id)}/ajuste`, { texto });
  guardarNaMemoria = (id: string) => this.t.pedir<Relatorio>("POST", `/api/frentes/relatorios/${e(id)}/guardar`);
  agendar = (id: string, t: { titulo: string; quando: string }) =>
    this.t.pedir<Tarefa>("POST", `/api/frentes/${e(id)}/tarefas`, t);
  cancelarTarefa = (id: string) => this.t.pedir<null>("DELETE", `/api/frentes/tarefas/${e(id)}`);
  /** A tela "Tarefas agendadas": as tarefas de todas as frentes e as próximas execuções. */
  tarefasAgendadas = () => this.t.pedir<TarefasAgendadas>("GET", "/api/frentes/tarefas");
  /** Rodar agora: a mesma rodada da hora marcada, sem mudar a próxima vez. */
  rodarTarefa = (id: string) => this.t.pedir<RodadaTarefa>("POST", `/api/frentes/tarefas/${e(id)}/rodar`);
  ligarChat = (id: string, conversaId: string) =>
    this.t.pedir<{ trechos: number }>("POST", `/api/frentes/${e(id)}/chats`, { conversa_id: conversaId });
  desligarChat = (id: string, conversaId: string) =>
    this.t.pedir<null>("DELETE", `/api/frentes/${e(id)}/chats/${e(conversaId)}`);
  memoriaDaFrente = (id: string) => this.t.pedir<Lembranca[]>("GET", `/api/frentes/${e(id)}/memoria`);
  frentesDaConversa = (conversaId: string) =>
    this.t.pedir<FrentesDaConversa>("GET", `/api/frentes/conversa/${e(conversaId)}`);
  ligarTrecho = (frenteId: string, conversaId: string, mensagemId: number) =>
    this.t.pedir<FrentesDaConversa>("POST", `/api/frentes/${e(frenteId)}/trechos`, {
      conversa_id: conversaId,
      mensagem_id: mensagemId,
    });
  desligarTrecho = (frenteId: string, conversaId: string, mensagemId: number) =>
    this.t.pedir<FrentesDaConversa>(
      "DELETE",
      `/api/frentes/${e(frenteId)}/trechos?conversa_id=${e(conversaId)}&mensagem_id=${mensagemId}`,
    );
  sugestao = (id: string) => this.t.pedir<SugestaoFrente>("GET", `/api/frentes/sugestoes/${e(id)}`);
  aceitarSugestao = (
    id: string,
    a: { nome?: string; cor?: string; para_que_serve?: string; trechos?: string[]; com_tarefa?: boolean } = {},
  ) => this.t.pedir<Frente>("POST", `/api/frentes/sugestoes/${e(id)}/aceitar`, a);
  recusarSugestao = (id: string, naoSugerir = false) =>
    this.t.pedir<null>("POST", `/api/frentes/sugestoes/${e(id)}/recusar`, { nao_sugerir: naoSugerir });
  adiarSugestao = (id: string) => this.t.pedir<null>("POST", `/api/frentes/sugestoes/${e(id)}/adiar`);
  // conectores: o celular vê, muda o aviso e desconecta; conectar começa só no PC
  conectores = () => this.t.pedir<Conector[]>("GET", "/api/conectores");
  // o que eu entendi (D2): o cartão do primeiro dia
  cartoesEntendi = (conversa: string) =>
    this.t.pedir<CartaoEntendi[]>("GET", `/api/entendi?conversa=${encodeURIComponent(conversa)}`);
  /** sem conversa, a alice-api abre uma nova com o pedido e o cartão de escolher o arquivo */
  trazerDeOutroAssistente = (conversa?: string) =>
    this.t.pedir<CartaoEntendi>("POST", "/api/entendi/arquivo", { conversa });
  lerExportacao = (id: string, caminho: string) =>
    this.t.pedir<CartaoEntendi>("POST", `/api/entendi/${encodeURIComponent(id)}/arquivo`, { caminho });
  guardarEntendi = (id: string, itens: { id: string; texto?: string }[]) =>
    this.t.pedir<CartaoEntendi>("POST", `/api/entendi/${encodeURIComponent(id)}/guardar`, { itens });
  acaoEntendi = (id: string, acao: "adiar" | "reabrir" | "cancelar" | "tentar") =>
    this.t.pedir<CartaoEntendi>("POST", `/api/entendi/${encodeURIComponent(id)}/${acao}`);
  primeirosPassos = () => this.t.pedir<DadosPrimeirosPassos>("GET", "/api/primeiros-passos");
  mudarPrimeirosPassos = (m: { fechada?: boolean; concluida?: boolean }) =>
    this.t.pedir<DadosPrimeirosPassos>("POST", "/api/primeiros-passos", m);
  conector = (nome: string) => this.t.pedir<Conector>("GET", `/api/conectores/${encodeURIComponent(nome)}`);
  conectar = (nome: string) =>
    this.t.pedir<ConexaoConector>("POST", `/api/conectores/${encodeURIComponent(nome)}/conexao`);
  conexaoConector = (nome: string) =>
    this.t.pedir<ConexaoConector>("GET", `/api/conectores/${encodeURIComponent(nome)}/conexao`);
  cancelarConexao = (nome: string) =>
    this.t.pedir<null>("DELETE", `/api/conectores/${encodeURIComponent(nome)}/conexao`);
  desconectar = (nome: string) =>
    this.t.pedir<{ google_confirmou: boolean }>("DELETE", `/api/conectores/${encodeURIComponent(nome)}`);
  // o que ela faz sem perguntar, tudo o que ela fez e os conectores fora do catálogo (ligar um deles é só no PC)
  regrasDela = () => this.t.pedir<RegrasDela>("GET", "/api/portao/regras");
  tirarRegra = (id: string) => this.t.pedir<RegrasDela>("DELETE", `/api/portao/regras/${e(id)}`);
  voltarRegra = (id: string) => this.t.pedir<RegrasDela>("POST", `/api/portao/regras/${e(id)}/voltar`);
  mudarPadrao = (chave: string, modo: ModoPadrao) =>
    this.t.pedir<RegrasDela>("PUT", "/api/portao/padrao", { chave, modo });
  historicoDela = (b: BuscaHistorico = {}) => this.t.pedir<Historico>("GET", `/api/portao/historico${busca(b)}`);
  desfazerAcao = (id: string) => this.t.pedir<AcaoDela>("POST", `/api/portao/acoes/${e(id)}/desfazer`);
  pararAcao = (id: string) => this.t.pedir<{ parou: boolean }>("POST", `/api/portao/acoes/${e(id)}/parar`);
  ligarDeNovo = (nome: string) =>
    this.t.pedir<{ ligou: boolean; motivo: string; queda: QuedaConector | null }>(
      "POST",
      `/api/conectores/${e(nome)}/ligar-de-novo`,
    );
  conectoresDeFora = () => this.t.pedir<ConectorFora[]>("GET", "/api/conectores-fora");
  olharDeFora = (fonte: { pasta: string } | { url: string }) =>
    this.t.pedir<VistoDeFora>("POST", "/api/conectores-fora/olhar", fonte);
  ligarDeFora = (id: string, marca: string) =>
    this.t.pedir<LigandoFora>("POST", "/api/conectores-fora/ligar", { id, marca });
  ligandoDeFora = () => this.t.pedir<LigandoFora>("GET", "/api/conectores-fora/ligando");
  conferirDeFora = (id: string) => this.t.pedir<VistoDeFora>("POST", `/api/conectores-fora/${e(id)}/conferir`);
  desligarDeFora = (id: string) => this.t.pedir<null>("DELETE", `/api/conectores-fora/${e(id)}`);
  preferenciasConector = (nome: string, p: { lembrete_minutos: number }) =>
    this.t.pedir<Conector>("PUT", `/api/conectores/${encodeURIComponent(nome)}/preferencias`, p);
}

const e = encodeURIComponent;
const busca = (o: Record<string, string | number | boolean | undefined>) => {
  const q = Object.entries(o).flatMap(([k, v]) => (v === undefined ? [] : [`${k}=${e(v)}`]));
  return q.length ? `?${q.join("&")}` : "";
};
const consulta = (o: Record<string, string | number | undefined>) => {
  const partes = Object.entries(o).filter(([, v]) => v !== undefined && v !== "");
  return partes.length ? `?${partes.map(([k, v]) => `${k}=${e(String(v))}`).join("&")}` : "";
};
const caminhoDaFrente = (conversa: string, frente: string) =>
  `/api/whatsapp/conversas/${e(conversa)}/frentes/${e(frente)}`;
const caminhoDoTrecho = (conversa: string, frente: string, trecho: string) =>
  `${caminhoDaFrente(conversa, frente)}/trechos/${e(trecho)}`;

export type DadosPrimeirosPassos = {
  fechada_em: string | null;
  concluida_em: string | null;
  ja_fechou: boolean;
  nome: string;
};
