/** Aprovações no celular: pendentes, aprovadas e recusadas, com a digital para mensagens em seu nome. */
import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { camposDoSim } from "../../comum/useMexer";
import {
  type AbaAprovacoes,
  agrupar,
  comparar,
  dadosFerramenta,
  dadosSegredo,
  FRASE_ARQUIVO_SUMIU,
  filtrar,
  filtroDeFrentes,
  hora,
  type ListaAprovacoes,
  metaDoPedido,
  negritos,
  ondeAprovou,
  type Pedido,
  rotuloDoPedido,
  semMarcas,
  temDoCofre,
} from "../../nucleo";
import { ArquivoNoPedido } from "../arquivos/NoPedido";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn, Citacao, Desenho, Etiqueta, e, Ficha, Pilula, Rascunho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { type Confirmacao, FolhaDigital, resumo } from "../componentes/FolhaDigital";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { AcaoNaFila } from "../ferramentas/AcaoNaFila";
import { FolhaDaAcao } from "../ferramentas/FolhaDaAcao";
import { Etiqueta as EtiquetaDaFila } from "../ferramentas/pecas";
import { ComoVaiChegar, PedidoDeSegredo } from "../guardados/Pedido";
import { cor, fonte } from "../tema";
import { CartaoConvite } from "./Convite";
import { CartaoNavegador } from "./Navegador";

const ICONE_TIPO = {
  mensagem: "chat",
  ferramenta: "cal",
  segredo: "lock",
  frente: "frentes",
  navegador: "globe",
  convite: "cal",
} as const;
const ENTREGA = { enviada: "Enviada", entregue: "Entregue", lida: "Lida" } as const;

type Props = {
  editar: (p: Pedido) => void;
  abrirNav: (p: Pedido) => void;
  abrirConvite: (p: Pedido) => void;
  abrirConector: (nome: string) => void;
  aoMudar: () => void;
  recarregar: number;
};

