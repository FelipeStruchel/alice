/**
 * Ajustes > Modo avançado: Versões do núcleo e das peças. Quadros 1 a 4 de "Versões do núcleo e das peças, refeita"
 * (aprovados em 29/12/2026), no canvas "Alice: peças instaláveis". Substituem a linha e o quadro 6 de 21/12, que
 * falavam em seguir a main do GitHub: a main ficou só na linha de comando. O quadro 5 (beta) é só a direção.
 */
import { useCallback, useEffect, useState } from "react";
import { type EstadoNucleo, type Peca, ponte } from "./appPc";
import { Janela } from "./TelaMemoria";

type Situacao = { texto: string; tom: "ok" | "espera" | "erro" | "andando"; espera: boolean };

const EM_DIA: Situacao = { texto: "Em dia", tom: "ok", espera: false };

/** O que a linha de uma peça diz na janela: em dia, esperando o sim, atualizando ou não atualizou. */
export function situacaoDaPeca(p: Peca): Situacao {
  const para = p.atualizacao?.para;
  if (!para) return EM_DIA;
  if (p.trabalhando === "atualizar") return { texto: `Atualizando para ${para}...`, tom: "andando", espera: false };
  if (p.erro) return { texto: `Não atualizou para ${para}. O erro está em Registros.`, tom: "erro", espera: false };
  if (p.atualizacao?.espera_voce || p.atualizar_sozinha === false)
    return { texto: `${para} espera o seu sim`, tom: "espera", espera: true };
  return { texto: `${para} entra sozinha`, tom: "ok", espera: false };
}

export function situacaoDoNucleo(n: EstadoNucleo, sozinho: boolean): Situacao {
  if (n.trabalhando) return { texto: `Atualizando para ${n.trabalhando.para}...`, tom: "andando", espera: false };
  if (!n.nova) return EM_DIA;
  if (n.erro?.para === n.nova.versao)
    return { texto: `Não atualizou para ${n.nova.versao}. O erro está em Registros.`, tom: "erro", espera: false };
  if (n.nova.espera_voce || !sozinho)
    return { texto: `${n.nova.versao} espera o seu sim`, tom: "espera", espera: true };
  return { texto: `${n.nova.versao} entra sozinha`, tom: "ok", espera: false };
}

const TITULO = "Versões do núcleo e das peças";

