/** Segurar o dedo na resposta: copiar com a formatação, selecionar um trecho ou compartilhar. */
import { useMemo, useState } from "react";
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { respostaParaCopiar } from "../../nucleo";
import { compartilharTexto, copiarRico } from "../arquivos/aparelho";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { type Item, MenuNoLugar, useMenuNoLugar } from "./Menus";
import { BotaoDoPe, Visor } from "./Visor";

export function SegurarResposta({
  texto,
  parado,
  children,
}: {
  texto: string;
  /** ainda chegando: não há o que copiar */
  parado?: boolean;
  children: React.ReactNode;
}) {
  const menu = useMenuNoLugar();
  const [trecho, setTrecho] = useState(false);
  const levar = async () => {
    const r = respostaParaCopiar(texto);
    await copiarRico(r.html, r.texto).then(
      () => AccessibilityInfo.announceForAccessibility("Resposta copiada."),
      () => {},
    );
  };
  const itens: Item[] = [
    { icone: "copiar", rotulo: "Copiar resposta", fazer: levar },
    { icone: "pen", rotulo: "Selecionar um trecho", fazer: () => setTrecho(true) },
    {
      icone: "compartilhar",
      rotulo: "Compartilhar",
      fazer: () => void compartilharTexto(respostaParaCopiar(texto).texto).catch(() => {}),
    },
  ];
  return (
    <>
      <Pressable
        ref={menu.quem}
        accessible={false}
        delayLongPress={350}
        onLongPress={parado || !texto ? undefined : menu.abrir}
        accessibilityActions={parado ? undefined : [{ name: "longpress", label: "Copiar ou compartilhar a resposta" }]}
        onAccessibilityAction={menu.abrir}
        style={[s.resposta, menu.lugar && s.segura]}
      >
        {children}
      </Pressable>
      {menu.lugar && <MenuNoLugar titulo="Ações da resposta" itens={itens} lugar={menu.lugar} aoFechar={menu.fechar} />}
      {trecho && <Trecho texto={texto} copiarTudo={levar} aoFechar={() => setTrecho(false)} />}
    </>
  );
}

function Trecho({ texto, copiarTudo, aoFechar }: { texto: string; copiarTudo: () => void; aoFechar: () => void }) {
  const puro = useMemo(() => respostaParaCopiar(texto).texto.replace(/R\$ (?=\d)/g, "R$\u00a0"), [texto]);
  const [fez, setFez] = useState(false);
  return (
    <Visor
      titulo="Selecionar um trecho"
      sub="Segure o dedo numa palavra e arraste"
      aoFechar={aoFechar}
      pe={
        <BotaoDoPe
          rotulo={fez ? "Copiada" : "Copiar a resposta toda"}
          icone={fez ? "check" : "copiar"}
          tipo="secundario"
          onPress={() => {
            copiarTudo();
            setFez(true);
          }}
        />
      }
    >
      {Platform.OS === "ios" ? (
        // no iPhone, só a caixa de texto deixa escolher um pedaço
        <TextInput multiline editable={false} scrollEnabled value={puro} style={[s.puro, { flex: 1, padding: 20 }]} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 20 }}>
          <T>
            <Text selectable style={s.puro}>
              {puro}
            </Text>
          </T>
        </ScrollView>
      )}
    </Visor>
  );
}

const s = StyleSheet.create({
  resposta: { gap: 10 },
  segura: {
    backgroundColor: "#E6E7FB",
    borderRadius: 12,
    marginHorizontal: -12,
    marginVertical: -10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  puro: { fontFamily: fonte.serif, fontSize: 18, lineHeight: 29, color: cor.tinta },
});
