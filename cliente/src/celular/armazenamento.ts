import * as SecureStore from "expo-secure-store";
import type { AcaoNaFila, ListaLembretes } from "../nucleo";
import type { AparelhoGuardado } from "../nucleo/relay/canal";

/** As chaves deste aparelho ficam no cofre do sistema (Keychain no iPhone, Keystore no Android). */
const CHAVE = "alice.aparelho.v1";
const AJUSTES = "alice.ajustes.v1";

export async function lerAparelhoGuardado(): Promise<AparelhoGuardado | null> {
  const t = await SecureStore.getItemAsync(CHAVE);
  return t ? (JSON.parse(t) as AparelhoGuardado) : null;
}

export async function guardarAparelhoNoSistema(a: AparelhoGuardado): Promise<void> {
  await SecureStore.setItemAsync(CHAVE, JSON.stringify(a), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function esquecerAparelho(): Promise<void> {
  await SecureStore.deleteItemAsync(CHAVE);
}

export type Ajustes = {
  digital: boolean;
  /** os lembretes avisam neste celular; ausente: ele ainda não escolheu */
  lembretes?: boolean;
};

export async function lerAjustes(): Promise<Ajustes> {
  const t = await SecureStore.getItemAsync(AJUSTES);
  return { digital: true, ...(t ? JSON.parse(t) : {}) };
}

export async function guardarAjustes(a: Ajustes): Promise<void> {
  await SecureStore.setItemAsync(AJUSTES, JSON.stringify(a));
}

// ---- lembretes: a lista que vale sem o PC e o que ainda não chegou lá

const LISTA = "alice.lembretes.v1";
const FILA = "alice.lembretes.fila.v1";
/** O Keychain do iPhone não garante valores maiores que 2048 bytes: o texto vai em pedaços, só com ASCII. */
const PEDACO = 2000;

async function lerEmPedacos<Dado>(chave: string): Promise<Dado | null> {
  try {
    const n = Number(await SecureStore.getItemAsync(chave)) || 0;
    if (!n) return null;
    const partes = Array.from({ length: n }, (_, i) => SecureStore.getItemAsync(`${chave}.${i}`));
    return JSON.parse((await Promise.all(partes)).join("")) as Dado;
  } catch {
    return null; // gravação cortada no meio: a próxima lista do PC conserta
  }
}

async function guardarEmPedacos(chave: string, dado: unknown): Promise<void> {
  const antes = Number(await SecureStore.getItemAsync(chave)) || 0;
  const ascii = (c: string) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
  const t = dado === null ? "" : JSON.stringify(dado).replace(/[\u007f-\uffff]/g, ascii);
  const n = Math.ceil(t.length / PEDACO);
  for (let i = 0; i < n; i++) await SecureStore.setItemAsync(`${chave}.${i}`, t.slice(i * PEDACO, (i + 1) * PEDACO));
  await SecureStore.setItemAsync(chave, String(n));
  for (let i = n; i < antes; i++) await SecureStore.deleteItemAsync(`${chave}.${i}`);
}

export const lerListaDeLembretes = () => lerEmPedacos<ListaLembretes>(LISTA);
export const guardarListaDeLembretes = (l: ListaLembretes | null) => guardarEmPedacos(LISTA, l);
export const lerFilaDeLembretes = async () => (await lerEmPedacos<AcaoNaFila[]>(FILA)) ?? [];
export const guardarFilaDeLembretes = (f: AcaoNaFila[]) => guardarEmPedacos(FILA, f);
