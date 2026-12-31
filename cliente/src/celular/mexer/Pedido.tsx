/** O que ela quer mexer no PC e espera o sim, no celular: o plano em tela cheia, e o miolo de um pedido, igual na
 * conversa e em Aprovações. Deixar escrever de vez e parar de perguntar são só no computador. */
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SimDoMexer } from "../../comum/useMexer";
import {
  capitalizar,
  comoRoda,
  dadosFerramenta,
  femininoDoGrupo,
  type GrupoDoPlano,
  MEXER,
  naoDoPedido,
  nomeDoGrupo,
  oQueQuer,
  type Pedido,
  perguntaDaDigital,
  resumoDoPlano,
  simDoPlano,
  type TelaDoPedido,
} from "../../nucleo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { FolhaDaAcao } from "../ferramentas/FolhaDaAcao";
import { f, Nota, Resumo, TopoDeEditar } from "../ferramentas/pecas";
import { cor, fonte } from "../tema";
import { Codigo, FolhaDoNome, LinhasMudadas, Link, m, TelaPorCima } from "./pecas";

export type Plano = Extract<TelaDoPedido, { tipo: "plano" }>;
const foraDoPlano = (t: TelaDoPedido) =>
  new Set(t.tipo === "plano" ? t.grupos.flatMap((g) => g.itens.filter((i) => !i.vai).map((i) => i.id)) : []);

/** Pede a digital quando o núcleo manda, e só depois aprova. */
function useSim(p: Pedido, t: TelaDoPedido, aprovar: (o: SimDoMexer) => void) {
  const [pedindo, setPedindo] = useState<SimDoMexer | null>(null);
  const escrever = "escrever" in t && t.escrever ? ("uma" as const) : undefined;
  const sim = (fora?: Set<string>) => {
    const o = { fora, escrever };
    if (dadosFerramenta(p)?.digital) setPedindo(o);
    else aprovar(o);
  };
  const folha = pedindo && (
    <FolhaDaAcao
      {...perguntaDaDigital(t, new Set(pedindo.fora))}
      aoFechar={() => setPedindo(null)}
      confirmar={async (com) => {
        setPedindo(null);
        aprovar({ ...pedindo, confirmado_com: com });
      }}
    />
  );
  return { sim, folha };
}

const PRIMEIROS = 4;
function Grupo({ g, fora, aoTrocar }: { g: GrupoDoPlano; fora: Set<string>; aoTrocar?: (id: string) => void }) {
  const lixo = g.op === "lixeira";
  const [todos, setTodos] = useState(false);
  const vao = g.itens.filter((i) => !fora.has(i.id)).length;
  const mostra = todos ? g.itens : lixo ? [] : g.itens.length <= PRIMEIROS + 1 ? g.itens : g.itens.slice(0, 1);
  const resto = g.itens.length - mostra.length;
  return (
    <View>
      <View style={[f.cab, { marginTop: 8 }]}>
        <T accessibilityRole="header" style={f.cabTitulo}>
          {nomeDoGrupo(g)}
        </T>
        <T style={f.pequeno}>{vao < g.itens.length ? `${vao} de ${g.itens.length}` : String(vao)}</T>
      </View>
      {mostra.map((i, n) => {
        const vai = !fora.has(i.id);
        const novo = (vai && !lixo && i.para) || i.de;
        return (
          <Pressable
            key={i.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: vai, disabled: !aoTrocar }}
            accessibilityLabel={`Incluir ${i.de}`}
            disabled={!aoTrocar}
            onPress={() => aoTrocar?.(i.id)}
            style={[s.item, (resto > 0 || n < mostra.length - 1) && f.divisa]}
          >
            <View style={[f.caixinha, s.caixinha, vai && f.caixinhaLigada]}>
              {vai && <Desenho n="check" t={17} c={cor.branco} e={2.4} />}
            </View>
            <FolhaDoNome nome={i.de} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T style={[s.nome, !vai && { color: cor.nevoa }]}>{novo}</T>
              <T style={s.antes}>
                {!vai ? "fica onde está" : lixo ? "vai para a Lixeira" : novo === i.de ? "mesmo nome" : `era ${i.de}`}
              </T>
            </View>
          </Pressable>
        );
      })}
      {resto > 0 && (
        <View style={s.resto}>
          {lixo && <T style={s.restoTexto}>{`${capitalizar(g.o_que || "arquivos que saem daqui")}. `}</T>}
          <Link
            rotulo={lixo ? "Ver quais" : `Ver ${femininoDoGrupo(g) ? "as outras" : "os outros"} ${resto}`}
            aoTocar={() => setTodos(true)}
          />
        </View>
      )}
    </View>
  );
}

