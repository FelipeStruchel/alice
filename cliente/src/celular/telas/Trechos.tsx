/**
 * "Ver trechos" no celular (desenho aprovado em 20/12, canvas "Alice: frentes"): os trechos de uma conversa do
 * WhatsApp numa frente, em cartões, com Tirar desta frente e Desfazer. Os trechos ficam no PC: sem ele, nada aparece.
 */
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { TrechosDaConversa, TrechoZap } from "../../nucleo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { estilos as ef, Inicial, Pilula, VoltarPara } from "../componentes/frentes";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

/** Quantos trechos a tela pede de cada vez (como no PC). */
const PAGINA = 30;
const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const PRAZOS: Record<number, string> = { 365: "1 ano", 90: "90 dias", 30: "30 dias" };
const dd = (n: number) => String(n).padStart(2, "0");
const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);
const semPonto = (s: string) => s.trim().replace(/[.\s]+$/, "");

/** "Hoje, 20/12", "Ontem, 19/12", "Terça, 15/12" ou "02/12" (com o ano quando não é o deste ano). */
export function diaDoTrecho(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const a = new Date(agora);
  a.setHours(0, 0, 0, 0);
  const b = new Date(d);
  b.setHours(0, 0, 0, 0);
  const n = Math.round((a.getTime() - b.getTime()) / 86400000);
  const base = `${dd(d.getDate())}/${dd(d.getMonth() + 1)}`;
  const data = d.getFullYear() === agora.getFullYear() ? base : `${base}/${d.getFullYear()}`;
  if (n === 0) return `Hoje, ${data}`;
  if (n === 1) return `Ontem, ${data}`;
  if (n > 1 && n < 7) return `${DIAS[d.getDay()]}, ${data}`;
  return data;
}

const hora = (iso: string) => {
  const d = new Date(iso);
  return `${dd(d.getHours())}:${dd(d.getMinutes())}`;
};

function notaDoPrazo(nome: string, dias: number): string {
  if (!PRAZOS[dias])
    return `A conversa com ${nome} guarda as mensagens sem prazo. Quando você esquece a conversa, os trechos saem da frente junto.`;
  return `A conversa com ${nome} guarda as mensagens por ${PRAZOS[dias]}. Quando uma mensagem passa desse prazo, ou quando você esquece a conversa, o trecho sai da frente junto.`;
}

type Props = {
  conversa: string;
  frente: string;
  voltar: () => void;
  trocarFrente: (frente: string) => void;
  abrirFrente: (frente: string) => void;
};

