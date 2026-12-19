import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, BackHandler, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Pedido, ResumoAprovacoes, Conversa as TipoConversa } from "../nucleo/tipos";
import { type Aba, Abas } from "./componentes/Abas";
import { ProvedorDeConexao, useConexao } from "./conexao";
import { Aprovacoes } from "./telas/Aprovacoes";
import { Cofre } from "./telas/Cofre";
import { ConectorAgenda, Conectores } from "./telas/Conectores";
import { Conversa } from "./telas/Conversa";
import { Conversas } from "./telas/Conversas";
import { EditarRascunho } from "./telas/EditarRascunho";
import { Mais } from "./telas/Mais";
import { NovaConversa } from "./telas/NovaConversa";
import { NovoSegredo } from "./telas/NovoSegredo";
import { Parear } from "./telas/Parear";
import { ConversasZap, WhatsApp } from "./telas/WhatsApp";
import { ARQUIVOS_DE_FONTE, cor } from "./tema";

type Tela =
  | { nome: "nova" }
  | { nome: "lista" }
  | { nome: "conversa"; id: string | null; titulo?: string; primeira?: string; chave: number }
  | { nome: "mais" }
  | { nome: "cofre" }
  | { nome: "novoSegredo" }
  | { nome: "aprovacoes" }
  | { nome: "editar"; pedido: Pedido }
  | { nome: "whatsapp" }
  | { nome: "conversasZap" }
  | { nome: "conectores" }
  | { nome: "conector"; conector: string };

const RAIZ: Record<Aba, Tela> = {
  conversas: { nome: "nova" },
  aprovacoes: { nome: "aprovacoes" },
  mais: { nome: "mais" },
};

export function AppCelular() {
  const [fontes] = useFonts(ARQUIVOS_DE_FONTE);
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <ProvedorDeConexao>{fontes ? <Navegacao /> : <Carregando />}</ProvedorDeConexao>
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
  const [aba, setAba] = useState<Aba>("conversas");
  // Uma pilha por aba; o app abre na conversa nova (sem teclado aberto).
  const [pilhas, setPilhas] = useState<Record<Aba, Tela[]>>({
    conversas: [RAIZ.conversas],
    aprovacoes: [RAIZ.aprovacoes],
    mais: [RAIZ.mais],
  });
  const [cofreVersao, setCofreVersao] = useState(0);
  const [filaVersao, setFilaVersao] = useState(0);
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

  let tela: React.ReactNode;
  switch (atual.nome) {
    case "nova":
      tela = (
        <NovaConversa
          abrirLista={() => ir({ nome: "lista" })}
          abrir={abrirConversa}
          comecar={(texto) => ir({ nome: "conversa", id: null, primeira: texto, chave: chave++ })}
        />
      );
      break;
    case "lista":
      tela = <Conversas abrir={abrirConversa} nova={() => setPilhas((p) => ({ ...p, conversas: [RAIZ.conversas] }))} />;
      break;
    case "conversa":
      tela = (
        <Conversa
          key={atual.chave}
          id={atual.id}
          titulo={atual.titulo}
          primeira={atual.primeira}
          voltar={() => {
            // a seta leva à lista de conversas, como no design
            setPilhas((p) => ({ ...p, conversas: [RAIZ.conversas, { nome: "lista" }] }));
          }}
          aoCriar={(id) => trocar({ ...atual, id, primeira: undefined })}
        />
      );
      break;
    case "mais":
      tela = (
        <Mais
          abrirCofre={() => ir({ nome: "cofre" })}
          abrirConectores={() => ir({ nome: "conectores" })}
          abrirWhatsApp={() => ir({ nome: "whatsapp" })}
        />
      );
      break;
    case "aprovacoes":
      tela = (
        <Aprovacoes
          editar={(p) => ir({ nome: "editar", pedido: p })}
          aoMudar={carregarResumo}
          recarregar={filaVersao}
        />
      );
      break;
    case "editar":
      tela = (
        <EditarRascunho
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
    case "whatsapp":
      tela = <WhatsApp voltar={voltar} abrirConversas={() => ir({ nome: "conversasZap" })} />;
      break;
    case "conversasZap":
      tela = <ConversasZap voltar={voltar} />;
      break;
    case "cofre":
      tela = <Cofre voltar={voltar} novo={() => ir({ nome: "novoSegredo" })} recarregar={cofreVersao} />;
      break;
    case "conectores":
      tela = <Conectores voltar={voltar} abrir={(n) => ir({ nome: "conector", conector: n })} />;
      break;
    case "conector":
      tela = <ConectorAgenda nome={atual.conector} voltar={voltar} />;
      break;
    case "novoSegredo":
      tela = (
        <NovoSegredo
          cancelar={voltar}
          pronto={() => {
            setCofreVersao((v) => v + 1);
            voltar();
          }}
        />
      );
      break;
  }

  const comAbas = atual.nome !== "conversa" && atual.nome !== "novoSegredo" && atual.nome !== "editar";
  const pendentes = resumo?.ativo ? resumo.pendentes : null;
  return (
    <View style={{ flex: 1, backgroundColor: cor.papel }}>
      <View style={{ flex: 1 }}>{tela}</View>
      {comAbas && <Abas atual={aba} ir={setAba} pendentes={pendentes} />}
    </View>
  );
}
