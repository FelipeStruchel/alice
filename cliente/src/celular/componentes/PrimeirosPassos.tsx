/**
 * Primeiros passos no celular (quadro "Celular: primeira conversa e o que eu entendi" e "Primeiros passos: estados",
 * aprovados em 21/12/2026). No celular, "Parear o celular" já vem feito.
 */
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import type { ApiAlice } from "../../nucleo/api";
import { type EstadoPassos, lerPrimeirosPassos, PASSOS, type Passos } from "../../nucleo/primeirosPassos";
import { cor, fonte, tom } from "../tema";
import { T } from "./base";
import { Seta } from "./icones";

function Icone({ id, c }: { id: keyof Passos | "feito" | "fechar"; c: string }) {
  const t = id === "fechar" ? 18 : 15;
  return (
    <Svg
      width={t}
      height={t}
      viewBox="0 0 24 24"
      fill="none"
      stroke={c}
      strokeWidth={id === "feito" ? 2.4 : id === "fechar" ? 2 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {id === "feito" && <Path d="M5 12.5l4.5 4.5L19 7.5" />}
      {id === "fechar" && <Path d="M6 6l12 12M18 6L6 18" />}
      {id === "celular" && (
        <>
          <Rect x="7" y="2.5" width="10" height="19" rx="2.2" />
          <Path d="M11 18.5h2" />
        </>
      )}
      {id === "whatsapp" && (
        <>
          <Path d="M5 19l1.2-3.6A8 8 0 1 1 9 18.2z" />
          <Path d="M9.5 9.5c.3 1.8 2.2 3.8 4 4.3l1.2-1.1 1.8.9-.5 1.8c-3.2.2-7-3.6-6.8-6.8l1.8-.5.9 1.8z" />
        </>
      )}
      {id === "agenda" && (
        <>
          <Rect x="4" y="5" width="16" height="15" rx="2" />
          <Path d="M4 10h16M9 3v4M15 3v4" />
        </>
      )}
      {id === "frente" && (
        <>
          <Path d="M12 4l8 4-8 4-8-4z" />
          <Path d="M4 12l8 4 8-4M4 16l8 4 8-4" />
        </>
      )}
    </Svg>
  );
}

export function PrimeirosPassosCelular({ api, irPara }: { api: ApiAlice; irPara: (p: keyof Passos) => void }) {
  const [e, setE] = useState<EstadoPassos | null>(null);
  const [verde, setVerde] = useState(false);
  const [aviso, setAviso] = useState(false);

  const ler = useCallback(() => {
    lerPrimeirosPassos(api, true).then(
      (x) => {
        if (x.feitos === 4 && !x.concluida_em && !x.fechada_em) {
          setVerde(true);
          api.mudarPrimeirosPassos({ concluida: true }).catch(() => {});
        }
        setE(x);
      },
      () => {},
    );
  }, [api]);
  useEffect(() => {
    ler();
  }, [ler]);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(false), 6000);
    return () => clearTimeout(t);
  }, [aviso]);

  if (aviso)
    return (
      <View style={estilos.aviso} accessibilityRole="alert">
        <T style={estilos.avisoTexto}>Lista fechada. Dá para mostrar de novo em Ajustes &gt; Sua conta.</T>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setAviso(false);
            api.mudarPrimeirosPassos({ fechada: false }).then(ler, () => {});
          }}
          style={estilos.desfazer}
        >
          <T style={estilos.desfazerTexto}>Desfazer</T>
        </Pressable>
      </View>
    );
  if (!e || e.fechada_em) return null;
  const fechar = () => {
    const primeira = !e.ja_fechou;
    setE({ ...e, fechada_em: "agora" });
    api.mudarPrimeirosPassos({ fechada: true }).catch(() => {});
    if (primeira && !verde) setAviso(true);
  };
  const botaoFechar = (rotulo: string, c: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={rotulo} onPress={fechar} style={estilos.fechar}>
      <Icone id="fechar" c={c} />
    </Pressable>
  );
  if (e.feitos === 4) {
    if (!verde) return null;
    return (
      <View style={estilos.feitos} accessibilityLabel="Primeiros passos">
        <View style={[estilos.bola, estilos.bolaFeita]}>
          <Icone id="feito" c={cor.branco} />
        </View>
        <T style={estilos.feitosTexto}>
          <T style={{ fontFamily: fonte.sansForte }}>Primeiros passos feitos.</T> A Alice já fala com você no celular,
          lê o WhatsApp e a Agenda e guarda cada assunto na sua frente.
        </T>
        {botaoFechar("Fechar", "#14532F")}
      </View>
    );
  }
  return (
    <View style={estilos.caixa} accessibilityLabel="Primeiros passos">
      <View style={estilos.topo}>
        <T accessibilityRole="header" style={estilos.titulo}>
          Primeiros passos
        </T>
        <T style={estilos.conta}>{`${e.feitos} de 4`}</T>
        <View style={{ flex: 1 }} />
        {botaoFechar("Fechar primeiros passos", cor.apoio)}
      </View>
      {PASSOS.map((p) => {
        const feito = e.passos[p.id];
        return (
          <Pressable
            key={p.id}
            accessibilityRole={feito ? "text" : "button"}
            disabled={feito}
            onPress={() => irPara(p.id)}
            style={estilos.item}
          >
            <View style={[estilos.bola, feito && estilos.bolaFeita]}>
              <Icone id={feito ? "feito" : p.id} c={feito ? cor.branco : cor.apoio} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T style={estilos.itemTitulo}>{p.titulo}</T>
              <T style={estilos.itemTexto}>{p.texto}</T>
            </View>
            {!feito && <Seta tamanho={18} cor={cor.ultramar} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingTop: 12,
    paddingHorizontal: 14,
    paddingBottom: 4,
  },
  topo: { flexDirection: "row", alignItems: "center", gap: 10 },
  titulo: { fontSize: 15, fontFamily: fonte.sansForte, color: cor.tinta },
  conta: { fontSize: 13, color: cor.nevoa },
  fechar: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: cor.linhaSuave,
    minHeight: 44,
  },
  bola: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    alignItems: "center",
    justifyContent: "center",
  },
  bolaFeita: { backgroundColor: cor.verde, borderColor: cor.verde },
  itemTitulo: { fontSize: 15, fontFamily: fonte.sansForte, color: cor.tinta },
  itemTexto: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  feitos: {
    backgroundColor: tom.verdeClaro,
    borderWidth: 1,
    borderColor: "#9ED7B4",
    borderRadius: 14,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  feitosTexto: { flex: 1, fontSize: 15, lineHeight: 22, color: "#14532F" },
  aviso: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  avisoTexto: { fontSize: 14, color: cor.apoio, flexShrink: 1 },
  desfazer: { minHeight: 44, justifyContent: "center", paddingHorizontal: 6 },
  desfazerTexto: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.ultramar, textDecorationLine: "underline" },
});
