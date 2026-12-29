/**
 * As fotos de cartões que alguém pediu e só uma tela sabe fazer: "manda esse gráfico para a Marina" (vai para
 * Aprovações) e "Deixar pronta no PC", do celular. Fica com o app aberto, sem aparecer.
 */
import { useEffect } from "react";
import { type ApiAlice, type FotoPedida, mandarArquivo, nomeDeArquivo } from "../../nucleo";
import { useArquivos } from "../arquivos/contexto";
import { emBase64 } from "./contexto";
import { blocoDoTitulo, fotografar } from "./foto";

const ESPERA = 15_000;
const LOGO = 1_500;
const EVENTO = "alice-fotos";
/** Uma resposta acabou de chegar: confere já, em vez de esperar a próxima volta. */
export const conferirFotos = () => window.dispatchEvent(new Event(EVENTO));

export function FotosPedidas({ api }: { api: ApiAlice }) {
  const { mudou } = useArquivos();
  useEffect(() => {
    let vivo = true;
    let t: ReturnType<typeof setTimeout>;
    let fazendo = false;
    const conferir = async () => {
      clearTimeout(t);
      if (fazendo) return;
      fazendo = true;
      const { fotos } = await api.fotosPedidas().catch(() => ({ fotos: [] as FotoPedida[] }));
      for (const f of fotos ?? []) {
        if (!vivo) break;
        await fazer(api, f);
        mudou();
      }
      fazendo = false;
      if (vivo) t = setTimeout(conferir, ESPERA);
    };
    t = setTimeout(conferir, LOGO);
    window.addEventListener(EVENTO, conferir);
    return () => {
      vivo = false;
      clearTimeout(t);
      window.removeEventListener(EVENTO, conferir);
    };
  }, [api, mudou]);
  return null;
}

export async function fazer(api: ApiAlice, f: FotoPedida): Promise<void> {
  // com a Alice aberta em duas janelas, só uma faz
  if (!(await api.pegarFoto(f.id).catch(() => null))?.pegou) return;
  try {
    const achadas = f.mensagens.flatMap((m) => {
      const b = blocoDoTitulo(m.texto, f.titulo);
      return b ? [{ b, em: m.em }] : [];
    });
    const certa =
      achadas.find(({ b }) => "titulo" in b && b.titulo.trim().toLowerCase() === f.titulo.trim().toLowerCase()) ??
      achadas[0];
    if (!certa) throw new Error("não achei");
    const png = await fotografar(certa.b, { em: certa.em });
    const a = await mandarArquivo(api, f.conversa_id, `${nomeDeArquivo(f.titulo)}.png`, png.size, async (de, n) =>
      emBase64(png.slice(de, de + n)),
    );
    await api.fotoPronta(f.id, a.id);
  } catch {
    await api.fotoFalhou(f.id).catch(() => {});
  }
}
