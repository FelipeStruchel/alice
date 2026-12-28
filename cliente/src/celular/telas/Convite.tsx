/** O convite do Google Agenda na fila do celular: o cartão (novo, choque, não saiu, aprovado, recusado) e os detalhes. */
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ateQuando,
  choqueDoConvite,
  type DadosConvite,
  dadosConvite,
  hora,
  jaEstavam,
  metaDoPedido,
  ondeAprovou,
  type Pedido,
  porQueNaoSaiu,
  quemConvida,
  ROTULO_TIPO,
} from "../../nucleo";
import { Btn, Desenho, Etiqueta, e, Pilula, Voltar } from "../componentes/aprov";
import { T } from "../componentes/base";
import { EventoConvite, forte, LinhaComIcone } from "../componentes/EventoConvite";
import { type Confirmacao, FolhaDigital } from "../componentes/FolhaDigital";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

type Fazer = (a: () => Promise<unknown>) => Promise<void>;

const usarApi = () => {
  const c = useConexao();
  if (c.fase !== "pareado") throw new Error("sem pareamento");
  return c;
};

/** "Convida **Rogério**. O Google manda o convite por e-mail em seu nome." */
function QuemRecebe({ d }: { d: DadosConvite }) {
  return (
    <LinhaComIcone icone="users">
      {"Convida "}
      <T style={forte}>{quemConvida(d.pessoas)}</T>
      {d.pessoas.length === 1 ? ". O Google manda o convite por e-mail em seu nome." : "."}
    </LinhaComIcone>
  );
}

/** CaixaAviso de aviso dentro do cartão (não saiu, o Google não aceita mais o acesso, o evento sumiu). */
function CaixaAviso({ tom, children }: { tom: "bad" | "warn"; children: React.ReactNode }) {
  const [fundo, borda, texto] = tom === "bad" ? ["#FCE8E6", "#F0A39C", "#7A1A14"] : ["#FDF3DC", "#F2B544", "#5C3A00"];
  return (
    <View accessibilityRole="alert" style={[s.caixa, { backgroundColor: fundo, borderColor: borda }]}>
      <View style={{ marginTop: 1 }}>
        <Desenho n="alert" t={16} c={texto} e={2} />
      </View>
      <T style={[s.caixaTexto, { color: texto }]}>{children}</T>
    </View>
  );
}

