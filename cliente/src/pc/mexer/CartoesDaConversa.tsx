/** Embaixo de uma resposta: o que ela quer mexer no PC, o que mexeu e os avisos de quando não deu. */
import { useEffect, useState } from "react";
import { useAcaoMexer, usePedidoMexer } from "../../comum/useMexer";
import {
  type AcaoMexer,
  type ApiAlice,
  andandoMexer,
  type CartaoMexer,
  dadosFerramenta,
  depoisDoNao,
  emDestaque,
  fraseDoFeito,
  linhaDoGrupo,
  type Previa,
  parouNoArquivo,
  quemFicou,
  soVolta,
  type TelaDoPedido,
  tituloDoFeito,
  voceDeixou,
  voltouTudo,
} from "../../nucleo";
import { useArquivos } from "../arquivos/contexto";
import { Papel, Tabela } from "../arquivos/pecas";
import { Nota, Resumo } from "../ferramentas/pecas";
import { Onda } from "../icones";
import { Ic } from "../pecas";
import { LigarInteiro } from "./PcInteiro";
import { FolhaDoNome, PedidoDoMexer, TextoDoArquivo } from "./Pedido";
import { useEstiloMexer } from "./pecas";

type NaConversa = { escrever: (t: string) => void; dizer: (t: string) => void };

/** Pedidos e resultados ficam também nas respostas antigas; os avisos só valem na última. */
export function CartoesDoMexer({
  cartoes,
  ultima,
  conversa,
}: {
  cartoes: CartaoMexer[];
  ultima: boolean;
  conversa: NaConversa;
}) {
  useEstiloMexer();
  const { api } = useArquivos();
  return cartoes.map((c) =>
    c.tipo === "mexer_pedido" ? (
      <PedidoNaConversa key={c.id} api={api} id={c.pedido} conversa={conversa} />
    ) : c.tipo === "mexer_feito" ? (
      <AcaoFeita key={c.id} api={api} id={c.acao} conversa={conversa} semSim />
    ) : ultima ? (
      <Aviso key={c.id} api={api} c={c} conversa={conversa} />
    ) : null,
  );
}

const Erro = ({ children }: { children: React.ReactNode }) => (
  <span className="gd-ajuda ruim" role="alert">
    <Ic n="alert" t={16} e="2" />
    {children}
  </span>
);

function Linha({
  icone,
  verde,
  larga,
  children,
  acoes,
}: {
  icone: Parameters<typeof Ic>[0]["n"];
  verde?: boolean;
  larga?: boolean;
  children: React.ReactNode;
  acoes?: React.ReactNode;
}) {
  return (
    <div className={`gd-linha mx-linha${verde ? "" : " neutra"}${larga ? " larga" : ""}`}>
      <Ic n={icone} t={20} e={icone === "check" || icone === "x" ? "2.1" : undefined} />
      <span className="txt">{children}</span>
      <span className="acoes">{acoes}</span>
    </div>
  );
}

const Link = ({
  onClick,
  desligado,
  children,
}: {
  onClick: () => void;
  desligado?: boolean;
  children: React.ReactNode;
}) => (
  <button type="button" className="fe-link" disabled={desligado} onClick={onClick}>
    {children}
  </button>
);

