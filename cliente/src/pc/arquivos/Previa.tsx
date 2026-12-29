/** A prévia dentro da Alice: PDF página a página, foto, planilha com as abas, documento e texto. Só para ver. */
import { useEffect, useState } from "react";
import {
  type AlvoPrevia,
  type Arquivo,
  abrirNoPrograma,
  comArtigo,
  detalheDoArquivo,
  ehCsv,
  ehPagina,
  jeitoDoTexto,
  megas,
  PESADO_DEMAIS,
  type Previa,
  quandoDoArquivo,
} from "../../nucleo";
import { Onda } from "../icones";
import { Ic } from "../pecas";
import { Duas } from "../visual/Maior";
import { useDialogo } from "./Apagar";
import { type AlvoArquivo, type FotosDaMensagem, useAcoesDoArquivo, useArquivos } from "./contexto";
import { CopiarTudo, LinhasQueMudaram, MioloDoTexto, PaginaDela, useOQueMudou } from "./DeTexto";
import { Recados, TresPontos } from "./Menu";
import { Aviso, Papel, Tabela, useEstiloArquivos } from "./pecas";

type Dados = Pick<Arquivo, "nome" | "tipo" | "selo" | "detalhe" | "tamanho"> & Partial<Arquivo>;

export function PreviaDialogo({
  alvo,
  fotos,
  aoFechar,
}: {
  alvo: AlvoPrevia;
  fotos?: FotosDaMensagem;
  aoFechar: () => void;
}) {
  useEstiloArquivos();
  const dlg = useDialogo(aoFechar);
  const [foto, setFoto] = useState(() =>
    "arquivo" in alvo ? Math.max(0, fotos?.findIndex((f) => f.id === alvo.arquivo) ?? 0) : 0,
  );
  const atual: AlvoPrevia = fotos?.length ? { arquivo: fotos[foto].id } : alvo;
  const chave = "arquivo" in atual ? atual.arquivo : atual.nome;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc já fecha o dialog; isto é o clique no fundo
    <dialog
      ref={dlg}
      className="aq-previa"
      aria-label={"nome" in alvo ? alvo.nome : "Prévia do arquivo"}
      onClick={(e) => e.target === dlg.current && dlg.current?.close()}
    >
      <Conteudo
        key={chave}
        alvo={atual}
        lugar={fotos && fotos.length > 1 ? { n: foto, de: fotos.length, ir: setFoto } : undefined}
        fechar={() => dlg.current?.close()}
      />
    </dialog>
  );
}

const paraAcoes = (a: AlvoPrevia): AlvoArquivo => ("arquivo" in a ? { id: a.arquivo } : a);

