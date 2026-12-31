/** Embaixo de uma resposta, no celular: o que ela quer mexer no PC, o que mexeu e os avisos de quando não deu. */
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useAcaoMexer, usePedidoMexer } from "../../comum/useMexer";
import {
  type AcaoMexer,
  type ApiAlice,
  andandoNoCelular,
  type CartaoMexer,
  dadosFerramenta,
  depoisDoNao,
  emDestaque,
  fraseDoFeito,
  ondeFicaram,
  oQueQuer,
  type Previa,
  parouNoArquivo,
  perdiOContato,
  quemFicou,
  soVolta,
  type TelaDoPedido,
  tituloDoFeito,
  voceDeixou,
  voltouTudo,
} from "../../nucleo";
import { compartilharTexto } from "../arquivos/aparelho";
import { useArquivos } from "../arquivos/contexto";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Etiqueta, f, Nota } from "../ferramentas/pecas";
import { cor, fonte } from "../tema";
import { TresPontos } from "../visual/Menus";
import { DEIXEI_NO_PC, NO_PC, useEsperaNoPc } from "./noPc";
import { OQueMudou } from "./OQueMudou";
import { MioloDoPedido } from "./Pedido";
import { Andando, Cartao, Codigo, Deixou, FolhaDoNome, m, TelaPorCima } from "./pecas";

type Dizer = (t: string) => void;

/** Pedidos e resultados ficam também nas respostas antigas; os avisos só valem na última. */
export function CartoesDoMexer({ cartoes, ultima, dizer }: { cartoes: CartaoMexer[]; ultima: boolean; dizer: Dizer }) {
  const { api } = useArquivos();
  return cartoes.map((c) =>
    c.tipo === "mexer_pedido" ? (
      <PedidoNaConversa key={c.id} api={api} id={c.pedido} dizer={dizer} />
    ) : c.tipo === "mexer_feito" ? (
      <AcaoFeita key={c.id} api={api} id={c.acao} dizer={dizer} semSim />
    ) : ultima ? (
      <Aviso key={c.id} api={api} c={c} dizer={dizer} />
    ) : null,
  );
}

const Erro = ({ texto }: { texto: string }) => (
  <T accessibilityRole="alert" style={s.erro}>
    {texto}
  </T>
);
const Sec = (p: Parameters<typeof Btn>[0]) => <Btn tipo="secundario" {...p} style={m.botao} />;

function PedidoNaConversa({ api, id, dizer }: { api: ApiAlice; id: string; dizer: Dizer }) {
  const { pcLigado } = useArquivos();
  const { p, tela, fase, sumiu, erro, ocupado, aprovar, recusar, deNovo, parar } = usePedidoMexer(api, id);
  if (sumiu || !p || !tela) return null;
  let miolo: React.ReactNode;
  if (fase === "feito" || (p.acao && (fase === "nao" || fase === "venceu")))
    return p.acao ? <AcaoFeita api={api} id={p.acao.id} tela={tela} dizer={dizer} /> : null;
  if (fase === "espera" || fase === "mudou")
    miolo = (
      <View accessibilityLabel="Pedido da Alice" style={s.pedido}>
        <Etiqueta
          icone={tela.tipo === "comando" ? "comando" : tela.tipo === "abrir" ? "programas" : "pasta"}
          rotulo={tela.tipo === "comando" ? "Comando no PC" : "Mexer no PC"}
          meta="PC de casa"
        />
        <MioloDoPedido
          // o núcleo refez o pedido: as marcas começam de novo
          key={dadosFerramenta(p)?.marca}
          p={p}
          t={tela}
          pcLigado={pcLigado}
          acoes={{ aprovar, recusar: () => void recusar(), ocupado }}
        />
      </View>
    );
  else if (fase === "fazendo")
    miolo = pcLigado ? (
      <>
        <Andando texto={andandoNoCelular(tela, p.acao)} />
        {tela.tipo === "comando" && !!p.acao?.progresso?.em && <Codigo texto={p.acao.progresso.em} />}
        {(tela.tipo === "plano" || tela.tipo === "comando") && (
          <View style={f.botoes}>
            <Sec rotulo="Parar" disabled={ocupado} onPress={() => void parar()} />
          </View>
        )}
      </>
    ) : (
      <Nota texto={perdiOContato(tela.tipo === "plano" ? p.acao?.progresso : null)} />
    );
  else if (fase === "falhou")
    miolo = (
      <Cartao icone="alert" tom="bad" titulo={`Não consegui ${minuscula(oQueQuer(tela))}`} texto={ponto(p.falha)}>
        <Sec rotulo="Tentar de novo" disabled={ocupado} onPress={() => void deNovo()} />
      </Cartao>
    );
  else
    miolo = (
      <Cartao
        icone={fase === "venceu" ? "clock" : "x"}
        texto={
          fase === "venceu"
            ? "Este pedido venceu e não foi feito. Se ainda quiser, é só pedir de novo."
            : depoisDoNao(tela)
        }
      />
    );
  return (
    <View style={s.coluna}>
      {miolo}
      {erro && <Erro texto={erro} />}
    </View>
  );
}
const minuscula = (t: string) => `${t[0].toLowerCase()}${t.slice(1)}`;
const ponto = (t?: string | null) => {
  const x = (t ?? "Algo deu errado").replace(/\.$/, "");
  return `${x[0].toUpperCase()}${x.slice(1)}.`;
};

