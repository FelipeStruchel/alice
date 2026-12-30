/**
 * O portão de mentira, com os exemplos dos quadros aprovados do canvas "Alice: ferramentas, cofre e mexer no PC":
 * o que ela faz sem perguntar, tudo o que ela fez, os pedidos de ferramenta e os conectores fora do catálogo.
 * As regras de verdade são testadas em Python (tests/test_portao.py e tests/test_portao_api.py).
 */
import type {
  AcaoDela,
  Conector,
  ConectorFora,
  DadosFerramenta,
  Historico,
  LigandoFora,
  PadraoDela,
  Pedido,
  RegraDela,
  VistoDeFora,
} from "../src/nucleo";

type Buscar = (url: string, init?: RequestInit) => Promise<Response>;
const json = (d: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

/** Hoje (ou `dias` atrás) nesse horário. */
export function em(hora: string, dias = 0): string {
  const [h, m] = hora.split(":").map(Number);
  const d = new Date();
  d.setDate(d.getDate() - dias);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}
const noDia = (dia: number, mes: number) => {
  const d = new Date();
  const x = new Date(d.getFullYear(), mes - 1, dia, 12);
  return x.toISOString();
};
const semana = (n: number) => {
  // a segunda ou terça que vem, para "segunda, 4 de janeiro" não envelhecer
  const d = new Date();
  d.setDate(d.getDate() + ((n - d.getDay() + 7) % 7 || 7));
  return d;
};
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const extenso = (d: Date) => new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" }).format(d);

export const pedidoFerramenta = (o: Partial<Pedido> & { id: string; dados: DadosFerramenta }): Pedido => ({
  tipo: "ferramenta",
  estado: "pendente",
  aba: "pendentes",
  criado_em: em("10:12"),
  atualizado_em: em("10:12"),
  resolvido_em: null,
  origem: "pedido",
  por_que: "",
  conversa_origem: null,
  conversa_origem_titulo: null,
  destino: "",
  conversa_ext: null,
  trecho: null,
  responde: null,
  base_em: null,
  texto_alice: "",
  texto: "",
  editado: false,
  versoes: 1,
  lembrancas: [],
  desatualizado: null,
  aprovado_em: null,
  aprovado_onde: null,
  aparelho: null,
  confirmado_com: null,
  expira_em: null,
  vence_em: null,
  motivo: null,
  nota: null,
  falha: null,
  entrega: null,
  frentes: [],
  situacao: "conectado",
  acao: null,
  pediu: null,
  ...o,
});
const agenda = (d: DadosFerramenta): DadosFerramenta => ({
  conector: "google-agenda",
  ferramenta: "Google Agenda",
  icone: "agenda",
  marca: "m1",
  ...d,
});

export function pedidosDeFerramenta(): Pedido[] {
  const seg = semana(1);
  const ter = semana(2);
  return [
    pedidoFerramenta({
      id: "f-thor",
      conversa_origem: "c-thor",
      conversa_origem_titulo: "Consulta do Thor",
      pediu: "passa a consulta para mais tarde",
      dados: agenda({
        acao: "Mudar um evento",
        resumo: `Mudar **Consulta do Thor**, segunda, ${extenso(seg)}: de ~~9:00~~ para **11:00**. Só você está neste evento.`,
        curto: "**Consulta do Thor** passa das 9:00 para as 11:00, na segunda.",
        liberar: "mudar eventos que são só meus",
        campos: [
          { chave: "nome", rotulo: "Nome", tipo: "texto", valor: "Consulta do Thor" },
          { chave: "dia", rotulo: "Dia", tipo: "dia", valor: iso(seg) },
          { chave: "das", rotulo: "Das", tipo: "hora", valor: "11:00" },
          { chave: "ate", rotulo: "Até", tipo: "hora", valor: "12:00" },
          { chave: "onde", rotulo: "Onde", tipo: "texto", valor: "Clínica Patas, sala 2" },
        ],
      }),
    }),
    pedidoFerramenta({
      id: "f-nilton",
      criado_em: em("10:05"),
      conversa_origem: "c-pia",
      conversa_origem_titulo: "Vazamento na pia",
      dados: agenda({
        acao: "Criar um evento com lembrete",
        resumo: `Criar **Seu Nilton: conserto da pia**, terça, ${extenso(ter)}, das 10:00 às 11:00. Só você está neste evento.`,
        campos: [
          { chave: "nome", rotulo: "Nome", tipo: "texto", valor: "Seu Nilton: conserto da pia" },
          { chave: "dia", rotulo: "Dia", tipo: "dia", valor: iso(ter) },
          { chave: "das", rotulo: "Das", tipo: "hora", valor: "10:00" },
          { chave: "ate", rotulo: "Até", tipo: "hora", valor: "11:00" },
        ],
      }),
    }),
    pedidoFerramenta({
      id: "f-almoco",
      criado_em: em("21:40", 1),
      conversa_origem: "c-familia",
      conversa_origem_titulo: "Almoço",
      dados: agenda({
        acao: "Apagar um evento",
        resumo: "Apagar **Almoço em família**, domingo, 3 de janeiro, das 13:00 às 16:00.",
        sim: "Apagar o evento",
        digital: true,
        mudou:
          "**O evento mudou depois deste pedido.** O Almoço em família agora é no domingo, às 13:00, e não no sábado. Quer apagar mesmo assim?",
      }),
    }),
  ];
}

export function pedidosFeitos(): Pedido[] {
  const feito = { estado: "feita", aba: "aprovadas", aprovado_onde: "pc" } as const;
  const acao = (o: Partial<NonNullable<Pedido["acao"]>>): Pedido["acao"] => ({
    id: "a1",
    estado: "feito",
    texto: "",
    progresso: null,
    pode_desfazer: true,
    abrir: null,
    sub: "",
    desfeita_em: null,
    ...o,
  });
  const vale = new Date(Date.now() + 25 * 60_000).toISOString();
  return [
    pedidoFerramenta({
      id: "g-anda",
      estado: "aprovada",
      aba: "aprovadas",
      aprovado_em: em("10:14"),
      aprovado_onde: "pc",
      acao: acao({ id: "a0", estado: "fazendo", progresso: { feitos: 9, de: 14, texto: "Movendo 9 de 14 arquivos." } }),
      dados: { conector: "pc", ferramenta: "Mexer no PC", icone: "pasta", acao: "Organizar Downloads" },
    }),
    pedidoFerramenta({
      id: "g-thor",
      ...feito,
      resolvido_em: em("10:13"),
      acao: acao({}),
      dados: agenda({ acao: "Mudar um evento", feito: "**Consulta do Thor** agora é às 11:00." }),
    }),
    pedidoFerramenta({
      id: "g-lista",
      ...feito,
      aprovado_onde: "celular",
      confirmado_com: "digital",
      resolvido_em: em("9:20"),
      acao: acao({ id: "a2" }),
      dados: {
        conector: "pc",
        ferramenta: "Mexer no PC",
        icone: "pasta",
        acao: "Mudar um arquivo",
        feito: "**Lista de compras.md** ganhou Ração de cordeiro.",
      },
    }),
    pedidoFerramenta({
      id: "g-dentista",
      estado: "falhou",
      aba: "aprovadas",
      atualizado_em: em("21:15", 1),
      falha: "o Google não respondeu",
      expira_em: vale,
      acao: acao({ id: "a3", estado: "nao_deu", texto: "Tentou criar o evento Dentista", pode_desfazer: false }),
      dados: agenda({ acao: "Criar um evento" }),
    }),
    pedidoFerramenta({
      id: "g-recibos",
      ...feito,
      resolvido_em: em("18:00", 1),
      acao: acao({
        id: "a4",
        estado: "desfeito",
        pode_desfazer: false,
        desfeita_em: em("18:40", 1),
        progresso: { desfeito: "Os 6 arquivos voltaram a ter o nome de antes.", onde: "pc" },
      }),
      dados: { conector: "pc", ferramenta: "Mexer no PC", icone: "pasta", acao: "Renomear 6 recibos" },
    }),
  ];
}

export const regrasDoDesign = (): RegraDela[] => [
  {
    id: "r1",
    conector: "pc",
    texto: "Criar arquivos novos na pasta RPG",
    titulo: "Mexer no PC",
    icone: "pasta",
    desde: noDia(28, 12),
    ate: null,
    usos: 6,
    escopo: "",
  },
  {
    id: "r3",
    conector: "google-agenda",
    texto: "Mudar eventos que são só seus",
    titulo: "Google Agenda",
    icone: "agenda",
    desde: em("9:00", 1),
    ate: null,
    usos: 0,
    escopo: "",
  },
  {
    id: "r4",
    conector: "navegador",
    texto: "Entrar no site da conta de luz com o login do cofre",
    titulo: "Navegador",
    icone: "navegador",
    desde: noDia(1, 12),
    ate: noDia(29, 1),
    usos: 1,
    escopo: "",
  },
];
const PADROES: PadraoDela[] = [
  {
    chave: "google-agenda:criar_evento",
    titulo: "Criar um evento só seu na agenda",
    sobre: "Ninguém é avisado, e ela conta para você logo depois.",
    icone: "agenda",
    modo: "avisa",
    opcoes: ["avisa", "livre", "pergunta"],
  },
  {
    chave: "alice:rascunho",
    titulo: "Guardar o rascunho de uma mensagem",
    sobre: "O rascunho fica em Aprovações. Enviar é outra coisa, e sempre pergunta.",
    icone: "nota",
    modo: "livre",
    opcoes: ["livre", "pergunta"],
  },
];

export const acaoDela = (o: Partial<AcaoDela> & { id: string; texto: string }): AcaoDela => ({
  em: em("10:13"),
  conector: "google-agenda",
  titulo: "Google Agenda",
  icone: "agenda",
  mudou: true,
  estado: "feito",
  sub: "",
  fez: "",
  onde: "",
  deixou: "sim",
  regra: null,
  pedido: null,
  conversa: null,
  conversa_titulo: null,
  tarefa: "",
  segredo: "",
  pode_desfazer: false,
  progresso: null,
  abrir: null,
  aprovado_onde: "pc",
  desfeita_em: null,
  ...o,
});
export const acoesDoDesign = (): AcaoDela[] => {
  const pc = { conector: "pc", titulo: "Mexer no PC", icone: "pasta" };
  return [
    acaoDela({ id: "h1", texto: "Mudou a Consulta do Thor para as 11:00", pode_desfazer: true }),
    acaoDela({
      id: "h2",
      em: em("10:02"),
      conector: "navegador",
      titulo: "Navegador",
      icone: "navegador",
      texto: "Entrou no site da conta de luz",
      sub: "usou o login “Conta de luz”, do cofre",
      segredo: "Conta de luz",
      deixou: "regra",
    }),
    acaoDela({
      ...pc,
      id: "h3",
      em: em("9:20"),
      texto: "Criou Sessão 12.md na pasta RPG",
      fez: "Criou **Sessão 12.md** na pasta RPG, 9 KB",
      onde: "Documentos › RPG › Maré Baixa, neste computador",
      deixou: "regra",
      regra: { texto: "Criar arquivos em RPG", desde: noDia(28, 12) },
      conversa: "c-rpg",
      conversa_titulo: "Sessão de RPG",
      pode_desfazer: true,
    }),
    acaoDela({
      id: "h5",
      em: em("7:00"),
      texto: "Leu a agenda do dia",
      mudou: false,
      deixou: "tarefa",
      tarefa: "Resumo da manhã",
    }),
    acaoDela({
      id: "h6",
      em: em("21:15", 1),
      texto: "Tentou criar o evento Dentista",
      estado: "nao_deu",
      sub: "o Google não respondeu",
    }),
    acaoDela({
      ...pc,
      id: "h7",
      em: em("18:40", 1),
      texto: "Desfez os 6 nomes trocados em Recibos",
      estado: "desfeito",
      deixou: "desfez",
    }),
    acaoDela({
      ...pc,
      id: "h8",
      em: em("18:31", 1),
      texto: "Quis abrir uma pasta que não estava liberada",
      estado: "barrado",
      sub: "foi barrado, nada foi lido",
      mudou: false,
      deixou: "pedido",
    }),
  ];
};

export const DISCOS: VistoDeFora = {
  id: "discos",
  titulo: "Coleção de discos",
  descricao: "A sua lista de discos.",
  ferramentas: [
    { nome: "procurar_disco", titulo: "Procurar um disco", sobre: "Ele não avisa se só lê" },
    { nome: "adicionar_disco", titulo: "Adicionar um disco", sobre: "Muda a sua lista" },
    { nome: "apagar_disco", titulo: "Apagar um disco", sobre: "Muda a sua lista" },
  ],
  veio_de: "Pasta discos-mcp, em Documentos",
  segredos: ["discos"],
  marca: "marca-dos-discos",
};

export type OpcoesFerramentas = {
  pedidos?: Pedido[];
  regras?: RegraDela[];
  acoes?: AcaoDela[];
  deFora?: ConectorFora[];
  conectores?: Conector[];
  /** falha ao abrir o histórico */
  semHistorico?: boolean;
  erroAoOlhar?: Record<string, unknown>;
};

export function servidorDeFerramentas(base: Buscar, o: OpcoesFerramentas = {}) {
  const pedidos = o.pedidos ?? pedidosDeFerramenta();
  let regras = o.regras ?? regrasDoDesign();
  const tiradas = new Map<string, RegraDela>();
  const padroes = PADROES.map((p) => ({ ...p }));
  const acoes = o.acoes ?? acoesDoDesign();
  let deFora = o.deFora ?? [];
  let ligando: LigandoFora = { fase: "nada" };
  const mandados: { metodo: string; caminho: string; corpo: unknown }[] = [];
  const estado = { semHistorico: !!o.semHistorico };

  const buscar: Buscar = async (url, init = {}) => {
    const u = new URL(url, "http://127.0.0.1:8766");
    const c = u.pathname;
    const metodo = init.method ?? "GET";
    const corpo = init.body ? JSON.parse(String(init.body)) : undefined;
    if (metodo !== "GET") mandados.push({ metodo, caminho: c, corpo });
    const dasRegras = () => json({ regras, padroes });

    if (c === "/api/portao/regras") return dasRegras();
    const r = /^\/api\/portao\/regras\/([^/]+)(\/voltar)?$/.exec(c);
    if (r) {
      if (r[2]) {
        const v = tiradas.get(r[1]);
        if (v) regras = [...regras, v];
      } else {
        const t = regras.find((x) => x.id === r[1]);
        if (t) tiradas.set(t.id, t);
        regras = regras.filter((x) => x.id !== r[1]);
      }
      return dasRegras();
    }
    if (c === "/api/portao/padrao") {
      for (const p of padroes) if (p.chave === corpo.chave) p.modo = corpo.modo;
      return dasRegras();
    }
    if (c === "/api/portao/historico") {
      if (estado.semHistorico) return json({ detail: "x" }, 500);
      const [q, f, k] = ["q", "filtro", "conector"].map((n) => u.searchParams.get(n) ?? "");
      const itens = acoes.filter(
        (a) =>
          a.texto.toLowerCase().includes(q.toLowerCase()) &&
          (!k || a.conector === k) &&
          (f === "mudou"
            ? a.mudou && a.estado !== "nao_deu"
            : f === "leu"
              ? !a.mudou && a.estado === "feito"
              : f === "segredo"
                ? !!a.segredo
                : f === "nao_deu"
                  ? ["nao_deu", "barrado"].includes(a.estado)
                  : true),
      );
      const d: Historico = {
        itens,
        por_dia: {},
        mais: null,
        conectores: [...new Map(acoes.map((a) => [a.conector, { id: a.conector, titulo: a.titulo }])).values()],
        vazio: acoes.length === 0,
      };
      return json(d);
    }
    const da = /^\/api\/portao\/acoes\/([^/]+)\/(desfazer|parar)$/.exec(c);
    if (da) {
      if (da[2] === "parar") return json({ parou: true });
      const a = acoes.find((x) => x.id === da[1]);
      if (a) Object.assign(a, { estado: "desfeito", pode_desfazer: false });
      for (const p of pedidos)
        if (p.acao?.id === da[1])
          p.acao = {
            ...p.acao,
            estado: "desfeito",
            pode_desfazer: false,
            desfeita_em: new Date().toISOString(),
            progresso: { desfeito: "Voltou como era.", onde: "pc" },
          };
      return json(a ?? {});
    }
    if (c === "/api/conectores" && o.conectores) return json(o.conectores);
    if (/^\/api\/conectores\/[^/]+\/ligar-de-novo$/.test(c)) {
      for (const x of [...(o.conectores ?? []), ...deFora])
        if (("nome" in x ? x.nome : x.id) === c.split("/")[3]) x.queda = null;
      return json({ ligou: true, motivo: "", queda: null });
    }
    if (c === "/api/conectores-fora") return json(deFora);
    if (c === "/api/conectores-fora/olhar") return o.erroAoOlhar ? json({ detail: o.erroAoOlhar }, 422) : json(DISCOS);
    if (c === "/api/conectores-fora/ligar") {
      ligando = { fase: "ligando", id: corpo.id, titulo: DISCOS.titulo };
      return json(ligando, 202);
    }
    if (c === "/api/conectores-fora/ligando") {
      const agora = ligando;
      if (ligando.fase === "ligando") ligando = { ...ligando, fase: "testando" };
      else if (ligando.fase === "testando") {
        ligando = { ...ligando, fase: "ligado" };
        const { marca: _, ...d } = DISCOS;
        deFora = [{ ...d, conferido_em: new Date().toISOString(), mudou: false, queda: null }];
      }
      return json(agora);
    }
    if (/^\/api\/conectores-fora\/[^/]+\/conferir$/.test(c)) return json(DISCOS);
    if (/^\/api\/conectores-fora\/[^/]+$/.test(c) && metodo === "DELETE") {
      deFora = [];
      return json(null, 204);
    }
    if (c === "/api/aprovacoes" && metodo === "GET" && !o.pedidos?.some((p) => p.tipo !== "ferramenta")) {
      const aba = u.searchParams.get("aba") ?? "pendentes";
      const itens = pedidos.filter((p) => p.aba === aba);
      const pendentes = pedidos.filter((p) => p.aba === "pendentes").length;
      return json({ itens, frentes: [], pendentes, resolvidas_hoje: 0 });
    }
    if (c === "/api/aprovacoes/resumo") {
      const d = await (await base(url, init)).json();
      return json({ ...d, ativo: true, pendentes: pedidos.filter((p) => p.aba === "pendentes").length });
    }
    const pa = /^\/api\/aprovacoes\/([^/]+)\/(previa|aprovar|recusar|tentar|cancelar)$/.exec(c);
    const p = pa && pedidos.find((x) => x.id === pa[1]);
    if (pa && p) {
      const d = p.dados as DadosFerramenta;
      if (pa[2] === "previa") {
        if (corpo.campos.ate && corpo.campos.ate < "10:00")
          return json({ detail: "o fim precisa ser depois do começo" }, 400);
        const aviso = corpo.campos.das === "11:30" ? "Bate com Almoço com a Marina, às 11:45." : "";
        return json({ resumo: d.resumo, curto: d.curto, aviso, campos: d.campos });
      }
      const agora = new Date().toISOString();
      if (pa[2] === "recusar") Object.assign(p, { estado: "recusada", aba: "recusadas", resolvido_em: agora });
      else if (pa[2] === "cancelar") Object.assign(p, { estado: "cancelada", aba: "recusadas", resolvido_em: agora });
      else {
        Object.assign(p, { estado: "feita", aba: "aprovadas", resolvido_em: agora, aprovado_onde: "pc" });
        p.dados = { ...d, feito: "**Consulta do Thor** agora é às 11:00." };
        if (corpo?.nao_perguntar) {
          const regra = { ...regrasDoDesign()[1], id: "r-nova" };
          regras = [...regras, regra];
          p.dados.regra = {
            id: "r-nova",
            agora: "De agora em diante, eu mudo os eventos que são só seus sem perguntar, e conto depois.",
          };
        }
      }
      return json(p);
    }
    return base(url, init);
  };
  return { buscar, mandados, estado, pedidos };
}
