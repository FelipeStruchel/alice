/** O que está acontecendo com um arquivo neste celular: vindo do PC, salvo, sem espaço, esperando o PC. */
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { type Arquivo, megas } from "../../nucleo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Ligacao } from "../componentes/sabe";
import { cor, fonte } from "../tema";
import type { AcoesDoArquivo } from "./contexto";
import { Andamento, Folhinha } from "./pecas";

type Quem = Pick<Arquivo, "nome" | "tipo" | "selo" | "tamanho">;

/** O cartão que toma o lugar do arquivo enquanto ele vem do PC, ou diz por que não veio. null: nada disso agora. */
export function CartaoDaVinda({ a, acoes, dizer }: { a: Quem; acoes: AcoesDoArquivo; dizer?: (t: string) => void }) {
  const st = acoes.situacao;
  const [depois, setDepois] = useState(false);
  const grande = acoes.grande;
  if (!grande && st?.tipo !== "trazendo" && st?.tipo !== "sem_pc" && st?.tipo !== "nao_veio") return null;
  const [frase, tom] = grande
    ? [`Tem ${megas(a.tamanho)} MB. Pelo celular, abro até 25 MB.`, "#8A5200"]
    : st?.tipo === "trazendo"
      ? [fraseTrazendo(st.veio, st.de), cor.nevoa]
      : st?.tipo === "sem_pc"
        ? ["Abre quando o PC ligar", "#8A5200"]
        : ["Não consegui trazer do PC", cor.apagar];
  return (
    <View style={s.cartao}>
      <View style={s.quem}>
        <Folhinha tipo={a.tipo} selo={a.selo} />
        <View style={{ flex: 1 }}>
          <T style={s.nome}>{a.nome}</T>
          <T accessibilityLiveRegion="polite" style={[s.detalhe, { color: tom }]}>
            {frase}
          </T>
        </View>
      </View>
      {st?.tipo === "trazendo" && <Andamento quanto={st.de ? st.veio / st.de : 0} />}
      {!grande && st?.tipo === "trazendo" && (
        <Btn rotulo="Cancelar" tipo="secundario" style={s.botao} onPress={acoes.cancelar} />
      )}
      {!grande && st?.tipo === "nao_veio" && <Btn rotulo="Tentar de novo" style={s.botao} onPress={st.tentar} />}
      {grande && !depois && dizer && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Btn
            rotulo="Fazer um mais leve"
            style={s.botao}
            onPress={() => {
              setDepois(true);
              dizer(`Faça uma versão mais leve de ${a.nome}, para eu abrir no celular.`);
            }}
          />
          <Btn rotulo="Abrir depois no PC" tipo="texto" style={s.texto} onPress={() => setDepois(true)} />
        </View>
      )}
    </View>
  );
}
const fraseTrazendo = (veio: number, de: number) =>
  de < 1024 * 1024 ? "Trazendo do PC" : `Trazendo do PC, ${veio ? megas(veio) : 0} de ${megas(de)} MB`;

/** A linha que fica depois de salvar. `abrir`: sem ele, o arquivo já está aberto. */
export function LinhaDoSalvo({ acoes, abrir }: { acoes: AcoesDoArquivo; abrir?: () => void }) {
  const st = acoes.situacao;
  if (st?.tipo !== "salvo" && st?.tipo !== "sem_espaco") return null;
  const ok = st.tipo === "salvo";
  return (
    <View style={s.linha} accessibilityLiveRegion="polite">
      <Desenho n={ok ? "check" : "alert"} t={20} c={ok ? cor.verde : cor.apagar} e={2.1} />
      <T style={s.linhaTexto}>{ok ? `Salvo em ${st.onde}.` : "Não há espaço neste celular para salvar."}</T>
      {ok && abrir && <Ligacao rotulo="Abrir" aoTocar={abrir} />}
    </View>
  );
}

const s = StyleSheet.create({
  cartao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
    width: "100%",
  },
  quem: { flexDirection: "row", alignItems: "center", gap: 12 },
  nome: { fontSize: 16, lineHeight: 22, fontFamily: fonte.sansForte },
  detalhe: { fontSize: 14, lineHeight: 20 },
  texto: { paddingHorizontal: 6 },
  botao: { alignSelf: "flex-start", paddingHorizontal: 16 },
  linha: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 4,
    paddingHorizontal: 16,
    width: "100%",
  },
  linhaTexto: { flex: 1, fontSize: 15, lineHeight: 22 },
});
