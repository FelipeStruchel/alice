import { type Conector, type Conversa, grupo, type ResumoCelulares } from "../nucleo";
import { Cadeado, Celular, Logo, Tomada } from "./icones";
import type { Rota } from "./rotas";

type Props = {
  conversas: Conversa[] | null;
  rota: Rota | null;
  celulares?: ResumoCelulares | null;
  conectores?: Conector[] | null;
};

/** `conversas` null = ainda não carregou (a lista fica vazia, como no frontend antigo). */
/**
 * `celulares`: o link para Celulares e a frase do acesso pelo celular só aparecem quando este PC está ligado a um
 * servidor de passagem. Sem isso a barra fica exatamente como a aprovada na etapa 2.
 */
/** `conectores`: o link Conectores só aparece com um plugin de conector instalado (ex.: Google Agenda). */
export function Lateral({ conversas, rota, celulares, conectores }: Props) {
  const comConectores = (conectores?.length ?? 0) > 0;
  const emConectores = rota?.tela === "conectores" || rota?.tela === "conector";
  const comCelulares = celulares?.registrado === true;
  const emCelulares = rota?.tela === "celulares" || rota?.tela === "parear";
  return (
    <aside className="lateral">
      <a className="marca" href="#/" aria-label="Alice, início">
        <Logo />
        <span>alice</span>
      </a>
      <a className="btn-nova" href="#/">
        Nova conversa
      </a>
      <nav className="lista" id="lista" aria-label="Conversas">
        {conversas && <Lista conversas={conversas} rota={rota} />}
      </nav>
      <div className="rodape-lateral">
        <a href="#/cofre" id="link-cofre" aria-current={rota?.tela === "cofre" ? "page" : undefined}>
          <Cadeado />
          Cofre de segredos
        </a>
        {comConectores && (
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
        <div className="estado-local">
          <i aria-hidden="true" />
          <span>
            {comCelulares && celulares.ligado
              ? "Claude, com o seu login. Tudo fica neste computador. Acesso pelo celular ligado."
              : "Claude, com o seu login. Tudo fica neste computador."}
          </span>
        </div>
      </div>
    </aside>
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
