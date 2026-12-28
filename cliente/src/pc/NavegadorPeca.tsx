/**
 * O Navegador como peça no PC (canvas "Alice: navegador no app", seção "Navegador em Conectores", aprovada em
 * 20/12/2026): ligar o navegador, ligando, ligado e testado, versão nova que espera você, e no painel do navegador
 * o topo religando ou não religou e a parte "Esta peça". "Falta o Chrome" fica em FaltaChrome.tsx.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type AcaoPecaNavegador,
  type ApiAlice,
  dia,
  estadoDaPeca,
  horaDe,
  MB,
  novidadesOuMotivo,
  type PecaNavegador,
  type ResumoNavegador,
  versaoCurta,
} from "../nucleo";
import { Ic } from "./pecas";

/** Quantos sites o navegador bloqueia sempre (BLOQUEADOS_PADRAO do alice-navegador). */
export const SITES_SEMPRE_BLOQUEADOS = 22;

export function useEstiloPecaNavegador() {
  useLayoutEffect(() => {
    if (document.querySelector('link[data-estilo="peca-navegador"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "peca-navegador.css";
    l.dataset.estilo = "peca-navegador";
    document.head.append(l);
  }, []);
}

const ATIVOS = new Set(["baixando", "ligando", "religando", "instalando_chrome", "senha_chrome"]);

/**
 * A peça do navegador, lida do supervisor e relida enquanto algo anda (baixando, ligando, religando). Sem o
 * supervisor (a Alice rodando direto do código), fica ``null`` e as telas ficam nos estados de sempre.
 */
export function usePecaNavegador(api: ApiAlice, r: ResumoNavegador | null = null) {
  const [peca, setPeca] = useState<PecaNavegador | null>(null);
  const [lida, setLida] = useState(false);
  const recarregar = useCallback(async () => {
    try {
      const p = await api.pecaNavegador();
      setPeca(p);
      return p;
    } catch {
      setPeca(null);
      return null;
    } finally {
      setLida(true);
    }
  }, [api]);
  useEffect(() => {
    recarregar();
  }, [recarregar]);
  const est = estadoDaPeca(peca, r);
  const fase = peca?.ligando?.fase;
  const andando = (est && ATIVOS.has(est.qual)) || fase === "abrindo" || fase === "testando";
  useEffect(() => {
    const t = setInterval(recarregar, andando ? 1500 : 15000);
    return () => clearInterval(t);
  }, [recarregar, andando]);
  const agir = useCallback(
    async (acao: AcaoPecaNavegador, corpo?: { sim: boolean }) => {
      const p = await api.agirNaPecaNavegador(acao, corpo);
      setPeca(p);
      return p;
    },
    [api],
  );
  return { peca, lida, recarregar, agir };
}

const erroDe = (e: unknown) => (e as Error).message || "Algo deu errado. Tente de novo.";

function Trilha({ aqui }: { aqui?: string }) {
  return (
    <nav aria-label="Trilha" className="trilha">
      <a href="#/conectores">Conectores</a>
      <span className="sep">/</span>
      {aqui ? (
        <>
          <a href="#/navegador">Navegador</a>
          <span className="sep">/</span>
          <span className="aqui">{aqui}</span>
        </>
      ) : (
        <span className="aqui">Navegador</span>
      )}
    </nav>
  );
}

function Cabeca({ titulo, lide }: { titulo: string; lide: string }) {
  return (
    <div className="cabeca">
      <span aria-hidden="true" className="marca-grande">
        N
      </span>
      <div>
        <h1>{titulo}</h1>
        <p className="lide">{lide}</p>
      </div>
    </div>
  );
}

// --- Ligar, ligando, ligado ----------------------------------------------------------------------------------

type Props = { api: ApiAlice; anunciar: (t: string) => void };

/** #/conectores/navegador: antes de ligar, ligando ou ligado e testado, conforme a peça. */
export function TelaLigarNavegador({ api, anunciar }: Props) {
  useEstiloPecaNavegador();
  const { peca, lida, agir } = usePecaNavegador(api);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const fase = peca?.ligando?.fase;
  const baixando = peca?.trabalhando === "instalar" || fase === "baixando";
  const ligada = !!peca?.instalada && !!peca.ligada;

  useEffect(() => {
    if (fase === "falta_chrome") location.hash = "#/conectores/navegador/chrome";
    else if (lida && peca && ligada && !fase) location.hash = "#/navegador";
    else if (lida && !peca) location.hash = "#/conectores";
  }, [fase, lida, peca, ligada]);

  async function fazer(acao: AcaoPecaNavegador, texto: string) {
    setOcupado(true);
    setAviso(null);
    try {
      await agir(acao);
      anunciar(texto);
    } catch (e) {
      setAviso(erroDe(e));
    } finally {
      setOcupado(false);
    }
  }

  if (!peca) return <div className="pagina" />;
  let corpo: React.ReactNode;
  if (fase === "pronto") corpo = <Ligado api={api} />;
  else if (baixando || fase === "abrindo" || fase === "testando")
    corpo = (
      <Ligando
        peca={peca}
        cancelar={() =>
          baixando
            ? fazer("cancelar", "Cancelado. O que já tinha baixado foi apagado.")
            : fazer("desligar", "Navegador desligado.")
        }
        ocupado={ocupado}
      />
    );
  else
    corpo = (
      <AntesDeLigar
        peca={peca}
        erro={fase === "erro" ? peca.ligando?.erro || "o navegador não ligou" : null}
        ligar={() => fazer("ligar", "Ligando o navegador.")}
        ocupado={ocupado}
      />
    );
  return (
    <div className="pagina">
      <div className="peca-nav">
        <Trilha />
        {corpo}
        {aviso && (
          <p className="msg-form ruim" role="status">
            {aviso}
          </p>
        )}
      </div>
    </div>
  );
}

function AntesDeLigar({
  peca,
  erro,
  ligar,
  ocupado,
}: {
  peca: PecaNavegador;
  erro: string | null;
  ligar: () => void;
  ocupado: boolean;
}) {
  const mb = MB(peca.catalogo?.download_bytes ?? 0);
  const jaAqui = peca.instalada;
  return (
    <>
      <Cabeca
        titulo="Ligar o navegador"
        lide="Para a Alice abrir sites e pesquisar por você, sem você configurar nada. Antes, veja o que ele vai poder fazer."
      />
      {erro && (
        <p className="msg-form ruim" role="alert">
          {`Não deu certo: ${erro.replace(/\.$/, "")}. Tente de novo.`}
        </p>
      )}
      <div className="poderes">
        <section className="cartao">
          <h2>
            <Ic n="eye" t={18} e="2" />
            Pode ver
          </h2>
          <ul>
            <li>
              <div className="t">As páginas que ela abre</div>
              <div className="s">Para ler preço, prazo, status de pedido e documentação</div>
            </li>
            <li>
              <div className="t">Os sites em que você entrar no perfil dela</div>
              <div className="s">O Chrome dela guarda a sessão, nunca a senha</div>
            </li>
          </ul>
        </section>
        <section className="cartao">
          <h2 className="verde">
            <Ic n="check" t={18} e="2" />
            Faz sozinho
          </h2>
          <ul>
            <li>
              <div className="t">Abrir sites e pesquisar</div>
            </li>
            <li>
              <div className="t">Navegar nos sites que você liberar</div>
              <div className="s">Site fora da sua lista é só leitura</div>
            </li>
          </ul>
        </section>
        <section className="cartao">
          <h2 className="ambar">
            <Ic n="finger" t={18} e="2" />
            Sempre pergunta antes
          </h2>
          <ul>
            <li>
              <div className="t">Enviar, comprar, postar ou apagar</div>
              <div className="s">Vai para a sua fila de aprovação</div>
            </li>
            <li>
              <div className="t">Entrar com a sua senha</div>
              <div className="s">Você digita, ela preenche e esquece</div>
            </li>
          </ul>
        </section>
        <section className="cartao">
          <h2 className="vermelho">
            <Ic n="nunca" t={18} e="2" />
            Nunca
          </h2>
          <ul>
            <li>
              <div className="t">Bancos, corretoras e cofres de senha</div>
              <div className="s">{SITES_SEMPRE_BLOQUEADOS} sites ficam sempre bloqueados</div>
            </li>
          </ul>
        </section>
      </div>
      <section className="cartao vem">
        <Ic n="pc" t={22} e="1.8" />
        <div>
          <strong>Vem para este computador:</strong>{" "}
          {jaAqui
            ? "nada: o Navegador da Alice já está aqui e liga na hora."
            : `o Navegador da Alice, ${mb} MB, do catálogo dela.`}{" "}
          Ele usa o Chrome que já está aqui, numa janela com um perfil só da Alice. O seu Chrome, os seus logins e os
          seus favoritos não mudam.
          <small>Prefere que ela use o seu próprio Chrome? Dá para trocar depois, no painel do navegador.</small>
        </div>
      </section>
      <div className="botoes">
        <button type="button" className="btn" onClick={ligar} disabled={ocupado}>
          <Ic n="ligar" t={18} e="2" />
          Ligar o navegador
        </button>
        <a className="btn sec" href="#/conectores">
          Agora não
        </a>
      </div>
      <p className="rodape-peca">
        {`Versão ${peca.catalogo?.versao ?? peca.versao ?? ""} do catálogo da Alice · assinatura conferida · baseado no Playwright MCP (Apache 2.0)`}
      </p>
    </>
  );
}

export type Passo = { t: string; s?: string; qual: "feito" | "agora" | "espera" | "seu"; barra?: [number, number] };

export function Passos({ passos }: { passos: Passo[] }) {
  return (
    <section className="cartao passos">
      <ul>
        {passos.map((p) => (
          <li key={p.t} className={p.qual}>
            <span className="marca" aria-hidden="true">
              {p.qual === "feito" && <Ic n="check" t={16} e="2.4" />}
              {p.qual === "seu" && <Ic n="finger" t={14} e="2.2" />}
            </span>
            {p.qual !== "espera" && (
              <span className="so-leitor">
                {p.qual === "agora" ? "Em andamento: " : p.qual === "feito" ? "Feito: " : "Falta você: "}
              </span>
            )}
            <div>
              <div className="t">{p.t}</div>
              {p.s && <div className="s">{p.s}</div>}
              {p.barra && <Barra feito={p.barra[0]} total={p.barra[1]} />}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Barra({ feito, total }: { feito: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((feito / total) * 100)) : 0;
  return (
    <div className="barra">
      <div
        className="progresso-peca"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Baixado"
      >
        <i style={{ width: `${pct}%` }} />
      </div>
      <span>{`${MB(feito)} de ${MB(total)} MB`}</span>
    </div>
  );
}

function Ligando({ peca, cancelar, ocupado }: { peca: PecaNavegador; cancelar: () => void; ocupado: boolean }) {
  const fase = peca.ligando?.fase;
  const baixando = peca.trabalhando === "instalar" || fase === "baixando";
  const total = peca.progresso?.total || peca.catalogo?.download_bytes || 0;
  const baixado = peca.progresso?.baixado ?? 0;
  const conferindo = baixando && total > 0 && baixado >= total;
  const edge = peca.usa === "edge";
  const passos: Passo[] = [
    baixando && !conferindo
      ? { t: "Baixando", s: "Do catálogo da Alice", qual: "agora", barra: [baixado, total] }
      : { t: "Baixado", s: `${MB(total)} MB do catálogo da Alice`, qual: "feito" },
    conferindo
      ? { t: "Conferindo a assinatura", s: "Só liga se o arquivo for mesmo o publicado pela Alice", qual: "agora" }
      : baixando
        ? { t: "Conferindo a assinatura", qual: "espera" }
        : { t: "Assinatura conferida", s: "É a versão publicada pela Alice, sem alteração no caminho", qual: "feito" },
    {
      t: "Abrindo o Chrome da Alice pela primeira vez",
      s: edge ? "Usa o Microsoft Edge que já está neste computador" : "Usa o Chrome que já está neste computador",
      qual: fase === "abrindo" ? "agora" : fase === "testando" ? "feito" : "espera",
    },
    { t: "Testando: abrir e fechar uma página", qual: fase === "testando" ? "agora" : "espera" },
  ];
  return (
    <>
      <Cabeca
        titulo="Ligando o navegador"
        lide="Leva menos de um minuto. Pode sair desta tela: o andamento fica na linha do Navegador em Conectores."
      />
      <Passos passos={passos} />
      <div className="botoes">
        <button type="button" className="btn texto-perigo" onClick={cancelar} disabled={ocupado}>
          Cancelar
        </button>
      </div>
    </>
  );
}

function Ligado({ api }: { api: ApiAlice }) {
  const visto = useRef(false);
  useEffect(() => {
    if (visto.current) return;
    visto.current = true;
    // A pessoa viu: a linha de Conectores volta ao estado de sempre.
    api.agirNaPecaNavegador("visto").catch(() => {});
  }, [api]);
  return (
    <>
      <Cabeca
        titulo="O navegador está ligado"
        lide="Testei: abri e fechei uma página no Chrome da Alice. Agora ela já consegue pesquisar e ler sites quando você pedir na conversa."
      />
      <section className="cartao proximo">
        <h2>Para ela ver os seus pedidos e as suas contas</h2>
        <p>
          Entre uma vez, no perfil dela, nos sites que você quer que ela use com a sua conta, como a loja onde você
          compra. Pode ser daqui ou pelo celular.
        </p>
        <div className="botoes">
          <a className="btn" href="#/navegador">
            <Ic n="login" t={18} e="2" />
            Entrar num site
          </a>
          <a className="btn sec" href="#/navegador">
            Ir para o painel
          </a>
        </div>
      </section>
      <p className="nota-seg">
        <Ic n="shield" t={16} e="2" />
        <span>
          Toda ação que muda algo num site, como comprar, enviar ou apagar, vai para Aprovações antes de acontecer.
        </span>
      </p>
    </>
  );
}

// --- Versão nova que espera você -----------------------------------------------------------------------------

/** #/conectores/navegador/atualizacao */
export function TelaAtualizacaoNavegador({ api, anunciar }: Props) {
  useEstiloPecaNavegador();
  const { peca, lida, agir } = usePecaNavegador(api);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const a = peca?.atualizacao ?? null;

  useEffect(() => {
    if (lida && !a && peca?.trabalhando !== "atualizar") location.hash = "#/navegador";
  }, [lida, a, peca]);

  async function fazer(acao: "atualizar" | "ficar", texto: string) {
    setOcupado(true);
    setAviso(null);
    try {
      await agir(acao);
      anunciar(texto);
      location.hash = "#/navegador";
    } catch (e) {
      setAviso(erroDe(e));
    } finally {
      setOcupado(false);
    }
  }

  if (!peca || !a) return <div className="pagina" />;
  const atual = peca.versao ?? "";
  const publicada = peca.catalogo?.publicado_em ? ` em ${dia(peca.catalogo.publicado_em)}` : "";
  return (
    <div className="pagina">
      <div className="peca-nav">
        <Trilha aqui="Atualização" />
        <div>
          <h1>{`Navegador ${versaoCurta(a.para)} muda o que ela pode fazer`}</h1>
          <p className="lide">Tudo o que você já liberou continua igual. Só isto muda:</p>
        </div>
        <section className="cartao muda">
          <ul>
            {novidadesOuMotivo(a).map((n) => (
              <li key={n.titulo}>
                <span className={`sinal${n.tipo === "correcao" ? " correcao" : ""}`} aria-hidden="true">
                  {n.tipo === "correcao" ? "·" : "+"}
                </span>
                <div>
                  <div className="t">{n.titulo}</div>
                  {(n.texto || n.tipo === "correcao") && (
                    <div className="s">{n.texto || "Correção, sem nada novo."}</div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
        <div className="botoes">
          <button
            type="button"
            className="btn"
            onClick={() => fazer("atualizar", `Atualizando o navegador para a ${a.para}.`)}
            disabled={ocupado}
          >
            Atualizar
          </button>
          <button
            type="button"
            className="btn sec"
            onClick={() => fazer("ficar", `O navegador fica na ${atual}.`)}
            disabled={ocupado}
          >
            {`Ficar na ${atual}`}
          </button>
        </div>
        <p className="rodape-peca">
          {`Assinatura conferida: publicada pelo catálogo da Alice${publicada}. Dá para voltar para a ${atual} depois, num toque.`}
        </p>
        {aviso && (
          <p className="msg-form ruim" role="status">
            {aviso}
          </p>
        )}
      </div>
    </div>
  );
}

// --- No painel do navegador ----------------------------------------------------------------------------------

/** O topo do painel quando a peça parou: religando sozinha, ou não religou. Fora disso, ``null``. */
export function TopoDaPeca({
  peca,
  agir,
  anunciar,
}: {
  peca: PecaNavegador | null;
  agir: (a: AcaoPecaNavegador) => Promise<PecaNavegador>;
  anunciar: (t: string) => void;
}) {
  const est = estadoDaPeca(peca, null);
  if (!est || (est.qual !== "religando" && est.qual !== "nao_religou")) return null;
  const hora = horaDe(est.caiu);
  if (est.qual === "religando")
    return (
      <section className="nav-topo-peca" aria-live="polite">
        <div className="qual">
          <i aria-hidden="true" />
          <div>
            <p className="t">Religando o navegador</p>
            <p className="s">
              {`Ele parou${hora ? ` às ${hora}` : ""} e a Alice está religando sozinha, tentativa ${est.tentativa} de ${est.de}. Ações pedidas agora esperam ele voltar.`}
            </p>
          </div>
        </div>
      </section>
    );
  const emApp = typeof window !== "undefined" && "aliceApp" in window;
  return (
    <section className="nav-topo-peca">
      <div className="qual ruim">
        <i aria-hidden="true" />
        <div>
          <p className="t">O navegador não religou</p>
          <p className="s">
            {`Tentei ${est.de} vezes${hora ? ` desde ${hora}` : ""}. Sem ele, a Alice não abre sites; o resto da Alice segue normal.`}
          </p>
        </div>
      </div>
      <div className="botoes">
        <button
          type="button"
          className="btn"
          onClick={() =>
            agir("tentar").then(
              () => anunciar("Tentando religar o navegador."),
              (e) => anunciar(`Não consegui: ${erroDe(e)}`),
            )
          }
        >
          <Ic n="refresh" t={18} e="2" />
          Tentar de novo
        </button>
        {emApp && (
          <a className="btn sec" href="#/computador/registros/navegador">
            Ver o que houve
          </a>
        )}
      </div>
    </section>
  );
}

/** A parte "Esta peça", no fim do painel do navegador. */
export function EstaPeca({
  peca,
  agir,
  anunciar,
}: {
  peca: PecaNavegador | null;
  agir: (a: AcaoPecaNavegador, corpo?: { sim: boolean }) => Promise<PecaNavegador>;
  anunciar: (t: string) => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  if (!peca?.instalada) return null;
  async function fazer(acao: AcaoPecaNavegador, texto: string, corpo?: { sim: boolean }) {
    setOcupado(true);
    try {
      await agir(acao, corpo);
      anunciar(texto);
    } catch (e) {
      anunciar(`Não consegui: ${erroDe(e)}`);
    } finally {
      setOcupado(false);
    }
  }
  const conferido = peca.conferido_em ? quandoFoiConferido(peca.conferido_em) : "";
  return (
    <section className="esta-peca" aria-labelledby="esta-peca">
      <h2 id="esta-peca">Esta peça</h2>
      <ul>
        <li>
          <div className="info">
            <div className="t">{`Versão ${peca.versao ?? ""}`}</div>
            <div className="s">{`Do catálogo da Alice, assinatura conferida${conferido}.`}</div>
          </div>
          {peca.anterior && (
            <button
              type="button"
              className="como-link"
              disabled={ocupado || !!peca.trabalhando}
              onClick={() => fazer("voltar", `Voltando para a ${peca.anterior}.`)}
            >
              {`Voltar para a ${peca.anterior}`}
            </button>
          )}
        </li>
        <li>
          <div className="info">
            <div className="t" id="atualizar-sozinho">
              Atualizar sozinho quando nada muda para você
            </div>
            <div className="s">
              Correções entram sozinhas. Se a versão nova mudar o que ela pode fazer ou o tamanho do download, ela
              espera o seu sim.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            className="chave-peca"
            aria-checked={peca.atualizar_sozinha}
            aria-labelledby="atualizar-sozinho"
            disabled={ocupado}
            onClick={() =>
              fazer(
                "atualizar_sozinha",
                peca.atualizar_sozinha ? "Só atualiza com o seu sim." : "Correções entram sozinhas.",
                { sim: !peca.atualizar_sozinha },
              )
            }
          >
            <i aria-hidden="true" />
          </button>
        </li>
        <li>
          <div className="info">
            <div className="t">Desligar o navegador</div>
            <div className="s">
              Ela para de abrir sites e ele sai de Ligados. Continua neste computador e liga de novo na hora.
            </div>
          </div>
          <button
            type="button"
            className="btn sec"
            disabled={ocupado || !peca.ligada}
            onClick={() => fazer("desligar", "Navegador desligado.")}
          >
            <Ic n="ligar" t={18} e="2" />
            Desligar
          </button>
        </li>
        <li>
          <div className="info">
            <div className="t">Desinstalar</div>
            <div className="s">
              Apaga a peça e o Chrome da Alice, com as sessões dos sites em que você entrou. As regras de cada site
              ficam guardadas.
            </div>
          </div>
          <button
            type="button"
            className="texto-perigo"
            disabled={ocupado || !!peca.trabalhando}
            onClick={() =>
              fazer("desinstalar", "Desinstalando o navegador.").then(() => (location.hash = "#/conectores"))
            }
          >
            Desinstalar
          </button>
        </li>
      </ul>
    </section>
  );
}

function quandoFoiConferido(iso: string): string {
  const d = new Date(iso.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
  if (Number.isNaN(d.getTime())) return "";
  const hoje = new Date().toDateString() === d.toDateString();
  return `${hoje ? " hoje" : ` em ${dia(iso)}`} às ${horaDe(iso)}`;
}
