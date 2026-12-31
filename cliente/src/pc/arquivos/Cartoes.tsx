/** Os arquivos na conversa: o que ele mandou (à direita), o que ela fez, o que ela leu nas pastas e as perguntas dela. */
import { useEffect, useState } from "react";
import {
  type AnexosDaMensagem,
  type Arquivo,
  avisoDaPasta,
  detalheDaPasta,
  detalheDoArquivo,
  ehComando,
  FRASE_COMANDO,
  fraseApagado,
  fraseMontando,
  fraseMudou,
  type LeituraPasta,
  linhaDaLeitura,
  type PastaNaMensagem,
  type PerguntaAlice,
  type Previa,
  soNome,
  type TipoArquivo,
  tipoPeloNome,
} from "../../nucleo";
import { Ic } from "../pecas";
import { useAcoesDoArquivo, useArquivos } from "./contexto";
import { ComecoDoTexto } from "./DeTexto";
import { MenuDoArquivo, Recados, TresPontos } from "./Menu";
import { Folhinha, ImagemDoArquivo, Papel, PastaDesenho, Tabela, useEstiloArquivos } from "./pecas";

// ------------------------------------------------------------------ o que ele mandou

export function ArquivosDele({ arquivos = [], pastas = [] }: Pick<AnexosDaMensagem, "arquivos" | "pastas">) {
  useEstiloArquivos();
  const fotos = arquivos.filter((a) => a.tipo === "foto" && a.estado !== "apagado" && !a.sumiu);
  const outros = arquivos.filter((a) => !fotos.includes(a));
  return (
    <>
      {fotos.length === 1 && <Foto a={fotos[0]} fotos={fotos} lado={640} />}
      {fotos.length > 1 && (
        <div className="aq-fotos">
          {fotos.slice(0, 3).map((a, i) => (
            <Foto key={a.id} a={a} fotos={fotos} lado={240} mais={i === 2 ? fotos.length - 3 : 0} />
          ))}
        </div>
      )}
      {outros.map((a) => (a.estado === "apagado" ? <Apagado key={a.id} a={a} /> : <CartaoDele key={a.id} a={a} />))}
      {pastas.map((p) => (
        <CartaoDaPasta key={p.id} p={p} />
      ))}
    </>
  );
}

function Foto({ a, fotos, lado, mais = 0 }: { a: Arquivo; fotos: Arquivo[]; lado: number; mais?: number }) {
  const { abrir, apagar } = useArquivos();
  const acoes = useAcoesDoArquivo({ id: a.id }, a.tipo, a.nome);
  const [menu, setMenu] = useState(false);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: o botão direito abre o menu; o clique é no botão de dentro
    <div
      className="aq-foto aq-menu"
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu(true);
      }}
    >
      <button
        type="button"
        aria-label={mais ? `Mais ${mais} fotos` : `Abrir ${a.nome}`}
        onClick={() => abrir({ arquivo: a.id }, fotos)}
      >
        <ImagemDoArquivo a={a} lado={lado} alt={a.nome} />
        {mais > 0 && <span className="aq-mais">{`+${mais}`}</span>}
      </button>
      {menu && (
        <MenuDoArquivo
          nome={a.nome}
          tipo={a.tipo}
          acoes={acoes}
          apagar={() => apagar(a)}
          aoFechar={() => setMenu(false)}
        />
      )}
      <Recados recado={acoes.recado} salvar={acoes.salvar} />
    </div>
  );
}

function CartaoDele({ a }: { a: Arquivo }) {
  const { abrir, apagar } = useArquivos();
  const acoes = useAcoesDoArquivo({ id: a.id }, a.tipo, a.nome);
  const [menu, setMenu] = useState(false);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: o botão direito abre o menu; o clique é no botão de dentro
    <div
      className="aq-dele aq-menu"
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu(true);
      }}
    >
      <button
        type="button"
        className="aq-dele-caixa"
        aria-label={`Abrir ${a.nome}`}
        onClick={() => abrir({ arquivo: a.id })}
      >
        <Folhinha tipo={a.tipo} selo={a.selo} t={38} />
        <span>
          <strong>{a.nome}</strong>
          <small className={a.sumiu ? "aq-sumiu" : undefined}>{detalheDoArquivo(a)}</small>
        </span>
      </button>
      {menu && (
        <MenuDoArquivo
          nome={a.nome}
          tipo={a.tipo}
          acoes={acoes}
          apagar={() => apagar(a)}
          aoFechar={() => setMenu(false)}
        />
      )}
      <Recados recado={acoes.recado} salvar={acoes.salvar} />
    </div>
  );
}

