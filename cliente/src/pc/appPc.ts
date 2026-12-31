import { useEffect, useState } from "react";

/**
 * A ponte do app de PC (Electron): `window.aliceApp`, uma lista fechada de comandos que só existe dentro do app.
 * No navegador e no celular ela não existe, e a barra lateral fica como a aprovada antes do app de PC.
 */
export type SituacaoParte = "na_fila" | "ligando" | "funcionando" | "tentando" | "parado" | "desligada" | "fora";

export type Parte = {
  nome: string;
  titulo: string;
  peca: boolean;
  situacao: SituacaoParte;
  detalhe: string;
  desde: string | null;
  caiu_em: string | null;
  tentativa: number;
  tentativas: number;
  motivo: string;
  proxima_em_s: number | null;
};

export type EstadoAlice = {
  alice: {
    estado: "desligada" | "ligando" | "ligada" | "desligando";
    desde: string | null;
    como: string;
    problema: boolean;
    versao: string;
    api: string;
  };
  partes: Parte[];
};

export type AcaoPeca = "atualizar" | "voltar" | "desinstalar" | "ficar" | "peca_da_alice";
export type Peca = {
  id: string;
  titulo: string;
  versao: string | null;
  anterior: string | null;
  ligada: boolean;
  servico_seu: boolean;
  variante: string | null;
  atualizacao: { para: string; espera_voce: string } | null;
  /** "Atualizar sozinho": falta nas respostas de supervisores antigos (vale como ligado). */
  atualizar_sozinha?: boolean;
  trabalhando: AcaoPeca | null;
  erro: string;
};
/** O núcleo instalado e a versão publicada mais nova (o app procura no GitHub ao abrir e a cada 6 horas). */
export type EstadoNucleo = {
  versao: string | null;
  nova: { versao: string; url: string; espera_voce: string } | null;
  trabalhando: { para: string } | null;
  erro: { para: string } | null;
};
export type Sobre = { llm: { id: string; nome: string; detalhe: string }; relay: string | null; no_ativo: boolean };
export type LinhaRegistro = {
  hora: string;
  data: string;
  nivel: "info" | "aviso" | "erro";
  parte: string;
  texto: string;
};
export type InfoApp = {
  versao: string;
  sistema: string;
  nomeDoSistema: string;
  telas: { versao: string; conferidasEm: string } | null;
  atualizacao: AtualizacaoApp | null;
  atalho: string[];
  pasta: string;
};
export type AtualizacaoApp = { pronta: boolean; versao: string; novidades: string[]; baixadaEm?: string };
export type Ajustes = {
  abrirComSistema: boolean;
  comecarNaBandeja: boolean;
  fecharDeixaLigada: boolean;
  atalho: string;
  /** ausente num app de PC anterior aos lembretes */
  notificarLembretes?: boolean;
  notificarAprovacoes: boolean;
  notificarRelatorios: boolean;
  notificarPecas: boolean;
  mostrarConteudo: boolean;
  atualizarSozinha: boolean;
  /** Versões do núcleo e das peças: correções do núcleo entram sozinhas (ausente num app anterior). */
  nucleoSozinho?: boolean;
};
export type ErroConfig = { linha: number | null; mensagem: string };

/** Ajustes > Memória: o que a porta de controle do supervisor devolve em GET /memoria. */
export type PecaMemoria = {
  id: string;
  instalada: boolean;
  ligada: boolean;
  disco_bytes: number;
  download_bytes: number;
  trabalhando: string | null;
  progresso: { baixado: number; total: number } | null;
  erro: string;
};
export type BancoGrafo = { endereco: string; usuario: string; docker: boolean; abrir_docker: boolean; desde: string };
export type PedidoBanco = { endereco: string; usuario: string; senha: string; docker: boolean; abrir_docker?: boolean };
export type TesteBanco = {
  resultado: "ok" | "recusou" | "sem_resposta" | "versao" | "docker_fechado" | "endereco";
  nos?: number;
  versao?: string;
  mensagem?: string;
};
export type Memoria = {
  grafo: {
    ligado: boolean;
    provedor: string;
    limite_mes: number;
    limite_dia: number;
    chave: boolean;
    provedores: { id: string; nome: string; modelo: string }[];
    peca: PecaMemoria | null;
    banco?: BancoGrafo | null;
  };
  busca: {
    jeito: "pc" | "voyage" | "palavras" | null;
    modelo: string | null;
    rerank: string | null;
    desde: string | null;
    voyage_chave: boolean;
    peca: PecaMemoria | null;
    medicao: {
      quando?: string;
      teste: { busca_s: number } | null;
      recomendacao: { pc: string; onde: string; marcado: string; motivo: string };
      perfil: {
        aceleracao: string;
        placa: string;
        memoria_placa_gb: number;
        nucleos?: number;
        memoria_total_gb?: number;
      };
    } | null;
    medindo: boolean;
    medir_erro: string;
  };
};

