/**
 * Primeiros passos no topo das conversas novas (canvas "Alice: primeira instalação revisada": "Primeira conversa" e
 * "Primeiros passos: estados", aprovados em 21/12/2026). Cada passo se marca sozinho quando a pessoa faz o passo,
 * aqui ou na tela dele.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiAlice } from "../nucleo";
import { type EstadoPassos, lerPrimeirosPassos, PASSOS, type Passos } from "../nucleo/primeirosPassos";
import { ehErroConta, ponte } from "./appPc";

const DESTINO: Record<keyof Passos, string> = {
  celular: "#/celulares/parear",
  whatsapp: "#/whatsapp",
  agenda: "#/conectores/google-agenda",
  frente: "#/frentes/nova",
};

const ICONE: Record<keyof Passos, React.ReactNode> = {
  celular: (
    <>
      <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
      <path d="M11 18.5h2" />
    </>
  ),
  whatsapp: (
    <>
      <path d="M5 19l1.2-3.6A8 8 0 1 1 9 18.2z" />
      <path d="M9.5 9.5c.3 1.8 2.2 3.8 4 4.3l1.2-1.1 1.8.9-.5 1.8c-3.2.2-7-3.6-6.8-6.8l1.8-.5.9 1.8z" />
    </>
  ),
  agenda: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </>
  ),
  frente: (
    <>
      <path d="M12 4l8 4-8 4-8-4z" />
      <path d="M4 12l8 4 8-4M4 16l8 4 8-4" />
    </>
  ),
};

const Svg = ({ children, t = 16, e = "1.8" }: { children: React.ReactNode; t?: number; e?: string }) => (
  <svg
    width={t}
    height={t}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={e}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);
const FEITO = (
  <Svg e="2.4">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);
const FECHAR = (
  <Svg t={18} e="2">
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);

export function useEstiloPrimeirosPassos() {
  useEffect(() => {
    if (document.querySelector('link[data-estilo="primeiros-passos"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "primeiros-passos.css";
    l.dataset.estilo = "primeiros-passos";
    document.head.append(l);
  }, []);
}

export function PrimeirosPassos({ api }: { api: ApiAlice }) {
  useEstiloPrimeirosPassos();
  const [e, setE] = useState<EstadoPassos | null>(null);
  const [esperando, setEsperando] = useState(false);
  const [verde, setVerde] = useState(false); // os quatro feitos nesta conversa: a faixa verde fica até ela fechar
  const [aviso, setAviso] = useState(false);
  const vivo = useRef(true);

  const ler = useCallback(() => {
    lerPrimeirosPassos(api, false).then(
      (x) => {
        if (!vivo.current) return;
        if (x.feitos === 4 && !x.concluida_em && !x.fechada_em) {
          setVerde(true);
          api.mudarPrimeirosPassos({ concluida: true }).catch(() => {});
        }
        setE(x);
      },
      () => {},
    );
  }, [api]);

  useEffect(() => {
    vivo.current = true;
    ler();
    const t = setInterval(ler, 20_000);
    ponte()
      ?.conta?.()
      .then(
        (d) => {
          if (vivo.current && !ehErroConta(d)) setEsperando(d.conta?.situacao === "esperando");
        },
        () => {},
      );
    return () => {
      vivo.current = false;
      clearInterval(t);
    };
  }, [ler]);

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(false), 6000);
    return () => clearTimeout(t);
  }, [aviso]);

  if (aviso)
    return (
      <p className="pp-aviso" role="status">
        Lista fechada. Dá para mostrar de novo em Ajustes &gt; Sua conta.
        <button
          type="button"
          className="pp-desfazer"
          onClick={() => {
            setAviso(false);
            api.mudarPrimeirosPassos({ fechada: false }).then(
              () => ler(),
              () => {},
            );
          }}
        >
          Desfazer
        </button>
      </p>
    );
  if (!e || e.fechada_em) return null;
  const fechar = () => {
    const primeira = !e.ja_fechou;
    setE({ ...e, fechada_em: "agora" });
    api.mudarPrimeirosPassos({ fechada: true }).catch(() => {});
    if (primeira && !verde) setAviso(true);
  };
  if (e.feitos === 4) {
    if (!verde) return null;
    return (
      <section aria-label="Primeiros passos" className="pp-feitos">
        <span className="pp-bola feita">{FEITO}</span>
        <span className="pp-feitos-texto">
          <strong>Primeiros passos feitos.</strong> A Alice já fala com você no celular, lê o WhatsApp e a Agenda e
          guarda cada assunto na sua frente.
        </span>
        <button type="button" aria-label="Fechar" className="pp-fechar" onClick={fechar}>
          {FECHAR}
        </button>
      </section>
    );
  }
  return (
    <section aria-label="Primeiros passos" className="pp">
      <div className="pp-topo">
        <h2>Primeiros passos</h2>
        <span className="pp-conta">{e.feitos} de 4</span>
        <span className="pp-barra" aria-hidden="true">
          <span style={{ width: `${(e.feitos / 4) * 100}%` }} />
        </span>
        <button type="button" aria-label="Fechar primeiros passos" className="pp-fechar" onClick={fechar}>
          {FECHAR}
        </button>
      </div>
      <ul>
        {PASSOS.map((p) => {
          const feito = e.passos[p.id];
          return (
            <li key={p.id}>
              <span className={feito ? "pp-bola feita" : "pp-bola"}>{feito ? FEITO : <Svg>{ICONE[p.id]}</Svg>}</span>
              <div className="pp-texto">
                <span className={feito ? "pp-titulo feito" : "pp-titulo"}>{p.titulo}</span>
                <span>{p.texto}</span>
              </div>
              {feito ? (
                <span className="pp-pronto">Pronto</span>
              ) : p.id === "celular" && esperando ? (
                <span className="pp-depois">
                  <Svg t={14} e="2">
                    <circle cx="12" cy="12" r="8" />
                    <path d="M12 7.5V12l3 2" />
                  </Svg>
                  Depois da aprovação
                </span>
              ) : (
                <a className="btn-pc pequeno" href={DESTINO[p.id]}>
                  {p.acao}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
