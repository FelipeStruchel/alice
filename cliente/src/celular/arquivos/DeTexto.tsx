/** Arquivos de texto e de código no celular: o começo no cartão e a prévia de cada jeito. Nada aqui roda. */
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import {
  corDoDesenho,
  ehComando,
  extensaoDoNome,
  FRASE_EM_BRANCO,
  fraseLinhas,
  jeitoDoTexto,
  limparDesenho,
  type OQueMudou,
  type Previa,
} from "../../nucleo";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { Codigo, CodigoNumerado } from "../visual/Codigo";
import { MensagemVisual, MONO } from "../visual/contexto";
import { PaginaDesenho } from "../visual/PaginaDesenho";
import { Formatado } from "../visual/Texto";

export type DeTexto = Extract<Previa, { tipo: "texto" }>;

/** Bilhete e registro não têm prévia no cartão: as poucas palavras deles não ajudam a achar o arquivo. */
export function ComecoDoTexto({ nome, texto }: { nome: string; texto: string }) {
  const jeito = jeitoDoTexto(nome);
  if ((jeito !== "md" && jeito !== "codigo") || ehComando(nome) || !texto.trim()) return null;
  const escondido = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;
  if (jeito === "md")
    return (
      <View {...escondido} pointerEvents="none" style={s.espia}>
        {/* a mesma folha da prévia, reduzida: assim as quebras são as de verdade */}
        <View style={s.folhinha}>
          <MensagemVisual.Provider value={{ foto: true, largura: 420 }}>
            <Formatado texto={texto.slice(0, 1500)} />
          </MensagemVisual.Provider>
        </View>
      </View>
    );
  return (
    <View {...escondido} pointerEvents="none" style={s.espiaCodigo}>
      <View style={{ width: 900 }}>
        <Codigo codigo={texto.split("\n").slice(0, 9).join("\n")} lang={extensaoDoNome(nome)} t={8.5} />
      </View>
    </View>
  );
}