export function Trechos({ conversa, frente, voltar, trocarFrente, abrirFrente }: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado } = conexao;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;
  const [dados, setDados] = useState<TrechosDaConversa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [limite, setLimite] = useState(PAGINA);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [tirado, setTirado] = useState<{ trecho: TrechoZap; erro?: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = useCallback(
    (n: number) =>
      api.trechosDaConversa(conversa, frente, n).then(
        (d) => {
          setDados(d);
          setErro(null);
        },
        (e) => setErro((e as Error).message),
      ),
    [api, conversa, frente],
  );
  useEffect(() => {
    if (pcLigado) carregar(PAGINA);
  }, [pcLigado, carregar]);

  async function tirar(t: TrechoZap) {
    if (!dados) return;
    setOcupado(t.id);
    try {
      await api.tirarTrecho(conversa, frente, t.id);
      setErros(({ [t.id]: _, ...resto }) => resto);
      setDados((d) =>
        d
          ? {
              ...d,
              total: d.total - 1,
              trechos: d.trechos.filter((x) => x.id !== t.id),
              frentes: d.frentes.map((f) => (f.id === frente ? { ...f, trechos: Math.max(0, f.trechos - 1) } : f)),
            }
          : d,
      );
      setTirado({ trecho: t });
    } catch (e) {
      setErros((x) => ({
        ...x,
        [t.id]: `Não consegui tirar este trecho: ${semPonto((e as Error).message)}. Ele continua em ${dados.frente.nome}.`,
      }));
    } finally {
      setOcupado(null);
    }
  }

  async function desfazer() {
    if (!tirado) return;
    const t = tirado.trecho;
    try {
      await api.religarTrecho(conversa, frente, t.id);
      setTirado(null);
      await carregar(limite);
    } catch (e) {
      setTirado({ trecho: t, erro: `Não consegui desfazer: ${semPonto((e as Error).message)}.` });
    }
  }

  function mostrarMais() {
    const n = limite + PAGINA;
    setLimite(n);
    carregar(n);
  }

  const f = dados?.frente;
  const finalizada = f?.status === "finalizada";
  const semPc = !pcLigado || (!dados && !!erro);

  return (
    <Tela>
      <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
        <VoltarPara rotulo="Conversas do WhatsApp" voltar={voltar} />
      </View>
      <ScrollView contentContainerStyle={s.conteudo}>
        <View style={s.cab}>
          {f && <Inicial inicial={f.inicial} cor={f.cor} tamanho={40} />}
          <T accessibilityRole="header" style={[ef.titulo, s.titulo]}>
            {dados ? `${dados.conversa.nome} em ${dados.frente.nome}` : "Trechos desta conversa"}
          </T>
        </View>
        {dados && (
          <T style={s.lide}>
            {finalizada
              ? `A Alice usa só estes trechos quando trabalha em ${dados.frente.nome}.`
              : `A Alice usa só estes trechos quando trabalha em ${dados.frente.nome}. Tire o que não tem a ver e ela para de usá-lo aqui.`}
          </T>
        )}
        {dados && dados.frentes.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.abas}>
            {dados.frentes.map((a) => (
              <Pilula
                key={a.id}
                rotulo={a.nome}
                contagem={a.trechos}
                escolhida={a.id === frente}
                aoEscolher={() => a.id !== frente && trocarFrente(a.id)}
              />
            ))}
          </ScrollView>
        )}
        {!dados && !semPc && <Carregando />}
        {semPc && (
          <>
            <Aviso
              tom="ruim"
              icone="alert"
              forte="Seu PC não respondeu."
              texto="Os trechos ficam no PC, e o celular só consegue mostrá-los quando a Alice está ligada nele. Nada foi mudado."
            />
            <Btn rotulo="Tentar de novo" tipo="secundario" icone="refresh" onPress={() => carregar(limite)} />
          </>
        )}
        {dados?.frente.status === "pausada" && (
          <Aviso
            tom="pausa"
            icone="pause"
            forte={`${dados.frente.nome} está pausada.`}
            texto="A Alice não trabalha nesta frente agora, mas os trechos continuam ligados e você ainda pode tirar algum."
          />
        )}
        {dados && finalizada && (
          <Aviso
            tom="final"
            icone="archive"
            forte={`${dados.frente.nome} foi finalizada.`}
            texto="Os trechos ficam aqui como estavam, para consulta. Para mudar, reative a frente."
          />
        )}
        {dados && (
          <View style={s.secaoTopo}>
            <T accessibilityRole="header" style={s.secaoTitulo}>
              {plural(dados.total, "trecho", "trechos")}
            </T>
            <Pressable accessibilityRole="link" onPress={() => abrirFrente(frente)} style={s.abrir}>
              <T style={s.abrirTexto}>Abrir a frente</T>
            </Pressable>
          </View>
        )}
        {dados && dados.total === 0 && (
          <View style={s.cartao}>
            <T accessibilityRole="header" style={s.vazioTitulo}>
              {`Nenhum trecho desta conversa está em ${dados.frente.nome}`}
            </T>
            <T style={s.vazioTexto}>
              {`Quando chegar uma mensagem de ${dados.conversa.nome} sobre ${dados.frente.nome}, a Alice pede em Aprovações para ligar o trecho. Nada entra na frente sem o seu sim.`}
            </T>
            <Btn
              rotulo="Abrir a frente"
              tipo="secundario"
              onPress={() => abrirFrente(frente)}
              style={{ alignSelf: "flex-start" }}
            />
          </View>
        )}
        {dados?.trechos.map((t, i, lista) => {
          const dia = diaDoTrecho(t.em);
          const novoDia = i === 0 || diaDoTrecho(lista[i - 1].em) !== dia;
          return (
            <View key={t.id} style={{ gap: 8 }}>
              {novoDia && (
                <T accessibilityRole="header" style={s.dia}>
                  {dia}
                </T>
              )}
              <Cartao
                t={t}
                nomeFrente={f?.nome ?? ""}
                podeTirar={!finalizada}
                ocupado={ocupado === t.id || !pcLigado}
                erro={erros[t.id]}
                aoTirar={() => tirar(t)}
              />
            </View>
          );
        })}
        {dados && dados.trechos.length < dados.total && (
          <Btn
            rotulo={`Mostrar mais ${plural(dados.total - dados.trechos.length, "trecho", "trechos")}`}
            tipo="secundario"
            onPress={mostrarMais}
          />
        )}
        {dados && <T style={s.nota}>{notaDoPrazo(dados.conversa.nome, dados.conversa.retencao_dias)}</T>}
      </ScrollView>
      {tirado && dados && (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.tirado}>
          <T style={s.tiradoTexto}>
            {tirado.erro ??
              `Trecho tirado de ${dados.frente.nome}. A Alice para de usá-lo nesta frente; a mensagem continua guardada.`}
          </T>
          <Pressable accessibilityRole="button" onPress={desfazer} style={s.desfazer}>
            <Desenho n="undo" t={18} c="#A9ADFF" e={2} />
            <T style={s.desfazerTexto}>Desfazer</T>
          </Pressable>
        </View>
      )}
    </Tela>
  );
}

