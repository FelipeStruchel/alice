import { useCallback, useEffect, useRef, useState } from "react";
import { type EstadoAlice, type LinhaRegistro, ponte, useEstadoAlice } from "./appPc";
import { useEstiloComputador } from "./TelaComputador";

const NOMES: Record<string, string> = {
  api: "Alice",
  busca: "Busca por sentido",
  grafo: "Grafo",
  whatsapp: "WhatsApp",
  navegador: "Navegador",
  no: "Fora de casa",
};
const ORDEM = ["api", "busca", "grafo", "whatsapp", "navegador", "no"];

function partesDe(estado: EstadoAlice | null): string[] {
  const tem = new Set(estado?.partes.map((p) => p.nome) ?? []);
  return ORDEM.filter((n) => tem.has(n));
}

/** Registros (tela aprovada em 19/12/2026): o que cada peça escreveu, para descobrir por que algo parou. */
export function TelaRegistros({ parte: inicial, anunciar }: { parte: string | null; anunciar: (t: string) => void }) {
  useEstiloComputador();
  const app = ponte();
  const estado = useEstadoAlice();
  const [parte, setParte] = useState<string | null>(inicial);
  const [soProblemas, setSoProblemas] = useState(inicial !== null);
  const [aoVivo, setAoVivo] = useState(false);
  const [linhas, setLinhas] = useState<LinhaRegistro[] | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const caixa = useRef<HTMLDivElement>(null);

  const ler = useCallback(async () => {
    if (!app) return;
    try {
      const r = await app.registros({ parte: parte ?? undefined, soProblemas, linhas: 300 });
      setLinhas(r.linhas);
    } catch {
      setLinhas([]);
    }
  }, [app, parte, soProblemas]);

  useEffect(() => {
    titulo.current?.focus();
  }, []);
  useEffect(() => {
    void ler();
  }, [ler]);
  useEffect(() => {
    if (!aoVivo) return;
    const t = setInterval(ler, 2000);
    return () => clearInterval(t);
  }, [aoVivo, ler]);
  // Ao vivo, a caixa acompanha a última linha.
  useEffect(() => {
    if (aoVivo && linhas && caixa.current) caixa.current.scrollTop = caixa.current.scrollHeight;
  }, [aoVivo, linhas]);

  if (!app) return null;

  const copiar = async () => {
    try {
      const r = await app.registros({ parte: parte ?? undefined, soProblemas, linhas: 2000, paraCopiar: true });
      const texto = r.linhas.map((l) => `${l.data} ${l.hora} ${l.nivel} ${l.parte} ${l.texto}`).join("\n");
      await app.copiar(texto);
      anunciar("Registros copiados, sem o que está no cofre e sem números de telefone.");
    } catch {
      anunciar("Não consegui copiar os registros.");
    }
  };

  const chips: [string | null, string][] = [
    [null, "Todas"],
    ...partesDe(estado).map((n): [string, string] => [n, NOMES[n] ?? n]),
    ["supervisor", "Supervisor"],
  ];

  return (
    <div className="pc-tela larga" id="registros">
      <nav aria-label="Caminho" className="pc-caminho">
        <a href="#/computador">Este computador</a>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Registros</span>
      </nav>
      <h1 ref={titulo} tabIndex={-1}>
        Registros
      </h1>
      <p className="pc-intro">
        O que cada peça escreveu. Útil para descobrir por que algo parou, ou para mandar a quem ajuda você.
      </p>
      <div className="reg-filtros">
        <fieldset className="reg-chips">
          <legend className="pc-oculto">Peça</legend>
          {chips.map(([n, rotulo]) => (
            <button key={rotulo} type="button" className="chip" aria-pressed={parte === n} onClick={() => setParte(n)}>
              {rotulo}
            </button>
          ))}
        </fieldset>
        <label>
          <input type="checkbox" checked={soProblemas} onChange={(e) => setSoProblemas(e.target.checked)} />
          Só avisos e erros
        </label>
      </div>
      <div ref={caixa} className="reg-caixa" role="log" aria-live={aoVivo ? "polite" : "off"}>
        {linhas && linhas.length === 0 && (
          <p className="reg-vazio">{soProblemas ? "Nenhum aviso ou erro por aqui." : "Nada escrito ainda."}</p>
        )}
        {linhas?.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: linhas de registro não têm id e duas podem ser iguais
          <div className="reg-linha" key={`${l.data}${l.hora}${i}`}>
            <span className="h">{l.hora}</span>
            <span className={`n ${l.nivel}`}>{l.nivel}</span>
            <span className="p">{l.parte}</span>
            <span className="t">{l.texto}</span>
          </div>
        ))}
      </div>
      <div className="reg-acoes">
        <button type="button" className="btn-pc" onClick={copiar}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="8" y="8" width="12" height="12" rx="2" />
            <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
          </svg>
          Copiar
        </button>
        <button type="button" className="btn-pc" onClick={() => app.abrirPasta("registros")}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          </svg>
          Abrir a pasta dos registros
        </button>
        <button type="button" className="btn-pc" aria-pressed={aoVivo} onClick={() => setAoVivo(!aoVivo)}>
          Acompanhar ao vivo
        </button>
      </div>
      <div className="reg-aviso">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#3438D1"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
        <span>
          Antes de copiar, a Alice tira dos registros tudo que estiver no cofre e os números de telefone. Mesmo assim,
          confira antes de mandar para alguém.
        </span>
      </div>
    </div>
  );
}