export function Aprovacoes({ editar, abrirNav, abrirConvite, abrirConector, aoMudar, recarregar }: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [aba, setAba] = useState<AbaAprovacoes>("pendentes");
  const [lista, setLista] = useState<ListaAprovacoes | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("todas");
  const [pendentes, setPendentes] = useState<number | null>(null);
  const [confirmando, setConfirmando] = useState<Confirmacao | null>(null);
  const [acao, setAcao] = useState<Pedido | null>(null);
  const [puxando, setPuxando] = useState(false);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const carregar = useCallback(async () => {
    try {
      const l = await api.aprovacoes(aba);
      setLista(l);
      setPendentes(l.pendentes);
      setErro(null);
    } catch (err) {
      setErro((err as Error).message);
    }
  }, [api, aba]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: recarrega ao voltar da edição
  useEffect(() => {
    if (!pcLigado) return;
    carregar();
    const t = setInterval(carregar, 15000);
    return () => clearInterval(t);
  }, [pcLigado, carregar, recarregar]);

  const fazer = async (acao: () => Promise<unknown>) => {
    try {
      await acao();
      setErro(null);
    } catch (err) {
      setErro((err as Error).message);
    }
    await carregar();
    aoMudar();
  };

  const aprovar = (p: Pedido) => {
    // Mensagem e convite em seu nome e segredo pedem a digital (ou o PIN do celular). O resto vai direto.
    if (p.tipo === "mensagem" || p.tipo === "segredo" || p.tipo === "convite") setConfirmando({ pedido: p });
    else fazer(() => api.aprovar(p.id));
  };

  /** Uma ação de ferramenta: vai com o que ele viu, e pede a digital quando não dá para liberar. */
  const aprovarAcao = (p: Pedido, com?: "digital" | "pin", campos?: Record<string, string>) =>
    fazer(async () => {
      const r = await api.aprovar(p.id, {
        visto: String(p.dados?.marca ?? ""),
        ...(campos ? { campos } : {}),
        ...(com ? { confirmado_com: com } : {}),
      });
      if (r.estado === "falhou") throw new Error(`${r.falha ?? ""}. Está em Aprovadas, com o motivo.`);
    });

  const itens = lista?.itens ?? [];
  // o que ainda anda no PC se atualiza sozinho
  const andando = itens.some((p) => p.tipo === "ferramenta" && p.estado === "aprovada");
  useEffect(() => {
    if (!andando || !pcLigado) return;
    const t = setInterval(carregar, 2000);
    return () => clearInterval(t);
  }, [andando, pcLigado, carregar]);
  const linhas = aba === "pendentes" ? filtroDeFrentes(itens) : [];
  const atual = linhas.some((l) => l.chave === filtro) ? filtro : "todas";
  const grupos = agrupar(aba === "pendentes" ? filtrar(itens, atual) : itens, aba === "pendentes" ? "frente" : "data");
  // só com ações de ferramenta sem frente, a lista é corrida, sem fichas nem título de grupo
  const comFrente = itens.some((p) => p.frentes.length > 0 || p.tipo !== "ferramenta");
  const nPend = pendentes ?? lista?.pendentes ?? 0;

  return (
    <Tela>
      <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 14 }}>
        <T accessibilityRole="header" style={s.titulo}>
          Aprovações
        </T>
        <View accessibilityRole="tablist" style={s.seg}>
          {(
            [
              ["pendentes", nPend ? `Pendentes ${nPend}` : "Pendentes"],
              ["aprovadas", "Aprovadas"],
              ["recusadas", "Recusadas"],
            ] as [AbaAprovacoes, string][]
          ).map(([a, rotulo]) => (
            <Pressable
              key={a}
              accessibilityRole="tab"
              accessibilityState={{ selected: a === aba }}
              onPress={() => {
                setAba(a);
                setLista(null);
              }}
              style={[s.segItem, a === aba && s.segAtivo]}
            >
              <T style={[s.segTexto, a === aba && s.segTextoAtivo]}>{rotulo}</T>
            </Pressable>
          ))}
        </View>
        {comFrente && linhas.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={s.fichas}
            contentContainerStyle={s.fichasMiolo}
          >
            {linhas.map((l) => (
              <Ficha
                key={l.chave}
                rotulo={l.nome}
                n={l.n}
                ativa={l.chave === atual}
                aoTocar={() => setFiltro(l.chave)}
              />
            ))}
          </ScrollView>
        )}
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} style={{ marginHorizontal: 0 }} />
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ gap: 12, paddingTop: 12, paddingBottom: 24 }}
          refreshControl={
            <RefreshControl
              refreshing={puxando}
              onRefresh={async () => {
                setPuxando(true);
                await carregar();
                setPuxando(false);
              }}
            />
          }
        >
          {erro && <T style={e.lide}>{`Não deu certo: ${erro}`}</T>}
          {lista && !itens.length && (
            <T style={[e.lide, { marginHorizontal: 4 }]}>
              {aba === "pendentes"
                ? "Nada esperando por você. Quando a Alice quiser fazer algo em seu nome, o pedido aparece aqui."
                : "Nada nos últimos 30 dias."}
            </T>
          )}
          {grupos.map((g) => (
            <View key={g.chave} style={{ gap: 12 }}>
              {(comFrente || aba !== "pendentes") && (
                <T accessibilityRole="header" style={[e.h2, !comFrente && { marginTop: 18, marginHorizontal: 0 }]}>
                  {aba === "pendentes" ? `${g.titulo} · ${g.conta}` : g.titulo}
                </T>
              )}
              {g.itens.map((p) =>
                dadosFerramenta(p)?.acao ? (
                  <View key={`${p.id}-${p.atualizado_em}`} style={{ marginTop: -12 }}>
                    <AcaoNaFila
                      p={p}
                      api={api}
                      pcLigado={pcLigado}
                      aprovar={() => (dadosFerramenta(p)?.digital ? setAcao(p) : aprovarAcao(p))}
                      aprovarMexer={(o) => void aprovarAcao(p, o.confirmado_com, camposDoSim(o))}
                      editar={() => editar(p)}
                      fazer={fazer}
                      abrirConector={abrirConector}
                    />
                  </View>
                ) : p.tipo === "navegador" && p.aba === "pendentes" ? (
                  <CartaoNavegador
                    key={`${p.id}-${p.atualizado_em}`}
                    p={p}
                    abrir={() => abrirNav(p)}
                    seguir={abrirNav}
                    fazer={fazer}
                  />
                ) : dadosSegredo(p) && p.aba === "pendentes" ? (
                  <View key={`${p.id}-${p.atualizado_em}`} style={s.artigo}>
                    <EtiquetaDaFila icone="lock" rotulo={rotuloDoPedido(p)} meta={metaDoPedido(p, new Date(), true)} />
                    <PedidoDeSegredo p={p} api={api} pcLigado={pcLigado} fazer={fazer} />
                  </View>
                ) : p.tipo === "convite" ? (
                  <CartaoConvite
                    key={`${p.id}-${p.atualizado_em}`}
                    p={p}
                    aprovar={() => aprovar(p)}
                    detalhes={() => abrirConvite(p)}
                    fazer={fazer}
                    conectarDeNovo={() => abrirConector(String(p.dados?.conector ?? "google-agenda"))}
                  />
                ) : (
                  <Cartao
                    key={`${p.id}-${p.atualizado_em}`}
                    p={p}
                    aprovar={() => aprovar(p)}
                    editar={() => editar(p)}
                    fazer={fazer}
                    aoMesmoAssim={() => setConfirmando({ pedido: p })}
                  />
                ),
              )}
            </View>
          ))}
        </ScrollView>
      </View>
      {acao && (
        <FolhaDaAcao
          titulo={`${dadosFerramenta(acao)?.acao ?? "Aprovar"}?`}
          texto={dadosFerramenta(acao)?.curto ?? dadosFerramenta(acao)?.resumo ?? acao.texto}
          aoFechar={() => setAcao(null)}
          confirmar={(com) => {
            setAcao(null);
            return aprovarAcao(acao, com);
          }}
        />
      )}
      {confirmando && (
        <FolhaDigital
          c={confirmando}
          aoFechar={() => setConfirmando(null)}
          confirmar={(com) => {
            const { pedido, texto } = confirmando;
            setConfirmando(null);
            return fazer(() =>
              api.aprovar(pedido.id, {
                texto,
                mesmo_assim: !!pedido.desatualizado,
                confirmado_com: com,
                ...(pedido.arquivo ? { arquivo_visto: pedido.arquivo.sha256 } : {}),
              }),
            );
          }}
        />
      )}
    </Tela>
  );
}

