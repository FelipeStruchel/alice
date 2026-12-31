// A alice-api de mentira dos testes (com os exemplos do design), num estado do WhatsApp escolhido pela URL:
// ?estado=conectado|pausado|parado|vincular|desvinculado|sem-whatsapp
import type {
  Conector,
  ConversaZap,
  PainelMexer,
  Pedido,
  QuedaConector,
  ResumoNavegador,
  ResumoWhatsApp,
} from "../../../src/nucleo";
import { DISCOS, em, pedidosFeitos, servidorDeFerramentas } from "../../../teste/ferramentasFalso";
import { pedidosDeLogin, pedidosDeSegredo, servidorDeGuardados } from "../../../teste/guardadosFalso";
import { cartao, daqui, lembrete, servidorDeLembretes } from "../../../teste/lembretesFalso";
import { inteiroLigado, pastaMexer, pedidoDaTarefa, pedidosDoMexer, servidorDoMexer } from "../../../teste/mexerFalso";
import { servidorDoSabe } from "../../../teste/sabeFalso";
import { servidorComFila } from "../../../teste/servidorAprovacoes";
import { pedidosDoNavegador } from "../../../teste/servidorNavegador";
import { visualFalso } from "../../../teste/visualFalso";
import { conversasDaVitrine } from "./conversas";

// Um QR de enfeite (25 × 25, com os três quadrados de canto), no lugar do 3 × 3 dos testes.
function qrDeEnfeite(): string[] {
  const n = 25;
  const canto = (x: number, y: number) => {
    const m = Math.max(Math.abs(x - 3), Math.abs(y - 3));
    return m === 3 || m <= 1;
  };
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => {
      if (x < 8 && y < 8) return canto(x, y) && x < 7 && y < 7 ? "1" : "0";
      if (x >= n - 8 && y < 8) return canto(x - (n - 7), y) && x >= n - 7 && y < 7 ? "1" : "0";
      if (x < 8 && y >= n - 8) return canto(x, y - (n - 7)) && x < 7 && y >= n - 7 ? "1" : "0";
      return (x * 7 + y * 13 + x * y) % 5 < 2 ? "1" : "0";
    }).join(""),
  );
}

