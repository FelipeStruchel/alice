/** O cofre no PC: pastas de um lado, os segredos do outro. Aqui nunca aparece senha, chave nem valor. */
import { useEffect, useRef, useState } from "react";
import {
  type ApiAlice,
  type CofreInteiro,
  casaCom,
  type DaCasa,
  type ItemAberto,
  type ItemCofre,
  quemCurto,
  subDoItem,
  TIPOS_ITEM,
  type TipoItem,
} from "../../nucleo";
import { useConfirmar } from "../dialogo";
import { Abrindo, Nota } from "../ferramentas/pecas";
import { Menu } from "../Menu";
import { Ic } from "../pecas";
import { GuardarSegredo } from "./Guardar";
import { Marca, SeloValidade, Tarja, useEstiloGuardados } from "./pecas";

type Props = { api: ApiAlice; anunciar: (t: string) => void; pasta?: string; novo?: string };
const DAS_CHAVES = "Chaves de programas";
const ARRASTO = "text/x-alice-cofre";

export function TelaCofre({ api, anunciar, pasta, novo }: Props) {
  useEstiloGuardados();
  const confirmar = useConfirmar();
  const [cofre, setCofre] = useState<CofreInteiro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ajuda, setAjuda] = useState(false);
  const [busca, setBusca] = useState("");
  const [marcados, setMarcados] = useState<string[]>([]);
  const [guardando, setGuardando] = useState<{ tipo?: TipoItem; pasta: string | null } | null>(
    novo && novo in TIPOS_ITEM ? { tipo: novo as TipoItem, pasta: null } : null,
  );
  const [guardou, setGuardou] = useState<ItemAberto | null>(null);
  const [movendo, setMovendo] = useState(false);

  async function carregar() {
    try {
      setCofre(await api.cofre());
      setErro(null);
    } catch (e) {
      setErro((e as Error).message);
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: carrega uma vez ao abrir a tela
  useEffect(() => {
    carregar();
  }, []);

  async function mover(ids: string[], para: string | null) {
    if (!ids.length) return;
    try {
      await api.moverNoCofre(ids, para);
      setMarcados([]);
      const nome = cofre?.pastas.find((p) => p.id === para)?.nome ?? "Sem pasta";
      anunciar(`${ids.length === 1 ? "Foi" : "Foram"} para ${nome}.`);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  const guardar = (
    <button type="button" className="fe-btn" onClick={() => setGuardando({ pasta: daPasta(pasta) })}>
      <Ic n="plus" t={18} e="2" />
      Guardar um segredo
    </button>
  );
  const vazio = cofre && !cofre.itens.length && !cofre.pastas.length && !cofre.da_casa.length;
  const corpo = !cofre ? (
    erro ? (
      <div className="gd-topo">
        <Nota
          tom="bad"
          acoes={
            <>
              <button type="button" className="fe-btn sec" onClick={carregar}>
                Tentar de novo
              </button>
              <button type="button" className="fe-btn liso" aria-expanded={ajuda} onClick={() => setAjuda(!ajuda)}>
                Ver o que fazer
              </button>
            </>
          }
        >
          <strong>Não consegui abrir o cofre.</strong> {erro}
          {ajuda && (
            <span className="gd-ajuda">
              Entre de novo na sua conta deste computador, para o chaveiro dele abrir, e tente outra vez. No Linux, veja
              se o chaveiro (GNOME Keyring ou KWallet) está aberto.
            </span>
          )}
        </Nota>
      </div>
    ) : (
      <Abrindo />
    )
  ) : vazio ? (
    <Vazio aoGuardar={(tipo) => setGuardando({ tipo, pasta: null })} />
  ) : (
    <>
      <div className="gd-topo">
        <span className="fe-busca">
          <Ic n="search" t={18} e="2" />
          <input
            type="search"
            aria-label="Procurar no cofre"
            placeholder="Procurar no cofre"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </span>
        {guardar}
      </div>
      {erro && (
        <div className="gd-topo">
          <Nota tom="bad">{erro}</Nota>
        </div>
      )}
      <Conteudo
        cofre={cofre}
        pasta={pasta}
        busca={busca.trim()}
        marcados={marcados}
        aoMarcar={(id) => setMarcados((m) => (m.includes(id) ? m.filter((o) => o !== id) : [...m, id]))}
        aoGuardar={() => setGuardando({ pasta: daPasta(pasta) })}
        mover={
          <span className="gd-tres gd-mover">
            <button
              type="button"
              className="fe-btn sec"
              disabled={!marcados.length}
              aria-haspopup="menu"
              aria-expanded={movendo}
              onClick={() => setMovendo(!movendo)}
            >
              Mover para outra pasta
            </button>
            {movendo && (
              <Menu rotulo="Mover para" aoFechar={() => setMovendo(false)}>
                {[...cofre.pastas, { id: "sem", nome: "Sem pasta", n: 0 }]
                  .filter((p) => p.id !== pasta)
                  .map((p) => (
                    <button key={p.id} type="button" role="menuitem" onClick={() => mover(marcados, daPasta(p.id))}>
                      <Ic n="pasta" t={18} />
                      {p.nome}
                    </button>
                  ))}
              </Menu>
            )}
          </span>
        }
      />
    </>
  );
  const cabeca = (
    <>
      <h1>Cofre de segredos</h1>
      <p className="fe-lide">
        Guarde aqui o que a Alice precisa para entrar nos lugares. Ela sabe que existe, mas nunca vê a senha nem a
        chave.
      </p>
    </>
  );
  return (
    <div className="pagina fe">
      <div className="fe-miolo">
        {!cofre || vazio ? (
          <>
            {cabeca}
            {corpo}
          </>
        ) : (
          <div className="gd-duas">
            <Pastas
              api={api}
              cofre={cofre}
              pasta={pasta}
              aoMudar={carregar}
              aoSoltar={mover}
              aoGuardar={(p) => setGuardando({ pasta: p })}
              apagar={async (p) => {
                const sim = await confirmar({
                  titulo: `Apagar a pasta ${p.nome}?`,
                  texto: p.n
                    ? `${p.n === 1 ? "O segredo continua" : `Os ${p.n} segredos continuam`} no cofre, em Sem pasta. Quem já podia usar continua podendo.`
                    : "Ela está vazia. Nenhum segredo sai do cofre.",
                  rotuloSim: "Apagar a pasta",
                  rotuloNao: "Cancelar",
                });
                if (!sim) return;
                await api.apagarPastaDoCofre(p.id).catch((e) => setErro((e as Error).message));
                anunciar("Pasta apagada.");
                if (pasta === p.id) location.hash = "#/cofre";
                else carregar();
              }}
            />
            <div className="gd-dir">
              {cabeca}
              {corpo}
            </div>
          </div>
        )}
        {guardou && (
          <Tarja
            texto={`${guardou.nome} está no cofre.`}
            botao="Ver"
            aoClicar={() => {
              location.hash = `#/cofre/${encodeURIComponent(guardou.id)}`;
            }}
            aoSumir={() => setGuardou(null)}
          />
        )}
      </div>
      {guardando && (
        <GuardarSegredo
          api={api}
          pastas={cofre?.pastas ?? []}
          comeca={guardando.tipo}
          pasta={guardando.pasta}
          aoFechar={() => setGuardando(null)}
          aoGuardar={(i) => {
            setGuardando(null);
            setGuardou(i);
            carregar();
          }}
        />
      )}
    </div>
  );
}

/** Na rota, "sem" é sem pasta e "precisa" não é pasta nenhuma. */
const daPasta = (p?: string) => (!p || p === "sem" || p === "precisa" ? null : p);

type PastaDaLista = CofreInteiro["pastas"][number];
function Pastas({
  api,
  cofre,
  pasta,
  aoMudar,
  aoSoltar,
  aoGuardar,
  apagar,
}: {
  api: ApiAlice;
  cofre: CofreInteiro;
  pasta?: string;
  aoMudar: () => Promise<void>;
  aoSoltar: (ids: string[], para: string | null) => void;
  aoGuardar: (pasta: string) => void;
  apagar: (p: PastaDaLista) => void;
}) {
  const [menu, setMenu] = useState<string | null>(null);
  const [mudando, setMudando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<string | null>(null);
  const precisam = cofre.itens.filter((i) => i.situacao !== "ok").length;
  const semPasta = cofre.itens.filter((i) => !i.pasta).length;
  const total = cofre.itens.length + cofre.da_casa.length;
  const soltar = (id: string) => ({
    className: alvo === id ? "alvo" : undefined,
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(ARRASTO)) return;
      e.preventDefault();
      setAlvo(id);
    },
    onDragLeave: () => setAlvo(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setAlvo(null);
      aoSoltar(JSON.parse(e.dataTransfer.getData(ARRASTO) || "[]"), daPasta(id));
    },
  });
  const link = (id: string | undefined, nome: string, icone: "lock" | "alert" | "pasta", n: number, mais?: object) => (
    <a
      href={`#/cofre${id ? (id === "precisa" ? "/precisa" : `/pasta/${encodeURIComponent(id)}`) : ""}`}
      aria-current={pasta === id}
      {...mais}
    >
      <Ic n={icone} t={18} />
      <span>{nome}</span>
      <b>{n}</b>
    </a>
  );
  const salvar = async (nome: string) => {
    const p =
      mudando === "nova" ? await api.criarPastaDoCofre(nome) : await api.renomearPastaDoCofre(mudando as string, nome);
    setMudando(null);
    await aoMudar();
    if (mudando === "nova") location.hash = `#/cofre/pasta/${encodeURIComponent(p.id)}`;
  };
  return (
    <nav className="gd-pastas" aria-label="Pastas do cofre">
      {link(undefined, "Todos", "lock", total)}
      {precisam > 0 && link("precisa", "Precisam de você", "alert", precisam, { className: "precisa" })}
      <div className="rot">Pastas</div>
      {cofre.pastas.map((p) =>
        mudando === p.id ? (
          <NomeDaPasta key={p.id} nome={p.nome} botao="Salvar" aoSalvar={salvar} aoCancelar={() => setMudando(null)} />
        ) : (
          <div key={p.id} className="linha">
            {link(p.id, p.nome, "pasta", p.n + (p.nome === DAS_CHAVES ? cofre.da_casa.length : 0), soltar(p.id))}
            {pasta === p.id && (
              <button
                type="button"
                className="mais"
                aria-label={`Mais ações: pasta ${p.nome}`}
                aria-haspopup="menu"
                aria-expanded={menu === p.id}
                onClick={() => setMenu(menu ? null : p.id)}
              >
                <Ic n="mais" t={18} e="2" />
              </button>
            )}
            {menu === p.id && (
              <Menu rotulo={`Pasta ${p.nome}`} aoFechar={() => setMenu(null)}>
                <button type="button" role="menuitem" onClick={() => setMudando(p.id)}>
                  <Ic n="pen" t={18} />
                  Mudar o nome
                </button>
                <button type="button" role="menuitem" onClick={() => aoGuardar(p.id)}>
                  <Ic n="plus" t={18} />
                  Guardar algo aqui
                </button>
                <button type="button" role="menuitem" className="perigo" onClick={() => apagar(p)}>
                  <Ic n="trash" t={18} />
                  Apagar a pasta
                </button>
              </Menu>
            )}
          </div>
        ),
      )}
      {semPasta > 0 && link("sem", "Sem pasta", "pasta", semPasta, soltar("sem"))}
      {mudando === "nova" ? (
        <NomeDaPasta nome="" botao="Criar" aoSalvar={salvar} aoCancelar={() => setMudando(null)} />
      ) : (
        <button type="button" className="nova" onClick={() => setMudando("nova")}>
          <Ic n="plus" t={18} e="2" />
          Nova pasta
        </button>
      )}
    </nav>
  );
}

function NomeDaPasta({
  nome: antes,
  botao,
  aoSalvar,
  aoCancelar,
}: {
  nome: string;
  botao: string;
  aoSalvar: (nome: string) => Promise<void>;
  aoCancelar: () => void;
}) {
  const [nome, setNome] = useState(antes);
  const [erro, setErro] = useState<string | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => campo.current?.select(), []);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (nome.trim()) aoSalvar(nome.trim()).catch((e) => setErro((e as Error).message));
      }}
      onKeyDown={(e) => e.key === "Escape" && aoCancelar()}
    >
      <label className="fe-campo">
        <span>Nome da pasta</span>
        <input
          ref={campo}
          className="mudou"
          value={nome}
          maxLength={60}
          aria-invalid={!!erro || undefined}
          onChange={(e) => {
            setNome(e.target.value);
            setErro(null);
          }}
        />
        {erro && (
          <span className="gd-ajuda ruim" role="alert">
            <Ic n="alert" t={16} e="2" />
            {erro}
          </span>
        )}
      </label>
      <span className="fe-acoes">
        <button type="submit" className="fe-btn" disabled={!nome.trim() || !!erro}>
          {botao}
        </button>
        <button type="button" className="fe-btn liso" onClick={aoCancelar}>
          Cancelar
        </button>
      </span>
    </form>
  );
}

