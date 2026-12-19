import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { classificarErro } from "../../nucleo/erros";
import { dia, resumir } from "../../nucleo/formatos";
import { temMarca } from "../../nucleo/marcado";
import type { EventoResposta, Lembranca } from "../../nucleo/tipos";
import { lerAjustes } from "../armazenamento";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Botao, T, TextoMarcado } from "../componentes/base";
import { Compositor } from "../componentes/Compositor";
import { Voltar } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { confirmarComDigital } from "../digital";
import { cor, fonte } from "../tema";

type Bloco =
  | { tipo: "felipe"; chave: number; texto: string }
  | { tipo: "alice"; chave: number; texto: string; lembrancas: Lembranca[]; cursor: boolean }
  | { tipo: "erro"; chave: number; mensagem: string };

let n = 1;

type Props = {
  id: string | null;
  titulo?: string;
  primeira?: string;
  voltar: () => void;
  aoCriar: (id: string) => void;
};

export function Conversa({ id, titulo: tituloInicial, primeira, voltar, aoCriar }: Props) {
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
              ? { tipo: "felipe", chave: n++, texto: m.texto }
              : { tipo: "alice", chave: n++, texto: m.texto, lembrancas: m.lembrancas ?? [], cursor: false },
          ),
        );
        if (!tituloInicial && ms[0]) setTitulo(ms[0].texto.slice(0, 60));
      })
      .catch((e) => setBlocos([{ tipo: "erro", chave: n++, mensagem: (e as Error).message }]));
  }, [api, idInicial, tituloInicial]);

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
          { tipo: "alice", chave: k, texto: "", lembrancas: [], cursor: true },
        ]);
        let acumulado = "";
        let erro: string | null = null;
        const muda = (f: (b: Extract<Bloco, { tipo: "alice" }>) => Partial<Bloco>) =>
          setBlocos((bs) => bs.map((b) => (b.chave === k && b.tipo === "alice" ? ({ ...b, ...f(b) } as Bloco) : b)));
        try {
          const fluxo: AsyncIterable<EventoResposta> = reenviar
            ? api.reenviar(cid.current)
            : api.responder(cid.current, texto);
          for await (const ev of fluxo) {
            if (ev.tipo === "lembrancas") muda(() => ({ lembrancas: ev.itens }));
            else if (ev.tipo === "texto") {
              acumulado += ev.texto;
              const t = acumulado;
              muda(() => ({ texto: t }));
            } else if (ev.tipo === "erro") erro = ev.mensagem;
          }
        } catch (e) {
          erro = erro || (e as Error).message;
        }
        const final = acumulado;
        setBlocos((bs) => {
          let r = bs.map((b) => (b.chave === k && b.tipo === "alice" ? { ...b, texto: final, cursor: false } : b));
          if (erro !== null) {
            if (!final) r = r.filter((b) => b.chave !== k);
            r = [...r, { tipo: "erro", chave: n++, mensagem: erro }];
          }
          return r;
        });
      } catch (e) {
        setBlocos((bs) => [...bs, { tipo: "erro", chave: n++, mensagem: (e as Error).message }]);
      } finally {
        setEnviando(false);
      }
    },
    [api, aoCriar, enviando],
  );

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
        {blocos.map((b) =>
          b.tipo === "felipe" ? (
            <View key={b.chave} style={estilos.felipe}>
              <T style={estilos.felipeTexto}>{b.texto}</T>
            </View>
          ) : b.tipo === "alice" ? (
            <BlocoAlice key={b.chave} bloco={b} esquecidos={esquecidos} esquecer={esquecer} />
          ) : (
            <BlocoErro key={b.chave} mensagem={b.mensagem} tentar={pcLigado ? () => enviar("", true) : undefined} />
          ),
        )}
      </ScrollView>
      <View style={[estilos.rodape, { paddingBottom: Math.max(baixo, 12) + 8 }]}>
        <Compositor aoEnviar={enviar} ocupado={enviando} desligado={!pcLigado} />
      </View>
    </Tela>
  );
}

function BlocoAlice({
  bloco,
  esquecidos,
  esquecer,
}: {
  bloco: Extract<Bloco, { tipo: "alice" }>;
  esquecidos: ReadonlySet<string>;
  esquecer: (l: Lembranca) => void;
}) {
  const [aberta, setAberta] = useState(false);
  const notas = bloco.lembrancas.slice(0, 4).filter((l) => !esquecidos.has(l.episodio_id));
  const comNotas = notas.length > 0 && temMarca(bloco.texto) && !bloco.cursor;
  const rotulo = aberta
    ? `Esconder ${notas.length === 1 ? "a lembrança" : `as ${notas.length} lembranças`}`
    : `${notas.length} ${notas.length === 1 ? "lembrança" : "lembranças"} desta resposta`;
  return (
    <View style={{ gap: 8 }}>
      <TextoMarcado texto={bloco.texto} cursor={bloco.cursor} />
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
