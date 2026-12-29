/**
 * Onde o desenho dela aparece no celular: uma página fechada, com JavaScript desligado e uma política que não deixa
 * buscar nada fora. Só esta página abre aqui; qualquer endereço é recusado.
 */
import { useEffect, useState } from "react";
import { type StyleProp, StyleSheet, type ViewStyle } from "react-native";
import { WebView } from "react-native-webview";
import { type DesenhoLimpo, paginaDoDesenho } from "../../nucleo";
import { letrasDoDesenho } from "../arquivos/aparelho";

export function PaginaDesenho({
  d,
  largura,
  palavras,
  zoom,
  aoFalhar,
  style,
}: {
  d: DesenhoLimpo;
  /** a largura em que ela desenhou */
  largura: number;
  /** o que o leitor de tela diz */
  palavras: string;
  /** abrir os dedos aproxima */
  zoom?: boolean;
  aoFalhar: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const [letras, setLetras] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    letrasDoDesenho().then((l) => vivo && setLetras(l));
    return () => {
      vivo = false;
    };
  }, []);
  if (letras === null) return null;
  return (
    <WebView
      source={{ html: paginaDoDesenho(d, largura, letras, zoom), baseUrl: "about:blank" }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={palavras}
      originWhitelist={["about:blank"]}
      onShouldStartLoadWithRequest={(r) => r.url === "about:blank" || r.url.startsWith("data:text/html")}
      javaScriptEnabled={false}
      javaScriptCanOpenWindowsAutomatically={false}
      domStorageEnabled={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      cacheEnabled={false}
      incognito
      geolocationEnabled={false}
      mixedContentMode="never"
      setSupportMultipleWindows={false}
      sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false}
      allowsLinkPreview={false}
      textInteractionEnabled={false}
      dataDetectorTypes="none"
      scalesPageToFit
      setBuiltInZoomControls={!!zoom}
      setDisplayZoomControls={false}
      scrollEnabled={!!zoom}
      bounces={false}
      overScrollMode="never"
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
      pointerEvents={zoom ? "auto" : "none"}
      onError={aoFalhar}
      onRenderProcessGone={aoFalhar}
      onContentProcessDidTerminate={aoFalhar}
      style={[s.tudo, style]}
    />
  );
}
const s = StyleSheet.create({ tudo: { flex: 1, backgroundColor: "transparent" } });
