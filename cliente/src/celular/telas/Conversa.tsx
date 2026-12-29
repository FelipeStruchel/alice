import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BarraSabe } from "../../comum/useSabe";
import { RespostaAoVivo, ROTULO_INICIAL } from "../../nucleo/aoVivo";
import type { CartaoEntendi } from "../../nucleo/entendi";
import { classificarErro } from "../../nucleo/erros";
import { dia, resumir } from "../../nucleo/formatos";
import { type CartaoAlice, DESFAZER_MS } from "../../nucleo/lembretes";
import { temMarca } from "../../nucleo/marcado";
import type { Passos } from "../../nucleo/primeirosPassos";
import { comApagadas, ESQUECI_MS, fraseDeEsquecidas, type LembrancaSabe, textoSabe } from "../../nucleo/sabe";
import type { EventoResposta, Lembranca } from "../../nucleo/tipos";
import { EtapaViva, Trilha, useMenosMovimento } from "../componentes/AoVivo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn } from "../componentes/aprov";
import { Botao, T, TextoMarcado } from "../componentes/base";
import { CartaoDaAlice, QuerAvisoAqui } from "../componentes/CartaoDaAlice";
import { Compositor } from "../componentes/Compositor";
import { Voltar } from "../componentes/icones";
import { OQueEuEntendiCelular } from "../componentes/OQueEuEntendi";
import { type AbrirConversa, BarraDoSabe, FolhaDaLembranca, type ModoFolha, TireiASenha } from "../componentes/sabe";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { useLembretes } from "../lembretes";
import { cor, fonte } from "../tema";

type Bloco =
  | { tipo: "felipe"; chave: number; mid?: number; texto: string; apagada?: boolean }
  | {
      tipo: "alice";
      chave: number;
      mid?: number;
      texto: string;
      lembrancas: Lembranca[];
      cursor: boolean;
      etapa?: string | null;
      trilha?: string[];
      demorando?: boolean;
      parada?: boolean;
      cartoes?: CartaoAlice[];
    }
  | { tipo: "erro"; chave: number; mensagem: string };

let n = 1;

type Props = {
  id: string | null;
  titulo?: string;
  primeira?: string;
  /** quem veio de "Abrir a conversa": ela abre nesta mensagem, e não no fim */
  mensagem?: number;
  voltar: () => void;
  aoCriar: (id: string) => void;
  irPara?: (p: keyof Passos) => void;
  verAvisos: (lembrete?: string) => void;
  verAprovacoes: () => void;
  abrirConversa: AbrirConversa;
  abrirCofre: () => void;
};

