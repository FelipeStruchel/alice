/** Peças das telas de Aprovações e WhatsApp do celular (etapa 5), no estilo do design aprovado. */
import { Pressable, type PressableProps, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { DESENHOS, type NomeDesenho } from "../../nucleo/desenhos";
import { pedacosDoCofre } from "../../nucleo/guardados";
import { pedacosDoWhatsapp } from "../../nucleo/marcado";
import { cor, fonte } from "../tema";
import { estilos as base, T } from "./base";

export function Desenho({ n, t = 22, c = cor.tinta, e = 1.8 }: { n: NomeDesenho; t?: number; c?: string; e?: number }) {
  return (
    <Svg
      width={t}
      height={t}
      viewBox="0 0 24 24"
      fill="none"
      stroke={c}
      strokeWidth={e}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {DESENHOS[n].map(([tag, atr], i) => {
        const base = atr as Record<string, string>;
        const a = base.fill === "currentColor" ? { ...base, fill: c } : base;
        // biome-ignore lint/suspicious/noArrayIndexKey: desenho fixo
        if (tag === "circle") return <Circle key={i} {...a} />;
        // biome-ignore lint/suspicious/noArrayIndexKey: desenho fixo
        if (tag === "rect") return <Rect key={i} {...a} />;
        // biome-ignore lint/suspicious/noArrayIndexKey: desenho fixo
        return <Path key={i} {...a} />;
      })}
    </Svg>
  );
}

type TipoBotao = "primario" | "secundario" | "texto" | "texto-perigo";

export function Btn({
  rotulo,
  tipo = "primario",
  icone,
  style,
  ...p
}: PressableProps & { rotulo: string; tipo?: TipoBotao; icone?: NomeDesenho }) {
  const corTexto =
    tipo === "primario"
      ? cor.branco
      : tipo === "texto"
        ? cor.ultramar
        : tipo === "texto-perigo"
          ? cor.apagar
          : cor.tinta;
  return (
    <Pressable
      accessibilityRole="button"
      {...p}
      style={(s) => [
        e.btn,
        tipo === "primario" && { backgroundColor: cor.ultramar },
        tipo === "secundario" && e.btnSec,
        (p.disabled || s.pressed) && { opacity: p.disabled ? 0.55 : 0.85 },
        typeof style === "function" ? style(s) : style,
      ]}
    >
      {icone && <Desenho n={icone} t={18} c={corTexto} e={icone === "pause" || icone === "play" ? 2 : 1.8} />}
      <T style={[e.btnTexto, { color: corTexto }]}>{rotulo}</T>
    </Pressable>
  );
}

export function Etiqueta({ icone, rotulo, meta }: { icone: NomeDesenho; rotulo: string; meta: string }) {
  return (
    <View style={e.etiqueta}>
      <View style={e.tipo}>
        <Desenho n={icone} t={14} e={2} />
        <T style={e.tipoTexto}>{rotulo}</T>
      </View>
      <T style={e.meta}>{meta}</T>
    </View>
  );
}

export function Citacao({ nome, hora, texto }: { nome: string; hora: string; texto: string }) {
  return (
    <View style={e.citacao}>
      <T style={e.citacaoQuem}>{`Responde a ${nome} · ${hora}`}</T>
      <T style={e.citacaoTexto}>{texto}</T>
    </View>
  );
}

/** O negrito e o itálico do WhatsApp aparecem como vão chegar. */
function DoWhatsapp({ texto }: { texto: string }) {
  return (
    <T style={base.alice}>
      {pedacosDoCofre(texto).map((x, j) =>
        x.cofre ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <Text key={j} style={e.doCofre}>{`\u00A0${x.texto}\u00A0`}</Text>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <Marcado key={j} texto={x.texto} />
        ),
      )}
    </T>
  );
}
const Marcado = ({ texto }: { texto: string }) =>
  pedacosDoWhatsapp(texto).map((p, i) => (
    <Text
      // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
      key={i}
      style={[
        p.marcado && base.mem,
        p.forte && { fontFamily: fonte.serifForte },
        p.italico && { fontFamily: fonte.serifItalica },
      ]}
    >
      {p.texto}
    </Text>
  ));