// Os pedidos e a conversa do design aprovado (Alice: etapa 5) que os testes não usam: a Agenda e o Thor na fila,
// a conversa inteira com a Marina e as duas lembranças do rascunho. Assim a foto compara com o design item a item.
function comODoDesign(pedidos: Pedido[]) {
  const marina = pedidos.find((p) => p.id === "p-marina");
  if (!marina) return;
  marina.lembrancas = [
    ...(marina.lembrancas ?? []),
    {
      episodio_id: "ep-almoco",
      texto: "Almoço no dia 24, na casa da Marina",
      ocorreu_em: "2026-12-12T10:00:00-03:00",
      fonte: "Frente Natal 2026",
    },
  ];
  const agenda: Pedido = {
    ...marina,
    id: "p-agenda",
    tipo: "ferramenta",
    destino: "",
    conversa_ext: null,
    trecho: null,
    responde: null,
    lembrancas: [],
    criado_em: "2026-12-19T19:55:00-03:00",
    atualizado_em: "2026-12-19T19:55:00-03:00",
    texto: "Criar o evento Almoço de Natal, dia 24, das 12h às 15h, na casa da Marina.",
    texto_alice: "Criar o evento Almoço de Natal, dia 24, das 12h às 15h, na casa da Marina.",
    dados: {
      ferramenta: "Agenda",
      resumo: "Criar o evento **Almoço de Natal**, dia 24, das 12h às 15h, na casa da Marina.",
    },
  };
  const thor: Pedido = {
    ...marina,
    id: "p-thor",
    origem: "pedido",
    conversa_origem: "c-thor",
    conversa_origem_titulo: "Consulta do Thor",
    destino: "Clínica Vet. Dr. Paulo",
    conversa_ext: "clinica",
    trecho: null,
    responde: null,
    lembrancas: [],
    criado_em: "2026-12-19T18:40:00-03:00",
    atualizado_em: "2026-12-19T18:40:00-03:00",
    texto:
      "Boa tarde, Dr. Paulo. Gostaria de remarcar a consulta do Thor para a semana que vem, de manhã. Tem horário?",
    texto_alice:
      "Boa tarde, Dr. Paulo. Gostaria de remarcar a consulta do Thor para a semana que vem, de manhã. Tem horário?",
    frentes: [{ id: "thor", nome: "Thor" }],
  };
  pedidos.splice(1, 0, agenda, thor);
  // Aprovadas e Recusadas com os mesmos itens do design (cada estado aparece uma vez).
  const feito = (o: Partial<Pedido> & { id: string }): Pedido => ({
    ...marina,
    responde: null,
    lembrancas: [],
    trecho: null,
    frentes: [],
    ...o,
  });
  pedidos.push(
    feito({
      id: "p-marina-ok",
      estado: "enviada",
      aba: "aprovadas",
      entrega: "entregue",
      aprovado_onde: "celular",
      confirmado_com: "digital",
      aparelho: "Celular",
      resolvido_em: "2026-12-19T21:16:00-03:00",
      atualizado_em: "2026-12-19T21:16:00-03:00",
      frentes: [{ id: "natal", nome: "Natal 2026" }],
    }),
    feito({
      id: "p-revisao",
      tipo: "ferramenta",
      estado: "feita",
      aba: "aprovadas",
      destino: "",
      aprovado_onde: "pc",
      resolvido_em: "2026-12-18T10:31:00-03:00",
      atualizado_em: "2026-12-18T10:31:00-03:00",
      dados: { ferramenta: "Agenda", resumo: "Evento **Revisão do carro** criado para sexta, 8h às 10h." },
    }),
    feito({
      id: "p-marina-11h",
      estado: "recusada",
      aba: "recusadas",
      texto: "Vou chegar às 11h, tudo bem?",
      texto_alice: "Vou chegar às 11h, tudo bem?",
      motivo: "o almoço é às 12h.",
      resolvido_em: "2026-12-19T18:20:00-03:00",
      atualizado_em: "2026-12-19T18:20:00-03:00",
      frentes: [{ id: "natal", nome: "Natal 2026" }],
    }),
    feito({
      id: "p-rogerio-orc",
      estado: "descartada",
      aba: "recusadas",
      destino: "Oficina do Rogério",
      texto: "Bom dia, Rogério! Pode fazer o orçamento da revisão, por favor?",
      texto_alice: "Bom dia, Rogério! Pode fazer o orçamento da revisão, por favor?",
      nota: "Você respondeu direto pelo WhatsApp antes de aprovar, então a Alice tirou o rascunho da fila.",
      resolvido_em: "2026-12-19T09:12:00-03:00",
      atualizado_em: "2026-12-19T09:12:00-03:00",
    }),
    feito({
      id: "p-carla",
      estado: "vencida",
      aba: "recusadas",
      destino: "Carla",
      texto: "Oi, Carla! Obrigado pelo convite, vou sim.",
      texto_alice: "Oi, Carla! Obrigado pelo convite, vou sim.",
      nota: "Ficou 24 horas sem resposta e venceu. Nada foi enviado.",
      resolvido_em: "2026-12-18T22:00:00-03:00",
      atualizado_em: "2026-12-18T22:00:00-03:00",
      frentes: [{ id: "rotina", nome: "Rotina" }],
    }),
    feito({
      id: "p-segredo",
      tipo: "segredo",
      estado: "recusada",
      aba: "recusadas",
      destino: "",
      resolvido_em: "2026-12-18T20:05:00-03:00",
      atualizado_em: "2026-12-18T20:05:00-03:00",
      dados: { quem: "Navegador", resumo: "Queria usar o segredo **conta-da-loja** para entrar no site da loja." },
    }),
  );
  const carro = pedidos.find((p) => p.id === "p-carro");
  if (carro)
    carro.dados = {
      nome: "Carro",
      resumo:
        "Criar a frente **Carro** e ligar a ela os trechos sobre revisão e orçamento da conversa com a " +
        "**Oficina do Rogério**. Foram três vezes esta semana; o resto da conversa fica onde está.",
    };
}

