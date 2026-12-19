import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Frente, FrenteCurta } from "../../nucleo/tipos";
import { Botao, T } from "../componentes/base";
import { Caixa, estilos as ef, Inicial, Pilula, VoltarPara } from "../componentes/frentes";
import { Enviar } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

const PRAZOS = [
  { valor: "sem", rotulo: "Sem prazo" },
  { valor: "hoje", rotulo: "Hoje" },
  { valor: "amanha-cedo", rotulo: "Amanhã cedo" },
];

type Props = { frente: FrenteCurta; voltar: () => void; pronto: (frenteId: string) => void };

export function NovaDemanda({ frente: inicial, voltar, pronto }: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado } = conexao;
  const [frente, setFrente] = useState<FrenteCurta>(inicial);
  const [texto, setTexto] = useState("");
  const [prazo, setPrazo] = useState("sem");
  const [avisar, setAvisar] = useState(true);
  const [outras, setOutras] = useState<Frente[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [indo, setIndo] = useState(false);
  const baixo = useSafeAreaInsets().bottom;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const trocar = async () => {
    if (outras) {
      setOutras(null);
      return;
    }
    try {
      setOutras((await api.frentes()).frentes.filter((f) => f.status === "ativa"));
    } catch (e) {
      setErro((e as Error).message);
    }
  };

  const deixar = async () => {
    if (!texto.trim()) {
      setErro("Diga o que a Alice deve fazer.");
      return;
    }
    setIndo(true);
    try {
      await api.deixarDemanda(frente.id, { texto: texto.trim(), prazo, avisar });
      pronto(frente.id);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setIndo(false);
    }
  };

  return (
    <Tela>
      <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
        <VoltarPara rotulo={inicial.nome} voltar={voltar} />
        <T accessibilityRole="header" style={ef.titulo}>
          Nova demanda
        </T>
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Em ${frente.nome}. Trocar a frente`}
            accessibilityState={{ expanded: !!outras }}
            onPress={trocar}
            style={estilos.em}
          >
            <Inicial inicial={frente.inicial} cor={frente.cor} status={frente.status} tamanho={28} />
            <T style={{ fontSize: 13, color: cor.nevoa }}>Em</T>
            <T style={{ fontSize: 15, fontFamily: fonte.sansForte, flexShrink: 1 }}>{frente.nome}</T>
            <T style={estilos.trocar}>Trocar</T>
          </Pressable>
          {outras ? (
            <View style={estilos.outras}>
              {outras.map((f) => (
                <Pressable
                  key={f.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: f.id === frente.id }}
                  onPress={() => {
                    setFrente(f);
                    setOutras(null);
                    setErro(null);
                  }}
                  style={estilos.outra}
                >
                  <Inicial inicial={f.inicial} cor={f.cor} tamanho={28} />
                  <T style={{ fontSize: 15, flex: 1 }}>{f.nome}</T>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
        <View style={{ gap: 6 }}>
          <T style={estilos.rotulo}>O que a Alice deve fazer</T>
          <TextInput
            value={texto}
            onChangeText={setTexto}
            accessibilityLabel="O que a Alice deve fazer"
            multiline
            numberOfLines={5}
            style={estilos.entrada}
          />
        </View>
        <View accessibilityRole="radiogroup" accessibilityLabel="Prazo" style={{ gap: 8 }}>
          <T style={estilos.rotulo}>Prazo</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {PRAZOS.map((p) => (
              <Pilula
                key={p.valor}
                rotulo={p.rotulo}
                escolhida={prazo === p.valor}
                aoEscolher={() => setPrazo(p.valor)}
                altura={40}
              />
            ))}
          </View>
        </View>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: avisar }}
          onPress={() => setAvisar((v) => !v)}
          style={estilos.avisar}
        >
          <T style={{ fontSize: 15 }}>Me avisar quando terminar</T>
          <Caixa marcada={avisar} />
        </Pressable>
        <T style={[ef.lide, { lineHeight: 19.5 }]}>
          Ela trabalha sozinha, no seu PC. Pode ler e pesquisar; o que falar ou gastar em seu nome vai para Aprovações.
        </T>
        {erro ? (
          <T accessibilityRole="alert" style={estilos.erro}>
            {erro}
          </T>
        ) : null}
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(baixo, 32) }}>
        <Botao
          rotulo="Deixar com a Alice"
          icone={<Enviar tamanho={18} cor={cor.branco} />}
          onPress={deixar}
          disabled={indo || !pcLigado}
        />
      </View>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  conteudo: { paddingTop: 4, paddingHorizontal: 20, paddingBottom: 12, gap: 16 },
  em: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  trocar: { marginLeft: "auto", fontSize: 14, color: cor.ultramar, fontFamily: fonte.sansMedia },
  outras: {
    marginTop: 6,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  outra: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingVertical: 6 },
  rotulo: { fontSize: 14, fontFamily: fonte.sansForte },
  entrada: {
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    lineHeight: 25,
    minHeight: 5 * 25 + 24,
    textAlignVertical: "top",
    fontFamily: fonte.sans,
    color: cor.tinta,
    backgroundColor: cor.branco,
  },
  avisar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 44,
  },
  erro: { fontSize: 14, lineHeight: 21, color: cor.apagar },
});
