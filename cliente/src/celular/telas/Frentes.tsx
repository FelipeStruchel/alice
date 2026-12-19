import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import type { CorFrente, Frente, ListaFrentes, StatusFrente, SugestaoFrente } from "../../nucleo/tipos";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { T } from "../componentes/base";
import { ETIQUETA, Etiqueta, estilos as ef, Inicial, Pilula, SeloSituacao, semMarcas } from "../componentes/frentes";
import { Mais, Seta } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte, tom } from "../tema";

type Filtro = StatusFrente;

const FILTROS: { status: Filtro; rotulo: string }[] = [
  { status: "ativa", rotulo: "Ativas" },
  { status: "pausada", rotulo: "Pausadas" },
  { status: "finalizada", rotulo: "Finalizadas" },
];

const NOTAS: Partial<Record<Filtro, string>> = {
  pausada: "Pausada não recebe demandas novas nem roda tarefas agendadas.",
  finalizada: "Nada é apagado nem escondido. Quando você cita a frente, ela volta ao peso normal nas buscas.",
};

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** A cor que a próxima frente ganha: a primeira que nenhuma frente ativa usa. */
export function proximaCor(lista: ListaFrentes): CorFrente {
  const usadas = new Set(lista.frentes.filter((f) => f.status === "ativa").map((f) => f.cor));
  return lista.cores.find((c) => !usadas.has(c)) ?? lista.cores[0] ?? "laranja";
}

function etiquetas(f: Frente): { texto: string; tipo: keyof typeof ETIQUETA }[] {
  if (f.status === "pausada") return [{ texto: "Não recebe demandas", tipo: "neutra" }];
  if (f.status === "finalizada") return f.relatorio_final_id ? [{ texto: "Relatório final", tipo: "neutra" }] : [];
  const c = f.contagens;
  if (c.relatorio_pronto) return [{ texto: "Relatório pronto", tipo: "neutra" }];
  const saida: { texto: string; tipo: keyof typeof ETIQUETA }[] = [];
  if (c.relatorios_novos)
    saida.push({ texto: plural(c.relatorios_novos, "relatório novo", "relatórios novos"), tipo: "nova" });
  if (c.esperam_voce) saida.push({ texto: plural(c.esperam_voce, "espera você", "esperam você"), tipo: "espera" });
  if (!saida.length && c.tarefas)
    saida.push({ texto: plural(c.tarefas, "tarefa agendada", "tarefas agendadas"), tipo: "neutra" });
  return saida;
}

type Props = {
  abrir: (f: Frente) => void;
  abrirSugestao: (s: SugestaoFrente, cor: CorFrente) => void;
  nova: (cor: CorFrente) => void;
};

export function Frentes({ abrir, abrirSugestao, nova }: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [lista, setLista] = useState<ListaFrentes | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>("ativa");
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setLista(await api.frentes());
      setErro(null);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCarregando(false);
    }
  }, [api]);

  useEffect(() => {
    if (pcLigado) carregar();
  }, [pcLigado, carregar]);

  const conta = (s: Filtro) => lista?.frentes.filter((f) => f.status === s).length ?? 0;
  const visiveis = lista?.frentes.filter((f) => f.status === filtro) ?? [];
  const corNova = lista ? proximaCor(lista) : "laranja";

  return (
    <Tela>
      <View style={estilos.topo}>
        <T accessibilityRole="header" style={ef.titulo}>
          Frentes
        </T>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Nova frente"
          onPress={() => nova(corNova)}
          disabled={!pcLigado}
          style={estilos.nova}
        >
          <Mais tamanho={22} cor={cor.tinta} espessura={2} />
        </Pressable>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel="Situação" style={estilos.filtros}>
        {FILTROS.map(({ status, rotulo }) => (
          <Pilula
            key={status}
            rotulo={rotulo}
            contagem={conta(status)}
            escolhida={filtro === status}
            aoEscolher={() => setFiltro(status)}
          />
        ))}
      </View>
      <ScrollView
        style={{ marginTop: 14 }}
        contentContainerStyle={estilos.conteudo}
        refreshControl={<RefreshControl refreshing={carregando} onRefresh={carregar} />}
      >
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {erro && <T style={estilos.vazio}>{`Não consegui abrir as frentes: ${erro}`}</T>}
        {filtro === "ativa" &&
          lista?.sugestoes.map((s) => (
            <Sugestao key={s.id} s={s} cor={corNova} abrir={() => abrirSugestao(s, corNova)} />
          ))}
        {lista && !visiveis.length && (
          <T style={estilos.vazio}>
            {filtro === "ativa"
              ? "Nenhuma frente ativa. Crie uma no + ou aceite uma sugestão da Alice."
              : filtro === "pausada"
                ? "Nenhuma frente pausada."
                : "Nenhuma frente finalizada."}
          </T>
        )}
        {visiveis.map((f) => (
          <Cartao key={f.id} f={f} abrir={() => abrir(f)} />
        ))}
        {lista && visiveis.length > 0 && NOTAS[filtro] ? <T style={estilos.nota}>{NOTAS[filtro]}</T> : null}
      </ScrollView>
    </Tela>
  );
}

