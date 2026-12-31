/** O pedido do Mexer no PC: criar, mudar, arrumar, abrir ou rodar. O mesmo miolo na conversa e em Aprovações. */
import { useId, useState } from "react";
import type { SimDoMexer } from "../../comum/useMexer";
import {
  dadosFerramenta,
  destinoDoItem,
  femininoDoGrupo,
  type GrupoDoPlano,
  type LinhaMudada,
  naoDoPedido,
  type Pedido,
  RODAPE_PLANO,
  simDoPlano,
  type TelaDoPedido,
  tipoPeloNome,
  tituloDoGrupo,
} from "../../nucleo";
import { Folhinha, PastaDesenho } from "../arquivos/pecas";
import { Ic } from "../pecas";
import { Formatado } from "../visual/Texto";
import { Radios } from "./pecas";

export function FolhaDoNome({ nome, t = 26 }: { nome: string; t?: number }) {
  const { tipo, selo } = tipoPeloNome(nome);
  if (!selo) return <PastaDesenho t={t} />;
  return <Folhinha tipo={tipo ?? "texto"} selo={selo} t={t} />;
}

/** O que muda num arquivo, linha a linha. */
export function LinhasMudadas({ linhas }: { linhas: LinhaMudada[] }) {
  return (
    <section className="mx-linhas" aria-label="O que muda">
      {linhas.map((l, i) =>
        l.t === "…" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do arquivo
          <div key={i} className="corte">
            …
          </div>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do arquivo
          <div key={i} className={l.t === "+" ? "mais" : l.t === "-" ? "menos" : undefined}>
            <span aria-hidden="true">{l.t}</span>
            {l.t !== " " && <span className="so-leitor">{l.t === "+" ? "Entra: " : "Sai: "}</span>}
            <span>{l.texto || " "}</span>
          </div>
        ),
      )}
    </section>
  );
}

/** O texto de um arquivo novo, como ele vai ficar. */
export function TextoDoArquivo({ nome, texto }: { nome: string; texto: string }) {
  const [tudo, setTudo] = useState(false);
  const longo = texto.length > 1400 || texto.split("\n").length > 22;
  return (
    <div className="mx-texto">
      <div className={longo && !tudo ? "corta" : undefined}>
        {/\.(md|markdown)$/i.test(nome) ? <Formatado texto={texto} /> : <pre>{texto}</pre>}
      </div>
      {longo && (
        <button type="button" className="fe-link" onClick={() => setTudo(!tudo)}>
          {tudo ? "Mostrar menos" : "Ver o texto todo"}
        </button>
      )}
    </div>
  );
}

