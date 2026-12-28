/** O cartão que a Alice deixa sob a resposta: lembrete, tarefa agendada, mudar ou apagar um lembrete, e o atalho para
 * um pedido em Aprovações. Nada acontece sem o clique dele (quadros 1 a 3 do canvas "Alice: lembretes e Avisos"). */
import { useState } from "react";
import type { ApiAlice, CartaoAlice, Frente, ItemCartao, MudancaCartao, NomeDesenho } from "../../nucleo";
import { fichasDeQuando } from "../../nucleo";
import { Ic } from "../pecas";
import {
  Alerta,
  avisarQueMudou,
  CampoTexto,
  Fichas,
  FrenteOuSem,
  hashDoLembrete,
  SeletorFrente,
  useEstiloLembretes,
  useLeitura,
} from "./comum";

const SELOS: Record<CartaoAlice["tipo"], { icone: NomeDesenho; nome: string; classe: string }> = {
  lembrete: { icone: "bell", nome: "Lembrete", classe: "" },
  mudar: { icone: "bell", nome: "Lembrete", classe: "" },
  apagar: { icone: "bell", nome: "Lembrete", classe: "" },
  tarefa: { icone: "clock", nome: "Tarefa agendada", classe: " tarefa" },
  pedido: { icone: "check", nome: "Pedido de aprovação", classe: " pedido" },
};

const OUTRA_HORA = "Escolher outra hora";
const NAO_DEU: Record<CartaoAlice["tipo"], string> = {
  lembrete: "Não consegui criar o lembrete agora. Tente de novo.",
  tarefa: "Não consegui agendar a tarefa agora. Tente de novo.",
  mudar: "Não consegui mudar o lembrete agora. Tente de novo.",
  apagar: "Não consegui apagar o lembrete agora. Tente de novo.",
  pedido: "",
};

type Props = {
  api: ApiAlice;
  cartao: CartaoAlice;
  frentes: Frente[];
  anunciar: (t: string) => void;
};

export function CartoesDaResposta({ itens, ...p }: Omit<Props, "cartao"> & { itens: CartaoAlice[] }) {
  useEstiloLembretes(itens.length > 0);
  if (!itens.length) return null;
  return (
    <div className="lb-cartoes">
      {itens.map((c) => (
        <CartaoDaAlice key={c.id} cartao={c} {...p} />
      ))}
    </div>
  );
}

function CartaoDaAlice({ api, cartao, frentes, anunciar }: Props) {
  const [c, setC] = useState(cartao);
  const [mudando, setMudando] = useState(false);
  const [falhou, setFalhou] = useState<(() => void) | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function agir(fazer: () => Promise<CartaoAlice>) {
    setOcupado(true);
    try {
      const novo = await fazer();
      setC(novo);
      setFalhou(null);
      setMudando(false);
      anunciar(novo.partes?.join("") ?? novo.frase ?? "");
      avisarQueMudou();
    } catch {
      setFalhou(() => () => agir(fazer));
    } finally {
      setOcupado(false);
    }
  }
  const aceitar = (m: MudancaCartao = {}) => agir(() => api.aceitarCartao(c.id, m));
  const recusar = () => agir(() => api.recusarCartao(c.id));
  const desfazer = () => agir(() => api.desfazerCartao(c.id));

  if (c.partes || ["recusado", "apagado"].includes(c.situacao))
    return <Resolvido c={c} falhou={!!falhou} aceitar={() => aceitar()} desfazer={desfazer} />;
  if (c.tipo === "pedido") return <Pedido c={c} />;

  const item = c.itens[0];
  const selo = SELOS[c.tipo];
  const varios = c.itens.length > 1;
  return (
    <section className="lb-cartao" aria-label="Cartão da Alice">
      <span className={`lb-selo${selo.classe}`}>
        <Ic n={selo.icone} t={15} e="2" />
        {varios ? `${c.itens.length} lembretes` : selo.nome}
      </span>
      {falhou ? (
        <>
          <h3>{varios ? c.itens.map((i) => i.titulo).join("; ") : item.titulo}</h3>
          {!varios && item.em && <Quando item={item} />}
          <Alerta>{NAO_DEU[c.tipo]}</Alerta>
          <div className="lb-botoes">
            <button className="lb-btn" type="button" disabled={ocupado} onClick={falhou}>
              Tentar de novo
            </button>
            <button className="lb-btn texto" type="button" disabled={ocupado} onClick={() => setFalhou(null)}>
              Agora não
            </button>
          </div>
        </>
      ) : mudando ? (
        <Mudar
          api={api}
          c={c}
          frentes={frentes}
          ocupado={ocupado}
          aoCriar={aceitar}
          aoCancelar={() => setMudando(false)}
        />
      ) : (
        <Corpo c={c} ocupado={ocupado} aceitar={aceitar} recusar={recusar} mudar={() => setMudando(true)} />
      )}
    </section>
  );
}

