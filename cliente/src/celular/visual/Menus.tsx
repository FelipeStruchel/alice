/** Os menus das respostas: o dos três pontos sobe de baixo; o do código e o de segurar o dedo abrem no lugar. */
import { useRef, useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { NomeDesenho } from "../../nucleo";
import { Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor } from "../tema";

export type Item = { icone: NomeDesenho; rotulo: string; fazer: () => void };

/** O iPhone não abre outra janela do sistema enquanto a folha ainda está descendo. */
const depois = (f: () => void) => setTimeout(f, Platform.OS === "ios" ? 450 : 0);

function Itens({ itens, aoFechar }: { itens: Item[]; aoFechar: () => void }) {
  return itens.map((i) => (
    <Pressable
      key={i.rotulo}
      accessibilityRole="menuitem"
      onPress={() => {
        aoFechar();
        depois(i.fazer);
      }}
      style={({ pressed }) => [s.item, pressed && { backgroundColor: cor.linhaSuave }]}
    >
      <Desenho n={i.icone} t={20} c={cor.nevoa} e={1.9} />
      <T style={{ flex: 1, lineHeight: 22 }}>{i.rotulo}</T>
    </Pressable>
  ));
}

export function MenuQueSobe({ titulo, itens, aoFechar }: { titulo: string; itens: Item[]; aoFechar: () => void }) {
  const baixo = useSafeAreaInsets().bottom;
  return (
    <Modal
      transparent
      animationType="slide"
      onRequestClose={aoFechar}
      supportedOrientations={["portrait", "landscape"]}
    >
      <Pressable style={s.veu} onPress={aoFechar} accessibilityRole="button" accessibilityLabel="Fechar" />
      <View
        accessibilityViewIsModal
        accessibilityRole="menu"
        accessibilityLabel={`Ações: ${titulo}`}
        style={[s.folha, { paddingBottom: Math.max(baixo, 14) }]}
      >
        <View style={s.alca} />
        <View style={s.caixa}>
          <Itens itens={itens} aoFechar={aoFechar} />
        </View>
      </View>
    </Modal>
  );
}

/** Onde o menu abre: embaixo de quem foi tocado, ou em cima quando não cabe. */
export type Lugar = { x: number; y: number; w: number; h: number };
const LARGO = 250;
const ALTO = 46;

export function MenuNoLugar({
  titulo,
  itens,
  lugar,
  aoFechar,
}: {
  titulo: string;
  itens: Item[];
  lugar: Lugar;
  aoFechar: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const baixo = useSafeAreaInsets().bottom;
  const alto = itens.length * ALTO + 12;
  const embaixo = lugar.y + lugar.h + 8;
  const top = embaixo + alto < height - baixo - 8 ? embaixo : Math.max(60, Math.min(lugar.y - alto - 8, height - alto));
  return (
    <Modal transparent animationType="fade" onRequestClose={aoFechar}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={aoFechar}
        accessibilityRole="button"
        accessibilityLabel="Fechar"
      />
      <View
        accessibilityViewIsModal
        accessibilityRole="menu"
        accessibilityLabel={titulo}
        style={[s.caixa, s.solta, { top, left: Math.max(16, Math.min(lugar.x, width - LARGO - 16)) }]}
      >
        <Itens itens={itens} aoFechar={aoFechar} />
      </View>
    </Modal>
  );
}

/** Mede quem foi tocado, para o menu abrir ali. */
export function useMenuNoLugar() {
  const quem = useRef<React.ComponentRef<typeof View>>(null);
  const [lugar, setLugar] = useState<Lugar | null>(null);
  return {
    quem,
    lugar,
    abrir: () => {
      if (quem.current?.measureInWindow) quem.current.measureInWindow((x, y, w, h) => setLugar({ x, y, w, h }));
      else setLugar({ x: 16, y: 100, w: 0, h: 0 });
    },
    fechar: () => setLugar(null),
  };
}

export function TresPontos({ titulo, itens, tom = cor.apoio }: { titulo: string; itens: Item[]; tom?: string }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Mais ações: ${titulo}`}
        onPress={() => setAberto(true)}
        hitSlop={4}
        style={s.pontos}
      >
        <Desenho n="mais" t={20} c={tom} e={2} />
      </Pressable>
      {aberto && <MenuQueSobe titulo={titulo} itens={itens} aoFechar={() => setAberto(false)} />}
    </>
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
    paddingHorizontal: 8,
  },
  alca: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: cor.linhaForte,
    marginBottom: 6,
  },
  caixa: { backgroundColor: cor.branco, borderRadius: 14, padding: 5 },
  solta: {
    position: "absolute",
    width: LARGO,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    shadowColor: "#1B1F3B",
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: ALTO,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  pontos: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
