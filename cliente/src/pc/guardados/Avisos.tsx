/** Em Avisos, o que está para vencer no cofre: trocar agora ou mudar a data. */
import { useEffect, useState } from "react";
import { type ApiAlice, ate, avisoDoCofre, type ItemAberto, type ItemCofre } from "../../nucleo";
import { avisarQueMudou } from "../lembretes/comum";
import { MudarValidade, TrocarSegredo } from "./Guardar";
import { useEstiloGuardados } from "./pecas";

export function AvisosDoCofre({ api, anunciar }: { api: ApiAlice; anunciar: (t: string) => void }) {
  useEstiloGuardados();
  const [itens, setItens] = useState<ItemCofre[]>([]);
  const [aberta, setAberta] = useState<{ o: "trocar" | "data"; i: ItemCofre } | null>(null);
  const carregar = () => api.avisosDoCofre().then(setItens, () => {});
  // biome-ignore lint/correctness/useExhaustiveDependencies: carrega uma vez ao abrir a tela
  useEffect(() => {
    carregar();
  }, []);
  const pronto = (texto: string) => (i: ItemAberto) => {
    setAberta(null);
    anunciar(`${i.nome}: ${texto}`);
    carregar();
    avisarQueMudou();
  };
  if (!itens.length) return null;
  return (
    <section className="av-grupo">
      <header>
        <h2>Do cofre</h2>
        <span>{itens.length}</span>
      </header>
      <ul className="gd-vencendo">
        {itens.map((i) => {
          const a = avisoDoCofre(i);
          const venceu = i.situacao === "venceu";
          return (
            <li key={i.id}>
              <span className="quando">{i.vence_em && ate(i.vence_em)}</span>
              <div>
                <a className="t" href={`#/cofre/${encodeURIComponent(i.id)}`}>
                  {a.titulo}
                </a>
                <p className="fe-nota">{a.texto}</p>
                <div className="fe-acoes">
                  {a.troca && (
                    <button
                      type="button"
                      className={`fe-btn${venceu ? "" : " sec"}`}
                      onClick={() => setAberta({ o: "trocar", i })}
                    >
                      {i.tipo === "login" ? "Trocar a senha" : "Trocar a chave"}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`fe-btn ${a.troca ? "liso" : "sec"}`}
                    onClick={() => setAberta({ o: "data", i })}
                  >
                    Mudar a data
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {aberta?.o === "trocar" && (
        <TrocarSegredo api={api} item={aberta.i} aoFechar={() => setAberta(null)} aoTrocar={pronto("trocada.")} />
      )}
      {aberta?.o === "data" && (
        <MudarValidade api={api} item={aberta.i} aoFechar={() => setAberta(null)} aoMudar={pronto("data mudada.")} />
      )}
    </section>
  );
}
