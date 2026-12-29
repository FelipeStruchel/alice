import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { saudacao } from "../../nucleo/formatos";
import type { Passos } from "../../nucleo/primeirosPassos";
import type { EstadoCanal } from "../../nucleo/relay/canal";
import type { Conversa } from "../../nucleo/tipos";
import { useCaixaDeArquivos } from "../arquivos/Caixa";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { EstadoDoPc, T } from "../componentes/base";
import { Compositor } from "../componentes/Compositor";
import { Balao, Logo, Menu, Seta } from "../componentes/icones";
import { PrimeirosPassosCelular } from "../componentes/PrimeirosPassos";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { useDasConversas } from "../conversas/contexto";
import { cor, fonte } from "../tema";
import type { ArquivosDaPrimeira } from "./Conversa";

type Props = {
  abrirLista: () => void;
  abrir: (c: Conversa) => void;
  comecar: (texto: string, arquivos?: ArquivosDaPrimeira) => void;
  irPara?: (p: keyof Passos) => void;
};

/** O app abre aqui: conversa nova, sem teclado aberto (ele só sobe quando a pessoa toca na caixa). */
export function NovaConversa({ abrirLista, abrir, comecar, irPara }: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const { lista, guardadaEm } = useDasConversas();
  const [nome, setNome] = useState("");
  const [saud] = useState(() => saudacao(new Date().getHours()));
  const baixo = useSafeAreaInsets().bottom;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;
  // a mais recente, fixada ou não
  const ultima = pcLigado && lista?.length ? lista.reduce((a, c) => (c.atualizada_em > a.atualizada_em ? c : a)) : null;
  const primeira = lista?.length === 0 && !guardadaEm;

  // Um arquivo sobe antes da mensagem: a conversa nasce com o primeiro.
  const criando = useRef<Promise<string> | null>(null);
  const conversa = useCallback(() => {
    criando.current ??= api.novaConversa().then(
      (c) => c.id,
      (e) => {
        criando.current = null;
        throw e;
      },
    );
    return criando.current;
  }, [api]);
  const caixa = useCaixaDeArquivos(conversa);

  useEffect(() => {
    if (!pcLigado) return;
    api.primeirosPassos().then(
      (d) => setNome(d.nome),
      () => {},
    );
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
      {pcLigado && primeira ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={estilos.primeira}>
          <PrimeirosPassosCelular api={api} irPara={irPara ?? (() => {})} />
          <T style={estilos.fala}>
            {nome ? `Oi, ${nome}. Que bom ter você por aqui.` : "Oi. Que bom ter você por aqui."}
          </T>
          <T style={estilos.fala}>
            O que você me contar fica guardado no seu PC, e eu uso depois para lembrar, organizar e responder por você.
            Por onde você quer começar?
          </T>
        </ScrollView>
      ) : (
        <View style={estilos.meio}>
          {pcLigado && (
            <View style={{ alignSelf: "stretch", marginBottom: 24 }}>
              <PrimeirosPassosCelular api={api} irPara={irPara ?? (() => {})} />
            </View>
          )}
          <Logo largura={40} />
          <T accessibilityRole="header" style={estilos.h1}>
            {nome ? `${saud}, ${nome}.` : `${saud}.`}
          </T>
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
      )}
      <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: Math.max(baixo, 12) }}>
        <Compositor
          aoEnviar={(texto, fila) => comecar(texto, fila && { fila, conversa })}
          desligado={!pcLigado}
          arquivos={caixa}
        />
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
  primeira: { padding: 16, gap: 16 },
  fala: { fontFamily: fonte.serif, fontSize: 18, lineHeight: 29, color: cor.tinta },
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
