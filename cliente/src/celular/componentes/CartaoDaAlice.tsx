/** O cartão que a Alice deixa sob a resposta, no celular (quadros 15 a 17). O mesmo do PC: nada acontece sem o toque
 * dele. */
import { useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";
import { useLeitura } from "../../comum/useLeitura";
import {
  type ApiAlice,
  arquivoEnviado,
  CARTAO_NAO_DEU,
  type CartaoAlice,
  cartaoDesfaz,
  cartaoDeuCerto,
  cartaoResolvido,
  fichasDeQuando,
  type ItemCartao,
  type MudancaCartao,
} from "../../nucleo";
import { cor, fonte } from "../tema";
import { Btn, Desenho } from "./aprov";
import { T } from "./base";
import { Caixa } from "./frentes";
import { Alerta, Campo, l as el, Fichas, FrenteOuSem, LinhaComDesenho, SeletorFrente, Selo } from "./lembretes";

const OUTRA_HORA = "Escolher outra hora";

type Props = {
  api: ApiAlice;
  cartao: CartaoAlice;
  /** com o PC desligado os botões esperam */
  desligado: boolean;
  verAvisos: (id?: string) => void;
  verAprovacoes: () => void;
  /** um lembrete nasceu aqui: é a hora de oferecer o aviso neste celular */
  aoCriar: () => void;
};

export function CartaoDaAlice({ api, cartao, desligado, verAvisos, verAprovacoes, aoCriar }: Props) {
  const [c, setC] = useState(cartao);
  const [mudando, setMudando] = useState(false);
  const [falhou, setFalhou] = useState<(() => void) | null>(null);
  const [indo, setIndo] = useState(false);
  const parado = indo || desligado;

  async function agir(fazer: () => Promise<CartaoAlice>) {
    setIndo(true);
    try {
      const novo = await fazer();
      setC(novo);
      setFalhou(null);
      setMudando(false);
      AccessibilityInfo.announceForAccessibility(novo.partes?.join("") ?? novo.frase ?? "");
      if (novo.situacao === "criado") aoCriar();
    } catch {
      setFalhou(() => () => agir(fazer));
    } finally {
      setIndo(false);
    }
  }
  const aceitar = (m: MudancaCartao = {}) => agir(() => api.aceitarCartao(c.id, m));
  const recusar = () => agir(() => api.recusarCartao(c.id));

  const envio = arquivoEnviado(c.pedido, new Date());
  if (envio)
    return (
      <View style={s.resolvido}>
        <Desenho n={envio.ok ? "check" : "alert"} t={20} c={envio.ok ? cor.verde : cor.apagar} e={2.1} />
        <View style={{ flex: 1, gap: 6 }}>
          <T style={s.resolvidoTexto}>
            <T style={[s.resolvidoTexto, el.forte]}>{envio.forte}</T>
            {envio.resto}
          </T>
          <View style={s.links}>
            <Pressable accessibilityRole="button" onPress={verAprovacoes}>
              <T style={s.link}>Ver em Aprovações</T>
            </Pressable>
          </View>
        </View>
      </View>
    );

  if (cartaoResolvido(c)) {
    const ok = cartaoDeuCerto(c);
    const link = (rotulo: string, aoTocar: () => void) => (
      <Pressable accessibilityRole="button" onPress={aoTocar} disabled={!/^(Ver|Abrir)/.test(rotulo) && parado}>
        <T style={s.link}>{rotulo}</T>
      </Pressable>
    );
    return (
      <View style={s.resolvido}>
        <Desenho n={ok ? "check" : "x"} t={20} c={ok ? cor.verde : cor.nevoa} e={2.1} />
        <View style={{ flex: 1, gap: 6 }}>
          <T style={s.resolvidoTexto}>
            {c.partes ? (
              <>
                {c.partes[0]}
                <T style={[s.resolvidoTexto, el.forte]}>{c.partes[1]}</T>
                {c.partes[2]}
              </>
            ) : (
              c.frase
            )}
            {c.agenda_ficou === "ok" ? " Também marquei na Google Agenda." : ""}
          </T>
          {c.agenda_ficou === "falhou" && (
            <Alerta texto="Não consegui marcar na Google Agenda. O lembrete continua valendo." />
          )}
          {falhou && <Alerta texto="Não consegui fazer isso agora. Tente de novo." />}
          <View style={s.links}>
            {cartaoDesfaz(c) && link("Desfazer", () => agir(() => api.desfazerCartao(c.id)))}
            {["criado", "mudado", "feito"].includes(c.situacao) &&
              link("Ver em Avisos", () => verAvisos(c.situacao === "feito" ? undefined : c.lembrete))}
            {c.situacao === "recusado" &&
              (c.tipo === "lembrete" || c.tipo === "tarefa") &&
              link(c.tipo === "tarefa" ? "Agendar mesmo assim" : "Criar mesmo assim", () => aceitar())}
            {c.situacao === "resolvido" && link("Abrir em Aprovações", verAprovacoes)}
          </View>
        </View>
      </View>
    );
  }

  const varios = c.itens.length > 1;
  const [item] = c.itens;
  return (
    <View style={s.cartao}>
      <Selo tipo={c.tipo} texto={varios ? `${c.itens.length} lembretes` : undefined} />
      {falhou ? (
        <>
          <T style={s.titulo}>{c.itens.map((i) => i.titulo).join("; ")}</T>
          {!varios && !!item.em && <Quando item={item} />}
          <Alerta texto={CARTAO_NAO_DEU[c.tipo]} />
          <View style={s.botoes}>
            <Btn rotulo="Tentar de novo" disabled={parado} onPress={falhou} />
            <Btn rotulo="Agora não" tipo="texto" style={s.texto} onPress={() => setFalhou(null)} />
          </View>
        </>
      ) : mudando ? (
        <Mudar api={api} c={c} parado={parado} aoCriar={aceitar} aoCancelar={() => setMudando(false)} />
      ) : (
        <Corpo
          c={c}
          parado={parado}
          aceitar={aceitar}
          recusar={recusar}
          mudar={() => setMudando(true)}
          verAprovacoes={verAprovacoes}
        />
      )}
    </View>
  );
}

function Quando({ item }: { item: ItemCartao }) {
  return (
    <LinhaComDesenho n={item.repete ? "repeat" : "clock"}>
      <T>{item.evento ? `${item.evento} ` : ""}</T>
      <T style={el.forte}>{item.negrito}</T>
      <T>{item.resto ? ` ${item.resto}` : ""}</T>
    </LinhaComDesenho>
  );
}

function Corpo({
  c,
  parado,
  aceitar,
  recusar,
  mudar,
  verAprovacoes,
}: {
  c: CartaoAlice;
  parado: boolean;
  aceitar: (m?: MudancaCartao) => void;
  recusar: () => void;
  mudar: () => void;
  verAprovacoes: () => void;
}) {
  const [item] = c.itens;
  const [ficha, setFicha] = useState<string | null>(null);
  const [marcados, setMarcados] = useState(() => c.itens.map(() => true));
  const [naAgenda, setNaAgenda] = useState(false);
  const agoraNao = <Btn rotulo="Agora não" tipo="texto" disabled={parado} onPress={recusar} style={s.texto} />;
  const botaoMudar = <Btn rotulo="Mudar" tipo="secundario" disabled={parado} onPress={mudar} />;
  const principal = (rotulo: string, m: MudancaCartao = {}, desligado = false) => (
    <Btn rotulo={rotulo} disabled={parado || desligado} onPress={() => aceitar(m)} />
  );
  const outro = (rotulo: string, aoTocar: () => void) => (
    <Btn rotulo={rotulo} tipo="secundario" disabled={parado} onPress={aoTocar} />
  );

  if (c.tipo === "pedido")
    return (
      <>
        <T style={s.titulo}>{c.pedido?.titulo}</T>
        <T style={s.rascunho}>{c.pedido?.texto}</T>
        {c.pedido?.arquivo && (
          <LinhaComDesenho n="arquivo">
            <T>{c.pedido.arquivo}</T>
          </LinhaComDesenho>
        )}
        <T style={s.pe}>Vai sair em seu nome, então espera o seu sim. Sem ele, nada é enviado.</T>
        <View style={s.botoes}>
          <Btn rotulo="Abrir em Aprovações" onPress={verAprovacoes} />
        </View>
      </>
    );
  if (c.itens.length > 1) {
    const quais = marcados.flatMap((m, i) => (m ? [i] : []));
    return (
      <>
        <View>
          {c.itens.map((i, n) => (
            <Pressable
              key={`${i.titulo}-${i.em}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: marcados[n] }}
              accessibilityLabel={`Criar: ${i.titulo}`}
              onPress={() => setMarcados((ms) => ms.map((m, k) => (k === n ? !m : m)))}
              style={s.um}
            >
              <Caixa marcada={marcados[n]} />
              <View style={{ flex: 1, gap: 2 }}>
                <T style={{ lineHeight: 22, fontFamily: fonte.sansForte }}>{i.titulo}</T>
                <T style={{ fontSize: 14, color: cor.nevoa }}>
                  {`${i.linha ?? ""}${i.frente ? ` · frente ${i.frente.nome}` : ""}`}
                </T>
              </View>
            </Pressable>
          ))}
        </View>
        <View style={s.botoes}>
          {principal(quais.length > 1 ? `Criar os ${quais.length}` : "Criar lembrete", { quais }, !quais.length)}
          {agoraNao}
        </View>
      </>
    );
  }
  const titulo = <T style={s.titulo}>{item.titulo}</T>;
  if (c.situacao === "sem_hora")
    return (
      <>
        {titulo}
        <T style={{ fontSize: 15, color: cor.apoio }}>Quando eu te lembro?</T>
        <Fichas
          itens={[...fichasDeQuando(new Date()), OUTRA_HORA]}
          escolhida={ficha}
          aoEscolher={(t) => (t === OUTRA_HORA ? mudar() : setFicha(t))}
        />
        <View style={s.botoes}>
          {principal("Criar lembrete", ficha ? { quando: ficha } : {}, !ficha)}
          {agoraNao}
        </View>
      </>
    );
  if (c.situacao === "antigo")
    return (
      <>
        {titulo}
        <LinhaComDesenho n="clock">{c.frase}</LinhaComDesenho>
        {c.tipo !== "mudar" && <View style={s.botoes}>{outro(OUTRA_HORA, mudar)}</View>}
      </>
    );
  if (c.situacao === "passou")
    return (
      <>
        {titulo}
        <LinhaComDesenho n="clock">
          <T>{`${item.resto} `}</T>
          <T style={el.forte}>{item.negrito}</T>
        </LinhaComDesenho>
        <View style={s.botoes}>
          {principal("Criar para amanhã")}
          {botaoMudar}
          {agoraNao}
        </View>
      </>
    );
  if (c.situacao === "igual")
    return (
      <>
        {titulo}
        <LinhaComDesenho n="info">
          <T>Você já tem um lembrete parecido: </T>
          <T style={el.forte}>{c.parecido}</T>
        </LinhaComDesenho>
        <View style={s.botoes}>
          <Btn rotulo="Ficar com o que já tenho" disabled={parado} onPress={recusar} />
          {outro("Criar mais um", () => aceitar())}
        </View>
      </>
    );
  if (c.tipo === "mudar")
    return (
      <>
        {titulo}
        <LinhaComDesenho n="clock">
          <T>{item.dia ? `${item.dia}, ` : ""}</T>
          <T style={{ textDecorationLine: "line-through", color: cor.nevoa }}>{item.antes}</T>
          <T style={el.forte}>{` ${item.depois}`}</T>
        </LinhaComDesenho>
        <View style={s.botoes}>
          {principal(item.botao_sim ?? "Mudar")}
          {outro(item.botao_nao ?? "Manter", recusar)}
        </View>
      </>
    );
  if (c.tipo === "apagar")
    return (
      <>
        {titulo}
        <LinhaComDesenho n="clock">{item.linha}</LinhaComDesenho>
        <View style={s.botoes}>
          <Btn
            rotulo="Apagar lembrete"
            disabled={parado}
            onPress={() => aceitar()}
            style={{ backgroundColor: cor.apagar }}
          />
          {outro("Manter", recusar)}
        </View>
      </>
    );
  if (c.tipo === "tarefa")
    return (
      <>
        {titulo}
        <Quando item={item} />
        <FrenteOuSem frente={item.frente} />
        <T style={s.pe}>
          Na hora, eu leio o que precisar e deixo um relatório na frente. Não mando mensagem nem gasto nada.
        </T>
        <View style={s.botoes}>
          {principal("Agendar tarefa")}
          {outro("Só me lembrar", () => aceitar({ so_lembrar: true }))}
        </View>
      </>
    );
  return (
    <>
      {titulo}
      <Quando item={item} />
      <FrenteOuSem frente={item.frente} />
      {c.agenda && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: naAgenda }}
          onPress={() => setNaAgenda(!naAgenda)}
          style={s.agenda}
        >
          <Caixa marcada={naAgenda} />
          <T style={{ flex: 1, fontSize: 15 }}>Marcar também na Google Agenda</T>
        </Pressable>
      )}
      <T style={s.pe}>Na hora, eu te aviso no PC e no celular.</T>
      <View style={s.botoes}>
        {principal("Criar lembrete", c.agenda && naAgenda ? { na_agenda: true } : {})}
        {botaoMudar}
        {agoraNao}
      </View>
    </>
  );
}

function Mudar({
  api,
  c,
  parado,
  aoCriar,
  aoCancelar,
}: {
  api: ApiAlice;
  c: CartaoAlice;
  parado: boolean;
  aoCriar: (m: MudancaCartao) => void;
  aoCancelar: () => void;
}) {
  const [item] = c.itens;
  const [titulo, setTitulo] = useState(item.titulo);
  const [quando, setQuando] = useState(["antigo", "sem_hora"].includes(c.situacao) ? "" : item.quando);
  const [frente, setFrente] = useState(item.frente);
  const leitura = useLeitura(api, quando);
  return (
    <View style={{ gap: 12 }}>
      <Campo rotulo="O que lembrar" valor={titulo} aoMudar={setTitulo} />
      <Campo rotulo="Quando" valor={quando} aoMudar={setQuando} leitura={leitura} focar />
      <Fichas escolhida={quando} aoEscolher={setQuando} />
      <SeletorFrente api={api} valor={frente} aoMudar={setFrente} />
      <View style={s.botoes}>
        <Btn
          rotulo={c.tipo === "tarefa" ? "Agendar tarefa" : "Criar lembrete"}
          disabled={parado || !titulo.trim() || !leitura.texto}
          onPress={() => aoCriar({ titulo, quando, frente_id: frente?.id ?? null })}
        />
        <Btn rotulo="Cancelar" tipo="texto" onPress={aoCancelar} style={s.texto} />
      </View>
    </View>
  );
}

/** Na primeira vez que ele cria um lembrete por aqui (quadro 16). */
export function QuerAvisoAqui({ aoEscolher }: { aoEscolher: (sim: boolean) => void }) {
  return (
    <View style={s.permissao}>
      <T accessibilityRole="header" style={{ fontFamily: fonte.sansForte }}>
        Quer o aviso neste celular também?
      </T>
      <T style={{ fontSize: 15, lineHeight: 22, color: cor.apoio }}>
        O celular avisa na hora, mesmo com o PC desligado.
      </T>
      <View style={s.botoes}>
        <Btn rotulo="Avisar neste celular" onPress={() => aoEscolher(true)} />
        <Btn rotulo="Só no PC" tipo="texto" onPress={() => aoEscolher(false)} />
      </View>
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
  },
  titulo: { fontSize: 17, lineHeight: 23, fontFamily: fonte.sansForte },
  pe: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
  rascunho: { fontFamily: fonte.serif, fontSize: 17, lineHeight: 26 },
  botoes: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
  texto: { paddingHorizontal: 8 },
  um: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: cor.linhaSuave,
  },
  agenda: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  resolvido: {
    flexDirection: "row",
    gap: 12,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  resolvidoTexto: { fontSize: 15, lineHeight: 22 },
  links: { flexDirection: "row", flexWrap: "wrap", columnGap: 14 },
  link: {
    minHeight: 32,
    lineHeight: 32,
    fontSize: 15,
    fontFamily: fonte.sansForte,
    color: cor.ultramar,
    textDecorationLine: "underline",
  },
  permissao: { backgroundColor: "#E6E7FB", borderRadius: 16, padding: 16, gap: 10 },
});
