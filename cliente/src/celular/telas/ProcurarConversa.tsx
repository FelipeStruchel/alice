/** Procurar conversa no celular. Quadros 12, 17 e 18. Sem o PC, só os nomes guardados aqui. */
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useBuscaDeConversas } from "../../comum/useConversas";
import {
  type Conversa,
  type ConversaAchada,
  dataCurta,
  FRASES_CONVERSAS,
  nomeDaConversa,
  procurarPeloNome,
  quantasConversas,
  ultimasAbertas,
  vezesQueAparece,
} from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Inicial } from "../componentes/frentes";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { useDasConversas } from "../conversas/contexto";
import { Marcas, NaoDeu, Ossos } from "../conversas/pecas";
import { cor, fonte } from "../tema";

type Props = {
  /** o que ele tinha escrito, quando volta de uma conversa */
  inicial?: string;
  voltar: () => void;
  abrir: (c: Conversa, q: string, mensagem?: number) => void;
  procurarNoSabe: (q: string) => void;
};

export function ProcurarConversa({ inicial = "", voltar, abrir, procurarNoSabe }: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { estado, canal } = conexao;
  const { api, lista, abertas, pcLigado } = useDasConversas();
  const [texto, setTexto] = useState(inicial);
  const q = texto.trim();
  const { achadas, demorando, erro, tentar } = useBuscaDeConversas(api, texto, pcLigado);
  const [ultimas] = useState(() => ultimasAbertas(lista ?? [], abertas));
  const peloNome = useMemo(() => (pcLigado ? [] : procurarPeloNome(lista ?? [], q)), [pcLigado, lista, q]);

  let miolo: React.ReactNode = null;
  if (!q) miolo = ultimas.length > 0 && <Achadas rotulo="Abertas por último" itens={ultimas} q="" abrir={abrir} />;
  else if (!pcLigado)
    miolo = peloNome.length ? (
      <Achadas rotulo={quantasConversas(peloNome.length)} itens={peloNome} q={q} abrir={abrir} />
    ) : (
      <Nada
        titulo="Nenhuma conversa tem esse nome"
        texto="Pode estar no que foi escrito. Procure de novo quando o PC ligar."
      />
    );
  else if (erro)
    miolo = (
      <View style={{ padding: 10 }}>
        <NaoDeu titulo={FRASES_CONVERSAS.naoProcurou} tentar={tentar} />
      </View>
    );
  else if (achadas?.itens.length)
    miolo = (
      <>
        <Achadas rotulo={quantasConversas(achadas.total)} itens={achadas.itens} q={achadas.q} abrir={abrir} />
        {achadas.total > achadas.itens.length && (
          <T style={s.cheia}>
            {`Mostrei as ${achadas.itens.length} primeiras. Escreva mais uma palavra para chegar mais perto.`}
          </T>
        )}
      </>
    );
  else if (demorando)
    miolo = (
      <View style={{ paddingHorizontal: 10 }}>
        <Ossos rotulo="Procurando" />
      </View>
    );
  else if (achadas)
    miolo = (
      <Nada
        titulo={`Nenhuma conversa tem "${achadas.q}"`}
        texto="Tente outra palavra, ou deixe que eu procure pelo sentido em tudo o que eu sei, incluindo o WhatsApp."
      >
        <Btn
          rotulo="Procurar no que a Alice sabe"
          onPress={() => procurarNoSabe(achadas.q)}
          style={{ alignSelf: "flex-start", marginTop: 6 }}
        />
      </Nada>
    );

  return (
    <Tela>
      <View style={s.topo}>
        <View style={s.campo}>
          <Desenho n="search" t={20} c={cor.nevoa} e={2} />
          <TextInput
            autoFocus
            value={texto}
            onChangeText={setTexto}
            accessibilityLabel="Procurar conversa"
            placeholder="Procurar conversa"
            placeholderTextColor={cor.nevoa}
            returnKeyType="search"
            autoCorrect={false}
            maxLength={200}
            style={s.entrada}
          />
          {!!texto && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Limpar"
              onPress={() => setTexto("")}
              style={s.limpar}
            >
              <Desenho n="x" t={18} c={cor.nevoa} e={2} />
            </Pressable>
          )}
        </View>
        <Pressable accessibilityRole="button" onPress={voltar} style={s.cancelar}>
          <T style={s.cancelarTexto}>Cancelar</T>
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.corpo}>
        <AvisoDoPc
          estado={estado}
          tentarAgora={() => canal.tentarAgora()}
          texto="Procuro só pelo nome das conversas. Para procurar no que foi escrito, preciso dele ligado."
          esperando="Procuro só pelo nome por enquanto."
          style={s.aviso}
        />
        {miolo}
      </ScrollView>
    </Tela>
  );
}

