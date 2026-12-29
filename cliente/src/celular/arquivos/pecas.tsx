/** As peças de arquivo do celular que mais de uma tela usa: a folhinha do tipo, a pasta, a foto, a tabela e o papel. */
import { useEffect, useState } from "react";
import { Image, type ImageStyle, type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { type Arquivo, colunasDeNumero, coresDaFolha, type Previa, type TipoArquivo } from "../../nucleo";
import { Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { useArquivos, versaoDo } from "./contexto";

/** A folhinha com as letras do tipo. A cor diz o que é. */
export function Folhinha({ tipo, selo, t = 34 }: { tipo: TipoArquivo; selo: string; t?: number }) {
  const { fundo, letra } = coresDaFolha(tipo, selo);
  const alto = Math.round((t * 44) / 36);
  const corpo = (t / 36) * (selo.length > 3 ? 9.6 : 11);
  return (
    <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <Svg width={t} height={alto} viewBox="0 0 36 44">
        <Path d="M4 0h20l12 12v28a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4z" fill={fundo} />
        <Path d="M24 0l12 12H27a3 3 0 0 1-3-3z" fill={letra} opacity={0.35} />
      </Svg>
      <T
        allowFontScaling={false}
        numberOfLines={1}
        style={[s.selo, { fontSize: corpo, lineHeight: corpo * 1.3, bottom: alto * 0.21, color: letra }]}
      >
        {selo}
      </T>
    </View>
  );
}

export function PastaDesenho({ t = 38 }: { t?: number }) {
  return (
    <Svg width={t} height={t} viewBox="0 0 38 38" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M3 11a4 4 0 0 1 4-4h8l4 4h12a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" fill="#A9ADFF" />
      <Path d="M3 16h32v13a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" fill="#D3D5FB" />
    </Svg>
  );
}

/** A imagem de uma foto da conversa, buscada quando aparece. */
export function ImagemDoArquivo({
  a,
  lado,
  alt,
  style,
}: {
  a: Pick<Arquivo, "id" | "mudado_em">;
  lado: number;
  alt: string;
  style: StyleProp<ImageStyle>;
}) {
  const { previa, pcLigado } = useArquivos();
  const [uri, setUri] = useState<string | null>(null);
  const versao = versaoDo(a);
  // biome-ignore lint/correctness/useExhaustiveDependencies: pcLigado tenta de novo a que não veio
  useEffect(() => {
    if (uri) return;
    let vivo = true;
    previa({ arquivo: a.id }, versao, { lado, resumo: true }).then(
      (p) => vivo && "imagem" in p && setUri(p.imagem),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, [previa, a.id, versao, lado, pcLigado]);
  return uri ? (
    <Image source={{ uri }} accessibilityLabel={alt} resizeMode="cover" style={style} />
  ) : (
    <View
      accessible
      accessibilityLabel={alt}
      style={[style as StyleProp<ViewStyle>, { backgroundColor: cor.linhaSuave }]}
    />
  );
}

export function Tabela({ linhas, grande }: { linhas: string[][]; grande?: boolean }) {
  if (!linhas.length) return <T style={s.corta}>Esta aba está vazia.</T>;
  const num = colunasDeNumero(linhas);
  const [titulo, ...resto] = linhas;
  const cela = { paddingVertical: grande ? 12 : 9, paddingHorizontal: grande ? 12 : 10 };
  const letra = grande ? 14 : 13;
  const linha = (l: string[], i: number, cabeca = false) => {
    const total = !cabeca && /^total\b/i.test(l[0] ?? "");
    return (
      <View key={i} style={[s.linha, cabeca && s.cabeca, total && { borderBottomWidth: 0 }]}>
        {num.map((n, c) => (
          <T
            // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem da planilha
            key={c}
            numberOfLines={cabeca ? 1 : undefined}
            style={[
              cela,
              { flex: c ? 1 : 1.2, fontSize: letra, lineHeight: letra * 1.4 },
              n && s.numero,
              (cabeca || total) && { fontFamily: fonte.sansForte },
            ]}
          >
            {l[c] ?? ""}
          </T>
        ))}
      </View>
    );
  };
  return (
    <View style={{ backgroundColor: cor.branco, minWidth: Math.max(0, num.length * 104) }}>
      {linha(titulo, -1, true)}
      {resto.map((l, i) => linha(l, i))}
    </View>
  );
}

/** Um documento do Word ou um texto, sobre papel. */
export function Papel({ p, pequeno }: { p: Extract<Previa, { tipo: "word" | "texto" }>; pequeno?: boolean }) {
  const k = pequeno ? 0.7 : 1;
  const base = { fontSize: 15 * k, lineHeight: 23 * k };
  return (
    <View style={[s.papel, { padding: 24 * k, gap: 10 * k }]}>
      {p.tipo === "texto" ? (
        <T style={base}>{p.texto}</T>
      ) : (
        p.blocos.map((b, i) =>
          b.t === "tabela" ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do documento
            <View key={i} style={s.quadro}>
              {b.linhas.map((l, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do documento
                <View key={j} style={[s.linha, j === b.linhas.length - 1 && { borderBottomWidth: 0 }]}>
                  {l.map((c, x) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem do documento
                    <T key={x} style={[base, { flex: 1, padding: 6 * k }]}>
                      {c}
                    </T>
                  ))}
                </View>
              ))}
            </View>
          ) : (
            <T
              // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do documento
              key={i}
              accessibilityRole={b.t === "titulo" ? "header" : undefined}
              style={
                b.t === "titulo"
                  ? {
                      fontFamily: fonte.sansForte,
                      fontSize: (b.n > 1 ? 17 : 20) * k,
                      lineHeight: (b.n > 1 ? 24 : 27) * k,
                    }
                  : base
              }
            >
              {b.t === "item" ? `• ${b.texto}` : b.texto}
            </T>
          ),
        )
      )}
      {p.cortado && !pequeno && <T style={s.corta}>A prévia mostra só o começo. O arquivo está inteiro.</T>}
    </View>
  );
}

export function Andamento({ quanto }: { quanto: number }) {
  const p = Math.max(0, Math.min(100, Math.round(quanto * 100)));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Envio"
      accessibilityValue={{ min: 0, max: 100, now: p }}
      style={s.trilho}
    >
      <View style={[s.feito, { width: `${p}%` }]} />
    </View>
  );
}

/** O que ficou de fora da caixa, com o nome em negrito quando há um. */
export function Fora({ nome, texto }: { nome?: string; texto: string }) {
  return (
    <View accessibilityRole="alert" style={s.fora}>
      <View style={{ marginTop: 1 }}>
        <Desenho n="alert" t={18} c="#8F1D17" e={2} />
      </View>
      <T style={s.foraTexto}>
        {nome && <T style={[s.foraTexto, { fontFamily: fonte.sansForte }]}>{`${nome} `}</T>}
        {texto}
      </T>
    </View>
  );
}

const s = StyleSheet.create({
  selo: { position: "absolute", left: 0, right: 0, textAlign: "center", fontFamily: fonte.sansForte },
  linha: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: cor.linhaSuave },
  cabeca: { backgroundColor: cor.linhaSuave, borderBottomColor: cor.linhaForte },
  numero: { textAlign: "right", fontVariant: ["tabular-nums"] },
  quadro: { borderWidth: 1, borderColor: cor.linha },
  papel: { backgroundColor: cor.branco, borderRadius: 4, width: "100%" },
  corta: { fontSize: 14, lineHeight: 21, color: cor.nevoa, padding: 12 },
  trilho: { height: 6, borderRadius: 3, backgroundColor: "#E1E3F1", overflow: "hidden" },
  feito: { height: 6, backgroundColor: cor.ultramar },
  fora: { flexDirection: "row", gap: 8 },
  foraTexto: { flex: 1, fontSize: 14, lineHeight: 21, color: "#8F1D17" },
});
