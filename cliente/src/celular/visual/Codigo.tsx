/** A caixinha de código no celular: copiar, abrir na tela toda, compartilhar e quebrar linhas. Ela nunca roda nada. */
import { memo, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  type Bloco,
  CORES_DO_CODIGO,
  colorir,
  linhasDe,
  nomeDaLinguagem,
  nomeParaSalvar,
  type PedacoDeCodigo,
  porLinha,
} from "../../nucleo";
import { arquivoDeTexto, compartilhar, copiarTexto } from "../arquivos/aparelho";
import { Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { MONO, useMensagem } from "./contexto";
import { type Item, MenuNoLugar, useMenuNoLugar } from "./Menus";
import { Some } from "./Some";
import { BotaoDoPe, Visor } from "./Visor";

export const LINHAS_A_MOSTRA = 12;
/** vale para as próximas caixinhas também, até fechar a Alice */
let quebrarSempre = false;

const Pedacos = ({ ps }: { ps: PedacoDeCodigo[] }) =>
  ps.map((p, i) =>
    p.t ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do código
      <Text key={i} style={{ color: CORES_DO_CODIGO[p.t] }}>
        {p.v}
      </Text>
    ) : (
      p.v
    ),
  );

/** O código com as cores. */
export const Codigo = memo(function Codigo({
  codigo,
  lang,
  t = 13,
  solto,
}: {
  codigo: string;
  lang: string;
  t?: number;
  /** numa linha só cada, sem quebrar */
  solto?: boolean;
}) {
  const ps = useMemo(() => colorir(codigo, lang), [codigo, lang]);
  return (
    <Text style={[s.codigo, { fontSize: t, lineHeight: Math.round(t * 1.65) }]} numberOfLines={solto ? undefined : 0}>
      <Pedacos ps={ps} />
    </Text>
  );
});

/** Com os números das linhas, que ficam certos mesmo quando a linha quebra. */
export const CodigoNumerado = memo(function CodigoNumerado({ codigo, lang }: { codigo: string; lang: string }) {
  const linhas = useMemo(() => porLinha(colorir(codigo, lang)), [codigo, lang]);
  const casas = String(linhas.length).length;
  return (
    <View>
      {linhas.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do arquivo
        <View key={i} style={{ flexDirection: "row", gap: 16 }}>
          <Text
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={[s.codigo, s.numero, { width: Math.max(2, casas) * 9 }]}
          >
            {i + 1}
          </Text>
          <Text style={[s.codigo, s.linhaNumerada]}>
            <Pedacos ps={l} />
          </Text>
        </View>
      ))}
    </View>
  );
});

