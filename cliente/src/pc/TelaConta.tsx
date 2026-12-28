// Ajustes > Sua conta e Ajustes > Pedidos de acesso (canvas "Alice: primeira instalação revisada", quadros

// RevAjustesConta, RevPedidos, RevPedidosVazio e RevPedidosConfirmar, aprovados em 21/12/2026).
import { useCallback, useEffect, useState } from "react";
import type { ApiAlice } from "../nucleo";
import type { DadosPrimeirosPassos } from "../nucleo/api";
import { ehErroConta, type PedidoAcesso, type Pedidos, ponte } from "./appPc";
import {
  Avatar,
  avisoDoGoogle,
  BotoesEntrar,
  CartaoConta,
  CorpoEmail,
  comoEntrou,
  LinhaErro,
  Nota,
  quando,
  useConta,
  useEntrarEmail,
} from "./conta";
import { useConfirmar } from "./dialogo";

// --- Sua conta ---------------------------------------------------------------------------------------------

function SeuNome({ anunciar }: { anunciar: (t: string) => void }) {
  const app = ponte();
  const [nome, setNome] = useState("");
  const [salvo, setSalvo] = useState("");
  useEffect(() => {
    app?.voce?.().then(
      (v) => {
        setNome(v.nome);
        setSalvo(v.nome);
      },
      () => {},
    );
  }, [app]);
  const limpo = nome.replace(/\s+/g, " ").trim();
  return (
    <section>
      <h2>Seu nome</h2>
      <div className="cta-nome-linha">
        <label className="inst-campo cta-campo">
          <span className="inst-campo-rotulo">Como a Alice te chama</span>
          <input type="text" value={nome} maxLength={60} onChange={(ev) => setNome(ev.target.value)} />
        </label>
        <button
          type="button"
          className="btn-pc"
          disabled={!limpo || limpo === salvo}
          onClick={() =>
            app?.mudarVoce?.(limpo).then(
              (v) => {
                setSalvo(v.nome);
                setNome(v.nome);
                anunciar("Nome salvo.");
              },
              () => {},
            )
          }
        >
          Salvar
        </button>
      </div>
      <p className="cta-cinza">Vale para as conversas novas e para as que já existem, no PC e no celular.</p>
    </section>
  );
}