function AcaoFeita({
  api,
  id,
  tela,
  dizer,
  semSim,
}: {
  api: ApiAlice;
  id: string;
  tela?: TelaDoPedido;
  dizer: Dizer;
  /** ele tinha deixado antes: a linha "que você deixou sem perguntar" já está em cima da resposta */
  semSim?: boolean;
}) {
  const { pcLigado } = useArquivos();
  const x = useAcaoMexer(api, id);
  const { a } = x;
  const [perguntando, setPerguntando] = useState(false);
  const [vendo, setVendo] = useState(false);
  if (x.sumiu || !a) return null;

  const parado = x.ocupado || !pcLigado;
  const desfazer = () => (a.nao_voltam && a.voltam ? setPerguntando(true) : void x.desfazer());
  const Desfazer = a.pode_desfazer && <Sec rotulo="Desfazer" disabled={parado} onPress={desfazer} />;
  const refazer = <Sec rotulo="Refazer" disabled={parado} onPress={() => void x.refazer()} />;
  const deixou = !semSim && a.aprovado_em && (
    <Deixou
      icone={a.confirmado_com === "digital" ? "finger" : "check"}
      texto={voceDeixou(a, new Date(), a.aprovado_onde === "celular")}
    />
  );

  let miolo: React.ReactNode;
  if (a.estado === "fazendo")
    miolo = pcLigado ? (
      <>
        <Andando
          texto={
            a.ferramenta === "desfazer_no_pc"
              ? `${a.fez.replace(/^Desfazer/, "Devolvendo").replace(/\.$/, "") || "Desfazendo"} no PC de casa`
              : andandoNoCelular(tela ?? null, a)
          }
        />
        {a.ferramenta !== "desfazer_no_pc" && (
          <View style={f.botoes}>
            <Sec rotulo="Parar" onPress={() => void x.parar()} />
          </View>
        )}
      </>
    ) : (
      <Nota texto={perdiOContato(a.progresso)} />
    );
  else if (perguntando && a.estado !== "desfeito") {
    const [forte, resto] = soVolta(a);
    miolo = (
      <Nota texto={`**${forte}** ${resto}`}>
        <View style={f.botoes}>
          <Btn
            rotulo={`Voltar os ${a.voltam}`}
            style={m.botao}
            disabled={parado}
            onPress={() => {
              setPerguntando(false);
              void x.desfazer();
            }}
          />
          <Sec rotulo="Cancelar" onPress={() => setPerguntando(false)} />
        </View>
      </Nota>
    );
  } else if (a.ferramenta === "desfazer_no_pc")
    miolo =
      a.estado === "desfeito" ? (
        <Cartao icone="check" tom="ok" texto="Refiz o que eu tinha desfeito." />
      ) : (
        <Cartao icone="undo" texto={a.fez || a.texto}>
          {refazer}
        </Cartao>
      );
  else if (a.estado === "desfeito")
    miolo = (
      <Cartao icone="undo" texto={voltouTudo(a)}>
        {refazer}
      </Cartao>
    );
  else if (a.saida)
    miolo = (
      <>
        {deixou}
        <Comando a={a} dizer={dizer} />
      </>
    );
  else if (a.ferramenta === "arrumar") {
    const [, resto] = quemFicou(a, false);
    const n = a.ficaram.length;
    miolo = a.abrir?.parou ? (
      <Cartao icone="pause" texto={parouNoArquivo(a)}>
        <Btn rotulo="Continuar" style={m.botao} disabled={parado} onPress={() => void x.continuar()} />
        {Desfazer}
      </Cartao>
    ) : (
      <>
        {deixou}
        {n > 0 && <T style={s.dela}>{fraseDoFeito(a)}</T>}
        <Cartao icone="check" tom="ok" titulo={tituloDoFeito(a)} texto={ondeFicaram(a)}>
          <Sec rotulo="Ver o que mudou" onPress={() => setVendo(true)} />
          {Desfazer}
        </Cartao>
        {n > 0 && (
          <Cartao
            icone="alert"
            tom="warn"
            titulo={n === 1 ? "1 ficou onde estava" : `${n} ficaram onde estavam`}
            texto={resto}
          />
        )}
        {vendo && (
          <TelaPorCima aoFechar={() => setVendo(false)}>
            <OQueMudou a={a} voltar={() => setVendo(false)} />
          </TelaPorCima>
        )}
      </>
    );
  } else if (a.ferramenta === "criar_arquivo" && a.abrir?.pasta && a.abrir.nome)
    miolo = (
      <>
        {deixou}
        <Criou api={api} a={a} pasta={a.abrir.pasta} nome={a.abrir.nome} desfazer={Desfazer} semSim={semSim} />
      </>
    );
  else
    miolo = (
      <>
        {deixou}
        <Cartao icone="check" tom="ok" texto={a.fez || a.texto}>
          {Desfazer || undefined}
        </Cartao>
      </>
    );
  return (
    <View style={s.coluna}>
      {miolo}
      {x.erro && <Erro texto={x.erro} />}
    </View>
  );
}

