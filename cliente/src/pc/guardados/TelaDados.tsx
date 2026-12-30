/** Dados e notas: o que a Alice consulta e repete igual, a segunda aba de "O que a Alice sabe". */
import { useEffect, useRef, useState } from "react";
import {
  type ApiAlice,
  type Dado,
  type DadosENotas,
  NOME_SABE,
  nomeDaSugestao,
  quandoMudou,
  resumoDaSugestao,
  type SugestaoGuardar,
} from "../../nucleo";
import { useConfirmar } from "../dialogo";
import { Abrindo, Cab, Nota } from "../ferramentas/pecas";
import { Ic } from "../pecas";
import { useEstiloComputador } from "../TelaComputador";
import { JanelaDado, JanelaNota, ProtegerDado } from "./JanelasDados";
import { copiarAberto, DeOnde, Marca, Tarja, TresPontos, useEstiloGuardados } from "./pecas";

export function AbasSabe({ qual }: { qual: "lembrancas" | "dados" }) {
  useEstiloGuardados();
  return (
    <nav className="gd-abas-sabe" aria-label={NOME_SABE}>
      <a href="#/sabe" aria-current={qual === "lembrancas" ? "page" : undefined}>
        Lembranças
      </a>
      <a href="#/dados" aria-current={qual === "dados" ? "page" : undefined}>
        Dados e notas
      </a>
    </nav>
  );
}

type Aberta =
  | { o: "novo" }
  | { o: "nota" }
  | { o: "grupo"; sobre: string }
  | { o: "proteger"; dado: Dado }
  | { o: "sugestao"; s: SugestaoGuardar };

