/** Em Aprovações: ela quer usar algo do cofre, ou precisa de algo que ainda não está lá. */
import { useEffect, useState } from "react";
import {
  type ApiAlice,
  ateLongo,
  dadosSegredo,
  hora,
  type Liberar,
  linkSeguro,
  type PastaCofre,
  type Pedido,
  type Prazo,
  prazosDoPedido,
  textoDoCofreNaMensagem,
} from "../../nucleo";
import { Nota, Resumo } from "../ferramentas/pecas";
import { Ic } from "../pecas";
import type { Acoes } from "../TelaAprovacoes";
import { TrocarSegredo } from "./Guardar";
import { CampoTexto, ChipDoCofre, EscolhaPasta, useEstiloGuardados, useRevelar } from "./pecas";

export function Radios<T extends string>({
  rotulo,
  nome,
  valor,
  opcoes,
  aoMudar,
}: {
  rotulo: string;
  nome: string;
  valor: T;
  opcoes: { valor: T; texto: string; ajuda?: string; forte?: boolean }[];
  aoMudar: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="gd-radios">
      {opcoes.map((o) => (
        <label key={o.valor} className={o.ajuda || o.forte ? "forte" : undefined}>
          <input type="radio" name={nome} checked={valor === o.valor} onChange={() => aoMudar(o.valor)} />
          <span>
            {o.texto}
            {o.ajuda && <small>{o.ajuda}</small>}
          </span>
        </label>
      ))}
    </div>
  );
}

function DeOnde({ p }: { p: Pedido }) {
  if (!p.conversa_origem || !p.conversa_origem_titulo) return null;
  return (
    <p className="fe-origem">
      <Ic n="chat" t={16} e="2" />
      <span>
        Você pediu na conversa{" "}
        <a className="fe-link" href={`#/c/${encodeURIComponent(p.conversa_origem)}`}>
          {p.conversa_origem_titulo}
        </a>
        , às {hora(p.criado_em)}
      </span>
    </p>
  );
}