const PRIMEIROS = 4;
function Grupo({ g, fora, aoTrocar }: { g: GrupoDoPlano; fora: Set<string>; aoTrocar: (id: string) => void }) {
  const [todos, setTodos] = useState(false);
  const [titulo, conta] = tituloDoGrupo(g);
  const mostra = todos || g.itens.length <= PRIMEIROS + 1 ? g.itens : g.itens.slice(0, 1);
  const resto = g.itens.length - mostra.length;
  return (
    <div>
      <h4>
        {titulo} <span>{conta}</span>
      </h4>
      <ul>
        {mostra.map((i) => {
          const vai = !fora.has(i.id);
          return (
            <li key={i.id} className={vai ? undefined : "fica"}>
              <input type="checkbox" aria-label={`Incluir ${i.de}`} checked={vai} onChange={() => aoTrocar(i.id)} />
              <FolhaDoNome nome={i.de} />
              <span className="de">{i.de}</span>
              <Ic n="direita" t={16} e="2" />
              <span className="para">{destinoDoItem(g, i, vai)}</span>
            </li>
          );
        })}
        {resto > 0 && (
          <li className="resto">
            <button type="button" className="fe-link" onClick={() => setTodos(true)}>
              {`Ver ${femininoDoGrupo(g) ? "as outras" : "os outros"} ${resto}`}
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

const Etiqueta = ({ tipo }: { tipo: TelaDoPedido["tipo"] }) => (
  <span className="gd-etiqueta">
    <Ic n={tipo === "comando" ? "comando" : tipo === "abrir" ? "programas" : "pasta"} t={15} e="2" />
    {tipo === "comando" ? "Comando no PC" : "Mexer no PC"}
  </span>
);

/** Deixar escrever onde ela só lê: uma vez, para este pedido, ou de vez. */
function Escrever({
  t,
  valor,
  aoMudar,
}: {
  t: TelaDoPedido & { escrever: { pasta: string; nome: string } };
  valor: "uma" | "sempre";
  aoMudar: (v: "uma" | "sempre") => void;
}) {
  const id = useId();
  const uma =
    t.tipo === "plano"
      ? ["Só este plano", "Arrumo o que você marcou e a pasta volta a ser só para ler."]
      : [
          "Só este arquivo",
          t.tipo === "criar"
            ? `Crio ${t.nome} e a pasta volta a ser só para ler.`
            : `Mudo ${"nome" in t ? t.nome : "o arquivo"} e a pasta volta a ser só para ler.`,
        ];
  return (
    <Radios
      nome={id}
      rotulo={`Posso escrever em ${t.escrever.nome}?`}
      valor={valor}
      aoMudar={aoMudar}
      opcoes={[
        { valor: "uma", texto: uma[0], sobre: uma[1] },
        {
          valor: "sempre",
          texto: "Sempre que você pedir",
          sobre: "A pasta passa para Ler e escrever. Cada mudança continua esperando o seu sim.",
        },
      ]}
    />
  );
}

export type AcoesDoPedido = {
  aprovar: (o?: SimDoMexer) => void;
  recusar: () => void;
  ocupado: boolean;
  /** na conversa: escrever na caixa e mandar por ele */
  escrever?: (t: string) => void;
  dizer?: (t: string) => void;
};

/** O cartão que espera o sim. `solto`: em Aprovações, sem a caixa em volta nem a etiqueta. */
export function PedidoDoMexer({
  p,
  t,
  acoes,
  solto,
}: {
  p: Pedido;
  t: TelaDoPedido;
  acoes: AcoesDoPedido;
  solto?: boolean;
}) {
  const [fora, setFora] = useState<Set<string>>(
    () => new Set(t.tipo === "plano" ? t.grupos.flatMap((g) => g.itens.filter((i) => !i.vai).map((i) => i.id)) : []),
  );
  const [escrever, setEscrever] = useState<"uma" | "sempre">("uma");
  const [livre, setLivre] = useState(false);
  const [vendo, setVendo] = useState(false);
  const pasta = "escrever" in t ? t.escrever : undefined;
  const d = dadosFerramenta(p);
  const liberar = d?.liberar;
  const sim = (texto: string, desligado = false) => (
    <button
      type="button"
      className="fe-btn"
      disabled={acoes.ocupado || desligado}
      onClick={() => acoes.aprovar({ fora, escrever: pasta && escrever, nao_perguntar: livre })}
    >
      {d?.tarefa && !pasta ? "Fazer agora" : texto}
    </button>
  );
  const nao = (classe = "sec") => (
    <button
      type="button"
      className={`fe-btn ${solto ? "perigo" : classe}`}
      disabled={acoes.ocupado}
      onClick={acoes.recusar}
    >
      {solto ? "Recusar" : naoDoPedido(t)}
    </button>
  );
  const caixa = (titulo: string, largura: string, miolo: React.ReactNode) => (
    <section className={solto ? "mx-pedido solto" : `gd-pedir mx-pedido ${largura}`} aria-label="Pedido da Alice">
      {!solto && <Etiqueta tipo={t.tipo} />}
      <h3>{titulo}</h3>
      {solto && d?.tarefa && (
        <p className="fe-p">Tarefa agendada não muda nada no PC sozinha. Ela deixa o pedido aqui e espera você.</p>
      )}
      {miolo}
    </section>
  );
  const naoPerguntar = liberar && !pasta && (
    <label className="fe-marcar">
      <input type="checkbox" checked={livre} onChange={(e) => setLivre(e.target.checked)} />
      <span>{`Não perguntar mais para ${liberar}`}</span>
    </label>
  );
  const aEscrever = pasta && (
    <Escrever
      t={{ ...t, escrever: pasta } as Parameters<typeof Escrever>[0]["t"]}
      valor={escrever}
      aoMudar={setEscrever}
    />
  );

  switch (t.tipo) {
    case "criar":
      return caixa(
        pasta ? `Posso escrever em ${pasta.nome}?` : `Criar ${t.nome} em ${t.onde}?`,
        "m680",
        <>
          {aEscrever}
          {t.texto && (!pasta || vendo) && <TextoDoArquivo nome={t.nome} texto={t.texto} />}
          {naoPerguntar}
          <div className="fe-acoes">
            {sim(pasta ? "Deixar" : "Criar")}
            {nao()}
          </div>
          {pasta && acoes.dizer && (
            <p className="mx-pe">
              Se preferir, eu mostro aqui e você salva onde quiser.{" "}
              <button
                type="button"
                className="fe-link"
                onClick={() => {
                  if (t.texto) return setVendo(!vendo);
                  acoes.recusar();
                  acoes.dizer?.(`Me mostre ${t.nome} aqui na conversa, que eu salvo onde quiser.`);
                }}
              >
                {vendo ? "Esconder" : "Mostrar aqui"}
              </button>
            </p>
          )}
        </>,
      );
    case "mudar":
      if (!pasta && !solto)
        return (
          <div className="mx-mudar">
            <div className="gd-linha mx-linha neutra">
              <Ic n="pen" t={20} />
              <span className="txt">
                Mudar <strong>{t.nome}</strong>: {t.o_que}.
              </span>
              <span className="acoes">
                {sim("Salvar no arquivo")}
                <button type="button" className="fe-link" aria-expanded={vendo} onClick={() => setVendo(!vendo)}>
                  {vendo ? "Esconder" : "Ver o que muda"}
                </button>
              </span>
            </div>
            {vendo && (
              <>
                <LinhasMudadas linhas={t.linhas} />
                <button type="button" className="fe-link" disabled={acoes.ocupado} onClick={acoes.recusar}>
                  Deixar como está
                </button>
              </>
            )}
          </div>
        );
      return caixa(
        pasta ? `Posso escrever em ${pasta.nome}?` : `Mudar ${t.nome}: ${t.o_que}.`,
        "m680",
        <>
          {pasta && <p className="fe-p">{`Quero mudar ${t.nome}: ${t.o_que}.`}</p>}
          <LinhasMudadas linhas={t.linhas} />
          {aEscrever}
          <div className="fe-acoes">
            {sim(pasta ? "Deixar" : "Salvar no arquivo")}
            {nao()}
          </div>
        </>,
      );
    case "plano": {
      const n = t.total - fora.size;
      return caixa(
        t.titulo,
        "m780",
        <>
          <p className="fe-p">Nada mudou ainda. Tire a marca do que você quer deixar como está.</p>
          <div className="mx-plano">
            {t.grupos.map((g, i) => (
              <Grupo
                // biome-ignore lint/suspicious/noArrayIndexKey: grupos na ordem do plano
                key={i}
                g={g}
                fora={fora}
                aoTrocar={(id) =>
                  setFora((f) => {
                    const r = new Set(f);
                    if (!r.delete(id)) r.add(id);
                    return r;
                  })
                }
              />
            ))}
          </div>
          {t.pulados.length > 0 && (
            <p className="mx-pe">
              {t.pulados.map((x) => `${x.nome} ficou de fora: ${x.motivo.replace(/\.$/, "")}.`).join(" ")}
            </p>
          )}
          {pasta && (
            <div>
              <h4 className="mx-ate">{`Posso escrever em ${pasta.nome}?`}</h4>
              {aEscrever}
            </div>
          )}
          <div className="fe-acoes">
            {sim(simDoPlano(n), !n)}
            {acoes.escrever && (
              <button type="button" className="fe-btn sec" onClick={() => acoes.escrever?.("Muda o plano: ")}>
                Mudar o plano
              </button>
            )}
            {pasta ? nao() : nao("liso")}
          </div>
          <p className="mx-pe">{RODAPE_PLANO}</p>
        </>,
      );
    }
    case "abrir":
      return caixa(
        `Abrir o ${t.programa}${t.arquivo ? ` em ${t.arquivo}` : ""}?`,
        "m680",
        <>
          {naoPerguntar}
          <div className="fe-acoes">
            {sim("Abrir")}
            {nao()}
          </div>
        </>,
      );
    case "comando":
      return caixa(
        t.titulo,
        "m760",
        <>
          <p className="fe-p">{t.explica}</p>
          <div>
            <h4 className="mx-comando">O comando, como ele vai rodar</h4>
            <pre className="mx-pre">{t.comandos.join("\n")}</pre>
          </div>
          <dl className="fe-dl mx-dl">
            {[
              ["Roda em", t.mexe_em === t.onde ? "" : t.onde],
              ["Mexe em", t.mexe_em],
              ["Usa a internet", t.internet ? "Sim" : "Não"],
              ["Pode demorar", t.demora],
            ].map(
              ([r, v]) =>
                v && (
                  <div key={r}>
                    <dt>{r}</dt>
                    <dd>{v}</dd>
                  </div>
                ),
            )}
          </dl>
          <div className="fe-acoes">
            {sim("Rodar")}
            {nao()}
          </div>
        </>,
      );
  }
}
