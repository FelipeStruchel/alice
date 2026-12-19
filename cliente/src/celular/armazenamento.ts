import * as SecureStore from "expo-secure-store";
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

export type Ajustes = { digital: boolean };

export async function lerAjustes(): Promise<Ajustes> {
  const t = await SecureStore.getItemAsync(AJUSTES);
  return { digital: true, ...(t ? JSON.parse(t) : {}) };
}

export async function guardarAjustes(a: Ajustes): Promise<void> {
  await SecureStore.setItemAsync(AJUSTES, JSON.stringify(a));
}
