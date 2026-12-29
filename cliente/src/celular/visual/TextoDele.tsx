/** O que ele escreve, no celular: fica como digitou. Só as crases ganham forma, e uma mensagem enorme encolhe. */
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { type FotoDaMensagem, fraseDaFoto, partesDaMensagem } from "../../nucleo";
import { Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor } from "../tema";
import { CaixaDeCodigo } from "./Codigo";
import { MONO } from "./contexto";
import { Link } from "./Tabela";

const LINHAS = 12;
const LETRAS_POR_LINHA = 34;
const comprida = (t: string) =>
  t.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / LETRAS_POR_LINHA)), 0) > LINHAS;

export const temForma = (t: string) => t.includes("`") || comprida(t);

export function TextoDele({ texto, balao }: { texto: string; balao: object }) {
  return (
    <View style={s.tudo}>
      {partesDaMensagem(texto).map((p, i) =>
        p.t === "codigo" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: partes na ordem da mensagem
          <View key={i} style={s.codigo}>
            <CaixaDeCodigo b={p} soCopiar />
          </View>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: partes na ordem da mensagem
          <Balao key={i} fios={p.c} longo={comprida(p.texto)} style={balao} />
        ),
      )}
    </View>
  );
}

function Balao({ fios, longo, style }: { fios: { cod: boolean; v: string }[]; longo: boolean; style: object }) {
  const [aberto, setAberto] = useState(false);
  return (
    <View style={style}>
      <T style={s.texto} numberOfLines={longo && !aberto ? LINHAS : undefined}>
        {fios.map((f, i) =>
          f.cod ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
            <Text key={i} style={s.cod}>
              {f.v}
            </Text>
          ) : (
            f.v
          ),
        )}
      </T>
      {longo && (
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
