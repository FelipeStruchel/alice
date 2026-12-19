import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TIPOS_DE_SEGREDO } from "../../nucleo/textos";
import { Botao, T } from "../componentes/base";
import { Cadeado } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

// A ordem do design: token primeiro (é o que mais se cadastra pelo celular).
const ORDEM = ["token", "chave_api", "senha", "outro"];

export function NovoSegredo({ cancelar, pronto }: { cancelar: () => void; pronto: () => void }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado } = conexao;
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState("token");
  const [desc, setDesc] = useState("");
  const [valor, setValor] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [indo, setIndo] = useState(false);
  const baixo = useSafeAreaInsets().bottom;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const guardar = async () => {
    if (!nome.trim() || !valor) {
      setErro("Preencha o nome e o valor.");
      return;
    }
    setIndo(true);
    const v = valor;
    setValor(""); // o valor não fica na tela depois do envio
    try {
      await api.guardarSegredo({ nome: nome.trim(), valor: v, tipo, descricao: desc.trim() });
      pronto();
    } catch (e) {
      setErro(`${(e as Error).message} Digite o valor de novo.`);
    } finally {
      setIndo(false);
    }
  };

  return (
    <Tela>
      <View style={estilos.cabecalho}>
        <Pressable accessibilityRole="button" onPress={cancelar} style={estilos.cancelar}>
          <T style={estilos.cancelarTexto}>Cancelar</T>
        </Pressable>
        <T accessibilityRole="header" style={estilos.titulo}>
          Novo segredo
        </T>
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 18, gap: 14 }} keyboardShouldPersistTaps="handled">
        <Campo rotulo="Nome">
          <TextInput
            value={nome}
            onChangeText={setNome}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={80}
            placeholder="openai"
            placeholderTextColor={cor.nevoa}
            style={estilos.entrada}
          />
        </Campo>
        <Campo rotulo="Tipo">
          <View style={estilos.tipos} accessibilityRole="radiogroup">
            {ORDEM.map((k) => (
              <Pressable
                key={k}
                accessibilityRole="radio"
                accessibilityState={{ checked: tipo === k }}
                onPress={() => setTipo(k)}
                style={[estilos.tipo, tipo === k && estilos.tipoAtivo]}
              >
                <T style={[estilos.tipoTexto, tipo === k && { color: cor.branco }]}>{TIPOS_DE_SEGREDO[k]}</T>
              </Pressable>
            ))}
          </View>
        </Campo>
        <Campo rotulo="Para que serve">
          <TextInput
            value={desc}
            onChangeText={setDesc}
            maxLength={300}
            placeholder="Chave pessoal"
            placeholderTextColor={cor.nevoa}
            style={estilos.entrada}
          />
        </Campo>
        <Campo rotulo="Valor">
          <TextInput
            value={valor}
            onChangeText={setValor}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            textContentType="none"
            style={estilos.entrada}
          />
        </Campo>
        <View style={estilos.cifrado}>
          <Cadeado tamanho={22} cor={cor.marca} />
          <T style={estilos.cifradoTexto}>
            {"O valor é cifrado aqui no celular, antes de sair. Só o "}
            <T style={{ fontFamily: fonte.sansForte, color: cor.branco }}>PC de casa</T>
            {" consegue abrir. Nada fica guardado neste celular, e o valor não aparece de novo."}
          </T>
        </View>
        <T style={estilos.aviso}>Precisa do computador ligado. Se ele estiver desligado, nada é enviado.</T>
        {erro && (
          <T accessibilityRole="alert" style={[estilos.aviso, { color: cor.apagar }]}>
            {erro}
          </T>
        )}
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingBottom: Math.max(baixo, 12) + 10 }}>
        <Botao rotulo="Guardar no cofre" onPress={guardar} disabled={indo || !pcLigado} />
      </View>
    </Tela>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <T style={{ fontSize: 14, fontFamily: fonte.sansMedia }}>{rotulo}</T>
      {children}
    </View>
  );
}

const estilos = StyleSheet.create({
  cabecalho: {
    paddingTop: 8,
    paddingHorizontal: 8,
    paddingBottom: 8,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  cancelar: { minHeight: 44, justifyContent: "center", paddingHorizontal: 10 },
  cancelarTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia },
  titulo: { flex: 1, textAlign: "center", fontSize: 16, fontFamily: fonte.sansForte, paddingRight: 80 },
  entrada: {
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 44,
    fontSize: 16,
    fontFamily: fonte.sans,
    color: cor.tinta,
    backgroundColor: cor.branco,
  },
  tipos: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tipo: {
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 40,
    justifyContent: "center",
    backgroundColor: cor.branco,
  },
  tipoAtivo: { backgroundColor: cor.ultramar, borderColor: cor.ultramar },
  tipoTexto: { fontSize: 15 },
  cifrado: {
    backgroundColor: cor.tinta,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start",
  },
  cifradoTexto: { flex: 1, color: cor.ladoClaro, fontSize: 14, lineHeight: 22 },
  aviso: { fontSize: 13, lineHeight: 20, color: cor.nevoa },
});
