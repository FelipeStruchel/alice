import { Pressable, type PressableProps, StyleSheet, Text, type TextProps, View } from "react-native";
import { pedacos } from "../../nucleo/marcado";
import { cor, fonte } from "../tema";

/** Texto com a fonte do design (o padrão do sistema não é a Instrument Sans). */
export function T({ style, ...p }: TextProps) {
  return <Text {...p} style={[estilos.texto, style]} />;
}

/** Resposta da Alice: serifa, com os trechos que vieram da memória marcados em amarelo. */
export function TextoMarcado({ texto, cursor }: { texto: string; cursor?: boolean }) {
  return (
    <T style={estilos.alice}>
      {pedacos(texto).map((p, i) =>
        p.marcado ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <T key={i} style={[estilos.alice, estilos.mem]}>
            {p.texto}
          </T>
        ) : (
          p.texto
        ),
      )}
      {cursor ? <T style={estilos.cursor}>▍</T> : null}
    </T>
  );
}

export function Botao({
  rotulo,
  tipo = "primario",
  icone,
  style,
  ...p
}: PressableProps & { rotulo: string; tipo?: "primario" | "secundario" | "perigo"; icone?: React.ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      {...p}
      style={(s) => [
        estilos.botao,
        tipo === "secundario" && estilos.botaoSec,
        tipo === "perigo" && estilos.botaoPerigo,
        (p.disabled || s.pressed) && { opacity: p.disabled ? 0.55 : 0.85 },
        typeof style === "function" ? style(s) : style,
      ]}
    >
      {icone}
      <T style={[estilos.botaoTexto, tipo === "secundario" && { color: cor.tinta }]}>{rotulo}</T>
    </Pressable>
  );
}

/** Ponto verde (ou cinza) com o estado do PC. */
export function EstadoDoPc({ texto, ligado }: { texto: string; ligado: boolean }) {
  return (
    <View style={estilos.estado} accessible accessibilityLabel={texto}>
      <View style={[estilos.ponto, { backgroundColor: ligado ? cor.verde : cor.nevoa }]} />
      <T style={estilos.estadoTexto}>{texto}</T>
    </View>
  );
}

export const estilos = StyleSheet.create({
  texto: { fontFamily: fonte.sans, color: cor.tinta, fontSize: 16 },
  alice: { fontFamily: fonte.serif, fontSize: 18, lineHeight: 29 },
  mem: { backgroundColor: cor.marca },
  cursor: { color: cor.ultramar, fontFamily: fonte.sans },
  botao: {
    backgroundColor: cor.ultramar,
    borderRadius: 10,
    paddingHorizontal: 18,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  botaoSec: { backgroundColor: cor.branco, borderWidth: 1, borderColor: cor.linhaForte },
  botaoPerigo: { backgroundColor: cor.apagar },
  botaoTexto: { color: cor.branco, fontFamily: fonte.sansForte, fontSize: 15 },
  estado: { flexDirection: "row", alignItems: "center", gap: 6 },
  ponto: { width: 8, height: 8, borderRadius: 4 },
  estadoTexto: { fontSize: 13, color: cor.apoio },
  titulo: { fontFamily: fonte.serif, fontSize: 32, lineHeight: 37, letterSpacing: -0.3 },
  rotuloSecao: { fontSize: 13, fontFamily: fonte.sansForte, color: cor.nevoa },
});