export type AlvoNoPc = { id: string } | { pasta: string; nome: string };

export type PonteApp = Partial<PonteConta> & {
  info(): Promise<InfoApp>;
  estado(): Promise<EstadoAlice>;
  ligar(): Promise<EstadoAlice>;
  desligar(): Promise<EstadoAlice>;
  reiniciar(): Promise<EstadoAlice>;
  parte(nome: string, acao: "reiniciar" | "desligar" | "tentar"): Promise<EstadoAlice>;
  registros(q: {
    parte?: string;
    soProblemas?: boolean;
    linhas?: number;
    paraCopiar?: boolean;
  }): Promise<{ linhas: LinhaRegistro[]; pasta: string }>;
  sobre(): Promise<Sobre>;
  pecas(): Promise<{ pecas: Peca[]; catalogo_erro: string }>;
  peca(id: string, acao: AcaoPeca): Promise<{ pecas: Peca[]; catalogo_erro: string }>;
  ajustes(): Promise<Ajustes>;
  mudarAjustes(p: Partial<Ajustes>): Promise<Ajustes>;
  copiar(t: string): Promise<void>;
  config(): Promise<{ texto: string; arquivo: string }>;
  conferirConfig(t: string): Promise<{ erros: ErroConfig[] }>;
  salvarConfig(t: string): Promise<{ salvo?: boolean; erros?: ErroConfig[] }>;
  abrirTerminal(): Promise<void>;
  memoria(): Promise<Memoria>;
  memoriaGrafo(p: { ligado?: boolean; provedor?: string; limite_mes?: number; limite_dia?: number }): Promise<Memoria>;
  memoriaBusca(jeito: "pc" | "voyage" | "palavras", modelos?: "lite" | "padrao", aceito?: boolean): Promise<Memoria>;
  memoriaChave(
    qual: string,
    valor: string,
    guardar: boolean,
  ): Promise<{ resultado: "ok" | "recusou" | "rede"; guardada?: boolean }>;
  memoriaMedir(testar: boolean): Promise<Memoria>;
  instalarPeca(id: string): Promise<Memoria>;
  procurarAtualizacao(): Promise<unknown>;
  abrirPasta(qual: "alice" | "registros" | "arquivos"): Promise<void>;
  // arquivos na conversa: o app pega o caminho com a Alice deste PC; daqui só vai o id (ou o nome na pasta liberada)
  arquivoAbrir?(alvo: AlvoNoPc): Promise<{ erro?: "sem_programa" | "sumiu" | "nao_abriu" }>;
  /** null: desistiu. `salvo`: para "Mostrar na pasta". Sem `salvo`, a pasta não deixou. */
  arquivoSalvar?(alvo: AlvoNoPc): Promise<{ salvo?: string; onde?: string } | null>;
  arquivoMostrar?(alvo: AlvoNoPc): Promise<{ erro?: "sumiu" }>;
  arquivoCopiar?(alvo: AlvoNoPc): Promise<{ erro?: string }>;
  mostrarSalvo?(salvo: string): Promise<void>;
  /** Uma foto, um código ou uma planilha que esta janela acabou de fazer. As respostas são as de arquivoSalvar. */
  conteudoSalvar?(c: {
    nome: string;
    /** em base64 */
    dados: string;
    pasta: "imagens" | "documentos";
  }): Promise<{ salvo?: string; onde?: string; nome?: string } | null>;
  conteudoCopiarImagem?(png: string): Promise<{ erro?: string }>;
  /** A pasta que ele escolheu para a Alice ler, ou null se desistiu. */
  escolherPasta?(): Promise<string | null>;
  /** Várias de uma vez, para o Mexer no PC. Vazio se desistiu. */
  escolherPastas?(): Promise<string[]>;
  /** A pasta onde ficou o que ela fez (o grupo na ordem do cartão). */
  abrirDoMexer?(acao: string, grupo: number): Promise<{ erro?: "sumiu" }>;
  /** A tela do sistema com o que ocupa o disco. */
  verOEspaco?(): Promise<void>;
  abrirPastaLiberada?(id: string): Promise<{ erro?: "sumiu" }>;
  /** Onde está o que ele soltou na janela ("" quando não é deste computador). Só existe no app. */
  caminhoSolto?(f: File): string;
  /** Mac: Ajustes do Sistema > Privacidade e Segurança > Arquivos e Pastas. */
  abrirPrivacidade?(): Promise<void>;
  /** "Abrir" num arquivo que ela fez em Perguntar à Alice. */
  aoAbrirArquivo?(f: (id: string) => void): () => void;
  aoMudar(f: (e: EstadoAlice) => void): () => void;
  aoAtualizacao?(f: (a: AtualizacaoApp) => void): () => void;
  /** Versões do núcleo e das peças (Ajustes > Modo avançado). */
  nucleo?(): Promise<EstadoNucleo>;
  nucleoProcurar?(): Promise<EstadoNucleo>;
  nucleoAtualizar?(): Promise<EstadoNucleo>;
  nucleoFicar?(): Promise<EstadoNucleo>;
  versoesSozinha?(sim: boolean): Promise<{ nucleoSozinho: boolean; pecas: Peca[]; catalogo_erro: string }>;
  aoNucleo?(f: (e: EstadoNucleo) => void): () => void;
  reiniciarParaAtualizar?(): Promise<void>;
};