/** O plano inteiro. Sem `aprovar` (o PC está desligado), é só para ver. */
export function TelaDoPlano({
  p,
  t,
  aprovar,
  aoFechar,
}: {
  p: Pedido;
  t: Plano;
  aprovar?: (o: SimDoMexer) => void;
  aoFechar: () => void;
}) {
  const baixo = useSafeAreaInsets().bottom;
  const [fora, setFora] = useState(() => foraDoPlano(t));
  const { sim, folha } = useSim(p, t, (o) => {
    aoFechar();
    aprovar?.(o);
  });
  const n = t.total - fora.size;
  return (
    <TelaPorCima aoFechar={aoFechar}>
      <Tela>
        <TopoDeEditar volta="Voltar" titulo={t.titulo.replace(/\d+ arquivos? em /, "")} aoVoltar={aoFechar} />
        <ScrollView contentContainerStyle={{ paddingVertical: 16, paddingHorizontal: 20 }}>
          <T style={[f.texto, { marginBottom: 12 }]}>
            {aprovar
              ? "Nada mudou ainda. Tire a marca do que quer deixar como está."
              : "Nada mudou ainda. O PC de casa está desligado, e você aprova quando ele ligar."}
          </T>
          {t.grupos.map((g, i) => (
            <Grupo
              // biome-ignore lint/suspicious/noArrayIndexKey: grupos na ordem do plano
              key={i}
              g={g}
              fora={fora}
              aoTrocar={
                aprovar &&
                ((id) =>
                  setFora((x) => {
                    const r = new Set(x);
                    if (!r.delete(id)) r.add(id);
                    return r;
                  }))
              }
            />
          ))}
          {t.pulados.length > 0 && (
            <T style={[f.pequeno, { marginTop: 12 }]}>
              {t.pulados.map((x) => `${x.nome} ficou de fora: ${x.motivo.replace(/\.$/, "")}.`).join(" ")}
            </T>
          )}
          {t.escrever && <SoDestaVez nome={t.escrever.nome} />}
        </ScrollView>
        {aprovar && (
          <View style={[f.pe, { paddingBottom: Math.max(baixo, 16) }]}>
            <Btn
              rotulo={simDoPlano(n)}
              icone={dadosFerramenta(p)?.digital ? "finger" : undefined}
              disabled={!n}
              onPress={() => sim(fora)}
            />
            <T style={[f.pequeno, { textAlign: "center" }]}>Dá para desfazer por 30 dias.</T>
          </View>
        )}
        {folha}
      </Tela>
    </TelaPorCima>
  );
}

/** A pasta é só para ler: daqui o sim vale para este pedido. */
const SoDestaVez = ({ nome }: { nome: string }) => (
  <T style={[f.pequeno, { marginTop: 4 }]}>
    {`${nome} é só para ler. O seu sim vale só desta vez. Para deixar de vez, use o app do PC.`}
  </T>
);

export type AcoesDoPedidoCel = {
  aprovar: (o: SimDoMexer) => void;
  recusar: () => void;
  ocupado?: boolean;
};

