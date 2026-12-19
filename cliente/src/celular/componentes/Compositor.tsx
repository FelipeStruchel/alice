import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { cor, fonte } from "../tema";
import { T } from "./base";

type Props = { aoEnviar: (texto: string) => void; ocupado?: boolean; desligado?: boolean };

/** Caixa de escrever. O teclado só sobe quando a pessoa toca nela (nada de foco automático). */
export function Compositor({ aoEnviar, ocupado, desligado }: Props) {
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
});
