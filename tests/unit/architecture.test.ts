import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Cada camada só usa as camadas que aparecem antes dela (docs/architecture.md, seção 3).
const LAYERS = ["core", "config", "http", "storage", "normalization", "collectors", "repositories", "services"] as const;

describe("camadas do código", () => {
  for (const [index, layer] of LAYERS.entries()) {
    it(`${layer} só usa ${index === 0 ? "ela mesma" : `as camadas acima dela (${LAYERS.slice(0, index).join(", ")})`}`, () => {
      const allowed: readonly string[] = LAYERS.slice(0, index + 1);
      const files = readdirSync(`src/${layer}`).filter((file) => file.endsWith(".ts"));
      expect(files.length, `a pasta src/${layer} está vazia`).toBeGreaterThan(0);
      for (const file of files) {
        const text = readFileSync(`src/${layer}/${file}`, "utf8");
        for (const match of text.matchAll(/from "\.\.\/([a-z-]+)\//g)) {
          expect(allowed, `src/${layer}/${file} usa a camada "${match[1]}"`).toContain(match[1]);
        }
      }
    });
  }
});

describe("rede só pelo safe-fetch (Fase 2, §11)", () => {
  it("nenhum arquivo fora de src/http usa undici, node:http(s), node:net, node:dns ou fetch", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts") && !file.startsWith("http"));
    for (const file of files) {
      const text = readFileSync(`src/${file}`, "utf8");
      expect(text, `src/${file}`).not.toMatch(/from "(undici|node:https?|node:net|node:dns(\/promises)?|node:tls)"|(?<![.\w])fetch\(/);
    }
  });
});

describe("coletores só coletam (Fase 2, §3)", () => {
  it("nenhum coletor grava: não importam file-store, repositórios, serviços nem leem config/", () => {
    for (const file of readdirSync("src/collectors").filter((f) => f.endsWith(".ts"))) {
      const text = readFileSync(`src/collectors/${file}`, "utf8");
      expect(text, file).not.toMatch(/from "[^"]*(storage\/file-store|repositories\/|services\/|node:fs|\/config\/)/);
    }
  });
});
