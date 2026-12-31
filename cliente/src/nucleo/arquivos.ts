/** Arquivos na conversa (PC e celular): os dados, as frases que as duas telas repetem e o envio em pedaços. */
import type { NomeDesenho } from "./desenhos";
import type { CartaoGuardado } from "./guardados";
import { asHora, noDia } from "./lembretes";
import type { CartaoMexer } from "./mexer";
import { ErroDaApi } from "./transporte";

export type TipoArquivo = "foto" | "pdf" | "planilha" | "word" | "texto";

export type Arquivo = {
  id: string;
  nome: string;
  tipo: TipoArquivo;
  /** as letras da folhinha: PDF, XLSX, DOCX */
  selo: string;
  /** "PDF, 1 página" */
  detalhe: string;
  /** quem pôs na conversa */
  autor: "felipe" | "alice";
  estado: "recebendo" | "senha" | "ruim" | "pronto" | "montando" | "falhou" | "apagado";
  /** ele mudou de lugar ou apagou por fora da Alice */
  sumiu: boolean;
  motivo: string | null;
  tamanho: number;
  recebido: number;
  versao: number;
  versoes: number;
  anterior: { id: string; versao: number } | null;
  paginas: number | null;
  largura: number | null;
  altura: number | null;
  da_pasta: boolean;
  criado_em: string;
  /** ele mudou no programa do computador */
  mudado_em: string | null;
  apagado_em: string | null;
};

export type ResumoArquivos = {
  arquivos: number;
  bytes: number;
  tamanho: string;
  quase_cheio: boolean;
  /** ele ainda não mandou nenhum: a caixa explica para onde o arquivo vai */
  primeiro: boolean;
  por_vez: number;
  limite: number;
  pedaco: number;
};

export type BlocoWord =
  { t: "titulo"; n: number; texto: string } | { t: "p" | "item"; texto: string } | { t: "tabela"; linhas: string[][] };
export type AbaPrevia = { nome: string; linhas: string[][]; total: number };
export type Previa =
  | { tipo: "pdf"; pagina: number; paginas: number; imagem: string; largura: number; altura: number }
  | { tipo: "foto"; imagem: string; largura: number; altura: number }
  | { tipo: "planilha"; abas: AbaPrevia[] }
  | { tipo: "word"; blocos: BlocoWord[]; cortado: boolean }
  /** `de` e `ate`: as linhas que vieram, de `linhas` no arquivo todo */
  | { tipo: "texto"; texto: string; cortado: boolean; de?: number; ate?: number; linhas?: number };

/** O que mudou de uma versão para a outra. "…" é um trecho igual que ficou de fora. */
export type OQueMudou = {
  id: string;
  nome: string;
  versao: number;
  anterior: { id: string; versao: number };
  linhas: ["" | "+" | "-" | "…", string][];
};

/** A foto de um cartão que ela deixou para Aprovações: a tela faz, porque o núcleo não desenha. */
export type FotoDaMensagem = {
  id: string;
  titulo: string;
  estado: "esperando" | "pronta" | "falhou";
  para: string;
  pedido: string | null;
};
export type FotoPedida = {
  id: string;
  conversa_id: string;
  mensagem_id: number;
  titulo: string;
  onde: "whatsapp" | "pc";
  mensagens: { id: number; texto: string; em: string }[];
};

export type PastaNaMensagem = { id: string; nome: string; arquivos: number; alcance: "conversa" | "sempre" };
export type ProblemaPasta = "tirada" | "sumiu" | "desligado" | "mac" | "outro_usuario";
export type LeituraPasta = {
  id: string;
  pasta: { id: string; nome: string; tirada_em: string | null };
  /** quantos nomes ela olhou */
  olhados: number;
  lidos: string[];
  fora: { nome: string; motivo: string }[];
  /** quantos dos lidos entraram depois da última vez */
  novos: number;
  problema: ProblemaPasta | null;
  em: string;
};
export type PerguntaAlice = { id: string; resolvida: string | null } & (
  | { tipo: "pasta"; nome: string; outra?: boolean }
  | { tipo: "escolha"; opcoes: string[] }
  | { tipo: "senha"; pasta_id: string; arquivo: string; nome: string }
);
/** O que uma mensagem traz além do texto. */
export type AnexosDaMensagem = {
  arquivos?: Arquivo[];
  pastas?: PastaNaMensagem[];
  leituras?: LeituraPasta[];
  perguntas?: (PerguntaAlice | CartaoGuardado | CartaoMexer)[];
  fotos?: FotoDaMensagem[];
};
/** De onde ela tirou uma lembrança. */
export type OrigemLembranca =
  | {
      tipo: "arquivo";
      arquivo: Pick<Arquivo, "id" | "nome" | "tipo" | "selo" | "detalhe" | "autor" | "estado" | "sumiu" | "criado_em">;
      pagina: number | null;
      trecho: string;
    }
  | { tipo: "pasta"; pasta: { id: string; nome: string }; em: string; lidos: string[] };

export type PastaLiberada = {
  id: string;
  nome: string;
  onde: string;
  alcance: "conversa" | "sempre";
  conversa: string | null;
  lida_em: string | null;
  problema: ProblemaPasta | null;
};
export type AntesDeApagar = {
  nome: string;
  autor: "felipe" | "alice";
  versoes: number;
  lembrancas: number;
  assuntos: string[];
};

