/**
 * O cartão "O que eu entendi" na conversa do PC (canvas "Alice: primeira instalação revisada", D2: lendo, o que eu
 * entendi, corrigir um item, nada ligado ainda e trazer de outro assistente, aprovados em 21/12/2026).
 */
import { useEffect, useRef, useState } from "react";
import {
  type ApiAlice,
  botaoGuardar,
  type CartaoEntendi,
  escolhidos,
  paraConferir,
  TEXTOS_ENTENDI as T,
  textoAdiada,
  textoAndamento,
  textoGuardadas,
  textoVazia,
} from "../nucleo";
import { ponte } from "./appPc";
import { Ic } from "./pecas";
import { hashDoSabe } from "./rotas";

export function useEstiloEntendi() {
  useEffect(() => {
    if (document.querySelector('link[data-estilo="entendi"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "entendi.css";
    l.dataset.estilo = "entendi";
    document.head.append(l);
  }, []);
}

const Onda = () => (
  <span className="oe-onda onda" aria-hidden="true">
    <svg width="34" height="22" viewBox="0 0 34 22" aria-hidden="true">
      <path
        d="M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8"
        fill="none"
        stroke="#3438D1"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="29" cy="7" r="4" fill="#F2C94C" />
    </svg>
  </span>
);

const Alerta = ({ children }: { children: React.ReactNode }) => (
  <div className="oe-alerta" role="note">
    <span className="oe-alerta-icone">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 4l9 16H3z" />
        <path d="M12 10v4M12 17v.5" />
      </svg>
    </span>
    <div>{children}</div>
  </div>
);

type Props = {
  api: ApiAlice;
  cartao: CartaoEntendi;
  aoMudar: (c: CartaoEntendi) => void;
  /** o link "Trazer o que outro assistente sabe": um cartão novo no fim da conversa */
  aoTrazer: () => void;
  anunciar: (t: string) => void;
};

export function OQueEuEntendi({ api, cartao: c, aoMudar, aoTrazer, anunciar }: Props) {
  useEstiloEntendi();
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(
    () => new Set(c.itens.filter((i) => i.marcado).map((i) => i.id)),
  );
  const [correcoes, setCorrecoes] = useState<ReadonlyMap<string, string>>(new Map());
  const [editando, setEditando] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const arquivo = useRef<HTMLInputElement>(null);
  const itensVistos = useRef(c.itens);
  // A leitura terminou enquanto o cartão estava na tela: os itens chegaram agora, com a marcação do núcleo.
  if (itensVistos.current !== c.itens && itensVistos.current.length === 0 && c.itens.length > 0) {
    itensVistos.current = c.itens;
    setMarcados(new Set(c.itens.filter((i) => i.marcado).map((i) => i.id)));
  }

  async function fazer(p: Promise<CartaoEntendi>, frase?: string) {
    setOcupado(true);
    setErro("");
    try {
      const novo = await p;
      aoMudar(novo);
      if (frase) anunciar(frase);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  async function escolherArquivo() {
    const app = ponte();
    if (app?.escolherExportacao) {
      const caminho = await app.escolherExportacao();
      if (caminho) fazer(api.lerExportacao(c.id, caminho));
      return;
    }
    arquivo.current?.click(); // num navegador deste PC: o arquivo vai no corpo do pedido
  }

  async function enviarArquivo(f: File) {
    setOcupado(true);
    setErro("");
    try {
      const r = await fetch(`/api/entendi/${encodeURIComponent(c.id)}/enviar?nome=${encodeURIComponent(f.name)}`, {
        method: "POST",
        body: f,
      });
      if (!r.ok) throw new Error("Não consegui abrir o arquivo. Tente de novo.");
      aoMudar((await r.json()) as CartaoEntendi);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const trazer = (
    <button type="button" className="oe-link" onClick={aoTrazer}>
      {T.trazer}
    </button>
  );
  const nota = erro ? <p className="oe-erro">{erro}</p> : null;

  if (c.fase === "guardada")
    return (
      <p className="oe-guardei" role="status">
        {c.guardadas > 0 && <Ic n="check" t={16} e="2" />}
        <span>
          {textoGuardadas(c.guardadas, c.corrigidas)}
          {c.guardadas > 0 && (
            <>
              {" "}
              <a href={hashDoSabe({ de: "entendi" })} aria-label="Ver o que guardei em O que a Alice sabe">
                Ver
              </a>
            </>
          )}
        </span>
      </p>
    );

  const cabeca = (badge?: string) => (
    <div className="oe-topo">
      <h2>{T.titulo}</h2>
      {badge && <span className="oe-badge">{badge}</span>}
    </div>
  );

  let miolo: React.ReactNode;
  if (c.fase === "lendo") {
    miolo = (
      <>
        {cabeca()}
        <div className="oe-lendo" role="status">
          <Onda />
          <span>{textoAndamento(c.andamento)}</span>
        </div>
        <p className="oe-nota">{c.tipo === "arquivo" ? T.lendo_arquivo_nota : T.lendo_nota}</p>
      </>
    );
  } else if (c.fase === "nada") {
    miolo = (
      <>
        {cabeca()}
        <p className="oe-texto">{T.nada}</p>
        <p className="oe-nota">{T.nada_nota}</p>
        <div className="oe-botoes">
          <a className="btn sec oe-btn" href="#/whatsapp">
            Ligar o WhatsApp
          </a>
          <a className="btn sec oe-btn" href="#/conectores/google-agenda">
            Conectar a Agenda
          </a>
          {trazer}
        </div>
      </>
    );
  } else if (c.fase === "escolher" || c.fase === "nao_reconheci") {
    miolo = (
      <>
        {cabeca()}
        {c.fase === "escolher" ? (
          <>
            <p className="oe-texto">{T.escolher}</p>
            <p className="oe-nota">{T.escolher_nota}</p>
          </>
        ) : (
          <Alerta>{T.nao_reconheci}</Alerta>
        )}
        {nota}
        <div className="oe-botoes">
          <button
            type="button"
            className={c.fase === "escolher" ? "btn oe-btn" : "btn sec oe-btn"}
            disabled={ocupado}
            onClick={escolherArquivo}
          >
            {c.fase === "escolher" ? "Escolher o arquivo" : "Escolher outro arquivo"}
          </button>
          {c.fase === "escolher" && (
            <button
              type="button"
              className="oe-btn-texto"
              disabled={ocupado}
              onClick={() => fazer(api.acaoEntendi(c.id, "cancelar"))}
            >
              Cancelar
            </button>
          )}
          <input
            ref={arquivo}
            type="file"
            accept=".zip,.json,application/zip,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) enviarArquivo(f);
              e.target.value = "";
            }}
          />
        </div>
      </>
    );
  } else if (c.fase === "vazia") {
    miolo = (
      <>
        {cabeca()}
        <p className="oe-texto">{textoVazia(c)}</p>
        <p className="oe-nota">{T.vazia_nota}</p>
        {c.tipo === "ligados" && <div className="oe-botoes">{trazer}</div>}
      </>
    );
  } else if (c.fase === "erro") {
    miolo = (
      <>
        <div className="oe-topo">
          <h2>{T.erro_titulo}</h2>
        </div>
        <p className="oe-texto" role="status">
          {T.erro}
        </p>
        {nota}
        <div className="oe-botoes">
          <button
            type="button"
            className="btn sec oe-btn"
            disabled={ocupado}
            onClick={() => fazer(api.acaoEntendi(c.id, "tentar"))}
          >
            Tentar de novo
          </button>
        </div>
      </>
    );
  } else if (c.fase === "adiada") {
    miolo = (
      <>
        {cabeca(paraConferir(c.itens.length))}
        <p className="oe-texto">{textoAdiada(c.itens.length)}</p>
        <div className="oe-botoes">
          <button
            type="button"
            className="btn sec oe-btn"
            disabled={ocupado}
            onClick={() => fazer(api.acaoEntendi(c.id, "reabrir"))}
          >
            Conferir agora
          </button>
        </div>
      </>
    );
  } else {
    // pronta
    const n = c.itens.filter((i) => marcados.has(i.id)).length;
    miolo = (
      <>
        {cabeca(paraConferir(c.itens.length))}
        {c.aviso && <p className="oe-aviso">{T.aviso}</p>}
        <p className="oe-nota">{T.so_marcado}</p>
        <ul className="oe-itens">
          {c.itens.map((i) => {
            const marcado = marcados.has(i.id);
            const alternar = () =>
              setMarcados((s) => {
                const r = new Set(s);
                if (r.has(i.id)) r.delete(i.id);
                else r.add(i.id);
                return r;
              });
            const texto = correcoes.get(i.id) ?? i.texto;
            if (editando === i.id)
              return (
                <li key={i.id}>
                  <input type="checkbox" checked={marcado} onChange={alternar} aria-label="Guardar a correção" />
                  <div className="oe-item">
                    <span className="oe-origem">{i.origem}</span>
                    <div className="oe-corrigir">
                      <label>
                        <span className="oe-oculto">Correção</span>
                        <textarea
                          rows={2}
                          value={rascunho}
                          maxLength={500}
                          // biome-ignore lint/a11y/noAutofocus: abriu pelo Corrigir, a caixa é o próximo passo
                          autoFocus
                          onChange={(e) => setRascunho(e.target.value)}
                        />
                      </label>
                      <div className="oe-corrigir-botoes">
                        <button
                          type="button"
                          className="btn oe-btn-p"
                          disabled={!rascunho.trim()}
                          onClick={() => {
                            setCorrecoes((m) => new Map(m).set(i.id, rascunho.trim()));
                            setMarcados((s) => new Set(s).add(i.id));
                            setEditando(null);
                            anunciar("Correção salva. Ela entra quando você guardar.");
                          }}
                        >
                          Salvar a correção
                        </button>
                        <button type="button" className="btn sec oe-btn-p" onClick={() => setEditando(null)}>
                          Cancelar
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            return (
              <li key={i.id}>
                <input type="checkbox" checked={marcado} onChange={alternar} aria-label={`Guardar: ${texto}`} />
                <div className="oe-item">
                  <span className="oe-frase">{texto}</span>
                  <span className="oe-origem">{i.origem}</span>
                </div>
                <button
                  type="button"
                  className="oe-corrigir-link"
                  onClick={() => {
                    setRascunho(texto);
                    setEditando(i.id);
                  }}
                >
                  Corrigir
                </button>
              </li>
            );
          })}
        </ul>
        {nota}
        <div className="oe-botoes">
          <button
            type="button"
            className="btn oe-btn"
            disabled={ocupado || n === 0 || editando !== null}
            onClick={() =>
              fazer(api.guardarEntendi(c.id, escolhidos(c.itens, marcados, correcoes)), "Lembranças guardadas.")
            }
          >
            {botaoGuardar(n)}
          </button>
          <button
            type="button"
            className="oe-btn-texto"
            disabled={ocupado}
            onClick={() => fazer(api.acaoEntendi(c.id, "adiar"))}
          >
            Agora não
          </button>
          {c.tipo === "ligados" && trazer}
        </div>
      </>
    );
  }
  return (
    <section className="oe" aria-label={c.fase === "erro" ? T.erro_titulo : T.titulo}>
      {miolo}
    </section>
  );
}
