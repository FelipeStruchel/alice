/**
 * O que é do aparelho: câmera, fotos, arquivos, a cópia guardada neste celular, compartilhar e salvar. As telas só
 * falam com isto; aparelho.web.ts faz o mesmo no navegador, para os testes e a vitrine.
 */
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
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

export const cabe = (tamanho: number) => Paths.availableDiskSpace > tamanho + 20 * 1024 * 1024;

// ---- para fora da Alice

export const compartilhar = (uri: string, mime: string, nome: string) =>
  Sharing.shareAsync(uri, { mimeType: mime, dialogTitle: nome });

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
