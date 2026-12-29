import { useEffect } from "react";
import {
  type Conector,
  type Conversa,
  estadoDoZap,
  grupo,
  NOME_SABE,
  type PecaNavegador,
  type ResumoAprovacoes,
  type ResumoCelulares,
  type ResumoNavegador,
} from "../nucleo";
import { linhaDoPc, ponte, useEstadoAlice } from "./appPc";
import { Camadas, useEstiloFrentes } from "./frentes/comum";
import { Cadeado, Celular, Computador, Logo, Tomada } from "./icones";
import { useEstiloLembretes } from "./lembretes/comum";
import { Ic, useEstiloAprovacoes } from "./pecas";
import { emComputador, emFrentes, type Rota } from "./rotas";
import { estadoDoNavegador, useEstiloNavegador } from "./TelaNavegador";
import { useEstiloVisual } from "./visual/contexto";

type Props = {
  conversas: Conversa[] | null;
  rota: Rota | null;
  celulares?: ResumoCelulares | null;
  aprovacoes?: ResumoAprovacoes | null;
  /** true quando a alice-api respondeu /api/frentes: só então aparece Frentes em Áreas. */
  frentes?: boolean;
  conectores?: Conector[] | null;
  /** Navegador da Alice: a linha do estado no rodapé só aparece com ele instalado neste PC. */
  navegador?: ResumoNavegador | null;
  pecaNav?: PecaNavegador | null;
  /** Lembretes atrasados; null ou ausente: a alice-api não tem lembretes e o link Avisos não aparece. */
  avisos?: number | null;
  /** true quando a alice-api respondeu à lista do que ela sabe. */
  sabe?: boolean;
};

/** `conversas` null = ainda não carregou (a lista fica vazia, como no frontend antigo). */
/**
 * `celulares`: o link para Celulares e a frase do acesso pelo celular só aparecem quando este PC está ligado a um
 * servidor de passagem. Sem isso a barra fica exatamente como a aprovada na etapa 2.
 */
/**
 * `conectores`: o link Conectores aparece com um plugin de conector instalado (ex.: Google Agenda), com o navegador
 * da Alice neste PC ou com a fila de aprovação ativa (etapa 5). Com a fila ativa ele fica em Áreas, como no design
 * da etapa 5; sem ela, no rodapé, como no design dos conectores. Nunca nos dois lugares. Ele sempre abre a página
 * Conectores, que lista o WhatsApp e o Navegador junto com os plugins.
 */