function Cartao({
  p,
  aprovar,
  editar,
  fazer,
  aoMesmoAssim,
}: {
  p: Pedido;
  aprovar: () => void;
  editar: () => void;
  fazer: (a: () => Promise<unknown>) => Promise<void>;
  aoMesmoAssim: () => void;
}) {
  const { api } = useConexao() as Extract<ReturnType<typeof useConexao>, { fase: "pareado" }>;
  const falhou = p.estado === "falhou";
  const arq = p.arquivo;
  return (
    <View style={[e.cartao, falhou && { borderColor: "#F0A39C" }]}>
      <Etiqueta icone={ICONE_TIPO[p.tipo]} rotulo={rotuloDoPedido(p)} meta={metaDoPedido(p, new Date(), true)} />
      {p.aba === "pendentes" && p.tipo === "mensagem" && (
        <>
          {/* Como no design do celular: a linha só aparece quando há uma pergunta esperando resposta. */}
          {p.origem !== "pedido" && p.responde && !p.desatualizado && (
            <T style={e.pequeno}>Perguntou e você ainda não respondeu.</T>
          )}
          {p.desatualizado && (
            <Linha
              tom="warn"
              texto={`A conversa andou: ${p.desatualizado.nome} escreveu às ${hora(p.desatualizado.em)}${
                p.desatualizado.texto ? `: “${p.desatualizado.texto}”` : "."
              }`}
            />
          )}
          {p.responde && <Citacao nome={p.responde.nome} hora={hora(p.responde.em)} texto={p.responde.texto} />}
          <Rascunho texto={p.texto} apagado={!!p.desatualizado} />
          {temDoCofre(p.texto) && !p.desatualizado && <ComoVaiChegar p={p} api={api} />}
          {arq && <ArquivoNoPedido a={arq} />}
          {arq && !arq.existe ? (
            <>
              <T style={e.pequeno}>{FRASE_ARQUIVO_SUMIU}</T>
              <Btn rotulo="Recusar" onPress={() => fazer(() => api.recusar(p.id))} />
            </>
          ) : p.desatualizado ? (
            <View style={s.linhaBotoes}>
              <Btn rotulo="Recusar" style={{ flex: 1 }} onPress={() => fazer(() => api.recusar(p.id))} />
              <Btn rotulo="Enviar mesmo assim" tipo="texto" style={{ flex: 1 }} onPress={aoMesmoAssim} />
            </View>
          ) : (
            <>
              <Btn
                rotulo={arq?.mudou ? "Aprovar com a versão nova" : "Aprovar e enviar"}
                icone="finger"
                onPress={aprovar}
              />
              <View style={s.linhaBotoes}>
                <Btn rotulo="Editar" tipo="secundario" style={{ flex: 1 }} onPress={editar} />
                <Btn
                  rotulo="Recusar"
                  tipo="texto-perigo"
                  style={{ flex: 1 }}
                  onPress={() => fazer(() => api.recusar(p.id))}
                />
              </View>
            </>
          )}
        </>
      )}
      {p.aba === "pendentes" && p.tipo !== "mensagem" && (
        <>
          <Resumo p={p} />
          <View style={s.linhaBotoes}>
            <Btn rotulo={p.tipo === "frente" ? "Criar a frente" : "Aprovar"} style={{ flex: 1 }} onPress={aprovar} />
            <Btn
              rotulo="Recusar"
              tipo="texto-perigo"
              style={{ paddingHorizontal: 10 }}
              onPress={() => fazer(() => api.recusar(p.id))}
            />
          </View>
        </>
      )}
      {p.aba === "aprovadas" && (
        <>
          {p.tipo === "mensagem" ? <Comparado p={p} /> : <Resumo p={p} />}
          {arq && <ArquivoNoPedido a={{ ...arq, mudou: false }} />}
          {falhou ? (
            <>
              <Linha
                tom="bad"
                texto={`Não saiu: ${p.falha ?? "o envio falhou"} às ${hora(p.atualizado_em)}.${
                  p.expira_em ? ` A aprovação vale até ${hora(p.expira_em)} e cai se a conversa andar antes.` : ""
                }`}
              />
              <View style={s.linhaBotoes}>
                <Btn rotulo="Tentar agora" style={{ flex: 1 }} onPress={() => fazer(() => api.tentarEnvio(p.id))} />
                <Btn
                  rotulo="Cancelar envio"
                  tipo="texto-perigo"
                  style={{ flex: 1 }}
                  onPress={() => fazer(() => api.cancelarEnvio(p.id))}
                />
              </View>
            </>
          ) : (
            <View style={s.metas}>
              {p.tipo === "mensagem" ? (
                <Pilula rotulo={ENTREGA[p.entrega ?? "enviada"]} tom="ok" icone="ticks" />
              ) : (
                <Pilula rotulo={p.estado === "aprovada" ? "Saindo" : "Feito"} tom="ok" icone="check" />
              )}
              {p.editado && <Pilula rotulo="Editada por você" tom="blue" icone="pen" />}
              {!p.editado && <T style={e.pequeno}>{ondeAprovou(p).replace("Aprovada por você no", "Aprovada no")}</T>}
            </View>
          )}
        </>
      )}
      {p.aba === "recusadas" && (
        <>
          {p.tipo === "mensagem" ? <Rascunho texto={semMarcas(p.texto)} apagado /> : <Resumo p={p} />}
          {p.motivo && <T style={s.paragrafo}>{`Seu motivo: ${p.motivo}`}</T>}
          {p.estado === "cancelada" ? (
            <Linha
              tom="warn"
              texto={"A conversa andou antes do envio. A Alice cancelou a aprovação e não enviou nada."}
            />
          ) : (
            p.nota && <T style={e.pequeno}>{p.nota}</T>
          )}
          {p.estado !== "descartada" && p.tipo !== "segredo" && p.tipo !== "navegador" && (
            <Btn rotulo="Reabrir como rascunho" tipo="secundario" onPress={() => fazer(() => api.reabrir(p.id))} />
          )}
        </>
      )}
    </View>
  );
}

