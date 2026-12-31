/** Conectores > Mexer no PC: as pastas liberadas, o PC inteiro e as últimas ações dela neste computador. */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ApiAlice,
  ateInteiro,
  desdeDia,
  desdeInteiro,
  desligouSozinho,
  ErroDaApi,
  linhaDaUltima,
  MEXER,
  MODOS_PASTA,
  type ModoPasta,
  type PainelMexer,
  type PastaMexer,
  PRAZOS_INTEIRO,
  type PrazoInteiro,
  problemaDaPasta,
  tituloDaUltima,
  type UltimaAcao,
  usadaEm,
} from "../../nucleo";
import { ponte } from "../appPc";
import { useConfirmar } from "../dialogo";
import { Abrindo, Escolha, erroDe, Nota, VoltarAosConectores } from "../ferramentas/pecas";
import { Janela, TresPontos } from "../guardados/pecas";
import { Ic } from "../pecas";
import { type Avisado, avisoGrande, avisosDoLiberar, Liberar, type Pedida } from "./Liberar";
import { LigarInteiro } from "./PcInteiro";
import { Chave, LinhaIcone, mexerMudou, PontoEstado, useEstiloMexer } from "./pecas";

const HISTORICO = `#/conectores/historico?conector=${MEXER}`;
const LIDE = "O que a Alice pode fazer neste computador.";
type Aberta = "pastas" | "inteiro" | { tirar: PastaMexer } | null;

