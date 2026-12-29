/** O fim que some aos poucos, para dizer que continua para o lado ou para baixo. */
import { useId } from "react";
import { View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

export function Some({
  lado,
  tom,
  t,
  fora = 0,
}: {
  lado: "direita" | "baixo";
  tom: string;
  t: number;
  /** quanto do pé fica de fora */
  fora?: number;
}) {
  const id = `some${useId().replace(/\W/g, "")}`;
  const lateral = lado === "direita";
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        { position: "absolute", right: 0, bottom: fora },
        lateral ? { top: 0, width: t } : { left: 0, height: t },
      ]}
    >
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 10 10">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2={lateral ? "1" : "0"} y2={lateral ? "0" : "1"}>
            <Stop offset="0" stopColor={tom} stopOpacity="0" />
            <Stop offset="1" stopColor={tom} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="10" height="10" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