export function CaixaDeCodigo({
  b,
  vivo,
  soCopiar,
}: {
  b: Extract<Bloco, { t: "codigo" }>;
  vivo?: boolean;
  /** o código que ele mesmo mandou */
  soCopiar?: boolean;
}) {
  const { parada } = useMensagem();
  const [quebra, setQuebra] = useState(quebrarSempre);
  const [aberta, setAberta] = useState(false);
  const [copiou, setCopiou] = useState<"" | "sim" | "nao">("");
  const [toda, setToda] = useState(false);
  const [largo, setLargo] = useState({ caixa: 0, dentro: 0, x: 0 });
  const menu = useMenuNoLugar();
  const linhas = b.codigo.split("\n");
  const comprida = !vivo && linhas.length > LINHAS_A_MOSTRA && !aberta;
  const nome = b.nome || nomeDaLinguagem(b.lang);
  const incompleta = parada && !b.fechado;
  const semRolar = quebra || !nome;
  const levar = () =>
    copiarTexto(b.codigo).then(
      () => {
        setCopiou("sim");
        setTimeout(() => setCopiou(""), 2000);
      },
      () => setCopiou("nao"),
    );
  const mandar = async () => {
    const arq = nomeParaSalvar(b.nome, b.lang);
    await compartilhar(await arquivoDeTexto(arq, `${b.codigo}\n`), "text/plain", arq).catch(() => {});
  };
  const itens: Item[] = [
    { icone: "tela", rotulo: "Abrir na tela toda", fazer: () => setToda(true) },
    { icone: "compartilhar", rotulo: "Compartilhar como arquivo", fazer: mandar },
    {
      icone: "codigo",
      rotulo: quebra ? "Voltar a uma linha" : "Quebrar linhas",
      fazer: () => {
        quebrarSempre = !quebra;
        setQuebra(!quebra);
      },
    },
  ];
  const codigo = (
    <Codigo codigo={comprida ? linhas.slice(0, LINHAS_A_MOSTRA).join("\n") : b.codigo} lang={b.lang} solto />
  );
  const passa = largo.dentro > largo.caixa + 1;
  const fim = largo.x + largo.caixa >= largo.dentro - 2;
  return (
    <View accessibilityLabel={nome ? `Código: ${nome}` : "Código"} style={s.caixa}>
      <View style={s.alto}>
        <T style={s.nome}>{nome}</T>
        {!vivo && (
          <Pressable accessibilityRole="button" onPress={levar} style={s.bt}>
            <Desenho
              n={copiou === "sim" ? "check" : "copiar"}
              t={16}
              c={copiou === "sim" ? "#A5EBC2" : cor.branco}
              e={2}
            />
            <T accessibilityLiveRegion="polite" style={[s.btTexto, copiou === "sim" && { color: "#A5EBC2" }]}>
              {copiou === "sim" ? "Copiado" : "Copiar"}
            </T>
          </Pressable>
        )}
        {!vivo && !soCopiar && !!nome && !incompleta && (
          <Pressable
            ref={menu.quem}
            accessibilityRole="button"
            accessibilityLabel="Mais ações do código"
            onPress={menu.abrir}
            style={[s.bt, { width: 40, justifyContent: "center" }]}
          >
            <Desenho n="mais" t={16} c={cor.branco} e={2} />
          </Pressable>
        )}
      </View>
      {semRolar ? (
        <View style={s.miolo}>{codigo}</View>
      ) : (
        <View onLayout={(e) => setLargo((x) => ({ ...x, caixa: e.nativeEvent.layout.width }))}>
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={32}
            onScroll={(e) => {
              const x = e.nativeEvent.contentOffset.x;
              setLargo((l) => ({ ...l, x }));
            }}
            onContentSizeChange={(w) => setLargo((x) => ({ ...x, dentro: w }))}
            contentContainerStyle={[s.miolo, passa && { paddingBottom: 14 }]}
          >
            {codigo}
          </ScrollView>
          {passa && !fim && <Some lado="direita" tom="#1B1F3B" t={36} />}
        </View>
      )}
      {comprida && <Some lado="baixo" tom="#1B1F3B" t={56} fora={49} />}
      {passa && !semRolar && !comprida && (
        <View style={s.trilho}>
          <View
            style={[
              s.vagao,
              {
                width: `${(largo.caixa / largo.dentro) * 100}%`,
                marginLeft: `${(largo.x / largo.dentro) * 100}%`,
              },
            ]}
          />
        </View>
      )}
      {comprida && (
        <Pressable accessibilityRole="button" onPress={() => setAberta(true)} style={s.pe}>
          <Desenho n="down" t={16} c={cor.branco} e={2} />
          <T style={s.btTexto}>{`Mostrar as ${linhas.length} linhas`}</T>
        </Pressable>
      )}
      {(incompleta || copiou === "nao") && (
        <View style={s.pe}>
          <T accessibilityLiveRegion="polite" style={s.recado}>
            {incompleta ? "O código parou aqui e está incompleto." : "Não consegui copiar agora. Tente de novo."}
          </T>
        </View>
      )}
      {menu.lugar && (
        <MenuNoLugar titulo="Mais ações do código" itens={itens} lugar={menu.lugar} aoFechar={menu.fechar} />
      )}
      {toda && (
        <Visor
          titulo={nome}
          sub={linhasDe(b.codigo)}
          fundo={cor.tinta}
          aoFechar={() => setToda(false)}
          pe={
            <>
              <BotaoDoPe rotulo="Compartilhar" icone="compartilhar" onPress={mandar} />
              <BotaoDoPe
                rotulo={copiou === "sim" ? "Copiado" : "Copiar tudo"}
                icone="copiar"
                tipo="secundario"
                onPress={levar}
              />
            </>
          }
        >
          <ScrollView contentContainerStyle={{ paddingVertical: 16, paddingHorizontal: 12 }}>
            <CodigoNumerado codigo={b.codigo} lang={b.lang} />
          </ScrollView>
        </Visor>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  codigo: { fontFamily: MONO, fontSize: 13, lineHeight: 22, color: "#F1F2FB" },
  numero: { color: "#8E92B8", textAlign: "right" },
  linhaNumerada: { flex: 1 },
  caixa: { backgroundColor: cor.tinta, borderRadius: 14, overflow: "hidden", width: "100%" },
  alto: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 46, paddingLeft: 14, paddingRight: 4 },
  nome: { flex: 1, fontSize: 13, color: "#C9CBE8", fontFamily: fonte.sansMedia },
  bt: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 44, paddingHorizontal: 10 },
  btTexto: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.branco },
  miolo: { paddingTop: 6, paddingHorizontal: 14, paddingBottom: 18 },
  trilho: { height: 6, borderRadius: 3, backgroundColor: "#3A3F73", marginHorizontal: 14, marginBottom: 12 },
  vagao: { height: 6, borderRadius: 3, backgroundColor: "#A9ADCF" },
  pe: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 49,
    borderTopWidth: 1,
    borderTopColor: "#3A3F73",
    paddingHorizontal: 16,
  },
  recado: { flex: 1, fontSize: 14, lineHeight: 20, color: "#D6D8F0" },
});
