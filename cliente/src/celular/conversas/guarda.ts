/**
 * O que fica neste celular para ler com o PC desligado: a última lista e as conversas que ele já abriu aqui. Tudo
 * cifrado com uma chave que só este aparelho tem, e apagado quando o celular sai da Alice.
 */
import * as SecureStore from "expo-secure-store";
import type { Conversa, Mensagem } from "../../nucleo";
import { aleatorio, deUtf8, juntar, nacl, utf8 } from "../../nucleo/relay/cripto";
import { apagarGuardado, escreverGuardado, lerGuardado } from "../arquivos/aparelho";

const CHAVE = "alice.conversas.v1";
/** Quantas conversas ficam: as que ele abriu por último. */
const CABEM = 40;

export type ListaGuardada = { em: string; conversas: Conversa[] };
/** `apagadas`: quantas mensagens dela já tinham sido apagadas; se mudou, a cópia não vale mais. */
type Aberta = { id: string; em: string; apagadas?: number; copia?: boolean };

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const deHex = (t: string) => Uint8Array.from(t.match(/../g) ?? [], (x) => Number.parseInt(x, 16));

let chave: Promise<Uint8Array> | null = null;
function pegarChave(): Promise<Uint8Array> {
  chave ??= (async () => {
    const t = await SecureStore.getItemAsync(CHAVE);
    if (t) return deHex(t);
    const nova = aleatorio(nacl.secretbox.keyLength);
    const opcoes = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
    await SecureStore.setItemAsync(CHAVE, hex(nova), opcoes);
    return nova;
  })();
  chave.catch(() => {
    chave = null;
  });
  return chave;
}

async function ler<Dado>(nome: string): Promise<Dado | null> {
  try {
    const b = await lerGuardado(nome);
    if (!b) return null;
    const n = nacl.secretbox.nonceLength;
    const aberto = nacl.secretbox.open(b.subarray(n), b.subarray(0, n), await pegarChave());
    return aberto && (JSON.parse(deUtf8(aberto)) as Dado);
  } catch {
    return null; // gravação cortada no meio: a próxima lista do PC conserta
  }
}
async function escrever(nome: string, dado: unknown) {
  const nonce = aleatorio(nacl.secretbox.nonceLength);
  escreverGuardado(nome, juntar(nonce, nacl.secretbox(utf8(JSON.stringify(dado)), nonce, await pegarChave())));
}

// Uma gravação de cada vez, na ordem dos pedidos. Sem espaço para a cópia, a Alice segue: ela só faz falta sem o PC.
let fila: Promise<unknown> = Promise.resolve();
function naVez<R>(f: () => Promise<R>): Promise<R | null> {
  const r = fila.then(f).catch(() => null);
  fila = r;
  return r;
}

let abertas: Aberta[] | null = null;
const lerAbertas = async () => {
  abertas ??= (await ler<Aberta[]>("abertas")) ?? [];
  return abertas;
};
async function mudarAbertas(novas: Aberta[]) {
  const antes = await lerAbertas();
  abertas = novas.sort((a, b) => b.em.localeCompare(a.em)).slice(0, CABEM);
  const ficam = new Set(abertas.filter((a) => a.copia).map((a) => a.id));
  for (const a of antes) if (a.copia && !ficam.has(a.id)) apagarGuardado(`c-${a.id}`);
  await escrever("abertas", abertas);
}

/** Só o que dá para ler sem o PC: lembranças, cartões e perguntas dependem dele. */
const soParaLer = (m: Mensagem): Mensagem => ({
  id: m.id,
  papel: m.papel,
  texto: m.texto,
  em: m.em,
  ...(m.trilha?.length ? { trilha: m.trilha } : {}),
  ...(m.apagada ? { apagada: true } : {}),
  ...(m.arquivos?.length ? { arquivos: m.arquivos } : {}),
});

export const lerLista = () => naVez(() => ler<ListaGuardada>("lista"));

/** A lista que acabou de vir do PC. O que ele apagou numa conversa some da cópia dela também. */
export const guardarLista = (l: ListaGuardada) =>
  naVez(async () => {
    const agora = new Map(l.conversas.map((c) => [c.id, c.apagadas]));
    const antes = await lerAbertas();
    const velha = (a: Aberta) => a.copia && agora.has(a.id) && agora.get(a.id) !== a.apagadas;
    if (antes.some(velha)) await mudarAbertas(antes.map((a) => (velha(a) ? { id: a.id, em: a.em } : a)));
    await escrever("lista", l);
  });

/** Quando ele abriu cada conversa pela última vez, neste celular. */
export const quandoAbriu = () =>
  naVez(async () => Object.fromEntries((await lerAbertas()).map((a) => [a.id, a.em]))).then((x) => x ?? {});

export const lembrarQueAbriu = (id: string) =>
  naVez(async () => {
    const outras = await lerAbertas();
    const era = outras.find((a) => a.id === id);
    await mudarAbertas([{ ...era, id, em: new Date().toISOString() }, ...outras.filter((a) => a.id !== id)]);
  });

/** `apagadas` sem valor: um PC com a Alice antiga não diz o que foi apagado, e aí não fica cópia. */
export const guardarConversa = (id: string, apagadas: number | undefined, mensagens: Mensagem[]) =>
  naVez(async () => {
    if (apagadas === undefined) return;
    await escrever(`c-${id}`, mensagens.map(soParaLer));
    const outras = await lerAbertas();
    const em = outras.find((a) => a.id === id)?.em ?? new Date().toISOString();
    await mudarAbertas([{ id, em, apagadas, copia: true }, ...outras.filter((a) => a.id !== id)]);
  });

export const lerConversa = (id: string) =>
  naVez(async () => ((await lerAbertas()).some((a) => a.id === id && a.copia) ? ler<Mensagem[]>(`c-${id}`) : null));

/** Outras cópias deste celular (o painel do Mexer no PC e o que espera o PC ligar), com a mesma chave. */
export const guardarOutro = (nome: string, dado: unknown) => naVez(() => escrever(`o-${nome}`, dado));
export const lerOutro = <Dado>(nome: string) => naVez(() => ler<Dado>(`o-${nome}`));

/** O celular saiu da Alice. */
export const esquecerConversas = () =>
  naVez(async () => {
    apagarGuardado();
    abertas = null;
    chave = null;
    await SecureStore.deleteItemAsync(CHAVE);
  });
