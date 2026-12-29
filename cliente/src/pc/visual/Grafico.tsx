/** Os quatro gráficos: barras, colunas, linha e partes de um todo. A geometria vem do núcleo; aqui entram mouse e teclado. */
import { useState } from "react";
import {
  COR_FRACA,
  CORES_DAS_SERIES,
  corDaSerie,
  desenharColunas,
  desenharLinha,
  type Forma,
  type Grafico,
  partesDe,
  rotuloInteiro,
  valorDe,
} from "../../nucleo";
import { useMensagem } from "./contexto";

export const Legenda = ({ itens }: { itens: [string, string][] }) => (
  <div className="vs-legenda">
    {itens.map(([t, cor]) => (
      <span key={t}>
        <i style={{ background: cor }} />
        {t}
      </span>
    ))}
  </div>
);

export function UmaForma({ f }: { f: Forma }) {
  if (f.k === "bola") return <circle cx={f.x} cy={f.y} r={f.r} fill={f.cor} stroke="#fff" strokeWidth="2" />;
  if (f.k === "texto")
    return (
      <text x={f.x} y={f.y} fontSize={f.t} fontWeight={f.peso} fill={f.cor} textAnchor={f.lado}>
        {f.v}
      </text>
    );
  return (
    <path
      d={f.d}
      fill={f.cor ?? "none"}
      stroke={f.traco}
      strokeWidth={f.grossura}
      strokeDasharray={f.tracejado}
      strokeLinecap={f.cor || f.tracejado ? undefined : "round"}
      strokeLinejoin="round"
      opacity={f.opaco}
    />
  );
}

export function DesenhoDoGrafico({ g, w = 598, h }: { g: Grafico; w?: number; h?: number }) {
  if (g.tipo === "barras") return <Barras itens={g.rotulos.map((r, i) => barra(g, r, i))} />;
  if (g.tipo === "partes") return <Partes g={g} />;
  return <Eixos g={g} w={w} h={h ?? (g.tipo === "colunas" ? 214 : 210)} />;
}

const barra = (g: Grafico, nome: string, i: number) => {
  const v = g.series[0].valores[i];
  return {
    nome,
    v: v ?? 0,
    texto: v === null ? "sem dado" : valorDe(g, v),
    fraca: g.estimativa.includes(i) || (g.destaque !== null && g.destaque !== i),
  };
};

export function Barras({ itens }: { itens: { nome: string; v: number; texto: string; fraca?: boolean }[] }) {
  const max = Math.max(...itens.map((b) => b.v)) || 1;
  const sobra = Math.max(84, ...itens.map((b) => b.texto.length * 8.6 + 12));
  return (
    <ul className="vs-barras">
      {itens.map((b) => (
        <li key={b.nome}>
          <span>{b.nome}</span>
          <span>
            <i
              className={b.fraca ? "fraca" : undefined}
              style={{ width: `calc((100% - ${sobra}px) * ${(b.v / max).toFixed(3)})` }}
            />
            <b>{b.texto}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Partes({ g }: { g: Grafico }) {
  const ps = partesDe(g);
  return (
    <>
      <div className="vs-partes" role="img" aria-label={g.frase}>
        {ps.map((p) => (
          <span
            key={p.nome}
            className={p.parte < 0.075 ? "fina" : undefined}
            style={{ flex: p.parte, background: p.fundo, color: p.letra }}
          >
            {`${Math.round(p.parte * 100)}%`}
          </span>
        ))}
      </div>
      <Legenda itens={ps.map((p) => [`${p.nome}, ${p.texto}`, p.fundo])} />
    </>
  );
}

const DICA = { w: 124, h: 44 };
function Eixos({ g, w, h }: { g: Grafico; w: number; h: number }) {
  const { foto } = useMensagem();
  const [ativo, setAtivo] = useState<number | null>(null);
  const d = (g.tipo === "colunas" ? desenharColunas : desenharLinha)(g, { w, h }, ativo);
  const n = g.rotulos.length;
  const perto = (x: number) => d.xs.reduce((m, v, i) => (Math.abs(v - x) < Math.abs(d.xs[m] - x) ? i : m), 0);
  const valores = ativo === null ? [] : g.series.map((s) => ({ nome: s.nome, v: valorDe(g, s.valores[ativo]) }));
  const altura = DICA.h + Math.max(0, valores.length - 1) * 17;
  const largura = Math.max(
    DICA.w,
    ...valores.map((v) => (valores.length > 1 ? v.nome.length + 2 : 0) * 7.5 + v.v.length * 8 + 24),
  );
  const x = ativo === null ? 0 : Math.max(0, Math.min(w - largura, d.xs[ativo] - largura / 2));
  const y = ativo === null ? 0 : d.ys[ativo] - altura - 14 < -8 ? d.ys[ativo] + 14 : d.ys[ativo] - altura - 14;
  return (
    <>
      {g.series.length > 1 && g.tipo === "colunas" && (
        <Legenda itens={g.series.map((s, i) => [s.nome, corDaSerie(g, i)])} />
      )}
      <svg
        role="img"
        aria-label={
          ativo === null
            ? g.frase
            : `${rotuloInteiro(g.rotulos[ativo])}: ${valores.map((v) => `${v.nome} ${v.v}`.trim()).join(", ")}`
        }
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        className={foto ? "vs-graf" : "vs-graf vs-graf-toque"}
        tabIndex={foto ? undefined : 0}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          if (r.width) setAtivo(perto(((e.clientX - r.left) / r.width) * w));
        }}
        onPointerLeave={() => setAtivo(null)}
        onBlur={() => setAtivo(null)}
        onKeyDown={(e) => {
          const anda = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
          if (e.key === "Escape" && ativo !== null) {
            setAtivo(null);
            e.stopPropagation();
          } else if (anda) {
            setAtivo(ativo === null ? (anda > 0 ? 0 : n - 1) : Math.max(0, Math.min(n - 1, ativo + anda)));
            e.preventDefault();
          }
        }}
      >
        {d.formas.map((f, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: formas na ordem do desenho
          <UmaForma key={i} f={f} />
        ))}
        {ativo !== null && (
          <g pointerEvents="none">
            <rect x={x} y={y} width={largura} height={altura} rx="8" fill="#1B1F3B" />
            <text x={x + largura / 2} y={y + 19} fontSize="12" fill="#D6D8F0" textAnchor="middle">
              {rotuloInteiro(g.rotulos[ativo])}
            </text>
            {valores.map((v, i) => (
              <text
                key={v.nome}
                x={x + largura / 2}
                y={y + 36 + i * 17}
                fontSize="14"
                fontWeight="600"
                fill="#fff"
                textAnchor="middle"
              >
                {valores.length > 1 ? `${v.nome}: ${v.v}` : v.v}
              </text>
            ))}
          </g>
        )}
      </svg>
      {g.estimativa.length > 0 && (
        <Legenda
          itens={[
            ...(g.estimativa.length < n ? [["Já certo", CORES_DAS_SERIES[0]] as [string, string]] : []),
            ["Estimativa minha", COR_FRACA],
          ]}
        />
      )}
    </>
  );
}
