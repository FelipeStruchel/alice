/** O evento de um convite da Agenda no celular: a folhinha do calendário, o título, o horário e o local. */
import { StyleSheet, View } from "react-native";
import { type DadosConvite, folhinha, horarioDoEvento } from "../../nucleo";
import type { NomeDesenho } from "../../nucleo/desenhos";
import { cor, fonte } from "../tema";
import { Desenho } from "./aprov";
import { T } from "./base";

export function EventoConvite({ d, apagado }: { d: DadosConvite; apagado?: boolean }) {
  const f = folhinha(d);
  const tinta = apagado ? cor.nevoa : cor.tinta;
  return (
    <View style={s.evento}>
      <View style={s.folha} accessible accessibilityLabel={`${f.semana.toLowerCase()}, ${f.dia} de ${f.mes}`}>
        <T style={s.semana}>{f.semana}</T>
        <T style={[s.dia, { color: tinta }]}>{f.dia}</T>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T style={[s.titulo, { color: tinta }]}>{d.titulo}</T>
        <T style={s.quando}>{[horarioDoEvento(d), d.local].filter(Boolean).join(" · ")}</T>
      </View>
    </View>
  );
}

/** Uma linha com ícone à esquerda: quem é convidado, o choque, de onde veio o pedido. */
export function LinhaComIcone({
  icone,
  children,
  c = cor.apoio,
}: {
  icone: NomeDesenho;
  children: React.ReactNode;
  c?: string;
}) {
  return (
    <View style={s.linha}>
      <View style={{ marginTop: 2 }}>
        <Desenho n={icone} t={15} c={c} e={2} />
      </View>
      <T style={[s.linhaTexto, { color: c }]}>{children}</T>
    </View>
  );
}

export const forte = { fontFamily: fonte.sansForte, color: cor.tinta } as const;

const s = StyleSheet.create({
  evento: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  folha: {
    width: 48,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 10,
    overflow: "hidden",
    alignItems: "stretch",
  },
  semana: {
    backgroundColor: cor.ultramar,
    color: cor.branco,
    fontSize: 11,
    lineHeight: 18,
    fontFamily: fonte.sansForte,
    letterSpacing: 0.5,
    textAlign: "center",
  },
  dia: { fontSize: 20, lineHeight: 30, fontFamily: fonte.sansForte, textAlign: "center" },
  titulo: { fontFamily: fonte.serif, fontSize: 18, lineHeight: 23 },
  quando: { marginTop: 2, fontSize: 13, lineHeight: 19, color: cor.nevoa },
  linha: { flexDirection: "row", gap: 6, alignItems: "flex-start" },
  linhaTexto: { flex: 1, fontSize: 13, lineHeight: 19 },
});
