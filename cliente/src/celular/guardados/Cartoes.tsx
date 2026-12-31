/** Embaixo de uma resposta, no celular: o que ela guardou, o que pergunta antes de guardar e o que é do cofre. */
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { type ClicarNoCartao, useCartoesGuardados, useCliqueNoCartao } from "../../comum/guardados";
import {
  type ApiAlice,
  type CartaoGuardado,
  type CliqueGuardado,
  daquiA,
  diaDoMes,
  frasesDoEscondido,
  type NomeDesenho,
  soLinha,
  type Vence,
} from "../../nucleo";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Alerta } from "../componentes/lembretes";
import { f, Nota, Resumo } from "../ferramentas/pecas";
import { cor, fonte } from "../tema";
import { EscreverNota, ProtegerDado } from "./Dados";
import { CIFRADA, TrocarSegredo, usePastas } from "./Escrever";
import { Bolas, CampoTexto, Chip, EscolhaPasta, Link, Marca, QuandoVence, usePareado, useRevelar } from "./pecas";

type De<K extends CartaoGuardado["tipo"]> = Extract<CartaoGuardado, { tipo: K }>;
export type Ir = {
  item: (id: string) => void;
  nota: (id: string) => void;
  conversa: (id: string, titulo: string, mensagem?: number) => void;
};
type Mudar = (c: CartaoGuardado, novos: CartaoGuardado[]) => void;

/** `ultima`: numa resposta antiga ficam só as linhas do que foi guardado, sem as perguntas. */
export function CartoesDoGuardado({
  cartoes,
  ultima,
  ir,
  recarregar,
}: {
  cartoes: CartaoGuardado[];
  ultima: boolean;
  ir: Ir;
  /** a mensagem dele mudou (algo foi escondido, esquecido ou voltou a aparecer) */
  recarregar: () => void;
}) {
  const [lista, mudar] = useCartoesGuardados(cartoes);
  const { api, pcLigado } = usePareado();
  return lista
    .filter((c) => ultima || soLinha(c))
    .map((c) => (
      <Cartao key={c.id} c={c} api={api} pcLigado={pcLigado} ir={ir} recarregar={recarregar} aoMudar={mudar} />
    ));
}

type DoCartao = { api: ApiAlice; ir: Ir; clicar: ClicarNoCartao; parado: boolean; aoMudar: Mudar };
function Cartao({
  c,
  api,
  pcLigado,
  ir,
  recarregar,
  aoMudar,
}: {
  c: CartaoGuardado;
  api: ApiAlice;
  pcLigado: boolean;
  ir: Ir;
  recarregar: () => void;
  aoMudar: Mudar;
}) {
  const { clicar, erro, ocupado } = useCliqueNoCartao(api, c, aoMudar, recarregar);
  const miolo = Miolo(c, { api, ir, clicar, parado: ocupado || !pcLigado, aoMudar });
  if (!miolo && !erro) return null;
  return (
    <View style={{ gap: 10 }}>
      {miolo}
      {erro && <Alerta texto={erro} />}
    </View>
  );
}

