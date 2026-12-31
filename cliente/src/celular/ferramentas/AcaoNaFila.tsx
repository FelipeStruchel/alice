/** Uma ação de ferramenta em Aprovações, no celular: aprovar, editar, recusar, e o que aconteceu depois. */
import { Pressable, StyleSheet, View } from "react-native";
import type { SimDoMexer } from "../../comum/useMexer";
import {
  type ApiAlice,
  capitalizar,
  dadosFerramenta,
  horaSemZero,
  iconeDaFerramenta,
  impedimento,
  metaDaFerramenta,
  type Pedido,
  perdiOContato,
  quemAprovou,
  telaDoPedido,
} from "../../nucleo";
import { Btn, Pilula } from "../componentes/aprov";
import { T } from "../componentes/base";
import { MioloDoPedido } from "../mexer/Pedido";
import { cor } from "../tema";
import { Etiqueta, f, Nota, Resumo } from "./pecas";

export type FazerNaFila = (acao: () => Promise<unknown>) => Promise<void>;

export function AcaoNaFila({
  p,
  api,
  pcLigado,
  aprovar,
  aprovarMexer,
  editar,
  fazer,
  abrirConector,
}: {
  p: Pedido;
  api: ApiAlice;
  pcLigado: boolean;
  aprovar: () => void;
  /** o Mexer no PC tem as marcas do plano e pede a digital ele mesmo */
  aprovarMexer: (o: SimDoMexer) => void;
  /** abre a edição, que também tem "Não perguntar mais" */
  editar: () => void;
  fazer: FazerNaFila;
  abrirConector: (nome: string) => void;
}) {
  const d = dadosFerramenta(p) ?? {};
  return (
    <View style={s.artigo}>
      <Etiqueta
        icone={iconeDaFerramenta(d.icone)}
        rotulo={d.ferramenta ?? "Ferramenta"}
        meta={metaDaFerramenta(p, new Date(), true)}
      />
      {p.aba === "pendentes" ? (
        <Pendente {...{ p, api, pcLigado, aprovar, aprovarMexer, editar, fazer, abrirConector }} />
      ) : p.aba === "aprovadas" ? (
        <Resolvida p={p} api={api} fazer={fazer} pcLigado={pcLigado} />
      ) : (
        <>
          <Resumo texto={d.curto ?? d.resumo ?? p.texto} />
          {p.motivo && <T style={f.pequeno}>{`Seu motivo: ${p.motivo}`}</T>}
          {p.estado !== "descartada" && (
            <Btn
              rotulo="Reabrir"
              tipo="secundario"
              style={{ alignSelf: "flex-start" }}
              onPress={() => fazer(() => api.reabrir(p.id))}
            />
          )}
        </>
      )}
    </View>
  );
}

function Pendente({
  p,
  api,
  pcLigado,
  aprovar,
  aprovarMexer,
  editar,
  fazer,
  abrirConector,
}: Parameters<typeof AcaoNaFila>[0]) {
  const d = dadosFerramenta(p) ?? {};
  const preso = impedimento(p);
  const recusar = () => fazer(() => api.recusar(p.id));
  const mexer = telaDoPedido(p);
  if (mexer && !preso)
    return (
      <MioloDoPedido
        key={d.marca}
        p={p}
        t={mexer}
        pcLigado={pcLigado}
        naFila
        acoes={{ aprovar: aprovarMexer, recusar: () => void recusar() }}
      />
    );
  const resumo = <Resumo texto={d.curto ?? d.resumo ?? p.texto} />;
  if (!pcLigado)
    return (
      <>
        {resumo}
        <Nota texto="O PC de casa está desligado. O pedido fica aqui e você aprova quando ele ligar." />
      </>
    );
  if (d.mudou && !preso)
    return (
      <>
        <Nota texto={d.mudou} />
        {resumo}
        <View style={f.botoes}>
          <Btn rotulo="Recusar" style={s.cheio} onPress={recusar} />
          <Btn rotulo={d.sim ?? "Aprovar"} tipo="secundario" style={s.cheio} onPress={() => aprovar()} />
        </View>
      </>
    );
  return (
    <>
      {resumo}
      {d.tarefa ? (
        <T style={f.pequeno}>{`Quem pediu foi a tarefa agendada ${d.tarefa}`}</T>
      ) : (
        p.conversa_origem_titulo && <T style={f.pequeno}>{`Você pediu na conversa ${p.conversa_origem_titulo}`}</T>
      )}
      {preso ? (
        <Nota texto={`**${preso.titulo}** ${preso.texto}`}>
          {preso.botao && (
            <Btn
              rotulo={preso.botao}
              style={{ alignSelf: "flex-start" }}
              onPress={() =>
                p.situacao === "desligado"
                  ? fazer(() => api.ligarDeNovo(d.conector ?? ""))
                  : abrirConector(
                      p.situacao === "reconectar" || p.situacao === "desconectado" ? (d.conector ?? "") : "",
                    )
              }
            />
          )}
        </Nota>
      ) : (
        d.aviso && <Nota texto={d.aviso} />
      )}
      <View style={f.botoes}>
        <Btn
          rotulo={d.sim ?? "Aprovar"}
          style={[s.cheio, preso && { opacity: 0.45 }]}
          disabled={!!preso}
          onPress={() => aprovar()}
        />
        {!preso && !!d.campos?.length && (
          <Btn rotulo="Editar" tipo="secundario" style={s.cheio} onPress={() => editar()} />
        )}
        <Btn rotulo="Recusar" tipo="texto-perigo" style={{ paddingHorizontal: 6 }} onPress={recusar} />
      </View>
    </>
  );
}

