// Onde a Alice mora em cada sistema. O núcleo fica em ~/.alice (no Windows, C:\Users\<você>\.alice), instalado
// pelo instalador da 7a; o app só lê o que ele escreve: a porta e a chave do supervisor, a chave da alice-api.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type Sistema = "win32" | "darwin" | "linux";

export function pastaAlice(env: NodeJS.ProcessEnv = process.env, casa = homedir()): string {
  return env.ALICE_HOME?.trim() || join(casa, ".alice");
}

/** O comando `alice` do núcleo instalado: nucleo/bin/alice (Linux e Mac) ou nucleo\Scripts\alice.exe. */
export function comandoAlice(base: string, sistema: Sistema = process.platform as Sistema): string {
  return sistema === "win32" ? join(base, "nucleo", "Scripts", "alice.exe") : join(base, "nucleo", "bin", "alice");
}

export const arquivos = (base: string) => ({
  controle: join(base, "run", "controle.json"),
  tokenControle: join(base, "run", "controle.token"),
  tokenApi: join(base, "api.token"),
  config: join(base, "config.toml"),
  logs: join(base, "logs"),
});

/** O nome do sistema nas frases das telas ("Abrir a Alice com o Windows"). */
export function nomeDoSistema(sistema: Sistema = process.platform as Sistema): string {
  return sistema === "win32" ? "Windows" : sistema === "darwin" ? "Mac" : "Linux";
}

/** A pasta escolhida em "Já uso a Alice pelo terminal", quando ela não está em ~/.alice (o ALICE_HOME vence). */
export function lerPastaEscolhida(arquivo: string, env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.ALICE_HOME?.trim()) return null;
  try {
    const p = (JSON.parse(readFileSync(arquivo, "utf8")) as { pasta?: unknown }).pasta;
    return typeof p === "string" && existsSync(p) ? p : null;
  } catch {
    return null;
  }
}

export function gravarPastaEscolhida(arquivo: string, pasta: string): void {
  mkdirSync(dirname(arquivo), { recursive: true });
  writeFileSync(arquivo, JSON.stringify({ pasta }));
}