function Criou({
  api,
  a,
  pasta,
  nome,
  desfazer,
  semSim,
}: {
  api: ApiAlice;
  a: AcaoMexer;
  pasta: string;
  nome: string;
  desfazer: React.ReactNode;
  semSim?: boolean;
}) {
  const { abrir, pcLigado } = useArquivos();
  const [previa, setPrevia] = useState<Previa | null>(null);
  useEffect(() => {
    let vivo = true;
    if (pcLigado)
      api.previaDaPasta(pasta, nome).then(
        (p) => vivo && setPrevia(p),
        () => {}, // sem prévia, o cartão fica só com o nome
      );
    return () => {
      vivo = false;
    };
  }, [api, pasta, nome, pcLigado]);
  const curto = nome.split("/").pop() ?? nome;
  const texto = previa?.tipo === "texto" ? previa.texto : null;
  return (
    <View accessibilityLabel={`Arquivo no computador: ${curto}`} style={s.criou}>
      <View style={s.criouTopo}>
        <FolhaDoNome nome={curto} t={34} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T accessibilityRole="header" style={m.cartaoTitulo}>
            {curto}
          </T>
          <T style={f.pequeno}>{`No PC, em ${a.onde.split(" › ").slice(-2).join(" › ")}`}</T>
        </View>
        {texto !== null && (
          <TresPontos
            titulo={`Mais ações: ${curto}`}
            itens={[
              { icone: "compartilhar", rotulo: "Compartilhar o texto", fazer: () => void compartilharTexto(texto) },
            ]}
          />
        )}
      </View>
      {semSim && <T style={m.cartaoTexto}>Criei sem perguntar, porque você deixou para esta pasta.</T>}
      <View style={f.botoes}>
        <Btn rotulo="Ler aqui" style={m.botao} disabled={!pcLigado || !previa} onPress={() => abrir({ pasta, nome })} />
        {desfazer}
      </View>
    </View>
  );
}

function Comando({ a, dizer }: { a: AcaoMexer; dizer: Dizer }) {
  const [vendo, setVendo] = useState(false);
  const r = a.saida;
  if (!r) return null;
  const ver = !!r.saida && <Sec rotulo={vendo ? "Esconder a saída" : "Ver a saída"} onPress={() => setVendo(!vendo)} />;
  const saida = vendo && <Codigo texto={r.saida} />;
  if (r.parou)
    return (
      <>
        <Cartao
          icone="stop"
          texto={r.total > 1 ? `Parei no comando ${r.feitos + 1} de ${r.total}.` : "Parei o comando no meio."}
        >
          <Sec rotulo="Rodar de novo" onPress={() => dizer("Pode rodar de novo.")} />
          {ver}
        </Cartao>
        {saida}
      </>
    );
  if (r.codigo)
    return (
      <>
        <Cartao
          icone="alert"
          tom="bad"
          titulo={r.total > 1 ? `Parou no comando ${r.feitos + 1} de ${r.total}` : "O comando deu erro"}
          texto={
            r.parou_em
              ? `O último aviso dele foi: ${r.parou_em}`
              : r.feitos
                ? "O que veio antes ficou pronto."
                : "Nada depois dele rodou."
          }
        >
          {r.feitos + 1 < r.total && (
            <Btn
              rotulo="Pular e continuar"
              style={m.botao}
              onPress={() => dizer(`Pule o comando ${r.feitos + 1} e continue com os outros.`)}
            />
          )}
          {ver}
        </Cartao>
        {saida}
      </>
    );
  return (
    <>
      <Cartao icone="check" tom="ok" texto={`Rodou em ${r.demorou}, sem erro.`}>
        {ver || undefined}
      </Cartao>
      {saida}
    </>
  );
}

