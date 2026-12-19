import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { cor, fonte } from "../tema";
import { T } from "./base";

type Props = {
  aoEnviar: (texto: string) => void;
  ocupado?: boolean;
  desligado?: boolean;
  /** com isto, enquanto ela responde o Enviar vira Parar */
  aoParar?: () => void;
};

/** Caixa de escrever. O teclado só sobe quando a pessoa toca nela (nada de foco automático). */
export function Compositor({ aoEnviar, ocupado, desligado, aoParar }: Props) {
  const [texto, setTexto] = useState("");
  const enviar = () => {
    const t = texto.trim();
    if (!t || ocupado || desligado) return;
    setTexto("");
    aoEnviar(t);
  };
  return (
    <View style={estilos.caixa}>
      <TextInput
        value={texto}
        onChangeText={setTexto}
        placeholder="Escreva para a Alice"
        placeholderTextColor={cor.nevoa}
        accessibilityLabel="Mensagem para a Alice"
        multiline
        editable={!ocupado}
        style={estilos.entrada}
      />
      {ocupado && aoParar ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Parar a resposta"
          onPress={aoParar}
          style={({ pressed }) => [estilos.parar, pressed && { opacity: 0.85 }]}
        >
          <View style={estilos.quadrado} />
          <T style={estilos.pararTexto}>Parar</T>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Enviar"
          onPress={enviar}
          disabled={ocupado || desligado || !texto.trim()}
          style={({ pressed }) => [
            estilos.enviar,
            (ocupado || desligado) && { opacity: 0.55 },
            pressed && { opacity: 0.85 },
          ]}
        >
          <T style={estilos.enviarTexto}>Enviar</T>
        </Pressable>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 16,
    paddingVertical: 6,
    paddingRight: 6,
    paddingLeft: 14,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  entrada: {
    flex: 1,
    fontFamily: fonte.sans,
    fontSize: 16,
    lineHeight: 24,
    color: cor.tinta,
    paddingVertical: 8,
    maxHeight: 140,
  },
  enviar: {
    backgroundColor: cor.ultramar,
    borderRadius: 10,
    paddingHorizontal: 16,
    minHeight: 44,
    justifyContent: "center",
  },
  enviarTexto: { color: cor.branco, fontFamily: fonte.sansForte, fontSize: 15 },
  parar: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  quadrado: { width: 10, height: 10, borderRadius: 2, backgroundColor: cor.tinta },
  pararTexto: { color: cor.tinta, fontFamily: fonte.sansForte, fontSize: 15 },
});
