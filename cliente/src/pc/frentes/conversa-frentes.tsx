/**
 * As partes de frentes dentro da conversa do PC: etiquetas "Alimenta" no cabeçalho, a marca "Este trecho foi
 * para…" sob a resposta da Alice, a sugestão de mover um trecho e o cartão da demanda deixada pela conversa.
 * Só aparecem quando a alice-api tem frentes; sem isso a conversa fica exatamente como na etapa 2.
 */
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import type { ApiAlice, CartaoDemanda, Frente, FrenteCurta, FrentesDaConversa, SugestaoMover } from "../../nucleo";
import { contar, IconeFaisca, IconeMais, InicialRv, SeloStatus } from "./revisar-comum";

const daFrente = (id: string) => `#/frentes/${encodeURIComponent(id)}`;
/** Rota do relatório de uma demanda (tela da outra parte das frentes). */
const doRelatorio = (id: string) => `#/frentes/relatorios/${encodeURIComponent(id)}`;

/** Menu pequeno que fecha com Esc ou com um clique fora (fora do design: o mínimo para a ação existir). */
function Menu({ titulo, aoFechar, children }: { titulo: string; aoFechar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("input,button")?.focus();
    const fora = (e: MouseEvent) => {
      // o botão que abre o menu mora no mesmo pai: ele mesmo fecha (senão fecharia e reabriria)
      const pai = ref.current?.parentElement;
      if (pai && !pai.contains(e.target as Node)) fechar.current();
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") fechar.current();
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
    };
  }, []);
  return (
    // biome-ignore lint/a11y/useSemanticElements: painel solto, não um formulário
    <div ref={ref} className="rv-menu" role="group" aria-label={titulo}>
      <p className="rv-menu-titulo">{titulo}</p>
      {children}
      <button type="button" className="rv-link" onClick={aoFechar}>
        Fechar
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- cabeçalho

export function EtiquetasAlimenta({
  api,
  conversaId,
  fc,
  ativas,
  anunciar,
  aoMudar,
}: {
  api: ApiAlice;
  conversaId: string;
  fc: FrentesDaConversa;
  ativas: Frente[];
  anunciar: (t: string) => void;
  aoMudar: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const ja = new Set(fc.alimenta.map((f) => f.id));
  const outras = ativas.filter((f) => !ja.has(f.id));
  const fechar = () => {
    setAberto(false);
    setErro(null);
  };

  async function ligar(f: Frente) {
    setErro(null);
    try {
      await api.ligarChat(f.id, conversaId);
      anunciar(`Conversa ligada à frente ${f.nome}.`);
      setAberto(false);
      aoMudar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div className="rv-alimenta">
      {fc.alimenta.length > 0 && <span>Alimenta</span>}
      {fc.alimenta.map((f) => (
        <a key={f.id} className="rv-chip" href={daFrente(f.id)}>
          <InicialRv cor={f.cor} letra={f.inicial} tamanho={24} />
          {f.nome}
          <span className="rv-chip-n">{contar(f.trechos, "trecho", "trechos")}</span>
        </a>
      ))}
      {outras.length > 0 && (
        <button
          type="button"
          className="rv-mais"
          aria-label="Ligar esta conversa a outra frente"
          aria-expanded={aberto}
          onClick={() => (aberto ? fechar() : setAberto(true))}
        >
          <IconeMais />
        </button>
      )}
      {aberto && (
        <Menu titulo="Ligar esta conversa a" aoFechar={fechar}>
          {outras.map((f) => (
            <button key={f.id} type="button" className="rv-menu-item" onClick={() => ligar(f)}>
              <InicialRv cor={f.cor} letra={f.inicial} tamanho={20} />
              {f.nome}
            </button>
          ))}
          {erro && (
            <p className="msg-form ruim" role="alert">
              {erro}
            </p>
          )}
        </Menu>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- sob a resposta da Alice

export type FrentesDoBloco = { marcas?: FrenteCurta[]; cartao?: CartaoDemanda };

export function ExtrasDaResposta({
  extras,
  api,
  conversaId,
  mensagemId,
  ativas,
  anunciar,
  aoMudar,
}: {
  extras: FrentesDoBloco;
  api: ApiAlice;
  conversaId: string;
  mensagemId: number;
  ativas: Frente[];
  anunciar: (t: string) => void;
  aoMudar: (fc: FrentesDaConversa) => void;
}) {
  return (
    <>
      {extras.marcas && extras.marcas.length > 0 && (
        <MarcaDoTrecho
          marcas={extras.marcas}
          api={api}
          conversaId={conversaId}
          mensagemId={mensagemId}
          ativas={ativas}
          anunciar={anunciar}
          aoMudar={aoMudar}
        />
      )}
      {extras.cartao && <CartaoDaDemanda c={extras.cartao} />}
    </>
  );
}

function MarcaDoTrecho({
  marcas,
  api,
  conversaId,
  mensagemId,
  ativas,
  anunciar,
  aoMudar,
}: {
  marcas: FrenteCurta[];
  api: ApiAlice;
  conversaId: string;
  mensagemId: number;
  ativas: Frente[];
  anunciar: (t: string) => void;
  aoMudar: (fc: FrentesDaConversa) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const ligadas = new Set(marcas.map((m) => m.id));
  const fechar = () => {
    setAberto(false);
    setErro(null);
  };

  async function trocar(f: Frente) {
    setErro(null);
    try {
      const novo = ligadas.has(f.id)
        ? await api.desligarTrecho(f.id, conversaId, mensagemId)
        : await api.ligarTrecho(f.id, conversaId, mensagemId);
      anunciar(ligadas.has(f.id) ? `Trecho tirado de ${f.nome}.` : `Trecho ligado a ${f.nome}.`);
      aoMudar(novo);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div className="rv-marca">
      {marcas.map((m) => (
        <InicialRv key={m.id} cor={m.cor} letra={m.inicial} tamanho={20} />
      ))}
      <span>
        {"Este trecho foi para "}
        {marcas.map((m, i) => (
          <Fragment key={m.id}>
            {i > 0 && (i === marcas.length - 1 ? " e " : ", ")}
            <strong>{m.nome}</strong>
          </Fragment>
        ))}
      </span>
      {ativas.length > 0 && (
        <button
          type="button"
          className="rv-link-trocar"
          aria-expanded={aberto}
          onClick={() => (aberto ? fechar() : setAberto(true))}
        >
          Trocar ou somar frente
        </button>
      )}
      {aberto && (
        <Menu titulo="Este trecho vai para" aoFechar={fechar}>
          {ativas.map((f) => (
            <label key={f.id} className="rv-menu-item">
              <input type="checkbox" checked={ligadas.has(f.id)} onChange={() => trocar(f)} />
              <InicialRv cor={f.cor} letra={f.inicial} tamanho={20} />
              {f.nome}
            </label>
          ))}
          {erro && (
            <p className="msg-form ruim" role="alert">
              {erro}
            </p>
          )}
        </Menu>
      )}
    </div>
  );
}

function CartaoDaDemanda({ c }: { c: CartaoDemanda }) {
  return (
    <a className="rv-cartao-demanda" href={c.relatorio_id ? doRelatorio(c.relatorio_id) : daFrente(c.frente.id)}>
      <InicialRv cor={c.frente.cor} letra={c.frente.inicial} tamanho={32} />
      <span className="rv-cd-texto">
        <span className="rv-cd-de">{`Demanda em ${c.frente.nome}`}</span>
        <span className="rv-cd-titulo">{c.texto}</span>
      </span>
      <SeloStatus status={c.status} />
    </a>
  );
}

// ---------------------------------------------------------------- sugestão de mover

const quantas = (n: number) => (n === 1 ? "esta mensagem" : n === 2 ? "estas duas mensagens" : `estas ${n} mensagens`);

export function SugestaoDeMover({
  s,
  api,
  anunciar,
  aoMudar,
}: {
  s: SugestaoMover;
  api: ApiAlice;
  anunciar: (t: string) => void;
  aoMudar: () => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function responder(aceitar: boolean) {
    setOcupado(true);
    setErro(null);
    try {
      if (aceitar) await api.aceitarSugestao(s.id);
      else await api.recusarSugestao(s.id);
      anunciar(aceitar ? `Ligado à frente ${s.para_nome}.` : "O trecho fica onde está.");
      aoMudar();
    } catch (e) {
      setErro((e as Error).message);
      setOcupado(false);
    }
  }

  return (
    <aside aria-label="Sugestão da Alice" className="rv-sug-mover">
      <div className="rv-sug-cab">
        <span className="rv-etiqueta-sug">
          <IconeFaisca />
          Sugestão da Alice
        </span>
        <span className="rv-meta">Também está na fila de aprovação</span>
      </div>
      <p>
        {`${s.motivo ? `${s.motivo} ` : ""}Ligo ${quantas(s.mensagem_ids.length)} à frente `}
        <strong>{s.para_nome}</strong>?
      </p>
      <div className="rv-sug-botoes">
        <button type="button" className="rv-btn rv-btn-sec" disabled={ocupado} onClick={() => responder(true)}>
          {`Ligar à ${s.para_nome}`}
        </button>
        <button type="button" className="rv-btn rv-btn-link" disabled={ocupado} onClick={() => responder(false)}>
          Deixar onde está
        </button>
      </div>
      {erro && (
        <p className="msg-form ruim" role="alert">
          {erro}
        </p>
      )}
    </aside>
  );
}
