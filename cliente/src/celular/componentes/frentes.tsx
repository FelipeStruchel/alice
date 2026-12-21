import { Pressable, type StyleProp, StyleSheet, type TextStyle, View, type ViewStyle } from "react-native";
import { pedacos } from "../../nucleo/marcado";
import type { CorFrente, StatusDemanda, StatusFrente } from "../../nucleo/tipos";
import { cor, corDeFrente, fonte, tom } from "../tema";
import { T } from "./base";
import { Certo, Voltar } from "./icones";

/** Quadrado com a inicial da frente, na cor dela (cinza quando pausada ou finalizada). */
export function Inicial({
  inicial,
  cor: c,
  status = "ativa",
  tamanho = 36,
}: {
  inicial: string;
  cor: CorFrente;
  status?: StatusFrente;
  tamanho?: number;
}) {
  const par = status === "ativa" ? corDeFrente[c] : corDeFrente.cinza;
  const raio = tamanho === 44 ? 12 : tamanho === 28 ? 7 : tamanho <= 20 ? 5 : 10;
  return (
    <View
      aria-hidden
      style={{
        width: tamanho,
        height: tamanho,
        borderRadius: raio,
        backgroundColor: par.fundo,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <T style={{ color: par.letra, fontFamily: fonte.serif, fontSize: tamanho / 2, lineHeight: tamanho / 2 + 2 }}>
        {inicial}
      </T>
    </View>
  );
}

/** Etiqueta pequena dos cartões ("1 relatório novo", "3 esperam você"). */
export function Etiqueta({ texto, fundo, letra }: { texto: string; fundo: string; letra: string }) {
  return (
    <View style={[estilos.etiqueta, { backgroundColor: fundo }]}>
      <T style={[estilos.etiquetaTexto, { color: letra }]}>{texto}</T>
    </View>
  );
}

export const ETIQUETA = {
  nova: { fundo: cor.marca, letra: tom.marrom },
  espera: { fundo: tom.creme, letra: tom.ambar },
  neutra: { fundo: cor.linhaSuave, letra: cor.apoio },
};

const SITUACAO: Record<StatusFrente, { texto: string; fundo: string; letra: string }> = {
  ativa: { texto: "Ativa", fundo: tom.verdeClaro, letra: cor.verde },
  pausada: { texto: "Pausada", fundo: tom.creme, letra: tom.ambar },
  finalizada: { texto: "Finalizada", fundo: cor.linhaSuave, letra: cor.tinta },
};

/** Selo da situação da frente ("Ativa", "Pausada", "Finalizada"). */
export function SeloSituacao({ status }: { status: StatusFrente }) {
  const s = SITUACAO[status];
  return (
    <View style={[estilos.selo, { backgroundColor: s.fundo }]}>
      <T style={[estilos.seloTexto, { color: s.letra }]}>{s.texto}</T>
    </View>
  );
}

const DEMANDA: Record<StatusDemanda, { texto: string; letra: string; ponto: string }> = {
  proposta: { texto: "Proposta", letra: tom.ambar, ponto: tom.pontoProposta },
  pergunta: { texto: "Pergunta", letra: tom.ambar, ponto: tom.pontoProposta },
  em_andamento: { texto: "Em andamento", letra: cor.ultramar, ponto: tom.pontoAndamento },
  na_fila: { texto: "Na fila", letra: cor.nevoa, ponto: cor.linhaForte },
  concluida: { texto: "Concluída", letra: cor.verde, ponto: tom.pontoConcluida },
  parada: { texto: "Parada", letra: cor.nevoa, ponto: cor.linhaForte },
  recusada: { texto: "Recusada", letra: cor.nevoa, ponto: cor.linhaForte },
};

/** Ponto colorido com o nome do estado da demanda ("Proposta", "Em andamento", "Concluída"). */
export function EstadoDemanda({ status }: { status: StatusDemanda }) {
  const s = DEMANDA[status];
  return (
    <View style={estilos.estado}>
      <View style={[estilos.anel, { backgroundColor: `${s.letra}33` }]}>
        <View style={[estilos.ponto, { backgroundColor: s.ponto }]} />
      </View>
      <T style={[estilos.estadoTexto, { color: s.letra }]}>{s.texto}</T>
    </View>
  );
}

/** Texto com o que veio da memória marcado em amarelo, no estilo que a tela pedir. */
export function Marcado({ texto, style }: { texto: string; style?: StyleProp<TextStyle> }) {
  return (
    <T style={style}>
      {pedacos(texto).map((p, i) =>
        p.marcado ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <T key={i} style={[style, estilos.mem]}>
            {p.texto}
          </T>
        ) : (
          p.texto
        ),
      )}
    </T>
  );
}

export const semMarcas = (t: string) =>
  t
    .replace(/\[\[|\]\]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** "< Frentes": o voltar azul do topo das telas. */
export function VoltarPara({ rotulo, voltar }: { rotulo: string; voltar: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Voltar para ${rotulo}`}
      onPress={voltar}
      style={estilos.voltar}
    >
      <Voltar tamanho={22} cor={cor.ultramar} espessura={2} />
      <T style={estilos.voltarTexto}>{rotulo}</T>
    </Pressable>
  );
}

/** Cartão branco com título pequeno ("Demandas · 3") e, à direita, um link opcional. */
export function Secao({
  titulo,
  link,
  children,
  style,
  topo,
}: {
  titulo: string;
  link?: { rotulo: string; onPress: () => void };
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  topo?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[estilos.secao, style]}>
      <View style={[estilos.secaoTopo, topo]}>
        <T accessibilityRole="header" style={estilos.secaoTitulo}>
          {titulo}
        </T>
        {link ? (
          <Pressable accessibilityRole="link" onPress={link.onPress} hitSlop={10}>
            <T style={estilos.secaoLink}>{link.rotulo}</T>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Caixa de marcar de 22 px, azul quando marcada (como o checkbox do design). */
export function Caixa({ marcada }: { marcada: boolean }) {
  return (
    <View style={[estilos.caixa, marcada && estilos.caixaMarcada]}>
      {marcada ? <Certo tamanho={16} cor={cor.branco} espessura={2.4} /> : null}
    </View>
  );
}

/** Botão em pílula (filtro e prazo): escuro quando escolhido. */
export function Pilula({
  rotulo,
  escolhida,
  aoEscolher,
  contagem,
  altura = 36,
}: {
  rotulo: string;
  escolhida: boolean;
  aoEscolher: () => void;
  contagem?: number;
  altura?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: escolhida }}
      onPress={aoEscolher}
      style={[estilos.pilula, { minHeight: altura }, escolhida && estilos.pilulaEscolhida]}
    >
      <T style={[estilos.pilulaTexto, escolhida && { color: cor.branco }]}>{rotulo}</T>
      {contagem !== undefined ? (
        <T style={[estilos.pilulaContagem, escolhida && { color: cor.branco }]}>{String(contagem)}</T>
      ) : null}
    </Pressable>
  );
}

const fmtHora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const fmtDia = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });

/** "hoje 10:40", "ontem 19:00" ou "15/12 18:00". */
export function quando(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const hoje = new Date(agora);
  hoje.setHours(0, 0, 0, 0);
  const dia = new Date(d);
  dia.setHours(0, 0, 0, 0);
  const n = Math.round((hoje.getTime() - dia.getTime()) / 86400000);
  const h = fmtHora.format(d);
  return n === 0 ? `hoje ${h}` : n === 1 ? `ontem ${h}` : `${fmtDia.format(d)} ${h}`;
}

/** "16/12" */
export const ddmm = (iso: string) => fmtDia.format(new Date(iso));

export const estilos = StyleSheet.create({
  etiqueta: { borderRadius: 6, paddingVertical: 2, paddingHorizontal: 8 },
  etiquetaTexto: { fontSize: 12, fontFamily: fonte.sansForte },
  selo: { borderRadius: 6, paddingVertical: 2, paddingHorizontal: 9 },
  seloTexto: { fontSize: 13, fontFamily: fonte.sansForte },
  estado: { flexDirection: "row", alignItems: "center", gap: 8 },
  anel: { width: 14, height: 14, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  ponto: { width: 10, height: 10, borderRadius: 5 },
  estadoTexto: { fontSize: 14, fontFamily: fonte.sansForte },
  mem: { backgroundColor: cor.marca, borderRadius: 3 },
  voltar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 44,
    marginLeft: -6,
    alignSelf: "flex-start",
  },
  voltarTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia },
  secao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  secaoTopo: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 6,
  },
  secaoTitulo: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  secaoLink: { fontSize: 13, color: cor.ultramar, fontFamily: fonte.sansMedia, textDecorationLine: "underline" },
  linhaLista: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: cor.linhaSuave },
  caixa: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: cor.linhaForte,
    backgroundColor: cor.branco,
    alignItems: "center",
    justifyContent: "center",
  },
  caixaMarcada: { backgroundColor: cor.ultramar, borderColor: cor.ultramar },
  pilula: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 18,
    paddingHorizontal: 14,
  },
  pilulaEscolhida: { backgroundColor: cor.tinta, borderColor: cor.tinta },
  pilulaTexto: { fontSize: 14, fontFamily: fonte.sansForte },
  pilulaContagem: { fontSize: 14, fontFamily: fonte.sans, opacity: 0.8 },
  titulo: { fontFamily: fonte.serif, fontSize: 30, lineHeight: 34.5, letterSpacing: -0.3 },
  lide: { fontSize: 13, lineHeight: 19, color: cor.nevoa },
});
