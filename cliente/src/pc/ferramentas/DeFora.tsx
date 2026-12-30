/**
 * Conectores fora do catálogo: escolher de onde ele vem, conferir o que ele oferece, ligar, e a página de um já
 * ligado. Tudo o que o conector diz de si (nome, ferramentas, erro) é texto de fora: só aparece como texto, e quem
 * decide que ele "sempre pergunta" é o núcleo.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ApiAlice,
  type ConectorFora,
  diaRelativo,
  ErroDaApi,
  type ErroDeFora,
  frasesDaQueda,
  horaSemZero,
  type LigandoFora,
  type QuedaConector,
  type VistoDeFora,
} from "../../nucleo";
import { ponte } from "../appPc";
import { useConfirmar } from "../dialogo";
import { Onda } from "../icones";
import { Ic } from "../pecas";
import { erroDe, Nota, Pagina } from "./pecas";

const SEM_APP_PASTA = "Para escolher uma pasta, abra a Alice pelo app do computador.";

type Props = { api: ApiAlice; anunciar: (t: string) => void };

/** O conector que ele acabou de escolher, à espera do "Ligar" por cima da lista de Conectores. */
let olhado: VistoDeFora | null = null;
export const pegarOlhado = () => {
  const v = olhado;
  olhado = null;
  return v;
};

const erroDeFora = (e: unknown): ErroDeFora | null => {
  const d = e instanceof ErroDaApi ? (e.dados as Partial<ErroDeFora> | undefined) : undefined;
  return d?.codigo && typeof d.erro === "string" ? ({ detalhe: "", pasta: "", ...d } as ErroDeFora) : null;
};

// --- o que ele oferece ---------------------------------------------------------------------------------------------

export function DialogoDeFora({
  v,
  novo = true,
  aoFechar,
  aoLigar,
}: {
  v: VistoDeFora;
  novo?: boolean;
  aoFechar: () => void;
  aoLigar: () => void;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: abre uma vez só
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    const fechou = () => (d.returnValue === "sim" ? aoLigar() : aoFechar());
    d.addEventListener("close", fechou);
    d.showModal();
    return () => d.removeEventListener("close", fechou);
  }, []);
  return (
    <dialog ref={dlg} className="fe-dlg" aria-labelledby="fe-dlg-t">
      <div className="corpo">
        <h2 id="fe-dlg-t">{`Ligar ${v.titulo}${novo ? "" : " de novo"}?`}</h2>
        <Nota>
          <strong>Ninguém conferiu este conector.</strong> Ele roda neste computador e vê tudo o que a Alice mandar para
          ele. Ligue só se você confia em quem fez.
        </Nota>
        <div>
          <h3>O que ele oferece</h3>
          <ul className="fe-oferece">
            {v.ferramentas.map((f) => (
              <li key={f.nome}>
                <span className="t">
                  {f.titulo}
                  <small>{f.sobre}</small>
                </span>
                <span className="p">
                  <Ic n="lock" t={16} e="2" />
                  Sempre pergunta
                </span>
              </li>
            ))}
          </ul>
        </div>
        <dl className="fe-dl">
          <div>
            <dt>Veio de</dt>
            <dd>{v.veio_de}</dd>
          </div>
          {v.segredos.length > 0 && (
            <div>
              <dt>Pede do cofre</dt>
              <dd>
                {v.segredos.length === 1
                  ? `Uma chave, chamada ${v.segredos[0]}. Você libera quando ele precisar.`
                  : `${v.segredos.length} chaves: ${v.segredos.join(", ")}. Você libera quando ele precisar.`}
              </dd>
            </div>
          )}
          <div>
            <dt>Atualização</dt>
            <dd>Não atualiza sozinho</dd>
          </div>
        </dl>
      </div>
      <div className="rodape">
        <button type="button" className="fe-btn sec" onClick={() => dlg.current?.close("nao")}>
          Agora não
        </button>
        <button type="button" className="fe-btn" onClick={() => dlg.current?.close("sim")}>
          Ligar
        </button>
      </div>
    </dialog>
  );
}

