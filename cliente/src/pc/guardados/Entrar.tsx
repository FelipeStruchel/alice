/**
 * Entrar num site com um login do cofre ou com um novo, que pode valer só desta vez ou ficar no cofre. O que ele
 * digita existe só aqui e some depois de mandado. Num site que imita o do login, não há botão para preencher.
 */
import { OUTRO_LOGIN, useEntrarNoSite } from "../../comum/guardados";
import {
  type ApiAlice,
  type DadosNavegador,
  type LoginsDoCofre,
  type Pedido,
  type RespostaPreencher,
  subDoLogin,
} from "../../nucleo";
import { Nota } from "../ferramentas/pecas";
import { Radios } from "./PedidoSegredo";
import { CampoTexto, EscolhaPasta, useEstiloGuardados } from "./pecas";

export function EntrarNoSite({
  api,
  p,
  d,
  rotuloDesistir,
  dominio,
  janela,
  aoResponder,
  aoDesistir,
  extra,
  foto,
}: {
  api: ApiAlice;
  p: Pedido;
  d: DadosNavegador & LoginsDoCofre;
  rotuloDesistir: string;
  /** "Sua senha vai para x", com o cadeado */
  dominio: React.ReactNode;
  /** digitar na janela dela, no lugar daqui */
  janela: () => Promise<void>;
  aoResponder: (r: RespostaPreencher) => void;
  aoDesistir: () => void;
  extra?: React.ReactNode;
  foto?: React.ReactNode;
}) {
  useEstiloGuardados();
  const f = useEntrarNoSite({ api, p, d, aoResponder });
  const { tem, doCofre, recusado, parece, continua, comItem, noCofre, erro } = f;
  const naJanela = () => janela().catch(f.setErro);
  const desistir = (texto = rotuloDesistir, jeito = "perigo") => (
    <button type="button" className={`fe-btn ${jeito}`} onClick={aoDesistir}>
      {texto}
    </button>
  );

  if (parece)
    return (
      <div className="gd-entrar">
        <Nota tom="bad">
          <strong>Este site não é o do seu login {parece.nome}.</strong> O login do cofre vale para {parece.site}, e a
          página aberta é {parece.aberta}. Pode ser golpe.
        </Nota>
        <p className="fe-p">Não preenchi nada.</p>
        <div className="fe-acoes">
          <button type="button" className="fe-btn" onClick={aoDesistir}>
            Fechar a página
          </button>
          <button type="button" className="fe-btn sec" onClick={naJanela}>
            Ver a página
          </button>
        </div>
        {erro && <Nota tom="bad">{erro}</Nota>}
      </div>
    );

  const digitando = !comItem && !recusado;
  const formulario = (
    <form
      className="gd-entrar"
      onSubmit={(e) => {
        e.preventDefault();
        f.entrar();
      }}
      autoComplete="off"
    >
      {digitando && dominio}
      {recusado && (
        <Nota>
          <strong>O site não aceitou a senha guardada em {recusado.nome}.</strong> Ela pode ter mudado.
        </Nota>
      )}
      {!recusado && !continua && doCofre.length > 0 && (
        <>
          <Radios
            rotulo="Com qual login"
            nome={`login-${p.id}`}
            valor={f.qual}
            aoMudar={f.setQual}
            opcoes={[
              ...doCofre.map((i) => ({ valor: i.id, texto: i.nome, ajuda: subDoLogin(i) })),
              { valor: OUTRO_LOGIN, texto: "Usar outro login", forte: true },
            ]}
          />
          {comItem && doCofre.length === 1 && (
            <label className="fe-marcar">
              <input type="checkbox" checked={f.sempre} onChange={(e) => f.setSempre(e.target.checked)} />
              <span>Não perguntar mais para entrar neste site</span>
            </label>
          )}
        </>
      )}
      {!comItem && (
        <>
          {tem.has("usuario") && !recusado && (
            <CampoTexto rotulo="E-mail ou usuário" valor={f.usuario} aoMudar={f.setUsuario} />
          )}
          {tem.has("senha") && (
            <CampoTexto
              rotulo={recusado ? "Senha nova" : "Senha"}
              tipo="password"
              valor={f.senha}
              aoMudar={f.setSenha}
            />
          )}
          {recusado && (
            <label className="fe-marcar">
              <input type="checkbox" checked={f.atualizar} onChange={(e) => f.setAtualizar(e.target.checked)} />
              <span>Atualizar no cofre</span>
            </label>
          )}
          {!recusado && !continua && (
            <div>
              <span className="gd-rot">Depois de entrar</span>
              <Radios
                rotulo="Depois de entrar"
                nome={`depois-${p.id}`}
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
            </div>
          )}
          {!recusado && !continua && noCofre && (
            <div className="gd-onde">
              <CampoTexto rotulo="Nome no cofre" valor={f.nome} aoMudar={f.setNome} dica={d.dominio ?? ""} />
              <EscolhaPasta pastas={f.pastas} valor={f.pasta} aoMudar={f.setPasta} />
            </div>
          )}
        </>
      )}
      {erro && (
        <Nota tom="bad">
          <strong>Não deu certo.</strong> {erro}
        </Nota>
      )}
      {extra}
      <div className="fe-acoes">
        <button type="submit" className="fe-btn" disabled={!f.pronto}>
          {f.botao}
        </button>
        {recusado ? desistir("Deixar para depois", "sec") : desistir()}
        <button type="button" className="fe-btn liso" onClick={naJanela}>
          Prefiro digitar na janela
        </button>
      </div>
    </form>
  );
  if (!digitando || !foto) return formulario;
  return (
    <div className="nav-linha">
      <div className="nav-form-col">{formulario}</div>
      <div className="nav-foto-col">{foto}</div>
    </div>
  );
}
