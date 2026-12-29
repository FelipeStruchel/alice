/** As peças de arquivo do PC que mais de uma tela usa: a folhinha do tipo, a pasta, a foto e a tabela. */
import { useEffect, useLayoutEffect, useState } from "react";
import { type Arquivo, CORES_DA_FOLHA, type Previa, type TipoArquivo } from "../../nucleo";
import { useEstiloLembretes } from "../lembretes/comum";
import { Ic } from "../pecas";
import { useArquivos } from "./contexto";

/** Carrega arquivos.css uma vez (o app.css aprovado não muda). Os botões e o menu são os de Avisos. */
export function useEstiloArquivos(ativo = true) {
  useEstiloLembretes(ativo);
  useLayoutEffect(() => {
    if (!ativo || document.querySelector('link[data-estilo="arquivos"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "arquivos.css";
    l.dataset.estilo = "arquivos";
    document.head.append(l);
  }, [ativo]);
}

/** A folhinha com as letras do tipo. A cor diz o que é. */
export function Folhinha({ tipo, selo, t = 34 }: { tipo: TipoArquivo; selo: string; t?: number }) {
  const { fundo, letra } = CORES_DA_FOLHA[tipo];
  return (
    <svg className="aq-folhinha" width={t} height={Math.round((t * 44) / 36)} viewBox="0 0 36 44" aria-hidden="true">
      <path d="M4 0h20l12 12v28a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4z" fill={fundo} />
      <path d="M24 0l12 12H27a3 3 0 0 1-3-3z" fill={letra} opacity=".35" />
      <text x="18" y="32" textAnchor="middle" fontSize={selo.length > 3 ? 9.6 : 11} fontWeight="700" fill={letra}>
        {selo}
      </text>
    </svg>
  );
}

export function PastaDesenho({ t = 30 }: { t?: number }) {
  return (
    <svg className="aq-pasta-desenho" width={t} height={t} viewBox="0 0 38 38" aria-hidden="true">
      <path d="M3 11a4 4 0 0 1 4-4h8l4 4h12a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" fill="#A9ADFF" />
      <path d="M3 16h32v13a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" fill="#D3D5FB" />
    </svg>
  );
}

/** A imagem de uma foto da conversa, buscada quando aparece. */
export function ImagemDoArquivo({ a, lado, alt }: { a: Pick<Arquivo, "id" | "mudado_em">; lado: number; alt: string }) {
  const { api } = useArquivos();
  const [src, setSrc] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: mudado_em busca de novo a foto que ele trocou
  useEffect(() => {
    let vivo = true;
    api.previaDoArquivo(a.id, { lado, resumo: true }).then(
      (p) => vivo && "imagem" in p && setSrc(p.imagem),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, [api, a.id, a.mudado_em, lado]);
  return src ? <img src={src} alt={alt} /> : <span className="aq-vaga" role="img" aria-label={alt} />;
}

const NUMERO = /^-?(R\$|US\$|€)?\s*-?[\d.]+(,\d+)?\s*%?$/;
/** A coluna é de números quando tudo que há nela, fora o título, parece um. */
function colunasDeNumero(linhas: string[][]): boolean[] {
  const n = Math.max(0, ...linhas.map((l) => l.length));
  return Array.from({ length: n }, (_, c) => {
    const vals = linhas.slice(1).flatMap((l) => (l[c]?.trim() ? [l[c].trim()] : []));
    return c > 0 && vals.length > 0 && vals.every((v) => NUMERO.test(v));
  });
}

export function Tabela({ linhas, rotulo }: { linhas: string[][]; rotulo: string }) {
  if (!linhas.length) return <p className="aq-corta">Esta aba está vazia.</p>;
  const num = colunasDeNumero(linhas);
  const cols = num.length;
  const [titulo, ...resto] = linhas;
  return (
    <table className="aq-tabela" aria-label={rotulo}>
      <thead>
        <tr>
          {Array.from({ length: cols }, (_, c) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem da planilha
            <th key={c} scope="col" className={num[c] ? "num" : undefined}>
              {titulo[c] ?? ""}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {resto.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem da planilha
          <tr key={i} className={/^total\b/i.test(l[0] ?? "") ? "total" : undefined}>
            {Array.from({ length: cols }, (_, c) =>
              c === 0 ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem da planilha
                <th key={c} scope="row">
                  {l[c] ?? ""}
                </th>
              ) : (
                // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem da planilha
                <td key={c} className={num[c] ? "num" : undefined}>
                  {l[c] ?? ""}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Um documento do Word ou um texto, sobre papel. */
export function Papel({ p }: { p: Extract<Previa, { tipo: "word" | "texto" }> }) {
  return (
    <div className="aq-papel">
      {p.tipo === "texto" ? (
        <pre>{p.texto}</pre>
      ) : (
        p.blocos.map((b, i) => {
          // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do documento
          if (b.t === "titulo") return b.n > 1 ? <h4 key={i}>{b.texto}</h4> : <h3 key={i}>{b.texto}</h3>;
          if (b.t === "tabela")
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do documento
              <table key={i}>
                <tbody>
                  {b.linhas.map((l, j) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do documento
                    <tr key={j}>
                      {l.map((c, k) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem do documento
                        <td key={k}>{c}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do documento
            <p key={i} className={b.t === "item" ? "aq-item" : undefined}>
              {b.texto}
            </p>
          );
        })
      )}
      {p.cortado && <p className="aq-corta">A prévia mostra só o começo. O arquivo está inteiro.</p>}
    </div>
  );
}

export function Aviso({ forte, children }: { forte?: string; children: React.ReactNode }) {
  return (
    <p role="alert" className="aq-aviso">
      <Ic n="alert" t={18} e="2" />
      <span>
        {forte && <strong>{forte}</strong>}
        {forte ? " " : ""}
        {children}
      </span>
    </p>
  );
}
