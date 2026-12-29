/** WhatsApp no PC: estado da conexão (conectado, vincular de novo, parado) e as conversas ligadas. */
import { useCallback, useEffect, useState } from "react";
import {
  type ApiAlice,
  type ConversaZap,
  daConversa,
  diaMes,
  hora,
  nomesDasFrentes,
  type PedidoEsquecer,
  quando,
  type ResumoWhatsApp,
  SEM_FILTROS,
  segundosAte,
} from "../nucleo";
import { useConfirmar } from "./dialogo";
import { Caixa, Ic, QrDeModulos, Selo, useEstiloAprovacoes } from "./pecas";
import { hashDoSabe, hashDosTrechos } from "./rotas";
import { useEstiloSabe } from "./sabe/comum";
import { EsquecerVarias } from "./sabe/Esquecer";

type Props = { api: ApiAlice; anunciar: (t: string) => void; aoMudar: () => void };

const erroDe = (e: unknown) => (e as Error).message || "Algo deu errado. Tente de novo.";
const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

function quandoFoi(iso: string | null | undefined) {
  if (!iso) return "";
  const q = quando(iso);
  return q.startsWith("hoje") || q.startsWith("ontem") ? q.replace(" ", " às ") : `${diaMes(iso)} às ${hora(iso)}`;
}

