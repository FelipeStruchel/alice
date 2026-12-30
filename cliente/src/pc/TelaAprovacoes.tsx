/** Aprovações no PC: pendentes, aprovadas e recusadas, e o rascunho aberto na conversa (design da etapa 5). */
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  type AbaAprovacoes,
  type Agrupar,
  type ApiAlice,
  type ArquivoDoPedido,
  agrupar,
  avisoAoEditar,
  comArtigo,
  comparar,
  type DetalhePedido,
  dadosConvite,
  dadosFerramenta,
  dadosNav,
  deEditado,
  detalheNoPedido,
  diaMes,
  FRASE_ARQUIVO_SUMIU,
  filtrar,
  filtroDeFrentes,
  hora,
  iconeDaFerramenta,
  type ListaAprovacoes,
  loginNoSite,
  metaDoPedido,
  negritos,
  nomesDasFrentes,
  ondeAprovou,
  origemDoPedido,
  type Pedido,
  paraEditar,
  pareceGolpe,
  pedacosDoCofre,
  quemConvida,
  rotuloDoPedido,
  rotuloNav,
  SEM_FRENTE,
  semMarcas,
  temDoCofre,
  trechoDaLembranca,
} from "../nucleo";
import { useArquivos } from "./arquivos/contexto";
import { Folhinha, useEstiloArquivos } from "./arquivos/pecas";
import { HistoricoConvite, PendenteConvite } from "./convite";
import { useConfirmar } from "./dialogo";
import { PedidoFerramenta } from "./ferramentas/PedidoFerramenta";
import { Resumo, useEstiloFerramentas } from "./ferramentas/pecas";
import { ComoVaiChegar, PedidoDeSegredo } from "./guardados/PedidoSegredo";
import { ChipDoCofre } from "./guardados/pecas";
import { Caixa, Etiqueta, Ic, Marcado, Origem, Selo, useEstiloAprovacoes } from "./pecas";
import { HistoricoNavegador, PendenteNavegador, useEstiloNavegador } from "./TelaNavegador";

type Props = { api: ApiAlice; anunciar: (t: string) => void; aoMudar: () => void };

const ICONE_TIPO = {
  mensagem: "chat",
  ferramenta: "cal",
  segredo: "lock",
  frente: "frentes",
  navegador: "globe",
  convite: "cal",
} as const;
const ABAS: { aba: AbaAprovacoes; rotulo: string; href: string }[] = [
  { aba: "pendentes", rotulo: "Pendentes", href: "#/aprovacoes" },
  { aba: "aprovadas", rotulo: "Aprovadas", href: "#/aprovacoes/aprovadas" },
  { aba: "recusadas", rotulo: "Recusadas", href: "#/aprovacoes/recusadas" },
];
const LIDE: Record<AbaAprovacoes, string> = {
  pendentes:
    "Tudo que a Alice quer fazer em seu nome espera aqui: mensagens, convites, ações de ferramenta, segredos e sugestões.",
  aprovadas: "O que você aprovou e o que aconteceu depois. Se algo não der certo, volta para cá com o motivo.",
  recusadas:
    "O que você recusou, as aprovações canceladas porque a conversa andou antes do envio, o que a Alice descartou e o que venceu sem resposta. Nada daqui foi enviado.",
};

const erroDe = (e: unknown) => (e as Error).message || "Algo deu errado. Tente de novo.";