export function AbaSuaConta({ anunciar, api }: { anunciar: (t: string) => void; api?: ApiAlice }) {
  const app = ponte();
  const { dados: d, setDados } = useConta(app);
  const confirmar = useConfirmar();
  const [comEmail, setComEmail] = useState(false);
  if (!app || !d) return null;
  const c = d.conta;
  const sair = async (perguntar: boolean) => {
    if (
      perguntar &&
      !(await confirmar({
        titulo: "Sair da conta?",
        texto: "O celular para de achar este PC. Conversas e memória ficam aqui.",
        rotuloSim: "Sair da conta",
        rotuloNao: "Cancelar",
      }))
    )
      return;
    const r = await app.contaSair?.();
    if (r && !ehErroConta(r)) setDados(r);
    setComEmail(false);
  };

  let conta: React.ReactNode;
  if (c) {
    const linha =
      c.situacao === "aprovada"
        ? `Este PC: ${d.no.nome || d.maquina} · servidor ${d.servidor}`
        : c.situacao === "recusada"
          ? `Resposta de ${quando(c.resposta_em).replace(/^em /, "")}${c.mensagem ? `: "${c.mensagem}"` : "."}`
          : `Pedido feito ${quando(c.pedido_em)}. Eu te aviso quando sair.`;
    conta = (
      <CartaoConta
        c={c}
        linha={linha}
        acao={
          c.situacao === "aprovada" ? (
            <button type="button" className="cta-link" onClick={() => void sair(true)}>
              Sair da conta
            </button>
          ) : c.situacao === "esperando" ? (
            <button type="button" className="cta-link" onClick={() => void sair(false)}>
              Trocar de conta
            </button>
          ) : (
            <button type="button" className="btn-pc" onClick={() => void sair(false)}>
              Entrar com outra conta
            </button>
          )
        }
      />
    );
  } else if (d.entrada?.metodo === "google") {
    conta = (
      <div className="cta-fluxo">
        <p className="cta-cinza">
          Abri o navegador na página do Google. Escolha a conta e aceite: eu volto para cá sozinha.
        </p>
        <div className="inst-acoes">
          <button type="button" className="btn-pc" onClick={() => void app.contaAbrirGoogle?.()}>
            Abrir a página de novo
          </button>
          <button
            type="button"
            className="btn-pc sem-borda"
            onClick={async () => {
              const r = await app.contaCancelar?.();
              if (r && !ehErroConta(r)) setDados(r);
            }}
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  } else if (comEmail || d.entrada?.metodo === "email") {
    conta = <EmailForm app={app} d={d} setDados={setDados} voltar={() => setComEmail(false)} />;
  } else if (d.servidor_fora) {
    conta = (
      <Nota tom="erro">
        <strong>Não consegui falar com o servidor da Alice.</strong> Confira a internet. Se ela estiver funcionando, o
        servidor pode estar fora do ar por alguns minutos.
      </Nota>
    );
  } else {
    const aviso = avisoDoGoogle(d);
    conta = (
      <div className="cta-fluxo">
        <p className="cta-cinza">A Alice funciona só neste PC. Entre para falar com ela pelo celular.</p>
        {d.entrar.google || d.entrar.email ? (
          <BotoesEntrar
            d={d}
            google={async () => {
              const r = await app.contaGoogle?.();
              if (r && !ehErroConta(r)) setDados(r);
            }}
            email={() => setComEmail(true)}
          />
        ) : (
          <p className="cta-cinza">Este servidor ainda não aceita contas novas.</p>
        )}
        {aviso && <LinhaErro>{aviso}</LinhaErro>}
      </div>
    );
  }

  return (
    <div className="aj-secoes">
      <SeuNome anunciar={anunciar} />
      <section>
        <h2>Conta</h2>
        <p className="cta-cinza cta-antes">Ligar à conta é o que deixa o celular achar este PC fora de casa.</p>
        {conta}
      </section>
      {api && <LinhaPrimeirosPassos api={api} anunciar={anunciar} />}
    </div>
  );
}

/** "Primeiros passos" em Sua conta (quadro "Ajustes: sua conta"): mostrar de novo a lista fechada. */
function LinhaPrimeirosPassos({ api, anunciar }: { api: ApiAlice; anunciar: (t: string) => void }) {
  const [d, setD] = useState<DadosPrimeirosPassos | null>(null);
  useEffect(() => {
    api.primeirosPassos().then(setD, () => {});
  }, [api]);
  if (!d) return null;
  const fechada = !!d.fechada_em;
  const dia = d.fechada_em
    ? new Date(d.fechada_em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
    : "";
  return (
    <section>
      <h2>Primeiros passos</h2>
      <div className="aj-linha">
        <div className="aj-texto">
          <span className="aj-rotulo" id="pp-mostrar-t">
            Mostrar a lista de primeiros passos
          </span>
          {fechada && (
            <span>
              Você fechou a lista em {dia}. Ligar de novo mostra o que ainda falta no topo das conversas novas.
            </span>
          )}
        </div>
        <input
          type="checkbox"
          role="switch"
          aria-checked={!fechada}
          aria-labelledby="pp-mostrar-t"
          className="aj-chave"
          checked={!fechada}
          onChange={(e) =>
            api.mudarPrimeirosPassos({ fechada: !e.target.checked }).then(
              (x) => {
                setD(x);
                anunciar(x.fechada_em ? "Lista de primeiros passos fechada." : "A lista volta nas conversas novas.");
              },
              () => {},
            )
          }
        />
      </div>
    </section>
  );
}

function EmailForm({
  app,
  d,
  setDados,
  voltar,
}: {
  app: NonNullable<ReturnType<typeof ponte>>;
  d: NonNullable<ReturnType<typeof useConta>["dados"]>;
  setDados: ReturnType<typeof useConta>["setDados"];
  voltar: () => void;
}) {
  const f = useEntrarEmail(app, d, (x) => setDados(x));
  return (
    <div className="cta-fluxo">
      <CorpoEmail d={d} f={f} />
      <div className="inst-acoes">
        {f.enviado && (
          <button
            type="button"
            className="btn-pc primario"
            disabled={f.codigo.length !== 6 || f.travado}
            onClick={() => void f.conferir()}
          >
            Entrar
          </button>
        )}
        <button
          type="button"
          className="btn-pc"
          onClick={async () => {
            await f.trocar();
            voltar();
          }}
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}

// --- Pedidos de acesso (só para quem cuida do servidor) --------------------------------------------------

export function usePedidos(ligado: boolean) {
  const app = ponte();
  const [p, setP] = useState<Pedidos | null>(null);
  const ler = useCallback(async () => {
    if (!ligado || !app?.pedidos) return;
    const r = await app.pedidos().catch(() => null);
    if (r && !ehErroConta(r)) setP(r);
  }, [app, ligado]);
  useEffect(() => {
    void ler();
    if (!ligado) return;
    const t = setInterval(() => void ler(), 30_000);
    return () => clearInterval(t);
  }, [ler, ligado]);
  return { pedidos: p, setPedidos: setP, ler };
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function usou(ts: number | null): string {
  if (!ts) return "";
  if (Date.now() / 1000 - ts < 600) return "usou agora";
  const q = quando(ts);
  return q.startsWith("hoje") ? "usou hoje" : q.startsWith("ontem") ? "usou ontem" : `usou ${q.split(" às")[0]}`;
}

function LinhaPedido({ p, acoes }: { p: PedidoAcesso; acoes: React.ReactNode }) {
  const pc = p.maquina ? `PC ${p.maquina}${p.sistema ? `, ${p.sistema}` : ""}` : "";
  let terceira: string;
  if (p.situacao === "esperando") terceira = [pc, `pediu ${quando(p.pedido_em)}`].filter(Boolean).join(" · ");
  else if (p.situacao === "recusada")
    terceira = [pc, `recusado ${quando(p.resposta_em).split(" às")[0]}`].filter(Boolean).join(" · ");
  else
    terceira = [
      [plural(p.pcs, "PC", "PCs"), p.celulares ? plural(p.celulares, "celular", "celulares") : ""]
        .filter(Boolean)
        .join(" e "),
      usou(p.visto_em),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <li className="ped-linha">
      <Avatar nome={p.nome} />
      <div className="cta-cartao-corpo">
        <span className="cta-nome">{p.voce ? `${p.nome} (você)` : p.nome}</span>
        <span className="cta-cinza">
          {[p.email, p.voce ? "cuida deste servidor" : comoEntrou(p)].filter(Boolean).join(" · ")}
        </span>
        <span className="cta-pequeno">{terceira}</span>
      </div>
      <span className="ped-acoes">{acoes}</span>
    </li>
  );
}

export function AbaPedidos({ anunciar }: { anunciar: (t: string) => void }) {
  const app = ponte();
  const confirmar = useConfirmar();
  const { pedidos: p, setPedidos } = usePedidos(true);
  const [erro, setErro] = useState("");
  if (!app || !p) return null;
  const responder = async (x: PedidoAcesso, acao: "aprovar" | "recusar" | "tirar") => {
    const primeiro = x.nome.split(" ")[0];
    let mensagem = "";
    if (acao === "recusar") {
      const r = await confirmar({
        titulo: `Recusar o pedido da ${x.nome}?`,
        texto:
          "A Alice dela continua funcionando no PC dela. Só o celular fica de fora. Dá para aprovar depois, em Não aprovados.",
        rotuloSim: "Recusar",
        rotuloNao: "Cancelar",
        perigo: true,
        campo: {
          rotulo: `Mensagem para a ${primeiro} (opcional)`,
          texto: true,
          opcional: true,
          ajuda: "Ela vê a mensagem na tela da instalação e em Ajustes.",
        },
      });
      if (r === false) return;
      mensagem = r;
    }
    if (
      acao === "tirar" &&
      !(await confirmar({
        titulo: `Tirar o acesso da ${x.nome}?`,
        texto:
          "O celular e os PCs dela deixam de se ligar pelo servidor na hora. A Alice dela continua funcionando no PC, com tudo que ela guardou: nada é apagado.",
        rotuloSim: "Tirar acesso",
        rotuloNao: "Cancelar",
        perigo: true,
      }))
    )
      return;
    const r = await app.responderPedido?.(x.id, acao, mensagem);
    if (!r) return;
    if (ehErroConta(r)) return setErro(r.mensagem || "Não deu. Tente de novo.");
    setErro("");
    setPedidos(r);
    anunciar(
      acao === "aprovar" ? `Acesso de ${x.nome} aprovado.` : acao === "recusar" ? "Pedido recusado." : "Acesso tirado.",
    );
  };
  const grupo = (titulo: string, lista: PedidoAcesso[], acoes: (x: PedidoAcesso) => React.ReactNode) =>
    lista.length > 0 && (
      <section>
        <div className="ped-titulo">
          <h2>{titulo}</h2>
          <span className="ped-conta">{lista.length}</span>
        </div>
        <ul className="ped-lista">
          {lista.map((x) => (
            <LinhaPedido key={x.id} p={x} acoes={acoes(x)} />
          ))}
        </ul>
      </section>
    );
  return (
    <div className="aj-secoes">
      <p className="cta-cinza cta-antes cta-topo">
        Esta aba aparece só para você, porque esta conta cuida do servidor {p.servidor}. Ao aprovar, a pessoa recebe o
        aviso no PC dela e já pode parear o celular.
      </p>
      {erro && <LinhaErro>{erro}</LinhaErro>}
      {p.esperando.length === 0 && (
        <section className="ped-vazio">
          <h2>Nenhum pedido esperando</h2>
          <p className="cta-cinza">
            Quando alguém instalar a Alice e criar uma conta, o pedido aparece aqui e eu te aviso no PC.
          </p>
        </section>
      )}
      {grupo("Esperando você", p.esperando, (x) => (
        <>
          <button type="button" className="btn-pc primario pequeno" onClick={() => void responder(x, "aprovar")}>
            Aprovar
          </button>
          <button type="button" className="btn-pc pequeno" onClick={() => void responder(x, "recusar")}>
            Recusar
          </button>
        </>
      ))}
      {grupo("Com acesso", p.com_acesso, (x) =>
        x.voce ? (
          <span className="cta-pequeno">Sua conta</span>
        ) : (
          <button type="button" className="btn-pc pequeno" onClick={() => void responder(x, "tirar")}>
            Tirar acesso
          </button>
        ),
      )}
      {grupo("Não aprovados", p.nao_aprovados, (x) => (
        <button type="button" className="btn-pc pequeno" onClick={() => void responder(x, "aprovar")}>
          Aprovar mesmo assim
        </button>
      ))}
    </div>
  );
}
