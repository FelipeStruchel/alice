/** A lista de conversas: busca, fixadas e as outras por dia e por mês. Quadros 11, 14 e 18 do canvas "Alice: buscar,
 * renomear e fixar conversas". Com o PC desligado, vale a lista guardada neste celular. */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type GestureResponderEvent,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  agruparConversas,
  type Conversa,
  dataCurta,
  dataDaConversa,
  FRASES_CONVERSAS,
  fixadasAMostra,
  horaCurta,
  nomeDaConversa,
} from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Desenho } from "../componentes/aprov";
import { estilos as base, EstadoDoPc, T } from "../componentes/base";
import { semMarcas } from "../componentes/frentes";
import { Logo, Mais } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { BarraDasConversas, useDasConversas } from "../conversas/contexto";
import { NaoDeu, Ossos } from "../conversas/pecas";
import { cor, fonte } from "../tema";
import { estadoDoPc } from "./NovaConversa";

/** Dentro de Hoje e Ontem basta a hora. */
const quando = (iso: string, agora: Date) => {
  const d = dataCurta(iso, agora);
  return d === "hoje" || d === "ontem" ? horaCurta(iso) : d;
};

export function Conversas({
  abrir,
  nova,
  procurar,
}: {
  abrir: (c: Conversa) => void;
  nova: () => void;
  procurar: () => void;
}) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { estado, canal } = conexao;
  const { lista, erro, sabe, guardadaEm, pcLigado, recarregar, trazerMais, trazendo, abrirFolha } = useDasConversas();
  const [puxando, setPuxando] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  useEffect(() => {
    if (pcLigado) void recarregar();
  }, [pcLigado, recarregar]);

  const agora = new Date();
  const { fixadas, grupos } = agruparConversas(lista ?? [], agora);
  const deQuando = guardadaEm
    ? `Esta é a lista de ${dataDaConversa(guardadaEm, agora)}, às ${horaCurta(guardadaEm)}.`
    : undefined;
  const segurar = (c: Conversa) => (sabe ? () => abrirFolha({ id: c.id, modo: "acoes" }) : undefined);

  return (
    <Tela>
      <ScrollView
        scrollEnabled={!arrastando}
        contentContainerStyle={estilos.conteudo}
        scrollEventThrottle={64}
        onScroll={({ nativeEvent: e }) => {
          if (e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 400) trazerMais();
        }}
        refreshControl={
          <RefreshControl
            refreshing={puxando}
            onRefresh={() => {
              setPuxando(true);
              recarregar().finally(() => setPuxando(false));
            }}
          />
        }
      >
        <View style={estilos.topo}>
          <Logo largura={30} />
          <T style={estilos.marca}>alice</T>
          <Pressable accessibilityRole="button" accessibilityLabel="Nova conversa" onPress={nova} style={estilos.nova}>
            <Mais tamanho={22} cor={cor.branco} espessura={2} />
          </Pressable>
        </View>
        <T accessibilityRole="header" style={[base.titulo, { marginTop: 8 }]}>
          Conversas
        </T>
        <View style={{ marginTop: 4 }}>
          <EstadoDoPc
            texto={pcLigado ? "PC de casa conectado · ponta a ponta" : estadoDoPc(estado)}
            ligado={pcLigado}
          />
        </View>
        {sabe && (
          <Pressable accessibilityRole="button" onPress={procurar} style={estilos.procurar}>
            <Desenho n="search" t={20} c={cor.nevoa} e={2} />
            <T style={estilos.procurarTexto}>Procurar conversa</T>
          </Pressable>
        )}
        <AvisoDoPc
          estado={estado}
          tentarAgora={() => canal.tentarAgora()}
          texto={deQuando && `${deQuando} A Alice responde quando ele voltar.`}
          esperando={deQuando}
          style={estilos.aviso}
        />
        {pcLigado && erro && (
          <View style={{ marginTop: 14 }}>
            <NaoDeu titulo="Não consegui abrir a lista." tentar={() => void recarregar()} />
          </View>
        )}
        {pcLigado && !lista && !erro && <Ossos rotulo="Abrindo as conversas" />}
        {pcLigado && lista && !lista.length && !erro && <T style={estilos.vazio}>{FRASES_CONVERSAS.nenhuma}</T>}
        {fixadas.length > 0 && (
          <Fixadas fixadas={fixadas} agora={agora} abrir={abrir} segurar={segurar} aoArrastar={setArrastando} />
        )}
        {grupos.map((g, i) => (
          <View key={g.nome}>
            <T accessibilityRole="header" style={[estilos.secao, { marginTop: i || fixadas.length ? 18 : 14 }]}>
              {g.nome}
            </T>
            {g.itens.map((c) => (
              <Item key={c.id} c={c} agora={agora} abrir={() => abrir(c)} segurar={segurar(c)} />
            ))}
          </View>
        ))}
        {trazendo && (
          <T accessibilityLiveRegion="polite" style={estilos.trazendo}>
            {FRASES_CONVERSAS.trazendo}
          </T>
        )}
      </ScrollView>
      <BarraDasConversas />
    </Tela>
  );
}

