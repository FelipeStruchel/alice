/** O que ele escreve, no celular: fica como digitou. Só as crases ganham forma, e uma mensagem enorme encolhe. */
import { useContext, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  type FotoDaMensagem,
  fraseDaFoto,
  type Marcacao,
  marcarDele,
  type ParteDele,
  partesDaMensagem,
  pedacosEscondidos,
} from "../../nucleo";
import { Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor } from "../tema";
import { CaixaDeCodigo } from "./Codigo";
import { Achando, MONO } from "./contexto";
import { Link } from "./Tabela";
import { Acha, CaixaAchada } from "./Texto";

const LINHAS = 12;
const LETRAS_POR_LINHA = 34;
const comprida = (t: string) =>
  t.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / LETRAS_POR_LINHA)), 0) > LINHAS;

export const temForma = (t: string) => t.includes("`") || t.includes("[REDIGIDO:") || comprida(t);

type Pedacos = Extract<ParteDele, { t: "texto" }>["c"];

function usePartes(texto: string, achou?: Marcacao) {
  return useMemo(() => {
    const ps = partesDaMensagem(texto);
    return achou ? marcarDele(ps, achou) : ps;
  }, [texto, achou]);
}

/** Uma mensagem curta dele, com o que a busca achou. */
export function SoFrase({ texto, achou }: { texto: string; achou: Marcacao }) {
  return usePartes(texto, achou).map((p) => (p.t === "texto" ? <Miolo key="frase" fios={p.c} /> : null));
}

export function TextoDele({ texto, balao, achou }: { texto: string; balao: object; achou?: Marcacao }) {
  return (
    <View style={s.tudo}>
      {usePartes(texto, achou).map((p, i) =>
        p.t === "codigo" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: partes na ordem da mensagem
          <View key={i} style={s.codigo}>
            <CaixaAchada n={p.acha}>
              <CaixaDeCodigo b={p} soCopiar />
            </CaixaAchada>
          </View>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: partes na ordem da mensagem
          <Balao key={i} fios={p.c} longo={comprida(p.texto)} style={balao} />
        ),
      )}
    </View>
  );
}

function Miolo({ fios }: { fios: Pedacos }) {
  return fios.map((f, i) => {
    // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
    const v = f.acha === undefined ? f.v : <Acha key={i} n={f.acha} v={f.v} />;
    if (f.acha === undefined && f.v.includes("[REDIGIDO:"))
      return pedacosEscondidos(f.v).map((p, j) =>
        p.escondido ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <Text key={`${i}.${j}`} style={s.escondido}>{`\u00A0${p.texto}\u00A0`}</Text>
        ) : (
          p.texto
        ),
      );
    if (!f.cod) return v;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
      <Text key={i} style={s.cod}>
        {v}
      </Text>
    );
  });
}

function Balao({ fios, longo, style }: { fios: Pedacos; longo: boolean; style: object }) {
  const [abriu, setAberto] = useState(false);
  // procurando, a mensagem comprida abre: o trecho pode estar no fim dela
  const achando = useContext(Achando) !== null && fios.some((f) => f.acha !== undefined);
  const aberto = abriu || achando;
  return (
    <View style={style}>
      <T style={s.texto} numberOfLines={longo && !aberto ? LINHAS : undefined}>
        <Miolo fios={fios} />
      </T>
      {longo && !achando && (
        <Link
          rotulo={aberto ? "Mostrar menos" : "Mostrar tudo"}
          icone={aberto ? "up" : "down"}
          fazer={() => setAberto((x) => !x)}
        />
      )}
    </View>
  );
}

/** "Deixei em Aprovações: Gastos da casa para Marina, pelo WhatsApp." */
export function LinhaDaFotoFeita({ f, verAprovacoes }: { f: FotoDaMensagem; verAprovacoes: () => void }) {
  return (
    <View accessibilityLiveRegion="polite" style={s.feita}>
      <Desenho
        n={f.estado === "pronta" ? "check" : f.estado === "falhou" ? "alert" : "foto"}
        t={20}
        c={cor.apoio}
        e={2}
      />
      <T style={s.feitaTexto}>
        {fraseDaFoto(f)}
        {f.estado === "pronta" && (
          <>
            {" "}
            <Text accessibilityRole="link" onPress={verAprovacoes} style={s.link}>
              Ver em Aprovações
            </Text>
          </>
        )}
      </T>
    </View>
  );
}

const s = StyleSheet.create({
  tudo: { alignSelf: "stretch", alignItems: "flex-end", gap: 8 },
  codigo: { width: 290, maxWidth: "88%" },
  texto: { fontSize: 16, lineHeight: 24 },
  cod: { fontFamily: MONO, fontSize: 13.5, backgroundColor: "#E4E6F4" },
  escondido: { fontSize: 14, color: cor.apoio, backgroundColor: cor.ladoClaro },
  feita: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  feitaTexto: { flex: 1, fontSize: 15, lineHeight: 22, color: cor.apoio },
  link: { color: cor.ultramar, textDecorationLine: "underline" },
});
