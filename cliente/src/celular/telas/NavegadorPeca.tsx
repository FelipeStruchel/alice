/**
 * O Navegador como peça no celular (canvas "Alice: navegador no app", seção "Navegador em Conectores", celular):
 * ligar o navegador no PC e a versão nova que espera você. Desligar, desinstalar e trocar de versão ficam no PC.
 */
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { MB, novidadesOuMotivo, type PecaNavegador, versaoCurta } from "../../nucleo/navegadorPeca";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Desenho } from "../componentes/aprov";
import { Botao, T } from "../componentes/base";
import { Voltar } from "../componentes/icones";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { cor, fonte } from "../tema";

export function VoltarConectores({ voltar }: { voltar: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={voltar} style={estilos.voltar}>
      <Voltar tamanho={22} cor={cor.ultramar} espessura={2} />
      <T style={estilos.voltarTexto}>Conectores</T>
    </Pressable>
  );
}

export function BotaoTexto({ rotulo, onPress, perigo }: { rotulo: string; onPress: () => void; perigo?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={estilos.botaoTexto}>
      <T style={[estilos.botaoTextoT, perigo ? { color: cor.apagar } : null]}>{rotulo}</T>
    </Pressable>
  );
}

export function MarcaN() {
  return (
    <View style={estilos.marca}>
      <T style={estilos.marcaLetra}>N</T>
    </View>
  );
}

/** A peça, lida do PC pelo relay. */
export function usePecaCel() {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [peca, setPeca] = useState<PecaNavegador | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;
  useEffect(() => {
    if (!pcLigado) return;
    const ler = () => api.pecaNavegador().then(setPeca, (e) => setErro((e as Error).message));
    ler();
    const t = setInterval(ler, 4000);
    return () => clearInterval(t);
  }, [api, pcLigado]);
  return { api, estado, canal, peca, setPeca, erro, setErro };
}

/** Ligar o navegador, pelo celular: o PC baixa e liga; o andamento aparece na linha de Conectores. */
export function LigarNavegadorCel({ voltar }: { voltar: () => void }) {
  const { api, estado, canal, peca, erro, setErro } = usePecaCel();
  const [ocupado, setOcupado] = useState(false);
  const mb = MB(peca?.catalogo?.download_bytes ?? 0);
  async function ligar() {
    setOcupado(true);
    try {
      await api.agirNaPecaNavegador("ligar");
      voltar(); // a linha em Conectores mostra o andamento: "Baixando no PC, 38 de 60 MB"
    } catch (e) {
      setErro(`Não consegui ligar: ${(e as Error).message}`);
    } finally {
      setOcupado(false);
    }
  }
  return (
    <Tela>
      <ScrollView contentContainerStyle={estilos.rolagem}>
        <VoltarConectores voltar={voltar} />
        <View style={estilos.cabeca}>
          <MarcaN />
          <T accessibilityRole="header" style={estilos.titulo}>
            Ligar o navegador
          </T>
        </View>
        <T style={estilos.lide}>Para a Alice abrir sites e pesquisar por você. Nada para configurar.</T>
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        <View style={estilos.cartao}>
          <Item t="Faz sozinho" s="Abre sites, pesquisa e lê" primeiro />
          <Item t="Sempre pergunta antes" s="Enviar, comprar, postar, apagar e entrar com senha" />
          <Item t="Nunca" s="Bancos, corretoras e cofres de senha" />
        </View>
        <T style={estilos.nota}>
          {`O PC baixa ${mb} MB e usa o Chrome que já está lá, com um perfil só da Alice. Basta ele estar ligado.`}
        </T>
        {erro && <T style={[estilos.nota, { color: cor.apagar }]}>{erro}</T>}
        <View style={estilos.botoes}>
          <Botao
            rotulo="Ligar no PC"
            icone={<Desenho n="ligar" t={18} c={cor.branco} e={2} />}
            onPress={ligar}
            disabled={ocupado || !peca}
          />
          <BotaoTexto rotulo="Agora não" onPress={voltar} />
        </View>
      </ScrollView>
    </Tela>
  );
}

function Item({ t, s, primeiro }: { t: string; s: string; primeiro?: boolean }) {
  return (
    <View style={[estilos.item, primeiro ? null : estilos.itemBorda]}>
      <T style={estilos.itemT}>{t}</T>
      <T style={estilos.itemS}>{s}</T>
    </View>
  );
}

/**
 * A versão nova que espera você, no celular: o que muda, com Atualizar e Ficar, como no PC (o quadro do celular
 * aponta para a tela do PC; esta é a mesma tela no jeito do celular).
 */