const MENSAGENS_DA_MARINA = [
  {
    id: "m-2",
    autor: "Marina",
    de_mim: false,
    texto: "Fechamos então aqui em casa no dia 24, umas 12h",
    em: "2026-12-19T20:52:00-03:00",
  },
  { id: "m-1", autor: "Você", de_mim: true, texto: "Perfeito! Levo o quê?", em: "2026-12-19T20:55:00-03:00" },
  { id: "m0", autor: "Marina", de_mim: false, texto: "Vou fazer o peru e a farofa", em: "2026-12-19T21:08:00-03:00" },
  {
    id: "m1",
    autor: "Marina",
    de_mim: false,
    texto: "E aí, consegue levar a sobremesa no dia 24?",
    em: "2026-12-19T21:10:00-03:00",
  },
];

const CONVERSAS_DO_DESIGN = [
  {
    id: "c-natal",
    titulo: "Almoço de Natal e sobremesa",
    criada_em: "2026-12-19T19:30:00-03:00",
    atualizada_em: "2026-12-19T19:50:00-03:00",
  },
  {
    id: "c-thor",
    titulo: "Consulta do Thor",
    criada_em: "2026-12-19T18:30:00-03:00",
    atualizada_em: "2026-12-19T18:40:00-03:00",
  },
];

// As conversas do design (Conversas do WhatsApp): quatro ligadas, uma nova, dois grupos e uma antiga.
const conversa = (o: Partial<ConversaZap> & { id: string; nome: string }): ConversaZap => ({
  grupo: false,
  participantes: 2,
  ultima_em: "2026-12-19T21:10:00-03:00",
  memoria: false,
  sugerir: true,
  retencao_dias: 365,
  nova: false,
  grande: false,
  guardadas: 0,
  frentes: [],
  ...o,
});
const CONVERSAS_ZAP_DO_DESIGN: ConversaZap[] = [
  conversa({
    id: "marina",
    nome: "Marina",
    memoria: true,
    guardadas: 412,
    frentes: [
      { id: "natal", nome: "Natal 2026", trechos: 31 },
      { id: "rotina", nome: "Rotina", trechos: 4 },
    ],
  }),
  conversa({
    id: "clinica",
    nome: "Clínica Vet. Dr. Paulo",
    ultima_em: "2026-12-19T18:32:00-03:00",
    memoria: true,
    guardadas: 38,
    frentes: [{ id: "thor", nome: "Thor", trechos: 6 }],
  }),
  conversa({
    id: "bia",
    nome: "Bia",
    ultima_em: "2026-12-19T20:58:00-03:00",
    memoria: true,
    guardadas: 57,
    frentes: [
      { id: "rotina", nome: "Rotina", trechos: 9 },
      { id: "natal", nome: "Natal 2026", trechos: 2 },
    ],
  }),
  conversa({
    id: "rogerio",
    nome: "Oficina do Rogério",
    ultima_em: "2026-12-19T09:05:00-03:00",
    memoria: true,
    guardadas: 12,
  }),
  conversa({ id: "pedro", nome: "Pedro", ultima_em: "2026-12-19T19:40:00-03:00", nova: true }),
  conversa({
    id: "familia",
    nome: "Família Souza",
    grupo: true,
    participantes: 9,
    ultima_em: "2026-12-19T21:02:00-03:00",
    sugerir: false,
  }),
  conversa({
    id: "condo",
    nome: "Condomínio Jardim",
    grupo: true,
    participantes: 214,
    grande: true,
    ultima_em: "2026-12-19T21:19:00-03:00",
    sugerir: false,
  }),
  conversa({ id: "carla", nome: "Carla", ultima_em: "2026-12-18T19:00:00-03:00" }),
];

// ?avisos=lista: os lembretes do design ("Alice: lembretes e Avisos"); ?avisos=vazio: nenhum ainda.
const FRENTE = (id: string, nome: string, cor: string) =>
  ({ id, nome, inicial: nome[0], cor, status: "ativa" }) as NonNullable<ReturnType<typeof lembrete>["frente"]>;
