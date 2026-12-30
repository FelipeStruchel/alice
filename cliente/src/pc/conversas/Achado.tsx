/** O que a busca achou, com a palavra em lavanda (o amarelo é da memória). */
import { type ConversaAchada, dataDaConversa, nomeDaConversa, pedacosAchados, vezesQueAparece } from "../../nucleo";
import { Inicial } from "../frentes/comum";
import { Ic } from "../pecas";

export function Marcas({ texto, q }: { texto: string; q: string }) {
  if (!q) return <>{texto}</>;
  return (
    <>
      {pedacosAchados(texto, q).map((p, i) =>
        p.acha ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <mark key={i} className="cv-acha">
            {p.v}
          </mark>
        ) : (
          p.v
        ),
      )}
    </>
  );
}

type Item = Pick<ConversaAchada, "id" | "titulo" | "atualizada_em" | "fixada" | "frentes"> &
  Partial<Pick<ConversaAchada, "trecho" | "vezes" | "pela_frente">>;

/** Uma conversa na busca: o nome, a data, o pedaço em que a palavra aparece e a frente. */
export function Achado({
  id,
  c,
  q,
  escolhida,
  aoPassar,
  aoEscolher,
}: {
  id: string;
  c: Item;
  q: string;
  escolhida: boolean;
  /** no diálogo de escolher, só o clique escolhe */
  aoPassar?: () => void;
  aoEscolher: () => void;
}) {
  const vezes = c.vezes ? vezesQueAparece(c as ConversaAchada) : null;
  const frente = c.pela_frente ? undefined : c.frentes?.[0];
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: as teclas são do campo da busca, que continua com o foco
    <div
      id={id}
      role="option"
      tabIndex={-1}
      aria-selected={escolhida}
      className="cv-achado"
      onMouseMove={escolhida ? undefined : aoPassar}
      onClick={aoEscolher}
    >
      <span className="cv-achado-nome">
        {c.fixada && <Ic n="alfinete" t={15} e="2" />}
        <strong title={c.titulo}>
          <Marcas texto={nomeDaConversa(c)} q={q} />
        </strong>
        <span className="cv-data">{dataDaConversa(c.atualizada_em)}</span>
      </span>
      {c.trecho && (
        <span className="cv-trecho">
          <b>{c.trecho.papel === "felipe" ? "Você:" : "Alice:"}</b> <Marcas texto={c.trecho.texto} q={q} />
        </span>
      )}
      {(frente || vezes || c.pela_frente) && (
        <span className="cv-achado-pe">
          {frente && (
            <span className="cv-frente">
              <Inicial cor={frente.cor} letra={frente.inicial} tamanho={18} />
              {frente.nome}
            </span>
          )}
          {vezes && <span>{vezes}</span>}
          {c.pela_frente && (
            <span>
              {"Uma parte está na frente "}
              <Marcas texto={c.pela_frente} q={q} />
            </span>
          )}
        </span>
      )}
    </div>
  );
}
