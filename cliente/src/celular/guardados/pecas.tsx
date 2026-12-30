/** Peças do cofre e dos dados no celular (canvas "Alice: ferramentas, cofre e mexer no PC", 30/12/2026). */
import * as LocalAuthentication from "expo-local-authentication";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  type KeyboardTypeOptions,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  type ApiAlice,
  ateLongo,
  type CampoEditado,
  type Confirmado,
  campoVazio,
  comAno,
  copiou,
  daquiA,
  type ItemCofre,
  lerDiaDoCampo,
  type NomeDesenho,
  type PastaCofre,
  seloDaValidade,
  TIPOS_ITEM,
  type TipoItem,
  type Vence,
} from "../../nucleo";
import { copiarTexto } from "../arquivos/aparelho";
import { Btn, Desenho } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Alerta, Folha, l } from "../componentes/lembretes";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { f, TopoDeEditar } from "../ferramentas/pecas";
import { cor, corDeFrente, fonte, tom } from "../tema";

export function usePareado() {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  return { api, estado, canal, pcLigado: estado.tipo === "pronto" && estado.pcLigado };
}

const COR_DO_TIPO: Record<TipoItem, { fundo: string; letra: string }> = {
  login: corDeFrente.indigo,
  chave: corDeFrente.azul,
  dado: corDeFrente.verde,
  nota: corDeFrente.laranja,
};
export function Marca({ tipo }: { tipo: TipoItem }) {
  const c = COR_DO_TIPO[tipo];
  return (
    <View accessibilityLabel={TIPOS_ITEM[tipo].titulo} style={[g.marca, { backgroundColor: c.fundo }]}>
      <Desenho n={TIPOS_ITEM[tipo].icone} t={19} c={c.letra} />
    </View>
  );
}

/** `curto`: na lista só cabe "5 dias" ou "Venceu". */
export function SeloValidade({
  item,
  curto,
}: {
  item: Pick<ItemCofre, "vence_em" | "dias" | "situacao">;
  curto?: boolean;
}) {
  const { texto, tom: t } = seloDaValidade(item);
  if (!t) return null;
  const mau = t === "bad";
  return (
    <View style={[g.selo, { backgroundColor: mau ? "#FCE8E6" : tom.creme }]}>
      <T style={[g.seloTexto, { color: mau ? cor.apagar : tom.ambar }]}>
        {curto ? (mau ? "Venceu" : texto.replace("Vence em ", "").replace("Vence amanhã", "Amanhã")) : texto}
      </T>
    </View>
  );
}

/** O topo com a volta, o título grande e o botão do lado: "+" azul, ou os três pontinhos. */
export function TopoCom({
  volta,
  titulo,
  sub,
  aoVoltar,
  botao,
}: {
  volta: string;
  titulo: string;
  sub?: string;
  aoVoltar: () => void;
  botao?: { rotulo: string; aoTocar: () => void; pontos?: boolean; desligado?: boolean };
}) {
  return (
    <View style={f.topo}>
      <Pressable accessibilityRole="button" onPress={aoVoltar} style={f.volta}>
        <Desenho n="back" t={22} c={cor.ultramar} e={2} />
        <T style={f.voltaTexto}>{volta}</T>
      </Pressable>
      <View style={g.tituloLinha}>
        <T accessibilityRole="header" style={[f.titulo, { flex: 1 }]}>
          {titulo}
        </T>
        {botao && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={botao.rotulo}
            accessibilityState={{ disabled: !!botao.desligado }}
            disabled={botao.desligado}
            onPress={botao.aoTocar}
            hitSlop={botao.pontos ? 4 : 0}
            style={[botao.pontos ? g.pontos : g.mais, botao.desligado && { opacity: 0.45 }]}
          >
            {botao.pontos ? (
              <Desenho n="mais" t={20} c={cor.apoio} e={2} />
            ) : (
              <Desenho n="plus" t={22} c={cor.branco} e={2.2} />
            )}
          </Pressable>
        )}
      </View>
      {sub && <T style={g.sub}>{sub}</T>}
    </View>
  );
}

