/** No alto da conversa: o nome, a frente ou o dia, os três pontos, o aviso do nome que a Alice deu e a faixa de
 * procurar nela. Quadros 13, 15 e 18. */
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { type Conversa, dataDaConversa, nomeDaConversa } from "../../nucleo";
import { Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Pontos, Voltar } from "../componentes/icones";
import { cor, fonte } from "../tema";
import { useDasConversas } from "./contexto";

export function Alto({
  c,
  provisorio,
  nova,
  voltar,
  procurarNela,
  abrirFrente,
}: {
  /** ausente: a conversa acabou de começar, ou a lista ainda não chegou */
  c?: Conversa;
  provisorio: string;
  /** começou agora, neste celular */
  nova: boolean;
  voltar: () => void;
  procurarNela: () => void;
  abrirFrente: (id: string) => void;
}) {
  const { sabe, abrirFolha } = useDasConversas();
  // o nome que chegou enquanto ele estava aqui: a frase some quando ele sai da conversa ou troca o nome
  const nomeDe = c?.nome_de;
  const era = useRef(nomeDe);
  const [deu, setDeu] = useState(false);
  useEffect(() => {
    if (era.current === "comeco" && nomeDe === "alice") setDeu(true);
    if (nomeDe !== "alice") setDeu(false);
    era.current = nomeDe;
  }, [nomeDe]);
  const frente = c?.frentes?.[0];
  const nome = c?.titulo || provisorio;
  return (
    <>
      <View style={s.cabecalho}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar para conversas"
          onPress={voltar}
          style={s.botao}
        >
          <Voltar cor={cor.ultramar} espessura={2} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T accessibilityRole="header" numberOfLines={1} style={s.nome}>
            {nome}
          </T>
          {frente ? (
            <Pressable accessibilityRole="link" onPress={() => abrirFrente(frente.id)} hitSlop={12} style={s.frente}>
              <T numberOfLines={1} style={s.frenteTexto}>{`Frente: ${frente.nome}`}</T>
            </Pressable>
          ) : (
            <T style={s.dia}>{c ? dataDaConversa(c.atualizada_em) : nova ? "hoje" : " "}</T>
          )}
        </View>
        {c && sabe && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mais ações desta conversa"
            onPress={() => abrirFolha({ id: c.id, modo: "acoes", procurarNela })}
            style={s.botao}
          >
            <Pontos tamanho={20} cor={cor.apoio} espessura={2} />
          </Pressable>
        )}
      </View>
      {deu && c && (
        <View accessibilityLiveRegion="polite" style={s.deu}>
          <T style={s.deuTexto}>{`Dei o nome ${nomeDaConversa(c)} a esta conversa.`}</T>
          <Pressable accessibilityRole="button" onPress={() => abrirFolha({ id: c.id, modo: "renomear" })} hitSlop={12}>
            <T style={s.trocar}>Trocar</T>
          </Pressable>
        </View>
      )}
    </>
  );
}

export function FaixaDeAchar({
  q,
  mudar,
  total,
  atual,
  irPara,
  focar,
  aoFechar,
}: {
  q: string;
  mudar: (q: string) => void;
  total: number;
  /** a partir de zero */
  atual: number;
  irPara: (n: number) => void;
  /** quem veio da busca já escreveu: o teclado não sobe */
  focar: boolean;
  aoFechar: () => void;
}) {
  const andar = (n: number) => irPara((atual + n + total) % total);
  const seta = (icone: "up" | "down", rotulo: string, n: number) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      disabled={!total}
      onPress={() => andar(n)}
      style={[s.seta, !total && { opacity: 0.45 }]}
    >
      <Desenho n={icone} t={18} e={2.2} />
    </Pressable>
  );
  return (
    <View accessibilityRole="search" accessibilityLabel="Procurar nesta conversa" style={s.faixa}>
      <View style={s.campo}>
        <Desenho n="search" t={17} c={cor.nevoa} e={2} />
        <TextInput
          autoFocus={focar}
          value={q}
          onChangeText={mudar}
          accessibilityLabel="Procurar nesta conversa"
          returnKeyType="search"
          autoCorrect={false}
          maxLength={200}
          submitBehavior="submit"
          onSubmitEditing={() => total && andar(1)}
          style={s.entrada}
        />
      </View>
      <T accessibilityLiveRegion="polite" style={s.conta}>
        {!q.trim() ? "" : total ? `${atual + 1} de ${total}` : "Nenhum trecho"}
      </T>
      {seta("up", "Trecho anterior", -1)}
      {seta("down", "Próximo trecho", 1)}
      <Pressable accessibilityRole="button" accessibilityLabel="Fechar a busca" onPress={aoFechar} style={s.fechar}>
        <Desenho n="x" t={20} c={cor.apoio} e={2} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  cabecalho: {
    paddingTop: 8,
    paddingHorizontal: 8,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  botao: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  nome: { fontSize: 16, lineHeight: 22, fontFamily: fonte.sansForte },
  dia: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  frente: { alignSelf: "flex-start", maxWidth: "100%" },
  frenteTexto: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonte.sansMedia,
    color: cor.ultramar,
    textDecorationLine: "underline",
  },
  deu: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: cor.linhaSuave,
  },
  deuTexto: { flex: 1, fontSize: 14, lineHeight: 21, color: cor.nevoa },
  trocar: {
    fontSize: 14,
    fontFamily: fonte.sansMedia,
    color: cor.ultramar,
    textDecorationLine: "underline",
  },
  faixa: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
    backgroundColor: cor.branco,
  },
  campo: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
  },
  entrada: { flex: 1, minWidth: 0, minHeight: 38, padding: 0, color: cor.tinta, fontFamily: fonte.sans, fontSize: 15 },
  conta: { fontSize: 14, color: cor.nevoa, fontVariant: ["tabular-nums"] },
  seta: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    backgroundColor: cor.branco,
  },
  fechar: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
