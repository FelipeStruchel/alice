/**
 * Ajustes > Modo avançado: Reconstruir o grafo. Quadros 4 e 5 de "Modo avançado: o que cada ferramenta abre"
 * (aprovados em 21/12/2026) e 7 a 11 de "Reconstruir o grafo: os estados que faltavam" (28/12/2026), no canvas
 * "Alice: peças instaláveis".
 */
import { useCallback, useEffect, useState } from "react";
import { type EstimativaGrafo, ponte, type Reconstrucao } from "./appPc";
import { Janela } from "./TelaMemoria";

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
const PROVEDOR: Record<string, string> = { gemini: "o Gemini", deepseek: "o DeepSeek", openai: "a OpenAI" };

const n = (x: number | null | undefined) => (x ?? 0).toLocaleString("pt-BR");
export const dolares = (x: number | null | undefined) => `US$ ${(x ?? 0).toFixed(2).replace(".", ",")}`;
const mes = (m: number | null | undefined) => MESES[((m ?? 1) - 1 + 12) % 12];

function tempo(minutos: number): string {
  if (minutos <= 1) return "cerca de 1 minuto";
  if (minutos < 60) return `uns ${minutos} minutos`;
  const h = Math.round(minutos / 60);
  return h === 1 ? "cerca de 1 hora" : `umas ${h} horas`;
}

function quando(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const dia = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `em ${dia} às ${hora}`;
}

type Estimativa = Exclude<EstimativaGrafo, { erro: string }>;
const ok = (e: EstimativaGrafo | null): e is Estimativa => !!e && !("erro" in e);

const TRIANGULO = (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 4l9 16H3z" />
    <path d="M12 10v4M12 17v.5" />
  </svg>
);

