/**
 * O Mexer no PC de mentira, com os exemplos dos quadros aprovados do canvas "Alice: ferramentas, cofre e mexer no PC".
 * As regras de verdade são testadas em Python (tests/test_mexer.py e tests/test_mexer_api.py).
 */
import type {
  AcaoMexer,
  CartaoMexer,
  GrupoDoPlano,
  Mensagem,
  PainelMexer,
  PastaMexer,
  Pedido,
  SugestaoDePasta,
  TelaDoPedido,
  UltimaAcao,
} from "../src/nucleo";
import { em, pedidoFerramenta } from "./ferramentasFalso";

type Buscar = (url: string, init?: RequestInit) => Promise<Response>;
const json = (d: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

export const pastaMexer = (o: Partial<PastaMexer> & Pick<PastaMexer, "id" | "nome">): PastaMexer => ({
  onde: `Em ${o.nome}`,
  trilha: o.nome,
  modo: "ler",
  alcance: "sempre",
  conversa: null,
  lida_em: null,
  problema: null,
  criar: null,
  ...o,
});
export const pastasDoDesign = (): PastaMexer[] => [
  pastaMexer({
    id: "rpg",
    nome: "RPG",
    trilha: "Documentos › RPG",
    modo: "escrever",
    lida_em: em("9:20"),
    criar: "r-rpg",
  }),
  pastaMexer({ id: "downloads", nome: "Downloads", modo: "escrever", lida_em: em("18:00", 1) }),
  pastaMexer({
    id: "notas",
    nome: "Notas fiscais",
    trilha: "Documentos › Casa › Notas fiscais",
    lida_em: "2026-12-22T12:00:00-03:00",
  }),
];
const ultima = (o: Partial<UltimaAcao> & Pick<UltimaAcao, "id" | "em" | "texto" | "estado">): UltimaAcao => ({
  sub: "",
  mudou: true,
  abrir: null,
  conversa: null,
  icone: "pasta",
  fez: "",
  ferramenta: "",
  celular: false,
  ...o,
});
export const ultimasDoDesign = (): UltimaAcao[] => [
  ultima({
    id: "a1",
    em: em("9:20"),
    texto: "Criou Sessão 12.md em RPG",
    estado: "feito",
    ferramenta: "criar_arquivo",
    abrir: { lote: "l1", pasta: "rpg", nome: "Maré Baixa/Sessão 12.md" },
    celular: true,
  }),
  ultima({
    id: "a2",
    em: em("18:40", 1),
    texto: "Desfez os 6 nomes trocados em Notas fiscais",
    estado: "feito",
    ferramenta: "desfazer_no_pc",
  }),
  ultima({
    id: "a3",
    em: em("18:31", 1),
    texto: "Quis ler uma pasta fora da lista",
    sub: "nada foi lido",
    estado: "barrado",
  }),
];
export const painelMexer = (o: Partial<PainelMexer> = {}): PainelMexer => ({
  ligado: true,
  pastas: pastasDoDesign(),
  inteiro: { ligado: false, prazo: null, desde: null, ate: null, desligou_sozinho: null },
  programas: [],
  ultimas: ultimasDoDesign(),
  rodando: null,
  ...o,
});
const meiaNoite = () => {
  const d = new Date();
  d.setHours(24, 0, 0, 0);
  return d.toISOString();
};
export const inteiroLigado = (): Partial<PainelMexer> => ({
  inteiro: { ligado: true, prazo: "dia", desde: em("10:40"), ate: meiaNoite(), desligou_sozinho: null },
  programas: [
    { id: "p1", nome: "Spotify", desde: "2026-12-20T12:00:00-03:00" },
    { id: "p2", nome: "Obsidian", desde: em("10:41") },
  ],
});
const sugestao = (nome: string, arquivos: number, ja: string | null = null): SugestaoDePasta => ({
  caminho: `C:\\Users\\marina\\${nome}`,
  nome,
  arquivos,
  mais: false,
  ja_pode: ja,
});
export const sugestoesDePasta = (): SugestaoDePasta[] => [
  sugestao("Área de trabalho", 62),
  sugestao("Documentos", 1840),
  sugestao("Downloads", 212, "downloads"),
  sugestao("Imagens", 9200),
  sugestao("Músicas", 310),
  sugestao("Vídeos", 85),
];

// --- os pedidos ---------------------------------------------------------------------------------------------------

export const pedidoMexer = (id: string, tela: TelaDoPedido, o: Partial<Pedido> = {}, dados: object = {}): Pedido =>
  pedidoFerramenta({
    id,
    texto: "titulo" in tela ? tela.titulo : "Mexer no PC",
    ...o,
    dados: {
      conector: "mexer-no-pc",
      ferramenta: "Mexer no PC",
      icone: "pasta",
      marca: "m1",
      acao: "Mexer no PC",
      tela,
      ...dados,
    },
  });
const grupo = (o: Partial<GrupoDoPlano> & Pick<GrupoDoPlano, "op" | "itens">): GrupoDoPlano => ({
  destino: "",
  nova: false,
  mesma: false,
  ...o,
});
const it = (id: number, de: string, para = "", vai = true) => ({ id: String(id), de, para, vai });
export const planoDoDesign = (): Extract<TelaDoPedido, { tipo: "plano" }> => ({
  tipo: "plano",
  titulo: "Arrumar 38 arquivos em Downloads",
  total: 38,
  marcados: 37,
  pulados: [],
  grupos: [
    grupo({
      op: "mover",
      destino: "Documentos › Notas fiscais",
      itens: [
        it(1, "nfe-3391.pdf", "Mercado, 12 dez.pdf"),
        it(2, "boleto(1).pdf", "Internet, dezembro.pdf"),
        it(3, "conta de luz.pdf", "Conta de luz, dezembro.pdf"),
        it(4, "recibo.pdf", "Recibo.pdf", false),
      ],
    }),
    grupo({
      op: "mover",
      destino: "Downloads › Fotos da festa",
      nova: true,
      itens: Array.from({ length: 21 }, (_, i) => it(5 + i, `IMG_${2041 + i}.jpg`)),
    }),
    grupo({
      op: "lixeira",
      o_que: "instaladores repetidos",
      itens: Array.from({ length: 13 }, (_, i) => it(26 + i, `instalador (${3 + i}).exe`)),
    }),
  ],
});
export const TELAS: Record<string, TelaDoPedido> = {
  plano: planoDoDesign(),
  escrever: {
    tipo: "criar",
    nome: "Notas de dezembro.xlsx",
    onde: "Documentos › Casa › Notas fiscais",
    escrever: { pasta: "notas", nome: "Notas fiscais" },
  },
  criar: {
    tipo: "criar",
    nome: "Lista de compras.md",
    onde: "Documentos › Casa",
    texto: "# Lista de compras\n\n- 2 kg de arroz\n- Café\n- Detergente\n- Pilha AA",
  },
  mudar: {
    tipo: "mudar",
    nome: "Sessão 12.md",
    o_que: "1 linha nova na cena 2",
    linhas: [
      { t: "…", texto: "" },
      { t: " ", texto: "2. A descida pela maré baixa" },
      { t: "+", texto: "   - Teste de fôlego, dificuldade 13" },
      { t: " ", texto: "3. O que está dentro do farol" },
    ],
  },
  abrir: { tipo: "abrir", programa: "Obsidian", arquivo: "Sessão 12.md" },
  comando: {
    tipo: "comando",
    titulo: "Diminuir 3 vídeos em Vídeos › Festa da Bia",
    explica: "Cria 3 cópias menores na mesma pasta. Os originais ficam como estão.",
    comandos: ["parabens", "bolo", "danca"].map((n) => `ffmpeg -i "${n}.mp4" -crf 28 "${n} menor.mp4"`),
    onde: "Vídeos › Festa da Bia",
    mexe_em: "Vídeos › Festa da Bia",
    internet: false,
    demora: "Uns 6 minutos",
  },
};
const andando = (id: string, progresso: object) => ({
  estado: "aprovada" as const,
  aba: "aprovadas" as const,
  acao: {
    id,
    estado: "fazendo" as const,
    texto: "",
    progresso,
    pode_desfazer: false,
    abrir: null,
    sub: "",
    desfeita_em: null,
  },
});
export const pedidosDoMexer = (): Pedido[] => [
  pedidoMexer("plano", TELAS.plano, {}, { digital: true }),
  pedidoMexer("escrever", TELAS.escrever),
  pedidoMexer("criar", TELAS.criar, {}, { liberar: "criar arquivo em Casa" }),
  pedidoMexer("mudar", TELAS.mudar),
  pedidoMexer("abrir", TELAS.abrir, {}, { liberar: "abrir o Obsidian" }),
  pedidoMexer("comando", TELAS.comando, {}, { digital: true }),
  pedidoMexer("fazendo", TELAS.plano, andando("x", { feitos: 14, de: 37 })),
  pedidoMexer("rodando", TELAS.comando, andando("x", { feitos: 3, de: 3, em: "danca.mp4: 41%" })),
  pedidoMexer("arrumado", TELAS.plano, {
    estado: "feita",
    aba: "aprovadas",
    acao: { ...andando("arrumou-no-celular", {}).acao, estado: "em_parte" },
  } as Partial<Pedido>),
  pedidoMexer("nao-plano", TELAS.plano, { estado: "recusada", aba: "recusadas" }),
  pedidoMexer("nao-comando", TELAS.comando, { estado: "recusada", aba: "recusadas" }),
  pedidoMexer("venceu", TELAS.plano, { estado: "vencida", aba: "recusadas" }),
  pedidoMexer("falhou", TELAS.comando, {
    estado: "falhou",
    aba: "aprovadas",
    falha: "não achei o ffmpeg neste computador. Instale e tente de novo",
  }),
  pedidoMexer(
    "mudou",
    TELAS.mudar,
    {},
    {
      mudou:
        "**Sessão 12.md mudou depois que eu mostrei o plano.** Alguém salvou às 10:31. Refiz a mudança em cima da versão nova.",
    },
  ),
];
export const pedidoDaTarefa = (): Pedido =>
  pedidoMexer(
    "tarefa",
    {
      tipo: "plano",
      titulo: "Copiar a pasta RPG para o HD externo.",
      total: 1,
      marcados: 1,
      pulados: [],
      grupos: [grupo({ op: "copiar", destino: "HD externo", itens: [it(1, "RPG")] })],
    },
    { criado_em: em("7:00") },
    { tarefa: "Cópia da semana" },
  );

// --- o que ela fez ------------------------------------------------------------------------------------------------

export const acaoMexer = (o: Partial<AcaoMexer> & { id: string }): AcaoMexer => ({
  em: em("10:26"),
  atualizada_em: em("10:27"),
  ferramenta: "arrumar",
  estado: "feito",
  texto: "",
  sub: "",
  fez: "",
  onde: "",
  progresso: null,
  abrir: { lote: "l1" },
  deixou: "sim",
  conversa: "mexer",
  pode_desfazer: true,
  desfeita_em: null,
  pedido: "plano",
  aprovado_em: em("10:26"),
  aprovado_onde: "pc",
  confirmado_com: null,
  grupos: [],
  ficaram: [],
  voltaram: [],
  saida: null,
  obsidian: false,
  ...o,
});
const feitos = (op: "mover" | "lixeira", destino: string, n: number, nome: (i: number) => string) => ({
  op,
  destino,
  nomes: Array.from({ length: n }, (_, i) => nome(i)),
  abre: op !== "lixeira",
});
const saida = (o: Partial<NonNullable<AcaoMexer["saida"]>>) => ({
  saida: "parabens menor.mp4: pronto\nbolo menor.mp4: pronto\ndanca menor.mp4: pronto",
  codigo: 0,
  parou: false,
  parou_em: "",
  demorou: "5 minutos",
  feitos: 3,
  total: 3,
  ...o,
});
export const acoesDoMexer = (): AcaoMexer[] => [
  acaoMexer({
    id: "arrumou",
    estado: "em_parte",
    grupos: [
      feitos("mover", "Documentos › Notas fiscais", 3, (i) => `nota ${i}.pdf`),
      feitos("mover", "Downloads › Fotos da festa", 20, (i) => `IMG_${2041 + i}.jpg`),
      feitos("lixeira", "", 12, (i) => `instalador (${3 + i}).exe`),
    ],
    ficaram: [
      { nome: "IMG_2055.jpg", motivo: "Está aberto em outro programa." },
      { nome: "instalador (7).exe", motivo: "Pede permissão de administrador, que eu não uso." },
    ],
  }),
  acaoMexer({
    id: "arrumou-no-celular",
    estado: "em_parte",
    aprovado_onde: "celular",
    confirmado_com: "digital",
    grupos: [
      feitos("mover", "Documentos › Notas fiscais", 3, (i) => `nota ${i}.pdf`),
      feitos("mover", "Downloads › Fotos da festa", 20, (i) => `IMG_${2041 + i}.jpg`),
      feitos("lixeira", "", 12, (i) => `instalador (${3 + i}).exe`),
    ],
    ficaram: [
      { nome: "IMG_2055.jpg", motivo: "Está aberto em outro programa." },
      { nome: "instalador (7).exe", motivo: "Pede permissão de administrador, que eu não uso." },
    ],
  }),
  acaoMexer({
    id: "devolvendo",
    ferramenta: "desfazer_no_pc",
    estado: "fazendo",
    fez: "Desfazer 20 fotos.",
    aprovado_em: null,
  }),
  acaoMexer({
    id: "desfez",
    ferramenta: "desfazer_no_pc",
    fez: "As 20 fotos voltaram para Downloads. A pasta Fotos da festa ficou vazia e eu apaguei.",
    abrir: { lote: "l1" },
  }),
  acaoMexer({
    id: "parou",
    estado: "em_parte",
    abrir: { lote: "l1", parou: [14, 37] },
    grupos: [feitos("mover", "Documentos › Notas fiscais", 14, (i) => `${i}.pdf`)],
  }),
  acaoMexer({ id: "desfeita", estado: "desfeito", desfeita_em: em("10:30") }),
  acaoMexer({
    id: "nove",
    grupos: [feitos("lixeira", "", 12, (i) => `velho ${i}.txt`)],
    voltam: 9,
    nao_voltam: 3,
  }),
  acaoMexer({
    id: "criou",
    ferramenta: "criar_arquivo",
    fez: "Criei **Sessão 12.md** em RPG.",
    onde: "Documentos › RPG › Maré Baixa",
    abrir: { lote: "l1", pasta: "rpg", nome: "Maré Baixa/Sessão 12.md" },
    pedido: null,
    aprovado_em: null,
    aprovado_onde: null,
    obsidian: true,
  }),
  acaoMexer({
    id: "mudou",
    ferramenta: "mudar_arquivo",
    fez: "Mudei **Sessão 12.md**: 1 linha nova na cena 2.",
    abrir: { lote: "l1", pasta: "rpg", nome: "Maré Baixa/Sessão 12.md" },
    obsidian: true,
  }),
  acaoMexer({
    id: "abriu",
    ferramenta: "abrir_programa",
    fez: "Abri o **Obsidian**.",
    pode_desfazer: false,
    abrir: null,
  }),
  acaoMexer({ id: "rodou", ferramenta: "rodar_comando", pode_desfazer: false, saida: saida({}) }),
  acaoMexer({
    id: "erro",
    ferramenta: "rodar_comando",
    estado: "em_parte",
    pode_desfazer: false,
    saida: saida({ codigo: 1, feitos: 1, parou_em: "bolo.mp4: Invalid data found when processing input" }),
  }),
  acaoMexer({
    id: "parou-comando",
    ferramenta: "rodar_comando",
    estado: "em_parte",
    pode_desfazer: false,
    saida: saida({ parou: true, feitos: 1 }),
  }),
];
export const SESSAO_12 = `## Sessão 12: O farol apagado

Campanha Maré Baixa · 30 de dezembro

**Onde a sessão começa**

O grupo chega ao vilarejo de Porto Velado e o farol está apagado há três noites.

**Cenas**

1. A taverna, com [[Dona Celeste]]
2. A descida pela maré baixa
3. O que está dentro do farol

**Pontas soltas da sessão 11**

Quem mandou a carta sem remetente?
`;

// --- a conversa ---------------------------------------------------------------------------------------------------

const pedido = (id: string): CartaoMexer => ({ id: `c-${id}`, resolvida: null, tipo: "mexer_pedido", pedido: id });
const feito = (id: string): CartaoMexer => ({ id: `f-${id}`, resolvida: null, tipo: "mexer_feito", acao: id });
const aviso = (o: object) => ({ id: "av", resolvida: null, tipo: "mexer_aviso", ...o }) as CartaoMexer;
type Fala = [dele: string, dela: string, cartao: CartaoMexer, trilha?: string[]];
export const FALAS_DO_MEXER: Record<string, Fala> = {
  plano: [
    "minha pasta de downloads tá uma zona, arruma pra mim?",
    "Separei 38 que dá para arrumar sem dúvida. O resto parece em uso, então deixei quieto.",
    pedido("plano"),
  ],
  escrever: [
    "junta as notas fiscais de dezembro numa planilha e deixa na pasta delas",
    "Somei as 11 notas: R$ 2.418,30. Em Notas fiscais eu só posso ler. Para deixar a planilha lá, preciso que você me deixe escrever.",
    pedido("escrever"),
  ],
  criar: ["faz uma lista de compras e guarda", "Fiz com o que você falou ontem.", pedido("criar")],
  mudar: ["na cena 2 coloca o teste de fôlego", "Coloquei, com dificuldade 13, igual à sessão 9.", pedido("mudar")],
  abrir: [
    "abre o obsidian na sessão 12 e bota uma trilha de mar no spotify",
    "",
    pedido("abrir"),
    ["Abriu o Spotify, que você já deixou"],
  ],
  comando: [
    "os vídeos da festa tão muito pesados pra mandar, dá um jeito?",
    "São 3 vídeos, 2,1 GB no total. Dá para deixar por volta de 300 MB sem perder muito. Uso um programa que já está instalado aqui.",
    pedido("comando"),
  ],
  fazendo: ["arruma", "Arrumando.", pedido("fazendo")],
  rodando: ["roda", "Rodando.", pedido("rodando")],
  "nao-plano": ["arruma", "Separei 38.", pedido("nao-plano")],
  "nao-comando": ["roda", "É este comando.", pedido("nao-comando")],
  venceu: ["arruma", "Separei 38.", pedido("venceu")],
  falhou: ["roda", "É este comando.", pedido("falhou")],
  mudou: ["muda", "É esta mudança.", pedido("mudou")],
  arrumou: ["minha pasta de downloads tá uma zona, arruma pra mim?", "", feito("arrumou")],
  "arrumou-no-celular": ["minha pasta de downloads tá uma zona, arruma pra mim?", "", pedido("arrumado")],
  devolvendo: ["desfaz só as fotos", "", feito("devolvendo")],
  desfez: ["desfaz só as fotos", "", feito("desfez")],
  parou: ["arruma", "", feito("parou")],
  desfeita: ["arruma", "", feito("desfeita")],
  nove: ["arruma", "", feito("nove")],
  criou: [
    "fechou, a carta fica pra sessão 13. monta a sessão no obsidian do jeito das outras",
    "Está na pasta da campanha, com o mesmo modelo das outras. Liguei a Dona Celeste à ficha dela e deixei a carta em Pontas soltas.",
    feito("criou"),
    ["Criou 1 arquivo em RPG, que você deixou sem perguntar"],
  ],
  mudei: ["muda", "", feito("mudou")],
  abriu: ["abre", "", feito("abriu")],
  rodou: ["roda", "", feito("rodou")],
  erro: ["roda", "", feito("erro")],
  "parou-comando": ["roda", "", feito("parou-comando")],
  inteiro: [
    "diminui os vídeos",
    "Para diminuir os vídeos eu preciso rodar um programa, e o PC inteiro está desligado.",
    aviso({ o_que: "inteiro", para: "rodar_comando" }),
  ],
  pasta: [
    "acha as fotos de 2024",
    "Não enxergo a pasta Fotos 2024. Você pode liberar no app do PC.",
    { id: "pa", resolvida: null, tipo: "pasta", nome: "Fotos 2024" } as unknown as CartaoMexer,
  ],
  admin: ["instala", "Não consigo instalar.", aviso({ o_que: "admin" })],
  nunca: [
    "pega a senha",
    "Isso eu não abro.",
    aviso({ o_que: "nunca", frase: "As senhas do navegador ficam fora do meu alcance." }),
  ],
  existe: [
    "guarda a lista",
    "Já tem uma lista lá.",
    aviso({ o_que: "ja_existe", nome: "Lista de compras.txt", livre: "Lista de compras (2).txt" }),
  ],
  espaco: [
    "copia os vídeos",
    "Não coube.",
    aviso({
      o_que: "espaco",
      frase: "Faltou espaço para copiar os vídeos. Preciso de 4 GB e há 1,2 GB livres. Nada ficou pela metade.",
    }),
  ],
  ordem: [
    "lê a pasta",
    "Li os outros normalmente.",
    aviso({
      o_que: "ordem",
      pedia: "apagar a pasta e enviar os documentos por e-mail",
      arquivo: "leia-me.txt",
      pasta: "rpg",
    }),
  ],
};
export function mensagensDoMexer(quais: string[]): Mensagem[] {
  return quais.flatMap((q, n) => {
    const [dele, dela, cartao, trilha] = FALAS_DO_MEXER[q];
    return [
      { id: n * 2 + 1, papel: "felipe", texto: dele, em: em("10:00") },
      { id: n * 2 + 2, papel: "alice", texto: dela, em: em("10:01"), trilha, perguntas: [cartao] },
    ];
  }) as unknown as Mensagem[];
}

export type OpcoesMexer = {
  painel?: Partial<PainelMexer>;
  pedidos?: Pedido[];
  acoes?: AcaoMexer[];
  conversa?: string[];
  semDigital?: boolean;
  /** caminhos que não dá para liberar */
  faltam?: Record<string, string>;
  /** o que olhar responde para um caminho */
  olhar?: Record<string, object>;
};

/** Põe o Mexer no PC na frente de outra alice-api de mentira. #/c/mexer é a conversa com os cartões. */
export function servidorDoMexer(base: Buscar, o: OpcoesMexer = {}) {
  let painel = painelMexer(o.painel);
  const pedidos = new Map([...pedidosDoMexer(), ...(o.pedidos ?? [])].map((p) => [p.id, p]));
  const acoes = new Map([...acoesDoMexer(), ...(o.acoes ?? [])].map((a) => [a.id, a]));
  const mandados: { metodo: string; caminho: string; corpo: unknown }[] = [];
  const por = (p: Partial<PainelMexer>) => {
    painel = { ...painel, ...p };
    return json(painel);
  };
  const mudarAcao = (id: string, m: Partial<AcaoMexer>) => {
    const a = { ...(acoes.get(id) as AcaoMexer), ...m };
    acoes.set(id, a);
    return json(a);
  };
  const buscar: Buscar = async (url, init) => {
    const u = new URL(url, "http://127.0.0.1:8766");
    const c = u.pathname;
    const metodo = init?.method ?? "GET";
    const corpo = init?.body ? JSON.parse(String(init.body)) : null;
    const nosso = /^\/api\/(mexer|no-pc\/mexer)/.test(c);
    if (metodo !== "GET") mandados.push({ metodo, caminho: c, corpo });
    if (c === "/api/aprovacoes/resumo") {
      const d = await (await base(url, init)).json();
      return json({ ...d, pc_inteiro: painel.inteiro });
    }
    if (c === "/api/aprovacoes" && o.pedidos)
      return json({
        itens: u.searchParams.get("aba") === "pendentes" ? o.pedidos : [],
        frentes: [],
        pendentes: o.pedidos.length,
        resolvidas_hoje: { aprovadas: 0, recusadas: 0 },
      });
    const p = /^\/api\/aprovacoes\/([^/]+)(?:\/(aprovar|recusar|tentar))?$/.exec(c);
    if (p && pedidos.has(p[1])) {
      const antes = pedidos.get(p[1]) as Pedido;
      if (!p[2]) return json({ pedido: antes, conversa: null, mensagens: [] });
      const depois: Pedido =
        p[2] === "recusar"
          ? { ...antes, estado: "recusada", aba: "recusadas" }
          : { ...antes, ...andando("arrumou", { feitos: 0, de: 37 }) };
      pedidos.set(p[1], depois);
      return json(depois);
    }
    const pergunta = /^\/api\/perguntas\/([^/]+)$/.exec(c);
    if (pergunta && o.conversa) return json({ id: pergunta[1], resolvida: corpo.como });
    if (c === "/api/conversas" && metodo === "GET" && o.conversa) {
      const lista = await (await base(url, init)).json();
      return json([
        { id: "mexer", titulo: "Mexer no PC", criado_em: em("10:00"), ultimo_em: em("10:01"), mensagens: 2 },
        ...lista,
      ]);
    }
    if (c === "/api/conversas/mexer/mensagens" && o.conversa) return json(mensagensDoMexer(o.conversa));
    if (/^\/api\/pastas\/[^/]+\/previa$/.test(c))
      return json({ tipo: "texto", texto: SESSAO_12, cortado: false, de: 1, ate: 19, linhas: 19 });
    if (c === "/api/pastas") return json({ pastas: painel.pastas });
    if (c === "/api/arquivos")
      return json({
        arquivos: 41,
        bytes: 214_000_000,
        tamanho: "214 MB",
        quase_cheio: false,
        primeiro: false,
        por_vez: 10,
        limite: 100_000_000,
      });
    if (c === "/api/no-pc/pastas/olhar") {
      const nome = corpo.caminho.split(/[\\/]/).pop();
      const x = o.olhar?.[corpo.caminho];
      if (x && "codigo" in x) return json({ detail: x }, 400);
      return json({
        nome,
        onde: `D: › ${nome}`,
        arquivos: 48,
        mais: false,
        grande: false,
        ja_pode: null,
        alcance: null,
        modo: null,
        dentro_de: null,
        ...x,
      });
    }
    const acao = /^\/api\/portao\/acoes\/([^/]+)\/(desfazer|parar)$/.exec(c);
    if (acao && acoes.has(acao[1]))
      return acao[2] === "parar"
        ? json({ parou: true })
        : mudarAcao(acao[1], { estado: "desfeito", desfeita_em: em("10:30") });
    const tirar = /^\/api\/(?:no-pc\/)?pastas\/([^/]+)\/(tirar|antes-de-tirar)$/.exec(c);
    if (tirar && metodo === "GET") return json({ lembrancas: 3, assuntos: ["RPG"] });
    if (tirar) {
      por({ pastas: painel.pastas.filter((x) => x.id !== tirar[1]) });
      return json({ id: tirar[1], nome: "", esquecidas: 0 });
    }
    const regra = /^\/api\/portao\/regras\/([^/]+)$/.exec(c);
    if (regra && metodo === "DELETE") {
      por({ programas: painel.programas.filter((x) => x.id !== regra[1]) });
      return json({ regras: [], sempre: [] });
    }
    if (!nosso) return base(url, init);

    if (c === "/api/mexer") return json(painel);
    if (c === "/api/no-pc/mexer/sugestoes") return json(sugestoesDePasta());
    if (c === "/api/no-pc/mexer/ligado") return por({ ligado: corpo.sim });
    if (c === "/api/mexer/inteiro/desligar")
      return por({ inteiro: { ligado: false, prazo: null, desde: null, ate: null, desligou_sozinho: null } });
    if (c === "/api/no-pc/mexer/inteiro") {
      if (o.semDigital && !corpo.mesmo_assim)
        return json({ detail: { codigo: "sem_digital", erro: "Este computador não tem digital nem senha." } }, 409);
      return por({
        inteiro: { ligado: true, prazo: corpo.prazo, desde: em("10:14"), ate: meiaNoite(), desligou_sozinho: null },
      });
    }
    if (c === "/api/no-pc/mexer/inteiro/prazo") return por({ inteiro: { ...painel.inteiro, prazo: corpo.prazo } });
    if (c === "/api/no-pc/mexer/inteiro/visto") return por({ inteiro: { ...painel.inteiro, desligou_sozinho: null } });
    if (c === "/api/no-pc/mexer/pastas") {
      const nome = (x: string) => x.split(/[\\/]/).pop() as string;
      const vao = corpo.pastas.filter((x: { caminho: string }) => !o.faltam?.[x.caminho]);
      const novas = vao.map((x: { caminho: string; modo: "ler" | "escrever"; criar?: boolean }) =>
        pastaMexer({ id: nome(x.caminho), nome: nome(x.caminho), modo: x.modo, criar: x.criar ? "r" : null }),
      );
      por({ pastas: [...painel.pastas, ...novas] });
      return json({
        liberadas: novas.map((x: PastaMexer) => ({ id: x.id, nome: x.nome })),
        faltaram: corpo.pastas
          .filter((x: { caminho: string }) => o.faltam?.[x.caminho])
          .map((x: { caminho: string }) => ({
            caminho: x.caminho,
            nome: nome(x.caminho),
            codigo: "desligado",
            motivo: o.faltam?.[x.caminho],
          })),
        painel,
      });
    }
    const uma = /^\/api\/(?:no-pc\/)?mexer\/pastas\/([^/]+)\/(modo|tirar|criar)$/.exec(c);
    if (uma) {
      if (uma[2] === "tirar") return por({ pastas: painel.pastas.filter((x) => x.id !== uma[1]) });
      return por({
        pastas: painel.pastas.map((x) =>
          x.id !== uma[1]
            ? x
            : uma[2] === "modo"
              ? { ...x, modo: corpo.modo, criar: corpo.modo === "ler" ? null : x.criar }
              : { ...x, criar: corpo.sim ? "r" : null },
        ),
      });
    }
    const feita = /^\/api\/(?:no-pc\/)?mexer\/acoes\/([^/]+)(?:\/(refazer|continuar|obsidian))?$/.exec(c);
    if (feita) {
      const a = acoes.get(feita[1]);
      if (!a) return json({ detail: "não existe" }, 404);
      if (!feita[2]) return json(a);
      if (feita[2] === "obsidian") return json(null, 204);
      return mudarAcao(a.id, { estado: "feito", desfeita_em: null, ficaram: [], abrir: { lote: "l1" } });
    }
    return json({ detail: "não existe" }, 404);
  };
  return { buscar, mandados, painel: () => painel };
}
