// "Abrir com o sistema" no Linux: o Electron não cuida disso lá, então o app grava (ou apaga) um arquivo .desktop
// em ~/.config/autostart, o lugar que GNOME, KDE, XFCE e os outros leem ao entrar. No Windows e no Mac o próprio
// Electron cuida (setLoginItemSettings).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { posix } from "node:path";

// Só roda no Linux, então os caminhos são sempre com barra.
const { join } = posix;

export function pastaAutostart(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "autostart");
}

/** O executável que abre o app: o AppImage, se for um (o caminho dele muda de lugar), senão o próprio binário. */
export function executavel(env: NodeJS.ProcessEnv, exec: string): string {
  return env.APPIMAGE || exec;
}

const aspas = (s: string) => `"${s.replace(/(["`$\\])/g, "\\$1")}"`;

export function conteudoDesktop(exe: string): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Alice",
    "Comment=Liga a Alice ao entrar, na bandeja",
    `Exec=${aspas(exe)} --ao-entrar`,
    "Icon=alice-pc",
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

export function abrirComOLinux(ligar: boolean, exe: string, pasta = pastaAutostart()): void {
  const arq = join(pasta, "alice-pc.desktop");
  if (!ligar) {
    rmSync(arq, { force: true });
    return;
  }
  mkdirSync(pasta, { recursive: true });
  writeFileSync(arq, conteudoDesktop(exe), { mode: 0o644 });
}
