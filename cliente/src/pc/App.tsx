import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type ApiAlice,
  type Conector,
  type Conversa,
  contarAtrasados,
  ErroDaApi,
  type Mensagem,
  type PecaNavegador,
  type ResumoAprovacoes,
  type ResumoCelulares,
  type ResumoNavegador,
  SEM_FILTROS,
} from "../nucleo";
import { FaixaAtualizacao, TelaAtualizacao } from "./Atualizacao";
import { ProvedorDeArquivos } from "./arquivos/contexto";
import { ProvedorDeDialogo } from "./dialogo";
import { TelaFaltaChrome } from "./FaltaChrome";
import { TelaFinalizar } from "./frentes/TelaFinalizar";
import { TelaFrente } from "./frentes/TelaFrente";
import { TelaFrentes } from "./frentes/TelaFrentes";
import { TelaRelatorio } from "./frentes/TelaRelatorio";
import { TelaSugestao } from "./frentes/TelaSugestao";
import { TelaTarefas } from "./frentes/TelaTarefas";
import { Lateral } from "./Lateral";
import { useQuandoMudar } from "./lembretes/comum";
import { TelaAvisos } from "./lembretes/TelaAvisos";
import { TelaAtualizacaoNavegador, TelaLigarNavegador } from "./NavegadorPeca";
import { hashDaConversa, lerRota, type Rota } from "./rotas";
import { TelaSabe } from "./sabe/TelaSabe";
import { TelaAjustes } from "./TelaAjustes";
import { TelaAprovacoes, TelaProposta } from "./TelaAprovacoes";
import { TelaCelulares, TelaParear } from "./TelaCelulares";
import { TelaCofre } from "./TelaCofre";
import { TelaComputador } from "./TelaComputador";
import { TelaConectores, TelaGoogleAgenda } from "./TelaConectores";
import { ComSabe, TelaConversa } from "./TelaConversa";
import { TelaEntrar, TelaNavegador, TelaPedidoNav } from "./TelaNavegador";
import { TelaRegistros } from "./TelaRegistros";
import { TelaTrechos } from "./TelaTrechos";
import { TelaConversasZap, TelaWhatsApp } from "./TelaWhatsApp";
import { conferirFotos, FotosPedidas } from "./visual/FotosPedidas";

type Tela =
  | { tela: "conversa"; id: string | null; mensagem?: number; mensagens: Mensagem[]; visita: number }
  | (Exclude<Rota, { tela: "conversa" }> & { visita: number });

