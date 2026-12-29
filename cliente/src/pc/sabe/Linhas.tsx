/** As linhas da lista: uma lembrança (com a origem, corrigir e esquecer) e o dia de uma conversa do WhatsApp. */
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { chaveDoBloco, type Sabe } from "../../comum/useSabe";
import {
  type ApiAlice,
  type BlocoZap,
  type DetalheSabe,
  diaSabe,
  type FalaSabe,
  fraseDeUso,
  hashDaMensagem,
  horaCurta,
  horaNoGrupo,
  type LembrancaSabe,
  periodoDoBloco,
  quandoSabe,
  quemDisse,
  textoSabe,
} from "../../nucleo";
import { Inicial, Marcado } from "../frentes/comum";
import { Menu } from "../Menu";
import { Caixa, Ic } from "../pecas";
import { Corrigida, DeOnde, FrentesDa, Texto } from "./comum";
import { Editor } from "./Editor";

/** Para onde vai "Abrir a conversa", quando ela ainda existe. */
export function hashDaOrigem(l: LembrancaSabe): string | null {
  if (l.conversa) return hashDaMensagem(l.conversa.id, l.conversa.mensagem_id);
  if (l.whatsapp) return `#/whatsapp/conversas/${encodeURIComponent(l.whatsapp.id)}`;
  return null;
}

type Comum = {
  api: ApiAlice;
  s: Sabe;
  agora: Date;
  /** fora de um grupo (resultados, parecidas) a data vai inteira */
  solta?: boolean;
  termo?: string;
  aberta: string | null;
  editando: string | null;
  aoAbrir: (id: string | null) => void;
  aoEditar: (id: string | null) => void;
  aoEsquecer: (l: LembrancaSabe) => void;
};

export function Caixinha({ marcada, rotulo, aoMudar }: { marcada: boolean; rotulo: string; aoMudar: () => void }) {
  return (
    <label className="sb-marca">
      <input type="checkbox" aria-label={`Selecionar: ${rotulo}`} checked={marcada} onChange={aoMudar} />
    </label>
  );
}