export function TelaWhatsApp({ api, anunciar, aoMudar }: Props) {
  useEstiloAprovacoes();
  const confirmar = useConfirmar();
  const [r, setR] = useState<ResumoWhatsApp | { erro: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [agora, setAgora] = useState(Date.now());

  const recarregar = useCallback(async () => {
    try {
      setR(await api.whatsapp());
    } catch (e) {
      setR({ erro: erroDe(e) });
    }
  }, [api]);

  useEffect(() => {
    recarregar();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") recarregar();
    }, 10000);
    return () => clearInterval(t);
  }, [recarregar]);

  const fazer = async (acao: () => Promise<ResumoWhatsApp>, feito: string) => {
    try {
      setR(await acao());
      setAviso(null);
      anunciar(feito);
      aoMudar();
    } catch (e) {
      setAviso(erroDe(e));
    }
  };

  // QR e código vencem: o relógio da tela anda de segundo em segundo e pede um novo quando acaba.
  const precisaVincular =
    !!r && "conexao" in r && r.configurado && (r.conexao === "vincular" || r.conexao === "desvinculado");
  const vinculo = r && "conexao" in r ? r.vinculo : null;
  useEffect(() => {
    if (!precisaVincular) return;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [precisaVincular]);
  const restam = segundosAte(vinculo?.expira_em, agora);
  const modo = vinculo?.modo ?? "qr";
  useEffect(() => {
    if (precisaVincular && (!vinculo || restam === 0)) {
      api.vincularWhatsapp(modo).then(setR, (e) => setAviso(erroDe(e)));
    }
  }, [api, precisaVincular, vinculo, restam, modo]);

  if (!r) return <div className="pagina" />;
  if ("erro" in r)
    return (
      <div className="pagina">
        <div className="zap-miolo">
          <h1>WhatsApp</h1>
          <div className="erro vazio-fila" role="alert">
            <p>Não consegui abrir o estado do WhatsApp: {r.erro}</p>
          </div>
        </div>
      </div>
    );

  const esperando = r.esperando ?? [];
  const hoje = r.hoje ?? { recebidas: 0, guardadas: 0, descartadas: 0, enviadas: 0 };
  const aparelho = r.aparelho ? `“${r.aparelho}”` : "da Alice";

  async function desvincular() {
    const sim = await confirmar({
      titulo: "Desvincular o WhatsApp?",
      texto:
        "A Alice para de ler e de enviar. O que já está na memória fica até você esquecer. Para voltar, é preciso vincular de novo pelo celular.",
      rotuloSim: "Desvincular",
      rotuloNao: "Manter",
    });
    if (sim) await fazer(api.desvincularWhatsapp, "WhatsApp desvinculado.");
  }

  let estado: React.ReactNode;
  if (!r.configurado) {
    estado = (
      <Estado tom="neutro" titulo="O WhatsApp não está ligado neste PC">
        Para ligar, ponha ativo = true na seção [whatsapp] da configuração e rode alice iniciar de novo.
      </Estado>
    );
  } else if (r.conexao === "conectado") {
    estado = (
      <Estado
        tom={r.pausado ? "warn" : "ok"}
        titulo={r.pausado ? "Leitura pausada" : "Conectado"}
        direita={
          <div className="acoes-pedido">
            <button
              type="button"
              className="btn sec"
              onClick={() =>
                fazer(() => api.pausarWhatsapp(!r.pausado), r.pausado ? "Leitura retomada." : "Leitura pausada.")
              }
            >
              <Ic n={r.pausado ? "play" : "pause"} t={18} e="2" />
              {r.pausado ? "Retomar a leitura" : "Pausar a leitura"}
            </button>
            <button type="button" className="btn texto-perigo" onClick={desvincular}>
              Desvincular
            </button>
          </div>
        }
      >
        Vinculado ao seu número{r.numero_final ? ` terminado em ${r.numero_final}` : ""}, como o aparelho {aparelho}
        {r.desde ? `, desde ${diaMes(r.desde)} às ${hora(r.desde)}` : ""}.
        {r.pausado && " A Alice não lê nada até você retomar."}
      </Estado>
    );
  } else if (r.conexao === "parado") {
    estado = (
      <Estado
        tom="bad"
        titulo="O WhatsApp parou"
        direita={
          <div className="acoes-pedido">
            <button type="button" className="btn" onClick={() => fazer(api.religarWhatsapp, "Pedi para religar.")}>
              <Ic n="refresh" t={18} e="2" />
              Tentar religar agora
            </button>
            <a className="btn sec" href="#registro">
              Ver o registro
            </a>
          </div>
        }
      >
        O processo que mantém a conexão parou{r.desde ? ` ${quandoFoi(r.desde)}` : ""}
        {r.tentativas ? ` e não voltou depois de ${plural(r.tentativas, "tentativa", "tentativas")}` : ""}.
        {r.motivo ? ` Motivo: ${r.motivo}.` : ""}
      </Estado>
    );
  } else if (r.conexao === "vincular") {
    estado = (
      <Estado tom="warn" titulo="Precisa vincular de novo">
        O WhatsApp desconectou o aparelho {aparelho}
        {r.desde ? ` ${quandoFoi(r.desde)}` : ""}. Isso acontece quando o aparelho é removido pelo celular ou fica muito
        tempo sem se conectar.
      </Estado>
    );
  } else {
    estado = (
      <Estado tom="neutro" titulo="Não vinculado">
        A Alice não lê nem envia nada pelo WhatsApp. Para ligar, vincule o seu número como mais um aparelho.
      </Estado>
    );
  }

  const parados = esperando.length ? (
    <>
      {plural(esperando.length, "envio aprovado", "envios aprovados")} {esperando.length === 1 ? "espera" : "esperam"},
      para {nomesDasFrentes(esperando.map((e) => e.destino))}.
    </>
  ) : null;

  return (
    <div className="pagina">
      <div className="zap-miolo">
        {/* "‹ Conectores" do design: a página Conectores sempre lista o WhatsApp, então a volta é sempre para ela. */}
        <a className="voltar-aprov" href="#/conectores">
          <Ic n="back" t={20} e="2" />
          Conectores
        </a>
        <h1 className="depois-voltar">WhatsApp</h1>
        <p className="lide-larga">
          O seu número, vinculado como mais um aparelho. A Alice lê só as conversas que você liga e só envia com o seu
          sim.
        </p>
        {estado}
        {aviso && (
          <div className="caixas">
            <Caixa tom="bad">
              <strong>Não deu certo.</strong> {aviso}
            </Caixa>
          </div>
        )}

        {r.configurado && r.conexao === "conectado" && (
          <>
            <div className="numeros">
              <Numero n={hoje.recebidas} rotulo="Recebidas hoje">
                {hoje.guardadas} {hoje.guardadas === 1 ? "guardada" : "guardadas"} nas{" "}
                {plural(r.ligadas, "conversa ligada", "conversas ligadas")}. {hoje.descartadas}{" "}
                {hoje.descartadas === 1 ? "descartada" : "descartadas"}, de conversas desligadas.
              </Numero>
              <Numero n={hoje.enviadas} rotulo="Enviadas hoje">
                {hoje.enviadas ? "Todas com a sua aprovação." : "Nada saiu hoje."}
              </Numero>
              <Numero n={esperando.length} rotulo="Esperando para sair">
                {esperando.length ? (
                  <>Para {nomesDasFrentes(esperando.map((e) => e.destino))}.</>
                ) : (
                  "Nenhum envio parado."
                )}
              </Numero>
            </div>
            <div className="depois-numeros">
              <a className="btn sec" href="#/whatsapp/conversas">
                Escolher conversas ligadas ({r.ligadas})
              </a>
            </div>
          </>
        )}

        {r.configurado && (r.conexao === "vincular" || r.conexao === "desvinculado") && (
          <>
            <section aria-labelledby="qrh" className="cartao qr-zap">
              {modo === "codigo" && vinculo?.codigo ? (
                <div className="moldura">
                  <div className="codigo-zap">{vinculo.codigo}</div>
                </div>
              ) : (
                <div className="moldura">
                  {vinculo?.qr_modulos ? (
                    <QrDeModulos modulos={vinculo.qr_modulos} tamanho={232} rotulo="QR para vincular o WhatsApp" />
                  ) : (
                    <div className="qr-espera" />
                  )}
                </div>
              )}
              <div>
                <h2 id="qrh">
                  {modo === "codigo"
                    ? "Digite este código no WhatsApp do seu celular"
                    : "Leia este código com o WhatsApp do seu celular"}
                </h2>
                <ol>
                  <li>Abra o WhatsApp no celular.</li>
                  <li>
                    Toque em <strong>Aparelhos conectados</strong> e depois em <strong>Conectar um aparelho</strong>.
                  </li>
                  {modo === "codigo" ? (
                    <li>
                      Toque em <strong>Conectar com número de telefone</strong> e digite o código.
                    </li>
                  ) : (
                    <li>Aponte a câmera para este código.</li>
                  )}
                </ol>
                {vinculo && <p className="muda">O código muda sozinho em {restam} s.</p>}
                <div className="acoes-pedido">
                  <button
                    type="button"
                    className="btn sec"
                    onClick={() =>
                      fazer(
                        () => api.vincularWhatsapp(modo === "qr" ? "codigo" : "qr"),
                        modo === "qr" ? "Código para vincular pronto." : "QR pronto.",
                      )
                    }
                  >
                    {modo === "qr" ? "Vincular com código em vez do QR" : "Vincular com o QR"}
                  </button>
                </div>
              </div>
            </section>
            {r.conexao === "vincular" && (
              <div className="caixas">
                <Caixa tom="info">
                  <strong>Enquanto isso:</strong> nada novo entra na memória
                  {parados ? <> e {parados} Ele sai sozinho quando voltar, se a aprovação ainda valer.</> : "."}
                </Caixa>
              </div>
            )}
          </>
        )}

        {r.configurado && r.conexao === "parado" && (
          <div className="caixas">
            {esperando.length > 0 && (
              <Caixa tom="bad">
                <strong>
                  {plural(esperando.length, "envio aprovado está parado", "envios aprovados estão parados")}:
                </strong>{" "}
                para {nomesDasFrentes(esperando.map((e) => e.destino))}.{" "}
                {esperando[0].expira_em
                  ? `Ele só sai se a conexão voltar até ${hora(esperando[0].expira_em)}; depois a Alice pede a sua aprovação de novo. `
                  : ""}
                <a href="#/aprovacoes/aprovadas">Ver o envio</a>
              </Caixa>
            )}
            <Caixa tom="info">
              As mensagens novas continuam chegando no seu celular normalmente. Quando a conexão voltar, a Alice busca o
              que chegou nas conversas ligadas, mas pode faltar algo deste intervalo.
            </Caixa>
          </div>
        )}

        {r.configurado && !!r.pecas?.length && (r.conexao === "conectado" || r.conexao === "parado") && (
          <section className="secao-zap">
            <h2>Peças no PC</h2>
            <ul className="pecas">
              {r.pecas.map((p) => (
                <li key={p.nome}>
                  <span>{p.nome}</span>
                  <Selo tom={p.tom === "neutral" ? undefined : p.tom}>{p.estado}</Selo>
                  <span>{p.detalhe ?? ""}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {r.configurado && r.conexao !== "conectado" && !!r.atividade?.length && <Atividade r={r} />}

        {(!r.configurado || r.conexao === "conectado") && (
          <section className="cartao protecao">
            <h2>
              <Ic n="shield" t={20} />
              Para proteger o seu número
            </h2>
            <ul>
              <li>A conexão quase só lê. Envios são poucos e sempre aprovados por você.</li>
              <li>A Alice nunca entra nem sai de grupos e não manda a mesma mensagem para várias pessoas.</li>
              <li>Conversa nova chega desligada: nada dela vai para a memória até você ligar.</li>
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function Estado({
  tom,
  titulo,
  direita,
  children,
}: {
  tom: "ok" | "warn" | "bad" | "neutro";
  titulo: string;
  direita?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby="st" className="cartao estado-zap">
      <span className={`ponto ${tom}`} aria-hidden="true" />
      <div>
        <h2 id="st">{titulo}</h2>
        <p>{children}</p>
      </div>
      {direita}
    </section>
  );
}

function Numero({ n, rotulo, children }: { n: number; rotulo: string; children: React.ReactNode }) {
  return (
    <div className="cartao">
      <div className="n">{n}</div>
      <div className="rot">{rotulo}</div>
      <div className="sub">{children}</div>
    </div>
  );
}

function Atividade({ r }: { r: ResumoWhatsApp }) {
  return (
    <section className="secao-zap" id="registro" tabIndex={-1}>
      <h2>O que aconteceu</h2>
      <ul className="linha-tempo">
        {(r.atividade ?? []).map((a) => (
          <li key={`${a.em}-${a.texto}`}>
            <span>{quando(a.em)}</span>
            <span>{a.texto}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// --- conversas -------------------------------------------------------------------------------

type Filtro = "todas" | "ligadas" | "desligadas" | "grupos";
const RETENCOES: [number, string][] = [
  [365, "1 ano"],
  [90, "90 dias"],
  [30, "30 dias"],
  [0, "Sempre"],
];

const corDoAvatar = (id: string) => {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `c${h % 7}`;
};

export const tipoDaConversa = (c: ConversaZap) => (c.grupo ? `Grupo · ${c.participantes} pessoas` : "Conversa");

export function estadoDaConversa(c: ConversaZap): string {
  if (!c.memoria) return "Desligada · nada vai para a memória";
  const frentes = c.frentes.length ? ` · ${nomesDasFrentes(c.frentes.map((f) => f.nome))}` : "";
  return `Ligada · ${plural(c.guardadas, "mensagem", "mensagens")}${frentes}`;
}

export function avisoDaConversa(c: ConversaZap): string | null {
  return c.grande ? "Grupo grande, com gente que você mal conhece. Melhor deixar desligado." : null;
}

export function Chave({ ligada, rotulo, aoMudar }: { ligada: boolean; rotulo: string; aoMudar: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligada}
      aria-label={rotulo}
      className="chave"
      onClick={(e) => {
        e.stopPropagation();
        aoMudar();
      }}
    >
      <span>
        <span />
      </span>
    </button>
  );
}

export function TelaConversasZap({ api, anunciar, id }: Props & { id: string | null }) {
  useEstiloAprovacoes();
  useEstiloSabe();
  const [esquecer, setEsquecer] = useState<{ c: ConversaZap; p: PedidoEsquecer } | null>(null);
  const [lista, setLista] = useState<ConversaZap[] | { erro: string } | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<string | null>(id);
  const [aviso, setAviso] = useState<string | null>(null);

  const recarregar = useCallback(async () => {
    try {
      setLista(await api.conversasZap());
    } catch (e) {
      setLista({ erro: erroDe(e) });
    }
  }, [api]);
  useEffect(() => {
    recarregar();
  }, [recarregar]);

  const todas = Array.isArray(lista) ? lista : [];
  const atual = todas.find((c) => c.id === sel) ?? todas[0] ?? null;

  const mudar = async (
    c: ConversaZap,
    o: { memoria?: boolean; sugerir?: boolean; retencao_dias?: number },
    feito: string,
  ) => {
    try {
      const nova = await api.configurarConversa(c.id, o);
      setLista((l) => (Array.isArray(l) ? l.map((x) => (x.id === nova.id ? nova : x)) : l));
      setAviso(null);
      anunciar(feito);
    } catch (e) {
      setAviso(erroDe(e));
    }
  };

  const ligadas = todas.filter((c) => c.memoria).length;
  const fichas: [Filtro, string, number][] = [
    ["todas", "Todas", todas.length],
    ["ligadas", "Ligadas", ligadas],
    ["desligadas", "Desligadas", todas.length - ligadas],
    ["grupos", "Grupos", todas.filter((c) => c.grupo).length],
  ];
  const termo = busca.trim().toLowerCase();
  const linhas = todas.filter(
    (c) =>
      (filtro === "todas" ||
        (filtro === "ligadas" && c.memoria) ||
        (filtro === "desligadas" && !c.memoria) ||
        (filtro === "grupos" && c.grupo)) &&
      (!termo || c.nome.toLowerCase().includes(termo)),
  );

  /** A mesma pergunta de "O que a Alice sabe", para tudo o que está guardado desta conversa. */
  async function perguntarEsquecer(c: ConversaZap) {
    const filtro = { ...SEM_FILTROS, de: `whatsapp:${c.id}` };
    const escolha = { tudo: true, vazias: true, filtro };
    const nome = c.grupo && !/^grupo/i.test(c.nome) ? `Grupo ${c.nome}` : c.nome;
    const previa = await api.previaSabe(escolha).catch(() => ({
      total: c.guardadas,
      resumo: [],
      conversas: [],
      whatsapp: c.guardadas,
      corrigidas: 0,
      de: null,
      ate: null,
    }));
    setEsquecer({ c, p: { escolha, da: daConversa(nome), previa } });
  }

  return (
    <div className="pagina">
      <div className="conv-miolo">
        <a className="voltar-aprov" href="#/whatsapp">
          <Ic n="back" t={20} e="2" />
          WhatsApp
        </a>
        <h1 className="depois-voltar">Conversas do WhatsApp</h1>
        <p className="lide-larga">
          Toda conversa começa desligada. Só as que você liga vão para a memória da Alice; o resto passa pelo PC e é
          descartado na hora.
        </p>
        {aviso && (
          <div className="caixas">
            <Caixa tom="bad">
              <strong>Não deu certo.</strong> {aviso}
            </Caixa>
          </div>
        )}
        <div className="conv-corpo">
          <section aria-label="Lista de conversas">
            <div className="conv-busca">
              <div className="fichas">
                {fichas.map(([f, rotulo, n]) => (
                  <button key={f} type="button" aria-pressed={f === filtro} onClick={() => setFiltro(f)}>
                    {rotulo}
                    <span>{n}</span>
                  </button>
                ))}
              </div>
              <div className="busca-conv">
                <Ic n="search" t={20} />
                <input
                  type="search"
                  aria-label="Buscar conversa"
                  placeholder="Buscar conversa"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                />
              </div>
            </div>
            {lista && "erro" in lista && (
              <div className="erro vazio-fila" role="alert">
                <p>Não consegui abrir as conversas: {lista.erro}</p>
              </div>
            )}
            {Array.isArray(lista) && !todas.length && (
              <p className="vazio-fila">Nenhuma conversa ainda. Elas aparecem aqui quando chega a primeira mensagem.</p>
            )}
            {linhas.length > 0 && (
              <ul className="cartao lista-conv">
                {linhas.map((c) => (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: a chave e o detalhe também funcionam pelo teclado
                  <li key={c.id} data-sel={atual?.id === c.id ? "" : undefined} onClick={() => setSel(c.id)}>
                    <span aria-hidden="true" className={`avatar ${corDoAvatar(c.id)}`}>
                      {c.nome.charAt(0).toUpperCase()}
                    </span>
                    <div className="info">
                      <div className="nome">
                        <button type="button" className="link-nome" onClick={() => setSel(c.id)}>
                          {c.nome}
                        </button>
                        {c.nova && <span className="selo-nova">Nova</span>}
                      </div>
                      <div className="sub">
                        {tipoDaConversa(c)}
                        {c.ultima_em ? ` · última ${quando(c.ultima_em)}` : ""}
                      </div>
                      <div className={`sub${c.memoria ? " ligada" : ""}`}>{estadoDaConversa(c)}</div>
                      {avisoDaConversa(c) && (
                        <div className="aviso-grupo">
                          <Ic n="alert" t={16} e="2" />
                          <span>{avisoDaConversa(c)}</span>
                        </div>
                      )}
                    </div>
                    <Chave
                      ligada={c.memoria}
                      rotulo={`Guardar a conversa ${c.nome} na memória`}
                      aoMudar={() =>
                        mudar(c, { memoria: !c.memoria }, `${c.nome} ${c.memoria ? "desligada" : "ligada"}.`)
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
          {atual && (
            <aside aria-labelledby="dm" className="cartao detalhe-conv">
              <div className="topo">
                <span aria-hidden="true" className={`avatar ${corDoAvatar(atual.id)}`}>
                  {atual.nome.charAt(0).toUpperCase()}
                </span>
                <div>
                  <h2 id="dm">{atual.nome}</h2>
                  <div>
                    {tipoDaConversa(atual)}
                    {atual.ultima_em ? ` · última ${quando(atual.ultima_em)}` : ""}
                  </div>
                </div>
              </div>
              <div className="linhas">
                <div className="linha">
                  <div>
                    <div className="t">Vai para a memória</div>
                    <div className="a">Guarda as mensagens dos dois lados.</div>
                  </div>
                  <Chave
                    ligada={atual.memoria}
                    rotulo={`Guardar a conversa ${atual.nome} na memória`}
                    aoMudar={() =>
                      mudar(
                        atual,
                        { memoria: !atual.memoria },
                        `${atual.nome} ${atual.memoria ? "desligada" : "ligada"}.`,
                      )
                    }
                  />
                </div>
                <div className="linha">
                  <div>
                    <div className="t">A Alice pode sugerir respostas</div>
                    <div className="a">Cada sugestão vai para Aprovações. Nada sai sem o seu sim.</div>
                  </div>
                  <Chave
                    ligada={atual.sugerir}
                    rotulo={`A Alice pode sugerir respostas para ${atual.nome}`}
                    aoMudar={() =>
                      mudar(
                        atual,
                        { sugerir: !atual.sugerir },
                        atual.sugerir ? "Sugestões desligadas." : "Sugestões ligadas.",
                      )
                    }
                  />
                </div>
                <div className="bloco">
                  <div className="t">Frentes que esta conversa alimenta</div>
                  <div className="a">
                    A Alice liga cada trecho à frente certa. Uma conversa pode alimentar várias; um vínculo novo passa
                    por Aprovações.
                  </div>
                  {atual.frentes.length > 0 ? (
                    <ul>
                      {atual.frentes.map((f) => (
                        <li key={f.id}>
                          <span>{f.nome}</span>
                          <span>{plural(f.trechos, "trecho", "trechos")}</span>
                          <a href={hashDosTrechos(atual.id, f.id)} aria-label={`Ver trechos de ${f.nome}`}>
                            Ver trechos
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="a nenhuma">Nenhuma frente ainda.</div>
                  )}
                </div>
                <div className="campo">
                  <label htmlFor="ret">Guardar as mensagens por</label>
                  <select
                    id="ret"
                    value={atual.retencao_dias}
                    onChange={(e) =>
                      mudar(atual, { retencao_dias: Number(e.target.value) }, "Prazo das mensagens mudado.")
                    }
                  >
                    {RETENCOES.map(([d, rotulo]) => (
                      <option key={d} value={d}>
                        {rotulo}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="rodape">
                Desligar para de guardar daqui em diante. O que já está na memória fica até você esquecer.
              </p>
              {atual.guardadas > 0 && (
                <div className="guardadas">
                  <strong>{plural(atual.guardadas, "mensagem guardada", "mensagens guardadas")}</strong>
                  <div>
                    <a className="lb-link menor" href={hashDoSabe({ de: `whatsapp:${atual.id}` })}>
                      Ver
                    </a>
                    <button type="button" className="lb-link menor perigo" onClick={() => perguntarEsquecer(atual)}>
                      Esquecer todas
                    </button>
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      </div>
      {esquecer && (
        <EsquecerVarias
          p={esquecer.p}
          aoFechar={() => setEsquecer(null)}
          esquecer={async () => {
            const r = await api.esquecerConversa(esquecer.c.id);
            anunciar(`${plural(r.esquecidas, "mensagem esquecida", "mensagens esquecidas")}.`);
            await recarregar();
          }}
        />
      )}
    </div>
  );
}
