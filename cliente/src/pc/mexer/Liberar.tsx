/** Liberar pastas: uma (com o que ela pode), várias de uma vez, e o aviso quando a pasta é grande demais. */
import { useEffect, useRef, useState } from "react";
import {
  type ApiAlice,
  CONTINUAM_FORA,
  ErroDaApi,
  type Liberadas,
  MODOS_PASTA,
  type ModoPasta,
  numero,
  type PastaOlhada,
  type PastaParaLiberar,
  quantosArquivos,
  type SugestaoDePasta,
} from "../../nucleo";
import { ponte } from "../appPc";
import { useDialogo } from "../arquivos/Apagar";
import { Escolha, erroDe, Nota } from "../ferramentas/pecas";
import { Ic } from "../pecas";
import { Radios, useEstiloMexer } from "./pecas";

/** Uma pasta escolhida: já olhada, ou com o porquê de não dar. */
export type Escolhida = PastaOlhada & { caminho: string };
export type Recusada = { nome: string; onde: string; texto: string };

/** Olha a pasta. Sistema e a pasta da própria Alice voltam como recusadas, com o nome para a janela. */
export async function olhar(api: ApiAlice, caminho: string): Promise<Escolhida | Recusada> {
  try {
    return { ...(await api.olharPasta(caminho, "")), caminho };
  } catch (e) {
    const mais = e instanceof ErroDaApi ? (e.dados as { nome?: string; onde?: string } | undefined) : undefined;
    const partes = caminho.split(/[\\/]/).filter(Boolean);
    return {
      nome: mais?.nome ?? partes[partes.length - 1] ?? caminho,
      onde: mais?.onde ?? partes.join(" › "),
      texto: erroDe(e),
    };
  }
}

function Molde({
  titulo,
  larga = 540,
  rodape,
  aoFechar,
  aoReceber,
  children,
}: {
  titulo: string;
  larga?: 440 | 460 | 540 | 580 | 600;
  rodape: (fechar: () => void) => React.ReactNode;
  aoFechar: () => void;
  /** pastas soltas em cima da janela */
  aoReceber?: (caminhos: string[]) => void;
  children: React.ReactNode;
}) {
  useEstiloMexer();
  const dlg = useDialogo(aoFechar);
  const app = ponte();
  return (
    <dialog
      ref={dlg}
      className={`fe-dlg mx-dlg mx-${larga}`}
      aria-label={titulo}
      onDragOver={aoReceber && ((e) => e.preventDefault())}
      onDrop={
        aoReceber &&
        ((e) => {
          e.preventDefault();
          e.stopPropagation();
          aoReceber([...e.dataTransfer.files].map((f) => app?.caminhoSolto?.(f) ?? "").filter(Boolean));
        })
      }
    >
      <div className="corpo">
        <h2>{titulo}</h2>
        {children}
      </div>
      <div className="rodape">{rodape(() => dlg.current?.close())}</div>
    </dialog>
  );
}

export { Molde };

export function CaixaDaPasta({ nome, sub, aoTrocar }: { nome: string; sub: string; aoTrocar?: () => void }) {
  return (
    <div className="mx-pasta">
      <Ic n="pasta" t={24} />
      <span>
        {nome}
        <small>{sub}</small>
      </span>
      {aoTrocar && (
        <button type="button" className="fe-link" onClick={aoTrocar}>
          Trocar
        </button>
      )}
    </div>
  );
}