/** A primeira instalação: o que src/main/instalacao.ts do app conta a cada mudança. */
export type ErroInstalacao = { motivo: string; detalhes: [string, string][] };
export type EstadoInstalacao = {
  existente: { pasta: string; pastaCurta?: string; nome: string; relay: string | null; ligada: boolean } | null;
  nomeSugerido: string;
  sistema: string;
  base: {
    fase: "esperando" | "trabalhando" | "pronto" | "erro";
    etapa: number;
    total: number;
    texto: string;
    erro: ErroInstalacao | null;
  };
  claude: {
    fase: "esperando" | "conferindo" | "falta" | "instalando" | "pronto" | "erro";
    origem: "alice" | "pc" | "configurado" | null;
    versao: string | null;
    entrou: boolean;
    erro: ErroInstalacao | null;
  };
  login: {
    fase: "parado" | "esperando" | "testando" | "pronto" | "erro";
    url: string | null;
    erro: ErroInstalacao | null;
  };
  discoLivre: number | null;
  memoria: Memoria | null;
  medindo: boolean;
  ligar: EstadoAlice | null;
};
export type PonteInstalacao = {
  instEstado(): Promise<EstadoInstalacao>;
  instComecar(nome: string, modo: "nova" | "existente" | "do-zero"): Promise<void>;
  instTentarBase(): Promise<void>;
  instMedir(): Promise<void>;
  instInstalarClaude(): Promise<void>;
  instEscolher(
    busca: "pc" | "voyage" | "palavras",
    modelos: "lite" | "padrao" | undefined,
    grafo: boolean,
  ): Promise<void>;
  instEntrarClaude(): Promise<void>;
  instAbrirLogin(): Promise<void>;
  instCodigoClaude(codigo: string): Promise<boolean>;
  instCancelarLogin(): Promise<void>;
  instTestarModelo(): Promise<void>;
  instLigar(): Promise<void>;
  instConcluir(e: { abrirComSistema: boolean; atalhoLigado: boolean }): Promise<void>;
  instEscolherPasta?(): Promise<void>;
  instVerRegistros?(parte: string): Promise<void>;
  aoInstalacao(f: (e: EstadoInstalacao) => void): () => void;
};

// --- a conta deste PC no servidor da Alice (src/alice_lancador/conta.py, pela porta de controle) -----------

export type ContaInfo = {
  id: string;
  nome: string;
  email: string | null;
  metodo: "google" | "email" | null;
  situacao: "esperando" | "aprovada" | "recusada";
  admin: boolean;
  pedido_em: number | null;
  resposta_em: number | null;
  mensagem: string | null;
};
export type DadosConta = {
  relay: string;
  servidor: string;
  servidor_fora: boolean;
  entrar: { google: boolean; email: boolean };
  conta: ContaInfo | null;
  entrada: {
    metodo: "google" | "email";
    pedido: string;
    endereco?: string;
    email?: string;
    vale_ate?: number;
    reenviar_em_s?: number;
  } | null;
  aviso: "recusou" | "google" | null;
  maquina: string;
  sistema: string;
  no: { registrado: boolean; nome: string; ligado: boolean; erro: string };
};
/** Um aviso da conta que a tela mostra no lugar certo (código errado, servidor fora, envio que falhou). */
export type ErroConta = {
  erro: string;
  mensagem?: string;
  reenviar_em_s?: number;
  travado_ate?: number;
  restam?: number;
};
export type PedidoAcesso = ContaInfo & {
  maquina: string | null;
  sistema: string | null;
  pcs: number;
  celulares: number;
  visto_em: number | null;
  voce: boolean;
};
export type Pedidos = {
  servidor: string;
  esperando: PedidoAcesso[];
  com_acesso: PedidoAcesso[];
  nao_aprovados: PedidoAcesso[];
};
export type ClienteOauth = { proprio: boolean; desde: string | null };
export type Reconstrucao = {
  pode: boolean;
  fase: "andando" | "parou" | "pronta" | null;
  motivo: "voce" | "limite_mes" | "limite_dia" | "erro" | null;
  feitas: number | null;
  total: number | null;
  gasto_usd: number | null;
  inicio: string | null;
  fim: string | null;
  mes: number | null;
  limite_mes: number | null;
  limite_dia: number | null;
};
export type EstimativaGrafo =
  | {
      lembrancas: number;
      usd: number;
      minutos: number;
      provedor: string | null;
      modelo: string | null;
      gasto_mes_usd: number;
      limite_mes_usd: number;
      mes: number;
    }
  | { erro: string };
