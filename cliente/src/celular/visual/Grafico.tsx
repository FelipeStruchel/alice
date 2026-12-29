/** Os gráficos no celular, com a geometria do núcleo. Tocar numa coluna mostra o valor no alto; arrastar passa por elas. */
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Text as TextoSvg } from "react-native-svg";
import {
  COR_FRACA,
  CORES_DAS_SERIES,
  corDaSerie,
  desenharColunas,
  desenharLinha,
  type Forma,
  type Grafico,
  partesDe,
  rotuloInteiro,
  valorDe,
} from "../../nucleo";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { useMensagem } from "./contexto";

const FONTE = { 400: fonte.sans, 500: fonte.sansMedia, 600: fonte.sansForte } as const;

function UmaForma({ f }: { f: Forma }) {
  if (f.k === "bola") return <Circle cx={f.x} cy={f.y} r={f.r} fill={f.cor} stroke="#fff" strokeWidth={2} />;
  if (f.k === "texto")
    return (
      <TextoSvg x={f.x} y={f.y} fontSize={f.t} fontFamily={FONTE[f.peso]} fill={f.cor} textAnchor={f.lado}>
        {f.v}
      </TextoSvg>
    );
  return (
    <Path
      d={f.d}
      fill={f.cor ?? "none"}
      stroke={f.traco}
      strokeWidth={f.grossura}
      strokeDasharray={f.tracejado}
      strokeLinecap={f.cor || f.tracejado ? undefined : "round"}
      strokeLinejoin="round"
      opacity={f.opaco}
    />
  );
}

export const Legenda = ({ itens }: { itens: [string, string][] }) => (
  <View style={s.legenda}>
    {itens.map(([t, c]) => (
      <View key={t} style={s.legendaItem}>
        <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: c }} />
        <T style={s.legendaTexto}>{t}</T>
      </View>
    ))}
  </View>
);

/** `w`: a largura que ele tem; `h`: a altura do desenho. */
export function DesenhoDoGrafico({ g, w, h }: { g: Grafico; w: number; h?: number }) {
  if (g.tipo === "barras") return <Barras itens={g.rotulos.map((r, i) => barra(g, r, i))} />;
  if (g.tipo === "partes") return <Partes g={g} />;
  return <Eixos g={g} w={w} h={h ?? 160} />;
}

const barra = (g: Grafico, nome: string, i: number) => {
  const v = g.series[0].valores[i];
  return {
    nome,
    v: v ?? 0,
    texto: v === null ? "sem dado" : valorDe(g, v),
    fraca: g.estimativa.includes(i) || (g.destaque !== null && g.destaque !== i),
  };
};

export function Barras({ itens }: { itens: { nome: string; v: number; texto: string; fraca?: boolean }[] }) {
  const max = Math.max(...itens.map((b) => b.v)) || 1;
  const sobra = Math.max(74, ...itens.map((b) => b.texto.length * 8 + 12));
  const [cabe, setCabe] = useState(0);
  return (
    <View style={{ gap: 10 }}>
      {itens.map((b, i) => (
        <View key={b.nome} accessible accessibilityLabel={`${b.nome}: ${b.texto}`} style={s.barra}>
          <T style={s.barraNome}>{b.nome}</T>
          <View style={s.barraLado} onLayout={i ? undefined : (e) => setCabe(e.nativeEvent.layout.width)}>
            <View
              style={[
                s.barraCheia,
                {
                  width: Math.max(2, (cabe - sobra) * (b.v / max)),
                  backgroundColor: b.fraca ? COR_FRACA : CORES_DAS_SERIES[0],
                },
              ]}
            />
            <T style={s.barraValor}>{b.texto}</T>
          </View>
        </View>
      ))}
    </View>
  );
}

function Partes({ g }: { g: Grafico }) {
  const ps = partesDe(g);
  return (
    <>
      <View accessible accessibilityRole="image" accessibilityLabel={g.frase} style={s.partes}>
        {ps.map((p) => (
          <View key={p.nome} style={[s.parte, { flex: p.parte, backgroundColor: p.fundo }]}>
            {p.parte >= 0.12 && (
              <T
                numberOfLines={1}
                style={{ fontSize: 13, fontFamily: fonte.sansForte, color: p.letra }}
              >{`${Math.round(p.parte * 100)}%`}</T>
            )}
          </View>
        ))}
      </View>
      <Legenda itens={ps.map((p) => [`${p.nome}, ${p.texto}`, p.fundo])} />
    </>
  );
}

