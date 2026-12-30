/**
 * Navegador da Alice no celular (design "Alice: navegador no app"): o cartão na fila, a ação, o login, o código,
 * o aviso quando a aba muda de site, o desafio de imagem (só no PC) e Mais > Navegador.
 *
 * O que ele digita num login vai cifrado até o PC e direto para o navegador: fica só no estado da tela, é mandado
 * uma vez e apagado. Senha pelo celular pede a digital.
 */
import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  type CampoLogin,
  type DadosNavegador,
  dadosNav,
  diaMes,
  ehLogin,
  hora,
  type LoginsDoCofre,
  loginNoSite,
  metaDoPedido,
  type Pedido,
  pareceGolpe,
  porQuePede,
  type ResumoNavegador,
  rotuloNav,
  siteCurto,
  tituloDaAcao,
} from "../../nucleo";
import { Btn, Desenho, Etiqueta, e, Voltar } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { confirmarComDigital } from "../digital";
import { Etiqueta as EtiquetaDaFila, Resumo } from "../ferramentas/pecas";
import { EntrarNoSite } from "../guardados/Entrar";
import { cor, fonte } from "../tema";

type Pareado = Extract<ReturnType<typeof useConexao>, { fase: "pareado" }>;
const usarApi = () => {
  const c = useConexao();
  if (c.fase !== "pareado") throw new Error("sem pareamento");
  return c as Pareado;
};
const erroDe = (x: unknown) => (x as Error).message || "Algo deu errado. Tente de novo.";

// --- o cartão na lista de Aprovações ------------------------------------------------------------------

/** O cartão do navegador na fila do celular (design "celular, a fila com o navegador"). */
export function CartaoNavegador({
  p,
  abrir,
  seguir,
  fazer,
}: {
  p: Pedido;
  abrir: () => void;
  /** o site pediu mais um passo, ou trocou de endereço: a tela do pedido diz o que houve */
  seguir: (p: Pedido) => void;
  fazer: (a: () => Promise<unknown>) => Promise<void>;
}) {
  const { api } = usarApi();
  const d = dadosNav(p);
  if (!d) return null;
  const recusar = () => fazer(() => api.recusar(p.id, ""));
  if (loginNoSite(d))
    return (
      <View style={s.artigo}>
        <EtiquetaDaFila
          icone={pareceGolpe(d) ? "alert" : "globe"}
          rotulo={rotuloNav(d)}
          meta={metaDoPedido(p, new Date(), true)}
        />
        <Entrar
          p={p}
          d={d}
          recusar={recusar}
          aoResultado={(r) =>
            r.desfecho === "entrou" || r.desfecho === "preenchido" ? fazer(async () => {}) : seguir(proximoDe(r))
          }
        />
      </View>
    );
  const login = ehLogin(d);
  const passo = d.pedido === "hand_off" && !login;
  return (
    <View style={e.cartao}>
      <Etiqueta
        icone={d.pedido === "hand_off" ? "login" : "globe"}
        rotulo={rotuloNav(d)}
        meta={`${siteCurto(d.dominio)} · ${hora(p.criado_em)}`}
      />
      <Frase d={d} />
      {passo && <T style={e.pequeno}>Esse passo é no computador.</T>}
      {d.pedido === "confirmacao" && d.vence && <Prazo iso={d.vence} />}
      <View style={s.linhaBotoes}>
        {passo ? (
          <Btn rotulo="Ver" tipo="secundario" style={{ flex: 1 }} onPress={abrir} />
        ) : (
          <>
            <Btn rotulo={login ? "Preencher" : "Ver e aprovar"} style={{ flex: 1 }} onPress={abrir} />
            <Btn
              rotulo={login ? "Desistir" : "Recusar"}
              tipo="texto-perigo"
              style={{ paddingHorizontal: 10 }}
              onPress={recusar}
            />
          </>
        )}
      </View>
    </View>
  );
}

