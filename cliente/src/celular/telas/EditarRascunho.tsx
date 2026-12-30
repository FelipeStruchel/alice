/** Celular: editar antes de enviar. A versão dele sai com a digital, e a da Alice fica guardada para comparar. */
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { avisoAoEditar, deEditado, hora, type Pedido, paraEditar, semMarcas } from "../../nucleo";
import { ArquivoNoPedido } from "../arquivos/NoPedido";
import { Btn, Citacao, e, Voltar } from "../componentes/aprov";
import { T } from "../componentes/base";
import { FolhaDigital } from "../componentes/FolhaDigital";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

export function EditarRascunho({ p, voltar, pronto }: { p: Pedido; voltar: () => void; pronto: () => void }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api } = conexao;
  const baixo = useSafeAreaInsets().bottom;
  const original = semMarcas(p.texto);
  const [texto, setTexto] = useState(paraEditar(original));
  const final = deEditado(texto.trim(), original);
  const [verOriginal, setVerOriginal] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const frente = p.frentes.length ? ` · trecho de ${p.frentes.map((f) => f.nome).join(" e ")}` : "";

  return (
    <Tela>
      <ScrollView
        contentContainerStyle={[s.miolo, { paddingBottom: Math.max(baixo, 16) + 8 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Voltar rotulo="Aprovações" aoTocar={voltar} />
        <View>
          <T accessibilityRole="header" style={[e.titulo, { paddingHorizontal: 0 }]}>
            Editar antes de enviar
          </T>
          <T style={s.sub}>{`Para ${p.destino} · WhatsApp${frente}`}</T>
        </View>
        {p.responde && <Citacao nome={p.responde.nome} hora={hora(p.responde.em)} texto={p.responde.texto} />}
        <View style={{ gap: 6 }}>
          <T nativeID="rotulo-versao" style={s.rotulo}>
            Sua versão
          </T>
          <TextInput
            accessibilityLabelledBy="rotulo-versao"
            multiline
            value={texto}
            onChangeText={setTexto}
            style={s.editor}
            textAlignVertical="top"
          />
          <T style={e.pequeno}>{avisoAoEditar(texto, original) ?? "A Alice guarda a sua versão, não a dela."}</T>
        </View>
        {p.arquivo && <ArquivoNoPedido a={p.arquivo} />}
        <View style={s.original}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: verOriginal }}
            onPress={() => setVerOriginal((v) => !v)}
            style={s.originalTopo}
          >
            <T style={s.originalRotulo}>Ver o que a Alice tinha escrito</T>
          </Pressable>
          {verOriginal && <T style={s.originalTexto}>{paraEditar(semMarcas(p.texto_alice))}</T>}
        </View>
        {erro && <T style={[e.pequeno, { color: cor.apagar }]}>{erro}</T>}
        <View style={{ marginTop: "auto", gap: 4 }}>
          <Btn
            rotulo="Aprovar e enviar a sua versão"
            icone="finger"
            disabled={!texto.trim()}
            onPress={() => setConfirmando(true)}
          />
          <Btn rotulo="Descartar a edição" tipo="texto" onPress={voltar} />
        </View>
      </ScrollView>
      {confirmando && (
        <FolhaDigital
          c={{ pedido: p, texto: final }}
          aoFechar={() => setConfirmando(false)}
          confirmar={async (com) => {
            setConfirmando(false);
            try {
              await api.aprovar(p.id, {
                texto: final,
                mesmo_assim: !!p.desatualizado,
                confirmado_com: com,
                ...(p.arquivo ? { arquivo_visto: p.arquivo.sha256 } : {}),
              });
              pronto();
            } catch (err) {
              setErro(`Não deu certo: ${(err as Error).message}`);
            }
          }}
        />
      )}
    </Tela>
  );
}

const s = StyleSheet.create({
  miolo: { paddingTop: 4, paddingHorizontal: 20, gap: 14, flexGrow: 1 },
  sub: { marginTop: 6, fontSize: 14, color: cor.nevoa },
  rotulo: { fontSize: 14, fontFamily: fonte.sansForte },
  editor: {
    minHeight: 130,
    borderWidth: 2,
    borderColor: cor.ultramar,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    lineHeight: 25,
    color: cor.tinta,
    backgroundColor: cor.branco,
    fontFamily: fonte.sans,
  },
  original: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 12,
    paddingHorizontal: 14,
  },
  originalTopo: { minHeight: 40, justifyContent: "center" },
  originalRotulo: { fontSize: 14, fontFamily: fonte.sansMedia, color: cor.apoio },
  originalTexto: { marginBottom: 12, fontFamily: fonte.serif, fontSize: 16, lineHeight: 25 },
});
