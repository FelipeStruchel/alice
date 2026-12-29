/** Mais ações de um arquivo no celular: nos três pontinhos, ou segurando o dedo nele. */
import { useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { type Arquivo, quandoDoArquivo } from "../../nucleo";
import { Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Folha } from "../componentes/lembretes";
import { cor, fonte } from "../tema";
import type { AcoesDoArquivo } from "./contexto";
import { Folhinha } from "./pecas";

/** O iPhone não abre outra janela do sistema enquanto a folha ainda está descendo. */
export const depoisDaFolha = (f: () => void) => setTimeout(f, Platform.OS === "ios" ? 450 : 0);

type Quem = Pick<Arquivo, "nome" | "tipo" | "selo" | "autor" | "criado_em">;

export function MenuDoArquivo({ a, acoes, aoFechar }: { a: Quem; acoes: AcoesDoArquivo; aoFechar: () => void }) {
  const item = (rotulo: string, n: "compartilhar" | "baixar" | "trash", fazer: () => void, ultimo = false) => (
    <Pressable
      accessibilityRole="menuitem"
      onPress={() => {
        aoFechar();
        depoisDaFolha(fazer);
      }}
      style={({ pressed }) => [s.item, ultimo && { borderBottomWidth: 0 }, pressed && { opacity: 0.6 }]}
    >
      <Desenho n={n} t={22} c={ultimo ? cor.apagar : cor.tinta} />
      <T style={ultimo && { color: cor.apagar }}>{rotulo}</T>
    </Pressable>
  );
  const quando = quandoDoArquivo(a, new Date());
  return (
    <Folha titulo={`Mais ações: ${a.nome}`} aoFechar={aoFechar}>
      <View>
        <View style={s.quem}>
          <Folhinha tipo={a.tipo} selo={a.selo} t={30} />
          <View style={{ flex: 1 }}>
            <T style={s.nome}>{a.nome}</T>
            <T style={s.quando}>{`${quando.charAt(0).toUpperCase()}${quando.slice(1)}`}</T>
          </View>
        </View>
        {!acoes.grande && item("Compartilhar", "compartilhar", acoes.compartilhar)}
        {!acoes.grande && item("Salvar no celular", "baixar", acoes.salvar)}
        {item("Apagar", "trash", acoes.apagar, true)}
      </View>
    </Folha>
  );
}

/** Os três pontinhos de um cartão. */
export function TresPontos({ a, acoes }: { a: Quem; acoes: AcoesDoArquivo }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Mais ações: ${a.nome}`}
        onPress={() => setAberto(true)}
        hitSlop={4}
        style={s.pontos}
      >
        <Desenho n="mais" t={20} c={cor.apoio} e={2} />
      </Pressable>
      {aberto && <MenuDoArquivo a={a} acoes={acoes} aoFechar={() => setAberto(false)} />}
    </>
  );
}

const s = StyleSheet.create({
  quem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  nome: { fontSize: 15, lineHeight: 21, fontFamily: fonte.sansForte },
  quando: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 52,
    paddingHorizontal: 2,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  pontos: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
