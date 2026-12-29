/**
 * O que é do aparelho: câmera, fotos, arquivos, a cópia guardada neste celular, compartilhar e salvar. As telas só
 * falam com isto; aparelho.web.ts faz o mesmo no navegador, para os testes e a vitrine.
 */

import { Asset } from "expo-asset";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Galeria from "expo-media-library/legacy";
import * as Tela from "expo-screen-orientation";
import * as Sharing from "expo-sharing";
import { Linking, Platform, Share, type View } from "react-native";
import { captureRef } from "react-native-view-shot";
import type { Escolhido, Previa } from "../../nucleo";

function base64(u: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
function bytes(b64: string): Uint8Array {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

function escolhido(uri: string, nome: string, tamanho?: number, foto = false): Escolhido {
  const f = new File(uri);
  return {
    nome,
    tamanho: tamanho || f.size,
    ler: async (de, quanto) => {
      const h = f.open();
      try {
        h.offset = de;
        return base64(await h.readBytes(quanto));
      } finally {
        h.close();
      }
    },
    miniatura: foto ? uri : undefined,
  };
}

// ---- escolher

// Compatible: o iPhone entrega JPEG no lugar de HEIC, que o PC não abre.
const FOTO = {
  mediaTypes: "images",
  quality: 0.85,
  preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
} as const;

const dasFotos = (r: ImagePicker.ImagePickerResult, nome: (i: number) => string) =>
  (r.assets ?? []).map((a, i) => {
    const fim = /png/i.test(a.mimeType ?? "") ? "png" : "jpg";
    return escolhido(a.uri, a.fileName ?? `${nome(i)}.${fim}`, a.fileSize, true);
  });

const carimbo = () => {
  const d = new Date();
  const dois = (n: number) => String(n).padStart(2, "0");
  return `foto-${dois(d.getDate())}-${dois(d.getMonth() + 1)}-${dois(d.getHours())}h${dois(d.getMinutes())}`;
};

/** null: ele não deixou a Alice usar a câmera. */
export async function tirarFoto(): Promise<Escolhido[] | null> {
  if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return null;
  // o nome que a câmera dá é um código comprido
  const r = await ImagePicker.launchCameraAsync(FOTO);
  return dasFotos({ ...r, assets: r.assets?.map((a) => ({ ...a, fileName: null })) } as typeof r, carimbo);
}

export async function escolherFotos(ate: number): Promise<Escolhido[]> {
  const r = await ImagePicker.launchImageLibraryAsync({
    ...FOTO,
    allowsMultipleSelection: true,
    selectionLimit: ate,
    orderedSelection: true,
  });
  return dasFotos(r, (i) => `${carimbo()}-${i + 1}`);
}

export async function escolherArquivos(): Promise<Escolhido[]> {
  const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
  return (r.assets ?? []).map((a) => escolhido(a.uri, a.name, a.size, /^image\//.test(a.mimeType ?? "")));
}

// ---- a cópia neste celular: o que ele já abriu continua abrindo com o PC desligado

const RAIZ = "arquivos-da-alice";
const seguro = (s: string) => s.replace(/[^\w.-]/g, "_");
/** Uma pasta por arquivo e versão, para apagar tudo dele de uma vez. */
const pastaDo = (id: string, versao = "") => new Directory(Paths.cache, RAIZ, seguro(id), ...(versao ? [versao] : []));

export function guardado(id: string, versao: string, nome: string): string | null {
  const f = new File(pastaDo(id, seguro(versao)), seguro(nome));
  return f.exists ? f.uri : null;
}

/** Vai recebendo os pedaços num nome provisório; só `pronto` põe o nome de verdade. */
export function receber(id: string, versao: string, nome: string) {
  const pasta = pastaDo(id, seguro(versao));
  pasta.create({ intermediates: true, idempotent: true });
  const f = new File(pasta, `${seguro(nome)}.vindo`);
  f.create({ overwrite: true });
  return {
    por: (b64: string, recomecou: boolean) => f.write(bytes(b64), { append: !recomecou }),
    pronto: (): string => {
      const fim = new File(pasta, seguro(nome));
      if (fim.exists) fim.delete();
      f.moveSync(fim);
      return fim.uri;
    },
    largar: () => {
      if (f.exists) f.delete();
    },
  };
}

export async function previaGuardada(id: string, chave: string): Promise<Previa | null> {
  try {
    const f = new File(pastaDo(id, "previa"), `${seguro(chave)}.json`);
    return f.exists ? (JSON.parse(await f.text()) as Previa) : null;
  } catch {
    return null; // gravação cortada: busca de novo no PC
  }
}
export function guardarPrevia(id: string, chave: string, p: Previa) {
  try {
    const pasta = pastaDo(id, "previa");
    pasta.create({ intermediates: true, idempotent: true });
    const f = new File(pasta, `${seguro(chave)}.json`);
    f.create({ overwrite: true });
    f.writeSync(JSON.stringify(p));
  } catch {
    // sem espaço para a cópia: a prévia já está na tela
  }
}

/** Apagado aqui ou no PC: some deste celular também. Sem id, some tudo (o celular saiu da Alice). */
export function esquecerCopia(id?: string) {
  try {
    const p = id ? pastaDo(id) : new Directory(Paths.cache, RAIZ);
    if (p.exists) p.delete();
  } catch {
    // é o cache do sistema: ele limpa sozinho
  }
}

// ---- a lista e as conversas que ele já abriu, cifradas (ver ../conversas/guarda.ts)

const CONVERSAS = "conversas-da-alice";
const conversa = (nome: string) => new File(Paths.document, CONVERSAS, seguro(nome));
export function escreverGuardado(nome: string, dados: Uint8Array) {
  new Directory(Paths.document, CONVERSAS).create({ intermediates: true, idempotent: true });
  const f = conversa(nome);
  f.create({ overwrite: true });
  f.writeSync(dados);
}
export async function lerGuardado(nome: string): Promise<Uint8Array | null> {
  const f = conversa(nome);
  return f.exists ? f.bytes() : null;
}
/** Sem nome, apaga tudo. */
export function apagarGuardado(nome?: string) {
  const f = nome ? conversa(nome) : new Directory(Paths.document, CONVERSAS);
  if (f.exists) f.delete();
}

export const cabe = (tamanho: number) => Paths.availableDiskSpace > tamanho + 20 * 1024 * 1024;

// ---- para fora da Alice

export const compartilhar = (uri: string, mime: string, nome: string) =>
  Sharing.shareAsync(uri, { mimeType: mime, dialogTitle: nome });

export const compartilharTexto = (message: string) => Share.share({ message });

// No Android, a pasta que ele escolheu na primeira vez fica valendo. No iPhone ele escolhe em cada uma.
const NOTA = () => new File(Paths.document, "pasta-para-salvar.txt");
const NOMES: Record<string, string> = { Download: "Downloads", Documents: "Documentos", Pictures: "Imagens" };

/** O nome de onde ficou ("Documentos"; no iPhone, "Arquivos"). null: ele desistiu de escolher. */
export async function salvar(uri: string, nome: string, mime: string): Promise<string | null> {
  const origem = new File(uri);
  const dados = new Uint8Array(await origem.arrayBuffer());
  if (Platform.OS === "android") {
    const nota = NOTA();
    if (nota.exists)
      try {
        return gravar(new Directory(nota.textSync()), nome, mime, dados);
      } catch {
        nota.delete(); // a pasta sumiu ou ele tirou a permissão: escolhe outra
      }
  }
  let pasta: Directory;
  try {
    pasta = await Directory.pickDirectoryAsync(
      Platform.OS === "android"
        ? "content://com.android.externalstorage.documents/document/primary%3ADocuments"
        : undefined,
    );
  } catch (e) {
    if (/cancel/i.test(`${(e as { code?: string }).code} ${(e as Error).message}`)) return null;
    throw e;
  }
  const onde = gravar(pasta, nome, mime, dados);
  if (Platform.OS === "android") {
    const nota = NOTA();
    nota.create({ overwrite: true });
    nota.writeSync(pasta.uri);
  }
  return onde;
}

function gravar(pasta: Directory, nome: string, mime: string, dados: Uint8Array): string {
  const ponto = nome.lastIndexOf(".");
  const [antes, fim] = ponto > 0 ? [nome.slice(0, ponto), nome.slice(ponto)] : [nome, ""];
  for (let n = 1; ; n++) {
    const novo = n === 1 ? nome : `${antes} (${n})${fim}`;
    // nunca por cima do que já está lá
    if (Platform.OS !== "android" && new File(pasta, novo).exists) continue;
    pasta.createFile(novo, mime).writeSync(dados);
    break;
  }
  if (Platform.OS !== "android") return "Arquivos";
  const ultimo = decodeURIComponent(pasta.uri).split(/[/:]/).filter(Boolean).pop() ?? "";
  return NOMES[ultimo] ?? ultimo;
}

// ---- fotos de cartões, tabelas, gráficos e desenhos

const SAIDA = () => {
  const d = new Directory(Paths.cache, "para-fora-da-alice");
  d.create({ intermediates: true, idempotent: true });
  return d;
};

/** A foto do que está nesta vista, em PNG. */
export const fotografar = (vista: React.RefObject<React.ComponentRef<typeof View> | null>): Promise<string> =>
  captureRef(vista, { format: "png", quality: 1, result: "tmpfile" });

/** A mesma foto com um nome que diz o que é: "convite-da-bia.png". */
export async function comNome(uri: string, nome: string): Promise<string> {
  const f = new File(SAIDA(), seguro(nome));
  if (f.exists) f.delete();
  await new File(uri).copy(f);
  return f.uri;
}

export const lerTexto = (uri: string) => new File(uri).text();

/** Um código ou texto como arquivo, para compartilhar. */
export async function arquivoDeTexto(nome: string, texto: string): Promise<string> {
  const f = new File(SAIDA(), nome.replace(/[/\\:*?"<>|]+/g, "_"));
  f.create({ overwrite: true });
  f.writeSync(texto);
  return f.uri;
}

/** Pede só para pôr fotos: a Alice não vê as que já estão lá. */
export async function naGaleria(uri: string): Promise<"salva" | "negado" | "sem_espaco"> {
  if (!(await Galeria.requestPermissionsAsync(true)).granted) return "negado";
  if (!cabe(new File(uri).size)) return "sem_espaco";
  await Galeria.saveToLibraryAsync(uri);
  return "salva";
}

export const copiarFoto = async (uri: string) => Clipboard.setImageAsync(base64(await new File(uri).bytes()));
export async function copiarTexto(texto: string) {
  await Clipboard.setStringAsync(texto);
}
/** Com a formatação (negrito, lista, tabela); quem só aceita texto recebe o texto. */
export async function copiarRico(html: string, texto: string) {
  try {
    await Clipboard.setStringAsync(html, { inputFormat: Clipboard.StringFormat.HTML });
  } catch {
    await Clipboard.setStringAsync(texto);
  }
}
export const abrirAjustes = () => void Linking.openSettings();

/** Na tela toda o celular pode virar de lado; ao fechar, a Alice volta a ficar em pé. */
export function deixarVirar(): () => void {
  Tela.unlockAsync().catch(() => {});
  return () => void Tela.lockAsync(Tela.OrientationLock.PORTRAIT_UP).catch(() => {});
}
export const ficarEmPe = () => void Tela.lockAsync(Tela.OrientationLock.PORTRAIT_UP).catch(() => {});

let letras: Promise<string> | null = null;
/** As letras do app dentro da página do desenho, que não busca nada fora. Sem elas, vale a letra do celular. */
export function letrasDoDesenho(): Promise<string> {
  letras ??= Promise.all(
    [
      ["Instrument Sans", 400, require("../../../assets/fontes/InstrumentSans-Regular.ttf")],
      ["Instrument Sans", 600, require("../../../assets/fontes/InstrumentSans-SemiBold.ttf")],
      ["Newsreader", 400, require("../../../assets/fontes/Newsreader-Regular.ttf")],
      ["Newsreader", 500, require("../../../assets/fontes/Newsreader-Medium.ttf")],
    ].map(async ([nome, peso, modulo]) => {
      const a = await Asset.fromModule(modulo as number).downloadAsync();
      const dados = base64(await new File(a.localUri ?? a.uri).bytes());
      return `@font-face{font-family:"${nome}";font-weight:${peso};src:url(data:font/ttf;base64,${dados})}`;
    }),
  ).then(
    (l) => l.join(""),
    () => "",
  );
  return letras;
}