export function Procurar({ valor, rotulo, aoMudar }: { valor: string; rotulo: string; aoMudar: (v: string) => void }) {
  return (
    <View style={g.procura}>
      <Desenho n="search" t={18} c={cor.nevoa} e={2} />
      <TextInput
        value={valor}
        onChangeText={aoMudar}
        accessibilityLabel={rotulo}
        placeholder={rotulo}
        placeholderTextColor={cor.nevoa}
        returnKeyType="search"
        autoCorrect={false}
        maxLength={300}
        style={g.procuraCampo}
      />
    </View>
  );
}

export function Cab({ titulo, conta, children }: { titulo: string; conta?: number; children?: React.ReactNode }) {
  return (
    <View style={[f.cab, !!children && { alignItems: "center" }]}>
      <T accessibilityRole="header" style={f.cabTitulo}>
        {titulo}
      </T>
      {conta !== undefined && <T style={f.pequeno}>{conta}</T>}
      {children}
    </View>
  );
}

/** Uma linha que abre outra tela: a marca, o nome, o que diz embaixo e a seta. */
export function LinhaDoItem({
  tipo,
  nome,
  sub,
  selo,
  aoTocar,
  ultima,
}: {
  tipo: TipoItem;
  nome: string;
  sub?: string;
  selo?: React.ReactNode;
  aoTocar?: () => void;
  ultima?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole={aoTocar ? "button" : undefined}
      disabled={!aoTocar}
      onPress={aoTocar}
      style={({ pressed }) => [g.linha, !ultima && f.divisa, pressed && { opacity: 0.6 }]}
    >
      <Marca tipo={tipo} />
      <View style={{ flex: 1 }}>
        <T style={f.linhaTitulo}>{nome}</T>
        {!!sub && <T style={f.linhaSub}>{sub}</T>}
      </View>
      {selo}
      {aoTocar && <Desenho n="chev" t={18} c={cor.nevoa} e={2} />}
    </Pressable>
  );
}

/** Uma linha com desenho solto: quem usa, onde usou, o campo guardado. */
export function LinhaCom({
  icone,
  titulo,
  sub,
  children,
  acao,
  ultima,
}: {
  icone: NomeDesenho;
  titulo: string;
  sub?: string;
  children?: React.ReactNode;
  acao?: React.ReactNode;
  ultima?: boolean;
}) {
  return (
    <View style={[f.linha, !ultima && f.divisa]}>
      <View style={{ marginTop: 1 }}>
        <Desenho n={icone} t={22} c={cor.apoio} />
      </View>
      <View style={{ flex: 1 }}>
        <T style={f.linhaTitulo}>{titulo}</T>
        {!!sub && <T style={f.linhaSub}>{sub}</T>}
        {children}
      </View>
      {acao}
    </View>
  );
}

export function Link({
  rotulo,
  dizer,
  aoTocar,
  desligado,
}: {
  rotulo: string;
  /** o que o leitor de tela diz, quando só o rótulo não basta */
  dizer?: string;
  aoTocar: () => void;
  desligado?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dizer}
      disabled={desligado}
      onPress={aoTocar}
      hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
    >
      <T style={[f.link, { fontSize: 15 }]}>{rotulo}</T>
    </Pressable>
  );
}