export function Rascunho({ texto, apagado }: { texto: string; apagado?: boolean }) {
  return (
    <View style={e.rascunho}>
      {apagado ? <T style={[e.rascunhoTexto, { color: cor.nevoa }]}>{texto}</T> : <DoWhatsapp texto={texto} />}
    </View>
  );
}

export function Pilula({
  rotulo,
  tom,
  icone,
}: {
  rotulo: string;
  tom: "ok" | "blue" | "bad" | "warn" | "neutro";
  icone?: NomeDesenho;
}) {
  const [fundo, texto] = {
    ok: ["#E3F4EA", "#1E7B4B"],
    blue: ["#E6E7FB", "#2A2EB0"],
    bad: ["#FCE8E6", "#B3261E"],
    warn: ["#FDF3DC", "#8A5200"],
    neutro: ["#ECEDF6", cor.tinta],
  }[tom];
  return (
    <View style={[e.pilula, { backgroundColor: fundo }]}>
      {icone && <Desenho n={icone} t={14} c={texto} e={2} />}
      <T style={[e.pilulaTexto, { color: texto }]}>{rotulo}</T>
    </View>
  );
}

export function Ficha({
  rotulo,
  n,
  ativa,
  aoTocar,
}: {
  rotulo: string;
  n?: number;
  ativa: boolean;
  aoTocar: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: ativa }}
      onPress={aoTocar}
      style={[e.ficha, ativa ? e.fichaAtiva : null]}
    >
      <T style={[e.fichaTexto, ativa && { color: cor.branco }]}>{rotulo}</T>
      {n !== undefined && <T style={[e.fichaN, ativa && { color: cor.branco }]}>{String(n)}</T>}
    </Pressable>
  );
}

export function Voltar({ rotulo, aoTocar }: { rotulo: string; aoTocar: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={aoTocar} style={e.voltar}>
      <Desenho n="back" t={22} c={cor.ultramar} e={2} />
      <T style={e.voltarTexto}>{rotulo}</T>
    </Pressable>
  );
}

export const e = StyleSheet.create({
  titulo: { fontFamily: fonte.serif, fontSize: 30, lineHeight: 34.5, letterSpacing: -0.3, paddingHorizontal: 4 },
  btn: {
    borderRadius: 10,
    paddingHorizontal: 18,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  btnSec: { backgroundColor: cor.branco, borderWidth: 1, borderColor: cor.linhaForte },
  btnTexto: { fontFamily: fonte.sansForte, fontSize: 15 },
  etiqueta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 10, rowGap: 4 },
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
  tipoTexto: { fontSize: 12, fontFamily: fonte.sansForte },
  meta: { fontSize: 13, color: cor.nevoa },
  citacao: {
    backgroundColor: cor.linhaSuave,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 12,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  citacaoQuem: { fontSize: 12, fontFamily: fonte.sansForte, color: cor.nevoa },
  citacaoTexto: { fontSize: 14, lineHeight: 20 },
  rascunho: { borderLeftWidth: 3, borderLeftColor: cor.linha, paddingLeft: 12 },
  doCofre: { fontFamily: fonte.sansMedia, fontSize: 14, color: cor.apoio, backgroundColor: cor.ladoClaro },
  rascunhoTexto: { fontFamily: fonte.serif, fontSize: 17, lineHeight: 26 },
  pilula: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 6,
    paddingVertical: 2,
    paddingHorizontal: 9,
    alignSelf: "flex-start",
  },
  pilulaTexto: { fontSize: 13, fontFamily: fonte.sansForte },
  cartao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
  },
  h2: { marginTop: 4, marginHorizontal: 4, fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  ficha: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 18,
    paddingHorizontal: 14,
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  fichaAtiva: { backgroundColor: cor.tinta, borderColor: cor.tinta },
  fichaTexto: { fontSize: 14, fontFamily: fonte.sansForte },
  fichaN: { fontSize: 14, opacity: 0.8 },
  voltar: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 44,
    marginLeft: -6,
  },
  voltarTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia },
  pequeno: { fontSize: 13, lineHeight: 19, color: cor.nevoa },
  lide: { fontSize: 14, lineHeight: 21, color: cor.apoio },
});
