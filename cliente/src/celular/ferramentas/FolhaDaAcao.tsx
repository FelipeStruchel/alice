/** A folha da digital para uma ação no PC: o que vai mudar, o sensor e a senha do celular como alternativa. */
import * as LocalAuthentication from "expo-local-authentication";
import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { f, Resumo } from "./pecas";

export function FolhaDaAcao({
  titulo,
  texto,
  aoFechar,
  confirmar,
}: {
  titulo: string;
  texto: string;
  aoFechar: () => void;
  confirmar: (com: "digital" | "pin") => Promise<void>;
}) {
  const baixo = useSafeAreaInsets().bottom;
  const [falha, setFalha] = useState<{ titulo: string; texto: string } | null>(null);

  const pedir = useCallback(
    async (pin: boolean) => {
      try {
        const temDigital =
          (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
        if (!pin && !temDigital) {
          setFalha({ titulo, texto: "Este celular não tem digital cadastrada. Use a senha do celular." });
          return;
        }
        const r = await LocalAuthentication.authenticateAsync({
          promptMessage: titulo,
          cancelLabel: "Cancelar",
          disableDeviceFallback: !pin,
          fallbackLabel: "Usar a senha do celular",
        });
        if (r.success) await confirmar(pin ? "pin" : "digital");
        else if (r.error !== "user_cancel" && r.error !== "system_cancel" && r.error !== "app_cancel")
          setFalha({ titulo: "Não reconheci a digital", texto: "Tente de novo ou use a senha do celular." });
      } catch {
        setFalha({ titulo: "Não consegui abrir a confirmação", texto: "Tente de novo ou use a senha do celular." });
      }
    },
    [confirmar, titulo],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: pede uma vez ao abrir
  useEffect(() => {
    pedir(false);
  }, []);

  return (
    <Modal transparent animationType="slide" onRequestClose={aoFechar}>
      <Pressable style={s.veu} onPress={aoFechar} accessibilityLabel="Fechar" />
      <View accessibilityViewIsModal style={[s.folha, { paddingBottom: Math.max(baixo, 16) }]}>
        <View style={s.alca} />
        <View style={s.meio}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Confirmar com a digital"
            onPress={() => pedir(false)}
          >
            <Desenho n="finger" t={60} c={falha ? cor.apagar : cor.ultramar} e={1.6} />
          </Pressable>
          <T accessibilityRole="header" style={s.titulo}>
            {falha?.titulo ?? titulo}
          </T>
          {falha ? (
            <T style={[f.texto, { textAlign: "center" }]}>{falha.texto}</T>
          ) : (
            <Resumo texto={texto} style={[f.texto, { textAlign: "center" }]} />
          )}
        </View>
        <Btn rotulo="Usar a senha do celular" tipo="secundario" onPress={() => pedir(true)} />
        <Btn rotulo="Cancelar" tipo="texto" onPress={aoFechar} />
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  veu: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(27,31,59,0.45)" },
  folha: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: cor.papel,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 10,
    paddingHorizontal: 20,
    gap: 14,
  },
  alca: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: cor.linhaForte },
  meio: { alignItems: "center", gap: 12, paddingTop: 10 },
  titulo: { fontSize: 21, lineHeight: 27.3, fontFamily: fonte.sansForte, textAlign: "center" },
});
