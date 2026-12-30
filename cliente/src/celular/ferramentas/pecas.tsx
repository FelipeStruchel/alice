/** Peças das telas de ferramentas do celular (canvas "Alice: ferramentas, cofre e mexer no PC", 30/12/2026). */
import { Pressable, StyleSheet, View } from "react-native";
import { type NomeDesenho, pedacosDoResumo } from "../../nucleo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";

/** **forte** e ~~riscado~~; o resto é só texto, venha de onde vier. */
export function Resumo({ texto, style }: { texto: string; style?: object }) {
  return (
    <T style={[f.resumo, style]}>
      {pedacosDoResumo(texto).map((p, i) => (
        <T
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          key={i}
          style={[
            f.resumo,
            style,
            p.jeito === "forte" && { fontFamily: fonte.sansForte },
            p.jeito === "riscado" && { textDecorationLine: "line-through", color: cor.nevoa },
          ]}
        >
          {p.texto}
        </T>
      ))}
    </T>
  );
}

const TOM = {
  warn: { fundo: "#FDF3DC", borda: "#E9C46A", texto: "#4F3300", icone: "#8A5200" },
  bad: { fundo: "#FCE8E6", borda: "#EFA9A3", texto: "#6E1812", icone: cor.apagar },
  ok: { fundo: "#E3F4EA", borda: "#A8DCBE", texto: "#14472B", icone: cor.verde },
} as const;
export function Nota({
  tom = "warn",
  texto,
  children,
}: {
  tom?: keyof typeof TOM;
  /** com **forte** */
  texto: string;
  children?: React.ReactNode;
}) {
  const t = TOM[tom];
  return (
    <View
      accessibilityRole={tom === "bad" ? "alert" : undefined}
      style={[f.nota, { backgroundColor: t.fundo, borderColor: t.borda }]}
    >
      <View style={{ marginTop: 1 }}>
        <Desenho n={tom === "ok" ? "check" : "alert"} t={20} c={t.icone} e={2} />
      </View>
      <View style={{ flex: 1, gap: 10 }}>
        <Resumo texto={texto} style={[f.notaTexto, { color: t.texto }]} />
        {children}
      </View>
    </View>
  );
}

export function Etiqueta({ icone, rotulo, meta }: { icone: NomeDesenho; rotulo: string; meta: string }) {
  return (
    <View style={f.etiqueta}>
      <View style={f.tipo}>
        <Desenho n={icone} t={14} e={2} />
        <T style={f.tipoTexto}>{rotulo}</T>
      </View>
      <T style={f.pequeno}>{meta}</T>
    </View>
  );
}

export function Marcar({
  rotulo,
  ligado,
  aoMudar,
}: {
  rotulo: string;
  ligado: boolean;
  aoMudar: (v: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: ligado }}
      accessibilityLabel={rotulo}
      onPress={() => aoMudar(!ligado)}
      style={f.marcar}
    >
      <View style={[f.caixinha, ligado && f.caixinhaLigada]}>
        {ligado && <Desenho n="check" t={16} c={cor.branco} e={2.4} />}
      </View>
      <T style={f.marcarTexto}>{rotulo}</T>
    </Pressable>
  );
}

/** O topo com o caminho de volta e o título grande. */
export function Topo({ volta, titulo, aoVoltar }: { volta: string; titulo: string; aoVoltar: () => void }) {
  return (
    <View style={f.topo}>
      <Pressable accessibilityRole="button" onPress={aoVoltar} style={f.volta}>
        <Desenho n="back" t={22} c={cor.ultramar} e={2} />
        <T style={f.voltaTexto}>{volta}</T>
      </Pressable>
      <T accessibilityRole="header" style={f.titulo}>
        {titulo}
      </T>
    </View>
  );
}

/** O topo das telas de editar: Cancelar, o título no meio. */
export function TopoDeEditar({ titulo, volta, aoVoltar }: { titulo: string; volta: string; aoVoltar: () => void }) {
  return (
    <View style={f.barraTopo}>
      <Pressable accessibilityRole="button" onPress={aoVoltar} style={f.barraLado}>
        <T style={f.barraVolta}>{volta}</T>
      </Pressable>
      <T accessibilityRole="header" numberOfLines={1} style={f.barraTitulo}>
        {titulo}
      </T>
      <View style={{ width: 84 }} />
    </View>
  );
}

export function Cab({ titulo, conta }: { titulo: string; conta?: string }) {
  return (
    <View style={f.cab}>
      <T accessibilityRole="header" style={f.cabTitulo}>
        {titulo}
      </T>
      {conta !== undefined && <T style={f.pequeno}>{conta}</T>}
    </View>
  );
}

