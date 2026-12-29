/**
 * "Falta o Chrome" no celular (canvas "Alice: navegador no app", seção t7): o PC instala o Chrome normal pelo
 * instalador oficial do Google (no Mac e no Linux termina no PC, que pede a senha), ou usa o Edge que já está lá.
 */
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { type AcaoPecaNavegador, MB } from "../../nucleo/navegadorPeca";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Desenho } from "../componentes/aprov";
import { Botao, T } from "../componentes/base";
import { Tela } from "../componentes/Tela";
import { cor, fonte, tom } from "../tema";
import { BotaoTexto, estilos as base, usePecaCel, VoltarConectores } from "./NavegadorPeca";

const NOME = { windows: "Windows", mac: "Mac", linux: "Linux" } as const;

export function FaltaChromeCel({ voltar }: { voltar: () => void }) {
  const { api, estado, canal, peca, setPeca, erro, setErro } = usePecaCel();
  const [ocupado, setOcupado] = useState(false);
  const inst = peca?.instalar_chrome ?? null;
  const ic = inst?.instalando ?? null;
  const sistema = inst?.sistema ?? "windows";
  const tamanho = inst?.tamanho_bytes ? ` (cerca de ${MB(inst.tamanho_bytes)} MB)` : "";

  async function fazer(acao: AcaoPecaNavegador) {
    setOcupado(true);
    try {
      setPeca(await api.agirNaPecaNavegador(acao));
      setErro(null);
    } catch (e) {
      setErro(`Não consegui: ${(e as Error).message}`);
    } finally {
      setOcupado(false);
    }
  }

  const andando = ic && ic.fase !== "erro";
  const falhou = ic?.fase === "erro";
  return (
    <Tela>
      <ScrollView contentContainerStyle={base.rolagem}>
        <VoltarConectores voltar={voltar} />
        <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
        {peca && andando && (
          <>
            <T accessibilityRole="header" style={estilos.titulo}>
              Instalando o Chrome no PC
            </T>
            <T style={base.lide}>Pode fechar o app: o andamento fica na linha do Navegador em Conectores.</T>
            <View style={base.cartao}>
              <Passo
                t={ic.fase === "baixando" ? "Baixando do Google" : "Baixado do Google"}
                qual={ic.fase === "baixando" ? "agora" : "feito"}
                barra={ic.fase === "baixando" ? [ic.baixado, ic.total] : undefined}
                primeiro
              />
              <Passo
                t={
                  ic.fase === "conferindo" || ic.fase === "baixando"
                    ? "Conferindo a assinatura"
                    : "Assinatura conferida"
                }
                qual={ic.fase === "conferindo" ? "agora" : ic.fase === "baixando" ? "espera" : "feito"}
              />
              <Passo
                t={ic.fase === "senha" ? "Falta a sua senha no PC" : "Instalando o Chrome"}
                qual={
                  ic.fase === "senha"
                    ? "seu"
                    : ic.fase === "instalando"
                      ? "agora"
                      : ic.fase === "abrindo"
                        ? "feito"
                        : "espera"
                }
              />
              <Passo t="Testando uma página" qual={ic.fase === "abrindo" ? "agora" : "espera"} />
            </View>
            {erro && <T style={[base.nota, { color: cor.apagar }]}>{erro}</T>}
            {(ic.fase === "baixando" || ic.fase === "conferindo" || ic.fase === "senha") && (
              <View style={base.botoes}>
                <BotaoTexto rotulo="Cancelar" perigo onPress={() => fazer("cancelar_chrome")} />
              </View>
            )}
          </>
        )}
        {peca && !andando && (
          <>
            <T accessibilityRole="header" style={estilos.titulo}>
              {falhou ? "Não consegui instalar o Chrome" : "O navegador precisa de um Chrome no PC"}
            </T>
            {falhou ? (
              <View style={estilos.falhou} accessibilityRole="alert">
                <Desenho n="alert" t={20} c="#7A1A14" e={2} />
                <T style={estilos.falhouT}>
                  <T style={estilos.falhouForte}>
                    {ic?.motivo === "rede"
                      ? `A conexão do PC caiu em ${MB(ic.baixado)} de ${MB(ic.total)} MB.`
                      : (ic?.erro ?? "")}
                  </T>{" "}
                  O que já tinha baixado foi apagado.
                </T>
              </View>
            ) : (
              <T style={base.lide}>Não achei o Chrome no PC. A Alice pode instalar para você.</T>
            )}
            {falhou ? (
              <Botao
                rotulo="Tentar de novo"
                icone={<Desenho n="refresh" t={18} c={cor.branco} e={2} />}
                onPress={() => fazer("instalar_chrome")}
                disabled={ocupado}
              />
            ) : (
              <View style={estilos.destaque}>
                <T style={estilos.destaqueT}>Instalar o Chrome</T>
                <T style={estilos.destaqueS}>
                  {sistema === "windows"
                    ? `O PC baixa o instalador oficial do Google${tamanho} e instala o Chrome normal, com um perfil só da Alice. No Windows nada precisa ser clicado lá, basta o PC estar ligado.`
                    : `O PC baixa o instalador oficial do Google${tamanho} e instala o Chrome normal, com um perfil só da Alice.`}
                </T>
                {sistema !== "windows" && (
                  <View style={estilos.termina} accessibilityRole="text">
                    <Desenho n="pc" t={20} c={tom.marrom} e={1.8} />
                    <T style={estilos.terminaT}>
                      <T style={estilos.terminaForte}>Termina no PC.</T>
                      {` O ${NOME[sistema]} pede a senha do computador para instalar, e isso só dá para digitar lá.`}
                    </T>
                  </View>
                )}
                <Botao
                  rotulo={sistema === "windows" ? "Instalar no PC" : "Baixar agora, terminar no PC"}
                  icone={<Desenho n="baixar" t={18} c={cor.branco} e={2} />}
                  onPress={() => fazer("instalar_chrome")}
                  disabled={ocupado}
                />
              </View>
            )}
            {peca.chrome.edge && (
              <View style={estilos.outras}>
                <T style={estilos.outrasT}>Ou, se preferir</T>
                <View style={estilos.outraLinha}>
                  <View>
                    <T style={base.itemT}>Usar o Edge que já está no PC</T>
                    <T style={base.itemS}>Funciona do mesmo jeito, com um perfil só da Alice.</T>
                  </View>
                  <Botao
                    rotulo="Usar o Edge"
                    tipo="secundario"
                    onPress={() => fazer("usar_edge")}
                    disabled={ocupado}
                    style={{ minHeight: 40 }}
                  />
                </View>
              </View>
            )}
            {erro && <T style={[base.nota, { color: cor.apagar }]}>{erro}</T>}
            <T style={base.nota}>Prefere instalar você mesmo? Instale no PC; a Alice percebe sozinha e liga.</T>
          </>
        )}
      </ScrollView>
    </Tela>
  );
}