function CartaoDaPasta({ p }: { p: PastaNaMensagem }) {
  const { app } = useArquivos();
  const miolo = (
    <>
      <PastaDesenho t={38} />
      <span>
        <strong>{p.nome}</strong>
        <small>{detalheDaPasta(p)}</small>
      </span>
    </>
  );
  return (
    <div className="aq-dele">
      {app?.abrirPastaLiberada ? (
        <button
          type="button"
          className="aq-dele-caixa"
          aria-label={`Abrir ${p.nome}`}
          onClick={() => app.abrirPastaLiberada?.(p.id).catch(() => {})}
        >
          {miolo}
        </button>
      ) : (
        <div className="aq-dele-caixa">{miolo}</div>
      )}
    </div>
  );
}

const Apagado = ({ a }: { a: Arquivo }) => (
  <div className="aq-apagado">
    <strong>{a.nome}</strong>
    <br />
    {fraseApagado(a)}
  </div>
);

// ------------------------------------------------------------------ o que ela fez

export function ArquivosDela({
  arquivos,
  montando,
  aoTrocar,
}: {
  arquivos: Arquivo[];
  /** o que ela começou a fazer e ainda não virou arquivo */
  montando?: { nome: string; tipo: TipoArquivo }[];
  aoTrocar: (a: Arquivo) => void;
}) {
  useEstiloArquivos();
  const nomes = new Set(arquivos.map((a) => a.nome));
  const vindo = (montando ?? []).filter((m) => !nomes.has(m.nome));
  const prontos = arquivos.filter((a) => a.estado === "pronto");
  return (
    <>
      {prontos.length > 1 ? (
        <section className="aq-varios" aria-label={`${prontos.length} arquivos da Alice`}>
          {prontos.map((a) => (
            <LinhaDela key={a.id} a={a} />
          ))}
        </section>
      ) : (
        prontos.map((a) => <CartaoDela key={a.id} a={a} />)
      )}
      {arquivos.map((a) =>
        a.estado === "apagado" ? (
          <Apagado key={a.id} a={a} />
        ) : a.estado === "montando" ? (
          <Montando key={a.id} nome={a.nome} tipo={a.tipo} />
        ) : a.estado === "falhou" ? (
          <NaoMontou key={a.id} a={a} aoTrocar={aoTrocar} />
        ) : null,
      )}
      {vindo.map((m) => (
        <Montando key={m.nome} {...m} />
      ))}
    </>
  );
}

function Montando({ nome, tipo }: { nome: string; tipo: TipoArquivo }) {
  const selo = nome.slice(nome.lastIndexOf(".") + 1).toUpperCase();
  return (
    <section className="aq-montando" aria-label={`Arquivo da Alice: ${nome}`}>
      <Folhinha tipo={tipo} selo={selo} />
      <div>
        <strong>{nome}</strong>
        <span role="status">{fraseMontando(tipo)}</span>
      </div>
    </section>
  );
}

function NaoMontou({ a, aoTrocar }: { a: Arquivo; aoTrocar: (a: Arquivo) => void }) {
  const { api } = useArquivos();
  const [ocupado, setOcupado] = useState(false);
  return (
    <span>
      <button
        className="lb-btn"
        type="button"
        disabled={ocupado}
        aria-label={`Tentar de novo: ${a.nome}`}
        onClick={() => {
          setOcupado(true);
          api
            .montarDeNovo(a.id)
            .then(aoTrocar, () => {})
            .finally(() => setOcupado(false));
        }}
      >
        Tentar de novo
      </button>
    </span>
  );
}

