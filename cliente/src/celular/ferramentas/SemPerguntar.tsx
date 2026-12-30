/** Celular: Conectores › Sem perguntar, a lista do que ele liberou, com Tirar. */
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { iconeDaFerramenta, type RegraDela, voltaAPerguntar } from "../../nucleo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { BarraDesfazer } from "../componentes/lembretes";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor } from "../tema";
import { Abrindo, f, NaoAbriu, Topo, Vazio } from "./pecas";

export function SemPerguntar({ voltar }: { voltar: () => void }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [regras, setRegras] = useState<RegraDela[] | null>(null);
  const [erro, setErro] = useState(false);
  const [tirada, setTirada] = useState<RegraDela | null>(null);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;

  const fazer = useCallback(async (acao: () => Promise<{ regras: RegraDela[] }>) => {
    try {
      setRegras((await acao()).regras);
      setErro(false);
      return true;
    } catch {
      setErro(true);
      return false;
    }
  }, []);
  useEffect(() => {
    if (pcLigado) fazer(() => api.regrasDela());
  }, [api, pcLigado, fazer]);
  useEffect(() => {
    if (!tirada) return;
    const t = setTimeout(() => setTirada(null), 12_000);
    return () => clearTimeout(t);
  }, [tirada]);

  return (
    <Tela>
      <Topo volta="Conectores" titulo="Sem perguntar" aoVoltar={voltar} />
      <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} texto="A lista abre quando ele ligar." />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 80, paddingTop: 6 }}>
        {erro ? (
          <NaoAbriu
            texto="**Não consegui abrir a lista.** Ela continua valendo do jeito que estava."
            tentar={() => fazer(() => api.regrasDela())}
          />
        ) : !regras ? (
          pcLigado && <Abrindo />
        ) : !regras.length ? (
          <Vazio
            titulo="Por enquanto, ela pergunta sempre"
            texto="Quando um pedido se repetir, aparece nele a opção “Não perguntar mais”. O que você marcar fica listado aqui."
          />
        ) : (
          regras.map((r, i) => (
            <View key={r.id} style={[f.linha, i < regras.length - 1 && f.divisa]}>
              <View style={{ marginTop: 1 }}>
                <Desenho n={iconeDaFerramenta(r.icone)} t={22} c={cor.apoio} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <T style={f.linhaTitulo}>{r.texto}</T>
                <T style={f.linhaSub}>{r.titulo}</T>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Tirar: ${r.texto}`}
                style={f.tirar}
                onPress={async () => {
                  if (await fazer(() => api.tirarRegra(r.id))) setTirada(r);
                }}
              >
                <T style={f.tirarTexto}>Tirar</T>
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>
      {tirada && (
        <BarraDesfazer
          barra={{ texto: voltaAPerguntar(tirada), acao: "desfazer" }}
          aoDesfazer={() => {
            const r = tirada;
            setTirada(null);
            fazer(() => api.voltarRegra(r.id));
          }}
        />
      )}
    </Tela>
  );
}