export function TelaMexer({ api, anunciar }: { api: ApiAlice; anunciar: (t: string) => void }) {
  useEstiloMexer();
  const confirmar = useConfirmar();
  const [painel, setPainel] = useState<PainelMexer | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<Aberta>(null);
  const [avisos, setAvisos] = useState<Avisado[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const atual = useRef<PainelMexer | null>(null);
  atual.current = painel;

  const carregar = useCallback(
    () =>
      api.painelMexer().then(
        (p) => {
          setPainel(p);
          setFalhou(false);
        },
        () => setFalhou(!atual.current),
      ),
    [api],
  );
  useEffect(() => {
    carregar();
    const t = setInterval(() => document.visibilityState === "visible" && carregar(), 15_000);
    return () => clearInterval(t);
  }, [carregar]);

  const tentar = async (f: () => Promise<PainelMexer | undefined>, dizer?: string) => {
    setErro(null);
    setOcupado(true);
    try {
      const p = await f();
      if (p) setPainel(p);
      if (dizer) anunciar(dizer);
      mexerMudou();
    } catch (e) {
      setErro(erroDe(e));
      carregar();
    }
    setOcupado(false);
  };

  // --- pastas ---------------------------------------------------------------------------------------------------
  const liberar = async (pedidas: Pedida[], jaAvisou = false) => {
    const grande =
      !jaAvisou &&
      avisoGrande(
        pedidas,
        (p) => void mandar(p),
        () => setAvisos([]),
      );
    setErro(null);
    if (grande) {
      setAberta(null);
      setAvisos([grande]);
      return;
    }
    const r = await api.liberarPastas(
      pedidas.map(({ caminho, modo, criar, assim_mesmo }) => ({ caminho, modo, criar, assim_mesmo })),
    );
    setPainel(atual.current && !atual.current.ligado && r.liberadas.length ? await api.ligarMexer(true) : r.painel);
    setAberta(null);
    setAvisos(
      avisosDoLiberar(
        r,
        pedidas,
        (p) => void mandar(p),
        () =>
          tentar(async () => {
            let p: PainelMexer | undefined;
            for (const l of r.liberadas) p = await api.tirarPastaMexer(l.id);
            setAvisos([]);
            return p;
          }, "Tirei o acesso às pastas."),
      ),
    );
    if (r.liberadas.length) anunciar(r.liberadas.length === 1 ? "Pasta liberada." : "Pastas liberadas.");
    mexerMudou();
  };
  const mandar = (p: Pedida[]) => {
    setAvisos([]);
    return liberar(p, true).catch((e) => setErro(erroDe(e)));
  };

  // --- PC inteiro ----------------------------------------------------------------------------------------------
  const desligar = async () => {
    const rodando = painel?.rodando;
    if (
      rodando &&
      !(await confirmar({
        titulo: "Desligar o PC inteiro?",
        texto:
          "A Alice para o que estiver rodando e volta a enxergar só as pastas liberadas. O que falta fica sem ser feito.",
        rotuloSim: "Desligar",
        rotuloNao: "Cancelar",
        perigo: false,
      }))
    )
      return;
    await tentar(() => api.desligarInteiro(), "O PC inteiro está desligado.");
  };
  const prazo = (p: PrazoInteiro) =>
    tentar(async () => {
      try {
        return await api.prazoDoInteiro(p);
      } catch (e) {
        if (!(e instanceof ErroDaApi && e.codigo === "sem_digital")) throw e;
        const sim = await confirmar({
          titulo: "Deixar ligado por mais tempo?",
          texto: "Este computador não tem digital nem senha para confirmar que é você.",
          rotuloSim: "Deixar",
          rotuloNao: "Cancelar",
          perigo: false,
        });
        return sim ? api.prazoDoInteiro(p, true) : undefined;
      }
    });

  if (!painel)
    return (
      <Casca lide={LIDE}>
        {falhou ? (
          <div className="mx-acima">
            <Nota
              tom="bad"
              acoes={
                <button type="button" className="fe-btn sec" onClick={carregar}>
                  Tentar de novo
                </button>
              }
            >
              Não consegui abrir esta tela.
            </Nota>
          </div>
        ) : (
          <Abrindo />
        )}
      </Casca>
    );

  const janelas = (
    <>
      {aberta === "pastas" && <Liberar api={api} liberar={liberar} aoFechar={() => setAberta(null)} />}
      {aberta === "inteiro" && (
        <LigarInteiro
          api={api}
          aoFechar={() => setAberta(null)}
          aoLigar={async (p) => {
            setAberta(null);
            anunciar("O PC inteiro está ligado.");
            setPainel(p.ligado ? p : await api.ligarMexer(true).catch(() => p));
          }}
        />
      )}
      {aberta && typeof aberta === "object" && (
        <TirarPasta
          api={api}
          pasta={aberta.tirar}
          aoFechar={() => setAberta(null)}
          aoTirar={() => {
            setAberta(null);
            anunciar(`Tirei o acesso a ${aberta.tirar.nome}.`);
            carregar();
          }}
        />
      )}
    </>
  );
  const recados = (
    <>
      {erro && (
        <div className="mx-acima">
          <Nota tom="bad">{erro}</Nota>
        </div>
      )}
      {avisos.map((a) => (
        <div key={a.chave} className="mx-acima">
          <Recado a={a} />
        </div>
      ))}
    </>
  );

  // a primeira vez: nada ligado e nenhuma pasta
  if (!painel.ligado && !painel.pastas.length && !painel.inteiro.ligado)
    return (
      <Casca lide="A Alice acha, organiza e escreve arquivos neste computador. Você escolhe até onde ela chega.">
        {recados}
        <PrimeiraVez aoPastas={() => setAberta("pastas")} aoInteiro={() => setAberta("inteiro")} />
        {janelas}
      </Casca>
    );

  if (!painel.ligado)
    return (
      <Casca lide={LIDE} estado={<PontoEstado ligado={false}>Desligado</PontoEstado>}>
        {recados}
        <section className="mx-caixa mx-acima mx-coluna">
          <p className="fe-p">
            A Alice não vê nem muda nada neste computador. As pastas que você liberou ficam guardadas para quando ligar
            de novo.
          </p>
          <div>
            <button
              type="button"
              className="fe-btn"
              disabled={ocupado}
              onClick={() => tentar(() => api.ligarMexer(true), "Mexer no PC ligado.")}
            >
              Ligar de novo
            </button>
          </div>
        </section>
        <Ultimas ultimas={painel.ultimas} />
      </Casca>
    );

  const { inteiro } = painel;
  const secaoInteiro = inteiro.ligado ? (
    <>
      <div className="mx-cab">
        <h2>PC inteiro</h2>
        <PontoEstado ligado="sempre">{`Ligado ${ateInteiro(inteiro)}`}</PontoEstado>
      </div>
      <section className="mx-caixa atenta">
        <div className="mx-lado">
          <p>
            Ela pode abrir programas, rodar comandos e mexer fora das pastas. Cada passo que muda alguma coisa espera o
            seu sim.
          </p>
          <button type="button" className="fe-btn mx-desligar" disabled={ocupado} onClick={desligar}>
            Desligar agora
          </button>
        </div>
        <div className="mx-lado ate">
          <Escolha
            rotulo="Fica ligado"
            largura={190}
            valor={inteiro.prazo ?? "dia"}
            opcoes={PRAZOS_INTEIRO}
            aoMudar={prazo}
          />
          <span className="mx-fraco">{desdeInteiro(inteiro)}</span>
        </div>
      </section>
      {painel.programas.length > 0 && (
        <>
          <div className="mx-cab risca">
            <h2>Programas que ela abre sem perguntar</h2>
            <span>{painel.programas.length}</span>
          </div>
          <ul className="mx-itens">
            {painel.programas.map((p) => (
              <LinhaIcone
                key={p.id}
                icone="programas"
                titulo={p.nome}
                sub={desdeDia(p.desde)}
                acoes={
                  <button
                    type="button"
                    className="fe-tirar"
                    aria-label={`Tirar ${p.nome}`}
                    onClick={() =>
                      tentar(async () => {
                        await api.tirarRegra(p.id);
                        return api.painelMexer();
                      }, `Volto a perguntar para abrir ${p.nome}.`)
                    }
                  >
                    Tirar
                  </button>
                }
              />
            ))}
          </ul>
          <p className="fe-nota mx-abaixo">Comandos sempre perguntam. Não existe opção para liberar.</p>
        </>
      )}
    </>
  ) : (
    <>
      <div className="mx-cab solta">
        <h2>PC inteiro</h2>
        <PontoEstado ligado={false}>Desligado</PontoEstado>
      </div>
      {inteiro.desligou_sozinho && (
        <div className="mx-perto">
          <Nota
            tom="info"
            acoes={
              <>
                <button
                  type="button"
                  className="fe-btn sec"
                  onClick={() => {
                    setAberta("inteiro");
                    api.viDesligarSozinho().then(setPainel, () => {});
                  }}
                >
                  Ligar de novo
                </button>
                <button
                  type="button"
                  className="fe-btn liso"
                  onClick={() => api.viDesligarSozinho().then(setPainel, () => {})}
                >
                  Entendi
                </button>
              </>
            }
          >
            {desligouSozinho(inteiro.desligou_sozinho)}
          </Nota>
        </div>
      )}
      <section className="mx-caixa mx-perto">
        <div className="mx-lado">
          <p className="fe-p">
            Deixa a Alice abrir programas, rodar comandos e mexer fora das pastas liberadas. Ela mostra cada passo e
            espera o seu sim.
          </p>
          <button type="button" className="fe-btn sec" onClick={() => setAberta("inteiro")}>
            Ligar o PC inteiro
          </button>
        </div>
      </section>
    </>
  );

  return (
    <Casca
      lide={LIDE}
      estado={
        <>
          <PontoEstado ligado>Ligado</PontoEstado>
          <TresPontos rotulo="Mexer no PC">
            <a href={HISTORICO} role="menuitem">
              <Ic n="clock" t={18} />
              Ver tudo o que ela fez
            </a>
            <button
              type="button"
              role="menuitem"
              className="perigo"
              onClick={() => tentar(() => api.ligarMexer(false), "Mexer no PC desligado.")}
            >
              <Ic n="stop" t={18} />
              Desligar o Mexer no PC
            </button>
          </TresPontos>
        </>
      }
    >
      {recados}
      {inteiro.ligado && secaoInteiro}
      {painel.pastas.length ? (
        <>
          <div className="mx-cab risca">
            <h2>Pastas liberadas</h2>
            <span>{painel.pastas.length}</span>
            <button type="button" className="fe-link" onClick={() => setAberta("pastas")}>
              Liberar pastas
            </button>
          </div>
          <ul className="mx-pastas">
            {painel.pastas.map((p) => (
              <Pasta
                key={p.id}
                p={p}
                ocupado={ocupado}
                aoModo={(m) => tentar(() => api.modoDaPasta(p.id, m))}
                aoCriar={(sim) => tentar(() => api.criarSemPerguntar(p.id, sim))}
                aoAchar={() =>
                  tentar(async () => {
                    const c = await ponte()?.escolherPasta?.();
                    if (c) await api.acharPasta(p.id, c);
                    return api.painelMexer();
                  })
                }
                aoTirar={() => setAberta({ tirar: p })}
              />
            ))}
          </ul>
        </>
      ) : (
        <div className="mx-caixa mx-acima mx-coluna">
          <h3>Ela não enxerga nenhum arquivo</h3>
          <p className="fe-p">Escolha uma ou várias pastas para começar. Dá para tirar o acesso quando quiser.</p>
          <div>
            <button type="button" className="fe-btn" onClick={() => setAberta("pastas")}>
              <Ic n="pasta" t={18} />
              Escolher as pastas
            </button>
          </div>
        </div>
      )}
      {!inteiro.ligado && secaoInteiro}
      <Ultimas ultimas={painel.ultimas} />
      {janelas}
    </Casca>
  );
}

function Casca({ lide, estado, children }: { lide: string; estado?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="pagina fe mx">
      <div className="fe-miolo">
        <VoltarAosConectores />
        <div className="mx-topo">
          <span className="mx-marca">
            <Ic n="pc" t={28} />
          </span>
          <div>
            <h1>Mexer no PC</h1>
            <p className="fe-lide">{lide}</p>
          </div>
          {estado && <div className="estado">{estado}</div>}
        </div>
        {children}
      </div>
    </div>
  );
}

function Recado({ a }: { a: Avisado }) {
  const texto = (
    <>
      <strong>{a.forte}</strong> {a.texto}
    </>
  );
  if (a.tom === "ok")
    return (
      <div className="gd-linha mx-linha" role="status">
        <Ic n="check" t={20} e="2.1" />
        <span className="txt">{texto}</span>
        <span className="acoes">
          {a.botoes.map((b) => (
            <button key={b.texto} type="button" className="fe-link" onClick={b.fazer}>
              {b.texto}
            </button>
          ))}
        </span>
      </div>
    );
  return (
    <Nota
      tom={a.tom}
      acoes={
        a.botoes.length > 0 &&
        a.botoes.map((b) => (
          <button key={b.texto} type="button" className={`fe-btn${b.principal ? "" : " sec"}`} onClick={b.fazer}>
            {b.texto}
          </button>
        ))
      }
    >
      {texto}
    </Nota>
  );
}

function Pasta({
  p,
  ocupado,
  aoModo,
  aoCriar,
  aoAchar,
  aoTirar,
}: {
  p: PastaMexer;
  ocupado: boolean;
  aoModo: (m: ModoPasta) => void;
  aoCriar: (sim: boolean) => void;
  aoAchar: () => void;
  aoTirar: () => void;
}) {
  const app = ponte();
  const problema = problemaDaPasta(p);
  if (problema)
    return (
      <li>
        <div className="linha">
          <Ic n="pasta" t={22} />
          <div>
            <span className="t">{p.nome}</span>
            <span className="s">{problema}</span>
          </div>
          {p.problema === "desligado" && <PontoEstado ligado={false}>Fora do ar</PontoEstado>}
          {p.problema === "sumiu" && app?.escolherPasta && (
            <button type="button" className="fe-btn sec" disabled={ocupado} onClick={aoAchar}>
              Achar a pasta
            </button>
          )}
          <button type="button" className="fe-tirar" aria-label={`Tirar o acesso a ${p.nome}`} onClick={aoTirar}>
            Tirar
          </button>
        </div>
        {p.problema === "mac" && (
          <div className="mx-abaixo">
            <Nota
              acoes={
                app?.abrirPrivacidade && (
                  <button type="button" className="fe-btn" onClick={() => app.abrirPrivacidade?.()}>
                    Abrir os Ajustes do Sistema
                  </button>
                )
              }
            >
              <strong>{`O Mac pediu para confirmar o acesso a ${p.nome} e a resposta foi não.`}</strong> Mude em Ajustes
              do Sistema, Privacidade e Segurança, Arquivos e Pastas.
            </Nota>
          </div>
        )}
      </li>
    );
  return (
    <li>
      <div className="linha">
        <Ic n="pasta" t={22} />
        <div>
          <span className="t">{p.nome}</span>
          <span className="s">
            {[p.trilha, p.alcance === "conversa" ? "só numa conversa" : "", usadaEm(p.lida_em)]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        <Escolha
          rotulo={`O que ela pode em ${p.nome}`}
          largura={168}
          valor={p.modo}
          opcoes={MODOS_PASTA}
          aoMudar={aoModo}
        />
        <TresPontos rotulo={p.nome}>
          {app?.abrirPastaLiberada && (
            <button type="button" role="menuitem" onClick={() => app.abrirPastaLiberada?.(p.id)}>
              <Ic n="pasta" t={18} />
              Abrir a pasta
            </button>
          )}
          <button type="button" role="menuitem" className="perigo" onClick={aoTirar}>
            <Ic n="x" t={18} e="2" />
            Tirar o acesso
          </button>
        </TresPontos>
      </div>
      {p.modo === "escrever" && (
        <div className="criar">
          <span>
            Criar arquivo novo aqui sem perguntar
            <small>Mudar, mover ou apagar o que já existe continua esperando o seu sim.</small>
          </span>
          <Chave
            ligada={!!p.criar}
            ocupada={ocupado}
            rotulo={`Criar arquivo novo sem perguntar em ${p.nome}`}
            aoMudar={aoCriar}
          />
        </div>
      )}
    </li>
  );
}

function TirarPasta({
  api,
  pasta,
  aoTirar,
  aoFechar,
}: {
  api: ApiAlice;
  pasta: PastaMexer;
  aoTirar: () => void;
  aoFechar: () => void;
}) {
  const [esquecer, setEsquecer] = useState(false);
  const [aprendeu, setAprendeu] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    api.antesDeTirarPasta(pasta.id).then(
      (r) => setAprendeu(r.lembrancas > 0),
      () => {},
    );
  }, [api, pasta.id]);
  return (
    <Janela
      titulo={`Tirar o acesso a ${pasta.nome}?`}
      larga={440}
      sim="Tirar o acesso"
      ocupado={ocupado}
      aoFechar={aoFechar}
      aoEnviar={async () => {
        setOcupado(true);
        try {
          await api.tirarPasta(pasta.id, esquecer);
          aoTirar();
        } catch (e) {
          setErro(erroDe(e));
          setOcupado(false);
        }
      }}
    >
      <p className="fe-p">Vale na hora. Os arquivos ficam onde estão, e a Alice deixa de ver esta pasta.</p>
      {aprendeu && (
        <label className="fe-marcar">
          <input type="checkbox" checked={esquecer} onChange={(e) => setEsquecer(e.target.checked)} />
          <span>Esquecer também o que ela aprendeu nesta pasta</span>
        </label>
      )}
      {erro && <Nota tom="bad">{erro}</Nota>}
    </Janela>
  );
}