const LEMBRETES_DO_DESIGN = () => {
  const dia = 24 * 60;
  return [
    lembrete({ id: "l1", titulo: "Separar os documentos do carro", em: daqui(-dia) }),
    lembrete({
      id: "l2",
      titulo: "Mandar a foto do medidor para o síndico",
      em: daqui(-20),
      frente: FRENTE("casa", "Casa", "menta"),
      conversa: { id: "c-natal", titulo: "Conversa com o síndico" },
    }),
    lembrete({ id: "l3", titulo: "Pagar o boleto da internet", em: daqui(dia) }),
    lembrete({
      id: "l4",
      titulo: "Levar o Thor para a vacina",
      em: daqui(3 * dia),
      frente: FRENTE("thor", "Thor", "pessego"),
    }),
    lembrete({
      id: "l5",
      titulo: "Pôr o lixo reciclável para fora",
      em: daqui(6 * dia),
      repete: true,
      repete_texto: "Toda segunda",
      frente: FRENTE("casa", "Casa", "menta"),
    }),
  ];
};
const CONVERSA_COM_CARTOES = () => [
  { id: 1, papel: "felipe", texto: "me lembra amanhã às 9 de pagar o boleto", em: daqui(-5) },
  {
    id: 2,
    papel: "alice",
    texto: "Deixei o lembrete pronto. Ele só vale depois que você criar.",
    em: daqui(-4),
    lembrancas: [],
    cartoes: [
      cartao(),
      cartao({
        id: "c2",
        situacao: "criado",
        partes: ["", "Lembrete criado", " para amanhã, às 9:00: pagar o boleto da internet."],
        lembrete: "l3",
      }),
      cartao({ id: "c3", situacao: "recusado", frase: "Lembrete mantido: pagar o boleto da internet.", tipo: "mudar" }),
    ],
  },
];

const resposta = (d: unknown) => new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });

export const servidorDaUrl = () => {
  const q = new URLSearchParams(location.search);
  const s = servidorPara(q.get("estado") ?? "conectado", {
    nav: q.get("nav"),
    agenda: q.get("agenda"),
    avisos: q.get("avisos"),
    sabe: q.get("sabe"),
  });
  // ?fer=pedidos|feitas|vazio|falha|fora: as telas de ferramentas (o portão de mentira dos testes)
  const fer = q.get("fer");
  // ?fer=cofre|cofre-vazio|cofre-falha|cofre-sem-digital|segredos|logins|conversa:nota,dado: o cofre e os dados
  if (fer && /^(cofre|segredos|logins|conversa)/.test(fer)) return guardadosDaVitrine(fer, s);
  // ?fer=mexer|mexer-inteiro|mexer-novo|mexer-…|mexer:plano,comando: o Mexer no PC e os cartões dele (#/c/mexer)
  if (fer?.startsWith("mexer")) return mexerDaVitrine(fer, s);
  if (fer) return ferramentasDaVitrine(fer, s);
  // ?visual=1 põe na lista uma conversa por quadro das respostas visuais (#/c/q-1, #/c/q-13)
  if (q.has("visual")) return visualFalso(s);
  const conversas = q.get("conversas");
  return conversas ? conversasDaVitrine(conversas, s) : s;
};

/** ?nav= mostra a linha do Navegador em Conectores num estado (pronto, pedido, pedidos, extensao, parado, desligado). */
function navegadorDaVitrine(nav: string | null): ResumoNavegador {
  if (!nav) return { instalado: false };
  return {
    instalado: true,
    online: nav !== "desligado",
    parado: nav === "parado",
    modo: nav === "extensao" ? "extensao" : "cdp",
    conexao: { estado: nav === "extensao" ? "conectando" : "conectado" },
    config: {
      modo: nav === "extensao" ? "extensao" : "cdp",
      sites: {
        "github.com": "confirmar",
        "wikipedia.org": "livre",
        "mercadolivre.com.br": "livre",
        "g1.globo.com": "livre",
        "amazon.com.br": "livre",
        "google.com": "livre",
        "youtube.com": "livre",
      },
      sempreBloqueados: 22,
      extensao: { perfil: "Default", cor: "purple", comToken: false },
    },
  };
}