function Miolo(c: CartaoGuardado, d: DoCartao): React.ReactNode {
  const { clicar, parado, ir } = d;
  const botao = (rotulo: string, acao: string, tipo?: "secundario" | "texto", corpo?: CliqueGuardado) => (
    <Btn rotulo={rotulo} tipo={tipo} disabled={parado} style={s.botao} onPress={() => clicar(acao, corpo)} />
  );
  switch (c.tipo) {
    case "dado_guardado":
      return <Guardou c={c} {...d} />;
    case "cofre_guardou":
      return (
        <Linha
          icone="lock"
          texto={`**${[c.nome, c.campo].filter(Boolean).join(", ")}** está no cofre${c.pasta ? `, em ${c.pasta}.` : "."}`}
        >
          <Link rotulo="Ver no cofre" aoTocar={() => ir.item(c.item)} />
        </Linha>
      );
    case "nota_sugerida":
      return <Sugestao c={c} {...d} />;
    case "nota_completar":
      if (c.resolvida === "guardada")
        return (
          <Linha icone="check" texto={`Coloquei em **${c.nome}**.`}>
            <Link rotulo="Abrir" aoTocar={() => ir.nota(c.nota)} />
          </Linha>
        );
      return c.resolvida ? null : (
        <View style={f.botoes}>
          {botao("Colocar na nota", "guardar")}
          {botao("Não precisa", "nao", "secundario")}
        </View>
      );
    case "dado_trocar":
      if (c.resolvida === "trocado")
        return <Linha icone="etiqueta" texto={`Troquei **${c.sobre}, ${c.nome}: ${c.valor}**.`} />;
      return c.resolvida ? null : (
        <View style={f.botoes}>
          {botao(`Trocar para ${c.valor}`, "trocar")}
          {botao("Deixar como está", "nao", "secundario")}
        </View>
      );
    case "dado_guardar":
      return c.resolvida ? null : (
        <View style={f.botoes}>
          {botao("Guardar", "guardar")}
          {botao("Não", "nao", "secundario")}
        </View>
      );
    case "dado_escrever":
      return c.resolvida ? null : <Escrever c={c} {...d} />;
    case "escondido":
      return c.resolvida || c.pediu ? null : (
        <View style={f.botoes}>
          {botao("Guardar no cofre", "cofre")}
          {c.numero && botao("Pode deixar aberto", "aberto", "secundario")}
          {c.numero ? botao("Não guardar", "apagar", "texto") : botao("Apagar de vez", "apagar", "secundario")}
          {!c.numero && botao(frasesDoEscondido(c).naoEra, "nao_era", "texto")}
        </View>
      );
    case "cofre_pedir":
      return c.resolvida ? null : <Pedir c={c} {...d} />;
    case "cofre_mostrar":
      return <Mostrar c={c} {...d} />;
    case "cofre_trocar":
      return c.resolvida ? null : <Trocar c={c} {...d} />;
    case "ja_sabia":
      if (c.resolvida === "esquecida") return <Linha icone="check" texto="Esqueci. O número ficou só no cofre." />;
      return c.resolvida ? null : (
        <Nota
          texto={`**Você já tinha me contado este número em ${diaDoMes(c.dia)}.** Para ele ficar só no cofre, preciso esquecer ${c.n > 1 ? `as ${c.n} mensagens em que ele aparece` : "aquela mensagem"}.`}
        >
          <View style={f.botoes}>
            {botao(c.n > 1 ? "Esquecer as mensagens" : "Esquecer a mensagem", "esquecer")}
            {botao("Deixar como está", "nao", "secundario")}
          </View>
        </Nota>
      );
  }
}

/** "Guardei Carro, Placa: ABC1D23 nos seus dados.", com os links embaixo. */
function Linha({ icone, texto, children }: { icone: NomeDesenho; texto: string; children?: React.ReactNode }) {
  return (
    <View style={s.linha}>
      <View style={s.linhaCima}>
        <Desenho n={icone} t={20} c={cor.verde} e={2} />
        <Resumo texto={texto} style={s.linhaTexto} />
      </View>
      {children && <View style={s.links}>{children}</View>}
    </View>
  );
}