/** Segurar o dedo também está na lista de ações de quem usa a tela falada. */
const comFolha = (segurar?: () => void) =>
  segurar && {
    accessibilityHint: "Segure para fixar ou renomear",
    accessibilityActions: [{ name: "longpress", label: "Fixar ou renomear" }],
    onAccessibilityAction: segurar,
  };

function Item({ c, agora, abrir, segurar }: { c: Conversa; agora: Date; abrir: () => void; segurar?: () => void }) {
  const frente = c.frentes?.[0];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={abrir}
      onLongPress={segurar}
      delayLongPress={350}
      {...comFolha(segurar)}
      style={({ pressed }) => [estilos.item, pressed && estilos.apertado]}
    >
      <View style={estilos.linha}>
        <T numberOfLines={1} style={estilos.nome}>
          {nomeDaConversa(c)}
        </T>
        <T style={estilos.hora}>{quando(c.atualizada_em, agora)}</T>
      </View>
      {c.ultima ? (
        <T numberOfLines={1} style={estilos.previa}>
          {semMarcas(c.ultima)}
        </T>
      ) : null}
      {frente && (
        <View style={estilos.frente}>
          <T style={estilos.frenteTexto}>{frente.nome}</T>
        </View>
      )}
    </Pressable>
  );
}

/** Cinco à mostra. Segurar e soltar abre a folha; segurar e arrastar muda a ordem. */
function Fixadas({
  fixadas,
  agora,
  abrir,
  segurar,
  aoArrastar,
}: {
  fixadas: Conversa[];
  agora: Date;
  abrir: (c: Conversa) => void;
  segurar: (c: Conversa) => (() => void) | undefined;
  aoArrastar: (sim: boolean) => void;
}) {
  const { mover, pcLigado } = useDasConversas();
  const [todas, setTodas] = useState(false);
  const aMostra = fixadasAMostra(fixadas, null, todas);
  /** a que está no dedo, de onde saiu e quanto andou */
  const [dedo, setDedo] = useState<{ id: string; de: number; dy: number } | null>(null);
  const agoraNoDedo = useRef(dedo);
  const altura = useRef(ALTURA);
  const saiu = useRef(0);
  const por = (d: typeof dedo) => {
    agoraNoDedo.current = d;
    setDedo(d);
    aoArrastar(!!d);
  };
  const paraOnde = (d: { de: number; dy: number }) =>
    Math.max(0, Math.min(aMostra.length - 1, d.de + Math.round(d.dy / altura.current)));
  const vivo = useRef({ por, paraOnde, mover, aMostra });
  vivo.current = { por, paraOnde, mover, aMostra };
  const gesto = useMemo(() => {
    const levar = (_: GestureResponderEvent, g: { dy: number }) => {
      const d = agoraNoDedo.current;
      if (!d || Math.abs(g.dy) <= 4) return false;
      agoraNoDedo.current = { ...d, dy: g.dy }; // já saiu do lugar: soltar não abre mais a folha
      saiu.current = g.dy; // ao pegar o gesto, a conta do sistema recomeça do zero
      return true;
    };
    const soltar = () => {
      const d = agoraNoDedo.current;
      vivo.current.por(null);
      if (!d) return;
      const para = vivo.current.paraOnde(d);
      if (para !== d.de) vivo.current.mover(vivo.current.aMostra[d.de], para);
    };
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: levar,
      onPanResponderMove: (_, g) => {
        const d = agoraNoDedo.current;
        if (d) vivo.current.por({ ...d, dy: saiu.current + g.dy });
      },
      onPanResponderRelease: soltar,
      onPanResponderTerminate: () => vivo.current.por(null),
      onPanResponderTerminationRequest: () => false,
    });
  }, []);
  const para = dedo && paraOnde(dedo);
  return (
    <View>
      <View style={estilos.cabecaFixadas}>
        <Desenho n="alfinete" t={14} c={cor.nevoa} e={2} />
        <T accessibilityRole="header" style={estilos.secaoTexto}>
          Fixadas
        </T>
      </View>
      <View {...gesto.panHandlers}>
        {aMostra.map((c, i) => {
          const abrirFolha = segurar(c);
          const noDedo = dedo?.id === c.id;
          // as outras abrem espaço para a que ele está levando
          const passo =
            dedo && para !== null && !noDedo
              ? (i > dedo.de && i <= para ? -1 : i < dedo.de && i >= para ? 1 : 0) * altura.current
              : 0;
          return (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              onPress={() => abrir(c)}
              onLongPress={
                abrirFolha && (() => (pcLigado && aMostra.length > 1 ? por({ id: c.id, de: i, dy: 0 }) : abrirFolha()))
              }
              delayLongPress={350}
              onPressOut={() => {
                // soltou sem arrastar
                if (agoraNoDedo.current?.dy !== 0) return;
                por(null);
                abrirFolha?.();
              }}
              {...comFolha(abrirFolha)}
              onLayout={(e) => {
                altura.current = e.nativeEvent.layout.height || ALTURA;
              }}
              style={({ pressed }) => [
                estilos.fixada,
                pressed && !dedo && estilos.apertado,
                noDedo
                  ? [estilos.noDedo, { transform: [{ translateY: dedo.dy }] }]
                  : { transform: [{ translateY: passo }] },
              ]}
            >
              <T numberOfLines={1} style={estilos.nome}>
                {nomeDaConversa(c)}
              </T>
              <T style={estilos.hora}>
                {dataCurta(c.atualizada_em, agora) === "hoje"
                  ? horaCurta(c.atualizada_em)
                  : dataCurta(c.atualizada_em, agora)}
              </T>
            </Pressable>
          );
        })}
      </View>
      {fixadas.length > aMostra.length || todas ? (
        <Pressable accessibilityRole="button" onPress={() => setTodas(!todas)} style={estilos.outras}>
          <T style={estilos.outrasTexto}>
            {todas ? "Mostrar menos" : `Mostrar as outras ${fixadas.length - aMostra.length}`}
          </T>
          <Desenho n={todas ? "up" : "down"} t={16} c={cor.ultramar} e={2.2} />
        </Pressable>
      ) : null}
    </View>
  );
}

