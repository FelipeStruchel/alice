import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { abrirComOLinux, conteudoDesktop, executavel, pastaAutostart } from "../src/main/autostart";

describe("abrir com o sistema no Linux", () => {
  it("usa ~/.config/autostart ou o XDG_CONFIG_HOME", () => {
    expect(pastaAutostart({}, "/home/f")).toBe("/home/f/.config/autostart");
    expect(pastaAutostart({ XDG_CONFIG_HOME: "/x" }, "/home/f")).toBe("/x/autostart");
  });
  it("prefere o AppImage, que é o que fica no lugar", () => {
    expect(executavel({ APPIMAGE: "/a/Alice.AppImage" }, "/tmp/.mount/alice-pc")).toBe("/a/Alice.AppImage");
    expect(executavel({}, "/opt/Alice/alice-pc")).toBe("/opt/Alice/alice-pc");
  });
  it("grava e apaga o .desktop, com o caminho entre aspas", () => {
    const pasta = join(mkdtempSync(join(tmpdir(), "auto-")), "autostart");
    abrirComOLinux(true, "/home/f/Apps/Alice $1.AppImage", pasta);
    const t = readFileSync(join(pasta, "alice-pc.desktop"), "utf8");
    expect(t).toContain('Exec="/home/f/Apps/Alice \\$1.AppImage" --ao-entrar');
    expect(conteudoDesktop("/x")).toMatch(/^\[Desktop Entry\]/);
    abrirComOLinux(false, "/x", pasta);
    expect(existsSync(join(pasta, "alice-pc.desktop"))).toBe(false);
  });
});