export function Conversa({
  id,
  titulo: tituloInicial,
  primeira,
  mensagem,
  voltar,
  aoCriar,
  irPara,
  verAvisos,
  verAprovacoes,
  abrirConversa,
  abrirCofre,
}: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [blocos, setBlocos] = useState<Bloco[]>([]);
  const [titulo, setTitulo] = useState(tituloInicial ?? "Conversa nova");
  const [enviando, setEnviando] = useState(false);
  const [esquecidos, setEsquecidos] = useState<ReadonlySet<string>>(new Set());
  /** a nota corrigida aqui mostra logo a versão nova */
  const [corrigidas, setCorrigidas] = useState<Record<string, Lembranca>>({});
  const [folha, setFolha] = useState<{ nota: string; l: LembrancaSabe; modo: ModoFolha } | null>(null);
  const [barra, setBarra] = useState<BarraSabe | null>(null);
  const [tirouSenha, setTirouSenha] = useState<string | null>(null);
  const relogio = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(relogio.current), []);
  const alvo = useRef(mensagem);
  const cid = useRef(id);
  const rolagem = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const baixo = useSafeAreaInsets().bottom;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;
  const menosMovimento = useMenosMovimento();
  // O que eu entendi (D2): os cartões desta conversa, depois da resposta à mensagem que começou a leitura.
  const [cartoes, setCartoes] = useState<CartaoEntendi[]>([]);
  const lerCartoes = useCallback(() => {
    const conversa = cid.current;
    if (!conversa) return;
    api.cartoesEntendi(conversa).then(
      (r) => cid.current === conversa && setCartoes(r),
      () => {},
    );
  }, [api]);
  useEffect(() => {
    const lendo = cartoes.some((c) => c.fase === "lendo");
    const nada = cartoes.some((c) => c.fase === "nada");
    if (!lendo && !nada) return;
    const t = setTimeout(lerCartoes, lendo ? 3000 : 15000);
    return () => clearTimeout(t);
  }, [cartoes, lerCartoes]);
  const lembretes = useLembretes();
  /** o bloco do lembrete criado agora, para perguntar embaixo dele se este celular avisa também */
  const [perguntarEm, setPerguntarEm] = useState<number | null>(null);

  // Só carrega o histórico de uma conversa que já existia ao abrir a tela. Quando a conversa nova ganha id
  // no primeiro envio, o histórico já está na tela (recarregar aqui duplicaria a mensagem).
  const idInicial = useRef(id).current;
  useEffect(() => {
    if (!idInicial) return;
    api
      .mensagens(idInicial)
      .then((ms) => {
        setBlocos(
          ms.map((m) =>
            m.papel === "felipe"
              ? { tipo: "felipe", chave: n++, mid: m.id, texto: m.texto, apagada: m.apagada }
              : {
                  tipo: "alice",
                  chave: n++,
                  mid: m.id,
                  texto: m.texto,
                  lembrancas: m.lembrancas ?? [],
                  cursor: false,
                  trilha: m.trilha ?? [],
                  cartoes: m.cartoes,
                },
          ),
        );
        if (!tituloInicial && ms[0]) setTitulo(ms[0].texto.slice(0, 60));
        lerCartoes();
      })
      .catch((e) => setBlocos([{ tipo: "erro", chave: n++, mensagem: (e as Error).message }]));
  }, [api, idInicial, tituloInicial, lerCartoes]);

  const enviar = useCallback(
    async (texto: string, reenviar = false) => {
      if (enviando) return;
      alvo.current = undefined;
      setEnviando(true);
      try {
        if (!cid.current) {
          cid.current = (await api.novaConversa()).id;
          aoCriar(cid.current);
          setTitulo(texto.slice(0, 60));
        }
        const k = n++;
        setBlocos((bs) => [
          ...(reenviar ? bs.slice(0, -1) : bs),
          ...(reenviar ? [] : [{ tipo: "felipe" as const, chave: n++, texto }]),
          { tipo: "alice", chave: k, texto: "", lembrancas: [], cursor: true, etapa: ROTULO_INICIAL },
        ]);
        let erro: string | null = null;
        let parou = false;
        const muda = (f: (b: Extract<Bloco, { tipo: "alice" }>) => Partial<Bloco>) =>
          setBlocos((bs) => bs.map((b) => (b.chave === k && b.tipo === "alice" ? ({ ...b, ...f(b) } as Bloco) : b)));
        // Linha viva, etapas e texto suave: um quadro por frame enquanto algo muda (ver nucleo/aoVivo).
        const ao = new RespostaAoVivo(Date.now(), !menosMovimento);
        let desenhado = "";
        let quadro = 0;
        const desenhar = () => {
          const q = ao.quadro(Date.now());
          const marca = `${q.etapa}|${q.texto.length}|${q.trilha.length}|${q.demorando}`;
          if (marca !== desenhado) {
            desenhado = marca;
            muda(() => ({ texto: q.texto, etapa: q.etapa, trilha: q.trilha, demorando: q.demorando }));
          }
          quadro = ao.emMovimento ? requestAnimationFrame(desenhar) : 0;
        };
        quadro = requestAnimationFrame(desenhar);
        AccessibilityInfo.announceForAccessibility("A Alice está pensando.");
        try {
          const fluxo: AsyncIterable<EventoResposta> = reenviar
            ? api.reenviar(cid.current)
            : api.responder(cid.current, texto);
          for await (const ev of fluxo) {
            if (ev.tipo === "lembrancas") muda(() => ({ lembrancas: ev.itens }));
            else if (ev.tipo === "cartoes") muda(() => ({ cartoes: ev.itens }));
            else if (ev.tipo === "erro") erro = ev.mensagem;
            else if (ev.tipo === "parada") parou = true;
            const frase = ao.evento(ev, Date.now());
            if (frase) AccessibilityInfo.announceForAccessibility(frase);
          }
        } catch (e) {
          erro = erro || (e as Error).message;
        }
        ao.evento({ tipo: "fim" }, Date.now());
        cancelAnimationFrame(quadro);
        const final = ao.completo;
        const trilha = [...ao.trilha];
        setBlocos((bs) => {
          let r = bs.map((b) =>
            b.chave === k && b.tipo === "alice"
              ? { ...b, texto: final, cursor: false, etapa: null, demorando: false, trilha, parada: parou }
              : b,
          );
          if (erro !== null && !parou) {
            if (!final) r = r.filter((b) => b.chave !== k);
            r = [...r, { tipo: "erro", chave: n++, mensagem: erro }];
          }
          return r;
        });
        AccessibilityInfo.announceForAccessibility(parou ? "Você parou a resposta." : "Resposta pronta.");
        lerCartoes();
      } catch (e) {
        setBlocos((bs) => [...bs, { tipo: "erro", chave: n++, mensagem: (e as Error).message }]);
      } finally {
        setEnviando(false);
      }
    },
    [api, aoCriar, enviando, menosMovimento, lerCartoes],
  );
  const parar = useCallback(() => {
    if (cid.current) api.parar(cid.current).catch(() => {}); // já terminou: o fluxo fecha sozinho
  }, [api]);

  // A primeira mensagem vem da tela de conversa nova.
  const jaMandou = useRef(false);
  useEffect(() => {
    if (primeira && !jaMandou.current) {
      jaMandou.current = true;
      enviar(primeira);
    }
  }, [primeira, enviar]);

  // ---- a lembrança de uma nota: Ver, Corrigir e Esquecer abrem a mesma folha de "O que a Alice sabe"
  const mostrarBarra = (b: BarraSabe) => {
    setBarra(b);
    clearTimeout(relogio.current);
    relogio.current = setTimeout(() => setBarra(null), b.desfazer ? DESFAZER_MS : ESQUECI_MS);
  };
  const abrirNota = useCallback(
    async (nota: string, episodio: string, modo: ModoFolha) => {
      try {
        setFolha({ nota, l: await api.lembrancaSabe(episodio), modo });
      } catch (e) {
        Alert.alert("Não consegui abrir", (e as Error).message);
      }
    },
    [api],
  );
  const naNota = (nota: string, l: LembrancaSabe) =>
    setCorrigidas((x) => ({
      ...x,
      [nota]: { episodio_id: l.id, texto: l.texto, ocorreu_em: l.em, corrigida_em: l.corrigida_em },
    }));
  async function voltarAntiga(nota: string, id: string) {
    naNota(nota, await api.voltarSabe(id));
    setBarra(null);
    setTirouSenha(null);
  }
  async function corrigir(nota: string, l: LembrancaSabe, texto: string) {
    const r = await api.corrigirSabe(l.id, texto);
    naNota(nota, r.lembranca);
    setTirouSenha(r.tirou_segredo ? nota : null);
    mostrarBarra({
      texto: "Corrigido.",
      desfazer: () => {
        voltarAntiga(nota, r.lembranca.id).catch(() =>
          mostrarBarra({ texto: "Não consegui desfazer agora. Abra a lembrança e use Voltar à antiga." }),
        );
      },
    });
  }
  async function esquecer(nota: string, ids: string[], naConversa: boolean) {
    const r = await api.esquecerSabe({ ids, na_conversa: naConversa });
    if (r.faltaram.length) throw new Error("não consegui esquecer");
    setEsquecidos((x) => new Set([...x, ...ids, nota]));
    mostrarBarra({ texto: fraseDeEsquecidas(ids.length) });
    if (!naConversa || !cid.current) return;
    // a mensagem apagada pode ser desta conversa
    // já esqueceu: se esta leitura falhar, a conversa se acerta quando ele abrir de novo
    const ms = await api.mensagens(cid.current).catch(() => []);
    setBlocos((bs) => comApagadas(bs, ms));
  }

  /** Abrir na mensagem pedida: rola até ela quando o tamanho aparece, e não para o fim. */
  const naMensagem = (mid: number | undefined) =>
    mid !== undefined && mid === alvo.current
      ? (ev: LayoutChangeEvent) =>
          rolagem.current?.scrollTo({ y: Math.max(0, ev.nativeEvent.layout.y - 40), animated: false })
      : undefined;

  const mudarCartao = (c: CartaoEntendi) =>
    setCartoes((cs) => cs.map((x) => (x.id === c.id ? c : x)).filter((x) => x.fase !== "cancelada"));
  const cartao = (c: CartaoEntendi) => (
    <OQueEuEntendiCelular key={c.id} api={api} cartao={c} aoMudar={mudarCartao} irPara={irPara ?? (() => {})} />
  );
  const comLugar = new Set(blocos.flatMap((b) => (b.tipo === "felipe" && b.mid !== undefined ? [b.mid] : [])));
  let ultimaDele: number | undefined;

  return (
    <Tela>
      <View style={estilos.cabecalho}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar para conversas"
          onPress={voltar}
          style={estilos.voltar}
        >
          <Voltar cor={cor.ultramar} espessura={2} />
        </Pressable>
        <T accessibilityRole="header" numberOfLines={1} style={estilos.titulo}>
          {titulo}
        </T>
      </View>
      <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
      <ScrollView
        ref={rolagem}
        style={{ flex: 1 }}
        contentContainerStyle={estilos.fio}
        onContentSizeChange={() => {
          if (alvo.current === undefined) rolagem.current?.scrollToEnd({ animated: false });
        }}
        keyboardShouldPersistTaps="handled"
      >
        {blocos.map((b) => {
          if (b.tipo === "felipe") {
            ultimaDele = b.mid;
            return (
              <View key={b.chave} style={[estilos.felipe, b.apagada && estilos.apagada]} onLayout={naMensagem(b.mid)}>
                <T style={[estilos.felipeTexto, b.apagada && { color: cor.nevoa }]}>
                  {b.apagada ? "Você apagou esta mensagem" : b.texto}
                </T>
              </View>
            );
          }
          if (b.tipo !== "alice")
            return (
              <BlocoErro key={b.chave} mensagem={b.mensagem} tentar={pcLigado ? () => enviar("", true) : undefined} />
            );
          const aqui = b.cursor ? [] : cartoes.filter((c) => c.depois_de !== null && c.depois_de === ultimaDele);
          return (
            <View key={b.chave} style={{ gap: 14 }} onLayout={naMensagem(b.mid)}>
              <BlocoAlice
                bloco={b}
                esquecidos={esquecidos}
                corrigidas={corrigidas}
                abrirNota={abrirNota}
                tirouSenha={tirouSenha}
                abrirCofre={abrirCofre}
                tentar={b.parada && pcLigado ? () => enviar("", true) : undefined}
              >
                {!b.cursor &&
                  b.cartoes?.map((c) => (
                    <CartaoDaAlice
                      key={c.id}
                      api={api}
                      cartao={c}
                      desligado={!pcLigado}
                      verAvisos={verAvisos}
                      verAprovacoes={verAprovacoes}
                      aoCriar={() => {
                        setPerguntarEm(b.chave);
                        lembretes.carregar();
                      }}
                    />
                  ))}
                {perguntarEm === b.chave && lembretes.avisaAqui === undefined && (
                  <QuerAvisoAqui aoEscolher={lembretes.mudarAvisaAqui} />
                )}
              </BlocoAlice>
              {aqui.map(cartao)}
            </View>
          );
        })}
        {cartoes.filter((c) => c.depois_de === null || !comLugar.has(c.depois_de)).map(cartao)}
      </ScrollView>
      {barra && (
        <View>
          <BarraDoSabe barra={barra} aoFechar={() => setBarra(null)} dizer />
        </View>
      )}
      {folha && (
        <FolhaDaLembranca
          api={api}
          l={folha.l}
          modo={folha.modo}
          abrirConversa={abrirConversa}
          corrigir={(l, t) => corrigir(folha.nota, l, t)}
          voltarAntiga={(l) => voltarAntiga(folha.nota, l.id)}
          esquecer={(ids, c) => esquecer(folha.nota, ids, c)}
          aoFechar={() => setFolha(null)}
        />
      )}
      <View style={[estilos.rodape, { paddingBottom: Math.max(baixo, 12) + 8 }]}>
        <Compositor aoEnviar={enviar} ocupado={enviando} desligado={!pcLigado} aoParar={parar} />
      </View>
    </Tela>
  );
}

