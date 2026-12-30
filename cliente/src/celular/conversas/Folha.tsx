/** A folha de uma conversa: fixar, mudar de lugar, renomear e, dentro dela, procurar. Quadros 14, 16 e 18. */
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { useNome } from "../../comum/useNome";
import { type Conversa, FRASES_CONVERSAS, LETRAS_DO_NOME, type NomeDesenho, nomeDaConversa } from "../../nucleo";
import { Onda } from "../componentes/AoVivo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Alerta, Folha as FolhaQueSobe, l } from "../componentes/lembretes";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";
import { useDasConversas } from "./contexto";

type Props = {
  c: Conversa;
  modo: "acoes" | "renomear";
  procurarNela?: () => void;
  aoFechar: () => void;
};

export function Folha({ c, modo: inicial, procurarNela, aoFechar }: Props) {
  const [modo, setModo] = useState(inicial);
  const titulo = modo === "acoes" ? nomeDaConversa(c) : "Renomear";
  return (
    <FolhaQueSobe titulo={titulo} aoFechar={aoFechar}>
      <T accessibilityRole="header" style={l.folhaTitulo}>
        {titulo}
      </T>
      {modo === "acoes" ? (
        <Acoes c={c} renomear={() => setModo("renomear")} procurarNela={procurarNela} aoFechar={aoFechar} />
      ) : (
        <Renomear c={c} aoFechar={aoFechar} />
      )}
    </FolhaQueSobe>
  );
}

function Acoes({
  c,
  renomear,
  procurarNela,
  aoFechar,
}: Pick<Props, "c" | "procurarNela" | "aoFechar"> & { renomear: () => void }) {
  const { lista, pcLigado, porNoAlto, tirarDoAlto, mover } = useDasConversas();
  const fixadas = (lista ?? []).filter((x) => x.fixada);
  const i = fixadas.findIndex((x) => x.id === c.id);
  const fechando = (f: () => void) => () => {
    aoFechar();
    f();
  };
  const opcoes: Opcao[] = [
    i < 0
      ? {
          icone: "alfinete",
          texto: "Fixar no alto",
          diz: pcLigado ? "Fica sempre no começo da lista, aqui e no PC" : undefined,
          fazer: fechando(() => porNoAlto(c)),
        }
      : { icone: "x", texto: "Tirar das fixadas", fazer: fechando(() => tirarDoAlto(c)) },
    ...(i > 0 ? [{ icone: "up" as const, texto: "Mover para cima", fazer: fechando(() => mover(c, i - 1)) }] : []),
    ...(i >= 0 && i < fixadas.length - 1
      ? [{ icone: "down" as const, texto: "Mover para baixo", fazer: fechando(() => mover(c, i + 1)) }]
      : []),
    { icone: "pen", texto: "Renomear", fazer: renomear },
  ];
  // procurar aqui dentro não depende do PC: a conversa já está na tela
  const procurar: Opcao[] = procurarNela
    ? [{ icone: "search", texto: "Procurar nesta conversa", fazer: fechando(procurarNela), semPc: true }]
    : [];
  const todas = [...opcoes, ...procurar];
  return (
    <>
      <View>
        {todas.map((o, k) => (
          <LinhaDaOpcao key={o.texto} o={o} ultima={k === todas.length - 1} desligada={!pcLigado && !o.semPc} />
        ))}
      </View>
      {!pcLigado && <T style={s.semPc}>Para mudar a lista, preciso do PC de casa ligado.</T>}
    </>
  );
}

type Opcao = { icone: NomeDesenho; texto: string; diz?: string; fazer: () => void; semPc?: boolean };
function LinhaDaOpcao({ o, ultima, desligada }: { o: Opcao; ultima: boolean; desligada: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={desligada}
      onPress={o.fazer}
      style={[s.opcao, ultima && { borderBottomWidth: 0 }, desligada && { opacity: 0.45 }]}
    >
      <Desenho n={o.icone} t={24} c={cor.ultramar} />
      <View style={{ flex: 1, gap: 2 }}>
        <T style={s.opcaoTexto}>{o.texto}</T>
        {o.diz && <T style={s.opcaoDiz}>{o.diz}</T>}
      </View>
    </Pressable>
  );
}

