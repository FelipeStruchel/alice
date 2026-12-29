/** Uma peça da resposta na tela toda: tabela larga, desenho, gráfico ou código. Aqui o celular pode virar de lado. */
import { useEffect } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { deixarVirar } from "../arquivos/aparelho";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";

export function Visor({
  titulo,
  sub,
  fundo = cor.branco,
  mais,
  aviso,
  pe,
  aoFechar,
  children,
}: {
  titulo: string;
  sub?: string;
  fundo?: string;
  /** os três pontos */
  mais?: React.ReactNode;
  /** o que aconteceu com a foto, em cima dos botões */
  aviso?: React.ReactNode;
  pe: React.ReactNode;
  aoFechar: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => deixarVirar(), []);
  return (
    <Modal animationType="slide" onRequestClose={aoFechar} supportedOrientations={["portrait", "landscape"]}>
      <Dentro {...{ titulo, sub, fundo, mais, aviso, pe, aoFechar }}>{children}</Dentro>
    </Modal>
  );
}

function Dentro({ titulo, sub, fundo, mais, aviso, pe, aoFechar, children }: Parameters<typeof Visor>[0]) {
  const ins = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: cor.branco }}>
      <View style={[s.alto, { paddingTop: ins.top + 6, paddingLeft: ins.left + 8, paddingRight: ins.right + 8 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={aoFechar} style={s.fechar}>
          <Desenho n="x" t={22} e={2} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <T accessibilityRole="header" numberOfLines={1} style={s.nome}>
            {titulo}
          </T>
          {!!sub && (
            <T numberOfLines={1} style={s.sub}>
              {sub}
            </T>
          )}
        </View>
        {mais}
      </View>
      <View style={{ flex: 1, backgroundColor: fundo }}>{children}</View>
      <View style={[s.pe, { paddingBottom: Math.max(ins.bottom, 14) + 4 }]}>
        {aviso}
        <View style={{ flexDirection: "row", gap: 8 }}>{pe}</View>
      </View>
    </View>
  );
}

export const BotaoDoPe = ({ style, ...p }: Parameters<typeof Btn>[0]) => (
  <Btn {...p} style={[{ flex: 1, paddingHorizontal: 8 }, style as object]} />
);

const s = StyleSheet.create({
  alto: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
    backgroundColor: cor.branco,
  },
  fechar: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  nome: { fontSize: 16, lineHeight: 22, fontFamily: fonte.sansForte },
  sub: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  pe: {
    gap: 10,
    paddingTop: 12,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: cor.linha,
    backgroundColor: cor.branco,
  },
});
