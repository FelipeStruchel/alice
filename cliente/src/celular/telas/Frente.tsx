import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { quandoNaFrente } from "../../nucleo/lembretes";
import type { ChatDaFrente, Demanda, DetalheFrente, Espera, Frente as TipoFrente } from "../../nucleo/tipos";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Botao, T } from "../componentes/base";
import {
  EstadoDemanda,
  ETIQUETA,
  Etiqueta,
  estilos as ef,
  Inicial,
  Marcado,
  quando,
  Secao,
  SeloSituacao,
  semMarcas,
  VoltarPara,
} from "../componentes/frentes";
import { Abaixo, Mais as IconeMais, Seta, Sino } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte, tom } from "../tema";

type Props = {
  id: string;
  voltar: () => void;
  deixarDemanda: (f: TipoFrente) => void;
  abrirRelatorio: (id: string) => void;
  abrirConversa: (c: ChatDaFrente) => void;
  abrirAviso: (lembrete: string) => void;
};

const ORIGEM: Record<string, string> = { whatsapp: "WhatsApp", "whatsapp-grupo": "grupo" };
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const primeiraLinha = (t: string) => t.split("\n")[0];
const capitalizar = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function subtitulo(d: Demanda): string {
  switch (d.status) {
    case "proposta":
      return "A Alice propõe. Espera o seu sim.";
    case "pergunta":
      return d.pergunta?.texto || "A Alice tem uma pergunta para você.";
    case "em_andamento":
      return d.progresso || "A Alice está fazendo agora.";
    case "na_fila":
      return "Na fila. Começa quando a Alice estiver livre.";
    case "concluida":
      return d.relatorio_id ? "Relatório pronto" : "";
    case "parada":
      return "Você parou esta demanda.";
    case "recusada":
      return "Você recusou esta proposta.";
  }
}

