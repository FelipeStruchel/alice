import { useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { type FilaDeAnexos, FRASE_PRIMEIRA_VEZ_CELULAR } from "../../nucleo/arquivos";
import { AnexosNaCaixa, BotaoClipe, type CaixaDeArquivos } from "../arquivos/Caixa";
import { cor, fonte } from "../tema";
import { T } from "./base";

type Props = {
  /** `fila`: os arquivos que vão junto; alguns ainda podem estar subindo */
  aoEnviar: (texto: string, fila?: FilaDeAnexos) => void;
  ocupado?: boolean;
  desligado?: boolean;
  /** com o PC desligado, dá para escrever: o texto fica anotado (os arquivos esperam o PC) */
  anota?: boolean;
  /** com isto, enquanto ela responde o Enviar vira Parar */
  aoParar?: () => void;
  /** o clipe e o que ele pôs; sem isto (ou com uma Alice sem arquivos), a caixa é só de texto */
  arquivos?: CaixaDeArquivos;
  /** um texto que volta para a caixa: o envio não foi */
  voltou?: { texto: string };
};

/** Caixa de escrever. O teclado só sobe quando a pessoa toca nela (nada de foco automático). */
export function Compositor({ aoEnviar, ocupado, desligado: semPc, anota, aoParar, arquivos, voltou }: Props) {
  const [texto, setTexto] = useState("");
  const com = arquivos?.tem ? arquivos : undefined;
  const desligado = semPc && (!anota || !!com?.quadro.itens.length);
  useEffect(() => {
    if (voltou) setTexto((t) => t || voltou.texto);
  }, [voltou]);
  const enviar = () => {
    const t = texto.trim();
    if ((!t && !com?.quadro.itens.length) || com?.presa || ocupado || desligado) return;
    setTexto("");
    if (com?.quadro.itens.length) aoEnviar(t, com.levar());
    else {
      com?.fila.limparAvisos();
      aoEnviar(t);
    }
  };
  const escrever = (
    <>
      <TextInput
        value={texto}
        onChangeText={setTexto}
        placeholder="Escreva para a Alice"
        placeholderTextColor={cor.nevoa}
        accessibilityLabel="Mensagem para a Alice"
        multiline
        editable={!ocupado}
        style={[estilos.entrada, com && { paddingVertical: 10 }]}
      />
      {ocupado && aoParar ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Parar a resposta"
          onPress={aoParar}
          style={({ pressed }) => [estilos.parar, pressed && { opacity: 0.85 }]}
        >
          <View style={estilos.quadrado} />
          <T style={estilos.pararTexto}>Parar</T>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Enviar"
          onPress={enviar}
          disabled={ocupado || desligado || com?.presa || (!texto.trim() && !com?.quadro.itens.length)}
          style={({ pressed }) => [
            estilos.enviar,
            (ocupado || desligado || com?.presa) && { opacity: 0.55 },
            pressed && { opacity: 0.85 },
          ]}
        >
          <T style={estilos.enviarTexto}>Enviar</T>
        </Pressable>
      )}
    </>
  );
  if (!com) return <View style={estilos.caixa}>{escrever}</View>;
  return (
    <>
      <View style={estilos.comArquivos}>
        <AnexosNaCaixa caixa={com} />
        <View style={{ flexDirection: "row", gap: 4, alignItems: "flex-end" }}>
          <BotaoClipe caixa={com} desligado={ocupado || semPc} />
          {escrever}
        </View>
      </View>
      {com.primeiro && com.quadro.itens.length > 0 && <T style={estilos.explica}>{FRASE_PRIMEIRA_VEZ_CELULAR}</T>}
    </>
  );
}

const estilos = StyleSheet.create({
  caixa: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 16,
    paddingVertical: 6,
    paddingRight: 6,
    paddingLeft: 14,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  comArquivos: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 16,
    padding: 6,
  },
  explica: { marginTop: 10, marginHorizontal: 4, fontSize: 13, lineHeight: 19.5, color: cor.nevoa },
  entrada: {
    flex: 1,
    fontFamily: fonte.sans,
    fontSize: 16,
    lineHeight: 24,
    color: cor.tinta,
    paddingVertical: 8,
    maxHeight: 140,
  },
  enviar: {
    backgroundColor: cor.ultramar,
    borderRadius: 10,
    paddingHorizontal: 16,
    minHeight: 44,
    justifyContent: "center",
  },
  enviarTexto: { color: cor.branco, fontFamily: fonte.sansForte, fontSize: 15 },
  parar: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  quadrado: { width: 10, height: 10, borderRadius: 2, backgroundColor: cor.tinta },
  pararTexto: { color: cor.tinta, fontFamily: fonte.sansForte, fontSize: 15 },
});