function Guardou({ c, api, ir, clicar, parado, aoMudar }: DoCartao & { c: De<"dado_guardado"> }) {
  const [aberta, setAberta] = useState<"corrigir" | "proteger" | null>(null);
  const [valor, setValor] = useState(c.valor);
  const { item } = c;
  if (c.resolvida === "protegido")
    return (
      <Linha icone="lock" texto={`**${c.no_cofre || c.sobre}, ${c.nome}** está no cofre.`}>
        {item && <Link rotulo="Ver no cofre" aoTocar={() => ir.item(item)} />}
      </Linha>
    );
  if (c.resolvida) return null;
  if (aberta === "corrigir")
    return (
      <EscreverAqui
        rotulo={`${c.sobre}, ${c.nome}`}
        sim="Salvar"
        valor={valor}
        aoMudar={setValor}
        parado={parado}
        aoFechar={() => setAberta(null)}
        aoEnviar={async () => {
          if (await clicar("corrigir", { valor: valor.trim() })) setAberta(null);
        }}
      />
    );
  return (
    <>
      <Linha icone="etiqueta" texto={`Guardei **${c.sobre}, ${c.nome}: ${c.valor}** nos seus dados.`}>
        <Link rotulo="Corrigir" desligado={parado} aoTocar={() => setAberta("corrigir")} />
        <Link rotulo="Proteger" desligado={parado} aoTocar={() => setAberta("proteger")} />
        <Link rotulo="Não guardar" desligado={parado} aoTocar={() => clicar("nao")} />
      </Linha>
      {aberta === "proteger" && (
        <ProtegerDado
          api={api}
          dado={{ id: c.dado, nome: c.nome }}
          proteger={async (esquecer) => {
            const r = await api.clicarGuardado(c.id, "proteger", { esquecer });
            aoMudar(r.cartao, r.novos);
          }}
          aoProteger={() => setAberta(null)}
          aoFechar={() => setAberta(null)}
        />
      )}
    </>
  );
}

function EscreverAqui({
  rotulo,
  sim,
  valor,
  aoMudar,
  parado,
  aoEnviar,
  aoFechar,
}: {
  rotulo: string;
  sim: string;
  valor: string;
  aoMudar: (v: string) => void;
  parado: boolean;
  aoEnviar: () => void;
  aoFechar: () => void;
}) {
  return (
    <View style={[s.linha, { gap: 12 }]}>
      <CampoTexto rotulo={rotulo} valor={valor} aoMudar={aoMudar} foco />
      <View style={f.botoes}>
        <Btn rotulo={sim} disabled={parado || !valor.trim()} style={s.botao} onPress={aoEnviar} />
        <Btn rotulo="Cancelar" tipo="texto" style={s.botao} onPress={aoFechar} />
      </View>
    </View>
  );
}

function Escrever({ c, ir, clicar, parado }: DoCartao & { c: De<"dado_escrever"> }) {
  const [abriu, setAbriu] = useState(false);
  const [valor, setValor] = useState("");
  if (abriu)
    return (
      <EscreverAqui
        rotulo={`${c.sobre}, ${c.nome}`}
        sim="Guardar"
        valor={valor}
        aoMudar={setValor}
        parado={parado}
        aoFechar={() => setAbriu(false)}
        aoEnviar={() => clicar("guardar", { valor: valor.trim() })}
      />
    );
  return (
    <View style={[f.botoes, { alignItems: "center" }]}>
      <Btn
        rotulo={`Escrever ${c.nome.charAt(0).toLowerCase()}${c.nome.slice(1)}`}
        tipo="secundario"
        disabled={parado}
        style={s.botao}
        onPress={() => setAbriu(true)}
      />
      {c.conversa && (
        <Link
          rotulo="Ver a conversa"
          aoTocar={() => c.conversa && ir.conversa(c.conversa.id, c.conversa.titulo, c.conversa.mensagem)}
        />
      )}
    </View>
  );
}

