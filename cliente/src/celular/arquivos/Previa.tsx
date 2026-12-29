/** A prévia de um arquivo no celular, em tela cheia: PDF página a página, foto, planilha com as abas, documento e texto. */
import { useEffect, useRef, useState } from "react";
import { FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type AlvoPrevia, type Arquivo, comArtigo, detalheDoArquivo, type Previa, tipoPeloNome } from "../../nucleo";
import { Onda } from "../componentes/AoVivo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { cor, fonte } from "../tema";
import {
  type AcoesDoArquivo,
  type FotosDaMensagem,
  LADO_DA_PREVIA,
  useAcoesDoArquivo,
  useArquivos,
  versaoDo,
} from "./contexto";
import { TresPontos } from "./Menu";
import { Papel, Tabela } from "./pecas";
import { CartaoDaVinda, LinhaDoSalvo } from "./Situacao";

type Dados = Pick<Arquivo, "nome" | "tipo" | "selo" | "detalhe" | "tamanho"> & Partial<Arquivo>;

export function PreviaCelular({
  alvo,
  fotos,
  conhecido,
  aoFechar,
}: {
  alvo: AlvoPrevia;
  fotos?: FotosDaMensagem;
  /** o que a conversa já sabe dele, para abrir com o PC desligado */
  conhecido?: Arquivo;
  aoFechar: () => void;
}) {
  const { width } = useWindowDimensions();
  const [foto, setFoto] = useState(() =>
    "arquivo" in alvo ? Math.max(0, fotos?.findIndex((f) => f.id === alvo.arquivo) ?? 0) : 0,
  );
  const [alta, setAlta] = useState(0);
  const varias = !!fotos && fotos.length > 1;
  return (
    <Modal animationType="slide" onRequestClose={aoFechar}>
      {varias ? (
        <Uma
          key={fotos[foto].id}
          conhecido={fotos[foto]}
          alvo={{ arquivo: fotos[foto].id }}
          lugar={`Foto ${foto + 1} de ${fotos.length}`}
          aoFechar={aoFechar}
          miolo={
            // a célula da lista não estica sozinha: a altura vai em número
            <View style={{ flex: 1 }} onLayout={(ev) => setAlta(ev.nativeEvent.layout.height)}>
              <FlatList
                horizontal
                pagingEnabled
                data={fotos}
                keyExtractor={(f) => f.id}
                initialScrollIndex={foto}
                getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
                onMomentumScrollEnd={(ev) => setFoto(Math.round(ev.nativeEvent.contentOffset.x / width))}
                renderItem={({ item }) => (
                  <View style={{ width, height: alta }}>
                    <FotoInteira f={item} />
                  </View>
                )}
              />
            </View>
          }
        />
      ) : (
        <Uma alvo={alvo} conhecido={conhecido} aoFechar={aoFechar} />
      )}
    </Modal>
  );
}

