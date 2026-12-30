/** Celular: Conectores › O que a Alice fez, com os filtros e o detalhe de cada ação. */
import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  type AcaoDela,
  FILTROS_HISTORICO,
  type FiltroHistorico,
  type Historico,
  horaSemZero,
  iconeDaAcao,
  porBaixoDaAcao,
  porDia,
  semMarcasDoResumo,
} from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";
import { Abrindo, Cab, f, NaoAbriu, Topo, Vazio } from "./pecas";

export function HistoricoCel({ voltar }: { voltar: () => void }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [filtro, setFiltro] = useState<FiltroHistorico>("tudo");
  const [h, setH] = useState<Historico | null>(null);
  const [erro, setErro] = useState(false);
  const [aberta, setAberta] = useState<AcaoDela | null>(null);
  const [falha, setFalha] = useState("");
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const carregar = useCallback(
    () =>
      api.historicoDela({ filtro }).then(
        (d) => {
          setH(d);
          setErro(false);
        },
        () => setErro(true),
      ),
    [api, filtro],
  );
  useEffect(() => {
    if (pcLigado) carregar();
  }, [pcLigado, carregar]);

  const mais = () =>
    h?.mais &&
    api.historicoDela({ filtro, antes: h.mais }).then(
      (d) => setH({ ...d, itens: [...h.itens, ...d.itens] }),
      () => setErro(true),
    );
  const desfazer = async (a: AcaoDela) => {
    try {
      await api.desfazerAcao(a.id);
      setAberta(null);
      setFalha("");
    } catch (e) {
      setFalha(`Não consegui desfazer: ${(e as Error).message}`);
    }
    await carregar();
  };

  return (
    <Tela>
      <Topo volta="Conectores" titulo="O que a Alice fez" aoVoltar={voltar} />
      <AvisoDoPc
        estado={estado}
        tentarAgora={() => canal.tentarAgora()}
        texto="O histórico fica no PC. Ele abre quando o PC ligar."
      />
      {h?.vazio ? null : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0, flexShrink: 0, marginTop: 14 }}
          contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
        >
          {FILTROS_HISTORICO.filter((x) => x.cel).map((x) => (
            <Pressable
              key={x.chave}
              accessibilityRole="button"
              accessibilityState={{ selected: x.chave === filtro }}
              onPress={() => setFiltro(x.chave)}
              style={[s.ficha, x.chave === filtro && s.fichaAtiva]}
            >
              <T style={[s.fichaTexto, x.chave === filtro && { color: cor.branco }]}>{x.cel}</T>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
        {erro ? (
          <NaoAbriu
            texto="**Não consegui abrir o histórico.** Ele continua guardado no computador."
            tentar={() => carregar()}
          />
        ) : !h ? (
          pcLigado && <Abrindo />
        ) : h.vazio ? (
          <Vazio
            titulo="Nada por aqui ainda"
            texto="Quando ela usar uma ferramenta, aparece aqui com quem pediu e quem deixou."
          />
        ) : (
          <>
            {!h.itens.length && <T style={[f.texto, { marginTop: 20 }]}>Nada nos últimos 30 dias.</T>}
            {porDia(h.itens, h.por_dia).map((d) => (
              <View key={d.chave}>
                <Cab titulo={d.titulo} />
                {d.itens.map((a, i) => (
                  <Pressable
                    key={a.id}
                    accessibilityRole="button"
                    onPress={() => {
                      setFalha("");
                      setAberta(a);
                    }}
                    style={[f.linha, i < d.itens.length - 1 && f.divisa]}
                  >
                    <View style={{ marginTop: 1 }}>
                      <Desenho n={a.estado === "nao_deu" ? "alert" : iconeDaAcao(a)} t={22} c={cor.apoio} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T style={f.linhaTitulo}>{a.texto}</T>
                      <T style={f.linhaSub}>{`${horaSemZero(a.em)} · ${a.tarefa || porBaixoDaAcao(a)}`}</T>
                    </View>
                    <Desenho n="direita" t={18} c={cor.nevoa} e={2} />
                  </Pressable>
                ))}
              </View>
            ))}
            {h.mais && (
              <Btn
                rotulo="Mostrar mais"
                tipo="secundario"
                style={{ alignSelf: "flex-start", marginTop: 16 }}
                onPress={mais}
              />
            )}
          </>
        )}
      </ScrollView>
      {aberta && (
        <Detalhe a={aberta} falha={falha} aoFechar={() => setAberta(null)} desfazer={() => desfazer(aberta)} />
      )}
    </Tela>
  );
}

function Detalhe({
  a,
  falha,
  aoFechar,
  desfazer,
}: {
  a: AcaoDela;
  falha: string;
  aoFechar: () => void;
  desfazer: () => void;
}) {
  const baixo = useSafeAreaInsets().bottom;
  const linhas: [string, string][] = [
    [
      "Quem pediu",
      a.tarefa
        ? `A tarefa agendada ${a.tarefa}`
        : a.conversa_titulo
          ? `Você, na conversa ${a.conversa_titulo}`
          : "Você",
    ],
    ["Quem deixou", porBaixoQuemDeixou(a)],
    ...(a.fez ? [["O que ela fez", semMarcasDoResumo(a.fez)] as [string, string]] : []),
    ...(a.sub ? [["O que houve", a.sub] as [string, string]] : []),
    ...(a.onde ? [["Onde", a.onde] as [string, string]] : []),
  ];
  return (
    <Modal transparent animationType="slide" onRequestClose={aoFechar}>
      <Pressable style={s.veu} onPress={aoFechar} accessibilityLabel="Fechar" />
      <View accessibilityViewIsModal style={[s.folha, { paddingBottom: Math.max(baixo, 16) }]}>
        <View style={s.alca} />
        <T accessibilityRole="header" style={s.folhaTitulo}>
          {a.texto}
        </T>
        <View>
          {linhas.map(([t, v], i) => (
            <View key={t} style={[s.dado, i < linhas.length - 1 && f.divisa]}>
              <T style={[f.pequeno, { width: 104 }]}>{t}</T>
              <T style={{ flex: 1, fontSize: 15, lineHeight: 22 }}>{v}</T>
            </View>
          ))}
        </View>
        {falha ? <T style={[f.pequeno, { color: cor.apagar }]}>{falha}</T> : null}
        {a.pode_desfazer && <Btn rotulo="Desfazer" tipo="secundario" onPress={desfazer} />}
        <Btn rotulo="Fechar" tipo="texto" onPress={aoFechar} />
      </View>
    </Modal>
  );
}

const porBaixoQuemDeixou = (a: AcaoDela) =>
  a.deixou === "sim"
    ? a.aprovado_onde === "celular"
      ? "Você, em Aprovações, pelo celular"
      : "Você, em Aprovações"
    : a.deixou === "regra"
      ? "Você deixou sem perguntar"
      : a.deixou === "padrao"
        ? "Já vem assim"
        : a.deixou === "tarefa"
          ? "Ninguém precisou: ela só leu"
          : a.deixou === "desfez"
            ? "Você pediu para desfazer"
            : a.estado === "barrado"
              ? "Ninguém. Por isso foi barrado"
              : "Você, quando pediu";

const s = StyleSheet.create({
  ficha: {
    borderRadius: 22,
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: "center",
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
  },
  fichaAtiva: { backgroundColor: cor.tinta, borderColor: cor.tinta },
  fichaTexto: { fontSize: 14, fontFamily: fonte.sansForte },
  veu: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(27,31,59,0.45)" },
  folha: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: cor.papel,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 10,
    paddingHorizontal: 20,
    gap: 14,
  },
  alca: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: cor.linhaForte },
  folhaTitulo: { fontSize: 21, lineHeight: 27.3, fontFamily: fonte.sansForte },
  dado: { flexDirection: "row", gap: 12, paddingVertical: 9 },
});