/** ?sabe=lista|vazio|erro|palavras|parte: "O que a Alice sabe" com os exemplos dos quadros, num estado. */
function sabeDaVitrine(estado: string) {
  return servidorDoSabe({
    itens: estado === "vazio" ? [] : undefined,
    vazias: estado === "vazio" ? [] : undefined,
    soPalavras: estado === "palavras",
    pausado: estado === "pausado",
    parecidas: { encanador: ["patas-3", "ana"], "dentista~*": ["patas-2"] },
    falhas: {
      lista: estado === "erro",
      busca: estado === "busca",
      abrir: estado === "naoabre",
      corrigir: estado === "naosalva",
      esquecer: estado === "parte" ? ["encanador"] : [],
    },
  });
}

export function servidorPara(
  estado: string,
  o: { nav?: string | null; agenda?: string | null; avisos?: string | null; sabe?: string | null } = {},
) {
  const conexao = (
    estado === "pausado" || estado === "sem-whatsapp" ? "conectado" : estado
  ) as ResumoWhatsApp["conexao"];
  const s = servidorComFila({ conexao });
  comODoDesign(s.pedidos);
  const avisos = servidorDeLembretes(o.avisos === "lista" ? LEMBRETES_DO_DESIGN() : []);
  const sabe = o.sabe ? sabeDaVitrine(o.sabe) : null;
  return async (url: string, init?: RequestInit): Promise<Response> => {
    const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
    const metodo = init?.method ?? "GET";
    if (sabe && /^\/api\/(sabe|entendi|conversas\/c-trazer)\b/.test(caminho)) return sabe.buscar(url, init);
    if (caminho.startsWith("/api/lembretes")) return avisos.buscar(url, init);
    if (caminho === "/api/conversas/c-natal/mensagens" && o.avisos) return resposta(CONVERSA_COM_CARTOES());
    // A barra lateral do design tem Frentes (a lista em si não é fotografada aqui) e as conversas do exemplo.
    if (caminho === "/api/frentes") return resposta({ frentes: [], sugestoes: [], cores: [] });
    if (caminho === "/api/conversas" && metodo === "GET") return resposta(CONVERSAS_DO_DESIGN);
    // Um conector instalado (o Google Agenda da main); ?agenda= muda a situação dele na lista de Conectores.
    if (caminho === "/api/conectores")
      return resposta([
        {
          nome: "google-agenda",
          titulo: "Google Agenda",
          situacao: o.agenda ?? "conectado",
          conta: o.agenda === "desconectado" ? "" : "felipe@exemplo.com",
          motivo: "",
        },
      ]);
    if (caminho === "/api/navegador" && metodo === "GET") return resposta(navegadorDaVitrine(o.nav ?? null));
    if (caminho === "/api/navegador/retomar") return resposta(navegadorDaVitrine("pronto"));
    if (caminho === "/api/aprovacoes" && (o.nav === "pedido" || o.nav === "pedidos")) {
      const d = await (await s.buscar(url, init)).json();
      const nav = pedidosDoNavegador().filter((p) => p.aba === "pendentes");
      d.itens = [...(o.nav === "pedido" ? nav.slice(1, 2) : nav.slice(0, 2)), ...d.itens];
      return resposta(d);
    }
    const r = await s.buscar(url, init);
    if (caminho === "/api/aprovacoes/p-marina" && metodo === "GET") {
      const d = await r.json();
      d.mensagens = MENSAGENS_DA_MARINA;
      return resposta(d);
    }
    if (caminho === "/api/whatsapp/conversas" && metodo === "GET") return resposta(CONVERSAS_ZAP_DO_DESIGN);
    if (caminho === "/api/whatsapp" && estado === "parado") {
      // O caso do design: parou às 03:52, três tentativas, um envio aprovado segurado.
      const d = await r.json();
      Object.assign(d, {
        desde: "2026-12-19T03:52:00-03:00",
        conversas: 8,
        ligadas: 4,
        esperando: [
          {
            id: "p-rogerio",
            destino: "Oficina do Rogério",
            expira_em: "2026-12-19T04:22:00-03:00",
            estado: "falhou",
          },
        ],
        pecas: [
          { nome: "Conexão com o WhatsApp", estado: "Parada", tom: "bad", detalhe: "desde 03:52, 3 tentativas" },
          {
            nome: "Fila de entrada",
            estado: "Sem resposta",
            tom: "bad",
            detalhe: "a fila de mensagens do PC não respondeu",
          },
          { nome: "Fila de envio", estado: "Segurando", tom: "warn", detalhe: "1 envio esperando" },
        ],
        atividade: [
          { em: "2026-12-19T03:54:00-03:00", texto: "Terceira tentativa de religar falhou. Avisei no celular." },
          { em: "2026-12-19T03:52:00-03:00", texto: "A conexão parou: a fila de mensagens não respondeu." },
          { em: "2026-12-19T03:50:00-03:00", texto: "Você aprovou o envio para a Oficina do Rogério." },
        ],
      });
      return resposta(d);
    }
    if (caminho === "/api/whatsapp" && estado === "conectado") {
      // As peças que o núcleo informa (ver alice/whatsapp.py), como no design. Áudios ainda não existe.
      const d = await r.json();
      Object.assign(d, { conversas: 8, ligadas: 4 });
      d.pecas = [
        ...d.pecas,
        { nome: "Fila de entrada", estado: "Em dia", tom: "ok", detalhe: "0 esperando" },
        { nome: "Fila de envio", estado: "Em dia", tom: "ok", detalhe: "0 esperando, só aceita envio assinado" },
      ];
      return resposta(d);
    }
    if (caminho === "/api/whatsapp/vincular" || (caminho === "/api/whatsapp" && estado === "vincular")) {
      const d = await r.json();
      if (d.vinculo?.qr_modulos) d.vinculo.qr_modulos = qrDeEnfeite();
      // Como no design: o código vale 3 minutos e o envio para a Oficina do Rogério espera a volta.
      if (d.vinculo) d.vinculo.expira_em = new Date(Date.now() + 180000).toISOString();
      if (estado === "vincular")
        Object.assign(d, {
          desde: "2026-12-19T03:52:00-03:00",
          esperando: [
            {
              id: "p-rogerio",
              destino: "Oficina do Rogério",
              expira_em: "2026-12-19T04:22:00-03:00",
              estado: "falhou",
            },
          ],
        });
      return resposta(d);
    }
    if (estado !== "pausado" && estado !== "sem-whatsapp") return r;
    if (caminho !== "/api/whatsapp" && caminho !== "/api/aprovacoes/resumo") return r;
    const d = await r.json();
    const zap = caminho === "/api/whatsapp" ? d : d.whatsapp;
    if (estado === "pausado") zap.pausado = true;
    else Object.assign(zap, { configurado: false, conexao: "desvinculado" });
    return new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
  };
}

