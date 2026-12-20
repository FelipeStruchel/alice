/** Celular: o WhatsApp (estado, números do dia, pausar e desvincular), vincular com código e as conversas. */
import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  type ConversaZap,
  diaMes,
  negritos,
  nomesDasFrentes,
  quando,
  type ResumoWhatsApp,
  segundosAte,
} from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn, Desenho, e, Ficha, Voltar } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Inicial } from "../componentes/frentes";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

function useApiPareada() {
  const c = useConexao();
  if (c.fase !== "pareado") throw new Error("sem pareamento");
  return c;
}

export function WhatsApp({ voltar, abrirConversas }: { voltar: () => void; abrirConversas: () => void }) {
  const { api, estado, canal } = useApiPareada();
  const baixo = useSafeAreaInsets().bottom;
  const [r, setR] = useState<ResumoWhatsApp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const carregar = useCallback(async () => {
    try {
      setR(await api.whatsapp());
      setErro(null);
    } catch (err) {
      setErro((err as Error).message);
    }
  }, [api]);
  useEffect(() => {
    if (!pcLigado) return;
    carregar();
    const t = setInterval(carregar, 10000);
    return () => clearInterval(t);
  }, [pcLigado, carregar]);

  const fazer = async (acao: () => Promise<ResumoWhatsApp>) => {
    try {
      setR(await acao());
      setErro(null);
    } catch (err) {
      setErro((err as Error).message);
    }
  };

  if (r?.configurado && (r.conexao === "vincular" || r.conexao === "desvinculado"))
    return <Vincular r={r} voltar={voltar} atualizar={setR} />;

  const hoje = r?.hoje ?? { recebidas: 0, guardadas: 0, descartadas: 0, enviadas: 0 };
  const esperando = r?.esperando ?? [];
  const [tom, titulo, texto] = (() => {
    if (!r) return [cor.linhaForte, "WhatsApp", ""] as const;
    if (!r.configurado)
      return [
        cor.linhaForte,
        "Não ligado neste PC",
        "Falta ligar o worker do WhatsApp à Alice no computador.",
      ] as const;
    if (r.conexao === "parado")
      return [
        "#D93B30",
        "O WhatsApp parou",
        `O processo que mantém a conexão parou${r.desde ? ` ${quando(r.desde)}` : ""}.${r.motivo ? ` Motivo: ${r.motivo}.` : ""}`,
      ] as const;
    return [
      r.pausado ? "#E0A21B" : "#2FA868",
      r.pausado ? "Leitura pausada" : "Conectado",
      `Seu número${r.numero_final ? ` terminado em ${r.numero_final}` : ""}${r.aparelho ? `, como “${r.aparelho}”` : ""}${
        r.desde ? `, desde ${diaMes(r.desde)}` : ""
      }.`,
    ] as const;
  })();

  return (
    <Tela>
      <ScrollView contentContainerStyle={[s.miolo, { paddingBottom: Math.max(baixo, 16) }]}>
        <Voltar rotulo="Mais" aoTocar={voltar} />
        <T accessibilityRole="header" style={[e.titulo, { marginTop: -8 }]}>
          WhatsApp
        </T>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {erro && <T style={e.lide}>{`Não deu certo: ${erro}`}</T>}
        <View style={[e.cartao, s.estado]}>
          <View style={[s.ponto, { backgroundColor: tom, shadowColor: tom }]} />
          <View style={{ flex: 1 }}>
            <T style={s.estadoTitulo}>{titulo}</T>
            {!!texto && <T style={s.estadoTexto}>{texto}</T>}
          </View>
        </View>
        {r?.configurado && r.conexao === "conectado" && (
          <>
            <View style={s.grupo}>
              <Linha
                rotulo="Recebidas hoje"
                valor={String(hoje.recebidas)}
                sub={`${hoje.guardadas} guardadas, ${hoje.descartadas} descartadas`}
              />
              <Linha
                rotulo="Enviadas hoje"
                valor={String(hoje.enviadas)}
                sub={hoje.enviadas ? "Todas com a sua aprovação" : undefined}
              />
              <Linha
                rotulo="Esperando para sair"
                valor={String(esperando.length)}
                sub={esperando.length ? `Para ${nomesDasFrentes(esperando.map((x) => x.destino))}` : undefined}
                ultima
              />
            </View>
            <View style={s.grupo}>
              <Linha
                rotulo="Conversas ligadas"
                valor={`${r.ligadas} de ${r.conversas}`}
                sub="Só estas vão para a memória"
                aoTocar={abrirConversas}
                ultima
              />
            </View>
            <View style={{ gap: 4 }}>
              <Btn
                rotulo={r.pausado ? "Retomar a leitura" : "Pausar a leitura"}
                tipo="secundario"
                icone={r.pausado ? "play" : "pause"}
                onPress={() => fazer(() => api.pausarWhatsapp(!r.pausado))}
              />
              <Btn
                rotulo="Desvincular"
                tipo="texto-perigo"
                onPress={() =>
                  Alert.alert(
                    "Desvincular o WhatsApp?",
                    "A Alice para de ler e de enviar. Para voltar, é preciso vincular de novo.",
                    [
                      { text: "Manter", style: "cancel" },
                      { text: "Desvincular", style: "destructive", onPress: () => fazer(api.desvincularWhatsapp) },
                    ],
                  )
                }
              />
            </View>
          </>
        )}
        {r?.configurado && r.conexao === "parado" && (
          <>
            {esperando.length > 0 && (
              <T style={[e.lide, { color: "#7A1A14" }]}>
                {`${plural(esperando.length, "envio aprovado está parado", "envios aprovados estão parados")}: para ${nomesDasFrentes(
                  esperando.map((x) => x.destino),
                )}.`}
              </T>
            )}
            <Btn rotulo="Tentar religar agora" icone="refresh" onPress={() => fazer(api.religarWhatsapp)} />
          </>
        )}
      </ScrollView>
    </Tela>
  );
}