/** O miolo: o que ela quer, o que dá para olhar antes, e os botões. `naFila`: em Aprovações. */
export function MioloDoPedido({
  p,
  t,
  acoes,
  pcLigado,
  naFila,
}: {
  p: Pedido;
  t: TelaDoPedido;
  acoes: AcoesDoPedidoCel;
  pcLigado: boolean;
  naFila?: boolean;
}) {
  const [vendo, setVendo] = useState(false);
  const { sim, folha } = useSim(p, t, acoes.aprovar);
  const d = dadosFerramenta(p);
  const plano = t.tipo === "plano" ? t : null;
  const pasta = "escrever" in t ? t.escrever : undefined;
  const titulo = `${oQueQuer(t)}${t.tipo === "mudar" || t.tipo === "comando" ? "" : "?"}`;
  const cabecalho = naFila ? (
    <Resumo texto={`${oQueQuer(t)}.`} />
  ) : (
    <T accessibilityRole="header" style={s.titulo}>
      {titulo}
    </T>
  );
  const ver = (rotulo: string) => (
    <View style={{ flexDirection: "row" }}>
      <Link rotulo={vendo ? "Esconder" : rotulo} aoTocar={() => setVendo(!vendo)} />
    </View>
  );
  if (!pcLigado)
    return (
      <>
        {cabecalho}
        <Nota texto="O PC de casa está desligado. O pedido fica aqui e você aprova quando ele ligar." />
        {plano && (
          <Btn
            rotulo="Ver o plano"
            tipo="secundario"
            style={[m.botao, { alignSelf: "flex-start" }]}
            onPress={() => setVendo(true)}
          />
        )}
        {plano && vendo && <TelaDoPlano p={p} t={plano} aoFechar={() => setVendo(false)} />}
      </>
    );
  const botao = { criar: "Criar", mudar: "Salvar no arquivo", abrir: "Abrir", comando: "Rodar", plano: "Ver o plano" }[
    t.tipo
  ];
  return (
    <>
      {cabecalho}
      {d?.mudou && <Nota texto={d.mudou} />}
      {d?.tarefa && (
        <T style={f.pequeno}>Tarefa agendada não muda nada no PC sozinha. Ela deixa o pedido aqui e espera você.</T>
      )}
      {t.tipo === "comando" && (
        <>
          <T style={f.texto}>{t.explica}</T>
          <Codigo texto={vendo ? t.comandos.join("\n") : t.comandos[0]} />
          {t.comandos.length > 1 && ver(`Ver os ${t.comandos.length} comandos`)}
          <T style={f.pequeno}>{comoRoda(t)}</T>
        </>
      )}
      {t.tipo === "criar" && !!t.texto && (
        <>
          {vendo && <T style={s.texto}>{t.texto}</T>}
          {ver("Ver o texto")}
        </>
      )}
      {t.tipo === "mudar" && (
        <>
          {vendo && <LinhasMudadas linhas={t.linhas} />}
          {ver("Ver o que muda")}
        </>
      )}
      {plano && <T style={f.texto}>{resumoDoPlano(plano.grupos, foraDoPlano(plano))}</T>}
      {pasta && <SoDestaVez nome={pasta.nome} />}
      <View style={f.botoes}>
        <Btn
          rotulo={d?.tarefa && !plano ? "Fazer agora" : botao}
          icone={d?.digital && !plano ? "finger" : undefined}
          style={[m.botao, !naFila && { flex: 1 }]}
          disabled={acoes.ocupado}
          onPress={() => (plano ? setVendo(true) : sim())}
        />
        <Btn
          rotulo={naFila ? "Recusar" : naoDoPedido(t)}
          tipo={naFila ? "texto-perigo" : "secundario"}
          style={[m.botao, !naFila && { flex: 1 }]}
          disabled={acoes.ocupado}
          onPress={acoes.recusar}
        />
      </View>
      {plano && vendo && (
        <TelaDoPlano key={d?.marca} p={p} t={plano} aprovar={acoes.aprovar} aoFechar={() => setVendo(false)} />
      )}
      {folha}
    </>
  );
}
export const eDoMexer = (p: Pedido) => dadosFerramenta(p)?.conector === MEXER;

const s = StyleSheet.create({
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  caixinha: { width: 22, height: 22, marginTop: 0 },
  nome: { fontSize: 16, lineHeight: 21.6 },
  antes: { fontSize: 14, lineHeight: 18.9, color: cor.nevoa },
  resto: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", paddingVertical: 10 },
  restoTexto: { fontSize: 15, lineHeight: 21.8, color: cor.apoio },
  titulo: { fontSize: 17, lineHeight: 23, fontFamily: fonte.sansForte },
  texto: { fontSize: 15, lineHeight: 22.5, color: cor.apoio },
});
