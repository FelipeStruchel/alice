/** Avisos (#/avisos): o que ele pediu para lembrar. Na hora a Alice só avisa. Quadros 5 a 9 do canvas "Alice:
 * lembretes e Avisos". Feito, Adiar e Apagar agem na hora e deixam um Desfazer por 10 segundos. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLeitura } from "../../comum/useLeitura";
import {
  type AcaoLembrete,
  type ApiAlice,
  adiado,
  agruparLembretes,
  DESFAZER_MS,
  diaDaLinha,
  emDia,
  eraPara,
  type Frente,
  falhaAoDesfazer,
  fraseDeAdiado,
  fraseDeApagado,
  fraseDeFeito,
  horaCurta,
  type Lembrete,
  type LembreteFeito,
  type ListaLembretes,
  opcoesDeAdiar,
  quandoCurto,
  quandoNaFrase,
} from "../../nucleo";
import { Ic } from "../pecas";
import {
  Alerta,
  avisarQueMudou,
  CampoTexto,
  FrenteOuSem,
  SeletorFrente,
  useEstiloLembretes,
  useFrentes,
  useQuandoMudar,
} from "./comum";

type Props = { api: ApiAlice; anunciar: (t: string) => void; destaque?: string | null };

/** A lista confere sozinha: o que venceu passa para Atrasados e o que ele fez no celular some daqui. */
const CONFERIR_MS = 20_000;
const ACESA_MS = 5_000;

/** Sem `acao`, só diz o que houve. */
type Barra = { texto: string; acao: string | null; lembrete: string };

const useAgora = () => {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), CONFERIR_MS);
    return () => clearInterval(t);
  }, []);
  return [agora, setAgora] as const;
};