function Conteudo({
  cofre,
  pasta,
  busca,
  marcados,
  aoMarcar,
  aoGuardar,
  mover,
}: {
  cofre: CofreInteiro;
  pasta?: string;
  busca: string;
  marcados: string[];
  aoMarcar: (id: string) => void;
  aoGuardar: () => void;
  mover: React.ReactNode;
}) {
  const { itens, pastas, da_casa } = cofre;
  const linhas = (is: ItemCofre[], marcar = false) =>
    is.map((i) => (
      <Linha
        key={i.id}
        item={i}
        marcado={marcar ? marcados.includes(i.id) : undefined}
        arrastar={marcados.includes(i.id) ? marcados : [i.id]}
        aoMarcar={() => aoMarcar(i.id)}
      />
    ));
  if (busca) {
    const achados = itens.filter((i) =>
      casaCom(busca, [i.nome, i.site, i.usuario, i.serve, i.pasta?.nome ?? "", ...i.campos]),
    );
    const daCasa = da_casa.filter((c) => casaCom(busca, [c.nome, c.serve]));
    if (!achados.length && !daCasa.length)
      return (
        <div className="fe-vazio gd-longe">
          <h3>Nada com "{busca}"</h3>
          <p className="fe-nota">A busca olha o nome, o site, o usuário e a pasta. Nunca o conteúdo.</p>
          <button type="button" className="fe-btn sec" onClick={aoGuardar}>
            Guardar um segredo
          </button>
        </div>
      );
    return (
      <Grupo titulo="Achei" n={achados.length + daCasa.length} perto>
        {linhas(achados)}
        {daCasa.map((c) => (
          <LinhaDaCasa key={c.nome} chave={c} />
        ))}
      </Grupo>
    );
  }
  const precisam = itens.filter((i) => i.situacao !== "ok").sort((a, b) => (a.dias ?? 0) - (b.dias ?? 0));
  if (pasta === "precisa")
    return precisam.length ? (
      <Grupo titulo="Precisam de você" n={precisam.length} perto>
        {linhas(precisam)}
      </Grupo>
    ) : (
      <div className="fe-vazio gd-longe">
        <h3>Nada precisa de você</h3>
        <p className="fe-nota">Quando um segredo estiver para vencer, ele aparece aqui.</p>
      </div>
    );
  if (pasta) {
    const nome = pasta === "sem" ? "Sem pasta" : (pastas.find((p) => p.id === pasta)?.nome ?? "Pasta");
    const dela = itens.filter((i) => (i.pasta?.id ?? "sem") === pasta);
    if (!dela.length)
      return (
        <div className="fe-vazio gd-longe">
          <h3>Nenhum segredo em {nome}</h3>
          <p className="fe-nota">Arraste um item para cá ou guarde um novo.</p>
          <button type="button" className="fe-btn sec" onClick={aoGuardar}>
            Guardar aqui
          </button>
        </div>
      );
    const n = dela.filter((i) => marcados.includes(i.id)).length;
    return (
      <Grupo titulo={nome} n={dela.length} perto acao={mover}>
        {n > 0 && (
          <p className="gd-marcados">
            <span className="selo blue">{n === 1 ? "1 marcado" : `${n} marcados`}</span>
            Arraste para uma pasta ou use o botão.
          </p>
        )}
        {linhas(dela, true)}
      </Grupo>
    );
  }
  const resto = itens.filter((i) => i.situacao === "ok");
  const naChaves = pastas.some((p) => p.nome === DAS_CHAVES);
  const casa = da_casa.map((c) => <LinhaDaCasa key={c.nome} chave={c} />);
  return (
    <>
      {precisam.length > 0 && (
        <Grupo titulo="Precisam de você" n={precisam.length} perto>
          {linhas(precisam)}
        </Grupo>
      )}
      {pastas.map((p) => {
        const dela = resto.filter((i) => i.pasta?.id === p.id);
        const comCasa = p.nome === DAS_CHAVES && casa.length > 0;
        return (
          (dela.length > 0 || comCasa) && (
            <Grupo key={p.id} titulo={p.nome}>
              {linhas(dela)}
              {comCasa && casa}
            </Grupo>
          )
        );
      })}
      {!naChaves && casa.length > 0 && <Grupo titulo={DAS_CHAVES}>{casa}</Grupo>}
      {resto.some((i) => !i.pasta) && (
        <Grupo titulo={pastas.length ? "Sem pasta" : "Seus segredos"}>{linhas(resto.filter((i) => !i.pasta))}</Grupo>
      )}
      <p className="gd-pe">
        <Ic n="shield" t={20} />
        <span>
          Os acessos de Google Agenda e WhatsApp a Alice cuida sozinha. Para tirar, desligue em{" "}
          <a className="fe-link" href="#/conectores">
            Conectores
          </a>
          .
        </span>
      </p>
    </>
  );
}

