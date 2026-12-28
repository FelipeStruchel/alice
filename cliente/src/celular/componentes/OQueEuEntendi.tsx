/**
 * O que eu entendi no celular (quadro "Celular: primeira conversa e o que eu entendi", aprovado em 21/12/2026): o
 * mesmo cartão do PC, com os 3 primeiros itens e "Ver mais". Trazer o arquivo de outro assistente fica no PC.
 */
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import type { ApiAlice } from "../../nucleo/api";
import {
  botaoGuardar,
  type CartaoEntendi,
  escolhidos,
  paraConferir,
  TEXTOS_ENTENDI as TX,
  textoAdiada,
  textoAndamento,
  textoGuardadas,
  textoVazia,
} from "../../nucleo/entendi";
import type { Passos } from "../../nucleo/primeirosPassos";
import { cor, fonte } from "../tema";
import { Botao, T } from "./base";
import { Caixa } from "./frentes";

const PRIMEIROS = 3;

type Props = {
  api: ApiAlice;
  cartao: CartaoEntendi;
  aoMudar: (c: CartaoEntendi) => void;
  irPara: (p: keyof Passos) => void;
};

export function OQueEuEntendiCelular({ api, cartao: c, aoMudar, irPara }: Props) {
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(
    () => new Set(c.itens.filter((i) => i.marcado).map((i) => i.id)),
  );
  const [vistos, setVistos] = useState(c.itens);
  if (vistos !== c.itens && vistos.length === 0 && c.itens.length > 0) {
    setVistos(c.itens);
    setMarcados(new Set(c.itens.filter((i) => i.marcado).map((i) => i.id)));
  }
  const [correcoes, setCorrecoes] = useState<ReadonlyMap<string, string>>(new Map());
  const [editando, setEditando] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState("");
  const [todos, setTodos] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");

  // A escolha do arquivo de outro assistente só existe no PC.
  if (c.tipo === "arquivo" && (c.fase === "escolher" || c.fase === "nao_reconheci")) return null;

  async function fazer(p: Promise<CartaoEntendi>) {
    setOcupado(true);
    setErro("");
    try {
      aoMudar(await p);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  if (c.fase === "guardada") return <T style={estilos.guardei}>{textoGuardadas(c.guardadas, c.corrigidas)}</T>;

  const topo = (badge?: string) => (
    <View style={estilos.topo}>
      <T accessibilityRole="header" style={estilos.titulo}>
        {TX.titulo}
      </T>
      {badge ? <T style={estilos.badge}>{badge}</T> : null}
    </View>
  );
  const linkTexto = (rotulo: string, aoTocar: () => void, leve = false) => (
    <Pressable accessibilityRole="button" onPress={aoTocar} disabled={ocupado} style={estilos.textoBotao}>
      <T style={[estilos.textoBotaoRotulo, leve && estilos.verMais]}>{rotulo}</T>
    </Pressable>
  );
  const mensagemErro = erro ? (
    <T accessibilityRole="alert" style={estilos.erro}>
      {erro}
    </T>
  ) : null;

  let miolo: React.ReactNode;
  if (c.fase === "lendo") {
    miolo = (
      <>
        {topo()}
        <T accessibilityRole="text" style={estilos.lendo}>
          {textoAndamento(c.andamento)}
        </T>
        <T style={estilos.nota}>{c.tipo === "arquivo" ? TX.lendo_arquivo_nota : TX.lendo_nota}</T>
      </>
    );
  } else if (c.fase === "nada") {
    miolo = (
      <>
        {topo()}
        <T style={estilos.texto}>{TX.nada}</T>
        <T style={estilos.nota}>{TX.nada_nota}</T>
        <View style={{ gap: 8, marginTop: 10 }}>
          <Botao tipo="secundario" rotulo="Ligar o WhatsApp" onPress={() => irPara("whatsapp")} />
          <Botao tipo="secundario" rotulo="Conectar a Agenda" onPress={() => irPara("agenda")} />
        </View>
      </>
    );
  } else if (c.fase === "vazia") {
    miolo = (
      <>
        {topo()}
        <T style={estilos.texto}>{textoVazia(c)}</T>
        <T style={estilos.nota}>{TX.vazia_nota}</T>
      </>
    );
  } else if (c.fase === "erro") {
    miolo = (
      <>
        <View style={estilos.topo}>
          <T accessibilityRole="header" style={estilos.titulo}>
            {TX.erro_titulo}
          </T>
        </View>
        <T accessibilityRole="alert" style={estilos.texto}>
          {TX.erro}
        </T>
        {mensagemErro}
        <Botao
          tipo="secundario"
          rotulo="Tentar de novo"
          disabled={ocupado}
          onPress={() => fazer(api.acaoEntendi(c.id, "tentar"))}
          style={{ marginTop: 10 }}
        />
      </>
    );
  } else if (c.fase === "adiada") {
    miolo = (
      <>
        {topo(paraConferir(c.itens.length))}
        <T style={estilos.texto}>{textoAdiada(c.itens.length)}</T>
        <Botao
          tipo="secundario"
          rotulo="Conferir agora"
          disabled={ocupado}
          onPress={() => fazer(api.acaoEntendi(c.id, "reabrir"))}
          style={{ marginTop: 10 }}
        />
      </>
    );
  } else {
    const n = c.itens.filter((i) => marcados.has(i.id)).length;
    const mostrar = todos ? c.itens : c.itens.slice(0, PRIMEIROS);
    const resto = c.itens.length - mostrar.length;
    miolo = (
      <>
        {topo(paraConferir(c.itens.length))}
        {c.aviso ? <T style={estilos.aviso}>{TX.aviso}</T> : null}
        <T style={estilos.nota}>{TX.so_marcado_curto}</T>
        <View style={{ marginTop: 4 }}>
          {mostrar.map((i) => {
            const marcado = marcados.has(i.id);
            const texto = correcoes.get(i.id) ?? i.texto;
            const alternar = () =>
              setMarcados((s) => {
                const r = new Set(s);
                if (r.has(i.id)) r.delete(i.id);
                else r.add(i.id);
                return r;
              });
            return (
              <View key={i.id} style={estilos.item}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: marcado }}
                  accessibilityLabel={editando === i.id ? "Guardar a correção" : `Guardar: ${texto}`}
                  onPress={alternar}
                  style={estilos.caixa}
                >
                  <Caixa marcada={marcado} />
                </Pressable>
                <View style={{ flex: 1, gap: 2 }}>
                  {editando === i.id ? (
                    <>
                      <T style={estilos.origem}>{i.origem}</T>
                      <TextInput
                        accessibilityLabel="Correção"
                        value={rascunho}
                        onChangeText={setRascunho}
                        multiline
                        maxLength={500}
                        autoFocus
                        style={estilos.entrada}
                      />
                      <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
                        <Botao
                          rotulo="Salvar a correção"
                          disabled={!rascunho.trim()}
                          onPress={() => {
                            setCorrecoes((m) => new Map(m).set(i.id, rascunho.trim()));
                            setMarcados((s) => new Set(s).add(i.id));
                            setEditando(null);
                          }}
                          style={{ flex: 1 }}
                        />
                        <Botao tipo="secundario" rotulo="Cancelar" onPress={() => setEditando(null)} />
                      </View>
                    </>
                  ) : (
                    <>
                      <T style={estilos.frase}>{texto}</T>
                      <T style={estilos.origem}>{i.origem}</T>
                    </>
                  )}
                </View>
                {editando !== i.id ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setRascunho(texto);
                      setEditando(i.id);
                    }}
                    style={estilos.corrigir}
                  >
                    <T style={estilos.corrigirTexto}>Corrigir</T>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
        {resto > 0 ? linkTexto(`Ver mais ${resto}`, () => setTodos(true), true) : null}
        {mensagemErro}
        <Botao
          rotulo={botaoGuardar(n)}
          disabled={ocupado || n === 0 || editando !== null}
          onPress={() => fazer(api.guardarEntendi(c.id, escolhidos(c.itens, marcados, correcoes)))}
          style={{ marginTop: 4 }}
        />
        {linkTexto("Agora não", () => fazer(api.acaoEntendi(c.id, "adiar")))}
      </>
    );
  }
  return (
    <View style={{ gap: 14 }}>
      {c.fase === "pronta" && c.lido ? <T style={estilos.fala}>{`${c.lido}. Confere antes de eu guardar?`}</T> : null}
      <View style={estilos.cartao} accessibilityLabel={TX.titulo}>
        {miolo}
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  fala: { fontFamily: fonte.serif, fontSize: 18, lineHeight: 29, color: cor.tinta },
  cartao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderLeftWidth: 4,
    borderLeftColor: cor.marca,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  topo: { flexDirection: "row", alignItems: "center", gap: 8 },
  titulo: { fontSize: 15, fontFamily: fonte.sansForte },
  badge: {
    backgroundColor: "#E6E7FB",
    color: "#2A2EB0",
    borderRadius: 6,
    paddingVertical: 2,
    paddingHorizontal: 9,
    fontSize: 13,
    fontFamily: fonte.sansForte,
    overflow: "hidden",
  },
  texto: { marginTop: 8, fontSize: 15, lineHeight: 22, color: cor.apoio },
  nota: { marginTop: 6, fontSize: 13, lineHeight: 19, color: cor.nevoa },
  aviso: { marginTop: 6, fontSize: 15, lineHeight: 21, color: cor.apoio, fontFamily: fonte.sansMedia },
  lendo: { marginTop: 10, fontSize: 15, lineHeight: 21, color: cor.apoio, fontFamily: fonte.sansMedia },
  item: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: cor.linhaSuave,
  },
  caixa: {
    minWidth: 44,
    minHeight: 44,
    marginLeft: -11,
    marginTop: -11,
    alignItems: "center",
    justifyContent: "center",
  },
  frase: { fontSize: 15, lineHeight: 22 },
  origem: { fontSize: 12, color: cor.nevoa },
  corrigir: { minHeight: 44, paddingLeft: 4, justifyContent: "flex-start" },
  corrigirTexto: { color: cor.ultramar, fontSize: 14, textDecorationLine: "underline" },
  entrada: {
    marginTop: 6,
    borderWidth: 2,
    borderColor: cor.ultramar,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    fontSize: 16,
    lineHeight: 24,
    color: cor.tinta,
    fontFamily: fonte.sans,
  },
  textoBotao: { minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: 4 },
  textoBotaoRotulo: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansForte },
  verMais: { fontSize: 14, fontFamily: fonte.sansMedia },
  erro: { marginTop: 8, fontSize: 14, color: "#7A1A14" },
  guardei: { fontSize: 15, lineHeight: 22, color: cor.apoio },
});
