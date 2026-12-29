import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { iconeDaTrilha } from "../../nucleo/arquivos";
import { cor, fonte } from "../tema";
import { Desenho } from "./aprov";
import { T } from "./base";
import { Agenda, Feito } from "./icones";

const PathAnimado = Animated.createAnimatedComponent(Path);
const CirculoAnimado = Animated.createAnimatedComponent(Circle);

/** Menos movimento ligado no sistema: a onda fica parada e o texto não é suavizado. */
export function useMenosMovimento(): boolean {
  const [menos, setMenos] = useState(false);
  useEffect(() => {
    let vivo = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => vivo && setMenos(v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setMenos);
    return () => {
      vivo = false;
      sub?.remove();
    };
  }, []);
  return menos;
}

/** A onda da Alice (o logo), se mexendo enquanto ela pensa. */
export function Onda() {
  const menos = useMenosMovimento();
  const v = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    if (menos) {
      v.setValue(0.5);
      return;
    }
    v.setValue(0);
    const laco = Animated.loop(
      Animated.timing(v, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
    );
    laco.start();
    return () => laco.stop();
  }, [menos, v]);
  const deslocamento = v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [48, 0, -48] });
  const raio = v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [2.4, 4, 2.4] });
  return (
    <Svg width={31} height={20} viewBox="0 0 34 22" accessibilityElementsHidden importantForAccessibility="no">
      <PathAnimado
        d="M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8"
        fill="none"
        stroke={cor.ultramar}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeDasharray={menos ? undefined : [48, 48]}
        strokeDashoffset={menos ? 0 : deslocamento}
      />
      <CirculoAnimado cx={29} cy={7} r={menos ? 4 : raio} fill="#F2C94C" />
    </Svg>
  );
}

/** A linha viva: a onda e o que ela está fazendo agora. */
export function EtapaViva({ rotulo, demorando }: { rotulo: string; demorando?: boolean }) {
  return (
    <View style={{ gap: 2 }}>
      <View style={estilos.linha} accessibilityLiveRegion="polite">
        <Onda />
        <T style={estilos.rotulo}>{rotulo}</T>
      </View>
      {demorando && <T style={estilos.demora}>Está demorando mais que o normal. Ela continua trabalhando.</T>}
    </View>
  );
}

function IconeDaTrilha({ t }: { t: string }) {
  const n = iconeDaTrilha(t);
  if (n === "cal") return <Agenda tamanho={15} cor={cor.nevoa} espessura={2} />;
  if (n === "check") return <Feito tamanho={15} cor={cor.nevoa} espessura={2} />;
  return <Desenho n={n} t={15} c={cor.nevoa} e={2} />;
}

/** O que ela usou para responder, no passado, discreto sobre o texto. */
export function Trilha({ itens }: { itens: string[] }) {
  return (
    <View style={{ gap: 2 }}>
      {itens.map((t) => (
        <View key={t} style={estilos.trilha}>
          <IconeDaTrilha t={t} />
          <T style={estilos.trilhaTexto}>{t}</T>
        </View>
      ))}
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 32 },
  rotulo: { fontSize: 15, fontFamily: fonte.sansMedia, color: cor.apoio },
  demora: { marginLeft: 43, fontSize: 14, lineHeight: 21, color: cor.nevoa },
  trilha: { flexDirection: "row", alignItems: "center", gap: 6 },
  trilhaTexto: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
});
