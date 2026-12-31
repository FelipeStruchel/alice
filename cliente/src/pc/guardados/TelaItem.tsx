/** Um item do cofre: o que está guardado, quem pode usar, onde já foi usado e a validade. */
import { useEffect, useState } from "react";
import {
  type ApiAlice,
  ateLongo,
  comAno,
  comoPode,
  diaEHoraDoUso,
  ErroDaApi,
  fraseDaTroca,
  type ItemAberto,
  type Liberacao,
  type PastaCofre,
  quandoUsou,
  semanaEDia,
  sobreApagar,
  TIPOS_ITEM,
  usoComoFrase,
} from "../../nucleo";
import { useConfirmar } from "../dialogo";
import { Abrindo, Nota } from "../ferramentas/pecas";
import { Ic } from "../pecas";
import { GuardarSegredo, MudarValidade, TrocarSegredo } from "./Guardar";
import { Bolas, copiarAberto, Marca, SeloValidade, TresPontos, useEstiloGuardados, useRevelar, Voltar } from "./pecas";

const DO_TIPO = { login: "O login", chave: "A chave", dado: "O que está guardado", nota: "A nota" };

export function TelaItem({
  api,
  anunciar,
  id,
  trocar,
}: {
  api: ApiAlice;
  anunciar: (t: string) => void;
  id: string;
  trocar?: boolean;
}) {
  useEstiloGuardados();
  const confirmar = useConfirmar();
  const rev = useRevelar(api, anunciar);
  const [item, setItem] = useState<ItemAberto | null>(null);
  const [pastas, setPastas] = useState<PastaCofre[]>([]);
  const [sumiu, setSumiu] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [janela, setJanela] = useState<"editar" | "trocar" | "validade" | null>(trocar ? "trocar" : null);
  const [textoDaNota, setTextoDaNota] = useState("");
  const [trocou, setTrocou] = useState<string | null>(null);

  const carregar = () =>
    api
      .itemDoCofre(id)
      .then(setItem)
      .catch((e) => (e instanceof ErroDaApi && e.codigo === "inexistente" ? setSumiu(true) : setErro(e.message)));
  // biome-ignore lint/correctness/useExhaustiveDependencies: carrega uma vez por item
  useEffect(() => {
    carregar();
    api
      .cofre()
      .then((c) => setPastas(c.pastas))
      .catch(() => {});
  }, [id]);
  // cada vez que o valor aparece ou some, a lista de aberturas muda
  // biome-ignore lint/correctness/useExhaustiveDependencies: só quando o que está à vista muda
  useEffect(() => {
    if (rev.visto) carregar();
  }, [rev.visto]);

  const voltar = <Voltar href="#/cofre">Cofre de segredos</Voltar>;
  if (!item)
    return (
      <div className="pagina fe">
        <div className="fe-miolo">
          {voltar}
          {sumiu ? (
            <div className="fe-vazio">
              <h3>Isto não está mais no cofre</h3>
              <p className="fe-nota">Foi apagado ou levado para Dados e notas.</p>
            </div>
          ) : erro ? (
            <Nota tom="bad">{erro}</Nota>
          ) : (
            <Abrindo />
          )}
        </div>
      </div>
    );

  const { tipo } = item;
  const falhou = (e: unknown) => setErro((e as Error).message);

  async function apagar() {
    if (!item) return;
    const sim = await confirmar({
      titulo: `Apagar ${item.nome} do cofre?`,
      texto: sobreApagar(item),
      rotuloSim: "Apagar",
      rotuloNao: "Cancelar",
    });
    if (!sim) return;
    try {
      await api.apagarDoCofre(id);
      anunciar(`${item.nome} saiu do cofre.`);
      location.hash = "#/cofre";
    } catch (e) {
      falhou(e);
    }
  }
  async function tirar(l: Liberacao) {
    const sim = await confirmar({
      titulo: `Tirar o acesso do ${l.quem_titulo.replace(" da Alice", "")}?`,
      texto: "Vale na hora. Se ele precisar de novo, pergunta para você.",
      rotuloSim: "Tirar o acesso",
      rotuloNao: "Cancelar",
      perigo: false,
    });
    if (sim) await api.tirarLiberacao(l.id).then(setItem).catch(falhou);
  }
  async function deixarLer(campo?: string) {
    const sim = await confirmar({
      titulo: `Deixar a Alice ler ${campo || item?.nome}?`,
      texto:
        tipo === "nota"
          ? "Ela sai do cofre e vai para Dados e notas. A Alice passa a usar sem perguntar, mas mandar para outra pessoa continua esperando o seu sim."
          : "Ele sai do cofre e vai para Dados e notas. Ela passa a usar sem perguntar, mas mandar para outra pessoa continua esperando o seu sim.",
      rotuloSim: "Deixar ler",
      rotuloNao: "Cancelar",
      perigo: false,
    });
    if (!sim) return;
    const r = await rev.comDigital((mesmo_assim) => api.deixarLer(id, { campo, mesmo_assim }));
    if (r) location.hash = r.tipo === "nota" ? `#/dados/notas/${encodeURIComponent(r.id)}` : "#/dados";
  }
  async function editar() {
    if (tipo === "nota") {
      const r = await rev.comDigital((mesmo_assim) => api.mostrarDoCofre(id, { campo: "", mesmo_assim }));
      if (!r) return;
      setTextoDaNota(r.valor);
    }
    setJanela("editar");
  }
  const fechou = (i: ItemAberto) => {
    setItem(i);
    setJanela(null);
  };

  return (
    <div className="pagina fe">
      <div className="fe-miolo">
        {voltar}
        <div className="gd-alto">
          <Marca tipo={tipo} tamanho="g" />
          <div className="txt">
            <h1>{item.nome}</h1>
            <p>
              {TIPOS_ITEM[tipo].titulo} · {item.pasta ? `pasta ${item.pasta.nome}` : "sem pasta"}
            </p>
          </div>
          <button type="button" className="fe-btn sec" onClick={editar}>
            Editar
          </button>
          <TresPontos rotulo={item.nome}>
            {(tipo === "login" || tipo === "chave") && (
              <button type="button" role="menuitem" onClick={() => setJanela("trocar")}>
                <Ic n="refresh" t={18} />
                {tipo === "login" ? "Trocar a senha" : "Trocar a chave"}
              </button>
            )}
            {tipo === "nota" && (
              <button type="button" role="menuitem" onClick={() => deixarLer()}>
                <Ic n="eye" t={18} />
                Deixar a Alice ler
              </button>
            )}
            {tipo === "dado" &&
              item.campos.map((c) => (
                <button key={c} type="button" role="menuitem" onClick={() => deixarLer(c)}>
                  <Ic n="eye" t={18} />
                  Deixar ler {c}
                </button>
              ))}
            <button type="button" role="menuitem" className="perigo" onClick={apagar}>
              <Ic n="trash" t={18} />
              Apagar do cofre
            </button>
          </TresPontos>
        </div>
        {(erro || rev.erro) && (
          <div className="gd-avisos">
            <Nota tom="bad">{erro || rev.erro}</Nota>
          </div>
        )}
        {trocou && (
          <div className="gd-avisos">
            <Nota tom="ok">{trocou}</Nota>
          </div>
        )}
        <div className="gd-colunas">
          <div className="esq">
            <section className="gd-caixa">
              {tipo === "nota" ? (
                rev.visto ? (
                  <>
                    <div className="topo">
                      <h2>A nota</h2>
                      <span>Some sozinha em {segundos(rev.resta)}</span>
                      <button type="button" className="fe-btn sec" onClick={rev.esconder}>
                        Esconder agora
                      </button>
                    </div>
                    <p className="gd-nota">{rev.visto.valor}</p>
                  </>
                ) : (
                  <div className="gd-coluna">
                    <h2>A nota</h2>
                    <p className="fe-p">
                      O conteúdo está escondido. O computador pede a sua digital ou a sua senha para mostrar.
                    </p>
                    <button
                      type="button"
                      className="fe-btn"
                      disabled={rev.esperando}
                      onClick={() => rev.mostrar(id, "")}
                    >
                      {rev.esperando ? "Esperando você confirmar" : "Mostrar a nota"}
                    </button>
                  </div>
                )
              ) : (
                <>
                  <h2>{DO_TIPO[tipo]}</h2>
                  {tipo === "login" && (
                    <>
                      <div className="gd-campo">
                        <span className="r">Site</span>
                        <span className="v">{item.site || "Sem site"}</span>
                      </div>
                      <div className="gd-campo">
                        <span className="r">Usuário</span>
                        <span className="v">{item.usuario || "Sem usuário"}</span>
                        {item.usuario && (
                          <button
                            type="button"
                            className="fe-link"
                            onClick={() => copiarAberto(item.usuario, anunciar, "Usuário")}
                          >
                            Copiar
                          </button>
                        )}
                      </div>
                    </>
                  )}
                  {tipo === "chave" && item.serve && (
                    <div className="gd-campo">
                      <span className="r">Para que serve</span>
                      <span className="v">{item.serve}</span>
                    </div>
                  )}
                  {tipo === "login" || tipo === "chave" ? (
                    <>
                      <div className="gd-campo">
                        <span className="r">{tipo === "login" ? "Senha" : "Chave"}</span>
                        <span className="v">
                          <Bolas n={10} />
                        </span>
                        <button type="button" className="fe-btn sec" onClick={() => setJanela("trocar")}>
                          {tipo === "login" ? "Trocar a senha" : "Trocar a chave"}
                        </button>
                      </div>
                      <p className="fe-nota">
                        {tipo === "login"
                          ? "A senha não aparece e não dá para copiar. Se você esqueceu, troque no site e depois aqui."
                          : "A chave não aparece e não dá para copiar. Se precisar dela em outro lugar, crie outra no serviço."}
                      </p>
                    </>
                  ) : (
                    <>
                      {item.campos.map((c, n) => {
                        const aberto = rev.visto?.campo === c;
                        return (
                          <div key={c} className={`gd-campo${n === item.campos.length - 1 ? " ultimo" : ""}`}>
                            <span className="r">{c}</span>
                            <span className="v">{aberto ? <strong>{rev.visto?.valor}</strong> : <Bolas n={7} />}</span>
                            <span className="gd-lado">
                              {aberto && <span className="fe-nota">Some em {segundos(rev.resta)}</span>}
                              <button
                                type="button"
                                className="fe-link"
                                aria-label={`${aberto ? "Esconder" : "Mostrar"} ${c}`}
                                disabled={rev.esperando}
                                onClick={() => (aberto ? rev.esconder() : rev.mostrar(id, c))}
                              >
                                {aberto ? "Esconder" : "Mostrar"}
                              </button>
                              <button
                                type="button"
                                className="fe-link"
                                aria-label={`Copiar ${c}`}
                                disabled={rev.esperando}
                                onClick={() => rev.copiar(id, c)}
                              >
                                Copiar
                              </button>
                            </span>
                          </div>
                        );
                      })}
                      <p className="fe-nota">
                        Mostrar e copiar pedem a sua digital ou a senha do computador. A Alice sabe que{" "}
                        {item.campos.length > 1 ? "estes campos existem" : `${item.campos[0]} existe`}, mas não lê o
                        valor.
                      </p>
                    </>
                  )}
                </>
              )}
            </section>
            {tipo === "nota" ? (
              <p className="gd-pe perto">
                <Ic n="shield" t={20} />
                <span>
                  A Alice sabe que esta nota existe, mas não lê. Se você perguntar por ela na conversa, ela diz que está
                  aqui e abre o cofre para você.
                </span>
              </p>
            ) : (
              <>
                <section className="gd-caixa">
                  <h2>Quem pode usar</h2>
                  {item.quem.map((l) => (
                    <div key={l.id} className="fe-regra">
                      <Ic n={l.quem === "navegador" ? "globe" : l.quem === "whatsapp" ? "chat" : "plug"} />
                      <div className="txt">
                        <span className="t">{l.quem_titulo}</span>
                        <span className="s">{comoPode(item, l)}</span>
                      </div>
                      <button type="button" className="fe-tirar" onClick={() => tirar(l)}>
                        Tirar
                      </button>
                    </div>
                  ))}
                  {item.acabaram.map((l) => (
                    <div key={l.id} className="fe-regra">
                      <Ic n={l.quem === "navegador" ? "globe" : l.quem === "whatsapp" ? "chat" : "plug"} />
                      <div className="txt">
                        <span className="t">{l.quem_titulo}</span>
                        <span className="s">
                          {l.ate ? `Acabou em ${ateLongo(l.ate)}.` : "Acabou."} Se precisar de novo, ele pede.
                        </span>
                      </div>
                      <span className="gd-semacesso">
                        <i />
                        Sem acesso
                      </span>
                    </div>
                  ))}
                  <p className="fe-nota">
                    {item.quem.length
                      ? tipo === "dado"
                        ? "Cada campo é liberado separado. Para liberar outro, espere o pedido dela em Aprovações."
                        : "Para liberar para mais alguém, espere o pedido dela em Aprovações."
                      : "Ninguém pode usar agora. Quando ela precisar, o pedido aparece em Aprovações."}
                  </p>
                </section>
                <section className="gd-caixa">
                  <h2>Onde já foi usado</h2>
                  {item.usos.length ? (
                    <ul className="gd-usos">
                      {item.usos.map((u) => (
                        <li key={`${u.em}${u.campo}${u.texto}`}>
                          <span>{quandoUsou(u.em)}</span>
                          <span>{usoComoFrase(item, u)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="fe-nota">Ainda não foi usado.</p>
                  )}
                </section>
              </>
            )}
          </div>
          <div className="dir">
            <section className="gd-caixa">
              <h2>Validade</h2>
              <Validade item={item} />
              <div className="fe-acoes gd-perto">
                {item.vence_em && (tipo === "login" || tipo === "chave") && item.situacao !== "ok" && (
                  <button type="button" className="fe-btn" onClick={() => setJanela("trocar")}>
                    Trocar agora
                  </button>
                )}
                <button type="button" className="fe-btn sec" onClick={() => setJanela("validade")}>
                  {item.vence_em ? "Mudar a data" : "Pôr uma data"}
                </button>
              </div>
            </section>
            {tipo === "nota" ? (
              item.abertas.length > 0 && (
                <section className="gd-caixa">
                  <h2>Aberta por você</h2>
                  <dl className="fe-dl">
                    {item.abertas.slice(0, 6).map((u) => {
                      const [dia, hora] = diaEHoraDoUso(u.em);
                      return (
                        <div key={u.em}>
                          <dt>{dia}</dt>
                          <dd>{`${hora}, no ${u.quem}`}</dd>
                        </div>
                      );
                    })}
                  </dl>
                </section>
              )
            ) : (
              <section className="gd-caixa">
                <h2>Sobre este item</h2>
                <dl className="fe-dl">
                  <div>
                    <dt>Guardado</dt>
                    <dd>{ateLongo(item.criado_em)}</dd>
                  </div>
                  {tipo === "dado" ? (
                    <div>
                      <dt>Campos</dt>
                      <dd>{item.campos.join(", ").replace(/, ([^,]*)$/, " e $1")}</dd>
                    </div>
                  ) : (
                    <div>
                      <dt>Trocado</dt>
                      <dd>{item.trocado_em === item.criado_em ? "Nunca" : ateLongo(item.trocado_em)}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Pasta</dt>
                    <dd>{item.pasta?.nome ?? "Sem pasta"}</dd>
                  </div>
                </dl>
              </section>
            )}
            <div className="fe-acoes">
              <button type="button" className="fe-tirar" onClick={apagar}>
                Apagar do cofre
              </button>
            </div>
          </div>
        </div>
        {rev.tarja}
      </div>
      {janela === "editar" && (
        <GuardarSegredo
          api={api}
          pastas={pastas}
          item={item}
          texto={textoDaNota}
          aoFechar={() => {
            setJanela(null);
            setTextoDaNota("");
          }}
          aoGuardar={fechou}
        />
      )}
      {janela === "validade" && (
        <MudarValidade api={api} item={item} aoFechar={() => setJanela(null)} aoMudar={fechou} />
      )}
      {janela === "trocar" && (tipo === "login" || tipo === "chave") && (
        <TrocarSegredo
          api={api}
          item={item}
          aoFechar={() => setJanela(null)}
          aoTrocar={(i) => {
            fechou(i);
            setTrocou(fraseDaTroca(i, item.situacao === "venceu"));
          }}
        />
      )}
    </div>
  );
}

const segundos = (n: number) => (n === 1 ? "1 segundo" : `${n} segundos`);
function Validade({ item }: { item: ItemAberto }) {
  if (!item.vence_em) return <p className="fe-p">Não vence.</p>;
  const ciclo =
    item.ciclo && (item.tipo === "login" || item.tipo === "chave")
      ? item.tipo === "login"
        ? ` O site pede uma senha nova a cada ${item.ciclo} dias.`
        : ` Você troca a cada ${item.ciclo} dias.`
      : "";
  return (
    <div className="gd-validade">
      <SeloValidade item={item} relogio />
      <p className="fe-p">
        {item.situacao === "venceu"
          ? `Venceu em ${ateLongo(item.vence_em)}. Ninguém usa até você ${item.tipo === "login" || item.tipo === "chave" ? "trocar" : "mudar a data"}.`
          : `${item.situacao === "ok" ? `Vence em ${comAno(item.vence_em)}` : semanaEDia(item.vence_em)}.${ciclo}`}
      </p>
    </div>
  );
}
