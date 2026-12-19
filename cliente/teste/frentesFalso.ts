import type {
  CorFrente,
  Demanda,
  DetalheFrente,
  Frente,
  FrentesDaConversa,
  Relatorio,
  SugestaoFrente,
  Tarefa,
} from "../src/nucleo";

/**
 * As rotas /api/frentes de mentira, com os mesmos exemplos do design aprovado ("Alice: frentes").
 * Só entra no servidor falso quando o teste pede (`servidorFalso(dados, { frentes: dadosDeFrentes() })`):
 * sem isso /api/frentes dá 404 e o PC fica exatamente como o aprovado na etapa 2.
 */

const H = (hhmm: string, dia = "19") => `2026-12-${dia}T${hhmm}:00-03:00`;

type F = Omit<DetalheFrente, "contagens">;

function base(
  id: string,
  nome: string,
  inicial: string,
  cor: CorFrente,
  status: Frente["status"],
  resumo: string,
  atualizada: string,
  extra: Partial<F> = {},
): F {
  return {
    id,
    nome,
    inicial,
    cor,
    para_que_serve: "",
    status,
    resumo,
    resumo_em: atualizada,
    criada_em: "2026-12-01T09:00:00-03:00",
    atualizada_em: atualizada,
    pausada_em: null,
    finalizada_em: null,
    relatorio_final_id: null,
    desde_visita: { desde: atualizada, eventos: [] },
    demandas: [],
    concluidas: 0,
    relatorios: [],
    esperam_voce: [],
    chats: [],
    tarefas: [],
    segredos: [],
    memoria: { lembrancas: 0 },
    ...extra,
  };
}

function demanda(
  id: string,
  frente_id: string,
  texto: string,
  status: Demanda["status"],
  extra: Partial<Demanda> = {},
) {
  return {
    id,
    frente_id,
    texto,
    origem: "voce",
    status,
    prazo: "sem",
    avisar: true,
    motivo: "",
    opcoes: [],
    pergunta: null,
    progresso: "",
    criada_em: H("10:00"),
    iniciada_em: null,
    concluida_em: null,
    relatorio_id: null,
    ...extra,
  } satisfies Demanda;
}

function relatorio(id: string, frente_id: string, titulo: string, extra: Partial<Relatorio> = {}): Relatorio {
  return {
    id,
    frente_id,
    demanda_id: null,
    tipo: "demanda",
    titulo,
    conteudo: {},
    criado_em: H("10:40"),
    duracao_s: null,
    lido: true,
    arquivado: false,
    novo: false,
    ajuste: null,
    guardado_episodio: null,
    ...extra,
  };
}

function tarefa(id: string, frente_id: string, titulo: string, quando: string): Tarefa {
  return { id, frente_id, titulo, quando, status: "ativa", criada_em: H("09:00", "10") };
}

export type DadosFrentes = {
  frentes: F[];
  relatorios: Relatorio[];
  sugestoes: SugestaoFrente[];
  conversa: Record<string, FrentesDaConversa>;
};