function guardadosDaVitrine(estado: string, base: (url: string, init?: RequestInit) => Promise<Response>) {
  const sabe = sabeDaVitrine("lista");
  const comSabe = (url: string, init?: RequestInit) =>
    (/^[^?]*\/api\/sabe\b/.test(url) ? sabe.buscar : base)(url, init);
  return servidorDeGuardados(comSabe, {
    vazio: estado === "cofre-vazio",
    falha: estado === "cofre-falha",
    semDigital: estado === "cofre-sem-digital",
    semSugestoes: estado === "cofre-sem-sugestoes",
    pedidos: estado === "segredos" ? pedidosDeSegredo() : estado === "logins" ? pedidosDeLogin() : undefined,
    conversa: estado.startsWith("conversa:") ? estado.slice(9).split(",") : undefined,
  }).buscar;
}

/** O Mexer no PC com os exemplos dos quadros, num estado. */
function mexerDaVitrine(estado: string, base: (url: string, init?: RequestInit) => Promise<Response>) {
  const fora = { ligado: false, prazo: null, desde: null, ate: null };
  const problemas = (["desligado", "sumiu", "mac"] as const).map((problema, i) =>
    pastaMexer({
      id: problema,
      nome: ["Fotos do HD", "RPG", "Documentos"][i],
      trilha: ["E: › Fotos do HD", "Documentos › RPG", "Documentos"][i],
      problema,
    }),
  );
  const painel: Record<string, Partial<PainelMexer>> = {
    "mexer-inteiro": inteiroLigado(),
    "mexer-rodando": { ...inteiroLigado(), rodando: "x" },
    "mexer-novo": { ligado: false, pastas: [], ultimas: [] },
    "mexer-desligado": { ligado: false },
    "mexer-sem-pastas": { pastas: [], ultimas: [] },
    "mexer-problemas": { pastas: problemas },
    "mexer-sozinho": { inteiro: { ...fora, desligou_sozinho: { em: em("0:00"), prazo: "dia" } } },
  };
  const GRANDE = "C:\\Users\\marina";
  return servidorDoMexer(base, {
    painel: new URLSearchParams(location.search).has("inteiro") ? inteiroLigado() : painel[estado],
    pedidos: estado === "mexer-aprovar" ? [...pedidosDoMexer().slice(0, 6), pedidoDaTarefa()] : undefined,
    conversa: estado.startsWith("mexer:") ? estado.slice(6).split(",") : undefined,
    semDigital: estado === "mexer-sem-digital",
    faltam: {
      "D:\\Fotos 2024":
        estado === "mexer-falta" ? "Fotos 2024 está num disco desligado. Ligue o disco e tente de novo." : "",
    },
    olhar: {
      [GRANDE]: { nome: "Seu usuário inteiro", onde: "C: › Usuários › marina", arquivos: 214_000, grande: true },
      "C:\\Windows": { codigo: "sistema", erro: "Esta pasta é do sistema.", nome: "Windows", onde: "C: › Windows" },
      "C:\\Users\\marina\\Documents\\RPG": { onde: "Documentos › RPG" },
    },
  }).buscar;
}