function BlocoAlice({
  bloco,
  esquecidos,
  corrigidas,
  abrirNota,
  tirouSenha,
  abrirCofre,
  tentar,
  children,
}: {
  bloco: Extract<Bloco, { tipo: "alice" }>;
  esquecidos: ReadonlySet<string>;
  corrigidas: Record<string, Lembranca>;
  abrirNota: AbrirNota;
  /** a nota cujo texto tinha uma senha, tirada antes de guardar */
  tirouSenha: string | null;
  abrirCofre: () => void;
  /** resposta parada: "Tentar de novo" */
  tentar?: () => void;
  /** os cartões de lembrete e tarefa */
  children?: React.ReactNode;
}) {
  const [aberta, setAberta] = useState(false);
  const notas = bloco.lembrancas.slice(0, 4).filter((l) => !esquecidos.has(l.episodio_id));
  const comNotas = notas.length > 0 && temMarca(bloco.texto) && !bloco.cursor;
  const rotulo = aberta
    ? `Esconder ${notas.length === 1 ? "a lembrança" : `as ${notas.length} lembranças`}`
    : `${notas.length} ${notas.length === 1 ? "lembrança" : "lembranças"} desta resposta`;
  return (
    <View style={{ gap: 8 }}>
      {!!bloco.trilha?.length && <Trilha itens={bloco.trilha} />}
      {bloco.etapa && !bloco.texto ? (
        <EtapaViva rotulo={bloco.etapa} demorando={bloco.demorando} />
      ) : (
        <TextoMarcado texto={bloco.texto} cursor={bloco.cursor} />
      )}
      {bloco.parada && (
        <View style={estilos.parada}>
          <T style={estilos.paradaTexto}>Você parou a resposta aqui.</T>
          {tentar && <Botao rotulo="Tentar de novo" tipo="secundario" onPress={tentar} />}
        </View>
      )}
      {children}
      {comNotas && (
        <Pressable
          accessibilityRole="button"
          aria-expanded={aberta}
          onPress={() => setAberta(!aberta)}
          style={estilos.chip}
        >
          <View style={estilos.chipMarca} />
          <T style={estilos.chipTexto}>{rotulo}</T>
        </Pressable>
      )}
      {comNotas && aberta && (
        <View style={{ gap: 12, marginTop: 4 }}>
          {notas.map((l) => (
            <View key={l.episodio_id} style={{ gap: 8 }}>
              <Nota nota={l.episodio_id} lembranca={corrigidas[l.episodio_id] ?? l} abrir={abrirNota} />
              {tirouSenha === l.episodio_id && <TireiASenha abrirCofre={abrirCofre} />}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

type AbrirNota = (nota: string, episodio: string, modo: ModoFolha) => void;

function Nota({ nota, lembranca: l, abrir }: { nota: string; lembranca: Lembranca; abrir: AbrirNota }) {
  const acao = (rotulo: string, modo: ModoFolha, tipo: "texto" | "texto-perigo" = "texto") => (
    <Btn
      rotulo={rotulo}
      tipo={tipo}
      style={{ paddingHorizontal: 8 }}
      onPress={() => abrir(nota, l.episodio_id, modo)}
    />
  );
  return (
    <View style={estilos.nota}>
      <T style={estilos.quando}>{`Você contou em ${dia(l.ocorreu_em)}`}</T>
      <T style={estilos.resumo}>{resumir(textoSabe(l.texto))}</T>
      <View style={{ flexDirection: "row", marginLeft: -8 }}>
        {acao("Ver", "ver")}
        {acao("Corrigir", "corrigir")}
        {acao("Esquecer", "esquecer", "texto-perigo")}
      </View>
    </View>
  );
}

function BlocoErro({ mensagem, tentar }: { mensagem: string; tentar?: () => void }) {
  const e = classificarErro(mensagem);
  const [forte, resto] =
    e.tipo === "sem-claude"
      ? ["Não encontrei o Claude no computador. ", "Rode claude no terminal do PC e entre na sua conta."]
      : e.tipo === "limite"
        ? [
            "A Alice não conseguiu responder. ",
            "O limite do seu plano do Claude acabou por agora. Sua mensagem ficou guardada.",
          ]
        : [
            "A Alice não conseguiu responder. ",
            `Sua mensagem ficou guardada. ${e.detalhe ? `Detalhe: ${e.detalhe}` : ""}`,
          ];
  return (
    <View style={estilos.erro} accessibilityRole="alert">
      <T style={{ lineHeight: 24 }}>
        <T style={{ fontFamily: fonte.sansForte }}>{forte}</T>
        {resto}
      </T>
      {tentar && <Botao rotulo="Tentar de novo" onPress={tentar} style={{ alignSelf: "flex-start", marginTop: 12 }} />}
    </View>
  );
}

const estilos = StyleSheet.create({
  cabecalho: {
    paddingTop: 8,
    paddingHorizontal: 8,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  voltar: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  titulo: { flex: 1, fontSize: 16, fontFamily: fonte.sansForte },
  fio: { paddingHorizontal: 18, paddingVertical: 20, gap: 20 },
  felipe: {
    alignSelf: "flex-end",
    maxWidth: 290,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 4,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  apagada: { backgroundColor: "transparent", borderStyle: "dashed", borderColor: cor.linhaForte },
  felipeTexto: { fontSize: 16, lineHeight: 24 },
  chip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 18,
    paddingHorizontal: 14,
    minHeight: 36,
  },
  parada: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  paradaTexto: { fontSize: 14, color: cor.nevoa },
  chipMarca: { width: 10, height: 10, borderRadius: 3, backgroundColor: cor.marca },
  chipTexto: { fontSize: 14, fontFamily: fonte.sansMedia },
  nota: { borderLeftWidth: 3, borderLeftColor: cor.marca, paddingLeft: 12, paddingVertical: 2 },
  quando: { fontSize: 13, color: cor.nevoa },
  resumo: { fontSize: 14, lineHeight: 21, marginTop: 2 },
  linkBtn: { minHeight: 32, justifyContent: "center", alignSelf: "flex-start" },
  link: { fontSize: 14, fontFamily: fonte.sansMedia, color: cor.ultramar, textDecorationLine: "underline" },
  fonte: {
    marginTop: 4,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 8,
    padding: 12,
  },
  erro: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderLeftWidth: 4,
    borderLeftColor: cor.apagar,
    borderRadius: 10,
    padding: 16,
  },
  rodape: {
    paddingTop: 10,
    paddingHorizontal: 12,
    backgroundColor: cor.papel,
    borderTopWidth: 1,
    borderTopColor: cor.linha,
  },
});
