/**
 * O cofre e os dados de mentira, com os exemplos dos quadros aprovados do canvas "Alice: ferramentas, cofre e mexer no
 * PC". Os nomes e números são inventados. As regras de verdade são testadas em Python (tests/test_cofre_itens.py,
 * tests/test_guardados.py e tests/test_cofre_em_uso.py).
 */
import type {
  CartaoGuardado,
  CofreInteiro,
  Dado,
  DadosENotas,
  DadosNavegador,
  DadosSegredo,
  ItemAberto,
  ItemCofre,
  Liberacao,
  LoginsDoCofre,
  Mensagem,
  NotaAberta,
  Pedido,
  SugestaoGuardar,
} from "../src/nucleo";
import { em } from "./ferramentasFalso";

type Buscar = (url: string, init?: RequestInit) => Promise<Response>;
const json = (d: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

const NAV = { quem: "navegador", quem_titulo: "Navegador da Alice" };
const liberou = (o: Partial<Liberacao> & { id: string }): Liberacao => ({
  ...NAV,
  onde: "",
  campo: "",
  prazo: "dias",
  ate: null,
  frente: "",
  criada_em: em("9:00", 2),
  sem_perguntar: false,
  ...o,
});
const item = (o: Partial<ItemCofre> & Pick<ItemCofre, "id" | "tipo" | "nome">): ItemCofre => ({
  site: "",
  usuario: "",
  serve: "",
  criado_em: "2026-08-20T12:00:00-03:00",
  trocado_em: "2026-10-06T12:00:00-03:00",
  ciclo: null,
  pasta: null,
  campos: o.tipo === "nota" ? ["Nota"] : [""],
  vence_em: null,
  dias: null,
  situacao: "ok",
  quem: [],
  ...o,
});
const CASA = { id: "casa", nome: "Casa" };
const ESTUDOS = { id: "estudos", nome: "Estudos" };
const CHAVES = { id: "chaves", nome: "Chaves de programas" };

export const itensDoCofre = (): ItemCofre[] => [
  item({
    id: "clima",
    tipo: "chave",
    nome: "Chave do clima",
    serve: "Usada pelo conector Clima",
    pasta: CHAVES,
    vence_em: "2026-12-29",
    dias: -1,
    ciclo: 90,
    situacao: "venceu",
    quem: [liberou({ id: "l-clima", quem: "clima", quem_titulo: "Clima", prazo: "sempre" })],
  }),
  item({
    id: "luz",
    tipo: "login",
    nome: "Conta de luz",
    site: "contadeluz.exemplo.com.br",
    usuario: "marina.casa@exemplo.com",
    pasta: CASA,
    vence_em: "2027-01-04",
    dias: 5,
    ciclo: 90,
    situacao: "vence_logo",
    quem: [liberou({ id: "l-luz", onde: "contadeluz.exemplo.com.br", ate: "2027-01-29T12:00:00-03:00" })],
  }),
  item({ id: "internet", tipo: "login", nome: "Internet de casa", usuario: "casa@exemplo.com", pasta: CASA }),
  item({ id: "condominio", tipo: "login", nome: "Condomínio", usuario: "apto 42", pasta: CASA }),
  item({ id: "portao", tipo: "nota", nome: "Portão e alarme", pasta: CASA }),
  item({
    id: "portal",
    tipo: "login",
    nome: "Portal da faculdade",
    usuario: "202412345",
    pasta: ESTUDOS,
    vence_em: "2027-03-10",
    dias: 69,
  }),
  item({
    id: "biblioteca",
    tipo: "login",
    nome: "Biblioteca",
    site: "biblioteca.exemplo.edu.br",
    usuario: "202412345",
    pasta: ESTUDOS,
    quem: [liberou({ id: "l-bib", prazo: "frente", frente: "Provas" })],
  }),
  item({
    id: "plano",
    tipo: "dado",
    nome: "Plano de saúde",
    campos: ["Carteirinha", "CPF"],
    criado_em: "2026-12-18T12:00:00-03:00",
    quem: [
      liberou({
        id: "l-plano",
        campo: "Carteirinha",
        onde: "clinica.exemplo.com.br",
        ate: "2027-01-06T12:00:00-03:00",
      }),
    ],
  }),
];

const uso = (campo: string, texto: string, quando: string, quem = "navegador") => ({ campo, quem, texto, em: quando });
const abertos: Record<string, Partial<ItemAberto>> = {
  luz: {
    usos: [
      uso("", "entrou no site para ver a conta de dezembro", em("10:02")),
      uso("", "entrou no site para baixar a 2ª via", "2026-11-28T09:00:00-03:00"),
      uso("", "entrou no site para ver a conta de outubro", "2026-10-30T09:00:00-03:00"),
    ],
  },
  plano: {
    usos: [
      uso("Carteirinha", "preenchida no site da clínica", em("10:32", 1)),
      uso("Carteirinha", "na mensagem para a Clínica Vida que você aprovou", "2026-12-18T15:00:00-03:00"),
    ],
  },
  portao: {
    abertas: [uso("", "abriu", em("10:01"), "PC"), uso("", "abriu", "2026-12-12T19:40:00-03:00", "celular")],
  },
};
const VALORES: Record<string, string> = {
  Carteirinha: "0421 7788 1200",
  CPF: "000.111.222-33",
  "": "Portão da garagem: controle na gaveta da entrada.\nAlarme: o código está com a Marina.\nEmpresa do alarme: ligar em horário comercial.",
};

const contou = (conversa: string, titulo: string, dia: string) => ({
  tipo: "conversa",
  conversa,
  titulo,
  em: `2026-12-${dia}T12:00:00-03:00`,
});
const dado = (
  id: string,
  sobre: string,
  nome: string,
  valor: string,
  de: Dado["de"],
  cofre_id: string | null = null,
): Dado => ({
  id,
  sobre,
  nome,
  valor,
  cofre_id,
  de,
  criado_em: "2026-12-12T12:00:00-03:00",
  mudado_em: "2026-12-12T12:00:00-03:00",
});
const AQUI = { tipo: "ele" };
export const dadosDoDesign = (): Dado[] => [
  dado("placa", "Carro", "Placa", "ABC1D23", contou("c-lava", "Lavagem do carro", "12")),
  dado("pneu", "Carro", "Pneu", "185/60 R14", AQUI),
  dado("renavam", "Carro", "Renavam", "", AQUI, "plano"),
  dado("parede", "Casa", "Parede da sala", "3,42 m por 2,60 m", contou("c-pint", "Pintura da sala", "20")),
  dado("tinta", "Casa", "Tinta da sala", "Branco Neve, acetinada", { tipo: "relatorio", titulo: "Pintura da sala" }),
  dado("filtro", "Casa", "Filtro da geladeira", "Modelo FX-200", AQUI),
  dado("chip", "Thor", "Microchip", "981 0200 1234 5678", { tipo: "whatsapp", quem: "Clínica Patas" }),
  dado("peso", "Thor", "Peso", "11,4 kg em 15 de dezembro", contou("c-thor", "Consulta do Thor", "15")),
];
export const sugestoesDoDesign = (): SugestaoGuardar[] => [
  {
    id: "s-pave",
    tipo: "nota",
    nome: "Receita do pavê",
    sobre: "",
    linhas: ["395 g de leite condensado", "3 gemas", "500 ml de leite", "200 g de bolacha"].map((v) => ["", v]),
    de: contou("c-pave", "Receita do pavê", "08"),
    em: "2026-12-08T12:00:00-03:00",
  },
  {
    id: "s-treino",
    tipo: "nota",
    nome: "Treino de janeiro",
    sobre: "",
    linhas: [
      ["Supino", "3 de 12 com 24 kg"],
      ["remada", "3 de 10 com 30 kg"],
      ["Agachamento", "3 de 12 com 40 kg"],
      ["Leg press", "3 de 12 com 80 kg"],
      ["Rosca", "3 de 12 com 10 kg"],
      ["Prancha", "3 de 40 s"],
    ],
    de: contou("c-rotina", "Rotina de janeiro", "28"),
    em: "2026-12-28T12:00:00-03:00",
  },
  {
    id: "s-rot",
    tipo: "dado",
    nome: "Modelo do roteador",
    sobre: "Casa",
    linhas: [["Modelo do roteador", "AX-1800"]],
    de: { tipo: "whatsapp", quem: "Téo da internet", em: "2026-12-19T12:00:00-03:00" },
    em: "2026-12-19T12:00:00-03:00",
  },
];
const REGRAS: NotaAberta = {
  id: "regras",
  nome: "Regras da casa na campanha",
  texto:
    "**Combate**\nCrítico dobra só os dados, não o bônus.\nBeber poção é ação bônus.\n\n**Descanso**\nO curto leva 1 hora. O longo só vale em lugar seguro.\n\n**Dados**\nTeste de fôlego: dificuldade 13.",
  de: AQUI,
  criada_em: "2026-11-08T12:00:00-03:00",
  mudada_em: em("21:10", 1),
  versoes: [
    { id: 2, o_que: "mudou", em: em("21:10", 1) },
    { id: 1, o_que: "criou", em: "2026-11-08T12:00:00-03:00" },
  ],
  usos: [{ conversa: "c-rpg", titulo: "Sessão de RPG", em: em("9:18") }],
};

// --- pedidos em Aprovações ------------------------------------------------------------------------
const pedido = (o: Partial<Pedido> & { id: string; tipo: Pedido["tipo"] }): Pedido =>
  ({
    estado: "pendente",
    aba: "pendentes",
    destino: "",
    conversa_ext: null,
    texto: "",
    texto_alice: "",
    por_que: "",
    origem: "pedido",
    conversa_origem: null,
    conversa_origem_titulo: null,
    pediu: "",
    trecho: null,
    frentes: [],
    responde: null,
    lembrancas: [],
    criado_em: em("10:14"),
    atualizado_em: em("10:14"),
    historico: [],
    ...o,
  }) as unknown as Pedido;
const segredo = (id: string, d: Partial<DadosSegredo> & Pick<DadosSegredo, "o_que">, o: Partial<Pedido> = {}): Pedido =>
  pedido({
    id,
    tipo: "segredo",
    destino: d.quem_titulo ?? "Navegador",
    texto: d.resumo ?? "",
    dados: { quem: "navegador", quem_titulo: "Navegador", resumo: "", nome: "", ...d } as unknown as Pedido["dados"],
    ...o,
  });
const PROVAS = { id: "f-provas", nome: "Provas" } as unknown as Pedido["frentes"][number];
export const pedidosDeSegredo = (): Pedido[] => [
  segredo(
    "p-bib",
    {
      o_que: "login",
      item_id: "biblioteca",
      nome: "Biblioteca",
      onde: "biblioteca.exemplo.edu.br",
      para: "renovar 2 livros",
      resumo:
        "O Navegador quer entrar em **biblioteca.exemplo.edu.br** com o login **Biblioteca**, para renovar 2 livros.",
    },
    { conversa_origem: "c-livros", conversa_origem_titulo: "Livros da faculdade", frentes: [PROVAS] },
  ),
  segredo(
    "p-clima",
    {
      o_que: "falta",
      quem: "clima",
      quem_titulo: "Clima",
      nome: "Chave do clima",
      ajuda: "Você pega no site do serviço, em Minha conta.",
      link: "https://clima.exemplo.com/conta",
    },
    { criado_em: em("10:02") },
  ),
  segredo(
    "p-github",
    {
      o_que: "venceu",
      quem: "github",
      quem_titulo: "GitHub",
      item_id: "clima",
      nome: "Token dos meus projetos",
      venceu_em: "2026-12-28",
    },
    { criado_em: em("9:00", 1) },
  ),
  segredo("p-campo", {
    o_que: "campo",
    item_id: "plano",
    nome: "Plano de saúde",
    campo: "Carteirinha",
    onde: "clinica.exemplo.com.br",
    para: "para marcar o exame de sexta",
  }),
  segredo("p-validade", {
    o_que: "campo_falta",
    item_id: "plano",
    nome: "Plano de saúde",
    campo: "Validade",
    onde: "clinica.exemplo.com.br",
  }),
  pedido({
    id: "p-clinica",
    tipo: "mensagem",
    destino: "Clínica Vida",
    texto:
      "Oi! Quero marcar o exame na sexta de manhã. A carteirinha é {{cofre:Plano de saúde/Carteirinha|na mensagem}}.",
    texto_alice: "",
  }),
];
const LUZ = {
  id: "luz",
  nome: "Conta de luz",
  usuario: "marina.casa@exemplo.com",
  site: "contadeluz.exemplo.com.br",
  pasta: "",
  situacao: "ok" as const,
};
const entrar = (id: string, resumo: string, d: Partial<DadosNavegador & LoginsDoCofre>): Pedido =>
  pedido({
    id,
    tipo: "navegador",
    destino: "Navegador",
    texto: resumo,
    dados: {
      navegador_id: id,
      pedido: "hand_off",
      acao: "",
      handoff: "login",
      aba: "1",
      dominio: "contadeluz.exemplo.com.br",
      url: "https://contadeluz.exemplo.com.br/entrar",
      titulo: "Entrar",
      elemento: "",
      efeito: "Entrar na conta",
      motivo: `${resumo}.`,
      valores: [],
      campos: [
        { chave: "usuario", numero: 1, rotulo: "E-mail" },
        { chave: "senha", numero: 2, rotulo: "Senha" },
      ],
      enviar: { numero: 3, rotulo: "Entrar" },
      vence: null,
      tem_imagem: false,
      sensivel: false,
      digital: true,
      resumo,
      ...d,
    } as unknown as Pedido["dados"],
  });
export const pedidosDeLogin = (): Pedido[] => [
  entrar("p-luz", "Entrar na conta de luz para ver o valor de dezembro", { do_cofre: [LUZ] }),
  entrar("p-portal", "Entrar no portal da faculdade para ver as notas", {
    dominio: "portal.exemplo.edu.br",
    do_cofre: [
      { ...LUZ, id: "portal", nome: "Portal da faculdade", usuario: "202412345", pasta: "Estudos" },
      { ...LUZ, id: "portal2", nome: "Portal da faculdade, Marina", usuario: "202298765", pasta: "Estudos" },
    ],
  }),
  entrar("p-recusou", "Entrar na conta de luz para ver o valor de dezembro", {
    do_cofre: [LUZ],
    recusado: { id: "luz", nome: "Conta de luz" },
  }),
  entrar("p-novo", "Entrar no site da internet de casa para baixar o boleto", {
    dominio: "internet.exemplo.com.br",
    do_cofre: [],
  }),
  entrar("p-golpe", "Entrar na conta de luz para ver o valor de dezembro", {
    dominio: "contadeluz-2via.exemplo.net",
    do_cofre: [],
    parece: {
      id: "luz",
      nome: "Conta de luz",
      site: "contadeluz.exemplo.com.br",
      aberta: "contadeluz-2via.exemplo.net",
    },
  }),
];

// --- na conversa --------------------------------------------------------------------------------------
export const cartoesDaConversa = (): Record<string, CartaoGuardado[]> => ({
  pedir: [
    {
      id: "q-pedir",
      resolvida: null,
      tipo: "cofre_pedir",
      item: "chave",
      nome: "a chave do clima",
      campo: "",
      pasta: "Chaves de programas",
      site: "",
    },
  ],
  escondido: [
    {
      id: "q-esc",
      resolvida: null,
      tipo: "escondido",
      parece: "uma chave",
      nome: "Token do GitHub",
      numero: false,
      pediu: false,
    },
  ],
  cpf: [{ id: "q-cpf", resolvida: null, tipo: "escondido", parece: "um CPF", nome: "CPF", numero: true, pediu: false }],
  guardou: [
    {
      id: "q-gua",
      resolvida: null,
      tipo: "cofre_guardou",
      item: "github",
      nome: "Token do GitHub",
      campo: "",
      pasta: "Chaves de programas",
    },
  ],
  nota: [
    {
      id: "q-nota",
      resolvida: null,
      tipo: "nota_sugerida",
      sugestao: "s1",
      nome: "Medidas da cozinha",
      linhas: [
        ["Bancada", "2,40 m por 60 cm"],
        ["Vão da geladeira", "78 cm de largura, 1,90 m de altura"],
        ["Pé-direito", "2,55 m"],
        ["Janela", "1,20 m por 1 m, a 1,10 m do chão"],
        ["Tomada do fogão", "a 45 cm do chão"],
      ],
    },
  ],
  dado: [
    {
      id: "q-dado",
      resolvida: null,
      tipo: "dado_guardado",
      dado: "placa",
      sobre: "Carro",
      nome: "Placa",
      valor: "ABC1D23",
    },
  ],
  trocar: [
    {
      id: "q-troca",
      resolvida: null,
      tipo: "dado_trocar",
      dado: "peso",
      sobre: "Thor",
      nome: "Peso",
      valor: "12,1 kg",
      antes: "11,4 kg",
      desde: "2026-12-15",
    },
  ],
  escrever: [
    {
      id: "q-escr",
      resolvida: null,
      tipo: "dado_escrever",
      sobre: "Casa",
      nome: "Modelo do filtro",
      conversa: { id: "c-casa", mensagem: 41, titulo: "Coisas da casa" },
    },
  ],
  mostrar: [
    {
      id: "q-most",
      resolvida: null,
      tipo: "cofre_mostrar",
      item: "plano",
      nome: "Plano de saúde",
      tipo_do_item: "dado",
      campo: "Carteirinha",
    },
  ],
  sabia: [
    {
      id: "q-gua2",
      resolvida: null,
      tipo: "cofre_guardou",
      item: "plano",
      nome: "Plano de saúde",
      campo: "Carteirinha",
      pasta: "",
    },
    { id: "q-sabia", resolvida: null, tipo: "ja_sabia", dia: "2026-12-12T12:00:00-03:00", n: 1 },
  ],
  venceu: [
    { id: "q-venc", resolvida: null, tipo: "cofre_trocar", pedido: "p-github", item: "clima", nome: "Chave do clima" },
  ],
});
const FALAS: Record<string, [string, string]> = {
  pedir: ["guarda a chave do clima no cofre", "Claro. Cole a chave aqui embaixo, assim ela não fica na conversa."],
  escondido: [
    "e o token do github é [REDIGIDO:github_token]",
    "Isso parece uma chave, então escondi da conversa e não guardei na memória. Quer que eu coloque no cofre?",
  ],
  cpf: ["meu cpf é [REDIGIDO:cpf]", "Isso parece um CPF, então escondi. Guardo no cofre, onde eu não leio?"],
  guardou: ["guarda", "Pronto."],
  nota: [
    "janela 1,20 por 1, a 1,10 do chão. a tomada fica a 45 do chão",
    "São medidas que precisam ser exatas, e eu poderia errar se fosse só de lembrança. Guardo numa nota?",
  ],
  dado: ["a placa do carro novo é ABC1D23", "Anotado."],
  trocar: ["o Thor pesou 12,1 kg hoje", "Nos seus dados está 11,4 kg, de 15 de dezembro. Troco?"],
  escrever: ["qual o modelo do filtro da água?", "Não tenho nos seus dados."],
  mostrar: ["qual é o número da minha carteirinha?", "Está no cofre, e eu não leio. Mostro só para você:"],
  sabia: ["guarda protegido: carteirinha do plano [REDIGIDO:cofre:escondido]", "Guardei."],
  venceu: [
    "vai chover no sábado?",
    "Não consegui ver a previsão: a chave do clima venceu ontem. Se você trocar, eu olho na hora.",
  ],
};
export function mensagensDe(quais: string[]): Mensagem[] {
  const cartoes = cartoesDaConversa();
  return quais.flatMap((q, n) => [
    { id: n * 2 + 1, papel: "felipe", texto: FALAS[q][0], em: em("10:00") },
    {
      id: n * 2 + 2,
      papel: "alice",
      texto: FALAS[q][1],
      em: em("10:01"),
      trilha: q === "dado" ? ["Consultou Carro, em Dados e notas"] : [],
      perguntas: cartoes[q],
    },
  ]) as unknown as Mensagem[];
}

export type OpcoesGuardados = {
  vazio?: boolean;
  semSugestoes?: boolean;
  falha?: boolean;
  semDigital?: boolean;
  pedidos?: Pedido[];
  /** #/c/guardados: uma conversa com estes cartões */
  conversa?: string[];
};

export function servidorDeGuardados(base: Buscar, o: OpcoesGuardados = {}) {
  let itens = o.vazio ? [] : itensDoCofre();
  let pastas = o.vazio ? [] : [CASA, ESTUDOS, CHAVES];
  let dados = o.vazio ? [] : dadosDoDesign();
  let sugestoes = o.vazio || o.semSugestoes ? [] : sugestoesDoDesign();
  let sugerir = true;
  const dispensadas = new Map<string, SugestaoGuardar>();
  const cartoes = new Map(
    Object.values(cartoesDaConversa())
      .flat()
      .map((c) => [c.id, c]),
  );
  const mandados: { metodo: string; caminho: string; corpo: unknown }[] = [];
  const abrir = (i: ItemCofre): ItemAberto => ({ ...i, acabaram: [], usos: [], abertas: [], ...abertos[i.id] });
  const achar = (id: string) => itens.find((i) => i.id === id) as ItemCofre;
  const mudar = (id: string, m: Partial<ItemCofre>) => {
    itens = itens.map((i) => (i.id === id ? { ...i, ...m } : i));
    return json(abrir(achar(id)));
  };
  const cofre = (): CofreInteiro => ({
    itens,
    pastas: pastas.map((p) => ({ ...p, n: itens.filter((i) => i.pasta?.id === p.id).length })),
    da_casa: o.vazio
      ? []
      : [
          {
            nome: "Busca na nuvem",
            serve: "Usada pela memória da Alice",
            quem: "Memória",
            criado_em: "2026-12-01T12:00:00-03:00",
          },
        ],
  });
  const tudo = (q: string): DadosENotas => {
    const bate = (t: string) => t.toLowerCase().includes(q.toLowerCase());
    const ficam = dados.filter((d) => bate(`${d.sobre} ${d.nome} ${d.valor}`));
    const notas = [
      {
        id: "regras",
        nome: REGRAS.nome,
        resumo: "Crítico dobra só os dados. Descanso curto leva 1 hora.",
        mudada_em: em("21:10", 1),
      },
      {
        id: "aquecedor",
        nome: "Como ligar o aquecedor",
        resumo: "Abrir o registro, esperar 10 segundos, girar até o meio.",
        mudada_em: "2026-12-15T12:00:00-03:00",
      },
    ];
    return {
      grupos: [...new Set(ficam.map((d) => d.sobre))].map((sobre) => ({
        sobre,
        itens: ficam.filter((d) => d.sobre === sobre),
      })),
      notas: o.vazio ? [] : notas.filter((n) => bate(`${n.nome} ${n.resumo}`)),
      sugestoes,
      sugerir,
      vazio: !!o.vazio && !dados.length,
    };
  };

  const buscar: Buscar = async (url, init = {}) => {
    const u = new URL(url, "http://127.0.0.1:8766");
    const c = u.pathname;
    const metodo = init.method ?? "GET";
    const corpo = init.body ? JSON.parse(String(init.body)) : {};
    if (metodo !== "GET") mandados.push({ metodo, caminho: c, corpo });
    if (o.falha && /^\/api\/(cofre|dados)$/.test(c))
      return json({ erro: "O chaveiro do seu computador não respondeu. Nada foi apagado." }, 503);

    const daVez = { id: "guardados", titulo: "Previsão do tempo", criada_em: em("9:50"), atualizada_em: em("10:01") };
    if (o.conversa && c === "/api/conversas/guardados/mensagens") return json(mensagensDe(o.conversa));
    if (o.conversa && c === "/api/conversas/guardados") return json(daVez);
    if (o.conversa && c === "/api/conversas" && metodo === "GET") return json([daVez]);
    if (o.pedidos && c === "/api/aprovacoes" && metodo === "GET")
      return json({ itens: o.pedidos, frentes: [], pendentes: o.pedidos.length, resolvidas_hoje: 0 });
    if (o.pedidos && c === "/api/aprovacoes/resumo")
      return json({ ativo: true, pendentes: o.pedidos.length, whatsapp: { configurado: false } });
    if (/^\/api\/aprovacoes\/[^/]+\/como-vai-chegar$/.test(c))
      return json({ texto: "Oi! Quero marcar o exame na sexta de manhã. A carteirinha é 0421 7788 1200." });
    if (/^\/api\/aprovacoes\/[^/]+\/liberar$/.test(c)) return json(o.pedidos?.[0] ?? {});

    if (c === "/api/cofre" && metodo === "GET") return json(cofre());
    if (c === "/api/cofre/avisos") return json(itens.filter((i) => i.situacao !== "ok"));
    if (c === "/api/cofre") {
      const { campos, pasta_id, ...r } = corpo;
      if (itens.some((i) => i.nome === r.nome))
        return json({ erro: `Já existe ${r.nome} no cofre.`, codigo: "ja_existe", id: "x" }, 409);
      const novo = item({
        ...r,
        id: `novo-${itens.length}`,
        campos: campos.map((x: { nome: string }) => x.nome),
        pasta: pastas.find((p) => p.id === pasta_id) ?? null,
      });
      itens = [...itens, novo];
      return json(abrir(novo), 201);
    }
    if (c === "/api/cofre/mover") {
      const para = pastas.find((p) => p.id === corpo.pasta_id) ?? null;
      itens = itens.map((i) => (corpo.ids.includes(i.id) ? { ...i, pasta: para } : i));
      return json({ movidos: corpo.ids.length });
    }
    const pa = /^\/api\/cofre\/pastas(?:\/(.+))?$/.exec(c);
    if (pa) {
      if (metodo === "DELETE") {
        pastas = pastas.filter((p) => p.id !== pa[1]);
        itens = itens.map((i) => (i.pasta?.id === pa[1] ? { ...i, pasta: null } : i));
        return json(null, 204);
      }
      if (pastas.some((p) => p.nome === corpo.nome && p.id !== pa[1]))
        return json({ erro: `Você já tem uma pasta ${corpo.nome}.`, codigo: "ja_existe" }, 409);
      const p = { id: pa[1] ?? "nova", nome: corpo.nome };
      pastas = pa[1] ? pastas.map((x) => (x.id === p.id ? p : x)) : [...pastas, p];
      return json({ ...p, n: 0 });
    }
    const lib = /^\/api\/cofre\/liberacoes\/(.+)$/.exec(c);
    if (lib) {
      const dono = itens.find((i) => i.quem.some((q) => q.id === lib[1])) as ItemCofre;
      return mudar(dono.id, { quem: dono.quem.filter((q) => q.id !== lib[1]) });
    }
    const it = /^\/api\/cofre\/itens\/([^/]+)(?:\/([a-z-]+))?$/.exec(c);
    if (it) {
      const i = achar(it[1]);
      if (!i) return json({ erro: "Isto não está mais guardado.", codigo: "inexistente" }, 404);
      if (it[2] === "mostrar" || it[2] === "deixar-ler") {
        if (o.semDigital && !corpo.mesmo_assim)
          return json({ erro: "Este computador não tem digital nem senha para eu pedir.", codigo: "sem_digital" }, 409);
        return json(it[2] === "mostrar" ? { valor: VALORES[corpo.campo ?? ""] } : { tipo: "dado", id: "d1" });
      }
      if (it[2] === "valor") {
        if (corpo.valor === "errada" && !corpo.mesmo_assim)
          return json(
            {
              erro: "O serviço do clima não aceitou esta chave. Confira se copiou inteira.",
              codigo: "nao_funcionou",
            },
            409,
          );
        return mudar(i.id, { situacao: "ok", dias: 90, vence_em: corpo.vence_em, ciclo: corpo.ciclo });
      }
      if (metodo === "DELETE") {
        itens = itens.filter((x) => x.id !== i.id);
        return json(null, 204);
      }
      if (metodo === "PATCH") {
        const { pasta_id, campos: _c, nota: _n, ...m } = corpo;
        return mudar(i.id, {
          ...m,
          ...(pasta_id !== undefined && { pasta: pastas.find((p) => p.id === pasta_id) ?? null }),
        });
      }
      return json(abrir(i));
    }

    if (c === "/api/dados" && metodo === "GET") return json(tudo(u.searchParams.get("q") ?? ""));
    if (c === "/api/dados") {
      for (const k of corpo.campos) {
        const ja = dados.find((d) => d.sobre === corpo.sobre && d.nome === k.nome);
        if (ja && !corpo.trocar && !corpo.com_numero)
          return json({ erro: `${ja.sobre} já tem uma ${ja.nome}: ${ja.valor}.`, codigo: "ja_tem", dado: ja }, 409);
        dados = [...dados, dado(`n${dados.length}`, corpo.sobre, k.nome, k.valor, AQUI)];
      }
      return json(corpo.quem === "eu" ? { item: "plano" } : {}, 201);
    }
    if (c === "/api/dados/grupo") return json({ ok: true });
    const d = /^\/api\/dados\/([^/]+)(\/proteger)?$/.exec(c);
    if (d) {
      if (d[2])
        return json(metodo === "GET" ? { mensagens: 1, titulo: "Lavagem do carro" } : { item: "plano", nome: "Carro" });
      dados = dados.filter((x) => x.id !== d[1]);
      return json(null, 204);
    }
    if (c === "/api/notas") return json(corpo.quem === "eu" ? { item: "portao" } : { id: "regras" }, 201);
    if (/^\/api\/notas\/[^/]+\/versoes\//.test(c))
      return json({ nome: REGRAS.nome, texto: "**Combate**\nCrítico dobra tudo.", em: "2026-11-08T12:00:00-03:00" });
    if (/^\/api\/notas\/[^/]+\/proteger$/.test(c)) return json({ item: "portao" });
    if (/^\/api\/notas\//.test(c)) return metodo === "DELETE" ? json(null, 204) : json({ ...REGRAS, ...corpo });
    if (c === "/api/sugestoes") {
      sugerir = corpo.ligado;
      if (!sugerir) sugestoes = [];
      return json({ sugerir });
    }
    const s = /^\/api\/sugestoes\/([^/]+)\/(guardar|dispensar|desfazer)$/.exec(c);
    if (s) {
      const v = sugestoes.find((x) => x.id === s[1]) ?? dispensadas.get(s[1]);
      if (v && s[2] === "desfazer") sugestoes = [...sugestoes, v];
      else if (v) {
        dispensadas.set(v.id, v);
        sugestoes = sugestoes.filter((x) => x.id !== v.id);
      }
      return json(s[2] === "guardar" ? { tipo: v?.tipo, id: "regras" } : v);
    }
    const g = /^\/api\/guardados\/([^/]+)\/([a-z_]+)$/.exec(c);
    if (g) {
      const antes = cartoes.get(g[1]) as CartaoGuardado;
      const fim: Record<string, string> = { guardar: "guardada", trocar: "trocado", nao: "nao", esquecer: "esquecida" };
      const novo = (
        (antes.tipo === "escondido" && g[2] === "cofre") || antes.tipo === "cofre_pedir"
          ? { ...cartoesDaConversa().guardou[0], id: antes.id }
          : g[2] === "corrigir"
            ? { ...antes, valor: corpo.valor }
            : { ...antes, resolvida: g[2] === "desfazer" ? null : (fim[g[2]] ?? g[2]), nota: "regras" }
      ) as CartaoGuardado;
      cartoes.set(novo.id, novo);
      return json({ cartao: novo, novos: [] });
    }
    return base(url, init);
  };
  return { buscar, mandados };
}