function Frase({ d }: { d: DadosNavegador }) {
  if (d.pedido === "hand_off" && d.handoff === "captcha") return <T style={s.paragrafo}>{tituloDaAcao(d)}</T>;
  const antes = d.pedido === "hand_off" ? "Entrar na sua conta em" : `${tituloDaAcao(d)} em`;
  return (
    <T style={s.paragrafo}>
      {`${antes} `}
      <T style={{ fontFamily: fonte.sansForte }}>{d.dominio}</T>
    </T>
  );
}

function Prazo({ iso }: { iso: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
      <Desenho n="clock" t={14} c="#8A5200" e={2} />
      <T style={{ fontSize: 13, color: "#8A5200" }}>{`Vence às ${hora(iso)}`}</T>
    </View>
  );
}

// --- a foto da aba ------------------------------------------------------------------------------------

function FotoAba({ p, d }: { p: Pedido; d: DadosNavegador }) {
  const { api } = usarApi();
  const [uri, setUri] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!d.tem_imagem || p.estado !== "pendente") {
      setUri(null);
      return;
    }
    let vivo = true;
    api.fotoDaAba(p.id).then(
      (f) => vivo && setUri(`data:${f.tipo};base64,${f.dados}`),
      () => vivo && setUri(null),
    );
    return () => {
      vivo = false;
    };
  }, [api, p.id, p.estado, d.tem_imagem]);
  let caminho = "";
  try {
    caminho = new URL(d.url).pathname;
  } catch {
    caminho = "";
  }
  return (
    <View style={s.foto}>
      <View style={s.fotoBarra} accessible={false}>
        <T numberOfLines={1} style={s.fotoEnd}>
          <T style={{ fontFamily: fonte.sansForte, color: cor.tinta }}>{d.dominio}</T>
          {caminho}
        </T>
        <View style={s.dela}>
          <T style={s.delaTexto}>Alice</T>
        </View>
      </View>
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: "100%", aspectRatio: 16 / 10 }}
          resizeMode="contain"
          accessibilityLabel={`Foto da aba ${d.titulo || d.dominio || ""}`}
        />
      ) : (
        <T style={s.semFoto}>{uri === undefined ? "Carregando a foto…" : "Sem foto desta aba."}</T>
      )}
    </View>
  );
}

// --- a tela de um pedido ---------------------------------------------------------------------------------

