// Frases das páginas que dependem de data, separadas para os testes.
const COMO: Record<string, string> = {
  bandeja: "pela bandeja",
  app: "pelo app",
  terminal: "pelo terminal",
  "supervisor parado": "ao sair do app",
};

/** "Desligada desde 22:40 de ontem, pela bandeja." */
export function frase(desde: string, como: string, agora = new Date()): string {
  const d = new Date(desde);
  if (Number.isNaN(d.getTime())) return "";
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const dia = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dias = Math.round((dia(agora) - dia(d)) / 86_400_000);
  const quando =
    dias === 0
      ? hora
      : dias === 1
        ? `${hora} de ontem`
        : `${hora} de ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`;
  const onde = COMO[como];
  return `Desligada desde ${quando}${onde ? `, ${onde}` : ""}.`;
}

/** A linha "O que não bateu", pelo motivo. */
export function oQueNaoBateu(motivo: string): string {
  if (motivo.includes("não bate com o manifesto")) return "O arquivo mudou depois de assinado";
  if (motivo.startsWith("falta um arquivo")) return "Falta um arquivo da lista assinada";
  if (motivo.includes("que o manifesto não lista")) return "Veio um arquivo que não está na lista assinada";
  if (motivo.includes("sem a assinatura")) return "Faltou a assinatura";
  if (motivo.includes("assinatura")) return "A assinatura não é da Alice";
  return motivo.charAt(0).toUpperCase() + motivo.slice(1);
}