// --- adicionar -------------------------------------------------------------------------------------------------------

export function TelaAdicionar({ api, anunciar }: Props) {
  const [url, setUrl] = useState("");
  const [olhando, setOlhando] = useState(false);
  const [erro, setErro] = useState<ErroDeFora | null>(null);
  const [ligando, setLigando] = useState<LigandoFora | null>(null);

  // voltou para cá enquanto um conector liga (ou acabou de clicar em Ligar): mostra o andamento
  useEffect(() => {
    let vivo = true;
    let t: ReturnType<typeof setTimeout>;
    let viu = false;
    const ver = async () => {
      const l = await api.ligandoDeFora().catch(() => null);
      if (!vivo || !l) return;
      const andando = l.fase === "ligando" || l.fase === "testando";
      if (andando) {
        viu = true;
        setLigando(l);
        t = setTimeout(ver, 700);
      } else if (viu || recemLigado === l.id) {
        recemLigado = null;
        setLigando(null);
        if (l.fase === "ligado") {
          anunciar(`${l.titulo} está ligado.`);
          location.hash = "#/conectores";
        } else if (l.fase === "erro")
          setErro({ codigo: "erro", erro: l.erro ?? "Não deu para ligar.", detalhe: l.detalhe ?? "", pasta: "" });
      }
    };
    ver();
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [api, anunciar]);

  async function olhar(fonte: { pasta: string } | { url: string }) {
    setOlhando(true);
    setErro(null);
    try {
      olhado = await api.olharDeFora(fonte);
      location.hash = "#/conectores"; // o que ele oferece abre por cima da lista
    } catch (e) {
      setErro(erroDeFora(e) ?? { codigo: "erro", erro: erroDe(e), detalhe: "", pasta: "" });
    } finally {
      setOlhando(false);
    }
  }
  async function pasta() {
    const app = ponte();
    if (!app?.escolherPasta) {
      anunciar(SEM_APP_PASTA);
      return;
    }
    const p = await app.escolherPasta().catch(() => null);
    if (p) await olhar({ pasta: p });
  }
  const outra = (como: string) => (
    <button type="button" className={`fe-btn ${como}`} onClick={pasta}>
      Escolher outra pasta
    </button>
  );
  const endereco = url.trim();
  const serve =
    /^https:\/\/[^\s/]+/i.test(endereco) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(endereco);

  return (
    <Pagina titulo="Adicionar um conector">
      <div className="fe-painel" style={{ marginTop: 22, maxWidth: 640 }}>
        {ligando ? (
          <>
            <div className="fe-ligando" role="status">
              <Onda />
              <span>{`Ligando ${ligando.titulo ?? "o conector"}`}</span>
            </div>
            {ligando.fase === "testando" && (
              <div className="fe-ligando" role="status">
                <Onda />
                <span>Testando se ele responde</span>
              </div>
            )}
          </>
        ) : erro ? (
          erro.codigo === "sem_manifesto" ? (
            <Nota tom="bad" acoes={outra("sec")}>
              <strong>{`Não achei um conector em ${erro.pasta || "nessa pasta"}.`}</strong> Falta o arquivo que diz o
              que ele faz. Veja com quem fez se é esta a pasta.
            </Nota>
          ) : (
            <Nota
              tom="bad"
              acoes={
                <>
                  <button
                    type="button"
                    className="fe-btn sec"
                    onClick={() =>
                      navigator.clipboard
                        .writeText([erro.erro, erro.detalhe].filter(Boolean).join("\n\n"))
                        .then(() => anunciar("Erro copiado."))
                        .catch(() => anunciar("Não consegui copiar."))
                    }
                  >
                    Copiar o erro para quem fez
                  </button>
                  {erro.pasta ? (
                    outra("liso")
                  ) : (
                    <button type="button" className="fe-btn liso" onClick={() => setErro(null)}>
                      Voltar
                    </button>
                  )}
                </>
              }
            >
              <strong>O conector está com um erro.</strong> {erro.erro}
            </Nota>
          )
        ) : (
          <>
            <p className="fe-p">Escolha a pasta do conector neste computador ou cole o endereço dele na internet.</p>
            <div className="fe-ou">
              <button type="button" className="fe-btn sec" disabled={olhando} onClick={pasta}>
                <Ic n="pasta" t={18} e="2" />
                Escolher a pasta
              </button>
              <p className="fe-nota">ou</p>
            </div>
            <label className="fe-campo">
              <span>Endereço</span>
              <input
                value={url}
                placeholder="https://"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && serve && !olhando && olhar({ url: endereco })}
              />
            </label>
            <div className="fe-acoes">
              <button
                type="button"
                className="fe-btn"
                disabled={!serve || olhando}
                onClick={() => olhar({ url: endereco })}
              >
                Continuar
              </button>
              <a className="fe-btn liso" href="#/conectores">
                Cancelar
              </a>
            </div>
          </>
        )}
      </div>
    </Pagina>
  );
}