/** Dois jeitos de ver o mesmo arquivo. */
export function DoisJeitos({ nomes, on, mudar }: { nomes: [string, string]; on: 0 | 1; mudar: (x: 0 | 1) => void }) {
  return (
    <View style={s.duas}>
      <View accessibilityLabel="Como mostrar" style={s.duasDentro}>
        {nomes.map((n, i) => (
          <Pressable
            key={n}
            accessibilityRole="button"
            aria-pressed={on === i}
            accessibilityState={{ selected: on === i }}
            onPress={() => mudar(i as 0 | 1)}
            style={[s.dua, on === i && s.duaOn]}
          >
            <T style={[s.duaTexto, on === i && { color: cor.tinta, fontFamily: fonte.sansForte }]}>{n}</T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** O miolo da prévia. `original`: o texto como está no arquivo. */
export function MioloDoTexto({
  nome,
  p,
  original,
  mais,
}: {
  nome: string;
  p: DeTexto;
  original: boolean;
  /** busca as próximas linhas de um arquivo muito comprido */
  mais?: () => void;
}) {
  const { width } = useWindowDimensions();
  const jeito = jeitoDoTexto(nome);
  if (!p.texto)
    return (
      <View style={[s.meio, { backgroundColor: cor.branco }]}>
        <T style={s.vazio}>{FRASE_EM_BRANCO}</T>
      </View>
    );
  const escuro = !((jeito === "md" && !original) || jeito === "bilhete");
  const texto = p.texto.replace(/\n$/, "");
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: escuro ? cor.tinta : cor.branco }}
      contentContainerStyle={{ paddingVertical: escuro ? 16 : 18, paddingHorizontal: escuro ? 18 : 20 }}
    >
      {!escuro && jeito === "md" ? (
        <MensagemVisual.Provider value={{ largura: Math.min(width - 40, 640) }}>
          <Formatado texto={p.texto} />
        </MensagemVisual.Provider>
      ) : !escuro ? (
        <T style={s.bilhete}>{p.texto}</T>
      ) : jeito === "codigo" ? (
        <CodigoNumerado codigo={texto} lang={extensaoDoNome(nome)} />
      ) : (
        <Codigo codigo={texto} lang={jeito === "corrido" ? "" : "md"} t={jeito === "md" ? 13.5 : 13} />
      )}
      {p.cortado && !!p.ate && !!p.linhas && (
        <View style={{ marginTop: 16, gap: 4 }}>
          <T style={[s.pe, escuro && { color: "#D6D8F0" }]}>{fraseLinhas(p.ate, p.linhas)}</T>
          {mais && (
            <Pressable accessibilityRole="button" onPress={mais} style={{ minHeight: 44, justifyContent: "center" }}>
              <T style={[s.link, escuro && { color: cor.branco }]}>Mostrar mais</T>
            </Pressable>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const LARGURA_DA_PAGINA = 480;
/** Uma página que a Alice escreveu, no mesmo espaço fechado dos desenhos. */
export function PaginaDela({ nome, texto }: { nome: string; texto: string }) {
  const limpa = useMemo(() => limparDesenho(texto), [texto]);
  const [falhou, setFalhou] = useState(false);
  if (!limpa || falhou)
    return (
      <View style={[s.meio, { backgroundColor: cor.branco }]}>
        <T accessibilityRole="alert" style={s.vazio}>
          Não consegui mostrar esta página. O código dela está em Código.
        </T>
      </View>
    );
  return (
    <View style={{ flex: 1, backgroundColor: corDoDesenho(limpa) ?? cor.branco }}>
      <PaginaDesenho d={limpa} largura={LARGURA_DA_PAGINA} palavras={nome} zoom aoFalhar={() => setFalhou(true)} />
    </View>
  );
}

export function LinhasQueMudaram({ m }: { m: OQueMudou }) {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: cor.tinta }} contentContainerStyle={{ paddingVertical: 16 }}>
      {m.linhas.map(([sinal, t], i) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do arquivo
          key={i}
          accessible
          accessibilityLabel={`${sinal === "+" ? "Entrou: " : sinal === "-" ? "Saiu: " : ""}${t}`}
          style={[
            s.mudou,
            sinal === "+" && { backgroundColor: "#1F4A38" },
            sinal === "-" && { backgroundColor: "#5A2A33" },
          ]}
        >
          <T style={[s.mono, { width: 14, color: "#D6D8F0" }]}>{sinal === "…" ? "" : sinal}</T>
          <T style={[s.mono, { flex: 1 }]}>{sinal === "…" ? "…" : t}</T>
        </View>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  espia: { height: 190, backgroundColor: "#E3E5F3", overflow: "hidden", alignItems: "center" },
  folhinha: {
    width: 468,
    paddingHorizontal: 40,
    paddingTop: 48,
    minHeight: 420,
    marginTop: 16,
    backgroundColor: cor.branco,
    transform: [{ scale: 0.62 }],
    transformOrigin: "50% 0%",
  },
  espiaCodigo: { height: 120, backgroundColor: cor.tinta, overflow: "hidden", paddingTop: 14, paddingLeft: 14 },
  duas: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: cor.branco,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  duasDentro: { flexDirection: "row", backgroundColor: cor.linhaSuave, borderRadius: 10, padding: 3 },
  dua: { flex: 1, minHeight: 38, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  duaOn: {
    backgroundColor: cor.branco,
    shadowColor: "#1B1F3B",
    shadowOpacity: 0.14,
    shadowRadius: 1.5,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  duaTexto: { fontSize: 14, color: cor.apoio, fontFamily: fonte.sansMedia },
  meio: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  vazio: { textAlign: "center", lineHeight: 24, color: cor.apoio },
  bilhete: { fontSize: 16, lineHeight: 26 },
  pe: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
  link: { fontSize: 15, fontFamily: fonte.sansForte, color: cor.ultramar },
  mudou: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingVertical: 1 },
  mono: { fontFamily: MONO, fontSize: 13, lineHeight: 22, color: "#F1F2FB" },
});
