/** A resposta da Alice formatada no celular: a mesma leitura do PC, com a letra e as medidas do celular. */
import { memo, useContext, useMemo } from "react";
import { Linking, StyleSheet, Text, type TextStyle, View } from "react-native";
import {
  type Bloco,
  type Fio,
  type ItemDeLista,
  ler,
  linksQueEnganam,
  type Marcacao,
  marcarBlocos,
  nomeDaTabela,
  plano,
} from "../../nucleo";
import { Desenho } from "../componentes/aprov";
import { estilos as base, T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { CaixaDeCodigo } from "./Codigo";
import { Achando, MONO, useMensagem } from "./contexto";
import { DesenhoLivre } from "./DesenhoLivre";
import { PecaDaResposta } from "./Pecas";
import { TabelaDaResposta } from "./Tabela";

const Cursor = () => <T style={base.cursor}>▍</T>;

/**
 * Pedaços dentro de um texto: só o que muda, porque o resto vem do texto de fora. `sans`: a letra de cartões e tabelas.
 */
export function Fios({ c, cursor, sans }: { c: Fio[]; cursor?: boolean; sans?: boolean }) {
  const { foto } = useMensagem();
  return (
    <>
      {c.map((f, i) => {
        const k = i;
        if (f.t === "texto") return f.v.replace(/R\$ (?=\d)/g, "R$\u00a0"); // o valor não se separa do cifrão
        if (f.t === "quebra") return "\n";
        if (f.t === "cod")
          return (
            <Text key={k} style={s.cod}>
              {f.c ? <Fios c={f.c} sans={sans} /> : f.v}
            </Text>
          );
        if (f.t === "acha") return <Acha key={k} n={f.n} v={f.v} />;
        if (f.t === "link") return <Link key={k} f={f} sans={sans} />;
        const dentro = <Fios c={f.c} sans={sans} />;
        const estilo: TextStyle | false =
          f.t === "mem"
            ? !foto && { backgroundColor: cor.marca }
            : f.t === "forte"
              ? { fontFamily: sans ? fonte.sansForte : fonte.serifForte }
              : { fontFamily: sans ? fonte.sans : fonte.serifItalica, fontStyle: sans ? "italic" : undefined };
        return (
          <Text key={k} style={estilo}>
            {dentro}
          </Text>
        );
      })}
      {cursor && <Cursor />}
    </>
  );
}

/** O que a busca achou: lavanda, e azul o trecho em que ele está. */
export function Acha({ n, v }: { n: number; v: string }) {
  const agora = useContext(Achando) === n;
  return (
    <Text
      testID="achado"
      style={agora ? { backgroundColor: cor.ultramar, color: cor.branco } : { backgroundColor: ACHA, color: cor.tinta }}
    >
      {v}
    </Text>
  );
}
export const ACHA = "#DADCFB";

/** Uma caixa (código, cartão, desenho) com o que ele procurou dentro ganha um contorno. */
export function CaixaAchada({ n, children }: { n?: number; children: React.ReactNode }) {
  const atual = useContext(Achando);
  if (n === undefined) return children;
  return (
    <View style={{ borderWidth: 3, margin: -3, borderRadius: 19, borderColor: atual === n ? cor.ultramar : ACHA }}>
      {children}
    </View>
  );
}

/** Abre no navegador do celular. O que diz um site e leva a outro não vira link. */
function Link({ f, sans }: { f: Extract<Fio, { t: "link" }>; sans?: boolean }) {
  if (f.engana) return <Fios c={f.c} sans={sans} />;
  return (
    <>
      <Text accessibilityRole="link" style={s.link} onPress={() => Linking.openURL(f.href).catch(() => {})}>
        <Fios c={f.c} sans={sans} />
      </Text>
      {!f.cru && <Text style={s.site}>{` (${f.site.replace(/ /g, "\u00a0")})`}</Text>}
    </>
  );
}

function Enganosos({ c }: { c: Fio[] }) {
  return linksQueEnganam(c).map((l) => (
    <View key={`${l.diz} ${l.site}`} accessibilityRole="alert" style={s.aviso}>
      <Desenho n="alert" t={18} c="#5C3A00" e={2} />
      <T style={s.avisoTexto}>
        {`Esse link não leva a ${l.diz}. Ele abre `}
        <Text style={{ fontFamily: fonte.sansForte }}>{l.site}</Text>
        {", então deixei sem clique."}
      </T>
    </View>
  ));
}

export function Blocos({ bs, cursor }: { bs: Bloco[]; cursor?: boolean }) {
  return (
    <>
      {bs.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do texto, que só cresce
        <UmBloco key={i} b={b} nome={nomeDaTabela(bs, i)} cursor={cursor && i === bs.length - 1} />
      ))}
      {cursor && !bs.length && <Cursor />}
    </>
  );
}

