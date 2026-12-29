/** Escolher uma conversa num diálogo, com a mesma busca da barra ("Ligar outra conversa à frente"). */
import { useEffect, useId, useState } from "react";
import { useBuscaDeConversas } from "../../comum/useConversas";
import type { ApiAlice, Conversa } from "../../nucleo";
import { useEstiloLembretes } from "../lembretes/comum";
import { Achado } from "./Achado";
import { useEstiloConversas } from "./contexto";
import { CampoDaBusca, NaoProcurou, Procurando, ultimasAbertasAqui, useAVista } from "./Procurar";

export function EscolherConversa({
  api,
  conversas,
  aoEscolher,
}: {
  api: ApiAlice;
  /** as que podem ser escolhidas */
  conversas: Conversa[];
  aoEscolher: (id: string) => void;
}) {
  useEstiloConversas();
  useEstiloLembretes();
  const [texto, setTexto] = useState("");
  const [sel, setSel] = useState(0);
  const lista = useId();
  const busca = useBuscaDeConversas(api, texto);
  const q = texto.trim();
  const { achadas, demorando, erro } = busca;
  const podem = new Set(conversas.map((c) => c.id));
  const itens = q ? (erro ? [] : (achadas?.itens.filter((c) => podem.has(c.id)) ?? [])) : ultimasAbertasAqui(conversas);
  const escolhida = itens[sel]?.id ?? "";
  useAVista(lista, sel);
  // biome-ignore lint/correctness/useExhaustiveDependencies: só quando a escolha muda
  useEffect(() => aoEscolher(escolhida), [escolhida]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: resultado novo: a primeira volta a ser a escolhida
  useEffect(() => setSel(0), [achadas]);
  return (
    <div className="cv-escolher">
      <CampoDaBusca texto={texto} mudar={setTexto} itens={itens} sel={sel} setSel={setSel} lista={lista} menor />
      <div className="cv-resultado">
        {q && erro ? (
          <NaoProcurou tentar={busca.tentar} />
        ) : q && demorando && !itens.length ? (
          <Procurando />
        ) : itens.length ? (
          <div id={lista} role="listbox" tabIndex={-1} aria-label="Conversas" className="cv-achados">
            {itens.map((c, i) => (
              <Achado
                key={c.id}
                id={`${lista}-${i}`}
                c={c}
                q={q ? (achadas?.q ?? "") : ""}
                escolhida={i === sel}
                aoEscolher={() => setSel(i)}
              />
            ))}
          </div>
        ) : (
          q && achadas && <p className="cv-dica-nome">{`Nenhuma conversa tem "${achadas.q}".`}</p>
        )}
      </div>
    </div>
  );
}