function Cartao({
  t,
  nomeFrente,
  podeTirar,
  ocupado,
  erro,
  aoTirar,
}: {
  t: TrechoZap;
  nomeFrente: string;
  podeTirar: boolean;
  ocupado: boolean;
  erro?: string;
  aoTirar: () => void;
}) {
  const quem = t.de_mim ? "Você" : t.autor;
  return (
    <View style={s.cartao}>
      <View style={s.quem}>
        <View style={[s.av, t.de_mim && { backgroundColor: cor.tinta }]}>
          <T style={[s.avTexto, t.de_mim && { color: cor.branco }]}>{quem.charAt(0).toUpperCase()}</T>
        </View>
        <T style={s.nome}>{quem}</T>
        <T style={s.hora}>{hora(t.em)}</T>
      </View>
      <T style={s.texto}>{t.texto}</T>
      {erro ? (
        <T accessibilityRole="alert" style={s.erro}>
          {erro}
        </T>
      ) : null}
      {t.outras.length > 0 || podeTirar ? (
        <View style={s.rodape}>
          {t.outras.map((o) => (
            <View key={o.id} style={s.tambem}>
              <Desenho n="link" t={14} c={cor.tinta} e={2} />
              <T style={s.tambemTexto}>{`Também em ${o.nome}`}</T>
            </View>
          ))}
          {podeTirar ? (
            <Btn
              rotulo="Tirar desta frente"
              tipo="secundario"
              icone="minus"
              disabled={ocupado}
              accessibilityLabel={`Tirar de ${nomeFrente} o trecho de ${quem} das ${hora(t.em)}`}
              onPress={aoTirar}
              style={s.tirar}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const TONS = {
  ruim: { fundo: "#FCE8E6", borda: "#F0A39C", letra: "#7A1A14" },
  pausa: { fundo: "#FDF3DC", borda: "#F2B544", letra: "#5C3A00" },
  final: { fundo: "#E6E7FB", borda: "#A9ADFF", letra: cor.tinta },
} as const;

function Aviso({
  tom,
  icone,
  forte,
  texto,
}: {
  tom: keyof typeof TONS;
  icone: "alert" | "pause" | "archive";
  forte: string;
  texto: string;
}) {
  const c = TONS[tom];
  return (
    <View
      accessibilityRole={tom === "ruim" ? "alert" : undefined}
      style={[s.aviso, { backgroundColor: c.fundo, borderColor: c.borda }]}
    >
      <Desenho n={icone} t={20} c={c.letra} e={2} />
      <T style={[s.avisoTexto, { color: c.letra }]}>
        <T style={{ fontFamily: fonte.sansForte, color: c.letra }}>{forte}</T> {texto}
      </T>
    </View>
  );
}

function Carregando() {
  return (
    <View accessibilityState={{ busy: true }} style={{ gap: 8 }}>
      {["92%", "80%", "86%"].map((w) => (
        <View key={w} style={s.cartao}>
          <View style={s.quem}>
            <View style={[s.av, { backgroundColor: cor.linhaSuave }]} />
            <View style={[s.esq, { width: 90 }]} />
          </View>
          <View style={[s.esq, { width: w as `${number}%` }]} />
          <View style={[s.esq, { width: "50%" }]} />
        </View>
      ))}
      <T style={s.buscando}>Buscando os trechos no PC…</T>
    </View>
  );
}

const s = StyleSheet.create({
  conteudo: { paddingHorizontal: 16, paddingBottom: 96, gap: 10 },
  cab: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 4 },
  titulo: { flex: 1, fontSize: 27, lineHeight: 31 },
  lide: { marginHorizontal: 4, fontSize: 15, lineHeight: 23, color: cor.apoio },
  abas: { gap: 8, paddingHorizontal: 4, paddingVertical: 2 },
  secaoTopo: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 6,
    marginHorizontal: 4,
  },
  secaoTitulo: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  abrir: { minHeight: 44, justifyContent: "center" },
  abrirTexto: { fontSize: 14, color: cor.ultramar, fontFamily: fonte.sansMedia, textDecorationLine: "underline" },
  dia: { marginTop: 8, marginHorizontal: 4, fontSize: 13, fontFamily: fonte.sansForte, color: cor.nevoa },
  cartao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
  },
  quem: { flexDirection: "row", alignItems: "center", gap: 10 },
  av: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#E6E7FB",
    alignItems: "center",
    justifyContent: "center",
  },
  avTexto: { fontSize: 14, fontFamily: fonte.sansForte, color: "#2A2EB0" },
  nome: { fontSize: 15, fontFamily: fonte.sansForte },
  hora: { fontSize: 13, color: cor.nevoa },
  texto: { fontFamily: fonte.serif, fontSize: 17, lineHeight: 25 },
  erro: { fontSize: 14, lineHeight: 20, color: cor.apagar },
  rodape: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  tambem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: cor.linhaSuave,
    borderRadius: 6,
    paddingVertical: 2,
    paddingHorizontal: 9,
  },
  tambemTexto: { fontSize: 13, fontFamily: fonte.sansForte },
  tirar: { marginLeft: "auto", paddingHorizontal: 14 },
  vazioTitulo: { fontSize: 16, fontFamily: fonte.sansForte },
  vazioTexto: { fontSize: 15, lineHeight: 23, color: cor.apoio },
  nota: { marginTop: 6, marginHorizontal: 4, fontSize: 13, lineHeight: 19, color: cor.nevoa },
  aviso: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  avisoTexto: { flex: 1, fontSize: 15, lineHeight: 22 },
  esq: { height: 14, borderRadius: 6, backgroundColor: cor.linhaSuave },
  buscando: { marginHorizontal: 4, fontSize: 14, color: cor.nevoa },
  tirado: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: cor.tinta,
    borderRadius: 12,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 8,
  },
  tiradoTexto: { flex: 1, color: cor.branco, fontSize: 14, lineHeight: 20 },
  desfazer: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 12 },
  desfazerTexto: { color: "#A9ADFF", fontSize: 15, fontFamily: fonte.sansForte },
});
