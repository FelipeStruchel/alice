/**
 * Revisar a sugestão de frente nova (#/frentes/sugestoes/<id>) e criar uma frente por conta própria
 * (#/frentes/nova, id null): a mesma tela, com os campos em branco e sem trechos.
 */
import { useEffect, useId, useState } from "react";
import type { ApiAlice, CorFrente, Frente, SugestaoFrente, TrechoSugerido } from "../../nucleo";
import {
  Caminho,
  contar,
  diaHoraCurto,
  IconeFaisca,
  NOME_DA_COR,
  ORDEM_CORES,
  origemDoChat,
  quandoRelativo,
  useEstiloRevisar,
} from "./revisar-comum";

type Props = { api: ApiAlice; anunciar: (t: string) => void; id: string | null };

/** A cor que nenhuma frente ativa usa (a primeira na ordem do design); se todas estão em uso, azul. */
function corLivre(frentes: Frente[]): CorFrente {
  const usadas = new Set(frentes.filter((f) => f.status === "ativa").map((f) => f.cor));
  return ORDEM_CORES.find((c) => !usadas.has(c)) ?? "azul";
}

/** Trechos agrupados por chat, na ordem em que aparecem. */
function porChat(trechos: TrechoSugerido[]) {
  const grupos: { chat: string; origem?: string; trechos: TrechoSugerido[] }[] = [];
  for (const t of trechos) {
    const g = grupos.find((x) => x.chat === t.chat);
    if (g) g.trechos.push(t);
    else grupos.push({ chat: t.chat, origem: t.origem, trechos: [t] });
  }
  return grupos;
}

function rotuloCriar(trechos: number, tarefa: boolean): string {
  const partes = [trechos ? contar(trechos, "trecho", "trechos") : "", tarefa ? "1 tarefa" : ""].filter(Boolean);
  return partes.length ? `Criar a frente com ${partes.join(" e ")}` : "Criar a frente";
}