export function Tirar({ de, aoTocar }: { de: string; aoTocar: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Tirar: ${de}`} onPress={aoTocar} style={f.tirar}>
      <T style={f.tirarTexto}>Tirar</T>
    </Pressable>
  );
}

/** O que está escondido por segurança, no lugar do valor. */
export function Chip({ texto, icone = "etiqueta" }: { texto: string; icone?: NomeDesenho }) {
  return (
    <View style={g.chip}>
      <Desenho n={icone} t={14} c={cor.apoio} e={2} />
      <T style={g.chipTexto}>{texto}</T>
    </View>
  );
}
export const Bolas = ({ n = 7 }: { n?: number }) => (
  <T accessibilityLabel="Escondido" style={{ letterSpacing: 3 }}>
    {"•".repeat(n)}
  </T>
);

export function CampoTexto({
  rotulo,
  valor,
  aoMudar,
  secreto,
  linhas,
  ajuda,
  erro,
  foco,
  dica,
  teclado,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  secreto?: boolean;
  linhas?: number;
  ajuda?: string;
  erro?: string | null;
  foco?: boolean;
  dica?: string;
  teclado?: KeyboardTypeOptions;
}) {
  const cru = secreto || !!teclado;
  return (
    <View>
      <T style={f.rotulo}>{rotulo}</T>
      <TextInput
        value={valor}
        onChangeText={aoMudar}
        accessibilityLabel={rotulo}
        placeholder={dica}
        placeholderTextColor={cor.nevoa}
        secureTextEntry={secreto}
        autoFocus={foco}
        multiline={!!linhas}
        maxLength={linhas ? 20_000 : 4_000}
        keyboardType={teclado}
        autoComplete={secreto ? "off" : undefined}
        // o teclado não aprende nem corrige senha, chave, site ou usuário
        {...(cru && { autoCorrect: false, autoCapitalize: "none" as const, spellCheck: false })}
        style={[
          f.campo,
          !!linhas && { minHeight: 24 * linhas + 22, paddingVertical: 11, textAlignVertical: "top", lineHeight: 24 },
          !!erro && f.campoRuim,
        ]}
      />
      {erro ? (
        <View style={{ marginTop: 6 }}>
          <Alerta texto={erro} />
        </View>
      ) : (
        ajuda && <T style={g.ajuda}>{ajuda}</T>
      )}
    </View>
  );
}

/** "O que é" e "Valor", em linhas. No cofre o valor fica escondido, com o olho; em dados abertos, com o x para tirar. */
export function Campos({
  campos,
  aoMudar,
  secreto,
  erro,
}: {
  campos: CampoEditado[];
  aoMudar: (c: CampoEditado[]) => void;
  secreto?: boolean;
  erro?: { id: number; texto: string } | null;
}) {
  const mudar = (id: number, m: Partial<CampoEditado>) =>
    aoMudar(campos.map((c) => (c.id === id ? { ...c, ...m } : c)));
  return (
    <View accessibilityLabel="Campos">
      <View style={g.camposTopo}>
        <T style={[g.camposRotulo, { width: 116 }]}>O que é</T>
        <T style={g.camposRotulo}>Valor</T>
      </View>
      <View style={{ gap: 8 }}>
        {campos.map((c, i) => {
          const qual = c.nome.trim() || `campo ${i + 1}`;
          const ruim = erro?.id === c.id && f.campoRuim;
          return (
            <View key={c.id} style={g.camposLinha}>
              <TextInput
                value={c.nome}
                onChangeText={(nome) => mudar(c.id, { nome })}
                accessibilityLabel={`Nome do campo ${i + 1}`}
                maxLength={80}
                style={[f.campo, g.campoCurto, { width: 116 }, ruim]}
              />
              <TextInput
                value={c.valor}
                onChangeText={(valor) => mudar(c.id, { valor })}
                accessibilityLabel={`Valor de ${qual}`}
                placeholder={secreto && c.antes ? "Sem mudar" : undefined}
                placeholderTextColor={cor.nevoa}
                secureTextEntry={secreto && !c.aberto}
                autoComplete="off"
                autoCorrect={false}
                autoCapitalize={secreto ? "none" : "sentences"}
                spellCheck={false}
                maxLength={2_000}
                style={[f.campo, g.campoCurto, { flex: 1, minWidth: 0 }, ruim]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${secreto ? (c.aberto ? "Esconder" : "Mostrar") : "Tirar"} ${qual}`}
                onPress={() =>
                  secreto
                    ? mudar(c.id, { aberto: !c.aberto })
                    : aoMudar(campos.length > 1 ? campos.filter((o) => o.id !== c.id) : [campoVazio()])
                }
                style={g.campoBotao}
              >
                <Desenho n={secreto ? "eye" : "x"} t={secreto ? 20 : 18} c={c.aberto ? cor.ultramar : cor.apoio} />
              </Pressable>
            </View>
          );
        })}
      </View>
      {erro && (
        <View style={{ marginTop: 6 }}>
          <Alerta texto={erro.texto} />
        </View>
      )}
      <Pressable accessibilityRole="button" onPress={() => aoMudar([...campos, campoVazio()])} style={g.outro}>
        <Desenho n="plus" t={18} c={cor.ultramar} e={2} />
        <T style={g.outroTexto}>Adicionar outro campo</T>
      </Pressable>
    </View>
  );
}

