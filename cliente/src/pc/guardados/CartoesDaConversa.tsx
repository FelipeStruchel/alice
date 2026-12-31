/** Embaixo de uma resposta: o que ela guardou, o que pergunta antes de guardar e o que é do cofre. */
import { useEffect, useState } from "react";
import { type ClicarNoCartao, useCartoesGuardados, useCliqueNoCartao } from "../../comum/guardados";
import {
  type ApiAlice,
  type CartaoGuardado,
  type CliqueGuardado,
  daquiA,
  diaDoMes,
  frasesDoEscondido,
  hashDaMensagem,
  type PastaCofre,
  soLinha,
  type Vence,
} from "../../nucleo";
import { useArquivos } from "../arquivos/contexto";
import { Nota } from "../ferramentas/pecas";
import { Ic } from "../pecas";
import { TrocarSegredo } from "./Guardar";
import { JanelaNota, ProtegerDado } from "./JanelasDados";
import { Bolas, CampoTexto, EscolhaPasta, Marca, QuandoVence, useEstiloGuardados, useRevelar } from "./pecas";

type De<T extends CartaoGuardado["tipo"]> = Extract<CartaoGuardado, { tipo: T }>;

/** `ultima`: numa resposta antiga ficam só as linhas do que foi guardado, sem as perguntas. */
export function CartoesDoGuardado({
  cartoes,
  ultima,
  recarregar,
}: {
  cartoes: CartaoGuardado[];
  ultima: boolean;
  /** a mensagem dele mudou (algo foi escondido, esquecido ou voltou a aparecer) */
  recarregar: () => void;
}) {
  useEstiloGuardados();
  const [lista, mudar] = useCartoesGuardados(cartoes);
  const { api } = useArquivos();
  return lista
    .filter((c) => ultima || soLinha(c))
    .map((c) => <Cartao key={c.id} c={c} api={api} recarregar={recarregar} aoMudar={mudar} />);
}

function Cartao({
  c,
  api,
  recarregar,
  aoMudar,
}: {
  c: CartaoGuardado;
  api: ApiAlice;
  recarregar: () => void;
  aoMudar: (c: CartaoGuardado, novos: CartaoGuardado[]) => void;
}) {
  const { clicar, erro, ocupado } = useCliqueNoCartao(api, c, aoMudar, recarregar);
  const miolo = Miolo({ c, api, clicar, ocupado, aoMudar });
  if (!miolo && !erro) return null;
  return (
    <div className="gd-cartao">
      {miolo}
      {erro && (
        <span className="gd-ajuda ruim" role="alert">
          <Ic n="alert" t={16} e="2" />
          {erro}
        </span>
      )}
    </div>
  );
}

function Miolo({
  c,
  api,
  clicar,
  ocupado,
  aoMudar,
}: {
  c: CartaoGuardado;
  api: ApiAlice;
  clicar: ClicarNoCartao;
  ocupado: boolean;
  aoMudar: (c: CartaoGuardado, novos: CartaoGuardado[]) => void;
}) {
  const botao = (texto: string, acao: string, jeito = "", corpo?: CliqueGuardado) => (
    <button type="button" className={`fe-btn ${jeito}`} disabled={ocupado} onClick={() => clicar(acao, corpo)}>
      {texto}
    </button>
  );
  switch (c.tipo) {
    case "dado_guardado":
      return <Guardou c={c} api={api} clicar={clicar} aoMudar={aoMudar} />;
    case "cofre_guardou":
      return (
        <Linha icone="lock" acoes={<Ver item={c.item} />}>
          <strong>{[c.nome, c.campo].filter(Boolean).join(", ")}</strong> está no cofre
          {c.pasta ? `, em ${c.pasta}.` : "."}
        </Linha>
      );
    case "nota_sugerida":
      return <Sugestao c={c} clicar={clicar} ocupado={ocupado} />;
    case "nota_completar":
      if (c.resolvida === "guardada")
        return (
          <Linha icone="check" acoes={<Abrir nota={c.nota} />}>
            Coloquei em <strong>{c.nome}</strong>.
          </Linha>
        );
      return c.resolvida ? null : (
        <div className="fe-acoes">
          {botao("Colocar na nota", "guardar")}
          {botao("Não precisa", "nao", "sec")}
        </div>
      );
    case "dado_trocar":
      if (c.resolvida === "trocado")
        return (
          <Linha icone="etiqueta">
            Troquei{" "}
            <strong>
              {c.sobre}, {c.nome}: {c.valor}
            </strong>
            .
          </Linha>
        );
      return c.resolvida ? null : (
        <div className="fe-acoes">
          {botao(`Trocar para ${c.valor}`, "trocar")}
          {botao("Deixar como está", "nao", "sec")}
        </div>
      );
    case "dado_guardar":
      return c.resolvida ? null : (
        <div className="fe-acoes">
          {botao("Guardar", "guardar")}
          {botao("Não", "nao", "sec")}
        </div>
      );
    case "dado_escrever":
      return c.resolvida ? null : <Escrever c={c} clicar={clicar} ocupado={ocupado} />;
    case "escondido": {
      const f = frasesDoEscondido(c);
      return c.resolvida || c.pediu ? null : (
        <div className="fe-acoes">
          {botao("Guardar no cofre", "cofre")}
          {c.numero && botao("Pode deixar aberto", "aberto", "sec")}
          {c.numero ? botao("Não guardar", "apagar", "liso") : botao("Apagar de vez", "apagar", "sec")}
          {!c.numero && botao(f.naoEra, "nao_era", "liso")}
        </div>
      );
    }
    case "cofre_pedir":
      return c.resolvida ? null : <Pedir c={c} api={api} clicar={clicar} ocupado={ocupado} />;
    case "cofre_mostrar":
      return <Mostrar c={c} api={api} />;
    case "cofre_trocar":
      return c.resolvida ? null : <Trocar c={c} api={api} />;
    case "ja_sabia":
      if (c.resolvida === "esquecida") return <Linha icone="check">Esqueci. O número ficou só no cofre.</Linha>;
      return c.resolvida ? null : (
        <Nota
          tom="info"
          acoes={
            <>
              {botao(c.n > 1 ? "Esquecer as mensagens" : "Esquecer a mensagem", "esquecer")}
              {botao("Deixar como está", "nao", "sec")}
            </>
          }
        >
          <strong>Você já tinha me contado este número em {diaDoMes(c.dia)}.</strong> Para ele ficar só no cofre,
          preciso esquecer {c.n > 1 ? `as ${c.n} mensagens em que ele aparece` : "aquela mensagem"}.
        </Nota>
      );
  }
}

