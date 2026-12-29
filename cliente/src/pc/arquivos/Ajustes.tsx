/** Ajustes > Este app: os arquivos das conversas e as pastas que a Alice pode ler neste computador. */
import { useCallback, useEffect, useState } from "react";
import { type ApiAlice, fraseAprendi, linhaDaPasta, type PastaLiberada, type ResumoArquivos } from "../../nucleo";
import { ponte } from "../appPc";
import { Caixa, Ic, useEstiloAprovacoes } from "../pecas";
import { useDialogo } from "./Apagar";
import { useArquivos } from "./contexto";
import { Aviso, useEstiloArquivos } from "./pecas";

const DEU_ERRADO = "Não consegui fazer isso agora. Tente de novo.";
const nArquivos = (n: number) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "arquivo" : "arquivos"}`;

export function ArquivosEmAjustes({ api, anunciar }: { api: ApiAlice; anunciar: (t: string) => void }) {
  const [resumo, setResumo] = useState<ResumoArquivos | null>(null);
  const [pastas, setPastas] = useState<PastaLiberada[] | null>(null);
  const carregar = useCallback(() => {
    api.resumoArquivos().then(setResumo, () => {});
    api.pastas().then(
      (r) => setPastas(r.pastas),
      () => {},
    );
  }, [api]);
  useEffect(carregar, [carregar]);
  useEstiloArquivos(!!resumo);
  useEstiloAprovacoes(!!resumo);
  if (!resumo) return null; // esta Alice não tem arquivos na conversa
  return (
    <>
      <Arquivos api={api} resumo={resumo} anunciar={anunciar} aoMudar={carregar} />
      {pastas && <Pastas api={api} pastas={pastas} anunciar={anunciar} aoMudar={carregar} />}
    </>
  );
}

function Arquivos({
  api,
  resumo,
  anunciar,
  aoMudar,
}: {
  api: ApiAlice;
  resumo: ResumoArquivos;
  anunciar: (t: string) => void;
  aoMudar: () => void;
}) {
  const app = ponte();
  const [perguntando, setPerguntando] = useState(false);
  const [feito, setFeito] = useState<string | null>(null);
  const n = resumo.arquivos;
  return (
    <section className="aq-ajustes">
      <h2>Arquivos das conversas</h2>
      {resumo.quase_cheio && (
        <Caixa>
          <strong>O disco está quase cheio.</strong> Sem espaço, eu não consigo guardar arquivos novos. As conversas
          continuam normais.
        </Caixa>
      )}
      {feito && (
        <div className="lb-linha ok" role="status">
          <Ic n="check" t={20} e="2.1" />
          <span className="lb-texto">{feito}</span>
        </div>
      )}
      {n === 0 ? (
        !feito && (
          <div className="aj-linha">
            <div className="aj-texto">
              <span className="aj-rotulo">Nenhum arquivo ainda</span>
              <span>O que você mandar numa conversa fica guardado aqui.</span>
            </div>
          </div>
        )
      ) : (
        <>
          <div className="aj-linha">
            <div className="aj-texto">
              <span className="aj-rotulo">{`${nArquivos(n)}, ${resumo.tamanho}`}</span>
              <span>O que você mandou e o que a Alice fez. Ficam neste computador até você apagar.</span>
            </div>
            {app && (
              <button className="lb-btn sec" type="button" onClick={() => app.abrirPasta("arquivos").catch(() => {})}>
                Abrir a pasta
              </button>
            )}
          </div>
          <div className="aj-linha">
            <div className="aj-texto">
              <span className="aj-rotulo">Apagar os arquivos das conversas</span>
              <span>O que a Alice aprendeu com eles continua na memória.</span>
            </div>
            <button className="lb-btn texto perigo" type="button" onClick={() => setPerguntando(true)}>
              Apagar tudo
            </button>
          </div>
        </>
      )}
      {perguntando && (
        <Pergunta
          titulo={n === 1 ? "Apagar o arquivo?" : `Apagar os ${nArquivos(n)}?`}
          texto={`${n === 1 ? "Ele sai da conversa" : "Todos saem das conversas"} e deste computador, e não dá para desfazer. O que você salvou em outras pastas continua lá.`}
          sim={n === 1 ? "Apagar" : `Apagar os ${n.toLocaleString("pt-BR")}`}
          fazer={async () => {
            const r = await api.apagarTodosOsArquivos();
            const ficaram = r.ficaram
              ? ` ${r.ficaram === 1 ? "1 ficou, porque está aberto" : `${r.ficaram} ficaram, porque estão abertos`} em outro programa.`
              : "";
            const t = `${nArquivos(r.apagados)} ${r.apagados === 1 ? "apagado" : "apagados"}. Liberei ${r.liberei}.${ficaram}`;
            setFeito(t);
            anunciar(t);
          }}
          aoFechar={() => {
            setPerguntando(false);
            aoMudar();
          }}
        />
      )}
    </section>
  );
}

function Pastas({
  api,
  pastas,
  anunciar,
  aoMudar,
}: {
  api: ApiAlice;
  pastas: PastaLiberada[];
  anunciar: (t: string) => void;
  aoMudar: () => void;
}) {
  const app = ponte();
  const { mudou } = useArquivos();
  const [tirando, setTirando] = useState<{ p: PastaLiberada; lembrancas: number; assuntos: string[] } | null>(null);
  const [esquecer, setEsquecer] = useState(false);
  const [tirada, setTirada] = useState<{ id: string; nome: string; esquecidas: number } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const tentar = async (f: () => Promise<unknown>) => {
    setErro(null);
    try {
      await f();
    } catch (e) {
      setErro((e as Error).message || DEU_ERRADO);
    }
    aoMudar();
    mudou();
  };
  const escolher = () =>
    tentar(async () => {
      const c = await app?.escolherPasta?.();
      if (!c) return;
      const p = await api.liberarPasta(c, "sempre", null);
      setTirada(null);
      anunciar(`Já posso ler ${p.nome}.`);
    });
  const agora = new Date();
  const botao = app?.escolherPasta && (
    <button className="lb-btn sec" type="button" onClick={escolher}>
      {pastas.length ? "Escolher outra pasta" : "Escolher uma pasta"}
    </button>
  );
  return (
    <section className="aq-ajustes">
      <h2>Pastas que a Alice pode ler</h2>
      <p className="aj-apoio">Ela só lê, e só quando você pede. Não muda nem apaga nada nelas.</p>
      {tirada && (
        <div className="lb-linha ok" role="status">
          <Ic n="check" t={20} e="2.1" />
          <span className="lb-texto">{`Não leio mais ${tirada.nome}.`}</span>
          <span className="lb-links">
            <button
              className="lb-link"
              type="button"
              onClick={() =>
                tentar(async () => {
                  await api.voltarPasta(tirada.id);
                  setTirada(null);
                })
              }
            >
              Desfazer
            </button>
          </span>
        </div>
      )}
      {!pastas.length && (
        <div className="aj-linha">
          <div className="aj-texto">
            <span className="aj-rotulo">Nenhuma pasta ainda</span>
            <span>Solte uma pasta numa conversa ou escolha uma aqui.</span>
          </div>
          {botao}
        </div>
      )}
      {pastas.map((p) => {
        const l = linhaDaPasta(p, agora);
        return (
          <div key={p.id} className="aj-linha">
            <div className="aj-texto">
              <span className="aj-rotulo">{p.nome}</span>
              <span className={l.tom || undefined}>{l.texto}</span>
            </div>
            {p.problema === "sumiu" && app?.escolherPasta && (
              <button
                className="lb-btn sec"
                type="button"
                aria-label={`Achar a pasta ${p.nome}`}
                onClick={() =>
                  tentar(async () => {
                    const c = await app.escolherPasta?.();
                    if (c) await api.acharPasta(p.id, c);
                  })
                }
              >
                Achar a pasta
              </button>
            )}
            <button
              className="lb-btn texto perigo"
              type="button"
              aria-label={`Tirar o acesso a ${p.nome}`}
              onClick={() =>
                tentar(async () => {
                  setEsquecer(false);
                  setTirando({ p, ...(await api.antesDeTirarPasta(p.id)) });
                })
              }
            >
              Tirar o acesso
            </button>
          </div>
        );
      })}
      {pastas.length > 0 && botao}
      {erro && <Aviso>{erro}</Aviso>}
      {tirando && (
        <Pergunta
          titulo={`Tirar o acesso a ${tirando.p.nome}?`}
          texto="Paro de ler essa pasta agora, em todas as conversas. Os arquivos continuam nela, e nada é apagado."
          sim="Tirar o acesso"
          fazer={async () => {
            const r = await api.tirarPasta(tirando.p.id, esquecer);
            setTirada(r);
            anunciar(`Não leio mais ${r.nome}.`);
            mudou();
          }}
          aoFechar={() => {
            setTirando(null);
            aoMudar();
          }}
        >
          {tirando.lembrancas > 0 && (
            <>
              <label>
                <input type="checkbox" checked={esquecer} onChange={(e) => setEsquecer(e.target.checked)} />
                Esquecer também o que aprendi com ela
              </label>
              <p className="aq-aprendi">{fraseAprendi(tirando)}</p>
            </>
          )}
        </Pergunta>
      )}
    </section>
  );
}

function Pergunta({
  titulo,
  texto,
  sim,
  fazer,
  aoFechar,
  children,
}: {
  titulo: string;
  texto: string;
  sim: string;
  fazer: () => Promise<void>;
  aoFechar: () => void;
  children?: React.ReactNode;
}) {
  const dlg = useDialogo(aoFechar);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <dialog ref={dlg} className="aq-apagar" aria-label={titulo}>
      <div>
        <h2>{titulo}</h2>
        <p>{texto}</p>
        {children}
        {erro && <Aviso>{erro}</Aviso>}
        <div className="aq-botoes">
          <button className="lb-btn sec" type="button" onClick={() => dlg.current?.close()}>
            Manter
          </button>
          <button
            className="lb-btn perigo"
            type="button"
            disabled={ocupado}
            onClick={async () => {
              setOcupado(true);
              try {
                await fazer();
                dlg.current?.close();
              } catch (e) {
                setErro((e as Error).message || DEU_ERRADO);
                setOcupado(false);
              }
            }}
          >
            {sim}
          </button>
        </div>
      </div>
    </dialog>
  );
}
