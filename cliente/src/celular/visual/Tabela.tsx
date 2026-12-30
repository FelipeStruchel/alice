/** A tabela da resposta no celular: até três colunas cabem na conversa; as largas rolam para o lado e abrem na tela toda. */
import { useContext, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { type Fio, naoSei, type Tabela, tabelaEmHtml, tabelaEmTsv, textoDaCelula } from "../../nucleo";
import { copiarRico } from "../arquivos/aparelho";
import { Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { Achando, useLargura, useMensagem } from "./contexto";
import { AvisoDaFoto, LinhaDaFoto, temLinha, useFoto } from "./foto";
import { type Item, MenuQueSobe, TresPontos } from "./Menus";
import { Some } from "./Some";
import { Fios } from "./Texto";
import { BotaoDoPe, Visor } from "./Visor";

const LINHAS_A_MOSTRA = 10;
const CABEM = 3;
const LETRA = 7.4;
const LADO = 24;

/** A largura de cada coluna: a de número mostra o número inteiro, e as outras dividem o que sobra. */
export function larguras(t: Tabela, cabe: number, letra = 1): { colunas: number[]; larga: boolean } {
  const natural = t.cab.map((c, i) => {
    const textos = [c, ...t.linhas.map((l) => l[i] ?? []), ...(t.total ? [t.total[i] ?? []] : [])].map(textoDaCelula);
    const n = Math.max(...textos.map((x) => x.length));
    const palavra = Math.max(...textos.map((x) => Math.max(...x.split(/\s/).map((p) => p.length)))) + 1; // folga para o m e o negrito
    const w = (q: number) => Math.ceil(q * LETRA * letra) + LADO;
    return { cheia: Math.min(w(n), 210), minima: t.numeros[i] ? w(n) : Math.min(w(palavra), 150) };
  });
  const soma = (k: "cheia" | "minima") => natural.reduce((x, c) => x + c[k], 0);
  if (soma("cheia") <= cabe) {
    const sobra = (cabe - soma("cheia")) / natural.length;
    return { colunas: natural.map((c) => c.cheia + sobra), larga: false };
  }
  if (natural.length <= CABEM && soma("minima") <= cabe) {
    // encolhe quem é de texto, que pode quebrar em duas linhas
    const pede = natural.map((c) => c.cheia - c.minima);
    const k = (cabe - soma("minima")) / (pede.reduce((a, b) => a + b, 0) || 1);
    return { colunas: natural.map((c, i) => c.minima + pede[i] * k), larga: false };
  }
  return { colunas: natural.map((c) => Math.max(c.cheia, 96)), larga: true };
}

export function TabelaCrua({
  t,
  cabe,
  linhas,
  chegando,
  letra = 14,
}: {
  t: Tabela;
  cabe: number;
  linhas?: number;
  chegando?: boolean;
  letra?: number;
}) {
  const { colunas } = useMemo(() => larguras(t, cabe, letra / 14), [t, cabe, letra]);
  const ver = linhas === undefined ? t.linhas : t.linhas.slice(0, linhas);
  const linha = (l: Fio[][], k: string, tipo: "cab" | "linha" | "total", ultima = false) => (
    <View key={k} style={[s.linha, tipo === "cab" && s.cab, tipo === "total" && s.total, ultima && s.semRisco]}>
      {colunas.map((w, i) => {
        const c = l[i] ?? [];
        const incerto = naoSei(textoDaCelula(c));
        return (
          <T
            // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem da tabela
            key={i}
            style={[
              s.cel,
              { width: w, fontSize: letra, lineHeight: Math.round(letra * 1.45) },
              i === 0 && { fontFamily: fonte.sansMedia },
              tipo !== "linha" && { fontFamily: fonte.sansForte },
              t.numeros[i] && s.numero,
              incerto && s.naoSei,
            ]}
          >
            {incerto ? "não sei" : <Fios c={c} sans />}
          </T>
        );
      })}
    </View>
  );
  return (
    <View style={{ backgroundColor: cor.branco }}>
      {linha(t.cab, "cab", "cab")}
      {ver.map((l, i) => linha(l, String(i), "linha", i === ver.length - 1 && !chegando))}
      {chegando && <View style={{ height: 40 }} />}
      {t.total && !chegando && linhas === undefined && linha(t.total, "total", "total")}
    </View>
  );
}

export function TabelaDaResposta({
  t,
  chegando,
  titulo = "Tabela",
}: {
  t: Tabela;
  chegando?: boolean;
  titulo?: string;
}) {
  const { foto } = useMensagem();
  const cabe = useLargura() - 2;
  const [aberta, setAberta] = useState(false);
  const [toda, setToda] = useState(false);
  const [menu, setMenu] = useState(false);
  const [noFim, setNoFim] = useState(false);
  const { colunas, larga } = useMemo(() => larguras(t, cabe), [t, cabe]);
  const f = useFoto(titulo, { peca: () => <TabelaDaResposta t={t} titulo={titulo} /> });
  // procurando, a tabela abre: a linha pode estar no fim dela
  const achando = (useContext(Achando) ?? -1) >= 0;
  if (foto) return <TabelaCrua t={t} cabe={cabe} />;
  const comprida = !chegando && !aberta && !achando && t.linhas.length > LINHAS_A_MOSTRA;
  const itens: Item[] = [
    ...f.itens,
    {
      icone: "tabela",
      rotulo: "Copiar a tabela",
      fazer: () =>
        void copiarRico(tabelaEmHtml(t), tabelaEmTsv(t)).then(
          () => f.dizer("Tabela copiada"),
          () => f.dizer("Não consegui copiar agora. Tente de novo.", true),
        ),
    },
  ];
  const largo = colunas.reduce((a, b) => a + b, 0);
  const crua = <TabelaCrua t={t} cabe={cabe} linhas={comprida ? LINHAS_A_MOSTRA : undefined} chegando={chegando} />;
  const pe = larga || comprida || temLinha(f);
  return (
    <>
      <Pressable
        accessible={false}
        onLongPress={chegando ? undefined : () => setMenu(true)}
        delayLongPress={350}
        style={s.moldura}
      >
        {larga ? (
          <View>
            <ScrollView
              horizontal
              nestedScrollEnabled
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={64}
              onScroll={(e) => setNoFim(e.nativeEvent.contentOffset.x + cabe >= largo - 2)}
            >
              {crua}
            </ScrollView>
            {!noFim && <Some lado="direita" tom="#FFFFFF" t={32} />}
          </View>
        ) : (
          crua
        )}
        {pe && (
          <View style={s.pe}>
            {temLinha(f) ? (
              <LinhaDaFoto f={f} />
            ) : (
              <>
                {comprida && (
                  <Link rotulo={`Mostrar as ${t.linhas.length} linhas`} icone="down" fazer={() => setAberta(true)} />
                )}
                {larga && <Link rotulo="Abrir maior" icone="tela" fazer={() => setToda(true)} />}
              </>
            )}
          </View>
        )}
      </Pressable>
      <AvisoDaFoto f={f} />
      {f.palco}
      {menu && (
        <MenuQueSobe
          titulo={titulo}
          itens={[{ icone: "tela", rotulo: "Abrir na tela toda", fazer: () => setToda(true) }, ...itens]}
          aoFechar={() => setMenu(false)}
        />
      )}
      {toda && (
        <Visor
          titulo={titulo}
          sub={`Tabela, ${t.linhas.length} linhas`}
          fundo={cor.papel}
          mais={<TresPontos titulo={titulo} itens={itens} />}
          aviso={temLinha(f) ? <LinhaDaFoto f={f} /> : <AvisoDaFoto f={f} />}
          aoFechar={() => setToda(false)}
          pe={
            <>
              <BotaoDoPe rotulo="Compartilhar" icone="compartilhar" onPress={f.compartilhar} />
              <BotaoDoPe rotulo="Salvar foto" icone="foto" tipo="secundario" onPress={f.salvar} />
            </>
          }
        >
          <TabelaToda t={t} />
        </Visor>
      )}
    </>
  );
}

/** Na tela toda, a letra é maior e o começo de cada coluna fica à vista enquanto ele arrasta. */
function TabelaToda({ t }: { t: Tabela }) {
  const [cabe, setCabe] = useState(0);
  const { colunas, larga } = useMemo(() => larguras(t, cabe, 15 / 14), [t, cabe]);
  const largo = colunas.reduce((a, b) => a + b, 0);
  const [x, setX] = useState(0);
  return (
    <ScrollView style={{ flex: 1 }} onLayout={(e) => setCabe(e.nativeEvent.layout.width)}>
      {cabe > 0 && (
        <View>
          <ScrollView
            horizontal
            nestedScrollEnabled
            scrollEnabled={larga}
            scrollEventThrottle={64}
            onScroll={(e) => setX(e.nativeEvent.contentOffset.x)}
          >
            <TabelaCrua t={t} cabe={cabe} letra={15} />
          </ScrollView>
          {larga && x + cabe < largo - 2 && <Some lado="direita" tom="#FFFFFF" t={36} />}
        </View>
      )}
      {larga && <T style={s.dica}>Arraste para o lado para ver as outras colunas, ou vire o celular.</T>}
    </ScrollView>
  );
}

export const Link = ({
  rotulo,
  icone,
  fazer,
}: {
  rotulo: string;
  icone?: Parameters<typeof Desenho>[0]["n"];
  fazer: () => void;
}) => (
  <Pressable accessibilityRole="button" onPress={fazer} style={s.link}>
    {icone && <Desenho n={icone} t={16} c={cor.ultramar} e={2} />}
    <T style={s.linkTexto}>{rotulo}</T>
  </Pressable>
);

const s = StyleSheet.create({
  moldura: {
    width: "100%",
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    overflow: "hidden",
  },
  linha: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: cor.linhaSuave },
  semRisco: { borderBottomWidth: 0 },
  cab: { backgroundColor: cor.linhaSuave, borderBottomColor: cor.linhaForte, alignItems: "flex-end" },
  total: { borderTopWidth: 1, borderTopColor: cor.linhaForte, borderBottomWidth: 0 },
  cel: { paddingVertical: 10, paddingHorizontal: 12 },
  numero: { textAlign: "right", fontVariant: ["tabular-nums"] },
  naoSei: { color: cor.nevoa, fontStyle: "italic" },
  pe: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 18,
    minHeight: 45,
    borderTopWidth: 1,
    borderTopColor: cor.linha,
    paddingHorizontal: 16,
  },
  dica: { margin: 16, marginTop: 14, fontSize: 14, lineHeight: 21, color: cor.nevoa },
  link: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  linkTexto: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.ultramar },
});
