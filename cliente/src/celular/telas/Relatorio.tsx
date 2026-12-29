import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Relatorio as TipoRelatorio } from "../../nucleo/tipos";
import { Botao, T } from "../componentes/base";
import { EstadoDemanda, estilos as ef, quando, VoltarPara } from "../componentes/frentes";
import { Abaixo, Responder, Seta } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";
import { MensagemVisual } from "../visual/contexto";
import { EmLinha, Formatado } from "../visual/Texto";

function duracao(s: number): string {
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return `levou ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `levou ${h} h ${m} min` : `levou ${h} h`;
}

/** Parágrafo com um começo em negrito ("O que fiz:") e o resto com as marcas da memória. */
function Paragrafo({ inicio, texto, serif }: { inicio: string; texto: string; serif?: boolean }) {
  const st = serif ? estilos.fiz : estilos.falta;
  return (
    <T style={st}>
      <T style={[st, { fontFamily: serif ? fonte.serifMedia : fonte.sansForte }]}>{inicio}</T>{" "}
      <EmLinha texto={texto} sans={!serif} />
    </T>
  );
}

export function Relatorio({ id, voltar }: { id: string; voltar: () => void }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado } = conexao;
  const [r, setR] = useState<TipoRelatorio | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [como, setComo] = useState(false);
  const [ajuste, setAjuste] = useState<string | null>(null);
  const [indo, setIndo] = useState(false);
  const baixo = useSafeAreaInsets().bottom;
  const { width } = useWindowDimensions();
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  useEffect(() => {
    if (!pcLigado) return;
    api
      .relatorio(id)
      .then((x) => {
        setR(x);
        setErro(null);
      })
      .catch((e) => setErro((e as Error).message));
  }, [api, id, pcLigado]);

  const fazer = async (acao: () => Promise<unknown>) => {
    setIndo(true);
    try {
      await acao();
      voltar();
    } catch (e) {
      setErro((e as Error).message);
      setIndo(false);
    }
  };

  const c = r?.conteudo;
  const linha = r ? [quando(r.criado_em), r.duracao_s ? duracao(r.duracao_s) : ""].filter(Boolean).join(" · ") : "";

  return (
    <Tela>
      <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
        <VoltarPara rotulo={r?.frente?.nome ?? "Frente"} voltar={voltar} />
      </View>
      <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
        {r && c ? (
          <>
            <View style={estilos.estado}>
              {r.demanda_status ? <EstadoDemanda status={r.demanda_status} /> : null}
              <T style={{ fontSize: 13, color: cor.nevoa }}>{linha}</T>
            </View>
            <T accessibilityRole="header" style={[ef.titulo, { fontSize: 28, lineHeight: 32 }]}>
              {r.titulo}
            </T>
            {c.o_que_fiz ? <Paragrafo inicio="O que fiz:" texto={c.o_que_fiz} serif /> : null}
            {c.o_que_falta ? <Paragrafo inicio="O que falta com você:" texto={c.o_que_falta} /> : null}
            {c.aconteceu ? <Paragrafo inicio="O que aconteceu:" texto={c.aconteceu} serif /> : null}
            {c.lembrar ? <Paragrafo inicio="O que lembrar:" texto={c.lembrar} /> : null}
            {c.aberto ? <Paragrafo inicio="O que ficou em aberto:" texto={c.aberto} /> : null}
            {c.detalhes ? (
              <MensagemVisual.Provider value={{ em: r.criado_em, largura: width - 40 }}>
                <Formatado texto={c.detalhes} />
              </MensagemVisual.Provider>
            ) : null}
            {c.itens?.length ? (
              <View accessibilityRole="list">
                {c.itens.map((it, i) => (
                  <View key={it.titulo} style={estilos.item}>
                    <View style={estilos.numero}>
                      <T style={{ fontSize: 13, fontFamily: fonte.sansForte }}>{String(i + 1)}</T>
                    </View>
                    <View style={{ flex: 1 }}>
                      <T style={estilos.itemTitulo}>
                        {`${it.titulo} `}
                        <T style={[estilos.itemTitulo, { color: cor.verde }]}>{it.preco}</T>
                      </T>
                      <T style={ef.lide}>{it.onde}</T>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
            {c.como_chegou?.length ? (
              <View style={estilos.como}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: como }}
                  onPress={() => setComo((v) => !v)}
                  style={estilos.comoTopo}
                >
                  {como ? <Abaixo tamanho={14} cor={cor.tinta} /> : <Seta tamanho={14} cor={cor.tinta} />}
                  <T style={{ fontSize: 15, fontFamily: fonte.sansMedia }}>Como a Alice chegou nisso</T>
                </Pressable>
                {como ? (
                  <View style={{ gap: 6, marginBottom: 12 }}>
                    {c.como_chegou.map((p) => (
                      <T key={p} style={{ fontSize: 14, lineHeight: 21 }}>
                        {p}
                      </T>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
            {ajuste !== null ? (
              <View style={{ gap: 8 }}>
                <T style={{ fontSize: 14, fontFamily: fonte.sansForte }}>O que ajustar</T>
                <TextInput
                  value={ajuste}
                  onChangeText={setAjuste}
                  accessibilityLabel="O que ajustar"
                  multiline
                  style={estilos.entrada}
                />
                <Botao
                  rotulo="Mandar o ajuste"
                  disabled={indo || !ajuste.trim()}
                  onPress={() => fazer(() => api.pedirAjuste(r.id, ajuste.trim()))}
                />
              </View>
            ) : null}
          </>
        ) : null}
        {erro ? (
          <T accessibilityRole="alert" style={estilos.erro}>
            {erro}
          </T>
        ) : null}
      </ScrollView>
      {r ? (
        <View style={[estilos.botoes, { paddingBottom: Math.max(baixo, 24) }]}>
          {r.tipo === "demanda" ? (
            <Botao
              rotulo="Pedir ajuste"
              tipo="secundario"
              icone={<Responder tamanho={18} cor={cor.tinta} />}
              onPress={() => setAjuste((a) => (a === null ? "" : null))}
              style={{ flex: 1 }}
            />
          ) : null}
          <Botao
            rotulo={r.lido ? "Lido" : "Marcar como lido"}
            disabled={indo || r.lido || !pcLigado}
            onPress={() => fazer(() => api.marcarLido(r.id))}
            style={{ flex: 1 }}
          />
        </View>
      ) : null}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  conteudo: { paddingHorizontal: 20, paddingBottom: 12, gap: 12 },
  estado: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  fiz: { fontFamily: fonte.serif, fontSize: 18, lineHeight: 28 },
  falta: { fontSize: 15, lineHeight: 22.5, color: cor.apoio },
  item: { flexDirection: "row", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: cor.linhaSuave },
  numero: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: cor.linhaSuave,
    alignItems: "center",
    justifyContent: "center",
  },
  itemTitulo: { fontSize: 15, fontFamily: fonte.sansForte },
  como: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 12,
    paddingVertical: 2,
    paddingHorizontal: 14,
  },
  comoTopo: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
  entrada: {
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    minHeight: 88,
    textAlignVertical: "top",
    fontSize: 16,
    lineHeight: 24,
    fontFamily: fonte.sans,
    color: cor.tinta,
    backgroundColor: cor.branco,
  },
  erro: { fontSize: 14, lineHeight: 21, color: cor.apagar },
  botoes: { flexDirection: "row", gap: 8, paddingTop: 12, paddingHorizontal: 16 },
});
