import { useEffect, useState } from "react";
import { type AtualizacaoApp, ponte } from "./appPc";
import { useEstiloComputador } from "./TelaComputador";

/**
 * Atualização pronta (canvas "Alice: app de PC", aprovado em 19/12/2026): a faixa no alto da janela quando o app
 * já baixou e conferiu uma versão nova, com Reiniciar agora, O que mudou (#/computador/atualizacao) e fechar.
 * Fechada, ela volta só para a próxima versão; a bandeja e a notificação continuam avisando.
 */
let ultima: AtualizacaoApp | null = null; // o último aviso do app, para a tela que abrir depois

export function useAtualizacao(): AtualizacaoApp | null {
  const [a, setA] = useState<AtualizacaoApp | null>(ultima);
  useEffect(() => {
    const p = ponte();
    if (!p) return;
    let vivo = true;
    p.info()
      .then((i) => {
        if (i.atualizacao?.pronta) ultima = i.atualizacao;
        if (vivo) setA(ultima ?? i.atualizacao ?? null);
      })
      .catch(() => {});
    const parar = p.aoAtualizacao?.((x) => {
      ultima = x;
      if (vivo) setA(x);
    });
    return () => {
      vivo = false;
      parar?.();
    };
  }, []);
  return a?.pronta ? a : null;
}

const FECHADA = "alice.atualizacao.fechada";

export function FaixaAtualizacao({ sempre = false }: { sempre?: boolean }) {
  useEstiloComputador(); // os botões da faixa são os do app de PC
  const a = useAtualizacao();
  const [fechada, setFechada] = useState(() => sessionStorage.getItem(FECHADA));
  if (!a || (!sempre && fechada === a.versao)) return null;
  return (
    <div className="pc-atualizacao" role="status">
      <span className="pc-atualizacao-ic" aria-hidden="true">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M12 4v11M7 10l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5 20h14" strokeLinecap="round" />
        </svg>
      </span>
      <span className="pc-atualizacao-texto">
        <strong>Versão nova da Alice pronta.</strong> Reiniciar leva uns 20 segundos; a conversa aberta continua de onde
        parou.
      </span>
      <button type="button" className="btn-pc primario" onClick={() => ponte()?.reiniciarParaAtualizar?.()}>
        Reiniciar agora
      </button>
      {!sempre && (
        <a className="btn-pc" href="#/computador/atualizacao">
          O que mudou
        </a>
      )}
      {!sempre && (
        <button
          type="button"
          className="pc-atualizacao-fechar"
          aria-label="Fechar aviso"
          onClick={() => {
            sessionStorage.setItem(FECHADA, a.versao);
            setFechada(a.versao);
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

export function TelaAtualizacao() {
  useEstiloComputador();
  const a = useAtualizacao();
  const hora = a?.baixadaEm
    ? new Date(a.baixadaEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : null;
  return (
    <div className="pc-tela">
      {a ? (
        <>
          <FaixaAtualizacao sempre />
          <h2 className="pc-novidades-titulo">O que mudou na {a.versao}</h2>
          {a.novidades.length ? (
            <ul className="pc-novidades">
              {a.novidades.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : (
            <p className="pc-intro">Esta versão veio sem a lista do que mudou.</p>
          )}
          <p className="pc-nota-pequena">
            Conferida com a assinatura da Alice{hora ? ` às ${hora}` : ""}. Telas, núcleo e app mudam juntos.
          </p>
        </>
      ) : (
        <p className="pc-intro">Nenhuma versão nova esperando. O app procura sozinho e avisa quando houver.</p>
      )}
    </div>
  );
}
