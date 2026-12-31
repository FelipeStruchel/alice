/** Peças do Mexer no PC no celular (canvas "Alice: ferramentas, cofre e mexer no PC", 30/12/2026). */
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { type LinhaMudada, type NomeDesenho, tipoPeloNome } from "../../nucleo";
import { Folhinha, PastaDesenho } from "../arquivos/pecas";
import { Onda } from "../componentes/AoVivo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { f, Resumo } from "../ferramentas/pecas";
import { cor, fonte } from "../tema";
import { MONO } from "../visual/contexto";

export function FolhaDoNome({ nome, t = 26 }: { nome: string; t?: number }) {
  const { tipo, selo } = tipoPeloNome(nome);
  return selo ? <Folhinha tipo={tipo ?? "texto"} selo={selo} t={t} /> : <PastaDesenho t={t} />;
}

export function Link({ rotulo, aoTocar, desligado }: { rotulo: string; aoTocar: () => void; desligado?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={desligado} onPress={aoTocar} hitSlop={12}>
      <T style={[m.link, desligado && { opacity: 0.55 }]}>{rotulo}</T>
    </Pressable>
  );
}

/** O que ela fez, num cartão: o desenho, o título, a explicação e os botões. */
export function Cartao({
  icone,
  tom,
  titulo,
  texto,
  children,
}: {
  icone: NomeDesenho;
  tom?: "ok" | "warn" | "bad";
  titulo?: string;
  /** com **forte** */
  texto?: string;
  children?: React.ReactNode;
}) {
  const c = tom === "ok" ? cor.verde : tom === "warn" ? "#8A5200" : tom === "bad" ? cor.apagar : cor.apoio;
  return (
    <View accessibilityRole={tom === "bad" ? "alert" : undefined} style={m.cartao}>
      <View style={m.cartaoTopo}>
        <View style={{ marginTop: 1 }}>
          <Desenho n={icone} t={22} c={c} e={icone === "check" ? 2.2 : 1.8} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          {titulo && (
            <T accessibilityRole="header" style={m.cartaoTitulo}>
              {titulo}
            </T>
          )}
          {texto && <Resumo texto={texto} style={titulo ? m.cartaoTexto : m.linhaTexto} />}
        </View>
      </View>
      {children && <View style={f.botoes}>{children}</View>}
    </View>
  );
}

/** "Devolvendo 20 fotos no PC de casa" */
export function Andando({ texto }: { texto: string }) {
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
      <Onda />
      <T style={m.andando}>{texto}</T>
    </View>
  );
}

/** A linha pequena em cima de um resultado: "Você deixou às 10:26, com a digital". */
export function Deixou({ icone, texto }: { icone: NomeDesenho; texto: string }) {
  return (
    <View style={m.deixou}>
      <Desenho n={icone} t={15} c={cor.nevoa} e={2} />
      <T style={m.deixouTexto}>{texto}</T>
    </View>
  );
}

export function Codigo({ texto }: { texto: string }) {
  return (
    <View style={m.codigo}>
      <T style={m.codigoTexto}>{texto}</T>
    </View>
  );
}

/** O que muda num arquivo, linha a linha. */
export function LinhasMudadas({ linhas }: { linhas: LinhaMudada[] }) {
  return (
    <View accessibilityLabel="O que muda" style={m.mudadas}>
      {linhas.map((l, i) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do arquivo
          key={i}
          accessible
          accessibilityLabel={l.t === "+" ? `Entra: ${l.texto}` : l.t === "-" ? `Sai: ${l.texto}` : l.texto}
          style={[
            m.mudada,
            l.t === "+" && { backgroundColor: "#E3F4EA" },
            l.t === "-" && { backgroundColor: "#FCE8E6" },
          ]}
        >
          <T style={[m.mono, { width: 14, color: cor.nevoa }]}>{l.t === "…" ? "" : l.t}</T>
          <T style={[m.mono, { flex: 1 }, l.t === "-" && { color: "#6E1812" }, l.t === "+" && { color: "#14472B" }]}>
            {l.t === "…" ? "…" : l.texto || " "}
          </T>
        </View>
      ))}
    </View>
  );
}

/** A pergunta no meio da tela, com o que acontece e os dois botões. */
export function Dialogo({
  titulo,
  texto,
  sim,
  aoFechar,
  aoConfirmar,
}: {
  titulo: string;
  texto: string;
  sim: string;
  aoFechar: () => void;
  aoConfirmar: () => void;
}) {
  return (
    <Modal transparent animationType="fade" onRequestClose={aoFechar}>
      <View style={m.veu}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={aoFechar}
          accessibilityRole="button"
          accessibilityLabel="Fechar"
        />
        <View accessibilityViewIsModal style={m.dialogo}>
          <T accessibilityRole="header" style={m.dialogoTitulo}>
            {titulo}
          </T>
          <T style={f.texto}>{texto}</T>
          <View style={m.dialogoBotoes}>
            <Btn rotulo="Cancelar" tipo="secundario" style={m.botao} onPress={aoFechar} />
            <Btn rotulo={sim} style={m.botao} onPress={aoConfirmar} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Uma tela por cima da conversa ou da fila, que continuam como estavam ao voltar. */
export function TelaPorCima({ aoFechar, children }: { aoFechar: () => void; children: React.ReactNode }) {
  return (
    <Modal animationType="slide" onRequestClose={aoFechar}>
      {children}
    </Modal>
  );
}

export function Rolagem({ children }: { children: React.ReactNode }) {
  return <ScrollView contentContainerStyle={m.rolagem}>{children}</ScrollView>;
}

export const m = StyleSheet.create({
  botao: { paddingHorizontal: 16 },
  link: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia, textDecorationLine: "underline" },
  cartao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 12,
  },
  cartaoTopo: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  cartaoTitulo: { fontSize: 16, lineHeight: 21.6, fontFamily: fonte.sansForte },
  cartaoTexto: { fontSize: 14, lineHeight: 21, color: cor.apoio },
  linhaTexto: { fontSize: 15, lineHeight: 21.8 },
  andando: { flex: 1, fontSize: 15, lineHeight: 21, color: cor.apoio, fontFamily: fonte.sansMedia },
  deixou: { flexDirection: "row", alignItems: "center", gap: 6 },
  deixouTexto: { flex: 1, fontSize: 13, lineHeight: 18.2, color: cor.nevoa },
  codigo: { backgroundColor: cor.tinta, borderRadius: 10, paddingVertical: 13, paddingHorizontal: 16 },
  codigoTexto: { color: "#E8E9F6", fontFamily: MONO, fontSize: 13, lineHeight: 20.8 },
  mudadas: { borderWidth: 1, borderColor: cor.linha, borderRadius: 10, overflow: "hidden", paddingVertical: 6 },
  mudada: { flexDirection: "row", paddingHorizontal: 10, paddingVertical: 2 },
  mono: { fontFamily: MONO, fontSize: 13, lineHeight: 20 },
  veu: { flex: 1, backgroundColor: "rgba(27,31,59,0.35)", justifyContent: "center", padding: 16 },
  dialogo: {
    backgroundColor: cor.branco,
    borderRadius: 16,
    paddingTop: 20,
    paddingHorizontal: 24,
    paddingBottom: 22,
    gap: 8,
  },
  dialogoTitulo: { fontFamily: fonte.serif, fontSize: 24, lineHeight: 30 },
  dialogoBotoes: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, marginTop: 10 },
  rolagem: { paddingVertical: 16, paddingHorizontal: 20 },
});