/** A casca do PC: barra lateral, área principal e o anúncio para leitores de tela. */
export function AppPC({ api }: { api: ApiAlice }) {
  const [conversas, setConversas] = useState<Conversa[] | null>(null);
  const [rota, setRota] = useState<Rota | null>(null);
  const [tela, setTela] = useState<Tela | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [celulares, setCelulares] = useState<ResumoCelulares | null>(null);
  const [aprovacoes, setAprovacoes] = useState<ResumoAprovacoes | null>(null);
  const [comFrentes, setComFrentes] = useState(false);
  const [conectores, setConectores] = useState<Conector[] | null>(null);
  const [navegador, setNavegador] = useState<ResumoNavegador | null>(null);
  const [pecaNav, setPecaNav] = useState<PecaNavegador | null>(null);
  /** quantos lembretes atrasados; null: a alice-api não tem lembretes e o link Avisos não aparece */
  const [avisos, setAvisos] = useState<number | null>(null);
  const [comSabe, setComSabe] = useState(false);
  const envio = useRef(false);
  const rotaAtual = useRef<Rota | null>(null);
  const visitas = useRef(0);
  const pedido = useRef(0);

  // O anúncio para leitores de tela sai na hora, como no antigo (e não no próximo quadro do React).
  const anunciar = useCallback((t: string) => flushSync(() => setAnuncio(t)), []);

  const definirRota = useCallback((r: Rota) => {
    rotaAtual.current = r;
    setRota(r);
  }, []);

  const carregarConversas = useCallback(async () => {
    try {
      setConversas(await api.conversas());
    } catch {
      setConversas([]);
    }
  }, [api]);

  const rotear = useCallback(async () => {
    const r = lerRota(location.hash);
    const n = ++pedido.current;
    visitas.current += 1;
    const visita = visitas.current;
    definirRota(r);
    if (r.tela !== "conversa") {
      setTela({ ...r, visita });
      return;
    }
    let mensagens: Mensagem[] = [];
    if (r.id) {
      try {
        mensagens = await api.mensagens(r.id);
      } catch {
        location.hash = "#/";
        return;
      }
      if (n !== pedido.current) return; // outra navegação passou na frente
    }
    setTela({ tela: "conversa", id: r.id, mensagem: r.mensagem, mensagens, visita });
  }, [api, definirRota]);

  // Etapa 5: a barra só ganha Aprovações e Conectores quando a fila está ativa (WhatsApp ligado ou algum pedido).
  const carregarAprovacoes = useCallback(() => {
    api.resumoAprovacoes().then(setAprovacoes, () => {});
    // O estado do navegador no rodapé da barra (só aparece com o navegador instalado neste PC).
    api.navegador().then(setNavegador, () => {});
    api.pecaNavegador().then(setPecaNav, () => setPecaNav(null)); // o ponto do rodapé segue a linha de Conectores
  }, [api]);

  const carregarAvisos = useCallback(() => {
    api.lembretes().then(
      (l) => setAvisos(contarAtrasados(l.lembretes, new Date())),
      () => {},
    );
  }, [api]);
  useQuandoMudar(carregarAvisos);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      carregarAprovacoes();
      carregarAvisos();
    }, 20000);
    return () => clearInterval(t);
  }, [carregarAprovacoes, carregarAvisos]);

  useEffect(() => {
    const aoMudarHash = () => {
      if (!envio.current) {
        rotear();
        return;
      }
      // não troca de tela no meio de uma resposta: volta o endereço para a conversa atual
      const r = rotaAtual.current;
      history.replaceState(null, "", r?.tela === "conversa" ? hashDaConversa(r.id) : "#/");
    };
    window.addEventListener("hashchange", aoMudarHash);
    const primeira = carregarConversas().then(rotear);
    // Depois da primeira tela: só para saber se mostra o link Celulares (sem servidor de passagem, não mostra).
    primeira.then(() => api.celulares()).then(setCelulares, () => {});
    // Idem para Conectores: o link só aparece com um plugin de conector instalado.
    primeira.then(() => api.conectores()).then(setConectores, () => {});
    // E o link Frentes, só quando a alice-api tem frentes (sem elas, a barra fica como a aprovada).
    primeira
      .then(() => api.frentes())
      .then(
        () => setComFrentes(true),
        () => {},
      );
    primeira
      .then(() => api.sabe(SEM_FILTROS, { limite: 1 }))
      .then(
        () => setComSabe(true),
        // Só some do menu quando esta Alice não tem a lista (404); um tropeço não tira o link.
        (e) => setComSabe(e instanceof ErroDaApi && e.status !== 404),
      );
    primeira.then(carregarAprovacoes);
    primeira.then(carregarAvisos);
    return () => window.removeEventListener("hashchange", aoMudarHash);
  }, [api, carregarConversas, rotear, carregarAprovacoes, carregarAvisos]);

  return (
    <ProvedorDeDialogo>
      <ProvedorDeArquivos api={api} anunciar={anunciar}>
        <FotosPedidas api={api} />
        <Lateral
          conversas={conversas}
          rota={rota}
          celulares={celulares}
          aprovacoes={aprovacoes}
          frentes={comFrentes}
          conectores={conectores}
          navegador={navegador}
          pecaNav={pecaNav}
          avisos={avisos}
          sabe={comSabe}
        />
        <main className="principal" id="principal" tabIndex={-1}>
          {tela?.tela !== "atualizacao" && <FaixaAtualizacao />}
          {tela?.tela === "atualizacao" && <TelaAtualizacao key={tela.visita} />}
          {tela?.tela === "cofre" && <TelaCofre key={tela.visita} api={api} anunciar={anunciar} />}
          {tela?.tela === "computador" && (
            <TelaComputador key={tela.visita} api={api} anunciar={anunciar} celulares={celulares} />
          )}
          {tela?.tela === "registros" && <TelaRegistros key={tela.visita} parte={tela.parte} anunciar={anunciar} />}
          {tela?.tela === "ajustes" && <TelaAjustes key={tela.visita} aba={tela.aba} api={api} anunciar={anunciar} />}
          {tela?.tela === "celulares" && (
            <TelaCelulares key={tela.visita} api={api} anunciar={anunciar} aoAtualizar={setCelulares} />
          )}
          {tela?.tela === "parear" && (
            <TelaParear key={tela.visita} api={api} anunciar={anunciar} aoAtualizar={setCelulares} />
          )}
          {tela?.tela === "aprovacoes" && (
            <TelaAprovacoes
              key={tela.visita}
              api={api}
              aba={tela.aba}
              anunciar={anunciar}
              aoMudar={carregarAprovacoes}
            />
          )}
          {tela?.tela === "proposta" && (
            <TelaProposta key={tela.visita} api={api} id={tela.id} anunciar={anunciar} aoMudar={carregarAprovacoes} />
          )}
          {tela?.tela === "pedidoNav" && (
            <TelaPedidoNav key={tela.visita} api={api} id={tela.id} anunciar={anunciar} aoMudar={carregarAprovacoes} />
          )}
          {tela?.tela === "navegador" && (
            <TelaNavegador key={tela.visita} api={api} anunciar={anunciar} aoAtualizar={setNavegador} />
          )}
          {tela?.tela === "entrar" && (
            <TelaEntrar key={tela.visita} api={api} id={tela.id} anunciar={anunciar} aoMudar={carregarAprovacoes} />
          )}
          {tela?.tela === "whatsapp" && (
            <TelaWhatsApp key={tela.visita} api={api} anunciar={anunciar} aoMudar={carregarAprovacoes} />
          )}
          {tela?.tela === "conversasZap" && (
            <TelaConversasZap
              key={tela.visita}
              api={api}
              id={tela.id}
              anunciar={anunciar}
              aoMudar={carregarAprovacoes}
            />
          )}
          {tela?.tela === "trechosZap" && (
            <TelaTrechos
              key={tela.visita}
              api={api}
              conversa={tela.conversa}
              frente={tela.frente}
              anunciar={anunciar}
            />
          )}
          {tela?.tela === "frentes" && <TelaFrentes key={tela.visita} api={api} anunciar={anunciar} />}
          {tela?.tela === "tarefas" && <TelaTarefas key={tela.visita} api={api} anunciar={anunciar} />}
          {tela?.tela === "avisos" && <TelaAvisos key={tela.visita} api={api} anunciar={anunciar} destaque={tela.id} />}
          {tela?.tela === "frente" && <TelaFrente key={tela.visita} api={api} id={tela.id} anunciar={anunciar} />}
          {tela?.tela === "relatorio" && <TelaRelatorio key={tela.visita} api={api} id={tela.id} anunciar={anunciar} />}
          {tela?.tela === "nova-frente" && <TelaSugestao key={tela.visita} api={api} id={null} anunciar={anunciar} />}
          {tela?.tela === "sugestao" && <TelaSugestao key={tela.visita} api={api} id={tela.id} anunciar={anunciar} />}
          {tela?.tela === "finalizar" && <TelaFinalizar key={tela.visita} api={api} id={tela.id} anunciar={anunciar} />}
          {tela?.tela === "sabe" && (
            <TelaSabe
              key={tela.visita}
              api={api}
              anunciar={anunciar}
              filtros={tela.filtros}
              lembranca={tela.lembranca}
              corrigir={tela.corrigir}
              aoCriarConversa={carregarConversas}
            />
          )}
          {tela?.tela === "conectores" && (
            <TelaConectores key={tela.visita} api={api} anunciar={anunciar} aoAtualizar={setConectores} />
          )}
          {tela?.tela === "ligarNav" && <TelaLigarNavegador key={tela.visita} api={api} anunciar={anunciar} />}
          {tela?.tela === "chromeNav" && <TelaFaltaChrome key={tela.visita} api={api} anunciar={anunciar} />}
          {tela?.tela === "atualizacaoNav" && (
            <TelaAtualizacaoNavegador key={tela.visita} api={api} anunciar={anunciar} />
          )}
          {tela?.tela === "conector" && (
            <TelaGoogleAgenda
              key={tela.visita}
              nome={tela.nome}
              api={api}
              anunciar={anunciar}
              aoAtualizar={setConectores}
            />
          )}
          {tela?.tela === "conversa" && (
            <ComSabe.Provider value={comSabe}>
              <TelaConversa
                key={tela.visita}
                api={api}
                id={tela.id}
                mensagem={tela.mensagem}
                mensagens={tela.mensagens}
                conversas={conversas ?? []}
                anunciar={anunciar}
                aoCriar={(id) => definirRota({ tela: "conversa", id })}
                aoEnviar={(e) => {
                  envio.current = e;
                }}
                aoResponder={() => {
                  carregarConversas();
                  conferirFotos();
                }}
              />
            </ComSabe.Provider>
          )}
        </main>
        <div className="so-leitor" role="status" aria-live="polite" id="anuncio">
          {anuncio}
        </div>
      </ProvedorDeArquivos>
    </ProvedorDeDialogo>
  );
}
