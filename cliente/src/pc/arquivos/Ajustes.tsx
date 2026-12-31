/** Ajustes > Este app: os arquivos das conversas e as pastas que a Alice pode ler neste computador. */
import { useCallback, useEffect, useState } from "react";
import type { ApiAlice, PastaLiberada, ResumoArquivos } from "../../nucleo";
import { ponte } from "../appPc";
import { Caixa, Ic, useEstiloAprovacoes } from "../pecas";
import { useDialogo } from "./Apagar";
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
      {pastas && <Pastas quantas={pastas.length} />}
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

/** O que ela pode em cada pasta mora em Conectores, junto com o resto do que ela mexe no computador. */
function Pastas({ quantas }: { quantas: number }) {
  return (
    <section className="aq-ajustes">
      <h2>Pastas deste computador</h2>
      <div className="aj-linha">
        <div className="aj-texto">
          <span className="aj-rotulo">
            {quantas ? `${quantas} ${quantas === 1 ? "pasta liberada" : "pastas liberadas"}` : "Nenhuma pasta liberada"}
          </span>
          <span>Quais ela vê, e onde pode escrever, fica em Conectores, em Mexer no PC.</span>
        </div>
        <a className="lb-btn sec" href="#/conectores/mexer">
          Abrir Mexer no PC
        </a>
      </div>
    </section>
  );
}

function Pergunta({
  titulo,
  texto,
  sim,
  fazer,
  aoFechar,
}: {
  titulo: string;
  texto: string;
  sim: string;
  fazer: () => Promise<void>;
  aoFechar: () => void;
}) {
  const dlg = useDialogo(aoFechar);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <dialog ref={dlg} className="aq-apagar" aria-label={titulo}>
      <div>
        <h2>{titulo}</h2>
        <p>{texto}</p>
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
