/**
 * Frentes no PC: revisar a sugestão de frente nova, criar uma frente em branco, finalizar uma frente e as partes
 * de frentes na conversa. As telas são montadas direto (as rotas são ligadas pela casca); o servidor é o falso,
 * com os exemplos do design.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useConversas } from "../../src/comum/useConversas";
import { ApiAlice, type FrentesDaConversa, transporteLocal } from "../../src/nucleo";
import { ProvedorDeArquivos } from "../../src/pc/arquivos/contexto";
import { ProvedorDeConversas } from "../../src/pc/conversas/contexto";
import { ProvedorDeDialogo } from "../../src/pc/dialogo";
import { TelaFinalizar } from "../../src/pc/frentes/TelaFinalizar";
import { TelaSugestao } from "../../src/pc/frentes/TelaSugestao";
import { TelaConversa } from "../../src/pc/TelaConversa";
import { type DadosFrentes, dadosDeFrentes } from "../frentesFalso";
import { AGORA, type Dados, dadosIniciais, servidorFalso } from "../servidorFalso";

type Pedido = { metodo: string; caminho: string; corpo: unknown };

/** Servidor falso que anota cada pedido; `antes` responde primeiro quando quer. */
function servidor(
  opcoes: { frentes?: DadosFrentes | null; dados?: Dados } = {},
  antes?: (p: Pedido) => Response | null,
) {
  const dados = opcoes.dados ?? dadosIniciais();
  const frentes = opcoes.frentes === undefined ? dadosDeFrentes() : opcoes.frentes;
  const base = servidorFalso(dados, frentes ? { frentes } : {});
  const pedidos: Pedido[] = [];
  const buscar = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url, "http://127.0.0.1:8766");
    const p = {
      metodo: init.method ?? "GET",
      caminho: u.pathname + u.search,
      corpo: init.body ? JSON.parse(String(init.body)) : undefined,
    };
    pedidos.push(p);
    return antes?.(p) ?? base(url, init);
  };
  return { api: new ApiAlice(transporteLocal("", buscar)), pedidos, dados, frentes };
}

const anunciar = vi.fn();
const assentar = () => new Promise((ok) => setTimeout(ok, 30));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AGORA) });
  history.replaceState(null, "", "/#/");
  anunciar.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  document.head.querySelector('link[data-estilo="frentes-revisar"]')?.remove();
});

