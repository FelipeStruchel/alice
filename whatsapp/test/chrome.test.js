import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chromeDaPeca } from "../chrome.js";

test("acha o Chrome do pacote em cada sistema", () => {
  const vistos = [];
  const existe = (c) => {
    vistos.push(c);
    return true;
  };
  assert.equal(chromeDaPeca({ pasta: "/p", plataforma: "linux", existe }), join("/p", "chrome", "chrome"));
  assert.equal(chromeDaPeca({ pasta: "/p", plataforma: "win32", existe }), join("/p", "chrome", "chrome.exe"));
  assert.equal(
    chromeDaPeca({ pasta: "/p", plataforma: "darwin", existe }),
    join("/p", "chrome", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
  );
  assert.equal(vistos.length, 3);
});

test("sem o Chrome no pacote, deixa o puppeteer escolher", () => {
  assert.equal(chromeDaPeca({ pasta: "/p", plataforma: "linux", existe: () => false }), null);
  assert.equal(chromeDaPeca({ pasta: "/p", plataforma: "aix", existe: () => true }), null);
});