export function TelaSugestao({ api, anunciar, id }: Props) {
  useEstiloRevisar();
  const uid = useId();
  const [sug, setSug] = useState<SugestaoFrente | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [cor, setCor] = useState<CorFrente>("azul");
  const [serve, setServe] = useState("");
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set());
  const [comTarefa, setComTarefa] = useState(true);
  const [naoSugerir, setNaoSugerir] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    api.frentes().then(
      (l) => vivo && setCor(corLivre(l.frentes)),
      () => {},
    );
    if (id)
      api.sugestao(id).then(
        (s) => {
          if (!vivo) return;
          setSug(s);
          setNome(s.nome);
          setServe(s.para_que_serve);
          setMarcados(new Set(s.trechos.filter((t) => t.marcado).map((t) => t.episodio_id)));
          setComTarefa(!!s.tarefa);
        },
        (e: Error) => vivo && setErroCarga(e.message),
      );
    return () => {
      vivo = false;
    };
  }, [api, id]);

  const nova = id === null;
  if (!nova && !sug) {
    return (
      <div className="pagina">
        <div className="rv-miolo">
          <Caminho atual="Sugestão da Alice" />
          {erroCarga && (
            <p className="msg-form ruim rv-aviso" role="alert">
              {`Não consegui abrir a sugestão: ${erroCarga}`}
            </p>
          )}
        </div>
      </div>
    );
  }

  const trechos = sug?.trechos ?? [];
  const nMarcados = trechos.filter((t) => marcados.has(t.episodio_id)).length;
  const levaTarefa = !!sug?.tarefa && comTarefa;
  const letra = nome.trim().charAt(0).toUpperCase();

  async function criar() {
    if (!nome.trim()) {
      setErro("Dê um nome à frente.");
      return;
    }
    setOcupado(true);
    setErro(null);
    try {
      const f = sug
        ? await api.aceitarSugestao(sug.id, {
            nome: nome.trim(),
            cor,
            para_que_serve: serve.trim(),
            trechos: trechos.filter((t) => marcados.has(t.episodio_id)).map((t) => t.episodio_id),
            com_tarefa: levaTarefa,
          })
        : await api.criarFrente({ nome: nome.trim(), cor, para_que_serve: serve.trim() });
      anunciar(`Frente ${f.nome} criada.`);
      location.hash = `#/frentes/${encodeURIComponent(f.id)}`;
    } catch (e) {
      setErro((e as Error).message);
      setOcupado(false);
    }
  }

  async function recusar() {
    if (!sug) return;
    setOcupado(true);
    setErro(null);
    try {
      await api.recusarSugestao(sug.id, naoSugerir);
      anunciar("Sugestão recusada.");
      location.hash = "#/frentes";
    } catch (e) {
      setErro((e as Error).message);
      setOcupado(false);
    }
  }

  const trocar = (eid: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(eid)) n.delete(eid);
      else n.add(eid);
      return n;
    });

  return (
    <div className="pagina">
      <div className="rv-miolo">
        <Caminho atual={nova ? "Nova frente" : "Sugestão da Alice"} />
        {sug && (
          <div className="rv-sobre">
            <span className="rv-etiqueta-sug">
              <IconeFaisca />
              Sugestão da Alice
            </span>
            <span className="rv-apoio">{`Na fila de aprovação desde ${quandoRelativo(sug.criada_em)}`}</span>
          </div>
        )}
        <h1 className={sug ? "rv-titulo rv-titulo-sug" : "rv-titulo"}>{sug ? sug.titulo : "Nova frente"}</h1>
        <p className="rv-lide">
          {sug
            ? `${sug.motivo} Nada muda até você criar; dá para trocar o nome e tirar trechos.`
            : "Dê um nome e diga para que serve. Depois você liga conversas e trechos a ela."}
        </p>

        <div className="rv-campos">
          <div>
            <label className="rv-rotulo" htmlFor={`${uid}-nome`}>
              Nome
            </label>
            <input id={`${uid}-nome`} className="rv-entrada" value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          <div>
            <span className="rv-rotulo">Cor</span>
            {/* biome-ignore lint/a11y/useSemanticElements: estrutura do design aprovado (grupo com rótulo) */}
            <div role="group" aria-label="Cor da frente" className="rv-cores">
              {ORDEM_CORES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={cor === c}
                  aria-label={`Cor ${NOME_DA_COR[c]}`}
                  className={`rv-cor rv-cor-${c}`}
                  onClick={() => setCor(c)}
                >
                  {letra}
                </button>
              ))}
            </div>
          </div>
          <div className="rv-campo-largo">
            <label className="rv-rotulo" htmlFor={`${uid}-serve`}>
              Para que serve
            </label>
            <textarea
              id={`${uid}-serve`}
              className="rv-entrada rv-area"
              rows={2}
              value={serve}
              onChange={(e) => setServe(e.target.value)}
            />
            <span className="rv-ajuda">A Alice usa esta frase para decidir o que é desta frente.</span>
          </div>
        </div>

        {sug && trechos.length > 0 && (
          <section className="rv-secao">
            <div className="rv-cab-secao">
              <h2>Trechos que entram</h2>
              <span className="rv-apoio">{`${nMarcados} de ${trechos.length} marcados`}</span>
              <span className="rv-empurra" />
            </div>
            <div className="rv-grupos">
              {porChat(trechos).map((g) => {
                const o = origemDoChat(g.origem);
                return (
                  <div key={g.chat} className="rv-cartao rv-grupo">
                    <div className="rv-grupo-cab">
                      <span className="rv-nevoa">{o.icone}</span>
                      <strong>{g.chat}</strong>
                      <span className="rv-meta">{o.rotulo}</span>
                    </div>
                    <ul className="rv-itens">
                      {g.trechos.map((t) => (
                        <li key={t.episodio_id}>
                          <label className="rv-item">
                            <input
                              type="checkbox"
                              checked={marcados.has(t.episodio_id)}
                              onChange={() => trocar(t.episodio_id)}
                            />
                            <span className="rv-item-texto">
                              <span className="rv-meta">{`${diaHoraCurto(t.em)} · ${t.quem}`}</span>
                              <span className="rv-item-corpo">{`“${t.texto}”`}</span>
                              {t.nota && <span className="rv-item-nota">{t.nota}</span>}
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
            <p className="rv-rodape-secao">
              O resto de cada conversa fica onde está. Um trecho pode estar em mais de uma frente, e você pode ligar
              outros depois.
            </p>
          </section>
        )}

        {sug?.tarefa && (
          <section className="rv-secao rv-secao-tarefa">
            <div className="rv-cab-secao">
              <h2>Tarefa agendada que vem junto</h2>
              <span className="rv-empurra" />
            </div>
            <div className="rv-cartao rv-cartao-tarefa">
              <ul className="rv-itens">
                <li>
                  <label className="rv-item">
                    <input type="checkbox" checked={comTarefa} onChange={() => setComTarefa(!comTarefa)} />
                    <span className="rv-item-texto">
                      <span className="rv-meta">{`${sug.tarefa.quando} · Tarefa agendada`}</span>
                      <span className="rv-item-corpo">{sug.tarefa.titulo}</span>
                    </span>
                  </label>
                </li>
              </ul>
            </div>
          </section>
        )}

        <div className="rv-acoes">
          <button type="button" className="rv-btn" disabled={ocupado} onClick={criar}>
            {rotuloCriar(nMarcados, levaTarefa)}
          </button>
          {sug ? (
            <>
              <button type="button" className="rv-btn rv-btn-perigo" disabled={ocupado} onClick={recusar}>
                Recusar
              </button>
              <label className="rv-nao-sugerir">
                <input type="checkbox" checked={naoSugerir} onChange={() => setNaoSugerir(!naoSugerir)} />
                Ao recusar, não sugerir de novo para este assunto
              </label>
            </>
          ) : (
            <a className="rv-btn rv-btn-link" href="#/frentes">
              Voltar
            </a>
          )}
        </div>
        {erro && (
          <p className="msg-form ruim rv-aviso" role="alert">
            {erro}
          </p>
        )}
      </div>
    </div>
  );
}
