import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { saudacao } from "../../nucleo/formatos";
import type { EstadoCanal } from "../../nucleo/relay/canal";
import type { Conversa } from "../../nucleo/tipos";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { EstadoDoPc, T } from "../componentes/base";
import { Compositor } from "../componentes/Compositor";
import { Balao, Logo, Menu, Seta } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

type Props = { abrirLista: () => void; abrir: (c: Conversa) => void; comecar: (texto: string) => void };

/** O app abre aqui: conversa nova, sem teclado aberto (ele só sobe quando a pessoa toca na caixa). */
export function NovaConversa({ abrirLista, abrir, comecar }: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [ultima, setUltima] = useState<Conversa | null>(null);
  const [saud] = useState(() => saudacao(new Date().getHours()));
  const baixo = useSafeAreaInsets().bottom;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  useEffect(() => {
    if (!pcLigado) return;
    api
      .conversas()
      .then((cs) => setUltima(cs[0] ?? null))
      .catch(() => setUltima(null));
  }, [api, pcLigado]);

  return (
    <Tela>
      <View style={estilos.cabecalho}>
        <Pressable accessibilityRole="button" onPress={abrirLista} style={estilos.conversas}>
          <Menu tamanho={20} espessura={2} />
          <T style={estilos.conversasTexto}>Conversas</T>
        </Pressable>
        <View style={{ flex: 1 }} />
        <EstadoDoPc texto={estadoDoPc(estado)} ligado={pcLigado} />
      </View>
      <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
      <View style={estilos.meio}>
        <Logo largura={40} />
        <T accessibilityRole="header" style={estilos.h1}>{`${saud}, Felipe.`}</T>
        <T style={estilos.sub}>O que você quer me contar ou perguntar?</T>
        {ultima && (
          <View style={{ marginTop: 24, gap: 8 }}>
            <Pressable accessibilityRole="button" onPress={() => abrir(ultima)} style={estilos.cartao}>
              <Balao tamanho={20} cor={cor.ultramar} espessura={2} />
              <T numberOfLines={1} style={estilos.cartaoTexto}>{`Continuar: ${ultima.titulo || "Conversa"}`}</T>
              <Seta tamanho={18} />
            </Pressable>
          </View>
        )}
      </View>
      <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: Math.max(baixo, 12) }}>
        <Compositor aoEnviar={comecar} desligado={!pcLigado} />
      </View>
    </Tela>
  );
}

export function estadoDoPc(e: EstadoCanal): string {
  if (e.tipo === "pronto") return e.pcLigado ? "PC de casa" : "PC desligado";
  if (e.tipo === "reconectando") return "Reconectando";
  if (e.tipo === "revogado") return "Acesso revogado";
  return "Conectando";
}

const estilos = StyleSheet.create({
  cabecalho: {
    paddingTop: 8,
    paddingHorizontal: 12,
    paddingBottom: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  conversas: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: 12,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
  },
  conversasTexto: { fontSize: 15, fontFamily: fonte.sansMedia },
  meio: { flex: 1, paddingHorizontal: 24, justifyContent: "center" },
  h1: { marginTop: 14, fontFamily: fonte.serif, fontSize: 36, lineHeight: 40, letterSpacing: -0.7 },
  sub: { marginTop: 10, fontFamily: fonte.serif, fontSize: 18, lineHeight: 28, color: cor.apoio },
  cartao: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 48,
  },
  cartaoTexto: { flex: 1, fontSize: 15 },
});