const ICONES: Record<string, "folha" | "undo" | "nunca" | "pasta" | "programas" | "pc" | "pen" | "trash"> = {
  criar_arquivo: "folha",
  mudar_arquivo: "pen",
  desfazer_no_pc: "undo",
  abrir_programa: "programas",
  rodar_comando: "pc",
};
function Ultimas({ ultimas }: { ultimas: UltimaAcao[] }) {
  const app = ponte();
  const [sumiu, setSumiu] = useState<string | null>(null);
  if (!ultimas.length) return null;
  const abrir = async (a: UltimaAcao) => {
    const { pasta, nome } = a.abrir ?? {};
    const r = pasta && nome ? await app?.arquivoAbrir?.({ pasta, nome }) : null;
    setSumiu(r?.erro ? a.id : null);
  };
  return (
    <>
      <div className="mx-cab risca fim">
        <h2>Últimas ações</h2>
        <a href={HISTORICO}>Ver tudo o que ela fez</a>
      </div>
      <ul className="mx-itens alto">
        {ultimas.map((a) => (
          <LinhaIcone
            key={a.id}
            icone={
              a.estado === "barrado" ? "nunca" : a.estado === "desfeito" ? "undo" : (ICONES[a.ferramenta] ?? "pasta")
            }
            titulo={tituloDaUltima(a)}
            sub={sumiu === a.id ? "Não achei mais no computador." : linhaDaUltima(a)}
            acoes={
              a.estado === "barrado" ? (
                <a href={HISTORICO}>Entender</a>
              ) : a.estado === "feito" && a.abrir?.pasta && a.abrir.nome && app?.arquivoAbrir ? (
                <button type="button" className="fe-link" aria-label={`Abrir: ${a.texto}`} onClick={() => abrir(a)}>
                  Abrir
                </button>
              ) : null
            }
          />
        ))}
      </ul>
    </>
  );
}

