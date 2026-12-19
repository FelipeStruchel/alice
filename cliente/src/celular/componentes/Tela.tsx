import { KeyboardAvoidingView, Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { cor } from "../tema";

/** Fundo e margens seguras de cada tela; o teclado empurra o conteúdo, não cobre a caixa de escrever. */
export function Tela({ children, topo = true }: { children: React.ReactNode; topo?: boolean }) {
  const ins = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      style={[estilos.fundo, { paddingTop: topo ? ins.top : 0 }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={estilos.fundo}>{children}</View>
    </KeyboardAvoidingView>
  );
}

const estilos = StyleSheet.create({ fundo: { flex: 1, backgroundColor: cor.papel } });