/** Ações que todo pedido usa (com o diálogo de confirmação, o aviso para leitor de tela e a recarga). */
function useAcoes({ api, anunciar, aoMudar }: Props, recarregar: () => Promise<void>) {
  const confirmar = useConfirmar();
  const [erro, setErro] = useState<{ id: string; texto: string } | null>(null);

  const fazer = useCallback(
    async <R,>(p: Pedido, acao: () => Promise<R>, feito: string | ((r: R) => string)) => {
      try {
        const r = await acao();
        setErro(null);
        anunciar(typeof feito === "string" ? feito : feito(r));
      } catch (e) {
        setErro({ id: p.id, texto: erroDe(e) });
      }
      await recarregar();
      aoMudar();
    },
    [anunciar, aoMudar, recarregar],
  );

  const recusar = async (p: Pedido) => {
    const conv = dadosConvite(p);
    if (conv) {
      const motivo = await confirmar({
        titulo: `Recusar o convite para ${quemConvida(conv.pessoas)}?`,
        texto: `Ninguém recebe nada. O evento ${conv.titulo} continua na sua agenda, só para você. Se quiser tirar o evento também, apague no Google Agenda. O motivo ajuda a Alice a acertar da próxima vez e fica só neste PC.`,
        rotuloSim: "Recusar o convite",
        rotuloNao: "Manter na fila",
        campo: { rotulo: "Por que recusou? (se quiser)", texto: true, opcional: true },
      });
      if (motivo === false) return;
      await fazer(p, () => api.recusar(p.id, motivo), "Convite recusado. Ninguém recebeu nada.");
      return;
    }
    const motivo = await confirmar({
      titulo: p.tipo === "mensagem" ? `Recusar a mensagem para ${p.destino}?` : "Recusar este pedido?",
      trecho: p.tipo === "mensagem" ? semMarcas(p.texto) : undefined,
      texto:
        p.tipo === "ferramenta"
          ? "Nada muda. Dá para reabrir depois, em Recusadas."
          : "Nada é enviado. Dá para reabrir como rascunho depois, em Recusadas.",
      rotuloSim: "Recusar",
      rotuloNao: "Manter",
      campo: { rotulo: "Motivo (opcional, só para você)", texto: true, opcional: true },
    });
    if (motivo === false) return;
    await fazer(p, () => api.recusar(p.id, motivo), "Recusado.");
  };

  const outraVersao = async (p: Pedido) => {
    const pedido = await confirmar({
      titulo: "Pedir outra versão",
      texto: `Isto é uma conversa com a Alice, não vai para ${p.destino}.`,
      rotuloSim: "Pedir",
      rotuloNao: "Cancelar",
      perigo: false,
      campo: {
        rotulo: "O que mudar",
        texto: true,
        opcional: true,
        dica: "Ex.: mais curta, e pergunta se pode levar o Thor",
      },
    });
    if (pedido === false) return;
    anunciar("A Alice está escrevendo outra versão.");
    await fazer(
      p,
      () => api.outraVersao(p.id, pedido.trim() || "escreva de novo levando em conta o que chegou na conversa"),
      "Outra versão pronta.",
    );
  };

  const cancelarEnvio = async (p: Pedido) => {
    const sim = await confirmar({
      titulo: `Cancelar o envio para ${p.destino}?`,
      texto: "A mensagem não sai. Ela vai para Recusadas, e dá para reabrir como rascunho.",
      rotuloSim: "Cancelar o envio",
      rotuloNao: "Manter",
    });
    if (sim) await fazer(p, () => api.cancelarEnvio(p.id), "Envio cancelado.");
  };

  return { fazer, recusar, outraVersao, cancelarEnvio, erro, anunciar, recarregar };
}

export type Acoes = ReturnType<typeof useAcoes>;

// --- a lista ---------------------------------------------------------------------------------

