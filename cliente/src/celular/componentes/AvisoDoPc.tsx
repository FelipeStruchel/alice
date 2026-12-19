import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { EstadoCanal } from "../../nucleo/relay/canal";
import { cor, fonte } from "../tema";
import { T } from "./base";

/** Faixa quando o PC está desligado ou a conexão caiu. Some quando está tudo certo. */
export function AvisoDoPc({ estado, tentarAgora }: { estado: EstadoCanal; tentarAgora: () => void }) {
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => {
    if (estado.tipo !== "reconectando") return;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [estado]);

  if (estado.tipo === "pronto" && !estado.pcLigado)
    return (
      <View style={estilos.faixa} accessibilityRole="alert">
        <T style={estilos.titulo}>O PC de casa está desligado</T>
        <T style={estilos.texto}>A Alice responde quando ele voltar.</T>
      </View>
    );
  if (estado.tipo === "reconectando") {
    const s = Math.max(0, Math.ceil((estado.proximaEm - agora) / 1000));
    return (
      <View style={[estilos.faixa, estilos.linha]} accessibilityRole="alert">
        <View style={{ flex: 1 }}>
          <T style={estilos.titulo}>Reconectando ao PC</T>
          <T style={estilos.texto}>{`Nova tentativa em ${s} s`}</T>
        </View>
        <Pressable accessibilityRole="button" onPress={tentarAgora} style={estilos.botao}>
          <T style={estilos.botaoTexto}>Tentar agora</T>
        </Pressable>
      </View>
    );
  }
  return null;
}

const estilos = StyleSheet.create({
  faixa: { backgroundColor: cor.tinta, borderRadius: 14, padding: 14, marginHorizontal: 16, marginTop: 8, gap: 2 },
  linha: { flexDirection: "row", alignItems: "center", gap: 12 },
  titulo: { color: cor.branco, fontFamily: fonte.sansForte, fontSize: 15 },
  texto: { color: cor.ladoClaro, fontSize: 14, lineHeight: 21 },
  botao: {
    backgroundColor: cor.papel,
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 40,
    justifyContent: "center",
  },
  botaoTexto: { fontFamily: fonte.sansForte, fontSize: 14 },
});
