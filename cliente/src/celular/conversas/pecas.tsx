/** O que a lista e a busca de conversas dividem no celular. */
import { StyleSheet, Text, View } from "react-native";
import { FRASES_CONVERSAS, pedacosAchados } from "../../nucleo";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Aviso, textoDoAviso } from "../componentes/sabe";
import { cor, fonte } from "../tema";
import { ACHA } from "../visual/Texto";

/** Um texto com a palavra procurada em lavanda (o amarelo é da memória). */
export function Marcas({ texto, q }: { texto: string; q: string }) {
  if (!q) return texto;
  return pedacosAchados(texto, q).map((p, i) =>
    p.acha ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
      <Text key={i} testID="achado" style={{ backgroundColor: ACHA, color: cor.tinta }}>
        {p.v}
      </Text>
    ) : (
      p.v
    ),
  );
}

/** Linhas cinza no lugar das conversas que estão chegando. */
export function Ossos({ rotulo }: { rotulo: string }) {
  return (
    <View accessibilityLabel={rotulo} accessibilityLiveRegion="polite" aria-busy>
      {[
        [52, 88],
        [40, 76],
        [60, 82],
      ].map(([a, b]) => (
        <View key={a} style={s.osso}>
          <View style={[s.linha, { height: 14, width: `${a}%` }]} />
          <View style={[s.linha, { width: `${b}%` }]} />
        </View>
      ))}
    </View>
  );
}

export function NaoDeu({ titulo, tentar }: { titulo: string; tentar: () => void }) {
  return (
    <Aviso tom="bad" icone="alert">
      <T style={textoDoAviso("bad")}>
        <T style={[textoDoAviso("bad"), { fontFamily: fonte.sansForte }]}>{titulo}</T>
        {` ${FRASES_CONVERSAS.naoAbriuNoPc}`}
      </T>
      <Btn rotulo="Tentar de novo" tipo="secundario" onPress={tentar} />
    </Aviso>
  );
}

const s = StyleSheet.create({
  osso: { gap: 10, paddingVertical: 14, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: cor.linha },
  linha: { height: 13, borderRadius: 7, backgroundColor: "#E1E3F1" },
});
