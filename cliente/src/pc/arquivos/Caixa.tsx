/** Os arquivos na caixa de escrever do PC: clipe, arrastar, colar, o que ficou de fora, a senha e o pedido de pasta. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  type Anexo,
  type ApiAlice,
  CONTINUAM_FORA,
  type Escolhido,
  FilaDeAnexos,
  FRASE_GRANDE,
  FRASE_LEIO,
  FRASE_NAO_ABRI_PASTA,
  linhaDoAnexo,
  quantosArquivos,
  type ResumoArquivos,
  tipoPeloNome,
} from "../../nucleo";
import { type PonteApp, ponte } from "../appPc";
import { Nota, useEstiloFerramentas } from "../ferramentas/pecas";
import { Ic } from "../pecas";
import { Aviso, Folhinha, PastaDesenho, useEstiloArquivos } from "./pecas";

const SEM_APP_PASTA = "Para eu ler uma pasta, abra a Alice pelo app do computador. Por aqui, mande os arquivos.";

async function base64(b: Blob): Promise<string> {
  const u = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Uma miniatura pequena em data: (a página não deixa blob:). Sem canvas, ou num formato que não abre, fica a folhinha. */
async function miniatura(f: File): Promise<string | undefined> {
  if (!f.type.startsWith("image/") || typeof createImageBitmap !== "function") return undefined;
  try {
    const b = await createImageBitmap(f);
    const k = 144 / Math.min(b.width, b.height);
    const c = document.createElement("canvas");
    c.width = c.height = 144;
    c.getContext("2d")?.drawImage(b, (144 - b.width * k) / 2, (144 - b.height * k) / 2, b.width * k, b.height * k);
    b.close();
    return c.toDataURL("image/jpeg", 0.8);
  } catch {
    return undefined;
  }
}

export async function escolhido(f: File, nome = f.name): Promise<Escolhido> {
  return {
    nome,
    tamanho: f.size,
    ler: (de, quanto) => base64(f.slice(de, de + quanto)),
    miniatura: await miniatura(f),
  };
}

type PedidoDePasta = {
  caminho: string;
  nome: string;
  arquivos: number;
  mais: boolean;
  /** tem quase tudo do computador: avisa antes de perguntar */
  grande: boolean;
  aoLiberar?: () => void;
};

export type CaixaDeArquivos = ReturnType<typeof useCaixaDeArquivos>;

