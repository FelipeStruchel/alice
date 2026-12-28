/** Peças dos lembretes no celular: selo, campos com a leitura do "quando", frente e a folha que sobe do pé da tela. */
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Leitura } from "../../comum/useLeitura";
import {
  type ApiAlice,
  type CartaoAlice,
  type Frente,
  type FrenteDoLembrete,
  fichasDeQuando,
  type NomeDesenho,
  SELO_DO_CARTAO,
} from "../../nucleo";
import { cor, corDeFrente, fonte } from "../tema";
import { Btn, Desenho } from "./aprov";
import { T } from "./base";
import { Inicial } from "./frentes";

export function Selo({ tipo, texto }: { tipo: CartaoAlice["tipo"]; texto?: string }) {
  const s = SELO_DO_CARTAO[tipo];
  const c = tipo === "tarefa" ? corDeFrente.azul : tipo === "pedido" ? corDeFrente.laranja : corDeFrente.indigo;
  return (
    <View style={[l.selo, { backgroundColor: c.fundo }]}>
      <Desenho n={s.icone} t={15} c={c.letra} e={2} />
      <T style={[l.seloTexto, { color: c.letra }]}>{texto ?? s.nome}</T>
    </View>
  );
}

export function LinhaComDesenho({
  n,
  children,
  c = cor.nevoa,
}: {
  n: NomeDesenho;
  children: React.ReactNode;
  c?: string;
}) {
  return (
    <View style={l.linha}>
      <Desenho n={n} t={18} c={c} e={1.9} />
      <T style={l.linhaTexto}>{children}</T>
    </View>
  );
}

export function FrenteOuSem({ frente }: { frente: FrenteDoLembrete | null }) {
  if (!frente) return <T style={{ fontSize: 15, color: cor.nevoa }}>Sem frente</T>;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Inicial inicial={frente.inicial} cor={frente.cor} status={frente.status} tamanho={20} />
      <T style={{ fontSize: 15 }}>{frente.nome}</T>
    </View>
  );
}

export function Alerta({ texto }: { texto: string }) {
  return (
    <View accessibilityRole="alert" style={l.linha}>
      <Desenho n="alert" t={16} c={cor.apagar} e={2} />
      <T style={[l.linhaTexto, { fontSize: 14, color: cor.apagar }]}>{texto}</T>
    </View>
  );
}

export function Campo({
  rotulo,
  valor,
  aoMudar,
  leitura,
  focar,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  leitura?: Leitura;
  focar?: boolean;
}) {
  return (
    <View>
      <T style={l.rotulo}>{rotulo}</T>
      <TextInput
        value={valor}
        onChangeText={aoMudar}
        accessibilityLabel={rotulo}
        autoFocus={focar}
        maxLength={200}
        style={[l.entrada, !!leitura?.erro && { borderColor: cor.apagar }]}
      />
      {leitura?.texto ? (
        <View style={[l.linha, { marginTop: 6 }]} accessibilityLiveRegion="polite">
          <Desenho n="check" t={16} c={VERDE} e={2.2} />
          <T style={[l.linhaTexto, { fontSize: 14, color: VERDE }]}>{leitura.texto}</T>
        </View>
      ) : null}
      {leitura?.erro ? (
        <View style={{ marginTop: 6 }}>
          <Alerta texto={leitura.erro} />
        </View>
      ) : null}
    </View>
  );
}

