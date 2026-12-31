/** Entrar num site pelo celular: com um login do cofre, com a senha nova do que o site recusou, ou digitando agora. */
import { useState } from "react";
import { View } from "react-native";
import { OUTRO_LOGIN, useEntrarNoSite } from "../../comum/guardados";
import {
  type ApiAlice,
  type DadosNavegador,
  type LoginsDoCofre,
  type Pedido,
  type RespostaPreencher,
  subDoLogin,
} from "../../nucleo";
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { f as ef, Marcar, Nota } from "../ferramentas/pecas";
import { CampoTexto, EscolhaPasta, Link, provarQueEEle, Radios } from "./pecas";

export function EntrarNoSite({
  api,
  p,
  d,
  dominio,
  foto,
  aoResponder,
  aoRecusar,
}: {
  api: ApiAlice;
  p: Pedido;
  d: DadosNavegador & LoginsDoCofre;
  /** "Sua senha vai para x", com o cadeado */
  dominio: React.ReactNode;
  foto: React.ReactNode;
  aoResponder: (r: RespostaPreencher) => void;
  aoRecusar: () => void;
}) {
  const [vendo, setVendo] = useState(false);
  const f = useEntrarNoSite({
    api,
    p,
    d,
    confirmar: () => provarQueEEle(`Confirme para entrar em ${d.dominio}`),
    aoResponder,
  });
  const { tem, doCofre, recusado, parece, continua, comItem, noCofre, erro } = f;
  const pagina = (
    <>
      <View style={{ alignSelf: "flex-start" }}>
        <Link rotulo={vendo ? "Esconder a página" : "Ver a página"} aoTocar={() => setVendo(!vendo)} />
      </View>
      {vendo && foto}
    </>
  );
  if (parece)
    return (
      <>
        <Nota
          tom="bad"
          texto={`**Este site não é o do seu login ${parece.nome}.** O login do cofre vale para ${parece.site}, e a página aberta é ${parece.aberta}. Pode ser golpe.`}
        />
        <T style={ef.texto}>Não preenchi nada.</T>
        {pagina}
        <View style={ef.botoes}>
          <Btn rotulo="Fechar a página" onPress={aoRecusar} />
        </View>
      </>
    );
  return (
    <>
      {recusado && <Nota texto={`**O site não aceitou a senha guardada em ${recusado.nome}.** Ela pode ter mudado.`} />}
      {!recusado && !continua && doCofre.length > 0 && (
        <>
          <Radios
            rotulo="Com qual login"
            valor={f.qual}
            aoMudar={f.setQual}
            opcoes={[
              ...doCofre.map((i) => ({ valor: i.id, texto: i.nome, ajuda: subDoLogin(i) })),
              { valor: OUTRO_LOGIN, texto: "Usar outro login" },
            ]}
          />
          {comItem && doCofre.length === 1 && (
            <Marcar rotulo="Não perguntar mais para entrar neste site" ligado={f.sempre} aoMudar={f.setSempre} />
          )}
        </>
      )}
      {!comItem && (
        <>
          {!recusado && dominio}
          {tem.has("usuario") && !recusado && (
            <CampoTexto rotulo="E-mail ou usuário" valor={f.usuario} aoMudar={f.setUsuario} teclado="email-address" />
          )}
          {tem.has("senha") && (
            <CampoTexto rotulo={recusado ? "Senha nova" : "Senha"} secreto valor={f.senha} aoMudar={f.setSenha} />
          )}
          {recusado && <Marcar rotulo="Atualizar no cofre" ligado={f.atualizar} aoMudar={f.setAtualizar} />}
          {!recusado && !continua && (
            <View>
              <T style={[ef.rotulo, { marginBottom: 2 }]}>Depois de entrar</T>
              <Radios
                rotulo="Depois de entrar"
                valor={f.depois}
                aoMudar={f.setDepois}
                opcoes={[
                  {
                    valor: "vez",
                    texto: "Usar só desta vez",
                    ajuda: "A senha é usada para entrar e não fica guardada em lugar nenhum.",
                  },
                  {
                    valor: "cofre",
                    texto: "Guardar no cofre",
                    ajuda: "Cria um login. Na próxima vez, você só confirma.",
                  },
                ]}
              />
            </View>
          )}
          {!recusado && !continua && noCofre && (
            <>
              <CampoTexto rotulo="Nome no cofre" valor={f.nome} aoMudar={f.setNome} dica={d.dominio ?? ""} />
              <EscolhaPasta pastas={f.pastas} valor={f.pasta} aoMudar={f.setPasta} />
            </>
          )}
          {pagina}
        </>
      )}
      {erro && <Nota tom="bad" texto={`**Não deu certo.** ${erro}`} />}
      <View style={ef.botoes}>
        <Btn
          rotulo={f.botao}
          icone="finger"
          disabled={!f.pronto}
          style={{ paddingHorizontal: 16 }}
          onPress={f.entrar}
        />
        <Btn
          rotulo={recusado ? "Deixar para depois" : "Recusar"}
          tipo={recusado ? "secundario" : "texto-perigo"}
          style={{ paddingHorizontal: 16 }}
          onPress={aoRecusar}
        />
      </View>
    </>
  );
}
