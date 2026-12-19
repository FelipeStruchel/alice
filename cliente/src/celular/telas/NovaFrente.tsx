import { useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { CorFrente, Frente } from "../../nucleo/tipos";
import { Botao, T } from "../componentes/base";
import { estilos as ef, VoltarPara } from "../componentes/frentes";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

/** Fora do design aprovado: o mínimo para criar uma frente pelo celular (nome e para que serve). */
export function NovaFrente({
  cor: c,
  voltar,
  criada,
}: {
  cor: CorFrente;
  voltar: () => void;
  criada: (f: Frente) => void;
}) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado } = conexao;
  const [nome, setNome] = useState("");
  const [para, setPara] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [indo, setIndo] = useState(false);
  const baixo = useSafeAreaInsets().bottom;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const criar = async () => {
    if (!nome.trim()) {
      setErro("A frente precisa de um nome.");
      return;
    }
    setIndo(true);
    try {
      criada(await api.criarFrente({ nome: nome.trim(), para_que_serve: para.trim(), cor: c }));
    } catch (e) {
      setErro((e as Error).message);
      setIndo(false);
    }
  };

  return (
    <Tela>
      <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
        <VoltarPara rotulo="Frentes" voltar={voltar} />
        <T accessibilityRole="header" style={ef.titulo}>
          Nova frente
        </T>
        <View style={{ gap: 6 }}>
          <T style={estilos.rotulo}>Nome</T>
          <TextInput
            value={nome}
            onChangeText={setNome}
            accessibilityLabel="Nome"
            maxLength={60}
            style={estilos.entrada}
          />
        </View>
        <View style={{ gap: 6 }}>
          <T style={estilos.rotulo}>Para que serve</T>
          <TextInput
            value={para}
            onChangeText={setPara}
            accessibilityLabel="Para que serve"
            maxLength={300}
            style={estilos.entrada}
          />
        </View>
        {erro ? (
          <T accessibilityRole="alert" style={{ fontSize: 14, lineHeight: 21, color: cor.apagar }}>
            {erro}
          </T>
        ) : null}
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(baixo, 32) }}>
        <Botao rotulo="Criar a frente" onPress={criar} disabled={indo || !pcLigado} />
      </View>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  conteudo: { paddingTop: 4, paddingHorizontal: 20, paddingBottom: 12, gap: 16 },
  rotulo: { fontSize: 14, fontFamily: fonte.sansForte },
  entrada: {
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 16,
    fontFamily: fonte.sans,
    color: cor.tinta,
    backgroundColor: cor.branco,
  },
});
