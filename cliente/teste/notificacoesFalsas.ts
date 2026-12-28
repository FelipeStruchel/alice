/** O expo-notifications em memória: guarda o que o app marcou no sistema e deixa o teste tocar num aviso. */
type Conteudo = { title: string; body: string; data: Record<string, string>; categoryIdentifier: string };
type Marcada = { identifier: string; content: Conteudo; trigger: { date?: Date } | null };
type Resposta = { actionIdentifier: string; notification: { date: number; request: Marcada } };

export const sistema = {
  permitido: true,
  exato: true,
  marcadas: [] as Marcada[],
  naTela: [] as Marcada[],
  ultima: null as Resposta | null,
  ouvintes: new Set<(r: Resposta) => void>(),
  /** Ele toca num aviso que já apareceu (ou num botão dele). */
  tocar(m: Marcada, acao = "padrao") {
    const r = { actionIdentifier: acao, notification: { date: Date.now(), request: m } };
    this.ultima = r;
    for (const f of this.ouvintes) f(r);
  },
  limpar() {
    Object.assign(this, { permitido: true, exato: true, marcadas: [], naTela: [], ultima: null });
    this.ouvintes.clear();
  },
};

export const AndroidImportance = { HIGH: 4 };
export const SchedulableTriggerInputTypes = { DATE: "date" };
const permissao = (granted: boolean) => ({ granted, canAskAgain: true });
export const setNotificationHandler = () => {};
export const setNotificationChannelAsync = async () => null;
export const setNotificationCategoryAsync = async () => null;
export const getPermissionsAsync = async () => permissao(sistema.permitido);
export const requestPermissionsAsync = getPermissionsAsync;
export const getExactAlarmPermissionsAsync = async () => permissao(sistema.exato);
export const requestExactAlarmPermissionsAsync = getExactAlarmPermissionsAsync;
export const getAllScheduledNotificationsAsync = async () => [...sistema.marcadas];
export const cancelScheduledNotificationAsync = async (id: string) => {
  sistema.marcadas = sistema.marcadas.filter((m) => m.identifier !== id);
};
export const scheduleNotificationAsync = async (m: Marcada) => {
  (m.trigger?.date ? sistema.marcadas : sistema.naTela).push(m);
  return m.identifier;
};
export const getPresentedNotificationsAsync = async () => sistema.naTela.map((request) => ({ request }));
export const dismissNotificationAsync = async (id: string) => {
  sistema.naTela = sistema.naTela.filter((m) => m.identifier !== id);
};
export const getLastNotificationResponse = () => sistema.ultima;
export const clearLastNotificationResponse = () => {
  sistema.ultima = null;
};
export const addNotificationResponseReceivedListener = (f: (r: Resposta) => void) => {
  sistema.ouvintes.add(f);
  return { remove: () => sistema.ouvintes.delete(f) };
};