function Link({ rotulo, aoTocar }: { rotulo: string; aoTocar: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={aoTocar} hitSlop={12}>
      <T style={f.link}>{rotulo}</T>
    </Pressable>
  );
}

function Resolvida({ p, api, fazer, pcLigado }: { p: Pedido; api: ApiAlice; fazer: FazerNaFila; pcLigado: boolean }) {
  const d = dadosFerramenta(p) ?? {};
  const a = p.acao;
  const desfazer = a?.pode_desfazer && <Link rotulo="Desfazer" aoTocar={() => fazer(() => api.desfazerAcao(a.id))} />;
  if (p.estado === "aprovada") {
    const g = a?.progresso;
    if (!pcLigado && telaDoPedido(p)) return <Nota texto={perdiOContato(g)} />;
    const parte = g?.de ? Math.round(((g.feitos ?? 0) / g.de) * 100) : null;
    return (
      <>
        <Resumo texto={g?.texto ?? (g?.de ? `Fazendo ${g.feitos ?? 0} de ${g.de}.` : (d.curto ?? p.texto))} />
        {parte === null ? (
          <Pilula rotulo="Fazendo" tom="blue" />
        ) : (
          <>
            <View
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: 100, now: parte }}
              style={s.trilho}
            >
              <View style={[s.barra, { width: `${parte}%` }]} />
            </View>
            {a && (
              <Btn
                rotulo="Parar"
                tipo="secundario"
                style={{ alignSelf: "flex-start" }}
                onPress={() => fazer(() => api.pararAcao(a.id))}
              />
            )}
            <T style={f.pequeno}>Parar deixa no lugar o que já foi feito.</T>
          </>
        )}
      </>
    );
  }
  if (p.estado === "falhou") {
    const vale = p.expira_em && new Date(p.expira_em).getTime() > Date.now();
    const oQue = a?.texto.startsWith("Tentou ") ? ` Não consegui ${a.texto.slice(7)}.` : "";
    return (
      <Nota
        tom="bad"
        texto={`**${capitalizar((p.falha ?? "não deu certo").replace(/\.$/, ""))}.**${oQue}${
          vale && p.expira_em
            ? ` A sua aprovação ainda vale até ${horaSemZero(p.expira_em)}.`
            : " A sua aprovação venceu: ao tentar, ela pergunta de novo."
        }`}
      >
        <View style={f.botoes}>
          <Btn rotulo="Tentar de novo" onPress={() => fazer(() => api.tentarEnvio(p.id))} />
          <Btn rotulo="Cancelar" tipo="secundario" onPress={() => fazer(() => api.cancelarEnvio(p.id))} />
        </View>
      </Nota>
    );
  }
  if (a?.estado === "desfeito")
    return (
      <>
        <Resumo texto={a.progresso?.desfeito ?? d.feito ?? p.texto} />
        <View style={s.metas}>
          <Pilula rotulo="Desfeito" tom="neutro" icone="undo" />
          <T style={f.pequeno}>{`Você desfez no ${a.progresso?.onde === "celular" ? "celular" : "PC"}`}</T>
        </View>
      </>
    );
  if (a?.estado === "em_parte")
    return (
      <>
        <Nota texto={d.feito ?? p.texto} />
        {desfazer}
      </>
    );
  return (
    <>
      <Resumo texto={d.feito ?? d.curto ?? p.texto} />
      <View style={s.metas}>
        <Pilula rotulo="Feito" tom="ok" icone="check" />
        <T style={f.pequeno}>{quemAprovou(p)}</T>
        {desfazer}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  artigo: { paddingTop: 18, paddingBottom: 20, gap: 11, borderBottomWidth: 1, borderBottomColor: cor.linha },
  cheio: { flex: 1, paddingHorizontal: 16 },
  metas: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 10, rowGap: 4 },
  trilho: { height: 7, borderRadius: 4, backgroundColor: "#E1E3F1", overflow: "hidden" },
  barra: { height: 7, backgroundColor: cor.ultramar },
});
