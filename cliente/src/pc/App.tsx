import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { ApiAlice, Conector, Conversa, Mensagem, ResumoCelulares } from "../nucleo";
import { ProvedorDeDialogo } from "./dialogo";
import { Lateral } from "./Lateral";
import { hashDaConversa, lerRota, type Rota } from "./rotas";
import { TelaCelulares, TelaParear } from "./TelaCelulares";
import { TelaCofre } from "./TelaCofre";
import { TelaConectores, TelaGoogleAgenda } from "./TelaConectores";
import { TelaConversa } from "./TelaConversa";

type Tela =
  | { tela: "conversa"; id: string | null; mensagens: Mensagem[]; visita: number }
  | { tela: "cofre" | "celulares" | "parear" | "conectores"; visita: number }
  | { tela: "conector"; nome: string; visita: number };

/** A casca do PC: barra lateral, área principal e o anúncio para leitores de tela. */
export function AppPC({ api }: { api: ApiAlice }) {
  const [conversas, setConversas] = useState<Conversa[] | null>(null);
  const [rota, setRota] = useState<Rota | null>(null);
  const [tela, setTela] = useState<Tela | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [celulares, setCelulares] = useState<ResumoCelulares | null>(null);
  const [conectores, setConectores] = useState<Conector[] | null>(null);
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
    if (r.tela === "conector") {
      setTela({ tela: "conector", nome: r.nome, visita });
      return;
    }
    if (r.tela !== "conversa") {
      setTela({ tela: r.tela, visita });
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
    setTela({ tela: "conversa", id: r.id, mensagens, visita });
  }, [api, definirRota]);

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
    carregarConversas()
      .then(rotear)
      // Depois da primeira tela: só para saber se mostra o link Celulares (sem servidor de passagem, não mostra).
      .then(() => {
        api.celulares().then(setCelulares, () => {});
        // Idem para Conectores: o link só aparece com um plugin de conector instalado.
        api.conectores().then(setConectores, () => {});
      });
    return () => window.removeEventListener("hashchange", aoMudarHash);
  }, [api, carregarConversas, rotear]);

  return (
    <ProvedorDeDialogo>
      <Lateral conversas={conversas} rota={rota} celulares={celulares} conectores={conectores} />
      <main className="principal" id="principal" tabIndex={-1}>
        {tela?.tela === "cofre" && <TelaCofre key={tela.visita} api={api} anunciar={anunciar} />}
        {tela?.tela === "celulares" && (
          <TelaCelulares key={tela.visita} api={api} anunciar={anunciar} aoAtualizar={setCelulares} />
        )}
        {tela?.tela === "parear" && (
          <TelaParear key={tela.visita} api={api} anunciar={anunciar} aoAtualizar={setCelulares} />
        )}
        {tela?.tela === "conectores" && (
          <TelaConectores key={tela.visita} api={api} anunciar={anunciar} aoAtualizar={setConectores} />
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
          <TelaConversa
            key={tela.visita}
            api={api}
            id={tela.id}
            mensagens={tela.mensagens}
            conversas={conversas ?? []}
            anunciar={anunciar}
            aoCriar={(id) => definirRota({ tela: "conversa", id })}
            aoEnviar={(e) => {
              envio.current = e;
            }}
            aoResponder={carregarConversas}
          />
        )}
      </main>
      <div className="so-leitor" role="status" aria-live="polite" id="anuncio">
        {anuncio}
      </div>
    </ProvedorDeDialogo>
  );
}