function Linha({
  icone,
  acoes,
  children,
}: {
  icone: "lock" | "check" | "etiqueta";
  acoes?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="gd-linha">
      <Ic n={icone} t={20} e="2" />
      <span className="txt">{children}</span>
      {acoes && <span className="acoes">{acoes}</span>}
    </div>
  );
}
const Ver = ({ item }: { item: string }) => (
  <a className="fe-link" href={`#/cofre/${encodeURIComponent(item)}`}>
    Ver no cofre
  </a>
);
const Abrir = ({ nota }: { nota: string }) => (
  <a className="fe-link" href={`#/dados/notas/${encodeURIComponent(nota)}`}>
    Abrir
  </a>
);

function Guardou({
  c,
  api,
  clicar,
  aoMudar,
}: {
  c: De<"dado_guardado">;
  api: ApiAlice;
  clicar: ClicarNoCartao;
  aoMudar: (c: CartaoGuardado, novos: CartaoGuardado[]) => void;
}) {
  const [corrigindo, setCorrigindo] = useState(false);
  const [protegendo, setProtegendo] = useState(false);
  const [valor, setValor] = useState(c.valor);
  if (c.resolvida === "protegido")
    return (
      <Linha icone="lock" acoes={c.item && <Ver item={c.item} />}>
        <strong>
          {c.no_cofre || c.sobre}, {c.nome}
        </strong>{" "}
        está no cofre.
      </Linha>
    );
  if (c.resolvida) return null;
  if (corrigindo)
    return (
      <form
        className="gd-linha"
        onSubmit={async (e) => {
          e.preventDefault();
          if (valor.trim() && (await clicar("corrigir", { valor: valor.trim() }))) setCorrigindo(false);
        }}
      >
        <CampoTexto rotulo={`${c.sobre}, ${c.nome}`} valor={valor} aoMudar={setValor} foco />
        <span className="fe-acoes">
          <button type="submit" className="fe-btn">
            Salvar
          </button>
          <button type="button" className="fe-btn liso" onClick={() => setCorrigindo(false)}>
            Cancelar
          </button>
        </span>
      </form>
    );
  return (
    <>
      <Linha
        icone="etiqueta"
        acoes={
          <>
            <button type="button" className="fe-link" onClick={() => setCorrigindo(true)}>
              Corrigir
            </button>
            <button type="button" className="fe-link" onClick={() => setProtegendo(true)}>
              Proteger
            </button>
            <button type="button" className="fe-link" onClick={() => clicar("nao")}>
              Não guardar
            </button>
          </>
        }
      >
        Guardei{" "}
        <strong>
          {c.sobre}, {c.nome}: {c.valor}
        </strong>{" "}
        nos seus dados.
      </Linha>
      {protegendo && (
        <ProtegerDado
          api={api}
          dado={{ id: c.dado, nome: c.nome }}
          proteger={async (esquecer) => {
            const r = await api.clicarGuardado(c.id, "proteger", { esquecer });
            aoMudar(r.cartao, r.novos);
          }}
          aoProteger={() => setProtegendo(false)}
          aoFechar={() => setProtegendo(false)}
        />
      )}
    </>
  );
}

