import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ApiAlice, CoberturaBusca, GastoGrafo } from "../nucleo";
import { NOME_SABE } from "../nucleo";
import { type Memoria, type PecaMemoria, ponte, useEstadoAlice } from "./appPc";
import { LinhaBancoGrafo } from "./BancoGrafo";

/**
 * Ajustes > Memória (canvas "Alice: peças instaláveis": a tela aprovada em 19/12 e os estados e a janela da chave
 * aprovados em 20/12/2026). Grafo: ligado, a peça, quem monta, a chave no cofre e os limites. Busca: neste PC, na
 * Voyage ou só por palavras, com a medição deste computador. Áudios do WhatsApp entram com a transcrição.
 * "Usar um que já existe" (banco do grafo no Docker) entra com as telas do Docker.
 */

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const usd = (n: number) => `US$ ${n.toFixed(2).replace(".", ",")}`;
const mb = (b: number) =>
  b >= 1e9 ? `${(b / 1e9).toFixed(1).replace(".", ",")} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`;
const dia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const diaHora = (iso: string) =>
  `${dia(iso)} às ${new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
const segundos = (s: number) => (s < 1 ? "meio segundo" : `${s.toFixed(1).replace(".", ",")} s`);
const numero = (n: number) => n.toLocaleString("pt-BR");

/** "5,00", "5.5", "US$ 2" → número; null se não for um valor em dólares. */
export function lerDolares(t: string): number | null {
  const limpo = t.replace(/US\$|\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return null;
  const n = Number(limpo);
  return n > 0 && n <= 1000 ? n : null;
}

type Salvo = { tipo: "salvando" | "salvo" | "erro"; texto: string } | null;

export const Aviso = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M12 4l9 16H3z" strokeLinejoin="round" />
    <path d="M12 10v4M12 17v.5" strokeLinecap="round" />
  </svg>
);
const Ok = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    aria-hidden="true"
  >
    <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Gira = () => (
  <svg className="mem-gira" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3a9 9 0 1 1-9 9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
const Cadeado = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="4" y="10" width="16" height="11" rx="2" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
  </svg>
);

export function AbaMemoria({ api, anunciar }: { api: ApiAlice; anunciar: (t: string) => void }) {
  const app = ponte();
  const estado = useEstadoAlice();
  const [m, setM] = useState<Memoria | null>(null);
  const [gasto, setGasto] = useState<GastoGrafo | null>(null);
  const [cob, setCob] = useState<CoberturaBusca | null>(null);
  const [salvo, setSalvo] = useState<Salvo>(null);
  const [chave, setChave] = useState<string | null>(null); // provedor cuja janela da chave está aberta
  const [voyage, setVoyage] = useState(false);
  const [limites, setLimites] = useState({ mes: "", dia: "" });
  const esperandoReligar = useRef(false);

  const ler = useCallback(async () => {
    if (!app) return;
    const d = await app.memoria().catch(() => null);
    if (d) setM(d);
    api.grafoGasto().then(setGasto, () => {});
    api.buscaCobertura().then(setCob, () => {});
  }, [app, api]);

  useEffect(() => {
    ler();
  }, [ler]);

  useEffect(() => {
    if (m) setLimites({ mes: fmt(m.grafo.limite_mes), dia: fmt(m.grafo.limite_dia) });
  }, [m?.grafo.limite_mes, m?.grafo.limite_dia, m]);

  // Enquanto algo anda (instalar, medir, refazer vetores), lê de novo a cada 2 s.
  const refazendo = !!cob && (cob.jeito === "pc" || cob.jeito === "voyage") && cob.com_vetor < cob.episodios;
  const andando = !!m && (!!m.grafo.peca?.trabalhando || !!m.busca.peca?.trabalhando || m.busca.medindo || refazendo);
  useEffect(() => {
    if (!andando) return;
    const t = setInterval(ler, 2000);
    return () => clearInterval(t);
  }, [andando, ler]);

  // Depois de salvar, a Alice religa: "Salvando e religando" até a alice-api voltar.
  useEffect(() => {
    if (!esperandoReligar.current || !estado) return;
    const api_ = estado.partes.find((p) => p.nome === "api");
    if (estado.alice.estado === "ligada" && api_?.situacao === "funcionando") {
      esperandoReligar.current = false;
      setSalvo({ tipo: "salvo", texto: "Salvo. A Alice religou e já usa os ajustes novos." });
      anunciar("Salvo. A Alice religou e já usa os ajustes novos.");
      ler();
    }
  }, [estado, anunciar, ler]);

  if (!app || !m) return null;
  const ponteApp = app;
  const ligada = estado?.alice.estado === "ligada" || estado?.alice.estado === "ligando";

  async function salvar(acao: () => Promise<Memoria>, erroBase: string) {
    setSalvo({ tipo: "salvando", texto: "Salvando e religando a Alice. Leva alguns segundos." });
    try {
      setM(await acao());
      if (ligada) {
        esperandoReligar.current = true;
      } else {
        setSalvo({ tipo: "salvo", texto: "Salvo. Vale na próxima vez que a Alice ligar." });
      }
    } catch (e) {
      esperandoReligar.current = false;
      setSalvo({ tipo: "erro", texto: `Não consegui salvar: ${(e as Error).message || erroBase}. Nada mudou.` });
    }
  }

  const g = m.grafo;
  const prov = g.provedores.find((p) => p.id === g.provedor) ?? g.provedores[0];

  function salvarLimite(qual: "mes" | "dia") {
    const v = lerDolares(limites[qual]);
    const atual = qual === "mes" ? g.limite_mes : g.limite_dia;
    if (v === null) {
      setSalvo({
        tipo: "erro",
        texto: `Não consegui salvar: o limite por ${qual === "mes" ? "mês" : "dia"} precisa ser um valor em dólares, como ${qual === "mes" ? "5,00" : "1,00"}. Nada mudou.`,
      });
      setLimites((l) => ({ ...l, [qual]: fmt(atual) }));
      return;
    }
    if (v === atual) return;
    salvar(() => ponteApp.memoriaGrafo(qual === "mes" ? { limite_mes: v } : { limite_dia: v }), "erro");
  }

  const parou = gasto?.parou_em ? gasto : null;

  return (
    <div className="aj-secoes aj-memoria">
      <section aria-labelledby="mem-sabe" className="mem-sabe">
        <div className="aj-linha">
          <div className="aj-texto">
            <h2 id="mem-sabe">{NOME_SABE}</h2>
            <span>Veja tudo o que guardei, corrija e apague.</span>
          </div>
          <a className="btn-pc" href="#/sabe">
            Abrir
          </a>
        </div>
      </section>
      <section aria-labelledby="mem-grafo">
        <h2 id="mem-grafo">Memória em grafo</h2>
        <div className="aj-linha">
          <div className="aj-texto">
            <label htmlFor="mem-ligado">Ligada</label>
            <span id="mem-ligado-t">
              Ajuda a responder o que mudou e quando. Cada conversa nova custa uns centavos para entrar.
            </span>
          </div>
          <input
            id="mem-ligado"
            type="checkbox"
            role="switch"
            aria-checked={g.ligado}
            className="aj-chave"
            checked={g.ligado}
            aria-describedby="mem-ligado-t"
            onChange={(e) => salvar(() => app.memoriaGrafo({ ligado: e.target.checked }), "erro")}
          />
        </div>
        {!g.ligado ? (
          <p className="mem-nota">
            Desligado, nada vai para o grafo e nada é gasto. Lembrar continua funcionando pelo resto da memória.
          </p>
        ) : (
          <>
            <LinhaBancoGrafo g={g} app={app} aoMudar={setM} />
            <div className="aj-linha">
              <label className="mem-campo">
                <span>Quem monta o grafo</span>
                <select
                  value={g.provedor}
                  onChange={(e) => salvar(() => app.memoriaGrafo({ provedor: e.target.value }), "erro")}
                >
                  {g.provedores.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id === "gemini" ? "Gemini 3.8 Flash" : p.nome}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="aj-linha">
              <div className="aj-texto">
                <span className="aj-rotulo">Chave do {prov.nome}</span>
                {g.chave ? (
                  <span className="mem-com-icone">
                    <Cadeado />
                    Guardada no cofre. Só a Alice usa, para montar o grafo.
                  </span>
                ) : (
                  <span>Ainda não tem chave. O grafo só começa depois que você colocar uma.</span>
                )}
              </div>
              <button type="button" className="btn-pc" onClick={() => setChave(g.provedor)}>
                {g.chave ? "Trocar" : "Colocar a chave"}
              </button>
            </div>
            <div className="aj-linha mem-limites">
              <label className="mem-campo">
                <span>Limite por mês (US$)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={limites.mes}
                  onChange={(e) => setLimites((l) => ({ ...l, mes: e.target.value }))}
                  onBlur={() => salvarLimite("mes")}
                  onKeyDown={(e) => e.key === "Enter" && salvarLimite("mes")}
                />
              </label>
              <label className="mem-campo">
                <span>Limite por dia (US$)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={limites.dia}
                  onChange={(e) => setLimites((l) => ({ ...l, dia: e.target.value }))}
                  onBlur={() => salvarLimite("dia")}
                  onKeyDown={(e) => e.key === "Enter" && salvarLimite("dia")}
                />
              </label>
            </div>
            {gasto && (
              <p className="mem-gasto">
                Gasto em {MESES[gasto.mes - 1]}: <strong>{usd(gasto.mes_usd)}</strong> de {usd(gasto.limite_mes_usd)}.
                Hoje: {usd(gasto.dia_usd)}.
              </p>
            )}
            {parou?.parou_em ? (
              <div className="mem-alerta atencao" role="note">
                <Aviso />
                <div>
                  {parou.parou_por === "mes"
                    ? `O grafo parou de receber conversas em ${diaHora(parou.parou_em)}, porque chegou no limite de ${usd(parou.limite_mes_usd)} do mês. Volta sozinho em 1º de ${MESES[parou.mes % 12]}, ou agora, se você subir o limite. As conversas desse meio-tempo entram depois.`
                    : `O grafo parou de receber conversas em ${diaHora(parou.parou_em)}, porque chegou no limite de ${usd(parou.limite_dia_usd)} por dia. Volta sozinho em 24 horas, ou agora, se você subir o limite. As conversas desse meio-tempo entram depois.`}
                </div>
              </div>
            ) : (
              <p className="mem-nota">
                Chegando no limite, ela para de mandar conversas ao grafo e avisa. Lembrar continua funcionando pelo
                resto da memória.
              </p>
            )}
          </>
        )}
      </section>

      <SecaoBusca
        m={m}
        app={app}
        cob={refazendo ? cob : null}
        aoMudar={setM}
        aoEscolher={(jeito) => salvar(() => app.memoriaBusca(jeito), "erro")}
        aoVoyage={() => setVoyage(true)}
      />

      <div aria-live="polite" className="mem-salvo">
        {salvo && (
          <SalvoLinha
            salvo={salvo}
            fechar={() => {
              setSalvo(null);
            }}
          />
        )}
      </div>

      {chave && (
        <JanelaChave
          qual={chave}
          nome={g.provedores.find((p) => p.id === chave)?.nome ?? chave}
          app={app}
          aoFechar={() => setChave(null)}
          aoGuardar={() => {
            setChave(null);
            if (ligada) {
              esperandoReligar.current = true;
              setSalvo({ tipo: "salvando", texto: "Salvando e religando a Alice. Leva alguns segundos." });
            } else setSalvo({ tipo: "salvo", texto: "Chave guardada no cofre." });
            ler();
          }}
        />
      )}
      {voyage && (
        <JanelaVoyage
          app={app}
          temChave={m.busca.voyage_chave}
          aoFechar={() => setVoyage(false)}
          aoUsar={(modelos) => {
            setVoyage(false);
            salvar(() => app.memoriaBusca("voyage", modelos, true), "erro");
          }}
        />
      )}
    </div>
  );
}

const fmt = (n: number) => n.toFixed(2).replace(".", ",");

function SalvoLinha({ salvo }: { salvo: NonNullable<Salvo>; fechar: () => void }) {
  if (salvo.tipo === "erro")
    return (
      <div className="mem-alerta erro" role="alert">
        <Aviso />
        <div>{salvo.texto}</div>
      </div>
    );
  return (
    <p className={`mem-com-icone ${salvo.tipo === "salvo" ? "mem-ok" : "mem-andando"}`}>
      {salvo.tipo === "salvo" ? <Ok /> : <Gira />}
      {salvo.texto}
    </p>
  );
}

function Barra({ fracao }: { fracao: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.style.width = `${Math.round(Math.min(1, Math.max(0, fracao)) * 100)}%`;
  }, [fracao]);
  return (
    <span className="mem-barra" aria-hidden="true">
      <span ref={ref} />
    </span>
  );
}

export function LinhaPeca({
  peca,
  titulo,
  app,
  aoMudar,
  extra,
}: {
  peca: PecaMemoria;
  titulo: string;
  app: NonNullable<ReturnType<typeof ponte>>;
  aoMudar: (m: Memoria) => void;
  extra?: React.ReactNode;
}) {
  const [erro, setErro] = useState("");
  if (peca.trabalhando === "instalar") {
    const p = peca.progresso;
    return (
      <div className="aj-linha">
        <div className="aj-texto">
          <span className="aj-rotulo">{titulo}</span>
          <span>
            {p?.total
              ? `Baixando a peça: ${Math.round(p.baixado / 1e6)} de ${Math.round(p.total / 1e6)} MB. Pode continuar usando a Alice.`
              : "Baixando a peça. Pode continuar usando a Alice."}
          </span>
        </div>
        <Barra fracao={p?.total ? p.baixado / p.total : 0.05} />
      </div>
    );
  }
  if (!peca.instalada)
    return (
      <>
        <div className="aj-linha">
          <div className="aj-texto">
            <span className="aj-rotulo">{titulo}</span>
            <span>
              Peça da Alice, ainda não instalada.
              {peca.download_bytes ? ` Baixa cerca de ${mb(peca.download_bytes)}.` : ""}
            </span>
          </div>
          <button
            type="button"
            className="btn-pc primario"
            onClick={() =>
              app.instalarPeca(peca.id).then(aoMudar, (e: Error) => setErro(`Não consegui começar: ${e.message}`))
            }
          >
            Instalar a peça
          </button>
        </div>
        {(erro || peca.erro) && (
          <div className="mem-alerta erro" role="alert">
            <Aviso />
            <div>{erro || `A peça não instalou: ${peca.erro}`}</div>
          </div>
        )}
      </>
    );
  return (
    <div className="aj-linha">
      <div className="aj-texto">
        <span className="aj-rotulo">{titulo}</span>
        <span>Peça da Alice. As lembranças em grafo ocupam {mb(peca.disco_bytes)} no disco.</span>
      </div>
      {extra}
    </div>
  );
}

function SecaoBusca({
  m,
  app,
  cob,
  aoMudar,
  aoEscolher,
  aoVoyage,
}: {
  m: Memoria;
  app: NonNullable<ReturnType<typeof ponte>>;
  cob: CoberturaBusca | null;
  aoMudar: (m: Memoria) => void;
  aoEscolher: (jeito: "pc" | "palavras") => void;
  aoVoyage: () => void;
}) {
  const b = m.busca;
  const med = b.medicao;
  const rec = med?.recomendacao;
  const placa = med?.perfil.aceleracao === "nvidia" || med?.perfil.aceleracao === "apple";
  const pecaB = b.peca;
  // "Neste PC" vale com a peça instalada ou chegando; sem ela, a Alice acha por palavras e dá para escolher de novo.
  const temPc = !!pecaB && (pecaB.instalada || (b.jeito === "pc" && !!pecaB.trabalhando));
  const jeito = b.jeito && b.jeito !== "pc" ? b.jeito : temPc ? "pc" : "palavras";
  const [erro, setErro] = useState("");
  const quer = useRef(false); // escolheu "Neste PC" sem a peça: escolhe quando a instalação terminar
  useEffect(() => {
    if (quer.current && pecaB?.instalada && !pecaB.trabalhando) {
      quer.current = false;
      aoEscolher("pc");
    }
  }, [pecaB?.instalada, pecaB?.trabalhando, aoEscolher, pecaB]);

  function escolher(j: "pc" | "voyage" | "palavras") {
    if (j === jeito) return;
    if (j === "voyage") return aoVoyage();
    if (j === "pc" && !pecaB?.instalada) {
      if (!pecaB) return;
      quer.current = true;
      app.instalarPeca(pecaB.id).then(aoMudar, (e: Error) => setErro(`Não consegui começar: ${e.message}`));
      return;
    }
    aoEscolher(j);
  }

  const descPc = !pecaB?.instalada
    ? `Grátis, e nada sai do PC. Escolher instala a peça de busca${pecaB?.download_bytes ? `: baixa cerca de ${mb(pecaB.download_bytes)} para o disco` : ""}.`
    : placa
      ? "Grátis, e nada sai do PC. Roda na placa de vídeo."
      : "Grátis, e nada sai do PC. Sem placa de vídeo, roda no processador, com modelos compactos.";

  return (
    <section aria-labelledby="mem-busca">
      <h2 id="mem-busca">Busca nas lembranças</h2>
      <fieldset className="mem-jeitos">
        <legend>Como a Alice acha o que você já contou</legend>
        <Opcao nome="pc" marcada={jeito === "pc"} titulo="Neste PC" aoEscolher={escolher} texto={descPc}>
          {pecaB?.trabalhando === "instalar" ? (
            <span className="mem-extra">
              <span className="mem-medido">
                {pecaB.progresso?.total
                  ? `Baixando a peça de busca: ${Math.round(pecaB.progresso.baixado / 1e6)} de ${Math.round(pecaB.progresso.total / 1e6)} MB.`
                  : "Baixando a peça de busca."}
              </span>
            </span>
          ) : b.medindo ? (
            <span className="mem-extra">
              <span className="mem-medido">Medindo neste processador, leva menos de um minuto.</span>
              <button type="button" className="btn-pc pequeno" disabled>
                <Gira />
                Medindo
              </button>
            </span>
          ) : rec?.pc === "nao_recomendado" ? (
            <span className="mem-extra">
              <span className="mem-selo">
                <Aviso />
                Não recomendado para este computador
              </span>
              <span className="mem-medido">
                {med?.quando ? `Medido em ${dia(med.quando)}: ` : ""}
                {med?.teste
                  ? `uma busca levou ${segundos(med.teste.busca_s)} neste processador`
                  : rec.motivo.replace(/\.(\d)/g, ",$1")}
                . A Alice demora para responder.
              </span>
              <MedirDeNovo app={app} aoMudar={aoMudar} pecaLigada={!!pecaB?.ligada} />
            </span>
          ) : pecaB?.instalada ? (
            <span className="mem-extra">
              {med?.quando && med.teste && (
                <span className="mem-medido">
                  Medido em {dia(med.quando)}: uma busca leva {segundos(med.teste.busca_s)}.
                </span>
              )}
              <MedirDeNovo app={app} aoMudar={aoMudar} pecaLigada={!!pecaB?.ligada} />
            </span>
          ) : null}
        </Opcao>
        <Opcao
          nome="voyage"
          marcada={jeito === "voyage"}
          titulo="Na nuvem, com a Voyage"
          aoEscolher={escolher}
          texto="Não usa a placa nem pesa no PC. No uso normal custa centavos por mês, e os primeiros 200 milhões de tokens são grátis. O texto das lembranças vai para a Voyage a cada busca. Pede a chave da Voyage, guardada no cofre."
        />
        <Opcao
          nome="palavras"
          marcada={jeito === "palavras"}
          titulo="Só por palavras, por enquanto"
          aoEscolher={escolher}
          texto="Nada sai do PC e nada é baixado."
        >
          <span className="mem-extra">
            <span className="mem-selo">
              <Aviso />
              Não recomendado
            </span>
            <span className="mem-medido">
              A Alice só acha uma lembrança quando você usa as mesmas palavras dela, então perde muita coisa que você
              perguntar de outro jeito.
            </span>
          </span>
        </Opcao>
        {cob ? (
          <>
            <p className="mem-nota escuro">
              Refazendo os vetores da memória: {numero(cob.com_vetor)} de {numero(cob.episodios)} lembranças. Até
              terminar, as outras são achadas por palavra.
            </p>
            <Barra fracao={cob.episodios ? cob.com_vetor / cob.episodios : 0} />
          </>
        ) : (
          <p className="mem-nota">
            Trocar refaz os vetores da memória aos poucos, sem parar a Alice. Até terminar, as lembranças ainda não
            refeitas são achadas por palavra.
          </p>
        )}
        {(erro || pecaB?.erro || b.medir_erro) && (
          <div className="mem-alerta erro" role="alert">
            <Aviso />
            <div>
              {erro ||
                (pecaB?.erro
                  ? `A peça de busca não instalou: ${pecaB.erro}`
                  : `A medição não terminou: ${b.medir_erro}`)}
            </div>
          </div>
        )}
      </fieldset>
    </section>
  );
}

function MedirDeNovo({
  app,
  aoMudar,
  pecaLigada,
}: {
  app: NonNullable<ReturnType<typeof ponte>>;
  aoMudar: (m: Memoria) => void;
  pecaLigada: boolean;
}) {
  return (
    <button
      type="button"
      className="btn-pc pequeno"
      onClick={() => app.memoriaMedir(pecaLigada).then(aoMudar, () => {})}
    >
      Medir de novo
    </button>
  );
}

function Opcao({
  nome,
  marcada,
  titulo,
  texto,
  aoEscolher,
  children,
}: {
  nome: "pc" | "voyage" | "palavras";
  marcada: boolean;
  titulo: string;
  texto: string;
  aoEscolher: (j: "pc" | "voyage" | "palavras") => void;
  children?: React.ReactNode;
}) {
  return (
    <div className={`mem-opcao${marcada ? " marcada" : ""}`}>
      <input
        type="radio"
        name="mem-busca"
        id={`mem-${nome}`}
        checked={marcada}
        aria-describedby={`mem-${nome}-t`}
        onChange={() => aoEscolher(nome)}
      />
      <span className="mem-opcao-corpo">
        <label htmlFor={`mem-${nome}`}>{titulo}</label>
        <span id={`mem-${nome}-t`} className="mem-opcao-texto">
          {texto}
        </span>
        {children}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- janelas (chave e Voyage)

export function Janela({
  titulo,
  children,
  rodape,
  aoFechar,
  rotuloFechar = "Cancelar",
}: {
  titulo: string;
  children: React.ReactNode;
  rodape?: React.ReactNode;
  aoFechar: () => void;
  rotuloFechar?: string;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: abre uma vez só, como ./dialogo.tsx
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    const antes = document.activeElement as HTMLElement | null;
    const fechou = () => {
      aoFechar();
      if (antes?.isConnected) antes.focus();
    };
    d.addEventListener("close", fechou);
    d.showModal?.();
    (d.querySelector("input,select") as HTMLElement | null)?.focus();
    return () => d.removeEventListener("close", fechou);
  }, []);
  return createPortal(
    <dialog ref={dlg} aria-labelledby="mem-dlg-t" className="mem-janela">
      <h2 id="mem-dlg-t">{titulo}</h2>
      <div className="mem-janela-corpo">{children}</div>
      <div className="mem-janela-rodape">
        <button type="button" className="btn-pc" onClick={() => (dlg.current?.open ? dlg.current.close() : aoFechar())}>
          {rotuloFechar}
        </button>
        {rodape}
      </div>
    </dialog>,
    document.body,
  );
}

const ONDE_CRIAR: Record<string, string> = {
  gemini: "Você cria a chave no Google AI Studio, em Get API key, e cola aqui.",
  deepseek: "Você cria a chave na plataforma da DeepSeek, em API keys, e cola aqui.",
  openai: "Você cria a chave na plataforma da OpenAI, em API keys, e cola aqui.",
};
const QUEM: Record<string, string> = {
  gemini: "O Google",
  deepseek: "A DeepSeek",
  openai: "A OpenAI",
  voyage: "A Voyage",
};

type Teste = "ok" | "recusou" | "rede" | null;

function ResultadoTeste({ qual, r }: { qual: string; r: Teste }) {
  if (!r) return null;
  if (r === "ok")
    return (
      <p className="mem-com-icone mem-ok" role="status">
        <Ok />
        {QUEM[qual]} aceitou a chave.
      </p>
    );
  return (
    <p className="mem-com-icone mem-ruim" role="status">
      <Aviso />
      {r === "recusou"
        ? `${QUEM[qual]} recusou essa chave. Confira se copiou inteira, sem espaço no fim.`
        : `Não consegui falar com ${QUEM[qual].replace(/^O /, "o ").replace(/^A /, "a ")} agora. Confira a internet e tente de novo.`}
    </p>
  );
}

export function JanelaChave({
  qual,
  nome,
  app,
  aoFechar,
  aoGuardar,
}: {
  qual: string;
  nome: string;
  app: NonNullable<ReturnType<typeof ponte>>;
  aoFechar: () => void;
  aoGuardar: () => void;
}) {
  const [valor, setValor] = useState("");
  const [teste, setTeste] = useState<Teste>(null);
  const [ocupado, setOcupado] = useState(false);
  async function testar(guardar: boolean) {
    setOcupado(true);
    try {
      const r = await app.memoriaChave(qual, valor, guardar);
      setTeste(r.resultado);
      if (r.guardada) aoGuardar();
    } catch {
      setTeste("rede");
    } finally {
      setOcupado(false);
    }
  }
  return (
    <Janela
      titulo={`Chave do ${nome}`}
      aoFechar={aoFechar}
      rodape={
        <button
          type="button"
          className="btn-pc primario"
          disabled={!valor.trim() || ocupado}
          onClick={() => testar(true)}
        >
          Guardar a chave
        </button>
      }
    >
      <p className="mem-janela-texto">A Alice usa esta chave só para montar o grafo. {ONDE_CRIAR[qual]}</p>
      <div>
        <label htmlFor="mem-chave" className="mem-janela-rotulo">
          Chave nova
        </label>
        <div className="mem-chave-linha">
          <input
            id="mem-chave"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={valor}
            onChange={(e) => {
              setValor(e.target.value);
              setTeste(null);
            }}
          />
          <button type="button" className="btn-pc" disabled={!valor.trim() || ocupado} onClick={() => testar(false)}>
            Testar
          </button>
        </div>
        <span className="mem-com-icone mem-apoio">
          <Cadeado />
          Vai direto para o cofre e substitui a de agora. Nunca aparece para o modelo.
        </span>
      </div>
      <ResultadoTeste qual={qual} r={teste} />
    </Janela>
  );
}

export function JanelaVoyage({
  app,
  temChave,
  aoFechar,
  aoUsar,
}: {
  app: NonNullable<ReturnType<typeof ponte>>;
  temChave: boolean;
  aoFechar: () => void;
  aoUsar: (modelos: "lite" | "padrao") => void;
}) {
  const [modelos, setModelos] = useState<"lite" | "padrao">("lite");
  const [valor, setValor] = useState("");
  const [teste, setTeste] = useState<Teste>(temChave ? "ok" : null);
  const [aceito, setAceito] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  async function testar(guardar: boolean): Promise<boolean> {
    setOcupado(true);
    try {
      const r = await app.memoriaChave("voyage", valor, guardar);
      setTeste(r.resultado);
      return r.resultado === "ok";
    } catch {
      setTeste("rede");
      return false;
    } finally {
      setOcupado(false);
    }
  }
  const pronta = aceito && (temChave ? !valor.trim() || teste === "ok" : !!valor.trim());
  return (
    <Janela
      titulo="Usar a Voyage na nuvem"
      aoFechar={aoFechar}
      rodape={
        <button
          type="button"
          className="btn-pc primario"
          disabled={!pronta || ocupado}
          onClick={async () => {
            if (valor.trim() && !(await testar(true))) return;
            aoUsar(modelos);
          }}
        >
          Usar a Voyage
        </button>
      }
    >
      <div className="mem-alerta atencao" role="note">
        <Aviso />
        <div>
          <strong>O texto das suas lembranças sai do PC.</strong> A cada busca, a pergunta e até 40 trechos da memória
          vão para a Voyage, nos Estados Unidos. Hoje tudo fica só no seu PC.
        </div>
      </div>
      <div className="mem-alerta info" role="note">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 11v5M12 8v.5" strokeLinecap="round" />
        </svg>
        <div>
          Por padrão, a Voyage pode guardar e usar o que recebe para treinar modelos. No painel dela, em Terms of
          Service, dá para desligar isso. Pede um cartão cadastrado lá, e a escolha não volta atrás.
        </div>
      </div>
      <label className="mem-campo largo">
        <span>Modelos</span>
        <select value={modelos} onChange={(e) => setModelos(e.target.value as "lite" | "padrao")}>
          <option value="lite">voyage-4-lite e rerank-3-lite: US$ 0,02 por milhão de tokens cada</option>
          <option value="padrao">voyage-4 e rerank-3: US$ 0,06 e US$ 0,05 por milhão</option>
        </select>
      </label>
      <div>
        <label htmlFor="mem-voyage-chave" className="mem-janela-rotulo">
          Chave da Voyage
        </label>
        <div className="mem-chave-linha">
          <input
            id="mem-voyage-chave"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={temChave ? "Já guardada no cofre" : ""}
            value={valor}
            onChange={(e) => {
              setValor(e.target.value);
              setTeste(null);
            }}
          />
          <button type="button" className="btn-pc" disabled={!valor.trim() || ocupado} onClick={() => testar(false)}>
            Testar
          </button>
        </div>
        <span className="mem-com-icone mem-apoio">
          <Cadeado />
          Vai direto para o cofre. Só a busca usa, e ela nunca aparece para o modelo.
        </span>
      </div>
      {valor.trim() && <ResultadoTeste qual="voyage" r={teste} />}
      <p className="mem-janela-texto escuro">
        Conta de agora: refazer os vetores da sua memória usa uns 2 milhões de tokens, e cada busca uns 8 mil. Os 200
        milhões grátis de cada modelo cobrem isso por muito tempo; depois, a Alice mostra o gasto em Memória, como faz
        com o grafo.
      </p>
      <label className="mem-aceite">
        <input type="checkbox" checked={aceito} onChange={(e) => setAceito(e.target.checked)} />
        Entendo que o texto das lembranças vai para a Voyage a cada busca.
      </label>
    </Janela>
  );
}
