/** Em Aprovações, no celular: ela quer usar algo do cofre, ou precisa de algo que ainda não está lá. */
import { useState } from "react";
import { View } from "react-native";
import {
  type ApiAlice,
  ateLongo,
  dadosSegredo,
  type Liberar,
  type Pedido,
  type Prazo,
  prazosDoPedido,
  textoDoCofreNaMensagem,
} from "../../nucleo";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Alerta, Folha } from "../componentes/lembretes";
import { f, Nota, Resumo } from "../ferramentas/pecas";
import { CIFRADA, TrocarSegredo, usePastas } from "./Escrever";
import { CampoTexto, EscolhaPasta, g, Link, provarQueEEle, Radios, useRevelar } from "./pecas";

type Fazer = (a: () => Promise<unknown>) => Promise<void>;

export function PedidoDeSegredo({
  p,
  api,
  pcLigado,
  fazer,
}: {
  p: Pedido;
  api: ApiAlice;
  pcLigado: boolean;
  fazer: Fazer;
}) {
  const [aberta, setAberta] = useState<"prazo" | "trocar" | null>(null);
  const [valor, setValor] = useState("");
  const d = dadosSegredo(p);
  if (!d) return null;
  const desligado = <Nota texto="O PC de casa está desligado. O pedido fica aqui e você aprova quando ele ligar." />;
  const negar = (rotulo = "Negar") => (
    <Btn
      rotulo={rotulo}
      tipo="texto-perigo"
      style={{ paddingHorizontal: 6 }}
      onPress={() => fazer(() => api.recusar(p.id))}
    />
  );
  const liberar = (l: Liberar) =>
    fazer(async () => {
      const c = await provarQueEEle(`Confirme para liberar ${d.nome}`);
      if (c) await api.liberarSegredo(p.id, { ...l, ...c });
    });
  const origem = p.conversa_origem_titulo ? (
    <T style={f.pequeno}>{`Você pediu na conversa ${p.conversa_origem_titulo}`}</T>
  ) : null;

  if (d.o_que === "falta")
    return (
      <>
        <Resumo texto={`O conector ${d.quem_titulo} precisa de uma chave que ainda não está no cofre.`} />
        {pcLigado ? <Falta p={p} api={api} liberar={liberar} negar={negar("Agora não")} /> : desligado}
      </>
    );
  if (d.o_que === "campo_falta")
    return (
      <>
        <Resumo texto={`O site **${d.onde}** pede **${d.campo}**, e isso não está em **${d.nome}**.`} />
        {pcLigado ? (
          <>
            <CampoTexto rotulo={d.campo ?? "Valor"} valor={valor} aoMudar={setValor} />
            {origem}
            <View style={f.botoes}>
              <Btn
                rotulo="Usar só agora"
                disabled={!valor.trim()}
                onPress={() => liberar({ valor: valor.trim(), so_agora: true })}
              />
              <Btn
                rotulo={`Guardar em ${d.nome}`}
                tipo="secundario"
                disabled={!valor.trim()}
                onPress={() => liberar({ valor: valor.trim(), prazo: "vez" })}
              />
              {negar()}
            </View>
          </>
        ) : (
          desligado
        )}
      </>
    );
  if (d.o_que === "venceu") {
    const token = /^token/i.test(d.nome);
    return (
      <>
        <Resumo
          texto={`O ${d.quem_titulo} quer usar **${d.nome}**, mas ${token ? "ele" : "ela"} venceu${d.venceu_em ? ` em ${ateLongo(d.venceu_em)}` : ""}.`}
        />
        {origem}
        {pcLigado ? (
          <View style={f.botoes}>
            <Btn rotulo={token ? "Trocar o token" : "Trocar a chave"} onPress={() => setAberta("trocar")} />
            {negar()}
          </View>
        ) : (
          desligado
        )}
        {aberta === "trocar" && d.item_id && (
          <TrocarSegredo
            api={api}
            item={{ id: d.item_id, nome: d.nome, tipo: "chave", ciclo: null }}
            aoFechar={() => setAberta(null)}
            aoTrocar={() => {
              setAberta(null);
              fazer(async () => {});
            }}
          />
        )}
      </>
    );
  }

  return (
    <>
      <Resumo
        texto={
          d.o_que === "campo"
            ? `O Navegador quer escrever **${d.nome}, ${d.campo}** em **${d.onde}**${d.para ? `, ${d.para}` : ""}.`
            : d.resumo
        }
      />
      {origem}
      {pcLigado ? (
        <View style={f.botoes}>
          <Btn rotulo="Escolher por quanto tempo" style={{ flex: 1 }} onPress={() => setAberta("prazo")} />
        </View>
      ) : (
        desligado
      )}
      {aberta === "prazo" && (
        <PorQuantoTempo
          p={p}
          aoFechar={() => setAberta(null)}
          negar={() => {
            setAberta(null);
            fazer(() => api.recusar(p.id));
          }}
          liberar={async (prazo) => {
            const c = await provarQueEEle(`Confirme para liberar ${d.nome}`);
            if (!c) return;
            await api.liberarSegredo(p.id, { prazo, ...c });
            setAberta(null);
            await fazer(async () => {});
          }}
        />
      )}
    </>
  );
}

