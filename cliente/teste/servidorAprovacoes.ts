/**
 * A alice-api de mentira com a fila de aprovação e o WhatsApp (etapa 5), em memória, com os exemplos do design
 * aprovado. As regras de verdade (assinatura, validade, ciclo de vida) são testadas em Python
 * (tests/test_aprovacoes.py); aqui só importa que as telas mostrem e mandem as coisas certas.
 */
import type { ConversaZap, Pedido, ResumoWhatsApp } from "../src/nucleo";
import { servidorFalso } from "./servidorFalso";

const json = (d: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

const base: Omit<Pedido, "id" | "estado" | "aba"> = {
  tipo: "mensagem",
  criado_em: "2026-12-19T21:14:00-03:00",
  atualizado_em: "2026-12-19T21:14:00-03:00",
  resolvido_em: null,
  origem: "alice",
  por_que: "",
  conversa_origem: null,
  conversa_origem_titulo: null,
  destino: "Marina",
  conversa_ext: "marina",
  trecho: "m1",
  responde: { nome: "Marina", em: "2026-12-19T21:10:00-03:00", texto: "E aí, consegue levar a sobremesa no dia 24?" },
  base_em: "2026-12-19T21:10:00-03:00",
  texto_alice: "Oi, Marina! Consigo sim: levo o [[pavê de jabuticaba]]. Precisa de mais alguma coisa?",
  texto: "Oi, Marina! Consigo sim: levo o [[pavê de jabuticaba]]. Precisa de mais alguma coisa?",
  editado: false,
  versoes: 1,
  lembrancas: [
    {
      episodio_id: "ep-pave",
      texto: "Vou levar o pavê de jabuticaba no almoço de Natal.",
      ocorreu_em: "2026-12-14T10:00:00-03:00",
      fonte: "Você contou na conversa Almoço de Natal",
    },
  ],
  dados: null,
  desatualizado: null,
  aprovado_em: null,
  aprovado_onde: null,
  aparelho: null,
  confirmado_com: null,
  expira_em: null,
  vence_em: "2026-12-20T21:14:00-03:00",
  motivo: null,
  nota: null,
  falha: null,
  entrega: null,
  frentes: [{ id: "natal", nome: "Natal 2026" }],
};

export function pedidosIniciais(): Pedido[] {
  return [
    { ...base, id: "p-marina", estado: "pendente", aba: "pendentes" },
    {
      ...base,
      id: "p-bia",
      estado: "pendente",
      aba: "pendentes",
      destino: "Bia",
      conversa_ext: "bia",
      trecho: "b1",
      criado_em: "2026-12-19T20:41:00-03:00",
      atualizado_em: "2026-12-19T20:58:00-03:00",
      responde: null,
      texto: "Pode deixar, Bia: amanhã cedo eu pego a sua encomenda na portaria.",
      texto_alice: "Pode deixar, Bia: amanhã cedo eu pego a sua encomenda na portaria.",
      lembrancas: [],
      desatualizado: { nome: "Bia", em: "2026-12-19T20:58:00-03:00", texto: "Ah, esquece, já peguei!" },
      frentes: [{ id: "rotina", nome: "Rotina" }],
    },
    {
      ...base,
      id: "p-carro",
      tipo: "frente",
      estado: "pendente",
      aba: "pendentes",
      destino: "",
      conversa_ext: null,
      trecho: null,
      responde: null,
      texto: "Carro",
      texto_alice: "Carro",
      lembrancas: [],
      criado_em: "2026-12-19T20:30:00-03:00",
      atualizado_em: "2026-12-19T20:30:00-03:00",
      dados: { nome: "Carro", resumo: "Criar a frente Carro e ligar a ela os trechos sobre revisão e orçamento." },
      frentes: [],
    },
    {
      ...base,
      id: "p-rogerio",
      estado: "falhou",
      aba: "aprovadas",
      destino: "Oficina do Rogério",
      conversa_ext: "rogerio",
      texto: "Pode ser sexta às 8h, Rogério. Levo o carro e deixo a chave com você.",
      texto_alice: "Pode ser sexta às 8h, Rogério. Levo o carro e deixo a chave com você.",
      aprovado_em: "2026-12-19T03:50:00-03:00",
      aprovado_onde: "pc",
      atualizado_em: "2026-12-19T03:52:00-03:00",
      expira_em: "2026-12-19T04:22:00-03:00",
      falha: "o WhatsApp estava parado",
      frentes: [],
    },
    {
      ...base,
      id: "p-bia-ok",
      estado: "enviada",
      aba: "aprovadas",
      destino: "Bia",
      texto_alice: "Oi, Bia! Posso sim, deixa o pacote comigo que eu entrego amanhã.",
      texto: "Oi, Bia! Claro, deixa o pacote comigo que eu entrego hoje à noite.",
      editado: true,
      entrega: "lida",
      aprovado_onde: "pc",
      resolvido_em: "2026-12-18T18:03:00-03:00",
      atualizado_em: "2026-12-18T18:03:00-03:00",
    },
    {
      ...base,
      id: "p-pedro",
      estado: "cancelada",
      aba: "recusadas",
      destino: "Pedro",
      conversa_ext: "pedro",
      texto: "Fechado, Pedro! Te encontro às 19h na frente do cinema.",
      texto_alice: "Fechado, Pedro! Te encontro às 19h na frente do cinema.",
      aprovado_em: "2026-12-19T20:46:00-03:00",
      resolvido_em: "2026-12-19T20:47:00-03:00",
      atualizado_em: "2026-12-19T20:47:00-03:00",
      desatualizado: { nome: "Pedro", em: "2026-12-19T20:47:00-03:00", texto: "Mudou, pode ser às 20h?" },
      frentes: [],
    },
  ];
}

export function conversasIniciais(): ConversaZap[] {
  const c = (o: Partial<ConversaZap> & { id: string; nome: string }): ConversaZap => ({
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
  return [
    c({
      id: "marina",
      nome: "Marina",
      memoria: true,
      guardadas: 412,
      frentes: [
        { id: "natal", nome: "Natal 2026", trechos: 31 },
        { id: "rotina", nome: "Rotina", trechos: 4 },
      ],
    }),
    c({ id: "pedro", nome: "Pedro", nova: true }),
    c({
      id: "condo",
      nome: "Condomínio Jardim",
      grupo: true,
      participantes: 214,
      grande: true,
      sugerir: false,
    }),
  ];
}

/** Convites da Agenda como no design: um novo (Rogério), um com choque (Natal) e um que não saiu. */
export function convitesDeExemplo(): Pedido[] {
  const convite = (id: string, dados: Record<string, unknown>, o: Partial<Pedido> = {}): Pedido => ({
    ...base,
    id,
    tipo: "convite",
    estado: "pendente",
    aba: "pendentes",
    destino: "",
    conversa_ext: null,
    trecho: null,
    responde: null,
    base_em: null,
    texto_alice: "",
    texto: "",
    lembrancas: [],
    criado_em: "2026-12-19T10:41:00-03:00",
    atualizado_em: "2026-12-19T10:41:00-03:00",
    vence_em: "2026-12-20T10:41:00-03:00",
    conversa_origem: "c-carro",
    conversa_origem_titulo: "Revisão do carro",
    frentes: [{ id: "carro", nome: "Carro" }],
    dados: {
      pedido_conector: `pc-${id}`,
      conector: "google-agenda",
      evento_id: `ev-${id}`,
      link: "https://calendar.google.com/event?eid=abc",
      dia_inteiro: false,
      choque: [],
      ...dados,
    },
    ...o,
  });
  return [
    convite("cv-corsa", {
      titulo: "Revisão do Corsa",
      inicio: "2026-12-27T09:00:00-03:00",
      fim: "2026-12-27T10:00:00-03:00",
      local: "Oficina do Rogério",
      pessoas: [{ nome: "Rogério", email: "rogerio@oficina.example" }],
    }),
    convite(
      "cv-natal",
      {
        titulo: "Almoço de Natal",
        inicio: "2026-12-24T12:00:00-03:00",
        fim: "2026-12-24T15:00:00-03:00",
        local: "Casa da Marina",
        pessoas: [
          { nome: "Marina", email: "marina@exemplo.com" },
          { nome: "Bia", email: "bia@exemplo.com" },
          { nome: "Pedro", email: "pedro@exemplo.com" },
        ],
        choque: [{ titulo: "Dentista", inicio: "2026-12-24T11:30:00-03:00", fim: "2026-12-24T12:30:00-03:00" }],
      },
      { frentes: [{ id: "natal", nome: "Natal 2026" }], conversa_origem_titulo: "Almoço de Natal" },
    ),
    convite(
      "cv-semrede",
      {
        titulo: "Churrasco",
        inicio: "2026-12-28T13:00:00-03:00",
        fim: "2026-12-28T18:00:00-03:00",
        local: "Casa do Pedro",
        pessoas: [{ nome: "Pedro", email: "pedro@exemplo.com" }],
        erro: "sem_conexao",
      },
      { falha: "o PC não conseguiu falar com o Google", atualizado_em: "2026-12-19T10:44:00-03:00" },
    ),
    convite(
      "cv-acesso",
      {
        titulo: "Reunião do condomínio",
        inicio: "2026-12-22T19:00:00-03:00",
        fim: "2026-12-22T20:00:00-03:00",
        local: "Salão de festas",
        pessoas: [{ nome: "", email: "sindico@exemplo.com" }],
        erro: "precisa_conectar_de_novo",
      },
      { falha: "o Google não aceita mais o acesso" },
    ),
  ];
}

export function servidorComFila(opcoes: { conexao?: ResumoWhatsApp["conexao"]; pedidos?: () => Pedido[] } = {}) {
  const resto = servidorFalso();
  const iniciais = opcoes.pedidos ?? pedidosIniciais;
  let pedidos = iniciais();
  let conversas = conversasIniciais();
  const zap: ResumoWhatsApp = {
    configurado: true,
    conexao: opcoes.conexao ?? "conectado",
    pausado: false,
    desde: "2026-12-19T04:10:00-03:00",
    numero_final: "47",
    aparelho: "Alice · PC de casa",
    motivo: opcoes.conexao === "parado" ? "a fila de mensagens no PC não respondeu" : null,
    tentativas: opcoes.conexao === "parado" ? 3 : 0,
    pecas: [{ nome: "Conexão com o WhatsApp", estado: "No ar", tom: "ok", detalhe: "há 17 h, sem queda" }],
    hoje: { recebidas: 248, guardadas: 17, descartadas: 231, enviadas: 3 },
    esperando: [],
    atividade: [{ em: "2026-12-19T03:52:00-03:00", texto: "Desconectado pelo WhatsApp." }],
    conversas: 3,
    ligadas: 1,
    vinculo: null,
  };
  const pedidosFeitos: { metodo: string; caminho: string; corpo: unknown; cabecalhos: unknown }[] = [];

  const buscar = async (url: string, init: RequestInit = {}) => {
    const metodo = init.method ?? "GET";
    const u = new URL(url, "http://127.0.0.1:8766");
    const caminho = u.pathname;
    const corpo = init.body ? JSON.parse(String(init.body)) : undefined;
    if (caminho.startsWith("/api/aprovacoes") || caminho.startsWith("/api/whatsapp"))
      pedidosFeitos.push({ metodo, caminho, corpo, cabecalhos: init.headers });
    const mudar = (id: string, o: Partial<Pedido>) => {
      const p = pedidos.find((x) => x.id === id);
      if (!p) return json({ detail: "pedido não existe" }, 404);
      Object.assign(p, o);
      return json(p);
    };

    if (caminho === "/api/aprovacoes/resumo")
      return json({
        ativo: true,
        pendentes: pedidos.filter((p) => p.aba === "pendentes").length,
        whatsapp: { configurado: true, conexao: zap.conexao, pausado: zap.pausado },
      });
    if (caminho === "/api/aprovacoes") {
      const aba = u.searchParams.get("aba") ?? "pendentes";
      return json({
        itens: pedidos.filter((p) => p.aba === aba),
        frentes: [
          { id: "natal", nome: "Natal 2026", estado: "ativa" },
          { id: "rotina", nome: "Rotina", estado: "ativa" },
        ],
        pendentes: pedidos.filter((p) => p.aba === "pendentes").length,
        resolvidas_hoje: 6,
      });
    }
    const acao = /^\/api\/aprovacoes\/([^/]+)(?:\/([a-z-]+))?$/.exec(caminho);
    if (acao) {
      const [, id, oque] = acao;
      if (!oque && metodo === "GET") {
        const p = pedidos.find((x) => x.id === id);
        if (!p) return json({ detail: "pedido não existe" }, 404);
        return json({
          pedido: p,
          conversa: conversas.find((c) => c.id === p.conversa_ext) ?? null,
          mensagens: [
            {
              id: "m0",
              autor: "Marina",
              de_mim: false,
              texto: "Vou fazer o peru e a farofa",
              em: "2026-12-19T21:08:00-03:00",
            },
            {
              id: "m1",
              autor: "Marina",
              de_mim: false,
              texto: p.responde?.texto ?? "oi",
              em: "2026-12-19T21:10:00-03:00",
            },
          ],
        });
      }
      const atual = pedidos.find((x) => x.id === id);
      if (oque === "aprovar" && atual?.tipo === "convite")
        return mudar(id, {
          estado: "feita",
          aba: "aprovadas",
          falha: null,
          aprovado_onde: corpo?.confirmado_com ? "celular" : "pc",
          confirmado_com: corpo?.confirmado_com ?? null,
          resolvido_em: "2026-12-19T10:44:00-03:00",
          dados: {
            ...atual.dados,
            erro: undefined,
            enviados: ((atual.dados?.pessoas ?? []) as { email: string }[]).map((x) => x.email),
            ja_estavam: [],
          },
        });
      if (oque === "tirar")
        return mudar(id, {
          estado: "cancelada",
          aba: "recusadas",
          nota: "O evento foi apagado da sua agenda antes do seu sim.",
          resolvido_em: "2026-12-19T15:10:00-03:00",
        });
      if (oque === "aprovar")
        return mudar(id, {
          estado: "enviada",
          aba: "aprovadas",
          texto: corpo?.texto ?? pedidos.find((x) => x.id === id)?.texto,
          editado: !!corpo?.texto,
          entrega: "enviada",
          aprovado_onde: "pc",
          resolvido_em: "2026-12-19T21:16:00-03:00",
        });
      if (oque === "recusar")
        return mudar(id, {
          estado: "recusada",
          aba: "recusadas",
          motivo: corpo?.motivo || null,
          resolvido_em: "2026-12-19T21:20:00-03:00",
        });
      if (oque === "reabrir") return mudar(id, { estado: "pendente", aba: "pendentes", motivo: null, nota: null });
      if (oque === "tentar") return mudar(id, { estado: "enviada", entrega: "enviada", falha: null });
      if (oque === "cancelar")
        return mudar(id, {
          estado: "recusada",
          aba: "recusadas",
          nota: "Você cancelou o envio antes de a mensagem sair.",
        });
      if (oque === "outra-versao")
        return mudar(id, {
          estado: "pendente",
          aba: "pendentes",
          desatualizado: null,
          texto: "Ah, que bom, Bia! Qualquer coisa me avisa.",
          versoes: 2,
        });
      if (oque === "frentes") {
        const nomes: Record<string, string> = { natal: "Natal 2026", rotina: "Rotina" };
        const fr = (corpo.frentes as string[]).map((f) => ({ id: f, nome: nomes[f] ?? f }));
        if (corpo.nova) fr.push({ id: "nova", nome: corpo.nova });
        return mudar(id, { frentes: fr });
      }
      if (!oque && metodo === "PATCH") return mudar(id, { texto: corpo.nome ?? corpo.texto, editado: true });
    }
    if (caminho === "/api/whatsapp") return json(zap);
    if (caminho === "/api/whatsapp/pausar") {
      zap.pausado = corpo.pausar;
      return json(zap);
    }
    if (caminho === "/api/whatsapp/vincular") {
      zap.vinculo = {
        modo: corpo.modo,
        qr_modulos: corpo.modo === "qr" ? ["000", "010", "000"] : null,
        codigo: corpo.modo === "codigo" ? "K7QM-2XRP" : null,
        expira_em: new Date(Date.now() + 18000).toISOString(),
      };
      return json(zap);
    }
    if (caminho === "/api/whatsapp/religar") return json(zap);
    if (caminho === "/api/whatsapp/conversas") return json(conversas);
    const conv = /^\/api\/whatsapp\/conversas\/([^/]+)(\/memoria)?$/.exec(caminho);
    if (conv && metodo === "PATCH") {
      conversas = conversas.map((c) => (c.id === conv[1] ? { ...c, ...corpo, nova: false } : c));
      return json(conversas.find((c) => c.id === conv[1]));
    }
    if (conv && metodo === "DELETE") {
      const c = conversas.find((x) => x.id === conv[1]);
      const n = c?.guardadas ?? 0;
      conversas = conversas.map((x) => (x.id === conv[1] ? { ...x, guardadas: 0 } : x));
      return json({ esquecidas: n });
    }
    if (caminho === "/api/celulares") return json({ registrado: false });
    return resto(url, init);
  };
  return {
    buscar,
    pedidosFeitos,
    get pedidos() {
      return pedidos;
    },
    reiniciar() {
      pedidos = iniciais();
      conversas = conversasIniciais();
    },
  };
}