function Sugestao({ c, clicar, ocupado }: { c: De<"nota_sugerida">; clicar: ClicarNoCartao; ocupado: boolean }) {
  const [editando, setEditando] = useState(false);
  const cofre = c.protegidos?.length ?? 0;
  if (c.resolvida === "guardada")
    return (
      <Linha
        icone="check"
        acoes={
          <>
            {c.nota && <Abrir nota={c.nota} />}
            {!cofre && (
              <button type="button" className="fe-link" onClick={() => clicar("desfazer")}>
                Desfazer
              </button>
            )}
          </>
        }
      >
        <strong>{c.nome}</strong> está em Dados e notas{cofre ? `, e ${c.protegidos?.join(", ")} no cofre` : ""}.
      </Linha>
    );
  if (c.resolvida) return null;
  const abertas = c.linhas.filter(([n]) => !c.protegidos?.includes(n));
  return (
    <section className="gd-sugestao" aria-label={`Nota sugerida: ${c.nome}`}>
      <div className="topo">
        <Marca tipo="nota" />
        <div className="txt">
          <h3>{c.nome}</h3>
          <span>{c.quem ? `Nota aberta, veio de ${c.quem}` : "Nota aberta, você e a Alice leem"}</span>
        </div>
        <button type="button" className="fe-link quinze" onClick={() => setEditando(true)}>
          Editar
        </button>
      </div>
      <ul>
        {c.linhas.map(([n, v]) => (
          <li key={`${n}${v}`}>
            {n && <span>{n}</span>}
            {c.protegidos?.includes(n) ? (
              <span className="gd-escondido">
                <Ic n="lock" t={14} e="2" />
                vai para o cofre
              </span>
            ) : n ? (
              <strong>{v}</strong>
            ) : (
              v
            )}
          </li>
        ))}
      </ul>
      <div className="fe-acoes">
        <button type="button" className="fe-btn" disabled={ocupado} onClick={() => clicar("guardar")}>
          {cofre ? "Guardar assim" : "Guardar a nota"}
        </button>
        <button type="button" className="fe-btn sec" disabled={ocupado} onClick={() => clicar("nao")}>
          {cofre ? "Não guardar" : "Não precisa"}
        </button>
      </div>
      {editando && (
        <JanelaNota
          titulo="Antes de guardar"
          sim="Guardar a nota"
          nome={c.nome}
          texto={abertas.map(([n, v]) => (n ? `${n}: ${v}` : v)).join("\n")}
          semQuem
          aoFechar={() => setEditando(false)}
          aoGuardar={async (n) => {
            setEditando(false);
            await clicar("guardar", { nome: n.nome, texto: n.texto });
          }}
        />
      )}
    </section>
  );
}

function Escrever({ c, clicar, ocupado }: { c: De<"dado_escrever">; clicar: ClicarNoCartao; ocupado: boolean }) {
  const [abriu, setAbriu] = useState(false);
  const [valor, setValor] = useState("");
  if (!abriu)
    return (
      <div className="fe-acoes">
        <button type="button" className="fe-btn sec" onClick={() => setAbriu(true)}>
          Escrever {c.nome.charAt(0).toLowerCase() + c.nome.slice(1)}
        </button>
        {c.conversa && (
          <a className="fe-link" href={hashDaMensagem(c.conversa.id, c.conversa.mensagem)} title={c.conversa.titulo}>
            Ver a conversa
          </a>
        )}
      </div>
    );
  return (
    <form
      className="gd-linha"
      onSubmit={(e) => {
        e.preventDefault();
        if (valor.trim()) clicar("guardar", { valor: valor.trim() });
      }}
    >
      <CampoTexto rotulo={`${c.sobre}, ${c.nome}`} valor={valor} aoMudar={setValor} foco />
      <span className="fe-acoes">
        <button type="submit" className="fe-btn" disabled={ocupado || !valor.trim()}>
          Guardar
        </button>
        <button type="button" className="fe-btn liso" onClick={() => setAbriu(false)}>
          Cancelar
        </button>
      </span>
    </form>
  );
}

