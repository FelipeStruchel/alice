/** Arquivos de texto e de código: o começo no cartão e a prévia de cada jeito. Nada aqui roda nem vira página sozinho. */
import { useEffect, useMemo, useState } from "react";
import {
  type Arquivo,
  type DesenhoLimpo,
  ehComando,
  extensaoDoNome,
  FRASE_EM_BRANCO,
  fraseLinhas,
  jeitoDoTexto,
  limparDesenho,
  type OQueMudou,
  type Previa,
  soTexto,
} from "../../nucleo";
import { Ic } from "../pecas";
import { Codigo } from "../visual/Codigo";
import { copiar, useEstiloVisual } from "../visual/contexto";
import { type Imagem, imagemDoDesenho } from "../visual/imagem";
import { Formatado } from "../visual/Texto";
import { trazerTudo, useArquivos } from "./contexto";

type DeTexto = Extract<Previa, { tipo: "texto" }>;

/** Bilhete e registro não têm prévia no cartão: as poucas palavras deles não ajudam a achar o arquivo. */
export function ComecoDoTexto({ nome, texto }: { nome: string; texto: string }) {
  useEstiloVisual();
  const jeito = jeitoDoTexto(nome);
  if ((jeito !== "md" && jeito !== "codigo") || ehComando(nome) || !texto.trim()) return null;
  if (jeito === "md")
    return (
      <div className="aq-lado" aria-hidden="true" inert>
        <Formatado texto={texto.slice(0, 2500)} />
      </div>
    );
  return (
    <div className="aq-lado escuro" aria-hidden="true">
      <pre className="vs-mono">
        <Codigo codigo={texto.split("\n").slice(0, 14).join("\n")} lang={extensaoDoNome(nome)} />
      </pre>
    </div>
  );
}

/** O miolo da prévia. `original`: o texto como está no arquivo. */
export function MioloDoTexto({
  nome,
  p,
  original,
  mais,
}: {
  nome: string;
  p: DeTexto;
  original: boolean;
  /** busca as próximas linhas de um arquivo muito comprido */
  mais?: () => void;
}) {
  useEstiloVisual();
  const jeito = jeitoDoTexto(nome);
  if (!p.texto)
    return (
      <div className="aq-corpo papel">
        <div className="aq-no-meio">
          <p>{FRASE_EM_BRANCO}</p>
        </div>
      </div>
    );
  const corpo =
    jeito === "md" && !original ? (
      <div className="aq-corpo md">
        <Formatado texto={p.texto} />
      </div>
    ) : jeito === "bilhete" ? (
      <div className="aq-corpo bilhete">{p.texto}</div>
    ) : (
      <div className="aq-corpo escrito">
        <pre className={`vs-mono${jeito === "md" ? "" : " linhas"}`}>
          <Codigo
            codigo={p.texto.replace(/\n$/, "")}
            lang={jeito === "corrido" ? "" : extensaoDoNome(nome)}
            numeros={jeito === "codigo"}
          />
        </pre>
      </div>
    );
  return (
    <>
      {corpo}
      {p.cortado && p.ate && p.linhas && (
        <p className="aq-pe-texto">
          {`${fraseLinhas(p.ate, p.linhas)} `}
          {mais && (
            <button type="button" className="aq-link" onClick={mais}>
              Mostrar mais
            </button>
          )}
        </p>
      )}
    </>
  );
}

/** Uma página que a Alice escreveu, no mesmo espaço fechado dos desenhos. */
export function PaginaDela({ nome, texto }: { nome: string; texto: string }) {
  useEstiloVisual();
  const limpa = useMemo<DesenhoLimpo | null>(() => limparDesenho(texto), [texto]);
  const [img, setImg] = useState<Imagem | null>(null);
  const [erro, setErro] = useState(!limpa);
  useEffect(() => {
    if (!limpa) return;
    let vivo = true;
    imagemDoDesenho(limpa, 820, 480).then(
      (i) => vivo && setImg(i),
      () => vivo && setErro(true),
    );
    return () => {
      vivo = false;
    };
  }, [limpa]);
  if (erro)
    return (
      <div className="aq-corpo papel">
        <div className="aq-no-meio">
          <p role="alert">Não consegui mostrar esta página. O código dela está em Código.</p>
        </div>
      </div>
    );
  return (
    <div className="aq-corpo pagina" style={{ background: img?.lados }}>
      {img && <img src={img.src} width={img.largura} height={img.altura} alt={soTexto(nome)} />}
    </div>
  );
}

const SINAL = { "+": "mais", "-": "menos", "": "", "…": "" } as const;
export function LinhasQueMudaram({ m }: { m: OQueMudou }) {
  useEstiloVisual();
  return (
    <div className="aq-corpo escrito">
      <div className="aq-mudou">
        {m.linhas.map(([s, t], i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do arquivo
          <div key={i} className={SINAL[s] || undefined}>
            <b>
              {s === "…" ? "" : s}
              {(s === "+" || s === "-") && <span className="so-leitor">{s === "+" ? " entrou: " : " saiu: "}</span>}
            </b>
            {s === "…" ? "…" : t}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CopiarTudo({ alvo, p }: { alvo: { id: string } | null; p: DeTexto }) {
  const { api, anunciar } = useArquivos();
  const [fez, setFez] = useState<"" | "sim" | "nao">("");
  if (p.cortado && !alvo) return null;
  const levar = async () => {
    const tudo = p.cortado && alvo ? await (await trazerTudo(api, alvo.id)).text() : p.texto;
    await copiar(tudo);
  };
  return (
    <button
      type="button"
      className="lb-btn sec"
      onClick={() =>
        levar()
          .then(
            () => {
              setFez("sim");
              anunciar("Texto copiado.");
            },
            () => setFez("nao"),
          )
          .finally(() => setTimeout(() => setFez(""), 2000))
      }
    >
      <Ic n={fez === "sim" ? "check" : "copiar"} t={16} e="2" />
      {fez === "sim" ? "Copiado" : fez === "nao" ? "Não consegui copiar" : "Copiar tudo"}
    </button>
  );
}

export function useOQueMudou(id: string | null): { m: OQueMudou | null; voltar: () => Promise<Arquivo | null> } {
  const { api } = useArquivos();
  const [m, setM] = useState<OQueMudou | null>(null);
  useEffect(() => {
    if (id) api.oQueMudou(id).then(setM, () => {});
  }, [api, id]);
  return { m, voltar: async () => (id ? api.voltarVersao(id) : null) };
}