function Sugestao({ c, ir, clicar, parado }: DoCartao & { c: De<"nota_sugerida"> }) {
  const [editando, setEditando] = useState(false);
  const protegidos = c.protegidos ?? [];
  const cofre = protegidos.length > 0;
  const { nota } = c;
  if (c.resolvida === "guardada")
    return (
      <Linha
        icone="check"
        texto={`**${c.nome}** está em Dados e notas${cofre ? `, e ${protegidos.join(", ")} no cofre` : ""}.`}
      >
        {nota && <Link rotulo="Abrir" aoTocar={() => ir.nota(nota)} />}
        {!cofre && <Link rotulo="Desfazer" desligado={parado} aoTocar={() => clicar("desfazer")} />}
      </Linha>
    );
  if (c.resolvida) return null;
  return (
    <View accessibilityLabel={`Nota sugerida: ${c.nome}`} style={s.sugestao}>
      <View style={s.sugestaoTopo}>
        <Marca tipo="nota" />
        <View style={{ flex: 1 }}>
          <T accessibilityRole="header" style={f.vazioTitulo}>
            {c.nome}
          </T>
          <T style={f.pequeno}>{c.quem ? `Nota aberta, veio de ${c.quem}` : "Nota aberta"}</T>
        </View>
        <Link rotulo="Editar" desligado={parado} aoTocar={() => setEditando(true)} />
      </View>
      <View>
        {c.linhas.map(([nome, valor], i) => (
          <View key={`${nome}${valor}`} style={[s.par, i < c.linhas.length - 1 && s.parDivisa]}>
            {!!nome && <T style={s.parNome}>{nome}</T>}
            {protegidos.includes(nome) ? (
              <Chip icone="lock" texto="vai para o cofre" />
            ) : (
              <T style={[s.parValor, !!nome && { fontFamily: fonte.sansForte }]}>{valor}</T>
            )}
          </View>
        ))}
      </View>
      <View style={f.botoes}>
        <Btn
          rotulo={cofre ? "Guardar assim" : "Guardar a nota"}
          disabled={parado}
          style={s.botao}
          onPress={() => clicar("guardar")}
        />
        <Btn
          rotulo={cofre ? "Não guardar" : "Não precisa"}
          tipo="secundario"
          disabled={parado}
          style={s.botao}
          onPress={() => clicar("nao")}
        />
      </View>
      {editando && (
        <EscreverNota
          titulo="Antes de guardar"
          sim="Guardar a nota"
          nome={c.nome}
          texto={c.linhas
            .filter(([n]) => !protegidos.includes(n))
            .map(([n, v]) => (n ? `${n}: ${v}` : v))
            .join("\n")}
          semQuem
          aoFechar={() => setEditando(false)}
          aoGuardar={async (n) => {
            setEditando(false);
            await clicar("guardar", { nome: n.nome, texto: n.texto });
          }}
        />
      )}
    </View>
  );
}

/** "Cole a chave aqui embaixo, assim ela não fica na conversa." */
function Pedir({ c, api, clicar, parado }: DoCartao & { c: De<"cofre_pedir"> }) {
  const pastas = usePastas(api);
  const [escolhida, setPasta] = useState<string | null | undefined>(undefined);
  const [valor, setValor] = useState("");
  const [usuario, setUsuario] = useState("");
  const [site, setSite] = useState(c.site);
  const [vence, setVence] = useState<Vence>(
    c.item === "chave" ? { ciclo: 90, vence_em: daquiA(90) } : { ciclo: null, vence_em: null },
  );
  const pasta = escolhida === undefined ? (pastas.find((p) => p.nome === c.pasta)?.id ?? null) : escolhida;
  const rotulo = { login: "Senha", chave: "Chave", dado: c.campo || "Valor", nota: "Nota" }[c.item];
  return (
    <View style={[s.sugestao, { gap: 14 }]}>
      <View style={[f.tipo, { alignSelf: "flex-start" }]}>
        <Desenho n="lock" t={14} e={2} />
        <T style={f.tipoTexto}>Cofre</T>
      </View>
      <T accessibilityRole="header" style={f.vazioTitulo}>{`Guardar ${c.nome}`}</T>
      {c.item === "login" && (
        <>
          <CampoTexto rotulo="Site" valor={site} aoMudar={setSite} teclado="url" />
          <CampoTexto rotulo="Usuário" valor={usuario} aoMudar={setUsuario} teclado="email-address" />
        </>
      )}
      <CampoTexto
        rotulo={rotulo}
        secreto={c.item !== "nota"}
        linhas={c.item === "nota" ? 4 : undefined}
        valor={valor}
        aoMudar={setValor}
        ajuda={`${CIFRADA} Não entra na conversa nem na memória.`}
      />
      <EscolhaPasta pastas={pastas} valor={pasta} aoMudar={setPasta} />
      <QuandoVence valor={vence} aoMudar={setVence} />
      <View style={f.botoes}>
        <Btn
          rotulo="Guardar no cofre"
          disabled={parado || !valor}
          style={s.botao}
          onPress={async () => {
            if (await clicar("guardar", { valor, usuario, site, pasta_id: pasta, ...vence })) setValor("");
          }}
        />
        <Btn rotulo="Cancelar" tipo="texto" disabled={parado} style={s.botao} onPress={() => clicar("nao")} />
      </View>
    </View>
  );
}