function PedidoNaConversa({ api, id, conversa }: { api: ApiAlice; id: string; conversa: NaConversa }) {
  const { p, tela, fase, sumiu, erro, ocupado, aprovar, recusar, deNovo, parar } = usePedidoMexer(api, id);
  const [vendo, setVendo] = useState(false);
  if (sumiu || !p || !tela) return null;
  const d = dadosFerramenta(p);
  let miolo: React.ReactNode = null;
  if (fase === "feito" || (p.acao && fase !== "fazendo" && fase !== "falhou" && fase !== "espera" && fase !== "mudou"))
    return p.acao ? <AcaoFeita api={api} id={p.acao.id} tela={tela} conversa={conversa} /> : null;
  if (fase === "mudou" && !vendo)
    miolo = (
      <Nota
        acoes={
          <>
            <button type="button" className="fe-btn" onClick={() => setVendo(true)}>
              {tela.tipo === "plano" ? "Ver o plano novo" : "Ver a mudança nova"}
            </button>
            <button type="button" className="fe-btn sec" disabled={ocupado} onClick={recusar}>
              Cancelar
            </button>
          </>
        }
      >
        <Resumo texto={d?.mudou ?? ""} />
      </Nota>
    );
  else if (fase === "espera" || fase === "mudou")
    miolo = (
      <PedidoDoMexer
        // o núcleo refez o plano: as marcas começam de novo
        key={d?.marca}
        p={p}
        t={tela}
        acoes={{ aprovar, recusar: () => void recusar(), ocupado, ...conversa }}
      />
    );
  else if (fase === "fazendo") {
    const andou = p.acao?.progresso?.em;
    miolo = (
      <div className="mx-coluna">
        <div className="mx-andando" role="status">
          <Onda />
          <span>{andandoMexer(tela, p.acao)}</span>
        </div>
        {tela.tipo === "comando" && andou && <pre className="mx-pre curto">{andou}</pre>}
        {(tela.tipo === "plano" || tela.tipo === "comando") && (
          <div>
            <button type="button" className="fe-btn sec" disabled={ocupado} onClick={() => void parar()}>
              Parar
            </button>
          </div>
        )}
        {tela.tipo === "plano" && <p className="fe-nota">Se você parar, o que já foi movido fica, com Desfazer.</p>}
      </div>
    );
  } else if (fase === "falhou") {
    const [forte, resto] = emDestaque(`${(p.falha ?? "Não deu certo").replace(/\.$/, "")}.`);
    miolo = (
      <Nota
        tom="bad"
        acoes={
          <button type="button" className="fe-btn sec" disabled={ocupado} onClick={() => void deNovo()}>
            Tentar de novo
          </button>
        }
      >
        <strong>{`${forte[0].toUpperCase()}${forte.slice(1)}`}</strong> {resto}
      </Nota>
    );
  } else
    miolo = (
      <Linha icone={fase === "venceu" ? "clock" : "x"}>
        {fase === "venceu"
          ? "Este pedido venceu e não foi feito. Se ainda quiser, é só pedir de novo."
          : depoisDoNao(tela)}
      </Linha>
    );
  return (
    <div className="mx-cartao">
      {miolo}
      {erro && <Erro>{erro}</Erro>}
    </div>
  );
}

// --- o que ela fez ------------------------------------------------------------------------------------------------

