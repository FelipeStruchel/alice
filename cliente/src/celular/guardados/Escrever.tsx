/** As telas de escrever do cofre no celular: guardar nos quatro tipos, editar, trocar e mudar a validade. */
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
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
import { Btn } from "../componentes/aprov";
import { T } from "../componentes/base";
import { Alerta } from "../componentes/lembretes";
import { f as ef } from "../ferramentas/pecas";
import { cor, fonte } from "../tema";
import { Campos, CampoTexto, EscolhaPasta, QuandoVence, TelaDeEscrever } from "./pecas";

const TIPOS = Object.keys(TIPOS_ITEM) as TipoItem[];
export const CIFRADA = "Vai cifrada direto para o seu PC. Não fica no celular.";

export function usePastas(api: ApiAlice): PastaCofre[] {
  const [pastas, setPastas] = useState<PastaCofre[]>([]);
  useEffect(() => {
    api.cofre().then(
      (c) => setPastas(c.pastas),
      () => {},
    );
  }, [api]);
  return pastas;
}

export function GuardarSegredo({
  api,
  comeca,
  pasta,
  item,
  texto,
  aoGuardar,
  aoFechar,
}: {
  api: ApiAlice;
  comeca?: TipoItem;
  pasta?: string | null;
  /** com um item, é a tela de editar: sem as abas e sem a senha */
  item?: ItemCofre;
  /** o texto da nota segura, que ele acabou de confirmar que pode ver */
  texto?: string;
  aoGuardar: (i: ItemAberto) => void;
  aoFechar: () => void;
}) {
  const f = useSegredoNovo({ api, comeca, pasta, item, texto, aoGuardar });
  const pastas = usePastas(api);
  const { tipo } = f;
  const geral = f.erroEm("geral");
  return (
    <TelaDeEscrever
      titulo={item ? `Editar ${item.nome}` : "Guardar um segredo"}
      sim={item ? "Salvar" : "Guardar no cofre"}
      ocupado={f.ocupado}
      aoEnviar={f.guardar}
      aoFechar={aoFechar}
      extra={geral && <Alerta texto={geral} />}
    >
      {!item && (
        <View accessibilityRole="tablist" accessibilityLabel="Tipo de segredo" style={s.abas}>
          {TIPOS.map((t) => (
            <Pressable
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: t === tipo }}
              onPress={() => f.mudarTipo(t)}
              style={[s.aba, t === tipo && s.abaAtiva]}
            >
              <T style={[s.abaTexto, t === tipo && { color: cor.tinta }]}>{TIPOS_ITEM[t].aba}</T>
            </Pressable>
          ))}
        </View>
      )}
      <CampoTexto rotulo="Nome" valor={f.nome} aoMudar={f.setNome} erro={f.erroEm("nome")} />
      {tipo === "login" && (
        <>
          <CampoTexto
            rotulo="Site"
            valor={f.site}
            aoMudar={f.setSite}
            teclado="url"
            erro={f.erroEm("site")}
            ajuda={item && enderecoDeSite(f.site) ? "A Alice só preenche neste endereço." : undefined}
          />
          <CampoTexto rotulo="Usuário" valor={f.usuario} aoMudar={f.setUsuario} teclado="email-address" />
        </>
      )}
      {tipo === "chave" && <CampoTexto rotulo="Para que serve" valor={f.serve} aoMudar={f.setServe} />}
      {!item && (tipo === "login" || tipo === "chave") && (
        <CampoTexto
          rotulo={tipo === "login" ? "Senha" : "Chave"}
          secreto
          valor={f.valor}
          aoMudar={f.setValor}
          erro={f.erroEm("valor")}
          ajuda={CIFRADA}
        />
      )}
      {tipo === "dado" && (
        <>
          <Campos campos={f.campos} aoMudar={f.setCampos} secreto erro={f.falta} />
          <T style={ef.pequeno}>
            Você pode ver e copiar depois. A Alice usa com o seu sim, mas não lê. Vai cifrado direto para o seu PC.
          </T>
        </>
      )}
      {tipo === "nota" && (
        <CampoTexto
          rotulo="Nota"
          valor={f.valor}
          aoMudar={f.setValor}
          linhas={5}
          erro={f.erroEm("valor")}
          ajuda="Esta você consegue abrir de novo. A Alice sabe o nome da nota, mas não lê. Vai cifrada direto para o seu PC."
        />
      )}
      <EscolhaPasta pastas={pastas} valor={f.pastaId} aoMudar={f.setPastaId} />
      <QuandoVence valor={f.vence} aoMudar={f.setVence} />
    </TelaDeEscrever>
  );
}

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
    <TelaDeEscrever
      titulo={item.tipo === "login" ? "Trocar a senha" : "Trocar a chave"}
      sim={f.recusada ? "Tentar de novo" : "Trocar"}
      ocupado={f.ocupado}
      aoEnviar={() => f.trocar()}
      aoFechar={aoFechar}
      extra={
        f.recusada && (
          <Btn rotulo="Guardar mesmo assim" tipo="secundario" disabled={f.ocupado} onPress={() => f.trocar(true)} />
        )
      }
    >
      <T accessibilityRole="header" style={ef.vazioTitulo}>
        {tituloDeTrocar(item)}
      </T>
      <CampoTexto
        rotulo={f.rotulo}
        secreto
        valor={f.valor}
        aoMudar={f.setValor}
        erro={f.erro}
        ajuda={`${f.ajuda} ${CIFRADA}`}
        foco
      />
      <QuandoVence valor={f.vence} aoMudar={f.setVence} />
    </TelaDeEscrever>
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
    <TelaDeEscrever
      titulo="Validade"
      sim="Salvar"
      ocupado={ocupado}
      aoFechar={aoFechar}
      extra={erro && <Alerta texto={erro} />}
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
      <T accessibilityRole="header" style={ef.vazioTitulo}>
        {item.nome}
      </T>
      <QuandoVence valor={vence} aoMudar={setVence} />
    </TelaDeEscrever>
  );
}

const s = StyleSheet.create({
  abas: { flexDirection: "row", gap: 4, backgroundColor: "#E6E7F2", borderRadius: 11, padding: 4 },
  aba: { flex: 1, minHeight: 44, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  abaAtiva: {
    backgroundColor: cor.branco,
    shadowColor: cor.tinta,
    shadowOpacity: 0.16,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  abaTexto: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.nevoa },
});
