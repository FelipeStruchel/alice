/** O que a Alice sabe (#/sabe): tudo o que ela guardou, de onde veio, e como corrigir ou esquecer. Quadros 1 a 10 do
 * canvas "Alice: o que a Alice sabe". */
import { useEffect, useState } from "react";
import { type Sabe, useSabe } from "../../comum/useSabe";
import {
  type ApiAlice,
  agruparSabe,
  type BlocoZap,
  contaSabe,
  daConversa,
  diaSabe,
  type EscolhaSabe,
  escolhaDoFiltro,
  type FiltrosSabe,
  FORA_DA_LISTA,
  type LembrancaSabe,
  LIDE_SABE,
  type LinhaSabe,
  NOME_SABE,
  nadaNoFiltro,
  naoAchei,
  ofertaDeTodas,
  type PedidoEsquecer,
  PROCURO_PELO_SENTIDO,
  RESULTADOS_NO_FIM,
  SEM_FILTROS,
  SO_AS_MESMAS_PALAVRAS,
  soDeUmaConversa,
  textoSabe,
} from "../../nucleo";
import { ponte } from "../appPc";
import { AbasSabe } from "../guardados/TelaDados";
import { Caixa, Ic } from "../pecas";
import { hashDaConversa } from "../rotas";
import { DeOnde, Filtros, Procurar, useEstiloSabe } from "./comum";
import { Esquecendo, EsquecerUma, EsquecerVarias } from "./Esquecer";
import { LinhaLembranca, LinhaZap } from "./Linhas";

type Props = {
  api: ApiAlice;
  anunciar: (t: string) => void;
  filtros: FiltrosSabe;
  /** quem chega pela nota de uma conversa: a lembrança, aberta ou já para corrigir */
  lembranca: string | null;
  corrigir: boolean;
  /** as palavras que ele já procurou nas conversas */
  procurar?: string;
  /** uma conversa nova nasceu daqui: a barra lateral lê a lista de novo */
  aoCriarConversa: () => void;
};