/** O cartão do convite na lista de Aprovações. */
export function CartaoConvite({
  p,
  aprovar,
  detalhes,
  fazer,
  conectarDeNovo,
}: {
  p: Pedido;
  aprovar: () => void;
  detalhes: () => void;
  fazer: Fazer;
  conectarDeNovo: () => void;
}) {
  const { api } = usarApi();
  const d = dadosConvite(p);
  if (!d) return null;
  const recusar = () => fazer(() => api.recusar(p.id));
  const motivo = porQueNaoSaiu(p);
  const choque = d.choque?.[0];
  const forteC = { fontFamily: fonte.sansForte } as const;

  const cabeca = (
    <Etiqueta
      icone="cal"
      rotulo={ROTULO_TIPO.convite}
      meta={p.aba === "pendentes" ? `Google Agenda · ${hora(p.criado_em)}` : metaDoPedido(p, new Date(), true)}
    />
  );

  if (p.aba === "pendentes") {
    return (
      <View style={[e.cartao, motivo === "sem_conexao" || motivo === "erro" ? { borderColor: "#F0A39C" } : null]}>
        {cabeca}
        {motivo !== "precisa_conectar_de_novo" && <EventoConvite d={d} />}
        {motivo === "evento_sumiu" ? (
          <>
            <CaixaAviso tom="bad">
              <T style={[s.caixaTexto, forteC, { color: "#7A1A14" }]}>O evento não está mais na sua agenda.</T>
              {
                " Ele foi apagado depois do pedido, então não há o que enviar. Se ainda quiser marcar, peça de novo na conversa."
              }
            </CaixaAviso>
            <Btn rotulo="Tirar da fila" onPress={() => fazer(() => api.tirarDaFila(p.id))} />
          </>
        ) : motivo === "precisa_conectar_de_novo" ? (
          <>
            <CaixaAviso tom="warn">
              <T style={[s.caixaTexto, forteC, { color: "#5C3A00" }]}>O Google não aceita mais o acesso da Alice.</T>
              {" Conecte de novo e o convite segue esperando."}
            </CaixaAviso>
            <View style={s.linhaBotoes}>
              <Btn rotulo="Conectar de novo" style={{ flex: 1 }} onPress={conectarDeNovo} />
              <Btn rotulo="Recusar" tipo="texto-perigo" style={{ flex: 1 }} onPress={recusar} />
            </View>
          </>
        ) : motivo ? (
          <>
            <CaixaAviso tom="bad">
              <T style={[s.caixaTexto, forteC, { color: "#7A1A14" }]}>Não saiu:</T>
              {` ${motivo === "sem_conexao" ? "o PC não conseguiu falar com o Google" : (p.falha ?? "o envio falhou")} às ${hora(p.atualizado_em)}. Nada foi enviado. Vale até ${ateQuando(p.vence_em)}.`}
            </CaixaAviso>
            <View style={s.linhaBotoes}>
              <Btn rotulo="Tentar de novo" style={{ flex: 1 }} onPress={aprovar} />
              <Btn rotulo="Recusar" tipo="texto-perigo" style={{ flex: 1 }} onPress={recusar} />
            </View>
          </>
        ) : (
          <>
            {choque && (
              <LinhaComIcone icone="alert" c="#8A5200">
                <T style={[forteC, { color: "#8A5200" }]}>{`Choca com “${choque.titulo}”`}</T>
                {`, das ${hora(choque.inicio)} às ${hora(choque.fim)}.`}
              </LinhaComIcone>
            )}
            <QuemRecebe d={d} />
            <Btn rotulo="Aprovar e enviar convite" icone="finger" onPress={aprovar} />
            <View style={s.linhaBotoes}>
              <Btn rotulo="Ver detalhes" tipo="secundario" style={{ flex: 1 }} onPress={detalhes} />
              <Btn rotulo="Recusar" tipo="texto-perigo" style={{ flex: 1 }} onPress={recusar} />
            </View>
          </>
        )}
      </View>
    );
  }

  if (p.aba === "aprovadas") {
    const para = d.enviados?.length ? quemConvida(d.pessoas, d.enviados) : quemConvida(d.pessoas);
    const ja = jaEstavam(d);
    return (
      <View style={e.cartao}>
        {cabeca}
        <EventoConvite d={d} />
        <LinhaComIcone icone="users">
          {ja && d.enviados?.length
            ? `Para ${para}. ${ja}.`
            : ja
              ? `${ja}: ninguém recebeu outro e-mail.`
              : `Para ${para}`}
        </LinhaComIcone>
        <View style={s.metas}>
          <Pilula rotulo="Convite enviado" tom="ok" icone="send" />
          <T style={e.pequeno}>{p.aprovado_onde ? ondeAprovado(p) : (p.nota ?? "")}</T>
        </View>
      </View>
    );
  }

  return (
    <View style={e.cartao}>
      {cabeca}
      <EventoConvite d={d} apagado />
      {p.motivo && (
        <T style={s.paragrafo}>
          <T style={[s.paragrafo, { color: cor.nevoa }]}>Seu motivo: </T>
          {p.motivo}
        </T>
      )}
      <T style={e.pequeno}>
        {p.estado === "vencida"
          ? "Ficou 24 horas sem resposta. Ninguém recebeu nada; para convidar, peça de novo na conversa."
          : p.estado === "cancelada"
            ? (p.nota ?? "O evento foi apagado da sua agenda antes do seu sim.")
            : "Ninguém recebeu nada. O evento continua só seu."}
      </T>
    </View>
  );
}

/** "Com a digital", "Com o PIN do celular", "Aprovado no PC". */
const ondeAprovado = (p: Pedido) => {
  if (p.confirmado_com === "digital") return "Com a digital";
  if (p.confirmado_com === "pin") return "Com o PIN do celular";
  return ondeAprovou(p).replace("Aprovada por você no", "Aprovado no").replace("Aprovada", "Aprovado");
};

