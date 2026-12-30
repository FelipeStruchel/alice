/** Uma nota aberta: o texto, quem lê, onde ela usou e as versões. */
import { Fragment, useEffect, useState } from "react";
import { type ApiAlice, ErroDaApi, type NotaAberta, partesDaNota, quandoUsou } from "../../nucleo";
import { useConfirmar } from "../dialogo";
import { Abrindo, Nota } from "../ferramentas/pecas";
import { Ic } from "../pecas";
import { JanelaNota } from "./JanelasDados";
import { copiarAberto, Marca, TresPontos, useEstiloGuardados, Voltar } from "./pecas";

const O_QUE = { criou: "Você criou", mudou: "Você mudou", completou: "Ela completou" };

export function TelaNota({ api, anunciar, id }: { api: ApiAlice; anunciar: (t: string) => void; id: string }) {
  useEstiloGuardados();
  const confirmar = useConfirmar();
  const [nota, setNota] = useState<NotaAberta | null>(null);
  const [sumiu, setSumiu] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [antiga, setAntiga] = useState<{ id: number; nome: string; texto: string; em: string } | null>(null);
  useEffect(() => {
    api
      .nota(id)
      .then(setNota)
      .catch((e) => (e instanceof ErroDaApi && e.codigo === "inexistente" ? setSumiu(true) : setErro(e.message)));
  }, [api, id]);
  const falhou = (e: unknown) => setErro((e as Error).message);
  const voltar = <Voltar href="#/dados">O que a Alice sabe, dados e notas</Voltar>;
  if (!nota)
    return (
      <div className="pagina fe">
        <div className="fe-miolo">
          {voltar}
          {sumiu ? (
            <div className="fe-vazio">
              <h3>Esta nota não existe mais</h3>
              <p className="fe-nota">Foi apagada ou levada para o cofre.</p>
            </div>
          ) : erro ? (
            <Nota tom="bad">{erro}</Nota>
          ) : (
            <Abrindo />
          )}
        </div>
      </div>
    );

  async function apagar() {
    if (!nota) return;
    const sim = await confirmar({
      titulo: `Apagar ${nota.nome}?`,
      texto: "A nota e as versões dela saem deste computador e não dá para desfazer.",
      rotuloSim: "Apagar",
      rotuloNao: "Cancelar",
    });
    if (!sim) return;
    try {
      await api.apagarNota(id);
      anunciar("Nota apagada.");
      location.hash = "#/dados";
    } catch (e) {
      falhou(e);
    }
  }
  async function proteger() {
    if (!nota) return;
    const sim = await confirmar({
      titulo: `Passar ${nota.nome} para o cofre?`,
      texto: "A Alice deixa de ler a nota e as versões antigas são apagadas. Ela continua sabendo que a nota existe.",
      rotuloSim: "Passar para o cofre",
      rotuloNao: "Cancelar",
      perigo: false,
    });
    if (!sim) return;
    try {
      const r = await api.protegerNota(id);
      location.hash = `#/cofre/${encodeURIComponent(r.item)}`;
    } catch (e) {
      falhou(e);
    }
  }
  const atual = nota.versoes[0]?.id;
  return (
    <div className="pagina fe">
      <div className="fe-miolo">
        {voltar}
        <div className="gd-alto">
          <Marca tipo="nota" tamanho="g" />
          <div className="txt">
            <h1>{nota.nome}</h1>
            <p>Nota aberta, você e a Alice leem</p>
          </div>
          <button type="button" className="fe-btn sec" onClick={() => setEditando(true)}>
            Editar
          </button>
          <TresPontos rotulo={nota.nome}>
            <button type="button" role="menuitem" onClick={() => copiarAberto(nota.texto, anunciar, nota.nome)}>
              <Ic n="copiar" t={18} />
              Copiar o texto
            </button>
            <button type="button" role="menuitem" onClick={proteger}>
              <Ic n="lock" t={18} />
              Passar para o cofre
            </button>
            <button type="button" role="menuitem" className="perigo" onClick={apagar}>
              <Ic n="trash" t={18} />
              Apagar a nota
            </button>
          </TresPontos>
        </div>
        {(erro || antiga) && (
          <div className="gd-avisos">
            {erro && <Nota tom="bad">{erro}</Nota>}
            {antiga && (
              <Nota
                tom="info"
                icone="historico"
                acoes={
                  <>
                    <button
                      type="button"
                      className="fe-btn sec"
                      onClick={() =>
                        api
                          .editarNota(id, { nome: antiga.nome, texto: antiga.texto })
                          .then((n) => {
                            setNota(n);
                            setAntiga(null);
                          })
                          .catch(falhou)
                      }
                    >
                      Usar esta versão
                    </button>
                    <button type="button" className="fe-btn liso" onClick={() => setAntiga(null)}>
                      Voltar à atual
                    </button>
                  </>
                }
              >
                Você está vendo a nota como era: {quandoUsou(antiga.em).toLowerCase().replace(/\.$/, "")}. A Alice usa a
                atual.
              </Nota>
            )}
          </div>
        )}
        <div className="gd-colunas">
          <div className="esq">
            <section className="gd-caixa gd-folha" aria-label={nota.nome}>
              <TextoDaNota texto={(antiga ?? nota).texto} />
            </section>
          </div>
          <div className="dir">
            <section className="gd-caixa gd-curta">
              <h2>Quem pode ler</h2>
              <p className="fe-p">Você e a Alice. Ela não muda a nota sem o seu sim.</p>
              <div className="fe-acoes gd-perto">
                <button type="button" className="fe-btn sec" onClick={proteger}>
                  Passar para o cofre
                </button>
              </div>
            </section>
            {nota.usos.length > 0 && (
              <section className="gd-caixa gd-curta">
                <h2>Onde ela usou</h2>
                {nota.usos.map((u) => (
                  <a key={`${u.conversa}${u.em}`} className="fe-regra" href={`#/c/${encodeURIComponent(u.conversa)}`}>
                    <Ic n="chat" />
                    <span className="txt">
                      <span className="t">{u.titulo}</span>
                      <span className="s">{quandoUsou(u.em, undefined, true)}</span>
                    </span>
                  </a>
                ))}
              </section>
            )}
            <section className="gd-caixa gd-curta">
              <h2>Versões</h2>
              {nota.versoes.map((v) => (
                <div key={v.id} className="fe-regra">
                  <Ic n="historico" />
                  <div className="txt">
                    <span className="t">{O_QUE[v.o_que]}</span>
                    <span className="s">{quandoUsou(v.em, undefined, true)}</span>
                  </div>
                  <button
                    type="button"
                    className="fe-link"
                    aria-label={`Ver a versão: ${O_QUE[v.o_que]}, ${quandoUsou(v.em)}`}
                    onClick={() =>
                      v.id === atual
                        ? setAntiga(null)
                        : api
                            .versaoDaNota(id, v.id)
                            .then((a) => setAntiga({ ...a, id: v.id }))
                            .catch(falhou)
                    }
                  >
                    Ver
                  </button>
                </div>
              ))}
            </section>
            <div className="fe-acoes">
              <button type="button" className="fe-tirar" onClick={apagar}>
                Apagar a nota
              </button>
            </div>
          </div>
        </div>
      </div>
      {editando && (
        <JanelaNota
          titulo={`Editar ${nota.nome}`}
          sim="Salvar"
          nome={nota.nome}
          texto={nota.texto}
          semQuem
          aoFechar={() => setEditando(false)}
          aoGuardar={async (n) => {
            setNota(await api.editarNota(id, { nome: n.nome, texto: n.texto }));
            setAntiga(null);
            setEditando(false);
          }}
        />
      )}
    </div>
  );
}

export function TextoDaNota({ texto }: { texto: string }) {
  return (
    <div className="gd-texto">
      {partesDaNota(texto).map((bloco, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do texto
        <p key={i}>
          {bloco.map((l, j) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do texto
            <Fragment key={j}>
              {j > 0 && <br />}
              {l.titulo ? <strong>{l.texto}</strong> : l.texto}
            </Fragment>
          ))}
        </p>
      ))}
    </div>
  );
}