/** As telas de ferramentas com os exemplos dos quadros, num estado. */
function ferramentasDaVitrine(estado: string, base: (url: string, init?: RequestInit) => Promise<Response>) {
  const queda = (x: Partial<QuedaConector>): QuedaConector => ({
    desligado: false,
    vezes: 2,
    de: 3,
    desde: em("9:12"),
    ultima: em("9:40"),
    motivo: "",
    ...x,
  });
  const conector = (nome: string, titulo: string, o: object) =>
    ({ nome, titulo, situacao: "conectado", conta: "", motivo: "", queda: null, ...o }) as unknown as Conector;
  const { marca: _, ...discos } = DISCOS;
  return servidorDeFerramentas(base, {
    pedidos: estado === "feitas" ? pedidosFeitos() : estado === "nada" ? [] : undefined,
    regras: estado === "vazio" ? [] : undefined,
    acoes: estado === "vazio" ? [] : undefined,
    semHistorico: estado === "falha",
    erroAoOlhar:
      estado === "sem-manifesto"
        ? { codigo: "sem_manifesto", erro: "", detalhe: "", pasta: "discos-mcp" }
        : estado === "com-erro"
          ? {
              codigo: "erro",
              erro: "Ele não diz qual é o programa que liga. Quem fez precisa corrigir.",
              detalhe: "server.json",
              pasta: "discos-mcp",
            }
          : undefined,
    conectores: [
      conector("google-agenda", "Google Agenda", {}),
      ...(estado === "quedas"
        ? [
            conector("clima", "Clima", { queda: queda({}) }),
            conector("github", "GitHub", { queda: queda({ desligado: true, vezes: 3 }) }),
          ]
        : []),
      conector("gmail", "Gmail", { situacao: "desconectado" }),
    ],
    deFora: estado === "mudou" ? [{ ...discos, conferido_em: em("9:00", 1), mudou: true, queda: null }] : [],
  }).buscar;
}
