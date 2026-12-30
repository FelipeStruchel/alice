// Ajustes do app (tela "Ajustes do app", aprovada em 19/12/2026). Ficam na pasta do app, não no config.toml:
// são do app de PC, não do núcleo.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type Ajustes = {
  abrirComSistema: boolean;
  comecarNaBandeja: boolean;
  fecharDeixaLigada: boolean;
  atalho: string; // acelerador do Electron
  notificarLembretes: boolean;
  notificarAprovacoes: boolean;
  notificarRelatorios: boolean;
  notificarPecas: boolean;
  mostrarConteudo: boolean;
  atualizarSozinha: boolean;
  naoPerguntarAoSair: boolean;
  jaAvisouBandeja: boolean;
  atalhoLigado: boolean;
  /** A primeira instalação terminou (passo Pronto). Sem isso, o app abre a instalação em vez da janela. */
  instalada: boolean;
  /** A última situação da conta e os pedidos de acesso já avisados: o aviso sai uma vez só, mesmo reabrindo. */
  contaSituacao: string;
  pedidosAvisados: string[];
  /** O último aviso da alice-api que o app leu: o lembrete que venceu com ele fechado ainda aparece ao abrir. */
  ultimoAviso: number;
  /** Versões do núcleo e das peças: correções do núcleo entram sozinhas; a versão do núcleo que a pessoa pulou. */
  nucleoSozinho: boolean;
  nucleoFicarEm: string;
};

export const PADRAO: Ajustes = {
  abrirComSistema: true,
  comecarNaBandeja: false,
  fecharDeixaLigada: true,
  atalho: "Control+Alt+Space",
  notificarLembretes: true,
  notificarAprovacoes: true,
  notificarRelatorios: true,
  notificarPecas: true,
  mostrarConteudo: true,
  atualizarSozinha: true,
  naoPerguntarAoSair: false,
  jaAvisouBandeja: false,
  atalhoLigado: true,
  instalada: false,
  contaSituacao: "",
  pedidosAvisados: [],
  ultimoAviso: 0,
  nucleoSozinho: true,
  nucleoFicarEm: "",
};

const BOOLEANOS = Object.keys(PADRAO).filter((k) => typeof PADRAO[k as keyof Ajustes] === "boolean");

export function lerAjustes(arquivo: string): Ajustes {
  try {
    const d = JSON.parse(readFileSync(arquivo, "utf8")) as Partial<Ajustes>;
    return validar({ ...PADRAO, ...d });
  } catch {
    return { ...PADRAO };
  }
}

/** Só as chaves conhecidas, com o tipo certo: a parte web pede mudanças, e nada estranho entra. */
export function validar(a: Record<string, unknown>): Ajustes {
  const out = { ...PADRAO };
  for (const k of BOOLEANOS) if (typeof a[k] === "boolean") (out as Record<string, unknown>)[k] = a[k];
  if (typeof a.atalho === "string" && /^[A-Za-z0-9+]{1,60}$/.test(a.atalho)) out.atalho = a.atalho;
  if (typeof a.contaSituacao === "string" && /^[a-z]{0,20}$/.test(a.contaSituacao)) out.contaSituacao = a.contaSituacao;
  if (Array.isArray(a.pedidosAvisados))
    out.pedidosAvisados = a.pedidosAvisados.filter((x): x is string => typeof x === "string").slice(-500);
  if (typeof a.nucleoFicarEm === "string" && /^(\d{1,4}\.\d{1,4}\.\d{1,4})?$/.test(a.nucleoFicarEm))
    out.nucleoFicarEm = a.nucleoFicarEm;
  if (Number.isSafeInteger(a.ultimoAviso) && Number(a.ultimoAviso) >= 0) out.ultimoAviso = Number(a.ultimoAviso);
  return out;
}

export function gravarAjustes(arquivo: string, a: Ajustes): void {
  mkdirSync(dirname(arquivo), { recursive: true });
  const tmp = `${arquivo}.tmp`;
  writeFileSync(tmp, JSON.stringify(a, null, 2));
  renameSync(tmp, arquivo);
}

/** "Control+Alt+Space" → ["Ctrl", "Alt", "Espaço"], como as teclas desenhadas nas telas. */
export function teclasDoAtalho(atalho: string, sistema = process.platform): string[] {
  const nomes: Record<string, string> = {
    Control: "Ctrl",
    CommandOrControl: sistema === "darwin" ? "⌘" : "Ctrl",
    Command: "⌘",
    Alt: sistema === "darwin" ? "⌥" : "Alt",
    Option: "⌥",
    Shift: "Shift",
    Space: "Espaço",
    Super: "Win",
  };
  return atalho.split("+").map((t) => nomes[t] ?? t);
}