export function TelaAprovacoes({ aba, ...props }: Props & { aba: AbaAprovacoes }) {
  useEstiloAprovacoes();
  useEstiloNavegador();
  useEstiloFerramentas();
  const { api } = props;
  // as permissões que nasceram agora: o cartão verde fica no lugar do pedido até ele sair da tela
  const [nascidas, setNascidas] = useState<{ p: Pedido; onde: number }[]>([]);
  const [lista, setLista] = useState<ListaAprovacoes | { erro: string } | null>(null);
  const [filtro, setFiltro] = useState("todas");
  const [por, setPor] = useState<Agrupar>(aba === "pendentes" ? "frente" : "data");
  const ocupado = useRef(false);

  const recarregar = useCallback(async () => {
    try {
      setLista(await api.aprovacoes(aba));
    } catch (e) {
      setLista({ erro: erroDe(e) });
    }
  }, [api, aba]);

  useEffect(() => {
    recarregar();
    // Rascunho novo chega sozinho: a lista se atualiza enquanto está aberta (sem mexer em quem está editando).
    const t = setInterval(() => {
      if (!ocupado.current && document.visibilityState === "visible") recarregar();
    }, 15000);
    return () => clearInterval(t);
  }, [recarregar]);

  const acoes = useAcoes(props, recarregar);
  const itens = [...(lista && "itens" in lista ? lista.itens : [])];
  if (aba === "pendentes")
    for (const n of nascidas) if (!itens.some((p) => p.id === n.p.id)) itens.splice(n.onde, 0, n.p);
  // só com ações de ferramenta sem frente, não há o que filtrar
  const comFiltro = itens.some((p) => p.frentes.length > 0 || p.tipo !== "ferramenta");
  const andando = itens.some((p) => p.tipo === "ferramenta" && p.estado === "aprovada");
  useEffect(() => {
    if (!andando) return;
    const t = setInterval(recarregar, 1500);
    return () => clearInterval(t);
  }, [andando, recarregar]);
  const linhas = filtroDeFrentes(itens);
  const atual = linhas.some((l) => l.chave === filtro) ? filtro : "todas";
  const grupos = agrupar(filtrar(itens, atual), por);

  return (
    <div className="pagina fe">
      <div className={`aprov-miolo${comFiltro ? "" : " sem-filtro"}`}>
        {comFiltro && (
          <nav className="filtro-frentes" aria-label="Filtrar por frente">
            {linhas.map((l) => (
              <button
                key={l.chave}
                type="button"
                aria-current={l.chave === atual ? "true" : undefined}
                onClick={() => setFiltro(l.chave)}
              >
                <span>{l.nome}</span>
                <span>{l.n}</span>
              </button>
            ))}
            <p>
              {aba === "pendentes" && lista && "itens" in lista
                ? `Resolvidas hoje: ${lista.resolvidas_hoje}`
                : "Mostrando os últimos 30 dias"}
            </p>
          </nav>
        )}
        <div className="aprov-col">
          <div>
            <h1>Aprovações</h1>
            <p className="lide-larga">{LIDE[aba]}</p>
          </div>
          <div className="aprov-barra">
            <nav className="abas-situacao" aria-label="Situação">
              {ABAS.map((a) => (
                <a key={a.aba} href={a.href} aria-current={a.aba === aba ? "page" : undefined}>
                  {a.rotulo}
                  {a.aba === "pendentes" && lista && "pendentes" in lista && lista.pendentes > 0 && (
                    <span className="conta">{lista.pendentes}</span>
                  )}
                </a>
              ))}
            </nav>
            <fieldset className="segmentado" aria-label="Agrupar por">
              <span>Agrupar por</span>
              <span className="opcoes">
                {(["frente", "tipo", "data"] as Agrupar[]).map((o) => (
                  <button key={o} type="button" aria-pressed={o === por} onClick={() => setPor(o)}>
                    {o === "frente" ? "Frente" : o === "tipo" ? "Tipo" : "Data"}
                  </button>
                ))}
              </span>
            </fieldset>
          </div>
          {lista && "erro" in lista && (
            <div className="erro vazio-fila" role="alert">
              <p>Não consegui abrir as aprovações: {lista.erro}</p>
            </div>
          )}
          {lista && "itens" in lista && !itens.length && <p className="vazio-fila">{VAZIO[aba]}</p>}
          {grupos.map((g) => (
            <section key={g.chave} className={`grupo-aprov${por === "data" ? " da-data" : ""}`} aria-label={g.titulo}>
              <div className="cab-grupo">
                <h2>{g.titulo}</h2>
                {por !== "data" && <span>{g.conta}</span>}
                {por === "frente" && g.chave !== SEM_FRENTE && (
                  <a className="abrir-frente" href={`#/frentes/${encodeURIComponent(g.chave)}`}>
                    Abrir frente
                  </a>
                )}
              </div>
              {g.itens.map((p) => (
                <PedidoPc
                  key={`${p.id}-${p.atualizado_em}`}
                  p={p}
                  api={api}
                  acoes={acoes}
                  aoEditar={(e) => {
                    ocupado.current = e;
                  }}
                  aoNascer={(novo) =>
                    setNascidas((l) => [...l, { p: novo, onde: itens.findIndex((x) => x.id === p.id) }])
                  }
                  aoDesfazerRegra={() => setNascidas((l) => l.filter((x) => x.p.id !== p.id))}
                />
              ))}
            </section>
          ))}
          {aba === "pendentes" && (!itens.length || itens.some((p) => p.tipo === "mensagem")) && (
            <p className="assinatura-nota">
              <Ic n="shield" t={20} />
              <span>
                Cada mensagem em seu nome sai com uma aprovação assinada por este PC, que vale 30 minutos. Sem ela, o
                WhatsApp não envia, nem se o modelo errar.
              </span>
            </p>
          )}
          {aba === "pendentes" && itens.some((p) => p.tipo === "convite") && (
            <p className="assinatura-nota">
              <Ic n="shield" t={20} />
              <span>
                Convidar alguém é falar em seu nome, por isso o convite espera aqui. A Alice cria eventos só seus
                sozinha, mas não tem como enviar convite sem o seu sim, aqui ou no celular.
              </span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

const VAZIO: Record<AbaAprovacoes, string> = {
  pendentes: "Nada esperando por você. Quando a Alice quiser fazer algo em seu nome, o pedido aparece aqui.",
  aprovadas: "Nada aprovado nos últimos 30 dias.",
  recusadas: "Nada recusado nos últimos 30 dias.",
};

// --- um pedido -------------------------------------------------------------------------------

type PropsPedido = {
  p: Pedido;
  api: ApiAlice;
  acoes: Acoes;
  aoEditar: (editando: boolean) => void;
  semVerConversa?: boolean;
  aoNascer?: (p: Pedido) => void;
  aoDesfazerRegra?: () => void;
};

function PedidoPc(props: PropsPedido) {
  const { p, acoes } = props;
  const erro = acoes.erro?.id === p.id ? acoes.erro.texto : null;
  const nav = dadosNav(p);
  const fer = dadosFerramenta(p);
  const daFerramenta = !!fer?.acao;
  return (
    <article className={`pedido${daFerramenta || p.tipo === "segredo" || loginNoSite(nav) ? " ferramenta" : ""}`}>
      <Etiqueta
        icone={
          daFerramenta
            ? iconeDaFerramenta(fer.icone)
            : nav
              ? nav.dominio_mudou || pareceGolpe(nav)
                ? "alert"
                : nav.pedido === "hand_off" && !loginNoSite(nav)
                  ? "login"
                  : "globe"
              : ICONE_TIPO[p.tipo]
        }
        rotulo={nav ? rotuloNav(nav) : rotuloDoPedido(p)}
        meta={metaDoPedido(p)}
      />
      {p.tipo === "convite" ? (
        p.aba === "pendentes" ? (
          <PendenteConvite p={p} api={props.api} fazer={acoes.fazer} recusar={acoes.recusar} />
        ) : (
          <HistoricoConvite p={p} />
        )
      ) : nav ? (
        p.aba === "pendentes" ? (
          <PendenteNavegador p={p} api={props.api} fazer={acoes.fazer} anunciar={acoes.anunciar} />
        ) : (
          <HistoricoNavegador p={p} api={props.api} />
        )
      ) : p.tipo === "segredo" && p.aba === "pendentes" ? (
        <PedidoDeSegredo p={p} api={props.api} acoes={acoes} />
      ) : daFerramenta && p.aba !== "recusadas" ? (
        <PedidoFerramenta
          p={p}
          api={props.api}
          acoes={acoes}
          aoEditar={props.aoEditar}
          aoNascer={props.aoNascer}
          aoDesfazerRegra={props.aoDesfazerRegra}
        />
      ) : p.aba === "pendentes" ? (
        <Pendente {...props} />
      ) : p.aba === "aprovadas" ? (
        <Aprovada {...props} />
      ) : (
        <Recusada {...props} />
      )}
      {erro && (
        <Caixa tom="bad">
          <strong>Não deu certo.</strong> {erro}
        </Caixa>
      )}
    </article>
  );
}

/** O texto dela, com o nome do que vem do cofre no lugar do valor. */
function ComChips({ texto }: { texto: string }) {
  if (!temDoCofre(texto)) return <Marcado texto={texto} />;
  return pedacosDoCofre(texto).map((x, i) =>
    // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
    x.cofre ? <ChipDoCofre key={i} texto={x.texto} /> : <Marcado key={i} texto={x.texto} />,
  );
}

function Recebida({ p }: { p: Pedido }) {
  if (!p.responde) return null;
  return (
    <div className="recebida">
      <div className="quem">
        Responde a {p.responde.nome} · {hora(p.responde.em)}
      </div>
      <div className="txt">{p.responde.texto}</div>
    </div>
  );
}

/** "Você pediu na conversa Vazamento na pia", com o nome de hoje e o caminho até ela. */
function DeOndeVeio({ p }: { p: Pedido }) {
  if (p.origem === "pedido" && p.conversa_origem && p.conversa_origem_titulo)
    return (
      <>
        {"Você pediu na conversa "}
        <a className="lb-link menor" href={`#/c/${encodeURIComponent(p.conversa_origem)}`}>
          {p.conversa_origem_titulo}
        </a>
      </>
    );
  return <>{origemDoPedido(p)}</>;
}

function DeMemoria({ p }: { p: Pedido }) {
  const l = p.lembrancas?.[0];
  if (!l || !p.texto.includes("[[")) return null;
  const fonte = l.fonte ? `${l.fonte.charAt(0).toLowerCase()}${l.fonte.slice(1)}` : "você contou";
  return (
    <p className="de-memoria">
      Marcado veio da memória: {fonte}, em {diaMes(l.ocorreu_em)}.
    </p>
  );
}

function Paragrafo({ p }: { p: Pedido }) {
  const resumo = typeof p.dados?.resumo === "string" ? p.dados.resumo : "";
  if (dadosFerramenta(p)?.acao)
    return (
      <p className="fe-resumo">
        <Resumo texto={resumo || p.texto} />
      </p>
    );
  if (p.tipo === "frente") {
    const nome = typeof p.dados?.nome === "string" ? p.dados.nome : p.texto;
    return (
      <p className="paragrafo">
        {resumo ? (
          <Negritos texto={resumo} />
        ) : (
          <>
            Criar a frente <strong>{nome}</strong>.
          </>
        )}
      </p>
    );
  }
  return (
    <p className="paragrafo">
      <Negritos texto={resumo || p.texto} />
    </p>
  );
}

function Negritos({ texto }: { texto: string }) {
  return negritos(texto).map((x, i) =>
    // biome-ignore lint/suspicious/noArrayIndexKey: pedaços fixos de um texto
    x.forte ? <strong key={i}>{x.texto}</strong> : <Fragment key={i}>{x.texto}</Fragment>,
  );
}

function Pendente({ p, api, acoes, aoEditar, semVerConversa }: PropsPedido) {
  const { abrir } = useArquivos();
  const [editando, setEditando] = useState(false);
  const original = semMarcas(p.texto);
  const [texto, setTexto] = useState(paraEditar(original));
  const editar = (e: boolean) => {
    setEditando(e);
    aoEditar(e);
    if (!e) setTexto(paraEditar(original));
  };

  if (p.tipo !== "mensagem") {
    const nome = typeof p.dados?.nome === "string" ? p.dados.nome : p.texto;
    return (
      <>
        {editando ? (
          <>
            <label htmlFor={`ed-${p.id}`} className="editando">
              <Ic n="pen" t={16} e="2" />
              {p.tipo === "frente" ? "Nome da frente" : "Você está editando"}
            </label>
            <input
              id={`ed-${p.id}`}
              className="editor-linha"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
            />
          </>
        ) : (
          <Paragrafo p={p} />
        )}
        <div className="acoes-pedido">
          {editando ? (
            <>
              <button
                type="button"
                className="btn"
                disabled={!texto.trim()}
                onClick={async () => {
                  const t = texto.trim();
                  editar(false);
                  await acoes.fazer(
                    p,
                    () => api.mudarPedido(p.id, p.tipo === "frente" ? { nome: t } : { texto: t }),
                    "Pedido editado.",
                  );
                }}
              >
                Salvar
              </button>
              <button type="button" className="btn sec" onClick={() => editar(false)}>
                Descartar a edição
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn" onClick={() => acoes.fazer(p, () => api.aprovar(p.id), "Feito.")}>
                {p.tipo === "frente" ? "Criar a frente" : "Aprovar"}
              </button>
              <button
                type="button"
                className="btn sec"
                onClick={() => {
                  setTexto(nome);
                  editar(true);
                }}
              >
                Editar
              </button>
              <button type="button" className="btn texto-perigo" onClick={() => acoes.recusar(p)}>
                Recusar
              </button>
            </>
          )}
        </div>
      </>
    );
  }

  const origem = origemDoPedido(p);
  const aprovar = (o: { texto?: string; mesmo_assim?: boolean } = {}) =>
    acoes.fazer(
      p,
      () => api.aprovar(p.id, p.arquivo ? { ...o, arquivo_visto: p.arquivo.sha256 } : o),
      `Mensagem para ${p.destino} aprovada.`,
    );
  const arq = p.arquivo;

  return (
    <>
      {/* Como no design: com a conversa andando, o aviso amarelo é o contexto e as linhas de origem saem. */}
      {origem && !p.desatualizado && (
        <Origem icone="info">
          <DeOndeVeio p={p} />
        </Origem>
      )}
      {p.trecho && p.frentes.length > 0 && !p.desatualizado && (
        <Origem icone="frentes">
          {`Este trecho da conversa entrou na frente ${nomesDasFrentes(p.frentes.map((f) => f.nome))}.`}
        </Origem>
      )}
      {p.desatualizado && !editando && (
        <Caixa>
          <strong>A conversa andou depois deste rascunho.</strong>{" "}
          {p.desatualizado.texto
            ? `${p.desatualizado.nome} escreveu às ${hora(p.desatualizado.em)}: “${p.desatualizado.texto}”`
            : `${p.desatualizado.nome} escreveu às ${hora(p.desatualizado.em)}.`}
        </Caixa>
      )}
      {p.nota && !p.desatualizado && <Origem>{p.nota}</Origem>}
      {!editando && <Recebida p={p} />}
      {editando ? (
        <>
          <label htmlFor={`ed-${p.id}`} className="editando">
            <Ic n="pen" t={16} e="2" />
            Você está editando
          </label>
          <textarea
            id={`ed-${p.id}`}
            rows={3}
            className="editor"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
          {avisoAoEditar(texto, original) && <p className="fe-nota">{avisoAoEditar(texto, original)}</p>}
          <details className="original">
            <summary>Ver o que a Alice tinha escrito</summary>
            <p>{paraEditar(semMarcas(p.texto_alice))}</p>
          </details>
          <div className="acoes-pedido">
            <button
              type="button"
              className="btn"
              disabled={!texto.trim()}
              onClick={() => {
                editar(false);
                aprovar({ texto: deEditado(texto.trim(), original), mesmo_assim: !!p.desatualizado });
              }}
            >
              Aprovar e enviar a sua versão
            </button>
            <button type="button" className="btn sec" onClick={() => editar(false)}>
              Descartar a edição
            </button>
          </div>
        </>
      ) : (
        <>
          <p className={`rascunho${p.desatualizado ? " apagado" : ""}`}>
            <ComChips texto={p.texto} />
          </p>
          {!p.desatualizado && <DeMemoria p={p} />}
          {temDoCofre(p.texto) && !p.desatualizado && <ComoVaiChegar p={p} api={api} />}
          {arq && <ArquivoNoPedido a={arq} />}
          {arq && !arq.existe && <Caixa>{FRASE_ARQUIVO_SUMIU}</Caixa>}
          {arq?.existe && arq.mudou && (
            <Caixa>
              <strong>{`Você mudou ${comArtigo(arq.tipo)} depois deste pedido.`}</strong> Se aprovar agora, vai a versão
              nova. Vale dar uma olhada antes.
            </Caixa>
          )}
          <div className="acoes-pedido">
            {arq && !arq.existe ? (
              <button type="button" className="btn" onClick={() => acoes.recusar(p)}>
                Recusar
              </button>
            ) : arq?.mudou && !p.desatualizado ? (
              <>
                <button type="button" className="btn" onClick={() => aprovar()}>
                  Aprovar com a versão nova
                </button>
                <button type="button" className="btn sec" onClick={() => abrir({ arquivo: arq.id })}>
                  {`Ver ${comArtigo(arq.tipo)}`}
                </button>
                <button type="button" className="btn texto-perigo" onClick={() => acoes.recusar(p)}>
                  Recusar
                </button>
              </>
            ) : p.desatualizado ? (
              <>
                <button type="button" className="btn" onClick={() => acoes.recusar(p)}>
                  Recusar
                </button>
                <button type="button" className="btn sec" onClick={() => acoes.outraVersao(p)}>
                  Pedir outra versão
                </button>
                <button type="button" className="btn texto" onClick={() => aprovar({ mesmo_assim: true })}>
                  Enviar mesmo assim
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn" onClick={() => aprovar()}>
                  Aprovar e enviar
                </button>
                <button type="button" className="btn sec" onClick={() => editar(true)}>
                  Editar
                </button>
                <button type="button" className="btn texto-perigo" onClick={() => acoes.recusar(p)}>
                  Recusar
                </button>
                {p.conversa_ext && !semVerConversa && (
                  <a className="link-forte fim" href={`#/aprovacoes/p/${encodeURIComponent(p.id)}`}>
                    Ver a conversa
                  </a>
                )}
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}

function ArquivoNoPedido({ a }: { a: ArquivoDoPedido }) {
  useEstiloArquivos();
  const { abrir } = useArquivos();
  return (
    <div className="aq-no-pedido">
      <Folhinha tipo={a.tipo} selo={a.selo} />
      <div>
        <strong>{a.nome}</strong>
        <span className={a.existe ? undefined : "aq-sumiu"}>{detalheNoPedido(a, new Date())}</span>
      </div>
      {a.existe && !a.mudou && (
        <button type="button" className="aq-link" onClick={() => abrir({ arquivo: a.id })}>
          Ver o arquivo
        </button>
      )}
    </div>
  );
}

function TextoComparado({ p }: { p: Pedido }) {
  if (!p.editado) return <>{semMarcas(p.texto)}</>;
  return (
    <>
      {comparar(semMarcas(p.texto_alice), semMarcas(p.texto)).map((t, i) =>
        t.tipo === "tirou" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: trechos na ordem do texto
          <del key={i} className="tirou">
            {t.texto}
          </del>
        ) : t.tipo === "pos" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: trechos na ordem do texto
          <ins key={i} className="pos">
            {t.texto}
          </ins>
        ) : (
          t.texto
        ),
      )}
    </>
  );
}

const ENTREGA = { enviada: "Enviada", entregue: "Entregue", lida: "Lida" } as const;

function Aprovada({ p, api, acoes }: PropsPedido) {
  if (p.tipo !== "mensagem") {
    return (
      <>
        <Paragrafo p={p} />
        {p.estado === "falhou" ? (
          <Caixa tom="bad">
            <strong>Não deu certo.</strong> {p.falha}
          </Caixa>
        ) : (
          <div className="meta-linha">
            <Selo tom="ok" icone="check">
              Feito
            </Selo>
            <span>{ondeAprovou(p)}</span>
          </div>
        )}
      </>
    );
  }
  if (p.estado === "falhou" || p.estado === "aprovada") {
    return (
      <>
        <p className="rascunho menor">{semMarcas(p.texto)}</p>
        {p.arquivo && <ArquivoNoPedido a={p.arquivo} />}
        {p.estado === "falhou" ? (
          <Caixa tom="bad">
            <strong>Não saiu.</strong> {primeiraMaiuscula(p.falha ?? "o envio falhou")} às {hora(p.atualizado_em)}.
            {p.expira_em && ` A sua aprovação ainda vale até ${hora(p.expira_em)}; depois disso a Alice pede de novo.`}{" "}
            Se a conversa andar antes de sair, a aprovação é cancelada e você é avisado.
          </Caixa>
        ) : (
          <div className="meta-linha">
            <Selo>Saindo</Selo>
            <span>{ondeAprovou(p)}</span>
          </div>
        )}
        <div className="acoes-pedido">
          {p.estado === "falhou" && (
            <button
              type="button"
              className="btn"
              onClick={() => acoes.fazer(p, () => api.tentarEnvio(p.id), "Enviada.")}
            >
              Tentar enviar agora
            </button>
          )}
          <button type="button" className="btn texto-perigo" onClick={() => acoes.cancelarEnvio(p)}>
            Cancelar o envio
          </button>
          <a className="link-forte" href="#/whatsapp">
            Ver o WhatsApp
          </a>
        </div>
      </>
    );
  }
  return (
    <>
      <p className="rascunho menor">
        <TextoComparado p={p} />
      </p>
      {p.arquivo && <ArquivoNoPedido a={{ ...p.arquivo, mudou: false }} />}
      <div className="meta-linha">
        <Selo tom="ok" icone="ticks">
          {ENTREGA[p.entrega ?? "enviada"]}
        </Selo>
        {p.editado && (
          <Selo tom="blue" icone="pen">
            Editada por você
          </Selo>
        )}
        <span>{ondeAprovou(p)}</span>
      </div>
    </>
  );
}

const primeiraMaiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Recusada({ p, api, acoes }: PropsPedido) {
  const reabrir = (
    <button
      type="button"
      className="btn sec"
      onClick={() => acoes.fazer(p, () => api.reabrir(p.id), "Reaberto como rascunho.")}
    >
      {p.tipo === "ferramenta" ? "Reabrir" : "Reabrir como rascunho"}
    </button>
  );
  if (p.tipo !== "mensagem") {
    return (
      <>
        <Paragrafo p={p} />
        {p.motivo && (
          <p className="nota-pedido tinta">
            <span className="rotulo">Seu motivo:</span> {p.motivo}
          </p>
        )}
        {p.tipo !== "segredo" && <div className="acoes-pedido">{reabrir}</div>}
      </>
    );
  }
  return (
    <>
      <p className="rascunho menor apagado">{semMarcas(p.texto)}</p>
      {p.arquivo && <ArquivoNoPedido a={{ ...p.arquivo, mudou: false }} />}
      {p.estado === "cancelada" ? (
        <>
          <Caixa>
            <strong>A conversa andou antes do envio.</strong>{" "}
            {p.aprovado_em
              ? `Você aprovou às ${hora(p.aprovado_em)} e, antes de a mensagem sair, `
              : "Antes de a mensagem sair, "}
            {p.desatualizado?.nome === "Você"
              ? "você respondeu direto pelo WhatsApp."
              : p.desatualizado?.texto
                ? `${p.desatualizado.nome} escreveu: “${p.desatualizado.texto}”.`
                : `${p.desatualizado?.nome ?? "a outra pessoa"} escreveu.`}{" "}
            A Alice cancelou a aprovação, não enviou nada e avisou você no celular.
          </Caixa>
          <div className="acoes-pedido">
            <button type="button" className="btn" onClick={() => acoes.outraVersao(p)}>
              Pedir outra versão
            </button>
            {reabrir}
          </div>
        </>
      ) : (
        <>
          {p.motivo && (
            <p className="nota-pedido tinta">
              <span className="rotulo">Seu motivo:</span> {p.motivo}
            </p>
          )}
          {p.nota && <p className="nota-pedido">{p.nota}</p>}
          {p.estado !== "descartada" && <div className="acoes-pedido">{reabrir}</div>}
        </>
      )}
    </>
  );
}

// --- o rascunho aberto na conversa ---------------------------------------------------------------

export function TelaProposta({ id, ...props }: Props & { id: string }) {
  useEstiloAprovacoes();
  const { api } = props;
  const [d, setD] = useState<DetalhePedido | { erro: string } | null>(null);
  const [outra, setOutra] = useState("");
  const recarregar = useCallback(async () => {
    try {
      setD(await api.pedido(id));
    } catch (e) {
      setD({ erro: erroDe(e) });
    }
  }, [api, id]);
  useEffect(() => {
    recarregar();
  }, [recarregar]);
  const acoes = useAcoes(props, recarregar);

  if (!d) return <div className="pagina" />;
  if ("erro" in d)
    return (
      <div className="pagina">
        <div className="conv-miolo">
          <a className="voltar-aprov" href="#/aprovacoes">
            <Ic n="back" t={20} e="2" />
            Aprovações
          </a>
          <div className="erro vazio-fila" role="alert">
            <p>Não consegui abrir este rascunho: {d.erro}</p>
          </div>
        </div>
      </div>
    );
  const { pedido: p, conversa: c, mensagens } = d;
  const nomesFrentes = c?.frentes.map((f) => f.nome) ?? [];
  let diaAtual = "";

  return (
    <div className="pagina">
      <div className="conv-miolo">
        <a className="voltar-aprov" href="#/aprovacoes">
          <Ic n="back" t={20} e="2" />
          Aprovações
        </a>
        <div className="cab-proposta">
          <h1>{p.destino}</h1>
          <span>WhatsApp{nomesFrentes.length ? ` · alimenta ${nomesDasFrentes(nomesFrentes)}` : ""}</span>
        </div>
        <div className="proposta-corpo">
          <div>
            <div className="espelho">
              <div className="topo">
                <span>Últimas mensagens</span>
                <span>
                  <Ic n="eye" t={16} />
                  Só leitura, espelho do seu WhatsApp
                </span>
              </div>
              {!mensagens.length && (
                <p className="vazio-espelho">
                  Esta conversa não vai para a memória, então a Alice não guarda as mensagens dela.
                </p>
              )}
              {mensagens.map((m) => {
                const g = rotuloDia(m.em);
                const chip = g !== diaAtual ? g : null;
                diaAtual = g;
                return (
                  <Fragment key={m.id}>
                    {chip && <div className="dia">{chip}</div>}
                    <div className={`bolha${m.de_mim ? " minha" : ""}`}>
                      {!m.de_mim && <div className="quem">{m.autor}</div>}
                      <div className="txt">{m.texto}</div>
                      <div className="hora">{m.de_mim ? `Você · ${hora(m.em)}` : hora(m.em)}</div>
                    </div>
                  </Fragment>
                );
              })}
              <div className="bolha-rascunho">
                <div className="rotulo">
                  <Ic n="pen" t={15} e="2" />
                  {p.estado === "enviada" ? "Rascunho da Alice · enviado" : "Rascunho da Alice · ainda não enviado"}
                </div>
                <p>
                  <ComChips texto={p.texto} />
                </p>
              </div>
              {p.aba === "pendentes" ? (
                <PropostaAcoes p={p} api={api} acoes={acoes} aoEditar={() => {}} />
              ) : (
                <p className="vazio-espelho">{metaDoPedido(p)}</p>
              )}
            </div>
            {p.aba === "pendentes" && (
              <form
                className="outra-versao"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!outra.trim()) return;
                  await acoes.fazer(p, () => api.outraVersao(p.id, outra.trim()), "Outra versão pronta.");
                  setOutra("");
                }}
              >
                <label htmlFor="outra">Peça outra versão</label>
                <div className="linha">
                  <input
                    id="outra"
                    type="text"
                    placeholder="Ex.: mais curta, e pergunta se pode levar o Thor"
                    value={outra}
                    maxLength={500}
                    onChange={(e) => setOutra(e.target.value)}
                  />
                  <button type="submit" className="btn sec">
                    Pedir
                  </button>
                </div>
                <span>Isto é uma conversa com a Alice, não vai para {p.destino}.</span>
              </form>
            )}
            {acoes.erro && (
              <div className="caixas">
                <Caixa tom="bad">
                  <strong>Não deu certo.</strong> {acoes.erro.texto}
                </Caixa>
              </div>
            )}
          </div>
          <aside className="lado-proposta" aria-label="Detalhes do rascunho">
            <section>
              <h2>Por que agora</h2>
              <p className="p">
                {p.origem === "pedido" ? (
                  <DeOndeVeio p={p} />
                ) : p.responde ? (
                  `${p.responde.nome} fez uma pergunta direta às ${hora(p.responde.em)} e você ainda não respondeu. A Alice só sugere resposta em conversa ligada com “Sugerir respostas” ativo.`
                ) : (
                  origemDoPedido(p)
                )}
              </p>
            </section>
            {!!p.lembrancas?.length && (
              <section>
                <h2>O que ela usou</h2>
                <ul>
                  {p.lembrancas.map((l) => {
                    // Como no design: o trecho marcado no rascunho, com de onde veio e quando; sem trecho
                    // marcado, a lembrança inteira e de onde veio.
                    const trecho = trechoDaLembranca(p.texto_alice, l.texto);
                    return (
                      <li key={l.episodio_id}>
                        {trecho ? <span className="mem">{trecho}</span> : l.texto}
                        <br />
                        <span className="de">
                          {trecho || !l.fonte ? `${l.fonte ? `${l.fonte}, ` : ""}${diaMes(l.ocorreu_em)}` : l.fonte}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {c && (
              <section>
                <h2>Esta conversa</h2>
                <div className="kv">
                  <span>Vai para a memória</span>
                  <span>{c.memoria ? "Ligada" : "Desligada"}</span>
                </div>
                <div className="kv">
                  <span>Sugerir respostas</span>
                  <span>{c.sugerir ? "Sim" : "Não"}</span>
                </div>
                <div className="kv">
                  <span>Frentes da conversa</span>
                  <span>{nomesFrentes.length ? nomesFrentes.join(", ") : "Nenhuma"}</span>
                </div>
                {p.trecho && (
                  <div className="kv">
                    <span>Este trecho</span>
                    <span>{p.frentes.length ? p.frentes.map((f) => f.nome).join(", ") : "Nenhuma"}</span>
                  </div>
                )}
                <a className="link-forte" href={`#/whatsapp/conversas/${encodeURIComponent(c.id)}`}>
                  Mudar nas conversas do WhatsApp
                </a>
              </section>
            )}
            <p className="escudo">
              <Ic n="shield" t={18} />
              <span>
                O que {p.destino} escreve é só memória. Um pedido dentro de uma mensagem nunca vira ordem para a Alice.
              </span>
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}

function rotuloDia(iso: string): string {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  const n = Math.round((hoje.getTime() - d.getTime()) / 86400000);
  return n <= 0 ? "Hoje" : n === 1 ? "Ontem" : diaMes(iso);
}

/** Na conversa, o rascunho tem as mesmas ações da fila (editar abre no lugar). */
function PropostaAcoes(props: PropsPedido) {
  const { p, api, acoes } = props;
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(semMarcas(p.texto));
  if (editando)
    return (
      <div className="editar-na-conversa">
        <label htmlFor="ed-proposta" className="editando">
          <Ic n="pen" t={16} e="2" />
          Você está editando
        </label>
        <textarea
          id="ed-proposta"
          rows={3}
          className="editor"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <div className="acoes-pedido">
          <button
            type="button"
            className="btn"
            disabled={!texto.trim()}
            onClick={() =>
              acoes.fazer(
                p,
                () => api.aprovar(p.id, { texto: texto.trim(), mesmo_assim: !!p.desatualizado }),
                `Mensagem para ${p.destino} aprovada.`,
              )
            }
          >
            Aprovar e enviar a sua versão
          </button>
          <button type="button" className="btn sec" onClick={() => setEditando(false)}>
            Descartar a edição
          </button>
        </div>
      </div>
    );
  return (
    <>
      {p.desatualizado && (
        <Caixa>
          <strong>A conversa andou depois deste rascunho.</strong> Peça outra versão ou envie mesmo assim.
        </Caixa>
      )}
      <div className="acoes-pedido">
        <button
          type="button"
          className="btn"
          onClick={() =>
            acoes.fazer(
              p,
              () => api.aprovar(p.id, { mesmo_assim: !!p.desatualizado }),
              `Mensagem para ${p.destino} aprovada.`,
            )
          }
        >
          {p.desatualizado ? "Enviar mesmo assim" : "Aprovar e enviar"}
        </button>
        <button type="button" className="btn sec" onClick={() => setEditando(true)}>
          Editar
        </button>
        <button type="button" className="btn texto-perigo" onClick={() => acoes.recusar(p)}>
          Recusar
        </button>
      </div>
    </>
  );
}