const ALTURA = 45;
const estilos = StyleSheet.create({
  conteudo: { paddingTop: 8, paddingHorizontal: 20, paddingBottom: 72 },
  topo: { flexDirection: "row", alignItems: "center", gap: 10 },
  marca: { fontFamily: fonte.serifItalica, fontSize: 24, lineHeight: 26 },
  nova: {
    marginLeft: "auto",
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: cor.ultramar,
    alignItems: "center",
    justifyContent: "center",
  },
  procurar: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 12,
    backgroundColor: cor.branco,
  },
  procurarTexto: { color: cor.nevoa },
  aviso: { marginHorizontal: 0, marginTop: 14 },
  vazio: { marginTop: 14, marginHorizontal: 4, fontSize: 15, lineHeight: 23, color: cor.apoio },
  secao: { marginHorizontal: 4, fontSize: 13, lineHeight: 18, fontFamily: fonte.sansForte, color: cor.nevoa },
  secaoTexto: { fontSize: 13, lineHeight: 18, fontFamily: fonte.sansForte, color: cor.nevoa },
  cabecaFixadas: { marginTop: 14, marginHorizontal: 4, flexDirection: "row", alignItems: "center", gap: 6 },
  fixada: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: ALTURA,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  noDedo: {
    zIndex: 1,
    backgroundColor: cor.branco,
    borderRadius: 10,
    borderBottomColor: "transparent",
    shadowColor: cor.tinta,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  outras: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 4 },
  outrasTexto: { fontSize: 15, fontFamily: fonte.sansForte, color: cor.ultramar },
  item: { gap: 3, paddingVertical: 11, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: cor.linha },
  apertado: { backgroundColor: cor.linhaSuave },
  linha: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  nome: { flex: 1, fontSize: 16, lineHeight: 20, fontFamily: fonte.sansForte },
  hora: { fontSize: 13, color: cor.nevoa },
  previa: { fontFamily: fonte.serif, fontSize: 16, lineHeight: 22, color: cor.apoio },
  frente: {
    alignSelf: "flex-start",
    marginTop: 2,
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: cor.linhaSuave,
  },
  frenteTexto: { fontSize: 12, fontFamily: fonte.sansForte, color: cor.apoio },
  trazendo: { marginTop: 14, textAlign: "center", fontSize: 14, color: cor.nevoa },
});