/** Ele perguntou um valor do cofre: aparece só para ele, depois da digital, e não entra na conversa. */
function Mostrar({ c, api, ir, parado }: DoCartao & { c: De<"cofre_mostrar"> }) {
  const [copiou, setCopiou] = useState<string | null>(null);
  const rev = useRevelar(api, (a) => setCopiou(a?.texto ?? null));
  const nome = c.campo || c.nome;
  if (c.tipo_do_item === "login" || c.tipo_do_item === "chave")
    return (
      <Linha icone="lock" texto={`**${c.nome}**`}>
        <Link rotulo="Ver no cofre" aoTocar={() => ir.item(c.item)} />
      </Linha>
    );
  return (
    <>
      <View style={s.linha}>
        <View style={s.linhaCima}>
          <Desenho n={c.tipo_do_item === "nota" ? "nota" : "etiqueta"} t={20} c={cor.verde} e={2} />
          <T style={[s.linhaTexto, { flex: 1 }]}>
            {`${nome} `}
            {rev.visto ? <T style={s.valor}>{rev.visto.valor}</T> : <Bolas />}
          </T>
        </View>
        <View style={s.links}>
          <Link
            rotulo={rev.visto ? "Esconder" : "Mostrar"}
            desligado={parado || rev.esperando}
            aoTocar={() => (rev.visto ? rev.esconder() : rev.mostrar(c.item, c.campo, nome))}
          />
          <Link rotulo="Copiar" desligado={parado || rev.esperando} aoTocar={() => rev.copiar(c.item, c.campo, nome)} />
        </View>
      </View>
      {rev.erro ? (
        <Alerta texto={rev.erro} />
      ) : (
        <T style={f.pequeno}>{copiou ?? "Mostrar pede a digital. O valor não fica gravado na conversa."}</T>
      )}
    </>
  );
}

function Trocar({ c, api, ir, parado }: DoCartao & { c: De<"cofre_trocar"> }) {
  const [aberta, setAberta] = useState(false);
  const [trocou, setTrocou] = useState(false);
  if (trocou)
    return (
      <Linha icone="check" texto={`**${c.nome}** foi trocada. Pode me pedir de novo.`}>
        <Link rotulo="Ver no cofre" aoTocar={() => ir.item(c.item)} />
      </Linha>
    );
  return (
    <View style={f.botoes}>
      <Btn rotulo="Trocar a chave" disabled={parado} style={s.botao} onPress={() => setAberta(true)} />
      {aberta && (
        <TrocarSegredo
          api={api}
          item={{ id: c.item, nome: c.nome, tipo: "chave", ciclo: null }}
          aoFechar={() => setAberta(false)}
          aoTrocar={() => {
            setAberta(false);
            setTrocou(true);
          }}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  botao: { paddingHorizontal: 16 },
  linha: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 6,
  },
  linhaCima: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  linhaTexto: { flexShrink: 1, fontSize: 15, lineHeight: 21.8 },
  links: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    alignContent: "center",
    gap: 18,
    minHeight: 36,
    paddingLeft: 30,
  },
  valor: { fontSize: 17, lineHeight: 21.8, fontFamily: fonte.sansForte },
  sugestao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 16,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 10,
  },
  sugestaoTopo: { flexDirection: "row", alignItems: "center", gap: 12 },
  par: { paddingVertical: 6 },
  parDivisa: { borderBottomWidth: 1, borderBottomColor: cor.linhaSuave },
  parNome: { fontSize: 14, lineHeight: 20.3, color: cor.nevoa },
  parValor: { fontSize: 15, lineHeight: 21.8 },
});