export function Vazio({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <View style={{ gap: 14, marginTop: 20 }}>
      <T accessibilityRole="header" style={f.vazioTitulo}>
        {titulo}
      </T>
      <T style={f.texto}>{texto}</T>
    </View>
  );
}

export function Abrindo() {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Abrindo" style={{ gap: 12, marginTop: 24 }}>
      {(["44%", "88%", "66%", "80%"] as const).map((w) => (
        <View key={w} style={{ height: 14, borderRadius: 7, backgroundColor: "#E1E3F1", width: w }} />
      ))}
    </View>
  );
}

export function NaoAbriu({ texto, tentar }: { texto: string; tentar: () => void }) {
  return (
    <View style={{ marginTop: 20 }}>
      <Nota tom="bad" texto={texto}>
        <Btn rotulo="Tentar de novo" tipo="secundario" style={{ alignSelf: "flex-start" }} onPress={tentar} />
      </Nota>
    </View>
  );
}

export const f = StyleSheet.create({
  resumo: { fontSize: 17, lineHeight: 24.6 },
  nota: { flexDirection: "row", gap: 12, borderWidth: 1, borderRadius: 12, paddingVertical: 13, paddingHorizontal: 16 },
  notaTexto: { fontSize: 15, lineHeight: 22.5 },
  etiqueta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 6 },
  tipo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: cor.linhaSuave,
    borderRadius: 6,
    paddingVertical: 2,
    paddingLeft: 8,
    paddingRight: 10,
  },
  tipoTexto: { fontSize: 13, fontFamily: fonte.sansForte },
  pequeno: { fontSize: 14, lineHeight: 21.7, color: cor.nevoa },
  texto: { fontSize: 15, lineHeight: 23.3, color: cor.apoio },
  marcar: { flexDirection: "row", gap: 12, alignItems: "flex-start", minHeight: 44 },
  caixinha: {
    width: 20,
    height: 20,
    marginTop: 1,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: cor.nevoa,
    backgroundColor: cor.branco,
    alignItems: "center",
    justifyContent: "center",
  },
  caixinhaLigada: { backgroundColor: cor.ultramar, borderColor: cor.ultramar },
  marcarTexto: { flex: 1, fontSize: 15, lineHeight: 21.8 },
  topo: { paddingHorizontal: 20, paddingTop: 6 },
  volta: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44, marginLeft: -6 },
  voltaTexto: { color: cor.ultramar, fontSize: 16, fontFamily: fonte.sansMedia },
  titulo: { fontFamily: fonte.serif, fontSize: 30, lineHeight: 36 },
  barraTopo: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  barraLado: { width: 84, minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  barraVolta: { color: cor.ultramar, fontSize: 16, fontFamily: fonte.sansForte },
  barraTitulo: { flex: 1, textAlign: "center", fontSize: 17, fontFamily: fonte.sansForte },
  cab: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    marginTop: 20,
    paddingBottom: 7,
    borderBottomWidth: 1,
    borderBottomColor: cor.linhaForte,
  },
  cabTitulo: { flex: 1, fontSize: 17, fontFamily: fonte.sansForte },
  vazioTitulo: { fontSize: 17, lineHeight: 23, fontFamily: fonte.sansForte },
  linha: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 12 },
  divisa: { borderBottomWidth: 1, borderBottomColor: cor.linha },
  linhaTitulo: { fontSize: 16, lineHeight: 21.6, fontFamily: fonte.sansForte },
  linhaSub: { fontSize: 14, lineHeight: 20.3, color: cor.nevoa, marginTop: 1 },
  tirar: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4, marginVertical: -8 },
  tirarTexto: { color: cor.apagar, fontSize: 14, fontFamily: fonte.sansForte },
  link: {
    color: cor.ultramar,
    fontSize: 14,
    fontFamily: fonte.sansMedia,
    textDecorationLine: "underline",
  },
  botoes: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  rotulo: { fontSize: 14, fontFamily: fonte.sansForte, marginBottom: 5 },
  campo: {
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 44,
    backgroundColor: cor.branco,
    color: cor.tinta,
    fontSize: 16,
    fontFamily: fonte.sans,
  },
  campoMudou: { borderColor: cor.ultramar },
  campoRuim: { borderColor: cor.apagar },
  pe: {
    paddingTop: 12,
    paddingHorizontal: 20,
    backgroundColor: cor.papel,
    borderTopWidth: 1,
    borderTopColor: cor.linha,
    gap: 8,
  },
});
