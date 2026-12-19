import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { CorFrente, Frente, SugestaoFrente } from "../../nucleo/tipos";
import { Botao, T } from "../componentes/base";
import { Caixa, ddmm, estilos as ef, Secao, VoltarPara } from "../componentes/frentes";
import { Brilho } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, corDeFrente, fonte, tom } from "../tema";

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

type Props = {
  id: string;
  cor: CorFrente;
  voltar: () => void;
  criada: (f: Frente) => void;
};

export function Sugestao({ id, cor: corNova, voltar, criada }: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado } = conexao;
  const [s, setS] = useState<SugestaoFrente | null>(null);
  const [nome, setNome] = useState("");
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set());
  const [comTarefa, setComTarefa] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [indo, setIndo] = useState(false);
  const baixo = useSafeAreaInsets().bottom;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  useEffect(() => {
    if (!pcLigado) return;
    api
      .sugestao(id)
      .then((x) => {
        setS(x);
        setNome(x.nome);
        setMarcados(new Set(x.trechos.filter((t) => t.marcado).map((t) => t.episodio_id)));
        setComTarefa(!!x.tarefa);
        setErro(null);
      })
      .catch((e) => setErro((e as Error).message));
  }, [api, id, pcLigado]);

  const alternar = (ep: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(ep)) n.delete(ep);
      else n.add(ep);
      return n;
    });

  const criar = async () => {
    if (!s) return;
    if (!nome.trim()) {
      setErro("A frente precisa de um nome.");
      return;
    }
    setIndo(true);
    try {
      const f = await api.aceitarSugestao(s.id, {
        nome: nome.trim(),
        cor: corNova,
        trechos: s.trechos.filter((t) => marcados.has(t.episodio_id)).map((t) => t.episodio_id),
        com_tarefa: !!s.tarefa && comTarefa,
      });
      criada(f);
    } catch (e) {
      setErro((e as Error).message);
      setIndo(false);
    }
  };

  const recusar = async () => {
    if (!s) return;
    setIndo(true);
    try {
      await api.recusarSugestao(s.id);
      voltar();
    } catch (e) {
      setErro((e as Error).message);
      setIndo(false);
    }
  };

  const n = marcados.size;
  const tarefa = !!s?.tarefa && comTarefa;
  const rotulo = `Criar com ${plural(n, "trecho", "trechos")}${tarefa ? " e 1 tarefa" : ""}`;

  return (
    <Tela>
      <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
        <VoltarPara rotulo="Frentes" voltar={voltar} />
      </View>
      <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
        {s ? (
          <>
            <View style={estilos.selo}>
              <Brilho tamanho={14} cor={corDeFrente.indigo.letra} espessura={2} />
              <T style={estilos.seloTexto}>Sugestão da Alice</T>
            </View>
            <T accessibilityRole="header" style={[ef.titulo, { fontSize: 28, lineHeight: 32 }]}>
              {s.titulo}
            </T>
            <T style={estilos.motivo}>{`${s.motivo} Nada muda até você criar.`}</T>
            <View style={{ gap: 6 }}>
              <T style={estilos.rotulo}>Nome</T>
              <TextInput
                value={nome}
                onChangeText={setNome}
                accessibilityLabel="Nome"
                maxLength={60}
                style={estilos.entrada}
              />
            </View>
            <Secao titulo={`Trechos · ${n} de ${s.trechos.length}`} style={estilos.secao} topo={estilos.secaoTopo}>
              {s.trechos.map((t) => {
                const marcado = marcados.has(t.episodio_id);
                return (
                  <Pressable
                    key={t.episodio_id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: marcado }}
                    accessibilityLabel={`${t.chat}: ${t.texto}`}
                    onPress={() => alternar(t.episodio_id)}
                    style={estilos.opcao}
                  >
                    <Caixa marcada={marcado} />
                    <View style={{ flex: 1 }}>
                      <T style={estilos.meta}>{`${t.chat} · ${ddmm(t.em)}`}</T>
                      <T style={estilos.texto}>{`“${t.texto}”`}</T>
                      {t.nota && !marcado ? <T style={estilos.nota}>{t.nota}</T> : null}
                    </View>
                  </Pressable>
                );
              })}
            </Secao>
            {s.tarefa ? (
              <Secao titulo="Tarefa que vem junto" style={estilos.secao} topo={estilos.secaoTopo}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: comTarefa }}
                  accessibilityLabel={s.tarefa.titulo}
                  onPress={() => setComTarefa((v) => !v)}
                  style={estilos.opcao}
                >
                  <Caixa marcada={comTarefa} />
                  <View style={{ flex: 1 }}>
                    <T style={estilos.meta}>{s.tarefa.quando}</T>
                    <T style={estilos.texto}>{s.tarefa.titulo}</T>
                  </View>
                </Pressable>
              </Secao>
            ) : null}
          </>
        ) : null}
        {erro ? (
          <T accessibilityRole="alert" style={estilos.erro}>
            {erro}
          </T>
        ) : null}
      </ScrollView>
      {s ? (
        <View style={[estilos.botoes, { paddingBottom: Math.max(baixo, 24) }]}>
          <Botao rotulo={rotulo} onPress={criar} disabled={indo || !pcLigado || n === 0} />
          <Pressable
            accessibilityRole="button"
            onPress={recusar}
            disabled={indo || !pcLigado}
            style={({ pressed }) => [estilos.recusar, pressed && { opacity: 0.85 }]}
          >
            <T style={estilos.recusarTexto}>Recusar</T>
          </Pressable>
        </View>
      ) : null}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  conteudo: { paddingHorizontal: 20, paddingBottom: 12, gap: 12 },
  selo: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: corDeFrente.indigo.fundo,
    borderRadius: 6,
    paddingVertical: 2,
    paddingHorizontal: 9,
  },
  seloTexto: { fontSize: 13, fontFamily: fonte.sansForte, color: corDeFrente.indigo.letra },
  motivo: { fontSize: 14, lineHeight: 21, color: cor.apoio },
  rotulo: { fontSize: 14, fontFamily: fonte.sansForte },
  entrada: {
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 16,
    fontFamily: fonte.sans,
    color: cor.tinta,
    backgroundColor: cor.branco,
  },
  secao: { paddingVertical: 10, paddingHorizontal: 14 },
  secaoTopo: { marginTop: 4, marginBottom: 4 },
  opcao: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: cor.linhaSuave,
    minHeight: 44,
  },
  meta: { fontSize: 12, color: cor.nevoa },
  texto: { fontSize: 14, lineHeight: 20.3 },
  nota: { fontSize: 12, color: tom.ambar, marginTop: 2 },
  erro: { fontSize: 14, lineHeight: 21, color: cor.apagar },
  botoes: { gap: 4, paddingTop: 12, paddingHorizontal: 16 },
  recusar: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  recusarTexto: { fontSize: 15, fontFamily: fonte.sansForte, color: cor.apagar },
});
