import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { Conector } from "../../nucleo/tipos";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { estilos as base, T } from "../componentes/base";
import { Calendario, Seta, Voltar } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

const ddmm = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
const aviso = (m: number) => (m >= 1440 ? `${m / 1440} dia antes` : m >= 60 ? `${m / 60} h antes` : `${m} min antes`);

function Selo({ c }: { c: Conector }) {
  const [fundo, texto, rotulo] =
    c.situacao === "conectado"
      ? ["#E3F4EA", cor.verde, "Conectado"]
      : c.situacao === "reconectar"
        ? ["#FDF3DC", "#8A5200", "Precisa conectar de novo"]
        : [cor.linhaSuave, cor.tinta, "Desconectado"];
  return (
    <View style={[estilos.selo, { backgroundColor: fundo }]}>
      <T style={[estilos.seloTexto, { color: texto }]}>{rotulo}</T>
    </View>
  );
}

function VoltarPara({ rotulo, voltar }: { rotulo: string; voltar: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={voltar} style={estilos.voltar}>
      <Voltar tamanho={22} cor={cor.ultramar} espessura={2} />
      <T style={estilos.voltarTexto}>{rotulo}</T>
    </Pressable>
  );
}

/** Lista de conectores (a partir de Mais). Conectar o Google é feito no PC, nesta versão. */
export function Conectores({ voltar, abrir }: { voltar: () => void; abrir: (nome: string) => void }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [lista, setLista] = useState<Conector[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  useEffect(() => {
    if (!pcLigado) return;
    api.conectores().then(setLista, (e) => setErro((e as Error).message));
  }, [api, pcLigado]);

  return (
    <Tela>
      <ScrollView contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 16, paddingBottom: 24 }}>
        <VoltarPara rotulo="Mais" voltar={voltar} />
        <T accessibilityRole="header" style={[base.titulo, { marginTop: 4, paddingHorizontal: 4 }]}>
          Conectores
        </T>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {erro && <T style={estilos.nota}>{`Não consegui abrir: ${erro}`}</T>}
        {lista && (
          <View style={[estilos.grupo, { marginTop: 14 }]}>
            {lista.map((c, i) => (
              <Pressable
                key={c.nome}
                accessibilityRole="button"
                onPress={() => abrir(c.nome)}
                style={[estilos.item, i < lista.length - 1 && estilos.divisa]}
              >
                <View style={estilos.icone}>
                  <Calendario tamanho={20} cor={cor.tinta} />
                </View>
                <View style={{ flex: 1 }}>
                  <T style={estilos.nome}>{c.titulo}</T>
                  <T style={estilos.sub}>Lembretes e compromissos</T>
                </View>
                <Selo c={c} />
                <Seta tamanho={18} cor={cor.nevoa} />
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </Tela>
  );
}

function Linha({ rotulo, sub, valor, ultimo }: { rotulo: string; sub?: string; valor: string; ultimo?: boolean }) {
  return (
    <View style={[estilos.linha, !ultimo && estilos.divisa]}>
      <View style={{ flex: 1 }}>
        <T style={estilos.rotulo}>{rotulo}</T>
        {sub ? <T style={estilos.sub}>{sub}</T> : null}
      </View>
      <T style={estilos.valor}>{valor}</T>
    </View>
  );
}

/** Um conector por dentro (hoje, o Google Agenda): ver e desconectar. */
export function ConectorAgenda({ nome, voltar }: { nome: string; voltar: () => void }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [c, setC] = useState<Conector | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const carregar = useCallback(() => {
    api.conector(nome).then(
      (r) => {
        setC(r);
        setErro(null);
      },
      (e) => setErro((e as Error).message),
    );
  }, [api, nome]);

  useEffect(() => {
    if (pcLigado) carregar();
  }, [pcLigado, carregar]);

  const desconectar = () =>
    Alert.alert(
      `Desconectar o ${c?.titulo ?? "conector"}?`,
      "A Alice para de marcar e de ver a sua agenda. O acesso sai do cofre do PC e o Google é avisado. Os eventos que ela já criou continuam na agenda.",
      [
        { text: "Manter", style: "cancel" },
        {
          text: "Desconectar",
          style: "destructive",
          onPress: async () => {
            try {
              await api.desconectar(nome);
              carregar();
            } catch (e) {
              setErro((e as Error).message);
            }
          },
        },
      ],
    );

  const conectado = c?.situacao === "conectado";
  const reconectar = c?.situacao === "reconectar";
  return (
    <Tela>
      <ScrollView contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 16, paddingBottom: 24, gap: 14 }}>
        <VoltarPara rotulo="Conectores" voltar={voltar} />
        <T accessibilityRole="header" style={[base.titulo, { marginTop: -10, paddingHorizontal: 4 }]}>
          {c?.titulo ?? "Google Agenda"}
        </T>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {erro && <T style={estilos.nota}>{`Não consegui abrir: ${erro}`}</T>}
        {c && (
          <View style={[estilos.cartao, { flexDirection: "row", alignItems: "center", gap: 14 }]}>
            <View
              style={[
                estilos.ponto,
                { backgroundColor: conectado ? "#2FA868" : reconectar ? "#E0A21B" : cor.linhaForte },
              ]}
            />
            <View style={{ flex: 1 }}>
              <T style={estilos.estadoTitulo}>
                {conectado ? "Conectado" : reconectar ? "Precisa conectar de novo" : "Desconectado"}
              </T>
              <T style={estilos.estadoTexto}>
                {conectado
                  ? `${c.conta ? `${c.conta}, desde` : "Desde"} ${ddmm.format(new Date(c.conectado_em))}. Renova sozinho.`
                  : reconectar
                    ? "O Google não aceitou mais o acesso."
                    : "A Alice ainda não marca nem vê a sua agenda."}
              </T>
            </View>
          </View>
        )}
        {c && conectado && (
          <>
            <View style={estilos.grupo}>
              <Linha rotulo="Eventos só seus" sub="A Alice marca direto" valor="Sem perguntar" />
              <Linha rotulo="Convites" sub="Vão para Aprovações" valor="Com o seu sim" />
              <Linha rotulo="Aviso padrão" valor={aviso(c.preferencias.lembrete_minutos)} />
              <Linha
                rotulo="Agenda"
                valor={c.preferencias.calendario === "primary" ? "Principal" : c.preferencias.calendario}
                ultimo
              />
            </View>
            {c.atividade[0] && (
              <View style={[estilos.cartao, { gap: 6 }]}>
                <T style={estilos.rotuloSecao}>Última ação</T>
                <T style={estilos.corpo}>{c.atividade[0].texto}</T>
              </View>
            )}
            <Pressable accessibilityRole="button" onPress={desconectar} style={estilos.perigo}>
              <T style={estilos.perigoTexto}>Desconectar</T>
            </Pressable>
          </>
        )}
        {c && !conectado && (
          <>
            <View style={[estilos.cartao, { gap: 6 }]}>
              <T style={estilos.subtitulo}>Termine no PC</T>
              <T style={estilos.corpo}>
                Na primeira versão, conectar o Google é feito no navegador do PC: abra a Alice no PC, vá em Conectores e
                toque em Conectar Google Agenda. A chave de acesso fica no PC e nunca passa pelo celular.
              </T>
            </View>
            <T style={estilos.nota}>
              Se o Google recusar o acesso depois, esta tela mostra “Precisa conectar de novo”, e o caminho é o mesmo.
            </T>
          </>
        )}
      </ScrollView>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  voltar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 44,
    marginLeft: -8,
    alignSelf: "flex-start",
  },
  voltarTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia },
  grupo: { backgroundColor: cor.branco, borderWidth: 1, borderColor: cor.linha, borderRadius: 14, overflow: "hidden" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 56,
  },
  divisa: { borderBottomWidth: 1, borderBottomColor: cor.linhaSuave },
  icone: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: cor.linhaSuave,
    alignItems: "center",
    justifyContent: "center",
  },
  nome: { fontSize: 15, fontFamily: fonte.sansForte },
  sub: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  selo: { borderRadius: 6, paddingHorizontal: 9, paddingVertical: 2 },
  seloTexto: { fontSize: 13, fontFamily: fonte.sansForte },
  cartao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  ponto: { width: 12, height: 12, borderRadius: 6 },
  estadoTitulo: { fontSize: 18, fontFamily: fonte.sansForte },
  estadoTexto: { marginTop: 2, fontSize: 14, lineHeight: 20, color: cor.apoio },
  linha: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 44,
  },
  rotulo: { fontSize: 15, fontFamily: fonte.sansMedia },
  valor: { fontSize: 15, fontFamily: fonte.sansForte },
  rotuloSecao: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  subtitulo: { fontSize: 16, fontFamily: fonte.sansForte },
  corpo: { fontSize: 14, lineHeight: 21, color: cor.apoio },
  nota: { marginHorizontal: 4, fontSize: 13, lineHeight: 20, color: cor.nevoa },
  perigo: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  perigoTexto: { color: cor.apagar, fontSize: 15, fontFamily: fonte.sansForte },
});