function PorQuantoTempo({
  p,
  liberar,
  negar,
  aoFechar,
}: {
  p: Pedido;
  liberar: (prazo: Prazo) => Promise<void>;
  negar: () => void;
  aoFechar: () => void;
}) {
  const opcoes = prazosDoPedido(p);
  const [prazo, setPrazo] = useState<Prazo>(opcoes[0].valor);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const d = dadosSegredo(p);
  if (!d) return null;
  const quem = d.quem_titulo.replace(" da Alice", "");
  const titulo =
    d.o_que === "login"
      ? `Liberar o login ${d.nome} para o ${quem}?`
      : d.o_que === "campo"
        ? `Liberar ${d.nome}, ${d.campo} para o ${quem}?`
        : `Liberar ${d.nome} para o ${quem}?`;
  const texto =
    d.o_que === "login"
      ? `Ele entra em ${d.onde}${d.para ? ` para ${d.para.replace(/^para /, "")}` : ""}. A senha não aparece para ninguém.`
      : d.o_que === "campo"
        ? `Ele escreve em ${d.onde}. A Alice não lê o valor.`
        : "Ele usa a chave para funcionar. Ela não aparece para ninguém.";
  return (
    <Folha titulo={titulo} aoFechar={aoFechar}>
      <T accessibilityRole="header" style={g.perguntaTitulo}>
        {titulo}
      </T>
      <T style={f.texto}>{texto}</T>
      <Radios rotulo="Por quanto tempo" valor={prazo} opcoes={opcoes} aoMudar={setPrazo} />
      {erro && <Alerta texto={erro} />}
      <Btn
        rotulo="Liberar"
        icone="finger"
        disabled={ocupado}
        onPress={async () => {
          setOcupado(true);
          setErro(null);
          await liberar(prazo).catch((e: Error) => setErro(e.message));
          setOcupado(false);
        }}
      />
      <Btn rotulo="Negar" tipo="texto-perigo" disabled={ocupado} onPress={negar} />
    </Folha>
  );
}

function Falta({
  p,
  api,
  liberar,
  negar,
}: {
  p: Pedido;
  api: ApiAlice;
  liberar: (l: Liberar) => Promise<void>;
  negar: React.ReactNode;
}) {
  const d = dadosSegredo(p);
  const pastas = usePastas(api);
  const [valor, setValor] = useState("");
  const [escolhida, setPasta] = useState<string | null | undefined>(undefined);
  if (!d) return null;
  const pasta =
    escolhida === undefined ? (pastas.find((x) => x.nome === "Chaves de programas")?.id ?? null) : escolhida;
  return (
    <>
      <CampoTexto
        rotulo={d.nome}
        secreto
        valor={valor}
        aoMudar={setValor}
        ajuda={[d.ajuda, CIFRADA].filter(Boolean).join(" ")}
      />
      <EscolhaPasta rotulo="Guardar na pasta" pastas={pastas} valor={pasta} aoMudar={setPasta} />
      <View style={f.botoes}>
        <Btn
          rotulo={`Guardar e liberar para o ${d.quem_titulo}`}
          disabled={!valor}
          onPress={async () => {
            await liberar({ valor, pasta_id: pasta, prazo: "sempre" });
            setValor("");
          }}
        />
        {negar}
      </View>
    </>
  );
}

/** Embaixo de uma mensagem que leva algo do cofre: ver como ela vai chegar, só para ele. */
export function ComoVaiChegar({ p, api, texto }: { p: Pedido; api: ApiAlice; texto?: string }) {
  const rev = useRevelar(api, () => {});
  const [chega, setChega] = useState<string | null>(null);
  const ver = async () => {
    if (chega !== null) return setChega(null);
    const r = await rev.comDigital("Confirme para ver como vai chegar", (c) =>
      api.comoVaiChegar(p.id, { texto, ...c }),
    );
    if (!r) return;
    setChega(r.texto);
    setTimeout(() => setChega(null), 60_000);
  };
  return (
    <>
      {chega !== null && <T style={f.texto}>{chega}</T>}
      <View style={{ alignSelf: "flex-start" }}>
        <Link
          rotulo={chega === null ? "Mostrar como vai chegar" : "Esconder"}
          desligado={rev.esperando}
          aoTocar={ver}
        />
      </View>
      {rev.erro && <Alerta texto={rev.erro} />}
      <T style={f.pequeno}>{textoDoCofreNaMensagem(p.destino)}</T>
    </>
  );
}