export function EscolhaPasta({
  pastas,
  valor,
  aoMudar,
  rotulo = "Pasta",
}: {
  pastas: PastaCofre[];
  valor: string | null;
  aoMudar: (id: string | null) => void;
  rotulo?: string;
}) {
  const [aberta, setAberta] = useState(false);
  const opcoes = [...pastas.map((p) => ({ id: p.id as string | null, nome: p.nome })), { id: null, nome: "Sem pasta" }];
  const nome = opcoes.find((o) => o.id === valor)?.nome ?? "Sem pasta";
  return (
    <View>
      <T style={f.rotulo}>{rotulo}</T>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${rotulo}: ${nome}`}
        onPress={() => setAberta(true)}
        style={[f.campo, g.escolha]}
      >
        <T style={{ flex: 1, fontSize: 16 }}>{nome}</T>
        <Desenho n="down" t={18} c={cor.nevoa} e={2} />
      </Pressable>
      {aberta && (
        <Folha titulo={rotulo} aoFechar={() => setAberta(false)}>
          <View>
            <T accessibilityRole="header" style={g.folhaTitulo}>
              {rotulo}
            </T>
            {opcoes.map((o, i) => (
              <ItemDeFolha
                key={o.id ?? "sem"}
                icone="pasta"
                rotulo={o.nome}
                escolhido={o.id === valor}
                ultimo={i === opcoes.length - 1}
                aoTocar={() => {
                  setAberta(false);
                  aoMudar(o.id);
                }}
              />
            ))}
          </View>
        </Folha>
      )}
    </View>
  );
}

export function ItemDeFolha({
  icone,
  rotulo,
  escolhido,
  ultimo,
  perigo,
  aoTocar,
}: {
  icone: NomeDesenho;
  rotulo: string;
  escolhido?: boolean;
  ultimo?: boolean;
  perigo?: boolean;
  aoTocar: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityState={escolhido === undefined ? undefined : { selected: escolhido }}
      onPress={aoTocar}
      style={({ pressed }) => [g.itemFolha, !ultimo && f.divisa, pressed && { opacity: 0.6 }]}
    >
      <Desenho n={icone} t={22} c={perigo ? cor.apagar : cor.tinta} />
      <T style={[{ flex: 1 }, perigo && { color: cor.apagar }]}>{rotulo}</T>
      {escolhido && <Desenho n="check" t={20} c={cor.ultramar} e={2.2} />}
    </Pressable>
  );
}
export type AcaoDaFolha = { icone: NomeDesenho; rotulo: string; perigo?: boolean; fazer: () => void };
export function FolhaDeAcoes({ de, acoes, aoFechar }: { de: string; acoes: AcaoDaFolha[]; aoFechar: () => void }) {
  return (
    <Folha titulo={`Mais ações: ${de}`} aoFechar={aoFechar}>
      <View>
        <T accessibilityRole="header" style={g.folhaTitulo}>
          {de}
        </T>
        {acoes.map((a, i) => (
          <ItemDeFolha
            key={a.rotulo}
            {...a}
            ultimo={i === acoes.length - 1}
            aoTocar={() => {
              aoFechar();
              a.fazer();
            }}
          />
        ))}
      </View>
    </Folha>
  );
}

const PRAZOS = [
  { texto: "Não vence", dias: null },
  { texto: "90 dias", dias: 90 },
  { texto: "1 ano", dias: 365 },
];
/** "Outro" abre um campo que entende "10/3" e "10 de março". */
export function QuandoVence({ valor, aoMudar }: { valor: Vence; aoMudar: (v: Vence) => void }) {
  const conhecido = PRAZOS.some((p) => p.dias === valor.ciclo) && (valor.ciclo !== null || !valor.vence_em);
  const [outro, setOutro] = useState(!conhecido);
  const [dia, setDia] = useState(valor.vence_em && !conhecido ? comAno(valor.vence_em) : "");
  const ruim = outro && !!dia.trim() && !valor.vence_em;
  return (
    <View>
      <T style={[f.rotulo, { marginBottom: 7 }]}>Vence quando?</T>
      <View style={g.prazos}>
        {PRAZOS.map((p) => (
          <Ficha
            key={p.texto}
            rotulo={p.texto}
            ativa={!outro && valor.ciclo === p.dias}
            aoTocar={() => {
              setOutro(false);
              aoMudar({ ciclo: p.dias, vence_em: p.dias ? daquiA(p.dias) : null });
            }}
          />
        ))}
        <Ficha
          rotulo="Outro"
          ativa={outro}
          aoTocar={() => {
            setOutro(true);
            setDia("");
            aoMudar({ ciclo: null, vence_em: null });
          }}
        />
      </View>
      {outro && (
        <View style={{ marginTop: 12 }}>
          <CampoTexto
            rotulo="Vence em que dia?"
            dica="10 de março"
            valor={dia}
            foco={!valor.vence_em}
            aoMudar={(t) => {
              setDia(t);
              aoMudar({ ciclo: null, vence_em: diaQueVem(t) });
            }}
            erro={ruim ? "Escreva um dia que ainda não passou, como 10/3." : null}
          />
        </View>
      )}
      {valor.vence_em && <T style={g.ajuda}>{`Vence em ${comAno(valor.vence_em)}. Eu aviso 7 dias antes.`}</T>}
    </View>
  );
}
/** Sem o ano, é a próxima vez que esse dia chega. */
export function diaQueVem(texto: string, agora: Date = new Date()): string | null {
  const hoje = daquiA(0, agora);
  const lido = lerDiaDoCampo(texto, hoje);
  if (!lido) return null;
  const iso = lido.slice(0, 10);
  if (iso > hoje) return iso;
  if (/\d{4}/.test(texto)) return null;
  return `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}`;
}

export function Ficha({ rotulo, ativa, aoTocar }: { rotulo: string; ativa: boolean; aoTocar: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: ativa }}
      onPress={aoTocar}
      style={[g.ficha, ativa && { backgroundColor: cor.tinta, borderColor: cor.tinta }]}
    >
      <T style={[g.fichaTexto, ativa && { color: cor.branco }]}>{rotulo}</T>
    </Pressable>
  );
}

export function Radios<K extends string>({
  rotulo,
  valor,
  opcoes,
  aoMudar,
  forte,
}: {
  rotulo: string;
  valor: K;
  opcoes: { valor: K; texto: string; ajuda?: string }[];
  aoMudar: (v: K) => void;
  /** os nomes em negrito, menores, como nas telas de escrever */
  forte?: boolean;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={rotulo} style={{ gap: 2 }}>
      {opcoes.map((o) => {
        const sim = o.valor === valor;
        return (
          <Pressable
            key={o.valor}
            accessibilityRole="radio"
            accessibilityState={{ checked: sim }}
            accessibilityLabel={o.ajuda ? `${o.texto}. ${o.ajuda}` : o.texto}
            onPress={() => aoMudar(o.valor)}
            style={[g.radio, forte && { paddingVertical: 6 }]}
          >
            <View style={[g.bola, sim && { borderColor: cor.ultramar }]}>{sim && <View style={g.bolaDentro} />}</View>
            <View style={{ flex: 1 }}>
              <T style={[g.radioTexto, !!o.ajuda && { fontFamily: fonte.sansForte }, forte && { fontSize: 15 }]}>
                {o.texto}
              </T>
              {!!o.ajuda && <T style={g.radioAjuda}>{o.ajuda}</T>}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Uma tela de escrever por cima da que está aberta: Cancelar, o título e o botão no pé. */
export function TelaDeEscrever({
  titulo,
  sim,
  ocupado,
  aoEnviar,
  aoFechar,
  extra,
  children,
}: {
  titulo: string;
  sim: string;
  ocupado?: boolean;
  aoEnviar: () => void;
  aoFechar: () => void;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  const baixo = useSafeAreaInsets().bottom;
  return (
    <Modal animationType="slide" onRequestClose={aoFechar}>
      <Tela>
        <TopoDeEditar titulo={titulo} volta="Cancelar" aoVoltar={aoFechar} />
        <ScrollView style={{ flex: 1 }} contentContainerStyle={g.escrever} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        <View style={[f.pe, { paddingBottom: Math.max(baixo, 12) }]}>
          {extra}
          <Btn rotulo={sim} disabled={ocupado} onPress={aoEnviar} />
        </View>
      </Tela>
    </Modal>
  );
}

/** "Tirar o acesso?" e outras perguntas de sim ou não. */
export function FolhaDeSim({
  titulo,
  texto,
  sim,
  perigo,
  fazer,
  aoFechar,
  children,
}: {
  titulo: string;
  texto: string;
  sim: string;
  perigo?: boolean;
  fazer: () => Promise<unknown>;
  aoFechar: () => void;
  children?: React.ReactNode;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <Folha titulo={titulo} aoFechar={aoFechar}>
      <T accessibilityRole="header" style={g.perguntaTitulo}>
        {titulo}
      </T>
      <T style={f.texto}>{texto}</T>
      {children}
      {erro && <Alerta texto={erro} />}
      <View style={{ gap: 6 }}>
        <Btn
          rotulo={sim}
          disabled={ocupado}
          style={perigo && { backgroundColor: cor.apagar }}
          onPress={async () => {
            setOcupado(true);
            setErro(null);
            try {
              await fazer();
            } catch (e) {
              setErro((e as Error).message);
              setOcupado(false);
            }
          }}
        />
        <Btn rotulo="Cancelar" tipo="texto" onPress={aoFechar} />
      </View>
    </Folha>
  );
}
export type Pergunta = Omit<Parameters<typeof FolhaDeSim>[0], "aoFechar">;

/** Pede a digital, o rosto ou o PIN deste celular. `null`: ele desistiu, ou não é ele. */
export async function provarQueEEle(motivo: string): Promise<Confirmado | null> {
  if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) {
    Alert.alert(
      "Este celular não tem bloqueio de tela",
      "Para usar o que está no cofre, ponha uma digital ou um PIN nos ajustes do celular. No PC continua funcionando.",
    );
    return null;
  }
  const r = await LocalAuthentication.authenticateAsync({
    promptMessage: motivo,
    cancelLabel: "Cancelar",
    disableDeviceFallback: false,
    fallbackLabel: "Usar a senha do celular",
  });
  if (r.success) return { confirmado_com: "digital" };
  if (r.error === "user_cancel" || r.error === "system_cancel" || r.error === "app_cancel") return null;
  throw new Error("Não reconheci a digital. Tente de novo ou use a senha do celular.");
}

const MINUTO = 60_000;
/** O valor aparece por um minuto e some; copiado, sai da área de copiar no mesmo tempo. Ele nunca fica no celular. */
export function useRevelar(api: ApiAlice, avisar: (t: Aviso | null) => void) {
  const [visto, setVisto] = useState<{ campo: string; valor: string; ate: number } | null>(null);
  const [resta, setResta] = useState(0);
  const [esperando, setEsperando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    if (!visto) return;
    const contar = () => {
      const s = Math.ceil((visto.ate - Date.now()) / 1000);
      setResta(s);
      if (s <= 0) setVisto(null);
    };
    contar();
    const t = setInterval(contar, 500);
    return () => clearInterval(t);
  }, [visto]);
  const comDigital = useCallback(
    async <R,>(motivo: string, fazer: (c: Confirmado) => Promise<R>): Promise<R | null> => {
      setErro(null);
      setEsperando(true);
      try {
        const c = await provarQueEEle(motivo);
        return c && (await fazer(c));
      } catch (e) {
        setErro((e as Error).message);
        return null;
      } finally {
        setEsperando(false);
      }
    },
    [],
  );
  const mostrar = async (id: string, campo: string, nome: string) => {
    const r = await comDigital(`Confirme para mostrar ${nome}`, (c) => api.mostrarDoCofre(id, { campo, ...c }));
    if (r) setVisto({ campo, valor: r.valor, ate: Date.now() + MINUTO });
  };
  const copiar = async (id: string, campo: string, nome: string) => {
    const r = await comDigital(`Confirme para copiar ${nome}`, (c) =>
      api.mostrarDoCofre(id, { campo, copiar: true, ...c }),
    );
    if (!r) return;
    const limpar = () => {
      clearTimeout(relogio);
      copiarTexto("").catch(() => {});
    };
    await copiarTexto(r.valor);
    clearTimeout(relogio);
    relogio = setTimeout(limpar, MINUTO);
    avisar({
      texto: `${copiou(nome)}. Some em 1 minuto.`,
      botao: "Limpar já",
      dura: MINUTO,
      fazer: () => {
        limpar();
        avisar(null);
      },
    });
  };
  return { visto, resta, esperando, erro, mostrar, copiar, esconder: () => setVisto(null), comDigital };
}
let relogio: ReturnType<typeof setTimeout> | undefined;

export type Aviso = { texto: string; botao?: string; fazer?: () => void; dura?: number };
/** A barra escura no pé da tela, que some sozinha. */
export function Tarja({ aviso, aoSumir }: { aviso: Aviso; aoSumir: () => void }) {
  const sumir = useRef(aoSumir);
  sumir.current = aoSumir;
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(aviso.texto);
    const t = setTimeout(() => sumir.current(), aviso.dura ?? 8_000);
    return () => clearTimeout(t);
  }, [aviso]);
  return (
    <View style={l.barra}>
      <T style={l.barraTexto}>{aviso.texto}</T>
      {aviso.botao && (
        <Pressable accessibilityRole="button" onPress={aviso.fazer} style={l.barraBotao}>
          <T style={l.barraDesfazer}>{aviso.botao}</T>
        </Pressable>
      )}
    </View>
  );
}

export const copiarAberto = (valor: string, nome: string, avisar: (a: Aviso) => void) =>
  copiarTexto(valor).then(
    () => avisar({ texto: `${copiou(nome)}.`, dura: 3_000 }),
    () => avisar({ texto: "Não consegui copiar.", dura: 3_000 }),
  );
export const segundos = (n: number) => (n === 1 ? "1 segundo" : `${n} segundos`);
export const acabou = (ate: string | null) => (ate ? `Acabou em ${ateLongo(ate)}` : "Acabou");

export const g = StyleSheet.create({
  corpo: { paddingHorizontal: 20, paddingBottom: 32 },
  marca: { width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  selo: { borderRadius: 6, paddingVertical: 2, paddingHorizontal: 9 },
  seloTexto: { fontSize: 13, lineHeight: 18, fontFamily: fonte.sansForte },
  tituloLinha: { flexDirection: "row", alignItems: "center", gap: 10 },
  sub: { fontSize: 14, lineHeight: 20.3, color: cor.nevoa, marginTop: 4 },
  mais: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: cor.ultramar,
    alignItems: "center",
    justifyContent: "center",
  },
  pontos: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  procura: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 42,
  },
  procuraCampo: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    minHeight: 40,
    padding: 0,
    color: cor.tinta,
    fontFamily: fonte.sans,
  },
  linha: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    backgroundColor: cor.ladoClaro,
    borderRadius: 6,
    paddingVertical: 1,
    paddingHorizontal: 8,
  },
  chipTexto: { fontSize: 14, lineHeight: 21, color: cor.apoio, fontFamily: fonte.sansMedia },
  ajuda: { fontSize: 14, lineHeight: 21, color: cor.nevoa, marginTop: 6 },
  camposTopo: { flexDirection: "row", gap: 8, marginBottom: 5 },
  camposRotulo: { fontSize: 14, fontFamily: fonte.sansForte },
  camposLinha: { flexDirection: "row", alignItems: "center", gap: 8 },
  campoCurto: { paddingHorizontal: 12 },
  campoBotao: { width: 40, height: 44, alignItems: "center", justifyContent: "center" },
  outro: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 40, marginTop: 4, alignSelf: "flex-start" },
  outroTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansForte },
  escolha: { flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 12 },
  folhaTitulo: { fontSize: 17, lineHeight: 23, fontFamily: fonte.sansForte, paddingBottom: 8 },
  itemFolha: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 2 },
  prazos: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  ficha: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    backgroundColor: cor.branco,
    paddingHorizontal: 14,
  },
  fichaTexto: { fontSize: 14, fontFamily: fonte.sansForte },
  radio: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 8 },
  bola: {
    width: 20,
    height: 20,
    marginTop: 1,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: cor.nevoa,
    backgroundColor: cor.branco,
    alignItems: "center",
    justifyContent: "center",
  },
  bolaDentro: { width: 11, height: 11, borderRadius: 6, backgroundColor: cor.ultramar },
  radioTexto: { fontSize: 16, lineHeight: 23.2, fontFamily: fonte.sansMedia },
  radioAjuda: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
  escrever: { paddingHorizontal: 20, paddingVertical: 18, gap: 16 },
  perguntaTitulo: { fontSize: 21, lineHeight: 27.3, fontFamily: fonte.sansForte },
});