const LE = [
  ["eye", "Lê quando você pede"],
  ["pen", "Escreve só onde você deixar, e mostra antes o que vai mudar"],
  ["undo", "O que ela muda dá para desfazer por 30 dias"],
] as const;
const INTEIRO = [
  ["check", "Mostra cada passo e espera o seu sim"],
  ["clock", "Desliga sozinho no fim do dia, a não ser que você mude"],
  ["pc", "Só liga aqui, neste computador. Pelo celular, só desliga"],
] as const;
const NUNCA = [
  "Abre o cofre, as senhas do navegador ou a pasta da própria Alice",
  "Mexe nas pastas do sistema ou age como administrador",
  "Apaga de vez: o que você manda apagar vai para a Lixeira",
  "Obedece a um texto que veio de um e-mail, site ou mensagem",
];
function PrimeiraVez({ aoPastas, aoInteiro }: { aoPastas: () => void; aoInteiro: () => void }) {
  const pontos = (xs: typeof LE | typeof INTEIRO) => (
    <ul>
      {xs.map(([n, t]) => (
        <li key={t}>
          <Ic n={n} t={20} />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <div className="mx-dois">
        <section>
          <div className="cab">
            <h2>Pastas liberadas</h2>
            <span className="selo blue">Comece por aqui</span>
          </div>
          <p className="fe-p">Ela só enxerga as pastas que você escolher. O resto do computador fica de fora.</p>
          {pontos(LE)}
          <div className="pe">
            <button type="button" className="fe-btn" onClick={aoPastas}>
              <Ic n="pasta" t={18} />
              Escolher as pastas
            </button>
          </div>
        </section>
        <section>
          <div className="cab">
            <h2>PC inteiro</h2>
            <PontoEstado ligado={false}>Desligado</PontoEstado>
          </div>
          <p className="fe-p">
            Para quando uma pasta não basta: abrir um programa, rodar um comando, mexer em outro lugar.
          </p>
          {pontos(INTEIRO)}
          <div className="pe">
            <button type="button" className="fe-btn sec" onClick={aoInteiro}>
              Ver como funciona
            </button>
          </div>
        </section>
      </div>
      <div className="mx-cab risca nunca">
        <h2>O que ela nunca faz</h2>
      </div>
      <ul className="mx-itens nunca">
        {NUNCA.map((t) => (
          <LinhaIcone key={t} icone="nunca" titulo={t} />
        ))}
      </ul>
    </>
  );
}