export function TelaAvisos({ api, anunciar, destaque }: Props) {
  useEstiloLembretes();
  const frentes = useFrentes(api);
  const [agora, setAgora] = useAgora();
  const [dados, setDados] = useState<ListaLembretes | null>(null);
  const [naoAbriu, setNaoAbriu] = useState(false);
  /** feitos agora há pouco: a linha fica riscada, no lugar, até a barra sumir */
  const [riscados, setRiscados] = useState<Record<string, { l: Lembrete; acao: string }>>({});
  const [erros, setErros] = useState<Record<string, string>>({});
  const [acesa, setAcesa] = useState<string | null>(destaque ?? null);
  const [barra, setBarra] = useState<Barra | null>(null);
  const [feitosAbertos, setFeitosAbertos] = useState(false);
  const relogios = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const carregar = useCallback(async () => {
    try {
      setDados(await api.lembretes());
      setAgora(new Date());
      setNaoAbriu(false);
    } catch {
      setNaoAbriu(true);
    }
  }, [api, setAgora]);

  useEffect(() => {
    carregar();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") carregar();
    }, CONFERIR_MS);
    const rs = relogios.current;
    return () => {
      clearInterval(t);
      for (const r of rs.values()) clearTimeout(r);
    };
  }, [carregar]);
  useQuandoMudar(carregar);

  // A linha nova, ou a do aviso em que ele clicou, chega acesa e à vista.
  useEffect(() => {
    if (!acesa || !dados) return;
    document.getElementById(`av-${acesa}`)?.scrollIntoView?.({ block: "center" });
    const t = setTimeout(() => setAcesa(null), ACESA_MS);
    return () => clearTimeout(t);
  }, [acesa, dados]);

  /** Uma coisa de cada vez na barra; a riscada sai do lugar junto com ela. */
  function mostrarBarra(b: Barra) {
    setBarra(b);
    anunciar(b.texto);
    clearTimeout(relogios.current.get("barra"));
    relogios.current.set(
      "barra",
      setTimeout(() => setBarra((x) => (x === b ? null : x)), DESFAZER_MS),
    );
  }
  const tirarRisco = (id: string) => setRiscados(({ [id]: _, ...resto }) => resto);

  async function agir(
    l: Lembrete,
    falha: string,
    fazer: () => Promise<AcaoLembrete>,
    texto: (r: AcaoLembrete) => string,
  ) {
    try {
      const r = await fazer();
      setErros(({ [l.id]: _, ...resto }) => resto);
      if (r.acao) mostrarBarra({ texto: texto(r), acao: r.acao, lembrete: l.id });
      avisarQueMudou();
      return r;
    } catch {
      setErros((x) => ({ ...x, [l.id]: falha }));
      anunciar(falha);
      return null;
    }
  }

  async function feito(l: Lembrete) {
    const r = await agir(
      l,
      "Não consegui marcar como feito agora. Tente de novo.",
      () => api.lembreteFeito(l.id, { ocorrencia: l.ocorrencia }),
      (x) => fraseDeFeito(l.titulo, x.proximo, new Date()),
    );
    const acao = r?.acao;
    if (!acao) return;
    setRiscados((x) => ({ ...x, [l.id]: { l, acao } }));
    relogios.current.set(
      l.id,
      setTimeout(() => tirarRisco(l.id), DESFAZER_MS),
    );
  }

  const adiar = (l: Lembrete, para: Parameters<ApiAlice["adiarLembrete"]>[1]) =>
    agir(
      l,
      "Não consegui adiar agora. Tente de novo.",
      () => api.adiarLembrete(l.id, { ...para, ocorrencia: l.ocorrencia }),
      (r) => fraseDeAdiado(r.lembrete.em, new Date()),
    );

  const apagar = (l: Lembrete) =>
    agir(
      l,
      "Não consegui apagar agora. Tente de novo.",
      () => api.apagarLembrete(l.id),
      () => fraseDeApagado(l),
    );

  async function desfazer(acao: string, lembrete: string) {
    try {
      await api.desfazerLembrete(acao);
      setBarra((b) => (b?.acao === acao ? null : b));
      clearTimeout(relogios.current.get(lembrete));
      tirarRisco(lembrete);
      anunciar("Desfeito.");
      avisarQueMudou();
    } catch (e) {
      mostrarBarra({ ...falhaAoDesfazer(e, acao), lembrete });
    }
  }

  const cabeca = (
    <>
      <h1>Avisos</h1>
      <p className="av-lide">
        O que você pediu para lembrar. Na hora, eu só te aviso: nada roda e nada sai em seu nome.
      </p>
    </>
  );

  if (!dados)
    return (
      <div className="pagina">
        <div className="av-miolo">
          {cabeca}
          {naoAbriu && (
            <div className="av-erro">
              <p role="alert">
                <Ic n="alert" t={20} e="2" />
                <span>
                  <strong>Não consegui abrir os seus lembretes.</strong> Eles continuam guardados e avisam na hora
                  marcada.
                </span>
              </p>
              <button className="lb-btn" type="button" onClick={carregar}>
                Tentar de novo
              </button>
            </div>
          )}
        </div>
      </div>
    );

  // A riscada segura o lugar dela: a vez seguinte de um que se repete só aparece quando ela sai.
  const naTela = [...dados.lembretes.filter((l) => !riscados[l.id]), ...Object.values(riscados).map((r) => r.l)];
  const acoesRiscadas = new Set(Object.values(riscados).map((r) => r.acao));
  const feitos = dados.feitos.filter((f) => !acoesRiscadas.has(f.acao));
  const grupos = agruparLembretes(naTela, agora);
  const proximo = grupos.length && !Object.keys(riscados).length ? emDia(naTela, agora) : null;

  return (
    <div className="pagina">
      <div className="av-miolo">
        {cabeca}
        <Criar
          api={api}
          frentes={frentes}
          aoCriar={(l) => {
            setAcesa(l.id);
            anunciar(`Lembrete criado para ${quandoNaFrase(l.em, new Date())}.`);
            avisarQueMudou();
          }}
        />
        {!grupos.length && !feitos.length && (
          <section className="av-vazio">
            <h2>Nenhum lembrete ainda</h2>
            <p>Crie aqui em cima ou peça numa conversa, do jeito que você falaria:</p>
            <ul>
              <li>“me lembra amanhã às 9 de pagar o boleto”</li>
              <li>“toda segunda às 7 me lembra do lixo”</li>
              <li>“daqui a 2 horas me lembra de tirar o bolo do forno”</li>
            </ul>
          </section>
        )}
        {(proximo || (!grupos.length && feitos.length > 0)) && (
          <section className="av-em-dia">
            <Ic n="check" t={22} e="2.2" />
            <div>
              <h2>Hoje está em dia</h2>
              {proximo && <p>{`O próximo aviso é ${quandoNaFrase(proximo.em, agora)}.`}</p>}
            </div>
          </section>
        )}
        {grupos.map((g) => (
          <section key={g.nome} className={g.nome === "Atrasados" ? "av-grupo atraso" : "av-grupo"}>
            <header>
              <h2>{g.nome}</h2>
              <span>{g.itens.length}</span>
            </header>
            <ul className="av-lista">
              {g.itens.map((l) => (
                <Item
                  key={l.id}
                  l={l}
                  api={api}
                  frentes={frentes}
                  agora={agora}
                  comDia={g.nome !== "Hoje" && g.nome !== "Amanhã"}
                  riscado={!!riscados[l.id]}
                  acesa={acesa === l.id}
                  erro={erros[l.id]}
                  aoFeito={() => (riscados[l.id] ? desfazer(riscados[l.id].acao, l.id) : feito(l))}
                  aoAdiar={(p) => adiar(l, p)}
                  aoApagar={() => apagar(l)}
                  aoSalvar={(m) =>
                    agir(
                      l,
                      "Não consegui salvar agora. Tente de novo.",
                      () => api.editarLembrete(l.id, m),
                      () => "Lembrete salvo.",
                    )
                  }
                />
              ))}
            </ul>
          </section>
        ))}
        {feitos.length > 0 && (
          <>
            <button
              className="av-abrir-feitos"
              type="button"
              aria-expanded={feitosAbertos}
              onClick={() => setFeitosAbertos(!feitosAbertos)}
            >
              <Ic n="down" t={18} e="2" />
              {`Feitos hoje · ${feitos.length}`}
            </button>
            {feitosAbertos && (
              <ul className="av-lista av-feitos">
                {feitos.map((f) => (
                  <Feito key={f.acao} f={f} aoDesfazer={() => desfazer(f.acao, f.id)} />
                ))}
              </ul>
            )}
          </>
        )}
        <p className="av-pe">
          {"Quer que a Alice faça algo na hora marcada, e não só avise? Isso fica em "}
          <a className="lb-link menor" href="#/tarefas">
            Tarefas agendadas
          </a>
          .
        </p>
      </div>
      {barra && (
        <div className="av-barra" role="status">
          <span>{barra.texto}</span>
          {barra.acao && (
            <button type="button" onClick={() => barra.acao && desfazer(barra.acao, barra.lembrete)}>
              Desfazer
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Criar({ api, frentes, aoCriar }: { api: ApiAlice; frentes: Frente[]; aoCriar: (l: Lembrete) => void }) {
  const [titulo, setTitulo] = useState("");
  const [quando, setQuando] = useState("");
  const [frente, setFrente] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [indo, setIndo] = useState(false);
  const leitura = useLeitura(api, quando);
  return (
    <form
      className="av-criar"
      aria-label="Novo lembrete"
      onSubmit={async (e) => {
        e.preventDefault();
        setIndo(true);
        try {
          const l = await api.criarLembrete({ titulo: titulo.trim(), quando: quando.trim(), frente_id: frente });
          setTitulo("");
          setQuando("");
          setFalhou(false);
          aoCriar(l);
        } catch {
          setFalhou(true);
        } finally {
          setIndo(false);
        }
      }}
    >
      <CampoTexto rotulo="O que lembrar" dica="O que lembrar" valor={titulo} aoMudar={setTitulo} mostraRotulo={false} />
      <CampoTexto
        rotulo="Quando"
        dica="Quando: amanhã às 9h"
        valor={quando}
        aoMudar={setQuando}
        mostraRotulo={false}
        leitura={leitura}
      />
      <SeletorFrente frentes={frentes} valor={frente} aoMudar={setFrente} mostraRotulo={false} />
      <button className="lb-btn" type="submit" disabled={indo || !titulo.trim() || !leitura.texto}>
        Criar lembrete
      </button>
      {falhou && <Alerta>Não consegui criar o lembrete agora. Tente de novo.</Alerta>}
    </form>
  );
}

function Roda({ titulo, feito, aoClicar }: { titulo: string; feito: boolean; aoClicar: () => void }) {
  return (
    <button
      className="av-roda"
      type="button"
      aria-pressed={feito}
      aria-label={feito ? `Feito: ${titulo}. Desfazer` : `Marcar como feito: ${titulo}`}
      onClick={aoClicar}
    >
      <i>{feito && <Ic n="check" t={15} e="2.6" />}</i>
    </button>
  );
}

function Meta({ l }: { l: Pick<Lembrete, "frente" | "repete_texto"> & { parado?: boolean } }) {
  return (
    <span className="av-meta">
      <FrenteOuSem frente={l.frente} />
      {l.parado && (
        <span className="av-parado">
          <Ic n="pause" t={14} e="2" />
          Parado
        </span>
      )}
      {l.repete_texto && (
        <>
          <span className="av-ponto" aria-hidden="true">
            ·
          </span>
          <span className="av-repete">
            <Ic n="repeat" t={15} e="2" />
            {l.repete_texto}
          </span>
        </>
      )}
    </span>
  );
}

function Feito({ f, aoDesfazer }: { f: LembreteFeito; aoDesfazer: () => void }) {
  return (
    <li className="av-item feita">
      <Roda titulo={f.titulo} feito aoClicar={aoDesfazer} />
      <span className="av-hora">{horaCurta(f.ocorrencia)}</span>
      <div className="av-corpo">
        <span className="av-titulo">{f.titulo}</span>
        <Meta l={f} />
      </div>
      <button className="lb-link menor" type="button" onClick={aoDesfazer}>
        Desfazer
      </button>
    </li>
  );
}

type PropsItem = {
  l: Lembrete;
  api: ApiAlice;
  frentes: Frente[];
  agora: Date;
  comDia: boolean;
  riscado: boolean;
  acesa: boolean;
  erro?: string;
  aoFeito: () => void;
  aoAdiar: (p: Parameters<ApiAlice["adiarLembrete"]>[1]) => Promise<AcaoLembrete | null>;
  aoApagar: () => void;
  aoSalvar: (m: Parameters<ApiAlice["editarLembrete"]>[1]) => Promise<AcaoLembrete | null>;
};

function Item(p: PropsItem) {
  const { l, agora, comDia, riscado, acesa, erro } = p;
  const [menu, setMenu] = useState<"adiar" | "mais" | null>(null);
  const [modo, setModo] = useState<"editar" | "hora" | null>(null);
  const nota = erro ? (
    <span className="av-nota" role="alert">
      {erro}
    </span>
  ) : l.parado ? (
    <span className="av-nota">
      {"A frente está pausada, então este não avisa. "}
      <a className="lb-link menor" href={`#/frentes/${encodeURIComponent(l.frente?.id ?? "")}`}>
        Abrir a frente
      </a>
    </span>
  ) : !riscado && adiado(l) ? (
    <span className="av-nota">{`Adiado. Era ${eraPara(l.ocorrencia, agora)}.`}</span>
  ) : null;

  if (modo)
    return (
      <li className="av-item editando" id={`av-${l.id}`}>
        <Editar {...p} soHora={modo === "hora"} aoFechar={() => setModo(null)} nota={erro ? nota : null} />
      </li>
    );
  const classe = ["av-item", riscado && "feita", acesa && "acesa"].filter(Boolean).join(" ");
  return (
    <li className={classe} id={`av-${l.id}`}>
      <Roda titulo={l.titulo} feito={riscado} aoClicar={p.aoFeito} />
      <span className="av-hora">
        {comDia && <small>{diaDaLinha(l.em, agora)}</small>}
        {horaCurta(l.em)}
      </span>
      <div className="av-corpo">
        <span className="av-titulo">{l.titulo}</span>
        <Meta l={l} />
        {nota}
      </div>
      {!riscado && (
        <span className="av-acoes">
          <button
            className="lb-btn sec"
            type="button"
            aria-haspopup="menu"
            aria-expanded={menu === "adiar"}
            onClick={() => setMenu(menu === "adiar" ? null : "adiar")}
          >
            Adiar
            <Ic n="down" t={15} e="2.2" />
          </button>
          <button
            className="av-mais"
            type="button"
            aria-label={`Mais ações: ${l.titulo}`}
            aria-haspopup="menu"
            aria-expanded={menu === "mais"}
            onClick={() => setMenu(menu === "mais" ? null : "mais")}
          >
            <Ic n="mais" t={20} e="2" />
          </button>
          {menu === "adiar" && (
            <Menu rotulo={`Adiar: ${l.titulo}`} largo aoFechar={() => setMenu(null)}>
              {opcoesDeAdiar(l, new Date()).map((o) => (
                <button key={o.opcao} type="button" role="menuitem" onClick={() => p.aoAdiar({ opcao: o.opcao })}>
                  <Ic n="snooze" t={18} e="1.9" />
                  {o.rotulo}
                  <small>{quandoCurto(o.em, new Date())}</small>
                </button>
              ))}
              <button type="button" role="menuitem" onClick={() => setModo("hora")}>
                <Ic n="cal" t={18} e="1.9" />
                Escolher outra hora
              </button>
            </Menu>
          )}
          {menu === "mais" && (
            <Menu rotulo={`Mais ações: ${l.titulo}`} aoFechar={() => setMenu(null)}>
              <button type="button" role="menuitem" onClick={() => setModo("editar")}>
                <Ic n="pen" t={18} e="1.9" />
                Editar
              </button>
              {l.conversa && (
                <a role="menuitem" href={`#/c/${encodeURIComponent(l.conversa.id)}`}>
                  <Ic n="chat" t={18} e="1.9" />
                  Abrir a conversa
                </a>
              )}
              <button className="perigo" type="button" role="menuitem" onClick={p.aoApagar}>
                <Ic n="trash" t={18} e="1.9" />
                Apagar
              </button>
            </Menu>
          )}
        </span>
      )}
    </li>
  );
}

/** Menu preso ao botão: setas andam, Esc e clique fora fecham, e ele abre para cima perto do pé da janela. */
function Menu({
  rotulo,
  largo,
  aoFechar,
  children,
}: {
  rotulo: string;
  largo?: boolean;
  aoFechar: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [acima, setAcima] = useState(false);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const antes = document.activeElement as HTMLElement | null;
    setAcima(m.getBoundingClientRect().bottom > window.innerHeight - 8);
    (m.querySelector('[role="menuitem"]') as HTMLElement | null)?.focus();
    const fora = (e: MouseEvent) => {
      if (!m.parentElement?.contains(e.target as Node)) fechar.current();
    };
    document.addEventListener("mousedown", fora);
    return () => {
      document.removeEventListener("mousedown", fora);
      if (antes?.isConnected) antes.focus();
    };
  }, []);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={rotulo}
      className={["av-menu", largo && "largo", acima && "acima"].filter(Boolean).join(" ")}
      onClick={aoFechar}
      onKeyDown={(e) => {
        const itens = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
        const i = itens.indexOf(document.activeElement as HTMLElement);
        if (e.key === "Escape") aoFechar();
        else if (e.key === "ArrowDown") itens[(i + 1) % itens.length]?.focus();
        else if (e.key === "ArrowUp") itens[(i - 1 + itens.length) % itens.length]?.focus();
        else return;
        e.preventDefault();
      }}
    >
      {children}
    </div>
  );
}

function Editar({
  l,
  api,
  frentes,
  agora,
  soHora,
  nota,
  aoFechar,
  aoSalvar,
  aoAdiar,
  aoApagar,
}: PropsItem & { soHora: boolean; nota: React.ReactNode; aoFechar: () => void }) {
  const [titulo, setTitulo] = useState(l.titulo);
  const [quando, setQuando] = useState(soHora ? "" : l.quando);
  const [frente, setFrente] = useState(l.frente?.id ?? null);
  const [indo, setIndo] = useState(false);
  const mudou = quando.trim() !== l.quando;
  const leitura = useLeitura(api, quando, soHora || mudou || l.repete);
  // O texto de um atrasado dá para corrigir sem mexer na hora, que já passou.
  const podeSalvar = !!titulo.trim() && (soHora ? !!leitura.texto : !mudou || !!leitura.texto);
  return (
    <form
      className="av-editar"
      aria-label={soHora ? `Adiar: ${l.titulo}` : `Editar: ${l.titulo}`}
      onSubmit={async (e) => {
        e.preventDefault();
        setIndo(true);
        const r = soHora
          ? await aoAdiar({ quando: quando.trim() })
          : await aoSalvar({
              titulo: titulo.trim(),
              ...(mudou ? { quando: quando.trim() } : {}),
              ...(frente !== (l.frente?.id ?? null) ? { frente_id: frente } : {}),
            });
        setIndo(false);
        if (r) aoFechar();
      }}
    >
      {soHora ? (
        <>
          <strong className="av-titulo">{l.titulo}</strong>
          <CampoTexto rotulo="Quando" valor={quando} aoMudar={setQuando} leitura={leitura} dica="amanhã às 9h" focar />
        </>
      ) : (
        <>
          <CampoTexto rotulo="O que lembrar" valor={titulo} aoMudar={setTitulo} focar />
          <div className="av-dois">
            <CampoTexto rotulo="Quando" valor={quando} aoMudar={setQuando} leitura={leitura} />
            <SeletorFrente frentes={frentes} valor={frente} atual={l.frente} aoMudar={setFrente} />
          </div>
          {l.repete && (
            <p>{`Vale para todas as próximas vezes. Para mudar só a de ${dataCurta(l.em, agora)}, use Adiar.`}</p>
          )}
        </>
      )}
      {nota}
      <div className="lb-botoes">
        <button className="lb-btn" type="submit" disabled={indo || !podeSalvar}>
          {soHora ? "Adiar" : "Salvar"}
        </button>
        <button className="lb-btn texto" type="button" onClick={aoFechar}>
          Cancelar
        </button>
        {!soHora && (
          <button
            className="lb-btn texto perigo"
            type="button"
            onClick={() => {
              aoFechar();
              aoApagar();
            }}
          >
            Apagar
          </button>
        )}
      </div>
    </form>
  );
}

/** "hoje", "amanhã" ou "4/1". */
function dataCurta(iso: string, agora: Date): string {
  const t = diaDaLinha(iso, agora);
  return t.includes(", ") ? t.split(", ")[1] : t;
}
