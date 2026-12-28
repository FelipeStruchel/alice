/**
 * O Navegador como peça (canvas "Alice: navegador no app", seções "Navegador em Conectores" e "Falta o Chrome",
 * aprovadas em 20/12/2026): o que a API devolve em /api/navegador/peca e o estado da linha em Conectores, que o PC
 * e o celular desenham cada um do seu jeito.
 */
import type { ResumoNavegador } from "./tipos";

export type FaseLigar = "baixando" | "abrindo" | "testando" | "pronto" | "erro" | "falta_chrome";
export type Novidade = { tipo: "novo" | "correcao"; titulo: string; texto: string };
export type PecaNavegador = {
  no_catalogo: boolean;
  catalogo: { versao: string; download_bytes: number; publicado_em: string } | null;
  conferido_em: string | null;
  instalada: boolean;
  ligada: boolean;
  versao: string | null;
  anterior: string | null;
  atualizacao: { para: string; espera_voce: string; novidades: Novidade[] } | null;
  atualizar_sozinha: boolean;
  trabalhando: string | null;
  progresso: { baixado: number; total: number } | null;
  erro: string;
  ligando: { fase: FaseLigar; erro: string; desde: string } | null;
  parte: {
    situacao: string;
    desde: string | null;
    caiu_em: string | null;
    tentativa: number;
    tentativas: number;
    motivo: string;
  } | null;
  chrome: { achado: boolean; nome: string | null; edge: boolean };
  usa: "chrome" | "edge";
  /** "Falta o Chrome": o instalador oficial do Google (só quando falta o Chrome ou ele está instalando). */
  instalar_chrome: InstalarChrome | null;
};
export type FaseChrome = "baixando" | "conferindo" | "instalando" | "senha" | "abrindo" | "erro";
export type InstalarChrome = {
  sistema: "windows" | "mac" | "linux";
  pede_senha: boolean;
  tamanho_bytes: number;
  /** A página oficial do Chrome, para instalar sozinho. */
  pagina: string;
  instalando: { fase: FaseChrome; baixado: number; total: number; erro: string; motivo: string } | null;
};
export type AcaoPecaNavegador =
  | "ligar"
  | "cancelar"
  | "desligar"
  | "tentar"
  | "atualizar"
  | "ficar"
  | "voltar"
  | "desinstalar"
  | "atualizar_sozinha"
  | "usar_edge"
  | "visto"
  | "instalar_chrome"
  | "cancelar_chrome"
  | "mostrar_senha"
  | "vigiar_chrome";

/** Os estados da peça que a linha do Navegador mostra; os de sempre (pronto, parado, ação esperando) vêm do resumo. */
export type EstadoPecaNav =
  | { qual: "disponivel"; jaAqui: boolean; mb: number }
  | { qual: "baixando"; versao: string; baixado: number; total: number }
  | { qual: "ligando"; fase: "abrindo" | "testando" }
  | { qual: "religando"; tentativa: number; de: number; caiu: string | null }
  | { qual: "nao_religou"; de: number; caiu: string | null }
  | { qual: "falta_chrome" }
  | { qual: "instalando_chrome"; baixado: number; total: number }
  | { qual: "senha_chrome" }
  | { qual: "nao_instalou_chrome" }
  | { qual: "versao"; versao: string; para: string };

export const MB = (b: number) => Math.max(1, Math.round(b / 1_000_000));

/** "1.2.0" → "1.2", como os quadros escrevem a versão nova ("A 0.6 espera você"). */
export const versaoCurta = (v: string) => v.replace(/\.0$/, "");

export function horaDe(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/**
 * O estado da peça, na ordem em que a linha precisa mostrar: o que está acontecendo agora (baixando, ligando,
 * religando) vem antes do que espera você (falta o Chrome, versão nova). ``null``: a linha fica nos estados de
 * sempre, que vêm do resumo do navegador.
 */
export function estadoDaPeca(p: PecaNavegador | null, r: ResumoNavegador | null): EstadoPecaNav | null {
  if (!p) return null;
  if (p.trabalhando === "instalar" || p.ligando?.fase === "baixando")
    return {
      qual: "baixando",
      versao: p.catalogo?.versao ?? "",
      baixado: p.progresso?.baixado ?? 0,
      total: p.progresso?.total || p.catalogo?.download_bytes || 0,
    };
  if (p.ligando && (p.ligando.fase === "abrindo" || p.ligando.fase === "testando"))
    return { qual: "ligando", fase: p.ligando.fase };
  if (!p.instalada || !p.ligada) {
    if (!p.instalada && !p.no_catalogo) return null;
    return { qual: "disponivel", jaAqui: p.instalada, mb: MB(p.catalogo?.download_bytes ?? 0) };
  }
  const ic = p.instalar_chrome?.instalando;
  if (ic?.fase === "senha") return { qual: "senha_chrome" };
  if (ic?.fase === "erro") return { qual: "nao_instalou_chrome" };
  if (ic && ic.fase !== "abrindo") return { qual: "instalando_chrome", baixado: ic.baixado, total: ic.total };
  const parte = p.parte;
  if (parte?.situacao === "tentando")
    return { qual: "religando", tentativa: parte.tentativa, de: parte.tentativas, caiu: parte.caiu_em };
  if (parte?.situacao === "parado") return { qual: "nao_religou", de: parte.tentativas, caiu: parte.caiu_em };
  if (p.ligando?.fase === "falta_chrome" || !p.chrome.achado) return { qual: "falta_chrome" };
  // a versão nova só aparece quando nada mais pede atenção (parado por você e ações esperando vêm antes)
  if (p.atualizacao?.espera_voce && r?.instalado && r.online && !r.parado)
    return { qual: "versao", versao: p.versao ?? "", para: p.atualizacao.para };
  return null;
}

/** A frase da linha do que muda, quando a versão nova não traz a lista dela. */
export function novidadesOuMotivo(a: NonNullable<PecaNavegador["atualizacao"]>): Novidade[] {
  if (a.novidades.length) return a.novidades;
  const motivo = a.espera_voce.charAt(0).toUpperCase() + a.espera_voce.slice(1);
  return [{ tipo: "novo", titulo: motivo, texto: "" }];
}