function UmBloco({ b, cursor, nome }: { b: Bloco; cursor?: boolean; nome?: string }) {
  switch (b.t) {
    case "p":
      return (
        <>
          <T style={base.alice}>
            <Fios c={b.c} cursor={cursor} />
          </T>
          <Enganosos c={b.c} />
        </>
      );
    case "titulo":
      return (
        <T accessibilityRole="header" style={[s.titulo, TITULOS[b.n]]}>
          <Fios c={b.c} cursor={cursor} />
        </T>
      );
    case "citacao":
      return (
        <View style={s.cita}>
          {b.blocos.map((x, i) =>
            x.t === "p" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do texto
              <T key={i} style={[base.alice, s.citaTexto]}>
                <Fios c={x.c} cursor={cursor && i === b.blocos.length - 1} />
              </T>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do texto
              <UmBloco key={i} b={x} />
            ),
          )}
        </View>
      );
    case "lista":
      return <Lista b={b} cursor={cursor} />;
    case "codigo":
      return (
        <CaixaAchada n={b.acha}>
          <CaixaDeCodigo b={b} vivo={cursor && !b.fechado} />
        </CaixaAchada>
      );
    case "tabela":
      return <TabelaDaResposta t={b.tabela} titulo={nome} chegando={!!cursor && !b.fechado} />;
    case "desenho":
      return (
        <CaixaAchada n={b.acha}>
          <DesenhoLivre b={b} />
        </CaixaAchada>
      );
    case "peca":
      return (
        <CaixaAchada n={b.acha}>
          <PecaDaResposta b={b} />
        </CaixaAchada>
      );
  }
}

