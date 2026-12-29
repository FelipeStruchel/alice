/** As perguntas de esquecer (quadros 7 e 9): uma, várias, e o andamento das que seguem sozinhas. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Apagando } from "../../comum/useSabe";
import {
  type ApiAlice,
  AS_DUAS_VERSOES,
  caixaDaConversa,
  diaSabe,
  type LembrancaSabe,
  lembrancaLimpa,
  MUITAS,
  NAO_USO_MAIS,
  type PedidoEsquecer,
  periodoDoBloco,
  quandoSabe,
  quemDisse,
  resumir,
  resumoDoBloco,
  SO_A_MINHA_COPIA,
  textoDeVarias,
  textoSabe,
  tituloDeVarias,
} from "../../nucleo";
import { Ic } from "../pecas";
import { useEstiloSabe } from "./comum";

function Janela({
  titulo,
  largura,
  aoFechar,
  presa = false,
  children,
}: {
  titulo: string;
  largura: number;
  aoFechar: () => void;
  /** enquanto salva, Esc não fecha */
  presa?: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const antes = document.activeElement as HTMLElement | null;
    d.showModal();
    d.querySelector<HTMLElement>("[data-foco]")?.focus();
    return () => {
      if (d.open) d.close();
      if (antes?.isConnected) antes.focus();
    };
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      className="sb-dialogo"
      aria-labelledby="sb-dlg-t"
      style={{ maxWidth: largura }}
      onCancel={(e) => {
        e.preventDefault();
        if (!presa) fechar.current();
      }}
    >
      <h2 id="sb-dlg-t">{titulo}</h2>
      {children}
    </dialog>,
    document.body,
  );
}

function Caixinha({
  marcada,
  aoMudar,
  sub,
  presa,
  children,
}: {
  marcada: boolean;
  aoMudar: (v: boolean) => void;
  sub?: string;
  presa: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="sb-caixinha">
      <input type="checkbox" checked={marcada} disabled={presa} onChange={(e) => aoMudar(e.target.checked)} />
      <span>
        {children}
        {sub && <small>{sub}</small>}
      </span>
    </label>
  );
}

function Pe({
  sim,
  indo,
  falhou,
  aoEsquecer,
  aoFechar,
}: {
  sim: string;
  indo: boolean;
  falhou: string | null;
  aoEsquecer: () => void;
  aoFechar: () => void;
}) {
  return (
    <>
      {falhou && (
        <p className="sb-falhou" role="alert">
          <Ic n="alert" t={18} e="2" />
          <span>{falhou}</span>
        </p>
      )}
      <div className="sb-dlg-pe">
        <button className="btn sec" type="button" data-foco disabled={indo} onClick={aoFechar}>
          Manter
        </button>
        <button className="btn perigo" type="button" disabled={indo} onClick={aoEsquecer}>
          {indo ? "Esquecendo" : falhou ? "Tentar de novo" : sim}
        </button>
      </div>
    </>
  );
}

/** Esquecer uma. Vale para a página, para a margem da conversa e para o menu da linha. */
export function EsquecerUma({
  api,
  l,
  esquecer,
  aoFechar,
}: {
  api: ApiAlice;
  l: LembrancaSabe;
  /** levanta erro: a pergunta continua aberta */
  esquecer: (ids: string[], naConversa: boolean) => Promise<unknown>;
  aoFechar: () => void;
}) {
  useEstiloSabe(); // a margem da conversa também abre esta pergunta
  const [parecidas, setParecidas] = useState<LembrancaSabe[]>([]);
  const [juntas, setJuntas] = useState<ReadonlySet<string>>(new Set());
  const [naConversa, setNaConversa] = useState(false);
  const [indo, setIndo] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const agora = new Date();
  useEffect(() => {
    let vivo = true;
    api.parecidasSabe(l.id).then(
      (p) => vivo && setParecidas(p),
      () => {}, // sem as parecidas, a pergunta continua valendo para esta
    );
    return () => {
      vivo = false;
    };
  }, [api, l.id]);

  const zap = l.de === "whatsapp";
  const escolhidas = [l, ...parecidas.filter((p) => juntas.has(p.id))];
  const conversas = [...new Map(escolhidas.flatMap((x) => (x.conversa ? [[x.conversa.id, x.conversa]] : []))).values()];
  async function sim() {
    setIndo(true);
    setFalhou(false);
    try {
      await esquecer(
        escolhidas.map((x) => x.id),
        naConversa && conversas.length > 0,
      );
      aoFechar();
    } catch {
      setIndo(false);
      setFalhou(true);
    }
  }
  return (
    <Janela titulo={zap ? "Esquecer esta mensagem?" : "Esquecer isto?"} largura={520} presa={indo} aoFechar={aoFechar}>
      {zap && (
        <p className="sb-dlg-quem">
          <strong>{`${quemDisse(l.quem)}, ${quandoSabe(l.em, agora)}`}</strong>
        </p>
      )}
      <p className="sb-dlg-cita">{textoSabe(l.texto)}</p>
      <p className="sb-dlg-texto">{l.corrigida_em ? AS_DUAS_VERSOES : zap ? SO_A_MINHA_COPIA : NAO_USO_MAIS}</p>
      {parecidas.length > 0 && (
        <section className="sb-parecidas">
          <h3>
            {parecidas.length === 1
              ? "Achei outra que fala disso. Esquecer também?"
              : `Achei outras ${parecidas.length} que falam disso. Esquecer também?`}
          </h3>
          {parecidas.map((p) => (
            <Caixinha
              key={p.id}
              presa={indo}
              marcada={juntas.has(p.id)}
              sub={`${ondeFoi(p)}, ${diaSabe(p.em, agora)}`}
              aoMudar={(v) =>
                setJuntas((s) => {
                  const n = new Set(s);
                  if (v) n.add(p.id);
                  else n.delete(p.id);
                  return n;
                })
              }
            >
              {resumir(lembrancaLimpa(p.texto))}
            </Caixinha>
          ))}
        </section>
      )}
      {conversas.length > 0 && (
        <Caixinha
          presa={indo}
          marcada={naConversa}
          aoMudar={setNaConversa}
          sub={
            conversas.length === 1
              ? "Sem marcar, ela continua aparecendo lá."
              : "Sem marcar, elas continuam aparecendo lá."
          }
        >
          {caixaDaConversa(conversas)}
        </Caixinha>
      )}
      <Pe
        sim={escolhidas.length > 1 ? `Esquecer as ${escolhidas.length}` : "Esquecer"}
        indo={indo}
        falhou={falhou ? "Não consegui esquecer agora. Ela continua guardada." : null}
        aoEsquecer={sim}
        aoFechar={aoFechar}
      />
    </Janela>
  );
}

