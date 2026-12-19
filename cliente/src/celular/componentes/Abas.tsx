import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { cor, fonte } from "../tema";
import { T } from "./base";
import { Balao, Camadas, Pontos } from "./icones";

export type Aba = "conversas" | "frentes" | "mais";

/**
 * Barra de abas do design. Aprovações entra quando existir no PC (etapa própria); até lá a barra mostra só
 * o que funciona.
 */
export function Abas({ atual, ir }: { atual: Aba; ir: (a: Aba) => void }) {
  const baixo = useSafeAreaInsets().bottom;
  const itens: { aba: Aba; rotulo: string; icone: (c: string) => React.ReactNode }[] = [
    { aba: "conversas", rotulo: "Conversas", icone: (c) => <Balao cor={c} /> },
    { aba: "frentes", rotulo: "Frentes", icone: (c) => <Camadas cor={c} /> },
    { aba: "mais", rotulo: "Mais", icone: (c) => <Pontos cor={c} /> },
  ];
  return (
    <View accessibilityRole="tablist" style={[estilos.barra, { paddingBottom: Math.max(baixo, 10) }]}>
      {itens.map(({ aba, rotulo, icone }) => {
        const ativa = aba === atual;
        const c = ativa ? cor.ultramar : cor.nevoa;
        return (
          <Pressable
            key={aba}
            accessibilityRole="tab"
            accessibilityState={{ selected: ativa }}
            onPress={() => ir(aba)}
            style={estilos.item}
          >
            {icone(c)}
            <T style={[estilos.rotulo, { color: c, fontFamily: ativa ? fonte.sansForte : fonte.sansMedia }]}>
              {rotulo}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

const estilos = StyleSheet.create({
  barra: {
    flexDirection: "row",
    backgroundColor: cor.branco,
    borderTopWidth: 1,
    borderTopColor: cor.linha,
    paddingTop: 6,
  },
  item: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3, minHeight: 44 },
  rotulo: { fontSize: 12 },
});