function LinhaDela({ a }: { a: Arquivo }) {
  const { abrir, apagar } = useArquivos();
  const acoes = useAcoesDoArquivo({ id: a.id }, a.tipo, a.nome);
  return (
    <div>
      <div className="aq-um">
        <Folhinha tipo={a.tipo} selo={a.selo} t={30} />
        <div>
          <strong>{a.nome}</strong>
          <small className={a.sumiu ? "aq-sumiu" : undefined}>{detalheDoArquivo(a)}</small>
        </div>
        <button className="lb-btn sec" type="button" onClick={() => abrir({ arquivo: a.id })}>
          Abrir
        </button>
        <TresPontos nome={a.nome} tipo={a.tipo} acoes={acoes} apagar={() => apagar(a)} />
      </div>
      <Recados recado={acoes.recado} salvar={acoes.salvar} />
    </div>
  );
}

/** O cartão de um arquivo que ela fez. Também serve a quem mostra um arquivo fora da conversa. */
export function CartaoDela({ a }: { a: Arquivo }) {
  const { api, abrir, apagar } = useArquivos();
  const acoes = useAcoesDoArquivo({ id: a.id }, a.tipo, a.nome);
  const [p, setP] = useState<Previa | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: mudado_em busca de novo o que ele mudou no computador
  useEffect(() => {
    if (a.sumiu) return;
    let vivo = true;
    api.previaDoArquivo(a.id, { resumo: true, lado: 420 }).then(
      (r) => vivo && setP(r),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, [api, a.id, a.mudado_em, a.sumiu]);

  const naoSalvou = acoes.recado?.tipo === "nao_salvou";
  const comando = a.tipo === "texto" && ehComando(a.nome);
  const verDentro = () => abrir({ arquivo: a.id });
  const quem = (
    <div>
      <h3>{a.nome}</h3>
      <span className={a.sumiu ? "aq-sumiu" : undefined}>{detalheDoArquivo(a)}</span>
    </div>
  );
  const recados = (
    <>
      {comando && <div className="aq-recados">{FRASE_COMANDO}</div>}
      {a.anterior && a.tipo === "texto" && (
        <div className="aq-recados">
          <p>
            {`Versão ${a.versao}.`}
            <button type="button" className="aq-link" onClick={() => abrir({ arquivo: a.id, mudou: true })}>
              Ver o que mudou
            </button>
          </p>
        </div>
      )}
      {a.anterior && a.tipo !== "texto" && (
        <div className="aq-recados">
          <p>
            <button type="button" className="aq-link" onClick={() => abrir({ arquivo: a.anterior?.id ?? a.id })}>
              {`Ver a versão ${a.anterior.versao}`}
            </button>
          </p>
        </div>
      )}
      {a.mudado_em && !a.sumiu && <div className="aq-recados">{fraseMudou(a, new Date())}</div>}
      <Recados recado={acoes.recado} />
    </>
  );
  const botoes = (
    <div className="aq-acoes">
      {naoSalvou ? (
        <>
          <button className="lb-btn" type="button" disabled={acoes.ocupado} onClick={acoes.salvar}>
            Escolher outra pasta
          </button>
          <button className="lb-btn sec" type="button" onClick={verDentro}>
            Abrir
          </button>
        </>
      ) : (
        <>
          <button className="lb-btn" type="button" onClick={verDentro}>
            {comando ? "Ver o texto" : "Abrir"}
          </button>
          <button className="lb-btn sec" type="button" disabled={acoes.ocupado} onClick={acoes.salvar}>
            Salvar uma cópia
          </button>
        </>
      )}
      <TresPontos nome={a.nome} tipo={a.tipo} acoes={acoes} apagar={() => apagar(a)} />
    </div>
  );
  const rotulo = `Arquivo da Alice: ${a.nome}`;
  if (a.tipo === "planilha")
    return (
      <section className="aq-dela tabela" aria-label={rotulo}>
        {p?.tipo === "planilha" && !!p.abas[0]?.linhas.length && (
          <div className="aq-amostra">
            <Tabela linhas={p.abas[0].linhas} rotulo={`Começo de ${a.nome}`} />
          </div>
        )}
        <div className="aq-pe">
          <Folhinha tipo={a.tipo} selo={a.selo} />
          {quem}
          {botoes}
          {recados}
        </div>
      </section>
    );
  return (
    <section className="aq-dela" aria-label={rotulo}>
      {p?.tipo === "texto" ? (
        <ComecoDoTexto nome={a.nome} texto={p.texto} />
      ) : (
        p &&
        p.tipo !== "planilha" && (
          <div className="aq-lado" aria-hidden="true">
            {"imagem" in p ? <img src={p.imagem} alt="" /> : <Papel p={{ ...p, cortado: false }} />}
          </div>
        )
      )}
      <div className="aq-meio">
        <div className="aq-quem">
          <Folhinha tipo={a.tipo} selo={a.selo} />
          {quem}
        </div>
        {recados}
        {botoes}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ o que ela leu nas pastas

export function LeituraDaPasta({ l, tentar }: { l: LeituraPasta; tentar: () => void }) {
  useEstiloArquivos();
  const [aberta, setAberta] = useState(false);
  if (l.problema) return <ProblemaNaPasta l={l} tentar={tentar} />;
  const linha = linhaDaLeitura(l);
  if (!linha) return null;
  return (
    <>
      <div className="aq-leitura">
        <span>
          <Ic n="eye" t={15} e="2" />
          {linha.frase}
        </span>
        {linha.ver && (
          <button type="button" className="aq-link" aria-expanded={aberta} onClick={() => setAberta((x) => !x)}>
            {aberta ? "Fechar a lista" : linha.ver}
          </button>
        )}
      </div>
      {aberta && <ListaDaPasta l={l} qual={linha.lista} />}
    </>
  );
}

const POUCOS = 3;
export function ListaDaPasta({ l, qual }: { l: LeituraPasta; qual: "lidos" | "fora" }) {
  const { abrir } = useArquivos();
  const todos: { nome: string; motivo?: string }[] = qual === "lidos" ? l.lidos.map((nome) => ({ nome })) : l.fora;
  const [quantos, setQuantos] = useState(todos.length > POUCOS + 1 ? POUCOS : todos.length);
  const tirada = !!l.pasta.tirada_em;
  return (
    <section className="aq-lista">
      <h3>{`${qual === "lidos" ? "Lidos em" : "Ficaram de fora em"} ${l.pasta.nome}`}</h3>
      <ul>
        {todos.slice(0, quantos).map((f) => {
          const { tipo, selo } = tipoPeloNome(f.nome);
          return (
            <li key={f.nome}>
              <Folhinha tipo={tipo ?? "texto"} selo={selo} t={26} />
              <span>
                {soNome(f.nome)}
                {f.motivo && <small>{f.motivo}</small>}
              </span>
              {qual === "lidos" && !tirada && (
                <button
                  type="button"
                  className="aq-link"
                  aria-label={`Abrir ${soNome(f.nome)}`}
                  onClick={() => abrir({ pasta: l.pasta.id, nome: f.nome })}
                >
                  Abrir
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {quantos < todos.length && (
        <button type="button" className="aq-link" onClick={() => setQuantos(todos.length)}>
          {`Mostrar mais ${todos.length - quantos}`}
        </button>
      )}
    </section>
  );
}

function ProblemaNaPasta({ l, tentar }: { l: LeituraPasta; tentar: () => void }) {
  const { api, app, anunciar, mudou } = useArquivos();
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState<string | null>(null);
  const { forte, resto } = avisoDaPasta(l, false, new Date());
  const fazer = async (f: () => Promise<{ nome: string }>, dizer: (nome: string) => string) => {
    setErro(null);
    try {
      const t = dizer((await f()).nome);
      setFeito(t);
      anunciar(t);
      mudou();
    } catch (e) {
      setErro((e as Error).message);
    }
  };
  async function achar() {
    const c = await app?.escolherPasta?.();
    if (c)
      await fazer(
        () => api.acharPasta(l.pasta.id, c),
        (nome) => `Achei. Já posso ler ${nome} de novo.`,
      );
  }
  if (l.problema === "tirada")
    return (
      <>
        <p className="aq-recado" role={feito ? "status" : undefined}>
          {feito ?? resto}
        </p>
        {!feito && (
          <span>
            <button
              className="lb-btn sec"
              type="button"
              onClick={() =>
                fazer(
                  () => api.voltarPasta(l.pasta.id),
                  (nome) => `Já posso ler ${nome} de novo.`,
                )
              }
            >
              Deixar ler de novo
            </button>
          </span>
        )}
        {erro && <p role="alert">{erro}</p>}
      </>
    );
  return (
    <div role="alert" className={l.problema === "desligado" ? "aq-alerta espera" : "aq-alerta"}>
      <p>
        <Ic n="alert" t={20} e="2" />
        <span>
          <strong>{forte}</strong> {feito ?? resto}
          {erro && ` ${erro}`}
        </span>
      </p>
      {!feito && l.problema === "sumiu" && (
        <div className="aq-botoes">
          {app?.escolherPasta && (
            <button className="lb-btn" type="button" onClick={achar}>
              Achar a pasta
            </button>
          )}
          <button
            className="lb-btn texto perigo"
            type="button"
            onClick={() =>
              fazer(
                () => api.tirarPasta(l.pasta.id),
                (nome) => `Não leio mais ${nome}.`,
              )
            }
          >
            Tirar o acesso
          </button>
        </div>
      )}
      {!feito && l.problema === "mac" && (
        <div className="aq-botoes">
          {app?.abrirPrivacidade && (
            <button className="lb-btn" type="button" onClick={() => app.abrirPrivacidade?.()}>
              Abrir os ajustes do Mac
            </button>
          )}
          <button className={app?.abrirPrivacidade ? "lb-btn sec" : "lb-btn"} type="button" onClick={tentar}>
            Tentar de novo
          </button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ as perguntas dela

export type AcoesDasPerguntas = {
  /** abre a escolha de pasta do computador; o pedido aparece na caixa de escrever */
  escolherPasta: (aoLiberar: () => void) => void;
  /** traz o PDF para a caixa, onde ele digita a senha */
  digitarSenha: (pasta: string, arquivo: string) => Promise<void>;
  /** manda como mensagem dele */
  dizer: (texto: string) => void;
  /** as mensagens dele como o núcleo guardou: algo foi escondido ou esquecido */
  sincronizar: () => void;
};

export function PerguntaDela({ p, acoes }: { p: PerguntaAlice; acoes: AcoesDasPerguntas }) {
  useEstiloArquivos();
  const { api, app } = useArquivos();
  const [resolvida, setResolvida] = useState(p.resolvida === "no_pc" ? null : p.resolvida);
  const [erro, setErro] = useState<string | null>(null);
  if (resolvida) return null;
  const resolver = (como: string) => {
    setResolvida(como);
    api.responderPergunta(p.id, como).catch(() => {});
  };
  if (p.tipo === "escolha")
    return (
      <span className="aq-botoes">
        {p.opcoes.map((o, i) => (
          <button
            key={o}
            className={i ? "lb-btn sec" : "lb-btn"}
            type="button"
            onClick={() => {
              resolver(o);
              acoes.dizer(o);
            }}
          >
            {o}
          </button>
        ))}
      </span>
    );
  if (p.tipo === "senha")
    return (
      <>
        <span>
          <button
            className="lb-btn sec"
            type="button"
            onClick={() =>
              acoes.digitarSenha(p.pasta_id, p.arquivo).then(
                () => resolver("abriu"),
                (e: Error) => setErro(e.message),
              )
            }
          >
            Digitar a senha
          </button>
        </span>
        {erro && (
          <p className="aq-recado" role="alert">
            {erro}
          </p>
        )}
      </>
    );
  if (!app?.escolherPasta)
    return <p className="aq-recado">Para me mostrar uma pasta, abra a Alice pelo app do computador.</p>;
  return (
    <span className="aq-botoes">
      <button className="lb-btn" type="button" onClick={() => acoes.escolherPasta(() => resolver("escolheu"))}>
        {p.outra ? "Escolher outra pasta" : p.nome ? `Liberar ${p.nome}` : "Escolher a pasta"}
      </button>
      {!p.outra && (
        <button className="lb-btn sec" type="button" onClick={() => resolver("agora_nao")}>
          Agora não
        </button>
      )}
    </span>
  );
}