function Quando({ item, icone }: { item: ItemCartao; icone?: NomeDesenho }) {
  return (
    <p className="lb-quando">
      <Ic n={icone ?? (item.repete ? "repeat" : "clock")} t={18} e="1.9" />
      <span>
        {item.evento ? `${item.evento} ` : ""}
        <strong>{item.negrito}</strong>
        {item.resto ? ` ${item.resto}` : ""}
      </span>
    </p>
  );
}

type Acoes = {
  c: CartaoAlice;
  ocupado: boolean;
  aceitar: (m?: MudancaCartao) => void;
  recusar: () => void;
  mudar: () => void;
};

function Corpo({ c, ocupado, aceitar, recusar, mudar }: Acoes) {
  const item = c.itens[0];
  const [ficha, setFicha] = useState<string | null>(null);
  const [marcados, setMarcados] = useState(() => c.itens.map(() => true));
  const [naAgenda, setNaAgenda] = useState(false);
  const agoraNao = (
    <button className="lb-btn texto" type="button" disabled={ocupado} onClick={recusar}>
      Agora não
    </button>
  );
  const botaoMudar = (
    <button className="lb-btn sec" type="button" disabled={ocupado} onClick={mudar}>
      Mudar
    </button>
  );
  const principal = (rotulo: string, m: MudancaCartao = {}, desligado = false) => (
    <button className="lb-btn" type="button" disabled={ocupado || desligado} onClick={() => aceitar(m)}>
      {rotulo}
    </button>
  );

  if (c.itens.length > 1 && c.situacao === "pronto") {
    const quais = marcados.flatMap((m, i) => (m ? [i] : []));
    return (
      <>
        <ul className="lb-varios">
          {c.itens.map((i, n) => (
            <li key={`${i.titulo}-${i.em}`}>
              <label>
                <input
                  type="checkbox"
                  checked={marcados[n]}
                  onChange={(e) => setMarcados((ms) => ms.map((m, k) => (k === n ? e.target.checked : m)))}
                />
                <span>
                  <span className="lb-oque">{i.titulo}</span>
                  <span className="lb-hora">{`${i.linha ?? ""}${i.frente ? ` · frente ${i.frente.nome}` : ""}`}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="lb-botoes">
          {principal(quais.length > 1 ? `Criar os ${quais.length}` : "Criar lembrete", { quais }, !quais.length)}
          {agoraNao}
        </div>
      </>
    );
  }
  const titulo = <h3>{item.titulo}</h3>;

  if (c.situacao === "sem_hora")
    return (
      <>
        {titulo}
        <p className="lb-pergunta">Quando eu te lembro?</p>
        <Fichas
          itens={[...fichasDeQuando(new Date()), OUTRA_HORA]}
          escolhida={ficha}
          aoEscolher={(t) => (t === OUTRA_HORA ? mudar() : setFicha(t))}
        />
        <div className="lb-botoes">
          {principal("Criar lembrete", ficha ? { quando: ficha } : {}, !ficha)}
          {agoraNao}
        </div>
      </>
    );
  if (c.situacao === "antigo")
    return (
      <>
        {titulo}
        <p className="lb-quando">
          <Ic n="clock" t={18} e="1.9" />
          <span>{c.frase}</span>
        </p>
        {c.tipo !== "mudar" && (
          <div className="lb-botoes">
            <button className="lb-btn sec" type="button" onClick={mudar}>
              {OUTRA_HORA}
            </button>
          </div>
        )}
      </>
    );
  if (c.situacao === "passou")
    return (
      <>
        {titulo}
        <p className="lb-quando">
          <Ic n="clock" t={18} e="1.9" />
          <span>
            {`${item.resto} `}
            <strong>{item.negrito}</strong>
          </span>
        </p>
        <div className="lb-botoes">
          {principal("Criar para amanhã")}
          {botaoMudar}
          {agoraNao}
        </div>
      </>
    );
  if (c.situacao === "igual")
    return (
      <>
        {titulo}
        <p className="lb-quando">
          <Ic n="info" t={18} e="1.9" />
          <span>
            {"Você já tem um lembrete parecido: "}
            <strong>{c.parecido}</strong>
          </span>
        </p>
        <div className="lb-botoes">
          <button className="lb-btn" type="button" disabled={ocupado} onClick={recusar}>
            Ficar com o que já tenho
          </button>
          <button className="lb-btn sec" type="button" disabled={ocupado} onClick={() => aceitar()}>
            Criar mais um
          </button>
        </div>
      </>
    );
  if (c.tipo === "mudar")
    return (
      <>
        {titulo}
        <p className="lb-quando">
          <Ic n="clock" t={18} e="1.9" />
          <span>
            {item.dia ? `${item.dia}, ` : ""}
            <s>{item.antes}</s> <strong>{item.depois}</strong>
          </span>
        </p>
        <div className="lb-botoes">
          {principal(item.botao_sim ?? "Mudar")}
          <button className="lb-btn sec" type="button" disabled={ocupado} onClick={recusar}>
            {item.botao_nao}
          </button>
        </div>
      </>
    );
  if (c.tipo === "apagar")
    return (
      <>
        {titulo}
        <p className="lb-quando">
          <Ic n="clock" t={18} e="1.9" />
          <span>{item.linha}</span>
        </p>
        <div className="lb-botoes">
          <button className="lb-btn perigo" type="button" disabled={ocupado} onClick={() => aceitar()}>
            Apagar lembrete
          </button>
          <button className="lb-btn sec" type="button" disabled={ocupado} onClick={recusar}>
            Manter
          </button>
        </div>
      </>
    );
  if (c.tipo === "tarefa")
    return (
      <>
        {titulo}
        <Quando item={item} />
        <FrenteOuSem frente={item.frente} />
        <p className="lb-pe">
          Na hora, eu leio o que precisar e deixo um relatório na frente. Não mando mensagem nem gasto nada.
        </p>
        <div className="lb-botoes">
          {principal("Agendar tarefa")}
          <button className="lb-btn sec" type="button" disabled={ocupado} onClick={() => aceitar({ so_lembrar: true })}>
            Só me lembrar
          </button>
        </div>
      </>
    );
  return (
    <>
      {titulo}
      <Quando item={item} />
      <FrenteOuSem frente={item.frente} />
      {c.agenda && (
        <label className="lb-caixa">
          <input type="checkbox" checked={naAgenda} onChange={(e) => setNaAgenda(e.target.checked)} />
          Marcar também na Google Agenda
        </label>
      )}
      <p className="lb-pe">Na hora, eu te aviso no PC e no celular.</p>
      <div className="lb-botoes">
        {principal("Criar lembrete", c.agenda && naAgenda ? { na_agenda: true } : {})}
        {botaoMudar}
        {agoraNao}
      </div>
    </>
  );
}

function Mudar({
  api,
  c,
  frentes,
  ocupado,
  aoCriar,
  aoCancelar,
}: {
  api: ApiAlice;
  c: CartaoAlice;
  frentes: Frente[];
  ocupado: boolean;
  aoCriar: (m: MudancaCartao) => void;
  aoCancelar: () => void;
}) {
  const item = c.itens[0];
  const antigo = c.situacao === "antigo";
  const [titulo, setTitulo] = useState(item.titulo);
  const [quando, setQuando] = useState(antigo ? "" : item.quando);
  const [frente, setFrente] = useState(item.frente?.id ?? null);
  const leitura = useLeitura(api, quando);
  return (
    <form
      className="lb-form"
      onSubmit={(e) => {
        e.preventDefault();
        aoCriar({ titulo, quando, frente_id: frente });
      }}
    >
      <CampoTexto rotulo="O que lembrar" valor={titulo} aoMudar={setTitulo} />
      <CampoTexto rotulo="Quando" valor={quando} aoMudar={setQuando} leitura={leitura} focar />
      <Fichas escolhida={quando} aoEscolher={setQuando} />
      <SeletorFrente frentes={frentes} valor={frente} atual={item.frente} aoMudar={setFrente} />
      <div className="lb-botoes">
        <button className="lb-btn" type="submit" disabled={ocupado || !titulo.trim() || !leitura.texto}>
          {c.tipo === "tarefa" ? "Agendar tarefa" : "Criar lembrete"}
        </button>
        <button className="lb-btn texto" type="button" onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function Pedido({ c }: { c: CartaoAlice }) {
  return (
    <section className="lb-cartao" aria-label="Cartão da Alice">
      <span className="lb-selo pedido">
        <Ic n="check" t={15} e="2" />
        Pedido de aprovação
      </span>
      <h3>{c.pedido?.titulo}</h3>
      <p className="lb-rascunho">{c.pedido?.texto}</p>
      <p className="lb-pe">Vai sair em seu nome, então espera o seu sim. Sem ele, nada é enviado.</p>
      <div className="lb-botoes">
        <a className="lb-btn" href="#/aprovacoes">
          Abrir em Aprovações
        </a>
      </div>
    </section>
  );
}

/** O cartão depois do clique: uma linha com o que ficou e o que ainda dá para fazer. */
function Resolvido({
  c,
  falhou,
  aceitar,
  desfazer,
}: {
  c: CartaoAlice;
  falhou: boolean;
  aceitar: () => void;
  desfazer: () => void;
}) {
  const ok =
    ["criado", "agendado", "mudado", "feito"].includes(c.situacao) ||
    ["enviada", "feita", "aprovada"].includes(c.pedido?.estado ?? "");
  const podeDesfazer = ["criado", "agendado", "mudado"].includes(c.situacao) || !!c.desfazer;
  return (
    <div className={ok ? "lb-linha ok" : "lb-linha"}>
      <Ic n={ok ? "check" : "x"} t={20} e="2.1" />
      <span className="lb-texto">
        {c.partes ? (
          <>
            {c.partes[0]}
            <strong>{c.partes[1]}</strong>
            {c.partes[2]}
          </>
        ) : (
          c.frase
        )}
        {c.agenda_ficou === "ok" && " Também marquei na Google Agenda."}
        {c.agenda_ficou === "falhou" && (
          <Alerta>Não consegui marcar na Google Agenda. O lembrete continua valendo.</Alerta>
        )}
        {falhou && <Alerta>Não consegui fazer isso agora. Tente de novo.</Alerta>}
      </span>
      <span className="lb-links">
        {podeDesfazer && (
          <button className="lb-link" type="button" onClick={desfazer}>
            Desfazer
          </button>
        )}
        {["criado", "mudado", "feito"].includes(c.situacao) && (
          <a className="lb-link" href={hashDoLembrete(c.situacao === "feito" ? undefined : c.lembrete)}>
            Ver em Avisos
          </a>
        )}
        {c.situacao === "agendado" && (
          <a className="lb-link" href="#/tarefas">
            Ver em Tarefas agendadas
          </a>
        )}
        {c.situacao === "recusado" && (c.tipo === "lembrete" || c.tipo === "tarefa") && (
          <button className="lb-link" type="button" onClick={aceitar}>
            {c.tipo === "tarefa" ? "Agendar mesmo assim" : "Criar mesmo assim"}
          </button>
        )}
        {c.situacao === "resolvido" && (
          <a className="lb-link" href="#/aprovacoes">
            Abrir em Aprovações
          </a>
        )}
      </span>
    </div>
  );
}
