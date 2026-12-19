import { useEffect, useRef, useState } from "react";
import { type ApiAlice, dia, diaEHora, type Segredo, TIPOS_DE_SEGREDO, type UsoSegredo } from "../nucleo";
import { useConfirmar } from "./dialogo";

type Props = { api: ApiAlice; anunciar: (t: string) => void };

type Estado = { segredos: Segredo[] } | { erro: string } | null;

export function TelaCofre({ api, anunciar }: Props) {
  const confirmar = useConfirmar();
  const [estado, setEstado] = useState<Estado>(null);
  // Se recarregar falhar, os últimos usos ficam como estavam (igual ao antigo).
  const [usos, setUsos] = useState<UsoSegredo[] | null>(null);
  const [aviso, setAvisoEstado] = useState<{ texto: string; ruim: boolean } | null>(null);
  const nome = useRef<HTMLInputElement>(null);
  const tipo = useRef<HTMLSelectElement>(null);
  const desc = useRef<HTMLInputElement>(null);
  const valor = useRef<HTMLInputElement>(null);

  async function recarregar() {
    try {
      const [segredos, usos] = await Promise.all([api.segredos(), api.usos()]);
      setEstado({ segredos });
      setUsos(usos);
    } catch (e) {
      setEstado({ erro: (e as Error).message });
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: carrega uma vez ao abrir a tela
  useEffect(() => {
    recarregar();
  }, []);

  const avisar = (texto: string, ruim: boolean) => setAvisoEstado({ texto, ruim });

  async function trocar(s: Segredo) {
    const v = await confirmar({
      titulo: `Trocar o valor de ${s.nome}`,
      texto: "O valor antigo é apagado. O novo fica cifrado e não volta a aparecer.",
      rotuloSim: "Trocar valor",
      rotuloNao: "Cancelar",
      perigo: false,
      campo: { rotulo: "Novo valor" },
    });
    if (!v) return;
    try {
      await api.trocarValor(s.nome, v);
      await recarregar();
      anunciar("Valor trocado.");
    } catch (e) {
      avisar(`Não consegui trocar: ${(e as Error).message}`, true);
    }
  }

  async function apagar(s: Segredo) {
    const sim = await confirmar({
      titulo: `Apagar ${s.nome}?`,
      texto: "O valor sai do cofre e não dá para recuperar.",
      rotuloSim: "Apagar",
      rotuloNao: "Manter",
    });
    if (!sim) return;
    try {
      await api.apagarSegredo(s.nome);
      await recarregar();
      anunciar("Segredo apagado.");
    } catch (e) {
      avisar(`Não consegui apagar: ${(e as Error).message}`, true);
    }
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!nome.current || !tipo.current || !desc.current || !valor.current) return;
    const corpo = {
      nome: nome.current.value.trim(),
      valor: valor.current.value,
      tipo: tipo.current.value,
      descricao: desc.current.value.trim(),
    };
    valor.current.value = ""; // o valor não fica na tela depois do envio
    try {
      await api.guardarSegredo(corpo);
      nome.current.value = "";
      desc.current.value = "";
      avisar("Guardado no cofre.", false);
      anunciar("Segredo guardado.");
      await recarregar();
    } catch (err) {
      avisar(`${(err as Error).message} Digite o valor de novo.`, true);
    }
    corpo.valor = "";
  }

  return (
    <div className="pagina">
      <div className="pagina-miolo">
        <div className="col-lista">
          <h1>Cofre de segredos</h1>
          <p className="lide">
            A Alice sabe que estes segredos existem, mas nunca vê o valor. Só o programa no seu computador usa, e cada
            uso fica no histórico.
          </p>
          <ul className="segredos">
            {estado && "erro" in estado ? (
              <li>
                <span className="vazio-lista">{`Não consegui abrir o cofre: ${estado.erro}`}</span>
              </li>
            ) : estado && !estado.segredos.length ? (
              <li>
                <span className="vazio-lista">
                  Nenhum segredo guardado. Cadastre o primeiro ao lado: o valor fica cifrado neste computador.
                </span>
              </li>
            ) : (
              estado?.segredos.map((s) => (
                <ItemSegredo key={s.nome} s={s} trocar={() => trocar(s)} apagar={() => apagar(s)} />
              ))
            )}
          </ul>
          <h2>Últimos usos</h2>
          <ul className="usos">
            {usos ? (
              usos.length ? (
                usos
                  .slice(0, 8)
                  .map((u) => (
                    <li key={`${u.em}|${u.nome}|${u.quem}|${u.motivo}`}>
                      {`${diaEHora(u.em)} · ${u.nome} · ${u.quem}, ${u.motivo}`}
                    </li>
                  ))
              ) : (
                <li>Nenhum uso ainda.</li>
              )
            ) : null}
          </ul>
        </div>
        <form className="form-segredo" onSubmit={guardar}>
          <h2>Novo segredo</h2>
          <div className="campo">
            <label htmlFor="nome">Nome</label>
            <input ref={nome} id="nome" type="text" placeholder="openai" required maxLength={80} autoComplete="off" />
          </div>
          <div className="campo">
            <label htmlFor="tipo">Tipo</label>
            <select ref={tipo} id="tipo">
              {Object.entries(TIPOS_DE_SEGREDO).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor="desc">Para que serve</label>
            <input ref={desc} id="desc" type="text" placeholder="Chave pessoal" maxLength={300} autoComplete="off" />
          </div>
          <div className="campo">
            <label htmlFor="valor">Valor</label>
            <input ref={valor} id="valor" type="password" required autoComplete="new-password" />
            <span className="ajuda">
              Fica cifrado neste computador e não volta a aparecer, nem aqui nem para a Alice.
            </span>
          </div>
          <button className="btn" type="submit">
            Guardar no cofre
          </button>
          <p className={`msg-form${aviso ? (aviso.ruim ? " ruim" : " boa") : ""}`} role="status">
            {aviso?.texto}
          </p>
        </form>
      </div>
    </div>
  );
}

function ItemSegredo({ s, trocar, apagar }: { s: Segredo; trocar: () => void; apagar: () => void }) {
  const extra = [`${s.criado_em === s.rotacionado_em ? "Guardado em " : "Trocado em "}${dia(s.rotacionado_em)}`];
  if (s.validade) extra.push(`Vence em ${dia(s.validade)}`);
  return (
    <li>
      <div className="info">
        <div className="nome">{s.nome}</div>
        <div className="meta">{[s.descricao, TIPOS_DE_SEGREDO[s.tipo] || s.tipo].filter(Boolean).join(" · ")}</div>
        <div className="meta pequeno">{extra.join(" · ")}</div>
      </div>
      <button className="btn sec pequeno" type="button" onClick={trocar}>
        Trocar valor
      </button>
      <button className="btn texto-perigo" type="button" onClick={apagar}>
        Apagar
      </button>
    </li>
  );
}