export function Frente({ id, voltar, deixarDemanda, abrirRelatorio, abrirConversa, abrirAviso }: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [f, setF] = useState<DetalheFrente | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const [esperas, setEsperas] = useState(false);
  const [situacao, setSituacao] = useState(false);
  const [concluidas, setConcluidas] = useState<Demanda[] | null>(null);
  const [indo, setIndo] = useState(false);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const carregar = useCallback(async () => {
    try {
      setF(await api.frente(id));
      setErro(null);
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [api, id]);

  useEffect(() => {
    if (!pcLigado) return;
    carregar();
    api.visitarFrente(id).catch(() => {});
  }, [pcLigado, carregar, api, id]);

  const agir = async (acao: () => Promise<unknown>) => {
    setIndo(true);
    try {
      await acao();
      setAberta(null);
      setSituacao(false);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setIndo(false);
    }
  };

  const abrirEspera = (e: Espera) => {
    if (e.tipo === "relatorio") abrirRelatorio(e.ref);
    else {
      setAberta(e.ref);
      setEsperas(false);
    }
  };

  const verConcluidas = async () => {
    if (concluidas) {
      setConcluidas(null);
      return;
    }
    try {
      setConcluidas(await api.demandasConcluidas(id));
    } catch (e) {
      setErro((e as Error).message);
    }
  };

  const novo = f?.relatorios.find((r) => r.novo && !r.arquivado);
  const resumoNovo = novo?.conteudo.o_que_fiz ? capitalizar(semMarcas(novo.conteudo.o_que_fiz)) : "";
  const listadas = new Set(f?.demandas.map((d) => d.id));

  return (
    <Tela>
      <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
        <VoltarPara rotulo="Frentes" voltar={voltar} />
      </View>
      <ScrollView contentContainerStyle={estilos.conteudo}>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {!f && erro ? <T style={estilos.erro}>{`Não consegui abrir a frente: ${erro}`}</T> : null}
        {f ? (
          <>
            <View style={estilos.cabeca}>
              <Inicial inicial={f.inicial} cor={f.cor} status={f.status} tamanho={44} />
              <T accessibilityRole="header" style={[ef.titulo, { flexShrink: 1 }]}>
                {f.nome}
              </T>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Situação: ${f.status}. Mudar`}
                accessibilityState={{ expanded: situacao }}
                onPress={() => setSituacao((v) => !v)}
                style={estilos.situacao}
              >
                <SeloSituacao status={f.status} />
                <Abaixo tamanho={16} cor={cor.nevoa} espessura={2} />
              </Pressable>
            </View>
            {situacao ? (
              <View style={estilos.painel}>
                {f.status === "ativa" ? (
                  <>
                    <Botao
                      rotulo="Pausar a frente"
                      tipo="secundario"
                      disabled={indo}
                      onPress={() => agir(() => api.mudarSituacao(id, "pausada"))}
                    />
                    <T style={ef.lide}>
                      Pausada não recebe demandas novas nem roda tarefas agendadas. Para finalizar, use o PC.
                    </T>
                  </>
                ) : (
                  <Botao
                    rotulo={f.status === "pausada" ? "Reativar a frente" : "Reabrir a frente"}
                    tipo="secundario"
                    disabled={indo}
                    onPress={() => agir(() => api.mudarSituacao(id, "ativa"))}
                  />
                )}
              </View>
            ) : null}
            {f.resumo ? <Marcado texto={f.resumo} style={estilos.resumo} /> : null}
            {f.resumo_em ? <T style={estilos.atualizado}>{`Atualizado ${quando(f.resumo_em)}`}</T> : null}
            {erro ? (
              <T accessibilityRole="alert" style={estilos.erro}>
                {erro}
              </T>
            ) : null}

            {f.esperam_voce.length ? (
              <View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: esperas }}
                  onPress={() => setEsperas((v) => !v)}
                  style={estilos.esperam}
                >
                  <Sino tamanho={20} cor={tom.marrom} espessura={2} />
                  <T style={estilos.esperamTexto}>
                    {f.esperam_voce.length === 1
                      ? "1 coisa espera você"
                      : `${f.esperam_voce.length} coisas esperam você`}
                  </T>
                  <View style={{ marginLeft: "auto" }}>
                    {esperas ? (
                      <Abaixo tamanho={18} cor={tom.marrom} espessura={2} />
                    ) : (
                      <Seta tamanho={18} cor={tom.marrom} espessura={2} />
                    )}
                  </View>
                </Pressable>
                {esperas
                  ? f.esperam_voce.map((e) => (
                      <Pressable
                        key={e.ref}
                        accessibilityRole="button"
                        onPress={() => abrirEspera(e)}
                        style={estilos.espera}
                      >
                        <T style={estilos.esperaTipo}>
                          {e.tipo === "relatorio" ? "Relatório" : e.tipo === "proposta" ? "Proposta" : "Pergunta"}
                        </T>
                        <T style={{ flex: 1, fontSize: 15 }}>{e.titulo}</T>
                        <Seta tamanho={16} cor={cor.nevoa} />
                      </Pressable>
                    ))
                  : null}
              </View>
            ) : null}

            {novo ? (
              <Pressable accessibilityRole="button" onPress={() => abrirRelatorio(novo.id)} style={estilos.novo}>
                <View style={estilos.novoTopo}>
                  <Etiqueta texto="Relatório novo" {...ETIQUETA.nova} />
                  <T style={estilos.novoHora}>{quando(novo.criado_em)}</T>
                </View>
                <T style={estilos.novoTitulo}>{novo.titulo}</T>
                {resumoNovo ? (
                  <T numberOfLines={3} style={estilos.novoTexto}>
                    {resumoNovo}
                  </T>
                ) : null}
              </Pressable>
            ) : null}

            <Secao
              titulo={`Demandas · ${f.demandas.length}`}
              link={
                f.concluidas > 0
                  ? { rotulo: concluidas ? "Esconder concluídas" : "Ver concluídas", onPress: verConcluidas }
                  : undefined
              }
            >
              {!f.demandas.length && !concluidas ? (
                <T style={[ef.lide, estilos.itemDemanda]}>Nenhuma demanda em aberto.</T>
              ) : null}
              {[...f.demandas, ...(concluidas ?? []).filter((d) => !listadas.has(d.id))].map((d) => (
                <ItemDemanda
                  key={d.id}
                  d={d}
                  aberta={aberta === d.id}
                  indo={indo}
                  alternar={() =>
                    d.status === "concluida" && d.relatorio_id
                      ? abrirRelatorio(d.relatorio_id)
                      : setAberta((a) => (a === d.id ? null : d.id))
                  }
                  aprovar={(opcao) => agir(() => api.aprovarDemanda(d.id, opcao ? { opcao } : {}))}
                  recusar={() => agir(() => api.recusarDemanda(d.id))}
                  responder={(o) => agir(() => api.responderDemanda(d.id, o))}
                  parar={() => agir(() => api.pararDemanda(d.id))}
                />
              ))}
            </Secao>

            {f.chats.length ? (
              <Secao titulo={`Chats ligados · ${f.chats.length}`}>
                {f.chats.map((c) => (
                  <LinhaChat key={c.conversa_id} c={c} abrir={() => abrirConversa(c)} />
                ))}
              </Secao>
            ) : null}

            {f.lembretes?.length ? (
              <Secao titulo={`Avisos · ${f.lembretes.length}`}>
                {f.lembretes.map((l) => (
                  <Pressable
                    key={l.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Abrir lembrete: ${l.titulo}`}
                    onPress={() => abrirAviso(l.id)}
                    style={ef.linhaLista}
                  >
                    <T style={{ fontSize: 15, lineHeight: 22 }}>
                      {`${l.titulo} `}
                      <T style={estilos.meta}>{`· ${quandoNaFrente(l, new Date())}`}</T>
                    </T>
                  </Pressable>
                ))}
              </Secao>
            ) : null}
            {f.tarefas.length ? (
              <Secao titulo={`Tarefas agendadas · ${f.tarefas.length}`}>
                {f.tarefas.map((t) => (
                  <View key={t.id} style={ef.linhaLista}>
                    <T style={{ fontSize: 15, lineHeight: 22 }}>
                      {`${t.titulo} `}
                      <T style={estilos.meta}>{`· ${t.quando}`}</T>
                    </T>
                  </View>
                ))}
              </Secao>
            ) : null}
          </>
        ) : null}
      </ScrollView>
      {f ? (
        <View style={estilos.fixo}>
          <Botao
            rotulo="Deixar uma demanda"
            icone={<IconeMais tamanho={20} cor={cor.branco} espessura={2} />}
            onPress={() => deixarDemanda(f)}
            style={estilos.fixoBotao}
          />
        </View>
      ) : null}
    </Tela>
  );
}

