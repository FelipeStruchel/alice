/** Cartão de resumo, lado a lado, linha do tempo e gráfico no celular: os mesmos dados e contas do PC. */
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  type Bloco,
  type Cartao,
  type Lado,
  lerPeca,
  type NomeDesenho,
  type Peca,
  pecaEmTabela,
  rodapeDaPeca,
  type Tempo,
} from "../../nucleo";
import { Onda, useMenosMovimento } from "../componentes/AoVivo";
import { Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { useLargura, useMensagem } from "./contexto";
import { AvisoDaFoto, LinhaDaFoto, temLinha, useFoto } from "./foto";
import { Barras, DesenhoDoGrafico } from "./Grafico";
import { type Item, TresPontos } from "./Menus";
import { Link, TabelaCrua, TabelaDaResposta } from "./Tabela";
import { Fios } from "./Texto";
import { BotaoDoPe, Visor } from "./Visor";

type BlocoPeca = Extract<Bloco, { t: "peca" }>;
const MONTANDO = {
  cartao: "Montando o cartão",
  grafico: "Montando o gráfico",
  lado: "Montando a comparação",
  tempo: "Montando a linha do tempo",
} as const;
/** As margens de dentro do cartão. */
const DENTRO = 34;

export function PecaDaResposta({ b }: { b: BlocoPeca }) {
  const { chegando, foto, semPc } = useMensagem();
  const lida = useMemo(() => lerPeca(b), [b]);
  if (!b.fechado && chegando) return <ACaminho b={b} />;
  if (!b.fechado && semPc)
    return (
      <Moldura titulo={b.titulo}>
        <T style={s.semPc}>{`${QUAL[b.tipo]} aparece quando o PC ligar.`}</T>
      </Moldura>
    );
  if (lida.ok) return foto ? <Limpa p={lida.peca} /> : <Inteira p={lida.peca} tipo={b.tipo} />;
  // os dados vieram quebrados: a resposta não se perde
  return (
    <>
      {lida.tabela && <TabelaDaResposta t={lida.tabela} titulo={lida.titulo || undefined} />}
      {!!lida.porque && (
        <T style={s.olho}>{lida.tabela ? lida.porque : lida.porque.replace(/, então.*/, " desta vez.")}</T>
      )}
    </>
  );
}
const SEM_TITULO = {
  cartao: "Cartão",
  grafico: "Gráfico",
  lado: "Comparação",
  tempo: "Linha do tempo",
} as const;
const QUAL = {
  cartao: "Este cartão",
  grafico: "Este gráfico",
  lado: "Esta comparação",
  tempo: "Esta linha do tempo",
} as const;

function Moldura({ titulo, mais, children }: { titulo: string; mais?: React.ReactNode; children: React.ReactNode }) {
  return (
    <View accessibilityLabel={titulo || undefined} style={s.moldura}>
      {(!!titulo || mais) && (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <T accessibilityRole="header" style={s.titulo}>
            {titulo}
          </T>
          {mais && <View style={{ marginTop: -6, marginRight: -8 }}>{mais}</View>}
        </View>
      )}
      {children}
    </View>
  );
}

/** O lugar já fica reservado, para o texto não pular. */
function ACaminho({ b }: { b: BlocoPeca }) {
  const parado = useMenosMovimento();
  return (
    <Moldura titulo={b.titulo}>
      <View style={s.ossos}>
        {Array.from({ length: 12 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: doze barras iguais
          <View key={i} style={s.osso} />
        ))}
      </View>
      <Vem texto={MONTANDO[b.tipo]} parado={parado} />
    </Moldura>
  );
}
export const Vem = ({ texto, parado }: { texto: string; parado?: boolean }) => (
  <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
    {!parado && <Onda />}
    <T style={s.vem}>{texto}</T>
  </View>
);

const Limpa = ({ p }: { p: Peca }) => (
  <View style={{ gap: 14 }}>
    {!!p.titulo && <T style={[s.titulo, { flex: 0 }]}>{p.titulo}</T>}
    <Corpo p={p} />
  </View>
);

export function Corpo({ p, w, h, tudo }: { p: Peca; w?: number; h?: number; tudo?: boolean }) {
  const { foto } = useMensagem();
  const cabe = useLargura() - (foto ? 0 : DENTRO);
  if (p.tipo === "cartao") return <Resumo c={p} />;
  if (p.tipo === "lado") return <LadoALado l={p} w={w ?? cabe} />;
  if (p.tipo === "tempo") return <LinhaDoTempo t={p} tudo={tudo} />;
  return <DesenhoDoGrafico g={p} w={w ?? cabe} h={h} />;
}

const LINHAS_NA_PECA = 6;
function Inteira({ p, tipo }: { p: Peca; tipo: BlocoPeca["tipo"] }) {
  const { em } = useMensagem();
  const cabe = useLargura() - 2;
  const [emTabela, setEmTabela] = useState(false);
  const [toda, setToda] = useState(false);
  const [maior, setMaior] = useState(false);
  const titulo = p.titulo || SEM_TITULO[tipo];
  const f = useFoto(titulo, { peca: () => <Limpa p={p} /> });
  const tabela = useMemo(() => pecaEmTabela(p), [p]);
  const linhas = rodapeDaPeca(p, em);
  const n = tabela.linhas.length;
  const muitas = !toda && n > LINHAS_NA_PECA + 2;
  const itens: Item[] = [
    { icone: "tela", rotulo: "Abrir na tela toda", fazer: () => setMaior(true) },
    ...f.itens,
    {
      icone: "tabela",
      rotulo: emTabela ? VOLTAR[tipo] : "Ver em tabela",
      fazer: () => setEmTabela((x) => !x),
    },
  ];
  return (
    <>
      <Moldura titulo={p.titulo} mais={<TresPontos titulo={titulo} itens={itens} />}>
        {emTabela ? (
          <ScrollView horizontal nestedScrollEnabled style={s.tabelaDentro}>
            <TabelaCrua t={tabela} cabe={cabe} linhas={muitas ? LINHAS_NA_PECA : undefined} />
          </ScrollView>
        ) : (
          <Corpo p={p} />
        )}
        {temLinha(f) ? (
          <LinhaDaFoto f={f} />
        ) : emTabela ? (
          <View style={s.pe}>
            {muitas && <Link rotulo={`Mostrar as ${n} linhas`} icone="down" fazer={() => setToda(true)} />}
            <Link rotulo={VOLTAR[tipo]} fazer={() => setEmTabela(false)} />
          </View>
        ) : (
          linhas.length > 0 && (
            <View style={s.pe}>
              {linhas.map((l) => (
                <View key={l.tipo} style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                  {l.tipo === "memoria" && <View style={s.marca} />}
                  <T style={s.peTexto}>{l.texto}</T>
                </View>
              ))}
            </View>
          )
        )}
      </Moldura>
      <AvisoDaFoto f={f} />
      {f.palco}
      {maior && (
        <Visor
          titulo={titulo}
          sub={linhas.map((l) => l.texto).join(" · ") || undefined}
          mais={<TresPontos titulo={titulo} itens={f.itens} />}
          aviso={temLinha(f) ? <LinhaDaFoto f={f} /> : <AvisoDaFoto f={f} />}
          aoFechar={() => setMaior(false)}
          pe={
            <>
              <BotaoDoPe rotulo="Compartilhar" icone="compartilhar" onPress={f.compartilhar} />
              <BotaoDoPe rotulo="Salvar foto" icone="foto" tipo="secundario" onPress={f.salvar} />
            </>
          }
        >
          <NaTelaToda p={p} />
        </Visor>
      )}
    </>
  );
}
const VOLTAR = {
  grafico: "Ver o gráfico",
  cartao: "Ver o cartão",
  lado: "Ver lado a lado",
  tempo: "Ver a linha do tempo",
} as const;

function NaTelaToda({ p }: { p: Peca }) {
  const [cx, setCx] = useState({ w: 0, h: 0 });
  const deitado = cx.w > cx.h;
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ padding: 16, flexGrow: 1, justifyContent: "center" }}
      onLayout={(e) => setCx({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {cx.w > 0 && <Corpo p={p} tudo w={cx.w - 32} h={deitado ? Math.max(140, cx.h - 60) : Math.min(320, cx.h - 60)} />}
    </ScrollView>
  );
}

// ------------------------------------------------------------------ cartão de resumo

const ICONE_DO_CARTAO: Record<Cartao["dados"][number]["icone"], NomeDesenho> = {
  data: "cal",
  hora: "clock",
  lugar: "lugar",
  pessoa: "pessoa",
  levar: "mochila",
  dinheiro: "dinheiro",
  telefone: "telefone",
  nota: "info",
};

function Resumo({ c }: { c: Cartao }) {
  const pares: Cartao["numeros"][] = [];
  // três números compridos não cabem lado a lado num celular
  const juntos = c.numeros.length === 3 && c.numeros.every((n) => n.valor.length <= 7) ? 3 : 2;
  for (let i = 0; i < c.numeros.length; i += juntos) pares.push(c.numeros.slice(i, i + juntos));
  return (
    <>
      {pares.length > 0 && (
        <View style={{ gap: 16 }}>
          {pares.map((l) => (
            <View key={l[0].rotulo} style={{ flexDirection: "row", gap: 12 }}>
              {l.map((n, i) => (
                <View key={n.rotulo} accessible style={[{ flex: 1 }, i > 0 && s.numeroDepois]}>
                  <T style={s.rotulo}>{n.rotulo}</T>
                  <T style={s.numero}>{n.valor}</T>
                  {!!n.nota && <T style={s.nota}>{n.nota}</T>}
                </View>
              ))}
              {l.length < juntos && c.numeros.length > 1 && <View style={{ flex: juntos - l.length }} />}
            </View>
          ))}
        </View>
      )}
      {c.meta && (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
            <T style={s.metaTem}>{c.meta.tem}</T>
            <T style={{ fontSize: 15, color: cor.nevoa }}>{c.meta.alvo}</T>
          </View>
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={`${Math.round(c.meta.parte * 100)}% da meta`}
            style={s.trilho}
          >
            <View style={[s.trilhoCheio, { width: `${c.meta.parte * 100}%` }]} />
          </View>
          <T style={{ fontSize: 15, lineHeight: 22, color: cor.apoio }}>
            <Fios c={c.meta.frase} sans />
          </T>
        </View>
      )}
      {c.dados.length > 0 && (
        <View style={{ gap: 10 }}>
          {c.dados.map((d, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: dados na ordem do cartão
            <View key={i} style={{ flexDirection: "row", gap: 12 }}>
              <View style={{ marginTop: 1 }}>
                <Desenho n={ICONE_DO_CARTAO[d.icone]} t={20} c={cor.nevoa} />
              </View>
              <T style={[s.dado, d.naoSei && { color: cor.nevoa, fontStyle: "italic" }]}>
                <Fios c={d.c} sans />
              </T>
            </View>
          ))}
        </View>
      )}
      {c.barras.length > 0 && <Barras itens={c.barras} />}
    </>
  );
}

// ------------------------------------------------------------------ lado a lado

/** Cabem duas opções. Com três, rola para o lado. */
function LadoALado({ l, w }: { l: Lado; w: number }) {
  const cada = Math.max(l.opcoes.length > 2 ? 124 : 0, (w * 0.74) / l.opcoes.length);
  const rotulo = Math.max(84, w - cada * l.opcoes.length);
  const largo = rotulo + cada * l.opcoes.length;
  const meu = (i: number) => i === l.escolha && s.meu;
  const corpo = (
    <View style={{ width: Math.max(w, largo) }}>
      <View style={{ flexDirection: "row" }}>
        <View style={{ width: rotulo }} />
        {l.opcoes.map((o, i) => (
          <View key={o.nome} style={[s.opcao, { width: cada }, meu(i), i === l.escolha && s.meuAlto]}>
            {i === l.escolha && <T style={s.pegaria}>Eu pegaria este</T>}
            <T accessibilityRole="header" style={s.opcaoNome}>
              {o.nome}
            </T>
            {!!o.sub && <T style={s.opcaoSub}>{o.sub}</T>}
          </View>
        ))}
      </View>
      {l.linhas.map((x, k) => {
        const ultima = k === l.linhas.length - 1;
        return (
          <View
            key={x.rotulo}
            accessible
            accessibilityLabel={`${x.rotulo}: ${x.valores.map((v, i) => `${l.opcoes[i].nome}, ${typeof v === "boolean" ? (v ? "sim" : "não") : v.map((f) => ("v" in f ? f.v : "")).join("")}`).join("; ")}`}
            style={{ flexDirection: "row" }}
          >
            <T style={[s.ladoCel, s.ladoRotulo, { width: rotulo }, !ultima && s.risco]}>{x.rotulo}</T>
            {x.valores.map((v, i) => (
              <View
                key={l.opcoes[i].nome}
                style={[s.ladoCel, { width: cada }, !ultima && s.risco, meu(i), ultima && s.meuBaixo]}
              >
                {typeof v === "boolean" ? (
                  <Desenho n={v ? "check" : "x"} t={v ? 18 : 16} c={v ? cor.verde : cor.nevoa} e={v ? 2.4 : 2.2} />
                ) : (
                  <T style={s.ladoTexto}>
                    <Fios c={v} sans />
                  </T>
                )}
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
  return largo > w + 1 ? (
    <ScrollView horizontal nestedScrollEnabled>
      {corpo}
    </ScrollView>
  ) : (
    corpo
  );
}

// ------------------------------------------------------------------ linha do tempo

const DATA = {
  feito: { fundo: "#3438D1", borda: "#3438D1", linha: "#A9ADE8" },
  hoje: { fundo: cor.tinta, borda: cor.tinta, linha: cor.linha },
  futuro: { fundo: cor.branco, borda: "#3438D1", linha: cor.linha },
  incerto: { fundo: cor.branco, borda: "#8E92B8", linha: cor.linha },
} as const;

function LinhaDoTempo({ t, tudo }: { t: Tempo; tudo?: boolean }) {
  const { foto } = useMensagem();
  const [antes, setAntes] = useState(false);
  const [depois, setDepois] = useState(false);
  const de = tudo || antes ? 0 : t.antes;
  const ate = tudo || depois ? t.datas.length : t.datas.length - t.depois;
  const ver = t.datas.slice(de, ate);
  return (
    <View>
      {de > 0 && !foto && (
        <Link rotulo={`Mostrar ${de} antes ${de === 1 ? "desta" : "destas"}`} icone="up" fazer={() => setAntes(true)} />
      )}
      {ver.map((d, i) => {
        const c = DATA[d.estado];
        const ultima = i === ver.length - 1;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: datas em ordem
          <View key={i} accessible style={{ flexDirection: "row", gap: 12, paddingBottom: ultima ? 0 : 16 }}>
            <T
              style={[
                s.quando,
                d.estado !== "feito" && { color: cor.tinta },
                d.estado === "hoje" && { fontFamily: fonte.sansForte },
              ]}
            >
              {d.quando.replace(/ 20(\d\d)$/, " $1")}
            </T>
            <View style={{ width: 16 }}>
              {!ultima && <View style={[s.fio, { backgroundColor: c.linha }]} />}
              <View
                style={[
                  s.ponto,
                  { backgroundColor: c.fundo, borderColor: c.borda },
                  d.estado === "incerto" && { borderStyle: "dashed" },
                ]}
              />
            </View>
            <View style={{ flex: 1 }}>
              <T style={[s.oque, d.estado !== "feito" && { fontFamily: fonte.sansForte }]}>{d.titulo}</T>
              {!!d.detalhe && <T style={s.detalhe}>{d.detalhe}</T>}
            </View>
          </View>
        );
      })}
      {ate < t.datas.length && !foto && (
        <Pressable accessible={false} style={{ marginTop: 4 }}>
          <Link rotulo={`Mostrar ${t.datas.length - ate} depois destas`} icone="down" fazer={() => setDepois(true)} />
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  moldura: {
    width: "100%",
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 14,
    overflow: "hidden",
  },
  titulo: { flex: 1, fontSize: 16, lineHeight: 22, fontFamily: fonte.sansForte },
  semPc: { fontSize: 15, lineHeight: 22, color: cor.apoio },
  olho: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
  ossos: { height: 96, flexDirection: "row", alignItems: "flex-end", gap: 8 },
  osso: { flex: 1, height: 64, borderRadius: 5, backgroundColor: "#E6E7F1" },
  vem: { fontSize: 14, color: cor.apoio, fontFamily: fonte.sansMedia },
  tabelaDentro: {
    marginHorizontal: -16,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: cor.linha,
  },
  pe: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 16, rowGap: 4 },
  peTexto: { fontSize: 14, lineHeight: 20, color: cor.nevoa },
  marca: { width: 12, height: 12, borderRadius: 3, backgroundColor: cor.marca },
  numeroDepois: { borderLeftWidth: 1, borderLeftColor: cor.linha, paddingLeft: 12 },
  rotulo: { fontSize: 14, lineHeight: 20, color: cor.nevoa },
  numero: {
    fontSize: 22,
    lineHeight: 27,
    marginTop: 2,
    letterSpacing: -0.2,
    fontFamily: fonte.sansForte,
    fontVariant: ["tabular-nums"],
  },
  nota: { fontSize: 14, lineHeight: 20, marginTop: 3, color: cor.apoio },
  metaTem: { fontSize: 24, lineHeight: 29, fontFamily: fonte.sansForte, fontVariant: ["tabular-nums"] },
  trilho: { height: 12, borderRadius: 6, backgroundColor: "#DFE0F8", overflow: "hidden" },
  trilhoCheio: { height: 12, borderRadius: 6, backgroundColor: cor.ultramar },
  dado: { flex: 1, fontSize: 16, lineHeight: 23 },
  opcao: {
    justifyContent: "flex-end",
    paddingHorizontal: 10,
    paddingTop: 12,
    paddingBottom: 9,
    borderBottomWidth: 1,
    borderBottomColor: cor.linhaForte,
  },
  meu: { backgroundColor: "#EEEFFD" },
  meuAlto: { borderTopLeftRadius: 10, borderTopRightRadius: 10 },
  meuBaixo: { borderBottomLeftRadius: 10, borderBottomRightRadius: 10 },
  pegaria: { fontSize: 13, lineHeight: 18, marginBottom: 2, fontFamily: fonte.sansForte, color: "#2A2EB0" },
  opcaoNome: { fontSize: 15, lineHeight: 20, fontFamily: fonte.sansForte },
  opcaoSub: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  ladoCel: { paddingVertical: 9, paddingHorizontal: 10 },
  ladoRotulo: { paddingLeft: 0, fontSize: 14, lineHeight: 20, color: cor.nevoa },
  ladoTexto: { fontSize: 14, lineHeight: 20 },
  risco: { borderBottomWidth: 1, borderBottomColor: "#E6E7F1" },
  quando: {
    width: 74,
    textAlign: "right",
    fontSize: 14,
    lineHeight: 22,
    color: cor.nevoa,
    fontFamily: fonte.sansMedia,
    fontVariant: ["tabular-nums"],
  },
  ponto: { position: "absolute", top: 4, left: 1, width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  fio: { position: "absolute", top: 21, bottom: -17, left: 7, width: 2 },
  oque: { fontSize: 16, lineHeight: 22, fontFamily: fonte.sansMedia },
  detalhe: { fontSize: 14, lineHeight: 20, color: cor.nevoa },
});
