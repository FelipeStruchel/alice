/** Em Avisos, no celular, o que está para vencer no cofre: trocar agora ou mudar a data. */
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ate, avisoDoCofre, type ItemAberto, type ItemCofre } from "../../nucleo";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { f } from "../ferramentas/pecas";
import { cor, fonte } from "../tema";
import { MudarValidade, TrocarSegredo } from "./Escrever";
import { usePareado } from "./pecas";

export function AvisosDoCofre({ abrirItem }: { abrirItem: (id: string) => void }) {
  const { api, pcLigado } = usePareado();
  const [itens, setItens] = useState<ItemCofre[]>([]);
  const [aberta, setAberta] = useState<{ o: "trocar" | "data"; i: ItemCofre } | null>(null);
  const carregar = useCallback(() => {
    api.avisosDoCofre().then(setItens, () => {});
  }, [api]);
  useEffect(() => {
    if (pcLigado) carregar();
  }, [pcLigado, carregar]);
  const fechar = () => setAberta(null);
  const pronto = (_: ItemAberto) => {
    fechar();
    carregar();
  };
  if (!itens.length) return null;
  return (
    <View>
      <T accessibilityRole="header" style={s.grupo}>{`Do cofre · ${itens.length}`}</T>
      <View style={s.lista}>
        {itens.map((i, n) => {
          const a = avisoDoCofre(i);
          return (
            <View key={i.id} style={[s.linha, n > 0 && s.divisa]}>
              <Pressable accessibilityRole="button" onPress={() => abrirItem(i.id)} style={s.cima}>
                <T style={s.titulo}>{a.titulo}</T>
                {i.vence_em && <T style={s.quando}>{ate(i.vence_em)}</T>}
              </Pressable>
              <T style={f.pequeno}>{a.texto}</T>
              <View style={[f.botoes, { marginTop: 8 }]}>
                {a.troca && (
                  <Btn
                    rotulo={i.tipo === "login" ? "Trocar a senha" : "Trocar a chave"}
                    tipo={i.situacao === "venceu" ? "primario" : "secundario"}
                    disabled={!pcLigado}
                    style={s.botao}
                    onPress={() => setAberta({ o: "trocar", i })}
                  />
                )}
                <Btn
                  rotulo="Mudar a data"
                  tipo={a.troca ? "texto" : "secundario"}
                  disabled={!pcLigado}
                  style={s.botao}
                  onPress={() => setAberta({ o: "data", i })}
                />
              </View>
            </View>
          );
        })}
      </View>
      {aberta?.o === "trocar" && <TrocarSegredo api={api} item={aberta.i} aoFechar={fechar} aoTrocar={pronto} />}
      {aberta?.o === "data" && <MudarValidade api={api} item={aberta.i} aoFechar={fechar} aoMudar={pronto} />}
    </View>
  );
}

const s = StyleSheet.create({
  grupo: {
    fontSize: 14,
    fontFamily: fonte.sansForte,
    color: cor.apoio,
    marginTop: 20,
    marginBottom: 8,
    marginHorizontal: 4,
  },
  lista: { backgroundColor: cor.branco, borderWidth: 1, borderColor: cor.linha, borderRadius: 14 },
  linha: { paddingVertical: 14, paddingHorizontal: 16 },
  divisa: { borderTopWidth: 1, borderTopColor: cor.linha },
  cima: { flexDirection: "row", alignItems: "baseline", gap: 10 },
  titulo: { flex: 1, fontSize: 16, lineHeight: 21.6, fontFamily: fonte.sansForte },
  quando: { fontSize: 14, color: cor.nevoa },
  botao: { paddingHorizontal: 16 },
});
