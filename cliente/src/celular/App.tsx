import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Passos } from "../nucleo/primeirosPassos";
import type { CorFrente, FrenteCurta, Pedido, ResumoAprovacoes, Conversa as TipoConversa } from "../nucleo/tipos";
import { ficarEmPe } from "./arquivos/aparelho";
import { ProvedorDeArquivos } from "./arquivos/contexto";
import { aoTocarNoAviso, tirarDaTela } from "./avisosDoSistema";
import { type Aba, Abas } from "./componentes/Abas";
import { ProvedorDeConexao, useConexao } from "./conexao";
import { ProvedorDeConversas } from "./conversas/contexto";
import { EditarAcao } from "./ferramentas/EditarAcao";
import { HistoricoCel } from "./ferramentas/Historico";
import { SemPerguntar } from "./ferramentas/SemPerguntar";
import { Cofre } from "./guardados/Cofre";
import { Dados } from "./guardados/Dados";
import { ItemDoCofre } from "./guardados/Item";
import { NotaDeDados } from "./guardados/NotaAberta";
import { useAvisosDoCofre } from "./guardados/vencimentos";
import { ProvedorDeLembretes, useLembretes } from "./lembretes";
import { ProvedorDoMexer } from "./mexer/contexto";
import { PainelDoMexer } from "./mexer/Painel";
import { Aprovacoes } from "./telas/Aprovacoes";
import { Avisos } from "./telas/Avisos";
import { ConectorAgenda, Conectores } from "./telas/Conectores";
import { type ArquivosDaPrimeira, Conversa } from "./telas/Conversa";
import { Conversas } from "./telas/Conversas";
import { PedidoConvite } from "./telas/Convite";
import { EditarRascunho } from "./telas/EditarRascunho";
import { FaltaChromeCel } from "./telas/FaltaChrome";
import { Frente } from "./telas/Frente";
import { Frentes } from "./telas/Frentes";
import { Mais } from "./telas/Mais";
import { NavegadorCel, PedidoNavegador } from "./telas/Navegador";
import { AtualizacaoNavegadorCel, LigarNavegadorCel } from "./telas/NavegadorPeca";
import { NovaConversa } from "./telas/NovaConversa";
import { NovaDemanda } from "./telas/NovaDemanda";
import { NovaFrente } from "./telas/NovaFrente";
import { Parear } from "./telas/Parear";
import { ProcurarConversa } from "./telas/ProcurarConversa";
import { Relatorio } from "./telas/Relatorio";
import { TelaSabe } from "./telas/Sabe";
import { Sugestao } from "./telas/Sugestao";
import { Trechos } from "./telas/Trechos";
import { ConversasZap, WhatsApp } from "./telas/WhatsApp";
import { ARQUIVOS_DE_FONTE, cor } from "./tema";

type Tela =
  | { nome: "nova" }
  | { nome: "lista" }
  | { nome: "procurar"; q?: string }
  | {
      nome: "conversa";
      id: string | null;
      titulo?: string;
      primeira?: string;
      arquivos?: ArquivosDaPrimeira;
      mensagem?: number;
      /** veio da busca: o que ele procurou */
      achar?: string;
      chave: number;
    }
  | { nome: "mais" }
  | { nome: "avisos"; lembrete?: string; chave: number }
  | { nome: "sabe"; busca?: string }
  | { nome: "dados"; busca?: string; chave: number }
  | { nome: "nota"; id: string }
  | { nome: "cofre" }
  | { nome: "itemCofre"; id: string; trocar?: boolean; chave: number }
  | { nome: "aprovacoes" }
  | { nome: "editar"; pedido: Pedido }
  | { nome: "historico" }
  | { nome: "semPerguntar" }
  | { nome: "mexer" }
  | { nome: "pedidoNav"; pedido: Pedido; chave: number }
  | { nome: "pedidoConvite"; pedido: Pedido; chave: number }
  | { nome: "navegador" }
  | { nome: "whatsapp" }
  | { nome: "conversasZap" }
  | { nome: "trechosZap"; conversa: string; frente: string }
  | { nome: "frentes" }
  | { nome: "frente"; id: string }
  | { nome: "demanda"; frente: FrenteCurta }
  | { nome: "relatorio"; id: string }
  | { nome: "sugestao"; id: string; cor: CorFrente }
  | { nome: "novaFrente"; cor: CorFrente }
  | { nome: "conectores" }
  | { nome: "conector"; conector: string }
  | { nome: "ligarNav" }
  | { nome: "atualizacaoNav" }
  | { nome: "chromeNav" };