export function LinhaLembranca(p: Comum & { l: LembrancaSabe }) {
  const { api, s, l, agora, solta, termo } = p;
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLLIElement>(null);
  const simples = textoSabe(l.texto).slice(0, 60);
  const aberta = p.aberta === l.id && !s.selecionando;
  const acesa = s.acesa === l.id;
  useEffect(() => {
    if (acesa) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [acesa]);
  const meta = (
    <span className="sb-meta">
      <DeOnde l={l} hora={solta ? quandoSabe(l.em, agora) : horaNoGrupo(l.em, agora)} />
      <FrentesDa frentes={l.frentes} />
      {l.corrigida_em && <Corrigida dia={diaSabe(l.corrigida_em, agora)} />}
    </span>
  );
  if (p.editando === l.id)
    return (
      <li className="sb-linha sb-editando" ref={ref} id={`sb-${l.id}`}>
        <Editor
          l={l}
          meta={meta}
          aoFechar={() => p.aoEditar(null)}
          aoSalvar={async (t) => {
            await s.corrigir(l.id, t);
            p.aoEditar(null);
            p.aoAbrir(null);
          }}
        />
      </li>
    );
  const origem = hashDaOrigem(l);
  const marcada = s.selecao.tudo || s.selecao.ids.has(l.id);
  return (
    <li className={acesa ? "sb-linha acesa" : "sb-linha"} ref={ref} id={`sb-${l.id}`}>
      <div className="sb-cab">
        {s.selecionando && <Caixinha marcada={marcada} rotulo={simples} aoMudar={() => s.marcarUma(l.id)} />}
        <div className="sb-corpo">
          <button
            type="button"
            className={aberta ? "sb-texto aberta" : "sb-texto"}
            aria-expanded={s.selecionando ? undefined : aberta}
            aria-label={`${s.selecionando ? "Selecionar" : aberta ? "Fechar" : "Ver de onde veio"}: ${simples}`}
            onClick={() => (s.selecionando ? s.marcarUma(l.id) : p.aoAbrir(aberta ? null : l.id))}
          >
            <Texto texto={l.texto} termo={termo} />
          </button>
          {meta}
        </div>
        {aberta ? (
          <button type="button" className="sb-abre" onClick={() => p.aoAbrir(null)}>
            Fechar
            <Ic n="up" t={16} e="2.2" />
          </button>
        ) : (
          !s.selecionando && (
            <span className="av-acoes sb-acoes">
              <button
                type="button"
                className="lb-link menor"
                aria-label={`Corrigir: ${simples}`}
                onClick={() => p.aoEditar(l.id)}
              >
                Corrigir
              </button>
              <button
                className="av-mais"
                type="button"
                aria-label={`Mais ações: ${simples}`}
                aria-haspopup="menu"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <Ic n="mais" t={20} e="2" />
              </button>
              {menu && (
                <Menu rotulo={`Mais ações: ${simples}`} aoFechar={() => setMenu(false)}>
                  <button type="button" role="menuitem" onClick={() => p.aoAbrir(l.id)}>
                    <Ic n="info" t={18} e="1.9" />
                    Ver de onde veio
                  </button>
                  {origem && (
                    <a role="menuitem" href={origem}>
                      <Ic n="chat" t={18} e="1.9" />
                      Abrir a conversa
                    </a>
                  )}
                  <button className="perigo" type="button" role="menuitem" onClick={() => p.aoEsquecer(l)}>
                    <Ic n="trash" t={18} e="1.9" />
                    Esquecer
                  </button>
                </Menu>
              )}
            </span>
          )
        )}
      </div>
      {aberta && <Aberta api={api} s={s} l={l} agora={agora} aoEditar={p.aoEditar} aoEsquecer={p.aoEsquecer} />}
      {s.depois?.id === l.id && <DepoisDeCorrigir {...p} />}
    </li>
  );
}

function Fala({ f, l, agora }: { f: FalaSabe; l: LembrancaSabe; agora: Date }) {
  const mesmoDia = diaSabe(f.em, agora) === diaSabe(l.em, agora);
  return (
    <div className={["sb-fala", f.esta && "esta", f.quem === "alice" && "alice-disse"].filter(Boolean).join(" ")}>
      <strong>{quemDisse(f.quem)}</strong>
      <span>
        {f.apagada ? (
          "Você apagou esta mensagem"
        ) : f.esta ? (
          <mark>{textoSabe(f.texto)}</mark>
        ) : (
          <Marcado texto={textoSabe(f.texto)} />
        )}
      </span>
      <small className="sb-num">{mesmoDia ? horaCurta(f.em) : quandoSabe(f.em, agora)}</small>
    </div>
  );
}

function Aberta({
  api,
  s,
  l,
  agora,
  aoEditar,
  aoEsquecer,
}: Pick<Comum, "api" | "s" | "agora" | "aoEditar" | "aoEsquecer"> & { l: LembrancaSabe }) {
  const [d, setD] = useState<DetalheSabe | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [indo, setIndo] = useState(false);
  const carregar = useCallback(() => {
    setFalhou(false);
    api.lembrancaSabe(l.id).then(setD, () => setFalhou(true));
  }, [api, l.id]);
  useEffect(carregar, [carregar]);
  const uso = d && fraseDeUso(d, agora);
  const origem = hashDaOrigem(l);
  return (
    <div className="sb-aberta">
      {falhou && (
        <Caixa tom="bad">
          {"Não consegui abrir de onde veio. "}
          <button type="button" className="lb-link" onClick={carregar}>
            Tentar de novo
          </button>
        </Caixa>
      )}
      {d?.antiga ? (
        <section>
          <h3>Antes da correção</h3>
          <div className="sb-fala">
            <strong>{quemDisse(d.antiga.quem)}</strong>
            <span>{textoSabe(d.antiga.texto)}</span>
            <small className="sb-num">{diaSabe(d.antiga.em, agora)}</small>
          </div>
        </section>
      ) : (
        !!d?.em_volta.length && (
          <section>
            <h3>De onde veio</h3>
            {d.em_volta.map((f) => (
              <Fala key={`${f.em}${f.quem}${f.esta}`} f={f} l={l} agora={agora} />
            ))}
          </section>
        )
      )}
      {uso && (
        <p>
          {uso.antes}
          <a href={uso.href}>{uso.titulo}</a>.
        </p>
      )}
      <div className="sb-botoes">
        <button className="lb-btn sec" type="button" onClick={() => aoEditar(l.id)}>
          {l.corrigida_em ? "Corrigir de novo" : "Corrigir"}
        </button>
        {l.corrigida_em && (
          <button
            className="lb-btn texto"
            type="button"
            disabled={indo}
            onClick={async () => {
              setIndo(true);
              try {
                await s.voltar(l.id);
              } catch {
                setIndo(false);
                s.mostrarBarra({ texto: "Não consegui voltar à antiga agora. Tente de novo." });
              }
            }}
          >
            Voltar à antiga
          </button>
        )}
        <button className="lb-btn texto perigo" type="button" onClick={() => aoEsquecer(l)}>
          Esquecer
        </button>
        {origem && (
          <a className="lb-link menor" href={origem}>
            Abrir a conversa
          </a>
        )}
      </div>
    </div>
  );
}

/** Logo depois de corrigir: a senha que saiu do texto e as outras lembranças que ainda dizem o antigo. */
function DepoisDeCorrigir(p: Comum) {
  const d = p.s.depois;
  if (!d) return null;
  return (
    <>
      {d.tirou && (
        <Caixa tom="info" icone="lock">
          {"Tirei a senha antes de guardar. Se quiser que eu use essa senha, cadastre no "}
          <a className="lb-link" href="#/cofre">
            Cofre de segredos
          </a>
          .
        </Caixa>
      )}
      {d.parecidas.length > 0 && (
        <section className="sb-tambem">
          <h3>
            {d.parecidas.length === 1 ? "Esta também fala disso. Quer mudar?" : "Estas também falam disso. Quer mudar?"}
          </h3>
          <ul>
            {d.parecidas.map((x) => (
              <LinhaLembranca key={x.id} {...p} solta termo={undefined} l={x} />
            ))}
          </ul>
          <button className="lb-btn texto" type="button" onClick={p.s.deixarComoEsta}>
            Deixar como está
          </button>
        </section>
      )}
    </>
  );
}

// ------------------------------------------------------------------ WhatsApp

const PRIMEIRAS = 4;

export function LinhaZap(p: Comum & { b: BlocoZap; aoEsquecerBloco: (b: BlocoZap) => void }) {
  const { api, s, b, agora } = p;
  // quem chega por uma mensagem deste bloco já o encontra aberto
  const veioDaqui = s.alvo?.conversa === b.conversa.id && s.alvo.dia === b.dia;
  const [aberto, setAberto] = useState(veioDaqui);
  const [msgs, setMsgs] = useState<LembrancaSabe[] | null>(null);
  const [todas, setTodas] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const alvo = p.aberta ?? p.editando;
  const { filtros, versao } = s;
  const carregar = useCallback(() => {
    setFalhou(false);
    api.diaSabe(b.conversa.id, b.dia, filtros).then(setMsgs, () => setFalhou(true));
  }, [api, b.conversa.id, b.dia, filtros]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `versao` lê de novo depois de corrigir ou esquecer
  useEffect(() => {
    if (aberto) carregar();
  }, [aberto, carregar, versao]);
  const marcado = s.selecao.tudo || s.selecao.blocos.has(chaveDoBloco(b));
  const ids = msgs?.map((m) => m.id) ?? [];
  const aVista = todas || (alvo && ids.indexOf(alvo) >= PRIMEIRAS) ? (msgs ?? []) : (msgs ?? []).slice(0, PRIMEIRAS);
  const faltam = (msgs?.length ?? 0) - aVista.length;
  return (
    <li className="sb-linha">
      <div className="sb-cab">
        {s.selecionando && <Caixinha marcada={marcado} rotulo={b.conversa.nome} aoMudar={() => s.marcarBloco(b)} />}
        <button type="button" className="sb-bloco" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
          <span className="sb-corpo">
            <strong>{b.conversa.nome}</strong>
            {!aberto && (
              <span className="sb-amostra">
                <b>{`${quemDisse(b.amostra.quem)}:`}</b> {textoSabe(b.amostra.texto)}
              </span>
            )}
            <span className="sb-meta">
              <span className="sb-fonte">
                <Ic n="zap" t={16} e="1.9" />
                <span>{`${b.n} mensagens do WhatsApp`}</span>
                <span aria-hidden="true">·</span>
                <span className="sb-num">{periodoDoBloco(b, agora)}</span>
              </span>
              {b.frentes.map((f) => (
                <Fragment key={f.id}>
                  <span className="sb-ponto" aria-hidden="true">
                    ·
                  </span>
                  <span className="lb-frente">
                    <Inicial cor={f.cor} letra={f.inicial} tamanho={20} cinza={f.status !== "ativa"} />
                    {f.nome}
                  </span>
                </Fragment>
              ))}
            </span>
          </span>
          <span className="sb-abre">
            {aberto ? "Fechar" : `Ver as ${b.n}`}
            <Ic n={aberto ? "up" : "down"} t={16} e="2.2" />
          </span>
        </button>
      </div>
      {aberto && (
        <div className="sb-msgs">
          {falhou && (
            <Caixa tom="bad">
              {"Não consegui abrir as mensagens. "}
              <button type="button" className="lb-link" onClick={carregar}>
                Tentar de novo
              </button>
            </Caixa>
          )}
          <ul>
            {aVista.map((m) => (
              <Mensagem key={m.id} {...p} l={m} marcada={marcado || s.selecao.ids.has(m.id)} ids={ids} />
            ))}
          </ul>
          <div className="sb-botoes">
            {faltam > 0 && (
              <button className="lb-btn sec" type="button" onClick={() => setTodas(true)}>
                {faltam === 1 ? "Mostrar a outra" : `Mostrar as outras ${faltam}`}
              </button>
            )}
            {!s.selecionando && (
              <button className="lb-btn texto perigo" type="button" onClick={() => p.aoEsquecerBloco(b)}>
                {`Esquecer as ${b.n}`}
              </button>
            )}
            <a className="lb-link menor" href={`#/whatsapp/conversas/${encodeURIComponent(b.conversa.id)}`}>
              Abrir a conversa
            </a>
          </div>
        </div>
      )}
    </li>
  );
}

function Mensagem(p: Comum & { l: LembrancaSabe; b: BlocoZap; marcada: boolean; ids: string[] }) {
  const { s, l, agora } = p;
  const [menu, setMenu] = useState(false);
  const simples = textoSabe(l.texto).slice(0, 50);
  const acesa = s.acesa === l.id;
  if (p.editando === l.id)
    return (
      <li className="sb-msg sb-editando" id={`sb-${l.id}`}>
        <Editor
          l={l}
          meta={<DeOnde l={l} hora={quandoSabe(l.em, agora)} />}
          aoFechar={() => p.aoEditar(null)}
          aoSalvar={async (t) => {
            await s.corrigir(l.id, t);
            p.aoEditar(null);
          }}
        />
      </li>
    );
  return (
    <li className={acesa ? "sb-msg acesa" : "sb-msg"} id={`sb-${l.id}`}>
      <div className="sb-msg-linha">
        {s.selecionando && (
          <Caixinha marcada={p.marcada} rotulo={simples} aoMudar={() => s.marcarDoBloco(p.b, l.id, p.ids)} />
        )}
        <strong>{quemDisse(l.quem)}</strong>
        <span className="sb-msg-texto">
          {textoSabe(l.texto)}
          {l.corrigida_em && <Corrigida dia={diaSabe(l.corrigida_em, agora)} />}
        </span>
        <small className="sb-num">{horaCurta(l.em)}</small>
        {!s.selecionando && (
          <span className="av-acoes">
            <button
              className="av-mais"
              type="button"
              aria-label={`Mais ações: ${simples}`}
              aria-haspopup="menu"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <Ic n="mais" t={18} e="2" />
            </button>
            {menu && (
              <Menu rotulo={`Mais ações: ${simples}`} aoFechar={() => setMenu(false)}>
                <button type="button" role="menuitem" onClick={() => p.aoEditar(l.id)}>
                  <Ic n="pen" t={18} e="1.9" />
                  Corrigir
                </button>
                <button type="button" role="menuitem" onClick={() => p.aoAbrir(p.aberta === l.id ? null : l.id)}>
                  <Ic n="info" t={18} e="1.9" />
                  Ver de onde veio
                </button>
                <button className="perigo" type="button" role="menuitem" onClick={() => p.aoEsquecer(l)}>
                  <Ic n="trash" t={18} e="1.9" />
                  Esquecer
                </button>
              </Menu>
            )}
          </span>
        )}
      </div>
      {p.aberta === l.id && !s.selecionando && (
        <Aberta api={p.api} s={s} l={l} agora={agora} aoEditar={p.aoEditar} aoEsquecer={p.aoEsquecer} />
      )}
      {s.depois?.id === l.id && <DepoisDeCorrigir {...p} />}
    </li>
  );
}