function AcaoFeita({
  api,
  id,
  tela,
  conversa,
  semSim,
}: {
  api: ApiAlice;
  id: string;
  tela?: TelaDoPedido;
  conversa: NaConversa;
  /** ele tinha deixado antes: a linha "que você deixou sem perguntar" já está em cima da resposta */
  semSim?: boolean;
}) {
  const f = useAcaoMexer(api, id);
  const { a } = f;
  const { app } = useArquivos();
  const [perguntando, setPerguntando] = useState(false);
  const [recado, setRecado] = useState<string | null>(null);
  if (f.sumiu || !a) return null;

  const desfazer = () => (a.nao_voltam && a.voltam ? setPerguntando(true) : void f.desfazer());
  const abrirGrupo = async (i: number) => {
    const r = await app?.abrirDoMexer?.(a.id, i).catch(() => ({ erro: "sumiu" }));
    setRecado(r?.erro ? "Não achei mais essa pasta no computador." : null);
  };
  const daPasta = a.abrir?.pasta && a.abrir.nome ? { pasta: a.abrir.pasta, nome: a.abrir.nome } : null;
  const abrir = async () => {
    const r = daPasta && (await app?.arquivoAbrir?.(daPasta).catch(() => ({ erro: "nao_abriu" })));
    setRecado(r?.erro ? "Não consegui abrir este arquivo agora." : null);
  };
  const obsidian = () =>
    void api.abrirNoObsidian(a.id).then(
      () => setRecado(null),
      (e: Error) => setRecado(e.message),
    );
  const refazer = (
    <Link desligado={f.ocupado} onClick={() => void f.refazer()}>
      Refazer
    </Link>
  );

  let miolo: React.ReactNode;
  if (a.estado === "fazendo")
    miolo = (
      <div className="mx-coluna">
        <div className="mx-andando" role="status">
          <Onda />
          <span>{andandoMexer(tela ?? null, a)}</span>
        </div>
        <div>
          <button type="button" className="fe-btn sec" onClick={() => void f.parar()}>
            Parar
          </button>
        </div>
      </div>
    );
  else if (perguntando && a.estado !== "desfeito") {
    const [forte, resto] = soVolta(a);
    miolo = (
      <Nota
        acoes={
          <>
            <button
              type="button"
              className="fe-btn"
              disabled={f.ocupado}
              onClick={() => {
                setPerguntando(false);
                void f.desfazer();
              }}
            >
              {`Voltar os ${a.voltam}`}
            </button>
            <button type="button" className="fe-btn sec" onClick={() => setPerguntando(false)}>
              Cancelar
            </button>
          </>
        }
      >
        <strong>{forte}</strong> {resto}
      </Nota>
    );
  } else if (a.ferramenta === "desfazer_no_pc")
    miolo =
      a.estado === "desfeito" ? (
        <Linha icone="check">Refiz o que eu tinha desfeito.</Linha>
      ) : (
        <Linha icone="undo" larga acoes={refazer}>
          <Resumo texto={a.fez || a.texto} />
        </Linha>
      );
  else if (a.estado === "desfeito")
    miolo = (
      <Linha icone="undo" acoes={refazer}>
        {voltouTudo(a)}
      </Linha>
    );
  else if (a.saida)
    miolo = <Comando a={a} abrir={app?.abrirDoMexer ? () => abrirGrupo(0) : null} conversa={conversa} />;
  else if (a.ferramenta === "arrumar")
    miolo = a.abrir?.parou ? (
      <Linha
        icone="pause"
        acoes={
          <>
            <Link desligado={f.ocupado} onClick={() => void f.continuar()}>
              Continuar
            </Link>
            {a.pode_desfazer && (
              <Link desligado={f.ocupado} onClick={desfazer}>
                {`Desfazer os ${a.grupos.reduce((n, g) => n + g.nomes.length, 0)}`}
              </Link>
            )}
          </>
        }
      >
        {parouNoArquivo(a)}
      </Linha>
    ) : (
      <>
        <p className="mx-deixou">
          <Ic n="check" t={15} e="2.2" />
          {voceDeixou(a)}
        </p>
        {a.ficaram.length > 0 && <p className="alice-texto">{fraseDoFeito(a)}</p>}
        <Arrumou
          a={a}
          ocupado={f.ocupado}
          abrir={app?.abrirDoMexer ? abrirGrupo : null}
          desfazer={desfazer}
          deNovo={() => void f.continuar()}
        />
      </>
    );
  else if (a.ferramenta === "criar_arquivo" && daPasta)
    miolo = (
      <>
        {!semSim && a.aprovado_em && (
          <p className="mx-deixou">
            <Ic n="check" t={15} e="2.2" />
            {voceDeixou(a)}
          </p>
        )}
        <Criou
          api={api}
          a={a}
          alvo={daPasta}
          ocupado={f.ocupado}
          abrir={a.obsidian && app ? obsidian : app?.arquivoAbrir ? abrir : null}
          desfazer={desfazer}
        />
      </>
    );
  else
    miolo = (
      <Linha
        icone="check"
        verde
        acoes={
          <>
            {a.ferramenta === "mudar_arquivo" && app?.arquivoAbrir && daPasta && (
              <Link onClick={a.obsidian ? obsidian : abrir}>{a.obsidian ? "Abrir no Obsidian" : "Abrir"}</Link>
            )}
            {a.pode_desfazer && (
              <Link desligado={f.ocupado} onClick={desfazer}>
                Desfazer
              </Link>
            )}
          </>
        }
      >
        <Resumo texto={a.fez || a.texto} />
      </Linha>
    );
  return (
    <div className="mx-cartao">
      {miolo}
      {(f.erro || recado) && <Erro>{f.erro ?? recado}</Erro>}
    </div>
  );
}

function Arrumou({
  a,
  ocupado,
  abrir,
  desfazer,
  deNovo,
}: {
  a: AcaoMexer;
  ocupado: boolean;
  abrir: ((grupo: number) => void) | null;
  desfazer: () => void;
  deNovo: () => void;
}) {
  const [quais, setQuais] = useState(false);
  const [forte, resto] = quemFicou(a);
  return (
    <section className="mx-feito" aria-label="O que a Alice arrumou">
      <div className="topo">
        <Ic n="check" t={22} e="2.2" />
        <h3>{tituloDoFeito(a)}</h3>
        {a.pode_desfazer && (
          <button type="button" className="fe-btn sec" disabled={ocupado} onClick={desfazer}>
            Desfazer tudo
          </button>
        )}
      </div>
      <ul className="mx-itens">
        {a.grupos.map((g, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: grupos na ordem em que foram feitos
          <li key={i} className="mx-item">
            <Ic n={g.op === "lixeira" ? "trash" : "pasta"} t={22} />
            <div>
              <span className="t">{linhaDoGrupo(g)}</span>
              {g.op === "lixeira" && quais && <span className="s">{g.nomes.join(", ")}</span>}
            </div>
            <span className="mx-acoes">
              {g.op === "lixeira" ? (
                <Link onClick={() => setQuais(!quais)}>{quais ? "Esconder" : "Ver quais"}</Link>
              ) : (
                g.abre && abrir && <Link onClick={() => abrir(i)}>Abrir a pasta</Link>
              )}
            </span>
          </li>
        ))}
      </ul>
      {a.ficaram.length > 0 && (
        <div className="ficou">
          <Ic n="alert" t={22} />
          <p>
            <strong>{forte}</strong> {resto}
          </p>
          <Link desligado={ocupado} onClick={deNovo}>
            Tentar de novo
          </Link>
        </div>
      )}
    </section>
  );
}