export function TelaDados({
  api,
  anunciar,
  procurar = "",
}: {
  api: ApiAlice;
  anunciar: (t: string) => void;
  procurar?: string;
}) {
  useEstiloGuardados();
  useEstiloComputador(); // a chave de ligar e desligar
  const confirmar = useConfirmar();
  const [d, setD] = useState<DadosENotas | null>(null);
  const [erro, setErro] = useState(false);
  const [ruim, setRuim] = useState<string | null>(null);
  const [busca, setBusca] = useState(procurar);
  const [aberta, setAberta] = useState<Aberta | null>(null);
  const [tarja, setTarja] = useState<{ texto: string; botao?: string; clicar?: () => void } | null>(null);
  const pedido = useRef(0);

  async function carregar(q = busca) {
    pedido.current += 1;
    const n = pedido.current;
    try {
      const r = await api.dados(q.trim());
      if (n !== pedido.current) return;
      setD(r);
      setErro(false);
    } catch {
      if (n === pedido.current) setErro(true);
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: a busca é que manda carregar de novo
  useEffect(() => {
    const t = setTimeout(() => carregar(busca), d ? 200 : 0);
    return () => clearTimeout(t);
  }, [busca]);

  const fazer = async (f: () => Promise<unknown>) => {
    setRuim(null);
    try {
      await f();
      await carregar();
    } catch (e) {
      setRuim((e as Error).message);
    }
  };
  const abrir = (hash: string) => () => {
    location.hash = hash;
  };
  const ver = (id: string) => `#/cofre/${encodeURIComponent(id)}`;

  async function apagar(dado: Dado) {
    const sim = await confirmar({
      titulo: `Apagar ${dado.sobre}, ${dado.nome}?`,
      texto: "A Alice deixa de ter o valor exato. O que você contou na conversa continua como lembrança.",
      rotuloSim: "Apagar",
      rotuloNao: "Cancelar",
    });
    if (sim) await fazer(() => api.apagarDado(dado.id));
  }
  const dispensar = (s: SugestaoGuardar) =>
    fazer(async () => {
      await api.dispensarSugestao(s.id);
      setTarja({
        texto: `Dispensei ${nomeDaSugestao(s)}.`,
        botao: "Desfazer",
        clicar: () => {
          setTarja(null);
          fazer(() => api.voltarSugestao(s.id));
        },
      });
    });
  const guardarSugestao = (s: SugestaoGuardar, n?: { nome: string; texto: string }) =>
    fazer(async () => {
      const r = await api.guardarSugestao(s.id, n);
      setTarja({
        texto: `${n?.nome ?? nomeDaSugestao(s)} está em Dados e notas.`,
        ...(r.tipo === "nota" && { botao: "Abrir", clicar: abrir(`#/dados/notas/${encodeURIComponent(r.id)}`) }),
      });
    });

  const botoes = (
    <>
      <button type="button" className="fe-btn" onClick={() => setAberta({ o: "novo" })}>
        <Ic n="plus" t={18} e="2" />
        Novo dado
      </button>
      <button type="button" className="fe-btn sec" onClick={() => setAberta({ o: "nota" })}>
        <Ic n="plus" t={18} e="2" />
        Nova nota
      </button>
    </>
  );
  const nada = d && !d.grupos.length && !d.notas.length;
  return (
    <div className="pagina fe">
      <div className="fe-miolo">
        <h1>{NOME_SABE}</h1>
        <AbasSabe qual="dados" />
        <p className="fe-lide gd-lide">
          O que precisa ser exato: placa, medida, número. A Alice consulta aqui e repete igual, em vez de confiar na
          lembrança.
        </p>
        {d && !(d.vazio && !d.sugestoes.length) && (
          <div className="gd-topo gd-perto-22">
            <span className="fe-busca">
              <Ic n="search" t={18} e="2" />
              <input
                type="search"
                aria-label="Procurar nos dados e nas notas"
                placeholder="Procurar nos dados e nas notas"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </span>
            {botoes}
          </div>
        )}
        {ruim && (
          <div className="gd-topo">
            <Nota tom="bad">{ruim}</Nota>
          </div>
        )}
        {!d && erro && (
          <div className="gd-topo">
            <Nota
              tom="bad"
              acoes={
                <button type="button" className="fe-btn sec" onClick={() => carregar()}>
                  Tentar de novo
                </button>
              }
            >
              <strong>Não consegui abrir os dados.</strong> Eles continuam guardados neste computador.
            </Nota>
          </div>
        )}
        {!d && !erro && <Abrindo />}
        {d && !busca.trim() && d.sugestoes.length > 0 && (
          <section>
            <Cab titulo="A Alice sugere guardar" conta={d.sugestoes.length} />
            <p className="fe-p gd-explica">
              São valores exatos que apareceram nas suas conversas. De lembrança, ela pode errar um número. Guardados
              aqui, ela repete igual.
            </p>
            <ul className="fe-lista gd-sugestoes">
              {d.sugestoes.map((s) => (
                <li key={s.id}>
                  <Marca tipo={s.tipo} />
                  <div className="txt">
                    <button type="button" className="nome" onClick={() => setAberta({ o: "sugestao", s })}>
                      {nomeDaSugestao(s)}
                    </button>
                    <span className="v">{resumoDaSugestao(s)}</span>
                    <span className="s">
                      <DeOnde de={{ ...s.de, em: s.de.em ?? s.em }} longo />
                    </span>
                  </div>
                  <div className="fe-acoes">
                    <button type="button" className="fe-btn sec" onClick={() => guardarSugestao(s)}>
                      Guardar
                    </button>
                    <button type="button" className="fe-btn liso" onClick={() => dispensar(s)}>
                      Dispensar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {nada &&
          (busca.trim() ? (
            <div className="fe-vazio gd-longe">
              <h3>Nada com "{busca.trim()}"</h3>
              <p className="fe-nota">A busca olha os nomes, os valores abertos e o texto das notas.</p>
              <a className="fe-btn sec" href={`#/sabe?procurar=${encodeURIComponent(busca.trim())}`}>
                Procurar nas lembranças
              </a>
            </div>
          ) : (
            <div className="fe-vazio gd-longe">
              <h3>Nada guardado ainda</h3>
              <p className="fe-nota">Conte na conversa, como "a placa do carro é ABC1D23", ou escreva aqui.</p>
              <div className="fe-acoes">{botoes}</div>
            </div>
          ))}
        {d?.grupos.map((g) => (
          <section key={g.sobre}>
            <div className="gd-cab">
              <h2>{g.sobre}</h2>
              <span>{g.itens.length}</span>
              {g.itens.some((i) => !i.cofre_id) && (
                <button
                  type="button"
                  className="fe-link quinze"
                  aria-label={`Editar ${g.sobre}`}
                  onClick={() => setAberta({ o: "grupo", sobre: g.sobre })}
                >
                  Editar
                </button>
              )}
            </div>
            <ul className="fe-lista gd-dados">
              {g.itens.map((i) => (
                <li key={i.id}>
                  <span className="n">{i.nome}</span>
                  {i.cofre_id ? (
                    <>
                      <span className="v fechado">
                        <Ic n="lock" t={16} e="2" />
                        Protegido, no cofre
                      </span>
                      <span className="de" />
                      <a className="fe-link" href={ver(i.cofre_id)}>
                        Abrir no cofre
                      </a>
                    </>
                  ) : (
                    <>
                      <span className="v">
                        <strong>{i.valor}</strong>
                      </span>
                      <span className="de">
                        <DeOnde de={i.de} />
                      </span>
                      <span className="acoes">
                        <button
                          type="button"
                          className="fe-link"
                          aria-label={`Copiar ${i.nome}`}
                          onClick={() => copiarAberto(i.valor, anunciar, i.nome)}
                        >
                          Copiar
                        </button>
                        <TresPontos rotulo={i.nome}>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => setAberta({ o: "grupo", sobre: g.sobre })}
                          >
                            <Ic n="pen" t={18} />
                            Mudar
                          </button>
                          <button type="button" role="menuitem" onClick={() => setAberta({ o: "proteger", dado: i })}>
                            <Ic n="lock" t={18} />
                            Proteger no cofre
                          </button>
                          <button type="button" role="menuitem" className="perigo" onClick={() => apagar(i)}>
                            <Ic n="trash" t={18} />
                            Apagar
                          </button>
                        </TresPontos>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {!!d?.notas.length && (
          <section>
            <Cab titulo="Notas" conta={d.notas.length} />
            <ul className="fe-lista gd-notas">
              {d.notas.map((n) => (
                <li key={n.id}>
                  <a href={`#/dados/notas/${encodeURIComponent(n.id)}`}>
                    <Marca tipo="nota" />
                    <span className="txt">
                      <span className="t">{n.nome}</span>
                      <span className="s">{n.resumo}</span>
                    </span>
                    <span className="em">{quandoMudou(n.mudada_em)}</span>
                    <Ic n="chev" t={18} e="2" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        {d && !busca.trim() && (
          <label className="gd-ligar">
            <span>
              Sugerir o que vale guardar
              <small>Desligado, ela para de sugerir. O que já está guardado não muda.</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-checked={d.sugerir}
              className="aj-chave"
              checked={d.sugerir}
              onChange={(e) => fazer(() => api.ligarSugestoes(e.target.checked))}
            />
          </label>
        )}
        {tarja && (
          <Tarja texto={tarja.texto} botao={tarja.botao} aoClicar={tarja.clicar} aoSumir={() => setTarja(null)} />
        )}
      </div>
      {aberta?.o === "novo" && (
        <JanelaDado
          api={api}
          aoFechar={() => setAberta(null)}
          aoGuardar={({ sobre, item }) => {
            setAberta(null);
            setTarja(
              item
                ? { texto: `${sobre} está no cofre.`, botao: "Ver", clicar: abrir(ver(item)) }
                : { texto: `${sobre} está em Dados e notas.` },
            );
            carregar();
          }}
        />
      )}
      {aberta?.o === "grupo" && (
        <JanelaDado
          api={api}
          grupo={d?.grupos.find((g) => g.sobre === aberta.sobre)}
          aoFechar={() => setAberta(null)}
          aoGuardar={() => {
            setAberta(null);
            carregar();
          }}
        />
      )}
      {aberta?.o === "nota" && (
        <JanelaNota
          titulo="Nova nota"
          aoFechar={() => setAberta(null)}
          aoGuardar={async (n) => {
            const r = await api.guardarNota(n);
            setAberta(null);
            setTarja(
              r.item
                ? { texto: `${n.nome} está no cofre.`, botao: "Ver", clicar: abrir(ver(r.item)) }
                : {
                    texto: `${n.nome} está em Dados e notas.`,
                    botao: "Abrir",
                    clicar: abrir(`#/dados/notas/${encodeURIComponent(r.id ?? "")}`),
                  },
            );
            carregar();
          }}
        />
      )}
      {aberta?.o === "proteger" && (
        <ProtegerDado
          api={api}
          dado={aberta.dado}
          aoFechar={() => setAberta(null)}
          aoProteger={(r) => {
            setAberta(null);
            setTarja({ texto: `${aberta.dado.nome} está no cofre.`, botao: "Ver", clicar: abrir(ver(r?.item ?? "")) });
            carregar();
          }}
        />
      )}
      {aberta?.o === "sugestao" && (
        <JanelaNota
          titulo="Antes de guardar"
          sim={aberta.s.tipo === "nota" ? "Guardar a nota" : "Guardar"}
          nome={nomeDaSugestao(aberta.s)}
          texto={aberta.s.linhas.map(([n, v]) => (n ? `${n}: ${v}` : v)).join("\n")}
          semQuem
          aoFechar={() => setAberta(null)}
          aoGuardar={async (n) => {
            const { s } = aberta;
            setAberta(null);
            await guardarSugestao(s, s.tipo === "nota" ? n : undefined);
          }}
        />
      )}
    </div>
  );
}