/** Abre a tela certa para o pedido: ação, login, código, desafio ou o aviso de site trocado. */
export function PedidoNavegador({ p: inicial, voltar, pronto }: { p: Pedido; voltar: () => void; pronto: () => void }) {
  const { api } = usarApi();
  const baixo = useSafeAreaInsets().bottom;
  const [p, setP] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [verFoto, setVerFoto] = useState(false);
  const d = dadosNav(p);
  if (!d) return null;

  const fazer = async (acao: () => Promise<unknown>) => {
    try {
      await acao();
      setErro(null);
      pronto();
    } catch (x) {
      setErro(erroDe(x));
    }
  };
  const recusar = () => fazer(() => api.recusar(p.id, ""));

  let titulo = tituloDaAcao(d);
  let corpo: React.ReactNode;
  let rodape: React.ReactNode;
  let icone: "globe" | "login" | "alert" = d.pedido === "hand_off" ? "login" : "globe";
  let meta = `${siteCurto(d.dominio)} · ${hora(p.criado_em)}`;

  if (d.dominio_mudou) {
    titulo = "Não preenchi nada";
    icone = "alert";
    meta = `parado às ${hora(p.resolvido_em ?? p.atualizado_em)}`;
    corpo = (
      <>
        <Caixa tom="bad">
          <T style={[s.caixaTexto, { color: "#7A1A14" }]}>
            <T style={[s.caixaTexto, { color: "#7A1A14", fontFamily: fonte.sansForte }]}>
              {`A aba saiu de ${siteCurto(d.dominio)}.`}
            </T>
            {` O pedido era para ${d.dominio}, e na hora de preencher ela estava em ${d.dominio_atual}.`}
          </T>
        </Caixa>
        <T style={s.lide}>
          Pode ser um redirecionamento comum ou uma página que imita o site. Por segurança, o que você digitou foi
          descartado e o pedido acabou.
        </T>
        <T style={e.pequeno}>Se quiser tentar de novo, a Alice volta para o endereço oficial e faz um pedido novo.</T>
      </>
    );
    rodape = (
      <>
        <Btn
          rotulo="Tentar no endereço oficial"
          onPress={async () => {
            try {
              setP(await api.entrarNoSite(d.dominio ?? ""));
              setErro(null);
            } catch (x) {
              setErro(erroDe(x));
            }
          }}
        />
        <Btn rotulo="Deixar para depois" tipo="secundario" onPress={voltar} />
      </>
    );
  } else if (p.estado !== "pendente") {
    corpo = <T style={s.lide}>{p.nota ?? "Este pedido já foi resolvido."}</T>;
    rodape = <Btn rotulo="Voltar" tipo="secundario" onPress={voltar} />;
  } else if (loginNoSite(d)) {
    corpo = (
      <Entrar
        p={p}
        d={d}
        recusar={recusar}
        aoResultado={(r) => {
          if (r.desfecho === "dominio_mudou" || r.desfecho === "proximo_passo") setP(proximoDe(r));
          else pronto();
        }}
      />
    );
    titulo = "Entrar na sua conta";
    icone = pareceGolpe(d) ? "alert" : "globe";
    meta = metaDoPedido(p, new Date(), true);
  } else if (ehLogin(d)) {
    return (
      <FormLoginCel
        p={p}
        d={d}
        voltar={voltar}
        recusar={recusar}
        aoResultado={(r) => {
          if (r.desfecho === "dominio_mudou" || r.desfecho === "proximo_passo")
            setP(r.desfecho === "proximo_passo" && r.proximo ? r.proximo : r.pedido);
          else pronto();
        }}
        verFoto={verFoto}
        setVerFoto={setVerFoto}
      />
    );
  } else if (d.pedido === "hand_off") {
    titulo = tituloDaAcao(d);
    corpo = (
      <>
        <T style={s.lide}>
          {d.handoff === "captcha"
            ? "O site pediu uma verificação de imagem antes de seguir. Isso a Alice não faz por você."
            : d.motivo}
        </T>
        <Caixa tom="info">
          <T style={s.caixaTexto}>
            <T style={[s.caixaTexto, { fontFamily: fonte.sansForte }]}>Esse passo é no computador.</T>
            {" Desafio de imagem precisa da tela. Login, senha e código você faz daqui."}
          </T>
        </Caixa>
        <T style={e.pequeno}>Não vence. Fica na fila até você fazer ou desistir, e a Alice segue com o resto.</T>
      </>
    );
    rodape = (
      <>
        <Btn rotulo="Já resolvi pelo computador" onPress={() => fazer(() => api.aprovar(p.id))} />
        <Btn rotulo="Lembrar quando eu sentar no PC" tipo="secundario" onPress={voltar} />
        <Btn rotulo="Desistir" tipo="texto-perigo" onPress={recusar} />
      </>
    );
  } else {
    corpo = (
      <>
        <T style={s.lide}>
          {d.valores.length
            ? `Vai digitar: ${d.valores.join(", ")}.`
            : d.sensivel
              ? `Isto muda algo em ${d.dominio}.`
              : d.motivo}
        </T>
        <FotoAba p={p} d={d} />
        {d.vence && <Prazo iso={d.vence} />}
      </>
    );
    rodape = (
      <>
        <Btn
          rotulo={d.digital ? "Aprovar com a digital" : "Aprovar"}
          icone={d.digital ? "finger" : undefined}
          onPress={async () => {
            if (!d.digital) return fazer(() => api.aprovar(p.id));
            const ok = await confirmarComDigital(`Confirme: ${titulo} em ${d.dominio}`);
            if (ok) await fazer(() => api.aprovar(p.id, { confirmado_com: "digital" }));
          }}
        />
        <Btn rotulo="Recusar" tipo="texto-perigo" onPress={recusar} />
        {d.digital && (
          <T style={[e.pequeno, { textAlign: "center" }]}>Enviar, comprar, postar e excluir pedem a digital.</T>
        )}
      </>
    );
  }

  return (
    <Tela>
      <ScrollView contentContainerStyle={[s.miolo, { paddingBottom: Math.max(baixo, 16) + 8 }]}>
        <Voltar rotulo="Aprovações" aoTocar={voltar} />
        <Etiqueta icone={icone} rotulo={rotuloNav(d)} meta={meta} />
        <T accessibilityRole="header" style={s.h1}>
          {titulo}
        </T>
        {corpo}
        {erro && <T style={[s.lide, { color: cor.apagar }]}>{`Não deu certo: ${erro}`}</T>}
        <View style={s.rodape}>{rodape}</View>
      </ScrollView>
    </Tela>
  );
}