function LinhaChat({ c, abrir }: { c: ChatDaFrente; abrir: () => void }) {
  const origem = ORIGEM[c.origem] ? `${ORIGEM[c.origem]} · ` : "";
  const linha = (
    <T style={{ fontSize: 15, lineHeight: 22 }}>
      {`${c.titulo} `}
      <T style={estilos.meta}>{`· ${origem}${plural(c.trechos, "trecho", "trechos")}`}</T>
    </T>
  );
  // Só os chats do app abrem aqui; os do WhatsApp não têm tela no celular.
  return c.origem === "app" ? (
    <Pressable accessibilityRole="button" onPress={abrir} style={ef.linhaLista}>
      {linha}
    </Pressable>
  ) : (
    <View style={ef.linhaLista}>{linha}</View>
  );
}

function ItemDemanda({
  d,
  aberta,
  indo,
  alternar,
  aprovar,
  recusar,
  responder,
  parar,
}: {
  d: Demanda;
  aberta: boolean;
  indo: boolean;
  alternar: () => void;
  aprovar: (opcao?: string) => void;
  recusar: () => void;
  responder: (opcao: string) => void;
  parar: () => void;
}) {
  const sub = subtitulo(d);
  return (
    <View style={estilos.itemDemanda}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: aberta }}
        onPress={alternar}
        style={{ gap: 2 }}
      >
        <View style={estilos.demandaTopo}>
          <T style={estilos.demandaTitulo}>{primeiraLinha(d.texto)}</T>
          <EstadoDemanda status={d.status} />
        </View>
        {sub ? <T style={ef.lide}>{sub}</T> : null}
      </Pressable>
      {aberta && d.status === "proposta" ? (
        <View style={estilos.acoes}>
          {d.motivo ? <T style={estilos.motivo}>{d.motivo}</T> : null}
          {d.opcoes.length ? (
            d.opcoes.map((o) => <Botao key={o.id} rotulo={o.rotulo} disabled={indo} onPress={() => aprovar(o.id)} />)
          ) : (
            <Botao rotulo="Aprovar" disabled={indo} onPress={() => aprovar()} />
          )}
          <Botao rotulo="Recusar" tipo="secundario" disabled={indo} onPress={recusar} />
        </View>
      ) : null}
      {aberta && d.status === "pergunta" && d.pergunta ? (
        <View style={estilos.acoes}>
          {d.pergunta.opcoes.map((o) => (
            <Botao key={o} rotulo={o} tipo="secundario" disabled={indo} onPress={() => responder(o)} />
          ))}
        </View>
      ) : null}
      {aberta && (d.status === "em_andamento" || d.status === "na_fila") ? (
        <View style={estilos.acoes}>
          <Botao rotulo="Parar" tipo="secundario" disabled={indo} onPress={parar} />
        </View>
      ) : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  conteudo: { paddingHorizontal: 16, paddingBottom: 76, gap: 12 },
  cabeca: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 4 },
  situacao: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 },
  painel: {
    marginHorizontal: 4,
    gap: 8,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 12,
    padding: 12,
  },
  resumo: { marginHorizontal: 4, fontFamily: fonte.serif, fontSize: 18, lineHeight: 28 },
  atualizado: { marginHorizontal: 4, fontSize: 12, color: cor.nevoa },
  erro: { marginHorizontal: 4, fontSize: 14, lineHeight: 21, color: cor.apagar },
  esperam: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: tom.creme,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    minHeight: 44,
  },
  esperamTexto: { fontSize: 15, fontFamily: fonte.sansForte, color: tom.marrom },
  espera: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: cor.linhaSuave,
    minHeight: 44,
  },
  esperaTipo: { fontSize: 12, fontFamily: fonte.sansForte, color: tom.ambar },
  novo: {
    backgroundColor: tom.realce,
    borderWidth: 1,
    borderColor: tom.realceBorda,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
  },
  novoTopo: { flexDirection: "row", alignItems: "center", gap: 8 },
  novoHora: { fontSize: 12, color: cor.nevoa },
  novoTitulo: { fontSize: 16, fontFamily: fonte.sansForte },
  novoTexto: { fontFamily: fonte.serif, fontSize: 15, lineHeight: 22.5 },
  itemDemanda: { paddingVertical: 10, borderTopWidth: 1, borderTopColor: cor.linhaSuave },
  demandaTopo: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
  demandaTitulo: { flex: 1, fontSize: 15, lineHeight: 21, fontFamily: fonte.sansMedia },
  acoes: { gap: 8, marginTop: 10 },
  motivo: { fontSize: 14, lineHeight: 21, color: cor.apoio },
  meta: { fontSize: 13, color: cor.nevoa },
  fixo: { position: "absolute", left: 16, right: 16, bottom: 12 },
  fixoBotao: {
    minHeight: 52,
    shadowColor: cor.tinta,
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
});
