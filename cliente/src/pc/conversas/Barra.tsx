/** As conversas na barra lateral: procurar, as fixadas na ordem dele e as outras por dia e por mês. */
import { useEffect, useRef, useState } from "react";
import {
  agruparConversas,
  type Conversa,
  FIXADAS_A_MOSTRA,
  FRASES_CONVERSAS,
  fixadasAMostra,
  nomeDaConversa,
} from "../../nucleo";
import { Ic } from "../pecas";
import { hashDaConversa } from "../rotas";
import { atalho, useConversasOuNada, useDasConversas, useEstiloConversas } from "./contexto";
import { MenuDaConversa } from "./MenuDaConversa";
import { CampoDoNome } from "./Nome";

/** Com a janela estreita a lista some: este botão, ao lado do nome da Alice, abre a busca com as últimas. */
export function ProcurarEstreito() {
  const x = useConversasOuNada();
  if (!x?.lista?.length) return null;
  return (
    <button type="button" className="cv-estreito" aria-label="Procurar conversa" onClick={() => x.procurar()}>
      <Ic n="search" t={20} e="2" />
    </button>
  );
}

export function BarraDeConversas({ aberta }: { aberta: string | null }) {
  const { lista, erro, procurar, recarregar, temMais, trazendo, trazerMais } = useDasConversas();
  const abrindo = useDemora(!lista && !erro);
  useEstiloConversas();
  // na primeira vez, sem nenhuma conversa, não há o que procurar
  const comBusca = lista ? lista.length > 0 : abrindo || erro;
  return (
    <div className="cv-barra">
      {comBusca && (
        <button type="button" className="cv-procurar" onClick={() => procurar()}>
          <Ic n="search" t={18} e="2" />
          <span>Procurar conversa</span>
          <small>{atalho("K")}</small>
        </button>
      )}
      <nav
        className="lista cv-lista"
        id="lista"
        aria-label="Conversas"
        onScroll={(e) => {
          const n = e.currentTarget;
          if (temMais && n.scrollHeight - n.scrollTop - n.clientHeight < 240) trazerMais();
        }}
      >
        {lista ? (
          <Lista cs={lista} aberta={aberta} />
        ) : erro ? (
          <div role="alert" className="cv-sem-lista">
            <span>{FRASES_CONVERSAS.naoAbriu}</span>
            <button type="button" onClick={recarregar}>
              Tentar de novo
            </button>
          </div>
        ) : (
          abrindo && (
            <div aria-busy="true" role="status" aria-label="Abrindo as conversas">
              {[62, 48, 70, 40, 56].map((w) => (
                <i key={w} className="cv-osso" style={{ width: `${w}%` }} />
              ))}
            </div>
          )
        )}
        {trazendo && (
          <p role="status" className="cv-trazendo">
            {FRASES_CONVERSAS.trazendo}
          </p>
        )}
      </nav>
    </div>
  );
}

/** Só diz que está abrindo depois de meio segundo: quase sempre ela já abriu. */
function useDemora(esperando: boolean): boolean {
  const [demorou, setDemorou] = useState(false);
  useEffect(() => {
    if (!esperando) return setDemorou(false);
    const t = setTimeout(() => setDemorou(true), 500);
    return () => clearTimeout(t);
  }, [esperando]);
  return esperando && demorou;
}

function Lista({ cs, aberta }: { cs: Conversa[]; aberta: string | null }) {
  const [todas, setTodas] = useState(false);
  const [agora] = useState(() => new Date());
  if (!cs.length) return <p>{FRASES_CONVERSAS.nenhuma}</p>;
  // a data de "hoje" vale para o dia em que a lista foi desenhada; o App desenha de novo quando ela muda
  const { fixadas, grupos } = agruparConversas(cs, new Date(Math.max(agora.getTime(), Date.now())));
  const amostra = fixadasAMostra(fixadas, aberta, todas);
  const outras = fixadas.length - amostra.length;
  return (
    <>
      {fixadas.length > 0 && (
        <>
          <h2>
            <Ic n="alfinete" t={14} e="2" />
            Fixadas
          </h2>
          <Fixadas cs={amostra} aberta={aberta} todas={fixadas} />
          {fixadas.length > FIXADAS_A_MOSTRA && (outras > 0 || todas) && (
            <button type="button" className="cv-outras" aria-expanded={todas} onClick={() => setTodas(!todas)}>
              {todas ? "Mostrar menos" : outras === 1 ? "Mostrar a outra" : `Mostrar as outras ${outras}`}
              <Ic n={todas ? "up" : "down"} t={15} e="2.2" />
            </button>
          )}
        </>
      )}
      {grupos.map((g) => (
        <Grupo key={g.nome} nome={g.nome} cs={g.itens} aberta={aberta} />
      ))}
    </>
  );
}