export function dadosDeFrentes(): DadosFrentes {
  const presente = relatorio("r-presente", "f-natal", "Ideias de presente para o Pedro, até R$ 150", {
    demanda_id: "d-presente",
    lido: false,
    novo: true,
    duracao_s: 38 * 60,
    pedido: "Me dá umas ideias de presente para o Pedro, até R$ 150. Ele é o meu amigo secreto.",
    pedido_em: H("10:02"),
    demanda_status: "concluida",
    historico: [],
    frente: { id: "f-natal", nome: "Natal 2026", inicial: "N", cor: "laranja" },
    conteudo: {
      o_que_fiz:
        "achei três ideias que chegam até 23/12. A melhor aposta é um fone sem fio de R$ 139, porque o dele quebrou no começo do mês.",
      o_que_falta: "escolher uma ideia. Nada foi comprado.",
      itens: [
        {
          titulo: "Fone de ouvido sem fio",
          preco: "R$ 139",
          onde: "Loja online de eletrônicos, vista hoje 10:35. Entrega até 23/12.",
          nota: "O fone dele quebrou: [[ele contou no grupo em 02/12]]. É a ideia que ele mais deve usar.",
        },
        {
          titulo: "Livro de receitas de churrasco",
          preco: "R$ 89",
          onde: "Livraria online, vista hoje 10:37. Entrega até 22/12.",
          nota: "Ele faz churrasco quase todo domingo, pelas fotos no grupo Família Souza.",
        },
        {
          titulo: "Camiseta do time dele",
          preco: "R$ 149,90",
          onde: "Loja oficial do clube, vista hoje 10:38. Entrega até 23/12.",
          nota: "Cabe no limite, mas fica só R$ 0,10 abaixo dos R$ 150.",
        },
      ],
      itens_nota: "preços vistos hoje entre 10:35 e 10:38",
      como_chegou: [
        "Buscou na memória o que o Pedro gosta e o que ele já ganhou: 3 lembranças.",
        "Leu os trechos ligados desta frente nas conversas com o Pedro e no grupo Família Souza.",
        "Abriu 4 lojas no navegador, só para ler. Uma delas não entregava antes do Natal e saiu da lista.",
        "Comparou preço e prazo de entrega até 23/12.",
      ],
    },
  });
  const natal = base(
    "f-natal",
    "Natal 2026",
    "N",
    "laranja",
    "ativa",
    "O almoço é na casa da Marina, dia 24 às 12h, para 14 pessoas. Você leva o [[pavê de jabuticaba]], que ainda precisa da fruta. No amigo secreto você tirou o Pedro, e o presente ainda não foi comprado.",
    H("10:40"),
    {
      para_que_serve: "Almoço de Natal, amigo secreto e presentes da família.",
      desde_visita: {
        desde: H("22:10", "18"),
        eventos: [
          { texto: "A Marina confirmou 14 pessoas no almoço.", fonte: "WhatsApp", em: H("09:58") },
          { texto: "Ficou pronto o relatório com ideias de presente para o Pedro.", fonte: "", em: H("10:40") },
          { texto: "O Tio Jorge saiu do amigo secreto.", fonte: "Grupo Família Souza", em: H("08:30") },
        ],
      },
      demandas: [
        demanda("d-lista", "f-natal", "Ajustar a lista de compras para 14 pessoas", "proposta", {
          origem: "alice",
          motivo:
            "A lista de hoje cedo era para 8 pessoas. Quer que eu refaça para 14? Se sim, dobro a receita do pavê ou faço uma e meia?",
          opcoes: [
            { id: "0", rotulo: "Aprovar, dobrando" },
            { id: "1", rotulo: "Aprovar, uma e meia" },
          ],
        }),
        demanda("d-jabuticaba", "f-natal", "Comparar a jabuticaba congelada em 3 mercados", "em_andamento", {
          iniciada_em: H("10:31"),
          progresso: "Começou às 10:31.",
        }),
        demanda("d-presente", "f-natal", "Ideias de presente para o Pedro, até R$ 150", "concluida", {
          concluida_em: H("10:40"),
          relatorio_id: "r-presente",
        }),
      ],
      concluidas: 5,
      relatorios: [
        presente,
        relatorio("r-grupo", "f-natal", "Quem confirmou no grupo da família", {
          tipo: "tarefa",
          criado_em: H("19:00", "18"),
        }),
        relatorio("r-compras", "f-natal", "Montar a lista de compras do pavê", { criado_em: H("07:31") }),
        relatorio("r-receita", "f-natal", "Pavê: receita da sua mãe ou a da internet", {
          criado_em: "2026-12-15T18:00:00-03:00",
        }),
      ],
      esperam_voce: [
        { tipo: "proposta", titulo: "Ajustar a lista de compras para 14 pessoas", ref: "d-lista" },
        { tipo: "relatorio", titulo: "Ideias de presente para o Pedro, até R$ 150", ref: "r-presente" },
      ],
      chats: [
        { conversa_id: "c-natal", origem: "app", titulo: "Almoço de Natal e sobremesa", trechos: 8 },
        { conversa_id: "w-marina", origem: "whatsapp", titulo: "Marina", trechos: 6 },
        { conversa_id: "w-souza", origem: "whatsapp-grupo", titulo: "Família Souza", trechos: 11 },
        { conversa_id: "w-pedro", origem: "whatsapp", titulo: "Pedro", trechos: 2 },
      ],
      tarefas: [
        tarefa("t-grupo", "f-natal", "Conferir no grupo quem confirmou", "Todo dia às 19h, até 23/12"),
        tarefa("t-pave", "f-natal", "Lembrar de tirar o pavê do congelador", "23/12 às 20h"),
      ],
      memoria: { lembrancas: 142 },
    },
  );
  const thor = base(
    "f-thor",
    "Thor",
    "T",
    "verde",
    "ativa",
    "Retorno com o Dr. Paulo para remarcar. A vacina V10 vence em 10/01 e a ração acaba perto do dia 28.",
    H("09:12"),
    {
      demandas: [
        demanda("d-thor", "f-thor", "Remarcar o retorno com o Dr. Paulo", "pergunta", {
          pergunta: { texto: "Sábado de manhã ou segunda à tarde?", opcoes: ["Sábado 9h", "Segunda 15h"] },
        }),
      ],
      esperam_voce: [{ tipo: "pergunta", titulo: "Remarcar o retorno com o Dr. Paulo", ref: "d-thor" }],
      chats: [
        { conversa_id: "c-hoje", origem: "app", titulo: "Consulta do Thor", trechos: 3 },
        { conversa_id: "w-clinica", origem: "whatsapp", titulo: "Clínica do Dr. Paulo", trechos: 2 },
      ],
      tarefas: [tarefa("t-racao", "f-thor", "Comprar a ração", "27/12 às 9h")],
      memoria: { lembrancas: 37 },
    },
  );
  const rotina = base(
    "f-rotina",
    "Rotina",
    "R",
    "indigo",
    "ativa",
    "Conta de luz vence na segunda, 22/12. A encomenda da Bia já foi retirada; nada mais pendente na portaria.",
    H("22:05", "18"),
    {
      chats: [
        { conversa_id: "c-contas", origem: "app", titulo: "Contas de dezembro", trechos: 4 },
        { conversa_id: "w-portaria", origem: "whatsapp", titulo: "Portaria", trechos: 3 },
        { conversa_id: "c-natal", origem: "app", titulo: "Almoço de Natal e sobremesa", trechos: 1 },
      ],
      tarefas: [
        tarefa("t-luz", "f-rotina", "Pagar a conta de luz", "22/12 às 9h"),
        tarefa("t-lixo", "f-rotina", "Separar o reciclável", "Toda quinta às 20h"),
        tarefa("t-agua", "f-rotina", "Conferir a conta de água", "Todo dia 5"),
        tarefa("t-gas", "f-rotina", "Pedir o gás", "Todo dia 20"),
      ],
    },
  );
  const internet = base(
    "f-internet",
    "Troca da internet",
    "I",
    "rosa",
    "ativa",
    "Plano novo instalado no dia 16. Falta só cancelar o antigo: a Alice achou o protocolo e o prazo, 30/12.",
    "2026-12-17T18:00:00-03:00",
    {
      relatorios: [
        relatorio("r-protocolo", "f-internet", "Protocolo e prazo para cancelar o plano antigo", {
          lido: false,
          novo: true,
          criado_em: "2026-12-17T18:00:00-03:00",
        }),
      ],
      esperam_voce: [
        { tipo: "relatorio", titulo: "Protocolo e prazo para cancelar o plano antigo", ref: "r-protocolo" },
      ],
      chats: [{ conversa_id: "c-internet", origem: "app", titulo: "Plano de internet", trechos: 5 }],
      tarefas: [tarefa("t-cancelar", "f-internet", "Ligar para cancelar o plano antigo", "29/12 às 10h")],
      segredos: ["Login da operadora"],
    },
  );
  const varanda = base(
    "f-varanda",
    "Reforma da varanda",
    "V",
    "azul",
    "pausada",
    "Parada até março, por escolha sua. Dois orçamentos guardados; o do Seu Valdir é o mais barato.",
    "2026-12-05T10:00:00-03:00",
    {
      pausada_em: "2026-12-05T10:00:00-03:00",
      chats: [
        { conversa_id: "w-valdir", origem: "whatsapp", titulo: "Seu Valdir", trechos: 4 },
        { conversa_id: "c-varanda", origem: "app", titulo: "Orçamentos da varanda", trechos: 3 },
      ],
    },
  );
  const ir = base(
    "f-ir",
    "Imposto de renda 2026",
    "IR",
    "verde",
    "finalizada",
    "Declaração entregue em 28/05; restituição caiu em 12/07.",
    "2026-05-30T10:00:00-03:00",
    { finalizada_em: "2026-05-30T10:00:00-03:00", relatorio_final_id: "r-final-ir" },
  );
  const aniversario = base(
    "f-aniversario",
    "Aniversário da Marina",
    "A",
    "rosa",
    "finalizada",
    "Festa feita, presente dado; a lista de convidados ficou guardada.",
    "2026-09-14T10:00:00-03:00",
    { finalizada_em: "2026-09-14T10:00:00-03:00", relatorio_final_id: "r-final-aniv" },
  );
  return {
    frentes: [natal, thor, rotina, internet, varanda, ir, aniversario],
    relatorios: [presente],
    sugestoes: [
      {
        id: "s-carro",
        tipo: "criar_frente",
        titulo: "Criar a frente Carro",
        nome: "Carro",
        motivo:
          "Você falou da revisão e do orçamento com a Oficina do Rogério três vezes esta semana. Só esses trechos iriam para a frente nova.",
        para_que_serve: "Revisão dos 60 mil km com a Oficina do Rogério e o IPVA de janeiro.",
        trechos: [
          {
            episodio_id: "e-c1",
            chat: "Oficina do Rogério",
            origem: "whatsapp",
            quem: "Rogério",
            em: "2026-12-16T08:12:00-03:00",
            texto: "A revisão dos 60 mil fica R$ 780, já com as pastilhas.",
            marcado: true,
          },
          {
            episodio_id: "e-c2",
            chat: "Oficina do Rogério",
            origem: "whatsapp",
            quem: "Você",
            em: "2026-12-17T18:40:00-03:00",
            texto: "Pode ser sexta às 8h? Deixo a chave com você.",
            marcado: true,
          },
          {
            episodio_id: "e-c3",
            chat: "Oficina do Rogério",
            origem: "whatsapp",
            quem: "Rogério",
            em: "2026-12-18T09:03:00-03:00",
            texto: "Fechado, sexta 8h.",
            marcado: true,
          },
          {
            episodio_id: "e-c4",
            chat: "Contas de dezembro",
            origem: "app",
            quem: "Você",
            em: "2026-12-18T21:15:00-03:00",
            texto: "Quando vence o IPVA e quanto vai ser?",
            marcado: true,
          },
          {
            episodio_id: "e-c5",
            chat: "Família Souza",
            origem: "whatsapp-grupo",
            quem: "Tio Jorge",
            em: "2026-12-19T07:50:00-03:00",
            texto: "Alguém indica um mecânico bom aqui perto?",
            marcado: false,
            nota: "A Alice deixou desmarcado: parece ser sobre o carro do Tio Jorge.",
          },
        ],
        tarefa: { titulo: "Lembrar de pagar o IPVA em cota única.", quando: "12/01 às 9h" },
        status: "pendente",
        criada_em: "2026-12-18T20:30:00-03:00",
      },
    ],
    conversa: {},
  };
}

