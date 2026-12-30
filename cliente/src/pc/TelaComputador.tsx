import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ApiAlice, GastoGrafo, ResumoCelulares } from "../nucleo";
import {
  type AcaoPeca,
  type EstadoAlice,
  type EstadoNucleo,
  type InfoApp,
  type Parte,
  type Peca,
  ponte,
  type Sobre,
  useEstadoAlice,
} from "./appPc";

/** O CSS destas telas fica à parte e só carrega quando uma delas abre (o app.css aprovado não muda). */
export function useEstiloComputador() {
  useLayoutEffect(() => {
    if (document.querySelector('link[data-estilo="computador"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "computador.css";
    l.dataset.estilo = "computador";
    document.head.append(l);
  }, []);
}

const D = {
  alice:
    "M12 5v14M8.5 5.5A3 3 0 0 0 5 8.5a3 3 0 0 0-1 5.3A3 3 0 0 0 7 18.5a2.5 2.5 0 0 0 5 .5M15.5 5.5A3 3 0 0 1 19 8.5a3 3 0 0 1 1 5.3 3 3 0 0 1-3 4.7 2.5 2.5 0 0 1-5 .5M8.5 5.5A2.5 2.5 0 0 1 12 5a2.5 2.5 0 0 1 3.5.5",
  pensa: "M4 5h16v11H9l-5 4z",
  busca: "M11 5a6 6 0 1 0 0 12a6 6 0 1 0 0-12M20 20l-4.5-4.5",
  grafo:
    "M6 4a2 2 0 1 0 0 4a2 2 0 1 0 0-4M18 4a2 2 0 1 0 0 4a2 2 0 1 0 0-4M12 16a2 2 0 1 0 0 4a2 2 0 1 0 0-4M7.5 7.5l3.5 7M16.5 7.5l-3.5 7M8 6h8",
  whatsapp: "M4 20l1.3-3.9A8 8 0 1 1 8 19zM9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.2-1.8-1-1 .8a4 4 0 0 1-2.5-2.5l.8-1-1-1.8z",
  navegador:
    "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c2.5 2.6 3.5 5.6 3.5 9s-1 6.4-3.5 9c-2.5-2.6-3.5-5.6-3.5-9s1-6.4 3.5-9",
  no: "M7 18h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.5A3.3 3.3 0 0 0 7 18z",
  reiniciar: "M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4",
  registro: "M8 7h12M8 12h12M8 17h12M4.5 7h.01M4.5 12h.01M4.5 17h.01",
  desligar: "M12 3v8M6.5 6.5a8 8 0 1 0 11 0",
  voltar: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  x: "M6 6l12 12M18 6L6 18",
};

function Ic({ d, t = 24 }: { d: string; t?: number }) {
  return (
    <svg
      width={t}
      height={t}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

function Mais() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <circle cx="5.5" cy="12" r="1.4" />
      <circle cx="12" cy="12" r="1.4" />
      <circle cx="18.5" cy="12" r="1.4" />
    </svg>
  );
}

const hora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
const usd = (n: number) => `US$ ${n.toFixed(2).replace(".", ",")}`;
const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const ONDE: Record<string, string> = {
  placa: "na placa de vídeo",
  processador: "no processador",
  cpu: "no processador",
};
/** "o WhatsApp", "a busca por sentido": para o meio de uma frase. */
const NA_FRASE: Record<string, string> = {
  whatsapp: "o WhatsApp",
  busca: "a busca por sentido",
  grafo: "a memória em grafo",
  navegador: "o navegador da Alice",
  no: "a ligação com o celular",
  api: "a Alice",
};
const naFrase = (nome: string) => NA_FRASE[nome] ?? nome;
const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

type Status = { tom: "ok" | "ligando" | "tentando" | "parado" | "fila" | "nada"; texto: string };

function statusDe(p: Parte | undefined, prontoNavegador = false): Status {
  if (!p) return { tom: "nada", texto: "Não instalado" };
  switch (p.situacao) {
    case "funcionando":
      return { tom: "ok", texto: prontoNavegador ? "Pronto, abre quando precisar" : "Funcionando" };
    case "ligando":
      return { tom: "ligando", texto: "Ligando" };
    case "tentando":
      return { tom: "tentando", texto: "Tentando de novo" };
    case "parado":
      return { tom: "parado", texto: "Parado" };
    case "na_fila":
      return { tom: "fila", texto: "Na fila" };
    default:
      return { tom: "nada", texto: "Desligado" };
  }
}

function Indicador({ s }: { s: Status }) {
  return (
    <span className={`pc-status ${s.tom}`}>
      {s.tom === "ligando" ? (
        <span className="onda" aria-hidden="true">
          <svg width="23" height="15" viewBox="0 0 34 22" aria-hidden="true">
            <path
              d="M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8"
              fill="none"
              stroke="#3438D1"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle cx="29" cy="7" r="4" fill="#F2C94C" />
          </svg>
        </span>
      ) : (
        <i aria-hidden="true" />
      )}
      {s.texto}
    </span>
  );
}

type Linha = {
  id: string;
  parte?: string; // a parte do supervisor por trás da linha
  titulo: string;
  icone: string;
  detalhe: string;
  status: Status;
  progresso?: number;
  botoes?: React.ReactNode;
  menu: ItemMenu[];
};
type ItemMenu = { rotulo: string; icone: string; fazer: () => void };

/** Até onde uma peça ligando chegou: o tempo desde que começou contra o que ela diz levar (3 minutos). */
function progressoLigando(p: Parte): number {
  if (!p.desde) return 0.05;
  const s = (Date.now() - new Date(p.desde).getTime()) / 1000;
  return Math.min(0.95, Math.max(0.05, s / 180));
}

function detalheDeQueda(p: Parte, efeito: string): string | null {
  if (p.situacao === "tentando") {
    const em = p.proxima_em_s != null ? ` em ${Math.max(0, Math.round(p.proxima_em_s))} s` : "";
    return `Caiu às ${hora(p.caiu_em)}. Tentando de novo${em} (tentativa ${p.tentativa} de ${p.tentativas}).${efeito ? ` ${efeito}` : ""}`;
  }
  if (p.situacao === "parado")
    return `Parou às ${hora(p.caiu_em)} e não voltou depois de ${p.tentativas} tentativas.${efeito ? ` ${efeito}` : ""}`;
  return null;
}

type Props = {
  api: ApiAlice;
  anunciar: (t: string) => void;
  celulares?: ResumoCelulares | null;
};

/** Este computador (telas aprovadas em 19/12/2026, com os estados das peças): o que roda aqui para a Alice. */
export function TelaComputador({ api, anunciar, celulares }: Props) {
  useEstiloComputador();
  const app = ponte();
  const estado = useEstadoAlice();
  const [sobre, setSobre] = useState<Sobre | null>(null);
  const [pecas, setPecas] = useState<Peca[]>([]);
  const [info, setInfo] = useState<InfoApp | null>(null);
  const [abreComSistema, setAbreComSistema] = useState(false);
  const [gasto, setGasto] = useState<GastoGrafo | null>(null);
  const [nucleo, setNucleo] = useState<EstadoNucleo | null>(null);
  const [nucleoSozinho, setNucleoSozinho] = useState(true);
  const [menu, setMenu] = useState<string | null>(null);
  const [, setTique] = useState(0);
  const titulo = useRef<HTMLHeadingElement>(null);

  const carregarPecas = useCallback(async () => {
    if (!app) return;
    try {
      setPecas((await app.pecas()).pecas);
    } catch {
      setPecas([]);
    }
  }, [app]);

  useEffect(() => {
    titulo.current?.focus();
    if (!app) return;
    app.sobre().then(setSobre, () => {});
    app.info().then(setInfo, () => {});
    app.nucleo?.().then(setNucleo, () => {});
    const sairNucleo = app.aoNucleo?.(setNucleo);
    app.ajustes().then(
      (a) => {
        setNucleoSozinho(a.nucleoSozinho !== false);
        setAbreComSistema(a.abrirComSistema === true);
      },
      () => {},
    );
    void carregarPecas();
    api.grafoGasto().then(setGasto, () => {});
    // Os segundos até a próxima tentativa e a barra do ligando andam sozinhos.
    const t = setInterval(() => setTique((n) => n + 1), 1000);
    return () => {
      clearInterval(t);
      sairNucleo?.();
    };
  }, [app, api, carregarPecas]);

  // Uma peça atualizando ou desinstalando: a lista acompanha até terminar.
  useEffect(() => {
    if (!pecas.some((p) => p.trabalhando)) return;
    const t = setInterval(carregarPecas, 2000);
    return () => clearInterval(t);
  }, [pecas, carregarPecas]);

  useEffect(() => {
    if (!menu) return;
    const fechar = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      setMenu(null);
    };
    document.addEventListener("keydown", fechar);
    document.addEventListener("click", fechar);
    return () => {
      document.removeEventListener("keydown", fechar);
      document.removeEventListener("click", fechar);
    };
  }, [menu]);

  if (!app) return null;

  const parte = (n: string) => estado?.partes.find((p) => p.nome === n);
  const peca = (n: string) => pecas.find((p) => p.id === n);
  const verRegistro = (n: string) => {
    location.hash = `#/computador/registros/${encodeURIComponent(n)}`;
  };
  const acaoParte = (n: string, a: "reiniciar" | "desligar" | "tentar", aviso: string) => {
    app
      .parte(n, a)
      .then(() => anunciar(aviso))
      .catch((e: Error) => anunciar(e.message));
  };
  const acaoPeca = (id: string, a: AcaoPeca, aviso: string) => {
    app
      .peca(id, a)
      .then((r) => {
        setPecas(r.pecas);
        anunciar(aviso);
      })
      .catch((e: Error) => anunciar(e.message));
  };

  const menuDe = (nome: string, desligavel = true): ItemMenu[] => {
    const itens: ItemMenu[] = [
      { rotulo: "Reiniciar esta peça", icone: D.reiniciar, fazer: () => acaoParte(nome, "reiniciar", "Reiniciando.") },
      { rotulo: "Ver registro", icone: D.registro, fazer: () => verRegistro(nome) },
    ];
    if (desligavel)
      itens.push({
        rotulo: "Desligar esta peça",
        icone: D.desligar,
        fazer: () => acaoParte(nome, "desligar", "Desligada até a próxima vez que a Alice ligar."),
      });
    const pc = peca(nome);
    if (pc && !pc.servico_seu) {
      if (pc.anterior)
        itens.push({
          rotulo: `Voltar para a versão ${pc.anterior}`,
          icone: D.voltar,
          fazer: () => acaoPeca(nome, "voltar", `Voltando para a versão ${pc.anterior}.`),
        });
      itens.push({
        rotulo: "Desinstalar",
        icone: D.x,
        fazer: () => acaoPeca(nome, "desinstalar", "Desinstalando. Os dados da peça ficam guardados."),
      });
    } else if (pc?.servico_seu) {
      itens.push({
        rotulo: "Voltar para a peça da Alice",
        icone: D.voltar,
        fazer: () => acaoPeca(nome, "peca_da_alice", "Voltando para a peça da Alice."),
      });
    }
    return itens;
  };

  const botoesParado = (nome: string) => (
    <div className="pc-botoes">
      <button type="button" className="btn-pc primario" onClick={() => acaoParte(nome, "tentar", "Tentando de novo.")}>
        Tentar de novo
      </button>
      <button type="button" className="btn-pc" onClick={() => verRegistro(nome)}>
        Ver registro
      </button>
    </div>
  );

  /** Telas Docker 1 e 2 (canvas "Alice: app de PC", aprovadas em 19/12/2026): o banco que já existia, no Docker. */
  const docker2 = (motivo: string): { texto: string; botoes: React.ReactNode } | null => {
    if (motivo === "docker_nao_abriu")
      return {
        texto:
          "O Docker Desktop não abriu em 2 minutos, então o grafo ficou parado. A Alice continua lembrando pelo resto da memória; só responde pior \u201co que mudou desde\u2026\u201d.",
        botoes: (
          <div className="pc-botoes">
            <button
              type="button"
              className="btn-pc primario"
              onClick={() => acaoParte("grafo", "tentar", "Tentando de novo.")}
            >
              Tentar de novo
            </button>
            <button
              type="button"
              className="btn-pc"
              onClick={() =>
                app.abrirDocker?.().then(
                  () => anunciar("Abrindo o Docker Desktop."),
                  (e: Error) => anunciar(e.message),
                )
              }
            >
              Abrir o Docker Desktop
            </button>
            <button
              type="button"
              className="btn-pc"
              onClick={() => acaoParte("grafo", "desligar", "A Alice segue sem o grafo até ligar de novo.")}
            >
              Seguir sem o grafo
            </button>
          </div>
        ),
      };
    if (motivo === "docker_desinstalado")
      return {
        texto: "O Docker Desktop foi desinstalado.",
        botoes: (
          <div className="pc-botoes">
            <button type="button" className="btn-pc" onClick={() => app.baixarDocker?.()}>
              Instalar de novo
            </button>
          </div>
        ),
      };
    if (motivo === "docker_sem_grafo")
      return {
        texto: "O Docker abriu, mas o grafo não subiu.",
        botoes: (
          <div className="pc-botoes">
            <button type="button" className="btn-pc" onClick={() => verRegistro("grafo")}>
              Ver registro
            </button>
          </div>
        ),
      };
    return null;
  };

  /** O texto de versão e a atualização que espera o sim, nas peças instaladas pela Alice. */
  const daPeca = (id: string, base: string): { detalhe: string; botoes?: React.ReactNode } => {
    const pc = peca(id);
    if (!pc) return { detalhe: base };
    if (pc.trabalhando === "atualizar") return { detalhe: `Atualizando a peça. ${base}` };
    if (pc.trabalhando === "desinstalar") return { detalhe: "Desinstalando. Os dados da peça ficam guardados." };
    const versao = `Peça da Alice ${pc.versao}`;
    const erro = pc.erro ? ` Não deu certo da última vez: ${pc.erro}.` : "";
    // Com "Atualizar sozinha" desligada (Versões do núcleo e das peças), até as correções esperam aqui.
    if (pc.atualizacao && (pc.atualizacao.espera_voce || pc.atualizar_sozinha === false)) {
      const motivo = pc.atualizacao.espera_voce ? ` ${pc.atualizacao.espera_voce}, então` : "";
      const atual = (pc.versao ?? "").split(".").slice(0, 2).join(".");
      return {
        detalhe: `${versao}${base ? `, ${base.charAt(0).toLowerCase()}${base.slice(1)}` : "."} A versão ${pc.atualizacao.para}${motivo} espera o seu sim.${erro}`,
        botoes: (
          <div className="pc-botoes">
            <button
              type="button"
              className="btn-pc primario"
              onClick={() => acaoPeca(id, "atualizar", `Atualizando para a versão ${pc.atualizacao?.para}.`)}
            >
              Atualizar
            </button>
            <button
              type="button"
              className="btn-pc"
              onClick={() => acaoPeca(id, "ficar", `Fica na versão ${pc.versao}.`)}
            >
              Ficar na {atual}
            </button>
          </div>
        ),
      };
    }
    return { detalhe: `${versao}. ${base}${erro}`.trim() };
  };

  /**
   * A versão nova do núcleo, como a das peças (Versões do núcleo e das peças, refeita, 29/12/2026): espera o sim
   * quando traz mais que correções ou quando "Atualizar sozinha" está desligada. Quem atualiza é o app.
   */
  const daNucleo = (base: string): { detalhe: string; botoes?: React.ReactNode } => {
    if (!nucleo || !app) return { detalhe: base };
    if (nucleo.trabalhando)
      return { detalhe: `Atualizando para a versão ${nucleo.trabalhando.para}. A Alice reinicia quando terminar.` };
    const nova = nucleo.nova;
    const erro =
      nova && nucleo.erro?.para === nova.versao ? " Não deu certo da última vez: o erro está em Registros." : "";
    if (!nova || !(nova.espera_voce || !nucleoSozinho)) return { detalhe: `${base}${erro}` };
    const atual = (nucleo.versao ?? "").split(".").slice(0, 2).join(".");
    const motivo = nova.espera_voce ? ` ${nova.espera_voce}, então` : "";
    return {
      detalhe: `${base} A versão ${nova.versao}${motivo} espera o seu sim.${erro}`,
      botoes: (
        <div className="pc-botoes">
          <button
            type="button"
            className="btn-pc primario"
            onClick={() =>
              app.nucleoAtualizar?.().then(
                (e) => {
                  setNucleo(e);
                  anunciar(`Atualizando para a versão ${nova.versao}. A Alice reinicia quando terminar.`);
                },
                (e: Error) => anunciar(e.message),
              )
            }
          >
            Atualizar
          </button>
          <button
            type="button"
            className="btn-pc"
            onClick={() =>
              app.nucleoFicar?.().then(
                (e) => {
                  setNucleo(e);
                  anunciar(`Fica na versão ${nucleo.versao}.`);
                },
                (e: Error) => anunciar(e.message),
              )
            }
          >
            Ficar na {atual}
          </button>
        </div>
      ),
    };
  };

  const api_ = parte("api");
  const ligadaDesde =
    estado?.alice.estado === "ligada" && estado.alice.desde ? `, ligada desde ${hora(estado.alice.desde)}` : "";
  const linhas: Linha[] = [];

  const linhaNucleo = daNucleo(`Memória, conversas e cofre. Versão ${estado?.alice.versao ?? ""}${ligadaDesde}.`);
  linhas.push({
    id: "api",
    parte: "api",
    titulo: "Alice",
    icone: D.alice,
    detalhe: detalheDeQueda(api_ ?? ({} as Parte), "") ?? linhaNucleo.detalhe,
    botoes: linhaNucleo.botoes,
    status: statusDe(api_),
    menu: menuDe("api", false),
  });

  if (sobre)
    linhas.push({
      id: "pensa",
      titulo: `Quem pensa: ${sobre.llm.nome}`,
      icone: D.pensa,
      detalhe: sobre.llm.detalhe,
      status: statusDe(api_),
      menu: [{ rotulo: "Ver registro", icone: D.registro, fazer: () => verRegistro("api") }],
    });

  const busca = parte("busca");
  if (busca) {
    const onde = ONDE[peca("busca")?.variante ?? ""] ?? "";
    const base =
      busca.situacao === "ligando"
        ? `Carregando os modelos ${onde || "neste PC"}. Leva até 3 minutos.`
        : busca.situacao === "na_fila"
          ? ""
          : `${onde ? `${maiuscula(onde)}. ` : ""}Acha lembranças pelo significado.`;
    const queda = detalheDeQueda(busca, "Enquanto isso, a Alice procura só por palavras.");
    const p = queda ? { detalhe: queda } : busca.situacao === "funcionando" ? daPeca("busca", base) : { detalhe: base };
    linhas.push({
      id: "busca",
      parte: "busca",
      titulo: "Busca por sentido",
      icone: D.busca,
      detalhe: p.detalhe,
      botoes: busca.situacao === "parado" ? botoesParado("busca") : p.botoes,
      status: statusDe(busca),
      progresso: busca.situacao === "ligando" ? progressoLigando(busca) : undefined,
      menu: menuDe("busca"),
    });
  }

  const grafo = parte("grafo");
  if (grafo) {
    const textoGasto = gasto
      ? `Gasto em ${MESES[gasto.mes - 1]}: ${usd(gasto.mes_usd)} de ${usd(gasto.limite_mes_usd)}.`
      : "";
    const pc = peca("grafo");
    // A parte "grafo" sem peça por trás é um banco que já existia neste PC (Ajustes > Memória).
    const existente = !grafo.peca || pc?.servico_seu;
    const base = existente
      ? "Usando um banco de grafo que já existia neste PC. Ligar, desligar e atualizar esse banco ficam com você."
      : grafo.situacao === "na_fila" && busca && busca.situacao !== "funcionando"
        ? "Espera a busca por sentido."
        : textoGasto;
    const queda = detalheDeQueda(grafo, "Lembrar continua funcionando pelo resto da memória.");
    const p = queda ? { detalhe: queda } : existente ? { detalhe: base } : daPeca("grafo", base);
    const docker = grafo.situacao === "parado" ? docker2(grafo.motivo) : null;
    linhas.push({
      id: "grafo",
      parte: "grafo",
      titulo: "Memória em grafo",
      icone: D.grafo,
      detalhe:
        grafo.situacao === "ligando" && grafo.motivo === "abrindo_docker"
          ? "O Docker Desktop estava fechado. Abrindo ele para subir o grafo; leva até 1 minuto."
          : (docker?.texto ?? (grafo.situacao === "na_fila" ? base : p.detalhe)),
      botoes: docker ? docker.botoes : grafo.situacao === "parado" ? botoesParado("grafo") : p.botoes,
      status: statusDe(grafo),
      menu: menuDe("grafo"),
    });
  }

  const zap = parte("whatsapp");
  {
    const queda = zap ? detalheDeQueda(zap, "Mensagens novas não chegam até ele voltar.") : null;
    const p = zap?.situacao === "funcionando" ? daPeca("whatsapp", "Vinculado ao seu número.") : null;
    linhas.push({
      id: "whatsapp",
      parte: zap ? "whatsapp" : undefined,
      titulo: "WhatsApp",
      icone: D.whatsapp,
      detalhe: zap ? (queda ?? p?.detalhe ?? "") : "Instalado e ligado quando você quiser, em Conectores > WhatsApp.",
      botoes: !zap ? (
        <div className="pc-botoes">
          <a className="btn-pc" href="#/whatsapp">
            Ligar em Conectores
          </a>
        </div>
      ) : zap.situacao === "parado" ? (
        botoesParado("whatsapp")
      ) : (
        p?.botoes
      ),
      status: statusDe(zap),
      menu: zap ? menuDe("whatsapp") : [],
    });
  }

  const nav = parte("navegador");
  if (nav) {
    const queda = detalheDeQueda(nav, "");
    const p = daPeca("navegador", "Abre o perfil próprio dela quando uma tarefa pede.");
    linhas.push({
      id: "navegador",
      parte: "navegador",
      titulo: "Navegador da Alice",
      icone: D.navegador,
      detalhe: nav.situacao === "na_fila" ? "" : (queda ?? p.detalhe),
      botoes: nav.situacao === "parado" ? botoesParado("navegador") : p.botoes,
      status: statusDe(nav, true),
      menu: menuDe("navegador"),
    });
  }

  const no = parte("no");
  if (no) {
    const host = (() => {
      try {
        return sobre?.relay ? new URL(sobre.relay).host : "";
      } catch {
        return "";
      }
    })();
    const n = celulares?.registrado ? celulares.aparelhos.length : 0;
    const base = host
      ? `Ligado a ${host}. ${n === 1 ? "1 celular pareado" : `${n} celulares pareados`}.`
      : "Liga o celular a este PC.";
    linhas.push({
      id: "no",
      parte: "no",
      titulo: "Fora de casa",
      icone: D.no,
      detalhe:
        no.situacao === "na_fila" ? "" : (detalheDeQueda(no, "O celular não fala com a Alice até ela voltar.") ?? base),
      botoes: no.situacao === "parado" ? botoesParado("no") : undefined,
      status: statusDe(no),
      menu: menuDe("no"),
    });
  }

  return (
    <div className="pc-tela" id="computador">
      <nav aria-label="Caminho" className="pc-caminho">
        <span aria-current="page">Este computador</span>
      </nav>
      <h1 ref={titulo} tabIndex={-1}>
        Este computador
      </h1>
      <p className="pc-intro">O que roda aqui para a Alice funcionar. Cada peça se religa sozinha se cair.</p>
      {estado && (
        <Faixa
          estado={estado}
          nomeDoSistema={abreComSistema ? (info?.nomeDoSistema ?? "") : ""}
          atualizacaoPronta={pecas.some((p) => !!p.atualizacao?.espera_voce)}
          aoReiniciar={() =>
            app.reiniciar().then(
              () => anunciar("Reiniciando a Alice."),
              () => {},
            )
          }
          aoDesligar={() =>
            app.desligar().then(
              () => anunciar("Desligando a Alice."),
              () => {},
            )
          }
        />
      )}
      <ul className="pc-partes">
        {linhas.map((l) => (
          <li key={l.id}>
            <span className="pc-ic">
              <Ic d={l.icone} />
            </span>
            <div className="pc-texto">
              <span className="pc-nome">{l.titulo}</span>
              {l.detalhe && <span className="pc-detalhe">{l.detalhe}</span>}
              {l.progresso !== undefined && (
                <div className="pc-barra" role="progressbar" aria-label={`${l.titulo} ligando`}>
                  <div style={{ width: `${Math.round(l.progresso * 100)}%` }} />
                </div>
              )}
              {l.botoes}
            </div>
            <div className="pc-direita">
              <Indicador s={l.status} />
              {l.menu.length > 0 && (
                <span className="pc-menu-ancora">
                  <button
                    type="button"
                    className="pc-mais"
                    aria-label={`Mais ações: ${l.titulo}`}
                    aria-haspopup="menu"
                    aria-expanded={menu === l.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenu(menu === l.id ? null : l.id);
                    }}
                  >
                    <Mais />
                  </button>
                  {menu === l.id && <MenuPeca titulo={l.titulo} itens={l.menu} aoEscolher={() => setMenu(null)} />}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="pc-links">
        <a href="#/computador/registros">Registros</a>
        <a href="#/computador/ajustes">Ajustes do app</a>
        <a href="#/computador/ajustes/avancado">Modo avançado</a>
      </div>
    </div>
  );
}

function MenuPeca({ titulo, itens, aoEscolher }: { titulo: string; itens: ItemMenu[]; aoEscolher: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    caixa.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);
  const comuns = itens.filter((i) => !i.rotulo.startsWith("Voltar para a") && i.rotulo !== "Desinstalar");
  const daPeca = itens.filter((i) => !comuns.includes(i));
  const botao = (i: ItemMenu) => (
    <button
      key={i.rotulo}
      type="button"
      role="menuitem"
      onClick={() => {
        aoEscolher();
        i.fazer();
      }}
    >
      <span className="pc-menu-ic">
        <Ic d={i.icone} t={18} />
      </span>
      <span>{i.rotulo}</span>
    </button>
  );
  return (
    <div
      ref={caixa}
      className="pc-menu"
      role="menu"
      aria-label={`Ações: ${titulo}`}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        const bs = [...(caixa.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
        const i = bs.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === "ArrowDown") bs[(i + 1) % bs.length]?.focus();
        if (e.key === "ArrowUp") bs[(i - 1 + bs.length) % bs.length]?.focus();
      }}
    >
      {comuns.map(botao)}
      {daPeca.length > 0 && <hr />}
      {daPeca.map(botao)}
    </div>
  );
}

function Faixa({
  estado,
  nomeDoSistema,
  atualizacaoPronta,
  aoReiniciar,
  aoDesligar,
}: {
  estado: EstadoAlice;
  nomeDoSistema: string;
  atualizacaoPronta: boolean;
  aoReiniciar: () => void;
  aoDesligar: () => void;
}) {
  const paradas = estado.partes.filter((p) => p.situacao === "parado");
  if (estado.alice.estado === "ligando") {
    const busca = estado.partes.find((p) => p.nome === "busca");
    const grafo = estado.partes.find((p) => p.nome === "grafo");
    const texto =
      busca && busca.situacao !== "funcionando"
        ? "Você já pode conversar: até a busca por sentido terminar, ela procura só por palavras."
        : grafo?.motivo === "abrindo_docker"
          ? "Você já pode conversar. Até o grafo subir, ela lembra pelo resto da memória."
          : "Você já pode conversar.";
    return (
      <div className="pc-faixa ligando">
        <div>
          <h2>Ligando a Alice</h2>
          <p>{texto}</p>
        </div>
        <div className="pc-botoes">
          <button type="button" className="btn-pc" onClick={aoDesligar}>
            Cancelar e desligar
          </button>
        </div>
      </div>
    );
  }
  if (paradas.length > 0) {
    const nomes = paradas.map((p) => naFrase(p.nome));
    const quem =
      nomes.length === 1
        ? `${maiuscula(nomes[0])} parou e não voltou sozinho.`
        : `${maiuscula(nomes.slice(0, -1).join(", "))} e ${nomes.at(-1)} pararam e não voltaram sozinhos.`;
    return (
      <div className="pc-faixa problema">
        <div>
          <h2>{paradas.length === 1 ? "Ligada, com um problema" : `Ligada, com ${paradas.length} problemas`}</h2>
          <p>
            {paradas.length === 1 && paradas[0].nome === "grafo" && paradas[0].motivo === "docker_nao_abriu"
              ? "O Docker Desktop não abriu, e o grafo ficou parado."
              : quem}{" "}
            O resto funciona.
          </p>
        </div>
        <div className="pc-botoes">
          <button type="button" className="btn-pc" onClick={aoReiniciar}>
            Reiniciar tudo
          </button>
        </div>
      </div>
    );
  }
  const extra = atualizacaoPronta
    ? " Uma atualização espera você."
    : nomeDoSistema
      ? ` Abre com o ${nomeDoSistema}.`
      : "";
  return (
    <div className="pc-faixa ok">
      <div>
        <h2>A Alice está ligada</h2>
        <p>Tudo funcionando.{extra}</p>
      </div>
      <div className="pc-botoes">
        <button type="button" className="btn-pc" onClick={aoReiniciar}>
          Reiniciar
        </button>
        <button type="button" className="btn-pc" onClick={aoDesligar}>
          Desligar
        </button>
      </div>
    </div>
  );
}