export function TelaSabe({ api, anunciar, filtros, lembranca, corrigir, procurar, aoCriarConversa }: Props) {
  useEstiloSabe();
  const s = useSabe(api, { filtros, com: lembranca, busca: procurar }, anunciar);
  const [agora, setAgora] = useState(() => new Date());
  const [aberta, setAberta] = useState<string | null>(corrigir ? null : lembranca);
  const [editando, setEditando] = useState<string | null>(corrigir ? lembranca : null);
  const [uma, setUma] = useState<LembrancaSabe | null>(null);
  const [varias, setVarias] = useState<PedidoEsquecer | null>(null);
  const [andamentoFechado, setAndamentoFechado] = useState<string | null>(null);
  const { lista } = s;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a cada lista nova, hoje pode ter virado
  useEffect(() => setAgora(new Date()), [lista]);

  // A nota de uma conversa pode ter o id de antes da correção: a lista diz qual é o de agora.
  const alvo = s.alvo?.id;
  useEffect(() => {
    if (!alvo) return;
    if (corrigir) setEditando((e) => (e === lembranca ? alvo : e));
    else setAberta((a) => (a === lembranca ? alvo : a));
    const t = setTimeout(() => document.getElementById(`sb-${alvo}`)?.scrollIntoView?.({ block: "center" }), 0);
    return () => clearTimeout(t);
  }, [alvo, corrigir, lembranca]);

  async function perguntar(escolha: EscolhaSabe, da?: string) {
    try {
      setVarias({ escolha, da, previa: await api.previaSabe(escolha) });
    } catch {
      s.mostrarBarra({ texto: "Não consegui abrir a pergunta agora. Tente de novo." });
    }
  }
  const editar = (id: string | null) => {
    setEditando(id);
    if (id) setAberta(null);
  };
  const comum = {
    api,
    s,
    agora,
    aberta,
    editando,
    aoAbrir: setAberta,
    aoEditar: editar,
    aoEsquecer: setUma,
  };

  if (lista && !lista.tudo && !s.comFiltro)
    return (
      <div className="pagina">
        <div className="sb-miolo">
          <h1>{NOME_SABE}</h1>
          <AbasSabe qual="lembrancas" />
          <Vazio api={api} aoCriarConversa={aoCriarConversa} />
          {lista.vazias > 0 && (
            <Pe s={s} n={lista.vazias} agora={agora} aoEsquecer={setUma} aoEsquecerTodas={perguntar} />
          )}
        </div>
        <Barra s={s} />
        {uma && (
          <EsquecerUma
            api={api}
            l={uma}
            esquecer={(ids, c) => s.esquecer({ escolha: { ids } }, c)}
            aoFechar={() => setUma(null)}
          />
        )}
      </div>
    );

  const { resultado } = s;
  const conta = lista && !resultado && lista.total > 0 ? contaSabe(lista, s.filtros) : null;
  return (
    <div className="pagina">
      <div className="sb-miolo">
        <h1>{NOME_SABE}</h1>
        <AbasSabe qual="lembrancas" />
        <p className="sb-lide">{LIDE_SABE}</p>
        <Procurar valor={s.busca} aoMudar={s.procurar} />
        <Filtros filtros={s.filtros} opcoes={s.opcoes} semNumeros={!!s.busca.trim()} aoFiltrar={s.filtrar}>
          {!s.selecionando && s.linhas.length > 0 && (
            <button type="button" className="lb-btn sec sb-varias" onClick={s.selecionar}>
              Selecionar várias
            </button>
          )}
        </Filtros>
        <Avisos api={api} s={s} agora={agora} />
        {s.falta && (
          <Caixa tom="bad">
            <strong>{`Esqueci ${s.falta.feitas}. ${s.falta.ids.length === 1 ? "Faltou 1." : `Faltaram ${s.falta.ids.length}.`}`}</strong>
            {" Elas continuam guardadas e marcadas na lista."}
            <div className="sb-caixa-pe">
              <button
                className="lb-btn sec"
                type="button"
                onClick={() =>
                  s.falta && s.esquecer({ escolha: { ids: s.falta.ids }, da: s.falta.da }, false).catch(() => {})
                }
              >
                {s.falta.ids.length === 1 ? "Tentar com ela" : `Tentar com as ${s.falta.ids.length}`}
              </button>
            </div>
          </Caixa>
        )}
        {conta && (
          <p className="sb-conta">
            <strong>{conta.total}</strong> {conta.resto}
          </p>
        )}
        <Miolo
          {...comum}
          aoEsquecerBloco={(b) => perguntar({ blocos: [{ conversa: b.conversa.id, dia: b.dia }], filtro: s.filtros })}
        />
        {lista && !resultado && !s.busca.trim() && lista.vazias > 0 && !lista.proxima && (
          <Pe s={s} n={lista.vazias} agora={agora} aoEsquecer={setUma} aoEsquecerTodas={perguntar} />
        )}
        {s.selecionando && (
          <Selecionadas
            s={s}
            agora={agora}
            aoEsquecer={() =>
              perguntar(
                s.escolha,
                s.selecao.tudo && soDeUmaConversa(s.filtros)
                  ? daConversa(escolhaDoFiltro("de", s.filtros, s.opcoes, agora))
                  : undefined,
              )
            }
          />
        )}
      </div>
      <Barra s={s} />
      {uma && (
        <EsquecerUma
          api={api}
          l={uma}
          esquecer={(ids, c) => s.esquecer({ escolha: { ids } }, c)}
          aoFechar={() => setUma(null)}
        />
      )}
      {varias && <EsquecerVarias p={varias} esquecer={(c) => s.esquecer(varias, c)} aoFechar={() => setVarias(null)} />}
      {s.apagando && !varias && andamentoFechado !== s.apagando.andamento.id && (
        <Esquecendo a={s.apagando} aoFechar={() => setAndamentoFechado(s.apagando?.andamento.id ?? null)} />
      )}
    </div>
  );
}

