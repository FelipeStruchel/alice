/** Aprovações no celular: pendentes, aprovadas e recusadas, com a digital para mensagens em seu nome. */
import * as LocalAuthentication from "expo-local-authentication";
import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  type AbaAprovacoes,
  agrupar,
  comparar,
  dadosNav,
  filtrar,
  filtroDeFrentes,
  hora,
  type ListaAprovacoes,
  metaDoPedido,
  negritos,
  ondeAprovou,
  type Pedido,
  ROTULO_TIPO,
  semMarcas,
  tituloDaAcao,
} from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn, Citacao, Desenho, Etiqueta, e, Ficha, Pilula, Rascunho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";
import { CartaoNavegador } from "./Navegador";

const ICONE_TIPO = {
  mensagem: "chat",
  ferramenta: "cal",
  segredo: "lock",
  frente: "frentes",
  navegador: "globe",
} as const;
const ENTREGA = { enviada: "Enviada", entregue: "Entregue", lida: "Lida" } as const;

type Props = { editar: (p: Pedido) => void; abrirNav: (p: Pedido) => void; aoMudar: () => void; recarregar: number };

/** Para quem a mensagem vai, na folha da digital. */
export type Confirmacao = { pedido: Pedido; texto?: string };

export function Aprovacoes({ editar, abrirNav, aoMudar, recarregar }: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [aba, setAba] = useState<AbaAprovacoes>("pendentes");
  const [lista, setLista] = useState<ListaAprovacoes | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("todas");
  const [pendentes, setPendentes] = useState<number | null>(null);
  const [confirmando, setConfirmando] = useState<Confirmacao | null>(null);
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
    // Mensagem em seu nome e segredo pedem a digital (ou o PIN do celular). O resto vai direto.
    if (p.tipo === "mensagem" || p.tipo === "segredo") setConfirmando({ pedido: p });
    else fazer(() => api.aprovar(p.id));
  };

  const itens = lista?.itens ?? [];
  const linhas = aba === "pendentes" ? filtroDeFrentes(itens) : [];
  const atual = linhas.some((l) => l.chave === filtro) ? filtro : "todas";
  const grupos = agrupar(aba === "pendentes" ? filtrar(itens, atual) : itens, aba === "pendentes" ? "frente" : "data");
  const nPend = pendentes ?? lista?.pendentes ?? 0;

  return (
    <Tela>
      <View style={{ flex: 1, paddingHorizontal: 16, paddingTop: 12 }}>
        <T accessibilityRole="header" style={e.titulo}>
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
        {linhas.length > 1 && (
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
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        <ScrollView
          style={{ flex: 1, marginTop: 12 }}
          contentContainerStyle={{ gap: 12, paddingBottom: 24 }}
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
              <T accessibilityRole="header" style={e.h2}>
                {aba === "pendentes" ? `${g.titulo} · ${g.conta}` : g.titulo}
              </T>
              {g.itens.map((p) =>
                p.tipo === "navegador" && p.aba === "pendentes" ? (
                  <CartaoNavegador key={`${p.id}-${p.atualizado_em}`} p={p} abrir={() => abrirNav(p)} fazer={fazer} />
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
      {confirmando && (
        <FolhaDigital
          c={confirmando}
          aoFechar={() => setConfirmando(null)}
          confirmar={(com) => {
            const { pedido, texto } = confirmando;
            setConfirmando(null);
            return fazer(() =>
              api.aprovar(pedido.id, { texto, mesmo_assim: !!pedido.desatualizado, confirmado_com: com }),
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
  return (
    <View style={[e.cartao, falhou && { borderColor: "#F0A39C" }]}>
      <Etiqueta icone={ICONE_TIPO[p.tipo]} rotulo={ROTULO_TIPO[p.tipo]} meta={metaDoPedido(p, new Date(), true)} />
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
          {p.desatualizado ? (
            <View style={s.linhaBotoes}>
              <Btn rotulo="Recusar" style={{ flex: 1 }} onPress={() => fazer(() => api.recusar(p.id))} />
              <Btn rotulo="Enviar mesmo assim" tipo="texto" style={{ flex: 1 }} onPress={aoMesmoAssim} />
            </View>
          ) : (
            <>
              <Btn rotulo="Aprovar e enviar" icone="finger" onPress={aprovar} />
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

const resumo = (p: Pedido) => {
  const nav = dadosNav(p);
  if (nav)
    return nav.pedido === "hand_off"
      ? `Entrar na sua conta em **${nav.dominio}**`
      : `${tituloDaAcao(nav)} em **${nav.dominio}**`;
  const r = typeof p.dados?.resumo === "string" ? p.dados.resumo : "";
  if (r) return r;
  if (p.tipo === "frente") return `Criar a frente ${typeof p.dados?.nome === "string" ? p.dados.nome : p.texto}.`;
  return p.texto;
};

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

/** A folha da digital: "Enviar do seu número?" com a mensagem, o sensor e o PIN como alternativa. */
export function FolhaDigital({
  c,
  aoFechar,
  confirmar,
}: {
  c: Confirmacao;
  aoFechar: () => void;
  confirmar: (com: "digital" | "pin") => Promise<void>;
}) {
  const baixo = useSafeAreaInsets().bottom;
  const [aviso, setAviso] = useState<string | null>(null);
  const p = c.pedido;
  const segredo = p.tipo === "segredo";

  const pedir = useCallback(
    async (pin: boolean) => {
      try {
        const temDigital =
          (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
        if (!pin && !temDigital) {
          setAviso("Este celular não tem digital cadastrada. Use o PIN do celular.");
          return;
        }
        const r = await LocalAuthentication.authenticateAsync({
          promptMessage: segredo ? "Confirme para liberar o segredo" : `Confirme para enviar para ${p.destino}`,
          cancelLabel: "Cancelar",
          disableDeviceFallback: !pin,
          fallbackLabel: "Usar o PIN do celular",
        });
        if (r.success) await confirmar(pin ? "pin" : "digital");
        else if (r.error !== "user_cancel" && r.error !== "system_cancel") setAviso("Não confirmou. Tente de novo.");
      } catch {
        setAviso("Não consegui abrir a confirmação. Tente de novo.");
      }
    },
    [confirmar, p.destino, segredo],
  );

  // Abre pedindo a digital na hora, como no design: a folha mostra o que vai sair enquanto o sensor espera.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pede uma vez ao abrir
  useEffect(() => {
    pedir(false);
  }, []);

  return (
    <Modal transparent animationType="slide" onRequestClose={aoFechar}>
      <Pressable style={s.veu} onPress={aoFechar} accessibilityLabel="Fechar" />
      <View accessibilityViewIsModal style={[s.folha, { paddingBottom: Math.max(baixo, 16) + 16 }]}>
        <View style={s.alca} />
        <T accessibilityRole="header" style={s.folhaTitulo}>
          {segredo ? "Liberar o segredo?" : "Enviar do seu número?"}
        </T>
        <T style={s.folhaSub}>{segredo ? resumo(p).replaceAll("**", "") : `Para ${p.destino}, pelo WhatsApp`}</T>
        {!segredo && <T style={s.folhaTexto}>{semMarcas(c.texto ?? p.texto)}</T>}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Confirmar com a digital"
          onPress={() => pedir(false)}
          style={s.sensor}
        >
          <Desenho n="finger" t={40} c={cor.ultramar} e={1.6} />
        </Pressable>
        <T style={s.toque}>Toque no sensor para confirmar</T>
        {aviso && <T style={[e.pequeno, { textAlign: "center", marginTop: 4 }]}>{aviso}</T>}
        <Pressable accessibilityRole="button" onPress={() => pedir(true)} style={s.pin}>
          <T style={s.pinTexto}>Usar o PIN do celular</T>
        </Pressable>
        <Btn rotulo="Cancelar" tipo="secundario" style={{ alignSelf: "stretch" }} onPress={aoFechar} />
        <T style={s.rodape}>A digital é pedida para mensagens em seu nome e para liberar segredos.</T>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  seg: {
    flexDirection: "row",
    backgroundColor: cor.linhaSuave,
    borderRadius: 12,
    padding: 3,
    marginTop: 14,
    marginHorizontal: 4,
  },
  segItem: { flex: 1, borderRadius: 9, minHeight: 38, alignItems: "center", justifyContent: "center" },
  segAtivo: {
    backgroundColor: cor.branco,
    shadowColor: cor.tinta,
    shadowOpacity: 0.12,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segTexto: { fontSize: 14, fontFamily: fonte.sansMedia, color: cor.apoio },
  segTextoAtivo: { fontFamily: fonte.sansForte, color: cor.tinta },
  fichas: { flexGrow: 0, marginTop: 12 },
  fichasMiolo: { gap: 8, paddingHorizontal: 4 },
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
  veu: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(27,31,59,0.55)" },
  folha: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: cor.branco,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 12,
    paddingHorizontal: 24,
    alignItems: "center",
  },
  alca: { width: 40, height: 5, borderRadius: 3, backgroundColor: cor.linha },
  folhaTitulo: { marginTop: 18, fontFamily: fonte.serif, fontSize: 26, lineHeight: 31, textAlign: "center" },
  folhaSub: { marginTop: 6, fontSize: 14, color: cor.nevoa, textAlign: "center" },
  folhaTexto: {
    marginTop: 14,
    alignSelf: "stretch",
    fontFamily: fonte.serif,
    fontSize: 17,
    lineHeight: 26,
    backgroundColor: cor.papel,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  sensor: {
    marginTop: 22,
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: "#E6E7FB",
    alignItems: "center",
    justifyContent: "center",
  },
  toque: { marginTop: 10, fontSize: 16, fontFamily: fonte.sansForte },
  pin: { marginTop: 4, minHeight: 44, justifyContent: "center" },
  pinTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia, textDecorationLine: "underline" },
  rodape: { marginTop: 12, fontSize: 12, lineHeight: 18, color: cor.nevoa, textAlign: "center" },
});