/** O resumo com os nomes em negrito, como no design ("Criar o evento **Almoço de Natal**, dia 24..."). */
function Resumo({ p }: { p: Pedido }) {
  return (
    <T style={s.paragrafo}>
      {negritos(resumo(p)).map((x, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: pedaços fixos de um texto
        <T key={i} style={x.forte ? { fontFamily: fonte.sansForte } : undefined}>
          {x.texto}
        </T>
      ))}
    </T>
  );
}

function Comparado({ p }: { p: Pedido }) {
  if (!p.editado) return <Rascunho texto={semMarcas(p.texto)} />;
  return (
    <View style={e.rascunho}>
      <T style={{ fontFamily: fonte.serif, fontSize: 17, lineHeight: 26 }}>
        {comparar(semMarcas(p.texto_alice), semMarcas(p.texto)).map((t, i) => (
          <T
            // biome-ignore lint/suspicious/noArrayIndexKey: trechos na ordem do texto
            key={i}
            style={[
              { fontFamily: fonte.serif, fontSize: 17, lineHeight: 26 },
              t.tipo === "tirou" && s.tirou,
              t.tipo === "pos" && s.pos,
            ]}
          >
            {t.texto}
          </T>
        ))}
      </T>
    </View>
  );
}

function Linha({ tom, texto }: { tom: "warn" | "bad"; texto: string }) {
  const c = tom === "bad" ? "#7A1A14" : "#5C3A00";
  return (
    <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
      <View style={{ marginTop: 2 }}>
        <Desenho n="alert" t={18} c={c} e={2} />
      </View>
      <T style={{ flex: 1, fontSize: 14, lineHeight: 21, color: c }}>{texto}</T>
    </View>
  );
}

const s = StyleSheet.create({
  titulo: { fontFamily: fonte.serif, fontSize: 30, lineHeight: 36 },
  seg: { flexDirection: "row", gap: 4, marginTop: 14, borderBottomWidth: 1, borderBottomColor: cor.linha },
  segItem: {
    paddingHorizontal: 12,
    minHeight: 44,
    justifyContent: "center",
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
  },
  segAtivo: { borderBottomColor: cor.ultramar },
  segTexto: { fontSize: 15, fontFamily: fonte.sansMedia, color: cor.nevoa },
  segTextoAtivo: { fontFamily: fonte.sansForte, color: cor.tinta },
  fichas: { flexGrow: 0, marginTop: 12 },
  fichasMiolo: { gap: 8 },
  artigo: {
    marginTop: -12,
    paddingTop: 18,
    paddingBottom: 20,
    gap: 11,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  linhaBotoes: { flexDirection: "row", gap: 8 },
  paragrafo: { fontSize: 15, lineHeight: 22 },
  metas: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  tirou: {
    backgroundColor: "#FCE8E6",
    color: "#7A1A14",
    textDecorationLine: "line-through",
    textDecorationColor: "#B3261E",
  },
  pos: { backgroundColor: "#E3F4EA", color: "#14532F" },
});
