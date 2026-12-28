import { useCallback, useEffect, useRef, useState } from "react";
import { useLeitura } from "../../comum/useLeitura";
import type {
  ApiAlice,
  ChatDaFrente,
  Conversa,
  CorFrente,
  Demanda,
  DetalheFrente,
  Espera,
  Lembranca,
  Lembrete,
  Relatorio,
  Tarefa,
} from "../../nucleo";
import { asHora, capitalizar, dia, quandoNaFrase } from "../../nucleo";
import { avisarQueMudou, CampoTexto, hashDoLembrete, useEstiloLembretes } from "../lembretes/comum";
import {
  Arquivo,
  Balao,
  CabSecao,
  Cerebro,
  Chave,
  cap,
  DialogoFrente,
  Documento,
  dataCurta,
  Elo,
  Enviar,
  Grupo,
  Inicial,
  Marcado,
  mensagem,
  Pausa,
  plural,
  quando,
  quandoAs,
  quandoCurto,
  quandoH,
  Relogio,
  Sino,
  useEstiloFrentes,
  Whatsapp,
} from "./comum";

type Props = { api: ApiAlice; id: string; anunciar: (t: string) => void };

type Situacao = "ativa" | "pausada" | "finalizada";
type Dialogo =
  | { tipo: "editar" }
  | { tipo: "chat" }
  | { tipo: "agendar"; soLembrar: boolean }
  | { tipo: "memoria" }
  | { tipo: "proposta"; demanda: Demanda }
  | null;

const CORES: { cor: CorFrente; nome: string }[] = [
  { cor: "laranja", nome: "Laranja" },
  { cor: "verde", nome: "Verde" },
  { cor: "indigo", nome: "Lilás" },
  { cor: "azul", nome: "Azul" },
  { cor: "rosa", nome: "Rosa" },
];

/** Prazos do "Deixar uma demanda": sem prazo, hoje, ou até uma data (quatro dias à frente, como no design). */
function prazos(agora = new Date()): { valor: string; rotulo: string }[] {
  const ate = new Date(agora);
  ate.setDate(ate.getDate() + 4);
  const d = dataCurta(ate.toISOString(), agora);
  return [
    { valor: "sem", rotulo: "Sem prazo" },
    { valor: "hoje", rotulo: "Hoje" },
    { valor: `até ${d}`, rotulo: `Até ${d}` },
  ];
}

