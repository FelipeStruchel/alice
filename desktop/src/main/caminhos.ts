// Onde a Alice mora em cada sistema. O núcleo fica em ~/.alice (no Windows, C:\Users\<você>\.alice), instalado
// pelo instalador da 7a; o app só lê o que ele escreve: a porta e a chave do supervisor, a chave da alice-api.
import { homedir } from "node:os";
import { join } from "node:path";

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