/** Uma pasta só: o que ela pode, e criar sem perguntar quando ela pode escrever. */
export function LiberarUma({
  pasta,
  ocupado,
  erro,
  aoTrocar,
  aoLiberar,
  aoFechar,
}: {
  pasta: Escolhida;
  ocupado: boolean;
  erro: string | null;
  aoTrocar: () => void;
  aoLiberar: (p: PastaParaLiberar) => void;
  aoFechar: () => void;
}) {
  const [modo, setModo] = useState<ModoPasta>(pasta.grande ? "ler" : "escrever");
  const [criar, setCriar] = useState(false);
  const sub = `${pasta.onde} · ${quantosArquivos(pasta.arquivos, pasta.mais)}`;
  const liberar = () =>
    aoLiberar({ caminho: pasta.caminho, modo, criar: modo === "escrever" && criar, assim_mesmo: pasta.grande });
  return (
    <Molde
      titulo={pasta.grande ? "Liberar esta pasta inteira?" : "Liberar uma pasta"}
      aoFechar={aoFechar}
      rodape={(fechar) =>
        pasta.grande ? (
          <>
            <button type="button" className="fe-btn sec" disabled={ocupado} onClick={liberar}>
              Liberar assim mesmo
            </button>
            <button type="button" className="fe-btn" disabled={ocupado} onClick={aoTrocar}>
              Escolher outras pastas
            </button>
          </>
        ) : (
          <>
            <button type="button" className="fe-btn sec" onClick={fechar}>
              Cancelar
            </button>
            <button type="button" className="fe-btn" disabled={ocupado} onClick={liberar}>
              Liberar
            </button>
          </>
        )
      }
    >
      <CaixaDaPasta nome={pasta.nome} sub={sub} aoTrocar={pasta.grande ? undefined : aoTrocar} />
      {pasta.grande && (
        <Nota>
          <strong>Aqui está quase tudo do seu computador.</strong> A Alice só abre o que servir ao seu pedido, mas em
          pastas menores ela acha mais rápido e vê menos coisa sua.
        </Nota>
      )}
      <Radios nome="mx-modo" rotulo="O que ela pode" opcoes={MODOS_PASTA} valor={modo} aoMudar={setModo} />
      {!pasta.grande && modo === "escrever" && (
        <label className="fe-marcar">
          <input type="checkbox" checked={criar} onChange={(e) => setCriar(e.target.checked)} />
          <span>
            Criar arquivo novo aqui sem perguntar
            <small>Bom para uma pasta de notas. Você pode mudar depois.</small>
          </span>
        </label>
      )}
      <p className="fe-nota">
        {pasta.grande
          ? CONTINUAM_FORA
          : "Vale para as pastas de dentro. O que ela já leu continua na memória só se serviu para uma resposta."}
      </p>
      {erro && <Nota tom="bad">{erro}</Nota>}
    </Molde>
  );
}

export function PastaDoSistema({
  pasta,
  aoTrocar,
  aoFechar,
}: {
  pasta: Recusada;
  aoTrocar: () => void;
  aoFechar: () => void;
}) {
  const alice = /própria Alice|minha própria/i.test(pasta.texto);
  const sistema = !alice && /sistema/i.test(pasta.texto);
  return (
    <Molde
      titulo={sistema ? "Esta pasta é do sistema" : alice ? "Esta pasta é da própria Alice" : "Esta pasta não deu"}
      larga={460}
      aoFechar={aoFechar}
      rodape={(fechar) => (
        <>
          <button type="button" className="fe-btn sec" onClick={fechar}>
            Cancelar
          </button>
          <button type="button" className="fe-btn" onClick={aoTrocar}>
            Escolher outra pasta
          </button>
        </>
      )}
    >
      <CaixaDaPasta nome={pasta.nome} sub={pasta.onde} />
      <p className="fe-p">
        {sistema
          ? "Aqui ficam as peças que fazem o computador funcionar. A Alice não lê nem muda nada nela."
          : pasta.texto}
      </p>
    </Molde>
  );
}

type Linha = { caminho: string; nome: string; sub: string; ja: boolean; olhada?: Escolhida };
const daSugestao = (s: SugestaoDePasta): Linha => ({
  caminho: s.caminho,
  nome: s.nome,
  sub: s.ja_pode ? "já liberada" : s.arquivos === null ? "" : quantosArquivos(s.arquivos, s.mais),
  ja: !!s.ja_pode,
});