export function PedidoDeSegredo({ p, api, acoes }: { p: Pedido; api: ApiAlice; acoes: Acoes }) {
  useEstiloGuardados();
  const d = dadosSegredo(p);
  const opcoes = prazosDoPedido(p);
  const [prazo, setPrazo] = useState<Prazo>(opcoes[0].valor);
  const [valor, setValor] = useState("");
  const [pasta, setPasta] = useState<string | null>(null);
  const [pastas, setPastas] = useState<PastaCofre[]>([]);
  const [trocando, setTrocando] = useState(false);
  const [mandando, setMandando] = useState(false);
  const falta = d?.o_que === "falta";
  useEffect(() => {
    if (!falta) return;
    api
      .cofre()
      .then((c) => {
        setPastas(c.pastas);
        setPasta(c.pastas.find((x) => x.nome === "Chaves de programas")?.id ?? null);
      })
      .catch(() => {});
  }, [api, falta]);
  if (!d) return null;

  const liberar = async (l: Liberar, feito: string) => {
    setMandando(true);
    await acoes.fazer(p, () => api.liberarSegredo(p.id, l), feito);
    setMandando(false);
  };
  const negar = (texto = "Negar", jeito = "perigo") => (
    <button
      type="button"
      className={`fe-btn ${jeito}`}
      disabled={mandando}
      onClick={() => acoes.fazer(p, () => api.recusar(p.id, ""), "Negado. Nada foi usado.")}
    >
      {texto}
    </button>
  );
  const chave = /^token/i.test(d.nome) ? "o token" : "a chave";

  if (falta)
    return (
      <>
        <p className="fe-resumo">O conector {d.quem_titulo} precisa de uma chave que ainda não está no cofre.</p>
        <form
          className="gd-falta"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            if (valor) liberar({ valor, pasta_id: pasta, prazo: "sempre" }, `${d.nome} está no cofre.`);
          }}
        >
          <CampoTexto
            rotulo={d.nome}
            tipo="password"
            valor={valor}
            aoMudar={setValor}
            ajuda={
              d.ajuda || d.link ? (
                <>
                  {d.ajuda}{" "}
                  {linkSeguro(d.link) && (
                    <a className="fe-link" href={d.link} target="_blank" rel="noopener noreferrer">
                      Como pegar a chave
                    </a>
                  )}
                </>
              ) : undefined
            }
          />
          <EscolhaPasta rotulo="Guardar na pasta" pastas={pastas} valor={pasta} aoMudar={setPasta} />
          <div className="fe-acoes">
            <button type="submit" className="fe-btn" disabled={!valor || mandando}>
              Guardar e liberar para o {d.quem_titulo}
            </button>
            {negar("Agora não", "sec")}
          </div>
        </form>
      </>
    );

  if (d.o_que === "campo_falta")
    return (
      <>
        <p className="fe-resumo">
          O site <strong>{d.onde}</strong> pede <strong>{d.campo}</strong>, e isso não está em <strong>{d.nome}</strong>
          .
        </p>
        <div className="gd-falta">
          <CampoTexto rotulo={d.campo ?? "Valor"} valor={valor} aoMudar={setValor} />
        </div>
        <DeOnde p={p} />
        <div className="fe-acoes">
          <button
            type="button"
            className="fe-btn"
            disabled={!valor.trim() || mandando}
            onClick={() => liberar({ valor: valor.trim(), so_agora: true }, "Usado só agora. Não ficou guardado.")}
          >
            Usar só agora
          </button>
          <button
            type="button"
            className="fe-btn sec"
            disabled={!valor.trim() || mandando}
            onClick={() => liberar({ valor: valor.trim(), prazo: "vez" }, `${d.campo} está em ${d.nome}, no cofre.`)}
          >
            Guardar em {d.nome}
          </button>
          {negar()}
        </div>
      </>
    );

  if (d.o_que === "venceu")
    return (
      <>
        <p className="fe-resumo">
          O {d.quem_titulo} quer usar <strong>{d.nome}</strong>, mas {chave === "o token" ? "ele" : "ela"} venceu
          {d.venceu_em ? ` em ${ateLongo(d.venceu_em)}` : ""}.
        </p>
        <DeOnde p={p} />
        <div className="fe-acoes">
          <button type="button" className="fe-btn" onClick={() => setTrocando(true)}>
            Trocar {chave}
          </button>
          {negar()}
        </div>
        {trocando && d.item_id && (
          <TrocarSegredo
            api={api}
            item={{ id: d.item_id, nome: d.nome, tipo: "chave", ciclo: null }}
            aoFechar={() => setTrocando(false)}
            aoTrocar={async () => {
              setTrocando(false);
              acoes.anunciar(`${d.nome} trocada.`);
              await acoes.recarregar();
            }}
          />
        )}
      </>
    );

  return (
    <>
      <p className="fe-resumo">
        {d.o_que === "campo" ? (
          <>
            O Navegador quer escrever <ChipDoCofre texto={`${d.nome}, ${d.campo}`} /> em <strong>{d.onde}</strong>
            {d.para ? `, ${d.para}` : ""}.
          </>
        ) : (
          <Resumo texto={d.resumo} />
        )}
      </p>
      {d.o_que === "login" && (
        <p className="fe-p">Ele preenche a página de {d.onde}. A senha não aparece para ninguém.</p>
      )}
      {d.o_que === "chave" && <p className="fe-p">Ele usa a chave para funcionar. Ela não aparece para ninguém.</p>}
      <Radios rotulo="Por quanto tempo" nome={`prazo-${p.id}`} valor={prazo} opcoes={opcoes} aoMudar={setPrazo} />
      <DeOnde p={p} />
      <div className="fe-acoes">
        <button type="button" className="fe-btn" disabled={mandando} onClick={() => liberar({ prazo }, "Liberado.")}>
          Liberar
        </button>
        {negar()}
      </div>
    </>
  );
}

/** Embaixo de uma mensagem que leva algo do cofre: ver como ela vai chegar, só para ele. */
export function ComoVaiChegar({ p, api, texto }: { p: Pedido; api: ApiAlice; texto?: string }) {
  useEstiloGuardados();
  const rev = useRevelar(api, () => {});
  const [chega, setChega] = useState<string | null>(null);
  const ver = async () => {
    if (chega !== null) return setChega(null);
    const r = await rev.comDigital((mesmo_assim) => api.comoVaiChegar(p.id, { texto, mesmo_assim }));
    if (r) setChega(r.texto);
  };
  useEffect(() => {
    if (chega === null) return;
    const t = setTimeout(() => setChega(null), 60_000);
    return () => clearTimeout(t);
  }, [chega]);
  return (
    <>
      {chega !== null && <p className="rascunho">{chega}</p>}
      <div className="fe-acoes">
        <button type="button" className="fe-link" disabled={rev.esperando} onClick={ver}>
          {chega === null ? "Mostrar como vai chegar" : "Esconder"}
        </button>
      </div>
      {rev.erro && <Nota tom="bad">{rev.erro}</Nota>}
      <p className="fe-nota">{textoDoCofreNaMensagem(p.destino)}</p>
    </>
  );
}