function Passo({
  t,
  qual,
  barra,
  primeiro,
}: {
  t: string;
  qual: "feito" | "agora" | "espera" | "seu";
  barra?: [number, number];
  primeiro?: boolean;
}) {
  const pct = barra?.[1] ? Math.min(100, Math.round((barra[0] / barra[1]) * 100)) : 0;
  return (
    <View style={[estilos.passo, primeiro ? null : base.itemBorda]}>
      <View
        style={[
          estilos.marca,
          qual === "feito" && estilos.marcaFeita,
          qual === "agora" && estilos.marcaAgora,
          qual === "espera" && estilos.marcaEspera,
          qual === "seu" && estilos.marcaSua,
        ]}
        accessibilityLabel={qual === "agora" ? "em andamento" : undefined}
      >
        {qual === "feito" && <Desenho n="check" t={14} c="#1E7B4B" e={2.4} />}
        {qual === "seu" && <Desenho n="finger" t={13} c={tom.ambar} e={2.2} />}
      </View>
      <View style={{ flex: 1 }}>
        <T
          style={[
            estilos.passoT,
            qual === "espera" ? { color: "#8A8DAA", fontFamily: fonte.sansMedia } : null,
            qual === "seu" ? { color: tom.ambar } : null,
          ]}
        >
          {t}
        </T>
        {barra && (
          <>
            <T style={base.itemS}>{`${MB(barra[0])} de ${MB(barra[1])} MB`}</T>
            <View
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: 100, now: pct }}
              style={estilos.trilho}
            >
              <View style={[estilos.barra, { width: `${pct}%` }]} />
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  titulo: { fontFamily: fonte.serif, fontSize: 26, lineHeight: 31, letterSpacing: -0.3 },
  destaque: {
    backgroundColor: cor.branco,
    borderWidth: 2,
    borderColor: tom.tracejado,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
  },
  destaqueT: { fontSize: 16, fontFamily: fonte.sansForte },
  destaqueS: { fontSize: 14, lineHeight: 21, color: cor.apoio },
  termina: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
    backgroundColor: tom.creme,
    borderWidth: 1,
    borderColor: tom.pontoProposta,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  terminaT: { flex: 1, fontSize: 15, lineHeight: 22, color: tom.marrom },
  terminaForte: { fontFamily: fonte.sansForte, color: tom.marrom },
  outras: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 14,
    paddingTop: 10,
    paddingBottom: 6,
    paddingHorizontal: 16,
  },
  outrasT: { fontSize: 14, fontFamily: fonte.sansForte, color: cor.apoio },
  outraLinha: { paddingVertical: 10, borderTopWidth: 1, borderTopColor: cor.linhaSuave, gap: 8, marginTop: 4 },
  falhou: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
    backgroundColor: "#FCE8E6",
    borderWidth: 1,
    borderColor: "#F0A39C",
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  falhouT: { flex: 1, fontSize: 15, lineHeight: 22, color: "#7A1A14" },
  falhouForte: { fontFamily: fonte.sansForte, color: "#7A1A14" },
  passo: { flexDirection: "row", gap: 14, alignItems: "flex-start", paddingVertical: 10 },
  passoT: { fontSize: 15, fontFamily: fonte.sansForte },
  marca: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  marcaFeita: { backgroundColor: tom.verdeClaro },
  marcaAgora: { borderWidth: 3, borderColor: "#E6E7FB", borderTopColor: cor.ultramar },
  marcaEspera: { borderWidth: 2, borderColor: cor.linha },
  marcaSua: { backgroundColor: tom.creme },
  trilho: { marginTop: 8, height: 6, borderRadius: 3, backgroundColor: "#E6E7FB", overflow: "hidden" },
  barra: { height: 6, backgroundColor: cor.ultramar },
});