export function Versoes() {
  const app = ponte();
  const [versaoApp, setVersaoApp] = useState("");
  const [nucleo, setNucleo] = useState<EstadoNucleo | null>(null);
  // undefined: ainda lendo; null: a Alice (o supervisor) não respondeu
  const [pecas, setPecas] = useState<Peca[] | null | undefined>(undefined);
  const [sozinho, setSozinho] = useState(true);
  const [aberta, setAberta] = useState(false);

  const ler = useCallback(() => {
    if (!app) return;
    app.nucleo?.().then(setNucleo, () => {});
    app.pecas().then(
      (r) => setPecas(r.pecas),
      () => setPecas(null),
    );
    app.ajustes().then(
      (a) => setSozinho(a.nucleoSozinho !== false),
      () => {},
    );
  }, [app]);

  useEffect(() => {
    if (!app?.nucleo) return;
    app.info().then(
      (i) => setVersaoApp(i.versao),
      () => {},
    );
    ler();
    const t = setInterval(ler, aberta || nucleo?.trabalhando ? 3000 : 15000);
    const sair = app.aoNucleo?.(setNucleo);
    return () => {
      clearInterval(t);
      sair?.();
    };
  }, [app, ler, aberta, nucleo?.trabalhando]);

  if (!app?.nucleo || pecas === undefined) return null;

  const ligada = pecas !== null && !!nucleo?.versao;
  const sitNucleo = nucleo ? situacaoDoNucleo(nucleo, sozinho) : EM_DIA;
  const sitPecas = (pecas ?? []).map((p) => ({ p, s: situacaoDaPeca(p) }));
  const esperando = (ligada ? [sitNucleo, ...sitPecas.map((x) => x.s)] : []).filter((s) => s.espera).length;
  const chave = sozinho && (pecas ?? []).every((p) => p.atualizar_sozinha !== false);
  const nPecas = pecas?.length ?? 0;

  let texto: string;
  if (!ligada) texto = `App ${versaoApp}. Precisa da Alice ligada para mostrar o núcleo e as peças.`;
  else {
    const quais =
      nPecas === 0
        ? `App ${versaoApp} e núcleo ${nucleo?.versao}.`
        : `App ${versaoApp}, núcleo ${nucleo?.versao} e ${nPecas} ${nPecas === 1 ? "peça" : "peças"}.`;
    texto =
      esperando === 0
        ? `${quais} Tudo em dia.`
        : esperando === 1
          ? `${quais} Uma versão nova espera o seu sim.`
          : `${quais} ${esperando} versões novas esperam o seu sim.`;
  }

  const mudarChave = (sim: boolean) => {
    setSozinho(sim);
    app.versoesSozinha?.(sim).then(
      (r) => {
        setSozinho(r.nucleoSozinho);
        setPecas(r.pecas);
      },
      () => ler(),
    );
  };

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
          <path d="M20 12a8 8 0 1 1-2.3-5.6" />
          <path d="M20 4v4h-4" />
        </svg>
        <div className="aj-texto">
          <span className="aj-rotulo">{TITULO}</span>
          <span aria-live="polite">{texto}</span>
        </div>
        <span className="aj-botoes">
          <button
            type="button"
            className="btn-pc"
            disabled={!ligada && !nucleo?.trabalhando}
            onClick={() => {
              setAberta(true);
              ler();
            }}
          >
            Ver
          </button>
        </span>
      </div>
      {aberta && (
        <Janela titulo={TITULO} rotuloFechar="Fechar" aoFechar={() => setAberta(false)}>
          <p className="mem-janela-texto">
            O que está instalado neste computador. A Alice procura versão nova ao abrir e a cada 6 horas.
          </p>
          <ul className="vs-lista">
            <Item nome="App da Alice" versao={versaoApp} s={EM_DIA} />
            {nucleo?.versao && <Item nome="Núcleo da Alice" versao={nucleo.versao} s={sitNucleo} />}
            {sitPecas.map(({ p, s }) => (
              <Item
                key={p.id}
                nome={p.titulo}
                versao={`${p.versao ?? ""}${p.id === "grafo" && !p.servico_seu ? " (Neo4j)" : ""}`}
                s={s}
              />
            ))}
          </ul>
          {ligada && (
            <div className="vs-chave">
              <div className="aj-texto">
                <label htmlFor="vs-sozinha">Atualizar sozinha quando nada muda para você</label>
                <span id="vs-sozinha-t">
                  {chave
                    ? "Correções entram sozinhas, quando a Alice está parada. Se uma versão nova mudar o que ela pode fazer ou o tamanho do download, ela espera o seu sim em Este computador."
                    : "Nada atualiza sem o seu sim. As versões novas esperam em Este computador."}
                </span>
              </div>
              <input
                id="vs-sozinha"
                type="checkbox"
                role="switch"
                aria-checked={chave}
                className="aj-chave"
                checked={chave}
                aria-describedby="vs-sozinha-t"
                onChange={(e) => mudarChave(e.target.checked)}
              />
            </div>
          )}
          {esperando > 0 && (
            <p className="mem-janela-texto escuro">
              Para atualizar, abra <a href="#/computador">Este computador</a>.
            </p>
          )}
        </Janela>
      )}
    </li>
  );
}

function Item({ nome, versao, s }: { nome: string; versao: string; s: Situacao }) {
  return (
    <li>
      <span className="vs-nome">
        <span>{nome}</span>
        <span className="vs-versao">Versão {versao}</span>
      </span>
      <span className={`vs-situacao ${s.tom}`}>{s.texto}</span>
    </li>
  );
}