export function AtualizacaoNavegadorCel({ voltar }: { voltar: () => void }) {
  const { api, estado, canal, peca, erro, setErro } = usePecaCel();
  const [ocupado, setOcupado] = useState(false);
  const a = peca?.atualizacao ?? null;
  async function fazer(acao: "atualizar" | "ficar") {
    setOcupado(true);
    try {
      await api.agirNaPecaNavegador(acao);
      voltar();
    } catch (e) {
      setErro(`Não consegui: ${(e as Error).message}`);
    } finally {
      setOcupado(false);
    }
  }
  const atual = peca?.versao ?? "";
  return (
    <Tela>
      <ScrollView contentContainerStyle={estilos.rolagem}>
        <VoltarConectores voltar={voltar} />
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {a && (
          <>
            <T accessibilityRole="header" style={estilos.titulo}>
              {`Navegador ${versaoCurta(a.para)} muda o que ela pode fazer`}
            </T>
            <T style={estilos.lide}>Tudo o que você já liberou continua igual. Só isto muda:</T>
            <View style={estilos.cartao}>
              {novidadesOuMotivo(a).map((n, i) => (
                <View key={n.titulo} style={[estilos.muda, i ? estilos.itemBorda : null]}>
                  <View style={[estilos.sinal, n.tipo === "correcao" ? estilos.sinalCorrecao : null]}>
                    <T style={[estilos.sinalT, n.tipo === "correcao" ? { color: cor.nevoa } : null]}>
                      {n.tipo === "correcao" ? "·" : "+"}
                    </T>
                  </View>
                  <View style={{ flex: 1 }}>
                    <T style={estilos.itemT}>{n.titulo}</T>
                    {(n.texto || n.tipo === "correcao") && (
                      <T style={estilos.itemS}>{n.texto || "Correção, sem nada novo."}</T>
                    )}
                  </View>
                </View>
              ))}
            </View>
            {erro && <T style={[estilos.nota, { color: cor.apagar }]}>{erro}</T>}
            <View style={estilos.botoes}>
              <Botao rotulo="Atualizar" onPress={() => fazer("atualizar")} disabled={ocupado} />
              <Botao rotulo={`Ficar na ${atual}`} tipo="secundario" onPress={() => fazer("ficar")} disabled={ocupado} />
            </View>
            <T style={estilos.nota}>{`Dá para voltar para a ${atual} depois, no PC.`}</T>
          </>
        )}
      </ScrollView>
    </Tela>
  );
}

export const estilos = StyleSheet.create({
  rolagem: { paddingTop: 4, paddingHorizontal: 20, paddingBottom: 24, gap: 12, flexGrow: 1 },
  voltar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 44,
    marginLeft: -8,
    alignSelf: "flex-start",
  },
  voltarTexto: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansMedia },
  cabeca: { flexDirection: "row", alignItems: "center", gap: 12 },
  marca: {
    width: 44,
    height: 44,
    borderRadius: 11,
    backgroundColor: "#E6E7FB",
    alignItems: "center",
    justifyContent: "center",
  },
  marcaLetra: { fontFamily: fonte.serif, fontSize: 22, lineHeight: 26, color: "#2A2EB0" },
  titulo: { fontFamily: fonte.serif, fontSize: 30, lineHeight: 35, letterSpacing: -0.3, flexShrink: 1 },
  lide: { fontSize: 15, lineHeight: 22, color: cor.apoio },
  cartao: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingTop: 4,
    paddingBottom: 8,
    paddingHorizontal: 16,
  },
  item: { paddingVertical: 8 },
  itemBorda: { borderTopWidth: 1, borderTopColor: cor.linhaSuave },
  itemT: { fontSize: 15, fontFamily: fonte.sansForte },
  itemS: { fontSize: 13, lineHeight: 18, color: cor.nevoa },
  nota: { fontSize: 13, lineHeight: 20, color: cor.nevoa },
  botoes: { marginTop: "auto", gap: 6 },
  botaoTexto: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
  botaoTextoT: { color: cor.ultramar, fontSize: 15, fontFamily: fonte.sansForte },
  muda: { flexDirection: "row", gap: 12, paddingVertical: 12, alignItems: "flex-start" },
  sinal: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: "#E6E7FB",
    alignItems: "center",
    justifyContent: "center",
  },
  sinalCorrecao: { backgroundColor: cor.linhaSuave },
  sinalT: { fontFamily: fonte.sansForte, color: "#2A2EB0", fontSize: 15 },
});
