import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { cor, fonte, tom } from "../tema";
import { Desenho } from "./aprov";
import { T } from "./base";
import { Balao, Camadas, Pontos } from "./icones";

export type Aba = "conversas" | "frentes" | "aprovacoes" | "mais";

/**
 * Barra de abas do design: Conversas, Frentes, Aprovações e Mais. Aprovações entra quando a fila está ativa
 * no PC (etapa 5), com o número de pendentes; até lá a barra mostra só o que funciona.
 */
export function Abas({
  atual,
  ir,
  pendentes,
  atrasados = 0,
}: {
  atual: Aba;
  ir: (a: Aba) => void;
  pendentes?: number | null;
  /** lembretes atrasados: a conta âmbar em Mais, onde fica Avisos */
  atrasados?: number;
}) {
  const baixo = useSafeAreaInsets().bottom;
  const itens: { aba: Aba; rotulo: string; icone: (c: string) => React.ReactNode }[] = [
    { aba: "conversas", rotulo: "Conversas", icone: (c) => <Balao cor={c} /> },
    { aba: "frentes", rotulo: "Frentes", icone: (c) => <Camadas cor={c} /> },
    ...(pendentes === null || pendentes === undefined
      ? []
      : [
          {
            aba: "aprovacoes" as const,
            rotulo: "Aprovações",
            icone: (c: string) => (
              <View>
                <Desenho n="check" t={24} c={c} />
                {pendentes > 0 && (
                  <View style={estilos.conta}>
                    <T style={estilos.contaTexto}>{String(pendentes)}</T>
                  </View>
                )}
              </View>
            ),
          },
        ]),
    {
      aba: "mais",
      rotulo: "Mais",
      icone: (c) => (
        <View>
          <Pontos cor={c} />
          {atrasados > 0 && (
            <View style={[estilos.conta, { backgroundColor: tom.pontoProposta }]}>
              <T style={[estilos.contaTexto, { color: cor.tinta }]}>{String(atrasados)}</T>
            </View>
          )}
        </View>
      ),
    },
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
            accessibilityLabel={
              aba === "aprovacoes" && pendentes
                ? `${rotulo}, ${pendentes} pendentes`
                : aba === "mais" && atrasados
                  ? `${rotulo}, ${atrasados} ${atrasados === 1 ? "lembrete atrasado" : "lembretes atrasados"}`
                  : rotulo
            }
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
  conta: {
    position: "absolute",
    top: -4,
    left: 14,
    backgroundColor: cor.ultramar,
    borderColor: cor.branco,
    borderWidth: 2,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  contaTexto: { color: cor.branco, fontSize: 11, lineHeight: 14, fontFamily: fonte.sansForte },
});