export function ReconstruirGrafo() {
  const app = ponte();
  const [r, setR] = useState<Reconstrucao | null>(null);
  const [est, setEst] = useState<EstimativaGrafo | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [aberta, setAberta] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const calcular = useCallback(
    (deNovo = false) => {
      if (!app?.estimativaGrafo) return;
      setCalculando(true);
      app
        .estimativaGrafo(deNovo)
        .then(setEst, () => setEst({ erro: "banco" }))
        .finally(() => setCalculando(false));
    },
    [app],
  );

  useEffect(() => {
    if (!app?.reconstrucao) return;
    let vivo = true;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const ler = () =>
      app.reconstrucao?.().then(
        (x) => {
          if (!vivo) return;
          setR(x);
          espera = setTimeout(ler, x.fase === "andando" ? 3000 : 15000);
        },
        () => {
          if (vivo) espera = setTimeout(ler, 15000);
        },
      );
    ler();
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [app]);

  const pode = !!r?.pode;
  // biome-ignore lint/correctness/useExhaustiveDependencies: calcula quando dá para reconstruir, uma vez
  useEffect(() => {
    if (pode && !est && !calculando) calcular();
  }, [pode]);

  if (!app?.reconstrucao || !r) return null;

  const agir = (acao: "comecar" | "continuar" | "parar") => {
    setOcupado(true);
    app
      .reconstruir?.(acao)
      .then(setR, () => {})
      .finally(() => setOcupado(false));
  };
  const abrir = () => {
    setAberta(true);
    if (!ok(est)) calcular(true);
  };

  const feitas = `${n(r.feitas)} de ${n(r.total)}`;
  let texto: string;
  let botoes: React.ReactNode;
  const botao = (rotulo: string, f: () => void, desligado = false) => (
    <button key={rotulo} type="button" className="btn-pc" disabled={desligado || ocupado} onClick={f}>
      {rotulo}
    </button>
  );
  if (r.fase === "andando") {
    texto = `Reconstruindo: ${feitas} lembranças. Gasto até agora: ${dolares(r.gasto_usd)}.`;
    botoes = botao("Parar", () => agir("parar"));
  } else if (r.fase === "pronta") {
    texto = `Reconstruído ${quando(r.fim)}, com ${n(r.feitas)} lembranças. Custou ${dolares(r.gasto_usd)}.`;
    botoes = botao("Reconstruir", abrir, !pode);
  } else if (r.fase === "parou" && r.motivo === "limite_mes") {
    const prox = mes((r.mes ?? 12) + 1);
    texto = `Parou em ${feitas}, no limite de ${dolares(r.limite_mes)} de ${mes(r.mes)}. Continua sozinha em 1º de ${prox}, ou antes, se você subir o limite por mês em Memória.`;
    botoes = botao("Parar", () => agir("parar"));
  } else if (r.fase === "parou" && r.motivo === "limite_dia") {
    texto = `Parou em ${feitas}, no limite de ${dolares(r.limite_dia)} por dia. Continua sozinha em até 24 horas, ou antes, se você subir o limite por dia em Memória.`;
    botoes = botao("Parar", () => agir("parar"));
  } else if (r.fase === "parou" && r.motivo === "erro") {
    texto = `Parou em ${feitas}, porque deu um erro. O grafo ficou com o que já tinha entrado. O erro está em Registros, na parte Memória em grafo.`;
    botoes = [botao("Continuar", () => agir("continuar"), !pode), botao("Reconstruir", abrir, !pode)];
  } else if (r.fase === "parou") {
    texto = `Parou em ${feitas}, porque você pediu. O grafo ficou com o que já tinha entrado; Reconstruir começa do zero.`;
    botoes = botao("Reconstruir", abrir, !pode);
  } else if (!pode) {
    texto = "Precisa da Alice ligada e do grafo ligado em Memória.";
    botoes = botao("Reconstruir", abrir, true);
  } else if (calculando && !est) {
    texto = "Apaga o grafo e monta de novo a partir do log. Calculando o custo...";
    botoes = botao("Reconstruir", abrir, true);
  } else if (ok(est) && est.lembrancas === 0) {
    texto = "O log ainda não tem conversas para montar o grafo.";
    botoes = botao("Reconstruir", abrir, true);
  } else if (ok(est)) {
    texto = `Apaga o grafo e monta de novo a partir do log. Custo estimado agora: ${dolares(est.usd)}. Pede confirmação.`;
    botoes = botao("Reconstruir", abrir);
  } else {
    texto =
      "Apaga o grafo e monta de novo a partir do log. Não consegui calcular o custo agora; a confirmação tenta de novo.";
    botoes = botao("Reconstruir", abrir);
  }
  const pct = r.fase === "andando" && r.total ? Math.min(100, Math.round(((r.feitas ?? 0) / r.total) * 100)) : null;

  return (
    <li className="aj-ferramenta-coluna">
      <div className="aj-ferramenta-linha">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="6" cy="7" r="2.3" />
          <circle cx="18" cy="6" r="2.3" />
          <circle cx="12" cy="17" r="2.3" />
          <path d="M8 8l3 7M16.5 7.8L13 15M8.3 6.8l7.4-.6" />
        </svg>
        <div className="aj-texto">
          <span className="aj-rotulo">Reconstruir o grafo</span>
          <span aria-live="polite">{texto}</span>
        </div>
        <span className="aj-botoes">{botoes}</span>
      </div>
      {pct !== null && (
        <span className="mem-barra" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </span>
      )}
      {aberta && (
        <Confirmacao
          est={calculando ? null : est}
          tentar={() => calcular(true)}
          aoFechar={() => setAberta(false)}
          confirmar={() => {
            setAberta(false);
            agir("comecar");
          }}
        />
      )}
    </li>
  );
}

function Confirmacao({
  est,
  tentar,
  aoFechar,
  confirmar,
}: {
  est: EstimativaGrafo | null;
  tentar: () => void;
  aoFechar: () => void;
  confirmar: () => void;
}) {
  const sobra = ok(est) ? Math.max(0, est.limite_mes_usd - est.gasto_mes_usd) : 0;
  return (
    <Janela
      titulo="Reconstruir o grafo?"
      aoFechar={aoFechar}
      rodape={
        <>
          {est && !ok(est) && (
            <button type="button" className="btn-pc" onClick={tentar}>
              Tentar de novo
            </button>
          )}
          <button type="button" className="btn-pc perigo" disabled={!ok(est)} onClick={confirmar}>
            Apagar e reconstruir
          </button>
        </>
      }
    >
      <p className="mem-janela-texto">
        A Alice apaga o grafo e monta de novo a partir do log das conversas. Até terminar, ela lembra pelo resto da
        memória.
      </p>
      {!est && <p className="mem-janela-texto">Calculando o custo...</p>}
      {ok(est) && (
        <dl className="rg-fatos">
          <dt>Lembranças</dt>
          <dd>{n(est.lembrancas)}</dd>
          <dt>Custo estimado</dt>
          <dd>
            {dolares(est.usd)}
            {est.provedor && PROVEDOR[est.provedor] ? `, com ${PROVEDOR[est.provedor]}` : ""}
          </dd>
          <dt>Tempo estimado</dt>
          <dd>{tempo(est.minutos)}</dd>
        </dl>
      )}
      {ok(est) && est.usd > sobra && (
        <div role="note" className="mem-alerta atencao">
          {TRIANGULO}
          <div>
            Sobram {dolares(sobra)} do limite de {mes(est.mes)}. A reconstrução para quando chegar no limite e continua
            em 1º de {mes(est.mes + 1)}, ou antes, se você subir o limite em Memória.
          </div>
        </div>
      )}
      {est && !ok(est) && (
        <div role="note" className="mem-alerta erro">
          {TRIANGULO}
          <div>
            Não consegui calcular o custo: o banco do grafo não respondeu. Confira em Este computador se a Memória em
            grafo está funcionando.
          </div>
        </div>
      )}
    </Janela>
  );
}