export type Pedida = PastaParaLiberar & { nome: string; onde: string; grande: boolean };

/** Marcar as pastas, dizer o que ela pode em cada uma e liberar tudo junto. Com uma só, abre a janela de uma. */
export function Liberar({
  api,
  liberar,
  aoFechar,
}: {
  api: ApiAlice;
  /** quem abriu libera, fecha a janela e conta o que deu */
  liberar: (pedidas: Pedida[]) => Promise<void>;
  aoFechar: () => void;
}) {
  const app = ponte();
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [modos, setModos] = useState<Record<string, ModoPasta>>({});
  const [passo, setPasso] = useState<1 | 2>(1);
  const [uma, setUma] = useState<Escolhida | null>(null);
  const [recusada, setRecusada] = useState<Recusada | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const vivo = useRef(true);
  const conteudo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    vivo.current = true;
    api.sugestoesDePasta().then(
      (s) => vivo.current && setLinhas((antes) => [...s.map(daSugestao), ...(antes ?? [])]),
      () => vivo.current && setLinhas((antes) => antes ?? []),
    );
    return () => {
      vivo.current = false;
    };
  }, [api]);
  useEffect(() => {
    if (passo === 2) conteudo.current?.querySelector<HTMLElement>("select")?.focus();
  }, [passo]);

  async function juntar(caminhos: string[]) {
    setErro(null);
    for (const c of caminhos) {
      const p = await olhar(api, c);
      if (!vivo.current) return;
      if ("texto" in p) {
        setRecusada(p);
        return;
      }
      const nova: Linha = {
        caminho: c,
        nome: p.nome,
        sub: p.ja_pode ? "já liberada" : p.onde,
        ja: !!p.ja_pode,
        olhada: p,
      };
      setLinhas((ls) => ((ls ?? []).some((l) => l.caminho === c) ? ls : [...(ls ?? []), nova]));
      if (!p.ja_pode) setMarcadas((m) => new Set(m).add(c));
    }
  }
  const escolher = async () => {
    setRecusada(null);
    const c = app?.escolherPastas
      ? await app.escolherPastas().catch(() => [])
      : [await app?.escolherPasta?.().catch(() => null)].filter((x): x is string => !!x);
    await juntar(c);
  };
  const escolhidas = (linhas ?? []).filter((l) => marcadas.has(l.caminho) && !l.ja);
  const n = escolhidas.length;
  const quantas = `${n} ${n === 1 ? "pasta" : "pastas"}`;
  const trocar = (caminho: string) =>
    setMarcadas((m) => {
      const r = new Set(m);
      if (!r.delete(caminho)) r.add(caminho);
      return r;
    });
  const mandar = async (pedidas: Pedida[]) => {
    setOcupado(true);
    setErro(null);
    try {
      await liberar(pedidas);
    } catch (e) {
      setErro(erroDe(e));
      setOcupado(false);
    }
  };
  const continuar = async () => {
    if (n !== 1) return setPasso(2);
    setOcupado(true);
    const p = escolhidas[0].olhada ?? (await olhar(api, escolhidas[0].caminho));
    setOcupado(false);
    if ("texto" in p) setRecusada(p);
    else setUma(p);
  };
  if (recusada) return <PastaDoSistema pasta={recusada} aoTrocar={escolher} aoFechar={() => setRecusada(null)} />;
  if (uma)
    return (
      <LiberarUma
        pasta={uma}
        ocupado={ocupado}
        erro={erro}
        aoTrocar={() => {
          setErro(null);
          setUma(null);
        }}
        aoLiberar={(p) => mandar([{ ...p, nome: uma.nome, onde: uma.onde, grande: false }])}
        aoFechar={aoFechar}
      />
    );
  const mesmo = new Set(escolhidas.map((l) => modos[l.caminho] ?? "ler"));

  return (
    <Molde
      key={passo}
      titulo={passo === 1 ? "Quais pastas a Alice pode ver?" : "O que ela pode em cada uma?"}
      larga={passo === 1 ? 540 : 600}
      aoFechar={aoFechar}
      aoReceber={passo === 1 ? juntar : undefined}
      rodape={(fechar) =>
        passo === 1 ? (
          <>
            <button type="button" className="fe-btn sec" onClick={fechar}>
              Cancelar
            </button>
            <button type="button" className="fe-btn" disabled={!n || ocupado} onClick={continuar}>
              {n ? `Continuar com ${quantas}` : "Continuar"}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="fe-btn sec" onClick={() => setPasso(1)}>
              Voltar
            </button>
            <button
              type="button"
              className="fe-btn"
              disabled={!n || ocupado}
              onClick={() =>
                mandar(
                  escolhidas.map((l) => ({
                    caminho: l.caminho,
                    modo: modos[l.caminho] ?? "ler",
                    nome: l.nome,
                    onde: l.olhada?.onde ?? l.nome,
                    grande: !!l.olhada?.grande,
                  })),
                )
              }
            >
              {`Liberar ${quantas}`}
            </button>
          </>
        )
      }
    >
      {passo === 1 ? (
        <>
          <ul className="mx-marcar">
            {(linhas ?? []).map((l) => (
              <li key={l.caminho}>
                <label className={l.ja ? "ja" : undefined}>
                  <input
                    type="checkbox"
                    checked={l.ja || marcadas.has(l.caminho)}
                    disabled={l.ja}
                    onChange={() => trocar(l.caminho)}
                  />
                  <Ic n="pasta" t={22} />
                  <span className="t">{l.nome}</span>
                  <span className="s">{l.sub}</span>
                </label>
              </li>
            ))}
            {!linhas && <li className="fe-nota">Olhando as suas pastas</li>}
          </ul>
          {(app?.escolherPastas || app?.escolherPasta) && (
            <div>
              <button type="button" className="fe-btn sec" onClick={escolher}>
                <Ic n="pasta" t={18} />
                Escolher outras no computador
              </button>
              <p className="fe-nota mx-abaixo">
                Na janela que abre, dá para marcar várias. Também dá para arrastar as pastas para cá.
              </p>
            </div>
          )}
        </>
      ) : (
        <div ref={conteudo} className="mx-coluna">
          <div className="mx-todas">
            <span>Usar o mesmo em todas</span>
            <Escolha
              rotulo="Usar o mesmo em todas"
              largura={160}
              valor={mesmo.size === 1 && Object.keys(modos).length ? [...mesmo][0] : ""}
              opcoes={[{ valor: "", texto: "Escolher" }, ...MODOS_PASTA]}
              aoMudar={(v) => v && setModos(Object.fromEntries(escolhidas.map((l) => [l.caminho, v as ModoPasta])))}
            />
          </div>
          <ul className="mx-modos">
            {escolhidas.map((l) => (
              <li key={l.caminho}>
                <Ic n="pasta" t={22} />
                <span className="t">
                  {l.nome}
                  <small>{l.sub}</small>
                </span>
                <Escolha
                  rotulo={`O que ela pode em ${l.nome}`}
                  largura={160}
                  valor={modos[l.caminho] ?? "ler"}
                  opcoes={MODOS_PASTA}
                  aoMudar={(v) => setModos((m) => ({ ...m, [l.caminho]: v }))}
                />
                <button
                  type="button"
                  className="mx-x"
                  aria-label={`Tirar ${l.nome} da lista`}
                  onClick={() => trocar(l.caminho)}
                >
                  <Ic n="x" t={18} e="2" />
                </button>
              </li>
            ))}
          </ul>
          <p className="fe-nota">
            Todas começam em só ler. Onde ela pode escrever, cada mudança continua esperando o seu sim.
          </p>
        </div>
      )}
      {erro && <Nota tom="bad">{erro}</Nota>}
    </Molde>
  );
}