let recemLigado: string | null | undefined = null;
/** O "Ligar" do diálogo: começa e leva para a tela que mostra o andamento. */
export async function ligarOlhado(api: ApiAlice, v: VistoDeFora, anunciar: (t: string) => void) {
  try {
    await api.ligarDeFora(v.id, v.marca);
    recemLigado = v.id;
    location.hash = "#/conectores/adicionar";
  } catch (e) {
    anunciar(`Não consegui ligar: ${erroDe(e)}`);
  }
}

// --- o conector que caiu e parou --------------------------------------------------------------------------------------

export function CaiuEParou({
  api,
  anunciar,
  id,
  queda,
  aoLigar,
}: Props & { id: string; queda: QuedaConector; aoLigar: () => void }) {
  const [tentando, setTentando] = useState(false);
  return (
    <>
      <p className="fe-p">{frasesDaQueda(queda).painel}</p>
      <div className="fe-acoes">
        <button
          type="button"
          className="fe-btn"
          disabled={tentando}
          onClick={async () => {
            setTentando(true);
            await ligarDeNovo(api, id, anunciar);
            setTentando(false);
            aoLigar();
          }}
        >
          Ligar de novo
        </button>
        <a className="fe-btn sec" href={`#/conectores/historico?conector=${encodeURIComponent(id)}&filtro=nao_deu`}>
          Ver o que houve
        </a>
      </div>
    </>
  );
}

export async function ligarDeNovo(api: ApiAlice, id: string, anunciar: (t: string) => void) {
  try {
    const r = await api.ligarDeNovo(id);
    anunciar(r.ligou ? "Ligado de novo." : `Ainda não deu: ${r.motivo || "ele não respondeu"}.`);
  } catch (e) {
    anunciar(`Não consegui ligar: ${erroDe(e)}`);
  }
}

// --- a página de um conector de fora ------------------------------------------------------------------------------------