/** O arquivo de uma mensagem que espera em Aprovações. `mudou`: não é mais o do pedido. */
export type ArquivoDoPedido = Pick<Arquivo, "id" | "nome" | "tipo" | "selo"> & {
  detalhe?: string;
  tamanho?: number;
  sha256: string;
  mudado_em?: string | null;
  mudou: boolean;
  existe: boolean;
};

/** O que a prévia abre: um arquivo da conversa ou um de uma pasta liberada. */
export type AlvoPrevia = { arquivo: string; pagina?: number | null; mudou?: boolean } | { pasta: string; nome: string };

// ------------------------------------------------------------------ frases

const MB = 1024 * 1024;
export const LIMITE_CELULAR = 25 * MB;
/** Acima disso o PC nem tenta desenhar. */
export const PESADO_DEMAIS = 80 * MB;

export const megas = (b: number) => Math.max(1, Math.round(b / MB));

export const FRASE_LEIO = "Leio foto, PDF, planilha, documento do Word e texto.";
export const FRASE_PRIMEIRA_VEZ =
  "O arquivo fica neste computador. Para responder, eu mando o conteúdo dele para o Claude, como já acontece com o que você escreve.";
export const FRASE_PRIMEIRA_VEZ_CELULAR =
  "O arquivo fica no seu PC. Para responder, eu mando o conteúdo dele para o Claude, como já acontece com o que você escreve.";
export const DICA_ARQUIVOS =
  "Enter envia, Shift+Enter quebra a linha. Para mandar um arquivo, arraste para cá ou cole. Senhas e chaves vão no cofre.";
export const FRASE_NAO_ABRI_PASTA = "Tudo bem, não abri a pasta. Se preferir, mande só os arquivos que importam.";

/** "São 10 por vez, então 3 ficaram de fora. Mande esses e depois os outros." */
export const fraseDeMais = (n: number, porVez = 10) =>
  `São ${porVez} por vez, então ${n === 1 ? "1 ficou" : `${n} ficaram`} de fora. Mande esses e depois os outros.`;

const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** "PDF, 1 página · versão 2" */
export const detalheDoArquivo = (a: Arquivo) =>
  a.sumiu
    ? "Não está mais na pasta da Alice"
    : a.versao > 1 && a.tipo !== "texto"
      ? `${a.detalhe} · versão ${a.versao}`
      : a.detalhe;