export type Avisado = {
  chave: string;
  tom: "warn" | "info" | "ok";
  forte: string;
  texto: string;
  botoes: { texto: string; principal?: boolean; fazer: () => void }[];
};
const pastas = (n: number) => `${numero(n)} ${n === 1 ? "pasta" : "pastas"}`;

/** Antes de liberar: uma das várias é grande demais. */
export function avisoGrande(pedidas: Pedida[], mandar: (p: Pedida[]) => void, deixar: () => void): Avisado | null {
  const grandes = pedidas.filter((p) => p.grande);
  if (!grandes.length) return null;
  const resto = pedidas.filter((p) => !p.grande);
  const n = resto.length;
  const assim = { texto: "", fazer: () => mandar(pedidas.map((p) => ({ ...p, assim_mesmo: p.grande }))) };
  const [g] = grandes;
  const dentro = resto.every((p) => p.caminho.startsWith(g.caminho));
  return {
    chave: "grande",
    tom: "warn",
    forte: `${g.nome} tem quase tudo do seu computador.`,
    texto: !n
      ? "Pastas menores são mais rápidas, e ela vê menos coisa sua."
      : `${n === 1 ? "A outra pasta já está" : `As outras ${n} pastas já estão`} ${dentro ? "dentro dele" : "na sua escolha"}. Quer liberar só ${n === 1 ? "ela" : `as ${n}`}?`,
    botoes: n
      ? [
          { texto: `Liberar só ${n === 1 ? "ela" : `as ${n}`}`, principal: true, fazer: () => mandar(resto) },
          { ...assim, texto: "Liberar tudo assim mesmo" },
        ]
      : [
          { texto: "Deixar para lá", principal: true, fazer: deixar },
          { ...assim, texto: "Liberar assim mesmo" },
        ],
  };
}