/** Tudo da caixa. `resumo` null: esta Alice não tem arquivos, e a caixa fica como sempre foi. */
export function useCaixaDeArquivos(api: ApiAlice, conversa: () => Promise<string>, ocupada: boolean) {
  const [resumo, setResumo] = useState<ResumoArquivos | null>(null);
  const [pedido, setPedido] = useState<PedidoDePasta | null>(null);
  const [recado, setRecado] = useState<string | null>(null);
  const [soltando, setSoltando] = useState(false);
  const garantir = useRef(conversa);
  garantir.current = conversa;
  const fila = useMemo(() => new FilaDeAnexos(api, () => garantir.current()), [api]);
  const quadro = useSyncExternalStore(fila.ouvir, fila.quadro);
  const app = ponte();
  useEstiloArquivos(!!resumo);

  useEffect(() => {
    let vivo = true;
    api.resumoArquivos().then(
      (r) => vivo && setResumo(r),
      () => {},
    );
    return () => {
      vivo = false;
      fila.fechar();
    };
  }, [api, fila]);

  async function porArquivos(fs: File[], nome?: (f: File) => string) {
    setRecado(null);
    if (!fs.length) return;
    await fila.adicionar(await Promise.all(fs.map((f) => escolhido(f, nome?.(f)))));
  }

  /** Olha a pasta e, se ela ainda não pode ler, põe a pergunta na caixa. */
  async function porPasta(caminho: string, aoLiberar?: () => void) {
    setRecado(null);
    fila.limparAvisos();
    try {
      const cid = await garantir.current();
      const p = await api.olharPasta(caminho, cid);
      if (p.ja_pode) {
        fila.porPasta({ id: p.ja_pode, nome: p.nome, arquivos: p.arquivos, alcance: p.alcance ?? "conversa" });
        aoLiberar?.();
      } else setPedido({ caminho, nome: p.nome, arquivos: p.arquivos, mais: p.mais, grande: p.grande, aoLiberar });
    } catch (e) {
      fila.avisar((e as Error).message);
    }
  }
  async function escolherPasta(aoLiberar?: () => void) {
    const c = await app?.escolherPasta?.().catch(() => null);
    if (c) await porPasta(c, aoLiberar);
  }
  async function deixarLer(alcance: "conversa" | "sempre") {
    if (!pedido) return;
    try {
      const p = await api.liberarPasta(pedido.caminho, alcance, await garantir.current(), pedido.grande);
      fila.porPasta({ id: p.id, nome: p.nome, arquivos: pedido.arquivos, alcance });
      pedido.aoLiberar?.();
    } catch (e) {
      fila.avisar((e as Error).message);
    }
    setPedido(null);
  }
  const agoraNao = () => {
    setPedido(null);
    setRecado(FRASE_NAO_ABRI_PASTA);
  };

  async function soltou(dt: DataTransfer) {
    const { arquivos, pastas } = separar(dt, app);
    await porArquivos(arquivos);
    if (!pastas.length) return;
    const [primeira] = pastas;
    if (primeira) await porPasta(primeira);
    else fila.avisar(SEM_APP_PASTA);
  }
  const soltouRef = useRef(soltou);
  soltouRef.current = soltou;

  // Soltar vale na janela inteira. Sem isto, o navegador abriria o arquivo no lugar da Alice.
  const ligado = !!resumo;
  useEffect(() => {
    if (!ligado) return;
    let dentro = 0;
    const temArquivo = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    const entrou = (e: DragEvent) => {
      if (!temArquivo(e)) return;
      e.preventDefault();
      dentro += 1;
      if (!ocupada) setSoltando(true);
    };
    const saiu = (e: DragEvent) => {
      if (!temArquivo(e)) return;
      dentro = Math.max(0, dentro - 1);
      if (!dentro) setSoltando(false);
    };
    const sobre = (e: DragEvent) => temArquivo(e) && e.preventDefault();
    const largou = (e: DragEvent) => {
      if (!temArquivo(e)) return;
      e.preventDefault();
      dentro = 0;
      setSoltando(false);
      if (!ocupada && e.dataTransfer) soltouRef.current(e.dataTransfer);
    };
    window.addEventListener("dragenter", entrou);
    window.addEventListener("dragleave", saiu);
    window.addEventListener("dragover", sobre);
    window.addEventListener("drop", largou);
    return () => {
      window.removeEventListener("dragenter", entrou);
      window.removeEventListener("dragleave", saiu);
      window.removeEventListener("dragover", sobre);
      window.removeEventListener("drop", largou);
    };
  }, [ligado, ocupada]);

  function colou(e: React.ClipboardEvent) {
    if (!resumo) return;
    const fs = [...(e.clipboardData?.files ?? [])];
    // copiar do Word ou de uma página traz o texto e uma foto dele: vale o texto
    if (!fs.length || e.clipboardData.getData("text/plain").trim()) return;
    e.preventDefault();
    porArquivos(fs, (f) => (/^image\.\w+$/.test(f.name) ? f.name.replace("image", "imagem-colada") : f.name));
  }

  const temAnexo = quadro.itens.length > 0 || quadro.pastas.length > 0;
  return {
    resumo,
    fila,
    quadro,
    pedido,
    recado,
    soltando,
    temAnexo,
    /** falta preparar, abrir com senha ou responder sobre a pasta */
    presa: !!pedido || quadro.itens.some((i) => i.estado !== "pronto"),
    porArquivos,
    escolherPasta,
    deixarLer,
    agoraNao,
    colou,
    /** o que vai na mensagem; a caixa fica vazia */
    levar: () => {
      setRecado(null);
      setResumo((r) => r && { ...r, primeiro: false });
      return fila.levar();
    },
  };
}

function separar(dt: DataTransfer, app: PonteApp | null): { arquivos: File[]; pastas: string[] } {
  const arquivos: File[] = [];
  const pastas: string[] = [];
  for (const item of [...dt.items]) {
    if (item.kind !== "file") continue;
    const f = item.getAsFile();
    if (item.webkitGetAsEntry?.()?.isDirectory) pastas.push((f && app?.caminhoSolto?.(f)) || "");
    else if (f) arquivos.push(f);
  }
  return { arquivos, pastas };
}

