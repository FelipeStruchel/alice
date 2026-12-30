/** Avisos no celular (dentro de Mais): quadros 19 a 25 e 27 do canvas "Alice: lembretes e Avisos". Feito e Adiar valem
 * com o PC desligado; criar, editar e apagar esperam ele voltar. */
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useLeitura } from "../../comum/useLeitura";
import {
  type AcaoLembrete,
  type ApiAlice,
  agruparLembretes,
  capitalizar,
  DESFAZER_MS,
  diaDaLinha,
  emDia,
  eraPara,
  falhaAoDesfazer,
  fraseDeAdiado,
  fraseDeApagado,
  fraseDeFeito,
  horaCurta,
  horaNoCelular,
  type Lembrete,
  type LembreteFeito,
  opcoesDeAdiar,
  quandoNaFrase,
} from "../../nucleo";
import { abrirAjustesDoAparelho, pedirHoraExata } from "../avisosDoSistema";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn, Desenho } from "../componentes/aprov";
import { estilos as base, T } from "../componentes/base";
import { VoltarPara } from "../componentes/frentes";
import {
  Alerta,
  type Barra,
  BarraDesfazer,
  Campo,
  l as el,
  Faixa,
  Fichas,
  Folha,
  FrenteOuSem,
  LinhaComDesenho,
  SeletorFrente,
  Selo,
} from "../componentes/lembretes";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { AvisosDoCofre } from "../guardados/Avisos";
import { useLembretes } from "../lembretes";
import { cor, fonte, tom } from "../tema";

const ACESA_MS = 5_000;

type Aberta =
  | { tipo: "ficha"; id: string }
  | { tipo: "hora"; id: string }
  | { tipo: "editar"; id: string }
  | { tipo: "novo" }
  | null;