const CONTAR = (f: F): Frente["contagens"] => {
  const abertas = f.demandas.filter((d) => ["proposta", "na_fila", "em_andamento", "pergunta"].includes(d.status));
  const novos = f.relatorios.filter((r) => r.novo).length;
  return {
    demandas: abertas.length,
    propostas: abertas.filter((d) => d.status === "proposta").length,
    esperam_voce: f.esperam_voce.length,
    tarefas: f.tarefas.length,
    relatorios_novos: novos,
    relatorio_pronto: abertas.length === 0 && novos > 0,
    chats: f.chats.length,
  };
};

function publica(f: F): Frente {
  const {
    desde_visita: _d,
    demandas: _de,
    concluidas: _c,
    relatorios: _r,
    esperam_voce: _e,
    chats: _ch,
    tarefas: _t,
    segredos: _s,
    memoria: _m,
    ...resto
  } = f;
  return { ...resto, contagens: CONTAR(f) };
}

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });
const nada = () => new Response(null, { status: 204 });

/** Responde às rotas /api/frentes; devolve null para qualquer outra. */
export function rotasDeFrentes(d: DadosFrentes, agora: string) {
  const achar = (id: string) => d.frentes.find((f) => f.id === id);
  const todasDemandas = () => d.frentes.flatMap((f) => f.demandas);
  const todosRelatorios = () => [...d.relatorios, ...d.frentes.flatMap((f) => f.relatorios)];
  const detalhe = (f: F): DetalheFrente => ({ ...f, contagens: CONTAR(f) });

  return (metodo: string, caminho: string, busca: URLSearchParams, corpo: Record<string, unknown> | undefined) => {
    const m = (re: RegExp) => re.exec(caminho);
    if (caminho === "/api/frentes" && metodo === "GET")
      return json({
        frentes: d.frentes.map(publica),
        sugestoes: d.sugestoes.filter((s) => s.status === "pendente"),
        cores: ["laranja", "verde", "indigo", "azul", "rosa"],
      });
    if (caminho === "/api/frentes" && metodo === "POST") {
      const f = base(
        `f-${d.frentes.length + 1}`,
        String(corpo?.nome),
        String(corpo?.nome).charAt(0).toUpperCase(),
        (corpo?.cor as CorFrente) ?? "laranja",
        "ativa",
        "",
        agora,
        { para_que_serve: String(corpo?.para_que_serve ?? "") },
      );
      d.frentes.unshift(f);
      return json(publica(f), 201);
    }
    let r = m(/^\/api\/frentes\/conversa\/([^/]+)$/);
    if (r) return json(d.conversa[r[1]] ?? { alimenta: [], trechos: {}, demandas: {}, sugestoes: [] });

    r = m(/^\/api\/frentes\/demandas\/([^/]+)\/(aprovar|recusar|parar|responder)$/);
    if (r) {
      const dem = todasDemandas().find((x) => x.id === r?.[1]);
      if (!dem) return json({ detail: "não existe" }, 404);
      const acao = r[2];
      if (acao === "aprovar") {
        const op = dem.opcoes.find((o) => o.id === corpo?.opcao);
        dem.texto = String(corpo?.texto ?? dem.texto) + (op ? `\nEscolha do Felipe: ${op.rotulo}` : "");
        dem.status = "na_fila";
      } else if (acao === "recusar") dem.status = "recusada";
      else if (acao === "parar") dem.status = "parada";
      else {
        dem.status = "na_fila";
        dem.pergunta = null;
      }
      const f = achar(dem.frente_id);
      if (f) f.esperam_voce = f.esperam_voce.filter((e) => e.ref !== dem.id);
      return json(dem);
    }
    r = m(/^\/api\/frentes\/relatorios\/([^/]+)(?:\/(lido|arquivar|ajuste|guardar))?$/);
    if (r) {
      const rel = todosRelatorios().find((x) => x.id === r?.[1]);
      if (!rel) return json({ detail: "não existe" }, 404);
      const acao = r[2];
      if (!acao) return json(rel);
      if (acao === "lido" || acao === "arquivar") {
        rel.lido = true;
        rel.novo = false;
        if (acao === "arquivar") rel.arquivado = true;
        for (const f of d.frentes) {
          f.esperam_voce = f.esperam_voce.filter((e) => e.ref !== rel.id);
          for (const x of f.relatorios) if (x.id === rel.id) Object.assign(x, { lido: true, novo: false });
        }
        return json(rel);
      }
      if (acao === "guardar") {
        rel.guardado_episodio = "ep-guardado";
        return json(rel);
      }
      const dem = todasDemandas().find((x) => x.id === rel.demanda_id);
      if (dem) dem.status = "na_fila";
      return json(dem);
    }
    r = m(/^\/api\/frentes\/sugestoes\/([^/]+)(?:\/(aceitar|recusar|adiar))?$/);
    if (r) {
      const s = d.sugestoes.find((x) => x.id === r?.[1]);
      if (!s) return json({ detail: "não existe" }, 404);
      if (!r[2]) return json(s);
      if (r[2] === "aceitar") {
        s.status = "aceita";
        const f = base(
          "f-carro",
          String(corpo?.nome ?? s.nome),
          "C",
          (corpo?.cor as CorFrente) ?? "azul",
          "ativa",
          "",
          agora,
          {
            para_que_serve: String(corpo?.para_que_serve ?? s.para_que_serve),
          },
        );
        d.frentes.unshift(f);
        return json(publica(f));
      }
      s.status = r[2] === "recusar" ? "recusada" : "adiada";
      return nada();
    }
    r = m(/^\/api\/frentes\/tarefas\/([^/]+)$/);
    if (r && metodo === "DELETE") {
      for (const f of d.frentes) f.tarefas = f.tarefas.filter((t) => t.id !== r?.[1]);
      return nada();
    }
    r = m(/^\/api\/frentes\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?$/);
    if (!r) return null;
    const f = achar(r[1]);
    if (!f) return json({ detail: "não existe" }, 404);
    const sub = r[2];
    if (!sub && metodo === "GET") return json(detalhe(f));
    if (!sub && metodo === "PATCH") {
      Object.assign(f, corpo);
      return json(publica(f));
    }
    if (sub === "visita") {
      f.desde_visita = { desde: agora, eventos: [] };
      return nada();
    }
    if (sub === "situacao") {
      const st = corpo?.status as Frente["status"];
      if (st === "pausada" && f.status !== "ativa")
        return json({ detail: "só uma frente ativa pode ser pausada" }, 409);
      f.status = st;
      f.pausada_em = st === "pausada" ? agora : null;
      f.finalizada_em = null;
      return json(publica(f));
    }
    if (sub === "finalizacao")
      return json({
        frente: publica(f),
        relatorio_final: {
          ...relatorio("r-final", f.id, `Relatório final: ${f.nome}`, { tipo: "final" }),
          conteudo: {
            aconteceu:
              "você trocou para o plano de 500 mega em 10/12, por R$ 99,90 ao mês. A instalação foi em 16/12 e a velocidade conferiu no teste do dia seguinte.",
            lembrar:
              "a fidelidade do plano novo vai até [[dezembro de 2027]], e o protocolo da instalação está guardado na memória.",
            aberto: "cancelar o plano antigo até 30/12.",
          },
        },
        tarefas: f.tarefas,
        chats: f.chats.length,
        segredos: f.segredos,
      });
    if (sub === "relatorio-final") return json(relatorio("r-final", f.id, "Relatório final", { tipo: "final" }));
    if (sub === "finalizar") {
      if (f.tarefas.some((t) => !(corpo?.destinos as Record<string, string>)?.[t.id]))
        return json({ detail: "escolha o que fazer com cada tarefa agendada antes de finalizar" }, 409);
      f.status = "finalizada";
      f.finalizada_em = agora;
      f.tarefas = [];
      f.segredos = [];
      return json(publica(f));
    }
    if (sub === "demandas" && metodo === "GET")
      return json(
        busca.get("concluidas")
          ? f.demandas.filter((x) => x.status === "concluida")
          : f.demandas.filter((x) => x.status !== "concluida"),
      );
    if (sub === "demandas" && metodo === "POST") {
      if (f.status !== "ativa") return json({ detail: "frente pausada ou finalizada não recebe demandas novas" }, 409);
      const nova = demanda(`d-${todasDemandas().length + 1}`, f.id, String(corpo?.texto), "na_fila", {
        prazo: String(corpo?.prazo ?? "sem"),
        avisar: Boolean(corpo?.avisar),
        criada_em: agora,
      });
      f.demandas.unshift(nova);
      return json(nova, 201);
    }
    if (sub === "relatorios") return json(f.relatorios.filter((x) => x.arquivado === Boolean(busca.get("arquivados"))));
    if (sub === "tarefas" && metodo === "POST") {
      const t = tarefa(`t-${f.tarefas.length + 10}`, f.id, String(corpo?.titulo), String(corpo?.quando));
      f.tarefas.push(t);
      return json(t, 201);
    }
    if (sub === "chats" && metodo === "POST") return json({ trechos: 1 }, 201);
    if (sub === "chats" && metodo === "DELETE") {
      f.chats = f.chats.filter((c) => c.conversa_id !== r?.[3]);
      return nada();
    }
    if (sub === "memoria")
      return json([
        { episodio_id: "ep-pave", texto: "Eu faço o pavê de jabuticaba.", ocorreu_em: "2026-12-14T10:00:00-03:00" },
      ]);
    if (sub === "trechos") {
      const cid = metodo === "DELETE" ? String(busca.get("conversa_id")) : String(corpo?.conversa_id);
      return json(d.conversa[cid] ?? { alimenta: [], trechos: {}, demandas: {}, sugestoes: [] });
    }
    return json({ detail: "não existe" }, 404);
  };
}