type Desfecho = { desfecho: string; pedido: Pedido; proximo: Pedido | null };
const proximoDe = (r: Desfecho) => (r.desfecho === "proximo_passo" && r.proximo ? r.proximo : r.pedido);

/** Com um login do cofre ou digitando agora, na fila ou na tela do pedido. */
function Entrar({
  p,
  d,
  recusar,
  aoResultado,
}: {
  p: Pedido;
  d: DadosNavegador;
  recusar: () => void;
  aoResultado: (r: Desfecho) => void;
}) {
  const { api } = usarApi();
  const porque = porQuePede(d);
  return (
    <>
      <Resumo texto={porque || `Entrar na sua conta em **${d.dominio}**.`} />
      <EntrarNoSite
        api={api}
        p={p}
        d={d as DadosNavegador & LoginsDoCofre}
        dominio={<DominioOk d={d} />}
        foto={<FotoAba p={p} d={d} />}
        aoResponder={aoResultado}
        aoRecusar={recusar}
      />
    </>
  );
}

function Caixa({ tom, children }: { tom: "bad" | "info"; children: React.ReactNode }) {
  const [fundo, borda, c, icone] =
    tom === "bad"
      ? ["#FCE8E6", "#F0A39C", "#7A1A14", "alert" as const]
      : ["#E6E7FB", "#A9ADFF", cor.tinta, "pc" as const];
  return (
    <View accessibilityRole="text" style={[s.caixa, { backgroundColor: fundo, borderColor: borda }]}>
      <View style={{ marginTop: 1 }}>
        <Desenho n={icone} t={20} c={c} e={2} />
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

function DominioOk({ d }: { d: DadosNavegador }) {
  const soCodigo = d.campos.every((c) => c.chave === "codigo");
  return (
    <View style={s.dominio}>
      <Desenho n="lock" t={18} c="#14532F" e={2} />
      <T style={s.dominioTexto}>
        {`${soCodigo ? "Seu código" : "Sua senha"} vai para `}
        <T style={[s.dominioTexto, { fontFamily: fonte.sansForte }]}>{d.dominio}</T>
      </T>
    </View>
  );
}

function Num({ n }: { n: number }) {
  return (
    <View style={s.num}>
      <T style={s.numTexto}>{String(n)}</T>
    </View>
  );
}

const TECLADO: Record<CampoLogin["chave"], "email-address" | "default" | "number-pad"> = {
  usuario: "email-address",
  senha: "default",
  codigo: "number-pad",
};

/** Login, senha ou código pelo celular (CelNavLogin e CelNavCodigo). */
function FormLoginCel({
  p,
  d,
  voltar,
  recusar,
  aoResultado,
  verFoto,
  setVerFoto,
}: {
  p: Pedido;
  d: DadosNavegador;
  voltar: () => void;
  recusar: () => void;
  aoResultado: (r: { desfecho: string; pedido: Pedido; proximo: Pedido | null }) => void;
  verFoto: boolean;
  setVerFoto: (v: boolean) => void;
}) {
  const { api } = usarApi();
  const baixo = useSafeAreaInsets().bottom;
  const [valores, setValores] = useState<Partial<Record<CampoLogin["chave"], string>>>({});
  const [enviar, setEnviar] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const soCodigo = d.campos.every((c) => c.chave === "codigo");
  const comSenha = d.campos.some((c) => c.chave === "senha") && !!valores.senha;
  const algum = d.campos.some((c) => (valores[c.chave] ?? "").length > 0);

  const preencher = useCallback(async () => {
    if (!algum || ocupado) return;
    setOcupado(true);
    setErro(null);
    try {
      let com: "digital" | undefined;
      if (comSenha) {
        if (!(await confirmarComDigital(`Confirme para preencher a senha em ${d.dominio}`))) return;
        com = "digital";
      }
      const r = await api.preencherLogin(p.id, { ...valores, enviar: enviar && !!d.enviar, confirmado_com: com });
      setValores({});
      aoResultado(r);
    } catch (x) {
      setErro(erroDe(x));
    } finally {
      setOcupado(false);
    }
  }, [algum, ocupado, comSenha, d, api, p.id, valores, enviar, aoResultado]);

  return (
    <Tela>
      <ScrollView
        contentContainerStyle={[s.miolo, { paddingBottom: Math.max(baixo, 16) + 8 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Voltar rotulo="Aprovações" aoTocar={voltar} />
        <Etiqueta icone="login" rotulo="Login no navegador" meta={`${siteCurto(d.dominio)} · ${hora(p.criado_em)}`} />
        <T accessibilityRole="header" style={s.h1}>
          {soCodigo ? "Código de verificação" : tituloDaAcao(d)}
        </T>
        {soCodigo && <T style={s.lide}>{d.motivo || "A senha entrou. Agora o site pede um código."}</T>}
        <DominioOk d={d} />
        {d.campos.map((c) => (
          <View key={c.chave} style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Num n={c.numero} />
              <T nativeID={`rot-${c.chave}`} style={s.rotulo}>
                {c.rotulo}
              </T>
            </View>
            <TextInput
              accessibilityLabelledBy={`rot-${c.chave}`}
              value={valores[c.chave] ?? ""}
              onChangeText={(t) => setValores((v) => ({ ...v, [c.chave]: t }))}
              secureTextEntry={c.chave === "senha"}
              keyboardType={TECLADO[c.chave]}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete={
                c.chave === "senha" ? "current-password" : c.chave === "codigo" ? "one-time-code" : "username"
              }
              textContentType={c.chave === "senha" ? "password" : c.chave === "codigo" ? "oneTimeCode" : "username"}
              maxLength={c.chave === "codigo" ? 64 : 512}
              style={[s.campo, c.chave === "codigo" && s.campoCodigo]}
            />
          </View>
        ))}
        {d.enviar && !soCodigo && (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: enviar }}
            onPress={() => setEnviar(!enviar)}
            style={s.marcar}
          >
            <View style={[s.caixinha, enviar && s.caixinhaMarcada]}>
              {enviar && <Desenho n="check" t={14} c={cor.branco} e={2.5} />}
            </View>
            <T style={{ fontSize: 15 }}>Depois, clicar em </T>
            <Num n={d.enviar.numero} />
            <T style={{ fontSize: 15 }}>{` “${d.enviar.rotulo}”`}</T>
          </Pressable>
        )}
        <T style={e.pequeno}>
          {soCodigo
            ? "Vale para este login e some depois. A Alice nunca lê o seu SMS nem guarda o código."
            : "Vai cifrado direto para o navegador no seu PC. O modelo não vê e nada é guardado."}
        </T>
        {verFoto && <FotoAba p={p} d={d} />}
        {erro && <T style={[s.lide, { color: cor.apagar }]}>{`Não deu certo: ${erro}`}</T>}
        <View style={s.rodape}>
          {soCodigo ? (
            <>
              <Btn rotulo="Preencher e entrar" disabled={!algum || ocupado} onPress={preencher} />
              <Btn rotulo="Desistir" tipo="texto-perigo" onPress={recusar} />
            </>
          ) : (
            <>
              <Btn
                rotulo={comSenha || d.campos.some((c) => c.chave === "senha") ? "Preencher com a digital" : "Preencher"}
                icone="finger"
                disabled={!algum || ocupado}
                onPress={preencher}
              />
              <View style={s.linhaBotoes}>
                <Btn
                  rotulo={verFoto ? "Esconder a página" : "Ver a página"}
                  tipo="secundario"
                  style={{ flex: 1 }}
                  onPress={() => setVerFoto(!verFoto)}
                />
                <Btn rotulo="Desistir" tipo="texto-perigo" style={{ flex: 1 }} onPress={recusar} />
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </Tela>
  );
}

// --- Mais > Navegador ------------------------------------------------------------------------------------

export function NavegadorCel({ voltar, abrirPedido }: { voltar: () => void; abrirPedido: (p: Pedido) => void }) {
  const { api } = usarApi();
  const baixo = useSafeAreaInsets().bottom;
  const [r, setR] = useState<ResumoNavegador | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [site, setSite] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      setR(await api.navegador());
      setErro(null);
    } catch (x) {
      setErro(erroDe(x));
    }
  }, [api]);
  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 10000);
    return () => clearInterval(t);
  }, [carregar]);

  const fazer = async (a: () => Promise<ResumoNavegador>) => {
    try {
      setR(await a());
      setErro(null);
    } catch (x) {
      setErro(erroDe(x));
    }
  };
  const abrir = async () => {
    if (!site?.trim()) return;
    try {
      const p = await api.entrarNoSite(site.trim());
      setSite(null);
      abrirPedido(p);
    } catch (x) {
      setErro(erroDe(x));
    }
  };

  const nav = r?.instalado ? r : null;
  const ext = nav?.modo === "extensao";
  return (
    <Tela>
      <ScrollView
        contentContainerStyle={[s.miolo, { paddingHorizontal: 16, paddingBottom: Math.max(baixo, 16) + 8 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Voltar rotulo="Mais" aoTocar={voltar} />
        <T accessibilityRole="header" style={[s.h1, { paddingHorizontal: 4 }]}>
          Navegador
        </T>
        {r && !r.instalado && <T style={s.lide}>O navegador da Alice ainda não está neste PC.</T>}
        {nav && (
          <View style={s.quadro}>
            <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
              <View
                style={[s.ponto, { backgroundColor: !nav.online ? "#8A8DA8" : nav.parado ? cor.apagar : "#2F9E5B" }]}
              />
              <View style={{ flex: 1 }}>
                <T style={s.estadoTitulo}>
                  {!nav.online
                    ? "Desligado"
                    : nav.parado
                      ? "Parado"
                      : ext
                        ? nav.conexao.estado === "conectando"
                          ? "Esperando você no Chrome do PC"
                          : "Conectado no seu Chrome"
                        : "Conectado no perfil da Alice"}
                </T>
                <T style={e.pequeno}>
                  {!nav.online
                    ? "O navegador não respondeu no PC. Ele liga junto com a Alice; se continuar assim, veja no PC."
                    : nav.parado
                      ? "Você parou o navegador. Nada roda até retomar."
                      : "Chrome da Alice pronto"}
                </T>
              </View>
            </View>
            {nav.online &&
              (nav.parado ? (
                <Btn rotulo="Retomar" icone="check" onPress={() => fazer(api.retomarNavegador)} />
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => fazer(api.pararNavegador)}
                  style={[e.btn, { backgroundColor: cor.apagar }]}
                >
                  <Desenho n="stop" t={18} c={cor.branco} e={2} />
                  <T style={[e.btnTexto, { color: cor.branco }]}>Parar o navegador</T>
                </Pressable>
              ))}
          </View>
        )}
        {nav?.online && !nav.parado && !ext && (
          <>
            {!!nav.logins?.length && (
              <View style={[s.quadro, { paddingVertical: 4 }]}>
                <T style={s.quadroTitulo}>Sites em que você entrou</T>
                {nav.logins.map((l, i) => (
                  <View key={l.dominio} style={[s.linhaSite, i < (nav.logins?.length ?? 0) - 1 && s.divisa]}>
                    <Desenho n="globe" t={18} c={cor.apoio} />
                    <T style={s.site}>{l.dominio}</T>
                    <T style={e.pequeno}>{`desde ${diaMes(l.desde)}`}</T>
                  </View>
                ))}
              </View>
            )}
            {site === null ? (
              <Btn rotulo="Entrar num site" icone="login" tipo="secundario" onPress={() => setSite("")} />
            ) : (
              <View style={s.quadro}>
                <T nativeID="qual-site" style={s.rotulo}>
                  Qual site?
                </T>
                <TextInput
                  accessibilityLabelledBy="qual-site"
                  value={site}
                  onChangeText={setSite}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  autoFocus
                  placeholder="amazon.com.br"
                  maxLength={300}
                  onSubmitEditing={abrir}
                  style={[s.campo, { borderWidth: 2, borderColor: cor.ultramar }]}
                />
                <T style={e.pequeno}>A Alice abre o site numa aba dela no PC e mostra aqui onde vai cada coisa.</T>
                <View style={s.linhaBotoes}>
                  <Btn rotulo="Abrir" icone="login" style={{ flex: 1 }} disabled={!site.trim()} onPress={abrir} />
                  <Btn rotulo="Cancelar" tipo="texto" style={{ paddingHorizontal: 12 }} onPress={() => setSite(null)} />
                </View>
              </View>
            )}
            <T style={[e.pequeno, { marginHorizontal: 4 }]}>
              Basta o PC estar ligado. Mudar o que ela pode fazer em cada site fica no PC.
            </T>
          </>
        )}
        {erro && <T style={[s.lide, { color: cor.apagar }]}>{`Não deu certo: ${erro}`}</T>}
      </ScrollView>
    </Tela>
  );
}

const s = StyleSheet.create({
  artigo: {
    marginTop: -12,
    paddingTop: 18,
    paddingBottom: 20,
    gap: 11,
    borderBottomWidth: 1,
    borderBottomColor: cor.linha,
  },
  miolo: { paddingTop: 12, paddingHorizontal: 20, gap: 12 },
  h1: { fontFamily: fonte.serif, fontSize: 30, lineHeight: 34.5, letterSpacing: -0.3 },
  lide: { fontSize: 15, lineHeight: 23, color: cor.apoio },
  paragrafo: { fontSize: 15, lineHeight: 22 },
  rodape: { marginTop: 8, gap: 6 },
  linhaBotoes: { flexDirection: "row", gap: 8 },
  foto: { borderWidth: 1, borderColor: cor.linha, borderRadius: 12, overflow: "hidden", backgroundColor: cor.branco },
  fotoBarra: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: cor.linhaSuave,
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  fotoEnd: {
    flex: 1,
    backgroundColor: cor.branco,
    borderRadius: 6,
    paddingVertical: 3,
    paddingHorizontal: 8,
    fontSize: 12,
    color: cor.nevoa,
  },
  dela: { backgroundColor: "#7B61C9", borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1 },
  delaTexto: { color: cor.branco, fontSize: 12, fontFamily: fonte.sansForte },
  semFoto: { padding: 24, textAlign: "center", fontSize: 13, color: cor.nevoa, backgroundColor: "#FAFAFD" },
  caixa: {
    flexDirection: "row",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  caixaTexto: { fontSize: 15, lineHeight: 22, color: cor.tinta },
  dominio: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    backgroundColor: "#E3F4EA",
    borderWidth: 1,
    borderColor: "#9ED7B4",
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  dominioTexto: { flex: 1, fontSize: 14, lineHeight: 20, color: "#14532F" },
  num: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: cor.ultramar,
    alignItems: "center",
    justifyContent: "center",
  },
  numTexto: { color: cor.branco, fontSize: 11, fontFamily: fonte.sansForte },
  rotulo: { fontSize: 14, fontFamily: fonte.sansForte },
  campo: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 16,
    backgroundColor: cor.branco,
    color: cor.tinta,
    fontFamily: fonte.sans,
  },
  campoCodigo: { minHeight: 52, fontSize: 24, letterSpacing: 4.8 },
  marcar: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, flexWrap: "wrap" },
  caixinha: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: cor.ultramar,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 4,
  },
  caixinhaMarcada: { backgroundColor: cor.ultramar },
  quadro: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
  },
  quadroTitulo: { marginTop: 10, fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  ponto: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
  estadoTitulo: { fontSize: 16, fontFamily: fonte.sansForte },
  linhaSite: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12 },
  divisa: { borderBottomWidth: 1, borderBottomColor: "#ECEDF6" },
  site: { flex: 1, fontSize: 15, fontFamily: fonte.sansForte },
});