const RAIZ: Record<Aba, Tela> = {
  conversas: { nome: "nova" },
  frentes: { nome: "frentes" },
  aprovacoes: { nome: "aprovacoes" },
  mais: { nome: "mais" },
};

/** Telas de tela cheia, sem a barra de abas (como no design). */
const SEM_ABAS: Tela["nome"][] = [
  "conversa",
  "procurar",
  "editar",
  "pedidoNav",
  "demanda",
  "relatorio",
  "sugestao",
  "novaFrente",
];

export function AppCelular() {
  const [fontes] = useFonts(ARQUIVOS_DE_FONTE);
  // só a tela toda de um desenho ou de uma tabela vira de lado
  useEffect(ficarEmPe, []);
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <ProvedorDeConexao>
        <ProvedorDeLembretes>{fontes ? <Navegacao /> : <Carregando />}</ProvedorDeLembretes>
      </ProvedorDeConexao>
    </SafeAreaProvider>
  );
}

function Carregando() {
  return (
    <View style={{ flex: 1, backgroundColor: cor.papel, alignItems: "center", justifyContent: "center" }}>
      <ActivityIndicator color={cor.ultramar} />
    </View>
  );
}

let chave = 1;

function Navegacao() {
  const conexao = useConexao();
  const lembretes = useLembretes();
  const [aba, setAba] = useState<Aba>("conversas");
  // Uma pilha por aba; o app abre na conversa nova (sem teclado aberto).
  const [pilhas, setPilhas] = useState<Record<Aba, Tela[]>>({
    conversas: [RAIZ.conversas],
    frentes: [RAIZ.frentes],
    aprovacoes: [RAIZ.aprovacoes],
    mais: [RAIZ.mais],
  });
  const [filaVersao, setFilaVersao] = useState(0);
  const [escolhendo, setEscolhendo] = useState(false);
  const [resumo, setResumo] = useState<ResumoAprovacoes | null>(null);
  const pareado = conexao.fase === "pareado" ? conexao : null;
  const pcLigado = pareado?.estado.tipo === "pronto" && pareado.estado.pcLigado;

  // A aba Aprovações aparece quando a fila está ativa no PC, com o número de pendentes.
  const carregarResumo = useCallback(() => {
    pareado?.api.resumoAprovacoes().then(setResumo, () => {});
  }, [pareado?.api]);
  useEffect(() => {
    if (!pcLigado) return;
    carregarResumo();
    const t = setInterval(carregarResumo, 20000);
    return () => clearInterval(t);
  }, [pcLigado, carregarResumo]);
  useAvisosDoCofre(pareado?.api, pcLigado, !!lembretes.avisaAqui && !!lembretes.permissao?.avisar);

  const pilha = pilhas[aba];
  const atual = pilha[pilha.length - 1];
  const ir = (t: Tela) => setPilhas((p) => ({ ...p, [aba]: [...p[aba], t] }));
  const trocar = (t: Tela) => setPilhas((p) => ({ ...p, [aba]: [...p[aba].slice(0, -1), t] }));
  const voltar = useCallback(() => {
    if (pilhas[aba].length <= 1) return false;
    setPilhas((p) => ({ ...p, [aba]: p[aba].slice(0, -1) }));
    return true;
  }, [aba, pilhas]);

  useEffect(() => {
    const s = BackHandler.addEventListener("hardwareBackPress", voltar);
    return () => s.remove();
  }, [voltar]);

  const abrirAvisos = useCallback((lembrete?: string) => {
    setPilhas((p) => ({ ...p, mais: [RAIZ.mais, { nome: "avisos", lembrete, chave: chave++ }] }));
    setAba("mais");
  }, []);
  // O toque num aviso do sistema: os botões agem na hora, e o texto abre o lembrete. O que abriu o app espera a lista
  // guardada carregar.
  const agora = useRef(lembretes);
  agora.current = lembretes;
  const comLista = !!lembretes.lista;
  useEffect(() => {
    if (!comLista) return;
    return aoTocarNoAviso((t) => {
      if ("relatorio" in t) {
        setPilhas((p) => ({ ...p, frentes: [RAIZ.frentes, { nome: "relatorio", id: t.relatorio }] }));
        setAba("frentes");
        return;
      }
      if ("cofre" in t) {
        const item: Tela = { nome: "itemCofre", id: t.cofre, trocar: true, chave: chave++ };
        setPilhas((p) => ({ ...p, mais: [RAIZ.mais, { nome: "cofre" }, item] }));
        setAba("mais");
        return;
      }
      if ("mexer" in t) {
        if (t.mexer === "pedido") return setAba("aprovacoes");
        setPilhas((p) => ({ ...p, mais: [RAIZ.mais, { nome: "conectores" }, { nome: "mexer" }] }));
        setAba("mais");
        return;
      }
      if (t.acao === "abrir") return abrirAvisos(t.lembrete);
      tirarDaTela(t.aviso).catch(() => {});
      const l = agora.current.lista?.lembretes.find((x) => x.id === t.lembrete && x.ocorrencia === t.ocorrencia);
      if (!l) return; // já resolvido em outro aparelho
      const feito = t.acao === "feito" ? agora.current.feito(l) : agora.current.adiar(l, t.acao);
      feito.catch(() => abrirAvisos(t.lembrete));
    });
  }, [comLista, abrirAvisos]);

  if (conexao.fase === "carregando") return <Carregando />;
  if (conexao.fase === "sem-par") return <Parear aoParear={conexao.aoParear} />;
  if (conexao.estado.tipo === "revogado")
    return (
      <Parear
        aoParear={async (a) => {
          await conexao.desparear();
          // depois de desparear o provedor volta para "sem-par"; o novo pareamento entra por lá
          void a;
        }}
        aviso="Este celular foi revogado no computador. Para voltar, pareie de novo."
      />
    );

  const abrirConversa = (c: TipoConversa) => ir({ nome: "conversa", id: c.id, titulo: c.titulo, chave: chave++ });
  // Da frente para um chat ligado: abre a conversa na aba Conversas (a seta de lá volta à lista de conversas).
  const conversaDaFrente = (id: string, titulo: string, mensagem?: number) => {
    setPilhas((p) => ({
      ...p,
      conversas: [RAIZ.conversas, { nome: "lista" }, { nome: "conversa", id, titulo, mensagem, chave: chave++ }],
    }));
    setAba("conversas");
  };
  const irParaFrente = (id: string) => setPilhas((p) => ({ ...p, frentes: [RAIZ.frentes, { nome: "frente", id }] }));

  // Primeiros passos e o cartão "O que eu entendi": o botão leva à tela do passo.
  const irParaPasso = (p: keyof Passos) => {
    if (p === "whatsapp") ir({ nome: "whatsapp" });
    else if (p === "agenda") ir({ nome: "conectores" });
    else if (p === "frente") setAba("frentes");
  };

  const irParaItem = (id: string) => ir({ nome: "itemCofre", id, chave: chave++ });

  let tela: React.ReactNode;
  switch (atual.nome) {
    case "nova":
      tela = (
        <NovaConversa
          abrirLista={() => ir({ nome: "lista" })}
          abrir={abrirConversa}
          comecar={(texto, arquivos) => ir({ nome: "conversa", id: null, primeira: texto, arquivos, chave: chave++ })}
          irPara={irParaPasso}
        />
      );
      break;
    case "lista":
      tela = (
        <Conversas
          abrir={abrirConversa}
          nova={() => setPilhas((p) => ({ ...p, conversas: [RAIZ.conversas] }))}
          procurar={() => ir({ nome: "procurar" })}
        />
      );
      break;
    case "procurar":
      tela = (
        <ProcurarConversa
          inicial={atual.q}
          voltar={voltar}
          abrir={(c, q, mensagem) =>
            // o que ele escreveu fica aqui, para quando voltar
            setPilhas((p) => ({
              ...p,
              conversas: [
                ...p.conversas.slice(0, -1),
                { nome: "procurar", q },
                {
                  nome: "conversa",
                  id: c.id,
                  titulo: c.titulo,
                  mensagem,
                  achar: mensagem === undefined ? undefined : q,
                  chave: chave++,
                },
              ],
            }))
          }
          procurarNoSabe={(busca) => {
            setPilhas((p) => ({ ...p, mais: [RAIZ.mais, { nome: "sabe", busca }] }));
            setAba("mais");
          }}
        />
      );
      break;
    case "conversa":
      tela = (
        <Conversa
          key={atual.chave}
          id={atual.id}
          titulo={atual.titulo}
          primeira={atual.primeira}
          arquivos={atual.arquivos}
          mensagem={atual.mensagem}
          abrirConversa={conversaDaFrente}
          abrirCofre={() => ir({ nome: "cofre" })}
          abrirItem={irParaItem}
          abrirDado={(id) => ir({ nome: "nota", id })}
          achar={atual.achar}
          voltar={() => {
            // a seta leva à lista de conversas, como no design; quem veio da busca volta para ela
            if (pilha[pilha.length - 2]?.nome === "procurar") voltar();
            else setPilhas((p) => ({ ...p, conversas: [RAIZ.conversas, { nome: "lista" }] }));
          }}
          abrirFrente={(id) => {
            irParaFrente(id);
            setAba("frentes");
          }}
          aoCriar={(id) => trocar({ ...atual, id, primeira: undefined, arquivos: undefined })}
          irPara={irParaPasso}
          verAvisos={abrirAvisos}
          verAprovacoes={() => setAba("aprovacoes")}
        />
      );
      break;
    case "mais":
      tela = (
        <Mais
          abrirAvisos={() => abrirAvisos()}
          abrirSabe={() => ir({ nome: "sabe" })}
          abrirCofre={() => ir({ nome: "cofre" })}
          abrirConectores={() => ir({ nome: "conectores" })}
          abrirWhatsApp={() => ir({ nome: "whatsapp" })}
          abrirNavegador={() => ir({ nome: "navegador" })}
        />
      );
      break;
    case "sabe":
      tela = (
        <TelaSabe
          busca={atual.busca}
          voltar={voltar}
          abrirConversa={conversaDaFrente}
          novaConversa={() => {
            setPilhas((p) => ({ ...p, conversas: [RAIZ.conversas] }));
            setAba("conversas");
          }}
          escolherConversas={async () => {
            const zap = await pareado?.api.whatsapp().catch(() => null);
            ir(zap?.configurado ? { nome: "conversasZap" } : { nome: "conectores" });
          }}
          abrirCofre={() => ir({ nome: "cofre" })}
          verDados={(busca) => trocar({ nome: "dados", busca, chave: chave++ })}
          aoEscolher={setEscolhendo}
        />
      );
      break;
    case "avisos":
      tela = (
        <Avisos
          key={atual.chave}
          voltar={voltar}
          abrirConversa={conversaDaFrente}
          abrirItem={irParaItem}
          destaque={atual.lembrete}
        />
      );
      break;
    case "aprovacoes":
      tela = (
        <Aprovacoes
          editar={(p) => ir({ nome: "editar", pedido: p })}
          abrirNav={(p) => ir({ nome: "pedidoNav", pedido: p, chave: chave++ })}
          abrirConvite={(p) => ir({ nome: "pedidoConvite", pedido: p, chave: chave++ })}
          abrirConector={(n) => ir(n ? { nome: "conector", conector: n } : { nome: "conectores" })}
          aoMudar={carregarResumo}
          recarregar={filaVersao}
        />
      );
      break;
    case "editar": {
      const pronto = () => {
        setFilaVersao((v) => v + 1);
        carregarResumo();
        voltar();
      };
      tela =
        atual.pedido.tipo === "ferramenta" ? (
          <EditarAcao p={atual.pedido} voltar={voltar} pronto={pronto} />
        ) : (
          <EditarRascunho p={atual.pedido} voltar={voltar} pronto={pronto} />
        );
      break;
    }
    case "historico":
      tela = <HistoricoCel voltar={voltar} />;
      break;
    case "semPerguntar":
      tela = <SemPerguntar voltar={voltar} />;
      break;
    case "mexer":
      tela = <PainelDoMexer voltar={voltar} abrirHistorico={() => ir({ nome: "historico" })} />;
      break;
    case "pedidoNav":
      tela = (
        <PedidoNavegador
          key={atual.chave}
          p={atual.pedido}
          voltar={voltar}
          pronto={() => {
            setFilaVersao((v) => v + 1);
            carregarResumo();
            voltar();
          }}
        />
      );
      break;
    case "pedidoConvite":
      tela = (
        <PedidoConvite
          key={atual.chave}
          p={atual.pedido}
          voltar={voltar}
          pronto={() => {
            setFilaVersao((v) => v + 1);
            carregarResumo();
            voltar();
          }}
        />
      );
      break;
    case "navegador":
      tela = <NavegadorCel voltar={voltar} abrirPedido={(p) => ir({ nome: "pedidoNav", pedido: p, chave: chave++ })} />;
      break;
    case "whatsapp":
      tela = <WhatsApp voltar={voltar} abrirConversas={() => ir({ nome: "conversasZap" })} />;
      break;
    case "conversasZap":
      tela = (
        <ConversasZap
          voltar={voltar}
          abrirTrechos={(conversa, frente) => ir({ nome: "trechosZap", conversa, frente })}
        />
      );
      break;
    case "trechosZap":
      tela = (
        <Trechos
          key={`${atual.conversa}/${atual.frente}`}
          conversa={atual.conversa}
          frente={atual.frente}
          voltar={voltar}
          trocarFrente={(frente) => trocar({ nome: "trechosZap", conversa: atual.conversa, frente })}
          abrirFrente={(id) => ir({ nome: "frente", id })}
        />
      );
      break;
    case "cofre":
      tela = <Cofre voltar={voltar} abrir={irParaItem} />;
      break;
    case "itemCofre":
      tela = (
        <ItemDoCofre
          key={atual.chave}
          id={atual.id}
          trocar={atual.trocar}
          volta={pilha[pilha.length - 2]?.nome === "cofre" ? "Cofre" : "Voltar"}
          voltar={voltar}
          abrirNota={(id) => trocar({ nome: "nota", id })}
          abrirDados={() => trocar({ nome: "dados", chave: chave++ })}
        />
      );
      break;
    case "dados":
      tela = (
        <Dados
          key={atual.chave}
          procurar={atual.busca}
          voltar={voltar}
          verLembrancas={(busca) => trocar({ nome: "sabe", busca })}
          abrirItem={irParaItem}
          abrirNota={(id) => ir({ nome: "nota", id })}
        />
      );
      break;
    case "nota":
      tela = (
        <NotaDeDados
          key={atual.id}
          id={atual.id}
          voltar={voltar}
          abrirItem={(id) => trocar({ nome: "itemCofre", id, chave: chave++ })}
          abrirConversa={conversaDaFrente}
        />
      );
      break;
    case "conectores":
      tela = (
        <Conectores
          voltar={voltar}
          abrir={(n) => ir({ nome: "conector", conector: n })}
          abrirHistorico={() => ir({ nome: "historico" })}
          abrirSemPerguntar={() => ir({ nome: "semPerguntar" })}
          abrirMexer={() => ir({ nome: "mexer" })}
          abrirWhatsApp={() => ir({ nome: "whatsapp" })}
          abrirNavegador={() => ir({ nome: "navegador" })}
          abrirPedido={(p) => ir({ nome: "pedidoNav", pedido: p, chave: chave++ })}
          abrirFila={() => setAba("aprovacoes")}
          ligarNavegador={() => ir({ nome: "ligarNav" })}
          resolverChrome={() => ir({ nome: "chromeNav" })}
          verVersaoNavegador={() => ir({ nome: "atualizacaoNav" })}
        />
      );
      break;
    case "ligarNav":
      tela = <LigarNavegadorCel voltar={voltar} />;
      break;
    case "atualizacaoNav":
      tela = <AtualizacaoNavegadorCel voltar={voltar} />;
      break;
    case "chromeNav":
      tela = <FaltaChromeCel voltar={voltar} />;
      break;
    case "conector":
      tela = <ConectorAgenda nome={atual.conector} voltar={voltar} />;
      break;
    case "frentes":
      tela = (
        <Frentes
          abrir={(f) => ir({ nome: "frente", id: f.id })}
          abrirSugestao={(s, c) => ir({ nome: "sugestao", id: s.id, cor: c })}
          nova={(c) => ir({ nome: "novaFrente", cor: c })}
        />
      );
      break;
    case "frente":
      tela = (
        <Frente
          key={atual.id}
          id={atual.id}
          voltar={voltar}
          deixarDemanda={(f) => ir({ nome: "demanda", frente: f })}
          abrirRelatorio={(id) => ir({ nome: "relatorio", id })}
          abrirConversa={(c) => conversaDaFrente(c.conversa_id, c.titulo)}
          abrirAviso={abrirAvisos}
        />
      );
      break;
    case "demanda":
      tela = (
        <NovaDemanda
          frente={atual.frente}
          voltar={voltar}
          pronto={(id) => (id === atual.frente.id ? voltar() : irParaFrente(id))}
        />
      );
      break;
    case "relatorio":
      tela = <Relatorio key={atual.id} id={atual.id} voltar={voltar} />;
      break;
    case "sugestao":
      tela = <Sugestao id={atual.id} cor={atual.cor} voltar={voltar} criada={(f) => irParaFrente(f.id)} />;
      break;
    case "novaFrente":
      tela = <NovaFrente cor={atual.cor} voltar={voltar} criada={(f) => irParaFrente(f.id)} />;
      break;
  }

  const comAbas = !SEM_ABAS.includes(atual.nome) && !escolhendo;
  const pendentes = resumo?.ativo ? resumo.pendentes : null;
  return (
    <ProvedorDeConversas api={conexao.api} estado={conexao.estado}>
      <ProvedorDeArquivos>
        <ProvedorDoMexer
          api={conexao.api}
          pcLigado={pcLigado}
          inteiro={resumo?.pc_inteiro}
          aberta={atual.nome === "conversa" ? atual.id : null}
          aoMudar={carregarResumo}
        >
          <View style={{ flex: 1, backgroundColor: cor.papel }}>
            <View style={{ flex: 1 }}>{tela}</View>
            {comAbas && <Abas atual={aba} ir={setAba} pendentes={pendentes} atrasados={lembretes.atrasados} />}
          </View>
        </ProvedorDoMexer>
      </ProvedorDeArquivos>
    </ProvedorDeConversas>
  );
}