function Barra({ s }: { s: Sabe }) {
  const { barra } = s;
  if (!barra) return null;
  return (
    <div className="av-barra" role="status">
      <span>{barra.texto}</span>
      <button type="button" onClick={barra.desfazer ?? s.fecharBarra}>
        {barra.desfazer ? "Desfazer" : "Fechar"}
      </button>
    </div>
  );
}

/** O que muda o que ela consegue mostrar agora: WhatsApp pausado e busca só pelas palavras. */
function Avisos({ api, s, agora }: { api: ApiAlice; s: Sabe; agora: Date }) {
  const zap = s.lista?.whatsapp;
  const desde = zap?.pausado_desde ? ` desde ${diaSabe(zap.pausado_desde, agora)}` : "";
  return (
    <>
      {zap?.pausado && (
        <Caixa tom="warn" icone="pause">
          {`A leitura do WhatsApp está pausada${desde}, então nada novo de lá entra aqui. `}
          <button
            type="button"
            className="lb-link"
            onClick={() =>
              api
                .pausarWhatsapp(false)
                .then(s.recarregar, () => s.mostrarBarra({ texto: "Não consegui retomar agora. Tente de novo." }))
            }
          >
            Retomar
          </button>
        </Caixa>
      )}
      {s.resultado?.so_palavras && (
        <Caixa tom="warn" icone="search">
          {SO_AS_MESMAS_PALAVRAS}
          {ponte() && (
            <>
              {" "}
              <a className="lb-link" href="#/computador/ajustes/memoria">
                Ver em Ajustes
              </a>
            </>
          )}
        </Caixa>
      )}
    </>
  );
}

type PropsMiolo = Omit<Parameters<typeof LinhaLembranca>[0], "l" | "solta" | "termo"> & {
  aoEsquecerBloco: (b: BlocoZap) => void;
};

function Miolo(p: PropsMiolo) {
  const { s, agora } = p;
  const { lista, resultado } = s;
  const q = s.busca.trim();
  if (s.naoAbriu && !lista)
    return (
      <div className="sb-erro">
        <Caixa tom="bad">
          <strong>Não consegui abrir a lista.</strong> Nada se perdeu: tudo continua guardado neste computador.
        </Caixa>
        <button className="lb-btn" type="button" onClick={s.recarregar}>
          Tentar de novo
        </button>
      </div>
    );
  if (q && s.buscaFalhou)
    return (
      <div className="sb-erro">
        <Caixa tom="bad">
          <strong>Não consegui procurar agora.</strong> Nada se perdeu: tudo continua guardado neste computador.
        </Caixa>
        <button className="lb-btn" type="button" onClick={s.recarregar}>
          Tentar de novo
        </button>
      </div>
    );
  if (!lista || (q && !resultado)) return <Esqueleto />;
  if (q && resultado) {
    const n = resultado.itens.length;
    if (!n)
      return (
        <section className="sb-nada">
          <h2>{naoAchei(resultado.de, s.filtros, s.opcoes, agora)}</h2>
          <p>Pode ser que você ainda não tenha me contado, ou que esteja em outro lugar.</p>
          <div className="sb-botoes">
            {s.comFiltro && (
              <button className="lb-btn" type="button" onClick={() => s.filtrar(SEM_FILTROS)}>
                Procurar em tudo
              </button>
            )}
            <button className="lb-btn texto" type="button" onClick={() => s.procurar("")}>
              Limpar a busca
            </button>
          </div>
        </section>
      );
    return (
      <section className="sb-grupo" aria-busy={s.procurandoAgora || undefined}>
        <header>
          <h2>{n === 1 ? "1 resultado" : `${n} resultados`}</h2>
          <span>Os mais parecidos primeiro</span>
        </header>
        <ul>
          {resultado.itens.map((l) => (
            <LinhaLembranca key={l.id} {...p} l={l} solta termo={resultado.de} />
          ))}
        </ul>
        {resultado.cortou ? (
          <p className="sb-pe">{RESULTADOS_NO_FIM}</p>
        ) : (
          !resultado.so_palavras && <p className="sb-pe">{PROCURO_PELO_SENTIDO}</p>
        )}
      </section>
    );
  }
  if (!lista.linhas.length)
    return (
      <section className="sb-nada">
        <h2>{nadaNoFiltro(s.filtros, s.opcoes, agora)}</h2>
        <div className="sb-botoes">
          <button className="lb-btn sec" type="button" onClick={() => s.filtrar(SEM_FILTROS)}>
            Limpar filtros
          </button>
        </div>
      </section>
    );
  return (
    <>
      {agruparSabe<LinhaSabe>(lista.linhas, agora).map((g) => (
        <section key={g.nome} className="sb-grupo">
          <header>
            <h2>{g.nome}</h2>
          </header>
          <ul>
            {g.linhas.map((x) =>
              x.tipo === "whatsapp" ? (
                <LinhaZap key={`${x.conversa.id}|${x.dia}`} {...p} b={x} />
              ) : (
                <LinhaLembranca key={x.id} {...p} l={x} />
              ),
            )}
          </ul>
        </section>
      ))}
      {lista.proxima && (
        <div className="sb-mais">
          <button className="lb-btn sec" type="button" disabled={s.mais === "indo"} onClick={s.maisAntigas}>
            Mostrar mais antigas
          </button>
          {s.mais === "falhou" && <span role="alert">Não consegui buscar as mais antigas agora. Tente de novo.</span>}
        </div>
      )}
    </>
  );
}

