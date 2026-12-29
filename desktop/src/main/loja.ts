// A Alice instalada pela Microsoft Store (pacote MSIX). Lá dentro, três coisas são do Windows e não do app: quem
// atualiza é a Store, quem abre a Alice ao entrar é a tarefa que o pacote declara (o registro de sempre fica só
// dentro do pacote) e a identidade das notificações vem do pacote.
import { execFile } from "node:child_process";
import { join } from "node:path";

export const NA_LOJA = process.windowsStore === true;

/** Liga ou desliga "Abrir a Alice com o Windows" e devolve como ficou (Enabled, Disabled, DisabledByUser...). */
export function abrirComALoja(ligar: boolean, recursos: string, rodar: typeof execFile = execFile): Promise<string> {
  return new Promise((ok) =>
    rodar(
      join(recursos, "loja", "abrir-com-windows.exe"),
      [ligar ? "ligar" : "desligar"],
      { timeout: 20_000, windowsHide: true },
      (_e, saida) => ok(String(saida ?? "").trim()),
    ),
  );
}
