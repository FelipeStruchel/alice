/** O desenho livre da Alice no celular: ela escreve em HTML ou SVG, e ele aparece numa página fechada, sem programa. */
import { useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { corDoDesenho, limparDesenho, linhasDe, nomeDaVersao, proporcaoDoDesenho, quandoFoi } from "../../nucleo";
import { copiarTexto } from "../arquivos/aparelho";
import { useMenosMovimento } from "../componentes/AoVivo";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import { Codigo } from "./Codigo";
import { type BlocoDesenho, useLargura, useMensagem } from "./contexto";
import { AvisoDaFoto, LinhaDaFoto, temLinha, useFoto } from "./foto";
import { type Item, TresPontos } from "./Menus";
import { PaginaDesenho } from "./PaginaDesenho";
import { Vem } from "./Pecas";
import { Some } from "./Some";
import { Link } from "./Tabela";
import { BotaoDoPe, Visor } from "./Visor";

/** Mais alto do que isto, a conversa mostra o começo. */
const A_MOSTRA = 420;

export function DesenhoLivre({ b }: { b: BlocoDesenho }) {
  const { chegando, versoes } = useMensagem();
  const parado = useMenosMovimento();
  const vindo = !b.fechado && !!chegando;
  const todas = useMemo(() => (vindo ? [b] : (versoes?.(b) ?? [b])), [vindo, versoes, b]);
  if (vindo)
    return (
      <View style={[s.moldura, s.vindo]}>
        <Vem texto={b.titulo ? `Desenhando: ${b.titulo}` : "Desenhando"} parado={parado} />
      </View>
    );
  return (
    <Pronto
      b={b}
      titulo={nomeDaVersao(b.titulo || "Desenho", todas.length)}
      antes={todas.length > 1 ? todas[todas.length - 2] : undefined}
      n={todas.length}
    />
  );
}

function Pronto({ b, titulo, antes, n }: { b: BlocoDesenho; titulo: string; antes?: BlocoDesenho; n: number }) {
  const { temLink } = useMensagem();
  const cabe = useLargura() - 2;
  const d = useMemo(() => limparDesenho(b.codigo), [b.codigo]);
  const [falhou, setFalhou] = useState(false);
  const [toda, setToda] = useState(false);
  const [verAntes, setVerAntes] = useState(false);
  const [codigo, setCodigo] = useState(false);
  const alto = Math.round(cabe * proporcaoDoDesenho(d, b));
  const cortado = alto > A_MOSTRA + 100;
  const folha = useRef<React.ComponentRef<typeof View>>(null);
  const f = useFoto(titulo, { alvo: folha, grande: cortado });
  if (!d || falhou) return <ComErro b={b} titulo={titulo} />;
  const fundo = corDoDesenho(d) ?? cor.branco;
  const itens: Item[] = [
    ...f.itens,
    { icone: "codigo", rotulo: "Ver o código", fazer: () => setCodigo(true) },
    ...(antes ? [{ icone: "refresh" as const, rotulo: `Ver a versão ${n - 1}`, fazer: () => setVerAntes(true) }] : []),
  ];
  return (
    <>
      <View accessibilityLabel={titulo} style={s.moldura}>
        <View
          ref={folha}
          collapsable={false}
          style={{ height: cortado ? A_MOSTRA : alto, backgroundColor: fundo, overflow: "hidden" }}
        >
          <View style={{ height: alto }}>
            <PaginaDesenho d={d} largura={b.largura} palavras={b.palavras || titulo} aoFalhar={() => setFalhou(true)} />
          </View>
          {cortado && <Some lado="baixo" tom={fundo} t={64} />}
        </View>
        <View style={s.pe}>
          {temLinha(f) ? (
            <View style={{ flex: 1 }}>
              <LinhaDaFoto f={f} />
            </View>
          ) : (
            <View style={s.links}>
              <Link rotulo="Abrir maior" icone="tela" fazer={() => setToda(true)} />
              <Link rotulo="Salvar como foto" icone="foto" fazer={f.salvar} />
            </View>
          )}
          <TresPontos
            titulo={titulo}
            itens={[{ icone: "tela", rotulo: "Abrir na tela toda", fazer: () => setToda(true) }, ...itens]}
          />
        </View>
      </View>
      {d.fotosFora > 0 && (
        <T style={s.olho}>
          {`${d.fotosFora === 1 ? "A foto da internet ficou de fora." : "As fotos da internet ficaram de fora."}${temLink ? ` O link ${d.fotosFora === 1 ? "dela" : "delas"} está na resposta.` : ""}`}
        </T>
      )}
      <AvisoDaFoto f={f} />
      {toda && <NaTelaToda b={b} titulo={titulo} aoFechar={() => setToda(false)} />}
      {verAntes && antes && (
        <NaTelaToda
          b={antes}
          titulo={nomeDaVersao(antes.titulo, n - 1)}
          sub={`Versão ${n - 1}`}
          aoFechar={() => setVerAntes(false)}
        />
      )}
      {codigo && <CodigoDoDesenho b={b} titulo={titulo} aoFechar={() => setCodigo(false)} />}
    </>
  );
}

const DICA = "Abra os dedos para aproximar, ou vire o celular.";

function NaTelaToda({
  b,
  titulo,
  sub,
  aoFechar,
}: {
  b: BlocoDesenho;
  titulo: string;
  sub?: string;
  aoFechar: () => void;
}) {
  const { em } = useMensagem();
  const d = useMemo(() => limparDesenho(b.codigo), [b.codigo]);
  const [cx, setCx] = useState({ w: 0, h: 0 });
  const [falhou, setFalhou] = useState(false);
  const razao = proporcaoDoDesenho(d, b);
  const folha = useRef<React.ComponentRef<typeof View>>(null);
  const alto = cx.w * razao;
  const f = useFoto(titulo, { alvo: folha, grande: alto > cx.h + 1 });
  const { width, height } = useWindowDimensions();
  // deitado, um desenho em pé cabe inteiro pela altura
  const largo = width > height && alto > cx.h ? Math.min(cx.w, cx.h / razao) : cx.w;
  const fim = largo * razao;
  return (
    <Visor
      titulo={titulo}
      sub={sub ?? `Feito ${quandoFoi(em)}`}
      mais={<TresPontos titulo={titulo} itens={f.itens} />}
      aviso={temLinha(f) ? <LinhaDaFoto f={f} /> : <AvisoDaFoto f={f} />}
      aoFechar={aoFechar}
      pe={
        <>
          <BotaoDoPe rotulo="Compartilhar" icone="compartilhar" onPress={f.compartilhar} />
          <BotaoDoPe rotulo="Salvar foto" icone="foto" tipo="secundario" onPress={f.salvar} />
        </>
      }
    >
      <View
        style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16 }}
        onLayout={(e) => setCx({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        {falhou || !d ? (
          <T style={{ padding: 24 }}>Este desenho saiu com erro e não abriu.</T>
        ) : (
          cx.w > 0 && (
            <>
              <View
                ref={folha}
                collapsable={false}
                style={{ width: largo, height: Math.min(fim, cx.h), backgroundColor: corDoDesenho(d) ?? cor.branco }}
              >
                <PaginaDesenho
                  d={d}
                  largura={b.largura}
                  palavras={b.palavras || titulo}
                  zoom
                  aoFalhar={() => setFalhou(true)}
                />
              </View>
              {fim + 60 < cx.h && <T style={s.olho}>{DICA}</T>}
            </>
          )
        )}
      </View>
    </Visor>
  );
}

function CodigoDoDesenho({ b, titulo, aoFechar }: { b: BlocoDesenho; titulo: string; aoFechar: () => void }) {
  const [copiou, setCopiou] = useState<"" | "sim" | "nao">("");
  return (
    <Visor
      titulo={titulo}
      sub={linhasDe(b.codigo)}
      fundo={cor.tinta}
      aoFechar={aoFechar}
      pe={
        <BotaoDoPe
          rotulo={copiou === "sim" ? "Copiado" : copiou === "nao" ? "Não consegui copiar" : "Copiar o código"}
          icone="copiar"
          onPress={() =>
            copiarTexto(b.codigo).then(
              () => setCopiou("sim"),
              () => setCopiou("nao"),
            )
          }
        />
      }
    >
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Codigo codigo={b.codigo} lang="html" />
      </ScrollView>
    </Visor>
  );
}

function ComErro({ b, titulo }: { b: BlocoDesenho; titulo: string }) {
  const { dizer } = useMensagem();
  const [codigo, setCodigo] = useState(false);
  return (
    <View accessibilityRole="alert" style={[s.moldura, s.erro]}>
      <T style={s.erroTexto}>
        <T style={[s.erroTexto, { fontFamily: fonte.sansForte }]}>Este desenho saiu com erro e não abriu.</T>
        {b.palavras ? ` Em palavras: ${b.palavras}${/[.!?]$/.test(b.palavras) ? "" : "."}` : ""}
      </T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {dizer && (
          <Btn
            rotulo="Desenhar de novo"
            style={s.botao}
            onPress={() => dizer(`Desenhe de novo: ${b.titulo || "o último desenho"}`)}
          />
        )}
        <Btn rotulo="Ver o código" tipo="secundario" style={s.botao} onPress={() => setCodigo(true)} />
      </View>
      {codigo && <CodigoDoDesenho b={b} titulo={titulo} aoFechar={() => setCodigo(false)} />}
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
    overflow: "hidden",
  },
  vindo: { height: 200, alignItems: "center", justifyContent: "center" },
  pe: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 48,
    borderTopWidth: 1,
    borderTopColor: cor.linha,
    paddingLeft: 16,
    paddingRight: 4,
  },
  links: { flex: 1, flexDirection: "row", flexWrap: "wrap", columnGap: 18 },
  olho: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
  erro: { paddingVertical: 14, paddingHorizontal: 16, gap: 12 },
  erroTexto: { fontSize: 15, lineHeight: 23 },
  botao: { paddingHorizontal: 16 },
});