/** Dentro de uma frente (#/frentes/<id>). */
export function TelaFrente({ api, id, anunciar }: Props) {
  useEstiloFrentes();
  const [det, setDet] = useState<DetalheFrente | { erro: string } | null>(null);
  // "Desde a sua última visita" vem do primeiro GET; recarregar depois de uma ação não apaga a lista.
  const [desde, setDesde] = useState<DetalheFrente["desde_visita"] | null>(null);
  const [escolheuFinalizar, setEscolheuFinalizar] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [concluidas, setConcluidas] = useState<Demanda[] | null>(null);
  const [dialogo, setDialogo] = useState<Dialogo>(null);

  useEffect(() => {
    let viva = true;
    api.frente(id).then(
      (d) => {
        if (!viva) return;
        setDet(d);
        setDesde(d.desde_visita);
        // a visita só conta depois que ele viu o que mudou
        api.visitarFrente(id).catch(() => {});
      },
      (e) => viva && setDet({ erro: mensagem(e) }),
    );
    return () => {
      viva = false;
    };
  }, [api, id]);

  const recarregar = useCallback(async () => {
    try {
      setDet(await api.frente(id));
    } catch (e) {
      setAviso(`Não consegui atualizar a frente: ${mensagem(e)}`);
    }
  }, [api, id]);

  /** Roda uma ação, recarrega e anuncia; o erro aparece no aviso. */
  async function agir(acao: () => Promise<unknown>, feito: string, falha: string) {
    try {
      await acao();
      setAviso(null);
      await recarregar();
      anunciar(feito);
      return true;
    } catch (e) {
      setAviso(`${falha}: ${mensagem(e)}`);
      return false;
    }
  }

  if (!det)
    return (
      <div className="pagina">
        <div className="fr-miolo" />
      </div>
    );
  if ("erro" in det)
    return (
      <div className="pagina">
        <div className="fr-miolo">
          <Migalha />
          <p className="msg-form ruim fr-msg">{`Não consegui abrir a frente: ${det.erro}`}</p>
        </div>
      </div>
    );

  const f = det;
  const marcada: Situacao = escolheuFinalizar ? "finalizada" : f.status;

  async function mudar(s: Situacao) {
    if (s === "finalizada") {
      if (f.status !== "finalizada") {
        setEscolheuFinalizar(true);
        anunciar("Antes de finalizar, a Alice escreve um relatório final para você revisar.");
      }
      return;
    }
    setEscolheuFinalizar(false);
    if (s === f.status) return;
    await agir(
      () => api.mudarSituacao(f.id, s),
      s === "pausada" ? "Frente pausada." : "Frente reativada.",
      s === "pausada" ? "Não consegui pausar" : "Não consegui reativar",
    );
  }

  const emAndamento = f.demandas.some((d) => d.status === "em_andamento");
  const relatoriosIds = new Set(f.relatorios.map((r) => r.id));
  const extras = (concluidas ?? []).filter((c) => !f.demandas.some((d) => d.id === c.id));

  return (
    <div className="pagina">
      <div className="fr-miolo">
        <Migalha nome={f.nome} />
        <div className="fr-frente-cab">
          <Inicial cor={f.cor} letra={f.inicial} tamanho={56} />
          <div className="fr-frente-nome">
            <h1>{f.nome}</h1>
            {f.para_que_serve && <p>{f.para_que_serve}</p>}
          </div>
          <div className="fr-frente-controles">
            <fieldset className="fr-situacao" aria-label="Situação da frente">
              <span className="fr-situacao-rotulo">Situação</span>
              <span className="fr-segmentos">
                {(["ativa", "pausada", "finalizada"] as const).map((s) => (
                  <button key={s} type="button" aria-pressed={marcada === s} onClick={() => mudar(s)}>
                    {cap(s)}
                  </button>
                ))}
              </span>
            </fieldset>
            <button className="fr-link" type="button" onClick={() => setDialogo({ tipo: "editar" })}>
              Editar
            </button>
          </div>
        </div>

        {aviso && (
          <p className="msg-form ruim fr-msg" role="status">
            {aviso}
          </p>
        )}

        {f.status === "pausada" && !escolheuFinalizar && (
          <div role="note" className="fr-aviso fr-aviso-pausa">
            <span className="fr-aviso-icone">
              <Pausa tamanho={20} />
            </span>
            <div>
              <strong>Frente pausada.</strong> {avisoDePausa(f.tarefas.length, emAndamento)}
            </div>
          </div>
        )}
        {escolheuFinalizar && (
          <div role="note" className="fr-aviso fr-aviso-final">
            <span className="fr-aviso-icone">
              <Arquivo />
            </span>
            <div>
              <strong>Antes de finalizar,</strong> a Alice escreve um relatório final desta frente para você revisar.{" "}
              <a href={`#/frentes/${encodeURIComponent(f.id)}/finalizar`}>Revisar o relatório final</a>
            </div>
          </div>
        )}
        {f.status === "finalizada" && !escolheuFinalizar && (
          <div role="note" className="fr-aviso fr-aviso-final">
            <span className="fr-aviso-icone">
              <Arquivo />
            </span>
            <div>
              <strong>
                {f.finalizada_em ? `Frente finalizada ${quando(f.finalizada_em)}.` : "Frente finalizada."}
              </strong>{" "}
              Nada dela foi apagado. Para usar de novo, marque Ativa.
              {f.relatorio_final_id && (
                <>
                  {" "}
                  <a href={`#/frentes/relatorios/${encodeURIComponent(f.relatorio_final_id)}`}>Ler o relatório final</a>
                </>
              )}
            </div>
          </div>
        )}

        <div className="fr-colunas">
          <div className="fr-col-principal">
            <ComoEsta f={f} desde={desde} />

            <section className="fr-deixar-secao" aria-labelledby="dem-t">
              {f.status === "ativa" ? (
                <DeixarDemanda api={api} frenteId={f.id} anunciar={anunciar} aoDeixar={recarregar} />
              ) : (
                <div className="fr-caixa fr-bloqueado">
                  <Pausa tamanho={20} />
                  <span id="dem-t">
                    {f.status === "pausada"
                      ? "Frente pausada: novas demandas ficam bloqueadas. Reative para deixar uma."
                      : "Frente finalizada: não recebe demandas novas. Reative para deixar uma."}
                  </span>
                </div>
              )}
            </section>

            <section className="fr-secao">
              <CabSecao titulo="Demandas" n={contarDemandas(f.demandas)}>
                {f.concluidas > 0 && concluidas === null && (
                  <button
                    className="fr-link-texto"
                    type="button"
                    onClick={async () => {
                      try {
                        setConcluidas(await api.demandasConcluidas(f.id));
                      } catch (e) {
                        setAviso(`Não consegui abrir as concluídas: ${mensagem(e)}`);
                      }
                    }}
                  >
                    {f.concluidas === 1 ? "Ver a concluída" : `Ver as ${f.concluidas} concluídas`}
                  </button>
                )}
              </CabSecao>
              {f.demandas.length === 0 && extras.length === 0 && <p className="fr-vazio">Nenhuma demanda em aberto.</p>}
              {[...f.demandas, ...extras].map((d) => (
                <ItemDemanda
                  key={d.id}
                  d={d}
                  relatorioAbaixo={!!d.relatorio_id && relatoriosIds.has(d.relatorio_id)}
                  aprovar={(opcao) =>
                    agir(
                      () => api.aprovarDemanda(d.id, opcao ? { opcao } : {}),
                      "Aprovada. A demanda entrou na fila.",
                      "Não consegui aprovar",
                    )
                  }
                  editar={() => setDialogo({ tipo: "proposta", demanda: d })}
                  recusar={() => agir(() => api.recusarDemanda(d.id), "Proposta recusada.", "Não consegui recusar")}
                  parar={() => agir(() => api.pararDemanda(d.id), "Demanda parada.", "Não consegui parar")}
                  responder={(op) =>
                    agir(() => api.responderDemanda(d.id, op), `Resposta enviada: ${op}.`, "Não consegui responder")
                  }
                />
              ))}
            </section>

            <Relatorios relatorios={f.relatorios} />
          </div>

          <div className="fr-col-lado">
            {f.esperam_voce.length > 0 && <Esperam itens={f.esperam_voce} />}
            <Chats chats={f.chats} aoLigar={() => setDialogo({ tipo: "chat" })} />
            {f.lembretes && (
              <Lembretes lembretes={f.lembretes} aoCriar={() => setDialogo({ tipo: "agendar", soLembrar: true })} />
            )}
            <Tarefas tarefas={f.tarefas} aoAgendar={() => setDialogo({ tipo: "agendar", soLembrar: false })} />
            <section className="fr-caixa fr-lado">
              <h2>Segredos liberados</h2>
              {f.segredos.length ? (
                <ul className="fr-lista-lado">
                  {f.segredos.map((s) => (
                    <li key={s}>
                      <span className="fr-lado-icone">
                        <Chave />
                      </span>
                      <div className="fr-lado-texto">
                        <span className="fr-lado-nome">{s}</span>
                        <div className="fr-lado-meta">Vale só para esta frente</div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="fr-lado-p">
                  Nenhum. Se uma demanda daqui precisar de um, o pedido vai para a fila e vale só para esta frente.
                </p>
              )}
            </section>
            <section className="fr-caixa fr-lado">
              <h2>Na memória</h2>
              <p className="fr-lado-p">
                {`${plural(f.memoria.lembrancas, "lembrança ligada", "lembranças ligadas")} a esta frente. `}
                {f.status === "finalizada"
                  ? "Com a frente finalizada, elas podem vir um pouco depois das ativas nas buscas."
                  : "Enquanto ela estiver ativa, pesam normalmente nas buscas."}
              </p>
              <div className="fr-lado-acao">
                <button className="fr-link fr-link-lado" type="button" onClick={() => setDialogo({ tipo: "memoria" })}>
                  <Cerebro />
                  Ver o que a Alice lembra
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>

      {dialogo?.tipo === "editar" && (
        <DialogoEditar
          f={f}
          aoFechar={() => setDialogo(null)}
          salvar={(e) => api.editarFrente(f.id, e).then(recarregar)}
          anunciar={anunciar}
        />
      )}
      {dialogo?.tipo === "proposta" && (
        <DialogoProposta
          d={dialogo.demanda}
          aoFechar={() => setDialogo(null)}
          aprovar={(texto) => api.aprovarDemanda(dialogo.demanda.id, { texto }).then(recarregar)}
          anunciar={anunciar}
        />
      )}
      {dialogo?.tipo === "chat" && (
        <DialogoChat
          api={api}
          ligados={f.chats}
          aoFechar={() => setDialogo(null)}
          ligar={async (cid) => {
            const r = await api.ligarChat(f.id, cid);
            await recarregar();
            return r;
          }}
          anunciar={anunciar}
        />
      )}
      {dialogo?.tipo === "agendar" && (
        <DialogoAgendar
          api={api}
          frente={f.nome}
          soLembrar={dialogo.soLembrar}
          comLembretes={!!f.lembretes}
          aoFechar={() => setDialogo(null)}
          lembrar={(l) => api.criarLembrete({ ...l, frente_id: f.id }).then(recarregar)}
          agendar={(t) => api.agendar(f.id, t).then(recarregar)}
          anunciar={anunciar}
        />
      )}
      {dialogo?.tipo === "memoria" && (
        <DialogoMemoria carregar={() => api.memoriaDaFrente(f.id)} aoFechar={() => setDialogo(null)} />
      )}
    </div>
  );
}

function Migalha({ nome }: { nome?: string }) {
  return (
    <nav aria-label="Caminho" className="fr-migalha">
      <a href="#/frentes">Frentes</a>
      {nome && (
        <>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{nome}</span>
        </>
      )}
    </nav>
  );
}

function avisoDePausa(tarefas: number, rodando: boolean): string {
  const t =
    tarefas === 0
      ? "Ela não recebe demandas novas até você reativar."
      : tarefas === 1
        ? "Ela não recebe demandas novas e a tarefa agendada fica parada até você reativar."
        : `Ela não recebe demandas novas e as ${tarefas} tarefas agendadas ficam paradas até você reativar.`;
  return rodando ? `${t} A demanda que está rodando termina e entrega o relatório.` : t;
}

/** "1 em aberto e 1 proposta", "2 em aberto", "1 proposta" ou "nada em aberto". */
function contarDemandas(ds: Demanda[]): string {
  const abertas = ds.filter((d) => ["na_fila", "em_andamento", "pergunta"].includes(d.status)).length;
  const propostas = ds.filter((d) => d.status === "proposta").length;
  const partes = [];
  if (abertas) partes.push(`${abertas} em aberto`);
  if (propostas) partes.push(plural(propostas, "proposta", "propostas"));
  return partes.length ? partes.join(" e ") : "nada em aberto";
}

// ---------------------------------------------------------------- Como está

function IconeFonte({ fonte }: { fonte: string }) {
  if (!fonte) return <Documento tamanho={18} />;
  if (/grupo/i.test(fonte)) return <Grupo />;
  if (/whatsapp/i.test(fonte)) return <Whatsapp />;
  return <Balao />;
}

function ComoEsta({ f, desde }: { f: DetalheFrente; desde: DetalheFrente["desde_visita"] | null }) {
  const eventos = desde?.eventos ?? [];
  return (
    <div className="fr-caixa fr-como-esta">
      <div className="fr-como-esta-cab">
        <h2>Como está</h2>
        <span>{`Atualizado ${quando(f.resumo_em ?? f.atualizada_em)}`}</span>
      </div>
      <p className="fr-resumo">
        {f.resumo ? <Marcado texto={f.resumo} /> : "A Alice ainda não escreveu o resumo desta frente."}
      </p>
      {desde && eventos.length > 0 && (
        <>
          <h3>{`Desde a sua última visita, ${quando(desde.desde)}`}</h3>
          <ul className="fr-eventos">
            {eventos.map((e) => (
              <li key={`${e.em}-${e.texto}`}>
                <span className="fr-evento-icone">
                  <IconeFonte fonte={e.fonte} />
                </span>
                <span>
                  {`${e.texto} `}
                  <span className="fr-nevoa">{e.fonte ? `${e.fonte}, ${quando(e.em)}` : cap(quando(e.em))}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="fr-rodape-caixa">
        A Alice reescreve este resumo quando algo muda nos chats ligados.
        {f.resumo.includes("[[") ? " Marcado veio da memória." : ""}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- Deixar uma demanda

function DeixarDemanda({
  api,
  frenteId,
  anunciar,
  aoDeixar,
}: {
  api: ApiAlice;
  frenteId: string;
  anunciar: (t: string) => void;
  aoDeixar: () => Promise<void>;
}) {
  const [texto, setTexto] = useState("");
  const [avisar, setAvisar] = useState(true);
  const opcoes = useRef(prazos()).current;
  const [prazo, setPrazo] = useState(opcoes[0].valor);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const caixa = useRef<HTMLTextAreaElement>(null);

  async function deixar() {
    if (!texto.trim()) {
      setErro("Diga o que a Alice deve fazer.");
      caixa.current?.focus();
      return;
    }
    setOcupado(true);
    try {
      await api.deixarDemanda(frenteId, { texto: texto.trim(), prazo, avisar });
      setTexto("");
      setErro(null);
      await aoDeixar();
      anunciar(avisar ? "Demanda deixada com a Alice. Ela avisa quando terminar." : "Demanda deixada com a Alice.");
    } catch (e) {
      setErro(`Não consegui deixar a demanda: ${mensagem(e)}`);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form
      className="fr-caixa fr-deixar"
      onSubmit={(e) => {
        e.preventDefault();
        deixar();
      }}
    >
      <label id="dem-t" htmlFor="dem">
        Deixar uma demanda
      </label>
      <textarea
        ref={caixa}
        id="dem"
        rows={3}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="O que a Alice deve fazer nesta frente? Ela trabalha sozinha e deixa um relatório aqui."
      />
      <div className="fr-deixar-linha">
        <label className="fr-marcar">
          <input type="checkbox" checked={avisar} onChange={(e) => setAvisar(e.target.checked)} />
          Me avisar quando terminar
        </label>
        <label className="fr-prazo">
          Prazo{" "}
          <select value={prazo} onChange={(e) => setPrazo(e.target.value)}>
            {opcoes.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </select>
        </label>
        <span className="fr-deixar-enviar">
          <button className="fr-btn" type="submit" disabled={ocupado}>
            <Enviar />
            Deixar com a Alice
          </button>
        </span>
      </div>
      {erro && (
        <p className="msg-form ruim" role="status">
          {erro}
        </p>
      )}
      <p className="fr-rodape-caixa">
        Ela pode ler, pesquisar e preparar. Tudo que fala ou gasta em seu nome passa pela fila de aprovação.
      </p>
    </form>
  );
}

// ---------------------------------------------------------------- Demandas

const STATUS: Record<Demanda["status"], { rotulo: string; classe: string }> = {
  proposta: { rotulo: "Proposta da Alice", classe: "proposta" },
  pergunta: { rotulo: "Pergunta para você", classe: "proposta" },
  em_andamento: { rotulo: "Em andamento", classe: "andamento" },
  na_fila: { rotulo: "Na fila", classe: "fila" },
  concluida: { rotulo: "Concluída", classe: "concluida" },
  parada: { rotulo: "Parada", classe: "fila" },
  recusada: { rotulo: "Recusada", classe: "fila" },
};

function ItemDemanda({
  d,
  relatorioAbaixo,
  aprovar,
  editar,
  recusar,
  parar,
  responder,
}: {
  d: Demanda;
  relatorioAbaixo: boolean;
  aprovar: (opcao?: string) => void;
  editar: () => void;
  recusar: () => void;
  parar: () => void;
  responder: (opcao: string) => void;
}) {
  const st = STATUS[d.status];
  const [titulo] = d.texto.split("\n");
  return (
    <article id={`dem-${d.id}`} tabIndex={-1} className={`fr-demanda${d.status === "concluida" ? " destaque" : ""}`}>
      <div className="fr-demanda-cab">
        <h3>{titulo}</h3>
        <span className={`fr-estado fr-estado-${st.classe}`}>
          <span className="fr-ponto" aria-hidden="true" />
          {st.rotulo}
        </span>
      </div>
      {d.status === "proposta" && (
        <>
          <p className="fr-demanda-p">{`Proposta da Alice ${quandoAs(d.criada_em)}:`}</p>
          <div className="fr-proposta">
            {d.motivo && <p className="fr-proposta-texto">{d.motivo}</p>}
            <div className="fr-botoes">
              {d.opcoes.length ? (
                d.opcoes.map((o) => (
                  <button key={o.id} className="fr-btn sec" type="button" onClick={() => aprovar(o.id)}>
                    {o.rotulo}
                  </button>
                ))
              ) : (
                <button className="fr-btn sec" type="button" onClick={() => aprovar()}>
                  Aprovar
                </button>
              )}
              <button className="fr-btn texto" type="button" onClick={editar}>
                Editar
              </button>
              <button className="fr-btn texto perigo" type="button" onClick={recusar}>
                Recusar
              </button>
            </div>
            <p className="fr-proposta-nota">Nada começa sem o seu sim.</p>
          </div>
        </>
      )}
      {d.status === "pergunta" && d.pergunta && (
        <div className="fr-proposta">
          <p className="fr-proposta-texto">{d.pergunta.texto}</p>
          <div className="fr-botoes">
            {d.pergunta.opcoes.map((o) => (
              <button key={o} className="fr-btn sec" type="button" onClick={() => responder(o)}>
                {o}
              </button>
            ))}
          </div>
          <p className="fr-proposta-nota">A demanda continua quando você responder.</p>
        </div>
      )}
      {(d.status === "em_andamento" || d.status === "na_fila") && (
        <>
          <p className="fr-demanda-p">
            {d.status === "em_andamento"
              ? d.progresso || (d.iniciada_em ? `Começou ${quandoAs(d.iniciada_em)}.` : "Começou agora.")
              : `Esperando a vez. Pedida ${quandoAs(d.criada_em)}.`}
          </p>
          <div className="fr-andamento">
            {d.status === "em_andamento" && (
              <div role="progressbar" aria-label="Em andamento" className="fr-barra">
                <div />
              </div>
            )}
            <button className="fr-link fr-14 perigo" type="button" onClick={parar}>
              Parar
            </button>
          </div>
        </>
      )}
      {d.status === "concluida" && (
        <p className="fr-demanda-p">
          {d.concluida_em ? `Concluída ${quandoH(d.concluida_em)}.` : "Concluída."}
          {d.relatorio_id &&
            (relatorioAbaixo ? (
              " O relatório está logo abaixo."
            ) : (
              <>
                {" "}
                <a className="fr-link-inline" href={`#/frentes/relatorios/${encodeURIComponent(d.relatorio_id)}`}>
                  Ler o relatório
                </a>
              </>
            ))}
        </p>
      )}
    </article>
  );
}

// ---------------------------------------------------------------- Relatórios

function Relatorios({ relatorios }: { relatorios: Relatorio[] }) {
  if (!relatorios.length) return null;
  const [primeiro, ...resto] = relatorios;
  const c = primeiro.conteudo;
  const fiz = c.o_que_fiz ?? c.aconteceu;
  const falta = c.o_que_falta ?? c.aberto;
  const link = (r: Relatorio) => `#/frentes/relatorios/${encodeURIComponent(r.id)}`;
  return (
    <section className="fr-secao">
      <CabSecao titulo="Relatórios de execução" n={relatorios.length} />
      <article className={`fr-rel-destaque${primeiro.novo ? " novo" : ""}`}>
        <div className="fr-rel-quando">
          {cap(quandoH(primeiro.criado_em))}
          {primeiro.novo && <span className="fr-novo">Novo</span>}
        </div>
        <h3>{primeiro.titulo}</h3>
        {fiz && (
          <p className="fr-rel-fiz">
            <strong>{c.o_que_fiz ? "O que fiz:" : "O que aconteceu:"}</strong> <Marcado texto={fiz} />
          </p>
        )}
        <p className="fr-rel-falta">
          {falta && (
            <>
              <strong>{c.o_que_falta ? "O que falta com você:" : "Ficou em aberto:"}</strong> <Marcado
                texto={falta}
              />{" "}
            </>
          )}
          <a href={link(primeiro)}>Ler o relatório</a>
        </p>
      </article>
      {resto.length > 0 && (
        <ul className="fr-rel-lista">
          {resto.map((r) => (
            <li key={r.id}>
              <span className="fr-nevoa">
                <Documento tamanho={20} espessura="1.8" />
              </span>
              <div className="fr-rel-lista-texto">
                <a href={link(r)}>{r.titulo}</a>{" "}
                <div className="fr-lado-meta">
                  {r.tipo === "tarefa"
                    ? r.tarefa_quando
                      ? `Tarefa agendada, ${r.tarefa_quando}`
                      : "Tarefa agendada"
                    : r.tipo === "final"
                      ? "Relatório final"
                      : "Demanda sua"}
                </div>
              </div>
              <span className="fr-quando">{quandoCurto(r.criado_em)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- coluna da direita

function focarDemanda(ref: string) {
  const el = document.getElementById(`dem-${ref}`);
  el?.focus();
  el?.scrollIntoView?.({ block: "center" });
}

function Esperam({ itens }: { itens: Espera[] }) {
  return (
    <section className="fr-caixa fr-lado">
      <h2>{`Esperam você · ${itens.length}`}</h2>
      <ul className="fr-lista-lado">
        {itens.map((e) => (
          <li key={`${e.tipo}-${e.ref}`}>
            <span className="fr-lado-icone">
              {e.tipo === "relatorio" ? <Documento tamanho={18} /> : <Sino tamanho={18} />}
            </span>
            <div className="fr-lado-texto">
              {e.tipo === "relatorio" ? (
                <a className="fr-lado-nome" href={`#/frentes/relatorios/${encodeURIComponent(e.ref)}`}>
                  {e.titulo}
                </a>
              ) : (
                <button className="fr-lado-nome" type="button" onClick={() => focarDemanda(e.ref)}>
                  {`${e.tipo === "proposta" ? "Proposta de demanda" : "Pergunta"}: ${minuscula(e.titulo)}`}
                </button>
              )}
              <div className="fr-lado-meta">
                {e.tipo === "relatorio" ? "Relatório para ler" : "Na lista de demandas ao lado"}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const ORIGEM: Record<string, string> = {
  app: "Conversa com a Alice",
  whatsapp: "WhatsApp",
  "whatsapp-grupo": "Grupo do WhatsApp",
};

function Chats({ chats, aoLigar }: { chats: ChatDaFrente[]; aoLigar: () => void }) {
  return (
    <section className="fr-caixa fr-lado">
      <h2>{`Chats ligados · ${chats.length}`}</h2>
      {chats.length > 0 && (
        <ul className="fr-lista-lado">
          {chats.map((c) => (
            <li key={c.conversa_id}>
              <span className="fr-lado-icone">
                {c.origem === "whatsapp-grupo" ? <Grupo /> : c.origem === "whatsapp" ? <Whatsapp /> : <Balao />}
              </span>
              <div className="fr-lado-texto">
                {c.origem === "app" ? (
                  <a className="fr-lado-nome" href={`#/c/${encodeURIComponent(c.conversa_id)}`}>
                    {c.titulo || "Conversa"}
                  </a>
                ) : (
                  <span className="fr-lado-nome">{c.titulo}</span>
                )}
                <div className="fr-lado-meta">{`${ORIGEM[c.origem] ?? c.origem} · ${plural(c.trechos, "trecho", "trechos")}`}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="fr-lado-nota">Só os trechos ligados entram aqui. O resto de cada conversa fica onde está.</p>
      <div className="fr-lado-acao">
        <button className="fr-link fr-link-lado" type="button" onClick={aoLigar}>
          <Elo />
          Ligar outro chat
        </button>
      </div>
    </section>
  );
}

function Lembretes({ lembretes, aoCriar }: { lembretes: Lembrete[]; aoCriar: () => void }) {
  return (
    <section className="fr-caixa fr-lado">
      <h2>{`Avisos · ${lembretes.length}`}</h2>
      {lembretes.length > 0 && (
        <ul className="fr-lista-lado">
          {lembretes.map((l) => (
            <li key={l.id}>
              <span className="fr-lado-icone">
                <Sino tamanho={18} />
              </span>
              <div className="fr-lado-texto">
                <a className="fr-lado-nome" href={hashDoLembrete(l.id)}>
                  {l.titulo}
                </a>
                <div className="fr-lado-meta">
                  {l.repete_texto
                    ? `${l.repete_texto}, ${asHora(l.ocorrencia)}`
                    : capitalizar(quandoNaFrase(l.em, new Date()))}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="fr-lado-acao">
        <button className="fr-link fr-link-lado" type="button" onClick={aoCriar}>
          Novo lembrete nesta frente
        </button>
      </div>
    </section>
  );
}

function Tarefas({ tarefas, aoAgendar }: { tarefas: Tarefa[]; aoAgendar: () => void }) {
  return (
    <section className="fr-caixa fr-lado">
      <h2>{`Tarefas agendadas · ${tarefas.length}`}</h2>
      {tarefas.length > 0 && (
        <ul className="fr-lista-lado">
          {tarefas.map((t) => (
            <li key={t.id}>
              <span className="fr-lado-icone">
                <Relogio tamanho={18} />
              </span>
              <div className="fr-lado-texto">
                <span className="fr-lado-nome">{t.titulo}</span>
                <div className="fr-lado-meta">{t.quando}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="fr-lado-acao">
        <button className="fr-link fr-link-lado" type="button" onClick={aoAgendar}>
          Agendar nesta frente
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- diálogos (fora do design: mínimos)

function useEnvio(aoFazer: () => Promise<string>) {
  const [erro, setErro] = useState<string | null>(null);
  const enviar = async () => {
    try {
      await aoFazer();
      return true;
    } catch (e) {
      setErro(mensagem(e));
      return false;
    }
  };
  return { erro, setErro, enviar };
}

function DialogoEditar({
  f,
  aoFechar,
  salvar,
  anunciar,
}: {
  f: DetalheFrente;
  aoFechar: () => void;
  salvar: (e: { nome: string; para_que_serve: string; cor: CorFrente }) => Promise<unknown>;
  anunciar: (t: string) => void;
}) {
  const [nome, setNome] = useState(f.nome);
  const [para, setPara] = useState(f.para_que_serve);
  const [cor, setCor] = useState<CorFrente>(f.cor);
  const { erro, setErro, enviar } = useEnvio(async () => {
    await salvar({ nome: nome.trim(), para_que_serve: para.trim(), cor });
    anunciar("Frente salva.");
    return "";
  });
  return (
    <DialogoFrente
      titulo="Editar a frente"
      rotuloSim="Salvar"
      aoFechar={aoFechar}
      erro={erro}
      aoConfirmar={() => {
        if (!nome.trim()) {
          setErro("Dê um nome à frente.");
          return false;
        }
        return enviar();
      }}
    >
      <div className="campo dentro-dialogo">
        <label htmlFor="fr-nome">Nome</label>
        <input id="fr-nome" value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="off" />
      </div>
      <div className="campo dentro-dialogo">
        <label htmlFor="fr-para">Para que serve</label>
        <input id="fr-para" value={para} onChange={(e) => setPara(e.target.value)} autoComplete="off" />
      </div>
      <fieldset className="fr-cores dentro-dialogo">
        <legend>Cor</legend>
        {CORES.map((c) => (
          <label key={c.cor} className={`fr-cor-opcao fr-cor-${c.cor}`}>
            <input type="radio" name="fr-cor" checked={cor === c.cor} onChange={() => setCor(c.cor)} />
            <span>{c.nome}</span>
          </label>
        ))}
      </fieldset>
    </DialogoFrente>
  );
}

function DialogoProposta({
  d,
  aoFechar,
  aprovar,
  anunciar,
}: {
  d: Demanda;
  aoFechar: () => void;
  aprovar: (texto: string) => Promise<unknown>;
  anunciar: (t: string) => void;
}) {
  const [texto, setTexto] = useState(d.texto);
  const { erro, setErro, enviar } = useEnvio(async () => {
    await aprovar(texto.trim());
    anunciar("Aprovada com a sua mudança. A demanda entrou na fila.");
    return "";
  });
  return (
    <DialogoFrente
      titulo="Editar a proposta"
      rotuloSim="Aprovar assim"
      aoFechar={aoFechar}
      erro={erro}
      aoConfirmar={() => {
        if (!texto.trim()) {
          setErro("Diga o que a Alice deve fazer.");
          return false;
        }
        return enviar();
      }}
    >
      <p className="texto">Mude o pedido do jeito que quiser. Ele só começa quando você aprovar.</p>
      <div className="campo dentro-dialogo">
        <label htmlFor="fr-proposta">O que a Alice deve fazer</label>
        <textarea id="fr-proposta" rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} />
      </div>
    </DialogoFrente>
  );
}

function DialogoChat({
  api,
  ligados,
  aoFechar,
  ligar,
  anunciar,
}: {
  api: ApiAlice;
  ligados: ChatDaFrente[];
  aoFechar: () => void;
  ligar: (conversaId: string) => Promise<{ trechos: number }>;
  anunciar: (t: string) => void;
}) {
  const [conversas, setConversas] = useState<Conversa[] | null>(null);
  const [escolha, setEscolha] = useState("");
  const { erro, setErro, enviar } = useEnvio(async () => {
    const r = await ligar(escolha);
    anunciar(`Chat ligado: ${plural(r.trechos, "trecho", "trechos")}.`);
    return "";
  });
  useEffect(() => {
    api.conversas().then(
      (cs) => {
        const livres = cs.filter((c) => !ligados.some((l) => l.conversa_id === c.id));
        setConversas(livres);
        setEscolha(livres[0]?.id ?? "");
      },
      (e) => setErro(mensagem(e)),
    );
  }, [api, ligados, setErro]);
  return (
    <DialogoFrente
      titulo="Ligar outro chat"
      rotuloSim={conversas?.length ? "Ligar" : undefined}
      aoFechar={aoFechar}
      erro={erro}
      aoConfirmar={() => (escolha ? enviar() : false)}
    >
      <p className="texto">Só os trechos do chat que falam desta frente entram aqui. O resto fica onde está.</p>
      {conversas && conversas.length > 0 && (
        <div className="campo dentro-dialogo">
          <label htmlFor="fr-chat">Conversa</label>
          <select id="fr-chat" value={escolha} onChange={(e) => setEscolha(e.target.value)}>
            {conversas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.titulo || "Conversa"}
              </option>
            ))}
          </select>
        </div>
      )}
      {conversas && conversas.length === 0 && (
        <p className="texto">Todas as conversas com a Alice já estão ligadas a esta frente.</p>
      )}
    </DialogoFrente>
  );
}

/** Um diálogo só para os dois jeitos de agendar: só avisar na hora, ou a Alice trabalhar e deixar um relatório. */
function DialogoAgendar({
  api,
  frente,
  soLembrar,
  comLembretes,
  aoFechar,
  lembrar,
  agendar,
  anunciar,
}: {
  api: ApiAlice;
  frente: string;
  soLembrar: boolean;
  comLembretes: boolean;
  aoFechar: () => void;
  lembrar: (l: { titulo: string; quando: string }) => Promise<unknown>;
  agendar: (t: { titulo: string; quando: string }) => Promise<unknown>;
  anunciar: (t: string) => void;
}) {
  useEstiloLembretes();
  const [lembrete, setLembrete] = useState(soLembrar);
  const [titulo, setTitulo] = useState("");
  const [quandoTxt, setQuando] = useState("");
  const leitura = useLeitura(api, quandoTxt, comLembretes);
  const { erro, setErro, enviar } = useEnvio(async () => {
    const pedido = { titulo: titulo.trim(), quando: quandoTxt.trim() };
    await (lembrete ? lembrar(pedido) : agendar(pedido));
    anunciar(lembrete ? "Lembrete criado." : "Tarefa agendada.");
    avisarQueMudou();
    return "";
  });
  const tipo = (valor: boolean, nome: string, texto: string) => (
    <label>
      <input type="radio" name="fr-tipo" checked={lembrete === valor} onChange={() => setLembrete(valor)} />
      <span>
        <strong>{nome}</strong>
        <small>{texto}</small>
      </span>
    </label>
  );
  return (
    <DialogoFrente
      titulo={`Agendar em ${frente}`}
      rotuloSim={lembrete ? "Criar lembrete" : "Agendar tarefa"}
      aoFechar={aoFechar}
      erro={erro}
      aoConfirmar={() => {
        if (!titulo.trim() || !quandoTxt.trim()) {
          setErro(lembrete ? "Diga o que lembrar e quando." : "Diga o que fazer e quando.");
          return false;
        }
        return enviar();
      }}
    >
      {comLembretes && (
        <fieldset className="lb-tipos" aria-label="O que agendar">
          {tipo(true, "Só me lembrar", "Na hora, um aviso no PC e no celular.")}
          {tipo(
            false,
            "Fazer e me contar",
            "Na hora, a Alice lê o que precisar e deixa um relatório na frente. Não manda nem gasta nada.",
          )}
        </fieldset>
      )}
      <div className="lb-form">
        <CampoTexto
          rotulo={lembrete ? "O que lembrar" : "O que a Alice deve fazer"}
          valor={titulo}
          aoMudar={setTitulo}
          focar
        />
        <CampoTexto
          rotulo="Quando"
          valor={quandoTxt}
          aoMudar={setQuando}
          dica="Por exemplo: 23/12 às 20h, ou todo dia às 19h"
          leitura={leitura}
        />
      </div>
    </DialogoFrente>
  );
}

function DialogoMemoria({ carregar, aoFechar }: { carregar: () => Promise<Lembranca[]>; aoFechar: () => void }) {
  const [itens, setItens] = useState<Lembranca[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: carrega uma vez ao abrir
  useEffect(() => {
    carregar().then(setItens, (e) => setErro(mensagem(e)));
  }, []);
  return (
    <DialogoFrente titulo="O que a Alice lembra desta frente" rotuloNao="Fechar" aoFechar={aoFechar} erro={erro}>
      {itens && itens.length === 0 && <p className="texto">Nenhuma lembrança ligada ainda.</p>}
      {itens && itens.length > 0 && (
        <ul className="fr-memoria">
          {itens.map((l) => (
            <li key={l.episodio_id}>
              <p>{l.texto}</p>
              <span className="fr-lado-meta">{dia(l.ocorreu_em)}</span>
            </li>
          ))}
        </ul>
      )}
    </DialogoFrente>
  );
}
