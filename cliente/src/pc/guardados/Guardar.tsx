/** As janelas do cofre: guardar nos quatro tipos, editar, trocar a senha ou a chave e mudar a validade. */
import { useState } from "react";
import { useSegredoNovo, useTroca } from "../../comum/guardados";
import {
  type ApiAlice,
  enderecoDeSite,
  type ItemAberto,
  type ItemCofre,
  type PastaCofre,
  TIPOS_ITEM,
  type TipoItem,
  tituloDeTrocar,
  type Vence,
} from "../../nucleo";
import { Ic } from "../pecas";
import { Campos, CampoTexto, EscolhaPasta, Janela, QuandoVence } from "./pecas";

const TIPOS = Object.keys(TIPOS_ITEM) as TipoItem[];

export function GuardarSegredo({
  api,
  pastas,
  comeca = "login",
  pasta = null,
  item,
  texto = "",
  aoGuardar,
  aoFechar,
}: {
  api: ApiAlice;
  pastas: PastaCofre[];
  comeca?: TipoItem;
  pasta?: string | null;
  /** com um item, é a janela de editar: sem abas e sem a senha */
  item?: ItemCofre;
  /** o texto da nota segura, que ele acabou de confirmar que pode ver */
  texto?: string;
  aoGuardar: (i: ItemAberto) => void;
  aoFechar: () => void;
}) {
  const f = useSegredoNovo({ api, comeca, pasta, item, texto, aoGuardar });
  const { tipo } = f;
  return (
    <Janela
      titulo={item ? `Editar ${item.nome}` : "Guardar um segredo"}
      sim={item ? "Salvar" : "Guardar no cofre"}
      ocupado={f.ocupado}
      aoEnviar={f.guardar}
      aoFechar={aoFechar}
    >
      {!item && (
        <div className="gd-abas" role="tablist" aria-label="Tipo de segredo">
          {TIPOS.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={t === tipo} onClick={() => f.mudarTipo(t)}>
              <Ic n={TIPOS_ITEM[t].icone} t={16} e="2" />
              {TIPOS_ITEM[t].aba}
            </button>
          ))}
        </div>
      )}
      <CampoTexto rotulo="Nome" valor={f.nome} aoMudar={f.setNome} erro={f.erroEm("nome")} foco />
      {tipo === "login" && (
        <>
          <CampoTexto
            rotulo="Site"
            valor={f.site}
            aoMudar={f.setSite}
            modo="url"
            erro={f.erroEm("site")}
            ajuda={enderecoDeSite(f.site) ? "A Alice só preenche neste endereço" : undefined}
            bom
          />
          <CampoTexto rotulo="Usuário" valor={f.usuario} aoMudar={f.setUsuario} />
        </>
      )}
      {tipo === "chave" && <CampoTexto rotulo="Para que serve" valor={f.serve} aoMudar={f.setServe} />}
      {!item && (tipo === "login" || tipo === "chave") && (
        <CampoTexto
          rotulo={tipo === "login" ? "Senha" : "Chave"}
          tipo="password"
          valor={f.valor}
          aoMudar={f.setValor}
          erro={f.erroEm("valor")}
          ajuda={
            tipo === "login"
              ? "Fica cifrada neste computador e não volta a aparecer, nem para você."
              : "Cole aqui. Ela não volta a aparecer, nem para você."
          }
        />
      )}
      {tipo === "dado" && (
        <>
          <Campos campos={f.campos} aoMudar={f.setCampos} secreto erro={f.falta} />
          <p className="fe-nota">
            Você pode ver e copiar depois. A Alice usa com o seu sim, mas não lê. Se não é segredo, guarde em{" "}
            <a className="fe-link" href="#/dados">
              Dados e notas
            </a>
            , que ela lê.
          </p>
        </>
      )}
      {tipo === "nota" && (
        <>
          <CampoTexto rotulo="Nota" valor={f.valor} aoMudar={f.setValor} linhas={5} erro={f.erroEm("valor")} />
          <p className="fe-nota">
            Esta você consegue abrir de novo. A Alice sabe o nome da nota, mas não lê o que está nela.
          </p>
        </>
      )}
      <EscolhaPasta pastas={pastas} valor={f.pastaId} aoMudar={f.setPastaId} />
      <QuandoVence valor={f.vence} aoMudar={f.setVence} />
      {f.erroEm("geral") && (
        <span className="gd-ajuda ruim" role="alert">
          <Ic n="alert" t={16} e="2" />
          {f.erroEm("geral")}
        </span>
      )}
    </Janela>
  );
}

/** "Trocar a chave do clima": quem já usava a antiga passa a usar a nova, e a antiga só sai quando a nova funcionar. */
export function TrocarSegredo({
  api,
  item,
  aoTrocar,
  aoFechar,
}: {
  api: ApiAlice;
  item: Pick<ItemCofre, "id" | "nome" | "tipo" | "ciclo">;
  aoTrocar: (i: ItemAberto) => void;
  aoFechar: () => void;
}) {
  const f = useTroca({ api, item, aoTrocar });
  return (
    <Janela
      titulo={tituloDeTrocar(item)}
      larga={600}
      sim={f.recusada ? "Tentar de novo" : "Trocar"}
      ocupado={f.ocupado}
      aoEnviar={() => f.trocar()}
      aoFechar={aoFechar}
      extra={
        f.recusada && (
          <button type="button" className="fe-btn sec" disabled={f.ocupado} onClick={() => f.trocar(true)}>
            Guardar mesmo assim
          </button>
        )
      }
    >
      <CampoTexto
        rotulo={f.rotulo}
        tipo="password"
        valor={f.valor}
        aoMudar={f.setValor}
        erro={f.erro}
        ajuda={f.ajuda}
        foco
      />
      <QuandoVence valor={f.vence} aoMudar={f.setVence} />
    </Janela>
  );
}

export function MudarValidade({
  api,
  item,
  aoMudar,
  aoFechar,
}: {
  api: ApiAlice;
  item: ItemCofre;
  aoMudar: (i: ItemAberto) => void;
  aoFechar: () => void;
}) {
  const [vence, setVence] = useState<Vence>({ vence_em: item.vence_em, ciclo: item.ciclo });
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  return (
    <Janela
      titulo={`Validade de ${item.nome}`}
      sim="Salvar"
      ocupado={ocupado}
      aoFechar={aoFechar}
      aoEnviar={async () => {
        setOcupado(true);
        try {
          aoMudar(await api.editarNoCofre(item.id, vence));
        } catch (e) {
          setErro((e as Error).message);
          setOcupado(false);
        }
      }}
    >
      <QuandoVence valor={vence} aoMudar={setVence} />
      {erro && (
        <span className="gd-ajuda ruim" role="alert">
          <Ic n="alert" t={16} e="2" />
          {erro}
        </span>
      )}
    </Janela>
  );
}