function Eixos({ g, w, h }: { g: Grafico; w: number; h: number }) {
  const { foto } = useMensagem();
  const [ativo, setAtivo] = useState<number | null>(null);
  const comeco = useRef<number | null>(null);
  const d = (g.tipo === "colunas" ? desenharColunas : desenharLinha)(g, { w, h, cel: true }, ativo);
  const perto = (x: number) => d.xs.reduce((m, v, i) => (Math.abs(v - x) < Math.abs(d.xs[m] - x) ? i : m), 0);
  const varias = g.series.length > 1;
  const andar = (n: number) => setAtivo((a) => Math.max(0, Math.min(g.rotulos.length - 1, (a ?? -1) + n)));
  const dito =
    ativo === null
      ? g.frase
      : `${rotuloInteiro(g.rotulos[ativo])}: ${g.series.map((x) => `${varias ? `${x.nome} ` : ""}${valorDe(g, x.valores[ativo])}`).join(", ")}`;
  return (
    <View style={{ gap: 6 }}>
      {ativo !== null && (
        <View style={s.valor}>
          <T style={s.valorNome}>{rotuloInteiro(g.rotulos[ativo])}</T>
          {g.series.map((x, i) => (
            <T key={x.nome} style={s.valorNumero}>
              {varias && <T style={[s.valorNome, { color: corDaSerie(g, i) }]}>{`${x.nome} `}</T>}
              {valorDe(g, x.valores[ativo])}
            </T>
          ))}
        </View>
      )}
      {varias && g.tipo === "colunas" && <Legenda itens={g.series.map((x, i) => [x.nome, corDaSerie(g, i)])} />}
      <View
        accessible
        accessibilityRole={foto ? "image" : "adjustable"}
        accessibilityLabel={dito}
        accessibilityHint={foto ? undefined : "Deslize para cima ou para baixo para ouvir cada valor"}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => andar(e.nativeEvent.actionName === "increment" ? 1 : -1)}
        onStartShouldSetResponder={() => !foto}
        // rolar a conversa continua sendo da conversa; só o arrasto de lado passa pelas colunas
        onMoveShouldSetResponder={() => false}
        onResponderTerminationRequest={() => true}
        onResponderGrant={(e) => {
          comeco.current = ativo;
          setAtivo(perto(e.nativeEvent.locationX));
        }}
        onResponderMove={(e) => setAtivo(perto(e.nativeEvent.locationX))}
        onResponderRelease={(e) => {
          // tocar de novo na mesma coluna guarda o valor
          if (perto(e.nativeEvent.locationX) === comeco.current) setAtivo(null);
        }}
        style={{ width: w, height: h }}
      >
        <View pointerEvents="none">
          <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
            {d.formas.map((f, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: formas na ordem do desenho
              <UmaForma key={i} f={f} />
            ))}
          </Svg>
        </View>
      </View>
      {g.estimativa.length > 0 && (
        <Legenda
          itens={[
            ...(g.estimativa.length < g.rotulos.length ? [["Já certo", CORES_DAS_SERIES[0]] as [string, string]] : []),
            ["Estimativa minha", COR_FRACA],
          ]}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  legenda: { flexDirection: "row", flexWrap: "wrap", columnGap: 18, rowGap: 4 },
  legendaItem: { flexDirection: "row", alignItems: "center", gap: 7 },
  legendaTexto: { fontSize: 14, lineHeight: 20, color: cor.apoio },
  barra: { flexDirection: "row", alignItems: "center", gap: 12 },
  barraNome: { width: 104, fontSize: 14, lineHeight: 19 },
  barraLado: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  barraCheia: { height: 18, borderTopRightRadius: 4, borderBottomRightRadius: 4 },
  barraValor: { fontSize: 14, lineHeight: 19, fontFamily: fonte.sansForte, fontVariant: ["tabular-nums"] },
  partes: { flexDirection: "row", gap: 2, height: 28, borderRadius: 6, overflow: "hidden" },
  parte: { justifyContent: "center", paddingLeft: 8, minWidth: 3 },
  valor: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 8 },
  valorNome: { fontSize: 14, color: cor.nevoa },
  valorNumero: { fontSize: 20, lineHeight: 26, fontFamily: fonte.sansForte, fontVariant: ["tabular-nums"] },
});