function FotoInteira({ f }: { f: FotosDaMensagem[number] }) {
  const { previa } = useArquivos();
  const [p, setP] = useState<Previa | null>(null);
  const versao = versaoDo(f);
  useEffect(() => {
    let vivo = true;
    previa({ arquivo: f.id }, versao, { pagina: 1, lado: LADO_DA_PREVIA }).then(
      (r) => vivo && setP(r),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, [previa, f.id, versao]);
  return p?.tipo === "foto" ? <Zoom uri={p.imagem} razao={p.altura / p.largura} alt={f.nome} /> : <Abrindo t="foto" />;
}

function Uma({
  alvo,
  conhecido,
  lugar,
  miolo,
  aoFechar,
}: {
  alvo: AlvoPrevia;
  conhecido?: Arquivo;
  lugar?: string;
  /** as fotos de uma mensagem, que passam de lado */
  miolo?: React.ReactNode;
  aoFechar: () => void;
}) {
  const { api, previa } = useArquivos();
  const ins = useSafeAreaInsets();
  const doNome = "nome" in alvo ? alvo.nome : "";
  const [d, setD] = useState<Dados | null>(conhecido ?? null);
  const [p, setP] = useState<Previa | null>(null);
  const [aba, setAba] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const pagina = ("pagina" in alvo && alvo.pagina) || 1;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `alvo` é fixo nesta montagem (tem key); `vez` tenta de novo
  useEffect(() => {
    let vivo = true;
    setErro(null);
    const falhou = (e: Error) => vivo && setErro(e.message);
    (async () => {
      const pedido: Promise<Dados> =
        "arquivo" in alvo ? api.verArquivo(alvo.arquivo) : api.arquivoDaPasta(alvo.pasta, alvo.nome);
      const dados = await pedido.catch((e) => {
        if (conhecido) return conhecido;
        throw e;
      });
      if (!vivo) return;
      setD(dados);
      if (miolo) return;
      const r = await previa(alvo, versaoDo(dados), { pagina, lado: LADO_DA_PREVIA });
      if (vivo) setP(r);
    })().catch(falhou);
    return () => {
      vivo = false;
    };
  }, [api, previa, vez]);

  const nome = d?.nome ?? doNome;
  const daConversa = d && "arquivo" in alvo ? (d as Arquivo) : null;
  const acoes = useAcoesDoArquivo({
    id: "arquivo" in alvo ? alvo.arquivo : "",
    nome,
    tamanho: d?.tamanho ?? 0,
    mudado_em: d?.mudado_em,
  });
  return (
    <View style={{ flex: 1, backgroundColor: cor.branco }}>
      <View style={[s.alto, { paddingTop: ins.top + 6 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={aoFechar} style={s.fechar}>
          <Desenho n="x" t={22} e={2} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <T accessibilityRole="header" numberOfLines={1} style={s.nome}>
            {lugar ?? nome}
          </T>
          {d && (
            <T numberOfLines={1} style={s.detalhe}>
              {lugar ? nome : daConversa ? detalheDoArquivo(daConversa) : d.detalhe}
            </T>
          )}
        </View>
        {daConversa && <TresPontos a={daConversa} acoes={acoes} />}
      </View>
      <View style={{ flex: 1, backgroundColor: p?.tipo === "planilha" ? cor.branco : "#D9DBEA" }}>
        {erro !== null ? (
          <View style={s.meio}>
            <T accessibilityRole="alert" style={s.recado}>
              {erro}
            </T>
            <Btn rotulo="Tentar de novo" tipo="secundario" onPress={() => setVez((x) => x + 1)} />
          </View>
        ) : miolo ? (
          miolo
        ) : !p ? (
          <Abrindo t={d?.tipo ?? tipoPeloNome(nome).tipo ?? "pdf"} />
        ) : p.tipo === "pdf" ? (
          <Paginas alvo={alvo} versao={versaoDo(d ?? {})} nome={nome} primeira={p} />
        ) : p.tipo === "foto" ? (
          <Zoom uri={p.imagem} razao={p.altura / p.largura} alt={nome} />
        ) : p.tipo === "planilha" ? (
          <Planilha p={p} aba={aba} irPara={setAba} />
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <Papel p={p} />
          </ScrollView>
        )}
      </View>
      {daConversa && <Pe a={daConversa} acoes={acoes} baixo={ins.bottom} />}
    </View>
  );
}

function Pe({ a, acoes, baixo }: { a: Arquivo; acoes: AcoesDoArquivo; baixo: number }) {
  const st = acoes.situacao;
  return (
    <View style={[s.pe, { paddingBottom: Math.max(baixo, 14) + 4 }]}>
      <CartaoDaVinda a={a} acoes={acoes} />
      <LinhaDoSalvo acoes={acoes} />
      {!acoes.grande && st?.tipo !== "trazendo" && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Btn rotulo="Compartilhar" icone="compartilhar" style={s.metade} onPress={acoes.compartilhar} />
          <Btn rotulo="Salvar no celular" tipo="secundario" style={s.metade} onPress={acoes.salvar} />
        </View>
      )}
    </View>
  );
}

function Abrindo({ t }: { t: Arquivo["tipo"] }) {
  const [demora, setDemora] = useState(false);
  useEffect(() => {
    const r = setTimeout(() => setDemora(true), 600);
    return () => clearTimeout(r);
  }, []);
  return (
    <View style={s.meio}>
      {demora && (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Onda />
          <T style={{ color: cor.apoio, fontFamily: fonte.sansMedia }}>{`Abrindo ${comArtigo(t)}`}</T>
        </View>
      )}
    </View>
  );
}

const MARGEM = 16;

/** Todas as páginas, uma embaixo da outra; cada uma é buscada quando aparece. */
function Paginas({
  alvo,
  versao,
  nome,
  primeira,
}: {
  alvo: AlvoPrevia;
  versao: string;
  nome: string;
  primeira: Extract<Previa, { tipo: "pdf" }>;
}) {
  const { width } = useWindowDimensions();
  const larga = width - 2 * MARGEM;
  const alta = Math.round((larga * primeira.altura) / primeira.largura) + 12;
  return (
    <FlatList
      data={Array.from({ length: primeira.paginas }, (_, i) => i + 1)}
      keyExtractor={String}
      initialScrollIndex={primeira.pagina - 1}
      getItemLayout={(_, i) => ({ length: alta, offset: alta * i, index: i })}
      initialNumToRender={2}
      windowSize={5}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingTop: 16, paddingBottom: 8 }}
      renderItem={({ item: n }) => (
        <View style={{ height: alta, paddingHorizontal: MARGEM, paddingBottom: 12 }}>
          <Pagina alvo={alvo} versao={versao} nome={nome} n={n} pronta={n === primeira.pagina ? primeira : null} />
        </View>
      )}
    />
  );
}

function Pagina({
  alvo,
  versao,
  nome,
  n,
  pronta,
}: {
  alvo: AlvoPrevia;
  versao: string;
  nome: string;
  n: number;
  pronta: Extract<Previa, { tipo: "pdf" }> | null;
}) {
  const { previa, pcLigado } = useArquivos();
  const [p, setP] = useState(pronta);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `alvo` não muda; pcLigado tenta de novo a que não veio
  useEffect(() => {
    if (p) return;
    let vivo = true;
    previa(alvo, versao, { pagina: n, lado: LADO_DA_PREVIA }).then(
      (r) => vivo && r.tipo === "pdf" && setP(r),
      () => {},
    );
    return () => {
      vivo = false;
    };
  }, [previa, n, pcLigado]);
  if (!p) return <View style={{ flex: 1, backgroundColor: cor.branco }} />;
  return <Zoom uri={p.imagem} razao={p.altura / p.largura} alt={`${nome}, página ${n}`} folha />;
}

/** Dois toques aproximam, para ler letra pequena; mais dois voltam. */
function Zoom({ uri, razao, alt, folha }: { uri: string; razao: number; alt: string; folha?: boolean }) {
  const [caixa, setCaixa] = useState<{ w: number; h: number } | null>(null);
  const [perto, setPerto] = useState(false);
  const ultimo = useRef(0);
  const tocou = () => {
    const agora = Date.now();
    if (agora - ultimo.current < 320) setPerto((x) => !x);
    ultimo.current = agora;
  };
  const w = caixa ? Math.min(caixa.w, caixa.h / razao) : 0;
  const k = perto ? 2.4 : 1;
  const imagem = (
    <Pressable
      onPress={tocou}
      accessibilityRole="image"
      accessibilityLabel={alt}
      accessibilityHint={perto ? "Toque duas vezes para afastar" : "Toque duas vezes para aproximar"}
    >
      <Image
        source={{ uri }}
        alt={alt}
        resizeMode="contain"
        style={{ width: w * k, height: w * razao * k, backgroundColor: folha ? cor.branco : undefined }}
      />
    </Pressable>
  );
  return (
    <View
      style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
      onLayout={(ev) => setCaixa({ w: ev.nativeEvent.layout.width, h: ev.nativeEvent.layout.height })}
    >
      {perto ? (
        <ScrollView nestedScrollEnabled style={{ alignSelf: "stretch" }}>
          <ScrollView horizontal nestedScrollEnabled>
            {imagem}
          </ScrollView>
        </ScrollView>
      ) : (
        imagem
      )}
    </View>
  );
}

function Planilha({
  p,
  aba,
  irPara,
}: {
  p: Extract<Previa, { tipo: "planilha" }>;
  aba: number;
  irPara: (n: number) => void;
}) {
  const a = p.abas[aba];
  return (
    <>
      {p.abas.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          style={s.abas}
          contentContainerStyle={{ paddingVertical: 8, paddingHorizontal: 12, gap: 4 }}
        >
          {p.abas.map((x, i) => (
            <Pressable
              key={x.nome}
              accessibilityRole="tab"
              accessibilityState={{ selected: i === aba }}
              aria-selected={i === aba}
              onPress={() => irPara(i)}
              style={[s.aba, i === aba && { backgroundColor: cor.linhaSuave }]}
            >
              <T style={i === aba ? s.abaAtiva : s.abaTexto}>{x.nome}</T>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <ScrollView style={{ flex: 1 }}>
        <ScrollView horizontal contentContainerStyle={{ minWidth: "100%" }}>
          <View style={{ minWidth: "100%" }}>
            <Tabela linhas={a?.linhas ?? []} grande />
          </View>
        </ScrollView>
        {a && a.total > a.linhas.length && (
          <T style={[s.detalhe, { padding: 12 }]}>
            {`A prévia mostra as primeiras ${a.linhas.length} linhas, de ${a.total.toLocaleString("pt-BR")}. O arquivo está inteiro.`}
          </T>
        )}
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  alto: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
    backgroundColor: cor.branco,
  },
  fechar: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  nome: { fontSize: 16, lineHeight: 22, fontFamily: fonte.sansForte },
  detalhe: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  meio: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 14 },
  recado: { textAlign: "center", lineHeight: 24, color: cor.apoio },
  pe: {
    gap: 10,
    paddingTop: 12,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: cor.linha,
    backgroundColor: cor.branco,
  },
  metade: { flex: 1, paddingHorizontal: 10 },
  abas: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: cor.linha },
  aba: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16, borderRadius: 10 },
  abaAtiva: { fontSize: 15, fontFamily: fonte.sansForte },
  abaTexto: { fontSize: 15, fontFamily: fonte.sansMedia, color: cor.nevoa },
});