export function Fichas({
  itens,
  escolhida,
  aoEscolher,
}: {
  itens?: string[];
  escolhida?: string | null;
  aoEscolher: (t: string) => void;
}) {
  const [prontas] = useState(() => itens ?? fichasDeQuando(new Date()));
  return (
    <View style={l.fichas}>
      {prontas.map((t) => {
        const sim = t === escolhida;
        return (
          <Pressable
            key={t}
            accessibilityRole="button"
            accessibilityState={{ selected: sim }}
            onPress={() => aoEscolher(t)}
            style={[l.ficha, sim && { backgroundColor: cor.tinta, borderColor: cor.tinta }]}
          >
            <T style={[l.fichaTexto, sim && { color: cor.branco }]}>{t}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A frente do lembrete. As opções abrem no lugar, como em Nova demanda. */
export function SeletorFrente({
  api,
  valor,
  aoMudar,
}: {
  api: ApiAlice;
  valor: FrenteDoLembrete | null;
  aoMudar: (f: FrenteDoLembrete | null) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [frentes, setFrentes] = useState<Frente[]>([]);
  useEffect(() => {
    let vivo = true;
    api.frentes().then(
      (r) => vivo && setFrentes(r.frentes.filter((f) => f.status === "ativa")),
      () => {}, // sem frentes no PC: só "Sem frente"
    );
    return () => {
      vivo = false;
    };
  }, [api]);
  const opcoes: (FrenteDoLembrete | null)[] = [null, ...frentes];
  return (
    <View>
      <T style={l.rotulo}>Frente</T>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Frente: ${valor?.nome ?? "Sem frente"}`}
        accessibilityState={{ expanded: aberto }}
        onPress={() => setAberto(!aberto)}
        style={[l.entrada, l.seletor]}
      >
        {valor && <Inicial inicial={valor.inicial} cor={valor.cor} status={valor.status} tamanho={20} />}
        <T style={{ flex: 1 }}>{valor?.nome ?? "Sem frente"}</T>
        <Desenho n="down" t={18} c={cor.nevoa} e={2} />
      </Pressable>
      {aberto && (
        <View style={l.opcoes}>
          {opcoes.map((f) => (
            <Pressable
              key={f?.id ?? "sem"}
              accessibilityRole="radio"
              accessibilityState={{ checked: f?.id === valor?.id }}
              onPress={() => {
                aoMudar(f && { id: f.id, nome: f.nome, inicial: f.inicial, cor: f.cor, status: f.status });
                setAberto(false);
              }}
              style={l.opcao}
            >
              {f && <Inicial inicial={f.inicial} cor={f.cor} tamanho={28} />}
              <T style={{ fontSize: 15, flex: 1 }}>{f?.nome ?? "Sem frente"}</T>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

/** A folha que sobe do pé da tela: um lembrete aberto, um novo, ou editar. */
export function Folha({
  titulo,
  aoFechar,
  children,
}: {
  titulo: string;
  aoFechar: () => void;
  children: React.ReactNode;
}) {
  const baixo = useSafeAreaInsets().bottom;
  return (
    <Modal transparent animationType="slide" onRequestClose={aoFechar}>
      <Pressable style={l.veu} onPress={aoFechar} accessibilityRole="button" accessibilityLabel="Fechar" />
      <KeyboardAvoidingView
        style={l.porCima}
        pointerEvents="box-none"
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View
          accessibilityViewIsModal
          accessibilityLabel={titulo}
          style={[l.folha, { paddingBottom: Math.max(baixo, 14) }]}
        >
          <View style={l.alca} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={l.folhaDentro}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Sem `acao`, só diz o que houve. */
export type Barra = { texto: string; acao: string | null };

/** A barra de Desfazer, acima das abas. */
export function BarraDesfazer({ barra, aoDesfazer }: { barra: Barra; aoDesfazer: () => void }) {
  const dita = useRef<Barra | null>(null);
  useEffect(() => {
    if (dita.current === barra) return;
    dita.current = barra;
    AccessibilityInfo.announceForAccessibility(barra.texto);
  }, [barra]);
  return (
    <View style={l.barra}>
      <T style={l.barraTexto}>{barra.texto}</T>
      {barra.acao && (
        <Pressable accessibilityRole="button" onPress={aoDesfazer} style={l.barraBotao}>
          <T style={l.barraDesfazer}>Desfazer</T>
        </Pressable>
      )}
    </View>
  );
}

/** Faixa âmbar com um botão: o que impede este celular de avisar. */
export function Faixa({
  titulo,
  texto,
  rotulo,
  aoTocar,
}: {
  titulo: string;
  texto: string;
  rotulo: string;
  aoTocar: () => void;
}) {
  return (
    <View style={l.faixa}>
      <T style={[l.faixaTexto, { fontSize: 15, fontFamily: fonte.sansForte }]}>{titulo}</T>
      <T style={l.faixaTexto}>{texto}</T>
      <Btn rotulo={rotulo} tipo="secundario" onPress={aoTocar} style={{ alignSelf: "flex-start" }} />
    </View>
  );
}

const VERDE = corDeFrente.verde.letra;
export const l = StyleSheet.create({
  selo: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 7,
    paddingVertical: 3,
    paddingLeft: 8,
    paddingRight: 10,
  },
  seloTexto: { fontSize: 13, lineHeight: 20, fontFamily: fonte.sansForte },
  linha: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  linhaTexto: { flex: 1, fontFamily: fonte.sans, fontSize: 15, lineHeight: 21, color: cor.apoio },
  forte: { fontFamily: fonte.sansForte, color: cor.tinta },
  rotulo: { fontSize: 14, fontFamily: fonte.sansForte, marginBottom: 5 },
  entrada: {
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 44,
    backgroundColor: cor.branco,
    color: cor.tinta,
    fontFamily: fonte.sans,
    fontSize: 16,
  },
  seletor: { flexDirection: "row", alignItems: "center", gap: 8 },
  opcoes: {
    marginTop: 6,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  opcao: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  fichas: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  ficha: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    backgroundColor: cor.branco,
    paddingHorizontal: 14,
    justifyContent: "center",
  },
  fichaTexto: { fontSize: 14, fontFamily: fonte.sansForte },
  veu: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(27,31,59,0.45)" },
  porCima: { flex: 1, justifyContent: "flex-end" },
  folha: {
    maxHeight: "92%",
    backgroundColor: cor.papel,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 10,
  },
  alca: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: cor.linhaForte },
  folhaDentro: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 8, gap: 14 },
  folhaTitulo: { fontSize: 20, lineHeight: 26, fontFamily: fonte.sansForte },
  barra: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingLeft: 18,
    paddingRight: 8,
    borderRadius: 12,
    backgroundColor: cor.tinta,
  },
  barraTexto: { flex: 1, paddingVertical: 8, fontSize: 15, lineHeight: 21, color: cor.branco },
  barraBotao: { minHeight: 44, justifyContent: "center", paddingHorizontal: 10 },
  barraDesfazer: { color: "#C9CBFF", fontSize: 15, fontFamily: fonte.sansForte },
  faixa: {
    backgroundColor: "#FDF3DC",
    borderWidth: 1,
    borderColor: "#F2B544",
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 6,
  },
  faixaTexto: { fontSize: 14, lineHeight: 21, color: "#5C3A00" },
});