function Grupo({ nome, cs, aberta }: { nome: string; cs: Conversa[]; aberta: string | null }) {
  return (
    <>
      <h2>{nome}</h2>
      {cs.map((c) => (
        <Linha key={c.id} c={c} ativa={c.id === aberta} />
      ))}
    </>
  );
}

/** As fixadas também mudam de lugar arrastando. */
function Fixadas({ cs, aberta, todas }: { cs: Conversa[]; aberta: string | null; todas: Conversa[] }) {
  const { mover } = useDasConversas();
  const [levando, setLevando] = useState<string | null>(null);
  const [onde, setOnde] = useState<number | null>(null);
  const soltar = () => {
    const c = todas.find((x) => x.id === levando);
    if (c && onde !== null) {
      const era = cs.indexOf(c);
      // o lugar é entre as linhas à vista; o PC quer a posição sem contar a que está na mão
      const vizinha = cs[onde];
      const sem = todas.filter((x) => x.id !== c.id);
      const nova = vizinha && vizinha.id !== c.id ? sem.indexOf(vizinha) : sem.indexOf(cs[onde - 1]) + 1;
      if (onde !== era && onde !== era + 1) mover(c, nova);
    }
    setLevando(null);
    setOnde(null);
  };
  return cs.map((c, i) => (
    <Linha
      key={c.id}
      c={c}
      ativa={c.id === aberta}
      arrastar={{
        classe: onde === i ? " antes" : onde === cs.length && i === cs.length - 1 ? " depois" : "",
        comecar: () => setLevando(c.id),
        passar: (e) => {
          if (!levando) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          setOnde(e.clientY < r.top + r.height / 2 ? i : i + 1);
        },
        soltar,
        largar: () => {
          setLevando(null);
          setOnde(null);
        },
      }}
    />
  ));
}

type Arrastar = {
  classe: string;
  comecar: () => void;
  passar: (e: React.DragEvent<HTMLElement>) => void;
  soltar: () => void;
  largar: () => void;
};

function Linha({ c, ativa, arrastar }: { c: Conversa; ativa: boolean; arrastar?: Arrastar }) {
  const { renomeando, editarNaBarra, abrir } = useDasConversas();
  const link = useRef<HTMLAnchorElement>(null);
  const nome = nomeDaConversa(c);
  if (renomeando === c.id)
    return (
      <CampoDoNome
        c={c}
        aoFechar={() => {
          editarNaBarra(null);
          requestAnimationFrame(() => link.current?.focus());
        }}
      />
    );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrastar é um atalho do mouse; no teclado, o menu move
    <div
      className={`cv-linha${ativa ? " ativa" : ""}${arrastar?.classe ?? ""}`}
      draggable={!!arrastar}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", nome);
        arrastar?.comecar();
      }}
      onDragOver={arrastar?.passar}
      onDrop={(e) => {
        e.preventDefault();
        arrastar?.soltar();
      }}
      onDragEnd={arrastar?.largar}
    >
      <a
        ref={link}
        href={hashDaConversa(c.id)}
        aria-current={ativa ? "page" : undefined}
        title={c.titulo}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          abrir(hashDaConversa(c.id), nome);
        }}
        onKeyDown={(e) => {
          if (e.key !== "F2") return;
          e.preventDefault();
          e.stopPropagation();
          editarNaBarra(c.id);
        }}
      >
        {nome}
      </a>
      <MenuDaConversa c={c} renomear={() => editarNaBarra(c.id)} />
    </div>
  );
}