function Nada({ titulo, texto, children }: { titulo: string; texto: string; children?: React.ReactNode }) {
  return (
    <View accessibilityLiveRegion="polite" style={s.nada}>
      <T accessibilityRole="header" style={s.nadaTitulo}>
        {titulo}
      </T>
      <T style={s.nadaTexto}>{texto}</T>
      {children}
    </View>
  );
}

type Item = Conversa & Partial<Pick<ConversaAchada, "trecho" | "vezes" | "pela_frente">>;

function Achadas({ rotulo, itens, q, abrir }: { rotulo: string; itens: Item[]; q: string; abrir: Props["abrir"] }) {
  const agora = new Date();
  return (
    <>
      <T accessibilityRole="header" accessibilityLiveRegion="polite" style={s.rotulo}>
        {rotulo}
      </T>
      {itens.map((c) => (
        <Achada key={c.id} c={c} q={q} agora={agora} abrir={() => abrir(c, q, c.trecho?.mensagem_id)} />
      ))}
    </>
  );
}

function Achada({ c, q, agora, abrir }: { c: Item; q: string; agora: Date; abrir: () => void }) {
  const vezes = c.vezes ? vezesQueAparece(c as ConversaAchada) : null;
  const frente = c.pela_frente ? undefined : c.frentes?.[0];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={abrir}
      style={({ pressed }) => [s.achada, pressed && { backgroundColor: cor.linhaSuave }]}
    >
      <View style={s.linha}>
        {c.fixada && <Desenho n="alfinete" t={15} c={cor.nevoa} e={2} />}
        <T numberOfLines={1} style={s.nome}>
          <Marcas texto={nomeDaConversa(c)} q={q} />
        </T>
        <T style={s.data}>{dataCurta(c.atualizada_em, agora)}</T>
      </View>
      {c.trecho && (
        <T numberOfLines={3} style={s.trecho}>
          <T style={[s.trecho, { fontFamily: fonte.sansForte }]}>{c.trecho.papel === "felipe" ? "Você:" : "Alice:"}</T>{" "}
          <Marcas texto={c.trecho.texto} q={q} />
        </T>
      )}
      {(frente || vezes || c.pela_frente) && (
        <View style={s.pe}>
          {frente && (
            <View style={s.frente}>
              <Inicial inicial={frente.inicial} cor={frente.cor} tamanho={18} />
              <T style={s.frenteNome}>{frente.nome}</T>
            </View>
          )}
          {vezes && <T style={s.mais}>{vezes}</T>}
          {c.pela_frente && (
            <T style={s.mais}>
              {"Uma parte está na frente "}
              <Marcas texto={c.pela_frente} q={q} />
            </T>
          )}
        </View>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  topo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingTop: 8,
    paddingBottom: 10,
    paddingLeft: 16,
    paddingRight: 8,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  campo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
    paddingLeft: 12,
    borderWidth: 2,
    borderColor: cor.ultramar,
    borderRadius: 12,
    backgroundColor: cor.branco,
  },
  entrada: { flex: 1, minWidth: 0, minHeight: 44, padding: 0, color: cor.tinta, fontFamily: fonte.sans, fontSize: 16 },
  limpar: { width: 40, height: 44, alignItems: "center", justifyContent: "center" },
  cancelar: { width: 86, minHeight: 44, alignItems: "center", justifyContent: "center" },
  cancelarTexto: { color: cor.ultramar, fontFamily: fonte.sansForte },
  corpo: { padding: 6, paddingBottom: 24 },
  aviso: { marginHorizontal: 10, marginTop: 8, marginBottom: 6, paddingVertical: 13 },
  rotulo: {
    paddingTop: 10,
    paddingBottom: 4,
    paddingHorizontal: 14,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonte.sansForte,
    color: cor.nevoa,
  },
  achada: { paddingVertical: 11, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: cor.linha },
  linha: { flexDirection: "row", alignItems: "center", gap: 8 },
  nome: { flex: 1, fontSize: 16, lineHeight: 22, fontFamily: fonte.sansForte },
  data: { fontSize: 13, color: cor.nevoa },
  trecho: { fontSize: 15, lineHeight: 22.5, color: cor.apoio },
  pe: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 4, marginTop: 1 },
  frente: { flexDirection: "row", alignItems: "center", gap: 6 },
  frenteNome: { fontSize: 13, fontFamily: fonte.sansMedia, color: cor.apoio },
  mais: { fontSize: 13, color: cor.nevoa },
  cheia: { paddingVertical: 12, paddingHorizontal: 14, fontSize: 13, lineHeight: 19, color: cor.nevoa },
  nada: { paddingVertical: 24, paddingHorizontal: 14, gap: 8 },
  nadaTitulo: { fontSize: 17, lineHeight: 22, fontFamily: fonte.sansForte },
  nadaTexto: { fontSize: 15, lineHeight: 23, color: cor.apoio },
});
