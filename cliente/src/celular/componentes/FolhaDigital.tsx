/** A folha da digital do celular: o que vai sair em seu nome, o sensor e o PIN como alternativa. */
import * as LocalAuthentication from "expo-local-authentication";
import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dadosConvite, dadosNav, type Pedido, paraEditar, semMarcas, tituloDaAcao } from "../../nucleo";
import { cor, fonte } from "../tema";
import { Btn, Desenho, e } from "./aprov";
import { T } from "./base";
import { EventoConvite } from "./EventoConvite";

/** O que a folha confirma: o pedido e, numa mensagem editada, o texto novo. */
export type Confirmacao = { pedido: Pedido; texto?: string };

/** A frase do pedido, com os nomes entre ** para o negrito. */
export const resumo = (p: Pedido) => {
  const nav = dadosNav(p);
  if (nav)
    return nav.pedido === "hand_off"
      ? `Entrar na sua conta em **${nav.dominio}**`
      : `${tituloDaAcao(nav)} em **${nav.dominio}**`;
  const r = typeof p.dados?.resumo === "string" ? p.dados.resumo : "";
  if (r) return r;
  if (p.tipo === "frente") return `Criar a frente ${typeof p.dados?.nome === "string" ? p.dados.nome : p.texto}.`;
  return p.texto;
};

/** "Enviar do seu número?", "Liberar o segredo?" ou "Enviar o convite em seu nome?", com o sensor e o PIN. */
export function FolhaDigital({
  c,
  aoFechar,
  confirmar,
}: {
  c: Confirmacao;
  aoFechar: () => void;
  confirmar: (com: "digital" | "pin") => Promise<void>;
}) {
  const baixo = useSafeAreaInsets().bottom;
  const [aviso, setAviso] = useState<string | null>(null);
  const p = c.pedido;
  const segredo = p.tipo === "segredo";
  const convite = dadosConvite(p);
  const para = convite ? convite.pessoas.map((x) => x.email).join(", ") : p.destino;

  const pedir = useCallback(
    async (pin: boolean) => {
      try {
        const temDigital =
          (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
        if (!pin && !temDigital) {
          setAviso("Este celular não tem digital cadastrada. Use o PIN do celular.");
          return;
        }
        const r = await LocalAuthentication.authenticateAsync({
          promptMessage: segredo
            ? "Confirme para liberar o segredo"
            : convite
              ? "Confirme para enviar o convite"
              : `Confirme para enviar para ${para}`,
          cancelLabel: "Cancelar",
          disableDeviceFallback: !pin,
          fallbackLabel: "Usar o PIN do celular",
        });
        if (r.success) await confirmar(pin ? "pin" : "digital");
        else if (r.error !== "user_cancel" && r.error !== "system_cancel") setAviso("Não confirmou. Tente de novo.");
      } catch {
        setAviso("Não consegui abrir a confirmação. Tente de novo.");
      }
    },
    [confirmar, para, segredo, convite],
  );

  // Abre pedindo a digital na hora, como no design: a folha mostra o que vai sair enquanto o sensor espera.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pede uma vez ao abrir
  useEffect(() => {
    pedir(false);
  }, []);

  return (
    <Modal transparent animationType="slide" onRequestClose={aoFechar}>
      <Pressable style={s.veu} onPress={aoFechar} accessibilityLabel="Fechar" />
      <View accessibilityViewIsModal style={[s.folha, { paddingBottom: Math.max(baixo, 16) + 16 }]}>
        <View style={s.alca} />
        <T accessibilityRole="header" style={s.folhaTitulo}>
          {segredo ? "Liberar o segredo?" : convite ? "Enviar o convite em seu nome?" : "Enviar do seu número?"}
        </T>
        <T style={s.folhaSub}>
          {segredo
            ? resumo(p).replaceAll("**", "")
            : convite
              ? `Para ${para}, por e-mail do Google`
              : `Para ${p.destino}, pelo WhatsApp`}
        </T>
        {convite ? (
          <View style={s.folhaEvento}>
            <EventoConvite d={convite} />
          </View>
        ) : (
          !segredo && <T style={s.folhaTexto}>{paraEditar(semMarcas(c.texto ?? p.texto))}</T>
        )}
        {p.arquivo && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "stretch", marginTop: 10 }}>
            <Desenho n="clipe" t={18} c={cor.apoio} e={1.9} />
            <T style={{ flex: 1, fontSize: 15, lineHeight: 21 }}>{p.arquivo.nome}</T>
          </View>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Confirmar com a digital"
          onPress={() => pedir(false)}
          style={s.sensor}
        >
          <Desenho n="finger" t={40} c={cor.ultramar} e={1.6} />
        </Pressable>
        <T style={s.toque}>Toque no sensor para confirmar</T>
        {aviso && <T style={[e.pequeno, { textAlign: "center", marginTop: 4 }]}>{aviso}</T>}
        <Pressable accessibilityRole="button" onPress={() => pedir(true)} style={s.pin}>
          <T style={s.pinTexto}>Usar o PIN do celular</T>
        </Pressable>
        <Btn rotulo="Cancelar" tipo="secundario" style={{ alignSelf: "stretch" }} onPress={aoFechar} />
        <T style={s.rodape}>
          {convite
            ? "A digital é pedida para tudo que sai em seu nome para outra pessoa: mensagens e convites."
            : "A digital é pedida para mensagens em seu nome e para liberar segredos."}
        </T>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  veu: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(27,31,59,0.55)" },
  folha: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: cor.branco,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 12,
    paddingHorizontal: 24,
    alignItems: "center",
  },
  alca: { width: 40, height: 5, borderRadius: 3, backgroundColor: cor.linha },
  folhaTitulo: { marginTop: 18, fontFamily: fonte.serif, fontSize: 26, lineHeight: 31, textAlign: "center" },
  folhaSub: { marginTop: 6, fontSize: 14, color: cor.nevoa, textAlign: "center" },
  folhaTexto: {
    marginTop: 14,
    alignSelf: "stretch",
    fontFamily: fonte.serif,
    fontSize: 17,
    lineHeight: 26,
    backgroundColor: cor.papel,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  sensor: {
    marginTop: 22,
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: "#E6E7FB",
    alignItems: "center",
    justifyContent: "center",
  },
  toque: { marginTop: 10, fontSize: 16, fontFamily: fonte.sansForte },
  pin: { marginTop: 4, minHeight: 44, justifyContent: "center" },
  pinTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia, textDecorationLine: "underline" },
  rodape: { marginTop: 12, fontSize: 12, lineHeight: 18, color: cor.nevoa, textAlign: "center" },
  folhaEvento: {
    marginTop: 14,
    alignSelf: "stretch",
    backgroundColor: cor.papel,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
});
