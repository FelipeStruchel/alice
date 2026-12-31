import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useConversas } from "../comum/useConversas";
import {
  type ApiAlice,
  type Conector,
  contarAtrasados,
  ErroDaApi,
  type Mensagem,
  nomeDaConversa,
  type PecaNavegador,
  type ResumoAprovacoes,
  type ResumoCelulares,
  type ResumoNavegador,
  SEM_FILTROS,
} from "../nucleo";
import { FaixaAtualizacao, TelaAtualizacao } from "./Atualizacao";
import { ProvedorDeArquivos } from "./arquivos/contexto";
import { type Conversas, ProvedorDeConversas } from "./conversas/contexto";
import { lembrarQueAbriu } from "./conversas/Procurar";
import { ProvedorDeDialogo } from "./dialogo";
import { TelaFaltaChrome } from "./FaltaChrome";
import { TelaAdicionar, TelaDeFora } from "./ferramentas/DeFora";
import { TelaHistorico } from "./ferramentas/Historico";
import { TelaRegras } from "./ferramentas/Regras";
import { TelaFinalizar } from "./frentes/TelaFinalizar";
import { TelaFrente } from "./frentes/TelaFrente";
import { TelaFrentes } from "./frentes/TelaFrentes";
import { TelaRelatorio } from "./frentes/TelaRelatorio";
import { TelaSugestao } from "./frentes/TelaSugestao";
import { TelaTarefas } from "./frentes/TelaTarefas";
import { TelaCofre } from "./guardados/TelaCofre";
import { TelaDados } from "./guardados/TelaDados";
import { TelaItem } from "./guardados/TelaItem";
import { TelaNota } from "./guardados/TelaNota";
import { Lateral } from "./Lateral";
import { useQuandoMudar } from "./lembretes/comum";
import { TelaAvisos } from "./lembretes/TelaAvisos";
import { EVENTO_MEXER } from "./mexer/pecas";
import { TelaMexer } from "./mexer/TelaMexer";
import { TelaAtualizacaoNavegador, TelaLigarNavegador } from "./NavegadorPeca";
import { hashDaConversa, lerRota, type Rota } from "./rotas";
import { TelaSabe } from "./sabe/TelaSabe";
import { TelaAjustes } from "./TelaAjustes";
import { TelaAprovacoes, TelaProposta } from "./TelaAprovacoes";
import { TelaCelulares, TelaParear } from "./TelaCelulares";
import { TelaComputador } from "./TelaComputador";
import { TelaConectores, TelaGoogleAgenda } from "./TelaConectores";
import { ComSabe, TelaConversa } from "./TelaConversa";
import { TelaEntrar, TelaNavegador, TelaPedidoNav } from "./TelaNavegador";
import { TelaRegistros } from "./TelaRegistros";
import { TelaTrechos } from "./TelaTrechos";
import { TelaConversasZap, TelaWhatsApp } from "./TelaWhatsApp";
import { conferirFotos, FotosPedidas } from "./visual/FotosPedidas";

type Tela =
  | { tela: "conversa"; id: string | null; mensagem?: number; achar?: string; mensagens: Mensagem[]; visita: number }
  | (Exclude<Rota, { tela: "conversa" }> & { visita: number });

