import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { grupo } from "../../nucleo/formatos";
import type { Conversa } from "../../nucleo/tipos";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { estilos as base, EstadoDoPc, T } from "../componentes/base";
import { Logo, Mais } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";
import { estadoDoPc } from "./NovaConversa";

const fmtHora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const fmtSemana = new Intl.DateTimeFormat("pt-BR", { weekday: "short" });
const fmtDia = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });

function quando(iso: string): string {
  const g = grupo(iso);
  const d = new Date(iso);
  if (g === "Hoje" || g === "Ontem") return fmtHora.format(d);
  if (g === "Esta semana") return fmtSemana.format(d).replace(".", "");
  return fmtDia.format(d);
}

const semMarcas = (t: string) =>
  t
    .replace(/\[\[|\]\]/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function Conversas({ abrir, nova }: { abrir: (c: Conversa) => void; nova: () => void }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [lista, setLista] = useState<Conversa[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setLista(await api.conversas());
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

  const grupos: [string, Conversa[]][] = [];
  for (const c of lista ?? []) {
    const g = grupo(c.atualizada_em);
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo[0] === g) ultimo[1].push(c);
    else grupos.push([g, [c]]);
  }

  return (
    <Tela>
      <ScrollView
        contentContainerStyle={estilos.conteudo}
        refreshControl={<RefreshControl refreshing={carregando} onRefresh={carregar} />}
      >
        <View style={estilos.topo}>
          <Logo largura={34} />
          <T style={estilos.marca}>alice</T>
          <Pressable accessibilityRole="button" accessibilityLabel="Nova conversa" onPress={nova} style={estilos.nova}>
            <Mais tamanho={22} cor={cor.branco} espessura={2} />
          </Pressable>
        </View>
        <T accessibilityRole="header" style={[base.titulo, { marginTop: 14 }]}>
          Conversas
        </T>
        <View style={{ marginTop: 6 }}>
          <EstadoDoPc
            texto={pcLigado ? "PC de casa conectado · ponta a ponta" : estadoDoPc(estado)}
            ligado={pcLigado}
          />
        </View>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {erro && <T style={estilos.vazio}>{`Não consegui abrir a lista: ${erro}`}</T>}
        {lista && !lista.length && <T style={estilos.vazio}>Nenhuma conversa ainda. As conversas aparecem aqui.</T>}
        {grupos.map(([g, cs], i) => (
          <View key={g}>
            <T style={[base.rotuloSecao, { marginTop: i ? 18 : 20, marginHorizontal: 4 }]}>{g}</T>
            {cs.map((c) => (
              <Pressable key={c.id} accessibilityRole="button" onPress={() => abrir(c)} style={estilos.item}>
                <View style={estilos.linha}>
                  <T numberOfLines={1} style={estilos.tituloItem}>
                    {c.titulo || "Conversa"}
                  </T>
                  <T style={estilos.hora}>{quando(c.atualizada_em)}</T>
                </View>
                {c.ultima ? (
                  <T numberOfLines={1} style={estilos.previa}>
                    {semMarcas(c.ultima)}
                  </T>
                ) : null}
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  conteudo: { paddingTop: 12, paddingHorizontal: 20, paddingBottom: 24 },
  topo: { flexDirection: "row", alignItems: "center", gap: 10 },
  marca: { fontFamily: fonte.serifItalica, fontSize: 24, lineHeight: 26 },
  nova: {
    marginLeft: "auto",
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: cor.ultramar,
    alignItems: "center",
    justifyContent: "center",
  },
  vazio: { marginTop: 20, fontSize: 15, lineHeight: 23, color: cor.apoio },
  item: { gap: 3, paddingVertical: 12, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: cor.linha },
  linha: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  tituloItem: { flex: 1, fontSize: 16, fontFamily: fonte.sansForte },
  hora: { fontSize: 13, color: cor.nevoa },
  previa: { fontFamily: fonte.serif, fontSize: 16, lineHeight: 22, color: cor.apoio },
});