function Sugestao({ s, cor: c, abrir }: { s: SugestaoFrente; cor: CorFrente; abrir: () => void }) {
  const n = s.trechos.filter((t) => t.marcado).length;
  const sobre = s.para_que_serve.trim().replace(/\.$/, "");
  const detalhe = `Sugestão da Alice: ${plural(n, "trecho", "trechos")}${
    sobre ? ` sobre ${sobre.charAt(0).toLowerCase()}${sobre.slice(1)}` : ""
  }.`;
  return (
    <Pressable accessibilityRole="button" onPress={abrir} style={estilos.sugestao}>
      <Inicial inicial={s.nome.charAt(0).toUpperCase()} cor={c} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T style={estilos.sugestaoTitulo}>{`${s.titulo}?`}</T>
        <T numberOfLines={2} style={ef.lide}>
          {detalhe}
        </T>
      </View>
      <Seta tamanho={20} cor={cor.tinta} espessura={2} />
    </Pressable>
  );
}

function Cartao({ f, abrir }: { f: Frente; abrir: () => void }) {
  const marcas = etiquetas(f);
  return (
    <Pressable accessibilityRole="button" onPress={abrir} style={estilos.cartao}>
      <View style={estilos.cabeca}>
        <Inicial inicial={f.inicial} cor={f.cor} status={f.status} />
        <T style={estilos.nome}>{f.nome}</T>
        {f.status !== "ativa" ? (
          <View style={{ marginLeft: "auto" }}>
            <SeloSituacao status={f.status} />
          </View>
        ) : null}
      </View>
      {f.resumo ? (
        <T numberOfLines={3} style={estilos.resumo}>
          {semMarcas(f.resumo)}
        </T>
      ) : null}
      {marcas.length ? (
        <View style={estilos.etiquetas}>
          {marcas.map((m) => (
            <Etiqueta key={m.texto} texto={m.texto} {...ETIQUETA[m.tipo]} />
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  topo: {
    paddingTop: 12,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  nova: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    alignItems: "center",
    justifyContent: "center",
  },
  filtros: { flexDirection: "row", gap: 8, marginTop: 12, paddingHorizontal: 20 },
  conteudo: { paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  vazio: { marginHorizontal: 4, fontSize: 15, lineHeight: 23, color: cor.apoio },
  sugestao: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: tom.tracejado,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  sugestaoTitulo: { fontSize: 15, fontFamily: fonte.sansForte },
  cartao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
  },
  cabeca: { flexDirection: "row", alignItems: "center", gap: 10 },
  nome: { fontSize: 17, fontFamily: fonte.sansForte, flexShrink: 1 },
  resumo: { fontFamily: fonte.serif, fontSize: 16, lineHeight: 24 },
  etiquetas: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  nota: { marginHorizontal: 4, fontSize: 13, lineHeight: 19.5, color: cor.nevoa },
});