/** A tela de detalhes do convite (design "celular, detalhes do convite"). */
export function PedidoConvite({ p, voltar, pronto }: { p: Pedido; voltar: () => void; pronto: () => void }) {
  const { api } = usarApi();
  const baixo = useSafeAreaInsets().bottom;
  const [erro, setErro] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<Confirmacao | null>(null);
  const d = dadosConvite(p);
  if (!d) return null;
  const quem = quemConvida(d.pessoas);

  const fazer = async (acao: () => Promise<unknown>) => {
    try {
      await acao();
      setErro(null);
      pronto();
    } catch (x) {
      setErro((x as Error).message || "Algo deu errado. Tente de novo.");
    }
  };

  return (
    <Tela>
      <ScrollView contentContainerStyle={[s.detalhe, { paddingBottom: Math.max(baixo, 16) + 24 }]}>
        <Voltar rotulo="Aprovações" aoTocar={voltar} />
        <View style={{ paddingHorizontal: 4, marginTop: -6 }}>
          <Etiqueta icone="cal" rotulo={ROTULO_TIPO.convite} meta={metaDoPedido(p, new Date(), false)} />
        </View>
        <View style={e.cartao}>
          <EventoConvite d={d} />
          <T style={e.pequeno}>Já está na sua agenda, só para você.</T>
        </View>
        {choqueDoConvite(d) && (
          <LinhaComIcone icone="alert" c="#8A5200">
            {`No mesmo horário você tem ${choqueDoConvite(d)}. Os convidados não veem a sua agenda.`}
          </LinhaComIcone>
        )}
        <View>
          <T style={s.rotulo}>Vai convidar</T>
          <View style={s.pessoas}>
            {d.pessoas.map((x, i) => (
              <View key={x.email} style={[s.pessoa, i < d.pessoas.length - 1 && s.pessoaLinha]}>
                <View style={s.inicial} importantForAccessibility="no-hide-descendants">
                  <T style={s.inicialTexto}>{(x.nome || x.email).charAt(0).toUpperCase()}</T>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  {x.nome ? <T style={s.nome}>{x.nome}</T> : null}
                  <T style={s.email}>{x.email}</T>
                </View>
              </View>
            ))}
          </View>
        </View>
        <View style={[e.cartao, { gap: 8 }]}>
          <T style={s.rotuloCartao}>O que acontece ao aprovar</T>
          <LinhaComIcone icone="send" c={cor.tinta}>
            {d.pessoas.length === 1
              ? `O Google manda o convite por e-mail para ${quem}, em seu nome.`
              : `O Google manda o convite por e-mail para as ${d.pessoas.length} pessoas, em seu nome.`}
          </LinhaComIcone>
          <LinhaComIcone icone="cal" c={cor.tinta}>
            {d.pessoas.length === 1
              ? "O horário entra na agenda de quem recebe, que pode aceitar ou recusar por lá."
              : "O horário entra na agenda de cada pessoa, que pode aceitar ou recusar por lá."}
          </LinhaComIcone>
        </View>
        {p.conversa_origem_titulo && (
          <LinhaComIcone icone="chat">
            {`Você pediu na conversa “${p.conversa_origem_titulo}”, ${ateQuando(p.criado_em).replace(", ", " às ")}.`}
          </LinhaComIcone>
        )}
        {p.vence_em && <LinhaComIcone icone="clock">{`Espera o seu sim até ${ateQuando(p.vence_em)}.`}</LinhaComIcone>}
        {erro && <T style={e.lide}>{`Não deu certo: ${erro}`}</T>}
        {p.estado === "pendente" && (
          <View style={{ marginTop: 4, gap: 4 }}>
            <Btn rotulo="Aprovar e enviar convite" icone="finger" onPress={() => setConfirmando({ pedido: p })} />
            <Btn rotulo="Recusar" tipo="texto-perigo" onPress={() => fazer(() => api.recusar(p.id))} />
          </View>
        )}
      </ScrollView>
      {confirmando && (
        <FolhaDigital
          c={confirmando}
          aoFechar={() => setConfirmando(null)}
          confirmar={(com) => {
            setConfirmando(null);
            return fazer(() => api.aprovar(p.id, { confirmado_com: com }));
          }}
        />
      )}
    </Tela>
  );
}

const s = StyleSheet.create({
  linhaBotoes: { flexDirection: "row", gap: 8 },
  metas: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  paragrafo: { fontSize: 14, lineHeight: 20 },
  caixa: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  caixaTexto: { flex: 1, fontSize: 13, lineHeight: 19 },
  detalhe: { paddingHorizontal: 16, paddingTop: 12, gap: 12 },
  rotulo: { marginHorizontal: 4, marginBottom: 6, fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  rotuloCartao: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  pessoas: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    overflow: "hidden",
  },
  pessoa: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    minHeight: 44,
  },
  pessoaLinha: { borderBottomWidth: 1, borderBottomColor: cor.linhaSuave },
  inicial: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#E6E7FB",
    alignItems: "center",
    justifyContent: "center",
  },
  inicialTexto: { fontSize: 14, fontFamily: fonte.sansForte, color: "#2A2EB0" },
  nome: { fontSize: 15, fontFamily: fonte.sansForte },
  email: { fontSize: 13, color: cor.nevoa },
});