function Conteudo({
  alvo,
  lugar,
  fechar,
}: {
  alvo: AlvoPrevia;
  lugar?: { n: number; de: number; ir: (n: number) => void };
  fechar: () => void;
}) {
  const { api, mudou: mudouAlgo, apagar } = useArquivos();
  const [d, setD] = useState<Dados | null>(null);
  const [p, setP] = useState<Previa | null>(null);
  const [pagina, setPagina] = useState(("pagina" in alvo && alvo.pagina) || 1);
  const [aba, setAba] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [demora, setDemora] = useState(false);
  /** 0: formatado, página ou tabela. 1: o texto como está no arquivo. */
  const [jeito, setJeito] = useState<0 | 1>(0);
  const [original, setOriginal] = useState<Previa | null>(null);
  const [mudou, setMudou] = useState("arquivo" in alvo && !!alvo.mudou);
  const doId = "arquivo" in alvo ? alvo.arquivo : null;
  const { m, voltar } = useOQueMudou(mudou ? doId : null);
  const pesado = !!d && d.tamanho > PESADO_DEMAIS;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `alvo` é fixo nesta montagem (tem key)
  useEffect(() => {
    const pedido: Promise<Dados> =
      "arquivo" in alvo ? api.verArquivo(alvo.arquivo) : api.arquivoDaPasta(alvo.pasta, alvo.nome);
    pedido.then(setD, (e: Error) => setErro(e.message));
  }, [api]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `alvo` é fixo nesta montagem (tem key)
  useEffect(() => {
    if (!d || pesado) return;
    let vivo = true;
    const t = setTimeout(() => vivo && setDemora(true), 1000);
    const pedido =
      "arquivo" in alvo
        ? api.previaDoArquivo(alvo.arquivo, { pagina, lado: 1800 })
        : api.previaDaPasta(alvo.pasta, alvo.nome, { pagina, lado: 1800 });
    pedido
      .then(
        (r) => vivo && setP(r),
        (e: Error) => vivo && setErro(e.message),
      )
      .finally(() => {
        clearTimeout(t);
        if (vivo) setDemora(false);
      });
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [api, d, pesado, pagina]);

  const csv = p?.tipo === "planilha" && !!d && ehCsv(d.nome) && doId !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `alvo` é fixo nesta montagem (tem key)
  useEffect(() => {
    if (csv && jeito && !original && doId)
      api.previaDoArquivo(doId, { original: true }).then(setOriginal, (e: Error) => setErro(e.message));
  }, [api, csv, jeito, original]);
  /** As próximas linhas entram embaixo das que já estão. */
  const maisLinhas = (de: Previa, por: (p: Previa) => void) => async () => {
    if (de.tipo !== "texto" || !doId) return;
    const r = await api
      .previaDoArquivo(doId, { pagina: Math.round((de.ate ?? 0) / 2000) + 1, original: csv || undefined })
      .catch(() => null);
    if (r?.tipo === "texto") por({ ...r, de: de.de, texto: `${de.texto.replace(/\n$/, "")}\n${r.texto}` });
  };

  const nome = d?.nome ?? ("nome" in alvo ? alvo.nome : "");
  const tipo = d?.tipo ?? "pdf";
  const acoes = useAcoesDoArquivo(paraAcoes(alvo), tipo, nome);
  const paginas = p?.tipo === "pdf" ? p.paginas : 1;
  const ir = (n: number) => {
    if (lugar) lugar.ir(Math.max(0, Math.min(lugar.de - 1, lugar.n + n)));
    else if (paginas > 1) setPagina((x) => Math.max(1, Math.min(paginas, x + n)));
  };
  const dela = p?.tipo === "texto" && !!p.texto && ehPagina(nome) && d?.autor === "alice" && !p.cortado;
  const duas: [string, string] | null = mudou
    ? null
    : csv
      ? ["Tabela", "Texto original"]
      : dela
        ? ["Página", "Código"]
        : p?.tipo === "texto" && p.texto && jeitoDoTexto(nome) === "md"
          ? ["Formatado", "Texto original"]
          : null;
  const texto = p?.tipo === "texto" ? p : jeito && original?.tipo === "texto" ? original : null;
  const semApp = acoes.recado?.tipo === "sem_programa";
  const abrir = acoes.abrirFora && tipo !== "foto" && !semApp && (
    <button className={pesado ? "lb-btn" : "lb-btn sec"} type="button" onClick={acoes.abrirFora}>
      <Ic n="externo" t={16} e="2" />
      {abrirNoPrograma(tipo)}
    </button>
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: as setas passam a página de onde o foco estiver
    <div
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).getAttribute("role") === "tab") return;
        if (e.key === "ArrowRight" || e.key === "PageDown") ir(1);
        else if (e.key === "ArrowLeft" || e.key === "PageUp") ir(-1);
      }}
    >
      <header>
        <div>
          <h2>{lugar ? `Foto ${lugar.n + 1} de ${lugar.de}` : nome}</h2>
          {d && (
            <span>
              {mudou && m ? `Versão ${m.versao} comparada com a versão ${m.anterior.versao}` : linhaDoAlto(d, !p)}
            </span>
          )}
        </div>
        {duas && <Duas nomes={duas} on={jeito} mudar={setJeito} />}
        {mudou && m && (
          <button
            className="lb-btn sec"
            type="button"
            onClick={() =>
              voltar().then(
                () => {
                  mudouAlgo();
                  fechar();
                },
                (e: Error) => setErro(e.message),
              )
            }
          >
            {`Voltar para a versão ${m.anterior.versao}`}
          </button>
        )}
        {mudou && m && (
          <button className="lb-btn sec" type="button" onClick={() => setMudou(false)}>
            Ver o arquivo
          </button>
        )}
        {!mudou && texto?.texto && !(dela && !jeito) && <CopiarTudo alvo={doId ? { id: doId } : null} p={texto} />}
        {p && !mudou && p.tipo !== "texto" && abrir}
        {p && !mudou && (p.tipo !== "texto" || !!p.texto) && acoes.podeSalvar && (
          <button className="lb-btn sec" type="button" disabled={acoes.ocupado} onClick={acoes.salvar}>
            Salvar uma cópia
          </button>
        )}
        {d && doId && d.tipo === "texto" && !mudou && (
          <TresPontos nome={nome} tipo="texto" acoes={acoes} apagar={() => apagar({ id: doId, nome })} />
        )}
        <button className="aq-fecha" type="button" aria-label="Fechar" onClick={fechar}>
          <Ic n="x" t={22} e="2" />
        </button>
      </header>
      {acoes.recado && (
        <div className="aq-faixa">
          {acoes.recado.tipo === "sem_programa" ? (
            <Aviso>{acoes.recado.texto}</Aviso>
          ) : (
            <Recados recado={acoes.recado} salvar={acoes.salvar} />
          )}
        </div>
      )}
      {erro !== null ? (
        <NoMeio>
          <p role="alert">{erro}</p>
          {abrir}
        </NoMeio>
      ) : pesado ? (
        <NoMeio>
          <p>{`Este é pesado demais para mostrar aqui${acoes.abrirFora ? `, mas abre no seu ${tipo === "pdf" ? "leitor de PDF" : "computador"}` : ""}.`}</p>
          {abrir}
        </NoMeio>
      ) : !p ? (
        <NoMeio>
          {demora && (
            <div role="status">
              <Onda />
              <span>{`Abrindo ${comArtigo(tipo)}`}</span>
            </div>
          )}
        </NoMeio>
      ) : mudou && m ? (
        <LinhasQueMudaram m={m} />
      ) : csv && jeito ? (
        original?.tipo === "texto" && (
          <MioloDoTexto nome={nome} p={original} original mais={maisLinhas(original, setOriginal)} />
        )
      ) : p.tipo === "planilha" ? (
        <>
          <div className="aq-corpo liso">
            <Tabela linhas={p.abas[aba]?.linhas ?? []} rotulo={p.abas[aba]?.nome ?? nome} />
            {(p.abas[aba]?.total ?? 0) > (p.abas[aba]?.linhas.length ?? 0) && (
              <p className="aq-corta">
                {`A prévia mostra as primeiras ${p.abas[aba].linhas.length} linhas, de ${p.abas[aba].total.toLocaleString("pt-BR")}. O arquivo está inteiro.`}
              </p>
            )}
          </div>
          {p.abas.length > 1 && (
            <div className="aq-abas" role="tablist" aria-label="Abas da planilha">
              {p.abas.map((a, i) => (
                <button key={a.nome} type="button" role="tab" aria-selected={i === aba} onClick={() => setAba(i)}>
                  {a.nome}
                </button>
              ))}
            </div>
          )}
        </>
      ) : p.tipo === "texto" ? (
        dela && !jeito ? (
          <PaginaDela nome={nome} texto={p.texto} />
        ) : (
          <MioloDoTexto nome={nome} p={p} original={!!jeito} mais={doId ? maisLinhas(p, setP) : undefined} />
        )
      ) : p.tipo === "word" ? (
        <div className="aq-corpo">
          <Papel p={p} />
        </div>
      ) : p.tipo === "foto" ? (
        <>
          <div className="aq-corpo foto">
            <img src={p.imagem} alt={nome} />
          </div>
          {lugar && <Passa texto={`${lugar.n + 1} de ${lugar.de}`} n={lugar.n + 1} de={lugar.de} ir={ir} foto />}
        </>
      ) : (
        <>
          <div className="aq-corpo">
            <div className="aq-pagina">
              <img src={p.imagem} alt={`${nome}, página ${p.pagina}`} width={p.largura} height={p.altura} />
            </div>
          </div>
          {p.paginas > 1 && <Passa texto={`Página ${pagina} de ${p.paginas}`} n={pagina} de={p.paginas} ir={ir} />}
        </>
      )}
    </div>
  );
}