/** "feito hoje às 15:06", "Você mandou em 3 de dezembro" */
export function quandoDoArquivo(a: { autor: string; criado_em: string }, agora: Date): string {
  const quando = diaDoArquivo(a.criado_em, agora);
  return a.autor === "alice" ? `feito ${quando}` : `Você mandou ${quando}`;
}
const fmtDiaMes = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });
const fmtDiaMesAno = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric" });
export function diaPorExtenso(iso: string, agora: Date): string {
  const d = new Date(iso);
  return (d.getFullYear() === agora.getFullYear() ? fmtDiaMes : fmtDiaMesAno).format(d);
}
export function diaDoArquivo(iso: string, agora: Date): string {
  const d = new Date(iso);
  const hoje = d.toDateString() === agora.toDateString();
  return hoje ? `hoje ${asHora(iso)}` : `em ${diaPorExtenso(iso, agora)}`;
}
export function ddmmDoArquivo(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export const fraseApagado = (a: Arquivo) =>
  `Você apagou este arquivo em ${ddmmDoArquivo(a.apagado_em ?? a.criado_em)}.`;

/** O que aconteceu com um arquivo mandado por WhatsApp, embaixo da resposta. null: não é um caso destes. */
export function arquivoEnviado(
  p: { estado: string; arquivo?: string; para?: string; em?: string | null; falha?: string | null } | undefined,
  agora: Date,
): { ok: boolean; forte: string; resto: string; ver: string; href: string } | null {
  if (!p?.arquivo) return null;
  const naFila = { ver: "Ver em Aprovações", href: "#/aprovacoes/aprovadas" };
  if (p.estado === "enviada") {
    const quando = p.em ? ` ${mudouQuando(p.em, agora)}` : "";
    return { ok: true, forte: `Enviado para ${p.para}`, resto: `${quando}: ${p.arquivo}.`, ...naFila };
  }
  if (p.estado === "falhou")
    return {
      ok: false,
      forte: `Não consegui enviar para ${p.para}:`,
      resto: ` ${(p.falha ?? "o envio falhou").replace(/\.$/, "")}.`,
      ...(/desconectad/i.test(p.falha ?? "") ? { ver: "Conectar de novo", href: "#/whatsapp" } : naFila),
    };
  return null;
}

/** Em Aprovações: "PDF, 1 página" ou, se ele mexeu depois do pedido, "Documento, mudou às 15:40". */
export function detalheNoPedido(a: ArquivoDoPedido, agora: Date): string {
  if (!a.existe) return "Não está mais na conversa";
  if (!a.mudou) return a.detalhe ?? "";
  const quando = a.mudado_em ? ` ${mudouQuando(a.mudado_em, agora)}` : "";
  return `${(a.detalhe ?? "").split(",")[0]}, mudou${quando}`;
}
const mudouQuando = (em: string, agora: Date) =>
  new Date(em).toDateString() === agora.toDateString() ? asHora(em) : noDia(em, agora);
export const FRASE_ARQUIVO_SUMIU =
  "O arquivo não está mais na conversa, então esta mensagem não pode ir. Se ainda quiser mandar, me peça de novo.";

const COM_ARTIGO: Record<TipoArquivo, string> = {
  pdf: "o PDF",
  planilha: "a planilha",
  word: "o documento",
  foto: "a foto",
  texto: "o texto",
};
export const comArtigo = (t: TipoArquivo) => COM_ARTIGO[t];
/** "Você mudou esta planilha às 15:10. Daqui para a frente eu uso a sua versão." */
export function fraseMudou(a: Arquivo, agora: Date): string {
  const este = {
    pdf: "este PDF",
    planilha: "esta planilha",
    word: "este documento",
    foto: "esta foto",
    texto: "este texto",
  };
  return `Você mudou ${este[a.tipo]} ${mudouQuando(a.mudado_em as string, agora)}. Daqui para a frente eu uso a sua versão.`;
}
export const fraseMontando = (t: TipoArquivo) => `Montando ${comArtigo(t)}`;
export const fraseNaoMontou = (t: TipoArquivo) => `Não consegui montar ${comArtigo(t)} agora.`;
export const fraseParouMontando = (t: TipoArquivo) =>
  `Você parou antes de ${comArtigo(t)} ficar pront${t === "planilha" || t === "foto" ? "a" : "o"}.`;

/** O botão que abre no programa do computador. */
export const abrirNoPrograma = (t: TipoArquivo) =>
  t === "pdf" ? "Abrir no leitor de PDF" : t === "foto" ? "Abrir no programa de fotos" : "Abrir para editar";
export const semPrograma = (t: TipoArquivo) =>
  `Este computador não tem um programa ${{ pdf: "de PDF", planilha: "de planilha", word: "para documentos", foto: "de fotos", texto: "de texto" }[t]}. Dá para ver aqui, salvar uma cópia${t === "pdf" || t === "foto" ? "" : " ou me pedir em PDF"}.`;

/** O que a pergunta de apagar diz. `esquecer`: a linha da caixa "Esquecer também o que aprendi com ele". */
export function perguntaApagar(p: AntesDeApagar, celular = false): { titulo: string; texto: string; aprendi: string } {
  const dela = p.autor === "alice";
  const texto = dela
    ? `${p.versoes > 1 ? `As ${p.versoes} versões saem` : "Ele sai"} da conversa. As cópias que você salvou${celular ? "" : " em outras pastas"} continuam${celular ? "" : " lá"}.`
    : celular
      ? "Ele sai da conversa, deste celular e do PC."
      : "Ele sai da conversa e deste computador. Não dá para desfazer.";
  return { titulo: `Apagar ${p.nome}?`, texto, aprendi: p.lembrancas ? fraseAprendi(p) : "" };
}
/** "2 lembranças: o valor da internet e o vencimento." */
export function fraseAprendi(p: { lembrancas: number; assuntos: string[] }): string {
  const n = plural(p.lembrancas, "lembrança", "lembranças");
  if (!p.assuntos.length) return `${n}.`;
  if (p.assuntos.length > 3 || p.assuntos.length < p.lembrancas) return `${n}, como ${p.assuntos[0]}.`;
  return `${n}: ${emLista(p.assuntos)}.`;
}
/** No aviso do celular, que não tem caixa de marcar: "Também aprendi com ele o valor da internet e o vencimento." */
export function fraseTambemAprendi(p: { lembrancas: number; assuntos: string[] }): string {
  if (!p.lembrancas) return "";
  const tudo = p.assuntos.length > 0 && p.assuntos.length <= 3 && p.assuntos.length >= p.lembrancas;
  if (tudo) return `Também aprendi com ele ${emLista(p.assuntos)}.`;
  const como = p.assuntos[0] ? `, como ${p.assuntos[0]}` : "";
  return `Também aprendi com ele ${plural(p.lembrancas, "coisa", "coisas")}${como}.`;
}
export const emLista = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;

// ---- pastas

export const detalheDaPasta = (p: PastaNaMensagem) =>
  `Pasta, ${plural(p.arquivos, "arquivo", "arquivos")}. ${p.alcance === "sempre" ? "Pode ler em qualquer conversa" : "Pode ler nesta conversa"}`;

/** A linha sobre a resposta. `ver`: o texto do link que abre a lista, e qual. null: a pasta deu problema. */
export function linhaDaLeitura(
  l: LeituraPasta,
  celular = false,
): { frase: string; ver: string | null; lista: "lidos" | "fora" } | null {
  if (l.problema) return null;
  const nome = l.pasta.nome;
  const n = l.lidos.length;
  if (!n)
    return {
      frase: `Olhou os nomes de ${plural(l.olhados, "arquivo", "arquivos")} em ${nome}`,
      ver: l.fora.length ? verDeFora(l.fora.length) : null,
      lista: "fora",
    };
  const noPc = celular ? ", no PC" : "";
  if (l.fora.length)
    return {
      frase: `Leu ${n.toLocaleString("pt-BR")} de ${plural(n + l.fora.length, "arquivo", "arquivos")} em ${nome}${noPc}`,
      ver: verDeFora(l.fora.length),
      lista: "fora",
    };
  const ver = n === 1 ? "Ver o arquivo" : `Ver os ${n.toLocaleString("pt-BR")} arquivos`;
  if (l.novos && l.novos === n)
    return { frase: `Leu ${plural(n, "arquivo novo", "arquivos novos")} em ${nome}${noPc}`, ver, lista: "lidos" };
  if (n === 1)
    return {
      frase: celular ? `Leu ${soNome(l.lidos[0])}, na pasta do PC` : `Leu ${soNome(l.lidos[0])}, em ${nome}`,
      ver,
      lista: "lidos",
    };
  return {
    frase: celular
      ? `Leu ${n} arquivos em ${nome}, no PC`
      : `Procurou em ${nome} e leu ${n.toLocaleString("pt-BR")} arquivos`,
    ver,
    lista: "lidos",
  };
}
const verDeFora = (n: number) => (n === 1 ? "Ver o que ficou de fora" : `Ver os ${n.toLocaleString("pt-BR")} de fora`);
export const soNome = (caminho: string) => caminho.slice(caminho.lastIndexOf("/") + 1);

/** O aviso de quando a pasta não abre, com o começo em negrito. */
export function avisoDaPasta(l: LeituraPasta, celular: boolean, agora: Date): { forte: string; resto: string } {
  const nome = l.pasta.nome;
  switch (l.problema) {
    case "tirada": {
      const quando = l.pasta.tirada_em ? diaDoArquivo(l.pasta.tirada_em, agora).replace(/ às?.*$/, "") : "";
      return { forte: "", resto: `Não posso mais ler ${nome}, você tirou o acesso${quando ? ` ${quando}` : ""}.` };
    }
    case "desligado":
      return {
        forte: `A pasta ${nome} está no HD externo.`,
        resto: celular ? "Ele não está ligado ao PC agora." : "Ligue o HD neste computador e peça de novo.",
      };
    case "mac":
      return {
        forte: "O Mac não me deixou abrir essa pasta.",
        resto: "Libere a Alice em Privacidade e Segurança, em Arquivos e Pastas.",
      };
    case "outro_usuario":
      return {
        forte: "Não consegui abrir essa pasta.",
        resto:
          "Ela é de outro usuário deste computador. Peça para a pessoa liberar ou copie os arquivos para uma pasta sua.",
      };
    default:
      return {
        forte: `Não achei mais a pasta ${nome}.`,
        resto: `Ela mudou de lugar, de nome ou foi apagada.${celular ? " No PC, dá para me mostrar onde ela está agora." : ""}`,
      };
  }
}

/** A linha de uma pasta em Ajustes. `tom`: a cor de quando ela não abre. */
export function linhaDaPasta(p: PastaLiberada, agora: Date): { texto: string; tom: "" | "ruim" | "espera" } {
  if (p.problema === "desligado")
    return { texto: "Está no HD externo. Volto a ler quando você ligar o HD neste computador.", tom: "espera" };
  if (p.problema === "sumiu")
    return {
      texto: `Não está mais ${p.onde.charAt(0).toLowerCase()}${p.onde.slice(1)}. Ela mudou de lugar, de nome ou foi apagada.`,
      tom: "ruim",
    };
  if (p.problema) return { texto: "O computador não está me deixando abrir esta pasta.", tom: "ruim" };
  const vale =
    p.alcance === "sempre"
      ? "Vale em qualquer conversa."
      : `Vale só na conversa ${(p.conversa ?? "em que você liberou").replace(/[.?!…]+$/, "")}.`;
  const lida = p.lida_em ? ` Última leitura ${diaDoArquivo(p.lida_em, agora)}.` : "";
  return { texto: `${p.onde}. ${vale}${lida}`, tom: "" };
}

/** A nota de uma lembrança que veio de um arquivo ou de uma pasta: quando, e o que dá para abrir. */
export function notaDaOrigem(o: OrigemLembranca, agora: Date): { quando: string; ver: string; citacao: string } {
  if (o.tipo === "pasta")
    return {
      quando: `Li na pasta ${o.pasta.nome} em ${diaPorExtenso(o.em, agora)}`,
      ver: o.lidos.length === 1 ? "Ver o arquivo" : `Ver os ${o.lidos.length} arquivos`,
      citacao: "",
    };
  const a = o.arquivo;
  return {
    quando:
      a.autor === "felipe"
        ? `Você mandou em ${diaPorExtenso(a.criado_em, agora)}`
        : `Do arquivo que eu fiz em ${diaPorExtenso(a.criado_em, agora)}`,
    ver: `Ver ${comArtigo(a.tipo)}`,
    citacao: [o.trecho && `“${o.trecho}”`, o.pagina && a.tipo === "pdf" && `Página ${o.pagina}.`]
      .filter(Boolean)
      .join(" "),
  };
}

/** Quem é uma etapa de arquivo na linha sob a resposta, para o ícone. */
export function iconeDaTrilha(t: string): NomeDesenho {
  if (/^Consultou (a nota |.*, em Dados e notas$)/.test(t)) return "etiqueta";
  if (/^Entrou com o login .*, do cofre/.test(t)) return "lock";
  if (/agenda/i.test(t)) return "cal";
  if (/\bfotos?\b/i.test(t) && /^(Olhou|Leu)/.test(t)) return "foto";
  if (/^(Leu|Montou|Procurou em) /.test(t)) return "folha";
  return "check";
}

// ------------------------------------------------------------------ envio em pedaços

/** Um arquivo escolhido no aparelho: o nome, o tamanho e como ler um pedaço em base64. */
export type Escolhido = {
  nome: string;
  tamanho: number;
  ler: (de: number, quanto: number) => Promise<string>;
  /** imagem para a miniatura, pronta para a tela */
  miniatura?: string;
};

export type EstadoAnexo =
  | "enviando"
  /** a internet do celular caiu: volta do ponto em que parou */
  | "sem_internet"
  | "sem_pc"
  /** voltou ao app no meio do envio */
  | "continuando"
  | "falhou"
  | "senha"
  | "ruim"
  | "pronto";
export type Anexo = {
  chave: number;
  nome: string;
  tamanho: number;
  enviado: number;
  estado: EstadoAnexo;
  miniatura?: string;
  /** a senha que não abriu */
  erroSenha?: string;
  abrindo?: boolean;
  arquivo: Arquivo | null;
  /** quando começou, para só mostrar o andamento se demorar */
  desde: number;
};
/** O mesmo que a mensagem dele mostra depois de enviada. */
export type PastaAnexada = PastaNaMensagem;
export type QuadroAnexos = {
  itens: readonly Anexo[];
  pastas: readonly PastaAnexada[];
  /** o que ficou de fora, com o nome em negrito quando há um */
  avisos: readonly { nome?: string; texto: string }[];
};

/** O que a fila pede ao núcleo (ApiAlice cumpre). */
export type ApiDoEnvio = {
  resumoArquivos(): Promise<ResumoArquivos>;
  comecarEnvio(conversa: string, nome: string, tamanho: number): Promise<Arquivo>;
  mandarPedaco(id: string, de: number, dados: string): Promise<Arquivo>;
  verArquivo(id: string): Promise<Arquivo>;
  descartarEnvio(id: string): Promise<null>;
  abrirComSenha(id: string, senha: string): Promise<Arquivo>;
};

type Interno = Anexo & { escolhido: Escolhido | null; cancelado: boolean };

const ESPERA_MS = 3000;

/**
 * Os arquivos da caixa de escrever: envia um por vez, em pedaços, continua de onde parou quando a conexão volta e
 * guarda o que ficou de fora. Sem tela: quem desenha se inscreve e recebe um quadro novo a cada mudança.
 */
export class FilaDeAnexos {
  private itens: Interno[] = [];
  private pastas: PastaAnexada[] = [];
  private avisos: { nome?: string; texto: string }[] = [];
  private ouvintes = new Set<() => void>();
  private quadroAtual: QuadroAnexos = { itens: [], pastas: [], avisos: [] };
  private resumo: ResumoArquivos | null = null;
  private rodando = false;
  private proxima = 1;
  private acordar: (() => void) | null = null;

  constructor(
    private readonly api: ApiDoEnvio,
    /** a conversa em que entram; cria uma se ainda não há */
    private readonly conversa: () => Promise<string>,
    private readonly opcoes: {
      /** só no celular: o PC está ligado? */
      pcLigado?: () => boolean;
      online?: () => boolean;
      esperar?: number;
      agora?: () => number;
    } = {},
  ) {}

  ouvir = (f: () => void) => {
    this.ouvintes.add(f);
    return () => {
      this.ouvintes.delete(f);
    };
  };
  quadro = (): QuadroAnexos => this.quadroAtual;

  private mudou() {
    this.quadroAtual = { itens: this.itens.map((i) => ({ ...i })), pastas: [...this.pastas], avisos: [...this.avisos] };
    for (const f of this.ouvintes) f();
  }

  get vazia() {
    return !this.itens.length;
  }
  /** tudo pronto para ir, e pelo menos um arquivo */
  get podeMandar() {
    return this.itens.every((i) => i.estado === "pronto");
  }

  async adicionar(escolhidos: Escolhido[]) {
    this.avisos = [];
    const r = await this.ler();
    const cabem = Math.max(0, (r?.por_vez ?? 10) - this.itens.length);
    const sobra = escolhidos.length - cabem;
    for (const e of escolhidos.slice(0, cabem))
      this.itens.push({
        chave: this.proxima++,
        nome: e.nome,
        tamanho: e.tamanho,
        enviado: 0,
        estado: "enviando",
        miniatura: e.miniatura,
        arquivo: null,
        desde: this.agora(),
        escolhido: e,
        cancelado: false,
      });
    if (sobra > 0) this.avisos.push({ texto: fraseDeMais(sobra, r?.por_vez) });
    this.mudou();
    await this.rodar();
  }

  /** Um arquivo que já está no núcleo (o PDF com senha que ela achou numa pasta). */
  porPronto(a: Arquivo) {
    this.itens.push({
      chave: this.proxima++,
      nome: a.nome,
      tamanho: a.tamanho,
      enviado: a.tamanho,
      estado: estadoDo(a),
      arquivo: a,
      desde: this.agora(),
      escolhido: null,
      cancelado: false,
    });
    this.mudou();
  }

  porPasta(p: PastaAnexada) {
    if (!this.pastas.some((x) => x.id === p.id)) this.pastas.push(p);
    this.mudou();
  }
  tirarPasta(id: string) {
    this.pastas = this.pastas.filter((p) => p.id !== id);
    this.mudou();
  }
  avisar(texto: string, nome?: string) {
    this.avisos = [{ nome, texto }];
    this.mudou();
  }
  limparAvisos() {
    if (!this.avisos.length) return;
    this.avisos = [];
    this.mudou();
  }

  tirar(chave: number) {
    const i = this.itens.find((x) => x.chave === chave);
    if (!i) return;
    i.cancelado = true;
    this.itens = this.itens.filter((x) => x !== i);
    if (i.arquivo) this.api.descartarEnvio(i.arquivo.id).catch(() => {}); // o núcleo varre o que sobrar
    this.mudou();
    this.acordar?.();
  }

  tentar(chave: number) {
    const i = this.itens.find((x) => x.chave === chave);
    if (i?.estado !== "falhou") return;
    i.estado = "enviando";
    i.desde = this.agora();
    this.mudou();
    this.rodar();
  }

  async senha(chave: number, senha: string) {
    const i = this.itens.find((x) => x.chave === chave);
    if (!i?.arquivo || !senha) return;
    i.abrindo = true;
    i.erroSenha = undefined;
    this.mudou();
    try {
      i.arquivo = await this.api.abrirComSenha(i.arquivo.id, senha);
      i.estado = estadoDo(i.arquivo);
    } catch (e) {
      i.erroSenha = (e as Error).message;
    }
    i.abrindo = false;
    this.mudou();
  }

  /** A conexão voltou, ou o app voltou para a frente: continua já, sem esperar a próxima tentativa. */
  retomar(voltouDoFundo = false) {
    if (voltouDoFundo)
      for (const i of this.itens)
        if (["enviando", "sem_internet", "sem_pc"].includes(i.estado) && i.enviado) i.estado = "continuando";
    this.mudou();
    this.acordar?.();
  }

  /** A tela fechou: para de enviar. O núcleo varre o que ficou pela metade. */
  fechar() {
    for (const i of this.itens) i.cancelado = true;
    this.itens = [];
    this.acordar?.();
  }

  /** Foi: esvazia a caixa e devolve o que vai na mensagem. */
  levar(): { arquivos: Arquivo[]; pastas: PastaAnexada[] } {
    const arquivos = this.itens.flatMap((i) => (i.arquivo && i.estado === "pronto" ? [i.arquivo] : []));
    const pastas = this.pastas;
    this.itens = [];
    this.pastas = [];
    this.avisos = [];
    this.mudou();
    return { arquivos, pastas };
  }

  private agora() {
    return (this.opcoes.agora ?? Date.now)();
  }
  private async ler() {
    if (!this.resumo) this.resumo = await this.api.resumoArquivos().catch(() => null);
    return this.resumo;
  }

  private async rodar() {
    if (this.rodando) return;
    this.rodando = true;
    try {
      for (;;) {
        const i = this.itens.find((x) => x.estado === "enviando" || x.estado === "continuando");
        if (!i) return;
        await this.enviar(i);
      }
    } finally {
      this.rodando = false;
    }
  }

  private async enviar(i: Interno) {
    let seguidas = 0;
    while (!i.cancelado && i.escolhido) {
      try {
        const r = await this.ler();
        if (!i.arquivo) {
          const a = await this.api.comecarEnvio(await this.conversa(), i.nome, i.tamanho);
          i.arquivo = a;
          if (i.cancelado) {
            this.api.descartarEnvio(a.id).catch(() => {});
            return;
          }
        }
        while (i.arquivo.estado === "recebendo") {
          const de = i.arquivo.recebido;
          const dados = await i.escolhido.ler(de, Math.min(r?.pedaco ?? 192 * 1024, i.tamanho - de));
          if (i.cancelado) return;
          i.arquivo = await this.api.mandarPedaco(i.arquivo.id, de, dados);
          seguidas = i.arquivo.recebido > de ? 0 : seguidas + 1;
          if (seguidas > 5) throw new ErroDaApi("o envio não andou", 409);
          i.enviado = i.arquivo.recebido;
          if (i.estado !== "continuando") i.estado = "enviando";
          this.mudou();
        }
        i.estado = estadoDo(i.arquivo);
        i.nome = i.arquivo.nome;
        i.escolhido = null;
        this.mudou();
        return;
      } catch (e) {
        if (i.cancelado) return;
        if (e instanceof ErroDaApi && e.status < 500 && e.status !== 408 && e.status !== 429) {
          if (!i.arquivo && e.codigo && e.codigo !== "inexistente") {
            this.itens = this.itens.filter((x) => x !== i);
            this.avisos.push(e.codigo === "espaco" ? { texto: e.message } : { nome: i.nome, texto: e.message });
          } else {
            i.estado = "falhou";
            i.arquivo = null; // começa de novo: o núcleo pode ter tirado o pedaço que já tinha
            i.enviado = 0;
          }
          this.mudou();
          return;
        }
        if (e instanceof ErroDaApi && e.status === 507) {
          this.itens = this.itens.filter((x) => x !== i);
          this.avisos.push({ texto: e.message });
          this.mudou();
          return;
        }
        // sem resposta: a internet caiu ou o PC desligou. No PC (sem relay) não há o que esperar.
        if (!this.opcoes.pcLigado) {
          i.estado = "falhou";
          this.mudou();
          return;
        }
        i.estado = this.opcoes.online?.() === false || this.opcoes.pcLigado() ? "sem_internet" : "sem_pc";
        this.mudou();
        await new Promise<void>((ok) => {
          const t = setTimeout(ok, this.opcoes.esperar ?? ESPERA_MS);
          this.acordar = () => {
            clearTimeout(t);
            ok();
          };
        });
        this.acordar = null;
        // um pedaço pode ter chegado sem a resposta voltar: pergunta de onde continuar
        if (i.arquivo && !i.cancelado)
          await this.api.verArquivo(i.arquivo.id).then(
            (a) => {
              i.arquivo = a;
              i.enviado = a.recebido;
            },
            () => {},
          );
      }
    }
  }
}

const estadoDo = (a: Arquivo): EstadoAnexo =>
  a.estado === "senha" ? "senha" : a.estado === "ruim" ? "ruim" : a.estado === "pronto" ? "pronto" : "falhou";

/** A linha embaixo do nome, na caixa de escrever. No celular, em MB; no PC, em porcentagem. */
export function linhaDoAnexo(i: Anexo, celular: boolean, agora: number): string {
  switch (i.estado) {
    case "senha":
      return "Este PDF pede uma senha";
    case "ruim":
      return "Não consegui abrir";
    case "falhou":
      return celular ? "Não consegui enviar" : "Não consegui guardar";
    case "sem_internet":
      return "Esperando a internet voltar";
    case "sem_pc":
      return "Termino quando o PC ligar";
    case "continuando":
      return `Continuando, ${megas(i.enviado)} de ${megas(i.tamanho)} MB`;
    case "pronto":
      return i.arquivo?.detalhe ?? "";
    default: {
      if (!celular) return `Preparando, ${Math.floor((100 * i.enviado) / Math.max(1, i.tamanho))}%`;
      // só num arquivo que demora mais de dois segundos
      if (agora - i.desde < 2000) return "Enviando";
      return i.tamanho < MB ? "Enviando" : `Enviando, ${megas(i.enviado)} de ${megas(i.tamanho)} MB`;
    }
  }
}

// ------------------------------------------------------------------ trazer um arquivo, em pedaços

export type PedacoArquivo = { de: number; dados: string; tamanho: number; sha256: string; nome: string; mime: string };

/**
 * Traz um arquivo do núcleo, um pedaço de base64 por vez. `aoAndar` recebe quanto já veio; devolver false para.
 * Se o arquivo mudar no meio (ele salvou no outro programa), começa de novo.
 */
export async function* trazerArquivo(
  api: { pedacoDoArquivo(id: string, de: number): Promise<PedacoArquivo> },
  id: string,
): AsyncGenerator<PedacoArquivo & { veio: number; recomecou: boolean }> {
  let de = 0;
  let sha: string | null = null;
  let voltas = 0;
  for (;;) {
    const p = await api.pedacoDoArquivo(id, de);
    const recomecou = sha !== null && p.sha256 !== sha;
    if (recomecou) {
      voltas += 1;
      if (voltas > 3) throw new Error("o arquivo está mudando agora");
      sha = null;
      de = 0;
      continue;
    }
    const primeira = sha === null;
    sha = p.sha256;
    const bytes = (p.dados.length / 4) * 3 - (p.dados.endsWith("==") ? 2 : p.dados.endsWith("=") ? 1 : 0);
    de += bytes;
    yield { ...p, veio: de, recomecou: primeira && voltas > 0 };
    if (de >= p.tamanho || !bytes) return;
  }
}

export const CORES_DA_FOLHA: Record<TipoArquivo, { fundo: string; letra: string }> = {
  pdf: { fundo: "#F9E1EA", letra: "#8C2350" },
  planilha: { fundo: "#DDF3E6", letra: "#1E6B42" },
  word: { fundo: "#DCEBFA", letra: "#1D4F86" },
  texto: { fundo: "#ECEDF6", letra: "#3A3F63" },
  foto: { fundo: "#ECEDF6", letra: "#3A3F63" },
};

const CODIGO = { fundo: "#2C3163", letra: "#E3E5FF" };
/** Texto formatado e código têm a própria cor, para achar de longe. */
export function coresDaFolha(tipo: TipoArquivo, selo: string): { fundo: string; letra: string } {
  if (tipo !== "texto") return CORES_DA_FOLHA[tipo];
  const jeito = jeitoDoTexto(`x.${selo}`);
  return jeito === "md" ? { fundo: "#E6E7FB", letra: "#2A2EB0" } : jeito === "codigo" ? CODIGO : CORES_DA_FOLHA.texto;
}

/** Como mostrar um arquivo de texto: formatado, com cor e número de linha, corrido (registro) ou como um bilhete. */
export function jeitoDoTexto(nome: string): "md" | "codigo" | "corrido" | "bilhete" {
  const ext = extensaoDoNome(nome);
  return /^(md|markdown|mark)$/.test(ext)
    ? "md"
    : ext === "log"
      ? "corrido"
      : ext === "txt" || !ext
        ? "bilhete"
        : "codigo";
}
export const extensaoDoNome = (nome: string) => (/\.([a-z0-9]+)$/i.exec(nome)?.[1] ?? "").toLowerCase();
/** Roda com dois cliques em algum sistema: a Alice mostra o texto e nunca abre. */
export const ehComando = (nome: string) => /\.(bat|cmd|ps1|sh|bash|command)$/i.test(nome);
/** O que abre num editor com dois cliques, sem rodar nada em sistema nenhum. O app de PC tem a mesma lista. */
export const podeEditarFora = (tipo: TipoArquivo, nome: string) =>
  tipo !== "texto" || /\.(txt|md|markdown|log|json)$/i.test(nome);
/** Uma página que ela escreveu pode ser vista como página; a que veio de fora, só como código. */
export const ehPagina = (nome: string) => /\.(html?|svg)$/i.test(nome);
export const ehCsv = (nome: string) => /\.(csv|tsv)$/i.test(nome);

export const FRASE_COMANDO = "Se você salvar e der dois cliques, ele roda. Leia antes.";
export const FRASE_COMANDO_CELULAR = "Serve para o computador. Leia antes de rodar.";
export const FRASE_EM_BRANCO = "Este arquivo está em branco.";
export const fraseLinhas = (ate: number, linhas: number) =>
  `Mostrando as primeiras ${ate.toLocaleString("pt-BR")} linhas de ${linhas.toLocaleString("pt-BR")}.`;

/** Embaixo da resposta: a foto que ela deixou pronta para mandar. */
export function fraseDaFoto(f: FotoDaMensagem): string {
  if (f.estado === "esperando") return `Preparando a foto para ${f.para}: ${f.titulo}.`;
  if (f.estado === "falhou")
    return `Não consegui fazer a foto de ${f.titulo} para ${f.para}. Peça de novo que eu tento outra vez.`;
  return `Deixei em Aprovações: ${f.titulo} para ${f.para}, pelo WhatsApp.`;
}

const NUMERO = /^-?(R\$|US\$|€)?\s*-?[\d.]+(,\d+)?\s*%?$/;
/** A coluna é de números quando tudo que há nela, fora o título, parece um. */
export function colunasDeNumero(linhas: string[][]): boolean[] {
  const n = Math.max(0, ...linhas.map((l) => l.length));
  return Array.from({ length: n }, (_, c) => {
    const vals = linhas.slice(1).flatMap((l) => (l[c]?.trim() ? [l[c].trim()] : []));
    return c > 0 && vals.length > 0 && vals.every((v) => NUMERO.test(v));
  });
}

const TIPO_DA_TERMINACAO: Record<string, TipoArquivo> = Object.fromEntries(
  (
    [
      ["foto", "jpg jpeg png webp gif bmp heic heif tif tiff"],
      ["pdf", "pdf"],
      ["planilha", "xlsx xlsm xls csv tsv ods"],
      ["word", "docx doc odt"],
      [
        "texto",
        "txt md markdown json xml log ini toml yaml yml html htm css svg rtf py js jsx ts tsx sql java kt c h cpp cs go rs php rb lua r sh bash bat cmd ps1 command",
      ],
    ] as const
  ).flatMap(([t, ts]) => ts.split(" ").map((x) => [x, t])),
);
/** Só para a folhinha de um nome que a tela não abriu. Quem decide o que dá para ler é o núcleo. */
export function tipoPeloNome(nome: string): { tipo: TipoArquivo | null; selo: string } {
  const ponto = nome.lastIndexOf(".");
  const fim = ponto > 0 ? nome.slice(ponto + 1) : "";
  return { tipo: TIPO_DA_TERMINACAO[fim.toLowerCase()] ?? null, selo: fim.slice(0, 4).toUpperCase() };
}

/** Os arquivos, leituras e perguntas de um bloco da conversa, com o que mudou desde que a tela abriu. */
export function anexosNovos<T extends AnexosDaMensagem>(bloco: T, mensagens: AnexosDaMensagem[]): T {
  const troca = <X extends { id: string }>(xs: X[] | undefined, de: (m: AnexosDaMensagem) => X[] | undefined) => {
    if (!xs?.length) return xs;
    const novos = new Map(mensagens.flatMap((m) => (de(m) ?? []).map((x) => [x.id, x] as const)));
    return xs.map((x) => novos.get(x.id) ?? x);
  };
  if (!bloco.arquivos && !bloco.pastas && !bloco.leituras && !bloco.fotos) return bloco;
  return {
    ...bloco,
    arquivos: troca(bloco.arquivos, (m) => m.arquivos),
    pastas: troca(bloco.pastas, (m) => m.pastas),
    leituras: troca(bloco.leituras, (m) => m.leituras),
    fotos: troca(bloco.fotos, (m) => m.fotos),
  };
}

/** Um arquivo que a própria tela fez (a foto de um cartão), sem passar pela caixa de escrever. */
export async function mandarArquivo(
  api: Pick<ApiDoEnvio, "resumoArquivos" | "comecarEnvio" | "mandarPedaco">,
  conversa: string,
  nome: string,
  tamanho: number,
  ler: (de: number, quanto: number) => Promise<string>,
): Promise<Arquivo> {
  const { pedaco } = await api.resumoArquivos();
  let a = await api.comecarEnvio(conversa, nome, tamanho);
  while (a.estado === "recebendo") {
    const de = a.recebido;
    a = await api.mandarPedaco(a.id, de, await ler(de, Math.min(pedaco, tamanho - de)));
    if (a.estado === "recebendo" && a.recebido <= de) throw new ErroDaApi("o envio não andou", 409);
  }
  return a;
}