function Lista({ b, cursor, dentro }: { b: Extract<Bloco, { t: "lista" }>; cursor?: boolean; dentro?: boolean }) {
  return (
    <View accessibilityRole="list" style={{ gap: dentro ? 4 : 8, marginTop: dentro ? 6 : 0 }}>
      {b.itens.map((x, i) => {
        const meu = cursor && i === b.itens.length - 1;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: itens na ordem da lista
          <View key={i} style={{ flexDirection: "row", gap: b.ordenada ? 10 : 12 }}>
            <Sinal x={x} n={b.ordenada ? b.inicio + i : 0} dentro={dentro} />
            <View style={{ flex: 1 }}>
              <T style={[base.alice, s.item, x.feito && { color: cor.nevoa }]}>
                <Fios c={x.c} cursor={meu && !x.blocos.length} />
              </T>
              <Enganosos c={x.c} />
              {x.blocos.map((y, k) =>
                y.t === "lista" ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do texto
                  <Lista key={k} b={y} cursor={meu && k === x.blocos.length - 1} dentro />
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do texto
                  <View key={k} style={{ marginTop: 6 }}>
                    <UmBloco b={y} cursor={meu && k === x.blocos.length - 1} />
                  </View>
                ),
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Sinal({ x, n, dentro }: { x: ItemDeLista; n: number; dentro?: boolean }) {
  if (x.feito !== undefined)
    return (
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={x.feito ? "Feito" : "Falta fazer"}
        style={[s.caixinha, x.feito && s.feita]}
      >
        {x.feito && <Desenho n="check" t={14} c={cor.branco} e={3} />}
      </View>
    );
  if (n) return <T style={s.num}>{`${n}.`}</T>;
  return <View style={[s.bola, dentro && s.bolaVazia]} />;
}

/** Só uma frase, no máximo com o amarelo da memória. */
export const ehSoFrase = (bs: Bloco[]) =>
  bs.length <= 1 &&
  bs.every((b) => b.t === "p" && b.c.every((f) => f.t === "texto" || f.t === "quebra" || f.t === "mem"));

export const Resposta = memo(function Resposta({
  texto,
  cursor,
  achou,
}: {
  texto: string;
  cursor?: boolean;
  /** o que a busca nesta conversa achou nela */
  achou?: Marcacao;
}) {
  const { parada } = useMensagem();
  const todos = useMemo(() => {
    const lidos = ler(texto, cursor);
    return achou ? marcarBlocos(lidos, achou) : lidos;
  }, [texto, cursor, achou]);
  const u = todos[todos.length - 1];
  // parou no meio de um cartão: um pedaço dele não aparece
  const bs = parada && u && (u.t === "peca" || u.t === "desenho") && !u.fechado ? todos.slice(0, -1) : todos;
  return (
    <View style={{ gap: 10 }}>
      <Blocos bs={bs} cursor={cursor} />
    </View>
  );
});

/** Um texto dela fora da conversa (relatório, arquivo .md), com a mesma leitura. */
export function Formatado({ texto }: { texto: string }) {
  const bs = useMemo(() => ler(texto), [texto]);
  return (
    <View style={{ gap: 10 }}>
      <Blocos bs={bs} />
    </View>
  );
}

/** Dentro de uma frase que já tem o próprio texto: negrito, código, link e memória, sem blocos. */
export function EmLinha({ texto, sans }: { texto: string; sans?: boolean }) {
  const bs = useMemo(() => ler(texto), [texto]);
  return (
    <>
      {bs.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do texto
        <Text key={i}>
          {i > 0 && " "}
          {b.t === "p" || b.t === "titulo" ? (
            <Fios c={b.c} sans={sans} />
          ) : b.t === "lista" ? (
            b.itens.map((x) => plano(x.c)).join(", ")
          ) : null}
        </Text>
      ))}
    </>
  );
}

const TITULOS = StyleSheet.create({
  1: { fontSize: 24, lineHeight: 30, marginTop: 8 },
  2: { fontSize: 19, lineHeight: 24, marginTop: 8 },
  3: { fontSize: 18, lineHeight: 23, marginTop: 4 },
});
const s = StyleSheet.create({
  titulo: { fontFamily: fonte.serifMedia, letterSpacing: -0.1 },
  cod: { fontFamily: MONO, fontSize: 14.5, backgroundColor: "#E4E6F4", color: cor.tinta, borderRadius: 5 },
  link: { color: cor.ultramar, textDecorationLine: "underline" },
  site: { fontFamily: fonte.sans, fontSize: 14, color: cor.nevoa },
  aviso: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: "#FDF3DC",
    borderWidth: 1,
    borderColor: "#F2B544",
    borderRadius: 12,
    padding: 12,
    marginTop: 6,
  },
  avisoTexto: { flex: 1, fontSize: 15, lineHeight: 22, color: "#5C3A00" },
  cita: { borderLeftWidth: 3, borderLeftColor: cor.linhaForte, paddingLeft: 16, paddingVertical: 2, gap: 8 },
  citaTexto: { fontFamily: fonte.serifItalica, color: cor.apoio },
  item: { lineHeight: 28 },
  num: { width: 22, fontSize: 15, lineHeight: 28, fontFamily: fonte.sansForte, color: cor.nevoa },
  bola: { width: 6, height: 6, borderRadius: 3, marginTop: 11, backgroundColor: "#8E92B8" },
  bolaVazia: { backgroundColor: "transparent", borderWidth: 1.5, borderColor: "#8E92B8" },
  caixinha: {
    width: 20,
    height: 20,
    borderRadius: 5,
    marginTop: 4,
    borderWidth: 1.8,
    borderColor: "#8E92B8",
    backgroundColor: cor.branco,
    alignItems: "center",
    justifyContent: "center",
  },
  feita: { borderColor: cor.verde, backgroundColor: cor.verde },
});
