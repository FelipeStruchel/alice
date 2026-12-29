import { useEffect, useRef, useState } from "react";
import type { ApiAlice, Relatorio } from "../../nucleo";
import { MensagemVisual } from "../visual/contexto";
import { Formatado } from "../visual/Texto";
import {
  Ajuste,
  Arquivo,
  CabSecao,
  Certo,
  duracao,
  Escudo,
  hora,
  Marcado,
  mensagem,
  mesmoDia,
  quando,
  useEstiloFrentes,
} from "./comum";

type Props = { api: ApiAlice; id: string; anunciar: (t: string) => void };

const EXTENSO = ["", "uma", "duas", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez"];

/** "As três ideias" (como no design); uma só vira "A ideia". */
function tituloDosItens(n: number): string {
  if (n === 1) return "A ideia";
  return `As ${EXTENSO[n] ?? n} ideias`;
}

/** Relatório de uma demanda (#/frentes/relatorios/<id>). */
export function TelaRelatorio({ api, id, anunciar }: Props) {
  useEstiloFrentes();
  const [rel, setRel] = useState<Relatorio | { erro: string } | null>(null);
  const [ajuste, setAjuste] = useState("");
  const [guardar, setGuardar] = useState(true);
  const [msg, setMsg] = useState<{ texto: string; ruim: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const caixa = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api.relatorio(id).then(setRel, (e) => setRel({ erro: mensagem(e) }));
  }, [api, id]);

  if (!rel)
    return (
      <div className="pagina">
        <div className="fr-miolo estreito" />
      </div>
    );
  if ("erro" in rel)
    return (
      <div className="pagina">
        <div className="fr-miolo estreito">
          <nav aria-label="Caminho" className="fr-migalha">
            <a href="#/frentes">Frentes</a>
          </nav>
          <p className="msg-form ruim fr-msg">{`Não consegui abrir o relatório: ${rel.erro}`}</p>
        </div>
      </div>
    );

  const r = rel;
  const c = r.conteudo;
  const itens = c.itens ?? [];
  const guardado = !!r.guardado_episodio;
  const linkFrente = `#/frentes/${encodeURIComponent(r.frente_id)}`;

  /** A caixinha marcada guarda o resumo quando ele termina com o relatório (lido, arquivado ou ajuste). */
  async function guardarSePedido(atual: Relatorio): Promise<Relatorio> {
    if (!guardar || atual.guardado_episodio) return atual;
    return api.guardarNaMemoria(atual.id);
  }

  async function agir(acao: () => Promise<Relatorio | null>, feito: string, falha: string) {
    setOcupado(true);
    try {
      let novo = await acao();
      novo = await guardarSePedido(novo ?? r);
      setRel({ ...r, ...novo });
      const texto = guardar && !guardado ? `${feito} O resumo foi guardado na memória da frente.` : feito;
      setMsg({ texto, ruim: false }); // o anúncio já lê; a frase fica na tela sem repetir
      anunciar(texto);
      return true;
    } catch (e) {
      setMsg({ texto: `${falha}: ${mensagem(e)}`, ruim: true });
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function mandarAjuste() {
    if (!ajuste.trim()) {
      setMsg({ texto: "Diga o que ajustar.", ruim: true });
      caixa.current?.focus();
      return;
    }
    const ok = await agir(
      async () => {
        await api.pedirAjuste(r.id, ajuste.trim());
        return { ...r, ajuste: ajuste.trim(), lido: true, novo: false, demanda_status: "na_fila" };
      },
      "Ajuste mandado. A Alice refaz e o relatório novo fica por cima deste.",
      "Não consegui mandar o ajuste",
    );
    if (ok) setAjuste("");
  }

  async function arquivar() {
    const ok = await agir(() => api.arquivarRelatorio(r.id), "Relatório arquivado.", "Não consegui arquivar");
    if (ok) location.hash = linkFrente;
  }

  const meta: string[] = [];
  if (r.pedido_em) {
    meta.push(`Você pediu ${quando(r.pedido_em)}`);
    meta.push(mesmoDia(r.pedido_em, r.criado_em) ? `pronta às ${hora(r.criado_em)}` : `pronta ${quando(r.criado_em)}`);
  } else meta.push(`Pronto ${quando(r.criado_em)}`);
  if (r.duracao_s) meta.push(duracao(r.duracao_s));

  const refazendo = r.demanda_status === "na_fila" || r.demanda_status === "em_andamento";

  return (
    <div className="pagina">
      <div className="fr-miolo estreito">
        <nav aria-label="Caminho" className="fr-migalha">
          <a href="#/frentes">Frentes</a>
          <span aria-hidden="true">/</span>
          <a href={linkFrente}>{r.frente?.nome ?? "Frente"}</a>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Relatório</span>
        </nav>
        <div className="fr-rel-cab">
          {r.tipo === "final" ? (
            <span className="fr-selo fr-selo-finalizada">Relatório final</span>
          ) : refazendo ? (
            <span className="fr-selo fr-selo-pausada">Em ajuste</span>
          ) : (
            <span className="fr-selo fr-selo-ativa">
              <Certo />
              Pronta
            </span>
          )}
          <span className="fr-rel-meta">{meta.join(" · ")}</span>
        </div>
        <h1 className="fr-rel-titulo">{r.titulo}</h1>

        {r.pedido && (
          <div className="fr-pedido">
            <div className="fr-pedido-rotulo">O que você pediu</div>
            <div className="fr-pedido-texto">{r.pedido}</div>
          </div>
        )}

        {c.o_que_fiz && (
          <p className="fr-rel-p-fiz">
            <strong>O que fiz:</strong> <Marcado texto={c.o_que_fiz} />
          </p>
        )}
        {c.o_que_falta && (
          <p className="fr-rel-p-falta">
            <strong>O que falta com você:</strong> <Marcado texto={c.o_que_falta} />
          </p>
        )}
        {c.aconteceu && (
          <p className="fr-rel-p-fiz">
            <strong>O que aconteceu:</strong> <Marcado texto={c.aconteceu} />
          </p>
        )}
        {c.lembrar && (
          <p className="fr-rel-p-falta">
            <strong>Para lembrar:</strong> <Marcado texto={c.lembrar} />
          </p>
        )}
        {c.aberto && (
          <p className="fr-rel-p-falta">
            <strong>Ficou em aberto:</strong> <Marcado texto={c.aberto} />
          </p>
        )}

        {c.detalhes && (
          <section className="fr-secao-rel">
            <MensagemVisual.Provider value={{ em: r.criado_em }}>
              <Formatado texto={c.detalhes} />
            </MensagemVisual.Provider>
          </section>
        )}

        {itens.length > 0 && (
          <section className="fr-secao-rel">
            <CabSecao titulo={tituloDosItens(itens.length)} n={c.itens_nota ?? ""} />
            <ol className="fr-itens">
              {itens.map((it, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: itens de um relatório fixo, na ordem
                <li key={`${i}-${it.titulo}`}>
                  <span className="fr-num">{i + 1}</span>
                  <div className="fr-item-texto">
                    <div className="fr-item-cab">
                      <h3>{it.titulo}</h3>
                      {it.preco && <span className="tab fr-preco">{it.preco}</span>}
                    </div>
                    {it.onde && <p className="fr-item-onde">{it.onde}</p>}
                    {it.nota && (
                      <p className="fr-item-nota">
                        <Marcado texto={it.nota} />
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        {c.como_chegou && c.como_chegou.length > 0 && (
          <section className="fr-secao-rel">
            <details className="fr-como">
              <summary>Como a Alice chegou nisso</summary>
              <ol>
                {c.como_chegou.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ol>
            </details>
          </section>
        )}

        {r.tipo !== "final" && (
          <div className="fr-nada-feito">
            <div role="note" className="fr-aviso fr-aviso-ok">
              <span className="fr-aviso-icone">
                <Escudo />
              </span>
              <div>
                Nada foi comprado nem enviado. Se quiser comprar, peça no ajuste abaixo: a compra entra na fila de
                aprovação.
              </div>
            </div>
          </div>
        )}

        <section className="fr-ajuste" aria-labelledby="aj">
          {r.demanda_id && (
            <>
              <label id="aj" htmlFor="ajuste">
                Pedir um ajuste
              </label>
              <textarea
                ref={caixa}
                id="ajuste"
                rows={2}
                value={ajuste}
                onChange={(e) => setAjuste(e.target.value)}
                placeholder="Por exemplo: algo que chegue amanhã, ou mais barato"
              />
            </>
          )}
          <div className="fr-ajuste-acoes">
            {r.demanda_id && (
              <button className="fr-btn" type="button" disabled={ocupado} onClick={mandarAjuste}>
                <Ajuste />
                Mandar o ajuste
              </button>
            )}
            <button
              className="fr-btn sec"
              type="button"
              disabled={ocupado || r.lido}
              onClick={() => agir(() => api.marcarLido(r.id), "Relatório marcado como lido.", "Não consegui marcar")}
            >
              {r.lido ? "Lido" : "Marcar como lido"}
            </button>
            {!r.arquivado && (
              <button className="fr-btn texto" type="button" disabled={ocupado} onClick={arquivar}>
                <Arquivo tamanho={18} espessura="1.8" />
                Arquivar
              </button>
            )}
            <label className="fr-guardar">
              <input
                type="checkbox"
                checked={guardado || guardar}
                disabled={guardado}
                onChange={(e) => setGuardar(e.target.checked)}
              />
              Guardar o resumo na memória da frente
            </label>
          </div>
          {msg && (
            <p className={`msg-form ${msg.ruim ? "ruim" : "boa"} fr-msg-ajuste`} role={msg.ruim ? "status" : undefined}>
              {msg.texto}
            </p>
          )}
          {r.demanda_id && (
            <p className="fr-rodape-caixa fr-ajuste-nota">
              O ajuste continua a mesma demanda: o relatório novo fica por cima deste, que vai para o histórico.
            </p>
          )}
        </section>

        {r.historico && r.historico.length > 0 && (
          <details className="fr-historico">
            <summary>{`Versões anteriores · ${r.historico.length}`}</summary>
            <ul>
              {r.historico.map((h) => (
                <li key={h.id}>
                  <a href={`#/frentes/relatorios/${encodeURIComponent(h.id)}`}>{`Versão de ${quando(h.criado_em)}`}</a>
                  {h.ajuste && <span className="fr-lado-meta">{`Você pediu: ${h.ajuste}`}</span>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}