export function Avisos({
  voltar,
  abrirConversa,
  abrirItem,
  destaque,
}: {
  voltar: () => void;
  abrirItem: (id: string) => void;
  abrirConversa: (id: string, titulo: string) => void;
  /** o lembrete do aviso em que ele tocou: chega aberto */
  destaque?: string;
}) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const L = useLembretes();
  const { lista, pcLigado } = L;
  const [aberta, setAberta] = useState<Aberta>(destaque ? { tipo: "ficha", id: destaque } : null);
  const [riscados, setRiscados] = useState<Record<string, { l: Lembrete; acao: string }>>({});
  const [erros, setErros] = useState<Record<string, string>>({});
  const [acesa, setAcesa] = useState<string | null>(destaque ?? null);
  const [barra, setBarra] = useState<Barra | null>(null);
  const [feitosAbertos, setFeitosAbertos] = useState<boolean | null>(null);
  const relogios = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const agora = new Date();

  useEffect(() => {
    const rs = relogios.current;
    return () => {
      for (const r of rs.values()) clearTimeout(r);
    };
  }, []);
  function daquiAPouco(nome: string, f: () => void, ms: number) {
    clearTimeout(relogios.current.get(nome));
    relogios.current.set(nome, setTimeout(f, ms));
  }
  function acender(id: string) {
    setAcesa(id);
    daquiAPouco("acesa", () => setAcesa(null), ACESA_MS);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: só o que veio do aviso, ao abrir
  useEffect(() => {
    if (destaque) acender(destaque);
  }, [destaque]);

  function mostrarBarra(b: Barra) {
    setBarra(b);
    daquiAPouco("barra", () => setBarra((x) => (x === b ? null : x)), DESFAZER_MS);
  }
  const tirarRisco = (id: string) => setRiscados(({ [id]: _, ...resto }) => resto);

  async function agir(
    alvo: Lembrete,
    falha: string,
    fazer: () => Promise<AcaoLembrete>,
    texto: (r: AcaoLembrete) => string,
  ) {
    try {
      const r = await fazer();
      setErros(({ [alvo.id]: _, ...resto }) => resto);
      if (r.acao) {
        mostrarBarra({ texto: texto(r), acao: r.acao });
      }
      return r;
    } catch {
      setErros((x) => ({ ...x, [alvo.id]: falha }));
      return null;
    }
  }
  async function feito(alvo: Lembrete) {
    setAberta(null);
    const r = await agir(
      alvo,
      "Não consegui marcar como feito agora. Tente de novo.",
      () => L.feito(alvo),
      (x) => (x.proximo ? fraseDeFeito(alvo.titulo, x.proximo, new Date()) : "Feito."),
    );
    const acao = r?.acao;
    if (!acao) return;
    setRiscados((x) => ({ ...x, [alvo.id]: { l: alvo, acao } }));
    daquiAPouco(alvo.id, () => tirarRisco(alvo.id), DESFAZER_MS);
  }
  const fraseAdiado = (r: AcaoLembrete) => fraseDeAdiado(r.lembrete.em, new Date());
  async function noPc(
    alvo: Lembrete,
    falha: string,
    fazer: () => Promise<AcaoLembrete>,
    texto: (r: AcaoLembrete) => string,
  ) {
    const r = await agir(alvo, falha, fazer, texto);
    if (r) await L.carregar();
    return r;
  }
  async function desfazer(acao: string) {
    const dono = Object.entries(riscados).find(([, r]) => r.acao === acao)?.[0];
    try {
      await L.desfazer(acao);
      setBarra((b) => (b?.acao === acao ? null : b));
      if (dono) tirarRisco(dono);
    } catch (e) {
      mostrarBarra(falhaAoDesfazer(e, acao));
    }
  }

  const naTela = [
    ...(lista?.lembretes ?? []).filter((x) => !riscados[x.id]),
    ...Object.values(riscados).map((r) => r.l),
  ];
  const acoesRiscadas = new Set(Object.values(riscados).map((r) => r.acao));
  const feitos = (lista?.feitos ?? []).filter((f) => !acoesRiscadas.has(f.acao));
  const verFeitos = feitosAbertos ?? feitos.some((f) => f.pendente);
  const grupos = agruparLembretes(naTela, agora);
  const proximo = grupos.length && !acoesRiscadas.size ? emDia(naTela, agora) : null;
  const alvo = aberta && aberta.tipo !== "novo" ? lista?.lembretes.find((x) => x.id === aberta.id) : undefined;
  const avisar = L.avisaAqui ? L.permissao : null;

  return (
    <Tela>
      <View style={s.topo}>
        <VoltarPara rotulo="Mais" voltar={voltar} />
        <View style={s.titulo}>
          <T accessibilityRole="header" style={[base.titulo, { flex: 1 }]}>
            Avisos
          </T>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Novo lembrete"
            accessibilityState={{ disabled: !pcLigado }}
            disabled={!pcLigado}
            onPress={() => setAberta({ tipo: "novo" })}
            style={[s.novo, !pcLigado && { opacity: 0.45 }]}
          >
            <Desenho n="plus" t={22} c={cor.branco} e={2} />
          </Pressable>
        </View>
      </View>
      {estado.tipo !== "pronto" && <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />}
      <ScrollView contentContainerStyle={s.corpo}>
        {estado.tipo === "pronto" && !estado.pcLigado && (
          <View style={s.desligado}>
            <T style={s.desligadoTitulo}>O PC de casa está desligado</T>
            <T style={s.desligadoTexto}>
              {L.avisaAqui
                ? "Os lembretes avisam aqui na hora mesmo assim. O que você marcar vai para o PC quando ele voltar. Criar e editar esperam o PC."
                : "O que você marcar vai para o PC quando ele voltar. Criar e editar esperam o PC."}
            </T>
          </View>
        )}
        {avisar && !avisar.avisar && (
          <Faixa
            titulo="Este celular não está avisando"
            texto="As notificações da Alice estão desligadas nos ajustes do aparelho. Os lembretes aparecem só no PC."
            rotulo="Abrir os ajustes"
            aoTocar={abrirAjustesDoAparelho}
          />
        )}
        {avisar?.avisar && !avisar.naHora && (
          <Faixa
            titulo="Os avisos podem atrasar alguns minutos"
            texto="Permita alarmes para a Alice avisar na hora certa."
            rotulo="Permitir alarmes"
            aoTocar={() => pedirHoraExata().catch(abrirAjustesDoAparelho)}
          />
        )}
        {!lista && L.naoAbriu && (
          <View accessibilityRole="alert" style={s.erro}>
            <T style={s.erroTexto}>
              <T style={[s.erroTexto, { fontFamily: fonte.sansForte }]}>Não consegui abrir os seus lembretes.</T>
              {" Eles continuam guardados no PC."}
            </T>
            <Btn rotulo="Tentar de novo" tipo="secundario" onPress={L.carregar} style={{ alignSelf: "flex-start" }} />
          </View>
        )}
        {lista && !grupos.length && !feitos.length && (
          <View style={s.vazio}>
            <T accessibilityRole="header" style={s.h2}>
              Nenhum lembrete ainda
            </T>
            <T style={s.vazioTexto}>Toque no + ou peça numa conversa, do jeito que você falaria:</T>
            <T style={s.exemplo}>“me lembra amanhã às 9 de pagar o boleto”</T>
            <T style={s.exemplo}>“toda segunda às 7 me lembra do lixo”</T>
            <T style={s.pe}>Na hora, eu só te aviso: nada roda e nada sai em seu nome.</T>
          </View>
        )}
        {(proximo || (lista && !grupos.length && feitos.length > 0)) && (
          <View style={s.emDia}>
            <Desenho n="check" t={22} c={cor.verde} e={2.2} />
            <View style={{ flex: 1 }}>
              <T accessibilityRole="header" style={[s.h2, { fontSize: 17 }]}>
                Hoje está em dia
              </T>
              {proximo && <T style={s.emDiaTexto}>{`O próximo aviso é ${quandoNaFrase(proximo.em, agora)}.`}</T>}
            </View>
          </View>
        )}
        {grupos.map((g) => (
          <View key={g.nome}>
            <T accessibilityRole="header" style={[s.grupo, g.nome === "Atrasados" && { color: tom.ambar }]}>
              {`${g.nome} · ${g.itens.length}`}
            </T>
            <View style={s.lista}>
              {g.itens.map((x, i) => (
                <Linha
                  key={x.id}
                  primeira={i === 0}
                  titulo={x.titulo}
                  hora={horaNoCelular(x.em, agora)}
                  onde={[x.frente?.nome ?? "Sem frente", x.repete_texto].filter(Boolean).join(" · ")}
                  atraso={g.nome === "Atrasados"}
                  feito={!!riscados[x.id]}
                  acesa={acesa === x.id}
                  erro={erros[x.id]}
                  nota={
                    x.parado ? { texto: "A frente está pausada, então este não avisa.", cor: tom.ambar } : undefined
                  }
                  aoMarcar={() => (riscados[x.id] ? desfazer(riscados[x.id].acao) : feito(x))}
                  aoAbrir={riscados[x.id] ? undefined : () => setAberta({ tipo: "ficha", id: x.id })}
                />
              ))}
            </View>
          </View>
        ))}
        <AvisosDoCofre abrirItem={abrirItem} />
        {feitos.length > 0 && (
          <View>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: verFeitos }}
              onPress={() => setFeitosAbertos(!verFeitos)}
              style={s.abrirFeitos}
            >
              <View style={!verFeitos && { transform: [{ rotate: "-90deg" }] }}>
                <Desenho n="down" t={18} c={cor.apoio} e={2} />
              </View>
              <T style={s.abrirFeitosTexto}>{`Feitos hoje · ${feitos.length}`}</T>
            </Pressable>
            {verFeitos && (
              <View style={s.lista}>
                {feitos.map((f, i) => (
                  <LinhaFeita key={f.acao} f={f} primeira={i === 0} aoDesfazer={() => desfazer(f.acao)} />
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
      {barra && <BarraDesfazer barra={barra} aoDesfazer={() => barra.acao && desfazer(barra.acao)} />}

      {aberta?.tipo === "ficha" && alvo && (
        <FichaLembrete
          l={alvo}
          pcLigado={pcLigado}
          aoFechar={() => setAberta(null)}
          aoFeito={() => feito(alvo)}
          aoAdiar={(opcao) => {
            setAberta(null);
            agir(alvo, "Não consegui adiar agora. Tente de novo.", () => L.adiar(alvo, opcao), fraseAdiado);
          }}
          aoOutraHora={() => setAberta({ tipo: "hora", id: alvo.id })}
          aoEditar={() => setAberta({ tipo: "editar", id: alvo.id })}
          aoApagar={() => {
            setAberta(null);
            noPc(
              alvo,
              "Não consegui apagar agora. Tente de novo.",
              () => api.apagarLembrete(alvo.id),
              () => (alvo.repete ? fraseDeApagado(alvo) : "Lembrete apagado."),
            );
          }}
          abrirConversa={abrirConversa}
        />
      )}
      {aberta?.tipo === "hora" && alvo && (
        <OutraHora
          api={api}
          l={alvo}
          aoFechar={() => setAberta(null)}
          aoAdiar={async (quando) => {
            const r = await noPc(
              alvo,
              "Não consegui adiar agora. Tente de novo.",
              () => api.adiarLembrete(alvo.id, { quando, ocorrencia: alvo.ocorrencia }),
              fraseAdiado,
            );
            setAberta(null);
            return !!r;
          }}
        />
      )}
      {aberta?.tipo === "novo" && (
        <Formulario
          api={api}
          aoFechar={() => setAberta(null)}
          salvar={async (m) => {
            const novo = await api.criarLembrete({ titulo: m.titulo, quando: m.quando ?? "", frente_id: m.frente_id });
            await L.carregar();
            acender(novo.id);
          }}
        />
      )}
      {aberta?.tipo === "editar" && alvo && (
        <Formulario
          api={api}
          l={alvo}
          aoFechar={() => setAberta(null)}
          salvar={async (m) => {
            await api.editarLembrete(alvo.id, m);
            await L.carregar();
            acender(alvo.id);
          }}
        />
      )}
    </Tela>
  );
}

function Linha({
  titulo,
  hora,
  onde,
  primeira,
  atraso,
  feito,
  acesa,
  erro,
  nota,
  aoMarcar,
  aoAbrir,
}: {
  titulo: string;
  hora: string;
  onde: string;
  primeira: boolean;
  atraso?: boolean;
  feito?: boolean;
  acesa?: boolean;
  erro?: string;
  nota?: { texto: string; cor: string };
  aoMarcar: () => void;
  aoAbrir?: () => void;
}) {
  return (
    <View style={[s.linha, !primeira && s.divisa, acesa && { backgroundColor: tom.realce }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: !!feito }}
        accessibilityLabel={feito ? `Feito: ${titulo}. Desfazer` : `Marcar como feito: ${titulo}`}
        onPress={aoMarcar}
        style={s.roda}
      >
        <View style={[s.bola, feito && s.bolaFeita]}>
          {feito && <Desenho n="check" t={15} c={cor.branco} e={2.6} />}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Abrir lembrete: ${titulo}`}
        disabled={!aoAbrir}
        onPress={aoAbrir}
        style={s.meio}
      >
        <T style={[s.linhaTitulo, feito && s.riscado]}>{titulo}</T>
        <T style={s.linhaMeta}>
          <T style={[s.linhaMeta, { fontFamily: fonte.sansForte, color: atraso && !feito ? tom.ambar : cor.tinta }]}>
            {hora}
          </T>
          {` · ${onde}`}
        </T>
        {erro ? (
          <T accessibilityRole="alert" style={[s.nota, { color: cor.apagar }]}>
            {erro}
          </T>
        ) : nota ? (
          <T style={[s.nota, { color: nota.cor }]}>{nota.texto}</T>
        ) : null}
      </Pressable>
      {aoAbrir && (
        <View style={{ paddingRight: 10 }}>
          <Desenho n="chev" t={17} c="#8E92B8" e={2} />
        </View>
      )}
    </View>
  );
}

function LinhaFeita({ f, primeira, aoDesfazer }: { f: LembreteFeito; primeira: boolean; aoDesfazer: () => void }) {
  return (
    <Linha
      titulo={f.titulo}
      hora={horaCurta(f.ocorrencia)}
      onde={[f.frente?.nome ?? "Sem frente", f.repete_texto].filter(Boolean).join(" · ")}
      primeira={primeira}
      feito
      nota={f.pendente ? { texto: "Ainda não chegou ao PC", cor: cor.nevoa } : undefined}
      aoMarcar={aoDesfazer}
    />
  );
}

function FichaLembrete({
  l,
  pcLigado,
  aoFechar,
  aoFeito,
  aoAdiar,
  aoOutraHora,
  aoEditar,
  aoApagar,
  abrirConversa,
}: {
  l: Lembrete;
  pcLigado: boolean;
  aoFechar: () => void;
  aoFeito: () => void;
  aoAdiar: (o: "10min" | "1h" | "amanha") => void;
  aoOutraHora: () => void;
  aoEditar: () => void;
  aoApagar: () => void;
  abrirConversa: (id: string, titulo: string) => void;
}) {
  const agora = new Date();
  const passou = new Date(l.em) <= agora;
  return (
    <Folha titulo={l.titulo} aoFechar={aoFechar}>
      <View style={{ gap: 8 }}>
        <Selo tipo="lembrete" />
        <T accessibilityRole="header" style={s.fichaTitulo}>
          {l.titulo}
        </T>
        <LinhaComDesenho n="clock">
          <T style={[el.forte, passou && { color: tom.ambar }]}>
            {passou ? `Era ${eraPara(l.em, agora)}` : capitalizar(quandoNaFrase(l.em, agora))}
          </T>
        </LinhaComDesenho>
        {l.repete_texto ? <LinhaComDesenho n="repeat">{l.repete_texto}</LinhaComDesenho> : null}
        <FrenteOuSem frente={l.frente} />
        {l.conversa && (
          <LinhaComDesenho n="chat">
            <T>Você pediu em </T>
            <T
              accessibilityRole="link"
              onPress={() => l.conversa && abrirConversa(l.conversa.id, l.conversa.titulo)}
              style={s.link}
            >
              {l.conversa.titulo || "Conversa"}
            </T>
          </LinhaComDesenho>
        )}
      </View>
      <Btn rotulo="Feito" icone="check" onPress={aoFeito} style={s.grande} />
      <View>
        <T style={s.adiarTitulo}>Adiar</T>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {opcoesDeAdiar(l, agora).map((o) => (
            <Pressable
              key={o.opcao}
              accessibilityRole="button"
              accessibilityLabel={`Adiar: ${o.rotulo}, ${horaCurta(o.em)}`}
              onPress={() => aoAdiar(o.opcao)}
              style={s.adiar}
            >
              <T style={{ fontSize: 15, fontFamily: fonte.sansForte }}>{o.rotulo}</T>
              <T style={{ fontSize: 13, color: cor.nevoa }}>{horaCurta(o.em)}</T>
            </Pressable>
          ))}
        </View>
        <Btn
          rotulo="Escolher outra hora"
          tipo="texto"
          disabled={!pcLigado}
          onPress={aoOutraHora}
          style={{ marginTop: 4 }}
        />
      </View>
      <View style={s.pes}>
        <Btn rotulo="Editar" icone="pen" tipo="texto" disabled={!pcLigado} onPress={aoEditar} style={{ flex: 1 }} />
        <Btn
          rotulo="Apagar"
          icone="trash"
          tipo="texto-perigo"
          disabled={!pcLigado}
          onPress={aoApagar}
          style={{ flex: 1 }}
        />
      </View>
    </Folha>
  );
}

function OutraHora({
  api,
  l,
  aoFechar,
  aoAdiar,
}: {
  api: ApiAlice;
  l: Lembrete;
  aoFechar: () => void;
  aoAdiar: (quando: string) => Promise<boolean>;
}) {
  const [quando, setQuando] = useState("");
  const [indo, setIndo] = useState(false);
  const leitura = useLeitura(api, quando);
  return (
    <Folha titulo={`Adiar: ${l.titulo}`} aoFechar={aoFechar}>
      <T accessibilityRole="header" style={el.folhaTitulo}>
        {l.titulo}
      </T>
      <Campo rotulo="Quando" valor={quando} aoMudar={setQuando} leitura={leitura} focar />
      <Fichas escolhida={quando} aoEscolher={setQuando} />
      <View style={{ gap: 4 }}>
        <Btn
          rotulo="Adiar"
          disabled={indo || !leitura.texto}
          onPress={() => {
            setIndo(true);
            aoAdiar(quando.trim());
          }}
          style={s.grande}
        />
        <Btn rotulo="Cancelar" tipo="texto" onPress={aoFechar} />
      </View>
    </Folha>
  );
}

function Formulario({
  api,
  l,
  aoFechar,
  salvar,
}: {
  api: ApiAlice;
  /** sem ele, é um lembrete novo */
  l?: Lembrete;
  aoFechar: () => void;
  salvar: (m: { titulo: string; quando?: string; frente_id?: string | null }) => Promise<void>;
}) {
  const [titulo, setTitulo] = useState(l?.titulo ?? "");
  const [quando, setQuando] = useState(l?.quando ?? "");
  const [frente, setFrente] = useState(l?.frente ?? null);
  const [falhou, setFalhou] = useState(false);
  const [indo, setIndo] = useState(false);
  const mudou = !l || quando.trim() !== l.quando;
  const leitura = useLeitura(api, quando, mudou || !!l?.repete);
  return (
    <Folha titulo={l ? "Editar lembrete" : "Novo lembrete"} aoFechar={aoFechar}>
      <T accessibilityRole="header" style={el.folhaTitulo}>
        {l ? "Editar lembrete" : "Novo lembrete"}
      </T>
      <Campo rotulo="O que lembrar" valor={titulo} aoMudar={setTitulo} focar={!l} />
      <Campo rotulo="Quando" valor={quando} aoMudar={setQuando} leitura={leitura} />
      {!l && <Fichas escolhida={quando} aoEscolher={setQuando} />}
      {l?.repete && (
        <T style={s.pe}>
          {`Vale para todas as próximas vezes. Para mudar só a de ${diaDaLinha(l.em, new Date()).replace(/^.*, /, "")}, use Adiar.`}
        </T>
      )}
      <SeletorFrente api={api} valor={frente} aoMudar={setFrente} />
      {falhou && (
        <Alerta
          texto={
            l ? "Não consegui salvar agora. Tente de novo." : "Não consegui criar o lembrete agora. Tente de novo."
          }
        />
      )}
      <View style={{ gap: 4 }}>
        <Btn
          rotulo={l ? "Salvar" : "Criar lembrete"}
          disabled={indo || !titulo.trim() || (mudou && !leitura.texto)}
          onPress={async () => {
            setIndo(true);
            try {
              await salvar({
                titulo: titulo.trim(),
                ...(mudou ? { quando: quando.trim() } : {}),
                ...(!l || frente?.id !== l.frente?.id ? { frente_id: frente?.id ?? null } : {}),
              });
              aoFechar();
            } catch {
              setFalhou(true);
              setIndo(false);
            }
          }}
          style={s.grande}
        />
        <Btn rotulo="Cancelar" tipo="texto" onPress={aoFechar} />
      </View>
    </Folha>
  );
}

const s = StyleSheet.create({
  topo: { paddingTop: 4, paddingHorizontal: 16 },
  titulo: { flexDirection: "row", alignItems: "center", paddingHorizontal: 4 },
  novo: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: cor.ultramar,
    alignItems: "center",
    justifyContent: "center",
  },
  corpo: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 84, gap: 18 },
  desligado: { backgroundColor: cor.tinta, borderRadius: 14, padding: 14, gap: 2 },
  desligadoTitulo: { color: cor.branco, fontSize: 15, fontFamily: fonte.sansForte },
  desligadoTexto: { color: "#D6D8F0", fontSize: 14, lineHeight: 21 },
  erro: {
    backgroundColor: "#FCE8E6",
    borderWidth: 1,
    borderColor: "#F0A39C",
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 8,
  },
  erroTexto: { fontSize: 15, lineHeight: 22, color: "#7A1A14" },
  vazio: { paddingVertical: 10, paddingHorizontal: 4, gap: 12 },
  h2: { fontSize: 18, fontFamily: fonte.sansForte },
  vazioTexto: { fontSize: 16, lineHeight: 24, color: cor.apoio },
  exemplo: { fontFamily: fonte.serif, fontSize: 18, lineHeight: 26 },
  pe: { fontSize: 14, lineHeight: 21, color: cor.nevoa },
  emDia: { flexDirection: "row", gap: 10, paddingHorizontal: 4 },
  emDiaTexto: { marginTop: 3, fontSize: 15, lineHeight: 21, color: cor.apoio },
  grupo: { marginHorizontal: 4, marginBottom: 6, fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  lista: { backgroundColor: cor.branco, borderWidth: 1, borderColor: cor.linha, borderRadius: 14, overflow: "hidden" },
  linha: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 },
  divisa: { borderTopWidth: 1, borderTopColor: cor.linhaSuave },
  roda: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  bola: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: "#8E92B8",
    backgroundColor: cor.branco,
    alignItems: "center",
    justifyContent: "center",
  },
  bolaFeita: { backgroundColor: cor.verde, borderColor: cor.verde },
  meio: { flex: 1, paddingVertical: 6, gap: 2 },
  linhaTitulo: { fontSize: 16, lineHeight: 22, fontFamily: fonte.sansMedia },
  riscado: { textDecorationLine: "line-through", color: cor.nevoa },
  linhaMeta: { fontSize: 14, lineHeight: 20, color: cor.nevoa },
  nota: { fontSize: 13, lineHeight: 18 },
  abrirFeitos: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 4 },
  abrirFeitosTexto: { fontSize: 15, fontFamily: fonte.sansForte, color: cor.apoio },
  fichaTitulo: { marginTop: 2, fontSize: 21, lineHeight: 27, fontFamily: fonte.sansForte },
  link: { color: cor.ultramar, fontFamily: fonte.sansForte, fontSize: 15, textDecorationLine: "underline" },
  grande: { minHeight: 52 },
  adiarTitulo: { marginBottom: 8, fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  adiar: {
    flex: 1,
    minHeight: 60,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 12,
    backgroundColor: cor.branco,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  pes: { flexDirection: "row", borderTopWidth: 1, borderTopColor: cor.linha, paddingTop: 6 },
});
