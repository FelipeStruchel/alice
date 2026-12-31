/** "Ver o que mudou", no celular: para onde foi cada arquivo de um plano feito. */
import { View } from "react-native";
import { type AcaoMexer, capitalizar, type GrupoFeito } from "../../nucleo";
import { T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { f, TopoDeEditar } from "../ferramentas/pecas";
import { FolhaDoNome, Rolagem } from "./pecas";

const nomeDe = (g: GrupoFeito) => (g.op === "lixeira" ? "Lixeira" : g.destino);

export function OQueMudou({ a, voltar }: { a: AcaoMexer; voltar: () => void }) {
  const linha = (nome: string, sub: string | null, i: number, de: number) => (
    <View key={`${i}-${nome}`} style={[f.linha, { alignItems: "center", paddingVertical: 10 }, i < de - 1 && f.divisa]}>
      <FolhaDoNome nome={nome} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T>{nome}</T>
        {sub && <T style={f.linhaSub}>{sub}</T>}
      </View>
    </View>
  );
  const grupo = (titulo: string, conta: number, linhas: React.ReactNode) => (
    <View key={titulo}>
      <View style={[f.cab, { marginTop: 8 }]}>
        <T accessibilityRole="header" style={f.cabTitulo}>
          {titulo}
        </T>
        <T style={f.pequeno}>{conta}</T>
      </View>
      {linhas}
    </View>
  );
  return (
    <Tela>
      <TopoDeEditar volta="Voltar" titulo="O que mudou" aoVoltar={voltar} />
      <Rolagem>
        {a.grupos.map((g) =>
          grupo(
            nomeDe(g),
            g.nomes.length,
            g.nomes.map((n, i) => linha(n, null, i, g.nomes.length)),
          ),
        )}
        {a.ficaram.length > 0 &&
          grupo(
            "Ficaram onde estavam",
            a.ficaram.length,
            a.ficaram.map((x, i) => linha(x.nome, `${capitalizar(x.motivo.replace(/\.$/, ""))}.`, i, a.ficaram.length)),
          )}
      </Rolagem>
    </Tela>
  );
}
