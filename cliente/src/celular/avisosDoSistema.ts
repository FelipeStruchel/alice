/**
 * O aviso no próprio celular (quadro 26): marcado com antecedência no sistema, toca na hora com o PC desligado e com
 * a Alice fechada. Nada passa por servidor de push.
 *
 * Os botões abrem a Alice para agir. Com o app fechado, o sistema não entrega um toque que não o abre
 * (expo-notifications, `opensAppToForeground`), e um Feito que se perde é pior que uma tela que abre.
 */
import * as Avisos from "expo-notifications";
import { Linking, Platform } from "react-native";
import type { AvisoMarcado, OpcaoAdiar, VencimentoMarcado } from "../nucleo";

const CANAL = "lembretes";
const CATEGORIA = "lembrete";
const RELATORIO = "relatorio";
const PREFIXO = "lembrete|";
const PREFIXO_DO_COFRE = "cofre|";

export type Toque = {
  acao: "abrir" | "feito" | OpcaoAdiar;
  lembrete: string;
  ocorrencia: string;
  /** o aviso, para tirar da tela */
  aviso: string;
};
export type ToqueNoRelatorio = { relatorio: string };
export type ToqueNoCofre = { cofre: string };
/** o PC inteiro foi ligado, ou um pedido espera o sim */
export type ToqueNoMexer = { mexer: "inteiro" | "pedido" };

let pronto: Promise<void> | null = null;
/** Uma vez por abertura do app: o canal do Android, os botões e mostrar o aviso mesmo com a Alice aberta. */
export function prepararAvisos(): Promise<void> {
  pronto ??= (async () => {
    Avisos.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS === "android")
      await Avisos.setNotificationChannelAsync(CANAL, {
        name: "Lembretes",
        importance: Avisos.AndroidImportance.HIGH,
      });
    await Avisos.setNotificationCategoryAsync(CATEGORIA, [
      { identifier: "feito", buttonTitle: "Feito" },
      { identifier: "1h", buttonTitle: "Daqui a 1 hora" },
      { identifier: "amanha", buttonTitle: "Amanhã" },
    ]);
    await Avisos.setNotificationCategoryAsync(RELATORIO, [{ identifier: "abrir", buttonTitle: "Ver relatório" }]);
  })();
  return pronto;
}

export type Permissao = {
  /** o sistema deixa a Alice avisar */
  avisar: boolean;
  /** dá para pedir de novo dentro do app; senão, só nos ajustes do aparelho */
  pedir: boolean;
  /** Android que pede "alarmes" à parte: sem isso, o aviso atrasa alguns minutos */
  naHora: boolean;
};

export async function lerPermissao(): Promise<Permissao> {
  const p = await Avisos.getPermissionsAsync();
  const exato = Platform.OS === "android" ? await Avisos.getExactAlarmPermissionsAsync() : null;
  // Se o app nem pode pedir (o Expo Go decide isso por nós), a faixa não teria o que oferecer.
  return { avisar: p.granted, pedir: p.canAskAgain, naHora: !exato || exato.granted || !exato.canAskAgain };
}

export async function pedirPermissao(): Promise<Permissao> {
  await prepararAvisos(); // no Android 13+, o pedido só aparece depois que existe um canal
  await Avisos.requestPermissionsAsync();
  return lerPermissao();
}

export const abrirAjustesDoAparelho = () => Linking.openSettings();
export const pedirHoraExata = () => Avisos.requestExactAlarmPermissionsAsync();

/** Deixa marcados exatamente estes avisos, e tira da tela os de lembretes que já não esperam por ele.
 * `esperando`: "lembrete|ocorrência" de cada um da lista. */
export async function marcarAvisos(avisos: AvisoMarcado[], esperando: ReadonlySet<string>): Promise<void> {
  await prepararAvisos();
  const querem = new Map(avisos.map((a) => [a.id, a]));
  for (const n of await Avisos.getAllScheduledNotificationsAsync()) {
    if (!n.identifier.startsWith(PREFIXO)) continue;
    if (querem.delete(n.identifier)) continue;
    // A hora dele acabou de chegar e o sistema ainda não tocou: só sai se o lembrete já foi resolvido.
    const [, , hora] = n.identifier.split("|");
    const d = n.content.data as Partial<Toque>;
    if (Number(hora) <= Date.now() && esperando.has(`${d.lembrete}|${d.ocorrencia}`)) continue;
    await Avisos.cancelScheduledNotificationAsync(n.identifier);
  }
  for (const a of querem.values())
    await Avisos.scheduleNotificationAsync({
      identifier: a.id,
      content: {
        title: a.titulo,
        body: a.texto,
        categoryIdentifier: CATEGORIA,
        data: { lembrete: a.lembrete, ocorrencia: a.ocorrencia },
        sound: "default",
      },
      trigger: {
        type: Avisos.SchedulableTriggerInputTypes.DATE,
        date: new Date(a.em),
        ...(Platform.OS === "android" ? { channelId: CANAL } : {}),
      },
    });
  for (const n of await Avisos.getPresentedNotificationsAsync()) {
    const d = n.request.content.data as Partial<Toque>;
    if (n.request.identifier.startsWith(PREFIXO) && !esperando.has(`${d.lembrete}|${d.ocorrencia}`))
      await Avisos.dismissNotificationAsync(n.request.identifier);
  }
}