function Grupo({
  titulo,
  n,
  perto,
  acao,
  children,
}: {
  titulo: string;
  n?: number;
  perto?: boolean;
  acao?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className={`gd-cab${perto ? " perto" : ""}`}>
        <h2>{titulo}</h2>
        {n !== undefined && <span>{n}</span>}
        {acao}
      </div>
      {children}
    </section>
  );
}

function Linha({
  item,
  marcado,
  arrastar,
  aoMarcar,
}: {
  item: ItemCofre;
  marcado?: boolean;
  arrastar: string[];
  aoMarcar: () => void;
}) {
  const q = item.quem[0];
  const quem = q && quemCurto(q) + (item.quem.length > 1 ? ` e mais ${item.quem.length - 1}` : "");
  return (
    <a
      className="gd-item"
      href={`#/cofre/${encodeURIComponent(item.id)}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(ARRASTO, JSON.stringify(arrastar));
        e.dataTransfer.effectAllowed = "move";
      }}
    >
      {marcado !== undefined && (
        <input
          type="checkbox"
          aria-label={`Marcar ${item.nome}`}
          checked={marcado}
          onClick={(e) => e.stopPropagation()}
          onChange={aoMarcar}
        />
      )}
      <Marca tipo={item.tipo} />
      <span className="txt">
        <span className="t">{item.nome}</span>
        <span className="s">{subDoItem(item)}</span>
      </span>
      <span className="quem">
        {quem ? (
          <span className="sim">
            <Ic n="check" t={15} e="2.4" />
            {quem}
          </span>
        ) : (
          <span className="nao">{item.tipo === "nota" ? "A Alice não lê" : "Ninguém pode usar"}</span>
        )}
      </span>
      <span className="vence">{item.vence_em && <SeloValidade item={item} />}</span>
      <span className="seta">
        <Ic n="chev" t={18} e="2" />
      </span>
    </a>
  );
}

/** Uma chave que a própria Alice usa (a da busca, a do grafo): muda em Ajustes, não aqui. */
function LinhaDaCasa({ chave }: { chave: DaCasa }) {
  return (
    <a className="gd-item" href="#/computador/ajustes/memoria">
      <Marca tipo="chave" />
      <span className="txt">
        <span className="t">{chave.nome}</span>
        <span className="s">{chave.serve}</span>
      </span>
      <span className="quem">
        <span className="sim">
          <Ic n="check" t={15} e="2.4" />
          {chave.quem}
        </span>
      </span>
      <span className="vence">
        <span className="selo">Não vence</span>
      </span>
      <span className="seta">
        <Ic n="chev" t={18} e="2" />
      </span>
    </a>
  );
}

function Vazio({ aoGuardar }: { aoGuardar: (t: TipoItem) => void }) {
  return (
    <>
      <div className="gd-vazio">
        {(Object.keys(TIPOS_ITEM) as TipoItem[]).map((t) => (
          <article key={t}>
            <Marca tipo={t} />
            <h3>{TIPOS_ITEM[t].titulo}</h3>
            <p className="fe-p">{TIPOS_ITEM[t].sobre}</p>
            <div className="pe">
              <button type="button" className={`fe-btn${t === "login" ? "" : " sec"}`} onClick={() => aoGuardar(t)}>
                {TIPOS_ITEM[t].botao}
              </button>
            </div>
          </article>
        ))}
      </div>
      <div className="gd-porque">
        <p className="fe-p">
          <strong>Ninguém usa nada sem o seu sim.</strong> Quando ela precisar de um segredo, o pedido aparece em
          Aprovações e você diz por quanto tempo vale.
        </p>
        <p className="fe-p">
          <strong>Tudo fica cifrado neste computador.</strong> O servidor da Alice nunca vê o que está aqui.
        </p>
      </div>
    </>
  );
}