function Criou({
  api,
  a,
  alvo,
  ocupado,
  abrir,
  desfazer,
}: {
  api: ApiAlice;
  a: AcaoMexer;
  alvo: { pasta: string; nome: string };
  ocupado: boolean;
  abrir: (() => void) | null;
  desfazer: () => void;
}) {
  const { abrir: ver } = useArquivos();
  const [previa, setPrevia] = useState<Previa | null>(null);
  const { pasta, nome } = alvo;
  useEffect(() => {
    let vivo = true;
    api.previaDaPasta(pasta, nome).then(
      (p) => vivo && setPrevia(p),
      () => {}, // sem prévia, o cartão fica só com o nome
    );
    return () => {
      vivo = false;
    };
  }, [api, pasta, nome]);
  const curto = nome.split("/").pop() ?? nome;
  return (
    <section className="mx-criou" aria-label={`Arquivo no computador: ${curto}`}>
      <div className="topo">
        <FolhaDoNome nome={curto} t={34} />
        <div>
          <h3>{curto}</h3>
          <span>
            {a.onde.split(" › ").map((x, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: pastas na ordem do caminho
              <span key={i}>
                {i > 0 && <i aria-hidden="true">›</i>}
                {x}
              </span>
            ))}
          </span>
        </div>
        {abrir && (
          <button type="button" className="fe-btn" onClick={abrir}>
            {a.obsidian ? "Abrir no Obsidian" : "Abrir"}
          </button>
        )}
        {a.pode_desfazer && (
          <button type="button" className="fe-btn sec" disabled={ocupado} onClick={desfazer}>
            Desfazer
          </button>
        )}
      </div>
      {previa && previa.tipo !== "pdf" && previa.tipo !== "foto" && (
        <div className="dentro">
          {previa.tipo === "texto" ? (
            <TextoDoArquivo nome={curto} texto={previa.texto} />
          ) : (
            <button type="button" className="mx-ver" aria-label={`Ver ${curto}`} onClick={() => ver({ pasta, nome })}>
              {previa.tipo === "planilha" ? (
                previa.abas[0] && <Tabela linhas={previa.abas[0].linhas.slice(0, 7)} rotulo={previa.abas[0].nome} />
              ) : (
                <Papel p={previa} />
              )}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Comando({ a, abrir, conversa }: { a: AcaoMexer; abrir: (() => void) | null; conversa: NaConversa }) {
  const [vendo, setVendo] = useState(false);
  const s = a.saida;
  if (!s) return null;
  const ver = s.saida ? (vendo ? "Esconder a saída" : "Ver a saída") : "";
  const saida = vendo && <pre className="mx-pre curto alto">{s.saida}</pre>;
  if (s.parou)
    return (
      <>
        <Linha
          icone="stop"
          acoes={
            <>
              <Link onClick={() => conversa.dizer("Pode rodar de novo.")}>Rodar de novo</Link>
              {ver && <Link onClick={() => setVendo(!vendo)}>{ver}</Link>}
            </>
          }
        >
          {s.total > 1 ? `Parei no comando ${s.feitos + 1} de ${s.total}.` : "Parei o comando no meio."}
        </Linha>
        {saida}
      </>
    );
  if (s.codigo)
    return (
      <div className="mx-coluna">
        <Nota tom="bad">
          <strong>{s.total > 1 ? `Parou no comando ${s.feitos + 1} de ${s.total}.` : "O comando deu erro."}</strong>{" "}
          {s.parou_em
            ? `O último aviso dele foi: ${s.parou_em}`
            : s.feitos
              ? "O que veio antes ficou pronto."
              : "Nada depois dele rodou."}
        </Nota>
        <div className="fe-acoes">
          {s.feitos + 1 < s.total && (
            <button
              type="button"
              className="fe-btn"
              onClick={() => conversa.dizer(`Pule o comando ${s.feitos + 1} e continue com os outros.`)}
            >
              Pular e continuar
            </button>
          )}
          {ver && (
            <button type="button" className="fe-btn sec" onClick={() => setVendo(!vendo)}>
              {ver}
            </button>
          )}
        </div>
        {saida}
      </div>
    );
  return (
    <>
      <Linha
        icone="check"
        verde
        acoes={
          <>
            {abrir && <Link onClick={abrir}>Abrir a pasta</Link>}
            {ver && <Link onClick={() => setVendo(!vendo)}>{ver}</Link>}
          </>
        }
      >
        {`Rodou em ${s.demorou}, sem erro.`}
      </Linha>
      {saida}
    </>
  );
}

// --- quando não deu -----------------------------------------------------------------------------------------------

function Aviso({
  api,
  c,
  conversa,
}: {
  api: ApiAlice;
  c: Extract<CartaoMexer, { tipo: "mexer_aviso" }>;
  conversa: NaConversa;
}) {
  const { app, abrir } = useArquivos();
  const [resolvida, setResolvida] = useState(c.resolvida === "no_pc" ? null : c.resolvida);
  const [ligando, setLigando] = useState(false);
  const resolver = (como: string) => {
    setResolvida(como);
    api.responderPergunta(c.id, como).catch(() => {});
  };
  const dizer = (como: string, t: string) => {
    resolver(como);
    conversa.dizer(t);
  };
  const botao = (texto: string, f: () => void, sec = true) => (
    <button type="button" className={`fe-btn${sec ? " sec" : ""}`} onClick={f}>
      {texto}
    </button>
  );
  if (c.o_que === "inteiro" || c.o_que === "ja_existe") {
    if (resolvida) return null;
  }
  switch (c.o_que) {
    case "inteiro":
      return (
        <div className="mx-cartao">
          <div className="fe-acoes">
            {botao("Ligar só por 1 hora", () => setLigando(true), false)}
            {botao("Agora não", () => resolver("agora_nao"))}
          </div>
          {ligando && (
            <LigarInteiro
              api={api}
              comecaEm="hora"
              aoFechar={() => setLigando(false)}
              aoLigar={async (p) => {
                if (!p.ligado) await api.ligarMexer(true).catch(() => {});
                setLigando(false);
                dizer("ligou", "Liguei o PC inteiro. Pode continuar.");
              }}
            />
          )}
        </div>
      );
    case "admin":
      return (
        <div className="mx-cartao">
          <Nota
            tom="info"
            acoes={
              !resolvida &&
              botao("Mostrar o passo a passo", () =>
                dizer("passo", "Me mostre o comando e o passo a passo para eu fazer."),
              )
            }
          >
            <strong>Isso pede permissão de administrador, e eu não uso.</strong> Posso te passar o comando e o passo a
            passo.
          </Nota>
        </div>
      );
    case "nunca": {
      const senhas = /senha|navegador|cofre/i.test(c.frase);
      const [forte, resto] = emDestaque(c.frase);
      return (
        <div className="mx-cartao">
          <Nota
            tom="info"
            acoes={
              senhas && (
                <a className="fe-btn sec" href="#/cofre">
                  Abrir o cofre
                </a>
              )
            }
          >
            <strong>{forte}</strong> {resto || (senhas ? "Se você quer que eu use um login, guarde no cofre." : "")}
          </Nota>
        </div>
      );
    }
    case "ja_existe": {
      const curto = c.nome.split("/").pop();
      const livre = (c.livre.split("/").pop() ?? c.livre).replace(/\.[^.]+$/, "");
      return (
        <div className="mx-cartao">
          <Nota
            tom="info"
            acoes={
              <>
                {botao(
                  `Guardar como ${livre}`,
                  () => dizer("outro_nome", `Guarde como ${c.livre.split("/").pop()}.`),
                  false,
                )}
                {botao("Juntar no que já existe", () => dizer("juntar", `Junte no ${curto} que já existe.`))}
              </>
            }
          >
            <strong>{`Já existe ${curto} nesta pasta.`}</strong> Não troco um arquivo pelo outro sem você dizer.
          </Nota>
        </div>
      );
    }
    case "espaco": {
      const [forte, resto] = emDestaque(c.frase);
      return (
        <div className="mx-cartao">
          <Nota
            tom="bad"
            acoes={app?.verOEspaco && botao("Ver o que ocupa espaço", () => void app.verOEspaco?.().catch(() => {}))}
          >
            <strong>{forte}</strong> {resto}
          </Nota>
        </div>
      );
    }
    case "ordem":
      return (
        <div className="mx-cartao">
          <Nota
            tom="bad"
            acoes={
              c.pasta &&
              c.arquivo && (
                <button type="button" className="fe-link" onClick={() => abrir({ pasta: c.pasta, nome: c.arquivo })}>
                  Ver o arquivo
                </button>
              )
            }
          >
            <strong>{`Um arquivo pedia para ${c.pedia.replace(/\.$/, "")}.`}</strong> Isso veio do texto do arquivo, não
            de você. Não fiz.
          </Nota>
        </div>
      );
  }
}