function Linha({
  rotulo,
  valor,
  sub,
  aoTocar,
  ultima,
}: {
  rotulo: string;
  valor: string;
  sub?: string;
  aoTocar?: () => void;
  ultima?: boolean;
}) {
  const conteudo = (
    <>
      <View style={{ flex: 1 }}>
        <T style={s.linhaRotulo}>{rotulo}</T>
        {sub && <T style={e.pequeno}>{sub}</T>}
      </View>
      <T style={s.linhaValor}>{valor}</T>
      {aoTocar && <Desenho n="chev" t={18} c={cor.tinta} />}
    </>
  );
  const estilo = [s.linha, !ultima && s.divisa];
  return aoTocar ? (
    <Pressable accessibilityRole="button" onPress={aoTocar} style={estilo}>
      {conteudo}
    </Pressable>
  ) : (
    <View style={estilo}>{conteudo}</View>
  );
}

function Vincular({
  r,
  voltar,
  atualizar,
}: {
  r: ResumoWhatsApp;
  voltar: () => void;
  atualizar: (r: ResumoWhatsApp) => void;
}) {
  const { api } = useApiPareada();
  const baixo = useSafeAreaInsets().bottom;
  const [agora, setAgora] = useState(Date.now());
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const v = r.vinculo?.modo === "codigo" ? r.vinculo : null;
  const restam = segundosAte(v?.expira_em, agora);

  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // Daqui não dá para ler o QR na própria tela: o celular pede o código de 8 letras e pede outro quando vence.
  useEffect(() => {
    if (!v || restam === 0) api.vincularWhatsapp("codigo").then(atualizar, (err) => setErro((err as Error).message));
  }, [api, v, restam, atualizar]);

  const minutos = Math.max(1, Math.ceil(restam / 60));
  const esperando = r.esperando ?? [];
  return (
    <Tela>
      <ScrollView contentContainerStyle={[s.miolo, { paddingHorizontal: 20, paddingBottom: Math.max(baixo, 16) }]}>
        <Voltar rotulo="WhatsApp" aoTocar={voltar} />
        <View style={[e.cartao, s.alerta]}>
          <View style={[s.ponto, { backgroundColor: "#E0A21B", marginTop: 6, shadowOpacity: 0 }]} />
          <View style={{ flex: 1 }}>
            <T accessibilityRole="header" style={s.estadoTitulo}>
              {r.conexao === "vincular" ? "Precisa vincular de novo" : "Não vinculado"}
            </T>
            <T style={[s.estadoTexto, { color: "#5C3A00" }]}>
              {r.conexao === "vincular"
                ? `O WhatsApp desconectou a Alice${r.desde ? ` ${quando(r.desde).replace(/^(hoje|ontem) /, "$1 às ")}` : ""}.${
                    esperando.length
                      ? ` ${plural(esperando.length, "envio aprovado está", "envios aprovados estão")} esperando.`
                      : ""
                  }`
                : "A Alice não lê nem envia nada pelo WhatsApp até você vincular."}
            </T>
          </View>
        </View>
        <T style={[e.lide, { fontSize: 15, lineHeight: 23 }]}>
          Daqui não dá para ler o QR na própria tela, então use este código no WhatsApp deste celular.
        </T>
        {erro && <T style={[e.pequeno, { color: cor.apagar }]}>{erro}</T>}
        <TextInput
          editable={false}
          value={v?.codigo ?? "…"}
          accessibilityLabel="Código para vincular"
          style={s.codigo}
          selectTextOnFocus
        />
        <T style={[e.pequeno, { textAlign: "center", marginTop: -4 }]}>
          {v ? `Vale por ${minutos} ${minutos === 1 ? "minuto" : "minutos"}` : "Pedindo o código ao PC"}
        </T>
        <View style={{ gap: 4 }}>
          <Passo n={1} texto="No WhatsApp, abra **Aparelhos conectados** e toque em **Conectar um aparelho**." />
          <Passo n={2} texto="Toque em **Conectar com número de telefone**." />
          <Passo n={3} texto="Digite o código acima." />
        </View>
        <View style={{ marginTop: "auto", gap: 4 }}>
          <Btn
            rotulo={copiado ? "Código copiado" : "Copiar o código"}
            disabled={!v?.codigo}
            onPress={async () => {
              if (!v?.codigo) return;
              await Clipboard.setStringAsync(v.codigo.replace("-", ""));
              setCopiado(true);
            }}
          />
          <Btn
            rotulo="Prefiro ler o QR no PC"
            tipo="texto"
            onPress={() =>
              Alert.alert(
                "Ler o QR no PC",
                "No computador, abra a Alice e vá em Conectores. O QR aparece na tela do WhatsApp.",
              )
            }
          />
        </View>
      </ScrollView>
    </Tela>
  );
}