function Esqueleto() {
  return (
    <ul className="sb-ossos" aria-busy="true" aria-label="Abrindo">
      {[
        [72, 34],
        [58, 28],
        [80, 40],
      ].map(([a, b]) => (
        <li key={a}>
          <i style={{ width: `${a}%` }} />
          <i style={{ width: `${b}%` }} />
        </li>
      ))}
    </ul>
  );
}

/** As que não contam nada: fora da lista, com "Mostrar essas N" para conferir e esquecer. */
function Pe({
  s,
  n,
  agora,
  aoEsquecer,
  aoEsquecerTodas,
}: {
  s: Sabe;
  n: number;
  agora: Date;
  aoEsquecer: (l: LembrancaSabe) => void;
  aoEsquecerTodas: (e: EscolhaSabe) => void;
}) {
  const [falhou, setFalhou] = useState(false);
  return (
    <>
      <p className="sb-pe">
        {`${FORA_DA_LISTA()} `}
        {!s.vazias && (
          <button
            type="button"
            className="lb-link menor"
            onClick={() => {
              setFalhou(false);
              s.mostrarVazias().catch(() => setFalhou(true));
            }}
          >
            {n === 1 ? "Mostrar essa" : `Mostrar essas ${n.toLocaleString("pt-BR")}`}
          </button>
        )}
        {falhou && <span role="alert"> Não consegui mostrar agora. Tente de novo.</span>}
      </p>
      {s.vazias && (
        <>
          <ul className="sb-vazias">
            {s.vazias.map((l) => (
              <li key={l.id} className="sb-linha">
                <div className="sb-cab">
                  <div className="sb-corpo">
                    <span className="sb-texto">{textoSabe(l.texto)}</span>
                    <span className="sb-meta">
                      <DeOnde l={l} hora={quandoVazia(l, agora)} />
                    </span>
                  </div>
                  <button className="lb-btn texto perigo" type="button" onClick={() => aoEsquecer(l)}>
                    Esquecer
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="sb-botoes">
            {n > 1 && (
              <button
                className="lb-btn texto perigo"
                type="button"
                onClick={() => aoEsquecerTodas({ vazias: true, filtro: s.filtros })}
              >
                {`Esquecer as ${n.toLocaleString("pt-BR")}`}
              </button>
            )}
            <button className="lb-btn texto" type="button" onClick={s.esconderVazias}>
              Esconder
            </button>
          </div>
        </>
      )}
    </>
  );
}
const quandoVazia = (l: LembrancaSabe, agora: Date) =>
  `${diaSabe(l.em, agora)}, ${new Date(l.em).getHours()}:${String(new Date(l.em).getMinutes()).padStart(2, "0")}`;

function Selecionadas({ s, agora, aoEsquecer }: { s: Sabe; agora: Date; aoEsquecer: () => void }) {
  const total = s.resultado ? s.resultado.itens.length : (s.lista?.total ?? 0);
  const ofereceTodas = s.marcadas > 0 && !s.selecao.tudo && s.marcadas < total && (s.comFiltro || !!s.resultado);
  return (
    // biome-ignore lint/a11y/useSemanticElements: barra que acompanha a lista, e não uma seção do texto
    <div role="region" aria-label="Selecionadas" className="sb-barra">
      <strong aria-live="polite">
        {s.marcadas === 0
          ? "Marque o que eu devo esquecer"
          : s.marcadas === 1
            ? "1 selecionada"
            : `${s.marcadas.toLocaleString("pt-BR")} selecionadas`}
      </strong>
      {ofereceTodas && (
        <button type="button" className="todas" onClick={s.marcarTudo}>
          {ofertaDeTodas(s.resultado ? SEM_FILTROS : s.filtros, s.opcoes, total, agora)}
        </button>
      )}
      <span>
        <button type="button" className="cancelar" onClick={s.sairDaSelecao}>
          Cancelar
        </button>
        <button type="button" className="btn perigo" disabled={!s.marcadas} onClick={aoEsquecer}>
          Esquecer
        </button>
      </span>
    </div>
  );
}

function Vazio({ api, aoCriarConversa }: { api: ApiAlice; aoCriarConversa: () => void }) {
  const [temZap, setTemZap] = useState(false);
  const [abrindo, setAbrindo] = useState(false);
  const [falhou, setFalhou] = useState(false);
  // O arquivo é escolhido e conferido numa conversa nova, no cartão de "O que eu entendi".
  async function trazer() {
    setAbrindo(true);
    setFalhou(false);
    try {
      const cartao = await api.trazerDeOutroAssistente();
      aoCriarConversa();
      location.hash = hashDaConversa(cartao.conversa_id);
    } catch {
      setFalhou(true);
      setAbrindo(false);
    }
  }
  useEffect(() => {
    api.whatsapp().then(
      (w) => setTemZap(w.configurado),
      () => {},
    );
  }, [api]);
  return (
    <section className="sb-comeco">
      <h2>Ainda não sei nada sobre você</h2>
      <p>Tudo o que eu guardar aparece aqui, com de onde veio. Você pode corrigir ou me pedir para esquecer.</p>
      <ul>
        <li>
          <Ic n="chat" t={24} />
          <span>
            <strong>Conversar comigo</strong>
            Conte uma coisa do seu dia. Guardo e uso quando for útil.
          </span>
          <a className="lb-btn sec" href="#/">
            Nova conversa
          </a>
        </li>
        <li>
          <Ic n="zap" t={24} />
          <span>
            <strong>Ligar conversas do WhatsApp</strong>
            Você escolhe quais eu posso ler. As outras ficam de fora.
          </span>
          <a className="lb-btn sec" href={temZap ? "#/whatsapp/conversas" : "#/conectores"}>
            Escolher conversas
          </a>
        </li>
        <li>
          <Ic n="arquivo" t={24} />
          <span>
            <strong>Trazer o que outro assistente sabe</strong>
            Leio o arquivo que ele exporta e você confere antes de eu guardar.
            {falhou && (
              <span className="lb-nao-entendi" role="alert">
                <Ic n="alert" t={16} e="2" />
                <span>Não consegui abrir agora. Tente de novo.</span>
              </span>
            )}
          </span>
          <button type="button" className="lb-btn sec" disabled={abrindo} onClick={trazer}>
            Trazer o arquivo
          </button>
        </li>
      </ul>
    </section>
  );
}