/** "Cole a chave aqui embaixo, assim ela não fica na conversa." */
function Pedir({
  c,
  api,
  clicar,
  ocupado,
}: {
  c: De<"cofre_pedir">;
  api: ApiAlice;
  clicar: ClicarNoCartao;
  ocupado: boolean;
}) {
  const [pastas, setPastas] = useState<PastaCofre[]>([]);
  const [pasta, setPasta] = useState<string | null>(null);
  const [valor, setValor] = useState("");
  const [usuario, setUsuario] = useState("");
  const [site, setSite] = useState(c.site);
  const [vence, setVence] = useState<Vence>(
    c.item === "chave" ? { ciclo: 90, vence_em: daquiA(90) } : { ciclo: null, vence_em: null },
  );
  useEffect(() => {
    api
      .cofre()
      .then(({ pastas }) => {
        setPastas(pastas);
        setPasta(pastas.find((p) => p.nome === c.pasta)?.id ?? null);
      })
      .catch(() => {});
  }, [api, c.pasta]);
  const rotulo = { login: "Senha", chave: "Chave", dado: c.campo || "Valor", nota: "Nota" }[c.item];
  return (
    <form
      className="gd-pedir"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        if (valor) clicar("guardar", { valor, usuario, site, pasta_id: pasta, ...vence });
      }}
    >
      <span className="gd-etiqueta">
        <Ic n="lock" t={14} e="2" />
        Cofre
      </span>
      <h3>Guardar {c.nome}</h3>
      {c.item === "login" && (
        <>
          <CampoTexto rotulo="Site" valor={site} aoMudar={setSite} modo="url" />
          <CampoTexto rotulo="Usuário" valor={usuario} aoMudar={setUsuario} />
        </>
      )}
      <CampoTexto
        rotulo={rotulo}
        tipo={c.item === "nota" ? undefined : "password"}
        linhas={c.item === "nota" ? 4 : undefined}
        valor={valor}
        aoMudar={setValor}
        ajuda="O que você cola aqui vai direto para o cofre. Não entra na conversa nem na memória."
      />
      <EscolhaPasta pastas={pastas} valor={pasta} aoMudar={setPasta} />
      <QuandoVence valor={vence} aoMudar={setVence} />
      <span className="fe-acoes">
        <button type="submit" className="fe-btn" disabled={ocupado || !valor}>
          Guardar no cofre
        </button>
        <button type="button" className="fe-btn liso" disabled={ocupado} onClick={() => clicar("nao")}>
          Cancelar
        </button>
      </span>
    </form>
  );
}

/** Ele perguntou um valor do cofre: aparece só para ele, depois da digital, e não entra na conversa. */
function Mostrar({ c, api }: { c: De<"cofre_mostrar">; api: ApiAlice }) {
  const rev = useRevelar(api, () => {});
  const nome = c.campo || c.nome;
  if (c.tipo_do_item === "login" || c.tipo_do_item === "chave")
    return (
      <Linha icone="lock" acoes={<Ver item={c.item} />}>
        <strong>{c.nome}</strong>
      </Linha>
    );
  return (
    <>
      <div className="gd-linha">
        <Ic n={c.tipo_do_item === "nota" ? "nota" : "etiqueta"} t={20} e="2" />
        <span className="txt gd-valor">
          {nome} {rev.visto ? <strong>{rev.visto.valor}</strong> : <Bolas n={7} />}
        </span>
        <span className="acoes">
          <button
            type="button"
            className="fe-link"
            disabled={rev.esperando}
            onClick={() => (rev.visto ? rev.esconder() : rev.mostrar(c.item, c.campo))}
          >
            {rev.visto ? "Esconder" : "Mostrar"}
          </button>
          <button
            type="button"
            className="fe-link"
            disabled={rev.esperando}
            onClick={() => rev.copiar(c.item, c.campo)}
          >
            Copiar
          </button>
        </span>
      </div>
      <p className="gd-obs">{rev.erro ?? "Mostrar pede a digital ou a senha. O valor não fica gravado na conversa."}</p>
      {rev.tarja}
    </>
  );
}

function Trocar({ c, api }: { c: De<"cofre_trocar">; api: ApiAlice }) {
  const [aberta, setAberta] = useState(false);
  const [trocou, setTrocou] = useState(false);
  if (trocou)
    return (
      <Linha icone="check" acoes={<Ver item={c.item} />}>
        <strong>{c.nome}</strong> foi trocada. Pode me pedir de novo.
      </Linha>
    );
  return (
    <div className="fe-acoes">
      <button type="button" className="fe-btn" onClick={() => setAberta(true)}>
        Trocar a chave
      </button>
      {aberta && (
        <TrocarSegredo
          api={api}
          item={{ id: c.item, nome: c.nome, tipo: "chave", ciclo: null }}
          aoFechar={() => setAberta(false)}
          aoTrocar={() => {
            setAberta(false);
            setTrocou(true);
          }}
        />
      )}
    </div>
  );
}
