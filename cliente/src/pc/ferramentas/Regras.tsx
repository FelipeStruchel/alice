/** Conectores › O que a Alice faz sem perguntar: o que ele liberou, o que já vem assim e o que nunca dá para liberar. */
import { useCallback, useEffect, useState } from "react";
import {
  type ApiAlice,
  iconeDaFerramenta,
  MODOS_PADRAO,
  type ModoPadrao,
  type RegraDela,
  type RegrasDela,
  SEMPRE_PERGUNTA,
  sobreARegra,
  voltaAPerguntar,
} from "../../nucleo";
import { Ic } from "../pecas";
import { Abrindo, Cab, Escolha, erroDe, Nota, Pagina, TarjaDesfazer } from "./pecas";

export function TelaRegras({ api, anunciar }: { api: ApiAlice; anunciar: (t: string) => void }) {
  const [d, setD] = useState<RegrasDela | null>(null);
  const [erro, setErro] = useState("");
  const [tirada, setTirada] = useState<RegraDela | null>(null);

  const carregar = useCallback(() => {
    setErro("");
    api.regrasDela().then(setD, (e) => setErro(erroDe(e)));
  }, [api]);
  useEffect(carregar, [carregar]);

  async function fazer(acao: () => Promise<RegrasDela>) {
    try {
      setD(await acao());
      return true;
    } catch (e) {
      anunciar(`Não deu certo: ${erroDe(e)}`);
      carregar();
      return false;
    }
  }
  async function tirar(r: RegraDela) {
    if (await fazer(() => api.tirarRegra(r.id))) {
      setTirada(r);
      anunciar(voltaAPerguntar(r));
    }
  }
  const sumir = useCallback(() => setTirada(null), []);

  return (
    <Pagina
      titulo="O que a Alice faz sem perguntar"
      lide="Ler e procurar, ela faz quando você pede. O que muda alguma coisa espera o seu sim, menos o que está nesta lista."
    >
      {erro && !d && (
        <div className="fe-cab perto" style={{ border: 0 }}>
          <Nota
            tom="bad"
            acoes={
              <button type="button" className="fe-btn sec" onClick={carregar}>
                Tentar de novo
              </button>
            }
          >
            <strong>Não consegui abrir a lista.</strong> Ela continua valendo do jeito que estava.
          </Nota>
        </div>
      )}
      {!d && !erro && <Abrindo />}
      {d && (
        <>
          <Cab titulo="Você liberou" conta={d.regras.length || undefined} />
          {d.regras.length ? (
            <>
              <ul className="fe-lista">
                {d.regras.map((r) => (
                  <li key={r.id} className="fe-regra">
                    <Ic n={iconeDaFerramenta(r.icone)} t={22} />
                    <div className="txt">
                      <span className="t">{r.texto}</span>
                      <span className="s">{sobreARegra(r)}</span>
                    </div>
                    <button
                      type="button"
                      className="fe-tirar"
                      aria-label={`Tirar: ${r.texto}`}
                      onClick={() => tirar(r)}
                    >
                      Tirar
                    </button>
                  </li>
                ))}
              </ul>
              <p className="fe-nota depois">Tirar vale na hora. Da próxima vez, ela volta a perguntar.</p>
            </>
          ) : (
            <div className="fe-vazio">
              <h3>Por enquanto, ela pergunta sempre</h3>
              <p className="fe-p">
                Quando um pedido se repetir, aparece nele a opção “Não perguntar mais”. O que você marcar fica listado
                aqui.
              </p>
            </div>
          )}
          {tirada && (
            <TarjaDesfazer
              texto={voltaAPerguntar(tirada)}
              aoSumir={sumir}
              aoDesfazer={async () => {
                const r = tirada;
                setTirada(null);
                if (await fazer(() => api.voltarRegra(r.id))) anunciar("De volta à lista.");
              }}
            />
          )}
          {d.padroes.length > 0 && (
            <>
              <Cab titulo="Já vem assim" />
              <ul className="fe-lista">
                {d.padroes.map((p) => (
                  <li key={p.chave} className="fe-regra">
                    <Ic n={iconeDaFerramenta(p.icone)} t={22} />
                    <div className="txt">
                      <span className="t">{p.titulo}</span>
                      <span className="s">{p.sobre}</span>
                    </div>
                    <Escolha<ModoPadrao>
                      rotulo={p.titulo}
                      largura={170}
                      valor={p.modo}
                      opcoes={p.opcoes.map((o) => ({ valor: o, texto: MODOS_PADRAO[o] }))}
                      aoMudar={async (m) => {
                        if (await fazer(() => api.mudarPadrao(p.chave, m)))
                          anunciar(`${p.titulo}: ${MODOS_PADRAO[m].toLowerCase()}.`);
                      }}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
          <Cab titulo="Sempre pergunta" />
          <ul className="fe-sempre">
            {SEMPRE_PERGUNTA.map((t) => (
              <li key={t}>
                <Ic n="lock" t={18} e="2" />
                {t}
              </li>
            ))}
          </ul>
          <p className="fe-nota" style={{ marginTop: 10 }}>
            Estas não dá para liberar, nem por engano: a Alice não oferece a opção.
          </p>
          <div style={{ marginTop: 28 }}>
            <Nota tom="info" icone="clock">
              <strong>Nas tarefas agendadas, ela só lê.</strong> Quando não tem ninguém olhando, o que mudaria alguma
              coisa vira um pedido em Aprovações e espera você.
            </Nota>
          </div>
        </>
      )}
    </Pagina>
  );
}