/** Depois de liberar: o que entrou, o que não deu e a pasta que já estava dentro de outra. */
export function avisosDoLiberar(
  r: Liberadas,
  pedidas: Pedida[],
  mandar: (p: Pedida[]) => void,
  desfazer: () => void,
): Avisado[] {
  const n = r.liberadas.length;
  const avisos: Avisado[] = [];
  if (n && !r.faltaram.length)
    avisos.push({
      chave: "ok",
      tom: "ok",
      forte: `${pastas(n)} ${n === 1 ? "liberada" : "liberadas"}.`,
      texto: n === 1 ? "Ela já está na lista." : "Elas já estão na lista.",
      botoes: [{ texto: "Desfazer", fazer: desfazer }],
    });
  if (r.faltaram.length)
    avisos.push({
      chave: "faltou",
      tom: "warn",
      forte: n ? `Liberei ${n} de ${pastas(pedidas.length)}.` : "Não consegui liberar.",
      texto: r.faltaram.map((f) => (f.motivo.startsWith(f.nome) ? f.motivo : `${f.nome}: ${f.motivo}`)).join(" "),
      botoes: [
        {
          texto: "Tentar de novo",
          fazer: () => mandar(pedidas.filter((p) => r.faltaram.some((f) => f.caminho === p.caminho))),
        },
      ],
    });
  const novas = r.painel.pastas.filter((p) => r.liberadas.some((l) => l.id === p.id));
  for (const nova of novas) {
    const dentro = r.painel.pastas.find((p) => p !== nova && p.trilha.startsWith(`${nova.trilha} › `));
    if (dentro)
      avisos.push({
        chave: `dentro:${dentro.id}`,
        tom: "info",
        forte: `${dentro.nome} já está dentro de ${nova.nome}.`,
        texto: `Em ${dentro.nome} continua valendo o que você escolheu para ela, ${dentro.modo === "ler" ? "só ler" : "ler e escrever"}.`,
        botoes: [],
      });
  }
  return avisos;
}
