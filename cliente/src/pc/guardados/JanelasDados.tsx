/** As janelas de Dados e notas: dado novo, editar um grupo, nota nova ou editada e proteger no cofre. */
import { useEffect, useState } from "react";
import { useDadoNovo } from "../../comum/guardados";
import type { ApiAlice, Dado } from "../../nucleo";
import { Ic } from "../pecas";
import { Campos, CampoTexto, Janela } from "./pecas";

type Quem = "alice" | "eu";
function QuemPodeLer({ valor, nota, aoMudar }: { valor: Quem; nota?: boolean; aoMudar: (q: Quem) => void }) {
  const opcoes: [Quem, string, string][] = [
    ["alice", "Eu e a Alice", "Ela usa quando precisar e repete igual."],
    [
      "eu",
      "Só eu",
      nota
        ? "Vai para o cofre. A Alice sabe que a nota existe, mas não lê nem usa."
        : "Vai para o cofre. Ela usa com o seu sim, sem ler.",
    ],
  ];
  return (
    <fieldset className="gd-quem">
      <legend className="gd-rot">Quem pode ler?</legend>
      {opcoes.map(([v, t, s]) => (
        <label key={v}>
          <input type="radio" name="quem-le" checked={valor === v} onChange={() => aoMudar(v)} />
          <span>
            {t}
            <small>{s}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Ruim({ children }: { children: React.ReactNode }) {
  return (
    <span className="gd-ajuda ruim" role="alert">
      <Ic n="alert" t={16} e="2" />
      {children}
    </span>
  );
}

export function JanelaDado({
  api,
  grupo,
  aoGuardar,
  aoFechar,
}: {
  api: ApiAlice;
  /** com um grupo, é a janela de editar o que já está guardado */
  grupo?: { sobre: string; itens: Dado[] };
  aoGuardar: (r: { sobre: string; item?: string }) => void;
  aoFechar: () => void;
}) {
  const f = useDadoNovo({ api, grupo, aoGuardar });
  return (
    <Janela
      titulo={grupo ? `Editar ${grupo.sobre}` : "Novo dado"}
      sim={grupo ? "Salvar" : "Guardar"}
      ocupado={f.ocupado}
      aoEnviar={() => f.guardar()}
      aoFechar={aoFechar}
    >
      <CampoTexto rotulo="Sobre o quê?" valor={f.sobre} aoMudar={f.setSobre} foco={!grupo} />
      <Campos campos={f.campos} erro={f.falta} aoMudar={f.setCampos} />
      {f.jaTem && (
        <div className="gd-coluna">
          <Ruim>{f.jaTem.texto}</Ruim>
          <div className="fe-acoes">
            <button
              type="button"
              className="fe-btn sec"
              disabled={f.ocupado}
              onClick={() => f.guardar({ trocar: true })}
            >
              Trocar o valor
            </button>
            <button
              type="button"
              className="fe-btn sec"
              disabled={f.ocupado}
              onClick={() => f.guardar({ com_numero: true })}
            >
              Guardar como {f.jaTem.nome} 2
            </button>
          </div>
        </div>
      )}
      {!grupo && <QuemPodeLer valor={f.quem} aoMudar={f.setQuem} />}
      {f.erro && <Ruim>{f.erro}</Ruim>}
    </Janela>
  );
}

export function JanelaNota({
  titulo,
  sim = "Guardar",
  nome: antes = "",
  texto: textoAntes = "",
  semQuem,
  aoGuardar,
  aoFechar,
}: {
  titulo: string;
  sim?: string;
  nome?: string;
  texto?: string;
  /** editando: quem lê muda na página da nota, não aqui */
  semQuem?: boolean;
  aoGuardar: (n: { nome: string; texto: string; quem: Quem }) => Promise<void>;
  aoFechar: () => void;
}) {
  const [nome, setNome] = useState(antes);
  const [texto, setTexto] = useState(textoAntes);
  const [quem, setQuem] = useState<Quem>("alice");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <Janela
      titulo={titulo}
      sim={sim}
      ocupado={ocupado}
      aoFechar={aoFechar}
      aoEnviar={() => {
        if (!nome.trim() || !texto.trim()) return setErro(nome.trim() ? "Escreva a nota." : "Dê um nome para a nota.");
        setOcupado(true);
        setErro(null);
        aoGuardar({ nome: nome.trim(), texto, quem }).catch((e) => {
          setErro((e as Error).message);
          setOcupado(false);
        });
      }}
    >
      <CampoTexto rotulo="Nome" valor={nome} aoMudar={setNome} foco />
      <CampoTexto rotulo="Nota" valor={texto} aoMudar={setTexto} linhas={semQuem ? 12 : 4} />
      {!semQuem && <QuemPodeLer nota valor={quem} aoMudar={setQuem} />}
      {erro && <Ruim>{erro}</Ruim>}
    </Janela>
  );
}

/** "Proteger a placa no cofre?", com a mensagem em que ele contou, se ela ainda existe. */
export function ProtegerDado({
  api,
  dado,
  proteger,
  aoProteger,
  aoFechar,
}: {
  api: ApiAlice;
  dado: Pick<Dado, "id" | "nome">;
  /** quem protege é o cartão da conversa, que também muda */
  proteger?: (esquecer: boolean) => Promise<void>;
  aoProteger: (r?: { item: string; nome: string }) => void;
  aoFechar: () => void;
}) {
  const [antes, setAntes] = useState<{ mensagens: number; titulo: string } | null>(null);
  const [esquecer, setEsquecer] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    api
      .antesDeProteger(dado.id)
      .then(setAntes)
      .catch(() => setAntes({ mensagens: 0, titulo: "" }));
  }, [api, dado.id]);
  const uma = antes?.mensagens === 1;
  return (
    <Janela
      titulo={`Proteger ${dado.nome} no cofre?`}
      larga={440}
      sim="Proteger"
      pronto={!!antes}
      ocupado={ocupado}
      aoFechar={aoFechar}
      aoEnviar={async () => {
        setOcupado(true);
        try {
          const junto = esquecer && !!antes?.mensagens;
          if (proteger) {
            await proteger(junto);
            aoProteger();
          } else aoProteger(await api.protegerDado(dado.id, junto));
        } catch (e) {
          setErro((e as Error).message);
          setOcupado(false);
        }
      }}
    >
      <p className="fe-p">A Alice deixa de ler o valor e passa a pedir o seu sim para usar.</p>
      {!!antes?.mensagens && (
        <label className="fe-marcar">
          <input type="checkbox" checked={esquecer} onChange={(e) => setEsquecer(e.target.checked)} />
          <span>
            {uma ? "Esquecer também a mensagem em que você contou" : "Esquecer também as mensagens em que você contou"}
            <small>
              Sem isso, ela ainda acha o valor {antes.titulo ? `em ${antes.titulo}` : "na conversa"}
              {uma ? "." : " e em outras mensagens."}
            </small>
          </span>
        </label>
      )}
      {erro && <Ruim>{erro}</Ruim>}
    </Janela>
  );
}