function Passo({ n, texto }: { n: number; texto: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <T style={{ fontSize: 15, lineHeight: 25 }}>{`${n}.`}</T>
      <T style={{ flex: 1, fontSize: 15, lineHeight: 25 }}>
        {negritos(texto).map((x, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços fixos de um texto
          <T key={i} style={x.forte ? { fontFamily: fonte.sansForte } : undefined}>
            {x.texto}
          </T>
        ))}
      </T>
    </View>
  );
}

// --- conversas -------------------------------------------------------------------------------

type Filtro = "todas" | "ligadas" | "desligadas" | "grupos";
const CORES = ["#E6E7FB", "#E3F4EA", "#FDF3DC", "#ECEDF6", "#F4E6F7", "#E6F1FB", "#FCE8E6"];
const corDoAvatar = (id: string) => {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CORES[h % 7];
};

export function ConversasZap({
  voltar,
  abrirTrechos,
}: {
  voltar: () => void;
  /** "Ver trechos": as frentes de cada conversa ligada abrem os trechos dela em cada uma. */
  abrirTrechos: (conversa: string, frente: string) => void;
}) {
  const { api, estado } = useApiPareada();
  const [lista, setLista] = useState<ConversaZap[] | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [erro, setErro] = useState<string | null>(null);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  useEffect(() => {
    if (!pcLigado) return;
    api.conversasZap().then(setLista, (err) => setErro((err as Error).message));
  }, [api, pcLigado]);

  const todas = lista ?? [];
  const ligadas = todas.filter((c) => c.memoria).length;
  const fichas: [Filtro, string, number][] = [
    ["todas", "Todas", todas.length],
    ["ligadas", "Ligadas", ligadas],
    ["desligadas", "Desligadas", todas.length - ligadas],
    ["grupos", "Grupos", todas.filter((c) => c.grupo).length],
  ];
  const linhas = todas.filter(
    (c) =>
      filtro === "todas" ||
      (filtro === "ligadas" && c.memoria) ||
      (filtro === "desligadas" && !c.memoria) ||
      (filtro === "grupos" && c.grupo),
  );

  const mudar = async (c: ConversaZap) => {
    try {
      const nova = await api.configurarConversa(c.id, { memoria: !c.memoria });
      setLista((l) => (l ? l.map((x) => (x.id === nova.id ? nova : x)) : l));
    } catch (err) {
      setErro((err as Error).message);
    }
  };

  return (
    <Tela>
      <View style={{ flex: 1, paddingHorizontal: 16 }}>
        <Voltar rotulo="WhatsApp" aoTocar={voltar} />
        <T accessibilityRole="header" style={e.titulo}>
          Conversas do WhatsApp
        </T>
        <T style={[e.lide, { marginTop: 6, marginHorizontal: 4 }]}>
          Só as conversas ligadas vão para a memória da Alice. Toque numa frente para ver quais trechos da conversa
          entram nela.
        </T>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0, marginTop: 12 }}
          contentContainerStyle={{ gap: 8, paddingHorizontal: 4 }}
        >
          {fichas.map(([f, rotulo, n]) => (
            <Ficha key={f} rotulo={rotulo} n={n} ativa={f === filtro} aoTocar={() => setFiltro(f)} />
          ))}
        </ScrollView>
        {erro && <T style={[e.lide, { marginTop: 8 }]}>{`Não deu certo: ${erro}`}</T>}
        <ScrollView
          style={{ flex: 1, marginTop: 10 }}
          contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: 24 }}
        >
          {lista && !todas.length && (
            <T style={e.lide}>Nenhuma conversa ainda. Elas aparecem aqui quando chega a primeira mensagem.</T>
          )}
          {linhas.map((c) => (
            <View key={c.id} style={s.conv}>
              <View style={[s.avatar, { backgroundColor: corDoAvatar(c.id) }]}>
                <T style={s.avatarTexto}>{c.nome.charAt(0).toUpperCase()}</T>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                  <T style={s.convNome}>{c.nome}</T>
                  {c.nova && (
                    <View style={s.nova}>
                      <T style={s.novaTexto}>Nova</T>
                    </View>
                  )}
                </View>
                <T style={e.pequeno}>
                  {`${c.grupo ? `Grupo · ${c.participantes} pessoas` : "Conversa"}${c.ultima_em ? ` · última ${quando(c.ultima_em)}` : ""}`}
                </T>
                <T style={[e.pequeno, c.memoria && { color: "#1E7B4B" }]}>
                  {c.memoria
                    ? `Ligada · ${plural(c.guardadas, "mensagem", "mensagens")}${c.frentes.length ? "" : " · nenhuma frente ainda"}`
                    : "Desligada · nada vai para a memória"}
                </T>
                {c.memoria && c.frentes.length > 0 && (
                  <View style={s.frentes}>
                    {c.frentes.map((f) => (
                      <Pressable
                        key={f.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Ver os trechos de ${c.nome} em ${f.nome}: ${plural(f.trechos, "trecho", "trechos")}`}
                        onPress={() => abrirTrechos(c.id, f.id)}
                        style={({ pressed }) => [s.frente, pressed && { opacity: 0.85 }]}
                      >
                        <Inicial
                          inicial={f.inicial ?? f.nome.charAt(0).toUpperCase()}
                          cor={f.cor ?? "indigo"}
                          status={f.status}
                          tamanho={20}
                        />
                        <T style={s.frenteNome}>{f.nome}</T>
                        <T style={s.frenteN}>{String(f.trechos)}</T>
                        <Desenho n="chev" t={14} c={cor.tinta} e={2} />
                      </Pressable>
                    ))}
                  </View>
                )}
                {c.grande && (
                  <View style={{ marginTop: 6, flexDirection: "row", gap: 6 }}>
                    <Desenho n="alert" t={16} c="#8A5200" e={2} />
                    <T style={[e.pequeno, { flex: 1, color: "#8A5200" }]}>
                      Grupo grande, com gente que você mal conhece. Melhor deixar desligado.
                    </T>
                  </View>
                )}
              </View>
              <Switch
                accessibilityLabel={`Guardar a conversa ${c.nome} na memória`}
                value={c.memoria}
                onValueChange={() => mudar(c)}
                trackColor={{ true: cor.ultramar, false: cor.linhaForte }}
                thumbColor={cor.branco}
              />
            </View>
          ))}
        </ScrollView>
      </View>
    </Tela>
  );
}

const s = StyleSheet.create({
  miolo: { paddingTop: 4, paddingHorizontal: 16, gap: 14, flexGrow: 1 },
  estado: { flexDirection: "row", alignItems: "center", gap: 14 },
  alerta: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    backgroundColor: "#FDF3DC",
    borderColor: "#F2B544",
  },
  ponto: {
    width: 12,
    height: 12,
    borderRadius: 6,
    shadowOpacity: 0.2,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 0 },
  },
  estadoTitulo: { fontSize: 18, fontFamily: fonte.sansForte },
  estadoTexto: { marginTop: 2, fontSize: 14, lineHeight: 20, color: cor.apoio },
  grupo: { backgroundColor: cor.branco, borderWidth: 1, borderColor: cor.linha, borderRadius: 14, overflow: "hidden" },
  linha: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    minHeight: 44,
  },
  divisa: { borderBottomWidth: 1, borderBottomColor: cor.linhaSuave },
  linhaRotulo: { fontSize: 15, fontFamily: fonte.sansMedia },
  linhaValor: { fontSize: 15, fontFamily: fonte.sansForte, fontVariant: ["tabular-nums"] },
  codigo: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 16,
    paddingVertical: 20,
    paddingHorizontal: 12,
    textAlign: "center",
    fontSize: 38,
    fontFamily: fonte.sansForte,
    letterSpacing: 3,
    color: cor.tinta,
  },
  conv: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: cor.linhaSuave,
  },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  avatarTexto: { fontSize: 15, fontFamily: fonte.sansForte },
  convNome: { fontSize: 15, fontFamily: fonte.sansForte },
  nova: { backgroundColor: "#E6E7FB", borderRadius: 6, paddingHorizontal: 7 },
  novaTexto: { color: "#2A2EB0", fontSize: 12, lineHeight: 20, fontFamily: fonte.sansForte },
  frentes: { marginTop: 6, flexDirection: "row", flexWrap: "wrap", gap: 6 },
  frente: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingHorizontal: 10,
    minHeight: 36,
  },
  frenteNome: { fontSize: 14, fontFamily: fonte.sansForte },
  frenteN: { fontSize: 14, color: cor.nevoa },
});