// ------------------------------------------------------------------ o que aparece

export function Clipe({ caixa, desligado }: { caixa: CaixaDeArquivos; desligado: boolean }) {
  const entrada = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="aq-clipe"
        aria-label="Mandar um arquivo"
        title="Mandar um arquivo"
        disabled={desligado}
        onClick={() => entrada.current?.click()}
      >
        <Ic n="clipe" t={22} e="1.9" />
      </button>
      <input
        ref={entrada}
        type="file"
        multiple
        hidden
        data-testid="escolher-arquivo"
        onChange={(e) => {
          const fs = [...(e.target.files ?? [])];
          e.target.value = "";
          caixa.porArquivos(fs);
        }}
      />
    </>
  );
}

export function Soltar() {
  return (
    <div className="aq-soltar" role="status">
      <Ic n="clipe" t={48} e="1.6" />
      <h2>Pode soltar aqui</h2>
      <p>{`Eu leio${FRASE_LEIO.slice(4)} Se for uma pasta, eu peço para ler direto dela.`}</p>
    </div>
  );
}

export function AnexosNaCaixa({ caixa }: { caixa: CaixaDeArquivos }) {
  const { quadro: q, pedido, recado, fila } = caixa;
  const comSenha = q.itens.find((i) => i.estado === "senha");
  const ruins = q.itens.filter((i) => i.estado === "ruim");
  const nada = !q.avisos.length && !comSenha && !ruins.length && !pedido && !recado;
  return (
    <>
      {(caixa.temAnexo || pedido) && (
        <div className="aq-fichas">
          {q.itens.map((i) => (
            <Ficha
              key={i.chave}
              i={i}
              tirar={() => fila.tirar(i.chave)}
              tentar={i.estado === "falhou" ? () => fila.tentar(i.chave) : undefined}
            />
          ))}
          {q.pastas.map((p) => (
            <FichaDaPasta key={p.id} nome={p.nome} linha="Pasta, já posso ler" tirar={() => fila.tirarPasta(p.id)} />
          ))}
          {pedido && (
            <FichaDaPasta
              nome={pedido.nome}
              linha={`Pasta, ${quantosArquivos(pedido.arquivos, pedido.mais)}`}
              tirar={caixa.agoraNao}
            />
          )}
        </div>
      )}
      {!nada && (
        <div className="aq-avisos">
          {q.avisos.map((a) => (
            <Aviso key={`${a.nome}${a.texto}`} forte={a.nome}>
              {a.texto}
            </Aviso>
          ))}
          {ruins.map((i) => (
            <Aviso key={i.chave}>{i.arquivo?.motivo ?? "Não consegui abrir este arquivo."}</Aviso>
          ))}
          {comSenha && <Senha key={comSenha.chave} i={comSenha} abrir={(s) => fila.senha(comSenha.chave, s)} />}
          {pedido && (
            <PedidoDaPasta
              key={pedido.caminho}
              nome={pedido.nome}
              grande={pedido.grande}
              outra={() => caixa.escolherPasta(pedido.aoLiberar)}
              deixar={caixa.deixarLer}
              agoraNao={caixa.agoraNao}
            />
          )}
          {recado && (
            <p className="aq-recado" role="status">
              {recado}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function Ficha({ i, tirar, tentar }: { i: Anexo; tirar: () => void; tentar?: () => void }) {
  const foto = i.miniatura && (i.estado === "pronto" || i.estado === "enviando");
  if (foto)
    return (
      <div className={i.estado === "pronto" ? "aq-mini" : "aq-mini indo"}>
        <img src={i.miniatura} alt={i.nome} />
        <button type="button" aria-label={`Tirar ${i.nome}`} onClick={tirar}>
          <Ic n="x" t={13} e="2.8" />
        </button>
      </div>
    );
  const { tipo, selo } = i.arquivo ?? tipoPeloNome(i.nome);
  const tom = i.estado === "senha" ? " senha" : i.estado === "ruim" || i.estado === "falhou" ? " ruim" : "";
  return (
    <div className={`aq-ficha${tom}`}>
      <Folhinha tipo={tipo ?? "texto"} selo={selo} t={30} />
      <span>
        <strong>{i.nome}</strong>
        <small>
          {linhaDoAnexo(i, false, 0)}
          {tentar && (
            <>
              {". "}
              <button type="button" className="aq-link" onClick={tentar}>
                Tentar de novo
              </button>
            </>
          )}
        </small>
      </span>
      <button type="button" className="aq-x" aria-label={`Tirar ${i.nome}`} onClick={tirar}>
        <Ic n="x" t={16} e="2.2" />
      </button>
    </div>
  );
}

function FichaDaPasta({ nome, linha, tirar }: { nome: string; linha: string; tirar: () => void }) {
  return (
    <div className="aq-ficha">
      <PastaDesenho t={30} />
      <span>
        <strong>{nome}</strong>
        <small>{linha}</small>
      </span>
      <button type="button" className="aq-x" aria-label={`Tirar ${nome}`} onClick={tirar}>
        <Ic n="x" t={16} e="2.2" />
      </button>
    </div>
  );
}

/** Fica dentro do form da mensagem: Enter aqui abre o PDF, e não manda. */
function Senha({ i, abrir }: { i: Anexo; abrir: (s: string) => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const [vazia, setVazia] = useState(true);
  useEffect(() => campo.current?.focus(), []);
  useEffect(() => {
    if (i.erroSenha) campo.current?.select();
  }, [i.erroSenha]);
  const ir = () => campo.current?.value && abrir(campo.current.value);
  return (
    <div>
      <div className="aq-senha">
        <label>
          <span>Senha do PDF</span>
          <input
            ref={campo}
            type="password"
            autoComplete="off"
            aria-invalid={!!i.erroSenha}
            onInput={(e) => setVazia(!e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              ir();
            }}
          />
          {i.erroSenha && <span role="alert">{i.erroSenha}</span>}
        </label>
        <button className="lb-btn sec" type="button" disabled={i.abrindo || vazia} onClick={ir}>
          Abrir
        </button>
      </div>
      {!i.erroSenha && (
        <p className="aq-explica">Uso só para abrir este arquivo e não guardo. O PDF fica aqui já aberto.</p>
      )}
    </div>
  );
}

function PedidoDaPasta({
  nome,
  grande,
  outra,
  deixar,
  agoraNao,
}: {
  nome: string;
  grande: boolean;
  outra: () => void;
  deixar: (a: "conversa" | "sempre") => Promise<void>;
  agoraNao: () => void;
}) {
  useEstiloFerramentas();
  const [assimMesmo, setAssimMesmo] = useState(false);
  const [alcance, setAlcance] = useState<"conversa" | "sempre">("conversa");
  const [ocupado, setOcupado] = useState(false);
  const opcao = (valor: "conversa" | "sempre", titulo: string, linha: string) => (
    <label>
      <input type="radio" name="alcance" checked={alcance === valor} onChange={() => setAlcance(valor)} />
      <span>
        <strong>{titulo}</strong>
        <small>{linha}</small>
      </span>
    </label>
  );
  if (grande && !assimMesmo)
    return (
      <section className="aq-grande" aria-label={`A pasta ${nome} é muito grande`}>
        <Nota>
          <strong>{FRASE_GRANDE[0]}</strong> {FRASE_GRANDE[1]}
        </Nota>
        <p className="fe-nota">{CONTINUAM_FORA}</p>
        <div className="fe-acoes">
          <button type="button" className="fe-btn" onClick={outra}>
            Escolher outra pasta
          </button>
          <button type="button" className="fe-btn sec" onClick={() => setAssimMesmo(true)}>
            Ler assim mesmo
          </button>
        </div>
      </section>
    );
  return (
    <fieldset className="aq-pedido">
      <legend>{`Posso ler a pasta ${nome}?`}</legend>
      <p>
        Abro só o que precisar para o que você pedir. Não mudo, não apago e não copio nada. Para responder, o que eu ler
        vai para o Claude, como já acontece com o que você escreve.
      </p>
      {opcao("conversa", "Só nesta conversa", "Nas outras, eu peço de novo.")}
      {opcao("sempre", "Em qualquer conversa", "Sempre que você pedir algo que esteja nela.")}
      <button
        className="lb-btn"
        type="button"
        disabled={ocupado}
        onClick={() => {
          setOcupado(true);
          deixar(alcance);
        }}
      >
        Deixar ler
      </button>
      <button className="lb-btn sec" type="button" onClick={agoraNao}>
        Agora não
      </button>
    </fieldset>
  );
}
