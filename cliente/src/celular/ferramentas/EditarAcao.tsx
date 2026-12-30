/** Celular: mudar o que a Alice propôs antes de aprovar. Só vai o que ele mudou; quem confere é o PC. */
import { useEffect, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type CampoDaAcao, capitalizar, dadosFerramenta, lerCampo, mostrarCampo, type Pedido } from "../../nucleo";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { FolhaDaAcao } from "./FolhaDaAcao";
import { f, Marcar, Nota, TopoDeEditar } from "./pecas";

const ROTULO: Record<string, string> = { das: "Começa", ate: "Termina" };
const O_QUE: Record<string, string> = { nome: "o nome", dia: "o dia", das: "o começo", ate: "o fim", onde: "o lugar" };

export function EditarAcao({ p, voltar, pronto }: { p: Pedido; voltar: () => void; pronto: () => void }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api } = conexao;
  const baixo = useSafeAreaInsets().bottom;
  const d = dadosFerramenta(p) ?? {};
  const campos = d.campos ?? [];
  const deAntes = Object.fromEntries(campos.map((c) => [c.chave, mostrarCampo(c, false)]));
  const [digitado, setDigitado] = useState<Record<string, string>>(deAntes);
  const [livre, setLivre] = useState(false);
  const [aviso, setAviso] = useState("");
  const [erro, setErro] = useState("");
  const [falha, setFalha] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [mandando, setMandando] = useState(false);

  const lido = (c: CampoDaAcao) =>
    digitado[c.chave] === deAntes[c.chave] ? c.valor : lerCampo(c, digitado[c.chave] ?? "");
  const ruins = campos.filter((c) => lido(c) === null);
  const mudados = campos.filter((c) => lido(c) !== null && lido(c) !== c.valor);
  const novos = Object.fromEntries(mudados.map((c) => [c.chave, lido(c) as string]));
  const chave = JSON.stringify(novos);
  useEffect(() => {
    const m = JSON.parse(chave) as Record<string, string>;
    setErro("");
    setAviso("");
    if (!Object.keys(m).length) return;
    let vivo = true;
    const t = setTimeout(
      () =>
        api.previaDaAcao(p.id, m).then(
          (r) => vivo && setAviso(r.aviso),
          (e) => vivo && setErro((e as Error).message),
        ),
      400,
    );
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [api, p.id, chave]);

  const aprovar = async (com?: "digital" | "pin") => {
    setConfirmando(false);
    setMandando(true);
    try {
      await api.aprovar(p.id, {
        campos: novos,
        nao_perguntar: livre,
        visto: d.marca ?? "",
        ...(com ? { confirmado_com: com } : {}),
      });
      pronto();
    } catch (e) {
      setFalha((e as Error).message);
      setMandando(false);
    }
  };

  const campo = (c: CampoDaAcao) => (
    <View key={c.chave} style={{ flex: 1 }}>
      <T nativeID={`rotulo-${c.chave}`} style={f.rotulo}>
        {ROTULO[c.chave] ?? c.rotulo}
      </T>
      <TextInput
        accessibilityLabel={ROTULO[c.chave] ?? c.rotulo}
        value={digitado[c.chave] ?? ""}
        onChangeText={(t) => setDigitado({ ...digitado, [c.chave]: t })}
        style={[f.campo, mudados.includes(c) && f.campoMudou, ruins.includes(c) && f.campoRuim]}
      />
    </View>
  );
  const linhas: CampoDaAcao[][] = [];
  for (const c of campos) {
    const ultima = linhas[linhas.length - 1];
    if (c.tipo === "hora" && ultima?.length === 1 && ultima[0].tipo === "hora") ultima.push(c);
    else linhas.push([c]);
  }
  const m = mudados[0];

  return (
    <Tela>
      <TopoDeEditar
        titulo={(d.acao ?? "Mudar")
          .replace(/ um /, " o ")
          .replace(/ uma /, " a ")
          .replace(/ com lembrete$/, "")}
        volta="Cancelar"
        aoVoltar={voltar}
      />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
        {linhas.map((l) => (
          <View key={l[0].chave} style={{ flexDirection: "row", gap: 12 }}>
            {l.map(campo)}
          </View>
        ))}
        {m && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 4 }}>
            <T style={f.pequeno}>
              {`Você mudou ${O_QUE[m.chave] ?? m.rotulo.toLowerCase()}. A Alice tinha posto ${deAntes[m.chave] || "nada"}.`}
            </T>
            <Pressable
              accessibilityRole="button"
              hitSlop={12}
              onPress={() => setDigitado({ ...digitado, [m.chave]: deAntes[m.chave] })}
            >
              <T style={[f.link, { lineHeight: 21.7 }]}>Voltar ao dela</T>
            </Pressable>
          </View>
        )}
        {ruins.length > 0 && <T style={f.pequeno}>Não entendi. Escreva o dia como 5/1 e a hora como 10:30.</T>}
        {(erro || aviso) && <Nota texto={erro ? `${capitalizar(erro)}.` : aviso} />}
        {falha ? <Nota tom="bad" texto={`**Não deu certo.** ${falha}`} /> : null}
        {d.liberar && <Marcar rotulo={`Não perguntar mais para ${d.liberar}`} ligado={livre} aoMudar={setLivre} />}
      </ScrollView>
      <View style={[f.pe, { paddingBottom: Math.max(baixo, 16) }]}>
        <Btn
          rotulo={mudados.length ? "Aprovar com a mudança" : "Aprovar"}
          disabled={ruins.length > 0 || !!erro || mandando}
          onPress={() => (d.digital ? setConfirmando(true) : aprovar())}
        />
      </View>
      {confirmando && (
        <FolhaDaAcao
          titulo={`${d.acao ?? "Aprovar"}?`}
          texto={d.curto ?? d.resumo ?? p.texto}
          aoFechar={() => setConfirmando(false)}
          confirmar={aprovar}
        />
      )}
    </Tela>
  );
}
