/** Peças do Mexer no PC (canvas "Alice: ferramentas, cofre e mexer no PC", aprovado em 30/12/2026). */
import { useLayoutEffect } from "react";
import { linhaDoInteiro, type PcInteiro } from "../../nucleo";
import { useEstiloGuardados } from "../guardados/pecas";
import { Ic } from "../pecas";

/** O CSS destas telas vem depois do de ferramentas e do cofre, de onde saem os botões, as caixas e as janelas. */
export function useEstiloMexer() {
  useEstiloGuardados();
  useLayoutEffect(() => {
    if (document.querySelector('link[data-estilo="mexer"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "mexer.css";
    l.dataset.estilo = "mexer";
    document.head.append(l);
  }, []);
}

/** Ligou, desligou ou liberou: a barra lateral e as conversas abertas olham de novo. */
export const EVENTO_MEXER = "alice:mexer";
export const mexerMudou = () => window.dispatchEvent(new Event(EVENTO_MEXER));

export function PontoEstado({ ligado, children }: { ligado: boolean | "sempre"; children: React.ReactNode }) {
  return (
    <span className={`mx-ponto${ligado === "sempre" ? " atento" : ligado ? " ok" : ""}`}>
      <i aria-hidden="true" />
      {children}
    </span>
  );
}

export function Chave({
  ligada,
  rotulo,
  ocupada,
  aoMudar,
}: {
  ligada: boolean;
  rotulo: string;
  ocupada?: boolean;
  aoMudar: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligada}
      aria-label={rotulo}
      className="mx-chave"
      disabled={ocupada}
      onClick={() => aoMudar(!ligada)}
    >
      <i />
    </button>
  );
}

/** Uma linha com ícone, título, linha de baixo e o que dá para fazer à direita. */
export function LinhaIcone({
  icone,
  titulo,
  sub,
  acoes,
}: {
  icone: Parameters<typeof Ic>[0]["n"];
  titulo: React.ReactNode;
  sub?: React.ReactNode;
  acoes?: React.ReactNode;
}) {
  return (
    <li className="mx-item">
      <Ic n={icone} t={22} />
      <div>
        <span className="t">{titulo}</span>
        {sub && <span className="s">{sub}</span>}
      </div>
      {acoes && <span className="mx-acoes">{acoes}</span>}
    </li>
  );
}

/** "Só ler" ou "Ler e escrever", com o que cada uma quer dizer. */
export function Radios<T extends string>({
  nome,
  rotulo,
  opcoes,
  valor,
  aoMudar,
}: {
  nome: string;
  rotulo: string;
  opcoes: { valor: T; texto: string; sobre?: string }[];
  valor: T;
  aoMudar: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="mx-radios">
      {opcoes.map((o) => (
        <label key={o.valor} className={o.sobre ? "forte" : undefined}>
          <input type="radio" name={nome} checked={valor === o.valor} onChange={() => aoMudar(o.valor)} />
          <span>
            {o.texto}
            {o.sobre && <small>{o.sobre}</small>}
          </span>
        </label>
      ))}
    </div>
  );
}

/** Na barra lateral, o tempo todo, enquanto o PC inteiro estiver ligado. */
export function InteiroNaLateral({ i }: { i: PcInteiro }) {
  useEstiloMexer();
  return (
    <a href="#/conectores/mexer" className="mx-lateral">
      <Ic n="pc" t={16} e="2" />
      <span>{linhaDoInteiro(i)}</span>
    </a>
  );
}