export type PonteConta = {
  testarBanco(p: PedidoBanco): Promise<TesteBanco>;
  usarBanco(p: PedidoBanco): Promise<Memoria | TesteBanco>;
  voltarParaPecaDoGrafo(): Promise<Memoria>;
  abrirDocker(): Promise<unknown>;
  baixarDocker(): Promise<void>;
  reconstrucao(): Promise<Reconstrucao>;
  estimativaGrafo(deNovo?: boolean): Promise<EstimativaGrafo>;
  reconstruir(acao: "comecar" | "continuar" | "parar"): Promise<Reconstrucao>;
  clienteOauth(): Promise<ClienteOauth>;
  importarClienteOauth(): Promise<ClienteOauth | { erro: string } | null>;
  /** O que eu entendi: o arquivo de exportação de outro assistente (o caminho neste PC, ou null se desistiu). */
  escolherExportacao(): Promise<string | null>;
  voltarClienteOauth(): Promise<ClienteOauth>;
  voce(): Promise<{ nome: string }>;
  mudarVoce(nome: string): Promise<{ nome: string }>;
  conta(atualizar?: boolean): Promise<DadosConta | ErroConta>;
  contaGoogle(maquina?: string): Promise<DadosConta | ErroConta>;
  contaAbrirGoogle(): Promise<void>;
  contaEmail(email: string, maquina?: string): Promise<DadosConta | ErroConta>;
  contaReenviar(): Promise<DadosConta | ErroConta>;
  contaCodigo(codigo: string): Promise<DadosConta | ErroConta>;
  contaCancelar(): Promise<DadosConta | ErroConta>;
  contaSair(): Promise<DadosConta | ErroConta>;
  contaTentar(): Promise<DadosConta | ErroConta>;
  pedidos(): Promise<Pedidos | ErroConta>;
  responderPedido(id: string, acao: "aprovar" | "recusar" | "tirar", mensagem?: string): Promise<Pedidos | ErroConta>;
};
export const ehErroConta = (x: unknown): x is ErroConta =>
  !!x && typeof x === "object" && typeof (x as ErroConta).erro === "string";

export function ponte(): PonteApp | null {
  return ((globalThis as { aliceApp?: PonteApp }).aliceApp ?? null) as PonteApp | null;
}

/** O estado da Alice neste PC, atualizado quando o app avisa (a cada 2 s, só quando muda). */
export function useEstadoAlice(): EstadoAlice | null {
  const [estado, setEstado] = useState<EstadoAlice | null>(null);
  useEffect(() => {
    const p = ponte();
    if (!p) return;
    let vivo = true;
    p.estado()
      .then((e) => vivo && setEstado(e))
      .catch(() => {});
    const parar = p.aoMudar((e) => vivo && setEstado(e));
    return () => {
      vivo = false;
      parar();
    };
  }, []);
  return estado;
}

export type TomPc = "ok" | "ligando" | "problema" | "desligada";

/** A linha do rodapé da barra lateral e a cor do ponto, como nas telas aprovadas. */
export function linhaDoPc(e: EstadoAlice | null): { tom: TomPc; texto: string } {
  if (!e || e.alice.estado === "desligada" || e.alice.estado === "desligando")
    return { tom: "desligada", texto: "Alice desligada neste PC" };
  if (e.alice.estado === "ligando") return { tom: "ligando", texto: "Ligando a Alice" };
  if (e.partes.some((p) => p.situacao === "parado")) return { tom: "problema", texto: "Alice ligada, com um problema" };
  return { tom: "ok", texto: "Alice ligada neste PC" };
}
