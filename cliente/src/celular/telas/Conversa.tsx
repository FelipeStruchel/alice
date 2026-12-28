import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RespostaAoVivo, ROTULO_INICIAL } from "../../nucleo/aoVivo";
import type { CartaoEntendi } from "../../nucleo/entendi";
import { classificarErro } from "../../nucleo/erros";
import { dia, resumir } from "../../nucleo/formatos";
import type { CartaoAlice } from "../../nucleo/lembretes";
import { temMarca } from "../../nucleo/marcado";
import type { Passos } from "../../nucleo/primeirosPassos";
import type { EventoResposta, Lembranca } from "../../nucleo/tipos";
import { lerAjustes } from "../armazenamento";
import { EtapaViva, Trilha, useMenosMovimento } from "../componentes/AoVivo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Botao, T, TextoMarcado } from "../componentes/base";
import { CartaoDaAlice, QuerAvisoAqui } from "../componentes/CartaoDaAlice";
import { Compositor } from "../componentes/Compositor";
import { Voltar } from "../componentes/icones";
import { OQueEuEntendiCelular } from "../componentes/OQueEuEntendi";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { confirmarComDigital } from "../digital";
import { useLembretes } from "../lembretes";
import { cor, fonte } from "../tema";

type Bloco =
  | { tipo: "felipe"; chave: number; texto: string; mid?: number }
  | {
      tipo: "alice";
      chave: number;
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
  voltar: () => void;
  aoCriar: (id: string) => void;
  irPara?: (p: keyof Passos) => void;
  verAvisos: (lembrete?: string) => void;
  verAprovacoes: () => void;
};

export function Conversa({
  id,
  titulo: tituloInicial,
  primeira,
  voltar,
  aoCriar,
  irPara,
  verAvisos,
  verAprovacoes,
}: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [blocos, setBlocos] = useState<Bloco[]>([]);
  const [titulo, setTitulo] = useState(tituloInicial ?? "Conversa nova");
  const [enviando, setEnviando] = useState(false);
  const [esquecidos, setEsquecidos] = useState<ReadonlySet<string>>(new Set());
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
              ? { tipo: "felipe", chave: n++, texto: m.texto, mid: m.id }
              : {
                  tipo: "alice",
                  chave: n++,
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

  const esquecer = useCallback(
    async (l: Lembranca) => {
      const sim = await new Promise<boolean>((ok) =>
        Alert.alert(
          "Esquecer esta lembrança?",
          `“${l.texto}”\n\nApago o trecho da memória e não guardo de novo, mesmo que você repita. Não dá para desfazer.`,
          [
            { text: "Manter", style: "cancel", onPress: () => ok(false) },
            { text: "Esquecer", style: "destructive", onPress: () => ok(true) },
          ],
          { cancelable: true, onDismiss: () => ok(false) },
        ),
      );
      if (!sim) return;
      if ((await lerAjustes()).digital && !(await confirmarComDigital("Confirme para esquecer a lembrança"))) return;
      try {
        await api.esquecer(l.episodio_id);
        setEsquecidos((s) => new Set(s).add(l.episodio_id));
      } catch (e) {
        Alert.alert("Não consegui esquecer", (e as Error).message);
      }
    },
    [api],
  );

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
        onContentSizeChange={() => rolagem.current?.scrollToEnd({ animated: false })}
        keyboardShouldPersistTaps="handled"
      >
        {blocos.map((b) => {
          if (b.tipo === "felipe") {
            ultimaDele = b.mid;
            return (
              <View key={b.chave} style={estilos.felipe}>
                <T style={estilos.felipeTexto}>{b.texto}</T>
              </View>
            );
          }
          if (b.tipo !== "alice")
            return (
              <BlocoErro key={b.chave} mensagem={b.mensagem} tentar={pcLigado ? () => enviar("", true) : undefined} />
            );
          const aqui = b.cursor ? [] : cartoes.filter((c) => c.depois_de !== null && c.depois_de === ultimaDele);
          return (
            <View key={b.chave} style={{ gap: 14 }}>
              <BlocoAlice
                bloco={b}
                esquecidos={esquecidos}
                esquecer={esquecer}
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
      <View style={[estilos.rodape, { paddingBottom: Math.max(baixo, 12) + 8 }]}>
        <Compositor aoEnviar={enviar} ocupado={enviando} desligado={!pcLigado} aoParar={parar} />
      </View>
    </Tela>
  );
}

function BlocoAlice({
  bloco,
  esquecidos,
  esquecer,
  tentar,
  children,
}: {
  bloco: Extract<Bloco, { tipo: "alice" }>;
  esquecidos: ReadonlySet<string>;
  esquecer: (l: Lembranca) => void;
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
            <Nota key={l.episodio_id} lembranca={l} esquecer={esquecer} />
          ))}
        </View>
      )}
    </View>
  );
}

function Nota({ lembranca: l, esquecer }: { lembranca: Lembranca; esquecer: (l: Lembranca) => void }) {
  const [fonteAberta, setFonteAberta] = useState(false);
  return (
    <View style={estilos.nota}>
      <T style={estilos.quando}>{`Você contou em ${dia(l.ocorreu_em)}`}</T>
      <T style={estilos.resumo}>{resumir(l.texto)}</T>
      <Pressable accessibilityRole="button" onPress={() => setFonteAberta(!fonteAberta)} style={estilos.linkBtn}>
        <T style={estilos.link}>{fonteAberta ? "Fechar" : "Ver o que você disse"}</T>
      </Pressable>
      {fonteAberta && (
        <View style={estilos.fonte}>
          <T style={estilos.resumo}>{`“${l.texto}”`}</T>
          <Pressable accessibilityRole="button" onPress={() => esquecer(l)} style={estilos.linkBtn}>
            <T style={[estilos.link, { color: cor.apagar }]}>Esquecer isto</T>
          </Pressable>
        </View>
      )}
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