/** A casca do PC: barra lateral, área principal e o anúncio para leitores de tela. */
export function AppPC({ api }: { api: ApiAlice }) {
  const [rota, setRota] = useState<Rota | null>(null);
  const conversas = useConversas(api, rota?.tela === "conversa" ? rota.id : null);
  const { recarregar: carregarConversas } = conversas;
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
  /** a conversa em que ela está respondendo agora */
  const [respondendo, setRespondendo] = useState<string | null>(null);
  const dasConversas = useRef<Conversas | null>(null);
  const rotaAtual = useRef<Rota | null>(null);
  const visitas = useRef(0);
  const pedido = useRef(0);

  // O anúncio para leitores de tela sai na hora, como no antigo (e não no próximo quadro do React).
  const anunciar = useCallback((t: string) => flushSync(() => setAnuncio(t)), []);

  const definirRota = useCallback((r: Rota) => {
    rotaAtual.current = r;
    setRota(r);
  }, []);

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
    if (r.id) lembrarQueAbriu(r.id);
    setTela({ tela: "conversa", id: r.id, mensagem: r.mensagem, achar: r.achar, mensagens, visita });
  }, [api, definirRota]);

  const irPara = useCallback(
    (hash: string) => {
      if (location.hash === hash)
        rotear(); // o mesmo trecho de novo: o endereço não muda
      else location.hash = hash;
    },
    [rotear],
  );

  // Etapa 5: a barra só ganha Aprovações e Conectores quando a fila está ativa (WhatsApp ligado ou algum pedido).
  const carregarAprovacoes = useCallback(() => {
    api.resumoAprovacoes().then(setAprovacoes, () => {});
    // O estado do navegador no rodapé da barra (só aparece com o navegador instalado neste PC).
    api.navegador().then(setNavegador, () => {});
    api.pecaNavegador().then(setPecaNav, () => setPecaNav(null)); // o ponto do rodapé segue a linha de Conectores
  }, [api]);

  const carregarAvisos = useCallback(() => {
    // o que venceu no cofre também espera por ele em Avisos
    Promise.all([api.lembretes(), api.avisosDoCofre().catch(() => [])]).then(
      ([l, c]) => setAvisos(contarAtrasados(l.lembretes, new Date()) + c.filter((i) => i.situacao === "venceu").length),
      () => {},
    );
  }, [api]);
  useQuandoMudar(carregarAvisos);

  // ligou ou desligou o PC inteiro: a barra muda na hora
  useEffect(() => {
    window.addEventListener(EVENTO_MEXER, carregarAprovacoes);
    return () => window.removeEventListener(EVENTO_MEXER, carregarAprovacoes);
  }, [carregarAprovacoes]);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      carregarAprovacoes();
      carregarAvisos();
      carregarConversas(); // um nome ou uma fixada que mudou no celular, e o dia que virou
    }, 20000);
    return () => clearInterval(t);
  }, [carregarAprovacoes, carregarAvisos, carregarConversas]);

  useEffect(() => {
    const aoMudarHash = () => {
      if (!envio.current) {
        rotear();
        return;
      }
      // não troca de tela no meio de uma resposta: volta o endereço para a conversa atual, e a outra espera
      const r = rotaAtual.current;
      const { hash } = location;
      const nova = lerRota(hash);
      const c = nova.tela === "conversa" && dasConversas.current?.lista?.find((x) => x.id === nova.id);
      if (c) dasConversas.current?.abrir(hash, nomeDaConversa(c));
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
        <ProvedorDeConversas
          api={api}
          respondendo={respondendo}
          anunciar={anunciar}
          irPara={irPara}
          lista={conversas}
          controle={dasConversas}
        >
          <Lateral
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
            {tela?.tela === "cofre" && (
              <TelaCofre
                key={tela.novo ? tela.visita : "cofre"}
                api={api}
                anunciar={anunciar}
                pasta={tela.pasta}
                novo={tela.novo}
              />
            )}
            {tela?.tela === "dados" && (
              <TelaDados key={tela.visita} api={api} anunciar={anunciar} procurar={tela.procurar} />
            )}
            {tela?.tela === "nota" && <TelaNota key={tela.visita} api={api} anunciar={anunciar} id={tela.id} />}
            {tela?.tela === "item" && (
              <TelaItem key={tela.visita} api={api} anunciar={anunciar} id={tela.id} trocar={tela.trocar} />
            )}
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
              <TelaPedidoNav
                key={tela.visita}
                api={api}
                id={tela.id}
                anunciar={anunciar}
                aoMudar={carregarAprovacoes}
              />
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
            {tela?.tela === "avisos" && (
              <TelaAvisos key={tela.visita} api={api} anunciar={anunciar} destaque={tela.id} />
            )}
            {tela?.tela === "frente" && <TelaFrente key={tela.visita} api={api} id={tela.id} anunciar={anunciar} />}
            {tela?.tela === "relatorio" && (
              <TelaRelatorio key={tela.visita} api={api} id={tela.id} anunciar={anunciar} />
            )}
            {tela?.tela === "nova-frente" && <TelaSugestao key={tela.visita} api={api} id={null} anunciar={anunciar} />}
            {tela?.tela === "sugestao" && <TelaSugestao key={tela.visita} api={api} id={tela.id} anunciar={anunciar} />}
            {tela?.tela === "finalizar" && (
              <TelaFinalizar key={tela.visita} api={api} id={tela.id} anunciar={anunciar} />
            )}
            {tela?.tela === "sabe" && (
              <TelaSabe
                key={tela.visita}
                api={api}
                anunciar={anunciar}
                filtros={tela.filtros}
                lembranca={tela.lembranca}
                corrigir={tela.corrigir}
                procurar={tela.procurar}
                aoCriarConversa={carregarConversas}
              />
            )}
            {tela?.tela === "conectores" && (
              <TelaConectores key={tela.visita} api={api} anunciar={anunciar} aoAtualizar={setConectores} />
            )}
            {tela?.tela === "regrasDela" && <TelaRegras key={tela.visita} api={api} anunciar={anunciar} />}
            {tela?.tela === "historicoDela" && (
              <TelaHistorico
                key={tela.visita}
                api={api}
                anunciar={anunciar}
                conector={tela.conector}
                filtro={tela.filtro}
              />
            )}
            {tela?.tela === "mexer" && <TelaMexer key={tela.visita} api={api} anunciar={anunciar} />}
            {tela?.tela === "adicionarConector" && <TelaAdicionar key={tela.visita} api={api} anunciar={anunciar} />}
            {tela?.tela === "conectorDeFora" && (
              <TelaDeFora key={tela.visita} api={api} anunciar={anunciar} id={tela.id} />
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
                  achar={tela.achar}
                  conversas={conversas.lista}
                  anunciar={anunciar}
                  aoCriar={(id) => definirRota({ tela: "conversa", id })}
                  aoEnviar={(e) => {
                    envio.current = e !== null;
                    setRespondendo(e);
                  }}
                  aoResponder={() => {
                    carregarConversas();
                    conferirFotos();
                  }}
                />
              </ComSabe.Provider>
            )}
          </main>
        </ProvedorDeConversas>
        <div className="so-leitor" role="status" aria-live="polite" id="anuncio">
          {anuncio}
        </div>
      </ProvedorDeArquivos>
    </ProvedorDeDialogo>
  );
}
