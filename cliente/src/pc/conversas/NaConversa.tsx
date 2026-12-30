/** No alto da conversa: o nome com os três pontos, o aviso do nome que a Alice deu e a faixa de procurar nela. */
import { useEffect, useRef, useState } from "react";
import type { Conversa } from "../../nucleo";
import { useEstiloLembretes } from "../lembretes/comum";
import { Ic } from "../pecas";
import { useDasConversas, useEstiloConversas } from "./contexto";
import { MenuDaConversa } from "./MenuDaConversa";
import { CampoDoNome } from "./Nome";

/** `provisorio`: o que aparece enquanto a conversa não tem nome (ele mandou só um arquivo, ou acabou de começar). */
export function NomeNoAlto({
  conversa,
  provisorio,
  procurarNela,
}: {
  conversa: Conversa;
  provisorio: string;
  procurarNela: () => void;
}) {
  const c = conversa.titulo ? conversa : { ...conversa, titulo: provisorio };
  useEstiloConversas();
  const [editando, setEditando] = useState(false);
  // o nome que chegou enquanto ele estava aqui: a frase some quando ele sai da conversa ou troca o nome
  const veio = useRef(c.nome_de);
  const [deu, setDeu] = useState(false);
  useEffect(() => {
    if (veio.current === "comeco" && c.nome_de === "alice") setDeu(true);
    if (c.nome_de !== "alice") setDeu(false);
    veio.current = c.nome_de;
  }, [c.nome_de]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "F2" || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      setEditando(true);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);
  if (editando) return <CampoDoNome c={c} noAlto aoFechar={() => setEditando(false)} />;
  return (
    <div className="cv-alto">
      <div>
        {c.fixada && (
          <span className="cv-fixada" title="Fixada">
            <Ic n="alfinete" t={16} e="2" />
          </span>
        )}
        <h1 title={c.titulo} onDoubleClick={() => setEditando(true)}>
          {c.titulo}
        </h1>
        <MenuDaConversa c={c} renomear={() => setEditando(true)} procurarNela={procurarNela} />
      </div>
      {deu && (
        <p role="status">
          Dei este nome à conversa.{" "}
          <button type="button" onClick={() => setEditando(true)}>
            Trocar
          </button>
        </p>
      )}
    </div>
  );
}

export function FaixaDeAchar({
  q,
  mudar,
  total,
  atual,
  irPara,
  daBusca,
  aoFechar,
}: {
  q: string;
  mudar: (q: string) => void;
  total: number;
  /** a partir de zero */
  atual: number;
  irPara: (n: number) => void;
  /** veio da busca de conversas: dá para voltar a ela */
  daBusca: boolean;
  aoFechar: () => void;
}) {
  useEstiloConversas();
  useEstiloLembretes();
  const { procurar } = useDasConversas();
  const campo = useRef<HTMLInputElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: só ao abrir; quem veio da busca já escreveu
  useEffect(() => {
    if (daBusca) return;
    campo.current?.focus();
    campo.current?.select();
  }, []);
  const andar = (n: number) => total && irPara((atual + n + total) % total);
  return (
    <search className="cv-faixa" aria-label="Procurar nesta conversa">
      <div>
        <Ic n="search" t={17} e="2" />
        <input
          ref={campo}
          id="achar-na-conversa"
          type="text"
          aria-label="Procurar nesta conversa"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          value={q}
          onChange={(e) => mudar(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") andar(e.shiftKey ? -1 : 1);
            else if (e.key === "Escape") aoFechar();
            else return;
            e.preventDefault();
          }}
        />
      </div>
      <span role="status">{!q.trim() ? "" : total ? `${atual + 1} de ${total}` : "Nenhum trecho"}</span>
      <button type="button" aria-label="Trecho anterior" disabled={!total} onClick={() => andar(-1)}>
        <Ic n="up" t={18} e="2.2" />
      </button>
      <button type="button" aria-label="Próximo trecho" disabled={!total} onClick={() => andar(1)}>
        <Ic n="down" t={18} e="2.2" />
      </button>
      {daBusca && (
        <button type="button" className="lb-link menor cv-voltar" onClick={() => procurar(q)}>
          Voltar para a busca
        </button>
      )}
      <button type="button" className="cv-fechar" aria-label="Fechar a busca" onClick={aoFechar}>
        <Ic n="x" t={20} e="2" />
      </button>
    </search>
  );
}