function linhaDoAlto(d: Dados, abrindo: boolean): string {
  if (d.tamanho > PESADO_DEMAIS) return `${d.detalhe.split(",")[0]}, ${megas(d.tamanho)} MB`;
  if (abrindo || !d.criado_em || !d.autor) return d.detalhe;
  const quando = quandoDoArquivo({ autor: d.autor, criado_em: d.criado_em }, new Date());
  if (d.autor === "felipe") return quando;
  return d.tipo === "planilha" ? detalheDoArquivo(d as Arquivo) : `${detalheDoArquivo(d as Arquivo)} · ${quando}`;
}

const NoMeio = ({ children }: { children: React.ReactNode }) => (
  <div className="aq-corpo papel">
    <div className="aq-no-meio">{children}</div>
  </div>
);

function Passa({
  texto,
  n,
  de,
  ir,
  foto,
}: {
  texto: string;
  n: number;
  de: number;
  ir: (n: number) => void;
  foto?: boolean;
}) {
  const qual = foto ? "Foto" : "Página";
  return (
    <div className="aq-passa">
      <div>
        <button type="button" aria-label={`${qual} anterior`} disabled={n <= 1} onClick={() => ir(-1)}>
          <Ic n="esquerda" t={18} e="2.2" />
        </button>
        <span role="status">{texto}</span>
        <button type="button" aria-label={`Próxima ${qual.toLowerCase()}`} disabled={n >= de} onClick={() => ir(1)}>
          <Ic n="direita" t={18} e="2.2" />
        </button>
      </div>
    </div>
  );
}