function useEstiloComputadorSe(ligado: boolean) {
  useEffect(() => {
    if (!ligado || document.querySelector('link[data-estilo="computador"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "computador.css";
    l.dataset.estilo = "computador";
    document.head.append(l);
  }, [ligado]);
}

export function Lateral({
  conversas,
  rota,
  celulares,
  aprovacoes,
  frentes = false,
  conectores,
  navegador,
  pecaNav,
  avisos = null,
  sabe = false,
}: Props) {
  const comConectores = (conectores?.length ?? 0) > 0;
  const comCelulares = celulares?.registrado === true;
  const emCelulares = rota?.tela === "celulares" || rota?.tela === "parear";
  // Etapa 5: Aprovações e Conectores entram só com a fila ativa; sem ela a barra fica como a aprovada na etapa 2.
  const comFila = aprovacoes?.ativo === true;
  useEstiloAprovacoes(comFila);
  useEstiloVisual((conversas?.length ?? 0) > 8); // com muitas conversas, a lista rola em vez de espremer
  const emConectores = ["conectores", "conector", "whatsapp", "conversasZap", "trechosZap"].includes(rota?.tela ?? "");
  // A página Conectores lista o WhatsApp e o Navegador junto com os plugins: o link sempre leva a ela.
  const hrefConectores = "#/conectores";
  const comNavegador = navegador?.instalado === true;
  const zap = aprovacoes?.whatsapp.configurado ? estadoDoZap(aprovacoes.whatsapp) : null;
  const nav = estadoDoNavegador(navegador ?? null, pecaNav ?? null);
  useEstiloNavegador(!!nav);
  // Dentro do app de PC: o link Este computador e a linha do estado da Alice neste PC (telas de 19/12/2026).
  const noApp = ponte() !== null;
  const estadoPc = useEstadoAlice();
  const pc = linhaDoPc(estadoPc);
  useEstiloComputadorSe(noApp);
  return (
    <aside className="lateral">
      <a className="marca" href="#/" aria-label="Alice, início">
        <Logo />
        <span>alice</span>
      </a>
      <a className="btn-nova" href="#/">
        Nova conversa
      </a>
      {(frentes || comFila || avisos !== null || sabe) && (
        <Areas
          rota={rota}
          frentes={frentes}
          aprovacoes={comFila ? aprovacoes : null}
          avisos={avisos}
          sabe={sabe}
          hrefConectores={hrefConectores}
          emConectores={emConectores}
        />
      )}
      <nav className="lista" id="lista" aria-label="Conversas">
        {conversas && <Lista conversas={conversas} rota={rota} />}
      </nav>
      <div className="rodape-lateral">
        <a href="#/cofre" id="link-cofre" aria-current={rota?.tela === "cofre" ? "page" : undefined}>
          <Cadeado />
          Cofre de segredos
        </a>
        {(comConectores || comNavegador) && !comFila && (
          <a href="#/conectores" id="link-conectores" aria-current={emConectores ? "page" : undefined}>
            <Tomada />
            Conectores
          </a>
        )}
        {comCelulares && (
          <a href="#/celulares" id="link-celulares" aria-current={emCelulares ? "page" : undefined}>
            <Celular />
            Celulares
          </a>
        )}
        {nav && (
          <a
            href="#/navegador"
            className={`estado-nav-lateral ${nav.tom}`}
            aria-current={["navegador", "entrar"].includes(rota?.tela ?? "") ? "page" : undefined}
          >
            <i aria-hidden="true" />
            <span>{nav.linha}</span>
          </a>
        )}
        {zap && (
          <a href="#/whatsapp" className={`estado-zap-lateral ${zap.tom}`}>
            <i aria-hidden="true" />
            <span>{zap.linha}</span>
          </a>
        )}
        {noApp ? (
          <>
            <a href="#/computador" id="link-computador" aria-current={emComputador(rota) ? "page" : undefined}>
              <Computador tamanho={18} />
              Este computador
            </a>
            <a href="#/computador" className={`estado-pc ${pc.tom}`}>
              <i aria-hidden="true" />
              <span>{pc.texto}</span>
            </a>
          </>
        ) : (
          <div className="estado-local">
            <i aria-hidden="true" />
            <span>
              {comCelulares && celulares.ligado
                ? "Claude, com o seu login. Tudo fica neste computador. Acesso pelo celular ligado."
                : "Claude, com o seu login. Tudo fica neste computador."}
            </span>
          </div>
        )}
      </div>
    </aside>
  );
}

/**
 * Bloco "Áreas" do design: Frentes e Tarefas agendadas (com as frentes), Aprovações e Conectores (com a fila ativa),
 * Avisos, os lembretes, com a conta dos atrasados, e O que a Alice sabe.
 */
function Areas({
  rota,
  frentes,
  aprovacoes,
  avisos,
  sabe,
  hrefConectores,
  emConectores,
}: {
  rota: Rota | null;
  frentes: boolean;
  aprovacoes: ResumoAprovacoes | null;
  avisos: number | null;
  sabe: boolean;
  hrefConectores: string;
  emConectores: boolean;
}) {
  useEstiloLembretes(avisos !== null);
  useEstiloFrentes();
  const emAprovacoes = rota?.tela === "aprovacoes" || rota?.tela === "proposta";
  return (
    <nav className="areas" aria-label="Áreas">
      {frentes && (
        <a href="#/frentes" id="link-frentes" aria-current={emFrentes(rota) ? "page" : undefined}>
          <Camadas />
          Frentes
        </a>
      )}
      {aprovacoes && (
        <a href="#/aprovacoes" aria-current={emAprovacoes ? "page" : undefined}>
          <Ic n="check" t={18} />
          Aprovações
          {aprovacoes.pendentes > 0 && <span className="conta-lateral">{aprovacoes.pendentes}</span>}
        </a>
      )}
      {avisos !== null && (
        <a href="#/avisos" id="link-avisos" aria-current={rota?.tela === "avisos" ? "page" : undefined}>
          <Ic n="bell" t={18} />
          Avisos
          {avisos > 0 && (
            <span className="conta-avisos">
              {avisos}
              <span className="so-leitor">{avisos === 1 ? " atrasado" : " atrasados"}</span>
            </span>
          )}
        </a>
      )}
      {frentes && (
        <a href="#/tarefas" id="link-tarefas" aria-current={rota?.tela === "tarefas" ? "page" : undefined}>
          <Ic n="clock" t={18} />
          Tarefas agendadas
        </a>
      )}
      {sabe && (
        <a href="#/sabe" id="link-sabe" aria-current={rota?.tela === "sabe" ? "page" : undefined}>
          <Ic n="livro" t={18} />
          {NOME_SABE}
        </a>
      )}
      {aprovacoes && (
        <a href={hrefConectores} aria-current={emConectores ? "page" : undefined}>
          <Ic n="plug" t={18} />
          Conectores
        </a>
      )}
    </nav>
  );
}

function Lista({ conversas, rota }: { conversas: Conversa[]; rota: Rota | null }) {
  if (!conversas.length) return <p>Nenhuma conversa ainda. As conversas aparecem aqui.</p>;
  const itens: React.ReactNode[] = [];
  let atual: string | null = null;
  for (const c of conversas) {
    const g = grupo(c.atualizada_em);
    if (g !== atual) {
      itens.push(<h2 key={`g-${g}`}>{g}</h2>);
      atual = g;
    }
    const ativa = rota?.tela === "conversa" && rota.id === c.id;
    itens.push(
      <a key={c.id} href={`#/c/${c.id}`} aria-current={ativa ? "page" : undefined} title={c.titulo}>
        {c.titulo || "Conversa"}
      </a>,
    );
  }
  return <>{itens}</>;
}
