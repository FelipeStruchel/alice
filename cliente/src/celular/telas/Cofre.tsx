import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TIPOS_DE_SEGREDO } from "../../nucleo/textos";
import type { Segredo } from "../../nucleo/tipos";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Botao, estilos as base, T } from "../componentes/base";
import { Cadeado, Escudo, Mais as IconeMais, Voltar } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

const ddmm = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });

export function Cofre({ voltar, novo, recarregar }: { voltar: () => void; novo: () => void; recarregar: number }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [segredos, setSegredos] = useState<Segredo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const baixo = useSafeAreaInsets().bottom;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const carregar = useCallback(() => {
    api
      .segredos()
      .then((s) => {
        setSegredos(s);
        setErro(null);
      })
      .catch((e) => setErro((e as Error).message));
  }, [api]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: recarrega ao voltar do novo segredo
  useEffect(() => {
    if (pcLigado) carregar();
  }, [pcLigado, carregar, recarregar]);

  return (
    <Tela>
      <ScrollView contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 20, paddingBottom: 16, flexGrow: 1 }}>
        <Pressable accessibilityRole="button" onPress={voltar} style={estilos.voltar}>
          <Voltar tamanho={22} cor={cor.ultramar} espessura={2} />
          <T style={estilos.voltarTexto}>Mais</T>
        </Pressable>
        <T accessibilityRole="header" style={[base.titulo, { marginTop: 4 }]}>
          Cofre de segredos
        </T>
        <T style={estilos.lide}>A Alice sabe que estes segredos existem, mas nunca vê o valor.</T>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {erro && <T style={estilos.lide}>{`Não consegui abrir o cofre: ${erro}`}</T>}
        {segredos && !segredos.length && (
          <T style={estilos.lide}>Nenhum segredo guardado. O valor fica cifrado no computador.</T>
        )}
        <View style={{ marginTop: 16, gap: 12 }}>
          {segredos?.map((s) => (
            <View key={s.nome} style={estilos.cartao}>
              <View style={estilos.linha}>
                <Cadeado tamanho={20} cor={cor.ultramar} />
                <T style={estilos.nome}>{s.nome}</T>
                <T style={estilos.data}>
                  {s.validade
                    ? `vence ${ddmm.format(new Date(s.validade))}`
                    : `${s.criado_em === s.rotacionado_em ? "guardada" : "trocada"} ${ddmm.format(new Date(s.rotacionado_em))}`}
                </T>
              </View>
              <T style={estilos.meta}>
                {[s.descricao, TIPOS_DE_SEGREDO[s.tipo] || s.tipo].filter(Boolean).join(" · ")}
              </T>
            </View>
          ))}
        </View>
        <View style={estilos.nota}>
          <Escudo tamanho={18} cor={cor.verde} />
          <T style={estilos.notaTexto}>
            O que você digita aqui vai cifrado direto para o PC de casa. O servidor não consegue abrir.
          </T>
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(baixo, 12) }}>
        <Botao
          rotulo="Novo segredo"
          icone={<IconeMais tamanho={20} cor={cor.branco} espessura={2} />}
          onPress={novo}
          disabled={!pcLigado}
        />
      </View>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  voltar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 44,
    marginLeft: -8,
    alignSelf: "flex-start",
  },
  voltarTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia },
  lide: { marginTop: 8, fontSize: 14, lineHeight: 22, color: cor.apoio },
  cartao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  linha: { flexDirection: "row", alignItems: "center", gap: 10 },
  nome: { flex: 1, fontSize: 16, fontFamily: fonte.sansForte },
  data: { fontSize: 13, color: cor.nevoa },
  meta: { fontSize: 14, color: cor.nevoa, marginTop: 2, paddingLeft: 30 },
  nota: { marginTop: 14, flexDirection: "row", gap: 10, alignItems: "flex-start" },
  notaTexto: { flex: 1, fontSize: 13, lineHeight: 20, color: cor.nevoa },
});