const ondeFoi = (l: LembrancaSabe) =>
  l.whatsapp?.nome ??
  l.conversa?.titulo ??
  l.relatorio?.titulo ??
  l.fonte ??
  (l.de === "whatsapp" ? "WhatsApp" : "Você me contou");

/** Esquecer várias de uma vez: a mesma pergunta, com o número no título e no botão. */
export function EsquecerVarias({
  p,
  esquecer,
  aoFechar,
}: {
  p: PedidoEsquecer;
  esquecer: (naConversa: boolean) => Promise<unknown>;
  aoFechar: () => void;
}) {
  const [naConversa, setNaConversa] = useState(false);
  const [indo, setIndo] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const agora = new Date();
  const { previa } = p;
  const poucas = previa.total <= MUITAS && !p.da;
  const conversaZap = p.escolha.filtro?.de.startsWith("whatsapp:") ? p.escolha.filtro.de.slice(9) : "";
  const grupo = p.da?.startsWith("do grupo");
  async function sim() {
    setIndo(true);
    setFalhou(false);
    try {
      await esquecer(naConversa);
      aoFechar();
    } catch {
      setIndo(false);
      setFalhou(true);
    }
  }
  return (
    <Janela titulo={tituloDeVarias(p)} largura={560} presa={indo} aoFechar={aoFechar}>
      {poucas && (
        <ul className="sb-resumo">
          {previa.resumo.map((x) =>
            x.tipo === "whatsapp" ? (
              <li key={x.chave}>
                {resumoDoBloco(x)}
                <small>{`WhatsApp, ${diaSabe(x.fim, agora)}, das ${periodoDoBloco({ ...x }, new Date(x.fim))}`}</small>
              </li>
            ) : (
              <li key={x.chave}>
                {resumir(lembrancaLimpa(x.texto), 70)}
                <small>{`${ondeFoi(x)}, ${diaSabe(x.em, agora)}`}</small>
              </li>
            ),
          )}
        </ul>
      )}
      <p className="sb-dlg-texto">{textoDeVarias(p, agora)}</p>
      {p.da && (
        <p className="sb-dlg-texto">
          {`${grupo ? "O grupo continua ligado" : "A conversa continua ligada"}, então guardo as próximas. `}
          <a className="lb-link" href={`#/whatsapp/conversas/${encodeURIComponent(conversaZap)}`} onClick={aoFechar}>
            {grupo ? "Desligar o grupo" : "Desligar a conversa"}
          </a>
        </p>
      )}
      {previa.conversas.length > 0 && (
        <Caixinha presa={indo} marcada={naConversa} aoMudar={setNaConversa}>
          {caixaDaConversa(previa.conversas)}
        </Caixinha>
      )}
      <Pe
        sim={previa.total === 1 ? "Esquecer" : `Esquecer as ${previa.total.toLocaleString("pt-BR")}`}
        indo={indo}
        falhou={falhou ? "Não consegui esquecer agora. Elas continuam guardadas." : null}
        aoEsquecer={sim}
        aoFechar={aoFechar}
      />
    </Janela>
  );
}

export function Esquecendo({ a, aoFechar }: { a: Apagando; aoFechar: () => void }) {
  const { feitas, faltaram, total } = a.andamento;
  const n = feitas + faltaram.length;
  const pct = total ? Math.round((n / total) * 100) : 0;
  const conta = `${n.toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")}`;
  const titulo = a.da ? "Esquecendo as mensagens" : "Esquecendo as lembranças";
  return (
    <Janela titulo={titulo} largura={560} aoFechar={aoFechar}>
      <div className="sb-andamento">
        <strong>{conta}</strong>
        <div role="progressbar" aria-label={titulo} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <i style={{ width: `${pct}%` }} />
        </div>
        <span>Pode fechar este aviso. Eu continuo e te digo aqui quando terminar.</span>
      </div>
      <div className="sb-dlg-pe">
        <button className="btn sec" type="button" data-foco onClick={aoFechar}>
          Fechar
        </button>
      </div>
    </Janela>
  );
}
