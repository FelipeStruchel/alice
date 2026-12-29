/** O arquivo que vai junto de uma mensagem que espera em Aprovações: o nome, se mudou depois do pedido, e Ver. */
import { StyleSheet, View } from "react-native";
import { type ArquivoDoPedido, detalheNoPedido } from "../../nucleo";
import { T } from "../componentes/base";
import { Ligacao } from "../componentes/sabe";
import { cor, fonte } from "../tema";
import { useAcoesDoArquivo } from "./contexto";
import { Folhinha } from "./pecas";

export function ArquivoNoPedido({ a }: { a: ArquivoDoPedido }) {
  const acoes = useAcoesDoArquivo({ id: a.id, nome: a.nome, tamanho: a.tamanho ?? 0, mudado_em: a.mudado_em });
  const semPc = acoes.situacao?.tipo === "sem_pc";
  const mudou = a.mudou && a.existe;
  const detalhe = semPc ? "Abre quando o PC ligar" : mudou ? soAHora(a) : detalheNoPedido(a, new Date());
  return (
    <View style={s.linha}>
      <Folhinha tipo={a.tipo} selo={a.selo} t={32} />
      <View style={{ flex: 1 }}>
        <T style={s.nome}>{a.nome}</T>
        <T style={[s.detalhe, (semPc || mudou) && { color: "#8A5200" }, !a.existe && { color: cor.apagar }]}>
          {detalhe}
        </T>
      </View>
      {a.existe && <Ligacao rotulo="Ver" aoTocar={() => acoes.abrir()} />}
    </View>
  );
}
/** "Mudou às 15:40": no celular o tipo já está na folhinha. */
const soAHora = (a: ArquivoDoPedido) => {
  const t = detalheNoPedido(a, new Date()).split(", ").slice(1).join(", ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

const s = StyleSheet.create({
  linha: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  nome: { fontSize: 15, lineHeight: 20, fontFamily: fonte.sansForte },
  detalhe: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
});