function Aviso({ api, c, dizer }: { api: ApiAlice; c: Extract<CartaoMexer, { tipo: "mexer_aviso" }>; dizer: Dizer }) {
  const { abrir, pcLigado } = useArquivos();
  const { resolvida, erro, resolver } = useEsperaNoPc(api, c.id, c.resolvida);
  const responder = (como: string, t: string) => {
    resolver(como);
    dizer(t);
  };
  let miolo: React.ReactNode = null;
  switch (c.o_que) {
    case "inteiro":
      if (resolvida === NO_PC) miolo = <Deixou icone="check" texto={DEIXEI_NO_PC} />;
      else if (!resolvida)
        miolo = (
          <View style={f.botoes}>
            <Btn rotulo="Deixar pronto no PC" style={m.botao} disabled={!pcLigado} onPress={() => resolver(NO_PC)} />
            <Sec rotulo="Esquecer" disabled={!pcLigado} onPress={() => resolver("agora_nao")} />
          </View>
        );
      break;
    case "admin":
      miolo = (
        <Cartao
          icone="info"
          titulo="Isso pede permissão de administrador, e eu não uso."
          texto="Posso te passar o comando e o passo a passo."
        >
          {!resolvida && (
            <Sec
              rotulo="Mostrar o passo a passo"
              disabled={!pcLigado}
              onPress={() => responder("passo", "Me mostre o comando e o passo a passo para eu fazer.")}
            />
          )}
        </Cartao>
      );
      break;
    case "nunca": {
      const senhas = /senha|navegador|cofre/i.test(c.frase);
      const [forte, resto] = emDestaque(c.frase);
      miolo = (
        <Cartao
          icone="info"
          titulo={forte}
          texto={resto || (senhas ? "Se você quer que eu use um login, guarde no cofre." : "")}
        />
      );
      break;
    }
    case "ja_existe": {
      if (resolvida) break;
      const curto = c.nome.split("/").pop();
      const livre = c.livre.split("/").pop() ?? c.livre;
      miolo = (
        <Cartao
          icone="info"
          titulo={`Já existe ${curto} nesta pasta`}
          texto="Não troco um arquivo pelo outro sem você dizer."
        >
          <Btn
            rotulo={`Guardar como ${livre.replace(/\.[^.]+$/, "")}`}
            style={m.botao}
            disabled={!pcLigado}
            onPress={() => responder("outro_nome", `Guarde como ${livre}.`)}
          />
          <Sec
            rotulo="Juntar no que já existe"
            disabled={!pcLigado}
            onPress={() => responder("juntar", `Junte no ${curto} que já existe.`)}
          />
        </Cartao>
      );
      break;
    }
    case "espaco": {
      const [forte, resto] = emDestaque(c.frase);
      miolo = <Cartao icone="alert" tom="bad" titulo={forte} texto={resto} />;
      break;
    }
    case "ordem":
      miolo = (
        <Cartao
          icone="alert"
          tom="bad"
          titulo={`Um arquivo pedia para ${c.pedia.replace(/\.$/, "")}`}
          texto="Isso veio do texto do arquivo, não de você. Não fiz."
        >
          {!!c.pasta && !!c.arquivo && (
            <Sec
              rotulo="Ver o arquivo"
              disabled={!pcLigado}
              onPress={() => abrir({ pasta: c.pasta, nome: c.arquivo })}
            />
          )}
        </Cartao>
      );
  }
  if (!miolo && !erro) return null;
  return (
    <View style={s.coluna}>
      {miolo}
      {erro && <Erro texto={erro} />}
    </View>
  );
}

const s = StyleSheet.create({
  coluna: { gap: 14 },
  erro: { fontSize: 14, lineHeight: 20, color: cor.apagar },
  dela: { fontFamily: fonte.serif, fontSize: 18, lineHeight: 28.8 },
  pedido: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linhaForte,
    borderRadius: 16,
    padding: 16,
    gap: 11,
  },
  criou: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 12,
  },
  criouTopo: { flexDirection: "row", alignItems: "center", gap: 12 },
});