export function TelaDeFora({ api, anunciar, id }: Props & { id: string }) {
  const confirmar = useConfirmar();
  const [c, setC] = useState<ConectorFora | null>(null);
  const [erro, setErro] = useState("");
  const [visto, setVisto] = useState<VistoDeFora | null>(null);
  const carregar = useCallback(async () => {
    try {
      const x = (await api.conectoresDeFora()).find((y) => y.id === id);
      if (x) setC(x);
      else location.hash = "#/conectores"; // já foi desligado
    } catch (e) {
      setErro(erroDe(e));
    }
  }, [api, id]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  async function conferir() {
    try {
      setVisto(await api.conferirDeFora(id));
    } catch (e) {
      anunciar(`Não consegui conferir: ${erroDeFora(e)?.erro ?? erroDe(e)}`);
    }
  }
  async function desligar() {
    if (!c) return;
    const sim = await confirmar({
      titulo: `Desligar ${c.titulo}?`,
      texto: "A Alice para de usar o conector na hora. Os arquivos dele ficam onde estão.",
      rotuloSim: "Desligar",
      rotuloNao: "Manter",
      perigo: true,
    });
    if (!sim) return;
    try {
      await api.desligarDeFora(id);
      anunciar(`${c.titulo} desligado.`);
      location.hash = "#/conectores";
    } catch (e) {
      anunciar(`Não consegui desligar: ${erroDe(e)}`);
    }
  }
  const botaoDesligar = (
    <button type="button" className="fe-btn sec" onClick={desligar}>
      Desligar
    </button>
  );
  const q = c?.queda;
  return (
    <Pagina titulo={c?.titulo ?? "Conector"} lide={c?.descricao || undefined}>
      {erro && (
        <div style={{ marginTop: 26 }}>
          <Nota tom="bad">
            <strong>Não consegui abrir.</strong> {erro}
          </Nota>
        </div>
      )}
      {c && (
        <>
          <div className="fe-painel" style={{ marginTop: 22 }}>
            {c.mudou ? (
              <Nota
                acoes={
                  <>
                    <button type="button" className="fe-btn" onClick={conferir}>
                      Conferir de novo
                    </button>
                    {botaoDesligar}
                  </>
                }
              >
                <strong>{`Os arquivos deste conector mudaram desde ${desde(c.conferido_em)}.`}</strong> Parei de usar
                até você conferir de novo o que ele oferece.
              </Nota>
            ) : q ? (
              <>
                <span className={`ponto-estado ${q.desligado ? "bad" : "andando"}`}>
                  <i aria-hidden="true" />
                  {frasesDaQueda(q).estado}
                </span>
                {q.desligado ? (
                  <CaiuEParou api={api} anunciar={anunciar} id={id} queda={q} aoLigar={carregar} />
                ) : (
                  <p className="fe-p">{frasesDaQueda(q).linha}</p>
                )}
              </>
            ) : null}
          </div>
          <div className="fe-cab">
            <h2>O que ele oferece</h2>
          </div>
          <ul className="fe-oferece">
            {c.ferramentas.map((f) => (
              <li key={f.nome}>
                <span className="t">
                  {f.titulo}
                  <small>{f.sobre}</small>
                </span>
                <span className="p">
                  <Ic n="lock" t={16} e="2" />
                  Sempre pergunta
                </span>
              </li>
            ))}
          </ul>
          <div className="fe-cab">
            <h2>De onde ele vem</h2>
          </div>
          <dl className="fe-dl">
            <div>
              <dt>Veio de</dt>
              <dd>{c.veio_de}</dd>
            </div>
            {c.segredos.length > 0 && (
              <div>
                <dt>Pede do cofre</dt>
                <dd>{c.segredos.join(", ")}</dd>
              </div>
            )}
            <div>
              <dt>Atualização</dt>
              <dd>Não atualiza sozinho</dd>
            </div>
          </dl>
          {!c.mudou && (
            <div className="fe-acoes" style={{ marginTop: 18 }}>
              {botaoDesligar}
              <a className="fe-link" href={`#/conectores/historico?conector=${encodeURIComponent(id)}`}>
                Tudo o que a Alice fez com ele
              </a>
            </div>
          )}
        </>
      )}
      {visto && (
        <DialogoDeFora
          v={visto}
          novo={false}
          aoFechar={() => setVisto(null)}
          aoLigar={() => {
            const v = visto;
            setVisto(null);
            ligarOlhado(api, v, anunciar);
          }}
        />
      )}
    </Pagina>
  );
}

const desde = (iso: string) => {
  const d = diaRelativo(iso);
  return d === "hoje" ? `hoje às ${horaSemZero(iso)}` : d;
};