/** O que vence no cofre, no mesmo canal dos lembretes. */
export async function marcarAvisosDoCofre(vencem: VencimentoMarcado[]): Promise<void> {
  const querem = new Map(vencem.map((v) => [v.id, v]));
  for (const n of await Avisos.getAllScheduledNotificationsAsync())
    if (n.identifier.startsWith(PREFIXO_DO_COFRE) && !querem.delete(n.identifier))
      await Avisos.cancelScheduledNotificationAsync(n.identifier);
  if (querem.size) await prepararAvisos();
  for (const v of querem.values())
    await Avisos.scheduleNotificationAsync({
      identifier: v.id,
      content: { title: v.titulo, body: v.texto, data: { cofre: v.item }, sound: "default" },
      trigger: {
        type: Avisos.SchedulableTriggerInputTypes.DATE,
        date: new Date(v.em),
        ...(Platform.OS === "android" ? { channelId: CANAL } : {}),
      },
    });
}

/** Desligou os avisos aqui, ou despareou: nada mais toca neste celular. */
export async function desmarcarAvisos(): Promise<void> {
  await marcarAvisos([], new Set());
  await marcarAvisosDoCofre([]);
}

export const tirarDaTela = (aviso: string) => Avisos.dismissNotificationAsync(aviso);

/** Uma tarefa agendada terminou enquanto a Alice está aberta aqui. */
export async function avisarRelatorio(titulo: string, texto: string, relatorio: string): Promise<void> {
  await prepararAvisos();
  await Avisos.scheduleNotificationAsync({
    content: { title: titulo, body: texto, categoryIdentifier: RELATORIO, data: { relatorio }, sound: "default" },
    trigger: Platform.OS === "android" ? { channelId: CANAL } : null,
  });
}

/** Ligaram o PC inteiro, ou ela quer mexer em arquivos e espera o sim, com a Alice ainda aberta no celular. */
export async function avisarDoMexer(titulo: string, texto: string, mexer: ToqueNoMexer["mexer"]): Promise<void> {
  await prepararAvisos();
  await Avisos.scheduleNotificationAsync({
    content: { title: titulo, body: texto, data: { mexer }, sound: "default" },
    trigger: Platform.OS === "android" ? { channelId: CANAL } : null,
  });
}

/** Cada toque num aviso, inclusive o que abriu o app. */
export function aoTocarNoAviso(f: (t: Toque | ToqueNoRelatorio | ToqueNoCofre | ToqueNoMexer) => void): () => void {
  let ultimo = "";
  const tratar = (r: Avisos.NotificationResponse | null) => {
    if (!r) return;
    const aviso = r.notification.request.identifier;
    // O toque que abriu o app chega pelos dois caminhos: vale uma vez.
    const marca = `${aviso}|${r.actionIdentifier}|${r.notification.date}`;
    if (marca === ultimo) return;
    ultimo = marca;
    Avisos.clearLastNotificationResponse();
    const d = r.notification.request.content.data as Partial<Toque & ToqueNoRelatorio & ToqueNoCofre & ToqueNoMexer>;
    if (d.relatorio) f({ relatorio: d.relatorio });
    else if (d.cofre) f({ cofre: d.cofre });
    else if (d.mexer) f({ mexer: d.mexer });
    else if (d.lembrete && d.ocorrencia) {
      const acao = (["feito", "1h", "amanha"] as const).find((a) => a === r.actionIdentifier) ?? "abrir";
      f({ acao, lembrete: d.lembrete, ocorrencia: d.ocorrencia, aviso });
    }
  };
  const s = Avisos.addNotificationResponseReceivedListener(tratar);
  tratar(Avisos.getLastNotificationResponse());
  return () => s.remove();
}