describe("revisar a sugestão de frente", () => {
  it("mostra os trechos por chat, com o incerto desmarcado, e conta os marcados", async () => {
    const s = servidor();
    render(<TelaSugestao api={s.api} anunciar={anunciar} id="s-carro" />);
    expect(await screen.findByRole("heading", { name: "Criar a frente Carro" })).toBeInTheDocument();
    expect(document.head.querySelector('link[href="frentes-revisar.css"]')).not.toBeNull();
    expect(screen.getByText("Na fila de aprovação desde ontem 20:30")).toBeInTheDocument();
    expect(screen.getByLabelText("Nome")).toHaveValue("Carro");
    expect(screen.getByLabelText("Para que serve")).toHaveValue(
      "Revisão dos 60 mil km com a Oficina do Rogério e o IPVA de janeiro.",
    );
    // a cor livre entre as frentes ativas (azul) já vem escolhida, com a inicial em cada bolinha
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Cor azul" })).toHaveAttribute("aria-pressed", "true"),
    );
    expect(screen.getByRole("button", { name: "Cor lilás" })).toHaveTextContent("C");

    expect(screen.getByText("4 de 5 marcados")).toBeInTheDocument();
    expect(screen.getByText("Oficina do Rogério")).toBeInTheDocument();
    expect(screen.getByText("Grupo do WhatsApp")).toBeInTheDocument();
    expect(screen.getByText("16/12 08:12 · Rogério")).toBeInTheDocument();
    const incerto = screen.getByRole("checkbox", { name: /mecânico bom/ });
    expect(incerto).not.toBeChecked();
    expect(screen.getByText("A Alice deixou desmarcado: parece ser sobre o carro do Tio Jorge.")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Lembrar de pagar o IPVA/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Criar a frente com 4 trechos e 1 tarefa" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: /R\$ 780/ }));
    expect(screen.getByText("3 de 5 marcados")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /Lembrar de pagar o IPVA/ }));
    expect(screen.getByRole("button", { name: "Criar a frente com 3 trechos" })).toBeInTheDocument();
  });

  it("criar envia só os marcados, o nome e a cor escolhidos, e abre a frente nova", async () => {
    const s = servidor();
    render(<TelaSugestao api={s.api} anunciar={anunciar} id="s-carro" />);
    await screen.findByText("4 de 5 marcados");
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Carro e IPVA" } });
    fireEvent.click(screen.getByRole("button", { name: "Cor verde" }));
    expect(screen.getByRole("button", { name: "Cor verde" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("checkbox", { name: /Fechado, sexta 8h/ }));
    fireEvent.click(screen.getByRole("button", { name: "Criar a frente com 3 trechos e 1 tarefa" }));
    await waitFor(() => expect(location.hash).toBe("#/frentes/f-carro"));
    const p = s.pedidos.find((x) => x.caminho === "/api/frentes/sugestoes/s-carro/aceitar");
    expect(p?.corpo).toEqual({
      nome: "Carro e IPVA",
      cor: "verde",
      para_que_serve: "Revisão dos 60 mil km com a Oficina do Rogério e o IPVA de janeiro.",
      trechos: ["e-c1", "e-c2", "e-c4"],
      com_tarefa: true,
    });
    expect(anunciar).toHaveBeenCalledWith("Frente Carro e IPVA criada.");
  });

  it("recusar com “não sugerir de novo” avisa a Alice e volta para a lista", async () => {
    const s = servidor();
    render(<TelaSugestao api={s.api} anunciar={anunciar} id="s-carro" />);
    await screen.findByText("4 de 5 marcados");
    fireEvent.click(screen.getByRole("checkbox", { name: "Ao recusar, não sugerir de novo para este assunto" }));
    fireEvent.click(screen.getByRole("button", { name: "Recusar" }));
    await waitFor(() => expect(location.hash).toBe("#/frentes"));
    const p = s.pedidos.find((x) => x.caminho === "/api/frentes/sugestoes/s-carro/recusar");
    expect(p?.corpo).toEqual({ nao_sugerir: true });
  });

  it("nova frente: a mesma tela em branco, sem trechos, cria pela API", async () => {
    const s = servidor();
    render(<TelaSugestao api={s.api} anunciar={anunciar} id={null} />);
    expect(screen.getByRole("heading", { name: "Nova frente" })).toBeInTheDocument();
    expect(screen.getByLabelText("Nome")).toHaveValue("");
    expect(screen.getByLabelText("Para que serve")).toHaveValue("");
    expect(screen.queryByText("Trechos que entram")).toBeNull();
    expect(screen.queryByText("Tarefa agendada que vem junto")).toBeNull();
    expect(screen.queryByRole("button", { name: "Recusar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Criar a frente" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Dê um nome à frente.");
    expect(s.pedidos.some((x) => x.metodo === "POST")).toBe(false);

    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Viagem" } });
    fireEvent.change(screen.getByLabelText("Para que serve"), { target: { value: "Férias de janeiro." } });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Cor azul" })).toHaveAttribute("aria-pressed", "true"),
    );
    expect(screen.getByRole("button", { name: "Cor azul" })).toHaveTextContent("V");
    fireEvent.click(screen.getByRole("button", { name: "Criar a frente" }));
    await waitFor(() => expect(location.hash).toBe("#/frentes/f-8"));
    const p = s.pedidos.find((x) => x.metodo === "POST" && x.caminho === "/api/frentes");
    expect(p?.corpo).toEqual({ nome: "Viagem", cor: "azul", para_que_serve: "Férias de janeiro." });
  });
});

describe("finalizar uma frente", () => {
  it("mostra o relatório final, exige o destino da tarefa e finaliza", async () => {
    const s = servidor();
    render(<TelaFinalizar api={s.api} anunciar={anunciar} id="f-internet" />);
    expect(await screen.findByRole("heading", { name: "Finalizar Troca da internet" })).toBeInTheDocument();
    expect(screen.getByText("O que aconteceu:")).toBeInTheDocument();
    expect(screen.getByText("dezembro de 2027")).toHaveClass("mem");
    expect(screen.getByText("Uma tarefa agendada ainda está de pé:")).toBeInTheDocument();
    expect(screen.getByText("O chat ligado continua normal. Só deixa de alimentar esta frente.")).toBeInTheDocument();
    expect(screen.getByText("Login da operadora")).toBeInTheDocument();
    expect(await screen.findByRole("radio", { name: "Mover para a frente Rotina" })).not.toBeChecked();
    expect(screen.queryByRole("radio", { name: "Mover para a frente Troca da internet" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Mover para a frente Reforma da varanda" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Finalizar com este relatório" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Escolha o que fazer com cada tarefa agendada antes de finalizar.",
    );
    expect(s.pedidos.some((x) => x.caminho.endsWith("/finalizar"))).toBe(false);

    fireEvent.click(screen.getByRole("radio", { name: "Mover para a frente Rotina" }));
    fireEvent.click(screen.getByRole("button", { name: "Finalizar com este relatório" }));
    await waitFor(() => expect(location.hash).toBe("#/frentes/f-internet"));
    const p = s.pedidos.find((x) => x.caminho === "/api/frentes/f-internet/finalizar");
    expect(p?.corpo).toEqual({
      relatorio: {
        aconteceu:
          "você trocou para o plano de 500 mega em 10/12, por R$ 99,90 ao mês. A instalação foi em 16/12 e a velocidade conferiu no teste do dia seguinte.",
        lembrar:
          "a fidelidade do plano novo vai até [[dezembro de 2027]], e o protocolo da instalação está guardado na memória.",
        aberto: "cancelar o plano antigo até 30/12.",
      },
      destinos: { "t-cancelar": "f-rotina" },
    });
  });

  it("editar muda o relatório que vai junto; cancelar a tarefa também serve de destino", async () => {
    const s = servidor();
    render(<TelaFinalizar api={s.api} anunciar={anunciar} id="f-internet" />);
    await screen.findByText("O que aconteceu:");
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    fireEvent.change(screen.getByLabelText("O que ficou em aberto"), { target: { value: "nada." } });
    fireEvent.click(screen.getByRole("button", { name: "Pronto" }));
    expect(screen.getByText("nada.")).toBeInTheDocument();
    await waitFor(() =>
      expect(s.pedidos.some((x) => x.metodo === "PUT" && x.caminho === "/api/frentes/f-internet/relatorio-final")).toBe(
        true,
      ),
    );
    fireEvent.click(await screen.findByRole("radio", { name: "Cancelar a tarefa" }));
    fireEvent.click(screen.getByRole("button", { name: "Finalizar com este relatório" }));
    await waitFor(() => expect(location.hash).toBe("#/frentes/f-internet"));
    const p = s.pedidos.find((x) => x.caminho === "/api/frentes/f-internet/finalizar");
    const corpo = p?.corpo as { relatorio: { aberto: string }; destinos: unknown } | undefined;
    expect(corpo?.relatorio.aberto).toBe("nada.");
    expect(corpo?.destinos).toEqual({ "t-cancelar": "cancelar" });
  });

  it("pausar em vez disso pausa e volta para a frente", async () => {
    const s = servidor();
    render(<TelaFinalizar api={s.api} anunciar={anunciar} id="f-internet" />);
    fireEvent.click(await screen.findByRole("button", { name: "Pausar em vez disso" }));
    await waitFor(() => expect(location.hash).toBe("#/frentes/f-internet"));
    const p = s.pedidos.find((x) => x.caminho === "/api/frentes/f-internet/situacao");
    expect(p?.corpo).toEqual({ status: "pausada" });
    expect(s.pedidos.some((x) => x.caminho.endsWith("/finalizar"))).toBe(false);
  });

  it("sem relatório da Alice, os campos abrem em branco para escrever", async () => {
    const s = servidor({}, (p) =>
      p.caminho === "/api/frentes/f-thor/finalizacao"
        ? new Response(
            JSON.stringify({
              frente: { id: "f-thor", nome: "Thor", inicial: "T", cor: "verde", status: "ativa" },
              relatorio_final: null,
              tarefas: [],
              chats: 2,
              segredos: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          )
        : null,
    );
    render(<TelaFinalizar api={s.api} anunciar={anunciar} id="f-thor" />);
    expect(await screen.findByLabelText("O que aconteceu")).toHaveValue("");
    expect(screen.getByLabelText("O que vale lembrar")).toHaveValue("");
    expect(screen.queryByRole("note")).toBeNull();
    expect(
      screen.getByText("Os 2 chats ligados continuam normais. Só deixam de alimentar esta frente."),
    ).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- conversa

function exemploDaConversa(): FrentesDaConversa {
  const natal = { id: "f-natal", nome: "Natal 2026", inicial: "N", cor: "laranja" as const, status: "ativa" as const };
  return {
    alimenta: [
      { ...natal, trechos: 8 },
      { id: "f-rotina", nome: "Rotina", inicial: "R", cor: "indigo", status: "ativa", trechos: 1 },
    ],
    trechos: { "1": [natal] },
    demandas: {
      "3": {
        id: "d-presente",
        texto: "Ideias de presente para o Pedro, até R$ 150",
        status: "em_andamento",
        relatorio_id: null,
        frente: { id: "f-natal", nome: "Natal 2026", inicial: "N", cor: "laranja" },
      },
    },
    sugestoes: [
      {
        id: "s-luz",
        tipo: "mover_trecho",
        titulo: "Ligar à frente Rotina",
        de: "f-natal",
        para: "f-rotina",
        para_nome: "Rotina",
        conversa_id: "c-hoje",
        mensagem_ids: [1],
        motivo: "A conta de luz não é do Natal.",
        criada_em: AGORA,
      },
    ],
  };
}

function ComConversas({ api, children }: { api: ApiAlice; children: React.ReactNode }) {
  const controle = { current: null };
  const outros = { respondendo: null, irPara: () => {}, lista: useConversas(api), controle };
  return (
    <ProvedorDeConversas api={api} anunciar={anunciar} {...outros}>
      {children}
    </ProvedorDeConversas>
  );
}

function abrirConversa(api: ApiAlice, d: Dados) {
  return render(
    <ProvedorDeDialogo>
      <ProvedorDeArquivos api={api} anunciar={anunciar}>
        <ComConversas api={api}>
          <TelaConversa
            api={api}
            id="c-hoje"
            mensagens={d.mensagens["c-hoje"]}
            conversas={d.conversas}
            anunciar={anunciar}
            aoCriar={() => {}}
            aoEnviar={() => {}}
            aoResponder={() => {}}
          />
        </ComConversas>
      </ProvedorDeArquivos>
    </ProvedorDeDialogo>,
  );
}

describe("conversa que alimenta frentes", () => {
  it("mostra Alimenta, a marca do trecho, o cartão da demanda, a sugestão e a dica", async () => {
    const dados = dadosIniciais();
    const frentes = dadosDeFrentes();
    frentes.conversa["c-hoje"] = exemploDaConversa();
    const s = servidor({ dados, frentes }, (p) => {
      if (p.caminho === "/api/frentes/sugestoes/s-luz/aceitar") {
        frentes.conversa["c-hoje"].sugestoes = [];
        return new Response(JSON.stringify({ id: "f-rotina" }), { status: 200 });
      }
      return null;
    });
    abrirConversa(s.api, dados);

    const cab = document.querySelector("header.cab-conversa") as HTMLElement;
    await waitFor(() => expect(cab).toHaveClass("rv-com-frentes"));
    expect(within(cab).getByText("Alimenta")).toBeInTheDocument();
    const natal = within(cab).getByRole("link", { name: /Natal 2026/ });
    expect(natal).toHaveAttribute("href", "#/frentes/f-natal");
    expect(natal).toHaveTextContent("8 trechos");
    expect(within(cab).getByRole("link", { name: /Rotina/ })).toHaveTextContent("1 trecho");

    // a marca vai sob a resposta da Alice que veio depois da mensagem 1 dele
    const alices = document.querySelectorAll(".alice");
    expect(within(alices[0] as HTMLElement).getByText("Natal 2026")).toBeInTheDocument();
    expect(alices[0]).toHaveTextContent("Este trecho foi para Natal 2026");
    expect(
      within(alices[0] as HTMLElement).getByRole("button", { name: "Trocar ou somar frente" }),
    ).toBeInTheDocument();
    // e o cartão, sob a resposta à mensagem 3
    const cartao = within(alices[1] as HTMLElement).getByRole("link", { name: /Demanda em Natal 2026/ });
    expect(cartao).toHaveAttribute("href", "#/frentes/f-natal");
    expect(cartao).toHaveTextContent("Ideias de presente para o Pedro, até R$ 150");
    expect(cartao).toHaveTextContent("Em andamento");

    const sug = screen.getByRole("complementary", { name: "Sugestão da Alice" });
    expect(sug).toHaveTextContent("A conta de luz não é do Natal. Ligo esta mensagem à frente Rotina?");
    expect(document.querySelector(".dica")).toHaveTextContent(
      "Peça “deixa uma demanda em…” para ela trabalhar sozinha numa frente.",
    );
    expect(document.head.querySelector('link[href="frentes-revisar.css"]')).not.toBeNull();

    fireEvent.click(within(sug).getByRole("button", { name: "Ligar à Rotina" }));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Sugestão da Alice" })).toBeNull());
    expect(s.pedidos.some((x) => x.caminho === "/api/frentes/sugestoes/s-luz/aceitar")).toBe(true);
  });

  it("trocar ou somar frente liga e desliga o trecho; + liga a conversa a outra frente", async () => {
    const dados = dadosIniciais();
    const frentes = dadosDeFrentes();
    frentes.conversa["c-hoje"] = exemploDaConversa();
    const s = servidor({ dados, frentes });
    abrirConversa(s.api, dados);
    fireEvent.click(await screen.findByRole("button", { name: "Trocar ou somar frente" }));
    const menu = screen.getByRole("group", { name: "Este trecho vai para" });
    expect(within(menu).getByRole("checkbox", { name: "Natal 2026" })).toBeChecked();
    fireEvent.click(within(menu).getByRole("checkbox", { name: "Thor" }));
    await waitFor(() => expect(s.pedidos.some((x) => x.caminho === "/api/frentes/f-thor/trechos")).toBe(true));
    expect(s.pedidos.find((x) => x.caminho === "/api/frentes/f-thor/trechos")?.corpo).toEqual({
      conversa_id: "c-hoje",
      mensagem_id: 1,
    });
    fireEvent.click(within(menu).getByRole("checkbox", { name: "Natal 2026" }));
    await waitFor(() =>
      expect(
        s.pedidos.some(
          (x) =>
            x.metodo === "DELETE" &&
            x.caminho.startsWith("/api/frentes/f-natal/trechos?conversa_id=c-hoje&mensagem_id=1"),
        ),
      ).toBe(true),
    );
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("group", { name: "Este trecho vai para" })).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Ligar esta conversa a outra frente" }));
    const mais = screen.getByRole("group", { name: "Ligar esta conversa a" });
    expect(within(mais).queryByRole("button", { name: "Natal 2026" })).toBeNull();
    fireEvent.click(within(mais).getByRole("button", { name: "Thor" }));
    await waitFor(() => expect(s.pedidos.some((x) => x.caminho === "/api/frentes/f-thor/chats")).toBe(true));
    expect(s.pedidos.find((x) => x.caminho === "/api/frentes/f-thor/chats")?.corpo).toEqual({ conversa_id: "c-hoje" });
  });

  it("depois de uma resposta, busca as frentes de novo e marca a mensagem nova", async () => {
    const dados = dadosIniciais();
    const frentes = dadosDeFrentes();
    frentes.conversa["c-hoje"] = { ...exemploDaConversa(), sugestoes: [], demandas: {}, trechos: {} };
    const s = servidor({ dados, frentes }, (p) => {
      // quando a resposta termina, a mensagem nova dele (id 104) já está numa frente
      if (p.caminho === "/api/conversas/c-hoje/mensagens" && p.metodo === "POST")
        frentes.conversa["c-hoje"] = {
          ...frentes.conversa["c-hoje"],
          trechos: { "104": [{ id: "f-thor", nome: "Thor", inicial: "T", cor: "verde" }] },
        };
      return null;
    });
    abrirConversa(s.api, dados);
    await waitFor(() => expect(document.querySelector(".rv-com-frentes")).not.toBeNull());
    const ta = screen.getByLabelText("Mensagem para a Alice") as HTMLTextAreaElement;
    ta.value = "A ração do Thor acaba dia 28.";
    fireEvent.submit(ta.closest("form") as HTMLFormElement);
    await waitFor(() => expect(document.querySelectorAll(".rv-marca")).toHaveLength(1), { timeout: 3000 });
    const alices = document.querySelectorAll(".alice");
    expect(alices[alices.length - 1]).toHaveTextContent("Este trecho foi para Thor");
    expect(s.pedidos.filter((x) => x.caminho === "/api/frentes/conversa/c-hoje")).toHaveLength(2);
  });

  it("sem frentes na alice-api, a conversa fica sem nada novo", async () => {
    const dados = dadosIniciais();
    const s = servidor({ dados, frentes: null });
    const r = abrirConversa(s.api, dados);
    await assentar();
    await waitFor(() => expect(s.pedidos.some((x) => x.caminho === "/api/frentes/conversa/c-hoje")).toBe(true));
    await assentar();
    expect(document.querySelector("header")?.className).toBe("cab-conversa");
    expect(r.container.querySelector("[class^='rv-'],[class*=' rv-']")).toBeNull();
    expect(document.querySelector(".dica")).toHaveTextContent(
      "Enter envia, Shift+Enter quebra a linha. Tudo que você escreve fica guardado; senhas e chaves vão no cofre.",
    );
    expect(document.head.querySelector('link[data-estilo="frentes-revisar"]')).toBeNull();
  });

  it("com frentes, mas sem nada nesta conversa, só a dica e o + aparecem", async () => {
    const dados = dadosIniciais();
    const s = servidor({ dados });
    const r = abrirConversa(s.api, dados);
    await waitFor(() => expect(document.querySelector(".dica")).toHaveTextContent(/deixa uma demanda em/));
    expect(r.container.querySelector(".rv-marca,.rv-sug-mover,.rv-cartao-demanda,.rv-chip")).toBeNull();
    expect(screen.queryByText("Alimenta")).toBeNull();
    expect(screen.getByRole("button", { name: "Ligar esta conversa a outra frente" })).toBeInTheDocument();
  });
});