function Renomear({ c, aoFechar }: { c: Conversa; aoFechar: () => void }) {
  const { api, darNome } = useDasConversas();
  const conexao = useConexao();
  const n = useNome(api, c, (titulo) => darNome(c, titulo));
  const campo = useRef<React.ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    // a folha termina de subir antes do teclado
    const t = setTimeout(() => campo.current?.focus(), 250);
    return () => clearTimeout(t);
  }, []);
  const estado = conexao.fase === "pareado" ? conexao.estado : null;
  const semPc =
    estado?.tipo === "pronto" && estado.pcLigado
      ? null
      : estado?.tipo === "pronto"
        ? "o PC de casa desligou"
        : "a conexão com o PC caiu";
  const salvar = async () => {
    if (await n.salvar()) aoFechar();
  };
  const link = (rotulo: string, fazer: () => void) => (
    <Pressable accessibilityRole="button" onPress={fazer} style={s.link}>
      <T style={s.linkTexto}>{rotulo}</T>
    </Pressable>
  );
  return (
    <>
      <TextInput
        ref={campo}
        value={n.valor}
        onChangeText={n.mudar}
        accessibilityLabel="Nome da conversa"
        maxLength={LETRAS_DO_NOME}
        returnKeyType="done"
        onSubmitEditing={salvar}
        style={s.campo}
      />
      {n.dela === "pensando" ? (
        <View accessibilityLiveRegion="polite" style={s.pensando}>
          <Onda />
          <T style={s.pensandoTexto}>{FRASES_CONVERSAS.pensando}</T>
        </View>
      ) : n.aviso?.erro ? (
        <Alerta texto={semPc ? `Não consegui salvar: ${semPc}. O seu texto continua aqui.` : n.aviso.texto} />
      ) : n.aviso ? (
        <T accessibilityLiveRegion="polite" style={s.dica}>
          {n.aviso.texto}
        </T>
      ) : (
        <View style={{ flexDirection: "row", gap: 18 }}>
          {n.dela === "deu" ? (
            <>
              {link("Pedir outro", n.pedir)}
              {link("Voltar ao que estava", n.voltar)}
            </>
          ) : (
            link("Pedir um nome para a Alice", n.pedir)
          )}
        </View>
      )}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Btn rotulo="Cancelar" tipo="secundario" onPress={aoFechar} style={{ flex: 1 }} />
        <Btn
          rotulo={n.naoSalvou ? "Tentar de novo" : "Salvar"}
          disabled={!n.podeSalvar}
          onPress={salvar}
          style={{ flex: 1 }}
        />
      </View>
    </>
  );
}

const s = StyleSheet.create({
  opcao: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 15,
    paddingHorizontal: 2,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  opcaoTexto: { fontSize: 17, fontFamily: fonte.sansForte },
  opcaoDiz: { fontSize: 14, lineHeight: 20, color: cor.nevoa },
  semPc: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
  campo: {
    minHeight: 50,
    borderWidth: 2,
    borderColor: cor.ultramar,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: cor.branco,
    color: cor.tinta,
    fontFamily: fonte.sans,
    fontSize: 17,
  },
  link: { minHeight: 44, justifyContent: "center", marginVertical: -10 },
  linkTexto: {
    fontSize: 15,
    fontFamily: fonte.sansMedia,
    color: cor.ultramar,
    textDecorationLine: "underline",
  },
  pensando: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 32 },
  pensandoTexto: { fontSize: 15, fontFamily: fonte.sansMedia, color: cor.apoio },
  dica: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
});
